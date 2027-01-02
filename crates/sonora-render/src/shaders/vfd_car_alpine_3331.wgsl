// Bespoke 3-Plane 11-Band + SUB Alpine Emerald & Amber-Red Matrix VFD Compute Shader
// 1991 Alpine 3331 1-DIN Computer Graphic Equalizer
// Compiled with GROUP0_WGSL_HEADER prepended (uses sonora_transient_punch).
// Strict silence gate: zero lit filaments, rules, graticules, bars, peak caps, EQ spline,
// OVER indicator, stencil pills, or t_ink text when gate <= 1e-4.
// Note: Zero WGSL reserved identifiers (no active/meta/target/filter/mod).

struct VfdCarAlpine3331Uniform {
    canvas: vec4<f32>,             // [tw, th, top_rule_y, bot_rule_y]
    sub_rect: vec4<f32>,           // [x, y, w, h]
    bands_rect: vec4<f32>,         // [x, y, w, h]
    side_rect: vec4<f32>,          // [x, y, w, h]
    optics: vec4<f32>,             // [emerald_dimmer, silent_gate, punch, sub_phase_lpf]
    panel_a: vec4<f32>,            // [disp_mode, eq_defeat_01, preset_idx, selected_band]
    panel_b: vec4<f32>,            // [pwr_off_01, sub_level, over_clip_01, dock_clear_y]
    sub_vals: vec4<f32>,           // [sub_lvl, sub_pk, sub_pk2, input_fader_norm]
    stencil_boxes: array<vec4<f32>, 4>, // [0]=OVER, [1]=EQ/DEFEAT, [2]=SUB PHASE/LPF, [3]=PRESET/MEM
    levels_11: array<vec4<f32>, 3>,
    peaks_11: array<vec4<f32>, 3>,
    peaks2_11: array<vec4<f32>, 3>,
    eq_11: array<vec4<f32>, 3>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdCarAlpine3331Uniform;
@group(1) @binding(2) var t_ink: texture_2d<f32>;

const NUM_BANDS: i32 = 11;
const NUM_SEGS: i32 = 14;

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
    return 0.94 + 0.12 * hash21(floor(vec2<f32>(px, py)) * 0.73 + vec2<f32>(19.7, 37.3));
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

fn read11(arr: array<vec4<f32>, 3>, idx_in: i32) -> f32 {
    let idx = clamp(idx_in, 0, NUM_BANDS - 1);
    let g = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn sample_eq11_smooth(u_band: f32) -> f32 {
    let f = clamp(u_band, 0.0, f32(NUM_BANDS - 1));
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, NUM_BANDS - 1);
    let t = smoothstep(0.0, 1.0, fract(f));
    return mix(read11(u_vfd.eq_11, i0), read11(u_vfd.eq_11, i1), t);
}

fn load_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn in_rect(px: f32, py: f32, r: vec4<f32>) -> bool {
    return px >= r.x && px < r.x + r.z && py >= r.y && py < r.y + r.w;
}

fn eval_sub_column(
    px: f32,
    py: f32,
    sr: vec4<f32>,
    gate: f32,
    punch: f32,
    sub_mode: i32,
    disp_mode: i32,
) -> vec3<f32> {
    if (!in_rect(px, py, sr) || gate <= 1.0e-4) { return vec3<f32>(0.0); }
    let emerald = phosphor_hdr(vec3<f32>(0.118, 0.910, 0.471), 1.72); // #1EE878
    let amber_red = phosphor_hdr(vec3<f32>(1.000, 0.290, 0.110), 2.15); // #FF4A1C
    let lime_gold = phosphor_hdr(vec3<f32>(0.851, 1.000, 0.451), 1.85); // #D9FF73

    let bx = (px - sr.x) / max(sr.z, 1.0);
    let vy = clamp(1.0 - (py - sr.y) / max(sr.w, 1.0), 0.0, 1.0);
    let sub_on = sub_mode > 0;
    let is_rev = sub_mode == 2;

    var emit = vec3<f32>(0.0);
    if (sub_on) {
        let ref_d = abs(fract(vy * 4.0 + 0.5) - 0.5);
        if (ref_d < 0.022) {
            let phase_c = select(emerald, amber_red, is_rev);
            emit += phase_c * select(0.06, 0.15, abs(vy - 0.5) < 0.04) * gate;
        }
    }

    let lvl = clamp(safe_fin(u_vfd.sub_vals.x), 0.0, 0.98) * gate * select(0.0, 1.0, sub_on);
    let pk1 = clamp(max(safe_fin(u_vfd.sub_vals.y), lvl), lvl, 0.99) * gate * select(0.0, 1.0, sub_on);
    let pk2 = clamp(max(safe_fin(u_vfd.sub_vals.z), pk1), pk1, 0.99) * gate * select(0.0, 1.0, sub_on);

    let seg_f = fract(vy * f32(NUM_SEGS));
    let seg_thr = (floor(vy * f32(NUM_SEGS)) + 0.5) / f32(NUM_SEGS);

    if (bx > 0.12 && bx < 0.88 && seg_f > 0.17 && seg_f < 0.83) {
        let is_lit = seg_thr <= lvl && lvl > 0.015;
        let is_pk1 = pk1 > 0.035 && abs(seg_thr - pk1) < (0.52 / f32(NUM_SEGS));
        let is_pk2 = (disp_mode == 2) && pk2 > 0.045 && abs(seg_thr - pk2) < (0.52 / f32(NUM_SEGS));
        if (is_pk2) {
            emit = lime_gold * (1.42 + 0.24 * punch);
        } else if (is_pk1) {
            emit = amber_red * (1.56 + 0.28 * punch);
        } else if (is_lit) {
            if (seg_thr > 0.74) {
                emit = amber_red * (1.22 + 0.22 * punch);
            } else if (is_rev) {
                emit = mix(emerald, amber_red, 0.34) * (1.02 + 0.24 * seg_thr);
            } else {
                emit = emerald * (0.96 + 0.26 * seg_thr);
            }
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
    disp_mode: i32,
    eq_defeat: bool,
    sel_band: i32,
) -> vec3<f32> {
    if (!in_rect(px, py, br) || gate <= 1.0e-4) { return vec3<f32>(0.0); }

    let emerald = phosphor_hdr(vec3<f32>(0.118, 0.910, 0.471), 1.74); // #1EE878
    let amber_red = phosphor_hdr(vec3<f32>(1.000, 0.290, 0.110), 2.18); // #FF4A1C
    let lime_gold = phosphor_hdr(vec3<f32>(0.851, 1.000, 0.451), 1.92); // #D9FF73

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
        emit += select(emerald * 0.055, lime_gold * 0.16, is_zero) * gate;
    }

    // Subtle column highlight behind selected band when editing EQ curve.
    if (disp_mode == 1 && !eq_defeat && bi == sel_band && bx > 0.08 && bx < 0.92) {
        emit += emerald * 0.045 * gate;
    }

    let lvl = clamp(read11(u_vfd.levels_11, bi), 0.0, 0.98) * gate;
    let pk1 = clamp(max(read11(u_vfd.peaks_11, bi), lvl), lvl, 0.99) * gate;
    let pk2 = clamp(max(read11(u_vfd.peaks2_11, bi), pk1), pk1, 0.99) * gate;
    let eq_val = read11(u_vfd.eq_11, bi);
    let eq_p = clamp(0.5 + eq_val * 0.43, 0.06, 0.94);

    let seg_f = fract(v_g * f32(NUM_SEGS));
    let seg_thr = (floor(v_g * f32(NUM_SEGS)) + 0.5) / f32(NUM_SEGS);
    let bar_gain = select(1.0, 0.72, disp_mode == 1 && !eq_defeat);

    if (bx > 0.13 && bx < 0.87 && seg_f > 0.17 && seg_f < 0.83) {
        let lit = seg_thr <= lvl && lvl > 0.015;
        let is_pk1 = pk1 > 0.035 && abs(seg_thr - pk1) < (0.52 / f32(NUM_SEGS));
        let is_pk2 = (disp_mode == 2) && pk2 > 0.045 && abs(seg_thr - pk2) < (0.52 / f32(NUM_SEGS));
        let in_trail = (disp_mode == 2) && seg_thr > lvl && seg_thr < pk2 && pk2 > 0.06;

        if (is_pk2) {
            emit = lime_gold * (1.46 + 0.24 * punch);
        } else if (is_pk1) {
            emit = amber_red * (1.60 + 0.28 * punch) * bar_gain;
        } else if (lit) {
            if (seg_thr > 0.74) {
                emit = amber_red * (1.20 + 0.24 * punch) * bar_gain;
            } else {
                emit = emerald * (0.94 + 0.28 * seg_thr) * bar_gain;
            }
        } else if (in_trail) {
            emit = max(emit, emerald * 0.22);
        }
    }

    // Lime-Gold (#D9FF73) 11-band EQ curve pips & spline (mask curve with (1.0 - node_mask) to avoid double-brightening).
    if (!eq_defeat) {
        let cell_cx = br.x + (bi_f + 0.5) * (br.z / f32(NUM_BANDS));
        let node_y = br.y + (1.0 - eq_p) * br.w;
        let d_node = length(vec2<f32>(px - cell_cx, py - node_y));
        let node_r = clamp(
            min(br.z / f32(NUM_BANDS) * select(0.11, 0.14, disp_mode == 1), br.w * 0.072),
            1.8,
            10.5,
        );
        let node_mask = 1.0 - smoothstep(node_r * 0.68, node_r * 1.06, d_node);

        let u_band = u_g * f32(NUM_BANDS) - 0.5;
        let eq_c = clamp(0.5 + sample_eq11_smooth(u_band) * 0.43, 0.06, 0.94);
        let curve_d = abs(v_g - eq_c);
        let curve_w = max(select(0.011, 0.016, disp_mode == 1), 1.7 / max(br.w, 1.0));
        let curve_core = exp(-sq(curve_d / curve_w)) * (1.0 - node_mask);
        let curve_gain = select(0.75, 1.52, disp_mode == 1);
        let pip_gain = select(1.28, 1.82, disp_mode == 1);
        let is_sel = bi == sel_band;
        emit += lime_gold * curve_core * curve_gain;
        emit = mix(emit, select(lime_gold * pip_gain, amber_red * 1.75, is_sel && disp_mode == 1), node_mask);
    }

    return emit;
}

fn eval_status_pills(
    px: f32,
    py: f32,
    gate: f32,
    over_clip: f32,
    eq_defeat: bool,
    sub_mode: i32,
) -> vec3<f32> {
    if (gate <= 1.0e-4) { return vec3<f32>(0.0); }
    let emerald = phosphor_hdr(vec3<f32>(0.118, 0.910, 0.471), 1.48);
    let amber_red = phosphor_hdr(vec3<f32>(1.000, 0.290, 0.110), 1.78);
    let lime_gold = phosphor_hdr(vec3<f32>(0.851, 1.000, 0.451), 1.56);

    var emit = vec3<f32>(0.0);
    for (var i = 0; i < 4; i = i + 1) {
        let sb = u_vfd.stencil_boxes[i];
        let bc = (sb.xy + sb.zw) * 0.5;
        let bh = (sb.zw - sb.xy) * 0.5;
        let d_box = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bh, min(2.2, bh.y * 0.4));
        var lit_v = 1.0;
        var tint = emerald;
        if (i == 0) {
            // OVER clip indicator
            lit_v = mix(0.24, 1.25, over_clip);
            tint = amber_red;
        } else if (i == 1) {
            // EQ ON / DEFEAT
            lit_v = select(1.0, 0.92, eq_defeat);
            tint = select(emerald, amber_red, eq_defeat);
        } else if (i == 2) {
            // SUB 80/120Hz 0/180 deg
            lit_v = select(0.26, 1.0, sub_mode > 0);
            tint = select(emerald, amber_red, sub_mode == 2);
        } else {
            // PRESET 1..6 / MEM ARM
            lit_v = 1.0;
            tint = lime_gold;
        }
        if (d_box >= -1.5 && d_box <= 1.5) {
            emit += tint * (1.0 - smoothstep(0.0, 1.1, abs(d_box))) * lit_v * gate;
        }
        if (d_box < 0.0) {
            emit += tint * (0.08 * lit_v) * gate;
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
    let sub_mode = clamp(i32(round(u_vfd.optics.w)), 0, 3);
    let disp_mode = clamp(i32(round(u_vfd.panel_a.x)), 0, 2);
    let eq_defeat = u_vfd.panel_a.y > 0.5;
    let sel_band = clamp(i32(round(u_vfd.panel_a.w)), 0, NUM_BANDS - 1);
    let over_clip = clamp(safe_fin(u_vfd.panel_b.z), 0.0, 1.0);
    let dock_clear_y = u_vfd.panel_b.w;

    // Plane 1: dark unlit smoked-acrylic VFD cavity (strictly dark on digital silence).
    var emit = srgb_to_hdr(vec3<f32>(0.005, 0.011, 0.008));

    // Strictly gate ALL filaments, rules, bars, peak caps, EQ curve, pills, and t_ink text to 0.0 on silence.
    var phos = vec3<f32>(0.0);
    var ink_emit = vec3<f32>(0.0);
    if (gate > 1.0e-4) {
        // Plane 2: subtle 680 nm horizontal cathode heater hairlines strictly gated.
        let body_span = max(bot_rule_y - top_rule_y, 1.0);
        var fil_m = 0.0;
        for (var fi = 0; fi < 2; fi = fi + 1) {
            let fy = top_rule_y + body_span * (0.28 + f32(fi) * 0.44);
            fil_m = max(fil_m, exp(-sq((py - fy) / 0.85)));
        }
        emit += srgb_to_hdr(vec3<f32>(0.13, 0.032, 0.010)) * fil_m * 0.14 * gate;

        // Hairline architectural divider rules strictly gated.
        let rule_c = srgb_to_hdr(vec3<f32>(0.055, 0.240, 0.145));
        let h_top = 1.0 - smoothstep(0.0, 0.9, abs(py - top_rule_y));
        let h_bot = 1.0 - smoothstep(0.0, 0.9, abs(py - bot_rule_y));
        let d_sub = (u_vfd.sub_rect.x + u_vfd.sub_rect.z + u_vfd.bands_rect.x) * 0.5;
        let d_side = (u_vfd.bands_rect.x + u_vfd.bands_rect.z + u_vfd.side_rect.x) * 0.5;
        let v_band = step(top_rule_y, py) * step(py, bot_rule_y);
        let v_div = max(
            1.0 - smoothstep(0.0, 0.9, abs(px - d_sub)),
            1.0 - smoothstep(0.0, 0.9, abs(px - d_side)),
        ) * v_band;
        emit += rule_c * max(max(h_top, h_bot), v_div) * 0.46 * gate;

        phos = eval_sub_column(px, py, u_vfd.sub_rect, gate, punch, sub_mode, disp_mode)
            + eval_bands_arena(px, py, u_vfd.bands_rect, gate, punch, disp_mode, eq_defeat, sel_band)
            + eval_status_pills(px, py, gate, over_clip, eq_defeat, sub_mode);

        let ink = load_ink(ix, iy);
        if (ink > 0.01 && py >= dock_clear_y) {
            let emerald_ink = phosphor_hdr(vec3<f32>(0.118, 0.910, 0.471), 1.24);
            let amber_ink = phosphor_hdr(vec3<f32>(1.000, 0.290, 0.110), 1.48);
            let lime_ink = phosphor_hdr(vec3<f32>(0.851, 1.000, 0.451), 1.32);

            let b0 = u_vfd.stencil_boxes[0];
            let b1 = u_vfd.stencil_boxes[1];
            let b2 = u_vfd.stencil_boxes[2];
            let b3 = u_vfd.stencil_boxes[3];
            let in_ov = px >= b0.x && px <= b0.z && py >= b0.y && py <= b0.w;
            let in_eq = px >= b1.x && px <= b1.z && py >= b1.y && py <= b1.w;
            let in_sub = px >= b2.x && px <= b2.z && py >= b2.y && py <= b2.w;
            let in_pre = px >= b3.x && px <= b3.z && py >= b3.y && py <= b3.w;
            let in_hdr_r = py < top_rule_y && px > tw * 0.54;

            var itint = emerald_ink;
            if (in_ov) {
                itint = amber_ink * mix(0.32, 1.25, over_clip);
            } else if (in_eq && eq_defeat) {
                itint = amber_ink;
            } else if (in_sub && sub_mode == 2) {
                itint = amber_ink;
            } else if (in_sub && sub_mode == 0) {
                itint = emerald_ink * 0.36;
            } else if (in_pre || in_hdr_r) {
                itint = lime_ink;
            }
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
