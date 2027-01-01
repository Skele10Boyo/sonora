// Bespoke Photorealistic 2.5D Twin-Chassis Shader: 1995 Sony MHC-99ES Mini-ES Stack
// Stacked 280 mm Midi-ES (880x520 ref): cooled satin champagne-titanium silver-gold fascia,
// monolithic chamfered side cheeks (no wood panels), machined dark horizontal shadow-gap seam,
// upper-right dark obsidian-anodized trim band framing gold-ivory MHC-99ES silkscreen decal,
// diamond-cut smoked VFD bezel with 4-zone bounce radiosity, lower BI-AMP DRIVE obsidian plaque,
// JOG/EQ shuttle encoder, BASS/TREBLE trim knobs, and 104 px spun-champagne MASTER VOLUME.

struct SonyMhc99EsUniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    fascia_rect: vec4<f32>,
    obsidian_trim_rect: vec4<f32>,
    bi_amp_panel_rect: vec4<f32>,
    vfd_bezel_rect: vec4<f32>,
    vfd_rect: vec4<f32>,
    es_badge_rect: vec4<f32>,
    sony_badge_rect: vec4<f32>,
    model_silk_rect: vec4<f32>,
    phones_jack: vec4<f32>,
    seams_and_scale: vec4<f32>, // [cheek_w, seam_w, seam_y, unit_s]
    hover_and_opts: vec4<f32>,  // [hovered_btn, hovered_knob, dimmer_gain, audio_energy]
    flags: vec4<f32>,           // [bi_amp_on, dbfb_mode, muted_01, vfd_view]
    knobs: array<vec4<f32>, 4>,
    buttons: array<vec4<f32>, 21>,
    btn_states: array<vec4<f32>, 21>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SonyMhc99EsUniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_es: texture_2d<f32>;
@group(0) @binding(6) var t_decal_sony: texture_2d<f32>;
@group(0) @binding(7) var t_decal_model: texture_2d<f32>;
@group(0) @binding(8) var s_mat: sampler;
@group(0) @binding(9) var t_mat_champagne: texture_2d<f32>;

struct VsOut { @builtin(position) pos: vec4<f32>, @location(0) uv: vec2<f32>, };

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    let x = f32((vid << 1u) & 2u); let y = f32(vid & 2u);
    var out: VsOut;
    out.pos = vec4<f32>(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
    out.uv = vec2<f32>(x, y);
    return out;
}

const PI: f32 = 3.14159265;
const TITANIUM_CAP: f32 = 0.78;

fn sq(x: f32) -> f32 { return x * x; }

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32, cap: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.90);
    let a = 2.51 - 2.43 * y; let b = 0.03 - 0.59 * y; let c = -0.14 * y;
    return clamp((-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / max(2.0 * a, 1.0e-5), 0.0, cap);
}

fn srgb_to_hdr_cap(c_srgb: vec3<f32>, cap: f32) -> vec3<f32> {
    let lin = vec3<f32>(srgb_ch_to_lin(c_srgb.r), srgb_ch_to_lin(c_srgb.g), srgb_ch_to_lin(c_srgb.b));
    return min(vec3<f32>(aces_inv_ch(lin.r, cap), aces_inv_ch(lin.g, cap), aces_inv_ch(lin.b, cap)), vec3<f32>(cap));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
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

fn decal_uv(px: f32, py: f32, srect: vec4<f32>) -> vec2<f32> {
    return vec2<f32>((px - srect.x) / max(srect.z, 1.0), (py - srect.y) / max(srect.w, 1.0));
}

fn blend_gold_decal(base_col: vec3<f32>, px: f32, py: f32, srect: vec4<f32>, s_pm: vec4<f32>, boost: f32) -> vec3<f32> {
    let u = (px - srect.x) / max(srect.z, 1.0); let v = (py - srect.y) / max(srect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4) * boost, vec3<f32>(0.0), vec3<f32>(0.92));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_rgb.r, 0.96), aces_inv_ch(lin_rgb.g, 0.96), aces_inv_ch(lin_rgb.b, 0.96));
        return base_col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return base_col;
}

fn blend_dark_bronze_decal(base_col: vec3<f32>, px: f32, py: f32, srect: vec4<f32>, s_pm: vec4<f32>) -> vec3<f32> {
    let u = (px - srect.x) / max(srect.z, 1.0); let v = (py - srect.y) / max(srect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_raw = clamp(s_pm.rgb / max(s_pm.a, 1.0e-3), vec3<f32>(0.0), vec3<f32>(0.10, 0.082, 0.056));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_raw.r, 0.22), aces_inv_ch(lin_raw.g, 0.20), aces_inv_ch(lin_raw.b, 0.16));
        return base_col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return base_col;
}

fn sample_cavity_radiance(u_norm: f32) -> vec3<f32> {
    let z = clamp(u_norm, 0.0, 1.0) * 3.0;
    let i0 = u32(floor(z)); let i1 = min(i0 + 1u, 3u);
    let c0 = u_fp.cavity_radiance[i0]; let c1 = u_fp.cavity_radiance[i1];
    return mix(c0.rgb * c0.w, c1.rgb * c1.w, fract(z));
}

// Satin champagne-titanium silver-gold brushed fascia (cooler than TA-E9000ES warm gold).
fn shade_titanium_metal(px: f32, py: f32, rect: vec4<f32>, s: f32, ch_tex: vec4<f32>, ch_grad: vec2<f32>, tint: f32) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_hdr_cap(vec3<f32>(0.835, 0.806, 0.745) * tint, TITANIUM_CAP);
    let lum = dot(ch_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let grain = (clamp(lum / 0.532, 0.90, 1.10) - 1.0) * 0.44 + (ch_tex.a - 0.5) * 0.050;
    let sheen = 0.88 + 0.13 * exp(-sq((v - 0.24) * 2.2)) + 0.05 * exp(-sq((u - 0.46) * 1.9)) - 0.09 * pow(v, 1.5);
    var col = base * sheen * (1.0 + grain);
    let n_ch = normalize(vec3<f32>(-ch_grad.x * 0.14, -ch_grad.y * 1.25, 1.0));
    let aniso = clamp(pow(max(dot(n_ch, normalize(vec3<f32>(-0.16, -0.56, 1.72))), 0.0), 15.0), 0.0, 0.34);
    col += vec3<f32>(0.025, 0.024, 0.022) * aniso;
    let top_hi = exp(-sq((py - rect.y - 1.2) / max(0.85 * s * 0.75, 0.7)));
    let bot_ao = smoothstep(3.5 * s, 0.0, (rect.y + rect.w) - py);
    return clamp((col + vec3<f32>(0.09, 0.088, 0.082) * top_hi * 0.26) * (1.0 - 0.16 * bot_ao), vec3<f32>(0.0), vec3<f32>(TITANIUM_CAP));
}

fn shade_turned_knob(
    base_col: vec3<f32>, px: f32, py: f32, knob: vec4<f32>, s: f32,
    kind: i32, is_hover: bool, ch_tex: vec4<f32>,
) -> vec3<f32> {
    let p = vec2<f32>(px - knob.x, py - knob.y);
    let r = knob.z; let dist = length(p);
    if (dist > r + 11.0 * s) { return base_col; }
    var col = base_col;
    let sh_d = length(vec2<f32>(p.x - 1.6 * s, p.y - 4.4 * s));
    col *= (1.0 - 0.44 * (1.0 - smoothstep(r * 0.88, r + 9.5 * s, sh_d)));
    let well = 1.0 - smoothstep(r + 0.8 * s, r + 2.8 * s, dist);
    if (well > 0.01) {
        col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.21, 0.20, 0.18), 0.30), well * 0.88);
    }
    if (dist <= r + 0.6) {
        let nr = clamp(dist / max(r, 1.0), 0.0, 1.0);
        let ang = atan2(p.y, p.x);
        let grain_k = (dot(ch_tex.rgb, vec3<f32>(0.333)) - 0.50) * 0.05;
        let cyl = 0.72 + 0.24 * cos(ang + 1.25) + 0.10 * cos(ang * 2.0 - 0.6);
        let bevel_zone = smoothstep(0.82, 0.99, nr);
        let rings = 0.011 * sin(nr * select(96.0, 150.0, kind == 3)) * smoothstep(0.08, 0.34, nr) * (1.0 - bevel_zone);
        var kc = srgb_to_hdr_cap(vec3<f32>(0.83, 0.80, 0.73), TITANIUM_CAP) * (cyl + rings + grain_k);
        let bevel_hi = exp(-sq((nr - 0.91) / 0.045)) * (0.45 + 0.55 * max(-p.y / max(dist, 1.0), 0.0));
        kc += vec3<f32>(0.11, 0.108, 0.100) * bevel_hi;
        if (kind == 0) {
            // Subtle dimpled jog ring recess.
            kc *= (1.0 - 0.26 * exp(-sq((nr - 0.76) / 0.022)));
            let knurl = 0.025 * cos(ang * 32.0) * smoothstep(0.84, 0.96, nr);
            kc += vec3<f32>(knurl);
        } else if (kind == 3) {
            kc *= (1.0 - 0.34 * exp(-sq((nr - 0.80) / 0.016)));
        }
        if (is_hover) { kc += vec3<f32>(0.032, 0.030, 0.026); }

        let sweep = select(2.15, 2.356, kind == 3);
        let theta = -PI * 0.5 + (clamp(knob.w, 0.0, 1.0) * 2.0 - 1.0) * sweep;
        let dir = vec2<f32>(cos(theta), sin(theta));
        if (kind == 3) {
            // Amber-red optical pointer LED tracking motorized MASTER VOLUME servo.
            let led_pos = dir * (r * 0.67);
            let ld = length(p - led_pos);
            let led_r = max(2.4 * s, 1.9);
            let collar = 1.0 - smoothstep(led_r * 1.1, led_r * 1.8, ld);
            let core = 1.0 - smoothstep(led_r * 0.42, led_r * 1.05, ld);
            let halo = exp(-sq(ld / (led_r * 2.8))) * 0.48;
            kc = mix(kc, srgb_to_hdr_cap(vec3<f32>(0.16, 0.06, 0.04), 0.20), collar * 0.88);
            kc += vec3<f32>(1.00, 0.26, 0.12) * (core * 1.65 + halo);
        } else if (kind == 0) {
            let dimp = length(p - dir * (r * 0.54));
            let dm = 1.0 - smoothstep(r * 0.12, r * 0.19, dimp);
            kc = mix(kc, srgb_to_hdr_cap(vec3<f32>(0.52, 0.48, 0.42), 0.48), dm * 0.62);
        } else {
            let pr = dot(p, dir); let perp = abs(p.x * -dir.y + p.y * dir.x);
            if (pr >= r * 0.44 && pr <= r * 0.84) {
                let notch = 1.0 - smoothstep(0.85 * s, 1.6 * s, perp);
                kc = mix(kc, srgb_to_hdr_cap(vec3<f32>(0.16, 0.14, 0.12), 0.18), notch * 0.92);
            }
        }
        col = mix(col, clamp(kc, vec3<f32>(0.0), vec3<f32>(1.40)), 1.0 - smoothstep(r - 0.6, r + 0.6, dist));
    }
    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let px = in.uv.x * vp_w; let py = in.uv.y * vp_h;
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let s = max(u_fp.seams_and_scale.w, 0.25);

    // Uniform control-flow texture and derivative fetches (mandatory in WGSL).
    let ch_tex = textureSample(t_mat_champagne, s_mat, vec2<f32>(px / (260.0 * s), py / (260.0 * s)));
    let ch_grad = vec2<f32>(dpdx(ch_tex.a), dpdy(ch_tex.a)) * 18.0;
    let es_sr = snap_decal_rect(u_fp.es_badge_rect, t_decal_es);
    let sony_sr = snap_decal_rect(u_fp.sony_badge_rect, t_decal_sony);
    let mod_sr = snap_decal_rect(u_fp.model_silk_rect, t_decal_model);
    let s_es = textureSampleBias(t_decal_es, s_decal, decal_uv(px, py, es_sr), -0.45);
    let s_sony = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py, sony_sr), -0.45);
    let s_mod = textureSampleBias(t_decal_model, s_decal, decal_uv(px, py, mod_sr), -0.45);

    if (!is_fp) {
        return vec4<f32>(clamp(sample_display_crisp(px, py, u_fp.vfd_rect), vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
    }

    // Studio obsidian backdrop.
    let bg_v = clamp(py / vp_h, 0.0, 1.0);
    var col = srgb_to_hdr_cap(vec3<f32>(0.048, 0.050, 0.056) * (1.08 - 0.30 * bg_v), 0.12);
    let deck = u_fp.deck_rect; let fas = u_fp.fascia_rect;
    let d_deck = sd_round_box(vec2<f32>(px - (deck.x + deck.z * 0.5), py - (deck.y + deck.w * 0.5)), deck.zw * 0.5, 3.0 * s);

    // Twin dark-champagne isolation feet beneath lower Bi-Amp amplifier deck.
    let foot_h = 12.0 * s; let foot_w = 96.0 * s;
    for (var fi = 0; fi < 2; fi = fi + 1) {
        let fcx = select(deck.x + deck.z * 0.16, deck.x + deck.z * 0.84, fi == 1);
        let fd = sd_round_box(vec2<f32>(px - fcx, py - (deck.y + deck.w + foot_h * 0.45)), vec2<f32>(foot_w * 0.5, foot_h * 0.55), 3.0 * s);
        if (fd < 6.0 * s && py >= deck.y + deck.w - 1.0) {
            let fm = 1.0 - smoothstep(-0.8, 0.8, fd);
            let foot_c = srgb_to_hdr_cap(vec3<f32>(0.22, 0.20, 0.17), 0.26) * (0.72 + 0.28 * cos((px - fcx) / (foot_w * 0.5) * 1.4));
            col = mix(col, foot_c, fm);
            col *= (1.0 - 0.50 * (1.0 - smoothstep(0.0, 6.0 * s, fd)) * (1.0 - fm));
        }
    }
    if (d_deck > 0.0) {
        col *= (1.0 - exp(-d_deck / (22.0 * s)) * 0.62);
        return vec4<f32>(max(col, vec3<f32>(0.0)), 1.0);
    }

    // Monolithic satin champagne-titanium side bolsters + 2px vertical reveals + twin decks.
    let cheek_w = u_fp.seams_and_scale.x; let seam_y = u_fp.seams_and_scale.z;
    let in_l = px < deck.x + cheek_w; let in_r = px > deck.x + deck.z - cheek_w;
    let in_v_seam = (px >= deck.x + cheek_w && px < fas.x) || (px > fas.x + fas.z && px <= deck.x + deck.z - cheek_w);
    if (in_l || in_r) {
        let side_t = select((deck.x + deck.z - px) / max(cheek_w, 1.0), (px - deck.x) / max(cheek_w, 1.0), in_l);
        col = shade_titanium_metal(px, py, deck, s, ch_tex, ch_grad, 0.90 + 0.10 * smoothstep(0.0, 0.38, side_t));
        col += vec3<f32>(0.042, 0.040, 0.036) * exp(-sq((side_t - 0.12) / 0.14));
    } else if (in_v_seam) {
        col = srgb_to_hdr_cap(vec3<f32>(0.10, 0.095, 0.088), 0.12);
    } else {
        let is_lower = py > seam_y;
        let deck_sub = select(
            vec4<f32>(fas.x, fas.y, fas.z, max(seam_y - fas.y, 1.0)),
            vec4<f32>(fas.x, seam_y, fas.z, max(fas.y + fas.w - seam_y, 1.0)),
            is_lower,
        );
        col = shade_titanium_metal(px, py, deck_sub, s, ch_tex, ch_grad, select(1.00, 0.97, is_lower));
    }

    // Machined dark horizontal inter-chassis shadow-gap seam separating Upper & Lower Decks.
    let gap_d = abs(py - seam_y);
    if (gap_d < 5.5 * s) {
        let dark_gap = 1.0 - smoothstep(1.2 * s, 2.8 * s, gap_d);
        let top_lip = exp(-sq((py - (seam_y - 3.2 * s)) / max(1.0 * s, 0.6)));
        let bot_lip = exp(-sq((py - (seam_y + 3.2 * s)) / max(1.0 * s, 0.6)));
        col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.045, 0.045, 0.050), 0.06), dark_gap * 0.96);
        col += vec3<f32>(0.055, 0.053, 0.048) * (top_lip * 0.45 + bot_lip * 0.72);
    }

    // Sleek dark obsidian-anodized upper bezel trim band framing gold-ivory MHC-99ES silkscreen decal.
    let tr = u_fp.obsidian_trim_rect;
    let d_tr = sd_round_box(vec2<f32>(px - (tr.x + tr.z * 0.5), py - (tr.y + tr.w * 0.5)), tr.zw * 0.5, 3.0 * s);
    if (d_tr <= 1.8 * s) {
        let trim_m = 1.0 - smoothstep(-0.6, 0.6, d_tr);
        let well_m = 1.0 - smoothstep(0.0, 1.6 * s, d_tr);
        let obs_base = srgb_to_hdr_cap(vec3<f32>(0.062, 0.066, 0.074), 0.08);
        let top_bvl = exp(-sq((py - tr.y - 1.0) / max(1.1 * s, 0.6)));
        let obs_c = obs_base + vec3<f32>(0.040, 0.036, 0.030) * top_bvl * 0.55;
        col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.16, 0.14, 0.12), 0.18), well_m * 0.65);
        col = mix(col, obs_c, trim_m);
    }

    // Authentic Nano-Banana Decals: gold ES ingot & dark-bronze SONY on fascia; gold-ivory MHC-99ES on obsidian trim!
    col = blend_gold_decal(col, px, py, es_sr, s_es, 1.0);
    col = blend_dark_bronze_decal(col, px, py, sony_sr, s_sony);
    col = blend_gold_decal(col, px, py, mod_sr, s_mod, 1.28);

    // Lower deck dark-obsidian BI-AMP DRIVE escutcheon plaque with twin emerald (HIGH) & amber (LOW) jewel indicators.
    let bp = u_fp.bi_amp_panel_rect;
    let d_bp = sd_round_box(vec2<f32>(px - (bp.x + bp.z * 0.5), py - (bp.y + bp.w * 0.5)), bp.zw * 0.5, 4.0 * s);
    if (d_bp <= 2.2 * s) {
        let pm = 1.0 - smoothstep(-0.6, 0.6, d_bp);
        let well_bp = 1.0 - smoothstep(0.0, 2.0 * s, d_bp);
        let obs_p = srgb_to_hdr_cap(vec3<f32>(0.068, 0.072, 0.080), 0.09);
        col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.18, 0.16, 0.13), 0.20), well_bp * 0.72);
        col = mix(col, obs_p, pm);
        // Twin illuminated jewels: emerald HIGH (left) and amber LOW (right).
        let j_hi = length(vec2<f32>(px - (bp.x + 68.0 * s), py - (bp.y + 45.0 * s)));
        let j_lo = length(vec2<f32>(px - (bp.x + 182.0 * s), py - (bp.y + 45.0 * s)));
        let jr = max(5.2 * s, 2.8);
        let e_pulse = 0.72 + 0.45 * clamp(u_fp.hover_and_opts.w, 0.0, 1.0);
        if (j_hi < jr * 3.0) {
            let rim_h = 1.0 - smoothstep(jr - 0.5, jr + 1.0, j_hi);
            let core_h = 1.0 - smoothstep(jr * 0.35, jr * 0.90, j_hi);
            col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.70, 0.64, 0.50), 0.65), rim_h * 0.80);
            col += vec3<f32>(0.18, 0.96, 0.62) * (core_h * 1.15 * e_pulse + exp(-sq(j_hi / (jr * 1.8))) * 0.28 * e_pulse);
        }
        if (j_lo < jr * 3.0) {
            let rim_l = 1.0 - smoothstep(jr - 0.5, jr + 1.0, j_lo);
            let core_l = 1.0 - smoothstep(jr * 0.35, jr * 0.90, j_lo);
            col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.70, 0.64, 0.50), 0.65), rim_l * 0.80);
            col += vec3<f32>(1.00, 0.58, 0.16) * (core_l * 1.15 * e_pulse + exp(-sq(j_lo / (jr * 1.8))) * 0.28 * e_pulse);
        }
    }

    // Center recessed panoramic smoked-obsidian VFD window with diamond-cut champagne bevel & 4-zone bounce.
    let bz = u_fp.vfd_bezel_rect; let vr = u_fp.vfd_rect;
    let d_bz = sd_round_box(vec2<f32>(px - (bz.x + bz.z * 0.5), py - (bz.y + bz.w * 0.5)), bz.zw * 0.5, 3.5 * s);
    let d_vr = sd_round_box(vec2<f32>(px - (vr.x + vr.z * 0.5), py - (vr.y + vr.w * 0.5)), vr.zw * 0.5, 2.0 * s);
    if (d_bz <= 1.0 && d_vr > 0.0) {
        let rad_col = sample_cavity_radiance(clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0));
        let is_bot = py > vr.y + vr.w; let is_top = py < vr.y;
        let bz_tint = select(0.56, select(0.42, 0.72, is_bot), is_top);
        let bz_c = srgb_to_hdr_cap(vec3<f32>(0.74, 0.71, 0.64) * bz_tint, TITANIUM_CAP * 0.85);
        col = bz_c + rad_col * select(0.10, 0.20, is_bot) * (1.0 - smoothstep(0.0, max(bz.w - vr.w, 6.0) * 0.70, d_vr));
    } else if (d_vr <= 0.0) {
        let vfd_col = sample_display_crisp(px, py, vr);
        let glass_refl = 0.011 * exp(-sq(((px - vr.x) / max(vr.z, 1.0) * 0.65 + (py - vr.y) / max(vr.w, 1.0) - 0.50) * 3.8));
        col = vfd_col + vec3<f32>(0.88, 0.90, 0.92) * glass_refl;
    }

    // Gold-ringed 1/4-inch PHONES stereo jack.
    let pj = u_fp.phones_jack; let pd = length(vec2<f32>(px - pj.x, py - pj.y));
    if (pd <= pj.z + 3.0 * s) {
        let outer = 1.0 - smoothstep(pj.z - 0.5, pj.z + 0.8, pd);
        let gold_ring = srgb_to_hdr_cap(vec3<f32>(0.78, 0.62, 0.30), 0.74) * (0.76 + 0.24 * cos(atan2(py - pj.y, px - pj.x) + 1.1));
        let bore = 1.0 - smoothstep(pj.z * 0.48, pj.z * 0.58, pd);
        col = mix(col, mix(gold_ring, srgb_to_hdr_cap(vec3<f32>(0.04, 0.04, 0.04), 0.06), bore), outer);
    }

    // 21 tactile champagne-titanium metallic pushbuttons + LED pips.
    let hover_btn = i32(round(u_fp.hover_and_opts.x));
    for (var bi = 0; bi < 21; bi = bi + 1) {
        let b = u_fp.buttons[bi]; let bc = (b.xy + b.zw) * 0.5; let bh = (b.zw - b.xy) * 0.5;
        let is_src = bi >= 15 && bi <= 19; let is_drv = bi >= 12 && bi <= 14;
        let st = u_fp.btn_states[bi]; let lit = clamp(st.x, 0.0, 1.0); let lrgb = st.yzw;
        if (is_src) {
            let pip_d = sd_round_box(vec2<f32>(px - bc.x, py - (b.y - 7.0 * s)), vec2<f32>(8.0 * s, 1.8 * s), 0.8 * s);
            if (pip_d < 4.5 * s) {
                col = mix(col, select(srgb_to_hdr_cap(vec3<f32>(0.18, 0.19, 0.18), 0.20), lrgb * 1.40, lit > 0.05), 1.0 - smoothstep(-0.5, 0.5, pip_d));
                if (lit > 0.05 && pip_d > 0.0) { col += lrgb * exp(-pip_d / max(2.2 * s, 0.8)) * 0.30 * lit; }
            }
        }
        let d_b = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bh, 2.2 * s);
        if (d_b <= 2.2 * s) {
            let well_m = 1.0 - smoothstep(0.0, 1.8 * s, d_b);
            let cap_m = 1.0 - smoothstep(-0.6, 0.6, d_b);
            let top_l = smoothstep(bc.y + bh.y, bc.y - bh.y, py);
            var cap_c = srgb_to_hdr_cap(vec3<f32>(0.80, 0.77, 0.71) * (0.90 + 0.14 * top_l), TITANIUM_CAP);
            if (hover_btn == bi) { cap_c += vec3<f32>(0.042, 0.040, 0.036); }
            if (is_drv || bi == 20) {
                let ld = sd_round_box(vec2<f32>(px - bc.x, py - (b.y + 4.0 * s)), vec2<f32>(min(bh.x * 0.50, 10.0 * s), 1.3 * s), 0.5 * s);
                cap_c = mix(cap_c, select(srgb_to_hdr_cap(vec3<f32>(0.18, 0.16, 0.14), 0.20), lrgb * 1.35, lit > 0.05), 1.0 - smoothstep(-0.5, 0.5, ld));
            }
            col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.22, 0.20, 0.18), 0.24), well_m * 0.85);
            col = mix(col, min(cap_c, vec3<f32>(1.40)), cap_m);
        }
    }

    // Turned champagne-titanium knobs: Jog/EQ Shuttle, BASS, TREBLE, and 104px motorized MASTER VOLUME.
    let hov_k = i32(round(u_fp.hover_and_opts.y));
    col = shade_turned_knob(col, px, py, u_fp.knobs[0], s, 0, hov_k == 0, ch_tex);
    col = shade_turned_knob(col, px, py, u_fp.knobs[1], s, 1, hov_k == 1, ch_tex);
    col = shade_turned_knob(col, px, py, u_fp.knobs[2], s, 2, hov_k == 2, ch_tex);
    col = shade_turned_knob(col, px, py, u_fp.knobs[3], s, 3, hov_k == 3, ch_tex);

    // 1:1 contrast-aware DeckSilkscreenBuffer: warm gold-ivory inside dark BI-AMP plaque, dark bronze elsewhere.
    let silk = sample_deck_silk(px, py, deck);
    if (silk > 0.01) {
        let in_bp = px >= bp.x && px <= bp.x + bp.z && py >= bp.y && py <= bp.y + bp.w;
        let ink_c = select(
            srgb_to_hdr_cap(vec3<f32>(0.14, 0.11, 0.08), 0.18),
            srgb_to_hdr_cap(vec3<f32>(0.90, 0.82, 0.64), 0.92),
            in_bp,
        );
        col = mix(col, ink_c, silk * 0.92);
    }
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
