// Fujitsu Ten Eclipse CD8455 8V Competition Time-Align & 10-Band Parametric RTA Display
// Target: 1024x256 Rgba16Float (256x64 electric-cobalt #38a8ff, pure-white, and amber dot-matrix)
// Left/Center [24..728]: 16-band real-time RTA behind continuous 10-band narrow-Q parametric EQ curve
// Right [744..1000]: Millisecond speaker time-alignment (T.A. PRO) cabin reticle & 8V pre-out meters

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CarWave07VfdUniform {
    levels_32: array<vec4<f32>, 8>,
    peaks_32: array<vec4<f32>, 8>,
    eq_curve_32: array<vec4<f32>, 8>,
    eq_nodes_16: array<vec4<f32>, 4>,
    status_a: vec4<f32>, // [peq_on, dbfb_gain_norm, pro_mode_on, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_meter, r_meter]
    anim: vec4<f32>,     // [anim_time_sec, beat_phase, transient_env, stereo_width]
    stage_ta: vec4<f32>, // [g_vec_x, g_vec_y, ta_focus_norm, epicenter_sub_pulse],
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w7: CarWave07VfdUniform;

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

fn glyph3x5(code: u32) -> u32 {
    switch (code) {
        case 45u: { return 0x01C0u; } // -
        case 46u: { return 0x0002u; } // .
        case 48u: { return 0x7B6Fu; } // 0
        case 49u: { return 0x2C97u; } // 1
        case 50u: { return 0x73E7u; } // 2
        case 51u: { return 0x73CFu; } // 3
        case 52u: { return 0x5BC9u; } // 4
        case 53u: { return 0x79CFu; } // 5
        case 54u: { return 0x79EFu; } // 6
        case 55u: { return 0x7292u; } // 7
        case 56u: { return 0x7BEFu; } // 8
        case 57u: { return 0x7BCFu; } // 9
        case 65u: { return 0x2BEDu; } // A
        case 66u: { return 0x6BAEu; } // B
        case 67u: { return 0x7927u; } // C
        case 68u: { return 0x6B6Eu; } // D
        case 69u: { return 0x79A7u; } // E
        case 70u: { return 0x79A4u; } // F
        case 73u: { return 0x7497u; } // I
        case 76u: { return 0x4927u; } // L
        case 77u: { return 0x5FEDu; } // M
        case 78u: { return 0x6B6Du; } // N
        case 79u: { return 0x7B6Fu; } // O
        case 80u: { return 0x6BA4u; } // P
        case 82u: { return 0x6BADu; } // R
        case 83u: { return 0x79CFu; } // S
        case 84u: { return 0x7492u; } // T
        case 85u: { return 0x5B6Fu; } // U
        case 86u: { return 0x5B6Au; } // V
        case 183u: { return 0x0080u; } // ·
        default: { return 0u; }
    }
}

fn read_dot3x5(code: u32, col_i: i32, row_i: i32) -> bool {
    if (col_i < 0 || col_i > 2 || row_i < 0 || row_i > 4) { return false; }
    let shift = u32((4 - row_i) * 3 + (2 - col_i));
    return ((glyph3x5(code) >> shift) & 1u) == 1u;
}

fn digit_char(d: i32) -> u32 {
    return 48u + u32(clamp(d, 0, 9));
}

// Header: "PRO MODE · 24-BIT ADV MULTI-BIT · 8V" (36 chars starting ox=6)
fn draw_eclipse_header(ox: i32, oy: i32) -> i32 {
    if (oy < 4 || oy > 8) { return 0; }
    let ry = oy - 4;
    let rx = ox - 6;
    if (rx >= 0 && rx < 144) {
        let ci = rx / 4;
        let cx = rx % 4;
        if (cx == 3) { return 0; }
        var ch = 32u;
        var tone = 1; // 1 = white, 2 = amber, 3 = cobalt
        switch (ci) {
            case 0: { ch = 80u; tone = 2; } // P
            case 1: { ch = 82u; tone = 2; } // R
            case 2: { ch = 79u; tone = 2; } // O
            case 4: { ch = 77u; tone = 2; } // M
            case 5: { ch = 79u; tone = 2; } // O
            case 6: { ch = 68u; tone = 2; } // D
            case 7: { ch = 69u; tone = 2; } // E
            case 9: { ch = 183u; tone = 3; } // ·
            case 11: { ch = 50u; tone = 1; } // 2
            case 12: { ch = 52u; tone = 1; } // 4
            case 13: { ch = 45u; tone = 1; } // -
            case 14: { ch = 66u; tone = 1; } // B
            case 15: { ch = 73u; tone = 1; } // I
            case 16: { ch = 84u; tone = 1; } // T
            case 18: { ch = 65u; tone = 3; } // A
            case 19: { ch = 68u; tone = 3; } // D
            case 20: { ch = 86u; tone = 3; } // V
            case 22: { ch = 77u; tone = 1; } // M
            case 23: { ch = 85u; tone = 1; } // U
            case 24: { ch = 76u; tone = 1; } // L
            case 25: { ch = 84u; tone = 1; } // T
            case 26: { ch = 73u; tone = 1; } // I
            case 27: { ch = 45u; tone = 1; } // -
            case 28: { ch = 66u; tone = 1; } // B
            case 29: { ch = 73u; tone = 1; } // I
            case 30: { ch = 84u; tone = 1; } // T
            case 32: { ch = 183u; tone = 3; } // ·
            case 34: { ch = 56u; tone = 2; } // 8
            case 35: { ch = 86u; tone = 2; } // V
            default: {}
        }
        return select(0, tone, read_dot3x5(ch, cx, ry));
    }

    // Right panel header: "T.A. PRO" at ox in [198..229]
    let rx2 = ox - 198;
    if (rx2 >= 0 && rx2 < 32) {
        let ci = rx2 / 4;
        let cx = rx2 % 4;
        if (cx == 3) { return 0; }
        var ch = 32u;
        switch (ci) {
            case 0: { ch = 84u; } // T
            case 1: { ch = 46u; } // .
            case 2: { ch = 65u; } // A
            case 3: { ch = 46u; } // .
            case 5: { ch = 80u; } // P
            case 6: { ch = 82u; } // R
            case 7: { ch = 79u; } // O
            default: {}
        }
        return select(0, 3, read_dot3x5(ch, cx, ry));
    }
    return 0;
}

// Draw 3-digit millisecond delay readout "L X.X" / "R X.X" / "S X.X"
fn draw_ms_readout(ox: i32, oy: i32, start_x: i32, start_y: i32, tag_ch: u32, val_ms: f32) -> bool {
    let rx = ox - start_x;
    let ry = oy - start_y;
    if (rx < 0 || rx >= 32 || ry < 0 || ry > 4) { return false; }
    let ci = rx / 4;
    let cx = rx % 4;
    if (cx == 3) { return false; }
    let tenths = clamp(i32(round(val_ms * 10.0)), 0, 99);
    let d_int = tenths / 10;
    let d_dec = tenths % 10;
    var ch = 32u;
    switch (ci) {
        case 0: { ch = tag_ch; }
        case 2: { ch = digit_char(d_int); }
        case 3: { ch = 46u; } // .
        case 4: { ch = digit_char(d_dec); }
        case 5: { ch = 77u; } // M
        case 6: { ch = 83u; } // S
        default: {}
    }
    return read_dot3x5(ch, cx, ry);
}

fn eval_eq_spline_norm(u_spec: f32) -> f32 {
    let pos = clamp(u_spec, 0.0, 1.0) * 31.0;
    let i0 = i32(floor(pos));
    let i1 = min(i0 + 1, 31);
    let frac = pos - f32(i0);
    return mix(read32(u_w7.eq_curve_32, i0), read32(u_w7.eq_curve_32, i1), frac);
}

@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1024.0, _fh / 256.0);
    let _fx_log = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 512.0;
    let _fy_log = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 128.0;
    if (_fx_log < 0.0 || _fx_log >= 1024.0 || _fy_log < 0.0 || _fy_log >= 256.0) {
        let _mg = select(1.0, 0.90, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.004, 0.008, 0.014) * _mg, 1.0));
        return;
    }
    let px = i32(floor(_fx_log));
    let py = i32(floor(_fy_log));

    let ox = px / 4;
    let oy = py / 4;
    let _cp = (fract(vec2<f32>(_fx_log, _fy_log) * 0.25) - vec2<f32>(0.5)) * (_u_sc * 4.0);
    let _dd = length(max(abs(_cp) - vec2<f32>(_u_sc * 1.35), vec2<f32>(0.0))) - _u_sc * 0.28;
    let cell_core = mix(0.28, 1.0, 1.0 - smoothstep(-0.65, 0.65, _dd));

    // Competition Eclipse CD8455 palette: electric-cobalt (#38a8ff), pure white, amber
    let c_bg = vec3<f32>(0.004, 0.008, 0.016);
    let c_cobalt = vec3<f32>(0.22, 0.66, 1.02);
    let c_white = vec3<f32>(0.96, 0.99, 1.04);
    let c_amber = vec3<f32>(1.04, 0.66, 0.14);

    var col = c_bg;
    let pro_on = u_w7.status_a.z > 0.5;

    // Header divider & right telemetry pane divider
    if (oy == 11 && ox >= 4 && ox <= 250) {
        col += c_cobalt * 0.48 * cell_core;
    }
    if (ox == 184 && py >= 12 && py <= 246) {
        col += c_cobalt * 0.42 * cell_core;
    }

    let hdr_tone = draw_eclipse_header(ox, oy);
    if (hdr_tone == 1) {
        col = c_white * 1.24 * cell_core;
    } else if (hdr_tone == 2) {
        col = select(c_amber * 0.36, c_amber * 1.32, pro_on) * fl_boost(cell_core);
    } else if (hdr_tone == 3) {
        col = c_cobalt * 1.18 * cell_core;
    }

    // Left/Center Zone: 16-Band Real-Time RTA Spectrum Analyzer (ox in [6..181], oy in [14..59])
    if (ox >= 6 && ox < 182 && oy >= 14 && oy <= 59) {
        let rel_x = ox - 6;
        let band_i = rel_x / 11; // 16 * 11 = 176 logical px
        let bx = rel_x % 11;
        let in_bar = bx < 9;
        let lv = clamp(read32(u_w7.levels_32, band_i), 0.0, 1.0);
        let pk = clamp(read32(u_w7.peaks_32, band_i), lv, 1.0);
        let rows = 46; // oy 14..59
        let r_bot = 59 - oy;

        // Subtle dark dot-matrix calibration grid
        if ((r_bot % 10) == 0 && (ox % 4) == 0) {
            col += c_cobalt * 0.16 * cell_core;
        }
        if (oy == 36 && (ox % 3) != 2) {
            col += c_white * 0.16 * cell_core;
        }

        if (in_bar) {
            let lit_rows = i32(floor(lv * f32(rows) + 0.4));
            let pk_row = clamp(i32(floor(pk * f32(rows - 1) + 0.25)), 0, rows - 1);
            if (r_bot < lit_rows) {
                let h_t = f32(r_bot) / f32(rows - 1);
                let seg_col = mix(c_cobalt * 0.85, c_white * 1.15, smoothstep(0.62, 0.96, h_t));
                col = seg_col * 0.88 * cell_core;
            } else if (r_bot == pk_row && pk > 0.08) {
                col = c_amber * 1.32 * cell_core;
            }
        }
    }

    // Continuous 10-band narrow-Q parametric EQ curve plotted IN FRONT of the 16-band RTA
    if (ox >= 6 && ox < 182 && oy >= 14 && oy <= 59) {
        let u_s = f32(ox - 6) / 175.0;
        let eq_v = eval_eq_spline_norm(u_s);
        let eq_y = 36.5 - eq_v * 18.0;
        let dy = abs(f32(oy) - eq_y);
        if (dy < 1.5) {
            let glow = exp(-dy * dy * 1.65);
            col = max(col * 0.45, vec3<f32>(0.0)) + mix(c_cobalt, c_white, glow) * (1.28 * glow) * cell_core;
        }
        // 10 narrow-Q amber parametric EQ node markers
        for (var k = 0; k < 10; k = k + 1) {
            let uk = f32(k) / 9.0;
            let kx = 10 + i32(round(uk * 166.0));
            let ky = clamp(i32(round(36.5 - read16(u_w7.eq_nodes_16, k) * 18.0)), 14, 59);
            if (abs(ox - kx) <= 1 && abs(oy - ky) <= 1) {
                if (ox == kx && oy == ky) {
                    col = c_white * 1.42;
                } else {
                    col = c_amber * 1.24 * cell_core;
                }
            }
        }
    }

    // Right Zone: Speaker Time-Alignment Stage Telemetry (ox in [188..252], oy in [14..59])
    let focus = clamp(u_w7.stage_ta.z, 0.1, 0.9);
    let fl_ms = 0.8 + focus * 1.6;
    let fr_ms = 2.4 - focus * 1.6;
    let sub_ms = 2.2 + 0.5 * u_w7.status_a.y;

    // Cabin listening stage reticle box (ox in [192..246], oy in [14..32])
    if (ox >= 192 && ox <= 246 && oy >= 14 && oy <= 32) {
        if (ox == 192 || ox == 246 || oy == 14 || oy == 32) {
            col = c_cobalt * 0.72 * cell_core;
        }
        // Acoustic focal sweet-spot cross-hair moving with T.A. balance
        let fx = 196 + i32(round(focus * 46.0));
        let fy = clamp(23 - i32(round(u_w7.stage_ta.y * 5.0)), 16, 30);
        if (abs(ox - fx) <= 3 && oy == fy) {
            col = c_white * 1.28 * cell_core;
        }
        if (abs(oy - fy) <= 2 && ox == fx) {
            col = c_white * 1.28 * cell_core;
        }
        if (ox == fx && oy == fy) {
            col = c_amber * 1.40;
        }
        // Corner speaker icon pips
        if ((ox == 194 || ox == 244) && (oy == 16 || oy == 30)) {
            col = c_cobalt * 1.25;
        }
    }

    // Millisecond speaker time-alignment numeric telemetry
    if (draw_ms_readout(ox, oy, 192, 36, 76u, fl_ms)) { // L X.X MS
        col = c_white * 1.18 * cell_core;
    }
    if (draw_ms_readout(ox, oy, 192, 43, 82u, fr_ms)) { // R X.X MS
        col = c_white * 1.18 * cell_core;
    }
    if (draw_ms_readout(ox, oy, 192, 50, 83u, sub_ms)) { // S X.X MS
        col = c_amber * 1.22 * cell_core;
    }

    // Twin vertical 8V pre-out bars along far right edge (ox in [241..249])
    if (oy >= 14 && oy <= 58) {
        let rb = 58 - oy;
        let lr_h = 44.0;
        if ((ox == 242 || ox == 243) && f32(rb) <= clamp(u_w7.status_b.z, 0.0, 1.0) * lr_h) {
            col = mix(c_cobalt, c_white, f32(rb) / lr_h) * 1.10 * cell_core;
        }
        if ((ox == 247 || ox == 248) && f32(rb) <= clamp(u_w7.status_b.w, 0.0, 1.0) * lr_h) {
            col = mix(c_cobalt, c_white, f32(rb) / lr_h) * 1.10 * cell_core;
        }
    }

    let safe_col = clamp(max(col, vec3<f32>(0.0)), vec3<f32>(0.0), vec3<f32>(4.0));
    let opt_col = apply_cohort_b_optics(safe_col, gid, textureDimensions(t_out), u_w7.tuning, false, 0);
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(opt_col, 1.0));
}

fn fl_boost(cell_core: f32) -> f32 {
    return cell_core * 1.02;
}
