// Wave 20: 40 kHz Ultrasonic Phased-Array Acoustic Levitation Lattice (1536x512 Rgba16Float)
// 32 pearl & dichroic glass microspheres trapped in standing-wave acoustic pressure nodes,
// sliced by twin 488 nm cyan & 594 nm amber horizontal laser sheets with focused refraction caustics.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const SPHERES: i32 = 32;

struct Wave20Uniform {
    params_a: vec4<f32>, // [node_stiffness, laser_sheet_gain, standing_mist, ghost_active]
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
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(vec3<f32>(0.004, 0.007, 0.011), 1.0));
        return;
    }

    let laser_gain = clamp(safe_fin(u_w20.params_a.y), 0.35, 1.75);
    let mist_gain = clamp(safe_fin(u_w20.params_a.z), 0.10, 1.0);
    let ghost_on = safe_fin(u_w20.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w20.params_b.x);
    let hf_tremor = clamp(safe_fin(u_w20.params_b.w), 0.0, 1.0);

    let inner_w = max(x1 - x0, 1.0);
    let inner_h = max(y1 - y0, 1.0);
    let ux = (px - x0) / inner_w;
    let uy = (y1 - py) / inner_h; // 0 bottom, 1 top
    let aspect = inner_w / inner_h;
    let p = vec2<f32>(ux * aspect, uy);

    let c_cyan_488 = vec3<f32>(0.08, 0.88, 1.00);
    let c_amber_594 = vec3<f32>(1.00, 0.58, 0.12);

    // Anti-reflective Noir quartz optical chamber backdrop
    let chamber_grad = 1.0 - 0.35 * length(vec2<f32>((ux - 0.5) * 1.4, (uy - 0.45) * 1.6));
    var col = vec3<f32>(0.006, 0.010, 0.016) * max(chamber_grad, 0.4);

    // Signal-excited precision micrometer graticule strictly inside uy in [0.08..PLOT_HEADROOM_CAP]
    let bin_here = clamp(i32(floor(ux * f32(SPHERES))), 0, SPHERES - 1);
    let band_e = clamp(safe_fin(band_buf[bin_here].x), 0.0, 1.0) * PLOT_HEADROOM_CAP;
    if (uy >= 0.08 && uy <= PLOT_HEADROOM_CAP) {
        let h_g = abs(fract(uy * 4.0) - 0.5) < 0.008;
        let v_g = abs(fract(ux * 16.0) - 0.5) < 0.008;
        if (h_g || v_g) {
            let exc = exp(-abs(uy - band_e) * 5.2) * (0.25 + 0.75 * band_e);
            col += c_cyan_488 * mix(0.015, 0.09, exc);
        }
    }

    // 40 kHz standing-wave acoustic pressure node interference mist filaments (signal-gated)
    let sig_gate = smoothstep(0.002, 0.025, max(band_e, hf_tremor));
    let beam_env = exp(-pow((ux - 0.5) * 2.1, 4.0));
    let wave_40k = 0.5 + 0.5 * cos(uy * 38.0 * 3.14159265 + sin(ux * 12.0 + t_sec * 1.2) * 0.65 * sig_gate);
    let mist_n = 0.5 + 0.5 * sin(ux * 48.0 - t_sec * 1.6 * sig_gate) * cos(uy * 22.0 + t_sec * 0.9 * sig_gate);
    let mist_band = smoothstep(0.06, 0.80, uy) * (1.0 - smoothstep(PLOT_HEADROOM_CAP, 0.98, uy));
    col += mix(c_cyan_488, vec3<f32>(0.42, 0.65, 0.92), mist_n)
        * pow(wave_40k, 5.0) * beam_env * mist_band * mist_gain * (0.14 * band_e + 0.08 * hf_tremor) * sig_gate;

    // Twin ultra-thin horizontal laser light sheets (488 nm cyan primary + 594 nm amber peak plane)
    let y_cyan = 0.36 * PLOT_HEADROOM_CAP;
    let y_amber = 0.68 * PLOT_HEADROOM_CAP;
    let dy_c_sheet = abs(uy - y_cyan);
    let dy_a_sheet = abs(uy - y_amber);
    let sheet_c = (exp(-dy_c_sheet * 210.0) * 1.15 + exp(-dy_c_sheet * 28.0) * 0.11) * (0.85 + 0.25 * mist_n) * laser_gain;
    let sheet_a = (exp(-dy_a_sheet * 220.0) * 1.05 + exp(-dy_a_sheet * 30.0) * 0.10) * (0.85 + 0.25 * mist_n) * laser_gain;
    col += c_cyan_488 * sheet_c * (0.68 + 0.32 * beam_env);
    col += c_amber_594 * sheet_a * (0.68 + 0.32 * beam_env);

    // Ghost Reference curve trace across optical chamber when Ctrl+R active
    if (ghost_on) {
        let ref_y = clamp(safe_fin(band_buf[bin_here].w), 0.0, 1.0) * PLOT_HEADROOM_CAP;
        let d_ref = abs(uy - ref_y);
        col += vec3<f32>(1.00, 0.72, 0.30) * exp(-d_ref * 130.0) * 0.52;
    }

    // 32 levitating pearl & iridescent dichroic glass microspheres (check nearest +-1 neighbors)
    let col_w = aspect / f32(SPHERES);
    let center_s = i32(floor(p.x / col_w));
    for (var off: i32 = -1; off <= 1; off = off + 1) {
        let si = center_s + off;
        if (si < 0 || si >= SPHERES) { continue; }
        let st = band_buf[si];
        let ax = band_buf[64 + si];
        let raw_lvl = clamp(safe_fin(st.x), 0.0, 0.99);
        let raw_pk = clamp(safe_fin(st.y), 0.0, 0.99);
        let lvl_g = smoothstep(0.002, 0.025, raw_lvl);
        let level_y = raw_lvl * PLOT_HEADROOM_CAP;
        let peak_y = raw_pk * PLOT_HEADROOM_CAP;
        let tremor = sin(t_sec * 42.0 + f32(si) * 2.3) * (0.003 + 0.009 * hf_tremor * safe_fin(ax.w)) * lvl_g;
        let sy = clamp(level_y + tremor, 0.0, PLOT_HEADROOM_CAP);
        let sx = (f32(si) + 0.5) * col_w;
        let sph_r = col_w * (0.28 + 0.07 * clamp(safe_fin(st.x), 0.0, 1.0));

        // Vertical laser-sheet proximity -> focused Mie scatter wings & internal refraction caustics
        let prox_c = exp(-pow((sy - y_cyan) / max(sph_r * 2.2, 0.01), 2.0));
        let prox_a = exp(-pow((sy - y_amber) / max(sph_r * 2.2, 0.01), 2.0));
        let peak_hit = exp(-pow((peak_y - y_amber) / max(sph_r * 2.0, 0.01), 2.0));

        let delta = p - vec2<f32>(sx, sy);
        let r2 = dot(delta, delta) / max(sph_r * sph_r, 1.0e-6);

        // Horizontal Mie-scattered mist flare wings on the laser planes near each intersecting sphere
        let wing_x = exp(-abs(delta.x) / max(sph_r * 3.8, 0.01));
        col += c_cyan_488 * wing_x * exp(-dy_c_sheet * 90.0) * prox_c * 0.72 * laser_gain;
        col += c_amber_594 * wing_x * exp(-dy_a_sheet * 90.0) * max(prox_a, peak_hit * 0.6) * 0.68 * laser_gain;

        // Subtle acoustic trap halo beneath each levitating microsphere
        let trap_ring = exp(-abs(length(vec2<f32>(delta.x * 0.8, (delta.y + sph_r * 1.45) * 3.0)) - sph_r * 0.78) * 140.0);
        col += mix(c_cyan_488, c_amber_594, smoothstep(y_cyan, y_amber, sy)) * trap_ring * 0.24 * mist_gain;

        // Analytic sphere surface shading with dichroic pearl iridescence & internal laser caustics
        if (r2 <= 1.0) {
            let nx = delta.x / sph_r;
            let ny = delta.y / sph_r;
            let nz = sqrt(max(1.0 - r2, 0.0));
            let n_sph = normalize(vec3<f32>(nx, ny, nz));
            let ndv = max(nz, 0.0);
            let fres = pow(1.0 - ndv, 3.0);

            // Thin-film dichroic pearl iridescence (pearl -> cyan -> magenta-gold)
            let phase_i = ndv * 7.5 + f32(si) * 0.35 + t_sec * 0.4;
            let irid = vec3<f32>(
                0.78 + 0.22 * cos(phase_i),
                0.84 + 0.16 * cos(phase_i + 2.1),
                0.92 + 0.08 * cos(phase_i + 4.2)
            );

            // Crisp studio key pinpoint specular
            let h_key = normalize(vec3<f32>(0.42, 0.65, 1.0));
            let h_rim = normalize(vec3<f32>(-0.62, -0.35, 0.9));
            let spec = pow(max(dot(n_sph, h_key), 0.0), 96.0) * 1.85
                     + pow(max(dot(n_sph, h_rim), 0.0), 42.0) * 0.45;

            // Internal focused caustic cusp when sliced by cyan 488 nm or amber 594 nm laser sheet
            let caustic_focus = exp(-pow(nx * 2.2, 2.0) - pow((ny + 0.38) * 3.8, 2.0));
            let internal_c = c_cyan_488 * (0.28 + 1.95 * prox_c * caustic_focus) * laser_gain;
            let internal_a = c_amber_594 * (0.22 + 1.90 * prox_a * caustic_focus) * laser_gain;

            let base_pearl = irid * (0.18 + 0.42 * ndv + 0.85 * fres);
            let sph_col = base_pearl + internal_c * (0.35 + 0.65 * fres) + internal_a * (0.35 + 0.65 * fres) + vec3<f32>(spec);
            let edge_aa = 1.0 - smoothstep(0.86, 1.0, r2);
            col = mix(col, sph_col, edge_aa);
        }

        // Tiny floating peak-node marker bead at peak_y when elevated above main sphere
        if (peak_y > sy + sph_r * 1.4) {
            let dp = p - vec2<f32>(sx, peak_y);
            let pr = sph_r * 0.32;
            let pr2 = dot(dp, dp) / max(pr * pr, 1.0e-6);
            if (pr2 <= 1.0) {
                let p_glow = mix(c_amber_594, vec3<f32>(1.0, 0.92, 0.72), 1.0 - pr2);
                col = mix(col, p_glow * (1.25 + 0.65 * peak_hit), 1.0 - smoothstep(0.65, 1.0, pr2));
            }
        }
    }

    // Incandescent HDR core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.96, 0.98, 1.00) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.8));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
