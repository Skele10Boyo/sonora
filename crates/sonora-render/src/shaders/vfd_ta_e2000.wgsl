struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct SonyWave01VfdUniform {
    band_levels_12: array<vec4<f32>, 3>,
    peak_holds_12: array<vec4<f32>, 3>,
    eq_band_markers_12: array<vec4<f32>, 3>,
    eq_curve_32: array<vec4<f32>, 8>,
    status_a: vec4<f32>, // [dbfb_active, dbfb_gain_norm, surround_active, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, bass_norm, treble_norm]
    para_nodes_3: array<vec4<f32>, 3>,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: SonyWave01VfdUniform;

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


fn read12(arr: array<vec4<f32>, 3>, i: i32) -> f32 {
    let idx = clamp(i, 0, 11);
    return arr[idx / 4][idx % 4];
}

fn read32(arr: array<vec4<f32>, 8>, i: i32) -> f32 {
    let idx = clamp(i, 0, 31);
    return arr[idx / 4][idx % 4];
}

fn catmull_eq(u: f32) -> f32 {
    let f = clamp(u, 0.0, 1.0) * 31.0;
    let i1 = i32(floor(f));
    let t = fract(f);
    let p0 = read32(u_vfd.eq_curve_32, max(i1 - 1, 0));
    let p1 = read32(u_vfd.eq_curve_32, i1);
    let p2 = read32(u_vfd.eq_curve_32, min(i1 + 1, 31));
    let p3 = read32(u_vfd.eq_curve_32, min(i1 + 2, 31));
    let t2 = t * t;
    let t3 = t2 * t;
    return 0.5 * ((2.0 * p1) + (-p0 + p2) * t + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2 + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 48u: { return vec2<u32>(0x1B19110Eu, 0x0E1113u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); } // 2
        case 51u: { return vec2<u32>(0x0601111Fu, 0x0E1101u); } // 3
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 55u: { return vec2<u32>(0x0402011Fu, 0x080808u); } // 7
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 57u: { return vec2<u32>(0x0F11110Eu, 0x0C0201u); } // 9
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0F1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 74u: { return vec2<u32>(0x02020207u, 0x0C1212u); } // J
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A0Au); } // V
        case 90u: { return vec2<u32>(0x0402011Fu, 0x1F1008u); } // Z
        case 107u: { return vec2<u32>(0x12141010u, 0x121418u); } // k
        case 122u: { return vec2<u32>(0x04021F00u, 0x1F0808u); } // z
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

fn optical_char(i: i32) -> u32 {
    // "OPTICAL 1 · 48.0 kHz" (20)
    switch (i) {
        case 0: { return 79u; } case 1: { return 80u; } case 2: { return 84u; } case 3: { return 73u; }
        case 4: { return 67u; } case 5: { return 65u; } case 6: { return 76u; } case 7: { return 32u; }
        case 8: { return 49u; } case 9: { return 32u; } case 10: { return 183u; } case 11: { return 32u; }
        case 12: { return 52u; } case 13: { return 56u; } case 14: { return 46u; } case 15: { return 48u; }
        case 16: { return 32u; } case 17: { return 107u; } case 18: { return 72u; } case 19: { return 122u; }
        default: { return 32u; }
    }
}

fn peq_char(i: i32) -> u32 {
    // "3-BAND P.EQ" (11)
    switch (i) {
        case 0: { return 51u; } case 1: { return 45u; } case 2: { return 66u; } case 3: { return 65u; }
        case 4: { return 78u; } case 5: { return 68u; } case 6: { return 32u; } case 7: { return 80u; }
        case 8: { return 46u; } case 9: { return 69u; } case 10: { return 81u; }
        default: { return 32u; }
    }
}

fn vol_char(i: i32) -> u32 {
    switch (i) { case 0: { return 86u; } case 1: { return 79u; } case 2: { return 76u; } default: { return 32u; } }
}

fn venue_char(code: i32, i: i32) -> u32 {
    if (code == 1) {
        switch (i) { case 0: { return 72u; } case 1: { return 65u; } case 2: { return 76u; } case 3: { return 76u; } case 4: { return 32u; } case 5: { return 49u; } default: { return 32u; } }
    } else if (code == 2) {
        switch (i) { case 0: { return 79u; } case 1: { return 80u; } case 2: { return 69u; } case 3: { return 82u; } case 4: { return 65u; } default: { return 32u; } }
    } else if (code == 3) {
        switch (i) { case 0: { return 74u; } case 1: { return 65u; } case 2: { return 90u; } case 3: { return 90u; } default: { return 32u; } }
    } else if (code == 4) {
        switch (i) { case 0: { return 67u; } case 1: { return 72u; } case 2: { return 85u; } case 3: { return 82u; } case 4: { return 67u; } case 5: { return 72u; } default: { return 32u; } }
    } else if (code == 5) {
        switch (i) { case 0: { return 83u; } case 1: { return 84u; } case 2: { return 65u; } case 3: { return 68u; } case 4: { return 73u; } case 5: { return 85u; } case 6: { return 77u; } default: { return 32u; } }
    } else if (code == 6) {
        switch (i) { case 0: { return 83u; } case 1: { return 84u; } case 2: { return 85u; } case 3: { return 68u; } case 4: { return 73u; } case 5: { return 79u; } default: { return 32u; } }
    }
    switch (i) { case 0: { return 68u; } case 1: { return 73u; } case 2: { return 82u; } case 3: { return 69u; } case 4: { return 67u; } case 5: { return 84u; } default: { return 32u; } }
}

fn band_label_char(b: i32, i: i32) -> u32 {
    switch (b) {
        case 0: { if (i == 0) { return 51u; } if (i == 1) { return 49u; } return 32u; }
        case 1: { if (i == 0) { return 54u; } if (i == 1) { return 51u; } return 32u; }
        case 2: { if (i == 0) { return 49u; } if (i == 1) { return 50u; } if (i == 2) { return 53u; } return 32u; }
        case 3: { if (i == 0) { return 50u; } if (i == 1) { return 53u; } if (i == 2) { return 48u; } return 32u; }
        case 4: { if (i == 0) { return 53u; } if (i == 1) { return 48u; } if (i == 2) { return 48u; } return 32u; }
        case 5: { if (i == 0) { return 49u; } if (i == 1) { return 107u; } return 32u; }
        case 6: { if (i == 0) { return 50u; } if (i == 1) { return 107u; } return 32u; }
        case 7: { if (i == 0) { return 52u; } if (i == 1) { return 107u; } return 32u; }
        case 8: { if (i == 0) { return 56u; } if (i == 1) { return 107u; } return 32u; }
        case 9: { if (i == 0) { return 49u; } if (i == 1) { return 54u; } if (i == 2) { return 107u; } return 32u; }
        default: { return 32u; }
    }
}

fn draw_text(px: f32, py: f32, ox: f32, oy: f32, cell: f32, gap: f32, count: i32, kind: i32, arg: i32) -> vec2<f32> {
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
    let in_dot = select(0.0, 1.0, fx > 0.14 && fx < 0.86 && fy > 0.14 && fy < 0.86);
    var ch = 32u;
    if (kind == 0) { ch = optical_char(ci); }
    else if (kind == 1) { ch = peq_char(ci); }
    else if (kind == 2) { ch = venue_char(arg, ci); }
    else if (kind == 3) { ch = vol_char(ci); }
    else { ch = band_label_char(arg, ci); }
    return vec2<f32>(in_dot, sample_dot(ch, i32(floor(cx / cell)), i32(floor(ly / cell))) * in_dot);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let px = f32(gid.x);
    let py = f32(gid.y);
    let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims);

    // TA-E2000ESD high-res 1280x256 dot-matrix vacuum phosphor glass
    let bg = vec3<f32>(0.0025, 0.006, 0.009);
    let cyan = vec3<f32>(0.212, 0.961, 0.784);  // #36f5c8
    let amber = vec3<f32>(1.000, 0.408, 0.173); // #ff682c
    let filament = vec3<f32>(0.90, 0.34, 0.11);

    let gx = (gid.x + (gid.y & 2u)) & 3u;
    let gy = gid.y & 3u;
    let mesh_mask = select(1.0, 0.92, gx == 0u || gy == 0u);

    let f0 = exp(-pow((uv.y - 0.16) * 160.0, 2.0));
    let f1 = exp(-pow((uv.y - 0.50) * 160.0, 2.0));
    let f2 = exp(-pow((uv.y - 0.84) * 160.0, 2.0));
    let fil_col = filament * (f0 + f1 + f2) * 0.22;

    var col = bg;

    // Main Graphic Stage (px: 44..904, py: 26..212): 10-band RTA dot-matrix + overlaid 3-band EQ spline
    let sx0 = 44.0;
    let sx1 = 904.0;
    let sw = sx1 - sx0;
    let sy0 = 26.0;
    let sy1 = 212.0;
    let sh = sy1 - sy0;

    if (px >= sx0 && px < sx1 && py >= sy0 && py <= sy1) {
        let gu = (px - sx0) / sw;
        let gv = (sy1 - py) / sh; // 0 bottom -> 1 top

        // Horizontal dB reference grid ticks (-12, -6, 0, +6, +12 dB)
        for (var t = 0; t < 5; t = t + 1) {
            let ty = 0.08 + f32(t) * 0.21;
            if (abs(gv - ty) < 0.008) {
                let dash = (i32(px) & 7) < 4;
                if (dash) {
                    col += cyan * select(0.10, 0.26, t == 2);
                }
            }
        }

        // 10-band high-res dot-matrix RTA spectrum bars surging beneath the spline
        let bi_f = floor(gu * 10.0);
        let bi = i32(clamp(bi_f, 0.0, 9.0));
        let bx = fract(gu * 10.0);

        let s_bin = i32(clamp((bi_f + 0.5) / 10.0 * 480.0, 0.0, 511.0));
        let raw_fft = safe_fin(textureLoad(t_audio_data, vec2<i32>(s_bin, 0), 0).b);
        let level = clamp(max(read12(u_vfd.band_levels_12, bi), raw_fft * 0.90), 0.05, 1.0);
        let peak = clamp(read12(u_vfd.peak_holds_12, bi), level, 0.99);

        // 3x22 crisp phosphor dot-matrix grid per wide spectrum column
        let dot_x = fract(bx * 5.0);
        let num_rows = 22.0;
        let row_idx = floor(gv * num_rows);
        let row_f = fract(gv * num_rows);
        let row_thr = (row_idx + 0.5) / num_rows;

        if (bx > 0.12 && bx < 0.88 && dot_x > 0.20 && dot_x < 0.80 && row_f > 0.22 && row_f < 0.82) {
            let lit = row_thr <= level;
            let is_peak = abs(row_thr - peak) < (0.55 / num_rows);
            let ghost = cyan * 0.058;
            var cell_col = select(ghost, cyan * (1.28 + 0.58 * row_thr), lit);
            if (is_peak) {
                cell_col = cyan * 2.55;
            }
            col = bg + cell_col * mesh_mask;
        }

        // Overlaid continuous coral-amber (#ff682c) 3-band Parametric EQ spline curve
        let eq_v = clamp(catmull_eq(gu), -1.0, 1.0);
        let eq_y = 0.5 + eq_v * 0.42;
        let d_curve = abs(gv - eq_y);
        let spline_core = exp(-pow(d_curve * 55.0, 2.0));
        let spline_halo = exp(-pow(d_curve * 16.0, 2.0)) * 0.34;
        col += amber * (spline_core * 2.95 + spline_halo);

        // Bright coral-amber diamond anchor nodes at Low / Mid / High parametric center frequencies
        for (var n = 0; n < 3; n = n + 1) {
            let node = u_vfd.para_nodes_3[n];
            let nu = clamp(node.x, 0.04, 0.96);
            let nv = 0.5 + clamp(node.y, -1.0, 1.0) * 0.42;
            let d_manh = abs(gu - nu) * 4.4 + abs(gv - nv);
            if (d_manh < 0.068) {
                let inner = smoothstep(0.068, 0.015, d_manh);
                col += amber * (2.6 * inner + 0.8);
            }
        }
    }

    // Left vertical border & dB axis tick pips
    if (px >= 34.0 && px <= 40.0 && py >= sy0 && py <= sy1) {
        let gv = (sy1 - py) / sh;
        for (var t = 0; t < 5; t = t + 1) {
            if (abs(gv - (0.08 + f32(t) * 0.21)) < 0.014) {
                col += cyan * 0.85;
            }
        }
    }

    // Bottom 10-band frequency legend
    for (var b = 0; b < 10; b = b + 1) {
        let bx0 = sx0 + f32(b) * (sw / 10.0) + 22.0;
        let fl = draw_text(px, py, bx0, 224.0, 2.2, 3.0, 3, 4, b);
        if (fl.x > 0.5) {
            col = mix(bg + cyan * 0.05, cyan * 1.48, fl.y) * mesh_mask;
        }
    }

    // Vertical split rule flanking right-hand optical/soundfield panel
    if (px >= 916.0 && px < 919.0 && py >= 16.0 && py <= 240.0) {
        col += cyan * 0.30;
    }

    // Right Panel: "OPTICAL 1 · 48.0 kHz"
    let t_opt = draw_text(px, py, 932.0, 24.0, 2.6, 4.0, 20, 0, 0);
    if (t_opt.x > 0.5) {
        col = mix(bg + cyan * 0.06, cyan * 2.15, t_opt.y) * mesh_mask;
    }

    // Active Soundfield Venue framed phosphor badge
    let venue_code = i32(round(u_vfd.status_a.w));
    let surr_on = u_vfd.status_a.z > 0.5;
    if (px >= 932.0 && px <= 1252.0 && py >= 66.0 && py <= 120.0) {
        let on_edge = px < 936.0 || px > 1248.0 || py < 70.0 || py > 116.0;
        if (on_edge) {
            col += select(cyan * 0.16, cyan * 1.95, surr_on);
        } else {
            let vt = draw_text(px, py, 962.0, 80.0, 3.6, 6.0, 7, 2, venue_code);
            if (vt.x > 0.5) {
                col = mix(bg + cyan * 0.06, select(cyan * 1.4, cyan * 2.4, surr_on), vt.y) * mesh_mask;
            }
        }
    }

    // "3-BAND P.EQ" illuminated coral-amber badge
    if (px >= 932.0 && px <= 1190.0 && py >= 136.0 && py <= 174.0) {
        let on_edge = px < 935.0 || px > 1187.0 || py < 139.0 || py > 171.0;
        if (on_edge) {
            col += amber * 1.95;
        } else {
            let pt = draw_text(px, py, 948.0, 146.0, 2.8, 4.5, 11, 1, 0);
            if (pt.x > 0.5) {
                col = mix(bg + amber * 0.06, amber * 2.45, pt.y) * mesh_mask;
            }
        }
    }

    // Master Volume Ladder
    let vol_norm = clamp(u_vfd.status_b.x, 0.0, 1.0);
    let vt_lbl = draw_text(px, py, 932.0, 198.0, 2.5, 3.5, 3, 3, 0);
    if (vt_lbl.x > 0.5) {
        col = mix(bg + cyan * 0.05, cyan * 1.55, vt_lbl.y) * mesh_mask;
    }
    if (px >= 992.0 && px <= 1250.0 && py >= 198.0 && py <= 218.0) {
        let vu = (px - 992.0) / 258.0;
        let seg_f = fract(vu * 20.0);
        if (seg_f > 0.16 && seg_f < 0.84) {
            let lit = vu <= vol_norm;
            let sc = select(cyan * 1.55, amber * 2.15, vu > 0.78);
            col = bg + select(cyan * 0.06, sc, lit) * mesh_mask;
        }
    }

    let bdr = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    if (bdr < 0.011) {
        col += cyan * 0.14;
    }

    col += fil_col;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_vfd.tuning, false), 1.0));
}
