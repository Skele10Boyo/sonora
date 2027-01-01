// Bespoke 3-Plane 15-Band 3D-Stepped Waterfall & Bi-Amp VFD Compute Shader: 1995 Sony MHC-99ES
// Compiled with GROUP0_WGSL_HEADER prepended (uses sonora_transient_punch).
// Note: Zero WGSL reserved identifiers (no active/meta/target/filter/mod).

struct VfdMhc99EsUniform {
    canvas: vec4<f32>,
    main_rect: vec4<f32>,
    side_rect: vec4<f32>,
    hdr_digit_rect: vec4<f32>,
    optics: vec4<f32>,        // [dimmer_gain, groove_dbfb_mode, silent_gate, punch]
    panel_a: vec4<f32>,       // [vfd_view, input_idx, surround_mode, muted_01]
    panel_b: vec4<f32>,       // [vol_norm, geq_on_01, selected_band, pfile_idx]
    bi_amp: vec4<f32>,        // [low_lvl, high_lvl, low_pk, high_pk]
    tuner_info: vec4<f32>,    // [tuner_is_am_01, dot_mask, eq_on_01, timer_on_01]
    digits_a: vec4<u32>,
    digits_b: vec4<u32>,
    bi_amp_bars: array<vec4<f32>, 2>,
    stencil_boxes: array<vec4<f32>, 3>,
    levels_15: array<vec4<f32>, 4>,
    peaks_15: array<vec4<f32>, 4>,
    eq_15: array<vec4<f32>, 4>,
    waterfall_8x15: array<vec4<f32>, 32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdMhc99EsUniform;
@group(1) @binding(2) var t_ink: texture_2d<f32>;

const NUM_BANDS: i32 = 15;
const NUM_SEGS: i32 = 20;
const WF_SLICES: i32 = 8;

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
    let pb = p_in - h;
    let b = (pb - r * floor(pb / r)) - h;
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

fn read15(arr: array<vec4<f32>, 4>, idx_in: i32) -> f32 {
    let idx = clamp(idx_in, 0, NUM_BANDS - 1);
    let g = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn read_wf(slice_idx: i32, band_idx: i32) -> f32 {
    let s = clamp(slice_idx, 0, WF_SLICES - 1);
    let b = clamp(band_idx, 0, NUM_BANDS - 1);
    let g = u_vfd.waterfall_8x15[s * 4 + b / 4];
    let lane = b % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn sample_wf_smooth(slice_idx: i32, u_band: f32) -> f32 {
    let f = clamp(u_band, 0.0, f32(NUM_BANDS - 1));
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, NUM_BANDS - 1);
    return mix(read_wf(slice_idx, i0), read_wf(slice_idx, i1), smoothstep(0.0, 1.0, fract(f)));
}

fn sample_eq15(u_band: f32) -> f32 {
    let f = clamp(u_band, 0.0, f32(NUM_BANDS - 1));
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, NUM_BANDS - 1);
    return mix(read15(u_vfd.eq_15, i0), read15(u_vfd.eq_15, i1), smoothstep(0.0, 1.0, fract(f)));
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
        case 71u: { return 0x00BDu; } // G
        case 72u: { return 0x00F6u; } // H
        case 75u: { return 0x2470u; } // K
        case 77u: { return 0x0536u; } // M
        case 79u: { return 0x003Fu; } // O
        case 80u: { return 0x00F3u; } // P
        case 82u: { return 0x20F3u; } // R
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
    let pad_x = cw * 0.14; let pad_y = ch_h * 0.10;
    let x0 = pad_x; let x1 = cw - pad_x; let xm = cw * 0.5;
    let y0 = pad_y; let ym = ch_h * 0.5; let y1 = ch_h - pad_y;
    let thk = clamp(min(cw * 0.10, ch_h * 0.072), 0.9, 4.2);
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

fn eval_main_arena(px: f32, py: f32, zr: vec4<f32>, gate: f32, view_i: i32, punch: f32) -> vec3<f32> {
    let lx = px - zr.x; let ly = py - zr.y;
    if (lx < 0.0 || lx > zr.z || ly < 0.0 || ly > zr.w) { return vec3<f32>(0.0); }

    let aqua = phosphor_hdr(vec3<f32>(0.180, 0.968, 0.855), 1.60);
    let rim_cyan = phosphor_hdr(vec3<f32>(0.140, 0.720, 0.980), 1.25);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.580, 0.165), 1.72);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.285, 0.140), 1.92);
    let ghost = srgb_to_hdr(vec3<f32>(0.022, 0.040, 0.046));
    var emit = vec3<f32>(0.0);

    let band_w = zr.z / f32(NUM_BANDS);
    let bi = clamp(i32(floor(lx / max(band_w, 1.0))), 0, NUM_BANDS - 1);
    let bx = fract(lx / max(band_w, 1.0));
    let lvl = read15(u_vfd.levels_15, bi) * gate;
    let pk = read15(u_vfd.peaks_15, bi) * gate;
    let eq_on = u_vfd.tuner_info.z > 0.5;

    if (view_i == 0) {
        // View 0: Signature 15-Band 3D-Stepped Isometric Waterfall + Horizon Reflection + Peak-Hold RTA.
        let horizon = zr.w * 0.79;
        let wf_h = horizon * 0.86;
        if (ly <= horizon && gate > 1.0e-4) {
            // Back-to-front painter occlusion for slices 7 (deepest) -> 1 (nearest behind live bars).
            for (var rev = 0; rev < 7; rev = rev + 1) {
                let si = 7 - rev;
                let depth_t = f32(si) / 7.0;
                let shift_x = f32(si) * zr.z * 0.009;
                let base_y = horizon - f32(si) * zr.w * 0.068;
                let sx = lx - shift_x;
                let wf_span = zr.z * 0.935;
                if (sx >= 0.0 && sx <= wf_span && ly <= base_y) {
                    let u_b = (sx / max(wf_span, 1.0)) * f32(NUM_BANDS - 1);
                    let wv = sample_wf_smooth(si, u_b) * gate * (0.76 - 0.14 * depth_t);
                    let ridge_y = base_y - wv * wf_h * 0.52;
                    if (ly >= ridge_y - 1.4 && wv > 0.015) {
                        let fade = 1.0 - depth_t * 0.70;
                        let is_ridge = ly < ridge_y + 2.0;
                        let tint = mix(aqua, rim_cyan, 0.35 + 0.45 * depth_t);
                        let crest = smoothstep(0.45, 0.80, wv);
                        let ridge_c = mix(tint, coral, crest * (1.0 - depth_t * 0.55));
                        let body_fill = tint * (0.06 + 0.14 * clamp((ly - ridge_y) / max(wf_h * 0.35, 1.0), 0.0, 1.0)) * fade;
                        emit = select(body_fill, ridge_c * (0.68 * fade + 0.16), is_ridge);
                    }
                }
            }
        }
        // Foreground live 15-band 3D-extruded segmented RTA bars + right cyan bevel side-wall.
        if (ly <= horizon) {
            let ny = (horizon - ly) / max(horizon - zr.w * 0.08, 1.0);
            if (ny >= 0.0 && ny <= 1.0) {
                let seg_y = fract(ny * f32(NUM_SEGS));
                let seg_i = i32(floor(ny * f32(NUM_SEGS)));
                let seg_thr = (f32(seg_i) + 0.5) / f32(NUM_SEGS);
                let in_front = bx > 0.11 && bx < 0.78;
                let in_bevel = bx >= 0.78 && bx < 0.89;
                if (seg_y > 0.17 && seg_y < 0.85) {
                    if (in_front) {
                        var cell = ghost * 0.20;
                        var cell_active = false;
                        if (gate > 1.0e-4) {
                            let is_lit = seg_thr <= lvl && lvl > 0.02;
                            let is_pk = pk > 0.05 && seg_i == clamp(i32(floor(pk * f32(NUM_SEGS))) - 1, 0, NUM_SEGS - 1) && seg_thr > lvl;
                            if (is_lit) {
                                cell_active = true;
                                let hot = seg_thr > 0.74;
                                cell = select(aqua * (0.95 + 0.35 * seg_thr), coral * 1.12, hot);
                                if (seg_y > 0.70) { cell += rim_cyan * 0.32; }
                                if (seg_i == clamp(i32(floor(lvl * f32(NUM_SEGS))) - 1, 0, NUM_SEGS - 1)) {
                                    cell *= 1.0 + 0.22 * punch;
                                }
                            } else if (is_pk) {
                                cell_active = true;
                                cell = coral * (1.35 + 0.38 * punch);
                            }
                        }
                        if (cell_active) {
                            emit = max(emit * 0.22, cell);
                        } else if (gate > 1.0e-4) {
                            emit = max(emit, ghost * 0.20);
                        } else {
                            emit = ghost * 0.20;
                        }
                    } else if (in_bevel && gate > 1.0e-4 && seg_thr <= lvl && lvl > 0.02) {
                        emit = rim_cyan * (0.58 + 0.24 * seg_thr);
                    }
                }
            }
        } else {
            // Mirrored lower horizon reflection waterfall.
            let ry = (ly - horizon) / max(zr.w - horizon, 1.0);
            let r_segs = 6.0;
            let seg_y = fract(ry * r_segs);
            let seg_thr = (floor(ry * r_segs) + 0.5) / r_segs;
            if (gate > 1.0e-4 && bx > 0.11 && bx < 0.84 && seg_y > 0.20 && seg_y < 0.84 && seg_thr <= lvl * 0.90) {
                let fade = (1.0 - ry * 0.82) * (1.0 - ry * 0.52);
                emit += mix(rim_cyan, aqua, 0.55) * (0.95 * fade);
            }
        }
        // Subtle horizon line (dims to dark etched glass on pure digital silence).
        let hz_line = 1.0 - smoothstep(0.0, 1.1, abs(ly - horizon));
        emit += mix(srgb_to_hdr(vec3<f32>(0.042, 0.105, 0.108)), aqua * 0.50, gate) * hz_line;
    } else if (view_i == 1) {
        // View 1: Full-height 15-band 20-segment 3D peak-hold analyzer.
        let py_b = zr.w - ly;
        let seg_h = zr.w / f32(NUM_SEGS);
        let si = clamp(i32(floor(py_b / max(seg_h, 1.0))), 0, NUM_SEGS - 1);
        let vs = fract(py_b / max(seg_h, 1.0));
        let thr = (f32(si) + 0.5) / f32(NUM_SEGS);
        if (vs > 0.16 && vs < 0.86) {
            let in_front = bx > 0.10 && bx < 0.78;
            let in_bevel = bx >= 0.78 && bx < 0.90;
            if (in_front) {
                emit += ghost * 0.22;
                if (gate > 1.0e-4) {
                    if (thr <= lvl && lvl > 0.02) {
                        let c = select(mix(aqua, amber, smoothstep(0.55, 0.78, thr)), coral * 1.15, thr > 0.80);
                        emit = c * (0.96 + 0.30 * thr + 0.22 * punch * f32(si == i32(floor(lvl * f32(NUM_SEGS))) - 1));
                    } else if (pk > 0.05 && si == clamp(i32(floor(pk * f32(NUM_SEGS))) - 1, 0, NUM_SEGS - 1)) {
                        emit = coral * (1.38 + 0.34 * punch);
                    }
                }
            } else if (in_bevel && gate > 1.0e-4 && thr <= lvl && lvl > 0.02) {
                emit = rim_cyan * (0.58 + 0.24 * thr);
            }
        }
    } else {
        // View 2: Bi-Amp Crossover Matrix (`LOW` 0..5 coral-amber, `HIGH` 6..14 ice-aqua, 380 Hz split).
        let is_low = bi <= 5;
        let py_b = zr.w - ly;
        let seg_h = zr.w / f32(NUM_SEGS);
        let si = clamp(i32(floor(py_b / max(seg_h, 1.0))), 0, NUM_SEGS - 1);
        let vs = fract(py_b / max(seg_h, 1.0));
        let thr = (f32(si) + 0.5) / f32(NUM_SEGS);
        if (vs > 0.16 && vs < 0.86 && bx > 0.10 && bx < 0.88) {
            emit += ghost * 0.22;
            if (gate > 1.0e-4) {
                let amp_c = select(aqua, mix(amber, coral, thr * 0.75), is_low);
                if (thr <= lvl && lvl > 0.02) {
                    emit = amp_c * (0.96 + 0.34 * thr);
                } else if (pk > 0.05 && si == clamp(i32(floor(pk * f32(NUM_SEGS))) - 1, 0, NUM_SEGS - 1)) {
                    emit = coral * 1.40;
                }
            }
        }
        // Dashed 380 Hz active crossover vertical boundary between bands 5 and 6.
        let xo_x = 6.0 * band_w;
        let xo_dash = step(0.45, fract(ly / 10.0));
        let xo_hit = (1.0 - smoothstep(0.0, 1.25, abs(lx - xo_x))) * xo_dash;
        emit += mix(srgb_to_hdr(vec3<f32>(0.095, 0.055, 0.025)), amber * 0.84, gate) * xo_hit;
    }

    // Live 15-band EQ / Groove transfer contour overlay (strictly masked with 1.0 - node_mask).
    if (eq_on && gate > 1.0e-4) {
        let u_b = (lx / max(band_w, 1.0)) - 0.5;
        let sel = i32(round(u_vfd.panel_b.z));
        let p_sel = vec2<f32>((f32(sel) + 0.5) * band_w, zr.w * (0.46 - 0.32 * read15(u_vfd.eq_15, sel)));
        let p_xo = vec2<f32>(6.0 * band_w, zr.w * (0.46 - 0.32 * sample_eq15(5.5)));
        let r_n = max(zr.w * 0.032, 3.0);
        let nd_sel = length(vec2<f32>(lx, ly) - p_sel);
        let nd_xo = length(vec2<f32>(lx, ly) - p_xo);
        let node_mask = max(
            1.0 - smoothstep(r_n * 0.55, r_n * 1.10, nd_sel),
            select(0.0, 1.0 - smoothstep(r_n * 0.55, r_n * 1.10, nd_xo), view_i == 2),
        );
        let cy = zr.w * (0.46 - 0.32 * sample_eq15(u_b));
        let cd = abs(ly - cy);
        let lw = max(1.25, zr.w * 0.011);
        let curve_hit = (exp(-sq(cd / lw)) * 0.90 + exp(-sq(cd / (lw * 3.0))) * 0.20) * (1.0 - node_mask);
        emit += coral * curve_hit * (0.64 * gate);
        emit += amber * node_mask * (1.10 * gate);
    }
    return emit;
}

fn eval_side_bay(px: f32, py: f32, zr: vec4<f32>, gate: f32, groove_mode: i32, surr_mode: i32) -> vec3<f32> {
    if (px < zr.x || px > zr.x + zr.z || py < zr.y || py > zr.y + zr.w) { return vec3<f32>(0.0); }
    let aqua = phosphor_hdr(vec3<f32>(0.180, 0.968, 0.855), 1.56);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.580, 0.165), 1.68);
    let coral = phosphor_hdr(vec3<f32>(1.000, 0.285, 0.140), 1.85);
    let aqua_stby = srgb_to_hdr(vec3<f32>(0.032, 0.088, 0.090));
    let coral_stby = srgb_to_hdr(vec3<f32>(0.105, 0.042, 0.028));
    let ghost = srgb_to_hdr(vec3<f32>(0.022, 0.040, 0.046));
    var emit = vec3<f32>(0.0);

    // Bi-Amp HIGH (bar 0) and LOW (bar 1) 14-segment vertical power meters.
    for (var mi = 0; mi < 2; mi = mi + 1) {
        let br = u_vfd.bi_amp_bars[mi];
        let bw = max(br.z - br.x, 1.0); let bh = max(br.w - br.y, 1.0);
        if (px >= br.x && px <= br.z && py >= br.y && py <= br.w) {
            let py_b = br.w - py;
            let seg_h = bh / 14.0;
            let si = clamp(i32(floor(py_b / max(seg_h, 1.0))), 0, 13);
            let vs = fract(py_b / max(seg_h, 1.0));
            let thr = (f32(si) + 0.5) / 14.0;
            if (vs > 0.18 && vs < 0.85 && px > br.x + bw * 0.08 && px < br.z - bw * 0.08) {
                emit += ghost * 0.22;
                if (gate > 1.0e-4) {
                    let lv = select(u_vfd.bi_amp.y, u_vfd.bi_amp.x, mi == 1) * gate;
                    let pk = select(u_vfd.bi_amp.w, u_vfd.bi_amp.z, mi == 1) * gate;
                    let base_c = select(aqua, mix(amber, coral, thr * 0.65), mi == 1);
                    if (thr <= lv && lv > 0.02) {
                        emit = select(base_c, coral * 1.15, thr > 0.82) * (0.95 + 0.30 * thr);
                    } else if (pk > 0.05 && si == clamp(i32(floor(pk * 14.0)) - 1, 0, 13)) {
                        emit = coral * 1.40;
                    }
                }
            }
        }
    }

    // 3 stacked VFD stencil badges: [0]=BI-AMP DRIVE, [1]=DBFB/GROOVE, [2]=SURROUND.
    for (var bi = 0; bi < 3; bi = bi + 1) {
        let sb = u_vfd.stencil_boxes[bi];
        let bc = (sb.xy + sb.zw) * 0.5; let bh = (sb.zw - sb.xy) * 0.5;
        let d_box = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bh, 2.2);
        let is_lit = select(select(true, groove_mode > 0, bi == 1), surr_mode > 0, bi == 2);
        let is_warm = bi == 1;
        let stby_c = select(aqua_stby, coral_stby, is_warm);
        let hot_c = select(aqua, select(amber, coral, groove_mode >= 2), is_warm);
        let badge_c = mix(stby_c, hot_c, gate);
        if (d_box >= -1.8 && d_box <= 1.8) {
            emit += badge_c * (1.0 - smoothstep(0.0, 1.15, abs(d_box))) * select(0.35, 1.00, is_lit);
        }
        if (d_box < 0.0 && is_lit && gate > 1.0e-4) {
            emit += hot_c * select(0.07, 0.12, bi == 1 && groove_mode == 3) * gate;
        }
    }
    return emit;
}

@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let ix = i32(gid.x); let iy = i32(gid.y);
    let px = f32(gid.x) + 0.5; let py = f32(gid.y) + 0.5;
    let tw = u_vfd.canvas.x; let th = u_vfd.canvas.y;
    let top_h = u_vfd.canvas.z; let bot_h = u_vfd.canvas.w;

    let dim_g = clamp(safe_fin(u_vfd.optics.x), 0.25, 1.05);
    let groove_mode = clamp(i32(round(u_vfd.optics.y)), 0, 3);
    let gate = clamp(safe_fin(u_vfd.optics.z), 0.0, 1.0);
    let punch = clamp(max(safe_fin(u_vfd.optics.w), sonora_transient_punch()), 0.0, 1.0) * gate;
    let view_i = clamp(i32(round(u_vfd.panel_a.x)), 0, 2);
    let surr_mode = clamp(i32(round(u_vfd.panel_a.z)), 0, 3);
    let muted = u_vfd.panel_a.w > 0.5;

    // Plane 1: Deep smoked mineral-glass VFD cavity.
    var emit = srgb_to_hdr(vec3<f32>(0.012, 0.020, 0.025));

    // Plane 2: 4 static ultra-faint 680 nm cathode heater filaments (zero flicker).
    var fil_m = 0.0;
    for (var fi = 0; fi < 4; fi = fi + 1) {
        fil_m = max(fil_m, exp(-sq((py - th * (0.18 + f32(fi) * 0.21)) / 0.85)));
    }
    emit += srgb_to_hdr(vec3<f32>(0.12, 0.030, 0.012)) * fil_m * 0.13;

    // Hairline architectural dividers separating header, footer, main waterfall, and Bi-Amp bay.
    let rule_c = srgb_to_hdr(vec3<f32>(0.072, 0.180, 0.185));
    let h_top = 1.0 - smoothstep(0.0, 0.9, abs(py - top_h));
    let h_bot = 1.0 - smoothstep(0.0, 0.9, abs(py - (th - bot_h)));
    let div_x = (u_vfd.main_rect.x + u_vfd.main_rect.z + u_vfd.side_rect.x) * 0.5;
    let v_div = (1.0 - smoothstep(0.0, 0.9, abs(px - div_x))) * step(top_h, py) * step(py, th - bot_h);
    emit += rule_c * max(max(h_top, h_bot), v_div) * 0.50;

    var phos = eval_main_arena(px, py, u_vfd.main_rect, gate, view_i, punch)
        + eval_side_bay(px, py, u_vfd.side_rect, gate, groove_mode, surr_mode);

    // 8-char 14-segment header vacuum readout (dimmed to unlit glass on pure silence).
    let dr = u_vfd.hdr_digit_rect;
    let dx = px - dr.x; let dy = py - dr.y;
    if (dx >= 0.0 && dx < dr.z && dy >= 0.0 && dy < dr.w) {
        let cw = dr.z / 8.0;
        let ci = clamp(i32(floor(dx / max(cw, 1.0))), 0, 7);
        let cx = dx - f32(ci) * cw;
        let seg_m = eval_14seg_cell(vec2<f32>(cx, dy), cw, dr.w, read_digit(ci));
        let dot_mask = u32(round(u_vfd.tuner_info.y));
        let has_dot = ((dot_mask >> u32(ci)) & 1u) != 0u;
        let dot_r = clamp(cw * 0.068, 1.6, 5.5);
        let dot_m = select(0.0, 1.0 - smoothstep(dot_r * 0.65, dot_r * 1.15, length(vec2<f32>(cx - cw * 0.96, dy - dr.w * 0.84))), has_dot);
        let stby_d = srgb_to_hdr(vec3<f32>(0.036, 0.092, 0.090));
        let hot_d = select(phosphor_hdr(vec3<f32>(0.180, 0.968, 0.855), 1.48), phosphor_hdr(vec3<f32>(1.000, 0.285, 0.140), 1.68), muted);
        phos += mix(stby_d, hot_d, gate) * max(seg_m, dot_m);
    }

    // 1:1 native-DPI ink typography (strictly dimmed to dark glass on pure digital silence).
    let ink = load_ink(ix, iy);
    var ink_emit = vec3<f32>(0.0);
    if (ink > 0.01) {
        let aqua_hdr = phosphor_hdr(vec3<f32>(0.180, 0.968, 0.855), 1.08);
        let warm_hdr = phosphor_hdr(vec3<f32>(1.000, 0.500, 0.165), 1.24);
        let stby_ink = srgb_to_hdr(vec3<f32>(0.042, 0.098, 0.095));
        let b1 = u_vfd.stencil_boxes[1];
        let in_dbfb = px >= b1.x && px <= b1.z && py >= b1.y && py <= b1.w;
        let in_low_lbl = py < u_vfd.bi_amp_bars[1].y && px >= u_vfd.bi_amp_bars[1].x - 8.0 && px <= u_vfd.bi_amp_bars[1].z + 8.0 && py > top_h;
        let in_vol_mut = py < top_h && px > u_vfd.hdr_digit_rect.x + u_vfd.hdr_digit_rect.z && muted;
        ink_emit = mix(stby_ink, select(aqua_hdr, warm_hdr, in_dbfb || in_low_lbl || in_vol_mut), gate) * ink;
    }

    // Plane 3: Hex anode micro-mesh + ZnO phosphor grain + subtle glass vignette.
    let ghost_ink = load_ink(ix - 1, iy + 1);
    let mesh = mix(0.86, 1.00, smoothstep(0.03, 0.14, hex_mesh_edge_dist(vec2<f32>(px, py) * 0.28)));
    emit += ((phos + ink_emit) * mesh * zno_grain(px, py)
        + srgb_to_hdr(vec3<f32>(0.180, 0.968, 0.855)) * ghost_ink * 0.025 * gate) * dim_g;

    let vx = (px / max(tw, 1.0)) * 2.0 - 1.0;
    let vy = (py / max(th, 1.0)) * 2.0 - 1.0;
    emit *= (1.0 - 0.14 * clamp(vx * vx * 0.65 + vy * vy * 0.85, 0.0, 1.0));
    textureStore(t_out, vec2<i32>(ix, iy), vec4<f32>(max(emit, vec3<f32>(0.0)), 1.0));
}
