// Bespoke Photorealistic 2.5D Monolithic Chassis Shader: 1998 Sony ES TA-E9000ES
// Satin Champagne-Gold Anodized Aluminum Control Amplifier (1120:462 home ES rack aspect).
// Zero rosewood: twin chamfered monolithic champagne cheek bolsters + 2 px vertical shadow reveals,
// upper-left gold ES ingot, centered dark-bronze SONY wordmark, upper-right model silkscreen,
// left POWER + emerald LED + gold PHONES jack + turned INPUT SELECTOR rotary knob,
// center recessed VFD with diamond-cut chamfered bezel & 4-zone cavity radiosity,
// lower-center hinged flip-down door bay (6 champagne micro-switches),
// right extra-large motorized MASTER VOLUME knob with pinpoint ruby-orange LED dot.

struct TaE9000Uniform {
    canvas_and_mode: vec4<f32>, // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    deck_rect: vec4<f32>,       // [dx, dy, dw, dh]
    fascia_rect: vec4<f32>,     // [rx, ry, rw, rh]
    vfd_bezel_rect: vec4<f32>,  // [bx, by, bw, bh]
    vfd_rect: vec4<f32>,        // [vx, vy, vw, vh]
    door_rect: vec4<f32>,       // [x, y, w, h]
    es_badge_rect: vec4<f32>,   // [x, y, w, h]
    sony_badge_rect: vec4<f32>, // [x, y, w, h]
    model_silk_rect: vec4<f32>, // [x, y, w, h]
    phones_jack: vec4<f32>,     // [cx, cy, r, _]
    knob_input: vec4<f32>,      // [cx, cy, r, input_norm]
    knob_volume: vec4<f32>,     // [cx, cy, r, volume_norm]
    optics: vec4<f32>,          // [unit_s, cheek_w, seam_w, dimmer_gain]
    interact: vec4<f32>,        // [hover_btn, hover_knob, muted, audio_energy]
    buttons: array<vec4<f32>, 7>, // [0]=POWER, [1..6]=door micro-switches
    btn_led_a: vec4<f32>,       // [POWER, SOUND FIELD, DISPLAY, EQ CURVE]
    btn_led_b: vec4<f32>,       // [STREAM, DIMMER, MUTING, _]
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: TaE9000Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_es: texture_2d<f32>;
@group(0) @binding(6) var t_decal_sony: texture_2d<f32>;
@group(0) @binding(7) var t_decal_model: texture_2d<f32>;
@group(0) @binding(8) var s_mat: sampler;
@group(0) @binding(9) var t_mat_champagne: texture_2d<f32>;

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
const CHAMPAGNE_CAP: f32 = 0.78;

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

fn blend_gold_decal(base_col: vec3<f32>, px: f32, py: f32, srect: vec4<f32>, s_pm: vec4<f32>) -> vec3<f32> {
    let u = (px - srect.x) / max(srect.z, 1.0);
    let v = (py - srect.y) / max(srect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.84));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_rgb.r, 0.88), aces_inv_ch(lin_rgb.g, 0.88), aces_inv_ch(lin_rgb.b, 0.88));
        return base_col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return base_col;
}

// Strict zero-halo compositing for dark-bronze silkscreen over light satin champagne aluminum.
fn blend_dark_bronze_decal(base_col: vec3<f32>, px: f32, py: f32, srect: vec4<f32>, s_pm: vec4<f32>) -> vec3<f32> {
    let u = (px - srect.x) / max(srect.z, 1.0);
    let v = (py - srect.y) / max(srect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_raw = clamp(s_pm.rgb / max(s_pm.a, 1.0e-3), vec3<f32>(0.0), vec3<f32>(0.11, 0.088, 0.056));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_raw.r, 0.22), aces_inv_ch(lin_raw.g, 0.20), aces_inv_ch(lin_raw.b, 0.16));
        return base_col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return base_col;
}

fn sample_cavity_radiance(u_norm: f32) -> vec3<f32> {
    let z = clamp(u_norm, 0.0, 1.0) * 3.0;
    let i0 = u32(floor(z));
    let i1 = min(i0 + 1u, 3u);
    let frac_z = fract(z);
    let c0 = u_fp.cavity_radiance[i0];
    let c1 = u_fp.cavity_radiance[i1];
    return mix(c0.rgb * c0.w, c1.rgb * c1.w, frac_z);
}

fn shade_champagne_metal(px: f32, py: f32, rect: vec4<f32>, s: f32, ch_tex: vec4<f32>, ch_grad: vec2<f32>, tint: f32) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    // Authentic pale titanium-champagne anodized aluminum (#DDD0B1), strictly capped below bloom knee.
    let base = srgb_to_hdr_cap(vec3<f32>(0.865, 0.812, 0.688) * tint, CHAMPAGNE_CAP);
    let lum = dot(ch_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let lum_ratio = clamp(lum / 0.532, 0.90, 1.10);
    let grain = (lum_ratio - 1.0) * 0.42 + (ch_tex.a - 0.5) * 0.045;
    let sheen = 0.86 + 0.14 * exp(-sq((v - 0.22) * 2.1)) + 0.06 * exp(-sq((u - 0.44) * 1.9)) - 0.10 * pow(v, 1.5);
    var col = base * sheen * (1.0 + grain);
    // Bounded anisotropic horizontal brush highlight (zero white specular speckles).
    let n_ch = normalize(vec3<f32>(-ch_grad.x * 0.14, -ch_grad.y * 1.10, 1.0));
    let aniso = clamp(pow(max(dot(n_ch, normalize(vec3<f32>(-0.18, -0.54, 1.72))), 0.0), 14.0), 0.0, 0.36);
    col += vec3<f32>(0.028, 0.025, 0.019) * aniso;
    let top_hi = exp(-sq((py - rect.y - 1.2) / max(0.85 * s * 0.75, 0.7)));
    let bot_ao = smoothstep(3.5 * s, 0.0, (rect.y + rect.w) - py);
    col += vec3<f32>(0.10, 0.09, 0.07) * top_hi * 0.28;
    col *= (1.0 - 0.18 * bot_ao);
    return clamp(col, vec3<f32>(0.0), vec3<f32>(CHAMPAGNE_CAP));
}

fn read_btn_led(bi: i32) -> f32 {
    if (bi == 0) { return u_fp.btn_led_a.x; }
    if (bi == 1) { return u_fp.btn_led_a.y; }
    if (bi == 2) { return u_fp.btn_led_a.z; }
    if (bi == 3) { return u_fp.btn_led_a.w; }
    if (bi == 4) { return u_fp.btn_led_b.x; }
    if (bi == 5) { return u_fp.btn_led_b.y; }
    if (bi == 6) { return u_fp.btn_led_b.z; }
    return 0.0;
}

fn shade_turned_knob(
    base_col: vec3<f32>, px: f32, py: f32, knob: vec4<f32>, s: f32,
    is_volume: bool, is_hover: bool, ch_tex: vec4<f32>,
) -> vec3<f32> {
    let p = vec2<f32>(px - knob.x, py - knob.y);
    let r = knob.z;
    let dist = length(p);
    if (dist > r + 10.0 * s) { return base_col; }

    var col = base_col;
    // Soft directional studio drop shadow beneath heavy machined cylinder.
    let sh_d = length(vec2<f32>(p.x - 1.5 * s, p.y - 4.2 * s));
    col *= (1.0 - 0.42 * (1.0 - smoothstep(r * 0.88, r + 9.0 * s, sh_d)));

    // Deep recessed outer collar well.
    let well = 1.0 - smoothstep(r + 1.0 * s, r + 3.0 * s, dist);
    if (well > 0.01) {
        let well_c = srgb_to_hdr_cap(vec3<f32>(0.24, 0.21, 0.16), 0.35);
        col = mix(col, well_c, well * 0.88);
    }

    if (dist <= r + 0.6) {
        let nr = clamp(dist / max(r, 1.0), 0.0, 1.0);
        let ang = atan2(p.y, p.x);
        let grain_k = (dot(ch_tex.rgb, vec3<f32>(0.333)) - 0.50) * 0.05;
        let cyl = 0.72 + 0.24 * cos(ang + 1.25) + 0.10 * cos(ang * 2.0 - 0.6);
        let bevel_zone = smoothstep(0.82, 0.99, nr);
        let face_c = srgb_to_hdr_cap(vec3<f32>(0.85, 0.79, 0.66), CHAMPAGNE_CAP);
        // Silk-fine spun concentric lathe grooves on cap face (ramped off near axis to avoid moire).
        let rings = 0.009 * sin(nr * 145.0) * smoothstep(0.08, 0.34, nr) * (1.0 - bevel_zone);
        var kc = face_c * (cyl + rings + grain_k);
        // Chamfered 45-degree specular bevel highlight ring.
        let bevel_hi = exp(-sq((nr - 0.91) / 0.045)) * (0.45 + 0.55 * max(-p.y / max(dist, 1.0), 0.0));
        kc += vec3<f32>(0.11, 0.10, 0.075) * bevel_hi;
        // Subtle recessed step ring on oversized MASTER VOLUME cylinder.
        if (is_volume) {
            let step_ring = exp(-sq((nr - 0.80) / 0.016));
            kc *= (1.0 - 0.34 * step_ring);
        }
        if (is_hover) { kc += vec3<f32>(0.035, 0.028, 0.018); }

        // Angle pointer: ruby-orange pinpoint LED dot on MASTER VOLUME, machined notch on INPUT SELECTOR.
        let sweep = select(2.10, 2.356, is_volume); // +-120 deg vs +-135 deg
        let theta = -PI * 0.5 + (clamp(knob.w, 0.0, 1.0) * 2.0 - 1.0) * sweep;
        let dir = vec2<f32>(cos(theta), sin(theta));
        if (is_volume) {
            let led_pos = dir * (r * 0.66);
            let ld = length(p - led_pos);
            let led_r = max(2.2 * s, 1.8);
            let collar = 1.0 - smoothstep(led_r * 1.1, led_r * 1.75, ld);
            let core = 1.0 - smoothstep(led_r * 0.45, led_r * 1.05, ld);
            let halo = exp(-sq(ld / (led_r * 2.6))) * 0.42;
            kc = mix(kc, srgb_to_hdr_cap(vec3<f32>(0.18, 0.08, 0.06), 0.25), collar * 0.85);
            kc += srgb_to_hdr_cap(vec3<f32>(1.00, 0.31, 0.22), 0.92) * (core * 1.45 + halo);
        } else {
            let pr = dot(p, dir);
            let perp = abs(p.x * -dir.y + p.y * dir.x);
            if (pr >= r * 0.48 && pr <= r * 0.84) {
                let notch = 1.0 - smoothstep(0.9 * s, 1.7 * s, perp);
                kc = mix(kc, srgb_to_hdr_cap(vec3<f32>(0.18, 0.14, 0.10), 0.20), notch * 0.92);
            }
        }
        let edge_aa = 1.0 - smoothstep(r - 0.6, r + 0.6, dist);
        col = mix(col, clamp(kc, vec3<f32>(0.0), vec3<f32>(0.92)), edge_aa);
    }
    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let px = in.uv.x * vp_w;
    let py = in.uv.y * vp_h;
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let s = max(u_fp.optics.x, 0.25);

    // Uniform control flow texture & derivative fetches (mandatory for WGSL correctness).
    let ch_uv = vec2<f32>(px / (290.0 * s), py / (290.0 * s));
    let ch_tex = textureSample(t_mat_champagne, s_mat, ch_uv);
    let ch_grad = vec2<f32>(dpdx(ch_tex.a), dpdy(ch_tex.a)) * 18.0;

    let es_srect = snap_decal_rect(u_fp.es_badge_rect, t_decal_es);
    let sony_srect = snap_decal_rect(u_fp.sony_badge_rect, t_decal_sony);
    let model_srect = snap_decal_rect(u_fp.model_silk_rect, t_decal_model);
    let s_es = textureSampleBias(t_decal_es, s_decal, decal_uv(px, py, es_srect), -0.45);
    let s_sony = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py, sony_srect), -0.45);
    let s_model = textureSampleBias(t_decal_model, s_decal, decal_uv(px, py, model_srect), -0.45);

    if (!is_fp) {
        return vec4<f32>(sample_display_crisp(px, py, u_fp.vfd_rect), 1.0);
    }

    // Studio obsidian backdrop with subtle ambient rack vignette.
    let bg_v = clamp(py / vp_h, 0.0, 1.0);
    var col = srgb_to_hdr_cap(vec3<f32>(0.055, 0.052, 0.048) * (1.10 - 0.30 * bg_v), 0.12);

    let deck = u_fp.deck_rect;
    let fas = u_fp.fascia_rect;
    let d_deck = sd_round_box(vec2<f32>(px - (deck.x + deck.z * 0.5), py - (deck.y + deck.w * 0.5)), vec2<f32>(deck.z * 0.5, deck.w * 0.5), 3.0 * s);

    // Twin dark-gold isolation feet shadows beneath deck bottom rim.
    let foot_h = 11.0 * s;
    let foot_w = 104.0 * s;
    for (var fi: i32 = 0; fi < 2; fi++) {
        let fcx = select(deck.x + deck.z * 0.14, deck.x + deck.z * 0.86, fi == 1);
        let fd = sd_round_box(vec2<f32>(px - fcx, py - (deck.y + deck.w + foot_h * 0.45)), vec2<f32>(foot_w * 0.5, foot_h * 0.55), 3.0 * s);
        if (fd < 6.0 * s && py >= deck.y + deck.w - 1.0) {
            let fm = 1.0 - smoothstep(-0.8, 0.8, fd);
            let foot_c = srgb_to_hdr_cap(vec3<f32>(0.24, 0.20, 0.13), 0.28) * (0.72 + 0.28 * cos((px - fcx) / (foot_w * 0.5) * 1.4));
            col = mix(col, foot_c, fm);
            col *= (1.0 - 0.48 * (1.0 - smoothstep(0.0, 6.0 * s, fd)) * (1.0 - fm));
        }
    }

    // Soft cast shadow surrounding monolithic aluminum chassis.
    if (d_deck > 0.0) {
        let sh = exp(-d_deck / (22.0 * s)) * 0.62;
        col *= (1.0 - sh);
        return vec4<f32>(max(col, vec3<f32>(0.0)), 1.0);
    }

    // Left & right monolithic chamfered champagne-aluminum cheek bolsters + 2 px vertical reveals.
    let cheek_w = u_fp.optics.y;
    let in_left_cheek = px < deck.x + cheek_w;
    let in_right_cheek = px > deck.x + deck.z - cheek_w;
    let in_left_seam = px >= deck.x + cheek_w && px < fas.x;
    let in_right_seam = px > fas.x + fas.z && px <= deck.x + deck.z - cheek_w;

    if (in_left_cheek || in_right_cheek) {
        let side_t = select((deck.x + deck.z - px) / max(cheek_w, 1.0), (px - deck.x) / max(cheek_w, 1.0), in_left_cheek);
        let bolster_tint = 0.90 + 0.10 * smoothstep(0.0, 0.38, side_t);
        col = shade_champagne_metal(px, py, deck, s, ch_tex, ch_grad, bolster_tint);
        // Subtle outer chamfer highlight on monolithic side cheeks.
        let rim = exp(-sq((side_t - 0.12) / 0.14));
        col += vec3<f32>(0.045, 0.040, 0.030) * rim;
    } else if (in_left_seam || in_right_seam) {
        col = srgb_to_hdr_cap(vec3<f32>(0.15, 0.12, 0.08), 0.16);
    } else {
        col = shade_champagne_metal(px, py, fas, s, ch_tex, ch_grad, 1.00);
    }

    // Lower-center hinged champagne flip-down control door bay (1.5 px machined shadow seams).
    let door = u_fp.door_rect;
    let d_door = sd_round_box(vec2<f32>(px - (door.x + door.z * 0.5), py - (door.y + door.w * 0.5)), vec2<f32>(door.z * 0.5, door.w * 0.5), 2.5 * s);
    if (d_door <= 1.6) {
        let seam_m = 1.0 - smoothstep(0.0, 1.35, abs(d_door));
        if (d_door < 0.0) {
            col = shade_champagne_metal(px, py, door, s, ch_tex, ch_grad, 0.96);
            // Subtle top finger-pull bevel lip along upper door seam.
            let lip = exp(-sq((py - (door.y + 2.2 * s)) / (1.0 * s)));
            col += vec3<f32>(0.055, 0.048, 0.034) * lip;
        }
        col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.22, 0.18, 0.12), 0.22), seam_m * 0.90);
    }

    // Center recessed smoked VFD window with diamond-cut chamfered bezel & 4-zone cavity radiosity.
    let bz = u_fp.vfd_bezel_rect;
    let vr = u_fp.vfd_rect;
    let d_bz = sd_round_box(vec2<f32>(px - (bz.x + bz.z * 0.5), py - (bz.y + bz.w * 0.5)), vec2<f32>(bz.z * 0.5, bz.w * 0.5), 3.0 * s);
    let d_vr = sd_round_box(vec2<f32>(px - (vr.x + vr.z * 0.5), py - (vr.y + vr.w * 0.5)), vec2<f32>(vr.z * 0.5, vr.w * 0.5), 2.0 * s);
    if (d_bz <= 1.0 && d_vr > 0.0) {
        let u_rad = clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0);
        let rad_col = sample_cavity_radiance(u_rad);
        let is_bot = py > vr.y + vr.w;
        let is_top = py < vr.y;
        let bz_tint = select(0.56, select(0.42, 0.72, is_bot), is_top);
        let bz_c = srgb_to_hdr_cap(vec3<f32>(0.76, 0.70, 0.58) * bz_tint, CHAMPAGNE_CAP * 0.85);
        let bevel_glow = rad_col * select(0.08, 0.16, is_bot) * (1.0 - smoothstep(0.0, max(bz.w - vr.w, 6.0) * 0.65, d_vr));
        col = bz_c + bevel_glow;
    } else if (d_vr <= 0.0) {
        let vfd_col = sample_display_crisp(px, py, vr);
        let glass_refl = 0.012 * exp(-sq(((px - vr.x) / max(vr.z, 1.0) * 0.65 + (py - vr.y) / max(vr.w, 1.0) - 0.52) * 3.8));
        col = vfd_col + vec3<f32>(0.90, 0.82, 0.68) * glass_refl;
    }

    // Authentic Nano-Banana Decals (gold ES ingot + zero-halo dark-bronze SONY & model silkscreen).
    col = blend_gold_decal(col, px, py, es_srect, s_es);
    col = blend_dark_bronze_decal(col, px, py, sony_srect, s_sony);
    col = blend_dark_bronze_decal(col, px, py, model_srect, s_model);

    // Gold-sleeved 1/4-inch PHONES stereo jack (lower-left fascia).
    let pj = u_fp.phones_jack;
    let p_pd = length(vec2<f32>(px - pj.x, py - pj.y));
    if (p_pd <= pj.z + 3.0 * s) {
        let outer = 1.0 - smoothstep(pj.z - 0.5, pj.z + 0.8, p_pd);
        let gold_ring = srgb_to_hdr_cap(vec3<f32>(0.76, 0.60, 0.30), 0.72) * (0.78 + 0.22 * cos(atan2(py - pj.y, px - pj.x) + 1.2));
        let bore = 1.0 - smoothstep(pj.z * 0.50, pj.z * 0.60, p_pd);
        let jack_c = mix(gold_ring, srgb_to_hdr_cap(vec3<f32>(0.05, 0.04, 0.03), 0.06), bore);
        col = mix(col, jack_c, outer);
    }

    // Tactile champagne POWER pushbutton (buttons[0], round) + 6 flip-down door micro-switches (buttons[1..6]).
    let hover_btn = i32(round(u_fp.interact.x));
    for (var bi: i32 = 0; bi < 7; bi++) {
        let b = u_fp.buttons[bi];
        let bcx = (b.x + b.z) * 0.5;
        let bcy = (b.y + b.w) * 0.5;
        let bw = (b.z - b.x) * 0.5;
        let bh = (b.w - b.y) * 0.5;
        let d_b = select(
            sd_round_box(vec2<f32>(px - bcx, py - bcy), vec2<f32>(bw, bh), 2.0 * s),
            length(vec2<f32>(px - bcx, py - bcy)) - bh,
            bi == 0,
        );
        if (d_b <= 2.2 * s) {
            let well_m = 1.0 - smoothstep(0.0, 1.8 * s, d_b);
            let cap_m = 1.0 - smoothstep(-0.6, 0.6, d_b);
            let top_l = smoothstep(bcy + bh, bcy - bh, py);
            let cap_c = srgb_to_hdr_cap(vec3<f32>(0.82, 0.77, 0.64) * (0.90 + 0.14 * top_l), CHAMPAGNE_CAP)
                + select(vec3<f32>(0.0), vec3<f32>(0.04, 0.034, 0.022), hover_btn == bi);
            col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.24, 0.20, 0.14), 0.24), well_m * 0.85);
            col = mix(col, cap_c, cap_m);
        }
        // Pinpoint emerald/amber LED indicator above switch.
        let led_on = read_btn_led(bi);
        let led_y = select(b.y - 6.0 * s, b.y - 8.5 * s, bi == 0);
        let ld = length(vec2<f32>(px - bcx, py - led_y));
        if (ld <= 5.5 * s) {
            let l_r = max(1.9 * s, 1.5);
            let l_dot = 1.0 - smoothstep(l_r * 0.45, l_r * 1.15, ld);
            let is_amber_led = bi == 6; // MUTING LED is warm amber
            let on_c = select(srgb_to_hdr_cap(vec3<f32>(0.18, 0.90, 0.56), 0.90), srgb_to_hdr_cap(vec3<f32>(1.00, 0.56, 0.18), 0.92), is_amber_led);
            let off_c = srgb_to_hdr_cap(vec3<f32>(0.22, 0.20, 0.16), 0.22);
            let halo = exp(-sq(ld / (l_r * 2.4))) * 0.34 * led_on;
            col = mix(col, mix(off_c, on_c, led_on), l_dot) + on_c * halo;
        }
    }

    // Turned-champagne rotary knobs: left INPUT SELECTOR + right oversized MASTER VOLUME.
    let hover_knob = i32(round(u_fp.interact.y));
    col = shade_turned_knob(col, px, py, u_fp.knob_input, s, false, hover_knob == 0, ch_tex);
    col = shade_turned_knob(col, px, py, u_fp.knob_volume, s, true, hover_knob == 1, ch_tex);

    // 1:1 dark-bronze pad-printed DeckSilkscreenBuffer legends.
    let silk = sample_deck_silk(px, py, deck);
    if (silk > 0.01) {
        let silk_c = srgb_to_hdr_cap(vec3<f32>(0.19, 0.15, 0.10), 0.20);
        col = mix(col, silk_c, silk * 0.94);
    }

    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.25)), 1.0);
}
