// 65,536-substep Catmull-Rom dual-beam DPO phosphor CRT compute kernel (Pass E4).
// Group 0 (`GROUP0_WGSL_HEADER`) is prepended by Rust pipeline creation.

struct ScopeComputeUniform {
    // [decay_alpha, span_samples, frac_trig, trace_mode_f]
    core_params: vec4<f32>,
    // [silence_flag, floor_u32_f, min_step_u32_f, dwell_v0]
    physics: vec4<f32>,
    // [peak_max, max_cell_u32_f, exposure_scale, soft_knee_div]
    lattice: vec4<f32>,
    // [force_zero_flag, vert_gain, 0.0, 0.0]
    extra: vec4<f32>,
};

@group(1) @binding(0) var<uniform> u_scope: ScopeComputeUniform;
@group(1) @binding(1) var<storage, read> pcm_2048: array<vec2<f32>, 2048>;
@group(1) @binding(2) var<storage, read_write> phosphor_lattice: array<atomic<u32>>;
@group(1) @binding(3) var t_phosphor_out: texture_storage_2d<rgba16float, write>;

const SCOPE_W: u32 = 1536u;
const SCOPE_H: u32 = 768u;
const INV_SQRT2: f32 = 0.7071067811865476;
const FP_SCALE: f32 = 4096.0;
const INV_FP_SCALE: f32 = 1.0 / 4096.0;
const TRACE_THREADS: f32 = 32768.0;

fn fetch_pcm_ext(idx: i32) -> vec2<f32> {
    if (idx < 0) {
        return 2.0 * pcm_2048[0] - pcm_2048[1];
    }
    if (idx > 2047) {
        return 2.0 * pcm_2048[2047] - pcm_2048[2046];
    }
    return pcm_2048[idx];
}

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

fn eval_trace_signal(lr: vec2<f32>, trace_idx: u32, mode_i: i32) -> f32 {
    if (mode_i == 2) {
        // Mid / Side Mastering Overlay
        if (trace_idx == 0u) {
            return (lr.x + lr.y) * INV_SQRT2;
        }
        return (lr.x - lr.y) * INV_SQRT2;
    }
    return select(lr.y, lr.x, trace_idx == 0u);
}

fn map_trace_y_norm(sig: f32, trace_idx: u32, mode_i: i32, vert_gain: f32) -> f32 {
    if (mode_i == 1 || mode_i == 3) {
        // Split Dual-Beam: CH1 centered at +2.0 DIV (+0.50), CH2 at -2.0 DIV (-0.50)
        let center = select(-0.50, 0.50, trace_idx == 0u);
        let scaled = sig * (vert_gain * 0.84);
        let knee = 0.34;
        let span = 0.125;
        let lim = select(
            scaled,
            sign(scaled) * (knee + span * tanh((abs(scaled) - knee) / span)),
            abs(scaled) > knee,
        );
        return clamp(center + lim, -0.975, 0.975);
    }
    // Shared 0.0 center baseline (0.50 FS/DIV, soft-knee near ±3.88 DIV)
    let scaled = sig * vert_gain;
    let knee = 0.78;
    let span = 0.19;
    let lim = select(
        scaled,
        sign(scaled) * (knee + span * tanh((abs(scaled) - knee) / span)),
        abs(scaled) > knee,
    );
    return clamp(lim, -0.975, 0.975);
}

fn beam_rgb(trace_idx: u32, mode_i: i32) -> vec3<f32> {
    if (mode_i == 3) {
        // Tektronix 2465B Monochrome P31 (525 nm green-cyan phosphor)
        return select(
            vec3<f32>(0.16, 0.96, 0.50),
            vec3<f32>(0.22, 1.00, 0.58),
            trace_idx == 0u,
        );
    }
    if (mode_i == 2) {
        // Mid (P31 Emerald) / Side (Warm Amber-Gold #FBBF24)
        return select(
            vec3<f32>(0.984, 0.749, 0.141),
            vec3<f32>(0.204, 0.961, 0.604),
            trace_idx == 0u,
        );
    }
    // Default / Split: CH1 P31 Mint-Emerald (#34F59A), CH2 Broadcast Ice-Cyan (#38BDF8)
    return select(
        vec3<f32>(0.220, 0.741, 0.973),
        vec3<f32>(0.204, 0.961, 0.604),
        trace_idx == 0u,
    );
}

fn splat_bilinear(fx: f32, fy: f32, photon_rgb: vec3<f32>) {
    let gx = clamp(fx, 0.0, f32(SCOPE_W - 1u));
    let gy = clamp(fy, 0.0, f32(SCOPE_H - 1u));
    let ix0 = i32(floor(gx));
    let iy0 = i32(floor(gy));
    let ix1 = min(ix0 + 1, i32(SCOPE_W - 1u));
    let iy1 = min(iy0 + 1, i32(SCOPE_H - 1u));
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
    let i00 = (u32(iy0) * SCOPE_W + u32(ix0)) * 3u;
    if ((r00 | g00 | b00) != 0u) {
        atomicAdd(&phosphor_lattice[i00], r00);
        atomicAdd(&phosphor_lattice[i00 + 1u], g00);
        atomicAdd(&phosphor_lattice[i00 + 2u], b00);
    }

    let r10 = u32(clamp(photon_rgb.r * w10, 0.0, cap));
    let g10 = u32(clamp(photon_rgb.g * w10, 0.0, cap));
    let b10 = u32(clamp(photon_rgb.b * w10, 0.0, cap));
    let i10 = (u32(iy0) * SCOPE_W + u32(ix1)) * 3u;
    if ((r10 | g10 | b10) != 0u) {
        atomicAdd(&phosphor_lattice[i10], r10);
        atomicAdd(&phosphor_lattice[i10 + 1u], g10);
        atomicAdd(&phosphor_lattice[i10 + 2u], b10);
    }

    let r01 = u32(clamp(photon_rgb.r * w01, 0.0, cap));
    let g01 = u32(clamp(photon_rgb.g * w01, 0.0, cap));
    let b01 = u32(clamp(photon_rgb.b * w01, 0.0, cap));
    let i01 = (u32(iy1) * SCOPE_W + u32(ix0)) * 3u;
    if ((r01 | g01 | b01) != 0u) {
        atomicAdd(&phosphor_lattice[i01], r01);
        atomicAdd(&phosphor_lattice[i01 + 1u], g01);
        atomicAdd(&phosphor_lattice[i01 + 2u], b01);
    }

    let r11 = u32(clamp(photon_rgb.r * w11, 0.0, cap));
    let g11 = u32(clamp(photon_rgb.g * w11, 0.0, cap));
    let b11 = u32(clamp(photon_rgb.b * w11, 0.0, cap));
    let i11 = (u32(iy1) * SCOPE_W + u32(ix1)) * 3u;
    if ((r11 | g11 | b11) != 0u) {
        atomicAdd(&phosphor_lattice[i11], r11);
        atomicAdd(&phosphor_lattice[i11 + 1u], g11);
        atomicAdd(&phosphor_lattice[i11 + 2u], b11);
    }
}

@compute @workgroup_size(16, 16)
fn cs_decay(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= SCOPE_W || gid.y >= SCOPE_H) {
        return;
    }
    let base = (gid.y * SCOPE_W + gid.x) * 3u;
    let r_raw = atomicLoad(&phosphor_lattice[base]);
    let g_raw = atomicLoad(&phosphor_lattice[base + 1u]);
    let b_raw = atomicLoad(&phosphor_lattice[base + 2u]);
    if ((r_raw | g_raw | b_raw) == 0u) {
        return;
    }
    if (u_scope.extra.x > 0.5) {
        atomicStore(&phosphor_lattice[base], 0u);
        atomicStore(&phosphor_lattice[base + 1u], 0u);
        atomicStore(&phosphor_lattice[base + 2u], 0u);
        return;
    }

    let alpha = clamp(u_scope.core_params.x, 0.0, 0.992);
    let floor_u = u32(max(u_scope.physics.y, 1.0));
    let min_step = u32(max(u_scope.physics.z, 1.0));
    let max_cell = u32(max(u_scope.lattice.y, 4096.0));

    var rn = u32(max(f32(min(r_raw, max_cell)) * alpha, 0.0));
    var gn = u32(max(f32(min(g_raw, max_cell)) * alpha, 0.0));
    var bn = u32(max(f32(min(b_raw, max_cell)) * alpha, 0.0));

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
    // Z-Axis CRT Auto-Blanking: skip Pass 2 completely in silence so no flat y=0 burn-in line forms.
    if (u_scope.physics.x > 0.5 || u_scope.lattice.x <= 1.0e-5) {
        return;
    }
    let tid = gid.x;
    if (tid >= 65536u) {
        return;
    }

    let trace_idx = tid >> 15u;
    let j = tid & 32767u;
    let du = 1.0 / TRACE_THREADS;
    let u0 = f32(j) * du;
    let u1 = (f32(j) + 1.0) * du;
    let span_samples = clamp(u_scope.core_params.y, 32.0, 2040.0);
    let frac_trig = clamp(u_scope.core_params.z, 0.0, 0.9999);
    let mode_i = i32(round(u_scope.core_params.w));
    let vert_gain = clamp(u_scope.extra.y, 0.25, 2.0);
    let v0_ratio = max(u_scope.physics.w, 0.12);

    let s_mid = clamp(frac_trig + (u0 + 0.5 * du) * span_samples, 0.0, 2046.99);
    let idx_base = i32(floor(s_mid));
    let p0 = fetch_pcm_ext(idx_base - 1);
    let p1 = fetch_pcm_ext(idx_base);
    let p2 = fetch_pcm_ext(idx_base + 1);
    let p3 = fetch_pcm_ext(idx_base + 2);

    let s0 = clamp(frac_trig + u0 * span_samples, 0.0, 2046.99);
    let s1 = clamp(frac_trig + u1 * span_samples, 0.0, 2046.99);
    let t0 = s0 - f32(idx_base);
    let t1 = s1 - f32(idx_base);

    let y0_n = map_trace_y_norm(eval_trace_signal(catmull_rom_pt(p0, p1, p2, p3, t0), trace_idx, mode_i), trace_idx, mode_i, vert_gain);
    let y1_n = map_trace_y_norm(eval_trace_signal(catmull_rom_pt(p0, p1, p2, p3, t1), trace_idx, mode_i), trace_idx, mode_i, vert_gain);
    let seg_px_y = abs(y1_n - y0_n) * (f32(SCOPE_H - 1u) * 0.5);
    let micro_steps = clamp(i32(ceil(seg_px_y / 0.72)), 1, 6);
    let inv_steps = 1.0 / f32(micro_steps);
    let du_sub = du * inv_steps;
    let base_rgb = beam_rgb(trace_idx, mode_i);
    let base_flux = 0.026 * FP_SCALE;
    let v0 = v0_ratio * du_sub;

    for (var s: i32 = 0; s < micro_steps; s = s + 1) {
        let frac_s = (f32(s) + 0.5) * inv_steps;
        let uc = mix(u0, u1, frac_s);
        let tc = mix(t0, t1, frac_s);
        let lr = catmull_rom_pt(p0, p1, p2, p3, tc);
        let vel_lr = catmull_rom_vel(p0, p1, p2, p3, tc) * span_samples;
        let sig = eval_trace_signal(lr, trace_idx, mode_i);
        let d_sig_du = eval_trace_signal(vel_lr, trace_idx, mode_i);
        let y_norm = map_trace_y_norm(sig, trace_idx, mode_i, vert_gain);

        // Inverse electrostatic CRT beam sweep speed weighting in normalized screen space
        let dy_screen = (0.5 * d_sig_du * vert_gain * select(1.0, 0.84, mode_i == 1 || mode_i == 3)) * du_sub;
        let w_dwell = du_sub / sqrt(du_sub * du_sub + dy_screen * dy_screen + v0 * v0);
        // Subtle gossamer riser floor keeps vertical square-wave edges cleanly readable
        let flux = base_flux * max(w_dwell, 0.20) * select(0.90, 1.06, micro_steps == 1);

        let fx = uc * f32(SCOPE_W - 1u);
        let fy = (0.5 - 0.5 * y_norm) * f32(SCOPE_H - 1u);
        splat_bilinear(fx, fy, base_rgb * flux);
    }
}

@compute @workgroup_size(16, 16)
fn cs_resolve(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= SCOPE_W || gid.y >= SCOPE_H) {
        return;
    }
    let base = (gid.y * SCOPE_W + gid.x) * 3u;
    let r_u = atomicLoad(&phosphor_lattice[base]);
    let g_u = atomicLoad(&phosphor_lattice[base + 1u]);
    let b_u = atomicLoad(&phosphor_lattice[base + 2u]);
    if ((r_u | g_u | b_u) == 0u) {
        textureStore(t_phosphor_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(0.0));
        return;
    }

    let raw = vec3<f32>(f32(r_u), f32(g_u), f32(b_u)) * (INV_FP_SCALE * u_scope.lattice.z);
    let peak = max(max(raw.r, raw.g), raw.b);
    // Smooth shoulder compression preserving scRGB 2.2x HDR caustic peak headroom
    let hdr_peak = min(log2(1.0 + peak * 1.92) * 0.85, 2.20);
    var col = raw * (hdr_peak / max(peak, 1.0e-6));
    let core_hot = smoothstep(0.95, 2.05, hdr_peak);
    col = mix(col, vec3<f32>(hdr_peak * 0.96, hdr_peak * 1.00, hdr_peak * 0.95), core_hot * 0.42);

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
