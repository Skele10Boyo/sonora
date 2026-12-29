// Bespoke Photorealistic 2.5D Light-Transport Shader: Sony ES TA-E2000ESD
// Physical heightfield normals, studio softbox GGX lighting, multi-radius AO drop shadows,
// figured Santos rosewood side cheeks, exact 1973 Yasuo Kuroki SONY emblem, gold ES ingot,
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
    phones_jack: vec4<f32>,        // [cx, cy, r, _]
    optics_and_hover: vec4<f32>,   // [vfd_spill_amber, vfd_spill_cyan, dimmer_gain, hover_knob_idx]
    hover_btn_and_audio: vec4<f32>,// [hover_btn_idx, audio_energy, contour_on, air_hx_on]
    knobs: array<vec4<f32>, 3>,    // [SPACE MIX, ROOM SIZE, MASTER ATTENUATOR]
    buttons: array<vec4<f32>, 18>, // [x0, y0, x1, y1]
    btn_states: array<vec4<f32>, 18>, // [lit_01 (-1 = no lens), led_r, led_g, led_b]
    silk_rects: array<vec4<f32>, 28>, // [x0, y0, w, h]
};

@group(0) @binding(0) var<uniform> u_fp: SonyTaE2000Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var t_sony: texture_2d<f32>;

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

fn sample_silk_slot(px: f32, py: f32, rect: vec4<f32>, slot: i32) -> f32 {
    if (rect.z <= 0.5 || rect.w <= 0.5) { return 0.0; }
    let ix = i32(floor(px - rect.x));
    let iy = i32(floor(py - rect.y));
    let rw = i32(ceil(rect.z));
    let rh = i32(ceil(rect.w));
    if (ix < 0 || ix >= rw || iy < 0 || iy >= rh || ix >= 1024 || iy >= 48) {
        return 0.0;
    }
    return clamp(textureLoad(t_silk, vec2<i32>(ix, slot * 48 + iy), 0).r, 0.0, 1.0);
}

// Organic figured Santos rosewood with cylindrical horizontal normal roll-off & glossy clearcoat.
fn shade_santos_rosewood(
    px: f32,
    py: f32,
    cx0: f32,
    cy0: f32,
    cw: f32,
    ch: f32,
    is_left: bool,
    s: f32,
) -> vec3<f32> {
    let u = clamp((px - cx0) / max(cw, 1.0), 0.0, 1.0);
    let v = clamp((py - cy0) / max(ch, 1.0), 0.0, 1.0);
    let seed = select(41.7, 13.3, is_left);

    // Multi-octave domain-warped cathedral wood figure (zero uniform sine stripes)
    let warp_a = fbm4(vec2<f32>(u * 2.8 + seed, v * 3.1));
    let warp_b = fbm4(vec2<f32>(u * 5.6 - seed * 0.4, v * 1.9 + warp_a * 1.4));
    let cathedral_ring = fbm4(vec2<f32>(u * 8.5 + warp_a * 2.8 + warp_b * 1.5, v * 2.4 + warp_a * 1.6));
    let fine_grain = fbm4(vec2<f32>(u * 30.0 + warp_b * 2.2, v * 6.5));
    let figure = clamp(cathedral_ring * 0.72 + fine_grain * 0.28, 0.0, 1.0);
    let heart_band = smoothstep(0.24, 0.72, figure);

    // Vertical open-pore dark resin vessels
    let pore_raw = value_noise(vec2<f32>(u * 58.0 + seed * 2.0 + warp_a * 2.0, v * 9.0));
    let pore = smoothstep(0.76, 0.94, pore_raw) * smoothstep(0.22, 0.72, value_noise(vec2<f32>(u * 14.0, v * 48.0)));

    let c_pore = srgb_to_aces_hdr(vec3<f32>(0.105, 0.036, 0.020));  // #1c0a06
    let c_body = srgb_to_aces_hdr(vec3<f32>(0.310, 0.128, 0.076));  // #4f2013
    let c_swirl = srgb_to_aces_hdr(vec3<f32>(0.518, 0.235, 0.133)); // #843c22
    var albedo = mix(c_body, c_swirl, heart_band);
    albedo = mix(albedo, c_pore, clamp(pore * 0.88 + (1.0 - smoothstep(0.18, 0.56, figure)) * 0.48, 0.0, 0.92));

    // True 3D cylindrical horizontal normal roll-off + top/bottom end-grain chamfer
    let t_outer = select(u, 1.0 - u, is_left);
    let nx_base = (u - 0.5) * 1.45;
    let nx_curve = nx_base + select(0.45, -0.45, is_left) * pow(t_outer, 2.2);
    let nx_inner = select(-0.42, 0.42, is_left) * pow(1.0 - t_outer, 4.0);
    let top_bevel = smoothstep(0.018, 0.0, v);
    let bot_bevel = smoothstep(0.982, 1.0, v);
    let ny = -top_bevel * 0.65 + bot_bevel * 0.65 + (fine_grain - 0.5) * 0.04;
    let n = normalize(vec3<f32>(nx_curve + nx_inner + (warp_b - 0.5) * 0.05, ny, 0.88));

    let v_dir = vec3<f32>(0.0, 0.0, 1.0);
    let l_key = normalize(vec3<f32>(-0.24, -0.52, 0.82));
    let l_fill = normalize(vec3<f32>(0.55, -0.18, 0.81));

    let ndl = max(dot(n, l_key), 0.0);
    let ndl_f = max(dot(n, l_fill), 0.0);
    let diff = 0.24 + 0.72 * ndl + 0.16 * ndl_f;

    // Glossy polyurethane clearcoat Fresnel + overhead studio softbox ribbon highlight
    let fres = 0.04 + 0.96 * pow(1.0 - max(n.z, 0.0), 4.0);
    let spec_broad = ggx_spec(n, v_dir, l_key, 0.26) * 0.28;
    let spec_coat = ggx_spec(n, v_dir, l_key, 0.09) * (0.20 + 0.48 * fres);
    let spec_ribbon = exp(-pow((t_outer - 0.68) * 5.2, 2.0)) * (0.14 + 0.18 * (1.0 - v));

    var col = albedo * diff;
    col += vec3<f32>(1.0, 0.90, 0.78) * (spec_broad + spec_coat * 0.55 + spec_ribbon * 0.22);

    // Subtle dark vignette hugging outer edge & machined seam + top chamfer catchlight
    let seam_ao = 1.0 - 0.48 * pow(1.0 - t_outer, 6.0);
    let outer_ao = 1.0 - 0.34 * pow(t_outer, 5.0);
    col *= seam_ao * outer_ao;
    col += vec3<f32>(0.85, 0.66, 0.48) * exp(-pow(v * 95.0 * max(s, 0.6), 2.0)) * 0.18;
    col *= (1.0 - 0.45 * smoothstep(0.990, 1.0, v));
    return col;
}

// Brushed black-anodized aluminum fascia surface (#13161c) with Nyquist-clamped micro-grain.
fn shade_brushed_aluminum(px: f32, py: f32, rect: vec4<f32>, s: f32) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_aces_hdr(vec3<f32>(0.0745, 0.0863, 0.1098)); // #13161c

    // Multi-octave Nyquist-safe horizontal brush lines (zero vertical moire)
    let r1 = hash21(vec2<f32>(floor(u * 24.0), floor(py * 0.50)));
    let r2 = value_noise(vec2<f32>(u * 6.5, py * 0.38));
    let r3 = value_noise(vec2<f32>(u * 1.8 + 4.2, py * 0.11));
    let scratch = (r1 - 0.5) * 0.055 + (r2 - 0.5) * 0.085 + (r3 - 0.5) * 0.045;

    // Overhead studio softbox vertical sheen across anodized panel
    let softbox = 0.80 + 0.34 * exp(-pow((v - 0.16) * 2.1, 2.0))
        + 0.12 * exp(-pow((u - 0.36) * 1.9, 2.0))
        - 0.22 * pow(v, 1.85);
    var col = base * (softbox * (1.0 + scratch));

    // Faint warm ambient lift near outer edge-rub patina
    let edge_wear = smoothstep(0.012, 0.0, v) + smoothstep(0.992, 1.0, v) * 0.45;
    col += vec3<f32>(0.08, 0.085, 0.098) * edge_wear * (0.25 + 0.20 * r2);

    // Subtle brushed highlight streaks
    let fine_hi = smoothstep(0.84, 0.99, value_noise(vec2<f32>(u * 9.0, py * 0.95)));
    col += vec3<f32>(0.018, 0.020, 0.026) * fine_hi * smoothstep(0.75, 0.0, v) * clamp(s, 0.6, 1.4);
    return col;
}

// 2.5D ray-shaded lathe-turned rotary knob with diamond knurling, 4-lobe conic-anisotropic top disc,
// directional cast AO drop shadow, radial tick collar, and glowing fiber-optic LED pointer pip.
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

    // 1. Radial silkscreened attenuator tick ring (-135 deg .. +135 deg)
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
        let t_w = select(0.55 * s, 0.90 * s, is_maj);
        if (d <= r_end + 0.6 && da_px < t_w + 0.8) {
            let tm = (1.0 - smoothstep(t_w * 0.4, t_w + 0.55, da_px))
                * smoothstep(t_r_in - 0.5, t_r_in + 0.5, d)
                * (1.0 - smoothstep(r_end - 0.5, r_end + 0.5, d));
            let tick_ink = select(
                srgb_to_aces_hdr(vec3<f32>(0.50, 0.54, 0.60)),
                srgb_to_aces_hdr(vec3<f32>(0.78, 0.82, 0.88)),
                is_maj,
            );
            col = mix(col, tick_ink, tm * select(0.62, 0.86, is_maj));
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
    let body_m = 1.0 - smoothstep(r - 0.65, r + 0.65, d);
    if (body_m > 0.001) {
        let skirt_w = select(2.8, 5.2, is_master) * s;
        let face_r = max(r - skirt_w, 2.0);
        let l_key = normalize(vec3<f32>(-0.34, -0.56, 0.76));
        let v_dir = vec3<f32>(0.0, 0.0, 1.0);
        let ang_cyl = atan2(p.y, p.x);

        // Sidewall: 72-tooth diamond knurl on master (40 on sub-knobs) catching rim light
        let teeth = select(40.0, 72.0, is_master);
        let knurl_wave = cos(ang_cyl * teeth);
        let knurl_cross = cos(ang_cyl * teeth * 0.5 + (d - face_r) * 1.15 / max(s, 0.5));
        let knurl_h = knurl_wave * 0.70 + knurl_cross * 0.30;
        let rad_dir = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
        let tang_dir = vec2<f32>(-rad_dir.y, rad_dir.x);
        let n_skirt = normalize(vec3<f32>(rad_dir * 0.80 + tang_dir * (knurl_h * 0.38), 0.45));
        let skirt_albedo = srgb_to_aces_hdr(vec3<f32>(0.105, 0.115, 0.135));
        let skirt_diff = 0.22 + 0.78 * max(dot(n_skirt, l_key), 0.0);
        let skirt_spec = ggx_spec(n_skirt, v_dir, l_key, 0.24) * 0.85;
        let tooth_ao = 0.54 + 0.46 * smoothstep(-0.65, 0.65, knurl_h);
        var knob_c = (skirt_albedo * skirt_diff + vec3<f32>(0.90, 0.94, 1.0) * skirt_spec) * tooth_ao;

        // Top spun dark-gunmetal 4-lobe conic-anisotropic disc (rotates live with knob angle!)
        let face_m = 1.0 - smoothstep(face_r - 0.6, face_r + 0.6, d);
        if (face_m > 0.001) {
            let rn = d / max(face_r, 1.0);
            let rel_ang = ang_top - val_ang;
            // 4-lobe conic anisotropic sheen rotating subtly with knob + stationary softbox bias
            let lobe4 = pow(abs(cos(2.0 * rel_ang - 0.55)), 1.5);
            let lobe_box = pow(abs(cos(2.0 * (ang_top + 0.72))), 2.2);
            let lathe_rings = 0.965 + 0.035 * sin(rn * 48.0 * clamp(s, 0.6, 1.4));
            let dome_n = normalize(vec3<f32>(-p.x / max(face_r * 6.5, 1.0), -p.y / max(face_r * 6.5, 1.0), 1.0));
            let face_diff = 0.76 + 0.36 * max(dot(dome_n, l_key), 0.0);

            let gun_dark = srgb_to_aces_hdr(vec3<f32>(0.095, 0.104, 0.122));
            let gun_hi = srgb_to_aces_hdr(vec3<f32>(0.245, 0.268, 0.310));
            var face_c = mix(gun_dark, gun_hi, clamp(lobe4 * 0.55 + lobe_box * 0.45, 0.0, 1.0)) * lathe_rings * face_diff;

            // Fine machined concentric groove accents
            let g1 = exp(-pow((rn - 0.42) * 55.0, 2.0));
            let g2 = exp(-pow((rn - 0.70) * 65.0, 2.0));
            face_c *= (1.0 - 0.18 * (g1 + g2));
            // Subtle center lathe dimple shading
            face_c *= (0.86 + 0.14 * smoothstep(0.0, 0.24, rn));

            // 45-degree diamond-cut bright rim bevel around top face edge
            let cham_m = exp(-pow((d - face_r + 0.8 * s) / max(0.95 * s, 0.7), 2.0));
            let cham_lit = 0.28 + 0.72 * clamp(dot(rad_dir, normalize(vec2<f32>(-0.6, -0.8))) * 0.5 + 0.5, 0.0, 1.0);
            face_c += vec3<f32>(0.42, 0.46, 0.54) * cham_m * cham_lit;

            // Machined dark index groove along pointer angle
            let dir = vec2<f32>(sin(val_ang), -cos(val_ang));
            let perp = vec2<f32>(dir.y, -dir.x);
            let along = dot(p, dir);
            let side = abs(dot(p, perp));
            if (along >= face_r * 0.36 && along <= face_r * 0.90 && side < 1.8 * s) {
                let groove_m = 1.0 - smoothstep(0.5 * s, 1.15 * s, side);
                face_c = mix(face_c, srgb_to_aces_hdr(vec3<f32>(0.02, 0.022, 0.028)), groove_m * 0.85);
            }

            // Glowing inset fiber-optic LED pointer pip
            let pip_pos = dir * (face_r * select(0.68, 0.74, is_master));
            let pip_d = length(p - pip_pos);
            let pip_r = select(1.9, 2.5, is_master) * s;
            let pip_hdr = led_rgb * 1.95;
            if (pip_d < pip_r * 4.5) {
                let pip_halo = exp(-pow(pip_d / max(pip_r * 1.9, 0.8), 2.0)) * 0.42;
                face_c += led_rgb * pip_halo;
                let well_p = 1.0 - smoothstep(pip_r * 0.9, pip_r * 1.35, pip_d);
                face_c = mix(face_c, srgb_to_aces_hdr(vec3<f32>(0.03, 0.015, 0.012)), well_p);
                let jewel = 1.0 - smoothstep(pip_r * 0.52, pip_r * 0.86, pip_d);
                let hot_pip = mix(pip_hdr, vec3<f32>(2.4, 2.2, 2.1), exp(-pow(pip_d / max(pip_r * 0.42, 0.5), 2.0)) * 0.70);
                face_c = mix(face_c, hot_pip, jewel);
            }

            knob_c = mix(knob_c, face_c, face_m);
        }

        if (is_hov) {
            let h_rim = exp(-pow((d - r + 0.5 * s) / max(1.0 * s, 0.7), 2.0));
            knob_c += vec3<f32>(0.95, 0.65, 0.25) * h_rim * 0.55;
        }
        col = mix(col, knob_c, body_m);
    }

    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let top_inset = u_fp.canvas_and_mode.z;
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let px = in.pos.x;
    let py = in.pos.y;

    // BareSpectrum Mode: 100% edge-to-edge native-DPI TA-E2000ESD VFD display
    if (!is_fp) {
        let active_rect = vec4<f32>(0.0, top_inset, vp_w, max(vp_h - top_inset, 1.0));
        if (py >= active_rect.y) {
            let c = sample_display_crisp(px, py, active_rect) * u_fp.optics_and_hover.z;
            return vec4<f32>(clamp(c, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
        }
        return vec4<f32>(srgb_to_aces_hdr(vec3<f32>(0.018, 0.018, 0.024)), 1.0);
    }

    let deck = u_fp.deck_rect;
    let rx = u_fp.fascia_rect.x;
    let ry = u_fp.fascia_rect.y;
    let rw = u_fp.fascia_rect.z;
    let rh = u_fp.fascia_rect.w;
    let cheek_w = u_fp.cheek_and_scale.x;
    let seam_w = u_fp.cheek_and_scale.y;
    let s = max(u_fp.cheek_and_scale.z, 0.4);
    let header_rule_y = u_fp.cheek_and_scale.w;
    let hover_knob = i32(round(u_fp.optics_and_hover.w));
    let hover_btn = i32(round(u_fp.hover_btn_and_audio.x));
    let vfd_spill_amber = u_fp.optics_and_hover.x;
    let vfd_spill_cyan = u_fp.optics_and_hover.y;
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
    var col = bg_base * rib_shade * wall_spot * vig;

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
            col = mix(col, foot_c + foot_lip, 0.96);
        }
    }

    // 3. Figured Santos Rosewood Side Cheeks (2.5% deck width each) + 2 px Reveal Shadow Groove
    let lc_rect = vec4<f32>(deck.x, deck.y, cheek_w, deck.w);
    let rc_rect = vec4<f32>(deck.x + deck.z - cheek_w, deck.y, cheek_w, deck.w);
    let d_lc = sd_round_box(
        vec2<f32>(px - (lc_rect.x + lc_rect.z * 0.5), py - (lc_rect.y + lc_rect.w * 0.5)),
        vec2<f32>(lc_rect.z * 0.5, lc_rect.w * 0.5),
        2.5 * s,
    );
    if (d_lc < 1.0) {
        let m = 1.0 - smoothstep(-0.6, 0.6, d_lc);
        let wc = shade_santos_rosewood(px, py, lc_rect.x, lc_rect.y, lc_rect.z, lc_rect.w, true, s);
        col = mix(col, wc, m);
    }
    let d_rc = sd_round_box(
        vec2<f32>(px - (rc_rect.x + rc_rect.z * 0.5), py - (rc_rect.y + rc_rect.w * 0.5)),
        vec2<f32>(rc_rect.z * 0.5, rc_rect.w * 0.5),
        2.5 * s,
    );
    if (d_rc < 1.0) {
        let m = 1.0 - smoothstep(-0.6, 0.6, d_rc);
        let wc = shade_santos_rosewood(px, py, rc_rect.x, rc_rect.y, rc_rect.z, rc_rect.w, false, s);
        col = mix(col, wc, m);
    }
    // 2 px dark shadow reveal seam between rosewood cheeks and brushed aluminum fascia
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
        return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
    }

    let fp_mask = 1.0 - smoothstep(-0.65, 0.65, d_fas);
    var pcol = shade_brushed_aluminum(px, py, u_fp.fascia_rect, s);

    // 1.5 px diamond-chamfered top specular catchlight & dark recessed perimeter bevel
    let top_dist = py - ry;
    let bot_dist = (ry + rh) - py;
    let left_dist = px - rx;
    let right_dist = (rx + rw) - px;
    let top_cham = exp(-pow(top_dist / 1.15, 2.0));
    let bot_edge = exp(-pow(bot_dist / 1.55, 2.0));
    let side_cham = exp(-pow(min(left_dist, right_dist) / 1.0, 2.0));
    pcol += vec3<f32>(0.32, 0.35, 0.42) * top_cham * 0.65;
    pcol += vec3<f32>(0.10, 0.11, 0.13) * side_cham * 0.42;
    pcol *= (1.0 - 0.55 * bot_edge);
    // Subtle corner bare-aluminum edge-wear catchlight
    let wear_bot = exp(-pow((bot_dist - 2.2) / 0.85, 2.0)) * (0.28 + 0.30 * exp(-pow((min(left_dist, right_dist) - 8.0) / 18.0, 2.0)));
    pcol += vec3<f32>(0.14, 0.15, 0.17) * wear_bot;

    // Laser-etched bronze-gold header divider hairline
    let d_hrule = abs(py - header_rule_y);
    if (d_hrule < 1.2 && px >= u_fp.vfd_rect.x && px <= rx + rw - 0.025 * rw) {
        let rm = 1.0 - smoothstep(0.3, 1.05, d_hrule);
        pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.48, 0.38, 0.21)), rm * 0.48);
    }

    // 5. Exact 1973 Yasuo Kuroki SONY Emblem (raised satin-chrome metallic relief)
    let sr = u_fp.sony_emblem_rect;
    if (px >= sr.x - 2.0 && px <= sr.x + sr.z + 2.0 && py >= sr.y - 2.0 && py <= sr.y + sr.w + 3.0) {
        let su = clamp((px - sr.x) / max(sr.z, 1.0), 0.0, 1.0);
        let sv = clamp((py - sr.y) / max(sr.w, 1.0), 0.0, 1.0);
        let em = textureSampleLevel(t_sony, s_lin, vec2<f32>(su, sv), 0.0);
        let cov = em.r;
        let up_cov = em.g;
        let sh_cov = em.b;
        // 1 px micro-emboss drop shadow below
        let sh_m = clamp(sh_cov * (1.0 - cov), 0.0, 1.0);
        pcol *= (1.0 - 0.72 * sh_m);
        // Satin-chrome vertical metallic gradient + top specular edge highlight
        let chrome_top = srgb_to_aces_hdr(vec3<f32>(0.95, 0.96, 0.98));
        let chrome_mid = srgb_to_aces_hdr(vec3<f32>(0.76, 0.79, 0.84));
        let chrome_bot = srgb_to_aces_hdr(vec3<f32>(0.88, 0.90, 0.94));
        var chrome = mix(chrome_top, chrome_mid, smoothstep(0.0, 0.52, sv));
        chrome = mix(chrome, chrome_bot, smoothstep(0.58, 1.0, sv));
        let edge_hi = clamp(cov - up_cov, 0.0, 1.0);
        chrome += vec3<f32>(0.36, 0.38, 0.42) * edge_hi * 1.15;
        pcol = mix(pcol, chrome, cov);
    }

    // 6. Beveled Dark-Bronze & 24k Gold ES Ingot Badge
    let eb = u_fp.es_badge_rect;
    let eb_c = vec2<f32>(eb.x + eb.z * 0.5, eb.y + eb.w * 0.5);
    let eb_h = vec2<f32>(eb.z * 0.5, eb.w * 0.5);
    let d_eb_sh = sd_round_box(vec2<f32>(px - 0.8 * s, py - 1.5 * s) - eb_c, eb_h, 2.0 * s);
    if (d_eb_sh < 3.0 * s) {
        pcol *= (1.0 - 0.65 * exp(-max(d_eb_sh, 0.0) / max(1.5 * s, 0.8)) * smoothstep(2.8 * s, -0.5, d_eb_sh));
    }
    let d_eb = sd_round_box(vec2<f32>(px, py) - eb_c, eb_h, 1.8 * s);
    if (d_eb < 1.2) {
        let ev = clamp((py - eb.y) / max(eb.w, 1.0), 0.0, 1.0);
        let bronze_top = srgb_to_aces_hdr(vec3<f32>(0.24, 0.18, 0.095));
        let bronze_mid = srgb_to_aces_hdr(vec3<f32>(0.10, 0.075, 0.04));
        let bronze_bot = srgb_to_aces_hdr(vec3<f32>(0.27, 0.20, 0.105));
        var plate_c = mix(bronze_top, bronze_mid, smoothstep(0.0, 0.48, ev));
        plate_c = mix(plate_c, bronze_bot, smoothstep(0.70, 1.0, ev));
        // Specular 24k gold rim (#f7e6ad -> #9e7828)
        let gold_hi = srgb_to_aces_hdr(vec3<f32>(0.969, 0.902, 0.678));
        let gold_lo = srgb_to_aces_hdr(vec3<f32>(0.620, 0.471, 0.157));
        let gold_rim = mix(gold_hi, gold_lo, ev);
        let rim_m = exp(-pow((d_eb + 0.7 * s) / max(0.65 * s, 0.5), 2.0));
        plate_c = mix(plate_c, gold_rim, clamp(rim_m, 0.0, 1.0));
        // Top bevel catchlight + serif gold ES typography
        plate_c += vec3<f32>(0.25, 0.22, 0.14) * exp(-pow((ev - 0.04) * 28.0, 2.0));
        let es_sh = sample_silk_slot(px - 0.6, py - 0.9, u_fp.silk_rects[0], 0);
        plate_c *= (1.0 - 0.70 * es_sh);
        let es_m = sample_silk_slot(px, py, u_fp.silk_rects[0], 0);
        plate_c = mix(plate_c, mix(gold_hi * 1.12, gold_lo, smoothstep(0.22, 0.80, ev)), es_m);
        pcol = mix(pcol, plate_c, 1.0 - smoothstep(-0.6, 0.6, d_eb));
    }

    // 7. Hairline Gold-Framed "SERIES 2000 · REFERENCE" Badge & Model Typography
    let sb = u_fp.series_badge_rect;
    let sb_c = vec2<f32>(sb.x + sb.z * 0.5, sb.y + sb.w * 0.5);
    let d_sb = sd_round_box(vec2<f32>(px, py) - sb_c, vec2<f32>(sb.z * 0.5, sb.w * 0.5), 1.8 * s);
    if (d_sb < 1.2) {
        let sv = clamp((py - sb.y) / max(sb.w, 1.0), 0.0, 1.0);
        var sc = srgb_to_aces_hdr(vec3<f32>(0.042, 0.048, 0.062));
        let rim_s = exp(-pow((d_sb + 0.6 * s) / max(0.55 * s, 0.45), 2.0));
        sc = mix(sc, srgb_to_aces_hdr(vec3<f32>(0.85, 0.70, 0.40)), rim_s * (0.65 - 0.25 * sv));
        let txt_s = sample_silk_slot(px, py, u_fp.silk_rects[1], 1);
        sc = mix(sc, srgb_to_aces_hdr(vec3<f32>(0.90, 0.77, 0.49)), txt_s);
        pcol = mix(pcol, sc, 1.0 - smoothstep(-0.6, 0.6, d_sb));
    }
    // Upper-right: satin-silver description + bold satin-white model number
    let desc_m = sample_silk_slot(px, py, u_fp.silk_rects[2], 2);
    pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.62, 0.66, 0.73)), desc_m * 0.94);
    let model_m = sample_silk_slot(px, py, u_fp.silk_rects[3], 3);
    pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.92, 0.94, 0.98)), model_m);

    // 8. Deep Recessed Smoked-Amber Dual-Zone VFD Window + 45-deg Chamfered Bezel & Live Amber Spill
    let vr = u_fp.vfd_rect;
    let vr_c = vec2<f32>(vr.x + vr.z * 0.5, vr.y + vr.w * 0.5);
    let vr_h = vec2<f32>(vr.z * 0.5, vr.w * 0.5);
    let bev = 6.0 * s;
    let d_vfd = sd_round_box(vec2<f32>(px, py) - vr_c, vr_h, 2.0 * s);
    if (d_vfd < bev + 4.0 * s) {
        if (d_vfd > -0.6) {
            // 4-sided 45-deg machined dark-chamfered aluminum mitered bevel
            let in_bev = smoothstep(-0.6, 0.6, d_vfd) * (1.0 - smoothstep(bev - 0.6, bev + 0.6, d_vfd));
            let rel = vec2<f32>(px - vr_c.x, py - vr_c.y);
            let dx_edge = abs(rel.x) - vr_h.x;
            let dy_edge = abs(rel.y) - vr_h.y;
            let is_top = dy_edge >= dx_edge && rel.y < 0.0;
            let is_bot = dy_edge >= dx_edge && rel.y > 0.0;
            let is_left = dx_edge > dy_edge && rel.x < 0.0;
            var bev_c = srgb_to_aces_hdr(vec3<f32>(0.024, 0.028, 0.036)); // dark top bevel
            if (is_bot) {
                // Bright upward-facing bottom catchlight bevel lit by spilled VFD amber + cyan light!
                let u_v = clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0);
                let base_catch = srgb_to_aces_hdr(vec3<f32>(0.21, 0.23, 0.28));
                let amber_bounce = vec3<f32>(0.22, 0.09, 0.015) * vfd_spill_amber;
                let cyan_bounce = vec3<f32>(0.018, 0.14, 0.12) * vfd_spill_cyan * smoothstep(0.45, 0.90, u_v);
                bev_c = base_catch + amber_bounce + cyan_bounce;
            } else if (is_left) {
                bev_c = srgb_to_aces_hdr(vec3<f32>(0.055, 0.062, 0.078)) + vec3<f32>(0.04, 0.016, 0.003) * vfd_spill_amber;
            } else if (!is_top) {
                bev_c = srgb_to_aces_hdr(vec3<f32>(0.085, 0.096, 0.118)) + vec3<f32>(0.03, 0.016, 0.004) * vfd_spill_amber;
            }
            // Crisp outer chamfer step shadow
            let out_ao = smoothstep(bev, bev + 3.5 * s, d_vfd);
            pcol = mix(pcol, bev_c, in_bev);
            pcol *= mix(0.84, 1.0, select(1.0, out_ao, d_vfd >= bev));
        }

        if (d_vfd < 0.7) {
            let vfd_mask = 1.0 - smoothstep(-0.65, 0.65, d_vfd);
            var disp_c = sample_display_crisp(px, py, vr) * dimmer_gain;

            // Deep cavity overhang cast shadows: 18 px soft top shadow + 8 px left/right side shadows
            let from_top = py - vr.y;
            let from_side = min(px - vr.x, (vr.x + vr.z) - px);
            let top_sh = 1.0 - 0.74 * exp(-max(from_top, 0.0) / max(7.2 * s, 1.0)) * smoothstep(20.0 * s, 0.0, from_top);
            let side_sh = 1.0 - 0.40 * exp(-max(from_side, 0.0) / max(3.8 * s, 1.0)) * smoothstep(9.0 * s, 0.0, from_side);
            disp_c *= top_sh * side_sh;

            // Subtle curved smoked-glass diagonal studio reflection overlay
            let gu = (px - vr.x) / max(vr.z, 1.0);
            let gv = (py - vr.y) / max(vr.w, 1.0);
            let diag = (gu * 0.72 + gv * 0.58) - 0.42;
            let streak_wide = exp(-diag * diag * 10.5) * 0.025 * (1.0 - gv * 0.52);
            let streak_thin = exp(-pow(diag + 0.16, 2.0) * 62.0) * 0.017 * (1.0 - gv * 0.42);
            disp_c += vec3<f32>(0.95, 0.92, 0.88) * (streak_wide + streak_thin);

            // Crisp 1 px warm-amber inner glass gasket seal
            let seal = exp(-pow((d_vfd + 0.9) / 0.75, 2.0));
            disp_c += vec3<f32>(0.18, 0.085, 0.018) * seal * 0.48;

            pcol = mix(pcol, disp_c, vfd_mask);
        }
    }

    // 9. Recessed Lower Flip-Down Control Bay (#080a0e machined pocket)
    let bay = u_fp.bay_rect;
    let bay_c = vec2<f32>(bay.x + bay.z * 0.5, bay.y + bay.w * 0.5);
    let d_bay = sd_round_box(vec2<f32>(px, py) - bay_c, vec2<f32>(bay.z * 0.5, bay.w * 0.5), 3.0 * s);
    if (d_bay < 2.2) {
        if (d_bay > -0.6) {
            // Sunken pocket rim: dark top overhang, bright bottom machined aluminum catchlight lip
            let b_bot = smoothstep(bay.y + bay.w - 2.0 * s, bay.y + bay.w + 1.5 * s, py);
            let b_top = smoothstep(bay.y + 1.5 * s, bay.y - 1.5 * s, py);
            pcol += vec3<f32>(0.22, 0.24, 0.29) * b_bot * exp(-pow(d_bay / max(1.1 * s, 0.7), 2.0)) * 0.85;
            pcol *= (1.0 - 0.52 * b_top * exp(-pow(d_bay / max(1.2 * s, 0.7), 2.0)));
        }
        if (d_bay < 0.7) {
            let bm = 1.0 - smoothstep(-0.6, 0.6, d_bay);
            let bv = clamp((py - bay.y) / max(bay.w, 1.0), 0.0, 1.0);
            var bay_c_col = srgb_to_aces_hdr(vec3<f32>(0.0314, 0.0392, 0.0549)); // #080a0e
            // Inner top/left cast shadow from upper fascia overhang
            let in_top_sh = 1.0 - 0.68 * exp(-max(py - bay.y, 0.0) / max(5.5 * s, 1.0));
            let in_left_sh = 1.0 - 0.42 * exp(-max(px - bay.x, 0.0) / max(4.5 * s, 1.0));
            bay_c_col *= in_top_sh * in_left_sh * (0.94 + 0.14 * bv);
            pcol = mix(pcol, bay_c_col, bm);
        }
    }

    // 10. Machined 24k Gold PHONES 1/4-inch Stereo Jack
    let pj = u_fp.phones_jack;
    let dpj = length(vec2<f32>(px - pj.x, py - pj.y));
    let jr = pj.z;
    if (jr > 2.0 && dpj < jr + 3.5 * s) {
        let p_j = vec2<f32>(px - pj.x, py - pj.y);
        let jv = clamp(0.5 + (p_j.y + p_j.x * 0.35) / max(jr * 2.0, 1.0), 0.0, 1.0);
        // Dark mounting collar recess
        let collar_m = 1.0 - smoothstep(jr + 1.4 * s, jr + 2.4 * s, dpj);
        pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.014, 0.014, 0.018)), collar_m);
        // Stepped concentric specular 24k gold bezel ring (#f6e29c -> #8c641e)
        let ring_m = 1.0 - smoothstep(jr - 0.5, jr + 0.5, dpj);
        let g_hi = srgb_to_aces_hdr(vec3<f32>(0.965, 0.886, 0.612));
        let g_mid = srgb_to_aces_hdr(vec3<f32>(0.800, 0.620, 0.290));
        let g_lo = srgb_to_aces_hdr(vec3<f32>(0.549, 0.392, 0.118));
        var gold_c = mix(g_hi, g_mid, smoothstep(0.0, 0.52, jv));
        gold_c = mix(gold_c, g_lo, smoothstep(0.58, 1.0, jv));
        // Stepped machined bevel ring groove
        let step_g = exp(-pow((dpj - jr * 0.72) / max(0.55 * s, 0.45), 2.0));
        gold_c *= (1.0 - 0.38 * step_g);
        gold_c += vec3<f32>(0.40, 0.34, 0.18) * exp(-pow((dpj - jr * 0.58) / max(0.55 * s, 0.45), 2.0)) * (1.0 - jv);
        pcol = mix(pcol, gold_c, ring_m);
        // Deep pitch-black circular 6.35mm bore with subtle internal lip shadow
        let bore_r = jr * 0.52;
        let bore_m = 1.0 - smoothstep(bore_r - 0.5, bore_r + 0.5, dpj);
        let bore_c = srgb_to_aces_hdr(vec3<f32>(0.005, 0.005, 0.008));
        pcol = mix(pcol, bore_c, bore_m);
    }
    let ph_txt = sample_silk_slot(px, py, u_fp.silk_rects[7], 7);
    pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.62, 0.66, 0.73)), ph_txt * 0.90);

    // 11. 18 Sculpted 2.5D Concave Tactile Pushbuttons + Inset Translucent Acrylic LED Slits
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

        // Early bounding box reject (covers LED slit above button too)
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
                // Soft localized acrylic halo onto bezel & downward onto button top chamfer
                let dx_l = (px - lx) / max(lw * 0.9, 1.0);
                let dy_l = (py - ly) / max(lh * 2.8, 1.0);
                pcol += led_col * exp(-(dx_l * dx_l * 1.1 + dy_l * dy_l * 0.9)) * 0.34;
            }
            if (d_lens < 1.4 * s) {
                let housing_m = 1.0 - smoothstep(0.4 * s, 1.1 * s, d_lens);
                pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.012, 0.014, 0.018)), housing_m);
                let lens_m = 1.0 - smoothstep(-0.45, 0.45, d_lens);
                if (is_lit) {
                    let core = exp(-pow((py - ly) / max(lh * 0.32, 0.4), 2.0));
                    let c_on = mix(led_col * 1.65, vec3<f32>(2.4, 2.35, 2.25), core * 0.52);
                    pcol = mix(pcol, c_on, lens_m);
                } else {
                    // Authentic unlit dark ruby/emerald/amber smoked acrylic lens
                    let c_off = srgb_to_aces_hdr(max(led_col * 0.16, vec3<f32>(0.04, 0.02, 0.02)));
                    pcol = mix(pcol, c_off, lens_m);
                }
            }
        }

        // 0.8 mm dark recessed gap channel + subtle drop shadow behind button cap
        let d_btn = sd_round_box(vec2<f32>(px - b_cx, py - b_cy), vec2<f32>(b_hw, b_hh), 1.8 * s);
        if (d_btn < 2.2 * s) {
            if (d_btn > -0.5) {
                let well_m = 1.0 - smoothstep(0.2 * s, 1.5 * s, d_btn);
                pcol = mix(pcol, srgb_to_aces_hdr(vec3<f32>(0.010, 0.011, 0.015)), well_m * 0.92);
            }
            if (d_btn < 0.7) {
                let bm = 1.0 - smoothstep(-0.55, 0.55, d_btn);
                let bu = clamp((px - b.x) / max(b.z - b.x, 1.0), 0.0, 1.0);
                let bv = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);

                // Concave finger-dish 2.5D normal shading across button top surface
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
                let grad_v = mix(1.22, 0.74, bv);
                var bc = cap_base * grad_v * ndl_b;

                // Subtle colored spill onto button top edge from lit tally LED above
                if (is_lit) {
                    bc += led_col * exp(-bv * 4.5) * 0.26 * exp(-pow((bu - 0.5) * 2.2, 2.0));
                }
                // Crisp top chamfer specular rim & bottom shadow lip
                bc += vec3<f32>(0.28, 0.31, 0.37) * exp(-pow(bv * 18.0 * max(s, 0.6), 2.0)) * 0.58;
                bc *= (1.0 - 0.42 * smoothstep(0.88, 1.0, bv));
                if (is_hov) {
                    bc += vec3<f32>(0.24, 0.18, 0.08) * exp(-pow((d_btn + 0.6) / 0.8, 2.0));
                }

                // Crisp 1:1 button silkscreen typography
                let txt_m = sample_silk_slot(px, py, u_fp.silk_rects[10 + bi], 10 + bi);
                let ink = select(
                    srgb_to_aces_hdr(vec3<f32>(0.76, 0.80, 0.86)),
                    srgb_to_aces_hdr(vec3<f32>(0.97, 0.98, 1.00)),
                    is_lit || is_hov,
                );
                bc = mix(bc, ink, txt_m * 0.96);
                pcol = mix(pcol, bc, bm);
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

    // Knob labels & -∞ / 0dB radial markings
    let k_ink = srgb_to_aces_hdr(vec3<f32>(0.68, 0.72, 0.79));
    pcol = mix(pcol, k_ink, sample_silk_slot(px, py, u_fp.silk_rects[4], 4) * 0.92);
    pcol = mix(pcol, k_ink, sample_silk_slot(px, py, u_fp.silk_rects[5], 5) * 0.85);
    pcol = mix(pcol, k_ink, sample_silk_slot(px, py, u_fp.silk_rects[6], 6) * 0.85);
    pcol = mix(pcol, k_ink, sample_silk_slot(px, py, u_fp.silk_rects[8], 8) * 0.90);
    pcol = mix(pcol, k_ink, sample_silk_slot(px, py, u_fp.silk_rects[9], 9) * 0.90);

    col = mix(col, pcol, fp_mask);
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
