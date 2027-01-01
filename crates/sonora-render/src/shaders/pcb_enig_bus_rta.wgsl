// Bespoke Unit #22: ENIG-32 24k Gold Bus Metrology PCB & 32x22 0402 SMD LED RTA
// 1:1 native-DPI compute shader up to 8192x4320 with R8Unorm PCB silkscreen legend,
// 6-layer matte-black (#07090D) FR-4 solder mask, RF via-stitching guard ring,
// 32 length-matched 24k ENIG serpentine differential pairs, and 704 physical 0402 SMD LEDs.

const N_COLS: i32 = 32;
const N_ROWS: i32 = 22;

struct PcbEnigBusUniform {
    canvas: vec4<f32>,      // [tw, th, is_bare_01, power_on_01]
    board_rect: vec4<f32>,  // [x, y, w, h]
    hdr_rect: vec4<f32>,    // [x, y, w, h]
    matrix_rect: vec4<f32>, // [x, y, w, h]
    feeder_rect: vec4<f32>, // [x, y, w, h]
    params_a: vec4<f32>,    // [trace_pulse, enig_specular, via_halo, ghost_on_01]
    state_a: vec4<f32>,     // [time_sec, fast_transient, silent_gate, avg_energy]
    flags_a: vec4<f32>,     // [peak_hold_01, trace_pulse_dip_01, pad_10db_01, bypass_01]
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_enig: PcbEnigBusUniform;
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
    let br = u_enig.board_rect;
    let mr = u_enig.matrix_rect;
    let fr = u_enig.feeder_rect;
    let hr = u_enig.hdr_rect;

    let power_on = u_enig.canvas.w > 0.5;
    let trace_pulse = clamp(safe_fin(u_enig.params_a.x), 0.15, 1.85);
    let enig_spec = clamp(safe_fin(u_enig.params_a.y), 0.25, 1.80);
    let via_halo = clamp(safe_fin(u_enig.params_a.z), 0.10, 1.60);
    let ghost_on = u_enig.params_a.w > 0.5;
    let t_sec = safe_fin(u_enig.state_a.x);
    let fast_tr = clamp(safe_fin(u_enig.state_a.y), 0.0, 1.0);
    let sig_gate = clamp(safe_fin(u_enig.state_a.z), 0.0, 1.0);
    let peak_hold_on = u_enig.flags_a.x > 0.5;
    let dip_pulse_on = u_enig.flags_a.y > 0.5;
    let bypass_on = u_enig.flags_a.w > 0.5;

    // 24k ENIG gold palette + emerald / amber / vermilion die emission palette.
    let c_fr4 = vec3<f32>(0.0055, 0.0068, 0.0102);
    let c_gold = vec3<f32>(0.898, 0.741, 0.376);
    let c_gold_glint = vec3<f32>(1.000, 0.945, 0.735);
    let c_silk = vec3<f32>(0.42, 0.37, 0.24);
    let c_emerald = vec3<f32>(0.095, 0.960, 0.460);
    let c_amber = vec3<f32>(1.000, 0.700, 0.165);
    let c_vermilion = vec3<f32>(1.000, 0.190, 0.095);

    // Subtle resolution-proportional woven E-glass fiberglass texture beneath #07090D mask.
    let unit_p = max(br.w / 320.0, 0.65);
    let weave_x = sin(px * 0.68 / unit_p);
    let weave_y = sin(py * 0.68 / unit_p);
    let weave = 0.5 + 0.5 * weave_x * weave_y;
    var col = c_fr4 * (0.82 + 0.42 * weave);

    // Perimeter 24k ENIG RF via-stitching guard ring around board_rect.
    let edge_l = px - br.x;
    let edge_r = (br.x + br.z) - px;
    let edge_t = py - br.y;
    let edge_b = (br.y + br.w) - py;
    let d_edge = min(min(edge_l, edge_r), min(edge_t, edge_b));
    let rail_w = max(br.x * 0.85, 5.0);
    if (d_edge < rail_w * 0.35) {
        let aniso_g = 0.62 + 0.38 * sin((px * 0.012 + py * 0.018) / unit_p);
        let rail_rgb = mix(vec3<f32>(0.105, 0.068, 0.015), vec3<f32>(0.225, 0.155, 0.036), aniso_g) * clamp(enig_spec, 0.25, 1.30);
        let rail_m = 1.0 - smoothstep(0.0, max(rail_w * 0.30, 2.0), max(d_edge, 0.0));
        col = mix(col, rail_rgb, rail_m * 0.68);
    }
    if (!in_rect(px, py, br)) {
        // Guard-ring drilled stitched vias around the outer copper perimeter.
        let v_pitch = max(rail_w * 1.45, 10.0);
        let vx = (fract(px / v_pitch) - 0.5) * v_pitch;
        let vy = (fract(py / v_pitch) - 0.5) * v_pitch;
        let dv = length(vec2<f32>(vx, vy));
        let outer_r = max(v_pitch * 0.30, 3.0);
        let hole_r = outer_r * 0.48;
        if (dv <= hole_r) {
            col = vec3<f32>(0.002, 0.0025, 0.0035);
        } else if (dv <= outer_r) {
            col = mix(vec3<f32>(0.15, 0.098, 0.020), vec3<f32>(0.34, 0.240, 0.056), 0.55) * (0.60 + 0.25 * via_halo) * min(enig_spec, 1.35);
        } else if (dv < outer_r * 2.1) {
            col += vec3<f32>(0.72, 0.52, 0.14) * exp(-dv / max(outer_r * 0.9, 1.5)) * 0.03 * via_halo;
        }
    }

    // Header divider rule + subtle dark-gold metrology bus underline.
    let hdr_rule_y = hr.y + hr.w - max(1.0, 1.2 * unit_p);
    if (px >= hr.x && px <= hr.x + hr.z && abs(py - hdr_rule_y) < max(0.75, 0.75 * unit_p)) {
        col = mix(col, c_gold * 0.24 * min(enig_spec, 1.3), 0.85);
    }

    // Left calibrated 0..-48 dBFS tick hairlines right against matrix_rect.
    if (px >= mr.x - max(8.0 * unit_p, 4.0) && px < mr.x - max(1.5 * unit_p, 1.0) && py >= mr.y && py <= mr.y + mr.w) {
        let row_h = mr.w / f32(N_ROWS);
        let m_y = mr.y + mr.w - py;
        let near_major = abs(fract((m_y / mr.w) * 4.0 + 0.5) - 0.5) * (mr.w * 0.25);
        let near_row = abs(fract(m_y / row_h + 0.5) - 0.5) * row_h;
        if (near_major < max(0.9, 0.8 * unit_p)) {
            col = mix(col, c_gold * 0.26 * min(enig_spec, 1.3), 0.85);
        } else if (near_row < max(0.55, 0.45 * unit_p)) {
            col = mix(col, c_gold * 0.12, 0.55);
        }
    }

    let col_w = max(mr.z / f32(N_COLS), 1.0);
    let ci = clamp(i32(floor((px - mr.x) / col_w)), 0, N_COLS - 1);
    let col_x0 = mr.x + f32(ci) * col_w;
    let local_ux = clamp((px - col_x0) / col_w, 0.0, 1.0);

    let st = band_buf[ci];
    let ax = band_buf[N_COLS + ci];
    let live_e = select(0.0, clamp(safe_fin(st.x), 0.0, 1.0), power_on && sig_gate > 1.0e-4);
    let peak_e = select(0.0, clamp(safe_fin(st.y), live_e, 1.0), power_on && sig_gate > 1.0e-4);
    let ghost_v = select(0.0, clamp(safe_fin(st.z), 0.0, 0.96), power_on && sig_gate > 1.0e-4);
    let pulse_ph = safe_fin(ax.x);
    let tr_burst = select(0.0, clamp(safe_fin(ax.z), 0.0, 1.0), power_on && sig_gate > 1.0e-4);

    // Subtle matte border framing matrix_rect and feeder_rect.
    let bay_d = min(min(abs(px - mr.x), abs(px - (mr.x + mr.z))), min(abs(py - mr.y), abs(py - (mr.y + mr.w))));
    if (in_rect(px, py, vec4<f32>(mr.x - 1.5, mr.y - 1.5, mr.z + 3.0, mr.w + 3.0)) && bay_d < max(1.0, 0.9 * unit_p)) {
        col = mix(col, c_gold * 0.20 * min(enig_spec, 1.3), 0.72);
    }

    // Lower 32-pair length-matched 24k gold serpentine differential microstrip feeder bay.
    if (in_rect(px, py, fr)) {
        let bus_t = clamp((fr.y + fr.w - py) / max(fr.w, 1.0), 0.0, 1.0);
        let saw = abs(fract(bus_t * 3.0) * 2.0 - 1.0) - 0.5;
        let serp_x = 0.5 + clamp(saw * 0.56, -0.25, 0.25);
        let d_pair = abs(abs(local_ux - serp_x) - 0.080);
        let trace_m = 1.0 - smoothstep(0.024, 0.052, d_pair);
        let aniso_glint = 0.62 + 0.38 * cos((px * 0.009 + py * 0.015) / unit_p);
        let passive_gold = mix(c_gold * 0.14, c_gold_glint * 0.28, aniso_glint * 0.55) * clamp(enig_spec, 0.25, 1.45);
        col = mix(col, passive_gold, trace_m * 0.85);

        // Inter-column ground stitching via dots flanking the differential pairs.
        let via_d = length(vec2<f32>(min(local_ux, 1.0 - local_ux) * col_w, (fract(bus_t * 3.0 + 0.5) - 0.5) * (fr.w / 3.0)));
        let vr = clamp(col_w * 0.085, 1.4, 5.2);
        if (via_d <= vr * 0.45) {
            col = vec3<f32>(0.002, 0.002, 0.003);
        } else if (via_d <= vr) {
            col = mix(c_gold * 0.18, c_gold_glint * 0.34, 0.5) * min(enig_spec, 1.35);
        }

        // Traveling amber-gold photon wavepackets strictly gated off during digital silence.
        let bus_sig = live_e + tr_burst;
        if (dip_pulse_on && power_on && sig_gate > 1.0e-4 && bus_sig > 0.002) {
            let pkt_a = fract(t_sec * (1.7 + 1.4 * live_e) + pulse_ph * 0.16 + f32(ci) * 0.29);
            let pkt_b = fract(pkt_a + 0.50);
            let pkt_w = exp(-pow((bus_t - pkt_a) * 6.5, 2.0)) + 0.72 * exp(-pow((bus_t - pkt_b) * 7.2, 2.0));
            let pkt_e = (live_e * 1.25 + tr_burst * 1.05 + fast_tr * 0.45) * trace_pulse * pkt_w * sig_gate;
            col += mix(c_amber, c_gold_glint, 0.45) * trace_m * pkt_e * 2.25;
            col += c_amber * exp(-d_pair * 19.0) * pkt_e * 0.34 * via_halo;
        }
    }

    // Main 32 x 22 (704) physical 0402 ceramic SMD LED matrix bay.
    if (in_rect(px, py, mr)) {
        let row_h = max(mr.w / f32(N_ROWS), 1.0);
        let ri = clamp(i32(floor((mr.y + mr.w - py) / row_h)), 0, N_ROWS - 1);
        let row_y0 = mr.y + mr.w - f32(ri + 1) * row_h;
        let local_uy = clamp((row_y0 + row_h - py) / row_h, 0.0, 1.0);
        let row_frac = (f32(ri) + 0.5) / f32(N_ROWS);

        let lit_rows = select(0, i32(round(live_e * f32(N_ROWS))), power_on && sig_gate > 1.0e-4);
        let peak_row = select(
            -1,
            clamp(i32(round(peak_e * f32(N_ROWS))) - 1, -1, N_ROWS - 1),
            power_on && sig_gate > 1.0e-4 && peak_hold_on && peak_e > 0.02,
        );
        let is_lit = ri < lit_rows;
        let is_peak = peak_hold_on && (ri == peak_row) && (peak_row >= 0) && (peak_row >= lit_rows || (peak_row == lit_rows - 1 && peak_row >= 14));

        // Subtle twin vertical 24k gold PCB feed traces underneath each column.
        let on_trace = abs(abs(local_ux - 0.50) - 0.22) < 0.028;
        if (on_trace) {
            col += c_gold * 0.085 * min(enig_spec, 1.35);
        }

        // Physical 0402 SMD package geometry: left/right convex gold solder meniscus + central ceramic die.
        let in_pkg_y = local_uy >= 0.20 && local_uy <= 0.80;
        let in_pkg_x = local_ux >= 0.14 && local_ux <= 0.86;
        let in_pad_l = local_ux >= 0.14 && local_ux <= 0.30 && in_pkg_y;
        let in_pad_r = local_ux >= 0.70 && local_ux <= 0.86 && in_pkg_y;
        let in_body = local_ux > 0.30 && local_ux < 0.70 && in_pkg_y;
        let d_die = length(vec2<f32>((local_ux - 0.50) * 2.45, (local_uy - 0.50) * 1.95));

        var emit_col = vec3<f32>(0.0);
        if (is_peak) {
            emit_col = c_vermilion;
        } else if (is_lit) {
            if (row_frac <= 0.70) {
                emit_col = c_emerald;
            } else if (row_frac <= 0.92) {
                emit_col = mix(c_emerald, c_amber, (row_frac - 0.70) / 0.22);
            } else {
                emit_col = mix(c_amber, c_vermilion, (row_frac - 0.92) / 0.08);
            }
            if (bypass_on) {
                emit_col = mix(emit_col, c_gold_glint, 0.25) * 0.75;
            }
        }

        if (in_pad_l || in_pad_r) {
            let pad_u = select((local_ux - 0.70) / 0.16, (local_ux - 0.14) / 0.16, in_pad_l);
            let meniscus = 0.52 + 0.48 * sin(pad_u * 3.14159265);
            // Dark-room metallic 24k gold solder pad: strictly warm gold on silence (never green/red).
            let fillet_base = mix(c_gold * 0.13, c_gold_glint * 0.27, meniscus * 0.58) * (0.48 + 0.24 * enig_spec);
            let die_refl = select(vec3<f32>(0.0), emit_col * (0.45 + 0.52 * meniscus) * 1.05, is_lit || is_peak);
            col = fillet_base + die_refl;
        } else if (in_body) {
            // Alumina ceramic sub-body & unlit silicon reflector cavity.
            col = vec3<f32>(0.016, 0.018, 0.023);
            if (is_lit || is_peak) {
                let die_core = exp(-d_die * d_die * 5.6);
                let die_glow = exp(-d_die * 2.7) * 0.56;
                col += emit_col * (die_core * (1.95 + 0.45 * fast_tr) + die_glow);
            } else {
                col += vec3<f32>(0.010, 0.012, 0.015) * exp(-d_die * d_die * 8.0);
            }
        } else if (in_pkg_x && (is_lit || is_peak)) {
            col += emit_col * 0.14 * exp(-d_die * 2.2);
        }

        // Soft solder-mask bloom around lit emitter die only (strictly zero when unlit).
        if (is_lit || is_peak) {
            col += emit_col * exp(-d_die * 2.35) * 0.18 * (0.62 + 0.38 * via_halo);
        }

        // Faint dashed cyan-gold reference curve when Ghost Ref / SW1.3 enabled and audio active.
        if (ghost_on && power_on && sig_gate > 1.0e-4 && ghost_v > 0.005) {
            let ref_py = mr.y + mr.w * (1.0 - ghost_v);
            let d_ref = abs(py - ref_py);
            let dash = step(0.30, fract((px - mr.x) / max(col_w * 0.55, 4.0)));
            let line_w = max(1.2, 1.35 * unit_p);
            col += vec3<f32>(0.62, 0.90, 1.00) * exp(-pow(d_ref / line_w, 2.0)) * (0.38 + 0.45 * dash) * sig_gate;
        }
    }

    // Crisp R8Unorm PCB silkscreen legend text strictly outside matrix_rect.
    if (!in_rect(px, py, mr)) {
        let ink = sample_ink(i32(gid.x), i32(gid.y));
        if (ink > 1.0e-3) {
            let silk_tint = select(c_silk * 0.55, c_silk, power_on);
            col = mix(col, silk_tint, ink * 0.94);
        }
    }

    // Mild incandescent desaturation cap on ultra-bright die cores only.
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.32, 0.32);
    col = mix(col, vec3<f32>(0.98, 0.98, 0.96) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.6));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
