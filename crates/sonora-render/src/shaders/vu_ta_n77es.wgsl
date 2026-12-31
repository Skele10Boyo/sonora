// Sony ES TA-N77ES — Twin Panoramic 2700K Incandescent Analog Power/dB Meters
// Renders directly into an exact 1:1 physical-pixel Rgba16Float target (up to 8192x4320).
// Composes:
//   - Dark anodized housing frame & vertical center dividing mullion
//   - Deep 45-degree chamfered recessed meter wells with warm 2700K amber bevel bounce
//   - Dual top-brow tungsten filament hotspots + physical-pixel woven cotton cardstock
//   - Analytical 1.0 px AA logarithmic scale arcs (black + crimson overload) & 48 fine ticks
//   - Curved specular metallic anti-parallax mirror band reflecting a ghost of the needle
//   - 1:1 integer-fetched fontdue dial scale ink (espresso-black / crimson / conditional x0.1)
//   - Soft offset tungsten cast parallax shadow + knife-edge matte-black d'Arsonval needle
//   - Bottom-center brushed movement bridge cap with twin machined micro-screws
//   - Peak-hold arc tick marker + recessed ruby-red PEAK overload jewel LED
//   - Anti-reflective optical glass sheen & brow inner shadow vignette

struct VuTaN77EsUniform {
    // [total_w, total_h, is_bare_01, dial_s]
    canvas: vec4<f32>,
    // [lx, wy, win_w, win_h]
    left_win: vec4<f32>,
    // [rx, wy, win_w, win_h]
    right_win: vec4<f32>,
    // [pivot_x, pivot_y, r_arc, right_strip_y0]
    arc_geom: vec4<f32>,
    // [vu_pos_l, vu_pos_r, peak_hold_l, peak_hold_r]
    needle_state: vec4<f32>,
    // [peak_led_l, peak_led_r, lamp_gain, range_x01]
    lamps_and_flags: vec4<f32>,
    // [peak_hold_on, peak_led_x_rel, peak_led_y_rel, lamp_warmth_norm]
    extras: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u_audio_unused: vec4<f32>;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vu: VuTaN77EsUniform;
@group(1) @binding(2) var t_dial_cov: texture_2d<f32>;
@group(1) @binding(3) var t_dial_tag: texture_2d<f32>;
@group(1) @binding(4) var s_mat: sampler;
@group(1) @binding(5) var t_mat_cotton: texture_2d<f32>;

const PI: f32 = 3.14159265;
const ARC_START: f32 = -0.745 * 3.14159265;
const ARC_END: f32 = -0.255 * 3.14159265;

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(123.34, 456.21));
    p += dot(p, p + vec2<f32>(45.32, 45.32));
    return fract(p.x * p.y);
}

fn value_noise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (vec2<f32>(3.0) - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2<f32>(1.0, 0.0));
    let c = hash21(i + vec2<f32>(0.0, 1.0));
    let d = hash21(i + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn seg_dist(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> vec2<f32> {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0e-6), 0.0, 1.0);
    return vec2<f32>(length(pa - ba * h), h);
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

fn shade_frame_metal(px: f32, py: f32, total_w: f32, total_h: f32, lx: f32, rx: f32, win_w: f32) -> vec3<f32> {
    let u = px / max(total_w, 1.0);
    let v = py / max(total_h, 1.0);
    let base = srgb_to_aces_hdr(vec3<f32>(0.040, 0.045, 0.056));
    let brush = (hash21(vec2<f32>(floor(px * 0.015), floor(py))) - 0.5) * 0.06
        + (value_noise(vec2<f32>(px * 0.008, py * 0.45)) - 0.5) * 0.05;
    let sheen = 0.85 + 0.25 * exp(-pow((v - 0.20) * 2.2, 2.0)) - 0.16 * pow(v, 1.8);
    var col = base * sheen * (1.0 + brush);

    // Dividing center mullion sculptural bevel
    let m_left = lx + win_w;
    let m_right = rx;
    if (px >= m_left - 1.0 && px <= m_right + 1.0) {
        let mw = max(m_right - m_left, 1.0);
        let mu = clamp((px - m_left) / mw, 0.0, 1.0);
        let crest = 0.55 + 0.55 * sin(mu * PI);
        col = base * (0.72 + 0.42 * crest) * (1.0 + brush * 0.9);
        let left_hi = exp(-pow((px - (m_left + 1.2)) / 0.85, 2.0));
        let right_hi = exp(-pow((px - (m_right - 1.2)) / 0.85, 2.0));
        col += vec3<f32>(0.14, 0.15, 0.18) * (left_hi * 0.72 + right_hi * 0.55);
    }

    // Subtle outer top catchlight in bare mode
    if (u_vu.canvas.z > 0.5) {
        col += vec3<f32>(0.18, 0.20, 0.24) * exp(-pow(py / 1.1, 2.0)) * 0.45;
        col *= (1.0 - 0.35 * smoothstep(total_h - 3.0, total_h, py));
    }
    let _unused_u = u;
    return clamp(col, vec3<f32>(0.0), vec3<f32>(0.96));
}

fn eval_needle_sdf(
    lp: vec2<f32>,
    piv: vec2<f32>,
    dir: vec2<f32>,
    perp: vec2<f32>,
    r_base: f32,
    r_tip: f32,
    hw_base: f32,
    hw_tip: f32,
) -> vec2<f32> {
    let rel = lp - piv;
    let along = dot(rel, dir);
    let side = abs(dot(rel, perp));
    let t = clamp((along - r_base) / max(r_tip - r_base, 1.0), 0.0, 1.0);
    let hw = mix(hw_base, hw_tip, t);
    let d_end = max(r_base - along, along - r_tip);
    let d = max(side - hw, d_end);
    return vec2<f32>(d, t);
}

fn shade_meter_window(
    px: f32,
    py: f32,
    win: vec4<f32>,
    is_right: bool,
    vu_pos: f32,
    peak_hold_u: f32,
    peak_led: f32,
) -> vec3<f32> {
    let wx = win.x;
    let wy = win.y;
    let ww = win.z;
    let wh = win.w;
    let lx = px - wx;
    let ly = py - wy;
    let u = lx / max(ww, 1.0);
    let v = ly / max(wh, 1.0);

    let dial_s = u_vu.canvas.w;
    let piv = u_vu.arc_geom.xy;
    let r_arc = u_vu.arc_geom.z;
    let right_strip_y0 = i32(round(u_vu.arc_geom.w));

    let lamp_gain = clamp(u_vu.lamps_and_flags.z, 0.0, 1.45);
    let range_x01 = u_vu.lamps_and_flags.w > 0.5;
    let peak_hold_on = u_vu.extras.x > 0.5;
    let led_pos = vec2<f32>(u_vu.extras.y * ww, u_vu.extras.z * wh);
    let warmth_norm = clamp(u_vu.extras.w, 0.0, 1.0);

    // 1. Deep 45-degree chamfered inner housing walls surrounding the glass dial cavity
    let wall_w = clamp(8.5 * dial_s, 4.0, 26.0);
    let d_edge_l = lx;
    let d_edge_r = ww - lx;
    let d_edge_t = ly;
    let d_edge_b = wh - ly;
    let d_min = min(min(d_edge_l, d_edge_r), min(d_edge_t, d_edge_b));

    if (d_min < wall_w) {
        let wall_base = srgb_to_aces_hdr(vec3<f32>(0.024, 0.026, 0.032));
        var wc = wall_base;
        let is_top = d_edge_t <= min(d_edge_l, min(d_edge_r, d_edge_b));
        let is_bot = d_edge_b <= min(d_edge_l, min(d_edge_r, d_edge_t));
        let t_wall = clamp(d_min / max(wall_w, 1.0), 0.0, 1.0);
        // Warm 2700K incandescent bounce reflecting off inner bottom and side bevel walls
        if (is_bot) {
            let b_glow = (0.34 + 0.66 * exp(-pow((u - 0.5) * 1.9, 2.0))) * (0.25 + 0.75 * t_wall);
            wc += vec3<f32>(0.36, 0.14, 0.025) * b_glow * lamp_gain;
        } else if (is_top) {
            let lamp_l = exp(-pow((u - 0.27) * 6.5, 2.0));
            let lamp_r = exp(-pow((u - 0.73) * 6.5, 2.0));
            wc += vec3<f32>(0.55, 0.26, 0.06) * (lamp_l + lamp_r) * (0.25 + 0.75 * t_wall) * lamp_gain;
        } else {
            let side_bounce = exp(-pow((v - 0.28) * 2.1, 2.0)) * (0.22 + 0.78 * t_wall);
            wc += vec3<f32>(0.24, 0.095, 0.018) * side_bounce * lamp_gain;
        }
        // Crisp 1.0 px outer lip bevel & dark inner gasket line
        let lip = exp(-pow(d_min / 0.9, 2.0));
        wc += vec3<f32>(0.15, 0.16, 0.19) * lip * select(0.28, 0.58, is_bot);
        let gasket = exp(-pow((d_min - wall_w + 0.8) / 0.75, 2.0));
        wc *= (1.0 - 0.72 * gasket);
        return clamp(wc, vec3<f32>(0.0), vec3<f32>(0.96));
    }

    // 2. Twin Top-Brow 2700K Tungsten Filament Lamps & Woven Cotton-Fiber Cardstock
    let d_l1 = length(vec2<f32>((u - 0.27) * 1.38, (v - 0.04) * 1.00));
    let d_l2 = length(vec2<f32>((u - 0.73) * 1.38, (v - 0.04) * 1.00));
    let g_l1 = exp(-d_l1 * d_l1 * 3.10);
    let g_l2 = exp(-d_l2 * d_l2 * 3.10);
    let fill_c = exp(-length(vec2<f32>((u - 0.50) * 1.08, (v - 0.18) * 1.18)) * 1.65);
    let illum = clamp(0.18 + 0.60 * (g_l1 + g_l2) + 0.30 * fill_c, 0.0, 1.08);
    let edge_falloff = clamp(1.0 - 0.42 * pow(abs(u - 0.5) * 2.0, 2.4) - 0.34 * pow(v, 1.65), 0.20, 1.0);
    let heat = clamp(illum * edge_falloff, 0.0, 1.0);

    // Rich 2700K incandescent ramp: #521C05 -> #B65212 -> #F2942E -> #FFD27D
    let c_deep = vec3<f32>(0.082, 0.011, 0.002);
    let c_sienna = vec3<f32>(0.455, 0.084, 0.006);
    let c_amber = vec3<f32>(0.885, 0.295, 0.026);
    let c_gold = mix(
        vec3<f32>(0.985, 0.625, 0.190),
        vec3<f32>(1.045, 0.695, 0.245),
        warmth_norm,
    );
    var card = mix(c_deep, c_sienna, smoothstep(0.06, 0.34, heat));
    card = mix(card, c_amber, smoothstep(0.28, 0.68, heat));
    card = mix(card, c_gold, smoothstep(0.60, 0.96, heat));

    // Real cotton-rag VU cardstock fiber density + subtle subsurface paper-pulp transmission
    // variation under the twin 2700K tungsten bulbs (strictly <= 1.06 linear so ink stays sharp!).
    let cotton_uv = vec2<f32>(lx, ly) / (240.0 * max(dial_s, 0.75));
    let cotton_lod = clamp(log2(1.0 / max(dial_s, 0.5)), 0.0, 4.0);
    let cotton_tex = textureSampleLevel(t_mat_cotton, s_mat, cotton_uv, cotton_lod);
    let c_du = 1.0 / 512.0;
    let c_hx = textureSampleLevel(t_mat_cotton, s_mat, cotton_uv + vec2<f32>(c_du, 0.0), cotton_lod).a - cotton_tex.a;
    let c_hy = textureSampleLevel(t_mat_cotton, s_mat, cotton_uv + vec2<f32>(0.0, c_du), cotton_lod).a - cotton_tex.a;
    let cotton_rgb_norm = clamp(cotton_tex.rgb / vec3<f32>(0.8135, 0.7150, 0.5507), vec3<f32>(0.78), vec3<f32>(1.20));
    let cotton_pulp_trans = mix(0.91, 1.09, cotton_tex.a);
    let cotton_relief = 1.0 + clamp((-c_hy * 0.48 - c_hx * 0.16), -0.055, 0.055);
    let cotton = mix(vec3<f32>(1.0), cotton_rgb_norm, 0.65) * cotton_pulp_trans * cotton_relief;

    // Dark unlit cardstock base when METER lamps are switched off
    let unlit_card = srgb_to_aces_hdr(vec3<f32>(0.055, 0.044, 0.032)) * (0.72 + 0.28 * (1.0 - v));
    // Clamp illuminated cardstock strictly <= 1.06 linear (< 1.15 bloom threshold!) for razor-sharp ink
    var col = mix(unlit_card, min(card * cotton * lamp_gain, vec3<f32>(1.06)), clamp(lamp_gain, 0.0, 1.0));

    // Subtle filament hotspot glow strictly inside top glass brow slit (triggers gentle warm bloom kiss)
    if (v < 0.055 && lamp_gain > 0.01) {
        let brow_l = exp(-pow((u - 0.27) / 0.065, 2.0) - pow((v - 0.016) / 0.018, 2.0));
        let brow_r = exp(-pow((u - 0.73) / 0.065, 2.0) - pow((v - 0.016) / 0.018, 2.0));
        col += vec3<f32>(0.36, 0.20, 0.055) * (brow_l + brow_r) * lamp_gain;
    }

    // 3. Polar Coordinates Around d'Arsonval Pivot (0.5, 1.24)
    let lp = vec2<f32>(lx, ly);
    let rel_p = lp - piv;
    let r = length(rel_p);
    let ang = atan2(rel_p.y, rel_p.x);
    let u_arc = (ang - ARC_START) / (ARC_END - ARC_START);
    let in_arc_span = u_arc >= -0.008 && u_arc <= 1.008;

    let ink_black = srgb_to_aces_hdr(vec3<f32>(0.106, 0.043, 0.008)) * (0.86 + 0.14 * heat); // #1B0B02
    let ink_crimson = srgb_to_aces_hdr(vec3<f32>(0.620, 0.067, 0.024)) * (0.78 + 0.36 * clamp(lamp_gain, 0.0, 1.0)); // #9E1106

    // 4. Curved Metallic Anti-Parallax Mirror Strip (just inside inner ticks)
    let mir_r0 = r_arc - 20.5 * dial_s;
    let mir_r1 = r_arc - 12.2 * dial_s;
    let d_mir = max(max(mir_r0 - r, r - mir_r1), max(ARC_START - ang, ang - ARC_END) * r);
    if (d_mir < 1.4) {
        let mir_m = 1.0 - smoothstep(-0.5, 0.5, d_mir);
        let mir_u = clamp((r - mir_r0) / max(mir_r1 - mir_r0, 1.0), 0.0, 1.0);
        // Anisotropic brushed silvered mirror catching 2700K amber room glow
        let mir_brush = 0.94 + 0.06 * sin(ang * 220.0);
        let mir_band = 0.62 + 0.52 * exp(-pow((mir_u - 0.38) * 3.1, 2.0))
            + 0.28 * (g_l1 + g_l2);
        let mir_base = vec3<f32>(0.66, 0.44, 0.24) * mir_band * mir_brush * (0.14 + 0.86 * clamp(lamp_gain, 0.0, 1.0));
        let mir_edge = exp(-pow(abs(mir_u - 0.06) / 0.10, 2.0)) + exp(-pow(abs(mir_u - 0.94) / 0.10, 2.0));
        var mir_c = mir_base * (1.0 - 0.34 * clamp(mir_edge, 0.0, 1.0));
        // Soft faint ghost reflection of the passing pointer needle in the mirror band
        let needle_ang_m = mix(ARC_START, ARC_END, clamp(vu_pos, 0.0, 1.015));
        let nd_m = vec2<f32>(cos(needle_ang_m), sin(needle_ang_m));
        let np_m = vec2<f32>(-nd_m.y, nd_m.x);
        let g_side = abs(dot(rel_p, np_m) + 1.8 * dial_s);
        let g_hw = 1.55 * dial_s;
        let ghost_m = 1.0 - smoothstep(-0.7, 1.2, g_side - g_hw);
        mir_c = mix(mir_c, vec3<f32>(0.055, 0.025, 0.008) * (0.3 + 0.7 * lamp_gain), ghost_m * 0.56);
        col = mix(col, min(mir_c, vec3<f32>(0.98)), mir_m * 0.90);
    }

    // 5. Analytical 1.0 px AA Dual Scale Arcs (Black 0..0.83, Thick Crimson Overload 0.83..1.00)
    if (in_arc_span) {
        let is_red = u_arc >= 0.83;
        // Main upper WATTS scale arc
        let hw_main = select(1.05, 2.15, is_red) * max(dial_s * 0.75, 0.65);
        let d_arc_main = abs(r - r_arc) - hw_main;
        if (d_arc_main < 1.0) {
            let am = 1.0 - smoothstep(-0.5, 0.5, d_arc_main);
            col = mix(col, select(ink_black, ink_crimson, is_red), am * 0.96);
        }
        // Subtle thick crimson overload ribbon directly above main arc (0.83..1.00)
        if (u_arc >= 0.828 && u_arc <= 1.002) {
            let r_ov0 = r_arc + 2.4 * dial_s;
            let r_ov1 = r_arc + 7.2 * dial_s;
            let d_ov = max(r_ov0 - r, r - r_ov1);
            if (d_ov < 1.0) {
                let om = (1.0 - smoothstep(-0.5, 0.5, d_ov))
                    * smoothstep(0.826, 0.831, u_arc)
                    * smoothstep(1.004, 0.998, u_arc);
                col = mix(col, ink_crimson, om * 0.95);
            }
        }
        // Fine inner baseline arc
        let hw_in = 0.68 * max(dial_s * 0.72, 0.55);
        let d_arc_in = abs(r - (r_arc - 10.2 * dial_s)) - hw_in;
        if (d_arc_in < 1.0) {
            let aim = 1.0 - smoothstep(-0.5, 0.5, d_arc_in);
            col = mix(col, select(ink_black, ink_crimson, is_red), aim * 0.82);
        }
    }

    // 6. 48 Fine Radial Minor/Fifth Graduations + 9 Major Calibration Ticks (de-collided)
    if (r >= r_arc - 12.0 * dial_s && r <= r_arc + 14.0 * dial_s && u_arc >= -0.01 && u_arc <= 1.01) {
        var knots = array<f32, 9>(0.00, 0.14, 0.29, 0.45, 0.62, 0.74, 0.83, 0.92, 0.98);
        let idx_f = clamp(u_arc, 0.0, 1.0) * 48.0;
        let idx_i = clamp(i32(round(idx_f)), 0, 48);
        let u_t = f32(idx_i) / 48.0;
        var near_major = false;
        for (var kj = 0; kj < 9; kj = kj + 1) {
            if (abs(u_t - knots[kj]) < 0.015) {
                near_major = true;
            }
        }
        let da_px = abs(idx_f - f32(idx_i)) * ((ARC_END - ARC_START) / 48.0) * r;
        let is_fifth = (idx_i % 6) == 0;
        let tick_hw = select(0.55, 0.88, is_fifth) * max(dial_s * 0.68, 0.55);
        let t_r0 = r_arc - select(5.2, 8.8, is_fifth) * dial_s;
        let t_r1 = r_arc + select(6.2, 10.5, is_fifth) * dial_s;
        let in_t = !near_major && da_px < tick_hw + 0.9 && r >= t_r0 - 0.8 && r <= t_r1 + 0.8;
        if (in_t) {
            let tm = (1.0 - smoothstep(-0.5, 0.5, da_px - tick_hw))
                * smoothstep(-0.5, 0.5, r - t_r0)
                * (1.0 - smoothstep(-0.5, 0.5, r - t_r1));
            col = mix(col, select(ink_black, ink_crimson, u_t >= 0.83), tm * select(0.84, 0.94, is_fifth));
        }

        // Exact 9 major WATTS / dB knot ticks
        for (var ki = 0; ki < 9; ki = ki + 1) {
            let uk = knots[ki];
            let dak = abs(u_arc - uk) * (ARC_END - ARC_START) * r;
            let m_hw = 1.08 * max(dial_s * 0.72, 0.65);
            let mr0 = r_arc - 10.6 * dial_s;
            let mr1 = r_arc + 12.8 * dial_s;
            if (dak < m_hw + 0.9 && r >= mr0 - 0.8 && r <= mr1 + 0.8) {
                let km = (1.0 - smoothstep(-0.5, 0.5, dak - m_hw))
                    * smoothstep(-0.5, 0.5, r - mr0)
                    * (1.0 - smoothstep(-0.5, 0.5, r - mr1));
                col = mix(col, select(ink_black, ink_crimson, uk >= 0.829), km * 0.98);
            }
        }
    }

    // 7. 1:1 Physical-Pixel fontdue Dial Scale Ink (exact integer textureLoad — zero blur!)
    let cov_dims = vec2<i32>(textureDimensions(t_dial_cov));
    let tag_dims = vec2<i32>(textureDimensions(t_dial_tag));
    let tx = clamp(i32(floor(lx)), 0, cov_dims.x - 1);
    let win_hi = i32(round(wh));
    var ty = clamp(i32(floor(ly)), 0, win_hi - 1);
    // Swap legend band strictly above the bottom-center movement bridge cap to RIGHT channel text
    let strip_h = max(cov_dims.y - right_strip_y0, 1);
    let cap_h_px = clamp(wh * 0.125, 16.0, 120.0);
    let leg_y1 = i32(round(wh - 1.04 * cap_h_px));
    let leg_y0 = max(leg_y1 - strip_h, 0);
    if (is_right && ty >= leg_y0 && ty < leg_y1) {
        ty = clamp(right_strip_y0 + (ty - leg_y0), right_strip_y0, cov_dims.y - 1);
    }
    let ink_cov = textureLoad(t_dial_cov, vec2<i32>(tx, ty), 0).r;
    if (ink_cov > 0.004) {
        let tag_v = textureLoad(
            t_dial_tag,
            vec2<i32>(clamp(tx / 2, 0, tag_dims.x - 1), clamp(ty / 2, 0, tag_dims.y - 1)),
            0,
        ).r;
        if (tag_v >= 0.50) {
            if (range_x01) {
                let badge_col = mix(ink_crimson, srgb_to_aces_hdr(vec3<f32>(0.78, 0.14, 0.02)), 0.35);
                col = mix(col, badge_col, ink_cov * 0.96);
            }
        } else if (tag_v >= 0.16) {
            col = mix(col, ink_crimson, ink_cov * 0.98);
        } else {
            col = mix(col, ink_black, ink_cov * 0.96);
        }
    }

    // 8. Peak-Hold Indicator Tick along Arc (optional switch)
    if (peak_hold_on && peak_hold_u > 0.002) {
        let pk_ang = mix(ARC_START, ARC_END, clamp(peak_hold_u, 0.0, 1.005));
        let pk_d = vec2<f32>(cos(pk_ang), sin(pk_ang));
        let pk_p = vec2<f32>(-pk_d.y, pk_d.x);
        let pk_along = dot(rel_p, pk_d);
        let pk_side = abs(dot(rel_p, pk_p));
        let pk_hw = 1.45 * max(dial_s * 0.75, 0.75);
        let d_pk = max(pk_side - pk_hw, max((r_arc - 9.0 * dial_s) - pk_along, pk_along - (r_arc + 10.0 * dial_s)));
        if (d_pk < 1.0) {
            let pkm = 1.0 - smoothstep(-0.5, 0.5, d_pk);
            let pk_col = select(
                vec3<f32>(0.98, 0.24, 0.05),
                vec3<f32>(1.45, 0.18, 0.06),
                peak_hold_u >= 0.83,
            );
            col = mix(col, pk_col * (0.25 + 0.75 * clamp(lamp_gain, 0.0, 1.0)), pkm * 0.94);
        }
    }

    // 9. Recessed Ruby-Red PEAK Overload Jewel LED (> -2.5 dBFS HDR 1.85 crimson glow)
    let d_led = length(lp - led_pos);
    let led_r = clamp(5.8 * dial_s, 2.8, 18.0);
    if (d_led < led_r * 4.5) {
        if (peak_led > 0.02) {
            let halo = exp(-pow(d_led / max(led_r * 2.1, 1.0), 2.0)) * 0.42 * peak_led;
            col += vec3<f32>(1.05, 0.09, 0.03) * halo;
        }
        let bezel_m = 1.0 - smoothstep(-0.5, 0.5, d_led - (led_r + 1.5 * dial_s));
        col = mix(col, srgb_to_aces_hdr(vec3<f32>(0.025, 0.015, 0.012)), bezel_m * 0.96);
        let lens_m = 1.0 - smoothstep(-0.5, 0.5, d_led - led_r);
        let unlit_ruby = srgb_to_aces_hdr(vec3<f32>(0.22, 0.025, 0.020)) * (0.45 + 0.55 * heat);
        let hot_core = exp(-pow(d_led / max(led_r * 0.55, 0.6), 2.0));
        let lit_ruby = mix(vec3<f32>(1.65, 0.10, 0.04), vec3<f32>(2.45, 0.62, 0.42), hot_core * 0.55);
        col = mix(col, mix(unlit_ruby, lit_ruby, clamp(peak_led, 0.0, 1.0)), lens_m);
        // Glass specular crescent on unlit/lit ruby dome
        let glint = exp(-pow(length((lp - led_pos) + vec2<f32>(led_r * 0.30, led_r * 0.32)) / max(led_r * 0.32, 0.5), 2.0));
        col += vec3<f32>(0.36, 0.24, 0.20) * glint * lens_m * 0.45;
    }

    // 10. Tapered Knife-Edge Pointer Needle + Soft Offset Tungsten Cast Parallax Shadow
    let needle_ang = mix(ARC_START, ARC_END, clamp(vu_pos, 0.0, 1.015));
    let n_dir = vec2<f32>(cos(needle_ang), sin(needle_ang));
    let n_perp = vec2<f32>(-n_dir.y, n_dir.x);
    let r_n_base = r_arc * 0.10;
    let r_n_tip = r_arc + 13.5 * dial_s;
    let hw_base = 2.65 * max(dial_s * 0.85, 0.65);
    let hw_tip = 0.58 * max(dial_s * 0.72, 0.48);

    // Cast shadow offset beneath needle (+3.5 px X, +4.5 px Y scaled)
    let sh_off = vec2<f32>(3.5, 4.5) * dial_s;
    let sh_eval = eval_needle_sdf(lp - sh_off, piv, n_dir, n_perp, r_n_base, r_n_tip, hw_base * 1.15, hw_tip * 1.25);
    let sh_penumbra = clamp(1.8 * dial_s, 1.4, 7.5);
    let sh_m = (1.0 - smoothstep(-0.6, sh_penumbra, sh_eval.x)) * (0.34 + 0.18 * clamp(lamp_gain, 0.0, 1.0));
    col *= (1.0 - clamp(sh_m * 0.78, 0.0, 0.62));

    // Matte-black tapered knife-edge needle with razor-sharp 1.0 px AA & subtle tungsten edge highlight
    let n_eval = eval_needle_sdf(lp, piv, n_dir, n_perp, r_n_base, r_n_tip, hw_base, hw_tip);
    if (n_eval.x < 1.2) {
        let nm = 1.0 - smoothstep(-0.5, 0.5, n_eval.x);
        let side_s = dot(rel_p, n_perp);
        let edge_rim = exp(-pow((side_s + hw_base * (1.0 - 0.65 * n_eval.y)) / 0.85, 2.0));
        var n_col = srgb_to_aces_hdr(vec3<f32>(0.022, 0.018, 0.016));
        n_col += vec3<f32>(0.24, 0.14, 0.06) * edge_rim * 0.65 * clamp(lamp_gain, 0.1, 1.0);
        // Very subtle warm crimson-tipped knife-edge paint on top 8% for luxury instrument fidelity
        if (n_eval.y > 0.90) {
            let tip_m = smoothstep(0.90, 0.93, n_eval.y);
            n_col = mix(n_col, srgb_to_aces_hdr(vec3<f32>(0.68, 0.10, 0.04)) * (0.25 + 0.75 * lamp_gain), tip_m * 0.78);
        }
        col = mix(col, min(n_col, vec3<f32>(0.92)), nm);
    }

    // 11. Brushed Black-Anodized Bottom-Center d'Arsonval Movement Bridge Cap + Twin Micro-Screws
    let cap_hw = clamp(ww * 0.165, 36.0, 260.0);
    let cap_h = clamp(wh * 0.125, 16.0, 120.0);
    let cap_c = vec2<f32>(ww * 0.5, wh - cap_h * 0.42);
    let d_cap = sd_round_box(lp - cap_c, vec2<f32>(cap_hw, cap_h * 0.62), clamp(10.0 * dial_s, 4.0, 34.0));
    if (d_cap < 4.5 * dial_s) {
        if (d_cap > 0.0) {
            let cap_ao = exp(-d_cap / max(2.8 * dial_s, 1.0)) * 0.55;
            col *= (1.0 - cap_ao);
        }
        if (d_cap < 1.0) {
            let cm = 1.0 - smoothstep(-0.5, 0.5, d_cap);
            let cu = clamp((lx - (ww * 0.5 - cap_hw)) / max(cap_hw * 2.0, 1.0), 0.0, 1.0);
            let cv = clamp((ly - (wh - cap_h)) / max(cap_h, 1.0), 0.0, 1.0);
            let c_brush = (hash21(vec2<f32>(floor(lx * 0.025), floor(ly))) - 0.5) * 0.07;
            var cap_col = srgb_to_aces_hdr(vec3<f32>(0.044, 0.046, 0.054)) * (0.78 + 0.36 * (1.0 - cv)) * (1.0 + c_brush);
            // Warm top-edge tungsten catchlight curving along movement bridge dome
            let rim_top = exp(-pow((d_cap + 1.0) / 0.9, 2.0)) * smoothstep(0.65, 0.0, cv);
            cap_col += vec3<f32>(0.42, 0.22, 0.08) * rim_top * (0.25 + 0.75 * lamp_gain);

            // Twin machined stainless Phillips micro-screws
            let scr_r = clamp(3.6 * dial_s, 1.8, 12.0);
            let scr_off = cap_hw * 0.68;
            let scr_y = wh - cap_h * 0.36;
            for (var si = 0; si < 2; si = si + 1) {
                let sc = vec2<f32>(ww * 0.5 + select(-scr_off, scr_off, si == 1), scr_y);
                let ds = length(lp - sc);
                if (ds < scr_r + 1.6) {
                    let well_m = 1.0 - smoothstep(-0.5, 0.5, ds - (scr_r + 0.8));
                    cap_col = mix(cap_col, vec3<f32>(0.012, 0.012, 0.016), well_m);
                    let sm = 1.0 - smoothstep(-0.5, 0.5, ds - scr_r);
                    let sv = clamp(0.5 + (lp.y - sc.y - (lp.x - sc.x) * 0.4) / max(scr_r * 2.0, 1.0), 0.0, 1.0);
                    var metal = mix(vec3<f32>(0.36, 0.34, 0.31), vec3<f32>(0.09, 0.09, 0.11), sv);
                    let cross_a = seg_dist(lp, sc + vec2<f32>(-scr_r * 0.55, -scr_r * 0.2), sc + vec2<f32>(scr_r * 0.55, scr_r * 0.2)).x;
                    let cross_b = seg_dist(lp, sc + vec2<f32>(scr_r * 0.2, -scr_r * 0.55), sc + vec2<f32>(-scr_r * 0.2, scr_r * 0.55)).x;
                    let slot_m = 1.0 - smoothstep(0.3, 1.1, min(cross_a, cross_b));
                    metal = mix(metal, vec3<f32>(0.01, 0.01, 0.01), slot_m * 0.85);
                    cap_col = mix(cap_col, metal, sm);
                }
            }
            let _unused_cu = cu;
            col = mix(col, min(cap_col, vec3<f32>(0.94)), cm);
        }
    }

    // 12. Anti-Reflective Optical Glass Cover & Brow Inner Shadow Vignette
    let from_top = ly - wall_w;
    let brow_sh = 1.0 - 0.54 * exp(-max(from_top, 0.0) / max(11.0 * dial_s, 2.0)) * smoothstep(26.0 * dial_s, 0.0, from_top);
    let side_sh = 1.0 - 0.28 * exp(-max(min(d_edge_l, d_edge_r) - wall_w, 0.0) / max(7.0 * dial_s, 2.0));
    col *= brow_sh * side_sh;

    let diag = (u * 0.72 + v * 0.56) - 0.36;
    let glass_wide = exp(-diag * diag * 11.0) * 0.022 * (1.0 - v * 0.60);
    let glass_thin = exp(-pow(diag + 0.14, 2.0) * 68.0) * 0.014 * (1.0 - v * 0.50);
    col += vec3<f32>(0.96, 0.90, 0.82) * (glass_wide + glass_thin);

    // Subtle 1.0 px inner glass seal edge
    let d_seal = d_min - wall_w;
    let seal = exp(-pow(d_seal / 0.85, 2.0));
    col += vec3<f32>(0.24, 0.13, 0.04) * seal * (0.15 + 0.45 * clamp(lamp_gain, 0.0, 1.0));

    return clamp(col, vec3<f32>(0.0), vec3<f32>(16.0));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let tw = u_vu.canvas.x;
    let th = u_vu.canvas.y;
    let lwin = u_vu.left_win;
    let rwin = u_vu.right_win;

    var out_c: vec3<f32>;
    if (px >= lwin.x && px <= lwin.x + lwin.z && py >= lwin.y && py <= lwin.y + lwin.w) {
        out_c = shade_meter_window(
            px,
            py,
            lwin,
            false,
            u_vu.needle_state.x,
            u_vu.needle_state.z,
            u_vu.lamps_and_flags.x,
        );
    } else if (px >= rwin.x && px <= rwin.x + rwin.z && py >= rwin.y && py <= rwin.y + rwin.w) {
        out_c = shade_meter_window(
            px,
            py,
            rwin,
            true,
            u_vu.needle_state.y,
            u_vu.needle_state.w,
            u_vu.lamps_and_flags.y,
        );
    } else {
        out_c = shade_frame_metal(px, py, tw, th, lwin.x, rwin.x, lwin.z);
    }

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(out_c, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0));
}
