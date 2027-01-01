// Bespoke Photorealistic 2.5D Light-Transport Shader: 1987 Sony STR-AV850 Receiver
// Rectilinear brushed charcoal-black anodized aluminum fascia inscribed with dark-graphite
// architectural modular grid lines, gold-ringed PHONES jack, 10-key Quartz preset pad,
// 8 flush AV source tiles + 4 acoustic processing tiles with corner micro-LED pips,
// recessed crimson LED bar, and twin square-beveled Electronic VOLUME rocker pressure plates.

struct SonyStrAv850Uniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    vfd_bezel_rect: vec4<f32>,
    vfd_rect: vec4<f32>,
    grid_seams_a: vec4<f32>, // [header_rule_y, left_col_x1, right_col_x0, unit_s]
    grid_seams_b: vec4<f32>, // [vfd_split_y, keypad_split_y, lower_proc_split_x, vol_norm]
    left_seams: vec4<f32>,   // [left_y0, left_y1, left_y2, dimmer_gain]
    sony_emblem_rect: vec4<f32>,
    model_decal_rect: vec4<f32>,
    phones_jack: vec4<f32>,
    vol_led_bar_rect: vec4<f32>,
    hover_and_flags: vec4<f32>, // [hovered_btn, muted_01, dbfb_on_01, surr_on_01]
    buttons: array<vec4<f32>, 37>,
    btn_states: array<vec4<f32>, 37>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SonyStrAv850Uniform;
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

fn sd_segment(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0e-5), 0.0, 1.0);
    return length(pa - ba * h);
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

// Crisp machined V-groove dark-graphite architectural grid line.
fn apply_grid_groove(base_col: vec3<f32>, dist: f32) -> vec3<f32> {
    if (dist > 2.2) { return base_col; }
    let core = exp(-sq(dist / 0.62));
    let lip = exp(-sq((dist - 1.05) / 0.55));
    var out_c = mix(base_col, srgb_to_aces_hdr(vec3<f32>(0.015, 0.016, 0.018)), core * 0.88);
    out_c += vec3<f32>(0.022, 0.023, 0.026) * lip * 0.40;
    return out_c;
}

// Rectilinear 1987 Sony brushed charcoal-black anodized aluminum fascia (non-ES, no wood panels).
fn shade_av850_fascia(px: f32, py: f32, rect: vec4<f32>, al_tex: vec4<f32>, al_grad: vec2<f32>, s: f32) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_aces_hdr(vec3<f32>(0.105, 0.109, 0.118));
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let tile_ratio = clamp(al_lum / 0.0162, 0.68, 1.38);
    let groove_ao = 0.88 + 0.24 * al_tex.a;
    let r3 = value_noise(vec2<f32>(px * 0.0025 + 4.1, py * 0.18));
    let streak = (tile_ratio - 1.0) * 0.34 + (r3 - 0.5) * 0.030;

    let softbox = 0.82 + 0.28 * exp(-sq((v - 0.18) * 2.2))
        + 0.14 * exp(-sq((u - 0.48) * 2.0))
        + 0.10 * exp(-sq((u - 0.88) * 2.8))
        - 0.20 * pow(v, 1.85);
    var col = base * (softbox * (1.0 + streak) * groove_ao);

    let n_al = normalize(vec3<f32>(-al_grad.x * 0.22, -al_grad.y * 1.55, 1.0));
    let ndh = max(dot(n_al, normalize(vec3<f32>(-0.18, -0.58, 1.79))), 0.0);
    col += vec3<f32>(0.012, 0.013, 0.015) * min(pow(ndh, 24.0), 0.50) * smoothstep(0.88, 0.04, v);

    let top_ch = smoothstep(3.0 * s, 0.0, py - rect.y);
    let bot_ch = smoothstep(3.0 * s, 0.0, rect.y + rect.w - py);
    let side_ch = smoothstep(3.0 * s, 0.0, px - rect.x) + smoothstep(3.0 * s, 0.0, rect.x + rect.z - px);
    col += vec3<f32>(0.075, 0.078, 0.086) * (top_ch * 0.36 + side_ch * 0.20) - vec3<f32>(0.018) * bot_ch * 0.25;
    return max(min(col, vec3<f32>(0.94)), vec3<f32>(0.0));
}

// Gold-ringed 6.35 mm PHONES stereo jack.
fn shade_gold_phones_jack(base_col: vec3<f32>, px: f32, py: f32, jk: vec4<f32>, s: f32) -> vec3<f32> {
    let p = vec2<f32>(px - jk.x, py - jk.y);
    let d = length(p);
    let r = max(jk.z, 3.5);
    if (d > r + 4.0 * s) { return base_col; }
    var col = base_col * (1.0 - exp(-max(d - r, 0.0) / max(2.2 * s, 0.8)) * 0.58);
    if (d <= r) {
        let ang = atan2(p.y, p.x);
        let hex_f = abs(cos(ang * 3.0));
        let gold_ring = srgb_to_aces_hdr(vec3<f32>(0.78, 0.62, 0.28))
            * (0.68 + 0.38 * cos(ang + 1.0) + 0.08 * hex_f * smoothstep(r * 0.60, r * 0.72, d));
        let inner_sleeve = smoothstep(r * 0.44, r * 0.54, d);
        let bore = 1.0 - smoothstep(r * 0.32, r * 0.42, d);
        var jc = mix(srgb_to_aces_hdr(vec3<f32>(0.24, 0.20, 0.14)), gold_ring, inner_sleeve);
        jc = mix(jc, srgb_to_aces_hdr(vec3<f32>(0.012, 0.013, 0.015)), bore);
        col = mix(col, jc, 1.0 - smoothstep(r - 0.8, r + 0.4, d));
    }
    return min(col, vec3<f32>(0.98));
}

// Recessed crimson LED bar indicator above the Electronic VOLUME rocker plates.
fn shade_vol_led_bar(base_col: vec3<f32>, px: f32, py: f32, bar: vec4<f32>, vol_norm: f32, muted: bool, s: f32) -> vec3<f32> {
    let bc = bar.xy + bar.zw * 0.5;
    let bh = bar.zw * 0.5;
    let db = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bh, 1.5 * s);
    if (db > 3.5 * s) { return base_col; }
    var col = base_col;
    if (db <= 0.6) {
        var tray = srgb_to_aces_hdr(vec3<f32>(0.024, 0.018, 0.020));
        let u = clamp((px - bar.x) / max(bar.z, 1.0), 0.0, 1.0);
        let v = clamp((py - bar.y) / max(bar.w, 1.0), 0.0, 1.0);
        let seg_f = fract(u * 11.0);
        let seg_i = floor(u * 11.0);
        let step_v = (seg_i + 0.5) / 11.0;
        if (seg_f > 0.16 && seg_f < 0.84 && v > 0.24 && v < 0.76) {
            let is_on = step_v <= vol_norm && !muted;
            let crim = vec3<f32>(1.00, 0.18, 0.11);
            tray = select(srgb_to_aces_hdr(vec3<f32>(0.10, 0.032, 0.028)), crim * 1.38, is_on);
        }
        col = mix(col, tray, 1.0 - smoothstep(-0.5, 0.5, db));
    }
    return min(col, vec3<f32>(1.60));
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let px = in.pos.x; let py = in.pos.y;
    let s = max(u_fp.grid_seams_a.w, 0.25);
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

    // 1. Acoustic obsidian studio backdrop + rectilinear feet + chassis cast shadow.
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.022, 0.023, 0.026));
    let rib = 0.88 + 0.14 * cos((px / clamp(18.0 * s, 12.0, 30.0)) * TAU);
    let vig = 1.0 - 0.36 * pow(length(vec2<f32>((px / vp_w - 0.5) * 1.15, py / vp_h - 0.52)), 1.7);
    var col = bg_base * rib * clamp(vig, 0.45, 1.05);
    let d_deck = sd_round_box(vec2<f32>(px - (deck.x + deck.z * 0.5), py - (deck.y + deck.w * 0.5)), deck.zw * 0.5, 2.0 * s);
    let foot_h = 10.0 * s; let foot_w = 98.0 * s;
    for (var fi = 0; fi < 2; fi = fi + 1) {
        let fcx = select(deck.x + deck.z * 0.12, deck.x + deck.z * 0.88, fi == 1);
        let fd = sd_round_box(vec2<f32>(px - fcx, py - (deck.y + deck.w + foot_h * 0.42)), vec2<f32>(foot_w * 0.5, foot_h * 0.58), 2.5 * s);
        if (fd < 6.0 * s && py >= deck.y + deck.w - 1.0) {
            let fm = 1.0 - smoothstep(-0.8, 0.8, fd);
            let fc = srgb_to_aces_hdr(vec3<f32>(0.072, 0.074, 0.080)) * (0.72 + 0.28 * cos((px - fcx) / (foot_w * 0.5) * 1.4));
            col = mix(col, fc, fm);
            col *= (1.0 - 0.50 * (1.0 - smoothstep(0.0, 6.0 * s, fd)) * (1.0 - fm));
        }
    }
    let sh_d = sd_round_box(vec2<f32>(px - (deck.x + deck.z * 0.5), py - (deck.y + deck.w * 0.5 + 15.0 * s)), deck.zw * 0.5 + vec2<f32>(8.0 * s, 4.0 * s), 10.0 * s);
    col *= (1.0 - 0.72 * exp(-max(sh_d, 0.0) / max(32.0 * s, 8.0)) * smoothstep(-2.0, 22.0 * s, sh_d + 2.0));
    if (d_deck > 0.6) { return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0); }

    // 2. Brushed charcoal-black anodized fascia + architectural modular grid grooves.
    var chassis = shade_av850_fascia(px, py, deck, al_tex, al_grad, s);
    let h_rule = floor(u_fp.grid_seams_a.x) + 0.5;
    let l_x1 = floor(u_fp.grid_seams_a.y) + 0.5;
    let r_x0 = floor(u_fp.grid_seams_a.z) + 0.5;
    let v_y = floor(u_fp.grid_seams_b.x) + 0.5;
    let k_y = floor(u_fp.grid_seams_b.y) + 0.5;
    let p_x = floor(u_fp.grid_seams_b.z) + 0.5;
    let vol_norm = clamp(u_fp.grid_seams_b.w, 0.0, 1.0);
    let hov_btn = i32(round(u_fp.hover_and_flags.x));
    let is_muted = u_fp.hover_and_flags.y > 0.5;

    chassis = apply_grid_groove(chassis, abs(py - h_rule));
    if (py > h_rule) {
        chassis = apply_grid_groove(chassis, abs(px - l_x1));
        chassis = apply_grid_groove(chassis, abs(px - r_x0));
        if (px < l_x1) {
            chassis = apply_grid_groove(chassis, abs(py - (floor(u_fp.left_seams.x) + 0.5)));
            chassis = apply_grid_groove(chassis, abs(py - (floor(u_fp.left_seams.y) + 0.5)));
            chassis = apply_grid_groove(chassis, abs(py - (floor(u_fp.left_seams.z) + 0.5)));
        } else if (px < r_x0) {
            chassis = apply_grid_groove(chassis, abs(py - v_y));
            chassis = apply_grid_groove(chassis, abs(py - k_y));
            if (py > k_y) { chassis = apply_grid_groove(chassis, abs(px - p_x)); }
        }
    }

    // 3. Recessed smoked-glass 3-zone VFD cavity + 4-zone live bounce radiosity.
    let bz = u_fp.vfd_bezel_rect; let vr = u_fp.vfd_rect;
    let d_bz = sd_round_box(vec2<f32>(px - (bz.x + bz.z * 0.5), py - (bz.y + bz.w * 0.5)), bz.zw * 0.5, 2.5 * s);
    let d_vr = sd_round_box(vec2<f32>(px - (vr.x + vr.z * 0.5), py - (vr.y + vr.w * 0.5)), vr.zw * 0.5, 1.5 * s);
    if (d_bz < 6.0 * s) {
        let rad = sample_cavity_radiance(clamp((px - bz.x) / max(bz.z, 1.0), 0.0, 1.0));
        chassis += rad * exp(-max(d_bz, 0.0) / max(3.5 * s, 1.0)) * 0.14 * step(0.0, d_bz);
        if (d_bz <= 0.6 && d_vr > 0.0) {
            let top_hit = exp(-sq((py - bz.y) / max(3.0 * s, 1.0)));
            let bot_hit = exp(-sq((bz.y + bz.w - py) / max(3.0 * s, 1.0)));
            let cham = exp(-sq((d_vr - 1.2) / 0.9));
            var wall = srgb_to_aces_hdr(vec3<f32>(0.024, 0.026, 0.030)) * (0.65 + 0.48 * bot_hit + 0.15 * top_hit);
            wall += rad * (0.28 + 0.52 * (top_hit + bot_hit) + 0.44 * cham);
            wall += vec3<f32>(0.09, 0.092, 0.10) * exp(-sq((d_bz + 0.8) / 0.75)) * 0.52;
            chassis = mix(chassis, min(wall, vec3<f32>(1.20)), 1.0 - smoothstep(-0.5, 0.5, d_bz));
        }
        if (d_vr <= 0.5) {
            chassis = mix(chassis, sample_display_crisp(px, py, vr), 1.0 - smoothstep(-0.5, 0.5, d_vr));
        }
    }

    // 4. Shared Sony chrome wordmark + STR-AV850 silkscreen decal.
    chassis = blend_decal(chassis, px, py, sr_sony, smp_sony, smp_sony_sh, true);
    chassis = blend_decal(chassis, px, py, sr_mod, smp_mod, 0.0, false);

    // 5. Gold-ringed PHONES jack & recessed crimson Electronic VOLUME LED bar.
    chassis = shade_gold_phones_jack(chassis, px, py, u_fp.phones_jack, s);
    chassis = shade_vol_led_bar(chassis, px, py, u_fp.vol_led_bar_rect, vol_norm, is_muted, s);

    // 6. 37 architectural switches, flush AV selector tiles w/ corner LED pips & Electronic VOLUME plates.
    for (var bi = 0; bi < 37; bi = bi + 1) {
        let b = u_fp.buttons[bi];
        let bs = b.zw - b.xy; let bc = (b.xy + b.zw) * 0.5;
        let is_rocker = bi >= 35;
        let rad_b = select(1.4 * s, 2.2 * s, is_rocker);
        let db = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bs * 0.5, rad_b);
        if (db < 2.6 * s) {
            let st = u_fp.btn_states[bi];
            let lit = clamp(st.x, 0.0, 1.0); let led_rgb = st.yzw;
            let ty = clamp((py - b.y) / max(bs.y, 1.0), 0.0, 1.0);
            var cap = mix(srgb_to_aces_hdr(vec3<f32>(0.132, 0.136, 0.146)), srgb_to_aces_hdr(vec3<f32>(0.082, 0.085, 0.092)), ty);
            if (is_rocker) {
                // Large square-beveled brushed-metal Electronic VOLUME tactile pressure plate.
                let edge_d = min(min(px - b.x, b.z - px), min(py - b.y, b.w - py));
                let cham = smoothstep(10.0 * s, 0.0, edge_d);
                let top_lit = smoothstep(0.55, 0.0, ty);
                cap = mix(srgb_to_aces_hdr(vec3<f32>(0.148, 0.152, 0.164)), srgb_to_aces_hdr(vec3<f32>(0.098, 0.102, 0.112)), ty);
                cap *= (0.94 + 0.12 * (al_tex.a - 0.5));
                cap += vec3<f32>(0.075, 0.078, 0.086) * cham * (0.35 + 0.65 * top_lit);
                // Embossed triangular directional chevron (up on 35, down on 36).
                let tip_y = select(bc.y + 22.0 * s, bc.y - 22.0 * s, bi == 35);
                let base_y = select(bc.y + 6.0 * s, bc.y - 6.0 * s, bi == 35);
                let chev_d = min(
                    sd_segment(vec2<f32>(px, py), vec2<f32>(bc.x - 16.0 * s, base_y), vec2<f32>(bc.x, tip_y)),
                    sd_segment(vec2<f32>(px, py), vec2<f32>(bc.x + 16.0 * s, base_y), vec2<f32>(bc.x, tip_y)),
                );
                cap += led_rgb * (1.0 - smoothstep(0.8 * s, 2.2 * s, chev_d)) * (0.35 + 0.65 * lit);
                let pip_p = vec2<f32>(b.x + 14.0 * s, b.y + 12.0 * s);
                let pd = length(vec2<f32>(px - pip_p.x, py - pip_p.y));
                cap = mix(cap, led_rgb * (1.1 + 0.3 * lit), 1.0 - smoothstep(2.2 * s, 3.2 * s, pd));
            } else if (bi >= 23) {
                // Flush square AV selector & processing tiles with corner micro-LED pip.
                let pip_c = vec2<f32>(b.z - 8.5 * s, b.y + 8.5 * s);
                let pd = length(vec2<f32>(px - pip_c.x, py - pip_c.y));
                let pm = 1.0 - smoothstep(2.2 * s, 3.2 * s, pd);
                let unlit_p = srgb_to_aces_hdr(vec3<f32>(0.025, 0.026, 0.030));
                cap = mix(cap, select(unlit_p, led_rgb * (1.28 + 0.28 * lit), lit > 0.05), pm);
                if (lit > 0.05 && pd < 10.0 * s) {
                    cap += led_rgb * exp(-pd / max(3.6 * s, 1.0)) * 0.26 * lit;
                }
            } else if (bi > 0) {
                let ld = sd_round_box(vec2<f32>(px - bc.x, py - (b.y + 4.0 * s)), vec2<f32>(min(bs.x * 0.26, 10.0 * s), 1.2 * s), 0.5 * s);
                cap = mix(cap, select(srgb_to_aces_hdr(vec3<f32>(0.022, 0.023, 0.026)), led_rgb * (1.18 + 0.28 * lit), lit > 0.05), 1.0 - smoothstep(-0.5, 0.5, ld));
                if (lit > 0.05 && ld > 0.0 && ld < 4.5 * s) { cap += led_rgb * exp(-ld / max(1.6 * s, 0.7)) * 0.22 * lit; }
            } else {
                // POWER switch subtle emerald bevel accent.
                cap = mix(cap, srgb_to_aces_hdr(vec3<f32>(0.22, 0.96, 0.62)), exp(-sq((db + 1.0 * s) / max(0.8 * s, 0.55))) * 0.24);
            }
            if (hov_btn == bi) { cap += vec3<f32>(0.052, 0.056, 0.062); }
            cap += vec3<f32>(0.044, 0.046, 0.052) * exp(-sq((py - b.y - 1.0) / max(0.75 * s, 0.5)));
            chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.010, 0.011, 0.013)), (1.0 - smoothstep(-0.5, 0.5, db - 1.1 * s)) * 0.88);
            chassis = mix(chassis, min(cap, vec3<f32>(1.55)), 1.0 - smoothstep(-0.5, 0.5, db));
        }
    }

    // 7. 1:1 native-DPI DeckSilkscreenBuffer legends.
    let silk_a = sample_deck_silk(px, py, deck);
    if (silk_a > 0.01) {
        chassis = mix(chassis, srgb_to_aces_hdr(vec3<f32>(0.88, 0.89, 0.91)), silk_a * 0.94);
    }

    col = mix(col, chassis, 1.0 - smoothstep(-0.5, 0.5, d_deck));
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
