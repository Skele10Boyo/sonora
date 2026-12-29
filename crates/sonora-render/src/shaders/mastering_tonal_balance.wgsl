// Mastering Tonal Balance Target Reference Console (1280x512 Rgba16Float)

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
    params_a: vec4<f32>, // [profile_idx (0/1/2), crest_db, lufs_short, lufs_int]
    params_b: vec4<f32>, // [time_sec, dsp_bypass, transient_env, peak_hold_on]
    aux_a: vec4<f32>,    // [reg_bar_0, reg_bar_1, reg_bar_2, reg_bar_3] (0..1)
    aux_b: vec4<f32>,    // [win_lo_0, win_lo_1, win_lo_2, win_lo_3]    (0..1)
    aux_c: vec4<f32>,    // [win_hi_0, win_hi_1, win_hi_2, win_hi_3]    (0..1)
    label_a: vec4<u32>,  // Profile name (MODERN / ACOUSTIC / CLUB)
    label_b: vec4<u32>,  // CREST readout
    label_c: vec4<u32>,  // LUFS readout,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w9: Wave09Uniform;
@group(1) @binding(2) var<storage, read> spec_64: array<vec2<f32>>; // 64 bands: [cur_01, peak_hold_01]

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
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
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

fn pick_f32_4(v: vec4<f32>, idx: i32) -> f32 {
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

// Catmull-Rom interpolation across 64 fine spectrum bands
fn sample_spline(u: f32, is_peak: bool) -> f32 {
    let pos = clamp(u, 0.0, 1.0) * 63.0;
    let i1 = i32(floor(pos));
    let t = pos - f32(i1);
    let i0 = max(i1 - 1, 0);
    let i2 = min(i1 + 1, 63);
    let i3 = min(i1 + 2, 63);

    let p0 = safe01(select(spec_64[i0].x, spec_64[i0].y, is_peak));
    let p1 = safe01(select(spec_64[i1].x, spec_64[i1].y, is_peak));
    let p2 = safe01(select(spec_64[i2].x, spec_64[i2].y, is_peak));
    let p3 = safe01(select(spec_64[i3].x, spec_64[i3].y, is_peak));

    let t2 = t * t;
    let t3 = t2 * t;
    let val = 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
    );
    return clamp(val, 0.0, 1.0);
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

    let bg = vec3<f32>(0.012, 0.016, 0.024);
    let bar_bg = vec3<f32>(0.020, 0.027, 0.038);
    let teal = vec3<f32>(0.12, 0.90, 0.68);
    let cyan = vec3<f32>(0.24, 0.96, 0.88);
    let coral = vec3<f32>(1.00, 0.42, 0.24);
    let amber = vec3<f32>(1.00, 0.80, 0.24);
    let ink = vec3<f32>(0.82, 0.89, 0.96);

    // Main plot window [x: 42..1116, y: 58..454] + Right Crest Meter [1134..1258]
    let p_x0 = 42.0;
    let p_x1 = 1116.0;
    let p_y0 = 58.0;
    let p_y1 = 454.0;
    let p_w = p_x1 - p_x0;
    let p_h = p_y1 - p_y0;

    var col = bg;

    // Header & footer strips
    if (py < p_y0 || py >= p_y1) { col = bar_bg; }
    if (abs(py - p_y0) < 1.5 || abs(py - p_y1) < 1.5) { col = teal * 0.62; }

    let l_prof = draw_label4(px, py, 32.0, 20.0, 2.2, 84u, 65u, 82u, 71u); // TARG
    let v_prof = draw_packed8(px, py, 108.0, 20.0, 2.4, u_w9.label_a);
    col = mix(col, ink, l_prof);
    col = mix(col, teal * 1.25, v_prof);

    let l_lufs = draw_label4(px, py, 780.0, 20.0, 2.2, 76u, 85u, 70u, 83u); // LUFS
    let v_lufs = draw_packed8(px, py, 854.0, 20.0, 2.4, u_w9.label_c);
    col = mix(col, ink, l_lufs);
    col = mix(col, cyan * 1.2, v_lufs);

    let l_cr = draw_label4(px, py, 1054.0, 20.0, 2.2, 67u, 82u, 69u, 83u); // CRES
    let v_cr = draw_packed8(px, py, 1130.0, 20.0, 2.4, u_w9.label_b);
    col = mix(col, ink, l_cr);
    col = mix(col, amber * 1.2, v_cr);

    // 4 regional frequency band labels along footer (log breakpoints: 20, 250, 2k, 8k, 20k)
    col = mix(col, ink * 0.90, draw_label4(px, py, 180.0, 474.0, 2.2, 76u, 79u, 87u, 32u));   // LOW
    col = mix(col, ink * 0.90, draw_label4(px, py, 480.0, 474.0, 2.2, 76u, 45u, 77u, 68u));   // L-MD
    col = mix(col, ink * 0.90, draw_label4(px, py, 780.0, 474.0, 2.2, 72u, 45u, 77u, 68u));   // H-MD
    col = mix(col, ink * 0.90, draw_label4(px, py, 985.0, 474.0, 2.2, 72u, 73u, 71u, 72u));   // HIGH

    // Main Target Corridor + Fine Spline Plot
    if (px >= p_x0 && px < p_x1 && py >= p_y0 && py < p_y1) {
        let u = (px - p_x0) / p_w;
        let v = (py - p_y0) / p_h;
        let y_amp = 1.0 - v;

        // Subtle horizontal dB grid
        let gy = abs(fract(v * 8.0) - 0.5);
        if (gy > 0.484) { col += vec3<f32>(0.055, 0.082, 0.112); }

        // Exact log-frequency region boundaries on 20 Hz .. 20 kHz:
        // log(250/20)/log(1000) = 0.3656, log(2000/20)/log(1000) = 0.6667, log(8000/20)/log(1000) = 0.8675
        var reg = 0;
        var reg_u0 = 0.0;
        var reg_u1 = 0.366;
        if (u >= 0.366 && u < 0.667) {
            reg = 1; reg_u0 = 0.366; reg_u1 = 0.667;
        } else if (u >= 0.667 && u < 0.868) {
            reg = 2; reg_u0 = 0.667; reg_u1 = 0.868;
        } else if (u >= 0.868) {
            reg = 3; reg_u0 = 0.868; reg_u1 = 1.0;
        }

        // Divider columns
        if (abs(u - 0.366) < 0.0018 || abs(u - 0.667) < 0.0018 || abs(u - 0.868) < 0.0018) {
            col += vec3<f32>(0.10, 0.16, 0.22);
        }

        let bar_v = safe01(pick_f32_4(u_w9.aux_a, reg));
        let win_lo = safe01(pick_f32_4(u_w9.aux_b, reg));
        let win_hi = safe01(pick_f32_4(u_w9.aux_c, reg));
        let in_box_x = (u > reg_u0 + 0.014) && (u < reg_u1 - 0.014);

        // Translucent emerald-teal target corridor window
        if (in_box_x && y_amp >= win_lo && y_amp <= win_hi) {
            col = mix(col, teal, 0.24);
            if (abs(y_amp - win_lo) < 0.008 || abs(y_amp - win_hi) < 0.008 || abs(u - (reg_u0 + 0.014)) < 0.0022 || abs(u - (reg_u1 - 0.014)) < 0.0022) {
                col = mix(col, teal * 1.15, 0.85);
            }
        }

        // Horizontal 3-second integrated white balance indicator bar
        if (in_box_x && abs(y_amp - bar_v) < 0.014) {
            let inside = bar_v >= win_lo && bar_v <= win_hi;
            let bar_col = select(coral * 1.25, mix(vec3<f32>(1.05, 1.08, 1.12), cyan * 1.20, 0.42), inside);
            col = mix(col, bar_col, smoothstep(0.014, 0.003, abs(y_amp - bar_v)));
        }

        // Continuous white 64-band fine spectrum Catmull-Rom spline + peak hairline
        let s_cur = sample_spline(u, false);
        let s_pk = sample_spline(u, true);

        if (y_amp <= s_cur) {
            col += vec3<f32>(0.03, 0.14, 0.18) * (y_amp / max(s_cur, 0.02));
        }
        let d_pk = abs(y_amp - s_pk);
        if (u_w9.params_b.w > 0.5 && d_pk < 0.009) {
            col = mix(col, amber * 1.10, smoothstep(0.009, 0.002, d_pk) * 0.82);
        }
        let d_cur = abs(y_amp - s_cur);
        if (d_cur < 0.012) {
            col = mix(col, vec3<f32>(1.18, 1.22, 1.25), smoothstep(0.012, 0.0022, d_cur));
        }
    }

    // Right-hand Crest Factor Dynamic Range Meter [x: 1144..1248, y: 74..438]
    if (px >= 1144.0 && px < 1248.0 && py >= 74.0 && py < 438.0) {
        col = vec3<f32>(0.016, 0.024, 0.034);
        if (px < 1146.0 || px >= 1246.0 || py < 76.0 || py >= 436.0) {
            col = teal * 0.55;
        }
        let y_n = 1.0 - (py - 88.0) / 336.0;
        let crest_n = clamp((u_w9.params_a.y - 2.0) / 20.0, 0.04, 0.98);
        if (px >= 1168.0 && px < 1224.0 && y_n >= 0.0 && y_n <= 1.0) {
            let brick = fract(y_n * 24.0);
            if (brick > 0.16 && y_n <= crest_n) {
                let c_m = select(select(coral, teal, y_n > 0.25), cyan, y_n > 0.72);
                col = c_m * 1.18;
            } else if (brick > 0.16) {
                col = vec3<f32>(0.05, 0.08, 0.11);
            }
        }
    }

    if (px < 2.0 || px >= w - 2.0 || py < 2.0 || py >= h - 2.0) {
        col = vec3<f32>(0.16, 0.26, 0.30);
    }

    col = apply_cohort_b_optics(col, gid, dims, u_w9.tuning, true, 0);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
