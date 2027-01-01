// Bespoke 3-Plane 3-Zone VFD Compute Shader: 1987 Sony STR-AV850 Architectural-Grid Receiver
// Compiled with GROUP0_WGSL_HEADER prepended (uses sonora_transient_punch).
//   Zone 1 (Left):   7-Band [63, 160, 400, 1k, 2.5k, 6.3k, 16k] Hz Ice-Cyan/Vermilion RTA + DBFB contour
//   Zone 2 (Center): 8-char 14-seg Quartz Synthesizer / Stream readout + red-bordered annunciator stencils
//   Zone 3 (Right):  22-Segment Ascending Legato Linear Electronic VOLUME Attenuator Ladder (-60..0 dB)

struct VfdStrAv850Uniform {
    canvas: vec4<f32>,
    z1_rect: vec4<f32>,
    z2_rect: vec4<f32>,
    z3_rect: vec4<f32>,
    z2_digit_rect: vec4<f32>,
    optics: vec4<f32>,        // [dimmer_gain, dbfb_boost, silent_gate, punch]
    panel_a: vec4<f32>,       // [input_idx, surr_mode, dbfb_on_01, muted_01]
    panel_b: vec4<f32>,       // [vol_norm, vol_steps_22, bass_db, treble_db]
    tuner_info: vec4<f32>,    // [tuner_is_am_01, tuner_preset_idx, dot_mask, memory_armed_01]
    digits_a: vec4<u32>,
    digits_b: vec4<u32>,
    stencil_boxes: array<vec4<f32>, 3>,
    levels_7: array<vec4<f32>, 2>,
    peaks_7: array<vec4<f32>, 2>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdStrAv850Uniform;
@group(1) @binding(2) var t_ink: texture_2d<f32>;

const NUM_BANDS: i32 = 7;
const NUM_SEGS: i32 = 16;
const LADDER_STEPS: i32 = 22;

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
    return 0.94 + 0.12 * hash21(floor(vec2<f32>(px, py)) * 0.73 + vec2<f32>(19.3, 41.7));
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
    let q = abs(p) - b + vec2<f32>(r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn sd_segment(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0e-5), 0.0, 1.0);
    return length(pa - ba * h);
}

fn read7(arr: array<vec4<f32>, 2>, idx_in: i32) -> f32 {
    let idx = clamp(idx_in, 0, 6);
    let g = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn read_digit(ci: i32) -> u32 {
    let idx = clamp(ci, 0, 7);
    if (idx < 4) { return u_vfd.digits_a[idx]; }
    return u_vfd.digits_b[idx - 4];
}

fn load_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

// 14-segment alphanumeric mask: bits [A,B,C,D,E,F,G1,G2,H,J,K,L,M,N]
fn char_seg14_mask(ch: u32) -> u32 {
    switch (ch) {
        case 45u: { return 0x00C0u; } // -
        case 48u: { return 0x003Fu; } // 0
        case 49u: { return 0x0006u; } // 1
        case 50u: { return 0x00DBu; } // 2
        case 51u: { return 0x00CFu; } // 3
        case 52u: { return 0x00E6u; } // 4
        case 53u: { return 0x00EDu; } // 5
        case 54u: { return 0x00FDu; } // 6
        case 55u: { return 0x0007u; } // 7
        case 56u: { return 0x00FFu; } // 8
        case 57u: { return 0x00EFu; } // 9
        case 65u: { return 0x00F7u; } // A
        case 67u: { return 0x0039u; } // C
        case 68u: { return 0x120Fu; } // D
        case 69u: { return 0x00F9u; } // E
        case 70u: { return 0x0071u; } // F
        case 72u: { return 0x00F6u; } // H
        case 75u: { return 0x2470u; } // K
        case 77u: { return 0x0536u; } // M
        case 80u: { return 0x00F3u; } // P
        case 84u: { return 0x1201u; } // T
        case 85u: { return 0x003Eu; } // U
        case 86u: { return 0x0C30u; } // V
        default: { return 0u; }
    }
}

fn eval_14seg_cell(p_in: vec2<f32>, cw: f32, ch_h: f32, code: u32) -> f32 {
    let slant = (0.5 - p_in.y / max(ch_h, 1.0)) * cw * 0.08;
    let p = vec2<f32>(p_in.x - slant, p_in.y);
    let mask = char_seg14_mask(code);
    let pad_x = cw * 0.14;
    let pad_y = ch_h * 0.10;
    let x0 = pad_x;
    let x1 = cw - pad_x;
    let xm = cw * 0.5;
    let y0 = pad_y;
    let ym = ch_h * 0.5;
    let y1 = ch_h - pad_y;
    let thk = clamp(min(cw * 0.105, ch_h * 0.072), 1.0, 4.5);
    var lit_d = 1.0e5;
    let seg_a = array<vec2<f32>, 14>(
        vec2<f32>(x0 + thk, y0), vec2<f32>(x1, y0 + thk), vec2<f32>(x1, ym + thk), vec2<f32>(x0 + thk, y1),
        vec2<f32>(x0, ym + thk), vec2<f32>(x0, y0 + thk), vec2<f32>(x0 + thk, ym), vec2<f32>(xm + thk * 0.5, ym),
        vec2<f32>(x0 + thk, y0 + thk), vec2<f32>(xm, y0 + thk), vec2<f32>(x1 - thk, y0 + thk),
        vec2<f32>(x0 + thk, y1 - thk), vec2<f32>(xm, ym + thk), vec2<f32>(xm + thk, ym + thk),
    );
    let seg_b = array<vec2<f32>, 14>(
        vec2<f32>(x1 - thk, y0), vec2<f32>(x1, ym - thk), vec2<f32>(x1, y1 - thk), vec2<f32>(x1 - thk, y1),
        vec2<f32>(x0, y1 - thk), vec2<f32>(x0, ym - thk), vec2<f32>(xm - thk * 0.5, ym), vec2<f32>(x1 - thk, ym),
        vec2<f32>(xm - thk, ym - thk), vec2<f32>(xm, ym - thk), vec2<f32>(xm + thk, ym - thk),
        vec2<f32>(xm - thk, ym + thk), vec2<f32>(xm, y1 - thk), vec2<f32>(x1 - thk, y1 - thk),
    );
    for (var si = 0u; si < 14u; si = si + 1u) {
        if (((mask >> si) & 1u) != 0u) {
            lit_d = min(lit_d, sd_segment(p, seg_a[si], seg_b[si]));
        }
    }
    return 1.0 - smoothstep(thk * 0.52, thk * 0.96, lit_d);
}

// Zone 1 (Left): 7-band spectrum analyzer + DBFB low-shelf response curve (strictly silence-gated).
fn eval_zone1_rta7(px: f32, py: f32, zr: vec4<f32>, gate: f32, dbfb_on: bool, dbfb_boost: f32, punch: f32) -> vec3<f32> {
    let lx = px - zr.x;
    let ly = py - zr.y;
    if (lx < 0.0 || lx > zr.z || ly < 0.0 || ly > zr.w) { return vec3<f32>(0.0); }
    let cyan = phosphor_hdr(vec3<f32>(0.188, 0.941, 0.816), 1.54);
    let cyan_hot = phosphor_hdr(vec3<f32>(0.760, 1.000, 0.955), 1.92);
    let verm = phosphor_hdr(vec3<f32>(1.000, 0.240, 0.122), 1.78);
    let ghost = srgb_to_hdr(vec3<f32>(0.026, 0.044, 0.048));

    let band_w = zr.z / f32(NUM_BANDS);
    let bi = clamp(i32(floor(lx / max(band_w, 1.0))), 0, NUM_BANDS - 1);
    let uc = fract(lx / max(band_w, 1.0));
    let seg_h = zr.w / f32(NUM_SEGS);
    let py_b = zr.w - ly;
    let si = clamp(i32(floor(py_b / max(seg_h, 1.0))), 0, NUM_SEGS - 1);
    let vs = fract(py_b / max(seg_h, 1.0));
    let pad_x = clamp(2.4 / max(band_w, 1.0), 0.12, 0.19);
    let pad_y = clamp(1.4 / max(seg_h, 1.0), 0.15, 0.26);
    let in_x = smoothstep(pad_x - 0.02, pad_x + 0.02, uc) * (1.0 - smoothstep(1.0 - pad_x - 0.02, 1.0 - pad_x + 0.02, uc));
    let in_y = smoothstep(pad_y - 0.04, pad_y + 0.04, vs) * (1.0 - smoothstep(1.0 - pad_y - 0.04, 1.0 - pad_y + 0.04, vs));
    let cell = in_x * in_y;
    var emit = vec3<f32>(0.0);
    if (cell > 0.01) {
        emit += ghost * cell * 0.22;
        if (gate > 1.0e-4) {
            let lvl = read7(u_vfd.levels_7, bi) * gate;
            let pk = read7(u_vfd.peaks_7, bi) * gate;
            let lit = i32(floor(lvl * f32(NUM_SEGS) + 0.05));
            let pk_s = i32(floor(pk * f32(NUM_SEGS))) - 1;
            if (si < lit && lvl > 0.025) {
                let core = exp(-sq((uc - 0.5) * 3.0)) * exp(-sq((vs - 0.5) * 2.5));
                let is_hot = si >= 12;
                let bc = select(mix(cyan, cyan_hot, 0.24 * core), verm, is_hot);
                emit += bc * cell * (0.94 + 0.34 * core + 0.24 * punch * f32(si == lit - 1));
            } else if (pk > 0.05 && si == clamp(pk_s, 0, NUM_SEGS - 1) && si >= lit) {
                emit += verm * cell * (1.30 + 0.35 * punch);
            }
        }
    }

    // DBFB low-shelf response indicator across low bands (masked cleanly behind anchor node).
    if (dbfb_on && gate > 1.0e-4 && dbfb_boost > 0.02) {
        let u_x = clamp(lx / max(zr.z, 1.0), 0.0, 1.0);
        let node_pt = vec2<f32>(0.5 * band_w, zr.w * (0.64 - 0.30 * dbfb_boost));
        let r_n = max(zr.w * 0.028, 2.4);
        let nd = length(vec2<f32>(lx, ly) - node_pt);
        let node_mask = 1.0 - smoothstep(r_n * 0.65, r_n * 1.15, nd);

        let shelf = 1.0 / (1.0 + pow(max(u_x, 0.01) / 0.36, 3.2));
        let cy = zr.w * (0.64 - 0.30 * dbfb_boost * shelf);
        let cd = abs(ly - cy);
        let lw = max(1.2, zr.w * 0.012);
        let curve_hit = (exp(-sq(cd / lw)) * 0.85 + exp(-sq(cd / (lw * 3.0))) * 0.20) * (1.0 - node_mask);
        emit += verm * curve_hit * (0.65 * gate);
        emit += verm * node_mask * (0.95 * gate);
    }
    return emit;
}

// Zone 2 (Center): 14-segment Quartz Synthesizer digits + red-bordered annunciator stencils.
fn eval_zone2_bay(px: f32, py: f32, zr: vec4<f32>, gate: f32, dbfb_on: bool, surr_on: bool, muted: bool) -> vec3<f32> {
    if (px < zr.x || px > zr.x + zr.z || py < zr.y || py > zr.y + zr.w) { return vec3<f32>(0.0); }
    let cyan_stby = srgb_to_hdr(vec3<f32>(0.048, 0.145, 0.135));
    let verm_stby = srgb_to_hdr(vec3<f32>(0.165, 0.056, 0.036));
    let cyan_hot = phosphor_hdr(vec3<f32>(0.188, 0.941, 0.816), 1.62);
    let verm_hot = phosphor_hdr(vec3<f32>(1.000, 0.240, 0.122), 1.72);
    let cyan_c = mix(cyan_stby, cyan_hot, gate);
    let verm_c = mix(verm_stby, verm_hot, gate);

    var emit = vec3<f32>(0.0);
    // 8-char 14-segment vacuum readout.
    let dr = u_vfd.z2_digit_rect;
    let dx = px - dr.x;
    let dy = py - dr.y;
    if (dx >= 0.0 && dx < dr.z && dy >= 0.0 && dy < dr.w) {
        let cw = dr.z / 8.0;
        let ci = clamp(i32(floor(dx / max(cw, 1.0))), 0, 7);
        let cx = dx - f32(ci) * cw;
        let ch_code = read_digit(ci);
        let seg_m = eval_14seg_cell(vec2<f32>(cx, dy), cw, dr.w, ch_code);
        let dot_mask = u32(round(u_vfd.tuner_info.z));
        let has_dot = ((dot_mask >> u32(ci)) & 1u) != 0u;
        let d_dot = length(vec2<f32>(cx - cw * 0.93, dy - dr.w * 0.86));
        let dot_m = select(0.0, 1.0 - smoothstep(1.2, 2.5, d_dot), has_dot);
        let dig_col = select(cyan_c, verm_c, muted);
        emit += dig_col * max(seg_m, dot_m) * mix(0.95, 1.08, gate);
    }

    // Red-bordered SURROUND, DBFB, and LEGATO LINEAR annunciator stencils.
    for (var si = 0; si < 3; si = si + 1) {
        let sb = u_vfd.stencil_boxes[si];
        let bc = (sb.xy + sb.zw) * 0.5;
        let bh = (sb.zw - sb.xy) * 0.5;
        let d_box = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bh, 2.0);
        let is_lit_flag = select(select(surr_on, dbfb_on, si == 1), !muted, si == 2);
        if (d_box >= -1.8 && d_box <= 1.8) {
            let edge = 1.0 - smoothstep(0.0, 1.15, abs(d_box));
            let b_str = select(0.38, 1.00, is_lit_flag);
            emit += verm_c * edge * b_str;
        }
        if (d_box < 0.0 && is_lit_flag && gate > 1.0e-4) {
            emit += verm_hot * 0.08 * gate;
        }
    }
    return emit;
}

// Zone 3 (Right): 22-segment ascending Legato Linear Volume Attenuator Ladder (strictly silence-gated).
fn eval_zone3_ladder22(px: f32, py: f32, zr: vec4<f32>, gate: f32, vol_steps: i32, punch: f32) -> vec3<f32> {
    let lx = px - zr.x;
    let ly = py - zr.y;
    if (lx < 0.0 || lx > zr.z || ly < 0.0 || ly > zr.w) { return vec3<f32>(0.0); }
    let cyan = phosphor_hdr(vec3<f32>(0.188, 0.941, 0.816), 1.56);
    let verm = phosphor_hdr(vec3<f32>(1.000, 0.240, 0.122), 1.80);
    let ghost = srgb_to_hdr(vec3<f32>(0.026, 0.044, 0.048));

    let step_w = zr.z / f32(LADDER_STEPS);
    let si = clamp(i32(floor(lx / max(step_w, 1.0))), 0, LADDER_STEPS - 1);
    let us = fract(lx / max(step_w, 1.0));
    let frac = f32(si + 1) / f32(LADDER_STEPS);
    let bot_y = zr.w * 0.90;
    let top_y = zr.w * (0.78 - frac * 0.68);
    let pad_x = clamp(1.3 / max(step_w, 1.0), 0.14, 0.24);
    let in_bar = smoothstep(pad_x - 0.03, pad_x + 0.03, us)
        * (1.0 - smoothstep(1.0 - pad_x - 0.03, 1.0 - pad_x + 0.03, us))
        * step(top_y, ly) * step(ly, bot_y);
    var emit = vec3<f32>(0.0);
    if (in_bar > 0.01) {
        emit += ghost * in_bar * 0.22;
        if (gate > 1.0e-4 && si < vol_steps) {
            let is_hot = si >= 17;
            let bc = select(cyan, verm, is_hot);
            emit += bc * in_bar * (1.00 + 0.20 * punch * f32(si == vol_steps - 1));
        }
    }
    // Subtle baseline tick below ladder.
    if (abs(ly - (bot_y + 3.0)) < 0.75) {
        emit += mix(ghost * 0.45, cyan * 0.22, gate);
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
    let dbfb_boost = clamp(safe_fin(u_vfd.optics.y), 0.0, 1.0);
    let gate = clamp(safe_fin(u_vfd.optics.z), 0.0, 1.0);
    let punch = clamp(max(safe_fin(u_vfd.optics.w), sonora_transient_punch()), 0.0, 1.0) * gate;
    let surr_on = i32(round(u_vfd.panel_a.y)) > 0;
    let dbfb_on = u_vfd.panel_a.z > 0.5;
    let muted = u_vfd.panel_a.w > 0.5;
    let vol_steps = clamp(i32(round(u_vfd.panel_b.y)), 0, LADDER_STEPS);

    // Plane 1: Deep smoked mineral-glass VFD cavity.
    var emit = srgb_to_hdr(vec3<f32>(0.014, 0.021, 0.025));

    // Plane 2: 4 static ultra-faint 680 nm cathode heater filaments (zero flicker).
    var fil_m = 0.0;
    for (var fi = 0; fi < 4; fi = fi + 1) {
        fil_m = max(fil_m, exp(-sq((py - th * (0.18 + f32(fi) * 0.21)) / 0.85)));
    }
    emit += srgb_to_hdr(vec3<f32>(0.14, 0.034, 0.013)) * fil_m * 0.16;

    // Hairline architectural dividers separating header/footer & Zones 1/2/3.
    let rule_c = srgb_to_hdr(vec3<f32>(0.08, 0.19, 0.19));
    let h_top = 1.0 - smoothstep(0.0, 0.9, abs(py - top_h));
    let h_bot = 1.0 - smoothstep(0.0, 0.9, abs(py - (th - bot_h)));
    let div12_x = (u_vfd.z1_rect.x + u_vfd.z1_rect.z + u_vfd.z2_rect.x) * 0.5;
    let div23_x = (u_vfd.z2_rect.x + u_vfd.z2_rect.z + u_vfd.z3_rect.x) * 0.5;
    let v_div = max(
        1.0 - smoothstep(0.0, 0.9, abs(px - div12_x)),
        1.0 - smoothstep(0.0, 0.9, abs(px - div23_x)),
    ) * step(top_h, py) * step(py, th - bot_h);
    emit += rule_c * max(max(h_top, h_bot), v_div) * 0.52;

    var phos = eval_zone1_rta7(px, py, u_vfd.z1_rect, gate, dbfb_on, dbfb_boost, punch)
        + eval_zone2_bay(px, py, u_vfd.z2_rect, gate, dbfb_on, surr_on, muted)
        + eval_zone3_ladder22(px, py, u_vfd.z3_rect, gate, vol_steps, punch);

    // 1:1 native-DPI ink typography (dimmed to standby inside Zone 2 when gate == 0).
    let ink = load_ink(ix, iy);
    var ink_emit = vec3<f32>(0.0);
    if (ink > 0.01) {
        let in_z2_body = py >= top_h && py < (th - bot_h) && px >= u_vfd.z2_rect.x && px <= u_vfd.z2_rect.x + u_vfd.z2_rect.z;
        let in_stencil = py >= u_vfd.stencil_boxes[0].y;
        let cyan_hdr = phosphor_hdr(vec3<f32>(0.188, 0.941, 0.816), 1.05);
        let verm_hdr = phosphor_hdr(vec3<f32>(1.000, 0.240, 0.122), 1.25);
        let z2_stby = srgb_to_hdr(vec3<f32>(0.06, 0.15, 0.14));
        var ic = cyan_hdr;
        if (in_z2_body) {
            let act_col = select(cyan_hdr, verm_hdr, in_stencil);
            ic = mix(z2_stby, act_col, gate);
        } else if (py < top_h && px > u_vfd.z3_rect.x && muted) {
            ic = verm_hdr;
        }
        ink_emit = ic * ink;
    }

    // Plane 3: Hex anode micro-mesh + ZnO phosphor grain + 1.5 px glass reflection.
    let ghost_ink = load_ink(ix - 1, iy + 1);
    let mesh = mix(0.86, 1.00, smoothstep(0.03, 0.14, hex_mesh_edge_dist(vec2<f32>(px, py) * 0.28)));
    emit += ((phos + ink_emit) * mesh * zno_grain(px, py)
        + srgb_to_hdr(vec3<f32>(0.188, 0.941, 0.816)) * ghost_ink * 0.03 * gate) * dim_g;

    let vx = (px / max(tw, 1.0)) * 2.0 - 1.0;
    let vy = (py / max(th, 1.0)) * 2.0 - 1.0;
    emit *= (1.0 - 0.14 * clamp(vx * vx * 0.65 + vy * vy * 0.85, 0.0, 1.0));
    textureStore(t_out, vec2<i32>(ix, iy), vec4<f32>(max(emit, vec3<f32>(0.0)), 1.0));
}
