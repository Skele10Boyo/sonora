// Orbital Halo — Outer 128-Segment L/R Spectrum Halo & Inner Gyroscopic M/S Phase Core
// Resolution: 1024 x 1024 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const HALF_BANDS: u32 = 64u;
const ELLIPSE_BANDS: u32 = 4u;

struct ScopesWave14Uniform {
    params_a: vec4<f32>, // [halo_gain, gyro_damping, stereo_spread, gyro_mode]
    params_b: vec4<f32>, // [time_sec, hold_flag, corr_avg, avg_energy]
    aux_a: vec4<f32>,    // [width_pct, haas_az_rad, l_rms, r_rms]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // CORR readout
    label_b: vec4<u32>,  // WIDTH readout
    label_c: vec4<u32>,  // MODE readout
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w14: ScopesWave14Uniform;
// [0..64): [l_smooth, r_smooth, l_peak, r_peak]
// [64..68): 4 nested M/S ellipse bands [mid_e, side_e, corr_signed, tilt_rad]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 35u: { return vec2<u32>(0x0A1F0A0Au, 0x0A0A1Fu); } // #
        case 37u: { return vec2<u32>(0x04021919u, 0x131308u); } // %
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 47u: { return vec2<u32>(0x04020101u, 0x101008u); } // /
        case 48u: { return vec2<u32>(0x1513110Eu, 0x0E1119u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); } // 2
        case 51u: { return vec2<u32>(0x0204021Fu, 0x0E1101u); } // 3
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 55u: { return vec2<u32>(0x0402011Fu, 0x080808u); } // 7
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 57u: { return vec2<u32>(0x0F11110Eu, 0x0C0201u); } // 9
        case 58u: { return vec2<u32>(0x000C0C00u, 0x000C0Cu); } // :
        case 65u: { return vec2<u32>(0x1F11110Eu, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0F1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 74u: { return vec2<u32>(0x02020207u, 0x0C1202u); } // J
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x13151911u, 0x111111u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); } // V
        case 87u: { return vec2<u32>(0x15111111u, 0x111B15u); } // W
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 89u: { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 90u: { return vec2<u32>(0x0402011Fu, 0x1F1008u); } // Z
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 109u: { return vec2<u32>(0x151A0000u, 0x111115u); } // m
        case 115u: { return vec2<u32>(0x100F0000u, 0x1E010Eu); } // s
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

fn draw_badge_bg(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, edge_col: vec3<f32>, cur_col: vec3<f32>) -> vec3<f32> {
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        let on_edge = abs(px - x0) < 1.15 || abs(px - x1) < 1.15 || abs(py - y0) < 1.15 || abs(py - y1) < 1.15;
        let plate = mix(cur_col * 0.22, vec3<f32>(0.010, 0.016, 0.028), 0.90);
        return select(plate, edge_col, on_edge);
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

    let halo_gain = clamp(u_w14.params_a.x, 0.45, 1.75);
    let gyro_damp = clamp(u_w14.params_a.y, 0.20, 1.60);
    let spread = clamp(u_w14.params_a.z, 0.40, 1.80);
    let gyro_alt = u_w14.params_a.w > 0.5;
    let t_sec = u_w14.params_b.x;
    let avg_e = safe01(u_w14.params_b.w);
    let haas_az = clamp(u_w14.aux_a.y, -1.2, 1.2);

    let cx = w * 0.5;
    let cy = h * 0.5;
    let dx = px - cx;
    let dy = cy - py; // +Y upward
    let rad = sqrt(dx * dx + dy * dy);

    let r_core = 246.0;
    let r_base = 262.0;
    let r_max = 444.0;
    let r_deg = 468.0;
    let r_bezel = w * 0.5 - BEZEL_SAFE_INSET_PX - 8.0; // 480 px

    // Deep sapphire-obsidian optical chamber backdrop
    var col = vec3<f32>(0.009, 0.014, 0.026);
    col += vec3<f32>(0.04, 0.16, 0.30) * exp(-max(rad - r_core, 0.0) * 0.014) * (0.14 + 0.26 * avg_e);

    // Outer calibrated degree ring inside circular bezel
    if (rad >= r_deg - 14.0 && rad <= r_bezel) {
        let ang_deg = atan2(dx, dy) * 57.29578 + 180.0;
        let tick_sm = abs(fract(ang_deg / 5.0 + 0.5) - 0.5) * 5.0;
        let tick_lg = abs(fract(ang_deg / 30.0 + 0.5) - 0.5) * 30.0;
        if (abs(rad - r_deg) < 1.2) {
            col += vec3<f32>(0.42, 0.72, 0.96) * 0.58;
        }
        if (rad > r_deg - 11.0 && tick_lg < 0.75) {
            col += vec3<f32>(0.88, 0.95, 1.00) * 0.85;
        } else if (rad > r_deg - 6.0 && tick_sm < 0.45) {
            col += vec3<f32>(0.28, 0.60, 0.88) * 0.52;
        }
    }

    // Outer 128-segment ice-white & sapphire-cyan radial spectrum (L CCW left, R CW right)
    if (rad >= r_base - 4.0 && rad <= r_max + 8.0) {
        let is_left = dx < 0.0;
        let cos_y = clamp(dy / max(rad, 1.0), -1.0, 1.0); // 0 at 12 o'clock, 1 at 6 o'clock
        let hemi_t = acos(cos_y) / 3.14159265;
        let f_pos = hemi_t * f32(HALF_BANDS - 1u);
        let bi = u32(clamp(floor(f_pos), 0.0, f32(HALF_BANDS - 1u)));
        let seg_f = fract(f_pos);
        let seg_mask = smoothstep(0.08, 0.22, seg_f) * (1.0 - smoothstep(0.78, 0.92, seg_f));

        let rec = data_buf[bi];
        let rec_n = data_buf[min(bi + 1u, HALF_BANDS - 1u)];
        let lv = clamp(safe01(select(rec.y, rec.x, is_left)) * 0.84 * halo_gain, 0.02, 0.84);
        let pk = clamp(safe01(select(rec.w, rec.z, is_left)) * 0.84 * halo_gain, 0.02, 0.86);
        let pk_n = clamp(safe01(select(rec_n.w, rec_n.z, is_left)) * 0.84 * halo_gain, 0.02, 0.86);

        let r_tip = r_base + lv * (r_max - r_base);
        if (rad >= r_base && rad <= r_tip) {
            let rt = (rad - r_base) / max(r_tip - r_base, 4.0);
            let saph = vec3<f32>(0.10, 0.56, 0.96);
            let ice_w = vec3<f32>(0.92, 0.98, 1.15);
            let seg_col = mix(saph, ice_w, pow(rt, 0.85));
            col += seg_col * seg_mask * (0.68 + 0.58 * rt);
        }
        // Coral-gold peak-hold arc linking adjacent peaks
        let r_pk_a = r_base + pk * (r_max - r_base);
        let r_pk_b = r_base + pk_n * (r_max - r_base);
        let d_pk = abs(rad - mix(r_pk_a, r_pk_b, seg_f));
        if (d_pk < 3.4) {
            col += vec3<f32>(1.00, 0.62, 0.26) * exp(-d_pk * d_pk * 0.45) * 1.45;
        }
    }

    // Inner gyroscopic M/S phase core (rad <= r_core)
    if (rad <= r_core) {
        // Fine circular reticle rings & cardinal M/S crosshairs
        let d_rim = abs(rad - r_core);
        col += vec3<f32>(0.38, 0.72, 0.98) * exp(-d_rim * 0.35) * 1.15;
        if (abs(rad - 180.0) < 0.8 || abs(rad - 118.0) < 0.8) {
            col += vec3<f32>(0.14, 0.34, 0.54) * 0.55;
        }
        if (abs(dx) < 0.8 || abs(dy) < 0.8) {
            col += vec3<f32>(0.12, 0.32, 0.52) * 0.48;
        }

        // 4 nested multi-band stereo phase-coherence gyro ellipses
        for (var ei: u32 = 0u; ei < ELLIPSE_BANDS; ei = ei + 1u) {
            let ef = f32(ei);
            let rec = data_buf[HALF_BANDS + ei];
            let mid_e = safe01(rec.x);
            let side_e = safe01(rec.y);
            let corr_s = clamp(rec.z, -1.0, 1.0);
            let tilt = rec.w + select(0.0, 0.35 * sin(t_sec * 0.8 + ef * 1.3) * gyro_damp, gyro_alt);

            let ct = cos(tilt);
            let st = sin(tilt);
            let rx_p = dx * ct + dy * st;
            let ry_p = -dx * st + dy * ct;

            let a_rad = (78.0 + 34.0 * ef) * (0.78 + 0.32 * mid_e);
            let b_rad = clamp((28.0 + 30.0 * ef) * (0.35 + 0.85 * side_e * spread), 14.0, 198.0);
            let ell_n = sqrt((rx_p * rx_p) / max(a_rad * a_rad, 1.0) + (ry_p * ry_p) / max(b_rad * b_rad, 1.0));
            let d_ell = abs(ell_n - 1.0) * min(a_rad, b_rad);
            if (d_ell < 5.2) {
                let c_neg = vec3<f32>(1.00, 0.42, 0.24);
                let c_pos = vec3<f32>(0.24, 0.86, 1.00);
                let e_col = mix(c_neg, c_pos, clamp((corr_s + 1.0) * 0.5, 0.0, 1.0));
                col += e_col * exp(-d_ell * d_ell * 0.34) * (0.62 + 0.58 * mid_e);
            }
        }

        // Haas balance vector needle sweeping upper arc from center
        let needle_ang = haas_az * 1.15 * clamp(spread, 0.5, 1.4);
        let nd = vec2<f32>(sin(needle_ang), cos(needle_ang));
        let proj = dot(vec2<f32>(dx, dy), nd);
        if (proj >= 0.0 && proj <= 228.0) {
            let perp = abs(dx * nd.y - dy * nd.x);
            if (perp < 3.6) {
                col += vec3<f32>(1.00, 0.66, 0.30) * exp(-perp * perp * 0.72) * 1.42;
            }
        }
        let tip_p = nd * 222.0;
        let d_tip = length(vec2<f32>(dx, dy) - tip_p);
        col += vec3<f32>(1.00, 0.84, 0.56) * exp(-d_tip * 0.30) * 1.35;
    }

    // Inset dark-framed CORR / WIDTH / MODE tabular-nums telemetry badges centered inside circular core
    let edge_b = vec3<f32>(0.42, 0.82, 1.00) * 0.72;
    let edge_g = vec3<f32>(1.00, 0.62, 0.28) * 0.72;
    col = draw_badge_bg(px, py, cx - 64.0, cy + 36.0, cx + 64.0, cy + 62.0, edge_b, col);
    col = draw_badge_bg(px, py, cx - 64.0, cy + 68.0, cx + 64.0, cy + 94.0, edge_g, col);
    col = draw_badge_bg(px, py, cx - 64.0, cy + 100.0, cx + 64.0, cy + 126.0, edge_b * 0.85, col);

    var txt = 0.0;
    txt = max(txt, draw_packed8(px, py, cx - 48.0, cy + 42.0, 2.0, u_w14.label_a));
    txt = max(txt, draw_packed8(px, py, cx - 48.0, cy + 74.0, 2.0, u_w14.label_b));
    txt = max(txt, draw_packed8(px, py, cx - 48.0, cy + 106.0, 2.0, u_w14.label_c));
    col = mix(col, vec3<f32>(0.94, 0.98, 1.00), txt * 0.96);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(7.0));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
