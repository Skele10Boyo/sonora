// Bespoke Unit #23: DuPont Kapton-HN Flex & Open-Cavity Ceramic ASIC Rig (24x18 COF Bare LED Dies)
// 1:1 native-DPI compute shader up to 8192x4320 with R8Unorm copper-etch polyimide nomenclature,
// translucent honey-amber Kapton-HN film (#8C4108 unlit -> #F59C24 lit), 45-degree rolled-copper
// serpentine fanout bus, annular vias, right-edge gold bonding fingers & 432 Chip-on-Flex dies.

const N_COLS: i32 = 24;
const N_ROWS: i32 = 18;

struct PcbKaptonFlexUniform {
    canvas: vec4<f32>,        // [tw, th, is_bare_01, zif_bias_on_01]
    film_rect: vec4<f32>,     // [x, y, w, h]
    hdr_rect: vec4<f32>,      // [x, y, w, h]
    matrix_rect: vec4<f32>,   // [x, y, w, h]
    bond_bus_rect: vec4<f32>, // [x, y, w, h]
    params_a: vec4<f32>,      // [kapton_scatter, copper_contrast, ice_gold_split, ghost_on_01]
    state_a: vec4<f32>,       // [time_sec, fast_transient, silent_gate, avg_energy]
    flags_a: vec4<f32>,       // [sss_backlight_01, peak_hold_01, bypass_01, 0.0]
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_kap: PcbKaptonFlexUniform;
@group(1) @binding(2) var<storage, read> band_buf: array<vec4<f32>>;
@group(1) @binding(3) var t_ink: texture_2d<f32>;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn in_rect(px: f32, py: f32, r: vec4<f32>) -> bool {
    return px >= r.x && px <= r.x + r.z && py >= r.y && py <= r.y + r.w;
}

fn sample_ink(ix: i32, iy: i32) -> f32 {
    let idims = textureDimensions(t_ink);
    if (ix < 0 || ix >= i32(idims.x) || iy < 0 || iy >= i32(idims.y)) { return 0.0; }
    return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let fr = u_kap.film_rect;
    let hr = u_kap.hdr_rect;
    let mr = u_kap.matrix_rect;
    let br = u_kap.bond_bus_rect;

    let zif_on = u_kap.canvas.w > 0.5;
    let kapton_scatter = clamp(safe_fin(u_kap.params_a.x), 0.25, 1.85);
    let copper_contrast = clamp(safe_fin(u_kap.params_a.y), 0.25, 1.85);
    let ice_gold_split = clamp(safe_fin(u_kap.params_a.z), 0.25, 0.90);
    let ghost_on = u_kap.params_a.w > 0.5;
    let t_sec = safe_fin(u_kap.state_a.x);
    let fast_tr = clamp(safe_fin(u_kap.state_a.y), 0.0, 1.0);
    let sig_gate = clamp(safe_fin(u_kap.state_a.z), 0.0, 1.0);
    let avg_e = clamp(safe_fin(u_kap.state_a.w), 0.0, 1.0);
    let sss_on = u_kap.flags_a.x > 0.5;
    let peak_hold_on = u_kap.flags_a.y > 0.5;
    let bypass_on = u_kap.flags_a.z > 0.5;
    let signal_live = zif_on && sig_gate > 1.0e-4;

    // DuPont Kapton-HN polyimide amber-orange palette & COF micro-photonic LED palette.
    let c_stiffener = vec3<f32>(0.028, 0.011, 0.002);
    let c_kapton_dark = vec3<f32>(0.072, 0.019, 0.0018);
    let c_kapton_mid = vec3<f32>(0.215, 0.068, 0.0065);
    let c_kapton_lit = vec3<f32>(0.680, 0.255, 0.018);
    let c_copper_rim = vec3<f32>(0.36, 0.140, 0.024);
    let c_gold_passive = vec3<f32>(0.22, 0.125, 0.026);
    let c_gold_hi = vec3<f32>(0.98, 0.78, 0.28);
    let c_ice_cyan = vec3<f32>(0.161, 0.859, 1.000);
    let c_ice_core = vec3<f32>(0.880, 0.980, 1.000);
    let c_tungsten_gold = vec3<f32>(1.000, 0.722, 0.180);
    let c_gold_core = vec3<f32>(1.000, 0.969, 0.929);
    let c_ink = vec3<f32>(0.86, 0.62, 0.28);

    let unit_p = max(fr.w / 300.0, 0.65);

    // Outer polyimide stiffener margin with punched tooling sprocket holes & copper fiducials.
    if (!in_rect(px, py, fr)) {
        var rim_col = c_stiffener;
        let hole_pitch = max(fr.x * 1.45, 12.0);
        let hx = (fract(px / hole_pitch) - 0.5) * hole_pitch;
        let hy = (fract(py / hole_pitch) - 0.5) * hole_pitch;
        let dh = length(vec2<f32>(hx, hy));
        let outer_r = max(hole_pitch * 0.28, 3.0);
        if (dh < outer_r * 0.55) {
            rim_col = vec3<f32>(0.004, 0.003, 0.002);
        } else if (dh < outer_r) {
            rim_col = vec3<f32>(0.14, 0.068, 0.012);
        }
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(rim_col, 1.0));
        return;
    }

    let ux = clamp((px - fr.x) / max(fr.z, 1.0), 0.0, 1.0);
    let uy = clamp((fr.y + fr.w - py) / max(fr.w, 1.0), 0.0, 1.0);
    let my_u = clamp((mr.y + mr.w - py) / max(mr.w, 1.0), 0.0, 1.0);

    let col_w = max(mr.z / f32(N_COLS), 1.0);
    let row_h = max(mr.w / f32(N_ROWS), 1.0);
    let ci_here = clamp(i32(floor((px - mr.x) / col_w)), 0, N_COLS - 1);

    // Radial sub-surface trans-illumination scatter (strictly 0.0 during digital silence or SSS off).
    var sss_field = 0.0;
    var sss_cyan = 0.0;
    var sss_gold = 0.0;
    if (signal_live && sss_on) {
        let bay_w = max(mr.z, 1.0);
        let bay_h = max(mr.w, 1.0);
        for (var off: i32 = -2; off <= 2; off = off + 1) {
            let bi = clamp(ci_here + off, 0, N_COLS - 1);
            let st_n = band_buf[bi];
            let lvl_n = clamp(safe_fin(st_n.x), 0.0, 1.0);
            let pk_n = clamp(safe_fin(st_n.y), lvl_n, 1.0);
            let bx_n = mr.x + (f32(bi) + 0.5) * col_w;
            let top_y_n = mr.y + bay_h * (1.0 - lvl_n);
            let pk_y_n = mr.y + bay_h * (1.0 - pk_n);
            let dx_n = (px - bx_n) / max(bay_w * 0.28, 1.0);
            let dy_over = max(top_y_n - py, 0.0) + max(py - (mr.y + bay_h), 0.0);
            let dy_body = dy_over / max(bay_h * 0.44, 1.0);
            let s_loc = lvl_n * exp(-(dx_n * dx_n + dy_body * dy_body * 1.4) * 5.8) * sig_gate;
            sss_field += s_loc;
            let in_gold = my_u > ice_gold_split;
            if (in_gold) { sss_gold += s_loc; } else { sss_cyan += s_loc; }
            let dy_pk = (py - pk_y_n) / max(bay_h * 0.22, 1.0);
            sss_gold += exp(-(dx_n * dx_n + dy_pk * dy_pk) * 10.5) * 0.26 * pk_n * sig_gate;
        }
        sss_field = clamp(sss_field * 0.36 * kapton_scatter, 0.0, 0.88);
    }

    // Translucent DuPont Kapton-HN honey-amber film with resolution-proportional polymer grain.
    let grain = 0.5 + 0.5 * sin(px * 0.14 / unit_p + sin(py * 0.08 / unit_p) * 1.4);
    var col = mix(c_kapton_dark, c_kapton_mid, clamp(0.18 + 0.72 * sss_field, 0.0, 1.0));
    col = mix(col, c_kapton_lit, clamp(sss_field * 0.74, 0.0, 0.78)) * (0.94 + 0.10 * grain);
    if (signal_live && sss_on) {
        col += (c_ice_cyan * clamp(sss_cyan * 0.032, 0.0, 0.065) + c_tungsten_gold * clamp(sss_gold * 0.042, 0.0, 0.085)) * kapton_scatter;
    }

    // 45-degree mitered rolled-annealed copper serpentine fanout bus & annular copper via rings.
    let in_legend_gutter = py < mr.y || py > mr.y + mr.w || px < mr.x;
    let fanout_zone = smoothstep(0.015, 0.045, ux) * (1.0 - smoothstep(0.92, 0.96, ux)) * select(1.0, 0.0, in_legend_gutter);
    let jog = clamp((ux - 0.30) * 0.62, 0.0, 0.12) - clamp((ux - 0.66) * 0.62, 0.0, 0.06);
    let bus_lane = abs(fract((uy + jog) * 11.0) - 0.5);
    let d_bus = bus_lane;
    let trace_core = (1.0 - smoothstep(0.085, 0.130, d_bus)) * fanout_zone;
    let trace_rim = (1.0 - smoothstep(0.115, 0.175, d_bus)) * (1.0 - trace_core) * fanout_zone;

    let v_gx = abs(fract(ux * 16.0) - 0.5) * 3.1;
    let v_gy = abs(fract((uy + jog) * 5.5) - 0.5);
    let d_via = length(vec2<f32>(v_gx, v_gy));
    let via_ring = (1.0 - smoothstep(0.055, 0.095, abs(d_via - 0.16))) * fanout_zone;

    // Physical backlit silhouette: dark copper shadow core + restrained warm amber-copper rim.
    let sil_dark = mix(1.0, max(0.12, 1.0 - 0.84 * copper_contrast), clamp(trace_core + via_ring * 0.80, 0.0, 1.0));
    col *= sil_dark;
    col += c_copper_rim * (trace_rim * (0.09 + 0.38 * sss_field) + via_ring * (0.06 + 0.24 * sss_field)) * min(copper_contrast, 1.65);

    // Subtle dark translucent polyimide laminate strips behind header, dB rail, and footer legends for 100% legibility.
    if (py < mr.y || py > mr.y + mr.w || px < mr.x) {
        col = mix(col, vec3<f32>(0.042, 0.013, 0.002), 0.72);
    }

    // Subtle polyimide header divider rule and matrix border frame.
    let hdr_rule_y = hr.y + hr.w - max(1.0, 1.15 * unit_p);
    if (px >= hr.x && px <= hr.x + hr.z && abs(py - hdr_rule_y) < max(0.75, 0.75 * unit_p)) {
        col = mix(col, c_copper_rim * 0.85, 0.85);
    }

    // Subtle matte copper border framing matrix_rect.
    let bay_d = min(min(abs(px - mr.x), abs(px - (mr.x + mr.z))), min(abs(py - mr.y), abs(py - (mr.y + mr.w))));
    if (in_rect(px, py, vec4<f32>(mr.x - 1.6, mr.y - 1.6, mr.z + 3.2, mr.w + 3.2)) && bay_d < max(1.0, 0.9 * unit_p)) {
        col = mix(col, c_copper_rim * 0.72, 0.78);
    }

    // Left calibrated 0..-48 dBFS tick hairlines immediately left of matrix_rect.
    if (px >= mr.x - max(8.0 * unit_p, 4.0) && px < mr.x - max(1.5 * unit_p, 1.0) && py >= mr.y && py <= mr.y + mr.w) {
        let m_y = mr.y + mr.w - py;
        let near_major = abs(fract((m_y / max(mr.w, 1.0)) * 4.0 + 0.5) - 0.5) * (mr.w * 0.25);
        let near_row = abs(fract(m_y / row_h + 0.5) - 0.5) * row_h;
        if (near_major < max(0.9, 0.8 * unit_p)) {
            col = mix(col, c_copper_rim * 0.95, 0.85);
        } else if (near_row < max(0.55, 0.45 * unit_p)) {
            col = mix(col, c_copper_rim * 0.45, 0.55);
        }
    }

    // Right-edge flex-to-ASIC 24k gold bonding fingers (36 lanes feeding Kyocera ceramic ASIC).
    if (in_rect(px, py, br)) {
        let bu = clamp((px - br.x) / max(br.z, 1.0), 0.0, 1.0);
        let bv = clamp((br.y + br.w - py) / max(br.w, 1.0), 0.0, 1.0);
        let finger = 1.0 - smoothstep(0.28, 0.42, abs(fract(bv * 18.0) - 0.5));
        let pf_g = select(0.0, smoothstep(0.002, 0.030, avg_e + fast_tr) * sig_gate, signal_live);
        let pulse_wave = 0.5 + 0.5 * sin(t_sec * 4.8 + bv * 28.0 - bu * 5.2);
        let fin_rgb = mix(c_gold_passive, c_gold_hi, pf_g * (0.35 + 0.65 * pulse_wave));
        col = mix(col, fin_rgb, finger * 0.86);
    }

    // 24 columns x 18 rows (432) of Chip-on-Flex (COF) bare micro-photonic LED dies.
    if (in_rect(px, py, mr)) {
        let local_ux = clamp((px - (mr.x + f32(ci_here) * col_w)) / col_w, 0.0, 1.0);
        let ri = clamp(i32(floor((mr.y + mr.w - py) / row_h)), 0, N_ROWS - 1);
        let row_y0 = mr.y + mr.w - f32(ri + 1) * row_h;
        let local_uy = clamp((row_y0 + row_h - py) / row_h, 0.0, 1.0);
        let row_frac = (f32(ri) + 0.5) / f32(N_ROWS);

        let st = band_buf[ci_here];
        let live_e = select(0.0, clamp(safe_fin(st.x), 0.0, 1.0), signal_live);
        let peak_e = select(0.0, clamp(safe_fin(st.y), live_e, 1.0), signal_live);
        let ghost_v = select(0.0, clamp(safe_fin(st.z), 0.0, 0.96), signal_live);
        let lit_rows = select(0, i32(round(live_e * f32(N_ROWS))), signal_live);
        let peak_row = select(
            -1,
            clamp(i32(round(peak_e * f32(N_ROWS))) - 1, -1, N_ROWS - 1),
            signal_live && peak_hold_on && peak_e > 0.02,
        );
        let is_lit = ri < lit_rows;
        let is_peak = peak_hold_on && (ri == peak_row) && (peak_row >= 0) && (peak_row >= lit_rows - 1);

        let dx_die = abs(local_ux - 0.50);
        let dy_die = abs(local_uy - 0.50);
        let d_die = length(vec2<f32>(dx_die * 2.2, dy_die * 2.0));
        let in_pad = dx_die < 0.30 && dy_die < 0.34;
        let in_bond = abs(dx_die - 0.32) < 0.055 && dy_die < 0.16;

        // Twin 24k gold ultrasonic wire-bond tabs: strictly dark passive gold when unlit.
        if (in_bond) {
            let tab_rgb = select(c_gold_passive, c_gold_hi * 0.78, is_lit || is_peak);
            col = mix(col, tab_rgb, 0.76);
        }

        if (is_lit || is_peak) {
            var die_c = select(
                mix(c_ice_cyan, c_tungsten_gold, smoothstep(ice_gold_split - 0.09, ice_gold_split + 0.09, row_frac)),
                c_tungsten_gold,
                is_peak,
            );
            if (bypass_on) {
                die_c = mix(die_c, c_gold_core, 0.18) * 0.78;
            }
            // Opaque dark silicon COF sub-mount occludes amber Kapton so ice-cyan stays vividly cyan.
            if (in_pad) {
                col = mix(col, vec3<f32>(0.012, 0.022, 0.030), 0.90);
            }
            let die_rect = (1.0 - smoothstep(0.18, 0.25, dx_die)) * (1.0 - smoothstep(0.20, 0.28, dy_die));
            let core_m = max(die_rect, exp(-d_die * d_die * 9.5));
            let core_tint = select(c_ice_core, c_gold_core, row_frac >= ice_gold_split || is_peak);
            let die_emit = mix(die_c, core_tint, exp(-d_die * d_die * 22.0) * 0.42) * (1.62 + 0.38 * fast_tr);
            col = mix(col, die_emit, clamp(core_m * 0.95, 0.0, 0.97));
            let halo_m = exp(-d_die * 3.0) * (1.0 - core_m) * 0.34 * (0.62 + 0.38 * kapton_scatter);
            col += die_c * halo_m;
        } else if (in_pad) {
            // Unlit dark bare silicon die silhouette inside polyimide laminations.
            col *= 0.36;
        }

        // Dashed Ghost Reference curve overlay strictly gated on live audio.
        if (ghost_on && signal_live && ghost_v > 0.005) {
            let ref_py = mr.y + mr.w * (1.0 - ghost_v);
            let d_ref = abs(py - ref_py);
            let dash = step(0.32, fract((px - mr.x) / max(col_w * 0.55, 4.0)));
            let line_w = max(1.2, 1.35 * unit_p);
            col += c_ice_core * exp(-pow(d_ref / line_w, 2.0)) * (0.36 + 0.44 * dash) * sig_gate;
        }
    }

    // Crisp R8Unorm copper-etch polyimide nomenclature strictly outside matrix_rect.
    if (!in_rect(px, py, mr)) {
        let ink = sample_ink(i32(gid.x), i32(gid.y));
        if (ink > 1.0e-3) {
            let ink_tint = select(c_ink * 0.58, c_ink, zif_on);
            col = mix(col, ink_tint, ink * 0.96);
        }
    }

    // Avoid wasting dynamic range on silent frames; keep subtle highlight cap on incandescent cores.
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.99, 0.97, 0.93) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
