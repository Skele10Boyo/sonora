// Wave 22: 24-Tube Borosilicate Liquid Meniscus Pipe Organ & Granite Caustic Apron (1536x512 Rgba16Float)
// Upper/main zone ray-casts 24 staggered cylindrical borosilicate tubes with Fresnel sidewalls,
// elliptical silvery water menisci, suspended micro-bubbles, copper base O-ring glints, and
// upward conical cavitation vortex plumes. Lower apron projects gossamer 6000K folded caustics.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const N_BANDS: i32 = 24;

struct Wave22Uniform {
    params_a: vec4<f32>, // [cavitation_plume, caustic_throw, copper_moon_tint, ghost_active]
    params_b: vec4<f32>, // [time_sec, dt_sec, fast_transient, downbeat_pulse]
    aux_a: vec4<f32>,    // [mean_energy, bass_e, mid_e, air_e]
    aux_b: vec4<f32>,    // [lr_balance, peak_global, 0.0, 0.0]
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w22: Wave22Uniform;
@group(1) @binding(2) var<storage, read> band_buf: array<vec4<f32>>;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn sanitize_signed_zero_eps(v: f32, eps: f32) -> f32 {
    let s = safe_fin(v);
    if (abs(s) < eps) { return 0.0; }
    return s;
}

fn hash21(p_in: vec2<f32>) -> f32 {
    let q = fract(p_in * vec2<f32>(127.1, 311.7));
    return fract(dot(q, q + 34.57));
}

fn noise2(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2<f32>(1.0, 0.0));
    let c = hash21(i + vec2<f32>(0.0, 1.0));
    let d = hash21(i + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn eval_caustic_sheet(p: vec2<f32>, t: f32) -> f32 {
    let q1 = vec2<f32>(
        sin(p.x * 2.1 + t * 0.8 + sin(p.y * 1.9 - t * 0.6)),
        cos(p.y * 2.3 - t * 0.7 + cos(p.x * 1.7 + t * 0.5)),
    );
    let q2 = vec2<f32>(
        sin((p.x + q1.x * 0.45) * 3.8 - t * 1.1),
        cos((p.y + q1.y * 0.45) * 3.4 + t * 0.9),
    );
    let ridge_a = 1.0 - abs(q1.x + q1.y) * 0.55;
    let ridge_b = 1.0 - abs(q2.x - q2.y) * 0.55;
    return pow(clamp(ridge_a, 0.0, 1.0), 5.0) * 0.65 + pow(clamp(ridge_b, 0.0, 1.0), 7.0) * 0.85;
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
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(vec3<f32>(0.004, 0.006, 0.007), 1.0));
        return;
    }

    let cav_plume = clamp(safe_fin(u_w22.params_a.x), 0.15, 1.85);
    let caustic_throw = clamp(safe_fin(u_w22.params_a.y), 0.15, 1.85);
    let tint_mix = clamp(safe_fin(u_w22.params_a.z), 0.0, 1.0);
    let ghost_on = safe_fin(u_w22.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w22.params_b.x);
    let fast_tr = clamp(safe_fin(u_w22.params_b.z), 0.0, 1.0);
    let bass_e = clamp(safe_fin(u_w22.aux_a.y), 0.0, 1.0);
    let mid_e = clamp(safe_fin(u_w22.aux_a.z), 0.0, 1.0);
    let air_e = clamp(safe_fin(u_w22.aux_a.w), 0.0, 1.0);
    let lr_bal = sanitize_signed_zero_eps(u_w22.aux_b.x, 1.0e-4);

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h; // 0 bottom, 1 top

    let c_moon = vec3<f32>(0.84, 0.92, 1.00);
    let c_copper = vec3<f32>(1.00, 0.56, 0.27);
    let c_water_tint = mix(c_moon, c_copper, tint_mix * 0.72);
    let c_emerald_base = vec3<f32>(0.010, 0.020, 0.019);

    let stage_base_y = 0.23; // Lower apron below 0.23, organ tubes above 0.23 up to 0.92
    let tube_max_h = PLOT_HEADROOM_CAP - stage_base_y; // 0.61 -> menisci strictly <= 0.84
    let slot_w = 0.92 / f32(N_BANDS);
    let x_start = 0.04;

    // Background optical cavity behind organ rank
    let bg_vign = 1.0 - 0.42 * length(vec2<f32>((ux - 0.5) * 1.4, (uy - 0.56) * 1.2));
    var col = mix(vec3<f32>(0.005, 0.009, 0.012), vec3<f32>(0.011, 0.018, 0.022), smoothstep(0.22, 0.92, uy)) * max(bg_vign, 0.35);

    // Lower apron zone: dark emerald-black speckled granite carrying overlapping 6000K folded caustic sheets
    if (uy < stage_base_y + 0.02) {
        let apron_t = clamp((stage_base_y - uy) / stage_base_y, 0.0, 1.0);
        let speck_a = noise2(vec2<f32>(ux * 140.0, uy * 60.0));
        let speck_b = hash21(floor(vec2<f32>(px * 0.6, py * 0.6)));
        let em_glint = smoothstep(0.72, 0.95, speck_a) * vec3<f32>(0.015, 0.075, 0.052);
        let stone = c_emerald_base * (0.55 + 0.50 * speck_a) + em_glint + vec3<f32>(0.012, 0.018, 0.018) * smoothstep(0.84, 0.98, speck_b);
        col = stone;

        // Perspective-foreshortened caustic projection coordinates across the granite apron
        let pz = 1.0 / (0.28 + apron_t * 0.72);
        let p_caus = vec2<f32>((ux - 0.5) * pz * 7.8 + lr_bal * 0.25, apron_t * 3.8 * pz);
        let c_sheet_a = eval_caustic_sheet(p_caus, t_sec * (1.1 + 0.5 * bass_e));
        let c_sheet_b = eval_caustic_sheet(p_caus * 1.65 + vec2<f32>(2.4, 1.1), -t_sec * (0.9 + 0.4 * air_e));

        let bi_a = clamp(i32(floor((ux - x_start) / slot_w)), 0, N_BANDS - 1);
        let local_e = clamp(safe_fin(band_buf[bi_a].x), 0.0, 1.0);
        let band_e = 0.25 * bass_e + 0.25 * mid_e + 0.20 * air_e + 0.30 * local_e;
        let throw_fade = exp(-apron_t * (2.4 / max(caustic_throw, 0.35))) * (0.48 + 0.62 * band_e);
        let caustic_val = (c_sheet_a * 0.68 + c_sheet_b * 0.52) * throw_fade * caustic_throw * smoothstep(0.002, 0.025, band_e);
        col += mix(c_water_tint, vec3<f32>(0.98, 0.99, 1.00), clamp(caustic_val * 0.7, 0.0, 1.0)) * caustic_val * 0.68;

        // Subtle reflective meniscus apron lip line at manifold junction
        let lip = exp(-abs(uy - stage_base_y) * 195.0);
        col += mix(c_copper, c_water_tint, 0.32) * lip * (0.45 + 0.32 * mid_e);
    }

    // Dual-depth staggered rank: pass 0 = rear rank (odd tubes), pass 1 = front rank (even tubes)
    for (var depth_pass: i32 = 0; depth_pass < 2; depth_pass = depth_pass + 1) {
        let is_front = depth_pass == 1;
        let tube_r_u = select(slot_w * 0.48, slot_w * 0.56, is_front);
        let y_floor = select(stage_base_y + 0.024, stage_base_y, is_front);
        let y_top = select(0.915, 0.935, is_front);
        let depth_atten = select(0.60, 1.00, is_front);

        for (var bi: i32 = 0; bi < N_BANDS; bi = bi + 1) {
            if ((bi & 1) == depth_pass) { continue; }
            let cx = x_start + (f32(bi) + 0.5) * slot_w;
            let dx_norm = (ux - cx) / max(tube_r_u, 1.0e-5);
            if (abs(dx_norm) > 1.05) { continue; }
            if (uy < y_floor - 0.015 || uy > y_top + 0.020) { continue; }

            let st = band_buf[bi];
            let ax = band_buf[64 + bi];
            let live_e = clamp(safe_fin(st.x), 0.0, 1.0);
            let peak_e = clamp(safe_fin(st.y), live_e, 1.0);
            let ph = safe_fin(ax.x);
            let tr = clamp(safe_fin(ax.w), 0.0, 1.0);

            let h_liq = min(live_e * tube_max_h, tube_max_h - 0.02);
            let y_men = y_floor + h_liq;
            let y_pk = min(y_floor + peak_e * tube_max_h + 0.008, PLOT_HEADROOM_CAP - 0.004);

            // Warm copper base O-ring seat ellipse at bottom of each tube
            let o_dy = (uy - y_floor) / 0.015;
            let o_dist = length(vec2<f32>(dx_norm * 0.96, o_dy));
            let o_ring = exp(-pow(abs(o_dist - 0.94), 2.0) * 64.0) * (1.0 - smoothstep(0.6, 1.4, uy - y_floor + 0.6));
            col += c_copper * o_ring * (1.15 + 0.65 * live_e) * depth_atten;

            if (abs(dx_norm) <= 1.0 && uy >= y_floor && uy <= y_top) {
                let nz = sqrt(max(1.0 - dx_norm * dx_norm, 0.0));
                let fres = pow(1.0 - nz, 3.0);

                // Twin vertical borosilicate specular rim highlights + cool Fresnel sidewall
                let rim_l = exp(-pow((dx_norm + 0.80) * 18.0, 2.0));
                let rim_r = exp(-pow((dx_norm - 0.76) * 20.0, 2.0));
                let glass_tint = mix(vec3<f32>(0.42, 0.66, 0.86), c_water_tint, 0.42);
                let wall_alpha = (0.10 + 0.48 * fres) * depth_atten;
                col = col * (1.0 - 0.22 * wall_alpha) + glass_tint * ((rim_l * 0.68 + rim_r * 0.52) * 0.78 + fres * 0.26) * depth_atten;

                // Crystal-clear water column with focused swirling conical cavitation plume
                if (live_e > 0.004 && uy <= y_men) {
                    let y_frac = clamp((uy - y_floor) / max(y_men - y_floor, 0.005), 0.0, 1.0);
                    let cone_w = 0.10 + 0.56 * pow(y_frac, 0.82);
                    let swirl_x = dx_norm - sin(y_frac * 15.0 - t_sec * (5.2 + 3.0 * live_e) + ph) * cone_w * 0.42;
                    let plume_core = exp(-pow(swirl_x / max(cone_w * 0.30, 0.035), 2.0));
                    let plume_turb = 0.55 + 0.45 * noise2(vec2<f32>(dx_norm * 4.5, y_frac * 10.0 - t_sec * 6.5 + ph));
                    let plume_e = plume_core * plume_turb * (0.34 + 0.82 * tr + 0.40 * fast_tr) * cav_plume;

                    // Suspended ascending micro-bubbles inside the clear water column
                    let b_uv = vec2<f32>(dx_norm * 3.8, (uy - y_floor) * 28.0 - t_sec * (2.6 + 2.2 * live_e) + ph);
                    let b_cell = floor(b_uv);
                    let b_fp = fract(b_uv) - 0.5;
                    let b_rnd = hash21(b_cell + vec2<f32>(f32(bi) * 7.3, 1.7));
                    let b_dist = length(b_fp - (vec2<f32>(b_rnd, fract(b_rnd * 13.7)) - 0.5) * 0.55);
                    let bubble = select(0.0, exp(-b_dist * b_dist * 64.0), b_rnd > 0.64);

                    let base_cu_glow = c_copper * exp(-y_frac * 7.5) * (0.48 + 0.52 * live_e) * (1.0 - 0.45 * abs(dx_norm));
                    let col_fill = mix(vec3<f32>(0.025, 0.085, 0.125), c_water_tint, 0.18 + 0.32 * y_frac) * (0.14 + 0.24 * fres + 0.12 * y_frac);
                    col += (col_fill * (0.72 + 0.38 * live_e) + c_water_tint * (plume_e * 0.78 + bubble * 0.75) + base_cu_glow) * depth_atten;
                }

                // 3D elliptical silvery concave water meniscus ring + transient capillary ripple (signal-gated)
                let org_e_g = smoothstep(0.002, 0.025, live_e);
                let org_pk_g = smoothstep(0.002, 0.025, peak_e);
                let ripple = sin(dx_norm * 6.283 + t_sec * 5.8 + ph) * 0.0022 * (0.35 + tr) * org_e_g;
                let men_el_y = (uy - (y_men + ripple)) / 0.011;
                let men_r = length(vec2<f32>(dx_norm * 0.98, men_el_y));
                let men_ring = exp(-pow(abs(men_r - 0.88), 2.0) * 86.0);
                let men_cap = exp(-men_r * men_r * 2.4) * 0.30;
                col += mix(c_water_tint, vec3<f32>(1.00, 1.00, 1.00), 0.72) * (men_ring * 1.48 + men_cap * 0.38) * depth_atten * org_e_g;

                // Subtle peak-hold floating capillary ring (only visible when peak is active)
                let pk_el_y = (uy - y_pk) / 0.007;
                let pk_ring = exp(-pow(abs(length(vec2<f32>(dx_norm, pk_el_y)) - 0.86), 2.0) * 95.0);
                col += mix(c_copper, vec3<f32>(0.98, 0.99, 1.00), 0.55) * pk_ring * 0.82 * depth_atten * org_pk_g;
            }
        }
    }

    // Ghost Reference curve overlay when Ctrl+R active
    if (ghost_on) {
        let g_bi = clamp(i32(floor((ux - x_start) / slot_w)), 0, N_BANDS - 1);
        let g_y = stage_base_y + clamp(safe_fin(band_buf[g_bi].w), 0.0, 0.96) * tube_max_h;
        col += vec3<f32>(0.62, 0.94, 1.00) * exp(-abs(uy - g_y) * 145.0) * 0.65;
    }

    // Incandescent core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.98, 0.99, 1.00) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
