// 1992 JDM Bubble-Era Triple-DIN Center Console Spectrum Tower VFD
// Target: 1024x384 Rgba16Float split across 3 stacked DIN display quads:
// - Top Bay    (py in [10..74]):   Quartz AM/FM/CD Master Tuner VFD
// - Middle Bay (py in [90..282]):  13-Band Full-Width Panoramic Dual-Rail VFD + Lower Waterfall
// - Bottom Bay (py in [298..370]): Slave MD/Cassette Deck VFD + L/R Peak-Hold Bargraph
// Palette: 1992 Turquoise-Emerald (#36f8c8) & Warm-Coral (#ff5228) split-anode phosphor.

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
        case 74u:  { return vec2<u32>(0x02020207u, 0x0C1212u); } // J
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
        case 87u:  { return vec2<u32>(0x15111111u, 0x111B15u); } // W
        case 88u:  { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 89u:  { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 90u:  { return vec2<u32>(0x0402011Fu, 0x1F1008u); } // Z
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
        case 0: { // "FM1 82.5MHz · CD DIRECT" (23)
            switch (ci) {
                case 0: { ch = 70u; } case 1: { ch = 77u; } case 2: { ch = 49u; }
                case 4: { ch = 56u; } case 5: { ch = 50u; } case 6: { ch = 46u; }
                case 7: { ch = 53u; } case 8: { ch = 77u; } case 9: { ch = 72u; }
                case 10: { ch = 122u; } case 12: { ch = 183u; } case 14: { ch = 67u; }
                case 15: { ch = 68u; } case 17: { ch = 68u; } case 18: { ch = 73u; }
                case 19: { ch = 82u; } case 20: { ch = 69u; } case 21: { ch = 67u; }
                case 22: { ch = 84u; } default: {}
            }
        }
        case 1: { // "JDM ACOUSTIC DSP · 48kHz" (24)
            switch (ci) {
                case 0: { ch = 74u; } case 1: { ch = 68u; } case 2: { ch = 77u; }
                case 4: { ch = 65u; } case 5: { ch = 67u; } case 6: { ch = 79u; }
                case 7: { ch = 85u; } case 8: { ch = 83u; } case 9: { ch = 84u; }
                case 10: { ch = 73u; } case 11: { ch = 67u; } case 13: { ch = 68u; }
                case 14: { ch = 83u; } case 15: { ch = 80u; } case 17: { ch = 183u; }
                case 19: { ch = 52u; } case 20: { ch = 56u; } case 21: { ch = 107u; }
                case 22: { ch = 72u; } case 23: { ch = 122u; } default: {}
            }
        }
        case 2: { // "HALL" (4)
            switch (ci) { case 0: { ch = 72u; } case 1: { ch = 65u; } case 2: { ch = 76u; } case 3: { ch = 76u; } default: {} }
        }
        case 3: { // "LIVE" (4)
            switch (ci) { case 0: { ch = 76u; } case 1: { ch = 73u; } case 2: { ch = 86u; } case 3: { ch = 69u; } default: {} }
        }
        case 4: { // "STUDIO" (6)
            switch (ci) { case 0: { ch = 83u; } case 1: { ch = 84u; } case 2: { ch = 85u; } case 3: { ch = 68u; } case 4: { ch = 73u; } case 5: { ch = 79u; } default: {} }
        }
        case 5: { // "BASS DRIVE" (10)
            switch (ci) {
                case 0: { ch = 66u; } case 1: { ch = 65u; } case 2: { ch = 83u; } case 3: { ch = 83u; }
                case 5: { ch = 68u; } case 6: { ch = 82u; } case 7: { ch = 73u; } case 8: { ch = 86u; } case 9: { ch = 69u; }
                default: {}
            }
        }
        case 6: { // "MD/TAPE · DOLBY C" (17)
            switch (ci) {
                case 0: { ch = 77u; } case 1: { ch = 68u; } case 2: { ch = 47u; }
                case 3: { ch = 84u; } case 4: { ch = 65u; } case 5: { ch = 80u; } case 6: { ch = 69u; }
                case 8: { ch = 183u; } case 10: { ch = 68u; } case 11: { ch = 79u; } case 12: { ch = 76u; }
                case 13: { ch = 66u; } case 14: { ch = 89u; } case 16: { ch = 67u; } default: {}
            }
        }
        case 7: { // "ST" (2)
            switch (ci) { case 0: { ch = 83u; } case 1: { ch = 84u; } default: {} }
        }
        case 8: { // "QUARTZ" (6)
            switch (ci) { case 0: { ch = 81u; } case 1: { ch = 85u; } case 2: { ch = 65u; } case 3: { ch = 82u; } case 4: { ch = 84u; } case 5: { ch = 90u; } default: {} }
        }
        case 9: { // "VOL -" (5)
            switch (ci) { case 0: { ch = 86u; } case 1: { ch = 79u; } case 2: { ch = 76u; } case 4: { ch = 45u; } default: {} }
        }
        default: {}
    }
    return dot5x7(ch, cx / sx, ly / sy) > 0.5;
}

@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1024.0, _fh / 384.0);
    let _fx_log = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 512.0;
    let _fy_log = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 192.0;
    if (_fx_log < 0.0 || _fx_log >= 1024.0 || _fy_log < 0.0 || _fy_log >= 384.0) {
        let _mg = select(1.0, 0.90, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.004, 0.008, 0.014) * _mg, 1.0));
        return;
    }
    let px = i32(floor(_fx_log));
    let py = i32(floor(_fy_log));

    let c_bg = vec3<f32>(0.005, 0.011, 0.015);
    let c_em = vec3<f32>(0.212, 0.973, 0.784);    // #36f8c8 1992 turquoise-emerald
    let c_coral = vec3<f32>(1.000, 0.322, 0.157); // #ff5228 warm-coral split-anode
    let c_ghost = vec3<f32>(0.016, 0.036, 0.038);
    let mesh_wire = select(1.0, 0.86, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);

    var col = c_bg;
    let venue = i32(round(u_w8.status_a.w));
    let bass_on = u_w8.status_a.x > 0.5;
    let vol_db = clamp(i32(round((1.0 - clamp(u_w8.status_b.x, 0.0, 1.0)) * 48.0)), 0, 48);

    // ========================================================================
    // ZONE 1: TOP BAY — Quartz AM/FM/CD Master Tuner VFD (py in [10..74])
    // ========================================================================
    if (py >= 10 && py <= 74 && px >= 24 && px <= 1000) {
        col = c_bg + vec3<f32>(0.002, 0.007, 0.008);
        if (py == 10 || py == 74) {
            col += c_em * 0.25;
        }
        if (draw_str(px, py, 44, 24, 4, 2, 5, 0, 23)) {
            col = c_em * 1.38 * mesh_wire;
        }
        if (draw_str(px, py, 44, 52, 3, 2, 4, 8, 6)) {
            col = c_coral * 1.15 * mesh_wire;
        }
        // Stereo indicator badge
        if (px >= 640 && px <= 706 && py >= 22 && py <= 52) {
            let bdr = px <= 642 || px >= 704 || py <= 24 || py >= 50;
            if (bdr) {
                col = c_coral * 1.18;
            }
            if (draw_str(px, py, 652, 28, 3, 2, 6, 7, 2)) {
                col = c_coral * 1.45;
            }
        }
        // Volume attenuation numeric readout "VOL -XXdB"
        if (draw_str(px, py, 732, 28, 4, 2, 4, 9, 5)) {
            col = c_em * 1.24 * mesh_wire;
        }
        let d_tens = u32(48 + vol_db / 10);
        let d_ones = u32(48 + vol_db % 10);
        if (draw_char(px, py, 852, 28, 4, 2, d_tens) || draw_char(px, py, 878, 28, 4, 2, d_ones)) {
            col = c_coral * 1.40 * mesh_wire;
        }
        if (draw_char(px, py, 906, 28, 4, 2, 100u) || draw_char(px, py, 932, 28, 4, 2, 66u)) {
            col = c_em * 1.18 * mesh_wire;
        }
    }

    // ========================================================================
    // ZONE 2: MIDDLE BAY — Panoramic 13-Band Split-Anode VFD & Lower Waterfall
    // (py in [90..282])
    // ========================================================================
    if (py >= 90 && py <= 282 && px >= 16 && px <= 1008) {
        col = c_bg + vec3<f32>(0.002, 0.006, 0.007);
        // Header strip
        if (draw_str(px, py, 34, 100, 2, 2, 3, 1, 24)) {
            col = c_em * 1.32 * mesh_wire;
        }
        // DSP Venue / Bass Drive illuminated badges
        let badges_y0 = 96;
        let badges_y1 = 118;
        if (py >= badges_y0 && py <= badges_y1) {
            let h_on = venue == 1;
            let l_on = venue == 3;
            let s_on = venue == 6;
            if (px >= 470 && px <= 552) {
                let on = h_on;
                let bdr = px <= 472 || px >= 550 || py <= badges_y0 + 1 || py >= badges_y1 - 1;
                if (bdr) { col = select(c_em * 0.28, c_em * 1.15, on); }
                if (draw_str(px, py, 488, 100, 2, 2, 3, 2, 4)) {
                    col = select(c_em * 0.34, c_em * 1.48, on);
                }
            } else if (px >= 566 && px <= 648) {
                let on = l_on;
                let bdr = px <= 568 || px >= 646 || py <= badges_y0 + 1 || py >= badges_y1 - 1;
                if (bdr) { col = select(c_em * 0.28, c_em * 1.15, on); }
                if (draw_str(px, py, 584, 100, 2, 2, 3, 3, 4)) {
                    col = select(c_em * 0.34, c_em * 1.48, on);
                }
            } else if (px >= 662 && px <= 768) {
                let on = s_on;
                let bdr = px <= 664 || px >= 766 || py <= badges_y0 + 1 || py >= badges_y1 - 1;
                if (bdr) { col = select(c_em * 0.28, c_em * 1.15, on); }
                if (draw_str(px, py, 678, 100, 2, 2, 3, 4, 6)) {
                    col = select(c_em * 0.34, c_em * 1.48, on);
                }
            } else if (px >= 784 && px <= 986) {
                let bdr = px <= 786 || px >= 984 || py <= badges_y0 + 1 || py >= badges_y1 - 1;
                if (bdr) { col = select(c_coral * 0.30, c_coral * 1.25, bass_on); }
                if (draw_str(px, py, 822, 100, 2, 2, 3, 5, 10)) {
                    col = select(c_coral * 0.36, c_coral * 1.56, bass_on);
                }
            }
        }

        // Center zero-rail line dividing main upper 13-band analyzer and mirrored lower waterfall
        let rail_y = 216;
        if (py == rail_y && px >= 34 && px <= 990) {
            col = c_em * 0.72 * mesh_wire;
        }
        if (py == 124 && px >= 34 && px <= 990) {
            col = c_em * 0.28;
        }

        // 13-band dual-rail spectrum bars (13 * 72 = 936 px, x in [44..980])
        if (px >= 44 && px < 980 && py >= 128 && py <= 274) {
            let rx = px - 44;
            let band = clamp(rx / 72, 0, 12);
            let bx = rx % 72;
            let in_bar = bx >= 7 && bx < 65;

            if (in_bar) {
                let lv = clamp(read32(u_w8.levels_32, band), 0.0, 1.0);
                let pk = clamp(read32(u_w8.peaks_32, band), lv, 1.0);
                let eq_n = clamp(read32(u_w8.eq_curve_32, (band * 31) / 12), -1.0, 1.0);

                // Upper main analyzer: 14 split-anode segments rising from y=214 -> y=130
                if (py < rail_y - 1 && py >= 130) {
                    let up_y = (rail_y - 2) - py; // 0..84
                    let seg_i = up_y / 6;         // 0..13
                    let seg_f = up_y % 6;
                    let lit_segs = i32(floor(lv * 14.0 + 0.35));
                    let pk_seg = clamp(i32(floor(pk * 13.0 + 0.35)), 0, 13);
                    if (seg_f < 4 && seg_i >= 0 && seg_i < 14) {
                        if (seg_i < lit_segs) {
                            let is_coral = seg_i >= 10;
                            let base_c = select(c_em * 1.18, c_coral * 1.44, is_coral);
                            col = base_c * (0.94 + 0.14 * f32(seg_i) / 13.0) * mesh_wire;
                        } else if (seg_i == pk_seg && pk > 0.08) {
                            col = c_coral * 1.52 * mesh_wire;
                        } else {
                            col = c_ghost;
                        }
                    }
                }

                // Mirrored lower waterfall bars: 8 dimmed reflection segments descending y=219 -> y=267
                if (py > rail_y + 2 && py <= 268) {
                    let dn_y = py - (rail_y + 3); // 0..49
                    let w_seg = dn_y / 6;         // 0..7
                    let w_f = dn_y % 6;
                    let wf_lv = lv * 0.72;
                    let lit_wf = i32(floor(wf_lv * 8.0 + 0.25));
                    if (w_f < 4 && w_seg >= 0 && w_seg < 8) {
                        let falloff = 1.0 - f32(w_seg) / 8.5;
                        if (w_seg < lit_wf) {
                            let is_hot = w_seg >= 5;
                            let rc = select(c_em, c_coral, is_hot);
                            col = rc * (0.58 * falloff) * mesh_wire;
                        } else {
                            col = c_ghost * 0.7;
                        }
                    }
                }

                // Active EQ target pip glow along mid rail
                let eq_px_y = rail_y - 42 - i32(round(eq_n * 24.0));
                if (abs(py - eq_px_y) <= 1 && bx >= 24 && bx < 48) {
                    col = mix(col, vec3<f32>(1.0, 0.94, 0.82), 0.75);
                }
            }
        }
    }

    // ========================================================================
    // ZONE 3: BOTTOM BAY — MD / Cassette Slave Deck & L/R Peak-Hold Bargraph
    // (py in [298..370])
    // ========================================================================
    if (py >= 298 && py <= 370 && px >= 24 && px <= 1000) {
        col = c_bg + vec3<f32>(0.002, 0.007, 0.008);
        if (py == 298 || py == 370) {
            col += c_em * 0.25;
        }
        if (draw_str(px, py, 48, 307, 5, 2, 6, 6, 17)) {
            col = c_em * 1.24 * mesh_wire;
        }

        // Dual horizontal L / R peak-hold bargraphs (30 segments across x in [92..974])
        let l_val = clamp(u_w8.status_b.z, 0.0, 1.0);
        let r_val = clamp(u_w8.status_b.w, 0.0, 1.0);
        if (draw_char(px, py, 48, 329, 5, 2, 76u)) { col = c_em * 1.32; }
        if (draw_char(px, py, 48, 349, 5, 2, 82u)) { col = c_em * 1.32; }

        if (px >= 92 && px < 992) {
            let rx = px - 92;
            let seg = rx / 30;
            let sx = rx % 30;
            if (sx < 23 && seg >= 0 && seg < 30) {
                let f_seg = f32(seg) / 29.0;
                let hot = seg >= 23;
                let seg_c = select(c_em * 1.18, c_coral * 1.48, hot);
                if (py >= 330 && py <= 342) {
                    if (f_seg <= l_val) {
                        col = seg_c * mesh_wire;
                    } else if (abs(f_seg - clamp(l_val + 0.08, 0.0, 0.98)) < 0.025) {
                        col = c_coral * 1.35 * mesh_wire;
                    } else {
                        col = c_ghost;
                    }
                } else if (py >= 350 && py <= 362) {
                    if (f_seg <= r_val) {
                        col = seg_c * mesh_wire;
                    } else if (abs(f_seg - clamp(r_val + 0.08, 0.0, 0.98)) < 0.025) {
                        col = c_coral * 1.35 * mesh_wire;
                    } else {
                        col = c_ghost;
                    }
                }
            }
        }
    }

    let safe_col = clamp(max(col, vec3<f32>(0.0)), vec3<f32>(0.0), vec3<f32>(4.0));
    let opt_col = apply_cohort_b_optics(safe_col, gid, textureDimensions(t_out), u_w8.tuning, false, 0);
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(opt_col, 1.0));
}
