// Bespoke 9-Band Illuminated Real-Time Spectrum Matrix Shader
// Target: 1024x256 Rgba16Float — Sony XE-90MkII (Right-Hand Spectrum Window, 34x23mm)
// Note: Texel horizontal scale compensates ~2.7:1 window compression so bars and text stay crisp.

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
        case 65u: { return vec2<u32>(0x1F11110Eu, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10100Fu, 0x1E0101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn sample_dot(code: u32, col_i: i32, row_i: i32) -> f32 {
    if (col_i < 0 || col_i > 4 || row_i < 0 || row_i > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let b = select((bits.y >> (u32(row_i - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row_i) * 8u)) & 0xFFu, row_i < 4);
    return select(0.0, 1.0, ((b >> u32(4 - col_i)) & 1u) == 1u);
}

fn draw_wide_label(px: f32, py: f32, ox: f32, oy: f32, cell_x: f32, cell_y: f32, gap: f32, count: i32, kind: i32) -> vec2<f32> {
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
        // "RTA" (3)
        switch (ci) { case 0: { ch = 82u; } case 1: { ch = 84u; } case 2: { ch = 65u; } default: {} }
    } else if (kind == 1) {
        // "SUB" (3)
        switch (ci) { case 0: { ch = 83u; } case 1: { ch = 85u; } case 2: { ch = 66u; } default: {} }
    } else if (kind == 2) {
        // "L" (1)
        switch (ci) { case 0: { ch = 76u; } default: {} }
    } else {
        // "R" (1)
        switch (ci) { case 0: { ch = 82u; } default: {} }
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

    let bg = vec3<f32>(0.0028, 0.0052, 0.0062);
    let cyan_emerald = vec3<f32>(0.140, 0.940, 0.740);
    let amber_gold = vec3<f32>(1.000, 0.560, 0.100);
    let amber_red = vec3<f32>(1.000, 0.150, 0.038); // #ff3b1a (ACES-tuned)
    let fil_col = vec3<f32>(0.95, 0.30, 0.08);

    let mesh_x = (gid.x / 2u + (gid.y & 2u)) & 3u;
    let mesh_y = gid.y & 3u;
    let mesh_mask = select(1.0, 0.90, mesh_x == 0u || mesh_y == 0u);
    let fil = fil_col * (
        exp(-pow((uv.y - 0.32) * 120.0, 2.0))
        + exp(-pow((uv.y - 0.68) * 120.0, 2.0))
    ) * 0.24;

    var col = bg;

    // Aspect-compensated header ("RTA" left, "SUB" right)
    let rta_lbl = draw_wide_label(px, py, 56.0, 14.0, 10.5, 4.0, 18.0, 3, 0);
    if (rta_lbl.x > 0.5) {
        col = mix(bg + cyan_emerald * 0.05, cyan_emerald * 2.15, rta_lbl.y) * mesh_mask;
    }
    let sub_on = u_vfd.status_a.x > 0.5;
    if (px >= 716.0 && px <= 968.0 && py >= 10.0 && py <= 46.0) {
        let on_bdr = px < 728.0 || px > 956.0 || py < 14.0 || py > 42.0;
        if (on_bdr) {
            col += select(amber_red * 0.35, amber_red * 2.35, sub_on);
        }
        let sv = draw_wide_label(px, py, 750.0, 16.0, 10.0, 3.6, 16.0, 3, 1);
        if (sv.x > 0.5) {
            col = mix(bg + amber_red * 0.06, select(amber_gold * 1.15, amber_red * 2.85, sub_on), sv.y) * mesh_mask;
        }
    }

    if (py >= 52.0 && py < 56.0 && px >= 32.0 && px <= 992.0) {
        col += amber_gold * 0.38;
    }

    // Center 9-band real-time spectrum level matrix
    let mx0 = 112.0;
    let mw = 800.0;
    let my0 = 68.0;
    let mh = 152.0;
    if (px >= mx0 && px < mx0 + mw && py >= my0 && py <= my0 + mh) {
        let u_m = (px - mx0) / mw;
        let v_m = 1.0 - (py - my0) / mh;
        let bi_f = floor(u_m * 9.0);
        let bi = i32(clamp(bi_f, 0.0, 8.0));
        let bx = fract(u_m * 9.0);

        let fft_bin = i32(clamp((bi_f + 0.5) / 9.0 * 465.0, 0.0, 511.0));
        let raw_fft = safe_fin(textureLoad(t_audio_data, vec2<i32>(fft_bin, 0), 0).b);
        let level = clamp(max(read16(u_vfd.levels_16, bi) * 0.98, raw_fft * 0.72), 0.0, 0.96);
        let peak = clamp(max(read16(u_vfd.peaks_16, bi), level), level, 0.99);

        let segs = 12.0;
        let seg_i = floor(v_m * segs);
        let seg_f = fract(v_m * segs);
        let seg_thr = (seg_i + 0.5) / segs;

        if (bx > 0.14 && bx < 0.86 && seg_f > 0.16 && seg_f < 0.86) {
            let lit = seg_thr <= level;
            let is_pk = (peak > 0.004) && abs(seg_thr - peak) < (0.52 / segs);
            var bar_c = mix(cyan_emerald, amber_gold, clamp((seg_thr - 0.35) * 1.8, 0.0, 1.0)) * 0.06;
            if (lit) {
                if (seg_thr > 0.76) {
                    bar_c = amber_red * 2.65;
                } else if (seg_thr > 0.50) {
                    bar_c = amber_gold * 2.15;
                } else {
                    bar_c = cyan_emerald * 1.95;
                }
            }
            if (is_pk) {
                bar_c = amber_red * 2.95;
            }
            col = bg + bar_c * mesh_mask;
        }
    }

    // Left / Right stereo level ladders flanking the 9-band matrix
    if (py >= my0 && py <= my0 + mh) {
        let v_s = 1.0 - (py - my0) / mh;
        let seg_f = fract(v_s * 12.0);
        let seg_thr = (floor(v_s * 12.0) + 0.5) / 12.0;
        if (seg_f > 0.18 && seg_f < 0.84) {
            if (px >= 34.0 && px <= 88.0) {
                let lv_l = clamp(u_vfd.status_b.z, 0.05, 0.98);
                let c = select(amber_gold * 0.06, select(cyan_emerald * 1.9, amber_red * 2.75, seg_thr > 0.76), seg_thr <= lv_l);
                col = bg + c * mesh_mask;
            } else if (px >= 936.0 && px <= 990.0) {
                let lv_r = clamp(u_vfd.status_b.w, 0.05, 0.98);
                let c = select(amber_gold * 0.06, select(cyan_emerald * 1.9, amber_red * 2.75, seg_thr > 0.76), seg_thr <= lv_r);
                col = bg + c * mesh_mask;
            }
        }
    }

    // Footer "L" / "R" markers + equalizer line
    let l_lbl = draw_wide_label(px, py, 44.0, 224.0, 7.0, 3.0, 6.0, 1, 2);
    if (l_lbl.x > 0.5) { col = mix(col, amber_gold * 1.85, l_lbl.y); }
    let r_lbl = draw_wide_label(px, py, 946.0, 224.0, 7.0, 3.0, 6.0, 1, 3);
    if (r_lbl.x > 0.5) { col = mix(col, amber_gold * 1.85, r_lbl.y); }
    if (py >= 232.0 && py <= 236.0 && px >= mx0 && px <= mx0 + mw) {
        col += cyan_emerald * 0.25;
    }

    let bdr = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    if (bdr < 0.020) {
        col += amber_gold * 0.22;
    }

    col += fil;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_vfd.tuning, false), 1.0));
}
