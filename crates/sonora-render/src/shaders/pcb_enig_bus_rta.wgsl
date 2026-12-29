// Wave 21: Matte-Black ENIG 24k Gold Mastering PCB & Photon-Pulse Serpentine Bus RTA (1536x512 Rgba16Float)
// Ultra-matte #06070a FR-4 solder mask etched with mirror-specular 24k immersion-gold differential microstrip
// serpentine buses, perimeter via-stitching fences, D01..D32 silkscreen, and 32x22 physical 0402 SMD LEDs.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const N_COLS: i32 = 32;
const N_ROWS: i32 = 22;

struct Wave21Uniform {
    params_a: vec4<f32>, // [trace_pulse, enig_specular, via_halo, ghost_active]
    params_b: vec4<f32>, // [time_sec, dt_sec, fast_transient, downbeat_pulse]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w21: Wave21Uniform;
@group(1) @binding(2) var<storage, read> band_buf: array<vec4<f32>>;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

// Compact 3x5 bitmap glyph helper for crisp PCB silkscreen micro-designators (D01..D32)
fn glyph_bit(ch: i32, gx: i32, gy: i32) -> f32 {
    if (gx < 0 || gx > 2 || gy < 0 || gy > 4) { return 0.0; }
    let idx = gy * 3 + gx;
    var bits: u32 = 0u;
    if (ch == 10) { bits = 27502u; }       // D
    else if (ch == 0) { bits = 31599u; }   // 0
    else if (ch == 1) { bits = 11415u; }   // 1
    else if (ch == 2) { bits = 29671u; }   // 2
    else if (ch == 3) { bits = 29647u; }   // 3
    else if (ch == 4) { bits = 23497u; }   // 4
    else if (ch == 5) { bits = 31183u; }   // 5
    else if (ch == 6) { bits = 31215u; }   // 6
    else if (ch == 7) { bits = 29257u; }   // 7
    else if (ch == 8) { bits = 31727u; }   // 8
    else if (ch == 9) { bits = 31695u; }   // 9
    return f32((bits >> u32(14 - idx)) & 1u);
}

fn draw_desig(lx_px: f32, ly_px: f32, col_num: i32) -> f32 {
    // uy runs bottom->top while glyph_bit gy=0..4 runs top->bottom, so invert Y.
    let fy_inv = 5.0 - ly_px;
    let gy = i32(floor(fy_inv));
    if (gy < 0 || gy > 4) { return 0.0; }
    let gx_all = i32(floor(lx_px));
    var bit = 0.0;
    if (gx_all >= 0 && gx_all <= 2) {
        bit = glyph_bit(10, gx_all, gy);
    } else if (gx_all >= 4 && gx_all <= 6) {
        bit = glyph_bit(col_num / 10, gx_all - 4, gy);
    } else if (gx_all >= 8 && gx_all <= 10) {
        bit = glyph_bit(col_num % 10, gx_all - 8, gy);
    }
    if (bit < 0.5) { return 0.0; }
    let d = length(vec2<f32>(fract(lx_px) - 0.5, fract(fy_inv) - 0.5));
    return 1.0 - smoothstep(0.32, 0.58, d);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let fw = f32(dims.x);
    let fh = f32(dims.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let x0 = BEZEL_SAFE_INSET_PX;
    let x1 = fw - BEZEL_SAFE_INSET_PX;
    let y0 = BEZEL_SAFE_INSET_PX;
    let y1 = fh - BEZEL_SAFE_INSET_PX;
    if (px < x0 || px > x1 || py < y0 || py > y1) {
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(vec3<f32>(0.004, 0.005, 0.006), 1.0));
        return;
    }

    let trace_pulse = clamp(safe_fin(u_w21.params_a.x), 0.15, 1.85);
    let enig_spec = clamp(safe_fin(u_w21.params_a.y), 0.25, 1.80);
    let via_halo = clamp(safe_fin(u_w21.params_a.z), 0.10, 1.60);
    let ghost_on = safe_fin(u_w21.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w21.params_b.x);
    let fast_tr = clamp(safe_fin(u_w21.params_b.z), 0.0, 1.0);

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h; // 0 bottom, 1 top

    let c_fr4 = vec3<f32>(0.006, 0.007, 0.010);
    let c_gold = vec3<f32>(0.898, 0.741, 0.376);
    let c_gold_glint = vec3<f32>(1.00, 0.949, 0.745);
    let c_emerald = vec3<f32>(0.118, 0.941, 0.510);
    let c_amber = vec3<f32>(1.00, 0.729, 0.220);
    let c_vermilion = vec3<f32>(1.00, 0.231, 0.118);

    // Ultra-matte #06070a FR-4 solder mask with subtle woven fibreglass micro-texture
    let weave = 0.5 + 0.5 * sin(px * 0.42) * sin(py * 0.42);
    var col = c_fr4 * (0.85 + 0.38 * weave);

    // Active plot area geometry (leaving bottom serpentine fanout bus uy < 0.15 & top via rail uy > 0.87)
    let bay_x0 = 0.036;
    let bay_x1 = 0.964;
    let bay_y0 = 0.165;
    let bay_y1 = PLOT_HEADROOM_CAP - 0.015; // 0.825

    // Perimeter 24k ENIG gold ground plane rails + drilled via-stitching fences
    let on_edge = (ux < 0.026 || ux > 0.974 || uy < 0.042 || uy > 0.955);
    if (on_edge) {
        let aniso_g = 0.72 + 0.28 * sin(ux * 18.0 + uy * 8.0 - 0.8);
        col = mix(col, c_gold * (0.28 + 0.32 * aniso_g) * enig_spec, 0.78);
    }
    let via_pitch_x = 0.028;
    let via_pitch_y = 0.056;
    let near_v_rail = (abs(ux - 0.014) < 0.011 || abs(ux - 0.986) < 0.011);
    let near_h_rail = (abs(uy - 0.022) < 0.018 || abs(uy - 0.976) < 0.018);
    if (near_v_rail || near_h_rail) {
        let vfx = abs(fract(ux / via_pitch_x) - 0.5) * via_pitch_x * inner_w;
        let vfy = abs(fract(uy / via_pitch_y) - 0.5) * via_pitch_y * inner_h;
        let d_via = length(vec2<f32>(vfx, vfy));
        if (d_via < 4.5 && d_via > 2.2) {
            col += mix(c_gold, c_gold_glint, 0.55) * (0.45 + 0.35 * via_halo) * enig_spec;
        } else if (d_via <= 2.2) {
            col = vec3<f32>(0.002, 0.002, 0.003); // drilled hole core
        } else if (d_via < 11.0) {
            col += c_gold * exp(-d_via * 0.26) * 0.08 * via_halo;
        }
    }

    // 45-degree mitered serpentine differential microstrip 24k gold bus feeding each column (uy < bay_y0)
    let col_w_u = (bay_x1 - bay_x0) / f32(N_COLS);
    let ci = clamp(i32(floor((ux - bay_x0) / col_w_u)), 0, N_COLS - 1);
    let col_u0 = bay_x0 + f32(ci) * col_w_u;
    let local_ux = (ux - col_u0) / col_w_u; // 0..1 across column
    let st = band_buf[ci];
    let ax = band_buf[64 + ci];
    let live_e = clamp(safe_fin(st.x), 0.0, 1.0);
    let peak_e = clamp(safe_fin(st.y), live_e, 1.0);
    let pulse_ph = safe_fin(ax.x);
    let tr_burst = clamp(safe_fin(ax.w), 0.0, 1.0);

    // Serpentine meander differential pair in lower bus bay (uy in [0.048..bay_y0])
    if (ux >= bay_x0 && ux <= bay_x1 && uy >= 0.048 && uy < bay_y0) {
        let bus_t = (uy - 0.048) / max(bay_y0 - 0.048, 0.001);
        // 45-degree zig-zag serpentine wave offset
        let saw = abs(fract(bus_t * 3.0) * 2.0 - 1.0) - 0.5;
        let serp_x = 0.5 + clamp(saw * 0.58, -0.26, 0.26);
        let d_pair = abs(abs(local_ux - serp_x) - 0.075);
        let trace_m = 1.0 - smoothstep(0.022, 0.048, d_pair);
        let aniso_glint = 0.65 + 0.35 * cos((ux * 9.0 + uy * 5.0) * 3.14159);
        let base_gold = mix(c_gold * 0.42, c_gold_glint * 0.92, aniso_glint * 0.55) * enig_spec;

        // Dual staggered photon-current wavepackets racing UP the serpentine gold bus on active columns
        let pkt_a = fract(t_sec * (1.8 + 1.4 * live_e) + pulse_ph * 0.17 + f32(ci) * 0.29);
        let pkt_b = fract(pkt_a + 0.50);
        let pkt_wave = exp(-pow((bus_t - pkt_a) * 6.8, 2.0)) + 0.78 * exp(-pow((bus_t - pkt_b) * 7.4, 2.0));
        let bus_sig = live_e + tr_burst + fast_tr;
        let pkt_energy = select(0.0, (live_e * 1.28 + tr_burst * 1.10 + fast_tr * 0.52) * trace_pulse * pkt_wave, bus_sig > 0.002);
        col += base_gold * trace_m * 0.48 + mix(c_amber, c_gold_glint, 0.52) * trace_m * pkt_energy * 2.95;
        col += c_amber * exp(-d_pair * 20.0) * pkt_energy * 0.44 * via_halo;
    }

    // Fine gold inter-column bus guard trace & via dot in upper header
    if (ux >= bay_x0 && ux <= bay_x1 && uy >= bay_y1 + 0.008 && uy <= 0.945) {
        let cell_px = clamp(min(col_w_u * inner_w / 14.0, inner_h * 0.011), 1.5, 4.5);
        let dlx = (local_ux - 0.5) * col_w_u * inner_w / cell_px + 5.5;
        let dly = (uy - (bay_y1 + 0.022)) * inner_h / cell_px;
        let mk = draw_desig(dlx, dly, ci + 1);
        col = mix(col, vec3<f32>(0.88, 0.84, 0.72), mk * 0.78);
    }

    // 32 columns x 22 rows of physical 0402 SMD LED chip packages inside active bay
    if (ux >= bay_x0 && ux <= bay_x1 && uy >= bay_y0 && uy <= bay_y1) {
        let row_h_u = (bay_y1 - bay_y0) / f32(N_ROWS);
        let ri = clamp(i32(floor((uy - bay_y0) / row_h_u)), 0, N_ROWS - 1);
        let local_uy = (uy - (bay_y0 + f32(ri) * row_h_u)) / row_h_u;
        let row_frac = (f32(ri) + 0.5) / f32(N_ROWS);

        let lit_rows = i32(round(live_e * f32(N_ROWS)));
        let peak_row = clamp(i32(round(peak_e * f32(N_ROWS))) - 1, -1, N_ROWS - 1);
        let is_lit = ri < lit_rows;
        let is_peak = (ri == peak_row) && (peak_row >= 0) && (peak_row >= lit_rows - 1);

        // Twin fine vertical 24k gold PCB feed traces underneath each SMD column
        let on_under_trace = abs(abs(local_ux - 0.5) - 0.22) < 0.028;
        if (on_under_trace) {
            col += c_gold * 0.16 * enig_spec;
        }

        // Physical 0402 SMD package geometry: left/right gold solder meniscus fillets + central ceramic body + emitter die
        let in_pkg_y = local_uy >= 0.20 && local_uy <= 0.80;
        let in_pkg_x = local_ux >= 0.14 && local_ux <= 0.86;
        let in_pad_l = local_ux >= 0.14 && local_ux <= 0.30 && in_pkg_y;
        let in_pad_r = local_ux >= 0.70 && local_ux <= 0.86 && in_pkg_y;
        let in_body = local_ux > 0.30 && local_ux < 0.70 && in_pkg_y;
        let d_die = length(vec2<f32>((local_ux - 0.50) * 2.4, (local_uy - 0.50) * 1.9));

        var emit_col = vec3<f32>(0.0);
        if (is_peak) {
            emit_col = c_vermilion;
        } else if (is_lit) {
            emit_col = mix(c_emerald, c_amber, smoothstep(0.42, 0.86, row_frac));
        }

        if (in_pad_l || in_pad_r) {
            // Convex 24k gold solder fillet meniscus highlight
            let pad_u = select((local_ux - 0.70) / 0.16, (local_ux - 0.14) / 0.16, in_pad_l);
            let meniscus = 0.55 + 0.45 * sin(pad_u * 3.14159);
            let fillet_col = mix(c_gold * 0.62, c_gold_glint * 1.10, meniscus * 0.65) * enig_spec;
            let refl_tint = select(vec3<f32>(0.0), emit_col * (0.48 + 0.52 * meniscus) * 1.15, is_lit || is_peak);
            col = fillet_col + refl_tint;
        } else if (in_body) {
            // Ceramic SMD sub-body
            col = vec3<f32>(0.032, 0.034, 0.040);
            if (is_lit || is_peak) {
                let die_core = exp(-d_die * d_die * 5.8);
                let die_glow = exp(-d_die * 2.8) * 0.52;
                col += emit_col * (die_core * (1.85 + 0.45 * fast_tr) + die_glow);
            } else {
                // Faint unlit silicon die reflector + neighbor spill
                col += vec3<f32>(0.026, 0.030, 0.036) * exp(-d_die * d_die * 8.0);
                if (ri == lit_rows && lit_rows > 0) {
                    let prev_c = mix(c_emerald, c_amber, smoothstep(0.42, 0.86, (f32(ri - 1) + 0.5) / f32(N_ROWS)));
                    col += prev_c * 0.14 * (1.0 - local_uy);
                }
            }
        } else if (in_pkg_x && (is_lit || is_peak)) {
            col += emit_col * 0.14 * exp(-d_die * 2.2);
        }

        // Local soft PCB solder-mask bloom around lit chip
        if (is_lit || is_peak) {
            col += emit_col * exp(-d_die * 2.4) * 0.18 * (0.65 + 0.35 * via_halo);
        }
    }

    // Ghost Reference gold/cyan dashed reference curve when Ctrl+R active
    if (ghost_on) {
        let ref_y = bay_y0 + clamp(safe_fin(band_buf[ci].w), 0.0, 0.98) * (bay_y1 - bay_y0);
        let d_ref = abs(uy - ref_y);
        let dash = step(0.32, fract(ux * 64.0));
        col += vec3<f32>(0.68, 0.94, 1.00) * exp(-d_ref * 135.0) * (0.45 + 0.40 * dash);
    }

    // Incandescent core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.98, 0.98, 0.96) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
