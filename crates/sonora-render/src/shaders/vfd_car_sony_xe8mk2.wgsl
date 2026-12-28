// Sony XE-8MkII 1-DIN Digital Synthesized Split-Anode VFD Spectrum Equalizer
// Output: 1024x256 Rgba16Float
// Split-anode 8-band turquoise-cyan (#34f5c8) spectrum + wide coral-red (#ff4824) SUB energy column,
// 650ms floating peak-hold caps, 6% unlit anode mesh ghosts, horizontal tungsten filament wires,
// and glowing amber EQ curve target bars.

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
    status_a: vec4<f32>, // [dbfb_on, dbfb_gain_norm, surround_on, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_meter, r_meter]
    anim: vec4<f32>,     // [anim_time_sec, beat_phase, transient_env, stereo_width]
    stage_ta: vec4<f32>, // [extra_a, extra_b, eq_cursor_norm, mode_flags]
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

// Crisp 3x5 bitmap packed row-major: row 0 bits [14..12], row 4 bits [2..0]
fn glyph3x5(code: u32) -> u32 {
    switch (code) {
        case 45u: { return 0x01C0u; } // -
        case 48u: { return 0x7B6Fu; } // 0
        case 49u: { return 0x2497u; } // 1
        case 50u: { return 0x73E7u; } // 2
        case 51u: { return 0x73CFu; } // 3
        case 52u: { return 0x5BC9u; } // 4
        case 53u: { return 0x79CFu; } // 5
        case 54u: { return 0x79EFu; } // 6
        case 55u: { return 0x7249u; } // 7
        case 56u: { return 0x7BEFu; } // 8
        case 65u: { return 0x2BEDu; } // A
        case 66u: { return 0x6BAEu; } // B
        case 67u: { return 0x7927u; } // C
        case 68u: { return 0x6B6Eu; } // D
        case 69u: { return 0x79A7u; } // E
        case 70u: { return 0x79A4u; } // F
        case 74u: { return 0x126Du; } // J
        case 75u: { return 0x5AEDu; } // K
        case 76u: { return 0x4927u; } // L
        case 77u: { return 0x5FEDu; } // M
        case 79u: { return 0x7B6Fu; } // O
        case 80u: { return 0x6BA4u; } // P
        case 81u: { return 0x7B79u; } // Q
        case 82u: { return 0x6BADu; } // R
        case 83u: { return 0x79CFu; } // S
        case 84u: { return 0x7492u; } // T
        case 85u: { return 0x5B6Fu; } // U
        case 86u: { return 0x5B6Au; } // V
        case 87u: { return 0x5BFDu; } // W
        case 88u: { return 0x5AADu; } // X
        case 90u: { return 0x72A7u; } // Z
        case 46u: { return 0x0002u; } // .
        case 183u: { return 0x0080u; } // ·
        default: { return 0u; }
    }
}

fn dot3x5(code: u32, cx: i32, cy: i32) -> f32 {
    if (cx < 0 || cx > 2 || cy < 0 || cy > 4) { return 0.0; }
    let shift = u32((4 - cy) * 3 + (2 - cx));
    return select(0.0, 1.0, ((glyph3x5(code) >> shift) & 1u) == 1u);
}

fn label_char(kind: i32, ci: i32) -> u32 {
    switch (kind) {
        case 0: { // "SUB"
            switch (ci) { case 0: { return 83u; } case 1: { return 85u; } case 2: { return 66u; } default: { return 0u; } }
        }
        case 1: { // "63"
            switch (ci) { case 0: { return 54u; } case 1: { return 51u; } default: { return 0u; } }
        }
        case 2: { // "125"
            switch (ci) { case 0: { return 49u; } case 1: { return 50u; } case 2: { return 53u; } default: { return 0u; } }
        }
        case 3: { // "250"
            switch (ci) { case 0: { return 50u; } case 1: { return 53u; } case 2: { return 48u; } default: { return 0u; } }
        }
        case 4: { // "500"
            switch (ci) { case 0: { return 53u; } case 1: { return 48u; } case 2: { return 48u; } default: { return 0u; } }
        }
        case 5: { // "1K"
            switch (ci) { case 0: { return 49u; } case 1: { return 75u; } default: { return 0u; } }
        }
        case 6: { // "2.2K"
            switch (ci) { case 0: { return 50u; } case 1: { return 46u; } case 2: { return 50u; } case 3: { return 75u; } default: { return 0u; } }
        }
        case 7: { // "6K"
            switch (ci) { case 0: { return 54u; } case 1: { return 75u; } default: { return 0u; } }
        }
        case 8: { // "16K"
            switch (ci) { case 0: { return 49u; } case 1: { return 54u; } case 2: { return 75u; } default: { return 0u; } }
        }
        case 10: { // "VOCAL"
            switch (ci) {
                case 0: { return 86u; } case 1: { return 79u; } case 2: { return 67u; }
                case 3: { return 65u; } case 4: { return 76u; } default: { return 0u; }
            }
        }
        case 11: { // "JAZZ"
            switch (ci) {
                case 0: { return 74u; } case 1: { return 65u; } case 2: { return 90u; }
                case 3: { return 90u; } default: { return 0u; }
            }
        }
        case 12: { // "ROCK"
            switch (ci) {
                case 0: { return 82u; } case 1: { return 79u; } case 2: { return 67u; }
                case 3: { return 75u; } default: { return 0u; }
            }
        }
        case 13: { // "FLAT"
            switch (ci) {
                case 0: { return 70u; } case 1: { return 76u; } case 2: { return 65u; }
                case 3: { return 84u; } default: { return 0u; }
            }
        }
        case 14: { // "SUBWOOFER"
            switch (ci) {
                case 0: { return 83u; } case 1: { return 85u; } case 2: { return 66u; }
                case 3: { return 87u; } case 4: { return 79u; } case 5: { return 79u; }
                case 6: { return 70u; } case 7: { return 69u; } case 8: { return 82u; }
                default: { return 0u; }
            }
        }
        case 15: { // "DEFEAT"
            switch (ci) {
                case 0: { return 68u; } case 1: { return 69u; } case 2: { return 70u; }
                case 3: { return 69u; } case 4: { return 65u; } case 5: { return 84u; }
                default: { return 0u; }
            }
        }
        default: { return 0u; }
    }
}

fn draw_label(px: f32, py: f32, x0: f32, y0: f32, scale_px: f32, kind: i32, len_c: i32) -> f32 {
    let lx = px - x0;
    let ly = py - y0;
    let cw = 4.0 * scale_px;
    if (lx < 0.0 || ly < 0.0 || ly >= 5.0 * scale_px || lx >= f32(len_c) * cw) {
        return 0.0;
    }
    let ci = i32(floor(lx / cw));
    let sub_x = i32(floor((lx - f32(ci) * cw) / scale_px));
    let sub_y = i32(floor(ly / scale_px));
    return dot3x5(label_char(kind, ci), sub_x, sub_y);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let px = f32(gid.x);
    let py = f32(gid.y);

    // Smoked-glass VFD tube substrate + subtle anode mesh texture
    let bg = vec3<f32>(0.0020, 0.0046, 0.0048);
    let mesh_x = select(0.84, 1.0, (gid.x % 3u) != 0u);
    let mesh_y = select(0.84, 1.0, (gid.y % 3u) != 0u);
    let mesh_mask = mesh_x * mesh_y;

    let cyan = vec3<f32>(0.204, 0.961, 0.784);   // #34f5c8
    let coral = vec3<f32>(1.000, 0.282, 0.141);  // #ff4824
    let amber = vec3<f32>(1.000, 0.667, 0.141);  // #ffaa24
    let filament_col = vec3<f32>(0.42, 0.16, 0.05);

    var col = bg;

    // Horizontal warm-orange tungsten filament wires spanning the vacuum tube
    let fil_dist = min(min(abs(py - 56.0), abs(py - 118.0)), abs(py - 180.0));
    if (fil_dist < 1.2) {
        col += filament_col * (1.0 - fil_dist / 1.2) * 0.22;
    }

    // Subtle left/right split-anode divider rule
    if (abs(px - 178.0) < 1.5 && py >= 22.0 && py <= 232.0) {
        col = max(col, amber * 0.34);
    }
    if (abs(px - 806.0) < 1.5 && py >= 22.0 && py <= 232.0) {
        col = max(col, cyan * 0.28);
    }

    // Top tube border frame
    if (py >= 14.0 && py <= 16.0 && px >= 20.0 && px <= 1004.0) {
        col = max(col, cyan * 0.30);
    }

    // Dedicated wide coral-red (#ff4824) SUB energy column (slot 8)
    let sub_x0 = 40.0;
    let sub_w = 114.0;
    let bot_y = 212.0;
    let top_y = 46.0;
    let bar_h = bot_y - top_y;
    let segs = 16;
    let seg_pitch = bar_h / f32(segs);

    if (px >= sub_x0 && px <= sub_x0 + sub_w && py >= top_y && py <= bot_y) {
        let sy = bot_y - py;
        let si = i32(floor(sy / seg_pitch));
        let frac = fract(sy / seg_pitch);
        let in_gap = frac < 0.20;
        let sub_lv = read32(u_w6.levels_32, 8) * select(0.75, 1.18, u_w6.status_a.x > 0.5);
        let sub_pk = read32(u_w6.peaks_32, 8) * select(0.75, 1.18, u_w6.status_a.x > 0.5);
        let lit_n = i32(ceil(clamp(sub_lv, 0.04, 1.0) * f32(segs)));
        let pk_i = clamp(i32(floor(clamp(sub_pk, 0.05, 1.0) * f32(segs))) - 1, 0, segs - 1);
        if (!in_gap && si >= 0 && si < segs) {
            if (si < lit_n) {
                col = max(col, coral * (1.42 + f32(si) * 0.03) * mesh_mask);
            } else if (si == pk_i) {
                col = max(col, coral * 1.95 * mesh_mask);
            } else {
                // 6% unlit anode mesh ghost
                col = max(col, coral * 0.06 * mesh_mask);
            }
        }
    }
    if (draw_label(px, py, 74.0, 224.0, 3.0, 0, 3) > 0.5) {
        col = max(col, coral * 1.95);
    }
    if (draw_label(px, py, 44.0, 24.0, 2.5, 14, 9) > 0.5) {
        col = max(col, coral * select(0.45, 2.05, u_w6.status_a.x > 0.5));
    }

    // 8 crisp turquoise-cyan (#34f5c8) segmented frequency columns (63 Hz - 16 kHz)
    let area_x0 = 200.0;
    let col_pitch = 74.0;
    let col_w = 56.0;
    for (var b = 0; b < 8; b = b + 1) {
        let bx0 = area_x0 + f32(b) * col_pitch;
        let bx1 = bx0 + col_w;
        if (px >= bx0 && px <= bx1 && py >= top_y && py <= bot_y) {
            let sy = bot_y - py;
            let si = i32(floor(sy / seg_pitch));
            let frac = fract(sy / seg_pitch);
            let in_gap = frac < 0.20;
            let lv = read32(u_w6.levels_32, b);
            let pk = read32(u_w6.peaks_32, b);
            let lit_n = i32(ceil(clamp(lv, 0.04, 1.0) * f32(segs)));
            let pk_i = clamp(i32(floor(clamp(pk, 0.05, 1.0) * f32(segs))) - 1, 0, segs - 1);
            if (!in_gap && si >= 0 && si < segs) {
                if (si < lit_n) {
                    let is_hot = si >= 13;
                    let c_seg = select(cyan * 2.15, amber * 2.45, is_hot);
                    col = max(col, c_seg * mesh_mask);
                } else if (si == pk_i) {
                    col = max(col, select(cyan * 2.75, coral * 2.85, pk_i >= 13) * mesh_mask);
                } else {
                    col = max(col, cyan * 0.06 * mesh_mask);
                }
            }
        }
        // Glowing amber EQ curve target bar per band
        let eq_v = clamp(read16(u_w6.eq_nodes_16, b), -1.0, 1.0);
        let eq_y = (top_y + bot_y) * 0.5 - eq_v * (bar_h * 0.42);
        if (px >= bx0 - 2.0 && px <= bx1 + 2.0 && abs(py - eq_y) < 3.2) {
            col = max(col, amber * 2.65);
        }
        // Band frequency legend
        var lbl_kind = 1;
        var lbl_len = 2;
        switch (b) {
            case 0: { lbl_kind = 1; lbl_len = 2; }
            case 1: { lbl_kind = 2; lbl_len = 3; }
            case 2: { lbl_kind = 3; lbl_len = 3; }
            case 3: { lbl_kind = 4; lbl_len = 3; }
            case 4: { lbl_kind = 5; lbl_len = 2; }
            case 5: { lbl_kind = 6; lbl_len = 4; }
            case 6: { lbl_kind = 7; lbl_len = 2; }
            default: { lbl_kind = 8; lbl_len = 3; }
        }
        let lx0 = bx0 + col_w * 0.5 - f32(lbl_len) * 5.0;
        if (draw_label(px, py, lx0, 224.0, 2.5, lbl_kind, lbl_len) > 0.5) {
            col = max(col, cyan * 1.65);
        }
    }

    // Center 0 dB reference ticks
    let mid_y = (top_y + bot_y) * 0.5;
    if (abs(py - mid_y) < 1.2 && px >= area_x0 - 8.0 && px <= 792.0 && (gid.x % 12u) < 5u) {
        col = max(col, amber * 0.40);
    }

    // Right-hand telemetry & acoustic memory indicator bank
    let dbfb_on = u_w6.status_a.x > 0.5;
    let jazz_on = abs(u_w6.status_a.w - 3.0) < 0.25;
    let bypass_on = u_w6.status_b.y > 0.5;

    if (draw_label(px, py, 836.0, 48.0, 3.0, 10, 5) > 0.5) {
        col = max(col, cyan * 1.65);
    }
    if (draw_label(px, py, 836.0, 82.0, 3.0, 11, 4) > 0.5) {
        col = max(col, select(cyan * 0.65, amber * 2.40, jazz_on));
    }
    if (draw_label(px, py, 836.0, 116.0, 3.0, 12, 4) > 0.5) {
        col = max(col, amber * 2.05);
    }
    if (draw_label(px, py, 836.0, 150.0, 3.0, 13, 4) > 0.5) {
        col = max(col, cyan * 0.85);
    }
    if (draw_label(px, py, 836.0, 192.0, 2.8, 15, 6) > 0.5) {
        col = max(col, select(amber * 0.16, coral * 2.55, bypass_on));
    }
    if (draw_label(px, py, 836.0, 224.0, 2.8, 0, 3) > 0.5) {
        col = max(col, select(coral * 0.20, coral * 2.55, dbfb_on));
    }

    // Mini stereo output LEDs on far right edge
    let l_lv = clamp(u_w6.status_b.z, 0.05, 1.0);
    let r_lv = clamp(u_w6.status_b.w, 0.05, 1.0);
    if (py >= 52.0 && py <= 204.0) {
        let m_frac = (204.0 - py) / 152.0;
        let seg_on = (i32(floor((204.0 - py) / 10.0)) >= 0) && fract((204.0 - py) / 10.0) > 0.22;
        if (seg_on && px >= 954.0 && px <= 968.0) {
            col = max(col, select(cyan * 0.07, select(cyan * 1.9, coral * 2.2, m_frac > 0.80), m_frac <= l_lv));
        }
        if (seg_on && px >= 978.0 && px <= 992.0) {
            col = max(col, select(cyan * 0.07, select(cyan * 1.9, coral * 2.2, m_frac > 0.80), m_frac <= r_lv));
        }
    }

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0));
}
