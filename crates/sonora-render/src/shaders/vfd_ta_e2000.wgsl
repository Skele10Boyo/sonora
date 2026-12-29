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

fn sd_round_box_2d(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn draw_text(px: f32, py: f32, ox: f32, oy: f32, cell: f32, gap: f32, count: i32, kind: i32, arg: i32) -> vec2<f32> {
    let pitch = cell * 5.0 + gap;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < -1.0 || ly < -1.0 || ly >= cell * 7.0 + 1.0) { return vec2<f32>(0.0); }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= count) { return vec2<f32>(0.0); }
    let cx = lx - f32(ci) * pitch;
    if (cx < -0.5 || cx >= cell * 5.0 + 0.5) { return vec2<f32>(0.0); }
    let col_i = i32(floor(cx / cell));
    let row_i = i32(floor(ly / cell));
    if (col_i < 0 || col_i > 4 || row_i < 0 || row_i > 6) { return vec2<f32>(0.0); }

    let fx = fract(max(cx, 0.0) / cell);
    let fy = fract(max(ly, 0.0) / cell);
    // Smooth sub-pixel SDF rounded vacuum-phosphor dot with subtle phosphor bridging
    let d_dot = length((vec2<f32>(fx, fy) - vec2<f32>(0.5, 0.5)) * cell) - cell * 0.41;
    let cov = 1.0 - smoothstep(-0.60, 0.60, d_dot);
    if (cov <= 0.001) { return vec2<f32>(0.0); }

    var ch = 32u;
    if (kind == 0) { ch = optical_char(ci); }
    else if (kind == 1) { ch = peq_char(ci); }
    else if (kind == 2) { ch = venue_char(arg, ci); }
    else if (kind == 3) { ch = vol_char(ci); }
    else { ch = band_label_char(arg, ci); }
    let lit = sample_dot(ch, col_i, row_i);
    // Gentle horizontal phosphor bridge between adjacent lit dots
    let lit_l = select(0.0, sample_dot(ch, col_i - 1, row_i), fx < 0.25);
    let lit_r = select(0.0, sample_dot(ch, col_i + 1, row_i), fx > 0.75);
    let bridge = max(lit_l * (1.0 - smoothstep(0.0, 0.25, fx)), lit_r * smoothstep(0.75, 1.0, fx)) * lit * 0.35;
    let on_cov = clamp(lit * cov + bridge, 0.0, 1.0);
    return vec2<f32>(cov, on_cov);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let fw = max(f32(dims.x), 1.0);
    let fh = max(f32(dims.y), 1.0);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let uv = vec2<f32>(px / fw, py / fh);

    // Single uniform 1:1 pixel scale so glyphs, badges & diamonds never stretch vertically
    let u_sc = clamp(min(fw / 1280.0, fh / 360.0), 0.55, 3.0);

    let bg = vec3<f32>(0.0025, 0.006, 0.009);
    let cyan = vec3<f32>(0.212, 0.961, 0.784);  // #36f5c8
    let amber = vec3<f32>(1.000, 0.408, 0.173); // #ff682c
    let filament = vec3<f32>(0.90, 0.34, 0.11);

    let gx = (gid.x + (gid.y & 2u)) & 3u;
    let gy = gid.y & 3u;
    let mesh_mask = select(1.0, 0.93, gx == 0u || gy == 0u);

    let f0 = exp(-pow((uv.y - 0.16) * 260.0, 2.0));
    let f1 = exp(-pow((uv.y - 0.50) * 260.0, 2.0));
    let f2 = exp(-pow((uv.y - 0.84) * 260.0, 2.0));
    let fil_col = filament * (f0 + f1 + f2) * 0.14;

    var col = bg;

    let pad_x = clamp(fw * 0.028, 22.0, 56.0);
    let pad_y = clamp(fh * 0.055, 22.0, 56.0);
    let panel_w = clamp(300.0 * u_sc, 240.0, fw * 0.27);
    let split_x = fw - pad_x - panel_w - 18.0 * u_sc;
    let panel_x0 = split_x + 18.0 * u_sc;
    let panel_x1 = fw - pad_x;

    let sx0 = pad_x + 14.0 * u_sc;
    let sx1 = split_x - 18.0 * u_sc;
    let sw = max(sx1 - sx0, 64.0);
    let legend_h = 26.0 * u_sc;
    let sy0 = pad_y;
    let sy1 = fh - pad_y - legend_h;
    let sh = max(sy1 - sy0, 64.0);

    // Main Graphic Stage: 10-band native-DPI SDF dot-matrix RTA + overlaid 3-band EQ spline
    if (px >= sx0 - 4.0 && px < sx1 + 4.0 && py >= sy0 - 4.0 && py <= sy1 + 4.0) {
        let gu = clamp((px - sx0) / sw, 0.0, 0.9999);
        let gv = clamp((sy1 - py) / sh, 0.0, 1.0);

        // Horizontal dB reference grid ticks (-12, -6, 0, +6, +12 dB)
        for (var t = 0; t < 5; t = t + 1) {
            let ty_px = sy1 - (0.08 + f32(t) * 0.21) * sh;
            let d_ty = abs(py - ty_px);
            if (d_ty < 1.2 && px >= sx0 && px < sx1) {
                let dash = fract(px / (10.0 * u_sc)) < 0.5;
                if (dash) {
                    let lm = 1.0 - smoothstep(0.35, 1.15, d_ty);
                    col += cyan * select(0.08, 0.20, t == 2) * lm;
                }
            }
        }

        // 10-band high-res SDF dot-matrix RTA spectrum bars
        let bi_f = floor(gu * 10.0);
        let bi = i32(clamp(bi_f, 0.0, 9.0));
        let bx = fract(gu * 10.0);

        let s_bin = i32(clamp((bi_f + 0.5) / 10.0 * 480.0, 0.0, 511.0));
        let raw_fft = safe_fin(textureLoad(t_audio_data, vec2<i32>(s_bin, 0), 0).b);
        let level = clamp(max(read12(u_vfd.band_levels_12, bi), raw_fft * 0.90), 0.0, 1.0);
        let peak = clamp(read12(u_vfd.peak_holds_12, bi), level, 0.99);

        let col_w_px = sw / 10.0;
        let inner_col_w = col_w_px * 0.78;
        let bx_c = (bx - 0.5) * col_w_px;
        let num_rows = clamp(round(sh / max(13.0 * u_sc, 9.0)), 22.0, 38.0);
        let row_h_px = sh / num_rows;
        let row_idx = floor(gv * num_rows);
        let row_f = fract(gv * num_rows);
        let row_thr = (row_idx + 0.5) / num_rows;

        if (abs(bx_c) < inner_col_w * 0.52 && gv >= 0.0 && gv <= 1.0) {
            let dot_w = inner_col_w / 3.0;
            let dot_local_x = (fract((bx_c / inner_col_w + 0.5) * 3.0) - 0.5) * dot_w;
            let dot_local_y = (row_f - 0.5) * row_h_px;
            let d_seg = sd_round_box_2d(
                vec2<f32>(dot_local_x, dot_local_y),
                vec2<f32>(dot_w * 0.34, row_h_px * 0.32),
                min(dot_w, row_h_px) * 0.14,
            );
            let seg_cov = 1.0 - smoothstep(-0.65, 0.65, d_seg);
            if (seg_cov > 0.001) {
                let lit = (level > 0.004) && (row_thr <= level);
                let is_peak = (peak > 0.004) && (abs(row_thr - peak) < (0.55 / num_rows));
                let ghost = cyan * 0.052;
                var cell_col = select(ghost, cyan * (1.18 + 0.52 * row_thr), lit);
                if (is_peak) {
                    cell_col = cyan * 2.25;
                }
                col = mix(col, bg + cell_col * mesh_mask, seg_cov);
            }
        }

        // Overlaid continuous coral-amber (#ff682c) 3-band Parametric EQ spline curve
        let eq_v = clamp(catmull_eq(gu), -1.0, 1.0);
        let eq_flat = (u_vfd.status_b.y > 0.5) && (abs(eq_v) < 0.006);
        let eq_y_px = sy1 - (0.5 + eq_v * 0.42) * sh;
        let d_curve_px = abs(py - eq_y_px);
        if (eq_flat) {
            let core_f = exp(-pow(d_curve_px / max(1.05 * u_sc, 1.0), 2.0));
            let halo_f = exp(-pow(d_curve_px / max(4.2 * u_sc, 3.0), 2.0)) * 0.14;
            col += amber * (core_f * 0.42 + halo_f);
        } else {
            let core_a = exp(-pow(d_curve_px / max(1.5 * u_sc, 1.2), 2.0));
            let halo_a = exp(-pow(d_curve_px / max(7.5 * u_sc, 5.0), 2.0)) * 0.24;
            col += amber * (core_a * 1.95 + halo_a);
        }

        // 1:1 native-pixel symmetric coral-amber diamond anchor nodes
        let diam_r = 10.0 * u_sc;
        for (var n = 0; n < 3; n = n + 1) {
            let node = u_vfd.para_nodes_3[n];
            let nu_px = sx0 + clamp(node.x, 0.0, 0.96) * sw;
            let nv_px = sy1 - (0.5 + clamp(node.y, -1.0, 1.0) * 0.42) * sh;
            let d_manh = abs(px - nu_px) + abs(py - nv_px);
            if (d_manh < diam_r + 1.5) {
                let dm = 1.0 - smoothstep(diam_r - 0.8, diam_r + 0.8, d_manh);
                let bright = select(1.85, 0.52, eq_flat);
                col += amber * bright * dm;
            }
        }
    }

    // Left vertical dB axis tick pips
    if (px >= pad_x && px <= pad_x + 7.0 * u_sc && py >= sy0 && py <= sy1) {
        for (var t = 0; t < 5; t = t + 1) {
            let ty_px = sy1 - (0.08 + f32(t) * 0.21) * sh;
            if (abs(py - ty_px) < 1.8 * u_sc) {
                col += cyan * 0.72;
            }
        }
    }

    // Bottom 10-band frequency legend (1:1 aspect ratio)
    let lbl_cell = 2.15 * u_sc;
    let lbl_gap = 2.6 * u_sc;
    let lbl_pitch = lbl_cell * 5.0 + lbl_gap;
    let lbl_y = sy1 + (legend_h - lbl_cell * 7.0) * 0.65;
    for (var b = 0; b < 10; b = b + 1) {
        let ch_cnt = select(2, 3, b == 2 || b == 3 || b == 4 || b == 9);
        let tw = f32(ch_cnt) * lbl_pitch - lbl_gap;
        let bx0 = sx0 + (f32(b) + 0.5) * (sw / 10.0) - tw * 0.5;
        let fl = draw_text(px, py, bx0, lbl_y, lbl_cell, lbl_gap, ch_cnt, 4, b);
        if (fl.x > 0.01) {
            col = mix(col, bg + cyan * 1.42 * mesh_mask, fl.y);
        }
    }

    // Vertical split rule flanking right-hand optical/soundfield panel
    let d_split = abs(px - split_x);
    if (d_split < 1.5 && py >= pad_y && py <= fh - pad_y) {
        let sm = 1.0 - smoothstep(0.4, 1.4, d_split);
        col += cyan * 0.28 * sm;
    }

    // Right Panel: "OPTICAL 1 · 48.0 kHz" auto-fitted cleanly with right margin
    let opt_gap_ratio = 0.85;
    let max_opt_cell = (panel_w - 8.0) / (20.0 * 5.0 + 19.0 * opt_gap_ratio);
    let cell_opt = min(2.35 * u_sc, max_opt_cell);
    let gap_opt = cell_opt * opt_gap_ratio;
    let opt_tw = 20.0 * cell_opt * 5.0 + 19.0 * gap_opt;
    let opt_x = panel_x0 + (panel_w - opt_tw) * 0.5;
    let opt_y = pad_y + 10.0 * u_sc;
    let t_opt = draw_text(px, py, opt_x, opt_y, cell_opt, gap_opt, 20, 0, 0);
    if (t_opt.x > 0.01) {
        col = mix(col, bg + cyan * 1.85 * mesh_mask, t_opt.y);
    }

    // Active Soundfield Venue framed phosphor badge
    let venue_code = i32(round(u_vfd.status_a.w));
    let surr_on = u_vfd.status_a.z > 0.5;
    let b1_y0 = pad_y + sh * 0.22;
    let b1_h = clamp(62.0 * u_sc, 44.0, sh * 0.24);
    let b1_c = vec2<f32>((panel_x0 + panel_x1) * 0.5, b1_y0 + b1_h * 0.5);
    let d_b1 = sd_round_box_2d(vec2<f32>(px, py) - b1_c, vec2<f32>(panel_w * 0.5, b1_h * 0.5), 4.0 * u_sc);
    if (abs(d_b1) < 2.2 * u_sc) {
        let bm = 1.0 - smoothstep(0.6 * u_sc, 1.8 * u_sc, abs(d_b1));
        col += select(cyan * 0.22, cyan * 1.75, surr_on) * bm;
    }
    let cell_v = min(3.4 * u_sc, (panel_w - 28.0 * u_sc) / (7.0 * 5.0 + 6.0 * 1.0));
    let gap_v = cell_v * 1.0;
    let v_tw = 7.0 * cell_v * 5.0 + 6.0 * gap_v;
    let vt = draw_text(px, py, b1_c.x - v_tw * 0.5, b1_c.y - cell_v * 3.5, cell_v, gap_v, 7, 2, venue_code);
    if (vt.x > 0.01) {
        col = mix(col, bg + select(cyan * 1.35, cyan * 2.25, surr_on) * mesh_mask, vt.y);
    }

    // "3-BAND P.EQ" illuminated coral-amber badge
    let b2_y0 = b1_y0 + b1_h + 22.0 * u_sc;
    let b2_h = clamp(48.0 * u_sc, 36.0, sh * 0.19);
    let b2_c = vec2<f32>((panel_x0 + panel_x1) * 0.5, b2_y0 + b2_h * 0.5);
    let d_b2 = sd_round_box_2d(vec2<f32>(px, py) - b2_c, vec2<f32>(panel_w * 0.5, b2_h * 0.5), 4.0 * u_sc);
    if (abs(d_b2) < 2.0 * u_sc) {
        let bm2 = 1.0 - smoothstep(0.6 * u_sc, 1.6 * u_sc, abs(d_b2));
        col += amber * 1.55 * bm2;
    }
    let cell_p = min(2.6 * u_sc, (panel_w - 26.0 * u_sc) / (11.0 * 5.0 + 10.0 * 0.85));
    let gap_p = cell_p * 0.85;
    let p_tw = 11.0 * cell_p * 5.0 + 10.0 * gap_p;
    let pt = draw_text(px, py, b2_c.x - p_tw * 0.5, b2_c.y - cell_p * 3.5, cell_p, gap_p, 11, 1, 0);
    if (pt.x > 0.01) {
        col = mix(col, bg + amber * 2.15 * mesh_mask, pt.y);
    }

    // Master Volume Ladder
    let vol_norm = clamp(u_vfd.status_b.x, 0.0, 1.0);
    let vol_cy = sy1 - 14.0 * u_sc;
    let cell_vol = 2.2 * u_sc;
    let gap_vol = 2.4 * u_sc;
    let vt_lbl = draw_text(px, py, panel_x0, vol_cy - cell_vol * 3.5, cell_vol, gap_vol, 3, 3, 0);
    if (vt_lbl.x > 0.01) {
        col = mix(col, bg + cyan * 1.48 * mesh_mask, vt_lbl.y);
    }
    let vx0 = panel_x0 + 3.0 * (cell_vol * 5.0 + gap_vol) + 10.0 * u_sc;
    let vx1 = panel_x1;
    let vw = max(vx1 - vx0, 40.0);
    let vh = clamp(22.0 * u_sc, 16.0, 34.0);
    if (px >= vx0 && px <= vx1 && abs(py - vol_cy) <= vh * 0.52) {
        let vu = (px - vx0) / vw;
        let seg_p = vw / 20.0;
        let slx = (fract(vu * 20.0) - 0.5) * seg_p;
        let d_vs = sd_round_box_2d(vec2<f32>(slx, py - vol_cy), vec2<f32>(seg_p * 0.34, vh * 0.44), 1.5);
        let vm = 1.0 - smoothstep(-0.6, 0.6, d_vs);
        if (vm > 0.001) {
            let lit = (vol_norm > 0.004) && (vu <= vol_norm);
            let sc = select(cyan * 1.48, amber * 1.95, vu > 0.78);
            col = mix(col, bg + select(cyan * 0.055, sc, lit) * mesh_mask, vm);
        }
    }

    // Crisp 1.5px glass perimeter hairline inside viewport
    let bdr_px = min(min(px, fw - px), min(py, fh - py));
    if (bdr_px < 2.2) {
        let bm = 1.0 - smoothstep(0.6, 1.8, bdr_px);
        col += cyan * 0.14 * bm;
    }

    col += fil_col;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_vfd.tuning, false), 1.0));
}
