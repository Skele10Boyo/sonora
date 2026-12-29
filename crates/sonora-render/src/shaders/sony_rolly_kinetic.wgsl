// sony-rolly-kinetic — Panoramic Micro-OEL Bilateral Spectrum & M/S Wing Aperture Polar Orrery
// Resolution: 1536 x 512 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const BAND_CNT: u32 = 32u;
const TWO_PI: f32 = 6.28318530718;

struct Wave16FlagshipUniform {
    params_a: vec4<f32>, // [wing_gain, oel_palette (0..2), ring_focus (0..1), choreo_on]
    params_b: vec4<f32>, // [time_sec, wing_angle_l, wing_angle_r, sub_corr (-1..+1)]
    aux_a: vec4<f32>,    // [mid_rms, side_rms, beat_pulse, avg_energy]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w16: Wave16FlagshipUniform;
// [0..32): mirrored bilateral L/R spectrum [env_l, peak_l, env_r, peak_r]
// [32..64): 32-sector polar orrery [azimuth_mag, harmonic_ring, phase_val, beat_wave]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 1000.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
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
        case 37u: { return vec2<u32>(0x04021919u, 0x131308u); }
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
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); }
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); }
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); }
        case 78u: { return vec2<u32>(0x13151911u, 0x111111u); }
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); }
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); }
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); }
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); }
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); }
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); }
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); }
        case 87u: { return vec2<u32>(0x15111111u, 0x111B15u); }
        case 89u: { return vec2<u32>(0x04040A11u, 0x040404u); }
        case 98u: { return vec2<u32>(0x111E1010u, 0x1E1111u); }
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); }
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); }
        case 120u: { return vec2<u32>(0x000A1100u, 0x110A04u); }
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
        let plate = mix(cur_col * 0.18, vec3<f32>(0.008, 0.012, 0.020), 0.90);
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

    let pal = u_w16.params_a.y;
    let ring_focus = clamp(u_w16.params_a.z, 0.0, 1.0);
    let wing_l = safe01(u_w16.params_b.y);
    let wing_r = safe01(u_w16.params_b.z);
    let sub_corr = clamp(u_w16.params_b.w, -1.0, 1.0);
    let beat_p = safe01(u_w16.aux_a.z);

    // 3 micro-OEL palettes: 0=MZ-RH1 Cold White, 1=Cyan-Violet, 2=Warm Gold
    var c_pri = vec3<f32>(0.88, 0.95, 1.00);
    var c_sec = vec3<f32>(0.18, 0.88, 1.00);
    if (pal > 0.5 && pal < 1.5) {
        c_pri = vec3<f32>(0.22, 0.94, 1.00);
        c_sec = vec3<f32>(0.68, 0.36, 1.00);
    } else if (pal >= 1.5) {
        c_pri = vec3<f32>(1.00, 0.86, 0.44);
        c_sec = vec3<f32>(1.00, 0.52, 0.18);
    }

    // Crisp micro-OEL dot matrix obsidian backdrop
    var col = vec3<f32>(0.005, 0.008, 0.014);
    let oel_dot = (0.86 + 0.14 * sin(px * 1.65)) * (0.86 + 0.14 * sin(py * 1.65));

    // Top 4 telemetry badges (left 2 + right 2 flanking center orrery)
    let badge_y0 = y0;
    let badge_y1 = y0 + 28.0;
    let lw_b = 248.0;
    col = draw_frame_box(px, py, x0, badge_y0, x0 + lw_b, badge_y1, c_pri * 0.72, col);
    col = mix(col, vec3<f32>(0.92, 0.98, 1.00), draw_packed8(px, py, x0 + 18.0, badge_y0 + 7.0, 1.9, u_w16.label_a) * 0.96);
    col = draw_frame_box(px, py, x0 + lw_b + 14.0, badge_y0, 540.0, badge_y1, c_sec * 0.72, col);
    col = mix(col, c_sec, draw_packed8(px, py, x0 + lw_b + 32.0, badge_y0 + 7.0, 1.9, u_w16.label_b) * 0.96);

    col = draw_frame_box(px, py, 996.0, badge_y0, 996.0 + lw_b, badge_y1, c_sec * 0.72, col);
    col = mix(col, c_sec, draw_packed8(px, py, 996.0 + 18.0, badge_y0 + 7.0, 1.9, u_w16.label_c) * 0.96);
    col = draw_frame_box(px, py, 996.0 + lw_b + 14.0, badge_y0, x1, badge_y1, c_pri * 0.72, col);
    col = mix(col, vec3<f32>(0.92, 0.98, 1.00), draw_packed8(px, py, 996.0 + lw_b + 32.0, badge_y0 + 7.0, 1.9, u_w16.label_d) * 0.96);

    // Bilateral mirrored 32-band L/R micro-OEL spectrum analyzers (<= 0.84 vertical headroom)
    let sp_y0 = y0 + 44.0;
    let sp_y1 = y1 - 30.0;
    let sp_h = max(sp_y1 - sp_y0, 1.0);
    let l_x0 = x0;
    let l_x1 = 540.0;
    let r_x0 = 996.0;
    let r_x1 = x1;

    let in_l = px >= l_x0 && px <= l_x1 && py >= sp_y0 && py <= sp_y1;
    let in_r = px >= r_x0 && px <= r_x1 && py >= sp_y0 && py <= sp_y1;
    if (in_l || in_r) {
        for (var gi: u32 = 1u; gi <= 3u; gi = gi + 1u) {
            let gy = sp_y1 - sp_h * (f32(gi) * 0.25 * 0.84);
            if (abs(py - gy) < 0.65) {
                col += c_sec * 0.14;
            }
        }
        // Mirror around center orrery: low bands near center, high air bands outward
        var u_mir = 0.0;
        if (in_l) {
            u_mir = clamp((l_x1 - px) / max(l_x1 - l_x0, 1.0), 0.0, 1.0);
        } else {
            u_mir = clamp((px - r_x0) / max(r_x1 - r_x0, 1.0), 0.0, 1.0);
        }
        let b_pos = u_mir * f32(BAND_CNT);
        let bi = u32(clamp(floor(b_pos), 0.0, f32(BAND_CNT - 1u)));
        let lx = fract(b_pos);
        let bar_m = smoothstep(0.10, 0.20, lx) * (1.0 - smoothstep(0.80, 0.90, lx));
        let bv = data_buf[bi];
        let env_v = select(safe01(bv.z), safe01(bv.x), in_l) * 0.84;
        let pk_v = select(safe01(bv.w), safe01(bv.y), in_l) * 0.84;
        let v_up = (sp_y1 - py) / sp_h;

        if (v_up <= env_v && bar_m > 0.01) {
            let seg_m = smoothstep(0.10, 0.26, fract(v_up * 26.0));
            let b_col = mix(c_pri, c_sec, smoothstep(0.28, 0.82, v_up / 0.84));
            col += b_col * bar_m * (0.52 + 0.72 * seg_m) * oel_dot;
        }
        if (pk_v > 0.02 && abs(v_up - pk_v) < 0.014 && bar_m > 0.01) {
            col += vec3<f32>(1.0) * bar_m * 1.45;
        }
    }

    // CENTER: Mid/Side Wing Aperture & Phase Azimuth Polar Orrery
    let cx = 768.0;
    let cy = 248.0;
    let dx = px - cx;
    let dy = py - cy;
    let dist = sqrt(dx * dx + dy * dy);
    let ang = atan2(dy, dx);
    let r_outer = 166.0;

    if (abs(dx) < 214.0 && py >= y0 && py <= y1) {
        // Concentric calibration rings
        if (abs(dist - r_outer * 0.36) < 0.9 || abs(dist - r_outer * 0.68) < 0.9 || abs(dist - r_outer) < 1.2) {
            col += c_sec * 0.28;
        }
        // Crosshair axes
        if ((abs(dx) < 0.7 || abs(dy) < 0.7) && dist <= r_outer) {
            col += c_pri * 0.16;
        }
        // 32-sector polar azimuth plume & harmonic beat-pulse rings
        let sec_f = fract((ang + 3.14159265) / TWO_PI) * 32.0;
        let si0 = u32(floor(sec_f)) & 31u;
        let si1 = (si0 + 1u) & 31u;
        let st = fract(sec_f);
        let pv0 = data_buf[32u + si0];
        let pv1 = data_buf[32u + si1];
        let az_r = mix(safe01(pv0.x), safe01(pv1.x), st) * r_outer * 0.90;
        let hm_r = mix(safe01(pv0.y), safe01(pv1.y), st) * r_outer * 0.85;
        let target_r = mix(az_r, hm_r, ring_focus);

        if (dist <= target_r) {
            let fade = pow(max(dist / max(target_r, 1.0), 0.0001), 0.75);
            col += mix(c_sec, c_pri, fade) * (0.14 + 0.38 * fade) * oel_dot;
        }
        let d_ring = abs(dist - target_r);
        if (d_ring < 3.4) {
            col += mix(c_pri, vec3<f32>(1.0), 0.48) * exp(-d_ring * 0.95) * 1.45;
        }
        // Harmonic beat-pulse halo ring
        let pulse_r = r_outer * (0.28 + 0.56 * beat_p);
        let d_bp = abs(dist - pulse_r);
        if (d_bp < 2.2) {
            col += c_sec * exp(-d_bp * 1.1) * (0.35 + 0.85 * ring_focus);
        }

        // Opposing articulated L/R Wing Aperture telemetry arcs framing the orrery
        let r_arc = r_outer + 18.0;
        if (abs(dist - r_arc) < 4.5) {
            // Left wing spans centered around angle PI (left)
            let d_ang_l = abs(atan2(sin(ang - 3.14159265), cos(ang - 3.14159265)));
            if (d_ang_l < 0.25 + wing_l * 0.95) {
                col += c_pri * 1.25;
            }
            // Right wing spans centered around angle 0 (right)
            let d_ang_r = abs(ang);
            if (d_ang_r < 0.25 + wing_r * 0.95) {
                col += c_sec * 1.25;
            }
        }
        // Center mono correlation readout dot
        if (dist < 10.0) {
            col += mix(c_sec, vec3<f32>(1.0), 0.5) * exp(-dist * 0.25);
        }

        // Orrery title inside top safe zone
        let ot = draw_packed8(px, py, cx - 72.0, y0 + 7.0, 1.8, vec4<u32>(pack2(77u, 47u), pack2(83u, 32u), pack2(79u, 82u), pack2(82u, 32u)));
        col = mix(col, c_pri * 0.96, ot * 0.92);

        // Sub-120Hz mono correlation meter (-1 .. +1) below polar orrery
        let cm_x0 = cx - 126.0;
        let cm_x1 = cx + 126.0;
        let cm_y0 = y1 - 36.0;
        let cm_y1 = y1 - 24.0;
        col = draw_frame_box(px, py, cm_x0, cm_y0, cm_x1, cm_y1, c_sec * 0.68, col);
        let cm_mid = 0.5 * (cm_x0 + cm_x1);
        let cm_pos = cm_mid + sub_corr * (cm_x1 - cm_x0 - 12.0) * 0.5;
        if (py >= cm_y0 + 2.0 && py <= cm_y1 - 2.0 && abs(px - cm_pos) < 5.0) {
            col += mix(c_sec, c_pri, 0.5 + 0.5 * sub_corr) * 1.45;
        }
        let ct_m = draw_packed8(px, py, cm_x0 - 34.0, cm_y0 - 0.5, 1.75, vec4<u32>(pack2(45u, 49u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u)));
        let ct_p = draw_packed8(px, py, cm_x1 + 10.0, cm_y0 - 0.5, 1.75, vec4<u32>(pack2(43u, 49u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u)));
        col = mix(col, c_pri * 0.90, max(ct_m, ct_p) * 0.92);
    }

    // Bottom mirrored Hz legends
    let fy = y1 - 17.0;
    var fl = 0.0;
    fl = max(fl, draw_packed8(px, py, l_x0 + 4.0, fy, 1.75, vec4<u32>(pack2(76u, 32u), pack2(49u, 54u), pack2(107u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, l_x0 + 236.0, fy, 1.75, vec4<u32>(pack2(49u, 107u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, l_x1 - 62.0, fy, 1.75, vec4<u32>(pack2(51u, 50u), pack2(72u, 122u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, r_x0 + 4.0, fy, 1.75, vec4<u32>(pack2(51u, 50u), pack2(72u, 122u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, r_x0 + 236.0, fy, 1.75, vec4<u32>(pack2(49u, 107u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, r_x1 - 74.0, fy, 1.75, vec4<u32>(pack2(82u, 32u), pack2(49u, 54u), pack2(107u, 32u), pack2(32u, 32u))));
    col = mix(col, c_pri * 0.90, fl * 0.92);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
