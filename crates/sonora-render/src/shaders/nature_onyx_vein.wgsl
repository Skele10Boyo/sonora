// Wave 22: Bookmatched Smoky Onyx & Trans-Illuminated Quartz Crystal Strata RTA (1536x512 Rgba16Float)
// Bilaterally symmetric banded smoky agate slab milled with 24 vertical crystalline apertures
// revealing 3D parallax faceted quartz, honey-amber chalcedony, and ruby-garnet inclusions.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const N_BANDS: i32 = 24;

struct Wave22Uniform {
    params_a: vec4<f32>, // [subsurface_bleed, quartz_amber_mix, facet_refraction, ghost_active]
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

fn voronoi_crystal(p: vec2<f32>) -> vec3<f32> {
    let ip = floor(p);
    let fp = fract(p);
    var d1 = 8.0;
    var d2 = 8.0;
    var id = 0.0;
    for (var oy: i32 = -1; oy <= 1; oy = oy + 1) {
        for (var ox: i32 = -1; ox <= 1; ox = ox + 1) {
            let g = vec2<f32>(f32(ox), f32(oy));
            let h = hash22(ip + g);
            let r = g + h - fp;
            let d = dot(r, r);
            if (d < d1) {
                d2 = d1;
                d1 = d;
                id = h.x;
            } else if (d < d2) {
                d2 = d;
            }
        }
    }
    return vec3<f32>(sqrt(max(d1, 0.0)), sqrt(max(d2, 0.0)) - sqrt(max(d1, 0.0)), id);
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
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(vec3<f32>(0.008, 0.006, 0.005), 1.0));
        return;
    }

    let sss_bleed = clamp(safe_fin(u_w22.params_a.x), 0.20, 1.85);
    let q_mix = clamp(safe_fin(u_w22.params_a.y), 0.0, 1.0);
    let facet_refr = clamp(safe_fin(u_w22.params_a.z), 0.25, 1.85);
    let ghost_on = safe_fin(u_w22.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w22.params_b.x);
    let fast_tr = clamp(safe_fin(u_w22.params_b.z), 0.0, 1.0);
    let lr_bal = sanitize_signed_zero_eps(u_w22.aux_b.x, 1.0e-4);

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h; // 0 bottom, 1 top

    // Bookmatched bilaterally symmetric smoky onyx & black-banded agate slab
    let bx = abs(ux - 0.50);
    let warp_a = noise2(vec2<f32>(bx * 5.2, uy * 3.8));
    let warp_b = noise2(vec2<f32>(bx * 11.4 + warp_a * 1.4, uy * 7.6 - warp_a * 0.9));
    let band_coord = (bx * 7.5 + uy * 2.1 + warp_a * 1.65 + warp_b * 0.55) * 3.14159;
    let agate_band = 0.5 + 0.5 * sin(band_coord * 2.4);
    let fine_strata = 0.5 + 0.5 * cos(band_coord * 8.2 + warp_b * 3.0);

    let c_obsidian = vec3<f32>(0.015, 0.012, 0.010);
    let c_smoky = vec3<f32>(0.068, 0.045, 0.028);
    let c_agate_cream = vec3<f32>(0.155, 0.112, 0.072);
    var stone_col = mix(c_obsidian, c_smoky, smoothstep(0.25, 0.85, agate_band));
    stone_col = mix(stone_col, c_agate_cream, pow(max(fine_strata, 0.0), 6.0) * 0.42);
    // Faint bookmatched seam centerline
    stone_col *= 0.88 + 0.12 * smoothstep(0.0, 0.006, bx);

    let c_honey = vec3<f32>(1.00, 0.610, 0.115);
    let c_quartz = vec3<f32>(0.820, 0.915, 1.00);
    let c_ruby = vec3<f32>(0.880, 0.115, 0.065);

    let bay_x0 = 0.036;
    let bay_x1 = 0.964;
    let slot_w = (bay_x1 - bay_x0) / f32(N_BANDS);
    let floor_y = 0.055;
    let max_h = PLOT_HEADROOM_CAP - floor_y; // 0.785 -> <= 0.84

    let bi_exact = clamp(i32(floor((ux - bay_x0) / slot_w)), 0, N_BANDS - 1);
    var col = stone_col;
    var sss_accum = vec3<f32>(0.0);

    for (var k: i32 = -1; k <= 1; k = k + 1) {
        let bi = clamp(bi_exact + k, 0, N_BANDS - 1);
        let st = band_buf[bi];
        let ax = band_buf[64 + bi];
        let live_e = clamp(safe_fin(st.x), 0.0, 1.0);
        let peak_e = clamp(safe_fin(st.y), live_e, 1.0);
        let ph = safe_fin(ax.x);
        let tr = clamp(safe_fin(ax.w), 0.0, 1.0);

        let cx = bay_x0 + (f32(bi) + 0.5) * slot_w;
        let dx = ux - cx;
        let adx = abs(dx);
        let ap_hw = slot_w * 0.34;
        let active_top = floor_y + min(live_e * max_h, max_h - 0.015);
        let peak_top = min(floor_y + peak_e * max_h + 0.008, PLOT_HEADROOM_CAP - 0.003);

        // Translucent sub-surface light bleed into adjacent banded agate stone borders
        let in_lit_y = smoothstep(floor_y - 0.02, floor_y + 0.02, uy) * (1.0 - smoothstep(active_top - 0.03, active_top + 0.04, uy));
        let lat_d = max(adx - ap_hw, 0.0);
        let translucency = 0.45 + 0.55 * agate_band;
        let bleed_w = exp(-lat_d * (54.0 / max(sss_bleed, 0.25))) * in_lit_y * translucency;
        sss_accum += mix(c_honey, c_ruby, 0.28 * (1.0 - agate_band)) * bleed_w * (0.28 + 0.38 * live_e) * sss_bleed;

        // Inside milled crystalline mineral aperture
        if (adx <= ap_hw && uy >= floor_y && uy <= 0.90) {
            let par_off = vec2<f32>(dx * (6.0 + 4.5 * facet_refr) + lr_bal * 0.35, uy * 2.2);
            let vc_front = voronoi_crystal(vec2<f32>(ux * 34.0 + f32(bi) * 0.7, uy * 14.0) + par_off * 0.4);
            let vc_deep = voronoi_crystal(vec2<f32>(ux * 52.0 - 3.1, uy * 22.0) - par_off * 0.7 + vec2<f32>(0.0, t_sec * 0.04));
            let ridge_hi = exp(-vc_front.y * (22.0 + 16.0 * facet_refr));
            let facet_shade = 0.32 + 0.68 * vc_front.x;

            let is_ruby_pocket = (vc_deep.z > 0.66) && (vc_front.z < 0.62);
            let crystal_hue = select(
                mix(c_honey, c_quartz, clamp(q_mix * 0.64 + 0.28 * ridge_hi, 0.0, 0.92)),
                c_ruby,
                is_ruby_pocket,
            );

            // Subtle machined bevel border framing each mineral aperture
            let frame_m = smoothstep(ap_hw * 0.82, ap_hw, adx);
            let lit_mask = smoothstep(floor_y, floor_y + 0.012, uy) * (1.0 - smoothstep(active_top - 0.012, active_top + 0.012, uy));

            // Unlit smoky quartz depth vs trans-illuminated active mineral glow
            let dark_quartz = vec3<f32>(0.020, 0.016, 0.015) * (0.55 + 0.65 * vc_front.x) + vec3<f32>(0.11, 0.10, 0.09) * ridge_hi * 0.48;
            let lit_glow = crystal_hue * (facet_shade * (0.68 + 0.48 * (1.0 - uy / max(active_top, 0.05))) + ridge_hi * (0.58 * facet_refr + 0.28 * fast_tr));
            var ap_col = mix(dark_quartz, lit_glow * (0.48 + 0.44 * live_e), lit_mask);

            // Peak-hold trans-illuminated crystal jewel cluster (signal-gated)
            let onyx_g = smoothstep(0.002, 0.025, max(live_e, tr));
            let d_pk = abs(uy - peak_top);
            let pk_glow = exp(-d_pk * d_pk * 11500.0) * (0.55 + 0.55 * ridge_hi + 0.30 * tr) * onyx_g;
            ap_col += mix(c_quartz, c_honey, 0.42 + 0.15 * sin(ph + t_sec * 2.0) * onyx_g) * pk_glow * 1.05;

            col = mix(ap_col, vec3<f32>(0.10, 0.072, 0.042) * (0.8 + 0.4 * ridge_hi), frame_m * 0.82);
        }
    }

    col += sss_accum * 0.36;

    // Ghost Reference curve overlay when Ctrl+R active
    if (ghost_on) {
        let g_y = floor_y + clamp(safe_fin(band_buf[bi_exact].w), 0.0, 0.96) * max_h;
        col += vec3<f32>(0.72, 0.94, 1.00) * exp(-abs(uy - g_y) * 145.0) * 0.66;
    }

    // Incandescent core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.99, 0.97, 0.93) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
