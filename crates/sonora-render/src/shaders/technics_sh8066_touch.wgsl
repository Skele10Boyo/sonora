// technics-sh8066-touch — Dual-Phosphor 24-Band RTA & 12x13 Direct-Touch Coordinate EQ Matrix
// Resolution: 1536 x 512 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const SPEC_BANDS: u32 = 24u;
const TOUCH_COLS: u32 = 12u;
const TOUCH_ROWS: u32 = 13u;

struct Wave16FlagshipUniform {
    params_a: vec4<f32>, // [curve_preset (0..3), eq_blend (0..1), dyn_window_db (20/30/45), display_mode]
    params_b: vec4<f32>, // [time_sec, eq_plus_peak_db, avg_energy, tilt_db]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w16: Wave16FlagshipUniform;
// [0..24): [env_db_norm, peak_db_norm, eq_plus_norm, band_energy]
// [24..36): [touch_band_energy, node_db_norm (0=-12dB, 0.5=0dB, 1=+12dB), peak_norm, aux]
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
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); }
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); }
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); }
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); }
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); }
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); }
        case 87u: { return vec2<u32>(0x15111111u, 0x111B15u); }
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
        let plate = mix(cur_col * 0.20, vec3<f32>(0.008, 0.012, 0.020), 0.90);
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

    let eq_blend = clamp(u_w16.params_a.y, 0.0, 1.0);
    let c_aqua = vec3<f32>(0.12, 0.94, 0.88);
    let c_coral = vec3<f32>(1.00, 0.42, 0.20);
    let c_gold = vec3<f32>(1.00, 0.84, 0.36);

    var col = vec3<f32>(0.008, 0.011, 0.018);

    // Physical center mullion aligns around x=826 (54% left / 46% right) with 84px safe gutter
    let left_x0 = x0;
    let left_x1 = 796.0;
    let right_x0 = 880.0;
    let right_x1 = x1;

    // LEFT 54%: 24-band dual-phosphor FL real-time spectrum analyzer + continuous peak-envelope trace
    let l_bw = (left_x1 - left_x0 - 12.0) * 0.5;
    col = draw_frame_box(px, py, left_x0, y0, left_x0 + l_bw, y0 + 28.0, c_aqua * 0.75, col);
    col = mix(col, vec3<f32>(0.90, 0.98, 1.00), draw_packed8(px, py, left_x0 + 18.0, y0 + 7.0, 1.9, u_w16.label_a) * 0.96);
    col = draw_frame_box(px, py, left_x0 + l_bw + 12.0, y0, left_x1, y0 + 28.0, c_coral * 0.75, col);
    col = mix(col, vec3<f32>(1.00, 0.92, 0.84), draw_packed8(px, py, left_x0 + l_bw + 30.0, y0 + 7.0, 1.9, u_w16.label_b) * 0.96);

    let sp_y0 = y0 + 44.0;
    let sp_y1 = y1 - 28.0;
    let sp_w = max(left_x1 - left_x0, 1.0);
    let sp_h = max(sp_y1 - sp_y0, 1.0);

    if (px >= left_x0 && px <= left_x1 && py >= sp_y0 && py <= sp_y1) {
        for (var gi: u32 = 1u; gi <= 4u; gi = gi + 1u) {
            let gy = sp_y1 - sp_h * (f32(gi) * 0.25 * 0.84);
            if (abs(py - gy) < 0.7) {
                col += c_aqua * 0.14;
            }
        }
        let u_s = clamp((px - left_x0) / sp_w, 0.0, 1.0);
        let b_pos = u_s * f32(SPEC_BANDS);
        let bi = u32(clamp(floor(b_pos), 0.0, f32(SPEC_BANDS - 1u)));
        let lx = fract(b_pos);
        let bar_m = smoothstep(0.10, 0.20, lx) * (1.0 - smoothstep(0.80, 0.90, lx));
        let bv = data_buf[bi];
        let v_up = (sp_y1 - py) / sp_h;
        let spec_h = safe01(bv.x) * 0.84;
        let pk_h = safe01(bv.y) * 0.84;
        let eqp_h = safe01(bv.z) * 0.84;

        let mix_h = mix(spec_h, 0.55 * spec_h + 0.45 * eqp_h, eq_blend);
        if (v_up <= mix_h && bar_m > 0.01) {
            let seg_m = smoothstep(0.10, 0.26, fract(v_up * 22.0));
            let b_col = mix(c_aqua, c_coral, smoothstep(0.46, 0.82, v_up));
            col += b_col * bar_m * (0.50 + 0.72 * seg_m);
        }
        // Continuous interpolated peak-envelope trace
        let bf = clamp(u_s * f32(SPEC_BANDS - 1u), 0.0, f32(SPEC_BANDS - 1u));
        let bi0 = u32(floor(bf));
        let bi1 = min(bi0 + 1u, SPEC_BANDS - 1u);
        let bt = fract(bf);
        let env_y = mix(safe01(data_buf[bi0].y), safe01(data_buf[bi1].y), bt) * 0.84;
        let d_env = abs(v_up - env_y);
        if (d_env < 0.025) {
            col += mix(c_coral, vec3<f32>(1.0), 0.45) * exp(-d_env * 105.0) * 1.45;
        }
        // EQ-PLUS blended response overlay spline
        let eq_y = mix(safe01(data_buf[bi0].z), safe01(data_buf[bi1].z), bt) * 0.84;
        let d_eq = abs(v_up - eq_y);
        if (d_eq < 0.022 && eq_blend > 0.04) {
            col += c_gold * eq_blend * exp(-d_eq * 110.0) * 1.25;
        }
        // Floating peak segment pip
        if (pk_h > 0.02 && abs(v_up - pk_h) < 0.014 && bar_m > 0.01) {
            col += vec3<f32>(1.0, 0.90, 0.65) * bar_m * 1.2;
        }
    }

    // Left Hz footer
    let fy = y1 - 18.0;
    var fl = 0.0;
    fl = max(fl, draw_packed8(px, py, left_x0 + sp_w * 0.02, fy, 1.5, vec4<u32>(pack2(50u, 53u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, left_x0 + sp_w * 0.24, fy, 1.5, vec4<u32>(pack2(49u, 50u), pack2(53u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, left_x0 + sp_w * 0.46, fy, 1.5, vec4<u32>(pack2(53u, 48u), pack2(48u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, left_x0 + sp_w * 0.68, fy, 1.5, vec4<u32>(pack2(50u, 107u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fl = max(fl, draw_packed8(px, py, left_x0 + sp_w * 0.88, fy, 1.5, vec4<u32>(pack2(49u, 54u), pack2(107u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    col = mix(col, c_aqua * 0.86, fl * 0.90);

    // RIGHT 46%: Illuminated 12 x 13 coordinate DIRECT EQ LEVEL CONTROL touch matrix
    let r_bw = (right_x1 - right_x0 - 12.0) * 0.5;
    col = draw_frame_box(px, py, right_x0, y0, right_x0 + r_bw, y0 + 28.0, c_aqua * 0.72, col);
    col = mix(col, vec3<f32>(0.90, 0.98, 1.00), draw_packed8(px, py, right_x0 + 18.0, y0 + 7.0, 1.9, u_w16.label_c) * 0.96);
    col = draw_frame_box(px, py, right_x0 + r_bw + 12.0, y0, right_x1, y0 + 28.0, c_gold * 0.75, col);
    col = mix(col, vec3<f32>(1.00, 0.94, 0.78), draw_packed8(px, py, right_x0 + r_bw + 30.0, y0 + 7.0, 1.9, u_w16.label_d) * 0.96);

    let g_x0 = right_x0 + 36.0;
    let g_x1 = right_x1 - 4.0;
    let g_y0 = sp_y0 + 8.0;
    let g_y1 = sp_y1 - 8.0;
    let g_w = max(g_x1 - g_x0, 1.0);
    let g_h = max(g_y1 - g_y0, 1.0);

    // +12 / 0 / -12 dB row labels
    let dp1 = draw_packed8(px, py, right_x0 + 2.0, g_y0 + 4.0, 1.4, vec4<u32>(pack2(43u, 49u), pack2(50u, 32u), pack2(32u, 32u), pack2(32u, 32u)));
    let dp0 = draw_packed8(px, py, right_x0 + 12.0, 0.5 * (g_y0 + g_y1) - 5.0, 1.4, vec4<u32>(pack2(48u, 32u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u)));
    let dpm = draw_packed8(px, py, right_x0 + 2.0, g_y1 - 14.0, 1.4, vec4<u32>(pack2(45u, 49u), pack2(50u, 32u), pack2(32u, 32u), pack2(32u, 32u)));
    col = mix(col, vec3<f32>(0.76, 0.88, 0.94), max(dp1, max(dp0, dpm)) * 0.88);

    if (px >= g_x0 && px <= g_x1 && py >= g_y0 && py <= g_y1) {
        let u_g = clamp((px - g_x0) / g_w, 0.0, 1.0);
        let v_g = clamp((g_y1 - py) / g_h, 0.0, 1.0); // 0=-12dB row 0, 1=+12dB row 12
        let col_f = u_g * f32(TOUCH_COLS);
        let row_f = v_g * f32(TOUCH_ROWS);
        let ci = u32(clamp(floor(col_f), 0.0, f32(TOUCH_COLS - 1u)));
        let ri = u32(clamp(floor(row_f), 0.0, f32(TOUCH_ROWS - 1u)));
        let cell_x = fract(col_f);
        let cell_y = fract(row_f);
        let cell_mask = smoothstep(0.08, 0.16, cell_x) * (1.0 - smoothstep(0.84, 0.92, cell_x))
                      * smoothstep(0.12, 0.22, cell_y) * (1.0 - smoothstep(0.78, 0.88, cell_y));

        let tv = data_buf[24u + ci];
        let band_e = safe01(tv.x);
        let node_n = safe01(tv.y);
        let active_ri = u32(clamp(round(node_n * f32(TOUCH_ROWS - 1u)), 0.0, f32(TOUCH_ROWS - 1u)));

        // Subtle recessed membrane pad background + 0 dB center horizon rule
        col += vec3<f32>(0.016, 0.026, 0.036) * cell_mask;
        if (ri == 6u) {
            col += c_aqua * 0.16 * cell_mask;
        }
        // Live spectral band energy underglow rising inside each column
        let row_norm = f32(ri) / f32(TOUCH_ROWS - 1u);
        if (row_norm <= band_e * 0.88) {
            let under_col = mix(c_aqua, c_coral, row_norm);
            col += under_col * cell_mask * (0.20 + 0.34 * band_e);
        }
        // Illuminated stepped curve node & connecting vertical fill to 0 dB line
        let lo_r = min(ri, 6u);
        let hi_r = max(ri, 6u);
        let between_0 = (active_ri >= 6u && ri >= 6u && ri <= active_ri) || (active_ri < 6u && ri <= 6u && ri >= active_ri);
        if (between_0 && ri != active_ri) {
            col += c_coral * 0.28 * cell_mask;
        }
        if (ri == active_ri) {
            col += mix(c_coral, c_gold, 0.45) * cell_mask * 1.48;
            let _unused = lo_r + hi_r;
        }
    }

    // Touch matrix Hz footer
    var fr = 0.0;
    fr = max(fr, draw_packed8(px, py, g_x0 + 2.0, fy, 1.5, vec4<u32>(pack2(50u, 53u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fr = max(fr, draw_packed8(px, py, g_x0 + g_w * 0.25, fy, 1.5, vec4<u32>(pack2(49u, 54u), pack2(48u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fr = max(fr, draw_packed8(px, py, g_x0 + g_w * 0.50, fy, 1.5, vec4<u32>(pack2(49u, 107u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fr = max(fr, draw_packed8(px, py, g_x0 + g_w * 0.72, fy, 1.5, vec4<u32>(pack2(52u, 107u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    fr = max(fr, draw_packed8(px, py, g_x0 + g_w * 0.87, fy, 1.5, vec4<u32>(pack2(49u, 54u), pack2(107u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
    col = mix(col, c_gold * 0.86, fr * 0.90);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
