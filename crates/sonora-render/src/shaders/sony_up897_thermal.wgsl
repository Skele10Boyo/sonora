// sony-up897-thermal — Sony UP-897MD Medical Thermal Sonogram & Live 64-Band RTA Printer
// Resolution: 1536 x 512 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const SONO_ROWS: u32 = 96u;
const SONO_ROW_VEC4: u32 = 16u; // 64 bands packed 4 per vec4
const RTA_BASE: u32 = 1536u;

struct Wave16FlagshipUniform {
    params_a: vec4<f32>, // [char_contrast, scroll_rate, polarity (0=paper, 1=film), print_active]
    params_b: vec4<f32>, // [scroll_frac, write_row_norm, peak_db, avg_energy]
    aux_a: vec4<f32>,    // [time_sec, burn_heat, ready_lamp, paper_pos]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w16: Wave16FlagshipUniform;
// [0..1536): 96 rows x 16 vec4<f32> = 64-band CQT sonogram history (oldest row 0 .. newest row 95)
// [1536..1600): 64-band instantaneous RTA [env_avg, peak_avg, env_max, peak_hold]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 1000.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn pick_f32_4(v: vec4<f32>, c: u32) -> f32 {
    switch (c) {
        case 0u: { return v.x; }
        case 1u: { return v.y; }
        case 2u: { return v.z; }
        default: { return v.w; }
    }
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
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); } // V
        case 87u: { return vec2<u32>(0x15111111u, 0x111B15u); } // W
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 89u: { return vec2<u32>(0x04040A11u, 0x040404u); } // Y
        case 90u: { return vec2<u32>(0x0402011Fu, 0x1F1008u); } // Z
        case 98u: { return vec2<u32>(0x111E1010u, 0x1E1111u); } // b
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); } // k
        case 115u: { return vec2<u32>(0x100F0000u, 0x1E010Eu); } // s
        case 120u: { return vec2<u32>(0x000A1100u, 0x110A04u); } // x
        case 122u: { return vec2<u32>(0x04021F00u, 0x1F0804u); } // z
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

fn draw_frame_box(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, edge_col: vec3<f32>, plate_col: vec3<f32>, cur_col: vec3<f32>) -> vec3<f32> {
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        let on_edge = abs(px - x0) < 1.15 || abs(px - x1) < 1.15 || abs(py - y0) < 1.15 || abs(py - y1) < 1.15;
        return select(plate_col, edge_col, on_edge);
    }
    return cur_col;
}

fn pack2(a: u32, b: u32) -> u32 { return a | (b << 16u); }

fn sample_sono(row_u: u32, band_u: u32) -> f32 {
    let r_cl = min(row_u, SONO_ROWS - 1u);
    let b_cl = min(band_u, 63u);
    let v = data_buf[r_cl * SONO_ROW_VEC4 + (b_cl >> 2u)];
    return safe01(pick_f32_4(v, b_cl & 3u));
}

fn paper_hash(px: f32, py: f32) -> f32 {
    let n = sin(px * 0.43 + py * 0.19) * 43758.5453;
    return fract(n) * 0.025 - 0.0125;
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

    let contrast = clamp(u_w16.params_a.x, 0.50, 2.20);
    let film_mode = u_w16.params_a.z > 0.5;
    let scroll_frac = fract(u_w16.params_b.x);
    let burn_heat = safe01(u_w16.aux_a.y);

    // Split 66% left scrolling thermal sonogram / 34% right instantaneous 64-band RTA
    let sono_x0 = x0;
    let sono_x1 = 994.0;
    let rta_x0 = 1018.0;
    let rta_x1 = x1;

    var col = select(vec3<f32>(0.020, 0.024, 0.030), vec3<f32>(0.010, 0.016, 0.028), film_mode);

    // Subtle dark vertical gutter separator
    if (px >= sono_x1 && px < rta_x0) {
        col = vec3<f32>(0.04, 0.05, 0.07);
        if (abs(px - 1006.0) < 1.2) {
            col = select(vec3<f32>(0.36, 0.34, 0.30), vec3<f32>(0.18, 0.42, 0.58), film_mode);
        }
    }

    // LEFT 66%: Scrolling silver-halide thermal paper sonogram
    let s_hdr_bot = y0 + 26.0;
    let s_plot_y0 = s_hdr_bot + 4.0;
    let s_plot_y1 = y1 - 24.0;
    let s_plot_w = max(sono_x1 - sono_x0, 1.0);
    let s_plot_h = max(s_plot_y1 - s_plot_y0, 1.0);

    if (px >= sono_x0 && px <= sono_x1 && py >= y0 && py <= y1) {
        // Paper/film base tone across entire left sheet
        let sdx = (px - (sono_x0 + s_plot_w * 0.38)) / 260.0;
        let sheen = 0.045 * exp(-sdx * sdx);
        let paper_base = vec3<f32>(0.905, 0.882, 0.828) + sheen + paper_hash(px, py) * 0.55;
        let film_base = vec3<f32>(0.016, 0.028, 0.052) + paper_hash(px, py) * 0.25;
        col = select(paper_base, film_base, film_mode);

        // Header strip text on thermal sheet
        let ink_col = select(vec3<f32>(0.10, 0.11, 0.13), vec3<f32>(0.68, 0.90, 0.98), film_mode);
        let hdr_p0 = vec4<u32>(pack2(85u, 80u), pack2(45u, 56u), pack2(57u, 55u), pack2(77u, 68u)); // UP-897MD
        let hdr_p1 = vec4<u32>(pack2(84u, 72u), pack2(69u, 82u), pack2(77u, 65u), pack2(76u, 32u)); // THERMAL
        let hdr_p2 = vec4<u32>(pack2(83u, 79u), pack2(78u, 79u), pack2(71u, 82u), pack2(65u, 77u)); // SONOGRAM
        let ht0 = draw_packed8(px, py, sono_x0 + 18.0, y0 + 6.0, 2.0, hdr_p0);
        let ht1 = draw_packed8(px, py, sono_x0 + 140.0, y0 + 6.0, 2.0, hdr_p1);
        let ht2 = draw_packed8(px, py, sono_x0 + 250.0, y0 + 6.0, 2.0, hdr_p2);
        col = mix(col, ink_col, max(ht0, max(ht1, ht2)) * 0.92);

        // Subtle millimeter rule divider under header
        if (abs(py - s_hdr_bot) < 0.9) {
            col = mix(col, ink_col, 0.65);
        }

        // Sonogram plot area (scrolls continuously upward: bottom = newest burn line)
        let inner_x0 = sono_x0 + 18.0;
        let inner_x1 = sono_x1 - 18.0;
        let inner_w = max(inner_x1 - inner_x0, 1.0);

        // Margin millimeter ruler ticks
        if (py >= s_plot_y0 && py <= s_plot_y1) {
            let mm_phase = fract((s_plot_y1 - py) / 14.0 + scroll_frac * 0.32);
            let major = fract((s_plot_y1 - py) / 70.0 + scroll_frac * 0.064) < 0.032;
            let tick_w = select(6.0, 12.0, major);
            if (mm_phase < 0.14 && (px < inner_x0 && px >= inner_x0 - tick_w || px > inner_x1 && px <= inner_x1 + tick_w)) {
                col = mix(col, ink_col, select(0.45, 0.80, major));
            }
        }

        if (px >= inner_x0 && px <= inner_x1 && py >= s_plot_y0 && py <= s_plot_y1) {
            let u_b = clamp((px - inner_x0) / inner_w, 0.0, 1.0);
            let v_up = clamp((s_plot_y1 - py) / s_plot_h, 0.0, 1.0); // 0=bottom(newest), 1=top(oldest)

            // Smooth bilinear lookup across 64 CQT bands x 96 scrolling rows
            let b_f = u_b * 63.0;
            let b0 = u32(floor(b_f));
            let b1 = min(b0 + 1u, 63u);
            let bt = fract(b_f);

            let row_f = (1.0 - v_up) * f32(SONO_ROWS - 1u) - scroll_frac * 0.5;
            let row_cl = clamp(row_f, 0.0, f32(SONO_ROWS - 1u));
            let r0 = u32(floor(row_cl));
            let r1 = min(r0 + 1u, SONO_ROWS - 1u);
            let rt = fract(row_cl);

            let s00 = sample_sono(r0, b0);
            let s10 = sample_sono(r0, b1);
            let s01 = sample_sono(r1, b0);
            let s11 = sample_sono(r1, b1);
            let raw_e = mix(mix(s00, s10, bt), mix(s01, s11, bt), rt);

            // Calibrated thermal dot-matrix density curve
            let density = clamp(pow(max(raw_e, 0.0001), 0.78) * contrast * 1.18, 0.0, 1.0);
            let scan_rib = 0.94 + 0.06 * sin(py * 1.9);

            // Paper burn: warm ivory -> cool slate-sepia -> glossy carbon-black char
            let char_mid = vec3<f32>(0.34, 0.35, 0.38);
            let char_dark = vec3<f32>(0.028, 0.032, 0.042);
            let burn_paper = select(
                mix(paper_base, char_mid, smoothstep(0.06, 0.52, density)),
                mix(char_mid, char_dark, smoothstep(0.50, 0.96, density)),
                density > 0.50,
            ) * scan_rib;

            // Dark radiology film polarity: deep indigo -> steel cyan -> glowing bone-white
            let film_mid = vec3<f32>(0.18, 0.62, 0.80);
            let film_hot = vec3<f32>(1.18, 1.24, 1.32);
            let burn_film = select(
                mix(film_base, film_mid, smoothstep(0.05, 0.58, density)),
                mix(film_mid, film_hot, smoothstep(0.56, 0.98, density)),
                density > 0.56,
            );
            col = select(burn_paper, burn_film, film_mode);

            // Subtle calibrated frequency & time cross-grid
            let grid_x = abs(fract(u_b * 6.0) - 0.5);
            let grid_y = abs(fract(v_up * 5.0 - scroll_frac * 0.06) - 0.5);
            if (grid_x > 0.492 || grid_y > 0.490) {
                col = mix(col, select(vec3<f32>(0.42, 0.40, 0.36), vec3<f32>(0.16, 0.46, 0.62), film_mode), 0.24);
            }

            // Glowing live thermal printhead burn strip along bottom edge
            let d_head = s_plot_y1 - py;
            if (d_head < 6.0) {
                let glow_h = exp(-d_head * 0.62) * (0.28 + 0.72 * raw_e + 0.35 * burn_heat);
                let head_col = select(vec3<f32>(1.05, 0.52, 0.14), vec3<f32>(0.24, 0.95, 1.15), film_mode);
                col += head_col * glow_h * 0.65;
            }
        }

        // Bottom Hz legend on thermal sheet
        let fy = y1 - 16.0;
        let lbl_c = ink_col * 0.90;
        var ft = 0.0;
        ft = max(ft, draw_packed8(px, py, inner_x0 + inner_w * 0.01, fy, 1.6, vec4<u32>(pack2(51u, 50u), pack2(72u, 122u), pack2(32u, 32u), pack2(32u, 32u))));
        ft = max(ft, draw_packed8(px, py, inner_x0 + inner_w * 0.21, fy, 1.6, vec4<u32>(pack2(49u, 50u), pack2(53u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
        ft = max(ft, draw_packed8(px, py, inner_x0 + inner_w * 0.43, fy, 1.6, vec4<u32>(pack2(53u, 48u), pack2(48u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
        ft = max(ft, draw_packed8(px, py, inner_x0 + inner_w * 0.64, fy, 1.6, vec4<u32>(pack2(50u, 107u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
        ft = max(ft, draw_packed8(px, py, inner_x0 + inner_w * 0.84, fy, 1.6, vec4<u32>(pack2(56u, 107u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
        ft = max(ft, draw_packed8(px, py, inner_x0 + inner_w * 0.93, fy, 1.6, vec4<u32>(pack2(49u, 54u), pack2(107u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
        col = mix(col, lbl_c, ft);
    }

    // RIGHT 34%: Calibrated status matrix + 64-band live RTA bargraph + peak-hold pips
    if (px >= rta_x0 && px <= rta_x1 && py >= y0 && py <= y1) {
        let panel_bg = select(vec3<f32>(0.022, 0.028, 0.036), vec3<f32>(0.012, 0.020, 0.036), film_mode);
        col = panel_bg;
        let accent = select(vec3<f32>(0.24, 0.94, 0.62), vec3<f32>(0.34, 0.88, 1.00), film_mode);
        let amber = vec3<f32>(1.00, 0.66, 0.16);

        // Four framed telemetry badges in 2x2 grid at top
        let bw = (rta_x1 - rta_x0 - 12.0) * 0.5;
        let bh = 30.0;
        for (var bi_box: u32 = 0u; bi_box < 4u; bi_box = bi_box + 1u) {
            let cx_i = bi_box & 1u;
            let ry_i = bi_box >> 1u;
            let bx0 = rta_x0 + f32(cx_i) * (bw + 12.0);
            let by0 = y0 + f32(ry_i) * (bh + 8.0);
            let e_col = select(accent * 0.72, amber * 0.78, bi_box == 2u);
            col = draw_frame_box(px, py, bx0, by0, bx0 + bw, by0 + bh, e_col, vec3<f32>(0.010, 0.016, 0.024), col);
            var lbl = u_w16.label_a;
            switch (bi_box) {
                case 0u: { lbl = u_w16.label_a; }
                case 1u: { lbl = u_w16.label_b; }
                case 2u: { lbl = u_w16.label_c; }
                default: { lbl = u_w16.label_d; }
            }
            let txt = draw_packed8(px, py, bx0 + 14.0, by0 + 8.0, 2.0, lbl);
            col = mix(col, vec3<f32>(0.90, 0.96, 0.98), txt * 0.96);
        }

        // RTA plot box (strictly <= 0.84 vertical headroom)
        let plot_x0 = rta_x0 + 48.0;
        let plot_x1 = rta_x1 - 6.0;
        let plot_y0 = y0 + 84.0;
        let plot_y1 = y1 - 24.0;
        let plot_w = max(plot_x1 - plot_x0, 1.0);
        let plot_h = max(plot_y1 - plot_y0, 1.0);

        // Calibrated dB axis ticks (0, -12, -24, -36, -48 dB)
        for (var gi: u32 = 0u; gi < 5u; gi = gi + 1u) {
            let gy = plot_y1 - plot_h * (f32(4u - gi) * 0.25 * 0.84);
            if (px >= plot_x0 && px <= plot_x1 && abs(py - gy) < 0.7) {
                col += accent * 0.16;
            }
            var d_p = vec4<u32>(pack2(32u, 48u), pack2(100u, 66u), pack2(32u, 32u), pack2(32u, 32u));
            switch (gi) {
                case 0u: { d_p = vec4<u32>(pack2(32u, 48u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u)); }
                case 1u: { d_p = vec4<u32>(pack2(45u, 49u), pack2(50u, 32u), pack2(32u, 32u), pack2(32u, 32u)); }
                case 2u: { d_p = vec4<u32>(pack2(45u, 50u), pack2(52u, 32u), pack2(32u, 32u), pack2(32u, 32u)); }
                case 3u: { d_p = vec4<u32>(pack2(45u, 51u), pack2(54u, 32u), pack2(32u, 32u), pack2(32u, 32u)); }
                default: { d_p = vec4<u32>(pack2(45u, 52u), pack2(56u, 32u), pack2(32u, 32u), pack2(32u, 32u)); }
            }
            let dt_m = draw_packed8(px, py, rta_x0 + 4.0, gy - 5.0, 1.45, d_p);
            col = mix(col, vec3<f32>(0.72, 0.84, 0.88), dt_m * 0.88);
        }

        if (px >= plot_x0 && px <= plot_x1 && py >= plot_y0 && py <= plot_y1) {
            let u_r = clamp((px - plot_x0) / plot_w, 0.0, 1.0);
            let b_pos = u_r * 64.0;
            let bi = u32(clamp(floor(b_pos), 0.0, 63.0));
            let lx = fract(b_pos);
            let bar_m = smoothstep(0.10, 0.22, lx) * (1.0 - smoothstep(0.78, 0.90, lx));

            let rv = data_buf[RTA_BASE + bi];
            let env_v = safe01(rv.x) * 0.84;
            let pk_v = safe01(rv.y) * 0.84;
            let v_up = (plot_y1 - py) / plot_h;

            if (v_up <= env_v && bar_m > 0.01) {
                let seg_m = smoothstep(0.10, 0.26, fract(v_up * 26.0));
                let hot_t = smoothstep(0.56, 0.82, v_up);
                let b_col = mix(accent, amber, hot_t);
                col += b_col * bar_m * (0.48 + 0.68 * seg_m);
            }
            if (pk_v > 0.02 && abs(v_up - pk_v) < 0.014 && bar_m > 0.01) {
                col += mix(amber, vec3<f32>(1.0), 0.55) * bar_m * 1.45;
            }
        }

        // Right RTA Hz footer
        let fy_r = y1 - 16.0;
        var fr = 0.0;
        fr = max(fr, draw_packed8(px, py, plot_x0 + 2.0, fy_r, 1.4, vec4<u32>(pack2(51u, 50u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
        fr = max(fr, draw_packed8(px, py, plot_x0 + plot_w * 0.31, fy_r, 1.4, vec4<u32>(pack2(53u, 48u), pack2(48u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
        fr = max(fr, draw_packed8(px, py, plot_x0 + plot_w * 0.60, fy_r, 1.4, vec4<u32>(pack2(50u, 107u), pack2(32u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
        fr = max(fr, draw_packed8(px, py, plot_x0 + plot_w * 0.85, fy_r, 1.4, vec4<u32>(pack2(49u, 54u), pack2(107u, 32u), pack2(32u, 32u), pack2(32u, 32u))));
        col = mix(col, vec3<f32>(0.76, 0.88, 0.90), fr * 0.88);
    }

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
