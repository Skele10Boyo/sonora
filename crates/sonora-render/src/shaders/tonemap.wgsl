struct ToneParams {
    bloom_strength: f32,
    exposure: f32,
    out_w: f32,
    out_h: f32,
    hdr_output_mode: u32,
    sdr_white_scale: f32,
    _pad0: u32,
    _pad1: u32,
};

@group(0) @binding(0) var<uniform> u_tone: ToneParams;
@group(0) @binding(1) var t_hdr: texture_2d<f32>;
@group(0) @binding(2) var t_bloom: texture_2d<f32>;
@group(0) @binding(3) var s_lin: sampler;

struct VsOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>( 3.0, -1.0),
        vec2<f32>(-1.0,  3.0),
    );
    let p = positions[vid];
    var out: VsOut;
    out.pos = vec4<f32>(p, 0.0, 1.0);
    out.uv = vec2<f32>(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
    return out;
}

fn aces_filmic(x: vec3<f32>) -> vec3<f32> {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn agx_filmic_chroma_preserving(x: vec3<f32>) -> vec3<f32> {
    let lum = dot(x, vec3<f32>(0.2126, 0.7152, 0.0722));
    let mx = max(x.r, max(x.g, x.b));
    let t = smoothstep(3.20, 9.00, mx);
    let inset = 0.12 * t;
    let xi = mix(x, vec3<f32>(lum), inset);
    let mapped = aces_filmic(xi);
    let t2 = smoothstep(4.50, 11.00, mx);
    let mlum = dot(mapped, vec3<f32>(0.2126, 0.7152, 0.0722));
    return clamp(mix(mapped, vec3<f32>(mlum), 0.14 * t2), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn scrgb_extended_linear_hdr(x: vec3<f32>, sdr_white_scale: f32) -> vec3<f32> {
    let safe_x = max(x, vec3<f32>(0.0));
    let mx = max(safe_x.r, max(safe_x.g, safe_x.b));
    if (mx <= 1.15) {
        return safe_x * sdr_white_scale;
    }
    let base = 1.15 * sdr_white_scale;
    let peak_cap = 4.20 * sdr_white_scale;
    let mapped_mx = base + (peak_cap - base) * (1.0 - exp(-(mx - 1.15) * 1.10));
    return safe_x * (mapped_mx / mx);
}

fn tri_dither(px: vec2<f32>) -> f32 {
    let h1 = fract(sin(dot(px, vec2<f32>(12.9898, 78.233))) * 43758.5453);
    let h2 = fract(sin(dot(px + vec2<f32>(19.19, 73.73), vec2<f32>(39.346, 11.135))) * 24634.6345);
    return (h1 + h2 - 1.0) / 255.0;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let hdr_dims = vec2<i32>(textureDimensions(t_hdr));
    let exact_1to1 = abs(f32(hdr_dims.x) - u_tone.out_w) < 0.5
        && abs(f32(hdr_dims.y) - u_tone.out_h) < 0.5;
    var hdr: vec3<f32>;
    if (exact_1to1) {
        let px = clamp(vec2<i32>(in.pos.xy), vec2<i32>(0), hdr_dims - vec2<i32>(1));
        hdr = textureLoad(t_hdr, px, 0).rgb;
    } else {
        hdr = textureSampleLevel(t_hdr, s_lin, in.uv, 0.0).rgb;
    }
    let bloom = textureSampleLevel(t_bloom, s_lin, in.uv, 0.0).rgb;
    let combined = max((hdr + bloom * u_tone.bloom_strength) * u_tone.exposure, vec3<f32>(0.0));
    if (u_tone.hdr_output_mode == 1u) {
        return vec4<f32>(scrgb_extended_linear_hdr(combined, u_tone.sdr_white_scale), 1.0);
    }
    var mapped = agx_filmic_chroma_preserving(combined);
    mapped = clamp(mapped + vec3<f32>(tri_dither(in.pos.xy)), vec3<f32>(0.0), vec3<f32>(1.0));
    return vec4<f32>(mapped, 1.0);
}
