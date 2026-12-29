// Wave 21: Dark-Void 3D Voxel Point-Cloud Extrusion & Seam Vector Rails (1536x512 Rgba16Float)
// True 3D perspective pinhole ray-to-point lattice across 16 bands x 4 Z-depth rows (5 x N_y x 5 emitters/block)
// over a faintly reflective obsidian chamber floor with dynamic 3D linear vector rails on bass transients.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const N_BANDS: i32 = 16;
const N_ROWS: i32 = 4;
const SUB_XZ: i32 = 5;

struct Wave21Uniform {
    params_a: vec4<f32>, // [voxel_density, seam_rail_pulse, volumetric_halo, ghost_active]
    params_b: vec4<f32>, // [time_sec, dt_sec, fast_transient, downbeat_pulse]
    aux_a: vec4<f32>,    // [mean_energy, bass_energy, mid_energy, air_energy]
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

fn hash21(p: vec2<f32>) -> f32 {
    let h = dot(p, vec2<f32>(127.1, 311.7));
    return fract(sin(h) * 43758.5453123);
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
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(vec3<f32>(0.002, 0.002, 0.003), 1.0));
        return;
    }

    let density = clamp(safe_fin(u_w21.params_a.x), 0.35, 1.65);
    let rail_pulse = clamp(safe_fin(u_w21.params_a.y), 0.15, 1.85);
    let halo_gain = clamp(safe_fin(u_w21.params_a.z), 0.20, 1.80);
    let ghost_on = safe_fin(u_w21.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w21.params_b.x);
    let fast_tr = clamp(safe_fin(u_w21.params_b.z), 0.0, 1.0);
    let bass_e = clamp(safe_fin(u_w21.aux_a.y), 0.0, 1.0);

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h; // 0 bottom, 1 top
    let aspect = inner_w / inner_h;
    let ndc = vec2<f32>((ux - 0.5) * 2.0, (uy - 0.5) * 2.0);

    // True 3D perspective pinhole camera looking into deep virtual optical void (z in [-0.030..-0.210 m])
    let ro = vec3<f32>(0.007, 0.029, 0.212);
    let rd = normalize(vec3<f32>(ndc.x * 0.252 * aspect, ndc.y * 0.252, -1.0));

    let c_crimson = vec3<f32>(1.00, 0.11, 0.078);
    let c_vermilion = vec3<f32>(1.00, 0.22, 0.09);
    let c_ice = vec3<f32>(0.86, 0.93, 1.00);

    // Dark obsidian void backdrop with ultra-subtle radial chamber depth
    let bg_vign = 1.0 - 0.55 * length(vec2<f32>(ndc.x * 0.45, ndc.y * 0.72));
    var col = vec3<f32>(0.003, 0.002, 0.004) * max(bg_vign, 0.25);

    let y_floor = -0.025;
    let y_max_span = 0.076; // y_top <= 0.051 -> projects strictly <= PLOT_HEADROOM_CAP even on z_front!
    let x_half = 0.168;
    let band_w = (x_half * 2.0) / f32(N_BANDS);
    let z_front = -0.030;
    let z_back = -0.206;
    let row_d = (z_front - z_back) / f32(N_ROWS);

    // Faintly reflective dark obsidian floor plane + orthogonal X/Z seam grid
    if (rd.y < -0.002) {
        let tf = (y_floor - ro.y) / rd.y;
        if (tf > 0.05 && tf < 1.6) {
            let fp = ro + rd * tf;
            if (abs(fp.x) <= x_half + 0.06 && fp.z <= z_front + 0.05 && fp.z >= z_back - 0.06) {
                let dist_fade = exp(-max(tf - 0.22, 0.0) * 3.1);
                let gx = abs(fract((fp.x + x_half) / band_w + 0.5) - 0.5) * band_w;
                let gz = abs(fract((z_front - fp.z) / row_d + 0.5) - 0.5) * row_d;
                let seam = max(1.0 - smoothstep(0.0002, 0.0011, gx), 1.0 - smoothstep(0.0003, 0.0014, gz));
                col += vec3<f32>(0.040, 0.012, 0.014) * seam * dist_fade * (0.45 + 0.55 * bass_e);

                // Floor mirror reflection hint beneath active columns
                let bi_f = clamp(i32(floor((fp.x + x_half) / band_w)), 0, N_BANDS - 1);
                let fe = clamp(safe_fin(band_buf[bi_f].x), 0.0, 1.0);
                let fx_c = -x_half + (f32(bi_f) + 0.5) * band_w;
                let rf_d = abs(fp.x - fx_c) / max(band_w * 0.42, 0.002);
                col += c_crimson * exp(-rf_d * rf_d * 1.8) * fe * dist_fade * 0.095 * halo_gain;
            }
        }
    }

    // Dynamic 3D linear vector light rails shooting along orthogonal X and Z floor grid seams on bass transients
    let rail_sig = max(bass_e, fast_tr);
    let rail_energy = (1.25 * rail_sig) * smoothstep(0.002, 0.025, rail_sig) * rail_pulse;
    for (var rz: i32 = 0; rz <= N_ROWS; rz = rz + 1) {
        let z_line = z_front - f32(rz) * row_d;
        let d_seg = ray_to_segment_3d(ro, rd, vec3<f32>(-x_half, y_floor + 0.0004, z_line), vec3<f32>(x_half, y_floor + 0.0004, z_line));
        let wave_x = 0.5 + 0.5 * sin(t_sec * 5.2 + f32(rz) * 1.4);
        let core_r = exp(-d_seg.x * d_seg.x * 1650000.0);
        let glow_r = exp(-d_seg.x * 140.0) * 0.16 * halo_gain;
        let fade_z = exp(-max(d_seg.y - 0.25, 0.0) * 2.2);
        col += c_vermilion * (core_r * (0.95 + 0.65 * wave_x) + glow_r) * rail_energy * fade_z * 0.55;
    }
    for (var rx: i32 = 0; rx <= N_BANDS; rx = rx + 2) {
        let x_line = -x_half + f32(rx) * band_w;
        let d_seg = ray_to_segment_3d(ro, rd, vec3<f32>(x_line, y_floor + 0.0004, z_front), vec3<f32>(x_line, y_floor + 0.0004, z_back));
        let core_z = exp(-d_seg.x * d_seg.x * 1950000.0);
        let glow_z = exp(-d_seg.x * 155.0) * 0.14 * halo_gain;
        let pulse_b = clamp(safe_fin(band_buf[min(rx, N_BANDS - 1)].x), 0.15, 1.0);
        let fade_z = exp(-max(d_seg.y - 0.25, 0.0) * 2.1);
        col += c_crimson * (core_z * 0.85 + glow_z) * rail_energy * pulse_b * fade_z * 0.48;
    }

    // Back-to-front 3D volumetric point-cloud traversal (4 Z-depth rows x 5 internal Z-slices = 20 perspective depth planes!)
    let total_z_slices = N_ROWS * SUB_XZ;
    let pitch_y = 0.0068 / mix(0.82, 1.18, clamp((density - 0.35) / 1.30, 0.0, 1.0));
    let n_y_max = i32(floor(y_max_span / pitch_y));
    let dot_r_base = 0.00050 * mix(0.88, 1.12, clamp((density - 0.35) / 1.30, 0.0, 1.0));

    for (var si: i32 = total_z_slices - 1; si >= 0; si = si - 1) {
        let row_idx = si / SUB_XZ;
        let sub_z = si - row_idx * SUB_XZ;
        let z_row_center = z_front - (f32(row_idx) + 0.5) * row_d;
        let block_d = row_d * 0.62;
        let z_led = z_row_center + (f32(sub_z) / f32(SUB_XZ - 1) - 0.5) * block_d;

        let t_plane = (z_led - ro.z) / rd.z;
        if (t_plane <= 0.05) { continue; }
        let hit_p = ro + rd * t_plane;
        if (abs(hit_p.x) > x_half + band_w * 0.5 || hit_p.y < y_floor - 0.008 || hit_p.y > y_floor + y_max_span + 0.024) {
            continue;
        }

        let f_bi = (hit_p.x + x_half) / band_w;
        let bi = i32(floor(f_bi));
        if (bi < 0 || bi >= N_BANDS) { continue; }

        let st = band_buf[bi];
        let ax = band_buf[64 + bi];
        let hist = band_buf[32 + bi];
        // Slight receding Z-strata offset gives vivid 3D volumetric mountain depth
        var row_lvl = clamp(safe_fin(st.x), 0.0, 1.0);
        if (row_idx == 1) { row_lvl = clamp(safe_fin(hist.x) * 0.94 + row_lvl * 0.12, 0.0, 1.0); }
        else if (row_idx == 2) { row_lvl = clamp(safe_fin(hist.y) * 0.88 + row_lvl * 0.16, 0.0, 1.0); }
        else if (row_idx == 3) { row_lvl = clamp(safe_fin(hist.z) * 0.80 + row_lvl * 0.22, 0.0, 1.0); }
        let peak_lvl = clamp(safe_fin(st.y), row_lvl, 1.0);
        let tr_burst = clamp(safe_fin(ax.w), 0.0, 1.0);

        let block_w = band_w * 0.64;
        let x_ctr = -x_half + (f32(bi) + 0.5) * band_w;
        let pitch_x = block_w / f32(SUB_XZ - 1);
        let lx_f = (hit_p.x - (x_ctr - block_w * 0.5)) / max(pitch_x, 1.0e-5);
        let lx = clamp(i32(round(lx_f)), 0, SUB_XZ - 1);
        let p_x = (x_ctr - block_w * 0.5) + f32(lx) * pitch_x;

        let active_h = max(row_lvl, 0.06) * y_max_span;
        let top_ny = clamp(i32(floor(active_h / pitch_y)), 1, n_y_max);
        let ly_f = (hit_p.y - y_floor) / pitch_y;
        let ly = i32(round(ly_f));

        let depth_atten = exp(-f32(row_idx) * 0.26);
        let front_face_boost = select(1.0, 1.24, sub_z == 0);
        let is_ice_band = (bi == 3 || bi == 9 || bi == 13) && (tr_burst > 0.25 || row_idx == 0);
        let base_tint = select(c_crimson, c_ice, is_ice_band);

        // Main tower micro-LED pinpoint (exact 3D ray-to-point perpendicular distance d_perp)
        if (ly >= 0 && ly <= n_y_max) {
            let p_y = y_floor + f32(ly) * pitch_y;
            let p_led = vec3<f32>(p_x, p_y, z_led);
            let d_perp = length(cross(p_led - ro, rd));

            let is_lit = ly <= top_ny;
            if (is_lit) {
                let h_frac = f32(ly) / max(f32(top_ny), 1.0);
                let dot_col = mix(base_tint, c_ice, smoothstep(0.80, 1.0, h_frac) * (0.28 + 0.45 * tr_burst));
                let core = exp(-d_perp * d_perp / (dot_r_base * dot_r_base * 0.55));
                let halo = exp(-d_perp * 680.0) * 0.036 * halo_gain;
                let mie = (1.0 / (1.0 + d_perp * d_perp * 95000.0)) * 0.008 * halo_gain;
                let energy = (1.25 + 1.15 * h_frac + 0.45 * tr_burst) * depth_atten * front_face_boost;
                // Partial epoxy-bead foreground occlusion prevents multi-slice white blowout
                col = col * (1.0 - 0.62 * core) + dot_col * (core * energy + halo * depth_atten + mie * depth_atten);
            } else if (ly <= top_ny + 4) {
                // Inverse-square ruby glint on adjacent unlit micro-LED epoxy domes above active tower
                let dist_3d = f32(ly - top_ny) * pitch_y;
                let glint = 1.0 / (1.0 + 18500.0 * dist_3d * dist_3d);
                let dome = exp(-d_perp * d_perp / (dot_r_base * dot_r_base * 0.48));
                col += c_crimson * dome * glint * 0.24 * depth_atten;
            }
        }

        // Detached floating zero-gravity 3D voxel peak-hold mini-cube above crest (front 2 rows)
        if (row_idx <= 1 && peak_lvl > 0.004 && peak_lvl > row_lvl + 0.025 && sub_z >= 1 && sub_z <= 3 && lx >= 1 && lx <= 3) {
            let hover = sin(t_sec * 3.1 + f32(bi) * 0.9) * 0.0014;
            let pk_y = min(y_floor + peak_lvl * y_max_span + 0.006 + hover, y_floor + y_max_span + 0.008);
            for (var py_i: i32 = 0; py_i <= 1; py_i = py_i + 1) {
                let cp = vec3<f32>(p_x, pk_y + f32(py_i) * pitch_y * 0.58, z_led);
                let dp = length(cross(cp - ro, rd));
                let c_core = exp(-dp * dp / (dot_r_base * dot_r_base * 0.55));
                let c_halo = exp(-dp * 650.0) * 0.048 * halo_gain;
                let cube_tint = mix(c_vermilion, c_ice, 0.35 + 0.35 * f32(py_i));
                col = col * (1.0 - 0.58 * c_core) + cube_tint * (c_core * 1.95 + c_halo) * depth_atten;
            }
        }

        // Hair-thin vertical carbon suspension filament glint behind each center column
        if (sub_z == 2 && lx == 2) {
            let d_fil = ray_to_segment_3d(ro, rd, vec3<f32>(x_ctr, y_floor, z_row_center), vec3<f32>(x_ctr, y_floor + y_max_span + 0.012, z_row_center));
            let fil_m = exp(-d_fil.x * d_fil.x * 5500000.0);
            let fil_y = ro.y + rd.y * d_fil.y;
            let dist_lit = max(fil_y - (y_floor + active_h), 0.0);
            let fil_glint = 1.0 / (1.0 + 9500.0 * dist_lit * dist_lit);
            col += mix(vec3<f32>(0.09, 0.07, 0.08), c_crimson * 0.72, fil_glint) * fil_m * depth_atten * 0.60;
        }
    }

    // Ghost Reference 3D laser datum curve when Ctrl+R is active
    if (ghost_on) {
        let bin_g = clamp(i32(floor(ux * f32(N_BANDS))), 0, N_BANDS - 1);
        let ref_y = clamp(safe_fin(band_buf[bin_g].w), 0.0, 0.96) * PLOT_HEADROOM_CAP;
        let d_ref = abs(uy - ref_y);
        col += vec3<f32>(0.88, 0.96, 1.00) * exp(-d_ref * 135.0) * 0.56;
    }

    // Incandescent core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.97, 0.98, 1.00) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
