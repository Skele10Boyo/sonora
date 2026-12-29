struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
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

@group(1) @binding(0) var<uniform> u_sanc_cs: SanctuaryUniform;
@group(1) @binding(1) var<storage, read_write> motes_rw: array<DustMote>;

// Smooth divergence-free 3D curl-noise velocity field
fn curl_noise(p: vec3<f32>, t: f32) -> vec3<f32> {
    let q = p * 0.72 + vec3<f32>(t * 0.11, -t * 0.08, t * 0.07);
    let sx = sin(q.x); let cx = cos(q.x);
    let sy = sin(q.y); let cy = cos(q.y);
    let sz = sin(q.z); let cz = cos(q.z);
    let vx = cy * sz - sy * cz * 0.6 + sin(q.z * 1.9 + t * 0.25) * 0.25;
    let vy = cz * sx - sz * cx * 0.6 + 0.35;
    let vz = cx * sy - sx * cy * 0.6 + cos(q.x * 1.7 - t * 0.20) * 0.25;
    return vec3<f32>(vx, vy, vz) * 0.16;
}

@compute @workgroup_size(64)
fn cs_advect_motes(@builtin(global_invocation_id) gid: vec3<u32>) {
    let i = gid.x;
    if (i >= arrayLength(&motes_rw)) { return; }

    var m = motes_rw[i];
    let dt = clamp(safe_fin(u_sanc_cs.dt_and_time.x), 0.001, 0.05);
    let t = safe_fin(u_sanc_cs.dt_and_time.y);
    let harm = clamp(safe_fin(u_audio.spectral_energy.z), 0.0, 1.0);
    let transient = clamp(safe_fin(u_audio.ballistics.x), 0.0, 1.0);
    let scatter = clamp(safe_fin(u_sanc_cs.tuning.z), 0.25, 1.80);

    var p = m.pos_size.xyz;
    let seed = m.vel_seed.w;
    let curl = curl_noise(p + vec3<f32>(seed * 3.1, seed * 1.7, seed * 2.3), t);
    let acoustic_lift = vec3<f32>(
        sin(t * 1.3 + seed * 12.0) * 0.06 * transient * scatter,
        0.045 + 0.08 * harm,
        cos(t * 0.9 + seed * 9.0) * 0.04 * harm,
    );
    let vel = mix(m.vel_seed.xyz, curl + acoustic_lift, 0.22);
    p += vel * dt;

    // Smooth periodic wrapping inside the sanctuary volume
    if (p.x < -4.25) { p.x = 2.60; }
    if (p.x > 2.85) { p.x = -4.15; }
    if (p.y > 4.45) { p.y = 0.08; }
    if (p.y < 0.05) { p.y = 4.35; }
    if (p.z < -6.60) { p.z = 3.55; }
    if (p.z > 3.70) { p.z = -6.45; }

    // Guard strictly against NaN/Inf
    if (!(p.x == p.x && p.y == p.y && p.z == p.z)) {
        p = vec3<f32>(-1.5, 2.0, -1.5);
    }
    m.pos_size = vec4<f32>(clamp(p, vec3<f32>(-4.5, 0.0, -7.0), vec3<f32>(4.0, 4.6, 4.5)), m.pos_size.w);
    m.vel_seed = vec4<f32>(clamp(vel, vec3<f32>(-1.5), vec3<f32>(1.5)), seed);
    motes_rw[i] = m;
}
