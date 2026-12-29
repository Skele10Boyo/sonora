// Bespoke 9-Band Bi-Color Synthesized VFD Car Spectrum Equalizer Shader
// Target: 1024x256 Rgba16Float — Sony XE-744 (1-DIN Under-Dash Console Pod)

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CarWave03VfdUniform {
    levels_16: array<vec4<f32>, 4>,
    peaks_16: array<vec4<f32>, 4>,
    eq_markers_16: array<vec4<f32>, 4>,
    eq_curve_32: array<vec4<f32>, 8>,
    status_a: vec4<f32>, // [dbfb_on, dbfb_gain_norm, surround_on, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_meter, r_meter]
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: CarWave03VfdUniform;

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


fn read16(arr: array<vec4<f32>, 4>, i: i32) -> f32 {
    let idx = clamp(i, 0, 15);
    let v = arr[idx / 4];
    switch (idx % 4) {
        case 0: { return v.x; }
        case 1: { return v.y; }
        case 2: { return v.z; }
        default: { return v.w; }
    }
}

fn read32(arr: array<vec4<f32>, 8>, i: i32) -> f32 {
    let idx = clamp(i, 0, 31);
    let v = arr[idx / 4];
    switch (idx % 4) {
        case 0: { return v.x; }
        case 1: { return v.y; }
        case 2: { return v.z; }
        default: { return v.w; }
    }
}

fn sample_eq_curve(u: f32) -> f32 {
    let f = clamp(u, 0.0, 1.0) * 31.0;
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, 31);
    return mix(read32(u_vfd.eq_curve_32, i0), read32(u_vfd.eq_curve_32, i1), fract(f));
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 183u: { return vec2<u32>(0x0C0C0000u, 0x000000u); } // ·
        case 48u: { return vec2<u32>(0x1513110Eu, 0x0E1119u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0601110Eu, 0x1F1008u); } // 2
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 55u: { return vec2<u32>(0x0402011Fu, 0x080808u); } // 7
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 65u: { return vec2<u32>(0x1F11110Eu, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10100Fu, 0x1E0101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 87u: { return vec2<u32>(0x15111111u, 0x111B15u); } // W
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 89u: { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 90u: { return vec2<u32>(0x0402011Fu, 0x1F1008u); } // Z
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn sample_dot(code: u32, col_i: i32, row_i: i32) -> f32 {
    if (col_i < 0 || col_i > 4 || row_i < 0 || row_i > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let b = select((bits.y >> (u32(row_i - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row_i) * 8u)) & 0xFFu, row_i < 4);
    return select(0.0, 1.0, ((b >> u32(4 - col_i)) & 1u) == 1u);
}

fn draw_label(px: f32, py: f32, ox: f32, oy: f32, cell_x: f32, cell_y: f32, gap: f32, count: i32, kind: i32) -> vec2<f32> {
    let pitch = cell_x * 5.0 + gap;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= cell_y * 7.0) { return vec2<f32>(0.0); }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= count) { return vec2<f32>(0.0); }
    let cx = lx - f32(ci) * pitch;
    if (cx >= cell_x * 5.0) { return vec2<f32>(0.0); }
    let fx = fract(cx / cell_x);
    let fy = fract(ly / cell_y);
    let in_dot = 1.0 - smoothstep(0.32, 0.52, length(vec2<f32>(fx - 0.5, fy - 0.5)));
    var ch = 32u;
    if (kind == 0) {
        // "XE-744 · SYNTHESIZED EQ" (23)
        switch (ci) {
            case 0: { ch = 88u; } case 1: { ch = 69u; } case 2: { ch = 45u; } case 3: { ch = 55u; }
            case 4: { ch = 52u; } case 5: { ch = 52u; } case 6: { ch = 32u; } case 7: { ch = 183u; }
            case 8: { ch = 32u; } case 9: { ch = 83u; } case 10: { ch = 89u; } case 11: { ch = 78u; }
            case 12: { ch = 84u; } case 13: { ch = 72u; } case 14: { ch = 69u; } case 15: { ch = 83u; }
            case 16: { ch = 73u; } case 17: { ch = 90u; } case 18: { ch = 69u; } case 19: { ch = 68u; }
            case 20: { ch = 32u; } case 21: { ch = 69u; } case 22: { ch = 81u; } default: {}
        }
    } else if (kind == 1) {
        // "SUBW" (4)
        switch (ci) {
            case 0: { ch = 83u; } case 1: { ch = 85u; } case 2: { ch = 66u; } case 3: { ch = 87u; }
            default: {}
        }
    } else if (kind == 2) {
        // "MEM" (3)
        switch (ci) {
            case 0: { ch = 77u; } case 1: { ch = 69u; } case 2: { ch = 77u; } default: {}
        }
    } else if (kind == 3) {
        // "+12" (3)
        switch (ci) {
            case 0: { ch = 43u; } case 1: { ch = 49u; } case 2: { ch = 50u; } default: {}
        }
    } else if (kind == 4) {
        // "0DB" (3)
        switch (ci) {
            case 0: { ch = 48u; } case 1: { ch = 68u; } case 2: { ch = 66u; } default: {}
        }
    } else if (kind == 5) {
        // "-12" (3)
        switch (ci) {
            case 0: { ch = 45u; } case 1: { ch = 49u; } case 2: { ch = 50u; } default: {}
        }
    } else if (kind == 10) {
        // "60"
        switch (ci) { case 0: { ch = 54u; } case 1: { ch = 48u; } default: {} }
    } else if (kind == 11) {
        // "120"
        switch (ci) { case 0: { ch = 49u; } case 1: { ch = 50u; } case 2: { ch = 48u; } default: {} }
    } else if (kind == 12) {
        // "250"
        switch (ci) { case 0: { ch = 50u; } case 1: { ch = 53u; } case 2: { ch = 48u; } default: {} }
    } else if (kind == 13) {
        // "500"
        switch (ci) { case 0: { ch = 53u; } case 1: { ch = 48u; } case 2: { ch = 48u; } default: {} }
    } else if (kind == 14) {
        // "1K"
        switch (ci) { case 0: { ch = 49u; } case 1: { ch = 75u; } default: {} }
    } else if (kind == 15) {
        // "2K"
        switch (ci) { case 0: { ch = 50u; } case 1: { ch = 75u; } default: {} }
    } else if (kind == 16) {
        // "4K"
        switch (ci) { case 0: { ch = 52u; } case 1: { ch = 75u; } default: {} }
    } else if (kind == 17) {
        // "8K"
        switch (ci) { case 0: { ch = 56u; } case 1: { ch = 75u; } default: {} }
    } else if (kind == 18) {
        // "16K"
        switch (ci) { case 0: { ch = 49u; } case 1: { ch = 54u; } case 2: { ch = 75u; } default: {} }
    }
    return vec2<f32>(in_dot, sample_dot(ch, i32(floor(cx / cell_x)), i32(floor(ly / cell_y))) * in_dot);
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

    // Deep smoked vacuum tube background
    let bg = vec3<f32>(0.0022, 0.0075, 0.0082);
    let cyan_emerald = vec3<f32>(0.160, 0.960, 0.780); // #38ffd4 (ACES-tuned)
    let coral_red = vec3<f32>(1.000, 0.165, 0.048);    // #ff4826 (ACES-tuned)
    let filament = vec3<f32>(0.96, 0.34, 0.12);

    // Subtle phosphor anode mesh + glowing horizontal cathode filament wires
    let mesh_x = (gid.x + (gid.y & 2u)) & 3u;
    let mesh_y = gid.y & 3u;
    let mesh_mask = select(1.0, 0.90, mesh_x == 0u || mesh_y == 0u);
    let fil_glow = filament * (
        exp(-pow((uv.y - 0.24) * 145.0, 2.0))
        + exp(-pow((uv.y - 0.52) * 145.0, 2.0))
        + exp(-pow((uv.y - 0.78) * 145.0, 2.0))
    ) * 0.24;

    var col = bg;

    // Header bar
    let hdr = draw_label(px, py, 34.0, 14.0, 2.5, 2.9, 4.2, 23, 0);
    if (hdr.x > 0.5) {
        col = mix(bg + cyan_emerald * 0.04, cyan_emerald * 1.95, hdr.y) * mesh_mask;
    }

    // Status pills (SUBW & MEM)
    let sub_on = u_vfd.status_a.x > 0.5;
    if (px >= 756.0 && px <= 864.0 && py >= 12.0 && py <= 38.0) {
        let on_bdr = px < 758.0 || px > 862.0 || py < 14.0 || py > 36.0;
        if (on_bdr) {
            col += select(coral_red * 0.24, coral_red * 2.25, sub_on);
        }
        let sv = draw_label(px, py, 774.0, 16.0, 2.4, 2.6, 3.8, 4, 1);
        if (sv.x > 0.5) {
            col = mix(bg + coral_red * 0.05, select(coral_red * 0.55, coral_red * 2.75, sub_on), sv.y) * mesh_mask;
        }
    }
    let eq_live = u_vfd.status_b.y < 0.5;
    if (px >= 886.0 && px <= 986.0 && py >= 12.0 && py <= 38.0) {
        let on_bdr = px < 888.0 || px > 984.0 || py < 14.0 || py > 36.0;
        if (on_bdr) {
            col += select(cyan_emerald * 0.20, cyan_emerald * 2.10, eq_live);
        }
        let mv = draw_label(px, py, 910.0, 16.0, 2.4, 2.6, 3.8, 3, 2);
        if (mv.x > 0.5) {
            col = mix(bg + cyan_emerald * 0.05, select(cyan_emerald * 0.50, cyan_emerald * 2.20, eq_live), mv.y) * mesh_mask;
        }
    }

    if (py >= 46.0 && py < 48.0 && px >= 28.0 && px <= 996.0) {
        col += cyan_emerald * 0.26;
    }

    // Left dB scale ticks (+12, 0DB, -12)
    let p12 = draw_label(px, py, 24.0, 56.0, 1.8, 2.2, 2.5, 3, 3);
    if (p12.x > 0.5) { col = mix(col, cyan_emerald * 1.15, p12.y); }
    let zdb = draw_label(px, py, 24.0, 128.0, 1.8, 2.2, 2.5, 3, 4);
    if (zdb.x > 0.5) { col = mix(col, coral_red * 1.35, zdb.y); }
    let m12 = draw_label(px, py, 24.0, 200.0, 1.8, 2.2, 2.5, 3, 5);
    if (m12.x > 0.5) { col = mix(col, cyan_emerald * 1.15, m12.y); }

    // 9-band bi-color VFD spectrum analyzer + EQ curve pips
    let gx0 = 86.0;
    let gw = 900.0;
    let gy0 = 56.0;
    let gh = 158.0;
    if (px >= gx0 && px < gx0 + gw && py >= gy0 && py <= gy0 + gh) {
        let u_g = (px - gx0) / gw;
        let v_g = 1.0 - (py - gy0) / gh;

        // Horizontal reference grid lines (-12, -6, 0, +6, +12)
        let ref_y = abs(fract(v_g * 4.0 + 0.5) - 0.5);
        if (ref_y < 0.015) {
            col += cyan_emerald * select(0.11, 0.24, abs(v_g - 0.5) < 0.03);
        }

        let bi_f = floor(u_g * 9.0);
        let bi = i32(clamp(bi_f, 0.0, 8.0));
        let bx = fract(u_g * 9.0);

        let fft_bin = i32(clamp((bi_f + 0.5) / 9.0 * 465.0, 0.0, 511.0));
        let raw_fft = safe_fin(textureLoad(t_audio_data, vec2<i32>(fft_bin, 0), 0).b);
        let level = clamp(max(read16(u_vfd.levels_16, bi) * 0.96, raw_fft * 0.72), 0.0, 0.96);
        let peak = clamp(max(read16(u_vfd.peaks_16, bi), level), level, 0.99);
        let eq_p = clamp(0.5 + read16(u_vfd.eq_markers_16, bi) * 0.44, 0.04, 0.96);

        let segs = 18.0;
        let seg_i = floor(v_g * segs);
        let seg_f = fract(v_g * segs);
        let seg_thr = (seg_i + 0.5) / segs;

        // Discrete anode bars with 6% unlit anode ghost
        if (bx > 0.14 && bx < 0.86 && seg_f > 0.18 && seg_f < 0.85) {
            let lit = seg_thr <= level;
            let is_peak_cap = (peak > 0.004) && abs(seg_thr - peak) < (0.52 / segs);
            let is_eq_pip = abs(seg_thr - eq_p) < (0.48 / segs) && bx > 0.22 && bx < 0.78;
            let ghost = cyan_emerald * 0.06;
            var seg_col = ghost;
            if (lit) {
                seg_col = select(
                    cyan_emerald * (1.85 + 0.55 * seg_thr),
                    coral_red * 2.45,
                    seg_thr > 0.82
                );
            }
            if (is_peak_cap) {
                seg_col = coral_red * 2.95;
            }
            if (is_eq_pip) {
                seg_col = max(seg_col, coral_red * 1.95 + vec3<f32>(0.55, 0.22, 0.0));
            }
            col = bg + seg_col * mesh_mask;
        }

        // Overlaid continuous synthesized EQ transfer curve
        let eq_y = clamp(0.5 + sample_eq_curve(u_g) * 0.44, 0.0, 0.96);
        let curve_d = abs(v_g - eq_y);
        let curve_glow = exp(-pow(curve_d * 58.0, 2.0));
        col += vec3<f32>(1.00, 0.56, 0.22) * curve_glow * 1.35;
    }

    // Frequency scale footer ("60" .. "16K")
    if (py >= 224.0 && py <= 246.0 && px >= gx0 && px < gx0 + gw) {
        let cell_w = gw / 9.0;
        let bi = i32(clamp(floor((px - gx0) / cell_w), 0.0, 8.0));
        let cx = gx0 + f32(bi) * cell_w;
        var cnt = 2;
        var lkind = 10 + bi;
        if (bi == 1 || bi == 2 || bi == 3 || bi == 8) { cnt = 3; }
        let lw = f32(cnt) * (2.2 * 5.0 + 3.0) - 3.0;
        let ox = cx + (cell_w - lw) * 0.5;
        let fv = draw_label(px, py, ox, 226.0, 2.2, 2.5, 3.0, cnt, lkind);
        if (fv.x > 0.5) {
            col = mix(bg + cyan_emerald * 0.04, cyan_emerald * 1.65, fv.y) * mesh_mask;
        }
    }

    // Subtle smoked-glass border frame
    let bdr = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    if (bdr < 0.015) {
        col += cyan_emerald * 0.16;
    }

    col += fil_glow;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_vfd.tuning, false), 1.0));
}
