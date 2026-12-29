// Wave 21: Translucent Amber Kapton Polyimide Flex-Circuit & Copper-Silhouette Bus (1536x512 Rgba16Float)
// Multi-layer DuPont Kapton HN amber-orange polyimide film (#8c4108 unlit -> #f59c24 honey-amber lit)
// over a dense 45-degree rolled-annealed copper serpentine fanout bus & 24x18 chip-on-flex bare LED dies.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const N_COLS: i32 = 24;
const N_ROWS: i32 = 18;

struct Wave21Uniform {
    params_a: vec4<f32>, // [kapton_scatter, copper_contrast, ice_gold_split, ghost_active]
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
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(vec3<f32>(0.025, 0.011, 0.002), 1.0));
        return;
    }

    let kapton_scatter = clamp(safe_fin(u_w21.params_a.x), 0.25, 1.85);
    let copper_contrast = clamp(safe_fin(u_w21.params_a.y), 0.25, 1.85);
    let ice_gold_split = clamp(safe_fin(u_w21.params_a.z), 0.25, 0.90);
    let ghost_on = safe_fin(u_w21.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w21.params_b.x);
    let fast_tr = clamp(safe_fin(u_w21.params_b.z), 0.0, 1.0);

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h;

    let c_kapton_dark = vec3<f32>(0.068, 0.021, 0.002);
    let c_kapton_mid = vec3<f32>(0.320, 0.128, 0.011);
    let c_kapton_lit = vec3<f32>(0.760, 0.365, 0.042);
    let c_copper_rim = vec3<f32>(0.90, 0.46, 0.12);
    let c_ice_cyan = vec3<f32>(0.16, 0.86, 1.00);
    let c_ice_core = vec3<f32>(0.88, 0.98, 1.00);
    let c_tungsten_gold = vec3<f32>(1.00, 0.72, 0.18);

    let bay_x0 = 0.035;
    let bay_x1 = 0.935; // routes cleanly rightward toward open-cavity ceramic ASIC bay
    let bay_y0 = 0.115;
    let bay_y1 = PLOT_HEADROOM_CAP - 0.015; // 0.825
    let col_w_u = (bay_x1 - bay_x0) / f32(N_COLS);
    let row_h_u = (bay_y1 - bay_y0) / f32(N_ROWS);

    // Accumulate radial sub-surface trans-illumination scatter across nearby active columns
    let ci_here = clamp(i32(floor((ux - bay_x0) / col_w_u)), 0, N_COLS - 1);
    var sss_field = 0.0;
    var sss_cyan = 0.0;
    var sss_gold = 0.0;
    for (var off: i32 = -2; off <= 2; off = off + 1) {
        let bi = clamp(ci_here + off, 0, N_COLS - 1);
        let st_n = band_buf[bi];
        let lvl_n = clamp(safe_fin(st_n.x), 0.0, 1.0);
        let pk_n = clamp(safe_fin(st_n.y), lvl_n, 1.0);
        let bx_n = bay_x0 + (f32(bi) + 0.5) * col_w_u;
        let top_y_n = bay_y0 + lvl_n * (bay_y1 - bay_y0);
        let pk_y_n = bay_y0 + pk_n * (bay_y1 - bay_y0);
        let dx_n = (ux - bx_n) * 3.1;
        let dy_body = max(uy - top_y_n, 0.0) + max(bay_y0 - uy, 0.0);
        let d2_body = dx_n * dx_n + dy_body * dy_body * 4.5;
        let s_loc = lvl_n * exp(-d2_body * 26.0);
        sss_field += s_loc;
        let is_gold_zone = uy > bay_y0 + ice_gold_split * (bay_y1 - bay_y0);
        if (is_gold_zone) { sss_gold += s_loc; } else { sss_cyan += s_loc; }
        let d2_pk = dx_n * dx_n + (uy - pk_y_n) * (uy - pk_y_n) * 18.0;
        sss_gold += exp(-d2_pk * 40.0) * 0.36 * pk_n;
    }
    sss_field = clamp(sss_field * 0.42 * kapton_scatter, 0.0, 0.95);

    // Base translucent DuPont Kapton HN deep honey-amber polyimide film
    let grain = 0.5 + 0.5 * sin(px * 0.14 + sin(py * 0.08) * 1.4);
    var col = mix(c_kapton_dark, c_kapton_mid, clamp(0.24 + 0.72 * sss_field, 0.0, 1.0));
    col = mix(col, c_kapton_lit, clamp(sss_field * 0.62, 0.0, 0.74)) * (0.94 + 0.10 * grain);
    col += (c_ice_cyan * clamp(sss_cyan * 0.05, 0.0, 0.09) + c_tungsten_gold * clamp(sss_gold * 0.06, 0.0, 0.11)) * kapton_scatter;

    // Clean parallel 45-degree mitered single-jog rolled-copper fanout bus routing right -> ceramic ASIC bay
    let fanout_zone = smoothstep(0.02, 0.06, ux) * (1.0 - smoothstep(0.93, 0.97, ux));
    let jog = clamp((ux - 0.34) * 0.62, 0.0, 0.12) - clamp((ux - 0.68) * 0.62, 0.0, 0.06);
    let bus_lane = abs(fract((uy + jog) * 11.0) - 0.5);
    let col_feed_u = abs(fract((ux - bay_x0) / col_w_u - 0.5) - 0.5);
    let d_vert = col_feed_u * 1.15;
    let d_bus = min(bus_lane, select(1.0, d_vert, uy < bay_y0 + 0.04));
    let trace_core = (1.0 - smoothstep(0.085, 0.130, d_bus)) * fanout_zone;
    let trace_rim = (1.0 - smoothstep(0.115, 0.175, d_bus)) * (1.0 - trace_core) * fanout_zone;

    // Internal copper annular via rings between horizontal lanes
    let v_gx = abs(fract(ux * 16.0) - 0.5) * 3.1;
    let v_gy = abs(fract((uy + jog) * 5.5) - 0.5);
    let d_via = length(vec2<f32>(v_gx, v_gy));
    let via_ring = (1.0 - smoothstep(0.055, 0.095, abs(d_via - 0.16))) * fanout_zone;

    // Physical backlit silhouette: dark copper shadow core + bright amber-copper etched bevel rim!
    let sil_dark = mix(1.0, max(0.08, 1.0 - 0.88 * copper_contrast), clamp(trace_core + via_ring * 0.80, 0.0, 1.0));
    col *= sil_dark;
    col += c_copper_rim * (trace_rim * 0.44 + via_ring * 0.28) * (0.28 + 0.72 * sss_field) * copper_contrast;

    // Right-hand flex-to-ASIC bonding bus fingers (ux > 0.925)
    if (ux > 0.925) {
        let finger = 1.0 - smoothstep(0.28, 0.42, abs(fract(uy * 22.0) - 0.5));
        let pf_g = smoothstep(0.002, 0.025, safe_fin(u_audio.spectral_energy.x) + safe_fin(u_audio.ballistics.x));
        col = mix(col, c_tungsten_gold * (0.58 + 0.28 * sin(t_sec * 3.0 + uy * 24.0) * pf_g), finger * 0.85);
    }

    // 24 columns x 18 rows of chip-on-flex (COF) micro-photonic bare LED dies
    if (ux >= bay_x0 && ux <= bay_x1 && uy >= bay_y0 && uy <= bay_y1) {
        let local_ux = (ux - (bay_x0 + f32(ci_here) * col_w_u)) / col_w_u;
        let ri = clamp(i32(floor((uy - bay_y0) / row_h_u)), 0, N_ROWS - 1);
        let local_uy = (uy - (bay_y0 + f32(ri) * row_h_u)) / row_h_u;
        let row_frac = (f32(ri) + 0.5) / f32(N_ROWS);

        let st = band_buf[ci_here];
        let live_e = clamp(safe_fin(st.x), 0.0, 1.0);
        let peak_e = clamp(safe_fin(st.y), live_e, 1.0);
        let lit_rows = i32(round(live_e * f32(N_ROWS)));
        let peak_row = clamp(i32(round(peak_e * f32(N_ROWS))) - 1, -1, N_ROWS - 1);
        let is_lit = ri < lit_rows;
        let is_peak = (ri == peak_row) && (peak_row >= 0) && (peak_row >= lit_rows - 1);

        let dx_die = abs(local_ux - 0.50);
        let dy_die = abs(local_uy - 0.50);
        let d_die = length(vec2<f32>(dx_die * 2.2, dy_die * 2.0));
        let in_pad = dx_die < 0.30 && dy_die < 0.34;
        let in_bond = abs(dx_die - 0.32) < 0.055 && dy_die < 0.16;
        if (in_bond) {
            col = mix(col, c_tungsten_gold * 0.65, 0.72);
        }

        if (is_lit || is_peak) {
            let die_c = select(
                mix(c_ice_cyan, c_tungsten_gold, smoothstep(ice_gold_split - 0.10, ice_gold_split + 0.10, row_frac)),
                c_tungsten_gold,
                is_peak,
            );
            // Opaque die package occludes orange Kapton behind it so ice-cyan stays vividly cyan instead of turning white!
            if (in_pad) {
                col = mix(col, vec3<f32>(0.015, 0.025, 0.032), 0.88);
            }
            let die_rect = (1.0 - smoothstep(0.18, 0.25, dx_die)) * (1.0 - smoothstep(0.20, 0.28, dy_die));
            let core_m = max(die_rect, exp(-d_die * d_die * 9.5));
            let die_emit = mix(die_c, c_ice_core, exp(-d_die * d_die * 22.0) * 0.38) * (1.55 + 0.35 * fast_tr);
            col = mix(col, die_emit, clamp(core_m * 0.94, 0.0, 0.96));
            let halo_m = exp(-d_die * 3.1) * (1.0 - core_m) * 0.32 * (0.65 + 0.35 * kapton_scatter);
            col += die_c * halo_m;
        } else if (in_pad) {
            // Unlit dark bare silicon die silhouette inside polyimide laminations
            col *= 0.36;
        }
    }

    // Ghost Reference curve overlay when Ctrl+R active
    if (ghost_on) {
        let ref_y = bay_y0 + clamp(safe_fin(band_buf[ci_here].w), 0.0, 0.98) * (bay_y1 - bay_y0);
        let d_ref = abs(uy - ref_y);
        col += c_ice_core * exp(-d_ref * 135.0) * 0.60;
    }

    // Incandescent core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.99, 0.97, 0.93) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
