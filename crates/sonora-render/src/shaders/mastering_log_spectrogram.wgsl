// Mastering Time-Frequency Logarithmic Rolling Spectrogram + 64-Band Aligned RTA (1536x512 Rgba16Float)

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct Wave10Uniform {
    params_a: vec4<f32>, // [wf_head_0_511, freq_zoom, floor_db, palette_idx]
    params_b: vec4<f32>, // [time_sec, hold_flag, bypass_flag, short_term_lufs]
    aux_a: vec4<f32>,    // [peak_hz, crest_db, transient, 0.0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // peak Hz label
    label_b: vec4<u32>,  // floor dB label
    label_c: vec4<u32>,  // LUT name (MAGMA / INFERNO)
    label_d: vec4<u32>,  // reserved,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w10: Wave10Uniform;
@group(1) @binding(2) var<storage, read> wf_grid: array<f32>;     // 512 cols x 256 log-Hz bins
@group(1) @binding(3) var<storage, read> rta_64: array<vec2<f32>>;// 64 horizontal RTA bars: [cur, peak]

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


const WF_COLS: i32 = 512;
const WF_BINS: i32 = 256;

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
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0E1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 100u: { return vec2<u32>(0x0F010101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x12141010u, 0x121418u); } // k
        case 122u: { return vec2<u32>(0x04020F00u, 0x0F0804u); } // z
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

fn draw_label4(px: f32, py: f32, ox: f32, oy: f32, sc: f32, c0: u32, c1: u32, c2: u32, c3: u32) -> f32 {
    let pitch = 6.0 * sc;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * sc) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 4) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * sc) { return 0.0; }
    var code = c0;
    switch (ci) {
        case 1: { code = c1; }
        case 2: { code = c2; }
        case 3: { code = c3; }
        default: { code = c0; }
    }
    return sample_glyph_px(code, i32(floor(cx / sc)), i32(floor(ly / sc)));
}

// Perceptual 256-grade Magma / Inferno LUT (#05040a -> indigo -> crimson -> coral -> #fcfdbf white-gold)
fn magma_lut(val: f32, inferno_mode: bool) -> vec3<f32> {
    let v = clamp(val, 0.0, 1.0);
    let c0 = vec3<f32>(0.020, 0.016, 0.039); // #05040a silence
    let c1 = select(vec3<f32>(0.180, 0.055, 0.360), vec3<f32>(0.240, 0.040, 0.320), inferno_mode);
    let c2 = select(vec3<f32>(0.620, 0.140, 0.380), vec3<f32>(0.720, 0.160, 0.240), inferno_mode);
    let c3 = select(vec3<f32>(0.960, 0.440, 0.240), vec3<f32>(0.980, 0.540, 0.120), inferno_mode);
    let c4 = vec3<f32>(0.988, 0.992, 0.749); // #fcfdbf white-gold harmonic ridge
    if (v < 0.25) { return mix(c0, c1, v / 0.25); }
    if (v < 0.52) { return mix(c1, c2, (v - 0.25) / 0.27); }
    if (v < 0.78) { return mix(c2, c3, (v - 0.52) / 0.26); }
    return mix(c3, c4 * 1.15, (v - 0.78) / 0.22);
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
    let w = 1536.0;
    let h = 512.0;

    let top_h = 46.0;
    let bot_y = 492.0;
    let plot_h = bot_y - top_h;
    let wf_x0 = 78.0;
    let wf_x1 = 1236.0; // Left ~80% scrolling spectrogram
    let rta_x0 = 1252.0;
    let rta_x1 = 1516.0; // Right 18% aligned horizontal-bar 64-band RTA

    let wf_head = i32(u_w10.params_a.x);
    let freq_zoom = clamp(u_w10.params_a.y, 0.55, 1.80);
    let inferno = u_w10.params_a.w > 0.5;
    let ink = vec3<f32>(0.84, 0.88, 0.94);
    let cream = vec3<f32>(0.99, 0.96, 0.76);
    let coral = vec3<f32>(1.00, 0.46, 0.26);

    var col = vec3<f32>(0.012, 0.010, 0.022);

    // Header chrome strip
    if (py < top_h) {
        col = vec3<f32>(0.022, 0.018, 0.036);
        col = mix(col, coral * 1.15, draw_label4(px, py, 24.0, 14.0, 2.2, 76u, 79u, 71u, 32u));  // LOG
        col = mix(col, ink, draw_label4(px, py, 86.0, 14.0, 2.2, 83u, 80u, 69u, 67u));           // SPEC
        col = mix(col, cream, draw_packed8(px, py, 260.0, 14.0, 2.2, u_w10.label_c));            // MAGMA/INFERNO
        col = mix(col, ink * 0.85, draw_label4(px, py, 640.0, 14.0, 2.1, 80u, 75u, 72u, 122u));  // PKHz
        col = mix(col, cream, draw_packed8(px, py, 706.0, 14.0, 2.2, u_w10.label_a));
        col = mix(col, ink * 0.85, draw_label4(px, py, 940.0, 14.0, 2.1, 70u, 76u, 82u, 32u));   // FLR
        col = mix(col, coral * 1.1, draw_packed8(px, py, 998.0, 14.0, 2.2, u_w10.label_b));
        col = mix(col, ink, draw_label4(px, py, 1262.0, 14.0, 2.1, 54u, 52u, 66u, 32u));         // 64B
        col = mix(col, coral * 1.15, draw_label4(px, py, 1320.0, 14.0, 2.1, 82u, 84u, 65u, 32u));// RTA
    }
    if (abs(py - top_h) < 1.5 || abs(py - bot_y) < 1.5) {
        col = vec3<f32>(0.55, 0.24, 0.36);
    }

    // Left vertical logarithmic Hz axis ticks (20 Hz .. 20 kHz = 3 decades)
    if (px < wf_x0 && py >= top_h && py < bot_y) {
        let log_v = 1.0 - (py - top_h) / plot_h;
        let idx = i32(clamp(round(log_v * 5.0), 0.0, 5.0));
        let tick_y = clamp(bot_y - (f32(idx) / 5.0) * plot_h - 6.0, top_h + 6.0, bot_y - 18.0);
        if (abs(py - (tick_y + 6.0)) < 9.0) {
            var c0 = 50u;
            var c1 = 48u;
            var c2 = 32u;
            var c3 = 32u;
            switch (idx) {
                case 0: { c0 = 50u; c1 = 48u; c2 = 72u; c3 = 122u; }  // 20Hz
                case 1: { c0 = 56u; c1 = 48u; c2 = 72u; c3 = 122u; }  // 80Hz
                case 2: { c0 = 51u; c1 = 48u; c2 = 48u; c3 = 32u; }   // 300
                case 3: { c0 = 49u; c1 = 46u; c2 = 50u; c3 = 107u; }  // 1.2k
                case 4: { c0 = 53u; c1 = 107u; c2 = 32u; c3 = 32u; }  // 5k
                default: { c0 = 50u; c1 = 48u; c2 = 107u; c3 = 32u; } // 20k
            }
            col = mix(col, ink * 0.85, draw_label4(px, py, 16.0, tick_y, 1.8, c0, c1, c2, c3));
        }
    }

    // Main circular-column scrolling logarithmic spectrogram [wf_x0..wf_x1]
    if (px >= wf_x0 && px < wf_x1 && py >= top_h && py < bot_y) {
        let u = (px - wf_x0) / (wf_x1 - wf_x0);
        let log_v = 1.0 - (py - top_h) / plot_h;
        // True logarithmic octave zoom centered around mid-log frequency
        let z_v = clamp((log_v - 0.5) / freq_zoom + 0.5, 0.0, 1.0);
        // Newest column enters from the right edge (u=1), scrolling right-to-left
        let age = i32(clamp(floor((1.0 - u) * f32(WF_COLS - 1)), 0.0, f32(WF_COLS - 1)));
        let c_idx = (wf_head - age + WF_COLS * 4) % WF_COLS;
        let bf = z_v * f32(WF_BINS - 1);
        let b0 = i32(floor(bf));
        let b1 = min(b0 + 1, WF_BINS - 1);
        let bt = bf - f32(b0);
        let a0 = safe01(wf_grid[c_idx * WF_BINS + b0]);
        let a1 = safe01(wf_grid[c_idx * WF_BINS + b1]);
        let amp = mix(a0, a1, bt);
        let floor_n = clamp((u_w10.params_a.z + 102.0) / 95.0, 0.0, 0.42);
        let amp_n = clamp((amp - floor_n) / max(1.0 - floor_n, 0.25), 0.0, 1.0);
        col = magma_lut(amp_n, inferno);

        // Subtle octave grid lines (100Hz, 1kHz, 10kHz on 20Hz..20kHz log10 scale)
        let g_oct = abs(fract(z_v * 3.0) - 0.5);
        if (g_oct > 0.490) {
            col += vec3<f32>(0.08, 0.07, 0.12);
        }
    }

    // Right 18% aligned horizontal-bar 64-band live RTA slice [rta_x0..rta_x1]
    if (px >= rta_x0 && px < rta_x1 && py >= top_h && py < bot_y) {
        col = vec3<f32>(0.015, 0.012, 0.026);
        let log_v = 1.0 - (py - top_h) / plot_h;
        let z_v = clamp((log_v - 0.5) / freq_zoom + 0.5, 0.0, 1.0);
        let b_pos = z_v * 63.99;
        let b_idx = i32(clamp(floor(b_pos), 0.0, 63.0));
        let slot = fract(b_pos);
        let bar_u = (px - rta_x0) / (rta_x1 - rta_x0);

        let d = rta_64[b_idx];
        let lv = safe01(d.x);
        let pk = safe01(d.y);
        if (slot > 0.14 && slot < 0.86) {
            if (bar_u <= lv) {
                col = magma_lut(bar_u * 0.85 + 0.15, inferno) * 1.12;
            } else {
                col += vec3<f32>(0.022, 0.018, 0.036);
            }
            if (abs(bar_u - pk) < 0.018 && pk > 0.04) {
                col = cream * 1.25;
            }
        }
    }

    if (px >= wf_x1 && px < rta_x0) {
        col = vec3<f32>(0.24, 0.14, 0.24);
    }

    if (px < 2.0 || px >= w - 2.0 || py < 2.0 || py >= h - 2.0) {
        col = vec3<f32>(0.42, 0.20, 0.30);
    }

    col = apply_cohort_b_optics(col, gid, dims, u_w10.tuning, true, 0);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
