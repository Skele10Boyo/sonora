// ndsp-overtones — Fundamental f0 & 16-Harmonic Partial Series (1f0..16f0) Comb Console
// Resolution: 1280 x 512 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const FINE_BINS: u32 = 256u;
const HARM_COUNT: u32 = 16u;

struct NdspWave15Uniform {
    params_a: vec4<f32>, // [cursor_n, sensitivity, comb_glow, mode_flag]
    params_b: vec4<f32>, // [f0_hz, even_pct, odd_pct, thd_pct]
    aux_a: vec4<f32>,    // [avg_energy, lock_conf, 0, 0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // F0 HZ
    label_b: vec4<u32>,  // NOTE+CENTS
    label_c: vec4<u32>,  // EVEN/ODD
    label_d: vec4<u32>,  // THD
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w15: NdspWave15Uniform;
// [0..256): 256-pt fine log spectrum [mag, peak, 0, 0]
// [256..272): 16 integer harmonics H1..H16 [amp, log_u_pos, is_even, hz]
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
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 78u: { return vec2<u32>(0x13151911u, 0x111111u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); } // V
        case 99u: { return vec2<u32>(0x10100F00u, 0x0F1010u); } // c
        case 102u: { return vec2<u32>(0x1E080402u, 0x080808u); } // f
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
        let plate = mix(cur_col * 0.14, vec3<f32>(0.007, 0.013, 0.020), 0.92);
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

    let cursor_n = u32(clamp(round(u_w15.params_a.x), 1.0, 16.0));
    let comb_glow = clamp(u_w15.params_a.z, 0.45, 1.80);
    let even_pct = safe01(u_w15.params_b.y / 100.0);
    let odd_pct = safe01(u_w15.params_b.z / 100.0);

    let c_fund = vec3<f32>(0.90, 1.00, 0.95);
    let c_even = vec3<f32>(0.133, 0.941, 0.784); // #22f0c8 emerald-cyan
    let c_odd = vec3<f32>(1.000, 0.722, 0.220);  // #ffb838 amber-gold

    // Dark optical metrology glass backdrop
    let v_all = clamp((py - y_top) / max(y_bot - y_top, 1.0), 0.0, 1.0);
    var col = mix(vec3<f32>(0.010, 0.017, 0.024), vec3<f32>(0.005, 0.009, 0.014), v_all);

    // Left 74%: fine log spectrum + 16 integer harmonic pillars [x0 .. spec_x1]
    let spec_x1 = 928.0;
    let spec_w = max(spec_x1 - x0, 1.0);
    let y_plot_top = y_top + 40.0;
    let y_plot_bot = y_bot - 18.0;
    let plot_h = max(y_plot_bot - y_plot_top, 1.0);

    if (px >= x0 && px <= spec_x1 && py >= y_plot_top && py <= y_plot_bot) {
        // Subtle log frequency & dB graticules
        for (var gi: u32 = 1u; gi <= 4u; gi = gi + 1u) {
            let gy = y_plot_bot - plot_h * (f32(gi) * 0.20 * 0.84);
            if (abs(py - gy) < 0.65) { col += vec3<f32>(0.14, 0.24, 0.30) * 0.32; }
        }
        let u_s = (px - x0) / spec_w;
        let gx = abs(fract(u_s * 10.0) - 0.5) * (spec_w / 10.0);
        if (gx < 0.65) { col += vec3<f32>(0.12, 0.20, 0.26) * 0.28; }

        // 256-point linearly-interpolated fine log spectrum
        let b_pos = u_s * f32(FINE_BINS - 1u);
        let b0 = u32(clamp(floor(b_pos), 0.0, f32(FINE_BINS - 1u)));
        let b1 = min(b0 + 1u, FINE_BINS - 1u);
        let bt = fract(b_pos);
        let mag = mix(safe01(data_buf[b0].x), safe01(data_buf[b1].x), bt) * 0.82;
        let pk = mix(safe01(data_buf[b0].y), safe01(data_buf[b1].y), bt) * 0.82;

        let v_up = (y_plot_bot - py) / plot_h;
        if (v_up <= mag) {
            let grad = mix(vec3<f32>(0.02, 0.08, 0.14), vec3<f32>(0.09, 0.32, 0.42), v_up / max(mag, 0.05));
            col += grad * 0.92;
        }
        let d_mag = abs(v_up - mag);
        if (d_mag < 0.018) {
            col += vec3<f32>(0.42, 0.82, 0.96) * exp(-d_mag * 180.0) * 0.95;
        }
        let d_pk = abs(v_up - pk);
        if (d_pk < 0.012) {
            col += vec3<f32>(0.24, 0.52, 0.62) * exp(-d_pk * 220.0) * 0.50;
        }

        // 16 integer-multiple harmonic comb pillars at n * f0 (n = 1..16)
        for (var hi: u32 = 0u; hi < HARM_COUNT; hi = hi + 1u) {
            let hrec = data_buf[256u + hi];
            let h_amp = clamp(safe01(hrec.x) * 0.84, 0.03, 0.84);
            let h_u = hrec.y;
            if (h_u >= 0.0 && h_u <= 1.0) {
                let hx = x0 + h_u * spec_w;
                let dx = abs(px - hx);
                let is_even = hrec.z > 0.5;
                let is_cur = (hi + 1u) == cursor_n;
                var hc = select(c_odd, c_even, is_even);
                if (hi == 0u) { hc = c_fund; }

                // Vertical comb guide + glowing harmonic pillar
                if (dx < 8.0) {
                    let pillar_top = y_plot_bot - h_amp * plot_h;
                    let w_core = select(2.6, 4.0, hi == 0u || is_cur);
                    if (py >= pillar_top) {
                        let beam = exp(-dx * dx / (w_core * w_core));
                        col += hc * beam * (0.65 + 0.55 * comb_glow) * select(0.88, 1.38, is_cur || hi == 0u);
                    }
                    // Subtle cursor beacon above selected harmonic
                    if (is_cur && dx < 3.2) {
                        col += hc * exp(-dx * dx * 0.4) * 0.24;
                    }
                    // Crown diamond pip at partial peak
                    let crown_d = abs(px - hx) + abs(py - pillar_top);
                    if (crown_d < 6.5) {
                        col += mix(hc, vec3<f32>(1.0), 0.55) * exp(-crown_d * 0.52) * 1.45;
                    }
                }
            }
        }
    }

    // Framed dark-backed F0 Hz · Note callout plate at top left
    col = draw_frame_box(px, py, x0 + 4.0, y_top + 4.0, x0 + 150.0, y_top + 32.0, c_even * 0.85, col);
    col = draw_frame_box(px, py, x0 + 162.0, y_top + 4.0, x0 + 308.0, y_top + 32.0, c_fund * 0.72, col);
    var t_hdr = 0.0;
    t_hdr = max(t_hdr, draw_packed8(px, py, x0 + 18.0, y_top + 11.0, 2.0, u_w15.label_a));
    t_hdr = max(t_hdr, draw_packed8(px, py, x0 + 176.0, y_top + 11.0, 2.0, u_w15.label_b));
    col = mix(col, vec3<f32>(0.94, 1.00, 0.98), t_hdr * 0.96);

    // Subtle legend tags beside top plates
    col = draw_frame_box(px, py, spec_x1 - 246.0, y_top + 4.0, spec_x1 - 128.0, y_top + 32.0, c_even * 0.70, col);
    col = draw_frame_box(px, py, spec_x1 - 118.0, y_top + 4.0, spec_x1, y_top + 32.0, c_odd * 0.70, col);
    let t_ev = draw_packed8(px, py, spec_x1 - 230.0, y_top + 11.0, 1.8, vec4<u32>(69u | (86u << 16u), 69u | (78u << 16u), 32u | (50u << 16u), 102u | (32u << 16u)));
    let t_od = draw_packed8(px, py, spec_x1 - 102.0, y_top + 11.0, 1.8, vec4<u32>(79u | (68u << 16u), 68u | (32u << 16u), 51u | (102u << 16u), 43u | (32u << 16u)));
    col = mix(col, c_even, t_ev * 0.95);
    col = mix(col, c_odd, t_od * 0.95);

    // Right 26%: EVEN / ODD BALANCE & 16-BAR HARMONIC LADDER metrology panel
    let px0 = 946.0;
    let px1 = x1;
    col = draw_frame_box(px, py, px0, y_top + 4.0, px1, y_bot - 4.0, vec3<f32>(0.36, 0.56, 0.62) * 0.72, col);
    if (px >= px0 + 10.0 && px <= px1 - 10.0 && py >= y_top + 12.0 && py <= y_bot - 10.0) {
        let panel_w = (px1 - 10.0) - (px0 + 10.0);
        // Header readouts
        let t_p1 = draw_packed8(px, py, px0 + 18.0, y_top + 14.0, 2.0, u_w15.label_c);
        let t_p2 = draw_packed8(px, py, px0 + 18.0, y_top + 38.0, 2.0, u_w15.label_d);
        col = mix(col, vec3<f32>(0.90, 0.98, 0.98), max(t_p1, t_p2) * 0.95);

        // Bipolar Even (left cyan) vs Odd (right amber) balance meter
        let by0 = y_top + 66.0;
        let by1 = y_top + 84.0;
        if (py >= by0 && py <= by1) {
            let mid_x = px0 + 10.0 + panel_w * 0.5;
            let bar_hw = panel_w * 0.48;
            if (px < mid_x && px >= mid_x - even_pct * bar_hw) {
                col = mix(col, c_even * 1.15, 0.92);
            } else if (px >= mid_x && px <= mid_x + odd_pct * bar_hw) {
                col = mix(col, c_odd * 1.15, 0.92);
            }
            if (abs(px - mid_x) < 1.2) {
                col = vec3<f32>(0.92, 0.98, 1.00);
            }
        }

        // 16-bar partial amplitude ladder H1..H16
        let lad_top = y_top + 98.0;
        let lad_bot = y_bot - 16.0;
        let row_h = (lad_bot - lad_top) / f32(HARM_COUNT);
        if (py >= lad_top && py < lad_bot) {
            let row_i = u32(clamp(floor((py - lad_top) / row_h), 0.0, f32(HARM_COUNT - 1u)));
            let ly_in = fract((py - lad_top) / row_h);
            let bar_m = smoothstep(0.14, 0.28, ly_in) * (1.0 - smoothstep(0.74, 0.88, ly_in));
            let hrec = data_buf[256u + row_i];
            let amp = safe01(hrec.x);
            let is_ev = hrec.z > 0.5;
            var hc = select(c_odd, c_even, is_ev);
            if (row_i == 0u) { hc = c_fund; }

            let b_x0 = px0 + 46.0;
            let b_w = max((px1 - 16.0) - b_x0, 1.0);
            if (px >= b_x0 && px <= b_x0 + amp * b_w) {
                col = mix(col, hc * select(0.95, 1.30, (row_i + 1u) == cursor_n), bar_m * 0.95);
            }
            // Tiny numeric H-index tag
            let d1 = 48u + ((row_i + 1u) / 10u);
            let d0 = 48u + ((row_i + 1u) % 10u);
            let h_lbl = select(
                vec4<u32>(72u | (d0 << 16u), 32u | (32u << 16u), 0u, 0u),
                vec4<u32>(72u | (d1 << 16u), d0 | (32u << 16u), 0u, 0u),
                row_i + 1u >= 10u,
            );
            let tl = draw_packed8(px, py, px0 + 14.0, lad_top + f32(row_i) * row_h + 4.0, 1.4, h_lbl);
            col = mix(col, hc, tl * 0.92);
        }
    }

    // Minimal axis markers below main plot
    let y_ax = y_bot - 12.0;
    let t_f1 = draw_packed8(px, py, x0 + 16.0, y_ax, 1.4, vec4<u32>(50u | (48u << 16u), 72u | (122u << 16u), 32u, 0u));
    let t_f2 = draw_packed8(px, py, x0 + spec_w * 0.24, y_ax, 1.4, vec4<u32>(49u | (48u << 16u), 48u | (32u << 16u), 0u, 0u));
    let t_f3 = draw_packed8(px, py, x0 + spec_w * 0.56, y_ax, 1.4, vec4<u32>(49u | (107u << 16u), 32u, 0u, 0u));
    let t_f4 = draw_packed8(px, py, x0 + spec_w * 0.89, y_ax, 1.4, vec4<u32>(49u | (48u << 16u), 107u | (32u << 16u), 0u, 0u));
    col = mix(col, vec3<f32>(0.62, 0.74, 0.82), max(max(t_f1, t_f2), max(t_f3, t_f4)) * 0.82);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
