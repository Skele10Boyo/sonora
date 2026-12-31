// 1:1 native-DPI mastering console view for Multi-Resolution Reassigned Spectrogram.
// Single draw call (`dc = 1, tris = 2`) directly into the bay's Rgba16Float HDR target.

struct SpectrogramViewUniform {
    // [vp_w, vp_h, top_inset_px, all_cold_flag]
    viewport: vec4<f32>,
    // [x, y, w, h] waterfall field (newest column at right edge x + w)
    wf_rect: vec4<f32>,
    // [x, y, w, h] vertically aligned real-time spectrum + peak-hold strip
    rta_rect: vec4<f32>,
    // [x, y, w, h] footer colorbar & metrology bar
    footer_rect: vec4<f32>,
    // [x, y, w, h] dynamic header readout strip (fontdue R8Unorm)
    dyn_strip: vec4<f32>,
    // [head_pos_f, history_cols_f, palette_mode_f, floor_db]
    params: vec4<f32>,
    // [peak_hold_on_f, ridge_sharpening, time_window_sec, is_silent_f]
    flags: vec4<f32>,
    // [peak_freq_norm, centroid_freq_norm, crest_norm, ms_width]
    metrics: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u_view: SpectrogramViewUniform;
@group(0) @binding(1) var t_history: texture_2d<f32>;
@group(0) @binding(2) var t_trace: texture_2d<f32>;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var t_dyn_strip: texture_2d<f32>;
@group(0) @binding(5) var s_linear: sampler;

struct VsOut {
    @builtin(position) pos: vec4<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>( 1.0, -1.0),
        vec2<f32>( 1.0,  1.0),
        vec2<f32>(-1.0, -1.0),
        vec2<f32>( 1.0,  1.0),
        vec2<f32>(-1.0,  1.0),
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

fn freq_to_norm(hz: f32) -> f32 {
    return clamp(log(hz / 20.0) / 6.90775528, 0.0, 1.0);
}

fn palette_ramp(t: f32, palette_i: i32) -> vec3<f32> {
    let u = clamp(t, 0.0, 1.0);
    if (palette_i == 1) {
        let a0 = vec3<f32>(0.018, 0.009, 0.003);
        let a1 = vec3<f32>(0.340, 0.115, 0.018);
        let a2 = vec3<f32>(0.980, 0.430, 0.055);
        let a3 = vec3<f32>(1.640, 1.080, 0.340);
        let a4 = vec3<f32>(2.280, 1.980, 1.380);
        if (u < 0.28) { return mix(a0, a1, u / 0.28); }
        if (u < 0.56) { return mix(a1, a2, (u - 0.28) / 0.28); }
        if (u < 0.82) { return mix(a2, a3, (u - 0.56) / 0.26); }
        return mix(a3, a4, (u - 0.82) / 0.18);
    }
    if (palette_i == 2) {
        let i0 = vec3<f32>(0.008, 0.018, 0.044);
        let i1 = vec3<f32>(0.045, 0.180, 0.420);
        let i2 = vec3<f32>(0.160, 0.680, 0.960);
        let i3 = vec3<f32>(0.760, 1.480, 1.720);
        let i4 = vec3<f32>(1.950, 2.220, 2.380);
        if (u < 0.26) { return mix(i0, i1, u / 0.26); }
        if (u < 0.54) { return mix(i1, i2, (u - 0.26) / 0.28); }
        if (u < 0.82) { return mix(i2, i3, (u - 0.54) / 0.28); }
        return mix(i3, i4, (u - 0.82) / 0.18);
    }
    if (palette_i == 3) {
        let mid_c = vec3<f32>(0.03, 1.32, 0.90);
        let ctr_c = vec3<f32>(1.08, 0.96, 0.34);
        let side_c = vec3<f32>(1.48, 0.05, 0.50);
        return select(mix(ctr_c, side_c, (u - 0.5) * 2.0), mix(mid_c, ctr_c, u * 2.0), u < 0.5);
    }
    let m0 = vec3<f32>(0.015, 0.008, 0.042);
    let m1 = vec3<f32>(0.240, 0.028, 0.245);
    let m2 = vec3<f32>(0.760, 0.095, 0.210);
    let m3 = vec3<f32>(1.140, 0.420, 0.085);
    let m4 = vec3<f32>(1.560, 1.020, 0.240);
    let m5 = vec3<f32>(2.350, 2.080, 1.240);
    if (u < 0.20) { return mix(m0, m1, u / 0.20); }
    if (u < 0.42) { return mix(m1, m2, (u - 0.20) / 0.22); }
    if (u < 0.65) { return mix(m2, m3, (u - 0.42) / 0.23); }
    if (u < 0.84) { return mix(m3, m4, (u - 0.65) / 0.19); }
    return mix(m4, m5, (u - 0.84) / 0.16);
}

fn palette_accent(palette_i: i32) -> vec3<f32> {
    if (palette_i == 1) { return vec3<f32>(1.00, 0.64, 0.20); }
    if (palette_i == 2) { return vec3<f32>(0.28, 0.82, 1.00); }
    if (palette_i == 3) { return vec3<f32>(0.24, 0.96, 0.72); }
    return vec3<f32>(1.00, 0.56, 0.22);
}

fn sample_history_wrapped(col_f: f32, row_f: f32) -> vec4<f32> {
    let cf = floor(col_f);
    let fx = col_f - cf;
    let c0 = i32(cf) & 1023;
    let c1 = (c0 + 1) & 1023;

    let rc = clamp(row_f, 0.0, 511.0);
    let r0 = i32(floor(rc));
    let r1 = min(r0 + 1, 511);
    let fy = rc - f32(r0);

    let p00 = textureLoad(t_history, vec2<i32>(c0, r0), 0);
    let p10 = textureLoad(t_history, vec2<i32>(c1, r0), 0);
    let p01 = textureLoad(t_history, vec2<i32>(c0, r1), 0);
    let p11 = textureLoad(t_history, vec2<i32>(c1, r1), 0);
    return mix(mix(p00, p10, fx), mix(p01, p11, fx), fy);
}

fn draw_panel_shell(px: vec2<f32>, rect: vec4<f32>, radius: f32, base_col: vec3<f32>) -> vec3<f32> {
    let center = rect.xy + rect.zw * 0.5;
    let d = sd_rounded_box(px - center, rect.zw * 0.5, radius);
    var col = base_col;
    if (d < 1.0) {
        let cov = 1.0 - smoothstep(-0.5, 0.75, d);
        let fill = vec3<f32>(0.0055, 0.0080, 0.0125);
        col = mix(col, fill, cov);
        let edge = 1.0 - smoothstep(0.0, 1.15, abs(d + 0.5));
        col = mix(col, vec3<f32>(0.085, 0.118, 0.160), edge * 0.90);
    }
    return col;
}

fn octave_grid_alpha(py: f32, wf_y: f32, wf_h: f32) -> f32 {
    let freqs = array<f32, 10>(31.5, 63.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0);
    var hit = 0.0;
    for (var i: i32 = 0; i < 10; i = i + 1) {
        let gy = wf_y + (1.0 - freq_to_norm(freqs[i])) * wf_h;
        let d = abs(py - gy);
        let line = 1.0 - smoothstep(0.0, 0.95, d);
        let wt = select(0.55, 0.92, i == 3 || i == 5 || i == 7);
        hit = max(hit, line * wt);
    }
    return hit;
}

fn draw_waterfall(px: vec2<f32>, rect: vec4<f32>, base_col: vec3<f32>) -> vec3<f32> {
    var col = draw_panel_shell(px, rect, 4.0, base_col);
    if (px.x < rect.x || px.x >= rect.x + rect.z || px.y < rect.y || px.y >= rect.y + rect.w) {
        return col;
    }

    let u_x = clamp((px.x - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v_freq = clamp(1.0 - (px.y - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let all_cold = u_view.viewport.w > 0.5;
    let is_silent = u_view.flags.w > 0.5;
    let head_pos_f = u_view.params.x;
    let cols_f = max(u_view.params.y, 64.0);
    let palette_i = i32(round(u_view.params.z));

    var wf_col = vec3<f32>(0.0032, 0.0046, 0.0076);
    if (!all_cold) {
        let col_f = head_pos_f - (1.0 - u_x) * (cols_f - 1.0);
        let row_f = v_freq * 511.0;
        let c_data = sample_history_wrapped(col_f, row_f);
        wf_col = wf_col + c_data.rgb;
    }

    // Sub-pixel ISO octave & vertical time graticule hairlines
    let g_oct = octave_grid_alpha(px.y, rect.y, rect.w);
    let t_frac = fract(u_x * 8.0);
    let t_dist = min(t_frac, 1.0 - t_frac) * (rect.z / 8.0);
    let g_time = (1.0 - smoothstep(0.0, 0.90, t_dist)) * step(0.01, u_x) * step(u_x, 0.99);
    let grat_c = vec3<f32>(0.068, 0.098, 0.140);
    wf_col = mix(wf_col, grat_c, max(g_oct * 0.42, g_time * 0.28));

    // Subtle peak / centroid guide ticks on right edge when active
    if (!all_cold && !is_silent && px.x >= rect.x + rect.z - 16.0) {
        let pk_y = rect.y + (1.0 - u_view.metrics.x) * rect.w;
        let ct_y = rect.y + (1.0 - u_view.metrics.y) * rect.w;
        let pk_d = abs(px.y - pk_y);
        let ct_d = abs(px.y - ct_y);
        if (pk_d < 1.2) {
            wf_col = mix(wf_col, vec3<f32>(1.00, 0.96, 0.84), (1.0 - smoothstep(0.2, 1.2, pk_d)) * 0.85);
        }
        if (ct_d < 1.2) {
            wf_col = mix(wf_col, palette_accent(palette_i), (1.0 - smoothstep(0.2, 1.2, ct_d)) * 0.65);
        }
    }

    // Right seam divider highlighting live write head
    if (rect.x + rect.z - px.x < 1.4) {
        let seam_c = select(palette_accent(palette_i) * 0.55, vec3<f32>(0.10, 0.14, 0.19), all_cold);
        wf_col = mix(wf_col, seam_c, 0.72);
    }
    return wf_col;
}

fn draw_rta_strip(px: vec2<f32>, rect: vec4<f32>, base_col: vec3<f32>) -> vec3<f32> {
    var col = draw_panel_shell(px, rect, 4.0, base_col);
    if (px.x < rect.x || px.x >= rect.x + rect.z || px.y < rect.y || px.y >= rect.y + rect.w) {
        return col;
    }

    let u_x = clamp((px.x - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v_freq = clamp(1.0 - (px.y - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let all_cold = u_view.viewport.w > 0.5;
    let peak_hold_on = u_view.flags.x > 0.5;
    let palette_i = i32(round(u_view.params.z));
    let accent = palette_accent(palette_i);

    var rta_col = vec3<f32>(0.0040, 0.0062, 0.0102);
    // Vertical dBFS grid ticks (-12, -24, -48, -72 dB relative to floor_db)
    let floor_db = u_view.params.w;
    let span = max(-floor_db, 12.0);
    let marks = array<f32, 4>(-12.0, -24.0, -48.0, -72.0);
    for (var m: i32 = 0; m < 4; m = m + 1) {
        let mu = clamp((marks[m] - floor_db) / span, 0.0, 1.0);
        if (mu > 0.04 && mu < 0.96) {
            let gx = rect.x + mu * rect.z;
            if (abs(px.x - gx) < 0.75) {
                rta_col = mix(rta_col, vec3<f32>(0.068, 0.096, 0.138), 0.55);
            }
        }
    }
    let g_oct = octave_grid_alpha(px.y, rect.y, rect.w);
    rta_col = mix(rta_col, vec3<f32>(0.068, 0.096, 0.138), g_oct * 0.36);

    if (!all_cold) {
        let tr = textureSampleLevel(t_trace, s_linear, vec2<f32>(v_freq, 0.5), 0.0);
        let live_n = clamp(tr.x, 0.0, 1.0);
        let peak_n = clamp(tr.y, 0.0, 1.0);
        let ms_b = clamp(tr.z, 0.0, 1.0);

        let bar_x = rect.x + live_n * rect.z;
        let fill_cov = 1.0 - smoothstep(-0.75, 0.85, px.x - bar_x);
        if (live_n > 0.002 && fill_cov > 0.001) {
            let ramp_t = select(clamp(u_x, 0.0, 1.0), ms_b, palette_i == 3);
            let fill_c = palette_ramp(ramp_t, palette_i) * (0.28 + 0.58 * live_n);
            rta_col = rta_col + fill_c * fill_cov;
        }
        // Crisp live spectrum edge contour
        if (live_n > 0.005) {
            let d_live = abs(px.x - bar_x);
            if (d_live < 1.8) {
                let edge_c = select(palette_ramp(live_n, palette_i), palette_ramp(ms_b, 3), palette_i == 3);
                rta_col = mix(rta_col, edge_c * 1.15, 1.0 - smoothstep(0.35, 1.6, d_live));
            }
        }
        // Peak-hold ridge trace
        if (peak_hold_on && peak_n > 0.008) {
            let pk_x = rect.x + peak_n * rect.z;
            let d_pk = abs(px.x - pk_x);
            if (d_pk < 1.9) {
                let pk_c = mix(vec3<f32>(0.98, 0.99, 1.00), accent, 0.25);
                rta_col = mix(rta_col, pk_c * 1.18, 1.0 - smoothstep(0.35, 1.75, d_pk));
            }
        }
    }
    return rta_col;
}

fn draw_footer_bar(px: vec2<f32>, rect: vec4<f32>, base_col: vec3<f32>) -> vec3<f32> {
    if (rect.w < 12.0 || rect.z < 120.0) {
        return base_col;
    }
    var col = draw_panel_shell(px, rect, 4.0, base_col);
    if (px.x < rect.x || px.x >= rect.x + rect.z || px.y < rect.y || px.y >= rect.y + rect.w) {
        return col;
    }

    let palette_i = i32(round(u_view.params.z));
    let accent = palette_accent(palette_i);
    let all_cold = u_view.viewport.w > 0.5;
    let bar_h = clamp(floor(rect.w * 0.24), 5.0, 12.0);
    let bar_y = floor(rect.y + rect.w * 0.50 - bar_h * 0.5);
    let in_bar_y = px.y >= bar_y && px.y < bar_y + bar_h;

    if (in_bar_y) {
        let cb_x0 = floor(rect.x + rect.z * 0.03);
        let cb_w = floor(rect.z * 0.34);
        if (px.x >= cb_x0 && px.x < cb_x0 + cb_w) {
            let t = (px.x - cb_x0) / max(cb_w, 1.0);
            col = palette_ramp(t, palette_i) * 0.90;
        }

        // Spectral Crest gauge
        let cr_x0 = floor(rect.x + rect.z * 0.45);
        let cr_w = floor(rect.z * 0.22);
        if (px.x >= cr_x0 && px.x < cr_x0 + cr_w) {
            let u = (px.x - cr_x0) / max(cr_w, 1.0);
            let cr_v = select(u_view.metrics.z, 0.0, all_cold);
            col = vec3<f32>(0.010, 0.015, 0.022);
            if (!all_cold && u <= cr_v) {
                col = mix(vec3<f32>(0.16, 0.78, 0.96), accent, u) * 1.05;
            }
        }

        // M/S Spectral Width gauge
        let ms_x0 = floor(rect.x + rect.z * 0.75);
        let ms_w = floor(rect.z * 0.22);
        if (px.x >= ms_x0 && px.x < ms_x0 + ms_w) {
            let u = (px.x - ms_x0) / max(ms_w, 1.0);
            let mw_v = select(u_view.metrics.w, 0.0, all_cold);
            col = vec3<f32>(0.010, 0.015, 0.022);
            if (!all_cold && u <= mw_v) {
                col = mix(vec3<f32>(0.10, 1.15, 0.84), vec3<f32>(1.38, 0.20, 0.54), u) * 0.95;
            }
        }
    }
    return col;
}

@fragment
fn fs_main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let vp = u_view.viewport.xy;
    let px = pos.xy;
    let uv = px / max(vp, vec2<f32>(1.0));

    let grain = (hash12(vec2<f32>(floor(px.y), 31.0)) - 0.5) * 0.0014;
    let v_grad = clamp(1.0 - uv.y, 0.0, 1.0);
    var col = vec3<f32>(0.0062, 0.0086, 0.0132) + vec3<f32>(0.0028, 0.0038, 0.0056) * v_grad + grain;

    col = draw_waterfall(px, u_view.wf_rect, col);
    col = draw_rta_strip(px, u_view.rta_rect, col);
    col = draw_footer_bar(px, u_view.footer_rect, col);

    // 1:1 native physical-pixel static silkscreen overlay
    let silk_cov = textureSampleLevel(t_silk, s_linear, uv, 0.0).r;
    col = mix(col, vec3<f32>(0.68, 0.77, 0.86), silk_cov * 0.90);

    // Dynamic 1:1 header metrology readout strip
    let ds = u_view.dyn_strip;
    if (ds.z > 8.0 && ds.w > 8.0) {
        if (px.x >= ds.x && px.x < ds.x + ds.z && px.y >= ds.y && px.y < ds.y + ds.w) {
            let suv = (px - ds.xy) / ds.zw;
            let dc = textureSampleLevel(t_dyn_strip, s_linear, suv, 0.0).r;
            let palette_i = i32(round(u_view.params.z));
            let tint = mix(vec3<f32>(0.82, 0.90, 0.96), palette_accent(palette_i), 0.35);
            col = mix(col, tint, dc * 0.95);
        }
    }

    return vec4<f32>(max(col, vec3<f32>(0.0)), 1.0);
}
