// Bespoke 3-Plane 9-Band + SUB Live RTA Matrix VFD Compute Shader: Sony XE-90MkII
// Compiled with GROUP0_WGSL_HEADER prepended (uses sonora_transient_punch).
// Strict silence gate: zero lit filaments, rules, graticules, bars, caps, spline, dots, pills, or text when gate <= 1e-4.
// Note: Zero WGSL reserved identifiers (no active/meta/target/filter/mod).

struct VfdCarSonyXe90Mk2Uniform {
    canvas: vec4<f32>,             // [tw, th, top_rule_y, bot_rule_y]
    l_ladder_rect: vec4<f32>,      // [x, y, w, h]
    sub_rect: vec4<f32>,           // [x, y, w, h]
    bands_rect: vec4<f32>,         // [x, y, w, h]
    badge_rect: vec4<f32>,         // [x, y, w, h]
    r_ladder_rect: vec4<f32>,      // [x, y, w, h]
    optics: vec4<f32>,             // [amber_dimmer, silent_gate, punch, sub_xover]
    panel_a: vec4<f32>,            // [eq_enabled_01, peak_hold_01, contour_code, sub_level]
    meters: vec4<f32>,             // [sub_lvl, sub_pk, l_meter, r_meter]
    ladder_peaks: vec4<f32>,       // [l_peak, r_peak, dock_clear_y, input_gain_norm]
    stencil_boxes: array<vec4<f32>, 3>,
    levels_9: array<vec4<f32>, 3>,
    peaks_9: array<vec4<f32>, 3>,
    eq_9: array<vec4<f32>, 3>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdCarSonyXe90Mk2Uniform;
@group(1) @binding(2) var t_ink: texture_2d<f32>;

const NUM_BANDS: i32 = 9;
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
    return 0.94 + 0.12 * hash21(floor(vec2<f32>(px, py)) * 0.73 + vec2<f32>(17.3, 43.1));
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

fn eval_ladder(px: f32, py: f32, rect: vec4<f32>, lvl_in: f32, pk_in: f32, gate: f32, punch: f32, hold_on: bool) -> vec3<f32> {
    if (!in_rect(px, py, rect) || gate <= 1.0e-4) { return vec3<f32>(0.0); }
    let cyan = phosphor_hdr(vec3<f32>(0.141, 0.941, 0.741), 1.60);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.561, 0.102), 1.88);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.231, 0.102), 2.12);

    let bx = (px - rect.x) / max(rect.z, 1.0);
    let vy = clamp(1.0 - (py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let seg_f = fract(vy * 12.0);
    let seg_thr = (floor(vy * 12.0) + 0.5) / 12.0;

    if (bx <= 0.16 || bx >= 0.84 || seg_f <= 0.17 || seg_f >= 0.83) { return vec3<f32>(0.0); }
    let lvl = clamp(lvl_in, 0.0, 0.98) * gate;
    let pk = clamp(max(pk_in, lvl), lvl, 0.99) * gate;
    let is_lit = seg_thr <= lvl && lvl > 0.015;
    let is_cap = hold_on && pk > 0.04 && abs(seg_thr - pk) < (0.55 / 12.0);
    if (is_cap) { return coral * (1.50 + 0.26 * punch); }
    if (is_lit) {
        if (seg_thr > 0.80) { return coral * 1.18; }
        if (seg_thr > 0.60) { return amber * (1.02 + 0.25 * punch); }
        return cyan * (0.95 + 0.22 * seg_thr);
    }
    return vec3<f32>(0.0);
}

fn eval_sub_column(px: f32, py: f32, sr: vec4<f32>, gate: f32, punch: f32, xover_i: i32, hold_on: bool) -> vec3<f32> {
    if (!in_rect(px, py, sr) || gate <= 1.0e-4) { return vec3<f32>(0.0); }
    let cyan = phosphor_hdr(vec3<f32>(0.141, 0.941, 0.741), 1.62);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.561, 0.102), 1.92);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.231, 0.102), 2.15);

    let bx = (px - sr.x) / max(sr.z, 1.0);
    let vy = clamp(1.0 - (py - sr.y) / max(sr.w, 1.0), 0.0, 1.0);

    var emit = vec3<f32>(0.0);
    let ref_d = abs(fract(vy * 4.0 + 0.5) - 0.5);
    if (ref_d < 0.022 && xover_i > 0) {
        emit += cyan * select(0.06, 0.14, abs(vy - 0.5) < 0.04) * gate;
    }

    let sub_lvl = clamp(safe_fin(u_vfd.meters.x), 0.0, 0.98) * gate * select(0.0, 1.0, xover_i > 0);
    let sub_pk = clamp(max(safe_fin(u_vfd.meters.y), sub_lvl), sub_lvl, 0.99) * gate * select(0.0, 1.0, xover_i > 0);
    let seg_f = fract(vy * f32(NUM_SEGS));
    let seg_thr = (floor(vy * f32(NUM_SEGS)) + 0.5) / f32(NUM_SEGS);

    if (bx > 0.12 && bx < 0.88 && seg_f > 0.16 && seg_f < 0.84) {
        let is_lit = seg_thr <= sub_lvl && sub_lvl > 0.015;
        let is_cap = hold_on && sub_pk > 0.04 && abs(seg_thr - sub_pk) < (0.55 / f32(NUM_SEGS));
        if (is_cap) {
            emit = coral * (1.52 + 0.28 * punch);
        } else if (is_lit) {
            var tint = cyan * (0.94 + 0.22 * seg_thr);
            if (seg_thr > 0.80) { tint = coral * 1.18; }
            else if (seg_thr > 0.56) { tint = amber * (1.02 + 0.26 * punch); }
            emit = tint;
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
    eq_on: bool,
    hold_on: bool,
) -> vec3<f32> {
    if (!in_rect(px, py, br) || gate <= 1.0e-4) { return vec3<f32>(0.0); }

    let cyan = phosphor_hdr(vec3<f32>(0.141, 0.941, 0.741), 1.66);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.561, 0.102), 1.94);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.231, 0.102), 2.16);

    let u_g = clamp((px - br.x) / max(br.z, 1.0), 0.0, 0.9999);
    let v_g = clamp(1.0 - (py - br.y) / max(br.w, 1.0), 0.0, 1.0);
    let bi_f = floor(u_g * f32(NUM_BANDS));
    let bi = clamp(i32(bi_f), 0, NUM_BANDS - 1);
    let bx = fract(u_g * f32(NUM_BANDS));

    var emit = vec3<f32>(0.0);
    // Horizontal dB reference graticules (-12, -6, 0, +6, +12 dB) strictly gated by gate.
    let ref_y = abs(fract(v_g * 4.0 + 0.5) - 0.5);
    if (ref_y < 0.018) {
        let is_zero = abs(v_g - 0.5) < 0.035;
        emit += select(cyan * 0.055, amber * 0.16, is_zero) * gate;
    }

    let lvl = clamp(read9(u_vfd.levels_9, bi), 0.0, 0.98) * gate;
    let pk = clamp(max(read9(u_vfd.peaks_9, bi), lvl), lvl, 0.99) * gate;
    let eq_val = read9(u_vfd.eq_9, bi);
    let eq_p = clamp(0.5 + eq_val * 0.43, 0.05, 0.95);

    let seg_f = fract(v_g * f32(NUM_SEGS));
    let seg_thr = (floor(v_g * f32(NUM_SEGS)) + 0.5) / f32(NUM_SEGS);
    if (bx > 0.13 && bx < 0.87 && seg_f > 0.17 && seg_f < 0.83) {
        let lit = seg_thr <= lvl && lvl > 0.015;
        let is_cap = hold_on && pk > 0.04 && abs(seg_thr - pk) < (0.55 / f32(NUM_SEGS));
        if (is_cap) {
            emit = coral * (1.52 + 0.28 * punch);
        } else if (lit) {
            if (seg_thr > 0.82) {
                emit = coral * 1.15;
            } else if (seg_thr > 0.62) {
                emit = amber * (1.00 + 0.22 * punch);
            } else {
                emit = cyan * (0.94 + 0.24 * seg_thr);
            }
        }
    }

    // Amber 9-band fader contour spline + dots (mask curve with (1.0 - node_mask) so no double-brighten).
    if (eq_on) {
        let cell_cx = br.x + (bi_f + 0.5) * (br.z / f32(NUM_BANDS));
        let node_y = br.y + (1.0 - eq_p) * br.w;
        let d_node = length(vec2<f32>(px - cell_cx, py - node_y));
        let node_r = clamp(min(br.z / f32(NUM_BANDS) * 0.11, br.w * 0.072), 2.0, 11.0);
        let node_mask = 1.0 - smoothstep(node_r * 0.70, node_r * 1.08, d_node);

        let u_band = u_g * f32(NUM_BANDS) - 0.5;
        let eq_c = clamp(0.5 + sample_eq9_smooth(u_band) * 0.43, 0.05, 0.95);
        let curve_d = abs(v_g - eq_c);
        let curve_w = max(0.014, 1.8 / max(br.w, 1.0));
        let curve_core = exp(-sq(curve_d / curve_w)) * (1.0 - node_mask);
        emit += amber * curve_core * 1.38;
        emit = mix(emit, amber * 1.72, node_mask);
    }

    return emit;
}

fn eval_status_pills(px: f32, py: f32, gate: f32, eq_on: bool, xover_i: i32, contour_i: i32) -> vec3<f32> {
    if (gate <= 1.0e-4) { return vec3<f32>(0.0); }
    let cyan = phosphor_hdr(vec3<f32>(0.141, 0.941, 0.741), 1.42);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.561, 0.102), 1.58);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.231, 0.102), 1.66);

    var emit = vec3<f32>(0.0);
    for (var i = 0; i < 3; i = i + 1) {
        let sb = u_vfd.stencil_boxes[i];
        let bc = (sb.xy + sb.zw) * 0.5;
        let bh = (sb.zw - sb.xy) * 0.5;
        let d_box = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bh, min(2.2, bh.y * 0.4));
        var lit = true;
        var tint = cyan;
        if (i == 0) {
            lit = eq_on;
            tint = select(coral, cyan, eq_on);
        } else if (i == 1) {
            lit = xover_i > 0;
            tint = select(cyan * 0.52, amber, lit);
        } else {
            lit = contour_i != 0;
            tint = amber;
        }
        if (d_box >= -1.5 && d_box <= 1.5) {
            emit += tint * (1.0 - smoothstep(0.0, 1.1, abs(d_box))) * select(0.32, 0.95, lit) * gate;
        }
        if (d_box < 0.0 && lit) {
            emit += tint * 0.09 * gate;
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
    let top_rule_y = u_vfd.canvas.z;
    let bot_rule_y = u_vfd.canvas.w;

    let dim_g = clamp(safe_fin(u_vfd.optics.x), 0.25, 1.05);
    let gate = clamp(safe_fin(u_vfd.optics.y), 0.0, 1.0);
    let punch = clamp(max(safe_fin(u_vfd.optics.z), sonora_transient_punch()), 0.0, 1.0) * gate;
    let xover_i = clamp(i32(round(u_vfd.optics.w)), 0, 2);
    let eq_on = u_vfd.panel_a.x > 0.5;
    let hold_on = u_vfd.panel_a.y > 0.5;
    let contour_i = clamp(i32(round(u_vfd.panel_a.z)), 0, 5);
    let dock_clear_y = u_vfd.ladder_peaks.z;

    // Plane 1: dark unlit smoked-acrylic VFD glass cavity (strictly unlit on pure digital silence).
    var emit = srgb_to_hdr(vec3<f32>(0.007, 0.012, 0.015));

    // Strictly gate ALL heaters, dividers, bars, peak caps, spline, dots, pills, and VFD text to 0.0 on silence.
    var phos = vec3<f32>(0.0);
    var ink_emit = vec3<f32>(0.0);
    if (gate > 1.0e-4) {
        // Plane 2: subtle 680 nm horizontal cathode heater hairlines scaled by gate.
        let body_span = max(bot_rule_y - top_rule_y, 1.0);
        var fil_m = 0.0;
        for (var fi = 0; fi < 2; fi = fi + 1) {
            let fy = top_rule_y + body_span * (0.30 + f32(fi) * 0.40);
            fil_m = max(fil_m, exp(-sq((py - fy) / 0.85)));
        }
        emit += srgb_to_hdr(vec3<f32>(0.13, 0.032, 0.010)) * fil_m * 0.14 * gate;

        // Hairline architectural divider rules strictly gated.
        let rule_c = srgb_to_hdr(vec3<f32>(0.080, 0.220, 0.205));
        let h_top = 1.0 - smoothstep(0.0, 0.9, abs(py - top_rule_y));
        let h_bot = 1.0 - smoothstep(0.0, 0.9, abs(py - bot_rule_y));
        let d_sub = (u_vfd.sub_rect.x + u_vfd.sub_rect.z + u_vfd.bands_rect.x) * 0.5;
        let d_bdg = (u_vfd.bands_rect.x + u_vfd.bands_rect.z + u_vfd.badge_rect.x) * 0.5;
        let v_band = step(top_rule_y, py) * step(py, bot_rule_y);
        let v_div = max(
            1.0 - smoothstep(0.0, 0.9, abs(px - d_sub)),
            1.0 - smoothstep(0.0, 0.9, abs(px - d_bdg))
        ) * v_band;
        emit += rule_c * max(max(h_top, h_bot), v_div) * 0.44 * gate;

        phos = eval_ladder(px, py, u_vfd.l_ladder_rect, u_vfd.meters.z, u_vfd.ladder_peaks.x, gate, punch, hold_on)
            + eval_ladder(px, py, u_vfd.r_ladder_rect, u_vfd.meters.w, u_vfd.ladder_peaks.y, gate, punch, hold_on)
            + eval_sub_column(px, py, u_vfd.sub_rect, gate, punch, xover_i, hold_on)
            + eval_bands_arena(px, py, u_vfd.bands_rect, gate, punch, eq_on, hold_on)
            + eval_status_pills(px, py, gate, eq_on, xover_i, contour_i);

        let ink = load_ink(ix, iy);
        if (ink > 0.01 && py >= dock_clear_y) {
            let cyan_ink = phosphor_hdr(vec3<f32>(0.141, 0.941, 0.741), 1.18);
            let amber_ink = phosphor_hdr(vec3<f32>(1.000, 0.561, 0.102), 1.32);
            let coral_ink = phosphor_hdr(vec3<f32>(1.000, 0.231, 0.102), 1.36);
            let b0 = u_vfd.stencil_boxes[0];
            let b1 = u_vfd.stencil_boxes[1];
            let b2 = u_vfd.stencil_boxes[2];
            let in_eq = px >= b0.x && px <= b0.z && py >= b0.y && py <= b0.w;
            let in_sub = px >= b1.x && px <= b1.z && py >= b1.y && py <= b1.w;
            let in_cnt = px >= b2.x && px <= b2.z && py >= b2.y && py <= b2.w;
            let in_sub_lbl = py >= bot_rule_y && px >= u_vfd.sub_rect.x && px <= u_vfd.sub_rect.x + u_vfd.sub_rect.z;
            let in_hdr_r = py < top_rule_y && px > tw * 0.52;
            var itint = cyan_ink;
            if (in_eq && !eq_on) { itint = coral_ink; }
            else if ((in_sub && xover_i > 0) || in_cnt || in_sub_lbl || in_hdr_r) { itint = amber_ink; }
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
