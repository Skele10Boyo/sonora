// Bespoke 3-Plane 9-Band + SUB Tri-Color VFD Compute Shader: 1993 Sony XE-744
// Compiled with GROUP0_WGSL_HEADER prepended (uses sonora_transient_punch).
// Strict silence gate: zero lit segments, caps, markers, curves, graticules, pills, or text when gate <= 1e-4.
// Note: Zero WGSL reserved identifiers (no active/meta/target/filter/mod).

struct VfdCarSonyXe744Uniform {
    canvas: vec4<f32>,             // [tw, th, top_h, bot_h]
    sub_rect: vec4<f32>,           // [x, y, w, h]
    bands_rect: vec4<f32>,         // [x, y, w, h]
    side_rect: vec4<f32>,          // [x, y, w, h]
    fader_rect: vec4<f32>,         // [x, y, w, h]
    optics: vec4<f32>,             // [illum_dimmer, silent_gate, punch, sub_lpf]
    panel_a: vec4<f32>,            // [disp_pattern, eq_routing, preset_idx, selected_band]
    panel_b: vec4<f32>,            // [eq_enabled_01, sub_drive, input_fader_norm, pwr_att_mode]
    sub_vals: vec4<f32>,           // [sub_lvl, sub_pk, l_meter, r_meter]
    stencil_boxes: array<vec4<f32>, 3>,
    levels_9: array<vec4<f32>, 3>,
    peaks_9: array<vec4<f32>, 3>,
    eq_9: array<vec4<f32>, 3>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdCarSonyXe744Uniform;
@group(1) @binding(2) var t_ink: texture_2d<f32>;

const NUM_BANDS: i32 = 9;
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
    return 0.94 + 0.12 * hash21(floor(vec2<f32>(px, py)) * 0.73 + vec2<f32>(13.7, 51.9));
}

fn hex_mesh_edge_dist(p_in: vec2<f32>) -> f32 {
    let r = vec2<f32>(1.0, 1.7320508);
    let h = r * 0.5;
    let a = (p_in - r * floor(p_in / r)) - h;
    let pb = p_in - h;
    let b = (pb - r * floor(pb / r)) - h;
    let g = select(b, a, dot(a, a) < dot(b, b));
    return 0.5 - max(dot(abs(g), normalize(vec2<f32>(1.0, 1.7320508))), abs(g.x));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn read9(arr: array<vec4<f32>, 3>, idx_in: i32) -> f32 {
    let idx = clamp(idx_in, 0, NUM_BANDS - 1);
    let g = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn sample_eq9_smooth(u_band: f32) -> f32 {
    let f = clamp(u_band, 0.0, f32(NUM_BANDS - 1));
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, NUM_BANDS - 1);
    let t = smoothstep(0.0, 1.0, fract(f));
    return mix(read9(u_vfd.eq_9, i0), read9(u_vfd.eq_9, i1), t);
}

fn load_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn in_rect(px: f32, py: f32, r: vec4<f32>) -> bool {
    return px >= r.x && px < r.x + r.z && py >= r.y && py < r.y + r.w;
}

fn eval_sub_column(px: f32, py: f32, sr: vec4<f32>, gate: f32, punch: f32, lpf_i: i32) -> vec3<f32> {
    if (!in_rect(px, py, sr) || gate <= 1.0e-4) { return vec3<f32>(0.0); }
    let cyan = phosphor_hdr(vec3<f32>(0.160, 0.960, 0.780), 1.68);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.549, 0.102), 1.92);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.240, 0.100), 2.15);

    let bx = (px - sr.x) / max(sr.z, 1.0);
    let vy = clamp(1.0 - (py - sr.y) / max(sr.w, 1.0), 0.0, 1.0);

    let sub_lvl = clamp(safe_fin(u_vfd.sub_vals.x), 0.0, 0.98) * gate;
    let sub_pk = clamp(max(safe_fin(u_vfd.sub_vals.y), sub_lvl), sub_lvl, 0.99) * gate;

    var emit = vec3<f32>(0.0);
    // Subtle etched graticule ticks inside SUB column (strictly gated).
    let ref_d = abs(fract(vy * 4.0 + 0.5) - 0.5);
    if (ref_d < 0.018) {
        emit += cyan * select(0.06, 0.14, abs(vy - 0.5) < 0.03) * gate;
    }

    let seg_f = fract(vy * f32(NUM_SEGS));
    let seg_i = floor(vy * f32(NUM_SEGS));
    let seg_thr = (seg_i + 0.5) / f32(NUM_SEGS);

    if (bx > 0.12 && bx < 0.88 && seg_f > 0.16 && seg_f < 0.84) {
        let is_lit = seg_thr <= sub_lvl && sub_lvl > 0.015;
        let is_cap = sub_pk > 0.04 && abs(seg_thr - sub_pk) < (0.55 / f32(NUM_SEGS));
        let lpf_boost = select(0.60, 1.00, lpf_i > 0);
        if (is_cap) {
            emit = coral * (1.50 + 0.28 * punch);
        } else if (is_lit) {
            let tint = select(
                select(amber * 0.92, cyan * 0.92, seg_thr < 0.50),
                coral,
                seg_thr > 0.78
            );
            emit = tint * (0.95 + 0.28 * seg_thr + 0.22 * punch) * lpf_boost;
        }
    }
    return emit;
}

fn eval_bands_arena(
    px: f32,
    py: f32,
    br: vec4<f32>,
    gate: f32,
    punch: f32,
    pattern_i: i32,
    sel_band: i32,
    eq_on: bool,
) -> vec3<f32> {
    if (!in_rect(px, py, br) || gate <= 1.0e-4) { return vec3<f32>(0.0); }

    let cyan = phosphor_hdr(vec3<f32>(0.160, 0.960, 0.780), 1.65);
    let emerald = phosphor_hdr(vec3<f32>(0.220, 0.940, 0.580), 1.50);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.549, 0.102), 1.90);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.240, 0.100), 2.15);

    let u_g = clamp((px - br.x) / max(br.z, 1.0), 0.0, 0.9999);
    let v_g = clamp(1.0 - (py - br.y) / max(br.w, 1.0), 0.0, 1.0);
    let bi_f = floor(u_g * f32(NUM_BANDS));
    let bi = clamp(i32(bi_f), 0, NUM_BANDS - 1);
    let bx = fract(u_g * f32(NUM_BANDS));

    var emit = vec3<f32>(0.0);
    // Horizontal dB reference graticules (-12, -6, 0, +6, +12 dB) — strictly gated by gate.
    let ref_y = abs(fract(v_g * 4.0 + 0.5) - 0.5);
    if (ref_y < 0.015) {
        let is_zero = abs(v_g - 0.5) < 0.03;
        emit += select(cyan * 0.06, amber * 0.18, is_zero) * gate;
    }

    let lvl = clamp(read9(u_vfd.levels_9, bi), 0.0, 0.98) * gate;
    let pk = clamp(max(read9(u_vfd.peaks_9, bi), lvl), lvl, 0.99) * gate;
    let eq_val = read9(u_vfd.eq_9, bi);
    let eq_p = clamp(0.5 + eq_val * 0.43, 0.05, 0.95);
    let is_sel = bi == sel_band;

    // Selected-band amber focus column brackets at top & bottom of column.
    if (is_sel && (bx > 0.08 && bx < 0.92) && (v_g < 0.03 || v_g > 0.97)) {
        emit += amber * 0.95;
    }

    let seg_f = fract(v_g * f32(NUM_SEGS));
    let seg_i = floor(v_g * f32(NUM_SEGS));
    let seg_thr = (seg_i + 0.5) / f32(NUM_SEGS);
    let in_seg_xy = bx > 0.14 && bx < 0.86 && seg_f > 0.17 && seg_f < 0.83;

    if (in_seg_xy) {
        if (pattern_i == 0) {
            // Mode 0: BAR + PEAK HOLD
            let lit = seg_thr <= lvl && lvl > 0.015;
            let is_cap = pk > 0.04 && abs(seg_thr - pk) < (0.52 / f32(NUM_SEGS));
            let is_eq = eq_on && abs(seg_thr - eq_p) < (0.48 / f32(NUM_SEGS)) && bx > 0.22 && bx < 0.78;
            if (is_cap) {
                emit = coral * (1.52 + 0.30 * punch);
            } else if (lit) {
                emit = select(
                    mix(emerald, cyan, seg_thr) * (0.98 + 0.32 * seg_thr),
                    coral * 1.18,
                    seg_thr > 0.80
                );
            }
            if (is_eq) {
                emit = max(emit, amber * select(1.05, 1.55, is_sel));
            }
        } else if (pattern_i == 1) {
            // Mode 1: MIRROR HORIZON (symmetric bidirectional bars from 0 dB centerline)
            let half_d = abs(seg_thr - 0.5) * 2.0;
            let lit = half_d <= lvl && lvl > 0.02;
            let is_cap = pk > 0.05 && abs(half_d - pk) < (0.95 / f32(NUM_SEGS));
            let is_eq = eq_on && abs(seg_thr - eq_p) < (0.48 / f32(NUM_SEGS)) && bx > 0.26 && bx < 0.74;
            if (is_cap) {
                emit = coral * 1.50;
            } else if (lit) {
                emit = select(
                    cyan * (0.95 + 0.35 * (1.0 - half_d)),
                    coral * 1.15,
                    half_d > 0.76
                );
            }
            if (is_eq) {
                emit = max(emit, amber * select(0.95, 1.45, is_sel));
            }
        } else if (pattern_i == 2) {
            // Mode 2: FLOATING VALLEY (inverted top-down crest envelope + floating 3-seg bar)
            let inv_thr = 1.0 - seg_thr;
            let top_hang = inv_thr <= lvl * 0.42 && lvl > 0.02;
            let band_float = pk > 0.05 && abs(seg_thr - pk) < (1.65 / f32(NUM_SEGS)) && seg_thr <= pk;
            let is_cap = pk > 0.05 && abs(seg_thr - pk) < (0.52 / f32(NUM_SEGS));
            let is_eq = eq_on && abs(seg_thr - eq_p) < (0.48 / f32(NUM_SEGS)) && bx > 0.22 && bx < 0.78;
            if (is_cap) {
                emit = coral * 1.55;
            } else if (band_float) {
                emit = cyan * (1.05 + 0.25 * seg_thr);
            } else if (top_hang) {
                emit = emerald * 0.58;
            }
            if (is_eq) {
                emit = max(emit, amber * select(0.95, 1.50, is_sel));
            }
        } else {
            // Mode 3: EQ CURVE + RTA (translucent RTA bars behind crisp amber curve & nodes)
            let lit = seg_thr <= lvl && lvl > 0.015;
            let is_cap = pk > 0.04 && abs(seg_thr - pk) < (0.52 / f32(NUM_SEGS));
            if (is_cap) {
                emit = coral * 1.35;
            } else if (lit) {
                emit = select(cyan * 0.44, coral * 0.72, seg_thr > 0.82);
            }
        }
    }

    // Mode 3 (and subtle guide in Mode 0): discrete EQ nodes masking continuous curve via (1.0 - node_mask).
    if (eq_on && pattern_i == 3) {
        let cell_cx = br.x + (bi_f + 0.5) * (br.z / f32(NUM_BANDS));
        let node_y = br.y + (1.0 - eq_p) * br.w;
        let d_node = length(vec2<f32>(px - cell_cx, py - node_y));
        let node_r = clamp((br.z / f32(NUM_BANDS)) * 0.14, 3.0, 12.0);
        let node_mask = 1.0 - smoothstep(node_r * 0.72, node_r * 1.08, d_node);

        let u_band = u_g * f32(NUM_BANDS) - 0.5;
        let eq_c = clamp(0.5 + sample_eq9_smooth(u_band) * 0.43, 0.05, 0.95);
        let curve_d = abs(v_g - eq_c);
        let curve_w = max(0.010, 2.1 / max(br.w, 1.0));
        let curve_core = exp(-sq(curve_d / curve_w)) * (1.0 - node_mask);
        emit += amber * curve_core * 1.48;

        let node_col = select(amber * 1.42, coral * 1.72, is_sel);
        emit = mix(emit, node_col, node_mask);
    }

    return emit;
}

fn eval_side_bay(
    px: f32,
    py: f32,
    gate: f32,
    eq_routing: i32,
    lpf_i: i32,
    preset_i: i32,
    fader_norm: f32,
) -> vec3<f32> {
    if (gate <= 1.0e-4) { return vec3<f32>(0.0); }
    let cyan = phosphor_hdr(vec3<f32>(0.160, 0.960, 0.780), 1.42);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.549, 0.102), 1.56);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.240, 0.100), 1.65);

    var emit = vec3<f32>(0.0);
    // 3 stacked VFD stencil pills: [0]=EQ routing, [1]=LPF, [2]=Preset / Memory.
    for (var i = 0; i < 3; i = i + 1) {
        let sb = u_vfd.stencil_boxes[i];
        let bc = (sb.xy + sb.zw) * 0.5;
        let bh = (sb.zw - sb.xy) * 0.5;
        let d_box = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bh, 2.5);
        var lit = true;
        var tint = cyan;
        if (i == 0) {
            lit = eq_routing != 3;
            tint = select(coral, cyan, lit);
        } else if (i == 1) {
            lit = lpf_i > 0;
            tint = select(cyan * 0.55, coral, lit);
        } else {
            lit = preset_i != 6;
            tint = amber;
        }
        if (d_box >= -1.6 && d_box <= 1.6) {
            emit += tint * (1.0 - smoothstep(0.0, 1.15, abs(d_box))) * select(0.32, 0.95, lit) * gate;
        }
        if (d_box < 0.0 && lit) {
            emit += tint * 0.09 * gate;
        }
    }

    // Vertical F/R balance ladder inside fader_rect.
    let fr = u_vfd.fader_rect;
    if (in_rect(px, py, fr)) {
        let fx = (px - fr.x) / max(fr.z, 1.0);
        let fy = clamp(1.0 - (py - fr.y) / max(fr.w, 1.0), 0.0, 1.0);
        let rung_i = floor(fy * 9.0);
        let rung_f = fract(fy * 9.0);
        let rung_pos = (rung_i + 0.5) / 9.0;
        let is_cur = abs(rung_pos - fader_norm) < 0.068;
        let is_ctr = abs(rung_pos - 0.5) < 0.06;
        if (fx > 0.14 && fx < 0.86 && rung_f > 0.24 && rung_f < 0.78) {
            let rcol = select(
                select(cyan * 0.30, amber * 0.52, is_ctr),
                amber * 1.48,
                is_cur
            );
            emit += rcol * gate;
        }
    }
    return emit;
}

@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let ix = i32(gid.x);
    let iy = i32(gid.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let tw = u_vfd.canvas.x;
    let th = u_vfd.canvas.y;
    let top_h = u_vfd.canvas.z;
    let bot_h = u_vfd.canvas.w;

    let dim_g = clamp(safe_fin(u_vfd.optics.x), 0.25, 1.05);
    let gate = clamp(safe_fin(u_vfd.optics.y), 0.0, 1.0);
    let punch = clamp(max(safe_fin(u_vfd.optics.z), sonora_transient_punch()), 0.0, 1.0) * gate;
    let lpf_i = clamp(i32(round(u_vfd.optics.w)), 0, 3);
    let pattern_i = clamp(i32(round(u_vfd.panel_a.x)), 0, 3);
    let eq_routing = clamp(i32(round(u_vfd.panel_a.y)), 0, 3);
    let preset_i = clamp(i32(round(u_vfd.panel_a.z)), 0, 6);
    let sel_band = clamp(i32(round(u_vfd.panel_a.w)), 0, NUM_BANDS - 1);
    let eq_on = u_vfd.panel_b.x > 0.5;
    let fader_norm = clamp(safe_fin(u_vfd.panel_b.z), 0.0, 1.0);

    // Plane 1: Dark unlit smoked mineral-glass VFD cavity (strictly unlit on pure digital silence).
    var emit = srgb_to_hdr(vec3<f32>(0.008, 0.013, 0.016));

    // Only emit filaments, dividers, spectrum bars, pills, ladder, and text when gate > 1e-4.
    var phos = vec3<f32>(0.0);
    var ink_emit = vec3<f32>(0.0);
    if (gate > 1.0e-4) {
        // Plane 2: subtle 680 nm horizontal cathode heater hairlines scaled by gate.
        var fil_m = 0.0;
        for (var fi = 0; fi < 3; fi = fi + 1) {
            fil_m = max(fil_m, exp(-sq((py - th * (0.24 + f32(fi) * 0.26)) / 0.85)));
        }
        emit += srgb_to_hdr(vec3<f32>(0.13, 0.032, 0.010)) * fil_m * 0.14 * gate;

        // Hairline architectural rules.
        let rule_c = srgb_to_hdr(vec3<f32>(0.080, 0.220, 0.210));
        let h_top = 1.0 - smoothstep(0.0, 0.9, abs(py - top_h));
        let h_bot = 1.0 - smoothstep(0.0, 0.9, abs(py - (th - bot_h)));
        let d_sub = (u_vfd.sub_rect.x + u_vfd.sub_rect.z + u_vfd.bands_rect.x) * 0.5;
        let d_side = (u_vfd.bands_rect.x + u_vfd.bands_rect.z + u_vfd.side_rect.x) * 0.5;
        let v_band = step(top_h, py) * step(py, th - bot_h);
        let v_div = max(
            1.0 - smoothstep(0.0, 0.9, abs(px - d_sub)),
            1.0 - smoothstep(0.0, 0.9, abs(px - d_side))
        ) * v_band;
        emit += rule_c * max(max(h_top, h_bot), v_div) * 0.45 * gate;

        phos = eval_sub_column(px, py, u_vfd.sub_rect, gate, punch, lpf_i)
            + eval_bands_arena(px, py, u_vfd.bands_rect, gate, punch, pattern_i, sel_band, eq_on)
            + eval_side_bay(px, py, gate, eq_routing, lpf_i, preset_i, fader_norm);

        let ink = load_ink(ix, iy);
        if (ink > 0.01) {
            let cyan_ink = phosphor_hdr(vec3<f32>(0.160, 0.960, 0.780), 1.18);
            let amber_ink = phosphor_hdr(vec3<f32>(1.000, 0.549, 0.102), 1.32);
            let coral_ink = phosphor_hdr(vec3<f32>(1.000, 0.240, 0.100), 1.36);
            let b1 = u_vfd.stencil_boxes[1];
            let b2 = u_vfd.stencil_boxes[2];
            let in_lpf = px >= b1.x && px <= b1.z && py >= b1.y && py <= b1.w;
            let in_pre = px >= b2.x && px <= b2.z && py >= b2.y && py <= b2.w;
            let in_sub_lbl = py >= th - bot_h && px < u_vfd.bands_rect.x;
            let in_hdr_r = py < top_h && px > tw * 0.56;
            var itint = cyan_ink;
            if (in_lpf && lpf_i > 0) { itint = coral_ink; }
            else if (in_pre || in_sub_lbl || in_hdr_r) { itint = amber_ink; }
            ink_emit = itint * ink * gate;
        }
    }

    // Plane 3: Hex anode micro-mesh + ZnO phosphor grain + subtle smoked glass vignette.
    let mesh = mix(0.86, 1.00, smoothstep(0.03, 0.14, hex_mesh_edge_dist(vec2<f32>(px, py) * 0.28)));
    emit += (phos + ink_emit) * mesh * zno_grain(px, py) * dim_g;

    let vx = (px / max(tw, 1.0)) * 2.0 - 1.0;
    let vy = (py / max(th, 1.0)) * 2.0 - 1.0;
    emit *= (1.0 - 0.14 * clamp(vx * vx * 0.65 + vy * vy * 0.85, 0.0, 1.0));
    textureStore(t_out, vec2<i32>(ix, iy), vec4<f32>(max(emit, vec3<f32>(0.0)), 1.0));
}
