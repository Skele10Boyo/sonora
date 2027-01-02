// Bespoke Multi-Color Active Black Panel FL Compute Shader: 2000 Sony CDX-M600
// Pattern 0: 13-Band 3D Isometric FL Bars + 3-Arc Elevating DSO Soundstage Radar
// Pattern 1: Classic Ice-Blue/White/Amber/Crimson ABP Zoned Analyzer + L/R Ladders
// Pattern 2: 26x16 Fine Dot-Matrix RTA + Live Sharp-Q D-BASS Auto-Level Transfer Spline
// Strict silence gate: zero emission when signal_gate <= 1e-5 or py < dock_clear_y.

struct VfdCarSonyBlackPanelUniform {
    canvas: vec4<f32>,           // [tw, th, top_rule_y, bot_rule_y]
    dbass_meter_rect: vec4<f32>, // [x, y, w, h]
    motion_l_rect: vec4<f32>,    // [x, y, w, h]
    motion_r_rect: vec4<f32>,    // [x, y, w, h]
    rta_rect: vec4<f32>,         // [x, y, w, h]
    dso_rect: vec4<f32>,         // [x, y, w, h]
    ladder_l_rect: vec4<f32>,    // [x, y, w, h]
    ladder_r_rect: vec4<f32>,    // [x, y, w, h]
    dso_and_optics: vec4<f32>,   // [dso_cx, dso_cy, fl_brightness, signal_gate]
    panel_state: vec4<f32>,      // [abp_pattern, dbass_level, dso_stage, dock_clear_y]
    stereo_state: vec4<f32>,     // [meter_l, meter_r, stereo_width, motion_phase]
    dynamics: vec4<f32>,         // [punch, master_rms, rep_on, shuf_on]
    levels_13: array<vec4<f32>, 4>,
    peaks_13: array<vec4<f32>, 4>,
    dbass_curve_13: array<vec4<f32>, 4>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_abp: VfdCarSonyBlackPanelUniform;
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

fn fl_hdr(c: vec3<f32>, gain: f32) -> vec3<f32> {
    return vec3<f32>(srgb_ch_to_lin(c.r), srgb_ch_to_lin(c.g), srgb_ch_to_lin(c.b)) * gain;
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

fn interp_dbass(u_band: f32) -> f32 {
    let f = clamp(u_band, 0.0, 12.0);
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, 12);
    let t = smoothstep(0.0, 1.0, fract(f));
    return mix(read13(u_abp.dbass_curve_13, i0), read13(u_abp.dbass_curve_13, i1), t);
}

fn in_rect(px: f32, py: f32, r: vec4<f32>) -> bool {
    return px >= r.x && px < r.x + r.z && py >= r.y && py < r.y + r.w;
}

fn load_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn sony_zone_col(h: f32, classic_mode: bool) -> vec3<f32> {
    let ice = fl_hdr(vec3<f32>(0.078, 0.863, 1.000), 1.54);     // #14DCFF
    let em = fl_hdr(vec3<f32>(0.157, 1.000, 0.588), 1.58);      // #28FF96
    let wht = fl_hdr(vec3<f32>(0.910, 0.984, 1.000), 1.62);     // #E8FBFF
    let amb = fl_hdr(vec3<f32>(1.000, 0.769, 0.118), 1.84);     // #FFC41E
    let crim = fl_hdr(vec3<f32>(1.000, 0.161, 0.259), 2.02);    // #FF2942
    if (classic_mode) {
        if (h < 0.42) { return ice; }
        if (h < 0.72) { return wht; }
        if (h < 0.88) { return amb; }
        return crim;
    }
    if (h < 0.34) { return ice; }
    if (h < 0.62) { return em; }
    if (h < 0.82) { return amb; }
    return crim;
}

fn eval_motion_bar(px: f32, py: f32, r: vec4<f32>, phase: f32, energy: f32, right_side: bool) -> vec3<f32> {
    let ice = fl_hdr(vec3<f32>(0.078, 0.863, 1.000), 1.48);
    let em = fl_hdr(vec3<f32>(0.157, 1.000, 0.588), 1.48);
    let crim = fl_hdr(vec3<f32>(1.000, 0.161, 0.259), 1.85);
    let ux = (px - r.x) / max(r.z, 1.0);
    let uy = (py - r.y) / max(r.w, 1.0);
    if (ux < 0.14 || ux > 0.86) { return vec3<f32>(0.0); }
    let cells = 18.0;
    let cy_f = fract(uy * cells);
    if (cy_f < 0.18 || cy_f > 0.82) { return vec3<f32>(0.0); }
    let row_i = floor(uy * cells) / cells;
    let dir = select(1.0, -1.0, right_side);
    let wave = 0.5 + 0.5 * sin((row_i * 2.4 + phase * dir) * 6.28318);
    let pulse_m = smoothstep(0.32, 0.90, wave * (0.45 + 0.72 * clamp(energy, 0.0, 1.0)));
    let tint = mix(ice, mix(em, crim, smoothstep(0.65, 1.0, wave)), wave * 0.85);
    return tint * (0.045 + 0.95 * pulse_m);
}

fn eval_dbass_steps(px: f32, py: f32, r: vec4<f32>, dbass_lv: i32) -> vec3<f32> {
    let em = fl_hdr(vec3<f32>(0.157, 1.000, 0.588), 1.56);
    let amb = fl_hdr(vec3<f32>(1.000, 0.769, 0.118), 1.80);
    let crim = fl_hdr(vec3<f32>(1.000, 0.161, 0.259), 1.98);
    let lx = (px - r.x) / max(r.z, 1.0);
    let ly = 1.0 - (py - r.y) / max(r.w, 1.0);
    let slot = i32(clamp(floor(lx * 3.0), 0.0, 2.0));
    let fx = fract(lx * 3.0);
    if (fx < 0.12 || fx > 0.88) { return vec3<f32>(0.0); }
    let bar_h = 0.42 + f32(slot) * 0.28;
    if (ly < 0.04 || ly > bar_h) { return vec3<f32>(0.0); }
    let step_c = select(em, select(amb, crim, slot == 2), slot >= 1);
    let is_on = slot < dbass_lv;
    return step_c * select(0.02, 1.18, is_on);
}

fn eval_ladder(px: f32, py: f32, r: vec4<f32>, lvl: f32) -> vec3<f32> {
    let ux = (px - r.x) / max(r.z, 1.0);
    let uy = 1.0 - (py - r.y) / max(r.w, 1.0);
    if (ux < 0.14 || ux > 0.86) { return vec3<f32>(0.0); }
    let segs = 16.0;
    let sf = fract(uy * segs);
    if (sf < 0.18 || sf > 0.84) { return vec3<f32>(0.0); }
    let thr = (floor(uy * segs) + 0.5) / segs;
    let tint = sony_zone_col(thr, true);
    let lit = lvl > 0.015 && thr <= clamp(lvl, 0.0, 0.98);
    return tint * select(0.04, 1.16, lit);
}

fn eval_rta_bars13(px: f32, py: f32, r: vec4<f32>, iso_3d: bool) -> vec3<f32> {
    let crim = fl_hdr(vec3<f32>(1.000, 0.161, 0.259), 2.12);
    let ux = clamp((px - r.x) / max(r.z, 1.0), 0.0, 0.9999);
    let uy = clamp(1.0 - (py - r.y) / max(r.w, 1.0), 0.0, 1.0);
    let bi = clamp(i32(floor(ux * 13.0)), 0, 12);
    let bx = fract(ux * 13.0);
    let lv = clamp(read13(u_abp.levels_13, bi), 0.0, 0.97);
    let pk = clamp(max(read13(u_abp.peaks_13, bi), lv), 0.0, 0.99);
    let segs = 14.0;
    let seg_i = floor(uy * segs);
    let seg_f = fract(uy * segs);
    let seg_thr = (seg_i + 0.5) / segs;
    let pk_i = floor(clamp(pk, 0.0, 0.999) * segs);

    if (iso_3d) {
        let in_front = bx > 0.09 && bx < 0.72;
        let in_side = bx >= 0.72 && bx < 0.87;
        if (in_front && seg_f > 0.16 && seg_f < 0.86) {
            if (pk > 0.025 && seg_i == pk_i) { return crim * 1.18; }
            if (lv > 0.015 && seg_thr <= lv) {
                let bevel = select(1.0, 1.32, seg_f > 0.68);
                return sony_zone_col(seg_thr, false) * bevel;
            }
            return sony_zone_col(seg_thr, false) * 0.028;
        }
        if (in_side) {
            let side_t = (bx - 0.72) / 0.15;
            let uy_iso = uy - side_t * 0.042;
            let iso_f = fract(uy_iso * segs);
            let iso_thr = (floor(uy_iso * segs) + 0.5) / segs;
            if (uy_iso >= 0.0 && iso_f > 0.16 && iso_f < 0.86 && lv > 0.015 && iso_thr <= lv) {
                return sony_zone_col(iso_thr, false) * 0.50;
            }
        }
        return vec3<f32>(0.0);
    }

    if (bx > 0.10 && bx < 0.90 && seg_f > 0.16 && seg_f < 0.86) {
        if (pk > 0.025 && seg_i == pk_i) { return crim * 1.18; }
        if (lv > 0.015 && seg_thr <= lv) {
            let cap = select(1.0, 1.24, seg_f > 0.68);
            return sony_zone_col(seg_thr, true) * cap;
        }
        return sony_zone_col(seg_thr, true) * 0.026;
    }
    return vec3<f32>(0.0);
}

fn eval_dso_radar(px: f32, py: f32, r: vec4<f32>, dso_stage: i32) -> vec3<f32> {
    let ice = fl_hdr(vec3<f32>(0.078, 0.863, 1.000), 1.54);
    let em = fl_hdr(vec3<f32>(0.157, 1.000, 0.588), 1.58);
    let amb = fl_hdr(vec3<f32>(1.000, 0.769, 0.118), 1.84);
    let crim = fl_hdr(vec3<f32>(1.000, 0.161, 0.259), 2.02);

    let cx = u_abp.dso_and_optics.x;
    let cy = u_abp.dso_and_optics.y;
    let width_f = clamp(u_abp.stereo_state.z, 0.45, 1.40);
    let phase = u_abp.stereo_state.w;
    let punch = clamp(u_abp.dynamics.x, 0.0, 1.0);
    let max_rad = min(r.z * 0.46, r.w * 0.76);
    var emit = vec3<f32>(0.0);

    // Horizon baseline under elevating soundstage arcs.
    if (abs(py - cy) < max(r.w * 0.010, 1.2) && abs(px - cx) < r.z * 0.44) {
        emit += em * 0.78;
    }

    let dx = (px - cx) / (0.96 + 0.14 * width_f);
    let dy = cy - py;
    if (dy > 0.0) {
        let rad = length(vec2<f32>(dx, dy));
        let lift_scale = 0.72 + f32(dso_stage) * 0.13;
        let pulse = (0.5 + 0.5 * sin(phase * 6.28318)) * 0.055 * (0.4 + 0.6 * punch);
        for (var k = 0; k < 3; k = k + 1) {
            let arc_r = max_rad * (0.34 + f32(k) * 0.29) * lift_scale + max_rad * pulse;
            let ad = abs(rad - arc_r);
            if (ad < max(r.w * 0.024, 2.4)) {
                let arc_lit = k < dso_stage;
                let arc_c = select(em, select(ice, crim, k == 2), k >= 1);
                let g_val = exp(-sq(ad / max(r.w * 0.0085, 0.95)));
                emit = max(emit, arc_c * g_val * select(0.032, 1.30 - f32(k) * 0.08, arc_lit));
            }
        }
        // Elevating virtual dashboard soundstage apex beacon.
        let apex_y = max_rad * (0.28 + 0.22 * f32(dso_stage) + 0.10 * punch);
        let apex_d = length(vec2<f32>(dx, dy - apex_y));
        let apex_r = max(r.w * 0.036, 3.6);
        if (apex_d < apex_r) {
            let k_apex = exp(-sq(apex_d / max(apex_r * 0.52, 1.8)));
            emit = max(emit, amb * k_apex * select(0.035, 1.42, dso_stage > 0));
        }
    }
    return emit;
}

fn eval_matrix_dbass(px: f32, py: f32, r: vec4<f32>) -> vec3<f32> {
    let ice = fl_hdr(vec3<f32>(0.078, 0.863, 1.000), 1.50);
    let em = fl_hdr(vec3<f32>(0.157, 1.000, 0.588), 1.52);
    let amb = fl_hdr(vec3<f32>(1.000, 0.769, 0.118), 1.88);
    let crim = fl_hdr(vec3<f32>(1.000, 0.161, 0.259), 2.08);
    let ux = clamp((px - r.x) / max(r.z, 1.0), 0.0, 0.9999);
    let uy = clamp(1.0 - (py - r.y) / max(r.w, 1.0), 0.0, 1.0);
    let cols = 26.0;
    let rows = 16.0;
    let cx_f = ux * cols;
    let ry_f = uy * rows;
    let ci = clamp(i32(floor(cx_f)), 0, 25);
    let ri = clamp(i32(floor(ry_f)), 0, 15);
    let bi = ci / 2;
    let lv = clamp(read13(u_abp.levels_13, bi), 0.0, 0.97);
    let pk = clamp(max(read13(u_abp.peaks_13, bi), lv), 0.0, 0.99);
    let sub_bias = select(0.95, 1.03, (ci & 1) == 0);
    let eff_lv = clamp(lv * sub_bias, 0.0, 0.98);
    let d_dot = length((vec2<f32>(fract(cx_f), fract(ry_f)) - vec2<f32>(0.5)) * vec2<f32>(1.0, 0.92));
    let dot_m = 1.0 - smoothstep(0.28, 0.42, d_dot);
    let thr = (f32(ri) + 0.5) / rows;
    let pk_ri = i32(floor(clamp(pk, 0.0, 0.999) * rows));
    var emit = vec3<f32>(0.0);
    if (dot_m > 0.01) {
        if (pk > 0.025 && ri == pk_ri) {
            emit += crim * dot_m * 1.16;
        } else if (eff_lv > 0.015 && thr <= eff_lv) {
            emit += sony_zone_col(thr, false) * dot_m;
        } else {
            emit += mix(ice, em, thr) * dot_m * 0.036;
        }
    }
    // 0 dB horizon reference & glowing sharp-Q D-BASS auto-level contour spline.
    let mid_y = r.y + r.w * 0.62;
    if (abs(py - mid_y) < 0.85) {
        emit += ice * 0.16;
    }
    let u_band = ux * 13.0 - 0.5;
    let db_v = clamp(interp_dbass(u_band), -0.95, 0.95);
    let sp_y = mid_y - db_v * r.w * 0.46;
    let sp_glow = exp(-sq((py - sp_y) / max(r.w * 0.020, 1.4)));
    emit += mix(amb, crim, smoothstep(0.45, 0.95, db_v)) * sp_glow * 1.24;
    let bk = clamp(i32(round(u_band)), 0, 12);
    let kx = r.x + ((f32(bk) + 0.5) / 13.0) * r.z;
    let ky = mid_y - clamp(read13(u_abp.dbass_curve_13, bk), -0.95, 0.95) * r.w * 0.46;
    let kd = length(vec2<f32>(px - kx, py - ky));
    if (kd < max(r.w * 0.055, 3.8)) {
        emit += amb * exp(-sq(kd / max(r.w * 0.022, 1.5))) * 1.32;
    }
    return emit;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let gate = clamp(safe_fin(u_abp.dso_and_optics.w), 0.0, 1.0);
    let dock_y = safe_fin(u_abp.panel_state.w);
    if (gate <= 1.0e-5 || py < dock_y) {
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(0.0, 0.0, 0.0, 1.0));
        return;
    }

    let tw = max(u_abp.canvas.x, 1.0);
    let top_rule = u_abp.canvas.z;
    let bot_rule = u_abp.canvas.w;
    let lum_s = clamp(safe_fin(u_abp.dso_and_optics.z), 0.55, 1.35);
    let pat_i = i32(round(u_abp.panel_state.x));
    let dbass_lv = i32(round(u_abp.panel_state.y));
    let dso_stage = i32(round(u_abp.panel_state.z));
    let ice = fl_hdr(vec3<f32>(0.078, 0.863, 1.000), 1.52);
    let amb = fl_hdr(vec3<f32>(1.000, 0.769, 0.118), 1.78);

    // Pure pitch-obsidian Active Black Panel substrate (zeroed strictly by gate).
    var col = vec3<f32>(0.0008, 0.0014, 0.0024) * gate;
    if (abs(py - top_rule) < 0.80 || abs(py - bot_rule) < 0.80) {
        let edge_f = smoothstep(4.0, 24.0, px) * smoothstep(tw - 4.0, tw - 24.0, px);
        col += ice * 0.28 * edge_f * lum_s * gate;
    }
    if (in_rect(px, py, u_abp.dbass_meter_rect)) {
        col += eval_dbass_steps(px, py, u_abp.dbass_meter_rect, dbass_lv) * lum_s * gate;
    }
    if (in_rect(px, py, u_abp.motion_l_rect)) {
        col += eval_motion_bar(px, py, u_abp.motion_l_rect, u_abp.stereo_state.w, u_abp.stereo_state.x, false) * lum_s * gate;
    } else if (in_rect(px, py, u_abp.motion_r_rect)) {
        col += eval_motion_bar(px, py, u_abp.motion_r_rect, u_abp.stereo_state.w, u_abp.stereo_state.y, true) * lum_s * gate;
    }

    if (pat_i == 0) {
        if (in_rect(px, py, u_abp.rta_rect)) {
            col += eval_rta_bars13(px, py, u_abp.rta_rect, true) * lum_s * gate;
        } else if (in_rect(px, py, u_abp.dso_rect)) {
            col += eval_dso_radar(px, py, u_abp.dso_rect, dso_stage) * lum_s * gate;
        }
    } else if (pat_i == 1) {
        if (in_rect(px, py, u_abp.rta_rect)) {
            col += eval_rta_bars13(px, py, u_abp.rta_rect, false) * lum_s * gate;
        } else if (in_rect(px, py, u_abp.ladder_l_rect)) {
            col += eval_ladder(px, py, u_abp.ladder_l_rect, u_abp.stereo_state.x) * lum_s * gate;
        } else if (in_rect(px, py, u_abp.ladder_r_rect)) {
            col += eval_ladder(px, py, u_abp.ladder_r_rect, u_abp.stereo_state.y) * lum_s * gate;
        }
    } else if (in_rect(px, py, u_abp.rta_rect)) {
        col += eval_matrix_dbass(px, py, u_abp.rta_rect) * lum_s * gate;
    }

    let ink = load_ink(i32(gid.x), i32(gid.y));
    if (ink > 0.01) {
        let is_top_right = py < top_rule && px > tw * 0.45;
        let ink_tint = select(ice * 1.12, amb * 1.10, is_top_right);
        col = mix(col, ink_tint * lum_s, ink * 0.94);
    }

    // Fine FL anode dot-pitch micro-mesh.
    let mesh_m = select(1.0, 0.85, (gid.x & 3u) == 0u || (gid.y & 3u) == 0u);
    col *= mesh_m * gate;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(12.0)), 1.0));
}
