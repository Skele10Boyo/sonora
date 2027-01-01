// Bespoke Photorealistic 2.5D 1-DIN Shader: 1993 Sony XE-744 Synthesized Graphic Equalizer
// Molded DIN outer mounting collar, satin dark-charcoal brushed aluminum inner bezel,
// signature warm incandescent Sony Mobile amber (#FF8C1A) backlit keys & rotary halos,
// sculpted 4-way BAND/LEVEL synthesized pad, and 4-zone VFD cavity radiosity.
// Note: Zero WGSL reserved identifiers (no active/meta/target/filter/mod).

struct SonyXe744Uniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    inner_bezel_rect: vec4<f32>,
    latch_rect: vec4<f32>,
    sony_badge_rect: vec4<f32>,
    model_silk_rect: vec4<f32>,
    vfd_bezel_rect: vec4<f32>,
    vfd_rect: vec4<f32>,
    rocker_housing_rect: vec4<f32>,
    optics: vec4<f32>,             // [unit_s, illum_dimmer, pwr_att_mode, avg_radiosity]
    interact: vec4<f32>,           // [hover_btn, hover_knob, mem_armed, sub_lpf]
    knobs: array<vec4<f32>, 2>,
    buttons: array<vec4<f32>, 16>,
    btn_states: array<vec4<f32>, 16>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SonyXe744Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_sony: texture_2d<f32>;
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
const CHARCOAL_CAP: f32 = 0.42;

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
        col *= (1.0 - clamp(sh_a * 0.48, 0.0, 0.60));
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

    let amber = srgb_to_hdr_cap(vec3<f32>(1.000, 0.549, 0.102), 1.45);
    let well_r = r + 6.5 * s;
    if (d < well_r + 1.8 * s) {
        col = mix(col, vec3<f32>(0.004, 0.005, 0.007), smoothstep(well_r + 1.2 * s, well_r - 0.6 * s, d) * 0.92);
    }
    // Signature warm incandescent amber light-pipe perimeter ring.
    let halo_d = abs(d - (r + 3.0 * s));
    let halo_core = 1.0 - smoothstep(1.1 * s, 2.2 * s, halo_d);
    let halo_spill = exp(-max(halo_d - 1.2 * s, 0.0) / max(3.2 * s, 1.2)) * 0.28;
    col += amber * (halo_core * select(0.95, 1.32, is_hov) + halo_spill) * dimmer;

    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let ang = atan2(p.y, p.x);
        let l_key = normalize(vec3<f32>(-0.34, -0.56, 0.75));
        let knurl = 0.5 + 0.5 * cos(ang * 36.0);
        let face_r = r * 0.70;
        var kc = srgb_to_hdr_cap(vec3<f32>(0.18, 0.19, 0.22), CHARCOAL_CAP);
        if (d >= face_r) {
            let rad_d = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let n = normalize(vec3<f32>(rad_d * 0.76, 0.65));
            let diff = 0.34 + 0.66 * max(dot(n, l_key), 0.0);
            let spec = ggx_spec(n, vec3<f32>(0.0, 0.0, 1.0), l_key, 0.26) * 0.22;
            kc = srgb_to_hdr_cap(vec3<f32>(0.22, 0.23, 0.26), CHARCOAL_CAP) * diff * (0.76 + 0.32 * knurl) + vec3<f32>(spec);
        } else {
            let rad_d = p / max(r, 1.0);
            let n = normalize(vec3<f32>(rad_d * 0.16, 0.98));
            let diff = 0.45 + 0.55 * max(dot(n, l_key), 0.0);
            kc = srgb_to_hdr_cap(vec3<f32>(0.11, 0.12, 0.14), CHARCOAL_CAP) * diff;
            // Subtle chamfer ring
            let ring = exp(-sq((d - face_r + 1.2 * s) / max(0.8 * s, 0.6)));
            kc += vec3<f32>(0.14, 0.13, 0.12) * ring * 0.55;
        }
        // Illuminated amber pointer slit tracking knob.w in [0..1] across -135..+135 deg.
        let p_ang = -PI * 0.5 + (k.w - 0.5) * 4.7123889;
        let dir = vec2<f32>(cos(p_ang), sin(p_ang));
        let proj = dot(p, dir);
        let perp = abs(dot(p, vec2<f32>(-dir.y, dir.x)));
        if (proj >= r * 0.24 && proj <= r * 0.78 && perp <= max(1.4 * s, 0.9)) {
            kc = mix(kc, amber * 1.65 * dimmer, 0.95);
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
    let s = max(u_fp.optics.x, 0.25);
    let dimmer = clamp(u_fp.optics.y, 0.25, 1.0) * select(1.0, 0.18, u_fp.optics.z > 1.5);
    let hov_b = i32(round(u_fp.interact.x));
    let hov_k = i32(round(u_fp.interact.y));
    let silk_a = sample_deck_silk(px, py, dk);

    let deck_c = dk.xy + dk.zw * 0.5;
    let d_deck = sd_round_box(vec2<f32>(px, py) - deck_c, dk.zw * 0.5, 9.0 * s);

    // Pre-sample textures unconditionally in uniform control flow.
    let s_sony_r = snap_decal_rect(u_fp.sony_badge_rect, t_decal_sony);
    let s_mod_r = snap_decal_rect(u_fp.model_silk_rect, t_decal_model);
    let uv_sony = vec2<f32>((px - s_sony_r.x) / max(s_sony_r.z, 1.0), (py - s_sony_r.y) / max(s_sony_r.w, 1.0));
    let uv_mod = vec2<f32>((px - s_mod_r.x) / max(s_mod_r.z, 1.0), (py - s_mod_r.y) / max(s_mod_r.w, 1.0));
    let t_sony = textureSampleLevel(t_decal_sony, s_decal, clamp(uv_sony, vec2<f32>(0.0), vec2<f32>(1.0)), 0.0);
    let t_sony_sh = textureSampleLevel(t_decal_sony, s_decal, clamp(uv_sony - vec2<f32>(0.0, 1.2 / max(s_sony_r.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).a;
    let t_mod = textureSampleLevel(t_decal_model, s_decal, clamp(uv_mod, vec2<f32>(0.0), vec2<f32>(1.0)), 0.0);
    let t_mod_sh = textureSampleLevel(t_decal_model, s_decal, clamp(uv_mod - vec2<f32>(0.0, 1.2 / max(s_mod_r.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).a;

    let mat_uv = vec2<f32>((px - ib.x) / max(320.0 * s, 120.0), (py - ib.y) / max(320.0 * s, 120.0));
    let al_tex = textureSampleLevel(t_mat_al_black, s_mat, mat_uv, 0.0);
    let al_dx = textureSampleLevel(t_mat_al_black, s_mat, mat_uv + vec2<f32>(0.004, 0.0), 0.0).a - al_tex.a;
    let al_dy = textureSampleLevel(t_mat_al_black, s_mat, mat_uv + vec2<f32>(0.0, 0.004), 0.0).a - al_tex.a;

    // Studio obsidian backdrop with soft under-chassis drop shadow.
    let bg_u = in.uv.y;
    var bg = mix(srgb_to_hdr_cap(vec3<f32>(0.024, 0.026, 0.032), 0.14), srgb_to_hdr_cap(vec3<f32>(0.010, 0.011, 0.014), 0.08), bg_u);
    let sh_d = sd_round_box(vec2<f32>(px, py) - (deck_c + vec2<f32>(0.0, 14.0 * s)), dk.zw * 0.5, 12.0 * s);
    bg *= (1.0 - 0.72 * (1.0 - smoothstep(-2.0 * s, 26.0 * s, sh_d)));
    if (d_deck > 1.0) {
        return vec4<f32>(bg, 1.0);
    }

    // Molded 1-DIN outer mounting collar (matte charcoal polymer bevel).
    let collar_base = srgb_to_hdr_cap(vec3<f32>(0.068, 0.072, 0.080), 0.22);
    var col = collar_base * (0.85 + 0.25 * (1.0 - clamp((py - dk.y) / max(dk.w, 1.0), 0.0, 1.0)));
    let collar_rim = exp(-sq(d_deck / max(1.4 * s, 0.8)));
    col += vec3<f32>(0.06, 0.065, 0.075) * collar_rim;

    // Satin dark-charcoal brushed metal inner bezel (`anodized_black_brushed_al`).
    let ib_c = ib.xy + ib.zw * 0.5;
    let d_ib = sd_round_box(vec2<f32>(px, py) - ib_c, ib.zw * 0.5, 5.5 * s);
    if (d_ib < 0.8) {
        let u_ib = clamp((px - ib.x) / max(ib.z, 1.0), 0.0, 1.0);
        let v_ib = clamp((py - ib.y) / max(ib.w, 1.0), 0.0, 1.0);
        let base_m = srgb_to_hdr_cap(vec3<f32>(0.122, 0.126, 0.138), CHARCOAL_CAP);
        let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
        let grain = (clamp(al_lum / 0.0162, 0.72, 1.28) - 1.0) * 0.28 + (al_tex.a - 0.5) * 0.09;
        let sheen = 0.020 * exp(-sq((u_ib * 0.55 + v_ib * 0.50 - 0.36) * 2.6)) + 0.016 * exp(-sq((v_ib - 0.12) * 3.8));
        var metal = base_m * (1.0 + grain) + vec3<f32>(0.80, 0.78, 0.76) * sheen;
        let n_al = normalize(vec3<f32>(-al_dx * 0.22, -al_dy * 1.65, 1.0));
        metal += vec3<f32>(0.014, 0.014, 0.016) * clamp(pow(max(dot(n_al, normalize(vec3<f32>(-0.22, -0.58, 1.78))), 0.0), 22.0), 0.0, 0.42);
        let top_hi = exp(-sq((py - ib.y - 1.0) / max(0.85 * s, 0.7)));
        let bot_ao = smoothstep(3.5 * s, 0.0, (ib.y + ib.w) - py);
        metal += vec3<f32>(0.14, 0.14, 0.15) * top_hi * 0.28;
        metal *= (1.0 - 0.32 * bot_ao);
        col = mix(col, clamp(metal, vec3<f32>(0.0), vec3<f32>(CHARCOAL_CAP)), 1.0 - smoothstep(-0.6, 0.6, d_ib));
    }

    // Subtle detachable-faceplate release latch notch (top-right).
    let lt = u_fp.latch_rect;
    let d_lt = sd_round_box(vec2<f32>(px, py) - (lt.xy + lt.zw * 0.5), lt.zw * 0.5, 2.0 * s);
    if (d_lt < 0.8) {
        col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.24, 0.25, 0.27), 0.35), 1.0 - smoothstep(-0.5, 0.5, d_lt));
    }

    // Panoramic recessed VFD bezel + 4-zone cavity radiosity spill.
    let vb = u_fp.vfd_bezel_rect;
    let vr = u_fp.vfd_rect;
    let d_vb = sd_round_box(vec2<f32>(px, py) - (vb.xy + vb.zw * 0.5), vb.zw * 0.5, 5.0 * s);
    if (d_vb < 12.0 * s) {
        let u_rad = clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0);
        let rad = sample_cavity_radiance(u_rad);
        let spill = exp(-max(d_vb, 0.0) / max(5.5 * s, 1.8)) * 0.18;
        col += rad * spill;
    }
    if (d_vb < 0.8) {
        let bev_c = srgb_to_hdr_cap(vec3<f32>(0.025, 0.028, 0.032), 0.12);
        let edge_rim = exp(-sq(d_vb / max(1.1 * s, 0.8)));
        let u_rad = clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0);
        let rad = sample_cavity_radiance(u_rad);
        col = mix(col, bev_c + rad * 0.09 + vec3<f32>(0.05, 0.055, 0.06) * edge_rim, 1.0 - smoothstep(-0.5, 0.5, d_vb));
    }
    let d_vr = sd_round_box(vec2<f32>(px, py) - (vr.xy + vr.zw * 0.5), vr.zw * 0.5, 2.5 * s);
    if (d_vr < 0.5) {
        let vfd_col = sample_display_crisp(px, py, vr);
        let uv_v = (vec2<f32>(px, py) - vr.xy) / max(vr.zw, vec2<f32>(1.0));
        let glass_sheen = exp(-sq((uv_v.x * 0.42 + uv_v.y * 0.85 - 0.18) * 5.2)) * 0.022;
        col = vfd_col + vec3<f32>(0.85, 0.96, 1.00) * glass_sheen * (0.25 + 0.75 * dimmer);
    }

    // Sculpted 4-way synthesized tuning pad housing.
    let rh = u_fp.rocker_housing_rect;
    let r_c = rh.xy + rh.zw * 0.5;
    let r_rad = min(rh.z, rh.w) * 0.5;
    let d_rh = length(vec2<f32>(px, py) - r_c);
    if (d_rh < r_rad + 4.0 * s) {
        let l_key = normalize(vec3<f32>(-0.30, -0.58, 0.76));
        let well = smoothstep(r_rad + 3.0 * s, r_rad - 1.0 * s, d_rh);
        col = mix(col, vec3<f32>(0.010, 0.011, 0.014), well * 0.78);
        let pad_m = 1.0 - smoothstep(-0.6, 0.6, d_rh - r_rad * 0.94);
        if (pad_m > 0.001) {
            let rn = normalize(vec3<f32>((vec2<f32>(px, py) - r_c) / max(r_rad, 1.0) * 0.48, 0.88));
            let diff = 0.38 + 0.62 * max(dot(rn, l_key), 0.0);
            let pad_c = srgb_to_hdr_cap(vec3<f32>(0.15, 0.16, 0.18), CHARCOAL_CAP) * diff;
            col = mix(col, pad_c, pad_m);
        }
        // Central amber synthesized jewel pip.
        let amber_j = srgb_to_hdr_cap(vec3<f32>(1.000, 0.549, 0.102), 1.45);
        col += amber_j * exp(-sq(d_rh / max(7.0 * s, 2.2))) * 0.95 * dimmer;
    }

    // 16 Interactive Keys with warm incandescent Sony Mobile amber (#FF8C1A) backlit legends.
    let amber_key = srgb_to_hdr_cap(vec3<f32>(1.000, 0.549, 0.102), 1.42);
    var in_button = false;
    var btn_tint = amber_key;
    var btn_act = 0.0;
    for (var i = 0; i < 16; i = i + 1) {
        let b = u_fp.buttons[i];
        let bc = (b.xy + b.zw) * 0.5;
        let bh = (b.zw - b.xy) * 0.5;
        let is_pad = i >= 12;
        let d_b = sd_round_box(vec2<f32>(px, py) - bc, bh, select(3.5 * s, 5.0 * s, is_pad));
        if (d_b < 0.8) {
            in_button = true;
            let st = u_fp.btn_states[i];
            let is_hov = hov_b == i;
            btn_act = st.x;
            btn_tint = srgb_to_hdr_cap(st.yzw, 1.55);
            let key_base = srgb_to_hdr_cap(
                select(vec3<f32>(0.140, 0.144, 0.158), vec3<f32>(0.195, 0.200, 0.218), is_hov),
                CHARCOAL_CAP
            );
            let y_norm = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);
            var kc = key_base * (1.10 - 0.28 * y_norm);
            let rim = exp(-sq(d_b / max(0.95 * s, 0.7)));
            kc += mix(vec3<f32>(0.08, 0.08, 0.09), amber_key * 0.32 * dimmer, select(0.25, 0.75, is_hov)) * rim;
            // Subtle bottom amber/emerald LED pip on left & memory keys.
            if (i < 12) {
                let pip_p = vec2<f32>(px - (b.z - 10.0 * s), py - (b.y + 8.0 * s));
                let pip_d = length(pip_p);
                kc += btn_tint * exp(-sq(pip_d / max(2.6 * s, 1.1))) * st.x * 1.45 * dimmer;
            }
            col = mix(col, kc, 1.0 - smoothstep(-0.6, 0.6, d_b));
        }
    }

    // Two flanking detented rotary knobs (`SUB LEVEL` & `INPUT / FADER`).
    col = shade_rotary_knob(col, px, py, u_fp.knobs[0], s, dimmer, hov_k == 0);
    col = shade_rotary_knob(col, px, py, u_fp.knobs[1], s, dimmer, hov_k == 1);

    // Brand chrome & model silkscreen decals.
    col = blend_decal(col, px, py, s_sony_r, t_sony, t_sony_sh);
    col = blend_decal(col, px, py, s_mod_r, t_mod, t_mod_sh);

    // Warm incandescent amber backlit legends on keys, brushed white-silver legends on chassis.
    if (silk_a > 0.01) {
        let chassis_ink = srgb_to_hdr_cap(vec3<f32>(0.80, 0.80, 0.78), 0.78);
        let key_ink = mix(
            srgb_to_hdr_cap(vec3<f32>(0.55, 0.38, 0.22), 0.45),
            mix(amber_key * 1.18, btn_tint * 1.25, 0.35 * btn_act),
            dimmer
        );
        col = mix(col, select(chassis_ink, key_ink, in_button), silk_a * 0.94);
    }

    // Subtle outer deck anti-alias against studio obsidian background.
    col = mix(bg, col, 1.0 - smoothstep(-0.6, 0.8, d_deck));
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(6.0)), 1.0);
}
