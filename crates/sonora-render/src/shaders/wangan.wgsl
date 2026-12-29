// Nocturnal Tokyo Shuto / Bayshore (Wangan) Expressway Tunnel & Windshield Rain Refraction
// Constant highway cruise velocity (112 km/h = 31.11111 m/s) — ZERO audio modulation on motion.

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
    quality: vec4<f32>,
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

struct WanganUniform {
    // [elapsed_sec, scroll_m, cruise_mps, sodium_phase_01]
    motion: vec4<f32>,
    // [exposure_ev, sodium_glare, 0.0, 0.0]
    tuning: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var<uniform> u_cam: CameraUniform;
@group(1) @binding(1) var t_ibl_env: texture_2d<f32>;
@group(1) @binding(2) var t_brdf_lut: texture_2d<f32>;
@group(1) @binding(3) var s_ibl: sampler;

@group(2) @binding(0) var<uniform> u_wangan: WanganUniform;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

fn tunnel_center_x(z: f32) -> f32 {
    let dz = min(z + 0.42, 0.0);
    return 0.0042 * dz * dz;
}

// ============================================================================
// 1. Curved Shuto / Bayshore Expressway Tunnel (opaque, steady 112 km/h scroll)
// ============================================================================
struct TunnelVsIn {
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>, // u = perimeter [0..1], v = distance from mouth [m]
};
struct TunnelVsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_n: vec3<f32>,
    @location(2) uv: vec2<f32>,
};

@vertex
fn vs_tunnel(in: TunnelVsIn) -> TunnelVsOut {
    var out: TunnelVsOut;
    out.clip = u_cam.view_proj * vec4<f32>(in.pos, 1.0);
    out.world_pos = in.pos;
    out.world_n = normalize(in.normal);
    out.uv = in.uv;
    return out;
}

@fragment
fn fs_tunnel(in: TunnelVsOut) -> @location(0) vec4<f32> {
    let scroll_m = u_wangan.motion.y;
    let s_along = in.uv.y + scroll_m; // constant velocity streaming past
    let xc = tunnel_center_x(in.world_pos.z);
    let lx = in.world_pos.x - xc;
    let ly = in.world_pos.y;
    let V = normalize(u_cam.eye_pos.xyz - in.world_pos);
    let N = normalize(in.world_n);

    // Distance exponential night-tunnel fog
    let dist = max(-in.world_pos.z - 0.42, 0.0);
    let fog_t = 1.0 - exp(-dist * 0.036);
    let fog_col = vec3<f32>(0.038, 0.020, 0.009);

    // High-pressure sodium luminaire palette (2100K warm amber-gold)
    let raw_glare = safe_fin(u_wangan.tuning.y);
    let glare_gain = select(clamp(raw_glare, 0.4, 1.8), 1.0, raw_glare <= 0.01);
    let sodium = vec3<f32>(1.45, 0.62, 0.12) * glare_gain;
    let sodium_hot = vec3<f32>(2.40, 1.32, 0.42) * glare_gain;
    let sodium_pitch = 6.0;
    let p_mod = ((s_along % sodium_pitch) + sodium_pitch) % sodium_pitch;
    let lamp_z = 1.0 - smoothstep(0.18, 0.68, abs(p_mod - 3.0));
    let lamp_wash = 0.38 + 0.62 * exp(-pow((p_mod - 3.0) / 1.85, 2.0));

    var col = vec3<f32>(0.015, 0.016, 0.020);

    // Floor: wet dark asphalt 2-lane roadway with crisp dashes & sodium specular ribbons
    if (N.y > 0.65) {
        let grain = 0.85 + 0.30 * hash21(floor(vec2<f32>(lx * 24.0, s_along * 12.0)));
        let asphalt = vec3<f32>(0.018, 0.018, 0.022) * grain;
        col = asphalt * (0.45 + 1.35 * lamp_wash);

        // Twin lane edge solid white-amber stripes & center dashed divider
        let edge_line = smoothstep(0.09, 0.03, abs(abs(lx) - 3.15));
        let dash_on = step(0.45, ((s_along % 6.0) + 6.0) % 6.0 / 6.0);
        let center_dash = smoothstep(0.09, 0.03, abs(lx + 0.05)) * dash_on;
        let stripe_col = vec3<f32>(0.85, 0.66, 0.38) * (0.55 + 0.85 * lamp_wash);
        col += stripe_col * (edge_line * 0.52 + center_dash * 0.90);

        // Wet asphalt elongated reflections of twin overhead sodium lamps
        for (var side = -1; side <= 1; side += 2) {
            let rx = lx - f32(side) * 1.45;
            let streak_x = exp(-rx * rx * 1.35);
            let wet_ripple = 0.78 + 0.22 * sin(lx * 14.0 + s_along * 0.9);
            col += sodium * streak_x * wet_ripple * (0.24 + 0.68 * lamp_wash) * (1.0 - fog_t * 0.5);
        }

        // Cool-white twin low-beam headlight cone illuminating immediate foreground road
        let cone_z = exp(-max(dist - 2.0, 0.0) * 0.075);
        let cone_x = exp(-lx * lx * 0.22);
        col += vec3<f32>(0.18, 0.22, 0.28) * cone_z * cone_x;
    } else if (N.y < -0.55) {
        // Arched coffered tunnel ceiling with twin recessed 2100K sodium light fixtures
        let rib = smoothstep(0.24, 0.08, abs(p_mod - 0.0));
        let ceil_base = vec3<f32>(0.022, 0.019, 0.018) * (0.55 + 0.45 * rib);
        col = ceil_base * (0.40 + 1.25 * lamp_wash);

        let tube_l = 1.0 - smoothstep(0.14, 0.34, abs(lx + 1.48));
        let tube_r = 1.0 - smoothstep(0.14, 0.34, abs(lx - 1.48));
        let fixture = max(tube_l, tube_r) * lamp_z;
        col += sodium_hot * fixture * 1.85;

        // Warm sodium ceiling halo around each luminaire
        let halo_l = exp(-pow((lx + 1.48) / 1.15, 2.0));
        let halo_r = exp(-pow((lx - 1.48) / 1.15, 2.0));
        col += sodium * max(halo_l, halo_r) * lamp_wash * 0.42;
    } else {
        // Ceramic-tiled tunnel sidewalls with grime darkening near curb & amber safety rail
        let tx = fract(s_along * 2.2);
        let ty = fract(ly * 2.8);
        let mortar = select(1.0, 0.58, tx < 0.05 || ty < 0.06);
        let grime = smoothstep(-0.82, 0.35, ly);
        let tile_col = vec3<f32>(0.095, 0.084, 0.074) * mortar * (0.38 + 0.62 * grime);
        col = tile_col * (0.35 + 1.55 * lamp_wash);

        // Raised concrete curb band & glowing amber reflector pips
        if (ly < -0.50) {
            col = vec3<f32>(0.055, 0.048, 0.042) * (0.5 + 1.1 * lamp_wash);
        } else if (abs(ly + 0.12) < 0.07) {
            col += sodium * (0.35 + 0.55 * lamp_wash);
        }
        let refl_pip = smoothstep(0.08, 0.015, abs(ly - 0.16)) * smoothstep(0.18, 0.04, abs(p_mod - 3.0));
        col += sodium_hot * refl_pip * 1.15;
    }

    // Subtle distant red twin JDM tail-lamps cruising far ahead on the Bayshore bend
    let car_z = -31.0;
    if (in.world_pos.z < -29.0 && in.world_pos.z > -34.0) {
        let car_cx = tunnel_center_x(car_z) + 1.35;
        let dx_l = in.world_pos.x - (car_cx - 0.58);
        let dx_r = in.world_pos.x - (car_cx + 0.58);
        let dy_t = in.world_pos.y - (-0.18);
        let tail_l = exp(-(dx_l * dx_l * 14.0 + dy_t * dy_t * 22.0));
        let tail_r = exp(-(dx_r * dx_r * 14.0 + dy_t * dy_t * 22.0));
        col += vec3<f32>(1.95, 0.08, 0.06) * (tail_l + tail_r) * 0.95;
    }

    // Very subtle view-grazing rim sheen on wet walls
    let ndv = max(dot(N, V), 0.0);
    col += sodium * pow(1.0 - ndv, 4.0) * 0.045 * lamp_wash;

    col = mix(col, fog_col, fog_t);
    return vec4<f32>(max(col * u_cam.quality.x, vec3<f32>(0.0)), 1.0);
}

// ============================================================================
// 2. Overhead 2100K Sodium Volumetric Halo Shafts (additive, v = const)
// ============================================================================
struct GlareVsIn {
    @location(0) pos: vec3<f32>,
    @location(1) uv: vec2<f32>,
};
struct GlareVsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) world_z: f32,
};

@vertex
fn vs_glare(in: GlareVsIn) -> GlareVsOut {
    var out: GlareVsOut;
    out.clip = u_cam.view_proj * vec4<f32>(in.pos, 1.0);
    out.uv = in.uv;
    out.world_z = in.pos.z;
    return out;
}

@fragment
fn fs_glare(in: GlareVsOut) -> @location(0) vec4<f32> {
    let scroll_m = u_wangan.motion.y;
    let s_along = max(-in.world_z - 0.42, 0.0) + scroll_m;
    let p_mod = ((s_along % 6.0) + 6.0) % 6.0;
    let lamp_z = exp(-pow((p_mod - 3.0) / 1.15, 2.0));
    let u_edge = 1.0 - smoothstep(0.05, 0.50, abs(in.uv.x - 0.5));
    let v_fade = smoothstep(0.0, 0.14, in.uv.y) * (1.0 - smoothstep(0.25, 1.0, in.uv.y));
    let dist_fade = smoothstep(1.2, 5.5, -in.world_z) * exp(-max(-in.world_z - 8.0, 0.0) * 0.045);
    let raw_glare = safe_fin(u_wangan.tuning.y);
    let glare_gain = select(clamp(raw_glare, 0.4, 1.8), 1.0, raw_glare <= 0.01);
    let intensity = 0.22 * lamp_z * u_edge * v_fade * dist_fade * glare_gain;
    let sodium = vec3<f32>(1.45, 0.62, 0.13);
    return vec4<f32>(sodium * intensity * u_cam.quality.x, intensity);
}

// ============================================================================
// 3. Raked Windshield Raindrop Streaks & Soft Sodium Refraction
// ============================================================================
struct GlassVsIn {
    @location(0) pos: vec3<f32>,
    @location(1) uv: vec2<f32>,
};
struct GlassVsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) world_pos: vec3<f32>,
};

@vertex
fn vs_windshield(in: GlassVsIn) -> GlassVsOut {
    var out: GlassVsOut;
    out.clip = u_cam.view_proj * vec4<f32>(in.pos, 1.0);
    out.uv = in.uv;
    out.world_pos = in.pos;
    return out;
}

@fragment
fn fs_windshield(in: GlassVsOut) -> @location(0) vec4<f32> {
    let t = u_wangan.motion.x;
    let phase = u_wangan.motion.w;
    let uv = in.uv;

    // Slipstream shears rain upward & slightly outward from center at 112 km/h
    let dir_x = (uv.x - 0.5) * 0.42;
    let shear_uv = vec2<f32>(uv.x + dir_x * (1.0 - uv.y), uv.y - t * 0.72);

    // Layer 1: fine diagonal highway rain streaks
    let cell1 = vec2<f32>(58.0, 9.5);
    let g1 = shear_uv * cell1;
    let id1 = floor(g1);
    let f1 = fract(g1);
    let rnd1 = hash21(id1);
    let dx1 = f1.x - (0.2 + 0.6 * rnd1);
    let streak1 = smoothstep(0.055, 0.010, abs(dx1))
        * smoothstep(0.08, 0.30, f1.y)
        * (1.0 - smoothstep(0.50, 0.94, f1.y))
        * step(0.68, rnd1);

    // Layer 2: subtle tiny raindrop beads softly catching warm 2100K sodium light
    let cell2 = vec2<f32>(34.0, 18.0);
    let g2 = vec2<f32>(uv.x * cell2.x + dir_x * 2.2, (uv.y - t * 0.22) * cell2.y);
    let id2 = floor(g2);
    let f2 = fract(g2);
    let rnd2 = hash21(id2 + vec2<f32>(17.3, 9.1));
    let drop_c = vec2<f32>(0.25 + 0.5 * rnd2, 0.25 + 0.5 * fract(rnd2 * 13.7));
    let dd = (f2 - drop_c) * vec2<f32>(1.0, 0.72);
    let bead = (1.0 - smoothstep(0.04, 0.11, length(dd))) * step(0.80, rnd2);

    // Warm sodium lamp sweep + subtle cyan dash reflection tint along lower glass edge
    let raw_glare = safe_fin(u_wangan.tuning.y);
    let glare_gain = select(clamp(raw_glare, 0.4, 1.8), 1.0, raw_glare <= 0.01);
    let sweep = 0.52 + 0.48 * pow(0.5 + 0.5 * cos(phase * 6.2831853), 2.0);
    let sodium_col = vec3<f32>(1.45, 0.74, 0.22) * (0.55 + 0.65 * sweep) * glare_gain;
    let vfd_refl = vec3<f32>(0.212, 0.973, 0.784)
        * exp(-pow((uv.x - 0.42) * 5.2, 2.0))
        * smoothstep(0.38, 0.0, uv.y)
        * (0.07 + 0.06 * clamp(u_audio.spectral_energy.y, 0.0, 1.0));

    let edge_dark = smoothstep(0.0, 0.06, uv.x) * smoothstep(1.0, 0.94, uv.x);
    let rain_alpha = clamp((streak1 * 0.14 + bead * 0.19) * edge_dark, 0.0, 0.34);
    let tint_col = sodium_col * (streak1 * 0.65 + bead * 0.85) + vfd_refl + vec3<f32>(0.015, 0.02, 0.035);
    let final_alpha = clamp(0.035 + rain_alpha, 0.03, 0.36);

    return vec4<f32>(max(tint_col * u_cam.quality.x, vec3<f32>(0.0)), final_alpha);
}
