// Bespoke Photorealistic 2.5D Light-Transport Shader: 1989 Sony SEQ-333ES Computer Equalizer
// Gloss-lacquered Santos Rosewood side cheeks, brushed black-anodized Gibraltar aluminum fascia,
// 3 Lanczos-3 mipmapped metallic decals (shared SONY + ES + SEQ-333ES champagne-gold silkscreen),
// wide beveled Dual 10+10 VFD cavity with 4-zone bounce radiosity, gold 1/4" MIC jack, twin
// diamond-knurled trim knobs, sculpted 4-way cursor pad, and 22 tactile backlit ES switches.

struct SonySeq333Uniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    fascia_rect: vec4<f32>,
    vfd_bezel_rect: vec4<f32>,
    vfd_rect: vec4<f32>,
    cheek_and_scale: vec4<f32>,
    sony_emblem_rect: vec4<f32>,
    es_badge_rect: vec4<f32>,
    model_decal_rect: vec4<f32>,
    mic_jack: vec4<f32>,
    cursor_pad: vec4<f32>,
    optics_and_hover: vec4<f32>,
    knobs: array<vec4<f32>, 2>,
    buttons: array<vec4<f32>, 22>,
    btn_states: array<vec4<f32>, 22>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SonySeq333Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_sony: texture_2d<f32>;
@group(0) @binding(6) var t_decal_es: texture_2d<f32>;
@group(0) @binding(7) var t_decal_model: texture_2d<f32>;
@group(0) @binding(8) var s_mat: sampler;
@group(0) @binding(9) var t_mat_wood: texture_2d<f32>;
@group(0) @binding(10) var t_mat_al_black: texture_2d<f32>;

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

fn srgb_to_aces_hdr(c: vec3<f32>) -> vec3<f32> {
    return vec3<f32>(
        aces_inv_ch(srgb_ch_to_lin(c.r)),
        aces_inv_ch(srgb_ch_to_lin(c.g)),
        aces_inv_ch(srgb_ch_to_lin(c.b)),
    );
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(123.34, 456.21));
    p += dot(p, p + vec2<f32>(45.32));
    return fract(p.x * p.y);
}

fn value_noise(p: vec2<f32>) -> f32 {
    let i = floor(p); let f = fract(p);
    let u = f * f * (vec2<f32>(3.0) - 2.0 * f);
    return mix(
        mix(hash21(i), hash21(i + vec2<f32>(1.0, 0.0)), u.x),
        mix(hash21(i + vec2<f32>(0.0, 1.0)), hash21(i + vec2<f32>(1.0, 1.0)), u.x),
        u.y,
    );
}

fn fbm4(p_in: vec2<f32>) -> f32 {
    var p = p_in; var val = 0.0; var amp = 0.5;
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
    let ndh = max(dot(n, h), 0.0); let ndl = max(dot(n, l), 0.0);
    let a = max(rough * rough, 0.002); let a2 = a * a;
    let denom = ndh * ndh * (a2 - 1.0) + 1.0;
    return (a2 / max(PI * denom * denom, 1.0e-5)) * ndl;
}

fn sample_display_crisp(px: f32, py: f32, rect: vec4<f32>) -> vec3<f32> {
    let dims = textureDimensions(t_disp);
    let lx = px - rect.x; let ly = py - rect.y;
    let rw = max(rect.z, 1.0); let rh = max(rect.w, 1.0);
    if (abs(rw - f32(dims.x)) < 1.5 && abs(rh - f32(dims.y)) < 1.5) {
        let tx = clamp(i32(floor(lx)), 0, i32(dims.x) - 1);
        let ty = clamp(i32(floor(ly)), 0, i32(dims.y) - 1);
        return max(textureLoad(t_disp, vec2<i32>(tx, ty), 0).rgb, vec3<f32>(0.0));
    }
    return max(textureSampleLevel(t_disp, s_lin, vec2<f32>(clamp(lx / rw, 0.0, 1.0), clamp(ly / rh, 0.0, 1.0)), 0.0).rgb, vec3<f32>(0.0));
}

fn sample_deck_silk(px: f32, py: f32, deck: vec4<f32>) -> f32 {
    let dims = textureDimensions(t_silk);
    let ix = i32(floor(px - deck.x)); let iy = i32(floor(py - deck.y));
    if (ix < 0 || ix >= i32(dims.x) || iy < 0 || iy >= i32(dims.y)) { return 0.0; }
    return clamp(textureLoad(t_silk, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn snap_decal_rect(rect: vec4<f32>, tex: texture_2d<f32>) -> vec4<f32> {
    if (rect.z <= 1.0 || rect.w <= 1.0) { return vec4<f32>(0.0); }
    let dims = textureDimensions(tex);
    let dh = max(round(rect.w), 1.0);
    return vec4<f32>(round(rect.x), round(rect.y), max(dh * f32(dims.x) / max(f32(dims.y), 1.0), 1.0), dh);
}

fn decal_uv(px: f32, py: f32, sr: vec4<f32>) -> vec2<f32> {
    return vec2<f32>((px - sr.x) / max(sr.z, 1.0), (py - sr.y) / max(sr.w, 1.0));
}

fn blend_decal(base_col: vec3<f32>, px: f32, py: f32, sr: vec4<f32>, s_pm: vec4<f32>, sh_a: f32, cast_ao: bool) -> vec3<f32> {
    if (sr.z <= 1.0 || sr.w <= 1.0) { return base_col; }
    var col = base_col;
    if (cast_ao) {
        let su = (px - sr.x) / sr.z; let sv = (py - 1.5 - sr.y) / sr.w;
        if (su >= 0.0 && su <= 1.0 && sv >= 0.0 && sv <= 1.0) { col *= (1.0 - clamp(sh_a * 0.45, 0.0, 0.62)); }
    }
    let u = (px - sr.x) / sr.z; let v = (py - sr.y) / sr.w;
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.88));
        let hdr_rgb = clamp(vec3<f32>(aces_inv_ch(lin_rgb.r), aces_inv_ch(lin_rgb.g), aces_inv_ch(lin_rgb.b)), vec3<f32>(0.0), vec3<f32>(0.98));
        col = col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return min(col, vec3<f32>(0.98));
}

fn sample_cavity_radiance(u_norm: f32) -> vec3<f32> {
    let z = clamp(u_norm, 0.0, 1.0) * 3.0;
    let i0 = u32(floor(z)); let i1 = min(i0 + 1u, 3u);
    let c0 = u_fp.cavity_radiance[i0]; let c1 = u_fp.cavity_radiance[i1];
    return mix(c0.rgb * c0.w, c1.rgb * c1.w, fract(z));
}

fn shade_santos_rosewood(px: f32, py: f32, cx0: f32, cy0: f32, cw: f32, ch: f32, is_left: bool, wtex: vec4<f32>, wgrad: vec2<f32>) -> vec3<f32> {
    let u = clamp((px - cx0) / max(cw, 1.0), 0.0, 1.0);
    let v = clamp((py - cy0) / max(ch, 1.0), 0.0, 1.0);
    let seed = select(47.3, 19.1, is_left);
    let figure = clamp(fbm4(vec2<f32>(u * 2.8 + seed, v * 3.1)) * 0.65 + value_noise(vec2<f32>(px * 0.14 + seed * 3.0, py * 0.024)) * 0.35, 0.0, 1.0);
    let pore_ao = mix(0.42, 1.08, smoothstep(0.08, 0.88, wtex.a));
    let proc_al = mix(srgb_to_aces_hdr(vec3<f32>(0.310, 0.128, 0.076)), srgb_to_aces_hdr(vec3<f32>(0.518, 0.235, 0.133)), smoothstep(0.24, 0.72, figure));
    let tile_al = clamp(wtex.rgb * 1.48, vec3<f32>(0.008, 0.002, 0.001), vec3<f32>(0.42, 0.16, 0.08));
    let albedo = mix(proc_al, tile_al, 0.84) * pore_ao;
    let t_outer = select(u, 1.0 - u, is_left);
    let nx = (u - 0.5) * 1.45 + select(0.45, -0.45, is_left) * pow(t_outer, 2.2) + select(-0.42, 0.42, is_left) * pow(1.0 - t_outer, 4.0);
    let ny = -smoothstep(0.018, 0.0, v) * 0.65 + smoothstep(0.982, 1.0, v) * 0.65;
    let n_coat = normalize(vec3<f32>(nx, ny, 0.88));
    let n_sub = normalize(n_coat + vec3<f32>(-wgrad.x * 1.65, -wgrad.y * 1.65, 0.0));
    let v_dir = vec3<f32>(0.0, 0.0, 1.0);
    let l_key = normalize(vec3<f32>(-0.24, -0.52, 0.82));
    let l_fill = normalize(vec3<f32>(0.55, -0.18, 0.81));
    let diff = 0.24 + 0.72 * max(dot(n_sub, l_key), 0.0) + 0.16 * max(dot(n_sub, l_fill), 0.0);
    let fres = 0.04 + 0.96 * pow(1.0 - max(n_coat.z, 0.0), 4.0);
    let spec = ggx_spec(n_sub, v_dir, l_key, 0.26) * 0.26
        + ggx_spec(n_coat, v_dir, l_key, 0.085) * (0.22 + 0.50 * fres) * 0.58
        + exp(-pow((t_outer - 0.68) * 5.2, 2.0)) * (0.14 + 0.18 * (1.0 - v)) * 0.22;
    var col = albedo * diff + vec3<f32>(1.0, 0.90, 0.78) * spec;
    col *= (1.0 - 0.48 * pow(1.0 - t_outer, 6.0)) * (1.0 - 0.34 * pow(t_outer, 5.0));
    col += vec3<f32>(0.85, 0.66, 0.48) * exp(-pow((py - cy0) / 1.1, 2.0)) * 0.18;
    col *= (1.0 - 0.45 * smoothstep(ch - 2.0, ch, py - cy0));
    return min(col, vec3<f32>(0.98));
}

// Brushed black-anodized Gibraltar aluminum with bounded horizontal micro-groove Blinn-Phong (zero speckles).
fn shade_black_al(px: f32, py: f32, rect: vec4<f32>, al_tex: vec4<f32>, al_grad: vec2<f32>) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_aces_hdr(vec3<f32>(0.072, 0.082, 0.104));
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let tile_ratio = clamp(al_lum / 0.0162, 0.68, 1.38);
    let groove_ao = 0.90 + 0.20 * al_tex.a;
    let r3 = value_noise(vec2<f32>(px * 0.0025 + 4.2, py * 0.16));
    let scratch = (tile_ratio - 1.0) * 0.36 + (r3 - 0.5) * 0.026;
    let softbox = 0.80 + 0.32 * exp(-pow((v - 0.18) * 2.1, 2.0)) + 0.10 * exp(-pow((u - 0.38) * 2.0, 2.0)) - 0.20 * pow(v, 1.85);
    var col = base * (softbox * (1.0 + scratch) * groove_ao);
    let n_al = normalize(vec3<f32>(-al_grad.x * 0.22, -al_grad.y * 1.35, 1.0));
    let ndh = max(dot(n_al, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0);
    col += vec3<f32>(0.011, 0.013, 0.017) * min(pow(ndh, 24.0), 0.65) * smoothstep(0.90, 0.05, v);
    let edge = smoothstep(2.8, 0.0, py - rect.y) + smoothstep(2.8, 0.0, rect.y + rect.w - py) * 0.42;
    col += vec3<f32>(0.07, 0.075, 0.088) * edge * 0.32;
    return min(col, vec3<f32>(0.90));
}

fn shade_mic_jack(base_col: vec3<f32>, px: f32, py: f32, mj: vec4<f32>, s: f32) -> vec3<f32> {
    var col = base_col;
    let p = vec2<f32>(px - mj.x, py - mj.y);
    let d = length(p);
    let r = mj.z;
    if (d > r + 6.0 * s) { return col; }
    let ang = atan2(p.y, p.x);
    let hex_d = d * max(abs(cos(ang - round(ang / (PI / 3.0)) * (PI / 3.0))), 0.5);
    let nut_m = 1.0 - smoothstep(-0.5, 0.5, hex_d - r * 0.94);
    let gold_hi = srgb_to_aces_hdr(vec3<f32>(0.84, 0.68, 0.34));
    let gold_lo = srgb_to_aces_hdr(vec3<f32>(0.36, 0.27, 0.12));
    let l_dir = normalize(vec2<f32>(-0.55, -0.83));
    let rim_lit = clamp(dot(normalize(p + vec2<f32>(1.0e-4)), l_dir) * 0.5 + 0.5, 0.0, 1.0);
    col *= (1.0 - 0.55 * (1.0 - smoothstep(r * 0.85, r + 4.5 * s, d)));
    if (nut_m > 0.01) {
        let nut_c = mix(gold_lo, gold_hi, 0.28 + 0.62 * rim_lit);
        col = mix(col, nut_c, nut_m);
    }
    let sleeve_m = 1.0 - smoothstep(-0.5, 0.5, d - r * 0.72);
    let ring = exp(-pow((d - r * 0.64) / max(0.9 * s, 0.6), 2.0));
    col = mix(col, mix(gold_lo * 0.85, gold_hi * 1.15, rim_lit) + vec3<f32>(0.25, 0.20, 0.08) * ring, sleeve_m);
    let bore_m = 1.0 - smoothstep(-0.5, 0.5, d - r * 0.42);
    col = mix(col, vec3<f32>(0.002, 0.002, 0.003), bore_m);
    if (mj.w > 0.5) {
        let halo = exp(-pow((d - r * 0.58) / max(3.2 * s, 1.2), 2.0)) * 0.28;
        col += vec3<f32>(0.20, 0.92, 0.88) * halo;
    }
    return min(col, vec3<f32>(0.98));
}

fn shade_mini_knob(base_col: vec3<f32>, px: f32, py: f32, k: vec4<f32>, s: f32, is_hov: bool) -> vec3<f32> {
    var col = base_col;
    let p = vec2<f32>(px - k.x, py - k.y);
    let d = length(p); let r = k.z;
    if (d > r + 11.0 * s) { return col; }
    let start_a = -1.25 * PI; let span_a = 1.50 * PI;
    let val_ang = start_a + clamp(k.w, 0.0, 1.0) * span_a;
    let ang_top = atan2(p.x, -p.y);
    if (d >= r + 2.2 * s && d <= r + 7.2 * s && abs(ang_top) <= 0.77 * PI) {
        let idx_f = ((ang_top - start_a) / span_a) * 10.0;
        let idx_i = clamp(i32(round(idx_f)), 0, 10);
        let da_px = abs(idx_f - f32(idx_i)) * (span_a / 10.0) * d;
        let is_maj = (idx_i % 5) == 0;
        let r_end = r + select(4.8, 6.8, is_maj) * s;
        let hw = select(0.55, 0.80, is_maj) * max(s * 0.45, 0.65);
        if (d <= r_end + 0.8 && da_px < hw + 0.8) {
            let tm = (1.0 - smoothstep(-0.5, 0.5, da_px - hw)) * (1.0 - smoothstep(-0.5, 0.5, d - r_end));
            col = mix(col, srgb_to_aces_hdr(select(vec3<f32>(0.68, 0.64, 0.56), vec3<f32>(0.88, 0.82, 0.68), is_maj)), tm * 0.88);
        }
    }
    let sh_d = length(p - vec2<f32>(2.4, 3.8) * s) - r;
    col *= (1.0 - 0.62 * exp(-max(sh_d, 0.0) / max(3.6 * s, 1.0)) * smoothstep(7.0 * s, -r * 0.3, sh_d));
    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let face_r = max(r - 3.0 * s, 2.0);
        let ang_c = atan2(p.y, p.x);
        let knurl = cos(ang_c * 36.0) * 0.68 + cos(ang_c * 18.0 + (d - face_r) * 1.1) * 0.32;
        let rad = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
        let tang = vec2<f32>(-rad.y, rad.x);
        let n_s = normalize(vec3<f32>(rad * 0.78 + tang * (knurl * 0.36), 0.48));
        let l_k = normalize(vec3<f32>(-0.34, -0.56, 0.76));
        var kc = (srgb_to_aces_hdr(vec3<f32>(0.11, 0.12, 0.14)) * (0.24 + 0.76 * max(dot(n_s, l_k), 0.0)) + vec3<f32>(0.75, 0.78, 0.84) * ggx_spec(n_s, vec3<f32>(0.0, 0.0, 1.0), l_k, 0.28) * 0.55) * (0.58 + 0.42 * smoothstep(-0.6, 0.6, knurl));
        let face_m = 1.0 - smoothstep(-0.5, 0.5, d - face_r);
        if (face_m > 0.001) {
            let lobe = pow(abs(cos(2.0 * (ang_top + 0.68))), 2.0);
            var fc = mix(srgb_to_aces_hdr(vec3<f32>(0.09, 0.10, 0.12)), srgb_to_aces_hdr(vec3<f32>(0.24, 0.25, 0.28)), lobe) * (0.95 + 0.05 * sin(d * 1.9));
            let dir = vec2<f32>(sin(val_ang), -cos(val_ang));
            let along = dot(p, dir); let side = abs(dot(p, vec2<f32>(dir.y, -dir.x)));
            if (along >= face_r * 0.22 && along <= face_r * 0.92 && side < max(0.75, 0.75 * s) + 0.8) {
                fc = mix(fc, srgb_to_aces_hdr(vec3<f32>(0.94, 0.84, 0.62)), 1.0 - smoothstep(-0.5, 0.5, side - max(0.75, 0.75 * s)));
            }
            kc = mix(kc, fc, face_m);
        }
        if (is_hov) { kc = mix(kc, vec3<f32>(0.30, 0.92, 0.88), exp(-pow((d - r + 0.6) / 0.9, 2.0)) * 0.65); }
        col = mix(col, min(kc, vec3<f32>(0.98)), body_m);
    }
    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let px = in.pos.x; let py = in.pos.y;
    let s = max(u_fp.cheek_and_scale.z, 0.4);
    let deck = u_fp.deck_rect;

    // Unconditional material and Lanczos-3 decal fetches in uniform control flow.
    let mat_scale = max(s, 0.75);
    let wood_uv_l = vec2<f32>(px - deck.x, py - deck.y) / (256.0 * mat_scale);
    let wood_tex_l = textureSampleBias(t_mat_wood, s_mat, wood_uv_l, -0.25);
    let wood_grad_l = vec2<f32>(dpdx(wood_tex_l.a), dpdy(wood_tex_l.a));
    let wood_tex_r = textureSampleBias(t_mat_wood, s_mat, wood_uv_l + vec2<f32>(0.37, 0.61), -0.25);
    let wood_grad_r = vec2<f32>(dpdx(wood_tex_r.a), dpdy(wood_tex_r.a));
    let al_tex = textureSampleBias(t_mat_al_black, s_mat, vec2<f32>(px, py) / (320.0 * mat_scale), -0.25);
    let al_grad = vec2<f32>(dpdx(al_tex.a), dpdy(al_tex.a));

    let sr_sony = snap_decal_rect(u_fp.sony_emblem_rect, t_decal_sony);
    let sr_es = snap_decal_rect(u_fp.es_badge_rect, t_decal_es);
    let sr_mod = snap_decal_rect(u_fp.model_decal_rect, t_decal_model);
    let smp_sony = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py, sr_sony), -0.45);
    let smp_sony_sh = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py - 1.5, sr_sony), -0.45).a;
    let smp_es = textureSampleBias(t_decal_es, s_decal, decal_uv(px, py, sr_es), -0.45);
    let smp_es_sh = textureSampleBias(t_decal_es, s_decal, decal_uv(px, py - 1.5, sr_es), -0.45).a;
    let smp_mod = textureSampleBias(t_decal_model, s_decal, decal_uv(px, py, sr_mod), -0.45);

    if (u_fp.canvas_and_mode.w < 0.5) {
        return vec4<f32>(clamp(sample_display_crisp(px, py, vec4<f32>(0.0, 0.0, vp_w, vp_h)), vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
    }

    // 1. Acoustic vertical-ribbed studio backdrop
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.024, 0.026, 0.034));
    let rib = 0.88 + 0.14 * cos((px / clamp(18.0 * s, 12.0, 30.0)) * TAU);
    let vig = 1.0 - 0.36 * pow(length(vec2<f32>((px / vp_w - 0.5) * 1.15, py / vp_h - 0.52)), 1.7);
    var col = bg_base * rib * clamp(vig, 0.45, 1.05);

    let d_deck = sd_round_box(vec2<f32>(px - (deck.x + deck.z * 0.5), py - (deck.y + deck.w * 0.5)), deck.zw * 0.5, 4.0 * s);
    let sh_d = sd_round_box(vec2<f32>(px - (deck.x + deck.z * 0.5), py - (deck.y + deck.w * 0.5 + 16.0 * s)), deck.zw * 0.5 + vec2<f32>(8.0 * s, 4.0 * s), 12.0 * s);
    col *= (1.0 - 0.72 * exp(-max(sh_d, 0.0) / max(32.0 * s, 8.0)) * smoothstep(-2.0, 22.0 * s, sh_d + 2.0));
    if (d_deck > 0.6) { return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0); }

    let rx = u_fp.fascia_rect.x;
    let ry = u_fp.fascia_rect.y;
    let rw = u_fp.fascia_rect.z;
    let rh = u_fp.fascia_rect.w;
    let cheek_w = u_fp.cheek_and_scale.x;
    let seam_w = u_fp.cheek_and_scale.y;
    let h_rule = floor(u_fp.cheek_and_scale.w) + 0.5;
    let hover_btn = i32(round(u_fp.cursor_pad.w));
    let hover_knob = i32(round(u_fp.optics_and_hover.w));

    // 2. Santos Rosewood side cheeks + shadow seams + brushed black-anodized fascia
    let deck_m = 1.0 - smoothstep(-0.5, 0.5, d_deck);
    var chassis = vec3<f32>(0.008, 0.009, 0.012);
    if (px < deck.x + cheek_w) {
        chassis = shade_santos_rosewood(px, py, deck.x, deck.y, cheek_w, deck.w, true, wood_tex_l, wood_grad_l);
    } else if (px >= deck.x + deck.z - cheek_w) {
        chassis = shade_santos_rosewood(px, py, deck.x + deck.z - cheek_w, deck.y, cheek_w, deck.w, false, wood_tex_r, wood_grad_r);
    } else if (px >= rx && px <= rx + rw && py >= ry && py <= ry + rh) {
        chassis = shade_black_al(px, py, u_fp.fascia_rect, al_tex, al_grad);
        if (px > rx + 12.0 * s && px < rx + rw - 12.0 * s && abs(py - h_rule) < 1.2) {
            let line = exp(-pow((py - h_rule) / 0.55, 2.0));
            chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.014, 0.016, 0.020)), line * 0.85);
            chassis += vec3<f32>(0.055, 0.050, 0.042) * exp(-pow((py - h_rule - 1.0) / 0.55, 2.0)) * 0.30;
        }
        // Subtle vertical bay divider grooves flanking center VFD
        for (var bi = 0; bi < 2; bi = bi + 1) {
            let sx = select(u_fp.vfd_bezel_rect.x - 4.0 * s, u_fp.vfd_bezel_rect.x + u_fp.vfd_bezel_rect.z + 6.0 * s, bi == 1);
            if (py > h_rule + 6.0 * s && py < ry + rh - 10.0 * s && abs(px - sx) < 1.2) {
                chassis *= (1.0 - 0.55 * exp(-pow((px - sx) / 0.6, 2.0)));
            }
        }
        // Subtle sculpted dish backing for 4-way cursor pad
        let cd = length(vec2<f32>(px - u_fp.cursor_pad.x, py - u_fp.cursor_pad.y));
        if (cd < u_fp.cursor_pad.z + 2.0) {
            let dm = 1.0 - smoothstep(-0.5, 0.5, cd - u_fp.cursor_pad.z);
            chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.048, 0.054, 0.064)), dm * 0.88);
            chassis += vec3<f32>(0.04, 0.045, 0.052) * exp(-pow((cd - u_fp.cursor_pad.z) / 0.75, 2.0));
        }
    } else if (px >= deck.x + cheek_w && px < rx) {
        chassis = vec3<f32>(0.004, 0.004, 0.006) * (0.6 + 0.4 * (px - (deck.x + cheek_w)) / max(seam_w, 1.0));
    }

    // 3. Recessed Dual 10+10 VFD cavity with chamfered bezel & 4-zone live bounce radiosity
    let bz = u_fp.vfd_bezel_rect; let vr = u_fp.vfd_rect;
    let d_bz = sd_round_box(vec2<f32>(px - (bz.x + bz.z * 0.5), py - (bz.y + bz.w * 0.5)), bz.zw * 0.5, 5.0 * s);
    let d_vr = sd_round_box(vec2<f32>(px - (vr.x + vr.z * 0.5), py - (vr.y + vr.w * 0.5)), vr.zw * 0.5, 3.0 * s);
    if (d_bz < 6.0 * s) {
        let u_bz = clamp((px - bz.x) / max(bz.z, 1.0), 0.0, 1.0);
        let rad = sample_cavity_radiance(u_bz);
        let outside_ao = exp(-max(d_bz, 0.0) / max(3.5 * s, 1.0));
        chassis += rad * outside_ao * 0.14 * step(0.0, d_bz);
        if (d_bz <= 0.6 && d_vr > 0.0) {
            let rim_c = srgb_to_aces_hdr(vec3<f32>(0.026, 0.030, 0.036));
            let top_hit = exp(-pow((py - bz.y) / max(3.0 * s, 1.0), 2.0));
            let bot_hit = exp(-pow((bz.y + bz.w - py) / max(3.0 * s, 1.0), 2.0));
            let cham = exp(-pow((d_vr - 1.2) / 0.9, 2.0));
            var wall = rim_c * (0.65 + 0.50 * bot_hit + 0.15 * top_hit);
            wall += rad * (0.28 + 0.55 * (top_hit + bot_hit) + 0.45 * cham);
            wall += vec3<f32>(0.09, 0.095, 0.11) * exp(-pow((d_bz + 0.8) / 0.75, 2.0)) * 0.55;
            chassis = mix(chassis, min(wall, vec3<f32>(1.20)), 1.0 - smoothstep(-0.5, 0.5, d_bz));
        }
        if (d_vr <= 0.5) {
            chassis = mix(chassis, sample_display_crisp(px, py, vr), 1.0 - smoothstep(-0.5, 0.5, d_vr));
        }
    }

    // 4. Shared SONY + ES gold ingot + SEQ-333ES model silkscreen decals
    chassis = blend_decal(chassis, px, py, sr_sony, smp_sony, smp_sony_sh, true);
    chassis = blend_decal(chassis, px, py, sr_es, smp_es, smp_es_sh, true);
    chassis = blend_decal(chassis, px, py, sr_mod, smp_mod, 0.0, false);

    // 5. Gold-sleeved 1/4" MIC calibration jack + twin mini trim knobs
    chassis = shade_mic_jack(chassis, px, py, u_fp.mic_jack, s);
    for (var ki = 0; ki < 2; ki = ki + 1) {
        chassis = shade_mini_knob(chassis, px, py, u_fp.knobs[ki], s, hover_knob == ki);
    }

    // 6. 22 Tactile ES switches + emerald power bar above POWER + LED lenses
    let p0 = u_fp.buttons[0];
    let p_led_d = sd_round_box(vec2<f32>(px - (p0.x + p0.z) * 0.5, py - (p0.y - 6.5 * s)), vec2<f32>(9.0 * s, 1.8 * s), 0.8 * s);
    if (p_led_d < 7.0 * s) {
        let em = vec3<f32>(0.18, 0.96, 0.58);
        chassis += em * exp(-max(p_led_d, 0.0) / max(3.2 * s, 1.0)) * 0.36;
        chassis = mix(chassis, em * 1.65, 1.0 - smoothstep(-0.5, 0.5, p_led_d));
    }
    for (var bi = 0; bi < 22; bi = bi + 1) {
        let b = u_fp.buttons[bi];
        let bs = (b.zw - b.xy);
        let bc = (b.xy + b.zw) * 0.5;
        let db = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bs * 0.5, 2.0 * s);
        if (db < 3.0 * s) {
            let st = u_fp.btn_states[bi];
            let lit = clamp(st.x, 0.0, 1.0);
            let led_rgb = st.yzw;
            let bm = 1.0 - smoothstep(-0.5, 0.5, db);
            let ly_n = clamp((py - b.y) / max(bs.y, 1.0), 0.0, 1.0);
            var cap = mix(srgb_to_aces_hdr(vec3<f32>(0.105, 0.114, 0.132)), srgb_to_aces_hdr(vec3<f32>(0.068, 0.075, 0.088)), ly_n);
            if (bi == 0) {
                let gold_rim = exp(-pow((db + 1.0 * s) / max(0.8 * s, 0.55), 2.0));
                cap = mix(cap, srgb_to_aces_hdr(vec3<f32>(0.82, 0.66, 0.34)), gold_rim * 0.85);
            } else {
                let top_bevel = exp(-pow((py - b.y - 1.0) / max(0.75 * s, 0.5), 2.0));
                cap += vec3<f32>(0.045, 0.048, 0.056) * top_bevel;
            }
            if (hover_btn == bi) { cap += vec3<f32>(0.055, 0.062, 0.072); }
            // Recessed top-bar LED lens on active/indicator switches (skip pure cursor keys 10..13)
            if (bi != 0 && (bi < 10 || bi > 13)) {
                let ld = sd_round_box(vec2<f32>(px - bc.x, py - (b.y + 3.0 * s)), vec2<f32>(min(bs.x * 0.22, 8.5 * s), 1.0 * s), 0.45 * s);
                let l_col = select(vec3<f32>(0.022, 0.025, 0.030), led_rgb * (1.20 + 0.30 * lit), lit > 0.05);
                cap = mix(cap, l_col, 1.0 - smoothstep(-0.5, 0.5, ld));
                if (lit > 0.05 && ld > 0.0 && ld < 3.6 * s) {
                    cap += led_rgb * exp(-ld / max(1.45 * s, 0.65)) * 0.16 * lit;
                }
                if (bi == 6 && lit > 0.5) {
                    cap += led_rgb * 0.14;
                }
            }
            let well = 1.0 - smoothstep(-0.5, 0.5, db - 1.3 * s);
            chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.010, 0.012, 0.015)), well * 0.85);
            chassis = mix(chassis, min(cap, vec3<f32>(1.45)), bm);
        }
    }

    // 7. 1:1 native-DPI DeckSilkscreenBuffer legends (warm Sony ES champagne-white ink)
    let silk_a = sample_deck_silk(px, py, deck);
    if (silk_a > 0.01) {
        let ink_hdr = srgb_to_aces_hdr(vec3<f32>(0.88, 0.85, 0.78));
        chassis = mix(chassis, ink_hdr, silk_a * 0.92);
    }

    col = mix(col, chassis, deck_m);
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
