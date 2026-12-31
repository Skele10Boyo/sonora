// 1:1 native-DPI mastering console view for ITU-R BS.1770-4 / EBU R128 Loudness & 4x True-Peak.
// Single draw call (`dc = 1, tris = 2`) directly into the bay's Rgba16Float HDR target.

struct LoudnessViewUniform {
    // [vp_w, vp_h, top_inset_px, all_cold_flag]
    viewport: vec4<f32>,
    // [x, y, w, h] upper scrolling 4x True-Peak dBTP ceiling ribbon
    tp_rect: vec4<f32>,
    // [x, y, w, h] lower scrolling M/S/I/PLR loudness timeline
    lu_rect: vec4<f32>,
    // [x, y, w, h] right-edge 64-bin loudness distribution histogram
    dist_rect: vec4<f32>,
    // [x, y, w, h] segmented M / S / TP-L / TP-R bargraph trio + LRA bracket
    bar_rect: vec4<f32>,
    // [x, y, w, h] dynamic zero-alloc metrology readout deck (R8Unorm)
    deck_rect: vec4<f32>,
    // [head_pos_f, history_cols_f, palette_mode_f, relative_scale_f]
    params: vec4<f32>,
    // [tgt_lufs, ceil_dbtp, history_window_sec, is_silent_f]
    target_cfg: vec4<f32>,
    // [isp_warn_01, isp_clip_01, lra_lu, plr_lu]
    alerts: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u_view: LoudnessViewUniform;
@group(0) @binding(1) var t_history: texture_2d<f32>;
@group(0) @binding(2) var t_dist: texture_2d<f32>;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var t_deck: texture_2d<f32>;
@group(0) @binding(5) var s_linear: sampler;

const LU_FLOOR: f32 = -70.0;
const TP_FLOOR: f32 = -120.0;
const TP_VIEW_MIN: f32 = -24.0;
const TP_VIEW_MAX: f32 = 4.0;
const BAR_TP_MIN: f32 = -48.0;
const BAR_TP_MAX: f32 = 4.0;

struct VsOut {
    @builtin(position) pos: vec4<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0),
        vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, 1.0), vec2<f32>(-1.0, 1.0),
    );
    var out: VsOut;
    out.pos = vec4<f32>(corners[vid], 0.0, 1.0);
    return out;
}

fn hash12(p: vec2<f32>) -> f32 {
    let p3 = fract(vec3<f32>(p.xyx) * 0.1031);
    let q = p3 + dot(p3, p3.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
fn sd_rounded_box(p: vec2<f32>, half_ext: vec2<f32>, r: f32) -> f32 {
    let d = abs(p) - half_ext + vec2<f32>(r);
    return length(max(d, vec2<f32>(0.0))) + min(max(d.x, d.y), 0.0) - r;
}
fn in_rect(px: vec2<f32>, r: vec4<f32>) -> bool {
    return px.x >= r.x && px.x < r.x + r.z && px.y >= r.y && px.y < r.y + r.w;
}
fn lu_bounds() -> vec2<f32> {
    let tgt = u_view.target_cfg.x;
    return select(vec2<f32>(-60.0, 3.0), vec2<f32>(tgt - 36.0, tgt + 15.0), u_view.params.w > 0.5);
}
fn lufs_to_v(lu: f32) -> f32 {
    let b = lu_bounds();
    return clamp((lu - b.x) / max(b.y - b.x, 1.0), 0.0, 1.0);
}
fn tp_to_v(dbtp: f32) -> f32 { return clamp((dbtp - TP_VIEW_MIN) / (TP_VIEW_MAX - TP_VIEW_MIN), 0.0, 1.0); }
fn bar_tp_to_v(dbtp: f32) -> f32 { return clamp((dbtp - BAR_TP_MIN) / (BAR_TP_MAX - BAR_TP_MIN), 0.0, 1.0); }

fn col_m(pal: i32) -> vec3<f32> {
    if (pal == 1) { return vec3<f32>(0.10, 0.92, 1.24); }
    if (pal == 2) { return vec3<f32>(1.32, 0.78, 0.14); }
    if (pal == 3) { return vec3<f32>(0.88, 0.92, 0.96); }
    return vec3<f32>(0.06, 1.12, 0.74);
}
fn col_s(pal: i32) -> vec3<f32> {
    if (pal == 1) { return vec3<f32>(0.18, 0.54, 1.38); }
    if (pal == 2) { return vec3<f32>(1.08, 0.48, 0.08); }
    if (pal == 3) { return vec3<f32>(0.54, 0.62, 0.72); }
    return vec3<f32>(0.08, 0.76, 1.32);
}
fn col_i(pal: i32) -> vec3<f32> {
    if (pal == 1) { return vec3<f32>(0.76, 0.96, 1.48); }
    if (pal == 2) { return vec3<f32>(1.42, 1.18, 0.52); }
    if (pal == 3) { return vec3<f32>(1.24, 1.28, 1.34); }
    return vec3<f32>(0.22, 0.58, 1.48);
}
fn col_warn() -> vec3<f32> { return vec3<f32>(1.42, 0.88, 0.14); }
fn col_ruby() -> vec3<f32> { return vec3<f32>(1.78, 0.10, 0.18); }
fn col_ice_white() -> vec3<f32> { return vec3<f32>(0.96, 0.99, 1.04); }

fn draw_panel_shell(px: vec2<f32>, rect: vec4<f32>, radius: f32, base_col: vec3<f32>) -> vec3<f32> {
    let center = rect.xy + rect.zw * 0.5;
    let d = sd_rounded_box(px - center, rect.zw * 0.5, radius);
    var col = base_col;
    if (d < 1.0) {
        col = mix(col, vec3<f32>(0.0048, 0.0074, 0.0124), 1.0 - smoothstep(-0.5, 0.75, d));
        col = mix(col, vec3<f32>(0.09, 0.14, 0.21), (1.0 - smoothstep(0.0, 1.15, abs(d + 0.5))) * 0.90);
    }
    return col;
}

fn load_hist_row_interp(col_f: f32, row_i: i32) -> vec4<f32> {
    let cf = floor(col_f);
    let fx = col_f - cf;
    let c0 = i32(cf) & 1023;
    let c1 = (c0 + 1) & 1023;
    let a = textureLoad(t_history, vec2<i32>(c0, row_i), 0);
    let b = textureLoad(t_history, vec2<i32>(c1, row_i), 0);
    return mix(a, b, fx);
}

fn draw_tp_ribbon(px: vec2<f32>, rect: vec4<f32>, base_col: vec3<f32>) -> vec3<f32> {
    var col = draw_panel_shell(px, rect, 4.0, base_col);
    if (!in_rect(px, rect)) {
        return col;
    }
    let all_cold = u_view.viewport.w > 0.5;
    let ceil_db = u_view.target_cfg.y;
    let head_pos = u_view.params.x;
    let cols_f = max(u_view.params.y, 64.0);
    let pal = i32(round(u_view.params.z));
    let u_x = clamp((px.x - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v_y = clamp(1.0 - (px.y - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let py_db = mix(TP_VIEW_MIN, TP_VIEW_MAX, v_y);

    var rc = vec3<f32>(0.0038, 0.0060, 0.0108);
    // Subtle danger zones above ceiling and 0 dBTP
    if (py_db > 0.0) {
        rc = mix(rc, col_ruby() * 0.14, 0.65);
    } else if (py_db > ceil_db) {
        rc = mix(rc, col_warn() * 0.10, 0.45);
    }

    // Horizontal dBTP graticules
    let marks = array<f32, 4>(-18.0, -12.0, -6.0, -3.0);
    for (var k: i32 = 0; k < 4; k = k + 1) {
        let gy = rect.y + (1.0 - tp_to_v(marks[k])) * rect.w;
        if (abs(px.y - gy) < 0.75) {
            rc = mix(rc, vec3<f32>(0.08, 0.13, 0.21), 0.48);
        }
    }
    // Vertical time ticks
    let t_frac = fract(u_x * 8.0);
    let t_dist = min(t_frac, 1.0 - t_frac) * (rect.z / 8.0);
    if (t_dist < 0.8 && u_x > 0.01 && u_x < 0.99) {
        rc = mix(rc, vec3<f32>(0.07, 0.11, 0.18), 0.30);
    }

    if (!all_cold) {
        let col_f = (head_pos - 1.0) - (1.0 - u_x) * (cols_f - 2.0);
        let row1 = load_hist_row_interp(col_f, 1);
        let tp_l = TP_FLOOR + row1.x;
        let tp_r = TP_FLOOR + row1.y;
        let tp_hold = TP_FLOOR + row1.z;
        let isp_code = row1.w;
        let tp_max = max(tp_l, tp_r);

        if (tp_max > TP_VIEW_MIN - 2.0) {
            let max_y = rect.y + (1.0 - tp_to_v(tp_max)) * rect.w;
            let fill_cov = 1.0 - smoothstep(-0.7, 0.7, max_y - px.y);
            let fill_tint = select(
                select(col_s(pal) * 0.42, col_warn() * 0.55, tp_max > ceil_db),
                col_ruby() * 0.72,
                tp_max > 0.0,
            );
            rc = rc + fill_tint * fill_cov * 0.52;

            let d_l = abs(px.y - (rect.y + (1.0 - tp_to_v(tp_l)) * rect.w));
            let d_r = abs(px.y - (rect.y + (1.0 - tp_to_v(tp_r)) * rect.w));
            let line_l = 1.0 - smoothstep(0.35, 1.45, d_l);
            let line_r = 1.0 - smoothstep(0.35, 1.45, d_r);
            rc = mix(rc, col_m(pal) * 1.15, line_l * 0.85);
            rc = mix(rc, col_i(pal) * 1.12, line_r * 0.78);

            let d_h = abs(px.y - (rect.y + (1.0 - tp_to_v(tp_hold)) * rect.w));
            if (d_h < 1.8) {
                let hc = select(col_ice_white(), col_ruby(), tp_hold > 0.0);
                rc = mix(rc, hc * 1.25, (1.0 - smoothstep(0.3, 1.6, d_h)) * 0.88);
            }
        }
        // Glowing ruby ISP clip tick / amber warning tick along ceiling ribbon
        if (isp_code > 0.75) {
            let glow = exp(-pow(abs(py_db - max(tp_max, 0.0)) * 0.45, 2.0));
            rc = rc + col_ruby() * (0.28 + 0.65 * glow);
        } else if (isp_code > 0.25 && py_db > ceil_db - 1.5) {
            rc = rc + col_warn() * 0.22;
        }
    }

    // Ceiling & 0.0 dBTP reference hairlines drawn crisp on top
    let ceil_y = rect.y + (1.0 - tp_to_v(ceil_db)) * rect.w;
    if (abs(px.y - ceil_y) < 1.0) {
        rc = mix(rc, col_warn(), (1.0 - smoothstep(0.25, 1.0, abs(px.y - ceil_y))) * 0.85);
    }
    let zero_y = rect.y + (1.0 - tp_to_v(0.0)) * rect.w;
    if (abs(px.y - zero_y) < 1.1) {
        rc = mix(rc, col_ruby() * 0.92, (1.0 - smoothstep(0.25, 1.1, abs(px.y - zero_y))) * 0.90);
    }
    return rc;
}

fn draw_lu_timeline(px: vec2<f32>, rect: vec4<f32>, base_col: vec3<f32>) -> vec3<f32> {
    var col = draw_panel_shell(px, rect, 4.0, base_col);
    if (!in_rect(px, rect)) {
        return col;
    }
    let all_cold = u_view.viewport.w > 0.5;
    let tgt = u_view.target_cfg.x;
    let head_pos = u_view.params.x;
    let cols_f = max(u_view.params.y, 64.0);
    let pal = i32(round(u_view.params.z));
    let u_x = clamp((px.x - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v_y = clamp(1.0 - (px.y - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let b = lu_bounds();
    let py_lu = mix(b.x, b.y, v_y);

    var tc = vec3<f32>(0.0036, 0.0062, 0.0114);
    // HDR over-target warning zone above target horizon
    if (py_lu > tgt + 3.0) {
        tc = mix(tc, col_ruby() * 0.13, 0.55);
    } else if (py_lu > tgt) {
        tc = mix(tc, col_warn() * 0.09, 0.42);
    }

    // Horizontal LU / LUFS graticule lines (every 6 LU)
    let start_lu = ceil(b.x / 6.0) * 6.0;
    for (var gi: i32 = 0; gi < 14; gi = gi + 1) {
        let mark_lu = start_lu + f32(gi) * 6.0;
        if (mark_lu <= b.y) {
            let gy = rect.y + (1.0 - lufs_to_v(mark_lu)) * rect.w;
            let d = abs(px.y - gy);
            if (d < 0.85) {
                let wt = select(0.38, 0.62, gi % 2 == 0);
                tc = mix(tc, vec3<f32>(0.08, 0.14, 0.24), wt);
            }
        }
    }
    // Vertical time divisions
    let t_frac = fract(u_x * 8.0);
    let t_dist = min(t_frac, 1.0 - t_frac) * (rect.z / 8.0);
    if (t_dist < 0.85 && u_x > 0.01 && u_x < 0.99) {
        tc = mix(tc, vec3<f32>(0.07, 0.12, 0.20), 0.34);
    }

    if (!all_cold) {
        let col_f = (head_pos - 1.0) - (1.0 - u_x) * (cols_f - 2.0);
        let row0 = load_hist_row_interp(col_f, 0);
        let m_lu = LU_FLOOR + row0.x;
        let s_lu = LU_FLOOR + row0.y;
        let i_lu = LU_FLOOR + row0.z;
        let plr_v = row0.w;

        // Translucent PLR crest envelope above Short-Term trace
        if (s_lu > LU_FLOOR + 0.5 && plr_v > 0.5) {
            let crest_lu = s_lu + plr_v;
            if (py_lu >= s_lu && py_lu <= crest_lu) {
                tc = tc + col_i(pal) * 0.075;
            }
        }

        // Filled + stroked Short-Term (S) area trace
        if (row0.y > 0.2) {
            let s_y = rect.y + (1.0 - lufs_to_v(s_lu)) * rect.w;
            if (px.y >= s_y) {
                let depth = clamp((px.y - s_y) / max(rect.w * 0.65, 1.0), 0.0, 1.0);
                let base_s = select(col_s(pal), col_warn(), s_lu > tgt && s_lu <= tgt + 3.0);
                let area_c = select(base_s, col_ruby(), s_lu > tgt + 3.0);
                tc = tc + area_c * mix(0.36, 0.06, depth);
            }
            let d_s = abs(px.y - s_y);
            if (d_s < 2.2) {
                let sc = select(select(col_s(pal), col_warn(), s_lu > tgt), col_ruby(), s_lu > tgt + 3.0);
                tc = mix(tc, sc * 1.24, (1.0 - smoothstep(0.45, 2.1, d_s)) * 0.94);
            }
        }

        // Filled subtle skirt + razor-sharp Momentary (M) trace
        if (row0.x > 0.2) {
            let m_y = rect.y + (1.0 - lufs_to_v(m_lu)) * rect.w;
            let d_m = abs(px.y - m_y);
            if (d_m < 1.8) {
                let mc = select(select(col_m(pal), col_warn(), m_lu > tgt), col_ruby(), m_lu > tgt + 3.0);
                tc = mix(tc, mc * 1.28, (1.0 - smoothstep(0.3, 1.75, d_m)) * 0.96);
            }
        }

        // Crisp Integrated (I) running trace
        if (row0.z > 0.2) {
            let i_y = rect.y + (1.0 - lufs_to_v(i_lu)) * rect.w;
            let d_i = abs(px.y - i_y);
            if (d_i < 1.7) {
                tc = mix(tc, col_i(pal) * 1.32, (1.0 - smoothstep(0.35, 1.6, d_i)) * 0.92);
            }
        }
    }

    // Target reference horizon line (dashed subtle glow)
    let tgt_y = rect.y + (1.0 - lufs_to_v(tgt)) * rect.w;
    let d_tgt = abs(px.y - tgt_y);
    if (d_tgt < 1.35) {
        let dash = step(0.30, fract(px.x / 18.0));
        let line_c = mix(col_warn(), col_ice_white(), 0.22);
        tc = mix(tc, line_c * 1.15, (1.0 - smoothstep(0.25, 1.3, d_tgt)) * (0.62 + 0.34 * dash));
    }
    // Live right-edge write cursor
    if (rect.x + rect.z - px.x < 1.5) {
        let cursor_c = select(col_m(pal) * 0.72, vec3<f32>(0.10, 0.16, 0.24), all_cold);
        tc = mix(tc, cursor_c, 0.75);
    }
    return tc;
}

fn draw_dist_histogram(px: vec2<f32>, rect: vec4<f32>, base_col: vec3<f32>) -> vec3<f32> {
    var col = draw_panel_shell(px, rect, 4.0, base_col);
    if (!in_rect(px, rect)) {
        return col;
    }
    let all_cold = u_view.viewport.w > 0.5;
    let pal = i32(round(u_view.params.z));
    let u_x = clamp((px.x - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v_y = clamp(1.0 - (px.y - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let b = lu_bounds();
    let py_lu = mix(b.x, b.y, v_y);
    var dc = vec3<f32>(0.0040, 0.0068, 0.0128);

    // Target line alignment
    let tgt_y = rect.y + (1.0 - lufs_to_v(u_view.target_cfg.x)) * rect.w;
    if (abs(px.y - tgt_y) < 1.0) {
        dc = mix(dc, col_warn(), 0.78);
    }

    if (!all_cold) {
        let bin_f = clamp(py_lu + 62.0, 0.0, 63.0);
        let bi = i32(floor(bin_f));
        let dt = textureLoad(t_dist, vec2<i32>(bi, 0), 0);
        let mag = clamp(dt.x, 0.0, 1.0);
        let pk = clamp(dt.y, 0.0, 1.0);
        if (mag > 0.01 && u_x <= mag) {
            let hc = select(col_i(pal), col_warn(), py_lu > u_view.target_cfg.x);
            let hc2 = select(hc, col_ruby(), py_lu > u_view.target_cfg.x + 3.0);
            dc = dc + hc2 * (0.48 + 0.58 * u_x);
        }
        let d_pk = abs(u_x - pk);
        if (pk > 0.03 && d_pk < 0.04) {
            dc = mix(dc, col_ice_white() * 1.15, 0.80);
        }
        // Subtle horizontal LRA bracket tint aligned on Integrated +/- LRA/2
        let m_s_i_lra = textureLoad(t_dist, vec2<i32>(64, 0), 0);
        let i_lu = LU_FLOOR + m_s_i_lra.z;
        let lra = m_s_i_lra.w;
        if (lra > 0.25 && abs(py_lu - i_lu) <= lra * 0.5 && u_x > 0.88) {
            dc = mix(dc, col_i(pal) * 1.35, 0.85);
        }
    }
    return dc;
}

fn draw_seg_bar(
    px: vec2<f32>,
    bx0: f32,
    bw: f32,
    by0: f32,
    bh: f32,
    level_01: f32,
    hold_01: f32,
    warn_01: f32,
    clip_01: f32,
    is_tp: bool,
    pal: i32,
    all_cold: bool,
) -> vec4<f32> {
    if (px.x < bx0 || px.x >= bx0 + bw || px.y < by0 || px.y >= by0 + bh) {
        return vec4<f32>(0.0);
    }
    let v = clamp(1.0 - (px.y - by0) / max(bh, 1.0), 0.0, 1.0);
    let pitch = clamp(floor(bh / 54.0), 4.0, 12.0);
    let seg_f = fract((by0 + bh - px.y) / pitch);
    let seg_cov = step(0.22, seg_f);
    var rgb = vec3<f32>(0.011, 0.017, 0.028) * mix(0.65, 1.0, seg_cov);

    if (!all_cold && level_01 > 0.004 && v <= level_01) {
        var lit = select(col_m(pal), col_s(pal), is_tp);
        if (v > clip_01) {
            lit = col_ruby();
        } else if (v > warn_01) {
            lit = col_warn();
        }
        rgb = mix(rgb, lit * 1.18, seg_cov * 0.96 + 0.04);
    }
    // Reference ceiling / target tick
    let ref_y = by0 + (1.0 - warn_01) * bh;
    if (abs(px.y - ref_y) < 1.35) {
        rgb = mix(rgb, col_warn() * 1.15, 0.92);
    }
    if (is_tp) {
        let clip_y = by0 + (1.0 - clip_01) * bh;
        if (abs(px.y - clip_y) < 1.35) {
            rgb = mix(rgb, col_ruby() * 1.15, 0.92);
        }
    }
    // Peak-hold crisp white tick
    if (!all_cold && hold_01 > 0.01) {
        let hy = by0 + (1.0 - hold_01) * bh;
        if (abs(px.y - hy) < 1.65) {
            rgb = mix(rgb, col_ice_white() * 1.32, 0.98);
        }
    }
    return vec4<f32>(rgb, 1.0);
}

fn draw_bargraphs(px: vec2<f32>, rect: vec4<f32>, base_col: vec3<f32>) -> vec3<f32> {
    var col = draw_panel_shell(px, rect, 4.0, base_col);
    if (!in_rect(px, rect)) {
        return col;
    }
    let all_cold = u_view.viewport.w > 0.5;
    let pal = i32(round(u_view.params.z));
    let m_s_i_lra = textureLoad(t_dist, vec2<i32>(64, 0), 0);
    let tp_lr_hd = textureLoad(t_dist, vec2<i32>(65, 0), 0);

    let m_v = select(lufs_to_v(LU_FLOOR + m_s_i_lra.x), 0.0, all_cold);
    let s_v = select(lufs_to_v(LU_FLOOR + m_s_i_lra.y), 0.0, all_cold);
    let i_v = select(lufs_to_v(LU_FLOOR + m_s_i_lra.z), 0.0, all_cold);
    let lra_lu = select(m_s_i_lra.w, 0.0, all_cold);
    let tp_l_v = select(bar_tp_to_v(TP_FLOOR + tp_lr_hd.x), 0.0, all_cold);
    let tp_r_v = select(bar_tp_to_v(TP_FLOOR + tp_lr_hd.y), 0.0, all_cold);
    let hd_l_v = select(bar_tp_to_v(TP_FLOOR + tp_lr_hd.z), 0.0, all_cold);
    let hd_r_v = select(bar_tp_to_v(TP_FLOOR + tp_lr_hd.w), 0.0, all_cold);

    let pad_x = max(rect.z * 0.08, 8.0);
    let top_lamp_h = clamp(rect.w * 0.045, 10.0, 22.0);
    let bot_lbl_h = clamp(rect.w * 0.06, 16.0, 30.0);
    let by0 = rect.y + top_lamp_h + 10.0;
    let bh = max(rect.w - top_lamp_h - bot_lbl_h - 14.0, 24.0);
    let inner_w = max(rect.z - pad_x * 2.0, 24.0);
    let gap = max(inner_w * 0.075, 4.0);
    let bw = (inner_w - gap * 3.0) * 0.25;

    let tgt_v = lufs_to_v(u_view.target_cfg.x);
    let tgt_hi_v = lufs_to_v(u_view.target_cfg.x + 3.0);
    let ceil_tp_v = bar_tp_to_v(u_view.target_cfg.y);
    let zero_tp_v = bar_tp_to_v(0.0);

    var bc = vec3<f32>(0.0044, 0.0072, 0.0130);
    let x_m = rect.x + pad_x;
    let x_s = x_m + bw + gap;
    let x_tl = x_s + bw + gap;
    let x_tr = x_tl + bw + gap;

    let b0 = draw_seg_bar(px, x_m, bw, by0, bh, m_v, 0.0, tgt_v, tgt_hi_v, false, pal, all_cold);
    let b1 = draw_seg_bar(px, x_s, bw, by0, bh, s_v, i_v, tgt_v, tgt_hi_v, false, pal, all_cold);
    let b2 = draw_seg_bar(px, x_tl, bw, by0, bh, tp_l_v, hd_l_v, ceil_tp_v, zero_tp_v, true, pal, all_cold);
    let b3 = draw_seg_bar(px, x_tr, bw, by0, bh, tp_r_v, hd_r_v, ceil_tp_v, zero_tp_v, true, pal, all_cold);
    if (b0.a > 0.5) { bc = b0.rgb; }
    if (b1.a > 0.5) { bc = b1.rgb; }
    if (b2.a > 0.5) { bc = b2.rgb; }
    if (b3.a > 0.5) { bc = b3.rgb; }

    // LRA vertical range bracket between M and S bars
    if (!all_cold && lra_lu > 0.25) {
        let i_lu = LU_FLOOR + m_s_i_lra.z;
        let lo_y = by0 + (1.0 - lufs_to_v(i_lu - lra_lu * 0.5)) * bh;
        let hi_y = by0 + (1.0 - lufs_to_v(i_lu + lra_lu * 0.5)) * bh;
        let bx_mid = x_m + bw + gap * 0.5;
        if (px.y >= hi_y && px.y <= lo_y && abs(px.x - bx_mid) < max(gap * 0.28, 1.5)) {
            bc = mix(bc, col_i(pal) * 1.38, 0.90);
        }
    }

    // Top ISP warn/clip lamps over TP L / TP R
    let ly0 = rect.y + 6.0;
    let ly1 = ly0 + top_lamp_h;
    if (px.y >= ly0 && px.y < ly1) {
        let clip_on = u_view.alerts.y > 0.5 && !all_cold;
        let warn_on = u_view.alerts.x > 0.5 && !all_cold;
        let lamp_c = select(
            select(vec3<f32>(0.025, 0.032, 0.044), col_warn() * 1.25, warn_on),
            col_ruby() * 1.65,
            clip_on,
        );
        if ((px.x >= x_tl && px.x < x_tl + bw) || (px.x >= x_tr && px.x < x_tr + bw)) {
            bc = lamp_c;
        }
    }
    return bc;
}

@fragment
fn fs_main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let vp = u_view.viewport.xy;
    let px = pos.xy;
    let uv = px / max(vp, vec2<f32>(1.0));
    let pal = i32(round(u_view.params.z));
    let all_cold = u_view.viewport.w > 0.5;

    let grain = (hash12(vec2<f32>(floor(px.y), 47.0)) - 0.5) * 0.0012;
    var col = vec3<f32>(0.0052, 0.0080, 0.0140) + vec3<f32>(0.0022, 0.0036, 0.0068) * (1.0 - uv.y) + grain;

    col = draw_tp_ribbon(px, u_view.tp_rect, col);
    col = draw_lu_timeline(px, u_view.lu_rect, col);
    col = draw_dist_histogram(px, u_view.dist_rect, col);
    col = draw_bargraphs(px, u_view.bar_rect, col);
    col = draw_panel_shell(px, u_view.deck_rect, 4.0, col);

    // 1:1 native physical-pixel static silkscreen overlay
    let silk_cov = textureSampleLevel(t_silk, s_linear, uv, 0.0).r;
    col = mix(col, vec3<f32>(0.76, 0.84, 0.94), silk_cov * 0.92);

    // Zero-alloc R8Unorm 1:1 native-DPI dynamic metrology readout deck
    let dr = u_view.deck_rect;
    if (dr.z > 16.0 && dr.w > 16.0 && in_rect(px, dr)) {
        let duv = (px - dr.xy) / dr.zw;
        let dc = textureSampleLevel(t_deck, s_linear, duv, 0.0).r;
        var tp_cell = duv.y > 0.66 && duv.y < 0.84;
        if (dr.z > dr.w * 2.0) {
            tp_cell = duv.x > 0.66 && duv.x < 0.84;
        }
        let tp_alert = !all_cold && u_view.alerts.y > 0.5 && tp_cell;
        let clip_tint = select(col_ice_white(), col_ruby() * 1.15, tp_alert);
        let text_tint = mix(clip_tint, col_m(pal), select(0.18, 0.0, tp_alert));
        col = mix(col, text_tint * 1.12, dc * 0.96);
    }

    return vec4<f32>(max(col, vec3<f32>(0.0)), 1.0);
}
