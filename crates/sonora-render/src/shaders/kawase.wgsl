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
    let safe_x = max(x, vec3<f32>(0.0));
    let lum = dot(safe_x, vec3<f32>(0.2126, 0.7152, 0.0722));
    let mx = max(safe_x.r, max(safe_x.g, safe_x.b));
    let t = smoothstep(3.20, 9.00, mx);
    let inset = 0.12 * t;
    let xi = mix(safe_x, vec3<f32>(lum), inset);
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

fn sample_tonemapped(uv: vec2<f32>) -> vec3<f32> {
    let clamped_uv = clamp(uv, vec2<f32>(0.0), vec2<f32>(1.0));
    let hdr = textureSampleLevel(t_hdr, s_lin, clamped_uv, 0.0).rgb;
    let bloom = textureSampleLevel(t_bloom, s_lin, clamped_uv, 0.0).rgb;
    let combined = max((hdr + bloom * u_tone.bloom_strength) * u_tone.exposure, vec3<f32>(0.0));
    if (u_tone.hdr_output_mode == 1u) {
        return scrgb_extended_linear_hdr(combined, u_tone.sdr_white_scale);
    }
    return agx_filmic_chroma_preserving(combined);
}

// Pass 1: Tonemapped Dual-Kawase downsample into quarter-res bokeh buffer.
@fragment
fn fs_downsample(in: VsOut) -> @location(0) vec4<f32> {
    let tex_dims = max(vec2<f32>(textureDimensions(t_hdr)), vec2<f32>(1.0));
    let texel = 1.0 / tex_dims;
    let inner = texel * 0.75;
    let outer = texel * 1.75;

    var acc = sample_tonemapped(in.uv) * 4.0;
    acc += sample_tonemapped(in.uv + vec2<f32>(-inner.x, -inner.y)) * 2.0;
    acc += sample_tonemapped(in.uv + vec2<f32>( inner.x, -inner.y)) * 2.0;
    acc += sample_tonemapped(in.uv + vec2<f32>(-inner.x,  inner.y)) * 2.0;
    acc += sample_tonemapped(in.uv + vec2<f32>( inner.x,  inner.y)) * 2.0;
    acc += sample_tonemapped(in.uv + vec2<f32>(-outer.x, -outer.y));
    acc += sample_tonemapped(in.uv + vec2<f32>( outer.x, -outer.y));
    acc += sample_tonemapped(in.uv + vec2<f32>(-outer.x,  outer.y));
    acc += sample_tonemapped(in.uv + vec2<f32>( outer.x,  outer.y));

    let hi_cap = select(vec3<f32>(1.0), vec3<f32>(4.20 * u_tone.sdr_white_scale), u_tone.hdr_output_mode == 1u);
    let res = clamp(acc * (1.0 / 16.0), vec3<f32>(0.0), hi_cap);
    return vec4<f32>(res, 1.0);
}

// Pass 2: Marius Bjorge 8-tap Dual-Kawase circular tent upsample into half-res bokeh buffer.
// Reuses the shared tonemap bind group layout (binding 1 = quarter-res source, binding 3 = linear sampler).
@fragment
fn fs_upsample(in: VsOut) -> @location(0) vec4<f32> {
    let tex_dims = max(vec2<f32>(textureDimensions(t_hdr)), vec2<f32>(1.0));
    let hp = 1.35 / tex_dims;

    var acc = vec3<f32>(0.0);
    acc += textureSampleLevel(t_hdr, s_lin, clamp(in.uv + vec2<f32>(-hp.x * 2.0, 0.0), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
    acc += textureSampleLevel(t_hdr, s_lin, clamp(in.uv + vec2<f32>( hp.x * 2.0, 0.0), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
    acc += textureSampleLevel(t_hdr, s_lin, clamp(in.uv + vec2<f32>(0.0, -hp.y * 2.0), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
    acc += textureSampleLevel(t_hdr, s_lin, clamp(in.uv + vec2<f32>(0.0,  hp.y * 2.0), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
    acc += textureSampleLevel(t_hdr, s_lin, clamp(in.uv + vec2<f32>(-hp.x, -hp.y), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb * 2.0;
    acc += textureSampleLevel(t_hdr, s_lin, clamp(in.uv + vec2<f32>( hp.x, -hp.y), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb * 2.0;
    acc += textureSampleLevel(t_hdr, s_lin, clamp(in.uv + vec2<f32>(-hp.x,  hp.y), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb * 2.0;
    acc += textureSampleLevel(t_hdr, s_lin, clamp(in.uv + vec2<f32>( hp.x,  hp.y), vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb * 2.0;

    let hi_cap = select(vec3<f32>(1.0), vec3<f32>(4.20 * u_tone.sdr_white_scale), u_tone.hdr_output_mode == 1u);
    let res = clamp(acc * (1.0 / 12.0), vec3<f32>(0.0), hi_cap);
    return vec4<f32>(res, 1.0);
}
