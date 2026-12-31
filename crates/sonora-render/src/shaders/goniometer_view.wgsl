// 1:1 native-DPI mastering console view compositing the 1024x1024 Rgba16Float phosphor
// lattice, 64-spoke 180-deg azimuth fan, 4-band phase correlometer, and L/R/M/S bargraphs.

struct GoniometerViewUniform {
    // [vp_w, vp_h, top_inset_px, wings_enabled]
    viewport: vec4<f32>,
    // [scope_cx, scope_cy, scope_r, show_azimuth]
    scope: vec4<f32>,
    // [left_x, left_y, left_w, left_h]
    left_wing: vec4<f32>,
    // [right_x, right_y, right_w, right_h]
    right_wing: vec4<f32>,
    // [dyn_x, dyn_y, dyn_w, dyn_h] (dynamic fontdue AUTO-GAIN strip inside right wing)
    dyn_strip: vec4<f32>,
    // [silence_flag, phosphor_mode_f, auto_gain_db, balance_lr]
    state: vec4<f32>,
    // [broadband, low, mid, high] smoothed correlation in [-1, 1]
    corr_4: vec4<f32>,
    // [l, r, mid, side] normalized [0, 1] dBFS meter fill (-60..0 dBFS)
    meter_lvl: vec4<f32>,
    // [l, r, mid, side] normalized [0, 1] peak-hold ticks
    meter_peak: vec4<f32>,
    // 64-bin 180-deg azimuth RMS lobe (packed 16 x vec4)
    az_rms: array<vec4<f32>, 16>,
    // 64-bin 180-deg azimuth peak contour (packed 16 x vec4)
    az_peak: array<vec4<f32>, 16>,
};

@group(0) @binding(0) var<uniform> u_view: GoniometerViewUniform;
@group(0) @binding(1) var t_phosphor: texture_2d<f32>;
@group(0) @binding(2) var t_silk: texture_2d<f32>;
@group(0) @binding(3) var t_dyn_strip: texture_2d<f32>;
@group(0) @binding(4) var s_linear: sampler;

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

fn fetch_az_rms(idx: i32) -> f32 {
    let i = clamp(idx, 0, 63);
    let v = u_view.az_rms[i32(u32(i) >> 2u)];
    let lane = i & 3;
    if (lane == 0) {
        return v.x;
    } else if (lane == 1) {
        return v.y;
    } else if (lane == 2) {
        return v.z;
    }
    return v.w;
}

fn fetch_az_peak(idx: i32) -> f32 {
    let i = clamp(idx, 0, 63);
    let v = u_view.az_peak[i32(u32(i) >> 2u)];
    let lane = i & 3;
    if (lane == 0) {
        return v.x;
    } else if (lane == 1) {
        return v.y;
    } else if (lane == 2) {
        return v.z;
    }
    return v.w;
}

fn sample_az_rms_smooth(u_norm: f32) -> f32 {
    let f = clamp(u_norm, 0.0, 1.0) * 63.0;
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, 63);
    return mix(fetch_az_rms(i0), fetch_az_rms(i1), fract(f));
}

fn sample_az_peak_smooth(u_norm: f32) -> f32 {
    let f = clamp(u_norm, 0.0, 1.0) * 63.0;
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, 63);
    return mix(fetch_az_peak(i0), fetch_az_peak(i1), fract(f));
}

fn palette_accent(mode_i: i32) -> vec3<f32> {
    if (mode_i == 1) {
        return vec3<f32>(0.20, 0.96, 0.60);
    }
    if (mode_i == 2) {
        return vec3<f32>(0.22, 0.78, 1.00);
    }
    if (mode_i == 3) {
        return vec3<f32>(1.00, 0.62, 0.18);
    }
    return vec3<f32>(0.22, 0.88, 0.82);
}

fn draw_panel_shell(px: vec2<f32>, rect: vec4<f32>, radius: f32, base_col: vec3<f32>) -> vec3<f32> {
    let center = rect.xy + rect.zw * 0.5;
    let d = sd_rounded_box(px - center, rect.zw * 0.5, radius);
    var col = base_col;
    if (d < 1.0) {
        let fill_cov = 1.0 - smoothstep(-0.5, 0.75, d);
        let top_grad = clamp(1.0 - (px.y - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
        let panel_bg = vec3<f32>(0.011, 0.015, 0.022) + vec3<f32>(0.006, 0.008, 0.011) * top_grad;
        col = mix(col, panel_bg, fill_cov);
        let border_cov = 1.0 - smoothstep(0.0, 1.15, abs(d + 0.5));
        let border_col = vec3<f32>(0.075, 0.105, 0.145);
        col = mix(col, border_col, border_cov * 0.85);
    }
    return col;
}

fn draw_scope_and_fan(px: vec2<f32>, base_col: vec3<f32>) -> vec3<f32> {
    let sc = u_view.scope.xy;
    let rad = max(u_view.scope.z, 16.0);
    let dp = px - sc;
    let dist = length(dp);
    let silent = u_view.state.x > 0.5;
    let mode_i = i32(round(u_view.state.y));
    let accent = palette_accent(mode_i);
    var col = base_col;

    // Outer recessed bezel collar & degree protractor ticks
    let outer_ring = dist - (rad + 7.0);
    let ring_cov = 1.0 - smoothstep(0.0, 1.25, abs(dist - rad));
    let bezel_cov = 1.0 - smoothstep(0.0, 1.4, abs(outer_ring));
    let ang_rad = atan2(dp.x, -dp.y); // 0 = Up (M), -pi/2 = Left (-S), +pi/2 = Right (+S)
    let ang_deg = degrees(ang_rad);

    // Subtle hairline rim glow around the CRT opening
    if (dist > rad - 1.0 && dist < rad + 18.0) {
        let bevel_t = clamp((dist - rad) / 14.0, 0.0, 1.0);
        let cavity_rim = mix(vec3<f32>(0.018, 0.024, 0.034), vec3<f32>(0.008, 0.011, 0.016), bevel_t);
        col = mix(col, cavity_rim, 0.65 * (1.0 - smoothstep(10.0, 17.5, dist - rad)));
    }

    // Protractor degree ticks (upper semicircle + lower symmetric mirror)
    if (dist >= rad - 1.0 && dist <= rad + 13.0) {
        let abs_deg = abs(ang_deg);
        let in_upper = dp.y <= 1.0;
        let step15 = abs(abs_deg - round(abs_deg / 15.0) * 15.0);
        let step5 = abs(abs_deg - round(abs_deg / 5.0) * 5.0);
        let step45 = abs(abs_deg - round(abs_deg / 45.0) * 45.0);
        let is_out_of_phase = in_upper && abs_deg > 46.5 && abs_deg < 89.5;
        let arc_px = (abs(step5) * 0.0174532925) * dist;
        let arc15_px = (abs(step15) * 0.0174532925) * dist;
        let arc45_px = (abs(step45) * 0.0174532925) * dist;

        let tick_len_5 = select(0.0, 5.0, dist <= rad + 5.0);
        let tick_len_15 = select(0.0, 9.0, dist <= rad + 9.0);
        let tick_len_45 = select(0.0, 12.0, dist <= rad + 12.0);
        let t5 = (1.0 - smoothstep(0.25, 1.0, arc_px)) * step(0.1, tick_len_5);
        let t15 = (1.0 - smoothstep(0.35, 1.15, arc15_px)) * step(0.1, tick_len_15);
        let t45 = (1.0 - smoothstep(0.45, 1.35, arc45_px)) * step(0.1, tick_len_45);

        let base_tick_col = select(vec3<f32>(0.15, 0.21, 0.28), vec3<f32>(0.44, 0.14, 0.19), is_out_of_phase);
        let major_tick_col = select(vec3<f32>(0.26, 0.36, 0.46), vec3<f32>(0.68, 0.20, 0.25), is_out_of_phase);
        col = mix(col, base_tick_col, t5 * 0.72);
        col = mix(col, major_tick_col, max(t15 * 0.85, t45));
    }

    // Obsidian CRT interior disc
    if (dist <= rad + 1.0) {
        let disc_cov = 1.0 - smoothstep(-0.5, 0.9, dist - rad);
        let vig = clamp(dist / rad, 0.0, 1.0);
        let crt_bg = mix(vec3<f32>(0.0055, 0.0090, 0.0135), vec3<f32>(0.0022, 0.0040, 0.0068), vig * vig);
        var scope_col = crt_bg;

        // Concentric linear dBFS calibration rings (-6, -12, -18, -24, plus faint -3)
        let r_norm = dist / rad;
        let d_6 = abs(r_norm - 0.501) * rad;
        let d_12 = abs(r_norm - 0.251) * rad;
        let d_18 = abs(r_norm - 0.126) * rad;
        let d_24 = abs(r_norm - 0.063) * rad;
        let d_3 = abs(r_norm - 0.708) * rad;

        let dash_angle = fract((ang_rad + 3.14159265) * 16.0 / 6.2831853);
        let dash = smoothstep(0.08, 0.18, dash_angle) * (1.0 - smoothstep(0.55, 0.65, dash_angle));
        let ring_grid = max(
            max(1.0 - smoothstep(0.0, 1.05, d_6), 1.0 - smoothstep(0.0, 1.05, d_12)),
            max(1.0 - smoothstep(0.0, 1.0, d_18), 1.0 - smoothstep(0.0, 1.0, d_24)),
        );
        let ring_3 = (1.0 - smoothstep(0.0, 1.0, d_3)) * dash * 0.55;
        let grat_col = vec3<f32>(0.055, 0.090, 0.125);
        scope_col = mix(scope_col, grat_col, max(ring_grid * 0.72, ring_3));

        // Internal M (x=0), S (y=0), and +/-45 deg L/R stereo boundary diagonals
        let dm = abs(dp.x);
        let ds = abs(dp.y);
        let dl = abs((dp.x + dp.y) * 0.70710678); // L axis: x = -y
        let dr = abs((dp.x - dp.y) * 0.70710678); // R axis: x = +y
        let axis_ms = max(1.0 - smoothstep(0.0, 1.05, dm), 1.0 - smoothstep(0.0, 1.05, ds));
        let axis_lr = max(1.0 - smoothstep(0.0, 1.05, dl), 1.0 - smoothstep(0.0, 1.05, dr));
        scope_col = mix(scope_col, vec3<f32>(0.078, 0.125, 0.165), axis_ms * 0.85);
        scope_col = mix(scope_col, vec3<f32>(0.095, 0.150, 0.180), axis_lr * 0.78);

        // Subtle phase-danger sector hatching on upper rim when |angle| > 45 deg
        if (dp.y <= 0.0 && abs(ang_deg) > 45.0 && r_norm > 0.88) {
            let warn_rim = smoothstep(0.88, 0.99, r_norm);
            scope_col = scope_col + vec3<f32>(0.032, 0.005, 0.008) * warn_rim;
        }

        // 64-spoke 180-deg stereo azimuth energy polar lobe (exact 0.0 radius in silence)
        if (u_view.scope.w > 0.5 && !silent && dp.y <= 0.5 && abs(ang_deg) <= 90.0) {
            let u_az = clamp((ang_deg + 90.0) / 180.0, 0.0, 1.0);
            let rms_val = sample_az_rms_smooth(u_az);
            let pk_val = sample_az_peak_smooth(u_az);
            let r_lobe = rms_val * rad * 0.86;
            let r_pk = pk_val * rad * 0.86;
            if (r_lobe > 1.0 && dist <= r_lobe + 1.0) {
                let lobe_fill = 1.0 - smoothstep(-0.5, 0.8, dist - r_lobe);
                let radial_t = clamp(dist / max(r_lobe, 1.0), 0.0, 1.0);
                let spoke_u = abs(fract(u_az * 63.0 + 0.5) - 0.5);
                let spoke_cov = (1.0 - smoothstep(0.0, 0.09, spoke_u)) * 0.65;
                let lobe_tint = mix(accent * 0.025, accent * 0.135, radial_t * radial_t);
                scope_col = scope_col + lobe_tint * lobe_fill * (0.48 + spoke_cov);
            }
            if (r_pk > 1.5) {
                let pk_line = 1.0 - smoothstep(0.0, 1.25, abs(dist - r_pk));
                scope_col = scope_col + mix(accent, vec3<f32>(0.90, 0.99, 0.95), 0.25) * pk_line * 0.56;
            }
        }

        // Composite 1024x1024 Rgba16Float Catmull-Rom phosphor lattice + subtle glass halation
        let uv_sc = vec2<f32>(0.5 + 0.5 * (dp.x / rad), 0.5 + 0.5 * (dp.y / rad));
        if (uv_sc.x >= 0.0 && uv_sc.x <= 1.0 && uv_sc.y >= 0.0 && uv_sc.y <= 1.0) {
            let ph_core = textureSampleLevel(t_phosphor, s_linear, uv_sc, 0.0).rgb;
            let h_off = 2.4 / 1024.0;
            let h0 = textureSampleLevel(t_phosphor, s_linear, clamp(uv_sc + vec2<f32>( h_off, 0.0), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
            let h1 = textureSampleLevel(t_phosphor, s_linear, clamp(uv_sc + vec2<f32>(-h_off, 0.0), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
            let h2 = textureSampleLevel(t_phosphor, s_linear, clamp(uv_sc + vec2<f32>(0.0,  h_off), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
            let h3 = textureSampleLevel(t_phosphor, s_linear, clamp(uv_sc + vec2<f32>(0.0, -h_off), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
            let halation = (h0 + h1 + h2 + h3) * 0.25;
            scope_col = scope_col + ph_core + halation * 0.20;
        }

        col = mix(col, scope_col, disc_cov);
    }

    col = mix(col, vec3<f32>(0.18, 0.25, 0.34), ring_cov * 0.90);
    col = mix(col, vec3<f32>(0.085, 0.115, 0.16), bezel_cov * 0.72);
    return col;
}

fn draw_left_correlometer(px: vec2<f32>, base_col: vec3<f32>) -> vec3<f32> {
    let rect = u_view.left_wing;
    if (rect.z < 40.0 || rect.w < 40.0) {
        return base_col;
    }
    var col = draw_panel_shell(px, rect, 8.0, base_col);
    let pad_x = clamp(rect.z * 0.08, 14.0, 34.0);
    let bar_x0 = rect.x + pad_x;
    let bar_w = max(rect.z - pad_x * 2.0, 20.0);
    let header_h = clamp(rect.w * 0.18, 32.0, 68.0);
    let body_y0 = rect.y + header_h;
    let body_h = max(rect.w - header_h - clamp(rect.w * 0.10, 18.0, 36.0), 32.0);
    let row_h = body_h * 0.25;
    let bar_h = clamp(row_h * 0.24, 6.0, 16.0);
    let silent = u_view.state.x > 0.5;
    let corr_v = u_view.corr_4;

    for (var b: i32 = 0; b < 4; b = b + 1) {
        let cy = floor(body_y0 + (f32(b) + 0.58) * row_h);
        let y0 = cy - floor(bar_h * 0.5);
        let in_y = px.y >= y0 && px.y < y0 + bar_h;
        let in_x = px.x >= bar_x0 && px.x <= bar_x0 + bar_w;
        let mid_x = floor(bar_x0 + bar_w * 0.5);

        // Recessed track & ticks
        if (in_x && in_y) {
            let u = (px.x - bar_x0) / bar_w;
            let track_bg = select(vec3<f32>(0.015, 0.008, 0.010), vec3<f32>(0.006, 0.012, 0.016), u >= 0.5);
            var bar_col = track_bg;

            var r_val = corr_v[b];
            if (silent) {
                r_val = 0.0;
            }
            let r_clamped = clamp(r_val, -1.0, 1.0);
            let marker_x = bar_x0 + (0.5 + 0.5 * r_clamped) * bar_w;

            // Active fill strictly 0.0 when silent
            if (!silent && abs(r_clamped) > 0.004) {
                if (r_clamped > 0.0 && px.x >= mid_x && px.x <= marker_x) {
                    let frac = clamp((px.x - mid_x) / (bar_w * 0.5), 0.0, 1.0);
                    let pos_c = mix(vec3<f32>(0.08, 0.72, 0.58), vec3<f32>(0.22, 0.92, 0.98), frac);
                    bar_col = pos_c * 0.95;
                } else if (r_clamped < 0.0 && px.x <= mid_x && px.x >= marker_x) {
                    let frac = clamp((mid_x - px.x) / (bar_w * 0.5), 0.0, 1.0);
                    let neg_c = mix(vec3<f32>(0.96, 0.52, 0.16), vec3<f32>(0.95, 0.22, 0.34), frac);
                    bar_col = neg_c * 1.05;
                }
            }

            // Ballistic pointer tick (neutral dim 0.0 rest tick in silence)
            let d_mark = abs(px.x - marker_x);
            if (d_mark <= 1.6) {
                let tick_c = select(
                    vec3<f32>(0.96, 0.99, 1.00),
                    vec3<f32>(0.24, 0.30, 0.38),
                    silent,
                );
                bar_col = mix(bar_col, tick_c, 1.0 - smoothstep(0.6, 1.6, d_mark));
            }
            col = bar_col;
        }

        // Scale ticks (-1, -0.5, 0, +0.5, +1) beneath each track
        let tick_y = y0 + bar_h + 2.0;
        if (px.y >= tick_y && px.y < tick_y + 4.0) {
            for (var k: i32 = 0; k < 5; k = k + 1) {
                let tx = floor(bar_x0 + (f32(k) * 0.25) * bar_w);
                if (abs(px.x - tx) < 0.75) {
                    col = select(vec3<f32>(0.16, 0.22, 0.30), vec3<f32>(0.34, 0.44, 0.54), k == 2);
                }
            }
        }
    }
    return col;
}

fn draw_right_meters(px: vec2<f32>, base_col: vec3<f32>) -> vec3<f32> {
    let rect = u_view.right_wing;
    if (rect.z < 40.0 || rect.w < 40.0) {
        return base_col;
    }
    var col = draw_panel_shell(px, rect, 8.0, base_col);
    let pad_x = clamp(rect.z * 0.10, 14.0, 36.0);
    let header_h = clamp(rect.w * 0.20, 44.0, 96.0);
    let footer_h = clamp(rect.w * 0.14, 34.0, 68.0);
    let m_top = rect.y + header_h;
    let m_bot = rect.y + rect.w - footer_h;
    let m_h = max(m_bot - m_top, 24.0);
    let area_x = rect.x + pad_x;
    let area_w = max(rect.z - pad_x * 2.0, 24.0);
    let col_step = area_w * 0.25;
    let bar_w = clamp(floor(col_step * 0.52), 8.0, 34.0);
    let silent = u_view.state.x > 0.5;
    let lvls_v = u_view.meter_lvl;
    let pks_v = u_view.meter_peak;

    // dB guide hairlines (-6, -12, -18, -24, -36, -48 dBFS)
    if (px.x >= area_x && px.x <= area_x + area_w && px.y >= m_top && px.y <= m_bot) {
        let db_marks = array<f32, 6>(0.90, 0.80, 0.70, 0.60, 0.40, 0.20);
        for (var d: i32 = 0; d < 6; d = d + 1) {
            let gy = floor(m_bot - db_marks[d] * m_h);
            if (abs(px.y - gy) < 0.65) {
                col = mix(col, vec3<f32>(0.08, 0.115, 0.155), 0.75);
            }
        }
    }

    // Quad vertical L / R / M / S segmented dBFS bargraphs
    for (var ch: i32 = 0; ch < 4; ch = ch + 1) {
        let cx = floor(area_x + (f32(ch) + 0.5) * col_step);
        let x0 = cx - floor(bar_w * 0.5);
        if (px.x >= x0 && px.x < x0 + bar_w && px.y >= m_top && px.y <= m_bot) {
            let v_norm = clamp((m_bot - px.y) / m_h, 0.0, 1.0);
            let seg_pitch = clamp(floor(m_h / 28.0), 3.0, 8.0);
            let seg_y = (m_bot - px.y) % seg_pitch;
            let in_seg = seg_y < max(seg_pitch - 1.5, 1.5);
            let lvl = select(clamp(lvls_v[ch], 0.0, 1.0), 0.0, silent);
            let pk = select(clamp(pks_v[ch], 0.0, 1.0), 0.0, silent);

            // Base cavity
            col = vec3<f32>(0.005, 0.009, 0.014);
            if (in_seg) {
                var lit_c: vec3<f32>;
                if (v_norm < 0.62) {
                    lit_c = vec3<f32>(0.10, 0.78, 0.68);
                } else if (v_norm < 0.84) {
                    lit_c = vec3<f32>(0.24, 0.96, 0.58);
                } else if (v_norm < 0.94) {
                    lit_c = vec3<f32>(0.98, 0.72, 0.16);
                } else {
                    lit_c = vec3<f32>(0.98, 0.22, 0.30);
                }
                if (!silent && v_norm <= lvl) {
                    col = lit_c * 1.08;
                } else {
                    col = lit_c * 0.025;
                }
            }
            if (!silent && pk > 0.01) {
                let pk_y = floor(m_bot - pk * m_h);
                if (abs(px.y - pk_y) <= 1.2) {
                    let pk_c = select(vec3<f32>(0.94, 0.99, 1.00), vec3<f32>(1.00, 0.36, 0.40), pk > 0.92);
                    col = pk_c * 1.25;
                }
            }
        }
    }

    // Bottom bipolar L <-> R balance bar
    let bal_y = floor(m_bot + footer_h * 0.46);
    let bal_h = clamp(floor(footer_h * 0.16), 5.0, 10.0);
    if (px.x >= area_x && px.x <= area_x + area_w && px.y >= bal_y && px.y < bal_y + bal_h) {
        let mid_x = floor(area_x + area_w * 0.5);
        col = vec3<f32>(0.006, 0.011, 0.016);
        let bal = select(clamp(u_view.state.w, -1.0, 1.0), 0.0, silent);
        let marker_x = area_x + (0.5 + 0.5 * bal) * area_w;
        if (!silent && abs(bal) > 0.006) {
            if ((bal > 0.0 && px.x >= mid_x && px.x <= marker_x)
                || (bal < 0.0 && px.x <= mid_x && px.x >= marker_x))
            {
                col = vec3<f32>(0.20, 0.86, 0.96) * 0.90;
            }
        }
        if (abs(px.x - marker_x) <= 1.2) {
            col = select(vec3<f32>(0.96, 0.99, 1.00), vec3<f32>(0.24, 0.30, 0.38), silent);
        }
    }
    return col;
}

@fragment
fn fs_main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let vp = u_view.viewport.xy;
    let px = pos.xy;
    let uv = px / max(vp, vec2<f32>(1.0));

    // Matte obsidian studio console chassis with ultra-subtle horizontal anodized grain
    let grain = (hash12(vec2<f32>(floor(px.y), 17.0)) - 0.5) * 0.0014;
    let v_grad = clamp(1.0 - uv.y, 0.0, 1.0);
    var col = vec3<f32>(0.0065, 0.0090, 0.0135) + vec3<f32>(0.0030, 0.0042, 0.0060) * v_grad + grain;

    col = draw_scope_and_fan(px, col);
    if (u_view.viewport.w > 0.5) {
        col = draw_left_correlometer(px, col);
        col = draw_right_meters(px, col);
    }

    // 1:1 native physical-pixel static silkscreen overlay
    let silk_cov = textureSampleLevel(t_silk, s_linear, uv, 0.0).r;
    let silk_tint = vec3<f32>(0.64, 0.74, 0.84);
    col = mix(col, silk_tint, silk_cov * 0.88);

    // Dynamic 1:1 AUTO-GAIN readout strip inside Right Wing header
    let ds = u_view.dyn_strip;
    if (u_view.viewport.w > 0.5 && ds.z > 4.0 && ds.w > 4.0) {
        if (px.x >= ds.x && px.x < ds.x + ds.z && px.y >= ds.y && px.y < ds.y + ds.w) {
            let suv = (px - ds.xy) / ds.zw;
            let dc = textureSampleLevel(t_dyn_strip, s_linear, suv, 0.0).r;
            let mode_i = i32(round(u_view.state.y));
            let strip_tint = mix(vec3<f32>(0.76, 0.88, 0.96), palette_accent(mode_i), 0.35);
            col = mix(col, strip_tint, dc * 0.95);
        }
    }

    return vec4<f32>(max(col, vec3<f32>(0.0)), 1.0);
}
