// Bespoke Dual-Window Emerald VFD Compute Shader: 1990 Alpine Juba 7909J + 3347
// Upper bay (v in [0.00..0.24]): Juba 7909J Dual 18-Bit readout, [CDS]/[D.A.P.], 7-seg dB, 12-seg L/R.
// Guard band (v in [0.24..0.26]): strictly black zeroed separator.
// Lower bay (v in [0.26..1.00]): Alpine 3347 11-band Emerald/Mint/Amber RTA + S.F.C. spline (3 modes).
// Strict silence gate: zero emission everywhere when signal_gate <= 1e-5 or py < dock_clear_y.

struct VfdAlpine7909Uniform {
    canvas: vec4<f32>,         // [tw, th, dock_clear_y, up_w]
    upper_bounds: vec4<f32>,   // [up_y0, up_h, lo_y0, lo_h]
    lo_rules: vec4<f32>,       // [lo_top_rule_y, lo_bot_rule_y, selected_band, pwr_off]
    up_seg7_rect: vec4<f32>,   // [x, y, w, h]
    up_lr_bar_rect: vec4<f32>, // [x, y, w, h]
    bands_rect: vec4<f32>,     // [x, y, w, h]
    optics: vec4<f32>,         // [vfd_luminance, signal_gate, punch, peak_db_tenths]
    panel_a: vec4<f32>,        // [sfc_venue, disp_mode, bbe_on, subw_mode]
    panel_b: vec4<f32>,        // [mem_idx, dap_on, meter_l, meter_r]
    up_pills: array<vec4<f32>, 2>,
    lo_pills: array<vec4<f32>, 4>,
    levels_mid_11: array<vec4<f32>, 3>,
    peaks_mid_11: array<vec4<f32>, 3>,
    levels_l_11: array<vec4<f32>, 3>,
    levels_r_11: array<vec4<f32>, 3>,
    peaks_l_11: array<vec4<f32>, 3>,
    peaks_r_11: array<vec4<f32>, 3>,
    sfc_curve_11: array<vec4<f32>, 3>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdAlpine7909Uniform;
@group(1) @binding(2) var t_ink: texture_2d<f32>;

const NUM_BANDS: i32 = 11;
const NUM_SEGS: f32 = 16.0;

fn sq(x: f32) -> f32 { return x * x; }

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn phosphor_hdr(c: vec3<f32>, gain: f32) -> vec3<f32> {
    return vec3<f32>(srgb_ch_to_lin(c.r), srgb_ch_to_lin(c.g), srgb_ch_to_lin(c.b)) * gain;
}

fn read11(arr: array<vec4<f32>, 3>, idx_in: i32) -> f32 {
    let idx = clamp(idx_in, 0, NUM_BANDS - 1);
    let g = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn interp_sfc11(u_band: f32) -> f32 {
    let f = clamp(u_band, 0.0, f32(NUM_BANDS - 1));
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, NUM_BANDS - 1);
    let t = smoothstep(0.0, 1.0, fract(f));
    return mix(read11(u_vfd.sfc_curve_11, i0), read11(u_vfd.sfc_curve_11, i1), t);
}

fn in_rect(px: f32, py: f32, r: vec4<f32>) -> bool {
    return px >= r.x && px < r.x + r.z && py >= r.y && py < r.y + r.w;
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn load_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn hex_mesh_dist(p_in: vec2<f32>) -> f32 {
    let r = vec2<f32>(1.0, 1.7320508);
    let h = r * 0.5;
    let a = (p_in - r * floor(p_in / r)) - h;
    let pb = p_in - h;
    let b = (pb - r * floor(pb / r)) - h;
    let g = select(b, a, dot(a, a) < dot(b, b));
    return 0.5 - max(dot(abs(g), normalize(vec2<f32>(1.0, 1.7320508))), abs(g.x));
}

fn seg7_mask(d: u32) -> u32 {
    switch (d) {
        case 0u: { return 0x3Fu; }
        case 1u: { return 0x06u; }
        case 2u: { return 0x5Bu; }
        case 3u: { return 0x4Fu; }
        case 4u: { return 0x66u; }
        case 5u: { return 0x6Du; }
        case 6u: { return 0x7Du; }
        case 7u: { return 0x07u; }
        case 8u: { return 0x7Fu; }
        case 9u: { return 0x6Fu; }
        default: { return 0u; }
    }
}

fn draw_seg7_box(lx: f32, ly: f32, digit: u32) -> f32 {
    if (lx < 0.0 || lx > 1.0 || ly < 0.0 || ly > 1.0) { return 0.0; }
    let m = seg7_mask(digit);
    let tx = 0.21;
    let ty = 0.145;
    var lit = 0.0;
    if ((m & 0x01u) != 0u && ly < ty && lx > 0.14 && lx < 0.86) { lit = 1.0; }
    if ((m & 0x02u) != 0u && lx > 1.0 - tx && ly > 0.08 && ly < 0.47) { lit = 1.0; }
    if ((m & 0x04u) != 0u && lx > 1.0 - tx && ly > 0.53 && ly < 0.92) { lit = 1.0; }
    if ((m & 0x08u) != 0u && ly > 1.0 - ty && lx > 0.14 && lx < 0.86) { lit = 1.0; }
    if ((m & 0x10u) != 0u && lx < tx && ly > 0.53 && ly < 0.92) { lit = 1.0; }
    if ((m & 0x20u) != 0u && lx < tx && ly > 0.08 && ly < 0.47) { lit = 1.0; }
    if ((m & 0x40u) != 0u && ly > 0.43 && ly < 0.57 && lx > 0.15 && lx < 0.85) { lit = 1.0; }
    return lit;
}

fn eval_pill_box(px: f32, py: f32, r: vec4<f32>, is_on: bool, tint: vec3<f32>) -> vec3<f32> {
    let bc = r.xy + r.zw * 0.5;
    let bh = r.zw * 0.5;
    let d = sd_round_box(vec2<f32>(px - bc.x, py - bc.y), bh, min(2.4, bh.y * 0.35));
    let lvl = select(0.24, 1.0, is_on);
    var out = vec3<f32>(0.0);
    if (d >= -1.6 && d <= 1.4) {
        out += tint * (1.0 - smoothstep(0.0, 1.15, abs(d))) * lvl;
    }
    if (d < 0.0) {
        out += tint * (0.095 * lvl);
    }
    return out;
}

fn eval_upper_zone(px: f32, py: f32, ix: i32, iy: i32, lum_s: f32, gate: f32) -> vec3<f32> {
    let emerald = phosphor_hdr(vec3<f32>(0.063, 0.918, 0.306), 1.66); // #10EA4E
    let mint = phosphor_hdr(vec3<f32>(0.431, 1.000, 0.659), 1.84);    // #6EFFA8
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.604, 0.094), 2.10);   // #FF9A18
    let sfc_venue = i32(round(u_vfd.panel_a.x));
    let cds_on = sfc_venue == 0;
    let dap_on = u_vfd.panel_b.y > 0.5;
    let pk_tenths = u32(clamp(round(u_vfd.optics.w), 0.0, 480.0));
    let d_tens = (pk_tenths / 100u) % 10u;
    let d_ones = (pk_tenths / 10u) % 10u;
    let d_frac = pk_tenths % 10u;

    var col = vec3<f32>(0.0012, 0.0068, 0.0028) * gate;
    // Upper [CDS] and [D.A.P.] indicator pill boxes.
    col += eval_pill_box(px, py, u_vfd.up_pills[0], cds_on, select(emerald, amber, cds_on)) * lum_s;
    col += eval_pill_box(px, py, u_vfd.up_pills[1], dap_on, mint) * lum_s;

    // Crisp 7-segment peak readout: "-XX.X"
    let sr = u_vfd.up_seg7_rect;
    if (in_rect(px, py, sr)) {
        let u = (px - sr.x) / max(sr.z, 1.0);
        let v = (py - sr.y) / max(sr.w, 1.0);
        var lit = 0.0;
        var ghost = 0.0;
        if (u >= 0.01 && u <= 0.12 && v > 0.44 && v < 0.56) { lit = 1.0; }
        let s0 = draw_seg7_box((u - 0.16) / 0.20, v, d_tens);
        let s1 = draw_seg7_box((u - 0.42) / 0.20, v, d_ones);
        let s2 = draw_seg7_box((u - 0.75) / 0.20, v, d_frac);
        let g0 = draw_seg7_box((u - 0.16) / 0.20, v, 8u);
        let g1 = draw_seg7_box((u - 0.42) / 0.20, v, 8u);
        let g2 = draw_seg7_box((u - 0.75) / 0.20, v, 8u);
        let dot_d = length(vec2<f32>((u - 0.685) * 2.85, v - 0.88));
        if (dot_d < 0.095) { lit = 1.0; }
        lit = max(lit, max(s0, max(s1, s2)));
        ghost = max(g0, max(g1, g2));
        col += emerald * ghost * 0.045 * lum_s;
        col += mint * lit * 1.18 * lum_s;
    }

    // Right 12-segment horizontal stereo L / R bargraph.
    let lr = u_vfd.up_lr_bar_rect;
    if (in_rect(px, py, lr)) {
        let u = clamp((px - lr.x) / max(lr.z, 1.0), 0.0, 0.9999);
        let v = (py - lr.y) / max(lr.w, 1.0);
        let seg_f = fract(u * 12.0);
        let seg_thr = (floor(u * 12.0) + 0.5) / 12.0;
        let in_l = v >= 0.08 && v <= 0.42;
        let in_r = v >= 0.58 && v <= 0.92;
        if (seg_f > 0.14 && seg_f < 0.86 && (in_l || in_r)) {
            let lv = clamp(select(u_vfd.panel_b.w, u_vfd.panel_b.z, in_l), 0.0, 0.99);
            let is_hot = seg_thr > 0.74;
            let on_c = select(mix(emerald, mint, seg_thr * 0.5), amber, is_hot);
            let off_c = select(emerald, amber, is_hot) * 0.055;
            col = mix(col + off_c * lum_s, on_c * 1.15 * lum_s, select(0.0, 1.0, lv > 0.015 && seg_thr <= lv));
        }
    }

    // Upper R8Unorm crisp text ink overlay.
    let ink = load_ink(ix, iy);
    if (ink > 0.01) {
        let in_cds = in_rect(px, py, u_vfd.up_pills[0]);
        let in_dap = in_rect(px, py, u_vfd.up_pills[1]);
        var ic = emerald * 1.08;
        if (in_cds) {
            ic = select(emerald * 0.42, amber * 1.18, cds_on);
        } else if (in_dap) {
            ic = select(emerald * 0.42, mint * 1.15, dap_on);
        }
        col = mix(col, ic * lum_s, ink * 0.96);
    }

    let mesh = mix(0.87, 1.0, smoothstep(0.03, 0.14, hex_mesh_dist(vec2<f32>(px, py) * 0.30)));
    return col * mesh * gate;
}

fn eval_lower_mode0(px: f32, py: f32, br: vec4<f32>, punch: f32, sfc_on: bool) -> vec3<f32> {
    let emerald = phosphor_hdr(vec3<f32>(0.063, 0.918, 0.306), 1.66);
    let mint = phosphor_hdr(vec3<f32>(0.431, 1.000, 0.659), 1.84);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.604, 0.094), 2.10);

    let ug = clamp((px - br.x) / max(br.z, 1.0), 0.0, 0.9999);
    let vg = clamp(1.0 - (py - br.y) / max(br.w, 1.0), 0.0, 1.0);
    let bi = clamp(i32(floor(ug * f32(NUM_BANDS))), 0, NUM_BANDS - 1);
    let bx = fract(ug * f32(NUM_BANDS));
    let lvl = clamp(read11(u_vfd.levels_mid_11, bi), 0.0, 0.97);
    let pk = clamp(max(read11(u_vfd.peaks_mid_11, bi), lvl), lvl, 0.99);

    var emit = vec3<f32>(0.0);
    let seg_f = fract(vg * NUM_SEGS);
    let seg_thr = (floor(vg * NUM_SEGS) + 0.5) / NUM_SEGS;
    if (bx > 0.12 && bx < 0.88 && seg_f > 0.16 && seg_f < 0.84) {
        let is_pk = pk > 0.03 && abs(seg_thr - pk) < (0.50 / NUM_SEGS);
        if (is_pk) {
            emit = amber * (1.22 + 0.18 * punch);
        } else if (lvl > 0.015 && seg_thr <= lvl) {
            emit = select(
                mix(emerald, mint, seg_thr * 0.52) * (0.94 + 0.28 * seg_thr),
                amber * (1.06 + 0.16 * punch),
                seg_thr > 0.78,
            );
        } else {
            emit = emerald * 0.042;
        }
    }

    // Glowing mint S.F.C. acoustic transfer spline + subtle node beads.
    let u_band = ug * f32(NUM_BANDS) - 0.5;
    let eq_v = clamp(0.5 + interp_sfc11(u_band) * 0.44, 0.06, 0.94);
    let curve_w = max(0.014, 1.8 / max(br.w, 1.0));
    let curve_glow = exp(-sq((vg - eq_v) / curve_w));
    emit += select(emerald * 0.42, mint * 1.38, sfc_on) * curve_glow;
    return emit;
}

fn eval_lower_mode1_stereo(px: f32, py: f32, br: vec4<f32>, punch: f32) -> vec3<f32> {
    let emerald = phosphor_hdr(vec3<f32>(0.063, 0.918, 0.306), 1.66);
    let mint = phosphor_hdr(vec3<f32>(0.431, 1.000, 0.659), 1.84);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.604, 0.094), 2.10);

    let ug = clamp((px - br.x) / max(br.z, 1.0), 0.0, 0.9999);
    let vg = clamp(1.0 - (py - br.y) / max(br.w, 1.0), 0.0, 1.0);
    let bi = clamp(i32(floor(ug * f32(NUM_BANDS))), 0, NUM_BANDS - 1);
    let bx = fract(ug * f32(NUM_BANDS));
    let is_l = bx < 0.50;
    let sub_x = fract(bx * 2.0);
    let lvl = clamp(select(read11(u_vfd.levels_r_11, bi), read11(u_vfd.levels_l_11, bi), is_l), 0.0, 0.97);
    let pk = clamp(max(select(read11(u_vfd.peaks_r_11, bi), read11(u_vfd.peaks_l_11, bi), is_l), lvl), lvl, 0.99);

    let seg_f = fract(vg * NUM_SEGS);
    let seg_thr = (floor(vg * NUM_SEGS) + 0.5) / NUM_SEGS;
    if (sub_x > 0.14 && sub_x < 0.86 && seg_f > 0.16 && seg_f < 0.84) {
        if (pk > 0.03 && abs(seg_thr - pk) < (0.50 / NUM_SEGS)) {
            return amber * (1.24 + 0.18 * punch);
        }
        if (lvl > 0.015 && seg_thr <= lvl) {
            let base = select(mint * 0.92, emerald * 1.06, is_l);
            return select(base * (0.88 + 0.30 * seg_thr), amber * 1.08, seg_thr > 0.78);
        }
        return emerald * 0.038;
    }
    return vec3<f32>(0.0);
}

fn eval_lower_mode2_matrix(px: f32, py: f32, br: vec4<f32>, punch: f32) -> vec3<f32> {
    let emerald = phosphor_hdr(vec3<f32>(0.063, 0.918, 0.306), 1.66);
    let mint = phosphor_hdr(vec3<f32>(0.431, 1.000, 0.659), 1.88);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.604, 0.094), 2.12);

    let ug = clamp((px - br.x) / max(br.z, 1.0), 0.0, 0.9999);
    let vg = clamp(1.0 - (py - br.y) / max(br.w, 1.0), 0.0, 1.0);
    let bi_f = floor(ug * f32(NUM_BANDS));
    let bi = clamp(i32(bi_f), 0, NUM_BANDS - 1);
    let bx = fract(ug * f32(NUM_BANDS));
    let lvl = clamp(read11(u_vfd.levels_mid_11, bi), 0.0, 0.97);
    let pk = clamp(max(read11(u_vfd.peaks_mid_11, bi), lvl), lvl, 0.99);

    var emit = vec3<f32>(0.0);
    // Fine 2-subdot x 16-row phosphor matrix.
    let dot_d = length((vec2<f32>(fract(bx * 3.0), fract(vg * NUM_SEGS)) - vec2<f32>(0.5)) * vec2<f32>(1.0, 0.95));
    let dot_m = 1.0 - smoothstep(0.28, 0.42, dot_d);
    let seg_thr = (floor(vg * NUM_SEGS) + 0.5) / NUM_SEGS;
    if (dot_m > 0.01 && bx > 0.10 && bx < 0.90) {
        if (pk > 0.03 && abs(seg_thr - pk) < (0.52 / NUM_SEGS)) {
            emit += amber * dot_m * (1.26 + 0.18 * punch);
        } else if (lvl > 0.015 && seg_thr <= lvl) {
            emit += mix(emerald, mint, seg_thr * 0.6) * dot_m * 0.72;
        } else {
            emit += emerald * dot_m * 0.035;
        }
    }

    // Expanded peak-hold envelope ribbon + discrete illuminated S.F.C. EQ node cursors.
    let cell_cx = br.x + (bi_f + 0.5) * (br.z / f32(NUM_BANDS));
    let eq_p = clamp(0.5 + read11(u_vfd.sfc_curve_11, bi) * 0.44, 0.06, 0.94);
    let node_y = br.y + (1.0 - eq_p) * br.w;
    let is_sel = bi == clamp(i32(round(u_vfd.lo_rules.z)), 0, NUM_BANDS - 1);
    let d_node = length(vec2<f32>(px - cell_cx, py - node_y));
    let node_r = clamp(min(br.z / f32(NUM_BANDS) * 0.16, br.w * 0.08), 2.5, 11.0);
    if (d_node < node_r * 1.4) {
        let nm = 1.0 - smoothstep(node_r * 0.65, node_r * 1.08, d_node);
        emit = mix(emit, select(mint * 1.48, amber * 1.65, is_sel), nm);
    }
    let pk_y = br.y + (1.0 - pk) * br.w;
    emit += amber * exp(-sq((py - pk_y) / max(1.6, br.w * 0.012))) * 0.48 * select(0.0, 1.0, pk > 0.03);
    return emit;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let dock_y = safe_fin(u_vfd.canvas.z);
    let gate = clamp(safe_fin(u_vfd.optics.y), 0.0, 1.0);
    if (gate <= 1.0e-5 || py < dock_y) {
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(0.0, 0.0, 0.0, 1.0));
        return;
    }

    let up_w = u_vfd.canvas.w;
    let up_y0 = u_vfd.upper_bounds.x;
    let up_h = u_vfd.upper_bounds.y;
    let lo_y0 = u_vfd.upper_bounds.z;
    let lum_s = clamp(safe_fin(u_vfd.optics.x), 0.55, 1.35);

    if (py >= up_y0 && py < up_y0 + up_h && px < up_w) {
        let up_c = eval_upper_zone(px, py, i32(gid.x), i32(gid.y), lum_s, gate);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(up_c, vec3<f32>(0.0), vec3<f32>(12.0)), 1.0));
        return;
    }
    if (py < lo_y0) {
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(0.0, 0.0, 0.0, 1.0));
        return;
    }

    // Lower Alpine 3347 Panoramic Emerald VFD Analyzer.
    let emerald = phosphor_hdr(vec3<f32>(0.063, 0.918, 0.306), 1.66);
    let mint = phosphor_hdr(vec3<f32>(0.431, 1.000, 0.659), 1.84);
    let amber = phosphor_hdr(vec3<f32>(1.000, 0.604, 0.094), 2.10);
    let sfc_venue = i32(round(u_vfd.panel_a.x));
    let disp_mode = i32(round(u_vfd.panel_a.y));
    let bbe_on = u_vfd.panel_a.z > 0.5;
    let subw_mode = i32(round(u_vfd.panel_a.w));
    let punch = clamp(max(safe_fin(u_vfd.optics.z), sonora_transient_punch()), 0.0, 1.0) * gate;

    var col = vec3<f32>(0.0012, 0.0068, 0.0028) * gate;
    let top_rule = u_vfd.lo_rules.x;
    let bot_rule = u_vfd.lo_rules.y;
    if (abs(py - top_rule) < 0.85 || abs(py - bot_rule) < 0.85) {
        let edge_f = smoothstep(4.0, 22.0, px) * smoothstep(u_vfd.canvas.x - 4.0, u_vfd.canvas.x - 22.0, px);
        col += emerald * 0.34 * edge_f * lum_s;
    }

    col += eval_pill_box(px, py, u_vfd.lo_pills[0], bbe_on, emerald) * lum_s;
    col += eval_pill_box(px, py, u_vfd.lo_pills[1], sfc_venue > 0, mint) * lum_s;
    col += eval_pill_box(px, py, u_vfd.lo_pills[2], true, emerald) * lum_s;
    col += eval_pill_box(px, py, u_vfd.lo_pills[3], subw_mode > 0, select(emerald, amber, subw_mode == 2)) * lum_s;

    let br = u_vfd.bands_rect;
    if (in_rect(px, py, br)) {
        let vg = 1.0 - (py - br.y) / max(br.w, 1.0);
        if (abs(vg - 0.50) < 0.012 && (gid.x & 7u) < 4u) {
            col += mint * 0.24 * lum_s;
        } else if ((abs(vg - 0.25) < 0.009 || abs(vg - 0.75) < 0.009) && (gid.x & 15u) < 5u) {
            col += emerald * 0.14 * lum_s;
        }
        var arena = vec3<f32>(0.0);
        if (disp_mode == 0) {
            arena = eval_lower_mode0(px, py, br, punch, sfc_venue > 0);
        } else if (disp_mode == 1) {
            arena = eval_lower_mode1_stereo(px, py, br, punch);
        } else {
            arena = eval_lower_mode2_matrix(px, py, br, punch);
        }
        col += arena * lum_s;
    }

    let ink = load_ink(i32(gid.x), i32(gid.y));
    if (ink > 0.01) {
        var itint = emerald * 1.08;
        if (in_rect(px, py, u_vfd.lo_pills[0])) {
            itint = select(emerald * 0.42, mint * 1.15, bbe_on);
        } else if (in_rect(px, py, u_vfd.lo_pills[1])) {
            itint = select(emerald * 0.42, mint * 1.18, sfc_venue > 0);
        } else if (in_rect(px, py, u_vfd.lo_pills[3])) {
            itint = select(emerald * 0.42, select(mint * 1.12, amber * 1.18, subw_mode == 2), subw_mode > 0);
        } else if (py < top_rule) {
            itint = mint * 1.10;
        }
        col = mix(col, itint * lum_s, ink * 0.96);
    }

    let mesh = mix(0.86, 1.0, smoothstep(0.03, 0.14, hex_mesh_dist(vec2<f32>(px, py) * 0.28)));
    col *= mesh * gate;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(12.0)), 1.0));
}
