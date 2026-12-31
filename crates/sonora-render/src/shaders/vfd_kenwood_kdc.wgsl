// Bespoke 1:1 Native-Pixel Dual-Zone 64-Color Fine-Dot FL Display Shader
// Kenwood eXcelon KDC-X969 3D MASK D.S.P. Spectrum Analyzer
// Compiled with GROUP0_WGSL_HEADER prepended (uses sonora_iso31_lrhp & sonora_transient_punch).
//   0 = 3D Waterfall Mountain Ridges (6 x 24 perspective rows + depth ribs)
//   1 = G-Analyzer Twin Telemetry Gauges (Bass Drive BAR + Stereo Lateral G)
//   2 = 64-Color Prism Skyline + 38% Mirrored Water-Ripple Reflection
//   3 = System Q-EX Parametric + System E's+ Active Crossover Curve over 31-Band RTA

struct VfdKenwoodKdcUniform {
    canvas: vec4<f32>,    // [total_w, total_h, x_split, top_h]
    plot_rect: vec4<f32>, // [plot_x0, plot_y0, plot_w, plot_h]
    sub_rect: vec4<f32>,  // [sub_x0, sub_y0, sub_w, sub_h]
    bar_meta: vec4<f32>,  // [bot_h, dimmer_gain, phosphor_core, ripple_phase]
    state_a: vec4<f32>,   // [disp_mode, illum_mode, att_active, silent_gate]
    dsp_a: vec4<f32>,     // [sys_q_preset, srs_wow_mode, bms_boost_step, es_xover_mode]
    tone_db: vec4<f32>,   // [bass_db, mid_db, treb_db, transient_punch]
    gauges: vec4<f32>,    // [gauge_bass_bar, gauge_lat_g, 0, 0]
    sub_l_8: array<vec4<f32>, 2>,
    sub_r_8: array<vec4<f32>, 2>,
    levels_24: array<vec4<f32>, 6>,
    peaks_24: array<vec4<f32>, 6>,
    waterfall: array<vec4<f32>, 36>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdKenwoodKdcUniform;
@group(1) @binding(2) var t_ink: texture_2d<f32>;

const PI: f32 = 3.14159265;
const NUM_BANDS: i32 = 24;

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

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(127.1, 311.7));
    p += dot(p, p + vec2<f32>(34.23, 34.23));
    return fract(p.x * p.y);
}

fn zno_grain(px: f32, py: f32) -> f32 {
    return 0.93 + 0.14 * hash21(floor(vec2<f32>(px, py)) * 0.77 + vec2<f32>(9.1, 31.7));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn seg_dist(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0e-6), 0.0, 1.0);
    return length(pa - ba * h);
}

fn read8(arr: array<vec4<f32>, 2>, i: i32) -> f32 {
    let idx = clamp(i, 0, 7);
    let g = arr[idx / 4];
    let s = idx % 4;
    if (s == 0) { return safe_fin(g.x); }
    if (s == 1) { return safe_fin(g.y); }
    if (s == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn read24(arr: array<vec4<f32>, 6>, i: i32) -> f32 {
    let idx = clamp(i, 0, 23);
    let g = arr[idx / 4];
    let s = idx % 4;
    if (s == 0) { return safe_fin(g.x); }
    if (s == 1) { return safe_fin(g.y); }
    if (s == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn read_wf(r: i32, c: i32) -> f32 {
    let rr = clamp(r, 0, 5);
    let cc = clamp(c, 0, 23);
    let g = u_vfd.waterfall[rr * 6 + cc / 4];
    let s = cc % 4;
    if (s == 0) { return safe_fin(g.x); }
    if (s == 1) { return safe_fin(g.y); }
    if (s == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn wf_interp(r: i32, u: f32) -> f32 {
    let pos = clamp(u, 0.0, 1.0) * f32(NUM_BANDS - 1);
    let c0 = clamp(i32(floor(pos)), 0, NUM_BANDS - 1);
    let c1 = min(c0 + 1, NUM_BANDS - 1);
    return mix(read_wf(r, c0), read_wf(r, c1), pos - f32(c0));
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

fn prism64_color(t_in: f32) -> vec3<f32> {
    let t = clamp(t_in, 0.0, 1.0);
    let c0 = vec3<f32>(0.22, 0.74, 0.97); // #38BDF8 electric cyan
    let c1 = vec3<f32>(0.20, 0.83, 0.60); // #34D399 emerald
    let c2 = vec3<f32>(0.98, 0.75, 0.14); // #FBBF24 gold
    let c3 = vec3<f32>(0.98, 0.57, 0.24); // #FB923C tangerine
    let c4 = vec3<f32>(0.96, 0.25, 0.37); // #F43F5E crimson
    if (t < 0.25) { return mix(c0, c1, t * 4.0); }
    if (t < 0.50) { return mix(c1, c2, (t - 0.25) * 4.0); }
    if (t < 0.75) { return mix(c2, c3, (t - 0.50) * 4.0); }
    return mix(c3, c4, (t - 0.75) * 4.0);
}

// Left 1/4 8-band dual-stereo (L/R) vertical fine-dot sub-spectrum
fn left_sub_spectrum(px: f32, py: f32, sr: vec4<f32>, gate: f32, core: f32) -> vec3<f32> {
    if (px < sr.x || px > sr.x + sr.z || py < sr.y || py > sr.y + sr.w) {
        return vec3<f32>(0.0);
    }
    let ghost = srgb_to_hdr(vec3<f32>(0.036, 0.062, 0.088));
    let bw = sr.z / 8.0;
    let bi = clamp(i32(floor((px - sr.x) / max(bw, 1.0))), 0, 7);
    let lx = px - (sr.x + f32(bi) * bw);
    let is_r = lx >= bw * 0.5;
    let bar_cx = sr.x + (f32(bi) + select(0.27, 0.73, is_r)) * bw;
    let bar_hw = max(bw * 0.17, 1.0);
    let n_rows = 12;
    let rstep = sr.w / f32(n_rows);
    let fb = (sr.y + sr.w) - py;
    let ri = clamp(i32(floor(fb / max(rstep, 0.5))), 0, n_rows - 1);
    let cy = (sr.y + sr.w) - (f32(ri) + 0.5) * rstep;
    let d = sd_round_box(vec2<f32>(px - bar_cx, py - cy), vec2<f32>(bar_hw, max(rstep * 0.34, 0.8)), 0.4);
    let cov = 1.0 - smoothstep(-0.4, 0.5, d);
    if (cov <= 0.001) { return vec3<f32>(0.0); }
    let lv = select(read8(u_vfd.sub_l_8, bi), read8(u_vfd.sub_r_8, bi), is_r) * gate;
    let lit = select(0, clamp(i32(floor(lv * f32(n_rows) + 0.15)), 0, n_rows), lv >= 0.02);
    if (ri < lit) {
        let col = prism64_color(f32(ri) / f32(n_rows - 1));
        return col * (1.05 + 0.55 * core) * cov * zno_grain(px, py);
    }
    return ghost * cov * 0.80;
}

// Mode 0: Signature 64-color 3D perspective Waterfall Mountain Ridges
fn mode0_waterfall(px: f32, py: f32, pr: vec4<f32>, gate: f32, core: f32) -> vec3<f32> {
    var emit = vec3<f32>(0.0);
    let cyan = vec3<f32>(0.22, 0.74, 0.97);
    let r_cols = array<vec3<f32>, 6>(
        vec3<f32>(0.22, 0.74, 0.97), // r=0 electric cyan #38BDF8
        vec3<f32>(0.20, 0.83, 0.60), // r=1 emerald #34D399
        vec3<f32>(0.98, 0.75, 0.14), // r=2 gold #FBBF24
        vec3<f32>(0.98, 0.57, 0.24), // r=3 tangerine #FB923C
        vec3<f32>(0.96, 0.25, 0.37), // r=4 crimson #F43F5E
        vec3<f32>(0.84, 0.16, 0.32), // r=5 deep crimson
    );

    // Static dim perspective horizon frame (always visible even in silence)
    let vp_x = pr.x + pr.z * 0.50;
    for (var fi = 0; fi < 6; fi = fi + 1) {
        let df = f32(fi) / 5.0;
        let bx = pr.z * (0.49 - 0.14 * df);
        let by = (pr.y + pr.w * 0.92) - df * pr.w * 0.52;
        if (abs(py - by) < 0.7 && abs(px - vp_x) <= bx) {
            emit += cyan * 0.042 * (1.0 - smoothstep(0.0, 0.7, abs(py - by)));
        }
    }
    for (var gi = 0; gi < 5; gi = gi + 1) {
        let u = f32(gi) / 4.0;
        let p0 = vec2<f32>(vp_x + (u - 0.5) * pr.z * 0.98, pr.y + pr.w * 0.92);
        let p1 = vec2<f32>(vp_x + (u - 0.5) * pr.z * 0.70, pr.y + pr.w * 0.40);
        let dg = seg_dist(vec2<f32>(px, py), p0, p1);
        if (dg < 0.8) { emit += cyan * 0.028 * (1.0 - smoothstep(0.0, 0.8, dg)); }
    }

    // Back-to-front receding mountain ridges (r = 5 down to 0)
    let max_amp = pr.w * 0.46;
    for (var r = 5; r >= 0; r = r - 1) {
        let df = f32(r) / 5.0;
        let row_hw = pr.z * (0.49 - 0.14 * df);
        let base_y = (pr.y + pr.w * 0.92) - df * pr.w * 0.52;
        if (px >= vp_x - row_hw - 2.0 && px <= vp_x + row_hw + 2.0) {
            let u = clamp((px - (vp_x - row_hw)) / max(2.0 * row_hw, 1.0), 0.0, 1.0);
            let h_val = wf_interp(r, u) * gate;
            let amp = h_val * max_amp * (1.0 - 0.30 * df);
            let y_top = base_y - amp;
            if (h_val > 0.002) {
                if (py > y_top && py <= base_y) {
                    let grad = 1.0 - (py - y_top) / max(amp, 1.0);
                    let fill_c = r_cols[r] * (0.12 + 0.24 * grad);
                    emit = mix(emit, fill_c * (0.9 + 0.3 * core), 0.76);
                }
                // Glowing 1.6 px ridge crest + 1.5 px mineral-glass ghost reflection
                let dc = abs(py - y_top);
                if (dc < 2.2) {
                    emit = mix(emit, r_cols[r] * (1.35 + 0.70 * core) * zno_grain(px, py), 1.0 - smoothstep(0.45, 1.65, dc));
                }
                let dg = abs((py - 1.5) - y_top);
                if (dg < 1.5) { emit += r_cols[r] * 0.045 * (1.0 - smoothstep(0.3, 1.5, dg)); }
            }
        }
    }

    // Longitudinal wireframe depth ribs connecting rows whenever ridge height > 0.002
    if (gate > 0.001) {
        for (var c = 0; c < NUM_BANDS; c = c + 2) {
            let u = f32(c) / f32(NUM_BANDS - 1);
            for (var r = 0; r < 5; r = r + 1) {
                let h0 = read_wf(r, c) * gate;
                let h1 = read_wf(r + 1, c) * gate;
                if (h0 > 0.002 || h1 > 0.002) {
                    let d0 = f32(r) / 5.0;
                    let d1 = f32(r + 1) / 5.0;
                    let p0 = vec2<f32>(vp_x + (u - 0.5) * pr.z * (0.98 - 0.28 * d0), (pr.y + pr.w * 0.92) - d0 * pr.w * 0.52 - h0 * max_amp * (1.0 - 0.30 * d0));
                    let p1 = vec2<f32>(vp_x + (u - 0.5) * pr.z * (0.98 - 0.28 * d1), (pr.y + pr.w * 0.92) - d1 * pr.w * 0.52 - h1 * max_amp * (1.0 - 0.30 * d1));
                    let dl = seg_dist(vec2<f32>(px, py), p0, p1);
                    if (dl < 1.1) { emit += mix(r_cols[r], r_cols[r + 1], 0.5) * 0.42 * (1.0 - smoothstep(0.2, 1.1, dl)); }
                }
            }
        }
    }
    return emit;
}

// Mode 1: G-Analyzer Twin 270-degree Circular Telemetry Gauges
fn draw_gauge(px: f32, py: f32, ctr: vec2<f32>, rad: f32, val01: f32, is_right: bool, core: f32, gate: f32) -> vec3<f32> {
    var emit = vec3<f32>(0.0);
    let p = vec2<f32>(px, py) - ctr;
    let d = length(p);
    if (d > rad + 8.0) { return emit; }
    let ghost = srgb_to_hdr(vec3<f32>(0.042, 0.068, 0.095));
    // 270 deg sweep from -225 deg (bottom-left) clockwise to +45 deg (bottom-right)
    let a0 = 0.75 * PI;
    let sweep = 1.50 * PI;
    let ang = atan2(p.y, p.x);
    let rel = fract((ang - a0 + 2.0 * PI) / (2.0 * PI)) * 2.0 * PI;
    let in_arc = rel <= sweep;
    let u = clamp(rel / sweep, 0.0, 1.0);

    // Outer dim ring & 18 segmented 270-degree fine-dot arc markers
    let ring_d = abs(d - rad);
    emit += vec3<f32>(0.22, 0.74, 0.97) * 0.14 * (1.0 - smoothstep(0.2, 1.0, ring_d));
    if (in_arc && abs(d - rad * 0.80) < rad * 0.13) {
        let seg_f = fract(u * 18.0);
        if (seg_f > 0.14 && seg_f < 0.86) {
            let v_act = clamp(val01 * gate, 0.0, 1.0);
            let seg_u = (floor(u * 18.0) + 0.5) / 18.0;
            let lit = (v_act > 0.015) && (seg_u <= v_act);
            let arc_c = select(
                mix(vec3<f32>(0.22, 0.74, 0.97), vec3<f32>(0.98, 0.75, 0.14), seg_u),
                mix(vec3<f32>(0.20, 0.83, 0.60), vec3<f32>(0.96, 0.25, 0.37), seg_u),
                is_right,
            );
            emit = mix(emit, select(ghost, arc_c * (1.25 + 0.60 * core) * zno_grain(px, py), lit), 0.92);
        }
    }
    // Crisp stationary-at-0.00 white needle
    let n_ang = a0 + clamp(val01 * gate, 0.0, 1.0) * sweep;
    let tip = ctr + vec2<f32>(cos(n_ang), sin(n_ang)) * (rad * 0.84);
    let dn = seg_dist(vec2<f32>(px, py), ctr, tip);
    if (dn < 2.1) {
        emit = mix(emit, vec3<f32>(0.96, 0.98, 1.00) * (1.35 + 0.45 * core), 1.0 - smoothstep(0.55, 1.75, dn));
    }
    let hub = 1.0 - smoothstep(rad * 0.11, rad * 0.15, d);
    emit = mix(emit, vec3<f32>(0.22, 0.74, 0.97) * 0.65, hub);
    return emit;
}

fn mode1_gauges(px: f32, py: f32, pr: vec4<f32>, gate: f32, core: f32) -> vec3<f32> {
    let rad = min(pr.w * 0.40, pr.z * 0.17);
    let cy = pr.y + pr.w * 0.45;
    let c0 = vec2<f32>(pr.x + pr.z * 0.25, cy);
    let c1 = vec2<f32>(pr.x + pr.z * 0.75, cy);
    let bar01 = clamp(u_vfd.gauges.x / 1.60, 0.0, 1.0);
    let lat01 = clamp(u_vfd.gauges.y / 1.20, 0.0, 1.0);
    return draw_gauge(px, py, c0, rad, bar01, false, core, gate)
        + draw_gauge(px, py, c1, rad, lat01, true, core, gate);
}

// Mode 2: 64-Color Prism Skyline + 38% Mirrored Water-Ripple Reflection
fn mode2_skyline(px: f32, py: f32, pr: vec4<f32>, gate: f32, core: f32, punch: f32, phase: f32) -> vec3<f32> {
    var emit = vec3<f32>(0.0);
    let y_hor = pr.y + pr.w * 0.68;
    let top_h = y_hor - pr.y;
    let bot_h = (pr.y + pr.w) - y_hor;
    if (abs(py - y_hor) < 0.8) {
        emit += vec3<f32>(0.22, 0.74, 0.97) * 0.22 * (1.0 - smoothstep(0.0, 0.8, abs(py - y_hor)));
    }
    let col_w = pr.z / f32(NUM_BANDS);
    let bi = clamp(i32(floor((px - pr.x) / max(col_w, 1.0))), 0, NUM_BANDS - 1);
    let col_cx = pr.x + (f32(bi) + 0.5) * col_w;
    let bar_hw = max(col_w * 0.36, 1.2);
    let lv = read24(u_vfd.levels_24, bi) * gate;
    let pk = select(0.0, clamp(read24(u_vfd.peaks_24, bi), lv, 1.0), gate > 0.001);
    let tint = prism64_color(f32(bi) / f32(NUM_BANDS - 1));

    let ghost = srgb_to_hdr(vec3<f32>(0.036, 0.058, 0.082));
    let n_rows = 16;
    let rstep = top_h / f32(n_rows);
    if (py < y_hor) {
        let fb = y_hor - py;
        let ri = clamp(i32(floor(fb / max(rstep, 0.5))), 0, n_rows - 1);
        let scy = y_hor - (f32(ri) + 0.5) * rstep;
        let d = sd_round_box(vec2<f32>(px - col_cx, py - scy), vec2<f32>(bar_hw, max(rstep * 0.34, 0.8)), 0.5);
        let cov = 1.0 - smoothstep(-0.4, 0.5, d);
        if (cov > 0.001) {
            let lit_r = select(0, clamp(i32(floor(lv * f32(n_rows) + 0.12)), 0, n_rows), lv >= 0.015);
            let pk_r = select(-1, min(i32(floor(pk * f32(n_rows) + 0.12)) - 1, n_rows - 1), pk >= 0.025);
            if (ri == pk_r && pk_r >= 0) {
                emit = mix(emit, vec3<f32>(0.98, 0.99, 1.00) * (1.55 + 0.70 * punch) * zno_grain(px, py), cov);
            } else if (ri < lit_r) {
                let c_row = mix(tint, prism64_color(f32(ri) / f32(n_rows - 1)), 0.35);
                emit = mix(emit, c_row * (1.05 + 0.65 * core) * zno_grain(px, py), cov);
            } else {
                emit = mix(emit, ghost, cov * 0.82);
            }
        }
    } else if (lv >= 0.015 && py <= pr.y + pr.w) {
        // 38%-luminance vertically mirrored water-ripple reflection (0 pixels when silent)
        let dy = py - y_hor;
        let ry = dy / max(bot_h, 1.0);
        let wave_x = sin(dy * 0.55 + phase * 1.4) * 1.8 * ry;
        let rx_ok = abs((px + wave_x) - col_cx) <= bar_hw;
        if (rx_ok && (dy / max(bot_h, 1.0)) <= lv * 0.95) {
            let scan = 0.65 + 0.35 * sin(dy * 1.8);
            emit += tint * 0.38 * (1.0 - ry * 0.78) * scan;
        }
    }
    return emit;
}

// Mode 3: System Q-EX Parametric + System E's+ Active Crossover Curve over 31-Band RTA
fn eval_xover_db(hz: f32, fc: f32, db_oct: f32, is_hpf: bool) -> f32 {
    let oct = log2(max(hz, 1.0) / max(fc, 1.0));
    let x = select(oct, -oct, is_hpf);
    return -db_oct * max(x, 0.0) - 3.0 * exp(-sq(x * 2.0));
}

fn mode3_qex_curve(px: f32, py: f32, pr: vec4<f32>, gate: f32, core: f32) -> vec3<f32> {
    var emit = vec3<f32>(0.0);
    let u = clamp((px - pr.x) / max(pr.z, 1.0), 0.0, 1.0);
    let hz = 20.0 * pow(1000.0, u);
    let cyan = vec3<f32>(0.22, 0.74, 0.97);
    let crimson = vec3<f32>(0.96, 0.25, 0.37);
    let gold_w = vec3<f32>(0.992, 0.878, 0.278); // #FDE047

    // +12/+6/0/-6/-12 dB graticule
    for (var gi = 0; gi < 5; gi = gi + 1) {
        let gy = pr.y + (f32(gi) / 4.0) * pr.w;
        let dy = abs(py - gy);
        if (dy < 0.75) { emit += cyan * select(0.032, 0.095, gi == 2) * (1.0 - smoothstep(0.0, 0.75, dy)); }
    }
    // Dimmed live 31-band IEC 61260 RTA floor (exact 0 in silence)
    if (gate > 0.001) {
        let bi = clamp(i32(floor(u * 31.0)), 0, 30);
        let bx0 = pr.x + f32(bi) * (pr.z / 31.0);
        if (abs((px - bx0) - (pr.z / 62.0)) < (pr.z / 62.0) * 0.72) {
            let s31 = sonora_iso31_lrhp(bi);
            let h01 = iso31_to_01(max(s31.r, s31.g)) * gate;
            if (h01 > 0.01 && py >= (pr.y + pr.w) - h01 * pr.w * 0.92) {
                emit += cyan * 0.20 * zno_grain(px, py);
            }
        }
    }
    // Composite System Q-EX (80Hz/1kHz/12.5kHz) + B.M.S. (55Hz) + SRS WOW (TruBass/Focus)
    let log_f = log2(max(hz, 20.0));
    let bms_db = u_vfd.dsp_a.z * 2.2;
    let wow_lvl = u_vfd.dsp_a.y;
    let raw_eq_db = u_vfd.tone_db.x * exp(-sq((log_f - log2(80.0)) * 0.95))
        + u_vfd.tone_db.y * exp(-sq((log_f - log2(1000.0)) * 0.95))
        + u_vfd.tone_db.z * exp(-sq((log_f - log2(12500.0)) * 0.95))
        + bms_db * exp(-sq((log_f - log2(55.0)) * 1.15))
        + wow_lvl * (1.8 * exp(-sq((log_f - log2(62.0)) * 1.0)) + 1.4 * exp(-sq((log_f - log2(4200.0)) * 1.0)));
    let eq_db = 12.5 * tanh(raw_eq_db / 12.5);
    let cy_eq = pr.y + (0.52 - eq_db / 28.0) * pr.w;
    let d_eq = abs(py - cy_eq);
    if (d_eq < 2.2) {
        emit = mix(emit, gold_w * (1.42 + 0.45 * core), 1.0 - smoothstep(0.5, 1.7, d_eq));
    }
    // System E's+ Active Crossover (80Hz / 120Hz): 6 dB/oct HPF (cyan) + 12 dB/oct LPF (crimson)
    let es_mode = i32(round(u_vfd.dsp_a.w));
    if (es_mode > 0) {
        let fc = select(80.0, 120.0, es_mode == 2);
        let y_hpf = pr.y + (0.28 - eval_xover_db(hz, fc, 6.0, true) / 36.0) * pr.w;
        let y_lpf = pr.y + (0.28 - eval_xover_db(hz, fc, 12.0, false) / 36.0) * pr.w;
        let dh = abs(py - y_hpf);
        let dl = abs(py - y_lpf);
        if (dh < 2.0) { emit = mix(emit, cyan * 1.45, 1.0 - smoothstep(0.45, 1.6, dh)); }
        if (dl < 2.0) { emit = mix(emit, crimson * 1.45, 1.0 - smoothstep(0.45, 1.6, dl)); }
    }
    return emit;
}

@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let tw = u32(max(u_vfd.canvas.x, 1.0));
    let th = u32(max(u_vfd.canvas.y, 1.0));
    if (gid.x >= tw || gid.y >= th) { return; }

    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let x_split = u_vfd.canvas.z;
    let top_h = u_vfd.canvas.w;
    let bot_h = u_vfd.bar_meta.x;
    let dim_gain = clamp(u_vfd.bar_meta.y, 0.25, 1.0);
    let core = clamp(u_vfd.bar_meta.z, 0.0, 1.0);
    let phase = u_vfd.bar_meta.w;
    let disp_mode = i32(round(u_vfd.state_a.x));
    let att_on = u_vfd.state_a.z > 0.5;
    let gate = clamp(u_vfd.state_a.w, 0.0, 1.0);
    let punch = clamp(max(u_vfd.tone_db.w, sonora_transient_punch()), 0.0, 1.0) * gate;

    let bg = srgb_to_hdr(vec3<f32>(0.012, 0.024, 0.055)); // #03060E dark mineral glass
    let cyan = vec3<f32>(0.22, 0.74, 0.97);
    let emerald = vec3<f32>(0.20, 0.83, 0.60);
    let gold = vec3<f32>(0.98, 0.75, 0.14);
    let crimson = vec3<f32>(0.96, 0.25, 0.37);

    // Plane 2: 5 ultra-faint 680 nm tungsten cathode hairlines + fine square dot-matrix FL mask
    var col = bg;
    for (var fi = 0; fi < 5; fi = fi + 1) {
        let fy = ((f32(fi) + 0.5) / 5.0) * f32(th);
        col += vec3<f32>(0.014, 0.0022, 0.0008) * exp(-sq((py - fy) * 1.35));
    }
    let dot_fx = fract(px / 3.0);
    let dot_fy = fract(py / 3.0);
    let dot_mask = select(0.90, 1.0, dot_fx > 0.12 && dot_fx < 0.88 && dot_fy > 0.12 && dot_fy < 0.88);

    // Subtle 1 px cyan/slate vertical graticule divider at x_split
    if (abs(px - x_split) < 1.1) {
        col += cyan * 0.35 * (1.0 - smoothstep(0.0, 1.1, abs(px - x_split)));
    }

    let ink = load_ink(px, py, f32(tw), f32(th));
    if (px < x_split) {
        col += left_sub_spectrum(px, py, u_vfd.sub_rect, gate, core) * dot_mask;
        if (ink > 0.001 && py < u_vfd.sub_rect.y) {
            let b_col = select(cyan * 0.92, crimson * 1.32, att_on && py > f32(th) * 0.43);
            col = mix(col, bg + b_col * dot_mask, ink);
        }
    } else {
        if (py < top_h) {
            let rule = 1.0 - smoothstep(0.0, 0.9, abs(py - (top_h - 1.2)));
            col += cyan * 0.22 * rule;
            if (ink > 0.001) { col = mix(col, bg + mix(cyan, gold, 0.22) * 1.18 * dot_mask, ink); }
        } else if (py >= f32(th) - bot_h) {
            let main_w = max(f32(tw) - x_split, 1.0);
            let pw = main_w / 5.0;
            let pi = clamp(i32(floor((px - x_split) / pw)), 0, 4);
            let pcx = x_split + (f32(pi) + 0.5) * pw;
            let pcy = f32(th) - bot_h * 0.50;
            let dp = sd_round_box(vec2<f32>(px - pcx, py - pcy), vec2<f32>(pw * 0.45, bot_h * 0.38), 2.0);
            let is_act = (pi == 0)
                || (pi == 1 && (u_vfd.dsp_a.x > 0.5 || u_vfd.gauges.z > 0.5))
                || (pi == 2 && u_vfd.dsp_a.y > 0.5)
                || (pi == 3 && u_vfd.dsp_a.z > 0.5)
                || (pi == 4 && u_vfd.dsp_a.w > 0.5);
            let pcol = select(select(cyan, emerald, pi == 2), select(gold, crimson, pi == 4), pi == 1 || pi == 4);
            if (dp < 1.2) {
                col = mix(col, bg + pcol * select(0.04, 0.16, is_act), 1.0 - smoothstep(-0.4, 0.4, dp));
                col += pcol * select(0.24, 0.85, is_act) * (1.0 - smoothstep(0.2, 1.0, abs(dp)));
            }
            if (ink > 0.001) {
                col = mix(col, bg + select(cyan * 0.72, pcol * 1.32, is_act) * dot_mask, ink);
            }
        } else {
            let pr = u_vfd.plot_rect;
            if (px >= pr.x && px <= pr.x + pr.z && py >= pr.y && py <= pr.y + pr.w) {
                var emit = vec3<f32>(0.0);
                if (disp_mode == 1) {
                    emit = mode1_gauges(px, py, pr, gate, core);
                } else if (disp_mode == 2) {
                    emit = mode2_skyline(px, py, pr, gate, core, punch, phase);
                } else if (disp_mode == 3) {
                    emit = mode3_qex_curve(px, py, pr, gate, core);
                } else {
                    emit = mode0_waterfall(px, py, pr, gate, core);
                }
                col += emit * dot_mask;
            }
            if (ink > 0.001) {
                col = mix(col, bg + cyan * 0.96 * dot_mask, ink);
            }
        }
    }

    col = clamp(col * dim_gain, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
