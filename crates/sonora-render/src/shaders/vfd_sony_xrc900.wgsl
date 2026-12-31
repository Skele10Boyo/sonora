// Bespoke 1:1 Native-Pixel 3-Plane XDP-4000X Optical VFD Compute Shader
// Sony Mobile ES XR-C900 + XDP-4000X Dual-DIN Copper-Chassis Optical Digital Reference Stack
// Compiled with GROUP0_WGSL_HEADER prepended (uses sonora_iso31_lrhp & sonora_transient_punch).
// Modes:
//   0 = 20-Band Dual-Color FFT-FIR Spectrum Analyzer (18 VFD segments) + 10-Band PEQ Spline
//   1 = CX-2711 4-Way FFT-FIR Brickwall Crossover Network + 31-Band IEC 61260 RTA Floor
//   2 = Digitally Aligned 4-Way Cabin Arrival Diagram + CS4329 24-Bit L/R Peak Bargraphs

struct VfdSonyXrC900Uniform {
    canvas: vec4<f32>,         // [total_w, total_h, top_strip_h, bot_strip_h]
    plot_rect: vec4<f32>,      // [plot_x0, plot_y0, plot_w, plot_h]
    state_a: vec4<f32>,        // [dsp_mode, illum_mode, direct_vol_01, mem_code]
    state_b: vec4<f32>,        // [phosphor_core, wave_phase, silent_gate, transient_punch]
    meters: vec4<f32>,         // [l_rms_01, r_rms_01, l_peak_01, r_peak_01]
    levels_20: array<vec4<f32>, 5>,
    peaks_20: array<vec4<f32>, 5>,
    eq_gains_10: array<vec4<f32>, 3>,
    pill_boxes: array<vec4<f32>, 3>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdSonyXrC900Uniform;
@group(1) @binding(2) var t_top_bot_ink: texture_2d<f32>;

const PI: f32 = 3.14159265;
const NUM_BARS: i32 = 20;
const NUM_SEGS: i32 = 18;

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
    let disc = max(b * b - 4.0 * a * c, 0.0);
    return max((-b + sqrt(disc)) / max(2.0 * a, 1.0e-5), 0.0);
}

fn srgb_to_aces_hdr(c_srgb: vec3<f32>) -> vec3<f32> {
    let lin = vec3<f32>(srgb_ch_to_lin(c_srgb.r), srgb_ch_to_lin(c_srgb.g), srgb_ch_to_lin(c_srgb.b));
    return vec3<f32>(aces_inv_ch(lin.r), aces_inv_ch(lin.g), aces_inv_ch(lin.b));
}

fn vfd_hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(127.1, 311.7));
    p += dot(p, p + vec2<f32>(34.23, 34.23));
    return fract(p.x * p.y);
}

fn zno_phosphor_grain(px: f32, py: f32) -> f32 {
    let p = floor(vec2<f32>(px, py));
    let h1 = vfd_hash21(p * 0.73 + vec2<f32>(11.3, 47.7));
    let h2 = vfd_hash21(floor(p * 0.5) * 1.19 + vec2<f32>(5.1, 29.3));
    return 0.94 + 0.12 * (0.65 * h1 + 0.35 * h2);
}

fn hex_mesh_edge_dist(p: vec2<f32>) -> f32 {
    let r = vec2<f32>(1.0, 1.7320508);
    let h = r * 0.5;
    let a = p - r * floor(p / r + vec2<f32>(0.5));
    let b = (p - h) - r * floor((p - h) / r + vec2<f32>(0.5));
    let gv = select(b, a, dot(a, a) < dot(b, b));
    let ag = abs(gv);
    return 0.5 - max(dot(ag, normalize(r)), ag.x);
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

fn read20(arr: array<vec4<f32>, 5>, i: i32) -> f32 {
    let idx = clamp(i, 0, 19);
    let grp = arr[idx / 4];
    let sub = idx % 4;
    if (sub == 0) { return safe_fin(grp.x); }
    if (sub == 1) { return safe_fin(grp.y); }
    if (sub == 2) { return safe_fin(grp.z); }
    return safe_fin(grp.w);
}

fn read_eq10(i: i32) -> f32 {
    let idx = clamp(i, 0, 9);
    let grp = u_vfd.eq_gains_10[idx / 4];
    let sub = idx % 4;
    if (sub == 0) { return safe_fin(grp.x); }
    if (sub == 1) { return safe_fin(grp.y); }
    if (sub == 2) { return safe_fin(grp.z); }
    return safe_fin(grp.w);
}

fn eval_eq_curve_db(u_log: f32, direct_vol: bool) -> f32 {
    if (direct_vol) { return 0.0; }
    let hz = 20.0 * pow(1000.0, clamp(u_log, 0.0, 1.0));
    let pos = log2(max(hz, 20.0) / 31.5);
    let idx = clamp(i32(floor(pos)), 0, 9);
    let f = clamp(pos - f32(idx), 0.0, 1.0);
    let p0 = read_eq10(max(idx - 1, 0));
    let p1 = read_eq10(idx);
    let p2 = read_eq10(min(idx + 1, 9));
    let p3 = read_eq10(min(idx + 2, 9));
    let t2 = f * f;
    let t3 = t2 * f;
    let db = 0.5 * ((2.0 * p1) + (-p0 + p2) * f
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3);
    return clamp(db, -12.0, 12.0);
}

fn load_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_top_bot_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_top_bot_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn iso31_rta_lin_to_01(lin_in: f32) -> f32 {
    let a = max(safe_fin(lin_in), 0.0);
    if (a <= 1.0e-5) { return 0.0; }
    let db = 20.0 * log(a) / log(10.0);
    return clamp((db + 64.0) / 58.0, 0.0, 1.0);
}

fn sample_bar20_level(bi: i32, gate: f32, punch: f32) -> f32 {
    if (gate <= 0.001) { return 0.0; }
    let base_lv = clamp(read20(u_vfd.levels_20, bi), 0.0, 1.0);
    let b_pos = (f32(bi) / f32(NUM_BARS - 1)) * 30.0;
    let b0 = clamp(i32(floor(b_pos)), 0, 30);
    let b1 = min(b0 + 1, 30);
    let bf = b_pos - f32(b0);
    let row0 = sonora_iso31_lrhp(b0);
    let row1 = sonora_iso31_lrhp(b1);
    let mid_lin = mix(max(row0.r, row0.g), max(row1.r, row1.g), bf);
    let perc_lin = mix(row0.a, row1.a, bf);
    let live_lv = iso31_rta_lin_to_01(mid_lin) * (0.94 + 0.14 * f32(bi) / 19.0)
        + 0.10 * iso31_rta_lin_to_01(perc_lin) * punch;
    let combined = max(base_lv, clamp(live_lv, 0.0, 1.0) * gate);
    return select(combined, 0.0, combined < 0.006);
}

fn eval_fir_slope_db(hz: f32, fc: f32, db_per_oct: f32, is_hpf: bool) -> f32 {
    let oct = log2(max(hz, 1.0) / max(fc, 1.0));
    let x = select(oct, -oct, is_hpf);
    return -db_per_oct * max(x, 0.0) - 3.0 * exp(-sq(x * 2.2));
}

fn mode0_color(
    px: f32, py: f32, pr: vec4<f32>, accent: vec3<f32>, cyan: vec3<f32>, ruby: vec3<f32>,
    ghost: vec3<f32>, direct_vol: bool, core_ctrl: f32, gate: f32, punch: f32,
) -> vec3<f32> {
    var emit = vec3<f32>(0.0);
    let u = clamp((px - pr.x) / max(pr.z, 1.0), 0.0, 1.0);
    let v = clamp((py - pr.y) / max(pr.w, 1.0), 0.0, 1.0);

    // Static reference dB grid lines (+12, +6, 0, -6, -12)
    for (var gi = 0; gi < 5; gi = gi + 1) {
        let gy = pr.y + (f32(gi) / 4.0) * pr.w;
        let is_zero = gi == 2;
        let dy = abs(py - gy);
        if (dy < select(0.7, 1.0, is_zero)) {
            let dash = select(0.45, 1.0, is_zero || (i32(floor(px / 5.0)) % 2 == 0));
            emit += cyan * select(0.014, 0.048, is_zero) * dash * (1.0 - smoothstep(0.0, 0.9, dy));
        }
    }

    // 20-band x 18-segment dual-color FFT-FIR VFD columns
    let col_w = pr.z / f32(NUM_BARS);
    let bi = clamp(i32(floor((px - pr.x) / max(col_w, 1.0))), 0, NUM_BARS - 1);
    let col_cx = pr.x + (f32(bi) + 0.5) * col_w;
    let bar_w = max(col_w * 0.72, 2.0);
    let row_step = pr.w / f32(NUM_SEGS);
    let seg_h = max(row_step * 0.68, 1.2);
    let seg_r = clamp(min(bar_w, seg_h) * 0.18, 0.35, 1.8);

    let lv = sample_bar20_level(bi, gate, punch);
    let pk = select(0.0, clamp(read20(u_vfd.peaks_20, bi), lv, 1.0), gate > 0.001);
    let lit_rows = select(0, clamp(i32(floor(lv * f32(NUM_SEGS) + 0.12)), 0, NUM_SEGS), lv >= 0.015);
    let peak_row = select(-1, min(i32(floor(pk * f32(NUM_SEGS) + 0.12)) - 1, NUM_SEGS - 1), pk >= 0.025);

    let from_bot = (pr.y + pr.w) - py;
    if (from_bot >= 0.0 && from_bot <= pr.w) {
        let ri = clamp(i32(floor(from_bot / max(row_step, 0.5))), 0, NUM_SEGS - 1);
        let seg_cy = (pr.y + pr.w) - (f32(ri) + 0.5) * row_step;
        let d_seg = sd_round_box(vec2<f32>(px - col_cx, py - seg_cy), vec2<f32>(bar_w * 0.5, seg_h * 0.5), seg_r);
        let cov = 1.0 - smoothstep(-0.5, 0.5, d_seg);
        if (cov > 0.001) {
            if (ri == peak_row && peak_row >= 0) {
                emit = mix(emit, ruby * (1.55 + 0.65 * punch) * zno_phosphor_grain(px, py), cov);
            } else if (ri < lit_rows) {
                let seg_col = select(select(cyan, accent, ri >= 12), ruby, ri >= 16);
                let core_w = 0.85 + 0.72 * core_ctrl + 0.18 * f32(ri) / 17.0;
                emit = mix(emit, mix(seg_col, vec3<f32>(1.0, 0.96, 0.92), 0.22 * core_ctrl) * core_w * zno_phosphor_grain(px, py), cov);
            } else {
                emit = mix(emit, ghost, cov * 0.90);
            }
        }
    }

    // 1.5 px downward 4.5% mineral-glass ghost reflection for lit segments only
    if (lit_rows > 0 || peak_row >= 0) {
        let fb_g = (pr.y + pr.w) - (py - 1.5);
        if (fb_g >= 0.0 && fb_g <= pr.w) {
            let ri_g = clamp(i32(floor(fb_g / max(row_step, 0.5))), 0, NUM_SEGS - 1);
            let scy_g = (pr.y + pr.w) - (f32(ri_g) + 0.5) * row_step;
            let d_g = sd_round_box(vec2<f32>(px - col_cx, (py - 1.5) - scy_g), vec2<f32>(bar_w * 0.5, seg_h * 0.5), seg_r);
            let cg = 1.0 - smoothstep(-0.5, 0.5, d_g);
            if (cg > 0.001 && (ri_g < lit_rows || ri_g == peak_row)) {
                let gc = select(select(cyan, accent, ri_g >= 12), ruby, ri_g >= 16 || ri_g == peak_row);
                emit += gc * 0.045 * cg;
            }
        }
    }

    // Continuous 1.5 px 10-band Parametric EQ spline (flattens & dims under D.VOL bypass)
    let eq_db = eval_eq_curve_db(u, direct_vol);
    let eq_y = pr.y + (0.5 - eq_db / 24.0) * pr.w;
    let du = 1.0 / max(pr.z, 1.0);
    let slope_y = (eval_eq_curve_db(u + du, direct_vol) - eval_eq_curve_db(u - du, direct_vol)) * (-pr.w / 48.0);
    let d_curve = abs(py - eq_y) / sqrt(1.0 + slope_y * slope_y);
    let line_cov = 1.0 - smoothstep(0.45, 1.55, d_curve);
    let eq_tint = select(mix(accent, vec3<f32>(1.0, 0.94, 0.84), 0.35), cyan * 0.42, direct_vol);
    emit = mix(emit, eq_tint * select(1.45, 0.55, direct_vol), line_cov * select(0.95, 0.72, direct_vol));
    if (!direct_vol && d_curve < 5.0) { emit += eq_tint * exp(-d_curve * 0.75) * 0.14; }

    // Subtle diamond node markers on the 10 ISO EQ band centers
    if (!direct_vol) {
        for (var ni = 0; ni < 10; ni = ni + 1) {
            let nu = clamp(log((31.5 * pow(2.0, f32(ni))) / 20.0) / log(1000.0), 0.0, 1.0);
            let dn = abs(px - (pr.x + nu * pr.z)) + abs(py - (pr.y + (0.5 - read_eq10(ni) / 24.0) * pr.w)) - 3.2;
            if (dn < 1.0) { emit = mix(emit, vec3<f32>(1.0, 0.97, 0.90) * 1.45, 1.0 - smoothstep(-0.4, 0.6, dn)); }
        }
    }
    return emit;
}

fn mode1_color(
    px: f32, py: f32, pr: vec4<f32>, accent: vec3<f32>, cyan: vec3<f32>, direct_vol: bool, gate: f32,
) -> vec3<f32> {
    var emit = vec3<f32>(0.0);
    let u = clamp((px - pr.x) / max(pr.z, 1.0), 0.0, 1.0);
    let hz = 20.0 * pow(1000.0, u);
    let eq_tilt = select(eval_eq_curve_db(u, direct_vol) * 0.45, 0.0, direct_vol);

    // Log-frequency graticule (+6, 0, -12, -24, -48 dB)
    let db_marks = array<f32, 5>(6.0, 0.0, -12.0, -24.0, -48.0);
    for (var gi = 0; gi < 5; gi = gi + 1) {
        let dy = abs(py - (pr.y + ((6.0 - db_marks[gi]) / 54.0) * pr.w));
        if (dy < 0.85) { emit += cyan * select(0.016, 0.052, gi == 1) * (1.0 - smoothstep(0.0, 0.85, dy)); }
    }
    let f_marks = array<f32, 5>(78.0, 315.0, 1000.0, 3200.0, 10000.0);
    for (var fi = 0; fi < 5; fi = fi + 1) {
        let dx = abs(px - (pr.x + (log(f_marks[fi] / 20.0) / log(1000.0)) * pr.z));
        if (dx < 0.8) { emit += cyan * 0.018 * (1.0 - smoothstep(0.0, 0.8, dx)); }
    }

    // Translucent 31-band IEC 61260 live RTA floor (exact 0.0 height in silence)
    if (gate > 0.001) {
        let bi31 = clamp(i32(floor(u * 31.0)), 0, 30);
        let bx0 = pr.x + f32(bi31) * (pr.z / 31.0);
        if (abs((px - bx0) - (pr.z / 62.0)) < (pr.z / 62.0) * 0.72) {
            let s31 = sonora_iso31_lrhp(bi31);
            let h01 = iso31_rta_lin_to_01(max(s31.r, s31.g)) * gate;
            if (py >= (pr.y + pr.w) - h01 * pr.w * 0.88 && h01 > 0.01) {
                emit += mix(cyan, accent, 0.32) * 0.24 * zno_phosphor_grain(px, py);
            }
        }
    }

    // 4-Way FFT-FIR steep brickwall crossover curves: SUB (72dB/o), LOW (36dB/o), MID (36dB/o), HI (72dB/o)
    let dbs = array<f32, 4>(
        clamp(eval_fir_slope_db(hz, 78.0, 72.0, false) + eq_tilt * 0.4, -54.0, 6.0),
        clamp(min(eval_fir_slope_db(hz, 80.0, 36.0, true), eval_fir_slope_db(hz, 315.0, 36.0, false)) + eq_tilt * 0.5, -54.0, 6.0),
        clamp(min(eval_fir_slope_db(hz, 315.0, 36.0, true), eval_fir_slope_db(hz, 3200.0, 36.0, false)) + eq_tilt * 0.6, -54.0, 6.0),
        clamp(eval_fir_slope_db(hz, 3200.0, 72.0, true) + eq_tilt, -54.0, 6.0),
    );
    let cols = array<vec3<f32>, 4>(
        vec3<f32>(1.00, 0.50, 0.12), vec3<f32>(0.16, 0.94, 0.46), cyan, vec3<f32>(0.88, 0.98, 1.00),
    );
    for (var ci = 0; ci < 4; ci = ci + 1) {
        let cy = pr.y + ((6.0 - dbs[ci]) / 54.0) * pr.w;
        let dy = abs(py - cy);
        let core = 1.0 - smoothstep(0.55, 1.85, dy);
        if (core > 0.001) { emit = mix(emit, cols[ci] * 1.50 * zno_phosphor_grain(px, py), core); }
        let ghost_dy = abs((py - 1.5) - cy);
        if (ghost_dy < 1.6) { emit += cols[ci] * 0.045 * (1.0 - smoothstep(0.4, 1.6, ghost_dy)); }
        if (dy < 6.0 && dbs[ci] > -48.0) { emit += cols[ci] * exp(-dy * 0.65) * 0.10; }
    }
    return emit;
}

fn mode2_color(
    px: f32, py: f32, pr: vec4<f32>, accent: vec3<f32>, cyan: vec3<f32>, ruby: vec3<f32>,
    ghost: vec3<f32>, core_ctrl: f32, wave_phase: f32, gate: f32,
) -> vec3<f32> {
    var emit = vec3<f32>(0.0);
    let split_y = pr.y + pr.w * 0.61;

    // Upper Half: Digitally aligned 4-way cabin arrival diagram
    if (py < split_y) {
        let cx = pr.x + pr.z * 0.50;
        let cy = pr.y + (split_y - pr.y) * 0.52;
        let cw = min(pr.z * 0.24, (split_y - pr.y) * 1.15);
        let ch = (split_y - pr.y) * 0.72;
        let d_cab = sd_round_box(vec2<f32>(px - cx, py - cy), vec2<f32>(cw, ch * 0.5), ch * 0.20);
        let outline = 1.0 - smoothstep(0.4, 1.4, abs(d_cab));
        emit += cyan * 0.26 * outline;

        // Subtle windshield & seat divider ticks
        let d_ws = seg_dist(vec2<f32>(px, py), vec2<f32>(cx - cw * 0.72, cy - ch * 0.16), vec2<f32>(cx + cw * 0.72, cy - ch * 0.16));
        emit += cyan * 0.14 * (1.0 - smoothstep(0.4, 1.2, d_ws));

        // Highlighted driver-seat listening target (left seat)
        let drv = vec2<f32>(cx - cw * 0.34, cy - ch * 0.04);
        let d_drv = length(vec2<f32>(px, py) - drv);
        let drv_ring = 1.0 - smoothstep(0.5, 1.4, abs(d_drv - 6.0));
        emit += accent * (0.68 * drv_ring + 0.42 * (1.0 - smoothstep(1.5, 2.5, d_drv)));

        // 5 speaker nodes: FL, FR, RL, RR, SUB
        let nodes = array<vec2<f32>, 5>(
            vec2<f32>(cx - cw * 0.88, cy - ch * 0.34),
            vec2<f32>(cx + cw * 0.88, cy - ch * 0.34),
            vec2<f32>(cx - cw * 0.88, cy + ch * 0.26),
            vec2<f32>(cx + cw * 0.88, cy + ch * 0.26),
            vec2<f32>(cx, cy + ch * 0.46),
        );
        let node_e = array<f32, 5>(
            u_vfd.meters.x,
            u_vfd.meters.y,
            u_vfd.meters.x * 0.82,
            u_vfd.meters.y * 0.82,
            sample_bar20_level(1, gate, 0.0),
        );
        for (var ni = 0; ni < 5; ni = ni + 1) {
            let np = nodes[ni];
            let dn = length(vec2<f32>(px, py) - np);
            let nr = select(3.4, 4.4, ni == 4);
            let nm = 1.0 - smoothstep(nr - 0.5, nr + 0.6, dn);
            let nc = select(cyan, accent, ni == 4);
            emit = mix(emit, nc * (0.62 + 0.78 * node_e[ni] * gate), nm);
            // Alignment ray toward driver seat
            let dr = seg_dist(vec2<f32>(px, py), np, drv);
            emit += nc * 0.08 * (1.0 - smoothstep(0.3, 1.0, dr));
            // Phase-coherent wavefront arcs (strictly 0.0 in silence!)
            if (gate > 0.001 && node_e[ni] > 0.015) {
                let to_drv = length(drv - np);
                let dist_n = length(vec2<f32>(px, py) - np);
                if (dist_n > nr + 1.0 && dist_n < to_drv + 6.0) {
                    let ring_p = fract(dist_n / 18.0 - wave_phase / (2.0 * PI));
                    let arc = exp(-sq((ring_p - 0.5) * 9.0)) * (1.0 - dist_n / (to_drv + 10.0));
                    emit += nc * arc * node_e[ni] * gate * 0.55;
                }
            }
        }
    }

    // Lower Half: Dual horizontal 24-segment CS4329 L-OUT / R-OUT peak bargraphs
    let meter_y0 = split_y + 4.0;
    let meter_h = max((pr.y + pr.w) - meter_y0 - 2.0, 12.0);
    let lane_h = meter_h * 0.5;
    let mx0 = pr.x + pr.z * 0.11;
    let mw = pr.z * 0.87;
    let n_mseg = 24;
    let mstep = mw / f32(n_mseg);
    let mseg_w = max(mstep * 0.74, 1.8);
    let mseg_h = max(lane_h * 0.58, 2.2);

    for (var ch = 0; ch < 2; ch = ch + 1) {
        let lcy = meter_y0 + (f32(ch) + 0.5) * lane_h;
        let rms = select(u_vfd.meters.x, u_vfd.meters.y, ch == 1) * gate;
        let pk = select(u_vfd.meters.z, u_vfd.meters.w, ch == 1) * gate;
        let lit_m = select(0, clamp(i32(floor(rms * f32(n_mseg) + 0.15)), 0, n_mseg), rms >= 0.02);
        let pk_m = select(-1, min(i32(floor(pk * f32(n_mseg) + 0.15)) - 1, n_mseg - 1), pk >= 0.03);
        if (px >= mx0 && px <= mx0 + mw && abs(py - lcy) <= lane_h * 0.48) {
            let si = clamp(i32(floor((px - mx0) / max(mstep, 0.5))), 0, n_mseg - 1);
            let scx = mx0 + (f32(si) + 0.5) * mstep;
            let ds = sd_round_box(vec2<f32>(px - scx, py - lcy), vec2<f32>(mseg_w * 0.5, mseg_h * 0.5), 0.9);
            let cov = 1.0 - smoothstep(-0.5, 0.5, ds);
            if (cov > 0.001) {
                let sc = select(select(cyan, accent, si >= 17), ruby, si >= 21);
                if (si == pk_m && pk_m >= 0) {
                    emit = mix(emit, ruby * 1.65 * zno_phosphor_grain(px, py), cov);
                } else if (si < lit_m) {
                    emit = mix(emit, sc * (1.05 + 0.55 * core_ctrl) * zno_phosphor_grain(px, py), cov);
                } else {
                    emit = mix(emit, ghost, cov * 0.90);
                }
            }
            if (lit_m > 0 || pk_m >= 0) {
                let ds_g = sd_round_box(vec2<f32>(px - scx, (py - 1.5) - lcy), vec2<f32>(mseg_w * 0.5, mseg_h * 0.5), 0.9);
                let cg = 1.0 - smoothstep(-0.5, 0.5, ds_g);
                if (cg > 0.001 && (si < lit_m || si == pk_m)) {
                    let gc = select(select(cyan, accent, si >= 17), ruby, si >= 21 || si == pk_m);
                    emit += gc * 0.045 * cg;
                }
            }
        }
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
    let top_h = u_vfd.canvas.z;
    let bot_h = u_vfd.canvas.w;
    let pr = u_vfd.plot_rect;
    let dsp_mode = i32(round(u_vfd.state_a.x));
    let is_emerald = u_vfd.state_a.y > 0.5;
    let direct_vol = u_vfd.state_a.z > 0.5;
    let core_ctrl = clamp(u_vfd.state_b.x, 0.0, 1.0);
    let wave_phase = u_vfd.state_b.y;
    let gate = clamp(u_vfd.state_b.z, 0.0, 1.0);
    let punch = clamp(max(u_vfd.state_b.w, sonora_transient_punch()), 0.0, 1.0) * gate;

    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.012, 0.024, 0.039)); // #03060A vacuum glass
    let ghost_pad = srgb_to_aces_hdr(vec3<f32>(0.042, 0.072, 0.095));
    let cyan_hdr = vec3<f32>(0.08, 0.86, 1.00) * 1.15;     // #4CE8FF FL ice-cyan
    let amber_hdr = vec3<f32>(1.00, 0.42, 0.04) * 1.15;    // #FFA02E Mobile ES Amber
    let emerald_hdr = vec3<f32>(0.09, 0.90, 0.34) * 1.15;  // #46F08A Mobile ES Emerald
    let ruby_hdr = vec3<f32>(1.00, 0.08, 0.04) * 1.25;     // #FF4D38 hot ruby-vermilion
    let accent_hdr = select(amber_hdr, emerald_hdr, is_emerald);

    // Plane 2: 5 ultra-faint static 680 nm tungsten cathode filaments + hexagonal wire anode mesh
    var col = bg_base;
    if (py >= pr.y && py <= pr.y + pr.w) {
        for (var fi = 0; fi < 5; fi = fi + 1) {
            let fy = pr.y + ((f32(fi) + 0.5) / 5.0) * pr.w;
            col += vec3<f32>(0.018, 0.0028, 0.0009) * exp(-sq((py - fy) * 1.35));
        }
    }
    let hex_e = hex_mesh_edge_dist(vec2<f32>(px, py) / 5.5);
    let hex_wire = 1.0 - smoothstep(0.02, 0.11, hex_e);
    let mesh_mul = 1.0 - 0.11 * hex_wire;

    // Header annunciator strip + boxed mode / memory / D.VOL pills
    if (py < top_h) {
        let rule_m = 1.0 - smoothstep(0.0, 1.0, abs(py - (top_h - 1.5)));
        col += cyan_hdr * 0.20 * rule_m;
        for (var pi = 0; pi < 3; pi = pi + 1) {
            let pb = u_vfd.pill_boxes[pi];
            let pc = 0.5 * (pb.xy + pb.zw);
            let ph = 0.5 * (pb.zw - pb.xy);
            let dp = sd_round_box(vec2<f32>(px, py) - pc, ph, 2.0);
            let active_p = (pi == 0) || (pi == 1) || (pi == 2 && direct_vol);
            if (dp < 1.2) {
                let b_m = 1.0 - smoothstep(0.3, 1.1, abs(dp));
                let fill_c = select(ghost_pad * 0.45, select(cyan_hdr * 0.10, accent_hdr * 0.18, pi == 2), active_p);
                let rim_c = select(ghost_pad * 1.2, select(cyan_hdr * 0.65, accent_hdr * 0.92, pi == 2), active_p);
                col = mix(col, bg_base + fill_c, 1.0 - smoothstep(-0.5, 0.5, dp));
                col += rim_c * b_m;
            }
        }
        let ink = load_ink(i32(gid.x), i32(gid.y));
        if (ink > 0.001) {
            let p2 = u_vfd.pill_boxes[2];
            let in_dvol = px >= p2.x && px <= p2.z && py >= p2.y && py <= p2.w;
            let p0 = u_vfd.pill_boxes[0];
            let in_mode = px >= p0.x && px <= p0.z && py >= p0.y && py <= p0.w;
            let t_col = select(
                select(cyan_hdr * 1.08, accent_hdr * 1.15, in_mode),
                select(ghost_pad * 1.45, accent_hdr * 1.45, direct_vol),
                in_dvol,
            );
            col = mix(col, bg_base + t_col * mesh_mul, ink);
        }
    } else if (py >= f32(th) - bot_h) {
        let by = i32(gid.y) - i32(th - u32(round(bot_h))) + i32(round(top_h));
        let ink = load_ink(i32(gid.x), by);
        if (ink > 0.001) {
            col = mix(col, bg_base + cyan_hdr * 0.88 * mesh_mul, ink);
        }
    } else if (px >= pr.x && px <= pr.x + pr.z && py >= pr.y && py <= pr.y + pr.w) {
        var emit = vec3<f32>(0.0);
        if (dsp_mode == 1) {
            emit = mode1_color(px, py, pr, accent_hdr, cyan_hdr, direct_vol, gate);
        } else if (dsp_mode == 2) {
            emit = mode2_color(px, py, pr, accent_hdr, cyan_hdr, ruby_hdr, ghost_pad, core_ctrl, wave_phase, gate);
        } else {
            emit = mode0_color(px, py, pr, accent_hdr, cyan_hdr, ruby_hdr, ghost_pad, direct_vol, core_ctrl, gate, punch);
        }
        col += emit * mesh_mul;
    }

    col = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
