// Bespoke Photorealistic 2.5D Light-Transport Shader: 1993 Sony STR-D1011S Receiver
// Soft-radiused sculpted upper brow & recessed lower control ledge in satin charcoal
// brushed aluminum (non-ES, no wood cheeks), gold-ringed PHONES jack, 3 detented trim
// knobs (BASS / TREBLE / BALANCE), sculpted pill-bevel source row w/ amber-green pips,
// and large 96px machined MASTER VOLUME cylinder w/ spun-metal cone & red GaAsP pin-LED.

struct SonyStrD1011SUniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    vfd_bezel_rect: vec4<f32>,
    vfd_rect: vec4<f32>,
    seams_and_scale: vec4<f32>, // [brow_arch_y, ledge_y, left_split_x, right_split_x]
    sony_emblem_rect: vec4<f32>,
    model_decal_rect: vec4<f32>,
    phones_jack: vec4<f32>,
    hover_and_scale: vec4<f32>, // [hovered_btn, hovered_knob, unit_s, dimmer_gain]
    flags: vec4<f32>,           // [muted_01, dbfb_mode, pro_logic_on_01, selected_input]
    knobs: array<vec4<f32>, 4>,
    buttons: array<vec4<f32>, 34>,
    btn_states: array<vec4<f32>, 34>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SonyStrD1011SUniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_sony: texture_2d<f32>;
@group(0) @binding(6) var t_decal_model: texture_2d<f32>;
@group(0) @binding(7) var s_mat: sampler;
@group(0) @binding(8) var t_mat_al_black: texture_2d<f32>;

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

fn sq(x: f32) -> f32 { return x * x; }

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.96);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    return max((-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / max(2.0 * a, 1.0e-5), 0.0);
}

fn srgb_to_aces_hdr(c: vec3<f32>) -> vec3<f32> {
    return vec3<f32>(aces_inv_ch(srgb_ch_to_lin(c.r)), aces_inv_ch(srgb_ch_to_lin(c.g)), aces_inv_ch(srgb_ch_to_lin(c.b)));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn ggx_spec(n: vec3<f32>, v: vec3<f32>, l: vec3<f32>, rough: f32) -> f32 {
    let h = normalize(v + l);
    let a2 = max(rough * rough * rough * rough, 1.0e-4);
    let ndh = max(dot(n, h), 0.0);
    let denom = ndh * ndh * (a2 - 1.0) + 1.0;
    return a2 / max(PI * denom * denom, 1.0e-4);
}

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(127.1, 311.7));
    p += dot(p, p + vec2<f32>(34.23));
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
        if (su >= 0.0 && su <= 1.0 && sv >= 0.0 && sv <= 1.0) { col *= (1.0 - clamp(sh_a * 0.48, 0.0, 0.65)); }
    }
    let u = (px - sr.x) / sr.z; let v = (py - sr.y) / sr.w;
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.92));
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

// Sculpted 1993 Sony soft-radiused charcoal brushed-aluminum fascia with convex brow & lower ledge.
fn shade_d1011s_fascia(px: f32, py: f32, rect: vec4<f32>, al_tex: vec4<f32>, al_grad: vec2<f32>, s: f32) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let brow_y = u_fp.seams_and_scale.x;
    let ledge_y = u_fp.seams_and_scale.y;

    let base = srgb_to_aces_hdr(vec3<f32>(0.114, 0.118, 0.130));
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let tile_ratio = clamp(al_lum / 0.0162, 0.70, 1.35);
    let groove_ao = 0.88 + 0.24 * al_tex.a;
    let streak = (tile_ratio - 1.0) * 0.30 + (value_noise(vec2<f32>(px * 0.0024 + 5.7, py * 0.17)) - 0.5) * 0.026;

    // Soft-radiused convex upper brow curvature catchlight.
    let brow_curve = smoothstep(brow_y + 12.0 * s, rect.y, py);
    let brow_spec = exp(-sq((py - (rect.y + 14.0 * s)) / max(15.0 * s, 3.0))) * 0.22;
    let brow_shadow = exp(-sq((py - (brow_y + 3.0 * s)) / max(7.0 * s, 2.0))) * 0.34;

    // Sculpted recessed lower control ledge cove shadow and lip highlight.
    let in_ledge = smoothstep(ledge_y - 3.0 * s, ledge_y + 12.0 * s, py);
    let ledge_cove = exp(-sq((py - (ledge_y + 2.0 * s)) / max(6.5 * s, 2.0))) * 0.42;
    let ledge_lip = exp(-sq((py - (ledge_y - 2.0 * s)) / max(4.0 * s, 1.5))) * 0.24;

    let studio = 0.84 + 0.20 * exp(-sq((u - 0.46) * 1.9)) + 0.10 * exp(-sq((u - 0.88) * 2.5))
        + brow_curve * 0.12 + brow_spec - brow_shadow - in_ledge * 0.16 - ledge_cove + ledge_lip;
    var col = base * (studio * (1.0 + streak) * groove_ao);

    let n_al = normalize(vec3<f32>(-al_grad.x * 0.20, -al_grad.y * 1.45, 1.0));
    let ndh = max(dot(n_al, normalize(vec3<f32>(-0.16, -0.56, 1.80))), 0.0);
    col += vec3<f32>(0.014, 0.015, 0.018) * min(pow(ndh, 22.0), 0.48) * smoothstep(0.90, 0.05, v);

    let top_ch = smoothstep(6.0 * s, 0.0, py - rect.y);
    let bot_ch = smoothstep(5.0 * s, 0.0, rect.y + rect.w - py);
    let side_ch = smoothstep(5.0 * s, 0.0, px - rect.x) + smoothstep(5.0 * s, 0.0, rect.x + rect.z - px);
    col += vec3<f32>(0.072, 0.076, 0.086) * (top_ch * 0.42 + side_ch * 0.22) - vec3<f32>(0.018) * bot_ch * 0.28;
    return max(min(col, vec3<f32>(0.94)), vec3<f32>(0.0));
}

fn shade_phones_jack(base_col: vec3<f32>, px: f32, py: f32, pj: vec4<f32>, s: f32) -> vec3<f32> {
    let p = vec2<f32>(px - pj.x, py - pj.y);
    let d = length(p); let r = max(pj.z, 3.5);
    if (d > r + 5.0 * s) { return base_col; }
    var col = base_col * (1.0 - exp(-max(d - r, 0.0) / max(2.2 * s, 0.8)) * 0.56);
    if (d <= r) {
        let ang = atan2(p.y, p.x);
        let hex_f = abs(cos(ang * 3.0));
        let gold_ring = srgb_to_aces_hdr(vec3<f32>(0.82, 0.65, 0.30))
            * (0.68 + 0.38 * cos(ang + 1.0) + 0.08 * hex_f * smoothstep(r * 0.58, r * 0.72, d));
        let inner_sleeve = smoothstep(r * 0.44, r * 0.54, d);
        let bore = 1.0 - smoothstep(r * 0.32, r * 0.42, d);
        var jc = mix(srgb_to_aces_hdr(vec3<f32>(0.24, 0.20, 0.14)), gold_ring, inner_sleeve);
        jc = mix(jc, srgb_to_aces_hdr(vec3<f32>(0.010, 0.011, 0.013)), bore);
        col = mix(col, jc, 1.0 - smoothstep(r - 0.8, r + 0.4, d));
    }
    return min(col, vec3<f32>(0.98));
}

// Precision detented charcoal rotary trim knob (BASS / TREBLE / BALANCE).
fn shade_trim_knob(base_col: vec3<f32>, px: f32, py: f32, k: vec4<f32>, s: f32, is_hov: bool) -> vec3<f32> {
    let p = vec2<f32>(px - k.x, py - k.y);
    let d = length(p); let r = k.z;
    if (d > r + 9.0 * s) { return base_col; }
    var col = base_col;
    let start_a = -0.75 * PI; let span_a = 1.50 * PI;
    let val_ang = start_a + clamp(k.w, 0.0, 1.0) * span_a;
    let ang_top = atan2(p.x, -p.y);
    if (d >= r + 1.8 * s && d <= r + 6.0 * s && abs(ang_top) <= 0.77 * PI) {
        let idx_f = ((ang_top - start_a) / span_a) * 10.0;
        let idx_i = clamp(i32(round(idx_f)), 0, 10);
        let da_px = abs(idx_f - f32(idx_i)) * (span_a / 10.0) * d;
        let is_maj = (idx_i % 5) == 0;
        let r_end = r + select(4.0, 5.8, is_maj) * s;
        let hw = select(0.55, 0.85, is_maj) * max(s * 0.46, 0.65);
        if (d <= r_end + 0.8 && da_px < hw + 0.8) {
            let tm = (1.0 - smoothstep(-0.5, 0.5, da_px - hw)) * (1.0 - smoothstep(-0.5, 0.5, d - r_end));
            col = mix(col, srgb_to_aces_hdr(select(vec3<f32>(0.62, 0.66, 0.70), vec3<f32>(0.90, 0.94, 0.96), is_maj)), tm * 0.86);
        }
    }
    let sh_d = length(p - vec2<f32>(2.0, 3.4) * s) - r;
    col *= (1.0 - 0.60 * exp(-max(sh_d, 0.0) / max(3.4 * s, 1.0)) * smoothstep(6.0 * s, -r * 0.3, sh_d));
    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let face_r = max(r - 3.0 * s, 2.8);
        let ang_c = atan2(p.y, p.x);
        let knurl = cos(ang_c * 28.0) * 0.70 + cos(ang_c * 14.0) * 0.30;
        let rad = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
        let tang = vec2<f32>(-rad.y, rad.x);
        let n_s = normalize(vec3<f32>(rad * 0.76 + tang * (knurl * 0.28), 0.50));
        let l_k = normalize(vec3<f32>(-0.34, -0.56, 0.76));
        var kc = (srgb_to_aces_hdr(vec3<f32>(0.13, 0.14, 0.16)) * (0.28 + 0.72 * max(dot(n_s, l_k), 0.0))
            + vec3<f32>(0.76, 0.80, 0.86) * ggx_spec(n_s, vec3<f32>(0.0, 0.0, 1.0), l_k, 0.30) * 0.44)
            * (0.66 + 0.34 * smoothstep(-0.6, 0.6, knurl));
        let face_m = 1.0 - smoothstep(-0.5, 0.5, d - face_r);
        if (face_m > 0.001) {
            let lobe = pow(abs(cos(2.0 * (ang_top + 0.62))), 2.0);
            var fc = mix(srgb_to_aces_hdr(vec3<f32>(0.11, 0.12, 0.135)), srgb_to_aces_hdr(vec3<f32>(0.24, 0.255, 0.285)), lobe);
            let dir = vec2<f32>(sin(val_ang), -cos(val_ang));
            let along = dot(p, dir); let side = abs(dot(p, vec2<f32>(dir.y, -dir.x)));
            if (along >= face_r * 0.20 && along <= face_r * 0.90 && side < max(0.80, 0.85 * s) + 0.8) {
                fc = mix(fc, srgb_to_aces_hdr(vec3<f32>(0.88, 0.94, 0.92)), 1.0 - smoothstep(-0.5, 0.5, side - max(0.80, 0.85 * s)));
            }
            kc = mix(kc, fc, face_m);
        }
        if (is_hov) { kc = mix(kc, vec3<f32>(0.20, 0.96, 0.82), exp(-sq((d - r + 0.6) / 0.9)) * 0.60); }
        col = mix(col, min(kc, vec3<f32>(0.98)), body_m);
    }
    return col;
}

// Large 96px machined dark-charcoal MASTER VOLUME cylinder w/ spun-metal anisotropy cone & red GaAsP pin-LED.
fn shade_motor_volume(base_col: vec3<f32>, px: f32, py: f32, k: vec4<f32>, s: f32, is_hov: bool) -> vec3<f32> {
    let p = vec2<f32>(px - k.x, py - k.y);
    let r = k.z; let dist = length(p);
    if (dist > r + 13.0 * s) { return base_col; }
    var col = base_col;
    let sh_d = length(vec2<f32>(p.x - 2.2 * s, p.y - 5.2 * s));
    col *= (1.0 - 0.60 * (1.0 - smoothstep(r * 0.88, r + 11.5 * s, sh_d)));
    let ang_top = atan2(p.x, -p.y);
    if (dist >= r + 3.4 * s && dist <= r + 8.8 * s && abs(ang_top) <= 0.76 * PI) {
        let start_a = -0.75 * PI; let span_a = 1.50 * PI;
        let idx_f = ((ang_top - start_a) / span_a) * 14.0;
        let idx_i = clamp(i32(round(idx_f)), 0, 14);
        let da_px = abs(idx_f - f32(idx_i)) * (span_a / 14.0) * dist;
        let is_maj = (idx_i % 7) == 0;
        let hw = select(0.55, 0.88, is_maj) * max(s * 0.45, 0.65);
        if (da_px < hw + 0.8) {
            col = mix(col, srgb_to_aces_hdr(select(vec3<f32>(0.64, 0.67, 0.72), vec3<f32>(0.92, 0.94, 0.96), is_maj)), (1.0 - smoothstep(-0.5, 0.5, da_px - hw)) * 0.86);
        }
    }
    let well = 1.0 - smoothstep(r + 1.0 * s, r + 3.2 * s, dist);
    if (well > 0.01) { col = mix(col, vec3<f32>(0.010, 0.011, 0.014), well * 0.90); }
    if (dist <= r + 0.6) {
        let nr = clamp(dist / max(r, 1.0), 0.0, 1.0);
        let ang = atan2(p.y, p.x);
        // Spun-metal 4-lobe specular anisotropy cone + concentric lathe micro-grooves.
        let cone = 0.68 + 0.28 * cos(2.0 * (ang + 0.78)) + 0.14 * cos(ang + 1.20);
        let bevel_zone = smoothstep(0.84, 0.99, nr);
        let rings = 0.012 * sin(nr * 86.0) * smoothstep(0.10, 0.40, nr) * (1.0 - bevel_zone);
        var kc = srgb_to_aces_hdr(vec3<f32>(0.132, 0.138, 0.156)) * (cone + rings);
        let bevel_hi = exp(-sq((nr - 0.92) / 0.044)) * (0.45 + 0.55 * max(-p.y / max(dist, 1.0), 0.0));
        kc += vec3<f32>(0.155, 0.162, 0.180) * bevel_hi;
        kc *= (1.0 - 0.30 * exp(-sq((nr - 0.80) / 0.016)));
        if (is_hov) { kc += vec3<f32>(0.028, 0.052, 0.050); }
        // Glowing red GaAsP pin-LED dot near outer rim tracking servo volume angle.
        let theta = -PI * 0.5 + (clamp(k.w, 0.0, 1.0) * 2.0 - 1.0) * 2.356;
        let led_pos = vec2<f32>(cos(theta), sin(theta)) * (r * 0.70);
        let ld = length(p - led_pos);
        let led_r = max(2.6 * s, 2.0);
        kc = mix(kc, vec3<f32>(0.024, 0.008, 0.008), (1.0 - smoothstep(led_r * 1.15, led_r * 1.85, ld)) * 0.88);
        kc += vec3<f32>(1.00, 0.18, 0.10) * ((1.0 - smoothstep(led_r * 0.40, led_r * 1.02, ld)) * 1.72 + exp(-sq(ld / (led_r * 2.8))) * 0.52);
        col = mix(col, clamp(kc, vec3<f32>(0.0), vec3<f32>(1.45)), 1.0 - smoothstep(r - 0.6, r + 0.6, dist));
    }
    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let px = in.pos.x; let py = in.pos.y;
    let s = max(u_fp.hover_and_scale.z, 0.25);
    let deck = u_fp.deck_rect;

    let al_tex = textureSampleBias(t_mat_al_black, s_mat, vec2<f32>(px, py) / (320.0 * max(s, 0.75)), -0.25);
    let al_grad = vec2<f32>(dpdx(al_tex.a), dpdy(al_tex.a));
    let sr_sony = snap_decal_rect(u_fp.sony_emblem_rect, t_decal_sony);
    let sr_mod = snap_decal_rect(u_fp.model_decal_rect, t_decal_model);
    let smp_sony = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py, sr_sony), -0.45);
    let smp_sony_sh = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py - 1.5, sr_sony), -0.45).a;
    let smp_mod = textureSampleBias(t_decal_model, s_decal, decal_uv(px, py, sr_mod), -0.45);

    if (u_fp.canvas_and_mode.w < 0.5) {
        return vec4<f32>(clamp(sample_display_crisp(px, py, vec4<f32>(0.0, 0.0, vp_w, vp_h)), vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
    }

    // 1. Acoustic obsidian studio backdrop + rounded chassis feet + cast shadow.
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.022, 0.024, 0.028));
    let rib = 0.88 + 0.14 * cos((px / clamp(18.0 * s, 12.0, 30.0)) * TAU);
    let vig = 1.0 - 0.36 * pow(length(vec2<f32>((px / vp_w - 0.5) * 1.15, py / vp_h - 0.52)), 1.7);
    var col = bg_base * rib * clamp(vig, 0.45, 1.05);
    let d_deck = sd_round_box(vec2<f32>(px - (deck.x + deck.z * 0.5), py - (deck.y + deck.w * 0.5)), deck.zw * 0.5, 8.0 * s);
    let foot_h = 11.0 * s; let foot_w = 102.0 * s;
    for (var fi = 0; fi < 2; fi = fi + 1) {
        let fcx = select(deck.x + deck.z * 0.13, deck.x + deck.z * 0.87, fi == 1);
        let fd = sd_round_box(vec2<f32>(px - fcx, py - (deck.y + deck.w + foot_h * 0.44)), vec2<f32>(foot_w * 0.5, foot_h * 0.56), 3.5 * s);
        if (fd < 6.0 * s && py >= deck.y + deck.w - 1.0) {
            let fm = 1.0 - smoothstep(-0.8, 0.8, fd);
            let fc = srgb_to_aces_hdr(vec3<f32>(0.072, 0.076, 0.084)) * (0.72 + 0.28 * cos((px - fcx) / (foot_w * 0.5) * 1.4));
            col = mix(col, fc, fm);
            col *= (1.0 - 0.50 * (1.0 - smoothstep(0.0, 6.0 * s, fd)) * (1.0 - fm));
        }
    }
    let sh_d = sd_round_box(vec2<f32>(px - (deck.x + deck.z * 0.5), py - (deck.y + deck.w * 0.5 + 15.0 * s)), deck.zw * 0.5 + vec2<f32>(8.0 * s, 4.0 * s), 14.0 * s);
    col *= (1.0 - 0.72 * exp(-max(sh_d, 0.0) / max(32.0 * s, 8.0)) * smoothstep(-2.0, 22.0 * s, sh_d + 2.0));
    if (d_deck > 0.6) { return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0); }

    // 2. Soft-radiused sculpted charcoal aluminum fascia + brow / ledge / subtle bay seams.
    var chassis = shade_d1011s_fascia(px, py, deck, al_tex, al_grad, s);
    let hov_btn = i32(round(u_fp.hover_and_scale.x));
    let hov_knob = i32(round(u_fp.hover_and_scale.y));
    for (var si = 0; si < 2; si = si + 1) {
        let sx = floor(select(u_fp.seams_and_scale.z, u_fp.seams_and_scale.w, si == 1)) + 0.5;
        if (py > u_fp.seams_and_scale.x && py < u_fp.seams_and_scale.y) {
            let sd = abs(px - sx);
            if (sd < 2.0) {
                chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.025, 0.027, 0.032)), exp(-sq(sd / 0.7)) * 0.55);
            }
        }
    }

    // 3. Soft-radiused smoked-acrylic 9-band Pro-Logic VFD cavity + 4-zone bounce radiosity.
    let bz = u_fp.vfd_bezel_rect; let vr = u_fp.vfd_rect;
    let d_bz = sd_round_box(vec2<f32>(px - (bz.x + bz.z * 0.5), py - (bz.y + bz.w * 0.5)), bz.zw * 0.5, 6.0 * s);
    let d_vr = sd_round_box(vec2<f32>(px - (vr.x + vr.z * 0.5), py - (vr.y + vr.w * 0.5)), vr.zw * 0.5, 3.5 * s);
    if (d_bz < 6.0 * s) {
        let rad = sample_cavity_radiance(clamp((px - bz.x) / max(bz.z, 1.0), 0.0, 1.0));
        chassis += rad * exp(-max(d_bz, 0.0) / max(3.6 * s, 1.0)) * 0.14 * step(0.0, d_bz);
        if (d_bz <= 0.6 && d_vr > 0.0) {
            let top_hit = exp(-sq((py - bz.y) / max(3.2 * s, 1.0)));
            let bot_hit = exp(-sq((bz.y + bz.w - py) / max(3.2 * s, 1.0)));
            let cham = exp(-sq((d_vr - 1.2) / 0.9));
            var wall = srgb_to_aces_hdr(vec3<f32>(0.028, 0.032, 0.038)) * (0.68 + 0.46 * bot_hit + 0.18 * top_hit);
            wall += rad * (0.28 + 0.54 * (top_hit + bot_hit) + 0.44 * cham);
            wall += vec3<f32>(0.095, 0.100, 0.112) * exp(-sq((d_bz + 0.8) / 0.80)) * 0.52;
            chassis = mix(chassis, min(wall, vec3<f32>(1.20)), 1.0 - smoothstep(-0.5, 0.5, d_bz));
        }
        if (d_vr <= 0.5) {
            chassis = mix(chassis, sample_display_crisp(px, py, vr), 1.0 - smoothstep(-0.5, 0.5, d_vr));
        }
    }

    // 4. Shared Sony chrome wordmark + STR-D1011S silkscreen decal.
    chassis = blend_decal(chassis, px, py, sr_sony, smp_sony, smp_sony_sh, true);
    chassis = blend_decal(chassis, px, py, sr_mod, smp_mod, 0.0, false);

    // 5. Gold-ringed PHONES jack.
    chassis = shade_phones_jack(chassis, px, py, u_fp.phones_jack, s);

    // 6. 34 sculpted soft-bevel switches & lower pill-bevel source selector row w/ amber-green pips.
    for (var bi = 0; bi < 34; bi = bi + 1) {
        let b = u_fp.buttons[bi];
        let bs = b.zw - b.xy; let bc = (b.xy + b.zw) * 0.5;
        let is_src = bi >= 25 && bi <= 32;
        let rad_b = select(select(3.0 * s, 5.5 * s, bi == 0 || bi == 33), 7.5 * s, is_src);
        let db = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bs * 0.5, rad_b);
        let st = u_fp.btn_states[bi];
        let lit = clamp(st.x, 0.0, 1.0); let led_rgb = st.yzw;

        // Amber-green source selector LED pip perched cleanly above each pill button in the lower ledge.
        if (is_src) {
            let pip_d = sd_round_box(vec2<f32>(px - bc.x, py - (b.y - 7.5 * s)), vec2<f32>(9.0 * s, 1.8 * s), 0.9 * s);
            if (pip_d < 5.0 * s) {
                let unlit_p = srgb_to_aces_hdr(vec3<f32>(0.028, 0.036, 0.024));
                chassis = mix(chassis, select(unlit_p, led_rgb * 1.48, lit > 0.05), 1.0 - smoothstep(-0.5, 0.5, pip_d));
                if (lit > 0.05 && pip_d > 0.0) {
                    chassis += led_rgb * exp(-pip_d / max(2.2 * s, 0.8)) * 0.34 * lit;
                }
            }
        }

        if (db < 2.8 * s) {
            let ty = clamp((py - b.y) / max(bs.y, 1.0), 0.0, 1.0);
            var cap = mix(srgb_to_aces_hdr(vec3<f32>(0.145, 0.150, 0.162)), srgb_to_aces_hdr(vec3<f32>(0.088, 0.092, 0.102)), ty);
            if (is_src) {
                cap = mix(srgb_to_aces_hdr(vec3<f32>(0.156, 0.162, 0.176)), srgb_to_aces_hdr(vec3<f32>(0.092, 0.096, 0.108)), ty);
                if (lit > 0.05) {
                    cap += led_rgb * exp(-sq((py - b.y) / max(5.0 * s, 1.5))) * 0.14 * lit;
                }
            } else if (bi == 0) {
                cap = mix(cap, srgb_to_aces_hdr(vec3<f32>(0.22, 0.96, 0.62)), exp(-sq((db + 1.0 * s) / max(0.9 * s, 0.6))) * 0.32);
            } else if (bi == 1 || bi == 2 || bi == 3 || bi == 23 || bi == 24 || bi == 33 || bi == 7 || bi == 11) {
                let ld = sd_round_box(vec2<f32>(px - bc.x, py - (b.y + 3.6 * s)), vec2<f32>(min(bs.x * 0.28, 10.5 * s), 1.2 * s), 0.5 * s);
                cap = mix(cap, select(srgb_to_aces_hdr(vec3<f32>(0.022, 0.023, 0.026)), led_rgb * (1.20 + 0.28 * lit), lit > 0.05), 1.0 - smoothstep(-0.5, 0.5, ld));
                if (lit > 0.05 && ld > 0.0 && ld < 4.5 * s) { cap += led_rgb * exp(-ld / max(1.6 * s, 0.7)) * 0.24 * lit; }
            } else if (bi >= 13 && bi <= 22 && lit > 0.05) {
                cap = mix(cap, led_rgb * 0.85, exp(-sq((db + 1.0 * s) / max(0.9 * s, 0.6))) * 0.52);
            }
            if (hov_btn == bi) { cap += vec3<f32>(0.050, 0.054, 0.062); }
            cap += vec3<f32>(0.048, 0.050, 0.056) * exp(-sq((py - b.y - 1.0) / max(0.85 * s, 0.5)));
            chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.010, 0.011, 0.014)), (1.0 - smoothstep(-0.5, 0.5, db - 1.2 * s)) * 0.88);
            chassis = mix(chassis, min(cap, vec3<f32>(1.55)), 1.0 - smoothstep(-0.5, 0.5, db));
        }
    }

    // 7. Three detented trim knobs (BASS / TREBLE / BALANCE) + 96px motorized MASTER VOLUME cylinder.
    chassis = shade_trim_knob(chassis, px, py, u_fp.knobs[0], s, hov_knob == 0);
    chassis = shade_trim_knob(chassis, px, py, u_fp.knobs[1], s, hov_knob == 1);
    chassis = shade_trim_knob(chassis, px, py, u_fp.knobs[2], s, hov_knob == 2);
    chassis = shade_motor_volume(chassis, px, py, u_fp.knobs[3], s, hov_knob == 3);

    // 8. 1:1 native-DPI DeckSilkscreenBuffer legends.
    let silk_a = sample_deck_silk(px, py, deck);
    if (silk_a > 0.01) {
        chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.89, 0.90, 0.92)), silk_a * 0.94);
    }

    col = mix(col, chassis, 1.0 - smoothstep(-0.5, 0.5, d_deck));
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
