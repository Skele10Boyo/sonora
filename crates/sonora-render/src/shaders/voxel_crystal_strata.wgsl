// Wave 21: Chamfered Smoked-Crystal Monolith & 3D Z-Cascade Strata (1536x512 Rgba16Float)
// True 3D perspective ray-to-point-cloud across 24 bands x 5 receding Z-depth time-history strata
// (4 x N_y x 4 micro-dot lattice/stratum), wrapped by a 3D red threshold laser frame,
// floating 3D corner reticles, and subtle inner crystal bevel TIR mirror ghosts.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const N_BANDS: i32 = 24;
const N_STRATA: i32 = 5;
const SUB_XZ: i32 = 4;

struct Wave21Uniform {
    params_a: vec4<f32>, // [strata_cascade, threshold_frame, crystal_bevel_tir, ghost_active]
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

fn ray_to_segment_3d(ro: vec3<f32>, rd: vec3<f32>, seg_a: vec3<f32>, seg_b: vec3<f32>) -> vec2<f32> {
    let ab = seg_b - seg_a;
    let ao = ro - seg_a;
    let ab_ab = max(dot(ab, ab), 1.0e-8);
    let rd_ab = dot(rd, ab);
    let rd_ao = dot(rd, ao);
    let ab_ao = dot(ab, ao);
    let denom = max(ab_ab - rd_ab * rd_ab, 1.0e-7);
    let s_t = clamp((ab_ao - rd_ab * rd_ao) / denom, 0.0, 1.0);
    let t_r = max(0.0, rd_ab * s_t - rd_ao);
    let p_r = ro + rd * t_r;
    let p_s = seg_a + ab * s_t;
    return vec2<f32>(length(p_r - p_s), t_r);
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
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(vec3<f32>(0.003, 0.003, 0.006), 1.0));
        return;
    }

    let cascade = clamp(safe_fin(u_w21.params_a.x), 0.35, 1.65);
    let frame_gain = clamp(safe_fin(u_w21.params_a.y), 0.15, 1.80);
    let tir_gain = clamp(safe_fin(u_w21.params_a.z), 0.0, 1.50);
    let ghost_on = safe_fin(u_w21.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w21.params_b.x);
    let fast_tr = clamp(safe_fin(u_w21.params_b.z), 0.0, 1.0);

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h;
    let aspect = inner_w / inner_h;
    let ndc = vec2<f32>((ux - 0.5) * 2.0, (uy - 0.5) * 2.0);

    // True 3D perspective pinhole camera inside smoked-borosilicate monolith
    let ro = vec3<f32>(0.008, 0.029, 0.214);
    let rd = normalize(vec3<f32>(ndc.x * 0.252 * aspect, ndc.y * 0.252, -1.0));

    let c_gold_amber = vec3<f32>(1.00, 0.745, 0.333);
    let c_vermilion = vec3<f32>(1.00, 0.180, 0.102);
    let c_ruby = vec3<f32>(0.769, 0.078, 0.110);
    let c_sapphire = vec3<f32>(0.16, 0.42, 1.00);
    let c_laser_red = vec3<f32>(1.00, 0.14, 0.08);

    // Smoked-borosilicate crystal optical density background gradient
    let smoke_grad = 1.0 - 0.42 * length(vec2<f32>(ndc.x * 0.45, ndc.y * 0.65));
    var col = vec3<f32>(0.005, 0.006, 0.011) * max(smoke_grad, 0.35);

    let y_floor = -0.025;
    let y_max_span = 0.074;
    let x_half = 0.168;
    let band_w = (x_half * 2.0) / f32(N_BANDS);
    let z_front = -0.028;
    let z_span = 0.192 * clamp(cascade, 0.55, 1.25);
    let row_d = z_span / f32(N_STRATA);
    let z_back = z_front - z_span;

    // Back-to-front 3D Z-cascade traversal (5 receding strata x 4 internal Z-slices = 20 perspective depth planes)
    let total_slices = N_STRATA * SUB_XZ;
    let pitch_y = 0.0058;
    let n_y_max = i32(floor(y_max_span / pitch_y));
    let dot_r = 0.00046;

    for (var si: i32 = total_slices - 1; si >= 0; si = si - 1) {
        let s_idx = si / SUB_XZ;
        let sub_z = si - s_idx * SUB_XZ;
        let z_ctr = z_front - (f32(s_idx) + 0.5) * row_d;
        let blk_d = row_d * 0.56;
        let z_led = z_ctr + (f32(sub_z) / f32(SUB_XZ - 1) - 0.5) * blk_d;

        let t_p = (z_led - ro.z) / rd.z;
        if (t_p <= 0.05) { continue; }
        let hit_p = ro + rd * t_p;
        if (abs(hit_p.x) > x_half + band_w * 0.5 || hit_p.y < y_floor - 0.006 || hit_p.y > y_floor + y_max_span + 0.020) {
            continue;
        }

        let bi = i32(floor((hit_p.x + x_half) / band_w));
        if (bi < 0 || bi >= N_BANDS) { continue; }

        let st = band_buf[bi];
        let hist = band_buf[32 + bi];
        var lvl = clamp(safe_fin(st.x), 0.04, 0.90);
        if (s_idx == 1) { lvl = clamp(safe_fin(hist.x) * 0.94 + lvl * 0.12, 0.04, 0.96); }
        else if (s_idx == 2) { lvl = clamp(safe_fin(hist.y) * 1.00 + 0.06, 0.04, 0.96); }
        else if (s_idx == 3) { lvl = clamp(safe_fin(hist.z) * 1.04 + 0.10, 0.04, 0.96); }
        else if (s_idx == 4) { lvl = clamp(safe_fin(hist.w) * 1.06 + 0.14, 0.04, 0.96); }

        // Front strata (z0..z1): incandescent gold-amber & blazing vermilion
        // Receding history strata (z2..z4): deep ruby & sapphire-cobalt
        var strata_col = c_gold_amber;
        if (s_idx == 0) { strata_col = mix(c_vermilion, c_gold_amber, 0.62); }
        else if (s_idx == 1) { strata_col = mix(c_vermilion, c_gold_amber, 0.25); }
        else if (s_idx == 2) { strata_col = c_ruby; }
        else if (s_idx == 3) { strata_col = mix(c_ruby, c_sapphire, 0.52); }
        else { strata_col = c_sapphire; }

        let blk_w = band_w * 0.66;
        let x_ctr = -x_half + (f32(bi) + 0.5) * band_w;
        let pitch_x = blk_w / f32(SUB_XZ - 1);
        let lx = clamp(i32(round((hit_p.x - (x_ctr - blk_w * 0.5)) / max(pitch_x, 1.0e-5))), 0, SUB_XZ - 1);
        let p_x = (x_ctr - blk_w * 0.5) + f32(lx) * pitch_x;

        let active_h = lvl * y_max_span;
        let top_ny = clamp(i32(floor(active_h / pitch_y)), 1, n_y_max);
        let ly = i32(round((hit_p.y - y_floor) / pitch_y));
        let depth_atten = exp(-f32(s_idx) * 0.16);

        if (ly >= 0 && ly <= n_y_max) {
            let p_y = y_floor + f32(ly) * pitch_y;
            let p_led = vec3<f32>(p_x, p_y, z_led);
            let d_perp = length(cross(p_led - ro, rd));

            if (ly <= top_ny) {
                let hf = f32(ly) / max(f32(top_ny), 1.0);
                let dot_c = select(
                    strata_col,
                    mix(strata_col, c_gold_amber, smoothstep(0.58, 1.0, hf) * 0.55),
                    s_idx <= 1,
                );
                let core = exp(-d_perp * d_perp / (dot_r * dot_r * 0.55));
                let halo = exp(-d_perp * 680.0) * 0.036;
                let mie = (1.0 / (1.0 + d_perp * d_perp * 95000.0)) * 0.008;
                let energy = (1.28 + 0.95 * hf + 0.35 * fast_tr) * depth_atten * select(1.0, 1.24, sub_z == 0);
                col = col * (1.0 - 0.62 * core) + dot_c * (core * energy + halo * depth_atten + mie * depth_atten);
            } else if (ly <= top_ny + 2) {
                let d_l = f32(ly - top_ny) * pitch_y;
                let glint = 1.0 / (1.0 + 19500.0 * d_l * d_l);
                col += strata_col * exp(-d_perp * d_perp / (dot_r * dot_r * 0.45)) * glint * 0.20 * depth_atten;
            }
        }
    }

    // Glowing 3D horizontal red perimeter threshold laser rectangle wrapping mid-height
    let y_thr = y_floor + 0.52 * y_max_span;
    let d_f = ray_to_segment_3d(ro, rd, vec3<f32>(-x_half, y_thr, z_front), vec3<f32>(x_half, y_thr, z_front)).x;
    let d_bk = ray_to_segment_3d(ro, rd, vec3<f32>(-x_half, y_thr, z_back), vec3<f32>(x_half, y_thr, z_back)).x;
    let d_lf = ray_to_segment_3d(ro, rd, vec3<f32>(-x_half, y_thr, z_front), vec3<f32>(-x_half, y_thr, z_back)).x;
    let d_rt = ray_to_segment_3d(ro, rd, vec3<f32>(x_half, y_thr, z_front), vec3<f32>(x_half, y_thr, z_back)).x;
    let d_rect = min(min(d_f, d_bk), min(d_lf, d_rt));
    col += c_laser_red * (exp(-d_rect * d_rect * 2900000.0) * 1.65 + exp(-d_rect * 220.0) * 0.16) * frame_gain;

    // Floating 3D corner reticles (`┌` `┐`) at upper front corners of the crystal volume
    let y_rt = y_floor + y_max_span + 0.005;
    let ret_len = 0.022;
    let ret_z = z_front + 0.002;
    let d_rl = min(
        ray_to_segment_3d(ro, rd, vec3<f32>(-x_half, y_rt, ret_z), vec3<f32>(-x_half + ret_len, y_rt, ret_z)).x,
        ray_to_segment_3d(ro, rd, vec3<f32>(-x_half, y_rt, ret_z), vec3<f32>(-x_half, y_rt - 0.014, ret_z)).x,
    );
    let d_rr = min(
        ray_to_segment_3d(ro, rd, vec3<f32>(x_half - ret_len, y_rt, ret_z), vec3<f32>(x_half, y_rt, ret_z)).x,
        ray_to_segment_3d(ro, rd, vec3<f32>(x_half, y_rt, ret_z), vec3<f32>(x_half, y_rt - 0.014, ret_z)).x,
    );
    let d_ret = min(d_rl, d_rr);
    col += c_vermilion * (exp(-d_ret * d_ret * 2800000.0) * 1.50 + exp(-d_ret * 220.0) * 0.14) * frame_gain;

    // Subtle total-internal-reflection (TIR) mirror ghosts along smoked-crystal inner bevel walls
    if (tir_gain > 0.01) {
        let edge_x = smoothstep(0.11, 0.0, min(ux, 1.0 - ux));
        let edge_y = smoothstep(0.12, 0.0, min(uy, 1.0 - uy));
        let tir_mask = max(edge_x, edge_y * 0.65);
        let refl_band = clamp(i32(floor((1.0 - ux) * f32(N_BANDS))), 0, N_BANDS - 1);
        let refl_e = clamp(safe_fin(band_buf[refl_band].x), 0.08, 1.0);
        let shim = 0.72 + 0.28 * sin(uy * 32.0 + t_sec * 1.6);
        let tir_tint = mix(c_sapphire, c_gold_amber, clamp(1.0 - ux, 0.0, 1.0));
        col += tir_tint * tir_mask * refl_e * shim * 0.22 * tir_gain;
    }

    // Ghost Reference overlay when Ctrl+R active
    if (ghost_on) {
        let bg = clamp(i32(floor(ux * f32(N_BANDS))), 0, N_BANDS - 1);
        let ref_y = clamp(safe_fin(band_buf[bg].w), 0.06, 0.96) * PLOT_HEADROOM_CAP;
        col += vec3<f32>(0.90, 0.95, 1.00) * exp(-abs(uy - ref_y) * 135.0) * 0.56;
    }

    // Incandescent core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.98, 0.97, 0.95) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
