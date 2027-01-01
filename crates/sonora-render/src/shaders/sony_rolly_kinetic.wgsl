// sony-rolly-kinetic — Sony Rolly SEP-10BT Panoramic Micro-OEL Bilateral Spectrum & 360-Deg Polar Orrery
// 1:1 resolution-proportional layout up to 8192 x 4320. Compiled with GROUP0_WGSL_HEADER prepended.
// Strict silence gate: zero emission when sig_gate == 0.0 (dark unlit smoked OEL glass).

const BAND_CNT: u32 = 32u;
const TWO_PI: f32 = 6.28318530718;
const PI: f32 = 3.14159265359;

struct OelSonyRollyUniform {
    canvas: vec4<f32>,            // [tw, th, hdr_h, ftr_h]
    left_spec_rect: vec4<f32>,    // [x, y, w, h]
    right_spec_rect: vec4<f32>,   // [x, y, w, h]
    center_panel_rect: vec4<f32>, // [x, y, w, h]
    orrery_circle: vec4<f32>,     // [cx, cy, r_outer, r_arc]
    corr_bar_rect: vec4<f32>,     // [x, y, w, h]
    badges: array<vec4<f32>, 4>,  // [x0, y0, x1, y1]
    params_a: vec4<f32>,          // [wing_gain, oel_palette, ring_focus, dimmer_gain]
    state_a: vec4<f32>,           // [wing_angle_l, wing_angle_r, sub_corr, sig_gate]
    state_b: vec4<f32>,           // [beat_pulse, avg_energy, power_on_01, wing_hold_01]
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_rolly: OelSonyRollyUniform;
// [0..32): bilateral L/R spectrum [env_l, peak_l, env_r, peak_r]
// [32..64): 32-sector polar orrery [az_mag, harm_ring, sub_corr, beat_pulse]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;
@group(1) @binding(3) var t_ink: texture_2d<f32>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 1000.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.90);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    return clamp((-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / max(2.0 * a, 1.0e-5), 0.0, 2.4);
}

fn srgb_to_hdr(cs: vec3<f32>) -> vec3<f32> {
    let lin = vec3<f32>(srgb_ch_to_lin(cs.r), srgb_ch_to_lin(cs.g), srgb_ch_to_lin(cs.b));
    return vec3<f32>(aces_inv_ch(lin.r), aces_inv_ch(lin.g), aces_inv_ch(lin.b));
}

fn load_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    // Dark unlit smoked OEL glass baseline.
    let bg_hdr = srgb_to_hdr(vec3<f32>(0.015, 0.019, 0.026));
    let power_on = u_rolly.state_b.z > 0.5;
    let dimmer = clamp(u_rolly.params_a.w, 0.0, 1.25);
    let sig_gate = safe01(u_rolly.state_a.w);
    let emit_gate = sig_gate * dimmer * select(0.0, 1.0, power_on);

    // Strict digital silence gate: zero OEL emission, zero rings/dots/bars/text.
    if (emit_gate <= 1.0e-5) {
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(bg_hdr, 1.0));
        return;
    }

    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let w = max(u_rolly.canvas.x, 1.0);
    let h = max(u_rolly.canvas.y, 1.0);
    let ink = load_ink(i32(gid.x), i32(gid.y));

    let pal = u_rolly.params_a.y;
    let ring_focus = safe01(u_rolly.params_a.z);
    let wing_l = safe01(u_rolly.state_a.x);
    let wing_r = safe01(u_rolly.state_a.y);
    let sub_corr = clamp(u_rolly.state_a.z, -1.0, 1.0);
    let beat_p = safe01(u_rolly.state_b.x);
    let avg_e = safe01(u_rolly.state_b.y);
    let wing_hold = u_rolly.state_b.w > 0.5;

    // 3 micro-OEL emission palettes: 0=Cold White, 1=Cyan-Violet, 2=Warm Gold
    var c_pri = vec3<f32>(0.88, 0.95, 1.00);
    var c_sec = vec3<f32>(0.22, 0.86, 1.00);
    if (pal > 0.5 && pal < 1.5) {
        c_pri = vec3<f32>(0.22, 0.94, 1.00);
        c_sec = vec3<f32>(0.68, 0.36, 1.00);
    } else if (pal >= 1.5) {
        c_pri = vec3<f32>(1.00, 0.88, 0.44);
        c_sec = vec3<f32>(1.00, 0.52, 0.16);
    }

    // Resolution-adaptive organic EL micro-dot matrix sheen.
    let dot_pitch = max(h / 110.0, 1.2);
    let oel_dot = (0.86 + 0.14 * sin((px / dot_pitch) * PI)) * (0.86 + 0.14 * sin((py / dot_pitch) * PI));

    var em = vec3<f32>(0.0);
    var in_badge = false;
    var in_corr_box = false;

    // Top 4 telemetry badge frames (2 over left spectrum, 2 over right spectrum).
    let bw_px = max(w * 0.0009, 1.0);
    for (var bi_box: u32 = 0u; bi_box < 4u; bi_box = bi_box + 1u) {
        let b = u_rolly.badges[bi_box];
        if (px >= b.x && px <= b.z && py >= b.y && py <= b.w) {
            in_badge = true;
            let on_edge = abs(px - b.x) < bw_px || abs(px - b.z) < bw_px || abs(py - b.y) < bw_px || abs(py - b.w) < bw_px;
            var edge_c = select(c_pri, c_sec, bi_box == 1u || bi_box == 2u);
            if (bi_box == 1u && wing_hold) {
                edge_c = vec3<f32>(1.00, 0.68, 0.18);
            }
            if (on_edge) {
                em += edge_c * 0.62;
            } else {
                em += edge_c * 0.04;
            }
            em += mix(c_pri, vec3<f32>(1.0), 0.35) * ink * 0.96;
        }
    }

    // Bilateral mirrored 32-band L/R micro-OEL spectrum analyzers.
    let ls = u_rolly.left_spec_rect;
    let rs = u_rolly.right_spec_rect;
    let in_l = px >= ls.x && px <= ls.x + ls.z && py >= ls.y && py <= ls.y + ls.w;
    let in_r = px >= rs.x && px <= rs.x + rs.z && py >= rs.y && py <= rs.y + rs.w;
    if (in_l || in_r) {
        let sr = select(rs, ls, in_l);
        let sp_h = max(sr.w, 1.0);
        let gr_thick = max(sp_h * 0.004, 0.75);
        for (var gi: u32 = 1u; gi <= 3u; gi = gi + 1u) {
            let gy = sr.y + sp_h - sp_h * (f32(gi) * 0.25 * 0.90 + 0.08);
            if (abs(py - gy) < gr_thick) {
                em += c_sec * 0.16;
            }
        }
        // Mirror around center orrery: low bands near center, air bands outward.
        let u_mir = select(
            clamp((px - rs.x) / max(rs.z, 1.0), 0.0, 1.0),
            clamp((ls.x + ls.z - px) / max(ls.z, 1.0), 0.0, 1.0),
            in_l,
        );
        let b_pos = u_mir * f32(BAND_CNT);
        let bi = u32(clamp(floor(b_pos), 0.0, f32(BAND_CNT - 1u)));
        let lx = fract(b_pos);
        let bar_m = smoothstep(0.10, 0.22, lx) * (1.0 - smoothstep(0.78, 0.90, lx));
        let bv = data_buf[bi];
        let env_v = select(safe01(bv.z), safe01(bv.x), in_l) * 0.90;
        let pk_v = select(safe01(bv.w), safe01(bv.y), in_l) * 0.90;
        let v_up = (sr.y + sp_h - py) / sp_h;

        if (env_v > 0.004 && v_up <= env_v && bar_m > 0.01) {
            let seg_m = smoothstep(0.10, 0.26, fract(v_up * 26.0));
            let b_col = mix(c_pri, c_sec, smoothstep(0.26, 0.88, v_up / 0.90));
            em += b_col * bar_m * (0.50 + 0.72 * seg_m) * oel_dot;
        }
        let pk_half = max(0.014, 1.9 / sp_h);
        if (pk_v > 0.012 && abs(v_up - pk_v) < pk_half && bar_m > 0.01) {
            em += vec3<f32>(1.0, 0.98, 0.95) * bar_m * 1.40;
        }
    }

    // Center bay: 360-degree M/S wing-aperture polar orrery + sub-120 Hz correlation bar.
    let cp = u_rolly.center_panel_rect;
    let in_center = px >= cp.x && px <= cp.x + cp.z && py >= cp.y && py <= cp.y + cp.w;
    if (in_center) {
        let oc = u_rolly.orrery_circle;
        let dx = px - oc.x;
        let dy = py - oc.y;
        let dist = sqrt(dx * dx + dy * dy);
        let ang = atan2(dy, dx);
        let r_outer = max(oc.z, 1.0);
        let r_arc = max(oc.w, r_outer + 4.0);
        let ring_w = max(r_outer * 0.0085, 0.85);

        if (dist <= r_arc + 8.0) {
            // Concentric calibration rings & crosshair axes (strictly gated by emit_gate).
            if (abs(dist - r_outer * 0.36) < ring_w || abs(dist - r_outer * 0.68) < ring_w || abs(dist - r_outer) < ring_w * 1.3) {
                em += c_sec * 0.28;
            }
            if ((abs(dx) < ring_w * 0.85 || abs(dy) < ring_w * 0.85) && dist <= r_outer) {
                em += c_pri * 0.16;
            }

            // 32-sector polar azimuth plume & harmonic ring contour.
            let sec_f = fract((ang + PI) / TWO_PI) * 32.0;
            let si0 = u32(floor(sec_f)) & 31u;
            let si1 = (si0 + 1u) & 31u;
            let st = fract(sec_f);
            let pv0 = data_buf[32u + si0];
            let pv1 = data_buf[32u + si1];
            let az_r = mix(safe01(pv0.x), safe01(pv1.x), st) * r_outer * 0.92;
            let hm_r = mix(safe01(pv0.y), safe01(pv1.y), st) * r_outer * 0.88;
            let lobe_r = mix(az_r, hm_r, ring_focus);

            if (lobe_r > 0.5 && dist <= lobe_r) {
                let fade = pow(max(dist / max(lobe_r, 1.0), 0.0001), 0.78);
                em += mix(c_sec, c_pri, fade) * (0.14 + 0.42 * fade) * oel_dot;
            }
            if (lobe_r > 0.5) {
                let d_edge = abs(dist - lobe_r);
                let edge_span = max(r_outer * 0.025, 2.2);
                if (d_edge < edge_span) {
                    em += mix(c_pri, vec3<f32>(1.0), 0.45) * exp(-d_edge / max(edge_span * 0.34, 0.7)) * 1.45;
                }
            }

            // Beat-pulse halo ring (scaled strictly by beat_p + avg_e).
            let halo_int = safe01(beat_p * 0.9 + avg_e * 0.45);
            if (halo_int > 0.01) {
                let pulse_r = r_outer * (0.20 + 0.62 * beat_p);
                let d_bp = abs(dist - pulse_r);
                let bp_span = max(r_outer * 0.016, 1.8);
                if (d_bp < bp_span) {
                    em += c_sec * exp(-d_bp / max(bp_span * 0.42, 0.6)) * (0.30 + 0.85 * ring_focus) * halo_int;
                }
            }

            // Live opposing L/R wing-aperture telemetry arcs (0 radians when closed!).
            let arc_half_t = max(r_outer * 0.024, 2.0);
            if (abs(dist - r_arc) < arc_half_t) {
                if (wing_l > 0.005) {
                    let d_ang_l = abs(atan2(sin(ang - PI), cos(ang - PI)));
                    let span_l = wing_l * 1.18;
                    if (d_ang_l < span_l) {
                        em += c_pri * 1.25;
                    }
                }
                if (wing_r > 0.005) {
                    let d_ang_r = abs(ang);
                    let span_r = wing_r * 1.18;
                    if (d_ang_r < span_r) {
                        em += c_sec * 1.25;
                    }
                }
            }

            // Center mono correlation jewel dot (strictly gated by avg_e).
            let dot_r = max(r_outer * 0.062, 3.0);
            if (dist < dot_r && avg_e > 0.005) {
                em += mix(c_sec, vec3<f32>(1.0), 0.5) * exp(-dist / max(dot_r * 0.42, 1.0)) * clamp(avg_e * 2.2, 0.0, 1.1);
            }
        }

        // Sub-120 Hz mono correlation bar (-1 .. +1).
        let cb = u_rolly.corr_bar_rect;
        if (px >= cb.x && px <= cb.x + cb.z && py >= cb.y && py <= cb.y + cb.w) {
            in_corr_box = true;
            let on_cb = abs(px - cb.x) < bw_px || abs(px - (cb.x + cb.z)) < bw_px || abs(py - cb.y) < bw_px || abs(py - (cb.y + cb.w)) < bw_px;
            if (on_cb) {
                em += c_sec * 0.65;
            }
            let cb_mid = cb.x + cb.z * 0.5;
            if (abs(px - cb_mid) < bw_px * 0.8) {
                em += c_pri * 0.25;
            }
            let cursor_hw = max(cb.z * 0.028, 2.5);
            let cursor_x = cb_mid + sub_corr * (cb.z * 0.5 - cursor_hw - 2.0);
            if (py >= cb.y + 2.0 && py <= cb.y + cb.w - 2.0 && abs(px - cursor_x) < cursor_hw) {
                em += mix(c_sec, c_pri, 0.5 + 0.5 * sub_corr) * 1.45;
            }
        }
    }

    // Crisp R8Unorm legends strictly outside plot interiors & badge/corr boxes.
    if (!in_badge && !in_l && !in_r && !in_corr_box) {
        em += c_pri * ink * 0.90;
    }

    let out_c = clamp(bg_hdr + em * emit_gate, vec3<f32>(0.0), vec3<f32>(6.0));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
