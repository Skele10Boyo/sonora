// Bespoke Photorealistic 2.5D Light-Transport Shader: Klark Teknik DN60
// Natural clear-anodized brushed silver-aluminum 19-inch 3U studio rack panel
// (~#C4C9D1..#D5DAE2 sRGB, strictly clamped <= 0.92 linear HDR -> ZERO bloom washout!),
// 4 authentic punched oval 19-inch rack-mount slots, 2 Lanczos-3 mipmapped Nano-Banana
// decals (riveted KLARK TEKNIK nameplate + DN60 model plate, both with 1.5 px AO shadow),
// balanced 3-pin female Neutrik XLR MIC INPUT socket, stepped REF LEVEL collet knob,
// recessed brass screwdriver INTENSITY trim pot, tactile dark-grey push-switches with
// discrete 3mm (T-1) LEDs in dark plastic collars, heavy right mains POWER rocker switch,
// and crisp matte charcoal-black (#171A20) studio silkscreen.

struct KlarkDn60Uniform {
    canvas_and_mode: vec4<f32>,  // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    deck_rect: vec4<f32>,        // [dx, dy, dw, dh]
    fascia_rect: vec4<f32>,      // [rx, ry, rw, rh]
    seams: vec4<f32>,            // [ear_seam_l, ear_seam_r, header_rule_y, unit_s]
    bay_seams: vec4<f32>,        // [left_bay_seam_x, right_bay_seam_x, hover_btn, hover_knob]
    led_window_rect: vec4<f32>,  // [lx, ly, lw, lh]
    nameplate_rect: vec4<f32>,   // [x, y, w, h]
    model_plate_rect: vec4<f32>, // [x, y, w, h]
    xlr_socket: vec4<f32>,       // [cx, cy, r, 0.0]
    knob_ref: vec4<f32>,         // [cx, cy, r, norm_01]
    trim_pot: vec4<f32>,         // [cx, cy, r, intensity_step]
    power_jewel: vec4<f32>,      // [cx, cy, r, audio_energy]
    flags: vec4<f32>,            // [resp_mode, 0.0, 0.0, 0.0]
    rack_slots: array<vec4<f32>, 4>,
    buttons: array<vec4<f32>, 13>,
    btn_states: array<vec4<f32>, 13>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: KlarkDn60Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_np: texture_2d<f32>;
@group(0) @binding(6) var t_decal_mp: texture_2d<f32>;
@group(0) @binding(7) var s_mat: sampler;
@group(0) @binding(8) var t_mat_al_silver: texture_2d<f32>;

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
const TAU: f32 = 6.28318530;
const SILVER_CAP: f32 = 0.92;

fn sq(x: f32) -> f32 {
    return x * x;
}

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.84);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    let disc = max(b * b - 4.0 * a * c, 0.0);
    return clamp((-b + sqrt(disc)) / max(2.0 * a, 1.0e-5), 0.0, SILVER_CAP);
}

// Strict <= 0.92 linear HDR conversion so brushed silver aluminum gets ZERO bloom washout.
fn srgb_to_panel_hdr(c_srgb: vec3<f32>) -> vec3<f32> {
    let lin = vec3<f32>(
        srgb_ch_to_lin(c_srgb.r),
        srgb_ch_to_lin(c_srgb.g),
        srgb_ch_to_lin(c_srgb.b),
    );
    return min(
        vec3<f32>(aces_inv_ch(lin.r), aces_inv_ch(lin.g), aces_inv_ch(lin.b)),
        vec3<f32>(SILVER_CAP),
    );
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn sd_capsule_h(p: vec2<f32>, half_len: f32, r: f32) -> f32 {
    let qx = clamp(p.x, -half_len, half_len);
    return length(vec2<f32>(p.x - qx, p.y)) - r;
}

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(127.1, 311.7));
    p += dot(p, p + vec2<f32>(34.23, 34.23));
    return fract(p.x * p.y);
}

fn value_noise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (vec2<f32>(3.0) - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2<f32>(1.0, 0.0));
    let c = hash21(i + vec2<f32>(0.0, 1.0));
    let d = hash21(i + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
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
    let dw = f32(dims.x);
    let dh = f32(dims.y);
    let lx = px - rect.x;
    let ly = py - rect.y;
    let rw = max(rect.z, 1.0);
    let rh = max(rect.w, 1.0);
    if (abs(rw - dw) < 1.5 && abs(rh - dh) < 1.5) {
        let tx = clamp(i32(floor(lx)), 0, i32(dims.x) - 1);
        let ty = clamp(i32(floor(ly)), 0, i32(dims.y) - 1);
        return max(textureLoad(t_disp, vec2<i32>(tx, ty), 0).rgb, vec3<f32>(0.0));
    }
    let u = clamp(lx / rw, 0.0, 1.0);
    let v = clamp(ly / rh, 0.0, 1.0);
    return max(textureSampleLevel(t_disp, s_lin, vec2<f32>(u, v), 0.0).rgb, vec3<f32>(0.0));
}

fn sample_deck_silk(px: f32, py: f32, deck: vec4<f32>) -> f32 {
    let dims = textureDimensions(t_silk);
    let ix = i32(floor(px - deck.x));
    let iy = i32(floor(py - deck.y));
    if (ix < 0 || ix >= i32(dims.x) || iy < 0 || iy >= i32(dims.y)) {
        return 0.0;
    }
    return clamp(textureLoad(t_silk, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn snap_decal_rect(rect: vec4<f32>, tex: texture_2d<f32>) -> vec4<f32> {
    if (rect.z <= 1.0 || rect.w <= 1.0) {
        return vec4<f32>(0.0);
    }
    let dims = textureDimensions(tex);
    let ar = f32(dims.x) / max(f32(dims.y), 1.0);
    let dh = max(round(rect.w), 1.0);
    let dw = max(dh * ar, 1.0);
    return vec4<f32>(round(rect.x), round(rect.y), dw, dh);
}

fn decal_uv(px: f32, py: f32, srect: vec4<f32>) -> vec2<f32> {
    return vec2<f32>(
        (px - srect.x) / max(srect.z, 1.0),
        (py - srect.y) / max(srect.w, 1.0),
    );
}

fn blend_decal_sampled(
    base_col: vec3<f32>,
    px: f32,
    py: f32,
    srect: vec4<f32>,
    s_pm: vec4<f32>,
    sh_a: f32,
) -> vec3<f32> {
    if (srect.z <= 1.0 || srect.w <= 1.0) {
        return base_col;
    }
    var col = base_col;
    // Subtle 1.5 px downward AO contact shadow grounding each riveted aluminum plate
    let sh_u = (px - srect.x) / srect.z;
    let sh_v = (py - 1.5 - srect.y) / srect.w;
    if (sh_u >= 0.0 && sh_u <= 1.0 && sh_v >= 0.0 && sh_v <= 1.0) {
        col *= (1.0 - clamp(sh_a * 0.42, 0.0, 0.56));
    }
    let u = (px - srect.x) / srect.z;
    let v = (py - srect.y) / srect.w;
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.76));
        let hdr_rgb = clamp(
            vec3<f32>(aces_inv_ch(lin_rgb.r), aces_inv_ch(lin_rgb.g), aces_inv_ch(lin_rgb.b)),
            vec3<f32>(0.0),
            vec3<f32>(0.88),
        );
        col = col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return min(col, vec3<f32>(SILVER_CAP));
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

// Natural clear-anodized brushed silver-aluminum (~#C4C9D1..#D5DAE2 sRGB, clamped <= 0.84 / 0.92 linear HDR)
// detail-modulated by the seamless clear-silver rack aluminum optical tile.
fn shade_silver_aluminum(
    px: f32,
    py: f32,
    rect: vec4<f32>,
    sil_tex: vec4<f32>,
    sil_grad: vec2<f32>,
) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);

    // Subtle cool-silver studio tone so surface reads unmistakably natural brushed aluminum without clipping
    let base_srgb = mix(vec3<f32>(0.768, 0.788, 0.820), vec3<f32>(0.835, 0.855, 0.886), 0.45);
    let base = srgb_to_panel_hdr(base_srgb);

    // Seamless periodic brushed-silver optical tile normalized around measured linear mean (0.4958).
    let sil_lum = dot(sil_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let tile_ratio = clamp(sil_lum / 0.4958, 0.78, 1.22);
    let groove_ao = 0.93 + 0.14 * sil_tex.a;
    let r3 = value_noise(vec2<f32>(px * 0.003 + 7.2, py * 0.22));
    let grain = (tile_ratio - 1.0) * 0.55 + (r3 - 0.5) * 0.024;

    // Gentle overhead studio softbox sheen (never blows out into bloom > 1.15!)
    let softbox = 0.90 + 0.14 * exp(-sq((v - 0.18) * 2.0))
        + 0.06 * exp(-sq((u - 0.34) * 2.1))
        + 0.05 * exp(-sq((u - 0.76) * 2.3))
        - 0.11 * pow(v, 1.55);

    var col = base * (softbox * (1.0 + grain) * groove_ao);
    let n_sil = normalize(vec3<f32>(-sil_grad.x * 0.30, -sil_grad.y * 2.10, 1.0));
    let ndh_g = max(dot(n_sil, normalize(vec3<f32>(-0.20, -0.58, 1.79))), 0.0);
    col += vec3<f32>(0.028, 0.030, 0.034) * pow(ndh_g, 20.0) * (1.0 - 0.35 * v);
    let micro_hi = smoothstep(0.60, 0.96, sil_tex.a);
    col += vec3<f32>(0.020, 0.022, 0.025) * micro_hi * (1.0 - 0.4 * v);
    return clamp(col, vec3<f32>(0.0), vec3<f32>(0.84));
}

// Recessed machined Phillips screw head used on XLR flange.
fn shade_phillips_screw(base_col: vec3<f32>, p: vec2<f32>, r: f32, s: f32) -> vec3<f32> {
    let d = length(p);
    if (d > r + 1.5 * s) {
        return base_col;
    }
    var col = base_col;
    let ring = exp(-max(d - r, 0.0) / max(0.9 * s, 0.6)) * 0.42;
    col *= (1.0 - ring * smoothstep(r - 0.5, r + 0.5, d));
    let m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (m > 0.001) {
        let rn = d / max(r, 1.0);
        let l_dir = normalize(vec3<f32>(-0.35, -0.58, 0.74));
        let n = normalize(vec3<f32>(p / max(r, 1.0) * 0.45, 0.88));
        var sc = srgb_to_panel_hdr(vec3<f32>(0.54, 0.56, 0.60))
            * (0.55 + 0.55 * max(dot(n, l_dir), 0.0));
        sc += vec3<f32>(0.18, 0.19, 0.21) * ggx_spec(n, vec3<f32>(0.0, 0.0, 1.0), l_dir, 0.25);
        // Rotated Phillips cross recess
        let cs = 0.7071;
        let rp = vec2<f32>(p.x * cs - p.y * cs, p.x * cs + p.y * cs);
        let cross_arm = min(
            max(abs(rp.x) - r * 0.14, abs(rp.y) - r * 0.56),
            max(abs(rp.y) - r * 0.14, abs(rp.x) - r * 0.56),
        );
        if (cross_arm < 0.7) {
            let cm = 1.0 - smoothstep(-0.4, 0.5, cross_arm);
            sc = mix(sc, srgb_to_panel_hdr(vec3<f32>(0.06, 0.065, 0.075)), cm * 0.92);
        }
        sc *= (0.85 + 0.15 * (1.0 - rn * rn));
        col = mix(col, min(sc, vec3<f32>(SILVER_CAP)), m);
    }
    return min(col, vec3<f32>(SILVER_CAP));
}

// Balanced 2.5D Neutrik 3-pin female XLR chassis socket (satin nickel flange, PUSH latch, twin screws, 3 pin sleeves).
fn shade_xlr_socket(base_col: vec3<f32>, px: f32, py: f32, sock: vec4<f32>, s: f32) -> vec3<f32> {
    let p = vec2<f32>(px - sock.x, py - sock.y);
    let r = max(sock.z, 8.0);
    let d_circ = length(p);
    if (d_circ > r + 14.0 * s) {
        return base_col;
    }

    var col = base_col;
    let l_dir = normalize(vec3<f32>(-0.32, -0.55, 0.77));
    let v_dir = vec3<f32>(0.0, 0.0, 1.0);

    // Circular mounting flange with machined outer rim and twin diagonal ears
    let ear_pos_a = vec2<f32>(-0.76 * r, -0.76 * r);
    let ear_pos_b = vec2<f32>(0.76 * r, 0.76 * r);
    let d_flange = min(
        d_circ - r,
        min(length(p - ear_pos_a) - r * 0.34, length(p - ear_pos_b) - r * 0.34),
    );
    // Cast AO shadow on brushed silver panel
    let sh_d = length(p - vec2<f32>(1.6 * s, 3.0 * s)) - r;
    col *= (1.0 - exp(-max(sh_d, 0.0) / max(3.6 * s, 1.0)) * 0.42 * smoothstep(-1.0, 0.8, d_flange));

    let fl_m = 1.0 - smoothstep(-0.5, 0.5, d_flange);
    if (fl_m > 0.001) {
        let ang = atan2(p.y, p.x);
        let rn = clamp(d_circ / r, 0.0, 1.3);
        let rad_br = 0.90 + 0.10 * sin(ang * 2.0 - 0.8) + 0.04 * cos(rn * 28.0);
        var fc = srgb_to_panel_hdr(vec3<f32>(0.68, 0.70, 0.74)) * rad_br;
        let bevel = exp(-sq((d_flange + 0.9 * s) / max(1.0 * s, 0.7)));
        fc += vec3<f32>(0.18, 0.19, 0.21) * bevel * select(0.35, 0.75, p.y < 0.0);
        // Dark machined edge seam separating nickel shell from silver rack panel
        let seam = 1.0 - smoothstep(0.0, 1.1 * s, abs(d_flange + 0.3));
        fc = mix(fc, srgb_to_panel_hdr(vec3<f32>(0.18, 0.19, 0.22)), seam * 0.65);

        // Inner recessed satin-nickel ring lip surrounding the black PBT insert
        let bore_r = r * 0.74;
        if (d_circ < bore_r + 2.6 * s) {
            let lip_n = normalize(vec3<f32>(-p / max(d_circ, 1.0) * 0.45, 0.89));
            let lip_c = srgb_to_panel_hdr(vec3<f32>(0.50, 0.52, 0.56))
                * (0.62 + 0.48 * max(dot(lip_n, l_dir), 0.0))
                + vec3<f32>(0.16, 0.17, 0.19) * ggx_spec(lip_n, v_dir, l_dir, 0.28);
            let lip_m = 1.0 - smoothstep(-0.5, 0.5, d_circ - (bore_r + 2.0 * s));
            fc = mix(fc, min(lip_c, vec3<f32>(SILVER_CAP)), lip_m);
        }

        // Recessed matte-black PBT female XLR insert bore + bottom polarization keyway notch
        let d_bore = d_circ - bore_r;
        if (d_bore < 0.8) {
            let bm = 1.0 - smoothstep(-0.5, 0.5, d_bore);
            let brn = d_circ / bore_r;
            let wall_sh = smoothstep(0.55, 1.0, brn);
            var ic = srgb_to_panel_hdr(vec3<f32>(0.055, 0.058, 0.066)) * (1.05 - 0.58 * wall_sh);
            // Subtle inner lip AO under top brow
            let brow_ao = smoothstep(0.25, -0.95, p.y / bore_r) * smoothstep(0.50, 0.96, brn);
            ic *= (1.0 - 0.65 * brow_ao);

            // Top polarization latch cutout recess
            let d_key = sd_round_box(p - vec2<f32>(0.0, -bore_r * 0.86), vec2<f32>(r * 0.14, r * 0.12), 0.8 * s);
            if (d_key < 0.6) {
                ic = mix(ic, srgb_to_panel_hdr(vec3<f32>(0.015, 0.016, 0.020)), 1.0 - smoothstep(-0.5, 0.5, d_key));
            }

            // 3 accurate female XLR contact pin sleeves (Pin 1 right, Pin 2 left, Pin 3 bottom center)
            let pin_r = r * 0.165;
            let pins = array<vec2<f32>, 3>(
                vec2<f32>(-bore_r * 0.42, -bore_r * 0.12),
                vec2<f32>( bore_r * 0.42, -bore_r * 0.12),
                vec2<f32>( 0.0,             bore_r * 0.44),
            );
            for (var pi = 0; pi < 3; pi = pi + 1) {
                let pp = p - pins[pi];
                let dp = length(pp);
                if (dp < pin_r + 1.6 * s) {
                    let bezel_m = 1.0 - smoothstep(-0.5, 0.5, dp - (pin_r + 1.0 * s));
                    ic = mix(ic, srgb_to_panel_hdr(vec3<f32>(0.018, 0.020, 0.024)), bezel_m * 0.90);
                    let ring_m = 1.0 - smoothstep(-0.5, 0.5, dp - pin_r);
                    if (ring_m > 0.001) {
                        let pn = dp / pin_r;
                        // Satin gold-brass female contact sleeve surrounding dark hollow socket hole
                        let gold_sleeve = srgb_to_panel_hdr(vec3<f32>(0.76, 0.64, 0.36))
                            * (0.72 + 0.32 * sin(atan2(pp.y, pp.x) - 1.1));
                        let hole_m = 1.0 - smoothstep(0.46, 0.58, pn);
                        let pin_c = mix(gold_sleeve, srgb_to_panel_hdr(vec3<f32>(0.012, 0.012, 0.016)), hole_m);
                        ic = mix(ic, pin_c, ring_m);
                    }
                }
            }
            fc = mix(fc, min(ic, vec3<f32>(SILVER_CAP)), bm);
        }
        col = mix(col, min(fc, vec3<f32>(SILVER_CAP)), fl_m);
    }

    // Twin countersunk Phillips flange mounting screws
    col = shade_phillips_screw(col, p - ear_pos_a, r * 0.165, s);
    col = shade_phillips_screw(col, p - ear_pos_b, r * 0.165, s);

    // Top rectangular satin-nickel `PUSH` release latch tab
    let tab_c = vec2<f32>(0.0, -r * 0.90);
    let tab_h = vec2<f32>(r * 0.38, r * 0.175);
    let d_tab = sd_round_box(p - tab_c, tab_h, 1.2 * s);
    if (d_tab < 2.2 * s) {
        let t_sh = exp(-max(d_tab, 0.0) / max(1.4 * s, 0.8)) * 0.50;
        col *= (1.0 - t_sh * smoothstep(-0.5, 0.6, d_tab));
        if (d_tab < 0.7) {
            let tm = 1.0 - smoothstep(-0.5, 0.5, d_tab);
            let tv = clamp((p.y - (tab_c.y - tab_h.y)) / (tab_h.y * 2.0), 0.0, 1.0);
            var tc = srgb_to_panel_hdr(vec3<f32>(0.76, 0.78, 0.82)) * mix(1.08, 0.76, tv);
            let t_rim = 1.0 - smoothstep(0.0, 0.85, abs(d_tab + 0.4));
            tc = mix(tc, srgb_to_panel_hdr(vec3<f32>(0.24, 0.26, 0.30)), t_rim * 0.55);
            col = mix(col, min(tc, vec3<f32>(SILVER_CAP)), tm);
        }
    }
    return min(col, vec3<f32>(SILVER_CAP));
}

// Stepped dark-charcoal/silver studio collet rotary attenuator knob (REF LEVEL).
fn shade_collet_knob(
    base_col: vec3<f32>,
    px: f32,
    py: f32,
    knob: vec4<f32>,
    s: f32,
    is_hov: bool,
) -> vec3<f32> {
    let p = vec2<f32>(px - knob.x, py - knob.y);
    let r = max(knob.z, 6.0);
    let kv = clamp(knob.w, 0.0, 1.0);
    let d = length(p);
    if (d > r + 13.0 * s) {
        return base_col;
    }

    var col = base_col;
    let start_a = -0.75 * PI;
    let span_a = 1.50 * PI;
    let val_ang = start_a + kv * span_a;
    let ang_top = atan2(p.x, -p.y);

    // Charcoal-black radial studio scale ticks (-30, -20, -10, 0, +10 dBu)
    let t_in = r + 2.4 * s;
    let t_out_maj = r + 7.2 * s;
    let t_out_min = r + 4.8 * s;
    if (d >= t_in - 0.8 && d <= t_out_maj + 0.8 && abs(ang_top) <= 0.80 * PI) {
        let u_ang = (ang_top - start_a) / span_a;
        let idx_f = u_ang * 12.0;
        let idx_i = clamp(i32(round(idx_f)), 0, 12);
        let da_px = abs(idx_f - f32(idx_i)) * (span_a / 12.0) * d;
        let is_maj = (idx_i % 3) == 0;
        let r_end = select(t_out_min, t_out_maj, is_maj);
        let t_hw = select(0.50, 0.88, is_maj) * max(s * 0.44, 0.65);
        if (d <= r_end + 0.6 && da_px < t_hw + 0.7) {
            let tm = (1.0 - smoothstep(-0.5, 0.5, da_px - t_hw))
                * smoothstep(-0.5, 0.5, d - t_in)
                * (1.0 - smoothstep(-0.5, 0.5, d - r_end));
            col = mix(col, srgb_to_panel_hdr(vec3<f32>(0.09, 0.10, 0.125)), tm * select(0.68, 0.94, is_maj));
        }
    }

    // Cast shadow onto brushed silver panel
    let sh_d = length(p - vec2<f32>(2.4 * s, 4.4 * s)) - (r + 0.4 * s);
    col *= (1.0 - exp(-max(sh_d, 0.0) / max(4.2 * s, 1.0)) * 0.50);

    // Outer stepped dark-charcoal ribbed collet skirt
    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let l_key = normalize(vec3<f32>(-0.34, -0.56, 0.76));
        let v_dir = vec3<f32>(0.0, 0.0, 1.0);
        let flute = cos((ang_top - val_ang) * 20.0);
        let rad_dir = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
        let tang_dir = vec2<f32>(-rad_dir.y, rad_dir.x);
        let n_skirt = normalize(vec3<f32>(rad_dir * 0.76 + tang_dir * (flute * 0.34), 0.52));
        let s_alb = srgb_to_panel_hdr(vec3<f32>(0.18, 0.19, 0.22));
        let s_diff = 0.28 + 0.72 * max(dot(n_skirt, l_key), 0.0);
        let s_spec = ggx_spec(n_skirt, v_dir, l_key, 0.34) * 0.45;
        let flute_ao = 0.64 + 0.36 * smoothstep(-0.6, 0.6, flute);
        var kc = (s_alb * s_diff + vec3<f32>(0.55, 0.58, 0.62) * s_spec) * flute_ao;

        // Raised matte-slate collet cap + spun brushed-silver inset disc
        let cap_r = r * 0.76;
        let cap_m = 1.0 - smoothstep(-0.5, 0.5, d - cap_r);
        if (cap_m > 0.001) {
            let top_c = srgb_to_panel_hdr(vec3<f32>(0.22, 0.23, 0.26)) * (0.90 + 0.18 * (-p.y / cap_r));
            let inner_r = cap_r * 0.62;
            var cc = top_c;
            if (d < inner_r + 0.8) {
                let im = 1.0 - smoothstep(-0.5, 0.5, d - inner_r);
                let lobe = pow(abs(cos(2.0 * (ang_top - val_ang) - 0.5)), 1.5);
                let disc = mix(
                    srgb_to_panel_hdr(vec3<f32>(0.62, 0.64, 0.68)),
                    srgb_to_panel_hdr(vec3<f32>(0.78, 0.80, 0.84)),
                    lobe,
                );
                cc = mix(cc, disc, im);
            }
            // Crisp white pointer bar sweeping accurately to `val_ang`
            let dir = vec2<f32>(sin(val_ang), -cos(val_ang));
            let perp = vec2<f32>(dir.y, -dir.x);
            let along = dot(p, dir);
            let side = abs(dot(p, perp));
            if (along >= r * 0.22 && along <= r * 0.94 && side < 1.35 * s) {
                let pm = 1.0 - smoothstep(0.45 * s, 1.15 * s, side);
                cc = mix(cc, srgb_to_panel_hdr(vec3<f32>(0.90, 0.91, 0.93)), pm * 0.96);
            }
            if (is_hov) {
                cc = min(cc + vec3<f32>(0.08, 0.02, 0.02), vec3<f32>(SILVER_CAP));
            }
            kc = mix(kc, cc, cap_m);
        }
        col = mix(col, min(kc, vec3<f32>(SILVER_CAP)), body_m);
    }
    return min(col, vec3<f32>(SILVER_CAP));
}

// Recessed brass slotted screwdriver trimmer pot (`INTENSITY`: 100% / 75% / 55%).
fn shade_trim_pot(base_col: vec3<f32>, px: f32, py: f32, pot: vec4<f32>, s: f32, is_hov: bool) -> vec3<f32> {
    let p = vec2<f32>(px - pot.x, py - pot.y);
    let r = max(pot.z, 4.0);
    let d = length(p);
    if (d > r + 4.0 * s) {
        return base_col;
    }
    var col = base_col;
    let well_r = r + 1.8 * s;
    if (d < well_r + 0.8) {
        let wm = 1.0 - smoothstep(-0.5, 0.5, d - well_r);
        col = mix(col, srgb_to_panel_hdr(vec3<f32>(0.12, 0.13, 0.15)), wm * 0.92);
    }
    let rm = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (rm > 0.001) {
        let step_i = i32(round(pot.w));
        let ang = select(select(-0.45, 0.0, step_i == 1), 0.55, step_i >= 2);
        let dir = vec2<f32>(cos(ang), sin(ang));
        let perp = vec2<f32>(-dir.y, dir.x);
        let rn = d / r;
        let brass = srgb_to_panel_hdr(vec3<f32>(0.76, 0.62, 0.30)) * (0.78 + 0.28 * (1.0 - rn * rn));
        let slot_w = r * 0.20;
        let slot_l = r * 0.86;
        let along = abs(dot(p, dir));
        let across = abs(dot(p, perp));
        var pc = brass;
        if (along < slot_l && across < slot_w) {
            let sm = (1.0 - smoothstep(slot_w * 0.65, slot_w, across))
                * (1.0 - smoothstep(slot_l * 0.82, slot_l, along));
            pc = mix(pc, srgb_to_panel_hdr(vec3<f32>(0.08, 0.07, 0.04)), sm * 0.92);
        }
        if (is_hov) {
            pc = min(pc + vec3<f32>(0.12, 0.08, 0.02), vec3<f32>(SILVER_CAP));
        }
        col = mix(col, min(pc, vec3<f32>(SILVER_CAP)), rm);
    }
    return min(col, vec3<f32>(SILVER_CAP));
}

// Round T-1 (3mm) status LED inside dark molded plastic collar.
fn shade_t1_led(
    base_col: vec3<f32>,
    p: vec2<f32>,
    r: f32,
    is_lit: bool,
    led_col: vec3<f32>,
) -> vec3<f32> {
    let d = length(p);
    if (d > r * 3.4) {
        return base_col;
    }
    var col = base_col;
    if (is_lit) {
        let glow = exp(-sq(d / max(r * 2.2, 1.0))) * 0.22;
        col = min(col + led_col * glow, vec3<f32>(SILVER_CAP));
    }
    let bezel_r = r * 1.48;
    if (d < bezel_r + 0.7) {
        let bm = 1.0 - smoothstep(-0.5, 0.5, d - bezel_r);
        col = mix(col, srgb_to_panel_hdr(vec3<f32>(0.08, 0.085, 0.10)), bm * 0.95);
    }
    if (d < r + 0.6) {
        let lm = 1.0 - smoothstep(-0.5, 0.5, d - r);
        let rn = d / max(r, 1.0);
        if (is_lit) {
            let hot = exp(-sq(rn * 1.55));
            let dome = mix(led_col * 1.52, vec3<f32>(2.10, 1.85, 1.60), hot * 0.48);
            col = mix(col, dome, lm);
        } else {
            let off_dome = srgb_to_panel_hdr(max(led_col * 0.22, vec3<f32>(0.08, 0.06, 0.06)))
                * (0.72 + 0.28 * (1.0 - rn * rn));
            col = mix(col, off_dome, lm);
        }
    }
    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let px = in.pos.x;
    let py = in.pos.y;
    let s = max(u_fp.seams.w, 0.4);

    // Sample seamless clear-silver rack aluminum tile & micro-height gradient in uniform control flow.
    let mat_scale = max(s, 0.75);
    let sil_uv = vec2<f32>(px, py) / (300.0 * mat_scale);
    let sil_tex = textureSampleBias(t_mat_al_silver, s_mat, sil_uv, -0.25);
    let sil_grad = vec2<f32>(dpdx(sil_tex.a), dpdy(sil_tex.a));

    // BareSpectrum Mode: edge-to-edge 1:1 native physical-pixel ruby-crimson LED matrix
    if (!is_fp) {
        let active_rect = vec4<f32>(0.0, 0.0, vp_w, vp_h);
        let c = sample_display_crisp(px, py, active_rect);
        return vec4<f32>(clamp(c, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
    }

    // Unconditionally sample BOTH Lanczos-3 mipmapped Klark Teknik decals in uniform control flow
    let srect_np = snap_decal_rect(u_fp.nameplate_rect, t_decal_np);
    let srect_mp = snap_decal_rect(u_fp.model_plate_rect, t_decal_mp);

    let smp_np = textureSampleBias(t_decal_np, s_decal, decal_uv(px, py, srect_np), -0.45);
    let smp_np_sh = textureSampleBias(t_decal_np, s_decal, decal_uv(px, py - 1.5, srect_np), -0.45).a;
    let smp_mp = textureSampleBias(t_decal_mp, s_decal, decal_uv(px, py, srect_mp), -0.45);
    let smp_mp_sh = textureSampleBias(t_decal_mp, s_decal, decal_uv(px, py - 1.5, srect_mp), -0.45).a;

    let deck = u_fp.deck_rect;
    let rx = u_fp.fascia_rect.x;
    let ry = u_fp.fascia_rect.y;
    let rw = u_fp.fascia_rect.z;
    let rh = u_fp.fascia_rect.w;
    let ear_l = floor(u_fp.seams.x) + 0.5;
    let ear_r = floor(u_fp.seams.y) + 0.5;
    let header_rule_y = floor(u_fp.seams.z) + 0.5;
    let left_seam = floor(u_fp.bay_seams.x) + 0.5;
    let right_seam = floor(u_fp.bay_seams.y) + 0.5;
    let hover_btn = i32(round(u_fp.bay_seams.z));
    let hover_knob = i32(round(u_fp.bay_seams.w));
    let led_rect = u_fp.led_window_rect;
    let resp_mode = i32(round(u_fp.flags.x));

    // 1. Dark graphite studio rack backdrop (#0A0C10)
    let bg_base = srgb_to_panel_hdr(vec3<f32>(0.036, 0.042, 0.056));
    let rib_pitch = clamp(22.0 * s, 14.0, 34.0);
    let rib_n = normalize(vec3<f32>(sin((px / rib_pitch) * TAU) * 0.32, 0.0, 1.0));
    let bg_l = normalize(vec3<f32>(-0.22, -0.44, 0.87));
    let wall_spot = 0.78 + 0.56 * exp(-sq((in.uv.x - 0.5) * 1.48) - sq((in.uv.y - 0.46) * 1.68));
    let vig = clamp(1.0 - 0.44 * pow(length((in.uv - vec2<f32>(0.5, 0.50)) * vec2<f32>(1.12, 1.38)), 1.6), 0.28, 1.0);
    let bg_col = min(bg_base * (0.58 + 0.80 * max(dot(rib_n, bg_l), 0.0)) * wall_spot * vig, vec3<f32>(SILVER_CAP));
    var col = bg_col;

    // 2. Multi-radius AO cast shadow behind 19-inch 3U chassis
    let f_center = vec2<f32>(rx + rw * 0.5, ry + rh * 0.5);
    let f_half = vec2<f32>(rw * 0.5, rh * 0.5);
    let d_deck = sd_round_box(vec2<f32>(px, py) - f_center, f_half, 2.2 * s);
    let sh_contact = exp(-max(d_deck, 0.0) / max(4.5 * s, 1.0)) * 0.82;
    let sh_mid = exp(-max(sd_round_box(vec2<f32>(px - 3.0 * s, py - 11.0 * s) - f_center, f_half, 6.0 * s), 0.0) / max(20.0 * s, 1.0)) * 0.58;
    let sh_wide = exp(-max(sd_round_box(vec2<f32>(px - 5.0 * s, py - 24.0 * s) - f_center, f_half, 10.0 * s), 0.0) / max(52.0 * s, 1.0)) * 0.40;
    col *= (1.0 - clamp(sh_contact + sh_mid + sh_wide, 0.0, 0.92));

    if (d_deck >= 1.0) {
        return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(SILVER_CAP)), 1.0);
    }

    // 3. Natural clear-anodized brushed silver-aluminum 19-inch 3U rack panel (<= 0.92 linear HDR)
    let fp_mask = 1.0 - smoothstep(-0.5, 0.5, d_deck);
    var pcol = shade_silver_aluminum(px, py, u_fp.fascia_rect, sil_tex, sil_grad);

    // Subtle dark satin edge bevels + machined top/bottom chamfer lips
    let top_d = py - ry;
    let bot_d = (ry + rh) - py;
    let edge_d = min(px - rx, (rx + rw) - px);
    pcol = mix(pcol, vec3<f32>(0.84, 0.85, 0.88), (1.0 - smoothstep(0.0, 1.8 * s, top_d)) * 0.42);
    pcol *= (1.0 - 0.34 * exp(-sq(bot_d / max(1.6 * s, 1.0))));
    pcol *= (1.0 - 0.24 * exp(-sq(edge_d / max(1.8 * s, 1.0))));

    // Authentic 19-inch rack ear seam grooves & bay dividers
    let is_ear = px < ear_l || px > ear_r;
    if (is_ear) {
        pcol *= 0.945;
    }
    for (var si = 0; si < 4; si = si + 1) {
        let sx = select(select(ear_l, ear_r, si == 1), select(left_seam, right_seam, si == 3), si >= 2);
        let in_y = (si < 2) || (py >= header_rule_y && py <= ry + rh - 6.0 * s);
        if (in_y && abs(px - sx) < 1.8 * s) {
            let g_m = exp(-sq((px - sx) / max(0.70 * s, 0.55)));
            let h_m = exp(-sq((px - (sx + 1.15 * s)) / max(0.55 * s, 0.45)));
            pcol *= (1.0 - 0.36 * g_m);
            pcol = min(pcol + vec3<f32>(0.08, 0.085, 0.095) * h_m, vec3<f32>(SILVER_CAP));
        }
    }
    // Crisp dark charcoal-ink header horizontal rule
    if (px >= ear_l + 6.0 * s && px <= ear_r - 6.0 * s && abs(py - header_rule_y) < 0.95) {
        let rm = 1.0 - smoothstep(0.0, 0.85, abs(py - header_rule_y));
        pcol = mix(pcol, srgb_to_panel_hdr(vec3<f32>(0.12, 0.13, 0.16)), rm * 0.72);
    }

    // 4 authentic punched oval 19-inch rack-mount bolt cutouts (2 left ear, 2 right ear)
    for (var ri = 0; ri < 4; ri = ri + 1) {
        let rs = u_fp.rack_slots[ri];
        let rp = vec2<f32>(px - rs.x, py - rs.y);
        let half_len = max(rs.z - rs.w, 1.0);
        let d_slot = sd_capsule_h(rp, half_len, rs.w);
        if (d_slot < 3.2 * s) {
            // Punched chamfer rim highlight on bottom inner lip, dark AO on top edge
            let rim_m = 1.0 - smoothstep(0.0, 1.5 * s, abs(d_slot - 0.8 * s));
            let rim_c = select(
                srgb_to_panel_hdr(vec3<f32>(0.36, 0.38, 0.42)),
                srgb_to_panel_hdr(vec3<f32>(0.82, 0.84, 0.87)),
                rp.y > 0.0,
            );
            pcol = mix(pcol, rim_c, rim_m * 0.68);
            if (d_slot < 0.7) {
                let sm = 1.0 - smoothstep(-0.5, 0.5, d_slot);
                // Show dark studio rack rail behind hole with subtle top-lip thickness shadow
                let thick = smoothstep(-rs.w, -rs.w + 2.4 * s, rp.y);
                let hole_c = mix(srgb_to_panel_hdr(vec3<f32>(0.025, 0.028, 0.036)), bg_col * 0.85, thick);
                pcol = mix(pcol, hole_c, sm);
            }
        }
    }
    pcol = min(pcol, vec3<f32>(SILVER_CAP));

    // 4. Both Nano-Banana Decals (exact native AR, 1.5 px downward AO contact shadows, <= 0.88 linear)
    pcol = blend_decal_sampled(pcol, px, py, srect_np, smp_np, smp_np_sh);
    pcol = blend_decal_sampled(pcol, px, py, srect_mp, smp_mp, smp_mp_sh);

    // 5. Left Bay: 2.5D Neutrik 3-pin female XLR socket + REF LEVEL collet knob
    pcol = shade_xlr_socket(pcol, px, py, u_fp.xlr_socket, s);
    pcol = shade_collet_knob(pcol, px, py, u_fp.knob_ref, s, hover_knob == 0);

    // 6. Central Smoked Burgundy LED Window + Live 4-Zone Cavity Radiosity
    let lc = vec2<f32>(led_rect.x + led_rect.z * 0.5, led_rect.y + led_rect.w * 0.5);
    let lh = vec2<f32>(led_rect.z * 0.5, led_rect.w * 0.5);
    let bev = 4.6 * s;
    let d_led = sd_round_box(vec2<f32>(px, py) - lc, lh, 1.8 * s);
    let u_disp = clamp((px - led_rect.x) / max(led_rect.z, 1.0), 0.0, 1.0);
    let cav_rad = sample_cavity_radiance(u_disp);

    if (d_led > 0.0 && d_led < 28.0 * s) {
        let aniso = 0.78 + 0.44 * sil_tex.a;
        let graze = exp(-d_led / max(10.5 * s, 1.0)) * smoothstep(28.0 * s, 0.0, d_led) * aniso;
        pcol = min(pcol + min(cav_rad * (0.030 * graze), vec3<f32>(0.032)), vec3<f32>(SILVER_CAP));
    }

    if (d_led < bev + 4.5 * s) {
        if (d_led > -0.6) {
            let in_bev = smoothstep(-0.5, 0.5, d_led) * (1.0 - smoothstep(-0.5, 0.5, d_led - bev));
            let rel = vec2<f32>(px - lc.x, py - lc.y);
            let is_top = (abs(rel.y) - lh.y) >= (abs(rel.x) - lh.x) && rel.y < 0.0;
            let is_bot = (abs(rel.y) - lh.y) >= (abs(rel.x) - lh.x) && rel.y > 0.0;
            let t_wall = 1.0 - clamp(d_led / max(bev, 1.0), 0.0, 1.0);
            var bc = srgb_to_panel_hdr(vec3<f32>(0.08, 0.075, 0.082));
            if (is_bot) {
                bc = srgb_to_panel_hdr(vec3<f32>(0.18, 0.14, 0.15))
                    + min(cav_rad * (0.16 * (0.45 + 0.55 * t_wall)), vec3<f32>(0.16));
            } else if (!is_top) {
                bc = srgb_to_panel_hdr(vec3<f32>(0.12, 0.10, 0.11))
                    + min(cav_rad * (0.11 * (0.40 + 0.60 * t_wall)), vec3<f32>(0.16));
            } else {
                bc += min(cav_rad * (0.065 * (0.35 + 0.65 * t_wall)), vec3<f32>(0.12));
            }
            let rim = 1.0 - smoothstep(0.0, 1.0, abs(d_led - 0.7));
            bc = mix(bc, srgb_to_panel_hdr(vec3<f32>(0.28, 0.12, 0.14)), rim * 0.55);
            bc = min(bc, vec3<f32>(SILVER_CAP));
            pcol = mix(pcol, bc, in_bev);
            let out_ao = smoothstep(bev, bev + 4.0 * s, d_led);
            pcol *= mix(0.80, 1.0, select(1.0, out_ao, d_led >= bev));
        }
        if (d_led < 0.7) {
            let v_mask = 1.0 - smoothstep(-0.5, 0.5, d_led);
            let led_c = sample_display_crisp(px, py, led_rect);
            pcol = mix(pcol, led_c, v_mask);
        }
    }

    // 7. Tactile Pro-Audio Push-Switches (0..=10) + Round 3mm T-1 Status LEDs + Heavy Mains Rocker (11)
    let deck_silk_cov = sample_deck_silk(px, py, deck);
    var btn_cap_mask = 0.0;
    let led_r = max(2.6 * s, 2.0);
    for (var bi = 0; bi < 11; bi = bi + 1) {
        let b = u_fp.buttons[bi];
        let b_cx = (b.x + b.z) * 0.5;
        let b_cy = (b.y + b.w) * 0.5;
        let b_hw = (b.z - b.x) * 0.5;
        let b_hh = (b.w - b.y) * 0.5;
        let led_st = u_fp.btn_states[bi];
        let is_lit = led_st.x > 0.5;
        let led_col = led_st.yzw;
        let is_hov = bi == hover_btn;

        if (px < b.x - 10.0 * s || px > b.z + 10.0 * s || py < b.y - 20.0 * s || py > b.w + 8.0 * s) {
            continue;
        }

        // Round 3mm T-1 LEDs above every switch (switch 3 RESP has a 3-LED triad: 1 FAST / 2 MED / 3 SLOW)
        let ly = b.y - 9.2 * s;
        if (bi == 3) {
            for (var ti = 0; ti < 3; ti = ti + 1) {
                let lx = b_cx + (f32(ti) - 1.0) * 12.0 * s;
                let t_on = ti == resp_mode;
                let tc = select(vec3<f32>(1.00, 0.65, 0.14), vec3<f32>(1.00, 0.18, 0.16), ti == 0);
                pcol = shade_t1_led(pcol, vec2<f32>(px - lx, py - ly), led_r * 0.90, t_on, tc);
            }
        } else if (bi != 6) {
            pcol = shade_t1_led(pcol, vec2<f32>(px - b_cx, py - ly), led_r, is_lit, led_col);
        }

        // Soft cast drop shadow from raised molded studio keycap onto silver panel
        let d_sh = sd_round_box(
            vec2<f32>(px - b_cx - 1.2 * s, py - b_cy - 2.6 * s),
            vec2<f32>(b_hw + 0.4 * s, b_hh + 0.4 * s),
            1.6 * s,
        );
        if (d_sh < 5.0 * s) {
            pcol *= (1.0 - exp(-max(d_sh, 0.0) / max(2.4 * s, 0.9)) * 0.48);
        }

        // Tactile dark-grey molded square/rectangular studio switch cap
        let d_btn = sd_round_box(vec2<f32>(px - b_cx, py - b_cy), vec2<f32>(b_hw, b_hh), 1.4 * s);
        if (d_btn < 1.2) {
            let bm = 1.0 - smoothstep(-0.5, 0.5, d_btn);
            let bv = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);
            let cap_idle = select(vec3<f32>(0.19, 0.20, 0.225), vec3<f32>(0.36, 0.12, 0.12), bi == 10 && is_lit);
            let cap_hov = vec3<f32>(0.27, 0.285, 0.32);
            let base_cap = srgb_to_panel_hdr(select(cap_idle, cap_hov, is_hov));
            let grain = 1.0 + (hash21(vec2<f32>(floor(px * 0.04), floor(py))) - 0.5) * 0.04;
            var bc = base_cap * mix(1.18, 0.78, bv) * grain;
            bc = min(bc + vec3<f32>(0.24, 0.25, 0.28) * exp(-sq((py - b.y) / max(0.85 * s, 0.7))) * 0.45, vec3<f32>(SILVER_CAP));
            bc *= (1.0 - 0.35 * smoothstep(b.w - 2.0 * s, b.w, py));
            if (is_hov) {
                bc = min(bc + vec3<f32>(0.18, 0.05, 0.05) * exp(-sq((d_btn + 0.6) / 0.8)), vec3<f32>(SILVER_CAP));
            }
            // Crisp off-white silkscreen legend printed directly onto dark switch cap
            let cap_ink = srgb_to_panel_hdr(vec3<f32>(0.88, 0.89, 0.91));
            bc = mix(bc, cap_ink, deck_silk_cov * 0.96);
            pcol = mix(pcol, min(bc, vec3<f32>(SILVER_CAP)), bm);
            btn_cap_mask = max(btn_cap_mask, bm);
        }
    }

    // 8. Recessed Brass Slotted Screwdriver `INTENSITY` Trim Pot
    pcol = shade_trim_pot(pcol, px, py, u_fp.trim_pot, s, hover_btn == 12);

    // 9. Right Bay: Illuminated Ruby Power Jewel LED + Heavy Mains Rocker Switch
    let pj = u_fp.power_jewel;
    pcol = shade_t1_led(pcol, vec2<f32>(px - pj.x, py - pj.y), pj.z, true, vec3<f32>(1.00, 0.14, 0.14));

    let pw = u_fp.buttons[11];
    let pw_cx = (pw.x + pw.z) * 0.5;
    let pw_cy = (pw.y + pw.w) * 0.5;
    let pw_hw = (pw.z - pw.x) * 0.5;
    let pw_hh = (pw.w - pw.y) * 0.5;
    let d_pw_well = sd_round_box(vec2<f32>(px - pw_cx, py - pw_cy), vec2<f32>(pw_hw + 2.5 * s, pw_hh + 2.5 * s), 2.4 * s);
    if (d_pw_well < 2.2 * s) {
        let rim = 1.0 - smoothstep(-0.5, 0.5, d_pw_well);
        pcol = mix(pcol, srgb_to_panel_hdr(vec3<f32>(0.08, 0.085, 0.10)), rim * 0.94);
        let d_pw = sd_round_box(vec2<f32>(px - pw_cx, py - pw_cy), vec2<f32>(pw_hw, pw_hh), 1.6 * s);
        if (d_pw < 0.7) {
            let pm = 1.0 - smoothstep(-0.5, 0.5, d_pw);
            let pv = clamp((py - pw.y) / max(pw.w - pw.y, 1.0), 0.0, 1.0);
            // Tilted ON rocker contour (top depressed slightly, bottom raised with specular ridge)
            let shade = mix(0.66, 1.24, pv) + 0.14 * exp(-sq((pv - 0.78) * 14.0));
            var rc = srgb_to_panel_hdr(select(vec3<f32>(0.16, 0.165, 0.18), vec3<f32>(0.24, 0.245, 0.27), hover_btn == 11)) * shade;
            // Subtle molded crimson "I" bar at top of ON mains rocker
            let d_ibar = sd_round_box(vec2<f32>(px - pw_cx, py - (pw.y + pw_hh * 0.44)), vec2<f32>(1.4 * s, 6.2 * s), 0.5 * s);
            if (d_ibar < 0.7) {
                rc = mix(rc, vec3<f32>(1.38, 0.18, 0.16), 1.0 - smoothstep(-0.4, 0.4, d_ibar));
            }
            // Molded "O" ring at bottom of rocker
            let d_oring = abs(length(vec2<f32>(px - pw_cx, py - (pw.w - pw_hh * 0.44))) - 4.4 * s) - 1.1 * s;
            if (d_oring < 0.7) {
                rc = mix(rc, srgb_to_panel_hdr(vec3<f32>(0.78, 0.80, 0.84)), 1.0 - smoothstep(-0.4, 0.4, d_oring));
            }
            pcol = mix(pcol, rc, pm);
        }
    }

    // 10. 1:1 Studio Silkscreen on Brushed Silver Aluminum — Matte Charcoal-Black Ink (#171A20)
    let panel_silk = deck_silk_cov * (1.0 - btn_cap_mask);
    let black_ink = srgb_to_panel_hdr(vec3<f32>(0.090, 0.102, 0.125));
    // Note: keep PUSH white/charcoal crisp directly on top of satin-nickel XLR latch tab
    pcol = mix(pcol, black_ink, panel_silk * 0.96);

    col = mix(col, pcol, fp_mask);
    // Keep silver frame non-blooming while letting GaAsP LED window + tiny jewel/T-1 LEDs emit HDR > 1.15
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
