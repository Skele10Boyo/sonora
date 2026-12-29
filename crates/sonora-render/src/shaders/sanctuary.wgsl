struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CameraUniform {
    view_proj: mat4x4<f32>,
    eye_pos: vec4<f32>,
    quality: vec4<f32>, // [exposure, sanctuary_mode_and_warmth, time_sec, msaa_samples]
    bounce_pos: vec4<f32>,
    bounce_color: vec4<f32>,
    bounce_rect: vec4<f32>,
    chassis_foot: vec4<f32>,
    plinth_albedo: vec4<f32>,
    stage_key: vec4<f32>,
    stage_rim: vec4<f32>,
    stage_fill_ibl: vec4<f32>,
    stage_ibl_tint: vec4<f32>,
    stage_fx: vec4<f32>,
    explode_vec: vec4<f32>,
};

struct DustMote {
    pos_size: vec4<f32>,
    vel_seed: vec4<f32>,
};

struct SanctuaryUniform {
    dt_and_time: vec4<f32>, // [dt_sec, elapsed_sec, warmth_01, harmonic_sustain]
    tuning: vec4<f32>,      // [exposure_ev, user_warmth_01, beam_scatter, 0.0]
};

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

// Shared group 1 layout for render passes matches PbrSharedPipeline::cam_bgl
@group(1) @binding(0) var<uniform> u_cam: CameraUniform;
@group(1) @binding(1) var t_ibl_env: texture_2d<f32>;
@group(1) @binding(2) var t_brdf_lut: texture_2d<f32>;
@group(1) @binding(3) var s_ibl: sampler;

@group(2) @binding(0) var<uniform> u_sanc: SanctuaryUniform;
@group(2) @binding(1) var<storage, read> motes_in: array<DustMote>;

fn blackbody_sun(warmth: f32) -> vec3<f32> {
    let c3400 = vec3<f32>(1.00, 0.56, 0.23);
    let c4800 = vec3<f32>(1.00, 0.85, 0.65);
    return mix(c3400, c4800, clamp(warmth, 0.0, 1.0));
}

fn dir_to_equirect(d: vec3<f32>) -> vec2<f32> {
    let u = atan2(d.x, d.z) * (0.5 / 3.14159265) + 0.5;
    let v = acos(clamp(d.y, -1.0, 1.0)) / 3.14159265;
    return vec2<f32>(u, v);
}

// Analytical beam membership test for the 7 parallel 34-degree ceiling light-slits.
fn eval_slit_beam(p: vec3<f32>) -> f32 {
    if (p.y < -0.05 || p.y > 4.58) { return 0.0; }
    let x_slit = p.x + (4.55 - p.y) * 0.6745085; // tan(34 deg)
    let in_x = smoothstep(-3.40, -2.95, x_slit) * (1.0 - smoothstep(0.85, 1.30, x_slit));
    if (in_x <= 0.001) { return 0.0; }
    let expand = (4.55 - p.y) * 0.032;
    var best = 0.0;
    for (var k = 0; k < 7; k = k + 1) {
        let z_k = -5.1 + f32(k) * 1.35;
        let dz = abs(p.z - z_k);
        let w = 1.0 - smoothstep(0.06, 0.20 + expand, dz);
        best = max(best, w);
    }
    return best * in_x * smoothstep(-4.60, -4.20, p.x);
}

// ============================================================================
// 1. Sunken Obsidian Water Reflection Basin with Acoustic Capillary Ripples
// ============================================================================
struct WaterVsIn {
    @location(0) pos: vec3<f32>,
    @location(1) uv: vec2<f32>,
};
struct WaterVsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) uv: vec2<f32>,
};

@vertex
fn vs_water(in: WaterVsIn) -> WaterVsOut {
    var out: WaterVsOut;
    out.clip = u_cam.view_proj * vec4<f32>(in.pos, 1.0);
    out.world_pos = in.pos;
    out.uv = in.uv;
    return out;
}

@fragment
fn fs_water(in: WaterVsOut) -> @location(0) vec4<f32> {
    let t = safe_fin(u_sanc.dt_and_time.y);
    let warmth = clamp(safe_fin(u_sanc.dt_and_time.z), 0.0, 1.0);
    let harm = clamp(safe_fin(u_audio.spectral_energy.z), 0.0, 1.0);
    let trans = clamp(safe_fin(u_audio.ballistics.x), 0.0, 1.0);
    let sun_col = blackbody_sun(warmth);

    let b_lo = clamp(safe_fin(textureLoad(t_audio_data, vec2<i32>(136, 1), 0).b), 0.0, 1.5);
    let b_mid = clamp(safe_fin(textureLoad(t_audio_data, vec2<i32>(156, 1), 0).b), 0.0, 1.5);
    let p = in.world_pos.xz;

    // Multi-frequency acoustic capillary standing + concentric ripples
    let r0 = length(p - vec2<f32>(-0.4, -1.8));
    let r1 = length(p - vec2<f32>(0.6, -3.5));
    let amp = 0.010 + 0.022 * b_lo + 0.018 * trans;
    let w0 = sin(r0 * 11.5 - t * 3.2) * exp(-r0 * 0.25);
    let w1 = sin(r1 * 15.0 - t * 4.1) * exp(-r1 * 0.30);
    let w2 = sin(p.x * 8.2 + p.y * 6.4 - t * 2.1) * (0.35 + 0.65 * b_mid);
    let gx = (cos(r0 * 11.5 - t * 3.2) * (p.x + 0.4) / max(r0, 0.15) * 0.65 + cos(p.x * 8.2 + p.y * 6.4 - t * 2.1) * 0.45) * amp;
    let gz = (cos(r1 * 15.0 - t * 4.1) * (p.y + 3.5) / max(r1, 0.15) * 0.65 + sin(p.x * 6.1 - p.y * 9.3 + t * 2.7) * 0.40) * amp;
    let _w_keep = w0 + w1 + w2;

    let N = normalize(vec3<f32>(-gx * 1.9, 1.0, -gz * 1.9));
    let V = normalize(u_cam.eye_pos.xyz - in.world_pos);
    let ndv = max(dot(N, V), 0.001);
    let R = reflect(-V, N);
    let fres = 0.04 + 0.92 * pow(1.0 - ndv, 5.0);

    var refl = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(R), 0.45).rgb * 0.45;

    // Reflect the 7 overhead glowing ceiling light-slits onto the rippled obsidian water
    if (R.y > 0.05) {
        let hit_t = (4.55 - in.world_pos.y) / R.y;
        let hp = in.world_pos + R * hit_t;
        let in_sx = smoothstep(-3.5, -3.0, hp.x) * (1.0 - smoothstep(0.9, 1.4, hp.x));
        var slit_r = 0.0;
        for (var k = 0; k < 7; k = k + 1) {
            let z_k = -5.1 + f32(k) * 1.35;
            slit_r += 1.0 - smoothstep(0.10, 0.34, abs(hp.z - z_k));
        }
        refl += sun_col * (2.6 + 1.8 * harm) * clamp(slit_r, 0.0, 1.0) * in_sx;

        // Reflect the glowing Tadao Ando rear alcove cross
        if (hp.z < -7.0 && abs(hp.x) < 1.2 && hp.y > 0.4 && hp.y < 3.8) {
            refl += sun_col * 0.85;
        }
    }

    // Direct warm caustic sparkle along the left side where diagonal shafts kiss the basin
    let shaft = eval_slit_beam(in.world_pos);
    let obsidian_bed = vec3<f32>(0.010, 0.013, 0.018);
    let col = mix(obsidian_bed, refl, clamp(fres * 1.15 + 0.14, 0.14, 0.95))
        + sun_col * shaft * (0.45 + 0.45 * harm) * (0.65 + 0.35 * abs(_w_keep));
    return vec4<f32>(clamp(col * safe_fin(u_cam.quality.x), vec3<f32>(0.0), vec3<f32>(16.0)), 0.94);
}

// ============================================================================
// 2. 7 Parallel 34-Degree Volumetric Crepuscular Sunbeams (Additive Soft Mie)
// ============================================================================
struct BeamVsIn {
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) params: vec4<f32>, // [axial_t (0=slit, 1=floor), across_u (-1..1), edge_v (-1..1), layer_weight]
};
struct BeamVsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_n: vec3<f32>,
    @location(2) params: vec4<f32>,
};

@vertex
fn vs_beams(in: BeamVsIn) -> BeamVsOut {
    var out: BeamVsOut;
    out.clip = u_cam.view_proj * vec4<f32>(in.pos, 1.0);
    out.world_pos = in.pos;
    out.world_n = normalize(in.normal);
    out.params = in.params;
    return out;
}

@fragment
fn fs_beams(in: BeamVsOut) -> @location(0) vec4<f32> {
    let warmth = clamp(safe_fin(u_sanc.dt_and_time.z), 0.0, 1.0);
    let harm = clamp(safe_fin(u_sanc.dt_and_time.w), 0.0, 1.0);
    let scatter = clamp(safe_fin(u_sanc.tuning.z), 0.25, 1.80);
    let sun_col = blackbody_sun(warmth);
    let V = normalize(u_cam.eye_pos.xyz - in.world_pos);
    let ndv = abs(dot(in.world_n, V));

    let axial_t = clamp(in.params.x, 0.0, 1.0);
    let u_edge = 1.0 - smoothstep(0.55, 1.0, abs(in.params.y));
    let v_edge = 1.0 - smoothstep(0.55, 1.0, abs(in.params.z));
    let layer_w = in.params.w;

    // Soft Mie scattering decay along ray + smooth Fresnel silhouette feathering
    let axial_fade = smoothstep(0.0, 0.06, axial_t) * exp(-axial_t * 1.45) * (1.0 - smoothstep(0.88, 1.0, axial_t));
    let wall_fade = smoothstep(-4.60, -4.18, in.world_pos.x);
    let floor_fade = smoothstep(-0.04, 0.28, in.world_pos.y);
    let fresnel_soft = pow(clamp(ndv, 0.05, 1.0), 0.72);

    // Subtle slow atmospheric haze wave coupled to audio
    let t = safe_fin(u_sanc.dt_and_time.y);
    let haze = 0.86 + 0.14 * sin(in.world_pos.x * 1.3 + in.world_pos.y * 0.9 - t * 0.35);

    let intensity = (0.052 + 0.045 * harm) * scatter * axial_fade * u_edge * v_edge * wall_fade * floor_fade * fresnel_soft * layer_w * haze;
    return vec4<f32>(clamp(sun_col * intensity * safe_fin(u_cam.quality.x), vec3<f32>(0.0), vec3<f32>(16.0)), clamp(intensity, 0.0, 1.0));
}

// ============================================================================
// 3. 3,000 Hardware-Instanced Dust Motes (1 triangle per mote, 1 draw call)
// ============================================================================
struct MoteVsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) local_uv: vec2<f32>,
    @location(1) world_pos: vec3<f32>,
    @location(2) seed: f32,
};

@vertex
fn vs_motes(
    @builtin(vertex_index) vid: u32,
    @builtin(instance_index) iid: u32,
) -> MoteVsOut {
    let m = motes_in[iid];
    let wp = m.pos_size.xyz;
    let sz = m.pos_size.w;

    // Equilateral billboard triangle centered at origin
    var corner = vec2<f32>(0.0, 0.0);
    if (vid == 0u) { corner = vec2<f32>(-1.732, -1.0); }
    else if (vid == 1u) { corner = vec2<f32>(1.732, -1.0); }
    else { corner = vec2<f32>(0.0, 2.0); }

    let fwd = normalize(u_cam.eye_pos.xyz - wp);
    let up_ref = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(fwd.y) > 0.95);
    let right = normalize(cross(up_ref, fwd));
    let up_cam = cross(fwd, right);

    let bill_pos = wp + (right * corner.x + up_cam * corner.y) * sz;

    var out: MoteVsOut;
    out.clip = u_cam.view_proj * vec4<f32>(bill_pos, 1.0);
    out.local_uv = corner;
    out.world_pos = wp;
    out.seed = m.vel_seed.w;
    return out;
}

@fragment
fn fs_motes(in: MoteVsOut) -> @location(0) vec4<f32> {
    let r2 = dot(in.local_uv, in.local_uv);
    if (r2 > 1.0) { discard; }
    let bokeh = pow(1.0 - r2, 2.2);

    let in_beam = eval_slit_beam(in.world_pos);
    let warmth = clamp(safe_fin(u_sanc.dt_and_time.z), 0.0, 1.0);
    let harm = clamp(safe_fin(u_sanc.dt_and_time.w), 0.0, 1.0);
    let scatter = clamp(safe_fin(u_sanc.tuning.z), 0.25, 1.80);
    let t = safe_fin(u_sanc.dt_and_time.y);
    let glint = 0.72 + 0.28 * sin(t * 2.4 + in.seed * 31.0);

    // Dim cool shadow specks vs vivid golden-hour bokeh strictly inside the 7 sunbeam volumes
    let shadow_col = vec3<f32>(0.18, 0.24, 0.34) * 0.035;
    let lit_col = blackbody_sun(warmth) * (2.2 + 1.6 * harm) * scatter * glint;
    let col = mix(shadow_col, lit_col, in_beam) * bokeh;
    return vec4<f32>(clamp(col * safe_fin(u_cam.quality.x), vec3<f32>(0.0), vec3<f32>(16.0)), bokeh * mix(0.08, 0.92, in_beam));
}
