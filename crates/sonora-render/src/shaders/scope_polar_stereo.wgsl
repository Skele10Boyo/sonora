// Polar Stereo — 180-deg Hemispherical Azimuth-by-Frequency Soundstage + 32-Band Panorama Strip
// Resolution: 1280 x 640 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const RADAR_BANDS: u32 = 64u;
const RTA_BANDS: u32 = 32u;

struct ScopesWave13Uniform {
    params_a: vec4<f32>, // [stage_width, peak_hold_sec, lobe_gain, ms_flag]
    params_b: vec4<f32>, // [time_sec, panorama_hold_flag, haas_az_rad, avg_energy]
    aux_a: vec4<f32>,    // [peak_az_deg, width_pct, corr_avg, 0.0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // width readout (8 chars)
    label_b: vec4<u32>,  // azimuth readout (8 chars)
    label_c: vec4<u32>,  // corr readout (8 chars)
    label_d: vec4<u32>,  // mode readout (8 chars)
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w13: ScopesWave13Uniform;
// [0..64): [smooth_energy, azimuth_norm(-1..1), peak_az_norm(-1..1), persist_lobe]
// [64..96): [l_balance, r_balance, mid_lvl, side_lvl]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn safe_s1(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, -1.0, 1.0);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 37u: { return vec2<u32>(0x04081919u, 0x131302u); } // %
        case 43u: { return vec2<u32>(0x04041F04u, 0x000004u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 47u: { return vec2<u32>(0x04020100u, 0x100804u); } // /
        case 48u: { return vec2<u32>(0x1B19110Eu, 0x0E1113u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); } // 2
        case 51u: { return vec2<u32>(0x0601111Fu, 0x0E1101u); } // 3
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 55u: { return vec2<u32>(0x0402011Fu, 0x080808u); } // 7
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 57u: { return vec2<u32>(0x0F11110Eu, 0x0C0201u); } // 9
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0E1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 87u: { return vec2<u32>(0x11111111u, 0x0A1B15u); } // W
        case 90u: { return vec2<u32>(0x0402011Fu, 0x1F1008u); } // Z
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); } // k
        case 122u: { return vec2<u32>(0x04020F00u, 0x0F0804u); } // z
        case 176u: { return vec2<u32>(0x000C120Cu, 0x000000u); } // deg
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn sample_glyph_px(code: u32, col: i32, row: i32) -> f32 {
    if (col < 0 || col > 4 || row < 0 || row > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let byte_v = select((bits.y >> (u32(row - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row) * 8u)) & 0xFFu, row < 4);
    return select(0.0, 1.0, ((byte_v >> u32(4 - col)) & 1u) == 1u);
}

fn pick_u32_4(v: vec4<u32>, idx: i32) -> u32 {
    switch (idx) {
        case 0: { return v.x; }
        case 1: { return v.y; }
        case 2: { return v.z; }
        default: { return v.w; }
    }
}

fn draw_packed8(px: f32, py: f32, ox: f32, oy: f32, sc: f32, packed: vec4<u32>) -> f32 {
    let pitch = 6.0 * sc;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * sc) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 8) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * sc) { return 0.0; }
    let word = pick_u32_4(packed, ci >> 1);
    let code = select((word >> 16u) & 0xFFFFu, word & 0xFFFFu, (ci & 1) == 0);
    return sample_glyph_px(code, i32(floor(cx / sc)), i32(floor(ly / sc)));
}

fn draw_label4(px: f32, py: f32, ox: f32, oy: f32, sc: f32, c0: u32, c1: u32, c2: u32, c3: u32) -> f32 {
    let pitch = 6.0 * sc;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * sc) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 4) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * sc) { return 0.0; }
    var code = c0;
    switch (ci) {
        case 1: { code = c1; }
        case 2: { code = c2; }
        case 3: { code = c3; }
        default: { code = c0; }
    }
    return sample_glyph_px(code, i32(floor(cx / sc)), i32(floor(ly / sc)));
}

fn draw_badge_bg(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, border_col: vec3<f32>, cur_col: vec3<f32>) -> vec3<f32> {
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        let on_edge = abs(px - x0) < 1.1 || abs(px - x1) < 1.1 || abs(py - y0) < 1.1 || abs(py - y1) < 1.1;
        let plate = mix(cur_col * 0.25, vec3<f32>(0.012, 0.022, 0.028), 0.88);
        return select(plate, border_col, on_edge);
    }
    return cur_col;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let w = f32(dims.x);
    let h = f32(dims.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let stage_width = clamp(u_w13.params_a.x, 0.35, 1.80);
    let lobe_gain = clamp(u_w13.params_a.z, 0.40, 1.80);
    let ms_mode = u_w13.params_a.w > 0.5;
    let haas_az = safe_s1(u_w13.params_b.z / 1.5707963);

    let bg_grad = clamp(py / h, 0.0, 1.0);
    var col = mix(vec3<f32>(0.008, 0.018, 0.024), vec3<f32>(0.004, 0.010, 0.014), bg_grad);

    // 180-deg semicircular radar centered cleanly inside the D-arch, leaving lower flanks for framed badges
    let cx = w * 0.5;
    let cy = h - 154.0; // 486.0
    let r_inner = 42.0;
    let r_outer = 388.0; // top reaches y = 98 px (clear of framed 0° C badge at y=44..72)

    let dx = px - cx;
    let dy = cy - py; // positive upward
    let rad = sqrt(dx * dx + dy * dy);
    let in_hemi = dy >= -2.0 && rad >= r_inner * 0.5 && rad <= r_outer + 26.0;

    let emerald = vec3<f32>(0.12, 0.96, 0.68);
    let cyan = vec3<f32>(0.16, 0.84, 1.00);
    let amber = vec3<f32>(1.00, 0.68, 0.18);
    let grid_dim = vec3<f32>(0.08, 0.24, 0.24);

    if (in_hemi && dy >= 0.0) {
        // Azimuth normalized [-1..+1]: -90 deg (left) -> 0 deg (top center) -> +90 deg (right)
        let ang_rad = atan2(dx, max(dy, 0.001));
        let az_px = clamp(ang_rad / 1.5707963, -1.0, 1.0);
        let rn = clamp((rad - r_inner) / (r_outer - r_inner), 0.0, 1.0);

        // Concentric log-frequency rings (20Hz inner, 100Hz, 500Hz, 2kHz, 10kHz, 20kHz outer)
        let ring_idx = rn * 5.0;
        let ring_d = abs(fract(ring_idx + 0.5) - 0.5) * (r_outer - r_inner) / 5.0;
        if (rad >= r_inner - 1.5 && rad <= r_outer + 1.5 && ring_d < 1.1) {
            col += grid_dim * select(0.55, 1.0, rn > 0.98 || rn < 0.02);
        }

        // Radial azimuth spokes (-90, -60, -30, 0, +30, +60, +90)
        if (rad >= r_inner && rad <= r_outer) {
            let spoke_deg = abs(fract((ang_rad * 57.29578 + 15.0) / 30.0) - 0.5) * 30.0;
            if (spoke_deg < 0.35) {
                col += grid_dim * select(0.45, 0.90, abs(ang_rad) < 0.02);
            }

            // Sample frequency band energy & stereo azimuth from buffer
            let f_pos = rn * f32(RADAR_BANDS - 1u);
            let bi0 = u32(clamp(floor(f_pos), 0.0, f32(RADAR_BANDS - 1u)));
            let bi1 = min(bi0 + 1u, RADAR_BANDS - 1u);
            let frac = f_pos - floor(f_pos);
            let d0 = data_buf[bi0];
            let d1 = data_buf[bi1];
            let energy = safe01(mix(d0.x, d1.x, frac)) * 0.82;
            let band_az = clamp(safe_s1(mix(d0.y, d1.y, frac)) * stage_width, -0.96, 0.96);
            let peak_az = clamp(safe_s1(mix(d0.z, d1.z, frac)) * stage_width, -0.96, 0.96);
            let persist = safe01(mix(d0.w, d1.w, frac)) * 0.82;

            // Persistent emerald-cyan energy lobe spread by band energy
            let spread = 0.065 + 0.14 * energy + select(0.0, 0.05, ms_mode);
            let da = abs(az_px - band_az);
            let lobe = exp(-(da * da) / max(spread * spread, 0.002)) * energy * lobe_gain;
            let after_lobe = exp(-(da * da) / max(spread * spread * 1.9, 0.004)) * persist * 0.55;
            let lobe_tint = mix(emerald, cyan, rn);
            col += lobe_tint * (lobe * 1.35 + after_lobe * 0.45);

            // Mirror shadow lobe in M-S mode for classic figure-8 side energy balance
            if (ms_mode) {
                let da_m = abs(az_px + band_az);
                let lobe_m = exp(-(da_m * da_m) / max(spread * spread * 1.2, 0.003)) * energy * 0.42;
                col += vec3<f32>(0.22, 0.65, 0.98) * lobe_m;
            }

            // Crisp amber peak-azimuth pips along outer arc of each energy ridge
            let dp = abs(az_px - peak_az);
            if (dp < 0.018 && persist > 0.14) {
                let pip_core = exp(-dp * dp * 6200.0) * smoothstep(0.10, 0.45, persist);
                col += amber * pip_core * 1.95;
            }
        }

        // Subtle outer degree bezel ticks
        if (rad > r_outer + 3.0 && rad < r_outer + 12.0) {
            let tick_deg = abs(fract((ang_rad * 57.29578 + 7.5) / 15.0) - 0.5) * 15.0;
            if (tick_deg < 0.65) {
                col += emerald * 0.48;
            }
        }

        // Dominant Haas azimuth needle
        let d_needle = abs(az_px - clamp(haas_az * stage_width, -0.98, 0.98));
        if (rad >= r_inner && rad <= r_outer + 10.0 && d_needle < 0.007) {
            col = mix(col, amber * 1.45, exp(-d_needle * d_needle * 24000.0) * 0.88);
        }
    }

    // Inner hub dark occulting cap
    if (dy >= 0.0 && rad < r_inner) {
        col = vec3<f32>(0.007, 0.015, 0.020);
        if (abs(rad - r_inner) < 1.5) {
            col = emerald * 0.62;
        }
    }

    // Baseline divider at cy
    let rta_x0 = cx - 330.0;
    let rta_x1 = cx + 330.0;
    if (abs(py - cy) < 1.2 && px >= rta_x0 && px <= rta_x1) {
        col = mix(col, emerald * 0.82, 0.9);
    }

    // Lower 32-band L/R stereo panorama balance RTA strip (capped <= 0.82 height)
    let rta_top = cy + 14.0;
    let rta_bot = h - BEZEL_SAFE_INSET_PX - 26.0;
    let rta_h = rta_bot - rta_top;
    let rta_mid_y = rta_top + rta_h * 0.5;
    if (px >= rta_x0 && px <= rta_x1 && py >= rta_top && py <= rta_bot) {
        let rw = rta_x1 - rta_x0;
        let seg_w = rw / f32(RTA_BANDS);
        let rx = px - rta_x0;
        let bi = u32(clamp(floor(rx / seg_w), 0.0, f32(RTA_BANDS - 1u)));
        let local_u = fract(rx / seg_w);
        let rec = data_buf[RADAR_BANDS + bi];
        let l_val = safe01(rec.x) * 0.82;
        let r_val = safe01(rec.y) * 0.82;
        let side_val = safe01(rec.w);

        // Center zero line for L (up) / R (down) stereo balance
        if (abs(py - rta_mid_y) < 0.9) {
            col += grid_dim * 1.1;
        }
        if (local_u > 0.14 && local_u < 0.86) {
            let max_half = rta_h * 0.48;
            let bar_up = rta_mid_y - l_val * max_half;
            let bar_dn = rta_mid_y + r_val * max_half;
            if (py <= rta_mid_y && py >= bar_up) {
                col = mix(col, mix(emerald, cyan, 0.35), 0.88 + side_val * 0.35);
            } else if (py > rta_mid_y && py <= bar_dn) {
                col = mix(col, mix(amber, vec3<f32>(1.0, 0.52, 0.14), 0.35), 0.85);
            }
        }
    }

    // Dark framed telemetry badges inside the visible lower D-arch flanks + crown badge
    col = draw_badge_bg(px, py, cx - 34.0, 44.0, cx + 34.0, 72.0, emerald * 0.65, col);

    let bx_l0 = 112.0;
    let bx_l1 = 290.0;
    col = draw_badge_bg(px, py, bx_l0, 502.0, bx_l1, 534.0, emerald * 0.65, col);
    col = draw_badge_bg(px, py, bx_l0, 544.0, bx_l1, 576.0, amber * 0.65, col);

    let bx_r0 = 990.0;
    let bx_r1 = 1168.0;
    col = draw_badge_bg(px, py, bx_r0, 502.0, bx_r1, 534.0, cyan * 0.65, col);
    col = draw_badge_bg(px, py, bx_r0, 544.0, bx_r1, 576.0, emerald * 0.65, col);

    var txt = 0.0;
    txt = max(txt, draw_packed8(px, py, bx_l0 + 18.0, 511.0, 2.0, u_w13.label_a)); // width %
    txt = max(txt, draw_packed8(px, py, bx_l0 + 18.0, 553.0, 2.0, u_w13.label_b)); // azimuth deg
    txt = max(txt, draw_packed8(px, py, bx_r0 + 18.0, 511.0, 2.0, u_w13.label_c)); // corr
    txt = max(txt, draw_packed8(px, py, bx_r0 + 18.0, 553.0, 2.0, u_w13.label_d)); // mode
    // Cardinal degree legends clear of outer ring
    txt = max(txt, draw_label4(px, py, cx - 22.0, 51.0, 2.0, 48u, 176u, 32u, 67u)); // 0° C
    txt = max(txt, draw_label4(px, py, rta_x0, h - 38.0, 2.0, 50u, 48u, 72u, 122u)); // 20Hz
    txt = max(txt, draw_label4(px, py, cx - 22.0, h - 38.0, 2.0, 49u, 107u, 72u, 122u)); // 1kHz
    txt = max(txt, draw_label4(px, py, rta_x1 - 52.0, h - 38.0, 2.0, 50u, 48u, 107u, 32u)); // 20k
    col = mix(col, vec3<f32>(0.90, 0.99, 0.94), txt * 0.95);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
