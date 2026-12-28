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
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w6: CarWave06VfdUniform;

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

    let px = f32(gid.x);
    let py = f32(gid.y);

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
        col += ice_blue * exp(-diag * diag * 0.16) * 0.08;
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
            let lit_n = i32(ceil(clamp(lv, 0.04, 1.0) * f32(segs)));
            let pk_i = clamp(i32(floor(clamp(pk, 0.05, 1.0) * f32(segs))) - 1, 0, segs - 1);
            if (!in_gap && si >= 0 && si < segs) {
                let is_upper = si >= 11;
                if (si < lit_n) {
                    let shade = f32(si) / f32(segs);
                    let c_bar = select(mix(ice_blue, ice_hot, shade * 0.35) * 1.65, crimson * 1.72, is_upper);
                    col = max(col, c_bar * mesh_mask);
                } else if (si == pk_i) {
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
    let l_lv = clamp(u_w6.status_b.z, 0.05, 1.0);
    let r_lv = clamp(u_w6.status_b.w, 0.05, 1.0);
    if (py >= 235.0 && py <= 246.0 && px >= 26.0 && px <= 996.0) {
        let m_u = (px - 26.0) / 970.0;
        let on_seg = fract((px - 26.0) / 14.0) > 0.22;
        if (on_seg && py <= 239.5) {
            let c_l = select(ice_blue, crimson, m_u > 0.78);
            col = max(col, select(c_l * 0.06, c_l * 2.15, m_u <= l_lv));
        }
        if (on_seg && py >= 242.0) {
            let c_r = select(ice_blue, crimson, m_u > 0.78);
            col = max(col, select(c_r * 0.06, c_r * 2.15, m_u <= r_lv));
        }
    }

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0));
}
