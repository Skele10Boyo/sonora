// Glacier 64 — 3D Hexagonal Sapphire-Ice Prism & Diamond Cap Radiance LUT (256x64 Rgba16Float)
// Row y=0 (v=0) maps to prism crest (in.uv.y=1 in pbr.wgsl); y=63 (v=1) maps to prism base.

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

    let w = max(f32(dims.x - 1u), 1.0);
    let h_max = max(f32(dims.y - 1u), 1.0);
    let u = f32(gid.x) / w;
    let v = f32(gid.y) / h_max;
    let elev = 1.0 - v; // 0.0 at base, 1.0 at crest

    let band_f = clamp(u * 63.0, 0.0, 63.0);
    let b0 = u32(floor(band_f));
    let b1 = min(b0 + 1u, 63u);
    let frac = band_f - floor(band_f);
    let s0 = bands_a[b0];
    let s1 = bands_a[b1];
    let lv = safe01(mix(s0.x, s1.x, frac));
    let pk = safe01(mix(s0.y, s1.y, frac));
    let disp = clamp(u_w11.params_b.z, 0.0, 1.5);
    let t_sec = u_w11.params_b.x;
    let _inset = BEZEL_SAFE_INSET_PX;

    // Arctic linear sRGB palette:
    // #0c2a66 deep arctic base -> #38c8f8 cyan mid -> #ebfcff diamond crest
    let c_base = vec3<f32>(0.004, 0.023, 0.133);
    let c_mid = mix(
        vec3<f32>(0.039, 0.578, 0.939),
        vec3<f32>(0.095, 0.420, 0.990),
        clamp(u * 0.45 * disp, 0.0, 0.55),
    );
    let c_crest = vec3<f32>(0.831, 0.973, 1.000);

    var rad = mix(c_base, c_mid, smoothstep(0.05, 0.72, elev));
    rad = mix(rad, c_crest, smoothstep(0.68, 0.98, elev));

    // Subsurface frosted crystal internal refraction striations
    let frost_a = 0.88 + 0.12 * sin(elev * 36.0 + u * 18.0 - t_sec * 1.4);
    let frost_b = 0.92 + 0.08 * sin(elev * 94.0 - u * 42.0);
    let core_boost = 0.52 + 1.45 * pow(elev, 1.35) * (0.45 + 0.75 * lv);
    let peak_lip = smoothstep(0.84, 0.99, elev) * (0.35 + 1.15 * pk);

    let out_col = (rad * frost_a * frost_b * core_boost + c_crest * peak_lip * 0.48)
        * (0.62 + 0.88 * lv + 0.12 * u_audio.ballistics.x);
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(out_col, vec3<f32>(0.0), vec3<f32>(6.0)), 1.0));
}
