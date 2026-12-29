// Kenwood eXcelon KDC-X969 4-Tone Fine-Dot FL Spectrum & Circular G-Analyzer Vector Pod
// Target: 1024x256 Rgba16Float
// Left/Main zone [24..696]: 12-band emerald-cyan & amber-gold segmented FL spectrum (650ms peak hold)
//   plus continuous SRS WOW / System Q-EX spline curve & 6 anchor pips.
// Right zone [716..996]: Circular G-Analyzer cross-hair vector pod driven by Haas lateral pan (X)
//   and sub-bass punch impulse (Y).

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
    status_a: vec4<f32>, // [qex_on, dbfb_gain_norm, srs_wow_on, venue_code]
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
        case 50u: { return 0x73E7u; } // 2
        case 52u: { return 0x5BC9u; } // 4
        case 65u: { return 0x2BEDu; } // A
        case 66u: { return 0x6BAEu; } // B
        case 67u: { return 0x7927u; } // C
        case 68u: { return 0x6B6Eu; } // D
        case 69u: { return 0x79A7u; } // E
        case 71u: { return 0x796Fu; } // G
        case 73u: { return 0x7497u; } // I
        case 76u: { return 0x4927u; } // L
        case 77u: { return 0x5FEDu; } // M
        case 78u: { return 0x6B6Du; } // N
        case 79u: { return 0x7B6Fu; } // O
        case 81u: { return 0x7B79u; } // Q
        case 82u: { return 0x6BADu; } // R
        case 83u: { return 0x79CFu; } // S
        case 84u: { return 0x7492u; } // T
        case 87u: { return 0x5BFDu; } // W
        case 88u: { return 0x5AADu; } // X
        case 89u: { return 0x5A92u; } // Y
        case 90u: { return 0x72A7u; } // Z
        case 101u: { return 0x0FE7u; } // e
        case 183u: { return 0x0080u; } // ·
        default: { return 0u; }
    }
}

fn read_dot3x5(code: u32, col_i: i32, row_i: i32) -> bool {
    if (col_i < 0 || col_i > 2 || row_i < 0 || row_i > 4) { return false; }
    let shift = u32((4 - row_i) * 3 + (2 - col_i));
    return ((glyph3x5(code) >> shift) & 1u) == 1u;
}

// Draw 3x5 FL pixel text scaled by 4px per cell (logical dot grid 256x64)
fn draw_excelon_header(ox: i32, oy: i32) -> i32 {
    if (oy < 4 || oy > 8) { return 0; }
    let ry = oy - 4;
    // "eXcelon · SRS WOW" starting at ox=8 (17 chars)
    let rx1 = ox - 8;
    if (rx1 >= 0 && rx1 < 68) {
        let ci = rx1 / 4;
        let cx = rx1 % 4;
        if (cx == 3) { return 0; }
        var ch = 32u;
        var tone = 1; // 1 = cyan-emerald, 2 = amber-gold
        switch (ci) {
            case 0: { ch = 101u; tone = 1; } // e
            case 1: { ch = 88u; tone = 1; }  // X
            case 2: { ch = 67u; tone = 1; }  // C
            case 3: { ch = 69u; tone = 1; }  // E
            case 4: { ch = 76u; tone = 1; }  // L
            case 5: { ch = 79u; tone = 1; }  // O
            case 6: { ch = 78u; tone = 1; }  // N
            case 8: { ch = 183u; tone = 2; } // ·
            case 10: { ch = 83u; tone = 2; } // S
            case 11: { ch = 82u; tone = 2; } // R
            case 12: { ch = 83u; tone = 2; } // S
            case 14: { ch = 87u; tone = 2; } // W
            case 15: { ch = 79u; tone = 2; } // O
            case 16: { ch = 87u; tone = 2; } // W
            default: {}
        }
        return select(0, tone, read_dot3x5(ch, cx, ry));
    }

    // "SYSTEM Q-EX" starting at ox=96 (11 chars)
    let rx2 = ox - 96;
    if (rx2 >= 0 && rx2 < 44) {
        let ci = rx2 / 4;
        let cx = rx2 % 4;
        if (cx == 3) { return 0; }
        var ch = 32u;
        switch (ci) {
            case 0: { ch = 83u; } // S
            case 1: { ch = 89u; } // Y
            case 2: { ch = 83u; } // S
            case 3: { ch = 84u; } // T
            case 4: { ch = 69u; } // E
            case 5: { ch = 77u; } // M
            case 7: { ch = 81u; } // Q
            case 8: { ch = 45u; } // -
            case 9: { ch = 69u; } // E
            case 10: { ch = 88u; } // X
            default: {}
        }
        return select(0, 3, read_dot3x5(ch, cx, ry));
    }

    // "G-ANALYZER" over right circular pod starting at ox=194 (10 chars)
    let rx3 = ox - 194;
    if (rx3 >= 0 && rx3 < 40) {
        let ci = rx3 / 4;
        let cx = rx3 % 4;
        if (cx == 3) { return 0; }
        var ch = 32u;
        switch (ci) {
            case 0: { ch = 71u; } // G
            case 1: { ch = 45u; } // -
            case 2: { ch = 65u; } // A
            case 3: { ch = 78u; } // N
            case 4: { ch = 65u; } // A
            case 5: { ch = 76u; } // L
            case 6: { ch = 89u; } // Y
            case 7: { ch = 90u; } // Z
            case 8: { ch = 69u; } // E
            case 9: { ch = 82u; } // R
            default: {}
        }
        return select(0, 4, read_dot3x5(ch, cx, ry));
    }
    return 0;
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

    // Fine-dot FL vacuum-tube mesh
    let _cp = (fract(vec2<f32>(_fx_log, _fy_log) * 0.25) - vec2<f32>(0.5)) * (_u_sc * 4.0);
    let _dd = length(max(abs(_cp) - vec2<f32>(_u_sc * 1.35), vec2<f32>(0.0))) - _u_sc * 0.28;
    let fl_mesh = mix(0.32, 1.0, 1.0 - smoothstep(-0.65, 0.65, _dd));
    let ox = px / 4;
    let oy = py / 4;

    // 4-tone Kenwood eXcelon palette
    let c_bg = vec3<f32>(0.005, 0.011, 0.015);
    let c_cyan_em = vec3<f32>(0.10, 0.96, 0.80);
    let c_ice = vec3<f32>(0.68, 0.98, 1.02);
    let c_amber = vec3<f32>(1.04, 0.70, 0.14);
    let c_coral = vec3<f32>(1.06, 0.34, 0.14);

    var col = c_bg;
    let qex_on = u_w7.status_a.x > 0.5;
    let srs_on = u_w7.status_a.z > 0.5;

    // Subtle FL frame dividing spectrum zone [24..696] and G-Analyzer pod [716..996]
    if (py == 42 && px >= 24 && px <= 996) {
        col += c_cyan_em * 0.28;
    }
    if (px >= 706 && px <= 708 && py >= 18 && py <= 238) {
        col += c_cyan_em * 0.34;
    }
    if (py == 238 && px >= 24 && px <= 996) {
        col += c_cyan_em * 0.20;
    }

    // Header FL text badges
    let hdr_tone = draw_excelon_header(ox, oy);
    if (hdr_tone == 1) {
        col = c_ice * 1.25 * fl_mesh;
    } else if (hdr_tone == 2) {
        col = select(c_amber * 0.30, c_amber * 1.28, srs_on) * fl_mesh;
    } else if (hdr_tone == 3) {
        col = select(c_cyan_em * 0.30, c_cyan_em * 1.25, qex_on) * fl_mesh;
    } else if (hdr_tone == 4) {
        col = c_amber * 1.20 * fl_mesh;
    }

    // Left/Main Zone: 12-Band High-Resolution Segmented FL Spectrum Analyzer (x in [28..688], y in [54..226])
    let spec_x0 = 28;
    let spec_pitch = 55; // 12 * 55 = 660 px
    let bar_w = 43;
    let spec_y_top = 54;
    let spec_y_bot = 226;
    let seg_count = 18;
    if (px >= spec_x0 && px < spec_x0 + 12 * spec_pitch && py >= spec_y_top && py < spec_y_bot) {
        let rel_x = px - spec_x0;
        let band_i = rel_x / spec_pitch;
        let bx = rel_x % spec_pitch;
        let rel_y = spec_y_bot - 1 - py;
        let seg_h = f32(spec_y_bot - spec_y_top) / f32(seg_count);
        let seg_i = clamp(i32(floor(f32(rel_y) / seg_h)), 0, seg_count - 1);
        let sy_in = f32(rel_y) - f32(seg_i) * seg_h;
        let is_seg_body = (bx < bar_w) && (sy_in >= 1.5) && (sy_in <= seg_h - 1.5);

        if (is_seg_body) {
            let lv = clamp(read32(u_w7.levels_32, band_i), 0.0, 1.0);
            let pk = clamp(read32(u_w7.peaks_32, band_i), lv, 1.0);
            let lit_segs = i32(floor(lv * f32(seg_count) + 0.45));
            let pk_seg = clamp(i32(floor(pk * f32(seg_count - 1) + 0.25)), 0, seg_count - 1);
            let seg_dim = vec3<f32>(0.014, 0.032, 0.036);

            if (seg_i < lit_segs) {
                var s_col = c_cyan_em * 1.15;
                if (seg_i >= 15) {
                    s_col = c_coral * 1.32;
                } else if (seg_i >= 12) {
                    s_col = c_amber * 1.24;
                }
                let x_prof = 0.90 + 0.16 * (1.0 - abs(f32(bx) - f32(bar_w) * 0.5) / (f32(bar_w) * 0.5));
                col = s_col * x_prof * fl_mesh;
            } else if (seg_i == pk_seg && pk > 0.07) {
                col = c_amber * 1.40 * fl_mesh;
            } else {
                col = seg_dim * fl_mesh;
            }
        }
    }

    // SRS WOW / System Q-EX continuous EQ spline curve overlaid on left spectrum
    if (px >= spec_x0 && px < spec_x0 + 12 * spec_pitch && py >= spec_y_top && py < spec_y_bot) {
        let u_s = f32(px - spec_x0) / f32(12 * spec_pitch - 1);
        let eq_v = eval_eq_spline_norm(u_s);
        let eq_y = 140.0 - eq_v * 58.0;
        let dy = abs(f32(py) - eq_y);
        if (dy < 4.5) {
            let glow = exp(-dy * dy * 0.26);
            col += mix(c_amber, c_ice, 0.35) * glow * 0.85 * fl_mesh;
        }
        // 6 System Q-EX anchor pips
        for (var k = 0; k < 6; k = k + 1) {
            let uk = f32(k) / 5.0;
            let kx = f32(spec_x0 + 21) + uk * f32(11 * spec_pitch);
            let ky = 140.0 - read16(u_w7.eq_nodes_16, k) * 58.0;
            let d2 = (f32(px) - kx) * (f32(px) - kx) + (f32(py) - ky) * (f32(py) - ky);
            if (d2 < 24.0) {
                col = c_ice * 1.38;
            } else if (d2 < 46.0) {
                col += c_amber * 0.65;
            }
        }
    }

    // Right Zone: Circular Kenwood G-Analyzer Cross-Hair Vector Pod (center 856, 138, R=88)
    let g_ctr = vec2<f32>(856.0, 138.0);
    let dp = vec2<f32>(f32(px), f32(py)) - g_ctr;
    let r = length(dp);
    let max_r = 86.0;

    if (r <= max_r + 14.0) {
        // Dark radar glass substrate inside circular G-pod
        if (r <= max_r) {
            col = vec3<f32>(0.004, 0.015, 0.018);
        }

        // Concentric 0.33G, 0.66G, 1.0G emerald-cyan FL rings
        let r_ring1 = abs(r - 29.0);
        let r_ring2 = abs(r - 58.0);
        let r_outer = abs(r - max_r);
        let theta = atan2(dp.y, dp.x);
        let dash = step(0.0, sin(theta * 24.0));
        if (r_outer < 2.2) {
            col += c_cyan_em * (1.20 * (1.0 - r_outer / 2.2)) * fl_mesh;
        }
        if (r_ring2 < 1.5) {
            col += c_cyan_em * 0.52 * mix(0.3, 1.0, dash) * fl_mesh;
        }
        if (r_ring1 < 1.5) {
            col += c_cyan_em * 0.44 * mix(0.3, 1.0, dash) * fl_mesh;
        }

        // Cross-hair axes with precision calibration ticks
        if (r <= max_r) {
            if (abs(dp.y) < 1.4 || abs(dp.x) < 1.4) {
                col += c_cyan_em * 0.46 * fl_mesh;
            }
            if (abs(dp.y) < 5.0 && (abs(abs(dp.x) - 29.0) < 1.2 || abs(abs(dp.x) - 58.0) < 1.2)) {
                col += c_ice * 0.72;
            }
            if (abs(dp.x) < 5.0 && (abs(abs(dp.y) - 29.0) < 1.2 || abs(abs(dp.y) - 58.0) < 1.2)) {
                col += c_ice * 0.72;
            }
        }

        // Dynamic G-vector ray driven by Haas lateral pan (X) and sub-bass punch impulse (Y)
        let gv = vec2<f32>(
            clamp(u_w7.stage_ta.x, -0.95, 0.95),
            clamp(-u_w7.stage_ta.y, -0.92, 0.85),
        ) * 72.0;
        let gv_len = max(length(gv), 0.001);
        let proj = clamp(dot(dp, gv) / (gv_len * gv_len), 0.0, 1.0);
        let ray_dist = length(dp - gv * proj);
        if (r <= max_r && ray_dist < 3.6) {
            let ray_glow = exp(-ray_dist * ray_dist * 0.45);
            col += mix(c_amber, c_coral, proj) * ray_glow * 1.15 * fl_mesh;
        }

        // Bright amber-coral G-vector target puck + halo at tip
        let tip_d = length(dp - gv);
        if (tip_d < 16.0) {
            col += c_coral * exp(-tip_d * tip_d * 0.025) * 0.95;
        }
        if (tip_d < 6.5) {
            col = c_ice * 1.48;
        } else if (abs(tip_d - 10.5) < 1.8) {
            col += c_amber * 1.25 * fl_mesh;
        }

        // Flanking L/R stereo lateral arc indicators around outer rim
        if (r > max_r + 5.0 && r < max_r + 11.0 && abs(dp.y) < 58.0) {
            let y_norm = clamp(0.5 - dp.y / 116.0, 0.0, 1.0);
            if (dp.x < 0.0 && y_norm <= clamp(u_w7.status_b.z, 0.0, 1.0)) {
                col = mix(c_cyan_em, c_amber, y_norm) * 1.10 * fl_mesh;
            }
            if (dp.x > 0.0 && y_norm <= clamp(u_w7.status_b.w, 0.0, 1.0)) {
                col = mix(c_cyan_em, c_amber, y_norm) * 1.10 * fl_mesh;
            }
        }
    }

    let safe_col = clamp(max(col, vec3<f32>(0.0)), vec3<f32>(0.0), vec3<f32>(4.0));
    let opt_col = apply_cohort_b_optics(safe_col, gid, textureDimensions(t_out), u_w7.tuning, false, 0);
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(opt_col, 1.0));
}
