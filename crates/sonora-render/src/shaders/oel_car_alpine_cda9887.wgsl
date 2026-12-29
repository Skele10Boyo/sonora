// Bespoke 2007 Alpine CDA-9887 Biolite High-Contrast Ice-White & Cyan Polymer-OLED Shader
// Logical resolution: 256x64 micro-pixel matrix rendered 4x4 texels/px into 1024x256 Rgba16Float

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

// Crisp 3x5 logical Biolite micro-pixel font (row 0 top .. row 4 bottom, MSB left)
fn glyph3x5(code: u32) -> u32 {
    switch (code) {
        case 45u:  { return 0x01C0u; } // -
        case 48u:  { return 0x7B6Fu; } // 0
        case 49u:  { return 0x2497u; } // 1
        case 50u:  { return 0x73E7u; } // 2
        case 51u:  { return 0x73CFu; } // 3
        case 52u:  { return 0x5BC9u; } // 4
        case 53u:  { return 0x79CFu; } // 5
        case 54u:  { return 0x79EFu; } // 6
        case 55u:  { return 0x7252u; } // 7
        case 56u:  { return 0x7BEFu; } // 8
        case 57u:  { return 0x7BCFu; } // 9
        case 65u:  { return 0x2BEDu; } // A
        case 66u:  { return 0x6BAEu; } // B
        case 67u:  { return 0x7927u; } // C
        case 68u:  { return 0x6B6Eu; } // D
        case 69u:  { return 0x79A7u; } // E
        case 73u:  { return 0x7497u; } // I
        case 75u:  { return 0x5BADu; } // K
        case 76u:  { return 0x4927u; } // L
        case 77u:  { return 0x5FEDu; } // M
        case 78u:  { return 0x7B6Du; } // N
        case 79u:  { return 0x7B6Fu; } // O
        case 80u:  { return 0x6BA4u; } // P
        case 81u:  { return 0x7B79u; } // Q
        case 82u:  { return 0x6BADu; } // R
        case 84u:  { return 0x7492u; } // T
        case 85u:  { return 0x5B6Fu; } // U
        case 87u:  { return 0x5BF5u; } // W
        case 183u: { return 0x0080u; } // ·
        default:   { return 0u; }
    }
}

fn dot3x5(code: u32, col_i: i32, row_i: i32) -> bool {
    if (col_i < 0 || col_i > 2 || row_i < 0 || row_i > 4) { return false; }
    let bits = glyph3x5(code);
    let shift = u32((4 - row_i) * 3 + (2 - col_i));
    return ((bits >> shift) & 1u) == 1u;
}

fn draw_biolite_str(ox: i32, oy: i32, sx: i32, sy: i32, count: i32, kind: i32) -> bool {
    if (oy < sy || oy >= sy + 5 || ox < sx) { return false; }
    let rx = ox - sx;
    let ci = rx / 4;
    let cx = rx % 4;
    if (ci < 0 || ci >= count || cx == 3) { return false; }
    var ch = 32u;
    switch (kind) {
        case 0: { // "MULT-EQ IMPRINT" (15)
            switch (ci) {
                case 0: { ch = 77u; } case 1: { ch = 85u; } case 2: { ch = 76u; } case 3: { ch = 84u; }
                case 4: { ch = 45u; } case 5: { ch = 69u; } case 6: { ch = 81u; } case 7: { ch = 32u; }
                case 8: { ch = 73u; } case 9: { ch = 77u; } case 10: { ch = 80u; } case 11: { ch = 82u; }
                case 12: { ch = 73u; } case 13: { ch = 78u; } case 14: { ch = 84u; } default: {}
            }
        }
        case 1: { // "24-BIT BURR-BROWN DAC" (21)
            switch (ci) {
                case 0: { ch = 50u; } case 1: { ch = 52u; } case 2: { ch = 45u; } case 3: { ch = 66u; }
                case 4: { ch = 73u; } case 5: { ch = 84u; } case 6: { ch = 32u; } case 7: { ch = 66u; }
                case 8: { ch = 85u; } case 9: { ch = 82u; } case 10: { ch = 82u; } case 11: { ch = 45u; }
                case 12: { ch = 66u; } case 13: { ch = 82u; } case 14: { ch = 79u; } case 15: { ch = 87u; }
                case 16: { ch = 78u; } case 17: { ch = 32u; } case 18: { ch = 68u; } case 19: { ch = 65u; }
                case 20: { ch = 67u; } default: {}
            }
        }
        case 2: { // "CDA-9887" (8)
            switch (ci) {
                case 0: { ch = 67u; } case 1: { ch = 68u; } case 2: { ch = 65u; } case 3: { ch = 45u; }
                case 4: { ch = 57u; } case 5: { ch = 56u; } case 6: { ch = 56u; } case 7: { ch = 55u; }
                default: {}
            }
        }
        case 3: { // "5-BAND" (6)
            switch (ci) {
                case 0: { ch = 53u; } case 1: { ch = 45u; } case 2: { ch = 66u; } case 3: { ch = 65u; }
                case 4: { ch = 78u; } case 5: { ch = 68u; } default: {}
            }
        }
        case 4: { // "1K"
            switch (ci) { case 0: { ch = 49u; } case 1: { ch = 75u; } default: {} }
        }
        case 5: { // "16K"
            switch (ci) { case 0: { ch = 49u; } case 1: { ch = 54u; } case 2: { ch = 75u; } default: {} }
        }
        case 6: { // "20"
            switch (ci) { case 0: { ch = 50u; } case 1: { ch = 48u; } default: {} }
        }
        default: {}
    }
    return dot3x5(ch, cx, oy - sy);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    // Exact 4x4 texels per logical Biolite pixel -> 256x64 micro-pixel matrix
    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 256.0, _fh / 64.0);
    let fx_oel = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 128.0;
    let fy_oel = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 32.0;
    if (fx_oel < 0.0 || fx_oel >= 256.0 || fy_oel < 0.0 || fy_oel >= 64.0) {
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.0012, 0.0020, 0.0034), 1.0));
        return;
    }
    let _oel_d = length((fract(vec2<f32>(fx_oel, fy_oel)) - vec2<f32>(0.5)) * _u_sc) - _u_sc * 0.37;
    let ox = i32(floor(fx_oel));
    let oy = i32(floor(fy_oel));
    let gutter = mix(0.04, 1.0, 1.0 - smoothstep(-0.60, 0.60, _oel_d));

    let bg = vec3<f32>(0.0008, 0.0014, 0.0024);
    let ice_white = vec3<f32>(0.941, 0.973, 1.000); // #f0f8ff
    let cyan = vec3<f32>(0.165, 0.847, 1.000);      // #2ad8ff

    var col = bg;

    // Header telemetry bar (clear of recessed bezel top overhang)
    if (draw_biolite_str(ox, oy, 6, 7, 15, 0)) {
        col = cyan * 1.95;
    }
    if (draw_biolite_str(ox, oy, 217, 7, 8, 2)) {
        col = ice_white * 1.95;
    }
    // Framed "24-BIT BURR-BROWN DAC" badge along header center
    if (ox >= 103 && ox <= 194 && oy >= 5 && oy <= 13) {
        let bdr = ox == 103 || ox == 194 || oy == 5 || oy == 13;
        if (bdr) {
            col = ice_white * 0.80;
        }
        if (draw_biolite_str(ox, oy, 107, 7, 21, 1)) {
            col = ice_white * 1.85;
        }
    }
    if (oy == 15 && ox >= 6 && ox <= 249) {
        col = cyan * 0.50;
    }

    // Left/Center: 15-Band Pure Ice-White & Electric-Cyan Biolite Spectrum Analyzer
    let sx0 = 6;
    let stop_y = 18;
    let sbot_y = 50;
    if (ox >= sx0 && ox < sx0 + 150 && oy >= stop_y && oy <= sbot_y) {
        if ((oy == 26 || oy == 34 || oy == 42) && (ox % 4) == 0) {
            col = ice_white * 0.16;
        }
        let rel = ox - sx0;
        let band = rel / 10;
        let bx = rel % 10;
        if (band >= 0 && band < 15 && bx < 8) {
            let lv = clamp(read32(u_w5.levels_32, band), 0.0, 0.98);
            let pk = clamp(max(read32(u_w5.peaks_32, band), lv), lv, 1.0);
            let row_up = sbot_y - oy;
            let bar_r = select(0, clamp(i32(round(lv * 32.0)), 1, 32), lv > 0.004);
            let pk_r = select(-1, clamp(i32(round(pk * 32.0)), bar_r, 32), pk > 0.004);
            if (pk_r >= 0 && row_up == pk_r) {
                col = cyan * 2.45;
            } else if (row_up <= bar_r && (row_up % 2) == 0) {
                let top_mix = smoothstep(12.0, 30.0, f32(row_up));
                let bcol = mix(ice_white, cyan, top_mix * 0.65);
                col = bcol * (1.25 + 0.55 * (f32(row_up) / 32.0));
            }
        }
    }

    // Spectrum baseline & frequency ticks
    if (oy == 51 && ox >= sx0 && ox <= 155) {
        col = ice_white * 0.62;
    }
    if (draw_biolite_str(ox, oy, 6, 53, 2, 6) || draw_biolite_str(ox, oy, 76, 53, 2, 4) || draw_biolite_str(ox, oy, 143, 53, 3, 5)) {
        col = ice_white * 1.45;
    }

    // Vertical divider
    if (ox == 162 && oy >= 18 && oy <= 54) {
        col = cyan * 0.45;
    }

    // Right panel: Live MultEQ IMPRINT 5-Band Parametric Correction Curve
    let ex0 = 169;
    let ew = 80;
    let etop = 19;
    let ebot = 50;
    let emid = 34;
    if (ox >= ex0 && ox <= ex0 + ew && oy >= etop && oy <= ebot) {
        if (oy == emid && (ox % 2) == 0) {
            col = ice_white * 0.30;
        }
        if ((ox == ex0 || ox == ex0 + 40 || ox == ex0 + ew) && (oy % 3) == 0) {
            col = cyan * 0.18;
        }
        let u_e = f32(ox - ex0) / f32(ew);
        let idx_f = u_e * 31.0;
        let i0 = i32(floor(idx_f));
        let i1 = min(i0 + 1, 31);
        let eq_v = mix(read32(u_w5.eq_curve_32, i0), read32(u_w5.eq_curve_32, i1), fract(idx_f));
        let cy = emid - i32(round(eq_v * 12.0));
        if (abs(oy - cy) <= 1) {
            col = select(cyan * 1.85, ice_white * 2.35, oy == cy);
        }
        // 5 discrete IMPRINT parametric control nodes
        for (var n = 0; n < 5; n = n + 1) {
            let nx = ex0 + 8 + n * 16;
            let ny = emid - i32(round(read16(u_w5.eq_nodes_16, n) * 12.0));
            if (abs(ox - nx) <= 1 && abs(oy - ny) <= 1) {
                col = ice_white * 2.60;
            }
        }
    }
    if (draw_biolite_str(ox, oy, 194, 53, 6, 3)) {
        col = cyan * 1.65;
    }

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col * gutter, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_w5.tuning, true), 1.0));
}
