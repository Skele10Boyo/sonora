// Bespoke 24-Band Narrowband Dual-Color Dot-Matrix VFD Compute Shader
// Target: 1280x256 Rgba16Float — 1992 Technics SH-GE90 Digital Sound Processor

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
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 57u: { return vec2<u32>(0x0F11110Eu, 0x0C0201u); } // 9
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0F1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A0Au); } // V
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

fn draw_badge(px: f32, py: f32, ox: f32, oy: f32, cell: f32, gap: f32, count: i32, kind: i32) -> vec2<f32> {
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
    let in_dot = select(0.0, 1.0, fx > 0.08 && fx < 0.92 && fy > 0.08 && fy < 0.92);
    var ch = 32u;
    if (kind == 0) {
        // "SH-GE90 · 24-BAND DSP" (21)
        switch (ci) {
            case 0: { ch = 83u; } case 1: { ch = 72u; } case 2: { ch = 45u; } case 3: { ch = 71u; }
            case 4: { ch = 69u; } case 5: { ch = 57u; } case 6: { ch = 48u; } case 7: { ch = 32u; }
            case 8: { ch = 183u; } case 9: { ch = 32u; } case 10: { ch = 50u; } case 11: { ch = 52u; }
            case 12: { ch = 45u; } case 13: { ch = 66u; } case 14: { ch = 65u; } case 15: { ch = 78u; }
            case 16: { ch = 68u; } case 17: { ch = 32u; } case 18: { ch = 68u; } case 19: { ch = 83u; }
            case 20: { ch = 80u; } default: {}
        }
    } else if (kind == 1) {
        // "HALL" (4)
        switch (ci) { case 0: { ch = 72u; } case 1: { ch = 65u; } case 2: { ch = 76u; } case 3: { ch = 76u; } default: {} }
    } else if (kind == 2) {
        // "LIVE" (4)
        switch (ci) { case 0: { ch = 76u; } case 1: { ch = 73u; } case 2: { ch = 86u; } case 3: { ch = 69u; } default: {} }
    } else if (kind == 3) {
        // "CLUB" (4)
        switch (ci) { case 0: { ch = 67u; } case 1: { ch = 76u; } case 2: { ch = 85u; } case 3: { ch = 66u; } default: {} }
    } else if (kind == 4) {
        // "DSP" (3)
        switch (ci) { case 0: { ch = 68u; } case 1: { ch = 83u; } case 2: { ch = 80u; } default: {} }
    } else {
        // "EQ" (2)
        switch (ci) { case 0: { ch = 69u; } case 1: { ch = 81u; } default: {} }
    }
    if (ch == 73u) {
        let c_i = i32(floor(cx / cell));
        let r_i = i32(floor(ly / cell));
        return vec2<f32>(in_dot, select(0.0, in_dot, r_i == 0 || r_i == 6 || c_i == 2));
    }
    if (ch == 85u) {
        let c_i = i32(floor(cx / cell));
        let r_i = i32(floor(ly / cell));
        return vec2<f32>(in_dot, select(0.0, in_dot, ((c_i == 0 || c_i == 4) && r_i < 6) || (r_i == 6 && c_i > 0 && c_i < 4)));
    }
    return vec2<f32>(in_dot, sample_dot(ch, i32(floor(cx / cell)), i32(floor(ly / cell))) * in_dot);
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

    let bg = vec3<f32>(0.0028, 0.0052, 0.0092);
    let cyan_blue = vec3<f32>(0.208, 0.910, 1.000); // #35e8ff
    let coral = vec3<f32>(1.000, 0.290, 0.149);     // #ff4a26
    let filament = vec3<f32>(0.88, 0.34, 0.10);

    let gx = (gid.x + (gid.y & 2u)) & 3u;
    let gy = gid.y & 3u;
    let mesh_mask = select(1.0, 0.90, gx == 0u || gy == 0u);
    let fil = filament * (
        exp(-pow((uv.y - 0.18) * 155.0, 2.0))
        + exp(-pow((uv.y - 0.50) * 155.0, 2.0))
        + exp(-pow((uv.y - 0.82) * 155.0, 2.0))
    ) * 0.20;

    var col = bg;

    // Header + Technics HALL / LIVE / CLUB / DSP / EQ phosphor badges
    let th = draw_badge(px, py, 28.0, 14.0, 2.4, 3.6, 21, 0);
    if (th.x > 0.5) { col = mix(bg + cyan_blue * 0.06, cyan_blue * 2.05, th.y) * mesh_mask; }

    let venue = i32(round(u_vfd.status_a.w));
    let hall_on = venue == 1;
    let live_on = venue == 5 || venue == 2;
    let club_on = venue == 3;
    let dsp_on = u_vfd.status_b.y < 0.5;

    for (var i = 0; i < 5; i = i + 1) {
        var bx0 = 688.0;
        var bw = 106.0;
        var blen = 4;
        var is_active = hall_on;
        switch (i) {
            case 1: { bx0 = 814.0; bw = 106.0; blen = 4; is_active = live_on; }
            case 2: { bx0 = 940.0; bw = 106.0; blen = 4; is_active = club_on; }
            case 3: { bx0 = 1068.0; bw = 84.0; blen = 3; is_active = dsp_on; }
            case 4: { bx0 = 1172.0; bw = 74.0; blen = 2; is_active = true; }
            default: {}
        }
        let bx1 = bx0 + bw;
        if (px >= bx0 && px <= bx1 && py >= 12.0 && py <= 36.0) {
            let on_bdr = px < bx0 + 2.0 || px > bx1 - 2.0 || py < 14.0 || py > 34.0;
            let bc = select(cyan_blue * 0.22, select(coral * 2.4, cyan_blue * 2.2, i >= 3), is_active);
            if (on_bdr) { col += bc; }
            let tx_w = f32(blen) * 10.0 + f32(blen - 1) * 2.8;
            let bt = draw_badge(px, py, bx0 + (bw - tx_w) * 0.5, 17.0, 2.0, 2.8, blen, i + 1);
            if (bt.x > 0.5) {
                col = mix(bg + cyan_blue * 0.04, select(cyan_blue * 1.05, select(coral * 2.65, cyan_blue * 2.45, i >= 3), is_active), bt.y) * mesh_mask;
            }
        }
    }

    if (py >= 42.0 && py < 44.0 && px >= 22.0 && px <= 1258.0) { col += cyan_blue * 0.22; }

    // 24-Band Narrowband FFT/CQT Dot-Matrix Spectrum Analyzer + Glowing Coral EQ Target Curve Dots
    let rx0 = 28.0;
    let rw = 1224.0;
    let ry0 = 54.0;
    let ry1 = 228.0;
    if (px >= rx0 && px < rx0 + rw && py >= ry0 && py <= ry1) {
        let lx = (px - rx0) / rw;
        let bi_f = floor(lx * 24.0);
        let bi = i32(clamp(bi_f, 0.0, 23.0));
        let bx = fract(lx * 24.0);

        let s_bin = i32(clamp((bi_f + 0.5) / 24.0 * 490.0, 0.0, 511.0));
        let fft_mid = safe_fin(textureLoad(t_audio_data, vec2<i32>(s_bin, 0), 0).b);
        let cqt_v = textureLoad(t_audio_data, vec2<i32>(i32(clamp(lx * 511.0, 0.0, 511.0)), 3), 0).r;
        let level = clamp(max(read24(u_vfd.levels_24, bi) * 0.88, max(fft_mid, cqt_v) * 0.78), 0.0, 0.90);
        let peak = clamp(max(read24(u_vfd.peaks_24, bi), select(0.0, level + 0.05, level > 0.004)), level, 0.97);
        let eq_norm = clamp(read24(u_vfd.eq_markers_24, bi), -1.0, 1.0);
        let eq_y = 0.5 + eq_norm * 0.42;

        let ny = (ry1 - py) / (ry1 - ry0);
        let segs = 18.0;
        let seg_y = fract(ny * segs);
        let seg_thr = (floor(ny * segs) + 0.5) / segs;

        if (bx > 0.16 && bx < 0.84 && seg_y > 0.22 && seg_y < 0.84) {
            let lit = seg_thr <= level;
            let is_pk = (peak > 0.004) && abs(seg_thr - peak) < (0.55 / segs);
            var seg_col = select(cyan_blue * 0.05, cyan_blue * (1.85 + 0.50 * seg_thr), lit);
            if (is_pk) { seg_col = coral * 2.55; }
            col = bg + seg_col * mesh_mask;
        }

        // Signature Technics SH-GE90 glowing coral-red round EQ target dot along the 24 columns
        let d_dot = length(vec2<f32>((bx - 0.5) * 0.65, ny - eq_y));
        if (d_dot < 0.046) {
            let glow = exp(-d_dot * d_dot * 900.0);
            col += coral * (1.55 + 1.85 * glow) * mesh_mask;
        }

        if (abs(ny - 0.5) < 0.006 && (i32(px) & 7) < 4) {
            col += cyan_blue * 0.22;
        }
    }

    let bdr = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    if (bdr < 0.012) { col += cyan_blue * 0.16; }

    col += fil;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_vfd.tuning, false), 1.0));
}
