// cin3d-brutalist-sanctuary — Native-DPI 2D Architectural Light-Shaft & Obsidian Reflection Spectrum
// Compiled with GROUP0_WGSL_HEADER prepended.

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_sanct_2d: vec4<f32>; // [exposure_ev, warmth_01, beam_scatter, energy_env]

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn sample_band64(u: f32) -> f32 {
    let f = clamp(u, 0.0, 1.0) * 63.0;
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, 63);
    let t = fract(f);
    let b0 = safe01(textureLoad(t_audio_data, vec2<i32>(i0 * 2, 1), 0).b);
    let b1 = safe01(textureLoad(t_audio_data, vec2<i32>(i1 * 2, 1), 0).b);
    return mix(b0, b1, t);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let fw = max(f32(dims.x), 1.0);
    let fh = max(f32(dims.y), 1.0);
    let ux = (f32(gid.x) + 0.5) / fw;
    let uy = 1.0 - (f32(gid.y) + 0.5) / fh; // 0 bottom, 1 top

    let exposure = clamp(safe01(u_sanct_2d.x * 0.5) * 2.0, 0.4, 2.2);
    let warmth = clamp(u_sanct_2d.y, 0.0, 1.0);
    let scatter = clamp(u_sanct_2d.z, 0.25, 1.80);

    // Subtle dark architectural concrete backdrop (#040507)
    var col = vec3<f32>(0.0022, 0.0028, 0.0040);

    let horizon = 0.28;
    let side_margin = 0.05;
    let in_x = ux >= side_margin && ux <= 1.0 - side_margin;
    let col_u = clamp((ux - side_margin) / (1.0 - 2.0 * side_margin), 0.0, 1.0);
    let band_idx = i32(clamp(floor(col_u * 64.0), 0.0, 63.0));
    let cell_x = fract(col_u * 64.0);
    let cqt_idx = i32(clamp(floor(col_u * 83.0), 0.0, 83.0));

    let fft_v = safe01(textureLoad(t_audio_data, vec2<i32>(band_idx * 2, 1), 0).b);
    let cqt_v = safe01(textureLoad(t_audio_data, vec2<i32>(cqt_idx, 0), 0).r);
    let amp = clamp(max(fft_v * 0.92, cqt_v * 0.78), 0.0, 1.0);
    let gate = smoothstep(0.002, 0.025, amp);

    // Subtle Tadao Ando hairline concrete seam lines (static dark architectural grid)
    let seam_y = abs(uy - horizon);
    col += vec3<f32>(0.008, 0.010, 0.014) * exp(-seam_y * fh * 0.45);
    let panel_x = abs(fract(col_u * 8.0) - 0.5);
    let seam_x = (1.0 - smoothstep(0.0, 0.008, panel_x)) * smoothstep(horizon, 0.95, uy);
    col += vec3<f32>(0.0025, 0.0030, 0.0042) * seam_x;

    // Color temperature tint: cool alabaster slate <-> warm golden skylight
    let c_cool = vec3<f32>(0.44, 0.76, 1.00);
    let c_warm = vec3<f32>(1.00, 0.74, 0.46);
    let shaft_tint = mix(c_cool, c_warm, warmth);

    if (in_x && gate > 0.001) {
        let aa = max(1.0 / (fw * (1.0 - 2.0 * side_margin) / 64.0), 0.04);
        let pillar_mask = smoothstep(0.14 - aa, 0.14 + aa, cell_x)
            * (1.0 - smoothstep(0.86 - aa, 0.86 + aa, cell_x));

        let shaft_h = amp * 0.64;
        if (uy >= horizon) {
            let y_rel = uy - horizon;
            // Core sculpted light shaft above horizon
            let shaft_body = (1.0 - smoothstep(max(shaft_h - 0.012, 0.0), shaft_h + 0.006, y_rel));
            let top_cap = exp(-pow((y_rel - shaft_h) * 55.0, 2.0));
            let vertical_grad = mix(0.28, 1.0, clamp(y_rel / max(shaft_h, 0.02), 0.0, 1.0));
            let soft_halo = exp(-abs(y_rel - shaft_h * 0.5) / max(0.08 * scatter, 0.04))
                * exp(-pow((cell_x - 0.5) * 2.4, 2.0)) * amp * 0.16 * scatter;

            col += shaft_tint * (shaft_body * pillar_mask * vertical_grad * (0.28 + 0.95 * amp) + top_cap * pillar_mask * 1.15) * gate * exposure;
            col += shaft_tint * soft_halo * gate * exposure;
        } else {
            // Mirrored obsidian wet-concrete reflection below horizon
            let d_ref = horizon - uy;
            let refl_h = shaft_h * 0.38;
            let refl_mask = 1.0 - smoothstep(max(refl_h - 0.010, 0.0), refl_h + 0.015, d_ref);
            let rip = 0.88 + 0.12 * sin(d_ref * 110.0 - u_audio.tempo_and_pulse.w * 4.0) * gate;
            let fresnel = exp(-d_ref * 9.0) * 0.42;
            col += shaft_tint * refl_mask * pillar_mask * fresnel * rip * (0.35 + 0.85 * amp) * gate * exposure;
        }
    }

    // Subtle continuous spectral crest ribbon across shafts
    let smooth_h = sample_band64(col_u) * 0.64;
    let ribbon_gate = smoothstep(0.002, 0.025, smooth_h);
    if (in_x && uy >= horizon && ribbon_gate > 0.001) {
        let dy = abs((uy - horizon) - smooth_h) * fh;
        let line = exp(-dy * dy * 0.45);
        col += mix(shaft_tint, vec3<f32>(1.0, 0.98, 0.95), 0.55) * line * 0.95 * ribbon_gate * exposure;
    }

    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(8.0)), 1.0));
}
