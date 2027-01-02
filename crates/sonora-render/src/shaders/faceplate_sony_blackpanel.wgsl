// Bespoke Photorealistic 2.5D 1-DIN Shader: 2000 Sony Xplod CDX-M600 Active Black Panel
// Continuous flush mirror-obsidian piano-black smoked-glass front panel (#05070C..#0C1018),
// chamfered satin-titanium / dark-chrome motorized flip-down outer bezel with lower hinge seam,
// top-right crimson-red backlit physical OPEN release key (#FF2438), left-flank flush under-glass
// white optical cross-navigation cluster (MENU ring + arrows), OFF micro-key & smoked IR window.
// Strict cutout silence rule: inside abp_rect, glass sheen scales by avg_radiosity (0 in silence).

struct SonyBlackPanelUniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    bezel_rect: vec4<f32>,
    glass_rect: vec4<f32>,
    hinge_seam_rect: vec4<f32>,
    abp_rect: vec4<f32>,
    ir_window_rect: vec4<f32>,
    cross_center: vec4<f32>,
    sony_badge_rect: vec4<f32>,
    model_silk_rect: vec4<f32>,
    optics: vec4<f32>,   // [unit_s, fl_brightness, pwr_off_01, avg_radiosity]
    interact: vec4<f32>, // [hovered_btn, flap_open_pulse, dbass_level, dso_stage]
    buttons: array<vec4<f32>, 9>,
    btn_states: array<vec4<f32>, 9>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SonyBlackPanelUniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_sony: texture_2d<f32>;
@group(0) @binding(6) var t_decal_model: texture_2d<f32>;
@group(0) @binding(7) var s_mat: sampler;
@group(0) @binding(8) var t_mat_metal: texture_2d<f32>;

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

const METAL_CAP: f32 = 0.68;

fn sq(x: f32) -> f32 { return x * x; }

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32, cap: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.90);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    return clamp((-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / max(2.0 * a, 1.0e-5), 0.0, cap);
}

fn srgb_to_hdr_cap(c_srgb: vec3<f32>, cap: f32) -> vec3<f32> {
    let l = vec3<f32>(srgb_ch_to_lin(c_srgb.r), srgb_ch_to_lin(c_srgb.g), srgb_ch_to_lin(c_srgb.b));
    return min(vec3<f32>(aces_inv_ch(l.r, cap), aces_inv_ch(l.g, cap), aces_inv_ch(l.b, cap)), vec3<f32>(cap));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn read_display_crisp(px: f32, py: f32, rect: vec4<f32>) -> vec3<f32> {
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

fn read_deck_silk(px: f32, py: f32, deck: vec4<f32>) -> f32 {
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

fn blend_decal(base_col: vec3<f32>, px: f32, py: f32, srect: vec4<f32>, s_pm: vec4<f32>) -> vec3<f32> {
    let u = (px - srect.x) / max(srect.z, 1.0);
    let v = (py - srect.y) / max(srect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.96));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_rgb.r, 1.16), aces_inv_ch(lin_rgb.g, 1.16), aces_inv_ch(lin_rgb.b, 1.16));
        return base_col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return base_col;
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

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let px = in.uv.x * vp_w;
    let py = in.uv.y * vp_h;

    if (!is_fp) {
        return vec4<f32>(read_display_crisp(px, py, u_fp.abp_rect), 1.0);
    }

    let dk = u_fp.deck_rect;
    let bz = u_fp.bezel_rect;
    let gl = u_fp.glass_rect;
    let vr = u_fp.abp_rect;
    let s = max(u_fp.optics.x, 0.25);
    let dimmer = clamp(u_fp.optics.y, 0.55, 1.35) * select(1.0, 0.14, u_fp.optics.z > 0.5);
    let avg_rad = clamp(u_fp.optics.w, 0.0, 1.0);
    let hov_b = i32(round(u_fp.interact.x));
    let flap_p = clamp(u_fp.interact.y, 0.0, 1.0);
    let silk_a = read_deck_silk(px, py, dk);

    // Uniform control-flow texture reads.
    let m_uv = vec2<f32>((px - bz.x) / max(260.0 * s, 110.0), (py - bz.y) / max(260.0 * s, 110.0));
    let m_tex = textureSampleLevel(t_mat_metal, s_mat, m_uv, 0.0);
    let m_dx = textureSampleLevel(t_mat_metal, s_mat, m_uv + vec2<f32>(0.004, 0.0), 0.0).a - m_tex.a;
    let m_dy = textureSampleLevel(t_mat_metal, s_mat, m_uv + vec2<f32>(0.0, 0.004), 0.0).a - m_tex.a;
    let s_sony_r = snap_decal_rect(u_fp.sony_badge_rect, t_decal_sony);
    let s_mod_r = snap_decal_rect(u_fp.model_silk_rect, t_decal_model);
    let uv_sony = clamp(vec2<f32>((px - s_sony_r.x) / max(s_sony_r.z, 1.0), (py - s_sony_r.y) / max(s_sony_r.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
    let uv_mod = clamp(vec2<f32>((px - s_mod_r.x) / max(s_mod_r.z, 1.0), (py - s_mod_r.y) / max(s_mod_r.w, 1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
    let t_sony = textureSampleLevel(t_decal_sony, s_decal, uv_sony, 0.0);
    let t_mod = textureSampleLevel(t_decal_model, s_decal, uv_mod, 0.0);

    let crimson_hdr = srgb_to_hdr_cap(vec3<f32>(1.000, 0.141, 0.220), 1.65); // #FF2438
    let white_ice_hdr = srgb_to_hdr_cap(vec3<f32>(0.941, 0.969, 1.000), 1.48);
    let deck_c = dk.xy + dk.zw * 0.5;
    let d_deck = sd_round_box(vec2<f32>(px, py) - deck_c, dk.zw * 0.5, 8.0 * s);

    // Studio obsidian backdrop + grounded 1-DIN drop shadow.
    var bg = mix(srgb_to_hdr_cap(vec3<f32>(0.020, 0.024, 0.032), 0.11), srgb_to_hdr_cap(vec3<f32>(0.006, 0.008, 0.012), 0.06), in.uv.y);
    let sh_d = sd_round_box(vec2<f32>(px, py) - (deck_c + vec2<f32>(0.0, 16.0 * s)), dk.zw * 0.5, 14.0 * s);
    bg *= (1.0 - 0.78 * (1.0 - smoothstep(-2.0 * s, 28.0 * s, sh_d)));
    if (d_deck > 1.0) { return vec4<f32>(bg, 1.0); }

    // 1. Dark gunmetal 1-DIN mounting collar.
    var col = srgb_to_hdr_cap(vec3<f32>(0.062, 0.072, 0.090), 0.18) * (0.85 + 0.22 * (1.0 - clamp((py - dk.y) / max(dk.w, 1.0), 0.0, 1.0)));

    // 2. Chamfered satin-titanium / dark-chrome motorized flip-down outer frame.
    let d_bz = sd_round_box(vec2<f32>(px, py) - (bz.xy + bz.zw * 0.5), bz.zw * 0.5, 6.5 * s);
    if (d_bz < 0.8) {
        let u_b = clamp((px - bz.x) / max(bz.z, 1.0), 0.0, 1.0);
        let v_b = clamp((py - bz.y) / max(bz.w, 1.0), 0.0, 1.0);
        let lum = dot(m_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
        let grain = (clamp(lum / 0.016, 0.65, 1.35) - 1.0) * 0.22 + (m_tex.a - 0.5) * 0.12;
        let tit_hi = srgb_to_hdr_cap(vec3<f32>(0.34, 0.37, 0.42), METAL_CAP);
        let tit_mid = srgb_to_hdr_cap(vec3<f32>(0.21, 0.23, 0.27), METAL_CAP);
        let tit_lo = srgb_to_hdr_cap(vec3<f32>(0.13, 0.15, 0.18), METAL_CAP);
        var frame = mix(mix(tit_hi, tit_mid, smoothstep(0.0, 0.52, v_b)), tit_lo, smoothstep(0.75, 1.0, v_b));
        frame *= (0.90 + 0.20 * exp(-sq((u_b * 0.42 + v_b * 0.58 - 0.25) * 2.2))) * (1.0 + grain);
        let n_m = normalize(vec3<f32>(-m_dx * 0.24, -m_dy * 1.4, 1.0));
        frame += vec3<f32>(0.06, 0.07, 0.085) * clamp(pow(max(dot(n_m, normalize(vec3<f32>(-0.2, -0.6, 1.6))), 0.0), 16.0), 0.0, 0.45);
        let top_lip = exp(-sq((py - bz.y - 1.1) / max(0.95 * s, 0.65)));
        frame += vec3<f32>(0.26, 0.29, 0.34) * top_lip * 0.52 + crimson_hdr * flap_p * top_lip * 0.55;
        col = mix(col, clamp(frame, vec3<f32>(0.0), vec3<f32>(METAL_CAP)), 1.0 - smoothstep(-0.6, 0.6, d_bz));
    }

    // Lower motorized flip-down hinge seam & machined twin pivot detents.
    let hs = u_fp.hinge_seam_rect;
    let d_hs = sd_round_box(vec2<f32>(px, py) - (hs.xy + hs.zw * 0.5), hs.zw * 0.5, 1.8 * s);
    if (d_hs < 1.2 * s) {
        col = mix(col, vec3<f32>(0.008, 0.010, 0.014), (1.0 - smoothstep(-0.5, 0.6, d_hs)) * 0.92);
        let det = abs(px - (hs.x + hs.z * 0.14)) < 18.0 * s || abs(px - (hs.x + hs.z * 0.86)) < 18.0 * s;
        if (det && d_hs < 0.0) {
            col += vec3<f32>(0.10, 0.12, 0.15) * 0.65;
        }
    }

    // 3. Continuous flush mirror-obsidian piano-black smoked-glass front panel (#05070C..#0C1018).
    let d_gl = sd_round_box(vec2<f32>(px, py) - (gl.xy + gl.zw * 0.5), gl.zw * 0.5, 5.2 * s);
    if (d_gl < 2.2 * s) {
        // Machined dark-chrome chamfer gasket separating titanium frame from mirror glass.
        let gasket = exp(-sq(d_gl / max(1.0 * s, 0.65)));
        col = mix(col, srgb_to_hdr_cap(vec3<f32>(0.48, 0.52, 0.60), 0.44), gasket * 0.50);
    }
    if (d_gl < 0.8) {
        let uv_g = (vec2<f32>(px, py) - gl.xy) / max(gl.zw, vec2<f32>(1.0));
        let obs_hi = srgb_to_hdr_cap(vec3<f32>(0.036, 0.045, 0.066), 0.042); // #090B11
        let obs_lo = srgb_to_hdr_cap(vec3<f32>(0.012, 0.016, 0.026), 0.018); // #030407
        // Tight diagonal stealth automotive mirror-glass specular ribbons.
        let sweep = exp(-sq((uv_g.x * 0.42 + uv_g.y * 0.88 - 0.23) * 5.2));
        let sweep2 = exp(-sq((uv_g.x * 0.28 + uv_g.y * 0.96 - 0.11) * 14.5));
        let glass_refl = vec3<f32>(0.0055, 0.0075, 0.0120) * sweep + vec3<f32>(0.010, 0.013, 0.020) * sweep2;
        let u_rad = clamp((px - vr.x) / max(vr.z, 1.0), 0.0, 1.0);
        let d_vr_glow = sd_round_box(vec2<f32>(px, py) - (vr.xy + vr.zw * 0.5), vr.zw * 0.5, 2.5 * s);
        let spill = read_cavity_radiance(u_rad) * exp(-max(d_vr_glow, 0.0) / max(22.0 * s, 6.0)) * 0.12;
        let inner_rim = exp(-sq(d_gl / max(1.1 * s, 0.7))) * 0.055;
        let gc = mix(obs_hi, obs_lo, uv_g.y) + glass_refl + spill + vec3<f32>(0.18, 0.24, 0.34) * inner_rim;
        col = mix(col, gc, 1.0 - smoothstep(-0.6, 0.6, d_gl));
    }

    // Subtle smoked deep-ruby IR remote sensor window (upper left beside OFF key).
    let ir = u_fp.ir_window_rect;
    let d_ir = sd_round_box(vec2<f32>(px, py) - (ir.xy + ir.zw * 0.5), ir.zw * 0.5, 2.5 * s);
    if (d_ir < 0.8) {
        let ir_c = srgb_to_hdr_cap(vec3<f32>(0.095, 0.018, 0.028), 0.12);
        let ir_rim = exp(-sq(d_ir / max(0.85 * s, 0.55))) * 0.18;
        col = mix(col, ir_c + vec3<f32>(0.24, 0.06, 0.08) * ir_rim, 1.0 - smoothstep(-0.5, 0.5, d_ir));
    }

    // 4. Left-flank flush under-glass white optical cross-navigation cluster backdrop ring.
    let cc = u_fp.cross_center;
    let d_cc = length(vec2<f32>(px, py) - cc.xy);
    if (d_cc < cc.z + 6.0 * s) {
        let outer_ring = exp(-sq((d_cc - cc.z * 0.88) / max(1.25 * s, 0.75)));
        let inner_ring = exp(-sq((d_cc - cc.w) / max(1.15 * s, 0.7)));
        let halo_r = exp(-sq((d_cc - cc.w) / max(6.5 * s, 2.0))) * 0.10;
        col += white_ice_hdr * (outer_ring * 0.24 + inner_ring * 0.48 + halo_r) * dimmer;
        // Subtle 4-way optical glass hairline dividers strictly inside outer ring.
        let rel = abs(vec2<f32>(px, py) - cc.xy);
        let diag = abs(rel.x - rel.y) * 0.7071;
        if (d_cc > cc.w * 1.12 && d_cc < cc.z * 0.88 && diag < max(0.95 * s, 0.6)) {
            let diag_aa = 1.0 - smoothstep(max(0.55 * s, 0.35), max(0.95 * s, 0.6), diag);
            let ring_fade = smoothstep(cc.w * 1.12, cc.w * 1.22, d_cc) * smoothstep(cc.z * 0.885, cc.z * 0.855, d_cc);
            col += white_ice_hdr * 0.11 * diag_aa * ring_fade * dimmer;
        }
    }

    // 5. Recessed buttons: OPEN (0) is signature physical crimson-red key; others flush under-glass.
    var in_open_btn = false;
    var in_nav_btn = false;
    var btn_tint = white_ice_hdr;
    var btn_lit = 0.0;
    for (var i = 0; i < 9; i = i + 1) {
        let b = u_fp.buttons[i];
        let bc = (b.xy + b.zw) * 0.5;
        let bh = (b.zw - b.xy) * 0.5;
        let is_hov = hov_b == i;
        let st = u_fp.btn_states[i];
        let is_open = i == 0;
        let is_menu = i == 6;
        let d_b = select(sd_round_box(vec2<f32>(px, py) - bc, bh, 3.2 * s), length(vec2<f32>(px, py) - bc) - min(bh.x, bh.y), is_menu);
        if (d_b < 2.2 * s) {
            let tint = srgb_to_hdr_cap(st.yzw, 1.65);
            if (is_open) {
                // Physical recessed bevel gap + glowing Sony crimson-red OPEN release key.
                let gap_m = smoothstep(2.0 * s, -0.3 * s, d_b);
                col = mix(col, vec3<f32>(0.008, 0.004, 0.006), gap_m * 0.88);
                let slit = exp(-sq(d_b / max(1.3 * s, 0.8)));
                col += crimson_hdr * slit * select(0.58, 0.96, is_hov) * (0.85 + 0.55 * flap_p);
                if (d_b < 0.8) {
                    in_open_btn = true;
                    btn_tint = tint;
                    btn_lit = st.x;
                    let y_n = clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);
                    var kc = srgb_to_hdr_cap(select(vec3<f32>(0.11, 0.025, 0.036), vec3<f32>(0.20, 0.04, 0.058), is_hov), 0.32);
                    kc *= (1.18 - 0.30 * y_n);
                    kc += crimson_hdr * exp(-sq((py - (b.y + 4.0 * s)) / max(1.5 * s, 0.8))) * 0.42;
                    col = mix(col, kc, 1.0 - smoothstep(-0.6, 0.6, d_b));
                }
            } else if (d_b < 0.8) {
                in_nav_btn = true;
                btn_tint = tint;
                btn_lit = st.x;
                let rim = exp(-sq(d_b / max(0.95 * s, 0.60)));
                let hov_fill = select(0.0, 0.14, is_hov);
                let pad_c = mix(vec3<f32>(0.006, 0.008, 0.013), tint * 0.22, hov_fill);
                col = mix(col, pad_c + tint * rim * select(0.20, 0.64, is_hov) * dimmer, 0.52 * (1.0 - smoothstep(-0.6, 0.6, d_b)));
                if (i == 7 || i == 8) {
                    // Subtle flush under-glass D-BASS / DSO status pip along top edge of pad.
                    let pip_d = length(vec2<f32>(px - (b.z - 6.5 * s), py - (b.y + 4.8 * s)));
                    col += tint * exp(-sq(pip_d / max(1.55 * s, 0.85))) * st.x * 0.95 * dimmer;
                }
            }
        }
    }

    // 6. Active Black Panel display cutout (zero sheen when avg_rad == 0.0 -> silent_hdr == 0.0!).
    let d_vr = sd_round_box(vec2<f32>(px, py) - (vr.xy + vr.zw * 0.5), vr.zw * 0.5, 2.5 * s);
    if (d_vr < 1.6 * s && d_vr >= 0.0) {
        col += vec3<f32>(0.10, 0.14, 0.20) * exp(-sq(d_vr / max(0.8 * s, 0.5))) * 0.22;
    }
    if (d_vr < 0.5) {
        let fl_col = read_display_crisp(px, py, vr);
        let uv_v = (vec2<f32>(px, py) - vr.xy) / max(vr.zw, vec2<f32>(1.0));
        let sheen_gate = clamp(avg_rad * 2.5, 0.0, 1.0);
        let sheen = exp(-sq((uv_v.x * 0.42 + uv_v.y * 0.88 - 0.18) * 4.8)) * 0.018 * sheen_gate;
        col = fl_col + vec3<f32>(0.72, 0.88, 1.00) * sheen;
    }

    // 7. Chrome SONY wordmark on upper glass brow & ACTIVE BLACK PANEL CDX-M600 on lower glass skirt.
    col = blend_decal(col, px, py, s_sony_r, t_sony);
    col = blend_decal(col, px, py, s_mod_r, t_mod);

    // 8. Crisp R8Unorm legends (crimson OPEN, pure-white under-glass cross nav, etched silver glass).
    if (silk_a > 0.01) {
        let etched_glass = srgb_to_hdr_cap(vec3<f32>(0.82, 0.88, 0.96), 0.94);
        let nav_ink = mix(white_ice_hdr * 0.72, btn_tint * 1.18, clamp(btn_lit * 0.78 * dimmer, 0.0, 1.0));
        let open_ink = crimson_hdr * (1.28 + 0.35 * flap_p);
        let ink_col = select(select(etched_glass, nav_ink, in_nav_btn), open_ink, in_open_btn);
        col = mix(col, ink_col, silk_a * 0.96);
    }

    col = mix(bg, col, 1.0 - smoothstep(-0.6, 0.8, d_deck));
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(6.0)), 1.0);
}
