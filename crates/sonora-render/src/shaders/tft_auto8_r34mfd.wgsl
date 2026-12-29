// 1999 Nissan Skyline GT-R BNR34 Polyphony Digital MFD — DSP Audio RTA Telemetry Mode
// Target: 1280x512 Rgba16Float (5.8" anti-reflective TFT, exact 2.5:1 aspect)
// STRICTLY AUDIO TELEMETRY: zero vehicle speed, RPM, boost, or G-force gauges.
// Left/Center 65%: 20-band (25 Hz - 20 kHz) Polyphony amber-gold & white-crest RTA + ruby peaks + EQ trace.
// Right 35%: Three horizontal Polyphony bar-gauges with tabular-nums readouts for:
//   1) SUB SPL (dB)   2) CREST FACTOR (dB)   3) STEREO PHASE (-1..+1)

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CarWave08VfdUniform {
    levels_32: array<vec4<f32>, 8>,
    peaks_32: array<vec4<f32>, 8>,
    eq_curve_32: array<vec4<f32>, 8>,
    eq_nodes_16: array<vec4<f32>, 4>,
    status_a: vec4<f32>,  // [dbfb_on, dbfb_gain_norm, surround_on, venue_code]
    status_b: vec4<f32>,  // [master_vol_norm, dsp_bypass, l_meter, r_meter]
    anim: vec4<f32>,      // [anim_time_sec, beat_phase, transient_env, stereo_width]
    telemetry: vec4<f32>, // [sub_spl_db, crest_factor_db, stereo_phase_corr, sub_spl_peak_db],
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w8: CarWave08VfdUniform;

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


fn read32(arr: array<vec4<f32>, 8>, idx_in: i32) -> f32 {
    let idx = clamp(idx_in, 0, 31);
    let v = arr[idx / 4];
    switch (idx % 4) {
        case 0: { return v.x; }
        case 1: { return v.y; }
        case 2: { return v.z; }
        default: { return v.w; }
    }
}

fn read16(arr: array<vec4<f32>, 4>, idx_in: i32) -> f32 {
    let idx = clamp(idx_in, 0, 15);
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
        case 40u:  { return vec2<u32>(0x08080402u, 0x020408u); } // (
        case 41u:  { return vec2<u32>(0x02020408u, 0x080402u); } // )
        case 43u:  { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 45u:  { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u:  { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 47u:  { return vec2<u32>(0x04020101u, 0x101008u); } // /
        case 48u:  { return vec2<u32>(0x1513110Eu, 0x0E1119u); } // 0
        case 49u:  { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u:  { return vec2<u32>(0x0601110Eu, 0x1F1008u); } // 2
        case 51u:  { return vec2<u32>(0x0E01011Eu, 0x1E0101u); } // 3
        case 52u:  { return vec2<u32>(0x1F120A06u, 0x020202u); } // 4
        case 53u:  { return vec2<u32>(0x1E10101Fu, 0x1E0101u); } // 5
        case 54u:  { return vec2<u32>(0x1E10100Eu, 0x0E1111u); } // 6
        case 55u:  { return vec2<u32>(0x0402011Fu, 0x080808u); } // 7
        case 56u:  { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 57u:  { return vec2<u32>(0x0F11110Eu, 0x0E0101u); } // 9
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
        case 89u:  { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 100u: { return vec2<u32>(0x130D0101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x18141210u, 0x111214u); } // k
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

fn draw_char(px: i32, py: i32, ox: i32, oy: i32, sx: i32, sy: i32, ch: u32) -> bool {
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0 || ly < 0 || lx >= sx * 5 || ly >= sy * 7) { return false; }
    return dot5x7(ch, lx / sx, ly / sy) > 0.5;
}

fn draw_str(px: i32, py: i32, ox: i32, oy: i32, sx: i32, sy: i32, gap: i32, kind: i32, len: i32) -> bool {
    let pitch = sx * 5 + gap;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0 || ly < 0 || ly >= sy * 7) { return false; }
    let ci = lx / pitch;
    if (ci < 0 || ci >= len) { return false; }
    let cx = lx - ci * pitch;
    if (cx >= sx * 5) { return false; }
    var ch = 32u;
    switch (kind) {
        case 0: { // "NISMO / POLYPHONY · BNR34 DSP RTA" (33)
            switch (ci) {
                case 0: { ch = 78u; } case 1: { ch = 73u; } case 2: { ch = 83u; } case 3: { ch = 77u; } case 4: { ch = 79u; }
                case 6: { ch = 47u; }
                case 8: { ch = 80u; } case 9: { ch = 79u; } case 10: { ch = 76u; } case 11: { ch = 89u; }
                case 12: { ch = 80u; } case 13: { ch = 72u; } case 14: { ch = 79u; } case 15: { ch = 78u; } case 16: { ch = 89u; }
                case 18: { ch = 183u; }
                case 20: { ch = 66u; } case 21: { ch = 78u; } case 22: { ch = 82u; } case 23: { ch = 51u; } case 24: { ch = 52u; }
                case 26: { ch = 68u; } case 27: { ch = 83u; } case 28: { ch = 80u; }
                case 30: { ch = 82u; } case 31: { ch = 84u; } case 32: { ch = 65u; }
                default: {}
            }
        }
        case 1: { // "48.0kHz" (7)
            switch (ci) { case 0: { ch = 52u; } case 1: { ch = 56u; } case 2: { ch = 46u; } case 3: { ch = 48u; } case 4: { ch = 107u; } case 5: { ch = 72u; } case 6: { ch = 122u; } default: {} }
        }
        case 2: { // "PEAK" (4)
            switch (ci) { case 0: { ch = 80u; } case 1: { ch = 69u; } case 2: { ch = 65u; } case 3: { ch = 75u; } default: {} }
        }
        case 3: { // "DBFB" (4)
            switch (ci) { case 0: { ch = 68u; } case 1: { ch = 66u; } case 2: { ch = 70u; } case 3: { ch = 66u; } default: {} }
        }
        case 4: { // "EQ" (2)
            switch (ci) { case 0: { ch = 69u; } case 1: { ch = 81u; } default: {} }
        }
        case 5: { // "SUB SPL (dB)" (12)
            switch (ci) {
                case 0: { ch = 83u; } case 1: { ch = 85u; } case 2: { ch = 66u; }
                case 4: { ch = 83u; } case 5: { ch = 80u; } case 6: { ch = 76u; }
                case 8: { ch = 40u; } case 9: { ch = 100u; } case 10: { ch = 66u; } case 11: { ch = 41u; }
                default: {}
            }
        }
        case 6: { // "CREST FACTOR (dB)" (17)
            switch (ci) {
                case 0: { ch = 67u; } case 1: { ch = 82u; } case 2: { ch = 69u; } case 3: { ch = 83u; } case 4: { ch = 84u; }
                case 6: { ch = 70u; } case 7: { ch = 65u; } case 8: { ch = 67u; } case 9: { ch = 84u; } case 10: { ch = 79u; } case 11: { ch = 82u; }
                case 13: { ch = 40u; } case 14: { ch = 100u; } case 15: { ch = 66u; } case 16: { ch = 41u; }
                default: {}
            }
        }
        case 7: { // "STEREO PHASE (-1..+1)" (21)
            switch (ci) {
                case 0: { ch = 83u; } case 1: { ch = 84u; } case 2: { ch = 69u; } case 3: { ch = 82u; } case 4: { ch = 69u; } case 5: { ch = 79u; }
                case 7: { ch = 80u; } case 8: { ch = 72u; } case 9: { ch = 65u; } case 10: { ch = 83u; } case 11: { ch = 69u; }
                case 13: { ch = 40u; } case 14: { ch = 45u; } case 15: { ch = 49u; } case 16: { ch = 46u; } case 17: { ch = 46u; } case 18: { ch = 43u; } case 19: { ch = 49u; } case 20: { ch = 41u; }
                default: {}
            }
        }
        case 8: { // "dBFS" (4)
            switch (ci) { case 0: { ch = 100u; } case 1: { ch = 66u; } case 2: { ch = 70u; } case 3: { ch = 83u; } default: {} }
        }
        case 9: { // "25Hz" (4)
            switch (ci) { case 0: { ch = 50u; } case 1: { ch = 53u; } case 2: { ch = 72u; } case 3: { ch = 122u; } default: {} }
        }
        case 10: { // "160Hz" (5)
            switch (ci) { case 0: { ch = 49u; } case 1: { ch = 54u; } case 2: { ch = 48u; } case 3: { ch = 72u; } case 4: { ch = 122u; } default: {} }
        }
        case 11: { // "1kHz" (4)
            switch (ci) { case 0: { ch = 49u; } case 1: { ch = 107u; } case 2: { ch = 72u; } case 3: { ch = 122u; } default: {} }
        }
        case 12: { // "6.3k" (4)
            switch (ci) { case 0: { ch = 54u; } case 1: { ch = 46u; } case 2: { ch = 51u; } case 3: { ch = 107u; } default: {} }
        }
        case 13: { // "20kHz" (5)
            switch (ci) { case 0: { ch = 50u; } case 1: { ch = 48u; } case 2: { ch = 107u; } case 3: { ch = 72u; } case 4: { ch = 122u; } default: {} }
        }
        default: {}
    }
    return dot5x7(ch, cx / sx, ly / sy) > 0.5;
}

// Fixed-width tabular-nums formatter for "XXX.X" (SPL) or "XX.X" (Crest)
fn draw_spl_num(px: i32, py: i32, ox: i32, oy: i32, val: f32) -> bool {
    let tenths = clamp(i32(round(val * 10.0)), 0, 1999);
    let d100 = tenths / 1000;
    let d10 = (tenths / 100) % 10;
    let d1 = (tenths / 10) % 10;
    let ddec = tenths % 10;
    let pitch = 20;
    var hit = false;
    if (d100 > 0) { hit = hit || draw_char(px, py, ox, oy, 3, 4, u32(48 + d100)); }
    hit = hit || draw_char(px, py, ox + pitch, oy, 3, 4, u32(48 + d10));
    hit = hit || draw_char(px, py, ox + pitch * 2, oy, 3, 4, u32(48 + d1));
    hit = hit || draw_char(px, py, ox + pitch * 3 - 2, oy, 2, 4, 46u);
    hit = hit || draw_char(px, py, ox + pitch * 3 + 10, oy, 3, 4, u32(48 + ddec));
    return hit;
}

fn draw_crest_num(px: i32, py: i32, ox: i32, oy: i32, val: f32) -> bool {
    let tenths = clamp(i32(round(val * 10.0)), 0, 999);
    let d10 = tenths / 100;
    let d1 = (tenths / 10) % 10;
    let ddec = tenths % 10;
    let pitch = 20;
    var hit = false;
    if (d10 > 0) { hit = hit || draw_char(px, py, ox, oy, 3, 4, u32(48 + d10)); }
    hit = hit || draw_char(px, py, ox + pitch, oy, 3, 4, u32(48 + d1));
    hit = hit || draw_char(px, py, ox + pitch * 2 - 2, oy, 2, 4, 46u);
    hit = hit || draw_char(px, py, ox + pitch * 2 + 10, oy, 3, 4, u32(48 + ddec));
    return hit;
}

fn draw_phase_num(px: i32, py: i32, ox: i32, oy: i32, val: f32) -> bool {
    let sign_ch = select(45u, 43u, val >= 0.0);
    let hundredths = clamp(i32(round(abs(val) * 100.0)), 0, 100);
    let d1 = hundredths / 100;
    let d_t = (hundredths / 10) % 10;
    let d_h = hundredths % 10;
    let pitch = 20;
    var hit = false;
    hit = hit || draw_char(px, py, ox, oy, 3, 4, sign_ch);
    hit = hit || draw_char(px, py, ox + pitch, oy, 3, 4, u32(48 + d1));
    hit = hit || draw_char(px, py, ox + pitch * 2 - 2, oy, 2, 4, 46u);
    hit = hit || draw_char(px, py, ox + pitch * 2 + 10, oy, 3, 4, u32(48 + d_t));
    hit = hit || draw_char(px, py, ox + pitch * 3 + 10, oy, 3, 4, u32(48 + d_h));
    return hit;
}

fn draw_db_tick_label(px: i32, py: i32, ox: i32, oy: i32, row_idx: i32) -> bool {
    // 0, -12, -24, -36, -48
    switch (row_idx) {
        case 0: { return draw_char(px, py, ox + 30, oy, 2, 2, 48u); }
        case 1: {
            return draw_char(px, py, ox, oy, 2, 2, 45u)
                || draw_char(px, py, ox + 14, oy, 2, 2, 49u)
                || draw_char(px, py, ox + 28, oy, 2, 2, 50u);
        }
        case 2: {
            return draw_char(px, py, ox, oy, 2, 2, 45u)
                || draw_char(px, py, ox + 14, oy, 2, 2, 50u)
                || draw_char(px, py, ox + 28, oy, 2, 2, 52u);
        }
        case 3: {
            return draw_char(px, py, ox, oy, 2, 2, 45u)
                || draw_char(px, py, ox + 14, oy, 2, 2, 51u)
                || draw_char(px, py, ox + 28, oy, 2, 2, 54u);
        }
        default: {
            return draw_char(px, py, ox, oy, 2, 2, 45u)
                || draw_char(px, py, ox + 14, oy, 2, 2, 52u)
                || draw_char(px, py, ox + 28, oy, 2, 2, 56u);
        }
    }
}

fn eval_eq_spline(u_s: f32) -> f32 {
    let pos = clamp(u_s, 0.0, 1.0) * 31.0;
    let i0 = i32(floor(pos));
    let i1 = min(i0 + 1, 31);
    let frac = pos - f32(i0);
    return mix(read32(u_w8.eq_curve_32, i0), read32(u_w8.eq_curve_32, i1), frac);
}

@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1280.0, _fh / 512.0);
    let _fx_log = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 640.0;
    let _fy_log = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 256.0;
    if (_fx_log < 0.0 || _fx_log >= 1280.0 || _fy_log < 0.0 || _fy_log >= 512.0) {
        let _mg = select(1.0, 0.90, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.004, 0.008, 0.014) * _mg, 1.0));
        return;
    }
    let px = i32(floor(_fx_log));
    let py = i32(floor(_fy_log));

    // Authentic Polyphony Digital / BNR34 MFD palette (deep anthracite TFT + amber-gold + white + ruby)
    let c_bg = vec3<f32>(0.011, 0.015, 0.024);       // #0c1016 deep gunmetal TFT substrate
    let c_panel = vec3<f32>(0.022, 0.028, 0.042);
    let c_grid = vec3<f32>(0.105, 0.145, 0.210);     // crisp gunmetal graticule
    let c_amber = vec3<f32>(1.180, 0.720, 0.095);    // #ffb824 Polyphony amber-gold
    let c_white = vec3<f32>(0.980, 0.990, 1.020);    // stencil white
    let c_ruby = vec3<f32>(1.380, 0.095, 0.145);     // #ff2438 Nismo ruby peak-hold tick
    let scanline = select(1.0, 0.94, (gid.y & 1u) == 1u);

    var col = c_bg;
    let dbfb_on = u_w8.status_a.x > 0.5;
    let bypass_on = u_w8.status_b.y > 0.5;

    // Subtle brushed TFT outer bezel frame
    if (px >= 16 && px <= 1264 && py >= 12 && py <= 500) {
        if (px <= 18 || px >= 1262 || py <= 14 || py >= 498) {
            col = c_grid * 1.15;
        }
    }

    // ========================================================================
    // TOP HEADER (py in [18..58]) — Polyphony Digital / Nismo DSP RTA title
    // ========================================================================
    if (py >= 18 && py <= 58 && px >= 24 && px <= 1256) {
        col = c_panel * 1.18;
        if (py == 58) {
            col = c_amber * 0.92;
        }
        // Ruby accent slash beside NISMO
        if (px >= 32 && px <= 39 && py >= 25 && py <= 49) {
            col = c_ruby * 1.25;
        }
        if (draw_str(px, py, 48, 28, 3, 3, 3, 0, 33)) {
            col = c_white * 1.38;
        }
        // Status pills on right: "48.0kHz", "PEAK", "DBFB", "EQ"
        if (py >= 24 && py <= 50) {
            if (px >= 826 && px <= 964) {
                let bdr = px <= 828 || px >= 962 || py <= 26 || py >= 48;
                if (bdr) { col = c_amber * 0.95; }
                if (draw_str(px, py, 838, 30, 2, 2, 4, 1, 7)) { col = c_amber * 1.40; }
            } else if (px >= 978 && px <= 1062) {
                let bdr = px <= 980 || px >= 1060 || py <= 26 || py >= 48;
                if (bdr) { col = c_ruby * 1.15; }
                if (draw_str(px, py, 992, 30, 2, 2, 4, 2, 4)) { col = c_ruby * 1.45; }
            } else if (px >= 1076 && px <= 1160) {
                let bdr = px <= 1078 || px >= 1158 || py <= 26 || py >= 48;
                if (bdr) { col = select(c_grid * 0.95, c_amber * 1.15, dbfb_on); }
                if (draw_str(px, py, 1090, 30, 2, 2, 4, 3, 4)) { col = select(c_grid * 1.25, c_amber * 1.48, dbfb_on); }
            } else if (px >= 1174 && px <= 1244) {
                let eq_on = !bypass_on;
                let bdr = px <= 1176 || px >= 1242 || py <= 26 || py >= 48;
                if (bdr) { col = select(c_grid * 0.95, c_white * 1.10, eq_on); }
                if (draw_str(px, py, 1194, 30, 2, 2, 4, 4, 2)) { col = select(c_grid * 1.25, c_white * 1.42, eq_on); }
            }
        }
    }

    // ========================================================================
    // MAIN STAGE (LEFT/CENTER 65%): 20-Band Amber-Gold / White-Crest RTA
    // Frame: px in [28..820], py in [72..474]; plot area: px in [92..804], py in [96..428]
    // ========================================================================
    if (px >= 28 && px <= 820 && py >= 72 && py <= 474) {
        col = c_panel * 0.88;
        if (px <= 30 || px >= 818 || py <= 74 || py >= 472) {
            col = c_grid * 1.32;
        }
        // Corner amber brackets
        if ((px <= 44 || px >= 804) && (py <= 76 || py >= 470)) {
            col = c_amber * 1.12;
        }
        if ((px <= 32 || px >= 816) && (py <= 88 || py >= 458)) {
            col = c_amber * 1.12;
        }

        // Left dBFS unit tag & ticks (0, -12, -24, -36, -48)
        if (draw_str(px, py, 36, 75, 2, 2, 2, 8, 4)) {
            col = c_white * 1.12;
        }
        for (var r = 0; r < 5; r = r + 1) {
            let gy = 104 + r * 80;
            if (draw_db_tick_label(px, py, 36, gy - 6, r)) {
                col = c_white * 1.05;
            }
            if (px >= 92 && px <= 804 && abs(py - gy) == 0) {
                col = select(c_grid * 0.85, c_amber * 0.42, r == 2);
            }
        }

        // Minor horizontal grid lines
        if (px >= 92 && px <= 804 && py >= 98 && py <= 426) {
            if (((py - 98) % 41) == 0 && (fract(_fx_log / 6.0) < 0.5)) {
                col = max(col, c_grid * 0.42);
            }
            // Vertical band guide ticks
            if (((px - 98) % 35) == 0) {
                col = max(col, c_grid * 0.30);
            }
        }

        // 20-Band (25 Hz - 20 kHz) segmented amber-gold & white-crest RTA bars
        // 20 * 35 = 700 px -> px in [98..798], py in [98..426] (328 px -> 32 segments of 10 px)
        if (px >= 98 && px < 798 && py >= 98 && py <= 426) {
            let rx = px - 98;
            let band = clamp(rx / 35, 0, 19);
            let bx = rx % 35;
            let in_bar = bx >= 4 && bx < 31;

            if (in_bar) {
                let lv = clamp(read32(u_w8.levels_32, band), 0.0, 1.0);
                let pk = clamp(read32(u_w8.peaks_32, band), lv, 1.0);
                let by = 426 - py;
                let seg = by / 10;
                let sf = by % 10;
                let lit_segs = i32(floor(lv * 32.0 + 0.35));
                let pk_seg = clamp(i32(floor(pk * 31.0 + 0.35)), 0, 31);

                if (sf < 7 && seg >= 0 && seg < 32) {
                    if (seg < lit_segs) {
                        let ht = f32(seg) / 31.0;
                        let grad = mix(c_amber * 0.90, c_white * 1.24, smoothstep(0.58, 0.92, ht));
                        col = select(grad, c_ruby * 1.28, seg >= 29);
                    } else if (seg == pk_seg && pk > 0.08) {
                        col = c_ruby * 1.56;
                    } else {
                        col = c_grid * 0.14;
                    }
                }
            }
        }

        // Continuous active EQ target curve + 10 node pips
        if (px >= 98 && px < 798 && py >= 98 && py <= 426) {
            let u_s = f32(px - 98) / 699.0;
            let eq_v = eval_eq_spline(u_s);
            let eq_y = 262.0 - eq_v * 118.0;
            let dy = abs(f32(py) - eq_y);
            if (dy < 2.2) {
                let glow = exp(-dy * dy * 0.72);
                col = mix(col, c_white * 1.38, glow * 0.85);
            }
            for (var k = 0; k < 10; k = k + 1) {
                let kx = 114 + (k * 668) / 9;
                let ky = clamp(i32(round(262.0 - read16(u_w8.eq_nodes_16, k) * 118.0)), 104, 420);
                if (abs(px - kx) <= 4 && abs(py - ky) <= 4) {
                    if (abs(px - kx) <= 2 && abs(py - ky) <= 2) {
                        col = c_white * 1.48;
                    } else {
                        col = c_ruby * 1.32;
                    }
                }
            }
        }

        // Bottom frequency stencil labels (25Hz, 160Hz, 1kHz, 6.3k, 20kHz)
        if (draw_str(px, py, 94, 444, 2, 2, 3, 9, 4))   { col = c_white * 1.05; }
        if (draw_str(px, py, 260, 444, 2, 2, 3, 10, 5)) { col = c_white * 1.05; }
        if (draw_str(px, py, 448, 444, 2, 2, 3, 11, 4)) { col = c_amber * 1.24; }
        if (draw_str(px, py, 608, 444, 2, 2, 3, 12, 4)) { col = c_white * 1.05; }
        if (draw_str(px, py, 738, 444, 2, 2, 3, 13, 5)) { col = c_white * 1.05; }
    }

    // ========================================================================
    // RIGHT TELEMETRY COLUMN (35%): 3 Horizontal Polyphony Bar-Gauges
    // px in [844..1252], 3 cards: [72..196], [211..335], [350..474]
    // ========================================================================
    let sub_spl = clamp(u_w8.telemetry.x, 70.0, 122.0);
    let crest_db = clamp(u_w8.telemetry.y, 3.0, 24.0);
    let phase_c = clamp(u_w8.telemetry.z, -1.0, 1.0);
    let sub_spl_pk = clamp(u_w8.telemetry.w, sub_spl, 122.0);

    // Card 1: SUB SPL (dB) [70..120]
    if (px >= 844 && px <= 1252 && py >= 72 && py <= 196) {
        col = c_panel * 0.96;
        if (px <= 846 || px >= 1250 || py <= 74 || py >= 194) { col = c_grid * 1.32; }
        if (py >= 72 && py <= 76 && px <= 920) { col = c_amber * 1.25; }
        if (draw_str(px, py, 862, 88, 2, 2, 3, 5, 12)) { col = c_white * 1.22; }
        if (draw_spl_num(px, py, 1138, 86, sub_spl)) { col = c_amber * 1.48; }

        // Segmented bargraph: 24 horizontal blocks across px in [862..1234], py in [132..168]
        if (px >= 862 && px < 1234 && py >= 132 && py <= 168) {
            let rx = px - 862;
            let seg = rx / 15;
            let sx = rx % 15;
            if (sx < 11 && seg >= 0 && seg < 24) {
                let norm = clamp((sub_spl - 70.0) / 50.0, 0.0, 1.0);
                let pk_norm = clamp((sub_spl_pk - 70.0) / 50.0, 0.0, 1.0);
                let lit = i32(floor(norm * 24.0 + 0.35));
                let pk_s = clamp(i32(floor(pk_norm * 23.0 + 0.35)), 0, 23);
                if (seg < lit) {
                    let is_hot = seg >= 19;
                    col = select(mix(c_amber, c_white, f32(seg) / 28.0), c_ruby * 1.35, is_hot);
                } else if (seg == pk_s) {
                    col = c_ruby * 1.56;
                } else {
                    col = c_grid * 0.22;
                }
            }
        }
        // Tick marks
        if (py >= 173 && py <= 179 && px >= 862 && px <= 1222 && ((px - 862) % 90) < 2) {
            col = c_white * 0.65;
        }
    }

    // Card 2: CREST FACTOR (dB) [0..24]
    if (px >= 844 && px <= 1252 && py >= 211 && py <= 335) {
        col = c_panel * 0.96;
        if (px <= 846 || px >= 1250 || py <= 213 || py >= 333) { col = c_grid * 1.32; }
        if (py >= 211 && py <= 215 && px <= 920) { col = c_amber * 1.25; }
        if (draw_str(px, py, 862, 227, 2, 2, 3, 6, 17)) { col = c_white * 1.22; }
        if (draw_crest_num(px, py, 1158, 225, crest_db)) { col = c_amber * 1.48; }

        if (px >= 862 && px < 1234 && py >= 271 && py <= 307) {
            let rx = px - 862;
            let seg = rx / 15;
            let sx = rx % 15;
            if (sx < 11 && seg >= 0 && seg < 24) {
                let norm = clamp(crest_db / 24.0, 0.0, 1.0);
                let lit = i32(floor(norm * 24.0 + 0.35));
                if (seg < lit) {
                    let is_hi = seg >= 18;
                    col = select(c_amber * (0.94 + 0.25 * f32(seg) / 24.0), c_white * 1.28, is_hi);
                } else {
                    col = c_grid * 0.22;
                }
            }
        }
        if (py >= 312 && py <= 318 && px >= 862 && px <= 1222 && ((px - 862) % 90) < 2) {
            col = c_white * 0.65;
        }
    }

    // Card 3: STEREO PHASE (-1..+1) bipolar center-zero bargraph
    if (px >= 844 && px <= 1252 && py >= 350 && py <= 474) {
        col = c_panel * 0.96;
        if (px <= 846 || px >= 1250 || py <= 352 || py >= 472) { col = c_grid * 1.32; }
        if (py >= 350 && py <= 354 && px <= 920) { col = c_amber * 1.25; }
        if (draw_str(px, py, 858, 366, 2, 2, 2, 7, 21)) { col = c_white * 1.22; }
        if (draw_phase_num(px, py, 1138, 364, phase_c)) {
            col = select(c_ruby * 1.45, c_amber * 1.48, phase_c >= 0.0);
        }

        // Bipolar center-zero segmented bargraph: 24 blocks centered at px = 1042
        let mid_x = 1042;
        if (px >= 862 && px < 1222 && py >= 410 && py <= 446) {
            let rx = px - 862;
            let seg = rx / 15; // 0..11 negative, 12..23 positive
            let sx = rx % 15;
            if (sx < 11 && seg >= 0 && seg < 24) {
                let s_pos = (f32(seg) + 0.5) / 12.0 - 1.0; // -0.96..+0.96
                let active_pos = phase_c >= 0.0 && s_pos >= 0.0 && s_pos <= phase_c;
                let active_neg = phase_c < 0.0 && s_pos < 0.0 && s_pos >= phase_c;
                if (active_pos) {
                    col = mix(c_amber * 1.05, c_white * 1.28, s_pos);
                } else if (active_neg) {
                    col = c_ruby * (1.05 + 0.42 * abs(s_pos));
                } else {
                    col = c_grid * 0.22;
                }
            }
        }
        if (abs(px - mid_x) <= 1 && py >= 404 && py <= 454) {
            col = c_white * 1.28;
        }
        if (py >= 451 && py <= 457 && px >= 862 && px <= 1222 && ((px - 862) % 90) < 2) {
            col = c_white * 0.65;
        }
    }

    // Footer micro legend
    if (px >= 28 && px <= 1252 && py >= 480 && py <= 496) {
        col = mix(col, c_amber * 0.14, 0.35);
    }

    let safe_col = clamp(max(col * scanline, vec3<f32>(0.0)), vec3<f32>(0.0), vec3<f32>(4.0));
    let opt_col = apply_cohort_b_optics(safe_col, gid, textureDimensions(t_out), u_w8.tuning, true, 0);
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(opt_col, 1.0));
}
