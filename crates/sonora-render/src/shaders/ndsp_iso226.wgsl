// ndsp-iso226 — ISO 226:2023 Equal-Loudness Phon Contour & Psychoacoustic Audibility RTA
// Resolution: 1280 x 512 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const BANDS_64: u32 = 64u;

struct NdspWave15Uniform {
    params_a: vec4<f32>, // [spl_ref_phon, trim_db, excess_gain, mode_excess]
    params_b: vec4<f32>, // [peak_flag, max_phon, excess_cnt, lufs]
    aux_a: vec4<f32>,    // [avg_energy, 0, 0, 0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // REF PHON
    label_b: vec4<u32>,  // LUFS
    label_c: vec4<u32>,  // MAX PHON
    label_d: vec4<u32>,  // EXCESS
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w15: NdspWave15Uniform;
// [0..64): 64-band perceptual loudness [phon_norm, peak_phon_norm, raw_db_norm, excess_85]
// [64..128): ISO 226:2023 contours [y20, y40, y60, y80] (normalized [0..1], 0 = 0 dB, 1 = 110 dB SPL)
// [128..192): ISO 226:2023 contours [y90, y85, 0, 0]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn loudness_color(phon_n: f32, excess_85: f32, excess_gain: f32) -> vec3<f32> {
    let c_saph = vec3<f32>(0.055, 0.240, 0.920);   // quiet deep sapphire
    let c_em = vec3<f32>(0.040, 0.720, 0.440);     // balanced emerald
    let c_gold = vec3<f32>(0.960, 0.560, 0.060);   // warm gold
    let c_coral = vec3<f32>(1.000, 0.090, 0.160);  // 85+ Phon fatigue coral-crimson
    let u = clamp(phon_n, 0.0, 1.0);
    var c = c_saph;
    if (u < 0.42) {
        c = mix(c_saph, c_em, u / 0.42);
    } else if (u < 0.68) {
        c = mix(c_em, c_gold, (u - 0.42) / 0.26);
    } else {
        c = mix(c_gold, c_coral, (u - 0.68) / 0.32);
    }
    let exc_w = clamp(excess_85 * excess_gain, 0.0, 1.0);
    c = mix(c, c_coral, exc_w * 0.72);
    return c * (0.76 + 0.52 * exc_w);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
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
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x13151911u, 0x111111u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); } // k
        case 122u: { return vec2<u32>(0x04021F00u, 0x1F0804u); } // z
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

fn draw_frame_box(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, edge_col: vec3<f32>, cur_col: vec3<f32>) -> vec3<f32> {
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        let on_edge = abs(px - x0) < 1.15 || abs(px - x1) < 1.15 || abs(py - y0) < 1.15 || abs(py - y1) < 1.15;
        let plate = mix(cur_col * 0.06, vec3<f32>(0.005, 0.009, 0.018), 0.97);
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
    let y_top = BEZEL_SAFE_INSET_PX;
    let y_bot = h - BEZEL_SAFE_INSET_PX;
    let ch_w = max(x1 - x0, 1.0);

    let spl_ref = u_w15.params_a.x;
    let excess_gain = clamp(u_w15.params_a.z, 0.50, 1.80);
    let show_excess = u_w15.params_a.w > 0.5;

    let v_all = clamp((py - y_top) / max(y_bot - y_top, 1.0), 0.0, 1.0);
    var col = mix(vec3<f32>(0.010, 0.016, 0.032), vec3<f32>(0.005, 0.008, 0.018), v_all);

    let y_plot_top = y_top + 40.0;
    let y_plot_bot = y_bot - 18.0;
    let plot_h = max(y_plot_bot - y_plot_top, 1.0);

    if (px >= x0 && px <= x1 && py >= y_plot_top && py <= y_plot_bot) {
        let u_x = clamp((px - x0) / ch_w, 0.0, 1.0);
        // Log frequency graticules + horizontal SPL grid
        for (var gi: u32 = 1u; gi <= 5u; gi = gi + 1u) {
            let gy = y_plot_bot - plot_h * (f32(gi) * 0.16);
            if (abs(py - gy) < 0.65) { col += vec3<f32>(0.16, 0.22, 0.34) * 0.30; }
        }
        let gx = abs(fract(u_x * 10.0) - 0.5) * (ch_w / 10.0);
        if (gx < 0.65) { col += vec3<f32>(0.14, 0.20, 0.30) * 0.28; }

        // 64-band psychoacoustic loudness RTA overlaid cleanly inside <= 0.84 vertical headroom
        let b_pos = u_x * f32(BANDS_64);
        let bi = u32(clamp(floor(b_pos), 0.0, f32(BANDS_64 - 1u)));
        let bi_lin_pos = u_x * f32(BANDS_64 - 1u);
        let bi0 = u32(clamp(floor(bi_lin_pos), 0.0, f32(BANDS_64 - 1u)));
        let bi1 = min(bi0 + 1u, BANDS_64 - 1u);
        let bt = fract(bi_lin_pos);

        let local_x = fract(b_pos);
        let bar_mask = smoothstep(0.09, 0.18, local_x) * (1.0 - smoothstep(0.82, 0.91, local_x));

        let brec = data_buf[bi];
        let b_lv = select(safe01(brec.z), safe01(brec.x), show_excess) * 0.84;
        let b_pk = safe01(brec.y) * 0.84;
        let b_exc = safe01(brec.w);
        let v_up = (y_plot_bot - py) / plot_h;

        if (v_up <= b_lv && bar_mask > 0.01) {
            let bc = loudness_color(v_up / 0.84, b_exc, excess_gain);
            let seg = smoothstep(0.10, 0.24, fract(v_up * 22.0));
            col += bc * bar_mask * (0.42 + 0.52 * seg);
        }
        let d_pk = abs(v_up - b_pk);
        if (d_pk < 0.025 && b_pk > 0.03) {
            col += loudness_color(b_pk / 0.84, b_exc, excess_gain) * bar_mask * exp(-d_pk * 110.0) * 1.15;
        }

        // Smooth linearly-interpolated audibility envelope curve across 64 bands
        let env_lin = mix(
            select(safe01(data_buf[bi0].z), safe01(data_buf[bi0].x), show_excess),
            select(safe01(data_buf[bi1].z), safe01(data_buf[bi1].x), show_excess),
            bt,
        ) * 0.84;
        let d_env = abs(v_up - env_lin);
        if (d_env < 0.016) {
            col += vec3<f32>(0.90, 0.97, 1.00) * exp(-d_env * 200.0) * 0.72;
        }

        // Calibrated ISO 226:2023 equal-loudness contours (20, 40, 60, 80, 90 Phon + 85P fatigue line)
        let c_a0 = data_buf[64u + bi0];
        let c_a1 = data_buf[64u + bi1];
        let c_b0 = data_buf[128u + bi0];
        let c_b1 = data_buf[128u + bi1];
        let c20 = mix(safe01(c_a0.x), safe01(c_a1.x), bt) * 0.84;
        let c40 = mix(safe01(c_a0.y), safe01(c_a1.y), bt) * 0.84;
        let c60 = mix(safe01(c_a0.z), safe01(c_a1.z), bt) * 0.84;
        let c80 = mix(safe01(c_a0.w), safe01(c_a1.w), bt) * 0.84;
        let c90 = mix(safe01(c_b0.x), safe01(c_b1.x), bt) * 0.84;
        let c85 = mix(safe01(c_b0.y), safe01(c_b1.y), bt) * 0.84;

        let py_20 = y_plot_bot - c20 * plot_h;
        let py_40 = y_plot_bot - c40 * plot_h;
        let py_60 = y_plot_bot - c60 * plot_h;
        let py_80 = y_plot_bot - c80 * plot_h;
        let py_90 = y_plot_bot - c90 * plot_h;
        let py_85 = y_plot_bot - c85 * plot_h;

        col += vec3<f32>(0.24, 0.48, 0.92) * exp(-abs(py - py_20) * 1.15) * 0.65;
        col += vec3<f32>(0.20, 0.68, 0.90) * exp(-abs(py - py_40) * 1.15) * 0.72;
        let ref60 = abs(spl_ref - 60.0) < 5.0;
        let ref80 = abs(spl_ref - 80.0) < 5.0;
        let ref90 = abs(spl_ref - 90.0) < 5.0;
        col += select(vec3<f32>(0.22, 0.88, 0.68), vec3<f32>(1.00, 0.92, 0.45), ref60) * exp(-abs(py - py_60) * select(1.10, 0.80, ref60)) * select(0.80, 1.38, ref60);
        col += select(vec3<f32>(0.98, 0.76, 0.24), vec3<f32>(1.00, 0.95, 0.55), ref80) * exp(-abs(py - py_80) * select(1.05, 0.78, ref80)) * select(0.92, 1.48, ref80);
        col += select(vec3<f32>(1.00, 0.30, 0.38), vec3<f32>(1.00, 0.92, 0.55), ref90) * exp(-abs(py - py_90) * select(1.05, 0.78, ref90)) * select(0.96, 1.48, ref90);

        // Subtle dashed 85 Phon fatigue line warning
        let dash = step(0.45, fract(u_x * 64.0));
        col += vec3<f32>(1.00, 0.24, 0.34) * exp(-abs(py - py_85) * 1.35) * dash * 0.68;

        // Framed inline contour tags positioned cleanly near 1 kHz dip right-shoulder
        let tag_x = x0 + ch_w * 0.70;
        let p_mid = data_buf[64u + 45u];
        let pb_mid = data_buf[128u + 45u];
        let ty20 = y_plot_bot - safe01(p_mid.x) * 0.84 * plot_h - 8.0;
        let ty40 = y_plot_bot - safe01(p_mid.y) * 0.84 * plot_h - 8.0;
        let ty60 = y_plot_bot - safe01(p_mid.z) * 0.84 * plot_h - 8.0;
        let ty80 = y_plot_bot - safe01(p_mid.w) * 0.84 * plot_h - 8.0;
        let ty90 = y_plot_bot - safe01(pb_mid.x) * 0.84 * plot_h - 8.0;
        col = draw_frame_box(px, py, tag_x, ty20, tag_x + 34.0, ty20 + 15.0, vec3<f32>(0.24, 0.48, 0.92) * 0.8, col);
        col = draw_frame_box(px, py, tag_x, ty40, tag_x + 34.0, ty40 + 15.0, vec3<f32>(0.20, 0.68, 0.90) * 0.8, col);
        col = draw_frame_box(px, py, tag_x, ty60, tag_x + 34.0, ty60 + 15.0, vec3<f32>(0.22, 0.88, 0.68) * 0.8, col);
        col = draw_frame_box(px, py, tag_x, ty80, tag_x + 34.0, ty80 + 15.0, vec3<f32>(0.98, 0.76, 0.24) * 0.8, col);
        col = draw_frame_box(px, py, tag_x, ty90, tag_x + 34.0, ty90 + 15.0, vec3<f32>(1.00, 0.30, 0.38) * 0.8, col);
        var tc = 0.0;
        tc = max(tc, draw_packed8(px, py, tag_x + 5.0, ty20 + 3.0, 1.4, vec4<u32>(50u | (48u << 16u), 80u, 0u, 0u)));
        tc = max(tc, draw_packed8(px, py, tag_x + 5.0, ty40 + 3.0, 1.4, vec4<u32>(52u | (48u << 16u), 80u, 0u, 0u)));
        tc = max(tc, draw_packed8(px, py, tag_x + 5.0, ty60 + 3.0, 1.4, vec4<u32>(54u | (48u << 16u), 80u, 0u, 0u)));
        tc = max(tc, draw_packed8(px, py, tag_x + 5.0, ty80 + 3.0, 1.4, vec4<u32>(56u | (48u << 16u), 80u, 0u, 0u)));
        tc = max(tc, draw_packed8(px, py, tag_x + 5.0, ty90 + 3.0, 1.4, vec4<u32>(57u | (48u << 16u), 80u, 0u, 0u)));
        col = mix(col, vec3<f32>(0.92, 0.97, 1.00), tc * 0.94);
    }

    // Framed dark-backed top telemetry plates inside bezel safe inset
    let edge_c = vec3<f32>(0.98, 0.78, 0.28) * 0.78;
    col = draw_frame_box(px, py, x0 + 4.0, y_top + 4.0, x0 + 150.0, y_top + 32.0, edge_c, col);
    col = draw_frame_box(px, py, x0 + 162.0, y_top + 4.0, x0 + 308.0, y_top + 32.0, vec3<f32>(0.16, 0.91, 0.66) * 0.75, col);
    col = draw_frame_box(px, py, x1 - 308.0, y_top + 4.0, x1 - 162.0, y_top + 32.0, vec3<f32>(0.98, 0.76, 0.24) * 0.75, col);
    col = draw_frame_box(px, py, x1 - 150.0, y_top + 4.0, x1 - 4.0, y_top + 32.0, vec3<f32>(1.00, 0.24, 0.35) * 0.85, col);
    var txt = 0.0;
    txt = max(txt, draw_packed8(px, py, x0 + 18.0, y_top + 11.0, 2.0, u_w15.label_a));
    txt = max(txt, draw_packed8(px, py, x0 + 176.0, y_top + 11.0, 2.0, u_w15.label_b));
    txt = max(txt, draw_packed8(px, py, x1 - 294.0, y_top + 11.0, 2.0, u_w15.label_c));
    txt = max(txt, draw_packed8(px, py, x1 - 136.0, y_top + 11.0, 2.0, u_w15.label_d));
    col = mix(col, vec3<f32>(0.94, 0.98, 1.00), txt * 0.96);

    // Axis frequency ticks below plot
    let y_ax = y_bot - 12.0;
    var ta = 0.0;
    ta = max(ta, draw_packed8(px, py, x0 + ch_w * 0.02, y_ax, 1.4, vec4<u32>(50u | (48u << 16u), 72u | (122u << 16u), 0u, 0u)));
    ta = max(ta, draw_packed8(px, py, x0 + ch_w * 0.23, y_ax, 1.4, vec4<u32>(49u | (48u << 16u), 48u | (32u << 16u), 0u, 0u)));
    ta = max(ta, draw_packed8(px, py, x0 + ch_w * 0.56, y_ax, 1.4, vec4<u32>(49u | (107u << 16u), 32u, 0u, 0u)));
    ta = max(ta, draw_packed8(px, py, x0 + ch_w * 0.72, y_ax, 1.4, vec4<u32>(51u | (107u << 16u), 32u, 0u, 0u)));
    ta = max(ta, draw_packed8(px, py, x0 + ch_w * 0.90, y_ax, 1.4, vec4<u32>(49u | (54u << 16u), 107u | (32u << 16u), 0u, 0u)));
    col = mix(col, vec3<f32>(0.68, 0.78, 0.88), ta * 0.82);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
