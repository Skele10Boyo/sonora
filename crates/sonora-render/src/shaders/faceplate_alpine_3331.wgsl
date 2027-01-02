// Bespoke Photorealistic 2.5D 1-DIN Shader: 1991 Alpine 3331 Computer Graphic Equalizer
// Precision-extruded matte-black anodized aluminum fascia (#15181D) with crisp horizontal
// recessed extrusion rib grooves, 6 signature translucent emerald-green (#1EE878) square
// chiclet preset keys with rich subsurface diffusion, M.E.M.O. store key, 4-way BAND/LEVEL
// computer rocker, dual knurled Alpine rotary trims with emerald halo collars, and 4-zone
// live VFD cavity radiosity.
// Note: Zero WGSL reserved identifiers (no active/meta/target/filter/mod).

struct Alpine3331Uniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    inner_bezel_rect: vec4<f32>,
    chiclet_well_rect: vec4<f32>,
    alpine_badge_rect: vec4<f32>,
    model_silk_rect: vec4<f32>,
    vfd_bezel_rect: vec4<f32>,
    vfd_rect: vec4<f32>,
    rocker_housing_rect: vec4<f32>,
    optics: vec4<f32>,             // [unit_s, emerald_dimmer, pwr_off_01, avg_radiosity]
    interact: vec4<f32>,           // [hover_btn, hover_knob, mem_armed_01, sub_phase_lpf]
    knobs: array<vec4<f32>, 2>,
    buttons: array<vec4<f32>, 16>,
    btn_states: array<vec4<f32>, 16>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: Alpine3331Uniform;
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
const SLATE_CAP: f32 = 0.36;

fn sq(x: f32) -> f32 { return x * x; }

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(123.34, 456.21));
    p += dot(p, p + vec2<f32>(45.32));
    return fract(p.x * p.y);
}

fn value_noise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2<f32>(1.0, 0.0));
    let c = hash21(i + vec2<f32>(0.0, 1.0));
    let d = hash21(i + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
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

fn blend_decal(base_col: vec3<f32>, px: f32, py: f32, srect: vec4<f32>, s_pm: vec4<f32>, sh_a: f32) -> vec3<f32> {
    var col = base_col;
    let su = (px - srect.x) / max(srect.z, 1.0);
    let sv = (py - 1.2 - srect.y) / max(srect.w, 1.0);
    if (su >= 0.0 && su <= 1.0 && sv >= 0.0 && sv <= 1.0) {
        col *= (1.0 - clamp(sh_a * 0.50, 0.0, 0.62));
    }
    let u = (px - srect.x) / max(srect.z, 1.0);
    let v = (py - srect.y) / max(srect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.90));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_rgb.r, 0.92), aces_inv_ch(lin_rgb.g, 0.92), aces_inv_ch(lin_rgb.b, 0.92));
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

fn shade_rotary_knob(base_col: vec3<f32>, px: f32, py: f32, k: vec4<f32>, s: f32, dimmer: f32, is_hov: bool) -> vec3<f32> {
    var col = base_col;
    let p = vec2<f32>(px - k.x, py - k.y);
    let d = length(p);
    let r = k.z;
    if (r < 4.0 || d > r + 11.0 * s) { return col; }

    let emerald = srgb_to_hdr_cap(vec3<f32>(0.118, 0.910, 0.471), 1.48); // #1EE878
    let well_r = r + 6.5 * s;
    if (d < well_r + 1.8 * s) {
        col = mix(col, vec3<f32>(0.003, 0.005, 0.004), smoothstep(well_r + 1.2 * s, well_r - 0.6 * s, d) * 0.92);
    }
    // Signature Alpine Emerald illuminated acrylic collar ring.
    let halo_d = abs(d - (r + 3.0 * s));
    let halo_core = 1.0 - smoothstep(1.1 * s, 2.2 * s, halo_d);
    let halo_spill = exp(-max(halo_d - 1.2 * s, 0.0) / max(3.4 * s, 1.2)) * 0.28;
    col += emerald * (halo_core * select(0.92, 1.35, is_hov) + halo_spill) * dimmer;

    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let ang = atan2(p.y, p.x);
        let l_key = normalize(vec3<f32>(-0.34, -0.56, 0.75));
        let knurl = 0.5 + 0.5 * cos(ang * 40.0);
        let face_r = r * 0.70;
        var kc = srgb_to_hdr_cap(vec3<f32>(0.14, 0.15, 0.17), SLATE_CAP);
        if (d >= face_r) {
            let rad_d = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let n = normalize(vec3<f32>(rad_d * 0.76, 0.65));
            let diff = 0.34 + 0.66 * max(dot(n, l_key), 0.0);
            let spec = ggx_spec(n, vec3<f32>(0.0, 0.0, 1.0), l_key, 0.28) * 0.20;
            kc = srgb_to_hdr_cap(vec3<f32>(0.17, 0.18, 0.21), SLATE_CAP) * diff * (0.76 + 0.32 * knurl) + vec3<f32>(spec);
        } else {
            let rad_d = p / max(r, 1.0);
            let n = normalize(vec3<f32>(rad_d * 0.16, 0.98));
            let diff = 0.45 + 0.55 * max(dot(n, l_key), 0.0);
            kc = srgb_to_hdr_cap(vec3<f32>(0.095, 0.105, 0.122), SLATE_CAP) * diff;
            let ring = exp(-sq((d - face_r + 1.2 * s) / max(0.8 * s, 0.6)));
            kc += vec3<f32>(0.12, 0.13, 0.14) * ring * 0.52;
        }
        // Illuminated emerald pointer slit tracking knob.w across -135..+135 deg.
        let p_ang = -PI * 0.5 + (k.w - 0.5) * 4.7123889;
        let dir = vec2<f32>(cos(p_ang), sin(p_ang));
        let proj = dot(p, dir);
        let perp = abs(dot(p, vec2<f32>(-dir.y, dir.x)));
        if (proj >= r * 0.24 && proj <= r * 0.78 && perp <= max(1.4 * s, 0.9)) {
            kc = mix(kc, emerald * 1.65 * dimmer, 0.96);
        }
        col = mix(col, kc, body_m);
    }
    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = u_fp.canvas_and_mode.x;
    let vp_h = u_fp.canvas_and_mode.y;
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let px = in.uv.x * vp_w;
    let py = in.uv.y * vp_h;

    if (!is_fp) {
        return vec4<f32>(sample_display_crisp(px, py, u_fp.vfd_rect), 1.0);
    }

    let dk = u_fp.deck_rect;
    let ib = u_fp.inner_bezel_rect;
    let cw = u_fp.chiclet_well_rect;
    let s = max(u_fp.optics.x, 0.25);
    let dimmer = clamp(u_fp.optics.y, 0.25, 1.0) * select(1.0, 0.16, u_fp.optics.z > 0.5);
    let hov_b = i32(round(u_fp.interact.x));
    let hov_k = i32(round(u_fp.interact.y));
    let silk_a = sample_deck_silk(px, py, dk);

    let emerald_hdr = srgb_to_hdr_cap(vec3<f32>(0.118, 0.910, 0.471), 1.48); // #1EE878
    let emerald_soft = vec3<f32>(0.042, 0.880, 0.275);
    let deck_c = dk.xy + dk.zw * 0.5;
    let d_deck = sd_round_box(vec2<f32>(px, py) - deck_c, dk.zw * 0.5, 8.0 * s);

    // Pre-sample decals & anodized aluminum textures in uniform control flow.
    let s_alp_r = snap_decal_rect(u_fp.alpine_badge_rect, t_decal_alpine);
    let s_mod_r = snap_decal_rect(u_fp.model_silk_rect, t_decal_model);
    let uv_alp = vec2<f32>((px - s_alp_r.x) / max(s_alp_r.z, 1.0), (py - s_alp_r.y) / max(s_alp_r.w, 1.0));
    let uv_mod = vec2<f32>((px - s_mod_r.x) / max(s_mod_r.z, 1.0), (py - s_mod_r.y) / max(s_mod_r.w, 1.0));
    let t_alp = textureSampleLevel(t_decal_alpine, s_decal, clamp(uv_alp, vec2<f32>(0.0), vec2<f32>(1.0)), 0.0);
    let t_alp_sh = textureSampleLevel(t_decal_alpine, s_decal, clamp(uv_alp - vec2<f32>(0.0, 1.2 / max(s_alp_r.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).a;
    let t_mod = textureSampleLevel(t_decal_model, s_decal, clamp(uv_mod, vec2<f32>(0.0), vec2<f32>(1.0)), 0.0);
    let t_mod_sh = textureSampleLevel(t_decal_model, s_decal, clamp(uv_mod - vec2<f32>(0.0, 1.2 / max(s_mod_r.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).a;

    let mat_uv = vec2<f32>((px - ib.x) / max(320.0 * s, 120.0), (py - ib.y) / max(320.0 * s, 120.0));
    let al_tex = textureSampleLevel(t_mat_al_black, s_mat, mat_uv, 0.0);
    let al_dx = textureSampleLevel(t_mat_al_black, s_mat, mat_uv + vec2<f32>(0.004, 0.0), 0.0).a - al_tex.a;
    let al_dy = textureSampleLevel(t_mat_al_black, s_mat, mat_uv + vec2<f32>(0.0, 0.004), 0.0).a - al_tex.a;

    // Studio obsidian backdrop with grounded chassis drop shadow.
    var bg = mix(srgb_to_hdr_cap(vec3<f32>(0.022, 0.025, 0.030), 0.14), srgb_to_hdr_cap(vec3<f32>(0.009, 0.011, 0.014), 0.08), in.uv.y);
    let sh_d = sd_round_box(vec2<f32>(px, py) - (deck_c + vec2<f32>(0.0, 14.0 * s)), dk.zw * 0.5, 11.0 * s);
    bg *= (1.0 - 0.72 * (1.0 - smoothstep(-2.0 * s, 26.0 * s, sh_d)));
    if (d_deck > 1.0) {
        return vec4<f32>(bg, 1.0);
    }

    // 1. Extruded 1-DIN outer matte-black mounting sleeve.
    let collar_base = srgb_to_hdr_cap(vec3<f32>(0.056, 0.062, 0.072), 0.18);
    var col = collar_base * (0.86 + 0.24 * (1.0 - clamp((py - dk.y) / max(dk.w, 1.0), 0.0, 1.0)));
    col += vec3<f32>(0.055, 0.062, 0.070) * exp(-sq(d_deck / max(1.3 * s, 0.8)));

    // 2. Precision-extruded fine-bead matte-black anodized aluminum fascia (#15181D) + recessed rib grooves.
    let ib_c = ib.xy + ib.zw * 0.5;
    let d_ib = sd_round_box(vec2<f32>(px, py) - ib_c, ib.zw * 0.5, 5.0 * s);
    if (d_ib < 0.8) {
        let u_ib = clamp((px - ib.x) / max(ib.z, 1.0), 0.0, 1.0);
        let v_ib = clamp((py - ib.y) / max(ib.w, 1.0), 0.0, 1.0);
        let base_m = srgb_to_hdr_cap(vec3<f32>(0.082, 0.094, 0.114), SLATE_CAP); // #15181D Alpine matte obsidian-slate
        let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
        let bead = (value_noise(vec2<f32>(px * 0.45, py * 0.45)) - 0.5) * 0.06;
        let grain = (clamp(al_lum / 0.0162, 0.74, 1.26) - 1.0) * 0.24 + (al_tex.a - 0.5) * 0.08 + bead;
        let sheen = 0.018 * exp(-sq((u_ib * 0.52 + v_ib * 0.48 - 0.34) * 2.5)) + 0.014 * exp(-sq((v_ib - 0.10) * 4.2));
        var metal = base_m * (1.0 + grain) + vec3<f32>(0.72, 0.78, 0.82) * sheen;
        let n_al = normalize(vec3<f32>(-al_dx * 0.24, -al_dy * 1.45, 1.0));
        metal += vec3<f32>(0.013, 0.015, 0.017) * clamp(pow(max(dot(n_al, normalize(vec3<f32>(-0.22, -0.58, 1.78))), 0.0), 22.0), 0.0, 0.40);

        // Crisp 1991 Alpine horizontal recessed extrusion rib grooves across top header & lower bezel seam.
        let rib_y1 = dk.y + 43.0 * s;
        let rib_y2 = dk.y + 228.5 * s;
        let rib_y3 = dk.y + 13.5 * s;
        let rib_y4 = dk.y + 297.5 * s;
        for (var ri = 0; ri < 4; ri = ri + 1) {
            var ry = rib_y1;
            if (ri == 1) { ry = rib_y2; }
            else if (ri == 2) { ry = rib_y3; }
            else if (ri == 3) { ry = rib_y4; }
            let rd = py - ry;
            let groove = exp(-sq(rd / max(0.85 * s, 0.65)));
            let catch_hi = exp(-sq((rd - 1.3 * s) / max(0.75 * s, 0.55)));
            metal *= (1.0 - 0.64 * groove);
            metal += vec3<f32>(0.042, 0.048, 0.056) * catch_hi;
        }

        let top_hi = exp(-sq((py - ib.y - 1.0) / max(0.85 * s, 0.7)));
        let bot_ao = smoothstep(3.5 * s, 0.0, (ib.y + ib.w) - py);
        metal += vec3<f32>(0.12, 0.13, 0.15) * top_hi * 0.28;
        metal *= (1.0 - 0.30 * bot_ao);
        col = mix(col, clamp(metal, vec3<f32>(0.0), vec3<f32>(SLATE_CAP)), 1.0 - smoothstep(-0.6, 0.6, d_ib));
    }

    // 3. Panoramic recessed smoked VFD bezel + live 4-zone cavity radiosity spill.
    let vb = u_fp.vfd_bezel_rect;
    let vr = u_fp.vfd_rect;
    let d_vb = sd_round_box(vec2<f32>(px, py) - (vb.xy + vb.zw * 0.5), vb.zw * 0.5, 4.8 * s);
    if (d_vb < 14.0 * s) {
        let u_rad = clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0);
        let rad = sample_cavity_radiance(u_rad);
        let spill = exp(-max(d_vb, 0.0) / max(5.8 * s, 1.8)) * 0.19;
        col += rad * spill;
    }
    if (d_vb < 0.8) {
        let bev_c = srgb_to_hdr_cap(vec3<f32>(0.022, 0.028, 0.026), 0.12);
        let edge_rim = exp(-sq(d_vb / max(1.1 * s, 0.8)));
        let u_rad = clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0);
        let rad = sample_cavity_radiance(u_rad);
        col = mix(col, bev_c + rad * 0.10 + vec3<f32>(0.045, 0.055, 0.052) * edge_rim, 1.0 - smoothstep(-0.5, 0.5, d_vb));
    }
    let d_vr = sd_round_box(vec2<f32>(px, py) - (vr.xy + vr.zw * 0.5), vr.zw * 0.5, 2.2 * s);
    if (d_vr < 0.5) {
        let vfd_col = sample_display_crisp(px, py, vr);
        let uv_v = (vec2<f32>(px, py) - vr.xy) / max(vr.zw, vec2<f32>(1.0));
        let glass_sheen = exp(-sq((uv_v.x * 0.42 + uv_v.y * 0.85 - 0.18) * 5.2)) * 0.018;
        col = vfd_col + vec3<f32>(0.76, 1.00, 0.88) * glass_sheen * (0.20 + 0.80 * dimmer);
    }

    // 4. Recessed dark polycarbonate chiclet well framing the 6 translucent emerald preset chiclets (1..6).
    let d_cw = sd_round_box(vec2<f32>(px, py) - (cw.xy + cw.zw * 0.5), cw.zw * 0.5, 5.2 * s);
    if (d_cw < 2.2 * s) {
        let rim_hi = exp(-sq(d_cw / max(1.0 * s, 0.7)));
        col += vec3<f32>(0.06, 0.09, 0.075) * rim_hi;
        if (d_cw < 0.7) {
            let wm = 1.0 - smoothstep(-0.5, 0.5, d_cw);
            let well_bg = srgb_to_hdr_cap(vec3<f32>(0.022, 0.032, 0.028), 0.09) + emerald_soft * (0.040 * dimmer);
            col = mix(col, well_bg, wm);
        }
    }

    // 5. Sculpted 4-way BAND / LEVEL computer rocker housing.
    let rh = u_fp.rocker_housing_rect;
    let r_c = rh.xy + rh.zw * 0.5;
    let r_rad = min(rh.z, rh.w) * 0.5;
    let d_rh = length(vec2<f32>(px, py) - r_c);
    if (d_rh < r_rad + 4.0 * s) {
        let l_key = normalize(vec3<f32>(-0.30, -0.58, 0.76));
        let well = smoothstep(r_rad + 3.0 * s, r_rad - 1.0 * s, d_rh);
        col = mix(col, vec3<f32>(0.008, 0.011, 0.010), well * 0.80);
        let pad_m = 1.0 - smoothstep(-0.6, 0.6, d_rh - r_rad * 0.94);
        if (pad_m > 0.001) {
            let rn = normalize(vec3<f32>((vec2<f32>(px, py) - r_c) / max(r_rad, 1.0) * 0.48, 0.88));
            let diff = 0.38 + 0.62 * max(dot(rn, l_key), 0.0);
            let pad_c = srgb_to_hdr_cap(vec3<f32>(0.12, 0.135, 0.150), SLATE_CAP) * diff;
            col = mix(col, pad_c, pad_m);
        }
        col += emerald_hdr * exp(-sq(d_rh / max(6.8 * s, 2.2))) * 0.92 * dimmer;
    }

    // 6. Signature 6 Translucent Emerald-Green (#1EE878) Square Chiclet Preset Keys (buttons 5..10)
    //    plus Left Function Cluster (0..4), M.E.M.O. (11), and 4-Way Rocker Keys (12..15).
    var in_button = false;
    var in_chiclet = false;
    var btn_tint = emerald_hdr;
    var btn_on = 0.0;
    for (var i = 0; i < 16; i = i + 1) {
        let b = u_fp.buttons[i];
        let bc = (b.xy + b.zw) * 0.5;
        let bh = (b.zw - b.xy) * 0.5;
        let is_hov = hov_b == i;
        let st = u_fp.btn_states[i];

        if (i >= 5 && i <= 10) {
            // Iconic 1991 Alpine translucent emerald polycarbonate square chiclet with subsurface diffusion.
            let d_ch = sd_round_box(vec2<f32>(px, py) - bc, bh, 4.6 * s);
            if (d_ch < 3.0 * s) {
                let spill_o = exp(-max(d_ch, 0.0) / max(2.6 * s, 1.0)) * mix(0.20, 0.44, max(st.x, select(0.0, 0.75, is_hov)));
                col += emerald_soft * spill_o * dimmer;
                if (d_ch < 0.75) {
                    in_button = true;
                    in_chiclet = true;
                    btn_on = st.x;
                    btn_tint = srgb_to_hdr_cap(st.yzw, 1.60);
                    let qm = 1.0 - smoothstep(-0.5, 0.5, d_ch);
                    let bv = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);
                    let rad_n = length((vec2<f32>(px, py) - bc) / max(bh, vec2<f32>(1.0)));
                    let frost = 0.80 + 0.22 * (1.0 - bv) + 0.06 * (value_noise(vec2<f32>(px * 0.38, py * 0.38)) - 0.5);
                    let sss = exp(-rad_n * rad_n * 1.45);
                    let drive = mix(0.42, 1.08, max(st.x, select(0.0, 0.82, is_hov))) * dimmer;
                    var key_col = mix(vec3<f32>(0.025, 0.14, 0.065), emerald_soft, 0.86) * frost * drive
                        + emerald_soft * (0.28 * sss * drive);

                    // Focused inner emerald jewel light-slit around recessed smoked-emerald center island.
                    let inner_bh = max(bh - vec2<f32>(4.2 * s, 4.2 * s), vec2<f32>(2.0));
                    let d_isl = sd_round_box(vec2<f32>(px, py) - bc, inner_bh, 2.8 * s);
                    let slit = exp(-sq((d_isl - 0.6 * s) / max(1.1 * s, 0.8)));
                    key_col += emerald_soft * slit * mix(0.65, 1.55, max(st.x, select(0.0, 0.90, is_hov))) * dimmer;

                    if (d_isl < 0.75) {
                        let im = 1.0 - smoothstep(-0.5, 0.5, d_isl);
                        let isl_top = srgb_to_hdr_cap(vec3<f32>(0.030, 0.125, 0.070), 0.24) * (0.55 + 0.65 * drive);
                        let isl_bot = srgb_to_hdr_cap(vec3<f32>(0.014, 0.065, 0.038), 0.14) * (0.55 + 0.65 * drive);
                        var isl_col = mix(isl_top, isl_bot, bv) + emerald_soft * (0.16 * sss * max(st.x, 0.25) * dimmer);
                        if (is_hov) { isl_col += emerald_soft * 0.12 * dimmer; }
                        key_col = mix(key_col, isl_col, im);
                    }
                    col = mix(col, min(key_col, vec3<f32>(1.55)), qm);
                }
            }
        } else {
            let is_pad = i >= 12;
            let d_b = sd_round_box(vec2<f32>(px, py) - bc, bh, select(3.2 * s, 4.8 * s, is_pad));
            if (d_b < 0.8) {
                in_button = true;
                btn_on = st.x;
                btn_tint = srgb_to_hdr_cap(st.yzw, 1.55);
                let key_base = srgb_to_hdr_cap(
                    select(vec3<f32>(0.115, 0.126, 0.144), vec3<f32>(0.170, 0.184, 0.205), is_hov),
                    SLATE_CAP,
                );
                let y_norm = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);
                var kc = key_base * (1.12 - 0.28 * y_norm);
                let rim = exp(-sq(d_b / max(0.95 * s, 0.7)));
                kc += mix(vec3<f32>(0.06, 0.08, 0.075), emerald_hdr * 0.34 * dimmer, select(0.28, 0.80, is_hov)) * rim;
                if (i < 12) {
                    let pip_p = vec2<f32>(px - (b.z - 10.0 * s), py - (b.y + 8.0 * s));
                    let pip_d = length(pip_p);
                    kc += btn_tint * exp(-sq(pip_d / max(2.6 * s, 1.1))) * st.x * 1.48 * dimmer;
                }
                col = mix(col, kc, 1.0 - smoothstep(-0.6, 0.6, d_b));
            }
        }
    }

    // 7. Two knurled matte-black Alpine rotary trims (`SUBWOOFER LEVEL` & `INPUT / FADER`).
    col = shade_rotary_knob(col, px, py, u_fp.knobs[0], s, dimmer, hov_k == 0);
    col = shade_rotary_knob(col, px, py, u_fp.knobs[1], s, dimmer, hov_k == 1);

    // 8. Brand metal five-stripe emblem & model silkscreen decal.
    col = blend_decal(col, px, py, s_alp_r, t_alp, t_alp_sh);
    col = blend_decal(col, px, py, s_mod_r, t_mod, t_mod_sh);

    // 9. Crisp backlit emerald legends on keys/chiclets, silver-white silkscreen on extruded chassis.
    if (silk_a > 0.01) {
        let chassis_ink = srgb_to_hdr_cap(vec3<f32>(0.80, 0.84, 0.82), 0.78);
        let chiclet_ink = mix(vec3<f32>(0.82, 1.00, 0.90), vec3<f32>(1.00, 1.00, 0.96), btn_on) * mix(0.85, 1.45, dimmer);
        let key_ink = mix(
            srgb_to_hdr_cap(vec3<f32>(0.30, 0.56, 0.42), 0.46),
            mix(emerald_hdr * 1.15, btn_tint * 1.28, 0.40 * btn_on),
            dimmer,
        );
        let final_ink = select(select(chassis_ink, key_ink, in_button), chiclet_ink, in_chiclet);
        col = mix(col, final_ink, silk_a * 0.95);
    }

    col = mix(bg, col, 1.0 - smoothstep(-0.6, 0.8, d_deck));
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(6.0)), 1.0);
}
