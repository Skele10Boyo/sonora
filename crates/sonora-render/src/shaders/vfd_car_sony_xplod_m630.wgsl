// 2002 Sony Xplod CDX-M630 High-Contrast Crimson & Ice-Blue FL Spectrum Deck
// Output: 1024x256 Rgba16Float
// 14-band ice-cyan (#3ad4ff) & blazing Xplod-crimson (#ff2238) spectrum analyzer,
// stepped peak-hold crowns, EQ7 7-band curve preview, and DSO · MBP stage icons.

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CarWave06VfdUniform {
    levels_32: array<vec4<f32>, 8>,
    peaks_32: array<vec4<f32>, 8>,
    eq_curve_32: array<vec4<f32>, 8>,
    eq_nodes_16: array<vec4<f32>, 4>,
    status_a: vec4<f32>, // [mbp_on, dbfb_gain_norm, dso_on, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_meter, r_meter]
    anim: vec4<f32>,     // [anim_time_sec, beat_phase, transient_env, stereo_width]
    stage_ta: vec4<f32>,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w6: CarWave06VfdUniform;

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

fn read16(arr: array<vec4<f32>, 4>, i: i32) -> f32 {
    let idx = clamp(i, 0, 15);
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
        case 55u: { return 0x7249u; } // 7
        case 66u: { return 0x6BAEu; } // B
        case 68u: { return 0x6B6Eu; } // D
        case 69u: { return 0x79A7u; } // E
        case 76u: { return 0x4927u; } // L
        case 77u: { return 0x5FEDu; } // M
        case 79u: { return 0x7B6Fu; } // O
        case 80u: { return 0x6BA4u; } // P
        case 81u: { return 0x7B79u; } // Q
        case 83u: { return 0x79CFu; } // S
        case 88u: { return 0x5AADu; } // X
        case 183u: { return 0x0080u; } // ·
        default: { return 0u; }
    }
}

fn dot3x5(code: u32, cx: i32, cy: i32) -> f32 {
    if (cx < 0 || cx > 2 || cy < 0 || cy > 4) { return 0.0; }
    let shift = u32((4 - cy) * 3 + (2 - cx));
    return select(0.0, 1.0, ((glyph3x5(code) >> shift) & 1u) == 1u);
}

fn text_char(kind: i32, ci: i32) -> u32 {
    switch (kind) {
        case 0: { // "XPLOD"
            switch (ci) {
                case 0: { return 88u; } case 1: { return 80u; } case 2: { return 76u; }
                case 3: { return 79u; } case 4: { return 68u; } default: { return 0u; }
            }
        }
        case 1: { // "EQ7"
            switch (ci) { case 0: { return 69u; } case 1: { return 81u; } case 2: { return 55u; } default: { return 0u; } }
        }
        case 2: { // "DSO"
            switch (ci) { case 0: { return 68u; } case 1: { return 83u; } case 2: { return 79u; } default: { return 0u; } }
        }
        case 3: { // "MBP"
            switch (ci) { case 0: { return 77u; } case 1: { return 66u; } case 2: { return 80u; } default: { return 0u; } }
        }
        default: { return 0u; }
    }
}

fn draw_word(px: f32, py: f32, x0: f32, y0: f32, sc: f32, kind: i32, len_c: i32) -> f32 {
    let lx = px - x0;
    let ly = py - y0;
    let cw = 4.0 * sc;
    if (lx < 0.0 || ly < 0.0 || ly >= 5.0 * sc || lx >= f32(len_c) * cw) { return 0.0; }
    let ci = i32(floor(lx / cw));
    return dot3x5(text_char(kind, ci), i32(floor((lx - f32(ci) * cw) / sc)), i32(floor(ly / sc)));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1024.0, _fh / 256.0);
    let px = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 512.0;
    let py = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 128.0;
    if (px < 0.0 || px >= 1024.0 || py < 0.0 || py >= 256.0) {
        let _mg = select(1.0, 0.92, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.003, 0.006, 0.009) * _mg, 1.0));
        return;
    }

    let bg = vec3<f32>(0.0018, 0.0024, 0.0052);
    let mesh_mask = select(0.84, 1.0, (gid.x % 3u) != 0u && (gid.y % 3u) != 0u);
    let ice_blue = vec3<f32>(0.227, 0.831, 1.000); // #3ad4ff
    let crimson = vec3<f32>(1.000, 0.133, 0.220);  // #ff2238
    let ice_hot = vec3<f32>(0.680, 0.940, 1.000);

    var col = bg;

    // Swept Sony Xplod angled horizon dividers
    if (abs(py - 28.0) < 1.3 && px >= 20.0 && px <= 1004.0) {
        col = max(col, crimson * 0.55);
    }
    if (abs(py - 228.0) < 1.3 && px >= 20.0 && px <= 1004.0) {
        col = max(col, ice_blue * 0.45);
    }

    // Diagonal animated sweep flare accent
    let pulse = u_audio.tempo_and_pulse.y;
    let sweep_x = 120.0 + fract(u_w6.anim.x * 0.18 + pulse * 0.15) * 800.0;
    let diag = abs((px - sweep_x) + (py - 128.0) * 0.42);
    if (diag < 6.0 && py > 30.0 && py < 226.0 && px < 690.0) {
        col += ice_blue * exp(-diag * diag * 0.16) * 0.08 * smoothstep(0.002, 0.025, u_w6.status_b.z + u_w6.status_b.w);
    }

    // 14-band wide segmented ice-cyan & blazing Xplod-crimson real-time spectrum analyzer
    let spec_x0 = 26.0;
    let col_pitch = 46.5;
    let col_w = 38.0;
    let bot_y = 216.0;
    let top_y = 42.0;
    let bar_h = bot_y - top_y;
    let segs = 18;
    let seg_pitch = bar_h / f32(segs);

    for (var b = 0; b < 14; b = b + 1) {
        let bx0 = spec_x0 + f32(b) * col_pitch;
        let bx1 = bx0 + col_w;
        if (px >= bx0 && px <= bx1 && py >= top_y && py <= bot_y) {
            let sy = bot_y - py;
            let si = i32(floor(sy / seg_pitch));
            let frac = fract(sy / seg_pitch);
            let in_gap = frac < 0.22;
            let lv = read32(u_w6.levels_32, b);
            let pk = read32(u_w6.peaks_32, b);
            let lit_n = select(0, i32(ceil(clamp(lv, 0.0, 1.0) * f32(segs))), lv > 0.002);
            let pk_i = select(-1, clamp(i32(floor(clamp(pk, 0.0, 1.0) * f32(segs))) - 1, 0, segs - 1), pk > 0.004);
            if (!in_gap && si >= 0 && si < segs) {
                let is_upper = si >= 11;
                if (si < lit_n) {
                    let shade = f32(si) / f32(segs);
                    let c_bar = select(mix(ice_blue, ice_hot, shade * 0.35) * 1.65, crimson * 1.72, is_upper);
                    col = max(col, c_bar * mesh_mask);
                } else if (pk_i >= 0 && si == pk_i) {
                    // Stepped crimson peak-hold crown
                    col = max(col, crimson * 2.05 * mesh_mask);
                } else {
                    col = max(col, select(ice_blue, crimson, is_upper) * 0.055 * mesh_mask);
                }
            }
        }
    }

    // Framed right-hand EQ7 7-band curve preview
    let ex0 = 702.0;
    let ew = 294.0;
    let etop = 82.0;
    let ebot = 212.0;
    let emid = (etop + ebot) * 0.5;

    let on_box_h = (abs(py - etop) < 1.5 || abs(py - ebot) < 1.5) && px >= ex0 && px <= ex0 + ew;
    let on_box_v = (abs(px - ex0) < 1.5 || abs(px - (ex0 + ew)) < 1.5) && py >= etop && py <= ebot;
    if (on_box_h || on_box_v) {
        col = max(col, crimson * 1.65 * mesh_mask);
    }

    if (px >= ex0 + 2.0 && px <= ex0 + ew - 2.0 && py >= etop + 2.0 && py <= ebot - 2.0) {
        if (abs(py - emid) < 1.2 && (gid.x & 7u) < 4u) {
            col = max(col, ice_blue * 0.42);
        }
        let u_e = (px - ex0) / ew;
        let cf = u_e * 31.0;
        let ci0 = i32(floor(cf));
        let ci1 = min(ci0 + 1, 31);
        let eq_v = mix(read32(u_w6.eq_curve_32, ci0), read32(u_w6.eq_curve_32, ci1), fract(cf));
        let curve_y = emid - eq_v * 52.0;
        let dy_c = abs(py - curve_y);
        if (dy_c < 5.5) {
            col = max(col, ice_blue * exp(-dy_c * dy_c * 0.28) * 1.85);
        }
        for (var k = 0; k < 7; k = k + 1) {
            let kx = ex0 + 22.0 + f32(k) * 41.5;
            let ky = emid - read16(u_w6.eq_nodes_16, k) * 52.0;
            if (abs(px - kx) < 1.4 && py >= etop + 6.0 && py <= ebot - 6.0) {
                col = max(col, ice_blue * 0.22);
            }
            if (abs(px - kx) < 9.0 && abs(py - ky) < 4.8) {
                col = max(col, crimson * 1.95 * mesh_mask);
            }
        }
    }

    // DSO & MBP stage icon badges + XPLOD wordmark
    let dso_on = u_w6.status_a.z > 0.5;
    let mbp_on = u_w6.status_a.x > 0.5;
    if (draw_word(px, py, 704.0, 44.0, 3.4, 0, 5) > 0.5) {
        col = max(col, crimson * 1.85);
    }
    if (draw_word(px, py, 804.0, 44.0, 3.4, 1, 3) > 0.5) {
        col = max(col, ice_blue * 1.85);
    }
    if (draw_word(px, py, 876.0, 46.0, 2.8, 2, 3) > 0.5) {
        col = max(col, select(ice_blue * 0.25, ice_hot * 1.95, dso_on));
    }
    if (draw_word(px, py, 944.0, 46.0, 2.8, 3, 3) > 0.5) {
        col = max(col, select(crimson * 0.25, crimson * 2.05, mbp_on));
    }
    // Acoustic cabin reticle icon cleanly positioned between DSO and MBP
    let r_dx = px - 926.0;
    let r_dy = py - 54.0;
    let r_d = sqrt(r_dx * r_dx + r_dy * r_dy);
    if (abs(r_d - 7.0) < 1.3 && (mbp_on || dso_on)) {
        col = max(col, crimson * 1.85);
    }
    if (r_d < 2.6 && mbp_on) {
        col = max(col, ice_blue * 2.05);
    }

    // Lower stereo L/R fluorescent bar
    let l_lv = clamp(u_w6.status_b.z, 0.0, 1.0);
    let r_lv = clamp(u_w6.status_b.w, 0.0, 1.0);
    if (py >= 235.0 && py <= 246.0 && px >= 26.0 && px <= 996.0) {
        let m_u = (px - 26.0) / 970.0;
        let on_seg = fract((px - 26.0) / 14.0) > 0.22;
        if (on_seg && py <= 239.5) {
            let c_l = select(ice_blue, crimson, m_u > 0.78);
            col = max(col, select(c_l * 0.06, c_l * 2.15, l_lv > 0.004 && m_u <= l_lv));
        }
        if (on_seg && py >= 242.0) {
            let c_r = select(ice_blue, crimson, m_u > 0.78);
            col = max(col, select(c_r * 0.06, c_r * 2.15, r_lv > 0.004 && m_u <= r_lv));
        }
    }

    col = apply_cohort_b_optics(col, gid, dims, u_w6.tuning, false, 0);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
