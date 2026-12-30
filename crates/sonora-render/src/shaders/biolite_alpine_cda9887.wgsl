// Bespoke 1:1 Native-Pixel High-Contrast BioLite Polymer-OLED Display Shader
// Alpine CDA-9887 Single-DIN Brushed Gunmetal-Titanium & Imprint MultEQ Reference Head Unit
// Modes:
//   0 = 24-Band BioLite RTA (~64% left) + Top-Down 4-Seat Coupe Cabin 6-CH T.CORR Wavefront Diagram (~36% right)
//   1 = Full-Width 5-Band Parametric Imprint MultEQ Curve + 24-Band BioLite RTA
//   2 = 6-Channel 4V PreOut & Subwoofer Level Bargraphs (FRONT L/R, REAR L/R, SUB L/R across -48..0 dB)

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct BioliteAlpineCda9887Uniform {
    canvas: vec4<f32>,      // [total_w, total_h, top_strip_h, bot_strip_h]
    horiz: vec4<f32>,       // [content_x0, content_w, header_rule_y, is_bare_01]
    split_a: vec4<f32>,     // [rta_x0_mode0, rta_w_mode0, rta_band_w_mode0, cabin_x0]
    split_b: vec4<f32>,     // [cabin_w, rta_x0_mode1, rta_w_mode1, rta_band_w_mode1]
    vert_mode: vec4<f32>,   // [plot_y0, plot_h, view_mode, biolite_gain]
    state_a: vec4<f32>,     // [imprint_on_01, mx_pro_on_01, preset_idx, wave_phase]
    theme: vec4<f32>,       // [accent_r, accent_g, accent_b, silent_gate_01]
    levels_24: array<vec4<f32>, 6>,
    peaks_24: array<vec4<f32>, 6>,
    ch_rms_6: array<vec4<f32>, 2>,
    ch_peak_6: array<vec4<f32>, 2>,
    peq_curve_64: array<vec4<f32>, 16>,
    peq_nodes_5: array<vec4<f32>, 5>,
    pill_boxes: array<vec4<f32>, 3>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_bio: BioliteAlpineCda9887Uniform;
@group(1) @binding(2) var t_top_bot_ink: texture_2d<f32>;

const PI: f32 = 3.14159265;
const NUM_BANDS: i32 = 24;

fn sq(x: f32) -> f32 {
    return x * x;
}

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn read24(arr: array<vec4<f32>, 6>, i: i32) -> f32 {
    let idx = clamp(i, 0, 23);
    let grp = arr[idx / 4];
    let sub = idx % 4;
    if (sub == 0) { return safe_fin(grp.x); }
    if (sub == 1) { return safe_fin(grp.y); }
    if (sub == 2) { return safe_fin(grp.z); }
    return safe_fin(grp.w);
}

fn read6(arr: array<vec4<f32>, 2>, i: i32) -> f32 {
    let idx = clamp(i, 0, 5);
    if (idx == 0) { return safe_fin(arr[0].x); }
    if (idx == 1) { return safe_fin(arr[0].y); }
    if (idx == 2) { return safe_fin(arr[0].z); }
    if (idx == 3) { return safe_fin(arr[0].w); }
    if (idx == 4) { return safe_fin(arr[1].x); }
    return safe_fin(arr[1].y);
}

fn read64_lerp(arr: array<vec4<f32>, 16>, u_in: f32) -> f32 {
    let pos = clamp(u_in, 0.0, 1.0) * 63.0;
    let i0 = clamp(i32(floor(pos)), 0, 63);
    let i1 = min(i0 + 1, 63);
    let f = pos - f32(i0);
    let g0 = arr[i0 / 4];
    let s0 = i0 % 4;
    let v0 = select(select(select(g0.w, g0.z, s0 == 2), g0.y, s0 == 1), g0.x, s0 == 0);
    let g1 = arr[i1 / 4];
    let s1 = i1 % 4;
    let v1 = select(select(select(g1.w, g1.z, s1 == 2), g1.y, s1 == 1), g1.x, s1 == 0);
    return safe_fin(mix(v0, v1, f));
}

fn load_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_top_bot_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) {
        return 0.0;
    }
    return clamp(textureLoad(t_top_bot_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn seg_dist(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0e-6), 0.0, 1.0);
    return length(pa - ba * h);
}

// Crisp 3x5 micro-dot bitmap glyphs for cabin speaker nodes & 6-channel PreOut row labels
fn glyph3x5_bits(ch: u32) -> u32 {
    switch (ch) {
        case 65u: { return 0x7BEFu; } // A (approx) -> actually override below
        case 66u: { return 0x6BAEu; } // B
        case 69u: { return 0x79E7u; } // E
        case 70u: { return 0x79A4u; } // F
        case 76u: { return 0x4927u; } // L
        case 78u: { return 0x7B6Du; } // N
        case 79u: { return 0x7B6Fu; } // O
        case 82u: { return 0x6BADu; } // R
        case 83u: { return 0x79CFu; } // S
        case 84u: { return 0x7492u; } // T
        case 85u: { return 0x5B6Fu; } // U
        default: { return 0u; }
    }
}

fn eval_glyph3x5(px: f32, py: f32, ox: f32, oy: f32, cell_px: f32, ch: u32) -> f32 {
    let lx = (px - ox) / max(cell_px, 0.5);
    let ly = (py - oy) / max(cell_px, 0.5);
    if (lx < 0.0 || lx >= 3.0 || ly < 0.0 || ly >= 5.0) {
        return 0.0;
    }
    let ci = i32(floor(lx));
    let ri = i32(floor(ly));
    var bits = glyph3x5_bits(ch);
    if (ch == 65u) { bits = 0x2BEDu; } // crisp A
    let shift = u32((4 - ri) * 3 + (2 - ci));
    if (((bits >> shift) & 1u) == 0u) {
        return 0.0;
    }
    let fx = fract(lx) - 0.5;
    let fy = fract(ly) - 0.5;
    return 1.0 - smoothstep(0.45, 0.52, max(abs(fx), abs(fy)));
}

fn draw_tag2(px: f32, py: f32, cx: f32, cy: f32, cell: f32, c0: u32, c1: u32) -> f32 {
    let adv = cell * 4.0;
    let x0 = cx - (2.0 * adv - cell) * 0.5;
    let y0 = cy - cell * 2.5;
    return max(
        eval_glyph3x5(px, py, x0, y0, cell, c0),
        eval_glyph3x5(px, py, x0 + adv, y0, cell, c1),
    );
}

fn draw_tag3(px: f32, py: f32, cx: f32, cy: f32, cell: f32, c0: u32, c1: u32, c2: u32) -> f32 {
    let adv = cell * 4.0;
    let x0 = cx - (3.0 * adv - cell) * 0.5;
    let y0 = cy - cell * 2.5;
    var cov = eval_glyph3x5(px, py, x0, y0, cell, c0);
    cov = max(cov, eval_glyph3x5(px, py, x0 + adv, y0, cell, c1));
    cov = max(cov, eval_glyph3x5(px, py, x0 + 2.0 * adv, y0, cell, c2));
    return cov;
}

fn draw_ch_label(px: f32, py: f32, x0: f32, cy: f32, cell: f32, ch_i: i32) -> f32 {
    let adv = cell * 4.0;
    let y0 = cy - cell * 2.5;
    var cov = 0.0;
    let ch_lr = select(82u, 76u, (ch_i % 2) == 0); // L or R
    if (ch_i < 2) {
        // FRONT L / R
        cov = max(cov, eval_glyph3x5(px, py, x0 + 0.0 * adv, y0, cell, 70u));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 1.0 * adv, y0, cell, 82u));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 2.0 * adv, y0, cell, 79u));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 3.0 * adv, y0, cell, 78u));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 4.0 * adv, y0, cell, 84u));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 6.0 * adv, y0, cell, ch_lr));
    } else if (ch_i < 4) {
        // REAR L / R
        cov = max(cov, eval_glyph3x5(px, py, x0 + 0.0 * adv, y0, cell, 82u));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 1.0 * adv, y0, cell, 69u));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 2.0 * adv, y0, cell, 65u));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 3.0 * adv, y0, cell, 82u));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 5.0 * adv, y0, cell, ch_lr));
    } else {
        // SUB L / R
        cov = max(cov, eval_glyph3x5(px, py, x0 + 0.0 * adv, y0, cell, 83u));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 1.0 * adv, y0, cell, 85u));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 2.0 * adv, y0, cell, 66u));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 4.0 * adv, y0, cell, ch_lr));
    }
    return cov;
}

// Emits expanding concentric acoustic wavefront arcs toward the driver listening crosshair.
// STRICT GATE C SILENCE: Returns 0.0 when speaker node energy < 0.008 (zero silent pixels/drift).
fn speaker_wavefronts(
    p: vec2<f32>,
    node: vec2<f32>,
    listen: vec2<f32>,
    energy: f32,
    wave_phase: f32,
    max_r: f32,
    stroke_w: f32,
) -> f32 {
    if (energy < 0.008) {
        return 0.0;
    }
    let rel = p - node;
    let dist = length(rel);
    if (dist > max_r || dist < 1.5) {
        return 0.0;
    }
    let aim = normalize(listen - node);
    let ang_cos = dot(rel / dist, aim);
    // Focused acoustic dispersion cone (~ +/-48 deg toward driver listening position)
    let ang_mask = smoothstep(0.55, 0.78, ang_cos);
    if (ang_mask < 0.001) {
        return 0.0;
    }
    var glow = 0.0;
    for (var ri = 0; ri < 2; ri = ri + 1) {
        let ph = fract(wave_phase * (0.42 + 0.20 * energy) + f32(ri) * 0.5);
        let r_ring = max_r * (0.18 + 0.82 * ph);
        let d_ring = abs(dist - r_ring);
        let aa = 1.0 - smoothstep(stroke_w * 0.35, stroke_w * 0.95 + 0.45, d_ring);
        let fade = (1.0 - ph * 0.85) * smoothstep(0.0, 0.16, ph) * clamp(energy * 1.15, 0.0, 1.0);
        glow = max(glow, aa * fade * ang_mask);
    }
    return glow;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let ix = i32(gid.x);
    let iy = i32(gid.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let top_h = u_bio.canvas.z;
    let content_x0 = u_bio.horiz.x;
    let content_w = u_bio.horiz.y;
    let rule_y = u_bio.horiz.z;
    let is_bare = u_bio.horiz.w > 0.5;

    let rta_x0_m0 = u_bio.split_a.x;
    let rta_w_m0 = u_bio.split_a.y;
    let band_w_m0 = u_bio.split_a.z;
    let cab_x0 = u_bio.split_a.w;
    let cab_w = u_bio.split_b.x;
    let rta_x0_m1 = u_bio.split_b.y;
    let rta_w_m1 = u_bio.split_b.z;
    let band_w_m1 = u_bio.split_b.w;

    let plot_y0 = u_bio.vert_mode.x;
    let plot_h = u_bio.vert_mode.y;
    let view_mode = i32(round(u_bio.vert_mode.z));
    let gain = clamp(u_bio.vert_mode.w, 0.2, 1.25);

    let imprint_on = u_bio.state_a.x > 0.5;
    let mx_pro_on = u_bio.state_a.y > 0.5;
    let wave_phase = u_bio.state_a.w;
    let accent = u_bio.theme.rgb;

    // Negative Polymer-OLED Glass (#020408)
    let bg_black = vec3<f32>(0.0006, 0.0012, 0.0026);
    // BioLite diamond-white / ice-cyan primary emission (#EEF8FF)
    let bio_white = vec3<f32>(0.88, 0.96, 1.00);
    let peak_white = vec3<f32>(1.00, 1.00, 1.00);

    var col = bg_black;
    let plot_y1 = plot_y0 + plot_h;
    let content_x1 = content_x0 + content_w;

    // Fine 1:1 physical-pixel polymer-OLED micro-dot pitch (applied ONLY to active emissive light!)
    let micro_dot = mix(1.0, 0.90, select(0.0, 1.0, ((gid.x & 1u) == 0u) && ((gid.y & 1u) == 0u)));

    // -------------------------------------------------------------------------
    // 1. Top & Bottom 1:1 Native-Pixel fontdue Telemetry & Status Pills
    // -------------------------------------------------------------------------
    if (py < top_h) {
        let ink = load_ink(ix, iy);
        if (abs(py - rule_y) < 0.75 && px >= content_x0 && px <= content_x1) {
            col = max(col, accent * (0.45 * gain));
        }
        var in_pill = false;
        for (var pi = 0; pi < 3; pi = pi + 1) {
            let pb = u_bio.pill_boxes[pi];
            let pc = 0.5 * (pb.xy + pb.zw);
            let ph = 0.5 * (pb.zw - pb.xy);
            let d_pill = sd_round_box(vec2<f32>(px, py) - pc, ph, max(ph.y * 0.24, 2.0));
            if (d_pill < 0.8) {
                in_pill = true;
                let pill_on = select(select(1.0, select(0.28, 1.0, mx_pro_on), pi == 1), select(0.32, 1.0, imprint_on), pi == 0);
                let pill_tint = select(bio_white, accent, pi < 2);
                let b_mask = 1.0 - smoothstep(-0.45, 0.55, abs(d_pill) - 0.55);
                col = max(col, pill_tint * (b_mask * mix(0.28, 1.24, pill_on) * gain));
                if (ink > 0.01 && d_pill < -0.5) {
                    col = max(col, pill_tint * (ink * mix(0.36, 1.50, pill_on) * gain));
                }
            }
        }
        if (!in_pill && ink > 0.01) {
            let is_vol = px > u_bio.pill_boxes[2].z + 2.0;
            let text_col = select(bio_white * 1.52, accent * 1.50, is_vol);
            col = max(col, text_col * (ink * gain));
        }
    } else if (py >= plot_y1) {
        let local_iy = iy - i32(round(plot_y1)) + i32(round(top_h));
        let ink = load_ink(ix, local_iy);
        if (abs(py - (plot_y1 + 0.5)) < 0.75 && px >= content_x0 && px <= content_x1) {
            col = max(col, accent * (0.38 * gain));
        }
        if (view_mode == 0) {
            for (var ai = 0; ai < 11; ai = ai + 1) {
                var bi = 1;
                if (ai == 1) { bi = 4; }
                else if (ai == 2) { bi = 7; }
                else if (ai == 3) { bi = 9; }
                else if (ai == 4) { bi = 11; }
                else if (ai == 5) { bi = 13; }
                else if (ai == 6) { bi = 15; }
                else if (ai == 7) { bi = 17; }
                else if (ai == 8) { bi = 19; }
                else if (ai == 9) { bi = 21; }
                else if (ai == 10) { bi = 23; }
                let tx = rta_x0_m0 + (f32(bi) + 0.5) * band_w_m0;
                if (abs(px - tx) < 0.65 && py <= plot_y1 + select(4.5, 10.0, is_bare)) {
                    col = max(col, bio_white * (0.76 * gain));
                }
            }
        } else if (view_mode == 1) {
            for (var ai = 0; ai < 11; ai = ai + 1) {
                var bi = 1;
                if (ai == 1) { bi = 4; }
                else if (ai == 2) { bi = 7; }
                else if (ai == 3) { bi = 9; }
                else if (ai == 4) { bi = 11; }
                else if (ai == 5) { bi = 13; }
                else if (ai == 6) { bi = 15; }
                else if (ai == 7) { bi = 17; }
                else if (ai == 8) { bi = 19; }
                else if (ai == 9) { bi = 21; }
                else if (ai == 10) { bi = 23; }
                let tx = rta_x0_m1 + (f32(bi) + 0.5) * band_w_m1;
                if (abs(px - tx) < 0.65 && py <= plot_y1 + select(4.5, 10.0, is_bare)) {
                    col = max(col, bio_white * (0.76 * gain));
                }
            }
        }
        if (ink > 0.01) {
            col = max(col, bio_white * (ink * 1.32 * gain));
        }
    } else if (px >= content_x0 && px < content_x1) {
        // ---------------------------------------------------------------------
        // 2. Active BioLite Modes (0 / 1 / 2) — Strict Gate C True-Zero Silence
        // ---------------------------------------------------------------------
        if (view_mode == 0) {
            let rta_x1 = rta_x0_m0 + rta_w_m0;
            // Subtle vertical hairline divider between RTA & Coupe Cabin zone
            let div_x = 0.5 * (rta_x1 + cab_x0);
            if (abs(px - div_x) < 0.6) {
                col = max(col, accent * (0.28 * gain));
            }

            if (px >= rta_x0_m0 && px < rta_x1) {
                // LEFT ~64%: 24-Band Segmented BioLite RTA + Optional 5-Band Imprint PEQ Overlay
                for (var gi = 0; gi <= 4; gi = gi + 1) {
                    let gy = plot_y0 + plot_h * (f32(gi) / 4.0);
                    if (abs(py - gy) < 0.55) {
                        col += bio_white * (select(0.016, 0.032, gi == 2) * gain);
                    }
                }
                let rel_x = px - rta_x0_m0;
                let bi = clamp(i32(floor(rel_x / band_w_m0)), 0, NUM_BANDS - 1);
                let bx = rel_x - f32(bi) * band_w_m0;
                let col_pad = max(band_w_m0 * 0.16, 1.1);
                let lv = clamp(read24(u_bio.levels_24, bi), 0.0, 1.0);
                let pk = clamp(max(read24(u_bio.peaks_24, bi), lv), 0.0, 1.0);

                if (bx >= col_pad && bx <= band_w_m0 - col_pad && (lv >= 0.008 || pk >= 0.008)) {
                    let num_cells = 28;
                    let cell_h = plot_h / f32(num_cells);
                    let row_from_bot = clamp(i32(floor((plot_y1 - py) / cell_h)), 0, num_cells - 1);
                    let cell_ly = (plot_y1 - py) - f32(row_from_bot) * cell_h;
                    let gap_y = max(cell_h * 0.24, 0.8);
                    let in_cell_y = smoothstep(gap_y * 0.5 - 0.35, gap_y * 0.5 + 0.35, cell_ly)
                        * (1.0 - smoothstep(cell_h - gap_y * 0.5 - 0.35, cell_h - gap_y * 0.5 + 0.35, cell_ly));
                    let edge_x = smoothstep(col_pad - 0.35, col_pad + 0.35, bx)
                        * (1.0 - smoothstep(band_w_m0 - col_pad - 0.35, band_w_m0 - col_pad + 0.35, bx));
                    let mask = in_cell_y * edge_x;
                    let lit_rows = select(0, clamp(i32(floor(lv * f32(num_cells) + 0.1)), 1, num_cells), lv >= 0.008);
                    let peak_row = select(-1, clamp(i32(floor(pk * f32(num_cells) + 0.1)) - 1, 0, num_cells - 1), pk >= 0.008);

                    if (peak_row >= 0 && row_from_bot == peak_row) {
                        col = mix(col, peak_white * (1.82 * gain * micro_dot), mask);
                    } else if (row_from_bot < lit_rows) {
                        let rt = f32(row_from_bot) / f32(num_cells - 1);
                        let lum = mix(1.52, 1.76, rt);
                        let cell_tint = select(bio_white, accent, rt > 0.72);
                        col = mix(col, cell_tint * (lum * gain * micro_dot), mask);
                    }
                }

                // Subtle 5-band Imprint MultEQ curve overlay when IMPRINT is active
                if (imprint_on) {
                    let u_x = clamp((px - rta_x0_m0) / max(rta_w_m0, 1.0), 0.0, 1.0);
                    let dx_u = 1.0 / max(rta_w_m0, 1.0);
                    let c_mid = read64_lerp(u_bio.peq_curve_64, u_x);
                    let c_l = read64_lerp(u_bio.peq_curve_64, u_x - dx_u);
                    let c_r = read64_lerp(u_bio.peq_curve_64, u_x + dx_u);
                    let y_c = plot_y0 + plot_h * (0.5 - c_mid * 0.42);
                    let slope = (c_l - c_r) * (plot_h * 0.42) * 0.5;
                    let dist = abs(py - y_c) / sqrt(1.0 + slope * slope);
                    let peq_hw = select(0.75, 2.2, is_bare);
                    let halo = 1.0 - smoothstep(peq_hw + 0.35, peq_hw + select(1.4, 2.8, is_bare), dist);
                    if (halo > 0.001) {
                        col = mix(col, bg_black, halo * 0.72);
                    }
                    let cm = 1.0 - smoothstep(peq_hw - 0.30, peq_hw + 0.60, dist);
                    if (cm > 0.001) {
                        col = mix(col, accent * (1.48 * gain), cm * 0.92);
                    }
                }
            } else if (px >= cab_x0 && px <= cab_x0 + cab_w) {
                // RIGHT ~36%: Top-Down 4-Seat Coupe Cabin 6-CH T.CORR Acoustic Diagram
                let cab_cx = cab_x0 + cab_w * 0.5;
                let cab_cy = plot_y0 + plot_h * 0.49;
                let cw_car = min(cab_w * 0.58, plot_h * 0.64);
                let ch_car = min(plot_h * 0.80, cab_w * 0.82);
                let rel = vec2<f32>(px - cab_cx, py - cab_cy);
                let stroke = select(1.0, 2.2, is_bare);

                // Tapered coupe exterior body silhouette
                let half_body = vec2<f32>(cw_car * 0.48, ch_car * 0.46);
                let d_car = sd_round_box(rel, half_body, cw_car * 0.22);
                let car_line = 1.0 - smoothstep(stroke * 0.45, stroke + 0.45, abs(d_car));
                col = max(col, bio_white * (car_line * 0.58 * gain));

                // Subtle slim side mirrors raised along A-pillar clear of FL/FR speaker nodes
                let d_ml = sd_round_box(rel - vec2<f32>(-cw_car * 0.515, -ch_car * 0.255), vec2<f32>(cw_car * 0.042, ch_car * 0.022), 1.4);
                let d_mr = sd_round_box(rel - vec2<f32>(cw_car * 0.515, -ch_car * 0.255), vec2<f32>(cw_car * 0.042, ch_car * 0.022), 1.4);
                let mirror_l = 1.0 - smoothstep(stroke * 0.4, stroke + 0.3, abs(min(d_ml, d_mr)));
                col = max(col, bio_white * (mirror_l * 0.44 * gain));

                // Windshield & rear glass arcs
                let d_wind = abs(rel.y - (-ch_car * 0.26 - 0.025 * ch_car * (1.0 - sq(rel.x / max(cw_car * 0.38, 1.0)))));
                if (abs(rel.x) < cw_car * 0.38 && d_wind < stroke + 0.8) {
                    col = max(col, bio_white * ((1.0 - smoothstep(stroke * 0.35, stroke + 0.35, d_wind)) * 0.50 * gain));
                }
                let d_rear = abs(rel.y - (ch_car * 0.27 + 0.020 * ch_car * (1.0 - sq(rel.x / max(cw_car * 0.36, 1.0)))));
                if (abs(rel.x) < cw_car * 0.36 && d_rear < stroke + 0.8) {
                    col = max(col, bio_white * ((1.0 - smoothstep(stroke * 0.35, stroke + 0.35, d_rear)) * 0.42 * gain));
                }

                // 4 sculpted bucket seats (2 front + 2 rear)
                let seat_sz = vec2<f32>(cw_car * 0.14, ch_car * 0.095);
                let seat_r = max(cw_car * 0.04, 2.0);
                let s_fl = vec2<f32>(-cw_car * 0.20, -ch_car * 0.08);
                let s_fr = vec2<f32>(cw_car * 0.20, -ch_car * 0.08);
                let s_rl = vec2<f32>(-cw_car * 0.20, ch_car * 0.15);
                let s_rr = vec2<f32>(cw_car * 0.20, ch_car * 0.15);
                var d_seats = sd_round_box(rel - s_fl, seat_sz, seat_r);
                d_seats = min(d_seats, sd_round_box(rel - s_fr, seat_sz, seat_r));
                d_seats = min(d_seats, sd_round_box(rel - s_rl, seat_sz, seat_r));
                d_seats = min(d_seats, sd_round_box(rel - s_rr, seat_sz, seat_r));
                let seat_line = 1.0 - smoothstep(stroke * 0.35, stroke + 0.35, abs(d_seats));
                col = max(col, bio_white * (seat_line * 0.42 * gain));

                // Listening position crosshair reticle centered at driver's seat (LHD front-left)
                let listen = vec2<f32>(-cw_car * 0.20, -ch_car * 0.08);
                let ch_len = cw_car * 0.075;
                let d_ch = min(
                    seg_dist(rel, listen - vec2<f32>(ch_len, 0.0), listen + vec2<f32>(ch_len, 0.0)),
                    seg_dist(rel, listen - vec2<f32>(0.0, ch_len), listen + vec2<f32>(0.0, ch_len)),
                );
                let ch_cov = 1.0 - smoothstep(stroke * 0.35, stroke + 0.35, d_ch);
                col = max(col, accent * (ch_cov * 0.92 * gain));

                // Trunk subwoofer enclosure box
                let sub_pos = vec2<f32>(0.0, ch_car * 0.365);
                let d_sub_box = sd_round_box(rel - sub_pos, vec2<f32>(cw_car * 0.18, ch_car * 0.06), 2.0);
                let sb_line = 1.0 - smoothstep(stroke * 0.35, stroke + 0.35, abs(d_sub_box));
                col = max(col, bio_white * (sb_line * 0.56 * gain));

                // 5 speaker nodes: FL, FR, RL, RR, SUB
                let n_fl = vec2<f32>(-cw_car * 0.44, -ch_car * 0.18);
                let n_fr = vec2<f32>(cw_car * 0.44, -ch_car * 0.18);
                let n_rl = vec2<f32>(-cw_car * 0.43, ch_car * 0.19);
                let n_rr = vec2<f32>(cw_car * 0.43, ch_car * 0.19);
                let n_sub = sub_pos;
                let e_fl = read6(u_bio.ch_rms_6, 0);
                let e_fr = read6(u_bio.ch_rms_6, 1);
                let e_rl = read6(u_bio.ch_rms_6, 2);
                let e_rr = read6(u_bio.ch_rms_6, 3);
                let e_sub = max(read6(u_bio.ch_rms_6, 4), read6(u_bio.ch_rms_6, 5));

                let node_r = max(cw_car * 0.036, 2.0);
                let d_n0 = length(rel - n_fl) - node_r;
                let d_n1 = length(rel - n_fr) - node_r;
                let d_n2 = length(rel - n_rl) - node_r;
                let d_n3 = length(rel - n_rr) - node_r;
                let d_n4 = length(rel - n_sub) - node_r * 1.15;

                // Crisp static dim speaker dots (glow brighter only with live audio)
                if (d_n0 < 1.0) { col = max(col, mix(bio_white * 0.50, accent * 1.55, step(0.008, e_fl)) * (1.0 - smoothstep(-0.3, 0.7, d_n0)) * gain); }
                if (d_n1 < 1.0) { col = max(col, mix(bio_white * 0.50, accent * 1.55, step(0.008, e_fr)) * (1.0 - smoothstep(-0.3, 0.7, d_n1)) * gain); }
                if (d_n2 < 1.0) { col = max(col, mix(bio_white * 0.50, accent * 1.55, step(0.008, e_rl)) * (1.0 - smoothstep(-0.3, 0.7, d_n2)) * gain); }
                if (d_n3 < 1.0) { col = max(col, mix(bio_white * 0.50, accent * 1.55, step(0.008, e_rr)) * (1.0 - smoothstep(-0.3, 0.7, d_n3)) * gain); }
                if (d_n4 < 1.0) { col = max(col, mix(bio_white * 0.50, bio_white * 1.65, step(0.008, e_sub)) * (1.0 - smoothstep(-0.3, 0.7, d_n4)) * gain); }

                // Expanding concentric wavefront arcs clipped strictly inside the coupe cabin interior — STRICTLY 0 pixels & 0 drift when silent!
                if (u_bio.theme.w > 1.0e-3 && d_car < -stroke * 1.4) {
                    var wf = 0.0;
                    wf = max(wf, speaker_wavefronts(rel, n_fl, listen, e_fl, wave_phase, cw_car * 0.56, stroke));
                    wf = max(wf, speaker_wavefronts(rel, n_fr, listen, e_fr, wave_phase + 0.14, cw_car * 0.74, stroke));
                    wf = max(wf, speaker_wavefronts(rel, n_rl, listen, e_rl, wave_phase + 0.28, cw_car * 0.68, stroke));
                    wf = max(wf, speaker_wavefronts(rel, n_rr, listen, e_rr, wave_phase + 0.42, cw_car * 0.80, stroke));
                    let wf_sub = speaker_wavefronts(rel, n_sub, listen, e_sub, wave_phase + 0.07, ch_car * 0.58, stroke * 1.15);
                    if (wf > 0.001) {
                        col = max(col, accent * (wf * 1.55 * gain));
                    }
                    if (wf_sub > 0.001) {
                        col = max(col, mix(bio_white, accent, 0.55) * (wf_sub * 1.55 * gain));
                    }
                }

                // Crisp 3x5 micro-tags outside the coupe body (FL, FR, RL, RR, SUB)
                let cell_t = clamp(cw_car * 0.019, 1.2, 6.5);
                let tx_l = -cw_car * 0.72;
                let tx_r = cw_car * 0.72;
                let tcov = max(
                    max(
                        draw_tag2(rel.x, rel.y, tx_l, n_fl.y, cell_t, 70u, 76u),
                        draw_tag2(rel.x, rel.y, tx_r, n_fr.y, cell_t, 70u, 82u),
                    ),
                    max(
                        draw_tag2(rel.x, rel.y, tx_l, n_rl.y, cell_t, 82u, 76u),
                        draw_tag2(rel.x, rel.y, tx_r, n_rr.y, cell_t, 82u, 82u),
                    ),
                );
                let scov = draw_tag3(rel.x, rel.y, 0.0, ch_car * 0.535, cell_t * 0.9, 83u, 85u, 66u);
                if (tcov > 0.01) { col = max(col, bio_white * (tcov * 1.05 * gain)); }
                if (scov > 0.01) { col = max(col, bio_white * (scov * 1.00 * gain)); }
            }
        } else if (view_mode == 1) {
            // MODE 1: Full-Width 5-Band Parametric Imprint MultEQ Plot + 24-Band BioLite RTA
            let rta_x1 = rta_x0_m1 + rta_w_m1;
            if (px >= rta_x0_m1 && px < rta_x1) {
                for (var gi = 0; gi <= 4; gi = gi + 1) {
                    let gy = plot_y0 + plot_h * (f32(gi) / 4.0);
                    if (abs(py - gy) < 0.6) {
                        col += bio_white * (select(0.022, 0.055, gi == 2) * gain);
                    }
                }
                let rel_x = px - rta_x0_m1;
                let bi = clamp(i32(floor(rel_x / band_w_m1)), 0, NUM_BANDS - 1);
                let bx = rel_x - f32(bi) * band_w_m1;
                let col_pad = max(band_w_m1 * 0.16, 1.2);
                let lv = clamp(read24(u_bio.levels_24, bi), 0.0, 1.0);
                let pk = clamp(max(read24(u_bio.peaks_24, bi), lv), 0.0, 1.0);
                if (bx >= col_pad && bx <= band_w_m1 - col_pad && (lv >= 0.008 || pk >= 0.008)) {
                    let num_cells = 30;
                    let cell_h = plot_h / f32(num_cells);
                    let row_from_bot = clamp(i32(floor((plot_y1 - py) / cell_h)), 0, num_cells - 1);
                    let cell_ly = (plot_y1 - py) - f32(row_from_bot) * cell_h;
                    let gap_y = max(cell_h * 0.24, 0.8);
                    let in_cell_y = smoothstep(gap_y * 0.5 - 0.35, gap_y * 0.5 + 0.35, cell_ly)
                        * (1.0 - smoothstep(cell_h - gap_y * 0.5 - 0.35, cell_h - gap_y * 0.5 + 0.35, cell_ly));
                    let edge_x = smoothstep(col_pad - 0.35, col_pad + 0.35, bx)
                        * (1.0 - smoothstep(band_w_m1 - col_pad - 0.35, band_w_m1 - col_pad + 0.35, bx));
                    let mask = in_cell_y * edge_x;
                    let lit_rows = select(0, clamp(i32(floor(lv * f32(num_cells) + 0.1)), 1, num_cells), lv >= 0.008);
                    let peak_row = select(-1, clamp(i32(floor(pk * f32(num_cells) + 0.1)) - 1, 0, num_cells - 1), pk >= 0.008);
                    if (peak_row >= 0 && row_from_bot == peak_row) {
                        col = mix(col, peak_white * (1.76 * gain * micro_dot), mask);
                    } else if (row_from_bot < lit_rows) {
                        col = mix(col, bio_white * (1.12 * gain * micro_dot), mask);
                    }
                }

                // High-resolution continuous 5-band parametric Imprint MultEQ curve (-6..+6 dB)
                let u_x = clamp((px - rta_x0_m1) / max(rta_w_m1, 1.0), 0.0, 1.0);
                let dx_u = 1.0 / max(rta_w_m1, 1.0);
                let c_mid = read64_lerp(u_bio.peq_curve_64, u_x);
                let c_l = read64_lerp(u_bio.peq_curve_64, u_x - dx_u);
                let c_r = read64_lerp(u_bio.peq_curve_64, u_x + dx_u);
                let y_zero = plot_y0 + plot_h * 0.5;
                let y_c = y_zero - c_mid * (plot_h * 0.44);
                let slope = (c_l - c_r) * (plot_h * 0.44) * 0.5;
                let dist = abs(py - y_c) / sqrt(1.0 + slope * slope);
                if (py >= min(y_c, y_zero) && py <= max(y_c, y_zero)) {
                    col += accent * (0.14 * gain);
                }
                let cm = 1.0 - smoothstep(0.65, 1.65, dist);
                if (cm > 0.001) {
                    col = mix(col, accent * (1.58 * gain), cm);
                }
                // 5 glowing PEQ node markers
                let node_r = select(3.2, 8.0, is_bare);
                for (var ni = 0; ni < 5; ni = ni + 1) {
                    let nd = u_bio.peq_nodes_5[ni];
                    let nx = rta_x0_m1 + nd.x * rta_w_m1;
                    let ny = y_zero - clamp(nd.y / 6.0, -1.0, 1.0) * (plot_h * 0.44);
                    let dn = length(vec2<f32>(px - nx, py - ny));
                    if (dn < node_r + 1.5) {
                        let nm = 1.0 - smoothstep(node_r * 0.55, node_r + 0.5, dn);
                        col = mix(col, peak_white * (1.72 * gain), nm);
                    }
                }
            }
        } else {
            // MODE 2: 6-Channel 4V PreOut & Subwoofer Horizontal Segmented Bargraphs (-48..0 dB)
            let bar_x0 = content_x0 + max(content_w * 0.135, 38.0);
            let bar_x1 = content_x1 - max(content_w * 0.02, 6.0);
            let bar_w = max(bar_x1 - bar_x0, 40.0);
            let row_h = plot_h / 6.0;
            let bar_h = clamp(row_h * 0.58, 5.0, 110.0);
            let cell_sz = clamp(bar_h * 0.17, 1.6, 14.0);
            let n_segs = 48;
            let seg_w = bar_w / f32(n_segs);

            for (var ci = 0; ci < 6; ci = ci + 1) {
                let cy_r = plot_y0 + (f32(ci) + 0.5) * row_h;
                let lbl_cov = draw_ch_label(px, py, content_x0 + 2.0, cy_r, cell_sz, ci);
                if (lbl_cov > 0.01) {
                    let lc = select(bio_white, accent, ci >= 4);
                    col = max(col, lc * (lbl_cov * 1.42 * gain));
                }
                let rms = clamp(read6(u_bio.ch_rms_6, ci), 0.0, 1.0);
                let pk = clamp(max(read6(u_bio.ch_peak_6, ci), rms), 0.0, 1.0);
                if (abs(py - cy_r) <= bar_h * 0.5 && px >= bar_x0 && px < bar_x1) {
                    let si = clamp(i32(floor((px - bar_x0) / seg_w)), 0, n_segs - 1);
                    let slx = (px - bar_x0) - f32(si) * seg_w;
                    let pad = max(seg_w * 0.16, 0.75);
                    if (slx >= pad && slx <= seg_w - pad && abs(py - cy_r) <= bar_h * 0.44) {
                        let lit_n = select(0, clamp(i32(floor(rms * f32(n_segs) + 0.1)), 1, n_segs), rms >= 0.008);
                        let pk_i = select(-1, clamp(i32(floor(pk * f32(n_segs) + 0.1)) - 1, 0, n_segs - 1), pk >= 0.008);
                        if (pk_i >= 0 && si == pk_i) {
                            col = peak_white * (1.82 * gain * micro_dot);
                        } else if (si < lit_n) {
                            let seg_c = select(bio_white * 1.54, accent * 1.56, si >= 42);
                            col = seg_c * (gain * micro_dot);
                        }
                    }
                }
            }
        }
    }

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(8.0)), 1.0));
}
