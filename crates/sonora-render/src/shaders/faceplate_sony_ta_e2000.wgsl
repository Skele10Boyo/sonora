// Bespoke Photorealistic 2.5D Light-Transport Shader: Sony ES TA-E2000ESD
// Physical heightfield normals, studio softbox GGX lighting, multi-radius AO drop shadows,
// figured Santos rosewood side cheeks, mipmapped 2K Nano-Banana metallic brand decals,
// smoked-glass dual-zone VFD cavity, conic-anisotropic lathe knobs & recessed control bay.

struct SonyTaE2000Uniform {
    canvas_and_mode: vec4<f32>,    // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    deck_rect: vec4<f32>,          // [deck_x, deck_y, deck_w, deck_h]
    fascia_rect: vec4<f32>,        // [rx, ry, rw, rh]
    vfd_rect: vec4<f32>,           // [vx, vy, vw, vh]
    bay_rect: vec4<f32>,           // [bay_x, bay_y, bay_w, bay_h]
    cheek_and_scale: vec4<f32>,    // [cheek_w, seam_w, unit_s, header_rule_y]
    sony_emblem_rect: vec4<f32>,   // [x, y, w, h]
    es_badge_rect: vec4<f32>,      // [x, y, w, h]
    series_badge_rect: vec4<f32>,  // [x, y, w, h]
    model_decal_rect: vec4<f32>,   // [x, y, w, h]
    phones_jack: vec4<f32>,        // [cx, cy, r, _]
    optics_and_hover: vec4<f32>,   // [vfd_spill_amber, vfd_spill_cyan, dimmer_gain, hover_knob_idx]
    hover_btn_and_audio: vec4<f32>,// [hover_btn_idx, audio_energy, contour_on, air_hx_on]
    knobs: array<vec4<f32>, 3>,    // [SPACE MIX, ROOM SIZE, MASTER ATTENUATOR]
    buttons: array<vec4<f32>, 18>, // [x0, y0, x1, y1]
    btn_states: array<vec4<f32>, 18>, // [lit_01 (-1 = no lens), led_r, led_g, led_b]
    silk_rects: array<vec4<f32>, 24>, // [x0, y0, w, h]
    cavity_radiance: array<vec4<f32>, 4>, // [r, g, b, intensity] live 4-zone bounce
};

@group(0) @binding(0) var<uniform> u_fp: SonyTaE2000Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_sony: texture_2d<f32>;
@group(0) @binding(6) var t_decal_es: texture_2d<f32>;
@group(0) @binding(7) var t_decal_series: texture_2d<f32>;
@group(0) @binding(8) var t_decal_model: texture_2d<f32>;
@group(0) @binding(9) var s_mat: sampler;
@group(0) @binding(10) var t_mat_wood: texture_2d<f32>;
@group(0) @binding(11) var t_mat_al_black: texture_2d<f32>;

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

fn fbm4(p_in: vec2<f32>) -> f32 {
    var p = p_in;
    var val = 0.0;
    var amp = 0.5;
    let rot = mat2x2<f32>(0.80, -0.60, 0.60, 0.80);
    for (var i = 0; i < 4; i = i + 1) {
        val += amp * value_noise(p);
        p = rot * p * 2.03 + vec2<f32>(17.3, 9.1);
        amp *= 0.5;
    }
    return val;
}

fn ggx_spec(n: vec3<f32>, v: vec3<f32>, l: vec3<f32>, rough: f32) -> f32 {
    let h = normalize(v + l);
    let ndh = max(dot(n, h), 0.0);
    let ndl = max(dot(n, l), 0.0);
    let a = max(rough * rough, 0.002);
    let a2 = a * a;
    let denom = ndh * ndh * (a2 - 1.0) + 1.0;
    return (a2 / max(PI * denom * denom, 1.0e-5)) * ndl;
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

// Snaps decal origin & height to exact integer physical pixels while preserving native pixel AR.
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

// Composites a decal already sampled in uniform control flow via `textureSampleBias(..., -0.45)`.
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
            col *= (1.0 - clamp(sh_a * 0.45, 0.0, 0.60));
        }
    }
    let u = (px - srect.x) / srect.z;
    let v = (py - srect.y) / srect.w;
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        // Recover straight linear color from premultiplied Rgba8UnormSrgb mip fetch,
        // invert ACES for perceptual parity, then cap strictly <= 0.98 so zero bloom bleeds.
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.86));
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

// Organic figured Santos rosewood with real macro veneer tile, recessed pore micro-height & glossy clearcoat.
fn shade_santos_rosewood(
    px: f32,
    py: f32,
    cx0: f32,
    cy0: f32,
    cw: f32,
    ch: f32,
    is_left: bool,
    wood_tex: vec4<f32>,
    wood_grad: vec2<f32>,
) -> vec3<f32> {
    let u = clamp((px - cx0) / max(cw, 1.0), 0.0, 1.0);
    let v = clamp((py - cy0) / max(ch, 1.0), 0.0, 1.0);
    let seed = select(41.7, 13.3, is_left);

    let warp_a = fbm4(vec2<f32>(u * 2.8 + seed, v * 3.1));
    let fine_grain = value_noise(vec2<f32>(px * 0.14 + seed * 3.0, py * 0.024));
    let figure = clamp(warp_a * 0.65 + fine_grain * 0.35, 0.0, 1.0);

    // Real de-lit Santos rosewood cathedral veneer + recessed pore shadow from micro-height alpha.
    let pore_ao = mix(0.42, 1.08, smoothstep(0.08, 0.88, wood_tex.a));
    let c_body = srgb_to_aces_hdr(vec3<f32>(0.310, 0.128, 0.076));
    let c_swirl = srgb_to_aces_hdr(vec3<f32>(0.518, 0.235, 0.133));
    let proc_albedo = mix(c_body, c_swirl, smoothstep(0.24, 0.72, figure));
    let tile_albedo = clamp(wood_tex.rgb * 1.48, vec3<f32>(0.008, 0.002, 0.001), vec3<f32>(0.42, 0.16, 0.08));
    let albedo = mix(proc_albedo, tile_albedo, 0.84) * pore_ao;

    // Macro smooth clearcoat normal stays liquid-glossy; underlying substrate diffuse receives pore relief.
    let t_outer = select(u, 1.0 - u, is_left);
    let nx_base = (u - 0.5) * 1.45;
    let nx_curve = nx_base + select(0.45, -0.45, is_left) * pow(t_outer, 2.2);
    let nx_inner = select(-0.42, 0.42, is_left) * pow(1.0 - t_outer, 4.0);
    let top_bevel = smoothstep(0.018, 0.0, v);
    let bot_bevel = smoothstep(0.982, 1.0, v);
    let ny = -top_bevel * 0.65 + bot_bevel * 0.65;
    let n_coat = normalize(vec3<f32>(nx_curve + nx_inner, ny, 0.88));
    let n_sub = normalize(n_coat + vec3<f32>(-wood_grad.x * 1.65, -wood_grad.y * 1.65, 0.0));

    let v_dir = vec3<f32>(0.0, 0.0, 1.0);
    let l_key = normalize(vec3<f32>(-0.24, -0.52, 0.82));
    let l_fill = normalize(vec3<f32>(0.55, -0.18, 0.81));

    let ndl = max(dot(n_sub, l_key), 0.0);
    let ndl_f = max(dot(n_sub, l_fill), 0.0);
    let diff = 0.24 + 0.72 * ndl + 0.16 * ndl_f;

    // Glossy polyurethane clearcoat Fresnel + overhead studio softbox ribbon highlight
    let fres = 0.04 + 0.96 * pow(1.0 - max(n_coat.z, 0.0), 4.0);
    let spec_broad = ggx_spec(n_sub, v_dir, l_key, 0.26) * 0.26;
    let spec_coat = ggx_spec(n_coat, v_dir, l_key, 0.085) * (0.22 + 0.50 * fres);
    let spec_ribbon = exp(-pow((t_outer - 0.68) * 5.2, 2.0)) * (0.14 + 0.18 * (1.0 - v));

    var col = albedo * diff;
    col += vec3<f32>(1.0, 0.90, 0.78) * (spec_broad + spec_coat * 0.58 + spec_ribbon * 0.22);

    // Subtle dark vignette hugging outer edge & machined seam + physical 1.1 px top chamfer catchlight
    let seam_ao = 1.0 - 0.48 * pow(1.0 - t_outer, 6.0);
    let outer_ao = 1.0 - 0.34 * pow(t_outer, 5.0);
    col *= seam_ao * outer_ao;
    col += vec3<f32>(0.85, 0.66, 0.48) * exp(-pow((py - cy0) / 1.1, 2.0)) * 0.18;
    col *= (1.0 - 0.45 * smoothstep(ch - 2.0, ch, py - cy0));
    return min(col, vec3<f32>(0.98));
}

// Brushed black-anodized aluminum fascia (#13161c) modulated by seamless optical material tile & micro-grooves.
fn shade_brushed_aluminum(
    px: f32,
    py: f32,
    rect: vec4<f32>,
    al_tex: vec4<f32>,
    al_grad: vec2<f32>,
) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_aces_hdr(vec3<f32>(0.0745, 0.0863, 0.1098)); // #13161c

    // Normalized optical abrasive streak ratio preserves authentic obsidian tint.
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let tile_ratio = clamp(al_lum / 0.0162, 0.62, 1.48);
    let groove_ao = 0.88 + 0.24 * al_tex.a;
    let r2 = value_noise(vec2<f32>(px * 0.008, py * 0.48));
    let r3 = value_noise(vec2<f32>(px * 0.002 + 4.2, py * 0.14));
    let scratch = (tile_ratio - 1.0) * 0.42 + (r3 - 0.5) * 0.032;

    // Overhead studio softbox vertical sheen across anodized panel
    let softbox = 0.80 + 0.34 * exp(-pow((v - 0.16) * 2.1, 2.0))
        + 0.12 * exp(-pow((u - 0.36) * 1.9, 2.0))
        - 0.22 * pow(v, 1.85);
    var col = base * (softbox * (1.0 + scratch) * groove_ao);

    // Anisotropic micro-groove normal specular highlight driven by .a height derivative
    let n_al = normalize(vec3<f32>(-al_grad.x * 0.32, -al_grad.y * 2.10, 1.0));
    let ndh_g = max(dot(n_al, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0);
    col += vec3<f32>(0.013, 0.015, 0.019) * pow(ndh_g, 24.0) * smoothstep(0.90, 0.05, v);

    // Faint warm ambient lift near outer edge-rub patina (physical pixels)
    let edge_wear = smoothstep(3.0, 0.0, py - rect.y) + smoothstep(3.0, 0.0, rect.y + rect.w - py) * 0.45;
    col += vec3<f32>(0.08, 0.085, 0.098) * edge_wear * (0.25 + 0.20 * r2);

    // Fine micro-groove specular highlight streaks
    let fine_hi = smoothstep(0.58, 0.96, al_tex.a);
    col += vec3<f32>(0.0038, 0.0044, 0.0056) * fine_hi * smoothstep(0.78, 0.0, v);
    return min(col, vec3<f32>(0.96));
}

// 2.5D ray-shaded lathe-turned rotary knob with diamond knurling, 4-lobe conic-anisotropic top disc,
// physical-pixel concentric lathe grooves, cast AO drop shadow, tick collar, and emissive LED pip.
fn shade_es_rotary_knob(
    base_col: vec3<f32>,
    px: f32,
    py: f32,
    k: vec4<f32>,
    s: f32,
    is_master: bool,
    is_hov: bool,
    led_rgb: vec3<f32>,
) -> vec3<f32> {
    var col = base_col;
    let kc = k.xy;
    let r = k.z;
    if (r < 4.0) { return col; }
    let kv = clamp(k.w, 0.0, 1.0);
    let p = vec2<f32>(px - kc.x, py - kc.y);
    let d = length(p);
    let max_reach = r + select(16.0, 22.0, is_master) * s;
    if (d > max_reach) { return col; }

    let start_a = -1.25 * PI; // -135 deg from 12 o'clock (in atan2(x, -y) frame)
    let span_a = 1.50 * PI;   // +270 deg sweep
    let val_ang = start_a + kv * span_a;

    // 1. Radial silkscreened attenuator tick ring (-135 deg .. +135 deg) with 1.0 px AA
    let ang_top = atan2(p.x, -p.y);
    let tick_count = select(13, 21, is_master);
    let major_step = select(3, 5, is_master);
    let t_r_in = r + 3.2 * s;
    let t_r_out_maj = r + select(6.6, 8.8, is_master) * s;
    let t_r_out_min = r + select(5.0, 6.2, is_master) * s;
    if (d >= t_r_in - 1.0 && d <= t_r_out_maj + 1.0 && abs(ang_top) <= 0.77 * PI) {
        let u_ang = (ang_top - start_a) / span_a;
        let idx_f = u_ang * f32(tick_count - 1);
        let idx_i = clamp(i32(round(idx_f)), 0, tick_count - 1);
        let da_px = abs(idx_f - f32(idx_i)) * (span_a / f32(tick_count - 1)) * d;
        let is_maj = (idx_i % major_step) == 0;
        let r_end = select(t_r_out_min, t_r_out_maj, is_maj);
        let t_hw = select(0.55, 0.90, is_maj) * max(s * 0.45, 0.75);
        if (d <= r_end + 0.8 && da_px < t_hw + 0.8) {
            let tm = (1.0 - smoothstep(-0.5, 0.5, da_px - t_hw))
                * smoothstep(-0.5, 0.5, d - t_r_in)
                * (1.0 - smoothstep(-0.5, 0.5, d - r_end));
            let tick_ink = min(
                select(
                    srgb_to_aces_hdr(vec3<f32>(0.50, 0.54, 0.60)),
                    srgb_to_aces_hdr(vec3<f32>(0.78, 0.82, 0.88)),
                    is_maj,
                ),
                vec3<f32>(0.98),
            );
            col = mix(col, tick_ink, tm * select(0.66, 0.88, is_maj));
        }
    }

    // 2. Soft directional AO cast shadow down-right (+4 px, +7 px scaled for master)
    let sh_off = select(vec2<f32>(2.5, 4.5), vec2<f32>(4.0, 7.0), is_master) * s;
    let sh_d = length(p - sh_off) - (r + 0.8 * s);
    let sh_soft = select(4.5, 7.5, is_master) * s;
    let sh_ao = exp(-max(sh_d, 0.0) / max(sh_soft, 1.0)) * smoothstep(sh_soft * 2.2, -r * 0.35, sh_d);
    col *= (1.0 - 0.72 * clamp(sh_ao, 0.0, 1.0));

    // Tight contact AO shadow ring around base well
    let well_d = d - (r + 2.0 * s);
    if (well_d < 2.2 * s && well_d > -1.0) {
        let well_m = 1.0 - smoothstep(r + 1.0 * s, r + 2.2 * s, d);
        col = mix(col, srgb_to_aces_hdr(vec3<f32>(0.015, 0.017, 0.022)), well_m * 0.90);
    }

    // 3. Knob body: diamond-knurled cylinder sidewall + 45-deg bevel + 4-lobe spun conic-anisotropic disc
    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let skirt_w = select(2.8, 5.2, is_master) * s;
        let face_r = max(r - skirt_w, 2.0);
        let l_key = normalize(vec3<f32>(-0.34, -0.56, 0.76));
        let v_dir = vec3<f32>(0.0, 0.0, 1.0);
        let ang_cyl = atan2(p.y, p.x);

        // Sidewall: 72-tooth diamond knurl on master (40 on sub-knobs) catching rim light
        let teeth = select(40.0, 72.0, is_master);
        let knurl_wave = cos(ang_cyl * teeth);
        let knurl_cross = cos(ang_cyl * teeth * 0.5 + (d - face_r) * 1.15);
        let knurl_h = knurl_wave * 0.70 + knurl_cross * 0.30;
        let rad_dir = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
        let tang_dir = vec2<f32>(-rad_dir.y, rad_dir.x);
        let n_skirt = normalize(vec3<f32>(rad_dir * 0.80 + tang_dir * (knurl_h * 0.38), 0.45));
        let skirt_albedo = srgb_to_aces_hdr(vec3<f32>(0.105, 0.115, 0.135));
        let skirt_diff = 0.22 + 0.78 * max(dot(n_skirt, l_key), 0.0);
        let skirt_spec = ggx_spec(n_skirt, v_dir, l_key, 0.24) * 0.85;
        let tooth_ao = 0.54 + 0.46 * smoothstep(-0.65, 0.65, knurl_h);
        var knob_c = min((skirt_albedo * skirt_diff + vec3<f32>(0.90, 0.94, 1.0) * skirt_spec) * tooth_ao, vec3<f32>(0.98));

        // Top spun dark-gunmetal 4-lobe conic-anisotropic disc (rotates live with knob angle!)
        let face_m = 1.0 - smoothstep(-0.5, 0.5, d - face_r);
        if (face_m > 0.001) {
            let rn = d / max(face_r, 1.0);
            let rel_ang = ang_top - val_ang;
            let lobe4 = pow(abs(cos(2.0 * rel_ang - 0.55)), 1.5);
            let lobe_box = pow(abs(cos(2.0 * (ang_top + 0.72))), 2.2);
            // Physical-pixel concentric spun-aluminum lathe micro-grooves
            let lathe_rings = 0.962 + 0.038 * sin(d * 1.85);
            let dome_n = normalize(vec3<f32>(-p.x / max(face_r * 6.5, 1.0), -p.y / max(face_r * 6.5, 1.0), 1.0));
            let face_diff = 0.76 + 0.36 * max(dot(dome_n, l_key), 0.0);

            let gun_dark = srgb_to_aces_hdr(vec3<f32>(0.095, 0.104, 0.122));
            let gun_hi = srgb_to_aces_hdr(vec3<f32>(0.245, 0.268, 0.310));
            var face_c = mix(gun_dark, gun_hi, clamp(lobe4 * 0.55 + lobe_box * 0.45, 0.0, 1.0)) * lathe_rings * face_diff;

            // Fine physical-pixel machined concentric groove accents
            let g1 = exp(-pow((d - face_r * 0.42) / 0.85, 2.0));
            let g2 = exp(-pow((d - face_r * 0.70) / 0.85, 2.0));
            face_c *= (1.0 - 0.20 * (g1 + g2));
            // Subtle center lathe dimple shading
            face_c *= (0.86 + 0.14 * smoothstep(0.0, 0.24, rn));

            // 45-degree diamond-cut bright rim bevel around top face edge (physical pixel crispness)
            let cham_m = exp(-pow((d - face_r + 0.9) / 0.85, 2.0));
            let cham_lit = 0.28 + 0.72 * clamp(dot(rad_dir, normalize(vec2<f32>(-0.6, -0.8))) * 0.5 + 0.5, 0.0, 1.0);
            face_c += vec3<f32>(0.42, 0.46, 0.54) * cham_m * cham_lit;

            // Machined dark index groove along pointer angle (1.0 px AA edges)
            let dir = vec2<f32>(sin(val_ang), -cos(val_ang));
            let perp = vec2<f32>(dir.y, -dir.x);
            let along = dot(p, dir);
            let side = abs(dot(p, perp));
            let groove_hw = max(0.75, 0.65 * s);
            if (along >= face_r * 0.36 && along <= face_r * 0.90 && side < groove_hw + 1.0) {
                let groove_m = 1.0 - smoothstep(-0.5, 0.5, side - groove_hw);
                face_c = mix(face_c, srgb_to_aces_hdr(vec3<f32>(0.02, 0.022, 0.028)), groove_m * 0.88);
            }
            // Clamp non-emissive spun aluminum face strictly <= 0.98 before emissive LED pip.
            face_c = min(face_c, vec3<f32>(0.98));

            // Glowing inset fiber-optic LED pointer pip (self-emissive HDR 1.95..2.4)
            let pip_pos = dir * (face_r * select(0.68, 0.74, is_master));
            let pip_d = length(p - pip_pos);
            let pip_r = select(1.9, 2.5, is_master) * s;
            let pip_hdr = led_rgb * 1.95;
            if (pip_d < pip_r * 4.5) {
                let pip_halo = exp(-pow(pip_d / max(pip_r * 1.9, 0.8), 2.0)) * 0.36;
                face_c += led_rgb * pip_halo;
                let well_p = 1.0 - smoothstep(-0.5, 0.5, pip_d - pip_r * 1.15);
                face_c = mix(face_c, srgb_to_aces_hdr(vec3<f32>(0.03, 0.015, 0.012)), well_p);
                let jewel = 1.0 - smoothstep(-0.5, 0.5, pip_d - pip_r * 0.72);
                let hot_pip = mix(pip_hdr, vec3<f32>(2.4, 2.2, 2.1), exp(-pow(pip_d / max(pip_r * 0.42, 0.5), 2.0)) * 0.70);
                face_c = mix(face_c, hot_pip, jewel);
            }

            knob_c = mix(knob_c, face_c, face_m);
        }

        if (is_hov) {
            let h_rim = exp(-pow((d - r + 0.6) / 0.9, 2.0));
            knob_c = mix(knob_c, min(knob_c + vec3<f32>(0.72, 0.48, 0.18), vec3<f32>(0.98)), h_rim * 0.70);
        }
        col = mix(col, knob_c, body_m);
    }

    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let px = in.pos.x;
    let py = in.pos.y;
    let s = max(u_fp.cheek_and_scale.z, 0.4);
    let deck = u_fp.deck_rect;

    // Sample seamless optical material tiles & micro-height gradients unconditionally
    // in uniform control flow before any early return (`textureSampleBias(..., -0.25)`).
    let mat_scale = max(s, 0.75);
    let wood_uv_l = vec2<f32>(px - deck.x, py - deck.y) / (256.0 * mat_scale);
    let wood_uv_r = wood_uv_l + vec2<f32>(0.37, 0.61);
    let wood_tex_l = textureSampleBias(t_mat_wood, s_mat, wood_uv_l, -0.25);
    let wood_grad_l = vec2<f32>(dpdx(wood_tex_l.a), dpdy(wood_tex_l.a));
    let wood_tex_r = textureSampleBias(t_mat_wood, s_mat, wood_uv_r, -0.25);
    let wood_grad_r = vec2<f32>(dpdx(wood_tex_r.a), dpdy(wood_tex_r.a));
    let al_uv = vec2<f32>(px, py) / (320.0 * mat_scale);
    let al_tex = textureSampleBias(t_mat_al_black, s_mat, al_uv, -0.25);
    let al_grad = vec2<f32>(dpdx(al_tex.a), dpdy(al_tex.a));

    // BareSpectrum Mode: 100% edge-to-edge 1:1 native physical-pixel TA-E2000ESD VFD display
    if (!is_fp) {
        let active_rect = vec4<f32>(0.0, 0.0, vp_w, vp_h);
        let c = sample_display_crisp(px, py, active_rect) * u_fp.optics_and_hover.z;
        return vec4<f32>(clamp(c, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
    }

    // Sample all 4 Lanczos-3 mipmapped brand decals unconditionally in uniform control flow
    // with `textureSampleBias(..., -0.45)` so brushed chrome & micro-silkscreen stay tack-sharp.
    let srect_sony = snap_decal_rect(u_fp.sony_emblem_rect, t_decal_sony);
    let srect_es = snap_decal_rect(u_fp.es_badge_rect, t_decal_es);
    let srect_ser = snap_decal_rect(u_fp.series_badge_rect, t_decal_series);
    let srect_mod = snap_decal_rect(u_fp.model_decal_rect, t_decal_model);

    let smp_sony = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py, srect_sony), -0.45);
    let smp_sony_sh = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py - 1.5, srect_sony), -0.45).a;
    let smp_es = textureSampleBias(t_decal_es, s_decal, decal_uv(px, py, srect_es), -0.45);
    let smp_es_sh = textureSampleBias(t_decal_es, s_decal, decal_uv(px, py - 1.5, srect_es), -0.45).a;
    let smp_ser = textureSampleBias(t_decal_series, s_decal, decal_uv(px, py, srect_ser), -0.45);
    let smp_mod = textureSampleBias(t_decal_model, s_decal, decal_uv(px, py, srect_mod), -0.45);

    let rx = u_fp.fascia_rect.x;
    let ry = u_fp.fascia_rect.y;
    let rw = u_fp.fascia_rect.z;
    let rh = u_fp.fascia_rect.w;
    let cheek_w = u_fp.cheek_and_scale.x;
    let seam_w = u_fp.cheek_and_scale.y;
    let header_rule_y = floor(u_fp.cheek_and_scale.w) + 0.5;
    let hover_knob = i32(round(u_fp.optics_and_hover.w));
    let hover_btn = i32(round(u_fp.hover_btn_and_audio.x));
    let dimmer_gain = u_fp.optics_and_hover.z;

    // 1. Acoustic #060608 Vertical-Ribbed Studio Backdrop (ZERO 3D table or plinth!)
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.028, 0.029, 0.038)); // deep acoustic #07070a
    let rib_pitch = clamp(18.0 * s, 12.0, 30.0);
    let rib_phase = (px / rib_pitch) * TAU;
    let rib_n = normalize(vec3<f32>(sin(rib_phase) * 0.42, 0.0, 1.0));
    let bg_light = normalize(vec3<f32>(-0.28, -0.45, 0.85));
    let rib_shade = 0.56 + 0.86 * max(dot(rib_n, bg_light), 0.0);
    let wall_spot = 0.80 + 0.62 * exp(-pow((in.uv.x - 0.5) * 1.55, 2.0) - pow((in.uv.y - 0.42) * 1.7, 2.0));
    let vig = clamp(1.0 - 0.44 * pow(length((in.uv - vec2<f32>(0.5, 0.50)) * vec2<f32>(1.1, 1.35)), 1.6), 0.28, 1.0);
    var col = min(bg_base * rib_shade * wall_spot * vig, vec3<f32>(0.98));

    // 2. Soft Multi-Layered AO & Directional Cast Drop Shadow behind Chassis
    let deck_c = vec2<f32>(deck.x + deck.z * 0.5, deck.y + deck.w * 0.5);
    let deck_half = vec2<f32>(deck.z * 0.5, deck.w * 0.5);
    let d_deck = sd_round_box(vec2<f32>(px, py) - deck_c, deck_half, 4.0 * s);
    let d_sh_mid = sd_round_box(vec2<f32>(px - 3.0 * s, py - 11.0 * s) - deck_c, deck_half, 6.0 * s);
    let d_sh_wide = sd_round_box(vec2<f32>(px - 5.0 * s, py - 24.0 * s) - deck_c, deck_half, 10.0 * s);
    let sh_contact = exp(-max(d_deck, 0.0) / max(4.5 * s, 1.0)) * 0.75;
    let sh_mid = exp(-max(d_sh_mid, 0.0) / max(20.0 * s, 1.0)) * 0.58;
    let sh_wide = exp(-max(d_sh_wide, 0.0) / max(54.0 * s, 1.0)) * 0.42;
    col *= (1.0 - clamp(sh_contact + sh_mid + sh_wide, 0.0, 0.92));

    // Subtle anodized isolation feet tucked below fascia flanks
    let foot_h = 6.0 * s;
    if (py >= deck.y + deck.w - 1.0 && py <= deck.y + deck.w + foot_h) {
        let foot_w = 78.0 * s;
        let f_l_x = rx + 52.0 * s;
        let f_r_x = rx + rw - 52.0 * s - foot_w;
        let in_l = px >= f_l_x && px <= f_l_x + foot_w;
        let in_r = px >= f_r_x && px <= f_r_x + foot_w;
        if (in_l || in_r) {
            let fx = select(px - f_r_x, px - f_l_x, in_l);
            let fnx = (fx / foot_w - 0.5) * 2.0;
            let foot_c = srgb_to_aces_hdr(vec3<f32>(0.055, 0.060, 0.072)) * (0.65 + 0.45 * (1.0 - fnx * fnx));
            let lip = smoothstep(deck.y + deck.w + foot_h - 2.2 * s, deck.y + deck.w + foot_h - 0.6 * s, py);
            let foot_lip = srgb_to_aces_hdr(vec3<f32>(0.22, 0.23, 0.26)) * lip * (1.0 - 0.4 * abs(fnx));
            col = mix(col, min(foot_c + foot_lip, vec3<f32>(0.98)), 0.96);
        }
    }

    // 3. Figured Santos Rosewood Side Cheeks (2.5% deck width each) + crisp Reveal Shadow Groove
    let lc_rect = vec4<f32>(deck.x, deck.y, cheek_w, deck.w);
    let rc_rect = vec4<f32>(deck.x + deck.z - cheek_w, deck.y, cheek_w, deck.w);
    let d_lc = sd_round_box(
        vec2<f32>(px - (lc_rect.x + lc_rect.z * 0.5), py - (lc_rect.y + lc_rect.w * 0.5)),
        vec2<f32>(lc_rect.z * 0.5, lc_rect.w * 0.5),
        2.5 * s,
    );
    if (d_lc < 1.0) {
        let m = 1.0 - smoothstep(-0.5, 0.5, d_lc);
        let wc = shade_santos_rosewood(px, py, lc_rect.x, lc_rect.y, lc_rect.z, lc_rect.w, true, wood_tex_l, wood_grad_l);
        col = mix(col, wc, m);
    }
    let d_rc = sd_round_box(
        vec2<f32>(px - (rc_rect.x + rc_rect.z * 0.5), py - (rc_rect.y + rc_rect.w * 0.5)),
        vec2<f32>(rc_rect.z * 0.5, rc_rect.w * 0.5),
        2.5 * s,
    );
    if (d_rc < 1.0) {
        let m = 1.0 - smoothstep(-0.5, 0.5, d_rc);
        let wc = shade_santos_rosewood(px, py, rc_rect.x, rc_rect.y, rc_rect.z, rc_rect.w, false, wood_tex_r, wood_grad_r);
        col = mix(col, wc, m);
    }
    // Crisp dark shadow reveal seam between rosewood cheeks and brushed aluminum fascia
    let in_seam_l = px >= lc_rect.x + lc_rect.z - 0.5 && px <= rx + 0.5;
    let in_seam_r = px >= rx + rw - 0.5 && px <= rc_rect.x + 0.5;
    if ((in_seam_l || in_seam_r) && py >= ry - 1.0 && py <= ry + rh + 1.0 && seam_w > 0.5) {
        col = srgb_to_aces_hdr(vec3<f32>(0.008, 0.008, 0.012));
    }

    // 4. Brushed Black-Anodized Aluminum Fascia
    let f_center = vec2<f32>(rx + rw * 0.5, ry + rh * 0.5);
    let f_half = vec2<f32>(rw * 0.5, rh * 0.5);
    let d_fas = sd_round_box(vec2<f32>(px, py) - f_center, f_half, 3.0 * s);
    if (d_fas >= 1.0) {
        return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(0.98)), 1.0);
    }

    let fp_mask = 1.0 - smoothstep(-0.5, 0.5, d_fas);
    var pcol = shade_brushed_aluminum(px, py, u_fp.fascia_rect, al_tex, al_grad);

    // Physical-pixel diamond-chamfered top specular catchlight & dark recessed perimeter bevel
    let top_dist = py - ry;
    let bot_dist = (ry + rh) - py;
    let left_dist = px - rx;
    let right_dist = (rx + rw) - px;
    let top_cham = exp(-pow(top_dist / 1.0, 2.0));
    let bot_edge = exp(-pow(bot_dist / 1.35, 2.0));
    let side_cham = exp(-pow(min(left_dist, right_dist) / 0.9, 2.0));
    pcol += vec3<f32>(0.32, 0.35, 0.42) * top_cham * 0.65;
    pcol += vec3<f32>(0.10, 0.11, 0.13) * side_cham * 0.42;
    pcol *= (1.0 - 0.55 * bot_edge);
    let wear_bot = exp(-pow((bot_dist - 2.0) / 0.8, 2.0)) * (0.28 + 0.30 * exp(-pow((min(left_dist, right_dist) - 8.0) / 18.0, 2.0)));
    pcol = min(pcol + vec3<f32>(0.14, 0.15, 0.17) * wear_bot, vec3<f32>(0.98));

    // Laser-etched bronze-gold header divider hairline (snapped to pixel center, 1.0 px AA)
    let d_hrule = abs(py - header_rule_y);
    if (d_hrule < 1.0 && px >= u_fp.vfd_rect.x && px <= rx + rw - 0.025 * rw) {
        let rm = 1.0 - smoothstep(0.0, 0.85, d_hrule);
        pcol = mix(pcol, min(srgb_to_aces_hdr(vec3<f32>(0.48, 0.38, 0.21)), vec3<f32>(0.98)), rm * 0.52);
    }

    // 5. Purpose-Generated 2K Nano-Banana Metallic Brand Decals (Lanczos-3 + unsharp mip chain,
    //    16x anisotropy, bias -0.45, snapped integer rects, <= 0.98 linear HDR cap = 0.0 bloom).
    pcol = blend_decal_sampled(pcol, px, py, srect_sony, smp_sony, smp_sony_sh, true);
    pcol = blend_decal_sampled(pcol, px, py, srect_es, smp_es, smp_es_sh, true);
    pcol = blend_decal_sampled(pcol, px, py, srect_ser, smp_ser, 0.0, false);
    pcol = blend_decal_sampled(pcol, px, py, srect_mod, smp_mod, 0.0, false);

    // 8. Deep Recessed Smoked-Amber Dual-Zone VFD Window + 45-deg Chamfered Bezel & Live 4-Zone Cavity Radiosity
    let vr = u_fp.vfd_rect;
    let vr_c = vec2<f32>(vr.x + vr.z * 0.5, vr.y + vr.w * 0.5);
    let vr_h = vec2<f32>(vr.z * 0.5, vr.w * 0.5);
    let bev = 6.0 * s;
    let d_vfd = sd_round_box(vec2<f32>(px, py) - vr_c, vr_h, 2.0 * s);
    let u_disp = clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0);
    let cav_rad = sample_cavity_radiance(u_disp);

    // Subtle grazing anisotropic cavity bounce on brushed metal within 28*s px outside cutout rim (<= 0.035).
    if (d_vfd > 0.0 && d_vfd < 28.0 * s) {
        let aniso = 0.75 + 0.50 * al_tex.a;
        let graze = exp(-d_vfd / max(10.5 * s, 1.0)) * smoothstep(28.0 * s, 0.0, d_vfd) * aniso;
        pcol = min(pcol + min(cav_rad * (0.032 * graze), vec3<f32>(0.035)), vec3<f32>(0.96));
    }

    if (d_vfd < bev + 4.0 * s) {
        if (d_vfd > -0.6) {
            let in_bev = smoothstep(-0.5, 0.5, d_vfd) * (1.0 - smoothstep(-0.5, 0.5, d_vfd - bev));
            let rel = vec2<f32>(px - vr_c.x, py - vr_c.y);
            let dx_edge = abs(rel.x) - vr_h.x;
            let dy_edge = abs(rel.y) - vr_h.y;
            let is_top = dy_edge >= dx_edge && rel.y < 0.0;
            let is_bot = dy_edge >= dx_edge && rel.y > 0.0;
            let is_left = dx_edge > dy_edge && rel.x < 0.0;
            let t_wall = 1.0 - clamp(d_vfd / max(bev, 1.0), 0.0, 1.0);
            var bev_c = srgb_to_aces_hdr(vec3<f32>(0.024, 0.028, 0.036));
            if (is_bot) {
                let base_catch = srgb_to_aces_hdr(vec3<f32>(0.21, 0.23, 0.28));
                let bounce = min(cav_rad * (0.16 * (0.45 + 0.55 * t_wall)), vec3<f32>(0.16));
                bev_c = base_catch + bounce;
            } else if (is_left) {
                bev_c = srgb_to_aces_hdr(vec3<f32>(0.055, 0.062, 0.078))
                    + min(cav_rad * (0.11 * (0.40 + 0.60 * t_wall)), vec3<f32>(0.16));
            } else if (!is_top) {
                bev_c = srgb_to_aces_hdr(vec3<f32>(0.085, 0.096, 0.118))
                    + min(cav_rad * (0.11 * (0.40 + 0.60 * t_wall)), vec3<f32>(0.16));
            } else {
                bev_c += min(cav_rad * (0.065 * (0.35 + 0.65 * t_wall)), vec3<f32>(0.12));
            }
            bev_c = min(bev_c, vec3<f32>(0.96));
            let out_ao = smoothstep(bev, bev + 3.5 * s, d_vfd);
            pcol = mix(pcol, bev_c, in_bev);
            pcol *= mix(0.84, 1.0, select(1.0, out_ao, d_vfd >= bev));
        }

        if (d_vfd < 0.7) {
            let vfd_mask = 1.0 - smoothstep(-0.5, 0.5, d_vfd);
            // Active self-emissive VFD pixels stay unclamped (1.35..2.6 HDR triggers selective bloom!).
            var disp_c = sample_display_crisp(px, py, vr) * dimmer_gain;

            let from_top = py - vr.y;
            let from_side = min(px - vr.x, (vr.x + vr.z) - px);
            let top_sh = 1.0 - 0.74 * exp(-max(from_top, 0.0) / max(7.2 * s, 1.0)) * smoothstep(20.0 * s, 0.0, from_top);
            let side_sh = 1.0 - 0.40 * exp(-max(from_side, 0.0) / max(3.8 * s, 1.0)) * smoothstep(9.0 * s, 0.0, from_side);
            disp_c *= top_sh * side_sh;

            let gu = (px - vr.x) / max(vr.z, 1.0);
            let gv = (py - vr.y) / max(vr.w, 1.0);
            let diag = (gu * 0.72 + gv * 0.58) - 0.42;
            let streak_wide = exp(-diag * diag * 10.5) * 0.025 * (1.0 - gv * 0.52);
            let streak_thin = exp(-pow(diag + 0.16, 2.0) * 62.0) * 0.017 * (1.0 - gv * 0.42);
            disp_c += vec3<f32>(0.95, 0.92, 0.88) * (streak_wide + streak_thin);

            let seal = exp(-pow((d_vfd + 0.9) / 0.7, 2.0));
            disp_c += min(cav_rad * (0.14 * seal), vec3<f32>(0.16));

            pcol = mix(pcol, disp_c, vfd_mask);
        }
    }

    // 9. Recessed Lower Flip-Down Control Bay (#080a0e machined pocket)
    let bay = u_fp.bay_rect;
    let bay_c = vec2<f32>(bay.x + bay.z * 0.5, bay.y + bay.w * 0.5);
    let d_bay = sd_round_box(vec2<f32>(px, py) - bay_c, vec2<f32>(bay.z * 0.5, bay.w * 0.5), 3.0 * s);
    if (d_bay < 2.2) {
        if (d_bay > -0.6) {
            let b_bot = smoothstep(bay.y + bay.w - 2.0, bay.y + bay.w + 1.0, py);
            let b_top = smoothstep(bay.y + 1.5, bay.y - 1.5, py);
            pcol = min(pcol + vec3<f32>(0.22, 0.24, 0.29) * b_bot * exp(-pow(d_bay / 0.95, 2.0)) * 0.85, vec3<f32>(0.98));
            pcol *= (1.0 - 0.52 * b_top * exp(-pow(d_bay / 1.05, 2.0)));
        }
        if (d_bay < 0.7) {
            let bm = 1.0 - smoothstep(-0.5, 0.5, d_bay);
            let bv = clamp((py - bay.y) / max(bay.w, 1.0), 0.0, 1.0);
            var bay_c_col = srgb_to_aces_hdr(vec3<f32>(0.0314, 0.0392, 0.0549));
            let in_top_sh = 1.0 - 0.68 * exp(-max(py - bay.y, 0.0) / max(5.5 * s, 1.0));
            let in_left_sh = 1.0 - 0.42 * exp(-max(px - bay.x, 0.0) / max(4.5 * s, 1.0));
            bay_c_col *= in_top_sh * in_left_sh * (0.94 + 0.14 * bv);
            pcol = mix(pcol, min(bay_c_col, vec3<f32>(0.98)), bm);
        }
    }

    // 10. Machined 24k Gold PHONES 1/4-inch Stereo Jack
    let pj = u_fp.phones_jack;
    let dpj = length(vec2<f32>(px - pj.x, py - pj.y));
    let jr = pj.z;
    if (jr > 2.0 && dpj < jr + 3.5 * s) {
        let p_j = vec2<f32>(px - pj.x, py - pj.y);
        let jv = clamp(0.5 + (p_j.y + p_j.x * 0.35) / max(jr * 2.0, 1.0), 0.0, 1.0);
        let collar_m = 1.0 - smoothstep(-0.5, 0.5, dpj - (jr + 1.8 * s));
        pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.014, 0.014, 0.018)), collar_m);
        let ring_m = 1.0 - smoothstep(-0.5, 0.5, dpj - jr);
        let g_hi = srgb_to_aces_hdr(vec3<f32>(0.965, 0.886, 0.612));
        let g_mid = srgb_to_aces_hdr(vec3<f32>(0.800, 0.620, 0.290));
        let g_lo = srgb_to_aces_hdr(vec3<f32>(0.549, 0.392, 0.118));
        var gold_c = mix(g_hi, g_mid, smoothstep(0.0, 0.52, jv));
        gold_c = mix(gold_c, g_lo, smoothstep(0.58, 1.0, jv));
        let step_g = exp(-pow((dpj - jr * 0.72) / 0.75, 2.0));
        gold_c *= (1.0 - 0.38 * step_g);
        gold_c += vec3<f32>(0.40, 0.34, 0.18) * exp(-pow((dpj - jr * 0.58) / 0.75, 2.0)) * (1.0 - jv);
        pcol = mix(pcol, min(gold_c, vec3<f32>(0.98)), ring_m);
        let bore_r = jr * 0.52;
        let bore_m = 1.0 - smoothstep(-0.5, 0.5, dpj - bore_r);
        pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.005, 0.005, 0.008)), bore_m);
    }

    // 11. 18 Sculpted 2.5D Concave Tactile Pushbuttons + Inset Translucent Acrylic LED Slits
    let deck_silk_cov = sample_deck_silk(px, py, deck);
    var btn_cap_mask = 0.0;
    for (var bi = 0; bi < 18; bi = bi + 1) {
        let b = u_fp.buttons[bi];
        if (b.z <= b.x) { continue; }
        let b_cx = (b.x + b.z) * 0.5;
        let b_cy = (b.y + b.w) * 0.5;
        let b_hw = (b.z - b.x) * 0.5;
        let b_hh = (b.w - b.y) * 0.5;
        let led_st = u_fp.btn_states[bi];
        let has_led = led_st.x >= -0.5;
        let is_lit = led_st.x > 0.5;
        let led_col = led_st.yzw;
        let is_hov = bi == hover_btn;

        if (px < b.x - 4.0 * s || px > b.z + 4.0 * s || py < b.y - 11.0 * s || py > b.w + 4.0 * s) {
            continue;
        }

        // Translucent acrylic LED lens bar recessed directly above button
        if (has_led) {
            let lw = min(13.0 * s, max(6.0 * s, (b.z - b.x) * 0.28));
            let lh = 2.8 * s;
            let lx = b_cx;
            let ly = b.y - 5.2 * s;
            let d_lens = sd_round_box(vec2<f32>(px - lx, py - ly), vec2<f32>(lw * 0.5, lh * 0.5), 0.7 * s);
            if (is_lit) {
                let dx_l = (px - lx) / max(lw * 0.9, 1.0);
                let dy_l = (py - ly) / max(lh * 2.8, 1.0);
                pcol = min(pcol + led_col * exp(-(dx_l * dx_l * 1.1 + dy_l * dy_l * 0.9)) * 0.30, vec3<f32>(0.98));
            }
            if (d_lens < 1.4 * s) {
                let housing_m = 1.0 - smoothstep(-0.5, 0.5, d_lens - 0.8 * s);
                pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.012, 0.014, 0.018)), housing_m);
                let lens_m = 1.0 - smoothstep(-0.5, 0.5, d_lens);
                if (is_lit) {
                    // Emissive tally LED core stays HDR 1.65..2.4
                    let core = exp(-pow((py - ly) / max(lh * 0.32, 0.4), 2.0));
                    let c_on = mix(led_col * 1.65, vec3<f32>(2.4, 2.35, 2.25), core * 0.52);
                    pcol = mix(pcol, c_on, lens_m);
                } else {
                    let c_off = srgb_to_aces_hdr(max(led_col * 0.16, vec3<f32>(0.04, 0.02, 0.02)));
                    pcol = mix(pcol, c_off, lens_m);
                }
            }
        }

        // Recessed gap channel + concave tactile cap (1.0 px AA edges + physical chamfer)
        let d_btn = sd_round_box(vec2<f32>(px - b_cx, py - b_cy), vec2<f32>(b_hw, b_hh), 1.8 * s);
        if (d_btn < 2.2 * s) {
            if (d_btn > -0.5) {
                let well_m = 1.0 - smoothstep(-0.5, 0.5, d_btn - 1.0 * s);
                pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.010, 0.011, 0.015)), well_m * 0.92);
            }
            if (d_btn < 0.6) {
                let bm = 1.0 - smoothstep(-0.5, 0.5, d_btn);
                let bu = clamp((px - b.x) / max(b.z - b.x, 1.0), 0.0, 1.0);
                let bv = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);

                let dish_nx = (bu - 0.5) * 0.22;
                let dish_ny = (bv - 0.5) * -0.45 + 0.08 * sin((bv - 0.5) * PI);
                let n_btn = normalize(vec3<f32>(dish_nx, dish_ny, 1.0));
                let l_btn = normalize(vec3<f32>(-0.20, -0.58, 0.79));
                let ndl_b = 0.72 + 0.36 * max(dot(n_btn, l_btn), 0.0);

                let cap_base = select(
                    srgb_to_aces_hdr(vec3<f32>(0.115, 0.128, 0.156)),
                    srgb_to_aces_hdr(vec3<f32>(0.175, 0.194, 0.232)),
                    is_hov,
                );
                // Physical-pixel fine horizontal anodized cap texture
                let cap_grain = 1.0 + (hash21(vec2<f32>(floor(px * 0.03), floor(py))) - 0.5) * 0.04;
                let grad_v = mix(1.22, 0.74, bv);
                var bc = cap_base * grad_v * ndl_b * cap_grain;

                if (is_lit) {
                    bc += led_col * exp(-bv * 4.5) * 0.24 * exp(-pow((bu - 0.5) * 2.2, 2.0));
                }
                // Crisp physical-pixel top chamfer specular rim & bottom shadow lip
                bc += vec3<f32>(0.28, 0.31, 0.37) * exp(-pow((py - b.y) / 0.95, 2.0)) * 0.58;
                bc *= (1.0 - 0.42 * smoothstep(b.w - 2.0, b.w, py));
                if (is_hov) {
                    bc += vec3<f32>(0.24, 0.18, 0.08) * exp(-pow((d_btn + 0.6) / 0.75, 2.0));
                }
                bc = min(bc, vec3<f32>(0.98));

                // 1:1 live deck-space button silkscreen typography (strictly <= 0.98 HDR -> zero bloom)
                let ink = min(
                    select(
                        srgb_to_aces_hdr(vec3<f32>(0.76, 0.80, 0.86)),
                        srgb_to_aces_hdr(vec3<f32>(0.97, 0.98, 1.00)),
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

    // 12. 2.5D Rotary Knobs: Twin Sub-Knobs (SPACE MIX / ROOM SIZE) + Large MASTER ATTENUATOR
    let amber_led = vec3<f32>(1.00, 0.635, 0.220);
    let cyan_led = vec3<f32>(0.345, 0.949, 0.863);
    let red_led = vec3<f32>(1.00, 0.231, 0.157);
    pcol = shade_es_rotary_knob(pcol, px, py, u_fp.knobs[0], s, false, hover_knob == 0, amber_led);
    pcol = shade_es_rotary_knob(pcol, px, py, u_fp.knobs[1], s, false, hover_knob == 1, cyan_led);
    pcol = shade_es_rotary_knob(pcol, px, py, u_fp.knobs[2], s, true, hover_knob == 3, red_led);

    var knob_body_mask = 0.0;
    for (var ki = 0; ki < 3; ki = ki + 1) {
        let kn = u_fp.knobs[ki];
        if (kn.z >= 4.0) {
            let dk = length(vec2<f32>(px - kn.x, py - kn.y));
            knob_body_mask = max(knob_body_mask, 1.0 - smoothstep(-0.5, 0.5, dk - kn.z));
        }
    }

    // 13. 1:1 live deck-space panel/jack/knob silkscreen labels (`<= 0.98` HDR, zero bloom)
    let panel_silk = deck_silk_cov * (1.0 - btn_cap_mask) * (1.0 - knob_body_mask);
    let k_ink = min(srgb_to_aces_hdr(vec3<f32>(0.74, 0.78, 0.85)), vec3<f32>(0.98));
    pcol = mix(pcol, k_ink, panel_silk * 0.92);

    col = mix(col, pcol, fp_mask);
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
