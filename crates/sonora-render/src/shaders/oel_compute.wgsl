struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let fw = max(f32(dims.x), 1.0);
    let fh = max(f32(dims.y), 1.0);
    let u_sc = min(fw / 256.0, fh / 64.0);
    let fx = (f32(gid.x) + 0.5 - 0.5 * fw) / u_sc + 128.0;
    let fy = (f32(gid.y) + 0.5 - 0.5 * fh) / u_sc + 32.0;

    let bg = vec3<f32>(0.004, 0.007, 0.012);
    if (fx < 0.0 || fx >= 256.0 || fy < 0.0 || fy >= 64.0) {
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(bg, 1.0));
        return;
    }

    let cell_px = (fract(vec2<f32>(fx, fy)) - vec2<f32>(0.5)) * u_sc;
    let d_dot = length(cell_px) - u_sc * 0.38;
    let gutter = mix(0.10, 1.0, 1.0 - smoothstep(-0.6, 0.6, d_dot));

    let uv = vec2<f32>(fx / 256.0, fy / 64.0);
    let oel_cyan = vec3<f32>(0.16, 0.88, 1.0) * 1.45;
    let oel_amber = vec3<f32>(1.0, 0.62, 0.14) * 1.35;

    let sx = i32(clamp(uv.x * 511.0, 0.0, 511.0));
    let spec = textureLoad(t_audio_data, vec2<i32>(sx, 0), 0).b;
    let wave = textureLoad(t_audio_data, vec2<i32>(sx, 2), 0).r;

    var col = bg;
    let bar_h = clamp(spec * 0.83, 0.0, 0.86);
    if (bar_h > 0.004 && (1.0 - uv.y) < bar_h) {
        col = mix(oel_cyan, oel_amber, smoothstep(0.55, 0.90, 1.0 - uv.y));
    } else if (abs(wave) > 0.004 && abs(uv.y - (0.50 - wave * 0.28)) < 0.025) {
        col = vec3<f32>(0.72, 0.96, 1.0) * 1.2;
    } else {
        col += vec3<f32>(0.010, 0.018, 0.026);
    }

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col * gutter, 1.0));
}
