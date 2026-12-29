struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

struct CameraUniform {
    view_proj: mat4x4<f32>,
    eye_pos: vec4<f32>,
    quality: vec4<f32>,        // [exposure, mode_warmth, time_sec, msaa_samples]
    bounce_pos: vec4<f32>,     // [emitter_x, emitter_y, emitter_z, falloff_radius_m]
    bounce_color: vec4<f32>,   // [linear_r, linear_g, linear_b, bounce_power]
    bounce_rect: vec4<f32>,    // [disp_half_w, disp_half_h, disp_z_front, console_bottom_y]
    chassis_foot: vec4<f32>,   // [foot_cx, foot_cz, foot_half_w, foot_half_d]
    plinth_albedo: vec4<f32>,  // [albedo_r, albedo_g, albedo_b, roughness]
    stage_key: vec4<f32>,      // [key_r, key_g, key_b, plinth_clearcoat]
    stage_rim: vec4<f32>,      // [rim_r, rim_g, rim_b, plinth_metallic]
    stage_fill_ibl: vec4<f32>, // [fill_r, fill_g, fill_b, ibl_ambient_mult]
    stage_ibl_tint: vec4<f32>, // [ibl_r, ibl_g, ibl_b, walnut_weight]
    stage_fx: vec4<f32>,       // [titanium_weight, oled_weight, ceremony_anode_gain, ceremony_filament_680nm]
    explode_vec: vec4<f32>,    // [axis_x, axis_y, axis_z, explode_t]
};

@group(1) @binding(0) var<uniform> u_cam: CameraUniform;
@group(1) @binding(1) var t_ibl_env: texture_2d<f32>;
@group(1) @binding(2) var t_brdf_lut: texture_2d<f32>;
@group(1) @binding(3) var s_ibl: sampler;

struct MaterialUniform {
    base_color_factor: vec4<f32>,
    emissive_factor: vec4<f32>, // .w = use_display_tex (0=pbr, 1=display, 2=backlit, 3=sculpture, 4=mercury)
    pbr_flags: vec4<f32>,       // [metallic_f, roughness_f, anisotropy, clearcoat]
    glass_flags: vec4<f32>,     // [is_glass, tier_explode_m, clearcoat_rough, ibl_intensity]
};

@group(2) @binding(0) var<uniform> u_mat: MaterialUniform;
@group(2) @binding(1) var t_albedo_rough: texture_2d<f32>;
@group(2) @binding(2) var t_normal_metal_ao: texture_2d<f32>;
@group(2) @binding(3) var t_display: texture_2d<f32>;
@group(2) @binding(4) var s_mat: sampler;

struct VsIn {
    @location(0) pos: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) tangent: vec4<f32>,
    @location(3) uv: vec2<f32>,
    // Per-instance attributes (single-draw-call instancing)
    @location(4) i_col0: vec4<f32>,
    @location(5) i_col1: vec4<f32>,
    @location(6) i_col2: vec4<f32>,
    @location(7) i_col3: vec4<f32>,
    @location(8) i_params: vec4<f32>, // [emissive_boost, active_glow, role (0=std,1=rotZ,2=rotX,3=plinth), r_outer_m]
};

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_n: vec3<f32>,
    @location(2) world_t: vec3<f32>,
    @location(3) world_b: vec3<f32>,
    @location(4) uv: vec2<f32>,
    @location(5) i_params: vec4<f32>,
    @location(6) local_pos: vec3<f32>,
    @location(7) local_n: vec3<f32>,
    @location(8) obj_basis_t: vec3<f32>,
    @location(9) obj_basis_b: vec3<f32>,
};

fn safe_normalize(v: vec3<f32>, fallback: vec3<f32>) -> vec3<f32> {
    let l2 = dot(v, v);
    if (l2 > 1.0e-10) {
        return v * inverseSqrt(l2);
    }
    return fallback;
}

@vertex
fn vs_main(in: VsIn) -> VsOut {
    let model = mat4x4<f32>(in.i_col0, in.i_col1, in.i_col2, in.i_col3);
    let explode_disp = u_cam.explode_vec.xyz * (u_cam.explode_vec.w * u_mat.glass_flags.y);
    let wp = model * vec4<f32>(in.pos, 1.0) + vec4<f32>(explode_disp, 0.0);
    let nmat = mat3x3<f32>(model[0].xyz, model[1].xyz, model[2].xyz);
    let wn = safe_normalize(nmat * in.normal, vec3<f32>(0.0, 0.0, 1.0));
    let wt = safe_normalize(nmat * in.tangent.xyz, vec3<f32>(1.0, 0.0, 0.0));
    let wb = cross(wn, wt) * in.tangent.w;

    // Pass instance-local X/Y (or Y/Z for side-mounted thumbwheels) axes into world space
    // so conic lathe sunburst highlights rotate authentically with knob rotation.
    let role = in.i_params.z;
    let is_rot_x = role > 1.5 && role < 2.5;
    let bt_local = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), is_rot_x);
    let bb_local = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), is_rot_x);

    var out: VsOut;
    out.clip_pos = u_cam.view_proj * wp;
    out.world_pos = wp.xyz;
    out.world_n = wn;
    out.world_t = wt;
    out.world_b = wb;
    out.uv = in.uv;
    out.i_params = in.i_params;
    out.local_pos = in.pos;
    out.local_n = in.normal;
    out.obj_basis_t = safe_normalize(nmat * bt_local, vec3<f32>(1.0, 0.0, 0.0));
    out.obj_basis_b = safe_normalize(nmat * bb_local, vec3<f32>(0.0, 1.0, 0.0));
    return out;
}

fn dir_to_equirect(d: vec3<f32>) -> vec2<f32> {
    let u = atan2(d.x, d.z) * (0.5 / 3.14159265) + 0.5;
    let v = acos(clamp(d.y, -1.0, 1.0)) / 3.14159265;
    return vec2<f32>(u, v);
}

fn distribution_ggx(ndh: f32, r: f32) -> f32 {
    let a = r * r;
    let a2 = a * a;
    let d = ndh * ndh * (a2 - 1.0) + 1.0;
    return a2 / max(3.14159265 * d * d, 1.0e-5);
}

fn fresnel_schlick(cos_t: f32, f0: vec3<f32>) -> vec3<f32> {
    return f0 + (1.0 - f0) * pow(clamp(1.0 - cos_t, 0.0, 1.0), 5.0);
}

// Branchless NaN-proof orthonormal tangent frame (Duff/Frisvad fallback for degenerate dot=0 / dot=1).
fn make_safe_tangent(n: vec3<f32>, t_hint: vec3<f32>) -> vec3<f32> {
    let proj = t_hint - n * dot(n, t_hint);
    let l2 = dot(proj, proj);
    if (l2 > 1.0e-8) {
        return proj * inverseSqrt(l2);
    }
    let fb_up = select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(0.0, 1.0, 0.0), abs(n.z) >= 0.999);
    return safe_normalize(cross(fb_up, n), vec3<f32>(1.0, 0.0, 0.0));
}

// Analytic 138 nm MgF2 quarter-wave thin-film Airy Fresnel interference (n1=1.38, n2=1.88).
// Returns (spectral_rgb_reflectance, secondary_inner_wall_ghost_weight <= 0.030).
fn eval_mgf2_thin_film(cos_theta0: f32) -> vec4<f32> {
    let c0 = clamp(cos_theta0, 0.001, 1.0);
    let n1 = 1.38;
    let n2 = 1.88;
    let d_nm = 138.0;
    let s2 = max(1.0 - c0 * c0, 0.0);
    let c1 = sqrt(max(1.0 - s2 / (n1 * n1), 1.0e-4));
    let c2 = sqrt(max(1.0 - s2 / (n2 * n2), 1.0e-4));

    let rs01 = (c0 - n1 * c1) / max(c0 + n1 * c1, 1.0e-5);
    let rp01 = (n1 * c0 - c1) / max(n1 * c0 + c1, 1.0e-5);
    let rs12 = (n1 * c1 - n2 * c2) / max(n1 * c1 + n2 * c2, 1.0e-5);
    let rp12 = (n2 * c1 - n1 * c2) / max(n2 * c1 + n1 * c2, 1.0e-5);

    let phase_k = 4.0 * 3.14159265 * n1 * d_nm * c1;
    let delta = vec3<f32>(phase_k / 650.0, phase_k / 540.0, phase_k / 465.0);
    let cd = cos(delta);

    let rs01_2 = rs01 * rs01;
    let rs12_2 = rs12 * rs12;
    let rp01_2 = rp01 * rp01;
    let rp12_2 = rp12 * rp12;

    let rs = (vec3<f32>(rs01_2 + rs12_2) + 2.0 * rs01 * rs12 * cd)
        / max(vec3<f32>(1.0 + rs01_2 * rs12_2) + 2.0 * rs01 * rs12 * cd, vec3<f32>(1.0e-5));
    let rp = (vec3<f32>(rp01_2 + rp12_2) + 2.0 * rp01 * rp12 * cd)
        / max(vec3<f32>(1.0 + rp01_2 * rp12_2) + 2.0 * rp01 * rp12 * cd, vec3<f32>(1.0e-5));
    let r_airy = clamp(0.5 * (rs + rp), vec3<f32>(0.0), vec3<f32>(1.0));
    let ghost_w = clamp(0.010 + 0.020 * pow(clamp(1.0 - c2, 0.0, 1.0), 4.0), 0.0, 0.030);
    return vec4<f32>(r_airy, ghost_w);
}

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(127.1, 311.7));
    p += dot(p, p + 34.57);
    return fract(p.x * p.y);
}

fn value_noise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2<f32>(1.0, 0.0));
    let c = hash21(i + vec2<f32>(0.0, 1.0));
    let d = hash21(i + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn eval_aniso_ggx_ndf(ndh: f32, tdh: f32, bdh: f32, ax: f32, ay: f32) -> f32 {
    let denom = (tdh * tdh) / max(ax * ax, 1.0e-4)
        + (bdh * bdh) / max(ay * ay, 1.0e-4)
        + ndh * ndh;
    return 1.0 / max(3.14159265 * ax * ay * denom * denom, 1.0e-5);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let ar = textureSample(t_albedo_rough, s_mat, in.uv);
    let nm = textureSample(t_normal_metal_ao, s_mat, in.uv);

    let role = in.i_params.z;
    let is_rot_z = role > 0.5 && role < 1.5;
    let is_rot_x = role > 1.5 && role < 2.5;
    let is_rotary = is_rot_z || is_rot_x;
    let is_plinth = role > 2.5 && role < 3.5;

    let sanctuary_mode = u_cam.quality.y > 1.5 && u_cam.quality.y < 3.5;
    let wangan_mode = u_cam.quality.y > 3.5;
    let studio_mode = !sanctuary_mode && !wangan_mode;

    var base_color = ar.rgb * u_mat.base_color_factor.rgb;
    var roughness = clamp(ar.a * u_mat.pbr_flags.y, 0.035, 0.98);
    var metallic = clamp(nm.b * u_mat.pbr_flags.x, 0.0, 1.0);
    let ao = clamp(nm.a, 0.15, 1.0);

    // Reconstruct tangent-space normal from RG packed normal map
    let n_xy = nm.rg * 2.0 - 1.0;
    let n_z = sqrt(max(1.0 - dot(n_xy, n_xy), 0.0));
    let n_geom = safe_normalize(in.world_n, vec3<f32>(0.0, 0.0, 1.0));
    var N = safe_normalize(
        n_geom * n_z + in.world_t * n_xy.x * 0.45 + in.world_b * n_xy.y * 0.45,
        n_geom,
    );
    let V = safe_normalize(u_cam.eye_pos.xyz - in.world_pos, vec3<f32>(0.0, 0.0, 1.0));
    var ndv = max(dot(N, V), 0.001);

    let ceremony_gain = clamp(u_cam.stage_fx.z, 0.0, 1.0);
    let ceremony_fil = clamp(u_cam.stage_fx.w, 0.0, 1.0);
    let ibl_tint = select(vec3<f32>(1.0), u_cam.stage_ibl_tint.rgb, studio_mode);
    let ibl_mood_mult = select(1.0, u_cam.stage_fill_ibl.w, studio_mode);

    // Live hardware display emissive path (VFD / OEL / CRT / TFT)
    if (u_mat.emissive_factor.w > 0.5 && u_mat.emissive_factor.w < 1.5) {
        let disp = textureSample(t_display, s_mat, in.uv).rgb;
        let pulse = 1.0 + 0.06 * u_audio.ballistics.x;
        let glass_f = pow(1.0 - ndv, 4.0) * 0.18;
        let refl_col = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(reflect(-V, N)), 1.0).rgb
            * ibl_tint * ibl_mood_mult;
        // 420 ms Power-On Ceremony: 680 nm horizontal warm cathode filaments before anode charge sweep
        let fil_lines = 0.55 + 0.45 * pow(0.5 + 0.5 * cos(in.uv.y * 37.699), 2.0);
        let fil_edge = smoothstep(0.03, 0.14, in.uv.x) * (1.0 - smoothstep(0.86, 0.97, in.uv.x));
        let fil_glow = vec3<f32>(0.095, 0.011, 0.002) * ceremony_fil * fil_lines * fil_edge;
        return vec4<f32>(disp * pulse * 1.15 * ceremony_gain + fil_glow + refl_col * glass_f, 1.0);
    }

    // Calm, rock-steady backlit analog instrument dials (zero audio modulation!)
    if (u_mat.emissive_factor.w > 1.5 && u_mat.emissive_factor.w < 2.5) {
        let glass_f = pow(1.0 - ndv, 4.0) * 0.14;
        let refl_col = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(reflect(-V, N)), 1.4).rgb
            * ibl_tint * ibl_mood_mult;
        let dial = base_color * (0.28 + u_mat.emissive_factor.rgb * 1.45 * mix(0.25, 1.0, ceremony_gain));
        return vec4<f32>(dial + refl_col * glass_f, 1.0);
    }

    // 3D articulated specular liquid-mercury metallic meniscus ribs (metallic=1.0, roughness=0.04)
    if (u_mat.emissive_factor.w > 3.5) {
        let u_band = clamp(in.i_params.x, 0.01, 0.99);
        let level_v = clamp(in.i_params.y, 0.0, 1.0);
        let crest_v = clamp(in.i_params.z, 0.0, 1.0);
        let wave_slope = clamp(in.i_params.w, -2.5, 2.5);
        let n_m = safe_normalize(vec3<f32>(N.x - wave_slope * 0.75, max(N.y, 0.06), N.z), N);
        let ndv_m = max(dot(n_m, V), 0.001);
        let r_m = reflect(-V, n_m);

        let f0_m = vec3<f32>(0.80, 0.82, 0.85);
        let f_m = fresnel_schlick(ndv_m, f0_m);
        let pref_m = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(r_m), 0.16).rgb * ibl_tint * ibl_mood_mult;

        let strip_a = smoothstep(0.35, 0.52, r_m.y)
            * (1.0 - smoothstep(0.14, 0.34, abs(r_m.z - 0.18)))
            * (1.0 - smoothstep(0.75, 0.98, abs(r_m.x)));
        let strip_b = smoothstep(0.42, 0.62, r_m.y)
            * (1.0 - smoothstep(0.12, 0.28, abs(r_m.z + 0.36)))
            * (1.0 - smoothstep(0.72, 0.95, abs(r_m.x)));
        let softbox = vec3<f32>(1.00, 1.01, 1.03) * (strip_a * 2.10 + strip_b * 1.45) * max(ibl_mood_mult, 0.25);

        let lk_m = normalize(vec3<f32>(0.68, 0.54, 0.50));
        let lr_m = normalize(vec3<f32>(-0.78, 0.32, -0.45));
        let lf_m = normalize(vec3<f32>(0.0, 0.18, 0.98));
        let hk_m = safe_normalize(V + lk_m, n_m);
        let hr_m = safe_normalize(V + lr_m, n_m);
        let hf_m = safe_normalize(V + lf_m, n_m);
        let spec_m =
            vec3<f32>(1.00, 0.98, 0.95) * distribution_ggx(max(dot(n_m, hk_m), 0.0), 0.04) * 0.14
            + vec3<f32>(0.78, 0.90, 1.04) * distribution_ggx(max(dot(n_m, hr_m), 0.0), 0.045) * 0.10
            + vec3<f32>(0.90, 0.94, 0.98) * distribution_ggx(max(dot(n_m, hf_m), 0.0), 0.055) * 0.06;

        let trough_ao = 0.38 + 0.62 * smoothstep(0.0, 0.75, level_v + 0.35 * max(n_m.y, 0.0));
        let rim_lut = textureSampleLevel(
            t_display,
            s_mat,
            vec2<f32>(u_band, clamp(1.0 - in.uv.y, 0.04, 0.96)),
            0.0,
        ).rgb * ceremony_gain;
        let fres_rim = pow(1.0 - ndv_m, 3.6);
        let mercury_hdr =
            ((pref_m * 1.18 + softbox) * f_m + spec_m * f_m) * trough_ao
            + vec3<f32>(0.88, 0.91, 0.96) * crest_v * 0.22 * smoothstep(0.55, 0.96, n_m.y)
            + rim_lut * fres_rim * 0.58;
        return vec4<f32>(max(mercury_hdr * u_cam.quality.x, vec3<f32>(0.0)), 1.0);
    }

    // 3D articulated RTA sculpture emitters (sapphire prisms, diamond peak caps, Planckian tungsten filaments)
    if (u_mat.emissive_factor.w > 2.5) {
        let u_band = clamp(in.i_params.x, 0.01, 0.99);
        let level_v = clamp(in.i_params.y, 0.0, 1.0);
        let emitter_mode = in.i_params.z;
        let disp_rad = textureSampleLevel(
            t_display,
            s_mat,
            vec2<f32>(u_band, clamp(1.0 - in.uv.y, 0.03, 0.97)),
            0.0,
        ).rgb * mix(0.15, 1.0, ceremony_gain);
        let l_key_e = normalize(vec3<f32>(0.68, 0.54, 0.50));
        let l_rim_e = normalize(vec3<f32>(-0.78, 0.32, -0.45));
        let hk = safe_normalize(V + l_key_e, N);
        let hr = safe_normalize(V + l_rim_e, N);
        let spec_k = distribution_ggx(max(dot(N, hk), 0.0), select(0.11, 0.22, emitter_mode > 1.5)) * 0.22;
        let spec_r = distribution_ggx(max(dot(N, hr), 0.0), select(0.14, 0.26, emitter_mode > 1.5)) * 0.14;
        let refl_col = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(reflect(-V, N)), 0.6).rgb
            * ibl_tint * ibl_mood_mult;
        let fres_e = pow(1.0 - ndv, 3.0);
        let core_w = 0.55 + 0.45 * ndv;
        var sc_hdr = disp_rad * core_w;
        if (emitter_mode > 1.5) {
            let axial = sin(clamp(in.uv.y, 0.0, 1.0) * 3.14159265);
            let coil = 0.72 + 0.28 * pow(max(axial, 0.0), 0.65);
            let temp_glow = 0.45 + 1.55 * level_v;
            sc_hdr = disp_rad * coil * temp_glow + refl_col * fres_e * 0.08;
        } else if (emitter_mode > 0.5) {
            let ice_rim = vec3<f32>(0.62, 0.94, 1.00) * (0.35 + 1.25 * fres_e) * mix(0.25, 1.0, ceremony_gain);
            sc_hdr = disp_rad * (1.25 + 0.75 * level_v) + ice_rim + refl_col * (0.18 + 0.45 * fres_e) + vec3<f32>(spec_k + spec_r);
        } else {
            let facet = 0.72 + 0.28 * max(dot(N, l_key_e), 0.0) + 0.16 * max(dot(N, l_rim_e), 0.0);
            let sss_rim = vec3<f32>(0.14, 0.68, 1.00) * fres_e * (0.45 + 0.85 * level_v) * mix(0.25, 1.0, ceremony_gain);
            sc_hdr = disp_rad * facet * (0.95 + 0.55 * level_v) + sss_rim + refl_col * (0.08 + 0.28 * fres_e) + vec3<f32>(spec_k + spec_r) * 0.65;
        }
        return vec4<f32>(max(sc_hdr * u_cam.quality.x, vec3<f32>(0.0)), 1.0);
    }

    // Breakthrough 1: Quarter-wave 138 nm MgF2 thin-film AR glass + <= 3.0% inner-wall ghost reflection.
    // Uses PREMULTIPLIED_ALPHA_BLENDING with neutral scalar smoke absorption so underlying display chroma
    // is NEVER tinted or attenuated at grazing Askew angles.
    if (u_mat.glass_flags.x > 0.5) {
        let R = reflect(-V, N);
        let mgf2 = eval_mgf2_thin_film(ndv);
        let f_mgf2 = mgf2.rgb;
        let ghost_w = mgf2.a; // strictly <= 0.030

        // True quarter-wave AR destructive interference near normal/moderate angles (<= 34 deg),
        // rising smoothly at steep Askew grazing angles (40..70 deg) with emerald-cyan -> violet-magenta shift.
        let ar_env = 0.045 + 0.955 * pow(smoothstep(0.84, 0.34, ndv), 1.35);
        let graze_t = smoothstep(0.91, 0.42, ndv);
        let ar_hue = mix(vec3<f32>(0.18, 0.92, 0.78), vec3<f32>(0.76, 0.24, 0.98), graze_t);
        let coat_chroma = mix(f_mgf2 * 1.25, ar_hue * max(f_mgf2.b, 0.025), 0.58);

        // Soft-compress 6.5-nit HDR softbox peaks on AR glass so bright hotspots stay dimensional
        // without veiling underlying ruby/emerald/blue CRT & TFT phosphor traces.
        let ibl_raw = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(R), 0.30).rgb
            * ibl_tint * max(ibl_mood_mult, 0.22);
        let ibl_outer = ibl_raw / (vec3<f32>(1.0) + ibl_raw * 0.95);

        // Soft overhead studio light-bar reflection sweeping cleanly across curved/flat glass
        let strip_1 = smoothstep(0.18, 0.42, R.y)
            * (1.0 - smoothstep(0.18, 0.48, abs(R.x - 0.16)))
            * (1.0 - smoothstep(0.35, 0.85, abs(R.z - 0.28)));
        let strip_2 = smoothstep(-0.08, 0.22, R.y)
            * (1.0 - smoothstep(0.12, 0.34, abs(R.x + 0.46)));
        let bar_lum = (strip_1 * 0.42 + strip_2 * 0.20) * max(ibl_mood_mult, 0.25);

        // Subtle secondary inner-wall ghost reflection offset along refracted slab thickness (<= 3.0%)
        let eta = 1.0 / 1.52;
        let refr_dir = refract(-V, N, eta);
        let R_ghost = safe_normalize(R + (refr_dir + V) * 0.22 + vec3<f32>(0.0, -0.028, 0.0), R);
        let ibl_g_raw = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(R_ghost), 0.65).rgb
            * ibl_tint * max(ibl_mood_mult, 0.20);
        let ibl_ghost = ibl_g_raw / (vec3<f32>(1.0) + ibl_g_raw * 1.10);

        let refl_outer = (ibl_outer * 0.50 + vec3<f32>(bar_lum)) * coat_chroma * (0.36 * ar_env);
        let refl_ghost = (ibl_ghost + vec3<f32>(strip_1 * 0.30)) * (ghost_w * ar_env * 0.45);
        let additive_refl = refl_outer + refl_ghost;

        // Strictly neutral scalar smoke alpha (never attenuating chroma)
        let smoke_a = clamp(u_mat.base_color_factor.a * 0.08, 0.010, 0.032);
        return vec4<f32>(max(additive_refl * u_cam.quality.x, vec3<f32>(0.0)), smoke_a);
    }

    // Calibrated Studio Plinth procedural material crossfade & contact-hardening shadow/AO
    var aniso = u_mat.pbr_flags.z;
    var clearcoat = u_mat.pbr_flags.w;
    var cc_rough = clamp(u_mat.glass_flags.z, 0.04, 0.45);
    let ibl_scale = u_mat.glass_flags.w;
    var plinth_contact_ao = 1.0;

    let walnut_w = clamp(u_cam.stage_ibl_tint.w, 0.0, 1.0);
    let titanium_w = clamp(u_cam.stage_fx.x, 0.0, 1.0);
    let oled_w = clamp(u_cam.stage_fx.y, 0.0, 1.0);

    var plinth_ao = ao;
    var plinth_wall_shade = 1.0;
    if (is_plinth && studio_mode) {
        // Use clean geometric normals & unoccluded baked AO so split baked-bench slabs
        // never leak chassis brush lines or silkscreen watermarks onto studio plinths.
        N = n_geom;
        ndv = max(dot(N, V), 0.001);
        plinth_ao = 1.0;

        let side_wall = 1.0 - smoothstep(0.15, 0.65, abs(n_geom.y));
        let px = in.world_pos.x;
        let pz = in.world_pos.z;
        let pz_g = pz + in.world_pos.y * side_wall * 1.35;

        // 0: Obsidian Reference Slate micro-mineral basalt grain
        let slate_n = value_noise(vec2<f32>(px * 42.0, pz_g * 42.0)) * 0.65
            + value_noise(vec2<f32>(px * 115.0 + 3.1, pz_g * 115.0 - 1.7)) * 0.35;
        let slate_mod = mix(0.80, 1.24, slate_n);

        // 1: Kissaten Walnut longitudinal heartwood & cathedral grain
        let warp = value_noise(vec2<f32>(px * 6.5, pz_g * 24.0)) * 2.2
            + value_noise(vec2<f32>(px * 18.0 + 4.0, pz_g * 62.0)) * 0.45;
        let ring = 0.5 + 0.5 * sin(pz_g * 145.0 + warp * 4.8 + px * 5.2);
        let pore = value_noise(vec2<f32>(px * 28.0, pz_g * 240.0));
        let walnut_mod = mix(0.42, 1.48, ring * 0.72 + pore * 0.28);

        // 2: Cleanroom Titanium bead-blasted micro-grain + subtle 60 mm metrology datum grid
        let ti_n = value_noise(vec2<f32>(px * 180.0, pz_g * 95.0));
        let gx = abs(fract(px / 0.060 + 0.5) - 0.5) * 0.060;
        let gz = abs(fract(pz / 0.060 + 0.5) - 0.5) * 0.060;
        let grid_line = (1.0 - smoothstep(0.00025, 0.00095, min(gx, gz))) * smoothstep(0.5, 0.9, n_geom.y);
        let ti_mod = mix(0.90, 1.12, ti_n) * (1.0 - 0.16 * grid_line);

        // 3: Pure OLED Midnight Void ultra-matte obsidian
        let oled_mod = mix(0.82, 1.10, slate_n);

        let obsidian_w = max(1.0 - walnut_w - titanium_w - oled_w, 0.0);
        let grain_mod = slate_mod * obsidian_w + walnut_mod * walnut_w + ti_mod * titanium_w + oled_mod * oled_w;
        let eff_grain = mix(grain_mod, 0.82, side_wall * 0.68);

        base_color = u_cam.plinth_albedo.rgb * eff_grain;
        roughness = clamp(
            u_cam.plinth_albedo.a
                + (pore - 0.5) * 0.16 * walnut_w
                + (0.04 * (1.0 - ti_n)) * titanium_w
                + 0.08 * grid_line * titanium_w,
            0.12,
            0.96,
        );
        roughness = mix(roughness, max(roughness, 0.80), side_wall);
        metallic = clamp(u_cam.stage_rim.w, 0.0, 0.95);
        clearcoat = clamp(u_cam.stage_key.w, 0.0, 1.0) * (1.0 - side_wall * 0.92);
        cc_rough = mix(0.26, 0.14, walnut_w);
        aniso = titanium_w * 0.55;
        plinth_wall_shade = mix(1.0, 0.28, side_wall);

        // Contact-hardening shadow & AO beneath the console footprint (slightly offset opposite key light)
        let f_cx = u_cam.chassis_foot.x;
        let f_cz = u_cam.chassis_foot.y;
        let f_hw = max(u_cam.chassis_foot.z, 0.05);
        let f_hd = max(u_cam.chassis_foot.w, 0.03);
        let q_core = vec2<f32>(abs(px - f_cx) - f_hw, abs(pz - f_cz) - f_hd);
        let d_core = length(max(q_core, vec2<f32>(0.0))) + min(max(q_core.x, q_core.y), 0.0);
        let q_pen = vec2<f32>(abs(px - (f_cx - 0.016)) - (f_hw + 0.008), abs(pz - (f_cz - 0.010)) - (f_hd + 0.008));
        let d_pen = length(max(q_pen, vec2<f32>(0.0))) + min(max(q_pen.x, q_pen.y), 0.0);

        let top_mask = smoothstep(0.45, 0.85, n_geom.y);
        let umbra = smoothstep(-0.004, 0.018, d_core);
        let penumbra = smoothstep(-0.006, 0.072, d_pen);
        let raw_ao = mix(0.09, 1.0, umbra * 0.58 + penumbra * 0.42);
        plinth_contact_ao = mix(1.0, raw_ao, top_mask);
    }

    // Breakthrough 2: Conic Lathe-Turned Knob Sunburst vs. Horizontal Hairline Fascia GGX Anisotropy
    let chamfer_mask = smoothstep(0.92, 0.72, max(abs(n_geom.x), max(abs(n_geom.y), abs(n_geom.z))));
    var T = make_safe_tangent(N, in.world_t);
    var B = safe_normalize(cross(N, T), vec3<f32>(0.0, 1.0, 0.0));
    var ax = max(roughness * (1.0 - aniso * 0.72), 0.04);
    var ay = max(roughness * (1.0 + aniso * 0.85), 0.06);
    var aniso_blend = clamp(aniso * metallic, 0.0, 1.0);

    if (is_rotary && metallic > 0.32) {
        let lp_u = select(in.local_pos.x, in.local_pos.y, is_rot_x);
        let lp_v = select(in.local_pos.y, in.local_pos.z, is_rot_x);
        let r_len = length(vec2<f32>(lp_u, lp_v));
        let r_outer = max(in.i_params.w, 0.006);
        let r_norm = clamp(r_len / r_outer, 0.0, 1.2);
        let is_face = select(abs(in.local_n.z) > 0.55, abs(in.local_n.x) > 0.55, is_rot_x);

        if (is_face) {
            let safe_r = max(r_len, 1.0e-5);
            let rad_2 = vec2<f32>(lp_u, lp_v) / safe_r;
            // Azimuthal polar tangent around control rotation axis for authentic 4-spoke lathe sunburst
            let az_world = safe_normalize(
                -rad_2.y * in.obj_basis_t + rad_2.x * in.obj_basis_b,
                in.obj_basis_t,
            );
            let rad_world = safe_normalize(
                rad_2.x * in.obj_basis_t + rad_2.y * in.obj_basis_b,
                in.obj_basis_b,
            );
            T = make_safe_tangent(N, az_world);
            B = safe_normalize(cross(N, T), rad_world);

            let crown_mask = smoothstep(0.0007, 0.0022, r_len) * (1.0 - smoothstep(0.84, 0.94, r_norm));
            let lathe_groove = 0.5 + 0.5 * sin(r_len * 3600.0);
            // Subtle conic normal tilt + spindle-chuck micro-cant keeps 4-spoke highlight sweeping with knob rotation
            let chuck_cant = in.obj_basis_b * (0.048 * crown_mask);
            N = safe_normalize(N + rad_world * (0.055 * crown_mask) + chuck_cant, N);
            ndv = max(dot(N, V), 0.001);

            // Machined 12-o'clock radial index groove rotating physically in knob-local coordinates
            let idx_w = max(0.052 * r_outer, 0.00045);
            let idx_r = lp_v / r_outer;
            let idx_slot = (1.0 - smoothstep(idx_w * 0.55, idx_w * 1.15, abs(lp_u)))
                * smoothstep(0.36, 0.44, idx_r)
                * (1.0 - smoothstep(0.86, 0.93, idx_r));
            let base_luma = dot(base_color, vec3<f32>(0.333, 0.334, 0.333));
            let idx_col = mix(vec3<f32>(0.84, 0.87, 0.92), vec3<f32>(0.06, 0.07, 0.09), step(0.35, base_luma));
            base_color = mix(base_color, idx_col, idx_slot * 0.72);
            roughness = mix(roughness, 0.09, idx_slot * 0.5);

            let r_crown = clamp(roughness * mix(0.82, 1.02, lathe_groove), 0.14, 0.36);
            ax = mix(max(roughness, 0.065), max(r_crown * 0.22, 0.042), crown_mask);
            ay = mix(max(roughness, 0.065), max(r_crown * 1.85, 0.40), crown_mask);
            aniso_blend = mix(aniso_blend, 0.94, crown_mask);

            // Outer 0.4 mm diamond-cut chamfer rim glint
            if (r_norm >= 0.89) {
                roughness = min(roughness, 0.075);
                ax = 0.065;
                ay = 0.075;
                aniso_blend = 0.15;
            }
        } else {
            // Cylindrical knurled skirt brushed circumferentially
            let safe_r = max(r_len, 1.0e-5);
            let rad_2 = vec2<f32>(lp_u, lp_v) / safe_r;
            let az_world = safe_normalize(
                -rad_2.y * in.obj_basis_t + rad_2.x * in.obj_basis_b,
                in.obj_basis_t,
            );
            T = make_safe_tangent(N, az_world);
            B = safe_normalize(cross(N, T), in.world_b);
            ax = max(roughness * 0.35, 0.05);
            ay = max(roughness * 1.55, 0.16);
            aniso_blend = 0.82;
        }
    } else if (!is_plinth && metallic > 0.45) {
        // Horizontal linear hairline brushed metal fascia (side cheeks run along Z)
        let is_side = abs(n_geom.x) > 0.72;
        let brush_hint = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), is_side);
        T = make_safe_tangent(N, brush_hint);
        B = safe_normalize(cross(N, T), vec3<f32>(0.0, 1.0, 0.0));
        let eff_aniso = mix(max(aniso, 0.72), 0.12, chamfer_mask);
        let eff_r = mix(roughness, min(roughness, 0.085), chamfer_mask);
        roughness = eff_r;
        ax = max(eff_r * (1.0 + eff_aniso * 0.88), 0.06); // slightly elongated along vertical B
        ay = max(eff_r * (1.0 - eff_aniso * 0.62), 0.045);
        aniso_blend = clamp(eff_aniso * metallic, 0.0, 1.0);
    }

    let f0 = mix(vec3<f32>(0.04), base_color, metallic);

    // Calibrated studio lights + subtle orthogonal cross-key strip for 4-spoke conic knob sunbursts
    let l_key = normalize(vec3<f32>(0.68, 0.54, 0.50));
    let l_rim = normalize(vec3<f32>(-0.78, 0.32, -0.45));
    let l_fill = normalize(vec3<f32>(0.0, 0.18, 0.98));
    let l_cross = normalize(vec3<f32>(-0.62, 0.56, 0.55));

    var Lo = vec3<f32>(0.0);
    let light_dirs = array<vec3<f32>, 4>(l_key, l_rim, l_fill, l_cross);
    var light_cols = array<vec3<f32>, 4>(
        u_cam.stage_key.rgb * 0.88,
        u_cam.stage_rim.rgb,
        u_cam.stage_fill_ibl.rgb,
        u_cam.stage_key.rgb * 0.22,
    );
    if (sanctuary_mode) {
        light_cols[0] = vec3<f32>(0.42, 0.48, 0.62);
        light_cols[1] = vec3<f32>(0.24, 0.34, 0.48);
        light_cols[2] = vec3<f32>(0.22, 0.25, 0.30);
        light_cols[3] = vec3<f32>(0.0);
    } else if (wangan_mode) {
        light_cols[0] = vec3<f32>(0.22, 0.26, 0.36);
        light_cols[1] = vec3<f32>(0.16, 0.22, 0.32);
        light_cols[2] = vec3<f32>(0.20, 0.22, 0.30);
        light_cols[3] = vec3<f32>(0.0);
    }

    for (var i = 0; i < 4; i = i + 1) {
        let L = light_dirs[i];
        let H = safe_normalize(V + L, N);
        let ndl = max(dot(N, L), 0.0);
        let ndh = max(dot(N, H), 0.0);

        let d_iso = distribution_ggx(ndh, roughness);
        let tdh = dot(T, H);
        let bdh = dot(B, H);
        let d_aniso = eval_aniso_ggx_ndf(ndh, tdh, bdh, ax, ay);
        let D = mix(d_iso, d_aniso, aniso_blend);

        let F = fresnel_schlick(max(dot(H, V), 0.0), f0);
        let k_d = (vec3<f32>(1.0) - F) * (1.0 - metallic);
        let spec = D * F * (0.25 / max(ndv * ndl + 0.15, 0.15));
        let diffuse = k_d * base_color * (1.0 / 3.14159265);

        let d_cc = distribution_ggx(ndh, cc_rough);
        let f_cc = fresnel_schlick(max(dot(H, V), 0.0), vec3<f32>(0.04));
        let cc_spec = d_cc * f_cc * clearcoat * 0.25;

        Lo += (diffuse + spec + cc_spec) * light_cols[i] * ndl;
    }

    // Brutalist Sanctuary: 7 parallel 34-degree ceiling light-slit sun projections (3400K-4800K)
    if (sanctuary_mode) {
        let warmth = clamp(u_cam.quality.y - 2.0, 0.0, 1.0);
        let c3400 = vec3<f32>(1.00, 0.56, 0.23);
        let c4800 = vec3<f32>(1.00, 0.85, 0.65);
        let sun_col = mix(c3400, c4800, warmth);
        let l_sun = normalize(vec3<f32>(0.5591929, 0.8290376, 0.0));
        let ndl_sun = max(dot(N, l_sun), 0.0);
        let x_slit = in.world_pos.x + (4.55 - in.world_pos.y) * 0.6745085;
        let in_x = smoothstep(-3.55, -3.15, x_slit) * (1.0 - smoothstep(0.95, 1.35, x_slit));
        var slit_hit = 0.0;
        for (var k = 0; k < 7; k = k + 1) {
            let z_k = -5.1 + f32(k) * 1.35;
            let dz = abs(in.world_pos.z - z_k);
            slit_hit += (1.0 - smoothstep(0.11, 0.30, dz));
        }
        let under_roof = smoothstep(4.65, 4.35, in.world_pos.y);
        let harm = clamp(u_audio.spectral_energy.z, 0.0, 1.0);
        let sun_rad = sun_col * (2.4 + 1.8 * harm) * clamp(slit_hit, 0.0, 1.0) * in_x * under_roof;
        let H_s = safe_normalize(V + l_sun, N);
        let D_s = distribution_ggx(max(dot(N, H_s), 0.0), roughness);
        let F_s = fresnel_schlick(max(dot(H_s, V), 0.0), f0);
        let kd_s = (vec3<f32>(1.0) - F_s) * (1.0 - metallic);
        Lo += (kd_s * base_color * (1.0 / 3.14159265) + D_s * F_s * (0.25 / max(ndv * ndl_sun + 0.18, 0.18))) * sun_rad * ndl_sun;

        if (in.world_pos.z < -7.70) {
            Lo += mix(c3400, c4800, 0.55) * (0.48 + 0.35 * harm);
        }
    }

    // Wangan Tunnel Cockpit: steady 112 km/h overhead 2100K sodium light sweep + VFD bounce
    if (wangan_mode) {
        let sodium_phase = fract(u_cam.quality.y - 4.0);
        let sweep = 0.55 + 0.45 * pow(0.5 + 0.5 * cos(sodium_phase * 6.2831853), 2.0);
        let sodium_col = vec3<f32>(1.18, 0.56, 0.13);
        let l_sod = normalize(vec3<f32>(0.08, 0.78, -0.62));
        let ndl_sod = max(dot(N, l_sod), 0.0);
        let H_sod = safe_normalize(V + l_sod, N);
        let D_sod = distribution_ggx(max(dot(N, H_sod), 0.0), roughness);
        let F_sod = fresnel_schlick(max(dot(H_sod, V), 0.0), f0);
        let kd_sod = (vec3<f32>(1.0) - F_sod) * (1.0 - metallic);
        let sod_rad = sodium_col * (0.72 + 1.05 * sweep);
        Lo += (kd_sod * base_color * (1.0 / 3.14159265) + D_sod * F_sod * (0.25 / max(ndv * ndl_sod + 0.18, 0.18))) * sod_rad * ndl_sod;

        let deck_pos = vec3<f32>(-0.075, -0.046, 0.055);
        let to_deck = deck_pos - in.world_pos;
        let dist2 = dot(to_deck, to_deck) + 0.008;
        let dist = sqrt(dist2);
        let l_vfd = to_deck / max(dist, 0.001);
        let ndl_vfd = max(dot(N, l_vfd), 0.0);
        let bass_e = clamp(u_audio.spectral_energy.x, 0.0, 1.0);
        let mid_e = clamp(u_audio.spectral_energy.y, 0.0, 1.0);
        let tr_e = clamp(u_audio.ballistics.x, 0.0, 1.0);
        let vfd_tint = mix(
            vec3<f32>(0.212, 0.973, 0.784),
            vec3<f32>(1.000, 0.360, 0.165),
            clamp(bass_e * 0.48 + tr_e * 0.30, 0.0, 0.65),
        );
        let vfd_power = 0.022 * (0.65 + 0.65 * mid_e + 0.45 * tr_e);
        let atten = vfd_power / (dist2 * 1.45 + 0.02);
        let H_v = safe_normalize(V + l_vfd, N);
        let D_v = distribution_ggx(max(dot(N, H_v), 0.0), max(roughness, 0.18));
        let F_v = fresnel_schlick(max(dot(H_v, V), 0.0), f0);
        let kd_v = (vec3<f32>(1.0) - F_v) * (1.0 - metallic);
        Lo += (kd_v * base_color * (1.0 / 3.14159265) + D_v * F_v * 0.35) * vfd_tint * atten * ndl_vfd;
    }

    // Breakthrough 3: Spatial DiegeticBounceLight Grazing Spill (Bezel Lip, Control Flanks & Tabletop)
    var bounce_spill = vec3<f32>(0.0);
    if (u_cam.bounce_color.w > 0.001 && studio_mode) {
        let cx = u_cam.bounce_pos.x;
        let cy = u_cam.bounce_pos.y;
        let hw = max(u_cam.bounce_rect.x, 0.04);
        let hh = max(u_cam.bounce_rect.y, 0.02);
        let dz_front = u_cam.bounce_rect.z;

        let q_pt = vec3<f32>(
            clamp(in.world_pos.x, cx - hw, cx + hw),
            clamp(in.world_pos.y, cy - hh, cy + hh),
            dz_front,
        );
        let to_em = q_pt - in.world_pos;
        let rad = max(u_cam.bounce_pos.w, 0.08);
        let d_raw = length(to_em);
        let dist2_b = dot(to_em, to_em) + rad * rad * 0.10;
        let l_b = to_em / max(d_raw, 0.001);
        let ndl_b = max(dot(N, l_b), 0.0);
        let fwd_dir_w = smoothstep(-0.08, 0.55, -l_b.z); // facing forward out of viewport

        // 1. Existing chassis line-emitter spill
        let base_falloff = u_cam.bounce_color.w / (dist2_b * 16.0 + 0.16);
        let h_b = safe_normalize(V + l_b, N);
        let d_b = distribution_ggx(max(dot(N, h_b), 0.0), max(roughness, 0.14));
        let f_b = fresnel_schlick(max(dot(h_b, V), 0.0), f0);
        let kd_b = (vec3<f32>(1.0) - f_b) * (1.0 - metallic);
        let cc_b = distribution_ggx(max(dot(N, h_b), 0.0), cc_rough)
            * fresnel_schlick(max(dot(h_b, V), 0.0), vec3<f32>(0.04))
            * clearcoat
            * 0.35;
        let spec_b = d_b * f_b * (0.28 / max(ndv * ndl_b + 0.16, 0.16));
        bounce_spill += (kd_b * base_color * (1.0 / 3.14159265) + spec_b + cc_b)
            * u_cam.bounce_color.rgb * base_falloff * (0.20 + 0.80 * ndl_b);

        // 2. Localized 45-degree recessed bezel lip rim grazing bounce
        let bezel_zone = (1.0 - smoothstep(0.004, 0.028, d_raw)) * select(1.0, 0.0, is_plinth);
        let bezel_inward = smoothstep(0.14, 0.65, ndl_b);
        let bezel_boost = mix(1.0, 2.35, oled_w);
        bounce_spill += u_cam.bounce_color.rgb
            * (base_color * 0.45 + f0 * 0.85 + vec3<f32>(0.18))
            * u_cam.bounce_color.w
            * bezel_zone
            * bezel_inward
            * 0.65
            * bezel_boost;

        // 3. Nearby rotary/fader flanks protruding forward of the viewport glass
        let flank_zone = smoothstep(dz_front - 0.003, dz_front + 0.008, in.world_pos.z)
            * (1.0 - smoothstep(0.02, 0.14, d_raw))
            * select(0.35, 1.0, is_rotary);
        let flank_rim = pow(1.0 - ndv, 2.4) * smoothstep(0.05, 0.55, ndl_b);
        bounce_spill += u_cam.bounce_color.rgb
            * (f0 + vec3<f32>(0.12))
            * u_cam.bounce_color.w
            * flank_zone
            * (flank_rim * 0.85 + ndl_b * 0.25)
            * 0.48
            * bezel_boost;

        // 4. Forward studio plinth tabletop reflection & colored diffuse wash
        if (is_plinth) {
            let fwd_mask = smoothstep(dz_front - 0.025, dz_front + 0.015, in.world_pos.z)
                * smoothstep(0.45, 0.85, n_geom.y);
            let tbl_atten = u_cam.bounce_color.w / (dist2_b * 11.5 + 0.045);
            let tbl_fres = 0.06 + 0.55 * pow(1.0 - ndv, 4.0);
            let tbl_spec = distribution_ggx(max(dot(N, h_b), 0.0), max(roughness, 0.20)) * tbl_fres * 0.26;
            let tbl_diff = (base_color * 1.15 + vec3<f32>(0.022)) * (0.28 + 0.72 * ndl_b) * 0.24;
            let void_boost = mix(1.0, 2.85, oled_w);
            bounce_spill += u_cam.bounce_color.rgb
                * (tbl_diff + tbl_spec)
                * tbl_atten
                * fwd_mask
                * (0.45 + 0.55 * fwd_dir_w)
                * void_boost;
        }
    }

    // Apply contact-hardening shadow/AO to direct studio lights beneath the console footprint
    Lo = Lo * plinth_contact_ao * plinth_wall_shade + bounce_spill;

    // Split-sum Studio Softbox IBL with subtle bent-normal anisotropy for turned metal crowns
    var R = reflect(-V, N);
    if (aniso_blend > 0.25) {
        let aniso_bent = safe_normalize(cross(B, cross(V, B)), N);
        R = reflect(-V, safe_normalize(mix(N, aniso_bent, aniso_blend * 0.24), N));
    }
    let ibl_mip = roughness * 4.0;
    let pref = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(R), ibl_mip).rgb * ibl_tint;
    let irr = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(N), 4.0).rgb * ibl_tint;
    let brdf = textureSample(t_brdf_lut, s_ibl, vec2<f32>(ndv, roughness)).rg;
    let F_ibl = fresnel_schlick(ndv, f0);
    let kd_ibl = (1.0 - F_ibl) * (1.0 - metallic);
    let ibl_mult = select(
        select(ibl_scale * ibl_mood_mult, ibl_scale * 0.36, sanctuary_mode),
        ibl_scale * 0.22,
        wangan_mode,
    );
    var ambient = (kd_ibl * irr * base_color + pref * (F_ibl * brdf.x + brdf.y))
        * plinth_ao * ibl_mult * plinth_contact_ao * plinth_wall_shade;

    // Analytical floor bounce darkening
    if (R.y < 0.0) {
        let floor_fade = clamp(-R.y * 2.0, 0.0, 1.0);
        ambient *= 1.0 - 0.35 * floor_fade;
    }

    // Tactile active LED jewel glow (confined to the 1.5mm jewel UV patch when present)
    let is_jewel_uv = in.uv.x < 0.12 && in.uv.y > 0.88 && in.uv.y < 0.97;
    let jewel_mult = select(0.0, 2.25 * mix(0.15, 1.0, ceremony_gain), is_jewel_uv);
    let is_amber_led_uv = in.uv.x >= 0.30 && in.uv.x < 0.44 && in.uv.y > 0.88 && in.uv.y < 0.97;
    let amber_led_col = select(vec3<f32>(0.0), base_color * 2.15 * mix(0.15, 1.0, ceremony_gain), is_amber_led_uv);
    let em_col = u_mat.emissive_factor.rgb * in.i_params.x * mix(0.25, 1.0, ceremony_gain)
        + vec3<f32>(0.212, 0.961, 0.784) * in.i_params.y * jewel_mult
        + amber_led_col;

    let hdr = (ambient + Lo + em_col) * u_cam.quality.x;
    return vec4<f32>(max(hdr, vec3<f32>(0.0)), u_mat.base_color_factor.a);
}
