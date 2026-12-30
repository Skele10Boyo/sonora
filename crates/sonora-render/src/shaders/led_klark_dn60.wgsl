// Bespoke 1:1 Native-Pixel 31-Column Ruby-Crimson GaAsP LED Matrix Shader
// Klark Teknik DN60 1/3-Octave Real-Time Spectrum Analyser (up to 8192x4320 Rgba16Float)
// 30 ISO 1/3-octave columns (25..20k Hz) + 31st OVERALL (O/L) column x 16 horizontal-bar LED dies = 496 dies.

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct LedKlarkDn60Uniform {
    canvas: vec4<f32>,        // [total_w, total_h, top_strip_h, bot_strip_h]
    horiz_a: vec4<f32>,       // [left_lad_x0, left_lad_w, grid_x0, grid_w]
    horiz_b: vec4<f32>,       // [div_x0, div_w, overall_x0, overall_w]
    horiz_c: vec4<f32>,       // [right_lad_x0, right_lad_w, grid_y0, grid_h]
    metrics: vec4<f32>,       // [header_rule_y, band_w, intensity_gain, is_bare_01]
    state_a: vec4<f32>,       // [input_mic_01, a_weight_01, res_2db_01, resp_mode_f]
    state_b: vec4<f32>,       // [detector_peak_01, max_hold_01, active_mem_i, 0.0]
    levels_31: array<vec4<f32>, 8>,
    peaks_31: array<vec4<f32>, 8>,
    mem_31: array<vec4<f32>, 8>,
    status_boxes: array<vec4<f32>, 11>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_dn: LedKlarkDn60Uniform;
@group(1) @binding(2) var t_top_bot_ink: texture_2d<f32>;
@group(1) @binding(3) var t_ladder_ink: texture_2d<f32>;

const NUM_ROWS: i32 = 16;

fn sq(x: f32) -> f32 {
    return x * x;
}

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.96);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    let disc = max(b * b - 4.0 * a * c, 0.0);
    return max((-b + sqrt(disc)) / max(2.0 * a, 1.0e-5), 0.0);
}

fn srgb_to_aces_hdr(c_srgb: vec3<f32>) -> vec3<f32> {
    let lin = vec3<f32>(
        srgb_ch_to_lin(c_srgb.r),
        srgb_ch_to_lin(c_srgb.g),
        srgb_ch_to_lin(c_srgb.b),
    );
    return vec3<f32>(aces_inv_ch(lin.r), aces_inv_ch(lin.g), aces_inv_ch(lin.b));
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

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn load_top_bot_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_top_bot_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) {
        return 0.0;
    }
    return clamp(textureLoad(t_top_bot_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn load_ladder_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_ladder_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) {
        return 0.0;
    }
    return clamp(textureLoad(t_ladder_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn eval_led_col(
    px: f32,
    py: f32,
    col_x0: f32,
    col_w: f32,
    gy0: f32,
    gh: f32,
    col_idx: i32,
    is_overall: bool,
    max_hold_on: bool,
    mem_active: bool,
    intensity: f32,
    bg_base: vec3<f32>,
) -> vec3<f32> {
    let lx = px - col_x0;
    let ly = py - gy0;
    let row_h = gh / f32(NUM_ROWS);

    // Row 0 = bottom (-9 dB / -24 dB), Row 15 = top (+6 dB; +16 dB on O/L)
    let row_from_top = i32(floor(ly / row_h));
    let row = clamp(NUM_ROWS - 1 - row_from_top, 0, NUM_ROWS - 1);
    let cell_ly = ly - f32(row_from_top) * row_h;

    let lv = clamp(read31(u_dn.levels_31, col_idx), 0.0, 1.0);
    let pk = clamp(read31(u_dn.peaks_31, col_idx), lv, 1.0);
    let mem_v = clamp(read31(u_dn.mem_31, col_idx), 0.0, 1.0);

    var lit_rows = i32(floor(lv * f32(NUM_ROWS) + 0.04));
    if (lv < 0.015) {
        lit_rows = 0;
    }
    var peak_row = -1;
    let pk_count = i32(floor(pk * f32(NUM_ROWS) + 0.04));
    if (max_hold_on && pk >= 0.015 && pk_count > 0) {
        peak_row = min(pk_count - 1, NUM_ROWS - 1);
    }
    var mem_row = -1;
    if (mem_active && mem_v >= 0.015) {
        mem_row = clamp(i32(round(mem_v * f32(NUM_ROWS) - 0.5)), 0, NUM_ROWS - 1);
    }

    // Authentic Klark Teknik 635 nm GaAsP ruby-crimson / scarlet-red diffused bar LEDs
    let ruby_body = vec3<f32>(1.000, 0.012, 0.018);   // #FF1C24 linear diffused epoxy
    let ruby_core = vec3<f32>(1.000, 0.102, 0.045);   // #FF5A3C linear hotter die center
    let peak_cap  = vec3<f32>(1.000, 0.156, 0.042);   // #FF6E3A high-acuity MAX HOLD die
    let mem_amber = vec3<f32>(1.000, 0.434, 0.027);   // #FFB02E stored MEM 1..3 reference trace
    let unlit_die = vec3<f32>(0.014, 0.0022, 0.0032); // #21070A <= 0.03 linear ruby die cavity

    var out_c = bg_base;

    // Subtle calibration hairlines on rows 0, 3, 6, 9, 12, 15 (static in silence -> zero jitter)
    let row_cy = gy0 + gh - (f32(row) + 0.5) * row_h;
    if ((row % 3) == 0 && abs(py - row_cy) < select(0.55, 0.80, row == 9 || row == 12)) {
        out_c += vec3<f32>(0.028, 0.006, 0.009);
    }

    // Dark physical-pixel lead-frame molding baffles between discrete LED columns
    if (lx < 0.8 || lx > col_w - 0.8) {
        out_c *= 0.48;
    }

    // Discrete rectangular horizontal-bar LED die geometry (31 x 16 = 496 dies)
    let gap_x = max(col_w * select(0.155, 0.135, is_overall), 1.6);
    let gap_y = max(row_h * 0.225, 1.15);
    let die_hw = max(col_w * 0.5 - gap_x, 1.6);
    let die_hh = max(row_h * 0.5 - gap_y, 1.0);
    let die_r = clamp(min(die_hw, die_hh) * 0.22, 0.4, 1.8);
    let p_die = vec2<f32>(lx - col_w * 0.5, cell_ly - row_h * 0.5);
    let d_die = sd_round_box(p_die, vec2<f32>(die_hw, die_hh), die_r);

    let is_lit = row < lit_rows;
    let is_peak = row == peak_row && peak_row >= 0;
    let is_mem = row == mem_row && mem_row >= 0;

    // Subtle smoked-burgundy internal diffusion scatter right around active GaAsP bar dies
    if ((is_lit || is_peak) && d_die > 0.0 && d_die < max(row_h * 0.42, 2.5)) {
        let scatter = exp(-d_die / max(row_h * 0.20, 1.2)) * 0.095 * intensity;
        out_c += ruby_body * scatter;
    }

    if (d_die < 0.75) {
        let sm = 1.0 - smoothstep(-0.5, 0.5, d_die);
        let row_t = f32(row) / f32(NUM_ROWS - 1);
        var die_c = unlit_die;

        // Subtle recessed unlit epoxy lens sheen
        if (!is_lit && !is_peak) {
            let rim = smoothstep(-0.2, -1.6, d_die);
            die_c *= (0.72 + 0.36 * rim);
        }

        if (is_lit) {
            let cx_n = p_die.x / max(die_hw, 1.0);
            let cy_n = p_die.y / max(die_hh, 1.0);
            let hotspot = exp(-(cx_n * cx_n * 1.65 + cy_n * cy_n * 2.25));
            let base_g = mix(1.46, 1.76, clamp(row_t * 0.92, 0.0, 1.0));
            let tint = mix(ruby_body, ruby_core, hotspot * 0.72);
            let ov_boost = select(1.0, 1.04, is_overall);
            die_c = tint * (base_g * ov_boost * intensity);
        }
        if (is_peak) {
            let cx_n = p_die.x / max(die_hw, 1.0);
            let cy_n = p_die.y / max(die_hh, 1.0);
            let core = exp(-(cx_n * cx_n * 1.5 + cy_n * cy_n * 2.0));
            let p_col = mix(peak_cap, vec3<f32>(1.00, 0.48, 0.22), core * 0.45);
            die_c = p_col * (1.82 * intensity);
        }
        if (is_mem) {
            let band = abs(p_die.y) <= max(die_hh * 0.46, 0.95);
            if (band) {
                die_c = mem_amber * (1.54 * intensity);
            }
        }
        out_c = mix(out_c, die_c, sm);
    }

    // Crisp side tick brackets on active MEM 1..3 reference trace so live vs stored stay unmistakable
    if (is_mem && abs(p_die.y) <= die_hh * 0.72) {
        let edge_d = abs(abs(p_die.x) - (die_hw + max(gap_x * 0.44, 0.9)));
        if (edge_d < 0.8) {
            out_c = max(out_c, mem_amber * (1.54 * intensity));
        }
    }

    return out_c;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let ix = i32(gid.x);
    let iy = i32(gid.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let tw = max(u_dn.canvas.x, 1.0);
    let th = max(u_dn.canvas.y, 1.0);
    let top_h = u_dn.canvas.z;
    let bot_h = u_dn.canvas.w;

    let ll_x0 = u_dn.horiz_a.x;
    let ll_w = u_dn.horiz_a.y;
    let gx0 = u_dn.horiz_a.z;
    let gw = u_dn.horiz_a.w;

    let div_x0 = u_dn.horiz_b.x;
    let div_w = u_dn.horiz_b.y;
    let ov_x0 = u_dn.horiz_b.z;
    let ov_w = u_dn.horiz_b.w;

    let rl_x0 = u_dn.horiz_c.x;
    let rl_w = u_dn.horiz_c.y;
    let gy0 = u_dn.horiz_c.z;
    let gh = max(u_dn.horiz_c.w, 1.0);

    let hrule_y = floor(u_dn.metrics.x) + 0.5;
    let bw = max(u_dn.metrics.y, 1.0);
    let intensity = clamp(u_dn.metrics.z, 0.40, 1.20);

    let input_mic = u_dn.state_a.x > 0.5;
    let a_wtg = u_dn.state_a.y > 0.5;
    let res_2db = u_dn.state_a.z > 0.5;
    let resp_mode = i32(round(u_dn.state_a.w));

    let det_peak = u_dn.state_b.x > 0.5;
    let max_hold_on = u_dn.state_b.y > 0.5;
    let active_mem = i32(round(u_dn.state_b.z));
    let mem_active = active_mem >= 0;

    // 1. Deep smoked burgundy-obsidian plexiglass cavity (#0E0305)
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.055, 0.012, 0.020));
    let uv = vec2<f32>(px / tw, py / th);
    let vig = 1.0 - 0.24 * sq(length((uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(1.18, 1.48)));
    var col = bg_base * clamp(vig, 0.65, 1.0);

    // Subtle dark burgundy inner frame hairline
    let border_d = min(min(px, tw - px), min(py, th - py));
    if (border_d < 1.6) {
        col += vec3<f32>(0.065, 0.014, 0.020) * (1.0 - smoothstep(0.0, 1.6, border_d));
    }

    // Palette for graticules & status legends
    let ruby_lit = vec3<f32>(1.000, 0.065, 0.055);
    let amber_lit = vec3<f32>(1.000, 0.456, 0.044);
    let graticule_hi = vec3<f32>(0.92, 0.42, 0.40);
    let graticule_dim = vec3<f32>(0.24, 0.075, 0.085);
    let legend_dim = vec3<f32>(0.11, 0.028, 0.036);

    // 2. Top Status Strip
    if (py < top_h) {
        let tb_cov = load_top_bot_ink(ix, iy);
        var in_box = false;
        var active_flags = array<bool, 11>(
            true,           // DN60 RTA
            input_mic,      // MIC
            a_wtg,          // A-WTG
            !res_2db,       // 1 dB
            res_2db,        // 2 dB
            resp_mode == 0, // FAST
            resp_mode == 1, // MED
            resp_mode == 2, // SLOW
            det_peak,       // PEAK
            max_hold_on,    // MAX HOLD
            mem_active,     // MEM
        );
        for (var si = 0; si < 11; si = si + 1) {
            let sb = u_dn.status_boxes[si];
            let s_cx = (sb.x + sb.z) * 0.5;
            let s_cy = (sb.y + sb.w) * 0.5;
            let s_hw = (sb.z - sb.x) * 0.5;
            let s_hh = (sb.w - sb.y) * 0.5;
            let d_sb = sd_round_box(vec2<f32>(px - s_cx, py - s_cy), vec2<f32>(s_hw, s_hh), 1.6);
            if (d_sb < 1.1) {
                in_box = true;
                let on = active_flags[si];
                let lit_c = select(ruby_lit, amber_lit, si == 1 || si == 2 || si == 10);
                let bm = 1.0 - smoothstep(0.0, 0.85, abs(d_sb));
                let b_col = select(legend_dim, lit_c * (1.28 * intensity), on);
                if (on && d_sb < 0.0) {
                    col += lit_c * (0.045 * intensity);
                }
                col = mix(col, b_col, bm);
                if (tb_cov > 0.01) {
                    let g_col = select(legend_dim * 1.45, lit_c * (1.42 * intensity), on);
                    col = mix(col, g_col, tb_cov);
                }
            }
        }
        if (!in_box && tb_cov > 0.01) {
            // Highlight active scale sub-header (2dB vs 1dB) on both left & right margins
            let is_left_2db = px < ll_x0 + ll_w * 0.5;
            let is_left_1db = px >= ll_x0 + ll_w * 0.5 && px < gx0;
            let is_right_1db = px >= rl_x0 && px < rl_x0 + rl_w * 0.5;
            let is_right_2db = px >= rl_x0 + rl_w * 0.5;
            var hdr_c = graticule_hi * 0.90;
            if (is_left_2db || is_right_2db) {
                hdr_c = select(graticule_dim, amber_lit * 1.15, res_2db);
            } else if (is_left_1db || is_right_1db) {
                hdr_c = select(graticule_dim, amber_lit * 1.15, !res_2db);
            }
            col = mix(col, hdr_c, tb_cov);
        }
        if (abs(py - hrule_y) < 0.75 && px >= ll_x0 && px <= rl_x0 + rl_w) {
            col += vec3<f32>(0.24, 0.045, 0.055);
        }
    }

    // 3. Main Display Row: Left Dual Ladder | 30 ISO 1/3-Octave | Divider | 31st OVERALL | Right +10 dB Ladder
    if (py >= gy0 && py < gy0 + gh) {
        let row_h = gh / f32(NUM_ROWS);
        let row_from_top = i32(floor((py - gy0) / row_h));
        let row = clamp(NUM_ROWS - 1 - row_from_top, 0, NUM_ROWS - 1);
        let row_cy = gy0 + gh - (f32(row) + 0.5) * row_h;
        let is_maj = (row % 3) == 0;

        if (px >= ll_x0 && px < ll_x0 + ll_w) {
            let lx = ix - i32(ll_x0);
            let ly = iy - i32(gy0);
            let local_x = px - ll_x0;
            let in_2db_col = local_x < ll_w * 0.5;
            // Subtle divider between 2dB & 1dB sub-columns
            if (abs(local_x - ll_w * 0.5) < 0.65) {
                col += vec3<f32>(0.08, 0.02, 0.028);
            }
            if (abs(py - row_cy) < select(0.45, 0.80, is_maj) && local_x > ll_w - 3.5) {
                col = max(col, select(graticule_dim, graticule_hi * 0.85, is_maj));
            }
            let cov = load_ladder_ink(lx, ly);
            if (cov > 0.01) {
                let is_active_scale = (res_2db && in_2db_col) || (!res_2db && !in_2db_col);
                let l_col = select(graticule_dim * 1.15, graticule_hi * 1.12, is_active_scale);
                col = mix(col, l_col, cov);
            }
        } else if (px >= gx0 && px < gx0 + gw) {
            let bi = clamp(i32(floor((px - gx0) / bw)), 0, 29);
            let col_x0 = gx0 + f32(bi) * bw;
            col = eval_led_col(
                px, py, col_x0, bw, gy0, gh, bi, false,
                max_hold_on, mem_active, intensity, col,
            );
        } else if (px >= div_x0 && px < div_x0 + div_w) {
            // Clear calibration gap and crisp vertical graticule divider before 31st OVERALL column
            let d_cx = div_x0 + div_w * 0.5;
            if (abs(px - d_cx) < 0.90) {
                col += vec3<f32>(0.36, 0.085, 0.100);
            }
            if (is_maj && abs(py - row_cy) < 0.75 && abs(px - d_cx) < max(div_w * 0.30, 3.0)) {
                col = max(col, graticule_hi * 0.85);
            }
        } else if (px >= ov_x0 && px < ov_x0 + ov_w) {
            col = eval_led_col(
                px, py, ov_x0, ov_w, gy0, gh, 30, true,
                max_hold_on, mem_active, intensity, col,
            );
        } else if (px >= rl_x0 && px < rl_x0 + rl_w) {
            let rx = i32(ll_w) + (ix - i32(rl_x0));
            let ly = iy - i32(gy0);
            let local_x = px - rl_x0;
            let in_1db_col = local_x < rl_w * 0.5;
            if (abs(local_x - rl_w * 0.5) < 0.65) {
                col += vec3<f32>(0.08, 0.02, 0.028);
            }
            if (abs(py - row_cy) < select(0.45, 0.80, is_maj) && local_x < 3.5) {
                col = max(col, select(graticule_dim, graticule_hi * 0.85, is_maj));
            }
            let cov = load_ladder_ink(rx, ly);
            if (cov > 0.01) {
                let is_active_scale = (!res_2db && in_1db_col) || (res_2db && !in_1db_col);
                let l_col = select(graticule_dim * 1.15, amber_lit * 1.02, is_active_scale);
                col = mix(col, l_col, cov);
            }
        }
    }

    // 4. Bottom Strip: Staggered Two-Tier ISO Frequency Labels (25..20k) + Vertical Leader Ticks + O/L
    if (py >= gy0 + gh && bot_h > 0.0) {
        let by_ink = i32(top_h) + (iy - i32(gy0 + gh));
        let rel_y = py - (gy0 + gh);
        // Subtle vertical leader ticks connecting each column center cleanly down to its staggered tier
        if (px >= gx0 && px < gx0 + gw) {
            let bi = clamp(i32(floor((px - gx0) / bw)), 0, 29);
            let col_cx = gx0 + (f32(bi) + 0.5) * bw;
            let tick_len = select(bot_h * 0.54, bot_h * 0.14, (bi % 2) == 0);
            if (rel_y <= tick_len && abs(px - col_cx) < 0.65) {
                col += vec3<f32>(0.18, 0.048, 0.056);
            }
        }
        let bot_cov = load_top_bot_ink(ix, by_ink);
        if (bot_cov > 0.01) {
            let is_ol = px >= ov_x0 - 4.0 && px < rl_x0;
            let is_unit = px < gx0 || px >= rl_x0;
            let lbl_c = select(
                select(graticule_hi * 1.08, amber_lit * 1.05, is_unit),
                ruby_lit * 1.24,
                is_ol,
            );
            col = mix(col, lbl_c, bot_cov);
        }
    }

    // Smoked burgundy acrylic glass subtle top brow attenuation
    let brow = smoothstep(0.0, max(top_h * 0.35, 8.0), py);
    col *= mix(0.86, 1.0, brow);

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0));
}
