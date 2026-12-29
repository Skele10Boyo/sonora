// Wave 22: Old-Growth Redwood Bark & Bioluminescent Mycelium Vitrine RTA (1536x512 Rgba16Float)
// Furrowed reddish-umber sequoia bark colonized along lower 22% crevices by dark emerald velvet
// moss & specular water dewdrops. 24 crooked bark canyons glow cyan-emerald -> chartreuse foxfire
// -> pale spore-violet peak crests with inverse-square raking illumination.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const N_BANDS: i32 = 24;

struct Wave22Uniform {
    params_a: vec4<f32>, // [foxfire_intensity, dewdrop_glint, spore_violet_crest, ghost_active]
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

fn bark_height(p: vec2<f32>) -> f32 {
    let warp = noise2(vec2<f32>(p.x * 7.5, p.y * 2.8)) * 0.65;
    let ridge = abs(sin((p.x * 26.0 + warp * 3.1) * 3.14159));
    let fiber = noise2(vec2<f32>(p.x * 78.0, p.y * 12.0));
    let scale_cut = smoothstep(0.45, 0.55, noise2(vec2<f32>(p.x * 16.0, p.y * 6.5))) * 0.25;
    return clamp(ridge * 0.68 + fiber * 0.28 - scale_cut, 0.0, 1.2);
}

fn canyon_meander(uy: f32, bi: i32) -> f32 {
    let fb = f32(bi);
    return sin(uy * 8.4 + fb * 1.93) * 0.22 + sin(uy * 19.6 - fb * 2.71) * 0.09;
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
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(vec3<f32>(0.004, 0.006, 0.005), 1.0));
        return;
    }

    let foxfire = clamp(safe_fin(u_w22.params_a.x), 0.25, 1.85);
    let dew_glint = clamp(safe_fin(u_w22.params_a.y), 0.15, 1.85);
    let spore_crest = clamp(safe_fin(u_w22.params_a.z), 0.15, 1.85);
    let ghost_on = safe_fin(u_w22.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w22.params_b.x);
    let fast_tr = clamp(safe_fin(u_w22.params_b.z), 0.0, 1.0);
    let lr_bal = sanitize_signed_zero_eps(u_w22.aux_b.x, 1.0e-4);

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h; // 0 bottom, 1 top

    // Deeply furrowed ancient reddish-umber redwood bark with central-difference normal
    let bp = vec2<f32>(ux * 3.0, uy);
    let eps = 0.004;
    let h_c = bark_height(bp);
    let h_dx = bark_height(bp + vec2<f32>(eps, 0.0)) - h_c;
    let h_dy = bark_height(bp + vec2<f32>(0.0, eps)) - h_c;
    let n_bark = normalize(vec3<f32>(-h_dx * 7.8, -h_dy * 7.8, 1.0));

    let c_bark = vec3<f32>(0.036, 0.020, 0.014) * (0.45 + 0.72 * h_c);
    var col = c_bark * (0.68 + 0.50 * max(dot(n_bark, normalize(vec3<f32>(0.18 + lr_bal * 0.2, 0.45, 0.87))), 0.0));

    // Lower 22% velvet forest moss + microscopic specular water dewdrops
    let moss_n = noise2(vec2<f32>(ux * 36.0, uy * 24.0));
    let moss_mask = smoothstep(0.24, 0.08, uy + (moss_n - 0.5) * 0.08) * smoothstep(0.32, 0.65, moss_n + 0.28 * (1.0 - h_c));
    let c_moss = vec3<f32>(0.016, 0.068, 0.032) * (0.65 + 0.55 * noise2(vec2<f32>(ux * 160.0, uy * 95.0)));
    col = mix(col, c_moss, moss_mask * 0.86);

    let dew_grid = vec2<f32>(px * 0.14, py * 0.14);
    let dew_cell = floor(dew_grid);
    let dew_fp = fract(dew_grid) - 0.5;
    let dew_rnd = hash21(dew_cell);
    let dew_r = length(dew_fp - (vec2<f32>(dew_rnd, fract(dew_rnd * 17.3)) - 0.5) * 0.55);
    let dew_drop = select(0.0, exp(-dew_r * dew_r * 52.0), dew_rnd > 0.74) * smoothstep(0.26, 0.04, uy);

    // Bioluminescent palette
    let c_cyan_em = vec3<f32>(0.055, 0.94, 0.62);
    let c_chartreuse = vec3<f32>(0.46, 1.00, 0.22);
    let c_violet = vec3<f32>(0.42, 0.48, 1.00);

    let bay_x0 = 0.032;
    let bay_x1 = 0.968;
    let slot_w = (bay_x1 - bay_x0) / f32(N_BANDS);
    let floor_y = 0.045;
    let max_h = PLOT_HEADROOM_CAP - floor_y; // 0.795 -> <= 0.84
    let bi_exact = clamp(i32(floor((ux - bay_x0) / slot_w)), 0, N_BANDS - 1);

    var vein_accum = vec3<f32>(0.0);
    var rake_accum = vec3<f32>(0.0);
    var glow_hit = 0.0;

    for (var k: i32 = -1; k <= 1; k = k + 1) {
        let bi = clamp(bi_exact + k, 0, N_BANDS - 1);
        let st = band_buf[bi];
        let ax = band_buf[64 + bi];
        let live_e = clamp(safe_fin(st.x), 0.0, 1.0);
        let peak_e = clamp(safe_fin(st.y), live_e, 1.0);
        let ph = safe_fin(ax.x);
        let tr = clamp(safe_fin(ax.w), 0.0, 1.0);

        let cx = bay_x0 + (f32(bi) + 0.5) * slot_w;
        let meander = canyon_meander(uy, bi) * slot_w * 0.68;
        let dx = ux - (cx + meander);
        let adx = abs(dx);
        let active_top = floor_y + min(live_e * max_h, max_h - 0.015);
        let peak_top = min(floor_y + peak_e * max_h + 0.008, PLOT_HEADROOM_CAP - 0.003);

        let y_frac = clamp((uy - floor_y) / max(active_top - floor_y, 0.01), 0.0, 1.2);
        let canyon_hw = slot_w * (0.20 + 0.06 * sin(uy * 26.0 + ph));
        let in_y = smoothstep(floor_y - 0.01, floor_y + 0.02, uy) * (1.0 - smoothstep(active_top - 0.02, active_top + 0.015, uy));
        let vein_core = exp(-pow(adx / max(canyon_hw * 0.30, 1.0e-4), 2.0)) * in_y;

        // Lateral branching hyphal filaments emerging into adjacent bark furrows
        let hypha_w = sin(uy * 38.0 + f32(bi) * 3.1 + t_sec * 0.5) * slot_w * 0.36;
        let hypha = exp(-pow(abs(dx - hypha_w) / (slot_w * 0.065), 2.0)) * smoothstep(0.10, 0.35, sin(uy * 14.0 + ph)) * in_y * 0.42;

        // Vertical spectral bioluminescence: cyan-emerald roots -> chartreuse foxfire -> spore-violet crests
        var bio_col = mix(c_cyan_em, c_chartreuse, smoothstep(0.18, 0.68, y_frac));
        bio_col = mix(bio_col, c_violet, smoothstep(0.72, 0.98, y_frac) * clamp(spore_crest * 0.85, 0.0, 1.0));
        let bio_g = smoothstep(0.002, 0.025, max(live_e, tr));
        let pulse = 0.78 + 0.16 * sin(t_sec * 2.4 + ph - uy * 8.0) * bio_g + 0.24 * tr;
        vein_accum += bio_col * (vein_core * 1.02 + hypha * 0.68) * pulse * foxfire * bio_g;

        // Pale spore-violet glowing peak-hold tip (signal-gated)
        let d_pk = abs(uy - peak_top);
        let pk_m = exp(-d_pk * d_pk * 13500.0) * exp(-adx * adx / max(canyon_hw * canyon_hw * 0.62, 1.0e-6));
        vein_accum += mix(c_violet, vec3<f32>(0.76, 0.80, 1.00), 0.24) * pk_m * (0.98 + 0.42 * fast_tr) * spore_crest * bio_g;

        // Inverse-square raking light across adjacent bark fibers
        let l_dir = normalize(vec3<f32>(-sign(dx + 1.0e-5), 0.08, 0.34));
        let ndl = clamp(dot(n_bark, l_dir), 0.0, 1.0);
        let dist_lip = max(adx - canyon_hw * 0.45, 0.0006);
        let atten = 1.0 / (1.0 + dist_lip * dist_lip * 16500.0);
        let rake_e = atten * (0.28 + 0.95 * ndl) * in_y * (0.48 + 0.56 * live_e) * foxfire;
        rake_accum += bio_col * rake_e;
        glow_hit += atten * in_y * live_e;
    }

    col += rake_accum * 0.42 + vein_accum;
    // Pinpoint specular glints ignited on moss water dewdrops by adjacent bioluminescence
    col += mix(c_cyan_em, vec3<f32>(0.90, 1.00, 0.96), 0.52) * dew_drop * (0.45 + 1.65 * clamp(glow_hit, 0.0, 1.8)) * dew_glint;

    // Ghost Reference curve overlay when Ctrl+R active
    if (ghost_on) {
        let g_y = floor_y + clamp(safe_fin(band_buf[bi_exact].w), 0.06, 0.96) * max_h;
        col += vec3<f32>(0.76, 0.96, 1.00) * exp(-abs(uy - g_y) * 145.0) * 0.65;
    }

    // Incandescent core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.96, 1.00, 0.98) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
