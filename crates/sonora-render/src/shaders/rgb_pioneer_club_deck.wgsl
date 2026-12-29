// Pioneer CDJ-3000 Style Club Tri-Band Mirrored RGB Waveform + Mini-RTA (1536x512 Rgba16Float)

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct Wave09Uniform {
    params_a: vec4<f32>, // [zoom_scale, wave_head_idx, bpm, beat_phase]
    params_b: vec4<f32>, // [time_sec, dsp_bypass, transient_env, crest_db]
    aux_a: vec4<f32>,    // [key_root, key_minor, downbeat_pulse, flags]
    aux_b: vec4<f32>,
    aux_c: vec4<f32>,
    label_a: vec4<u32>,  // BPM readout
    label_b: vec4<u32>,  // KEY readout
    label_c: vec4<u32>,  // CREST dB readout,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w9: Wave09Uniform;
@group(1) @binding(2) var<storage, read> wave_ring: array<vec4<f32>>; // 768 cols: [low_250, mid_2k5, high_gt2k5, transient]
@group(1) @binding(3) var<storage, read> rta_32: array<vec2<f32>>;    // 32 club RTA bands: [level, peak]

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


const RING_COLS: i32 = 768;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 48u: { return vec2<u32>(0x1B19110Eu, 0x0E1113u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); } // 2
        case 51u: { return vec2<u32>(0x0601111Fu, 0x0E1101u); } // 3
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 55u: { return vec2<u32>(0x0402011Fu, 0x080808u); } // 7
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 57u: { return vec2<u32>(0x0F11110Eu, 0x0C0201u); } // 9
        case 35u: { return vec2<u32>(0x1F0A0A00u, 0x0A0A1Fu); } // #
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0E1111u); } // G
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 89u: { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 98u: { return vec2<u32>(0x1E101010u, 0x1E1111u); } // b
        case 100u: { return vec2<u32>(0x0F010101u, 0x0F1111u); } // d
        case 109u: { return vec2<u32>(0x151F0000u, 0x111515u); } // m
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn sample_glyph_px(code: u32, col: i32, row: i32) -> f32 {
    if (col < 0 || col > 4 || row < 0 || row > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let byte_v = select((bits.y >> (u32(row - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row) * 8u)) & 0xFFu, row < 4);
    return select(0.0, 1.0, ((byte_v >> u32(4 - col)) & 1u) == 1u);
}

fn pick_u32_4(v: vec4<u32>, idx: i32) -> u32 {
    switch (idx) {
        case 0: { return v.x; }
        case 1: { return v.y; }
        case 2: { return v.z; }
        default: { return v.w; }
    }
}

fn draw_packed8(px: f32, py: f32, ox: f32, oy: f32, sc: f32, packed: vec4<u32>) -> f32 {
    let pitch = 6.0 * sc;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * sc) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 8) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * sc) { return 0.0; }
    let word = pick_u32_4(packed, ci >> 1);
    let code = select((word >> 16u) & 0xFFFFu, word & 0xFFFFu, (ci & 1) == 0);
    return sample_glyph_px(code, i32(floor(cx / sc)), i32(floor(ly / sc)));
}

fn draw_label5(px: f32, py: f32, ox: f32, oy: f32, sc: f32, c0: u32, c1: u32, c2: u32, c3: u32, c4: u32) -> f32 {
    let pitch = 6.0 * sc;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * sc) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 5) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * sc) { return 0.0; }
    var code = c0;
    switch (ci) {
        case 1: { code = c1; }
        case 2: { code = c2; }
        case 3: { code = c3; }
        case 4: { code = c4; }
        default: { code = c0; }
    }
    return sample_glyph_px(code, i32(floor(cx / sc)), i32(floor(ly / sc)));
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
    let w = f32(dims.x); // 1536
    let playhead_x = w * 0.5;

    let bg = vec3<f32>(0.008, 0.010, 0.016);
    let bar_bg = vec3<f32>(0.016, 0.021, 0.032);
    let ruby = vec3<f32>(1.000, 0.048, 0.078);    // #ff2438 LOW <250 Hz (linear HDR)
    let emerald = vec3<f32>(0.157, 0.922, 0.486); // #28eb7c MID
    let amber = vec3<f32>(1.000, 0.690, 0.141);   // #ffb024 MID peak
    let sapphire = vec3<f32>(0.196, 0.588, 1.000);// #3296ff HIGH >2.5 kHz
    let white_hot = vec3<f32>(1.18, 1.16, 1.22);

    let zoom = clamp(u_w9.params_a.x, 0.65, 1.85);
    let head_idx = i32(u_w9.params_a.y);
    let beat_phase = fract(u_w9.params_a.w);
    let downbeat = safe01(u_w9.aux_a.z);

    var col = bg;

    // ------------------------------------------------------------------------
    // Upper Full-Phrase Beat-Grid Ruler [y: 0..64]
    // ------------------------------------------------------------------------
    if (py < 64.0) {
        col = bar_bg;
        // 4-beat phase blocks locked to BPM / beat_phase
        let phase_u = (px - 32.0) / (w - 64.0);
        if (py >= 14.0 && py < 34.0 && phase_u >= 0.0 && phase_u <= 1.0) {
            let beat_pos = phase_u * 16.0 + beat_phase;
            let bar_frac = fract(beat_pos * 0.25);
            let beat_frac = fract(beat_pos);
            let is_bar = bar_frac < 0.035;
            let is_beat = beat_frac < 0.06;
            if (is_bar) {
                col = ruby * (0.95 + 0.35 * downbeat);
            } else if (is_beat) {
                col = vec3<f32>(0.62, 0.70, 0.80);
            } else {
                // Subtle phrase overview color ticks
                let ov_idx = (head_idx - i32((1.0 - phase_u) * 320.0) + RING_COLS * 4) % RING_COLS;
                let ov = wave_ring[ov_idx];
                col += ruby * safe01(ov.x) * 0.22 + emerald * safe01(ov.y) * 0.22 + sapphire * safe01(ov.z) * 0.22;
            }
        }
        // Moving beat-phase cursor bar along lower ruler
        if (py >= 40.0 && py < 56.0 && px >= 32.0 && px < w - 32.0) {
            let slot_x = ((px - 32.0) / (w - 64.0)) * 4.0;
            let beat_idx = floor(slot_x);
            let gap = fract(slot_x);
            if (gap > 0.04 && gap < 0.96) {
                let active_beat = floor(beat_phase * 4.0);
                if (abs(beat_idx - active_beat) < 0.1) {
                    col = select(sapphire * 1.1, ruby * 1.25, active_beat < 0.5);
                } else {
                    col = vec3<f32>(0.06, 0.09, 0.14);
                }
            }
        }
        if (py >= 62.0) { col = vec3<f32>(0.18, 0.24, 0.34); }
    }

    // ------------------------------------------------------------------------
    // Main Scrolling Tri-Band Mirrored RGB Waveform [y: 64..376]
    // ------------------------------------------------------------------------
    if (py >= 64.0 && py < 376.0) {
        let mid_y = 220.0;
        let half_h = 144.0;
        let dy_norm = abs(py - mid_y) / half_h;

        // Horizontal subtle dB guide lines
        if (abs(dy_norm - 0.5) < 0.008 || abs(dy_norm - 0.95) < 0.008) {
            col += vec3<f32>(0.04, 0.06, 0.09);
        }
        // Scrolling beat grid vertical ticks synced to beat_phase
        let scroll_beats = (px - playhead_x) / (112.0 * zoom) + beat_phase;
        let bf = abs(fract(scroll_beats) - 0.5);
        if (bf > 0.484) {
            let is_down = abs(fract(scroll_beats * 0.25) - 0.5) > 0.46;
            col += select(vec3<f32>(0.10, 0.13, 0.18), ruby * 0.42, is_down);
        }

        // Scroll right-to-left across center playhead using persistent 768-col ring buffer
        let offset_cols = i32(round((px - playhead_x) / (2.0 * zoom)));
        let ring_idx = (head_idx + offset_cols + RING_COLS * 8) % RING_COLS;
        let wave_sample = wave_ring[ring_idx];
        let low_e = safe01(wave_sample.x);
        let mid_e = safe01(wave_sample.y);
        let hi_e = safe01(wave_sample.z);
        let tr_e = safe01(wave_sample.w);

        // Future (right of playhead) slightly brighter, past (left) subtly dimmed
        let past_dim = select(1.04, 0.72, px < playhead_x);

        // Three concentric mirrored amplitude layers:
        // Low <250 Hz (ruby outer body), Mid 250-2.5k (emerald/amber), High >2.5k (sapphire + white tips)
        let low_h = clamp(low_e * 0.96, 0.0, 0.97);
        let mid_h = clamp(mid_e * 0.74, 0.0, 0.78);
        let hi_h = clamp(hi_e * 0.52 + tr_e * 0.14, 0.0, 0.62);

        if (low_h > 0.004 && dy_norm <= low_h) {
            let grad = mix(0.68, 1.18, dy_norm / max(low_h, 0.01));
            col = ruby * grad * past_dim;
        }
        if (mid_h > 0.004 && dy_norm <= mid_h) {
            let m_col = mix(emerald, amber, smoothstep(0.35, 0.85, dy_norm / max(mid_h, 0.01)));
            col = mix(col, m_col * 1.12 * past_dim, 0.86);
        }
        if (hi_h > 0.004 && dy_norm <= hi_h) {
            let h_tip = smoothstep(0.66, 0.98, dy_norm / max(hi_h, 0.01));
            let h_col = mix(sapphire * 1.05, white_hot, h_tip * (0.45 + 0.55 * tr_e));
            col = mix(col, h_col * past_dim, 0.88);
        }

        // Fixed glowing center white/crimson playhead hairline
        let dp = abs(px - playhead_x);
        if (dp < 6.0) {
            col += ruby * exp(-dp * dp * 0.14) * 0.55;
        }
        if (dp < 1.8) {
            col = white_hot * 1.25;
        }
        if (dp >= 1.8 && dp < 3.4) {
            col = mix(col, ruby * 1.25, 0.85);
        }
    }

    // ------------------------------------------------------------------------
    // Lower Telemetry Bar: 32-Band Club RTA + BPM / KEY / CREST dB [y: 376..512]
    // ------------------------------------------------------------------------
    if (py >= 376.0) {
        col = bar_bg;
        if (py < 378.0) { col = vec3<f32>(0.20, 0.28, 0.38); }

        // Left: compact live 32-band club RTA strip [x: 28..892, y: 392..496]
        if (px >= 28.0 && px < 892.0 && py >= 392.0 && py < 496.0) {
            let u = (px - 28.0) / 864.0;
            let b_idx = i32(clamp(floor(u * 32.0), 0.0, 31.0));
            let in_bar = fract(u * 32.0);
            if (in_bar > 0.12 && in_bar < 0.88) {
                let d = rta_32[b_idx];
                let lv = safe01(d.x);
                let pk = safe01(d.y);
                let y_n = 1.0 - (py - 392.0) / 104.0;
                // Segmented LED brick feel
                let seg = fract(y_n * 12.0);
                if (seg > 0.16 && y_n <= lv) {
                    let b_col = select(
                        select(emerald, sapphire, b_idx >= 21),
                        ruby,
                        b_idx < 10
                    );
                    col = mix(b_col * 0.78, amber * 1.15, smoothstep(0.68, 0.96, y_n));
                }
                if (abs(y_n - pk) < 0.025 && pk > 0.05) {
                    col = white_hot;
                }
            }
        }

        // Right: BPM · KEY · CREST dB tabular-nums readouts [x: 932..1508]
        let ink = vec3<f32>(0.78, 0.86, 0.94);
        let l_bpm = draw_label5(px, py, 944.0, 404.0, 2.5, 66u, 80u, 77u, 32u, 32u);   // BPM
        let v_bpm = draw_packed8(px, py, 944.0, 434.0, 3.4, u_w9.label_a);
        col = mix(col, ink, l_bpm);
        col = mix(col, ruby * 1.25, v_bpm);

        let l_key = draw_label5(px, py, 1144.0, 404.0, 2.5, 75u, 69u, 89u, 32u, 32u);  // KEY
        let v_key = draw_packed8(px, py, 1144.0, 434.0, 3.4, u_w9.label_b);
        col = mix(col, ink, l_key);
        col = mix(col, emerald * 1.20, v_key);

        let l_cr = draw_label5(px, py, 1320.0, 404.0, 2.5, 67u, 82u, 69u, 83u, 84u);   // CREST
        let v_cr = draw_packed8(px, py, 1320.0, 434.0, 3.4, u_w9.label_c);
        col = mix(col, ink, l_cr);
        col = mix(col, sapphire * 1.25, v_cr);
    }

    if (px < 2.0 || px >= w - 2.0 || py < 2.0 || py >= f32(dims.y) - 2.0) {
        col = vec3<f32>(0.18, 0.24, 0.34);
    }

    col = apply_cohort_b_optics(col, gid, dims, u_w9.tuning, true, 0);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
