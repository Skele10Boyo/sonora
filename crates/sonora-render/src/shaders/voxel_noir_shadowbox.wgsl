// Wave 21: Precision Noir Deep Shadowbox & Floating 3D Peak Brackets (1536x512 Rgba16Float)
// Staggered 3D checkerboard matrix (16 bands x 3 Z-depth tiers, 6 x N_y x 6 micro-LED lattice/block)
// alternating ruby-crimson and crystalline ice-cobalt beneath floating vermilion 3D staple brackets.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const N_BANDS: i32 = 16;
const N_ROWS: i32 = 3;
const SUB_XZ: i32 = 6;

struct Wave21Uniform {
    params_a: vec4<f32>, // [checker_depth, bracket_hold, ice_ruby_balance, ghost_active]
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
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(vec3<f32>(0.002, 0.002, 0.004), 1.0));
        return;
    }

    let checker_depth = clamp(safe_fin(u_w21.params_a.x), 0.35, 1.65);
    let bracket_hold = clamp(safe_fin(u_w21.params_a.y), 0.20, 1.80);
    let ice_ruby = clamp(safe_fin(u_w21.params_a.z), 0.0, 1.0);
    let ghost_on = safe_fin(u_w21.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w21.params_b.x);
    let fast_tr = clamp(safe_fin(u_w21.params_b.z), 0.0, 1.0);

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h;
    let aspect = inner_w / inner_h;
    let ndc = vec2<f32>((ux - 0.5) * 2.0, (uy - 0.5) * 2.0);

    // True 3D perspective pinhole camera inside deep matte-black shadowbox cavity
    let ro = vec3<f32>(-0.006, 0.028, 0.214);
    let rd = normalize(vec3<f32>(ndc.x * 0.252 * aspect, ndc.y * 0.252, -1.0));

    let c_ruby = vec3<f32>(1.00, 0.11, 0.08);
    let c_bracket = vec3<f32>(1.00, 0.220, 0.118);
    let c_ice = vec3<f32>(0.76, 0.90, 1.00);
    let c_cobalt = vec3<f32>(0.18, 0.52, 1.00);

    let cav_vign = 1.0 - 0.50 * length(vec2<f32>(ndc.x * 0.42, ndc.y * 0.65));
    var col = vec3<f32>(0.003, 0.004, 0.006) * max(cav_vign, 0.30);

    let y_floor = -0.025;
    let y_max_span = 0.072; // keeps frontmost 3D brackets strictly <= PLOT_HEADROOM_CAP (0.84)
    let x_half = 0.166;
    let band_w = (x_half * 2.0) / f32(N_BANDS);
    let z_front = -0.032;
    let z_span = 0.145 * clamp(checker_depth, 0.55, 1.35);
    let row_d = z_span / f32(N_ROWS);

    // Faint shadowbox floor guide grid
    if (rd.y < -0.002) {
        let tf = (y_floor - ro.y) / rd.y;
        if (tf > 0.05 && tf < 1.6) {
            let fp = ro + rd * tf;
            if (abs(fp.x) <= x_half + 0.03 && fp.z <= z_front + 0.02 && fp.z >= z_front - z_span - 0.03) {
                let fade = exp(-max(tf - 0.24, 0.0) * 3.2);
                let gx = abs(fract((fp.x + x_half) / band_w + 0.5) - 0.5) * band_w;
                let gz = abs(fract((z_front - fp.z) / row_d + 0.5) - 0.5) * row_d;
                let grid_m = max(1.0 - smoothstep(0.0002, 0.0009, gx), 1.0 - smoothstep(0.0003, 0.0012, gz));
                col += vec3<f32>(0.016, 0.024, 0.038) * grid_m * fade;
            }
        }
    }

    // Back-to-front 3D checkerboard traversal: 3 Z-depth tiers x 6 Z-slices = 18 perspective depth planes
    let total_slices = N_ROWS * SUB_XZ;
    let pitch_y = 0.0058;
    let n_y_max = i32(floor(y_max_span / pitch_y));
    let dot_r = 0.00048;

    let ruby_to_ice = smoothstep(0.54, 1.0, ice_ruby);
    let ice_to_ruby = smoothstep(0.42, 0.0, ice_ruby);

    for (var si: i32 = total_slices - 1; si >= 0; si = si - 1) {
        let row_idx = si / SUB_XZ;
        let sub_z = si - row_idx * SUB_XZ;
        let z_ctr = z_front - (f32(row_idx) + 0.5) * row_d;
        let blk_d = row_d * 0.58;
        let z_led = z_ctr + (f32(sub_z) / f32(SUB_XZ - 1) - 0.5) * blk_d;

        let t_p = (z_led - ro.z) / rd.z;
        if (t_p <= 0.05) { continue; }
        let hit_p = ro + rd * t_p;
        if (abs(hit_p.x) > x_half + band_w * 0.5 || hit_p.y < y_floor - 0.006 || hit_p.y > y_floor + y_max_span + 0.022) {
            continue;
        }

        let bi = i32(floor((hit_p.x + x_half) / band_w));
        if (bi < 0 || bi >= N_BANDS) { continue; }

        let st = band_buf[bi];
        let hist = band_buf[32 + bi];
        let base_lvl = clamp(safe_fin(st.x), 0.0, 1.0);
        let row_lvl = select(
            select(clamp(safe_fin(hist.y) * 0.88 + base_lvl * 0.22, 0.0, 0.96), clamp(safe_fin(hist.x) * 0.94 + base_lvl * 0.14, 0.0, 0.96), row_idx == 1),
            base_lvl,
            row_idx == 0,
        );
        let peak_lvl = clamp(safe_fin(st.y), row_lvl, 1.0);
        let active_h = row_lvl * y_max_span;
        let pk_h = min(peak_lvl * y_max_span + 0.006, y_max_span + 0.008);

        let is_ruby_cell = ((bi + row_idx) & 1) == 0;
        let ruby_tint = mix(c_ruby, c_cobalt, ruby_to_ice * 0.68);

        let blk_w = band_w * 0.66;
        let x_ctr = -x_half + (f32(bi) + 0.5) * band_w;
        let pitch_x = blk_w / f32(SUB_XZ - 1);
        let lx = clamp(i32(round((hit_p.x - (x_ctr - blk_w * 0.5)) / max(pitch_x, 1.0e-5))), 0, SUB_XZ - 1);
        let p_x = (x_ctr - blk_w * 0.5) + f32(lx) * pitch_x;

        let top_ny = clamp(i32(floor(active_h / pitch_y)), 1, n_y_max);
        let ly = i32(round((hit_p.y - y_floor) / pitch_y));
        let depth_atten = exp(-f32(row_idx) * 0.22);
        let face_w = select(1.0, 1.24, sub_z == 0);

        if (ly >= 0 && ly <= n_y_max) {
            let p_y = y_floor + f32(ly) * pitch_y;
            let p_led = vec3<f32>(p_x, p_y, z_led);
            let d_perp = length(cross(p_led - ro, rd));

            if (ly <= top_ny) {
                let hf = f32(ly) / max(f32(top_ny), 1.0);
                let ice_crest = mix(c_cobalt, c_ice, smoothstep(0.35, 1.0, hf));
                let ice_tint = mix(ice_crest, c_ruby, ice_to_ruby * 0.68);
                let cell_col = select(ice_tint, ruby_tint, is_ruby_cell);
                // Top layers catch subtle red inverse-square light from the floating vermilion bracket above
                let dist_to_brk = max((y_floor + pk_h) - p_y, 0.0);
                let brk_wash = (1.0 / (1.0 + 18000.0 * dist_to_brk * dist_to_brk)) * 0.42 * bracket_hold;
                let dot_c = mix(cell_col, c_bracket, clamp(brk_wash * smoothstep(0.55, 1.0, hf) * 0.55, 0.0, 0.38));
                let core = exp(-d_perp * d_perp / (dot_r * dot_r * 0.55));
                let halo = exp(-d_perp * 680.0) * 0.036;
                let mie = (1.0 / (1.0 + d_perp * d_perp * 95000.0)) * 0.008;
                let energy = (1.28 + 1.05 * hf + 0.35 * fast_tr) * depth_atten * face_w;
                col = col * (1.0 - 0.62 * core) + dot_c * (core * energy + halo * depth_atten + mie * depth_atten);
            } else if (ly <= top_ny + 3) {
                // Inverse-square bracket/tower glint on unlit epoxy domes
                let d_b = max((y_floor + pk_h) - p_y, 0.002);
                let dome_glint = 1.0 / (1.0 + 20000.0 * d_b * d_b);
                let dome = exp(-d_perp * d_perp / (dot_r * dot_r * 0.48));
                col += c_bracket * dome * dome_glint * 0.24 * depth_atten;
            }
        }

        // Hair-thin vertical carbon suspension strings centered per column
        if (sub_z == 2 && lx == 2) {
            let d_fil = ray_to_segment_3d(ro, rd, vec3<f32>(x_ctr, y_floor, z_ctr), vec3<f32>(x_ctr, y_floor + pk_h, z_ctr));
            let fil_m = exp(-d_fil.x * d_fil.x * 6200000.0);
            col += vec3<f32>(0.08, 0.06, 0.07) * fil_m * depth_atten * 0.55;
        }
    }

    // Floating 3D neon-vermilion linear staple cap brackets (`┌───┐`) above every front-tier column peak
    for (var bi: i32 = 0; bi < N_BANDS; bi = bi + 1) {
        let st = band_buf[bi];
        let pk_lvl = clamp(safe_fin(st.y), 0.0, 1.0);
        if (pk_lvl <= 0.004) { continue; }
        let z_b = z_front - 0.5 * row_d;
        let x_ctr = -x_half + (f32(bi) + 0.5) * band_w;
        let half_bw = band_w * 0.36;
        let bob = sin(t_sec * 2.2 + f32(bi) * 0.7) * 0.0008;
        let y_top = min(y_floor + pk_lvl * y_max_span + 0.0075 + bob, y_floor + y_max_span + 0.0085);
        let y_drop = y_top - 0.0052;

        let d_top = ray_to_segment_3d(ro, rd, vec3<f32>(x_ctr - half_bw, y_top, z_b), vec3<f32>(x_ctr + half_bw, y_top, z_b)).x;
        let d_l = ray_to_segment_3d(ro, rd, vec3<f32>(x_ctr - half_bw, y_top, z_b), vec3<f32>(x_ctr - half_bw, y_drop, z_b)).x;
        let d_r = ray_to_segment_3d(ro, rd, vec3<f32>(x_ctr + half_bw, y_top, z_b), vec3<f32>(x_ctr + half_bw, y_drop, z_b)).x;
        let d_brk = min(d_top, min(d_l, d_r));

        let core_b = exp(-d_brk * d_brk * 3400000.0);
        let glow_b = exp(-d_brk * 320.0) * 0.09;
        col += c_bracket * (core_b * 2.10 + glow_b) * (0.65 + 0.55 * bracket_hold);
    }

    // Ghost Reference curve overlay when Ctrl+R active
    if (ghost_on) {
        let bg = clamp(i32(floor(ux * f32(N_BANDS))), 0, N_BANDS - 1);
        let ref_y = clamp(safe_fin(band_buf[bg].w), 0.0, 0.96) * PLOT_HEADROOM_CAP;
        col += c_ice * exp(-abs(uy - ref_y) * 140.0) * 0.58;
    }

    // Incandescent core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.97, 0.98, 1.00) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
