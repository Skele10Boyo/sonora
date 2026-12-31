// Bespoke Photorealistic 2.5D Light-Transport Shader: Alpine CDA-9887 BioLite
// Single-DIN Brushed Gunmetal-Titanium Trim Collar (#22262E, <= 0.45 linear),
// Detachable Two-Tone Charcoal-Slate (#14171D) + Sculpted Brushed Satin-Silver Pod (#9AA2B0, <= 0.88 linear),
// 2 Integer-Snapped Lanczos-3 Nano-Banana Decals (alpine_five_stripe_metal.png & alpine_cda_9887_biolite_silk.png),
// Pop-Out Satin-Silver Rotary Encoder with Translucent Acrylic Collar Ring,
// Iconic 2x2 Translucent Frosted "Chicklet" Quad (<= 1.12 bezel + > 1.25 HDR inner jewel slit),
// Lower 1..6 Angled Metallic/Backlit Preset Keys, Right Control Strip, and 1:1 BioLite Polymer-OLED Lens.

struct AlpineCda9887Uniform {
    canvas_and_mode: vec4<f32>,    // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    deck_rect: vec4<f32>,          // [dx, dy, dw, dh]
    fascia_rect: vec4<f32>,        // [fx, fy, fw, fh]
    alpine_badge_rect: vec4<f32>,  // [x, y, w, h]
    disc_slot_rect: vec4<f32>,     // [x, y, w, h]
    model_silk_rect: vec4<f32>,    // [x, y, w, h]
    left_pod_rect: vec4<f32>,      // [x, y, w, h]
    chicklet_well_rect: vec4<f32>, // [x, y, w, h]
    biolite_bezel_rect: vec4<f32>, // [x, y, w, h]
    biolite_rect: vec4<f32>,       // [x, y, w, h]
    knob_vol: vec4<f32>,           // [cx, cy, r, vol_norm]
    optics: vec4<f32>,             // [unit_s, halo_gain, biolite_gain, audio_energy]
    interact: vec4<f32>,           // [hover_btn, hover_knob, preset_idx, illum_idx]
    illum_primary: vec4<f32>,      // 2x2 chicklet quad & rotary collar linear RGB
    illum_secondary: vec4<f32>,    // 1..6 preset keys & right vertical strip linear RGB
    biolite_accent: vec4<f32>,     // BioLite OLED bezel bounce accent linear RGB
    buttons: array<vec4<f32>, 14>,
    btn_states: array<vec4<f32>, 14>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: AlpineCda9887Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_alpine: texture_2d<f32>;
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
const GUNMETAL_CAP: f32 = 0.45;
const SLATE_CAP: f32 = 0.24;
const SILVER_CAP: f32 = 0.88;

fn sq(x: f32) -> f32 {
    return x * x;
}

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32, cap: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.86);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    let disc = max(b * b - 4.0 * a * c, 0.0);
    return clamp((-b + sqrt(disc)) / max(2.0 * a, 1.0e-5), 0.0, cap);
}

fn srgb_to_hdr_cap(c_srgb: vec3<f32>, cap: f32) -> vec3<f32> {
    let lin = vec3<f32>(
        srgb_ch_to_lin(c_srgb.r),
        srgb_ch_to_lin(c_srgb.g),
        srgb_ch_to_lin(c_srgb.b),
    );
    return min(
        vec3<f32>(aces_inv_ch(lin.r, cap), aces_inv_ch(lin.g, cap), aces_inv_ch(lin.b, cap)),
        vec3<f32>(cap),
    );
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

fn load_display_crisp(px: f32, py: f32, rect: vec4<f32>) -> vec3<f32> {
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

fn load_deck_silk(px: f32, py: f32, deck: vec4<f32>) -> f32 {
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
) -> vec3<f32> {
    if (srect.z <= 1.0 || srect.w <= 1.0) {
        return base_col;
    }
    var col = base_col;
    // Grounding 1.5 px downward AO contact shadow beneath raised metal badge / silkscreen
    let sh_u = (px - srect.x) / srect.z;
    let sh_v = (py - 1.5 - srect.y) / srect.w;
    if (sh_u >= 0.0 && sh_u <= 1.0 && sh_v >= 0.0 && sh_v <= 1.0) {
        col *= (1.0 - clamp(sh_a * 0.52, 0.0, 0.65));
    }
    let u = (px - srect.x) / srect.z;
    let v = (py - srect.y) / srect.w;
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.82));
        let hdr_rgb = clamp(
            vec3<f32>(
                aces_inv_ch(lin_rgb.r, SILVER_CAP),
                aces_inv_ch(lin_rgb.g, SILVER_CAP),
                aces_inv_ch(lin_rgb.b, SILVER_CAP),
            ),
            vec3<f32>(0.0),
            vec3<f32>(SILVER_CAP),
        );
        col = col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return min(col, vec3<f32>(SILVER_CAP));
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

// Brushed dark gunmetal-titanium DIN trim collar (#22262E, clamped <= 0.45 linear RGB).
fn shade_gunmetal_collar(
    px: f32,
    py: f32,
    deck: vec4<f32>,
    fascia: vec4<f32>,
    s: f32,
    al_tex: vec4<f32>,
    al_grad: vec2<f32>,
) -> vec3<f32> {
    let u = clamp((px - deck.x) / max(deck.z, 1.0), 0.0, 1.0);
    let v = clamp((py - deck.y) / max(deck.w, 1.0), 0.0, 1.0);
    let c_dark = srgb_to_hdr_cap(vec3<f32>(0.095, 0.106, 0.128), GUNMETAL_CAP);
    let c_mid = srgb_to_hdr_cap(vec3<f32>(0.133, 0.149, 0.180), GUNMETAL_CAP); // #22262E
    let c_hi = srgb_to_hdr_cap(vec3<f32>(0.295, 0.325, 0.382), GUNMETAL_CAP);

    let in_side = py > fascia.y + 2.0 && py < fascia.y + fascia.w - 2.0
        && (px < fascia.x || px > fascia.x + fascia.z);
    let gp = select(
        vec2<f32>(px * 0.005, py * 0.96),
        vec2<f32>(py * 0.006, px * 0.96),
        in_side,
    );
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let al_ratio = clamp(al_lum / 0.0162, 0.66, 1.40);
    let r2 = value_noise(vec2<f32>(gp.x * 0.45 + 5.1, gp.y * 0.72));
    let grain = (al_ratio - 1.0) * 0.42 + (al_tex.a - 0.5) * 0.16 + (r2 - 0.5) * 0.04;

    let sheen = 0.68
        + 0.34 * exp(-sq((v - 0.14) * 2.4))
        + 0.22 * exp(-sq((u - 0.26) * 2.5))
        + 0.16 * exp(-sq((u - 0.76) * 2.8))
        - 0.22 * pow(v, 1.6);

    var base = mix(c_dark, c_mid, clamp(sheen, 0.0, 1.0));
    base = mix(base, c_hi, clamp((sheen - 0.72) * 1.8, 0.0, 1.0));
    var col = base * (1.0 + grain);
    let n_al = normalize(vec3<f32>(-al_grad.x * 0.35, -al_grad.y * 2.25, 1.0));
    col += vec3<f32>(0.024, 0.027, 0.033) * pow(max(dot(n_al, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0), 22.0);

    let top_d = py - deck.y;
    let bot_d = (deck.y + deck.w) - py;
    let left_d = px - deck.x;
    let right_d = (deck.x + deck.z) - px;
    let top_hi = exp(-sq((top_d - 1.1) / max(0.85 * s * 0.55, 0.75)));
    let left_hi = exp(-sq((left_d - 1.1) / max(0.85 * s * 0.55, 0.75)));
    let bot_ao = smoothstep(3.5 * s, 0.0, bot_d);
    let right_ao = smoothstep(3.5 * s, 0.0, right_d);
    col += c_hi * (top_hi * 0.36 + left_hi * 0.20);
    col *= (1.0 - 0.38 * max(bot_ao, right_ao));

    let f_pad = abs(sd_round_box(
        vec2<f32>(px, py) - (fascia.xy + fascia.zw * 0.5),
        fascia.zw * 0.5,
        4.0 * s,
    ));
    let seam_ao = smoothstep(2.4 * s, 0.0, f_pad);
    col *= (1.0 - 0.62 * seam_ao);
    return clamp(col, vec3<f32>(0.0), vec3<f32>(GUNMETAL_CAP));
}

// Charcoal-slate inner detachable fascia (#14171D, clamped <= 0.24 linear RGB).
fn shade_charcoal_fascia(
    px: f32,
    py: f32,
    rect: vec4<f32>,
    s: f32,
    al_tex: vec4<f32>,
    al_grad: vec2<f32>,
) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_hdr_cap(vec3<f32>(0.078, 0.090, 0.114), SLATE_CAP); // #14171D
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let al_ratio = clamp(al_lum / 0.0162, 0.68, 1.36);
    let r2 = value_noise(vec2<f32>(px * 0.03 + 2.7, py * 0.12));
    let grain = (al_ratio - 1.0) * 0.36 + (al_tex.a - 0.5) * 0.12 + (r2 - 0.5) * 0.025;
    let diag = (u * 0.65 + v * 0.45) - 0.40;
    let sheen = 0.016 * exp(-sq(diag * 3.0)) + 0.012 * exp(-sq((v - 0.10) * 4.2));
    var col = base * (1.0 + grain) + vec3<f32>(0.68, 0.78, 0.92) * sheen;
    let n_al = normalize(vec3<f32>(-al_grad.x * 0.32, -al_grad.y * 2.1, 1.0));
    col += vec3<f32>(0.015, 0.017, 0.022) * pow(max(dot(n_al, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0), 24.0);
    col *= (1.0 - 0.26 * smoothstep(4.5 * s, 0.0, (rect.y + rect.w) - py));
    return clamp(col, vec3<f32>(0.0), vec3<f32>(SLATE_CAP));
}

// Sculpted brushed satin-silver left driver control pod (#9AA2B0, strictly clamped <= 0.88 linear RGB).
fn shade_satin_silver_pod(
    px: f32,
    py: f32,
    rect: vec4<f32>,
    s: f32,
    sil_tex: vec4<f32>,
    sil_grad: vec2<f32>,
) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let c_lo = srgb_to_hdr_cap(vec3<f32>(0.455, 0.482, 0.530), SILVER_CAP);
    let c_mid = srgb_to_hdr_cap(vec3<f32>(0.604, 0.635, 0.690), SILVER_CAP); // #9AA2B0
    let c_hi = srgb_to_hdr_cap(vec3<f32>(0.735, 0.768, 0.820), SILVER_CAP);

    // Seamless periodic brushed-silver optical tile normalized around measured linear mean (0.4958).
    let sil_lum = dot(sil_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let sil_ratio = clamp(sil_lum / 0.4958, 0.78, 1.22);
    let r3 = value_noise(vec2<f32>(px * 0.004 + 2.3, py * 0.006 + 1.1));
    let grain = (sil_ratio - 1.0) * 0.54 + (sil_tex.a - 0.5) * 0.14 + (r3 - 0.5) * 0.022;

    // Gentle driver-oriented cylindrical crown shading across the sculpted pod
    let crown = 0.64
        + 0.28 * exp(-sq((v - 0.22) * 2.1))
        + 0.18 * exp(-sq((u - 0.42) * 1.8))
        - 0.20 * pow(v, 1.45);
    var col = mix(c_lo, c_mid, clamp(crown, 0.0, 1.0));
    col = mix(col, c_hi, clamp((crown - 0.74) * 2.0, 0.0, 1.0));
    col *= (1.0 + grain);
    let n_sil = normalize(vec3<f32>(-sil_grad.x * 0.30, -sil_grad.y * 2.1, 1.0));
    col += vec3<f32>(0.026, 0.028, 0.032) * pow(max(dot(n_sil, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0), 22.0);

    // 45-degree perimeter chamfer catchlight + lower/right drop shadow
    let top_hi = exp(-sq((py - rect.y - 1.4 * s) / max(1.0 * s * 0.6, 0.8)));
    let left_hi = exp(-sq((px - rect.x - 1.4 * s) / max(1.0 * s * 0.6, 0.8)));
    let bot_ao = smoothstep(5.5 * s, 0.0, (rect.y + rect.w) - py);
    let right_ao = smoothstep(6.0 * s, 0.0, (rect.x + rect.z) - px);
    col += c_hi * (top_hi * 0.22 + left_hi * 0.14);
    col *= (1.0 - 0.28 * max(bot_ao, right_ao));
    return clamp(col, vec3<f32>(0.0), vec3<f32>(SILVER_CAP));
}

// Pop-out machined satin-silver rotary volume encoder with dark elastomer grip & translucent illuminated collar ring.
fn shade_cda9887_rotary(
    base_col: vec3<f32>,
    px: f32,
    py: f32,
    k: vec4<f32>,
    s: f32,
    collar_rgb: vec3<f32>,
    halo_gain: f32,
    is_hov: bool,
) -> vec3<f32> {
    var col = base_col;
    let kc = k.xy;
    let r = k.z;
    if (r < 4.0) { return col; }
    let kv = clamp(k.w, 0.0, 1.0);
    let p = vec2<f32>(px - kc.x, py - kc.y);
    let d = length(p);
    let reach = r + 16.0 * s;
    if (d > reach) { return col; }

    // 1. Deep machined cylindrical pocket in the satin-silver pod
    let well_r = r + 9.2 * s;
    if (d < well_r + 3.0 * s) {
        let bevel_m = smoothstep(well_r + 2.8 * s, well_r - 0.6 * s, d);
        let rim_hi = exp(-sq((d - (well_r + 1.1 * s)) / max(0.95 * s * 0.6, 0.75)))
            * clamp(0.45 + 0.55 * (p.y / max(well_r, 1.0)), 0.15, 1.0);
        col = mix(col, vec3<f32>(0.008, 0.010, 0.014), bevel_m * 0.92);
        col += vec3<f32>(0.42, 0.45, 0.52) * rim_hi * 0.42;
    }

    // 2. Translucent acrylic collar ring glowing in active ILLUM color
    let halo_in = r + 1.8 * s;
    let halo_out = r + 6.8 * s;
    let halo_mid = 0.5 * (halo_in + halo_out);
    let halo_hw = 0.5 * (halo_out - halo_in);
    let halo_dist = abs(d - halo_mid);
    let halo_core = 1.0 - smoothstep(halo_hw - 0.9 * s, halo_hw + 0.8 * s, halo_dist);
    let halo_spill = exp(-max(halo_dist - halo_hw, 0.0) / max(4.2 * s, 1.6)) * 0.24;
    let h_boost = select(1.0, 1.14, is_hov);
    col += collar_rgb * (halo_core * 1.28 + halo_spill) * halo_gain * h_boost;

    // 3. Tight directional AO shadow beneath pop-out encoder drum
    let sh_d = length(p - vec2<f32>(2.4 * s, 4.4 * s)) - r;
    if (d > r - 0.5) {
        let ao = exp(-max(sh_d, 0.0) / max(4.5 * s, 1.5)) * smoothstep(7.5 * s, 0.0, sh_d);
        col *= (1.0 - 0.74 * clamp(ao, 0.0, 1.0));
    }

    // 4. Elastomer knurled grip skirt + satin-silver machined cap with push-detent center bevel
    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let grip_w = 7.2 * s;
        let bevel_w = 2.8 * s;
        let face_r = max(r - grip_w - bevel_w, 2.0);
        let l_key = normalize(vec3<f32>(-0.36, -0.58, 0.73));
        let l_fill = normalize(vec3<f32>(0.50, 0.26, 0.82));
        let v_dir = vec3<f32>(0.0, 0.0, 1.0);
        let ang = atan2(p.y, p.x);

        let silver_mid = srgb_to_hdr_cap(vec3<f32>(0.62, 0.65, 0.71), SILVER_CAP);
        let silver_lo = srgb_to_hdr_cap(vec3<f32>(0.34, 0.37, 0.42), SILVER_CAP);
        let rubber_lo = srgb_to_hdr_cap(vec3<f32>(0.065, 0.072, 0.088), 0.16);
        let rubber_hi = srgb_to_hdr_cap(vec3<f32>(0.165, 0.180, 0.205), 0.26);
        var kc_rgb = rubber_lo;

        if (d >= r - grip_w) {
            // Dark tactile elastomer grip ring with 72 axial ribs
            let teeth = 72.0;
            let rib = 0.5 + 0.5 * cos(ang * teeth);
            let rad_d = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let tang_d = vec2<f32>(-rad_d.y, rad_d.x);
            let n = normalize(vec3<f32>(rad_d * 0.82 + tang_d * (sin(ang * teeth) * 0.32), 0.46));
            let diff = 0.28 + 0.72 * max(dot(n, l_key), 0.0) + 0.18 * max(dot(n, l_fill), 0.0);
            let spec = ggx_spec(n, v_dir, l_key, 0.44) * 0.22;
            kc_rgb = mix(rubber_lo, rubber_hi, rib * 0.85) * diff + vec3<f32>(spec * 0.55);
            // Very subtle rim bounce from illuminated collar ring onto outer elastomer skirt
            let rim_b = smoothstep(r - 3.0 * s, r, d) * 0.22;
            kc_rgb += collar_rgb * rim_b * halo_gain;
        } else if (d >= face_r) {
            // Chamfered satin-silver shoulder bevel
            let bt = (d - face_r) / max(bevel_w, 1.0);
            let rad_d = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let n = normalize(vec3<f32>(rad_d * 0.64, 0.76));
            let diff = 0.36 + 0.68 * max(dot(n, l_key), 0.0) + 0.22 * max(dot(n, l_fill), 0.0);
            let spec = ggx_spec(n, v_dir, l_key, 0.16) * 0.52;
            kc_rgb = mix(silver_lo, silver_mid, 0.72 + 0.22 * sin(bt * PI)) * diff + vec3<f32>(spec * 0.48);
        } else {
            // Machined satin-silver cylindrical cap with lathe micro-grooves + center push-detent bevel
            let rn = d / max(face_r, 1.0);
            let ind_ang = (-1.25 + kv * 1.50) * PI;
            let rot_ang = ang - ind_ang;
            let groove = 0.5 + 0.5 * sin(d * 2.85);
            let micro_lathe = (groove - 0.5) * 0.075 + (hash21(vec2<f32>(floor(d * 1.4), 7.0)) - 0.5) * 0.03;
            let conic = 0.70 + 0.26 * cos(rot_ang * 2.0 + 0.65) + 0.14 * cos(rot_ang * 4.0 - 0.45);
            let cap_tone = mix(silver_lo, silver_mid, clamp(conic * 0.90, 0.0, 1.0));
            kc_rgb = cap_tone * (0.95 + 0.06 * rn + micro_lathe);

            // Inner push-detent circular dish bevel at 0.44 * face_r
            let detent_r = face_r * 0.44;
            let d_ring = abs(d - detent_r);
            if (d_ring < 2.4 * s) {
                let ring_ao = exp(-sq(d_ring / max(0.8 * s, 0.65)));
                let ring_hi = exp(-sq((d - (detent_r + 1.0 * s)) / max(0.8 * s, 0.65))) * 0.18;
                kc_rgb = kc_rgb * (1.0 - 0.34 * ring_ao) + vec3<f32>(ring_hi);
            }
            if (d < detent_r) {
                kc_rgb *= mix(0.88, 0.96, d / max(detent_r, 1.0));
            }

            // Positional illuminated indicator pip near outer rim tracking VOL 00..35
            let ind_dir = vec2<f32>(sin(ind_ang), -cos(ind_ang));
            let ind_pos = ind_dir * (face_r * 0.74);
            let ind_d = length(p - ind_pos);
            let ind_r = 2.2 * s;
            if (ind_d < ind_r + 1.2) {
                let im = 1.0 - smoothstep(-0.5, 0.5, ind_d - ind_r);
                let pip_col = mix(
                    vec3<f32>(0.05, 0.06, 0.08),
                    collar_rgb * 1.32 * halo_gain,
                    smoothstep(0.75, 0.12, ind_d / max(ind_r, 1.0)),
                );
                kc_rgb = mix(kc_rgb, pip_col, im * 0.94);
            }
        }

        // Strict <= 0.88 linear RGB cap on satin-silver encoder metal
        kc_rgb = min(kc_rgb, vec3<f32>(SILVER_CAP));
        col = mix(col, kc_rgb, body_m);
    }
    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = u_fp.canvas_and_mode.x;
    let vp_h = u_fp.canvas_and_mode.y;
    let px = in.uv.x * vp_w;
    let py = in.uv.y * vp_h;

    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let deck = u_fp.deck_rect;
    let fascia = u_fp.fascia_rect;
    let pod = u_fp.left_pod_rect;
    let well = u_fp.chicklet_well_rect;
    let bio_bez = u_fp.biolite_bezel_rect;
    let bio = u_fp.biolite_rect;
    let dslot = u_fp.disc_slot_rect;
    let s = max(u_fp.optics.x, 0.35);
    let halo_gain = clamp(u_fp.optics.y, 0.15, 1.25);
    let hov_btn = i32(round(u_fp.interact.x));
    let hov_knob = i32(round(u_fp.interact.y));
    let pal_pri = u_fp.illum_primary.rgb;
    let pal_sec = u_fp.illum_secondary.rgb;

    // Uniform control flow: sample optical material tiles, gradients, and both Nano-Banana decals first!
    let mat_scale = max(s, 0.75);
    let mat_uv = vec2<f32>(px, py) / (300.0 * mat_scale);
    let al_tex = textureSampleBias(t_mat_al_black, s_mat, mat_uv, -0.25);
    let al_grad = vec2<f32>(dpdx(al_tex.a), dpdy(al_tex.a));
    let sil_tex = textureSampleBias(t_mat_al_silver, s_mat, mat_uv, -0.25);
    let sil_grad = vec2<f32>(dpdx(sil_tex.a), dpdy(sil_tex.a));

    let srect_a = snap_decal_rect(u_fp.alpine_badge_rect, t_decal_alpine);
    let uv_a = decal_uv(px, py, srect_a);
    let uv_a_sh = decal_uv(px, py - 1.5, srect_a);
    let a_pm = textureSampleBias(t_decal_alpine, s_decal, uv_a, -0.45);
    let a_sh_a = textureSampleBias(t_decal_alpine, s_decal, uv_a_sh, -0.45).a;

    let srect_m = snap_decal_rect(u_fp.model_silk_rect, t_decal_model);
    let uv_m = decal_uv(px, py, srect_m);
    let uv_m_sh = decal_uv(px, py - 1.5, srect_m);
    let m_pm = textureSampleBias(t_decal_model, s_decal, uv_m, -0.45);
    let m_sh_a = textureSampleBias(t_decal_model, s_decal, uv_m_sh, -0.45).a;

    // BareSpectrum: edge-to-edge 1:1 native-pixel BioLite Polymer-OLED display
    if (!is_fp) {
        let disp = load_display_crisp(px, py, bio);
        return vec4<f32>(disp, 1.0);
    }

    // Studio backdrop framing the gunmetal-titanium Single-DIN chassis
    let bg_u = (in.uv.x - 0.5) * 1.9;
    let bg_v = (in.uv.y - 0.45) * 1.8;
    let vig = exp(-(bg_u * bg_u * 0.65 + bg_v * bg_v * 0.85));
    var col = mix(vec3<f32>(0.0018, 0.0022, 0.0032), vec3<f32>(0.0085, 0.0105, 0.0145), vig);

    let d_deck = sd_round_box(vec2<f32>(px, py) - (deck.xy + deck.zw * 0.5), deck.zw * 0.5, 5.0 * s);
    let drop_sh = exp(-max(d_deck - 10.0 * s, 0.0) / max(32.0 * s, 6.0)) * smoothstep(70.0 * s, -6.0 * s, d_deck);
    if (d_deck > 0.0) {
        col *= (1.0 - 0.68 * clamp(drop_sh, 0.0, 1.0));
        if (py > deck.y + deck.w) {
            let floor_t = exp(-((py - (deck.y + deck.w)) / max(26.0 * s, 6.0)));
            let x_span = smoothstep(deck.x - 40.0 * s, deck.x + 60.0 * s, px)
                * smoothstep(deck.x + deck.z + 40.0 * s, deck.x + deck.z - 60.0 * s, px);
            // Subtle cool titanium + active illumination ambient floor bounce
            col += mix(vec3<f32>(0.016, 0.020, 0.028), pal_pri * 0.04, 0.25) * floor_t * x_span;
        }
        return vec4<f32>(col, 1.0);
    }

    // 1. Outer Brushed Dark Gunmetal-Titanium DIN Trim Collar
    let deck_m = 1.0 - smoothstep(-0.5, 0.5, d_deck);
    var chassis = shade_gunmetal_collar(px, py, deck, fascia, s, al_tex, al_grad);

    // 2. Inner Detachable Charcoal-Slate Fascia (#14171D)
    let d_fascia = sd_round_box(vec2<f32>(px, py) - (fascia.xy + fascia.zw * 0.5), fascia.zw * 0.5, 3.8 * s);
    if (d_fascia < 0.75) {
        let fm = 1.0 - smoothstep(-0.5, 0.5, d_fascia);
        var fp_col = shade_charcoal_fascia(px, py, fascia, s, al_tex, al_grad);

        // Stealth upper felt-lined CD slot
        let d_slot = sd_round_box(vec2<f32>(px, py) - (dslot.xy + dslot.zw * 0.5), dslot.zw * 0.5, dslot.w * 0.45);
        if (d_slot < 2.2 * s) {
            let lip_ao = exp(-max(d_slot, 0.0) / max(1.1 * s, 0.7));
            fp_col *= (1.0 - 0.54 * lip_ao);
            if (d_slot < 0.6) {
                let sm = 1.0 - smoothstep(-0.5, 0.5, d_slot);
                let felt_v = abs((py - (dslot.y + dslot.w * 0.5)) / max(dslot.w * 0.5, 1.0));
                let micro_felt = (value_noise(vec2<f32>(px * 0.65, py * 0.85)) - 0.5) * 0.008;
                let cavity = mix(
                    vec3<f32>(0.0005, 0.0006, 0.0010),
                    srgb_to_hdr_cap(vec3<f32>(0.072, 0.080, 0.098), 0.14) + vec3<f32>(micro_felt),
                    smoothstep(0.32, 0.92, felt_v),
                );
                let bot_hi = exp(-sq((py - (dslot.y + dslot.w)) / max(0.8 * s * 0.55, 0.7))) * 0.16;
                fp_col = mix(fp_col, cavity + vec3<f32>(bot_hi * 0.48), sm);
            }
        }

        // 3. Two integer-snapped Nano-Banana decals with +1.5 px AO contact shadow
        fp_col = blend_decal_sampled(fp_col, px, py, srect_a, a_pm, a_sh_a);
        fp_col = blend_decal_sampled(fp_col, px, py, srect_m, m_pm, m_sh_a);

        // 4. Sculpted Brushed Satin-Silver Left Driver Control Pod (<= 0.88 linear RGB)
        let d_pod = sd_round_box(vec2<f32>(px, py) - (pod.xy + pod.zw * 0.5), pod.zw * 0.5, 8.0 * s);
        if (d_pod < 4.5 * s) {
            let pod_sh = exp(-max(d_pod, 0.0) / max(2.2 * s, 1.0));
            fp_col *= (1.0 - 0.52 * pod_sh);
            if (d_pod < 0.75) {
                let pm = 1.0 - smoothstep(-0.5, 0.5, d_pod);
                var pod_col = shade_satin_silver_pod(px, py, pod, s, sil_tex, sil_grad);

                // Dark laser-etched silkscreen labels on satin-silver pod
                let s_cov = load_deck_silk(px, py, deck);
                if (s_cov > 0.01) {
                    let etch = srgb_to_hdr_cap(vec3<f32>(0.10, 0.12, 0.15), 0.20);
                    pod_col = mix(pod_col, etch, s_cov * 0.86);
                }

                // Recessed dark gunmetal chicklet well framing the 2x2 translucent frosted quad
                let d_well = sd_round_box(vec2<f32>(px, py) - (well.xy + well.zw * 0.5), well.zw * 0.5, 6.0 * s);
                if (d_well < 2.2 * s) {
                    let rim_hi = exp(-sq(d_well / max(1.0 * s * 0.6, 0.8)));
                    pod_col += vec3<f32>(0.22, 0.24, 0.28) * rim_hi * 0.28;
                    if (d_well < 0.6) {
                        let wm = 1.0 - smoothstep(-0.5, 0.5, d_well);
                        let w_bg = srgb_to_hdr_cap(vec3<f32>(0.048, 0.056, 0.072), 0.12);
                        // Soft internal ambient glow bouncing inside the dark chicklet well
                        let w_glow = pal_pri * (0.045 * halo_gain);
                        pod_col = mix(pod_col, w_bg + w_glow, wm);
                    }
                }
                fp_col = mix(fp_col, pod_col, pm);
            }
        }

        // 5. Recessed Chamfered Smoked BioLite Display Lens + Live 4-Zone Cavity Radiosity
        let d_bez = sd_round_box(vec2<f32>(px, py) - (bio_bez.xy + bio_bez.zw * 0.5), bio_bez.zw * 0.5, 5.0 * s);
        let d_bio = sd_round_box(vec2<f32>(px, py) - (bio.xy + bio.zw * 0.5), bio.zw * 0.5, 1.5 * s);
        let u_disp = clamp((px - bio.x) / max(bio.z, 1.0), 0.0, 1.0);
        let cav_rad = sample_cavity_radiance(u_disp);

        if (d_bez > 0.0 && d_bez < 28.0 * s) {
            let aniso = 0.78 + 0.44 * al_tex.a;
            let graze = exp(-d_bez / max(10.5 * s, 1.0)) * smoothstep(28.0 * s, 0.0, d_bez) * aniso;
            fp_col = min(fp_col + min(cav_rad * (0.030 * graze), vec3<f32>(0.032)), vec3<f32>(SILVER_CAP));
        }
        if (d_bez < 2.8 * s) {
            let rim_hi = exp(-sq(d_bez / max(1.0 * s * 0.65, 0.8)));
            fp_col += vec3<f32>(0.24, 0.28, 0.34) * rim_hi * 0.36;
            if (d_bez < 0.6) {
                let bm = 1.0 - smoothstep(-0.5, 0.5, d_bez);
                let inner_frame = mix(
                    vec3<f32>(0.0018, 0.0024, 0.0038),
                    vec3<f32>(0.008, 0.011, 0.017),
                    clamp((bio_bez.y + bio_bez.w - py) / max(bio_bez.w, 1.0), 0.0, 1.0),
                );
                let t_wall = 1.0 - clamp(max(d_bio, 0.0) / max(bio_bez.w - bio.w, 6.0 * s), 0.0, 1.0);
                let spill = min(cav_rad * (0.16 * (0.42 + 0.58 * t_wall)), vec3<f32>(0.16));
                fp_col = mix(fp_col, min(inner_frame + spill, vec3<f32>(SILVER_CAP)), bm);
            }
        }

        let in_bio = px >= bio.x && px < bio.x + bio.z && py >= bio.y && py < bio.y + bio.w;
        if (in_bio) {
            var disp = load_display_crisp(px, py, bio);
            // Restrained AR smoked-glass specular sheen (preserves #020408 black level)
            let bu = (px - bio.x) / max(bio.z, 1.0);
            let bv = (py - bio.y) / max(bio.w, 1.0);
            let glass = 0.008 * exp(-sq((bu * 0.82 + bv * 0.42 - 0.32) * 3.8)) * smoothstep(0.60, 0.0, bv);
            disp += vec3<f32>(0.38, 0.68, 1.00) * glass;
            fp_col = disp;
        }

        // 6. Pop-Out Satin-Silver Rotary Volume Encoder + Illuminated Acrylic Collar Ring
        fp_col = shade_cda9887_rotary(fp_col, px, py, u_fp.knob_vol, s, pal_pri, halo_gain, hov_knob == 0);

        // 7. 2x2 Iconic Alpine Translucent Frosted "Chicklet" Quad (buttons 0..3)
        for (var qi = 0; qi < 4; qi = qi + 1) {
            let b = u_fp.buttons[qi];
            let bc = 0.5 * (b.xy + b.zw);
            let bh = 0.5 * (b.zw - b.xy);
            let is_hov = hov_btn == qi;
            let st_on = u_fp.btn_states[qi].x;
            let d_ch = sd_round_box(vec2<f32>(px, py) - bc, bh, 5.2 * s);
            if (d_ch < 2.2 * s) {
                // Soft outer polycarbonate bleed inside dark well
                let spill_o = exp(-max(d_ch, 0.0) / max(2.2 * s, 1.0)) * 0.24 * max(st_on, 0.35);
                fp_col += pal_pri * spill_o * halo_gain;

                if (d_ch < 0.75) {
                    let qm = 1.0 - smoothstep(-0.5, 0.5, d_ch);
                    // Outer frosted translucent polycarbonate bevel (strictly clamped <= 1.12 linear HDR!)
                    let bv = (py - b.y) / max(b.w - b.y, 1.0);
                    let froster = 0.78 + 0.22 * (1.0 - bv) + 0.06 * (value_noise(vec2<f32>(px * 0.35, py * 0.35)) - 0.5);
                    let bez_gain = mix(0.42, 0.96, max(st_on, select(0.0, 0.85, is_hov))) * halo_gain;
                    let bez_col = min(
                        mix(vec3<f32>(0.08, 0.10, 0.12), pal_pri, 0.86) * froster * bez_gain + pal_pri * (0.14 * bez_gain),
                        vec3<f32>(1.12),
                    );
                    var key_col = bez_col;

                    // Focused HDR inner jewel light-slit (> 1.25 linear HDR around smoked center island)
                    let inner_half = bh - vec2<f32>(4.6 * s, 4.6 * s);
                    let d_isl = sd_round_box(vec2<f32>(px, py) - bc, inner_half, 3.2 * s);
                    let slit = exp(-sq((d_isl - 0.6 * s) / max(1.05 * s, 0.8)));
                    let slit_gain = mix(0.65, 1.42, max(st_on, select(0.0, 0.9, is_hov))) * halo_gain;
                    key_col += pal_pri * slit * slit_gain;

                    // Smoked translucent dark island hosting crisp 1:1 backlit fontdue legend
                    if (d_isl < 0.75) {
                        let im = 1.0 - smoothstep(-0.5, 0.5, d_isl);
                        let isl_top = srgb_to_hdr_cap(vec3<f32>(0.055, 0.066, 0.080), 0.14);
                        let isl_bot = srgb_to_hdr_cap(vec3<f32>(0.025, 0.030, 0.038), 0.10);
                        var isl_col = mix(isl_top, isl_bot, bv) + pal_pri * (0.03 * st_on * halo_gain);
                        if (is_hov) {
                            isl_col += pal_pri * 0.08;
                        }
                        let s_cov = load_deck_silk(px, py, deck);
                        let leg_col = mix(vec3<f32>(0.90, 0.96, 1.00), pal_pri, 0.35)
                            * mix(1.08, 1.44, max(st_on, select(0.0, 0.75, is_hov)))
                            * halo_gain;
                        isl_col = mix(isl_col, leg_col, s_cov * 0.97);
                        key_col = mix(key_col, isl_col, im);
                    }
                    fp_col = mix(fp_col, key_col, qm);
                }
            }
        }

        // 8. Lower 1..6 Angled Metallic/Backlit Preset Keys (buttons 4..9, secondary palette)
        for (var pi = 4; pi < 10; pi = pi + 1) {
            let b = u_fp.buttons[pi];
            let bc = 0.5 * (b.xy + b.zw);
            let bh = 0.5 * (b.zw - b.xy);
            let is_hov = hov_btn == pi;
            let st_on = u_fp.btn_states[pi].x;
            let d_btn = sd_round_box(vec2<f32>(px, py) - bc, bh, 3.0 * s);
            if (d_btn < 1.8 * s) {
                let rim_m = 1.0 - smoothstep(-0.5, 0.5, d_btn);
                let rim_col = srgb_to_hdr_cap(
                    select(vec3<f32>(0.36, 0.40, 0.46), vec3<f32>(0.68, 0.73, 0.80), is_hov || st_on > 0.7),
                    0.75,
                );
                fp_col = mix(fp_col, rim_col, rim_m);

                let d_cap = sd_round_box(vec2<f32>(px, py) - bc, bh - vec2<f32>(1.2 * s), 2.2 * s);
                if (d_cap < 0.75) {
                    let cm = 1.0 - smoothstep(-0.5, 0.5, d_cap);
                    let bv = (py - b.y) / max(b.w - b.y, 1.0);
                    let r_g = (hash21(vec2<f32>(floor(px * 0.03), floor(py))) - 0.5) * 0.04;
                    var cap_col = mix(
                        srgb_to_hdr_cap(vec3<f32>(0.18, 0.20, 0.24), 0.34),
                        srgb_to_hdr_cap(vec3<f32>(0.075, 0.086, 0.106), 0.18),
                        bv,
                    ) * (1.0 + r_g);
                    if (is_hov) {
                        cap_col += pal_sec * 0.08;
                    }
                    // Top backlit jewel slit bar across angled preset chicklet key
                    let d_slit = sd_round_box(
                        vec2<f32>(px - bc.x, py - (b.y + 4.2 * s)),
                        vec2<f32>(bh.x - 7.0 * s, 1.2 * s),
                        0.6 * s,
                    );
                    if (d_slit < 1.2 * s) {
                        let sm = 1.0 - smoothstep(-0.4, 0.6, d_slit);
                        let sg = mix(0.46, 1.42, max(st_on, select(0.0, 0.75, is_hov))) * halo_gain;
                        cap_col = mix(cap_col, pal_sec * sg, sm);
                    }
                    let s_cov = load_deck_silk(px, py, deck);
                    let leg_tint = select(
                        vec3<f32>(0.86, 0.92, 0.98) * mix(1.00, 1.32, select(0.0, 0.8, is_hov)),
                        mix(vec3<f32>(0.88, 0.95, 1.00), pal_sec, 0.45) * 1.40,
                        st_on > 0.7,
                    );
                    cap_col = mix(cap_col, leg_tint * halo_gain, s_cov * 0.96);
                    fp_col = mix(fp_col, cap_col, cm);
                }
            }
        }

        // 9. Right Vertical Sculpted Control Strip (buttons 10..13: VIEW, MX, DIMMER, EJECT)
        for (var ri = 10; ri < 14; ri = ri + 1) {
            let b = u_fp.buttons[ri];
            let bc = 0.5 * (b.xy + b.zw);
            let bh = 0.5 * (b.zw - b.xy);
            let is_hov = hov_btn == ri;
            let st_on = u_fp.btn_states[ri].x;
            let d_btn = sd_round_box(vec2<f32>(px, py) - bc, bh, 3.2 * s);
            if (d_btn < 1.8 * s) {
                let rim_m = 1.0 - smoothstep(-0.5, 0.5, d_btn);
                let rim_col = srgb_to_hdr_cap(
                    select(vec3<f32>(0.34, 0.38, 0.44), vec3<f32>(0.68, 0.74, 0.82), is_hov),
                    0.78,
                );
                fp_col = mix(fp_col, rim_col, rim_m);

                let d_cap = sd_round_box(vec2<f32>(px, py) - bc, bh - vec2<f32>(1.25 * s), 2.2 * s);
                if (d_cap < 0.75) {
                    let cm = 1.0 - smoothstep(-0.5, 0.5, d_cap);
                    let bv = (py - b.y) / max(b.w - b.y, 1.0);
                    var cap_col = mix(
                        srgb_to_hdr_cap(vec3<f32>(0.135, 0.152, 0.184), 0.28),
                        srgb_to_hdr_cap(vec3<f32>(0.055, 0.064, 0.080), 0.16),
                        bv,
                    );
                    if (is_hov) {
                        cap_col += pal_sec * 0.08;
                    }
                    // Active status indicator slit on VIEW, MX, DIMMER
                    if (ri < 13 && st_on > 0.5) {
                        let d_pip = sd_round_box(
                            vec2<f32>(px - bc.x, py - (b.y + 6.5 * s)),
                            vec2<f32>(10.0 * s, 1.2 * s),
                            0.6 * s,
                        );
                        if (d_pip < 0.8) {
                            let pm = 1.0 - smoothstep(-0.4, 0.5, d_pip);
                            cap_col = mix(cap_col, pal_sec * 1.40 * halo_gain, pm);
                        }
                    }
                    let s_cov = load_deck_silk(px, py, deck);
                    let leg_tint = select(
                        vec3<f32>(0.86, 0.92, 0.98) * mix(1.04, 1.30, select(0.0, 0.8, is_hov)),
                        mix(vec3<f32>(0.88, 0.95, 1.00), pal_sec, 0.42) * 1.36,
                        st_on > 0.5,
                    );
                    cap_col = mix(cap_col, leg_tint * halo_gain, s_cov * 0.96);
                    fp_col = mix(fp_col, cap_col, cm);
                }
            }
        }

        chassis = mix(chassis, fp_col, fm);
    }

    col = mix(col, chassis, deck_m);
    return vec4<f32>(col, 1.0);
}
