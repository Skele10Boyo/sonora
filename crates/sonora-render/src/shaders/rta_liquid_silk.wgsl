// Liquid Silk — Native-DPI 2D Catmull-Rom Liquid-Mercury Meniscus Ribbon Spectrum
// Drops completely flat to baseline dark obsidian at digital silence.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;

struct RtaWave12Uniform {
    params_a: vec4<f32>, // [mercury_viscosity, surface_tension, rim_accent, mode_flag]
    params_b: vec4<f32>, // [time_sec, hold_flag, avg_energy, peak_energy]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w12: RtaWave12Uniform;
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 64 ribs: [height, slope, vel, raw]

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn sample_catmull(u: f32) -> f32 {
    let f = clamp(u, 0.0, 1.0) * 63.0;
    let i1 = i32(floor(f));
    let t = fract(f);
    let p0 = safe01(bands_a[max(i1 - 1, 0)].x);
    let p1 = safe01(bands_a[i1].x);
    let p2 = safe01(bands_a[min(i1 + 1, 63)].x);
    let p3 = safe01(bands_a[min(i1 + 2, 63)].x);
    let t2 = t * t;
    let t3 = t2 * t;
    return max(0.0, 0.5 * ((2.0 * p1) + (-p0 + p2) * t + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2 + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let fw = max(f32(dims.x), 1.0);
    let fh = max(f32(dims.y), 1.0);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let pad_x = max(BEZEL_SAFE_INSET_PX, fw * 0.04);
    let pad_b = max(BEZEL_SAFE_INSET_PX, fh * 0.14);
    let pad_t = max(BEZEL_SAFE_INSET_PX, fh * 0.08);
    let plot_w = max(fw - 2.0 * pad_x, 1.0);
    let plot_h = max(fh - pad_b - pad_t, 1.0);

    let plot_u = (px - pad_x) / plot_w;
    let plot_v = (fh - pad_b - py) / plot_h;
    let rim_accent = clamp(u_w12.params_a.z, 0.0, 1.5);
    let mode_v = u_w12.params_a.w;

    var col = vec3<f32>(0.0020, 0.0023, 0.0030);

    if (plot_u >= 0.0 && plot_u <= 1.0) {
        let base_d = abs(plot_v * plot_h);
        if (base_d < 1.2) {
            col += vec3<f32>(0.025, 0.030, 0.038) * (1.0 - base_d / 1.2);
        }

        let lv = clamp(sample_catmull(plot_u), 0.0, 1.0);
        let gate = smoothstep(0.002, 0.025, lv);
        let h_px = lv * plot_h;
        let y_px = plot_v * plot_h;

        let c_cyan_rim = vec3<f32>(0.08, 0.80, 1.00);
        let c_silver = vec3<f32>(0.88, 0.91, 0.96);
        let c_amber_rim = vec3<f32>(1.00, 0.42, 0.08);
        let tint = mix(c_cyan_rim, c_amber_rim, smoothstep(0.16, 0.86, plot_u));
        let neutral_mix = mix(tint, c_silver, select(0.55, 0.82, mode_v > 0.5));

        if (plot_v >= 0.0 && gate > 0.001) {
            // Smooth chrome mercury body + glowing meniscus crest edge
            let body = 1.0 - smoothstep(h_px - 1.0, h_px + 1.0, y_px);
            let norm_y = clamp(y_px / max(h_px, 1.0), 0.0, 1.0);
            let body_col = mix(vec3<f32>(0.020, 0.026, 0.036), neutral_mix * 0.46, pow(norm_y, 1.8));
            let spec_rib = 0.86 + 0.14 * cos(plot_u * 64.0 * 6.2831853);
            let crest = exp(-pow((y_px - h_px) * 0.55, 2.0));
            let glow = exp(-abs(y_px - h_px) / max(plot_h * 0.08, 12.0)) * 0.22 * rim_accent;

            col += (body_col * body * spec_rib + neutral_mix * crest * (1.2 + 0.7 * rim_accent) + tint * glow) * gate;
        } else if (plot_v < 0.0 && plot_v > -0.22 && gate > 0.001) {
            let ry = -y_px;
            let refl = (1.0 - smoothstep(h_px * 0.24 - 1.0, h_px * 0.24 + 2.0, ry));
            col += neutral_mix * refl * exp(-ry * 0.045) * 0.22 * gate;
        }
    }

    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(6.0)), 1.0));
}
