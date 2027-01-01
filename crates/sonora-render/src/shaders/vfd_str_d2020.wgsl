// Bespoke 3-Plane Dual-Zone VFD Compute Shader: 1990 Sony STR-D2020 130W DSP Receiver
// Compiled with GROUP0_WGSL_HEADER prepended (sonora_iso31_lrhp & sonora_transient_punch).
//   Mode 0: Left 38% 3-Band PEQ + DBFB contour curve | Right 62% 11-Band x 20-seg Ice-Aqua/Amber/Coral VFD
//   Mode 1: Left 78% Full-Width 11-Band VFD RTA       | Right 22% Dual L/R 130W/8ohm peak ladder
//   Mode 2: Left 55% Surround 15..30 ms delay stage   | Right 45% 11-Band VFD RTA

struct VfdStrD2020Uniform {
    canvas: vec4<f32>,       // [tw, th, top_h, bot_h]
    left_rect: vec4<f32>,
    right_rect: vec4<f32>,
    optics: vec4<f32>,       // [dimmer_gain, phosphor_gain, silent_gate, punch]
    state_a: vec4<f32>,      // [vfd_mode, dbfb_on, peq_on, surr_mode]
    state_b: vec4<f32>,      // [input_idx, muted, dbfb_contour_db, mirror_host_eq]
    badge_info: vec4<f32>,   // [dbfb_x0, dbfb_x1, speakers_a, speakers_b]
    audio_a: vec4<f32>,      // [lr_l, lr_r, lr_pk_l, lr_pk_r]
    tone_gains: vec4<f32>,   // [bass_db, mid_db, treble_db, wave_phase]
    levels_11: array<vec4<f32>, 3>,
    peaks_11: array<vec4<f32>, 3>,
    host_eq_16: array<vec4<f32>, 4>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdStrD2020Uniform;
@group(1) @binding(2) var t_ink: texture_2d<f32>;

const PI: f32 = 3.14159265;
const NUM_BANDS: i32 = 11;
const NUM_SEGS: i32 = 20;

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

fn read11(arr: array<vec4<f32>, 3>, i: i32) -> f32 {
    let idx = clamp(i, 0, 10);
    let g = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn read_host_eq(i: i32) -> f32 {
    let idx = clamp(i, 0, 15);
    let g = u_vfd.host_eq_16[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn load_ink(px: f32, py: f32, top_h: f32, bot_h: f32, th: f32) -> f32 {
    let d = textureDimensions(t_ink);
    let ix = clamp(i32(floor(px)), 0, i32(d.x) - 1);
    if (py < top_h) {
        let iy = clamp(i32(floor(py)), 0, max(i32(top_h) - 1, 0));
        return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
    } else if (py >= th - bot_h) {
        let iy = clamp(i32(floor(top_h + (py - (th - bot_h)))), 0, i32(d.y) - 1);
        return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
    }
    return 0.0;
}

fn iso31_to_01(lin_in: f32) -> f32 {
    let a = max(safe_fin(lin_in), 0.0);
    if (a <= 1.0e-5) { return 0.0; }
    return clamp((20.0 * log(a) / log(10.0) + 64.0) / 58.0, 0.0, 1.0);
}

fn bell_db(hz: f32, fc: f32, gain_db: f32, bw_oct: f32) -> f32 {
    if (abs(gain_db) < 0.02) { return 0.0; }
    let oct = log(max(hz, 20.0) / max(fc, 20.0)) / log(2.0);
    return gain_db * exp(-sq(oct / bw_oct) * 1.45);
}

fn eval_curve_db(u_f: f32) -> f32 {
    if (u_vfd.state_b.w > 0.5) {
        let fp = clamp(u_f, 0.0, 1.0) * 15.0;
        let i0 = i32(floor(fp));
        return mix(read_host_eq(i0), read_host_eq(min(i0 + 1, 15)), fract(fp));
    }
    let hz = 20.0 * pow(1000.0, clamp(u_f, 0.0, 1.0));
    var db = 0.0;
    if (u_vfd.state_a.z > 0.5) {
        db += bell_db(hz, 100.0, u_vfd.tone_gains.x, 1.10);
        db += bell_db(hz, 1000.0, u_vfd.tone_gains.y, 0.95);
        db += bell_db(hz, 10000.0, u_vfd.tone_gains.z, 1.15);
    }
    if (u_vfd.state_a.y > 0.5) {
        let oct = log(max(hz, 20.0) / 55.0) / log(2.0);
        db += clamp(u_vfd.state_b.z, 0.0, 12.0) * exp(-oct * oct * 1.15);
    }
    return clamp(db, -12.0, 12.0);
}

fn eval_peq_dbfb(px: f32, py: f32, zr: vec4<f32>, gate: f32, phos_g: f32) -> vec3<f32> {
    let lx = px - zr.x;
    let ly = py - zr.y;
    if (lx < 0.0 || lx > zr.z || ly < 0.0 || ly > zr.w) { return vec3<f32>(0.0); }
    var emit = vec3<f32>(0.0);
    let dim_grid = srgb_to_hdr(vec3<f32>(0.10, 0.22, 0.22));
    let amber_dim = srgb_to_hdr(vec3<f32>(0.42, 0.29, 0.11));
    let amber_hot = phosphor_hdr(vec3<f32>(1.00, 0.690, 0.251), 1.62 * phos_g);
    let coral_dim = srgb_to_hdr(vec3<f32>(0.44, 0.19, 0.12));
    let coral_hot = phosphor_hdr(vec3<f32>(1.00, 0.365, 0.239), 1.82 * phos_g);
    let aqua_hot = phosphor_hdr(vec3<f32>(0.306, 0.949, 0.894), 1.45 * phos_g);
    let mid_y = zr.w * 0.50;

    for (var gi = 0; gi < 5; gi = gi + 1) {
        let gy = zr.w * (0.10 + f32(gi) * 0.20);
        let dash = select(1.0, step(0.42, fract(lx / 7.0)), gi == 2);
        emit += dim_grid * (1.0 - smoothstep(0.0, 0.9, abs(ly - gy))) * select(0.28, 0.56, gi == 2) * dash;
    }
    for (var vi = 1; vi < 5; vi = vi + 1) {
        emit += dim_grid * (1.0 - smoothstep(0.0, 0.9, abs(lx - zr.z * f32(vi) * 0.20))) * 0.24;
    }

    // Subtle multi-rate IEC 61260 live floor strictly gated to 0 in silence.
    if (gate > 1.0e-4) {
        let bw = zr.z / 31.0;
        let bi = clamp(i32(floor(lx / max(bw, 1.0))), 0, 30);
        let ub = fract(lx / max(bw, 1.0));
        let bm = smoothstep(0.16, 0.26, ub) * (1.0 - smoothstep(0.74, 0.84, ub));
        let iso = sonora_iso31_lrhp(bi);
        let rv = iso31_to_01(max(iso.x, iso.y)) * gate;
        let py_b = zr.w - ly;
        if (bm > 0.01 && py_b <= rv * zr.w * 0.86 && rv > 0.02) {
            emit += aqua_hot * bm * smoothstep(0.18, 0.30, fract(py_b / 4.0)) * 0.24;
        }
    }

    let show_nodes = u_vfd.state_b.w < 0.5 && u_vfd.state_a.z > 0.5;
    let r_n = max(zr.w * 0.028, 2.5);
    var node_mask = 0.0;
    if (show_nodes) {
        for (var ni = 0; ni < 3; ni = ni + 1) {
            let nu = select(select(0.2330, 0.5663, ni == 1), 0.8997, ni == 2);
            let ny = mid_y - (eval_curve_db(nu) / 12.0) * (zr.w * 0.40);
            let nd = length(vec2<f32>(lx, ly) - vec2<f32>(nu * zr.z, ny));
            node_mask = max(node_mask, 1.0 - smoothstep(r_n * 0.65, r_n * 1.15, nd));
        }
    }

    // Mask curve behind anchor pills so static pixels never stack above silent threshold.
    let u_f = clamp(lx / max(zr.z, 1.0), 0.0, 1.0);
    let cy = mid_y - (eval_curve_db(u_f) / 12.0) * (zr.w * 0.40);
    let cd = abs(ly - cy);
    let c_col = mix(amber_dim, amber_hot, clamp(gate * 0.90, 0.0, 1.0));
    emit += c_col * (exp(-sq(cd / 1.4)) * 0.88 + exp(-sq(cd / 4.4)) * 0.22 * gate) * (1.0 - node_mask);

    if (show_nodes) {
        for (var ni = 0; ni < 3; ni = ni + 1) {
            let nu = select(select(0.2330, 0.5663, ni == 1), 0.8997, ni == 2);
            let ny = mid_y - (eval_curve_db(nu) / 12.0) * (zr.w * 0.40);
            let nd = length(vec2<f32>(lx, ly) - vec2<f32>(nu * zr.z, ny));
            let nc = mix(coral_dim, coral_hot, clamp(gate * 0.92, 0.0, 1.0));
            emit += nc * (1.0 - smoothstep(r_n * 0.65, r_n * 1.15, nd)) * 0.86;
        }
    }
    return emit;
}

fn eval_rta_11(px: f32, py: f32, zr: vec4<f32>, gate: f32, phos_g: f32, punch: f32) -> vec3<f32> {
    let lx = px - zr.x;
    let ly = py - zr.y;
    if (lx < 0.0 || lx > zr.z || ly < 0.0 || ly > zr.w) { return vec3<f32>(0.0); }
    let aqua = phosphor_hdr(vec3<f32>(0.306, 0.949, 0.894), 1.48 * phos_g);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.690, 0.251), 1.56 * phos_g);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.365, 0.239), 1.78 * phos_g);

    let col_w = zr.z / f32(NUM_BANDS);
    let bi = clamp(i32(floor(lx / max(col_w, 1.0))), 0, NUM_BANDS - 1);
    let uc = fract(lx / max(col_w, 1.0));
    let pad_x = clamp(2.2 / max(col_w, 1.0), 0.11, 0.20);
    let in_col = smoothstep(pad_x - 0.02, pad_x + 0.02, uc) * (1.0 - smoothstep(1.0 - pad_x - 0.02, 1.0 - pad_x + 0.02, uc));
    let seg_h = zr.w / f32(NUM_SEGS);
    let py_b = zr.w - ly;
    let si = clamp(i32(floor(py_b / max(seg_h, 1.0))), 0, NUM_SEGS - 1);
    let vs = fract(py_b / max(seg_h, 1.0));
    let pad_y = clamp(1.3 / max(seg_h, 1.0), 0.14, 0.26);
    let cell = in_col * smoothstep(pad_y - 0.04, pad_y + 0.04, vs) * (1.0 - smoothstep(1.0 - pad_y - 0.04, 1.0 - pad_y + 0.04, vs));
    var emit = vec3<f32>(0.0);
    if (cell > 0.01) { emit += srgb_to_hdr(vec3<f32>(0.032, 0.052, 0.056)) * cell * 0.24; }
    if (cell > 0.01 && gate > 1.0e-4) {
        let lvl = read11(u_vfd.levels_11, bi) * gate;
        let pk = read11(u_vfd.peaks_11, bi) * gate;
        let lit = i32(floor(lvl * f32(NUM_SEGS) + 0.05));
        let pk_s = i32(floor(pk * f32(NUM_SEGS))) - 1;
        if (si < lit && lvl > (0.5 / f32(NUM_SEGS))) {
            let core_m = exp(-sq((uc - 0.5) * 3.0)) * exp(-sq((vs - 0.5) * 2.6));
            let bc = select(select(aqua, amber, si >= 13), coral, si >= 17);
            emit += bc * cell * (0.94 + 0.34 * core_m + 0.26 * punch * f32(si == lit - 1));
        } else if (pk > (1.0 / f32(NUM_SEGS)) && si == clamp(pk_s, 0, NUM_SEGS - 1) && si >= lit) {
            emit += select(aqua, coral, si >= 17) * cell * (1.26 + 0.38 * punch);
        }
    }
    return emit;
}

fn eval_lr_ladder(px: f32, py: f32, zr: vec4<f32>, gate: f32, phos_g: f32) -> vec3<f32> {
    let lx = px - zr.x;
    let ly = py - zr.y;
    if (lx < 0.0 || lx > zr.z || ly < 0.0 || ly > zr.w) { return vec3<f32>(0.0); }
    let aqua = phosphor_hdr(vec3<f32>(0.306, 0.949, 0.894), 1.48 * phos_g);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.690, 0.251), 1.56 * phos_g);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.365, 0.239), 1.78 * phos_g);

    let col_w = zr.z * 0.5;
    let ch = select(0, 1, lx >= col_w);
    let uc = fract(lx / max(col_w, 1.0));
    let in_col = smoothstep(0.16, 0.22, uc) * (1.0 - smoothstep(0.78, 0.84, uc));
    let seg_h = zr.w / f32(NUM_SEGS);
    let py_b = zr.w - ly;
    let si = clamp(i32(floor(py_b / max(seg_h, 1.0))), 0, NUM_SEGS - 1);
    let vs = fract(py_b / max(seg_h, 1.0));
    let pad_y = clamp(1.3 / max(seg_h, 1.0), 0.14, 0.26);
    let cell = in_col * smoothstep(pad_y - 0.04, pad_y + 0.04, vs) * (1.0 - smoothstep(1.0 - pad_y - 0.04, 1.0 - pad_y + 0.04, vs));
    var emit = vec3<f32>(0.0);
    if (cell > 0.01) { emit += srgb_to_hdr(vec3<f32>(0.032, 0.052, 0.056)) * cell * 0.24; }
    if (cell > 0.01 && gate > 1.0e-4) {
        let lvl = select(safe_fin(u_vfd.audio_a.x), safe_fin(u_vfd.audio_a.y), ch == 1) * gate;
        let pk = select(safe_fin(u_vfd.audio_a.z), safe_fin(u_vfd.audio_a.w), ch == 1) * gate;
        let lit = i32(floor(lvl * f32(NUM_SEGS) + 0.05));
        let pk_s = i32(floor(pk * f32(NUM_SEGS))) - 1;
        if (si < lit && lvl > (0.5 / f32(NUM_SEGS))) {
            emit += select(select(aqua, amber, si >= 13), coral, si >= 17) * cell * 1.05;
        } else if (pk > (1.0 / f32(NUM_SEGS)) && si == clamp(pk_s, 0, NUM_SEGS - 1) && si >= lit) {
            emit += coral * cell * 1.25;
        }
    }
    return emit;
}

fn eval_surround_stage(px: f32, py: f32, zr: vec4<f32>, gate: f32, phos_g: f32) -> vec3<f32> {
    let lx = px - zr.x;
    let ly = py - zr.y;
    if (lx < 0.0 || lx > zr.z || ly < 0.0 || ly > zr.w) { return vec3<f32>(0.0); }
    var emit = vec3<f32>(0.0);
    let dim_grid = srgb_to_hdr(vec3<f32>(0.10, 0.22, 0.22));
    let aqua = phosphor_hdr(vec3<f32>(0.306, 0.949, 0.894), 1.55 * phos_g);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.690, 0.251), 1.48 * phos_g);
    let room_cx = zr.z * 0.50;
    let room_cy = zr.w * 0.54;
    let rw = zr.z * 0.36;
    let rh = zr.w * 0.34;
    let rx_d = max(abs(lx - room_cx) - rw, abs(ly - room_cy) - rh);
    emit += dim_grid * exp(-sq(rx_d / 1.1)) * 0.62;
    emit += dim_grid * (1.0 - smoothstep(0.0, 0.9, abs(lx - room_cx))) * 0.22;
    emit += dim_grid * (1.0 - smoothstep(0.0, 0.9, abs(ly - room_cy))) * 0.22;

    // 4 static corner speaker nodes (dim below silent threshold when idle).
    let spk_pts = array<vec2<f32>, 4>(
        vec2<f32>(room_cx - rw * 0.78, room_cy - rh * 0.72),
        vec2<f32>(room_cx + rw * 0.78, room_cy - rh * 0.72),
        vec2<f32>(room_cx - rw * 0.78, room_cy + rh * 0.72),
        vec2<f32>(room_cx + rw * 0.78, room_cy + rh * 0.72),
    );
    let sf = i32(round(u_vfd.state_a.w));
    for (var i = 0; i < 4; i = i + 1) {
        let sd = length(vec2<f32>(lx, ly) - spk_pts[i]);
        let active_rear = (i >= 2) && sf > 0;
        let base_c = select(dim_grid, srgb_to_hdr(vec3<f32>(0.42, 0.28, 0.11)), active_rear);
        emit += mix(base_c, select(aqua, amber, active_rear), gate * 0.85) * (1.0 - smoothstep(2.0, 4.0, sd)) * 0.85;
    }

    // Dynamic expanding early-reflection & rear-delay arcs strictly gated to 0.0 in silence.
    let e_lr = max(safe_fin(u_vfd.audio_a.x), safe_fin(u_vfd.audio_a.y)) * gate;
    if (gate > 1.0e-4 && e_lr > 0.02) {
        let delay_scale = select(0.45, 0.65 + f32(sf) * 0.16, sf > 0);
        let ph = safe_fin(u_vfd.tone_gains.w);
        for (var ai = 0; ai < 3; ai = ai + 1) {
            let rad = (0.20 + fract(ph * 0.22 + f32(ai) * 0.333) * 0.85) * min(rw, rh) * delay_scale * 1.45;
            let ring_d = abs(length(vec2<f32>(lx - room_cx, ly - room_cy)) - rad);
            let fade = (1.0 - rad / max(min(rw, rh) * 1.5, 1.0));
            emit += select(aqua, amber, ai == 2) * exp(-sq(ring_d / 1.45)) * max(fade, 0.0) * e_lr * 0.95;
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
    let dim_g = clamp(safe_fin(u_vfd.optics.x), 0.25, 1.25);
    let phos_g = clamp(safe_fin(u_vfd.optics.y), 0.45, 1.65);
    let gate = clamp(safe_fin(u_vfd.optics.z), 0.0, 1.0);
    let punch = clamp(safe_fin(u_vfd.optics.w), 0.0, 1.0) * gate;
    let vfd_mode = i32(round(u_vfd.state_a.x));
    let dbfb_on = u_vfd.state_a.y > 0.5;
    let is_tuner = i32(round(u_vfd.state_b.x)) == 3;
    let is_muted = u_vfd.state_b.y > 0.5;

    // 1. Deep smoked charcoal-cyan mineral glass substrate (#040607).
    var emit = srgb_to_hdr(vec3<f32>(0.015, 0.022, 0.026));
    // 2. Five subtle 680 nm horizontal cathode heater filaments.
    var fil_m = 0.0;
    for (var fi = 0; fi < 5; fi = fi + 1) {
        fil_m = max(fil_m, exp(-sq((py - th * (0.14 + f32(fi) * 0.18)) / 0.85)));
    }
    emit += srgb_to_hdr(vec3<f32>(0.15, 0.036, 0.014)) * fil_m * 0.20;

    // 3. Static header/footer and zone divider hairlines.
    let rule_c = srgb_to_hdr(vec3<f32>(0.10, 0.22, 0.22));
    let h_top = 1.0 - smoothstep(0.0, 0.9, abs(py - top_h));
    let h_bot = 1.0 - smoothstep(0.0, 0.9, abs(py - (th - bot_h)));
    let div_x = u_vfd.right_rect.x - 4.0;
    let v_mid = (1.0 - smoothstep(0.0, 0.9, abs(px - div_x))) * step(top_h, py) * step(py, th - bot_h);
    emit += rule_c * max(max(h_top, h_bot), v_mid) * 0.55;

    // 4. Dual-zone live VFD body.
    var phos = vec3<f32>(0.0);
    var ghost_src = vec3<f32>(0.0);
    if (vfd_mode == 1) {
        phos = eval_rta_11(px, py, u_vfd.left_rect, gate, phos_g, punch)
            + eval_lr_ladder(px, py, u_vfd.right_rect, gate, phos_g);
        ghost_src = eval_rta_11(px - 1.5, py + 1.5, u_vfd.left_rect, gate, phos_g, punch) * gate;
    } else if (vfd_mode == 2) {
        phos = eval_surround_stage(px, py, u_vfd.left_rect, gate, phos_g)
            + eval_rta_11(px, py, u_vfd.right_rect, gate, phos_g, punch);
        ghost_src = eval_rta_11(px - 1.5, py + 1.5, u_vfd.right_rect, gate, phos_g, punch) * gate;
    } else {
        phos = eval_peq_dbfb(px, py, u_vfd.left_rect, gate, phos_g)
            + eval_rta_11(px, py, u_vfd.right_rect, gate, phos_g, punch);
        ghost_src = eval_rta_11(px - 1.5, py + 1.5, u_vfd.right_rect, gate, phos_g, punch) * gate;
    }

    // 5. 1:1 native-DPI dot-matrix typography ink overlay.
    let ink = load_ink(px, py, top_h, bot_h, th);
    var ink_emit = vec3<f32>(0.0);
    if (ink > 0.01) {
        let is_top = py < top_h;
        var ic = srgb_to_hdr(vec3<f32>(0.34, 0.94, 0.88));
        if (is_top && px >= u_vfd.badge_info.x && px <= u_vfd.badge_info.y) {
            ic = select(srgb_to_hdr(vec3<f32>(0.24, 0.30, 0.32)), phosphor_hdr(vec3<f32>(1.00, 0.365, 0.239), 1.42 * phos_g), dbfb_on);
        } else if (is_top && px > tw * 0.82 && is_muted) {
            ic = phosphor_hdr(vec3<f32>(1.00, 0.365, 0.239), 1.38 * phos_g);
        } else if (is_top && is_tuner && px < tw * 0.64) {
            ic = srgb_to_hdr(vec3<f32>(1.00, 0.72, 0.30));
        } else if (is_top && px > tw * 0.43 && px < u_vfd.badge_info.x) {
            ic = srgb_to_hdr(vec3<f32>(0.96, 0.70, 0.32));
        }
        ink_emit = ic * ink * select(0.90, 1.15, is_top);
    }

    // 6. 3-plane optical depth: 1.5 px glass ghost reflection + hex anode mesh + ZnO grain.
    let ghost_ink = load_ink(px - 1.5, py + 1.5, top_h, bot_h, th);
    let mesh = mix(0.84, 1.00, smoothstep(0.03, 0.14, hex_mesh_edge_dist(vec2<f32>(px, py) * 0.28)));
    emit += ((phos + ink_emit) * mesh * zno_grain(px, py)
        + (ghost_src + srgb_to_hdr(vec3<f32>(0.34, 0.94, 0.88)) * ghost_ink) * 0.055) * dim_g;

    let vx = (px / max(tw, 1.0)) * 2.0 - 1.0;
    let vy = (py / max(th, 1.0)) * 2.0 - 1.0;
    emit *= (1.0 - 0.14 * clamp(vx * vx * 0.65 + vy * vy * 0.85, 0.0, 1.0));
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(max(emit, vec3<f32>(0.0)), 1.0));
}
