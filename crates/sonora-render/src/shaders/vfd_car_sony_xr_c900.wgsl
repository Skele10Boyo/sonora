// Dual-Display Mobile ES Stack Shader: Upper XR-C900 LCD Strip + Lower XDP-4000X Panoramic VFD
// Target: 1024x384 Rgba16Float
//   Upper strip py in [0..95]   -> UV v in [0.00..0.25] (Display_Upper_LCD maps v in [0.01..0.24])
//   Lower VFD   py in [96..383] -> UV v in [0.25..1.00] (Display_Lower_VFD maps v in [0.26..0.99])

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CarWave04OelUniform {
    levels_32: array<vec4<f32>, 8>,
    peaks_32: array<vec4<f32>, 8>,
    eq_curve_32: array<vec4<f32>, 8>,
    peq_12: array<vec4<f32>, 3>,
    status_a: vec4<f32>, // [dbfb_on, dbfb_gain_norm, surround_on, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_meter, r_meter]
    anim: vec4<f32>,     // [anim_time_sec, beat_phase, transient_env, stereo_width]
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_oel: CarWave04OelUniform;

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

fn read12(arr: array<vec4<f32>, 3>, i: i32) -> f32 {
    let idx = clamp(i, 0, 11);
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
    return mix(read32(u_oel.eq_curve_32, i0), read32(u_oel.eq_curve_32, i1), fract(f));
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 45u:  { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u:  { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 48u:  { return vec2<u32>(0x1513110Eu, 0x0E1119u); } // 0
        case 52u:  { return vec2<u32>(0x1F0A0602u, 0x020202u); } // 4
        case 56u:  { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 57u:  { return vec2<u32>(0x0F11110Eu, 0x0E1001u); } // 9
        case 65u:  { return vec2<u32>(0x1F11110Eu, 0x111111u); } // A
        case 66u:  { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u:  { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u:  { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u:  { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 73u:  { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 76u:  { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u:  { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u:  { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u:  { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u:  { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u:  { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u:  { return vec2<u32>(0x0E10100Fu, 0x1E0101u); } // S
        case 84u:  { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 88u:  { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 89u:  { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 104u: { return vec2<u32>(0x1E101010u, 0x111111u); } // h -> K/k stand-in shape
        case 107u: { return vec2<u32>(0x18141210u, 0x111214u); } // k
        case 122u: { return vec2<u32>(0x04021F00u, 0x1F0800u); } // z
        case 183u: { return vec2<u32>(0x0C0C0000u, 0x000000u); } // ·
        default:   { return vec2<u32>(0u, 0u); }
    }
}

fn read_dot(code: u32, col_i: i32, row_i: i32) -> f32 {
    if (col_i < 0 || col_i > 4 || row_i < 0 || row_i > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let b = select((bits.y >> (u32(row_i - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row_i) * 8u)) & 0xFFu, row_i < 4);
    return select(0.0, 1.0, ((b >> u32(4 - col_i)) & 1u) == 1u);
}

fn draw_es_text(px: f32, py: f32, ox: f32, oy: f32, cell: f32, gap: f32, count: i32, kind: i32) -> vec2<f32> {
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
        // Upper XR-C900 strip: "MOBILE ES · XR-C900 · OPT 48kHz" (31)
        switch (ci) {
            case 0:  { ch = 77u; } case 1:  { ch = 79u; } case 2:  { ch = 66u; } case 3:  { ch = 73u; }
            case 4:  { ch = 76u; } case 5:  { ch = 69u; } case 6:  { ch = 32u; } case 7:  { ch = 69u; }
            case 8:  { ch = 83u; } case 9:  { ch = 32u; } case 10: { ch = 183u; } case 11: { ch = 32u; }
            case 12: { ch = 88u; } case 13: { ch = 82u; } case 14: { ch = 45u; } case 15: { ch = 67u; }
            case 16: { ch = 57u; } case 17: { ch = 48u; } case 18: { ch = 48u; } case 19: { ch = 32u; }
            case 20: { ch = 183u; } case 21: { ch = 32u; } case 22: { ch = 79u; } case 23: { ch = 80u; }
            case 24: { ch = 84u; } case 25: { ch = 32u; } case 26: { ch = 52u; } case 27: { ch = 56u; }
            case 28: { ch = 107u; } case 29: { ch = 104u; } case 30: { ch = 122u; } default: {}
        }
    } else {
        // Lower XDP-4000X header: "MOBILE ES · 48kHz OPTICAL DSP" (29)
        switch (ci) {
            case 0:  { ch = 77u; } case 1:  { ch = 79u; } case 2:  { ch = 66u; } case 3:  { ch = 73u; }
            case 4:  { ch = 76u; } case 5:  { ch = 69u; } case 6:  { ch = 32u; } case 7:  { ch = 69u; }
            case 8:  { ch = 83u; } case 9:  { ch = 32u; } case 10: { ch = 183u; } case 11: { ch = 32u; }
            case 12: { ch = 52u; } case 13: { ch = 56u; } case 14: { ch = 107u; } case 15: { ch = 104u; }
            case 16: { ch = 122u; } case 17: { ch = 32u; } case 18: { ch = 79u; } case 19: { ch = 80u; }
            case 20: { ch = 84u; } case 21: { ch = 73u; } case 22: { ch = 67u; } case 23: { ch = 65u; }
            case 24: { ch = 76u; } case 25: { ch = 32u; } case 26: { ch = 68u; } case 27: { ch = 83u; }
            case 28: { ch = 80u; } default: {}
        }
    }
    return vec2<f32>(in_dot, read_dot(ch, i32(floor(cx / cell)), i32(floor(ly / cell))) * in_dot);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1024.0, _fh / 384.0);
    let px = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 512.0;
    let py = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 192.0;
    if (px < 0.0 || px >= 1024.0 || py < 0.0 || py >= 384.0) {
        let _mg = select(1.0, 0.92, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.003, 0.006, 0.009) * _mg, 1.0));
        return;
    }

    // Amber-gold & emerald Sony Mobile ES signature palette
    let amber = vec3<f32>(1.000, 0.722, 0.220);      // #ffb838
    let emerald = vec3<f32>(0.220, 1.000, 0.816);    // #38ffd0
    let lime_es = vec3<f32>(0.557, 1.000, 0.290);    // #8eff4a
    let fil_col = vec3<f32>(0.90, 0.44, 0.14);

    let mesh_x = gid.x & 3u;
    let mesh_y = gid.y & 3u;
    let mesh_mask = select(1.0, 0.82, mesh_x == 3u || mesh_y == 3u);

    var col = vec3<f32>(0.0014, 0.0022, 0.0020);

    // -----------------------------------------------------------------------
    // UPPER BAY: XR-C900 Amber-Green Dot-Matrix LCD Strip (py in [0..95])
    // -----------------------------------------------------------------------
    if (gid.y < 96u) {
        let lcd_bg = vec3<f32>(0.0030, 0.0052, 0.0020);
        col = lcd_bg;

        let t_up = draw_es_text(px, py, 28.0, 16.0, 3.6, 5.2, 31, 0);
        if (t_up.x > 0.5 && t_up.y > 0.5) {
            col = mix(amber, lime_es, select(0.0, 1.0, px > 600.0)) * 2.45 * mesh_mask;
        }

        // L / R horizontal amber-green bargraphs along lower strip
        if (py >= 54.0 && py <= 67.0 && px >= 28.0 && px <= 820.0) {
            let frac = (px - 28.0) / 792.0;
            let seg = fract(frac * 44.0);
            if (seg > 0.18 && seg < 0.82) {
                let lv_l = clamp(u_oel.status_b.z, 0.05, 1.0);
                if (frac <= lv_l) {
                    col = select(lime_es * 2.15, amber * 2.55, frac > 0.72) * mesh_mask;
                } else {
                    col = lime_es * 0.07;
                }
            }
        }
        if (py >= 72.0 && py <= 85.0 && px >= 28.0 && px <= 820.0) {
            let frac = (px - 28.0) / 792.0;
            let seg = fract(frac * 44.0);
            if (seg > 0.18 && seg < 0.82) {
                let lv_r = clamp(u_oel.status_b.w, 0.05, 1.0);
                if (frac <= lv_r) {
                    col = select(lime_es * 2.15, amber * 2.55, frac > 0.72) * mesh_mask;
                } else {
                    col = lime_es * 0.07;
                }
            }
        }

        // Right-side optical lock indicator pill
        if (px >= 856.0 && px <= 996.0 && py >= 18.0 && py <= 84.0) {
            let on_bdr = px < 860.0 || px > 992.0 || py < 22.0 || py > 80.0;
            let dsp_on = u_oel.status_b.y < 0.5;
            if (on_bdr) {
                col = select(amber * 0.35, amber * 2.25, dsp_on);
            } else if (px >= 870.0 && px <= 982.0 && py >= 34.0 && py <= 68.0) {
                let v_bar = (px - 870.0) / 112.0;
                if (v_bar <= u_oel.status_b.x) {
                    col = amber * 2.05 * mesh_mask;
                } else {
                    col = amber * 0.08;
                }
            }
        }

        let final_up = clamp(col, vec3<f32>(0.0), vec3<f32>(16.0));
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(final_up, gid, dims, u_oel.tuning, false), 1.0));
        return;
    }

    // -----------------------------------------------------------------------
    // LOWER BAY: XDP-4000X Panoramic Amber-Emerald VFD (py in [96..383])
    // -----------------------------------------------------------------------
    let ly = py - 96.0; // 0..287
    let vfd_bg = vec3<f32>(0.0016, 0.0034, 0.0030);
    col = vfd_bg;

    let fil = fil_col * (
        exp(-pow((ly - 68.0) * 0.42, 2.0))
        + exp(-pow((ly - 156.0) * 0.42, 2.0))
        + exp(-pow((ly - 244.0) * 0.42, 2.0))
    ) * 0.14;

    // Header: "MOBILE ES · 48kHz OPTICAL DSP"
    let hdr = draw_es_text(px, ly, 32.0, 26.0, 3.2, 4.4, 29, 1);
    if (hdr.x > 0.5 && hdr.y > 0.5) {
        col = amber * 2.35 * mesh_mask;
    }

    if (ly >= 56.0 && ly < 58.0 && px >= 28.0 && px <= 996.0) {
        col = emerald * 0.36;
    }

    // 20-Band High-Resolution Real-Time RTA Spectrum Analyzer
    let rx0 = 32.0;
    let rw = 960.0;
    let top_y = 68.0;
    let bot_y = 266.0;
    let mid_y = 0.5 * (top_y + bot_y);

    if (px >= rx0 && px < rx0 + rw && ly >= top_y && ly <= bot_y) {
        // Fine dB graticule lines behind RTA bars
        if (abs(ly - mid_y) < 1.0 && (gid.x & 7u) < 4u) {
            col += amber * 0.25;
        }
        if ((abs(ly - 110.0) < 0.8 || abs(ly - 214.0) < 0.8) && (gid.x & 15u) < 4u) {
            col += emerald * 0.16;
        }

        let pitch = rw / 20.0; // 48 px per band
        let lx = px - rx0;
        let bi = i32(clamp(floor(lx / pitch), 0.0, 19.0));
        let bx = fract(lx / pitch);
        let lv = clamp(read32(u_oel.levels_32, bi), 0.0, 0.98);
        let pk = clamp(max(read32(u_oel.peaks_32, bi), lv), lv, 1.0);

        let ny = (bot_y - ly) / (bot_y - top_y);
        let segs = 22.0;
        let seg_f = fract(ny * segs);
        let seg_thr = (floor(ny * segs) + 0.5) / segs;

        if (bx > 0.14 && bx < 0.84 && seg_f > 0.18 && seg_f < 0.84) {
            let is_peak = (pk > 0.004) && abs(seg_thr - pk) < (0.55 / segs);
            if (is_peak) {
                col = amber * 3.10 * mesh_mask;
            } else if (seg_thr <= lv) {
                let bar_c = mix(emerald, amber, smoothstep(0.68, 0.94, seg_thr));
                col = bar_c * (1.85 + 0.55 * seg_thr) * mesh_mask;
            } else {
                col += emerald * 0.025;
            }
        }

        // Overlaid 10-band digital parametric EQ transfer spline in luminous amber (#ffb838)
        let cu = lx / rw;
        let eq_y = mid_y - sample_eq_curve(cu) * 78.0;
        let dy_eq = abs(ly - eq_y);
        if (dy_eq < 6.0) {
            let core = exp(-dy_eq * dy_eq * 0.28);
            col = max(col, amber * core * 2.85);
        }

        // 10 glowing parametric node handles along the EQ spline
        for (var n = 0; n < 10; n = n + 1) {
            let nu = (f32(n) + 0.5) / 10.0;
            let nx = rx0 + nu * rw;
            let ny_node = mid_y - read12(u_oel.peq_12, n) * 78.0;
            let nd = length(vec2<f32>(px - nx, ly - ny_node));
            if (nd < 6.5) {
                col = max(col, mix(amber, vec3<f32>(1.0, 0.96, 0.80), smoothstep(4.0, 0.0, nd)) * 3.20);
            }
        }
    }

    if (ly >= 270.0 && ly < 273.0 && px >= rx0 && px <= rx0 + rw) {
        col = amber * 0.82;
    }

    col += fil;
    let final_lo = clamp(col, vec3<f32>(0.0), vec3<f32>(16.0));
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(final_lo, gid, dims, u_oel.tuning, false), 1.0));
}
