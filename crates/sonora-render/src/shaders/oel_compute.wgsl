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

    // Integer-crisp 256x64 dot matrix mapped onto 1024x256 (4x4 texels per dot)
    let cell = gid.xy % vec2<u32>(4u, 4u);
    let px_id = gid.xy / vec2<u32>(4u, 4u);
    let gutter = select(0.15, 1.0, cell.x < 3u && cell.y < 3u);

    let uv = (vec2<f32>(px_id) + 0.5) / vec2<f32>(256.0, 64.0);
    let bg = vec3<f32>(0.008, 0.012, 0.020);
    let oel_cyan = vec3<f32>(0.16, 0.88, 1.0) * 1.45;
    let oel_amber = vec3<f32>(1.0, 0.62, 0.14) * 1.35;

    let sx = i32(clamp(uv.x * 511.0, 0.0, 511.0));
    let spec = textureLoad(t_audio_data, vec2<i32>(sx, 0), 0).b;
    let wave = textureLoad(t_audio_data, vec2<i32>(sx, 2), 0).r;

    var col = bg;
    let bar_h = clamp(spec * 0.78 + 0.05, 0.02, 0.86);
    if (1.0 - uv.y < bar_h) {
        col = mix(oel_cyan, oel_amber, smoothstep(0.55, 0.90, 1.0 - uv.y));
    } else if (abs(uv.y - (0.35 - wave * 0.20)) < 0.025) {
        col = vec3<f32>(0.72, 0.96, 1.0) * 1.2;
    } else {
        col += vec3<f32>(0.012, 0.024, 0.032);
    }

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col * gutter, 1.0));
}
