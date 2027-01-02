// Bespoke Multicolor Organic EL Compute Shader: 2004 Pioneer Premier DEH-P8600MP
// Mode 0: 3D Cyber-Horizon Grid + Harmonic Ribbons + 16-Band Segmented Cyan/Amber OEL RTA
// Mode 1: 26x14 Pulsing Dot-Matrix + 13-Band Easy-EQ Spline + Center-Expanding Stereo Bar
// Mode 2: Twin Semicircular OEL Arc Needle VU Meters + Center 13-Band RTA Bridge
// Strict silence gate: zero emission when signal_gate <= 1e-5 or py < dock_clear_y.

struct OelPioneerP8600Uniform {
    canvas: vec4<f32>,           // [tw, th, top_rule_y, bot_rule_y]
    plot_rect: vec4<f32>,        // [x, y, w, h]
    center_bar_rect: vec4<f32>,  // [x, y, w, h]
    vu_l_rect: vec4<f32>,        // [x, y, w, h]
    vu_r_rect: vec4<f32>,        // [x, y, w, h]
    bridge_rect: vec4<f32>,      // [x, y, w, h]
    horiz_and_optics: vec4<f32>, // [horizon_y, oel_brightness, signal_gate, dock_clear_y]
    panel_state: vec4<f32>,      // [oel_mode, easy_eq, vu_l, vu_r]
    stereo_ribbons: vec4<f32>,   // [bar_l, bar_r, ribbon_cqt, ribbon_wave]
    dynamics: vec4<f32>,         // [punch, phase_t, bbe_on, auto_eq_on]
    levels_16: array<vec4<f32>, 4>,
    peaks_16: array<vec4<f32>, 4>,
    levels_13: array<vec4<f32>, 4>,
    peaks_13: array<vec4<f32>, 4>,
    eq_curve_13: array<vec4<f32>, 4>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_oel: OelPioneerP8600Uniform;
@group(1) @binding(2) var t_ink: texture_2d<f32>;

fn sq(x: f32) -> f32 { return x * x; }

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn oel_hdr(c: vec3<f32>, gain: f32) -> vec3<f32> {
    return vec3<f32>(srgb_ch_to_lin(c.r), srgb_ch_to_lin(c.g), srgb_ch_to_lin(c.b)) * gain;
}

fn read16(arr: array<vec4<f32>, 4>, idx_in: i32) -> f32 {
    let idx = clamp(idx_in, 0, 15);
    let g = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn read13(arr: array<vec4<f32>, 4>, idx_in: i32) -> f32 {
    let idx = clamp(idx_in, 0, 12);
    let g = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn sample_eq13(u_band: f32) -> f32 {
    let f = clamp(u_band, 0.0, 12.0);
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, 12);
    let t = smoothstep(0.0, 1.0, fract(f));
    return mix(read13(u_oel.eq_curve_13, i0), read13(u_oel.eq_curve_13, i1), t);
}

fn load_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn in_rect(px: f32, py: f32, r: vec4<f32>) -> bool {
    return px >= r.x && px < r.x + r.z && py >= r.y && py < r.y + r.w;
}

fn seg_dist(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0e-5), 0.0, 1.0);
    return length(pa - ba * h);
}

fn eval_mode0(px: f32, py: f32, r: vec4<f32>, horizon_y: f32, gate: f32, lum_s: f32, phase_t: f32) -> vec3<f32> {
    let cyan = oel_hdr(vec3<f32>(0.102, 0.902, 1.000), 1.50);     // #1AE6FF
    let cyan_core = oel_hdr(vec3<f32>(0.420, 0.973, 1.000), 1.72); // #6BF8FF
    let amber = oel_hdr(vec3<f32>(1.000, 0.604, 0.102), 1.80);    // #FF9A1A
    let amber_hi = oel_hdr(vec3<f32>(1.000, 0.831, 0.329), 2.02); // #FFD454

    let ux = clamp((px - r.x) / max(r.z, 1.0), 0.0, 0.9999);
    let uy = clamp(1.0 - (py - r.y) / max(r.w, 1.0), 0.0, 1.0);
    let bx = fract(ux * 16.0);
    let in_brick_col = bx > 0.10 && bx < 0.90;
    var emit = vec3<f32>(0.0);

    // Cyber-horizon perspective floor (analytic ~1.3px line width) & subtle gap starfield.
    if (abs(py - horizon_y) < 1.1) {
        emit += cyan * 0.36 * lum_s;
    } else if (py > horizon_y) {
        let floor_h = max(r.y + r.w - horizon_y, 1.0);
        let dy_n = (py - horizon_y) / floor_h;
        let fade_h = smoothstep(0.0, 0.08, dy_n);
        let depth_p = 2.6 / (dy_n + 0.14) - phase_t * 0.55;
        let ddepth_dpy = 2.6 / (sq(dy_n + 0.14) * floor_h);
        let dist_rung_px = abs(fract(depth_p + 0.5) - 0.5) / max(ddepth_dpy, 1.0e-5);
        let rung = 1.0 - smoothstep(0.45, 1.25, dist_rung_px);

        let inv_p = 1.0 / (dy_n + 0.24);
        let u_floor = (ux - 0.5) * inv_p * 2.2;
        let du_dpx = 2.2 * inv_p / max(r.z, 1.0);
        let du_dpy = -2.2 * (ux - 0.5) * sq(inv_p) / floor_h;
        let dist_ray_px = abs(fract(u_floor + 0.5) - 0.5) / max(length(vec2<f32>(du_dpx, du_dpy)), 1.0e-6);
        let ray = 1.0 - smoothstep(0.45, 1.25, dist_ray_px);
        let grid_m = max(rung, ray) * fade_h;
        if (grid_m > 0.01) {
            emit += cyan * grid_m * (0.14 + 0.18 * dy_n) * lum_s;
        }
    } else if (!in_brick_col) {
        let sky_h = max(horizon_y - r.y, 1.0);
        let sx = ux * 64.0;
        let sy = ((py - r.y) / sky_h) * 14.0;
        let cx_i = i32(floor(sx));
        let cy_i = i32(floor(sy));
        let hash = (cx_i * 73 + cy_i * 199) % 109;
        if (hash == 0) {
            let cell_px = vec2<f32>((fract(sx) - 0.5) * (r.z / 64.0), (fract(sy) - 0.5) * (sky_h / 14.0));
            let sd = length(cell_px);
            let dot_s = 1.0 - smoothstep(0.5, 1.6, sd);
            emit += cyan_core * dot_s * 0.26 * lum_s;
        }
    }

    // Dual harmonic ribbons: smoothly interpolated Electric-Cyan CQT + Solar-Amber PCM wave.
    let cqt_f = clamp(ux * 83.0, 0.0, 83.0);
    let cqt_i0 = i32(floor(cqt_f));
    let cqt_i1 = min(cqt_i0 + 1, 83);
    let cqt_v0 = clamp(safe_fin(textureLoad(t_audio_data, vec2<i32>(192 + cqt_i0, 1), 0).r), 0.0, 1.0);
    let cqt_v1 = clamp(safe_fin(textureLoad(t_audio_data, vec2<i32>(192 + cqt_i1, 1), 0).r), 0.0, 1.0);
    let cqt_v = mix(cqt_v0, cqt_v1, fract(cqt_f));
    let w_i = i32(clamp(ux * 511.0, 0.0, 511.0));
    let wave_v = clamp(safe_fin(textureLoad(t_audio_data, vec2<i32>(w_i, 2), 0).r), -1.0, 1.0);
    let rib_a_y = horizon_y - r.w * (0.10 + 0.24 * cqt_v + 0.07 * sin(ux * 16.0 + phase_t * 1.4));
    let rib_b_y = horizon_y - r.w * (0.04 + 0.22 * wave_v * 0.6 + 0.05 * cos(ux * 12.0 - phase_t * 1.1));
    let da = abs(py - rib_a_y);
    let db = abs(py - rib_b_y);
    emit += cyan_core * exp(-sq(da / max(r.w * 0.012, 1.1))) * (0.55 + 0.45 * cqt_v) * lum_s;
    emit += amber_hi * exp(-sq(db / max(r.w * 0.011, 1.0))) * (0.52 + 0.48 * abs(wave_v)) * lum_s;

    // Foreground 16-band segmented dual-color OEL RTA bricks + floating Solar-Amber peaks.
    let bi = clamp(i32(floor(ux * 16.0)), 0, 15);
    if (in_brick_col) {
        let lv = clamp(read16(u_oel.levels_16, bi), 0.0, 0.96);
        let pk = clamp(max(read16(u_oel.peaks_16, bi), lv), 0.0, 0.98);
        let bricks = 16.0;
        let seg_i = floor(uy * bricks);
        let seg_f = fract(uy * bricks);
        let seg_thr = (seg_i + 0.5) / bricks;
        let pk_i = floor(clamp(pk, 0.0, 0.999) * bricks);
        if (seg_f > 0.18 && seg_f < 0.84) {
            let is_top = seg_thr > 0.56;
            let brick_c = select(mix(cyan, cyan_core, seg_thr * 0.8), mix(amber, amber_hi, (seg_thr - 0.56) * 2.1), is_top);
            if (pk > 0.025 && seg_i == pk_i) {
                emit = amber_hi * 1.25 * lum_s;
            } else if (lv > 0.015 && seg_thr <= lv) {
                let inner_hi = 0.88 + 0.24 * smoothstep(0.18, 0.55, seg_f);
                emit = mix(emit, brick_c * inner_hi * lum_s, 0.96);
            } else if (seg_thr <= 0.95) {
                emit = max(emit, mix(cyan, amber, f32(is_top)) * 0.018 * lum_s);
            }
        }
    }
    return emit * gate;
}

fn eval_mode1(px: f32, py: f32, r: vec4<f32>, bar_r: vec4<f32>, gate: f32, lum_s: f32) -> vec3<f32> {
    let cyan = oel_hdr(vec3<f32>(0.102, 0.902, 1.000), 1.48);
    let cyan_core = oel_hdr(vec3<f32>(0.420, 0.973, 1.000), 1.72);
    let amber = oel_hdr(vec3<f32>(1.000, 0.604, 0.102), 1.80);
    let amber_hi = oel_hdr(vec3<f32>(1.000, 0.831, 0.329), 2.02);

    var emit = vec3<f32>(0.0);
    let mat_h = max(bar_r.y - r.y - 4.0, 24.0);
    if (py >= r.y && py < r.y + mat_h) {
        let ux = clamp((px - r.x) / max(r.z, 1.0), 0.0, 0.9999);
        let uy = clamp(1.0 - (py - r.y) / mat_h, 0.0, 1.0);
        // 26x14 pulsing OEL dot-matrix (2 columns per 13-band Auto-EQ channel).
        let cols = 26.0;
        let rows = 14.0;
        let cx_f = ux * cols;
        let ry_f = uy * rows;
        let ci = clamp(i32(floor(cx_f)), 0, 25);
        let ri = clamp(i32(floor(ry_f)), 0, 13);
        let band_i = ci / 2;
        let lv = clamp(read13(u_oel.levels_13, band_i), 0.0, 0.96);
        let pk = clamp(max(read13(u_oel.peaks_13, band_i), lv), 0.0, 0.98);
        let sub_bias = select(0.95, 1.03, (ci & 1) == 0);
        let eff_lv = clamp(lv * sub_bias, 0.0, 0.98);
        let d_dot = length((vec2<f32>(fract(cx_f), fract(ry_f)) - vec2<f32>(0.5)) * vec2<f32>(1.0, 0.92));
        let dot_m = 1.0 - smoothstep(0.28, 0.41, d_dot);
        let row_thr = (f32(ri) + 0.5) / rows;
        let pk_ri = i32(floor(clamp(pk, 0.0, 0.999) * rows));
        let is_top = ri >= 10;
        if (dot_m > 0.01) {
            if (pk > 0.025 && ri == pk_ri) {
                emit += amber_hi * dot_m * 1.25 * lum_s;
            } else if (eff_lv > 0.015 && row_thr <= eff_lv) {
                let c_lit = select(mix(cyan, cyan_core, row_thr), amber, is_top);
                emit += c_lit * dot_m * (0.95 + 0.25 * row_thr) * lum_s;
            } else {
                emit += select(cyan, amber, is_top) * dot_m * 0.045 * lum_s;
            }
        }
        // Subtle 0 dB center reference line & glowing 13-band Easy-EQ spline + knot pips.
        let mid_y = r.y + mat_h * 0.50;
        if (abs(py - mid_y) < 0.85) {
            emit += cyan * 0.14 * lum_s;
        }
        let u_band = ux * 13.0 - 0.5;
        let eq_v = clamp(sample_eq13(u_band), -0.95, 0.95);
        let eq_y = mid_y - eq_v * mat_h * 0.36;
        let eq_d = abs(py - eq_y);
        let spline_glow = exp(-sq(eq_d / max(mat_h * 0.018, 1.3)));
        emit += mix(amber, amber_hi, spline_glow) * spline_glow * 1.22 * lum_s;
        let bi_k = clamp(i32(round(u_band)), 0, 12);
        let kx = r.x + ((f32(bi_k) + 0.5) / 13.0) * r.z;
        let ky = mid_y - clamp(read13(u_oel.eq_curve_13, bi_k), -0.95, 0.95) * mat_h * 0.36;
        let kd = length(vec2<f32>(px - kx, py - ky));
        if (kd < max(mat_h * 0.055, 3.8)) {
            emit += amber_hi * exp(-sq(kd / max(mat_h * 0.024, 1.6))) * 1.35 * lum_s;
        }
    }

    // Center-expanding L/R stereo level bar below the dot-matrix.
    if (in_rect(px, py, bar_r)) {
        let mid_x = bar_r.x + bar_r.z * 0.5;
        let half_w = max(bar_r.z * 0.5 - 4.0, 10.0);
        let rel = px - mid_x;
        let dist_n = abs(rel) / half_w;
        let vy = (py - bar_r.y) / max(bar_r.w, 1.0);
        if (abs(rel) < 1.5) {
            emit += cyan_core * 0.85 * lum_s;
        } else if (vy > 0.16 && vy < 0.84 && dist_n <= 0.98) {
            let cells = 22.0;
            let cf = fract(dist_n * cells);
            let thr = (floor(dist_n * cells) + 0.5) / cells;
            let lvl = select(u_oel.stereo_ribbons.x, u_oel.stereo_ribbons.y, rel > 0.0);
            if (cf > 0.18 && cf < 0.82) {
                let c_bar = select(cyan, amber, thr > 0.68);
                let lit = thr <= clamp(lvl, 0.0, 1.0) && lvl > 0.015;
                emit += c_bar * select(0.06, 1.15, lit) * lum_s;
            }
        }
    }
    return emit * gate;
}

fn eval_vu_arc(px: f32, py: f32, r: vec4<f32>, lvl: f32, gate: f32, lum_s: f32) -> vec3<f32> {
    let cyan = oel_hdr(vec3<f32>(0.102, 0.902, 1.000), 1.48);
    let cyan_core = oel_hdr(vec3<f32>(0.420, 0.973, 1.000), 1.72);
    let amber = oel_hdr(vec3<f32>(1.000, 0.604, 0.102), 1.80);
    let amber_hi = oel_hdr(vec3<f32>(1.000, 0.831, 0.329), 2.02);

    let piv = vec2<f32>(r.x + r.z * 0.5, r.y + r.w * 0.94);
    let rad = min(r.z * 0.45, r.w * 0.82);
    let p = vec2<f32>(px, py) - piv;
    let d = length(p);
    let ang = atan2(p.y, p.x); // negative above pivot: -PI..0
    let a_min = -2.62; // ~ -150 deg
    let a_max = -0.52; // ~ -30 deg
    var emit = vec3<f32>(0.0);

    // Outer segmented OEL scale arc & redline zone.
    if (ang >= a_min && ang <= a_max) {
        let t_a = (ang - a_min) / (a_max - a_min);
        let is_red = t_a > 0.72;
        let ring_d = abs(d - rad);
        if (ring_d < max(rad * 0.045, 2.0)) {
            let ticks = fract(t_a * 20.0);
            let tick_m = select(0.28, 1.0, ticks < 0.35 || abs(ring_d) < 1.1);
            emit += select(cyan, amber, is_red) * tick_m * 0.62 * lum_s;
        }
        let lit_ring_d = abs(d - rad * 0.83);
        if (lit_ring_d < max(rad * 0.055, 2.2)) {
            let seg = fract(t_a * 16.0);
            if (seg > 0.18 && seg < 0.84) {
                let on = t_a <= clamp(lvl, 0.0, 1.0) && lvl > 0.015;
                emit += select(cyan, amber, is_red) * select(0.05, 1.12, on) * lum_s;
            }
        }
    }

    // Glowing Solar-Amber VU needle + pivot hub.
    let n_ang = mix(a_min + 0.04, a_max - 0.04, clamp(lvl, 0.0, 1.0));
    let tip = piv + vec2<f32>(cos(n_ang), sin(n_ang)) * (rad * 0.90);
    let nd = seg_dist(vec2<f32>(px, py), piv, tip);
    emit += mix(amber, amber_hi, 0.5) * exp(-sq(nd / max(rad * 0.020, 1.1))) * 1.38 * lum_s;
    let hd = length(p);
    if (hd < max(rad * 0.11, 4.0)) {
        emit += cyan_core * (1.0 - smoothstep(rad * 0.05, rad * 0.11, hd)) * 0.95 * lum_s;
    }
    return emit * gate;
}

fn eval_bridge13(px: f32, py: f32, r: vec4<f32>, gate: f32, lum_s: f32) -> vec3<f32> {
    let cyan = oel_hdr(vec3<f32>(0.102, 0.902, 1.000), 1.48);
    let cyan_core = oel_hdr(vec3<f32>(0.420, 0.973, 1.000), 1.72);
    let amber = oel_hdr(vec3<f32>(1.000, 0.604, 0.102), 1.80);
    let amber_hi = oel_hdr(vec3<f32>(1.000, 0.831, 0.329), 2.02);

    let ux = clamp((px - r.x) / max(r.z, 1.0), 0.0, 0.9999);
    let uy = clamp(1.0 - (py - r.y) / max(r.w, 1.0), 0.0, 1.0);
    let bi = clamp(i32(floor(ux * 13.0)), 0, 12);
    let bx = fract(ux * 13.0);
    if (bx <= 0.12 || bx >= 0.88) { return vec3<f32>(0.0); }
    let lv = clamp(read13(u_oel.levels_13, bi), 0.0, 0.96);
    let pk = clamp(max(read13(u_oel.peaks_13, bi), lv), 0.0, 0.98);
    let bricks = 14.0;
    let si = floor(uy * bricks);
    let sf = fract(uy * bricks);
    let thr = (si + 0.5) / bricks;
    let pk_i = floor(clamp(pk, 0.0, 0.999) * bricks);
    if (sf <= 0.18 || sf >= 0.84) { return vec3<f32>(0.0); }
    let is_top = thr > 0.60;
    if (pk > 0.025 && si == pk_i) {
        return amber_hi * 1.25 * lum_s * gate;
    }
    if (lv > 0.015 && thr <= lv) {
        return select(mix(cyan, cyan_core, thr), amber, is_top) * lum_s * gate;
    }
    return select(cyan, amber, is_top) * 0.03 * lum_s * gate;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let gate = clamp(safe_fin(u_oel.horiz_and_optics.z), 0.0, 1.0);
    let dock_y = safe_fin(u_oel.horiz_and_optics.w);
    if (gate <= 1.0e-5 || py < dock_y) {
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(0.0, 0.0, 0.0, 1.0));
        return;
    }

    let tw = max(u_oel.canvas.x, 1.0);
    let top_rule = u_oel.canvas.z;
    let bot_rule = u_oel.canvas.w;
    let horizon_y = u_oel.horiz_and_optics.x;
    let lum_s = clamp(safe_fin(u_oel.horiz_and_optics.y), 0.55, 1.35);
    let mode_i = i32(round(u_oel.panel_state.x));
    let phase_t = safe_fin(u_oel.dynamics.y);

    let cyan = oel_hdr(vec3<f32>(0.102, 0.902, 1.000), 1.48);
    let amber = oel_hdr(vec3<f32>(1.000, 0.604, 0.102), 1.72);
    // Subtle deep-obsidian OEL substrate (multiplied by gate -> 0.0 on silence).
    var col = vec3<f32>(0.0012, 0.0024, 0.0042) * gate;

    if (abs(py - top_rule) < 0.75 || abs(py - bot_rule) < 0.75) {
        let edge_fade = smoothstep(4.0, 26.0, px) * smoothstep(tw - 4.0, tw - 26.0, px);
        col += cyan * 0.24 * edge_fade * lum_s * gate;
    }

    if (mode_i == 0) {
        if (in_rect(px, py, u_oel.plot_rect)) {
            col += eval_mode0(px, py, u_oel.plot_rect, horizon_y, gate, lum_s, phase_t);
        }
    } else if (mode_i == 1) {
        col += eval_mode1(px, py, u_oel.plot_rect, u_oel.center_bar_rect, gate, lum_s);
    } else {
        if (in_rect(px, py, u_oel.vu_l_rect)) {
            col += eval_vu_arc(px, py, u_oel.vu_l_rect, u_oel.panel_state.z, gate, lum_s);
        } else if (in_rect(px, py, u_oel.vu_r_rect)) {
            col += eval_vu_arc(px, py, u_oel.vu_r_rect, u_oel.panel_state.w, gate, lum_s);
        } else if (in_rect(px, py, u_oel.bridge_rect)) {
            col += eval_bridge13(px, py, u_oel.bridge_rect, gate, lum_s);
        }
    }

    // Crisp R8Unorm HUD typography: Cyan left/bottom Hz labels, Amber right badges.
    let ink = load_ink(i32(gid.x), i32(gid.y));
    if (ink > 0.01) {
        let is_top_right = py < top_rule && px > tw * 0.42;
        let ink_tint = select(cyan * 1.10, amber * 1.08, is_top_right);
        col = mix(col, ink_tint * lum_s, ink * 0.94);
    }

    // Authentic fine OEL dot-pitch micro-gutter texture (1 px subtle darkening).
    let pitch_x = (gid.x & 3u) == 0u;
    let pitch_y = (gid.y & 3u) == 0u;
    let pitch_m = select(1.0, 0.86, pitch_x || pitch_y);
    col *= pitch_m * gate;

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(12.0)), 1.0));
}
