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

    let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims);
    let bg = vec3<f32>(0.010, 0.022, 0.014);
    let p31 = vec3<f32>(0.24, 1.0, 0.42);

    // 512x256 phosphor graticule
    let gx = abs(fract(uv.x * 10.0) - 0.5);
    let gy = abs(fract(uv.y * 8.0) - 0.5);
    let grid = select(0.0, 0.09, gx > 0.482 || gy > 0.482);

    let sx = i32(clamp(uv.x * 511.0, 0.0, 511.0));
    let wl = textureLoad(t_audio_data, vec2<i32>(sx, 2), 0).r;
    let wr = textureLoad(t_audio_data, vec2<i32>(sx, 2), 0).g;

    let dl = abs(uv.y - (0.36 - wl * 0.24));
    let dr = abs(uv.y - (0.68 - wr * 0.24));
    let beam_l = exp(-dl * dl * 2200.0) * 2.1;
    let beam_r = exp(-dr * dr * 2200.0) * 1.6;
    let glow = exp(-dl * 28.0) * 0.22 + exp(-dr * 28.0) * 0.18;

    let col = bg + p31 * (grid + beam_l + glow) + vec3<f32>(0.18, 0.85, 1.0) * beam_r;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0));
}
