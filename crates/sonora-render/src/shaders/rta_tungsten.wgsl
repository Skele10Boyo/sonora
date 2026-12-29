// Tungsten 48 — Native-DPI 2D Planckian Vacuum Filament 48-Band RTA Analyzer
// Drops cleanly to 0.0 dark cold-glass tubes at digital silence.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct RtaWave11Uniform {
    params_a: vec4<f32>, // [filament_bias, cooling_tau_ms, pink_tilt_db, range_flag]
    params_b: vec4<f32>, // [time_sec, hold_flag, aux, aux]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w11: RtaWave11Uniform;
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 48 tubes: [temp_norm, peak_temp, raw, bias]

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn planckian_rgb(temp_n: f32) -> vec3<f32> {
    let t = clamp(temp_n, 0.0, 1.0);
    let c_1100 = vec3<f32>(0.220, 0.014, 0.002);
    let c_1700 = vec3<f32>(0.720, 0.130, 0.010);
    let c_2200 = vec3<f32>(1.000, 0.360, 0.025);
    let c_3200 = vec3<f32>(1.000, 0.920, 0.720);
    if (t < 0.38) {
        return mix(c_1100, c_1700, t / 0.38);
    } else if (t < 0.72) {
        return mix(c_1700, c_2200, (t - 0.38) / 0.34);
    }
    return mix(c_2200, c_3200, (t - 0.72) / 0.28);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let fw = max(f32(dims.x), 1.0);
    let fh = max(f32(dims.y), 1.0);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let pad_x = max(BEZEL_SAFE_INSET_PX, fw * 0.045);
    let pad_b = max(BEZEL_SAFE_INSET_PX, fh * 0.11);
    let pad_t = max(BEZEL_SAFE_INSET_PX, fh * 0.09);
    let plot_w = max(fw - 2.0 * pad_x, 1.0);
    let plot_h = max(fh - pad_b - pad_t, 1.0);

    let plot_u = (px - pad_x) / plot_w;
    let plot_v = (fh - pad_b - py) / plot_h;

    var col = vec3<f32>(0.0024, 0.0018, 0.0015);

    if (plot_u >= 0.0 && plot_u <= 1.0 && plot_v >= 0.0 && plot_v <= 1.0) {
        let bi = u32(clamp(floor(plot_u * 48.0), 0.0, 47.0));
        let cx = fract(plot_u * 48.0);
        let st = bands_a[bi];
        let temp_n = safe01(st.x);
        let peak_t = safe01(st.y);
        let bias = clamp(u_w11.params_a.x, 0.5, 1.8);
        let gate = smoothstep(0.002, 0.025, temp_n);
        let pk_gate = smoothstep(0.003, 0.028, peak_t);

        let tube_dx = abs(cx - 0.5);
        let cell_w = plot_w / 48.0;
        let aa_x = max(1.0 / cell_w, 0.03);
        // Subtle dark glass tube envelope outline (unlit cold glass)
        let glass_edge = exp(-pow((tube_dx - 0.36) * 18.0, 2.0));
        let glass_fill = 1.0 - smoothstep(0.36 - aa_x, 0.36 + aa_x, tube_dx);
        col += vec3<f32>(0.006, 0.005, 0.005) * glass_fill + vec3<f32>(0.015, 0.012, 0.010) * glass_edge;

        // Heated helical filament height scaled strictly by live signal (0.0 at silence)
        let fil_h = temp_n * plot_h;
        let y_px = plot_v * plot_h;
        let core_w = exp(-pow(tube_dx / 0.075, 2.0));
        let halo_w = exp(-pow(tube_dx / 0.28, 2.0));
        let in_fil = 1.0 - smoothstep(fil_h - 1.5, fil_h + 1.5, y_px);
        let coil = 0.80 + 0.20 * sin(y_px * 0.42);
        let rgb = planckian_rgb(clamp(temp_n * (0.72 + 0.28 * bias), 0.0, 1.0));

        col += rgb * (core_w * 2.1 * coil + halo_w * 0.38) * in_fil * (0.35 + 1.05 * temp_n) * gate;

        // Warm peak filament marker
        let pk_y = peak_t * plot_h;
        let pk_line = exp(-pow((y_px - pk_y) * 0.55, 2.0)) * glass_fill;
        col += planckian_rgb(clamp(peak_t * 1.15, 0.0, 1.0)) * pk_line * 1.25 * pk_gate;
    }

    // Baseline socket rail
    if (plot_u >= 0.0 && plot_u <= 1.0) {
        let b_dist = abs(plot_v * plot_h);
        if (b_dist < 1.8) {
            col += vec3<f32>(0.025, 0.018, 0.012) * (1.0 - b_dist / 1.8);
        }
    }

    let _unused = u_audio.ballistics.x;
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(8.0)), 1.0));
}
