// Wangan Cockpit Center-Console Double-DIN 16-Band Cyan/Coral VFD Spectrum Deck
// Target: 1024x384 Rgba16Float
// High-contrast JDM turquoise-cyan (#36f8c8) & warm-coral (#ff5228) split-anode VFD
// with live DBFB, SURROUND, EQ badges, floating peak-hold crowns, and active EQ trace.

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
        case 49u:  { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u:  { return vec2<u32>(0x0601110Eu, 0x1F1008u); } // 2
        case 52u:  { return vec2<u32>(0x1F120A06u, 0x020202u); } // 4
        case 54u:  { return vec2<u32>(0x1E10100Eu, 0x0E1111u); } // 6
        case 56u:  { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 65u:  { return vec2<u32>(0x1F11110Eu, 0x111111u); } // A
        case 66u:  { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u:  { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u:  { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u:  { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u:  { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u:  { return vec2<u32>(0x1310110Eu, 0x0E1111u); } // G
        case 72u:  { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u:  { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 77u:  { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u:  { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u:  { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u:  { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 81u:  { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u:  { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u:  { return vec2<u32>(0x0E10100Fu, 0x1E0101u); } // S
        case 84u:  { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u:  { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 87u:  { return vec2<u32>(0x15111111u, 0x111B15u); } // W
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
        case 0: { // "WANGAN 2-DIN DSP · 16-BAND · 48kHz" (34)
            switch (ci) {
                case 0: { ch = 87u; } case 1: { ch = 65u; } case 2: { ch = 78u; } case 3: { ch = 71u; } case 4: { ch = 65u; } case 5: { ch = 78u; }
                case 7: { ch = 50u; } case 8: { ch = 45u; } case 9: { ch = 68u; } case 10: { ch = 73u; } case 11: { ch = 78u; }
                case 13: { ch = 68u; } case 14: { ch = 83u; } case 15: { ch = 80u; }
                case 17: { ch = 183u; }
                case 19: { ch = 49u; } case 20: { ch = 54u; } case 21: { ch = 45u; } case 22: { ch = 66u; } case 23: { ch = 65u; } case 24: { ch = 78u; } case 25: { ch = 68u; }
                case 27: { ch = 183u; }
                case 29: { ch = 52u; } case 30: { ch = 56u; } case 31: { ch = 107u; } case 32: { ch = 72u; } case 33: { ch = 122u; }
                default: {}
            }
        }
        case 1: { // "DBFB" (4)
            switch (ci) { case 0: { ch = 68u; } case 1: { ch = 66u; } case 2: { ch = 70u; } case 3: { ch = 66u; } default: {} }
        }
        case 2: { // "SURROUND" (8)
            switch (ci) { case 0: { ch = 83u; } case 1: { ch = 85u; } case 2: { ch = 82u; } case 3: { ch = 82u; } case 4: { ch = 79u; } case 5: { ch = 85u; } case 6: { ch = 78u; } case 7: { ch = 68u; } default: {} }
        }
        case 3: { // "EQ" (2)
            switch (ci) { case 0: { ch = 69u; } case 1: { ch = 81u; } default: {} }
        }
        default: {}
    }
    return dot5x7(ch, cx / sx, ly / sy) > 0.5;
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

    let c_bg = vec3<f32>(0.004, 0.009, 0.014);
    let c_cyan = vec3<f32>(0.212, 0.973, 0.784);  // #36f8c8 bright JDM VFD cyan-emerald
    let c_coral = vec3<f32>(1.000, 0.322, 0.157); // #ff5228 crisp warm-coral crest
    let c_ghost = vec3<f32>(0.014, 0.032, 0.036);
    let mesh = select(1.0, 0.88, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);

    var col = c_bg;
    let dbfb_on = u_w8.status_a.x > 0.5;
    let surr_on = u_w8.status_a.z > 0.5;
    let eq_on = u_w8.status_b.y < 0.5;

    // Header band (py in [14..86])
    if (py >= 14 && py <= 86 && px >= 20 && px <= 1004) {
        col = c_bg + vec3<f32>(0.003, 0.009, 0.012);
        if (py == 86) {
            col = c_cyan * 0.42;
        }
        if (draw_str(px, py, 32, 20, 3, 3, 4, 0, 34)) {
            col = c_cyan * 1.45 * mesh;
        }
        // Live DBFB / SURROUND / EQ badges
        if (py >= 50 && py <= 76) {
            if (px >= 32 && px <= 134) {
                let bdr = px <= 34 || px >= 132 || py <= 52 || py >= 74;
                if (bdr) { col = select(c_coral * 0.34, c_coral * 1.42, dbfb_on); }
                if (draw_str(px, py, 50, 56, 2, 2, 3, 1, 4)) { col = select(c_coral * 0.42, c_coral * 1.72, dbfb_on); }
            } else if (px >= 152 && px <= 294) {
                let bdr = px <= 154 || px >= 292 || py <= 52 || py >= 74;
                if (bdr) { col = select(c_cyan * 0.34, c_cyan * 1.32, surr_on); }
                if (draw_str(px, py, 168, 56, 2, 2, 3, 2, 8)) { col = select(c_cyan * 0.42, c_cyan * 1.66, surr_on); }
            } else if (px >= 312 && px <= 386) {
                let bdr = px <= 314 || px >= 384 || py <= 52 || py >= 74;
                if (bdr) { col = select(c_cyan * 0.34, c_cyan * 1.32, eq_on); }
                if (draw_str(px, py, 334, 56, 2, 2, 3, 3, 2)) { col = select(c_cyan * 0.42, c_cyan * 1.66, eq_on); }
            }
            // Compact L/R dual peak meters on header right
            if (px >= 610 && px < 994) {
                let rx = px - 610;
                let seg = rx / 16;
                let sx = rx % 16;
                if (sx < 12 && seg >= 0 && seg < 24) {
                    let f_s = f32(seg) / 23.0;
                    let mc = select(c_cyan * 1.28, c_coral * 1.56, seg >= 18);
                    if (py >= 54 && py <= 61) {
                        col = select(c_ghost, mc, f_s <= clamp(u_w8.status_b.z, 0.0, 1.0)) * mesh;
                    } else if (py >= 65 && py <= 72) {
                        col = select(c_ghost, mc, f_s <= clamp(u_w8.status_b.w, 0.0, 1.0)) * mesh;
                    }
                }
            }
        }
    }

    // Main 16-Band High-Contrast Spectrum Analyzer + Damped Reflection (py in [116..358])
    let rail_y = 300;
    if (py == rail_y && px >= 28 && px <= 996) {
        col = c_cyan * 0.85 * mesh;
    }

    if (px >= 32 && px < 992 && py >= 116 && py <= 358) {
        let rx = px - 32;
        let band = clamp(rx / 60, 0, 15);
        let bx = rx % 60;
        let in_bar = bx >= 5 && bx < 55;

        if (in_bar) {
            let lv = clamp(read32(u_w8.levels_32, band), 0.0, 1.0);
            let pk = clamp(read32(u_w8.peaks_32, band), lv, 1.0);

            // Upper 16-band analyzer: 18 high-contrast segments (y=297 -> y=117)
            if (py < rail_y - 2 && py >= 116) {
                let uy = (rail_y - 3) - py;
                let seg = uy / 10;
                let sf = uy % 10;
                let lit = i32(floor(lv * 18.0 + 0.35));
                let pk_s = clamp(i32(floor(pk * 17.0 + 0.35)), 0, 17);
                if (sf < 7 && seg >= 0 && seg < 18) {
                    if (seg < lit) {
                        let hot = seg >= 13;
                        let bc = select(c_cyan * 1.48, c_coral * 1.72, hot);
                        col = bc * (0.94 + 0.14 * f32(seg) / 17.0) * mesh;
                    } else if (seg == pk_s && pk > 0.08) {
                        col = c_coral * 1.88 * mesh;
                    } else {
                        col = c_ghost;
                    }
                }
            }

            // Mirrored damped lower reflection: 6 segments (y=303 -> y=351)
            if (py > rail_y + 2 && py <= 356) {
                let dy = py - (rail_y + 3);
                let seg = dy / 8;
                let sf = dy % 8;
                let lit_r = i32(floor(lv * 0.65 * 6.0 + 0.25));
                if (sf < 5 && seg >= 0 && seg < 6) {
                    let fade = 1.0 - f32(seg) / 6.5;
                    if (seg < lit_r) {
                        col = select(c_cyan, c_coral, seg >= 4) * (0.62 * fade) * mesh;
                    } else {
                        col = c_ghost * 0.65;
                    }
                }
            }
        }

        // Subtle continuous active EQ trace overlaid across spectrum
        let eq_v = eval_eq_spline(f32(rx) / 959.0);
        let eq_y = 198.0 - eq_v * 68.0;
        let de = abs(f32(py) - eq_y);
        if (de < 2.2) {
            let glow = exp(-de * de * 0.85);
            col = mix(col, vec3<f32>(1.0, 0.96, 0.86) * 1.55, glow * 0.72);
        }
    }

    let safe_col = clamp(max(col, vec3<f32>(0.0)), vec3<f32>(0.0), vec3<f32>(4.5));
    let opt_col = apply_cohort_b_optics(safe_col, gid, textureDimensions(t_out), u_w8.tuning, false, 0);
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(opt_col, 1.0));
}
