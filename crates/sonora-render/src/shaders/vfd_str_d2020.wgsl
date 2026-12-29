struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct VfdOverlayUniform {
    eq_target_norm_7: array<vec4<f32>, 2>, // [63, 160, 400, 1k, 2.5k, 6.3k, 16k, _] in [-1..1]
    peak_hold_7: array<vec4<f32>, 2>,      // 650ms peak-hold levels [0..1]
    status_flags: vec4<f32>,               // [dbfb_active, surround_active, vol_norm, dsp_bypass]
    tuning: vec4<f32>,                     // [phosphor_core, graticule_exc, anode_mesh, 0.0]
};

const BEZEL_SAFE_INSET_PX: f32 = 24.0;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn emit_incandescent(base_chroma: vec3<f32>, drive: f32, core_w: f32, core_ctrl: f32) -> vec3<f32> {
    let desat = clamp(core_ctrl * drive * core_w, 0.0, 0.48);
    let hot_white = vec3<f32>(1.00, 0.98, 0.95);
    return mix(base_chroma, hot_white * max(base_chroma.r, max(base_chroma.g, base_chroma.b)), desat);
}

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdOverlayUniform;

// Compact 5x7 dot-matrix glyph table (rows 0..3 packed in .x bytes, rows 4..6 in .y bytes; bit 4 = left col)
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
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 183u: { return vec2<u32>(0x0C0C0000u, 0x000000u); } // · middle dot
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0F1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A0Au); } // V
        case 107u: { return vec2<u32>(0x12141010u, 0x121418u); } // k
        case 122u: { return vec2<u32>(0x04021F00u, 0x1F0808u); } // z
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn sample_glyph_dot(code: u32, col: i32, row: i32) -> f32 {
    if (col < 0 || col > 4 || row < 0 || row > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let byte = select((bits.y >> (u32(row - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row) * 8u)) & 0xFFu, row < 4);
    let bit = (byte >> u32(4 - col)) & 1u;
    return select(0.0, 1.0, bit == 1u);
}

fn header_char(idx: i32) -> u32 {
    // "OPTICAL 1 · 48.0 kHz · STEREO" (29 chars)
    switch (idx) {
        case 0: { return 79u; }  // O
        case 1: { return 80u; }  // P
        case 2: { return 84u; }  // T
        case 3: { return 73u; }  // I
        case 4: { return 67u; }  // C
        case 5: { return 65u; }  // A
        case 6: { return 76u; }  // L
        case 7: { return 32u; }
        case 8: { return 49u; }  // 1
        case 9: { return 32u; }
        case 10: { return 183u; } // ·
        case 11: { return 32u; }
        case 12: { return 52u; } // 4
        case 13: { return 56u; } // 8
        case 14: { return 46u; } // .
        case 15: { return 48u; } // 0
        case 16: { return 32u; }
        case 17: { return 107u; } // k
        case 18: { return 72u; } // H
        case 19: { return 122u; } // z
        case 20: { return 32u; }
        case 21: { return 183u; } // ·
        case 22: { return 32u; }
        case 23: { return 83u; } // S
        case 24: { return 84u; } // T
        case 25: { return 69u; } // E
        case 26: { return 82u; } // R
        case 27: { return 69u; } // E
        case 28: { return 79u; } // O
        default: { return 32u; }
    }
}

fn dbfb_char(idx: i32) -> u32 {
    switch (idx) {
        case 0: { return 68u; } // D
        case 1: { return 66u; } // B
        case 2: { return 70u; } // F
        case 3: { return 66u; } // B
        default: { return 32u; }
    }
}

fn surround_char(idx: i32) -> u32 {
    // "DIGITAL SURROUND" (16 chars)
    switch (idx) {
        case 0: { return 68u; }  // D
        case 1: { return 73u; }  // I
        case 2: { return 71u; }  // G
        case 3: { return 73u; }  // I
        case 4: { return 84u; }  // T
        case 5: { return 65u; }  // A
        case 6: { return 76u; }  // L
        case 7: { return 32u; }
        case 8: { return 83u; }  // S
        case 9: { return 85u; }  // U
        case 10: { return 82u; } // R
        case 11: { return 82u; } // R
        case 12: { return 79u; } // O
        case 13: { return 85u; } // U
        case 14: { return 78u; } // N
        case 15: { return 68u; } // D
        default: { return 32u; }
    }
}

fn vol_char(idx: i32) -> u32 {
    switch (idx) {
        case 0: { return 86u; } // V
        case 1: { return 79u; } // O
        case 2: { return 76u; } // L
        default: { return 32u; }
    }
}

fn freq_label_char(band: i32, idx: i32) -> u32 {
    // Labels for 7 bands: "63", "160", "400", "1k", "2.5k", "6.3k", "16k"
    switch (band) {
        case 0: {
            if (idx == 0) { return 54u; } if (idx == 1) { return 51u; } return 32u;
        }
        case 1: {
            if (idx == 0) { return 49u; } if (idx == 1) { return 54u; } if (idx == 2) { return 48u; } return 32u;
        }
        case 2: {
            if (idx == 0) { return 52u; } if (idx == 1) { return 48u; } if (idx == 2) { return 48u; } return 32u;
        }
        case 3: {
            if (idx == 0) { return 49u; } if (idx == 1) { return 107u; } return 32u;
        }
        case 4: {
            if (idx == 0) { return 50u; } if (idx == 1) { return 46u; } if (idx == 2) { return 53u; } if (idx == 3) { return 107u; } return 32u;
        }
        case 5: {
            if (idx == 0) { return 54u; } if (idx == 1) { return 46u; } if (idx == 2) { return 51u; } if (idx == 3) { return 107u; } return 32u;
        }
        case 6: {
            if (idx == 0) { return 49u; } if (idx == 1) { return 54u; } if (idx == 2) { return 107u; } return 32u;
        }
        default: { return 32u; }
    }
}

fn eval_text_cell(px: f32, py: f32, ox: f32, oy: f32, cell_px: f32, char_gap: f32, count: i32, kind: i32, band: i32) -> vec2<f32> {
    // returns (in_cell_matrix, dot_lit)
    let pitch = cell_px * 5.0 + char_gap;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= cell_px * 7.0) { return vec2<f32>(0.0, 0.0); }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= count) { return vec2<f32>(0.0, 0.0); }
    let cx = lx - f32(ci) * pitch;
    if (cx >= cell_px * 5.0) { return vec2<f32>(0.0, 0.0); }
    let col = i32(floor(cx / cell_px));
    let row = i32(floor(ly / cell_px));
    let fx = fract(cx / cell_px);
    let fy = fract(ly / cell_px);
    let in_dot = select(0.0, 1.0, fx > 0.16 && fx < 0.84 && fy > 0.16 && fy < 0.84);
    var ch = 32u;
    if (kind == 0) { ch = header_char(ci); }
    else if (kind == 1) { ch = dbfb_char(ci); }
    else if (kind == 2) { ch = surround_char(ci); }
    else if (kind == 3) { ch = vol_char(ci); }
    else { ch = freq_label_char(band, ci); }
    return vec2<f32>(in_dot, sample_glyph_dot(ch, col, row) * in_dot);
}

fn read_vfd_band_array(arr: array<vec4<f32>, 2>, i: i32) -> f32 {
    if (i < 4) { return arr[0][i]; }
    return arr[1][i - 4];
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let px = f32(gid.x);
    let py = f32(gid.y);
    let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims);

    // Deep smoked vacuum-glass phosphor background
    let bg = vec3<f32>(0.003, 0.007, 0.009);
    let cyan = vec3<f32>(0.212, 0.961, 0.784);  // #36f5c8
    let coral = vec3<f32>(1.000, 0.298, 0.149); // #ff4c26
    let filament_col = vec3<f32>(0.90, 0.34, 0.12);

    // Subtle hexagonal anode micro-mesh mask controlled by u_vfd.tuning.z
    let core_ctrl = clamp(safe_fin(u_vfd.tuning.x), 0.0, 1.0);
    let grid_ctrl = clamp(safe_fin(u_vfd.tuning.y), 0.0, 1.0);
    let mesh_ctrl = clamp(safe_fin(u_vfd.tuning.z), 0.0, 1.0);
    let gx = (gid.x + (gid.y & 2u)) & 3u;
    let gy = gid.y & 3u;
    let anode_mesh = select(1.0, 1.0 - 0.14 * (0.4 + 0.6 * mesh_ctrl), gx == 0u || gy == 0u);

    // 3 horizontal glowing tungsten filament cathode wires
    let wire0 = exp(-pow((uv.y - 0.19) * 145.0, 2.0));
    let wire1 = exp(-pow((uv.y - 0.49) * 145.0, 2.0));
    let wire2 = exp(-pow((uv.y - 0.79) * 145.0, 2.0));
    let filaments = filament_col * (wire0 + wire1 + wire2) * 0.24;

    var col = bg;

    // 1. Alphanumeric Header: "OPTICAL 1 · 48.0 kHz · STEREO" (inset >= BEZEL_SAFE_INSET_PX)
    let hdr = eval_text_cell(px, py, 32.0, 24.0, 3.0, 5.0, 29, 0, 0);
    if (hdr.x > 0.5) {
        let hdr_c = emit_incandescent(cyan * 1.92, 0.85, hdr.y, core_ctrl * 0.75);
        col = mix(bg + cyan * 0.06, hdr_c, hdr.y) * anode_mesh;
    }

    // 2. Right-hand Status Badges: "DBFB" and "DIGITAL SURROUND"
    let dbfb_on = safe_fin(u_vfd.status_flags.x) > 0.5;
    let surr_on = safe_fin(u_vfd.status_flags.y) > 0.5;
    let vol_norm = clamp(safe_fin(u_vfd.status_flags.z), 0.0, 1.0);

    // DBFB boxed phosphor badge
    let b_dbfb_x = px >= 738.0 && px <= 848.0;
    let b_dbfb_y = py >= 62.0 && py <= 104.0;
    if (b_dbfb_x && b_dbfb_y) {
        let on_edge = px < 741.0 || px > 845.0 || py < 65.0 || py > 101.0;
        if (on_edge) {
            col += coral * select(0.08, 2.05, dbfb_on);
        } else {
            let txt = eval_text_cell(px, py, 756.0, 72.0, 3.0, 5.0, 4, 1, 0);
            if (txt.x > 0.5) {
                let dbfb_c = emit_incandescent(coral * select(0.09, 2.45, dbfb_on), select(0.0, 0.9, dbfb_on), txt.y, core_ctrl * 0.75);
                col = mix(bg + coral * 0.06, dbfb_c, txt.y) * anode_mesh;
            }
        }
    }

    // DIGITAL SURROUND boxed phosphor badge
    let b_surr_x = px >= 682.0 && px <= 992.0;
    let b_surr_y = py >= 120.0 && py <= 162.0;
    if (b_surr_x && b_surr_y) {
        let on_edge = px < 685.0 || px > 989.0 || py < 123.0 || py > 159.0;
        if (on_edge) {
            col += cyan * select(0.08, 1.78, surr_on);
        } else {
            let txt = eval_text_cell(px, py, 695.0, 130.0, 2.5, 4.0, 16, 2, 0);
            if (txt.x > 0.5) {
                let surr_c = emit_incandescent(cyan * select(0.08, 2.15, surr_on), select(0.0, 0.9, surr_on), txt.y, core_ctrl * 0.75);
                col = mix(bg + cyan * 0.055, surr_c, txt.y) * anode_mesh;
            }
        }
    }

    // Master Volume mini-bargraph readout
    let vtxt = eval_text_cell(px, py, 682.0, 184.0, 2.5, 4.0, 3, 3, 0);
    if (vtxt.x > 0.5) {
        col = mix(bg + cyan * 0.05, cyan * 1.45, vtxt.y) * anode_mesh;
    }
    if (px >= 746.0 && px <= 992.0 && py >= 184.0 && py <= 202.0) {
        let u_vol = (px - 746.0) / 246.0;
        let seg_f = fract(u_vol * 20.0);
        if (seg_f > 0.16 && seg_f < 0.84) {
            let lit = u_vol <= vol_norm;
            let base_c = select(cyan * 1.35, coral * 1.75, u_vol > 0.80);
            let seg_c = emit_incandescent(base_c, select(0.0, vol_norm, lit), 0.72, core_ctrl * 0.7);
            col = bg + select(cyan * 0.06, seg_c, lit) * anode_mesh;
        }
    }

    // 3. Center-Left 7-Band Cyan-Emerald Segmented Spectrum Bars + Coral EQ Target Pips + 650ms Peak-Hold Caps
    let spec_x0 = 32.0;
    let spec_w = 616.0;
    let spec_y0 = 60.0;
    let spec_y1 = 212.0;

    if (px >= spec_x0 && px < spec_x0 + spec_w && py >= spec_y0 && py <= spec_y1) {
        let local_x = (px - spec_x0) / spec_w;
        let num_bars = 7.0;
        let bi_f = floor(local_x * num_bars);
        let bi = i32(clamp(bi_f, 0.0, 6.0));
        let bx = fract(local_x * num_bars);

        // Compute audio band level across the 7 ISO center bands from Row 1 128-band / CQT rows
        let cqt_start = i32(clamp(bi_f * 12.0, 0.0, 72.0));
        var band_e = 0.0;
        for (var j = 0; j < 12; j = j + 1) {
            let cv = safe_fin(textureLoad(t_audio_data, vec2<i32>(192 + cqt_start + j, 1), 0).r);
            band_e = max(band_e, cv);
        }
        let s128_i = i32(clamp((bi_f + 0.5) / 7.0 * 108.0, 0.0, 127.0));
        let spec_v = safe_fin(textureLoad(t_audio_data, vec2<i32>(s128_i, 1), 0).b);
        let raw_lvl = clamp(max(band_e * 0.96, spec_v * 0.88) + 0.04 * safe_fin(u_audio.ballistics.x), 0.03, 1.0);
        let level = raw_lvl * 0.84;

        let peak_h = clamp(safe_fin(read_vfd_band_array(u_vfd.peak_hold_7, bi)) * 0.84, level, 0.84);
        let eq_norm = clamp(safe_fin(read_vfd_band_array(u_vfd.eq_target_norm_7, bi)), -1.0, 1.0);
        let eq_y = 0.42 + eq_norm * 0.36; // 0 dB center -> +/- 12 dB within 0.84 headroom

        let ny = (spec_y1 - py) / (spec_y1 - spec_y0); // 0 bottom -> 1 top
        let num_segs = 18.0;
        let seg_idx = floor(ny * num_segs);
        let seg_y = fract(ny * num_segs);
        let seg_thr = (seg_idx + 0.5) / num_segs;

        // Signal-excited etched-glass graticule lines: rest 6%, brighten up to 26% near active band energy
        let g_line = abs(fract(ny * 4.0) - 0.5) < 0.015;
        if (g_line) {
            let near_e = exp(-abs(ny - level) * 5.0) * raw_lvl;
            col += cyan * mix(0.06, 0.26, clamp(near_e * (0.4 + 1.1 * grid_ctrl), 0.0, 1.0));
        }

        let in_bar_x = bx > 0.14 && bx < 0.86;
        let in_seg_y = seg_y > 0.20 && seg_y < 0.86;

        if (in_bar_x && in_seg_y) {
            let lit = seg_thr <= level;
            let peak_cap = abs(seg_thr - peak_h) < (0.52 / num_segs);
            let ghost = cyan * 0.06; // strict 6% unlit anode mesh ghost
            let seg_core = clamp(1.0 - abs(bx - 0.5) / 0.36, 0.0, 1.0) * clamp(1.0 - abs(seg_y - 0.53) / 0.33, 0.0, 1.0);
            var cell_col = select(ghost, emit_incandescent(cyan * 1.55, raw_lvl, seg_core, core_ctrl), lit);
            if (peak_cap) {
                cell_col = emit_incandescent(cyan * 2.25, 0.95, 0.82, core_ctrl);
            }
            col = bg + cell_col * anode_mesh;
        }

        // Coral-orange (#ff4c26) horizontal parametric EQ target pip straddling the column
        let pip_x = bx > 0.05 && bx < 0.95;
        let pip_y = abs(ny - eq_y) < 0.022;
        if (pip_x && pip_y) {
            col = bg + emit_incandescent(coral * 2.45, 0.85, 0.55, core_ctrl * 0.7);
        }
    }

    // Center 0 dB horizontal reference tick behind EQ pips
    let ref_y = spec_y1 - 0.42 * (spec_y1 - spec_y0);
    if (px >= spec_x0 - 8.0 && px <= spec_x0 + spec_w + 8.0 && abs(py - ref_y) < 1.0) {
        if ((i32(px) & 7) < 4) {
            col += coral * mix(0.06, 0.24, grid_ctrl);
        }
    }

    // 7-band bottom frequency labels (above bottom BEZEL_SAFE_INSET_PX=24)
    for (var b = 0; b < 7; b = b + 1) {
        let bx0 = spec_x0 + (f32(b) + 0.22) * (spec_w / 7.0);
        let fl = eval_text_cell(px, py, bx0, 217.0, 2.0, 3.0, 4, 4, b);
        if (fl.x > 0.5) {
            col = mix(bg + cyan * 0.05, cyan * 1.25, fl.y) * anode_mesh;
        }
    }

    // Subtle crisp glass bezel border inside safe region
    if (px >= BEZEL_SAFE_INSET_PX && px <= f32(dims.x) - BEZEL_SAFE_INSET_PX && py >= BEZEL_SAFE_INSET_PX && py <= f32(dims.y) - BEZEL_SAFE_INSET_PX) {
        let edge_d = min(
            min(px - BEZEL_SAFE_INSET_PX, f32(dims.x) - BEZEL_SAFE_INSET_PX - px),
            min(py - BEZEL_SAFE_INSET_PX, f32(dims.y) - BEZEL_SAFE_INSET_PX - py),
        );
        if (edge_d < 2.0) {
            col += cyan * 0.10;
        }
    }

    // Header separator rule
    if (py >= 48.0 && py < 50.0 && px >= 28.0 && px <= 996.0) {
        col += cyan * mix(0.06, 0.24, grid_ctrl);
    }

    col += filaments;
    let safe_mask = select(0.18, 1.0, px >= BEZEL_SAFE_INSET_PX * 0.5 && px <= f32(dims.x) - BEZEL_SAFE_INSET_PX * 0.5 && py >= BEZEL_SAFE_INSET_PX * 0.5 && py <= f32(dims.y) - BEZEL_SAFE_INSET_PX * 0.5);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col * safe_mask, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0));
}
