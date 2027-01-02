// Bespoke Photorealistic 2.5D 1-DIN Shader: 2004 Pioneer Premier DEH-P8600MP
// Brushed gunmetal-titanium motorized flap (#2D323C..#464E5D), brushed chrome inner rail,
// dark gunmetal 1-DIN collar (#13161B), recessed smoked-obsidian panoramic OEL glass bezel,
// left pop-out rotary commander with electric cobalt-blue (#1E88FF) halo collar, right 4-way
// AUDIO/FUNC/TRACK cross-key ring, silver OPEN key, and slim chrome-trimmed 1..6 rocker bar.
// Strict cutout silence rule: inside oel_rect, glass sheen scales by avg_radiosity (0 in silence).

struct PioneerP8600Uniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    fascia_rect: vec4<f32>,
    trim_rail_rect: vec4<f32>,
    oel_bezel_rect: vec4<f32>,
    oel_rect: vec4<f32>,
    pioneer_badge_rect: vec4<f32>,
    model_silk_rect: vec4<f32>,
    preset_well_rect: vec4<f32>,
    rocker_housing_rect: vec4<f32>,
    optics: vec4<f32>,             // [unit_s, oel_brightness, pwr_off_01, avg_radiosity]
    interact: vec4<f32>,           // [hovered_btn, hovered_knob_01, flap_open_pulse, bbe_on_01]
    knob_vol: vec4<f32>,
    buttons: array<vec4<f32>, 17>,
    btn_states: array<vec4<f32>, 17>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: PioneerP8600Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_pioneer: texture_2d<f32>;
@group(0) @binding(6) var t_decal_model: texture_2d<f32>;
@group(0) @binding(7) var s_mat: sampler;
@group(0) @binding(8) var t_mat_metal: texture_2d<f32>;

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
const METAL_CAP: f32 = 0.68;

fn sq(x: f32) -> f32 { return x * x; }

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32, cap: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.90);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    return clamp((-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / max(2.0 * a, 1.0e-5), 0.0, cap);
}

fn srgb_to_hdr_cap(c_srgb: vec3<f32>, cap: f32) -> vec3<f32> {
    let l = vec3<f32>(srgb_ch_to_lin(c_srgb.r), srgb_ch_to_lin(c_srgb.g), srgb_ch_to_lin(c_srgb.b));
    return min(vec3<f32>(aces_inv_ch(l.r, cap), aces_inv_ch(l.g, cap), aces_inv_ch(l.b, cap)), vec3<f32>(cap));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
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
    let lx = px - rect.x;
    let ly = py - rect.y;
    let rw = max(rect.z, 1.0);
    let rh = max(rect.w, 1.0);
    if (abs(rw - f32(dims.x)) < 1.5 && abs(rh - f32(dims.y)) < 1.5) {
        let tx = clamp(i32(floor(lx)), 0, i32(dims.x) - 1);
        let ty = clamp(i32(floor(ly)), 0, i32(dims.y) - 1);
        return max(textureLoad(t_disp, vec2<i32>(tx, ty), 0).rgb, vec3<f32>(0.0));
    }
    return max(textureSampleLevel(t_disp, s_lin, vec2<f32>(clamp(lx / rw, 0.0, 1.0), clamp(ly / rh, 0.0, 1.0)), 0.0).rgb, vec3<f32>(0.0));
}

fn sample_deck_silk(px: f32, py: f32, deck: vec4<f32>) -> f32 {
    let dims = textureDimensions(t_silk);
    let ix = i32(floor(px - deck.x));
    let iy = i32(floor(py - deck.y));
    if (ix < 0 || ix >= i32(dims.x) || iy < 0 || iy >= i32(dims.y)) { return 0.0; }
    return clamp(textureLoad(t_silk, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn snap_decal_rect(rect: vec4<f32>, tex: texture_2d<f32>) -> vec4<f32> {
    if (rect.z <= 1.0 || rect.w <= 1.0) { return vec4<f32>(0.0); }
    let dims = textureDimensions(tex);
    let ar = f32(dims.x) / max(f32(dims.y), 1.0);
    let dh = max(round(rect.w), 1.0);
    return vec4<f32>(round(rect.x), round(rect.y), max(dh * ar, 1.0), dh);
}

fn blend_decal(base_col: vec3<f32>, px: f32, py: f32, srect: vec4<f32>, s_pm: vec4<f32>) -> vec3<f32> {
    let u = (px - srect.x) / max(srect.z, 1.0);
    let v = (py - srect.y) / max(srect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.96));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_rgb.r, 1.12), aces_inv_ch(lin_rgb.g, 1.12), aces_inv_ch(lin_rgb.b, 1.12));
        return base_col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return base_col;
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

fn shade_rotary_commander(base_col: vec3<f32>, px: f32, py: f32, k: vec4<f32>, s: f32, dimmer: f32, is_hov: bool) -> vec3<f32> {
    var col = base_col;
    let p = vec2<f32>(px - k.x, py - k.y);
    let d = length(p);
    let r = k.z;
    if (r < 6.0 || d > r + 18.0 * s) { return col; }

    let cobalt = srgb_to_hdr_cap(vec3<f32>(0.118, 0.533, 1.000), 1.55); // #1E88FF
    let sd = length(p - vec2<f32>(4.2 * s, 6.8 * s));
    col *= (1.0 - 0.62 * (1.0 - smoothstep(r * 0.80, r + 14.0 * s, sd)));

    // Recessed collar well + electric cobalt-blue LED halo collar.
    let well_r = r + 7.2 * s;
    if (d < well_r + 1.5 * s) {
        col = mix(col, vec3<f32>(0.008, 0.012, 0.020), smoothstep(well_r + 1.2 * s, well_r - 0.8 * s, d) * 0.92);
    }
    let halo_d = abs(d - (r + 3.2 * s));
    let halo_core = 1.0 - smoothstep(1.1 * s, 2.4 * s, halo_d);
    let halo_spill = exp(-max(halo_d - 1.1 * s, 0.0) / max(4.6 * s, 1.5)) * 0.34;
    col += cobalt * (halo_core * select(1.05, 1.48, is_hov) + halo_spill) * dimmer;

    let body_m = 1.0 - smoothstep(-0.6, 0.6, d - r);
    if (body_m > 0.001) {
        let ang = atan2(p.y, p.x);
        let nr = clamp(d / max(r, 1.0), 0.0, 1.0);
        let l_key = normalize(vec3<f32>(-0.34, -0.58, 0.74));
        let face_r = 0.76;
        var kc = srgb_to_hdr_cap(vec3<f32>(0.28, 0.32, 0.38), METAL_CAP);
        if (nr >= face_r) {
            let knurl = 0.5 + 0.5 * cos(ang * 52.0);
            let rad_d = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let n = normalize(vec3<f32>(rad_d * 0.78, 0.62));
            let diff = 0.38 + 0.62 * max(dot(n, l_key), 0.0);
            let spec = ggx_spec(n, vec3<f32>(0.0, 0.0, 1.0), l_key, 0.22) * 0.34;
            kc = srgb_to_hdr_cap(vec3<f32>(0.20, 0.23, 0.28), METAL_CAP) * diff * (0.76 + 0.34 * knurl) + vec3<f32>(spec);
        } else {
            let spin = 0.80 + 0.16 * cos(ang * 2.0 + 0.8) + 0.05 * sin(nr * 116.0);
            let chamfer = exp(-sq((nr - face_r + 0.03) / 0.025)) * 0.22;
            let n = normalize(vec3<f32>(p / max(r, 1.0) * 0.18, 0.98));
            let diff = 0.58 + 0.42 * max(dot(n, l_key), 0.0);
            kc = srgb_to_hdr_cap(vec3<f32>(0.38, 0.42, 0.49), METAL_CAP) * spin * diff + vec3<f32>(chamfer);
            let inner_groove = exp(-sq((nr - 0.34) / 0.018)) * 0.20;
            kc *= (1.0 - inner_groove);
        }
        let p_ang = -PI * 0.5 + (clamp(k.w, 0.0, 1.0) * 2.0 - 1.0) * 2.35619;
        let dir = vec2<f32>(cos(p_ang), sin(p_ang));
        let proj = dot(p, dir);
        let perp = abs(dot(p, vec2<f32>(-dir.y, dir.x)));
        if (proj >= r * 0.40 && proj <= r * 0.76 && perp <= max(1.6 * s, 1.0)) {
            kc = mix(kc, cobalt * 1.55 * dimmer, 0.96);
        }
        col = mix(col, kc, body_m);
    }
    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let px = in.uv.x * vp_w;
    let py = in.uv.y * vp_h;

    if (!is_fp) {
        return vec4<f32>(sample_display_crisp(px, py, u_fp.oel_rect), 1.0);
    }

    let dk = u_fp.deck_rect;
    let fas = u_fp.fascia_rect;
    let s = max(u_fp.optics.x, 0.25);
    let dimmer = clamp(u_fp.optics.y, 0.55, 1.35) * select(1.0, 0.16, u_fp.optics.z > 0.5);
    let avg_rad = clamp(u_fp.optics.w, 0.0, 1.0);
    let hov_b = i32(round(u_fp.interact.x));
    let hov_k = u_fp.interact.y > 0.5;
    let silk_a = sample_deck_silk(px, py, dk);

    // Uniform control-flow texture reads.
    let m_uv = vec2<f32>((px - fas.x) / max(260.0 * s, 110.0), (py - fas.y) / max(260.0 * s, 110.0));
    let m_tex = textureSampleLevel(t_mat_metal, s_mat, m_uv, 0.0);
    let m_dx = textureSampleLevel(t_mat_metal, s_mat, m_uv + vec2<f32>(0.004, 0.0), 0.0).a - m_tex.a;
    let m_dy = textureSampleLevel(t_mat_metal, s_mat, m_uv + vec2<f32>(0.0, 0.004), 0.0).a - m_tex.a;
    let s_pio_r = snap_decal_rect(u_fp.pioneer_badge_rect, t_decal_pioneer);
    let s_mod_r = snap_decal_rect(u_fp.model_silk_rect, t_decal_model);
    let uv_pio = clamp(vec2<f32>((px - s_pio_r.x) / max(s_pio_r.z, 1.0), (py - s_pio_r.y) / max(s_pio_r.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
    let uv_mod = clamp(vec2<f32>((px - s_mod_r.x) / max(s_mod_r.z, 1.0), (py - s_mod_r.y) / max(s_mod_r.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
    let t_pio = textureSampleLevel(t_decal_pioneer, s_decal, uv_pio, 0.0);
    let t_mod = textureSampleLevel(t_decal_model, s_decal, uv_mod, 0.0);

    let cobalt_hdr = srgb_to_hdr_cap(vec3<f32>(0.118, 0.533, 1.000), 1.55); // #1E88FF
    let deck_c = dk.xy + dk.zw * 0.5;
    let d_deck = sd_round_box(vec2<f32>(px, py) - deck_c, dk.zw * 0.5, 8.0 * s);

    // Studio obsidian backdrop + grounded drop shadow.
    var bg = mix(srgb_to_hdr_cap(vec3<f32>(0.022, 0.026, 0.034), 0.12), srgb_to_hdr_cap(vec3<f32>(0.007, 0.009, 0.013), 0.07), in.uv.y);
    let sh_d = sd_round_box(vec2<f32>(px, py) - (deck_c + vec2<f32>(0.0, 16.0 * s)), dk.zw * 0.5, 14.0 * s);
    bg *= (1.0 - 0.74 * (1.0 - smoothstep(-2.0 * s, 28.0 * s, sh_d)));
    if (d_deck > 1.0) { return vec4<f32>(bg, 1.0); }

    // 1. Dark gunmetal 1-DIN mounting collar (#13161B).
    var col = srgb_to_hdr_cap(vec3<f32>(0.075, 0.086, 0.106), 0.20) * (0.86 + 0.24 * (1.0 - clamp((py - dk.y) / max(dk.w, 1.0), 0.0, 1.0)));
    col += vec3<f32>(0.06, 0.07, 0.09) * exp(-sq(d_deck / max(1.2 * s, 0.8)));

    // 2. Motorized brushed gunmetal-titanium aluminum front panel (#2D323C..#464E5D).
    let d_fas = sd_round_box(vec2<f32>(px, py) - (fas.xy + fas.zw * 0.5), fas.zw * 0.5, 5.5 * s);
    if (d_fas < 0.8) {
        let u_f = clamp((px - fas.x) / max(fas.z, 1.0), 0.0, 1.0);
        let v_f = clamp((py - fas.y) / max(fas.w, 1.0), 0.0, 1.0);
        let gm_hi = srgb_to_hdr_cap(vec3<f32>(0.275, 0.306, 0.365), METAL_CAP);  // #464E5D
        let gm_mid = srgb_to_hdr_cap(vec3<f32>(0.212, 0.235, 0.282), METAL_CAP); // #363C48
        let gm_lo = srgb_to_hdr_cap(vec3<f32>(0.176, 0.196, 0.235), METAL_CAP);  // #2D323C
        let lum = dot(m_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
        let grain = (clamp(lum / 0.016, 0.65, 1.35) - 1.0) * 0.20 + (m_tex.a - 0.5) * 0.12;
        let grad_v = mix(gm_hi, gm_mid, smoothstep(0.0, 0.55, v_f));
        let bevel_v = mix(grad_v, gm_lo, smoothstep(0.72, 1.0, v_f));
        let sheen = 0.90 + 0.20 * exp(-sq((u_f * 0.42 + v_f * 0.58 - 0.28) * 2.2));
        var metal = bevel_v * sheen * (1.0 + grain);
        let n_m = normalize(vec3<f32>(-m_dx * 0.22, -m_dy * 1.45, 1.0));
        metal += vec3<f32>(0.055, 0.062, 0.074) * clamp(pow(max(dot(n_m, normalize(vec3<f32>(-0.22, -0.58, 1.65))), 0.0), 16.0), 0.0, 0.42);
        // Motorized flap top/bottom crisp chamfer bevels + subtle flap open cobalt edge glint.
        let top_hi = exp(-sq((py - fas.y - 1.2) / max(0.95 * s, 0.65)));
        let bot_hi = exp(-sq((py - (fas.y + fas.w - 1.2)) / max(1.0 * s, 0.65)));
        metal += vec3<f32>(0.18, 0.20, 0.24) * top_hi * 0.46 + cobalt_hdr * u_fp.interact.z * top_hi * 0.45;
        metal += vec3<f32>(0.08, 0.09, 0.11) * bot_hi * 0.35;
        col = mix(col, clamp(metal, vec3<f32>(0.0), vec3<f32>(METAL_CAP)), 1.0 - smoothstep(-0.6, 0.6, d_fas));
    }

    // 3. Brushed chrome inner trim accent rail.
    let tr = u_fp.trim_rail_rect;
    let d_tr = sd_round_box(vec2<f32>(px, py) - (tr.xy + tr.zw * 0.5), tr.zw * 0.5, 4.5 * s);
    let rail_ring = exp(-sq(d_tr / max(0.95 * s, 0.65)));
    col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.68, 0.72, 0.78), 0.62), rail_ring * 0.44);

    // 4. Recessed pitch-obsidian panoramic Color-OEL bezel (#05080E..#0A0F1A) + live radiosity.
    let vb = u_fp.oel_bezel_rect;
    let vr = u_fp.oel_rect;
    let d_vb = sd_round_box(vec2<f32>(px, py) - (vb.xy + vb.zw * 0.5), vb.zw * 0.5, 7.5 * s);
    if (d_vb < 14.0 * s) {
        let u_rad = clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0);
        col += sample_cavity_radiance(u_rad) * exp(-max(d_vb, 0.0) / max(6.0 * s, 2.0)) * 0.24;
    }
    if (d_vb < 0.8) {
        let uv_b = (vec2<f32>(px, py) - vb.xy) / max(vb.zw, vec2<f32>(1.0));
        let obs_top = srgb_to_hdr_cap(vec3<f32>(0.039, 0.059, 0.102), 0.09); // #0A0F1A
        let obs_bot = srgb_to_hdr_cap(vec3<f32>(0.020, 0.031, 0.055), 0.05); // #05080E
        let ar_coat = vec3<f32>(0.06, 0.10, 0.22) * exp(-sq((uv_b.x * 0.35 + uv_b.y * 0.85 - 0.15) * 4.5)) * 0.09;
        let rim = exp(-sq(d_vb / max(1.1 * s, 0.75))) * 0.15;
        let u_rad = clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0);
        let glass_c = mix(obs_top, obs_bot, uv_b.y) + ar_coat + sample_cavity_radiance(u_rad) * 0.12 + vec3<f32>(0.18, 0.26, 0.38) * rim;
        col = mix(col, glass_c, 1.0 - smoothstep(-0.6, 0.6, d_vb));
    }

    // Active multicolor OEL display cutout (zero sheen when avg_rad == 0.0 -> silent_hdr == 0.0!).
    let d_vr = sd_round_box(vec2<f32>(px, py) - (vr.xy + vr.zw * 0.5), vr.zw * 0.5, 2.5 * s);
    if (d_vr < 0.5) {
        let oel_col = sample_display_crisp(px, py, vr);
        let uv_v = (vec2<f32>(px, py) - vr.xy) / max(vr.zw, vec2<f32>(1.0));
        let sheen_gate = clamp(avg_rad * 2.5, 0.0, 1.0);
        let sheen = exp(-sq((uv_v.x * 0.38 + uv_v.y * 0.88 - 0.18) * 5.0)) * 0.020 * sheen_gate;
        col = oel_col + vec3<f32>(0.70, 0.88, 1.00) * sheen;
    }

    // 5. Chrome-trimmed lower 1..6 preset rocker channel.
    let pw = u_fp.preset_well_rect;
    let d_pw = sd_round_box(vec2<f32>(px, py) - (pw.xy + pw.zw * 0.5), pw.zw * 0.5, 4.0 * s);
    if (d_pw < 1.5 * s) {
        col += vec3<f32>(0.24, 0.27, 0.32) * exp(-sq(d_pw / max(0.85 * s, 0.6))) * 0.42;
        if (d_pw < 0.6) {
            col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.040, 0.048, 0.060), 0.10), 1.0 - smoothstep(-0.5, 0.5, d_pw));
        }
    }

    // 6. Right 4-way AUDIO/FUNC/TRACK cross-key navigation ring housing.
    let rh = u_fp.rocker_housing_rect;
    let r_c = rh.xy + rh.zw * 0.5;
    let r_rad = min(rh.z, rh.w) * 0.5;
    let d_rh = length(vec2<f32>(px, py) - r_c);
    if (d_rh < r_rad + 4.5 * s) {
        let well = smoothstep(r_rad + 3.0 * s, r_rad - 1.0 * s, d_rh);
        col = mix(col, vec3<f32>(0.022, 0.026, 0.036), well * 0.78);
        let halo = exp(-sq((d_rh - r_rad * 0.96) / max(1.6 * s, 0.9)));
        col += cobalt_hdr * halo * 0.36 * dimmer;
        let ring_m = 1.0 - smoothstep(-0.6, 0.6, d_rh - r_rad * 0.95);
        if (ring_m > 0.001) {
            let l_key = normalize(vec3<f32>(-0.30, -0.58, 0.76));
            let rn = normalize(vec3<f32>((vec2<f32>(px, py) - r_c) / max(r_rad, 1.0) * 0.44, 0.90));
            let ring_c = srgb_to_hdr_cap(vec3<f32>(0.24, 0.27, 0.33), METAL_CAP) * (0.48 + 0.52 * max(dot(rn, l_key), 0.0));
            col = mix(col, ring_c, ring_m);
        }
    }

    // 7. Sculpted keys (0..16): dark gunmetal with electric cobalt-blue glow; OPEN (3) is silver.
    var in_button = false;
    var is_open_cap = false;
    var btn_tint = cobalt_hdr;
    var btn_lit = 0.0;
    for (var i = 0; i < 17; i = i + 1) {
        let b = u_fp.buttons[i];
        let bc = (b.xy + b.zw) * 0.5;
        let bh = (b.zw - b.xy) * 0.5;
        let is_hov = hov_b == i;
        let st = u_fp.btn_states[i];
        let is_center = i == 8;
        let is_open = i == 3;
        let is_preset = i >= 11 && i <= 16;
        let d_b = select(sd_round_box(vec2<f32>(px, py) - bc, bh, 3.5 * s), length(vec2<f32>(px, py) - bc) - min(bh.x, bh.y), is_center);
        if (d_b < 0.8) {
            in_button = true;
            is_open_cap = is_open;
            btn_lit = st.x;
            btn_tint = srgb_to_hdr_cap(st.yzw, 1.56);
            let base_rgb = select(
                select(vec3<f32>(0.125, 0.145, 0.180), vec3<f32>(0.195, 0.228, 0.282), is_hov),
                select(vec3<f32>(0.72, 0.74, 0.78), vec3<f32>(0.84, 0.86, 0.90), is_hov),
                is_open,
            );
            let y_n = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);
            var kc = srgb_to_hdr_cap(base_rgb, METAL_CAP) * (1.16 - 0.28 * y_n);
            let rim = exp(-sq(d_b / max(0.95 * s, 0.65)));
            let rim_k = select(0.45, 0.95, is_hov || is_preset && st.x > 0.7);
            kc += mix(vec3<f32>(0.12, 0.16, 0.22), btn_tint * 0.48 * dimmer, rim_k) * rim;
            if (!is_center && !is_open && (i == 9 || i == 10 || is_preset)) {
                let pip_d = length(vec2<f32>(px - (b.z - 8.5 * s), py - (b.y + 7.0 * s)));
                kc += btn_tint * exp(-sq(pip_d / max(2.2 * s, 1.0))) * st.x * 1.15 * dimmer;
            }
            col = mix(col, kc, 1.0 - smoothstep(-0.6, 0.6, d_b));
        }
    }

    // 8. Left pop-out rotary commander + dark-obsidian bezel decals.
    col = shade_rotary_commander(col, px, py, u_fp.knob_vol, s, dimmer, hov_k);
    col = blend_decal(col, px, py, s_pio_r, t_pio);
    col = blend_decal(col, px, py, s_mod_r, t_mod);

    // 9. Crisp R8Unorm silkscreen ink (dark ink on silver OPEN cap, ice-blue/white on gunmetal/obsidian).
    if (silk_a > 0.01) {
        let on_dark_bezel = d_vb < 0.0;
        let fascia_ink = srgb_to_hdr_cap(vec3<f32>(0.76, 0.84, 0.96), 0.90);
        let bezel_ink = srgb_to_hdr_cap(vec3<f32>(0.84, 0.90, 0.98), 0.98);
        let key_ink = mix(srgb_to_hdr_cap(vec3<f32>(0.84, 0.92, 1.00), 0.92), btn_tint * 1.24, clamp(btn_lit * 0.68 * dimmer, 0.0, 1.0));
        let open_ink = srgb_to_hdr_cap(vec3<f32>(0.08, 0.10, 0.14), 0.14);
        let ink_col = select(select(select(fascia_ink, bezel_ink, on_dark_bezel), key_ink, in_button), open_ink, is_open_cap);
        col = mix(col, ink_col, silk_a * 0.96);
    }

    col = mix(bg, col, 1.0 - smoothstep(-0.6, 0.8, d_deck));
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(6.0)), 1.0);
}
