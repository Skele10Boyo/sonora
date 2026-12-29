// Dual-Pane HF/VHF SDR Panadapter + Scrolling Baseband Waterfall (1280x512 Rgba16Float)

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
    params_a: vec4<f32>, // [vfo_center_norm, vfo_bw_norm, pbt_offset_norm, wf_head_row]
    params_b: vec4<f32>, // [time_sec, dsp_bypass, transient_env, s_meter_01]
    aux_a: vec4<f32>,    // [vfo_bw_khz, vfo_freq_mhz, peak_dbm, mode_code]
    aux_b: vec4<f32>,
    aux_c: vec4<f32>,
    label_a: vec4<u32>,  // VFO freq MHz
    label_b: vec4<u32>,  // BW kHz
    label_c: vec4<u32>,  // S-meter readout,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w9: Wave09Uniform;
@group(1) @binding(2) var<storage, read> wf_grid: array<f32>;         // 512 * 192 circular waterfall rows
@group(1) @binding(3) var<storage, read> pan_trace: array<vec2<f32>>; // 512: [cur_01, peak_hold_01]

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


const WF_W: i32 = 512;
const WF_H: i32 = 192;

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
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 58u: { return vec2<u32>(0x000C0C00u, 0x000C0Cu); } // :
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A0Au); } // V
        case 87u: { return vec2<u32>(0x15111111u, 0x0A1B15u); } // W
        case 100u: { return vec2<u32>(0x0F010101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x12141010u, 0x121418u); } // k
        case 109u: { return vec2<u32>(0x151F0000u, 0x111515u); } // m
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

// 256-grade RF plasma/viridis colormap: midnight navy -> indigo -> cyan -> gold -> crimson
fn rf_waterfall_lut(val: f32) -> vec3<f32> {
    let v = clamp(val, 0.0, 1.0);
    let c0 = vec3<f32>(0.012, 0.022, 0.088); // midnight navy floor
    let c1 = vec3<f32>(0.060, 0.145, 0.440); // deep indigo
    let c2 = vec3<f32>(0.055, 0.680, 0.920); // electric cyan
    let c3 = vec3<f32>(0.980, 0.800, 0.140); // RF gold
    let c4 = vec3<f32>(1.050, 0.190, 0.140); // crimson carrier ridge

    if (v < 0.24) { return mix(c0, c1, v / 0.24); }
    if (v < 0.54) { return mix(c1, c2, (v - 0.24) / 0.30); }
    if (v < 0.80) { return mix(c2, c3, (v - 0.54) / 0.26); }
    return mix(c3, c4, (v - 0.80) / 0.20);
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

    // Upper 48% panadapter [0..246], Lower 52% waterfall [246..512]
    let split_y = 246.0;
    let p_x0 = 64.0;
    let p_x1 = 1260.0;
    let p_w = p_x1 - p_x0;

    let cyan = vec3<f32>(0.18, 0.90, 1.00);
    let white_c = vec3<f32>(0.95, 1.00, 1.08);
    let amber = vec3<f32>(1.00, 0.72, 0.14);
    let ruby = vec3<f32>(1.00, 0.18, 0.18);
    let ink = vec3<f32>(0.80, 0.88, 0.96);

    let vfo_center = clamp(u_w9.params_a.x + u_w9.params_a.z * 0.10, 0.08, 0.92);
    let vfo_half_bw = clamp(u_w9.params_a.y * 0.5, 0.015, 0.22);
    let wf_head = i32(u_w9.params_a.w);
    let s_meter = safe01(u_w9.params_b.w);

    var col = vec3<f32>(0.010, 0.018, 0.036);

    if (py < split_y) {
        // --------------------------------------------------------------------
        // Upper 48%: -130..-10 dBm Panadapter + S-Meter + VFO Passband Curtain
        // --------------------------------------------------------------------
        let p_top = 48.0;
        let p_bot = split_y - 4.0;

        // Top chrome status strip [0..48]
        if (py < p_top) {
            col = vec3<f32>(0.018, 0.028, 0.048);

            // Top-left Analog/Bar S-Meter (S1..S9 +60 dB)
            let s_lbl = draw_label4(px, py, 16.0, 14.0, 2.0, 83u, 45u, 77u, 32u); // S-M
            col = mix(col, ink, s_lbl);
            if (px >= 68.0 && px < 328.0 && py >= 12.0 && py < 34.0) {
                let mu = (px - 68.0) / 260.0;
                let bar_slot = fract(mu * 15.0);
                if (bar_slot > 0.16 && bar_slot < 0.84) {
                    if (mu <= s_meter) {
                        let m_col = select(select(cyan, amber, mu > 0.58), ruby, mu > 0.80);
                        col = m_col * 1.15;
                    } else {
                        col = vec3<f32>(0.05, 0.08, 0.12);
                    }
                }
            }
            let s_val = draw_packed8(px, py, 340.0, 14.0, 2.1, u_w9.label_c);
            col = mix(col, amber * 1.15, s_val);

            // VFO A Frequency & Filter BW readout
            let l_vfo = draw_label4(px, py, 640.0, 14.0, 2.1, 86u, 70u, 79u, 65u); // VFOA
            let v_vfo = draw_packed8(px, py, 706.0, 14.0, 2.1, u_w9.label_a);
            col = mix(col, cyan, l_vfo);
            col = mix(col, white_c * 1.12, v_vfo);

            let l_bw = draw_label4(px, py, 940.0, 14.0, 2.1, 66u, 87u, 58u, 32u); // BW:
            let v_bw = draw_packed8(px, py, 996.0, 14.0, 2.1, u_w9.label_b);
            col = mix(col, ink, l_bw);
            col = mix(col, amber, v_bw);
        }

        // Main panadapter plot [p_x0..p_x1, p_top..p_bot]
        if (px >= p_x0 && px < p_x1 && py >= p_top && py < p_bot) {
            let u = (px - p_x0) / p_w;
            let v = (py - p_top) / (p_bot - p_top);
            let y_amp = 1.0 - v;

            col = vec3<f32>(0.010, 0.019, 0.040);

            // -130..-10 dBm horizontal graticule & 10 frequency divisions
            let gx = abs(fract(u * 10.0) - 0.5);
            let gy = abs(fract(v * 6.0) - 0.5);
            if (gx > 0.486 || gy > 0.478) {
                col += vec3<f32>(0.075, 0.135, 0.210);
            }

            // Shaded translucent VFO Passband Filter Curtain
            let du_vfo = abs(u - vfo_center);
            if (du_vfo <= vfo_half_bw) {
                col = mix(col, vec3<f32>(0.09, 0.42, 0.58), 0.34);
                if (abs(du_vfo - vfo_half_bw) < 0.0028) {
                    col = amber * 1.15;
                }
            }
            // Center VFO tuning hairline
            if (du_vfo < 0.0018) {
                col = mix(col, ruby * 1.25, 0.90);
            }

            // 512-bin high-res cyan-white trace + sapphire under-fill + amber peak hold
            let bi = i32(clamp(round(u * 511.0), 0.0, 511.0));
            let trc = pan_trace[bi];
            let cur_v = safe01(trc.x);
            let pk_v = safe01(trc.y);

            if (y_amp <= cur_v) {
                let fill_a = mix(0.18, 0.72, y_amp / max(cur_v, 0.02));
                col = mix(col, vec3<f32>(0.08, 0.38, 0.92), fill_a);
            }
            let d_pk = abs(y_amp - pk_v);
            if (d_pk < 0.011) {
                col = mix(col, amber * 1.15, smoothstep(0.011, 0.0025, d_pk));
            }
            let d_cur = abs(y_amp - cur_v);
            if (d_cur < 0.013) {
                col = mix(col, mix(cyan, white_c, 0.65) * 1.25, smoothstep(0.013, 0.0022, d_cur));
            }
        }

        // Left vertical dBm labels (-10 .. -130)
        if (px < p_x0 && py >= p_top && py < p_bot) {
            let slot = i32(clamp(round((py - p_top) / ((p_bot - p_top) / 4.0)), 0.0, 4.0));
            let oy = clamp(p_top + f32(slot) * ((p_bot - p_top) / 4.0) - 5.0, p_top + 6.0, p_bot - 18.0);
            if (abs(py - (oy + 5.0)) < 9.0) {
                var c0 = 45u;
                var c1 = 49u;
                var c2 = 48u;
                var c3 = 32u;
                switch (slot) {
                    case 0: { c0 = 45u; c1 = 49u; c2 = 48u; c3 = 32u; }  // -10
                    case 1: { c0 = 45u; c1 = 52u; c2 = 48u; c3 = 32u; }  // -40
                    case 2: { c0 = 45u; c1 = 55u; c2 = 48u; c3 = 32u; }  // -70
                    case 3: { c0 = 45u; c1 = 49u; c2 = 48u; c3 = 48u; }  // -100
                    default: { c0 = 45u; c1 = 49u; c2 = 51u; c3 = 48u; } // -130
                }
                col = mix(col, ink * 0.80, draw_label4(px, py, 16.0, oy, 1.8, c0, c1, c2, c3));
            }
        }
    } else {
        // --------------------------------------------------------------------
        // Lower 52%: Scrolling Baseband Waterfall (RF Plasma/Viridis LUT)
        // --------------------------------------------------------------------
        col = vec3<f32>(0.008, 0.014, 0.044);
        if (px >= p_x0 && px < p_x1) {
            let u = (px - p_x0) / p_w;
            let v = (py - split_y) / (h - split_y);
            let x_bin = i32(clamp(floor(u * f32(WF_W - 1)), 0.0, f32(WF_W - 1)));
            // Newest row at top (v=0), scrolling downward
            let age = i32(clamp(floor(v * f32(WF_H - 1)), 0.0, f32(WF_H - 1)));
            let row = (wf_head - age + WF_H * 4) % WF_H;
            let amp = safe01(wf_grid[row * WF_W + x_bin]);
            col = rf_waterfall_lut(amp) * 1.12;

            // Subtle passband edge projection guides through waterfall
            let du_vfo = abs(u - vfo_center);
            if (abs(du_vfo - vfo_half_bw) < 0.0020) {
                col = mix(col, amber * 1.10, 0.68);
            }
            if (du_vfo < 0.0012) {
                col = mix(col, white_c, 0.45);
            }
        } else {
            let lbl_w = draw_label4(px, py, 18.0, 270.0, 1.8, 87u, 70u, 32u, 32u);
            col = mix(col, cyan * 0.85, lbl_w);
        }
    }

    // crisp horizontal separator between Panadapter & Waterfall
    if (abs(py - split_y) < 1.8) {
        col = cyan * 0.72;
    }

    if (px < 2.0 || px >= w - 2.0 || py < 2.0 || py >= h - 2.0) {
        col = vec3<f32>(0.16, 0.24, 0.34);
    }

    col = apply_cohort_b_optics(col, gid, dims, u_w9.tuning, true, 0);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
