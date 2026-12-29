// Bespoke Dual-Bay 1989 Alpine 7909J + 3347 Emerald Competition Stack Shader
// Target: 1024x384 Rgba16Float
//   Upper bay py in [0..95]   -> UV v in [0.00..0.25] (Display_Upper_7909 maps u in [0.012..0.988], v in [0.02..0.23])
//   Lower bay py in [96..383] -> UV v in [0.25..1.00] (Display_Lower_3347 maps u in [0.012..0.988], v in [0.27..0.97])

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
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]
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

fn sample_curve(u: f32) -> f32 {
    let f = clamp(u, 0.0, 1.0) * 31.0;
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, 31);
    return mix(read32(u_w5.eq_curve_32, i0), read32(u_w5.eq_curve_32, i1), fract(f));
}

fn glyph5x7(code: u32) -> vec2<u32> {
    switch (code) {
        case 45u:  { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u:  { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 47u:  { return vec2<u32>(0x04020101u, 0x101008u); } // /
        case 48u:  { return vec2<u32>(0x1513110Eu, 0x0E1119u); } // 0
        case 49u:  { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u:  { return vec2<u32>(0x0601110Eu, 0x1F1008u); } // 2
        case 51u:  { return vec2<u32>(0x0E01011Eu, 0x1E0101u); } // 3
        case 52u:  { return vec2<u32>(0x1F120A06u, 0x020202u); } // 4
        case 53u:  { return vec2<u32>(0x1E10101Fu, 0x1E0101u); } // 5
        case 54u:  { return vec2<u32>(0x1E10100Fu, 0x0E1111u); } // 6
        case 55u:  { return vec2<u32>(0x0402011Fu, 0x080808u); } // 7
        case 56u:  { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 57u:  { return vec2<u32>(0x0F11110Eu, 0x1C0201u); } // 9
        case 58u:  { return vec2<u32>(0x000C0C00u, 0x000C0Cu); } // :
        case 65u:  { return vec2<u32>(0x1F11110Eu, 0x111111u); } // A
        case 66u:  { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u:  { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u:  { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u:  { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u:  { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u:  { return vec2<u32>(0x1310110Eu, 0x0E1111u); } // G
        case 73u:  { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 74u:  { return vec2<u32>(0x02020207u, 0x0C1212u); } // J
        case 75u:  { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u:  { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u:  { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u:  { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u:  { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u:  { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u:  { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u:  { return vec2<u32>(0x0E10100Fu, 0x1E0101u); } // S
        case 84u:  { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 86u:  { return vec2<u32>(0x11111111u, 0x040A0Au); } // V
        case 88u:  { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 89u:  { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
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

fn draw_str(px: f32, py: f32, ox: f32, oy: f32, cx_sz: f32, cy_sz: f32, gap: f32, count: i32, kind: i32) -> vec2<f32> {
    let pitch = cx_sz * 5.0 + gap;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= cy_sz * 7.0) { return vec2<f32>(0.0); }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= count) { return vec2<f32>(0.0); }
    let cx = lx - f32(ci) * pitch;
    if (cx >= cx_sz * 5.0) { return vec2<f32>(0.0); }
    let fx = fract(cx / cx_sz);
    let fy = fract(ly / cy_sz);
    let in_d = select(0.0, 1.0, fx > 0.14 && fx < 0.86 && fy > 0.14 && fy < 0.86);
    var ch = 32u;
    switch (kind) {
        case 0: { // "CD-7909J 4X OS" (14)
            switch (ci) {
                case 0: { ch = 67u; } case 1: { ch = 68u; } case 2: { ch = 45u; } case 3: { ch = 55u; }
                case 4: { ch = 57u; } case 5: { ch = 48u; } case 6: { ch = 57u; } case 7: { ch = 74u; }
                case 8: { ch = 32u; } case 9: { ch = 52u; } case 10: { ch = 88u; } case 11: { ch = 32u; }
                case 12: { ch = 79u; } case 13: { ch = 83u; } default: {}
            }
        }
        case 1: { // "TRK 07 03:42" (12)
            switch (ci) {
                case 0: { ch = 84u; } case 1: { ch = 82u; } case 2: { ch = 75u; } case 3: { ch = 32u; }
                case 4: { ch = 48u; } case 5: { ch = 55u; } case 6: { ch = 32u; } case 7: { ch = 48u; }
                case 8: { ch = 51u; } case 9: { ch = 58u; } case 10: { ch = 52u; } case 11: { ch = 50u; }
                default: {}
            }
        }
        case 2: { // "ALPINE 3347 · 11-BAND SFC" (25)
            switch (ci) {
                case 0: { ch = 65u; } case 1: { ch = 76u; } case 2: { ch = 80u; } case 3: { ch = 73u; }
                case 4: { ch = 78u; } case 5: { ch = 69u; } case 6: { ch = 32u; } case 7: { ch = 51u; }
                case 8: { ch = 51u; } case 9: { ch = 52u; } case 10: { ch = 55u; } case 11: { ch = 32u; }
                case 12: { ch = 183u; } case 13: { ch = 32u; } case 14: { ch = 49u; } case 15: { ch = 49u; }
                case 16: { ch = 45u; } case 17: { ch = 66u; } case 18: { ch = 65u; } case 19: { ch = 78u; }
                case 20: { ch = 68u; } case 21: { ch = 32u; } case 22: { ch = 83u; } case 23: { ch = 70u; }
                case 24: { ch = 67u; } default: {}
            }
        }
        case 3: { // "BBE"
            switch (ci) { case 0: { ch = 66u; } case 1: { ch = 66u; } case 2: { ch = 69u; } default: {} }
        }
        case 4: { // "SFC"
            switch (ci) { case 0: { ch = 83u; } case 1: { ch = 70u; } case 2: { ch = 67u; } default: {} }
        }
        case 5: { // "MEM"
            switch (ci) { case 0: { ch = 77u; } case 1: { ch = 69u; } case 2: { ch = 77u; } default: {} }
        }
        case 6: { // "DIR"
            switch (ci) { case 0: { ch = 68u; } case 1: { ch = 73u; } case 2: { ch = 82u; } default: {} }
        }
        case 10: { switch (ci) { case 0: { ch = 51u; } case 1: { ch = 49u; } case 2: { ch = 46u; } case 3: { ch = 53u; } default: {} } } // 31.5
        case 11: { switch (ci) { case 0: { ch = 54u; } case 1: { ch = 51u; } default: {} } } // 63
        case 12: { switch (ci) { case 0: { ch = 49u; } case 1: { ch = 50u; } case 2: { ch = 53u; } default: {} } } // 125
        case 13: { switch (ci) { case 0: { ch = 50u; } case 1: { ch = 53u; } case 2: { ch = 48u; } default: {} } } // 250
        case 14: { switch (ci) { case 0: { ch = 53u; } case 1: { ch = 48u; } case 2: { ch = 48u; } default: {} } } // 500
        case 15: { switch (ci) { case 0: { ch = 49u; } case 1: { ch = 75u; } default: {} } } // 1K
        case 16: { switch (ci) { case 0: { ch = 50u; } case 1: { ch = 75u; } default: {} } } // 2K
        case 17: { switch (ci) { case 0: { ch = 52u; } case 1: { ch = 75u; } default: {} } } // 4K
        case 18: { switch (ci) { case 0: { ch = 56u; } case 1: { ch = 75u; } default: {} } } // 8K
        case 19: { switch (ci) { case 0: { ch = 49u; } case 1: { ch = 50u; } case 2: { ch = 75u; } default: {} } } // 12K
        case 20: { switch (ci) { case 0: { ch = 49u; } case 1: { ch = 54u; } case 2: { ch = 75u; } default: {} } } // 16K
        default: {}
    }
    return vec2<f32>(in_d, dot5x7(ch, i32(floor(cx / cx_sz)), i32(floor(ly / cy_sz))) * in_d);
}

fn seg7_digit(d: u32) -> u32 {
    // bits: 0=a(top), 1=b(tr), 2=c(br), 3=d(bot), 4=e(bl), 5=f(tl), 6=g(mid)
    switch (d) {
        case 0u: { return 0x3Fu; }
        case 1u: { return 0x06u; }
        case 2u: { return 0x5Bu; }
        case 3u: { return 0x4Fu; }
        case 4u: { return 0x66u; }
        case 5u: { return 0x6Du; }
        case 6u: { return 0x7Du; }
        case 7u: { return 0x07u; }
        case 8u: { return 0x7Fu; }
        case 9u: { return 0x6Fu; }
        default: { return 0u; }
    }
}

fn draw_seg7(px: f32, py: f32, ox: f32, oy: f32, w: f32, h: f32, digit: u32) -> f32 {
    let lx = (px - ox) / w;
    let ly = (py - oy) / h;
    if (lx < 0.0 || lx > 1.0 || ly < 0.0 || ly > 1.0) { return 0.0; }
    let mask = seg7_digit(digit);
    let tx = 0.20;
    let ty = 0.14;
    var lit = 0.0;
    if ((mask & 0x01u) != 0u && ly < ty && lx > 0.12 && lx < 0.88) { lit = 1.0; }
    if ((mask & 0x02u) != 0u && lx > 1.0 - tx && ly > 0.08 && ly < 0.48) { lit = 1.0; }
    if ((mask & 0x04u) != 0u && lx > 1.0 - tx && ly > 0.52 && ly < 0.92) { lit = 1.0; }
    if ((mask & 0x08u) != 0u && ly > 1.0 - ty && lx > 0.12 && lx < 0.88) { lit = 1.0; }
    if ((mask & 0x10u) != 0u && lx < tx && ly > 0.52 && ly < 0.92) { lit = 1.0; }
    if ((mask & 0x20u) != 0u && lx < tx && ly > 0.08 && ly < 0.48) { lit = 1.0; }
    if ((mask & 0x40u) != 0u && ly > 0.44 && ly < 0.56 && lx > 0.14 && lx < 0.86) { lit = 1.0; }
    return lit;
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
    let bg = vec3<f32>(0.0014, 0.0068, 0.0034);
    let emerald = vec3<f32>(0.055, 0.980, 0.285);   // #1ee878 Alpine Emerald
    let mint = vec3<f32>(0.380, 1.000, 0.620);      // Bright VFD phosphor core
    let amber = vec3<f32>(1.000, 0.580, 0.080);     // Subtle peak clip pip
    let scan_mask = select(1.0, 0.86, (gid.y & 3u) == 3u);

    // -----------------------------------------------------------------------
    // UPPER BAY: 7909J Numerical Track / Frequency Window (py in [0..95])
    // Note: texture aspect is ~2.18x taller than wide on mesh -> use cy_sz ~ 0.46 * cx_sz
    // -----------------------------------------------------------------------
    if (gid.y < 96u) {
        var col = bg;
        let t_lbl = draw_str(px, py, 36.0, 22.0, 5.2, 2.4, 6.0, 14, 0);
        if (t_lbl.x > 0.5) {
            col = mix(col + emerald * 0.04, emerald * 1.45, t_lbl.y) * scan_mask;
        }
        let t_trk = draw_str(px, py, 36.0, 52.0, 4.6, 2.1, 5.2, 12, 1);
        if (t_trk.x > 0.5) {
            col = mix(col + mint * 0.04, mint * 1.55, t_trk.y) * scan_mask;
        }
        // Large crisp emerald 7-segment CD frequency readout: "107.9"
        let s0 = draw_seg7(px, py, 590.0, 23.0, 42.0, 48.0, 1u);
        let s1 = draw_seg7(px, py, 646.0, 23.0, 42.0, 48.0, 0u);
        let s2 = draw_seg7(px, py, 702.0, 23.0, 42.0, 48.0, 7u);
        let dot_hit = select(0.0, 1.0, length(vec2<f32>((px - 758.0) * 0.46, py - 65.0)) < 5.5);
        let s3 = draw_seg7(px, py, 774.0, 23.0, 42.0, 48.0, 9u);
        if (s0 + s1 + s2 + s3 + dot_hit > 0.5) {
            col = mint * 2.10 * scan_mask;
        }
        // Right stereo level mini-bargraph
        let lv_l = clamp(u_w5.status_b.z, 0.05, 1.0);
        let lv_r = clamp(u_w5.status_b.w, 0.05, 1.0);
        if (px >= 850.0 && px <= 990.0) {
            let f_bar = (px - 850.0) / 140.0;
            let seg_on = fract(f_bar * 12.0) > 0.22;
            if (seg_on && py >= 28.0 && py <= 43.0) {
                col = select(emerald * 0.08, select(emerald * 1.5, amber * 2.1, f_bar > 0.78), f_bar <= lv_l);
            }
            if (seg_on && py >= 52.0 && py <= 67.0) {
                col = select(emerald * 0.08, select(emerald * 1.5, amber * 2.1, f_bar > 0.78), f_bar <= lv_r);
            }
        }
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_w5.tuning, false), 1.0));
        return;
    }

    // -----------------------------------------------------------------------
    // LOWER BAY: Alpine 3347 11-Band Spectrum Analyzer & SFC Curve (py in [96..383])
    // Note: texture aspect is slightly wide (0.80x) -> use cy_sz ~ 1.25 * cx_sz
    // -----------------------------------------------------------------------
    let ly = py - 96.0; // 0..287
    var col = bg;

    // Subtle VFD horizontal grid heater filaments
    let mesh_x = gid.x & 3u;
    let mesh_mask = select(1.0, 0.88, mesh_x == 3u) * scan_mask;

    let hdr = draw_str(px, ly, 36.0, 24.0, 2.3, 3.0, 3.6, 25, 2);
    if (hdr.x > 0.5) {
        col = mix(bg + emerald * 0.04, emerald * 1.50, hdr.y) * mesh_mask;
    }

    // Live BBE / S.F.C. / MEM status badges in header right (clear of top bezel overhang)
    let bbe_on = u_w5.status_a.x > 0.5;
    let sfc_on = u_w5.status_a.z > 0.5;
    let dsp_live = u_w5.status_b.y < 0.5;
    for (var b = 0; b < 3; b = b + 1) {
        let bx0 = 708.0 + f32(b) * 96.0;
        let is_on = select(select(dsp_live, sfc_on, b == 1), bbe_on, b == 0);
        if (px >= bx0 && px <= bx0 + 82.0 && ly >= 20.0 && ly <= 49.0) {
            let bdr = px < bx0 + 2.5 || px > bx0 + 79.5 || ly < 22.5 || ly > 46.5;
            if (bdr) {
                col = select(emerald * 0.20, mint * 1.65, is_on);
            }
            let txt = draw_str(px, ly, bx0 + 18.0, 25.0, 2.0, 2.6, 3.0, 3, select(5, 3 + b, b < 2));
            if (txt.x > 0.5 && txt.y > 0.5) {
                col = select(emerald * 0.35, mint * 1.85, is_on);
            }
        }
    }

    if (ly >= 56.0 && ly < 58.0 && px >= 32.0 && px <= 992.0) {
        col += emerald * 0.35;
    }

    // 11-Band Emerald Matrix + Electronic Sound Field / EQ Curve Overlay
    let mx0 = 36.0;
    let mw = 952.0;
    let my0 = 66.0;
    let mh = 166.0;
    let mid_y = my0 + mh * 0.5;
    if (px >= mx0 && px < mx0 + mw && ly >= my0 && ly <= my0 + mh) {
        let u_m = (px - mx0) / mw;
        let v_m = 1.0 - (ly - my0) / mh;
        if (abs(v_m - 0.5) < 0.010 && (gid.x & 7u) < 4u) {
            col += emerald * 0.26;
        }
        if ((abs(v_m - 0.25) < 0.008 || abs(v_m - 0.75) < 0.008) && (gid.x & 15u) < 4u) {
            col += emerald * 0.14;
        }

        let bi_f = floor(u_m * 11.0);
        let bi = i32(clamp(bi_f, 0.0, 10.0));
        let bx = fract(u_m * 11.0);
        let fft_bin = i32(clamp((bi_f + 0.5) / 11.0 * 475.0, 0.0, 511.0));
        let raw_fft = safe_fin(textureLoad(t_audio_data, vec2<i32>(fft_bin, 0), 0).b);
        let lv = clamp(max(read32(u_w5.levels_32, bi) * 0.96, raw_fft * 0.72), 0.0, 0.96);
        let pk = clamp(max(read32(u_w5.peaks_32, bi), lv), lv, 0.99);

        let segs = 16.0;
        let seg_i = floor(v_m * segs);
        let seg_f = fract(v_m * segs);
        let seg_thr = (seg_i + 0.5) / segs;

        if (bx > 0.13 && bx < 0.87 && seg_f > 0.16 && seg_f < 0.84) {
            let is_pk = (pk > 0.004) && abs(seg_thr - pk) < (0.48 / segs);
            let is_top = seg_thr > 0.82;
            var seg_c = emerald * 0.045;
            if (seg_thr <= lv) {
                seg_c = mix(emerald, mint, seg_thr * 0.45) * (0.85 + 0.45 * seg_thr);
                if (is_top) {
                    seg_c = mix(mint, amber, 0.72) * 1.85;
                }
            }
            if (is_pk) {
                seg_c = select(mint * 2.05, amber * 2.25, peak_is_hot(pk));
            }
            col = bg + seg_c * mesh_mask;
        }

        // Electronic Sound Field / EQ Curve ribbon overlaid cleanly across the 11 bands
        let eq_v = sample_curve(u_m);
        let sfc_lift = select(0.0, 0.16 * sin(u_m * 3.1415926), sfc_on);
        let curve_y = mid_y - (eq_v * 0.68 + sfc_lift) * (mh * 0.44);
        let dy_c = abs(ly - curve_y);
        if (dy_c < 4.8) {
            let glow = exp(-dy_c * dy_c * 0.34);
            col = max(col, mint * glow * 2.15);
        }
    }

    // 11 ISO Frequency Labels ("31.5" .. "16K") clear of bottom bezel
    if (ly >= 238.0 && ly <= 268.0 && px >= mx0 && px < mx0 + mw) {
        let cell_w = mw / 11.0;
        let bi = i32(clamp(floor((px - mx0) / cell_w), 0.0, 10.0));
        let cx = mx0 + f32(bi) * cell_w;
        var cnt = 2;
        if (bi == 0) { cnt = 4; }
        else if (bi == 2 || bi == 3 || bi == 4 || bi == 9 || bi == 10) { cnt = 3; }
        let lw = f32(cnt) * (2.1 * 5.0 + 2.4) - 2.4;
        let ox = cx + (cell_w - lw) * 0.5;
        let fv = draw_str(px, ly, ox, 240.0, 2.1, 2.8, 2.4, cnt, 10 + bi);
        if (fv.x > 0.5 && fv.y > 0.5) {
            col = emerald * 1.65 * mesh_mask;
        }
    }

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_w5.tuning, false), 1.0));
}

fn peak_is_hot(p: f32) -> bool {
    return p > 0.80;
}
