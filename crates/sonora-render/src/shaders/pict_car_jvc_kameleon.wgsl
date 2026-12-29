// JVC KD-SHX700 "El Kameleon" 256-Color PICT Full-Color OEL/TFT Spectrum
// Target: 1024x256 Rgba16Float (256x64 RGB micro-pixel matrix, 4x4 texels per cell)
// Pure stealth-black background emerging through smoked glass:
// - 16-band prismatic gradient spectrum analyzer (sapphire -> emerald -> amber -> ruby)
// - Mirrored vertical reflection bars below sapphire horizon
// - CC CONVERTER · BBE DIGITAL · 7-BAND iEQ overlay & spline curve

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
    status_a: vec4<f32>, // [bbe_on, dbfb_gain_norm, ieq_on, venue_code]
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
        case 55u: { return 0x7292u; } // 7
        case 65u: { return 0x2BEDu; } // A
        case 66u: { return 0x6BAEu; } // B
        case 67u: { return 0x7927u; } // C
        case 68u: { return 0x6B6Eu; } // D
        case 69u: { return 0x79A7u; } // E
        case 71u: { return 0x796Fu; } // G
        case 73u: { return 0x7497u; } // I
        case 76u: { return 0x4927u; } // L
        case 78u: { return 0x6B6Du; } // N
        case 79u: { return 0x7B6Fu; } // O
        case 81u: { return 0x7B79u; } // Q
        case 82u: { return 0x6BADu; } // R
        case 84u: { return 0x7492u; } // T
        case 86u: { return 0x5B6Au; } // V
        case 105u: { return 0x2092u; } // i
        case 183u: { return 0x0080u; } // ·
        default: { return 0u; }
    }
}

fn read_dot3x5(code: u32, col_i: i32, row_i: i32) -> bool {
    if (col_i < 0 || col_i > 2 || row_i < 0 || row_i > 4) { return false; }
    let shift = u32((4 - row_i) * 3 + (2 - col_i));
    return ((glyph3x5(code) >> shift) & 1u) == 1u;
}

// "CC CONVERTER" at ox in [12..59], oy in [4..8]
fn draw_cc_converter(ox: i32, oy: i32) -> bool {
    let rx = ox - 12;
    let ry = oy - 4;
    if (rx < 0 || rx >= 48 || ry < 0 || ry > 4) { return false; }
    let ci = rx / 4;
    let cx = rx % 4;
    if (cx == 3) { return false; }
    var ch = 32u;
    switch (ci) {
        case 0: { ch = 67u; } // C
        case 1: { ch = 67u; } // C
        case 3: { ch = 67u; } // C
        case 4: { ch = 79u; } // O
        case 5: { ch = 78u; } // N
        case 6: { ch = 86u; } // V
        case 7: { ch = 69u; } // E
        case 8: { ch = 82u; } // R
        case 9: { ch = 84u; } // T
        case 10: { ch = 69u; } // E
        case 11: { ch = 82u; } // R
        default: {}
    }
    return read_dot3x5(ch, cx, ry);
}

// "BBE DIGITAL" at ox in [94..137], oy in [4..8]
fn draw_bbe_digital(ox: i32, oy: i32) -> bool {
    let rx = ox - 94;
    let ry = oy - 4;
    if (rx < 0 || rx >= 44 || ry < 0 || ry > 4) { return false; }
    let ci = rx / 4;
    let cx = rx % 4;
    if (cx == 3) { return false; }
    var ch = 32u;
    switch (ci) {
        case 0: { ch = 66u; } // B
        case 1: { ch = 66u; } // B
        case 2: { ch = 69u; } // E
        case 4: { ch = 68u; } // D
        case 5: { ch = 73u; } // I
        case 6: { ch = 71u; } // G
        case 7: { ch = 73u; } // I
        case 8: { ch = 84u; } // T
        case 9: { ch = 65u; } // A
        case 10: { ch = 76u; } // L
        default: {}
    }
    return read_dot3x5(ch, cx, ry);
}

// "7-BAND iEQ" at ox in [186..225], oy in [4..8]
fn draw_7band_ieq(ox: i32, oy: i32) -> bool {
    let rx = ox - 186;
    let ry = oy - 4;
    if (rx < 0 || rx >= 40 || ry < 0 || ry > 4) { return false; }
    let ci = rx / 4;
    let cx = rx % 4;
    if (cx == 3) { return false; }
    var ch = 32u;
    switch (ci) {
        case 0: { ch = 55u; } // 7
        case 1: { ch = 45u; } // -
        case 2: { ch = 66u; } // B
        case 3: { ch = 65u; } // A
        case 4: { ch = 78u; } // N
        case 5: { ch = 68u; } // D
        case 7: { ch = 105u; } // i
        case 8: { ch = 69u; } // E
        case 9: { ch = 81u; } // Q
        default: {}
    }
    return read_dot3x5(ch, cx, ry);
}

// Prismatic 256-color gradient: deep sapphire -> emerald -> golden-amber -> ruby crest
fn prismatic_color(band_t: f32, height_t: f32) -> vec3<f32> {
    let t = clamp(band_t * 0.68 + height_t * 0.36, 0.0, 1.0);
    let c_sapphire = vec3<f32>(0.09, 0.35, 1.05);
    let c_cyan_em = vec3<f32>(0.08, 0.92, 0.56);
    let c_amber = vec3<f32>(1.04, 0.72, 0.12);
    let c_ruby = vec3<f32>(1.08, 0.11, 0.27);
    if (t < 0.33) {
        return mix(c_sapphire, c_cyan_em, t / 0.33);
    } else if (t < 0.68) {
        return mix(c_cyan_em, c_amber, (t - 0.33) / 0.35);
    } else {
        return mix(c_amber, c_ruby, (t - 0.68) / 0.32);
    }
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

    // 256x64 RGB micro-pixel matrix (4x4 texels per cell with 1px dark micro-gutter)
    let ox = px / 4;
    let oy = py / 4;
    let _fx_oel = _fx_log * 0.25;
    let _fy_oel = _fy_log * 0.25;
    let _dd = length((fract(vec2<f32>(_fx_oel, _fy_oel)) - vec2<f32>(0.5)) * (_u_sc * 4.0)) - (_u_sc * 4.0) * 0.38;
    let is_gutter = _dd > 0.0;
    let cell_core = mix(0.26, 1.0, 1.0 - smoothstep(-0.60, 0.60, _dd));

    // Pure stealth-black background behind smoked borosilicate glass
    var col = vec3<f32>(0.0012, 0.0014, 0.0020);
    let _jvc_e = smoothstep(0.002, 0.025, u_w7.status_b.z + u_w7.status_b.w);
    let shimmer = 0.015 * _jvc_e * sin(f32(ox) * 0.08 + u_w7.anim.x * 1.4);

    // Subtle outer stealth border hairline
    if ((ox >= 6 && ox <= 249 && (oy == 11 || oy == 60))) {
        col += vec3<f32>(0.08, 0.22, 0.50) * cell_core;
    }

    // Top micro-pixel header badges
    let bbe_on = u_w7.status_a.x > 0.5;
    let ieq_on = u_w7.status_a.z > 0.5;
    if (draw_cc_converter(ox, oy)) {
        col = vec3<f32>(0.24, 0.68, 1.05) * cell_core * 1.25;
    }
    if (draw_bbe_digital(ox, oy)) {
        let bbe_col = select(vec3<f32>(0.34, 0.14, 0.16), vec3<f32>(1.18, 0.24, 0.28), bbe_on);
        col = bbe_col * cell_core * 1.35;
    }
    if (draw_7band_ieq(ox, oy)) {
        let ieq_col = select(vec3<f32>(0.18, 0.30, 0.26), vec3<f32>(0.22, 1.08, 0.68), ieq_on);
        col = ieq_col * cell_core * 1.30;
    }

    // Subtle separator dots between header badges
    if (oy == 6 && (ox == 76 || ox == 162)) {
        col = vec3<f32>(1.00, 0.72, 0.18) * cell_core;
    }

    // 16-band prismatic spectrum analyzer: ox in [16..239] (14 px pitch: 11 px bar + 3 px gap)
    if (ox >= 16 && ox < 240) {
        let rel_x = ox - 16;
        let band_i = rel_x / 14;
        let bx = rel_x % 14;
        let in_bar = bx < 11;
        let band_t = f32(band_i) / 15.0;
        let lv = clamp(read32(u_w7.levels_32, band_i), 0.0, 1.0);
        let pk = clamp(read32(u_w7.peaks_32, band_i), lv, 1.0);
        let main_rows = 32; // oy in [14..45], 0 = bottom (45), 31 = top (14)

        // Subtle dark phosphor reference grid behind active zone
        if (in_bar && oy >= 14 && oy <= 45) {
            let r_from_bot = 45 - oy;
            if ((r_from_bot % 2) == 0) {
                col = vec3<f32>(0.012, 0.016, 0.028) * cell_core;
            }
            let h_frac = (f32(r_from_bot) + 0.45) / f32(main_rows);
            let lit_row = i32(floor(lv * f32(main_rows) + 0.5));
            let pk_row = clamp(i32(floor(pk * f32(main_rows - 1) + 0.3)), 0, main_rows - 1);

            if (r_from_bot < lit_row) {
                let pcol = prismatic_color(band_t, h_frac);
                let seg_gap = select(1.0, 0.32, (r_from_bot % 2) == 1);
                let center_boost = 1.0 + 0.14 * (1.0 - abs(f32(bx) - 5.0) / 6.0);
                col = pcol * (1.12 + shimmer) * seg_gap * center_boost * cell_core;
            } else if (r_from_bot == pk_row && pk > 0.08) {
                let cap_col = mix(prismatic_color(band_t, 1.0), vec3<f32>(1.25, 0.96, 0.98), 0.35);
                col = cap_col * 1.35 * cell_core;
            }
        }

        // Sapphire reflection horizon line at oy == 46
        if (oy == 46) {
            let h_col = mix(vec3<f32>(0.12, 0.42, 1.02), vec3<f32>(1.00, 0.22, 0.36), band_t);
            col = h_col * 0.65 * cell_core;
        }

        // Mirrored reflection bars: oy in [47..58] (12 reflection rows)
        if (in_bar && oy >= 47 && oy <= 58) {
            let d_ref = oy - 47; // 0 closest to horizon
            let ref_h_frac = f32(d_ref) / 11.0;
            let max_ref_rows = i32(floor(lv * 11.5 + 0.4));
            let pk_ref_row = clamp(i32(floor(pk * 10.5)), 0, 11);
            let fade = pow(max(1.0 - ref_h_frac, 0.0), 1.55) * 0.40;
            if (d_ref <= max_ref_rows) {
                let rcol = prismatic_color(band_t, ref_h_frac * 0.45);
                col = rcol * fade * cell_core;
            } else if (d_ref == pk_ref_row && pk > 0.14) {
                col = vec3<f32>(1.05, 0.25, 0.40) * fade * 0.95 * cell_core;
            }
        }
    }

    // Continuous glowing 7-Band iEQ spline curve overlay across spectrum zone
    if (ox >= 16 && ox < 240 && oy >= 13 && oy <= 46) {
        let u_spec = f32(ox - 16) / 223.0;
        let eq_v = eval_eq_spline_norm(u_spec); // [-1..1]
        let eq_y = 29.5 - eq_v * 12.5;
        let dist_y = abs(f32(oy) - eq_y);
        if (dist_y < 1.35) {
            let glow = exp(-dist_y * dist_y * 2.1);
            let spline_col = mix(vec3<f32>(1.02, 0.88, 0.56), vec3<f32>(1.15, 1.18, 1.24), glow);
            col += spline_col * glow * 0.90 * cell_core;
        }
        // Subtle 0 dB hairline reference
        if (oy == 29 && (ox % 6) < 2) {
            col += vec3<f32>(0.10, 0.22, 0.42) * 0.55 * cell_core;
        }
    }

    // 7-Band iEQ anchor pips matching EQ7_KAMELEON_HZ log spacing
    for (var k = 0; k < 7; k = k + 1) {
        let u_k = f32(k) / 6.0;
        let px_k = 21 + i32(round(u_k * 213.0));
        let eq_k = read16(u_w7.eq_nodes_16, k);
        let py_k = clamp(i32(round(29.5 - eq_k * 12.5)), 14, 45);
        if (abs(ox - px_k) <= 1 && abs(oy - py_k) <= 1) {
            col = vec3<f32>(1.28, 0.82, 0.24) * cell_core;
        }
    }

    // Left/Right stealth level tick dots outside spectrum bars
    if (oy >= 14 && oy <= 45) {
        let l_rows = i32(floor(clamp(u_w7.status_b.z, 0.0, 1.0) * 31.0));
        let r_rows = i32(floor(clamp(u_w7.status_b.w, 0.0, 1.0) * 31.0));
        let rb = 45 - oy;
        if ((ox == 8 || ox == 9) && rb <= l_rows) {
            col = prismatic_color(0.08, f32(rb) / 31.0) * 0.95 * cell_core;
        }
        if ((ox == 246 || ox == 247) && rb <= r_rows) {
            col = prismatic_color(0.92, f32(rb) / 31.0) * 0.95 * cell_core;
        }
    }

    // Crimson bypass warning dot if DSP bypassed
    if (u_w7.status_b.y > 0.5 && ox >= 232 && ox <= 238 && oy >= 4 && oy <= 8) {
        col = vec3<f32>(1.05, 0.14, 0.18) * cell_core;
    }

    // Subtle RGB subpixel tint inside micro-cell for authentic 256-color OEL feel
    var sub_tint = vec3<f32>(1.0, 1.0, 1.0);
    if (!is_gutter) {
        let _sub_ph = gid.x % 3u;
        if (_sub_ph == 0u) {
            sub_tint = vec3<f32>(1.03, 0.98, 0.98);
        } else if (_sub_ph == 1u) {
            sub_tint = vec3<f32>(0.98, 1.03, 0.98);
        } else {
            sub_tint = vec3<f32>(0.98, 0.98, 1.03);
        }
    }

    let safe_col = clamp(max(col * sub_tint, vec3<f32>(0.0)), vec3<f32>(0.0), vec3<f32>(4.0));
    let opt_col = apply_cohort_b_optics(safe_col, gid, textureDimensions(t_out), u_w7.tuning, true, 0);
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(opt_col, 1.0));
}
