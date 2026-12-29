// 8-Band Crossover Phase Correlometer & Spectral Amplitude Bridge (1280x512 Rgba16Float)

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
    params_a: vec4<f32>, // [hist_head_0_255, mono_check_flag, hold_flag, trim_gain]
    params_b: vec4<f32>, // [time_sec, worst_r, avg_r, cancel_flag]
    aux_a: vec4<f32>,    // reserved
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // AVG r readout
    label_b: vec4<u32>,  // MIN r readout
    label_c: vec4<u32>,  // STATUS (SAFE / WARN)
    label_d: vec4<u32>,  // reserved,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w10: Wave10Uniform;
@group(1) @binding(2) var<storage, read> band_data: array<vec4<f32>>; // 8 bands: [r_k, amp_01, peak_01, trim_01]
@group(1) @binding(3) var<storage, read> hist_ring: array<f32>;       // 256 cols x 8 bands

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


const HIST_COLS: i32 = 256;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn safe_r(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, -1.0, 1.0);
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
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0E1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 86u: { return vec2<u32>(0x0A111111u, 0x040A0Au); } // V
        case 87u: { return vec2<u32>(0x15111111u, 0x0A1B15u); } // W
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

fn corr_color(rk: f32) -> vec3<f32> {
    let emerald = vec3<f32>(0.12, 0.94, 0.64);
    let cyan = vec3<f32>(0.22, 0.92, 1.00);
    let amber = vec3<f32>(1.00, 0.64, 0.18);
    let ruby = vec3<f32>(1.00, 0.16, 0.24);
    if (rk >= 0.0) { return mix(emerald, cyan, rk); }
    return mix(amber, ruby * 1.25, clamp(-rk, 0.0, 1.0));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1280.0, _fh / 512.0);
    let px = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 640.0;
    let py = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 256.0;
    if (px < 0.0 || px >= 1280.0 || py < 0.0 || py >= 512.0) {
        let _mg = select(1.0, 0.92, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.003, 0.006, 0.009) * _mg, 1.0));
        return;
    }
    let w = 1280.0;
    let h = 512.0;

    let emerald = vec3<f32>(0.12, 0.94, 0.68);
    let cyan = vec3<f32>(0.22, 0.92, 1.00);
    let amber = vec3<f32>(1.00, 0.68, 0.18);
    let ruby = vec3<f32>(1.00, 0.16, 0.24);
    let ink = vec3<f32>(0.84, 0.90, 0.96);

    var col = vec3<f32>(0.011, 0.016, 0.024);

    // Header chrome bar [0..48]
    if (py < 48.0) {
        col = vec3<f32>(0.020, 0.028, 0.040);
        col = mix(col, ink, draw_label4(px, py, 28.0, 14.0, 2.2, 65u, 86u, 71u, 32u));  // AVG
        col = mix(col, emerald * 1.15, draw_packed8(px, py, 94.0, 14.0, 2.3, u_w10.label_a));
        col = mix(col, ink, draw_label4(px, py, 320.0, 14.0, 2.2, 77u, 73u, 78u, 32u)); // MIN
        col = mix(col, amber * 1.15, draw_packed8(px, py, 386.0, 14.0, 2.3, u_w10.label_b));
        col = mix(col, ink * 0.85, draw_label4(px, py, 740.0, 14.0, 2.1, 77u, 79u, 78u, 79u)); // MONO
        let st_col = select(emerald * 1.2, ruby * 1.28, u_w10.params_b.w > 0.5);
        col = mix(col, st_col, draw_packed8(px, py, 1080.0, 14.0, 2.3, u_w10.label_c));
    }
    if (abs(py - 48.0) < 1.5 || abs(py - 368.0) < 1.5) {
        col = vec3<f32>(0.18, 0.30, 0.36);
    }

    // Main 8-Band Bipolar Phase + Paired Spectral Amplitude Plot [x: 56..1240, y: 58..356]
    let p_x0 = 56.0;
    let p_x1 = 1240.0;
    let p_y0 = 60.0;
    let p_y1 = 340.0;
    let p_mid = 0.5 * (p_y0 + p_y1);
    let p_half = 0.5 * (p_y1 - p_y0);

    // Left vertical phase ticks (+1 / 0 / -1)
    if (px < p_x0 && py >= p_y0 && py <= p_y1) {
        col = mix(col, cyan, draw_label4(px, py, 14.0, p_y0 + 6.0, 1.9, 43u, 49u, 32u, 32u));
        col = mix(col, ink, draw_label4(px, py, 20.0, p_mid - 6.0, 1.9, 48u, 32u, 32u, 32u));
        col = mix(col, ruby, draw_label4(px, py, 14.0, p_y1 - 20.0, 1.9, 45u, 49u, 32u, 32u));
    }

    if (px >= p_x0 && px < p_x1 && py >= p_y0 && py < p_y1) {
        let u = (px - p_x0) / (p_x1 - p_x0);
        let b_idx = i32(clamp(floor(u * 8.0), 0.0, 7.0));
        let slot = fract(u * 8.0);
        let bd = band_data[b_idx];
        let rk = safe_r(bd.x);
        let amp = safe01(bd.y);
        let pk = safe01(bd.z);

        // Center-zero dashed guideline
        if (abs(py - p_mid) < 1.6) {
            col = vec3<f32>(0.24, 0.34, 0.42);
        }
        // Subtle crossover slot dividers
        if (slot < 0.015 || slot > 0.985) {
            col += vec3<f32>(0.08, 0.12, 0.16);
        }

        let r_y = (p_mid - py) / p_half; // +1 at top, 0 mid, -1 bottom
        let amp_y = 1.0 - (py - p_y0) / (p_y1 - p_y0);

        // Left sub-column [slot 0.10..0.48]: bipolar phase correlation r_k in [-1, +1]
        if (slot > 0.10 && slot < 0.48) {
            let inside_pos = (rk >= 0.0) && (r_y >= 0.0) && (r_y <= rk);
            let inside_neg = (rk < 0.0) && (r_y <= 0.0) && (r_y >= rk);
            if (inside_pos || inside_neg) {
                let seg = fract(abs(r_y) * 14.0);
                if (seg > 0.14) {
                    col = corr_color(rk) * 1.18;
                }
            } else {
                col += vec3<f32>(0.018, 0.026, 0.036);
            }
            // MONO CANCEL warning pip at top of column when r_k < -0.10
            if (rk < -0.10 && py >= p_y0 + 6.0 && py < p_y0 + 22.0 && slot > 0.16 && slot < 0.42) {
                col = ruby * 1.45;
            }
        }

        // Right sub-column [slot 0.56..0.88]: paired live dBFS spectral amplitude bar
        if (slot > 0.56 && slot < 0.88) {
            if (amp_y <= amp) {
                let seg = fract(amp_y * 22.0);
                if (seg > 0.16) {
                    col = mix(vec3<f32>(0.18, 0.46, 0.96), emerald, amp_y) * 1.06;
                }
            } else {
                col += vec3<f32>(0.014, 0.022, 0.034);
            }
            if (abs(amp_y - pk) < 0.016 && pk > 0.05) {
                col = vec3<f32>(1.18, 1.18, 1.12);
            }
        }
    }

    // 8 compact crossover Hz labels centered below each column [y: 346..360]
    if (px >= p_x0 && px < p_x1 && py >= 344.0 && py < 364.0) {
        let band_w = (p_x1 - p_x0) / 8.0;
        let b_idx = i32(clamp(floor((px - p_x0) / band_w), 0.0, 7.0));
        let lbl_ox = p_x0 + (f32(b_idx) + 0.5) * band_w - 20.4;
        var c0 = 54u;
        var c1 = 48u;
        var c2 = 72u;
        var c3 = 122u;
        switch (b_idx) {
            case 0: { c0 = 54u; c1 = 48u; c2 = 72u; c3 = 122u; }  // 60Hz
            case 1: { c0 = 49u; c1 = 53u; c2 = 48u; c3 = 32u; }   // 150
            case 2: { c0 = 52u; c1 = 48u; c2 = 48u; c3 = 32u; }   // 400
            case 3: { c0 = 49u; c1 = 107u; c2 = 72u; c3 = 122u; } // 1kHz
            case 4: { c0 = 50u; c1 = 46u; c2 = 53u; c3 = 107u; }  // 2.5k
            case 5: { c0 = 54u; c1 = 107u; c2 = 72u; c3 = 122u; } // 6kHz
            case 6: { c0 = 49u; c1 = 50u; c2 = 107u; c3 = 32u; }  // 12k
            default: { c0 = 50u; c1 = 48u; c2 = 107u; c3 = 32u; } // 20k
        }
        col = mix(col, ink * 0.85, draw_label4(px, py, lbl_ox, 346.0, 1.7, c0, c1, c2, c3));
    }

    // Lower Rolling 8-Band Coherence History Ribbon [x: 56..1240, y: 376..496]
    let hy0 = 376.0;
    let hy1 = 496.0;
    if (px < p_x0 && py >= hy0 && py < hy1) {
        col = mix(col, ink * 0.72, draw_label4(px, py, 12.0, 424.0, 1.8, 72u, 73u, 83u, 84u)); // HIST
    }
    if (px >= p_x0 && px < p_x1 && py >= hy0 && py < hy1) {
        let u = (px - p_x0) / (p_x1 - p_x0);
        let v = (py - hy0) / (hy1 - hy0);
        let b_row = i32(clamp(floor((1.0 - v) * 8.0), 0.0, 7.0));
        let h_head = i32(u_w10.params_a.x);
        let age = i32(clamp(floor((1.0 - u) * f32(HIST_COLS - 1)), 0.0, f32(HIST_COLS - 1)));
        let c_idx = (h_head - age + HIST_COLS * 4) % HIST_COLS;
        let rk = safe_r(hist_ring[c_idx * 8 + b_row]);
        let row_gap = fract((1.0 - v) * 8.0);
        if (row_gap > 0.12 && row_gap < 0.88) {
            col = corr_color(rk) * (0.28 + 0.72 * abs(rk));
        } else {
            col = vec3<f32>(0.015, 0.022, 0.032);
        }
    }

    if (px < 2.0 || px >= w - 2.0 || py < 2.0 || py >= h - 2.0) {
        col = vec3<f32>(0.18, 0.30, 0.36);
    }

    col = apply_cohort_b_optics(col, gid, dims, u_w10.tuning, true, 0);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
