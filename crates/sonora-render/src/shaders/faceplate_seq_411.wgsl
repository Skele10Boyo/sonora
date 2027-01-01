// Bespoke Photorealistic 2.5D Light-Transport Shader: 1991 Sony SEQ-411 14-Fader Graphic Equalizer
// Slim monolithic brushed charcoal-black aluminum (NO wood cheeks, NO ES gold ingot),
// symmetrical 7L | Center 7x2 Split FL Spectrum Bridge + 5 Switches | 7R architecture,
// 14 sculpted 2.5D concave satin-black slider caps with glowing ruby-crimson GaAsP LED pips (#FF3B28).

struct SonySeq411Uniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    left_bay_rect: vec4<f32>,
    right_bay_rect: vec4<f32>,
    vfd_bezel_rect: vec4<f32>,
    vfd_rect: vec4<f32>,
    seams_and_scale: vec4<f32>, // [header_rule_y, unit_s, power_led_x, power_led_y]
    sony_emblem_rect: vec4<f32>,
    model_decal_rect: vec4<f32>,
    fader_geom: vec4<f32>,      // [y_top, y_bot, cap_w, cap_h]
    flags_and_hover: vec4<f32>, // [eq_on_01, hover_fader, hover_btn, dimmer_gain]
    fader_x: array<vec4<f32>, 4>,
    fader_db: array<vec4<f32>, 4>,
    buttons: array<vec4<f32>, 6>,
    btn_states: array<vec4<f32>, 6>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SonySeq411Uniform;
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

fn read14(arr: array<vec4<f32>, 4>, i: i32) -> f32 {
    let idx = clamp(i, 0, 13);
    let g = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return g.x; }
    if (lane == 1) { return g.y; }
    if (lane == 2) { return g.z; }
    return g.w;
}

fn sample_display_crisp(px: f32, py: f32, rect: vec4<f32>) -> vec3<f32> {
    let dims = textureDimensions(t_disp);
    let lx = px - rect.x; let ly = py - rect.y;
    let rw = max(rect.z, 1.0); let rh = max(rect.w, 1.0);
    if (abs(rw - f32(dims.x)) < 1.5 && abs(rh - f32(dims.y)) < 1.5) {
        return max(textureLoad(t_disp, vec2<i32>(clamp(i32(floor(lx)), 0, i32(dims.x) - 1), clamp(i32(floor(ly)), 0, i32(dims.y) - 1)), 0).rgb, vec3<f32>(0.0));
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

fn shade_charcoal_al(px: f32, py: f32, rect: vec4<f32>, al_tex: vec4<f32>, al_grad: vec2<f32>, tint: f32) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_aces_hdr(vec3<f32>(0.112, 0.122, 0.142)) * tint;
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let tile_ratio = clamp(al_lum / 0.0162, 0.72, 1.32);
    let groove_ao = 0.91 + 0.18 * al_tex.a;
    let r3 = value_noise(vec2<f32>(px * 0.0025 + 6.4, py * 0.18));
    let scratch = (tile_ratio - 1.0) * 0.30 + (r3 - 0.5) * 0.020;
    let softbox = 0.80 + 0.28 * exp(-sq((v - 0.16) * 2.2)) + 0.10 * exp(-sq((u - 0.48) * 2.0)) - 0.20 * pow(v, 1.85);
    var col = base * (softbox * (1.0 + scratch) * groove_ao);
    let n_al = normalize(vec3<f32>(-al_grad.x * 0.18, -al_grad.y * 1.12, 1.0));
    let ndh = max(dot(n_al, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0);
    col += vec3<f32>(0.013, 0.015, 0.018) * min(pow(ndh, 28.0), 0.50) * smoothstep(0.90, 0.05, v);
    let top_ch = smoothstep(3.6, 0.0, py - rect.y);
    let bot_ch = smoothstep(2.8, 0.0, rect.y + rect.w - py) * 0.40;
    let side_ch = (smoothstep(3.2, 0.0, px - rect.x) + smoothstep(3.2, 0.0, rect.x + rect.z - px)) * 0.32;
    col += vec3<f32>(0.09, 0.10, 0.12) * (top_ch * 0.46 + bot_ch * 0.25 + side_ch * 0.28);
    return min(col, vec3<f32>(0.90));
}

fn shade_slider_bay_tracks(base_col: vec3<f32>, px: f32, py: f32, bay: vec4<f32>, f_off: i32, s: f32) -> vec3<f32> {
    let bc = bay.xy + bay.zw * 0.5;
    let d_bay = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bay.zw * 0.5, 4.0 * s);
    if (d_bay > 2.0 * s) { return base_col; }
    var col = base_col;
    // Subtle recessed charcoal perimeter trim framing each 7-band slider bank.
    if (d_bay <= 0.6) {
        let wall_ao = (1.0 - smoothstep(0.0, 2.5 * s, -d_bay)) * 0.42;
        col *= (1.0 - wall_ao * 0.65);
        col += vec3<f32>(0.025, 0.028, 0.034) * exp(-sq((d_bay + 0.8) / 0.85));
    }

    let y_top = u_fp.fader_geom.x;
    let y_bot = u_fp.fader_geom.y;
    let y_zero = 0.5 * (y_top + y_bot);
    let half_span = max(y_bot - y_zero, 1.0);
    let tick_x0 = select(bay.x + 38.0 * s, bay.x + 12.0 * s, f_off > 0);
    let tick_x1 = select(bay.x + bay.z - 12.0 * s, bay.x + bay.z - 38.0 * s, f_off > 0);

    // Crisp +10, +5, 0 (wider brighter center line), -5, -10 dB scale lines across each bank.
    if (px >= tick_x0 && px <= tick_x1 && py >= y_top - 4.0 && py <= y_bot + 4.0) {
        for (var ti = -2; ti <= 2; ti = ti + 1) {
            let ty = round(y_zero - (f32(ti) * 5.0 / 10.0) * half_span) + 0.5;
            let dy_t = abs(py - ty);
            let is_zero = ti == 0;
            let hw = select(0.55, 1.10, is_zero) * max(s * 0.45, 0.72);
            if (dy_t < hw + 0.6) {
                let tm = 1.0 - smoothstep(0.0, hw + 0.45, dy_t);
                let tc = select(srgb_to_aces_hdr(vec3<f32>(0.54, 0.58, 0.62)), srgb_to_aces_hdr(vec3<f32>(0.88, 0.90, 0.92)), is_zero);
                col = mix(col, min(tc, vec3<f32>(0.96)), tm * select(0.62, 0.92, is_zero));
            }
        }
    }

    // 7 recessed dark machined slider slots (~2.5 px ref width) per bank.
    let slot_hw = max(1.25 * s, 1.2);
    let slot_hh = half_span + 9.0 * s;
    for (var i = 0; i < 7; i = i + 1) {
        let fcx = read14(u_fp.fader_x, f_off + i);
        let d_slot = sd_round_box(vec2<f32>(px - fcx, py - y_zero), vec2<f32>(slot_hw, slot_hh), slot_hw * 0.48);
        if (d_slot < 2.2 * s) {
            let lip = 1.0 - smoothstep(-0.5, 0.5, d_slot - 1.1 * s);
            col = mix(col, srgb_to_aces_hdr(vec3<f32>(0.06, 0.066, 0.078)), lip * 0.85);
            let well = 1.0 - smoothstep(-0.5, 0.5, d_slot);
            let slit = exp(-sq((px - fcx) / max(slot_hw * 0.45, 0.55)));
            col = mix(col, mix(srgb_to_aces_hdr(vec3<f32>(0.022, 0.025, 0.030)), vec3<f32>(0.002, 0.002, 0.003), slit), well);
        }
    }
    return col;
}

fn shade_slider_caps(base_col: vec3<f32>, px: f32, py: f32, s: f32, eq_on: bool, hov_fader: i32) -> vec3<f32> {
    var col = base_col;
    let y_top = u_fp.fader_geom.x;
    let y_bot = u_fp.fader_geom.y;
    let k_hw = u_fp.fader_geom.z * 0.5;
    let k_hh = u_fp.fader_geom.w * 0.5;
    let y_zero = 0.5 * (y_top + y_bot);
    let half_span = max(y_bot - y_zero, 1.0);
    let led_ruby = vec3<f32>(1.000, 0.231, 0.157); // GaAsP #FF3B28

    for (var fi = 0; fi < 14; fi = fi + 1) {
        let fcx = read14(u_fp.fader_x, fi);
        if (abs(px - fcx) > k_hw + 8.0 * s) { continue; }
        let db_val = clamp(read14(u_fp.fader_db, fi), -10.0, 10.0);
        let kcy = round(y_zero - (db_val / 10.0) * half_span);
        let kp = vec2<f32>(px - fcx, py - kcy);
        if (abs(kp.y) > k_hh + 10.0 * s) { continue; }

        // Ambient-occlusion drop shadow cast downward onto brushed aluminum & slot.
        let d_sh = sd_round_box(kp - vec2<f32>(1.4 * s, 4.8 * s), vec2<f32>(k_hw + 0.6 * s, k_hh + 0.8 * s), 2.2 * s);
        if (d_sh < 8.0 * s) {
            col *= (1.0 - exp(-max(d_sh, 0.0) / max(3.6 * s, 1.0)) * 0.72);
        }

        // Concave satin-black anodized mechanical slider cap.
        let d_cap = sd_round_box(kp, vec2<f32>(k_hw, k_hh), 1.8 * s);
        if (d_cap < 1.0) {
            let cm = 1.0 - smoothstep(-0.5, 0.5, d_cap);
            let cu = clamp(kp.x / max(k_hw, 1.0), -1.0, 1.0);
            let cv = clamp(kp.y / max(k_hh, 1.0), -1.0, 1.0);
            let is_hov = fi == hov_fader;

            let top_bev = smoothstep(-0.46, -0.96, cv);
            let bot_bev = smoothstep(0.46, 0.96, cv);
            let side_sk = smoothstep(0.72, 0.98, abs(cu));
            let base_cap = select(vec3<f32>(0.115, 0.122, 0.136), vec3<f32>(0.165, 0.175, 0.194), is_hov);
            // Concave finger saddle across center horizontal axis + fine grip micro-ridges.
            let dish = 0.82 + 0.24 * sq(cv) - 0.08 * cv;
            let grip_z = (1.0 - smoothstep(0.32, 0.58, abs(cv))) * (1.0 - smoothstep(0.72, 0.86, abs(cu)));
            let ridge = sin(kp.y * (1.55 / max(s * 0.55, 0.55))) * 0.075 * grip_z;

            var cc = srgb_to_aces_hdr(base_cap) * (dish + ridge);
            cc = mix(cc, srgb_to_aces_hdr(vec3<f32>(0.29, 0.31, 0.34)), top_bev * 0.72);
            cc = mix(cc, srgb_to_aces_hdr(vec3<f32>(0.045, 0.048, 0.055)), bot_bev * 0.78);
            cc = mix(cc, srgb_to_aces_hdr(vec3<f32>(0.058, 0.062, 0.072)), side_sk * 0.65);
            cc += vec3<f32>(0.22, 0.24, 0.28) * exp(-sq((kp.y + k_hh - 0.9 * s) / max(0.75 * s, 0.6))) * 0.78;
            if (is_hov) {
                cc += vec3<f32>(0.08, 0.28, 0.24) * exp(-sq((d_cap + 0.7) / 0.85));
            }

            // Embedded glowing ruby-crimson GaAsP LED pip (#FF3B28) inside center lens housing.
            let pip_hw = k_hw * 0.62;
            let pip_hh = max(1.85 * s, 1.5);
            let d_led = sd_round_box(kp, vec2<f32>(pip_hw, pip_hh), 0.75 * s);
            if (eq_on && d_led < 6.0 * s) {
                let spill_g = select(0.32, 0.46, is_hov);
                let spill = exp(-sq(kp.y / max(pip_hh * 2.5, 1.0))) * exp(-sq(kp.x / max(pip_hw * 1.35, 1.0))) * spill_g;
                cc = min(cc + led_ruby * spill, vec3<f32>(1.15));
            }
            if (d_led < 1.3 * s) {
                cc = mix(cc, srgb_to_aces_hdr(vec3<f32>(0.045, 0.012, 0.010)), 1.0 - smoothstep(-0.5, 0.5, d_led - 0.75 * s));
                let lm = 1.0 - smoothstep(-0.5, 0.5, d_led);
                if (eq_on) {
                    let core = exp(-sq(kp.y / max(pip_hh * 0.44, 0.45)));
                    let mult = select(1.68, 2.05, is_hov);
                    let hdr = mix(led_ruby * mult, vec3<f32>(2.40, 1.15, 0.78), core * 0.42);
                    cc = mix(cc, hdr, lm);
                } else {
                    // Dimmed unlit dark-ruby glass lens when EQUALIZATION is bypassed.
                    cc = mix(cc, srgb_to_aces_hdr(vec3<f32>(0.24, 0.045, 0.038)), lm);
                }
            }
            col = mix(col, min(cc, vec3<f32>(1.85)), cm);
        }
    }
    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let px = in.pos.x; let py = in.pos.y;
    let s = max(u_fp.seams_and_scale.y, 0.4);
    let deck = u_fp.deck_rect;

    // Unconditional texture/derivative fetches in uniform control flow.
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

    // 1. Studio obsidian backdrop, twin dark isolation feet & chassis shadow.
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.022, 0.025, 0.032));
    let rib = 0.88 + 0.14 * cos((px / clamp(18.0 * s, 12.0, 30.0)) * TAU);
    let vig = 1.0 - 0.36 * pow(length(vec2<f32>((px / vp_w - 0.5) * 1.15, py / vp_h - 0.52)), 1.7);
    var col = bg_base * rib * clamp(vig, 0.45, 1.05);
    let d_deck = sd_round_box(vec2<f32>(px - (deck.x + deck.z * 0.5), py - (deck.y + deck.w * 0.5)), deck.zw * 0.5, 4.0 * s);
    let foot_h = 12.0 * s; let foot_w = 104.0 * s;
    for (var fi = 0; fi < 2; fi = fi + 1) {
        let fcx = select(deck.x + deck.z * 0.14, deck.x + deck.z * 0.86, fi == 1);
        let fd = sd_round_box(vec2<f32>(px - fcx, py - (deck.y + deck.w + foot_h * 0.44)), vec2<f32>(foot_w * 0.5, foot_h * 0.56), 3.0 * s);
        if (fd < 6.0 * s && py >= deck.y + deck.w - 1.0) {
            let fm = 1.0 - smoothstep(-0.8, 0.8, fd);
            let fc = srgb_to_aces_hdr(vec3<f32>(0.075, 0.080, 0.092)) * (0.72 + 0.28 * cos((px - fcx) / (foot_w * 0.5) * 1.4));
            col = mix(col, fc, fm);
            col *= (1.0 - 0.50 * (1.0 - smoothstep(0.0, 6.0 * s, fd)) * (1.0 - fm));
        }
    }
    let sh_d = sd_round_box(vec2<f32>(px - (deck.x + deck.z * 0.5), py - (deck.y + deck.w * 0.5 + 16.0 * s)), deck.zw * 0.5 + vec2<f32>(8.0 * s, 4.0 * s), 12.0 * s);
    col *= (1.0 - 0.72 * exp(-max(sh_d, 0.0) / max(32.0 * s, 8.0)) * smoothstep(-2.0, 22.0 * s, sh_d + 2.0));
    if (d_deck > 0.6) { return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0); }

    let eq_on = u_fp.flags_and_hover.x > 0.5;
    let hov_fader = i32(round(u_fp.flags_and_hover.y));
    let hov_btn = i32(round(u_fp.flags_and_hover.z));
    let h_rule = floor(u_fp.seams_and_scale.x) + 0.5;

    // 2. Monolithic brushed charcoal-black aluminum fascia + recessed 7L/7R slider banks.
    var chassis = shade_charcoal_al(px, py, deck, al_tex, al_grad, 1.0);
    if (px > deck.x + 14.0 * s && px < deck.x + deck.z - 14.0 * s && abs(py - h_rule) < 1.2) {
        chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.012, 0.014, 0.018)), exp(-sq((py - h_rule) / 0.55)) * 0.85);
        chassis += vec3<f32>(0.055, 0.060, 0.068) * exp(-sq((py - h_rule - 1.0) / 0.55)) * 0.30;
    }
    chassis = shade_slider_bay_tracks(chassis, px, py, u_fp.left_bay_rect, 0, s);
    chassis = shade_slider_bay_tracks(chassis, px, py, u_fp.right_bay_rect, 7, s);

    // 3. Center recessed smoked-glass FL bezel (#040709) + live 4-zone bounce radiosity.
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
            var wall = srgb_to_aces_hdr(vec3<f32>(0.028, 0.032, 0.040)) * (0.65 + 0.50 * bot_hit + 0.15 * top_hit);
            wall += rad * (0.28 + 0.55 * (top_hit + bot_hit) + 0.45 * cham);
            wall += vec3<f32>(0.095, 0.105, 0.12) * exp(-sq((d_bz + 0.8) / 0.75)) * 0.55;
            chassis = mix(chassis, min(wall, vec3<f32>(1.20)), 1.0 - smoothstep(-0.5, 0.5, d_bz));
        }
        if (d_vr <= 0.5) {
            chassis = mix(chassis, sample_display_crisp(px, py, vr), 1.0 - smoothstep(-0.5, 0.5, d_vr));
        }
    }

    // 4. Shared SONY chrome wordmark + SEQ-411 silkscreen decals + emerald POWER LED pin.
    chassis = blend_decal(chassis, px, py, sr_sony, smp_sony, smp_sony_sh, true);
    chassis = blend_decal(chassis, px, py, sr_mod, smp_mod, 0.0, false);
    let led_p = vec2<f32>(px - u_fp.seams_and_scale.z, py - u_fp.seams_and_scale.w);
    let d_pled = length(led_p);
    let pr = max(2.6 * s, 1.9);
    if (d_pled < pr + 6.0 * s) {
        let em = vec3<f32>(0.180, 0.961, 0.580);
        chassis = mix(chassis, vec3<f32>(0.015, 0.018, 0.020), 1.0 - smoothstep(pr, pr + 1.0, d_pled));
        chassis = mix(chassis, em * 1.48, 1.0 - smoothstep(pr * 0.52, pr * 0.95, d_pled));
        chassis += em * exp(-sq(d_pled / (pr * 2.4))) * 0.34;
    }

    // 5. Six sculpted tactile switches (0 = POWER, 1..=5 = Center Console beneath FL window).
    for (var bi = 0; bi < 6; bi = bi + 1) {
        let b = u_fp.buttons[bi];
        let bs = b.zw - b.xy; let bc = (b.xy + b.zw) * 0.5;
        let db = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bs * 0.5, 2.0 * s);
        if (db < 3.0 * s) {
            let st = u_fp.btn_states[bi];
            let lit = clamp(st.x, 0.0, 1.0); let led_rgb = st.yzw;
            var cap = mix(srgb_to_aces_hdr(vec3<f32>(0.135, 0.146, 0.168)), srgb_to_aces_hdr(vec3<f32>(0.088, 0.096, 0.112)), clamp((py - b.y) / max(bs.y, 1.0), 0.0, 1.0));
            cap += vec3<f32>(0.048, 0.052, 0.062) * exp(-sq((py - b.y - 1.0) / max(0.75 * s, 0.5)));
            if (hov_btn == bi) { cap += vec3<f32>(0.055, 0.064, 0.074); }
            if (bi > 0) {
                let ld = sd_round_box(vec2<f32>(px - bc.x, py - (b.y + 4.0 * s)), vec2<f32>(min(bs.x * 0.28, 12.0 * s), 1.30 * s), 0.52 * s);
                cap = mix(cap, select(vec3<f32>(0.022, 0.025, 0.030), led_rgb * (1.20 + 0.30 * lit), lit > 0.05), 1.0 - smoothstep(-0.5, 0.5, ld));
                if (lit > 0.05 && ld > 0.0 && ld < 4.6 * s) { cap += led_rgb * exp(-ld / max(1.65 * s, 0.75)) * 0.26 * lit; }
            } else {
                cap = mix(cap, srgb_to_aces_hdr(vec3<f32>(0.18, 0.96, 0.58)), exp(-sq((db + 1.0 * s) / max(0.8 * s, 0.55))) * 0.16);
            }
            chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.010, 0.012, 0.015)), (1.0 - smoothstep(-0.5, 0.5, db - 1.3 * s)) * 0.85);
            chassis = mix(chassis, min(cap, vec3<f32>(1.45)), 1.0 - smoothstep(-0.5, 0.5, db));
        }
    }

    // 6. 1:1 native-DPI DeckSilkscreenBuffer legends (drawn under slider caps so caps naturally occlude tracks).
    let silk_a = sample_deck_silk(px, py, deck);
    if (silk_a > 0.01) {
        chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.88, 0.90, 0.92)), silk_a * 0.94);
    }

    // 7. 14 sculpted 2.5D concave satin-black slider caps with ruby-crimson GaAsP LED pips (#FF3B28).
    chassis = shade_slider_caps(chassis, px, py, s, eq_on, hov_fader);

    col = mix(col, chassis, 1.0 - smoothstep(-0.5, 0.5, d_deck));
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
