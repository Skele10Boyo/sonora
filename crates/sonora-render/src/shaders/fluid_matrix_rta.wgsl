// Wave 20: Microfluidic Magnetic Ferrofluid Droplet Matrix RTA (1536x512 Rgba16Float)
// 24 vertical electromagnet columns driving glossy obsidian ferrofluid inside a warm edge-lit
// 2400K..4200K alabaster-amber glass suspension cell with smin_cubic coalescence & satellite droplets.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const NUM_COLS: i32 = 24;

struct Wave20Uniform {
    params_a: vec4<f32>, // [surface_tension, magnetic_pinch, cell_kelvin, ghost_active]
    params_b: vec4<f32>, // [time_sec, dt_sec, fast_transient, hf_tremor]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w20: Wave20Uniform;
@group(1) @binding(2) var<storage, read> band_buf: array<vec4<f32>>;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn smin_cubic(a: f32, b: f32, k: f32) -> f32 {
    let kk = max(k, 1.0e-4);
    let h = max(kk - abs(a - b), 0.0) / kk;
    return min(a, b) - h * h * h * kk * (1.0 / 6.0);
}

fn kelvin_backlight_rgb(kelvin: f32) -> vec3<f32> {
    let t = clamp((kelvin - 2400.0) / 1800.0, 0.0, 1.0);
    let c_2400 = vec3<f32>(1.00, 0.44, 0.12);
    let c_2700 = vec3<f32>(1.00, 0.62, 0.28);
    let c_4200 = vec3<f32>(1.00, 0.88, 0.72);
    if (t < 0.28) {
        return mix(c_2400, c_2700, t / 0.28);
    }
    return mix(c_2700, c_4200, (t - 0.28) / 0.72);
}

fn eval_column_sdf(p: vec2<f32>, col_idx: i32, col_w: f32, tension: f32, pinch: f32, t_sec: f32) -> f32 {
    let ci = clamp(col_idx, 0, NUM_COLS - 1);
    let st = band_buf[ci];
    let ax = band_buf[64 + ci];
    let level = clamp(safe_fin(st.x), 0.0, 1.0) * PLOT_HEADROOM_CAP;
    let sat_y = clamp(safe_fin(st.y), 0.0, 1.0) * PLOT_HEADROOM_CAP;
    let vel = safe_fin(st.z);
    let wobble_ph = safe_fin(ax.y);

    let lvl_gate = smoothstep(0.002, 0.025, level);
    let sat_gate = smoothstep(0.002, 0.025, sat_y);
    if (lvl_gate <= 0.001 && sat_gate <= 0.001) {
        return 10.0;
    }

    let cx = (f32(ci) + 0.5) * col_w;
    let r_base = col_w * 0.36;
    var d = 10.0;
    let k_blend = mix(0.020, 0.052, tension) * (1.0 - 0.22 * clamp(abs(vel) * 0.45, 0.0, 1.0));

    if (lvl_gate > 0.001) {
        // Lower meniscus pool reservoir seated softly along floor
        d = length(vec2<f32>((p.x - cx) * 0.88, (p.y - 0.016) * 1.38)) - r_base * 1.24 * lvl_gate;

        // Continuous tapered magnetic ferrofluid column core (zero wobble & zero height at silence)
        let col_h = max(level - 0.010, 0.001);
        let t_h = clamp((p.y - 0.016) / col_h, 0.0, 1.0);
        let sway_x = 0.0024 * sin(t_sec * 2.9 + f32(ci) * 0.85 + t_h * 5.2) * (0.20 + t_h) * lvl_gate;
        let q_y = clamp(p.y, 0.016, max(level, 0.016));
        let coil_wave = sin(t_h * 3.14159265 * 4.0 - t_sec * 2.4 + wobble_ph * 0.5) * lvl_gate;
        let neck_amp = mix(0.18, 0.10, tension) * (0.65 + 0.35 * clamp(abs(vel) * 0.5, 0.0, 1.0));
        let taper = mix(1.06, 0.70, t_h * t_h);
        let head_bulb = 0.14 * exp(-pow((t_h - 0.96) * 9.0, 2.0));
        let r_col = r_base * (taper + head_bulb) * (1.0 + neck_amp * coil_wave) * lvl_gate;
        let col_d = length(p - vec2<f32>(cx + sway_x, q_y)) - r_col;
        d = smin_cubic(d, col_d, k_blend);

        // Subtle secondary surface-tension sub-bulges smoothly merged into the main column
        let n_lobes = 5;
        for (var li: i32 = 0; li < n_lobes; li = li + 1) {
            let lf = (f32(li) + 0.5) / f32(n_lobes);
            let ly = 0.024 + lf * max(level - 0.032, 0.016);
            let r_lobe = r_base * mix(1.02, 0.68, lf * lf) * (0.94 + 0.10 * tension);
            let dx_wob = 0.0020 * sin(t_sec * 3.3 + f32(ci) * 0.7 + lf * 4.2) * (0.25 + lf) * lvl_gate;
            let lobe_d = length(p - vec2<f32>(cx + dx_wob, ly)) - r_lobe * lvl_gate;
            d = smin_cubic(d, lobe_d, k_blend * 0.85);
        }
    }

    // Zero-gravity peak-hold satellite droplet (only exists when peak > 0.002)
    if (sat_gate > 0.001) {
        let gap = max(sat_y - level, 0.0);
        let r_sat = r_base * mix(0.58, 0.44, pinch) * (0.94 + 0.07 * sin(t_sec * 5.2 + f32(ci) * 1.7) * sat_gate) * sat_gate;
        let sy_wob = sat_y + 0.005 * sin(t_sec * 4.1 + f32(ci) * 1.3) * smoothstep(0.015, 0.08, gap) * sat_gate;
        let sx_wob = cx + 0.0035 * cos(t_sec * 3.7 + f32(ci) * 2.1) * smoothstep(0.015, 0.08, gap) * sat_gate;
        let sat_ell = vec2<f32>((p.x - sx_wob) * (1.0 - 0.07 * sin(t_sec * 6.0 + f32(ci)) * sat_gate),
                                (p.y - sy_wob) * (1.0 + 0.07 * sin(t_sec * 6.0 + f32(ci)) * sat_gate));
        let sat_d = length(sat_ell) - r_sat;
        let sat_k = k_blend * mix(0.85, 0.24, smoothstep(0.012, 0.060, gap) * pinch);
        d = smin_cubic(d, sat_d, sat_k);
    }
    return d;
}

fn eval_cell_sdf(p: vec2<f32>, col_w: f32, tension: f32, pinch: f32, t_sec: f32) -> f32 {
    let center_c = i32(floor(p.x / col_w));
    var d = 10.0;
    for (var off: i32 = -1; off <= 1; off = off + 1) {
        let ci = center_c + off;
        if (ci >= 0 && ci < NUM_COLS) {
            let dc = eval_column_sdf(p, ci, col_w, tension, pinch, t_sec);
            d = smin_cubic(d, dc, 0.012 * tension + 0.002);
        }
    }
    return d;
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

    let tension = clamp(safe_fin(u_w20.params_a.x), 0.15, 1.0);
    let pinch = clamp(safe_fin(u_w20.params_a.y), 0.15, 1.0);
    let kelvin = clamp(safe_fin(u_w20.params_a.z), 2400.0, 4200.0);
    let ghost_on = safe_fin(u_w20.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w20.params_b.x);
    let trans_e = clamp(safe_fin(u_w20.params_b.z), 0.0, 1.0);

    // Outer recessed dark borosilicate rim outside safe bezel margin
    let in_safe = px >= x0 && px <= x1 && py >= y0 && py <= y1;
    let bg_tint = kelvin_backlight_rgb(kelvin);
    if (!in_safe) {
        let edge_glow = bg_tint * 0.06;
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(edge_glow, 1.0));
        return;
    }

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h; // 0 bottom, 1 top
    let aspect = inner_w / inner_h;
    let p = vec2<f32>(ux * aspect, uy);
    let col_w = aspect / f32(NUM_COLS);

    // Warm edge-lit alabaster-amber glass suspension cell backlight with meniscus caustics
    let col_here = clamp(i32(floor(ux * f32(NUM_COLS))), 0, NUM_COLS - 1);
    let band_e = clamp(safe_fin(band_buf[col_here].x), 0.0, 1.0) * PLOT_HEADROOM_CAP;
    let sig_gate = smoothstep(0.002, 0.025, max(trans_e, safe_fin(u_audio.spectral_energy.x) + band_e));
    let radial_v = length(vec2<f32>((ux - 0.5) * 1.15, (uy - 0.42) * 1.35));
    let edge_lift = smoothstep(0.65, 0.98, abs(ux - 0.5) * 2.0) * 0.18;
    let caustic_wave = 0.045 * sin(ux * 38.0 + t_sec * 1.8) * cos(uy * 16.0 - t_sec * 1.1) * sig_gate;
    let cell_lum = (0.58 - 0.24 * radial_v + edge_lift + caustic_wave * (0.4 + trans_e)) * (0.94 + 0.06 * sin(uy * 3.14159265));
    var col = bg_tint * max(cell_lum, 0.18);

    // Signal-excited etched-glass graticule strictly inside uy in [0.08 .. PLOT_HEADROOM_CAP]
    if (uy >= 0.08 && uy <= PLOT_HEADROOM_CAP) {
        let h_line = abs(fract(uy * 5.0) - 0.5) < 0.009;
        let v_line = abs(fract(ux * 24.0) - 0.5) < 0.010;
        if (h_line || v_line) {
            let near_e = exp(-abs(uy - band_e) * 6.0) * (0.3 + 0.7 * band_e);
            col = mix(col, col * (0.80 - 0.16 * near_e), 0.45);
        }
    }

    // Evaluate ferrofluid SDF & analytical/FD pseudo-normal
    let eps = 0.0028;
    let d = eval_cell_sdf(p, col_w, tension, pinch, t_sec);

    // Ghost Reference translucent amber meniscus rings behind ferrofluid columns
    if (ghost_on) {
        let ref_y = clamp(safe_fin(band_buf[col_here].w), 0.0, 1.0) * PLOT_HEADROOM_CAP;
        let cx = (f32(col_here) + 0.5) * col_w;
        let q_ring = vec2<f32>((p.x - cx) / (col_w * 0.45), (p.y - ref_y) / (col_w * 0.22));
        let r_norm = length(q_ring);
        let behind_fluid = smoothstep(-0.001, 0.005, d);
        let trough = exp(-pow((r_norm - 1.04) * 7.5, 2.0)) * behind_fluid;
        let caustic = exp(-pow((r_norm - 0.90) * 9.0, 2.0)) * behind_fluid;
        let fill_tint = (1.0 - smoothstep(0.75, 1.0, r_norm)) * behind_fluid;
        col = mix(col, col * 0.42, trough * 0.72);
        col = mix(col, col * 0.78 + vec3<f32>(0.42, 0.20, 0.04), fill_tint * 0.30);
        col += vec3<f32>(1.25, 0.72, 0.20) * caustic * 0.65;
    }

    // Subtle exterior amber meniscus refraction halo hugging the fluid boundary
    let meniscus = exp(-max(d, 0.0) * 95.0);
    col = mix(col, bg_tint * 1.48 + vec3<f32>(0.20, 0.08, 0.01), meniscus * 0.48 * smoothstep(-0.002, 0.001, d));

    // Glossy jet-black magnetic ferrofluid body with sharp rim highlights & amber Fresnel scattering
    if (d < 0.003) {
        let gx = (eval_cell_sdf(p + vec2<f32>(eps, 0.0), col_w, tension, pinch, t_sec)
                - eval_cell_sdf(p - vec2<f32>(eps, 0.0), col_w, tension, pinch, t_sec)) / (2.0 * eps);
        let gy = (eval_cell_sdf(p + vec2<f32>(0.0, eps), col_w, tension, pinch, t_sec)
                - eval_cell_sdf(p - vec2<f32>(0.0, eps), col_w, tension, pinch, t_sec)) / (2.0 * eps);

        let edge_depth = clamp(-d / (col_w * 0.28), 0.0, 1.0);
        let xy_len = max(length(vec2<f32>(gx, gy)), 1.0e-4);
        let rim_tilt = sqrt(max(1.0 - edge_depth * edge_depth, 0.0));
        let n_xy = (vec2<f32>(gx, gy) / xy_len) * rim_tilt;
        let nz = sqrt(max(1.0 - dot(n_xy, n_xy), 0.02));
        let n_fluid = normalize(vec3<f32>(n_xy, nz));

        let v_dir = vec3<f32>(0.0, 0.0, 1.0);
        let l_key = normalize(vec3<f32>(0.48, 0.68, 0.56));
        let l_rim = normalize(vec3<f32>(-0.74, 0.36, 0.56));
        let h_key = normalize(v_dir + l_key);
        let h_rim = normalize(v_dir + l_rim);

        let spec_k = pow(max(dot(n_fluid, h_key), 0.0), 110.0) * 2.40;
        let spec_r = pow(max(dot(n_fluid, h_rim), 0.0), 72.0) * 1.15;
        let fres = pow(1.0 - max(n_fluid.z, 0.0), 3.6);
        // Deep obsidian core absorbs 96% of backlight; warm amber edge scattering hugs silhouette
        let fluid_core = vec3<f32>(0.010, 0.009, 0.012);
        let fluid_col = fluid_core
            + bg_tint * fres * 0.92
            + vec3<f32>(1.00, 0.95, 0.88) * spec_k
            + bg_tint * spec_r;

        let alpha_m = 1.0 - smoothstep(-0.0022, 0.0022, d);
        col = mix(col, fluid_col, alpha_m);
    }

    // Incandescent HDR core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(1.00, 0.97, 0.92) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
