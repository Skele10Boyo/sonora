struct BloomParams {
    mode: u32, // 0 = threshold extract + downsample, 1 = blur downsample, 2 = tent upsample add
    threshold: f32,
    intensity: f32,
    knee_width: f32,
};

@group(0) @binding(0) var<uniform> u_bloom: BloomParams;
@group(0) @binding(1) var t_src: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_dst: texture_storage_2d<rgba16float, write>;

fn extract_hdr_bloom(c: vec3<f32>, threshold: f32, knee_w: f32) -> vec3<f32> {
    let lum = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
    let energy = max(lum, max(c.r, max(c.g, c.b)));
    if (energy <= threshold) {
        return vec3<f32>(0.0);
    }
    let knee = smoothstep(threshold, threshold + max(knee_w, 1.0e-3), energy);
    return c * ((energy - threshold) * knee / max(energy, 1.0e-4));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims);
    let texel = 1.0 / vec2<f32>(textureDimensions(t_src));

    // 5-tap tent downsample (per-tap threshold extract isolates self-emissive phosphors strictly > 1.15)
    var c0 = textureSampleLevel(t_src, s_lin, uv + texel * vec2<f32>(-1.0, -1.0), 0.0).rgb;
    var c1 = textureSampleLevel(t_src, s_lin, uv + texel * vec2<f32>( 1.0, -1.0), 0.0).rgb;
    var c2 = textureSampleLevel(t_src, s_lin, uv + texel * vec2<f32>(-1.0,  1.0), 0.0).rgb;
    var c3 = textureSampleLevel(t_src, s_lin, uv + texel * vec2<f32>( 1.0,  1.0), 0.0).rgb;
    var c4 = textureSampleLevel(t_src, s_lin, uv, 0.0).rgb;

    var avg: vec3<f32>;
    if (u_bloom.mode == 0u) {
        c0 = extract_hdr_bloom(c0, u_bloom.threshold, u_bloom.knee_width);
        c1 = extract_hdr_bloom(c1, u_bloom.threshold, u_bloom.knee_width);
        c2 = extract_hdr_bloom(c2, u_bloom.threshold, u_bloom.knee_width);
        c3 = extract_hdr_bloom(c3, u_bloom.threshold, u_bloom.knee_width);
        c4 = extract_hdr_bloom(c4, u_bloom.threshold, u_bloom.knee_width);
        avg = (c0 + c1 + c2 + c3 + c4 * 4.0) * 0.125 * u_bloom.intensity;
    } else if (u_bloom.mode == 2u) {
        avg = (c0 + c1 + c2 + c3 + c4 * 4.0) * 0.125 * u_bloom.intensity;
    } else {
        avg = (c0 + c1 + c2 + c3 + c4 * 4.0) * 0.125;
    }

    textureStore(t_dst, vec2<i32>(gid.xy), vec4<f32>(clamp(avg, vec3<f32>(0.0), vec3<f32>(32.0)), 1.0));
}
