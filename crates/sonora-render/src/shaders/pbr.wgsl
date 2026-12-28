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
    quality: vec4<f32>,      // [exposure, bloom_threshold, time_sec, msaa_samples]
    bounce_pos: vec4<f32>,   // [emitter_x, emitter_y, emitter_z, falloff_radius_m]
    bounce_color: vec4<f32>, // [linear_r, linear_g, linear_b, bounce_power]
};

@group(1) @binding(0) var<uniform> u_cam: CameraUniform;
@group(1) @binding(1) var t_ibl_env: texture_2d<f32>;
@group(1) @binding(2) var t_brdf_lut: texture_2d<f32>;
@group(1) @binding(3) var s_ibl: sampler;

struct MaterialUniform {
    base_color_factor: vec4<f32>,
    emissive_factor: vec4<f32>, // .w = use_display_tex (0/1)
    pbr_flags: vec4<f32>,       // [metallic_f, roughness_f, anisotropy, clearcoat]
    glass_flags: vec4<f32>,     // [is_glass, ior, clearcoat_rough, ibl_intensity]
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
    @location(8) i_params: vec4<f32>, // [emissive_boost, active_glow, _, _]
};

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_n: vec3<f32>,
    @location(2) world_t: vec3<f32>,
    @location(3) world_b: vec3<f32>,
    @location(4) uv: vec2<f32>,
    @location(5) i_params: vec4<f32>,
};

@vertex
fn vs_main(in: VsIn) -> VsOut {
    let model = mat4x4<f32>(in.i_col0, in.i_col1, in.i_col2, in.i_col3);
    let wp = model * vec4<f32>(in.pos, 1.0);
    let nmat = mat3x3<f32>(model[0].xyz, model[1].xyz, model[2].xyz);
    let wn = normalize(nmat * in.normal);
    let wt = normalize(nmat * in.tangent.xyz);
    let wb = cross(wn, wt) * in.tangent.w;

    var out: VsOut;
    out.clip_pos = u_cam.view_proj * wp;
    out.world_pos = wp.xyz;
    out.world_n = wn;
    out.world_t = wt;
    out.world_b = wb;
    out.uv = in.uv;
    out.i_params = in.i_params;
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

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let ar = textureSample(t_albedo_rough, s_mat, in.uv);
    let nm = textureSample(t_normal_metal_ao, s_mat, in.uv);

    let base_color = ar.rgb * u_mat.base_color_factor.rgb;
    let roughness = clamp(ar.a * u_mat.pbr_flags.y, 0.035, 0.98);
    let metallic = clamp(nm.b * u_mat.pbr_flags.x, 0.0, 1.0);
    let ao = clamp(nm.a, 0.15, 1.0);

    // Reconstruct tangent-space normal from RG packed normal map
    let n_xy = nm.rg * 2.0 - 1.0;
    let n_z = sqrt(max(1.0 - dot(n_xy, n_xy), 0.0));
    let N = normalize(in.world_n * n_z + in.world_t * n_xy.x * 0.45 + in.world_b * n_xy.y * 0.45);
    let V = normalize(u_cam.eye_pos.xyz - in.world_pos);
    let T = normalize(in.world_t - N * dot(in.world_t, N));
    let B = cross(N, T);
    let ndv = max(dot(N, V), 0.001);

    // Live hardware display emissive path (VFD / OEL / CRT / TFT)
    if (u_mat.emissive_factor.w > 0.5 && u_mat.emissive_factor.w < 1.5) {
        let disp = textureSample(t_display, s_mat, in.uv).rgb;
        let pulse = 1.0 + 0.06 * u_audio.ballistics.x;
        let glass_f = pow(1.0 - ndv, 4.0) * 0.18;
        let refl_col = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(reflect(-V, N)), 1.0).rgb;
        return vec4<f32>(disp * pulse * 1.15 + refl_col * glass_f, 1.0);
    }

    // Calm, rock-steady backlit analog instrument dials (zero audio modulation!)
    if (u_mat.emissive_factor.w > 1.5 && u_mat.emissive_factor.w < 2.5) {
        let glass_f = pow(1.0 - ndv, 4.0) * 0.14;
        let refl_col = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(reflect(-V, N)), 1.4).rgb;
        let dial = base_color * (0.28 + u_mat.emissive_factor.rgb * 1.45);
        return vec4<f32>(dial + refl_col * glass_f, 1.0);
    }

    // 3D articulated specular liquid-mercury metallic meniscus ribs (metallic=1.0, roughness=0.04)
    if (u_mat.emissive_factor.w > 3.5) {
        let u_band = clamp(in.i_params.x, 0.01, 0.99);
        let level_v = clamp(in.i_params.y, 0.0, 1.0);
        let crest_v = clamp(in.i_params.z, 0.0, 1.0);
        let wave_slope = clamp(in.i_params.w, -2.5, 2.5);
        let n_m = normalize(vec3<f32>(N.x - wave_slope * 0.75, max(N.y, 0.06), N.z));
        let ndv_m = max(dot(n_m, V), 0.001);
        let r_m = reflect(-V, n_m);

        // Pure silver-chrome liquid mercury Fresnel (zero rainbow pastel)
        let f0_m = vec3<f32>(0.80, 0.82, 0.85);
        let f_m = fresnel_schlick(ndv_m, f0_m);
        let pref_m = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(r_m), 0.16).rgb;

        // Dual overhead studio softbox strip reflections across curved chrome meniscus
        let strip_a = smoothstep(0.35, 0.52, r_m.y)
            * (1.0 - smoothstep(0.14, 0.34, abs(r_m.z - 0.18)))
            * (1.0 - smoothstep(0.75, 0.98, abs(r_m.x)));
        let strip_b = smoothstep(0.42, 0.62, r_m.y)
            * (1.0 - smoothstep(0.12, 0.28, abs(r_m.z + 0.36)))
            * (1.0 - smoothstep(0.72, 0.95, abs(r_m.x)));
        let softbox = vec3<f32>(1.00, 1.01, 1.03) * (strip_a * 2.10 + strip_b * 1.45);

        // Tight GGX specular highlights (roughness = 0.04)
        let lk_m = normalize(vec3<f32>(0.68, 0.54, 0.50));
        let lr_m = normalize(vec3<f32>(-0.78, 0.32, -0.45));
        let lf_m = normalize(vec3<f32>(0.0, 0.18, 0.98));
        let hk_m = normalize(V + lk_m);
        let hr_m = normalize(V + lr_m);
        let hf_m = normalize(V + lf_m);
        let spec_m =
            vec3<f32>(1.00, 0.98, 0.95) * distribution_ggx(max(dot(n_m, hk_m), 0.0), 0.04) * 0.14
            + vec3<f32>(0.78, 0.90, 1.04) * distribution_ggx(max(dot(n_m, hr_m), 0.0), 0.045) * 0.10
            + vec3<f32>(0.90, 0.94, 0.98) * distribution_ggx(max(dot(n_m, hf_m), 0.0), 0.055) * 0.06;

        // Inter-wave dark chrome trough self-occlusion
        let trough_ao = 0.38 + 0.62 * smoothstep(0.0, 0.75, level_v + 0.35 * max(n_m.y, 0.0));
        let rim_lut = textureSampleLevel(
            t_display,
            s_mat,
            vec2<f32>(u_band, clamp(1.0 - in.uv.y, 0.04, 0.96)),
            0.0,
        ).rgb;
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
        let emitter_mode = in.i_params.z; // 0 = glacier prism, 1 = glacier diamond cap, 2 = tungsten filament
        let disp_rad = textureSampleLevel(
            t_display,
            s_mat,
            vec2<f32>(u_band, clamp(1.0 - in.uv.y, 0.03, 0.97)),
            0.0,
        ).rgb;
        let l_key_e = normalize(vec3<f32>(0.68, 0.54, 0.50));
        let l_rim_e = normalize(vec3<f32>(-0.78, 0.32, -0.45));
        let hk = normalize(V + l_key_e);
        let hr = normalize(V + l_rim_e);
        let spec_k = distribution_ggx(max(dot(N, hk), 0.0), select(0.11, 0.22, emitter_mode > 1.5)) * 0.22;
        let spec_r = distribution_ggx(max(dot(N, hr), 0.0), select(0.14, 0.26, emitter_mode > 1.5)) * 0.14;
        let refl_col = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(reflect(-V, N)), 0.6).rgb;
        let fres_e = pow(1.0 - ndv, 3.0);
        let core_w = 0.55 + 0.45 * ndv;
        var sc_hdr = disp_rad * core_w;
        if (emitter_mode > 1.5) {
            // Tungsten coil filament: hot central core tapering toward end pins
            let axial = sin(clamp(in.uv.y, 0.0, 1.0) * 3.14159265);
            let coil = 0.72 + 0.28 * pow(max(axial, 0.0), 0.65);
            let temp_glow = 0.45 + 1.55 * level_v;
            sc_hdr = disp_rad * coil * temp_glow + refl_col * fres_e * 0.08;
        } else if (emitter_mode > 0.5) {
            // Glacier diamond peak-hold crystal cap: crisp icy facets + refracted rim
            let ice_rim = vec3<f32>(0.62, 0.94, 1.00) * (0.35 + 1.25 * fres_e);
            sc_hdr = disp_rad * (1.25 + 0.75 * level_v) + ice_rim + refl_col * (0.18 + 0.45 * fres_e) + vec3<f32>(spec_k + spec_r);
        } else {
            // Glacier frosted hexagonal sapphire-ice prism: bevel highlights + subsurface gradient
            let facet = 0.72 + 0.28 * max(dot(N, l_key_e), 0.0) + 0.16 * max(dot(N, l_rim_e), 0.0);
            let sss_rim = vec3<f32>(0.14, 0.68, 1.00) * fres_e * (0.45 + 0.85 * level_v);
            sc_hdr = disp_rad * facet * (0.95 + 0.55 * level_v) + sss_rim + refl_col * (0.08 + 0.28 * fres_e) + vec3<f32>(spec_k + spec_r) * 0.65;
        }
        return vec4<f32>(max(sc_hdr * u_cam.quality.x, vec3<f32>(0.0)), 1.0);
    }

    // Smoked / anti-reflective glass over display windows
    if (u_mat.glass_flags.x > 0.5) {
        let R = reflect(-V, N);
        let refl = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(R), 0.35).rgb;
        let fres = 0.03 + 0.52 * pow(1.0 - ndv, 5.0);
        let col = base_color * 0.08 + refl * fres * 0.48;
        return vec4<f32>(col, clamp(u_mat.base_color_factor.a * 0.24 + fres * 0.24, 0.025, 0.30));
    }

    let f0 = mix(vec3<f32>(0.04), base_color, metallic);
    let aniso = u_mat.pbr_flags.z;
    let clearcoat = u_mat.pbr_flags.w;
    let cc_rough = clamp(u_mat.glass_flags.z, 0.04, 0.45);
    let ibl_scale = u_mat.glass_flags.w;

    // Studio key & cool rim analytic lights
    let sanctuary_mode = u_cam.quality.y > 1.5 && u_cam.quality.y < 3.5;
    let wangan_mode = u_cam.quality.y > 3.5;
    let l_key = normalize(vec3<f32>(0.68, 0.54, 0.50));
    let l_rim = normalize(vec3<f32>(-0.78, 0.32, -0.45));
    let l_fill = normalize(vec3<f32>(0.0, 0.18, 0.98));

    var Lo = vec3<f32>(0.0);
    let light_dirs = array<vec3<f32>, 3>(l_key, l_rim, l_fill);
    var light_cols = array<vec3<f32>, 3>(
        vec3<f32>(2.9, 2.72, 2.42),
        vec3<f32>(1.15, 1.55, 2.05),
        vec3<f32>(0.68, 0.72, 0.78),
    );
    if (sanctuary_mode) {
        light_cols[0] = vec3<f32>(0.42, 0.48, 0.62);
        light_cols[1] = vec3<f32>(0.24, 0.34, 0.48);
        light_cols[2] = vec3<f32>(0.22, 0.25, 0.30);
    } else if (wangan_mode) {
        light_cols[0] = vec3<f32>(0.22, 0.26, 0.36);
        light_cols[1] = vec3<f32>(0.16, 0.22, 0.32);
        light_cols[2] = vec3<f32>(0.20, 0.22, 0.30);
    }

    for (var i = 0; i < 3; i = i + 1) {
        let L = light_dirs[i];
        let H = normalize(V + L);
        let ndl = max(dot(N, L), 0.0);
        let ndh = max(dot(N, H), 0.0);

        // Anisotropic brushed-aluminum stretched specular lobe (Kajiya-Kay blend)
        let d_iso = distribution_ggx(ndh, roughness);
        let tdh = dot(T, H);
        let bdh = dot(B, H);
        let ax = max(roughness * (1.0 - aniso * 0.72), 0.04);
        let ay = max(roughness * (1.0 + aniso * 0.85), 0.06);
        let d_aniso = 1.0 / max(3.14159265 * ax * ay * pow((tdh * tdh) / (ax * ax) + (bdh * bdh) / (ay * ay) + ndh * ndh, 2.0), 1.0e-5);
        let D = mix(d_iso, d_aniso, clamp(aniso * metallic, 0.0, 1.0));

        let F = fresnel_schlick(max(dot(H, V), 0.0), f0);
        let k_d = (vec3<f32>(1.0) - F) * (1.0 - metallic);
        let spec = D * F * (0.25 / max(ndv * ndl + 0.15, 0.15));
        let diffuse = k_d * base_color * (1.0 / 3.14159265);

        // Clear-coat specular lobe (Honduras rosewood lacquer)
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
        let l_sun = normalize(vec3<f32>(0.5591929, 0.8290376, 0.0)); // 34 deg from vertical
        let ndl_sun = max(dot(N, l_sun), 0.0);
        let x_slit = in.world_pos.x + (4.55 - in.world_pos.y) * 0.6745085; // tan(34 deg)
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
        let H_s = normalize(V + l_sun);
        let D_s = distribution_ggx(max(dot(N, H_s), 0.0), roughness);
        let F_s = fresnel_schlick(max(dot(H_s, V), 0.0), f0);
        let kd_s = (vec3<f32>(1.0) - F_s) * (1.0 - metallic);
        Lo += (kd_s * base_color * (1.0 / 3.14159265) + D_s * F_s * (0.25 / max(ndv * ndl_sun + 0.18, 0.18))) * sun_rad * ndl_sun;

        // Soft glowing sky recess behind the Tadao Ando rear cross-slit alcove
        if (in.world_pos.z < -7.70) {
            Lo += mix(c3400, c4800, 0.55) * (0.48 + 0.35 * harm);
        }
    }

    // Wangan Tunnel Cockpit: steady 112 km/h overhead 2100K sodium light sweep (zero audio modulation!)
    // + subtle diegetic 2-DIN VFD cyan-coral bounce light onto shift bezel & steering rim
    if (wangan_mode) {
        let sodium_phase = fract(u_cam.quality.y - 4.0);
        let sweep = 0.55 + 0.45 * pow(0.5 + 0.5 * cos(sodium_phase * 6.2831853), 2.0);
        let sodium_col = vec3<f32>(1.18, 0.56, 0.13);
        let l_sod = normalize(vec3<f32>(0.08, 0.78, -0.62));
        let ndl_sod = max(dot(N, l_sod), 0.0);
        let H_sod = normalize(V + l_sod);
        let D_sod = distribution_ggx(max(dot(N, H_sod), 0.0), roughness);
        let F_sod = fresnel_schlick(max(dot(H_sod, V), 0.0), f0);
        let kd_sod = (vec3<f32>(1.0) - F_sod) * (1.0 - metallic);
        let sod_rad = sodium_col * (0.72 + 1.05 * sweep);
        Lo += (kd_sod * base_color * (1.0 / 3.14159265) + D_sod * F_sod * (0.25 / max(ndv * ndl_sod + 0.18, 0.18))) * sod_rad * ndl_sod;

        // Diegetic audio-reactive bounce from the center-console Double-DIN VFD deck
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
        let H_v = normalize(V + l_vfd);
        let D_v = distribution_ggx(max(dot(N, H_v), 0.0), max(roughness, 0.18));
        let F_v = fresnel_schlick(max(dot(H_v, V), 0.0), f0);
        let kd_v = (vec3<f32>(1.0) - F_v) * (1.0 - metallic);
        Lo += (kd_v * base_color * (1.0 / 3.14159265) + D_v * F_v * 0.35) * vfd_tint * atten * ndl_vfd;
    }

    // Diegetic line-emitter bounce spill from active Wave 11+ displays / 3D prisms / vacuum filaments
    if (u_cam.bounce_color.w > 0.001 && !sanctuary_mode && !wangan_mode) {
        let em_pt = vec3<f32>(
            mix(u_cam.bounce_pos.x, clamp(in.world_pos.x, -0.18, 0.18), 0.78),
            u_cam.bounce_pos.y,
            u_cam.bounce_pos.z,
        );
        let to_em = em_pt - in.world_pos;
        let rad = max(u_cam.bounce_pos.w, 0.08);
        let dist2_b = dot(to_em, to_em) + rad * rad * 0.18;
        let dist_b = sqrt(dist2_b);
        let l_b = to_em / max(dist_b, 0.001);
        let ndl_b = max(dot(N, l_b), 0.0);
        let falloff = u_cam.bounce_color.w / (dist2_b * 18.0 + 0.18);
        let h_b = normalize(V + l_b);
        let d_b = distribution_ggx(max(dot(N, h_b), 0.0), max(roughness, 0.14));
        let f_b = fresnel_schlick(max(dot(h_b, V), 0.0), f0);
        let kd_b = (vec3<f32>(1.0) - f_b) * (1.0 - metallic);
        let cc_b = distribution_ggx(max(dot(N, h_b), 0.0), cc_rough)
            * fresnel_schlick(max(dot(h_b, V), 0.0), vec3<f32>(0.04))
            * clearcoat
            * 0.35;
        let spec_b = d_b * f_b * (0.28 / max(ndv * ndl_b + 0.16, 0.16));
        Lo += (kd_b * base_color * (1.0 / 3.14159265) + spec_b + cc_b) * u_cam.bounce_color.rgb * falloff * (0.22 + 0.78 * ndl_b);
    }

    // Split-sum Studio Softbox IBL
    let R = reflect(-V, N);
    let ibl_mip = roughness * 4.0;
    let pref = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(R), ibl_mip).rgb;
    let irr = textureSampleLevel(t_ibl_env, s_ibl, dir_to_equirect(N), 4.0).rgb;
    let brdf = textureSample(t_brdf_lut, s_ibl, vec2<f32>(ndv, roughness)).rg;
    let F_ibl = fresnel_schlick(ndv, f0);
    let kd_ibl = (1.0 - F_ibl) * (1.0 - metallic);
    let ibl_mult = select(select(ibl_scale, ibl_scale * 0.36, sanctuary_mode), ibl_scale * 0.22, wangan_mode);
    var ambient = (kd_ibl * irr * base_color + pref * (F_ibl * brdf.x + brdf.y)) * ao * ibl_mult;

    // Analytical floor bounce approximation (replaces expensive dual-render planar reflections in NominalDesktop)
    if (R.y < 0.0) {
        let floor_fade = clamp(-R.y * 2.0, 0.0, 1.0);
        ambient *= 1.0 - 0.35 * floor_fade;
    }

    // Tactile active LED jewel glow (confined to the 1.5mm jewel UV patch when present)
    let is_jewel_uv = in.uv.x < 0.12 && in.uv.y > 0.88 && in.uv.y < 0.97;
    let jewel_mult = select(0.0, 2.25, is_jewel_uv);
    let is_amber_led_uv = in.uv.x >= 0.30 && in.uv.x < 0.44 && in.uv.y > 0.88 && in.uv.y < 0.97;
    let amber_led_col = select(vec3<f32>(0.0), base_color * 2.15, is_amber_led_uv);
    let em_col = u_mat.emissive_factor.rgb * in.i_params.x
        + vec3<f32>(0.212, 0.961, 0.784) * in.i_params.y * jewel_mult
        + amber_led_col;

    let hdr = (ambient + Lo + em_col) * u_cam.quality.x;
    return vec4<f32>(max(hdr, vec3<f32>(0.0)), u_mat.base_color_factor.a);
}
