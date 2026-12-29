// Bespoke Dual 10+10-Band True-Stereo Computerized RTA/EQ VFD Compute Shader
// Target: 1280x256 Rgba16Float — 1989 Sony SEQ-333ES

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
    status_a: vec4<f32>, // [dbfb_active, dbfb_gain_norm, surround_active, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_peak_meter, r_peak_meter]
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
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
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
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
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

fn text_char(kind: i32, i: i32, arg: i32) -> u32 {
    if (kind == 0) {
        // "LEFT CH · 10-BAND RTA" (21)
        switch (i) {
            case 0: { return 76u; } case 1: { return 69u; } case 2: { return 70u; } case 3: { return 84u; }
            case 4: { return 32u; } case 5: { return 67u; } case 6: { return 72u; } case 7: { return 32u; }
            case 8: { return 183u; } case 9: { return 32u; } case 10: { return 49u; } case 11: { return 48u; }
            case 12: { return 45u; } case 13: { return 66u; } case 14: { return 65u; } case 15: { return 78u; }
            case 16: { return 68u; } case 17: { return 32u; } case 18: { return 82u; } case 19: { return 84u; }
            case 20: { return 65u; }
            default: { return 32u; }
        }
    } else if (kind == 1) {
        // "RIGHT CH · 10-BAND RTA" (22)
        switch (i) {
            case 0: { return 82u; } case 1: { return 73u; } case 2: { return 71u; } case 3: { return 72u; }
            case 4: { return 84u; } case 5: { return 32u; } case 6: { return 67u; } case 7: { return 72u; }
            case 8: { return 32u; } case 9: { return 183u; } case 10: { return 32u; } case 11: { return 49u; }
            case 12: { return 48u; } case 13: { return 45u; } case 14: { return 66u; } case 15: { return 65u; }
            case 16: { return 78u; } case 17: { return 68u; } case 18: { return 32u; } case 19: { return 82u; }
            case 20: { return 84u; } case 21: { return 65u; }
            default: { return 32u; }
        }
    } else if (kind == 2) {
        // "SEQ-333ES" (9)
        switch (i) {
            case 0: { return 83u; } case 1: { return 69u; } case 2: { return 81u; } case 3: { return 45u; }
            case 4: { return 51u; } case 5: { return 51u; } case 6: { return 51u; } case 7: { return 69u; }
            case 8: { return 83u; }
            default: { return 32u; }
        }
    } else if (kind == 3) {
        // dB scale: "+12", "  0", "-12"
        if (arg == 0) {
            switch (i) { case 0: { return 43u; } case 1: { return 49u; } case 2: { return 50u; } default: { return 32u; } }
        } else if (arg == 1) {
            switch (i) { case 1: { return 48u; } default: { return 32u; } }
        }
        switch (i) { case 0: { return 45u; } case 1: { return 49u; } case 2: { return 50u; } default: { return 32u; } }
    }
    // 10 ISO band labels: "31","63","125","250","500","1k","2k","4k","8k","16k"
    switch (arg) {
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
    let in_dot = 1.0 - smoothstep(0.32, 0.52, length(vec2<f32>(fx - 0.5, fy - 0.5)));
    let ch = text_char(kind, ci, arg);
    return vec2<f32>(in_dot, sample_dot(ch, i32(floor(cx / cell)), i32(floor(ly / cell))) * in_dot);
}

fn render_chamber(
    px: f32,
    py: f32,
    rx0: f32,
    rw: f32,
    slot_offset: i32,
    is_right: bool,
    cyan: vec3<f32>,
    coral: vec3<f32>,
    bg: vec3<f32>,
    mesh_mask: f32,
) -> vec3<f32> {
    let ry0 = 52.0;
    let ry1 = 216.0;
    var col = vec3<f32>(0.0);
    if (px < rx0 || px >= rx0 + rw || py < ry0 || py > ry1) {
        return col;
    }

    let lx = (px - rx0) / rw;
    let bi_f = floor(lx * 10.0);
    let bi = i32(clamp(bi_f, 0.0, 9.0));
    let bx = fract(lx * 10.0);

    let s_bin = i32(clamp((bi_f + 0.5) / 10.0 * 485.0, 0.0, 511.0));
    let raw_lr = textureLoad(t_audio_data, vec2<i32>(s_bin, 0), 0);
    let ch_fft = select(raw_lr.r, raw_lr.g, is_right);

    let level = clamp(max(read24(u_vfd.levels_24, slot_offset + bi) * 0.90, ch_fft * 0.85), 0.0, 0.90);
    let peak = clamp(max(read24(u_vfd.peaks_24, slot_offset + bi), select(0.0, level + 0.06, level > 0.004)), level, 0.97);
    let eq_norm = clamp(read24(u_vfd.eq_markers_24, slot_offset + bi), -1.0, 1.0);
    let eq_y = 0.5 + eq_norm * 0.42;

    let ny = (ry1 - py) / (ry1 - ry0);
    let num_segs = 18.0;
    let seg_idx = floor(ny * num_segs);
    let seg_y = fract(ny * num_segs);
    let seg_thr = (seg_idx + 0.5) / num_segs;

    let in_seg_y = seg_y > 0.22 && seg_y < 0.84;
    let in_bar_x = bx > 0.14 && bx < 0.86;
    if (in_bar_x && in_seg_y) {
        let dot_split = abs(bx - 0.5) > 0.05;
        let lit = seg_thr <= level;
        let is_peak = (peak > 0.004) && abs(seg_thr - peak) < (0.55 / num_segs);
        let ghost = cyan * 0.055;
        var seg_col = select(ghost, cyan * select(1.80, 2.25, seg_thr > 0.72), lit);
        if (is_peak) {
            seg_col = coral * 2.85;
        }
        if (!dot_split) {
            seg_col *= 0.24;
        }
        col = (bg + seg_col * mesh_mask);
    }

    // Glowing coral-red EQ target curve pip floating across each stereo column
    if (bx > 0.10 && bx < 0.90 && abs(ny - eq_y) < 0.028) {
        let pip_glow = 1.0 - smoothstep(0.008, 0.028, abs(ny - eq_y));
        col += coral * (1.85 + 0.95 * pip_glow) * mesh_mask;
    }

    // Subtle 0 dB hairline
    if (abs(ny - 0.5) < 0.008) {
        col += cyan * 0.18;
    }
    return col;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1280.0, _fh / 256.0);
    let px = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 640.0;
    let py = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 128.0;
    if (px < 0.0 || px >= 1280.0 || py < 0.0 || py >= 256.0) {
        let _mg = select(1.0, 0.92, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.003, 0.006, 0.009) * _mg, 1.0));
        return;
    }
    let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims);

    let bg = vec3<f32>(0.0022, 0.0062, 0.0082);
    let cyan = vec3<f32>(0.212, 0.961, 0.784);  // #36f5c8
    let coral = vec3<f32>(1.000, 0.298, 0.149); // #ff4c26
    let filament = vec3<f32>(0.90, 0.34, 0.10);

    let gx = (gid.x + (gid.y & 2u)) & 3u;
    let gy = gid.y & 3u;
    let mesh_mask = select(1.0, 0.90, gx == 0u || gy == 0u);
    let fil = filament * (
        exp(-pow((uv.y - 0.18) * 150.0, 2.0))
        + exp(-pow((uv.y - 0.50) * 150.0, 2.0))
        + exp(-pow((uv.y - 0.82) * 150.0, 2.0))
    ) * 0.22;

    var col = bg;

    // Headers
    let tl = draw_text(px, py, 32.0, 16.0, 2.3, 3.6, 21, 0, 0);
    if (tl.x > 0.5) { col = mix(bg + cyan * 0.05, cyan * 2.05, tl.y) * mesh_mask; }

    let tm = draw_text(px, py, 566.0, 14.0, 2.4, 3.8, 9, 2, 0);
    if (tm.x > 0.5) { col = mix(bg + coral * 0.06, coral * 2.35, tm.y) * mesh_mask; }

    let tr = draw_text(px, py, 740.0, 16.0, 2.3, 3.6, 22, 1, 0);
    if (tr.x > 0.5) { col = mix(bg + cyan * 0.05, cyan * 2.05, tr.y) * mesh_mask; }

    // Divider rule
    if (py >= 40.0 && py < 42.0 && px >= 20.0 && px <= 1260.0) { col += cyan * 0.20; }

    // Left Chamber: 10 bands (0..10) — strictly Left channel audio
    let lc = render_chamber(px, py, 28.0, 560.0, 0, false, cyan, coral, bg, mesh_mask);
    if (dot(lc, lc) > 0.0) { col = lc; }

    // Right Chamber: 10 bands (10..20) — strictly Right channel audio
    let rc = render_chamber(px, py, 692.0, 560.0, 10, true, cyan, coral, bg, mesh_mask);
    if (dot(rc, rc) > 0.0) { col = rc; }

    // Center calibrated +12 / 0 / -12 dB divider scale
    if ((px >= 596.0 && px < 598.0) || (px >= 682.0 && px < 684.0)) {
        if (py >= 48.0 && py <= 220.0) { col += cyan * 0.26; }
    }
    for (var s = 0; s < 3; s = s + 1) {
        let sy = 56.0 + f32(s) * 70.0;
        let sl = draw_text(px, py, 616.0, sy, 2.1, 2.8, 3, 3, s);
        if (sl.x > 0.5) { col = mix(bg + cyan * 0.05, cyan * 1.65, sl.y) * mesh_mask; }
    }

    // Band frequency legends beneath both 10-band chambers
    for (var b = 0; b < 10; b = b + 1) {
        let lx0 = 28.0 + f32(b) * 56.0 + 9.0;
        let rx0 = 692.0 + f32(b) * 56.0 + 9.0;
        let fl = draw_text(px, py, lx0, 226.0, 1.9, 2.3, 3, 4, b);
        if (fl.x > 0.5) { col = mix(bg + cyan * 0.05, cyan * 1.45, fl.y) * mesh_mask; }
        let fr = draw_text(px, py, rx0, 226.0, 1.9, 2.3, 3, 4, b);
        if (fr.x > 0.5) { col = mix(bg + cyan * 0.05, cyan * 1.45, fr.y) * mesh_mask; }
    }

    // Subtle smoked-glass border frame
    let bdr = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    if (bdr < 0.012) { col += cyan * 0.14; }

    col += fil;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_vfd.tuning, false), 1.0));
}
