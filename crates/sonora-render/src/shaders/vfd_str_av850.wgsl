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
    stream_meta: vec4<u32>,
    rate_packed: vec4<u32>,
    footer_packed: array<vec4<u32>, 3>,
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

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 48u: { return vec2<u32>(0x1B19110Eu, 0x0E1113u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); } // 2
        case 51u: { return vec2<u32>(0x0601111Fu, 0x0E1101u); } // 3
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0F1111u); } // G
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A0Au); } // V
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 90u: { return vec2<u32>(0x0402011Fu, 0x1F1008u); } // Z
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

fn legato_char(i: i32) -> u32 {
    // "LEGATO LINEAR" (13)
    switch (i) {
        case 0: { return 76u; } case 1: { return 69u; } case 2: { return 71u; } case 3: { return 65u; }
        case 4: { return 84u; } case 5: { return 79u; } case 6: { return 32u; } case 7: { return 76u; }
        case 8: { return 73u; } case 9: { return 78u; } case 10: { return 69u; } case 11: { return 65u; }
        case 12: { return 82u; }
        default: { return 32u; }
    }
}

fn quartz_char(i: i32) -> u32 {
    // "QUARTZ LOCK" (11)
    switch (i) {
        case 0: { return 81u; } case 1: { return 85u; } case 2: { return 65u; } case 3: { return 82u; }
        case 4: { return 84u; } case 5: { return 90u; } case 6: { return 32u; } case 7: { return 76u; }
        case 8: { return 79u; } case 9: { return 67u; } case 10: { return 75u; }
        default: { return 32u; }
    }
}

fn min_char(i: i32) -> u32 {
    switch (i) { case 0: { return 77u; } case 1: { return 73u; } case 2: { return 78u; } default: { return 32u; } }
}

fn max_char(i: i32) -> u32 {
    switch (i) { case 0: { return 77u; } case 1: { return 65u; } case 2: { return 88u; } default: { return 32u; } }
}

fn bass_char(i: i32) -> u32 {
    switch (i) { case 0: { return 66u; } case 1: { return 65u; } case 2: { return 83u; } case 3: { return 83u; } default: { return 32u; } }
}

fn treble_char(i: i32) -> u32 {
    switch (i) { case 0: { return 84u; } case 1: { return 82u; } case 2: { return 69u; } case 3: { return 66u; } case 4: { return 76u; } case 5: { return 69u; } default: { return 32u; } }
}

fn band7_label(b: i32, i: i32) -> u32 {
    switch (b) {
        case 0: { if (i == 0) { return 54u; } if (i == 1) { return 51u; } return 32u; }
        case 1: { if (i == 0) { return 49u; } if (i == 1) { return 54u; } if (i == 2) { return 48u; } return 32u; }
        case 2: { if (i == 0) { return 52u; } if (i == 1) { return 48u; } if (i == 2) { return 48u; } return 32u; }
        case 3: { if (i == 0) { return 49u; } if (i == 1) { return 107u; } return 32u; }
        case 4: { if (i == 0) { return 50u; } if (i == 1) { return 46u; } if (i == 2) { return 53u; } if (i == 3) { return 107u; } return 32u; }
        case 5: { if (i == 0) { return 54u; } if (i == 1) { return 46u; } if (i == 2) { return 51u; } if (i == 3) { return 107u; } return 32u; }
        case 6: { if (i == 0) { return 49u; } if (i == 1) { return 54u; } if (i == 2) { return 107u; } return 32u; }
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
    var ch = 32u;
    if (kind == 0) { ch = legato_char(ci); }
    else if (kind == 1) { ch = quartz_char(ci); }
    else if (kind == 2) { ch = min_char(ci); }
    else if (kind == 3) { ch = max_char(ci); }
    else if (kind == 4) { ch = bass_char(ci); }
    else if (kind == 5) { ch = treble_char(ci); }
    else { ch = band7_label(arg, ci); }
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

    // Classic 1987 Sony turquoise-cyan (#30f0d0) + red-orange (#ff4824) split-anode VFD
    let bg = vec3<f32>(0.0025, 0.007, 0.0085);
    let turq = vec3<f32>(0.188, 0.941, 0.816);   // #30f0d0
    let red_or = vec3<f32>(1.000, 0.282, 0.141); // #ff4824
    let filament = vec3<f32>(0.92, 0.34, 0.11);

    let gx = (gid.x + (gid.y & 2u)) & 3u;
    let gy = gid.y & 3u;
    let mesh_mask = select(1.0, 0.90, gx == 0u || gy == 0u);

    let f0 = exp(-pow((uv.y - 0.19) * 145.0, 2.0));
    let f1 = exp(-pow((uv.y - 0.50) * 145.0, 2.0));
    let f2 = exp(-pow((uv.y - 0.80) * 145.0, 2.0));
    let fil_col = filament * (f0 + f1 + f2) * 0.26;

    var col = bg;

    // 1. Wide 7-band 14-segment Spectrum Analyzer columns (left 60%)
    let sx0 = 28.0;
    let sw = 576.0;
    let sy0 = 48.0;
    let sy1 = 216.0;
    if (px >= sx0 && px < sx0 + sw && py >= sy0 && py <= sy1) {
        let lx = (px - sx0) / sw;
        let bi_f = floor(lx * 7.0);
        let bi = i32(clamp(bi_f, 0.0, 6.0));
        let bx = fract(lx * 7.0);

        let s_bin = i32(clamp((bi_f + 0.5) / 7.0 * 440.0, 0.0, 511.0));
        let raw_fft = safe_fin(textureLoad(t_audio_data, vec2<i32>(s_bin, 0), 0).b);
        let level = clamp(max(read12(u_vfd.band_levels_12, bi), raw_fft * 0.90), 0.0, 1.0);
        let peak = clamp(read12(u_vfd.peak_holds_12, bi), level, 0.99);

        let ny = (sy1 - py) / (sy1 - sy0);
        let num_segs = 14.0;
        let seg_idx = floor(ny * num_segs);
        let seg_y = fract(ny * num_segs);
        let seg_thr = (seg_idx + 0.5) / num_segs;

        if (bx > 0.12 && bx < 0.88 && seg_y > 0.20 && seg_y < 0.84) {
            let lit = seg_thr <= level;
            let is_peak = (peak > 0.004) && abs(seg_thr - peak) < (0.58 / num_segs);
            let is_red_zone = seg_idx >= 10.0; // top 4 anodes are classic red-orange peak zone
            let base_on = select(turq * 1.78, red_or * 2.35, is_red_zone);
            let base_ghost = select(turq * 0.06, red_or * 0.06, is_red_zone);
            var cell_col = select(base_ghost, base_on, lit);
            if (is_peak) {
                cell_col = red_or * 2.75;
            }
            col = bg + cell_col * mesh_mask;
        }
    }

    // 7-band frequency legend
    for (var b = 0; b < 7; b = b + 1) {
        let bx0 = sx0 + f32(b) * (sw / 7.0) + 18.0;
        let fl = draw_text(px, py, bx0, 226.0, 2.2, 3.0, 4, 6, b);
        if (fl.x > 0.5) {
            col = mix(bg + turq * 0.05, turq * 1.40, fl.y) * mesh_mask;
        }
    }

    // Top-left header: "QUARTZ LOCK"
    let t_q = draw_text(px, py, 28.0, 14.0, 2.6, 4.0, 11, 1, 0);
    if (t_q.x > 0.5) {
        col = mix(bg + turq * 0.06, turq * 1.92, t_q.y) * mesh_mask;
    }

    // Vertical split rule
    if (px >= 624.0 && px < 627.0 && py >= 16.0 && py <= 238.0) {
        col += turq * 0.25;
    }

    // 2. Right Zone: "LEGATO LINEAR" framed phosphor badge
    if (px >= 648.0 && px <= 994.0 && py >= 22.0 && py <= 68.0) {
        let edge = px < 651.0 || px > 991.0 || py < 25.0 || py > 65.0;
        if (edge) {
            col += red_or * 1.85;
        } else {
            let lg = draw_text(px, py, 672.0, 35.0, 3.0, 5.0, 13, 0, 0);
            if (lg.x > 0.5) {
                col = mix(bg + red_or * 0.06, red_or * 2.45, lg.y) * mesh_mask;
            }
        }
    }

    // 3. Stepped horizontal LED/VFD Master Volume ladder ("MIN" -> "MAX", 24 ascending rungs)
    let vol_norm = clamp(u_vfd.status_b.x, 0.0, 1.0);
    let t_min = draw_text(px, py, 648.0, 128.0, 2.2, 3.0, 3, 2, 0);
    if (t_min.x > 0.5) { col = mix(bg + turq * 0.05, turq * 1.60, t_min.y) * mesh_mask; }
    let t_max = draw_text(px, py, 946.0, 128.0, 2.2, 3.0, 3, 3, 0);
    if (t_max.x > 0.5) { col = mix(bg + red_or * 0.05, red_or * 1.95, t_max.y) * mesh_mask; }

    if (px >= 648.0 && px <= 994.0 && py >= 86.0 && py <= 122.0) {
        let vu = (px - 648.0) / 346.0;
        let num_steps = 24.0;
        let s_idx = floor(vu * num_steps);
        let sf = fract(vu * num_steps);
        let step_frac = (s_idx + 0.5) / num_steps;
        let step_top = 114.0 - step_frac * 28.0; // ascending stair-step ladder height
        if (sf > 0.16 && sf < 0.84 && py >= step_top && py <= 122.0) {
            let lit = step_frac <= vol_norm;
            let is_hot = step_frac > 0.78;
            let sc = select(turq * 1.95, red_or * 2.50, is_hot);
            let sg = select(turq * 0.06, red_or * 0.06, is_hot);
            col = bg + select(sg, sc, lit) * mesh_mask;
        }
    }

    // 4. Center-Zero BASS & TREBLE bar indicators
    let bass_n = clamp(u_vfd.status_b.z, -1.0, 1.0);
    let treb_n = clamp(u_vfd.status_b.w, -1.0, 1.0);

    let t_bass = draw_text(px, py, 648.0, 166.0, 2.0, 2.5, 4, 4, 0);
    if (t_bass.x > 0.5) { col = mix(bg + turq * 0.05, turq * 1.48, t_bass.y) * mesh_mask; }
    let t_treb = draw_text(px, py, 648.0, 202.0, 2.0, 2.5, 6, 5, 0);
    if (t_treb.x > 0.5) { col = mix(bg + turq * 0.05, turq * 1.48, t_treb.y) * mesh_mask; }

    for (var row_k = 0; row_k < 2; row_k = row_k + 1) {
        let ry0 = select(200.0, 164.0, row_k == 0);
        let ry1 = ry0 + 16.0;
        let val = select(treb_n, bass_n, row_k == 0);
        if (px >= 746.0 && px <= 992.0 && py >= ry0 && py <= ry1) {
            let bu = (px - 746.0) / 246.0;
            let sf = fract(bu * 11.0);
            let pos = (floor(bu * 11.0) - 5.0) / 5.0; // -1..+1
            if (sf > 0.16 && sf < 0.84) {
                let is_center = abs(pos) < 0.05;
                let lit = (val >= 0.0 && pos >= 0.0 && pos <= val) || (val < 0.0 && pos <= 0.0 && pos >= val) || is_center;
                let tc = select(turq * 1.75, red_or * 2.15, abs(pos) > 0.72);
                col = bg + select(turq * 0.06, tc, lit) * mesh_mask;
            }
        }
    }

    let bdr = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    if (bdr < 0.012) {
        col += turq * 0.12;
    }

    col += fil_col;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_vfd.tuning, false), 1.0));
}
