@group(0) @binding(0) var t_in: texture_2d<f32>;
@group(0) @binding(1) var t_out: texture_storage_2d<rgba16float, write>;

fn sanitize_f32_bits(v: f32) -> f32 {
    let bits = bitcast<u32>(v);
    let exp = (bits >> 23u) & 0xFFu;
    // Exponent 0xFF catches all quiet/signaling NaN and +/-Infinity.
    // Exponent < 113 (|v| < 2^-14) catches signed zero, f32 subnormals, and f16 subnormals
    // promoted to normal f32 when loaded from Rgba16Float.
    if (exp == 0xFFu || exp < 113u) {
        return 0.0;
    }
    return clamp(v, 0.0, 64.0);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let c = textureLoad(t_in, vec2<i32>(gid.xy), 0);
    let out_c = vec4<f32>(
        sanitize_f32_bits(c.r),
        sanitize_f32_bits(c.g),
        sanitize_f32_bits(c.b),
        1.0,
    );
    textureStore(t_out, vec2<i32>(gid.xy), out_c);
}
