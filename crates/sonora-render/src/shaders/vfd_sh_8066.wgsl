// Bespoke 1:1 Native-Pixel 12-Band + 13th FULL RANGE Technics Fluorescent VFD Shader
// 1985 Technics SH-8066 Touch-Sensitive Stereo Graphic Equalizer (up to 8192x4320 Rgba16Float)

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct VfdSh8066Uniform {
    canvas: vec4<f32>,        // [total_w, total_h, top_strip_h, bot_strip_h]
    horiz_a: vec4<f32>,       // [ladder_x0, ladder_w, grid_x0, grid_w]
    horiz_b: vec4<f32>,       // [div_x0, div_w, full_x0, full_w]
    vert: vec4<f32>,          // [grid_y0, grid_h, header_rule_y, band_w]
    state_a: vec4<f32>,       // [active_memory, channel_mode, display_mode, eq_on_01]
    state_b: vec4<f32>,       // [locked_01, eq_blend, dyn_window_db, is_bare_01]
    levels_l: array<vec4<f32>, 4>,
    levels_r: array<vec4<f32>, 4>,
    peaks_l: array<vec4<f32>, 4>,
    peaks_r: array<vec4<f32>, 4>,
    eq_l_db: array<vec4<f32>, 3>,
    eq_r_db: array<vec4<f32>, 3>,
    status_boxes: array<vec4<f32>, 7>,
    mem_boxes: array<vec4<f32>, 8>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdSh8066Uniform;
@group(1) @binding(2) var t_top_bot_ink: texture_2d<f32>;
@group(1) @binding(3) var t_ladder_ink: texture_2d<f32>;

const NUM_SEGS: i32 = 25;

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

fn read13(arr: array<vec4<f32>, 4>, i: i32) -> f32 {
    let idx = clamp(i, 0, 12);
    switch (idx) {
        case 0: { return safe_fin(arr[0].x); }
        case 1: { return safe_fin(arr[0].y); }
        case 2: { return safe_fin(arr[0].z); }
        case 3: { return safe_fin(arr[0].w); }
        case 4: { return safe_fin(arr[1].x); }
        case 5: { return safe_fin(arr[1].y); }
        case 6: { return safe_fin(arr[1].z); }
        case 7: { return safe_fin(arr[1].w); }
        case 8: { return safe_fin(arr[2].x); }
        case 9: { return safe_fin(arr[2].y); }
        case 10: { return safe_fin(arr[2].z); }
        case 11: { return safe_fin(arr[2].w); }
        default: { return safe_fin(arr[3].x); }
    }
}

fn read12(arr: array<vec4<f32>, 3>, i: i32) -> f32 {
    let idx = clamp(i, 0, 11);
    switch (idx) {
        case 0: { return safe_fin(arr[0].x); }
        case 1: { return safe_fin(arr[0].y); }
        case 2: { return safe_fin(arr[0].z); }
        case 3: { return safe_fin(arr[0].w); }
        case 4: { return safe_fin(arr[1].x); }
        case 5: { return safe_fin(arr[1].y); }
        case 6: { return safe_fin(arr[1].z); }
        case 7: { return safe_fin(arr[1].w); }
        case 8: { return safe_fin(arr[2].x); }
        case 9: { return safe_fin(arr[2].y); }
        case 10: { return safe_fin(arr[2].z); }
        default: { return safe_fin(arr[2].w); }
    }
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

fn db_to_row(db_val: f32) -> i32 {
    return clamp(i32(round(db_val + 12.0)), 0, NUM_SEGS - 1);
}

fn eval_bar_pixel(
    px: f32,
    py: f32,
    col_x0: f32,
    col_w: f32,
    gy0: f32,
    gh: f32,
    col_idx: i32,
    is_full: bool,
    ch_mode: i32,
    show_spec: bool,
    eq_visible: bool,
    eq_blend: f32,
    bg_base: vec3<f32>,
) -> vec3<f32> {
    let col_lx = px - col_x0;
    let ly = py - gy0;
    let seg_h = gh / f32(NUM_SEGS);

    // Row 0 = bottom (-12 dB), row 12 = 0 dB, row 24 = top (+12 dB)
    let row_from_top = i32(floor(ly / seg_h));
    let row = clamp(NUM_SEGS - 1 - row_from_top, 0, NUM_SEGS - 1);
    let seg_ly = ly - f32(row_from_top) * seg_h;

    let lv_l = clamp(read13(u_vfd.levels_l, col_idx), 0.0, 1.0);
    let lv_r = clamp(read13(u_vfd.levels_r, col_idx), 0.0, 1.0);
    let pk_l = clamp(read13(u_vfd.peaks_l, col_idx), lv_l, 1.0);
    let pk_r = clamp(read13(u_vfd.peaks_r, col_idx), lv_r, 1.0);

    var level = 0.0;
    var peak = 0.0;
    if (ch_mode == 0) {
        level = lv_l;
        peak = pk_l;
    } else if (ch_mode == 1) {
        level = lv_r;
        peak = pk_r;
    } else {
        level = max(lv_l, lv_r);
        peak = max(pk_l, pk_r);
    }

    // Exact 0 lit spectrum segments & 0 peak caps during silence (< 0.02).
    var lit_rows = i32(floor(level * f32(NUM_SEGS) + 0.05));
    if (level < 0.02) {
        lit_rows = 0;
    }
    var peak_row = -1;
    let pk_count = i32(floor(peak * f32(NUM_SEGS) + 0.05));
    if (peak >= 0.02 && pk_count > 0) {
        peak_row = min(pk_count - 1, NUM_SEGS - 1);
    }

    // Signature 1985 Technics aqua-mint -> turquoise fluorescent phosphor + coral-amber crest
    let aqua_mint = vec3<f32>(0.044, 0.892, 0.655);   // #3CF2D2 linear
    let turquoise = vec3<f32>(0.088, 0.928, 1.000);   // #52F6FF linear
    let coral = vec3<f32>(1.000, 0.128, 0.046);       // #FF643C linear
    let amber = vec3<f32>(1.000, 0.378, 0.042);       // #FFA638 linear
    let unlit_seg = vec3<f32>(0.0020, 0.0110, 0.0105);

    var out_c = bg_base;
    // Subtle 0 dB center reference dashed line (row = 12)
    let y_zero = gy0 + gh - 12.5 * seg_h;
    if (abs(py - y_zero) < 0.75 && ((i32(px) & 7) < 4)) {
        out_c += vec3<f32>(0.065, 0.050, 0.020);
    }

    // Subtle column boundary graticule (static in silence -> zero jitter)
    if (col_lx < 0.75 || col_lx > col_w - 0.75) {
        out_c += vec3<f32>(0.012, 0.048, 0.044);
    }

    // Discrete 1.0 px AA rounded phosphor cell
    let gap_x = max(col_w * select(0.145, 0.115, is_full), 1.8);
    let gap_y = max(seg_h * 0.21, 1.25);
    let seg_hw = max(col_w * 0.5 - gap_x, 1.8);
    let seg_hh = max(seg_h * 0.5 - gap_y, 1.0);
    let seg_r = clamp(min(seg_hw, seg_hh) * 0.28, 0.5, 2.4);
    let p_seg = vec2<f32>(col_lx - col_w * 0.5, seg_ly - seg_h * 0.5);
    let d_seg = sd_round_box(p_seg, vec2<f32>(seg_hw, seg_hh), seg_r);

    let is_lit = show_spec && row < lit_rows;
    let is_peak = show_spec && (row == peak_row) && peak_row >= 0;
    let is_crest = row >= 19; // upper +7..+12 dB crest

    // EQ target dot check (bands 0..11 only; FULL RANGE has no EQ dot)
    var eq_l_row = -1;
    var eq_r_row = -1;
    if (!is_full && eq_visible) {
        eq_l_row = db_to_row(clamp(read12(u_vfd.eq_l_db, col_idx), -12.0, 12.0));
        eq_r_row = db_to_row(clamp(read12(u_vfd.eq_r_db, col_idx), -12.0, 12.0));
    }
    let has_eq_l = !is_full && eq_visible && ch_mode != 1 && row == eq_l_row;
    let has_eq_r = !is_full && eq_visible && ch_mode != 0 && row == eq_r_row;
    let lr_split = ch_mode == 2 && eq_l_row != eq_r_row;

    if (d_seg < 0.75) {
        let sm = 1.0 - smoothstep(-0.5, 0.5, d_seg);
        let row_t = f32(row) / f32(NUM_SEGS - 1);
        let p_f = floor(vec2<f32>(px, py));
        let h1 = fract(sin(dot(p_f, vec2<f32>(12.9898, 78.233))) * 43758.5453);
        let h2 = fract(sin(dot(floor(p_f * 0.5), vec2<f32>(39.346, 11.135))) * 24634.6345);
        let zno = 0.94 + 0.12 * (0.65 * h1 + 0.35 * h2);
        var seg_c = unlit_seg;

        if (is_lit) {
            let v_core = 1.0 + 0.14 * smoothstep(0.0, 1.0, 1.0 - abs(p_seg.y) / max(seg_hh, 1.0));
            if (is_crest) {
                let crest_t = f32(row - 19) / 5.0;
                seg_c = mix(amber, coral, crest_t) * mix(1.52, 1.68, crest_t) * v_core * zno;
            } else {
                let base_g = mix(1.46, 1.72, row_t / 0.78);
                let base_col = mix(aqua_mint, turquoise, clamp(row_t * 0.85, 0.0, 1.0));
                let full_tint = select(base_col, mix(base_col, turquoise, 0.35), is_full);
                seg_c = full_tint * base_g * v_core * zno;
            }
        }
        if (is_peak) {
            seg_c = mix(amber, coral, 0.42) * 1.68 * zno;
        }

        // Authentic SH-8066 Dot-EQ overlay:
        // In L·R mode when L != R, Left dot glows bright phosphor while Right renders as a dim/amber companion dot!
        if (has_eq_l || has_eq_r) {
            let eq_g_boost = mix(0.84, 1.08, eq_blend);
            let inner_dot = abs(p_seg.y) < seg_hh * 0.76 && abs(p_seg.x) < seg_hw * 0.82;
            if (has_eq_l) {
                let l_col = select(amber * 1.56 * eq_g_boost, vec3<f32>(0.92, 1.00, 0.94) * 1.66 * eq_g_boost, is_lit || lr_split) * zno;
                if (inner_dot || !is_lit) {
                    seg_c = l_col;
                }
            } else if (has_eq_r) {
                // Dim/amber companion dot when L·R differ; bright when R-only mode is selected
                let r_col = select(
                    mix(amber, coral, 0.25) * 1.56 * eq_g_boost,
                    amber * 0.84,
                    lr_split,
                ) * zno;
                if (inner_dot || !is_lit) {
                    seg_c = r_col;
                }
            }
        }

        out_c = mix(out_c, seg_c, sm);
    }

    // Crisp outer diamond/bracket highlight around active dot-EQ row when in EQ LEVEL focus mode
    if (!is_full && eq_visible && (has_eq_l || (has_eq_r && ch_mode == 1))) {
        let bx_d = abs(abs(p_seg.x) - (seg_hw + max(gap_x * 0.45, 1.4)));
        if (bx_d < 0.85 && abs(p_seg.y) <= seg_hh + 0.6) {
            let tick_c = select(amber * 1.10, coral * 1.42, ch_mode == 1);
            out_c = max(out_c, tick_c);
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

    let lad_x0 = u_vfd.horiz_a.x;
    let lad_w = u_vfd.horiz_a.y;
    let gx0 = u_vfd.horiz_a.z;
    let gw = u_vfd.horiz_a.w;

    let div_x0 = u_vfd.horiz_b.x;
    let div_w = u_vfd.horiz_b.y;
    let full_x0 = u_vfd.horiz_b.z;
    let full_w = u_vfd.horiz_b.w;

    let gy0 = u_vfd.vert.x;
    let gh = max(u_vfd.vert.y, 1.0);
    let hrule_y = floor(u_vfd.vert.z) + 0.5;
    let bw = max(u_vfd.vert.w, 1.0);

    let active_mem = i32(round(u_vfd.state_a.x));
    let ch_mode = i32(round(u_vfd.state_a.y));
    let disp_mode = i32(round(u_vfd.state_a.z));
    let eq_on = u_vfd.state_a.w > 0.5;

    let locked = u_vfd.state_b.x > 0.5;
    let eq_blend = clamp(u_vfd.state_b.y, 0.0, 1.0);

    let show_spec = disp_mode != 2;
    let eq_visible = (disp_mode == 0 && eq_on) || disp_mode == 2;

    // 1. Deep dark smoked quartz-teal vacuum cavity (#050808)
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.019, 0.030, 0.030));
    let uv = vec2<f32>(px / tw, py / th);
    let vig = 1.0 - 0.18 * sq(length((uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(1.25, 1.5)));
    var col = bg_base * clamp(vig, 0.72, 1.0);

    // Plane 2: 5 static 680 nm tungsten cathode filament hairlines (zero temporal flicker)
    var fil_sum = 0.0;
    for (var fk = 0; fk < 5; fk = fk + 1) {
        let fy = gy0 + gh * (f32(fk) + 1.0) / 6.0;
        let fd = (py - fy) / 0.95;
        fil_sum += exp(-fd * fd);
    }
    col += min(vec3<f32>(0.012, 0.002, 0.001) * fil_sum, vec3<f32>(0.012, 0.002, 0.001));

    // Outer vacuum glass hairline border
    let tube_bdr = min(min(px, tw - px), min(py, th - py));
    if (tube_bdr < 1.5) {
        col += vec3<f32>(0.025, 0.095, 0.085) * (1.0 - smoothstep(0.0, 1.5, tube_bdr));
    }

    // Fluorescent palette for chrome & typography
    let aqua = vec3<f32>(0.044, 0.892, 0.655);
    let turquoise = vec3<f32>(0.088, 0.928, 1.000);
    let amber = vec3<f32>(1.000, 0.378, 0.042);
    let lock_coral = vec3<f32>(1.000, 0.120, 0.060);
    let dim_off = vec3<f32>(0.008, 0.036, 0.036);

    // 2. Top Status Strip: boxed SPECTRUM ANALYZER / EQ LEVEL / L / R / L·R / EQ ON / LOCK / MEMORY 1..8
    if (py < top_h) {
        let tb_cov = load_top_bot_ink(ix, iy);
        var in_any_box = false;
        var status_active = array<bool, 7>(
            disp_mode != 2,   // SPECTRUM ANALYZER
            disp_mode == 2,   // EQ LEVEL
            ch_mode == 0,     // L
            ch_mode == 1,     // R
            ch_mode == 2,     // L·R
            eq_on,            // EQ ON
            locked,           // LOCK
        );
        for (var si = 0; si < 7; si = si + 1) {
            let sb = u_vfd.status_boxes[si];
            let s_cx = (sb.x + sb.z) * 0.5;
            let s_cy = (sb.y + sb.w) * 0.5;
            let s_hw = (sb.z - sb.x) * 0.5;
            let s_hh = (sb.w - sb.y) * 0.5;
            let d_sb = sd_round_box(vec2<f32>(px - s_cx, py - s_cy), vec2<f32>(s_hw, s_hh), 2.0);
            if (d_sb < 1.1) {
                in_any_box = true;
                let on = status_active[si];
                let lit_c = select(select(aqua, amber, si == 1 || si == 5), lock_coral, si == 6);
                let border_m = 1.0 - smoothstep(0.0, 0.85, abs(d_sb));
                let box_c = select(dim_off * 1.15, lit_c * 1.44, on);
                if (on && d_sb < 0.0) {
                    col += lit_c * 0.045;
                }
                col = mix(col, box_c, border_m);
                if (tb_cov > 0.01) {
                    let g_c = select(dim_off * 1.35, lit_c * 1.54, on);
                    col = mix(col, g_c, tb_cov);
                }
            }
        }
        for (var mi = 0; mi < 8; mi = mi + 1) {
            let mb = u_vfd.mem_boxes[mi];
            let m_cx = (mb.x + mb.z) * 0.5;
            let m_cy = (mb.y + mb.w) * 0.5;
            let m_hw = (mb.z - mb.x) * 0.5;
            let m_hh = (mb.w - mb.y) * 0.5;
            let d_mb = sd_round_box(vec2<f32>(px - m_cx, py - m_cy), vec2<f32>(m_hw, m_hh), 1.8);
            if (d_mb < 1.1) {
                in_any_box = true;
                let on = mi == active_mem;
                let lit_c = select(aqua, amber, mi < 3);
                let border_m = 1.0 - smoothstep(0.0, 0.85, abs(d_mb));
                let box_c = select(dim_off * 1.15, lit_c * 1.46, on);
                if (on && d_mb < 0.0) {
                    col += lit_c * 0.05;
                }
                col = mix(col, box_c, border_m);
                if (tb_cov > 0.01) {
                    let g_c = select(dim_off * 1.35, lit_c * 1.56, on);
                    col = mix(col, g_c, tb_cov);
                }
            }
        }
        if (!in_any_box && tb_cov > 0.01) {
            col = mix(col, aqua * 1.24, tb_cov);
        }
        if (abs(py - hrule_y) < 0.75 && px >= lad_x0 && px <= full_x0 + full_w) {
            col += aqua * 0.28;
        }
    }

    // 3. Main Display Area: Left Ladder | 12 Octave Bands | Divider | 13th FULL RANGE Bar
    if (py >= gy0 && py < gy0 + gh) {
        if (px >= lad_x0 && px < lad_x0 + lad_w) {
            let lx = ix - i32(lad_x0);
            let ly = iy - i32(gy0);
            let seg_h = gh / f32(NUM_SEGS);
            let row_from_top = i32(floor((py - gy0) / seg_h));
            let row = clamp(NUM_SEGS - 1 - row_from_top, 0, NUM_SEGS - 1);
            let row_cy = gy0 + gh - (f32(row) + 0.5) * seg_h;
            let is_maj = row == 0 || row == 6 || row == 12 || row == 18 || row == 24;
            let local_x = px - lad_x0;
            let tick_len = select(max(lad_w * 0.08, 3.0), max(lad_w * 0.16, 6.0), is_maj);
            if (abs(py - row_cy) < select(0.55, 0.85, is_maj) && local_x > lad_w - tick_len) {
                col = max(col, select(aqua * 0.40, amber * 1.28, is_maj));
            }
            let ld_cov = load_ladder_ink(lx, ly);
            if (ld_cov > 0.01) {
                let l_col = select(aqua * 1.32, amber * 1.38, row >= 18);
                col = mix(col, l_col, ld_cov);
            }
        } else if (px >= gx0 && px < gx0 + gw) {
            let bi = clamp(i32(floor((px - gx0) / bw)), 0, 11);
            let col_x0 = gx0 + f32(bi) * bw;
            let bg_bar = col;
            col = eval_bar_pixel(
                px, py, col_x0, bw, gy0, gh, bi, false,
                ch_mode, show_spec, eq_visible, eq_blend, bg_bar,
            );
            if (py - 1.5 >= gy0) {
                let ghost_src = eval_bar_pixel(
                    px, py - 1.5, col_x0, bw, gy0, gh, bi, false,
                    ch_mode, show_spec, eq_visible, eq_blend, bg_bar,
                );
                let lit_d = max(ghost_src - bg_bar, vec3<f32>(0.0));
                let lit_mx = max(lit_d.r, max(lit_d.g, lit_d.b));
                col += 0.045 * lit_d * step(0.30, lit_mx);
            }
        } else if (px >= div_x0 && px < div_x0 + div_w) {
            // Crisp hairline vertical calibration divider separating 12 bands from 13th FULL RANGE bar
            let d_cx = div_x0 + div_w * 0.5;
            if (abs(px - d_cx) < 0.75) {
                col += turquoise * 0.58;
            }
            let seg_h = gh / f32(NUM_SEGS);
            let row_from_top = i32(floor((py - gy0) / seg_h));
            let row = clamp(NUM_SEGS - 1 - row_from_top, 0, NUM_SEGS - 1);
            let row_cy = gy0 + gh - (f32(row) + 0.5) * seg_h;
            let is_maj = row == 0 || row == 6 || row == 12 || row == 18 || row == 24;
            if (is_maj && abs(py - row_cy) < 0.75 && abs(px - d_cx) < max(div_w * 0.28, 3.0)) {
                col = max(col, amber * 1.18);
            }
        } else if (px >= full_x0 && px < full_x0 + full_w) {
            let bg_bar = col;
            col = eval_bar_pixel(
                px, py, full_x0, full_w, gy0, gh, 12, true,
                ch_mode, show_spec, false, eq_blend, bg_bar,
            );
            if (py - 1.5 >= gy0) {
                let ghost_src = eval_bar_pixel(
                    px, py - 1.5, full_x0, full_w, gy0, gh, 12, true,
                    ch_mode, show_spec, false, eq_blend, bg_bar,
                );
                let lit_d = max(ghost_src - bg_bar, vec3<f32>(0.0));
                let lit_mx = max(lit_d.r, max(lit_d.g, lit_d.b));
                col += 0.045 * lit_d * step(0.30, lit_mx);
            }
        }
    }

    // 4. Bottom Strip: 30dB range + 25..16k Hz + FULL RANGE legend
    if (py >= gy0 + gh && bot_h > 0.0) {
        let by_ink = i32(top_h) + (iy - i32(gy0 + gh));
        let bot_cov = load_top_bot_ink(ix, by_ink);
        if (bot_cov > 0.01) {
            let is_full_tag = px >= full_x0 - 4.0;
            let is_range_tag = px < gx0;
            let lbl_c = select(
                select(aqua * 1.24, amber * 1.32, is_range_tag),
                turquoise * 1.36,
                is_full_tag,
            );
            col = mix(col, lbl_c, bot_cov);
        }
    }

    // 5. Subtle 1:1 physical-pixel hexagonal wire anode mesh across the vacuum glass
    let hex_d = hex_mesh_edge_dist(vec2<f32>(px * 0.28, py * 0.28));
    let wire = 1.0 - smoothstep(0.0, 0.11, hex_d);
    col *= (1.0 - wire * 0.12);

    // Smoked glass brow shadow
    let brow = smoothstep(0.0, max(top_h * 0.35, 8.0), py);
    col *= mix(0.84, 1.0, brow);

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0));
}
