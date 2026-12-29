// TC Clarity-M / LM6 Style BS.1770-4 Polar Loudness Radar + 32-Band K-Weighted RTA (1280x512 Rgba16Float)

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
    params_a: vec4<f32>, // [radar_head_0_119, span_lu, rta_focus_flag, bypass_flag]
    params_b: vec4<f32>, // [time_sec, integrated_lufs, short_term_lufs, lra_lu]
    aux_a: vec4<f32>,    // [true_peak_dbfs, momentary_lufs, scale_gain, peak_hold_on]
    aux_b: vec4<f32>,    // reserved
    label_a: vec4<u32>,  // integrated LUFS string
    label_b: vec4<u32>,  // short-term LUFS string
    label_c: vec4<u32>,  // LRA (LU) string
    label_d: vec4<u32>,  // true peak dBFS string,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w10: Wave10Uniform;
@group(1) @binding(2) var<storage, read> radar_ring: array<vec2<f32>>; // 120 sectors: [st_norm, mom_norm]
@group(1) @binding(3) var<storage, read> rta_32: array<vec2<f32>>;     // 32 K-weighted bands: [cur, peak]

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


const PI: f32 = 3.14159265359;
const TWO_PI: f32 = 6.28318530718;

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
        case 40u: { return vec2<u32>(0x08080804u, 0x040808u); } // (
        case 41u: { return vec2<u32>(0x04040408u, 0x080404u); } // )
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 47u: { return vec2<u32>(0x04020101u, 0x101008u); } // /
        case 58u: { return vec2<u32>(0x000C0C00u, 0x000C0Cu); } // :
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
        case 87u: { return vec2<u32>(0x15111111u, 0x0A1B15u); } // W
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

fn loudness_color(norm_lu: f32) -> vec3<f32> {
    let cobalt = vec3<f32>(0.14, 0.42, 0.96);
    let emerald = vec3<f32>(0.12, 0.92, 0.62);
    let amber = vec3<f32>(1.00, 0.72, 0.14);
    let ruby = vec3<f32>(1.00, 0.18, 0.24);
    // -36..+9 LU -> target ring (-14 LUFS relative ~0.62 normalized)
    if (norm_lu < 0.36) { return mix(cobalt * 0.65, cobalt * 1.10, norm_lu / 0.36); }
    if (norm_lu < 0.64) { return mix(cobalt, emerald, (norm_lu - 0.36) / 0.28); }
    if (norm_lu < 0.80) { return mix(emerald, amber, (norm_lu - 0.64) / 0.16); }
    return mix(amber, ruby * 1.18, clamp((norm_lu - 0.80) / 0.20, 0.0, 1.0));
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

    let bg = vec3<f32>(0.010, 0.015, 0.024);
    let panel_bg = vec3<f32>(0.017, 0.024, 0.036);
    let emerald_cyan = vec3<f32>(0.14, 0.94, 0.74);
    let cobalt = vec3<f32>(0.16, 0.48, 0.98);
    let amber = vec3<f32>(1.00, 0.74, 0.16);
    let ruby = vec3<f32>(1.00, 0.20, 0.24);
    let ink = vec3<f32>(0.82, 0.89, 0.96);

    var col = bg;

    // ------------------------------------------------------------------------
    // Left / Center Polar Loudness Radar Disc (cx=282, cy=256, r_max=224)
    // ------------------------------------------------------------------------
    let cx = 282.0;
    let cy = 256.0;
    let rel = vec2<f32>(px - cx, py - cy);
    let r = length(rel);
    let r_disc = 192.0;
    let r_led_in = 202.0;
    let r_led_out = 226.0;

    let head_idx = i32(clamp(u_w10.params_a.x, 0.0, 119.0));
    let ang_cw = fract((atan2(rel.y, rel.x) + PI * 0.5) / TWO_PI); // 0 at 12 o'clock clockwise
    let sec_idx = i32(clamp(floor(ang_cw * 120.0), 0.0, 119.0));
    let sec_pair = radar_ring[sec_idx];
    let st_norm = safe01(sec_pair.x);
    let mom_norm = safe01(sec_pair.y);
    let latest_mom = safe01(radar_ring[head_idx].y);

    if (r <= r_disc) {
        let r_n = r / r_disc;
        // Dark radar glass substrate with subtle radial gradient
        col = vec3<f32>(0.011, 0.019, 0.032) + vec3<f32>(0.008, 0.016, 0.022) * (1.0 - r_n);

        // Age fade relative to clockwise sweep arm
        let age = f32((head_idx - sec_idx + 120) % 120) / 120.0;
        let fade = mix(1.0, 0.24, age);

        // Persistent Short-Term LUFS angular sector wedge
        if (r_n <= st_norm && st_norm > 0.03 && r_n > 0.08) {
            let s_c = loudness_color(r_n);
            col = mix(col, s_c * (0.48 + 0.65 * fade), 0.78);
        }

        // Subtle radial spokes every 30 deg (12 clock divisions)
        let sp = abs(fract(ang_cw * 12.0 + 0.5) - 0.5);
        if (sp * TWO_PI * r < 1.3 && r > 18.0) {
            col += vec3<f32>(0.06, 0.11, 0.16);
        }

        // Concentric -36 to +9 LU rings (5 rings: -36, -24, -14 target, -9, 0/+9)
        let d_r1 = abs(r_n - 0.22);
        let d_r2 = abs(r_n - 0.44);
        let d_target = abs(r_n - 0.62); // -14 LUFS target reference ring
        let d_r4 = abs(r_n - 0.80);
        if (d_r1 < 0.006 || d_r2 < 0.006 || d_r4 < 0.006) {
            col += vec3<f32>(0.10, 0.18, 0.26);
        }
        if (d_target < 0.012) {
            col = mix(col, emerald_cyan * 1.25, smoothstep(0.012, 0.002, d_target));
        }

        // Clockwise glowing sweep arm
        let sweep_ang = (f32(head_idx) / 120.0);
        var d_sw = abs(ang_cw - sweep_ang);
        d_sw = min(d_sw, 1.0 - d_sw);
        if (d_sw * TWO_PI * r < 2.6 && r > 16.0) {
            col = mix(col, vec3<f32>(1.15, 1.22, 1.20), 0.92);
        } else if (d_sw < 0.045 && ang_cw < sweep_ang + 0.002) {
            col += emerald_cyan * (1.0 - d_sw / 0.045) * 0.22;
        }

        // Inner center hub dot
        if (r < 22.0) {
            col = vec3<f32>(0.016, 0.026, 0.040);
            if (r > 19.0) { col = emerald_cyan * 0.85; }
        }
        if (r > r_disc - 2.5) {
            col = vec3<f32>(0.18, 0.28, 0.36);
        }
    }

    // 120 outer radial Momentary Loudness LED segments encircling radar
    if (r >= r_led_in && r <= r_led_out) {
        let seg_frac = fract(ang_cw * 120.0);
        if (seg_frac > 0.18 && seg_frac < 0.82) {
            let seg_pos = f32(sec_idx) / 120.0;
            let led_on = seg_pos <= max(latest_mom, mom_norm * 0.0);
            if (led_on) {
                let lc = loudness_color(seg_pos);
                col = lc * 1.18;
            } else {
                col = vec3<f32>(0.04, 0.06, 0.09);
            }
        }
    }

    // ------------------------------------------------------------------------
    // Center-Right: Live 32-Band K-Weighted Vertical Mastering RTA [x: 546..982]
    // ------------------------------------------------------------------------
    if (px >= 534.0 && px < 996.0 && py >= 26.0 && py < 486.0) {
        col = panel_bg;
        if (px < 536.0 || px >= 994.0 || py < 28.0 || py >= 484.0) {
            col = vec3<f32>(0.16, 0.26, 0.34);
        }
        col = mix(col, ink, draw_label4(px, py, 554.0, 40.0, 2.1, 75u, 45u, 87u, 84u)); // K-WT
        col = mix(col, emerald_cyan, draw_label4(px, py, 616.0, 40.0, 2.1, 82u, 84u, 65u, 32u)); // RTA
        col = mix(col, ink * 0.85, draw_label4(px, py, 892.0, 40.0, 2.0, 51u, 50u, 66u, 32u)); // 32B

        let rx0 = 552.0;
        let rx1 = 978.0;
        let ry0 = 76.0;
        let ry1 = 448.0;
        if (px >= rx0 && px < rx1 && py >= ry0 && py < ry1) {
            let u = (px - rx0) / (rx1 - rx0);
            let y_n = 1.0 - (py - ry0) / (ry1 - ry0);
            // Subtle dB horizontal grid lines
            if (abs(fract(y_n * 6.0) - 0.5) > 0.482) {
                col += vec3<f32>(0.06, 0.10, 0.14);
            }
            let b_idx = i32(clamp(floor(u * 32.0), 0.0, 31.0));
            let in_bar = fract(u * 32.0);
            if (in_bar > 0.12 && in_bar < 0.88) {
                let d = rta_32[b_idx];
                let lv = safe01(d.x);
                let pk = safe01(d.y);
                let seg = fract(y_n * 24.0);
                if (seg > 0.16 && y_n <= lv) {
                    let bc = loudness_color(clamp(y_n * 0.92 + 0.08, 0.0, 1.0));
                    col = bc * 1.12;
                } else if (seg > 0.16) {
                    col += vec3<f32>(0.015, 0.025, 0.036);
                }
                if (abs(y_n - pk) < 0.018 && pk > 0.04) {
                    col = vec3<f32>(1.15, 1.18, 1.12);
                }
            }
        }
        // Bottom Hz markers
        col = mix(col, ink * 0.75, draw_label4(px, py, 552.0, 458.0, 1.8, 50u, 48u, 72u, 122u)); // 20Hz
        col = mix(col, ink * 0.75, draw_label4(px, py, 740.0, 458.0, 1.8, 49u, 107u, 72u, 122u)); // 1kHz
        col = mix(col, ink * 0.75, draw_label4(px, py, 922.0, 458.0, 1.8, 50u, 48u, 107u, 32u));  // 20k
    }

    // ------------------------------------------------------------------------
    // Right Column: Tabular-Nums BS.1770-4 Readouts [x: 1012..1254]
    // ------------------------------------------------------------------------
    if (px >= 1012.0 && px < 1254.0 && py >= 26.0 && py < 486.0) {
        col = panel_bg;
        if (px < 1014.0 || px >= 1252.0 || py < 28.0 || py >= 484.0) {
            col = vec3<f32>(0.16, 0.26, 0.34);
        }
        // Card 1: INTEGRATED LUFS
        col = mix(col, ink * 0.85, draw_label4(px, py, 1030.0, 42.0, 2.0, 73u, 78u, 84u, 32u)); // INT
        col = mix(col, emerald_cyan, draw_label4(px, py, 1094.0, 42.0, 2.0, 76u, 85u, 70u, 83u)); // LUFS
        col = mix(col, vec3<f32>(1.05, 1.15, 1.12), draw_packed8(px, py, 1030.0, 70.0, 3.1, u_w10.label_a));

        // Card 2: SHORT-TERM LUFS
        col = mix(col, ink * 0.85, draw_label4(px, py, 1030.0, 146.0, 2.0, 83u, 45u, 84u, 32u)); // S-T
        col = mix(col, amber, draw_label4(px, py, 1094.0, 146.0, 2.0, 76u, 85u, 70u, 83u)); // LUFS
        col = mix(col, amber * 1.18, draw_packed8(px, py, 1030.0, 174.0, 3.1, u_w10.label_b));

        // Card 3: LRA (LU)
        col = mix(col, ink * 0.85, draw_label4(px, py, 1030.0, 250.0, 2.0, 76u, 82u, 65u, 32u)); // LRA
        col = mix(col, cobalt * 1.35, draw_label4(px, py, 1094.0, 250.0, 2.0, 40u, 76u, 85u, 41u)); // (LU)
        col = mix(col, cobalt * 1.38, draw_packed8(px, py, 1030.0, 278.0, 3.1, u_w10.label_c));

        // Card 4: TRUE PEAK dBFS
        col = mix(col, ink * 0.85, draw_label4(px, py, 1030.0, 354.0, 2.0, 84u, 80u, 32u, 100u)); // TP d
        col = mix(col, ruby * 1.1, draw_label4(px, py, 1078.0, 354.0, 2.0, 66u, 70u, 83u, 32u)); // BFS
        col = mix(col, ink * 1.12, draw_packed8(px, py, 1030.0, 382.0, 3.1, u_w10.label_d));

        // True Peak bar indicator
        let tp_db = clamp(u_w10.aux_a.x, -48.0, 3.0);
        let tp_n = clamp((tp_db + 48.0) / 51.0, 0.0, 1.0);
        if (px >= 1030.0 && px < 1236.0 && py >= 432.0 && py < 452.0) {
            let mu = (px - 1030.0) / 206.0;
            if (mu <= tp_n) {
                col = select(select(emerald_cyan, amber, mu > 0.72), ruby * 1.25, mu > 0.90);
            } else {
                col = vec3<f32>(0.05, 0.08, 0.12);
            }
        }
        col = mix(col, ink * 0.75, draw_label4(px, py, 1030.0, 458.0, 1.7, 45u, 49u, 52u, 76u)); // -14L
        col = mix(col, ruby, draw_label4(px, py, 1188.0, 458.0, 1.7, 48u, 100u, 66u, 32u));       // 0dB
    }

    if (px < 2.0 || px >= w - 2.0 || py < 2.0 || py >= h - 2.0) {
        col = vec3<f32>(0.16, 0.28, 0.34);
    }

    col = apply_cohort_b_optics(col, gid, dims, u_w10.tuning, true, 1);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
