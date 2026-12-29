// Wave 22: Clamped Water-Lens Tube & Honed Black-Granite Caustic River (1536x512 Rgba16Float)
// 32-band breathing 6200K moonlight Jacobian catastrophe-optics caustic envelopes over speckled
// honed black Zimbabwe granite washed softly from above by a 2700K indirect copper cove glow.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const N_BANDS: i32 = 32;

struct Wave22Uniform {
    params_a: vec4<f32>, // [lens_index_eta, copper_cove, granite_mica, ghost_active]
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

fn hash22(p_in: vec2<f32>) -> vec2<f32> {
    let p = vec2<f32>(
        dot(p_in, vec2<f32>(127.1, 311.7)),
        dot(p_in, vec2<f32>(269.5, 183.3)),
    );
    return fract(sin(p) * 43758.5453);
}

fn hash21(p_in: vec2<f32>) -> f32 {
    let q = fract(p_in * vec2<f32>(123.34, 456.21));
    return fract(dot(q, q + 45.32));
}

fn voronoi_flake(p: vec2<f32>) -> vec3<f32> {
    let ip = floor(p);
    let fp = fract(p);
    var d_min = 8.0;
    var cell_id = vec2<f32>(0.0);
    for (var oy: i32 = -1; oy <= 1; oy = oy + 1) {
        for (var ox: i32 = -1; ox <= 1; ox = ox + 1) {
            let g = vec2<f32>(f32(ox), f32(oy));
            let h = hash22(ip + g);
            let r = g + h - fp;
            let d = dot(r, r);
            if (d < d_min) {
                d_min = d;
                cell_id = h;
            }
        }
    }
    return vec3<f32>(sqrt(max(d_min, 0.0)), cell_id.x, cell_id.y);
}

fn sample_band_smooth(u01: f32) -> vec4<f32> {
    let x = clamp(u01, 0.0, 0.9999) * f32(N_BANDS - 1);
    let i0 = clamp(i32(floor(x)), 0, N_BANDS - 1);
    let i1 = min(i0 + 1, N_BANDS - 1);
    let frac = x - f32(i0);
    let st0 = band_buf[i0];
    let st1 = band_buf[i1];
    return mix(st0, st1, frac);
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
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(vec3<f32>(0.004, 0.005, 0.007), 1.0));
        return;
    }

    let eta = clamp(safe_fin(u_w22.params_a.x), 0.45, 1.90);
    let copper_cove = clamp(safe_fin(u_w22.params_a.y), 0.0, 1.80);
    let granite_mica = clamp(safe_fin(u_w22.params_a.z), 0.15, 1.80);
    let ghost_on = safe_fin(u_w22.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w22.params_b.x);
    let fast_tr = clamp(safe_fin(u_w22.params_b.z), 0.0, 1.0);
    let downbeat = clamp(safe_fin(u_w22.params_b.w), 0.0, 1.0);
    let mean_e = clamp(safe_fin(u_w22.aux_a.x), 0.0, 1.0);
    let lr_bal = sanitize_signed_zero_eps(u_w22.aux_b.x, 1.0e-4);

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h; // 0 bottom, 1 top

    // Honed Black Zimbabwe Granite substrate (#07080b matrix + crystalline quartz, feldspar, biotite mica flakes)
    let st_pos = vec2<f32>(ux * 3.0, uy);
    let f_macro = voronoi_flake(st_pos * 46.0);
    let f_med = voronoi_flake(st_pos * 108.0 + vec2<f32>(11.3, 7.1));
    let f_micro = hash21(floor(vec2<f32>(px, py) * 0.65));
    let stone_grain = 0.72 + 0.28 * sin(f_macro.y * 6.283 + f_med.z * 3.1);
    let c_stone = vec3<f32>(0.011, 0.012, 0.016) * stone_grain;

    // Subtle crystalline quartz specks & angled mica micro-facet glints
    let quartz_mask = smoothstep(0.76, 0.96, f_macro.y) * (1.0 - smoothstep(0.0, 0.56, f_macro.x));
    let feldspar_mask = smoothstep(0.68, 0.92, f_med.z) * (1.0 - smoothstep(0.0, 0.45, f_med.x));
    let mica_ang = f_med.y * 6.283185 + lr_bal * 0.45;
    let mica_n = normalize(vec2<f32>(cos(mica_ang), sin(mica_ang)));
    let glint_dir_top = normalize(vec2<f32>(0.12 * sin(t_sec * 0.4), 0.98));
    let mica_spec_top = pow(max(dot(mica_n, glint_dir_top), 0.0), 10.0) * smoothstep(0.64, 0.95, f_med.y);
    let mica_spec_riv = pow(max(abs(dot(mica_n, vec2<f32>(0.0, 1.0))), 0.0), 8.0) * (0.55 + 0.45 * f_micro);
    let stone_albedo = c_stone
        + vec3<f32>(0.022, 0.024, 0.030) * quartz_mask * granite_mica
        + vec3<f32>(0.014, 0.013, 0.016) * feldspar_mask * granite_mica;

    // Ambient grazing visibility on honed stone
    let vign = 1.0 - 0.34 * pow(length(vec2<f32>((ux - 0.5) * 1.3, (uy - 0.44) * 1.4)), 1.6);
    var col = stone_albedo * max(vign, 0.36);

    // Upper 2700K indirect copper cove wash from beneath the horizontal quartz water-lens cylinder
    let c_copper = vec3<f32>(0.98, 0.44, 0.16);
    let c_copper_hot = vec3<f32>(1.00, 0.72, 0.38);
    let cove_y = max(1.0 - uy, 0.0);
    let cove_env = exp(-cove_y * 11.2) * (0.72 + 0.28 * sin(ux * 3.14159));
    let c_gate = smoothstep(0.002, 0.025, mean_e);
    let cove_ripple = 0.88 + 0.12 * sin(ux * 52.0 - t_sec * 1.4 + eta * 2.0) * c_gate;
    let cove_light = cove_env * cove_ripple * (0.74 + 0.32 * mean_e) * copper_cove * c_gate;
    col += mix(c_copper, c_copper_hot, exp(-cove_y * 28.0)) * cove_light * 0.42;
    // Copper grazing glints on quartz/mica near the top lip
    col += c_copper_hot * (mica_spec_top * 1.65 + quartz_mask * 0.65 + feldspar_mask * 0.35) * cove_light * granite_mica;

    // 32-Band Breathing 6200K Moonlight Caustic River centered at y_center = 0.44
    let c_moon = vec3<f32>(0.68, 0.85, 1.00);
    let c_cusp = vec3<f32>(0.97, 0.99, 1.00);
    let y_center = 0.44;
    let max_half_h = 0.35; // 0.44 + 0.35 = 0.79 <= PLOT_HEADROOM_CAP (0.84), 0.44 - 0.35 = 0.09 >= 0.08

    let col_w = 1.0 / f32(N_BANDS);
    let bi_exact = clamp(i32(floor(ux / col_w)), 0, N_BANDS - 1);
    let st_s = sample_band_smooth(ux);
    let live_s = clamp(safe_fin(st_s.x), 0.0, 1.0);
    let peak_s = clamp(safe_fin(st_s.y), live_s, 1.0);

    // Subtle refraction wave phase coupling across horizontal granite bed
    let sp_gate = smoothstep(0.002, 0.025, max(mean_e, fast_tr));
    let flow_x = ux * 32.0;
    let caustic_phase = t_sec * (0.95 + 0.6 * mean_e) + eta * 1.35;
    let spine_wave = (sin(flow_x * 1.15 - caustic_phase) * 0.008 + sin(flow_x * 2.4 + caustic_phase * 0.8) * 0.004) * sp_gate;
    let dy_spine = uy - (y_center + spine_wave * (0.5 + live_s));

    // Accumulate 3 adjacent band diamond/astroid catastrophe-optics caustic envelopes for crisp gossamer filaments
    var caustic_sum = 0.0;
    var disp_r = 0.0;
    var disp_b = 0.0;
    var cusp_hot = 0.0;
    var copper_refl = 0.0;

    for (var k: i32 = -1; k <= 1; k = k + 1) {
        let bi = clamp(bi_exact + k, 0, N_BANDS - 1);
        let st = band_buf[bi];
        let ax = band_buf[64 + bi];
        let lvl = clamp(safe_fin(st.x), 0.0, 1.0);
        let pk = clamp(safe_fin(st.y), lvl, 1.0);
        let tr = clamp(safe_fin(ax.w), 0.0, 1.0);
        let ph = safe_fin(ax.x);

        let bx_c = (f32(bi) + 0.5) * col_w;
        let dx = (ux - bx_c) / (col_w * (1.10 + 0.22 * eta));
        let dy = (uy - (y_center + spine_wave * 0.4)) / max(lvl * max_half_h, 0.028);

        // Diamond / astroid catastrophe caustic envelope: |dx|^p + |dy|^p = 1
        let p_exp = clamp(0.68 + 0.26 * (1.9 - eta), 0.58, 0.96);
        let astroid = pow(max(abs(dx), 1.0e-4), p_exp) + pow(max(abs(dy), 1.0e-4), p_exp);
        let env_dist = abs(astroid - 1.0);

        // Razor-sharp refractive caustic fold rim + delicate internal interference waves (dark stone visible inside)
        let rim = exp(-env_dist * env_dist * 145.0);
        let inner_mask = 1.0 - smoothstep(0.88, 1.08, astroid);
        let interf_arg = (dx * dx * 3.6 - dy * dy * 2.8) * eta + ph * 0.8 + t_sec * 1.1;
        let fold_a = pow(max(0.5 + 0.5 * cos(interf_arg * 2.6), 0.0), 12.0);
        let fold_b = pow(max(0.5 + 0.5 * sin((dy * 5.8 + dx * 2.1) * eta - t_sec * 1.6 + ph), 0.0), 16.0);
        let body_glow = inner_mask * (0.045 + 0.28 * fold_a + 0.22 * fold_b);

        // Chromatic dispersion shift proportional to eta & transient energy
        let disp_off = 0.046 * (eta - 0.35) * (0.45 + 0.55 * lvl);
        let d_r = abs(astroid - (1.0 + disp_off));
        let d_b = abs(astroid - (1.0 - disp_off));
        let b_gate = smoothstep(0.002, 0.025, max(lvl, pk));
        disp_r += exp(-d_r * d_r * 165.0) * (0.42 + 0.58 * tr) * b_gate;
        disp_b += exp(-d_b * d_b * 165.0) * (0.42 + 0.58 * tr) * b_gate;

        // Razor-sharp diamond peak-hold cusp filaments (strictly <= PLOT_HEADROOM_CAP)
        let pk_h = min(pk * max_half_h + 0.022, 0.39);
        let d_cusp_top = length(vec2<f32>(dx * 2.9, (uy - (y_center + pk_h)) * 56.0));
        let d_cusp_bot = length(vec2<f32>(dx * 2.9, (uy - (y_center - pk_h)) * 56.0));
        let cusp_pt = exp(-d_cusp_top * d_cusp_top * 1.2) + exp(-d_cusp_bot * d_cusp_bot * 1.2);
        cusp_hot += cusp_pt * (0.62 + 0.48 * tr + 0.22 * downbeat) * b_gate;

        // Soft upper-lobe 2700K copper reflection caught inside caustic crest
        let upper_hit = smoothstep(0.48, 0.80, uy) * rim * copper_cove;
        copper_refl += upper_hit * (0.48 + 0.52 * lvl) * b_gate;

        caustic_sum += (rim * (0.85 + 0.48 * tr) + body_glow) * (0.42 + 0.58 * lvl) * b_gate;
    }

    // Crisp shimmering horizontal central focal spine threading all 32 caustic diamonds
    let spine_core = exp(-dy_spine * dy_spine * 48000.0);
    let spine_bloom = exp(-abs(dy_spine) * 78.0) * (0.14 + 0.22 * live_s);
    let spine_shimmer = 0.72 + 0.28 * sin(ux * 92.0 + t_sec * 3.1) * cos(ux * 41.0 - t_sec * 1.9) * sp_gate;

    let river_lum = caustic_sum * 0.48 + (spine_core * (1.28 + 0.55 * fast_tr) * spine_shimmer + spine_bloom * 0.45) * sp_gate;
    var river_col = mix(c_moon, c_cusp, smoothstep(0.45, 1.45, river_lum)) * river_lum;
    // Spectral dispersion fringes (warm amber outer edge, cool ice-blue inner edge)
    river_col += vec3<f32>(0.98, 0.46, 0.20) * disp_r * 0.28 * (0.45 + 0.55 * eta);
    river_col += vec3<f32>(0.24, 0.72, 1.00) * disp_b * 0.34 * (0.45 + 0.55 * eta);
    river_col += mix(c_cusp, c_moon, 0.35) * cusp_hot * 0.92;
    river_col += c_copper_hot * copper_refl * 0.62;

    // Granite mica & quartz micro-facets catch crisp specular sparkles specifically where refracted caustic light falls!
    let local_irrad = clamp(caustic_sum * 0.85 + spine_bloom * 1.1 + cusp_hot * 0.8, 0.0, 2.0);
    let flake_glint = (mica_spec_riv * 2.2 + quartz_mask * 1.35 + feldspar_mask * 0.6) * local_irrad * granite_mica;
    col += river_col + mix(c_moon, c_cusp, 0.6) * flake_glint * 0.28;

    // Delicate faint secondary horizontal pool tick marks near bottom safety margin
    let tick_x = abs(fract(ux * f32(N_BANDS)) - 0.5);
    let tick_m = (1.0 - smoothstep(0.02, 0.07, tick_x)) * smoothstep(0.032, 0.045, uy) * (1.0 - smoothstep(0.056, 0.068, uy));
    col += c_moon * tick_m * 0.14 * (0.5 + 0.5 * peak_s);

    // Ghost Reference curve overlay when Ctrl+R active (upper symmetric trace)
    if (ghost_on) {
        let g_y = y_center + clamp(safe_fin(band_buf[bi_exact].w), 0.06, 0.96) * max_half_h;
        let g_y_lo = y_center - clamp(safe_fin(band_buf[bi_exact].w), 0.06, 0.96) * max_half_h;
        let g_line = exp(-abs(uy - g_y) * 145.0) + 0.55 * exp(-abs(uy - g_y_lo) * 145.0);
        col += vec3<f32>(0.68, 0.94, 1.00) * g_line * 0.62;
    }

    // Incandescent core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.97, 0.98, 1.00) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
