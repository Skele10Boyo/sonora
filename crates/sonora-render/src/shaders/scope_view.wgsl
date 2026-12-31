// 1:1 native-DPI Tektronix 2465B / DPO7000 collimated CRT oscilloscope view shader (Pass E4).
// Single-draw fullscreen pass (dc = 1, tris = 2) compositing the 1536x768 Rgba16Float phosphor lattice,
// analytical 10x8 DIV internal SDF graticule, mineral-glass reflection ghost, and 1:1 fontdue readouts.

struct ScopeViewUniform {
    // [vp_w, vp_h, top_inset_px, all_cold_flag]
    viewport: vec4<f32>,
    // [x, y, w, h] active 10x8 DIV CRT aperture in physical pixels
    crt_rect: vec4<f32>,
    // [x, y, w, h] 1:1 native-DPI deck readout frame wrapping top margin + CRT + bottom margin
    deck_rect: vec4<f32>,
    // [trace_mode_f, trig_locked_f, is_silent_f, unpitched_active_f]
    state: vec4<f32>,
    // [top_margin_h, bot_margin_h, trig_badge_x0, trig_badge_x1]
    margins: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u_view: ScopeViewUniform;
@group(0) @binding(1) var t_phosphor: texture_2d<f32>;
@group(0) @binding(2) var t_deck: texture_2d<f32>;
@group(0) @binding(3) var s_linear: sampler;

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

fn draw_crt_aperture(px: vec2<f32>, base_col: vec3<f32>) -> vec3<f32> {
    let cr = u_view.crt_rect;
    let half_ext = cr.zw * 0.5;
    let center = cr.xy + half_ext;
    let local_p = px - center;
    let d_ap = sd_rounded_box(local_p, half_ext, 8.0);
    let d_bezel = sd_rounded_box(local_p, half_ext + vec2<f32>(9.0), 12.0);
    let mode_i = i32(round(u_view.state.x));
    let silent = u_view.state.z > 0.5;
    var col = base_col;

    // Machined anodized dark-slate bezel collar surrounding the CRT glass
    if (d_bezel < 1.5 && d_ap > -0.5) {
        let bezel_cov = 1.0 - smoothstep(-0.4, 0.8, d_bezel);
        let top_sheen = clamp(1.0 - (px.y - (cr.y - 9.0)) / max(cr.w + 18.0, 1.0), 0.0, 1.0);
        let collar = vec3<f32>(0.011, 0.016, 0.020) + vec3<f32>(0.008, 0.010, 0.012) * top_sheen;
        let outer_edge = 1.0 - smoothstep(0.0, 1.2, abs(d_bezel + 0.5));
        let inner_edge = 1.0 - smoothstep(0.0, 1.3, abs(d_ap - 0.5));
        col = mix(col, collar, bezel_cov);
        col = mix(col, vec3<f32>(0.085, 0.115, 0.135), outer_edge * 0.72);
        col = mix(col, vec3<f32>(0.15, 0.21, 0.22), inner_edge * 0.78);
    }

    // Crisp SDF trigger-level caret (▶) anchored on the left CRT bezel edge at y = 0.0 DIV
    let cy_zero = cr.y + cr.w * 0.5;
    let caret_dx = px.x - (cr.x - 10.5);
    let caret_dy = abs(px.y - cy_zero);
    if (caret_dx >= -1.0 && caret_dx <= 10.5 && caret_dy <= 7.0) {
        let tri_edge = caret_dy - (8.8 - caret_dx) * 0.62;
        if (tri_edge < 0.8) {
            let c_cov = (1.0 - smoothstep(-0.4, 0.7, tri_edge))
                * smoothstep(-0.5, 0.5, caret_dx);
            let trig_locked = u_view.state.y > 0.5;
            let unpitched = u_view.state.w > 0.5;
            let caret_c = select(
                select(vec3<f32>(0.36, 0.44, 0.50), vec3<f32>(0.96, 0.70, 0.18), unpitched),
                vec3<f32>(0.22, 0.96, 0.62),
                trig_locked,
            );
            col = mix(col, caret_c, c_cov * 0.95);
        }
    }

    if (d_ap > 1.0) {
        return col;
    }

    // Smoked-emerald / obsidian antireflective CRT glass cavity (#030709)
    let uv = clamp((px - cr.xy) / max(cr.zw, vec2<f32>(1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
    let vig = length((uv - vec2<f32>(0.5)) * vec2<f32>(1.65, 1.85));
    let bg_center = vec3<f32>(0.0117, 0.0275, 0.0353); // #030709-class smoked emerald CRT base (linear lifted slightly)
    let bg_edge = vec3<f32>(0.0028, 0.0068, 0.0096);
    var crt_col = mix(bg_center, bg_edge, clamp(vig * vig * 0.42, 0.0, 1.0));

    // Analytical 10x8 DIV internal collimated graticule (1.0 physical-pixel hairlines)
    let div_w = cr.z / 10.0;
    let div_h = cr.w / 8.0;
    let lx = px.x - cr.x;
    let ly = px.y - cr.y;

    let gx_idx = round(lx / div_w);
    let gy_idx = round(ly / div_h);
    let dx_maj = abs(lx - gx_idx * div_w);
    let dy_maj = abs(ly - gy_idx * div_h);
    let is_cx = abs(gx_idx - 5.0) < 0.1;
    let is_cy = abs(gy_idx - 4.0) < 0.1;

    let maj_x = 1.0 - smoothstep(0.0, 0.95, dx_maj);
    let maj_y = 1.0 - smoothstep(0.0, 0.95, dy_maj);
    let is_split_rail = (mode_i == 1 || mode_i == 3)
        && (abs(gy_idx - 2.0) < 0.1 || abs(gy_idx - 6.0) < 0.1);

    // Subtle edge-lit tungsten-amber (mode 2) or collimated cyan-emerald (modes 0,1,3) graticule
    let grat_tint = select(
        vec3<f32>(0.10, 0.24, 0.25),
        vec3<f32>(0.24, 0.19, 0.10),
        mode_i == 2,
    );
    let axis_tint = grat_tint * 1.65;
    let maj_cov = max(maj_x, maj_y);
    crt_col = mix(crt_col, grat_tint, maj_cov * 0.56);
    if (is_cx || is_cy || is_split_rail) {
        let ax_cov = max(select(0.0, maj_x, is_cx), select(0.0, maj_y, is_cy || is_split_rail));
        crt_col = mix(crt_col, axis_tint, ax_cov * 0.72);
    }

    // 5 minor tick subdivisions per division (0.2 DIV) along X = 5 DIV and Y = 0 DIV crosshairs
    let sub_w = div_w * 0.2;
    let sub_h = div_h * 0.2;
    let dist_sub_x = abs(lx - round(lx / sub_w) * sub_w);
    let dist_sub_y = abs(ly - round(ly / sub_h) * sub_h);
    let tick_len = clamp(min(div_w, div_h) * 0.055, 3.0, 7.0);
    if (abs(ly - cr.w * 0.5) <= tick_len) {
        let tx = 1.0 - smoothstep(0.0, 0.90, dist_sub_x);
        crt_col = mix(crt_col, axis_tint, tx * 0.80);
    }
    if (abs(lx - cr.z * 0.5) <= tick_len) {
        let ty = 1.0 - smoothstep(0.0, 0.90, dist_sub_y);
        crt_col = mix(crt_col, axis_tint, ty * 0.80);
    }

    // Tektronix 100%, 90%, 10%, and 0% dotted pulse rise-time markers on left vertical division
    if (lx >= 2.0 && lx <= div_w * 0.92) {
        let pulse_y0 = 1.0 * div_h;   // 100% (1 DIV down from top)
        let pulse_y1 = 1.6 * div_h;   // 90%
        let pulse_y2 = 6.4 * div_h;   // 10%
        let pulse_y3 = 7.0 * div_h;   // 0% (1 DIV up from bottom)
        let d_rise = min(
            min(abs(ly - pulse_y0), abs(ly - pulse_y1)),
            min(abs(ly - pulse_y2), abs(ly - pulse_y3)),
        );
        let dash = step(0.45, fract(lx / 6.0));
        let r_cov = (1.0 - smoothstep(0.0, 0.95, d_rise)) * dash;
        crt_col = mix(crt_col, axis_tint, r_cov * 0.65);
    }

    // Composite 1536x768 Rgba16Float DPO phosphor trace + soft halation + 1.5 px glass ghost (3%)
    if (!silent) {
        let ph_core = textureSampleLevel(t_phosphor, s_linear, uv, 0.0).rgb;
        let ghost_uv = clamp(uv + vec2<f32>(1.5, 1.5) / max(cr.zw, vec2<f32>(1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
        let ph_ghost = textureSampleLevel(t_phosphor, s_linear, ghost_uv, 0.0).rgb;
        let h_off = vec2<f32>(2.2 / 1536.0, 2.2 / 768.0);
        let h0 = textureSampleLevel(t_phosphor, s_linear, clamp(uv + vec2<f32>( h_off.x, 0.0), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
        let h1 = textureSampleLevel(t_phosphor, s_linear, clamp(uv + vec2<f32>(-h_off.x, 0.0), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
        let h2 = textureSampleLevel(t_phosphor, s_linear, clamp(uv + vec2<f32>(0.0,  h_off.y), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
        let h3 = textureSampleLevel(t_phosphor, s_linear, clamp(uv + vec2<f32>(0.0, -h_off.y), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
        let halation = (h0 + h1 + h2 + h3) * 0.25;
        crt_col = crt_col + ph_core + halation * 0.16 + ph_ghost * 0.03;
    }

    // Subtle internal glass corner vignette sheen (zero in interior trace zone)
    let ap_cov = 1.0 - smoothstep(-0.5, 0.9, d_ap);
    col = mix(col, crt_col, ap_cov);
    return col;
}

@fragment
fn fs_main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let vp = u_view.viewport.xy;
    let px = pos.xy;
    let uv = px / max(vp, vec2<f32>(1.0));

    // Matte obsidian Tektronix instrument chassis with subtle horizontal anodized grain
    let grain = (hash12(vec2<f32>(floor(px.y), 29.0)) - 0.5) * 0.0012;
    let v_grad = clamp(1.0 - uv.y, 0.0, 1.0);
    var col = vec3<f32>(0.0055, 0.0080, 0.0110) + vec3<f32>(0.0024, 0.0036, 0.0048) * v_grad + grain;

    col = draw_crt_aperture(px, col);

    // 1:1 native-DPI Tektronix character-generator readout overlay (deck_tex == deck_rect px)
    let dr = u_view.deck_rect;
    if (dr.z > 4.0 && dr.w > 4.0 && px.x >= dr.x && px.x < dr.x + dr.z && px.y >= dr.y && px.y < dr.y + dr.w) {
        let local_x = px.x - dr.x;
        let local_y = px.y - dr.y;
        let top_h = u_view.margins.x;
        let bot_y0 = dr.w - u_view.margins.y;
        if (local_y <= top_h + 1.0 || local_y >= bot_y0 - 1.0) {
            let duv = (px - dr.xy) / dr.zw;
            let cov = textureSampleLevel(t_deck, s_linear, duv, 0.0).r;
            if (cov > 0.001) {
                let mode_i = i32(round(u_view.state.x));
                let trig_locked = u_view.state.y > 0.5;
                let silent = u_view.state.z > 0.5;
                let unpitched = u_view.state.w > 0.5;
                let in_top = local_y <= top_h + 1.0;

                var tint = vec3<f32>(0.76, 0.90, 0.88);
                if (silent) {
                    tint = vec3<f32>(0.36, 0.44, 0.50);
                } else if (in_top && px.x >= u_view.margins.z && px.x <= u_view.margins.w) {
                    tint = select(
                        select(vec3<f32>(0.42, 0.50, 0.56), vec3<f32>(0.98, 0.72, 0.20), unpitched),
                        vec3<f32>(0.22, 0.98, 0.62),
                        trig_locked,
                    );
                } else if (in_top && local_x < dr.z * 0.40) {
                    if (mode_i == 3) {
                        tint = vec3<f32>(0.34, 0.98, 0.58);
                    } else if (mode_i == 2) {
                        tint = mix(vec3<f32>(0.24, 0.96, 0.62), vec3<f32>(0.98, 0.76, 0.18), step(dr.z * 0.18, local_x));
                    } else {
                        tint = mix(vec3<f32>(0.24, 0.96, 0.62), vec3<f32>(0.30, 0.78, 0.98), step(dr.z * 0.19, local_x));
                    }
                } else if (mode_i == 3) {
                    tint = vec3<f32>(0.32, 0.96, 0.56);
                } else if (!in_top) {
                    tint = vec3<f32>(0.84, 0.98, 0.90);
                }
                col = mix(col, tint, cov * 0.96);
            }
        }
    }

    return vec4<f32>(max(col, vec3<f32>(0.0)), 1.0);
}
