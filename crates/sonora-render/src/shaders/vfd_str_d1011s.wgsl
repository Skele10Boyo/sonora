struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct SonyWave01VfdUniform {
    band_levels_12: array<vec4<f32>, 3>,
    peak_holds_12: array<vec4<f32>, 3>,
    eq_band_markers_12: array<vec4<f32>, 3>,
    eq_curve_32: array<vec4<f32>, 8>,
    status_a: vec4<f32>, // [dbfb_active, dbfb_gain_norm, surround_active, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, bass_norm, treble_norm]
    para_nodes_3: array<vec4<f32>, 3>,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]
    stream_meta: vec4<u32>,
    rate_packed: vec4<u32>,
    footer_packed: array<vec4<u32>, 3>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: SonyWave01VfdUniform;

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


fn read12(arr: array<vec4<f32>, 3>, i: i32) -> f32 {
    let idx = clamp(i, 0, 11);
    return arr[idx / 4][idx % 4];
}

// 14-segment alphanumeric mask: 0:A,1:B,2:C,3:D,4:E,5:F,6:G1,7:G2,8:H(\),9:I(|),10:J(/),11:K(/),12:L(|),13:M(\)
fn seg14_mask(code: u32) -> u32 {
    switch (code) {
        case 48u: { return 3135u; } // 0
        case 52u: { return 230u; }  // 4
        case 56u: { return 255u; }  // 8
        case 66u: { return 4751u; } // B
        case 67u: { return 57u; }   // C
        case 68u: { return 4623u; } // D
        case 69u: { return 249u; }  // E
        case 70u: { return 241u; }  // F
        case 71u: { return 189u; }  // G
        case 72u: { return 246u; }  // H
        case 73u: { return 4617u; } // I
        case 76u: { return 56u; }   // L
        case 78u: { return 8502u; } // N
        case 79u: { return 63u; }   // O
        case 80u: { return 243u; }  // P
        case 82u: { return 8435u; } // R
        case 83u: { return 237u; }  // S
        case 84u: { return 4609u; } // T
        case 89u: { return 5376u; } // Y
        case 90u: { return 3081u; } // Z
        case 107u: { return 9328u; } // k
        case 122u: { return 3081u; } // z
        default: { return 0u; }
    }
}

fn seg_dist(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0e-5), 0.0, 1.0);
    return length(pa - ba * h);
}

fn eval_seg14(p: vec2<f32>, code: u32) -> vec2<f32> {
    // p in [0..1] x [0..1] (y=0 top, y=1 bottom). Returns (lit, ghost)
    if (code == 183u) {
        let d_dot = length(p - vec2<f32>(0.5, 0.52));
        return vec2<f32>(select(0.0, 1.0, d_dot < 0.14), 0.0);
    }
    let m = seg14_mask(code);
    let t = 0.068;
    var lit = 0.0;
    var ghost = 0.0;
    let p_tl = vec2<f32>(0.14, 0.10);
    let p_tc = vec2<f32>(0.50, 0.10);
    let p_tr = vec2<f32>(0.86, 0.10);
    let p_ml = vec2<f32>(0.14, 0.50);
    let p_mc = vec2<f32>(0.50, 0.50);
    let p_mr = vec2<f32>(0.86, 0.50);
    let p_bl = vec2<f32>(0.14, 0.90);
    let p_bc = vec2<f32>(0.50, 0.90);
    let p_br = vec2<f32>(0.86, 0.90);

    var ds = array<f32, 14>(
        seg_dist(p, p_tl, p_tr), // 0 A
        seg_dist(p, p_tr, p_mr), // 1 B
        seg_dist(p, p_mr, p_br), // 2 C
        seg_dist(p, p_bl, p_br), // 3 D
        seg_dist(p, p_ml, p_bl), // 4 E
        seg_dist(p, p_tl, p_ml), // 5 F
        seg_dist(p, p_ml, p_mc), // 6 G1
        seg_dist(p, p_mc, p_mr), // 7 G2
        seg_dist(p, p_tl + vec2<f32>(0.08, 0.08), p_mc - vec2<f32>(0.06, 0.06)), // 8 H
        seg_dist(p, p_tc, p_mc), // 9 I
        seg_dist(p, p_tr + vec2<f32>(-0.08, 0.08), p_mc + vec2<f32>(0.06, -0.06)), // 10 J
        seg_dist(p, p_bl + vec2<f32>(0.08, -0.08), p_mc + vec2<f32>(-0.06, 0.06)), // 11 K
        seg_dist(p, p_mc, p_bc), // 12 L
        seg_dist(p, p_br + vec2<f32>(-0.08, -0.08), p_mc + vec2<f32>(0.06, 0.06))  // 13 M
    );

    for (var s = 0; s < 14; s = s + 1) {
        let on = smoothstep(t * 1.15, t * 0.45, ds[s]);
        ghost = max(ghost, on);
        if (((m >> u32(s)) & 1u) == 1u) {
            lit = max(lit, on);
        }
    }
    return vec2<f32>(lit, ghost);
}

fn header14_char(i: i32) -> u32 {
    // "CD · 48kHz STEREO" (17)
    switch (i) {
        case 0: { return 67u; } case 1: { return 68u; } case 2: { return 32u; } case 3: { return 183u; }
        case 4: { return 32u; } case 5: { return 52u; } case 6: { return 56u; } case 7: { return 107u; }
        case 8: { return 72u; } case 9: { return 122u; } case 10: { return 32u; } case 11: { return 83u; }
        case 12: { return 84u; } case 13: { return 69u; } case 14: { return 82u; } case 15: { return 69u; }
        case 16: { return 79u; }
        default: { return 32u; }
    }
}

fn dbfb_char(i: i32) -> u32 {
    switch (i) { case 0: { return 68u; } case 1: { return 66u; } case 2: { return 70u; } case 3: { return 66u; } default: { return 32u; } }
}

fn prologic_char(i: i32) -> u32 {
    // "PRO LOGIC" (9)
    switch (i) {
        case 0: { return 80u; } case 1: { return 82u; } case 2: { return 79u; } case 3: { return 32u; }
        case 4: { return 76u; } case 5: { return 79u; } case 6: { return 71u; } case 7: { return 73u; }
        case 8: { return 67u; }
        default: { return 32u; }
    }
}

fn draw_seg14_str(px: f32, py: f32, ox: f32, oy: f32, cw: f32, ch: f32, gap: f32, count: i32, kind: i32) -> vec2<f32> {
    let pitch = cw + gap;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= ch) { return vec2<f32>(0.0); }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= count) { return vec2<f32>(0.0); }
    let cx = lx - f32(ci) * pitch;
    if (cx >= cw) { return vec2<f32>(0.0); }
    var code = 32u;
    if (kind == 0) { code = header14_char(ci); }
    else if (kind == 1) { code = dbfb_char(ci); }
    else { code = prologic_char(ci); }
    return eval_seg14(vec2<f32>(cx / cw, ly / ch), code);
}

fn glyph5x7_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 48u: { return vec2<u32>(0x1B19110Eu, 0x0E1113u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); } // 2
        case 51u: { return vec2<u32>(0x0601111Fu, 0x0E1101u); } // 3
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 107u: { return vec2<u32>(0x12141010u, 0x121418u); } // k
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn band9_label_char(b: i32, i: i32) -> u32 {
    // 40, 80, 160, 315, 630, 1.2k, 2.5k, 5k, 10k
    switch (b) {
        case 0: { if (i == 0) { return 52u; } if (i == 1) { return 48u; } return 32u; }
        case 1: { if (i == 0) { return 56u; } if (i == 1) { return 48u; } return 32u; }
        case 2: { if (i == 0) { return 49u; } if (i == 1) { return 54u; } if (i == 2) { return 48u; } return 32u; }
        case 3: { if (i == 0) { return 51u; } if (i == 1) { return 49u; } if (i == 2) { return 53u; } return 32u; }
        case 4: { if (i == 0) { return 54u; } if (i == 1) { return 51u; } if (i == 2) { return 48u; } return 32u; }
        case 5: { if (i == 0) { return 49u; } if (i == 1) { return 46u; } if (i == 2) { return 50u; } if (i == 3) { return 107u; } return 32u; }
        case 6: { if (i == 0) { return 50u; } if (i == 1) { return 46u; } if (i == 2) { return 53u; } if (i == 3) { return 107u; } return 32u; }
        case 7: { if (i == 0) { return 53u; } if (i == 1) { return 107u; } return 32u; }
        case 8: { if (i == 0) { return 49u; } if (i == 1) { return 48u; } if (i == 2) { return 107u; } return 32u; }
        default: { return 32u; }
    }
}

fn draw_5x7(px: f32, py: f32, ox: f32, oy: f32, cell: f32, gap: f32, count: i32, b: i32) -> vec2<f32> {
    let pitch = cell * 5.0 + gap;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= cell * 7.0) { return vec2<f32>(0.0); }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= count) { return vec2<f32>(0.0); }
    let cx = lx - f32(ci) * pitch;
    if (cx >= cell * 5.0) { return vec2<f32>(0.0); }
    let fx = fract(cx / cell);
    let fy = fract(ly / cell);
    let in_dot = 1.0 - smoothstep(0.32, 0.52, length(vec2<f32>(fx - 0.5, fy - 0.5)));
    let code = band9_label_char(b, ci);
    let col_i = i32(floor(cx / cell));
    let row_i = i32(floor(ly / cell));
    let bits = glyph5x7_bits(code);
    let byte = select((bits.y >> (u32(row_i - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row_i) * 8u)) & 0xFFu, row_i < 4);
    let lit = select(0.0, 1.0, ((byte >> u32(4 - col_i)) & 1u) == 1u);
    return vec2<f32>(in_dot, lit * in_dot);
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
    let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims);

    let bg = vec3<f32>(0.0025, 0.0065, 0.009);
    let cyan = vec3<f32>(0.212, 0.961, 0.784);  // #36f5c8
    let coral = vec3<f32>(1.000, 0.290, 0.149); // #ff4a26
    let filament = vec3<f32>(0.90, 0.34, 0.12);

    let gx = (gid.x + (gid.y & 2u)) & 3u;
    let gy = gid.y & 3u;
    let mesh_mask = select(1.0, 0.91, gx == 0u || gy == 0u);

    let f0 = exp(-pow((uv.y - 0.17) * 150.0, 2.0));
    let f1 = exp(-pow((uv.y - 0.50) * 150.0, 2.0));
    let f2 = exp(-pow((uv.y - 0.81) * 150.0, 2.0));
    let fil_col = filament * (f0 + f1 + f2) * 0.24;

    var col = bg;

    // 1. 14-segment Alphanumeric Readout across top: "CD · 48kHz STEREO"
    let hdr = draw_seg14_str(px, py, 28.0, 14.0, 26.0, 34.0, 9.0, 17, 0);
    col += cyan * (hdr.y * 0.06 + hdr.x * 2.05) * mesh_mask;

    if (py >= 56.0 && py < 58.0 && px >= 22.0 && px <= 1002.0) {
        col += cyan * 0.20;
    }

    // 2. Left/Main Zone: 9-Band Blue-Green Segmented VFD Spectrum Analyzer + Coral Peak-Hold Caps & EQ Markers
    let sx0 = 28.0;
    let sw = 630.0;
    let sy0 = 68.0;
    let sy1 = 216.0;
    if (px >= sx0 && px < sx0 + sw && py >= sy0 && py <= sy1) {
        let lx = (px - sx0) / sw;
        let bi_f = floor(lx * 9.0);
        let bi = i32(clamp(bi_f, 0.0, 8.0));
        let bx = fract(lx * 9.0);

        let s_bin = i32(clamp((bi_f + 0.5) / 9.0 * 440.0, 0.0, 511.0));
        let raw_fft = safe_fin(textureLoad(t_audio_data, vec2<i32>(s_bin, 0), 0).b);
        let level = clamp(max(read12(u_vfd.band_levels_12, bi), raw_fft * 0.88), 0.0, 1.0);
        let peak = clamp(read12(u_vfd.peak_holds_12, bi), level, 0.99);
        let eq_m = clamp(read12(u_vfd.eq_band_markers_12, bi), -1.0, 1.0);
        let eq_y = 0.5 + eq_m * 0.42;

        let ny = (sy1 - py) / (sy1 - sy0);
        let num_segs = 16.0;
        let seg_idx = floor(ny * num_segs);
        let seg_y = fract(ny * num_segs);
        let seg_thr = (seg_idx + 0.5) / num_segs;

        if (bx > 0.14 && bx < 0.86 && seg_y > 0.22 && seg_y < 0.85) {
            let lit = seg_thr <= level;
            let is_peak = (peak > 0.004) && abs(seg_thr - peak) < (0.58 / num_segs);
            var cell_col = select(cyan * 0.06, cyan * 1.72, lit);
            if (is_peak) {
                cell_col = coral * 2.55;
            }
            col = bg + cell_col * mesh_mask;
        }

        // Coral-red EQ curve marker bar across column
        if (bx > 0.06 && bx < 0.94 && abs(ny - eq_y) < 0.024) {
            col = bg + coral * 2.5;
        }
    }

    // 9-band frequency legend
    for (var b = 0; b < 9; b = b + 1) {
        let bx0 = sx0 + f32(b) * (sw / 9.0) + 12.0;
        let fl = draw_5x7(px, py, bx0, 224.0, 2.0, 2.5, 4, b);
        if (fl.x > 0.5) {
            col = mix(bg + cyan * 0.05, cyan * 1.40, fl.y) * mesh_mask;
        }
    }

    // 3. Right Zone: DBFB bass-boost level bar + PRO LOGIC status badge
    let dbfb_on = u_vfd.status_a.x > 0.5;
    let dbfb_gain = clamp(u_vfd.status_a.y, 0.0, 1.0);
    let surr_on = u_vfd.status_a.z > 0.5;

    let dbfb_lbl = draw_seg14_str(px, py, 690.0, 74.0, 24.0, 30.0, 8.0, 4, 1);
    col += coral * (dbfb_lbl.y * 0.06 + dbfb_lbl.x * select(0.18, 2.55, dbfb_on)) * mesh_mask;

    // DBFB Bass Boost horizontal segmented bargraph (10 steps)
    if (px >= 690.0 && px <= 992.0 && py >= 116.0 && py <= 138.0) {
        let bu = (px - 690.0) / 302.0;
        let sf = fract(bu * 10.0);
        if (sf > 0.14 && sf < 0.86) {
            let lit = dbfb_on && (bu <= max(dbfb_gain, 0.25));
            col = bg + select(coral * 0.065, coral * 2.30, lit) * mesh_mask;
        }
    }

    // Framed PRO LOGIC status badge
    if (px >= 690.0 && px <= 992.0 && py >= 162.0 && py <= 214.0) {
        let edge = px < 694.0 || px > 988.0 || py < 166.0 || py > 210.0;
        if (edge) {
            col += cyan * select(0.14, 2.15, surr_on);
        } else {
            let pl = draw_seg14_str(px, py, 706.0, 174.0, 24.0, 28.0, 7.0, 9, 2);
            col += cyan * (pl.y * 0.06 + pl.x * select(0.15, 2.35, surr_on)) * mesh_mask;
        }
    }

    // Vertical divider rule
    if (px >= 672.0 && px < 675.0 && py >= 66.0 && py <= 238.0) {
        col += cyan * 0.24;
    }

    let bdr = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    if (bdr < 0.012) {
        col += cyan * 0.12;
    }

    col += fil_col;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_vfd.tuning, false), 1.0));
}
