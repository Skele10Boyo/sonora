// sansui-se9-servo — Sansui SE-9 ZnO VFD Dual-Channel 16-Band RTA & Compu-AEQ Servo Bridge
// Resolution: 1536 x 512 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const BAND_CNT: u32 = 16u;

struct Wave16FlagshipUniform {
    params_a: vec4<f32>, // [curve_mode (0..3), step_db (1/2/3), mesh_glow, defeat_flag]
    params_b: vec4<f32>, // [time_sec, avg_energy, peak_db, servo_delta_max]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w16: Wave16FlagshipUniform;
// [0..16): [env_l, peak_l, env_r, peak_r]
// [16..32): [servo_l_norm, servo_r_norm, compu_curve_norm, delta_db]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 1000.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn safe_s(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 1000.0) { return 0.0; }
    return clamp(x, -1.0, 1.0);
}

fn pick_u32_4(v: vec4<u32>, idx: i32) -> u32 {
    switch (idx) {
        case 0: { return v.x; }
        case 1: { return v.y; }
        case 2: { return v.z; }
        default: { return v.w; }
    }
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 35u: { return vec2<u32>(0x0A1F0A0Au, 0x0A0A1Fu); }
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); }
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); }
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); }
        case 47u: { return vec2<u32>(0x04020101u, 0x101008u); }
        case 48u: { return vec2<u32>(0x1513110Eu, 0x0E1119u); }
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); }
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); }
        case 51u: { return vec2<u32>(0x0204021Fu, 0x0E1101u); }
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); }
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); }
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); }
        case 55u: { return vec2<u32>(0x0402011Fu, 0x080808u); }
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); }
        case 57u: { return vec2<u32>(0x0F11110Eu, 0x0C0201u); }
        case 58u: { return vec2<u32>(0x000C0C00u, 0x000C0Cu); }
        case 65u: { return vec2<u32>(0x1F11110Eu, 0x111111u); }
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); }
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); }
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); }
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); }
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); }
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0F1111u); }
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); }
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); }
        case 74u: { return vec2<u32>(0x02020207u, 0x0C1212u); }
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); }
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); }
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); }
        case 78u: { return vec2<u32>(0x13151911u, 0x111111u); }
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); }
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); }
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); }
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); }
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); }
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); }
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); }
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); }
        case 87u: { return vec2<u32>(0x15111111u, 0x111B15u); }
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); }
        case 90u: { return vec2<u32>(0x0402011Fu, 0x1F1008u); }
        case 98u: { return vec2<u32>(0x111E1010u, 0x1E1111u); }
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); }
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); }
        case 122u: { return vec2<u32>(0x04021F00u, 0x1F0804u); }
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn sample_glyph_px(code: u32, col_i: i32, row_i: i32) -> f32 {
    if (col_i < 0 || col_i > 4 || row_i < 0 || row_i > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let byte_v = select((bits.y >> (u32(row_i - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row_i) * 8u)) & 0xFFu, row_i < 4);
    return select(0.0, 1.0, ((byte_v >> u32(4 - col_i)) & 1u) == 1u);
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

fn pack2(a: u32, b: u32) -> u32 { return a | (b << 16u); }

fn draw_frame_box(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, edge_col: vec3<f32>, cur_col: vec3<f32>) -> vec3<f32> {
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        let on_edge = abs(px - x0) < 1.15 || abs(px - x1) < 1.15 || abs(py - y0) < 1.15 || abs(py - y1) < 1.15;
        let plate = mix(cur_col * 0.25, vec3<f32>(0.008, 0.018, 0.024), 0.90);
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

    let x0 = BEZEL_SAFE_INSET_PX;
    let x1 = w - BEZEL_SAFE_INSET_PX;
    let y0 = BEZEL_SAFE_INSET_PX;
    let y1 = h - BEZEL_SAFE_INSET_PX;

    let step_db = clamp(u_w16.params_a.y, 1.0, 3.0);
    let mesh_glow = clamp(u_w16.params_a.z, 0.40, 1.80);

    // Smoked glass VFD tube backdrop + subtle hexagonal anode wire mesh
    var col = vec3<f32>(0.007, 0.016, 0.022);
    let mx = px * 0.26;
    let my = py * 0.26;
    let hx = abs(fract(mx) - 0.5);
    let hy = abs(fract(my + 0.5 * step(0.5, fract(mx * 0.5))) - 0.5);
    let hex_d = max(hx * 0.866 + hy * 0.5, hy);
    let hex_mesh = smoothstep(0.42, 0.49, hex_d);
    col += vec3<f32>(0.024, 0.056, 0.068) * hex_mesh * 0.22 * mesh_glow;

    let c_vfd = vec3<f32>(0.14, 0.96, 0.94);    // ZnO ice-blue-cyan phosphor
    let c_vfd_l = vec3<f32>(0.24, 0.98, 0.86);  // L channel slight aqua lift
    let c_peak = vec3<f32>(1.04, 0.30, 0.14);   // vermilion peak-hold pips
    let c_comp = vec3<f32>(1.00, 0.84, 0.34);   // Compu-AEQ compensation spline

    // Top badge row inside safe bezel inset
    let badge_h = 30.0;
    let b_gap = 14.0;
    let bw = (x1 - x0 - b_gap * 3.0) * 0.25;
    for (var bi: u32 = 0u; bi < 4u; bi = bi + 1u) {
        let bx0 = x0 + f32(bi) * (bw + b_gap);
        let e_c = select(c_vfd * 0.72, c_comp * 0.80, bi == 0u || bi == 2u);
        col = draw_frame_box(px, py, bx0, y0, bx0 + bw, y0 + badge_h, e_c, col);
        var lbl = u_w16.label_a;
        switch (bi) {
            case 0u: { lbl = u_w16.label_a; }
            case 1u: { lbl = u_w16.label_b; }
            case 2u: { lbl = u_w16.label_c; }
            default: { lbl = u_w16.label_d; }
        }
        let tm = draw_packed8(px, py, bx0 + 20.0, y0 + 8.0, 2.0, lbl);
        col = mix(col, vec3<f32>(0.90, 0.98, 1.00), tm * 0.96);
    }

    // Upper-left & main 68%: Dual-channel 16-band L/R VFD RTA + Compu-AEQ spline
    let rta_x0 = x0;
    let rta_x1 = 1044.0;
    let rta_y0 = y0 + 46.0;
    let rta_y1 = y1 - 30.0;
    let rta_w = max(rta_x1 - rta_x0, 1.0);
    let rta_h = max(rta_y1 - rta_y0, 1.0);

    // Step resolution changes number of discrete VFD rungs per column (1dB->28, 2dB->18, 3dB->12)
    let rungs = select(select(28.0, 18.0, step_db > 1.5), 12.0, step_db > 2.5);

    // Horizontal graticule lines
    for (var gi: u32 = 1u; gi <= 4u; gi = gi + 1u) {
        let gy = rta_y1 - rta_h * (f32(gi) * 0.25 * 0.84);
        if (px >= rta_x0 && px <= rta_x1 && abs(py - gy) < 0.7) {
            col += c_vfd * 0.14;
        }
    }

    if (px >= rta_x0 && px <= rta_x1 && py >= rta_y0 && py <= rta_y1) {
        let u_x = clamp((px - rta_x0) / rta_w, 0.0, 1.0);
        let b_pos = u_x * f32(BAND_CNT);
        let bi = u32(clamp(floor(b_pos), 0.0, f32(BAND_CNT - 1u)));
        let sub_x = fract(b_pos);

        // Dual L (left sub-bar) + R (right sub-bar) inside each band slot
        let in_l = sub_x > 0.10 && sub_x < 0.45;
        let in_r = sub_x > 0.55 && sub_x < 0.90;
        let bar_v = data_buf[bi];
        let v_up = (rta_y1 - py) / rta_h;

        let e_l = floor(safe01(bar_v.x) * 0.84 * rungs + 0.5) / rungs;
        let pk_l = safe01(bar_v.y) * 0.84;
        let e_r = floor(safe01(bar_v.z) * 0.84 * rungs + 0.5) / rungs;
        let pk_r = safe01(bar_v.w) * 0.84;

        let seg_gap = smoothstep(0.10, 0.24, fract(v_up * rungs));
        let seg_dim = 0.04; // subtle unlit ZnO phosphor filament ghost

        if (in_l && v_up <= 0.84) {
            if (v_up <= e_l) {
                col += c_vfd_l * (0.58 + 0.72 * seg_gap) * (0.85 + 0.30 * mesh_glow);
            } else {
                col += c_vfd_l * seg_dim * seg_gap;
            }
            if (pk_l > 0.02 && abs(v_up - pk_l) < 0.018) {
                col += c_peak * 1.65;
            }
        }
        if (in_r && v_up <= 0.84) {
            if (v_up <= e_r) {
                col += c_vfd * (0.58 + 0.72 * seg_gap) * (0.85 + 0.30 * mesh_glow);
            } else {
                col += c_vfd * seg_dim * seg_gap;
            }
            if (pk_r > 0.02 && abs(v_up - pk_r) < 0.018) {
                col += c_peak * 1.65;
            }
        }

        // Animated Compu-AEQ target compensation spline overlaid across all 16 bands
        let cf = clamp(u_x * f32(BAND_CNT - 1u), 0.0, f32(BAND_CNT - 1u));
        let ci0 = u32(floor(cf));
        let ci1 = min(ci0 + 1u, BAND_CNT - 1u);
        let ct = fract(cf);
        let tgt_v = mix(safe01(data_buf[16u + ci0].z), safe01(data_buf[16u + ci1].z), ct) * 0.80 + 0.04;
        let d_sp = abs(v_up - tgt_v);
        if (d_sp < 0.028) {
            col += c_comp * exp(-d_sp * 95.0) * 1.45;
        }
    }

    // Right 30%: 16-slider motorized servo telemetry bridge (physical fader mirror & dB delta)
    let br_x0 = 1070.0;
    let br_x1 = x1;
    let br_y0 = rta_y0;
    let br_y1 = rta_y1;
    col = draw_frame_box(px, py, br_x0, br_y0, br_x1, br_y1, c_vfd * 0.60, col);
    let hdr_srv = draw_packed8(px, py, br_x0 + 20.0, br_y0 + 10.0, 1.8, vec4<u32>(pack2(83u, 69u), pack2(82u, 86u), pack2(79u, 32u), pack2(66u, 82u)));
    col = mix(col, c_comp, hdr_srv * 0.92);

    if (px >= br_x0 + 16.0 && px <= br_x1 - 16.0 && py >= br_y0 + 40.0 && py <= br_y1 - 24.0) {
        let sx0 = br_x0 + 16.0;
        let sx1 = br_x1 - 16.0;
        let sy0 = br_y0 + 40.0;
        let sy1 = br_y1 - 24.0;
        let sy_mid = 0.5 * (sy0 + sy1);
        if (abs(py - sy_mid) < 0.85) {
            col += c_vfd * 0.32;
        }
        let u_s = (px - sx0) / max(sx1 - sx0, 1.0);
        let s_pos = u_s * f32(BAND_CNT);
        let si = u32(clamp(floor(s_pos), 0.0, f32(BAND_CNT - 1u)));
        let slx = fract(s_pos);
        if (abs(slx - 0.5) < 0.22) {
            let sv = data_buf[16u + si];
            let p_l = clamp(sv.x, 0.0, 1.0);
            let p_r = clamp(sv.y, 0.0, 1.0);
            let v_up_s = (sy1 - py) / max(sy1 - sy0, 1.0);
            // Vertical track line
            if (abs(slx - 0.5) < 0.05) {
                col += vec3<f32>(0.08, 0.24, 0.28);
            }
            // Active servo delta stem between L and R slider positions
            let y_lo = min(p_l, p_r);
            let y_hi = max(p_l, p_r);
            if (v_up_s >= y_lo && v_up_s <= y_hi && abs(slx - 0.5) < 0.10) {
                col += c_comp * 0.55;
            }
            // Glowing servo carriage markers
            if (abs(v_up_s - p_l) < 0.022) {
                col += c_vfd_l * 1.45;
            }
            if (abs(v_up_s - p_r) < 0.022) {
                col += c_peak * 1.45;
            }
        }
    }

    // Frequency axis below RTA
    let fy = y1 - 18.0;
    let cw = rta_x1 - rta_x0;
    var ft = 0.0;
    ft = max(ft, draw_packed8(px, py, rta_x0 + cw * 0.02, fy, 1.6, vec4<u32>(pack2(56u, 48u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    ft = max(ft, draw_packed8(px, py, rta_x0 + cw * 0.24, fy, 1.6, vec4<u32>(pack2(50u, 53u), pack2(48u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    ft = max(ft, draw_packed8(px, py, rta_x0 + cw * 0.48, fy, 1.6, vec4<u32>(pack2(49u, 107u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    ft = max(ft, draw_packed8(px, py, rta_x0 + cw * 0.72, fy, 1.6, vec4<u32>(pack2(52u, 107u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    ft = max(ft, draw_packed8(px, py, rta_x0 + cw * 0.90, fy, 1.6, vec4<u32>(pack2(49u, 48u), pack2(107u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    col = mix(col, c_vfd * 0.90, ft * 0.88);
    let bt_s = draw_packed8(px, py, br_x0 + 24.0, fy, 1.5, vec4<u32>(pack2(76u, 47u), pack2(82u, 32u), pack2(49u, 54u), pack2(67u, 72u)));
    col = mix(col, c_comp * 0.85, bt_s * 0.88);

    // Subtle phosphor bloom wash across hex mesh
    col *= 1.0 - 0.14 * hex_mesh;

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
