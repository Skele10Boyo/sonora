// ITU-R BS.1770-4 / EBU R128 Loudness, LRA, PLR, & 4x True-Peak History Compute Kernel.
// Group 0 (`GROUP0_WGSL_HEADER`) is prepended by Rust pipeline creation.

struct LoudnessComputeUniform {
    // [col_start_f, n_cols_f, silence_flag, quench_mode_f]
    ring_cfg: vec4<f32>,
    // [trace_atk, trace_rel, hist_atk, hist_rel]
    ballistics: vec4<f32>,
    // [damp_db, force_zero_flag, ceiling_dbtp, tgt_lufs]
    quench_cfg: vec4<f32>,
    // [hold_fall_db, 0.0, 0.0, 0.0]
    extra_cfg: vec4<f32>,
};

@group(1) @binding(0) var<uniform> u_loud: LoudnessComputeUniform;
// 1024 cols x 2 rows (zero-init = exact silence: -70 LUFS, -120 dBTP, 0 PLR, 0 ISP):
// row 0 [0..1024]:    [M_ab70, S_ab70, I_ab70, plr_lu]
// row 1 [1024..2048]: [tp_l_ab120, tp_r_ab120, tp_hold_max_ab120, isp_code]
@group(1) @binding(1) var<storage, read_write> b_history: array<vec4<f32>, 2048>;
// [0..64]: [dist_smooth_01, dist_peak_01, 0.0, 0.0]
// [64]:    [M_ab70, S_ab70, I_ab70, lra_lu]
// [65]:    [tp_l_ab120, tp_r_ab120, hold_l_ab120, hold_r_ab120]
// [66]:    [smp_pk_ab120, plr_lu, isp_warn_01, isp_clip_01]
// [67]:    [crest_db, isp_over_count, 0.0, 0.0]
@group(1) @binding(2) var<storage, read_write> b_bars_dist: array<vec4<f32>, 80>;
@group(1) @binding(3) var t_history_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(4) var t_dist_out: texture_storage_2d<rgba16float, write>;

const HIST_COLS: u32 = 1024u;
const LU_FLOOR: f32 = -70.0;
const TP_FLOOR: f32 = -120.0;
const LU_SPAN_MAX: f32 = 82.0;   // -70 .. +12 LUFS
const TP_SPAN_MAX: f32 = 156.0;  // -120 .. +36 dBTP

fn finite_pos(v: f32, hi: f32) -> f32 {
    if (v > 0.0 && v <= hi) {
        return v;
    }
    return select(0.0, hi, v > hi && v < 1.0e9);
}

@compute @workgroup_size(64, 1)
fn cs_step_loudness(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    let is_silent = u_loud.ring_cfg.z > 0.5;
    let n_cols = u32(max(round(u_loud.ring_cfg.y), 0.0));
    let col_start = u32(max(round(u_loud.ring_cfg.x), 0.0)) & 1023u;
    let ceil_dbtp = u_loud.quench_cfg.z;

    let lufs_raw = sonora_loudness_lufs_lra();
    let tp_raw = sonora_true_peak_lr_hold();
    let plr_isp_raw = sonora_loudness_plr_isp();
    let clip_raw = sonora_loudness_clip_meta();

    let m_ab = select(clamp(lufs_raw.x - LU_FLOOR, 0.0, LU_SPAN_MAX), 0.0, is_silent);
    let s_ab = select(clamp(lufs_raw.y - LU_FLOOR, 0.0, LU_SPAN_MAX), 0.0, is_silent);
    let i_ab = select(clamp(lufs_raw.z - LU_FLOOR, 0.0, LU_SPAN_MAX), 0.0, is_silent);
    let lra_v = select(finite_pos(lufs_raw.w, 60.0), 0.0, is_silent);

    let tp_l_ab = select(clamp(tp_raw.x - TP_FLOOR, 0.0, TP_SPAN_MAX), 0.0, is_silent);
    let tp_r_ab = select(clamp(tp_raw.y - TP_FLOOR, 0.0, TP_SPAN_MAX), 0.0, is_silent);
    let hd_l_ab = select(clamp(tp_raw.z - TP_FLOOR, 0.0, TP_SPAN_MAX), 0.0, is_silent);
    let hd_r_ab = select(clamp(tp_raw.w - TP_FLOOR, 0.0, TP_SPAN_MAX), 0.0, is_silent);

    let tp_max_db = max(tp_raw.x, tp_raw.y);
    let smp_ab = select(clamp(plr_isp_raw.y - TP_FLOOR, 0.0, TP_SPAN_MAX), 0.0, is_silent);
    let plr_v = select(finite_pos(plr_isp_raw.z, 60.0), 0.0, is_silent);
    let warn_v = select(select(0.0, 1.0, plr_isp_raw.w > 0.5 || tp_max_db > ceil_dbtp), 0.0, is_silent);
    let clip_v = select(select(0.0, 1.0, clip_raw.x > 0.5 || tp_max_db > 0.0), 0.0, is_silent);
    let isp_over = select(finite_pos(clip_raw.y, 60000.0), 0.0, is_silent);
    let crest_v = select(finite_pos(clip_raw.z, 60.0), 0.0, is_silent);
    let isp_code = select(select(0.0, 0.5, warn_v > 0.5), 1.0, clip_v > 0.5);

    if (idx < n_cols && n_cols > 0u) {
        let write_col = (col_start + idx) & 1023u;
        let row0 = vec4<f32>(m_ab, s_ab, i_ab, plr_v);
        let row1 = vec4<f32>(tp_l_ab, tp_r_ab, max(hd_l_ab, hd_r_ab), isp_code);
        b_history[write_col] = row0;
        b_history[HIST_COLS + write_col] = row1;
        textureStore(t_history_out, vec2<i32>(i32(write_col), 0), row0);
        textureStore(t_history_out, vec2<i32>(i32(write_col), 1), row1);
    }

    if (idx < 64u) {
        let prev = b_bars_dist[idx];
        let live_d = select(clamp(sonora_loudness_dist64(i32(idx)), 0.0, 1.0), 0.0, is_silent);
        let k = select(u_loud.ballistics.w, u_loud.ballistics.z, live_d > prev.x);
        var sm_d = mix(prev.x, live_d, k);
        var pk_d = max(sm_d, prev.y - 0.015);
        if (is_silent && sm_d < 0.004) {
            sm_d = 0.0;
        }
        if (is_silent && pk_d < 0.008) {
            pk_d = 0.0;
        }
        let val = vec4<f32>(clamp(sm_d, 0.0, 1.0), clamp(pk_d, 0.0, 1.0), 0.0, 0.0);
        b_bars_dist[idx] = val;
        textureStore(t_dist_out, vec2<i32>(i32(idx), 0), val);
    } else if (idx == 64u) {
        let prev = b_bars_dist[64];
        let km = select(u_loud.ballistics.y, u_loud.ballistics.x, m_ab > prev.x);
        let ks = select(u_loud.ballistics.y, u_loud.ballistics.x, s_ab > prev.y);
        let ki = select(u_loud.ballistics.y, u_loud.ballistics.x, i_ab > prev.z);
        var sm_m = mix(prev.x, m_ab, km);
        var sm_s = mix(prev.y, s_ab, ks);
        var sm_i = mix(prev.z, i_ab, ki);
        var sm_lra = mix(prev.w, lra_v, 0.35);
        if (is_silent && sm_m < 0.5) { sm_m = 0.0; }
        if (is_silent && sm_s < 0.5) { sm_s = 0.0; }
        if (is_silent && sm_i < 0.5) { sm_i = 0.0; }
        if (is_silent && sm_lra < 0.1) { sm_lra = 0.0; }
        let val = vec4<f32>(sm_m, sm_s, sm_i, sm_lra);
        b_bars_dist[64] = val;
        textureStore(t_dist_out, vec2<i32>(64, 0), val);
    } else if (idx == 65u) {
        let prev = b_bars_dist[65];
        let kl = select(u_loud.ballistics.y, u_loud.ballistics.x, tp_l_ab > prev.x);
        let kr = select(u_loud.ballistics.y, u_loud.ballistics.x, tp_r_ab > prev.y);
        let fall = max(u_loud.extra_cfg.x, 0.05);
        var sm_l = mix(prev.x, tp_l_ab, kl);
        var sm_r = mix(prev.y, tp_r_ab, kr);
        var pk_l = max(max(sm_l, hd_l_ab), prev.z - fall);
        var pk_r = max(max(sm_r, hd_r_ab), prev.w - fall);
        if (is_silent) {
            if (sm_l < 0.5) { sm_l = 0.0; }
            if (sm_r < 0.5) { sm_r = 0.0; }
            if (pk_l < 0.5) { pk_l = 0.0; }
            if (pk_r < 0.5) { pk_r = 0.0; }
        }
        let val = vec4<f32>(sm_l, sm_r, pk_l, pk_r);
        b_bars_dist[65] = val;
        textureStore(t_dist_out, vec2<i32>(65, 0), val);
    } else if (idx == 66u) {
        let prev = b_bars_dist[66];
        let val = vec4<f32>(
            select(mix(prev.x, smp_ab, 0.6), 0.0, is_silent),
            select(mix(prev.y, plr_v, 0.35), 0.0, is_silent),
            warn_v,
            clip_v,
        );
        b_bars_dist[66] = val;
        textureStore(t_dist_out, vec2<i32>(66, 0), val);
    } else if (idx == 67u) {
        let val = vec4<f32>(crest_v, isp_over, 0.0, 0.0);
        b_bars_dist[67] = val;
        textureStore(t_dist_out, vec2<i32>(67, 0), val);
    } else if (idx < 80u) {
        b_bars_dist[idx] = vec4<f32>(0.0);
        textureStore(t_dist_out, vec2<i32>(i32(idx), 0), vec4<f32>(0.0));
    }
}

@compute @workgroup_size(64, 1)
fn cs_quench_loudness(@builtin(global_invocation_id) gid: vec3<u32>) {
    let col_u = gid.x;
    if (col_u >= HIST_COLS) {
        return;
    }
    let damp = max(u_loud.quench_cfg.x, 16.0);
    let force_zero = u_loud.quench_cfg.y > 0.5;

    var r0 = b_history[col_u];
    var r1 = b_history[HIST_COLS + col_u];
    if (force_zero) {
        r0 = vec4<f32>(0.0);
        r1 = vec4<f32>(0.0);
    } else {
        r0 = max(vec4<f32>(0.0), r0 - vec4<f32>(damp, damp, damp, damp * 0.8));
        r1 = max(vec4<f32>(0.0), r1 - vec4<f32>(damp * 1.4, damp * 1.4, damp * 1.4, 0.35));
        if (r0.x < 1.0) { r0.x = 0.0; }
        if (r0.y < 1.0) { r0.y = 0.0; }
        if (r0.z < 1.0) { r0.z = 0.0; }
        if (r0.w < 1.0) { r0.w = 0.0; }
        if (r1.x < 1.0) { r1.x = 0.0; }
        if (r1.y < 1.0) { r1.y = 0.0; }
        if (r1.z < 1.0) { r1.z = 0.0; }
        if (r1.w < 0.25) { r1.w = 0.0; }
    }
    b_history[col_u] = r0;
    b_history[HIST_COLS + col_u] = r1;
    textureStore(t_history_out, vec2<i32>(i32(col_u), 0), r0);
    textureStore(t_history_out, vec2<i32>(i32(col_u), 1), r1);

    if (col_u < 80u) {
        var b = b_bars_dist[col_u];
        if (force_zero) {
            b = vec4<f32>(0.0);
        } else if (col_u < 64u) {
            b = max(vec4<f32>(0.0), b - vec4<f32>(0.25, 0.25, 0.0, 0.0));
            if (b.x < 0.01) { b.x = 0.0; }
            if (b.y < 0.01) { b.y = 0.0; }
        } else {
            b = max(vec4<f32>(0.0), b - vec4<f32>(damp * 1.4));
            if (b.x < 1.0) { b.x = 0.0; }
            if (b.y < 1.0) { b.y = 0.0; }
            if (b.z < 1.0) { b.z = 0.0; }
            if (b.w < 1.0) { b.w = 0.0; }
        }
        b_bars_dist[col_u] = b;
        textureStore(t_dist_out, vec2<i32>(i32(col_u), 0), b);
    }
}
