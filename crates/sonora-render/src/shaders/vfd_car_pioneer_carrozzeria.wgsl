// Bespoke Panoramic 15-Band 3D-Beveled OEL/VFD + Mirrored Perspective Stage-Floor Theater Shader
// 2001 Pioneer Carrozzeria FH-P999MDR (JDM 2-DIN MDLP/CD/DSP Main Unit)
// Compiled with GROUP0_WGSL_HEADER prepended.
// Strict silence gate: zero emission when signal_gate <= 1e-5 or py < dock_clear_y.
// Note: Zero WGSL reserved or banned identifiers.

struct CarrozzeriaFhp999VfdUniform {
    canvas: vec4<f32>,           // [tw, th, top_rule_y, bot_rule_y]
    stage_rect: vec4<f32>,       // [x, y, w, h]
    l_ladder_rect: vec4<f32>,    // [x, y, w, h]
    r_ladder_rect: vec4<f32>,    // [x, y, w, h]
    horiz_and_optics: vec4<f32>, // [horizon_y, oel_dimmer, signal_gate, dock_clear_y]
    panel_state: vec4<f32>,      // [theater_mode, sfc_mode, vu_l, vu_r]
    dynamics: vec4<f32>,         // [punch, phase_t, auto_eq_01, att_01]
    levels_mid_16: array<vec4<f32>, 4>,
    levels_l_16: array<vec4<f32>, 4>,
    levels_r_16: array<vec4<f32>, 4>,
    peaks_16: array<vec4<f32>, 4>,
    sfc_16: array<vec4<f32>, 4>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: CarrozzeriaFhp999VfdUniform;
@group(1) @binding(2) var t_ink: texture_2d<f32>;

const NUM_BANDS: i32 = 15;
const LADDER_SEGS: f32 = 14.0;

fn sq(x: f32) -> f32 { return x * x; }

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn phosphor_hdr(c: vec3<f32>, gain: f32) -> vec3<f32> {
    return vec3<f32>(srgb_ch_to_lin(c.r), srgb_ch_to_lin(c.g), srgb_ch_to_lin(c.b)) * gain;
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

fn sample_sfc(u_band: f32) -> f32 {
    let f = clamp(u_band, 0.0, f32(NUM_BANDS - 1));
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, NUM_BANDS - 1);
    let t = smoothstep(0.0, 1.0, fract(f));
    return mix(read15(u_vfd.sfc_16, i0), read15(u_vfd.sfc_16, i1), t);
}

fn load_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn in_rect(px: f32, py: f32, r: vec4<f32>) -> bool {
    return px >= r.x && px < r.x + r.z && py >= r.y && py < r.y + r.w;
}

fn eval_ladder(px: f32, py: f32, r: vec4<f32>, level: f32, gate: f32, lum_s: f32) -> vec3<f32> {
    if (!in_rect(px, py, r)) { return vec3<f32>(0.0); }
    let cyan_lo = phosphor_hdr(vec3<f32>(0.180, 0.722, 1.000), 1.45);
    let cyan_hi = phosphor_hdr(vec3<f32>(0.549, 0.965, 1.000), 1.65);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.659, 0.161), 1.95);
    let bx = (px - r.x) / max(r.z, 1.0);
    let vy = clamp(1.0 - (py - r.y) / max(r.w, 1.0), 0.0, 1.0);
    let seg_f = fract(vy * LADDER_SEGS);
    let seg_thr = (floor(vy * LADDER_SEGS) + 0.5) / LADDER_SEGS;
    if (bx > 0.12 && bx < 0.88 && seg_f > 0.18 && seg_f < 0.84) {
        let dim_c = mix(cyan_lo, amber, smoothstep(0.68, 0.92, seg_thr)) * 0.06;
        let lit = seg_thr <= clamp(level, 0.0, 1.0) && level > 0.015;
        let lit_c = select(
            mix(cyan_lo, cyan_hi, seg_thr) * (1.15 + 0.35 * seg_thr),
            amber * (1.28 + 0.35 * seg_thr),
            seg_thr > 0.72,
        );
        return select(dim_c, lit_c, lit) * lum_s * gate;
    }
    return vec3<f32>(0.0);
}

fn eval_upper_stage(
    px: f32,
    py: f32,
    sr: vec4<f32>,
    horizon_y: f32,
    mode_i: i32,
    gate: f32,
    lum_s: f32,
    punch: f32,
) -> vec3<f32> {
    let cyan_lo = phosphor_hdr(vec3<f32>(0.180, 0.722, 1.000), 1.48); // #2EB8FF
    let cyan_hi = phosphor_hdr(vec3<f32>(0.549, 0.965, 1.000), 1.65); // #8CF6FF
    let spec_w = phosphor_hdr(vec3<f32>(0.847, 0.988, 1.000), 1.80);  // #D8FCFF
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.659, 0.161), 1.92);   // #FFA829
    let gold_pk = phosphor_hdr(vec3<f32>(1.000, 0.820, 0.400), 2.10); // #FFD166

    let stage_h = max(horizon_y - sr.y, 1.0);
    let lx = clamp((px - sr.x) / max(sr.z, 1.0), 0.0, 0.9999);
    let ny = clamp((horizon_y - py) / stage_h, 0.0, 1.0);
    let bi_f = floor(lx * f32(NUM_BANDS));
    let bi = clamp(i32(bi_f), 0, NUM_BANDS - 1);
    let bx = fract(lx * f32(NUM_BANDS));

    var emit = vec3<f32>(0.0);
    // Etched horizontal dB graticules (strictly gated by signal_gate).
    let ref_y = abs(fract(ny * 3.0) - 0.5);
    if (ref_y < 0.015) {
        emit += cyan_lo * 0.055 * gate * lum_s;
    }

    let lv_m = clamp(read15(u_vfd.levels_mid_16, bi), 0.0, 0.96) * gate;
    let lv_l = clamp(read15(u_vfd.levels_l_16, bi), 0.0, 0.96) * gate;
    let lv_r = clamp(read15(u_vfd.levels_r_16, bi), 0.0, 0.96) * gate;
    let pk = clamp(max(read15(u_vfd.peaks_16, bi), max(lv_m, 0.5 * (lv_l + lv_r))), 0.0, 0.98) * gate;
    let backdrop_gain = select(1.0, 0.78, mode_i == 2);

    if (mode_i == 1) {
        // Mode 1: Dual-Slope Prism RTA (24-segment dual-column L/R prism bars).
        let segs = 24.0;
        let seg_f = fract(ny * segs);
        let seg_thr = (floor(ny * segs) + 0.5) / segs;
        if (seg_f > 0.16 && seg_f < 0.86) {
            let in_l = bx > 0.09 && bx < 0.46;
            let in_r = bx > 0.54 && bx < 0.91;
            if (in_l || in_r) {
                let lv = select(lv_r, lv_l, in_l);
                let u_sub = select((bx - 0.54) / 0.37, (bx - 0.09) / 0.37, in_l);
                let prism = 1.0 - abs(u_sub * 2.0 - 1.0) * 0.38;
                let lit = seg_thr <= lv && lv > 0.015;
                let is_pk = pk > 0.035 && abs(seg_thr - pk) < (0.55 / segs);
                let bar_c = mix(mix(cyan_lo, cyan_hi, seg_thr), amber, smoothstep(0.62, 0.88, seg_thr));
                var c = bar_c * 0.045;
                if (lit) {
                    c = bar_c * (1.18 + 0.36 * seg_thr) * prism;
                    if (abs(u_sub - 0.5) < 0.14) {
                        c += spec_w * 0.24 * seg_thr;
                    }
                }
                if (is_pk) {
                    c = gold_pk * (1.10 + 0.18 * punch);
                }
                emit = max(emit, c * lum_s);
            }
        }
    } else {
        // Mode 0 & Mode 2: 15-Band 3D-Beveled Theater Pillars (20 micro-cells per column).
        let segs = 20.0;
        let seg_f = fract(ny * segs);
        let seg_thr = (floor(ny * segs) + 0.5) / segs;
        if (seg_f > 0.16 && seg_f < 0.86) {
            let in_front = bx > 0.10 && bx < 0.76;
            let in_bevel = bx >= 0.76 && bx < 0.90;
            if (in_front) {
                let lit = seg_thr <= lv_m && lv_m > 0.015;
                let is_pk = pk > 0.035 && abs(seg_thr - pk) < (0.55 / segs);
                let bar_c = mix(mix(cyan_lo, cyan_hi, seg_thr), amber, smoothstep(0.60, 0.86, seg_thr));
                var c = bar_c * 0.048 * backdrop_gain;
                if (lit) {
                    c = bar_c * (1.18 + 0.42 * seg_thr) * backdrop_gain;
                    if (seg_f > 0.72) {
                        c += spec_w * 0.34 * backdrop_gain;
                    }
                }
                if (is_pk) {
                    c = gold_pk * (1.14 + 0.16 * punch);
                }
                emit = max(emit, c * lum_s);
            } else if (in_bevel && seg_thr <= lv_m && lv_m > 0.015) {
                let bev_c = mix(cyan_lo, amber, smoothstep(0.66, 0.90, seg_thr));
                emit = max(emit, bev_c * (0.52 + 0.22 * seg_thr) * backdrop_gain * lum_s);
            }
        }
    }

    // Mode 2 foreground: prominent 15-knot SFC acoustic transfer spline + glowing gold-amber pips.
    if (mode_i == 2) {
        let u_band = lx * f32(NUM_BANDS) - 0.5;
        let sfc_v = clamp(0.48 + sample_sfc(u_band) * 0.36, 0.08, 0.92);
        let d_curve = abs(ny - sfc_v);
        let line_w = max(0.016, 2.0 / stage_h);
        let ribbon = exp(-sq(d_curve / (line_w * 2.8))) * 0.36;
        let core = 1.0 - smoothstep(line_w * 0.45, line_w * 1.15, d_curve);
        let knot_y = sr.y + (1.0 - clamp(0.48 + read15(u_vfd.sfc_16, bi) * 0.36, 0.08, 0.92)) * stage_h;
        let knot_x = sr.x + (bi_f + 0.5) * (sr.z / f32(NUM_BANDS));
        let d_knot = length(vec2<f32>(px - knot_x, py - knot_y));
        let r_knot = clamp(min(sr.z / f32(NUM_BANDS) * 0.14, stage_h * 0.06), 2.2, 10.0);
        let knot_m = 1.0 - smoothstep(r_knot * 0.55, r_knot * 1.05, d_knot);
        let spline_c = mix(cyan_hi, amber, 0.62);
        emit += (spline_c * ribbon + gold_pk * (core * 1.12 * (1.0 - knot_m) + knot_m * 1.32)) * lum_s * gate;
    }

    return emit;
}

fn eval_floor_reflection(
    px: f32,
    py: f32,
    sr: vec4<f32>,
    horizon_y: f32,
    mode_i: i32,
    gate: f32,
    lum_s: f32,
    phase_t: f32,
) -> vec3<f32> {
    let cyan_lo = phosphor_hdr(vec3<f32>(0.180, 0.722, 1.000), 1.42);
    let cyan_hi = phosphor_hdr(vec3<f32>(0.549, 0.965, 1.000), 1.56);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.659, 0.161), 1.82);
    let gold_pk = phosphor_hdr(vec3<f32>(1.000, 0.820, 0.400), 1.92);

    let floor_bot = sr.y + sr.w;
    let floor_h = max(floor_bot - horizon_y, 1.0);
    let ry = clamp((py - horizon_y) / floor_h, 0.0, 1.0);
    let lx = (px - sr.x) / max(sr.z, 1.0);
    let spread = 1.0 + ry * 0.24;
    let px_persp = ((lx - 0.5) / spread) + 0.5;
    let shimmer = 0.90 + 0.10 * sin(ry * 26.0 + phase_t);

    var emit = vec3<f32>(0.0);
    // Perspective foreshortened stage grid fanning from stage center.
    let grid_y = abs(fract(sqrt(ry + 0.025) * 4.5) - 0.5);
    let grid_x = abs(fract(((lx - 0.5) / (0.62 + ry * 1.18)) * 10.0 + 0.5) - 0.5);
    if (grid_y < 0.026 || grid_x < 0.020) {
        emit += cyan_lo * (0.20 * (1.0 - ry * 0.50)) * gate * lum_s;
    }

    if (px_persp >= 0.0 && px_persp < 1.0) {
        let bi_f = floor(px_persp * f32(NUM_BANDS));
        let bi = clamp(i32(bi_f), 0, NUM_BANDS - 1);
        let bx = fract(px_persp * f32(NUM_BANDS));
        let lv_m = clamp(read15(u_vfd.levels_mid_16, bi), 0.0, 0.96) * gate;
        let lv_l = clamp(read15(u_vfd.levels_l_16, bi), 0.0, 0.96) * gate;
        let lv_r = clamp(read15(u_vfd.levels_r_16, bi), 0.0, 0.96) * gate;
        let pk = clamp(max(read15(u_vfd.peaks_16, bi), lv_m), 0.0, 0.98) * gate;
        let segs_r = 12.0;
        let seg_f = fract(ry * segs_r);
        let seg_thr = (floor(ry * segs_r) + 0.5) / segs_r;
        let fade = (1.0 - ry * 0.56) * shimmer;

        if (seg_f > 0.18 && seg_f < 0.84) {
            if (mode_i == 1) {
                let in_l = bx > 0.09 && bx < 0.46;
                let in_r = bx > 0.54 && bx < 0.91;
                let lv = select(lv_r, lv_l, in_l);
                if ((in_l || in_r) && seg_thr <= lv * 0.94 && lv > 0.015) {
                    let rt = mix(cyan_lo, amber, smoothstep(0.55, 0.88, seg_thr));
                    emit = max(emit, rt * (0.98 * fade + 0.12) * lum_s);
                } else if ((in_l || in_r) && pk > 0.04 && abs(seg_thr - pk * 0.94) < (0.52 / segs_r)) {
                    emit = max(emit, gold_pk * (0.72 * fade) * lum_s);
                }
            } else if (bx > 0.11 && bx < 0.85) {
                if (seg_thr <= lv_m * 0.94 && lv_m > 0.015) {
                    let rt = mix(cyan_lo, amber, smoothstep(0.52, 0.88, seg_thr));
                    emit = max(emit, rt * (1.05 * fade + 0.12) * lum_s);
                } else if (pk > 0.04 && abs(seg_thr - pk * 0.94) < (0.52 / segs_r)) {
                    emit = max(emit, gold_pk * (0.78 * fade) * lum_s);
                }
            }
        }
    }

    // Mode 2 stereo floor vector aura.
    if (mode_i == 2 && px_persp >= 0.0 && px_persp < 1.0) {
        let diff_lr = abs(read15(u_vfd.levels_l_16, i32(px_persp * 15.0)) - read15(u_vfd.levels_r_16, i32(px_persp * 15.0)));
        let aura = exp(-sq((ry - 0.36) / 0.28)) * (0.14 + 0.55 * diff_lr) * gate;
        emit += cyan_hi * aura * lum_s;
    }

    // Subtle 15-knot illuminated SFC acoustic contour spline reflected across the stage floor.
    if (lx >= 0.0 && lx <= 1.0) {
        let u_band = lx * f32(NUM_BANDS) - 0.5;
        let cv = 0.52 - sample_sfc(u_band) * 0.36;
        let d_cv = abs(ry - cv);
        let glow = exp(-sq(d_cv * 34.0)) * 0.46;
        let core = 1.0 - smoothstep(0.010, 0.024, d_cv);
        emit += amber * (glow + core * 0.52) * (0.85 + select(0.0, 0.40, mode_i == 2)) * gate * lum_s;
    }

    return emit;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let fw = max(f32(dims.x), 1.0);
    let fh = max(f32(dims.y), 1.0);
    let signal_gate = clamp(safe_fin(u_vfd.horiz_and_optics.z), 0.0, 1.0);
    let dock_clear_y = safe_fin(u_vfd.horiz_and_optics.w);

    if (signal_gate <= 1.0e-5 || py < dock_clear_y) {
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(0.0, 0.0, 0.0, 1.0));
        return;
    }

    let lum_s = clamp(safe_fin(u_vfd.horiz_and_optics.y), 0.55, 1.35) * select(1.0, 0.42, u_vfd.dynamics.w > 0.5);
    let mode_i = i32(round(safe_fin(u_vfd.panel_state.x)));
    let horizon_y = safe_fin(u_vfd.horiz_and_optics.x);
    let top_rule_y = safe_fin(u_vfd.canvas.z);
    let bot_rule_y = safe_fin(u_vfd.canvas.w);
    let sr = u_vfd.stage_rect;
    let punch = clamp(safe_fin(u_vfd.dynamics.x), 0.0, 1.0);
    let phase_t = safe_fin(u_vfd.dynamics.y);

    let uv = vec2<f32>(px / fw, py / fh);
    let cyan_hi = phosphor_hdr(vec3<f32>(0.549, 0.965, 1.000), 1.48);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.659, 0.161), 1.65);

    // Deep obsidian-sapphire vacuum glass + faint heater filaments (all scaled by signal_gate).
    var col = vec3<f32>(0.0018, 0.0052, 0.0110) * signal_gate;
    let fil_col = vec3<f32>(0.68, 0.30, 0.10);
    let fil = fil_col * (
        exp(-sq((uv.y - 0.22) * 180.0))
        + exp(-sq((uv.y - 0.52) * 180.0))
        + exp(-sq((uv.y - 0.80) * 180.0))
    ) * 0.022 * signal_gate;

    // Top & bottom hairline rules.
    if ((abs(py - top_rule_y) < 0.85 || abs(py - bot_rule_y) < 0.85) && px >= u_vfd.l_ladder_rect.x && px <= u_vfd.r_ladder_rect.x + u_vfd.r_ladder_rect.z) {
        col += cyan_hi * 0.26 * lum_s * signal_gate;
    }

    // Left & right 14-segment stereo L/R edge ladders.
    col += eval_ladder(px, py, u_vfd.l_ladder_rect, safe_fin(u_vfd.panel_state.z), signal_gate, lum_s);
    col += eval_ladder(px, py, u_vfd.r_ladder_rect, safe_fin(u_vfd.panel_state.w), signal_gate, lum_s);

    // Panoramic 15-band upper theater stage + lower mirrored perspective stage floor.
    if (in_rect(px, py, sr)) {
        if (py <= horizon_y) {
            col += eval_upper_stage(px, py, sr, horizon_y, mode_i, signal_gate, lum_s, punch);
        } else {
            col += eval_floor_reflection(px, py, sr, horizon_y, mode_i, signal_gate, lum_s, phase_t);
        }
    }

    // Crisp luminous horizon rail spanning the stage width.
    if (abs(py - horizon_y) < 1.35 && px >= sr.x - 10.0 && px <= sr.x + sr.z + 10.0) {
        col += cyan_hi * (0.72 + 0.26 * punch) * lum_s * signal_gate;
    }

    // Subtle hexagonal anode micro-mesh attenuation.
    let hx = (gid.x + (gid.y & 2u)) & 3u;
    let hy = gid.y & 3u;
    let mesh = select(1.0, 0.90, hx == 0u || hy == 0u);
    col = col * mesh + fil;

    // Crisp R8Unorm HUD vector ink overlay (warm amber tint on [SFC: ...] header zone).
    let ink = load_ink(i32(gid.x), i32(gid.y));
    if (ink > 0.01) {
        let in_top_right = py < top_rule_y && px > fw * 0.42;
        let ink_col = select(cyan_hi * 0.92, amber * 1.05, in_top_right);
        col = mix(col, ink_col * lum_s * signal_gate, ink * 0.96);
    }

    let out_rgb = clamp(col * signal_gate, vec3<f32>(0.0), vec3<f32>(16.0));
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(out_rgb, 1.0));
}
