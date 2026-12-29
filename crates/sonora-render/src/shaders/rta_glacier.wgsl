// Glacier 64 — Native-DPI 2D Sapphire-Ice Crystalline 64-Band RTA Spectrum Analyzer
// Drops cleanly to 0.0 excursion and dark obsidian backdrop at digital silence.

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
    params_a: vec4<f32>, // [pink_tilt_db, decay_ms, hold_ms, mode_flag]
    params_b: vec4<f32>, // [time_sec, hold_flag, dispersion_01, aux]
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
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 64 bands: [smooth, peak, raw, 0]

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let fw = max(f32(dims.x), 1.0);
    let fh = max(f32(dims.y), 1.0);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let ux = px / fw;
    let uy = 1.0 - py / fh; // 0 bottom, 1 top

    let pad_x = max(BEZEL_SAFE_INSET_PX, fw * 0.045);
    let pad_b = max(BEZEL_SAFE_INSET_PX, fh * 0.11);
    let pad_t = max(BEZEL_SAFE_INSET_PX, fh * 0.08);
    let plot_w = max(fw - 2.0 * pad_x, 1.0);
    let plot_h = max(fh - pad_b - pad_t, 1.0);

    let plot_u = (px - pad_x) / plot_w;
    let plot_v = (fh - pad_b - py) / plot_h; // 0 baseline, 1 top

    var col = vec3<f32>(0.0020, 0.0026, 0.0040);

    // Crisp subtle horizontal dB graticule lines
    if (plot_u >= 0.0 && plot_u <= 1.0 && plot_v >= 0.0 && plot_v <= 1.0) {
        let g_line = abs(fract(plot_v * 6.0) - 0.5) * (plot_h / 6.0);
        if (g_line < 0.75) {
            col += vec3<f32>(0.006, 0.011, 0.018) * (1.0 - g_line / 0.75);
        }
    }

    // Crisp baseline axis
    if (plot_u >= 0.0 && plot_u <= 1.0) {
        let b_dist = abs(plot_v * plot_h);
        if (b_dist < 1.2) {
            col += vec3<f32>(0.025, 0.052, 0.085) * (1.0 - b_dist / 1.2);
        }
    }

    if (plot_u >= 0.0 && plot_u <= 1.0 && plot_v >= 0.0 && plot_v <= 1.02) {
        let bi = u32(clamp(floor(plot_u * 64.0), 0.0, 63.0));
        let cx = fract(plot_u * 64.0);
        let st = bands_a[bi];
        let lv = safe01(st.x);
        let pk = safe01(st.y);
        let gate = smoothstep(0.002, 0.022, lv);
        let pk_gate = smoothstep(0.003, 0.025, pk);
        let disp = clamp(u_w11.params_b.z, 0.0, 1.5);
        let t_sec = u_w11.params_b.x;

        let aa_x = max(1.0 / (plot_w / 64.0), 0.03);
        let bar_w = smoothstep(0.11 - aa_x, 0.11 + aa_x, cx)
            * (1.0 - smoothstep(0.89 - aa_x, 0.89 + aa_x, cx));

        // 64 sapphire-ice prisms
        let h_px = lv * plot_h;
        let y_px = plot_v * plot_h;
        let in_bar = 1.0 - smoothstep(h_px - 1.0, h_px + 1.0, y_px);

        let c_base = vec3<f32>(0.012, 0.075, 0.240);
        let c_mid = mix(
            vec3<f32>(0.080, 0.640, 0.980),
            vec3<f32>(0.160, 0.480, 1.000),
            clamp(plot_u * 0.55 * disp, 0.0, 0.65),
        );
        let c_crest = vec3<f32>(0.860, 0.975, 1.000);

        let bar_norm_y = clamp(y_px / max(h_px, 1.0), 0.0, 1.0);
        var prism = mix(c_base, c_mid, smoothstep(0.0, 0.72, bar_norm_y));
        prism = mix(prism, c_crest, smoothstep(0.70, 1.0, bar_norm_y));

        // Faceted crystalline vertical bevel highlight + gated internal refraction
        let facet = 0.78 + 0.22 * (1.0 - abs(cx - 0.36) * 2.2);
        let shimmer = 1.0 + 0.10 * sin(bar_norm_y * 28.0 + plot_u * 16.0 - t_sec * 1.4) * gate;
        let crest_edge = exp(-pow((y_px - h_px) * 0.65, 2.0));

        col += prism * bar_w * in_bar * facet * shimmer * (0.35 + 1.05 * lv) * gate;
        col += c_crest * bar_w * crest_edge * 0.95 * gate;

        // Floating diamond ice peak-hold cap
        let pk_px = pk * plot_h;
        let cap_d = abs(y_px - pk_px);
        let cap_mask = 1.0 - smoothstep(1.2, 2.6, cap_d);
        col += c_crest * bar_w * cap_mask * 1.25 * pk_gate;
    }

    // Subtle dark mirror reflection under baseline scaled purely by live energy
    if (plot_u >= 0.0 && plot_u <= 1.0 && plot_v < 0.0 && plot_v > -0.22) {
        let bi = u32(clamp(floor(plot_u * 64.0), 0.0, 63.0));
        let cx = fract(plot_u * 64.0);
        let lv = safe01(bands_a[bi].x);
        let gate = smoothstep(0.002, 0.022, lv);
        let bar_w = smoothstep(0.11, 0.15, cx) * (1.0 - smoothstep(0.85, 0.89, cx));
        let ry = -plot_v;
        let mask = 1.0 - smoothstep(0.0, lv * 0.22 + 0.005, ry);
        col += vec3<f32>(0.06, 0.38, 0.72) * bar_w * mask * exp(-ry * 16.0) * 0.42 * gate;
    }

    let _unused = ux + uy + u_audio.ballistics.x;
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(8.0)), 1.0));
}
