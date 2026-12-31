// Bespoke Photorealistic 2.5D Light-Transport Shader: Pioneer DEX-P99RS
// Single-DIN Electrolytic Brushed Copper-Plated Reference Chassis (#A85D38..#CE8158, <= 0.90 linear),
// Deep Mirror Piano-Black Optical Acrylic Detachable Fascia (#080A0D), Stealth Felt-Lined CD Slot,
// Full-Width Brushed Satin-Chrome Horizon Trim Bar (<= 0.95 linear),
// Symmetrical Twin Diamond-Cut Spun-Aluminum Rotary Encoders with Pure-White Light-Guide Halo Rings,
// 2 Integer-Snapped Lanczos-3 Nano-Banana Decals (pioneer_tuningfork_metal.png & pioneer_dex_p99rs_silk.png),
// 7 Chrome-Edged Flush Tactile Keys with 1:1 Backlit Legends, and Recessed Pure-White OEL Glass Cavity.

struct PioneerP99RsUniform {
    canvas_and_mode: vec4<f32>,    // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    deck_rect: vec4<f32>,          // [dx, dy, dw, dh]
    fascia_rect: vec4<f32>,        // [fx, fy, fw, fh]
    pioneer_badge_rect: vec4<f32>, // [x, y, w, h]
    disc_slot_rect: vec4<f32>,     // [x, y, w, h]
    model_silk_rect: vec4<f32>,    // [x, y, w, h]
    oel_bezel_rect: vec4<f32>,     // [x, y, w, h]
    oel_rect: vec4<f32>,           // [x, y, w, h]
    horizon_bar_rect: vec4<f32>,   // [x, y, w, h]
    knob_vol: vec4<f32>,           // [cx, cy, r, vol_norm]
    knob_multi: vec4<f32>,         // [cx, cy, r, multi_norm]
    optics: vec4<f32>,             // [unit_s, halo_gain, oel_gain, audio_energy]
    interact: vec4<f32>,           // [hover_btn, hover_knob, disp_mode, xover_focus]
    buttons: array<vec4<f32>, 7>,
    btn_states: array<vec4<f32>, 7>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: PioneerP99RsUniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_pioneer: texture_2d<f32>;
@group(0) @binding(6) var t_decal_model: texture_2d<f32>;
@group(0) @binding(7) var s_mat: sampler;
@group(0) @binding(8) var t_mat_al_silver: texture_2d<f32>;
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

const PI: f32 = 3.14159265;
const TAU: f32 = 6.28318530;
const COPPER_CAP: f32 = 0.90;
const CHROME_CAP: f32 = 0.95;

fn sq(x: f32) -> f32 {
    return x * x;
}

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32, cap: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.88);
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
) -> vec3<f32> {
    if (srect.z <= 1.0 || srect.w <= 1.0) {
        return base_col;
    }
    var col = base_col;
    // Grounding 1.5 px AO shadow directly beneath raised badges/silkscreens
    let sh_u = (px - srect.x) / srect.z;
    let sh_v = (py - 1.5 - srect.y) / srect.w;
    if (sh_u >= 0.0 && sh_u <= 1.0 && sh_v >= 0.0 && sh_v <= 1.0) {
        col *= (1.0 - clamp(sh_a * 0.50, 0.0, 0.65));
    }
    let u = (px - srect.x) / srect.z;
    let v = (py - srect.y) / srect.w;
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.82));
        let hdr_rgb = clamp(
            vec3<f32>(
                aces_inv_ch(lin_rgb.r, 0.90),
                aces_inv_ch(lin_rgb.g, 0.90),
                aces_inv_ch(lin_rgb.b, 0.90),
            ),
            vec3<f32>(0.0),
            vec3<f32>(0.90),
        );
        col = col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return min(col, vec3<f32>(CHROME_CAP));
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

// Electrolytic brushed copper-plated reference outer DIN chassis sleeve (#A85D38..#CE8158, <= 0.90 linear).
fn shade_brushed_copper(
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
    let c_dark = srgb_to_hdr_cap(vec3<f32>(0.54, 0.28, 0.16), COPPER_CAP);
    let c_mid = srgb_to_hdr_cap(vec3<f32>(0.659, 0.365, 0.220), COPPER_CAP);  // #A85D38
    let c_hi = srgb_to_hdr_cap(vec3<f32>(0.808, 0.506, 0.345), COPPER_CAP);   // #CE8158

    // Mitered brushed-grain direction: horizontal along top/bottom bars, vertical along side ears
    let in_side = py > fascia.y + 2.0 && py < fascia.y + fascia.w - 2.0
        && (px < fascia.x || px > fascia.x + fascia.z);
    let gp = select(
        vec2<f32>(px * 0.014, py * 0.95),
        vec2<f32>(py * 0.016, px * 0.95),
        in_side,
    );
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let al_ratio = clamp(al_lum / 0.0162, 0.72, 1.28);
    let r2 = value_noise(vec2<f32>(gp.x * 0.75, gp.y * 0.52));
    let grain = (al_ratio - 1.0) * 0.34 + (al_tex.a - 0.5) * 0.12 + (r2 - 0.5) * 0.045;

    // Anisotropic softbox sweep echoing real electroplated Pioneer copper chassis
    let sheen = 0.72
        + 0.36 * exp(-sq((v - 0.14) * 2.2))
        + 0.22 * exp(-sq((u - 0.24) * 2.8))
        + 0.16 * exp(-sq((u - 0.78) * 3.0))
        - 0.24 * pow(v, 1.65);

    var base = mix(c_dark, c_mid, clamp(sheen, 0.0, 1.0));
    base = mix(base, c_hi, clamp((sheen - 0.78) * 2.1, 0.0, 1.0));
    var col = base * (1.0 + grain);
    let n_cu = normalize(vec3<f32>(-al_grad.x * 0.32, -al_grad.y * 1.95, 1.0));
    col += c_hi * (pow(max(dot(n_cu, normalize(vec3<f32>(-0.22, -0.58, 1.78))), 0.0), 22.0) * 0.08);

    // Outer 45-deg machined copper chamfer catchlights (strictly <= 0.90 linear)
    let top_d = py - deck.y;
    let bot_d = (deck.y + deck.w) - py;
    let left_d = px - deck.x;
    let right_d = (deck.x + deck.z) - px;
    let top_hi = exp(-sq((top_d - 1.1) / (1.0 * max(s * 0.65, 0.8))));
    let left_hi = exp(-sq((left_d - 1.1) / (1.0 * max(s * 0.65, 0.8))));
    let bot_ao = smoothstep(3.5 * s, 0.0, bot_d);
    let right_ao = smoothstep(3.5 * s, 0.0, right_d);
    col += c_hi * (top_hi * 0.34 + left_hi * 0.20);
    col *= (1.0 - 0.35 * max(bot_ao, right_ao));

    // Inner recessed bevel seam framing the detachable piano-black fascia
    let f_pad = abs(sd_round_box(
        vec2<f32>(px, py) - (fascia.xy + fascia.zw * 0.5),
        fascia.zw * 0.5,
        4.0 * s,
    ));
    let seam_ao = smoothstep(2.6 * s, 0.0, f_pad);
    col *= (1.0 - 0.58 * seam_ao);
    return clamp(col, vec3<f32>(0.0), vec3<f32>(COPPER_CAP));
}

// Brushed satin-chrome trim metal (#C6CED8..#E0E6EE, strictly clamped <= 0.95 linear HDR).
fn shade_satin_chrome(
    px: f32,
    py: f32,
    rect: vec4<f32>,
    s: f32,
    sil_tex: vec4<f32>,
    sil_grad: vec2<f32>,
) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_hdr_cap(mix(vec3<f32>(0.73, 0.76, 0.80), vec3<f32>(0.86, 0.89, 0.92), 0.45), CHROME_CAP);

    let sil_lum = dot(sil_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let sil_ratio = clamp(sil_lum / 0.4958, 0.78, 1.22);
    let grain = (sil_ratio - 1.0) * 0.52 + (sil_tex.a - 0.5) * 0.14;

    // Gentle cylindrical vertical specular band along Pioneer's iconic chrome horizon bar
    let cyl = 0.78 + 0.24 * exp(-sq((v - 0.24) * 2.6)) - 0.16 * pow(v, 1.45);
    let horiz_hi = 0.08 * exp(-sq((u - 0.50) * 1.9));
    var col = base * ((cyl + horiz_hi) * (1.0 + grain));
    let n_sil = normalize(vec3<f32>(-sil_grad.x * 0.30, -sil_grad.y * 2.0, 1.0));
    col += vec3<f32>(0.038, 0.041, 0.046) * pow(max(dot(n_sil, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0), 22.0);

    // Crisp 1-px top & bottom chamfered bevel edges
    let top_hi = exp(-sq((py - rect.y - 0.9) / max(0.75 * s * 0.55, 0.7)));
    let bot_ao = smoothstep(2.8 * s, 0.0, (rect.y + rect.w) - py);
    col += vec3<f32>(0.18, 0.19, 0.21) * top_hi;
    col *= (1.0 - 0.34 * bot_ao);
    return clamp(col, vec3<f32>(0.0), vec3<f32>(CHROME_CAP));
}

// Deep mirror piano-black optical acrylic detachable fascia (#080A0D) with wide subtle clearcoat reflection.
fn shade_piano_black_fascia(px: f32, py: f32, rect: vec4<f32>, s: f32) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_hdr_cap(vec3<f32>(0.032, 0.039, 0.051), 0.12); // #080A0D

    // Wide diagonal studio softbox clearcoat sheen (strictly restrained so black stays obsidian!)
    let diag = (u * 0.72 + v * 0.52) - 0.44;
    let coat = 0.022 * exp(-sq(diag * 3.1)) + 0.016 * exp(-sq((v - 0.08) * 4.5));
    let subtle_top = 0.020 * exp(-sq((py - rect.y - 1.2) / max(1.1 * s * 0.6, 0.85)));
    let micro = (value_noise(vec2<f32>(px * 0.04, py * 0.04)) - 0.5) * 0.002;
    var col = base + vec3<f32>(0.78, 0.86, 0.98) * (coat + subtle_top * 0.55) + vec3<f32>(micro);

    // Subtle edge AO along lower lip
    col *= (1.0 - 0.25 * smoothstep(4.0 * s, 0.0, (rect.y + rect.w) - py));
    return clamp(col, vec3<f32>(0.0), vec3<f32>(0.24));
}

// Symmetrical twin diamond-cut spun-aluminum rotary encoders with pure-white acrylic halo light-guides.
fn shade_p99rs_encoder(
    base_col: vec3<f32>,
    px: f32,
    py: f32,
    k: vec4<f32>,
    s: f32,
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
    let reach = r + 14.0 * s;
    if (d > reach) { return col; }

    // 1. Deep recessed cylindrical well + subtle dark collar
    let well_r = r + 8.6 * s;
    if (d < well_r + 2.4 * s) {
        let bevel_m = smoothstep(well_r + 2.2 * s, well_r - 0.6 * s, d);
        let rim_catch = exp(-sq((d - (well_r + 0.8 * s)) / max(0.85 * s * 0.6, 0.75)))
            * clamp(0.45 + 0.55 * (p.y / max(well_r, 1.0)), 0.12, 1.0);
        col = mix(col, vec3<f32>(0.0020, 0.0024, 0.0034), bevel_m * 0.86);
        col += vec3<f32>(0.22, 0.25, 0.30) * rim_catch * 0.38;
    }

    // 2. Pure-white translucent acrylic light-guide halo ring (#DCEEFF, controllable via DIMMER)
    let halo_in = r + 2.0 * s;
    let halo_out = r + 6.4 * s;
    let halo_mid = 0.5 * (halo_in + halo_out);
    let halo_hw = 0.5 * (halo_out - halo_in);
    let halo_dist = abs(d - halo_mid);
    let halo_core = 1.0 - smoothstep(halo_hw - 0.8 * s, halo_hw + 0.9 * s, halo_dist);
    let halo_spill = exp(-max(halo_dist - halo_hw, 0.0) / max(3.6 * s, 1.6)) * 0.22;
    let halo_tint = vec3<f32>(0.76, 0.89, 1.00); // #DCEEFF
    let h_boost = select(1.0, 1.14, is_hov);
    col += halo_tint * (halo_core * 1.24 + halo_spill) * halo_gain * h_boost;

    // 3. Tight directional cast AO shadow inside the well directly beneath the aluminum drum
    let sh_d = length(p - vec2<f32>(2.4 * s, 4.2 * s)) - r;
    if (d > r - 0.5) {
        let ao = exp(-max(sh_d, 0.0) / max(4.2 * s, 1.5)) * smoothstep(7.0 * s, 0.0, sh_d);
        col *= (1.0 - 0.72 * clamp(ao, 0.0, 1.0));
    }

    // 4. Lathe-turned diamond-cut spun-aluminum encoder body (strictly <= 0.94 linear RGB)
    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let skirt_w = 5.6 * s;
        let bevel_w = 2.6 * s;
        let face_r = max(r - skirt_w - bevel_w, 2.0);
        let l_key = normalize(vec3<f32>(-0.34, -0.58, 0.74));
        let l_fill = normalize(vec3<f32>(0.52, 0.28, 0.81));
        let v_dir = vec3<f32>(0.0, 0.0, 1.0);
        let ang = atan2(p.y, p.x);

        let alu_base = srgb_to_hdr_cap(vec3<f32>(0.70, 0.73, 0.77), 0.92);
        let alu_dark = srgb_to_hdr_cap(vec3<f32>(0.24, 0.26, 0.30), 0.92);
        var kc_rgb = alu_dark;

        if (d >= r - skirt_w) {
            // Outer knurled cylinder grip (84-tooth diamond machining catching crisp rim light)
            let teeth = 84.0;
            let k_wave = cos(ang * teeth);
            let k_cross = cos(ang * teeth * 0.5 + (d - (r - skirt_w)) * 1.15);
            let knurl = 0.5 + 0.34 * k_wave + 0.16 * k_cross;
            let rad_d = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let tang_d = vec2<f32>(-rad_d.y, rad_d.x);
            let n = normalize(vec3<f32>(rad_d * 0.82 + tang_d * (sin(ang * teeth) * 0.26), 0.48));
            let diff = 0.28 + 0.72 * max(dot(n, l_key), 0.0) + 0.18 * max(dot(n, l_fill), 0.0);
            let spec = ggx_spec(n, v_dir, l_key, 0.22) * 0.45;
            kc_rgb = mix(alu_dark, alu_base, 0.58) * diff * (0.72 + 0.52 * knurl) + vec3<f32>(spec * 0.58);
        } else if (d >= face_r) {
            // Crisp 45-degree diamond-cut specular chamfer catching studio highlights
            let bt = (d - face_r) / max(bevel_w, 1.0);
            let rad_d = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let n = normalize(vec3<f32>(rad_d * 0.68, 0.73));
            let diff = 0.35 + 0.70 * max(dot(n, l_key), 0.0) + 0.24 * max(dot(n, l_fill), 0.0);
            let spec = ggx_spec(n, v_dir, l_key, 0.12) * 0.62 + ggx_spec(n, v_dir, l_fill, 0.18) * 0.22;
            let micro = 0.90 + 0.16 * sin(bt * PI);
            kc_rgb = alu_base * diff * micro + vec3<f32>(spec * 0.62);
        } else {
            // Top spun-aluminum disc with 1:1 physical-pixel concentric lathe micro-grooves
            let rn = d / max(face_r, 1.0);
            let rot_ang = ang - ((-1.25 + kv * 1.50) * PI);
            let groove = 0.5 + 0.5 * sin(d * 2.95);
            let micro_lathe = (groove - 0.5) * 0.085 + (hash21(vec2<f32>(floor(d * 1.5), 11.0)) - 0.5) * 0.035;
            // 4-lobe conic anisotropic reflection rotating smoothly with encoder angle
            let conic = 0.72 + 0.28 * cos(rot_ang * 2.0 + 0.75) + 0.16 * cos(rot_ang * 4.0 - 0.45);
            let cap_tone = mix(
                srgb_to_hdr_cap(vec3<f32>(0.54, 0.57, 0.62), 0.92),
                srgb_to_hdr_cap(vec3<f32>(0.80, 0.83, 0.88), 0.92),
                clamp(conic * 0.85, 0.0, 1.0),
            );
            let dish_ao = 0.94 + 0.06 * smoothstep(0.0, 0.85, rn);
            kc_rgb = cap_tone * (dish_ao + micro_lathe);
            // Subtle inner dark anodized bezel hairline ring separating chamfer & disc
            let ring_ao = exp(-sq((face_r - d) / max(0.85 * s * 0.55, 0.75)));
            kc_rgb *= (1.0 - 0.38 * ring_ao);

            // Machined positional indicator dimple tracking knob rotation (-135..+135 deg)
            let ind_ang = (-1.25 + kv * 1.50) * PI;
            let ind_dir = vec2<f32>(sin(ind_ang), -cos(ind_ang));
            let ind_pos = ind_dir * (face_r * 0.68);
            let ind_d = length(p - ind_pos);
            let ind_r = 2.0 * s;
            if (ind_d < ind_r + 1.0) {
                let im = 1.0 - smoothstep(-0.5, 0.5, ind_d - ind_r);
                let dimple_col = mix(
                    vec3<f32>(0.06, 0.07, 0.09),
                    halo_tint * 1.18 * halo_gain,
                    smoothstep(0.65, 0.1, ind_d / max(ind_r, 1.0)),
                );
                kc_rgb = mix(kc_rgb, dimple_col, im * 0.92);
            }
        }

        // Strict <= 0.94 linear HDR cap on spun aluminum -> zero bloom fogging on metal!
        kc_rgb = min(kc_rgb, vec3<f32>(0.94));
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
    let oel_bez = u_fp.oel_bezel_rect;
    let oel = u_fp.oel_rect;
    let hbar = u_fp.horizon_bar_rect;
    let dslot = u_fp.disc_slot_rect;
    let s = max(u_fp.optics.x, 0.35);
    let halo_gain = clamp(u_fp.optics.y, 0.15, 1.25);
    let hov_btn = i32(round(u_fp.interact.x));
    let hov_knob = i32(round(u_fp.interact.y));

    // Uniform control flow: sample optical material tiles, gradients, and both Nano-Banana decals first!
    let mat_scale = max(s, 0.75);
    let mat_uv = vec2<f32>(px, py) / (300.0 * mat_scale);
    let sil_tex = textureSampleBias(t_mat_al_silver, s_mat, mat_uv, -0.25);
    let sil_grad = vec2<f32>(dpdx(sil_tex.a), dpdy(sil_tex.a));
    let al_tex = textureSampleBias(t_mat_al_black, s_mat, mat_uv, -0.25);
    let al_grad = vec2<f32>(dpdx(al_tex.a), dpdy(al_tex.a));

    let srect_p = snap_decal_rect(u_fp.pioneer_badge_rect, t_decal_pioneer);
    let uv_p = decal_uv(px, py, srect_p);
    let uv_p_sh = decal_uv(px, py - 1.5, srect_p);
    let p_pm = textureSampleBias(t_decal_pioneer, s_decal, uv_p, -0.45);
    let p_sh_a = textureSampleBias(t_decal_pioneer, s_decal, uv_p_sh, -0.45).a;

    let srect_m = snap_decal_rect(u_fp.model_silk_rect, t_decal_model);
    let uv_m = decal_uv(px, py, srect_m);
    let uv_m_sh = decal_uv(px, py - 1.5, srect_m);
    let m_pm = textureSampleBias(t_decal_model, s_decal, uv_m, -0.45);
    let m_sh_a = textureSampleBias(t_decal_model, s_decal, uv_m_sh, -0.45).a;

    // BareSpectrum: edge-to-edge 1:1 pure-white & ice-sapphire OEL reference display
    if (!is_fp) {
        let disp = sample_display_crisp(px, py, oel);
        return vec4<f32>(disp, 1.0);
    }

    // Studio backdrop surrounding the Single-DIN copper chassis
    let bg_u = (in.uv.x - 0.5) * 1.9;
    let bg_v = (in.uv.y - 0.45) * 1.8;
    let vig = exp(-(bg_u * bg_u * 0.65 + bg_v * bg_v * 0.85));
    var col = mix(vec3<f32>(0.0020, 0.0024, 0.0034), vec3<f32>(0.0095, 0.0110, 0.0145), vig);

    // Subtle warm-copper studio desk bounce beneath chassis
    let d_deck = sd_round_box(vec2<f32>(px, py) - (deck.xy + deck.zw * 0.5), deck.zw * 0.5, 5.0 * s);
    let drop_sh = exp(-max(d_deck - 10.0 * s, 0.0) / max(32.0 * s, 6.0)) * smoothstep(70.0 * s, -6.0 * s, d_deck);
    if (d_deck > 0.0) {
        col *= (1.0 - 0.68 * clamp(drop_sh, 0.0, 1.0));
        if (py > deck.y + deck.w) {
            let floor_t = exp(-((py - (deck.y + deck.w)) / max(26.0 * s, 6.0)));
            let x_span = smoothstep(deck.x - 40.0 * s, deck.x + 60.0 * s, px)
                * smoothstep(deck.x + deck.z + 40.0 * s, deck.x + deck.z - 60.0 * s, px);
            col += vec3<f32>(0.036, 0.018, 0.010) * floor_t * x_span;
        }
        return vec4<f32>(col, 1.0);
    }

    // 1. Electrolytic Brushed Copper Outer Reference Chassis Sleeve
    let deck_m = 1.0 - smoothstep(-0.5, 0.5, d_deck);
    var chassis = shade_brushed_copper(px, py, deck, fascia, s, al_tex, al_grad);

    // 2. Inner Detachable Mirror Piano-Black Optical Acrylic Fascia
    let d_fascia = sd_round_box(vec2<f32>(px, py) - (fascia.xy + fascia.zw * 0.5), fascia.zw * 0.5, 3.8 * s);
    if (d_fascia < 0.75) {
        let fm = 1.0 - smoothstep(-0.5, 0.5, d_fascia);
        var fp_col = shade_piano_black_fascia(px, py, fascia, s);

        // Crisp 0.9 px brushed copper-gold pinstripe hugging inner fascia edge
        let pin_d = abs(d_fascia + 0.8 * s);
        if (pin_d < 1.1) {
            fp_col += srgb_to_hdr_cap(vec3<f32>(0.68, 0.42, 0.28), COPPER_CAP)
                * (1.0 - smoothstep(0.0, 1.1, pin_d)) * 0.24;
        }

        // Recessed upper stealth CD disc-loading slot with micro-felt dust lips
        let d_slot = sd_round_box(vec2<f32>(px, py) - (dslot.xy + dslot.zw * 0.5), dslot.zw * 0.5, dslot.w * 0.45);
        if (d_slot < 2.2 * s) {
            let lip_ao = exp(-max(d_slot, 0.0) / max(1.1 * s, 0.7));
            fp_col *= (1.0 - 0.52 * lip_ao);
            if (d_slot < 0.6) {
                let sm = 1.0 - smoothstep(-0.5, 0.5, d_slot);
                let felt_v = abs((py - (dslot.y + dslot.w * 0.5)) / max(dslot.w * 0.5, 1.0));
                let micro_felt = (value_noise(vec2<f32>(px * 0.65, py * 0.85)) - 0.5) * 0.008;
                let cavity = mix(
                    vec3<f32>(0.0005, 0.0006, 0.0009),
                    srgb_to_hdr_cap(vec3<f32>(0.068, 0.075, 0.094), 0.14) + vec3<f32>(micro_felt),
                    smoothstep(0.32, 0.92, felt_v),
                );
                let bot_hi = exp(-sq((py - (dslot.y + dslot.w)) / max(0.8 * s * 0.55, 0.7))) * 0.14;
                fp_col = mix(fp_col, cavity + vec3<f32>(bot_hi * 0.45), sm);
            }
        }

        // 3. Two integer-snapped Lanczos-3 Nano-Banana decals with AO contact shadow
        fp_col = blend_decal_sampled(fp_col, px, py, srect_p, p_pm, p_sh_a);
        fp_col = blend_decal_sampled(fp_col, px, py, srect_m, m_pm, m_sh_a);

        // 4. Full-width Brushed Satin-Chrome Horizon Trim Bar (<= 0.95 linear RGB)
        let d_hb = sd_round_box(vec2<f32>(px, py) - (hbar.xy + hbar.zw * 0.5), hbar.zw * 0.5, 3.0 * s);
        if (d_hb < 1.8 * s) {
            let hb_sh = exp(-max(d_hb, 0.0) / max(1.2 * s, 0.7));
            fp_col *= (1.0 - 0.45 * hb_sh);
            if (d_hb < 0.75) {
                let hbm = 1.0 - smoothstep(-0.5, 0.5, d_hb);
                var chrome = shade_satin_chrome(px, py, hbar, s, sil_tex, sil_grad);
                // Laser-etched dark gunmetal center legend on brushed chrome horizon bridge
                if (px > hbar.x + 225.0 * s && px < hbar.x + hbar.z - 225.0 * s) {
                    let s_cov = sample_deck_silk(px, py, deck);
                    let etch = srgb_to_hdr_cap(vec3<f32>(0.11, 0.13, 0.16), 0.25);
                    chrome = mix(chrome, etch, s_cov * 0.88);
                }
                fp_col = mix(fp_col, chrome, hbm);
            }
        }

        // 5. Recessed Central Optical OEL Glass Bezel + Live 4-Zone Cavity Radiosity
        let d_bez = sd_round_box(
            vec2<f32>(px, py) - (oel_bez.xy + oel_bez.zw * 0.5),
            oel_bez.zw * 0.5,
            5.0 * s,
        );
        let d_oel = sd_round_box(
            vec2<f32>(px, py) - (oel.xy + oel.zw * 0.5),
            oel.zw * 0.5,
            1.5 * s,
        );
        let u_disp = clamp((px - oel.x) / max(oel.z, 1.0), 0.0, 1.0);
        let cav_rad = sample_cavity_radiance(u_disp);

        if (d_bez > 0.0 && d_bez < 28.0 * s) {
            let graze = exp(-d_bez / max(10.5 * s, 1.0)) * smoothstep(28.0 * s, 0.0, d_bez);
            fp_col = min(fp_col + min(cav_rad * (0.028 * graze), vec3<f32>(0.030)), vec3<f32>(CHROME_CAP));
        }
        if (d_bez < 2.4 * s) {
            let rim_hi = exp(-sq(d_bez / max(1.0 * s * 0.65, 0.8)));
            fp_col += vec3<f32>(0.24, 0.27, 0.32) * rim_hi * 0.35;
            if (d_bez < 0.6) {
                let bm = 1.0 - smoothstep(-0.5, 0.5, d_bez);
                let inner_frame = mix(
                    vec3<f32>(0.0020, 0.0026, 0.0038),
                    vec3<f32>(0.009, 0.011, 0.016),
                    clamp((oel_bez.y + oel_bez.w - py) / max(oel_bez.w, 1.0), 0.0, 1.0),
                );
                let t_wall = 1.0 - clamp(max(d_oel, 0.0) / max(oel_bez.w - oel.w, 6.0 * s), 0.0, 1.0);
                let spill_col = min(cav_rad * (0.16 * (0.42 + 0.58 * t_wall)), vec3<f32>(0.16));
                fp_col = mix(fp_col, min(inner_frame + spill_col, vec3<f32>(CHROME_CAP)), bm);
            }
        }

        let in_oel = px >= oel.x && px < oel.x + oel.z && py >= oel.y && py < oel.y + oel.w;
        if (in_oel) {
            var disp = sample_display_crisp(px, py, oel);
            // Very subtle anti-reflective optical lens sheen (never washes out #020407 pitch black!)
            let ou = (px - oel.x) / max(oel.z, 1.0);
            let ov = (py - oel.y) / max(oel.w, 1.0);
            let glass = 0.009 * exp(-sq((ou * 0.85 + ov * 0.45 - 0.34) * 3.8))
                * smoothstep(0.65, 0.0, ov);
            disp += vec3<f32>(0.42, 0.68, 1.00) * glass;
            fp_col = disp;
        }

        // 6. Symmetrical Twin Spun-Aluminum Encoders + Pure-White Halo Light-Guide Rings
        fp_col = shade_p99rs_encoder(fp_col, px, py, u_fp.knob_vol, s, halo_gain, hov_knob == 0);
        fp_col = shade_p99rs_encoder(fp_col, px, py, u_fp.knob_multi, s, halo_gain, hov_knob == 1);

        // 7. 1:1 Backlit Encoder Sub-Legends (VOLUME / MULTI-CONTROL)
        if (py > deck.y + 182.0 * s && py < deck.y + 210.0 * s) {
            let s_cov = sample_deck_silk(px, py, deck);
            let leg_hdr = vec3<f32>(0.84, 0.90, 0.98) * (1.02 * halo_gain);
            fp_col = mix(fp_col, leg_hdr, s_cov * 0.92);
        }

        // 8. 7 Chrome-Edged Flush Tactile Keys with 1:1 Pure-White Backlit Legends
        for (var bi = 0; bi < 7; bi = bi + 1) {
            let b = u_fp.buttons[bi];
            let bc = 0.5 * (b.xy + b.zw);
            let bh = 0.5 * (b.zw - b.xy);
            let d_btn = sd_round_box(vec2<f32>(px, py) - bc, bh, 2.6 * s);
            if (d_btn < 1.8 * s) {
                let is_hov = hov_btn == bi;
                let st_on = u_fp.btn_states[bi].x;
                let accent_code = u_fp.btn_states[bi].y;

                // Chrome bezel border around each flush piano-black key cap
                let rim_m = 1.0 - smoothstep(-0.5, 0.5, d_btn);
                let rim_col = srgb_to_hdr_cap(
                    select(vec3<f32>(0.68, 0.72, 0.77), vec3<f32>(0.84, 0.88, 0.93), is_hov),
                    0.92,
                );
                fp_col = mix(fp_col, rim_col, rim_m);

                let d_cap = sd_round_box(vec2<f32>(px, py) - bc, bh - vec2<f32>(1.25 * s), 1.8 * s);
                if (d_cap < 0.75) {
                    let cm = 1.0 - smoothstep(-0.5, 0.5, d_cap);
                    let bv = (py - b.y) / max(b.w - b.y, 1.0);
                    var cap_col = mix(
                        srgb_to_hdr_cap(vec3<f32>(0.085, 0.095, 0.115), 0.18),
                        srgb_to_hdr_cap(vec3<f32>(0.035, 0.040, 0.050), 0.18),
                        bv,
                    );
                    if (is_hov) {
                        cap_col += vec3<f32>(0.04, 0.05, 0.07);
                    }
                    // Tiny top status slit pip on active toggles (X-OVER copper-gold / AUTO TA ice-sapphire)
                    if (bi >= 3 && bi <= 4 && st_on > 0.5) {
                        let d_pip = sd_round_box(
                            vec2<f32>(px - bc.x, py - (b.y + 3.2 * s)),
                            vec2<f32>(7.0 * s, 0.9 * s),
                            0.5 * s,
                        );
                        if (d_pip < 0.75) {
                            let pm = 1.0 - smoothstep(-0.5, 0.5, d_pip);
                            let pip_tint = select(
                                vec3<f32>(0.24, 0.68, 1.00),
                                vec3<f32>(1.00, 0.64, 0.18),
                                accent_code > 1.5,
                            );
                            cap_col = mix(cap_col, pip_tint * 1.40 * halo_gain, pm);
                        }
                    }

                    // Crisp backlit 1:1 legend inside key cap
                    let s_cov = sample_deck_silk(px, py, deck);
                    var leg_col = vec3<f32>(0.88, 0.94, 1.00) * mix(1.06, 1.32, max(st_on, select(0.0, 0.7, is_hov))) * halo_gain;
                    if (accent_code > 1.5 && st_on > 0.5) {
                        leg_col = vec3<f32>(1.00, 0.72, 0.28) * 1.32 * halo_gain;
                    } else if (accent_code > 0.5 && accent_code < 1.5 && st_on > 0.5) {
                        leg_col = vec3<f32>(0.36, 0.74, 1.00) * 1.30 * halo_gain;
                    }
                    cap_col = mix(cap_col, leg_col, s_cov * 0.96);
                    fp_col = mix(fp_col, cap_col, cm);
                }
            }
        }

        chassis = mix(chassis, fp_col, fm);
    }

    col = mix(col, chassis, deck_m);
    return vec4<f32>(col, 1.0);
}
