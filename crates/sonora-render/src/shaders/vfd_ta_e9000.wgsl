// Bespoke 3-Plane Warm Amber-Gold & Ice-Aqua VFD Compute Shader
// 1998 Sony ES TA-E9000ES 24-Bit Digital Cinema Control Amplifier
// Compiled with GROUP0_WGSL_HEADER prepended (uses sonora_iso31_lrhp & sonora_transient_punch).
//   Mode 0: 18-Band Dual-Resolution Golden-Amber Cinema RTA (22 segments + ice-aqua peak cap)
//   Mode 1: Digital Cinema Sound 5.1 Virtual Acoustic Reflection Stage
//   Mode 2: 3-Band Digital Parametric EQ Response (ice-aqua) + Dimmed 31-Band RTA Floor

struct VfdTaE9000Uniform {
    canvas: vec4<f32>,    // [total_w, total_h, top_h, bot_h]
    plot_rect: vec4<f32>, // [plot_x0, plot_y0, plot_w, plot_h]
    spk_rect: vec4<f32>,  // [spk_x0, spk_y0, spk_w, spk_h]
    optics: vec4<f32>,    // [dimmer_gain, phosphor_core, wave_phase, silent_gate]
    state_a: vec4<f32>,   // [vfd_mode, sf_mode, eq_preset, muted]
    audio_a: vec4<f32>,   // [transient_punch, mid_energy, side_energy, sub_energy]
    spk_lvls_a: vec4<f32>, // [L, C, R, SL]
    spk_lvls_b: vec4<f32>, // [SR, SW, 0, 0]
    levels_18: array<vec4<f32>, 5>,
    peaks_18: array<vec4<f32>, 5>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdTaE9000Uniform;
@group(1) @binding(2) var t_ink: texture_2d<f32>;

const PI: f32 = 3.14159265;
const NUM_BANDS: i32 = 18;
const NUM_SEGS: i32 = 22;

fn sq(x: f32) -> f32 { return x * x; }

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.96);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    return max((-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / max(2.0 * a, 1.0e-5), 0.0);
}

fn srgb_to_hdr(c: vec3<f32>) -> vec3<f32> {
    let l = vec3<f32>(srgb_ch_to_lin(c.r), srgb_ch_to_lin(c.g), srgb_ch_to_lin(c.b));
    return vec3<f32>(aces_inv_ch(l.r), aces_inv_ch(l.g), aces_inv_ch(l.b));
}

fn phosphor_hdr(c: vec3<f32>, gain: f32) -> vec3<f32> {
    return vec3<f32>(srgb_ch_to_lin(c.r), srgb_ch_to_lin(c.g), srgb_ch_to_lin(c.b)) * gain;
}

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(127.1, 311.7));
    p += dot(p, p + vec2<f32>(34.23, 34.23));
    return fract(p.x * p.y);
}

fn zno_grain(px: f32, py: f32) -> f32 {
    return 0.94 + 0.12 * hash21(floor(vec2<f32>(px, py)) * 0.73 + vec2<f32>(13.7, 29.1));
}

fn hex_mesh_edge_dist(p_in: vec2<f32>) -> f32 {
    let r = vec2<f32>(1.0, 1.7320508);
    let h = r * 0.5;
    let a = (p_in - r * floor(p_in / r)) - h;
    let p_b = p_in - h;
    let b = (p_b - r * floor(p_b / r)) - h;
    let g = select(b, a, dot(a, a) < dot(b, b));
    return 0.5 - max(dot(abs(g), normalize(vec2<f32>(1.0, 1.7320508))), abs(g.x));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn seg_dist(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let t = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0e-6), 0.0, 1.0);
    return length(pa - ba * t);
}

fn read18(arr: array<vec4<f32>, 5>, i: i32) -> f32 {
    let idx = clamp(i, 0, 17);
    let g = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn load_ink(px: f32, py: f32, tw: f32, th: f32) -> f32 {
    let d = textureDimensions(t_ink);
    let ix = clamp(i32(floor((px / max(tw, 1.0)) * f32(d.x))), 0, i32(d.x) - 1);
    let iy = clamp(i32(floor((py / max(th, 1.0)) * f32(d.y))), 0, i32(d.y) - 1);
    return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn iso31_to_01(lin_in: f32) -> f32 {
    let a = max(safe_fin(lin_in), 0.0);
    if (a <= 1.0e-5) { return 0.0; }
    return clamp((20.0 * log(a) / log(10.0) + 64.0) / 58.0, 0.0, 1.0);
}

fn bell_db(log_f: f32, fc: f32, gain: f32, width: f32) -> f32 {
    let d = (log_f - log(fc)) / max(width, 0.08);
    return gain * exp(-d * d);
}

fn peq_curve_db(freq_hz: f32, preset_idx: i32) -> f32 {
    let lf = log(clamp(freq_hz, 20.0, 20000.0));
    if (preset_idx == 1) { // CINEMA REF
        return bell_db(lf, 55.0, 3.5, 0.65)
            + bell_db(lf, 400.0, -1.5, 0.72)
            + bell_db(lf, 3200.0, 2.5, 0.68)
            + bell_db(lf, 14000.0, -2.2, 0.62);
    } else if (preset_idx == 2) { // WARM ES
        return bell_db(lf, 75.0, 4.0, 0.75)
            + bell_db(lf, 250.0, 1.2, 0.85)
            + bell_db(lf, 9000.0, -2.4, 0.80);
    } else if (preset_idx == 3) { // DYNAMIC
        return bell_db(lf, 50.0, 5.5, 0.66)
            + bell_db(lf, 650.0, -2.5, 0.75)
            + bell_db(lf, 10500.0, 4.5, 0.70);
    }
    return 0.0;
}

// Evaluates lit phosphor emission for Mode 0 (18-Band Cinema RTA).
fn eval_mode0_rta(px: f32, py: f32, gate: f32, core_k: f32, punch: f32) -> vec3<f32> {
    let pr = u_vfd.plot_rect;
    let lx = px - pr.x;
    let ly = py - pr.y;
    if (lx < 0.0 || lx > pr.z || ly < 0.0 || ly > pr.w) { return vec3<f32>(0.0); }

    let amber = phosphor_hdr(vec3<f32>(1.00, 0.72, 0.30), 1.75);    // #FFB84D
    let cream = phosphor_hdr(vec3<f32>(1.00, 0.91, 0.68), 1.85);    // #FFE8AD
    let hot_core = phosphor_hdr(vec3<f32>(1.00, 0.94, 0.76), 2.05); // #FFF0C2
    let aqua = phosphor_hdr(vec3<f32>(0.37, 0.97, 0.87), 1.70);     // #5EF7DF
    let verm = phosphor_hdr(vec3<f32>(1.00, 0.34, 0.22), 1.85);     // #FF5738

    let col_w = pr.z / f32(NUM_BANDS);
    let bi = clamp(i32(floor(lx / max(col_w, 1.0))), 0, NUM_BANDS - 1);
    let u_col = fract(lx / max(col_w, 1.0));
    let pad_x = clamp(1.8 / max(col_w, 1.0), 0.10, 0.18);
    let in_col = smoothstep(pad_x - 0.02, pad_x + 0.02, u_col)
        * (1.0 - smoothstep(1.0 - pad_x - 0.02, 1.0 - pad_x + 0.02, u_col));

    let seg_h = pr.w / f32(NUM_SEGS);
    let py_bot = pr.w - ly;
    let si = clamp(i32(floor(py_bot / max(seg_h, 1.0))), 0, NUM_SEGS - 1);
    let v_seg = fract(py_bot / max(seg_h, 1.0));
    let pad_y = clamp(1.2 / max(seg_h, 1.0), 0.14, 0.26);
    let in_seg = smoothstep(pad_y - 0.04, pad_y + 0.04, v_seg)
        * (1.0 - smoothstep(1.0 - pad_y - 0.04, 1.0 - pad_y + 0.04, v_seg));
    let cell = in_col * in_seg;

    let lvl = read18(u_vfd.levels_18, bi) * gate;
    let pk = read18(u_vfd.peaks_18, bi) * gate;
    let lit_segs = i32(floor(lvl * f32(NUM_SEGS) + 0.05));
    let pk_seg = i32(floor(pk * f32(NUM_SEGS))) - 1;

    var emit = vec3<f32>(0.0);
    // Very faint unlit phosphor pad grid (strictly dark in silence).
    if (cell > 0.01) {
        emit += srgb_to_hdr(vec3<f32>(0.055, 0.044, 0.024)) * cell * 0.20;
    }

    if (cell > 0.01 && gate > 1.0e-4) {
        let is_bar = si < lit_segs && lvl > (1.0 / f32(NUM_SEGS) * 0.5);
        let is_peak = pk > (1.0 / f32(NUM_SEGS)) && si == clamp(pk_seg, 0, NUM_SEGS - 1) && si >= lit_segs;
        if (is_bar) {
            let core_mask = exp(-sq((u_col - 0.5) * 3.1)) * exp(-sq((v_seg - 0.5) * 2.8));
            var base_c = amber;
            if (si >= 20) {
                base_c = verm;
            } else if (si >= 16) {
                base_c = cream;
            }
            let lum = 0.92 + 0.62 * core_k * core_mask + 0.34 * punch * f32(si == lit_segs - 1);
            emit += mix(base_c, hot_core, core_mask * 0.20 * f32(si < 20)) * cell * lum;
        } else if (is_peak) {
            let pk_lum = 1.15 + 0.72 * core_k + 0.48 * punch;
            emit += aqua * cell * pk_lum;
        }
    }

    // Subtle horizontal dB tick markers every 6 segments on far margins.
    if (si == 5 || si == 11 || si == 16) {
        let tick = (1.0 - smoothstep(0.0, 0.9, abs(v_seg - 0.08) * seg_h))
            * (1.0 - smoothstep(0.0, 1.0, abs(lx - 2.0)) + 1.0 - smoothstep(0.0, 1.0, abs(lx - (pr.z - 2.0))));
        emit += srgb_to_hdr(vec3<f32>(0.22, 0.16, 0.08)) * clamp(tick, 0.0, 1.0) * 0.32;
    }
    return emit;
}

// Evaluates lit phosphor emission for Mode 1 (DCS 5.1 Virtual Acoustic Reflection Stage).
fn eval_mode1_stage(px: f32, py: f32, gate: f32, core_k: f32, sf_mode: i32, phase: f32) -> vec3<f32> {
    let pr = u_vfd.plot_rect;
    let lx = px - pr.x;
    let ly = py - pr.y;
    if (lx < 0.0 || lx > pr.z || ly < 0.0 || ly > pr.w) { return vec3<f32>(0.0); }

    let amber = phosphor_hdr(vec3<f32>(1.00, 0.72, 0.30), 1.75);
    let aqua = phosphor_hdr(vec3<f32>(0.37, 0.97, 0.87), 1.70);
    let verm = phosphor_hdr(vec3<f32>(1.00, 0.34, 0.22), 1.85);
    let dim_line = srgb_to_hdr(vec3<f32>(0.20, 0.15, 0.08));

    let p = vec2<f32>(lx, ly);
    let center = vec2<f32>(pr.z * 0.5, pr.w * 0.56);
    let rw = pr.z * 0.44;
    let rh = pr.w * 0.43;

    // Static dim architectural cinema room frame & listening crosshairs.
    let room_d = abs(sd_round_box(p - vec2<f32>(pr.z * 0.5, pr.w * 0.50), vec2<f32>(rw, rh), 8.0));
    var emit = dim_line * (1.0 - smoothstep(0.0, 1.15, room_d)) * 0.65;
    let cross_x = 1.0 - smoothstep(0.0, 0.9, abs(p.y - center.y));
    let cross_y = 1.0 - smoothstep(0.0, 0.9, abs(p.x - center.x));
    let in_room = step(abs(p.x - pr.z * 0.5), rw) * step(abs(p.y - pr.w * 0.50), rh);
    emit += dim_line * max(cross_x, cross_y) * in_room * 0.24;

    // Listener head icon at sweet spot.
    let head_d = abs(length(p - center) - min(pr.w * 0.068, 10.0));
    emit += srgb_to_hdr(vec3<f32>(0.28, 0.34, 0.32)) * (1.0 - smoothstep(0.0, 1.2, head_d)) * 0.55;

    // Speaker positions (L, C, R, SL, SR) inside top-down acoustic room.
    let spread = select(0.76, 0.88, sf_mode >= 3);
    let spk_l = vec2<f32>(center.x - rw * spread, pr.w * 0.14);
    let spk_c = vec2<f32>(center.x, pr.w * 0.12);
    let spk_r = vec2<f32>(center.x + rw * spread, pr.w * 0.14);
    let spk_sl = vec2<f32>(center.x - rw * 0.90, pr.w * 0.78);
    let spk_sr = vec2<f32>(center.x + rw * 0.90, pr.w * 0.78);
    let mid_e = safe_fin(u_vfd.audio_a.y) * gate;
    let side_e = safe_fin(u_vfd.audio_a.z) * gate;
    let sub_e = safe_fin(u_vfd.audio_a.w) * gate;
    let surround_on = sf_mode != 0;

    // 5 static speaker node ticks (dim when silent).
    for (var si: i32 = 0; si < 5; si++) {
        var sp = spk_l;
        var en = safe_fin(u_vfd.spk_lvls_a.x) * gate;
        var is_sur = false;
        if (si == 1) { sp = spk_c; en = mid_e; is_sur = true; }
        else if (si == 2) { sp = spk_r; en = safe_fin(u_vfd.spk_lvls_a.z) * gate; }
        else if (si == 3) { sp = spk_sl; en = side_e; is_sur = true; }
        else if (si == 4) { sp = spk_sr; en = side_e; is_sur = true; }

        let active_ch = !is_sur || surround_on;
        let tick_c = select(srgb_to_hdr(vec3<f32>(0.10, 0.08, 0.05)), srgb_to_hdr(vec3<f32>(0.36, 0.27, 0.13)), active_ch);
        let nd = length(p - sp);
        emit += tick_c * (1.0 - smoothstep(2.2, 4.0, nd)) * 0.55;

        if (active_ch && gate > 1.0e-4 && en > 0.02) {
            let ray_d = seg_dist(p, sp, center);
            let vec_c = select(amber, aqua, si == 3 || si == 4);
            emit += vec_c * (1.0 - smoothstep(0.0, 1.8, ray_d)) * en * (0.48 + 0.35 * core_k);
            // Early side-wall reflection bounces for surround/cinema modes.
            if (surround_on && (si == 0 || si == 2)) {
                let wall_pt = vec2<f32>(select(center.x - rw, center.x + rw, si == 2), pr.w * 0.44);
                let rd1 = seg_dist(p, sp, wall_pt);
                let rd2 = seg_dist(p, wall_pt, center);
                emit += aqua * (1.0 - smoothstep(0.0, 1.3, min(rd1, rd2))) * (en * 0.45 + side_e * 0.40);
            }
            // Live expanding harmonic wavefront arcs from speaker toward listener.
            let max_r = length(sp - center) * 1.05;
            for (var wi: i32 = 0; wi < 3; wi++) {
                let wf_r = fract(phase * 0.35 + f32(wi) * 0.333) * max_r;
                let ring = exp(-sq((nd - wf_r) / 2.2)) * (1.0 - wf_r / max_r);
                let in_arc = smoothstep(0.20, 0.72, dot(normalize(p - sp + vec2<f32>(1.0e-4)), normalize(center - sp)));
                emit += vec_c * ring * in_arc * en * (0.85 + 0.75 * core_k) * in_room;
            }
        }
    }

    // Bass subwoofer pressure wave centered at front stage.
    if (surround_on && sub_e > 0.02 && gate > 1.0e-4) {
        let sub_r = length(p - spk_c);
        let sw_wave = exp(-sq((sub_r - fract(phase * 0.22) * rw * 0.9) / 3.8));
        emit += verm * sw_wave * sub_e * 0.65 * in_room;
    }
    return emit;
}

// Evaluates lit phosphor emission for Mode 2 (3-Band Digital PEQ + 31-Band RTA Floor).
fn eval_mode2_peq(px: f32, py: f32, gate: f32, core_k: f32, eq_preset: i32) -> vec3<f32> {
    let pr = u_vfd.plot_rect;
    let lx = px - pr.x;
    let ly = py - pr.y;
    if (lx < 0.0 || lx > pr.z || ly < 0.0 || ly > pr.w) { return vec3<f32>(0.0); }

    let amber = phosphor_hdr(vec3<f32>(1.00, 0.72, 0.30), 1.75);
    let aqua = phosphor_hdr(vec3<f32>(0.37, 0.97, 0.87), 1.70);
    let dim_grid = srgb_to_hdr(vec3<f32>(0.18, 0.14, 0.07));
    let mid_y = pr.w * 0.50;

    var emit = vec3<f32>(0.0);
    // Horizontal dB graticule (+12, +6, 0, -6, -12 dB).
    for (var gi: i32 = 0; gi < 5; gi++) {
        let gy = pr.w * (0.08 + f32(gi) * 0.21);
        let is_zero = gi == 2;
        let dash = select(1.0, step(0.42, fract(lx / 8.0)), is_zero);
        emit += dim_grid * (1.0 - smoothstep(0.0, 0.95, abs(ly - gy))) * select(0.32, 0.60, is_zero) * dash;
    }
    // Vertical octave grid lines.
    for (var vi: i32 = 1; vi < 6; vi++) {
        let gx = pr.z * (f32(vi) / 6.0);
        emit += dim_grid * (1.0 - smoothstep(0.0, 0.95, abs(lx - gx))) * 0.26;
    }

    // Dimmed 31-band golden-amber IEC 61260 RTA floor (strictly 0.0 in silence).
    if (gate > 1.0e-4) {
        let bw = pr.z / 31.0;
        let bi = clamp(i32(floor(lx / max(bw, 1.0))), 0, 30);
        let u_b = fract(lx / max(bw, 1.0));
        let bar_m = smoothstep(0.14, 0.24, u_b) * (1.0 - smoothstep(0.76, 0.86, u_b));
        let iso = sonora_iso31_lrhp(bi);
        let rta_v = iso31_to_01(max(iso.x, iso.y)) * gate;
        let bar_h = rta_v * pr.w * 0.88;
        let py_bot = pr.w - ly;
        if (bar_m > 0.01 && py_bot <= bar_h && rta_v > 0.02) {
            let seg = smoothstep(0.18, 0.30, fract(py_bot / 4.0));
            emit += amber * bar_m * seg * 0.42 * (0.65 + 0.35 * py_bot / max(bar_h, 1.0));
        }
    }

    // Glowing ice-aqua parametric EQ response curve.
    let u_f = clamp(lx / max(pr.z, 1.0), 0.0, 1.0);
    let freq = 20.0 * pow(1000.0, u_f);
    let db = peq_curve_db(freq, eq_preset);
    let cy = mid_y - (db / 12.0) * (pr.w * 0.40);
    let d_curve = abs(ly - cy);
    let core_line = exp(-sq(d_curve / 1.45));
    let glow_line = exp(-sq(d_curve / 5.2));
    emit += aqua * (core_line * (1.30 + 0.80 * core_k) + glow_line * 0.26);
    return emit;
}

// Evaluates persistent right-hand 5.1 + LFE speaker configuration matrix.
fn eval_speaker_matrix(px: f32, py: f32, gate: f32, core_k: f32, sf_mode: i32) -> vec3<f32> {
    let sr = u_vfd.spk_rect;
    let lx = px - sr.x;
    let ly = py - sr.y;
    if (lx < 0.0 || lx > sr.z || ly < 0.0 || ly > sr.w) { return vec3<f32>(0.0); }

    let amber = phosphor_hdr(vec3<f32>(1.00, 0.72, 0.30), 1.75);
    let aqua = phosphor_hdr(vec3<f32>(0.37, 0.97, 0.87), 1.70);
    let verm = phosphor_hdr(vec3<f32>(1.00, 0.34, 0.22), 1.85);
    let frame_on = srgb_to_hdr(vec3<f32>(0.62, 0.46, 0.22)); // crisp, below silent threshold (R~158)
    let frame_off = srgb_to_hdr(vec3<f32>(0.16, 0.13, 0.08));
    let surround_on = sf_mode != 0;

    let cw = (sr.z - 8.0) / 3.0;
    let rh = (sr.w - 10.0) / 3.0;
    var emit = vec3<f32>(0.0);

    // 6 framed speaker boxes: [L][C][R], [SL] [SR], [SW]
    for (var i: i32 = 0; i < 6; i++) {
        var cx = sr.z * 0.5;
        var cy = rh * 0.5 + 1.0;
        var bw = cw * 0.42;
        var bh = rh * 0.40;
        var is_en = true;
        var lvl = 0.0;
        var fill_c = amber;

        if (i == 0) { // L
            cx = cw * 0.5 + 1.0; cy = rh * 0.5 + 1.0; lvl = safe_fin(u_vfd.spk_lvls_a.x);
        } else if (i == 1) { // C
            cx = cw * 1.5 + 4.0; cy = rh * 0.5 + 1.0; is_en = surround_on; lvl = safe_fin(u_vfd.spk_lvls_a.y); fill_c = aqua;
        } else if (i == 2) { // R
            cx = cw * 2.5 + 7.0; cy = rh * 0.5 + 1.0; lvl = safe_fin(u_vfd.spk_lvls_a.z);
        } else if (i == 3) { // SL
            cx = cw * 0.65 + 2.0; cy = rh * 1.5 + 5.0; bw = cw * 0.48; is_en = surround_on; lvl = safe_fin(u_vfd.spk_lvls_a.w); fill_c = aqua;
        } else if (i == 4) { // SR
            cx = cw * 2.35 + 6.0; cy = rh * 1.5 + 5.0; bw = cw * 0.48; is_en = surround_on; lvl = safe_fin(u_vfd.spk_lvls_b.x); fill_c = aqua;
        } else { // SW (LFE)
            cx = sr.z * 0.5; cy = rh * 2.5 + 8.5; bw = cw * 0.78; bh = rh * 0.38; is_en = surround_on; lvl = safe_fin(u_vfd.spk_lvls_b.y); fill_c = verm;
        }

        let bp = vec2<f32>(lx - cx, ly - cy);
        let d_box = sd_round_box(bp, vec2<f32>(bw, bh), 2.0);
        let border = 1.0 - smoothstep(0.0, 1.1, abs(d_box));
        emit += select(frame_off, frame_on, is_en) * border * select(0.55, 0.90, is_en);

        if (is_en && gate > 1.0e-4 && lvl > 0.03 && abs(bp.x) < bw - 3.0) {
            let meter_h = bh * 0.94;
            let y_from_bot = (bh - 3.0) - bp.y;
            let fill_h = meter_h * clamp(lvl * gate, 0.0, 1.0);
            if (y_from_bot >= 0.0 && y_from_bot <= fill_h) {
                let seg_m = smoothstep(0.16, 0.30, fract(y_from_bot / max(meter_h / 6.0, 2.0)));
                emit += fill_c * (0.76 + 0.45 * core_k) * seg_m;
            }
        }
    }
    return emit;
}

@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let tw = u_vfd.canvas.x;
    let th = u_vfd.canvas.y;
    let top_h = u_vfd.canvas.z;
    let bot_h = u_vfd.canvas.w;
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let dim_gain = clamp(safe_fin(u_vfd.optics.x), 0.25, 1.25);
    let core_k = clamp(safe_fin(u_vfd.optics.y), 0.0, 1.0);
    let wave_ph = safe_fin(u_vfd.optics.z);
    let gate = clamp(safe_fin(u_vfd.optics.w), 0.0, 1.0);
    let vfd_mode = i32(round(u_vfd.state_a.x));
    let sf_mode = i32(round(u_vfd.state_a.y));
    let eq_preset = i32(round(u_vfd.state_a.z));
    let is_muted = u_vfd.state_a.w > 0.5;
    let punch = clamp(safe_fin(u_vfd.audio_a.x), 0.0, 1.0) * gate;

    // 1. Deep smoked obsidian-amber mineral glass substrate (#060503).
    var emit = srgb_to_hdr(vec3<f32>(0.024, 0.020, 0.012));

    // 2. Five subtle 680 nm horizontal cathode heater filaments (kept dim below silent threshold).
    let fil_col = srgb_to_hdr(vec3<f32>(0.18, 0.045, 0.015));
    var fil_m = 0.0;
    for (var fi: i32 = 0; fi < 5; fi++) {
        let fy = th * (0.14 + f32(fi) * 0.18);
        fil_m = max(fil_m, exp(-sq((py - fy) / 0.85)));
    }
    emit += fil_col * fil_m * 0.22;

    // 3. Static header/footer/matrix separator hairlines.
    let rule_c = srgb_to_hdr(vec3<f32>(0.24, 0.18, 0.09));
    let h_top = 1.0 - smoothstep(0.0, 0.9, abs(py - top_h));
    let h_bot = 1.0 - smoothstep(0.0, 0.9, abs(py - (th - bot_h)));
    let v_spk = (1.0 - smoothstep(0.0, 0.9, abs(px - (u_vfd.spk_rect.x - 5.0))))
        * step(top_h, py) * step(py, th - bot_h);
    emit += rule_c * max(max(h_top, h_bot), v_spk) * 0.55;

    // 4. Primary phosphor emission (Mode 0 / Mode 1 / Mode 2) + persistent 5.1 matrix.
    var phos = vec3<f32>(0.0);
    if (vfd_mode == 1) {
        phos += eval_mode1_stage(px, py, gate, core_k, sf_mode, wave_ph);
    } else if (vfd_mode == 2) {
        phos += eval_mode2_peq(px, py, gate, core_k, eq_preset);
    } else {
        phos += eval_mode0_rta(px, py, gate, core_k, punch);
    }
    phos += eval_speaker_matrix(px, py, gate, core_k, sf_mode);

    // 5. High-DPI dot-matrix typography ink overlay (amber/cream header, aqua badges, vermilion MUTING).
    let ink = load_ink(px, py, tw, th);
    if (ink > 0.01) {
        let is_top = py < top_h;
        let is_right_top = is_top && px > tw * 0.78;
        let is_spk_lbl = px >= u_vfd.spk_rect.x - 2.0 && py >= top_h && py <= th - bot_h;
        var ink_c = srgb_to_hdr(vec3<f32>(0.96, 0.76, 0.40)); // warm amber
        if (is_right_top && is_muted) {
            ink_c = srgb_to_hdr(vec3<f32>(1.00, 0.36, 0.24));
        } else if (is_top && px < tw * 0.25) {
            ink_c = srgb_to_hdr(vec3<f32>(0.42, 0.96, 0.86)); // ice-aqua input badge
        } else if (is_spk_lbl) {
            ink_c = srgb_to_hdr(vec3<f32>(0.58, 0.44, 0.24)); // static bronze-amber (R~148 < 180)
        }
        phos += ink_c * ink * select(0.95, 1.18, is_top);
    }

    // 6. 3-plane VFD optical depth: 1.5 px mineral-glass ghost reflection + hex anode mesh + ZnO grain.
    let ghost_ink = load_ink(px - 1.5, py + 1.5, tw, th);
    let ghost_rta = select(vec3<f32>(0.0), eval_mode0_rta(px - 1.5, py + 1.5, gate, core_k, punch), vfd_mode == 0);
    let mesh = mix(0.84, 1.00, smoothstep(0.03, 0.14, hex_mesh_edge_dist(vec2<f32>(px, py) * 0.28)));
    let grain = zno_grain(px, py);
    emit += (phos * mesh * grain + (ghost_rta + srgb_to_hdr(vec3<f32>(0.95, 0.75, 0.38)) * ghost_ink) * 0.055) * dim_gain;

    // 7. Subtle smoked glass inner cavity vignette.
    let vx = (px / max(tw, 1.0)) * 2.0 - 1.0;
    let vy = (py / max(th, 1.0)) * 2.0 - 1.0;
    emit *= (1.0 - 0.14 * clamp(vx * vx * 0.65 + vy * vy * 0.85, 0.0, 1.0));
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(max(emit, vec3<f32>(0.0)), 1.0));
}
