// Bespoke 11-Band Emerald & Amber-Red Solid-State Spectrum Matrix Shader
// Target: 1024x256 Rgba16Float — Alpine 3331 (Late-1980s 1-DIN Extruded Faceplate)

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

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 183u: { return vec2<u32>(0x0C0C0000u, 0x000000u); } // ·
        case 48u: { return vec2<u32>(0x1513110Eu, 0x0E1119u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0601110Eu, 0x1F1008u); } // 2
        case 51u: { return vec2<u32>(0x0E01011Eu, 0x1E0101u); } // 3
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 65u: { return vec2<u32>(0x1F11110Eu, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn sample_dot(code: u32, col_i: i32, row_i: i32) -> f32 {
    if (col_i < 0 || col_i > 4 || row_i < 0 || row_i > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let b = select((bits.y >> (u32(row_i - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row_i) * 8u)) & 0xFFu, row_i < 4);
    return select(0.0, 1.0, ((b >> u32(4 - col_i)) & 1u) == 1u);
}

fn draw_alpine_str(px: f32, py: f32, ox: f32, oy: f32, cell_x: f32, cell_y: f32, gap: f32, count: i32, kind: i32) -> vec2<f32> {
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
        // "ALPINE 3331 · 11-BAND RTA" (25)
        switch (ci) {
            case 0: { ch = 65u; } case 1: { ch = 76u; } case 2: { ch = 80u; } case 3: { ch = 73u; }
            case 4: { ch = 78u; } case 5: { ch = 69u; } case 6: { ch = 32u; } case 7: { ch = 51u; }
            case 8: { ch = 51u; } case 9: { ch = 51u; } case 10: { ch = 49u; } case 11: { ch = 32u; }
            case 12: { ch = 183u; } case 13: { ch = 32u; } case 14: { ch = 49u; } case 15: { ch = 49u; }
            case 16: { ch = 45u; } case 17: { ch = 66u; } case 18: { ch = 65u; } case 19: { ch = 78u; }
            case 20: { ch = 68u; } case 21: { ch = 32u; } case 22: { ch = 82u; } case 23: { ch = 84u; }
            case 24: { ch = 65u; } default: {}
        }
    } else if (kind == 1) {
        // "EQ" (2)
        switch (ci) { case 0: { ch = 69u; } case 1: { ch = 81u; } default: {} }
    } else if (kind == 10) {
        // "31.5" (4)
        switch (ci) { case 0: { ch = 51u; } case 1: { ch = 49u; } case 2: { ch = 46u; } case 3: { ch = 53u; } default: {} }
    } else if (kind == 11) {
        // "63"
        switch (ci) { case 0: { ch = 54u; } case 1: { ch = 51u; } default: {} }
    } else if (kind == 12) {
        // "125"
        switch (ci) { case 0: { ch = 49u; } case 1: { ch = 50u; } case 2: { ch = 53u; } default: {} }
    } else if (kind == 13) {
        // "250"
        switch (ci) { case 0: { ch = 50u; } case 1: { ch = 53u; } case 2: { ch = 48u; } default: {} }
    } else if (kind == 14) {
        // "500"
        switch (ci) { case 0: { ch = 53u; } case 1: { ch = 48u; } case 2: { ch = 48u; } default: {} }
    } else if (kind == 15) {
        // "1K"
        switch (ci) { case 0: { ch = 49u; } case 1: { ch = 75u; } default: {} }
    } else if (kind == 16) {
        // "2K"
        switch (ci) { case 0: { ch = 50u; } case 1: { ch = 75u; } default: {} }
    } else if (kind == 17) {
        // "4K"
        switch (ci) { case 0: { ch = 52u; } case 1: { ch = 75u; } default: {} }
    } else if (kind == 18) {
        // "8K"
        switch (ci) { case 0: { ch = 56u; } case 1: { ch = 75u; } default: {} }
    } else if (kind == 19) {
        // "12K"
        switch (ci) { case 0: { ch = 49u; } case 1: { ch = 50u; } case 2: { ch = 75u; } default: {} }
    } else if (kind == 20) {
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

    let bg = vec3<f32>(0.0018, 0.0062, 0.0032);
    let emerald = vec3<f32>(0.045, 0.960, 0.240);   // #1ee878 Alpine Emerald (ACES-tuned)
    let amber_red = vec3<f32>(1.000, 0.175, 0.045); // #ff4a1c (ACES-tuned)
    let eq_pip_col = vec3<f32>(0.85, 1.00, 0.45);

    let mesh_mask = select(1.0, 0.92, (gid.y & 3u) == 0u);
    var col = bg;

    // Header (aspect-compensated for wide 6.65:1 Alpine display window)
    let hdr = draw_alpine_str(px, py, 28.0, 14.0, 2.0, 3.0, 3.4, 25, 0);
    if (hdr.x > 0.5) {
        col = mix(bg + emerald * 0.04, emerald * 1.55, hdr.y) * mesh_mask;
    }
    let eq_live = u_vfd.status_b.y < 0.5;
    if (px >= 908.0 && px <= 992.0 && py >= 12.0 && py <= 39.0) {
        let on_bdr = px < 911.0 || px > 989.0 || py < 15.0 || py > 36.0;
        if (on_bdr) {
            col += select(emerald * 0.22, emerald * 1.75, eq_live);
        }
        let ev = draw_alpine_str(px, py, 934.0, 16.0, 2.2, 2.8, 3.8, 2, 1);
        if (ev.x > 0.5) {
            col = mix(bg + emerald * 0.05, select(emerald * 0.55, emerald * 1.90, eq_live), ev.y) * mesh_mask;
        }
    }

    if (py >= 48.0 && py < 50.0 && px >= 24.0 && px <= 1000.0) {
        col += emerald * 0.28;
    }

    // 11-Band Discrete Rectangular Alpine Emerald / Amber-Red Solid-State Matrix
    let mx0 = 28.0;
    let mw = 968.0;
    let my0 = 58.0;
    let mh = 152.0;
    if (px >= mx0 && px < mx0 + mw && py >= my0 && py <= my0 + mh) {
        let u_m = (px - mx0) / mw;
        let v_m = 1.0 - (py - my0) / mh;
        let bi_f = floor(u_m * 11.0);
        let bi = i32(clamp(bi_f, 0.0, 10.0));
        let bx = fract(u_m * 11.0);

        // Center 0 dB hairline reference
        if (abs(v_m - 0.5) < 0.010) {
            col += emerald * 0.24;
        }

        let fft_bin = i32(clamp((bi_f + 0.5) / 11.0 * 475.0, 0.0, 511.0));
        let raw_fft = safe_fin(textureLoad(t_audio_data, vec2<i32>(fft_bin, 0), 0).b);
        let level = clamp(max(read16(u_vfd.levels_16, bi) * 0.96, raw_fft * 0.70), 0.0, 0.95);
        let peak = clamp(max(read16(u_vfd.peaks_16, bi), level), level, 0.99);
        let eq_m = clamp(0.5 + read16(u_vfd.eq_markers_16, bi) * 0.44, 0.05, 0.95);

        let segs = 14.0;
        let seg_i = floor(v_m * segs);
        let seg_f = fract(v_m * segs);
        let seg_thr = (seg_i + 0.5) / segs;

        if (bx > 0.14 && bx < 0.86 && seg_f > 0.17 && seg_f < 0.84) {
            let lit = seg_thr <= level;
            let is_pk = (peak > 0.004) && abs(seg_thr - peak) < (0.50 / segs);
            let is_eq = abs(seg_thr - eq_m) < (0.45 / segs);
            let is_top = seg_thr > 0.74;
            var seg_c = select(emerald * 0.06, amber_red * 0.055, is_top);
            if (lit) {
                seg_c = select(emerald * (1.28 + 0.42 * seg_thr), amber_red * 2.15, is_top);
            }
            if (is_pk) {
                seg_c = amber_red * 2.65;
            }
            if (is_eq && bx > 0.24 && bx < 0.76) {
                seg_c = max(seg_c, eq_pip_col * 1.45);
            }
            col = bg + seg_c * mesh_mask;
        }
    }

    // 11 ISO Frequency Labels ("31.5" .. "16K")
    if (py >= 220.0 && py <= 246.0 && px >= mx0 && px < mx0 + mw) {
        let cell_w = mw / 11.0;
        let bi = i32(clamp(floor((px - mx0) / cell_w), 0.0, 10.0));
        let cx = mx0 + f32(bi) * cell_w;
        var cnt = 2;
        if (bi == 0) { cnt = 4; }
        else if (bi == 2 || bi == 3 || bi == 4 || bi == 9 || bi == 10) { cnt = 3; }
        let lw = f32(cnt) * (1.8 * 5.0 + 2.4) - 2.4;
        let ox = cx + (cell_w - lw) * 0.5;
        let fv = draw_alpine_str(px, py, ox, 222.0, 1.8, 2.7, 2.4, cnt, 10 + bi);
        if (fv.x > 0.5) {
            col = mix(bg + emerald * 0.04, emerald * 1.75, fv.y) * mesh_mask;
        }
    }

    let bdr = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    if (bdr < 0.014) {
        col += emerald * 0.16;
    }

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_vfd.tuning, false), 1.0));
}
