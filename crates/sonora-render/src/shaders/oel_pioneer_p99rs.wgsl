// Bespoke 1:1 Native-Pixel Pure-White & Ice-Sapphire OEL Reference Display Shader
// Pioneer DEX-P99RS Copper-Chassis Single-DIN 4-Way DSP (up to 8192x4320 Rgba16Float)
// Modes:
//   0 = 31-Band Competition RTA + 1.2px AA Stereo Ribbon Scope + 4-Way Linkwitz-Riley Crossover
//   1 = Dual L/R Competition Horizontal dBFS Bargraphs (-48..0 dB) + 31-Band Floor
//   2 = Twin OEL Graphic dB Output Arc Meters with Instant Peak Digit Readout (-INF / 0.0)

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct OelPioneerP99RsUniform {
    canvas: vec4<f32>,      // [total_w, total_h, top_strip_h, bot_strip_h]
    horiz: vec4<f32>,       // [plot_x0, plot_w, band_w, header_rule_y]
    vert: vec4<f32>,        // [plot_y0, plot_h, rta_y0, is_bare_01]
    state_a: vec4<f32>,     // [oel_mode, xover_on_01, xover_focus, auto_ta_on_01]
    state_b: vec4<f32>,     // [oel_gain, phosphor_core, scope_gate, trigger_offset]
    meters: vec4<f32>,      // [l_rms_01, r_rms_01, l_peak_01, r_peak_01]
    meter_db: vec4<f32>,    // [l_db_tenths, r_db_tenths, graticule_exc, scan_contrast]
    levels_31: array<vec4<f32>, 8>,
    peaks_31: array<vec4<f32>, 8>,
    pill_boxes: array<vec4<f32>, 3>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_oel: OelPioneerP99RsUniform;
@group(1) @binding(2) var t_top_bot_ink: texture_2d<f32>;

const PI: f32 = 3.14159265;
const NUM_BANDS: i32 = 31;

fn sq(x: f32) -> f32 {
    return x * x;
}

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn read31(arr: array<vec4<f32>, 8>, i: i32) -> f32 {
    let idx = clamp(i, 0, 30);
    let grp = arr[idx / 4];
    let sub = idx % 4;
    if (sub == 0) { return safe_fin(grp.x); }
    if (sub == 1) { return safe_fin(grp.y); }
    if (sub == 2) { return safe_fin(grp.z); }
    return safe_fin(grp.w);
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

// 4th-order Linkwitz-Riley (24 dB/oct) magnitude squared response
fn lr4_lp_db(f_hz: f32, fc_hz: f32) -> f32 {
    let r = max(f_hz / max(fc_hz, 1.0), 1.0e-4);
    let r4 = r * r * r * r;
    let mag = 1.0 / (1.0 + r4);
    return 20.0 * log(max(mag, 1.0e-4)) / log(10.0);
}

fn lr4_hp_db(f_hz: f32, fc_hz: f32) -> f32 {
    let r = max(fc_hz / max(f_hz, 1.0), 1.0e-4);
    let r4 = r * r * r * r;
    let mag = 1.0 / (1.0 + r4);
    return 20.0 * log(max(mag, 1.0e-4)) / log(10.0);
}

fn eval_log_freq(u_in: f32) -> f32 {
    return 20.0 * pow(1000.0, clamp(u_in, 0.0, 1.0));
}

fn map_xover_db_y(db: f32, rta_y0: f32, rta_h: f32) -> f32 {
    let t = (0.0 - db) / 28.0;
    return (rta_y0 + rta_h * 0.06) + t * (rta_h * 0.90);
}

// Sample stereo PCM (row 4) with linear interpolation + trigger phase alignment
fn sample_pcm_lr_u(u01: f32, trig_off: i32) -> vec2<f32> {
    let pos = clamp(u01, 0.0, 1.0) * 320.0;
    let i0 = i32(floor(pos));
    let frac = pos - f32(i0);
    let idx0 = (trig_off + i0) & 511;
    let idx1 = (idx0 + 1) & 511;
    let p0 = textureLoad(t_audio_data, vec2<i32>(idx0, 4), 0).rg;
    let p1 = textureLoad(t_audio_data, vec2<i32>(idx1, 4), 0).rg;
    return vec2<f32>(
        safe_fin(mix(p0.x, p1.x, frac)),
        safe_fin(mix(p0.y, p1.y, frac)),
    );
}

// Tiny crisp 3x5 bitmap glyphs for analytical Mode 1/2 labels & numeric dB readouts (1:1 crisp AA)
fn glyph3x5_bits(ch: u32) -> u32 {
    switch (ch) {
        case 45u: { return 0x01C0u; } // -
        case 46u: { return 0x0002u; } // .
        case 48u: { return 0x7B6Fu; } // 0
        case 49u: { return 0x2C97u; } // 1
        case 50u: { return 0x73E7u; } // 2
        case 51u: { return 0x73CFu; } // 3
        case 52u: { return 0x5BC9u; } // 4
        case 53u: { return 0x79CFu; } // 5
        case 54u: { return 0x79EFu; } // 6
        case 55u: { return 0x7252u; } // 7
        case 56u: { return 0x7BEFu; } // 8
        case 57u: { return 0x7BCFu; } // 9
        case 66u: { return 0x6BAEu; } // B
        case 70u: { return 0x79A4u; } // F
        case 73u: { return 0x7497u; } // I
        case 76u: { return 0x4927u; } // L
        case 78u: { return 0x7B6Du; } // N
        case 82u: { return 0x6BADu; } // R
        case 100u: { return 0x13EFu; } // d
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
    let bits = glyph3x5_bits(ch);
    let shift = u32((4 - ri) * 3 + (2 - ci));
    if (((bits >> shift) & 1u) == 0u) {
        return 0.0;
    }
    // Crisp recessed OEL sub-pixel softening
    let fx = fract(lx) - 0.5;
    let fy = fract(ly) - 0.5;
    let e = max(abs(fx), abs(fy));
    return 1.0 - smoothstep(0.36, 0.49, e);
}

fn draw_db_string_mode2(px: f32, py: f32, cx: f32, cy: f32, cell: f32, db_tenths: f32, ch_lr: u32) -> f32 {
    let adv = cell * 4.0;
    var cov = 0.0;
    // Render "<L/R> -XX.X dB" or "<L/R> -INF / 0.0" in silence
    if (db_tenths <= -900.0) {
        let total_w = 5.0 * adv - cell;
        let x0 = cx - total_w * 0.5;
        let y0 = cy - cell * 2.5;
        cov = max(cov, eval_glyph3x5(px, py, x0 + 0.0 * adv, y0, cell, ch_lr));
        cov = max(cov, eval_glyph3x5(px, py, x0 + 1.0 * adv, y0, cell, 45u)); // -
        cov = max(cov, eval_glyph3x5(px, py, x0 + 2.0 * adv, y0, cell, 73u)); // I
        cov = max(cov, eval_glyph3x5(px, py, x0 + 3.0 * adv, y0, cell, 78u)); // N
        cov = max(cov, eval_glyph3x5(px, py, x0 + 4.0 * adv, y0, cell, 70u)); // F
        return cov;
    }
    let abs_t = i32(clamp(abs(round(db_tenths)), 0.0, 999.0));
    let tens = (abs_t / 100) % 10;
    let ones = (abs_t / 10) % 10;
    let frac = abs_t % 10;
    let total_w = 7.0 * adv - cell;
    let x0 = cx - total_w * 0.5;
    let y0 = cy - cell * 2.5;
    cov = max(cov, eval_glyph3x5(px, py, x0 + 0.0 * adv, y0, cell, ch_lr));
    cov = max(cov, eval_glyph3x5(px, py, x0 + 1.0 * adv, y0, cell, select(32u, 45u, db_tenths < -0.5)));
    cov = max(cov, eval_glyph3x5(px, py, x0 + 2.0 * adv, y0, cell, select(32u, 48u + u32(tens), tens > 0)));
    cov = max(cov, eval_glyph3x5(px, py, x0 + 3.0 * adv, y0, cell, 48u + u32(ones)));
    cov = max(cov, eval_glyph3x5(px, py, x0 + 4.0 * adv, y0, cell, 46u));
    cov = max(cov, eval_glyph3x5(px, py, x0 + 5.0 * adv, y0, cell, 48u + u32(frac)));
    cov = max(cov, eval_glyph3x5(px, py, x0 + 6.0 * adv, y0, cell, 100u));
    return cov;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let ix = i32(gid.x);
    let iy = i32(gid.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let tw = u_oel.canvas.x;
    let top_h = u_oel.canvas.z;
    let plot_x0 = u_oel.horiz.x;
    let plot_w = u_oel.horiz.y;
    let band_w = u_oel.horiz.z;
    let rule_y = u_oel.horiz.w;
    let plot_y0 = u_oel.vert.x;
    let plot_h = u_oel.vert.y;
    let rta_y0 = u_oel.vert.z;
    let is_bare = u_oel.vert.w > 0.5;

    let oel_mode = i32(round(u_oel.state_a.x));
    let xover_on = u_oel.state_a.y > 0.5;
    let xover_focus = i32(round(u_oel.state_a.z));
    let auto_ta_on = u_oel.state_a.w > 0.5;

    let gain = clamp(u_oel.state_b.x, 0.2, 1.2);
    let core_boost = clamp(u_oel.state_b.y, 0.0, 1.0);
    let scope_gate = clamp(u_oel.state_b.z, 0.0, 1.0);
    let trig_off = i32(clamp(round(u_oel.state_b.w), 0.0, 511.0));
    let grat_ctrl = clamp(u_oel.meter_db.z, 0.0, 1.0);
    let pitch_ctrl = clamp(u_oel.meter_db.w, 0.0, 1.0);

    // True pitch-black OEL optical background (#020407) with zero backlight bleed
    let bg_black = vec3<f32>(0.0006, 0.0012, 0.0022);
    // Authentic Pioneer Stage-4 Pure-White & Ice-Sapphire Reference Phosphors
    let phosphor_white = vec3<f32>(0.86, 0.93, 1.00); // #EDF6FF diamond-white / frost-ice
    let peak_white = vec3<f32>(1.00, 1.00, 1.00);     // #FFFFFF brilliant peak micro-caps
    let ice_sapphire = vec3<f32>(0.24, 0.68, 1.00);   // #5CB6FF secondary telemetry & ribbon scope
    let copper_gold = vec3<f32>(1.00, 0.54, 0.12);    // #F5B952 4-way Linkwitz-Riley crossover curves

    var col = bg_black;
    let plot_y1 = plot_y0 + plot_h;
    let plot_x1 = plot_x0 + plot_w;

    // Fine 1:1 physical-pixel OEL micro-cell pitch modulation (applied ONLY to active emissive light!)
    let micro_pitch = mix(1.0, 0.88, pitch_ctrl * select(0.0, 1.0, ((gid.x & 1u) == 0u) && ((gid.y & 1u) == 0u)));

    // -------------------------------------------------------------------------
    // 1. Top & Bottom 1:1 Native-Pixel fontdue OEL Telemetry & ISO Graticule
    // -------------------------------------------------------------------------
    if (py < top_h) {
        let ink = load_ink(ix, iy);
        // Header rule beneath telemetry bar
        if (abs(py - rule_y) < 0.75 && px >= plot_x0 && px <= plot_x1) {
            col = max(col, ice_sapphire * (0.42 * gain));
        }

        var in_any_pill = false;
        for (var pi = 0; pi < 3; pi = pi + 1) {
            let pb = u_oel.pill_boxes[pi];
            let pc = 0.5 * (pb.xy + pb.zw);
            let ph = 0.5 * (pb.zw - pb.xy);
            let d_pill = sd_round_box(vec2<f32>(px, py) - pc, ph, max(ph.y * 0.24, 2.0));
            if (d_pill < 0.8) {
                in_any_pill = true;
                let pill_on = select(select(1.0, select(0.28, 1.0, xover_on), pi == 1), select(0.28, 1.0, auto_ta_on), pi == 0);
                let pill_tint = select(select(phosphor_white, copper_gold, pi == 1), ice_sapphire, pi == 0);
                let border_m = (1.0 - smoothstep(-0.5, 0.6, abs(d_pill) - 0.55));
                col = max(col, pill_tint * (border_m * mix(0.25, 1.15, pill_on) * gain));
                if (ink > 0.01 && d_pill < -0.5) {
                    col = max(col, pill_tint * (ink * mix(0.32, 1.44, pill_on) * gain));
                }
            }
        }
        if (!in_any_pill && ink > 0.01) {
            let is_vol = px > u_oel.pill_boxes[2].z + 2.0;
            let text_col = select(phosphor_white * 1.48, ice_sapphire * 1.44, is_vol);
            col = max(col, text_col * (ink * gain));
        }
    } else if (py >= plot_y1) {
        let local_iy = iy - i32(round(plot_y0 + plot_h)) + i32(round(top_h));
        let ink = load_ink(ix, local_iy);
        // Thin reference baseline along bottom axis + crisp octave anchor ticks
        if (abs(py - (plot_y1 + 0.5)) < 0.75 && px >= plot_x0 && px <= plot_x1) {
            col = max(col, ice_sapphire * (0.36 * gain));
        }
        for (var ai = 0; ai < 11; ai = ai + 1) {
            let bi = ai * 3;
            let tx = plot_x0 + (f32(bi) + 0.5) * band_w;
            if (abs(px - tx) < 0.65 && py >= plot_y1 && py <= plot_y1 + select(4.5, 10.0, is_bare)) {
                col = max(col, phosphor_white * (0.72 * gain));
            }
        }
        if (ink > 0.01) {
            col = max(col, phosphor_white * (ink * 1.24 * gain));
        }
    } else if (px >= plot_x0 && px < plot_x1) {
        // ---------------------------------------------------------------------
        // 2. Active Plot Modes (0 / 1 / 2) — Strict Gate C True-Zero Silence
        // ---------------------------------------------------------------------
        let ux = clamp((px - plot_x0) / max(plot_w, 1.0), 0.0, 1.0);
        let rta_h = max(plot_y1 - rta_y0, 20.0);

        if (oel_mode == 0) {
            // Subtle static dim horizontal/vertical reference hairlines inside RTA plot
            let grat_i = (0.018 + 0.016 * grat_ctrl) * gain;
            for (var gi = 0; gi <= 4; gi = gi + 1) {
                let gy = rta_y0 + rta_h * (f32(gi) / 4.0);
                if (abs(py - gy) < 0.55) {
                    col += ice_sapphire * grat_i * select(1.0, 1.6, gi == 0 || gi == 4);
                }
            }
            for (var ai = 0; ai < 11; ai = ai + 1) {
                let gx = plot_x0 + (f32(ai * 3) + 0.5) * band_w;
                if (abs(px - gx) < 0.5 && py >= rta_y0 && (i32(py) & 3) == 0) {
                    col += ice_sapphire * grat_i * 0.85;
                }
            }

            // A) 31-Band Ultra-Fine Pure-White Segmented OEL Columns + Peak-Hold Micro-Caps
            if (py >= rta_y0 && py < plot_y1) {
                let rel_x = px - plot_x0;
                let bi = clamp(i32(floor(rel_x / band_w)), 0, NUM_BANDS - 1);
                let bx = rel_x - f32(bi) * band_w;
                let col_pad = max(band_w * 0.16, 1.2);
                let in_col_x = bx >= col_pad && bx <= band_w - col_pad;

                let lv = clamp(read31(u_oel.levels_31, bi), 0.0, 1.0);
                let pk = clamp(max(read31(u_oel.peaks_31, bi), lv), 0.0, 1.0);

                if (in_col_x && (lv >= 0.008 || pk >= 0.008)) {
                    let num_cells = 32;
                    let cell_h = rta_h / f32(num_cells);
                    let row_from_bot = clamp(i32(floor((plot_y1 - py) / cell_h)), 0, num_cells - 1);
                    let cell_ly = (plot_y1 - py) - f32(row_from_bot) * cell_h;
                    let gap_y = max(cell_h * 0.24, 0.85);
                    let in_cell_y = smoothstep(gap_y * 0.5 - 0.4, gap_y * 0.5 + 0.4, cell_ly)
                        * (1.0 - smoothstep(cell_h - gap_y * 0.5 - 0.4, cell_h - gap_y * 0.5 + 0.4, cell_ly));
                    let edge_x = smoothstep(col_pad - 0.35, col_pad + 0.35, bx)
                        * (1.0 - smoothstep(band_w - col_pad - 0.35, band_w - col_pad + 0.35, bx));
                    let mask = in_cell_y * edge_x;

                    let lit_rows = select(0, clamp(i32(floor(lv * f32(num_cells) + 0.1)), 1, num_cells), lv >= 0.008);
                    let peak_row = select(-1, clamp(i32(floor(pk * f32(num_cells) + 0.1)) - 1, 0, num_cells - 1), pk >= 0.008);

                    if (peak_row >= 0 && row_from_bot == peak_row) {
                        col = mix(col, peak_white * (1.85 * gain * micro_pitch), mask);
                    } else if (row_from_bot < lit_rows) {
                        let rt = f32(row_from_bot) / f32(num_cells - 1);
                        let lum = mix(1.50, 1.78, rt) * (0.90 + 0.18 * core_boost);
                        col = mix(col, phosphor_white * (lum * gain * micro_pitch), mask);
                    }
                }
            }

            // B) Live 1.2 px AA Ice-Sapphire Stereo Ribbon Waveform (EXACT ZERO in silence!)
            if (scope_gate > 1.0e-3) {
                let s_cy = plot_y0 + (rta_y0 - plot_y0) * 0.52;
                let s_amp = (rta_y0 - plot_y0) * 0.44 * scope_gate;
                let dx_u = 1.0 / max(plot_w, 1.0);
                let lr_c = clamp(sample_pcm_lr_u(ux, trig_off) * 1.45, vec2<f32>(-1.0), vec2<f32>(1.0));
                let lr_p = clamp(sample_pcm_lr_u(ux - dx_u, trig_off) * 1.45, vec2<f32>(-1.0), vec2<f32>(1.0));
                let lr_n = clamp(sample_pcm_lr_u(ux + dx_u, trig_off) * 1.45, vec2<f32>(-1.0), vec2<f32>(1.0));

                let y_l = s_cy - lr_c.x * s_amp;
                let y_r = s_cy - lr_c.y * s_amp;
                let dy_l = (lr_n.x - lr_p.x) * s_amp * 0.5;
                let dy_r = (lr_n.y - lr_p.y) * s_amp * 0.5;

                // Slope-corrected Euclidean distance for razor-uniform 1.2 px AA ribbon strokes
                let dist_l = abs(py - y_l) / sqrt(1.0 + dy_l * dy_l);
                let dist_r = abs(py - y_r) / sqrt(1.0 + dy_r * dy_r);
                let cov_l = 1.0 - smoothstep(0.35, 1.15, dist_l);
                let cov_r = 1.0 - smoothstep(0.35, 1.15, dist_r);

                let y_lo = min(y_l, y_r);
                let y_hi = max(y_l, y_r);
                if (py > y_lo && py < y_hi) {
                    col += ice_sapphire * (0.20 * scope_gate * gain);
                }
                let trace_cov = max(cov_l, cov_r * 0.85);
                if (trace_cov > 0.001) {
                    let trace_c = mix(ice_sapphire * 1.44, phosphor_white * 1.56, cov_l * 0.45);
                    col = mix(col, trace_c * gain, trace_cov * scope_gate);
                }
            }

            // C) Toggleable 4-Way Active Linkwitz-Riley (24 dB/oct) Crossover Curves (80 / 250 / 4k Hz)
            if (xover_on && py >= rta_y0 - 4.0 && py <= plot_y1) {
                let db_bot = -28.0;
                let f_c = eval_log_freq(ux);
                let f_l = eval_log_freq(ux - 1.0 / max(plot_w, 1.0));
                let f_r = eval_log_freq(ux + 1.0 / max(plot_w, 1.0));

                // 4-way bands: 1=SUB (LP 80), 2=LOW (BP 80..250), 3=MID (BP 250..4k), 4=HIGH (HP 4k)
                for (var wb = 1; wb <= 4; wb = wb + 1) {
                    var db_c = 0.0;
                    var db_p = 0.0;
                    var db_n = 0.0;
                    if (wb == 1) {
                        db_c = lr4_lp_db(f_c, 80.0);
                        db_p = lr4_lp_db(f_l, 80.0);
                        db_n = lr4_lp_db(f_r, 80.0);
                    } else if (wb == 2) {
                        db_c = lr4_hp_db(f_c, 80.0) + lr4_lp_db(f_c, 250.0);
                        db_p = lr4_hp_db(f_l, 80.0) + lr4_lp_db(f_l, 250.0);
                        db_n = lr4_hp_db(f_r, 80.0) + lr4_lp_db(f_r, 250.0);
                    } else if (wb == 3) {
                        db_c = lr4_hp_db(f_c, 250.0) + lr4_lp_db(f_c, 4000.0);
                        db_p = lr4_hp_db(f_l, 250.0) + lr4_lp_db(f_l, 4000.0);
                        db_n = lr4_hp_db(f_r, 250.0) + lr4_lp_db(f_r, 4000.0);
                    } else {
                        db_c = lr4_hp_db(f_c, 4000.0);
                        db_p = lr4_hp_db(f_l, 4000.0);
                        db_n = lr4_hp_db(f_r, 4000.0);
                    }
                    let y_c = map_xover_db_y(db_c, rta_y0, rta_h);
                    let slope = (map_xover_db_y(db_n, rta_y0, rta_h) - map_xover_db_y(db_p, rta_y0, rta_h)) * 0.5;
                    let dist = abs(py - y_c) / sqrt(1.0 + slope * slope);
                    let focused = xover_focus == 0 || xover_focus == wb;
                    let half_w = select(0.55, 1.15, focused);
                    let base_fade = smoothstep(db_bot - 1.0, db_bot + 3.0, db_c);
                    let cm = (1.0 - smoothstep(half_w - 0.35, half_w + 0.55, dist)) * base_fade;
                    if (cm > 0.001) {
                        let w_gain = select(0.42, 1.24, focused) * gain;
                        col = mix(col, copper_gold * w_gain, cm * select(0.60, 0.94, focused));
                    }
                }
            }
        } else if (oel_mode == 1) {
            // Mode 1: Dual L/R Competition Horizontal dBFS Bargraphs (-48..0 dB) + 31-Band Floor
            let sep_y = plot_y0 + plot_h * 0.56;
            let bar_x0 = plot_x0 + max(plot_w * 0.055, 22.0);
            let bar_x1 = plot_x1 - max(plot_w * 0.025, 8.0);
            let bar_w = max(bar_x1 - bar_x0, 60.0);
            let bar_h = clamp((sep_y - plot_y0) * 0.25, 8.0, 120.0);
            let l_cy = plot_y0 + (sep_y - plot_y0) * 0.34;
            let r_cy = plot_y0 + (sep_y - plot_y0) * 0.72;
            let cell_sz = clamp(bar_h * 0.22, 2.0, 16.0);

            // L / R channel glyphs
            col = max(col, phosphor_white * (eval_glyph3x5(px, py, plot_x0 + 4.0, l_cy - cell_sz * 2.5, cell_sz, 76u) * 1.45 * gain));
            col = max(col, ice_sapphire * (eval_glyph3x5(px, py, plot_x0 + 4.0, r_cy - cell_sz * 2.5, cell_sz, 82u) * 1.45 * gain));

            let n_segs = 48;
            let seg_w = bar_w / f32(n_segs);
            for (var ch = 0; ch < 2; ch = ch + 1) {
                let cy_m = select(r_cy, l_cy, ch == 0);
                let rms = select(u_oel.meters.y, u_oel.meters.x, ch == 0);
                let pk = select(u_oel.meters.w, u_oel.meters.z, ch == 0);
                if (abs(py - cy_m) <= bar_h * 0.5 + 1.0 && px >= bar_x0 && px < bar_x1) {
                    let si = clamp(i32(floor((px - bar_x0) / seg_w)), 0, n_segs - 1);
                    let slx = (px - bar_x0) - f32(si) * seg_w;
                    let pad = max(seg_w * 0.16, 0.8);
                    if (slx >= pad && slx <= seg_w - pad && abs(py - cy_m) <= bar_h * 0.44) {
                        let lit_n = select(0, clamp(i32(floor(rms * f32(n_segs) + 0.1)), 1, n_segs), rms >= 0.008);
                        let pk_i = select(-1, clamp(i32(floor(pk * f32(n_segs) + 0.1)) - 1, 0, n_segs - 1), pk >= 0.008);
                        let base_t = select(ice_sapphire, phosphor_white, ch == 0);
                        if (pk_i >= 0 && si == pk_i) {
                            col = peak_white * (1.85 * gain * micro_pitch);
                        } else if (si < lit_n) {
                            let hot = select(base_t * 1.54, copper_gold * 1.48, si >= 42);
                            col = hot * (gain * micro_pitch);
                        }
                    }
                }
            }

            // Static scale divider ticks between bargraphs and 31-band compact floor
            if (abs(py - sep_y) < 0.7 && px >= bar_x0 && px <= bar_x1) {
                col = max(col, ice_sapphire * (0.36 * gain));
            }
            for (var ti = 0; ti <= 8; ti = ti + 1) {
                let tx = bar_x0 + bar_w * (f32(ti) / 8.0);
                if (abs(px - tx) < 0.65 && abs(py - sep_y) < select(3.5, 9.0, is_bare)) {
                    col = max(col, phosphor_white * (0.58 * gain));
                }
            }

            // Compact 31-band real-time floor strip
            let fl_y0 = sep_y + max(plot_h * 0.07, 6.0);
            let fl_h = max(plot_y1 - fl_y0, 12.0);
            if (py >= fl_y0 && py < plot_y1) {
                let rel_x = px - plot_x0;
                let bi = clamp(i32(floor(rel_x / band_w)), 0, NUM_BANDS - 1);
                let bx = rel_x - f32(bi) * band_w;
                let col_pad = max(band_w * 0.16, 1.2);
                let lv = clamp(read31(u_oel.levels_31, bi), 0.0, 1.0);
                let pk = clamp(max(read31(u_oel.peaks_31, bi), lv), 0.0, 1.0);
                if (bx >= col_pad && bx <= band_w - col_pad && (lv >= 0.008 || pk >= 0.008)) {
                    let n_c = 16;
                    let ch_h = fl_h / f32(n_c);
                    let ri = clamp(i32(floor((plot_y1 - py) / ch_h)), 0, n_c - 1);
                    let ry = (plot_y1 - py) - f32(ri) * ch_h;
                    if (ry >= ch_h * 0.16 && ry <= ch_h * 0.84) {
                        let ln = select(0, clamp(i32(floor(lv * f32(n_c) + 0.1)), 1, n_c), lv >= 0.008);
                        let pr = select(-1, clamp(i32(floor(pk * f32(n_c) + 0.1)) - 1, 0, n_c - 1), pk >= 0.008);
                        if (pr >= 0 && ri == pr) {
                            col = peak_white * (1.85 * gain * micro_pitch);
                        } else if (ri < ln) {
                            col = phosphor_white * (1.55 * gain * micro_pitch);
                        }
                    }
                }
            }
        } else {
            // Mode 2: Twin OEL Graphic dB Output Arc Meters
            let half_w = plot_w * 0.5;
            let side = select(1, 0, px < plot_x0 + half_w);
            let m_cx = plot_x0 + (f32(side) + 0.5) * half_w;
            let m_cy = plot_y0 + plot_h * 0.84;
            let r_arc = min(half_w * 0.36, plot_h * 0.72);
            let a_start = -0.82 * PI;
            let a_end = -0.18 * PI;
            let lv_m = clamp(select(u_oel.meters.y, u_oel.meters.x, side == 0), 0.0, 1.0);
            let pk_m = clamp(select(u_oel.meters.w, u_oel.meters.z, side == 0), 0.0, 1.0);
            let db_t = select(u_oel.meter_db.y, u_oel.meter_db.x, side == 0);

            let rel = vec2<f32>(px - m_cx, py - m_cy);
            let rad = length(rel);
            let ang = atan2(rel.y, rel.x); // -PI..0 across upper semicircle

            // Static fine OEL arc rail & tick marks
            if (ang >= a_start - 0.02 && ang <= a_end + 0.02) {
                let d_rail = abs(rad - r_arc);
                if (d_rail < 1.2) {
                    let rm = 1.0 - smoothstep(0.25, 1.05, d_rail);
                    col = max(col, ice_sapphire * (0.42 * rm * gain));
                }
                let u_ang = (ang - a_start) / (a_end - a_start);
                // Active segmented OEL arc fill (strictly 0 lit segments in silence!)
                if (lv_m >= 0.008 && u_ang >= 0.0 && u_ang <= lv_m) {
                    let seg_t = fract(u_ang * 28.0);
                    if (seg_t > 0.18 && seg_t < 0.86) {
                        let d_band = abs(rad - (r_arc - max(r_arc * 0.09, 4.0)));
                        let band_hw = max(r_arc * 0.055, 2.2);
                        if (d_band < band_hw + 0.8) {
                            let bm = 1.0 - smoothstep(band_hw - 0.4, band_hw + 0.5, d_band);
                            let arc_col = select(phosphor_white * 1.62, copper_gold * 1.48, u_ang > 0.84);
                            col = mix(col, arc_col * gain * micro_pitch, bm);
                        }
                    }
                }
                // Radial tick marks every 1/8 arc
                for (var ti = 0; ti <= 8; ti = ti + 1) {
                    let ta = mix(a_start, a_end, f32(ti) / 8.0);
                    let t_dir = vec2<f32>(cos(ta), sin(ta));
                    let td = seg_dist(rel, t_dir * (r_arc + 2.0), t_dir * (r_arc + max(r_arc * 0.065, 4.0)));
                    if (td < 1.1) {
                        col = max(col, phosphor_white * ((1.0 - smoothstep(0.25, 0.95, td)) * 0.78 * gain));
                    }
                }
            }

            // Crisp pure-white graphic pointer needle (rests at -INF left stop in silence!)
            let n_ang = mix(a_start, a_end, lv_m);
            let n_dir = vec2<f32>(cos(n_ang), sin(n_ang));
            let nd = seg_dist(rel, n_dir * (r_arc * 0.16), n_dir * (r_arc * 0.98));
            if (nd < 1.6) {
                let nm = 1.0 - smoothstep(0.45, 1.35, nd);
                col = mix(col, peak_white * (1.78 * gain), nm);
            }
            if (pk_m >= 0.008) {
                let p_ang = mix(a_start, a_end, pk_m);
                let p_dir = vec2<f32>(cos(p_ang), sin(p_ang));
                let pd = seg_dist(rel, p_dir * (r_arc * 0.84), p_dir * (r_arc * 1.02));
                if (pd < 1.3) {
                    let pm = 1.0 - smoothstep(0.35, 1.1, pd);
                    col = mix(col, peak_white * (1.85 * gain), pm);
                }
            }

            // Instant peak digital readout inside each arc chord ("L -INF" in silence!)
            let cell_d = clamp(r_arc * 0.055, 1.6, 12.0);
            let d_cov = draw_db_string_mode2(
                px,
                py,
                m_cx,
                m_cy - r_arc * 0.36,
                cell_d,
                db_t,
                select(82u, 76u, side == 0),
            );
            if (d_cov > 0.01) {
                let rd_tint = select(ice_sapphire * 1.44, phosphor_white * 1.56, db_t > -900.0);
                col = max(col, rd_tint * (d_cov * gain));
            }
        }
    }

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(8.0)), 1.0));
}
