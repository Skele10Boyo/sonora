// Bespoke Photorealistic 2.5D Single-DIN Shader: Kenwood eXcelon KDC-X969 (3D MASK)
// 2-Piece Articulated Chassis:
//   - Upper Motorized Display Leaf (~78% height): dark titanium-gunmetal brushed aluminum
//     accented by a sculpted eXcelon crimson-anodized vertical trim wing (#C81D3B / #FF5C77)
//   - 3 px recessed 3D MASK hinge seam
//   - Lower Sculpted Satin-Silver Soft-Key Skirt (~22% height): clear brushed silver aluminum
// Switchable Crimson Red (#F43F5E) / Emerald Green (#34D399) key & encoder halo illumination,
// crisp KENWOOD red-triangle + eXcelon MASK D.S.P. SPECTRUM decals, 4-zone cavity radiosity,
// left rotary jog encoder, 6 lower soft-keys, right 4-way silver-ringed rocker, ATT/ILLUM/DISP/DIM.

struct KenwoodKdcUniform {
    canvas_and_mode: vec4<f32>,    // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    deck_rect: vec4<f32>,          // [dx, dy, dw, dh]
    upper_leaf: vec4<f32>,         // [x, y, w, h]
    lower_skirt: vec4<f32>,        // [x, y, w, h]
    crimson_wing: vec4<f32>,       // [x, y, w, h]
    kenwood_badge_rect: vec4<f32>, // [x, y, w, h]
    excelon_badge_rect: vec4<f32>, // [x, y, w, h]
    fl_bezel_rect: vec4<f32>,      // [x, y, w, h]
    fl_rect: vec4<f32>,            // [x, y, w, h]
    knob_vol: vec4<f32>,           // [cx, cy, r, vol_norm]
    rocker_circle: vec4<f32>,      // [cx, cy, r, _]
    optics: vec4<f32>,             // [unit_s, hinge_y, fl_brightness, audio_energy]
    state_a: vec4<f32>,            // [illum_mode, att_active, dimmer_on, disp_mode]
    interact: vec4<f32>,           // [hover_btn, hover_knob, hover_rocker, _]
    buttons: array<vec4<f32>, 10>,
    btn_active: array<vec4<f32>, 3>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: KenwoodKdcUniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_kenwood: texture_2d<f32>;
@group(0) @binding(6) var t_decal_excelon: texture_2d<f32>;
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
const GUNMETAL_CAP: f32 = 0.42;
const SILVER_CAP: f32 = 0.72;
const CRIMSON_CAP: f32 = 0.85;

fn sq(x: f32) -> f32 { return x * x; }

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
    let lin = vec3<f32>(srgb_ch_to_lin(c_srgb.r), srgb_ch_to_lin(c_srgb.g), srgb_ch_to_lin(c_srgb.b));
    return min(vec3<f32>(aces_inv_ch(lin.r, cap), aces_inv_ch(lin.g, cap), aces_inv_ch(lin.b, cap)), vec3<f32>(cap));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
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

fn read_btn_active(i: i32) -> bool {
    let idx = clamp(i, 0, 9);
    let g = u_fp.btn_active[idx / 4];
    let sub = idx % 4;
    if (sub == 0) { return g.x > 0.5; }
    if (sub == 1) { return g.y > 0.5; }
    if (sub == 2) { return g.z > 0.5; }
    return g.w > 0.5;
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

fn decal_uv(px: f32, py: f32, srect: vec4<f32>) -> vec2<f32> {
    return vec2<f32>((px - srect.x) / max(srect.z, 1.0), (py - srect.y) / max(srect.w, 1.0));
}

fn blend_decal(base_col: vec3<f32>, px: f32, py: f32, srect: vec4<f32>, s_pm: vec4<f32>, sh_a: f32) -> vec3<f32> {
    var col = base_col;
    let su = (px - srect.x) / max(srect.z, 1.0);
    let sv = (py - 1.5 - srect.y) / max(srect.w, 1.0);
    if (su >= 0.0 && su <= 1.0 && sv >= 0.0 && sv <= 1.0) {
        col *= (1.0 - clamp(sh_a * 0.50, 0.0, 0.62));
    }
    let u = (px - srect.x) / max(srect.z, 1.0);
    let v = (py - srect.y) / max(srect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.86));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_rgb.r, 0.90), aces_inv_ch(lin_rgb.g, 0.90), aces_inv_ch(lin_rgb.b, 0.90));
        col = col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return min(col, vec3<f32>(0.92));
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

fn shade_gunmetal_leaf(px: f32, py: f32, rect: vec4<f32>, s: f32, al_tex: vec4<f32>, al_grad: vec2<f32>) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_hdr_cap(vec3<f32>(0.130, 0.145, 0.172), GUNMETAL_CAP);
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let al_ratio = clamp(al_lum / 0.0162, 0.72, 1.28);
    let grain = (al_ratio - 1.0) * 0.30 + (al_tex.a - 0.5) * 0.09;
    let sheen = 0.018 * exp(-sq((u * 0.65 + v * 0.45 - 0.34) * 2.8)) + 0.015 * exp(-sq((v - 0.12) * 3.8));
    var col = base * (1.0 + grain) + vec3<f32>(0.76, 0.80, 0.88) * sheen;
    let n_al = normalize(vec3<f32>(-al_grad.x * 0.24, -al_grad.y * 1.7, 1.0));
    col += vec3<f32>(0.012, 0.014, 0.017) * clamp(pow(max(dot(n_al, normalize(vec3<f32>(-0.22, -0.58, 1.78))), 0.0), 22.0), 0.0, 0.42);
    let top_hi = exp(-sq((py - rect.y - 1.0) / max(0.8 * s * 0.6, 0.7)));
    let bot_ao = smoothstep(3.5 * s, 0.0, (rect.y + rect.w) - py);
    col += vec3<f32>(0.12, 0.13, 0.15) * top_hi * 0.26;
    col *= (1.0 - 0.30 * bot_ao);
    return clamp(col, vec3<f32>(0.0), vec3<f32>(GUNMETAL_CAP));
}

fn shade_silver_skirt(px: f32, py: f32, rect: vec4<f32>, s: f32, sil_tex: vec4<f32>, sil_grad: vec2<f32>) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_hdr_cap(vec3<f32>(0.68, 0.70, 0.74), SILVER_CAP);
    let sil_lum = dot(sil_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let sil_ratio = clamp(sil_lum / 0.4958, 0.85, 1.15);
    let grain = (sil_ratio - 1.0) * 0.42 + (sil_tex.a - 0.5) * 0.05;
    let sheen = 0.84 + 0.16 * exp(-sq((v - 0.24) * 2.5)) + 0.06 * exp(-sq((u - 0.42) * 2.4)) - 0.14 * pow(v, 1.6);
    var col = base * sheen * (1.0 + grain);
    let n_sil = normalize(vec3<f32>(-sil_grad.x * 0.20, -sil_grad.y * 1.4, 1.0));
    col += vec3<f32>(0.036, 0.038, 0.042) * clamp(pow(max(dot(n_sil, normalize(vec3<f32>(-0.20, -0.56, 1.78))), 0.0), 18.0), 0.0, 0.45);
    let top_hi = exp(-sq((py - rect.y - 1.0) / max(0.8 * s * 0.6, 0.7)));
    let bot_ao = smoothstep(3.0 * s, 0.0, (rect.y + rect.w) - py);
    col += vec3<f32>(0.18, 0.19, 0.21) * top_hi * 0.30;
    col *= (1.0 - 0.30 * bot_ao);
    return clamp(col, vec3<f32>(0.0), vec3<f32>(SILVER_CAP));
}

fn shade_crimson_wing(px: f32, py: f32, wr: vec4<f32>, s: f32, al_tex: vec4<f32>) -> vec3<f32> {
    let u = clamp((px - wr.x) / max(wr.z, 1.0), 0.0, 1.0);
    let v = clamp((py - wr.y) / max(wr.w, 1.0), 0.0, 1.0);
    let c_base = srgb_to_hdr_cap(vec3<f32>(0.784, 0.114, 0.231), CRIMSON_CAP); // #C81D3B
    let c_hi = srgb_to_hdr_cap(vec3<f32>(1.000, 0.361, 0.467), CRIMSON_CAP);   // #FF5C77
    let c_sh = srgb_to_hdr_cap(vec3<f32>(0.34, 0.04, 0.10), CRIMSON_CAP);
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let grain = (clamp(al_lum / 0.0162, 0.76, 1.24) - 1.0) * 0.20;
    var col = mix(c_sh, c_base, 0.35 + 0.65 * (1.0 - abs(u - 0.35) * 1.4));
    col = mix(col, c_hi, exp(-sq((u - 0.22) * 5.2)) * 0.65 + exp(-sq((v - 0.14) * 3.8)) * 0.25);
    col *= (1.0 + grain);
    // Vertical sculpted ridge line along the wing
    let rib = exp(-sq((u - 0.56) * 12.0));
    col = mix(col, c_hi, rib * 0.40);
    let right_ao = smoothstep(2.5 * s, 0.0, wr.x + wr.z - px);
    col *= (1.0 - 0.45 * right_ao);
    return clamp(col, vec3<f32>(0.0), vec3<f32>(CRIMSON_CAP));
}

fn shade_encoder_knob(base_col: vec3<f32>, px: f32, py: f32, k: vec4<f32>, s: f32, illum: vec3<f32>, is_hov: bool) -> vec3<f32> {
    var col = base_col;
    let p = vec2<f32>(px - k.x, py - k.y);
    let d = length(p);
    let r = k.z;
    if (r < 4.0 || d > r + 13.0 * s) { return col; }

    let well_r = r + 7.5 * s;
    if (d < well_r + 2.0 * s) {
        col = mix(col, vec3<f32>(0.004, 0.005, 0.008), smoothstep(well_r + 1.5 * s, well_r - 0.6 * s, d) * 0.90);
    }
    // Switchable translucent acrylic halo ring (Crimson / Emerald)
    let halo_mid = r + 3.6 * s;
    let halo_d = abs(d - halo_mid);
    let halo_core = 1.0 - smoothstep(1.3 * s, 2.4 * s, halo_d);
    let halo_spill = exp(-max(halo_d - 1.5 * s, 0.0) / max(3.6 * s, 1.4)) * 0.28;
    col += illum * (halo_core * select(1.18, 1.42, is_hov) + halo_spill);

    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let ang = atan2(p.y, p.x);
        let l_key = normalize(vec3<f32>(-0.34, -0.58, 0.74));
        let face_r = r * 0.72;
        let knurl = 0.5 + 0.5 * cos(ang * 52.0);
        let chrome = srgb_to_hdr_cap(vec3<f32>(0.68, 0.72, 0.78), SILVER_CAP);
        var kc = chrome;
        if (d >= r * 0.87) {
            let rad_d = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let n = normalize(vec3<f32>(rad_d * 0.78, 0.62));
            let spec = ggx_spec(n, vec3<f32>(0.0, 0.0, 1.0), l_key, 0.20) * 0.28;
            kc = chrome * (0.48 + 0.52 * max(dot(n, l_key), 0.0)) + vec3<f32>(spec * 0.5);
        } else if (d >= face_r) {
            let rad_d = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let n = normalize(vec3<f32>(rad_d * 0.72, 0.70));
            let diff = 0.36 + 0.64 * max(dot(n, l_key), 0.0);
            kc = srgb_to_hdr_cap(vec3<f32>(0.24, 0.27, 0.32), GUNMETAL_CAP) * diff * (0.76 + 0.34 * knurl);
        } else {
            let conic = 0.78 + 0.22 * cos(ang * 2.0 + 0.7);
            let rings = 0.92 + 0.08 * sin(d * 2.6);
            kc = srgb_to_hdr_cap(vec3<f32>(0.20, 0.22, 0.26), GUNMETAL_CAP) * conic * rings;
            let ind_ang = (-0.75 + clamp(k.w, 0.0, 1.0) * 1.50) * PI;
            let ind_p = vec2<f32>(sin(ind_ang), -cos(ind_ang)) * (face_r * 0.62);
            let idist = length(p - ind_p);
            if (idist < 2.8 * s) {
                kc = mix(kc, illum * 1.45, 1.0 - smoothstep(1.1 * s, 2.0 * s, idist));
            }
        }
        col = mix(col, min(kc, vec3<f32>(0.76)), body_m);
    }
    return col;
}

fn shade_rocker(base_col: vec3<f32>, px: f32, py: f32, deck: vec4<f32>, rc: vec4<f32>, s: f32, illum: vec3<f32>, hov_q: i32) -> vec3<f32> {
    var col = base_col;
    let p = vec2<f32>(px - rc.x, py - rc.y);
    let d = length(p);
    let r = rc.z;
    if (r < 4.0 || d > r + 7.0 * s) { return col; }
    let l_key = normalize(vec3<f32>(-0.30, -0.58, 0.76));
    let well = 1.0 - smoothstep(r + 1.5 * s, r + 4.5 * s, d);
    col = mix(col, vec3<f32>(0.006, 0.008, 0.012), well * 0.78);
    // Illuminated perimeter accent slit inside bezel
    let rim_d = abs(d - (r + 1.6 * s));
    col += illum * (1.0 - smoothstep(0.6 * s, 1.4 * s, rim_d)) * 0.72;

    let rm = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (rm > 0.001) {
        let boss_r = r * 0.31;
        var kc = vec3<f32>(0.0);
        if (d < boss_r) {
            let n = normalize(vec3<f32>(p / max(boss_r, 1.0) * 0.35, 0.94));
            let base_b = srgb_to_hdr_cap(vec3<f32>(0.22, 0.24, 0.28), GUNMETAL_CAP);
            kc = base_b * (0.45 + 0.55 * max(dot(n, l_key), 0.0)) + vec3<f32>(0.03 * ggx_spec(n, vec3<f32>(0.0, 0.0, 1.0), l_key, 0.25));
        } else {
            let rad = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let ang = atan2(p.y, p.x);
            let q_id = select(select(3, 2, p.x < 0.0), select(0, 1, p.y >= 0.0), abs(p.y) >= abs(p.x));
            let is_h = hov_q == q_id;
            let ring_slope = (d - r * 0.65) / max(r * 0.35, 1.0);
            let n = normalize(vec3<f32>(rad * ring_slope * 0.55, 0.85));
            let base_s = srgb_to_hdr_cap(vec3<f32>(0.64, 0.67, 0.72), SILVER_CAP);
            kc = base_s * (0.46 + 0.54 * max(dot(n, l_key), 0.0)) * (0.94 + 0.06 * cos(ang * 2.0));
            // Crisp diagonal quadrant grooves
            let sep = min(abs(abs(p.x) - abs(p.y)), 99.0);
            if (sep < 1.2 * s) { kc *= 0.45; }
            if (is_h) { kc += illum * 0.14; }
            let scov = sample_deck_silk(px, py, deck);
            kc = mix(kc, illum * 1.15, scov * 0.96);
        }
        col = mix(col, min(kc, vec3<f32>(SILVER_CAP)), rm);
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
    let ul = u_fp.upper_leaf;
    let ls = u_fp.lower_skirt;
    let wr = u_fp.crimson_wing;
    let fl_b = u_fp.fl_bezel_rect;
    let fl = u_fp.fl_rect;
    let s = max(u_fp.optics.x, 0.35);
    let hinge_y = u_fp.optics.y;
    let is_emerald = u_fp.state_a.x > 0.5;
    let hov_btn = i32(round(u_fp.interact.x));
    let hov_knob = i32(round(u_fp.interact.y));
    let hov_rocker = i32(round(u_fp.interact.z));

    // Switchable physical illumination: eXcelon Crimson Red (#F43F5E) <-> Kenwood Emerald (#34D399)
    let illum = select(vec3<f32>(0.957, 0.247, 0.369), vec3<f32>(0.204, 0.827, 0.600), is_emerald);

    // Uniform control flow: sample optical material tiles + both decals (-0.45 mip bias)
    let mat_uv = vec2<f32>(px, py) / (300.0 * max(s, 0.75));
    let al_tex = textureSampleBias(t_mat_al_black, s_mat, mat_uv, -0.25);
    let al_grad = vec2<f32>(dpdx(al_tex.a), dpdy(al_tex.a));
    let sil_tex = textureSampleBias(t_mat_al_silver, s_mat, mat_uv, -0.25);
    let sil_grad = vec2<f32>(dpdx(sil_tex.a), dpdy(sil_tex.a));

    let srect_k = snap_decal_rect(u_fp.kenwood_badge_rect, t_decal_kenwood);
    let k_pm = textureSampleBias(t_decal_kenwood, s_decal, decal_uv(px, py, srect_k), -0.45);
    let k_sh = textureSampleBias(t_decal_kenwood, s_decal, decal_uv(px, py - 1.5, srect_k), -0.45).a;
    let srect_e = snap_decal_rect(u_fp.excelon_badge_rect, t_decal_excelon);
    let e_pm = textureSampleBias(t_decal_excelon, s_decal, decal_uv(px, py, srect_e), -0.45);
    let e_sh = textureSampleBias(t_decal_excelon, s_decal, decal_uv(px, py - 1.5, srect_e), -0.45).a;

    if (!is_fp) {
        return vec4<f32>(sample_display_crisp(px, py, fl), 1.0);
    }

    // Studio backdrop
    let bu = (in.uv.x - 0.5) * 1.9;
    let bv = (in.uv.y - 0.45) * 1.8;
    var col = mix(vec3<f32>(0.0020, 0.0024, 0.0036), vec3<f32>(0.0105, 0.0115, 0.0160), exp(-(bu * bu * 0.65 + bv * bv * 0.85)));
    let d_deck = sd_round_box(vec2<f32>(px, py) - (deck.xy + deck.zw * 0.5), deck.zw * 0.5, 5.0 * s);
    if (d_deck > 0.0) {
        let drop_sh = exp(-max(d_deck - 8.0 * s, 0.0) / max(32.0 * s, 6.0));
        col *= (1.0 - 0.72 * clamp(drop_sh, 0.0, 1.0));
        if (py > deck.y + deck.w) {
            let ft = exp(-((py - (deck.y + deck.w)) / max(26.0 * s, 6.0)));
            let xs = smoothstep(deck.x - 36.0 * s, deck.x + 56.0 * s, px) * smoothstep(deck.x + deck.z + 36.0 * s, deck.x + deck.z - 56.0 * s, px);
            col += illum * 0.020 * ft * xs;
        }
        return vec4<f32>(col, 1.0);
    }

    // Outer dark anodized DIN trim collar
    var chassis = srgb_to_hdr_cap(vec3<f32>(0.055, 0.062, 0.078), 0.16);
    chassis += vec3<f32>(0.06, 0.07, 0.09) * exp(-sq((py - deck.y - 1.0) / max(0.8 * s * 0.6, 0.7))) * 0.45;

    // 1. Upper Motorized 3D-MASK Gunmetal Leaf (~78% height)
    let d_ul = sd_round_box(vec2<f32>(px, py) - (ul.xy + ul.zw * 0.5), ul.zw * 0.5, 3.2 * s);
    if (d_ul < 0.75) {
        var uc = shade_gunmetal_leaf(px, py, ul, s, al_tex, al_grad);
        uc = blend_decal(uc, px, py, srect_k, k_pm, k_sh);
        uc = blend_decal(uc, px, py, srect_e, e_pm, e_sh);
        // Upper-right silkscreen & encoder/rocker sub-legends
        let scov_top = sample_deck_silk(px, py, deck);
        if (px > deck.x + 225.0 * s && py < deck.y + 44.0 * s) {
            uc = mix(uc, srgb_to_hdr_cap(vec3<f32>(0.84, 0.87, 0.92), 0.78), scov_top * 0.92);
        }
        if (px < deck.x + 150.0 * s && py > deck.y + 146.0 * s && py < deck.y + 165.0 * s) {
            uc = mix(uc, srgb_to_hdr_cap(vec3<f32>(0.82, 0.85, 0.90), 0.72), scov_top * 0.88);
        }
        if (px > deck.x + 780.0 * s && py > deck.y + 80.0 * s && py < deck.y + 180.0 * s) {
            uc = mix(uc, illum * 0.95, scov_top * 0.88);
        }

        // eXcelon crimson-anodized vertical left display wing
        let d_wr = sd_round_box(vec2<f32>(px, py) - (wr.xy + wr.zw * 0.5), wr.zw * 0.5, 2.5 * s);
        if (d_wr < 0.75) {
            uc = mix(uc, shade_crimson_wing(px, py, wr, s, al_tex), 1.0 - smoothstep(-0.4, 0.5, d_wr));
        }

        // Center Extra-Large Smoked-Glass FL Aperture + 4-Zone Cavity Bounce Radiosity
        let d_fb = sd_round_box(vec2<f32>(px, py) - (fl_b.xy + fl_b.zw * 0.5), fl_b.zw * 0.5, 4.0 * s);
        let cav = sample_cavity_radiance((px - fl.x) / max(fl.z, 1.0));
        if (d_fb > 0.0 && d_fb < 26.0 * s) {
            uc += min(cav * (0.032 * exp(-d_fb / max(9.5 * s, 1.0))), vec3<f32>(0.038));
        }
        if (d_fb < 1.5) {
            let rim_d = abs(d_fb);
            let bevel_hi = exp(-sq((py - fl_b.y) / max(1.6 * s, 0.9))) * 0.14;
            let rim = vec3<f32>(0.012, 0.016, 0.024) + vec3<f32>(bevel_hi) * (1.0 - smoothstep(0.0, 2.5 * s, rim_d)) + min(cav * 0.18, vec3<f32>(0.20));
            uc = mix(uc, rim, 1.0 - smoothstep(-0.5, 0.5, d_fb));
        }
        if (px >= fl.x && px < fl.x + fl.z && py >= fl.y && py < fl.y + fl.w) {
            uc = sample_display_crisp(px, py, fl);
        }

        // Left rotary encoder + Right 4-way silver-ringed rocker
        uc = shade_encoder_knob(uc, px, py, u_fp.knob_vol, s, illum, hov_knob == 0);
        uc = shade_rocker(uc, px, py, deck, u_fp.rocker_circle, s, illum, hov_rocker);

        // Upper leaf tactile keys: 0=ATT, 1=ILLUM, 8=DISP, 9=DIM
        for (var k_i = 0; k_i < 4; k_i = k_i + 1) {
            let bi = select(select(0, 1, k_i == 1), select(8, 9, k_i == 3), k_i >= 2);
            let b = u_fp.buttons[bi];
            let bc = 0.5 * (b.xy + b.zw);
            let bh = 0.5 * (b.zw - b.xy);
            let d_b = sd_round_box(vec2<f32>(px, py) - bc, bh, 2.4 * s);
            if (d_b < 1.2) {
                let bm = 1.0 - smoothstep(-0.5, 0.5, d_b);
                let is_hov = hov_btn == bi;
                let st_on = read_btn_active(bi);
                var kc = mix(srgb_to_hdr_cap(vec3<f32>(0.20, 0.22, 0.26), 0.34), srgb_to_hdr_cap(vec3<f32>(0.10, 0.11, 0.14), 0.22), (py - b.y) / max(b.w - b.y, 1.0));
                if (is_hov) { kc += vec3<f32>(0.04, 0.04, 0.05); }
                let d_slit = sd_round_box(vec2<f32>(px - bc.x, py - (b.y + 5.8 * s)), vec2<f32>(11.0 * s, 1.0 * s), 0.5);
                if (d_slit < 0.8) {
                    kc = mix(kc, illum * select(0.32, 1.48, st_on || is_hov), 1.0 - smoothstep(-0.4, 0.5, d_slit));
                }
                let sc = sample_deck_silk(px, py, deck);
                kc = mix(kc, select(vec3<f32>(0.84, 0.86, 0.90), illum * 1.25, st_on), sc * 0.95);
                uc = mix(uc, kc, bm);
            }
        }
        chassis = mix(chassis, uc, 1.0 - smoothstep(-0.5, 0.5, d_ul));
    }

    // 2. Crisp 3 px recessed 3D MASK hinge seam separating upper leaf and lower skirt
    if (abs(py - hinge_y) < 2.2) {
        chassis = mix(chassis, vec3<f32>(0.004, 0.005, 0.008), 1.0 - smoothstep(0.6, 2.2, abs(py - hinge_y)));
    }

    // 3. Lower Sculpted Satin-Silver Soft-Key Skirt (~22% height) with Keys 1..6
    let d_ls = sd_round_box(vec2<f32>(px, py) - (ls.xy + ls.zw * 0.5), ls.zw * 0.5, 2.8 * s);
    if (d_ls < 0.75) {
        var lc = shade_silver_skirt(px, py, ls, s, sil_tex, sil_grad);
        if (px < deck.x + 224.0 * s) {
            lc = mix(lc, srgb_to_hdr_cap(vec3<f32>(0.10, 0.12, 0.16), 0.18), sample_deck_silk(px, py, deck) * 0.88);
        }
        for (var bi = 2; bi <= 7; bi = bi + 1) {
            let b = u_fp.buttons[bi];
            let bc = 0.5 * (b.xy + b.zw);
            let bh = 0.5 * (b.zw - b.xy);
            let d_b = sd_round_box(vec2<f32>(px, py) - bc, bh, 2.4 * s);
            if (d_b < 2.2 * s) {
                lc *= (1.0 - 0.34 * exp(-max(d_b, 0.0) / max(1.6 * s, 0.8)));
            }
            if (d_b < 0.9) {
                let bm = 1.0 - smoothstep(-0.4, 0.5, d_b);
                let is_hov = hov_btn == bi;
                let st_on = read_btn_active(bi);
                let cv = (py - b.y) / max(b.w - b.y, 1.0);
                var kc = mix(srgb_to_hdr_cap(vec3<f32>(0.76, 0.78, 0.82), SILVER_CAP), srgb_to_hdr_cap(vec3<f32>(0.48, 0.50, 0.55), SILVER_CAP), cv);
                if (cv < 0.16) { kc += vec3<f32>(0.08, 0.085, 0.095); }
                if (is_hov) { kc += vec3<f32>(0.06, 0.06, 0.07); }
                // Active Crimson/Emerald slit LED along top edge of metallic soft-key
                let d_slit = sd_round_box(vec2<f32>(px - bc.x, py - (b.y + 5.8 * s)), vec2<f32>(16.0 * s, 1.1 * s), 0.5);
                if (d_slit < 0.9) {
                    kc = mix(kc, illum * select(0.32, 1.55, st_on || is_hov), 1.0 - smoothstep(-0.4, 0.5, d_slit));
                }
                let sc = sample_deck_silk(px, py, deck);
                kc = mix(kc, srgb_to_hdr_cap(vec3<f32>(0.08, 0.09, 0.12), 0.16), sc * 0.95);
                lc = mix(lc, kc, bm);
            }
        }
        chassis = mix(chassis, lc, 1.0 - smoothstep(-0.5, 0.5, d_ls));
    }

    col = mix(col, chassis, 1.0 - smoothstep(-0.5, 0.5, d_deck));
    return vec4<f32>(col, 1.0);
}
