// Liquid Silk — Studio Rim-Highlight & Specular Meniscus LUT (256x64 Rgba16Float)
// Clean achromatic liquid-mercury studio reflections with subtle cyan/amber rim highlights only (zero rainbow pastel).
// Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;

struct RtaWave12Uniform {
    params_a: vec4<f32>, // [mercury_viscosity, surface_tension, rim_accent, mode_flag]
    params_b: vec4<f32>, // [time_sec, hold_flag, avg_energy, peak_energy]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w12: RtaWave12Uniform;
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 64 ribs: [height, slope, vel, raw]

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let w = max(f32(dims.x - 1u), 1.0);
    let h = max(f32(dims.y - 1u), 1.0);
    let u = f32(gid.x) / w;
    let v = f32(gid.y) / h;
    let elev = 1.0 - v;
    let _safe_inset = BEZEL_SAFE_INSET_PX;

    let bi = u32(clamp(floor(u * 63.0), 0.0, 63.0));
    let lv = safe01(bands_a[bi].x);
    let rim_accent = clamp(u_w12.params_a.z, 0.0, 1.5);
    let mode_v = u_w12.params_a.w;

    // Pure studio softbox rims: subtle cool cyan (#38e8ff) low-end -> neutral chrome -> warm amber (#ff9c38) high-end
    let c_cyan_rim = vec3<f32>(0.04, 0.78, 1.00);
    let c_silver = vec3<f32>(0.88, 0.90, 0.94);
    let c_amber_rim = vec3<f32>(1.00, 0.34, 0.04);

    let tint = mix(c_cyan_rim, c_amber_rim, smoothstep(0.18, 0.85, u));
    let neutral_mix = mix(tint, c_silver, select(0.58, 0.82, mode_v > 0.5));
    let crest_band = smoothstep(0.35, 0.98, elev) * (0.45 + 0.75 * lv);
    let col = neutral_mix * crest_band * rim_accent;

    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(4.0)), 1.0));
}
