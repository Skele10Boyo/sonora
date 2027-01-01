// Bespoke Photorealistic 2.5D Hardware Fascia: DuPont Kapton-HN Flex & Open-Cavity Ceramic ASIC Rig
// Satin gunmetal-titanium microelectronics probe carrier (#2C313A), 4 stainless alignment dowels,
// pcb_kapton_asic_silk.png obsidian clamp header, ZIF cam-lock ribbon connector, polyimide stiffener tabs,
// open-cavity Kyocera purple-alumina (Al2O3) PGA-84 package with exposed SL-KAP24X iridescent die & 36 gold wire-bonds.

struct PcbKaptonUniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    header_rect: vec4<f32>,
    asic_silk_rect: vec4<f32>,
    zif_bay_rect: vec4<f32>,
    zif_cam_rect: vec4<f32>,
    zif_socket_rect: vec4<f32>,
    cof_led: vec4<f32>,
    sub_led: vec4<f32>,
    stiffener_top_rect: vec4<f32>,
    stiffener_bot_rect: vec4<f32>,
    disp_bezel_rect: vec4<f32>,
    disp_rect: vec4<f32>,
    asic_bay_rect: vec4<f32>,
    asic_pkg_rect: vec4<f32>,
    asic_plaque_rect: vec4<f32>,
    control_bay_rect: vec4<f32>,
    scale_and_hover: vec4<f32>, // [unit_s, hovered_btn, hovered_knob, zif_bias_on]
    tact_states: vec4<f32>,     // [sss_on, peak_hold_on, ghost_ref_on, bypass_on]
    params_a: vec4<f32>,        // [kapton_scatter, copper_contrast, ice_gold_split, 0.0]
    dowels: array<vec4<f32>, 4>,
    tact_rects: array<vec4<f32>, 5>,
    knobs: array<vec4<f32>, 4>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: PcbKaptonUniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_asic: texture_2d<f32>;
@group(0) @binding(6) var s_mat: sampler;
@group(0) @binding(7) var t_mat_black: texture_2d<f32>;
@group(0) @binding(8) var t_mat_champ: texture_2d<f32>;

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

const PI: f32 = 3.14159265;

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

fn srgb_to_hdr(cs: vec3<f32>, cap: f32) -> vec3<f32> {
    let lin = vec3<f32>(srgb_ch_to_lin(cs.r), srgb_ch_to_lin(cs.g), srgb_ch_to_lin(cs.b));
    return min(vec3<f32>(aces_inv_ch(lin.r, cap), aces_inv_ch(lin.g, cap), aces_inv_ch(lin.b, cap)), vec3<f32>(cap));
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
    let uv_d = vec2<f32>(clamp(lx / rw, 0.0, 1.0), clamp(ly / rh, 0.0, 1.0));
    return max(textureSampleLevel(t_disp, s_lin, uv_d, 0.0).rgb, vec3<f32>(0.0));
}

fn sample_deck_silk(px: f32, py: f32, deck: vec4<f32>) -> f32 {
    let dims = textureDimensions(t_silk);
    let ix = i32(floor(px - deck.x));
    let iy = i32(floor(py - deck.y));
    if (ix < 0 || ix >= i32(dims.x) || iy < 0 || iy >= i32(dims.y)) { return 0.0; }
    return clamp(textureLoad(t_silk, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn blend_decal(base_col: vec3<f32>, px: f32, py: f32, rect: vec4<f32>, s_pm: vec4<f32>, boost: f32) -> vec3<f32> {
    let u = (px - rect.x) / max(rect.z, 1.0);
    let v = (py - rect.y) / max(rect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4) * boost, vec3<f32>(0.0), vec3<f32>(0.96));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_rgb.r, 1.45), aces_inv_ch(lin_rgb.g, 1.45), aces_inv_ch(lin_rgb.b, 1.45));
        return base_col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return base_col;
}

fn sample_cavity_radiance(u_norm: f32) -> vec3<f32> {
    let z = clamp(u_norm, 0.0, 1.0) * 3.0;
    let i0 = u32(floor(z));
    let i1 = min(i0 + 1u, 3u);
    let c0 = u_fp.cavity_radiance[i0];
    let c1 = u_fp.cavity_radiance[i1];
    return mix(c0.rgb * c0.w, c1.rgb * c1.w, fract(z));
}

fn in_rect(px: f32, py: f32, r: vec4<f32>) -> bool {
    return px >= r.x && px <= r.x + r.z && py >= r.y && py <= r.y + r.w;
}

fn in_box(px: f32, py: f32, b: vec4<f32>) -> bool {
    return px >= b.x && px <= b.z && py >= b.y && py <= b.w;
}

fn shade_stainless_dowel(base_col: vec3<f32>, px: f32, py: f32, dw: vec4<f32>, s: f32) -> vec3<f32> {
    let p = vec2<f32>(px - dw.x, py - dw.y);
    let r = dw.z;
    let d = length(p);
    if (d > r + 4.0 * s) { return base_col; }
    var col = base_col;
    if (d <= r * 1.18) {
        col = srgb_to_hdr(vec3<f32>(0.08, 0.09, 0.11), 0.22);
    }
    if (d <= r) {
        let ang = atan2(p.y, p.x);
        let spin = 0.62 + 0.38 * cos(ang * 2.0 + 0.7);
        let bevel = smoothstep(r * 0.70, r * 0.98, d);
        let steel = mix(vec3<f32>(0.44, 0.48, 0.54), vec3<f32>(0.88, 0.91, 0.95), spin * (1.0 - 0.32 * bevel));
        col = srgb_to_hdr(steel, 1.10);
        if (d < r * 0.34) {
            col = srgb_to_hdr(vec3<f32>(0.10, 0.12, 0.15), 0.22);
        } else if (d < r * 0.44) {
            col = srgb_to_hdr(vec3<f32>(0.32, 0.36, 0.42), 0.60);
        }
    }
    return col;
}

fn shade_kyocera_open_cavity_asic(base_col: vec3<f32>, px: f32, py: f32, ar: vec4<f32>, s: f32, zif_on: bool) -> vec3<f32> {
    let lead_pad = 8.0 * s;
    if (px < ar.x - lead_pad || px > ar.x + ar.z + lead_pad || py < ar.y - lead_pad || py > ar.y + ar.w + lead_pad) {
        return base_col;
    }
    let acx = ar.x + ar.z * 0.5;
    let acy = ar.y + ar.w * 0.5;
    let half_w = ar.z * 0.5;
    let lp = vec2<f32>(px - acx, py - acy);
    let q = lp / max(half_w, 1.0); // normalized [-1..1] inside package square
    let aq = max(abs(q.x), abs(q.y));
    var col = base_col;

    // Gold PGA-84 outer edge castellations / brazed interconnect fingers.
    if (aq > 0.96 && aq <= 1.08) {
        let on_x = abs(q.x) <= 0.88;
        let on_y = abs(q.y) <= 0.88;
        let f_pos = select(q.x, q.y, abs(q.x) > abs(q.y));
        let pitch_f = abs(fract((f_pos + 1.0) * 5.0) - 0.5);
        if ((on_x || on_y) && pitch_f < 0.24) {
            col = srgb_to_hdr(vec3<f32>(0.88, 0.70, 0.28), 1.05);
        }
    }

    let sd_pkg = sd_round_box(lp, ar.zw * 0.5, 4.0 * s);
    if (sd_pkg > 0.0) { return col; }

    // Sintered Kyocera purple-alumina (Al2O3) ceramic carrier body.
    let cer_grain = 0.92 + 0.08 * sin(px * 0.75 / s) * cos(py * 0.75 / s);
    let cer_sh = 0.88 + 0.14 * (-q.y * 0.5 - q.x * 0.35);
    col = srgb_to_hdr(clamp(vec3<f32>(0.21, 0.135, 0.255) * cer_grain * cer_sh, vec3<f32>(0.0), vec3<f32>(0.65)), 0.58);
    if (sd_pkg > -3.0 * s) {
        col = srgb_to_hdr(vec3<f32>(0.30, 0.20, 0.36), 0.65);
    }

    // Perimeter PGA brazed gold pin-grid dots & Pin-1 chamfer triangle.
    if (aq > 0.80 && aq < 0.94) {
        let px_g = (fract((q.x + 1.0) * 5.0) - 0.5);
        let py_g = (fract((q.y + 1.0) * 5.0) - 0.5);
        if (length(vec2<f32>(px_g, py_g)) < 0.22) {
            col = srgb_to_hdr(vec3<f32>(0.90, 0.73, 0.31), 1.08);
        }
    }
    if (q.x < -0.78 && q.y < -0.78 && (q.x + q.y) < -1.70) {
        col = srgb_to_hdr(vec3<f32>(0.98, 0.86, 0.44), 1.15);
    }

    // 24k gold-plated brazed Kovar cavity seal ring (aq in 0.68..0.80).
    let sd_ring = sd_round_box(lp, ar.zw * 0.40, 3.0 * s);
    let sd_cav = sd_round_box(lp, ar.zw * 0.34, 2.2 * s);
    if (sd_ring <= 0.0 && sd_cav > 0.0) {
        let sheen = 0.62 + 0.38 * sin((q.x * 1.6 + q.y * 2.1) * PI * 0.5);
        col = srgb_to_hdr(mix(vec3<f32>(0.68, 0.51, 0.19), vec3<f32>(0.99, 0.88, 0.48), sheen), 1.24);
    }

    // Open-cavity recessed purple-alumina wire-bond shelf & silicon die bay.
    if (sd_cav <= 0.0) {
        let cav_ao = smoothstep(0.0, 6.0 * s, -sd_cav);
        col = srgb_to_hdr(vec3<f32>(0.105, 0.068, 0.135) * (0.68 + 0.32 * cav_ao), 0.34);

        // 36 radial 24k gold ceramic bond fingers (9 per side along shelf aq 0.49..0.67).
        let die_half_n = 0.36;
        let finger_in = 0.47;
        let finger_out = 0.66;
        let die_pad_n = 0.33;
        var bond_best = 1.0e5;
        var bond_t = 0.0;
        var bond_shadow = 1.0e5;

        for (var side: i32 = 0; side < 4; side = side + 1) {
            for (var bi: i32 = 0; bi < 9; bi = bi + 1) {
                let u_idx = (f32(bi) - 4.0) / 4.0;
                let a_pos = u_idx * 0.265;
                let b_pos = u_idx * 0.395;
                var p0 = vec2<f32>(0.0);
                var p1 = vec2<f32>(0.0);
                var pf_end = vec2<f32>(0.0);
                if (side == 0) { // top
                    p0 = vec2<f32>(a_pos, -die_pad_n); p1 = vec2<f32>(b_pos, -finger_in); pf_end = vec2<f32>(b_pos, -finger_out);
                } else if (side == 1) { // bottom
                    p0 = vec2<f32>(a_pos, die_pad_n); p1 = vec2<f32>(b_pos, finger_in); pf_end = vec2<f32>(b_pos, finger_out);
                } else if (side == 2) { // left
                    p0 = vec2<f32>(-die_pad_n, a_pos); p1 = vec2<f32>(-finger_in, b_pos); pf_end = vec2<f32>(-finger_out, b_pos);
                } else { // right
                    p0 = vec2<f32>(die_pad_n, a_pos); p1 = vec2<f32>(finger_in, b_pos); pf_end = vec2<f32>(finger_out, b_pos);
                }
                // Ceramic bond finger pad along shelf.
                let d_fin = sd_segment(q, p1, pf_end);
                if (d_fin < 0.022) {
                    col = srgb_to_hdr(vec3<f32>(0.90, 0.72, 0.29), 1.12);
                }
                // Parabolic gold ultrasonic wire loop with subtle apex sheen & drop shadow.
                let mid_p = mix(p0, p1, 0.5) + normalize(p1 - p0) * 0.008;
                let dw0 = sd_segment(q, p0, mid_p);
                let dw1 = sd_segment(q, mid_p, p1);
                let dw = min(dw0, dw1);
                if (dw < bond_best) {
                    bond_best = dw;
                    let prj = clamp(dot(q - p0, p1 - p0) / max(dot(p1 - p0, p1 - p0), 1.0e-5), 0.0, 1.0);
                    bond_t = prj;
                }
                let ds = min(sd_segment(q, p0 + vec2<f32>(0.014, 0.020), p1 + vec2<f32>(0.014, 0.020)), 1.0);
                bond_shadow = min(bond_shadow, ds);
                // Die-edge gold ball bond pad.
                if (length(q - p0) < 0.020) {
                    col = srgb_to_hdr(vec3<f32>(0.98, 0.85, 0.42), 1.24);
                }
            }
        }

        // Recessed gold eutectic die-attach well + exposed SL-KAP24X iridescent silicon die.
        let sd_well = sd_round_box(lp, ar.zw * 0.20, 1.5 * s);
        if (sd_well <= 0.0) {
            col = srgb_to_hdr(vec3<f32>(0.76, 0.58, 0.22), 0.92);
        }
        let sd_die = sd_round_box(lp, ar.zw * (die_half_n * 0.5), 1.0 * s);
        if (sd_die <= 0.0) {
            let du = (q.x + die_half_n) / (2.0 * die_half_n);
            let dv = (q.y + die_half_n) / (2.0 * die_half_n);
            // 4x4 sub-micron SRAM/MAC macro blocks with thin-film lithographic iridescence.
            let cell_x = floor(du * 4.0);
            let cell_y = floor(dv * 4.0);
            let fx = fract(du * 4.0);
            let fy = fract(dv * 4.0);
            let in_alley = fx < 0.09 || fx > 0.91 || fy < 0.09 || fy > 0.91;
            let phase = (cell_x * 1.15 + cell_y * 1.85 + du * 2.2 - dv * 1.7);
            let irid = 0.5 + 0.5 * vec3<f32>(sin(phase), sin(phase + 2.094), sin(phase + 4.188));
            let base_si = vec3<f32>(0.09, 0.12, 0.16);
            let sheen_k = select(0.18, 0.34, zif_on);
            var die_srgb = mix(base_si, irid * 0.62, sheen_k);
            if (in_alley) { die_srgb = vec3<f32>(0.22, 0.26, 0.30); }
            // Fine litho routing grating inside each MAC/SRAM block.
            let grating = 0.90 + 0.10 * sin((du * 72.0 + dv * 36.0) * PI);
            col = srgb_to_hdr(clamp(die_srgb * grating, vec3<f32>(0.0), vec3<f32>(0.85)), 0.85);
            // Perimeter gold bond pad dots.
            let edge_p = abs(q.x) > die_pad_n - 0.032 || abs(q.y) > die_pad_n - 0.032;
            if (edge_p && (fract((q.x + 1.0) * 14.0) < 0.26 || fract((q.y + 1.0) * 14.0) < 0.26)) {
                col = srgb_to_hdr(vec3<f32>(0.90, 0.72, 0.28), 1.08);
            }
        }

        // Composite 36 radial 24k gold wire-bond loops & subtle cast shadows over die/shelf.
        if (bond_shadow < 0.024 && sd_die > 0.0) {
            col *= 1.0 - 0.42 * (1.0 - smoothstep(0.008, 0.024, bond_shadow));
        }
        let wire_r = max(0.0095, 0.85 / max(half_w, 1.0));
        if (bond_best < wire_r * 1.65) {
            let apex = sin(bond_t * PI);
            let wire_rgb = mix(vec3<f32>(0.74, 0.56, 0.20), vec3<f32>(1.00, 0.93, 0.62), 0.32 + 0.68 * apex);
            let wire_m = 1.0 - smoothstep(wire_r * 0.45, wire_r * 1.55, bond_best);
            col = mix(col, srgb_to_hdr(wire_rgb, 1.38), wire_m);
        }
    }
    return col;
}

fn shade_vernier_drum_dial(base_col: vec3<f32>, px: f32, py: f32, knob: vec4<f32>, s: f32, is_gain: bool, is_hov: bool) -> vec3<f32> {
    let p = vec2<f32>(px - knob.x, py - knob.y);
    let r = knob.z;
    let d = length(p);
    if (d > r + 7.0 * s) { return base_col; }
    var col = base_col;
    let sh_d = length(vec2<f32>(p.x - 1.4 * s, p.y - 3.0 * s));
    col *= 1.0 - 0.46 * (1.0 - smoothstep(r * 0.80, r + 6.5 * s, sh_d));
    if (d <= r + 2.4 * s && d > r) {
        // Warm rolled-copper micrometer collar ring.
        col = srgb_to_hdr(vec3<f32>(0.72, 0.41, 0.16), 0.95);
    }
    if (d <= r) {
        let ang = atan2(p.y, p.x);
        let knurl = 0.5 + 0.5 * cos(ang * select(36.0, 48.0, is_gain));
        let rim = smoothstep(r * 0.72, r * 0.96, d);
        let grad = 0.68 + 0.32 * (-(p.y / r) * 0.62 - (p.x / r) * 0.30);
        let hov_add = select(0.0, 0.06, is_hov);
        let base_m = select(vec3<f32>(0.24, 0.27, 0.32), vec3<f32>(0.34, 0.26, 0.20), is_gain);
        let cap = mix(base_m * 0.72, base_m * 1.48 + vec3<f32>(0.18, 0.19, 0.22), grad) * (1.0 - rim * 0.30 * (1.0 - knurl)) + hov_add;
        col = srgb_to_hdr(clamp(cap, vec3<f32>(0.0), vec3<f32>(0.96)), 1.08);
        // Inner copper vernier cap ring.
        if (abs(d - r * 0.58) < max(1.1 * s, 0.6)) {
            col = srgb_to_hdr(vec3<f32>(0.84, 0.50, 0.20), 1.05);
        }
        // Rotating vernier index slot aligned to knob.w.
        let p_ang = -2.35 + knob.w * 4.70;
        let dir = vec2<f32>(cos(p_ang), sin(p_ang));
        let proj = dot(p, dir);
        let perp = abs(p.x * (-dir.y) + p.y * dir.x);
        if (proj > r * 0.18 && proj < r * 0.88 && perp < max(1.6 * s, 0.85)) {
            col = srgb_to_hdr(vec3<f32>(1.00, 0.78, 0.36), 1.25);
        }
    }
    return col;
}

@fragment
fn fs_main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let px = pos.x;
    let py = pos.y;
    if (u_fp.canvas_and_mode.w < 0.5) {
        return vec4<f32>(sample_display_crisp(px, py, u_fp.disp_rect), 1.0);
    }

    let deck = u_fp.deck_rect;
    let s = max(u_fp.scale_and_hover.x, 0.22);
    let hover_b = i32(round(u_fp.scale_and_hover.y));
    let hover_k = i32(round(u_fp.scale_and_hover.z));
    let zif_on = u_fp.scale_and_hover.w > 0.5;

    // Uniform-control-flow texture fetches for strict WGSL derivative compliance.
    let s_uv = vec2<f32>((px - u_fp.asic_silk_rect.x) / max(u_fp.asic_silk_rect.z, 1.0), (py - u_fp.asic_silk_rect.y) / max(u_fp.asic_silk_rect.w, 1.0));
    let a_pm = textureSample(t_decal_asic, s_decal, clamp(s_uv, vec2<f32>(0.0), vec2<f32>(1.0)));
    let m_uv = vec2<f32>(px / (260.0 * s), py / (260.0 * s));
    let mat_blk = textureSample(t_mat_black, s_mat, m_uv);
    let mat_chm = textureSample(t_mat_champ, s_mat, m_uv);
    let silk = sample_deck_silk(px, py, deck);

    // Dark cleanroom probe bench backdrop.
    let bg_v = clamp(py / max(u_fp.canvas_and_mode.y, 1.0), 0.0, 1.0);
    var col = srgb_to_hdr(mix(vec3<f32>(0.052, 0.060, 0.074), vec3<f32>(0.020, 0.024, 0.032), bg_v), 0.36);

    let d_cx = deck.x + deck.z * 0.5;
    let d_cy = deck.y + deck.w * 0.5;
    let sd_deck = sd_round_box(vec2<f32>(px - d_cx, py - d_cy), deck.zw * 0.5, 12.0 * s);
    let sd_sh = sd_round_box(vec2<f32>(px - d_cx, py - (d_cy + 13.0 * s)), deck.zw * 0.506, 14.0 * s);
    col *= (1.0 - 0.65 * (1.0 - smoothstep(-2.0 * s, 26.0 * s, sd_sh)));

    if (sd_deck <= 0.0) {
        // Satin gunmetal-titanium machined carrier (#2C313A cooled blend of anodized_black_al & satin_champagne_gold_al).
        let lum_b = dot(mat_blk.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
        let lum_c = dot(mat_chm.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
        let brush = ((clamp(lum_b / 0.24, 0.80, 1.22) * 0.65 + clamp(lum_c / 0.65, 0.82, 1.18) * 0.35) - 1.0) * 0.28;
        let bevel = smoothstep(9.0 * s, 0.0, -sd_deck) * 0.07;
        let gun_srgb = clamp(vec3<f32>(0.173, 0.192, 0.227) * (1.0 + brush) + bevel, vec3<f32>(0.08, 0.09, 0.11), vec3<f32>(0.36, 0.39, 0.44));
        col = srgb_to_hdr(gun_srgb, 0.62);

        // Dark obsidian upper clamp header bar + pcb_kapton_asic_silk.png decal.
        let hr = u_fp.header_rect;
        if (in_rect(px, py, hr)) {
            col = srgb_to_hdr(vec3<f32>(0.036, 0.041, 0.052), 0.22);
            if (py >= hr.y + hr.w - max(1.6 * s, 0.9)) {
                col = srgb_to_hdr(vec3<f32>(0.76, 0.44, 0.18), 0.88);
            }
            col = blend_decal(col, px, py, u_fp.asic_silk_rect, a_pm, 1.18);
        }

        // Left ZIF cam-lock & bias probe bay.
        let zb = u_fp.zif_bay_rect;
        if (in_rect(px, py, zb)) {
            col = srgb_to_hdr(vec3<f32>(0.115, 0.128, 0.152) * (1.0 + brush * 0.5), 0.48);
            let zc = u_fp.zif_cam_rect;
            if (in_box(px, py, zc)) {
                let is_h = hover_b == 0;
                col = srgb_to_hdr(vec3<f32>(0.055, 0.062, 0.076), 0.26);
                let zcy = (zc.y + zc.w) * 0.5;
                let lever_x = select(zc.x + 12.0 * s, (zc.x + zc.z) * 0.5 - 6.0 * s, zif_on);
                let sd_lev = sd_round_box(vec2<f32>(px - (lever_x + 18.0 * s), py - zcy), vec2<f32>(24.0 * s, 12.0 * s), 4.0 * s);
                if (sd_lev <= 0.0) {
                    let lc = select(vec3<f32>(0.36, 0.39, 0.44), vec3<f32>(0.84, 0.52, 0.22), zif_on) + select(0.0, 0.08, is_h);
                    col = srgb_to_hdr(clamp(lc, vec3<f32>(0.0), vec3<f32>(0.98)), 1.12);
                }
            }
            for (var li: i32 = 0; li < 2; li = li + 1) {
                let lp = select(u_fp.sub_led, u_fp.cof_led, li == 0);
                let d_l = length(vec2<f32>(px - lp.x, py - lp.y));
                let on_c = select(vec3<f32>(1.00, 0.68, 0.18), vec3<f32>(0.16, 0.86, 1.00), li == 0);
                let off_c = select(vec3<f32>(0.18, 0.11, 0.04), vec3<f32>(0.04, 0.14, 0.18), li == 0);
                if (d_l <= lp.z) {
                    col = srgb_to_hdr(mix(off_c, on_c, lp.w), 1.32);
                } else if (d_l < lp.z * 2.5 && lp.w > 0.05) {
                    col += on_c * exp(-(d_l - lp.z) / max(3.0 * s, 1.0)) * 0.34 * lp.w;
                }
            }
            // Vertical ZIF cam-lock ribbon socket clamping left Kapton-HN tail.
            let zs = u_fp.zif_socket_rect;
            if (in_rect(px, py, zs)) {
                col = srgb_to_hdr(vec3<f32>(0.05, 0.055, 0.068), 0.22);
                let pin_u = abs(fract((py - zs.y) / max(zs.w / 24.0, 1.0)) - 0.5);
                if (px > zs.x + zs.z * 0.62 && pin_u < 0.26) {
                    col = srgb_to_hdr(vec3<f32>(0.88, 0.70, 0.28), 1.05);
                }
                if (px > zs.x + zs.z * 0.16 && px < zs.x + zs.z * 0.50) {
                    col = srgb_to_hdr(vec3<f32>(0.22, 0.24, 0.28), 0.44);
                }
            }
        }

        // Center tensioned Kapton-HN window with amber stiffener tabs & 4-zone cavity bounce.
        let bz = u_fp.disp_bezel_rect;
        let dr = u_fp.disp_rect;
        if (in_rect(px, py, bz)) {
            col = srgb_to_hdr(vec3<f32>(0.08, 0.088, 0.105), 0.32);
            let edge_d = min(min(abs(px - dr.x), abs(px - (dr.x + dr.z))), min(abs(py - dr.y), abs(py - (dr.y + dr.w))));
            if (edge_d < 3.0 * s) {
                col = srgb_to_hdr(vec3<f32>(0.76, 0.43, 0.16), 0.88);
            }
            let rad_u = clamp((px - dr.x) / max(dr.z, 1.0), 0.0, 1.0);
            col += sample_cavity_radiance(rad_u) * exp(-edge_d / max(10.0 * s, 2.0)) * 0.16 * select(0.0, 1.0, zif_on);
            if (in_rect(px, py, dr)) {
                col = sample_display_crisp(px, py, dr);
            }
        }
        // Upper & lower amber polyimide stiffener clamp bars flanking the flex window.
        for (var st_i: i32 = 0; st_i < 2; st_i = st_i + 1) {
            let sr = select(u_fp.stiffener_bot_rect, u_fp.stiffener_top_rect, st_i == 0);
            if (in_rect(px, py, sr)) {
                col = srgb_to_hdr(vec3<f32>(0.34, 0.17, 0.04), 0.56);
                let pin_d = abs(fract((px - sr.x) / max(sr.z / 8.0, 1.0)) - 0.5) * max(sr.z / 8.0, 1.0);
                let py_c = sr.y + sr.w * 0.5;
                if (length(vec2<f32>(pin_d, py - py_c)) < 3.2 * s) {
                    col = srgb_to_hdr(vec3<f32>(0.78, 0.82, 0.86), 0.96);
                }
            }
        }

        // Right Open-Cavity Kyocera Purple-Alumina Ceramic PGA-84 ASIC bay & nameplate plaque.
        let ab = u_fp.asic_bay_rect;
        if (in_rect(px, py, ab)) {
            col = srgb_to_hdr(vec3<f32>(0.068, 0.074, 0.088), 0.30);
            // Gold bridge traces entering ASIC bay from Kapton flex bonding fingers.
            let ar = u_fp.asic_pkg_rect;
            if (px < ar.x && py >= ar.y + 12.0 * s && py <= ar.y + ar.w - 12.0 * s) {
                let tr_p = abs(fract((py - ar.y) / max(ar.w / 18.0, 1.0)) - 0.5);
                if (tr_p < 0.25) {
                    col = srgb_to_hdr(vec3<f32>(0.84, 0.66, 0.26), 0.98);
                }
            }
            col = shade_kyocera_open_cavity_asic(col, px, py, ar, s, zif_on);
            let pq = u_fp.asic_plaque_rect;
            if (in_rect(px, py, pq)) {
                col = srgb_to_hdr(vec3<f32>(0.032, 0.036, 0.044), 0.18);
                if (py < pq.y + max(1.4 * s, 0.8) || py > pq.y + pq.w - max(1.4 * s, 0.8)) {
                    col = srgb_to_hdr(vec3<f32>(0.68, 0.42, 0.18), 0.80);
                }
            }
        }

        // Bottom probe-station control deck: 5 gold-dome keys + 4 vernier drum dials.
        let cb = u_fp.control_bay_rect;
        if (in_rect(px, py, cb)) {
            col = srgb_to_hdr(vec3<f32>(0.056, 0.063, 0.076), 0.26);
            for (var ti: i32 = 0; ti < 5; ti = ti + 1) {
                let tr = u_fp.tact_rects[ti];
                if (in_box(px, py, tr)) {
                    let is_h = hover_b == (1 + ti);
                    let is_on = (ti == 0 && u_fp.tact_states.x > 0.5)
                        || (ti == 1 && u_fp.tact_states.y > 0.5)
                        || (ti == 2 && u_fp.tact_states.z > 0.5)
                        || (ti == 4 && u_fp.tact_states.w > 0.5);
                    col = srgb_to_hdr(select(vec3<f32>(0.11, 0.12, 0.145), vec3<f32>(0.22, 0.17, 0.10), is_on) + select(0.0, 0.06, is_h), 0.48);
                    let tc = vec2<f32>((tr.x + tr.z) * 0.5, (tr.y + tr.w) * 0.5 + 1.5 * s);
                    let dd = length(vec2<f32>(px - tc.x, py - tc.y));
                    let dr_d = min(tr.z - tr.x, tr.w - tr.y) * 0.31;
                    if (dd <= dr_d) {
                        let dg = 0.56 + 0.44 * (1.0 - dd / max(dr_d, 1.0));
                        col = srgb_to_hdr(mix(vec3<f32>(0.68, 0.52, 0.20), vec3<f32>(1.00, 0.90, 0.50), dg), 1.24);
                    }
                    if (ti != 3 && is_on && zif_on) {
                        let led_c = select(vec3<f32>(0.16, 0.86, 1.00), vec3<f32>(1.00, 0.72, 0.18), ti == 0 || ti == 4);
                        if (length(vec2<f32>(px - (tr.z - 8.0 * s), py - (tr.y + 6.5 * s))) < 2.6 * s) {
                            col = srgb_to_hdr(led_c, 1.35);
                        }
                    }
                }
            }
            for (var ki: i32 = 0; ki < 4; ki = ki + 1) {
                col = shade_vernier_drum_dial(col, px, py, u_fp.knobs[ki], s, ki == 3, hover_k == ki);
            }
        }

        // Crisp R8Unorm silkscreen legends strictly outside the display cutout.
        if (!in_rect(px, py, dr) && silk > 1.0e-3) {
            col = mix(col, srgb_to_hdr(vec3<f32>(0.88, 0.84, 0.76), 1.05), silk * 0.94);
        }

        // 4 corner machined stainless steel precision alignment dowels.
        for (var di: i32 = 0; di < 4; di = di + 1) {
            col = shade_stainless_dowel(col, px, py, u_fp.dowels[di], s);
        }
    }

    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(4.5)), 1.0);
}
