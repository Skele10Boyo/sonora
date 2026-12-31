// Bespoke 1:1 Native-Pixel Dual-Stereo 7-Band Cyan & Vermilion VFD Compute Shader
// Sony SEQ-711 Programmable Dual-Stereo Graphic Equalizer (up to 8192x4320 Rgba16Float)

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct VfdSeq711Uniform {
    canvas: vec4<f32>,        // [total_w, total_h, top_strip_h, bot_strip_h]
    horiz_a: vec4<f32>,       // [left_grid_x0, left_grid_w, ladder_x0, ladder_w]
    horiz_b: vec4<f32>,       // [right_grid_x0, right_grid_w, grid_y0, grid_h]
    state_a: vec4<f32>,       // [header_rule_y, dimmer_gain, active_memory, selected_band]
    state_b: vec4<f32>,       // [display_mode, eq_on_01, peak_hold_on_01, cursor_highlight_01]
    tuning: vec4<f32>,        // [phosphor_core, graticule_exc, anode_mesh, is_bare_01]
    levels_l: array<vec4<f32>, 2>,
    levels_r: array<vec4<f32>, 2>,
    peaks_l: array<vec4<f32>, 2>,
    peaks_r: array<vec4<f32>, 2>,
    eq_db: array<vec4<f32>, 2>,
    mem_boxes: array<vec4<f32>, 5>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdSeq711Uniform;
@group(1) @binding(2) var t_top_bot_ink: texture_2d<f32>;
@group(1) @binding(3) var t_ladder_ink: texture_2d<f32>;

const NUM_SEGS: i32 = 21;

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

fn read7(arr: array<vec4<f32>, 2>, i: i32) -> f32 {
    let idx = clamp(i, 0, 6);
    if (idx < 4) {
        return safe_fin(arr[0][idx]);
    }
    return safe_fin(arr[1][idx - 4]);
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

// Analytical 1:1 physical-pixel hexagonal wire anode mesh distance.
fn hex_mesh_edge_dist(p: vec2<f32>) -> f32 {
    let r = vec2<f32>(1.0, 1.7320508);
    let h = r * 0.5;
    let a = p - r * floor(p / r + vec2<f32>(0.5));
    let b = (p - h) - r * floor((p - h) / r + vec2<f32>(0.5));
    let gv = select(b, a, dot(a, a) < dot(b, b));
    let ag = abs(gv);
    return 0.5 - max(dot(ag, normalize(r)), ag.x);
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

fn eval_bank_pixel(
    px: f32,
    py: f32,
    gx0: f32,
    gw: f32,
    gy0: f32,
    gh: f32,
    is_right: bool,
    dim_g: f32,
    core_ctrl: f32,
    grid_ctrl: f32,
    show_spec: bool,
    eq_visible: bool,
    peak_hold_on: bool,
    cursor_hl: bool,
    sel_band: i32,
    bg_base: vec3<f32>,
) -> vec3<f32> {
    let lx = px - gx0;
    let ly = py - gy0;
    let band_w = gw / 7.0;
    let seg_h = gh / f32(NUM_SEGS);

    let bi = clamp(i32(floor(lx / band_w)), 0, 6);
    let col_lx = lx - f32(bi) * band_w;

    // Row 0 = bottom (-12 dB), row 20 = top (+12 dB)
    let row_from_top = i32(floor(ly / seg_h));
    let row = clamp(NUM_SEGS - 1 - row_from_top, 0, NUM_SEGS - 1);
    let seg_ly = ly - f32(row_from_top) * seg_h;

    let level = clamp(select(read7(u_vfd.levels_l, bi), read7(u_vfd.levels_r, bi), is_right), 0.0, 1.0);
    let peak = clamp(select(read7(u_vfd.peaks_l, bi), read7(u_vfd.peaks_r, bi), is_right), level, 1.0);
    let eq_val_db = clamp(read7(u_vfd.eq_db, bi), -12.0, 12.0);
    let eq_row = clamp(i32(round((eq_val_db + 12.0) / 24.0 * f32(NUM_SEGS - 1))), 0, NUM_SEGS - 1);

    // Exact 0 lit bars & 0 peak caps during silence (< 0.02).
    var lit_rows = i32(floor(level * f32(NUM_SEGS) + 0.05));
    if (level < 0.02) {
        lit_rows = 0;
    }
    var peak_row = -1;
    let pk_count = i32(floor(peak * f32(NUM_SEGS) + 0.05));
    if (peak_hold_on && peak >= 0.02 && pk_count > 0) {
        peak_row = min(pk_count - 1, NUM_SEGS - 1);
    }

    // Phosphor linear HDR palette (bloom threshold > 1.15)
    let ice_cyan = vec3<f32>(0.072, 0.888, 1.000);   // #4CF2FF
    let ice_white = vec3<f32>(0.855, 0.972, 1.000);  // #EEFCFF
    let vermilion = vec3<f32>(1.000, 0.112, 0.042);  // #FF5E3A
    let verm_hot = vec3<f32>(1.000, 0.300, 0.120);
    let unlit_seg = vec3<f32>(0.0020, 0.0110, 0.0155); // <= 0.024 linear

    // Subtle 0 dB dotted datum line across the analyzer behind segments
    var out_c = bg_base;
    let y_zero = gy0 + gh - (10.5 * seg_h);
    if (abs(py - y_zero) < 0.75 && ((i32(px) & 7) < 4)) {
        out_c += vec3<f32>(0.08, 0.032, 0.016) * (0.35 + 0.35 * grid_ctrl) * dim_g;
    }

    // Subtle signal-excited vertical grid hairline between columns (0 oscillation in silence)
    if (col_lx < 0.8 || col_lx > band_w - 0.8) {
        let grat_i = 0.018 + 0.055 * level * grid_ctrl;
        out_c += vec3<f32>(0.04, 0.24, 0.28) * grat_i * dim_g;
    }

    // Discrete rounded anode segment with crisp dark physical-pixel vacuum gaps
    let gap_x = max(band_w * 0.115, 2.2);
    let gap_y = max(seg_h * 0.19, 1.6);
    let seg_hw = max(band_w * 0.5 - gap_x, 2.0);
    let seg_hh = max(seg_h * 0.5 - gap_y, 1.2);
    let seg_r = clamp(min(seg_hw, seg_hh) * 0.24, 0.6, 3.0);
    let p_seg = vec2<f32>(col_lx - band_w * 0.5, seg_ly - seg_h * 0.5);
    let d_seg = sd_round_box(p_seg, vec2<f32>(seg_hw, seg_hh), seg_r);

    // Subtle twin-anode vertical split groove down the center of wide segments
    let split_hw = max(band_w * 0.018, 0.75);
    let in_split = abs(p_seg.x) < split_hw;

    let is_lit = show_spec && row < lit_rows;
    let is_peak = show_spec && (row == peak_row) && peak_row >= 0;
    let is_eq = eq_visible && (row == eq_row);
    let is_sel = cursor_hl && eq_visible && (bi == sel_band);

    if (d_seg < 0.75) {
        let sm = 1.0 - smoothstep(-0.5, 0.5, d_seg);
        let row_t = f32(row) / f32(NUM_SEGS - 1);
        let split_mul = select(1.0, 0.26, in_split && band_w > 22.0);
        let p_f = floor(vec2<f32>(px, py));
        let h1 = fract(sin(dot(p_f, vec2<f32>(12.9898, 78.233))) * 43758.5453);
        let h2 = fract(sin(dot(floor(p_f * 0.5), vec2<f32>(39.346, 11.135))) * 24634.6345);
        let zno = 0.94 + 0.12 * (0.65 * h1 + 0.35 * h2);

        var seg_c = unlit_seg;
        if (is_lit) {
            let hdr_g = mix(1.45, 1.72, row_t) * dim_g;
            let core_boost = 1.0 + 0.16 * core_ctrl * smoothstep(0.0, 1.0, 1.0 - abs(p_seg.y) / max(seg_hh, 1.0));
            let base_lit = mix(ice_cyan, ice_white, 0.10 * core_ctrl * row_t);
            seg_c = base_lit * hdr_g * core_boost * split_mul * zno;
        }
        if (is_peak && !is_eq) {
            let pk_mul = select(1.0, 0.52, in_split && band_w > 22.0);
            seg_c = ice_white * 1.78 * dim_g * pk_mul * zno;
        }

        // Vermilion-orange EQ target curve bar blends cleanly over/through cyan spectrum bars
        if (is_eq) {
            let eq_boost = select(1.52, 1.70, is_sel) * dim_g;
            if (is_lit || is_peak) {
                // Keep unmistakable vermilion inner band while framing cyan/white side rims
                let inner_eq = abs(p_seg.y) < seg_hh * 0.66 && abs(p_seg.x) < seg_hw * 0.88;
                if (inner_eq) {
                    seg_c = mix(vermilion, verm_hot, select(0.18, 0.42, is_sel)) * eq_boost * zno;
                } else {
                    seg_c = select(ice_cyan * 1.50 * dim_g, ice_white * 1.78 * dim_g, is_peak) * zno;
                }
            } else {
                let eq_core = exp(-pow(p_seg.y / max(seg_hh * 0.78, 1.0), 2.0));
                seg_c = mix(vermilion, verm_hot, 0.25 * eq_core + select(0.0, 0.22, is_sel)) * eq_boost * zno;
            }
        }
        out_c = mix(out_c, seg_c, sm);
    }

    // Static brightened vermilion cursor bracket [ ] flanking the selected band's EQ row
    // (zero temporal oscillation so silence frames match bit-for-bit).
    if (is_sel && row == eq_row) {
        let br_x_l = gap_x * 0.42;
        let br_x_r = band_w - gap_x * 0.42;
        let stroke = max(1.0, min(2.0, band_w * 0.022));
        let in_v_span = abs(p_seg.y) <= seg_hh + max(gap_y * 0.52, 1.2);
        let at_l = abs(col_lx - br_x_l) <= stroke * 0.65 && in_v_span;
        let at_r = abs(col_lx - br_x_r) <= stroke * 0.65 && in_v_span;
        let tick_y = abs(abs(p_seg.y) - (seg_hh + max(gap_y * 0.52, 1.2))) <= stroke * 0.60;
        let at_tick = tick_y && (col_lx <= br_x_l + max(3.5, band_w * 0.06) || col_lx >= br_x_r - max(3.5, band_w * 0.06));
        if (at_l || at_r || at_tick) {
            out_c = max(out_c, verm_hot * 1.56 * dim_g);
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

    let tw = max(u_vfd.canvas.x, 1.0);
    let th = max(u_vfd.canvas.y, 1.0);
    let top_h = u_vfd.canvas.z;
    let bot_h = u_vfd.canvas.w;

    let lg_x0 = u_vfd.horiz_a.x;
    let lg_w = u_vfd.horiz_a.y;
    let ld_x0 = u_vfd.horiz_a.z;
    let ld_w = u_vfd.horiz_a.w;
    let rg_x0 = u_vfd.horiz_b.x;
    let rg_w = u_vfd.horiz_b.y;
    let gy0 = u_vfd.horiz_b.z;
    let gh = max(u_vfd.horiz_b.w, 1.0);

    let hrule_y = floor(u_vfd.state_a.x) + 0.5;
    let dim_g = clamp(u_vfd.state_a.y, 0.25, 1.1);
    let active_mem = i32(round(u_vfd.state_a.z));
    let sel_band = i32(round(u_vfd.state_a.w));

    let disp_mode = i32(round(u_vfd.state_b.x));
    let eq_on = u_vfd.state_b.y > 0.5;
    let peak_hold_on = u_vfd.state_b.z > 0.5;
    let cursor_hl = u_vfd.state_b.w > 0.5;

    let core_ctrl = clamp(u_vfd.tuning.x, 0.0, 1.0);
    let grid_ctrl = clamp(u_vfd.tuning.y, 0.0, 1.0);
    let mesh_ctrl = clamp(u_vfd.tuning.z, 0.0, 1.0);

    let show_spec = disp_mode != 2;
    let eq_visible = (disp_mode == 0 && eq_on) || disp_mode == 2;

    // 1. Deep obsidian-teal smoked vacuum-fluorescent cavity (#040709)
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.0157, 0.0275, 0.0353));
    let uv = vec2<f32>(px / tw, py / th);
    let vig = 1.0 - 0.18 * pow(length((uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(1.3, 1.5)), 2.0);
    var col = bg_base * clamp(vig, 0.72, 1.0);

    // Plane 2: 5 static 680 nm tungsten cathode filament hairlines (zero temporal flicker)
    var fil_sum = 0.0;
    for (var fk = 0; fk < 5; fk = fk + 1) {
        let fy = gy0 + gh * (f32(fk) + 1.0) / 6.0;
        let fd = (py - fy) / 0.95;
        fil_sum += exp(-fd * fd);
    }
    col += min(vec3<f32>(0.012, 0.002, 0.001) * fil_sum, vec3<f32>(0.012, 0.002, 0.001));

    // Subtle glass-tube perimeter hairline & outer flank bus rails
    let tube_bdr = min(min(px, tw - px), min(py, th - py));
    if (tube_bdr < 1.5) {
        col += vec3<f32>(0.025, 0.085, 0.095) * dim_g * (1.0 - smoothstep(0.0, 1.5, tube_bdr));
    }
    let l_rail_x = lg_x0 - max(10.0, ld_w * 0.10);
    let r_rail_x = rg_x0 + rg_w + max(10.0, ld_w * 0.10);
    if (py >= gy0 && py <= gy0 + gh && (abs(px - l_rail_x) < 0.75 || abs(px - r_rail_x) < 0.75)) {
        col += vec3<f32>(0.020, 0.095, 0.110) * dim_g;
    }

    // Phosphor palette for chrome/typography
    let ice_cyan = vec3<f32>(0.072, 0.888, 1.000);       // #4CF2FF
    let dim_cyan_off = vec3<f32>(0.006, 0.039, 0.051);   // #133840 (<= 0.05 linear)
    let verm_legend = vec3<f32>(1.000, 0.147, 0.068);    // #FF6B4A
    let verm_ladder = vec3<f32>(1.000, 0.184, 0.088);    // #FF7854

    // 2. Top Status Row (dynamic vermilion-orange legend + M1..M5 boxed cyan indicators + rule)
    if (py < top_h) {
        let tb_cov = load_top_bot_ink(ix, iy);
        // Check M1..M5 hairline boxes first
        var in_any_mem = false;
        for (var mi = 0; mi < 5; mi = mi + 1) {
            let mb = u_vfd.mem_boxes[mi];
            let m_cx = (mb.x + mb.z) * 0.5;
            let m_cy = (mb.y + mb.w) * 0.5;
            let m_hw = (mb.z - mb.x) * 0.5;
            let m_hh = (mb.w - mb.y) * 0.5;
            let d_mb = sd_round_box(vec2<f32>(px - m_cx, py - m_cy), vec2<f32>(m_hw, m_hh), 2.5);
            if (d_mb < 1.2) {
                in_any_mem = true;
                let is_active = mi == active_mem;
                let border_m = 1.0 - smoothstep(0.0, 0.85, abs(d_mb));
                let box_col = select(dim_cyan_off * 1.15, ice_cyan * 1.50 * dim_g, is_active);
                if (is_active && d_mb < 0.0) {
                    col += ice_cyan * 0.045 * dim_g;
                }
                col = mix(col, box_col, border_m);
                if (tb_cov > 0.01) {
                    let glyph_col = select(dim_cyan_off * 1.25, ice_cyan * 1.55 * dim_g, is_active);
                    col = mix(col, glyph_col, tb_cov);
                }
            }
        }
        if (!in_any_mem && tb_cov > 0.01) {
            col = mix(col, verm_legend * 1.44 * dim_g, tb_cov);
        }
        // Crisp 1.0 px horizontal separator rule below top status row
        if (abs(py - hrule_y) < 0.75 && px >= lg_x0 && px <= rg_x0 + rg_w) {
            col += ice_cyan * 0.24 * dim_g;
        }
    }

    // 3. Left & Right Dual-Channel 7-Band Spectrum + Vermilion EQ Curve Grids
    if (py >= gy0 && py < gy0 + gh) {
        if (px >= lg_x0 && px < lg_x0 + lg_w) {
            let bg_bank = col;
            col = eval_bank_pixel(
                px, py, lg_x0, lg_w, gy0, gh, false,
                dim_g, core_ctrl, grid_ctrl, show_spec, eq_visible, peak_hold_on, cursor_hl, sel_band, bg_bank,
            );
            if (py - 1.5 >= gy0) {
                let ghost_src = eval_bank_pixel(
                    px, py - 1.5, lg_x0, lg_w, gy0, gh, false,
                    dim_g, core_ctrl, grid_ctrl, show_spec, eq_visible, peak_hold_on, cursor_hl, sel_band, bg_bank,
                );
                let lit_d = max(ghost_src - bg_bank, vec3<f32>(0.0));
                let lit_mx = max(lit_d.r, max(lit_d.g, lit_d.b));
                col += 0.045 * lit_d * step(0.30, lit_mx);
            }
        } else if (px >= rg_x0 && px < rg_x0 + rg_w) {
            let bg_bank = col;
            col = eval_bank_pixel(
                px, py, rg_x0, rg_w, gy0, gh, true,
                dim_g, core_ctrl, grid_ctrl, show_spec, eq_visible, peak_hold_on, cursor_hl, sel_band, bg_bank,
            );
            if (py - 1.5 >= gy0) {
                let ghost_src = eval_bank_pixel(
                    px, py - 1.5, rg_x0, rg_w, gy0, gh, true,
                    dim_g, core_ctrl, grid_ctrl, show_spec, eq_visible, peak_hold_on, cursor_hl, sel_band, bg_bank,
                );
                let lit_d = max(ghost_src - bg_bank, vec3<f32>(0.0));
                let lit_mx = max(lit_d.r, max(lit_d.g, lit_d.b));
                col += 0.045 * lit_d * step(0.30, lit_mx);
            }
        } else if (px >= ld_x0 && px < ld_x0 + ld_w) {
            // 4. Center Vermilion-Orange Calibration Ladder (+12, +6, 0, -6, -12, dB)
            let lx = ix - i32(ld_x0);
            let ly = iy - i32(gy0);
            let seg_h = gh / f32(NUM_SEGS);
            let rel_y = py - gy0;
            let row_from_top = i32(floor(rel_y / seg_h));
            let row = clamp(NUM_SEGS - 1 - row_from_top, 0, NUM_SEGS - 1);
            let row_cy = gy0 + gh - (f32(row) + 0.5) * seg_h;

            let is_major = row == 0 || row == 5 || row == 10 || row == 15 || row == 20;
            let tick_len = select(max(ld_w * 0.06, 3.0), max(ld_w * 0.13, 6.0), is_major);
            let local_x = px - ld_x0;
            let on_tick = abs(py - row_cy) < select(0.55, 0.85, is_major)
                && (local_x < tick_len || local_x > ld_w - tick_len);
            if (on_tick) {
                let tick_g = select(0.32, 1.38, is_major) * dim_g;
                col = max(col, verm_ladder * tick_g);
            }

            // Subtle vertical center divider edges flanking the dB numerals
            if (abs(local_x - 1.0) < 0.6 || abs(local_x - (ld_w - 1.0)) < 0.6) {
                col += verm_ladder * 0.14 * dim_g;
            }

            let ld_cov = load_ladder_ink(lx, ly);
            if (ld_cov > 0.01) {
                col = mix(col, verm_ladder * 1.38 * dim_g, ld_cov);
            }
        }
    }

    // 5. Bottom Strip: 1:1 63..16k Hz & L / R Channel Legends
    if (py >= gy0 + gh && bot_h > 0.0) {
        let by_ink = i32(top_h) + (iy - i32(gy0 + gh));
        let bot_cov = load_top_bot_ink(ix, by_ink);
        if (bot_cov > 0.01) {
            let is_ch_tag = px < lg_x0 || px >= rg_x0 + rg_w;
            let lbl_col = select(ice_cyan * 1.12 * dim_g, verm_legend * 1.36 * dim_g, is_ch_tag);
            col = mix(col, lbl_col, bot_cov);
        }
    }

    // 6. Subtle 1:1 physical-pixel hexagonal wire anode mesh across the vacuum glass
    let hex_d = hex_mesh_edge_dist(vec2<f32>(px * 0.28, py * 0.28));
    let wire = 1.0 - smoothstep(0.0, 0.11, hex_d);
    let mesh_atten = 1.0 - wire * (0.10 + 0.04 * mesh_ctrl);
    col *= mesh_atten;

    // Gentle smoked-glass inner brow shadow vignette
    let brow = smoothstep(0.0, max(top_h * 0.35, 8.0), py);
    col *= mix(0.84, 1.0, brow);

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0));
}
