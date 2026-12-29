// ndsp-transient — Center-Zero Bipolar Attack (Cyan Up) vs Sustain (Amber Down) Splitter Bridge
// Resolution: 1280 x 512 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const BANDS_64: u32 = 64u;
const HIST_LEN: u32 = 48u;

struct NdspWave15Uniform {
    params_a: vec4<f32>, // [attack_gate, sustain_rel_ms, split_ratio, reset_flag]
    params_b: vec4<f32>, // [attack_db, sustain_db, crest_db, avg_energy]
    aux_a: vec4<f32>,    // [head_u, 0, 0, 0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // ATK DB
    label_b: vec4<u32>,  // SUS DB
    label_c: vec4<u32>,  // CRST DB
    label_d: vec4<u32>,  // RATIO
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w15: NdspWave15Uniform;
// [0..64): 64-band [attack_env, attack_peak, sustain_env, sustain_peak]
// [64..112): 48-frame history [crest_signed_norm, attack_rms, sustain_rms, onset_flag]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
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
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 78u: { return vec2<u32>(0x13151911u, 0x111111u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 120u: { return vec2<u32>(0x040A1100u, 0x00110Au); } // x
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
        let plate = mix(cur_col * 0.15, vec3<f32>(0.008, 0.011, 0.016), 0.92);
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

    let split_ratio = clamp(u_w15.params_a.z, 0.45, 2.00);
    let head_u = u_w15.aux_a.x;

    let c_atk = vec3<f32>(0.060, 0.860, 1.000);  // ACES-tuned electric ice-cyan needles
    let c_sus = vec3<f32>(1.000, 0.250, 0.040);  // ACES-tuned molten-amber sustain columns
    let c_sus_hi = vec3<f32>(1.000, 0.540, 0.110);

    // Split obsidian backdrop
    let v_all = clamp((py - y_top) / max(y_bot - y_top, 1.0), 0.0, 1.0);
    var col = mix(vec3<f32>(0.010, 0.014, 0.022), vec3<f32>(0.016, 0.010, 0.008), v_all);

    // Main Upper 72%: Center-Zero Bipolar Attack (Up) vs Sustain (Down) Splitter RTA
    let y_rta_top = y_top + 40.0;
    let y_rta_bot = 356.0;
    let y_zero = 0.5 * (y_rta_top + y_rta_bot);
    let half_h = 0.5 * (y_rta_bot - y_rta_top);

    if (px >= x0 && px <= x1 && py >= y_rta_top && py <= y_rta_bot) {
        let u_x = clamp((px - x0) / ch_w, 0.0, 1.0);
        // Subtle bipolar grid
        for (var gi: u32 = 1u; gi <= 2u; gi = gi + 1u) {
            let off = half_h * (f32(gi) * 0.40);
            if (abs(py - (y_zero - off)) < 0.65) { col += c_atk * 0.14; }
            if (abs(py - (y_zero + off)) < 0.65) { col += c_sus * 0.14; }
        }
        // Center zero datum line
        if (abs(py - y_zero) < 1.15) {
            col += vec3<f32>(0.88, 0.86, 0.82) * 0.72;
        }

        let b_pos = u_x * f32(BANDS_64);
        let bi = u32(clamp(floor(b_pos), 0.0, f32(BANDS_64 - 1u)));
        let local_x = fract(b_pos);

        // Razor-sharp narrow attack needles vs wider solid sustain columns
        let needle_mask = smoothstep(0.28, 0.40, local_x) * (1.0 - smoothstep(0.60, 0.72, local_x));
        let col_mask = smoothstep(0.08, 0.16, local_x) * (1.0 - smoothstep(0.84, 0.92, local_x));

        let brec = data_buf[bi];
        let atk_lv = clamp(safe01(brec.x) * split_ratio * 0.84, 0.015, 0.84);
        let atk_pk = clamp(safe01(brec.y) * split_ratio * 0.84, 0.02, 0.88);
        let sus_lv = clamp(safe01(brec.z) * 0.84, 0.015, 0.84);
        let sus_pk = clamp(safe01(brec.w) * 0.84, 0.02, 0.88);

        if (py < y_zero) {
            let v_up = (y_zero - py) / max(half_h, 1.0);
            if (v_up <= atk_lv && needle_mask > 0.01) {
                let tip = v_up / max(atk_lv, 0.04);
                col += mix(c_atk * 0.58, vec3<f32>(0.90, 1.00, 1.00), tip * tip) * needle_mask * 1.40;
            }
            let d_pk = abs(v_up - atk_pk);
            if (d_pk < 0.032) {
                col += vec3<f32>(0.85, 1.00, 1.00) * needle_mask * exp(-d_pk * 115.0) * 1.55;
            }
        } else {
            let v_dn = (py - y_zero) / max(half_h, 1.0);
            if (v_dn <= sus_lv && col_mask > 0.01) {
                let seg = smoothstep(0.10, 0.24, fract(v_dn * 14.0));
                let sc = mix(c_sus_hi, c_sus, v_dn / max(sus_lv, 0.05));
                col += sc * col_mask * (0.48 + 0.56 * seg);
            }
            let d_pk = abs(v_dn - sus_pk);
            if (d_pk < 0.028) {
                col += c_sus_hi * col_mask * exp(-d_pk * 120.0) * 1.25;
            }
        }
    }

    // Lower 28%: Framed scrolling Transient-to-Sustain Crest dB strip [370 .. y_bot]
    let y_c0 = 372.0;
    let y_c1 = y_bot - 4.0;
    let c_mid = 0.5 * (y_c0 + y_c1);
    let c_half = 0.5 * (y_c1 - y_c0) * 0.80;
    col = draw_frame_box(px, py, x0, y_c0, x1, y_c1, vec3<f32>(0.72, 0.52, 0.30) * 0.72, col);

    if (px >= x0 + 6.0 && px <= x1 - 6.0 && py >= y_c0 + 4.0 && py <= y_c1 - 4.0) {
        let u_tr = clamp((px - (x0 + 6.0)) / max((x1 - 6.0) - (x0 + 6.0), 1.0), 0.0, 1.0);
        if (abs(py - c_mid) < 0.75) {
            col += vec3<f32>(0.55, 0.50, 0.44) * 0.48;
        }
        let g_x = abs(fract(u_tr * 16.0 - head_u * 16.0) - 0.5) * (ch_w / 16.0);
        if (g_x < 0.65) {
            col += vec3<f32>(0.24, 0.20, 0.16) * 0.32;
        }

        // Linearly-interpolated scrolling crest history
        let h_pos = u_tr * f32(HIST_LEN - 1u);
        let hi0 = u32(clamp(floor(h_pos), 0.0, f32(HIST_LEN - 1u)));
        let hi1 = min(hi0 + 1u, HIST_LEN - 1u);
        let ht = fract(h_pos);
        let cr0 = clamp(data_buf[64u + hi0].x, -1.0, 1.0);
        let cr1 = clamp(data_buf[64u + hi1].x, -1.0, 1.0);
        let crest = mix(cr0, cr1, ht);
        let onset = max(safe01(data_buf[64u + hi0].w), safe01(data_buf[64u + hi1].w));

        let y_cr = clamp(c_mid - crest * c_half, y_c0 + 6.0, y_c1 - 6.0);
        let tc = select(c_sus, c_atk, crest >= 0.0);

        // Filled ribbon to center zero line + crisp crest trace
        if ((py >= y_cr && py <= c_mid) || (py <= y_cr && py >= c_mid)) {
            col += tc * 0.32;
        }
        let d_cr = abs(py - y_cr);
        if (d_cr < 3.0) {
            col += mix(tc, vec3<f32>(1.0), 0.42) * exp(-d_cr * 1.15) * 1.30;
        }
        if (onset > 0.45 && fract(h_pos) < 0.14 && abs(py - c_mid) < 20.0) {
            col += c_atk * onset * 0.62;
        }

        // Small framed crest label
        let tl = draw_packed8(px, py, x0 + 14.0, y_c0 + 8.0, 1.4, vec4<u32>(67u | (82u << 16u), 69u | (83u << 16u), 84u | (32u << 16u), 100u | (66u << 16u)));
        col = mix(col, vec3<f32>(0.90, 0.86, 0.80), tl * 0.88);
    }

    // Framed dark-backed top telemetry plates inside bezel safe inset
    col = draw_frame_box(px, py, x0 + 4.0, y_top + 4.0, x0 + 152.0, y_top + 32.0, c_atk * 0.80, col);
    col = draw_frame_box(px, py, x0 + 164.0, y_top + 4.0, x0 + 312.0, y_top + 32.0, c_sus * 0.82, col);
    col = draw_frame_box(px, py, x1 - 312.0, y_top + 4.0, x1 - 164.0, y_top + 32.0, vec3<f32>(0.90, 0.86, 0.80) * 0.72, col);
    col = draw_frame_box(px, py, x1 - 152.0, y_top + 4.0, x1 - 4.0, y_top + 32.0, vec3<f32>(0.78, 0.56, 0.32) * 0.78, col);
    var txt = 0.0;
    txt = max(txt, draw_packed8(px, py, x0 + 18.0, y_top + 11.0, 2.0, u_w15.label_a));
    txt = max(txt, draw_packed8(px, py, x0 + 178.0, y_top + 11.0, 2.0, u_w15.label_b));
    txt = max(txt, draw_packed8(px, py, x1 - 298.0, y_top + 11.0, 2.0, u_w15.label_c));
    txt = max(txt, draw_packed8(px, py, x1 - 138.0, y_top + 11.0, 2.0, u_w15.label_d));
    col = mix(col, vec3<f32>(0.95, 0.98, 1.00), txt * 0.96);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
