// Deep Current — Pelagic Anodized Viewport, 32 Laminar Stereo Currents & 64-Band Abyssal Floor RTA
// Resolution: 1536 x 512 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const CURRENT_LANES: u32 = 32u;
const FLOOR_BANDS: u32 = 64u;

struct ScopesWave14Uniform {
    params_a: vec4<f32>, // [flow_velocity, depth_strata, biolum_gain, strata_mode]
    params_b: vec4<f32>, // [time_sec, hold_flag, width_pct, avg_energy]
    aux_a: vec4<f32>,    // [corr_avg, side_avg, 0, 0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // FLOW readout
    label_b: vec4<u32>,  // WIDTH readout
    label_c: vec4<u32>,  // CORR readout
    label_d: vec4<u32>,  // MODE readout
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w14: ScopesWave14Uniform;
// [0..32): laminar lane [mid_e, side_e, az_signed, peak_e]
// [32..96): abyssal floor 64-band [smooth_e, peak_e, l_e, r_e]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn pelagic_ramp(t: f32) -> vec3<f32> {
    let u = clamp(t, 0.0, 1.0);
    let c_abyss = vec3<f32>(0.008, 0.031, 0.075);   // #020813
    let c_deep = vec3<f32>(0.051, 0.298, 0.490);    // #0d4c7d
    let c_crest = vec3<f32>(0.165, 0.961, 0.863);   // #2af5dc
    if (u < 0.56) {
        return mix(c_abyss, c_deep, u / 0.56);
    }
    return mix(c_deep, c_crest, (u - 0.56) / 0.44) * (1.0 + 0.35 * ((u - 0.56) / 0.44));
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
        let plate = mix(cur_col * 0.20, vec3<f32>(0.008, 0.022, 0.044), 0.90);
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

    let flow_vel = clamp(u_w14.params_a.x, 0.35, 2.20);
    let depth_strata = clamp(u_w14.params_a.y, 0.35, 1.80);
    let biolum_gain = clamp(u_w14.params_a.z, 0.45, 1.80);
    let strata_alt = u_w14.params_a.w > 0.5;
    let t_sec = u_w14.params_b.x;
    let side_avg = safe01(u_w14.aux_a.y);

    let x0 = BEZEL_SAFE_INSET_PX;
    let x1 = w - BEZEL_SAFE_INSET_PX;
    let y_top = BEZEL_SAFE_INSET_PX;
    let y_bot = h - BEZEL_SAFE_INSET_PX;
    let ch_w = max(x1 - x0, 1.0);
    let u = clamp((px - x0) / ch_w, 0.0, 1.0);

    // Pelagic depth gradient backdrop (#020813 abyss -> #07223f upper pelagic zone)
    let v_all = clamp((py - y_top) / max(y_bot - y_top, 1.0), 0.0, 1.0);
    var col = mix(vec3<f32>(0.022, 0.088, 0.165), vec3<f32>(0.008, 0.031, 0.075), pow(v_all, 0.85));

    // Chamber vertical zones: laminar flow [y_top+38 .. y_floor_top-12], floor RTA [y_floor_top .. y_bot]
    let y_flow_top = y_top + 42.0;
    let y_flow_bot = 362.0;
    let flow_h = y_flow_bot - y_flow_top;
    let y_floor_top = 376.0;
    let floor_h = y_bot - y_floor_top;

    // Subtle sonar range grid lines inside safe viewport
    if (px >= x0 && px <= x1 && py >= y_flow_top && py <= y_bot) {
        let gx = abs(fract(u * 12.0 + 0.5) - 0.5) * (ch_w / 12.0);
        if (gx < 0.7) {
            col += vec3<f32>(0.04, 0.18, 0.28) * 0.22;
        }
        if (abs(py - y_floor_top + 7.0) < 0.85) {
            col += vec3<f32>(0.10, 0.42, 0.56) * 0.52;
        }
    }

    // 32 laminar stereo current filaments advected by divergence-free streamfunction curl
    if (px >= x0 && px <= x1 && py >= y_flow_top - 6.0 && py <= y_flow_bot + 6.0) {
        let flow_phase = t_sec * (0.9 + flow_vel * 1.15);
        // Smoothly interpolate band energy along horizontal axis for seamless laminar ribbons
        let x_pos = u * f32(CURRENT_LANES - 1u);
        let x_i0 = u32(clamp(floor(x_pos), 0.0, f32(CURRENT_LANES - 1u)));
        let x_i1 = min(x_i0 + 1u, CURRENT_LANES - 1u);
        let x_t = fract(x_pos);
        let x_rec0 = data_buf[x_i0];
        let x_rec1 = data_buf[x_i1];
        let x_eng = mix(safe01(x_rec0.x), safe01(x_rec1.x), x_t);
        let x_side = mix(safe01(x_rec0.y), safe01(x_rec1.y), x_t);

        for (var li: u32 = 0u; li < CURRENT_LANES; li = li + 1u) {
            let lf = (f32(li) + 0.5) / f32(CURRENT_LANES);
            let rec = data_buf[li];
            let eng = safe01(rec.x);
            let side_w = safe01(rec.y);
            let az = clamp(rec.z, -1.0, 1.0);

            // Base depth clamped cleanly to <= 0.84 vertical chamber headroom
            let y_base = y_flow_top + flow_h * (0.12 + 0.72 * lf);
            let phase_l = u * 9.5 * depth_strata - flow_phase * (0.85 + 0.45 * lf) + lf * 6.28318;
            // Divergence-free streamfunction psi(x, y) harmonic wave deflection
            let psi_wave = sin(phase_l) * cos(lf * 3.14159 * 2.0 + u * 3.2)
                         + 0.42 * sin(phase_l * 1.9 + u * 5.0 - flow_phase * 0.5);
            let local_deflect = (eng * 0.65 + x_eng * 0.35) * 28.0 * depth_strata * psi_wave;
            let side_split = (side_w * 0.6 + x_side * 0.4 + 0.15 * side_avg) * select(12.0, 20.0, strata_alt) * depth_strata;

            let y_mid = clamp(y_base + local_deflect, y_flow_top + 6.0, y_flow_bot - 6.0);
            let y_left_cur = clamp(y_mid - side_split * 0.5 * (1.0 - 0.35 * az), y_flow_top + 4.0, y_flow_bot - 4.0);
            let y_right_cur = clamp(y_mid + side_split * 0.5 * (1.0 + 0.35 * az), y_flow_top + 4.0, y_flow_bot - 4.0);

            let d_l = abs(py - y_left_cur);
            let d_r = abs(py - y_right_cur);
            if (d_l < 7.0 || d_r < 7.0) {
                let lum_l = exp(-d_l * d_l * 0.28) * (0.28 + 1.12 * eng) * biolum_gain;
                let lum_r = exp(-d_r * d_r * 0.28) * (0.24 + 0.96 * eng) * biolum_gain;
                let c_l = pelagic_ramp(0.32 + 0.68 * eng);
                let c_r = pelagic_ramp(0.18 + 0.58 * side_w + 0.24 * eng);
                col += (c_l * lum_l + c_r * lum_r) * (0.48 + 0.52 * sin(u * 3.14159265));
            }
        }

        // Subtle horizontal crest caustic sheen inside the pelagic chamber
        let sheen = 0.08 * (0.5 + 0.5 * sin(u * 18.0 - flow_phase * 0.7)) * (0.3 + 0.7 * x_eng) * smoothstep(0.002, 0.025, x_eng);
        col += pelagic_ramp(0.60) * sheen;
    }

    // Crisp 64-band bioluminescent abyssal floor spectrum anchored along lower bezel
    if (px >= x0 && px <= x1 && py >= y_floor_top && py <= y_bot) {
        let f_pos = u * f32(FLOOR_BANDS);
        let bi = u32(clamp(floor(f_pos), 0.0, f32(FLOOR_BANDS - 1u)));
        let local_x = fract(f_pos);
        let bar_mask = smoothstep(0.10, 0.20, local_x) * (1.0 - smoothstep(0.80, 0.90, local_x));

        let frec = data_buf[CURRENT_LANES + bi];
        let lv = clamp(safe01(frec.x) * 0.84 * biolum_gain, 0.0, 0.85);
        let pk = clamp(safe01(frec.y) * 0.84 * biolum_gain, 0.0, 0.88);
        let v_up = (y_bot - py) / max(floor_h, 1.0);

        if (v_up <= lv) {
            let seg_y = fract(v_up * 12.0);
            let seg_mask = smoothstep(0.12, 0.26, seg_y);
            let bar_col = pelagic_ramp(0.24 + 0.76 * (v_up / max(lv, 0.05)));
            col += bar_col * bar_mask * seg_mask * 1.15;
        }
        let d_pk = abs(v_up - pk);
        if (d_pk < 0.045) {
            col += vec3<f32>(0.24, 1.00, 0.92) * bar_mask * exp(-d_pk * 95.0) * 1.45;
        }
    }

    // Crisp dark-framed upper telemetry plates inside safe inset
    let edge_c = vec3<f32>(0.165, 0.961, 0.863) * 0.65;
    col = draw_badge_bg(px, py, x0 + 8.0, y_top + 6.0, x0 + 132.0, y_top + 32.0, edge_c, col);
    col = draw_badge_bg(px, py, x0 + 146.0, y_top + 6.0, x0 + 270.0, y_top + 32.0, edge_c * 0.85, col);
    col = draw_badge_bg(px, py, x1 - 270.0, y_top + 6.0, x1 - 146.0, y_top + 32.0, edge_c * 0.85, col);
    col = draw_badge_bg(px, py, x1 - 132.0, y_top + 6.0, x1 - 8.0, y_top + 32.0, edge_c, col);

    var txt = 0.0;
    txt = max(txt, draw_packed8(px, py, x0 + 22.0, y_top + 12.0, 2.0, u_w14.label_a));
    txt = max(txt, draw_packed8(px, py, x0 + 160.0, y_top + 12.0, 2.0, u_w14.label_b));
    txt = max(txt, draw_packed8(px, py, x1 - 256.0, y_top + 12.0, 2.0, u_w14.label_c));
    txt = max(txt, draw_packed8(px, py, x1 - 118.0, y_top + 12.0, 2.0, u_w14.label_d));
    col = mix(col, vec3<f32>(0.88, 1.00, 0.98), txt * 0.96);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(7.0));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
