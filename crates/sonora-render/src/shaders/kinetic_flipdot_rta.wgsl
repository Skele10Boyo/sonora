// Wave 20: AlfaZeta Bistable 24k Gold & Vermilion Flip-Dot Console (1536x512 Rgba16Float)
// Strictly NON-EMISSIVE grazing-light mechanical 48x20 disc matrix illuminated purely by
// top-down 3400K inner-bezel light bar optics, split-axle pins, and cast micro-shadows.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const COLS: i32 = 48;
const ROWS: i32 = 20;

struct Wave20Uniform {
    params_a: vec4<f32>, // [graze_intensity, flip_velocity, gold_anisotropy, ghost_active]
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

fn disc_flip_angle(col_i: i32, row_i: i32, out_is_peak: ptr<function, bool>) -> f32 {
    let st = band_buf[clamp(col_i, 0, COLS - 1)];
    let ax = band_buf[64 + clamp(col_i, 0, COLS - 1)];
    let max_rows = f32(ROWS) * PLOT_HEADROOM_CAP;
    let active_row = clamp(safe_fin(st.x) * max_rows, 0.0, max_rows);
    let peak_row = i32(clamp(round(safe_fin(st.y) * max_rows), 0.0, f32(ROWS - 1)));
    let col_theta = clamp(safe_fin(st.z), 0.0, 3.14159265);
    let edge_sin = clamp(safe_fin(ax.x), 0.0, 1.0);

    if (row_i == peak_row && peak_row > 0) {
        *out_is_peak = true;
        return 3.14159265 * 0.99;
    }
    *out_is_peak = false;
    let rf = f32(row_i) + 0.5;
    if (rf <= active_row - 0.85) {
        return 3.14159265;
    }
    if (rf <= active_row + 0.35) {
        // Active frontier catches crisp 18 ms mid-flip axial cosine glint!
        let f_mix = clamp(active_row - f32(row_i), 0.0, 1.0);
        return mix(col_theta, 3.14159265 * f_mix, 0.52 + 0.28 * edge_sin);
    }
    return 0.0;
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

    let graze_i = clamp(safe_fin(u_w20.params_a.x), 0.35, 1.65);
    let gold_aniso = clamp(safe_fin(u_w20.params_a.z), 0.15, 1.0);
    let ghost_on = safe_fin(u_w20.params_a.w) > 0.5;

    // Deep ultra-matte anodized charcoal stator cavity outside bezel inset
    if (px < x0 || px > x1 || py < y0 || py > y1) {
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(vec3<f32>(0.012, 0.012, 0.014), 1.0));
        return;
    }

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h; // 0 bottom, 1 top

    let cx_f = ux * f32(COLS);
    let ry_f = uy * f32(ROWS);
    let col_i = clamp(i32(floor(cx_f)), 0, COLS - 1);
    let row_i = clamp(i32(floor(ry_f)), 0, ROWS - 1);

    let lx = (fract(cx_f) - 0.5) * 2.0; // [-1..1]
    let ly = (fract(ry_f) - 0.5) * 2.0; // [-1..1]

    // Top-down warm-white 3400K inner-bezel grazing light bar (zero self-emission!)
    let light_3400k = vec3<f32>(1.00, 0.85, 0.65);
    let vert_falloff = mix(0.62, 1.28, pow(uy, 0.72)) * graze_i;
    let horiz_spread = 0.88 + 0.12 * cos((ux - 0.5) * 3.14159265);
    let l_graze = normalize(vec3<f32>((0.5 - ux) * 0.18, 0.82, 0.54));
    let v_dir = vec3<f32>(0.0, 0.0, 1.0);
    let h_vec = normalize(l_graze + v_dir);

    // Machined dark matte charcoal stator socket baseplate
    let socket_r = length(vec2<f32>(lx, ly));
    let socket_groove = 1.0 - smoothstep(0.84, 0.94, socket_r);
    var col = vec3<f32>(0.024, 0.025, 0.028) * vert_falloff * horiz_spread;
    // Faint circular stator bezel lip catching grazing top light
    let rim_hit = exp(-pow((socket_r - 0.88) * 16.0, 2.0)) * clamp(ly * 0.7 + 0.4, 0.0, 1.0);
    col += light_3400k * rim_hit * 0.11 * vert_falloff;
    // Subtle corner mounting pin dimples
    let corner_d = length(abs(vec2<f32>(lx, ly)) - vec2<f32>(0.82, 0.82));
    col += vec3<f32>(0.018, 0.019, 0.021) * (1.0 - smoothstep(0.08, 0.16, corner_d)) * vert_falloff;
    // Deep recessed socket interior shadow
    col *= mix(1.0, 0.58, socket_groove);

    // Signal-excited machined horizontal divider hairlines strictly inside uy in [0.08..PLOT_HEADROOM_CAP]
    if (uy >= 0.08 && uy <= PLOT_HEADROOM_CAP && abs(fract(uy * 4.0) - 0.5) < 0.012 && socket_groove < 0.2) {
        let band_e = clamp(safe_fin(band_buf[col_i].x), 0.0, 1.0);
        col += light_3400k * (0.012 + 0.022 * band_e) * vert_falloff;
    }

    // Ghost Reference subtle socket ring highlight at reference row
    if (ghost_on) {
        let ref_row = i32(clamp(round(safe_fin(band_buf[col_i].w) * f32(ROWS) * PLOT_HEADROOM_CAP), 0.0, f32(ROWS - 1)));
        if (row_i == ref_row) {
            let ref_ring = exp(-pow((socket_r - 0.84) * 18.0, 2.0));
            col += vec3<f32>(0.95, 0.62, 0.22) * ref_ring * 0.28 * vert_falloff;
        }
    }

    // Soft downward micro-shadow cast from the disc row directly above (row_i + 1)
    var above_peak = false;
    let theta_above = select(0.0, disc_flip_angle(col_i, row_i + 1, &above_peak), row_i + 1 < ROWS);
    let above_tilt = abs(sin(theta_above));
    let shadow_lobe = length(vec2<f32>(lx * 1.05, (ly - 0.72) * 1.65));
    let shadow_amt = (1.0 - smoothstep(0.45, 1.05, shadow_lobe)) * (0.20 + 0.34 * above_tilt);
    col *= (1.0 - shadow_amt);

    // Current bistable disc geometry with axial cosine foreshortening & 0.4 mm split-axle pin
    var is_peak = false;
    let theta = disc_flip_angle(col_i, row_i, &is_peak);
    let cos_t = cos(theta);
    let sin_t = sin(theta);
    let foreshorten = max(abs(cos_t), 0.16);
    let disc_r = 0.78;
    let disc_ell = length(vec2<f32>(lx, ly / foreshorten));

    if (disc_ell <= disc_r) {
        let disc_edge = 1.0 - smoothstep(disc_r - 0.06, disc_r, disc_ell);
        let showing_front_face = cos_t < 0.0; // flipped ~PI -> active gold / vermilion face

        // Brushed concentric/radial lathe micro-grooves modulated by Gold Anisotropy
        let groove_n = sin(disc_ell * 46.0) * 0.08 * gold_aniso + cos(atan2(ly / foreshorten, lx) * 8.0) * 0.03 * gold_aniso;
        let tilt_sign = select(1.0, -1.0, showing_front_face);
        let n_disc = normalize(vec3<f32>(groove_n * 0.85, sin_t * tilt_sign * 0.92 + groove_n * 0.25, max(abs(cos_t), 0.18)));

        let ndl = max(dot(n_disc, l_graze), 0.0);
        let ndh = max(dot(n_disc, h_vec), 0.0);
        let aniso_exp = mix(22.0, 96.0, gold_aniso);
        let spec_glint = pow(ndh, aniso_exp);

        // 0.4 mm horizontal split-axle pin seam & side pivot notches across disc center
        let axle_pin = 1.0 - smoothstep(0.032, 0.070, abs(ly / foreshorten));
        let trunnion = smoothstep(0.62, 0.74, abs(lx)) * (1.0 - smoothstep(0.08, 0.16, abs(ly)));

        var disc_col = vec3<f32>(0.0);
        if (!showing_front_face) {
            // Ultra-matte stealth carbon black resting side (non-emissive)
            let carbon_albedo = vec3<f32>(0.020, 0.021, 0.024);
            disc_col = (carbon_albedo * (0.28 + 0.72 * ndl) + vec3<f32>(0.05) * pow(ndh, 14.0)) * light_3400k * vert_falloff;
            // Catch transient specular glint when rotating past vertical mid-flip!
            disc_col += light_3400k * vec3<f32>(0.92, 0.74, 0.36) * spec_glint * abs(sin_t) * 1.45 * vert_falloff;
        } else if (is_peak) {
            // Anodized Warm Vermilion (#ff5738 -> linear approx) peak-hold disc
            let verm_albedo = vec3<f32>(0.98, 0.098, 0.042);
            let diff = verm_albedo * (0.24 + 0.78 * ndl);
            let spec = mix(verm_albedo, vec3<f32>(1.0), 0.45) * spec_glint * 0.85;
            disc_col = (diff + spec) * light_3400k * vert_falloff;
        } else {
            // Brushed 24k specular gold active spectrum disc
            let gold_f0 = vec3<f32>(1.00, 0.74, 0.28);
            let lathe_var = 0.88 + 0.12 * sin(disc_ell * 52.0 + f32(col_i) * 0.7);
            let diff = gold_f0 * 0.40 * (0.22 + 0.85 * ndl) * lathe_var;
            let spec = gold_f0 * spec_glint * (1.20 + 0.90 * abs(sin_t)) * lathe_var;
            let rim_top = gold_f0 * smoothstep(0.45, 0.78, ly / foreshorten) * 0.24;
            disc_col = (diff + spec + rim_top) * light_3400k * vert_falloff;
        }

        // Dark hairline shadow along split-axle pin & steel trunnion gleam
        disc_col = mix(disc_col, vec3<f32>(0.015, 0.015, 0.017) * vert_falloff, axle_pin * 0.78);
        disc_col += light_3400k * vec3<f32>(0.42) * trunnion * vert_falloff;
        // Soft micro-shadow darkening top rim of disc beneath row above
        disc_col *= (1.0 - shadow_amt * 0.75);

        col = mix(col, disc_col, disc_edge);
    }

    // Strict zero-emission natural dynamic range clamp
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(3.2));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
