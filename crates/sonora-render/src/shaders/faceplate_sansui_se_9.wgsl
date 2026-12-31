// Bespoke Photorealistic 2.5D Light-Transport Shader: Sansui SE-9 Compu-Equalizer
// 1983 matte charcoal-graphite brushed aluminum tall chassis (~#1B1E24 base sRGB),
// 2 Lanczos-3 mipmapped Nano-Banana decals (24k gold Sansui crest plaque with 1.5 px AO
// contact shadow + COMPU-EQUALIZER SE-9 satin-champagne & warm-gold silkscreen),
// brushed champagne-silver/pewter recessed dual 8+8 motorized fader-bay escutcheons,
// 16 3D-shaded sculpted satin-aluminum fader caps with glowing ruby-amber LED slits,
// smoked-glass central 8-octave + LEVEL blue-aqua VFD cavity, 13 tactile computer
// switches with micro-LEDs, and twin knurled rotary trim knobs.

struct SansuiSe9Uniform {
    canvas_and_mode: vec4<f32>,  // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    deck_rect: vec4<f32>,        // [dx, dy, dw, dh]
    fascia_rect: vec4<f32>,      // [rx, ry, rw, rh]
    left_bay_rect: vec4<f32>,    // [x, y, w, h]
    right_bay_rect: vec4<f32>,   // [x, y, w, h]
    vfd_rect: vec4<f32>,         // [vx, vy, vw, vh]
    console_rect: vec4<f32>,     // [x, y, w, h]
    seams_and_scale: vec4<f32>,  // [header_rule_y, util_seam_x, console_knob_sep_x, unit_s]
    fader_geom: vec4<f32>,       // [y_top, y_bot, cap_w, cap_h]
    flags_a: vec4<f32>,          // [end_bevel_w, audio_energy, eq_on_01, hovered_fader]
    flags_b: vec4<f32>,          // [hover_btn, hover_knob, 0.0, 0.0]
    emblem_rect: vec4<f32>,      // [x, y, w, h]
    model_rect: vec4<f32>,       // [x, y, w, h]
    mic_jack: vec4<f32>,         // [cx, cy, r, 0.0]
    fader_x_centers: array<vec4<f32>, 4>,
    fader_db: array<vec4<f32>, 4>,
    knobs: array<vec4<f32>, 2>,  // [cx, cy, r, norm_01]
    buttons: array<vec4<f32>, 13>,
    btn_states: array<vec4<f32>, 13>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SansuiSe9Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_emblem: texture_2d<f32>;
@group(0) @binding(6) var t_decal_model: texture_2d<f32>;
@group(0) @binding(7) var s_mat: sampler;
@group(0) @binding(8) var t_mat_al_black: texture_2d<f32>;
@group(0) @binding(9) var t_mat_al_silver: texture_2d<f32>;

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

const PI: f32 = 3.14159265;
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

fn ggx_spec(n: vec3<f32>, v: vec3<f32>, l: vec3<f32>, rough: f32) -> f32 {
    let h = normalize(v + l);
    let ndh = max(dot(n, h), 0.0);
    let ndl = max(dot(n, l), 0.0);
    let a = rough * rough;
    let a2 = a * a;
    let d = ndh * ndh * (a2 - 1.0) + 1.0;
    return (a2 / max(PI * d * d, 1.0e-5)) * ndl;
}

fn read16(arr: array<vec4<f32>, 4>, i: i32) -> f32 {
    let idx = clamp(i, 0, 15);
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
        case 11: { return arr[2].w; }
        case 12: { return arr[3].x; }
        case 13: { return arr[3].y; }
        case 14: { return arr[3].z; }
        default: { return arr[3].w; }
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
            col *= (1.0 - clamp(sh_a * 0.58, 0.0, 0.72));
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

// 1983 Sansui matte charcoal-graphite brushed aluminum (~#1B1E24 base sRGB)
// modulated by the seamless black-anodized brushed aluminum optical tile.
fn shade_sansui_charcoal(
    px: f32,
    py: f32,
    rect: vec4<f32>,
    al_tex: vec4<f32>,
    al_grad: vec2<f32>,
) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_aces_hdr(vec3<f32>(0.106, 0.118, 0.141));

    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let tile_ratio = clamp(al_lum / 0.0162, 0.64, 1.44);
    let groove_ao = 0.88 + 0.24 * al_tex.a;
    let r3 = value_noise(vec2<f32>(px * 0.0024 + 3.1, py * 0.16));
    let streak = (tile_ratio - 1.0) * 0.44 + (r3 - 0.5) * 0.036;

    let softbox = 0.85 + 0.34 * exp(-sq((v - 0.13) * 2.1))
        + 0.16 * exp(-sq((u - 0.36) * 1.9))
        + 0.11 * exp(-sq((u - 0.78) * 2.3))
        - 0.22 * pow(v, 1.80);
    var col = base * (softbox * (1.0 + streak) * groove_ao);

    let n_al = normalize(vec3<f32>(-al_grad.x * 0.32, -al_grad.y * 2.10, 1.0));
    let ndh_g = max(dot(n_al, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0);
    col += vec3<f32>(0.015, 0.017, 0.021) * pow(ndh_g, 24.0) * smoothstep(0.86, 0.05, v);

    let fine_hi = smoothstep(0.58, 0.96, al_tex.a);
    col += vec3<f32>(0.0050, 0.0056, 0.0072) * fine_hi * smoothstep(0.85, 0.0, v);
    return min(col, vec3<f32>(0.96));
}

// Brushed champagne-silver / satin-pewter recessed fader-bay escutcheon plate.
fn shade_fader_bay(
    base_col: vec3<f32>,
    px: f32,
    py: f32,
    bay: vec4<f32>,
    f_off: i32,
    s: f32,
    eq_on: bool,
    hover_fader: i32,
    sil_tex: vec4<f32>,
    sil_grad: vec2<f32>,
    out_cap_mask: ptr<function, f32>,
) -> vec3<f32> {
    let bc = vec2<f32>(bay.x + bay.z * 0.5, bay.y + bay.w * 0.5);
    let bh = vec2<f32>(bay.z * 0.5, bay.w * 0.5);
    let d_bay = sd_round_box(vec2<f32>(px, py) - bc, bh, 2.5 * s);
    if (d_bay > 4.0 * s) {
        return base_col;
    }

    var col = base_col;
    // Recessed milled bezel perimeter lip around escutcheon plate
    if (d_bay > -0.6) {
        let rim = 1.0 - smoothstep(0.0, 1.1 * s, abs(d_bay - 1.0 * s));
        col = mix(col, min(srgb_to_aces_hdr(vec3<f32>(0.42, 0.41, 0.39)), vec3<f32>(0.96)), rim * 0.65);
        let outer_ao = exp(-max(d_bay, 0.0) / max(2.2 * s, 1.0)) * 0.35;
        col *= (1.0 - outer_ao);
    }
    if (d_bay >= 0.7) {
        return col;
    }

    let bm = 1.0 - smoothstep(-0.5, 0.5, d_bay);
    let u = clamp((px - bay.x) / max(bay.z, 1.0), 0.0, 1.0);
    let v = clamp((py - bay.y) / max(bay.w, 1.0), 0.0, 1.0);

    // Satin brushed pewter / champagne-silver dark anodized plate (<= 0.96 linear)
    let pewter_base = srgb_to_aces_hdr(vec3<f32>(0.182, 0.180, 0.175));
    let sil_lum = dot(sil_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let sil_ratio = clamp(sil_lum / 0.4958, 0.72, 1.28);
    let br = (sil_ratio - 1.0) * 0.45 + (sil_tex.a - 0.5) * 0.14;
    let light_env = 0.88 + 0.24 * exp(-sq((v - 0.20) * 1.8)) - 0.16 * v;
    var ec = pewter_base * (light_env * (1.0 + br));
    let n_sil = normalize(vec3<f32>(-sil_grad.x * 0.35, -sil_grad.y * 2.1, 1.0));
    ec += vec3<f32>(0.024, 0.023, 0.022) * pow(max(dot(n_sil, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0), 22.0);

    // Recessed inner bevel shadows (top/left dark, bottom/right highlight catch)
    let top_in = exp(-sq((py - bay.y) / max(1.8 * s, 1.0))) * 0.55;
    let left_in = exp(-sq((px - bay.x) / max(1.6 * s, 1.0))) * 0.42;
    ec *= (1.0 - clamp(top_in + left_in, 0.0, 0.72));
    let bot_hi = exp(-sq((bay.y + bay.w - py) / max(1.2 * s, 0.9))) * 0.18;
    ec += vec3<f32>(0.40, 0.37, 0.32) * bot_hi;

    // Fine warm-champagne hairline separating header margin from fader field
    let hdr_y = floor(bay.y + 18.0 * s) + 0.5;
    if (abs(py - hdr_y) < 0.75 && u > 0.04 && u < 0.96) {
        ec = mix(ec, srgb_to_aces_hdr(vec3<f32>(0.55, 0.49, 0.38)), 0.48);
    }

    let y_top = u_fp.fader_geom.x;
    let y_bot = u_fp.fader_geom.y;
    let cap_w = u_fp.fader_geom.z;
    let cap_h = u_fp.fader_geom.w;
    let y_zero = 0.5 * (y_top + y_bot);
    let slot_x_start = bay.x + 24.0 * s;
    let slot_x_end = bay.x + bay.z - 8.0 * s;

    // Horizontal +12, +6, 0, -6, -12 dB graduations + subtle +/-9, +/-3 minor ticks
    if (px >= slot_x_start && px <= slot_x_end && py >= y_top - 4.0 && py <= y_bot + 4.0) {
        for (var ti = -4; ti <= 4; ti = ti + 1) {
            let db_t = f32(ti) * 3.0;
            let ty = round(y_zero - (db_t / 12.0) * (y_bot - y_zero)) + 0.5;
            let dy_t = abs(py - ty);
            let is_zero = ti == 0;
            let is_maj = (ti % 2) == 0;
            let hw = select(0.55, select(0.75, 1.25, is_zero), is_maj);
            if (dy_t < hw + 0.5) {
                let tm = 1.0 - smoothstep(0.0, hw + 0.4, dy_t);
                let tick_c = select(
                    srgb_to_aces_hdr(vec3<f32>(0.42, 0.39, 0.34)),
                    select(
                        srgb_to_aces_hdr(vec3<f32>(0.68, 0.62, 0.50)),
                        srgb_to_aces_hdr(vec3<f32>(0.88, 0.78, 0.58)),
                        is_zero,
                    ),
                    is_maj,
                );
                let alpha = select(0.38, select(0.68, 0.90, is_zero), is_maj);
                ec = mix(ec, min(tick_c, vec3<f32>(0.98)), tm * alpha);
            }
        }
    }

    // 8 individual dust-slotted tracks, drop shadows, 3D sculpted satin-aluminum fader caps, and ruby-amber LED slits
    let slot_hw = max(1.6 * s, 1.5);
    let slot_y0 = y_top - 7.0 * s;
    let slot_y1 = y_bot + 7.0 * s;
    let led_ruby = vec3<f32>(1.00, 0.34, 0.12); // glowing ruby-amber

    for (var i = 0; i < 8; i = i + 1) {
        let fi = f_off + i;
        let fcx = read16(u_fp.fader_x_centers, fi);
        if (abs(px - fcx) > cap_w * 0.95 + 6.0 * s) {
            continue;
        }
        // Dark felt dust-slotted vertical track with machined inner lip
        let d_slot = sd_round_box(
            vec2<f32>(px - fcx, py - y_zero),
            vec2<f32>(slot_hw, (slot_y1 - slot_y0) * 0.5),
            slot_hw * 0.5,
        );
        if (d_slot < 2.2 * s) {
            let lip_m = 1.0 - smoothstep(-0.5, 0.5, d_slot - 1.2 * s);
            ec = mix(ec, srgb_to_aces_hdr(vec3<f32>(0.08, 0.08, 0.082)), lip_m * 0.85);
            let well_m = 1.0 - smoothstep(-0.5, 0.5, d_slot);
            // Deeper black central slot slit + faint track shadow edges
            let slit = exp(-sq((px - fcx) / max(slot_hw * 0.42, 0.6)));
            let felt_c = mix(
                srgb_to_aces_hdr(vec3<f32>(0.032, 0.032, 0.035)),
                srgb_to_aces_hdr(vec3<f32>(0.008, 0.008, 0.010)),
                slit,
            );
            ec = mix(ec, felt_c, well_m);
        }

        // Individual subtle tick dashes immediately beside each slot
        let dx_s = abs(px - fcx);
        if (dx_s > slot_hw + 1.4 * s && dx_s < cap_w * 0.48 && py >= y_top - 2.0 && py <= y_bot + 2.0) {
            let norm_t = (y_zero - py) / max(y_bot - y_zero, 1.0) * 12.0;
            let nearest = round(norm_t / 3.0) * 3.0;
            let y_tick = y_zero - (nearest / 12.0) * (y_bot - y_zero);
            if (abs(py - y_tick) < 0.7) {
                let is_z = abs(nearest) < 0.1;
                ec = mix(ec, srgb_to_aces_hdr(vec3<f32>(0.76, 0.68, 0.54)), select(0.45, 0.85, is_z));
            }
        }

        // Fader knob vertical center driven smoothly by current_l_db / current_r_db
        let db_val = clamp(read16(u_fp.fader_db, fi), -12.0, 12.0);
        let kcy = round(y_zero - (db_val / 12.0) * (y_bot - y_zero));
        let k_hw = cap_w * 0.5;
        let k_hh = cap_h * 0.5;
        let kp = vec2<f32>(px - fcx, py - kcy);

        // Soft downward cast shadow onto escutcheon & dust slot
        let d_sh = sd_round_box(kp - vec2<f32>(1.6 * s, 5.2 * s), vec2<f32>(k_hw + 0.5 * s, k_hh + 0.6 * s), 2.2 * s);
        if (d_sh < 8.0 * s) {
            let sh_ao = exp(-max(d_sh, 0.0) / max(3.8 * s, 1.0)) * 0.68;
            ec *= (1.0 - sh_ao);
        }

        // 3D sculpted machined satin-aluminum & dark-chrome rectangular fader knob
        let d_cap = sd_round_box(kp, vec2<f32>(k_hw, k_hh), 1.6 * s);
        if (d_cap < 1.0) {
            let cm = 1.0 - smoothstep(-0.5, 0.5, d_cap);
            let cu = clamp(kp.x / max(k_hw, 1.0), -1.0, 1.0); // -1..+1
            let cv = clamp(kp.y / max(k_hh, 1.0), -1.0, 1.0); // -1 top .. +1 bot
            let is_hov = fi == hover_fader;

            // Dark-chrome outer skirt framing a raised brushed satin-aluminum finger saddle
            let top_ramp = smoothstep(-0.42, -0.96, cv);
            let bot_ramp = smoothstep(0.42, 0.96, cv);
            let side_skirt = smoothstep(0.68, 0.98, abs(cu));

            let al_mid = select(vec3<f32>(0.50, 0.51, 0.54), vec3<f32>(0.62, 0.64, 0.67), is_hov);
            let al_hi = select(vec3<f32>(0.76, 0.77, 0.80), vec3<f32>(0.85, 0.86, 0.89), is_hov);
            let chrome_dark = vec3<f32>(0.18, 0.19, 0.22);

            let brush_h = (hash21(vec2<f32>(floor(px * 0.08), floor(py))) - 0.5) * 0.065;
            // Subtle concave vertical scoop in finger saddle + tactile horizontal micro-ridges
            let dish_shade = 0.88 + 0.16 * (cv * cv) - 0.08 * cv;
            let grip_zone = (1.0 - smoothstep(0.32, 0.55, abs(cv))) * (1.0 - smoothstep(0.70, 0.84, abs(cu)));
            let grip_ridge = sin(kp.y * (1.65 / max(s * 0.55, 0.55))) * 0.085 * grip_zone;

            var cap_rgb = srgb_to_aces_hdr(al_mid) * (dish_shade + brush_h + grip_ridge);
            cap_rgb = mix(cap_rgb, srgb_to_aces_hdr(al_hi), top_ramp * 0.78);
            cap_rgb = mix(cap_rgb, srgb_to_aces_hdr(chrome_dark), bot_ramp * 0.74);
            cap_rgb = mix(cap_rgb, srgb_to_aces_hdr(chrome_dark * 1.15), side_skirt * 0.68);

            // Crisp specular upper facet edge & bottom shadow rim
            let upper_edge = exp(-sq((kp.y + k_hh - 0.9 * s) / max(0.75 * s, 0.6)));
            cap_rgb += vec3<f32>(0.34, 0.36, 0.40) * upper_edge * 0.75;
            let inner_frame = abs(sd_round_box(kp, vec2<f32>(k_hw * 0.76, k_hh * 0.66), 1.0 * s));
            if (inner_frame < 0.85) {
                cap_rgb *= 0.84;
            }
            if (is_hov) {
                cap_rgb += vec3<f32>(0.08, 0.24, 0.28) * exp(-sq((d_cap + 0.7) / 0.85));
            }
            cap_rgb = min(cap_rgb, vec3<f32>(0.98));

            // Glowing ruby-amber center pointer LED slit set inside dark lens bezel
            let slit_hw = k_hw * 0.70;
            let slit_hh = max(1.55 * s, 1.45);
            let d_led = sd_round_box(kp, vec2<f32>(slit_hw, slit_hh), 0.65 * s);
            if (eq_on && d_led < 5.0 * s) {
                let spill = exp(-sq(kp.y / max(slit_hh * 2.2, 1.0)))
                    * exp(-sq(kp.x / max(slit_hw * 1.35, 1.0))) * 0.24;
                cap_rgb = min(cap_rgb + led_ruby * spill, vec3<f32>(0.98));
            }
            if (d_led < 1.2 * s) {
                let h_m = 1.0 - smoothstep(-0.5, 0.5, d_led - 0.7 * s);
                cap_rgb = mix(cap_rgb, srgb_to_aces_hdr(vec3<f32>(0.06, 0.018, 0.012)), h_m);
                let l_m = 1.0 - smoothstep(-0.5, 0.5, d_led);
                if (eq_on) {
                    let core = exp(-sq(kp.y / max(slit_hh * 0.42, 0.45)));
                    let led_hdr = mix(led_ruby * 1.72, vec3<f32>(2.40, 1.92, 1.35), core * 0.42);
                    cap_rgb = mix(cap_rgb, led_hdr, l_m);
                } else {
                    cap_rgb = mix(cap_rgb, srgb_to_aces_hdr(vec3<f32>(0.24, 0.075, 0.050)), l_m);
                }
            }

            ec = mix(ec, cap_rgb, cm);
            *out_cap_mask = max(*out_cap_mask, cm);
        }
    }

    ec = min(ec, vec3<f32>(0.98));
    return mix(col, ec, bm);
}

// Knurled brushed rotary trim knob (OUTPUT LEVEL / PINK NOISE LEVEL).
fn shade_trim_knob(
    base_col: vec3<f32>,
    px: f32,
    py: f32,
    knob: vec4<f32>,
    s: f32,
    is_hov: bool,
    pip_rgb: vec3<f32>,
) -> vec3<f32> {
    let p = vec2<f32>(px - knob.x, py - knob.y);
    let r = max(knob.z, 4.0);
    let kv = clamp(knob.w, 0.0, 1.0);
    let d = length(p);
    if (d > r + 9.0 * s) {
        return base_col;
    }

    var col = base_col;
    let start_a = -1.25 * PI;
    let span_a = 1.50 * PI;
    let val_ang = start_a + kv * span_a;

    // 11 radial dial tick graduations
    let ang_top = atan2(p.x, -p.y);
    let t_in = r + 2.2 * s;
    let t_out_maj = r + 5.6 * s;
    let t_out_min = r + 4.0 * s;
    if (d >= t_in - 0.8 && d <= t_out_maj + 0.8 && abs(ang_top) <= 0.78 * PI) {
        let u_ang = (ang_top - start_a) / span_a;
        let idx_f = u_ang * 10.0;
        let idx_i = clamp(i32(round(idx_f)), 0, 10);
        let da_px = abs(idx_f - f32(idx_i)) * (span_a / 10.0) * d;
        let is_maj = (idx_i % 5) == 0;
        let r_end = select(t_out_min, t_out_maj, is_maj);
        let t_hw = select(0.55, 0.82, is_maj) * max(s * 0.42, 0.65);
        if (d <= r_end + 0.6 && da_px < t_hw + 0.7) {
            let tm = (1.0 - smoothstep(-0.5, 0.5, da_px - t_hw))
                * smoothstep(-0.5, 0.5, d - t_in)
                * (1.0 - smoothstep(-0.5, 0.5, d - r_end));
            col = mix(
                col,
                min(srgb_to_aces_hdr(select(vec3<f32>(0.52, 0.50, 0.46), vec3<f32>(0.84, 0.78, 0.66), is_maj)), vec3<f32>(0.98)),
                tm * select(0.65, 0.88, is_maj),
            );
        }
    }

    // Cast shadow & recessed bezel well
    let sh_d = length(p - vec2<f32>(2.0 * s, 3.6 * s)) - (r + 0.5 * s);
    let sh_ao = exp(-max(sh_d, 0.0) / max(3.6 * s, 1.0)) * 0.65;
    col *= (1.0 - clamp(sh_ao, 0.0, 0.78));
    if (d < r + 2.0 * s) {
        let wm = 1.0 - smoothstep(r + 0.5 * s, r + 1.8 * s, d);
        col = mix(col, srgb_to_aces_hdr(vec3<f32>(0.015, 0.017, 0.020)), wm * 0.88);
    }

    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let skirt_w = 2.6 * s;
        let face_r = max(r - skirt_w, 2.0);
        let l_key = normalize(vec3<f32>(-0.34, -0.56, 0.76));
        let v_dir = vec3<f32>(0.0, 0.0, 1.0);
        let ang_cyl = atan2(p.y, p.x);
        let knurl_h = cos(ang_cyl * 32.0);
        let rad_dir = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
        let tang_dir = vec2<f32>(-rad_dir.y, rad_dir.x);
        let n_skirt = normalize(vec3<f32>(rad_dir * 0.78 + tang_dir * (knurl_h * 0.35), 0.48));
        let s_alb = srgb_to_aces_hdr(vec3<f32>(0.15, 0.16, 0.18));
        let s_diff = 0.25 + 0.75 * max(dot(n_skirt, l_key), 0.0);
        let s_spec = ggx_spec(n_skirt, v_dir, l_key, 0.26) * 0.75;
        let tooth_ao = 0.58 + 0.42 * smoothstep(-0.65, 0.65, knurl_h);
        var kc = min((s_alb * s_diff + vec3<f32>(0.85, 0.88, 0.94) * s_spec) * tooth_ao, vec3<f32>(0.98));

        let face_m = 1.0 - smoothstep(-0.5, 0.5, d - face_r);
        if (face_m > 0.001) {
            let lobe = pow(abs(cos(2.0 * (ang_top - val_ang) - 0.5)), 1.6);
            let rings = 0.955 + 0.045 * sin(d * 1.9);
            let f_dark = srgb_to_aces_hdr(vec3<f32>(0.14, 0.15, 0.175));
            let f_hi = srgb_to_aces_hdr(vec3<f32>(0.34, 0.35, 0.39));
            var fc = mix(f_dark, f_hi, lobe) * rings;
            let cham = exp(-sq((d - face_r + 0.8) / 0.8)) * 0.38;
            fc += vec3<f32>(0.42, 0.42, 0.46) * cham;

            let dir = vec2<f32>(sin(val_ang), -cos(val_ang));
            let perp = vec2<f32>(dir.y, -dir.x);
            let along = dot(p, dir);
            let side = abs(dot(p, perp));
            if (along >= face_r * 0.24 && along <= face_r * 0.88 && side < 1.35 * s) {
                let gm = 1.0 - smoothstep(0.45 * s, 1.05 * s, side);
                fc = mix(fc, min(pip_rgb * 0.95, vec3<f32>(0.98)), gm * 0.95);
            }
            if (is_hov) {
                fc += vec3<f32>(0.12, 0.24, 0.28) * 0.35;
            }
            kc = mix(kc, min(fc, vec3<f32>(0.98)), face_m);
        }
        col = mix(col, min(kc, vec3<f32>(0.98)), body_m);
    }
    return min(col, vec3<f32>(0.98));
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let px = in.pos.x;
    let py = in.pos.y;
    let s = max(u_fp.seams_and_scale.w, 0.4);

    // Sample seamless optical material tiles & micro-height gradients in uniform control flow.
    let mat_scale = max(s, 0.75);
    let mat_uv = vec2<f32>(px, py) / (320.0 * mat_scale);
    let al_tex = textureSampleBias(t_mat_al_black, s_mat, mat_uv, -0.25);
    let al_grad = vec2<f32>(dpdx(al_tex.a), dpdy(al_tex.a));
    let sil_tex = textureSampleBias(t_mat_al_silver, s_mat, mat_uv, -0.25);
    let sil_grad = vec2<f32>(dpdx(sil_tex.a), dpdy(sil_tex.a));

    // BareSpectrum Mode: edge-to-edge 1:1 native physical-pixel electric blue-aqua VFD
    if (!is_fp) {
        let active_rect = vec4<f32>(0.0, 0.0, vp_w, vp_h);
        let c = sample_display_crisp(px, py, active_rect);
        return vec4<f32>(clamp(c, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
    }

    // Unconditionally sample ONLY the 2 Sansui Lanczos-3 mipmapped decals in uniform control flow
    let srect_emb = snap_decal_rect(u_fp.emblem_rect, t_decal_emblem);
    let srect_mod = snap_decal_rect(u_fp.model_rect, t_decal_model);

    let smp_emb = textureSampleBias(t_decal_emblem, s_decal, decal_uv(px, py, srect_emb), -0.45);
    let smp_emb_sh = textureSampleBias(t_decal_emblem, s_decal, decal_uv(px, py - 1.5, srect_emb), -0.45).a;
    let smp_mod = textureSampleBias(t_decal_model, s_decal, decal_uv(px, py, srect_mod), -0.45);

    let deck = u_fp.deck_rect;
    let rx = u_fp.fascia_rect.x;
    let ry = u_fp.fascia_rect.y;
    let rw = u_fp.fascia_rect.z;
    let rh = u_fp.fascia_rect.w;
    let vfd = u_fp.vfd_rect;
    let con = u_fp.console_rect;

    let header_rule_y = floor(u_fp.seams_and_scale.x) + 0.5;
    let util_seam_x = floor(u_fp.seams_and_scale.y) + 0.5;
    let knob_sep_x = floor(u_fp.seams_and_scale.z) + 0.5;

    let end_bevel_w = max(u_fp.flags_a.x, 2.0);
    let eq_on = u_fp.flags_a.z > 0.5;
    let hover_fader = i32(round(u_fp.flags_a.w));
    let hover_btn = i32(round(u_fp.flags_b.x));
    let hover_knob = i32(round(u_fp.flags_b.y));

    // 1. Deep sapphire-graphite acoustic studio backdrop (#07090D)
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.027, 0.034, 0.048));
    let rib_pitch = clamp(18.0 * s, 12.0, 30.0);
    let rib_phase = (px / rib_pitch) * TAU;
    let rib_n = normalize(vec3<f32>(sin(rib_phase) * 0.36, 0.0, 1.0));
    let bg_light = normalize(vec3<f32>(-0.24, -0.46, 0.85));
    let rib_shade = 0.56 + 0.84 * max(dot(rib_n, bg_light), 0.0);
    let wall_spot = 0.80 + 0.60 * exp(-sq((in.uv.x - 0.5) * 1.50) - sq((in.uv.y - 0.46) * 1.70));
    let vig = clamp(1.0 - 0.42 * pow(length((in.uv - vec2<f32>(0.5, 0.50)) * vec2<f32>(1.1, 1.35)), 1.6), 0.28, 1.0);
    var col = min(bg_base * rib_shade * wall_spot * vig, vec3<f32>(0.98));

    // 2. Multi-radius AO cast drop shadow behind tall 3U chassis
    let f_center = vec2<f32>(rx + rw * 0.5, ry + rh * 0.5);
    let f_half = vec2<f32>(rw * 0.5, rh * 0.5);
    let d_deck = sd_round_box(vec2<f32>(px, py) - f_center, f_half, 3.0 * s);
    let d_sh_mid = sd_round_box(vec2<f32>(px - 3.0 * s, py - 11.0 * s) - f_center, f_half, 6.0 * s);
    let d_sh_wide = sd_round_box(vec2<f32>(px - 5.0 * s, py - 24.0 * s) - f_center, f_half, 10.0 * s);
    let sh_contact = exp(-max(d_deck, 0.0) / max(4.5 * s, 1.0)) * 0.78;
    let sh_mid = exp(-max(d_sh_mid, 0.0) / max(20.0 * s, 1.0)) * 0.58;
    let sh_wide = exp(-max(d_sh_wide, 0.0) / max(54.0 * s, 1.0)) * 0.40;
    col *= (1.0 - clamp(sh_contact + sh_mid + sh_wide, 0.0, 0.92));

    // Low-profile gunmetal isolation feet
    let foot_h = 6.5 * s;
    if (py >= ry + rh - 1.0 && py <= ry + rh + foot_h) {
        let foot_w = 80.0 * s;
        let f_l_x = rx + 50.0 * s;
        let f_r_x = rx + rw - 50.0 * s - foot_w;
        let in_l = px >= f_l_x && px <= f_l_x + foot_w;
        let in_r = px >= f_r_x && px <= f_r_x + foot_w;
        if (in_l || in_r) {
            let fx = select(px - f_r_x, px - f_l_x, in_l);
            let fnx = (fx / foot_w - 0.5) * 2.0;
            let foot_c = srgb_to_aces_hdr(vec3<f32>(0.075, 0.080, 0.095)) * (0.65 + 0.45 * (1.0 - fnx * fnx));
            let lip = smoothstep(ry + rh + foot_h - 2.2 * s, ry + rh + foot_h - 0.6 * s, py);
            let foot_lip = srgb_to_aces_hdr(vec3<f32>(0.34, 0.31, 0.26)) * lip * (1.0 - 0.4 * abs(fnx));
            col = mix(col, min(foot_c + foot_lip, vec3<f32>(0.98)), 0.96);
        }
    }

    if (d_deck >= 1.0) {
        return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(0.98)), 1.0);
    }

    // 3. Matte Charcoal-Graphite Brushed Aluminum Fascia (~#1B1E24)
    let fp_mask = 1.0 - smoothstep(-0.5, 0.5, d_deck);
    var pcol = shade_sansui_charcoal(px, py, u_fp.fascia_rect, al_tex, al_grad);

    let top_dist = py - ry;
    let bot_dist = (ry + rh) - py;
    let left_dist = px - rx;
    let right_dist = (rx + rw) - px;

    // 45-degree machined top & bottom specular chamfers
    let top_cham = 1.0 - smoothstep(0.0, 2.4 * s, top_dist);
    pcol += vec3<f32>(0.42, 0.44, 0.48) * exp(-sq(top_dist / max(1.1 * s, 0.9))) * 0.66;
    pcol += vec3<f32>(0.08, 0.09, 0.11) * top_cham;
    pcol *= (1.0 - 0.58 * exp(-sq(bot_dist / max(1.5 * s, 1.0))));
    let bot_lip = exp(-sq((bot_dist - 2.2 * s) / max(0.95 * s, 0.7)));
    pcol += vec3<f32>(0.24, 0.25, 0.29) * bot_lip * 0.60;

    // Dark gunmetal anodized end trim
    let edge_d = min(left_dist, right_dist);
    if (edge_d < end_bevel_w + 1.5) {
        let bevel_t = 1.0 - smoothstep(0.0, end_bevel_w, edge_d);
        let side_tint = srgb_to_aces_hdr(vec3<f32>(0.155, 0.168, 0.195));
        pcol = mix(pcol, side_tint, bevel_t * 0.72);
        let seam_in = exp(-sq((edge_d - end_bevel_w) / 0.85));
        pcol *= (1.0 - 0.52 * seam_in);
        let outer_hi = exp(-sq(edge_d / 0.85));
        pcol += vec3<f32>(0.28, 0.30, 0.35) * outer_hi * 0.55;
    }

    // Header champagne-gold rule & utility column machined seam
    let d_hrule = abs(py - header_rule_y);
    if (d_hrule < 1.2 && px >= rx + 14.0 * s && px <= rx + rw - 14.0 * s) {
        let rm = 1.0 - smoothstep(0.0, 0.9, d_hrule);
        pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.54, 0.46, 0.31)), rm * 0.55);
    }
    let d_useam = abs(px - util_seam_x);
    if (d_useam < 2.0 * s && py >= header_rule_y && py <= ry + rh - 10.0 * s) {
        let gm = exp(-sq(d_useam / max(0.85 * s, 0.7)));
        let rm = exp(-sq((px - (util_seam_x + 1.3 * s)) / max(0.65 * s, 0.55)));
        pcol *= (1.0 - 0.62 * gm);
        pcol += vec3<f32>(0.20, 0.21, 0.25) * rm * 0.42;
    }
    pcol = min(pcol, vec3<f32>(0.96));

    // 4. Both Nano-Banana Sansui Decals (<= 0.98 linear HDR, 1.5 px AO shadow on gold crest)
    pcol = blend_decal_sampled(pcol, px, py, srect_emb, smp_emb, smp_emb_sh, true);
    pcol = blend_decal_sampled(pcol, px, py, srect_mod, smp_mod, 0.0, false);

    // 5. Left Utility Column: Machined Chrome 1/4-inch MIC Calibration Jack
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
            let rad_br = 0.86 + 0.14 * sin(ang * 2.0 - 0.7) + 0.05 * cos(rn * 36.0);
            var jc = srgb_to_aces_hdr(vec3<f32>(0.70, 0.71, 0.74)) * rad_br;
            if (rn < 0.76 && rn > 0.56) {
                let ring_n = abs(rn - 0.66) / 0.10;
                jc = srgb_to_aces_hdr(vec3<f32>(0.48, 0.49, 0.52)) * (0.76 + 0.34 * (1.0 - ring_n)) * rad_br;
            } else if (rn <= 0.56 && rn > 0.40) {
                jc = srgb_to_aces_hdr(vec3<f32>(0.18, 0.18, 0.20)) * (0.8 + 0.3 * sin(ang - 1.2));
            } else if (rn <= 0.40) {
                let bd = rn / 0.40;
                jc = srgb_to_aces_hdr(vec3<f32>(0.015, 0.015, 0.018)) * (0.4 + 0.6 * bd * bd);
            }
            let edge_spec = exp(-sq((rn - 0.94) / 0.06)) * 0.24;
            jc = min(jc + vec3<f32>(edge_spec), vec3<f32>(0.96));
            pcol = mix(pcol, jc, mm);
        }
    }

    // 6. Dual 8+8 Motorized Fader Bays (LEFT EQUALIZER & RIGHT EQUALIZER)
    var fader_cap_mask = 0.0;
    pcol = shade_fader_bay(pcol, px, py, u_fp.left_bay_rect, 0, s, eq_on, hover_fader, sil_tex, sil_grad, &fader_cap_mask);
    pcol = shade_fader_bay(pcol, px, py, u_fp.right_bay_rect, 8, s, eq_on, hover_fader, sil_tex, sil_grad, &fader_cap_mask);

    // 7. Recessed Central Smoked-Glass VFD Window + Live 4-Zone Cavity Radiosity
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
            var bc = srgb_to_aces_hdr(vec3<f32>(0.08, 0.09, 0.11));
            if (is_bot) {
                bc = srgb_to_aces_hdr(vec3<f32>(0.22, 0.24, 0.28))
                    + min(cav_rad * (0.16 * (0.45 + 0.55 * t_wall)), vec3<f32>(0.16));
            } else if (!is_top) {
                bc = srgb_to_aces_hdr(vec3<f32>(0.13, 0.14, 0.17))
                    + min(cav_rad * (0.11 * (0.40 + 0.60 * t_wall)), vec3<f32>(0.16));
            } else {
                bc += min(cav_rad * (0.065 * (0.35 + 0.65 * t_wall)), vec3<f32>(0.12));
            }
            let rim = 1.0 - smoothstep(0.0, 1.0, abs(d_vfd - 0.8));
            bc = mix(bc, srgb_to_aces_hdr(vec3<f32>(0.64, 0.62, 0.58)), rim * 0.68);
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

    // 8. Central Computer Console Recessed Panel + Sub-Bay Divider
    let cc = vec2<f32>(con.x + con.z * 0.5, con.y + con.w * 0.5);
    let ch = vec2<f32>(con.z * 0.5, con.w * 0.5);
    let d_con = sd_round_box(vec2<f32>(px, py) - cc, ch, 2.0 * s);
    if (d_con < 1.6 * s) {
        let con_rim = 1.0 - smoothstep(0.0, 1.1 * s, abs(d_con - 0.6 * s));
        pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.36, 0.35, 0.32)), con_rim * 0.55);
        if (d_con < 0.6) {
            let cm = 1.0 - smoothstep(-0.5, 0.5, d_con);
            var cp = srgb_to_aces_hdr(vec3<f32>(0.088, 0.095, 0.114));
            let br_c = (hash21(vec2<f32>(floor(px * 0.015), floor(py))) - 0.5) * 0.05;
            cp *= (1.0 + br_c);
            let d_sep = abs(px - knob_sep_x);
            if (d_sep < 1.3 * s && py >= con.y + 6.0 * s && py <= con.y + con.w - 6.0 * s) {
                cp = mix(cp, srgb_to_aces_hdr(vec3<f32>(0.44, 0.40, 0.32)), exp(-sq(d_sep / 0.8)) * 0.65);
            }
            pcol = mix(pcol, min(cp, vec3<f32>(0.98)), cm);
        }
    }

    // 9. 13 Tactile Flat Switches + Status Micro-LED Bars
    let deck_silk_cov = sample_deck_silk(px, py, deck);
    let silver_rim = srgb_to_aces_hdr(vec3<f32>(0.64, 0.64, 0.66));
    var btn_cap_mask = 0.0;
    for (var bi = 0; bi < 13; bi = bi + 1) {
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

        if (px < b.x - 4.5 * s || px > b.z + 4.5 * s || py < b.y - 11.5 * s || py > b.w + 4.5 * s) {
            continue;
        }

        // Recessed micro-LED bar above every switch
        let lw = min(12.0 * s, max(6.0 * s, (b.z - b.x) * 0.34));
        let lh = 2.3 * s;
        let ly = b.y - 5.2 * s;
        let d_lens = sd_round_box(vec2<f32>(px - b_cx, py - ly), vec2<f32>(lw * 0.5, lh * 0.5), 0.6 * s);
        if (is_lit) {
            let dx_l = (px - b_cx) / max(lw * 0.9, 1.0);
            let dy_l = (py - ly) / max(lh * 2.6, 1.0);
            pcol = min(pcol + led_col * exp(-(dx_l * dx_l * 1.1 + dy_l * dy_l * 0.9)) * 0.24 * led_amt, vec3<f32>(0.98));
        }
        if (d_lens < 1.3 * s) {
            let housing_m = 1.0 - smoothstep(-0.5, 0.5, d_lens - 0.8 * s);
            pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.015, 0.017, 0.020)), housing_m);
            let lens_m = 1.0 - smoothstep(-0.5, 0.5, d_lens);
            if (is_lit) {
                let core = exp(-sq((py - ly) / max(lh * 0.34, 0.4)));
                let c_on = mix(led_col * (0.65 + 1.05 * led_amt), vec3<f32>(2.15, 2.15, 2.10) * led_amt, core * 0.40);
                pcol = mix(pcol, c_on, lens_m);
            } else {
                let c_off = srgb_to_aces_hdr(max(led_col * 0.14, vec3<f32>(0.04, 0.04, 0.045)));
                pcol = mix(pcol, c_off, lens_m);
            }
        }

        // Recessed gap well + flat charcoal-graphite computer switch keycap
        let d_btn = sd_round_box(vec2<f32>(px - b_cx, py - b_cy), vec2<f32>(b_hw, b_hh), 1.4 * s);
        if (d_btn < 2.0 * s) {
            if (d_btn > -0.5) {
                let well_m = 1.0 - smoothstep(-0.5, 0.5, d_btn - 1.0 * s);
                pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.012, 0.014, 0.018)), well_m * 0.90);
            }
            if (d_btn < 0.6) {
                let bm = 1.0 - smoothstep(-0.5, 0.5, d_btn);
                let bu = clamp((px - b.x) / max(b.z - b.x, 1.0), 0.0, 1.0);
                let bv = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);

                let base_idle = select(vec3<f32>(0.155, 0.165, 0.188), vec3<f32>(0.188, 0.194, 0.214), bi == 0);
                let base_hov = vec3<f32>(0.235, 0.250, 0.282);
                let cap_base = select(srgb_to_aces_hdr(base_idle), srgb_to_aces_hdr(base_hov), is_hov);
                let grain = 1.0 + (hash21(vec2<f32>(floor(px * 0.03), floor(py))) - 0.5) * 0.04;
                var bc = cap_base * mix(1.22, 0.76, bv) * grain;
                if (is_lit) {
                    bc += led_col * exp(-bv * 4.2) * 0.15 * led_amt * exp(-sq((bu - 0.5) * 2.2));
                }
                bc += vec3<f32>(0.32, 0.34, 0.38) * exp(-sq((py - b.y) / max(0.85 * s, 0.7))) * 0.48;
                bc *= (1.0 - 0.40 * smoothstep(b.w - 1.8 * s, b.w, py));
                if (bi == 0) {
                    let s_rim = 1.0 - smoothstep(0.0, 0.9, abs(d_btn + 0.5));
                    bc = mix(bc, silver_rim * 0.85, s_rim * 0.72);
                }
                if (is_hov) {
                    bc += vec3<f32>(0.10, 0.28, 0.34) * exp(-sq((d_btn + 0.6) / 0.75));
                }
                bc = min(bc, vec3<f32>(0.98));

                let ink = min(
                    select(
                        srgb_to_aces_hdr(vec3<f32>(0.86, 0.84, 0.78)),
                        srgb_to_aces_hdr(vec3<f32>(0.98, 0.96, 0.90)),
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

    // 10. Twin Small Knurled Rotary Trim Knobs (OUTPUT LEVEL / PINK NOISE LEVEL)
    pcol = shade_trim_knob(pcol, px, py, u_fp.knobs[0], s, hover_knob == 0, srgb_to_aces_hdr(vec3<f32>(0.98, 0.78, 0.34)));
    pcol = shade_trim_knob(pcol, px, py, u_fp.knobs[1], s, hover_knob == 1, srgb_to_aces_hdr(vec3<f32>(0.36, 0.90, 1.00)));

    var knob_body_mask = 0.0;
    for (var ki = 0; ki < 2; ki = ki + 1) {
        let kn = u_fp.knobs[ki];
        if (kn.z >= 4.0) {
            let dk = length(vec2<f32>(px - kn.x, py - kn.y));
            knob_body_mask = max(knob_body_mask, 1.0 - smoothstep(-0.5, 0.5, dk - kn.z));
        }
    }

    // 11. 1:1 live deck-space panel & escutcheon silkscreen typography (strictly <= 0.98 linear)
    let panel_silk = deck_silk_cov * (1.0 - btn_cap_mask) * (1.0 - fader_cap_mask) * (1.0 - knob_body_mask);
    let k_ink = min(srgb_to_aces_hdr(vec3<f32>(0.88, 0.84, 0.73)), vec3<f32>(0.98));
    pcol = mix(pcol, k_ink, panel_silk * 0.95);

    col = mix(col, pcol, fp_mask);
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
