// Bespoke Photorealistic 2.5D Light-Transport Shader: 1992 Technics SH-GE90 Digital Sound Processor
// Early-1990s Matsushita/Technics "Curved-Top" dark quartz charcoal-umber brushed metallic fascia,
// convex rolled top lip, Technics metal wordmark + SH-GE90 silkscreen decal, recessed cyan/amber
// 24-band VFD cavity with 4-zone bounce radiosity, dual 6.35 mm MIC jacks & mini rotary pots,
// 25 tactile mode/PEQ/DSP switches, and oversized right-hand machined JOG rotary shuttle dial.

struct TechnicsGe90Uniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    vfd_bezel_rect: vec4<f32>,
    vfd_rect: vec4<f32>,
    seams_and_scale: vec4<f32>, // [header_rule_y, unit_s, dimmer_gain, eq_on_01]
    tech_emblem_rect: vec4<f32>,
    model_decal_rect: vec4<f32>,
    hover_and_flags: vec4<f32>, // [hover_knob, hover_btn, jog_freq_01, q_narrow_01]
    mic_jacks: array<vec4<f32>, 2>,
    knobs: array<vec4<f32>, 3>,
    buttons: array<vec4<f32>, 25>,
    btn_states: array<vec4<f32>, 25>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: TechnicsGe90Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_tech: texture_2d<f32>;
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

// 1992 Technics "Curved-Top" dark quartz charcoal-umber brushed aluminum fascia
fn shade_ge90_curved_fascia(px: f32, py: f32, rect: vec4<f32>, al_tex: vec4<f32>, al_grad: vec2<f32>, s: f32) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_aces_hdr(vec3<f32>(0.132, 0.118, 0.110));
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let tile_ratio = clamp(al_lum / 0.0162, 0.68, 1.38);
    let groove_ao = 0.89 + 0.22 * al_tex.a;
    let r3 = value_noise(vec2<f32>(px * 0.0024 + 3.2, py * 0.16));
    let streak = (tile_ratio - 1.0) * 0.36 + (r3 - 0.5) * 0.032;

    let softbox = 0.82 + 0.34 * exp(-sq((v - 0.16) * 2.1))
        + 0.14 * exp(-sq((u - 0.44) * 2.0))
        + 0.10 * exp(-sq((u - 0.88) * 2.6))
        - 0.22 * pow(v, 1.85);
    var col = base * (softbox * (1.0 + streak) * groove_ao);

    let n_al = normalize(vec3<f32>(-al_grad.x * 0.24, -al_grad.y * 1.65, 1.0));
    let ndh = max(dot(n_al, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0);
    col += vec3<f32>(0.015, 0.014, 0.012) * min(pow(ndh, 24.0), 0.55) * smoothstep(0.88, 0.04, v);

    // Signature 1992 Technics convex rolled top chamfer lip catching overhead studio softbox.
    let top_d = py - rect.y;
    let lip_h = max(14.0 * s, 5.0);
    if (top_d < lip_h) {
        let t = clamp(top_d / lip_h, 0.0, 1.0);
        let arch = sin(t * 3.14159);
        let roll_spec = exp(-sq((t - 0.32) / 0.22)) * (0.85 + 0.25 * cos((u - 0.45) * 3.2));
        col *= mix(0.86, 1.0, smoothstep(0.0, 0.25, t));
        col += srgb_to_aces_hdr(vec3<f32>(0.42, 0.38, 0.35)) * (roll_spec * 0.28 + arch * 0.06);
    }
    let bot_ch = smoothstep(3.2 * s, 0.0, rect.y + rect.w - py) * 0.45;
    let side_ch = (smoothstep(3.5 * s, 0.0, px - rect.x) + smoothstep(3.5 * s, 0.0, rect.x + rect.z - px)) * 0.34;
    col += vec3<f32>(0.09, 0.082, 0.076) * (bot_ch * 0.26 + side_ch * 0.28);
    return min(col, vec3<f32>(0.94));
}

fn shade_mic_jack(base_col: vec3<f32>, px: f32, py: f32, jk: vec4<f32>, s: f32) -> vec3<f32> {
    let p = vec2<f32>(px - jk.x, py - jk.y);
    let d = length(p);
    let r = max(jk.z, 4.0);
    if (d > r + 4.0 * s) { return base_col; }
    var col = base_col * (1.0 - exp(-max(d - r, 0.0) / max(2.2 * s, 0.8)) * 0.55);
    if (d <= r) {
        let ang = atan2(p.y, p.x);
        let hex_f = abs(cos(ang * 3.0));
        let nut_ring = smoothstep(r * 0.62, r * 0.72, d);
        let bore = 1.0 - smoothstep(r * 0.34, r * 0.44, d);
        let metallic = srgb_to_aces_hdr(vec3<f32>(0.46, 0.47, 0.49)) * (0.68 + 0.36 * cos(ang + 1.1) + 0.08 * hex_f * nut_ring);
        col = mix(metallic, srgb_to_aces_hdr(vec3<f32>(0.015, 0.016, 0.018)), bore);
        col += vec3<f32>(0.18, 0.17, 0.16) * exp(-sq((d - r * 0.52) / max(0.8 * s, 0.5)));
    }
    return min(col, vec3<f32>(0.96));
}

fn shade_mini_pot(base_col: vec3<f32>, px: f32, py: f32, kn: vec4<f32>, s: f32, is_hov: bool) -> vec3<f32> {
    let p = vec2<f32>(px - kn.x, py - kn.y);
    let d = length(p);
    let r = max(kn.z, 5.0);
    if (d > r + 5.0 * s) { return base_col; }
    var col = base_col * (1.0 - exp(-max(length(p - vec2<f32>(1.0 * s, 3.0 * s)) - r, 0.0) / max(2.8 * s, 0.9)) * 0.65);
    if (d <= r) {
        let ang = atan2(p.y, p.x);
        let ptr_ang = -2.356 + kn.w * 4.712; // -135 deg .. +135 deg
        let knurl = 0.08 * sin(ang * 24.0) * smoothstep(r * 0.65, r * 0.96, d);
        let shade = 0.72 + 0.36 * (-p.y / r) * 0.55 + 0.25 * (-p.x / r) + knurl;
        var kc = srgb_to_aces_hdr(select(vec3<f32>(0.12, 0.11, 0.105), vec3<f32>(0.17, 0.155, 0.148), is_hov)) * shade;
        let ptr_dir = vec2<f32>(sin(ptr_ang), -cos(ptr_ang));
        let t = dot(p, ptr_dir);
        let perp = abs(p.x * ptr_dir.y - p.y * ptr_dir.x);
        if (t > r * 0.22 && t < r * 0.88 && perp < max(1.0 * s, 0.8)) {
            kc = mix(kc, srgb_to_aces_hdr(vec3<f32>(0.92, 0.90, 0.88)), 1.0 - smoothstep(0.0, max(1.0 * s, 0.8), perp));
        }
        col = mix(col, min(kc, vec3<f32>(0.98)), 1.0 - smoothstep(r - 0.8, r + 0.4, d));
    }
    return col;
}

fn shade_jog_shuttle(base_col: vec3<f32>, px: f32, py: f32, kn: vec4<f32>, s: f32, is_hov: bool, freq_mode: bool) -> vec3<f32> {
    let p = vec2<f32>(px - kn.x, py - kn.y);
    let d = length(p);
    let r = max(kn.z, 14.0);
    let r_collar = r + max(11.0 * s, 3.0);
    if (d > r_collar + 14.0 * s) { return base_col; }
    var col = base_col;

    // Wide multi-radius cast shadow under oversized Jog shuttle dial.
    let d_sh = length(p - vec2<f32>(3.0 * s, 9.0 * s)) - r;
    col *= (1.0 - exp(-max(d_sh, 0.0) / max(12.0 * s, 3.0)) * 0.72);

    // Outer recessed collar + glowing cyan/amber tick ring.
    if (d <= r_collar && d > r - 1.0) {
        let ang = atan2(p.x, -p.y); // 0 at 12 o'clock
        let t_norm = clamp((ang + 2.356) / 4.712, 0.0, 1.0);
        let in_arc = abs(ang) <= 2.40;
        let tick = in_arc && abs(fract((ang + 2.356) / (4.712 / 12.0)) - 0.5) < 0.14;
        var ring_c = srgb_to_aces_hdr(vec3<f32>(0.048, 0.044, 0.042));
        if (d > r + 1.5 * s && d < r_collar - 2.0 * s && tick) {
            let active_tick = t_norm <= kn.w + 0.02;
            let accent = select(vec3<f32>(0.267, 0.949, 0.847), vec3<f32>(1.000, 0.471, 0.220), freq_mode);
            ring_c = select(ring_c + accent * 0.14, accent * 1.15, active_tick);
        }
        let bevel = exp(-sq((d - (r + 1.2 * s)) / max(1.0 * s, 0.6)));
        ring_c += vec3<f32>(0.18, 0.165, 0.155) * bevel * 0.45;
        col = mix(col, min(ring_c, vec3<f32>(1.45)), 1.0 - smoothstep(r_collar - 0.8, r_collar + 0.4, d));
    }

    // Machined satin charcoal-umber Jog shuttle face with concentric lathe rings + finger dimple.
    if (d <= r + 0.6) {
        let rn = clamp(d / r, 0.0, 1.0);
        let lathe = 0.030 * sin(d * (1.8 / max(s * 0.55, 0.45)));
        let rim = smoothstep(0.86, 0.99, rn);
        let cone = 0.78 + 0.28 * (-p.y / r) * 0.50 + 0.18 * (-p.x / r) + lathe;
        var dc = srgb_to_aces_hdr(select(vec3<f32>(0.145, 0.132, 0.124), vec3<f32>(0.195, 0.178, 0.168), is_hov)) * cone;
        dc += vec3<f32>(0.22, 0.20, 0.185) * rim * (0.45 + 0.35 * max(-p.y / r, 0.0));

        // Orbiting recessed finger-dimple indent.
        let dial_ang = -2.356 + kn.w * 4.712;
        let dimp_c = vec2<f32>(sin(dial_ang), -cos(dial_ang)) * (r * 0.60);
        let dp = p - dimp_c;
        let dd = length(dp);
        let dr = r * 0.19;
        if (dd < dr + 1.5 * s) {
            let dm = 1.0 - smoothstep(dr - 0.8, dr + 0.8, dd);
            let bowl = 0.55 + 0.48 * clamp((dp.y / dr) * 0.8 + (dp.x / dr) * 0.3, -0.8, 0.8);
            var dip_c = srgb_to_aces_hdr(vec3<f32>(0.085, 0.078, 0.074)) * bowl;
            let accent = select(vec3<f32>(0.267, 0.949, 0.847), vec3<f32>(1.000, 0.471, 0.220), freq_mode);
            dip_c += accent * exp(-sq(dd / (dr * 0.34))) * 0.65;
            dc = mix(dc, dip_c, dm);
        }
        col = mix(col, min(dc, vec3<f32>(1.50)), 1.0 - smoothstep(r - 0.8, r + 0.5, d));
    }
    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let px = in.pos.x; let py = in.pos.y;
    let s = max(u_fp.seams_and_scale.y, 0.30);
    let deck = u_fp.deck_rect;

    let al_tex = textureSampleBias(t_mat_al_black, s_mat, vec2<f32>(px, py) / (320.0 * max(s, 0.75)), -0.25);
    let al_grad = vec2<f32>(dpdx(al_tex.a), dpdy(al_tex.a));
    let sr_tech = snap_decal_rect(u_fp.tech_emblem_rect, t_decal_tech);
    let sr_mod = snap_decal_rect(u_fp.model_decal_rect, t_decal_model);
    let smp_tech = textureSampleBias(t_decal_tech, s_decal, decal_uv(px, py, sr_tech), -0.45);
    let smp_tech_sh = textureSampleBias(t_decal_tech, s_decal, decal_uv(px, py - 1.5, sr_tech), -0.45).a;
    let smp_mod = textureSampleBias(t_decal_model, s_decal, decal_uv(px, py, sr_mod), -0.45);

    if (u_fp.canvas_and_mode.w < 0.5) {
        return vec4<f32>(clamp(sample_display_crisp(px, py, vec4<f32>(0.0, 0.0, vp_w, vp_h)), vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
    }

    // 1. Acoustic obsidian backdrop, twin isolation feet & chassis shadow.
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.025, 0.023, 0.024));
    let rib = 0.88 + 0.14 * cos((px / clamp(18.0 * s, 12.0, 30.0)) * TAU);
    let vig = 1.0 - 0.36 * pow(length(vec2<f32>((px / vp_w - 0.5) * 1.15, py / vp_h - 0.52)), 1.7);
    var col = bg_base * rib * clamp(vig, 0.45, 1.05);
    let d_deck = sd_round_box(vec2<f32>(px - (deck.x + deck.z * 0.5), py - (deck.y + deck.w * 0.5)), deck.zw * 0.5, 4.5 * s);
    let foot_h = 10.0 * s; let foot_w = 96.0 * s;
    for (var fi = 0; fi < 2; fi = fi + 1) {
        let fcx = select(deck.x + deck.z * 0.14, deck.x + deck.z * 0.86, fi == 1);
        let fd = sd_round_box(vec2<f32>(px - fcx, py - (deck.y + deck.w + foot_h * 0.42)), vec2<f32>(foot_w * 0.5, foot_h * 0.58), 3.0 * s);
        if (fd < 6.0 * s && py >= deck.y + deck.w - 1.0) {
            let fm = 1.0 - smoothstep(-0.8, 0.8, fd);
            let fc = srgb_to_aces_hdr(vec3<f32>(0.082, 0.074, 0.068)) * (0.72 + 0.28 * cos((px - fcx) / (foot_w * 0.5) * 1.4));
            col = mix(col, fc, fm);
            col *= (1.0 - 0.50 * (1.0 - smoothstep(0.0, 6.0 * s, fd)) * (1.0 - fm));
        }
    }
    let sh_d = sd_round_box(vec2<f32>(px - (deck.x + deck.z * 0.5), py - (deck.y + deck.w * 0.5 + 15.0 * s)), deck.zw * 0.5 + vec2<f32>(8.0 * s, 4.0 * s), 12.0 * s);
    col *= (1.0 - 0.72 * exp(-max(sh_d, 0.0) / max(32.0 * s, 8.0)) * smoothstep(-2.0, 22.0 * s, sh_d + 2.0));
    if (d_deck > 0.6) { return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0); }

    let hov_knob = i32(round(u_fp.hover_and_flags.x));
    let hov_btn = i32(round(u_fp.hover_and_flags.y));
    let freq_mode = u_fp.hover_and_flags.z > 0.5;
    let h_rule = floor(u_fp.seams_and_scale.x) + 0.5;

    // 2. Curved-top charcoal-umber brushed aluminum fascia + seam rules.
    var chassis = shade_ge90_curved_fascia(px, py, deck, al_tex, al_grad, s);
    if (px > deck.x + 14.0 * s && px < deck.x + deck.z - 14.0 * s && abs(py - h_rule) < 1.2) {
        chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.012, 0.011, 0.011)), exp(-sq((py - h_rule) / 0.55)) * 0.85);
        chassis += vec3<f32>(0.052, 0.048, 0.044) * exp(-sq((py - h_rule - 1.0) / 0.55)) * 0.28;
    }

    // 3. Recessed smoked-glass 24-band VFD cavity + 4-zone live bounce radiosity.
    let bz = u_fp.vfd_bezel_rect; let vr = u_fp.vfd_rect;
    let d_bz = sd_round_box(vec2<f32>(px - (bz.x + bz.z * 0.5), py - (bz.y + bz.w * 0.5)), bz.zw * 0.5, 5.0 * s);
    let d_vr = sd_round_box(vec2<f32>(px - (vr.x + vr.z * 0.5), py - (vr.y + vr.w * 0.5)), vr.zw * 0.5, 3.0 * s);
    if (d_bz < 6.0 * s) {
        let rad = sample_cavity_radiance(clamp((px - bz.x) / max(bz.z, 1.0), 0.0, 1.0));
        chassis += rad * exp(-max(d_bz, 0.0) / max(3.5 * s, 1.0)) * 0.14 * step(0.0, d_bz);
        if (d_bz <= 0.6 && d_vr > 0.0) {
            let top_hit = exp(-sq((py - bz.y) / max(3.0 * s, 1.0)));
            let bot_hit = exp(-sq((bz.y + bz.w - py) / max(3.0 * s, 1.0)));
            let cham = exp(-sq((d_vr - 1.2) / 0.9));
            var wall = srgb_to_aces_hdr(vec3<f32>(0.026, 0.028, 0.032)) * (0.65 + 0.48 * bot_hit + 0.15 * top_hit);
            wall += rad * (0.28 + 0.52 * (top_hit + bot_hit) + 0.44 * cham);
            wall += vec3<f32>(0.095, 0.095, 0.10) * exp(-sq((d_bz + 0.8) / 0.75)) * 0.52;
            chassis = mix(chassis, min(wall, vec3<f32>(1.20)), 1.0 - smoothstep(-0.5, 0.5, d_bz));
        }
        if (d_vr <= 0.5) {
            chassis = mix(chassis, sample_display_crisp(px, py, vr), 1.0 - smoothstep(-0.5, 0.5, d_vr));
        }
    }

    // 4. Shared Technics metal wordmark + SH-GE90 model silkscreen decal.
    chassis = blend_decal(chassis, px, py, sr_tech, smp_tech, smp_tech_sh, true);
    chassis = blend_decal(chassis, px, py, sr_mod, smp_mod, 0.0, false);

    // 5. Dual 6.35 mm MIC phone jacks + twin knurled mini pots + oversized JOG shuttle dial.
    chassis = shade_mic_jack(chassis, px, py, u_fp.mic_jacks[0], s);
    chassis = shade_mic_jack(chassis, px, py, u_fp.mic_jacks[1], s);
    chassis = shade_mini_pot(chassis, px, py, u_fp.knobs[0], s, hov_knob == 0);
    chassis = shade_mini_pot(chassis, px, py, u_fp.knobs[1], s, hov_knob == 1);
    chassis = shade_jog_shuttle(chassis, px, py, u_fp.knobs[2], s, hov_knob == 2, freq_mode);

    // 6. 25 tactile mode/PEQ/DSP micro-switches (0 = POWER paddle with emerald edge).
    for (var bi = 0; bi < 25; bi = bi + 1) {
        let b = u_fp.buttons[bi];
        let bs = b.zw - b.xy; let bc = (b.xy + b.zw) * 0.5;
        let db = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bs * 0.5, 1.8 * s);
        if (db < 2.8 * s) {
            let st = u_fp.btn_states[bi];
            let lit = clamp(st.x, 0.0, 1.0); let led_rgb = st.yzw;
            var cap = mix(srgb_to_aces_hdr(vec3<f32>(0.138, 0.128, 0.124)), srgb_to_aces_hdr(vec3<f32>(0.088, 0.082, 0.080)), clamp((py - b.y) / max(bs.y, 1.0), 0.0, 1.0));
            cap += vec3<f32>(0.048, 0.045, 0.044) * exp(-sq((py - b.y - 1.0) / max(0.75 * s, 0.5)));
            if (hov_btn == bi) { cap += vec3<f32>(0.055, 0.058, 0.060); }
            if (bi > 0) {
                let ld = sd_round_box(vec2<f32>(px - bc.x, py - (b.y + 3.6 * s)), vec2<f32>(min(bs.x * 0.28, 11.0 * s), 1.2 * s), 0.5 * s);
                cap = mix(cap, select(vec3<f32>(0.022, 0.022, 0.024), led_rgb * (1.18 + 0.30 * lit), lit > 0.05), 1.0 - smoothstep(-0.5, 0.5, ld));
                if (lit > 0.05 && ld > 0.0 && ld < 4.2 * s) { cap += led_rgb * exp(-ld / max(1.5 * s, 0.7)) * 0.24 * lit; }
            } else {
                cap = mix(cap, srgb_to_aces_hdr(vec3<f32>(0.22, 0.96, 0.62)), exp(-sq((db + 1.0 * s) / max(0.8 * s, 0.55))) * 0.18);
            }
            chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.010, 0.010, 0.012)), (1.0 - smoothstep(-0.5, 0.5, db - 1.2 * s)) * 0.85);
            chassis = mix(chassis, min(cap, vec3<f32>(1.45)), 1.0 - smoothstep(-0.5, 0.5, db));
        }
    }

    // 7. 1:1 native-DPI DeckSilkscreenBuffer legends.
    let silk_a = sample_deck_silk(px, py, deck);
    if (silk_a > 0.01) {
        chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.88, 0.86, 0.84)), silk_a * 0.94);
    }

    col = mix(col, chassis, 1.0 - smoothstep(-0.5, 0.5, d_deck));
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
