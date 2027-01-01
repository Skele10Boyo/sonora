// Bespoke 3-Plane 24-Band Cyan/Amber VFD + 3-Band PEQ Spline Compute Shader
// 1992 Technics SH-GE90 Digital Sound Processor / 24-Band Parametric Equalizer
// Compiled with GROUP0_WGSL_HEADER prepended (uses sonora_iso31_lrhp & sonora_transient_punch).
//   Mode 0: 24-BAND BAR + PEAK (+ subtle 3-band PEQ spline overlay)
//   Mode 1: EQ CURVE + RTA (prominent 3-band PEQ spline + dimmed 24-band RTA floor)
//   Mode 2: AURORA HOLD (glowing cyan-to-amber persistence trails above live bars)

struct VfdTechnicsGe90Uniform {
    canvas: vec4<f32>,      // [total_w, total_h, top_strip_h, bot_strip_h]
    grid: vec4<f32>,        // [grid_x0, grid_w, grid_y0, grid_h]
    scale_box: vec4<f32>,   // [scale_x0, scale_w, header_rule_y, is_bare_01]
    state_a: vec4<f32>,     // [spectrum_mode, dsp_mode, eq_on_01, q_narrow_01]
    state_b: vec4<f32>,     // [dimmer_gain, phosphor_gain, silent_gate, punch]
    peq_bands: vec4<f32>,   // [low_band_idx, mid_band_idx, high_band_idx, selected_band]
    peq_gains_q: vec4<f32>, // [low_db, mid_db, high_db, peq_q_val]
    pill_boxes: array<vec4<f32>, 4>,
    levels_24: array<vec4<f32>, 6>,
    peaks_24: array<vec4<f32>, 6>,
    trails_24: array<vec4<f32>, 6>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdTechnicsGe90Uniform;
@group(1) @binding(2) var t_top_bot_ink: texture_2d<f32>;
@group(1) @binding(3) var t_scale_ink: texture_2d<f32>;

const NUM_BANDS: i32 = 24;
const NUM_SEGS: i32 = 16;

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
    let lin = vec3<f32>(srgb_ch_to_lin(c.r), srgb_ch_to_lin(c.g), srgb_ch_to_lin(c.b));
    return vec3<f32>(aces_inv_ch(lin.r), aces_inv_ch(lin.g), aces_inv_ch(lin.b));
}

fn phosphor_hdr(c_srgb: vec3<f32>, gain: f32) -> vec3<f32> {
    return vec3<f32>(srgb_ch_to_lin(c_srgb.r), srgb_ch_to_lin(c_srgb.g), srgb_ch_to_lin(c_srgb.b)) * gain;
}

fn read24(arr: array<vec4<f32>, 6>, i: i32) -> f32 {
    let idx = clamp(i, 0, 23);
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

fn ge90_iso_idx(bi: i32) -> f32 {
    switch (bi) {
        case 0: { return 2.00; }   // 31.5
        case 1: { return 3.00; }   // 40
        case 2: { return 4.00; }   // 50
        case 3: { return 5.00; }   // 63
        case 4: { return 6.00; }   // 80
        case 5: { return 7.00; }   // 100
        case 6: { return 8.00; }   // 125
        case 7: { return 9.00; }   // 160
        case 8: { return 10.41; }  // 220
        case 9: { return 12.00; }  // 315
        case 10: { return 13.52; } // 450
        case 11: { return 15.00; } // 630
        case 12: { return 16.00; } // 800
        case 13: { return 17.00; } // 1k
        case 14: { return 18.00; } // 1.25k
        case 15: { return 19.00; } // 1.6k
        case 16: { return 20.41; } // 2.2k
        case 17: { return 22.00; } // 3.15k
        case 18: { return 23.52; } // 4.5k
        case 19: { return 25.00; } // 6.3k
        case 20: { return 26.00; } // 8k
        case 21: { return 27.00; } // 10k
        case 22: { return 28.00; } // 12.5k
        default: { return 29.00; } // 16k
    }
}

fn live_band_iso_cqt(bi: i32, gate: f32) -> f32 {
    if (gate <= 1.0e-4) { return 0.0; }
    let fi = ge90_iso_idx(bi);
    let i0 = clamp(i32(floor(fi)), 0, 30);
    let i1 = min(i0 + 1, 30);
    let lr0 = sonora_iso31_lrhp(i0);
    let lr1 = sonora_iso31_lrhp(i1);
    let raw = mix(max(lr0.r, lr0.g), max(lr1.r, lr1.g), fract(fi));
    var iso01 = 0.0;
    if (raw > 1.0e-5) {
        let db = 20.0 * log(raw) / log(10.0);
        iso01 = clamp((db + 64.0) / 58.0, 0.0, 1.0);
    }
    let cqt_x = i32(clamp(f32(bi) / 23.0 * 511.0, 0.0, 511.0));
    let cqt_v = safe_fin(textureLoad(t_audio_data, vec2<i32>(cqt_x, 3), 0).r);
    return max(iso01, cqt_v * 0.72) * gate;
}

fn eval_peq_curve_db(x_band: f32) -> f32 {
    let q_val = clamp(u_vfd.peq_gains_q.w, 0.6, 4.0);
    let sharp = 0.14 * q_val * q_val;
    let d0 = x_band - (u_vfd.peq_bands.x + 0.5);
    let d1 = x_band - (u_vfd.peq_bands.y + 0.5);
    let d2 = x_band - (u_vfd.peq_bands.z + 0.5);
    let sum_db = u_vfd.peq_gains_q.x * exp(-d0 * d0 * sharp)
        + u_vfd.peq_gains_q.y * exp(-d1 * d1 * sharp)
        + u_vfd.peq_gains_q.z * exp(-d2 * d2 * sharp);
    return clamp(sum_db, -12.0, 12.0);
}

fn shade_pill_border(px: f32, py: f32, rect: vec4<f32>, tint: vec3<f32>, is_active: bool, dim_g: f32) -> vec3<f32> {
    if (rect.z <= rect.x + 4.0 || rect.w <= rect.y + 4.0) { return vec3<f32>(0.0); }
    let bc = (rect.xy + rect.zw) * 0.5;
    let bh = (rect.zw - rect.xy) * 0.5;
    let d = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bh, min(bh.y * 0.35, 3.0));
    if (d < -1.8 || d > 2.2) { return vec3<f32>(0.0); }
    let edge = 1.0 - smoothstep(0.0, 1.15, abs(d));
    let fill = select(0.0, 0.06, d < 0.0 && is_active);
    return tint * (edge * select(0.24, 0.92, is_active) + fill) * dim_g;
}

fn eval_grid_pixel(
    px: f32,
    py: f32,
    gx0: f32,
    gw: f32,
    gy0: f32,
    gh: f32,
    spec_mode: i32,
    eq_on: bool,
    dim_g: f32,
    phos_g: f32,
    gate: f32,
    punch: f32,
    bg_base: vec3<f32>,
) -> vec3<f32> {
    let cyan = phosphor_hdr(vec3<f32>(0.267, 0.949, 0.847), 1.54);      // #44F2D8
    let cyan_hot = phosphor_hdr(vec3<f32>(0.780, 1.000, 0.960), 1.88);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.471, 0.220), 1.66);     // #FF7838
    let amber_hot = phosphor_hdr(vec3<f32>(1.000, 0.720, 0.460), 1.96);
    let unlit_seg = vec3<f32>(0.0012, 0.0072, 0.0080);

    let lx = px - gx0;
    let ly = py - gy0;
    let band_w = gw / f32(NUM_BANDS);
    let seg_h = gh / f32(NUM_SEGS);

    let bi = clamp(i32(floor(lx / band_w)), 0, NUM_BANDS - 1);
    let col_lx = lx - f32(bi) * band_w;

    let row_from_top = i32(floor(ly / seg_h));
    let row = clamp(NUM_SEGS - 1 - row_from_top, 0, NUM_SEGS - 1);
    let seg_ly = ly - f32(row_from_top) * seg_h;

    let lvl_cpu = clamp(read24(u_vfd.levels_24, bi), 0.0, 1.0);
    let iso_snap = live_band_iso_cqt(bi, gate) * 0.14;
    let level = select(0.0, clamp(max(lvl_cpu, iso_snap), 0.0, 1.0), gate > 1.0e-4 && lvl_cpu >= 0.006);
    let pk_cpu = clamp(read24(u_vfd.peaks_24, bi), level, 1.0);
    let peak = select(0.0, pk_cpu, gate > 1.0e-4 && pk_cpu >= 0.02);
    let tr_cpu = clamp(read24(u_vfd.trails_24, bi), level, 1.0);
    let trail = select(0.0, tr_cpu, gate > 1.0e-4 && tr_cpu >= 0.02);

    let rta_scale = select(1.0, 0.40, spec_mode == 1);
    var lit_rows = i32(floor(level * f32(NUM_SEGS) + 0.05));
    if (level < 0.02) { lit_rows = 0; }
    var peak_row = -1;
    let pk_cnt = i32(floor(peak * f32(NUM_SEGS) + 0.05));
    if (peak >= 0.02 && pk_cnt > 0) {
        peak_row = min(pk_cnt - 1, NUM_SEGS - 1);
    }
    var trail_rows = 0;
    if (spec_mode == 2 && trail >= 0.02) {
        trail_rows = min(i32(floor(trail * f32(NUM_SEGS) + 0.05)), NUM_SEGS);
    }

    var out_c = bg_base;

    // Subtle static 0 dB center hairline & etched faint horizontal ticks.
    let y_zero = gy0 + gh * 0.5;
    if (abs(py - y_zero) < 0.72 && ((i32(px) & 7) < 5)) {
        out_c += cyan * 0.028 * dim_g;
    }
    if (col_lx < 0.65 || col_lx > band_w - 0.65) {
        out_c += cyan * (0.008 + 0.040 * level * gate) * dim_g;
    }

    let gap_x = clamp(band_w * 0.14, 1.2, 5.5);
    let seg_hw = max((band_w - 2.0 * gap_x) * 0.5, 1.2);
    let gap_y = max(seg_h * 0.21, 1.0);
    let seg_hh = max(seg_h * 0.5 - gap_y, 0.85);
    let seg_r = clamp(min(seg_hw, seg_hh) * 0.26, 0.4, 2.2);
    let p_seg = vec2<f32>(col_lx - band_w * 0.5, seg_ly - seg_h * 0.5);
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
        let is_hot_zone = row >= 12; // +6 .. +12 dB upper amber-coral zone

        var seg_c = unlit_seg;
        if (is_lit) {
            let core = smoothstep(0.0, 1.0, 1.0 - abs(p_seg.y) / max(seg_hh, 1.0));
            let g_hdr = mix(0.84, 1.28, row_t) * (1.0 + 0.16 * punch) * rta_scale * dim_g * phos_g;
            if (is_hot_zone) {
                let amt = f32(row - 11) / 4.0;
                seg_c = mix(amber, amber_hot, 0.28 * amt * core) * g_hdr * zno;
            } else {
                let c_mix = mix(cyan, cyan_hot, 0.22 * row_t * core);
                let top_warm = smoothstep(9.0, 12.0, f32(row)) * 0.18;
                seg_c = mix(c_mix, amber, top_warm) * g_hdr * zno;
            }
        } else if (spec_mode == 2 && row < trail_rows && gate > 1.0e-4) {
            let t_frac = f32(row - lit_rows + 1) / max(f32(trail_rows - lit_rows + 1), 1.0);
            let aurora_col = mix(cyan, amber, clamp(0.25 + 0.75 * row_t, 0.0, 1.0));
            seg_c = aurora_col * (0.48 * (1.0 - 0.55 * t_frac) * gate * dim_g * phos_g) * zno;
        }
        if (is_peak) {
            let pk_col = select(amber, amber_hot, peak > 0.74);
            seg_c = pk_col * (1.28 * dim_g * phos_g) * zno;
        }
        out_c = mix(out_c, seg_c, sm);
    }

    // 3-Band Parametric EQ Spline Curve Overlay + Anchor Nodes (strictly gated to 0 on silence!).
    if (eq_on && gate > 1.0e-4) {
        let xb = clamp(lx / max(band_w, 1.0), 0.0, f32(NUM_BANDS));
        let sel_i = i32(round(u_vfd.peq_bands.w));
        let r_n = max(gh * 0.044, 3.2);
        var node_mask = 0.0;
        for (var ni = 0; ni < 3; ni = ni + 1) {
            let nb = select(select(u_vfd.peq_bands.x, u_vfd.peq_bands.y, ni == 1), u_vfd.peq_bands.z, ni == 2);
            let nx = (nb + 0.5) * band_w;
            let ny = y_zero - gy0 - (eval_peq_curve_db(nb + 0.5) / 12.0) * (gh * 0.42);
            let nd = length(vec2<f32>(lx - nx, ly - ny));
            node_mask = max(node_mask, 1.0 - smoothstep(r_n * 0.65, r_n * 1.15, nd));
        }

        let eps = 0.10;
        let cy = y_zero - gy0 - (eval_peq_curve_db(xb) / 12.0) * (gh * 0.42);
        let slope = (eval_peq_curve_db(xb + eps) - eval_peq_curve_db(xb - eps)) * (gh * 0.42 / 12.0)
            / max(2.0 * eps * band_w, 1.0);
        let cd = abs(ly - cy) / sqrt(1.0 + slope * slope);
        let lw = select(max(1.2, gh * 0.011), max(1.8, gh * 0.017), spec_mode == 1);
        let curve_str = select(0.76, 1.24, spec_mode == 1) * gate * dim_g * phos_g;
        let curve_col = select(cyan_hot, amber_hot, spec_mode == 1);
        let curve_hit = (exp(-sq(cd / lw)) * 0.92 + exp(-sq(cd / (lw * 3.2))) * 0.24) * (1.0 - node_mask);
        out_c += curve_col * curve_hit * curve_str;

        for (var ni = 0; ni < 3; ni = ni + 1) {
            let nb = select(select(u_vfd.peq_bands.x, u_vfd.peq_bands.y, ni == 1), u_vfd.peq_bands.z, ni == 2);
            let nx = (nb + 0.5) * band_w;
            let ny = y_zero - gy0 - (eval_peq_curve_db(nb + 0.5) / 12.0) * (gh * 0.42);
            let nd = length(vec2<f32>(lx - nx, ly - ny));
            let is_sel = ni == sel_i;
            let nm = 1.0 - smoothstep(r_n * 0.60, r_n * 1.15, nd);
            let nc = select(cyan * 1.05, amber_hot * 1.28, is_sel);
            out_c += nc * nm * gate * dim_g * phos_g;
        }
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

    let spec_mode = i32(round(u_vfd.state_a.x));
    let dsp_mode = i32(round(u_vfd.state_a.y));
    let eq_on = u_vfd.state_a.z > 0.5;
    let q_narrow = u_vfd.state_a.w > 0.5;
    let dim_g = clamp(u_vfd.state_b.x, 0.35, 1.15);
    let phos_g = clamp(u_vfd.state_b.y, 0.40, 1.75);
    let gate = clamp(u_vfd.state_b.z, 0.0, 1.0);
    let punch = clamp(max(u_vfd.state_b.w, sonora_transient_punch()), 0.0, 1.0) * gate;

    // Plane 1: Deep smoked dark mineral-glass VFD cavity (#040709).
    let bg_base = srgb_to_hdr(vec3<f32>(0.0157, 0.0275, 0.0353));
    let uv = vec2<f32>(px / tw, py / th);
    let vig = 1.0 - 0.22 * pow(length((uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(1.20, 1.38)), 2.0);
    var col = bg_base * clamp(vig, 0.68, 1.0);

    // Plane 2: 3 static 680 nm ultra-faint horizontal tungsten cathode filaments (zero flicker).
    var fil_sum = 0.0;
    for (var fk = 0; fk < 3; fk = fk + 1) {
        let fy = gy0 + gh * (f32(fk) + 1.0) / 4.0;
        let fd = (py - fy) / 0.85;
        fil_sum += exp(-fd * fd);
    }
    col += min(vec3<f32>(0.008, 0.0016, 0.0008) * fil_sum, vec3<f32>(0.008, 0.0016, 0.0008));

    let tube_bdr = min(min(px, tw - px), min(py, th - py));
    if (tube_bdr < 1.5) {
        col += vec3<f32>(0.016, 0.064, 0.058) * dim_g * (1.0 - smoothstep(0.0, 1.5, tube_bdr));
    }

    let cyan = phosphor_hdr(vec3<f32>(0.267, 0.949, 0.847), 1.36);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.471, 0.220), 1.44);

    // Top VFD Annunciator Strip: boxed [DSP], [EQ], [Q], and live WASAPI/GSMTC stream header.
    if (py < top_h) {
        let dsp_c = select(cyan * 0.55, amber, dsp_mode > 0);
        let eq_c = select(cyan * 0.48, cyan, eq_on);
        let q_c = select(cyan * 0.88, amber * 0.96, q_narrow);
        col += shade_pill_border(px, py, u_vfd.pill_boxes[0], dsp_c, dsp_mode > 0, dim_g);
        col += shade_pill_border(px, py, u_vfd.pill_boxes[1], eq_c, eq_on, dim_g);
        col += shade_pill_border(px, py, u_vfd.pill_boxes[2], q_c, q_narrow, dim_g);

        let tb_cov = load_top_bot_ink(ix, iy);
        if (tb_cov > 0.01) {
            var ink_c = cyan * (0.68 + 0.34 * gate) * dim_g;
            if (px <= u_vfd.pill_boxes[0].z + 1.0) {
                ink_c = dsp_c * dim_g;
            } else if (px <= u_vfd.pill_boxes[1].z + 1.0) {
                ink_c = eq_c * dim_g;
            } else if (px <= u_vfd.pill_boxes[2].z + 1.0) {
                ink_c = q_c * dim_g;
            }
            col = mix(col, ink_c, tb_cov);
        }
        if (abs(py - hrule_y) < 0.72 && px >= sc_x0 && px <= gx0 + gw) {
            col += cyan * 0.16 * dim_g;
        }
    }

    // Bottom 24-band frequency labels.
    if (py >= gy0 + gh) {
        let by = iy - i32(round(gy0 + gh)) + i32(round(top_h));
        let b_cov = load_top_bot_ink(ix, by);
        if (b_cov > 0.01) {
            col = mix(col, cyan * 0.84 * dim_g, b_cov);
        }
    }

    // Left dB legend (+12, +6, 0, -6, -12).
    if (py >= gy0 && py < gy0 + gh && px >= sc_x0 && px < gx0) {
        let s_cov = load_scale_ink(ix - i32(round(sc_x0)), iy - i32(round(gy0)));
        if (s_cov > 0.01) {
            col = mix(col, cyan * 0.82 * dim_g, s_cov);
        }
    }

    // Main 24-band 16-segment VFD matrix + 3-band PEQ spline curve overlay.
    if (px >= gx0 && px < gx0 + gw && py >= gy0 && py < gy0 + gh) {
        col = eval_grid_pixel(px, py, gx0, gw, gy0, gh, spec_mode, eq_on, dim_g, phos_g, gate, punch, col);
    }

    // Plane 3: Subtle hexagonal anode micro-mesh overlay across glowing glass.
    let hx = hex_mesh_edge_dist(vec2<f32>(px, py) / 3.8);
    col *= (1.0 - 0.08 * (1.0 - smoothstep(0.02, 0.12, hx)));

    textureStore(t_out, vec2<i32>(ix, iy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0));
}
