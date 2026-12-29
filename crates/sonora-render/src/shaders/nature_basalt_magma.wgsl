// Wave 22: Fractured Volcanic Basalt & Tectonic Magma Fault RTA (1536x512 Rgba16Float)
// Porous vesicular charcoal-black basalt cleft by 28 jagged vertical tectonic fault fissures glowing
// with 1100C crimson -> molten orange -> white-hot transient magma & raking normal-mapped crack light.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const N_BANDS: i32 = 28;

struct Wave22Uniform {
    params_a: vec4<f32>, // [magma_kelvin, crust_grazing, ember_cooling, ghost_active]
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
    return mix(
        mix(hash21(i), hash21(i + vec2<f32>(1.0, 0.0)), u.x),
        mix(hash21(i + vec2<f32>(0.0, 1.0)), hash21(i + vec2<f32>(1.0, 1.0)), u.x),
        u.y,
    );
}

fn basalt_height(p: vec2<f32>) -> f32 {
    let macro_n = noise2(p * 12.0) * 0.55 + noise2(p * 29.0) * 0.25;
    let ves_n = noise2(p * 86.0);
    let pore = smoothstep(0.36, 0.16, ves_n) * 0.52;
    let crack = smoothstep(0.08, 0.01, abs(noise2(p * 18.0 + 4.1) - 0.5)) * 0.32;
    return clamp(macro_n - pore - crack, -0.5, 1.2);
}

fn fault_offset(uy: f32, bi: i32) -> f32 {
    let fb = f32(bi);
    let w1 = sin(uy * 11.0 + fb * 2.13) * 0.24;
    let w2 = sin(uy * 27.0 - fb * 3.71) * 0.11;
    let w3 = (noise2(vec2<f32>(fb * 3.17, uy * 16.0)) - 0.5) * 0.34;
    return w1 + w2 + w3;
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
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(vec3<f32>(0.006, 0.005, 0.005), 1.0));
        return;
    }

    let magma_k = clamp(safe_fin(u_w22.params_a.x), 0.35, 1.65);
    let crust_grazing = clamp(safe_fin(u_w22.params_a.y), 0.20, 1.85);
    let ember_cool = clamp(safe_fin(u_w22.params_a.z), 0.20, 1.80);
    let ghost_on = safe_fin(u_w22.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w22.params_b.x);
    let fast_tr = clamp(safe_fin(u_w22.params_b.z), 0.0, 1.0);
    let lr_bal = sanitize_signed_zero_eps(u_w22.aux_b.x, 1.0e-4);

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h; // 0 bottom, 1 top

    // Vesicular charcoal-black volcanic basalt surface & central-difference normal
    let bp = vec2<f32>(ux * 3.0, uy);
    let eps = 0.0045;
    let h_c = basalt_height(bp);
    let h_dx = basalt_height(bp + vec2<f32>(eps, 0.0)) - h_c;
    let h_dy = basalt_height(bp + vec2<f32>(0.0, eps)) - h_c;
    let n_rock = normalize(vec3<f32>(-h_dx * 8.5, -h_dy * 8.5, 1.0));

    let pore_ao = clamp(0.45 + 0.55 * smoothstep(-0.15, 0.55, h_c), 0.22, 1.0);
    let olivine_speck = smoothstep(0.84, 0.98, hash21(floor(vec2<f32>(px * 0.55, py * 0.55))));
    let c_basalt = vec3<f32>(0.022, 0.023, 0.028) * pore_ao;
    var col = c_basalt * (0.85 + 0.30 * max(dot(n_rock, normalize(vec3<f32>(0.15 + lr_bal * 0.2, 0.55, 0.82))), 0.0));
    col += vec3<f32>(0.035, 0.040, 0.034) * olivine_speck * 0.6;

    // 1100C volcanic magma palette
    let c_crimson = vec3<f32>(0.72, 0.071, 0.039);
    let c_orange = vec3<f32>(1.00, 0.353, 0.078);
    let c_whitehot = vec3<f32>(1.00, 0.910, 0.612);

    let bay_x0 = 0.028;
    let bay_x1 = 0.972;
    let col_w = (bay_x1 - bay_x0) / f32(N_BANDS);
    let bi_exact = clamp(i32(floor((ux - bay_x0) / col_w)), 0, N_BANDS - 1);
    let floor_y = 0.04;
    let max_h = PLOT_HEADROOM_CAP - floor_y; // 0.80 -> tops <= 0.84

    var magma_accum = vec3<f32>(0.0);
    var graze_accum = vec3<f32>(0.0);
    var inside_canyon = 0.0;

    for (var k: i32 = -1; k <= 1; k = k + 1) {
        let bi = clamp(bi_exact + k, 0, N_BANDS - 1);
        let st = band_buf[bi];
        let ax = band_buf[64 + bi];
        let live_e = clamp(safe_fin(st.x), 0.0, 1.0);
        let peak_e = clamp(safe_fin(st.y), live_e, 1.0);
        let ph = safe_fin(ax.x);
        let tr = clamp(safe_fin(ax.w), 0.0, 1.0);

        let cx = bay_x0 + (f32(bi) + 0.5) * col_w;
        let f_off = fault_offset(uy, bi) * col_w * 0.72;
        let dx_u = ux - (cx + f_off);
        let adx = abs(dx_u);

        let active_top = floor_y + min(live_e * max_h, max_h - 0.015);
        let peak_top = min(floor_y + peak_e * max_h + 0.008, PLOT_HEADROOM_CAP - 0.003);

        // Organic rough canyon half-width narrows near the tip
        let y_norm = clamp((uy - floor_y) / max(active_top - floor_y, 0.01), 0.0, 1.4);
        let lip_jagged = 0.72 + 0.45 * noise2(vec2<f32>(f32(bi) * 5.7, uy * 42.0));
        let half_w = col_w * 0.25 * lip_jagged * clamp(1.12 - 0.48 * y_norm, 0.34, 1.15);

        let in_y_live = smoothstep(floor_y - 0.012, floor_y + 0.016, uy) * (1.0 - smoothstep(active_top - 0.018, active_top + 0.012, uy));
        let canyon_mask = (1.0 - smoothstep(half_w * 0.55, half_w, adx)) * in_y_live;
        inside_canyon = max(inside_canyon, canyon_mask);

        // Churning molten convection inside crack canyon
        let flow_n = noise2(vec2<f32>(dx_u * 120.0 + f32(bi) * 2.1, uy * 18.0 - t_sec * (1.6 + 1.4 * live_e) + ph));
        let heat_core = clamp((1.0 - adx / max(half_w, 1.0e-4)) * (0.68 + 0.55 * flow_n) * magma_k, 0.0, 1.8);
        let temp_t = clamp(heat_core * (1.0 - 0.45 * y_norm) + 0.35 * tr + 0.25 * fast_tr, 0.0, 1.35);

        var m_col = mix(c_crimson, c_orange, smoothstep(0.18, 0.62, temp_t));
        m_col = mix(m_col, c_whitehot, smoothstep(0.68, 1.16, temp_t));
        magma_accum += m_col * canyon_mask * (1.15 + 1.45 * temp_t);

        // Cooling ember peak-hold pocket glowing above main magma column
        let d_emb_y = abs(uy - peak_top);
        let emb_pocket = exp(-d_emb_y * d_emb_y * 7800.0) * (1.0 - smoothstep(half_w * 0.2, half_w * 1.1, adx));
        let magma_pk_g = smoothstep(0.002, 0.025, max(live_e, tr));
        let emb_col = mix(c_crimson, c_orange, 0.45 + 0.35 * sin(t_sec * 4.5 + ph) * magma_pk_g);
        magma_accum += emb_col * emb_pocket * (1.25 * ember_cool + 0.55 * tr) * magma_pk_g;

        // Dim dark-crimson latent crack bed above live level (signal-gated)
        let dormant_crack = (1.0 - smoothstep(half_w * 0.22, half_w * 0.62, adx))
            * smoothstep(active_top - 0.01, active_top + 0.02, uy)
            * (1.0 - smoothstep(0.86, 0.96, uy));
        magma_accum += c_crimson * dormant_crack * 0.14 * ember_cool * (0.4 + 0.6 * noise2(vec2<f32>(f32(bi), uy * 24.0))) * magma_pk_g;

        // Sharp normal-mapped grazing orange/red light cast onto the rough broken basalt crack lips
        let light_dir = normalize(vec3<f32>(-sign(dx_u + 1.0e-5), 0.12, 0.36));
        let ndl_lip = clamp(dot(n_rock, light_dir), 0.0, 1.0);
        let dist_lip = max(adx - half_w * 0.72, 0.0005);
        let inv_sq = 1.0 / (1.0 + dist_lip * dist_lip * 16500.0);
        let lip_glow = inv_sq * (0.32 + 0.98 * ndl_lip) * in_y_live * crust_grazing;
        graze_accum += mix(c_crimson, c_orange, clamp(inv_sq * 0.85, 0.0, 1.0)) * lip_glow * (0.55 + 0.65 * live_e) * magma_k;
        graze_accum += vec3<f32>(1.00, 0.64, 0.28) * olivine_speck * inv_sq * in_y_live * 0.85 * crust_grazing;
    }

    col = mix(col + graze_accum * (0.62 + 0.45 * pore_ao), magma_accum, clamp(inside_canyon * 0.96, 0.0, 1.0));
    col += magma_accum * (1.0 - inside_canyon) * 0.38;

    // Ghost Reference curve overlay when Ctrl+R active
    if (ghost_on) {
        let g_y = floor_y + clamp(safe_fin(band_buf[bi_exact].w), 0.06, 0.96) * max_h;
        col += vec3<f32>(0.68, 0.92, 1.00) * exp(-abs(uy - g_y) * 145.0) * 0.68;
    }

    // Incandescent core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(1.00, 0.96, 0.88) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
