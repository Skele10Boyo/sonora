// Bespoke High-DPI Sony XAV-9500ES Mobile ES Reference 32-Band RTA & 14-Band Parametric EQ OLED
// Target: 1536x512 Rgba16Float (224x110 mm 2.04:1 glass slab -> texture pixels ~1.51x taller than wide)

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CarWave05VfdUniform {
    levels_32: array<vec4<f32>, 8>,
    peaks_32: array<vec4<f32>, 8>,
    eq_curve_32: array<vec4<f32>, 8>,
    eq_nodes_16: array<vec4<f32>, 4>,
    status_a: vec4<f32>, // [dbfb_on, dbfb_gain_norm, surround_on, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_meter, r_meter]
    anim: vec4<f32>,     // [anim_time_sec, beat_phase, transient_env, stereo_width]
    stage_ta: vec4<f32>, // [fl_cm, fr_cm, eq_cursor_norm, mode_flags]
    tuning: vec4<f32>,   // [phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w5: CarWave05VfdUniform;

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn safe_fin3(v: vec3<f32>) -> vec3<f32> {
    return vec3<f32>(safe_fin(v.x), safe_fin(v.y), safe_fin(v.z));
}

fn apply_cohort_b_optics(raw_in: vec3<f32>, gid: vec3<u32>, dims: vec2<u32>, tuning: vec4<f32>, is_oel: bool, grid_mode: i32) -> vec3<f32> {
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

    // Signal-excited etched-glass graticule resting at 6% and brightening to 27% near active energy,
    // strictly masked behind lit pixels (< 0.18) and clamped vertically to [0.08..PLOT_HEADROOM_CAP].
    if (in_safe && max(col.r, max(col.g, col.b)) < 0.18) {
        let ux = (px - inset_x) / max(fw - 2.0 * inset_x, 1.0);
        let uy = (fh - inset_y - py) / max(fh - 2.0 * inset_y, 1.0);
        if (uy >= 0.08 && uy <= PLOT_HEADROOM_CAP) {
            let bin_x = i32(clamp(ux * 108.0, 0.0, 127.0));
            let band_e = clamp(safe_fin(textureLoad(t_audio_data, vec2<i32>(bin_x, 1), 0).b), 0.0, 1.0) * PLOT_HEADROOM_CAP;
            var hit_grid = false;
            if (grid_mode == 1) {
                // Polar/radial etched graticule for circular/diamond scopes
                let asp = fw / fh;
                let rel = vec2<f32>((ux - 0.5) * asp, uy - 0.5);
                let rr = length(rel);
                let ang = atan2(rel.y, rel.x) / 6.2831853 + 0.5;
                let ring = abs(fract(rr * 6.0) - 0.5) < 0.014;
                let spoke = abs(fract(ang * 12.0) - 0.5) < 0.008;
                hit_grid = (ring || spoke) && rr >= 0.08 && rr <= 0.44;
            } else if (grid_mode == 2) {
                // Isometric harmonic lattice etched graticule (Euler Tonnetz)
                let p = vec2<f32>((ux - 0.5) * 6.0, (uy - 0.5) * 3.0);
                let l0 = abs(fract(p.y) - 0.5) < 0.014;
                let l1 = abs(fract(p.x * 0.5 + p.y * 0.866) - 0.5) < 0.014;
                let l2 = abs(fract(p.x * 0.5 - p.y * 0.866) - 0.5) < 0.014;
                hit_grid = l0 || l1 || l2;
            } else {
                let h_line = abs(fract(uy * 4.0) - 0.5) < 0.012;
                let v_line = abs(fract(ux * 8.0) - 0.5) < 0.008;
                hit_grid = h_line || v_line;
            }
            if (hit_grid) {
                let near_e = exp(-abs(uy - band_e) * 5.5) * band_e;
                let grat_i = mix(0.06, 0.27, clamp(near_e * (0.45 + 1.05 * grid_ctrl), 0.0, 1.0));
                let grat_tint = select(vec3<f32>(0.24, 0.72, 0.68), vec3<f32>(0.30, 0.68, 0.96), is_oel);
                col += grat_tint * grat_i * 0.35;
            }
        }
    }

    // Incandescent core desaturation toward warm white while preserving saturated phosphor/die chroma
    let peak_c = max(col.r, max(col.g, col.b));
    let hot_drive = smoothstep(1.90, 3.80, peak_c);
    let desat = clamp(core_ctrl * hot_drive * 0.45, 0.0, 0.34);
    let hot_white = vec3<f32>(1.00, 0.98, 0.95) * peak_c;
    col = mix(col, hot_white, desat);

    // Subtle hexagonal anode micro-mesh (VFD/FL) or fine dot-pitch pixel matrix (OEL/OLED/PICT/TFT/LED/Mastering)
    if (is_oel) {
        let px_g = (gid.x & 1u) == 0u;
        let py_g = (gid.y & 1u) == 0u;
        let pitch_atten = select(1.0, 1.0 - 0.10 * (0.35 + 0.65 * mesh_ctrl), px_g || py_g);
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

fn glyph5x7(code: u32) -> vec2<u32> {
    switch (code) {
        case 45u:  { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 47u:  { return vec2<u32>(0x04020101u, 0x101008u); } // /
        case 48u:  { return vec2<u32>(0x1513110Eu, 0x0E1119u); } // 0
        case 49u:  { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u:  { return vec2<u32>(0x0601110Eu, 0x1F1008u); } // 2
        case 51u:  { return vec2<u32>(0x0E01011Eu, 0x1E0101u); } // 3
        case 52u:  { return vec2<u32>(0x1F120A06u, 0x020202u); } // 4
        case 53u:  { return vec2<u32>(0x1E10101Fu, 0x1E0101u); } // 5
        case 56u:  { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 57u:  { return vec2<u32>(0x0F11110Eu, 0x1C0201u); } // 9
        case 65u:  { return vec2<u32>(0x1F11110Eu, 0x111111u); } // A
        case 66u:  { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u:  { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u:  { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u:  { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u:  { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u:  { return vec2<u32>(0x1310110Eu, 0x0E1111u); } // G
        case 72u:  { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u:  { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 75u:  { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u:  { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u:  { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u:  { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u:  { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u:  { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 81u:  { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u:  { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u:  { return vec2<u32>(0x0E10100Fu, 0x1E0101u); } // S
        case 84u:  { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u:  { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u:  { return vec2<u32>(0x11111111u, 0x040A0Au); } // V
        case 88u:  { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 98u:  { return vec2<u32>(0x1E111010u, 0x1E1111u); } // b
        case 99u:  { return vec2<u32>(0x10100E00u, 0x0E1110u); } // c
        case 104u: { return vec2<u32>(0x1E111010u, 0x111111u); } // h
        case 105u: { return vec2<u32>(0x04040004u, 0x0E0404u); } // i
        case 107u: { return vec2<u32>(0x18141210u, 0x111214u); } // k
        case 109u: { return vec2<u32>(0x15151A00u, 0x151515u); } // m
        case 116u: { return vec2<u32>(0x04040F04u, 0x060404u); } // t
        case 122u: { return vec2<u32>(0x04021F00u, 0x1F0800u); } // z
        case 183u: { return vec2<u32>(0x000C0C00u, 0x000000u); } // ·
        default:   { return vec2<u32>(0u, 0u); }
    }
}

fn dot5x7(code: u32, col_i: i32, row_i: i32) -> f32 {
    if (col_i < 0 || col_i > 4 || row_i < 0 || row_i > 6) { return 0.0; }
    let bits = glyph5x7(code);
    let b = select((bits.y >> (u32(row_i - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row_i) * 8u)) & 0xFFu, row_i < 4);
    return select(0.0, 1.0, ((b >> u32(4 - col_i)) & 1u) == 1u);
}

fn draw_es_str(px: f32, py: f32, ox: f32, oy: f32, cx_sz: f32, cy_sz: f32, gap: f32, count: i32, kind: i32) -> f32 {
    let pitch = cx_sz * 5.0 + gap;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= cy_sz * 7.0) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= count) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= cx_sz * 5.0) { return 0.0; }
    return dot5x7(es_char(kind, ci), i32(floor(cx / cx_sz)), i32(floor(ly / cy_sz)));
}

fn es_char(kind: i32, ci: i32) -> u32 {
    switch (kind) {
        case 0: { // "LDAC · HI-RES AUDIO 192kHz/24bit" (32)
            switch (ci) {
                case 0: { return 76u; } case 1: { return 68u; } case 2: { return 65u; } case 3: { return 67u; }
                case 4: { return 32u; } case 5: { return 183u; } case 6: { return 32u; } case 7: { return 72u; }
                case 8: { return 73u; } case 9: { return 45u; } case 10: { return 82u; } case 11: { return 69u; }
                case 12: { return 83u; } case 13: { return 32u; } case 14: { return 65u; } case 15: { return 85u; }
                case 16: { return 68u; } case 17: { return 73u; } case 18: { return 79u; } case 19: { return 32u; }
                case 20: { return 49u; } case 21: { return 57u; } case 22: { return 50u; } case 23: { return 107u; }
                case 24: { return 72u; } case 25: { return 122u; } case 26: { return 47u; } case 27: { return 50u; }
                case 28: { return 52u; } case 29: { return 98u; } case 30: { return 105u; } case 31: { return 116u; }
                default: { return 32u; }
            }
        }
        case 1: { // "MOBILE ES · XAV-9500ES" (22)
            switch (ci) {
                case 0: { return 77u; } case 1: { return 79u; } case 2: { return 66u; } case 3: { return 73u; }
                case 4: { return 76u; } case 5: { return 69u; } case 6: { return 32u; } case 7: { return 69u; }
                case 8: { return 83u; } case 9: { return 32u; } case 10: { return 183u; } case 11: { return 32u; }
                case 12: { return 88u; } case 13: { return 65u; } case 14: { return 86u; } case 15: { return 45u; }
                case 16: { return 57u; } case 17: { return 53u; } case 18: { return 48u; } case 19: { return 48u; }
                case 20: { return 69u; } case 21: { return 83u; } default: { return 32u; }
            }
        }
        case 2: { // "FL 132cm" (8)
            switch (ci) {
                case 0: { return 70u; } case 1: { return 76u; } case 2: { return 32u; } case 3: { return 49u; }
                case 4: { return 51u; } case 5: { return 50u; } case 6: { return 99u; } case 7: { return 109u; }
                default: { return 32u; }
            }
        }
        case 3: { // "FR 98cm" (7)
            switch (ci) {
                case 0: { return 70u; } case 1: { return 82u; } case 2: { return 32u; } case 3: { return 57u; }
                case 4: { return 56u; } case 5: { return 99u; } case 6: { return 109u; }
                default: { return 32u; }
            }
        }
        case 4: { // "TIME ALIGN" (10)
            switch (ci) {
                case 0: { return 84u; } case 1: { return 73u; } case 2: { return 77u; } case 3: { return 69u; }
                case 4: { return 32u; } case 5: { return 65u; } case 6: { return 76u; } case 7: { return 73u; }
                case 8: { return 71u; } case 9: { return 78u; } default: { return 32u; }
            }
        }
        case 5: { // "32-BAND RTA · 14-BAND PEQ" (25)
            switch (ci) {
                case 0: { return 51u; } case 1: { return 50u; } case 2: { return 45u; } case 3: { return 66u; }
                case 4: { return 65u; } case 5: { return 78u; } case 6: { return 68u; } case 7: { return 32u; }
                case 8: { return 82u; } case 9: { return 84u; } case 10: { return 65u; } case 11: { return 32u; }
                case 12: { return 183u; } case 13: { return 32u; } case 14: { return 49u; } case 15: { return 52u; }
                case 16: { return 45u; } case 17: { return 66u; } case 18: { return 65u; } case 19: { return 78u; }
                case 20: { return 68u; } case 21: { return 32u; } case 22: { return 80u; } case 23: { return 69u; }
                case 24: { return 81u; } default: { return 32u; }
            }
        }
        default: { return 32u; }
    }
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1536.0, _fh / 512.0);
    let px = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 768.0;
    let py = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 256.0;
    if (px < 0.0 || px >= 1536.0 || py < 0.0 || py >= 512.0) {
        let _mg = select(1.0, 0.92, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.003, 0.006, 0.009) * _mg, 1.0));
        return;
    }
    let bg = vec3<f32>(0.0007, 0.0009, 0.0014);
    let gold = vec3<f32>(0.950, 0.720, 0.310);       // #e8c882 warm Mobile ES champagne gold
    let cyan_w = vec3<f32>(0.240, 0.860, 1.000);     // crisp studio cyan
    let frost = vec3<f32>(0.960, 0.985, 1.000);

    // Subtle OLED glass radial studio falloff
    let r_n = length(vec2<f32>((px / 1536.0) - 0.5, (py / 512.0) - 0.5));
    var col = bg + vec3<f32>(0.003, 0.004, 0.007) * exp(-r_n * r_n * 3.8);

    // Top Header: aspect-compensated (cy_sz ~ 0.66 * cx_sz)
    if (draw_es_str(px, py, 38.0, 29.0, 4.4, 2.8, 5.2, 22, 1) > 0.5) {
        col = frost * 1.65;
    }

    // Framed "LDAC · HI-RES AUDIO 192kHz/24bit" gold crest badge (fits comfortably with right margin)
    if (px >= 842.0 && px <= 1492.0 && py >= 18.0 && py <= 62.0) {
        let on_bdr = px < 845.0 || px > 1489.0 || py < 21.0 || py > 59.0;
        if (on_bdr) {
            col = gold * 1.85;
        } else {
            col = mix(col, gold * 0.06, 0.65);
        }
        if (draw_es_str(px, py, 870.0, 31.0, 3.0, 2.4, 3.6, 32, 0) > 0.5) {
            col = gold * 2.05;
        }
    }

    if (py >= 74.0 && py < 76.0 && px >= 36.0 && px <= 1500.0) {
        col = gold * 0.52;
    }

    // Main Canvas: 32-Band Fractional-Octave Champagne-Gold & Cyan-White RTA + 14-Band EQ Spline
    let rx0 = 40.0;
    let rw = 1098.0;
    let top_y = 92.0;
    let bot_y = 442.0;
    let mid_y = 0.5 * (top_y + bot_y);

    if (px >= rx0 && px < rx0 + rw && py >= top_y && py <= bot_y) {
        // Fine dB horizontal & octave vertical grid lines
        if (abs(py - mid_y) < 1.2) {
            col += cyan_w * 0.30;
        } else if (abs(py - (mid_y - 96.0)) < 0.9 || abs(py - (mid_y + 96.0)) < 0.9) {
            col += gold * 0.14;
        }
        if ((abs(px - (rx0 + rw * 0.25)) < 0.9 || abs(px - (rx0 + rw * 0.5)) < 0.9 || abs(px - (rx0 + rw * 0.75)) < 0.9) && (gid.y & 7u) < 4u) {
            col += cyan_w * 0.14;
        }

        // 32-band fractional-octave RTA bars (ACES-tuned saturation: cyan base -> champagne gold peaks)
        let u_r = (px - rx0) / rw;
        let pitch = rw / 32.0;
        let bi = i32(clamp(floor((px - rx0) / pitch), 0.0, 31.0));
        let bx = fract((px - rx0) / pitch);
        let lv = clamp(read32(u_w5.levels_32, bi), 0.0, 0.97);
        let pk = clamp(max(read32(u_w5.peaks_32, bi), lv), lv, 1.0);
        let ny = (bot_y - py) / (bot_y - top_y);

        if (bx > 0.17 && bx < 0.83) {
            let peak_hit = (pk > 0.004) && abs(ny - pk) < 0.012;
            if (peak_hit) {
                col = frost * 1.95;
            } else if (lv > 0.004 && ny <= lv) {
                let seg_gap = select(1.0, 0.68, fract(ny * 24.0) < 0.16);
                let bar_c = mix(cyan_w, gold, smoothstep(0.16, 0.82, ny));
                col = bar_c * (0.48 + 0.52 * ny) * seg_gap;
            }
        }

        // Continuous 14-band parametric/graphic EQ spline + translucent gold under-fill
        let cf = u_r * 31.0;
        let ci0 = i32(floor(cf));
        let ci1 = min(ci0 + 1, 31);
        let eq_v = mix(read32(u_w5.eq_curve_32, ci0), read32(u_w5.eq_curve_32, ci1), fract(cf));
        let eq_y = mid_y - eq_v * 138.0;
        let in_fill = (py >= min(eq_y, mid_y) && py <= max(eq_y, mid_y));
        if (in_fill) {
            col += gold * 0.16;
        }
        let dy_eq = abs(py - eq_y);
        if (dy_eq < 6.0) {
            let glow = exp(-dy_eq * dy_eq * 0.24);
            col = max(col, mix(gold, frost, smoothstep(2.0, 0.0, dy_eq)) * glow * 1.95);
        }

        // 14 circular aspect-compensated interactive EQ node handles
        for (var n = 0; n < 14; n = n + 1) {
            let nx = rx0 + (f32(n) + 0.5) / 14.0 * rw;
            let ny_n = mid_y - read16(u_w5.eq_nodes_16, n) * 138.0;
            let nd = length(vec2<f32>(px - nx, (py - ny_n) * 1.51));
            if (nd < 11.5) {
                let ring = smoothstep(11.0, 7.2, nd) * smoothstep(4.2, 6.2, nd);
                let core = smoothstep(4.8, 0.0, nd);
                col = max(col, gold * ring * 2.25 + frost * core * 1.85);
            }
        }
    }

    if (py >= 454.0 && py < 456.0 && px >= rx0 && px <= rx0 + rw) {
        col = gold * 0.65;
    }
    if (draw_es_str(px, py, 44.0, 468.0, 3.8, 2.5, 4.4, 25, 5) > 0.5) {
        col = cyan_w * 1.35;
    }

    // Right Panel: L/R Time-Alignment Soundstage Focal Diagram + Master L/R Level Meters
    if (px >= 1168.0 && px <= 1170.0 && py >= 92.0 && py <= 488.0) {
        col = gold * 0.45;
    }
    if (draw_es_str(px, py, 1218.0, 98.0, 3.8, 2.5, 4.4, 10, 4) > 0.5) {
        col = gold * 1.65;
    }

    let st_cx = 1335.0;
    let st_cy = 248.0;
    if (px >= 1190.0 && px <= 1485.0 && py >= 126.0 && py <= 350.0) {
        // Aspect-compensated acoustic wavefront circles from L & R speakers
        let d_fl = length(vec2<f32>(px - 1228.0, (py - 166.0) * 1.51));
        let d_fr = length(vec2<f32>(px - 1442.0, (py - 166.0) * 1.51));
        let pulse = u_w5.anim.y * 55.0;
        let w_fl = smoothstep(3.5, 0.0, abs(fract((d_fl - pulse) / 56.0) - 0.5) * 56.0);
        let w_fr = smoothstep(3.5, 0.0, abs(fract((d_fr - pulse) / 56.0) - 0.5) * 56.0);
        let focus_fade = smoothstep(235.0, 30.0, length(vec2<f32>(px - st_cx, (py - st_cy) * 1.51)));
        col += cyan_w * w_fl * focus_fade * 0.78;
        col += gold * w_fr * focus_fade * 0.78;

        // Listener focal target crosshair & dot
        let d_lst = length(vec2<f32>(px - st_cx, (py - (st_cy + 14.0)) * 1.51));
        if (d_lst < 12.0) {
            col = max(col, frost * (1.0 - d_lst / 12.0) * 2.15);
        }
        // L / R driver nodes
        if (d_fl < 10.0) { col = max(col, cyan_w * 2.15); }
        if (d_fr < 10.0) { col = max(col, gold * 2.15); }
    }

    if (draw_es_str(px, py, 1196.0, 354.0, 2.8, 2.0, 3.0, 8, 2) > 0.5) {
        col = cyan_w * 1.55;
    }
    if (draw_es_str(px, py, 1368.0, 354.0, 2.8, 2.0, 3.0, 7, 3) > 0.5) {
        col = gold * 1.55;
    }

    // Dual Horizontal High-DPI L / R Output Meters at bottom-right
    let lv_l = clamp(u_w5.status_b.z, 0.0, 1.0);
    let lv_r = clamp(u_w5.status_b.w, 0.0, 1.0);
    if (px >= 1196.0 && px <= 1484.0) {
        let f_m = (px - 1196.0) / 288.0;
        let seg_on = fract(f_m * 32.0) > 0.22;
        if (seg_on && py >= 402.0 && py <= 424.0) {
            col = select(cyan_w * 0.10, mix(cyan_w, gold, smoothstep(0.55, 0.92, f_m)) * 1.05, lv_l > 0.004 && f_m <= lv_l);
        }
        if (seg_on && py >= 438.0 && py <= 460.0) {
            col = select(gold * 0.10, mix(cyan_w, gold, smoothstep(0.45, 0.88, f_m)) * 1.05, lv_r > 0.004 && f_m <= lv_r);
        }
    }

    // Subtle thin outer frame rule inside safe UV margin
    let b_in = px >= 16.0 && px <= 1520.0 && py >= 12.0 && py <= 500.0;
    let on_frame = b_in && (px < 18.0 || px > 1518.0 || py < 14.0 || py > 498.0);
    if (on_frame) {
        col += gold * 0.26;
    }

    col = apply_cohort_b_optics(col, gid, dims, u_w5.tuning, true, 0);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
