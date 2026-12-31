// Bespoke Photorealistic 2.5D Light-Transport Shader: Technics SH-8066
// Signature 1985 "Technics Brown" dark quartz umber-bronze brushed aluminum fascia,
// 3 Lanczos-3 mipmapped Nano-Banana decals (Technics silver badge, SH-8066 white+gold
// model silkscreen, DIRECT TOUCH EQ · 8-MEMORY copper-gold frame), silver-trimmed
// smoked-glass 12+1 fluorescent VFD cavity, flush smoked-acrylic 12x13 capacitive
// Direct-Touch coordinate grid with live EQ node dots & trace curve, machined chrome
// 1/4-inch MIC jack, and 17 tactile micro-switches with recessed LED bars.

struct TechnicsSh8066Uniform {
    canvas_and_mode: vec4<f32>,     // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    deck_rect: vec4<f32>,           // [deck_x, deck_y, deck_w, deck_h]
    fascia_rect: vec4<f32>,         // [rx, ry, rw, rh]
    vfd_rect: vec4<f32>,            // [vx, vy, vw, vh]
    touch_pad_rect: vec4<f32>,      // [tx, ty, tw, th]
    touch_grid_rect: vec4<f32>,     // [gx, gy, gw, gh]
    seams_and_scale: vec4<f32>,     // [util_seam_x, bay_seam_x, header_rule_y, unit_s]
    groove_and_flags: vec4<f32>,    // [lower_groove_y, end_bevel_w, audio_energy, locked_01]
    flags_b: vec4<f32>,             // [channel_mode, eq_on_01, hover_btn, hover_touch_01]
    technics_decal_rect: vec4<f32>, // [x, y, w, h]
    model_decal_rect: vec4<f32>,    // [x, y, w, h]
    touch_badge_rect: vec4<f32>,    // [x, y, w, h]
    mic_jack: vec4<f32>,            // [cx, cy, r, 0.0]
    eq_l_db: array<vec4<f32>, 3>,
    eq_r_db: array<vec4<f32>, 3>,
    buttons: array<vec4<f32>, 17>,
    btn_states: array<vec4<f32>, 17>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: TechnicsSh8066Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_technics: texture_2d<f32>;
@group(0) @binding(6) var t_decal_model: texture_2d<f32>;
@group(0) @binding(7) var t_decal_touch: texture_2d<f32>;
@group(0) @binding(8) var s_mat: sampler;
@group(0) @binding(9) var t_mat_al_black: texture_2d<f32>;

struct VsOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    let x = f32((vid << 1u) & 2u);
    let y = f32(vid & 2u);
    var out: VsOut;
    out.pos = vec4<f32>(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
    out.uv = vec2<f32>(x, y);
    return out;
}

const TAU: f32 = 6.28318530;

fn sq(x: f32) -> f32 {
    return x * x;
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
    let disc = max(b * b - 4.0 * a * c, 0.0);
    return max((-b + sqrt(disc)) / max(2.0 * a, 1.0e-5), 0.0);
}

fn srgb_to_aces_hdr(c_srgb: vec3<f32>) -> vec3<f32> {
    let lin = vec3<f32>(
        srgb_ch_to_lin(c_srgb.r),
        srgb_ch_to_lin(c_srgb.g),
        srgb_ch_to_lin(c_srgb.b),
    );
    return vec3<f32>(aces_inv_ch(lin.r), aces_inv_ch(lin.g), aces_inv_ch(lin.b));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn dist_to_segment(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0e-5), 0.0, 1.0);
    return length(pa - ba * h);
}

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(127.1, 311.7));
    p += dot(p, p + vec2<f32>(34.23, 34.23));
    return fract(p.x * p.y);
}

fn value_noise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (vec2<f32>(3.0) - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2<f32>(1.0, 0.0));
    let c = hash21(i + vec2<f32>(0.0, 1.0));
    let d = hash21(i + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn read12(arr: array<vec4<f32>, 3>, i: i32) -> f32 {
    let idx = clamp(i, 0, 11);
    switch (idx) {
        case 0: { return arr[0].x; }
        case 1: { return arr[0].y; }
        case 2: { return arr[0].z; }
        case 3: { return arr[0].w; }
        case 4: { return arr[1].x; }
        case 5: { return arr[1].y; }
        case 6: { return arr[1].z; }
        case 7: { return arr[1].w; }
        case 8: { return arr[2].x; }
        case 9: { return arr[2].y; }
        case 10: { return arr[2].z; }
        default: { return arr[2].w; }
    }
}

fn sample_display_crisp(px: f32, py: f32, rect: vec4<f32>) -> vec3<f32> {
    let dims = textureDimensions(t_disp);
    let dw = f32(dims.x);
    let dh = f32(dims.y);
    let lx = px - rect.x;
    let ly = py - rect.y;
    let rw = max(rect.z, 1.0);
    let rh = max(rect.w, 1.0);
    if (abs(rw - dw) < 1.5 && abs(rh - dh) < 1.5) {
        let tx = clamp(i32(floor(lx)), 0, i32(dims.x) - 1);
        let ty = clamp(i32(floor(ly)), 0, i32(dims.y) - 1);
        return max(textureLoad(t_disp, vec2<i32>(tx, ty), 0).rgb, vec3<f32>(0.0));
    }
    let u = clamp(lx / rw, 0.0, 1.0);
    let v = clamp(ly / rh, 0.0, 1.0);
    return max(textureSampleLevel(t_disp, s_lin, vec2<f32>(u, v), 0.0).rgb, vec3<f32>(0.0));
}

fn sample_deck_silk(px: f32, py: f32, deck: vec4<f32>) -> f32 {
    let dims = textureDimensions(t_silk);
    let ix = i32(floor(px - deck.x));
    let iy = i32(floor(py - deck.y));
    if (ix < 0 || ix >= i32(dims.x) || iy < 0 || iy >= i32(dims.y)) {
        return 0.0;
    }
    return clamp(textureLoad(t_silk, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn snap_decal_rect(rect: vec4<f32>, tex: texture_2d<f32>) -> vec4<f32> {
    if (rect.z <= 1.0 || rect.w <= 1.0) {
        return vec4<f32>(0.0);
    }
    let dims = textureDimensions(tex);
    let ar = f32(dims.x) / max(f32(dims.y), 1.0);
    let dh = max(round(rect.w), 1.0);
    let dw = max(dh * ar, 1.0);
    return vec4<f32>(round(rect.x), round(rect.y), dw, dh);
}

fn decal_uv(px: f32, py: f32, srect: vec4<f32>) -> vec2<f32> {
    return vec2<f32>(
        (px - srect.x) / max(srect.z, 1.0),
        (py - srect.y) / max(srect.w, 1.0),
    );
}

fn blend_decal_sampled(
    base_col: vec3<f32>,
    px: f32,
    py: f32,
    srect: vec4<f32>,
    s_pm: vec4<f32>,
    sh_a: f32,
    cast_ao: bool,
) -> vec3<f32> {
    if (srect.z <= 1.0 || srect.w <= 1.0) {
        return base_col;
    }
    var col = base_col;
    if (cast_ao) {
        let sh_u = (px - srect.x) / srect.z;
        let sh_v = (py - 1.5 - srect.y) / srect.w;
        if (sh_u >= 0.0 && sh_u <= 1.0 && sh_v >= 0.0 && sh_v <= 1.0) {
            col *= (1.0 - clamp(sh_a * 0.56, 0.0, 0.72));
        }
    }
    let u = (px - srect.x) / srect.z;
    let v = (py - srect.y) / srect.w;
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.88));
        let hdr_rgb = clamp(
            vec3<f32>(aces_inv_ch(lin_rgb.r), aces_inv_ch(lin_rgb.g), aces_inv_ch(lin_rgb.b)),
            vec3<f32>(0.0),
            vec3<f32>(0.98),
        );
        col = col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return min(col, vec3<f32>(0.98));
}

fn sample_cavity_radiance(u_norm: f32) -> vec3<f32> {
    let z = clamp(u_norm, 0.0, 1.0) * 3.0;
    let i0 = u32(floor(z));
    let i1 = min(i0 + 1u, 3u);
    let f = fract(z);
    let c0 = u_fp.cavity_radiance[i0];
    let c1 = u_fp.cavity_radiance[i1];
    return mix(c0.rgb * c0.w, c1.rgb * c1.w, f);
}

// 1985 "Technics Brown" dark quartz umber-bronze brushed aluminum fascia (~#26201D base sRGB)
// detail-modulated by the seamless brushed-aluminum optical tile and micro-height gradient.
fn shade_technics_brown(
    px: f32,
    py: f32,
    rect: vec4<f32>,
    al_tex: vec4<f32>,
    al_grad: vec2<f32>,
) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_aces_hdr(vec3<f32>(0.150, 0.125, 0.112));

    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let tile_ratio = clamp(al_lum / 0.0162, 0.64, 1.44);
    let groove_ao = 0.88 + 0.24 * al_tex.a;
    let r3 = value_noise(vec2<f32>(px * 0.0022 + 5.7, py * 0.14));
    let streak = (tile_ratio - 1.0) * 0.42 + (r3 - 0.5) * 0.038;

    let softbox = 0.84 + 0.36 * exp(-sq((v - 0.14) * 2.15))
        + 0.18 * exp(-sq((u - 0.38) * 1.9))
        + 0.10 * exp(-sq((u - 0.82) * 2.4))
        - 0.22 * pow(v, 1.85);
    var col = base * (softbox * (1.0 + streak) * groove_ao);

    let n_al = normalize(vec3<f32>(-al_grad.x * 0.32, -al_grad.y * 2.10, 1.0));
    let ndh_g = max(dot(n_al, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0);
    col += vec3<f32>(0.018, 0.015, 0.011) * pow(ndh_g, 24.0) * smoothstep(0.86, 0.05, v);

    // Warm bronze-champagne anodized horizontal specular micro-filaments
    let fine_hi = smoothstep(0.58, 0.96, al_tex.a);
    col += vec3<f32>(0.0068, 0.0055, 0.0040) * fine_hi * smoothstep(0.82, 0.0, v);
    return min(col, vec3<f32>(0.96));
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let px = in.pos.x;
    let py = in.pos.y;
    let s = max(u_fp.seams_and_scale.w, 0.4);

    // Sample seamless optical material tile & micro-height gradient in uniform control flow.
    let mat_scale = max(s, 0.75);
    let al_uv = vec2<f32>(px, py) / (320.0 * mat_scale);
    let al_tex = textureSampleBias(t_mat_al_black, s_mat, al_uv, -0.25);
    let al_grad = vec2<f32>(dpdx(al_tex.a), dpdy(al_tex.a));

    // BareSpectrum Mode: edge-to-edge 1:1 native physical-pixel Technics VFD
    if (!is_fp) {
        let active_rect = vec4<f32>(0.0, 0.0, vp_w, vp_h);
        let c = sample_display_crisp(px, py, active_rect);
        return vec4<f32>(clamp(c, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
    }

    // Unconditionally sample all 3 Lanczos-3 mipmapped Nano-Banana decals in uniform control flow
    let srect_tech = snap_decal_rect(u_fp.technics_decal_rect, t_decal_technics);
    let srect_mod = snap_decal_rect(u_fp.model_decal_rect, t_decal_model);
    let srect_touch = snap_decal_rect(u_fp.touch_badge_rect, t_decal_touch);

    let smp_tech = textureSampleBias(t_decal_technics, s_decal, decal_uv(px, py, srect_tech), -0.45);
    let smp_tech_sh = textureSampleBias(t_decal_technics, s_decal, decal_uv(px, py - 1.5, srect_tech), -0.45).a;
    let smp_mod = textureSampleBias(t_decal_model, s_decal, decal_uv(px, py, srect_mod), -0.45);
    let smp_touch = textureSampleBias(t_decal_touch, s_decal, decal_uv(px, py, srect_touch), -0.45);

    let deck = u_fp.deck_rect;
    let rx = u_fp.fascia_rect.x;
    let ry = u_fp.fascia_rect.y;
    let rw = u_fp.fascia_rect.z;
    let rh = u_fp.fascia_rect.w;
    let vfd = u_fp.vfd_rect;
    let tpad = u_fp.touch_pad_rect;
    let tgrid = u_fp.touch_grid_rect;

    let util_seam_x = floor(u_fp.seams_and_scale.x) + 0.5;
    let bay_seam_x = floor(u_fp.seams_and_scale.y) + 0.5;
    let header_rule_y = floor(u_fp.seams_and_scale.z) + 0.5;

    let lower_groove_y = floor(u_fp.groove_and_flags.x) + 0.5;
    let end_bevel_w = max(u_fp.groove_and_flags.y, 2.0);
    let locked = u_fp.groove_and_flags.w > 0.5;

    let ch_mode = i32(round(u_fp.flags_b.x));
    let eq_on = u_fp.flags_b.y > 0.5;
    let hover_btn = i32(round(u_fp.flags_b.z));
    let hover_touch = u_fp.flags_b.w > 0.5;

    // 1. Warm-dark acoustic studio backdrop (#080707)
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.032, 0.028, 0.026));
    let rib_pitch = clamp(18.0 * s, 12.0, 30.0);
    let rib_phase = (px / rib_pitch) * TAU;
    let rib_n = normalize(vec3<f32>(sin(rib_phase) * 0.36, 0.0, 1.0));
    let bg_light = normalize(vec3<f32>(-0.24, -0.46, 0.85));
    let rib_shade = 0.58 + 0.82 * max(dot(rib_n, bg_light), 0.0);
    let wall_spot = 0.82 + 0.58 * exp(-sq((in.uv.x - 0.5) * 1.55) - sq((in.uv.y - 0.44) * 1.75));
    let vig = clamp(1.0 - 0.42 * pow(length((in.uv - vec2<f32>(0.5, 0.50)) * vec2<f32>(1.1, 1.35)), 1.6), 0.30, 1.0);
    var col = min(bg_base * rib_shade * wall_spot * vig, vec3<f32>(0.98));

    // 2. Multi-radius AO cast drop shadow behind full-metal chassis
    let f_center = vec2<f32>(rx + rw * 0.5, ry + rh * 0.5);
    let f_half = vec2<f32>(rw * 0.5, rh * 0.5);
    let d_deck = sd_round_box(vec2<f32>(px, py) - f_center, f_half, 3.0 * s);
    let d_sh_mid = sd_round_box(vec2<f32>(px - 3.0 * s, py - 10.0 * s) - f_center, f_half, 5.5 * s);
    let d_sh_wide = sd_round_box(vec2<f32>(px - 5.0 * s, py - 24.0 * s) - f_center, f_half, 9.5 * s);
    let sh_contact = exp(-max(d_deck, 0.0) / max(4.5 * s, 1.0)) * 0.78;
    let sh_mid = exp(-max(d_sh_mid, 0.0) / max(20.0 * s, 1.0)) * 0.58;
    let sh_wide = exp(-max(d_sh_wide, 0.0) / max(52.0 * s, 1.0)) * 0.40;
    col *= (1.0 - clamp(sh_contact + sh_mid + sh_wide, 0.0, 0.92));

    // Low-profile warm bronze-champagne isolation feet
    let foot_h = 6.0 * s;
    if (py >= ry + rh - 1.0 && py <= ry + rh + foot_h) {
        let foot_w = 78.0 * s;
        let f_l_x = rx + 50.0 * s;
        let f_r_x = rx + rw - 50.0 * s - foot_w;
        let in_l = px >= f_l_x && px <= f_l_x + foot_w;
        let in_r = px >= f_r_x && px <= f_r_x + foot_w;
        if (in_l || in_r) {
            let fx = select(px - f_r_x, px - f_l_x, in_l);
            let fnx = (fx / foot_w - 0.5) * 2.0;
            let foot_c = srgb_to_aces_hdr(vec3<f32>(0.095, 0.080, 0.070)) * (0.65 + 0.45 * (1.0 - fnx * fnx));
            let lip = smoothstep(ry + rh + foot_h - 2.0 * s, ry + rh + foot_h - 0.5 * s, py);
            let foot_lip = srgb_to_aces_hdr(vec3<f32>(0.36, 0.29, 0.22)) * lip * (1.0 - 0.4 * abs(fnx));
            col = mix(col, min(foot_c + foot_lip, vec3<f32>(0.98)), 0.96);
        }
    }

    if (d_deck >= 1.0) {
        return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(0.98)), 1.0);
    }

    // 3. Brushed "Technics Brown" umber-bronze aluminum fascia
    let fp_mask = 1.0 - smoothstep(-0.5, 0.5, d_deck);
    var pcol = shade_technics_brown(px, py, u_fp.fascia_rect, al_tex, al_grad);

    let top_dist = py - ry;
    let bot_dist = (ry + rh) - py;
    let left_dist = px - rx;
    let right_dist = (rx + rw) - px;

    // 45-degree machined top & bottom specular bronze-silver chamfer lips
    let top_cham = 1.0 - smoothstep(0.0, 2.2 * s, top_dist);
    pcol += vec3<f32>(0.42, 0.36, 0.30) * exp(-sq(top_dist / max(1.1 * s, 0.9))) * 0.65;
    pcol += vec3<f32>(0.09, 0.075, 0.06) * top_cham;
    pcol *= (1.0 - 0.58 * exp(-sq(bot_dist / max(1.5 * s, 1.0))));
    let bot_lip = exp(-sq((bot_dist - 2.2 * s) / max(0.95 * s, 0.7)));
    pcol += vec3<f32>(0.24, 0.20, 0.16) * bot_lip * 0.62;

    // Subtle anodized bronze-silver vertical end bevels
    let edge_d = min(left_dist, right_dist);
    if (edge_d < end_bevel_w + 1.5) {
        let bevel_t = 1.0 - smoothstep(0.0, end_bevel_w, edge_d);
        let side_tint = srgb_to_aces_hdr(vec3<f32>(0.22, 0.185, 0.162));
        pcol = mix(pcol, side_tint, bevel_t * 0.65);
        let seam_in = exp(-sq((edge_d - end_bevel_w) / 0.85));
        pcol *= (1.0 - 0.45 * seam_in);
        let outer_hi = exp(-sq(edge_d / 0.85));
        pcol += vec3<f32>(0.28, 0.24, 0.20) * outer_hi * 0.55;
    }

    // Header champagne-bronze rule & lower switch-strip groove
    let d_hrule = abs(py - header_rule_y);
    if (d_hrule < 1.2 && px >= rx + 14.0 * s && px <= rx + rw - 14.0 * s) {
        let rm = 1.0 - smoothstep(0.0, 0.9, d_hrule);
        pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.42, 0.34, 0.25)), rm * 0.52);
    }
    let d_lgroove = abs(py - lower_groove_y);
    if (d_lgroove < 2.1 * s && px >= rx + 12.0 * s && px <= rx + rw - 12.0 * s) {
        let dark_m = exp(-sq((py - lower_groove_y) / max(0.85 * s, 0.7)));
        let spec_m = exp(-sq((py - (lower_groove_y + 1.4 * s)) / max(0.70 * s, 0.6)));
        pcol *= (1.0 - 0.68 * dark_m);
        pcol += vec3<f32>(0.24, 0.20, 0.15) * spec_m * 0.48;
    }

    // Vertical machined seams separating utility column, VFD bay, and Direct-Touch bay
    let d_useam = abs(px - util_seam_x);
    if (d_useam < 2.0 * s && py >= header_rule_y && py <= ry + rh - 10.0 * s) {
        let gm = exp(-sq(d_useam / max(0.85 * s, 0.7)));
        let rm = exp(-sq((px - (util_seam_x + 1.3 * s)) / max(0.65 * s, 0.55)));
        pcol *= (1.0 - 0.58 * gm);
        pcol += vec3<f32>(0.22, 0.185, 0.155) * rm * 0.40;
    }
    let d_bseam = abs(px - bay_seam_x);
    if (d_bseam < 2.0 * s && py >= 10.0 * s + ry && py <= ry + rh - 10.0 * s) {
        let gm = exp(-sq(d_bseam / max(0.85 * s, 0.7)));
        let rm = exp(-sq((px - (bay_seam_x + 1.3 * s)) / max(0.65 * s, 0.55)));
        pcol *= (1.0 - 0.62 * gm);
        pcol += vec3<f32>(0.22, 0.185, 0.155) * rm * 0.42;
    }
    pcol = min(pcol, vec3<f32>(0.98));

    // 4. All 3 Nano-Banana Header Decals (strictly <= 0.98 linear HDR, 0 bloom fog)
    pcol = blend_decal_sampled(pcol, px, py, srect_tech, smp_tech, smp_tech_sh, true);
    pcol = blend_decal_sampled(pcol, px, py, srect_mod, smp_mod, 0.0, false);
    pcol = blend_decal_sampled(pcol, px, py, srect_touch, smp_touch, 0.0, false);

    // 5. Left Utility Column: Machined Silver 1/4-inch MIC Calibration Jack (RP-3800E)
    let mc = u_fp.mic_jack.xy;
    let mr = max(u_fp.mic_jack.z, 4.0);
    let d_mic = length(vec2<f32>(px, py) - mc);
    if (d_mic < mr + 4.5 * s) {
        let sh_m = exp(-max(d_mic - mr, 0.0) / max(2.2 * s, 1.0)) * 0.58;
        pcol *= (1.0 - sh_m * smoothstep(mr - 0.5, mr + 0.5, d_mic));
        if (d_mic < mr + 0.8) {
            let mm = 1.0 - smoothstep(mr - 0.5, mr + 0.5, d_mic);
            let rn = d_mic / mr;
            let ang = atan2(py - mc.y, px - mc.x);
            let brushed_rad = 0.86 + 0.14 * sin(ang * 2.0 - 0.7) + 0.05 * cos(rn * 36.0);
            var jc = srgb_to_aces_hdr(vec3<f32>(0.68, 0.68, 0.70)) * brushed_rad;
            // Inner threaded nut chamfer ring
            if (rn < 0.76 && rn > 0.56) {
                let ring_n = abs(rn - 0.66) / 0.10;
                jc = srgb_to_aces_hdr(vec3<f32>(0.48, 0.48, 0.51)) * (0.75 + 0.35 * (1.0 - ring_n)) * brushed_rad;
            } else if (rn <= 0.56 && rn > 0.40) {
                // Dark bronze sleeve lip
                jc = srgb_to_aces_hdr(vec3<f32>(0.18, 0.17, 0.17)) * (0.8 + 0.3 * sin(ang - 1.2));
            } else if (rn <= 0.40) {
                // Deep 6.35mm bore hole
                let bore_d = rn / 0.40;
                jc = srgb_to_aces_hdr(vec3<f32>(0.015, 0.014, 0.014)) * (0.4 + 0.6 * bore_d * bore_d);
            }
            let edge_spec = exp(-sq((rn - 0.94) / 0.06)) * 0.25;
            jc = min(jc + vec3<f32>(edge_spec), vec3<f32>(0.98));
            pcol = mix(pcol, jc, mm);
        }
    }

    // 6. Recessed Silver-Rimmed Smoked-Glass Fluorescent VFD Window + Live 4-Zone Cavity Radiosity
    let vc = vec2<f32>(vfd.x + vfd.z * 0.5, vfd.y + vfd.w * 0.5);
    let vh = vec2<f32>(vfd.z * 0.5, vfd.w * 0.5);
    let bev = 5.0 * s;
    let d_vfd = sd_round_box(vec2<f32>(px, py) - vc, vh, 2.0 * s);
    let u_disp = clamp((px - vfd.x) / max(vfd.z, 1.0), 0.0, 1.0);
    let cav_rad = sample_cavity_radiance(u_disp);

    if (d_vfd > 0.0 && d_vfd < 28.0 * s) {
        let aniso = 0.75 + 0.50 * al_tex.a;
        let graze = exp(-d_vfd / max(10.5 * s, 1.0)) * smoothstep(28.0 * s, 0.0, d_vfd) * aniso;
        pcol = min(pcol + min(cav_rad * (0.032 * graze), vec3<f32>(0.035)), vec3<f32>(0.96));
    }

    if (d_vfd < bev + 5.0 * s) {
        if (d_vfd > -0.6) {
            let in_bev = smoothstep(-0.5, 0.5, d_vfd) * (1.0 - smoothstep(-0.5, 0.5, d_vfd - bev));
            let rel = vec2<f32>(px - vc.x, py - vc.y);
            let is_top = (abs(rel.y) - vh.y) >= (abs(rel.x) - vh.x) && rel.y < 0.0;
            let is_bot = (abs(rel.y) - vh.y) >= (abs(rel.x) - vh.x) && rel.y > 0.0;
            let t_wall = 1.0 - clamp(d_vfd / max(bev, 1.0), 0.0, 1.0);
            var bc = srgb_to_aces_hdr(vec3<f32>(0.11, 0.10, 0.095));
            if (is_bot) {
                bc = srgb_to_aces_hdr(vec3<f32>(0.28, 0.26, 0.24))
                    + min(cav_rad * (0.16 * (0.45 + 0.55 * t_wall)), vec3<f32>(0.16));
            } else if (!is_top) {
                bc = srgb_to_aces_hdr(vec3<f32>(0.17, 0.155, 0.145))
                    + min(cav_rad * (0.11 * (0.40 + 0.60 * t_wall)), vec3<f32>(0.16));
            } else {
                bc += min(cav_rad * (0.065 * (0.35 + 0.65 * t_wall)), vec3<f32>(0.12));
            }
            // Crisp 1.0 px silver-rimmed inner window trim
            let rim = 1.0 - smoothstep(0.0, 1.0, abs(d_vfd - 0.8));
            bc = mix(bc, srgb_to_aces_hdr(vec3<f32>(0.68, 0.65, 0.60)), rim * 0.72);
            bc = min(bc, vec3<f32>(0.96));
            pcol = mix(pcol, bc, in_bev);
            let out_ao = smoothstep(bev, bev + 4.0 * s, d_vfd);
            pcol *= mix(0.84, 1.0, select(1.0, out_ao, d_vfd >= bev));
        }
        if (d_vfd < 0.7) {
            let v_mask = 1.0 - smoothstep(-0.5, 0.5, d_vfd);
            let vfd_c = sample_display_crisp(px, py, vfd);
            pcol = mix(pcol, vfd_c, v_mask);
        }
    }

    // 7. Flush Smoked-Acrylic Interactive 12x13 DIRECT-TOUCH Graphic Equalization Matrix
    let deck_silk_cov = sample_deck_silk(px, py, deck);
    let tc = vec2<f32>(tpad.x + tpad.z * 0.5, tpad.y + tpad.w * 0.5);
    let th_v = vec2<f32>(tpad.z * 0.5, tpad.w * 0.5);
    let d_tp = sd_round_box(vec2<f32>(px, py) - tc, th_v, 2.0 * s);
    let copper_gold = srgb_to_aces_hdr(vec3<f32>(0.76, 0.56, 0.34));
    let champagne = srgb_to_aces_hdr(vec3<f32>(0.88, 0.76, 0.56));
    let silver_rim = srgb_to_aces_hdr(vec3<f32>(0.66, 0.63, 0.58));
    let aqua_dot = srgb_to_aces_hdr(vec3<f32>(0.24, 0.95, 0.82));
    let amber_dot = srgb_to_aces_hdr(vec3<f32>(1.00, 0.65, 0.22));
    let lock_tint = srgb_to_aces_hdr(vec3<f32>(0.90, 0.24, 0.20));

    if (d_tp < 4.5 * s) {
        // Outer silver/copper recessed trim bezel
        let trim_m = 1.0 - smoothstep(0.0, 1.3 * s, abs(d_tp - 1.1 * s));
        let trim_col = select(mix(silver_rim, copper_gold, 0.38), mix(silver_rim, aqua_dot, 0.35), hover_touch && !locked);
        pcol = mix(pcol, min(trim_col, vec3<f32>(0.98)), trim_m * 0.82);

        if (d_tp < 0.7) {
            let tm = 1.0 - smoothstep(-0.5, 0.5, d_tp);
            let tu = clamp((px - tpad.x) / max(tpad.z, 1.0), 0.0, 1.0);
            let tv = clamp((py - tpad.y) / max(tpad.w, 1.0), 0.0, 1.0);

            // Glossy dark smoked bronze-black acrylic plate
            var ac = srgb_to_aces_hdr(vec3<f32>(0.052, 0.043, 0.039));
            let sheen = exp(-sq((tu * 0.82 + tv * 0.55 - 0.58) / 0.16)) * 0.018
                + exp(-sq((tu * 0.82 + tv * 0.55 - 0.72) / 0.06)) * 0.012;
            ac += vec3<f32>(0.95, 0.86, 0.74) * sheen;

            // Fine 1.0 px inner copper hairline border inside the acrylic
            let d_inner = abs(d_tp + 2.0 * s);
            if (d_inner < 1.0) {
                ac = mix(ac, copper_gold * 0.55, (1.0 - d_inner) * 0.65);
            }

            // 12x13 Coordinate Grid
            let gx = tgrid.x;
            let gy = tgrid.y;
            let gw = max(tgrid.z, 1.0);
            let gh = max(tgrid.w, 1.0);
            let col_w = gw / 12.0;
            let row_h = gh / 13.0;

            if (px >= gx - 2.0 && px <= gx + gw + 2.0 && py >= gy - 2.0 && py <= gy + gh + 2.0) {
                let lx = px - gx;
                let ly = py - gy;

                // Subtle alternating vertical zone tint so columns read effortlessly
                let b_idx = clamp(i32(floor(lx / col_w)), 0, 11);
                if ((b_idx & 1) == 1) {
                    ac *= 1.08;
                }

                // Crisp 1.0 px vertical band centerlines (through cell centers where touch nodes live)
                let col_phase = lx - (floor(lx / col_w) + 0.5) * col_w;
                let v_line_d = abs(col_phase);
                if (v_line_d < 0.85 && ly >= 0.0 && ly <= gh) {
                    ac = mix(ac, copper_gold * 0.62, 1.0 - smoothstep(0.0, 0.80, v_line_d));
                }

                // Crisp 1.0 px horizontal dB lines (row 0 = +12, row 6 = 0 dB bolder, row 12 = -12)
                let r_idx = clamp(i32(floor(ly / row_h)), 0, 12);
                let row_phase = ly - (f32(r_idx) + 0.5) * row_h;
                let h_line_d = abs(row_phase);
                let is_zero = r_idx == 6;
                let is_maj = r_idx == 0 || r_idx == 3 || r_idx == 6 || r_idx == 9 || r_idx == 12;
                let h_thick = select(0.75, 1.25, is_zero);
                if (h_line_d < h_thick && lx >= 0.0 && lx <= gw) {
                    let h_col = select(
                        select(copper_gold * 0.44, champagne * 0.66, is_maj),
                        champagne * 0.92,
                        is_zero,
                    );
                    ac = mix(ac, h_col, 1.0 - smoothstep(0.0, h_thick, h_line_d));
                }

                // Fine capacitive intersection nodes at every 12x13 crossing
                let cap_node_r = clamp(min(col_w, row_h) * 0.085, 1.2, 2.5);
                let node_d = length(vec2<f32>(col_phase, row_phase));
                if (node_d < cap_node_r + 0.8) {
                    let nm = 1.0 - smoothstep(cap_node_r - 0.5, cap_node_r + 0.5, node_d);
                    ac = mix(ac, select(copper_gold * 0.78, champagne * 0.94, is_maj), nm * 0.88);
                }

                // Connecting hairline EQ trace across adjacent bands (clamped <= 0.98)
                let b_left = clamp(i32(floor((lx - col_w * 0.5) / col_w)), 0, 11);
                let b_right = clamp(b_left + 1, 0, 11);
                let p_l0 = vec2<f32>(gx + (f32(b_left) + 0.5) * col_w, gy + (6.5 - read12(u_fp.eq_l_db, b_left) * 0.5) * row_h);
                let p_l1 = vec2<f32>(gx + (f32(b_right) + 0.5) * col_w, gy + (6.5 - read12(u_fp.eq_l_db, b_right) * 0.5) * row_h);
                let p_r0 = vec2<f32>(gx + (f32(b_left) + 0.5) * col_w, gy + (6.5 - read12(u_fp.eq_r_db, b_left) * 0.5) * row_h);
                let p_r1 = vec2<f32>(gx + (f32(b_right) + 0.5) * col_w, gy + (6.5 - read12(u_fp.eq_r_db, b_right) * 0.5) * row_h);

                if (eq_on) {
                    let seg_w = max(1.1 * s * 0.48, 0.95);
                    if (ch_mode == 1) {
                        let dr = dist_to_segment(vec2<f32>(px, py), p_r0, p_r1);
                        if (dr < seg_w + 0.8) {
                            ac = mix(ac, amber_dot * 0.90, (1.0 - smoothstep(seg_w - 0.5, seg_w + 0.5, dr)) * 0.72);
                        }
                    } else {
                        let dl = dist_to_segment(vec2<f32>(px, py), p_l0, p_l1);
                        if (dl < seg_w + 0.8) {
                            let tc_l = select(aqua_dot * 0.92, lock_tint * 0.75, locked);
                            ac = mix(ac, tc_l, (1.0 - smoothstep(seg_w - 0.5, seg_w + 0.5, dl)) * 0.76);
                        }
                        if (ch_mode == 2 && (abs(p_l0.y - p_r0.y) > 0.5 || abs(p_l1.y - p_r1.y) > 0.5)) {
                            let dr = dist_to_segment(vec2<f32>(px, py), p_r0, p_r1);
                            if (dr < seg_w + 0.8) {
                                ac = mix(ac, amber_dot * 0.86, (1.0 - smoothstep(seg_w - 0.5, seg_w + 0.5, dr)) * 0.68);
                            }
                        }
                    }
                }

                // Active visual EQ node micro-indicator dots at this column
                let db_l = clamp(read12(u_fp.eq_l_db, b_idx), -12.0, 12.0);
                let db_r = clamp(read12(u_fp.eq_r_db, b_idx), -12.0, 12.0);
                let node_l = vec2<f32>(gx + (f32(b_idx) + 0.5) * col_w, gy + (6.5 - db_l * 0.5) * row_h);
                let node_r = vec2<f32>(gx + (f32(b_idx) + 0.5) * col_w, gy + (6.5 - db_r * 0.5) * row_h);
                let dot_rad = clamp(min(col_w, row_h) * 0.25, 2.8, 5.8);

                if (eq_on && ch_mode == 2 && abs(db_l - db_r) > 0.5) {
                    let dr_dot = length(vec2<f32>(px, py) - node_r);
                    if (dr_dot < dot_rad + 2.5) {
                        let halo = exp(-sq(dr_dot / max(dot_rad * 1.4, 1.0))) * 0.28;
                        ac += amber_dot * halo;
                        let dm = 1.0 - smoothstep(dot_rad - 0.7, dot_rad + 0.4, dr_dot);
                        ac = mix(ac, amber_dot * 0.96, dm);
                    }
                }
                if (eq_on) {
                    let primary = select(node_l, node_r, ch_mode == 1);
                    let p_tint = select(
                        select(aqua_dot, amber_dot, ch_mode == 1),
                        lock_tint,
                        locked,
                    );
                    let dp = length(vec2<f32>(px, py) - primary);
                    if (dp < dot_rad + 3.0) {
                        let halo = exp(-sq(dp / max(dot_rad * 1.5, 1.0))) * 0.34;
                        ac += p_tint * halo;
                        let dm = 1.0 - smoothstep(dot_rad - 0.6, dot_rad + 0.4, dp);
                        let ring = 1.0 - smoothstep(0.0, 1.0, abs(dp - dot_rad * 0.85));
                        ac = mix(ac, min(p_tint * 0.98, vec3<f32>(0.98)), dm);
                        ac = mix(ac, champagne * 0.98, ring * 0.45);
                    }
                }
            }

            // Crisp 1:1 copper-gold / champagne dB & Hz legends printed on the acrylic
            let grid_ink = min(champagne * 0.98, vec3<f32>(0.98));
            ac = mix(ac, grid_ink, deck_silk_cov * 0.96);

            pcol = mix(pcol, min(ac, vec3<f32>(0.98)), tm);
        }
    }

    // 8. All 17 Tactile Micro-Switches + Recessed Acrylic LED Bars
    var btn_cap_mask = 0.0;
    for (var bi = 0; bi < 17; bi = bi + 1) {
        let b = u_fp.buttons[bi];
        if (b.z <= b.x) { continue; }
        let b_cx = (b.x + b.z) * 0.5;
        let b_cy = (b.y + b.w) * 0.5;
        let b_hw = (b.z - b.x) * 0.5;
        let b_hh = (b.w - b.y) * 0.5;
        let led_st = u_fp.btn_states[bi];
        let led_amt = clamp(led_st.x, 0.0, 1.0);
        let is_lit = led_amt > 0.05;
        let led_col = led_st.yzw;
        let is_hov = bi == hover_btn;
        let has_top_led = bi <= 15;

        let top_margin = select(4.5 * s, 12.0 * s, has_top_led);
        if (px < b.x - 4.5 * s || px > b.z + 4.5 * s || py < b.y - top_margin || py > b.w + 4.5 * s) {
            continue;
        }

        // Recessed LED bar above switches 0..=15
        if (has_top_led) {
            let lw = min(13.0 * s, max(6.0 * s, (b.z - b.x) * 0.34));
            let lh = 2.4 * s;
            let ly = b.y - 5.4 * s;
            let d_lens = sd_round_box(vec2<f32>(px - b_cx, py - ly), vec2<f32>(lw * 0.5, lh * 0.5), 0.6 * s);
            if (is_lit) {
                let dx_l = (px - b_cx) / max(lw * 0.9, 1.0);
                let dy_l = (py - ly) / max(lh * 2.6, 1.0);
                pcol = min(pcol + led_col * exp(-(dx_l * dx_l * 1.1 + dy_l * dy_l * 0.9)) * 0.25 * led_amt, vec3<f32>(0.98));
            }
            if (d_lens < 1.3 * s) {
                let housing_m = 1.0 - smoothstep(-0.5, 0.5, d_lens - 0.8 * s);
                pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.020, 0.017, 0.015)), housing_m);
                let lens_m = 1.0 - smoothstep(-0.5, 0.5, d_lens);
                if (is_lit) {
                    let core = exp(-sq((py - ly) / max(lh * 0.32, 0.4)));
                    let c_on = mix(led_col * (0.62 + 1.05 * led_amt), vec3<f32>(2.20, 2.15, 2.05) * led_amt, core * 0.42);
                    pcol = mix(pcol, c_on, lens_m);
                } else {
                    let c_off = srgb_to_aces_hdr(max(led_col * 0.14, vec3<f32>(0.050, 0.036, 0.030)));
                    pcol = mix(pcol, c_off, lens_m);
                }
            }
        }

        // Recessed gap well + flat rectangular Technics brown micro-button keycap
        let d_btn = sd_round_box(vec2<f32>(px - b_cx, py - b_cy), vec2<f32>(b_hw, b_hh), 1.5 * s);
        if (d_btn < 2.0 * s) {
            if (d_btn > -0.5) {
                let well_m = 1.0 - smoothstep(-0.5, 0.5, d_btn - 1.0 * s);
                pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.016, 0.014, 0.012)), well_m * 0.90);
            }
            if (d_btn < 0.6) {
                let bm = 1.0 - smoothstep(-0.5, 0.5, d_btn);
                let bu = clamp((px - b.x) / max(b.z - b.x, 1.0), 0.0, 1.0);
                let bv = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);

                let base_idle = select(vec3<f32>(0.185, 0.155, 0.138), vec3<f32>(0.215, 0.180, 0.158), bi == 0);
                let base_hov = vec3<f32>(0.265, 0.225, 0.195);
                let cap_base = select(srgb_to_aces_hdr(base_idle), srgb_to_aces_hdr(base_hov), is_hov);
                let grain = 1.0 + (hash21(vec2<f32>(floor(px * 0.03), floor(py))) - 0.5) * 0.045;
                let grad_v = mix(1.22, 0.76, bv);
                var bc = cap_base * grad_v * grain;

                if (is_lit && has_top_led) {
                    bc += led_col * exp(-bv * 4.2) * 0.16 * led_amt * exp(-sq((bu - 0.5) * 2.2));
                }
                // Crisp machined top bevel & bottom shadow lip
                bc += vec3<f32>(0.34, 0.29, 0.24) * exp(-sq((py - b.y) / max(0.85 * s, 0.7))) * 0.50;
                bc *= (1.0 - 0.40 * smoothstep(b.w - 1.8 * s, b.w, py));
                // Subtle silver-rimmed bezel outline on POWER push switch
                if (bi == 0) {
                    let s_rim = 1.0 - smoothstep(0.0, 0.9, abs(d_btn + 0.5));
                    bc = mix(bc, silver_rim * 0.85, s_rim * 0.70);
                }
                if (is_hov) {
                    bc += vec3<f32>(0.18, 0.34, 0.30) * exp(-sq((d_btn + 0.6) / 0.75));
                }
                bc = min(bc, vec3<f32>(0.98));

                let ink = min(
                    select(
                        srgb_to_aces_hdr(vec3<f32>(0.88, 0.83, 0.74)),
                        srgb_to_aces_hdr(vec3<f32>(0.98, 0.95, 0.88)),
                        is_lit || is_hov,
                    ),
                    vec3<f32>(0.98),
                );
                bc = mix(bc, ink, deck_silk_cov * 0.96);
                pcol = mix(pcol, bc, bm);
                btn_cap_mask = max(btn_cap_mask, bm);
            }
        }
    }

    // 9. 1:1 live deck-space panel silkscreen typography (outside acrylic touch pad & buttons)
    let in_tpad = select(0.0, 1.0, d_tp < 0.7);
    let panel_silk = deck_silk_cov * (1.0 - btn_cap_mask) * (1.0 - in_tpad);
    let k_ink = min(srgb_to_aces_hdr(vec3<f32>(0.84, 0.76, 0.62)), vec3<f32>(0.98));
    pcol = mix(pcol, k_ink, panel_silk * 0.94);

    col = mix(col, pcol, fp_mask);
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
