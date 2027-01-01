// Bespoke Photorealistic 2.5D Fascia: 2007 Sony Rolly SEP-10BT Kinetic Ovoid & Studio Telemetry Cradle
// Upper glossy pearl-white ovoid + articulating opposing servo acoustic wing flaps revealing 20mm
// neodymium driver grilles + twin elastomer drive wheels & 700-color RGB LED bands, docked inside
// a machined obsidian-titanium studio telemetry cradle framing the recessed smoked Micro-OEL window.

struct SonyRollyUniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    cradle_rect: vec4<f32>,
    saddle_rect: vec4<f32>,
    ovoid_center_radii: vec4<f32>,
    led_rings_x: vec4<f32>,
    sony_badge_rect: vec4<f32>,
    model_silk_rect: vec4<f32>,
    disp_bezel_rect: vec4<f32>,
    disp_rect: vec4<f32>,
    ring_focus_knob: vec4<f32>,
    wing_and_phase: vec4<f32>, // [wing_l, wing_r, wheel_phase_l, wheel_phase_r]
    led_and_pal: vec4<f32>,    // [led_l, led_r, oel_palette, power_on]
    scale_and_hover: vec4<f32>, // [unit_s, hover_code, dimmer_gain, wing_hold]
    flags: vec4<f32>,          // [bt_stream_usb, vol_norm, wing_gain_norm, ring_focus_norm]
    wheels: array<vec4<f32>, 2>,
    ovoid_btns: array<vec4<f32>, 2>,
    dock_btns: array<vec4<f32>, 4>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SonyRollyUniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_sony: texture_2d<f32>;
@group(0) @binding(6) var t_decal_model: texture_2d<f32>;
@group(0) @binding(7) var s_mat: sampler;
@group(0) @binding(8) var t_mat_obsidian: texture_2d<f32>;
@group(0) @binding(9) var t_mat_silver: texture_2d<f32>;

struct VsOut { @builtin(position) pos: vec4<f32>, @location(0) uv: vec2<f32>, };

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    let x = f32((vid << 1u) & 2u);
    let y = f32(vid & 2u);
    var out: VsOut;
    out.pos = vec4<f32>(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
    out.uv = vec2<f32>(x, y);
    return out;
}

fn sq(x: f32) -> f32 { return x * x; }

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32, cap: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.90);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    return clamp((-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / max(2.0 * a, 1.0e-5), 0.0, cap);
}

fn srgb_to_hdr(cs: vec3<f32>, cap: f32) -> vec3<f32> {
    let lin = vec3<f32>(srgb_ch_to_lin(cs.r), srgb_ch_to_lin(cs.g), srgb_ch_to_lin(cs.b));
    return min(vec3<f32>(aces_inv_ch(lin.r, cap), aces_inv_ch(lin.g, cap), aces_inv_ch(lin.b, cap)), vec3<f32>(cap));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn sample_display_crisp(px: f32, py: f32, rect: vec4<f32>) -> vec3<f32> {
    let dims = textureDimensions(t_disp);
    let lx = px - rect.x;
    let ly = py - rect.y;
    let rw = max(rect.z, 1.0);
    let rh = max(rect.w, 1.0);
    if (abs(rw - f32(dims.x)) < 1.5 && abs(rh - f32(dims.y)) < 1.5) {
        let tx = clamp(i32(floor(lx)), 0, i32(dims.x) - 1);
        let ty = clamp(i32(floor(ly)), 0, i32(dims.y) - 1);
        return max(textureLoad(t_disp, vec2<i32>(tx, ty), 0).rgb, vec3<f32>(0.0));
    }
    let uv_d = vec2<f32>(clamp(lx / rw, 0.0, 1.0), clamp(ly / rh, 0.0, 1.0));
    return max(textureSampleLevel(t_disp, s_lin, uv_d, 0.0).rgb, vec3<f32>(0.0));
}

fn sample_deck_silk(px: f32, py: f32, deck: vec4<f32>) -> f32 {
    let dims = textureDimensions(t_silk);
    let ix = i32(floor(px - deck.x));
    let iy = i32(floor(py - deck.y));
    if (ix < 0 || ix >= i32(dims.x) || iy < 0 || iy >= i32(dims.y)) { return 0.0; }
    return clamp(textureLoad(t_silk, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn blend_decal(base_col: vec3<f32>, px: f32, py: f32, rect: vec4<f32>, s_pm: vec4<f32>) -> vec3<f32> {
    let u = (px - rect.x) / max(rect.z, 1.0);
    let v = (py - rect.y) / max(rect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4) * 1.15, vec3<f32>(0.0), vec3<f32>(0.94));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_rgb.r, 1.5), aces_inv_ch(lin_rgb.g, 1.5), aces_inv_ch(lin_rgb.b, 1.5));
        return base_col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return base_col;
}

fn sample_cavity_radiance(u_norm: f32) -> vec3<f32> {
    let z = clamp(u_norm, 0.0, 1.0) * 3.0;
    let i0 = u32(floor(z));
    let i1 = min(i0 + 1u, 3u);
    let c0 = u_fp.cavity_radiance[i0];
    let c1 = u_fp.cavity_radiance[i1];
    return mix(c0.rgb * c0.w, c1.rgb * c1.w, fract(z));
}

fn palette_rgb(pal: f32) -> vec3<f32> {
    if (pal > 0.5 && pal < 1.5) {
        return vec3<f32>(0.26, 0.80, 1.00);
    } else if (pal >= 1.5) {
        return vec3<f32>(1.00, 0.72, 0.24);
    }
    return vec3<f32>(0.84, 0.94, 1.00);
}

fn shade_obsidian_titanium(px: f32, py: f32, rect: vec4<f32>, mat_tx: vec4<f32>) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let lum = dot(mat_tx.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let grain = (clamp(lum / 0.22, 0.80, 1.20) - 1.0) * 0.26;
    let softbox = 0.88 + 0.22 * exp(-sq((v - 0.14) * 3.2)) + 0.08 * exp(-sq((u - 0.45) * 2.0));
    let srgb = clamp(vec3<f32>(0.105, 0.118, 0.142) * softbox * (1.0 + grain), vec3<f32>(0.055, 0.064, 0.078), vec3<f32>(0.24, 0.27, 0.31));
    return srgb_to_hdr(srgb, 0.65);
}

fn shade_ring_knob(base_col: vec3<f32>, px: f32, py: f32, knob: vec4<f32>, s: f32, is_hover: bool, accent: vec3<f32>) -> vec3<f32> {
    let p = vec2<f32>(px - knob.x, py - knob.y);
    let r = knob.z;
    let dist = length(p);
    if (dist > r + 8.0 * s) { return base_col; }
    var col = base_col;
    let sh_d = length(vec2<f32>(p.x - 1.4 * s, p.y - 3.2 * s));
    col *= (1.0 - 0.48 * (1.0 - smoothstep(r * 0.84, r + 7.5 * s, sh_d)));
    if (dist <= r) {
        let ang = atan2(p.y, p.x);
        let knurl = 0.5 + 0.5 * cos(ang * 44.0);
        let rim = smoothstep(r * 0.78, r * 0.96, dist);
        let grad = 0.78 + 0.30 * (-(p.y / r) * 0.68 - (p.x / r) * 0.28);
        let cap_srgb = vec3<f32>(0.24, 0.27, 0.31) * grad * (1.0 - rim * 0.24 * (1.0 - knurl));
        col = srgb_to_hdr(cap_srgb, 0.75);
        let edge_hi = smoothstep(r - 1.8 * s, r - 0.5 * s, dist) * select(0.38, 0.88, is_hover);
        col = mix(col, srgb_to_hdr(vec3<f32>(0.78, 0.84, 0.90), 1.05), edge_hi * 0.55);
        let p_ang = -2.35 + knob.w * 4.70;
        let dir = vec2<f32>(cos(p_ang), sin(p_ang));
        let proj = dot(p, dir);
        let perp = abs(p.x * (-dir.y) + p.y * dir.x);
        if (proj > r * 0.22 && proj < r * 0.88 && perp < max(1.3 * s, 0.8)) {
            col = srgb_to_hdr(accent, 1.35);
        }
    }
    return col;
}

@fragment
fn fs_main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let px = pos.x;
    let py = pos.y;
    if (u_fp.canvas_and_mode.w < 0.5) {
        return vec4<f32>(sample_display_crisp(px, py, u_fp.disp_rect), 1.0);
    }

    let deck = u_fp.deck_rect;
    let s = max(u_fp.scale_and_hover.x, 0.25);
    let hover = i32(round(u_fp.scale_and_hover.y));
    let dimmer = clamp(u_fp.scale_and_hover.z, 0.35, 1.25);
    let wing_hold = u_fp.scale_and_hover.w > 0.5;
    let power_on = u_fp.led_and_pal.w > 0.5;
    let pal = u_fp.led_and_pal.z;
    let led_l = clamp(u_fp.led_and_pal.x, 0.0, 1.0) * dimmer;
    let led_r = clamp(u_fp.led_and_pal.y, 0.0, 1.0) * dimmer;
    let wing_l = clamp(u_fp.wing_and_phase.x, 0.0, 1.0);
    let wing_r = clamp(u_fp.wing_and_phase.y, 0.0, 1.0);
    let wphase_l = u_fp.wing_and_phase.z;
    let wphase_r = u_fp.wing_and_phase.w;
    let bt_usb = u_fp.flags.x > 0.5;
    let accent = palette_rgb(pal);

    // Uniform control-flow texture reads for WGSL derivative validity.
    let s_uv = vec2<f32>((px - u_fp.sony_badge_rect.x) / max(u_fp.sony_badge_rect.z, 1.0), (py - u_fp.sony_badge_rect.y) / max(u_fp.sony_badge_rect.w, 1.0));
    let m_uv = vec2<f32>((px - u_fp.model_silk_rect.x) / max(u_fp.model_silk_rect.z, 1.0), (py - u_fp.model_silk_rect.y) / max(u_fp.model_silk_rect.w, 1.0));
    let s_pm = textureSample(t_decal_sony, s_decal, clamp(s_uv, vec2<f32>(0.0), vec2<f32>(1.0)));
    let m_pm = textureSample(t_decal_model, s_decal, clamp(m_uv, vec2<f32>(0.0), vec2<f32>(1.0)));
    let mat_obs = textureSample(t_mat_obsidian, s_mat, vec2<f32>(px / (280.0 * s), py / (280.0 * s)));
    let mat_sil = textureSample(t_mat_silver, s_mat, vec2<f32>(px / (220.0 * s), py / (220.0 * s)));
    let silk = sample_deck_silk(px, py, deck);
    let sil_grain = (dot(mat_sil.rgb, vec3<f32>(0.299, 0.587, 0.114)) - 0.55) * 0.14;

    // Deep studio plinth gradient backdrop.
    let bg_v = clamp(py / max(u_fp.canvas_and_mode.y, 1.0), 0.0, 1.0);
    var col = srgb_to_hdr(mix(vec3<f32>(0.056, 0.064, 0.078), vec3<f32>(0.022, 0.026, 0.034), bg_v), 0.35);

    // Subtle softbox ambient glow behind the kinetic ovoid.
    let oc = u_fp.ovoid_center_radii;
    let amb_d = length(vec2<f32>((px - oc.x) / (oc.z * 2.4), (py - oc.y) / (oc.w * 1.9)));
    col += vec3<f32>(0.018, 0.022, 0.030) * exp(-amb_d * amb_d * 1.4);

    // ---- 1. LOWER OBSIDIAN-TITANIUM STUDIO TELEMETRY CRADLE ----
    let cr = u_fp.cradle_rect;
    let cr_c = vec2<f32>(cr.x + cr.z * 0.5, cr.y + cr.w * 0.5);
    let sd_cradle = sd_round_box(vec2<f32>(px, py) - cr_c, cr.zw * 0.5, 14.0 * s);
    let sd_sh = sd_round_box(vec2<f32>(px, py) - (cr_c + vec2<f32>(0.0, 12.0 * s)), cr.zw * 0.506, 16.0 * s);
    col *= (1.0 - 0.65 * (1.0 - smoothstep(-2.0 * s, 26.0 * s, sd_sh)));
    for (var fi: i32 = 0; fi < 2; fi = fi + 1) {
        let fx = cr.x + select(cr.z * 0.09, cr.z * 0.91, fi == 1);
        if (abs(px - fx) < 36.0 * s && py >= cr.y + cr.w - 2.0 * s && py <= cr.y + cr.w + 8.0 * s) {
            col = srgb_to_hdr(vec3<f32>(0.05, 0.055, 0.065), 0.18);
        }
    }

    if (sd_cradle <= 0.0) {
        col = shade_obsidian_titanium(px, py, cr, mat_obs);
        // Machined chamfer rim highlight.
        let rim_t = smoothstep(5.5 * s, 0.0, -sd_cradle);
        let top_lit = clamp(1.0 - (py - cr.y) / max(cr.w, 1.0), 0.0, 1.0);
        col = mix(col, srgb_to_hdr(vec3<f32>(0.36, 0.40, 0.46), 0.85), rim_t * (0.20 + 0.35 * top_lit));
        col = blend_decal(col, px, py, u_fp.sony_badge_rect, s_pm);
        col = blend_decal(col, px, py, u_fp.model_silk_rect, m_pm);

        // Concave titanium charging saddle & 3 gold pogo contacts.
        let sr = u_fp.saddle_rect;
        let sd_sad = sd_round_box(vec2<f32>(px - (sr.x + sr.z * 0.5), py - (sr.y + sr.w * 0.5)), sr.zw * 0.5, 10.0 * s);
        if (sd_sad <= 0.0) {
            let sv = clamp((py - sr.y) / max(sr.w, 1.0), 0.0, 1.0);
            let sad_ao = 0.55 + 0.45 * smoothstep(0.0, 0.9, sv);
            let sad_edge = smoothstep(0.0, 4.0 * s, -sd_sad);
            let sad_srgb = vec3<f32>(0.055, 0.062, 0.075) * sad_ao * (0.78 + 0.22 * sad_edge);
            col = srgb_to_hdr(sad_srgb, 0.45);
            for (var pi: i32 = -1; pi <= 1; pi = pi + 1) {
                let p_x = sr.x + sr.z * 0.5 + f32(pi) * 18.0 * s;
                let p_y = sr.y + sr.w * 0.72;
                let dp = vec2<f32>(px - p_x, py - p_y);
                let pd = length(dp);
                if (pd < 4.6 * s) {
                    col = srgb_to_hdr(vec3<f32>(0.10, 0.09, 0.08), 0.35);
                }
                if (pd < 3.2 * s) {
                    let pn = clamp(dp / max(3.2 * s, 1.0), vec2<f32>(-1.0), vec2<f32>(1.0));
                    let p_lit = 0.65 + 0.55 * max(dot(normalize(vec3<f32>(pn.x, pn.y, sqrt(max(1.0 - dot(pn, pn), 0.0)))), normalize(vec3<f32>(-0.35, -0.55, 0.76))), 0.0);
                    col = srgb_to_hdr(clamp(vec3<f32>(0.90, 0.68, 0.26) * p_lit, vec3<f32>(0.25), vec3<f32>(1.0)), 1.25);
                }
            }
        }

        // Recessed smoked-glass Micro-OEL bezel & 4-zone CavityRadiance4 chamfer bounce.
        let bez = u_fp.disp_bezel_rect;
        let sd_bez = sd_round_box(vec2<f32>(px - (bez.x + bez.z * 0.5), py - (bez.y + bez.w * 0.5)), bez.zw * 0.5, 9.0 * s);
        if (sd_bez <= 0.0) {
            col = srgb_to_hdr(vec3<f32>(0.040, 0.048, 0.060), 0.30);
            let dr = u_fp.disp_rect;
            let rad_u = clamp((px - dr.x) / max(dr.z, 1.0), 0.0, 1.0);
            let edge_d = min(min(abs(px - dr.x), abs(px - (dr.x + dr.z))), min(abs(py - dr.y), abs(py - (dr.y + dr.w))));
            let rad_mask = exp(-edge_d / max(11.0 * s, 2.0));
            col += sample_cavity_radiance(rad_u) * rad_mask * 0.22 * select(0.0, 1.0, power_on);
            if (px >= dr.x && px <= dr.x + dr.z && py >= dr.y && py <= dr.y + dr.w) {
                col = sample_display_crisp(px, py, dr);
            }
        }

        // Crisp 1:1 dock button & knob legends.
        col = mix(col, srgb_to_hdr(vec3<f32>(0.86, 0.90, 0.95), 1.05), silk * 0.90);

        // 4 machined dock keys (0=BT/STREAM, 1=MOTION SERVO, 2=OEL PALETTE, 3=DIMMER).
        for (var bi: i32 = 0; bi < 4; bi = bi + 1) {
            let b = u_fp.dock_btns[bi];
            let bc = vec2<f32>((b.x + b.z) * 0.5, (b.y + b.w) * 0.5);
            let bh = vec2<f32>((b.z - b.x) * 0.5, (b.w - b.y) * 0.5);
            let sd_k = sd_round_box(vec2<f32>(px, py) - bc, bh, 5.0 * s);
            if (sd_k <= 0.0) {
                let is_h = hover == bi;
                let key_top = 1.08 - 0.22 * clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);
                let base_k = clamp(vec3<f32>(0.165, 0.185, 0.215) * key_top + select(0.0, 0.075, is_h), vec3<f32>(0.08), vec3<f32>(0.42));
                var pip_col = accent;
                var pip_on = power_on;
                if (bi == 0) {
                    pip_col = select(vec3<f32>(0.24, 0.62, 1.00), vec3<f32>(0.24, 0.94, 0.72), bt_usb);
                } else if (bi == 1) {
                    pip_col = select(vec3<f32>(0.24, 0.96, 0.66), vec3<f32>(1.00, 0.68, 0.18), wing_hold);
                } else if (bi == 3) {
                    pip_on = power_on && dimmer > 0.5;
                }
                let rim_k = select(1.0, 0.72, sd_k > -1.7 * s);
                var k_hdr = srgb_to_hdr(base_k * rim_k, 0.85);
                if (px < b.x + 12.0 * s && abs(py - bc.y) < 3.0 * s && px > b.x + 6.0 * s) {
                    k_hdr = srgb_to_hdr(select(vec3<f32>(0.08, 0.10, 0.12), pip_col, pip_on), 1.35);
                }
                col = mix(k_hdr, srgb_to_hdr(vec3<f32>(0.90, 0.94, 0.98), 1.15), silk * 0.94);
            }
        }
        col = shade_ring_knob(col, px, py, u_fp.ring_focus_knob, s, hover == 30, accent);
    }

    // ---- 2. UPPER 2007 SONY ROLLY SEP-10BT KINETIC PEARL OVOID ASSEMBLY ----
    let rx_ov = max(oc.z, 1.0);
    let ry_ov = max(oc.w, 1.0);
    // Soft ambient shadow cast onto cradle saddle.
    let s_ao = length(vec2<f32>((px - oc.x) / (rx_ov * 1.18), (py - (oc.y + ry_ov * 0.96)) / (22.0 * s)));
    col *= (1.0 - 0.52 * exp(-s_ao * s_ao * 1.8) * step(cr.y - 10.0 * s, py));

    // Parabolic opposing silver-anodized servo wing hoods + recessed 20mm neodymium driver grilles.
    let core_half_w = rx_ov * 0.78;
    for (var side: i32 = 0; side < 2; side = side + 1) {
        let sgn = select(-1.0, 1.0, side == 1);
        let w_ang = select(wing_l, wing_r, side == 1);
        let hinge_x = oc.x + sgn * core_half_w;
        let open_dx = w_ang * 60.0 * s;
        let open_dy = -w_ang * 6.0 * s;
        let dome_rx = 34.0 * s + w_ang * 9.0 * s;
        let dome_ry = ry_ov * (0.88 - 0.06 * w_ang);

        // Dark recessed acoustic cavity & 20mm perforated neodymium driver revealed as wing opens.
        let cav_cx = hinge_x + sgn * (rx_ov * 0.14 + open_dx * 0.50);
        let cav_rx = max(open_dx * 0.58 + 18.0 * s, 10.0 * s);
        let cav_ry = ry_ov * 0.68;
        let cav_d = length(vec2<f32>((px - cav_cx) / cav_rx, (py - oc.y) / cav_ry));
        if (w_ang > 0.02 && cav_d <= 1.0 && sgn * (px - hinge_x) >= -2.0 * s) {
            let drv_cx = oc.x + sgn * (rx_ov * 0.90 + open_dx * 0.42);
            let drv_d = length(vec2<f32>((px - drv_cx) / (21.0 * s), (py - oc.y) / (29.0 * s)));
            var c_srgb = vec3<f32>(0.085, 0.095, 0.112) * (1.0 - 0.25 * cav_d);
            if (drv_d < 1.0) {
                let gx = fract((px - drv_cx) / max(3.6 * s, 2.0)) - 0.5;
                let gy = fract((py - oc.y) / max(3.6 * s, 2.0)) - 0.5;
                let perf = step(0.28, length(vec2<f32>(gx, gy)));
                let rim_ring = smoothstep(0.84, 0.94, drv_d);
                let cone_sh = 0.80 + 0.40 * (1.0 - drv_d);
                c_srgb = mix(vec3<f32>(0.07, 0.08, 0.10), vec3<f32>(0.42, 0.46, 0.52) * cone_sh, perf);
                c_srgb = mix(c_srgb, vec3<f32>(0.58, 0.62, 0.68), rim_ring * 0.65);
                if (drv_d < 0.36) {
                    c_srgb = vec3<f32>(0.76, 0.80, 0.86) * (0.78 + 0.34 * (1.0 - drv_d / 0.36));
                }
            }
            col = srgb_to_hdr(clamp(c_srgb, vec3<f32>(0.03), vec3<f32>(0.96)), 0.95);
        }

        // Outer parabolic silver-anodized wing flap (closes flush into ovoid when w_ang == 0).
        let hood_cx = hinge_x + sgn * (2.0 * s + open_dx);
        let hood_cy = oc.y + open_dy;
        let hx = (px - hood_cx) / max(dome_rx, 1.0);
        let hy = (py - hood_cy) / max(dome_ry, 1.0);
        let hd = hx * hx + hy * hy;
        if (hd <= 1.0 && sgn * hx >= -0.08) {
            let hz = sqrt(max(1.0 - hd, 0.0));
            let n = normalize(vec3<f32>(hx * 0.90, hy * 0.95, hz));
            let ndl = max(dot(n, normalize(vec3<f32>(-0.35, -0.58, 0.73))), 0.0);
            let spec = pow(max(dot(reflect(-normalize(vec3<f32>(-0.35, -0.58, 0.73)), n), vec3<f32>(0.0, 0.0, 1.0)), 0.0), 28.0);
            let fres = pow(1.0 - hz, 3.0);
            let sil_srgb = clamp(vec3<f32>(0.76, 0.79, 0.83) * (0.48 + 0.56 * ndl + sil_grain) + spec * 0.35 + fres * 0.14, vec3<f32>(0.24), vec3<f32>(0.97));
            col = srgb_to_hdr(sil_srgb, 1.45);
        }
    }

    // Central glossy Pearl-White ovoid core with 3D softbox anisotropic clearcoat shading.
    let ox = (px - oc.x) / rx_ov;
    let oy = (py - oc.y) / ry_ov;
    let od = ox * ox + oy * oy;
    if (od <= 1.0) {
        let oz = sqrt(max(1.0 - od, 0.0));
        let n = normalize(vec3<f32>(ox * 0.85, oy * 0.92, oz));
        let key_dir = normalize(vec3<f32>(-0.32, -0.62, 0.72));
        let rim_dir = normalize(vec3<f32>(0.45, 0.52, 0.72));
        let ndl = max(dot(n, key_dir), 0.0);
        let spec_soft = pow(max(dot(n, normalize(key_dir + vec3<f32>(0.0, 0.0, 1.0))), 0.0), 18.0);
        let spec_pin = pow(max(dot(n, normalize(key_dir + vec3<f32>(0.0, 0.0, 1.0))), 0.0), 72.0);
        let fres = pow(1.0 - oz, 3.2);
        let bounce_lo = max(dot(n, rim_dir), 0.0) * 0.14;
        var body_srgb = vec3<f32>(0.925, 0.920, 0.900) * (0.54 + 0.48 * ndl + bounce_lo) + vec3<f32>(0.98, 0.99, 1.0) * (spec_soft * 0.22 + spec_pin * 0.28 + fres * 0.12);

        // Subtle satin-titanium equatorial parting seam.
        if (abs(oy) < 0.018) {
            body_srgb = mix(body_srgb, vec3<f32>(0.48, 0.50, 0.54), 0.45);
        }
        // Subtle lower-shell reflection of active OEL palette.
        if (power_on && oy > 0.35) {
            body_srgb += accent * (led_l + led_r) * 0.055 * (oy - 0.35);
        }
        col = srgb_to_hdr(clamp(body_srgb, vec3<f32>(0.18), vec3<f32>(0.99)), 1.55);

        // Twin 700-color RGB LED light bands flanking the wheels.
        let rings = u_fp.led_rings_x;
        let in_ll = px >= rings.x && px <= rings.y;
        let in_lr = px >= rings.z && px <= rings.w;
        if (in_ll || in_lr) {
            let e_ring = select(led_r, led_l, in_ll);
            let ring_srgb = mix(vec3<f32>(0.18, 0.20, 0.24), accent * 1.15, clamp(e_ring * 1.25, 0.0, 1.0) * select(0.0, 1.0, power_on));
            col = srgb_to_hdr(ring_srgb, 1.85);
        }

        // Twin elastomer drive wheels (interactive volume / wing gain).
        for (var wi: i32 = 0; wi < 2; wi = wi + 1) {
            let wb = u_fp.wheels[wi];
            if (px >= wb.x && px <= wb.z && py >= wb.y && py <= wb.w) {
                let w_ph = select(wphase_r, wphase_l, wi == 0);
                let is_h = hover == (10 + wi);
                let rib = 0.5 + 0.5 * sin((py - wb.y) / max(5.2 * s, 2.0) * 3.14159 + w_ph);
                let wt = 0.58 + 0.42 * oz;
                let w_srgb = clamp((vec3<f32>(0.13, 0.145, 0.17) + vec3<f32>(0.08) * rib) * wt + select(0.0, 0.09, is_h), vec3<f32>(0.06), vec3<f32>(0.40));
                col = srgb_to_hdr(w_srgb, 0.72);
            }
        }

        // Translucent jewel PLAY / MOTION button & satin-ringed POWER / BT button.
        for (var oi: i32 = 0; oi < 2; oi = oi + 1) {
            let ob = u_fp.ovoid_btns[oi];
            let bc = vec2<f32>((ob.x + ob.z) * 0.5, (ob.y + ob.w) * 0.5);
            let bh = vec2<f32>((ob.z - ob.x) * 0.5, (ob.w - ob.y) * 0.5);
            let sd_o = sd_round_box(vec2<f32>(px, py) - bc, bh, bh.y * 0.75);
            if (sd_o <= 1.8 * s) {
                col *= mix(0.68, 1.0, smoothstep(-0.2 * s, 1.8 * s, sd_o));
            }
            if (sd_o <= 0.0) {
                let is_h = hover == (20 + oi);
                let bv = clamp((py - ob.y) / max(ob.w - ob.y, 1.0), 0.0, 1.0);
                let dome = 0.86 + 0.22 * (1.0 - bv);
                let top_gloss = exp(-sq((bv - 0.18) * 4.5)) * 0.20;
                let bezel_rim = smoothstep(-2.4 * s, -0.2 * s, sd_o);
                var b_srgb = select(vec3<f32>(0.22, 0.25, 0.29), vec3<f32>(0.78, 0.84, 0.90), oi == 0);
                if (oi == 0 && power_on) {
                    b_srgb = mix(b_srgb, select(accent, vec3<f32>(1.00, 0.68, 0.18), wing_hold), 0.36);
                } else if (oi == 1 && power_on) {
                    b_srgb = mix(b_srgb, vec3<f32>(0.22, 0.94, 0.62), 0.48);
                }
                b_srgb = b_srgb * dome + vec3<f32>(top_gloss) + select(0.0, 0.08, is_h);
                b_srgb = mix(b_srgb, b_srgb * 0.62 + vec3<f32>(0.16), bezel_rim * 0.65);
                b_srgb = clamp(b_srgb, vec3<f32>(0.08), vec3<f32>(0.99));
                let ink_c = select(vec3<f32>(0.94, 0.98, 1.00), vec3<f32>(0.10, 0.13, 0.17), oi == 0);
                col = srgb_to_hdr(mix(b_srgb, ink_c, silk * 0.90), 1.40);
            }
        }
    }

    // Small wheel legends strictly above wheels.
    if (py < oc.y - ry_ov * 0.78) {
        col = mix(col, srgb_to_hdr(vec3<f32>(0.72, 0.78, 0.86), 0.90), silk * 0.82);
    }

    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(4.5)), 1.0);
}
