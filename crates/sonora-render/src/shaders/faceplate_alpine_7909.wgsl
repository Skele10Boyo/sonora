// Bespoke Photorealistic 2.5D Twin-DIN Shader: 1990 Alpine Juba 7909J + 3347 Reference Stack
// Outer brushed electrolytic copper competition cage (#B86234 / #EA9D6C chamfer / #562610 groove),
// twin fine-bead matte slate-black anodized 1-DIN noses (#1A1D22..#262A31), fold-flat Bensi pull-out
// carry handle, felt-lipped CD slot, stepped rotary encoder, 6 translucent emerald square chiclets
// (1..6) with dark numeral ink, dark obsidian 3347 display brow, and dual zero-leak VFD windows.

struct Alpine7909Uniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    upper_fascia: vec4<f32>,
    lower_fascia: vec4<f32>,
    bensi_handle_rect: vec4<f32>,
    cd_slot_rect: vec4<f32>,
    brow_plate_rect: vec4<f32>,
    alpine_badge_rect: vec4<f32>,
    model_silk_rect: vec4<f32>,
    upper_vfd_bezel_rect: vec4<f32>,
    upper_vfd_rect: vec4<f32>,
    chiclet_well_rect: vec4<f32>,
    lower_vfd_bezel_rect: vec4<f32>,
    lower_vfd_rect: vec4<f32>,
    knob_vol: vec4<f32>,
    optics: vec4<f32>,         // [unit_s, vfd_luminance, pwr_off_01, avg_radiosity]
    interact: vec4<f32>,       // [hovered_btn, hovered_knob, disc_in_01, split_y]
    buttons: array<vec4<f32>, 25>,
    btn_states: array<vec4<f32>, 25>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: Alpine7909Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_alpine: texture_2d<f32>;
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

const PI: f32 = 3.14159265;
const COPPER_CAP: f32 = 0.88;
const SLATE_CAP: f32 = 0.36;
const UP_W_RATIO: f32 = 510.0 / 568.0;

fn sq(x: f32) -> f32 { return x * x; }

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(123.34, 456.21));
    p += dot(p, p + vec2<f32>(45.32));
    return fract(p.x * p.y);
}

fn bead_noise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2<f32>(1.0, 0.0)), u.x),
               mix(hash21(i + vec2<f32>(0.0, 1.0)), hash21(i + vec2<f32>(1.0, 1.0)), u.x), u.y);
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
    return clamp((-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / max(2.0 * a, 1.0e-5), 0.0, cap);
}

fn srgb_to_hdr_cap(c: vec3<f32>, cap: f32) -> vec3<f32> {
    let l = vec3<f32>(srgb_ch_to_lin(c.r), srgb_ch_to_lin(c.g), srgb_ch_to_lin(c.b));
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

fn read_disp_uv(u: f32, v: f32) -> vec3<f32> {
    return max(textureSampleLevel(t_disp, s_lin, vec2<f32>(clamp(u, 0.0, 1.0), clamp(v, 0.0, 1.0)), 0.0).rgb, vec3<f32>(0.0));
}

fn read_disp_full(px: f32, py: f32, rect: vec4<f32>) -> vec3<f32> {
    let dims = textureDimensions(t_disp);
    let lx = px - rect.x;
    let ly = py - rect.y;
    if (abs(rect.z - f32(dims.x)) < 1.5 && abs(rect.w - f32(dims.y)) < 1.5) {
        let tx = clamp(i32(floor(lx)), 0, i32(dims.x) - 1);
        let ty = clamp(i32(floor(ly)), 0, i32(dims.y) - 1);
        return max(textureLoad(t_disp, vec2<i32>(tx, ty), 0).rgb, vec3<f32>(0.0));
    }
    return read_disp_uv(lx / max(rect.z, 1.0), ly / max(rect.w, 1.0));
}

fn read_deck_silk(px: f32, py: f32, deck: vec4<f32>) -> f32 {
    let d = textureDimensions(t_silk);
    let ix = i32(floor(px - deck.x));
    let iy = i32(floor(py - deck.y));
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_silk, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn snap_decal_rect(rect: vec4<f32>, tex: texture_2d<f32>) -> vec4<f32> {
    if (rect.z <= 1.0 || rect.w <= 1.0) { return vec4<f32>(0.0); }
    let d = textureDimensions(tex);
    let ar = f32(d.x) / max(f32(d.y), 1.0);
    let dh = max(round(rect.w), 1.0);
    return vec4<f32>(round(rect.x), round(rect.y), max(dh * ar, 1.0), dh);
}

fn blend_decal(base_col: vec3<f32>, px: f32, py: f32, sr: vec4<f32>, s_pm: vec4<f32>, sh_a: f32) -> vec3<f32> {
    var col = base_col;
    let su = (px - sr.x) / max(sr.z, 1.0);
    let sv = (py - 1.2 - sr.y) / max(sr.w, 1.0);
    if (su >= 0.0 && su <= 1.0 && sv >= 0.0 && sv <= 1.0) {
        col *= (1.0 - clamp(sh_a * 0.48, 0.0, 0.58));
    }
    let u = (px - sr.x) / max(sr.z, 1.0);
    let v = (py - sr.y) / max(sr.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.96));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_rgb.r, 1.08), aces_inv_ch(lin_rgb.g, 1.08), aces_inv_ch(lin_rgb.b, 1.08));
        return min(col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a, vec3<f32>(1.12));
    }
    return col;
}

fn read_cavity_radiance(u_norm: f32) -> vec3<f32> {
    let z = clamp(u_norm, 0.0, 1.0) * 3.0;
    let i0 = u32(floor(z));
    let i1 = min(i0 + 1u, 3u);
    let f = fract(z);
    let c0 = u_fp.cavity_radiance[i0];
    let c1 = u_fp.cavity_radiance[i1];
    return mix(c0.rgb * c0.w, c1.rgb * c1.w, f);
}

fn shade_copper_cage(px: f32, py: f32, dk: vec4<f32>, s: f32, al_tex: vec4<f32>, al_g: vec2<f32>) -> vec3<f32> {
    let u = clamp((px - dk.x) / max(dk.z, 1.0), 0.0, 1.0);
    let v = clamp((py - dk.y) / max(dk.w, 1.0), 0.0, 1.0);
    let c_dark = srgb_to_hdr_cap(vec3<f32>(0.337, 0.149, 0.063), COPPER_CAP); // #562610
    let c_mid = srgb_to_hdr_cap(vec3<f32>(0.722, 0.384, 0.204), COPPER_CAP);  // #B86234
    let c_hi = srgb_to_hdr_cap(vec3<f32>(0.918, 0.616, 0.424), COPPER_CAP);   // #EA9D6C
    let grain = (clamp(dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722)) / 0.016, 0.72, 1.28) - 1.0) * 0.28 + (al_tex.a - 0.5) * 0.10;
    let sheen = 0.60 + 0.30 * exp(-sq((v - 0.16) * 2.0)) + 0.22 * exp(-sq((u - 0.25) * 2.4)) - 0.20 * pow(v, 1.5);
    var col = mix(c_dark, c_mid, clamp(sheen, 0.0, 1.0));
    col = mix(col, c_hi, clamp((sheen - 0.78) * 1.9, 0.0, 1.0)) * (1.0 + grain);
    let n_cu = normalize(vec3<f32>(-al_g.x * 0.24, -al_g.y * 1.7, 1.0));
    col += c_hi * (pow(max(dot(n_cu, normalize(vec3<f32>(-0.24, -0.58, 1.78))), 0.0), 20.0) * 0.06);
    col += c_hi * (exp(-sq((py - dk.y - 1.2) / max(0.85 * s, 0.65))) * 0.34 + exp(-sq((px - dk.x - 1.2) / max(0.85 * s, 0.65))) * 0.22);
    return clamp(col, vec3<f32>(0.0), vec3<f32>(COPPER_CAP));
}

fn shade_slate_fascia(px: f32, py: f32, rect: vec4<f32>, s: f32, al_tex: vec4<f32>, al_g: vec2<f32>) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_hdr_cap(vec3<f32>(0.118, 0.130, 0.153), SLATE_CAP); // #1E2127 Alpine bead-blasted slate
    let bead = (bead_noise(vec2<f32>(px * 0.45, py * 0.45)) - 0.5) * 0.06;
    let grain = (clamp(dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722)) / 0.016, 0.74, 1.26) - 1.0) * 0.24 + (al_tex.a - 0.5) * 0.08 + bead;
    let sheen = 0.019 * exp(-sq((u * 0.55 + v * 0.45 - 0.36) * 2.4)) + 0.015 * exp(-sq((v - 0.09) * 4.2));
    var m = base * (1.0 + grain) + vec3<f32>(0.76, 0.80, 0.84) * sheen;
    let n_al = normalize(vec3<f32>(-al_g.x * 0.22, -al_g.y * 1.4, 1.0));
    m += vec3<f32>(0.014, 0.016, 0.019) * clamp(pow(max(dot(n_al, normalize(vec3<f32>(-0.22, -0.58, 1.78))), 0.0), 22.0), 0.0, 0.40);
    m += vec3<f32>(0.11, 0.12, 0.14) * exp(-sq((py - rect.y - 1.0) / max(0.8 * s, 0.65))) * 0.30;
    m *= (1.0 - 0.28 * smoothstep(3.5 * s, 0.0, (rect.y + rect.w) - py));
    return clamp(m, vec3<f32>(0.0), vec3<f32>(SLATE_CAP));
}

fn shade_stepped_knob(base_col: vec3<f32>, px: f32, py: f32, k: vec4<f32>, s: f32, lum_s: f32, is_hov: bool) -> vec3<f32> {
    var col = base_col;
    let p = vec2<f32>(px - k.x, py - k.y);
    let d = length(p);
    let r = k.z;
    if (r < 4.0 || d > r + 13.0 * s) { return col; }
    let em = srgb_to_hdr_cap(vec3<f32>(0.063, 0.918, 0.306), 1.48);
    let well_r = r + 8.0 * s;
    if (d < well_r + 1.8 * s) {
        col = mix(col, vec3<f32>(0.004, 0.006, 0.005), smoothstep(well_r + 1.2 * s, well_r - 0.6 * s, d) * 0.92);
    }
    let halo_d = abs(d - (r + 3.6 * s));
    col += em * ((1.0 - smoothstep(1.2 * s, 2.4 * s, halo_d)) * select(0.75, 1.18, is_hov) + exp(-max(halo_d - 1.2 * s, 0.0) / max(3.6 * s, 1.2)) * 0.22) * lum_s;

    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let ang = atan2(p.y, p.x);
        let l_key = normalize(vec3<f32>(-0.32, -0.58, 0.75));
        let face_r = r * 0.66;
        let knurl = 0.5 + 0.5 * cos(ang * 44.0);
        var kc = srgb_to_hdr_cap(vec3<f32>(0.13, 0.14, 0.16), SLATE_CAP);
        if (d >= face_r) {
            let rad_d = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let n = normalize(vec3<f32>(rad_d * 0.76, 0.65));
            let diff = 0.34 + 0.66 * max(dot(n, l_key), 0.0);
            let spec = ggx_spec(n, vec3<f32>(0.0, 0.0, 1.0), l_key, 0.26) * 0.22;
            kc = srgb_to_hdr_cap(vec3<f32>(0.165, 0.175, 0.20), SLATE_CAP) * diff * (0.76 + 0.34 * knurl) + vec3<f32>(spec);
        } else {
            let n = normalize(vec3<f32>((p / max(r, 1.0)) * 0.18, 0.98));
            kc = srgb_to_hdr_cap(vec3<f32>(0.095, 0.105, 0.122), SLATE_CAP) * (0.46 + 0.54 * max(dot(n, l_key), 0.0));
            kc += vec3<f32>(0.16, 0.17, 0.18) * exp(-sq((d - face_r + 1.2 * s) / max(0.9 * s, 0.6))) * 0.52;
        }
        let p_ang = -PI * 0.5 + (k.w - 0.5) * 4.7123889;
        let dir = vec2<f32>(cos(p_ang), sin(p_ang));
        let proj = dot(p, dir);
        let perp = abs(dot(p, vec2<f32>(-dir.y, dir.x)));
        if (proj >= r * 0.22 && proj <= r * 0.62 && perp <= max(1.6 * s, 0.95)) {
            kc = mix(kc, vec3<f32>(0.92, 0.96, 0.94), 0.96);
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
        return vec4<f32>(read_disp_full(px, py, u_fp.lower_vfd_rect), 1.0);
    }

    let dk = u_fp.deck_rect;
    let uf = u_fp.upper_fascia;
    let lf = u_fp.lower_fascia;
    let s = max(u_fp.optics.x, 0.25);
    let lum_s = clamp(u_fp.optics.y, 0.55, 1.35) * select(1.0, 0.16, u_fp.optics.z > 0.5);
    let avg_rad = clamp(u_fp.optics.w, 0.0, 1.0);
    let hov_b = i32(round(u_fp.interact.x));
    let hov_k = i32(round(u_fp.interact.y));
    let disc_in = u_fp.interact.z > 0.5;
    let split_y = u_fp.interact.w;
    let silk_a = read_deck_silk(px, py, dk);

    let em_hdr = srgb_to_hdr_cap(vec3<f32>(0.063, 0.918, 0.306), 1.50);
    let chiclet_em = srgb_to_hdr_cap(vec3<f32>(0.063, 0.847, 0.345), 1.42); // #10D858
    let deck_c = dk.xy + dk.zw * 0.5;
    let d_deck = sd_round_box(vec2<f32>(px, py) - deck_c, dk.zw * 0.5, 7.0 * s);

    // Uniform texture sampling before any early return.
    let s_alp_r = snap_decal_rect(u_fp.alpine_badge_rect, t_decal_alpine);
    let s_mod_r = snap_decal_rect(u_fp.model_silk_rect, t_decal_model);
    let uv_alp = clamp(vec2<f32>((px - s_alp_r.x) / max(s_alp_r.z, 1.0), (py - s_alp_r.y) / max(s_alp_r.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
    let uv_mod = clamp(vec2<f32>((px - s_mod_r.x) / max(s_mod_r.z, 1.0), (py - s_mod_r.y) / max(s_mod_r.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
    let t_alp = textureSampleLevel(t_decal_alpine, s_decal, uv_alp, 0.0);
    let t_alp_sh = textureSampleLevel(t_decal_alpine, s_decal, clamp(uv_alp - vec2<f32>(0.0, 1.2 / max(s_alp_r.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).a;
    let t_mod = textureSampleLevel(t_decal_model, s_decal, uv_mod, 0.0);
    let t_mod_sh = textureSampleLevel(t_decal_model, s_decal, clamp(uv_mod - vec2<f32>(0.0, 1.2 / max(s_mod_r.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).a;
    let m_uv = vec2<f32>((px - dk.x) / max(300.0 * s, 120.0), (py - dk.y) / max(300.0 * s, 120.0));
    let al_tex = textureSampleLevel(t_mat_al_black, s_mat, m_uv, 0.0);
    let al_g = vec2<f32>(dpdx(al_tex.a), dpdy(al_tex.a));

    var bg = mix(srgb_to_hdr_cap(vec3<f32>(0.020, 0.023, 0.028), 0.12), srgb_to_hdr_cap(vec3<f32>(0.007, 0.009, 0.012), 0.06), in.uv.y);
    let sh_d = sd_round_box(vec2<f32>(px, py) - (deck_c + vec2<f32>(0.0, 16.0 * s)), dk.zw * 0.5, 14.0 * s);
    bg *= (1.0 - 0.78 * (1.0 - smoothstep(-2.0 * s, 28.0 * s, sh_d)));
    if (d_deck > 1.0) { return vec4<f32>(bg, 1.0); }

    // 1. Brushed electrolytic copper-plated outer competition cage + twin slate-black 1-DIN noses.
    var col = shade_copper_cage(px, py, dk, s, al_tex, al_g);
    let d_uf = sd_round_box(vec2<f32>(px, py) - (uf.xy + uf.zw * 0.5), uf.zw * 0.5, 4.5 * s);
    let d_lf = sd_round_box(vec2<f32>(px, py) - (lf.xy + lf.zw * 0.5), lf.zw * 0.5, 4.5 * s);
    if (d_uf < 0.8) { col = mix(col, shade_slate_fascia(px, py, uf, s, al_tex, al_g), 1.0 - smoothstep(-0.6, 0.6, d_uf)); }
    if (d_lf < 0.8) { col = mix(col, shade_slate_fascia(px, py, lf, s, al_tex, al_g), 1.0 - smoothstep(-0.6, 0.6, d_lf)); }

    // Inter-DIN recessed shadow seam with hairline copper reveal.
    if (abs(py - split_y) < 3.2) {
        let cu_line = srgb_to_hdr_cap(vec3<f32>(0.76, 0.42, 0.22), COPPER_CAP);
        col = mix(col, select(vec3<f32>(0.006, 0.005, 0.005), cu_line, abs(py - split_y) < 0.8), 1.0 - smoothstep(1.2, 3.2, abs(py - split_y)));
    }

    // 2. Upper 7909J fold-flat pull-out carry handle seam & latch hinges.
    let bh_r = u_fp.bensi_handle_rect;
    let d_bh = sd_round_box(vec2<f32>(px, py) - (bh_r.xy + bh_r.zw * 0.5), bh_r.zw * 0.5, 3.0 * s);
    if (d_bh < 1.2 * s) {
        let rim = exp(-sq(d_bh / max(0.85 * s, 0.6)));
        col *= (1.0 - 0.50 * rim);
        if (d_bh < 0.0) {
            let latch = abs(px - (bh_r.x + 28.0 * s)) < 2.0 * s || abs(px - (bh_r.x + bh_r.z - 28.0 * s)) < 2.0 * s;
            col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.075, 0.084, 0.100), 0.18), 0.72);
            if (latch) { col *= 0.28; }
        }
    }

    // Felt-lipped CD loading slot + emerald DISC IN optical pip.
    let cd = u_fp.cd_slot_rect;
    let d_cd = sd_round_box(vec2<f32>(px, py) - (cd.xy + cd.zw * 0.5), cd.zw * 0.5, 2.5 * s);
    if (d_cd < 1.2 * s) {
        col = mix(col, vec3<f32>(0.005, 0.006, 0.008), 1.0 - smoothstep(-0.5, 0.5, d_cd));
        let slit_d = abs(py - (cd.y + cd.w * 0.5));
        if (slit_d < 3.4 * s && px > cd.x + 12.0 * s && px < cd.x + cd.z - 32.0 * s) {
            col *= 0.18;
        }
        let pip_d = length(vec2<f32>(px - (cd.x + cd.z - 16.0 * s), py - (cd.y + cd.w * 0.5)));
        if (disc_in) { col += em_hdr * exp(-sq(pip_d / max(2.8 * s, 1.2))) * 1.42 * lum_s; }
    }

    // Lower 3347 dark obsidian display brow plate for razor-sharp champagne-silver decals.
    let br_r = u_fp.brow_plate_rect;
    let d_br = sd_round_box(vec2<f32>(px, py) - (br_r.xy + br_r.zw * 0.5), br_r.zw * 0.5, 3.0 * s);
    if (d_br < 0.8) {
        col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.024, 0.027, 0.033), 0.06), 1.0 - smoothstep(-0.5, 0.5, d_br));
    }

    // 3. Upper 7909J + Lower 3347 smoked-emerald VFD bezels & dual zero-leak cutouts.
    let uvb = u_fp.upper_vfd_bezel_rect;
    let uvr = u_fp.upper_vfd_rect;
    let lvb = u_fp.lower_vfd_bezel_rect;
    let lvr = u_fp.lower_vfd_rect;
    let d_uvb = sd_round_box(vec2<f32>(px, py) - (uvb.xy + uvb.zw * 0.5), uvb.zw * 0.5, 4.0 * s);
    let d_lvb = sd_round_box(vec2<f32>(px, py) - (lvb.xy + lvb.zw * 0.5), lvb.zw * 0.5, 4.5 * s);
    if (d_uvb < 14.0 * s) {
        col += read_cavity_radiance(clamp((px - uvr.x) / max(uvr.z, 1.0), 0.0, 1.0)) * exp(-max(d_uvb, 0.0) / max(5.5 * s, 1.6)) * 0.16;
    }
    if (d_lvb < 16.0 * s) {
        col += read_cavity_radiance(clamp((px - lvr.x) / max(lvr.z, 1.0), 0.0, 1.0)) * exp(-max(d_lvb, 0.0) / max(6.2 * s, 1.8)) * 0.20;
    }
    if (d_uvb < 0.8) {
        col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.018, 0.024, 0.022), 0.10), 1.0 - smoothstep(-0.5, 0.5, d_uvb));
    }
    if (d_lvb < 0.8) {
        col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.018, 0.024, 0.022), 0.10), 1.0 - smoothstep(-0.5, 0.5, d_lvb));
    }

    let td = vec2<f32>(textureDimensions(t_disp));
    let sheen_g = clamp(avg_rad * 2.5, 0.0, 1.0);
    let d_uvr = sd_round_box(vec2<f32>(px, py) - (uvr.xy + uvr.zw * 0.5), uvr.zw * 0.5, 2.0 * s);
    if (d_uvr < 0.5) {
        let up_u = clamp((px - uvr.x) / max(uvr.z, 1.0), 0.0, 1.0);
        let up_v = clamp((py - uvr.y) / max(uvr.w, 1.0), 0.0, 1.0);
        let u_max = max(floor(td.x * UP_W_RATIO) - 0.5, 0.5) / max(td.x, 1.0);
        let v_max = max(floor(td.y * 0.24) - 0.5, 0.5) / max(td.y, 1.0);
        let tex_u = mix(0.5 / max(td.x, 1.0), u_max, up_u);
        let tex_v = mix(0.5 / max(td.y, 1.0), v_max, up_v);
        let sheen = exp(-sq((up_u * 0.40 + up_v * 0.85 - 0.18) * 5.0)) * 0.016 * sheen_g;
        col = read_disp_uv(tex_u, tex_v) + vec3<f32>(0.72, 1.00, 0.82) * sheen;
    }
    let d_lvr = sd_round_box(vec2<f32>(px, py) - (lvr.xy + lvr.zw * 0.5), lvr.zw * 0.5, 2.2 * s);
    if (d_lvr < 0.5) {
        let lo_u = clamp((px - lvr.x) / max(lvr.z, 1.0), 0.0, 1.0);
        let lo_v = clamp((py - lvr.y) / max(lvr.w, 1.0), 0.0, 1.0);
        let v_min = (ceil(td.y * 0.26) + 0.5) / max(td.y, 1.0);
        let v_max = max(td.y - 0.5, 0.5) / max(td.y, 1.0);
        let tex_u = mix(0.5 / max(td.x, 1.0), max(td.x - 0.5, 0.5) / max(td.x, 1.0), lo_u);
        let tex_v = mix(v_min, v_max, lo_v);
        let sheen = exp(-sq((lo_u * 0.42 + lo_v * 0.86 - 0.18) * 5.0)) * 0.018 * sheen_g;
        col = read_disp_uv(tex_u, tex_v) + vec3<f32>(0.72, 1.00, 0.82) * sheen;
    }

    // 4. Recessed polycarbonate chiclet well for the 6 signature translucent emerald square keys (1..6).
    let cw = u_fp.chiclet_well_rect;
    let d_cw = sd_round_box(vec2<f32>(px, py) - (cw.xy + cw.zw * 0.5), cw.zw * 0.5, 4.5 * s);
    if (d_cw < 1.2 * s) {
        col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.016, 0.026, 0.022), 0.08) + em_hdr * 0.026 * lum_s, 1.0 - smoothstep(-0.5, 0.5, d_cw));
    }

    // 5. All 25 controls: iconic glowing translucent emerald chiclets (5..10) with DARK numeral ink.
    var in_btn = false;
    var in_chiclet = false;
    var btn_tint = em_hdr;
    var btn_on = 0.0;
    for (var i = 0; i < 25; i = i + 1) {
        let b = u_fp.buttons[i];
        let bc = (b.xy + b.zw) * 0.5;
        let bh = (b.zw - b.xy) * 0.5;
        let is_hov = hov_b == i;
        let st = u_fp.btn_states[i];
        if (i >= 5 && i <= 10) {
            let d_ch = sd_round_box(vec2<f32>(px, py) - bc, bh, 4.2 * s);
            if (d_ch < 3.0 * s) {
                col += chiclet_em * exp(-max(d_ch, 0.0) / max(2.4 * s, 1.0)) * mix(0.24, 0.46, max(st.x, select(0.0, 0.8, is_hov))) * lum_s;
                if (d_ch < 0.75) {
                    in_btn = true;
                    in_chiclet = true;
                    btn_on = st.x;
                    let bv = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);
                    let rn = length((vec2<f32>(px, py) - bc) / max(bh, vec2<f32>(1.0)));
                    let sss = exp(-rn * rn * 1.15);
                    let drive = mix(0.68, 1.12, max(st.x, select(0.0, 0.9, is_hov))) * lum_s;
                    var key_c = mix(chiclet_em * 0.58, chiclet_em * 1.18, sss) * (1.08 - 0.22 * bv) * drive;
                    let rim = exp(-sq((d_ch + 1.4 * s) / max(1.1 * s, 0.75)));
                    key_c += vec3<f32>(0.36, 1.00, 0.58) * rim * 0.38 * drive;
                    col = mix(col, min(key_c, vec3<f32>(1.65)), 1.0 - smoothstep(-0.5, 0.5, d_ch));
                }
            }
        } else {
            let d_b = sd_round_box(vec2<f32>(px, py) - bc, bh, 3.0 * s);
            if (d_b < 0.8) {
                in_btn = true;
                btn_on = st.x;
                btn_tint = srgb_to_hdr_cap(st.yzw, 1.55);
                let yn = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);
                var kc = srgb_to_hdr_cap(select(vec3<f32>(0.105, 0.118, 0.136), vec3<f32>(0.165, 0.180, 0.202), is_hov), SLATE_CAP) * (1.12 - 0.26 * yn);
                kc += mix(vec3<f32>(0.05, 0.07, 0.065), btn_tint * 0.36 * lum_s, select(0.22, 0.75, is_hov)) * exp(-sq(d_b / max(0.95 * s, 0.65)));
                if (i <= 4 || i == 11 || i == 12 || i == 13 || i == 14 || i == 15 || i >= 21) {
                    let pip_d = length(vec2<f32>(px - (b.z - 8.5 * s), py - (b.y + 7.5 * s)));
                    kc += btn_tint * exp(-sq(pip_d / max(2.2 * s, 1.0))) * st.x * 1.42 * lum_s;
                }
                col = mix(col, kc, 1.0 - smoothstep(-0.5, 0.5, d_b));
            }
        }
    }

    // 6. Left stepped rotary encoder, brand emblems, and crisp silkscreen/numeral ink.
    col = shade_stepped_knob(col, px, py, u_fp.knob_vol, s, lum_s, hov_k == 0);
    col = blend_decal(col, px, py, s_alp_r, t_alp, t_alp_sh);
    col = blend_decal(col, px, py, s_mod_r, t_mod, t_mod_sh);

    if (silk_a > 0.01) {
        let chassis_ink = srgb_to_hdr_cap(vec3<f32>(0.84, 0.86, 0.84), 0.82);
        let chiclet_dark_ink = srgb_to_hdr_cap(vec3<f32>(0.035, 0.065, 0.045), 0.08);
        let key_ink = mix(srgb_to_hdr_cap(vec3<f32>(0.42, 0.70, 0.52), 0.56), mix(em_hdr * 1.05, btn_tint * 1.24, 0.42 * btn_on), lum_s);
        let ink_col = select(select(chassis_ink, key_ink, in_btn), chiclet_dark_ink, in_chiclet);
        col = mix(col, ink_col, silk_a * 0.96);
    }

    col = mix(bg, col, 1.0 - smoothstep(-0.6, 0.8, d_deck));
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(6.0)), 1.0);
}
