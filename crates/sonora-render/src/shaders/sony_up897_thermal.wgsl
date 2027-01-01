// sony-up897-thermal — Sony UP-897MD Medical 325-DPI Thermal Sonogram & 64-Band Clinical RTA
// 1:1 resolution-proportional layout up to 8192 x 4320. Compiled with GROUP0_WGSL_HEADER prepended.

const SONO_ROWS: u32 = 96u;
const SONO_ROW_VEC4: u32 = 16u;
const RTA_BASE: u32 = 1536u;

struct Up897ThermalUniform {
    canvas: vec4<f32>,          // [tw, th, hdr_h, ftr_h]
    sono_sheet_rect: vec4<f32>, // [x, y, w, h]
    sono_plot_rect: vec4<f32>,  // [x, y, w, h]
    rta_panel_rect: vec4<f32>,  // [x, y, w, h]
    rta_plot_rect: vec4<f32>,   // [x, y, w, h]
    badges: array<vec4<f32>, 4>,
    params_a: vec4<f32>,        // [char_contrast, scroll_rate, polarity_film_01, bright_trim]
    state_a: vec4<f32>,         // [scroll_frac, burn_heat, silent_gate, power_on_01]
    state_b: vec4<f32>,         // [freeze_copy_01, print_pulse_01, time_sec, avg_energy]
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_up: Up897ThermalUniform;
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;
@group(1) @binding(3) var t_ink: texture_2d<f32>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 1000.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.90);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    return clamp((-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / max(2.0 * a, 1.0e-5), 0.0, 2.4);
}

fn srgb_to_hdr(cs: vec3<f32>) -> vec3<f32> {
    let lin = vec3<f32>(srgb_ch_to_lin(cs.r), srgb_ch_to_lin(cs.g), srgb_ch_to_lin(cs.b));
    return vec3<f32>(aces_inv_ch(lin.r), aces_inv_ch(lin.g), aces_inv_ch(lin.b));
}

fn pick_f32_4(v: vec4<f32>, c: u32) -> f32 {
    switch (c) {
        case 0u: { return v.x; }
        case 1u: { return v.y; }
        case 2u: { return v.z; }
        default: { return v.w; }
    }
}

fn read_sono(row_u: u32, band_u: u32) -> f32 {
    let r_cl = min(row_u, SONO_ROWS - 1u);
    let b_cl = min(band_u, 63u);
    let v = data_buf[r_cl * SONO_ROW_VEC4 + (b_cl >> 2u)];
    return safe01(pick_f32_4(v, b_cl & 3u));
}

fn load_ink(ix: i32, iy: i32) -> f32 {
    let d = textureDimensions(t_ink);
    if (ix < 0 || ix >= i32(d.x) || iy < 0 || iy >= i32(d.y)) { return 0.0; }
    return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn paper_grain(px: f32, py: f32) -> f32 {
    let n = sin(px * 0.41 + py * 0.17) * 43758.5453;
    return (fract(n) - 0.5) * 0.012;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let ink = load_ink(i32(gid.x), i32(gid.y));

    let contrast = clamp(u_up.params_a.x, 0.55, 2.10);
    let film_mode = u_up.params_a.z > 0.5;
    let bright = clamp(u_up.params_a.w, 0.65, 1.35);
    let scroll_frac = fract(u_up.state_a.x);
    let burn_heat = safe01(u_up.state_a.y);
    let power_on = u_up.state_a.w > 0.5;
    let print_pulse = safe01(u_up.state_b.y);
    let freeze_on = u_up.state_b.x > 0.5;

    let sh = u_up.sono_sheet_rect;
    let sp = u_up.sono_plot_rect;
    let rp_box = u_up.rta_panel_rect;
    let rp = u_up.rta_plot_rect;

    // Dark recessed clinical platen frame surrounding both bays.
    var col = srgb_to_hdr(select(vec3<f32>(0.085, 0.098, 0.118), vec3<f32>(0.045, 0.068, 0.102), film_mode));

    // Vertical divider seam between thermal paper bay and clinical RTA bay.
    let gut_mid = (sh.x + sh.z + rp_box.x) * 0.5;
    if (abs(px - gut_mid) < max(u_up.canvas.x * 0.0011, 1.0)) {
        col = srgb_to_hdr(select(vec3<f32>(0.24, 0.27, 0.31), vec3<f32>(0.12, 0.28, 0.40), film_mode));
    }

    // LEFT 66%: Glossy UPP-110HG Silver-Halide Paper or Blue-Base Radiology Film.
    if (px >= sh.x && px <= sh.x + sh.z && py >= sh.y && py <= sh.y + sh.w) {
        let su = (px - sh.x) / max(sh.z, 1.0);
        let sv = (py - sh.y) / max(sh.w, 1.0);
        let sheen = 0.028 * exp(-pow((su - 0.36) * 2.6, 2.0));
        let curl_edge = 1.0 - 0.045 * smoothstep(0.06, 0.0, sv) - 0.032 * smoothstep(0.04, 0.0, su);
        let g_n = paper_grain(px, py);

        let p_srgb = clamp((vec3<f32>(0.916, 0.900, 0.864) + sheen + g_n) * curl_edge, vec3<f32>(0.78, 0.76, 0.72), vec3<f32>(0.945, 0.935, 0.905));
        let f_srgb = clamp((vec3<f32>(0.048, 0.088, 0.156) + g_n * 0.45) * (0.94 + sheen * 1.4), vec3<f32>(0.02, 0.04, 0.08), vec3<f32>(0.14, 0.22, 0.32));
        let base_srgb = select(p_srgb, f_srgb, film_mode);
        let ink_srgb = select(vec3<f32>(0.11, 0.13, 0.16), vec3<f32>(0.72, 0.92, 1.00), film_mode);

        var s_col = base_srgb;
        let hdr_line_y = sh.y + u_up.canvas.z;
        if (abs(py - hdr_line_y) < max(u_up.canvas.y * 0.0022, 0.9)) {
            s_col = mix(s_col, ink_srgb, 0.62);
        }

        // Millimeter margin ruler ticks along left & right edges of sonogram plot.
        if (py >= sp.y && py <= sp.y + sp.w) {
            let mm_step = max(sp.w / 24.0, 6.0);
            let major_step = mm_step * 5.0;
            let py_up = (sp.y + sp.w) - py;
            let mm_phase = fract(py_up / mm_step + scroll_frac * 0.30);
            let major = fract(py_up / major_step + scroll_frac * 0.06) < 0.04;
            let tick_w = max(sh.z * select(0.010, 0.018, major), 4.0);
            let on_left = px < sp.x && px >= sp.x - tick_w;
            let on_right = px > sp.x + sp.z && px <= sp.x + sp.z + tick_w;
            if (mm_phase < 0.14 && (on_left || on_right)) {
                s_col = mix(s_col, ink_srgb, select(0.42, 0.78, major));
            }
        }

        // Inner upward-scrolling 96-row x 64-band CQT sonogram.
        if (px >= sp.x && px <= sp.x + sp.z && py >= sp.y && py <= sp.y + sp.w) {
            let u_b = clamp((px - sp.x) / max(sp.z, 1.0), 0.0, 1.0);
            let v_up = clamp((sp.y + sp.w - py) / max(sp.w, 1.0), 0.0, 1.0);

            let b_f = u_b * 63.0;
            let b0 = u32(floor(b_f));
            let b1 = min(b0 + 1u, 63u);
            let bt = fract(b_f);

            let row_f = (1.0 - v_up) * f32(SONO_ROWS - 1u) - scroll_frac * 0.5;
            let row_cl = clamp(row_f, 0.0, f32(SONO_ROWS - 1u));
            let r0 = u32(floor(row_cl));
            let r1 = min(r0 + 1u, SONO_ROWS - 1u);
            let rt = fract(row_cl);

            let s00 = read_sono(r0, b0);
            let s10 = read_sono(r0, b1);
            let s01 = read_sono(r1, b0);
            let s11 = read_sono(r1, b1);
            let raw_e = mix(mix(s00, s10, bt), mix(s01, s11, bt), rt);
            let sig_m = smoothstep(0.002, 0.030, raw_e);
            let density = clamp(pow(max(raw_e, 0.0001), 0.76) * contrast * 1.18, 0.0, 1.0) * sig_m;

            // Subtle 325-dpi thin-film thermal head scan micro-ribs (kept >= 0.96 so silent paper stays bright ivory).
            let rib_freq = 3.14159 * min(max(sp.w / 140.0, 0.9), 2.4);
            let scan_rib = 0.975 + 0.025 * sin(py * rib_freq);

            // Paper burn: clean unburned ivory -> cool slate-sepia -> glossy carbon-black char.
            let char_mid = vec3<f32>(0.36, 0.37, 0.40);
            let char_dark = vec3<f32>(0.055, 0.062, 0.075);
            let burn_paper = select(
                mix(p_srgb, char_mid, smoothstep(0.04, 0.50, density)),
                mix(char_mid, char_dark, smoothstep(0.48, 0.96, density)),
                density > 0.48,
            ) * select(1.0, scan_rib, density > 0.01);

            // Blue-base radiology film burn: dark indigo -> diagnostic cyan -> luminous bone-white.
            let film_mid = vec3<f32>(0.18, 0.64, 0.84);
            let film_hot = vec3<f32>(0.90, 0.94, 0.98);
            let burn_film = select(
                mix(f_srgb, film_mid, smoothstep(0.04, 0.56, density)),
                mix(film_mid, film_hot, smoothstep(0.54, 0.98, density)),
                density > 0.54,
            );
            s_col = select(burn_paper, burn_film, film_mode);

            // Subtle calibrated frequency & time cross-grid (safe on silence in both Paper & Film).
            let grid_x = abs(fract(u_b * 6.0) - 0.5);
            let grid_y = abs(fract(v_up * 5.0 - scroll_frac * 0.05) - 0.5);
            let gw = max(0.0045, 0.85 / max(sp.z, 1.0) * 6.0);
            let gh = max(0.0065, 0.85 / max(sp.w, 1.0) * 5.0);
            if (grid_x > 0.5 - gw || grid_y > 0.5 - gh) {
                let g_tint = select(vec3<f32>(0.76, 0.74, 0.70), vec3<f32>(0.11, 0.21, 0.34), film_mode);
                s_col = mix(s_col, g_tint, 0.22);
            }

            // Bottom thermal printhead burn-line glow strictly gated by active signal/burn_heat (0.0 on silence!).
            let d_head = (sp.y + sp.w) - py;
            let head_span = max(sp.w * 0.022, 5.0);
            let head_gate = smoothstep(0.001, 0.025, raw_e + burn_heat) * select(0.0, 1.0, power_on);
            if (d_head < head_span && head_gate > 0.001) {
                let head_int = exp(-d_head / max(head_span * 0.28, 1.4)) * (0.68 * raw_e + 0.38 * burn_heat + 0.25 * print_pulse) * head_gate;
                let head_rgb = select(vec3<f32>(0.98, 0.50, 0.14), vec3<f32>(0.24, 0.94, 1.00), film_mode);
                s_col = mix(s_col, head_rgb, clamp(head_int * 0.78, 0.0, 0.85));
            }
        } else {
            // Apply t_ink strictly outside sono_plot_rect (header & footer legends).
            s_col = mix(s_col, ink_srgb, ink * 0.92);
        }

        // Paper border rule framing inner sonogram plot.
        let on_bx = (abs(px - sp.x) < 0.9 || abs(px - (sp.x + sp.z)) < 0.9) && py >= sp.y && py <= sp.y + sp.w;
        let on_by = (abs(py - sp.y) < 0.9 || abs(py - (sp.y + sp.w)) < 0.9) && px >= sp.x && px <= sp.x + sp.z;
        if (on_bx || on_by) {
            s_col = mix(s_col, ink_srgb, 0.45);
        }

        col = srgb_to_hdr(s_col * clamp(bright, 0.86, 1.04));
        if (print_pulse > 0.02 && abs(py - (sp.y + sp.w - 1.0)) < 1.8 && px >= sp.x && px <= sp.x + sp.z && power_on) {
            col += vec3<f32>(0.65, 0.32, 0.08) * print_pulse;
        }
    }

    // RIGHT 34%: Clinical OSD telemetry badges + 64-band live RTA bargraph.
    if (px >= rp_box.x && px <= rp_box.x + rp_box.z && py >= rp_box.y && py <= rp_box.y + rp_box.w) {
        let p_bg_srgb = select(vec3<f32>(0.055, 0.072, 0.092), vec3<f32>(0.036, 0.062, 0.105), film_mode);
        let accent = select(vec3<f32>(0.22, 0.92, 0.62), vec3<f32>(0.34, 0.88, 1.00), film_mode);
        let amber = vec3<f32>(0.98, 0.66, 0.18);
        var r_col = srgb_to_hdr(p_bg_srgb);

        // 2x2 framed clinical badges.
        var in_badge = false;
        for (var bi_box: u32 = 0u; bi_box < 4u; bi_box = bi_box + 1u) {
            let b = u_up.badges[bi_box];
            if (px >= b.x && px <= b.z && py >= b.y && py <= b.w) {
                in_badge = true;
                let bw = max(u_up.canvas.x * 0.0009, 1.0);
                let on_edge = abs(px - b.x) < bw || abs(px - b.z) < bw || abs(py - b.y) < bw || abs(py - b.w) < bw;
                let edge_tint = select(accent, amber, (bi_box == 1u && freeze_on) || (bi_box == 3u && print_pulse > 0.02));
                let plate = select(vec3<f32>(0.030, 0.044, 0.060), vec3<f32>(0.022, 0.040, 0.074), film_mode);
                let b_base = select(plate, mix(plate, edge_tint, 0.68), on_edge);
                let txt_tint = select(vec3<f32>(0.86, 0.95, 0.96), amber, (bi_box == 3u && print_pulse > 0.02));
                r_col = srgb_to_hdr(mix(b_base, txt_tint, ink * 0.95));
            }
        }

        // Subtle calibrated dB horizontal gridlines (kept dim so silence stays cleanly unlit).
        for (var gi: u32 = 0u; gi < 5u; gi = gi + 1u) {
            let gy = rp.y + rp.w - rp.w * (f32(4u - gi) * 0.25 * 0.86);
            if (px >= rp.x && px <= rp.x + rp.z && abs(py - gy) < max(rp.w * 0.0032, 0.7)) {
                r_col = mix(r_col, srgb_to_hdr(vec3<f32>(0.24, 0.34, 0.38)), 0.42);
            }
        }

        let in_rta = px >= rp.x && px <= rp.x + rp.z && py >= rp.y && py <= rp.y + rp.w;
        if (in_rta && power_on) {
            let u_r = clamp((px - rp.x) / max(rp.z, 1.0), 0.0, 1.0);
            let b_pos = u_r * 64.0;
            let bi = u32(clamp(floor(b_pos), 0.0, 63.0));
            let lx = fract(b_pos);
            let bar_m = smoothstep(0.08, 0.20, lx) * (1.0 - smoothstep(0.80, 0.92, lx));

            let rv = data_buf[RTA_BASE + bi];
            let env_v = safe01(rv.x) * 0.86;
            let pk_v = safe01(rv.y) * 0.86;
            let v_up = (rp.y + rp.w - py) / max(rp.w, 1.0);

            if (env_v > 0.003 && v_up <= env_v && bar_m > 0.01) {
                let seg_m = smoothstep(0.10, 0.24, fract(v_up * 26.0));
                let hot_t = smoothstep(0.56, 0.82, v_up);
                let b_col = mix(accent, amber, hot_t);
                r_col += b_col * bar_m * (0.48 + 0.72 * seg_m) * bright;
            }
            if (pk_v > 0.012 && abs(v_up - pk_v) < max(0.012, 1.8 / max(rp.w, 1.0)) && bar_m > 0.01) {
                r_col += mix(amber, vec3<f32>(1.0), 0.45) * bar_m * 1.25 * bright;
            }
        } else if (!in_badge && !in_rta) {
            // dB axis labels & RTA Hz footer strictly outside rta_plot_rect.
            r_col = mix(r_col, srgb_to_hdr(vec3<f32>(0.76, 0.88, 0.90)), ink * 0.88);
        }

        // Subtle panel border outline.
        let p_edge = abs(px - rp_box.x) < 1.0 || abs(px - (rp_box.x + rp_box.z)) < 1.0 || abs(py - rp_box.y) < 1.0 || abs(py - (rp_box.y + rp_box.w)) < 1.0;
        if (p_edge) {
            r_col = mix(r_col, srgb_to_hdr(vec3<f32>(0.24, 0.34, 0.40)), 0.55);
        }
        col = r_col;
    }

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
