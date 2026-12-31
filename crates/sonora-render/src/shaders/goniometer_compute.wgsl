// 65,536-point Catmull-Rom cubic-spline analog phosphor persistence M/S goniometer compute kernel.
// Group 0 (`GROUP0_WGSL_HEADER`) is prepended by Rust pipeline creation.

struct GoniometerComputeUniform {
    // [decay_alpha, effective_gain, silence_flag, phosphor_mode_f]
    core_params: vec4<f32>,
    // [peak_max, floor_u32_f, min_step_u32_f, dwell_v0]
    physics: vec4<f32>,
    // [grid_dim_f, max_cell_u32_f, exposure_scale, soft_rim]
    lattice: vec4<f32>,
    // [spectral_centroid_hz, rms_mid, rms_side, transient_punch]
    telemetry: vec4<f32>,
};

@group(1) @binding(0) var<uniform> u_gon: GoniometerComputeUniform;
@group(1) @binding(1) var<storage, read> pcm_1024: array<vec2<f32>, 1024>;
@group(1) @binding(2) var<storage, read_write> phosphor_lattice: array<atomic<u32>>;
@group(1) @binding(3) var t_phosphor_out: texture_storage_2d<rgba16float, write>;

const GRID_DIM: u32 = 1024u;
const INV_SQRT2: f32 = 0.7071067811865476;
const FP_SCALE: f32 = 4096.0;
const INV_FP_SCALE: f32 = 1.0 / 4096.0;
const SPLAT_THREADS: f32 = 65536.0;
const INTERIOR_INTERVALS: f32 = 1021.0;

fn catmull_rom_pt(p0: vec2<f32>, p1: vec2<f32>, p2: vec2<f32>, p3: vec2<f32>, t: f32) -> vec2<f32> {
    let t2 = t * t;
    let t3 = t2 * t;
    return 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
    );
}

fn catmull_rom_vel(p0: vec2<f32>, p1: vec2<f32>, p2: vec2<f32>, p3: vec2<f32>, t: f32) -> vec2<f32> {
    let t2 = t * t;
    return 0.5 * (
        (-p0 + p2)
        + 2.0 * (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t
        + 3.0 * (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t2
    );
}

fn rotate_ms_limited(lr: vec2<f32>, gain: f32, rim: f32) -> vec2<f32> {
    let g_lr = lr * gain;
    let ms_raw = vec2<f32>((g_lr.y - g_lr.x) * INV_SQRT2, (g_lr.x + g_lr.y) * INV_SQRT2);
    let r_raw = length(ms_raw);
    let knee = 0.78;
    let top = max(rim, knee + 0.05);
    let span = top - knee;
    if (r_raw <= knee || r_raw <= 1.0e-6) {
        return ms_raw;
    }
    let r_lim = knee + span * tanh((r_raw - knee) / span);
    return ms_raw * (r_lim / r_raw);
}

fn phosphor_rgb(mode_i: i32, slew_norm: f32, centroid_norm: f32, phase_warn: f32) -> vec3<f32> {
    if (mode_i == 1) {
        // Tektronix P31 Emerald phosphor
        let core_p31 = vec3<f32>(0.18, 0.98, 0.58);
        let hot_p31 = vec3<f32>(0.72, 1.00, 0.84);
        return mix(core_p31, hot_p31, slew_norm * 0.55);
    }
    if (mode_i == 2) {
        // Broadcast Ice-Cyan
        let ice = vec3<f32>(0.18, 0.76, 1.00);
        let frost = vec3<f32>(0.78, 0.96, 1.00);
        return mix(ice, frost, slew_norm * 0.50);
    }
    if (mode_i == 3) {
        // Mojave P3 Amber
        let amber = vec3<f32>(1.00, 0.56, 0.14);
        let gold = vec3<f32>(1.00, 0.88, 0.54);
        return mix(amber, gold, slew_norm * 0.58);
    }
    // Mode 0: Spectral Centroid Chromatic (#38BDF8 -> #34F59A -> #FDE68A)
    let sapphire = vec3<f32>(0.220, 0.741, 0.973);
    let emerald = vec3<f32>(0.204, 0.961, 0.604);
    let gold_hi = vec3<f32>(0.992, 0.902, 0.541);
    let mix_u = clamp(slew_norm * 0.68 + centroid_norm * 0.32, 0.0, 1.0);
    var rgb: vec3<f32>;
    if (mix_u < 0.5) {
        rgb = mix(sapphire, emerald, mix_u * 2.0);
    } else {
        rgb = mix(emerald, gold_hi, (mix_u - 0.5) * 2.0);
    }
    // Subtle warm-gold emphasis when crossing out-of-phase sectors (|angle| > 45 deg)
    let warn_tint = vec3<f32>(1.00, 0.74, 0.32);
    return mix(rgb, warn_tint, phase_warn * 0.28);
}

fn splat_bilinear(fx: f32, fy: f32, photon_rgb: vec3<f32>) {
    let gx = clamp(fx, 0.0, 1023.0);
    let gy = clamp(fy, 0.0, 1023.0);
    let ix0 = i32(floor(gx));
    let iy0 = i32(floor(gy));
    let ix1 = min(ix0 + 1, 1023);
    let iy1 = min(iy0 + 1, 1023);
    let fx_f = gx - f32(ix0);
    let fy_f = gy - f32(iy0);

    let w00 = (1.0 - fx_f) * (1.0 - fy_f);
    let w10 = fx_f * (1.0 - fy_f);
    let w01 = (1.0 - fx_f) * fy_f;
    let w11 = fx_f * fy_f;

    let cap = 24576.0;
    let r00 = u32(clamp(photon_rgb.r * w00, 0.0, cap));
    let g00 = u32(clamp(photon_rgb.g * w00, 0.0, cap));
    let b00 = u32(clamp(photon_rgb.b * w00, 0.0, cap));
    let i00 = (u32(iy0) * GRID_DIM + u32(ix0)) * 3u;
    if ((r00 | g00 | b00) != 0u) {
        atomicAdd(&phosphor_lattice[i00], r00);
        atomicAdd(&phosphor_lattice[i00 + 1u], g00);
        atomicAdd(&phosphor_lattice[i00 + 2u], b00);
    }

    let r10 = u32(clamp(photon_rgb.r * w10, 0.0, cap));
    let g10 = u32(clamp(photon_rgb.g * w10, 0.0, cap));
    let b10 = u32(clamp(photon_rgb.b * w10, 0.0, cap));
    let i10 = (u32(iy0) * GRID_DIM + u32(ix1)) * 3u;
    if ((r10 | g10 | b10) != 0u) {
        atomicAdd(&phosphor_lattice[i10], r10);
        atomicAdd(&phosphor_lattice[i10 + 1u], g10);
        atomicAdd(&phosphor_lattice[i10 + 2u], b10);
    }

    let r01 = u32(clamp(photon_rgb.r * w01, 0.0, cap));
    let g01 = u32(clamp(photon_rgb.g * w01, 0.0, cap));
    let b01 = u32(clamp(photon_rgb.b * w01, 0.0, cap));
    let i01 = (u32(iy1) * GRID_DIM + u32(ix0)) * 3u;
    if ((r01 | g01 | b01) != 0u) {
        atomicAdd(&phosphor_lattice[i01], r01);
        atomicAdd(&phosphor_lattice[i01 + 1u], g01);
        atomicAdd(&phosphor_lattice[i01 + 2u], b01);
    }

    let r11 = u32(clamp(photon_rgb.r * w11, 0.0, cap));
    let g11 = u32(clamp(photon_rgb.g * w11, 0.0, cap));
    let b11 = u32(clamp(photon_rgb.b * w11, 0.0, cap));
    let i11 = (u32(iy1) * GRID_DIM + u32(ix1)) * 3u;
    if ((r11 | g11 | b11) != 0u) {
        atomicAdd(&phosphor_lattice[i11], r11);
        atomicAdd(&phosphor_lattice[i11 + 1u], g11);
        atomicAdd(&phosphor_lattice[i11 + 2u], b11);
    }
}

@compute @workgroup_size(16, 16)
fn cs_decay(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= GRID_DIM || gid.y >= GRID_DIM) {
        return;
    }
    let base = (gid.y * GRID_DIM + gid.x) * 3u;
    let r_raw = atomicLoad(&phosphor_lattice[base]);
    let g_raw = atomicLoad(&phosphor_lattice[base + 1u]);
    let b_raw = atomicLoad(&phosphor_lattice[base + 2u]);
    if ((r_raw | g_raw | b_raw) == 0u) {
        return;
    }
    let alpha = clamp(u_gon.core_params.x, 0.0, 0.995);
    let floor_u = u32(max(u_gon.physics.y, 1.0));
    let min_step = u32(max(u_gon.physics.z, 1.0));
    let max_cell = u32(max(u_gon.lattice.y, 4096.0));

    let rc = min(r_raw, max_cell);
    let gc = min(g_raw, max_cell);
    let bc = min(b_raw, max_cell);

    var rn = u32(max(f32(rc) * alpha, 0.0));
    var gn = u32(max(f32(gc) * alpha, 0.0));
    var bn = u32(max(f32(bc) * alpha, 0.0));

    rn = select(0u, rn - min_step, rn > min_step);
    gn = select(0u, gn - min_step, gn > min_step);
    bn = select(0u, bn - min_step, bn > min_step);

    rn = select(rn, 0u, rn < floor_u);
    gn = select(gn, 0u, gn < floor_u);
    bn = select(bn, 0u, bn < floor_u);

    atomicStore(&phosphor_lattice[base], rn);
    atomicStore(&phosphor_lattice[base + 1u], gn);
    atomicStore(&phosphor_lattice[base + 2u], bn);
}

@compute @workgroup_size(256)
fn cs_splat(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (u_gon.core_params.z > 0.5 || u_gon.physics.x <= 1.0e-5) {
        return;
    }
    let tid = gid.x;
    if (tid >= 65536u) {
        return;
    }

    let du = INTERIOR_INTERVALS / SPLAT_THREADS;
    let s_pos = f32(tid) * du;
    let seg_idx = clamp(u32(floor(s_pos)), 0u, 1020u);
    let t0 = clamp(s_pos - f32(seg_idx), 0.0, 1.0);
    let t1 = min(t0 + du, 1.0);
    let k = seg_idx + 1u;

    let p0 = pcm_1024[k - 1u];
    let p1 = pcm_1024[k];
    let p2 = pcm_1024[k + 1u];
    let p3 = pcm_1024[k + 2u];

    let gain = u_gon.core_params.y;
    let rim = u_gon.lattice.w;
    let v0 = max(u_gon.physics.w, 0.02);
    let mode_i = i32(round(u_gon.core_params.w));
    let centroid_norm = clamp(
        (log2(max(u_gon.telemetry.x, 40.0)) - log2(80.0)) / (log2(8000.0) - log2(80.0)),
        0.0,
        1.0,
    );

    let ms0 = rotate_ms_limited(catmull_rom_pt(p0, p1, p2, p3, t0), gain, rim);
    let ms1 = rotate_ms_limited(catmull_rom_pt(p0, p1, p2, p3, t1), gain, rim);
    let seg_px = length(ms1 - ms0) * 511.5;
    let micro_steps = clamp(i32(ceil(seg_px / 0.85)), 1, 8);
    let inv_steps = 1.0 / f32(micro_steps);
    let du_sub = (t1 - t0) * inv_steps;

    // Normalize photon brightness so 65,536 points separate gossamer transits from bright turnarounds
    let base_flux = 0.42 * FP_SCALE;
    for (var s: i32 = 0; s < micro_steps; s = s + 1) {
        let tc = mix(t0, t1, (f32(s) + 0.5) * inv_steps);
        let lr = catmull_rom_pt(p0, p1, p2, p3, tc);
        let vel_lr = catmull_rom_vel(p0, p1, p2, p3, tc) * gain;
        let ms = rotate_ms_limited(lr, gain, rim);
        let vel_ms = vec2<f32>(
            (vel_lr.y - vel_lr.x) * INV_SQRT2,
            (vel_lr.x + vel_lr.y) * INV_SQRT2,
        );
        let speed = length(vel_ms);
        let dwell = du_sub / sqrt(speed * speed + v0 * v0);

        let slew_norm = clamp(log2(1.0 + speed * 20.0) / 2.65, 0.0, 1.0);
        let phase_warn = smoothstep(0.05, 0.35, abs(ms.x) - abs(ms.y));
        let rgb = phosphor_rgb(mode_i, slew_norm, centroid_norm, phase_warn);

        let fx = (0.5 + 0.5 * ms.x) * 1023.0;
        let fy = (0.5 - 0.5 * ms.y) * 1023.0;
        splat_bilinear(fx, fy, rgb * (base_flux * dwell));
    }
}

@compute @workgroup_size(16, 16)
fn cs_resolve(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= GRID_DIM || gid.y >= GRID_DIM) {
        return;
    }
    let base = (gid.y * GRID_DIM + gid.x) * 3u;
    let r_u = atomicLoad(&phosphor_lattice[base]);
    let g_u = atomicLoad(&phosphor_lattice[base + 1u]);
    let b_u = atomicLoad(&phosphor_lattice[base + 2u]);
    if ((r_u | g_u | b_u) == 0u) {
        textureStore(t_phosphor_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(0.0));
        return;
    }

    let raw = vec3<f32>(f32(r_u), f32(g_u), f32(b_u)) * (INV_FP_SCALE * u_gon.lattice.z);
    let peak = max(max(raw.r, raw.g), raw.b);
    let hdr_peak = min(log2(1.0 + peak * 1.95) * 0.88, 3.25);
    var col = raw * (hdr_peak / max(peak, 1.0e-6));
    let core_hot = smoothstep(1.15, 2.70, hdr_peak);
    col = mix(col, vec3<f32>(hdr_peak * 0.96, hdr_peak * 0.98, hdr_peak * 0.94), core_hot * 0.38);

    // Guard strictly against any non-finite values
    let safe_r = select(0.0, col.r, col.r >= 0.0 && col.r < 16.0);
    let safe_g = select(0.0, col.g, col.g >= 0.0 && col.g < 16.0);
    let safe_b = select(0.0, col.b, col.b >= 0.0 && col.b < 16.0);
    let alpha = clamp(hdr_peak * 0.55, 0.0, 1.0);
    textureStore(
        t_phosphor_out,
        vec2<i32>(i32(gid.x), i32(gid.y)),
        vec4<f32>(safe_r, safe_g, safe_b, alpha),
    );
}
