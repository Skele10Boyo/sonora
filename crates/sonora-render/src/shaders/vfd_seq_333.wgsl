// Bespoke 3-Plane Dual 10+10 True-Stereo VFD Compute Shader
// 1989 Sony SEQ-333ES Computerized Equalizer / Real-Time Analyzer
// Compiled with GROUP0_WGSL_HEADER prepended (uses sonora_iso31_lrhp & sonora_transient_punch).
//   Mode 0: Dual 10+10 True-Stereo RTA + L/R EQ Curve Overlay
//   Mode 1: Dual 10+10 True-Stereo RTA Only
//   Mode 2: Precision Dual 10+10 L/R EQ Curve & Peak Envelope

struct VfdSeq333Uniform {
    canvas: vec4<f32>,         // [total_w, total_h, top_strip_h, bot_strip_h]
    horiz_a: vec4<f32>,        // [left_grid_x0, left_grid_w, ladder_x0, ladder_w]
    horiz_b: vec4<f32>,        // [right_grid_x0, right_grid_w, grid_y0, grid_h]
    state_a: vec4<f32>,        // [header_rule_y, dimmer_gain, phosphor_gain, selected_band]
    state_b: vec4<f32>,        // [display_mode, eq_routing, character_rev_01, eq_ch_mode]
    tuning: vec4<f32>,         // [silent_gate, punch, is_bare_01, 0.0]
    char_badge_rect: vec4<f32>,// [x0, y0, x1, y1]
    levels_l: array<vec4<f32>, 3>,
    levels_r: array<vec4<f32>, 3>,
    peaks_l: array<vec4<f32>, 3>,
    peaks_r: array<vec4<f32>, 3>,
    eq_l_db: array<vec4<f32>, 3>,
    eq_r_db: array<vec4<f32>, 3>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdSeq333Uniform;
@group(1) @binding(2) var t_top_bot_ink: texture_2d<f32>;
@group(1) @binding(3) var t_ladder_ink: texture_2d<f32>;

const NUM_BANDS: i32 = 10;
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

fn srgb_to_hdr(c: vec3<f32>) -> vec3<f32> {
    let lin = vec3<f32>(srgb_ch_to_lin(c.r), srgb_ch_to_lin(c.g), srgb_ch_to_lin(c.b));
    return vec3<f32>(aces_inv_ch(lin.r), aces_inv_ch(lin.g), aces_inv_ch(lin.b));
}

fn phosphor_hdr(c_srgb: vec3<f32>, gain: f32) -> vec3<f32> {
    return vec3<f32>(srgb_ch_to_lin(c_srgb.r), srgb_ch_to_lin(c_srgb.g), srgb_ch_to_lin(c_srgb.b)) * gain;
}

fn read10(arr: array<vec4<f32>, 3>, i: i32) -> f32 {
    let idx = clamp(i, 0, 9);
    let grp = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(grp.x); }
    if (lane == 1) { return safe_fin(grp.y); }
    if (lane == 2) { return safe_fin(grp.z); }
    return safe_fin(grp.w);
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn seg_dist(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let t = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0e-6), 0.0, 1.0);
    return length(pa - ba * t);
}

// Analytical 1:1 physical-pixel hexagonal wire anode mesh distance.
fn hex_mesh_edge_dist(p_in: vec2<f32>) -> f32 {
    let r = vec2<f32>(1.0, 1.7320508);
    let h = r * 0.5;
    let a = p_in - r * floor(p_in / r + vec2<f32>(0.5));
    let b = (p_in - h) - r * floor((p_in - h) / r + vec2<f32>(0.5));
    let gv = select(b, a, dot(a, a) < dot(b, b));
    let ag = abs(gv);
    return 0.5 - max(dot(ag, normalize(r)), ag.x);
}

fn load_top_bot_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_top_bot_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_top_bot_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn load_ladder_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_ladder_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_ladder_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn eq_db_to_row(db_val: f32) -> i32 {
    return clamp(i32(round((clamp(db_val, -12.0, 12.0) + 12.0) / 24.0 * f32(NUM_SEGS - 1))), 0, NUM_SEGS - 1);
}

fn eq_db_to_y(db_val: f32, gy0: f32, gh: f32) -> f32 {
    let seg_h = gh / f32(NUM_SEGS);
    let r = (clamp(db_val, -12.0, 12.0) + 12.0) / 24.0 * f32(NUM_SEGS - 1);
    return gy0 + gh - (r + 0.5) * seg_h;
}

fn live_band_iso_floor(bi: i32, is_right: bool, gate: f32) -> f32 {
    if (gate <= 1.0e-4) { return 0.0; }
    let i31 = clamp(bi * 3, 0, 30);
    let lr = sonora_iso31_lrhp(i31);
    let raw = select(lr.r, lr.g, is_right);
    if (raw <= 1.0e-5) { return 0.0; }
    let db = 20.0 * log(raw) / log(10.0);
    return clamp((db + 64.0) / 58.0, 0.0, 1.0) * gate;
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
    phos_g: f32,
    gate: f32,
    punch: f32,
    disp_mode: i32,
    eq_visible: bool,
    eq_bypassed: bool,
    eq_ch_mode: i32,
    sel_band: i32,
    bg_base: vec3<f32>,
) -> vec3<f32> {
    let lx = px - gx0;
    let ly = py - gy0;
    let band_w = gw / f32(NUM_BANDS);
    let seg_h = gh / f32(NUM_SEGS);

    let bi = clamp(i32(floor(lx / band_w)), 0, NUM_BANDS - 1);
    let col_lx = lx - f32(bi) * band_w;

    let row_from_top = i32(floor(ly / seg_h));
    let row = clamp(NUM_SEGS - 1 - row_from_top, 0, NUM_SEGS - 1);
    let seg_ly = ly - f32(row_from_top) * seg_h;

    let level_cpu = clamp(select(read10(u_vfd.levels_l, bi), read10(u_vfd.levels_r, bi), is_right), 0.0, 1.0);
    let iso_snap = live_band_iso_floor(bi, is_right, gate) * 0.14;
    let level = select(0.0, clamp(max(level_cpu, iso_snap), 0.0, 1.0), gate > 1.0e-4 && level_cpu >= 0.008);
    let peak_cpu = clamp(select(read10(u_vfd.peaks_l, bi), read10(u_vfd.peaks_r, bi), is_right), level, 1.0);
    let peak = select(0.0, peak_cpu, gate > 1.0e-4 && peak_cpu >= 0.02);

    let eq_val_db = select(read10(u_vfd.eq_l_db, bi), read10(u_vfd.eq_r_db, bi), is_right);
    let eq_row = eq_db_to_row(eq_val_db);

    let show_spec = disp_mode != 2;
    let show_peak_env = disp_mode != 1;
    var lit_rows = i32(floor(level * f32(NUM_SEGS) + 0.05));
    if (level < 0.02) { lit_rows = 0; }

    var peak_row = -1;
    let pk_count = i32(floor(peak * f32(NUM_SEGS) + 0.05));
    if (show_peak_env && peak >= 0.02 && pk_count > 0) {
        peak_row = min(pk_count - 1, NUM_SEGS - 1);
    }

    // Sony ES SEQ-333ES Phosphor Palette: Ice-Aqua (#4EF2E4) + Vermilion-Amber (#FF6438)
    let ice_aqua = phosphor_hdr(vec3<f32>(0.306, 0.949, 0.894), 1.62);
    let white_aqua = phosphor_hdr(vec3<f32>(0.918, 1.000, 0.988), 1.92);
    let verm_amber = phosphor_hdr(vec3<f32>(1.000, 0.392, 0.220), 1.68);
    let verm_hot = phosphor_hdr(vec3<f32>(1.000, 0.560, 0.300), 1.95);
    let unlit_seg = vec3<f32>(0.0018, 0.0092, 0.0120);

    var out_c = bg_base;

    // Subtle static 0 dB hairline & 4 dB graticule ticks
    let y_zero = gy0 + gh - (10.5 * seg_h);
    if (abs(py - y_zero) < 0.70 && ((i32(px) & 7) < 4)) {
        out_c += verm_amber * 0.065 * dim_g;
    }

    // Vertical signal-excited column hairline (zero energy in silence)
    if (col_lx < 0.75 || col_lx > band_w - 0.75) {
        let grat_i = 0.014 + 0.050 * level * gate;
        out_c += ice_aqua * grat_i * dim_g;
    }

    // Connecting EQ curve spline guide across adjacent bands (vermilion-amber)
    if (eq_visible && !eq_bypassed) {
        let p_cur = vec2<f32>(px, py);
        let b_cx = gx0 + (f32(bi) + 0.5) * band_w;
        let b_cy = eq_db_to_y(eq_val_db, gy0, gh);
        var d_line = 999.0;
        if (bi > 0) {
            let p_prev_db = select(read10(u_vfd.eq_l_db, bi - 1), read10(u_vfd.eq_r_db, bi - 1), is_right);
            let p_prev = vec2<f32>(b_cx - band_w, eq_db_to_y(p_prev_db, gy0, gh));
            d_line = min(d_line, seg_dist(p_cur, p_prev, vec2<f32>(b_cx, b_cy)));
        }
        if (bi < NUM_BANDS - 1) {
            let p_next_db = select(read10(u_vfd.eq_l_db, bi + 1), read10(u_vfd.eq_r_db, bi + 1), is_right);
            let p_next = vec2<f32>(b_cx + band_w, eq_db_to_y(p_next_db, gy0, gh));
            d_line = min(d_line, seg_dist(p_cur, vec2<f32>(b_cx, b_cy), p_next));
        }
        let line_w = max(1.0, band_w * 0.025);
        if (d_line < line_w + 1.5) {
            let lm = (1.0 - smoothstep(line_w * 0.35, line_w * 1.15, d_line)) * 0.62;
            out_c += verm_amber * lm * dim_g * phos_g;
        }
    }

    // Mode 2 precision peak envelope hairline
    if (disp_mode == 2 && peak >= 0.02 && gate > 1.0e-4) {
        let py_pk = gy0 + gh - peak * gh;
        let d_pk = abs(py - py_pk);
        if (d_pk < 1.8 && col_lx > band_w * 0.08 && col_lx < band_w * 0.92) {
            let pm = 1.0 - smoothstep(0.4, 1.8, d_pk);
            out_c = mix(out_c, white_aqua * 1.15 * dim_g * phos_g, pm);
        }
    }

    // Discrete rounded vacuum-fluorescent anode segment geometry
    let gap_x = max(band_w * 0.125, 1.8);
    let gap_y = max(seg_h * 0.20, 1.3);
    let seg_hw = max(band_w * 0.5 - gap_x, 1.8);
    let seg_hh = max(seg_h * 0.5 - gap_y, 1.1);
    let seg_r = clamp(min(seg_hw, seg_hh) * 0.26, 0.5, 2.8);
    let p_seg = vec2<f32>(col_lx - band_w * 0.5, seg_ly - seg_h * 0.5);
    let d_seg = sd_round_box(p_seg, vec2<f32>(seg_hw, seg_hh), seg_r);

    let is_lit = show_spec && row < lit_rows;
    let is_peak = show_spec && (row == peak_row) && peak_row >= 0;
    let is_eq = eq_visible && (row == eq_row);
    let ch_active = (eq_ch_mode == 0) || (eq_ch_mode == 1 && !is_right) || (eq_ch_mode == 2 && is_right);
    let is_sel = eq_visible && ch_active && (bi == sel_band);

    if (d_seg < 0.75) {
        let sm = 1.0 - smoothstep(-0.5, 0.5, d_seg);
        let row_t = f32(row) / f32(NUM_SEGS - 1);
        let p_f = floor(vec2<f32>(px, py));
        let h1 = fract(sin(dot(p_f, vec2<f32>(12.9898, 78.233))) * 43758.5453);
        let h2 = fract(sin(dot(floor(p_f * 0.5), vec2<f32>(39.346, 11.135))) * 24634.6345);
        let zno = 0.94 + 0.12 * (0.65 * h1 + 0.35 * h2);
        let split_mul = select(1.0, 0.30, abs(p_seg.x) < max(band_w * 0.018, 0.65) && band_w > 24.0);

        var seg_c = unlit_seg;
        if (is_lit) {
            let core_f = smoothstep(0.0, 1.0, 1.0 - abs(p_seg.y) / max(seg_hh, 1.0));
            let hdr_g = mix(0.88, 1.24, row_t) * (1.0 + 0.16 * punch) * dim_g * phos_g;
            let base_lit = mix(ice_aqua, white_aqua, 0.18 * row_t * core_f);
            seg_c = base_lit * hdr_g * split_mul * zno;
        }
        if (is_peak && !is_eq) {
            seg_c = white_aqua * 1.18 * dim_g * phos_g * zno;
        }
        if (is_eq) {
            let eq_base = select(verm_amber, verm_hot, is_sel);
            let eq_g = select(0.76, 1.02, is_sel) * select(1.0, 0.35, eq_bypassed) * dim_g * phos_g;
            if (is_lit || is_peak) {
                let inner = abs(p_seg.y) < seg_hh * 0.68 && abs(p_seg.x) < seg_hw * 0.88;
                seg_c = select(seg_c, eq_base * eq_g * zno, inner);
            } else {
                let pill_core = exp(-pow(p_seg.y / max(seg_hh * 0.78, 1.0), 2.0));
                seg_c = mix(unlit_seg, eq_base * eq_g * (0.85 + 0.30 * pill_core) * zno, select(0.88, 1.0, is_sel));
            }
        }
        out_c = mix(out_c, seg_c, sm);
    }

    // Active band static vermilion-amber cursor bracket [ ]
    if (is_sel && row == eq_row) {
        let br_x_l = gap_x * 0.36;
        let br_x_r = band_w - gap_x * 0.36;
        let stroke = max(1.0, min(2.0, band_w * 0.025));
        let in_v = abs(p_seg.y) <= seg_hh + max(gap_y * 0.52, 1.0);
        let at_l = abs(col_lx - br_x_l) <= stroke * 0.65 && in_v;
        let at_r = abs(col_lx - br_x_r) <= stroke * 0.65 && in_v;
        let tick_y = abs(abs(p_seg.y) - (seg_hh + max(gap_y * 0.52, 1.0))) <= stroke * 0.60;
        let at_tick = tick_y && (col_lx <= br_x_l + max(3.5, band_w * 0.07) || col_lx >= br_x_r - max(3.5, band_w * 0.07));
        if (at_l || at_r || at_tick) {
            out_c = max(out_c, verm_hot * 0.96 * dim_g * phos_g);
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
    let dim_g = clamp(u_vfd.state_a.y, 0.25, 1.15);
    let phos_g = clamp(u_vfd.state_a.z, 0.40, 1.75);
    let sel_band = i32(round(u_vfd.state_a.w));

    let disp_mode = i32(round(u_vfd.state_b.x));
    let eq_routing = i32(round(u_vfd.state_b.y)); // 0=EQ, 1=AEQ, 2=OFF
    let char_rev = u_vfd.state_b.z > 0.5;
    let eq_ch_mode = i32(round(u_vfd.state_b.w)); // 0=L·R, 1=L, 2=R

    let gate = clamp(u_vfd.tuning.x, 0.0, 1.0);
    let punch = clamp(max(u_vfd.tuning.y, sonora_transient_punch()), 0.0, 1.0) * gate;
    let eq_bypassed = eq_routing == 2;
    let eq_visible = disp_mode != 1;

    // Plane 1: Deep smoked dark mineral-glass cavity (#040708)
    let bg_base = srgb_to_hdr(vec3<f32>(0.0157, 0.0275, 0.0314));
    let uv = vec2<f32>(px / tw, py / th);
    let vig = 1.0 - 0.20 * pow(length((uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(1.25, 1.45)), 2.0);
    var col = bg_base * clamp(vig, 0.70, 1.0);

    // Plane 2: 5 static 680 nm tungsten cathode filament hairlines (zero flicker)
    var fil_sum = 0.0;
    for (var fk = 0; fk < 5; fk = fk + 1) {
        let fy = gy0 + gh * (f32(fk) + 1.0) / 6.0;
        let fd = (py - fy) / 0.90;
        fil_sum += exp(-fd * fd);
    }
    col += min(vec3<f32>(0.011, 0.002, 0.001) * fil_sum, vec3<f32>(0.011, 0.002, 0.001));

    // Glass-tube subtle perimeter hairline
    let tube_bdr = min(min(px, tw - px), min(py, th - py));
    if (tube_bdr < 1.5) {
        col += vec3<f32>(0.020, 0.072, 0.078) * dim_g * (1.0 - smoothstep(0.0, 1.5, tube_bdr));
    }

    let ice_aqua = phosphor_hdr(vec3<f32>(0.306, 0.949, 0.894), 1.38);
    let verm_amber = phosphor_hdr(vec3<f32>(1.000, 0.392, 0.220), 1.42);
    let dim_off = vec3<f32>(0.008, 0.024, 0.028);

    // Top Annunciator Strip: [INPUT], [EQ/AEQ/OFF], [CHARACTER], Ticker, [MODE], [MEM]
    if (py < top_h) {
        let tb_cov = load_top_bot_ink(ix, iy);
        let cb = u_vfd.char_badge_rect;
        let c_cx = (cb.x + cb.z) * 0.5;
        let c_cy = (cb.y + cb.w) * 0.5;
        let d_cb = sd_round_box(vec2<f32>(px - c_cx, py - c_cy), vec2<f32>((cb.z - cb.x) * 0.5, (cb.w - cb.y) * 0.5), 2.5);
        if (d_cb < 1.2) {
            let bdr = 1.0 - smoothstep(0.0, 0.85, abs(d_cb));
            let bc = select(dim_off * 1.4, verm_amber * 1.05 * dim_g * phos_g, char_rev);
            if (char_rev && d_cb < 0.0) {
                col += verm_amber * 0.14 * dim_g;
            }
            col = mix(col, bc, bdr);
            if (tb_cov > 0.01) {
                let gc = select(dim_off * 1.6, verm_amber * 1.22 * dim_g * phos_g, char_rev);
                col = mix(col, gc, tb_cov);
            }
        } else if (tb_cov > 0.01) {
            let is_right_grp = px > rg_x0 + rg_w * 0.35;
            let is_left_grp = px < lg_x0 + lg_w * 0.65;
            let ink_c = select(
                ice_aqua * 0.92 * dim_g,
                select(ice_aqua * 1.05 * dim_g, verm_amber * 0.98 * dim_g, is_left_grp && eq_routing != 2),
                is_right_grp || is_left_grp,
            );
            col = mix(col, ink_c, tb_cov);
        }
        if (abs(py - hrule_y) < 0.75 && px >= lg_x0 && px <= rg_x0 + rg_w) {
            col += ice_aqua * 0.18 * dim_g;
        }
    }

    // Dual 10+10 True-Stereo Grids & Center dB Calibration Ladder
    if (py >= gy0 && py < gy0 + gh) {
        if (px >= lg_x0 && px < lg_x0 + lg_w) {
            let bg_b = col;
            col = eval_bank_pixel(px, py, lg_x0, lg_w, gy0, gh, false, dim_g, phos_g, gate, punch, disp_mode, eq_visible, eq_bypassed, eq_ch_mode, sel_band, bg_b);
            if (py - 1.5 >= gy0) {
                let gsrc = eval_bank_pixel(px, py - 1.5, lg_x0, lg_w, gy0, gh, false, dim_g, phos_g, gate, punch, disp_mode, eq_visible, eq_bypassed, eq_ch_mode, sel_band, bg_b);
                let ld = max(gsrc - bg_b, vec3<f32>(0.0));
                col += 0.042 * ld * step(0.28, max(ld.r, max(ld.g, ld.b)));
            }
        } else if (px >= rg_x0 && px < rg_x0 + rg_w) {
            let bg_b = col;
            col = eval_bank_pixel(px, py, rg_x0, rg_w, gy0, gh, true, dim_g, phos_g, gate, punch, disp_mode, eq_visible, eq_bypassed, eq_ch_mode, sel_band, bg_b);
            if (py - 1.5 >= gy0) {
                let gsrc = eval_bank_pixel(px, py - 1.5, rg_x0, rg_w, gy0, gh, true, dim_g, phos_g, gate, punch, disp_mode, eq_visible, eq_bypassed, eq_ch_mode, sel_band, bg_b);
                let ld = max(gsrc - bg_b, vec3<f32>(0.0));
                col += 0.042 * ld * step(0.28, max(ld.r, max(ld.g, ld.b)));
            }
        } else if (px >= ld_x0 && px < ld_x0 + ld_w) {
            let lx = ix - i32(ld_x0);
            let ly = iy - i32(gy0);
            let seg_h = gh / f32(NUM_SEGS);
            let row_from_top = i32(floor((py - gy0) / seg_h));
            let row = clamp(NUM_SEGS - 1 - row_from_top, 0, NUM_SEGS - 1);
            let row_cy = gy0 + gh - (f32(row) + 0.5) * seg_h;
            let is_major = row == 0 || row == 3 || row == 7 || row == 10 || row == 13 || row == 17 || row == 20;
            let tick_len = select(max(ld_w * 0.05, 2.5), max(ld_w * 0.11, 5.0), is_major);
            let local_x = px - ld_x0;
            if (abs(py - row_cy) < select(0.55, 0.80, is_major) && (local_x < tick_len || local_x > ld_w - tick_len)) {
                col = max(col, verm_amber * select(0.24, 0.84, is_major) * dim_g);
            }
            if (abs(local_x - 1.0) < 0.6 || abs(local_x - (ld_w - 1.0)) < 0.6) {
                col += verm_amber * 0.12 * dim_g;
            }
            let ld_cov = load_ladder_ink(lx, ly);
            if (ld_cov > 0.01) {
                col = mix(col, verm_amber * 0.94 * dim_g, ld_cov);
            }
        }
    }

    // Bottom Strip: 31.5 .. 16k Hz Band Labels + L / R Channel Markers
    if (py >= gy0 + gh && bot_h > 0.0) {
        let by_ink = i32(top_h) + (iy - i32(gy0 + gh));
        let bot_cov = load_top_bot_ink(ix, by_ink);
        if (bot_cov > 0.01) {
            let is_ch = px < lg_x0 || px >= rg_x0 + rg_w;
            let lbl_c = select(ice_aqua * 0.88 * dim_g, verm_amber * 0.96 * dim_g, is_ch);
            col = mix(col, lbl_c, bot_cov);
        }
    }

    // Plane 3: Hexagonal anode mesh micro-occlusion & smoked mineral-glass brow shadow
    let hex_d = hex_mesh_edge_dist(vec2<f32>(px * 0.29, py * 0.29));
    let wire = 1.0 - smoothstep(0.0, 0.11, hex_d);
    col *= (1.0 - wire * 0.11);
    col *= mix(0.84, 1.0, smoothstep(0.0, max(top_h * 0.35, 8.0), py));

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(12.0)), 1.0));
}
