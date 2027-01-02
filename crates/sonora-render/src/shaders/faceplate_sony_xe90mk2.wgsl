// Bespoke Photorealistic 2.5D Dual-Tier 1-DIN Shader: Sony XE-90MkII 9-Fader Illuminated Car EQ
// Brushed satin-charcoal automotive console housing, panoramic upper Half-DIN RTA VFD with 4-zone
// cavity radiosity, 9 glowing warm amber-orange (#FF8818) GaAsP LED slider caps casting specular
// reflections onto recessed slot bevels, 4 tactile left switches, and 2 pop-out rotary pots.
// Note: Zero WGSL reserved identifiers (no active/meta/target/filter/mod).

struct SonyXe90Mk2Uniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    inner_bezel_rect: vec4<f32>,
    sony_badge_rect: vec4<f32>,
    model_silk_rect: vec4<f32>,
    vfd_bezel_rect: vec4<f32>,
    vfd_rect: vec4<f32>,
    fader_bay_rect: vec4<f32>,
    optics: vec4<f32>,             // [unit_s, amber_dimmer, eq_led_anim, tier_seam_y]
    interact: vec4<f32>,           // [hov_btn, hov_knob, hov_fader, drag_fader]
    fader_geom: vec4<f32>,         // [y_top, y_bot, cap_w, cap_h]
    fader_x: array<vec4<f32>, 3>,
    fader_db: array<vec4<f32>, 3>,
    knobs: array<vec4<f32>, 2>,
    buttons: array<vec4<f32>, 4>,
    btn_states: array<vec4<f32>, 4>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SonyXe90Mk2Uniform;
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

fn read9(arr: array<vec4<f32>, 3>, idx_in: i32) -> f32 {
    let idx = clamp(idx_in, 0, 8);
    let v = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return v.x; }
    if (lane == 1) { return v.y; }
    if (lane == 2) { return v.z; }
    return v.w;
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
    return clamp(vec2<f32>((px - srect.x) / max(srect.z, 1.0), (py - srect.y) / max(srect.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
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

fn shade_fader_bay(base_col: vec3<f32>, px: f32, py: f32, s: f32, dimmer: f32, led_anim: f32, hov_f: i32, drag_f: i32) -> vec3<f32> {
    let fb = u_fp.fader_bay_rect;
    let d_fb = sd_round_box(vec2<f32>(px, py) - (fb.xy + fb.zw * 0.5), fb.zw * 0.5, 4.5 * s);
    var col = base_col;
    if (d_fb > 1.0) { return col; }

    let y_top = u_fp.fader_geom.x;
    let y_bot = u_fp.fader_geom.y;
    let k_hw = u_fp.fader_geom.z * 0.5;
    let k_hh = u_fp.fader_geom.w * 0.5;
    let y_zero = 0.5 * (y_top + y_bot);
    let half_span = max(y_bot - y_zero, 1.0);
    let led_amber = vec3<f32>(1.000, 0.533, 0.094); // GaAsP #FF8818
    let glow_gain = dimmer * led_anim;

    // Recessed dark anodized fader well panel.
    let well_c = srgb_to_hdr_cap(vec3<f32>(0.070, 0.074, 0.084), 0.24);
    let top_ao = smoothstep(fb.y + 6.0 * s, fb.y, py);
    let bot_hi = exp(-sq((py - (fb.y + fb.w - 1.0)) / max(1.0 * s, 0.7)));
    var bay = well_c * (1.0 - 0.34 * top_ao) + vec3<f32>(0.09, 0.09, 0.10) * bot_hi * 0.28;
    let bay_rim = exp(-sq(d_fb / max(1.0 * s, 0.7)));
    bay += vec3<f32>(0.045, 0.048, 0.056) * bay_rim;

    // Horizontal etched +12 / +6 / 0 / -6 / -12 dB tick grid & center detent groove.
    let f_left = read9(u_fp.fader_x, 0) - 22.0 * s;
    let f_right = read9(u_fp.fader_x, 8) + 22.0 * s;
    if (px >= f_left && px <= f_right) {
        for (var ti = 0; ti < 5; ti = ti + 1) {
            let ty = y_top + (f32(ti) / 4.0) * (y_bot - y_top);
            let is_zero = ti == 2;
            let td = abs(py - ty);
            if (td < max(1.4 * s, 0.9)) {
                let tm = 1.0 - smoothstep(0.35 * s, 1.05 * s, td);
                let tc = select(vec3<f32>(0.24, 0.25, 0.27), vec3<f32>(0.68, 0.44, 0.22), is_zero);
                bay = mix(bay, srgb_to_hdr_cap(tc, 0.65), tm * select(0.45, 0.80, is_zero));
            }
        }
    }

    // 9 machined vertical travel slots with warm amber LED specular bevel reflections.
    let slot_hw = max(2.0 * s, 1.25);
    let slot_hh = half_span + 8.5 * s;
    for (var i = 0; i < 9; i = i + 1) {
        let fcx = read9(u_fp.fader_x, i);
        if (abs(px - fcx) > slot_hw + 9.0 * s) { continue; }
        let db_val = clamp(read9(u_fp.fader_db, i), -12.0, 12.0);
        let kcy = round(y_zero - (db_val / 12.0) * half_span);
        let d_slot = sd_round_box(vec2<f32>(px - fcx, py - y_zero), vec2<f32>(slot_hw, slot_hh), slot_hw * 0.48);
        if (d_slot < 3.6 * s) {
            let lip = 1.0 - smoothstep(-0.5, 0.5, d_slot - 1.5 * s);
            let amber_refl = exp(-sq((py - kcy) / max(18.0 * s, 6.0))) * glow_gain;
            let bev_c = srgb_to_hdr_cap(vec3<f32>(0.11, 0.115, 0.128), 0.28) + led_amber * amber_refl * 0.36;
            bay = mix(bay, bev_c, lip * 0.90);
            let well = 1.0 - smoothstep(-0.5, 0.5, d_slot);
            let slit = exp(-sq((px - fcx) / max(slot_hw * 0.44, 0.55)));
            bay = mix(bay, mix(srgb_to_hdr_cap(vec3<f32>(0.020, 0.022, 0.026), 0.08), vec3<f32>(0.002, 0.002, 0.003), slit), well);
        }
    }

    col = mix(col, bay, 1.0 - smoothstep(-0.6, 0.6, d_fb));

    // 9 sculpted dark-satin concave slider caps housing glowing #FF8818 amber GaAsP rectangular LED pips.
    for (var fi = 0; fi < 9; fi = fi + 1) {
        let fcx = read9(u_fp.fader_x, fi);
        if (abs(px - fcx) > k_hw + 9.0 * s) { continue; }
        let db_val = clamp(read9(u_fp.fader_db, fi), -12.0, 12.0);
        let kcy = round(y_zero - (db_val / 12.0) * half_span);
        let kp = vec2<f32>(px - fcx, py - kcy);
        if (abs(kp.y) > k_hh + 10.0 * s) { continue; }

        let d_sh = sd_round_box(kp - vec2<f32>(1.2 * s, 4.6 * s), vec2<f32>(k_hw + 0.6 * s, k_hh + 0.8 * s), 2.2 * s);
        if (d_sh < 8.0 * s) {
            col *= (1.0 - exp(-max(d_sh, 0.0) / max(3.6 * s, 1.0)) * 0.72);
        }

        let d_cap = sd_round_box(kp, vec2<f32>(k_hw, k_hh), 1.9 * s);
        if (d_cap < 1.0) {
            let cm = 1.0 - smoothstep(-0.5, 0.5, d_cap);
            let cu = clamp(kp.x / max(k_hw, 1.0), -1.0, 1.0);
            let cv = clamp(kp.y / max(k_hh, 1.0), -1.0, 1.0);
            let is_hov = fi == hov_f || fi == drag_f;

            let top_bev = smoothstep(-0.44, -0.95, cv);
            let bot_bev = smoothstep(0.44, 0.95, cv);
            let side_sk = smoothstep(0.72, 0.98, abs(cu));
            let base_cap = select(vec3<f32>(0.125, 0.130, 0.144), vec3<f32>(0.180, 0.188, 0.206), is_hov);
            let dish = 0.82 + 0.24 * sq(cv) - 0.08 * cv;
            let grip_z = (1.0 - smoothstep(0.32, 0.60, abs(cv))) * (1.0 - smoothstep(0.72, 0.88, abs(cu)));
            let ridge = sin(kp.y * (1.55 / max(s * 0.55, 0.55))) * 0.075 * grip_z;

            var cc = srgb_to_hdr_cap(base_cap, CHARCOAL_CAP) * (dish + ridge);
            cc = mix(cc, srgb_to_hdr_cap(vec3<f32>(0.30, 0.31, 0.34), CHARCOAL_CAP), top_bev * 0.72);
            cc = mix(cc, srgb_to_hdr_cap(vec3<f32>(0.045, 0.048, 0.055), 0.15), bot_bev * 0.78);
            cc = mix(cc, srgb_to_hdr_cap(vec3<f32>(0.058, 0.062, 0.072), 0.18), side_sk * 0.65);
            cc += vec3<f32>(0.22, 0.23, 0.26) * exp(-sq((kp.y + k_hh - 0.9 * s) / max(0.75 * s, 0.6))) * 0.75;
            if (is_hov) {
                cc += led_amber * 0.22 * exp(-sq((d_cap + 0.7) / 0.85));
            }

            // Glowing rectangular warm amber-orange (#FF8818) GaAsP LED pip inside fader cap.
            let pip_hw = k_hw * 0.62;
            let pip_hh = max(2.1 * s, 1.4);
            let d_led = sd_round_box(kp, vec2<f32>(pip_hw, pip_hh), 0.8 * s);
            if (d_led < 6.5 * s && glow_gain > 0.01) {
                let spill_g = select(0.36, 0.52, is_hov) * glow_gain;
                let spill = exp(-sq(kp.y / max(pip_hh * 2.5, 1.0))) * exp(-sq(kp.x / max(pip_hw * 1.35, 1.0))) * spill_g;
                cc = min(cc + led_amber * spill, vec3<f32>(1.25));
            }
            if (d_led < 1.3 * s) {
                cc = mix(cc, srgb_to_hdr_cap(vec3<f32>(0.055, 0.028, 0.010), 0.12), 1.0 - smoothstep(-0.5, 0.5, d_led - 0.75 * s));
                let lm = 1.0 - smoothstep(-0.5, 0.5, d_led);
                let core = exp(-sq(kp.y / max(pip_hh * 0.44, 0.45)));
                let unlit_lens = srgb_to_hdr_cap(vec3<f32>(0.24, 0.11, 0.03), 0.22);
                let lit_hdr = mix(led_amber * select(1.65, 2.02, is_hov), vec3<f32>(2.40, 1.62, 0.82), core * 0.42);
                cc = mix(cc, mix(unlit_lens, lit_hdr, glow_gain), lm);
            }
            col = mix(col, min(cc, vec3<f32>(1.88)), cm);
        }
    }
    return col;
}

fn shade_popout_pot(base_col: vec3<f32>, px: f32, py: f32, k: vec4<f32>, s: f32, dimmer: f32, is_hov: bool) -> vec3<f32> {
    var col = base_col;
    let p = vec2<f32>(px - k.x, py - k.y);
    let d = length(p);
    let r = k.z;
    if (r < 4.0 || d > r + 13.0 * s) { return col; }

    let amber = srgb_to_hdr_cap(vec3<f32>(1.000, 0.533, 0.094), 1.48);
    let well_r = r + 7.5 * s;
    if (d < well_r + 2.0 * s) {
        col = mix(col, vec3<f32>(0.004, 0.005, 0.007), smoothstep(well_r + 1.4 * s, well_r - 0.6 * s, d) * 0.92);
    }
    // Pop-out style recessed ring + warm amber perimeter light-pipe halo.
    let halo_d = abs(d - (r + 3.4 * s));
    let halo_core = 1.0 - smoothstep(1.1 * s, 2.3 * s, halo_d);
    let halo_spill = exp(-max(halo_d - 1.3 * s, 0.0) / max(3.3 * s, 1.2)) * 0.28;
    col += amber * (halo_core * select(0.95, 1.32, is_hov) + halo_spill) * dimmer;

    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let ang = atan2(p.y, p.x);
        let l_key = normalize(vec3<f32>(-0.34, -0.56, 0.75));
        let knurl = 0.5 + 0.5 * cos(ang * 40.0);
        let face_r = r * 0.72;
        var kc = srgb_to_hdr_cap(vec3<f32>(0.18, 0.19, 0.22), CHARCOAL_CAP);
        if (d >= face_r) {
            let rad_d = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let n = normalize(vec3<f32>(rad_d * 0.78, 0.62));
            let diff = 0.34 + 0.66 * max(dot(n, l_key), 0.0);
            let spec = ggx_spec(n, vec3<f32>(0.0, 0.0, 1.0), l_key, 0.24) * 0.25;
            kc = srgb_to_hdr_cap(vec3<f32>(0.22, 0.23, 0.26), CHARCOAL_CAP) * diff * (0.76 + 0.34 * knurl) + vec3<f32>(spec);
        } else {
            let rad_d = p / max(r, 1.0);
            let n = normalize(vec3<f32>(rad_d * 0.16, 0.98));
            let diff = 0.45 + 0.55 * max(dot(n, l_key), 0.0);
            kc = srgb_to_hdr_cap(vec3<f32>(0.11, 0.12, 0.14), CHARCOAL_CAP) * diff;
            let ring = exp(-sq((d - face_r + 1.2 * s) / max(0.85 * s, 0.6)));
            kc += vec3<f32>(0.16, 0.15, 0.14) * ring * 0.58;
        }
        // Illuminated amber pointer slit tracking knob.w across -135..+135 deg.
        let p_ang = -PI * 0.5 + (k.w - 0.5) * 4.7123889;
        let dir = vec2<f32>(cos(p_ang), sin(p_ang));
        let proj = dot(p, dir);
        let perp = abs(dot(p, vec2<f32>(-dir.y, dir.x)));
        if (proj >= r * 0.24 && proj <= r * 0.78 && perp <= max(1.5 * s, 0.9)) {
            kc = mix(kc, amber * 1.68 * dimmer, 0.95);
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
    let dimmer = clamp(u_fp.optics.y, 0.25, 1.0);
    let led_anim = clamp(u_fp.optics.z, 0.0, 1.0);
    let seam_y = u_fp.optics.w;
    let hov_b = i32(round(u_fp.interact.x));
    let hov_k = i32(round(u_fp.interact.y));
    let hov_f = i32(round(u_fp.interact.z));
    let drag_f = i32(round(u_fp.interact.w));
    let silk_a = sample_deck_silk(px, py, dk);

    let deck_c = dk.xy + dk.zw * 0.5;
    let d_deck = sd_round_box(vec2<f32>(px, py) - deck_c, dk.zw * 0.5, 9.0 * s);

    // Pre-sample textures unconditionally in uniform control flow.
    let s_sony_r = snap_decal_rect(u_fp.sony_badge_rect, t_decal_sony);
    let s_mod_r = snap_decal_rect(u_fp.model_silk_rect, t_decal_model);
    let t_sony = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py, s_sony_r), -0.45);
    let t_sony_sh = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py - 1.2, s_sony_r), -0.45).a;
    let t_mod = textureSampleBias(t_decal_model, s_decal, decal_uv(px, py, s_mod_r), -0.45);
    let t_mod_sh = textureSampleBias(t_decal_model, s_decal, decal_uv(px, py - 1.2, s_mod_r), -0.45).a;

    let mat_uv = vec2<f32>((px - ib.x) / max(320.0 * s, 120.0), (py - ib.y) / max(320.0 * s, 120.0));
    let al_tex = textureSampleBias(t_mat_al_black, s_mat, mat_uv, -0.25);
    let al_dx = dpdx(al_tex.a);
    let al_dy = dpdy(al_tex.a);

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
    col += vec3<f32>(0.06, 0.065, 0.075) * exp(-sq(d_deck / max(1.4 * s, 0.8)));

    // Brushed satin-charcoal aluminum inner housing (`anodized_black_brushed_al`).
    let d_ib = sd_round_box(vec2<f32>(px, py) - (ib.xy + ib.zw * 0.5), ib.zw * 0.5, 5.5 * s);
    if (d_ib < 0.8) {
        let u_ib = clamp((px - ib.x) / max(ib.z, 1.0), 0.0, 1.0);
        let v_ib = clamp((py - ib.y) / max(ib.w, 1.0), 0.0, 1.0);
        let base_m = srgb_to_hdr_cap(vec3<f32>(0.124, 0.128, 0.140), CHARCOAL_CAP);
        let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
        let grain = (clamp(al_lum / 0.0162, 0.72, 1.28) - 1.0) * 0.28 + (al_tex.a - 0.5) * 0.09;
        let sheen = 0.020 * exp(-sq((u_ib * 0.55 + v_ib * 0.50 - 0.36) * 2.6)) + 0.016 * exp(-sq((v_ib - 0.12) * 3.8));
        var metal = base_m * (1.0 + grain) + vec3<f32>(0.80, 0.78, 0.76) * sheen;
        let n_al = normalize(vec3<f32>(-al_dx * 0.22, -al_dy * 1.65, 1.0));
        metal += vec3<f32>(0.014, 0.014, 0.016) * clamp(pow(max(dot(n_al, normalize(vec3<f32>(-0.22, -0.58, 1.78))), 0.0), 22.0), 0.0, 0.42);
        // Machined Half-DIN dual-tier horizontal split groove.
        if (abs(py - seam_y) < 1.8) {
            metal = mix(metal, srgb_to_hdr_cap(vec3<f32>(0.018, 0.020, 0.024), 0.08), exp(-sq((py - seam_y) / 0.65)) * 0.88);
            metal += vec3<f32>(0.06, 0.062, 0.070) * exp(-sq((py - seam_y - 1.1) / 0.60)) * 0.34;
        }
        let top_hi = exp(-sq((py - ib.y - 1.0) / max(0.85 * s, 0.7)));
        let bot_ao = smoothstep(3.5 * s, 0.0, (ib.y + ib.w) - py);
        metal += vec3<f32>(0.14, 0.14, 0.15) * top_hi * 0.28;
        metal *= (1.0 - 0.32 * bot_ao);
        col = mix(col, clamp(metal, vec3<f32>(0.0), vec3<f32>(CHARCOAL_CAP)), 1.0 - smoothstep(-0.6, 0.6, d_ib));
    }

    // Upper Tier: Panoramic recessed VFD bezel + 4-zone CavityRadiance4 spill.
    let vb = u_fp.vfd_bezel_rect;
    let vr = u_fp.vfd_rect;
    let d_vb = sd_round_box(vec2<f32>(px, py) - (vb.xy + vb.zw * 0.5), vb.zw * 0.5, 5.0 * s);
    if (d_vb < 12.0 * s) {
        let rad = sample_cavity_radiance(clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0));
        col += rad * exp(-max(d_vb, 0.0) / max(5.5 * s, 1.8)) * 0.18;
    }
    if (d_vb < 0.8) {
        let bev_c = srgb_to_hdr_cap(vec3<f32>(0.025, 0.028, 0.032), 0.12);
        let rad = sample_cavity_radiance(clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0));
        let edge_rim = exp(-sq(d_vb / max(1.1 * s, 0.8)));
        col = mix(col, bev_c + rad * 0.10 + vec3<f32>(0.05, 0.055, 0.06) * edge_rim, 1.0 - smoothstep(-0.5, 0.5, d_vb));
    }
    let d_vr = sd_round_box(vec2<f32>(px, py) - (vr.xy + vr.zw * 0.5), vr.zw * 0.5, 2.5 * s);
    if (d_vr < 0.5) {
        let vfd_col = sample_display_crisp(px, py, vr);
        let uv_v = (vec2<f32>(px, py) - vr.xy) / max(vr.zw, vec2<f32>(1.0));
        let glass_sheen = exp(-sq((uv_v.x * 0.42 + uv_v.y * 0.85 - 0.18) * 5.2)) * 0.022;
        col = vfd_col + vec3<f32>(0.85, 0.96, 1.00) * glass_sheen * (0.25 + 0.75 * dimmer);
    }

    // Lower Tier Center: 9-Fader analog EQ bay + amber-LED slider caps.
    col = shade_fader_bay(col, px, py, s, dimmer, led_anim, hov_f, drag_f);

    // Lower Tier Left: 4 tactile automotive push switches.
    let amber_key = srgb_to_hdr_cap(vec3<f32>(1.000, 0.533, 0.094), 1.44);
    var in_button = false;
    var btn_tint = amber_key;
    var btn_act = 0.0;
    for (var i = 0; i < 4; i = i + 1) {
        let b = u_fp.buttons[i];
        let bc = (b.xy + b.zw) * 0.5;
        let bh = (b.zw - b.xy) * 0.5;
        let d_b = sd_round_box(vec2<f32>(px, py) - bc, bh, 3.8 * s);
        if (d_b < 0.8) {
            in_button = true;
            let st = u_fp.btn_states[i];
            let is_hov = hov_b == i;
            btn_act = st.x;
            btn_tint = srgb_to_hdr_cap(st.yzw, 1.55);
            let key_base = srgb_to_hdr_cap(
                select(vec3<f32>(0.142, 0.146, 0.160), vec3<f32>(0.198, 0.204, 0.222), is_hov),
                CHARCOAL_CAP
            );
            let y_norm = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);
            var kc = key_base * (1.10 - 0.28 * y_norm);
            let rim = exp(-sq(d_b / max(0.95 * s, 0.7)));
            kc += mix(vec3<f32>(0.08, 0.08, 0.09), amber_key * 0.34 * dimmer, select(0.28, 0.78, is_hov)) * rim;
            let pip_d = length(vec2<f32>(px - (b.z - 10.0 * s), py - (b.y + 8.5 * s)));
            kc += btn_tint * exp(-sq(pip_d / max(2.8 * s, 1.1))) * st.x * 1.48 * dimmer;
            col = mix(col, kc, 1.0 - smoothstep(-0.6, 0.6, d_b));
        }
    }

    // Lower Tier Right: 2 pop-out style knurled rotary pots (`SUB LEVEL` & `FADER / GAIN`).
    col = shade_popout_pot(col, px, py, u_fp.knobs[0], s, dimmer, hov_k == 0);
    col = shade_popout_pot(col, px, py, u_fp.knobs[1], s, dimmer, hov_k == 1);

    // Chrome wordmark & XE-90MkII model silkscreen decals.
    col = blend_decal(col, px, py, s_sony_r, t_sony, t_sony_sh);
    col = blend_decal(col, px, py, s_mod_r, t_mod, t_mod_sh);

    // Warm amber backlit legends on switches, brushed white-silver legends on chassis & fader scale.
    if (silk_a > 0.01) {
        let chassis_ink = srgb_to_hdr_cap(vec3<f32>(0.82, 0.82, 0.80), 0.80);
        let key_ink = mix(
            srgb_to_hdr_cap(vec3<f32>(0.56, 0.36, 0.20), 0.45),
            mix(amber_key * 1.18, btn_tint * 1.25, 0.36 * btn_act),
            dimmer
        );
        col = mix(col, select(chassis_ink, key_ink, in_button), silk_a * 0.94);
    }

    col = mix(bg, col, 1.0 - smoothstep(-0.6, 0.8, d_deck));
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(6.0)), 1.0);
}
