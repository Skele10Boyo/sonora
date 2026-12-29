// Bespoke 7-Band Curve-on-Spectrum + L/R Peak Meter VFD Compute Shader
// Target: 1024x256 Rgba16Float — 1991 Sony SEQ-711

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct SonyWave02VfdUniform {
    levels_24: array<vec4<f32>, 6>,
    peaks_24: array<vec4<f32>, 6>,
    eq_markers_24: array<vec4<f32>, 6>,
    eq_curve_32: array<vec4<f32>, 8>,
    status_a: vec4<f32>,
    status_b: vec4<f32>,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: SonyWave02VfdUniform;

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn safe_fin3(v: vec3<f32>) -> vec3<f32> {
    return vec3<f32>(safe_fin(v.x), safe_fin(v.y), safe_fin(v.z));
}

fn apply_cohort_a_optics(raw_in: vec3<f32>, gid: vec3<u32>, dims: vec2<u32>, tuning: vec4<f32>, is_oel: bool) -> vec3<f32> {
    var col = max(safe_fin3(raw_in), vec3<f32>(0.0));
    let core_ctrl = clamp(safe_fin(tuning.x), 0.0, 1.0);
    let grid_ctrl = clamp(safe_fin(tuning.y), 0.0, 1.0);
    let mesh_ctrl = clamp(safe_fin(tuning.z), 0.0, 1.0);

    let px = f32(gid.x);
    let py = f32(gid.y);
    let fw = max(f32(dims.x), 1.0);
    let fh = max(f32(dims.y), 1.0);
    let inset_x = min(BEZEL_SAFE_INSET_PX, fw * 0.06);
    let inset_y = min(BEZEL_SAFE_INSET_PX, fh * 0.11);
    let in_safe = px >= inset_x && px <= fw - inset_x && py >= inset_y && py <= fh - inset_y;

    // Signal-excited etched-glass graticule resting at 6% and brightening to 24%..28% near active energy
    if (in_safe) {
        let ux = (px - inset_x) / max(fw - 2.0 * inset_x, 1.0);
        let uy = (fh - inset_y - py) / max(fh - 2.0 * inset_y, 1.0);
        let bin_x = i32(clamp(ux * 108.0, 0.0, 127.0));
        let band_e = clamp(safe_fin(textureLoad(t_audio_data, vec2<i32>(bin_x, 1), 0).b), 0.0, 1.0) * PLOT_HEADROOM_CAP;
        let h_line = abs(fract(uy * 4.0) - 0.5) < 0.012;
        let v_line = abs(fract(ux * 8.0) - 0.5) < 0.008;
        if ((h_line || v_line) && uy >= 0.08 && uy <= PLOT_HEADROOM_CAP && max(col.r, max(col.g, col.b)) < 0.18) {
            let near_e = exp(-abs(uy - band_e) * 5.5) * band_e;
            let grat_i = mix(0.06, 0.27, clamp(near_e * (0.45 + 1.05 * grid_ctrl), 0.0, 1.0));
            let grat_tint = select(vec3<f32>(0.24, 0.72, 0.68), vec3<f32>(0.30, 0.68, 0.96), is_oel);
            col += grat_tint * grat_i * 0.35;
        }
    }

    // Incandescent core desaturation toward crisp white while preserving saturated phosphor envelope
    let peak_c = max(col.r, max(col.g, col.b));
    let hot_drive = smoothstep(0.65, 2.20, peak_c);
    let desat = clamp(core_ctrl * hot_drive * 0.62, 0.0, 0.46);
    let hot_white = vec3<f32>(1.00, 0.98, 0.95) * peak_c;
    col = mix(col, hot_white, desat);

    // Subtle hexagonal anode micro-mesh (VFD/FL) or fine dot-pitch pixel matrix (OEL)
    if (is_oel) {
        let px_g = (gid.x & 1u) == 0u;
        let py_g = (gid.y & 1u) == 0u;
        let pitch_atten = select(1.0, 1.0 - 0.14 * (0.35 + 0.65 * mesh_ctrl), px_g || py_g);
        col *= pitch_atten;
    } else {
        let hx = (gid.x + (gid.y & 2u)) & 3u;
        let hy = gid.y & 3u;
        let hex_atten = select(1.0, 1.0 - 0.13 * (0.35 + 0.65 * mesh_ctrl), hx == 0u || hy == 0u);
        col *= hex_atten;
    }

    // Soft outer bezel lip safety attenuation keeping edge text/ticks clear of recessed frames
    let safe_lip = select(0.28, 1.0, px >= inset_x * 0.45 && px <= fw - inset_x * 0.45 && py >= inset_y * 0.40 && py <= fh - inset_y * 0.40);
    return clamp(col * safe_lip, vec3<f32>(0.0), vec3<f32>(16.0));
}


fn read24(arr: array<vec4<f32>, 6>, i: i32) -> f32 {
    let idx = clamp(i, 0, 23);
    return arr[idx / 4][idx % 4];
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 48u: { return vec2<u32>(0x1B19110Eu, 0x0E1113u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); } // 2
        case 51u: { return vec2<u32>(0x0601111Fu, 0x0E1101u); } // 3
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 55u: { return vec2<u32>(0x0402011Fu, 0x080808u); } // 7
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0F1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 89u: { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 107u: { return vec2<u32>(0x12141010u, 0x121418u); } // k
        case 183u: { return vec2<u32>(0x0C0C0000u, 0x000000u); } // ·
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn sample_dot(code: u32, col: i32, row: i32) -> f32 {
    if (col < 0 || col > 4 || row < 0 || row > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let byte = select((bits.y >> (u32(row - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row) * 8u)) & 0xFFu, row < 4);
    return select(0.0, 1.0, ((byte >> u32(4 - col)) & 1u) == 1u);
}

fn draw_str(px: f32, py: f32, ox: f32, oy: f32, cell: f32, gap: f32, count: i32, kind: i32, arg: i32) -> vec2<f32> {
    let pitch = cell * 5.0 + gap;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= cell * 7.0) { return vec2<f32>(0.0); }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= count) { return vec2<f32>(0.0); }
    let cx = lx - f32(ci) * pitch;
    if (cx >= cell * 5.0) { return vec2<f32>(0.0); }
    let fx = fract(cx / cell);
    let fy = fract(ly / cell);
    let in_dot = 1.0 - smoothstep(0.32, 0.52, length(vec2<f32>(fx - 0.5, fy - 0.5)));
    var ch = 32u;
    if (kind == 0) {
        // "SEQ-711 · 7-BAND EQUALIZER" (26)
        switch (ci) {
            case 0: { ch = 83u; } case 1: { ch = 69u; } case 2: { ch = 81u; } case 3: { ch = 45u; }
            case 4: { ch = 55u; } case 5: { ch = 49u; } case 6: { ch = 49u; } case 7: { ch = 32u; }
            case 8: { ch = 183u; } case 9: { ch = 32u; } case 10: { ch = 55u; } case 11: { ch = 45u; }
            case 12: { ch = 66u; } case 13: { ch = 65u; } case 14: { ch = 78u; } case 15: { ch = 68u; }
            case 16: { ch = 32u; } case 17: { ch = 69u; } case 18: { ch = 81u; } case 19: { ch = 85u; }
            case 20: { ch = 65u; } case 21: { ch = 76u; } case 22: { ch = 73u; } case 23: { ch = 90u; }
            case 24: { ch = 69u; } case 25: { ch = 82u; } default: { ch = 32u; }
        }
    } else if (kind == 1) {
        // "MEMORY" (6)
        switch (ci) {
            case 0: { ch = 77u; } case 1: { ch = 69u; } case 2: { ch = 77u; }
            case 3: { ch = 79u; } case 4: { ch = 82u; } case 5: { ch = 89u; } default: { ch = 32u; }
        }
    } else if (kind == 2) {
        // "L" / "R" peak bars
        ch = select(76u, 82u, arg == 1);
    } else {
        // 7 bands: "63","160","400","1k","2.5k","6.3k","16k"
        switch (arg) {
            case 0: { if (ci == 0) { ch = 54u; } if (ci == 1) { ch = 51u; } }
            case 1: { if (ci == 0) { ch = 49u; } if (ci == 1) { ch = 54u; } if (ci == 2) { ch = 48u; } }
            case 2: { if (ci == 0) { ch = 52u; } if (ci == 1) { ch = 48u; } if (ci == 2) { ch = 48u; } }
            case 3: { if (ci == 0) { ch = 49u; } if (ci == 1) { ch = 107u; } }
            case 4: { if (ci == 0) { ch = 50u; } if (ci == 1) { ch = 53u; } if (ci == 2) { ch = 107u; } }
            case 5: { if (ci == 0) { ch = 54u; } if (ci == 1) { ch = 51u; } if (ci == 2) { ch = 107u; } }
            case 6: { if (ci == 0) { ch = 49u; } if (ci == 1) { ch = 54u; } if (ci == 2) { ch = 107u; } }
            default: {}
        }
    }
    if (ch == 90u) {
        // Fallback crisp Z mask
        let col_i = i32(floor(cx / cell));
        let row_i = i32(floor(ly / cell));
        let z_hit = row_i == 0 || row_i == 6 || (col_i + row_i == 5);
        return vec2<f32>(in_dot, select(0.0, in_dot, z_hit));
    }
    if (ch == 85u) {
        let col_i = i32(floor(cx / cell));
        let row_i = i32(floor(ly / cell));
        let u_hit = ((col_i == 0 || col_i == 4) && row_i < 6) || (row_i == 6 && col_i > 0 && col_i < 4);
        return vec2<f32>(in_dot, select(0.0, in_dot, u_hit));
    }
    if (ch == 73u) {
        let col_i = i32(floor(cx / cell));
        let row_i = i32(floor(ly / cell));
        let i_hit = row_i == 0 || row_i == 6 || col_i == 2;
        return vec2<f32>(in_dot, select(0.0, in_dot, i_hit));
    }
    return vec2<f32>(in_dot, sample_dot(ch, i32(floor(cx / cell)), i32(floor(ly / cell))) * in_dot);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1024.0, _fh / 256.0);
    let px = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 512.0;
    let py = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 128.0;
    if (px < 0.0 || px >= 1024.0 || py < 0.0 || py >= 256.0) {
        let _mg = select(1.0, 0.92, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.003, 0.006, 0.009) * _mg, 1.0));
        return;
    }
    let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims);

    let bg = vec3<f32>(0.0022, 0.0064, 0.0086);
    let cyan = vec3<f32>(0.212, 0.961, 0.784);  // #36f5c8
    let coral = vec3<f32>(1.000, 0.329, 0.141); // #ff5424
    let filament = vec3<f32>(0.92, 0.35, 0.10);

    let gx = (gid.x + (gid.y & 2u)) & 3u;
    let gy = gid.y & 3u;
    let mesh_mask = select(1.0, 0.90, gx == 0u || gy == 0u);
    let fil = filament * (
        exp(-pow((uv.y - 0.22) * 150.0, 2.0))
        + exp(-pow((uv.y - 0.52) * 150.0, 2.0))
        + exp(-pow((uv.y - 0.80) * 150.0, 2.0))
    ) * 0.24;

    var col = bg;

    // Header
    let th = draw_str(px, py, 32.0, 14.0, 2.4, 3.8, 26, 0, 0);
    if (th.x > 0.5) { col = mix(bg + cyan * 0.05, cyan * 2.0, th.y) * mesh_mask; }

    // MEMORY badge (top right)
    if (px >= 826.0 && px <= 992.0 && py >= 12.0 && py <= 36.0) {
        let on_bdr = px < 828.0 || px > 990.0 || py < 14.0 || py > 34.0;
        if (on_bdr) { col += coral * 1.9; }
        let tm = draw_str(px, py, 858.0, 16.0, 2.1, 3.2, 6, 1, 0);
        if (tm.x > 0.5) { col = mix(bg + coral * 0.05, coral * 2.4, tm.y) * mesh_mask; }
    }

    if (py >= 42.0 && py < 44.0 && px >= 20.0 && px <= 1004.0) { col += cyan * 0.18; }

    // Main 7 wide curve-on-spectrum columns (63 Hz .. 16 kHz)
    let rx0 = 32.0;
    let rw = 770.0;
    let ry0 = 54.0;
    let ry1 = 216.0;
    if (px >= rx0 && px < rx0 + rw && py >= ry0 && py <= ry1) {
        let lx = (px - rx0) / rw;
        let bi_f = floor(lx * 7.0);
        let bi = i32(clamp(bi_f, 0.0, 6.0));
        let bx = fract(lx * 7.0);

        let s_bin = i32(clamp((bi_f + 0.5) / 7.0 * 485.0, 0.0, 511.0));
        let fft_mid = safe_fin(textureLoad(t_audio_data, vec2<i32>(s_bin, 0), 0).b);
        let level = clamp(max(read24(u_vfd.levels_24, bi) * 0.88, fft_mid * 0.78), 0.0, 0.90);
        let peak = clamp(max(read24(u_vfd.peaks_24, bi), select(0.0, level + 0.06, level > 0.004)), level, 0.97);
        let eq_norm = clamp(read24(u_vfd.eq_markers_24, bi), -1.0, 1.0);
        let eq_y = 0.5 + eq_norm * 0.41;

        let ny = (ry1 - py) / (ry1 - ry0);
        let segs = 16.0;
        let seg_idx = floor(ny * segs);
        let seg_y = fract(ny * segs);
        let seg_thr = (seg_idx + 0.5) / segs;

        if (bx > 0.12 && bx < 0.88 && seg_y > 0.20 && seg_y < 0.84) {
            let split = abs(bx - 0.5) > 0.032;
            let lit = seg_thr <= level;
            let is_pk = (peak > 0.004) && abs(seg_thr - peak) < (0.55 / segs);
            var seg_col = select(cyan * 0.055, cyan * select(1.80, 2.20, seg_thr > 0.75), lit);
            if (is_pk) { seg_col = coral * 2.4; }
            if (!split) { seg_col *= 0.20; }
            col = bg + seg_col * mesh_mask;
        }

        // Bright coral-orange glowing horizontal anode EQ boost/cut pip in front of the bars
        if (bx > 0.06 && bx < 0.94 && abs(ny - eq_y) < 0.036) {
            let glow = 1.0 - smoothstep(0.010, 0.036, abs(ny - eq_y));
            col = bg + coral * (2.25 + 1.10 * glow) * mesh_mask;
        }

        // Dotted 0 dB datum
        if (abs(ny - 0.5) < 0.010 && (i32(px) & 7) < 4) {
            col += cyan * 0.28;
        }
    }

    // 7 frequency labels aligned below columns
    for (var b = 0; b < 7; b = b + 1) {
        let bx0 = rx0 + f32(b) * 110.0 + 34.0;
        let fl = draw_str(px, py, bx0, 224.0, 2.1, 2.6, 3, 3, b);
        if (fl.x > 0.5) { col = mix(bg + cyan * 0.05, cyan * 1.55, fl.y) * mesh_mask; }
    }

    // Right-side dedicated L / R segmented peak bars
    if (px >= 826.0 && px < 828.0 && py >= 50.0 && py <= 220.0) { col += cyan * 0.24; }
    for (var ch_i = 0; ch_i < 2; ch_i = ch_i + 1) {
        let cx0 = 852.0 + f32(ch_i) * 74.0;
        let cx1 = cx0 + 46.0;
        if (px >= cx0 && px <= cx1 && py >= ry0 && py <= ry1) {
            let m_lv = clamp(select(u_vfd.status_b.z, u_vfd.status_b.w, ch_i == 1), 0.0, 0.94);
            let m_pk = clamp(read24(u_vfd.peaks_24, 8 + ch_i), m_lv, 0.98);
            let ny = (ry1 - py) / (ry1 - ry0);
            let segs = 16.0;
            let seg_y = fract(ny * segs);
            let seg_thr = (floor(ny * segs) + 0.5) / segs;
            if (seg_y > 0.20 && seg_y < 0.84) {
                let lit = seg_thr <= m_lv;
                let pk = (m_pk > 0.004) && abs(seg_thr - m_pk) < (0.55 / segs);
                var mc = select(cyan * 0.055, select(cyan * 1.9, coral * 2.5, seg_thr > 0.82), lit);
                if (pk) { mc = coral * 2.85; }
                col = bg + mc * mesh_mask;
            }
        }
        let lr = draw_str(px, py, cx0 + 17.0, 224.0, 2.2, 2.8, 1, 2, ch_i);
        if (lr.x > 0.5) { col = mix(bg + cyan * 0.05, coral * 2.1, lr.y) * mesh_mask; }
    }

    let bdr = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    if (bdr < 0.012) { col += cyan * 0.14; }

    col += fil;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_vfd.tuning, false), 1.0));
}
