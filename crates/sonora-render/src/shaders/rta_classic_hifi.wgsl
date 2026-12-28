// Classic Hi-Fi VFD 24-Band — 1990s Reference Dual-Rail Split-Anode VFD Deck (1536x384 Rgba16Float)
// 24 wide dual-rail cyan-green (#36f5c8) phosphor columns + independent L/R master peak columns
// over 6% unlit anode mesh ghosts and glowing red-orange tungsten cathode filament wires,
// crowned by coral-red (#ff4c26) 650ms peak-hold segments.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct RtaWave11Uniform {
    params_a: vec4<f32>, // [vfd_decay_ms, peak_hold_ms, filament_glow, cal_flag]
    params_b: vec4<f32>, // [time_sec, hold_flag, master_l, master_r]
    aux_a: vec4<f32>,    // [master_l_peak, master_r_peak, atten_norm, 0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w11: RtaWave11Uniform;
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 24 bands: [smooth, peak, raw, 0]

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 43u: { return vec2<u32>(0x04041F04u, 0x000004u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 48u: { return vec2<u32>(0x1B19110Eu, 0x0E1113u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); } // 2
        case 51u: { return vec2<u32>(0x0601111Fu, 0x0E1101u); } // 3
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 86u: { return vec2<u32>(0x0A0A1111u, 0x04040Au); } // V
        case 89u: { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); } // k
        case 109u: { return vec2<u32>(0x15151Au, 0x111115u); } // m
        case 115u: { return vec2<u32>(0x0E100F00u, 0x1E0101u); } // s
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

fn draw_label4(px: f32, py: f32, ox: f32, oy: f32, sc: f32, c0: u32, c1: u32, c2: u32, c3: u32) -> f32 {
    let pitch = 6.0 * sc;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * sc) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 4) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * sc) { return 0.0; }
    var code = c0;
    switch (ci) {
        case 1: { code = c1; }
        case 2: { code = c2; }
        case 3: { code = c3; }
        default: { code = c0; }
    }
    return sample_glyph_px(code, i32(floor(cx / sc)), i32(floor(ly / sc)));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let px = f32(gid.x);
    let py = f32(gid.y);
    let w = f32(dims.x); // 1536
    let h = f32(dims.y); // 384

    // Evacuated dark smoked-glass VFD tube interior
    var col = vec3<f32>(0.004, 0.009, 0.008);

    // Strictly inside BEZEL_SAFE_INSET_PX = 24.0
    let x0 = BEZEL_SAFE_INSET_PX + 34.0;      // 58
    let x_sep = w - BEZEL_SAFE_INSET_PX - 170.0; // 1342
    let x_lr0 = x_sep + 18.0;                 // 1360
    let x1 = w - BEZEL_SAFE_INSET_PX - 18.0;  // 1494
    let y0 = BEZEL_SAFE_INSET_PX + 28.0;      // 52
    let y1 = h - BEZEL_SAFE_INSET_PX - 28.0;  // 332
    let pw = x_sep - x0;
    let ph = y1 - y0;

    // Reference Hi-Fi VFD phosphor colors (linear sRGB)
    let c_cyan = vec3<f32>(0.037, 0.913, 0.578);  // #36f5c8 split-anode phosphor
    let c_coral = vec3<f32>(1.000, 0.072, 0.020); // #ff4c26 650ms peak-hold cap
    let c_fil = vec3<f32>(1.000, 0.140, 0.022);   // tungsten cathode filament wire
    let c_gold = vec3<f32>(0.85, 0.68, 0.30);

    // Top annunciators strictly inside safe zone
    let hold_on = u_w11.params_b.y > 0.5;
    let cal_on = u_w11.params_a.w > 0.5;
    let fil_glow = clamp(u_w11.params_a.z, 0.0, 1.8);
    col = mix(col, c_cyan * 0.95, draw_label4(px, py, x0, BEZEL_SAFE_INSET_PX + 4.0, 1.9, 50u, 52u, 66u, 32u));
    col = mix(col, c_gold * 0.9, draw_label4(px, py, x0 + 64.0, BEZEL_SAFE_INSET_PX + 4.0, 1.9, 82u, 84u, 65u, 32u));
    col = mix(col, c_cyan * 0.85, draw_packed8(px, py, x0 + 184.0, BEZEL_SAFE_INSET_PX + 4.0, 1.8, u_w11.label_a));
    col = mix(col, select(c_cyan * 0.22, c_coral * 1.15, hold_on), draw_label4(px, py, x_sep - 190.0, BEZEL_SAFE_INSET_PX + 4.0, 1.8, 72u, 79u, 76u, 68u));
    col = mix(col, select(c_cyan * 0.22, c_gold * 1.15, cal_on), draw_label4(px, py, x_sep - 102.0, BEZEL_SAFE_INSET_PX + 4.0, 1.8, 67u, 65u, 76u, 32u));
    col = mix(col, c_cyan * 0.95, draw_label4(px, py, x_lr0 + 22.0, BEZEL_SAFE_INSET_PX + 4.0, 1.8, 76u, 32u, 82u, 32u));

    // Bottom frequency legends + L/R markers
    for (var fi = 0; fi < 7; fi = fi + 1) {
        var frac = 0.0;
        var l0 = 50u; var l1 = 48u; var l2 = 32u; var l3 = 32u;
        switch (fi) {
            case 0: { frac = 0.02; l0 = 50u; l1 = 48u; l2 = 32u; l3 = 32u; }  // 20
            case 1: { frac = 0.16; l0 = 54u; l1 = 51u; l2 = 32u; l3 = 32u; }  // 63
            case 2: { frac = 0.31; l0 = 50u; l1 = 48u; l2 = 48u; l3 = 32u; }  // 200
            case 3: { frac = 0.48; l0 = 53u; l1 = 48u; l2 = 48u; l3 = 32u; }  // 500
            case 4: { frac = 0.65; l0 = 49u; l1 = 107u; l2 = 32u; l3 = 32u; } // 1k
            case 5: { frac = 0.80; l0 = 53u; l1 = 107u; l2 = 32u; l3 = 32u; } // 5k
            default: { frac = 0.95; l0 = 50u; l1 = 48u; l2 = 107u; l3 = 32u; } // 20k
        }
        let lx = clamp(x0 + frac * pw - 10.0, x0, x_sep - 38.0);
        col = mix(col, c_cyan * 0.72, draw_label4(px, py, lx, y1 + 8.0, 1.6, l0, l1, l2, l3));
    }
    col = mix(col, c_coral * 0.95, draw_label4(px, py, x_lr0 + 22.0, y1 + 8.0, 1.7, 76u, 32u, 82u, 32u));

    // Left dB ticks
    for (var di = 0; di < 4; di = di + 1) {
        var frac = 0.0;
        var a0 = 43u; var a1 = 54u;
        switch (di) {
            case 0: { frac = 0.05; a0 = 43u; a1 = 54u; } // +6
            case 1: { frac = 0.25; a0 = 32u; a1 = 48u; } // 0
            case 2: { frac = 0.56; a0 = 45u; a1 = 49u; } // -1
            default: { frac = 0.88; a0 = 45u; a1 = 51u; } // -3
        }
        col = mix(col, c_cyan * 0.55, draw_label4(px, py, BEZEL_SAFE_INSET_PX + 4.0, y0 + frac * ph - 5.0, 1.5, a0, a1, 32u, 32u));
    }

    // Gold hairline separating 24 RTA bands and L/R master peak columns
    if (py >= y0 && py <= y1 && abs(px - (x_sep + 9.0)) < 1.0) {
        col = max(col, c_gold * 0.42);
    }

    // Subtle 6% unlit hexagonal anode mesh grid across full display bay
    let mesh_u = step(0.84, fract((px + py * 0.5) * 0.14));
    let mesh_v = step(0.84, fract((px - py * 0.5) * 0.14));
    let anode_mesh = max(mesh_u, mesh_v) * 0.025;
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        col += vec3<f32>(0.02, 0.06, 0.05) * anode_mesh;
    }

    // 24 wide dual-rail split-anode VFD columns
    if (px >= x0 && px < x_sep && py >= y0 && py < y1) {
        let col_w = pw / 24.0;
        let row_h = ph / 28.0;
        let cx = (px - x0) / col_w;
        let ry = (y1 - py) / row_h;
        let bi = min(u32(floor(cx)), 23u);
        let ri = min(u32(floor(ry)), 27u);
        let fx = fract(cx);
        let fy = fract(ry);

        // Dual split-anode phosphor rails separated by crisp dark vertical spine
        let in_left_rail = fx >= 0.12 && fx <= 0.46;
        let in_right_rail = fx >= 0.54 && fx <= 0.88;
        let in_seg_y = fy >= 0.22 && fy <= 0.78;
        if ((in_left_rail || in_right_rail) && in_seg_y) {
            let b = bands_a[bi];
            let lv = safe01(b.x);
            let pk = safe01(b.y);
            let lit_rows = u32(floor(lv * 28.0 + 0.001));
            let pk_row = u32(min(floor(pk * 27.0 + 0.25), 27.0));
            let is_peak = pk > 0.04 && ri == pk_row;
            if (is_peak) {
                col = c_coral * 2.15;
            } else if (ri < lit_rows) {
                let top_warm = select(0.0, 1.0, ri >= 23u);
                let phosphor = mix(c_cyan * 1.48, c_coral * 1.75, top_warm * 0.85);
                col = phosphor * (0.90 + 0.12 * (1.0 - abs(fy - 0.5) * 2.0));
            } else {
                // 6% unlit phosphor anode ghost
                col += c_cyan * 0.055;
            }
        }
    }

    // Independent L/R master peak dual-rail columns
    if (px >= x_lr0 && px < x1 && py >= y0 && py < y1) {
        let col_w = (x1 - x_lr0) * 0.5;
        let row_h = ph / 28.0;
        let cx = (px - x_lr0) / col_w;
        let ry = (y1 - py) / row_h;
        let ch = min(u32(floor(cx)), 1u);
        let ri = min(u32(floor(ry)), 27u);
        let fx = fract(cx);
        let fy = fract(ry);
        if (fx >= 0.14 && fx <= 0.86 && fy >= 0.22 && fy <= 0.78) {
            let lv = select(safe01(u_w11.params_b.z), safe01(u_w11.params_b.w), ch == 1u);
            let pk = select(safe01(u_w11.aux_a.x), safe01(u_w11.aux_a.y), ch == 1u);
            let lit_rows = u32(floor(lv * 28.0 + 0.001));
            let pk_row = u32(min(floor(pk * 27.0 + 0.25), 27.0));
            if (pk > 0.04 && ri == pk_row) {
                col = c_coral * 2.25;
            } else if (ri < lit_rows) {
                let phosphor = mix(c_cyan * 1.50, c_coral * 1.85, select(0.0, 1.0, ri >= 22u));
                col = phosphor;
            } else {
                col += c_cyan * 0.055;
            }
        }
    }

    // 3 horizontal glowing red-orange tungsten cathode filament wires suspended inside VFD glass
    if (px >= x0 - 8.0 && px <= x1 + 8.0) {
        for (var wi = 0; wi < 3; wi = wi + 1) {
            let wy = y0 + ph * (0.20 + f32(wi) * 0.30);
            let d = abs(py - wy);
            let wire = exp(-d * d * 0.85) * 0.92 + exp(-d * 0.14) * 0.18;
            col += c_fil * wire * fil_glow;
        }
    }

    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(4.2)), 1.0));
}
