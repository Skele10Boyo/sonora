// Integer-Locked 256x64 Reference White/Ice-Cyan OEL 31-Band Mastering RTA Compute Shader
// Target: 1024x256 Rgba16Float (exact 4x4 texels per OEL pixel with 1px dark inter-pixel gutters)
// Unit: Pioneer DEX-P99RS Copper-Shielded Reference Master

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CarWave04OelUniform {
    levels_32: array<vec4<f32>, 8>,
    peaks_32: array<vec4<f32>, 8>,
    eq_curve_32: array<vec4<f32>, 8>,
    peq_12: array<vec4<f32>, 3>,
    status_a: vec4<f32>, // [dbfb_on, dbfb_gain_norm, surround_on, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_meter, r_meter]
    anim: vec4<f32>,     // [anim_time_sec, beat_phase, transient_env, stereo_width]
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_oel: CarWave04OelUniform;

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

fn glyph3x5(code: u32) -> u32 {
    switch (code) {
        case 38u:  { return 0x2AABu; } // &
        case 45u:  { return 0x01C0u; } // -
        case 46u:  { return 0x0002u; } // .
        case 47u:  { return 0x12A4u; } // /
        case 48u:  { return 0x7B6Fu; } // 0
        case 49u:  { return 0x2C97u; } // 1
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
        case 68u:  { return 0x6B6Eu; } // D
        case 69u:  { return 0x79A7u; } // E
        case 73u:  { return 0x7497u; } // I
        case 75u:  { return 0x5BADu; } // K
        case 76u:  { return 0x4927u; } // L
        case 78u:  { return 0x7B6Du; } // N
        case 79u:  { return 0x7B6Fu; } // O
        case 80u:  { return 0x6BA4u; } // P
        case 81u:  { return 0x7B79u; } // Q
        case 82u:  { return 0x6BADu; } // R
        case 84u:  { return 0x7492u; } // T
        case 85u:  { return 0x5B6Fu; } // U
        case 100u: { return 0x13EFu; } // d
        case 183u: { return 0x0080u; } // ·
        default:   { return 0u; }
    }
}

fn read_dot3x5(code: u32, col_i: i32, row_i: i32) -> bool {
    if (col_i < 0 || col_i > 2 || row_i < 0 || row_i > 4) { return false; }
    let bits = glyph3x5(code);
    let shift = u32((4 - row_i) * 3 + (2 - col_i));
    return ((bits >> shift) & 1u) == 1u;
}

// Left header: "AUTO TA & EQ · L/R INDEPENDENT" (30 chars at ox=4..123, oy=2..6)
fn draw_p99_header(ox: i32, oy: i32) -> bool {
    if (oy < 2 || oy > 6 || ox < 4 || ox >= 124) { return false; }
    let rel_x = ox - 4;
    let ci = rel_x / 4;
    let cx = rel_x % 4;
    if (cx == 3) { return false; }
    var ch = 32u;
    switch (ci) {
        case 0:  { ch = 65u; } // A
        case 1:  { ch = 85u; } // U
        case 2:  { ch = 84u; } // T
        case 3:  { ch = 79u; } // O
        case 4:  { ch = 32u; }
        case 5:  { ch = 84u; } // T
        case 6:  { ch = 65u; } // A
        case 7:  { ch = 32u; }
        case 8:  { ch = 38u; } // &
        case 9:  { ch = 32u; }
        case 10: { ch = 69u; } // E
        case 11: { ch = 81u; } // Q
        case 12: { ch = 32u; }
        case 13: { ch = 183u; } // ·
        case 14: { ch = 32u; }
        case 15: { ch = 76u; } // L
        case 16: { ch = 47u; } // /
        case 17: { ch = 82u; } // R
        case 18: { ch = 32u; }
        case 19: { ch = 73u; } // I
        case 20: { ch = 78u; } // N
        case 21: { ch = 68u; } // D
        case 22: { ch = 69u; } // E
        case 23: { ch = 80u; } // P
        case 24: { ch = 69u; } // E
        case 25: { ch = 78u; } // N
        case 26: { ch = 68u; } // D
        case 27: { ch = 69u; } // E
        case 28: { ch = 78u; } // N
        case 29: { ch = 84u; } // T
        default: {}
    }
    return read_dot3x5(ch, cx, oy - 2);
}

// Right header attenuator readout: "0.0 dB" (or "-X.X dB" when attenuated)
fn draw_p99_db(ox: i32, oy: i32) -> bool {
    if (oy < 2 || oy > 6 || ox < 224 || ox >= 252) { return false; }
    let rel_x = ox - 224;
    let ci = rel_x / 4;
    let cx = rel_x % 4;
    if (cx == 3) { return false; }
    // Reference unity at master_volume_norm in [0.72..0.82] prints " 0.0 dB"
    let vol = u_oel.status_b.x;
    var tenths = 0;
    if (vol < 0.72) {
        tenths = i32(round((0.72 - vol) * 400.0));
    } else if (vol > 0.82) {
        tenths = i32(round((vol - 0.82) * 300.0));
    }
    let tens = (tenths / 100) % 10;
    let ones = (tenths / 10) % 10;
    let frac = tenths % 10;
    var ch = 32u;
    switch (ci) {
        case 0: { ch = select(32u, 45u, vol < 0.72 && tenths > 0); }
        case 1: { ch = select(32u, 48u + u32(tens), tens > 0); }
        case 2: { ch = 48u + u32(ones); }
        case 3: { ch = 46u; }
        case 4: { ch = 48u + u32(frac); }
        case 5: { ch = 100u; }
        case 6: { ch = 66u; }
        default: {}
    }
    return read_dot3x5(ch, cx, oy - 2);
}

// Bottom compact frequency labels: "31 63 125 250 500 1K 2K 4K 8K 16K"
fn draw_p99_freq(ox: i32, oy: i32) -> bool {
    if (oy < 58 || oy > 62) { return false; }
    let ry = oy - 58;
    // Band x centers: band_i * 7 + 5..9 -> center x = 7 + i * 7
    if (ox >= 15 && ox < 23) {
        let ci = (ox - 15) / 4; let cx = (ox - 15) % 4;
        if (cx == 3) { return false; }
        let ch = select(49u, 51u, ci == 0); // 31
        return read_dot3x5(ch, cx, ry);
    }
    if (ox >= 36 && ox < 44) {
        let ci = (ox - 36) / 4; let cx = (ox - 36) % 4;
        if (cx == 3) { return false; }
        let ch = select(51u, 54u, ci == 0); // 63
        return read_dot3x5(ch, cx, ry);
    }
    if (ox >= 61 && ox < 73) {
        let ci = (ox - 61) / 4; let cx = (ox - 61) % 4;
        if (cx == 3) { return false; }
        var ch = 53u; switch (ci) { case 0: { ch = 49u; } case 1: { ch = 50u; } default: { ch = 53u; } } // 125
        return read_dot3x5(ch, cx, ry);
    }
    if (ox >= 92 && ox < 104) {
        let ci = (ox - 92) / 4; let cx = (ox - 92) % 4;
        if (cx == 3) { return false; }
        var ch = 48u; switch (ci) { case 0: { ch = 50u; } case 1: { ch = 53u; } default: { ch = 48u; } } // 250
        return read_dot3x5(ch, cx, ry);
    }
    if (ox >= 120 && ox < 128) {
        let ci = (ox - 120) / 4; let cx = (ox - 120) % 4;
        if (cx == 3) { return false; }
        let ch = select(75u, 49u, ci == 0); // 1K
        return read_dot3x5(ch, cx, ry);
    }
    if (ox >= 149 && ox < 157) {
        let ci = (ox - 149) / 4; let cx = (ox - 149) % 4;
        if (cx == 3) { return false; }
        let ch = select(75u, 50u, ci == 0); // 2K
        return read_dot3x5(ch, cx, ry);
    }
    if (ox >= 177 && ox < 185) {
        let ci = (ox - 177) / 4; let cx = (ox - 177) % 4;
        if (cx == 3) { return false; }
        let ch = select(75u, 52u, ci == 0); // 4K
        return read_dot3x5(ch, cx, ry);
    }
    if (ox >= 205 && ox < 217) {
        let ci = (ox - 205) / 4; let cx = (ox - 205) % 4;
        if (cx == 3) { return false; }
        var ch = 75u; switch (ci) { case 0: { ch = 49u; } case 1: { ch = 54u; } default: { ch = 75u; } } // 16K
        return read_dot3x5(ch, cx, ry);
    }
    return false;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    // Exact 4x4 texels per logical OEL pixel -> razor-sharp 256x64 matrix with 1px dark gutter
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
    let oel = vec2<i32>(i32(floor(fx_oel)), i32(floor(fy_oel)));
    let ox = oel.x;
    let oy = oel.y;
    let gutter = mix(0.04, 1.0, 1.0 - smoothstep(-0.60, 0.60, _oel_d));

    // Pure-white #f4f8ff & ice-cyan OEL mastering reference palette on pitch black
    let bg = vec3<f32>(0.0008, 0.0010, 0.0015);
    let oel_white = vec3<f32>(0.957, 0.973, 1.000);
    let ice_cyan = vec3<f32>(0.420, 0.880, 1.000);
    let warm_ref = vec3<f32>(1.000, 0.720, 0.240);

    var col = bg;

    // Header telemetry bar
    if (draw_p99_header(ox, oy)) {
        col = oel_white * 2.25;
    }
    if (draw_p99_db(ox, oy)) {
        col = ice_cyan * 2.35;
    }
    // Thin reference rule beneath header
    if (oy == 9 && ox >= 4 && ox <= 251) {
        col = ice_cyan * 0.45;
    }

    // Dotted horizontal dB reference graticule inside the 31-band RTA plot
    let rta_x0 = 5;
    let rta_top = 12;
    let rta_bot = 55;
    if (ox >= rta_x0 && ox <= 220 && oy >= rta_top && oy <= rta_bot) {
        if ((oy == 16 || oy == 26 || oy == 36 || oy == 46) && (ox % 4) == 0) {
            col = oel_white * 0.16;
        }
        if (oy == 34 && (ox % 2) == 0) {
            col = ice_cyan * 0.28; // 0 dB EQ reference line
        }

        // 31-band 1/3-octave RTA spectrum analyzer (5 OEL px wide + 2 px gap = 7 px pitch)
        let rel_x = ox - rta_x0;
        let band = rel_x / 7;
        let bx = rel_x % 7;
        if (band >= 0 && band < 31 && bx < 5) {
            let lv = clamp(read32(u_oel.levels_32, band), 0.0, 1.0);
            let pk = clamp(max(read32(u_oel.peaks_32, band), lv), lv, 1.0);
            let row_up = rta_bot - oy; // 0..43
            let max_r = 43;
            let bar_r = select(0, clamp(i32(round(lv * f32(max_r))), 1, max_r), lv > 0.004);
            let peak_r = select(-1, clamp(i32(round(pk * f32(max_r))), bar_r, max_r), pk > 0.004);

            if (peak_r >= 0 && row_up == peak_r) {
                col = select(ice_cyan * 2.55, warm_ref * 2.65, peak_r >= 37);
            } else if (row_up <= bar_r) {
                let is_gap = (row_up % 2) == 1;
                if (!is_gap) {
                    let bright = 1.85 + 0.55 * (f32(row_up) / f32(max_r));
                    col = oel_white * bright;
                }
            }
        }

        // Continuous 4-way crossover / EQ target curve overlaid in bright ice-cyan
        let u_x = f32(rel_x) / 215.0;
        let eq_val = read32(u_oel.eq_curve_32, i32(clamp(round(u_x * 31.0), 0.0, 31.0)));
        // 4-way SUB/LOW/MID/HIGH reference crossover scallops at u = 0.21, 0.45, 0.72
        let xover = 0.08 * (
            exp(-pow((u_x - 0.21) * 26.0, 2.0))
            + exp(-pow((u_x - 0.45) * 26.0, 2.0))
            + exp(-pow((u_x - 0.72) * 26.0, 2.0))
        );
        let curve_y = 34 - i32(round(eq_val * 14.0 - xover * 8.0));
        if (oy == clamp(curve_y, rta_top, rta_bot)) {
            col = ice_cyan * 2.85;
        }
    }

    // Bottom axis rule & frequency labels
    if (oy == 56 && ox >= rta_x0 && ox <= 220) {
        col = oel_white * 0.52;
    }
    if (draw_p99_freq(ox, oy)) {
        col = oel_white * 1.45;
    }

    // Right-side independent L / R vertical OEL level ladders
    if (oy >= rta_top && oy <= rta_bot) {
        let row_up = rta_bot - oy;
        let l_lv = clamp(u_oel.status_b.z, 0.0, 1.0);
        let r_lv = clamp(u_oel.status_b.w, 0.0, 1.0);
        let l_r = select(-1, i32(round(l_lv * 43.0)), l_lv > 0.004);
        let r_r = select(-1, i32(round(r_lv * 43.0)), r_lv > 0.004);
        let is_seg = (row_up % 2) == 0;
        if (is_seg && ox >= 230 && ox <= 237) {
            if (row_up <= l_r) {
                col = select(oel_white * 2.25, warm_ref * 2.65, row_up >= 36);
            } else {
                col = oel_white * 0.06;
            }
        }
        if (is_seg && ox >= 242 && ox <= 249) {
            if (row_up <= r_r) {
                col = select(ice_cyan * 2.25, warm_ref * 2.65, row_up >= 36);
            } else {
                col = ice_cyan * 0.06;
            }
        }
    }
    // "L" and "R" ladder labels at bottom right
    if (oy >= 58 && oy <= 62) {
        if (ox >= 232 && ox < 235 && read_dot3x5(76u, ox - 232, oy - 58)) {
            col = oel_white * 1.85;
        }
        if (ox >= 244 && ox < 247 && read_dot3x5(82u, ox - 244, oy - 58)) {
            col = ice_cyan * 1.85;
        }
    }

    // Thin vertical divider separating RTA plot from L/R meters
    if (ox == 225 && oy >= rta_top && oy <= rta_bot) {
        col = oel_white * 0.25;
    }

    let final_col = clamp(col * gutter, vec3<f32>(0.0), vec3<f32>(16.0));
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(final_col, gid, dims, u_oel.tuning, true), 1.0));
}
