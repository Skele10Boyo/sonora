// Bespoke Photorealistic 2.5D Light-Transport Shader: Sony SEQ-711 Graphic Equalizer
// Sleek 1990s brushed black-anodized full-metal component (no wood side cheeks),
// 2 Lanczos-3 mipmapped Nano-Banana decals (reusing shared SONY chrome wordmark +
// SEQ-711 model silkscreen), deep chamfered dual-stereo smoked-glass VFD opening,
// sculpted 4-way ELECTRONIC CURSOR CONTROL pad with circular tactile dish, M1..M5
// memory row with ice-cyan LEDs, utility row, and lower-left switch strip.

struct SonySeq711Uniform {
    canvas_and_mode: vec4<f32>,   // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    deck_rect: vec4<f32>,         // [deck_x, deck_y, deck_w, deck_h]
    fascia_rect: vec4<f32>,       // [rx, ry, rw, rh]
    vfd_rect: vec4<f32>,          // [vx, vy, vw, vh]
    seams_and_scale: vec4<f32>,   // [bay_seam_x, header_rule_y, lower_groove_y, unit_s]
    bevel_and_flags: vec4<f32>,   // [end_bevel_w, dimmer_gain, audio_energy, eq_on_01]
    sony_emblem_rect: vec4<f32>,  // [x, y, w, h]
    model_decal_rect: vec4<f32>,  // [x, y, w, h]
    cursor_pad_rect: vec4<f32>,   // [x, y, w, h]
    cursor_center: vec4<f32>,     // [cx, cy, dish_r, hover_btn_idx]
    buttons: array<vec4<f32>, 17>,
    btn_states: array<vec4<f32>, 17>, // [led_amt, led_r, led_g, led_b]
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SonySeq711Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_sony: texture_2d<f32>;
@group(0) @binding(6) var t_decal_model: texture_2d<f32>;
@group(0) @binding(7) var s_mat: sampler;
@group(0) @binding(8) var t_mat_al_black: texture_2d<f32>;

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

// Chamfered octagon / stadium signed distance for the recessed Sony cursor control bezel.
fn sd_octa_box(p: vec2<f32>, b: vec2<f32>, c: f32) -> f32 {
    let d_box = sd_round_box(p, b, c * 0.45);
    let q = abs(p);
    let d_diag = (q.x + q.y - (b.x + b.y - c * 1.15)) * 0.70710678;
    return max(d_box, d_diag);
}

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(123.34, 456.21));
    p += dot(p, p + vec2<f32>(45.32, 45.32));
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
            col *= (1.0 - clamp(sh_a * 0.50, 0.0, 0.68));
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

// Brushed obsidian-black extruded aluminum fascia modulated by optical material tile & micro-grooves.
fn shade_brushed_obsidian(
    px: f32,
    py: f32,
    rect: vec4<f32>,
    al_tex: vec4<f32>,
    al_grad: vec2<f32>,
) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_aces_hdr(vec3<f32>(0.068, 0.075, 0.094));

    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let tile_ratio = clamp(al_lum / 0.0162, 0.62, 1.48);
    let groove_ao = 0.87 + 0.26 * al_tex.a;
    let r3 = value_noise(vec2<f32>(px * 0.002 + 7.4, py * 0.16));
    let scratch = (tile_ratio - 1.0) * 0.44 + (r3 - 0.5) * 0.036;

    let softbox = 0.82 + 0.36 * exp(-pow((v - 0.15) * 2.2, 2.0))
        + 0.14 * exp(-pow((u - 0.42) * 1.85, 2.0))
        - 0.24 * pow(v, 1.9);
    var col = base * (softbox * (1.0 + scratch) * groove_ao);

    let n_al = normalize(vec3<f32>(-al_grad.x * 0.32, -al_grad.y * 2.10, 1.0));
    let ndh_g = max(dot(n_al, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0);
    col += vec3<f32>(0.013, 0.015, 0.019) * pow(ndh_g, 24.0) * smoothstep(0.88, 0.05, v);

    let fine_hi = smoothstep(0.58, 0.96, al_tex.a);
    col += vec3<f32>(0.0038, 0.0044, 0.0056) * fine_hi * smoothstep(0.80, 0.0, v);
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

    // BareSpectrum Mode: edge-to-edge 1:1 native physical-pixel dual-stereo VFD
    if (!is_fp) {
        let active_rect = vec4<f32>(0.0, 0.0, vp_w, vp_h);
        let c = sample_display_crisp(px, py, active_rect);
        return vec4<f32>(clamp(c, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
    }

    // Unconditionally sample both Lanczos-3 mipmapped Nano-Banana decals in uniform control flow
    let srect_sony = snap_decal_rect(u_fp.sony_emblem_rect, t_decal_sony);
    let srect_mod = snap_decal_rect(u_fp.model_decal_rect, t_decal_model);

    let smp_sony = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py, srect_sony), -0.45);
    let smp_sony_sh = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py - 1.5, srect_sony), -0.45).a;
    let smp_mod = textureSampleBias(t_decal_model, s_decal, decal_uv(px, py, srect_mod), -0.45);

    let deck = u_fp.deck_rect;
    let rx = u_fp.fascia_rect.x;
    let ry = u_fp.fascia_rect.y;
    let rw = u_fp.fascia_rect.z;
    let rh = u_fp.fascia_rect.w;
    let vfd = u_fp.vfd_rect;
    let bay_seam_x = floor(u_fp.seams_and_scale.x) + 0.5;
    let header_rule_y = floor(u_fp.seams_and_scale.y) + 0.5;
    let lower_groove_y = floor(u_fp.seams_and_scale.z) + 0.5;
    let end_bevel_w = max(u_fp.bevel_and_flags.x, 2.0);
    let hover_btn = i32(round(u_fp.cursor_center.w));

    // 1. Deep acoustic vertical-ribbed studio backdrop (#07070a)
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.026, 0.028, 0.036));
    let rib_pitch = clamp(18.0 * s, 12.0, 30.0);
    let rib_phase = (px / rib_pitch) * TAU;
    let rib_n = normalize(vec3<f32>(sin(rib_phase) * 0.40, 0.0, 1.0));
    let bg_light = normalize(vec3<f32>(-0.26, -0.46, 0.85));
    let rib_shade = 0.56 + 0.84 * max(dot(rib_n, bg_light), 0.0);
    let wall_spot = 0.80 + 0.60 * exp(-pow((in.uv.x - 0.5) * 1.55, 2.0) - pow((in.uv.y - 0.44) * 1.75, 2.0));
    let vig = clamp(1.0 - 0.44 * pow(length((in.uv - vec2<f32>(0.5, 0.50)) * vec2<f32>(1.1, 1.35)), 1.6), 0.28, 1.0);
    var col = min(bg_base * rib_shade * wall_spot * vig, vec3<f32>(0.98));

    // 2. Multi-radius AO cast drop shadow behind full-metal chassis
    let f_center = vec2<f32>(rx + rw * 0.5, ry + rh * 0.5);
    let f_half = vec2<f32>(rw * 0.5, rh * 0.5);
    let d_deck = sd_round_box(vec2<f32>(px, py) - f_center, f_half, 3.5 * s);
    let d_sh_mid = sd_round_box(vec2<f32>(px - 3.0 * s, py - 10.0 * s) - f_center, f_half, 6.0 * s);
    let d_sh_wide = sd_round_box(vec2<f32>(px - 5.0 * s, py - 24.0 * s) - f_center, f_half, 10.0 * s);
    let sh_contact = exp(-max(d_deck, 0.0) / max(4.5 * s, 1.0)) * 0.78;
    let sh_mid = exp(-max(d_sh_mid, 0.0) / max(20.0 * s, 1.0)) * 0.58;
    let sh_wide = exp(-max(d_sh_wide, 0.0) / max(52.0 * s, 1.0)) * 0.42;
    col *= (1.0 - clamp(sh_contact + sh_mid + sh_wide, 0.0, 0.92));

    // Low-profile brushed isolation feet under the full-metal component
    let foot_h = 6.5 * s;
    if (py >= ry + rh - 1.0 && py <= ry + rh + foot_h) {
        let foot_w = 84.0 * s;
        let f_l_x = rx + 56.0 * s;
        let f_r_x = rx + rw - 56.0 * s - foot_w;
        let in_l = px >= f_l_x && px <= f_l_x + foot_w;
        let in_r = px >= f_r_x && px <= f_r_x + foot_w;
        if (in_l || in_r) {
            let fx = select(px - f_r_x, px - f_l_x, in_l);
            let fnx = (fx / foot_w - 0.5) * 2.0;
            let foot_c = srgb_to_aces_hdr(vec3<f32>(0.055, 0.060, 0.072)) * (0.65 + 0.45 * (1.0 - fnx * fnx));
            let lip = smoothstep(ry + rh + foot_h - 2.2 * s, ry + rh + foot_h - 0.6 * s, py);
            let foot_lip = srgb_to_aces_hdr(vec3<f32>(0.22, 0.24, 0.28)) * lip * (1.0 - 0.4 * abs(fnx));
            col = mix(col, min(foot_c + foot_lip, vec3<f32>(0.98)), 0.96);
        }
    }

    if (d_deck >= 1.0) {
        return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(0.98)), 1.0);
    }

    // 3. Full-metal brushed black-anodized extruded aluminum fascia (NO wood cheeks!)
    let fp_mask = 1.0 - smoothstep(-0.5, 0.5, d_deck);
    var pcol = shade_brushed_obsidian(px, py, u_fp.fascia_rect, al_tex, al_grad);

    let top_dist = py - ry;
    let bot_dist = (ry + rh) - py;
    let left_dist = px - rx;
    let right_dist = (rx + rw) - px;

    // 45-degree machined top and bottom specular chamfer lips
    let top_cham = 1.0 - smoothstep(0.0, 2.2 * s, top_dist);
    pcol += vec3<f32>(0.34, 0.37, 0.44) * exp(-pow(top_dist / max(1.1 * s, 0.9), 2.0)) * 0.68;
    pcol += vec3<f32>(0.06, 0.07, 0.09) * top_cham;
    pcol *= (1.0 - 0.58 * exp(-pow(bot_dist / max(1.5 * s, 1.0), 2.0)));
    let bot_lip = exp(-pow((bot_dist - 2.2 * s) / max(0.95 * s, 0.7), 2.0));
    pcol += vec3<f32>(0.16, 0.175, 0.205) * bot_lip * 0.65;

    // Subtle anodized gunmetal vertical end-bevels (sleek rack-width edge trim)
    let edge_d = min(left_dist, right_dist);
    if (edge_d < end_bevel_w + 1.5) {
        let bevel_t = 1.0 - smoothstep(0.0, end_bevel_w, edge_d);
        let side_tint = srgb_to_aces_hdr(vec3<f32>(0.145, 0.158, 0.186));
        pcol = mix(pcol, side_tint, bevel_t * 0.62);
        let seam_in = exp(-pow((edge_d - end_bevel_w) / 0.85, 2.0));
        pcol *= (1.0 - 0.46 * seam_in);
        let outer_hi = exp(-pow(edge_d / 0.85, 2.0));
        pcol += vec3<f32>(0.22, 0.24, 0.28) * outer_hi * 0.55;
    }

    // Subtle machined fascia horizontal header rule & lower switch-strip groove
    let d_hrule = abs(py - header_rule_y);
    if (d_hrule < 1.3 && px >= rx + 18.0 * s && px <= rx + rw - 18.0 * s) {
        let rm = 1.0 - smoothstep(0.0, 0.9, d_hrule);
        pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.22, 0.245, 0.295)), rm * 0.48);
    }

    let d_lgroove = abs(py - lower_groove_y);
    if (d_lgroove < 2.2 * s && px >= rx + 12.0 * s && px <= rx + rw - 12.0 * s) {
        let dark_m = exp(-pow((py - lower_groove_y) / max(0.85 * s, 0.7), 2.0));
        let spec_m = exp(-pow((py - (lower_groove_y + 1.45 * s)) / max(0.70 * s, 0.6), 2.0));
        pcol *= (1.0 - 0.66 * dark_m);
        pcol += vec3<f32>(0.18, 0.195, 0.230) * spec_m * 0.48;
    }

    // Recessed vertical seam separating left VFD bay from right Electronic Cursor Control bay
    let d_bseam = abs(px - bay_seam_x);
    if (d_bseam < 2.4 * s && py >= header_rule_y && py <= lower_groove_y) {
        let groove_m = exp(-pow((px - bay_seam_x) / max(0.9 * s, 0.75), 2.0));
        let rim_m = exp(-pow((px - (bay_seam_x + 1.5 * s)) / max(0.7 * s, 0.6), 2.0));
        pcol *= (1.0 - 0.64 * groove_m);
        pcol += vec3<f32>(0.15, 0.165, 0.195) * rim_m * 0.42;
    }

    pcol = min(pcol, vec3<f32>(0.98));

    // 4. Nano-Banana Header Decals (strictly <= 0.98 linear HDR, 0 bloom fog)
    pcol = blend_decal_sampled(pcol, px, py, srect_sony, smp_sony, smp_sony_sh, true);
    pcol = blend_decal_sampled(pcol, px, py, srect_mod, smp_mod, 0.0, false);

    // 5. Recessed Smoked-Glass Dual-Stereo VFD Window + Live 4-Zone Cavity Radiosity
    let vc = vec2<f32>(vfd.x + vfd.z * 0.5, vfd.y + vfd.w * 0.5);
    let vh = vec2<f32>(vfd.z * 0.5, vfd.w * 0.5);
    let bev = 6.0 * s;
    let d_vfd = sd_round_box(vec2<f32>(px, py) - vc, vh, 2.5 * s);
    let u_disp = clamp((px - vfd.x) / max(vfd.z, 1.0), 0.0, 1.0);
    let cav_rad = sample_cavity_radiance(u_disp);

    if (d_vfd > 0.0 && d_vfd < 28.0 * s) {
        let aniso = 0.75 + 0.50 * al_tex.a;
        let graze = exp(-d_vfd / max(10.5 * s, 1.0)) * smoothstep(28.0 * s, 0.0, d_vfd) * aniso;
        pcol = min(pcol + min(cav_rad * (0.032 * graze), vec3<f32>(0.035)), vec3<f32>(0.96));
    }

    if (d_vfd < bev + 6.0 * s) {
        if (d_vfd > -0.6) {
            let in_bev = smoothstep(-0.5, 0.5, d_vfd) * (1.0 - smoothstep(-0.5, 0.5, d_vfd - bev));
            let rel = vec2<f32>(px - vc.x, py - vc.y);
            let dx_edge = abs(rel.x) - vh.x;
            let dy_edge = abs(rel.y) - vh.y;
            let is_top = dy_edge >= dx_edge && rel.y < 0.0;
            let is_bot = dy_edge >= dx_edge && rel.y > 0.0;
            let t_wall = 1.0 - clamp(d_vfd / max(bev, 1.0), 0.0, 1.0);
            var bev_c = srgb_to_aces_hdr(vec3<f32>(0.020, 0.023, 0.028));
            if (is_bot) {
                bev_c = srgb_to_aces_hdr(vec3<f32>(0.12, 0.135, 0.165))
                    + min(cav_rad * (0.16 * (0.45 + 0.55 * t_wall)), vec3<f32>(0.16));
            } else if (!is_top) {
                bev_c = srgb_to_aces_hdr(vec3<f32>(0.055, 0.062, 0.075))
                    + min(cav_rad * (0.11 * (0.40 + 0.60 * t_wall)), vec3<f32>(0.16));
            } else {
                bev_c += min(cav_rad * (0.065 * (0.35 + 0.65 * t_wall)), vec3<f32>(0.12));
            }
            bev_c = min(bev_c, vec3<f32>(0.96));
            let out_ao = smoothstep(bev, bev + 4.5 * s, d_vfd);
            pcol = mix(pcol, bev_c, in_bev);
            pcol *= mix(0.84, 1.0, select(1.0, out_ao, d_vfd >= bev));
        }

        if (d_vfd < 0.7) {
            let v_mask = 1.0 - smoothstep(-0.5, 0.5, d_vfd);
            let vfd_c = sample_display_crisp(px, py, vfd);
            pcol = mix(pcol, vfd_c, v_mask);
        }
    }

    // 6. Sculpted Recessed 4-Way Electronic Cursor Control Pad Bezel & Center Dish
    let cpr = u_fp.cursor_pad_rect;
    let cp_c = vec2<f32>(cpr.x + cpr.z * 0.5, cpr.y + cpr.w * 0.5);
    let cp_h = vec2<f32>(cpr.z * 0.5, cpr.w * 0.5);
    let d_cp = sd_octa_box(vec2<f32>(px, py) - cp_c, cp_h, 14.0 * s);
    if (d_cp < 3.5 * s) {
        let outer_lip = exp(-pow((d_cp - 1.0 * s) / max(1.0 * s, 0.8), 2.0));
        let top_lit = smoothstep(cp_h.y, -cp_h.y, py - cp_c.y);
        pcol += vec3<f32>(0.18, 0.20, 0.24) * outer_lip * (0.28 + 0.55 * top_lit);
        if (d_cp < 0.6) {
            let well_m = 1.0 - smoothstep(-0.5, 0.5, d_cp);
            let well_base = srgb_to_aces_hdr(vec3<f32>(0.022, 0.025, 0.032));
            let inner_rim = exp(-pow((d_cp + 1.0 * s) / max(1.0 * s, 0.75), 2.0));
            let wc = min(well_base + vec3<f32>(0.08, 0.09, 0.11) * inner_rim * (1.0 - top_lit * 0.75), vec3<f32>(0.98));
            pcol = mix(pcol, wc, well_m);
        }
    }

    // Spun-aluminum tactile circular center dish between the 4 cursor keys
    let cc = u_fp.cursor_center.xy;
    let dish_r = max(u_fp.cursor_center.z, 4.0);
    let d_dish = length(vec2<f32>(px, py) - cc) - dish_r;
    if (d_dish < 2.5 * s) {
        let well_d = 1.0 - smoothstep(-0.5, 0.5, d_dish - 1.3 * s);
        pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.010, 0.012, 0.016)), well_d * 0.90);
        if (d_dish < 0.6) {
            let dm = 1.0 - smoothstep(-0.5, 0.5, d_dish);
            let lp = vec2<f32>(px, py) - cc;
            let r_d = length(lp);
            let rn = r_d / dish_r;
            let concave_n = normalize(vec3<f32>(lp.x / (dish_r * 1.6), lp.y / (dish_r * 1.6), 1.0));
            let l_dir = normalize(vec3<f32>(-0.30, -0.55, 0.78));
            let ndl = 0.65 + 0.45 * max(dot(concave_n, l_dir), 0.0);
            let lathe = 0.94 + 0.06 * sin(r_d * 2.1);
            let dish_c = srgb_to_aces_hdr(vec3<f32>(0.115, 0.128, 0.154)) * ndl * lathe * (0.82 + 0.25 * rn);
            let ring_hi = exp(-pow((d_dish + 1.0 * s) / max(0.8 * s, 0.6), 2.0));
            let final_dish = min(dish_c + vec3<f32>(0.24, 0.26, 0.31) * ring_hi, vec3<f32>(0.98));
            pcol = mix(pcol, final_dish, dm);
        }
    }

    // 7. All 17 Tactile Switches + Recessed LED Jewel Lenses (0..=4 lower-left, 5..=8 cursor, 9..=13 M1..M5, 14..=16 util)
    let deck_silk_cov = sample_deck_silk(px, py, deck);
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
        let is_cursor = bi >= 5 && bi <= 8;
        let has_top_led = bi <= 4 || (bi >= 9 && bi <= 13);

        let top_margin = select(5.0 * s, 15.0 * s, has_top_led);
        if (px < b.x - 5.0 * s || px > b.z + 5.0 * s || py < b.y - top_margin || py > b.w + 5.0 * s) {
            continue;
        }

        // Inset translucent acrylic LED lens bar directly above switches 0..=4 and M1..M5
        if (has_top_led) {
            let lw = min(13.0 * s, max(6.0 * s, (b.z - b.x) * 0.30));
            let lh = 2.8 * s;
            let lx = b_cx;
            let ly = b.y - 7.2 * s;
            let d_lens = sd_round_box(vec2<f32>(px - lx, py - ly), vec2<f32>(lw * 0.5, lh * 0.5), 0.7 * s);
            if (is_lit) {
                let dx_l = (px - lx) / max(lw * 0.9, 1.0);
                let dy_l = (py - ly) / max(lh * 2.8, 1.0);
                pcol = min(pcol + led_col * exp(-(dx_l * dx_l * 1.1 + dy_l * dy_l * 0.9)) * 0.28 * led_amt, vec3<f32>(0.98));
            }
            if (d_lens < 1.5 * s) {
                let housing_m = 1.0 - smoothstep(-0.5, 0.5, d_lens - 0.9 * s);
                pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.012, 0.014, 0.018)), housing_m);
                let lens_m = 1.0 - smoothstep(-0.5, 0.5, d_lens);
                if (is_lit) {
                    let core = exp(-pow((py - ly) / max(lh * 0.32, 0.4), 2.0));
                    let c_on = mix(led_col * (0.60 + 1.12 * led_amt), vec3<f32>(2.35, 2.30, 2.20) * led_amt, core * 0.46);
                    pcol = mix(pcol, c_on, lens_m);
                } else {
                    let c_off = srgb_to_aces_hdr(max(led_col * 0.14, vec3<f32>(0.035, 0.025, 0.025)));
                    pcol = mix(pcol, c_off, lens_m);
                }
            }
        }

        // Recessed gap well + sculpted metallic keycap
        let corner_r = select(1.8 * s, 3.0 * s, is_cursor);
        let d_btn = sd_round_box(vec2<f32>(px - b_cx, py - b_cy), vec2<f32>(b_hw, b_hh), corner_r);
        if (d_btn < 2.2 * s) {
            if (d_btn > -0.5) {
                let well_m = 1.0 - smoothstep(-0.5, 0.5, d_btn - 1.1 * s);
                pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.010, 0.012, 0.016)), well_m * 0.92);
            }
            if (d_btn < 0.6) {
                let bm = 1.0 - smoothstep(-0.5, 0.5, d_btn);
                let bu = clamp((px - b.x) / max(b.z - b.x, 1.0), 0.0, 1.0);
                let bv = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);
                let dish_nx = (bu - 0.5) * select(0.20, 0.34, is_cursor);
                let dish_ny = (bv - 0.5) * -0.42 + 0.07 * sin((bv - 0.5) * 3.14159265);
                let n_btn = normalize(vec3<f32>(dish_nx, dish_ny, 1.0));
                let l_btn = normalize(vec3<f32>(-0.20, -0.58, 0.79));
                let ndl_b = 0.72 + 0.38 * max(dot(n_btn, l_btn), 0.0);

                let base_idle = select(vec3<f32>(0.115, 0.128, 0.154), vec3<f32>(0.145, 0.160, 0.194), is_cursor);
                let base_hov = select(vec3<f32>(0.175, 0.196, 0.236), vec3<f32>(0.215, 0.242, 0.288), is_cursor);
                let cap_base = select(srgb_to_aces_hdr(base_idle), srgb_to_aces_hdr(base_hov), is_hov);
                let cap_grain = 1.0 + (hash21(vec2<f32>(floor(px * 0.03), floor(py))) - 0.5) * 0.04;
                let grad_v = mix(1.24, 0.74, bv);
                var bc = cap_base * grad_v * ndl_b * cap_grain;

                if (is_lit && has_top_led) {
                    bc += led_col * exp(-bv * 4.5) * 0.20 * led_amt * exp(-pow((bu - 0.5) * 2.2, 2.0));
                }
                if (is_lit && !has_top_led) {
                    bc += led_col * 0.14 * led_amt * exp(-pow((bv - 0.90) * 8.0, 2.0));
                }
                bc += vec3<f32>(0.28, 0.31, 0.37) * exp(-pow((py - b.y) / max(0.95 * s, 0.75), 2.0)) * 0.56;
                bc *= (1.0 - 0.42 * smoothstep(b.w - 2.0 * s, b.w, py));
                if (is_hov) {
                    bc += vec3<f32>(0.16, 0.34, 0.38) * exp(-pow((d_btn + 0.6) / 0.75, 2.0));
                }
                bc = min(bc, vec3<f32>(0.98));

                let ink = min(
                    select(
                        srgb_to_aces_hdr(vec3<f32>(0.80, 0.84, 0.90)),
                        srgb_to_aces_hdr(vec3<f32>(0.97, 0.98, 1.00)),
                        is_lit || is_hov || is_cursor,
                    ),
                    vec3<f32>(0.98),
                );
                bc = mix(bc, ink, deck_silk_cov * 0.96);
                pcol = mix(pcol, bc, bm);
                btn_cap_mask = max(btn_cap_mask, bm);
            }
        }
    }

    // 8. 1:1 live deck-space panel silkscreen typography (strictly <= 0.98 linear)
    let panel_silk = deck_silk_cov * (1.0 - btn_cap_mask);
    let k_ink = min(srgb_to_aces_hdr(vec3<f32>(0.78, 0.82, 0.88)), vec3<f32>(0.98));
    pcol = mix(pcol, k_ink, panel_silk * 0.94);

    col = mix(col, pcol, fp_mask);
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
