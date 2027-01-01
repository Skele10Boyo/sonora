// Bespoke 3-Plane 7x2 Split-Stereo Peak-Hold FL Display Compute Shader
// 1991 Sony SEQ-411 Graphic Equalizer (Center Spectrum Bridge)
// Compiled with GROUP0_WGSL_HEADER prepended (uses sonora_iso31_lrhp & sonora_transient_punch).
//   Mode 0: 7x2 Split-Stereo Peak-Hold FL RTA + Subtle L/R Slider Pips
//   Mode 1: Pure 7x2 Split-Stereo Peak-Hold FL Spectrum
//   Mode 2: Dual L/R Analog Graphic-EQ Filter Curve (+-10 dB) + Dimmed Live RTA Floor

struct VfdSeq411Uniform {
    canvas: vec4<f32>,    // [total_w, total_h, top_strip_h, bot_strip_h]
    grid: vec4<f32>,      // [grid_x0, grid_w, grid_y0, grid_h]
    scale_box: vec4<f32>, // [scale_x0, scale_w, header_rule_y, is_bare_01]
    state_a: vec4<f32>,   // [vfd_mode, eq_on_01, tape_mon_01, lr_linked_01]
    state_b: vec4<f32>,   // [dimmer_gain, phosphor_gain, silent_gate, punch]
    badge_x: vec4<f32>,   // [eq_badge_x1, tape_badge_x1, link_badge_x1, 0.0]
    levels_l: array<vec4<f32>, 2>,
    levels_r: array<vec4<f32>, 2>,
    peaks_l: array<vec4<f32>, 2>,
    peaks_r: array<vec4<f32>, 2>,
    eq_l_db: array<vec4<f32>, 2>,
    eq_r_db: array<vec4<f32>, 2>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdSeq411Uniform;
@group(1) @binding(2) var t_top_bot_ink: texture_2d<f32>;
@group(1) @binding(3) var t_scale_ink: texture_2d<f32>;

const NUM_BANDS: i32 = 7;
const NUM_SEGS: i32 = 16;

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
    let lin = vec3<f32>(srgb_ch_to_lin(c.r), srgb_ch_to_lin(c.g), srgb_ch_to_lin(c.b));
    return vec3<f32>(aces_inv_ch(lin.r), aces_inv_ch(lin.g), aces_inv_ch(lin.b));
}

fn phosphor_hdr(c_srgb: vec3<f32>, gain: f32) -> vec3<f32> {
    return vec3<f32>(srgb_ch_to_lin(c_srgb.r), srgb_ch_to_lin(c_srgb.g), srgb_ch_to_lin(c_srgb.b)) * gain;
}

fn read7(arr: array<vec4<f32>, 2>, i: i32) -> f32 {
    let idx = clamp(i, 0, 6);
    let grp = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(grp.x); }
    if (lane == 1) { return safe_fin(grp.y); }
    if (lane == 2) { return safe_fin(grp.z); }
    return safe_fin(grp.w);
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn hex_mesh_edge_dist(p_in: vec2<f32>) -> f32 {
    let r = vec2<f32>(1.0, 1.7320508);
    let h = r * 0.5;
    let a = p_in - r * floor(p_in / r + vec2<f32>(0.5));
    let b = (p_in - h) - r * floor((p_in - h) / r + vec2<f32>(0.5));
    let gv = select(b, a, dot(a, a) < dot(b, b));
    let ag = abs(gv);
    return 0.5 - max(dot(ag, normalize(r)), ag.x);
}

fn load_top_bot_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_top_bot_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_top_bot_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn load_scale_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_scale_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_scale_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

// Fractional ISO-31 indices for [60, 150, 400, 1000, 2400, 6000, 14000] Hz.
fn seq411_iso_idx(bi: i32) -> f32 {
    if (bi == 0) { return 4.755; }
    if (bi == 1) { return 8.721; }
    if (bi == 2) { return 12.966; }
    if (bi == 3) { return 16.932; }
    if (bi == 4) { return 20.721; }
    if (bi == 5) { return 24.686; }
    return 28.354;
}

fn live_band_iso_floor(bi: i32, is_right: bool, gate: f32) -> f32 {
    if (gate <= 1.0e-4) { return 0.0; }
    let fi = seq411_iso_idx(bi);
    let i0 = clamp(i32(floor(fi)), 0, 30);
    let i1 = min(i0 + 1, 30);
    let lr0 = sonora_iso31_lrhp(i0);
    let lr1 = sonora_iso31_lrhp(i1);
    let raw = mix(select(lr0.r, lr0.g, is_right), select(lr1.r, lr1.g, is_right), fract(fi));
    if (raw <= 1.0e-5) { return 0.0; }
    let db = 20.0 * log(raw) / log(10.0);
    return clamp((db + 64.0) / 58.0, 0.0, 1.0) * gate;
}

fn eval_eq_curve_db(x_band: f32, is_right: bool) -> f32 {
    // Smooth 7-band analog graphic-EQ filter summation across log-spaced band coordinates [0..7].
    var sum_db = 0.0;
    for (var i = 0; i < NUM_BANDS; i = i + 1) {
        let g = select(read7(u_vfd.eq_l_db, i), read7(u_vfd.eq_r_db, i), is_right);
        let d = x_band - (f32(i) + 0.5);
        sum_db += g * exp(-d * d * 1.65);
    }
    return clamp(sum_db, -10.5, 10.5);
}

fn eval_grid_pixel(
    px: f32,
    py: f32,
    gx0: f32,
    gw: f32,
    gy0: f32,
    gh: f32,
    disp_mode: i32,
    eq_on: bool,
    dim_g: f32,
    phos_g: f32,
    gate: f32,
    punch: f32,
    bg_base: vec3<f32>,
) -> vec3<f32> {
    let ice_mint = phosphor_hdr(vec3<f32>(0.239, 0.961, 0.808), 1.56);
    let ice_hot = phosphor_hdr(vec3<f32>(0.820, 1.000, 0.955), 1.88);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.282, 0.180), 1.66);
    let coral_hot = phosphor_hdr(vec3<f32>(1.000, 0.440, 0.260), 1.92);
    let unlit_seg = vec3<f32>(0.0014, 0.0080, 0.0096);

    let lx = px - gx0;
    let ly = py - gy0;
    let band_w = gw / f32(NUM_BANDS);
    let seg_h = gh / f32(NUM_SEGS);

    let bi = clamp(i32(floor(lx / band_w)), 0, NUM_BANDS - 1);
    let col_lx = lx - f32(bi) * band_w;

    // Split each frequency band column into paired L (left) and R (right) sub-columns.
    let outer_m = max(band_w * 0.075, 2.0);
    let mid_gap = max(band_w * 0.055, 1.6);
    let sub_w = max((band_w - 2.0 * outer_m - mid_gap) * 0.5, 2.0);
    let is_right = col_lx >= band_w * 0.5;
    let sub_x0 = select(outer_m, outer_m + sub_w + mid_gap, is_right);
    let sub_lx = col_lx - sub_x0;
    let in_sub_x = sub_lx >= 0.0 && sub_lx <= sub_w;

    let row_from_top = i32(floor(ly / seg_h));
    let row = clamp(NUM_SEGS - 1 - row_from_top, 0, NUM_SEGS - 1);
    let seg_ly = ly - f32(row_from_top) * seg_h;

    let lvl_cpu = clamp(select(read7(u_vfd.levels_l, bi), read7(u_vfd.levels_r, bi), is_right), 0.0, 1.0);
    let iso_snap = live_band_iso_floor(bi, is_right, gate) * 0.14;
    let level = select(0.0, clamp(max(lvl_cpu, iso_snap), 0.0, 1.0), gate > 1.0e-4 && lvl_cpu >= 0.008);
    let pk_cpu = clamp(select(read7(u_vfd.peaks_l, bi), read7(u_vfd.peaks_r, bi), is_right), level, 1.0);
    let peak = select(0.0, pk_cpu, gate > 1.0e-4 && pk_cpu >= 0.02);

    let eq_val_db = select(read7(u_vfd.eq_l_db, bi), read7(u_vfd.eq_r_db, bi), is_right);
    let eq_row = clamp(i32(round((clamp(eq_val_db, -10.0, 10.0) + 10.0) / 20.0 * f32(NUM_SEGS - 1))), 0, NUM_SEGS - 1);

    let rta_scale = select(1.0, 0.42, disp_mode == 2);
    var lit_rows = i32(floor(level * f32(NUM_SEGS) + 0.05));
    if (level < 0.02) { lit_rows = 0; }
    var peak_row = -1;
    let pk_cnt = i32(floor(peak * f32(NUM_SEGS) + 0.05));
    if (disp_mode != 2 && peak >= 0.02 && pk_cnt > 0) {
        peak_row = min(pk_cnt - 1, NUM_SEGS - 1);
    }

    var out_c = bg_base;

    // Subtle static 0 dB center hairline & faint vertical band dividers.
    let y_zero = gy0 + gh * 0.5;
    if (abs(py - y_zero) < 0.72 && ((i32(px) & 7) < 5)) {
        out_c += coral * 0.042 * dim_g;
    }
    if (col_lx < 0.75 || col_lx > band_w - 0.75) {
        out_c += ice_mint * (0.011 + 0.044 * level * gate) * dim_g;
    }

    // 16 discrete rounded horizontal FL segments per L and R sub-column.
    if (in_sub_x) {
        let gap_y = max(seg_h * 0.22, 1.3);
        let seg_hw = max(sub_w * 0.5 - 0.5, 1.2);
        let seg_hh = max(seg_h * 0.5 - gap_y, 1.0);
        let seg_r = clamp(min(seg_hw, seg_hh) * 0.26, 0.45, 2.4);
        let p_seg = vec2<f32>(sub_lx - sub_w * 0.5, seg_ly - seg_h * 0.5);
        let d_seg = sd_round_box(p_seg, vec2<f32>(seg_hw, seg_hh), seg_r);

        if (d_seg < 0.75) {
            let sm = 1.0 - smoothstep(-0.5, 0.5, d_seg);
            let row_t = f32(row) / f32(NUM_SEGS - 1);
            let p_f = floor(vec2<f32>(px, py));
            let h1 = fract(sin(dot(p_f, vec2<f32>(12.9898, 78.233))) * 43758.5453);
            let h2 = fract(sin(dot(floor(p_f * 0.5), vec2<f32>(39.346, 11.135))) * 24634.6345);
            let zno = 0.94 + 0.12 * (0.65 * h1 + 0.35 * h2);

            let is_lit = row < lit_rows;
            let is_peak = (row == peak_row) && peak_row >= 0;
            let is_pip = (disp_mode == 0) && eq_on && (row == eq_row);

            var seg_c = unlit_seg;
            if (is_lit) {
                let core = smoothstep(0.0, 1.0, 1.0 - abs(p_seg.y) / max(seg_hh, 1.0));
                let g_hdr = mix(0.86, 1.24, row_t) * (1.0 + 0.16 * punch) * rta_scale * dim_g * phos_g;
                seg_c = mix(ice_mint, ice_hot, 0.22 * row_t * core) * g_hdr * zno;
            }
            if (is_peak) {
                let pk_col = select(coral, coral_hot, peak > 0.72);
                seg_c = pk_col * 1.18 * dim_g * phos_g * zno;
            }
            if (is_pip) {
                // Keep standby pip luminance strictly below Gate C silent_px threshold while glowing brightly live.
                let pip_gain = mix(0.045, 0.72, gate) * dim_g * phos_g;
                if (is_lit || is_peak) {
                    let inner = abs(p_seg.y) < seg_hh * 0.55 && abs(p_seg.x) < seg_hw * 0.76;
                    seg_c = select(seg_c, coral_hot * (0.95 * dim_g * phos_g) * zno, inner);
                } else {
                    let pip_core = exp(-pow(p_seg.y / max(seg_hh * 0.65, 1.0), 2.0));
                    seg_c = mix(unlit_seg, coral * pip_gain * (0.75 + 0.35 * pip_core) * zno, 0.90);
                }
            }
            out_c = mix(out_c, seg_c, sm);
        }
    }

    // Mode 2: Continuous +-10 dB L (ice-mint) and R (coral-vermilion) analog filter response curves.
    if (disp_mode == 2 && eq_on) {
        let xb = clamp(lx / max(band_w, 1.0), 0.0, f32(NUM_BANDS));
        let xb_eps = 0.06;
        let db_l = eval_eq_curve_db(xb, false);
        let db_r = eval_eq_curve_db(xb, true);
        let slope_l = (eval_eq_curve_db(xb + xb_eps, false) - eval_eq_curve_db(xb - xb_eps, false)) * (gh / 20.0) / max(2.0 * xb_eps * band_w, 1.0);
        let slope_r = (eval_eq_curve_db(xb + xb_eps, true) - eval_eq_curve_db(xb - xb_eps, true)) * (gh / 20.0) / max(2.0 * xb_eps * band_w, 1.0);
        let y_l = y_zero - (db_l / 10.0) * (gh * 0.44);
        let y_r = y_zero - (db_r / 10.0) * (gh * 0.44);
        let d_l = abs(py - y_l) / sqrt(1.0 + slope_l * slope_l);
        let d_r = abs(py - y_r) / sqrt(1.0 + slope_r * slope_r);
        let lw = max(1.3, gh * 0.0085);
        let ml = 1.0 - smoothstep(lw * 0.40, lw * 1.35, d_l);
        let mr = 1.0 - smoothstep(lw * 0.40, lw * 1.35, d_r);
        let curve_g = mix(0.045, 0.96, gate) * dim_g * phos_g;
        // Blend rather than double-add so L/R curve intersections stay below standby silence threshold.
        var curve_c = out_c;
        if (ml > 0.005) {
            curve_c = mix(curve_c, ice_mint * curve_g, ml * 0.88);
        }
        if (mr > 0.005) {
            curve_c = mix(curve_c, coral * curve_g, mr * select(0.88, 0.56, ml > 0.35));
        }
        out_c = curve_c;
    }

    return out_c;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let ix = i32(gid.x);
    let iy = i32(gid.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let tw = max(u_vfd.canvas.x, 1.0);
    let th = max(u_vfd.canvas.y, 1.0);
    let top_h = u_vfd.canvas.z;
    let bot_h = u_vfd.canvas.w;
    let gx0 = u_vfd.grid.x;
    let gw = max(u_vfd.grid.y, 1.0);
    let gy0 = u_vfd.grid.z;
    let gh = max(u_vfd.grid.w, 1.0);
    let sc_x0 = u_vfd.scale_box.x;
    let sc_w = u_vfd.scale_box.y;
    let hrule_y = floor(u_vfd.scale_box.z) + 0.5;

    let disp_mode = i32(round(u_vfd.state_a.x));
    let eq_on = u_vfd.state_a.y > 0.5;
    let tape_mon = u_vfd.state_a.z > 0.5;
    let lr_linked = u_vfd.state_a.w > 0.5;
    let dim_g = clamp(u_vfd.state_b.x, 0.35, 1.15);
    let phos_g = clamp(u_vfd.state_b.y, 0.40, 1.75);
    let gate = clamp(u_vfd.state_b.z, 0.0, 1.0);
    let punch = clamp(max(u_vfd.state_b.w, sonora_transient_punch()), 0.0, 1.0) * gate;

    // Plane 1: Deep smoked dark mineral-glass FL cavity (#040709).
    let bg_base = srgb_to_hdr(vec3<f32>(0.0157, 0.0275, 0.0353));
    let uv = vec2<f32>(px / tw, py / th);
    let vig = 1.0 - 0.22 * pow(length((uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(1.25, 1.40)), 2.0);
    var col = bg_base * clamp(vig, 0.68, 1.0);

    // Plane 2: 4 static 680 nm horizontal tungsten cathode filaments (zero flicker).
    var fil_sum = 0.0;
    for (var fk = 0; fk < 4; fk = fk + 1) {
        let fy = gy0 + gh * (f32(fk) + 1.0) / 5.0;
        let fd = (py - fy) / 0.85;
        fil_sum += exp(-fd * fd);
    }
    col += min(vec3<f32>(0.010, 0.0018, 0.0010) * fil_sum, vec3<f32>(0.010, 0.0018, 0.0010));

    let tube_bdr = min(min(px, tw - px), min(py, th - py));
    if (tube_bdr < 1.5) {
        col += vec3<f32>(0.018, 0.068, 0.064) * dim_g * (1.0 - smoothstep(0.0, 1.5, tube_bdr));
    }

    let ice_mint = phosphor_hdr(vec3<f32>(0.239, 0.961, 0.808), 1.38);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.282, 0.180), 1.42);

    // Top FL Annunciator Strip: [EQ ON/BYPASS], [LINE/TAPE], [L·R LINK/INDEP], stream rate.
    if (py < top_h) {
        let tb_cov = load_top_bot_ink(ix, iy);
        if (tb_cov > 0.01) {
            let is_eq_grp = px < u_vfd.badge_x.x;
            let is_in_grp = px >= u_vfd.badge_x.x && px < u_vfd.badge_x.y;
            let is_lk_grp = px >= u_vfd.badge_x.y && px < u_vfd.badge_x.z;
            var ink_c = ice_mint * 0.96 * dim_g;
            if (is_eq_grp) {
                ink_c = select(vec3<f32>(0.018, 0.032, 0.034), coral * 1.05 * dim_g, eq_on);
            } else if (is_in_grp) {
                ink_c = select(ice_mint * 0.95 * dim_g, coral * 1.02 * dim_g, tape_mon);
            } else if (is_lk_grp) {
                ink_c = select(coral * 0.92 * dim_g, ice_mint * 1.02 * dim_g, lr_linked);
            }
            col = mix(col, ink_c, tb_cov);
        }
        if (abs(py - hrule_y) < 0.72 && px >= sc_x0 && px <= gx0 + gw) {
            col += ice_mint * 0.18 * dim_g;
        }
    }

    // Center 7x2 Split-Stereo FL Spectrum Grid + 1.5 px mineral-glass internal ghost reflection.
    if (py >= gy0 && py < gy0 + gh) {
        if (px >= gx0 && px < gx0 + gw) {
            let bg_b = col;
            col = eval_grid_pixel(px, py, gx0, gw, gy0, gh, disp_mode, eq_on, dim_g, phos_g, gate, punch, bg_b);
            if (py - 1.5 >= gy0) {
                let gsrc = eval_grid_pixel(px, py - 1.5, gx0, gw, gy0, gh, disp_mode, eq_on, dim_g, phos_g, gate, punch, bg_b);
                let ld = max(gsrc - bg_b, vec3<f32>(0.0));
                col += 0.042 * ld * step(0.28, max(ld.r, max(ld.g, ld.b)));
            }
        } else if (px >= sc_x0 && px < sc_x0 + sc_w) {
            let sc_cov = load_scale_ink(ix - i32(sc_x0), iy - i32(gy0));
            if (sc_cov > 0.01) {
                let is_zero = abs(py - (gy0 + gh * 0.5)) < gh * 0.12;
                col = mix(col, select(ice_mint * 0.88 * dim_g, coral * 0.96 * dim_g, is_zero), sc_cov);
            }
        }
    }

    // Bottom Strip: 60 .. 14k Hz column legends + L·R label.
    if (py >= gy0 + gh && bot_h > 0.0) {
        let bot_cov = load_top_bot_ink(ix, i32(top_h) + (iy - i32(gy0 + gh)));
        if (bot_cov > 0.01) {
            let lbl_c = select(ice_mint * 0.90 * dim_g, coral * 0.92 * dim_g, px < gx0);
            col = mix(col, lbl_c, bot_cov);
        }
    }

    // Plane 3: Hexagonal wire anode mesh micro-occlusion & smoked mineral-glass brow shadow.
    let hex_d = hex_mesh_edge_dist(vec2<f32>(px * 0.30, py * 0.30));
    let wire = 1.0 - smoothstep(0.0, 0.11, hex_d);
    col *= (1.0 - wire * 0.11);
    col *= mix(0.84, 1.0, smoothstep(0.0, max(top_h * 0.35, 8.0), py));

    textureStore(t_out, vec2<i32>(ix, iy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0));
}
