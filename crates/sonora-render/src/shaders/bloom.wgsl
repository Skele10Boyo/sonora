struct BloomParams {
    mode: u32, // 0 = threshold extract + downsample, 1 = blur downsample, 2 = tent upsample add
    threshold: f32,
    intensity: f32,
    _pad: f32,
};

@group(0) @binding(0) var<uniform> u_bloom: BloomParams;
@group(0) @binding(1) var t_src: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_dst: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims);
    let texel = 1.0 / vec2<f32>(textureDimensions(t_src));

    // 4-tap bilinear box filter (Karis/tent)
    let c0 = textureSampleLevel(t_src, s_lin, uv + texel * vec2<f32>(-1.0, -1.0), 0.0).rgb;
    let c1 = textureSampleLevel(t_src, s_lin, uv + texel * vec2<f32>( 1.0, -1.0), 0.0).rgb;
    let c2 = textureSampleLevel(t_src, s_lin, uv + texel * vec2<f32>(-1.0,  1.0), 0.0).rgb;
    let c3 = textureSampleLevel(t_src, s_lin, uv + texel * vec2<f32>( 1.0,  1.0), 0.0).rgb;
    let c4 = textureSampleLevel(t_src, s_lin, uv, 0.0).rgb;
    var avg = (c0 + c1 + c2 + c3 + c4 * 4.0) * 0.125;

    if (u_bloom.mode == 0u) {
        let lum = dot(avg, vec3<f32>(0.2126, 0.7152, 0.0722));
        let soft = clamp(lum - u_bloom.threshold, 0.0, 64.0) / max(lum, 1.0e-4);
        avg = avg * soft * u_bloom.intensity;
    } else if (u_bloom.mode == 2u) {
        avg = avg * u_bloom.intensity;
    }

    textureStore(t_dst, vec2<i32>(gid.xy), vec4<f32>(clamp(avg, vec3<f32>(0.0), vec3<f32>(32.0)), 1.0));
}
