// klark-dn60-rt60 — Klark Teknik DN60 30-Band ISO 1/3-Octave Ruby LED Matrix & RT60 Decay Audit
// Resolution: 1536 x 512 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const ISO_BANDS: u32 = 30u;
const LED_ROWS: f32 = 26.0;

struct Wave16FlagshipUniform {
    params_a: vec4<f32>, // [ballistics_mode (0..2), scale_db_div (1 or 2), weighting (0=flat,1=A), rt60_on]
    params_b: vec4<f32>, // [time_sec, overall_db, avg_rt60_s, peak_hold_on]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w16: Wave16FlagshipUniform;
// [0..30): ISO 1/3-octave [live_env, peak_env, mem_ref_env, rt60_norm (0..1 -> 0.2..3.0s)]
// [30]: overall A/LINEAR bar [live_env, peak_env, mem_ref_env, rt60_norm]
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
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); }
        case 87u: { return vec2<u32>(0x15111111u, 0x111B15u); }
        case 98u: { return vec2<u32>(0x111E1010u, 0x1E1111u); }
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); }
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); }
        case 115u: { return vec2<u32>(0x100F0000u, 0x1E010Eu); }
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
        let plate = mix(cur_col * 0.25, vec3<f32>(0.022, 0.004, 0.006), 0.90);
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

    let scale_div = u_w16.params_a.y;
    let c_ruby = vec3<f32>(1.04, 0.14, 0.12);
    let c_amber = vec3<f32>(1.08, 0.44, 0.10);
    let c_gold = vec3<f32>(1.15, 0.84, 0.18);
    let c_mem = vec3<f32>(0.88, 0.36, 0.26);

    // Deep optical ruby acrylic contrast filter backdrop
    var col = vec3<f32>(0.032, 0.005, 0.009);

    // Top 4 telemetry badges inside bezel safe inset
    let b_gap = 14.0;
    let bw = (x1 - x0 - b_gap * 3.0) * 0.25;
    for (var bi: u32 = 0u; bi < 4u; bi = bi + 1u) {
        let bx0 = x0 + f32(bi) * (bw + b_gap);
        let e_c = select(c_ruby * 0.78, c_gold * 0.84, bi == 2u || bi == 3u);
        col = draw_frame_box(px, py, bx0, y0, bx0 + bw, y0 + 28.0, e_c, col);
        var lbl = u_w16.label_a;
        switch (bi) {
            case 0u: { lbl = u_w16.label_a; }
            case 1u: { lbl = u_w16.label_b; }
            case 2u: { lbl = u_w16.label_c; }
            default: { lbl = u_w16.label_d; }
        }
        let tm = draw_packed8(px, py, bx0 + 20.0, y0 + 7.0, 2.0, lbl);
        col = mix(col, vec3<f32>(1.00, 0.90, 0.80), tm * 0.96);
    }

    // Main matrix layout: left dB scale | 30 ISO 1/3-oct columns | gap | OVERALL bar | right RT60 scale
    let m_x0 = x0 + 48.0;
    let m_x1 = 1344.0;
    let ov_x0 = 1384.0;
    let ov_x1 = 1436.0;
    let m_y0 = y0 + 46.0;
    let m_y1 = y1 - 28.0;
    let m_w = max(m_x1 - m_x0, 1.0);
    let m_h = max(m_y1 - m_y0, 1.0);

    // Subtle horizontal optical acrylic graticules + left dB & right RT60 labels
    for (var gi: u32 = 0u; gi < 5u; gi = gi + 1u) {
        let gy = m_y1 - m_h * (f32(gi) * 0.25 * 0.84);
        if (px >= m_x0 && px <= ov_x1 && abs(py - gy) < 0.7) {
            col += vec3<f32>(0.42, 0.08, 0.08) * 0.35;
        }
        let db_val = select(i32(gi) * 6 - 12, i32(gi) * 12 - 24, scale_div > 1.5);
        var p_db = vec4<u32>(pack2(48u, 32u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u));
        if (db_val == -24) { p_db = vec4<u32>(pack2(45u, 50u), pack2(52u, 32u), pack2(32u, 32u), pack2(32u, 32u)); }
        else if (db_val == -12) { p_db = vec4<u32>(pack2(45u, 49u), pack2(50u, 32u), pack2(32u, 32u), pack2(32u, 32u)); }
        else if (db_val == -6) { p_db = vec4<u32>(pack2(45u, 54u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u)); }
        else if (db_val == 6) { p_db = vec4<u32>(pack2(43u, 54u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u)); }
        else if (db_val == 12) { p_db = vec4<u32>(pack2(43u, 49u), pack2(50u, 32u), pack2(32u, 32u), pack2(32u, 32u)); }
        else if (db_val == 24) { p_db = vec4<u32>(pack2(43u, 50u), pack2(52u, 32u), pack2(32u, 32u), pack2(32u, 32u)); }
        col = mix(col, vec3<f32>(0.96, 0.72, 0.62), draw_packed8(px, py, x0 + 2.0, gy - 5.0, 1.45, p_db) * 0.88);

        var p_rt = vec4<u32>(pack2(48u, 46u), pack2(50u, 115u), pack2(32u, 32u), pack2(32u, 32u));
        switch (gi) {
            case 0u: { p_rt = vec4<u32>(pack2(48u, 46u), pack2(50u, 115u), pack2(32u, 32u), pack2(32u, 32u)); }
            case 1u: { p_rt = vec4<u32>(pack2(48u, 46u), pack2(57u, 115u), pack2(32u, 32u), pack2(32u, 32u)); }
            case 2u: { p_rt = vec4<u32>(pack2(49u, 46u), pack2(54u, 115u), pack2(32u, 32u), pack2(32u, 32u)); }
            case 3u: { p_rt = vec4<u32>(pack2(50u, 46u), pack2(51u, 115u), pack2(32u, 32u), pack2(32u, 32u)); }
            default: { p_rt = vec4<u32>(pack2(51u, 46u), pack2(48u, 115u), pack2(32u, 32u), pack2(32u, 32u)); }
        }
        col = mix(col, c_gold * 0.90, draw_packed8(px, py, ov_x1 + 10.0, gy - 5.0, 1.45, p_rt) * 0.88);
    }

    // Discrete rectangular LED matrix helper for 30 ISO columns + 1 isolated OVERALL column
    let is_iso = px >= m_x0 && px <= m_x1 && py >= m_y0 && py <= m_y1;
    let is_ov = px >= ov_x0 && px <= ov_x1 && py >= m_y0 && py <= m_y1;
    if (is_iso || is_ov) {
        let v_up = (m_y1 - py) / m_h;
        let row_f = v_up * LED_ROWS / 0.84;
        let row_y = fract(row_f);
        let die_y = smoothstep(0.14, 0.24, row_y) * (1.0 - smoothstep(0.76, 0.86, row_y));

        var col_idx: u32 = 30u;
        var die_x = 0.0;
        if (is_iso) {
            let b_pos = clamp((px - m_x0) / m_w, 0.0, 0.9999) * f32(ISO_BANDS);
            col_idx = u32(floor(b_pos));
            let lx = fract(b_pos);
            die_x = smoothstep(0.12, 0.22, lx) * (1.0 - smoothstep(0.78, 0.88, lx));
        } else {
            let lx = (px - ov_x0) / max(ov_x1 - ov_x0, 1.0);
            die_x = smoothstep(0.14, 0.24, lx) * (1.0 - smoothstep(0.76, 0.86, lx));
        }
        let die_m = die_x * die_y;

        let dv = data_buf[col_idx];
        let live_e = safe01(dv.x) * 0.84;
        let pk_e = safe01(dv.y) * 0.84;
        let mem_e = safe01(dv.z) * 0.84;
        let rt60_n = safe01(dv.w) * 0.84;

        // Dim unlit LED die grid behind ruby optical acrylic
        if (v_up <= 0.84) {
            col += vec3<f32>(0.09, 0.015, 0.016) * die_m;
            // Stored reference memory shadow bars
            if (v_up <= mem_e) {
                col += c_mem * die_m * 0.22;
            }
            // Live discrete LED dies (crimson bottom -> ruby-amber mid -> bright coral top)
            if (v_up <= live_e) {
                let d_col = mix(c_ruby, c_amber, smoothstep(0.32, 0.80, v_up / 0.84));
                col += d_col * die_m * 1.18;
            }
            // Peak-hold bright crimson-white LED die
            if (pk_e > 0.02 && abs(v_up - pk_e) < 0.018) {
                col += mix(c_amber, vec3<f32>(1.0), 0.42) * die_m * 1.55;
            }
        }
        // Golden RT60 reverberation decay-time pip overlay (0.2s..3.0s)
        if (rt60_n > 0.02 && abs(v_up - rt60_n) < 0.015 && die_x > 0.1) {
            col += c_gold * die_x * 1.65;
        }
    }

    // Frequency & OVERALL footer inside bezel safe inset
    let fy = y1 - 18.0;
    var fl = 0.0;
    fl = max(fl, draw_packed8(px, py, m_x0 + m_w * 0.01, fy, 1.5, vec4<u32>(pack2(50u, 53u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, m_x0 + m_w * 0.17, fy, 1.5, vec4<u32>(pack2(56u, 48u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, m_x0 + m_w * 0.34, fy, 1.5, vec4<u32>(pack2(50u, 53u), pack2(48u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, m_x0 + m_w * 0.54, fy, 1.5, vec4<u32>(pack2(49u, 107u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, m_x0 + m_w * 0.74, fy, 1.5, vec4<u32>(pack2(52u, 107u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, m_x0 + m_w * 0.92, fy, 1.5, vec4<u32>(pack2(50u, 48u), pack2(107u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, ov_x0 + 2.0, fy, 1.4, vec4<u32>(pack2(65u, 47u), pack2(76u, 73u), pack2(78u, 32u), pack2(32u, 32u))));
    col = mix(col, vec3<f32>(0.98, 0.74, 0.62), fl * 0.90);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
