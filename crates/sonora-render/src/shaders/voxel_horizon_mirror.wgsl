// Wave 21: Bi-Symmetric Mirrored Horizon Void & Dual Red Laser Datum (1536x512 Rgba16Float)
// True 3D perspective mirrored upper & lower rectangular point-cloud monoliths (20 bands x 4 Z-layers)
// expanding symmetrically from a vermilion dual-laser datum plane (y_center = 0.46).

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const N_BANDS: i32 = 20;
const N_ROWS: i32 = 4;
const SUB_XZ: i32 = 4;

struct Wave21Uniform {
    params_a: vec4<f32>, // [datum_laser, filament_glint, spectral_span, ghost_active]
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

    let laser_gain = clamp(safe_fin(u_w21.params_a.x), 0.30, 1.85);
    let fil_gain = clamp(safe_fin(u_w21.params_a.y), 0.15, 1.80);
    let span_ctrl = clamp(safe_fin(u_w21.params_a.z), 0.50, 1.40);
    let ghost_on = safe_fin(u_w21.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w21.params_b.x);
    let fast_tr = clamp(safe_fin(u_w21.params_b.z), 0.0, 1.0);

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h;
    let aspect = inner_w / inner_h;
    let ndc = vec2<f32>((ux - 0.5) * 2.0, (uy - 0.5) * 2.0);

    // Center camera horizon slightly above midpoint so y_center = 0.46 keeps +/- excursions inside 0.08..0.84
    let ro = vec3<f32>(0.006, 0.005, 0.214);
    let rd = normalize(vec3<f32>(ndc.x * 0.248 * aspect, ndc.y * 0.248, -1.0));

    let c_laser = vec3<f32>(1.00, 0.133, 0.078);
    let c_crimson_amber = vec3<f32>(1.00, 0.290, 0.095);
    let c_ruby = vec3<f32>(0.910, 0.063, 0.110);
    let c_ice = vec3<f32>(0.80, 0.92, 1.00);
    let c_cobalt = vec3<f32>(0.16, 0.44, 1.00);

    var col = vec3<f32>(0.002, 0.002, 0.004);

    let x_half = 0.172;
    let band_w = (x_half * 2.0) / f32(N_BANDS);
    let z_front = -0.032;
    let z_back = -0.204;
    let row_d = (z_front - z_back) / f32(N_ROWS);
    let y_datum = 0.000;
    let gap_half = 0.0038;
    let y_half_max = 0.041; // projects cleanly inside uy in [0.08..0.84]

    // Dual-laser horizontal 3D datum plane (front & rear laser rails + cross ties)
    let d_lf = ray_to_segment_3d(ro, rd, vec3<f32>(-x_half - 0.015, y_datum, z_front + 0.004), vec3<f32>(x_half + 0.015, y_datum, z_front + 0.004)).x;
    let d_lr = ray_to_segment_3d(ro, rd, vec3<f32>(-x_half - 0.015, y_datum, z_back - 0.004), vec3<f32>(x_half + 0.015, y_datum, z_back - 0.004)).x;
    let laser_f = (exp(-d_lf * d_lf * 4200000.0) * 1.95 + exp(-d_lf * 280.0) * 0.13) * laser_gain;
    let laser_r = (exp(-d_lr * d_lr * 3600000.0) * 1.05 + exp(-d_lr * 240.0) * 0.09) * laser_gain;
    col += c_laser * (laser_f + laser_r);

    // Cross datum laser ties & diagonal tension micro-wires spanning left/right clamps
    for (var rx: i32 = 0; rx <= N_BANDS; rx = rx + 4) {
        let xl = -x_half + f32(rx) * band_w;
        let d_tie = ray_to_segment_3d(ro, rd, vec3<f32>(xl, y_datum, z_front), vec3<f32>(xl, y_datum, z_back)).x;
        col += c_laser * (exp(-d_tie * d_tie * 4800000.0) * 0.55 + exp(-d_tie * 280.0) * 0.05) * laser_gain;
    }
    let d_diag_a = ray_to_segment_3d(ro, rd, vec3<f32>(-x_half, y_datum - 0.014, z_front), vec3<f32>(x_half, y_datum + 0.014, z_back)).x;
    let d_diag_b = ray_to_segment_3d(ro, rd, vec3<f32>(-x_half, y_datum + 0.014, z_front), vec3<f32>(x_half, y_datum - 0.014, z_back)).x;
    col += c_crimson_amber * (exp(-d_diag_a * d_diag_a * 6500000.0) + exp(-d_diag_b * d_diag_b * 6500000.0)) * 0.34 * fil_gain;

    // Back-to-front 3D mirrored upper & lower point-cloud monoliths (20 bands x 4 Z-layers x 4 slices)
    let total_slices = N_ROWS * SUB_XZ;
    let pitch_y = 0.0052;
    let n_y_max = i32(floor(y_half_max / pitch_y));
    let dot_r = 0.00048;

    for (var si: i32 = total_slices - 1; si >= 0; si = si - 1) {
        let row_idx = si / SUB_XZ;
        let sub_z = si - row_idx * SUB_XZ;
        let z_ctr = z_front - (f32(row_idx) + 0.5) * row_d;
        let blk_d = row_d * 0.56;
        let z_led = z_ctr + (f32(sub_z) / f32(SUB_XZ - 1) - 0.5) * blk_d;

        let t_p = (z_led - ro.z) / rd.z;
        if (t_p <= 0.05) { continue; }
        let hit_p = ro + rd * t_p;
        if (abs(hit_p.x) > x_half + band_w * 0.5 || abs(hit_p.y - y_datum) > y_half_max + 0.016) {
            continue;
        }

        let bi = i32(floor((hit_p.x + x_half) / band_w));
        if (bi < 0 || bi >= N_BANDS) { continue; }
        let u_band = (f32(bi) + 0.5) / f32(N_BANDS);

        let st = band_buf[bi];
        let hist = band_buf[32 + bi];
        var lvl = clamp(safe_fin(st.x), 0.0, 1.0);
        if (row_idx == 1) { lvl = clamp(safe_fin(hist.x) * 0.90 + lvl * 0.16, 0.0, 1.0); }
        else if (row_idx == 2) { lvl = clamp(safe_fin(hist.y) * 0.84 + lvl * 0.22, 0.0, 1.0); }
        else if (row_idx == 3) { lvl = clamp(safe_fin(hist.z) * 0.78 + lvl * 0.26, 0.0, 1.0); }

        let active_h = clamp(lvl * span_ctrl, 0.06, 1.0) * y_half_max;
        let top_ny = clamp(i32(floor(active_h / pitch_y)), 1, n_y_max);

        // Spectral hue gradient left -> center -> right: crimson-amber -> ruby -> electric cobalt / ice-white
        let grad_t = clamp(u_band * span_ctrl, 0.0, 1.0);
        let spec_col = select(
            mix(c_crimson_amber, c_ruby, grad_t * 2.0),
            mix(c_ruby, mix(c_cobalt, c_ice, smoothstep(0.76, 1.0, grad_t) * 0.72), smoothstep(0.46, 0.78, grad_t)),
            grad_t >= 0.46,
        );

        let blk_w = band_w * 0.62;
        let x_ctr = -x_half + (f32(bi) + 0.5) * band_w;
        let pitch_x = blk_w / f32(SUB_XZ - 1);
        let lx = clamp(i32(round((hit_p.x - (x_ctr - blk_w * 0.5)) / max(pitch_x, 1.0e-5))), 0, SUB_XZ - 1);
        let p_x = (x_ctr - blk_w * 0.5) + f32(lx) * pitch_x;

        let dy_abs = abs(hit_p.y - y_datum) - gap_half;
        let sign_y = select(-1.0, 1.0, hit_p.y >= y_datum);
        let depth_atten = exp(-f32(row_idx) * 0.22);
        let is_lower = sign_y < 0.0;
        let mirror_dim = select(1.0, 0.86, is_lower);

        if (dy_abs >= -pitch_y * 0.5) {
            let ly = i32(round(dy_abs / pitch_y));
            if (ly >= 0 && ly <= n_y_max) {
                let p_y = y_datum + sign_y * (gap_half + f32(ly) * pitch_y);
                let p_led = vec3<f32>(p_x, p_y, z_led);
                let d_perp = length(cross(p_led - ro, rd));

                if (ly <= top_ny) {
                    let hf = f32(ly) / max(f32(top_ny), 1.0);
                    let hot_core = mix(spec_col, vec3<f32>(1.0, 0.94, 0.88), (1.0 - grad_t) * (1.0 - hf) * 0.28);
                    let core = exp(-d_perp * d_perp / (dot_r * dot_r * 0.55));
                    let halo = exp(-d_perp * 680.0) * 0.036;
                    let mie = (1.0 / (1.0 + d_perp * d_perp * 95000.0)) * 0.008;
                    let energy = (1.28 + 0.95 * (1.0 - hf * 0.3) + 0.40 * fast_tr) * depth_atten * mirror_dim;
                    col = col * (1.0 - 0.62 * core) + hot_core * (core * energy + halo * depth_atten + mie * depth_atten);
                } else if (ly <= top_ny + 2) {
                    let d_lit = f32(ly - top_ny) * pitch_y;
                    let glint = 1.0 / (1.0 + 19000.0 * d_lit * d_lit);
                    col += spec_col * exp(-d_perp * d_perp / (dot_r * dot_r * 0.46)) * glint * 0.22 * depth_atten;
                }
            }
        }

        // Hair-thin vertical suspension filament across center laser gap
        if (sub_z == 1 && lx == 1) {
            let d_fil = ray_to_segment_3d(ro, rd, vec3<f32>(x_ctr, -y_half_max - gap_half, z_ctr), vec3<f32>(x_ctr, y_half_max + gap_half, z_ctr));
            let fy = ro.y + rd.y * d_fil.y;
            let gap_glint = 1.0 / (1.0 + 12000.0 * fy * fy);
            let fil_m = exp(-d_fil.x * d_fil.x * 6800000.0);
            col += mix(spec_col * 0.22, c_laser * 0.95, gap_glint) * fil_m * depth_atten * fil_gain * 0.65;
        }
    }

    // Subtle shimmer along horizon datum center plane (still & dim at silence)
    let h_gate = smoothstep(0.002, 0.025, safe_fin(u_audio.spectral_energy.x) + safe_fin(u_audio.ballistics.x));
    let pulse_h = 0.75 + 0.25 * sin(t_sec * 4.5 + ux * 18.0) * h_gate;
    col += c_laser * exp(-abs(uy - 0.46) * 180.0) * (0.04 + 0.12 * h_gate) * laser_gain * pulse_h;

    // Ghost Reference mirrored overlay when Ctrl+R active
    if (ghost_on) {
        let bg = clamp(i32(floor(ux * f32(N_BANDS))), 0, N_BANDS - 1);
        let ref_span = clamp(safe_fin(band_buf[bg].w), 0.08, 0.92) * 0.36;
        let d_up = abs(uy - (0.46 + ref_span));
        let d_dn = abs(uy - (0.46 - ref_span));
        col += c_ice * (exp(-d_up * 135.0) + exp(-d_dn * 135.0) * 0.75) * 0.56;
    }

    // Incandescent core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.97, 0.98, 1.00) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
