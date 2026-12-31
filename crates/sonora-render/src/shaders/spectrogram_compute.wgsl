// Multi-Resolution Frequency-Reassigned Mastering Spectrogram GPU Compute Kernel.
// Group 0 (`GROUP0_WGSL_HEADER`) is prepended by Rust pipeline creation.

struct SpectrogramComputeUniform {
    // [col_start_f, n_cols_f, floor_db, palette_i_f]
    ring_cfg: vec4<f32>,
    // [ridge_sharpening_01, silence_flag, quench_mode_f, recolor_only_f]
    mode_cfg: vec4<f32>,
    // [trace_atk, trace_rel, peak_hold_fall_db, ms_smooth_alpha]
    ballistics: vec4<f32>,
    // [quench_damp_db, peak_hold_enabled_f, ridge_mix_floor, 0.0]
    quench_cfg: vec4<f32>,
};

@group(1) @binding(0) var<uniform> u_spec: SpectrogramComputeUniform;
// 1024 x 512 cells storing dB above -120 dBFS (0.0 = exact silence, 120.0 = 0 dBFS) so zero-init buffers are cold silent.
// x = pack2x16float(re_above_min_db, raw_above_min_db), y = pack2x16float(ms_balance, ridge_prom)
@group(1) @binding(1) var<storage, read_write> b_ring: array<vec2<u32>, 524288>;
// 512 bins: (smooth_above_min_db, peak_hold_above_min_db, smooth_ms, ridge_prominence)
@group(1) @binding(2) var<storage, read_write> b_trace: array<vec4<f32>, 512>;
@group(1) @binding(3) var t_history_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(4) var t_trace_out: texture_storage_2d<rgba16float, write>;

const SPEC_COLS: u32 = 1024u;
const SPEC_BINS: u32 = 512u;
const FLOOR_SILENCE_DB: f32 = -120.0;
const DB_RANGE_MAX: f32 = 120.0;

fn finite_clamp_hdr(v: f32) -> f32 {
    return select(0.0, v, v >= 0.0 && v < 16.0);
}

fn db_to_above_min(dbfs: f32) -> f32 {
    return clamp(dbfs - FLOOR_SILENCE_DB, 0.0, DB_RANGE_MAX);
}

fn eval_palette_magma(t: f32) -> vec3<f32> {
    let c0 = vec3<f32>(0.002, 0.001, 0.008);
    let c1 = vec3<f32>(0.240, 0.028, 0.245);
    let c2 = vec3<f32>(0.760, 0.095, 0.210);
    let c3 = vec3<f32>(1.140, 0.420, 0.085);
    let c4 = vec3<f32>(1.560, 1.020, 0.240);
    let c5 = vec3<f32>(2.350, 2.080, 1.240);
    if (t < 0.20) {
        return mix(c0, c1, t / 0.20);
    } else if (t < 0.42) {
        return mix(c1, c2, (t - 0.20) / 0.22);
    } else if (t < 0.65) {
        return mix(c2, c3, (t - 0.42) / 0.23);
    } else if (t < 0.84) {
        return mix(c3, c4, (t - 0.65) / 0.19);
    }
    return mix(c4, c5, (t - 0.84) / 0.16);
}

fn eval_palette_amber(t: f32) -> vec3<f32> {
    let c0 = vec3<f32>(0.003, 0.0015, 0.0005);
    let c1 = vec3<f32>(0.340, 0.115, 0.018);
    let c2 = vec3<f32>(0.980, 0.430, 0.055);
    let c3 = vec3<f32>(1.640, 1.080, 0.340);
    let c4 = vec3<f32>(2.280, 1.980, 1.380);
    if (t < 0.28) {
        return mix(c0, c1, t / 0.28);
    } else if (t < 0.56) {
        return mix(c1, c2, (t - 0.28) / 0.28);
    } else if (t < 0.82) {
        return mix(c2, c3, (t - 0.56) / 0.26);
    }
    return mix(c3, c4, (t - 0.82) / 0.18);
}

fn eval_palette_ice(t: f32) -> vec3<f32> {
    let c0 = vec3<f32>(0.001, 0.003, 0.008);
    let c1 = vec3<f32>(0.045, 0.180, 0.420);
    let c2 = vec3<f32>(0.160, 0.680, 0.960);
    let c3 = vec3<f32>(0.760, 1.480, 1.720);
    let c4 = vec3<f32>(1.950, 2.220, 2.380);
    if (t < 0.26) {
        return mix(c0, c1, t / 0.26);
    } else if (t < 0.54) {
        return mix(c1, c2, (t - 0.26) / 0.28);
    } else if (t < 0.82) {
        return mix(c2, c3, (t - 0.54) / 0.28);
    }
    return mix(c3, c4, (t - 0.82) / 0.18);
}

fn eval_palette_mid_side(t: f32, ms_bal: f32) -> vec3<f32> {
    let mid_c = vec3<f32>(0.03, 1.32, 0.90);
    let center_c = vec3<f32>(1.08, 0.96, 0.34);
    let side_c = vec3<f32>(1.48, 0.05, 0.50);
    let b = clamp(ms_bal, 0.0, 1.0);
    let hue = select(
        mix(center_c, side_c, (b - 0.5) * 2.0),
        mix(mid_c, center_c, b * 2.0),
        b < 0.5,
    );
    let luma = pow(clamp(t, 0.0, 1.0), 1.25) * 1.40;
    let hot = smoothstep(0.92, 1.0, t);
    return mix(hue * luma, vec3<f32>(2.10, 2.05, 1.98) * (0.72 + 0.28 * t), hot * 0.06);
}

fn eval_spectrogram_hdr(above_min_db: f32, ms_bal: f32, ridge_prom: f32, floor_db: f32, palette_i: i32) -> vec4<f32> {
    let floor_above = clamp(floor_db - FLOOR_SILENCE_DB, 0.0, 108.0);
    let span = max(DB_RANGE_MAX - floor_above, 12.0);
    let norm_01 = clamp((above_min_db - floor_above) / span, 0.0, 1.0);
    if (norm_01 <= 0.001) {
        return vec4<f32>(0.0);
    }
    let perceptual = pow(norm_01, 1.60);
    let ridge_boost = 1.0 + clamp(ridge_prom, 0.0, 1.0) * 0.36;
    let shaped = clamp(perceptual * ridge_boost, 0.0, 1.0);
    var rgb: vec3<f32>;
    if (palette_i == 1) {
        rgb = eval_palette_amber(shaped);
    } else if (palette_i == 2) {
        rgb = eval_palette_ice(shaped);
    } else if (palette_i == 3) {
        rgb = eval_palette_mid_side(shaped, ms_bal);
    } else {
        rgb = eval_palette_magma(shaped);
    }
    return vec4<f32>(
        finite_clamp_hdr(rgb.r),
        finite_clamp_hdr(rgb.g),
        finite_clamp_hdr(rgb.b),
        norm_01,
    );
}

fn blend_ridge_above_min(re_ab: f32, raw_ab: f32, ridge_mix: f32) -> f32 {
    return clamp(mix(raw_ab, re_ab, clamp(ridge_mix, 0.0, 1.0)), 0.0, DB_RANGE_MAX);
}

@compute @workgroup_size(64, 1)
fn cs_write_columns(@builtin(global_invocation_id) gid: vec3<u32>) {
    let bin_u = gid.x;
    if (bin_u >= SPEC_BINS) {
        return;
    }
    let col_step = gid.y;
    let n_cols = u32(max(round(u_spec.ring_cfg.y), 1.0));
    if (col_step >= n_cols) {
        return;
    }

    let bin_i = i32(bin_u);
    let floor_db = u_spec.ring_cfg.z;
    let palette_i = i32(round(u_spec.ring_cfg.w));
    let ridge_mix = clamp(u_spec.mode_cfg.x, 0.0, 1.0);
    let is_silent = u_spec.mode_cfg.y > 0.5;

    let cur = sonora_reassigned_spec512(bin_i);
    let re_ab = select(db_to_above_min(cur.x), 0.0, is_silent);
    let raw_ab = select(db_to_above_min(cur.y), 0.0, is_silent);
    let ms_bal = select(clamp(cur.z, 0.0, 1.0), 0.0, is_silent);
    let snap_peak_ab = select(db_to_above_min(cur.w), 0.0, is_silent);

    let db_lo = mix(
        db_to_above_min(sonora_reassigned_spec512(bin_i - 2).x),
        db_to_above_min(sonora_reassigned_spec512(bin_i - 1).x),
        0.5,
    );
    let db_hi = mix(
        db_to_above_min(sonora_reassigned_spec512(bin_i + 1).x),
        db_to_above_min(sonora_reassigned_spec512(bin_i + 2).x),
        0.5,
    );
    let floor_above_g = clamp(floor_db - FLOOR_SILENCE_DB, 0.0, 108.0);
    let ridge_gate = smoothstep(floor_above_g + 16.0, floor_above_g + 34.0, re_ab);
    let prom_raw = clamp(((re_ab - 0.5 * (db_lo + db_hi)) - 2.0) / 18.0, 0.0, 1.0) * ridge_gate;
    let ridge_prom = select(prom_raw * ridge_mix, 0.0, is_silent);
    let eff_ab = blend_ridge_above_min(re_ab, raw_ab, ridge_mix);

    let col_start = u32(max(round(u_spec.ring_cfg.x), 0.0)) & 1023u;
    let write_col = (col_start + col_step) & 1023u;
    let cell_idx = write_col * SPEC_BINS + bin_u;

    b_ring[cell_idx] = vec2<u32>(
        pack2x16float(vec2<f32>(re_ab, raw_ab)),
        pack2x16float(vec2<f32>(ms_bal, ridge_prom)),
    );
    let px_hdr = eval_spectrogram_hdr(eff_ab, ms_bal, ridge_prom, floor_db, palette_i);
    textureStore(t_history_out, vec2<i32>(i32(write_col), bin_i), px_hdr);

    if (col_step == 0u) {
        let prev = b_trace[bin_u];
        let atk = u_spec.ballistics.x;
        let rel = u_spec.ballistics.y;
        let pk_fall = u_spec.ballistics.z;
        let ms_a = u_spec.ballistics.w;

        let sm_k = select(rel, atk, eff_ab > prev.x);
        var sm_ab = mix(prev.x, eff_ab, sm_k);
        if (is_silent && sm_ab < 2.0) {
            sm_ab = 0.0;
        }
        var pk_ab = max(max(sm_ab, snap_peak_ab), prev.y - pk_fall);
        if (is_silent) {
            pk_ab = max(0.0, prev.y - max(pk_fall * 6.0, 14.0));
            if (pk_ab < 2.0) {
                pk_ab = 0.0;
            }
        }
        let sm_ms = select(mix(prev.z, ms_bal, ms_a), 0.0, is_silent);
        b_trace[bin_u] = vec4<f32>(
            clamp(sm_ab, 0.0, DB_RANGE_MAX),
            clamp(pk_ab, 0.0, DB_RANGE_MAX),
            clamp(sm_ms, 0.0, 1.0),
            ridge_prom,
        );

        let floor_above = clamp(floor_db - FLOOR_SILENCE_DB, 0.0, 108.0);
        let span = max(DB_RANGE_MAX - floor_above, 12.0);
        let live_norm = clamp((sm_ab - floor_above) / span, 0.0, 1.0);
        let peak_norm = clamp((pk_ab - floor_above) / span, 0.0, 1.0);
        textureStore(
            t_trace_out,
            vec2<i32>(bin_i, 0),
            vec4<f32>(live_norm, peak_norm, sm_ms, ridge_prom),
        );
    }
}

@compute @workgroup_size(16, 16)
fn cs_recolor_or_quench(@builtin(global_invocation_id) gid: vec3<u32>) {
    let col_u = gid.x;
    let bin_u = gid.y;
    if (col_u >= SPEC_COLS || bin_u >= SPEC_BINS) {
        return;
    }

    let floor_db = u_spec.ring_cfg.z;
    let floor_above = clamp(floor_db - FLOOR_SILENCE_DB, 0.0, 108.0);
    let palette_i = i32(round(u_spec.ring_cfg.w));
    let ridge_mix = clamp(u_spec.mode_cfg.x, 0.0, 1.0);
    let quench_mode = u_spec.mode_cfg.z > 0.5;
    let recolor_only = u_spec.mode_cfg.w > 0.5;
    let damp_db = max(u_spec.quench_cfg.x, 6.0);

    let cell_idx = col_u * SPEC_BINS + bin_u;
    let packed = b_ring[cell_idx];
    let db_pair = unpack2x16float(packed.x);
    let aux_pair = unpack2x16float(packed.y);

    var re_ab = clamp(db_pair.x, 0.0, DB_RANGE_MAX);
    var raw_ab = clamp(db_pair.y, 0.0, DB_RANGE_MAX);
    var ms_bal = clamp(aux_pair.x, 0.0, 1.0);
    var ridge_prom = clamp(aux_pair.y, 0.0, 1.0);

    if (quench_mode && !recolor_only) {
        re_ab = max(0.0, re_ab - damp_db);
        raw_ab = max(0.0, raw_ab - damp_db);
        if (re_ab <= floor_above + 1.0) {
            re_ab = 0.0;
            raw_ab = 0.0;
            ms_bal = 0.0;
            ridge_prom = 0.0;
        }
        b_ring[cell_idx] = vec2<u32>(
            pack2x16float(vec2<f32>(re_ab, raw_ab)),
            pack2x16float(vec2<f32>(ms_bal, ridge_prom)),
        );
        if (col_u == 0u) {
            let tr = b_trace[bin_u];
            var t_sm = max(0.0, tr.x - damp_db * 1.6);
            var t_pk = max(0.0, tr.y - damp_db * 1.6);
            var t_ms = tr.z * 0.5;
            if (t_sm <= floor_above + 1.0) { t_sm = 0.0; }
            if (t_pk <= floor_above + 1.0) { t_pk = 0.0; t_ms = 0.0; }
            b_trace[bin_u] = vec4<f32>(t_sm, t_pk, t_ms, 0.0);
            let span = max(DB_RANGE_MAX - floor_above, 12.0);
            textureStore(
                t_trace_out,
                vec2<i32>(i32(bin_u), 0),
                vec4<f32>(
                    clamp((t_sm - floor_above) / span, 0.0, 1.0),
                    clamp((t_pk - floor_above) / span, 0.0, 1.0),
                    t_ms,
                    0.0,
                ),
            );
        }
    }

    let eff_ab = blend_ridge_above_min(re_ab, raw_ab, ridge_mix);
    let px_hdr = eval_spectrogram_hdr(eff_ab, ms_bal, ridge_prom, floor_db, palette_i);
    textureStore(t_history_out, vec2<i32>(i32(col_u), i32(bin_u)), px_hdr);
}
