// Tungsten 48 — Planckian Blackbody Vacuum Filament Radiance LUT (256x64 Rgba16Float)
// Row y=0 (v=0) maps to filament crown (in.uv.y=1 in pbr.wgsl); y=63 (v=1) maps to collar pin.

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
    params_a: vec4<f32>, // [filament_bias, cooling_tau_ms, pink_tilt_db, range_flag]
    params_b: vec4<f32>, // [time_sec, hold_flag, aux, aux]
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
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 48 tubes: [temp_norm, peak_temp, raw, bias]

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

// Exact Planckian blackbody locus mapped across 1100K (#6e1606) -> 2200K (#ff9624) -> 3200K (#fff6dc).
fn planckian_rgb(temp_n: f32) -> vec3<f32> {
    let t = clamp(temp_n, 0.0, 1.0);
    let c_1100 = vec3<f32>(0.156, 0.008, 0.002); // #6e1606 cherry-red ember
    let c_1700 = vec3<f32>(0.620, 0.095, 0.008); // deep orange glow
    let c_2200 = vec3<f32>(1.000, 0.305, 0.018); // #ff9624 warm tungsten amber
    let c_3200 = vec3<f32>(1.000, 0.922, 0.715); // #fff6dc white-gold peak
    if (t < 0.38) {
        return mix(c_1100, c_1700, t / 0.38);
    } else if (t < 0.72) {
        return mix(c_1700, c_2200, (t - 0.38) / 0.34);
    }
    return mix(c_2200, c_3200, (t - 0.72) / 0.28);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let w = max(f32(dims.x - 1u), 1.0);
    let h_max = max(f32(dims.y - 1u), 1.0);
    let u = f32(gid.x) / w;
    let v = f32(gid.y) / h_max;
    let elev = 1.0 - v; // 0.0 at base socket, 1.0 at dome tip

    let idx_f = clamp(u * 47.0, 0.0, 47.0);
    let i0 = u32(floor(idx_f));
    let i1 = min(i0 + 1u, 47u);
    let frac = idx_f - floor(idx_f);
    let s0 = bands_a[i0];
    let s1 = bands_a[i1];
    let temp_n = safe01(mix(s0.x, s1.x, frac));
    let peak_t = safe01(mix(s0.y, s1.y, frac));
    let bias = clamp(u_w11.params_a.x, 0.5, 1.8);
    let _inset = BEZEL_SAFE_INSET_PX;

    // Cooler metal pinch near socket and dome tip; incandescent waist center
    let thermal_profile = pow(max(sin(elev * 3.14159265), 0.0), 0.55);
    let lit_height = smoothstep(0.0, 0.14 + 0.86 * temp_n, elev);
    let local_t = clamp(temp_n * (0.45 + 0.65 * thermal_profile) * (0.72 + 0.28 * bias) * (1.0 - 0.18 * lit_height), 0.0, 1.0);
    let peak_band = exp(-pow((elev - clamp(peak_t, 0.06, 0.94)) * 18.0, 2.0)) * peak_t * 0.45;

    // Wound helical tungsten coil micro-texture
    let coil = 0.78 + 0.22 * sin(elev * 125.0);
    let core_rgb = planckian_rgb(local_t);
    let peak_rgb = planckian_rgb(clamp(peak_t * 1.12, 0.0, 1.0));
    let energy = (0.36 + 2.25 * pow(local_t, 1.18)) * coil * (0.55 + 0.45 * thermal_profile);
    let out_col = core_rgb * energy + peak_rgb * peak_band * 0.85 + vec3<f32>(0.025, 0.002, 0.0) * (0.35 + 0.15 * u_audio.ballistics.x);

    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(out_col, vec3<f32>(0.0), vec3<f32>(7.0)), 1.0));
}
