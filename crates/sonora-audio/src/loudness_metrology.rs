use std::f64::consts::PI;

use sonora_core::{
    fin0, fin0_f64, flush_denorm_f64, AudioFrameSnapshot, LOUDNESS_DIST_BINS, LOUDNESS_FLOOR_LUFS,
    SILENCE_FLOOR_DB,
};

/// Fixed `0.1 LU` histogram bin count across `-70.0 .. +5.0 LUFS` (zero heap growth).
pub const BS1770_HIST_BINS: usize = 750;
const HIST_MIN_LU: f64 = -70.0;
const HIST_MAX_LU: f64 = 5.0;
const DIST_MIN_LU: f64 = -62.0;

const SUB_SLOTS_TOTAL: usize = 120; // 120 * 25 ms = 3.0 s Short-Term window
const SUB_SLOTS_MOMENTARY: usize = 16; // 16 * 25 ms = 400 ms Momentary window
const SUB_SLOTS_PER_HOP: usize = 4; // 4 * 25 ms = 100 ms (10 Hz) BS.1770-4 gating hop
const TP_TAPS_PER_PHASE: usize = 12; // 4 phases * 12 taps = 48-tap Hann-windowed sinc
const TP_PHASES: usize = 4;

const ISP_WARN_LIN: f64 = 0.891_250_938_133_745_6; // -1.0 dBTP
const ISP_CLIP_LIN: f64 = 1.000_575_811_859_500_5; // +0.005 dBTP
const ISP_EVENT_COOLDOWN_SAMPLES: u32 = 32;
const HOLD_DURATION_SEC: f64 = 1.5;
const HOLD_DECAY_DB_PER_SEC: f64 = 12.0;
const LIVE_AUTO_QUENCH_SEC: f64 = 0.42;

/// Zero-allocation snapshot frame emitted by `LoudnessMasteringMeter::commit_hop`.
#[derive(Clone, Copy, Debug)]
pub struct LoudnessMetrologyFrame {
    pub momentary_lufs: f32,
    pub short_term_lufs: f32,
    pub integrated_lufs: f32,
    pub lra_lu: f32,
    pub true_peak_dbfs: f32,
    pub true_peak_l_dbtp: f32,
    pub true_peak_r_dbtp: f32,
    pub true_peak_hold_l_dbtp: f32,
    pub true_peak_hold_r_dbtp: f32,
    pub sample_peak_dbfs: f32,
    pub plr_lu: f32,
    pub isp_warn_flag: f32,
    pub isp_clip_flag: f32,
    pub isp_over_count: u32,
    pub crest_factor_db: f32,
    pub loudness_dist_64: [f32; LOUDNESS_DIST_BINS],
}

impl Default for LoudnessMetrologyFrame {
    fn default() -> Self {
        Self {
            momentary_lufs: LOUDNESS_FLOOR_LUFS,
            short_term_lufs: LOUDNESS_FLOOR_LUFS,
            integrated_lufs: LOUDNESS_FLOOR_LUFS,
            lra_lu: 0.0,
            true_peak_dbfs: SILENCE_FLOOR_DB,
            true_peak_l_dbtp: SILENCE_FLOOR_DB,
            true_peak_r_dbtp: SILENCE_FLOOR_DB,
            true_peak_hold_l_dbtp: SILENCE_FLOOR_DB,
            true_peak_hold_r_dbtp: SILENCE_FLOOR_DB,
            sample_peak_dbfs: SILENCE_FLOOR_DB,
            plr_lu: 0.0,
            isp_warn_flag: 0.0,
            isp_clip_flag: 0.0,
            isp_over_count: 0,
            crest_factor_db: 0.0,
            loudness_dist_64: [0.0; LOUDNESS_DIST_BINS],
        }
    }
}

impl LoudnessMetrologyFrame {
    #[inline]
    pub fn write_to_snapshot(&self, snap: &mut AudioFrameSnapshot) {
        snap.momentary_lufs = self.momentary_lufs;
        snap.short_term_lufs = self.short_term_lufs;
        snap.integrated_lufs = self.integrated_lufs;
        snap.lra_lu = self.lra_lu;
        snap.true_peak_dbfs = self.true_peak_dbfs;
        snap.true_peak_l_dbtp = self.true_peak_l_dbtp;
        snap.true_peak_r_dbtp = self.true_peak_r_dbtp;
        snap.true_peak_hold_l_dbtp = self.true_peak_hold_l_dbtp;
        snap.true_peak_hold_r_dbtp = self.true_peak_hold_r_dbtp;
        snap.sample_peak_dbfs = self.sample_peak_dbfs;
        snap.plr_lu = self.plr_lu;
        snap.isp_warn_flag = self.isp_warn_flag;
        snap.isp_clip_flag = self.isp_clip_flag;
        snap.isp_over_count = self.isp_over_count;
        snap.crest_factor_db = self.crest_factor_db;
        snap.loudness_dist_64 = self.loudness_dist_64;
    }
}

/// Zero-allocation ITU-R BS.1770-4 / EBU R128 loudness, EBU Tech 3342 LRA, PLR,
/// and 4x oversampled 48-tap Hann-windowed sinc polyphase True-Peak (`dBTP`) analyzer.
/// All internal state, rings, histograms, and FIR delay lines live strictly inline.
pub struct LoudnessMasteringMeter {
    sr_u32: u32,
    sr: f64,
    auto_quench_sec: Option<f64>,

    // Sample-rate-adaptive K-weighting cascade: [b0, b1, b2, a1, a2]
    s1: [f64; 5],
    s2: [f64; 5],
    kz: [f64; 8], // [L s1 z1, L s1 z2, L s2 z1, L s2 z2, R s1 z1, R s1 z2, R s2 z1, R s2 z2]

    // 25 ms rectangular K-weighted energy ring (120 slots = 3.0 s; 16 slots = 400 ms)
    sub_len: usize,
    sub_acc: f64,
    sub_n: usize,
    ring_25ms: [f64; SUB_SLOTS_TOTAL],
    ring_idx: usize,
    ring_fill: usize,
    sub_since_hop: usize,

    // Fixed-bin (0.1 LU across -70.0..+5.0 LUFS) dual-gating histograms
    i_cnt: [u32; BS1770_HIST_BINS],
    i_energy: [f64; BS1770_HIST_BINS],
    abs_sum_i: f64,
    abs_cnt_i: u64,
    s_cnt: [u32; BS1770_HIST_BINS],
    s_energy: [f64; BS1770_HIST_BINS],
    abs_sum_s: f64,
    abs_cnt_s: u64,

    // 4x oversampled 48-tap Hann-windowed sinc polyphase FIR interpolator
    tp_phases: [[f64; TP_TAPS_PER_PHASE]; TP_PHASES],
    tp_hist_l: [f64; TP_TAPS_PER_PHASE],
    tp_hist_r: [f64; TP_TAPS_PER_PHASE],
    tp_idx: usize,

    // Per-hop / ballistic peak, hold, RMS & ISP trackers
    hop_tp_l: f64,
    hop_tp_r: f64,
    hop_sample_peak: f64,
    env_tp_l: f64,
    env_tp_r: f64,
    env_sample_peak: f64,
    hold_tp_l: f64,
    hold_tp_r: f64,
    hold_timer_l: f64,
    hold_timer_r: f64,
    rms_ms: f64,
    rms_alpha: f64,
    isp_cooldown: u32,
    isp_over_count: u32,
    isp_warn_active: bool,
    isp_clip_active: bool,
    frame: LoudnessMetrologyFrame,
}

impl LoudnessMasteringMeter {
    /// Creates a live streaming meter that automatically quenches to exact cold baseline
    /// after `0.42 s` of sustained digital silence so Gate C settles cleanly.
    pub fn new(sample_rate: u32) -> Self {
        Self::with_auto_quench(sample_rate, Some(LIVE_AUTO_QUENCH_SEC))
    }

    /// Creates a meter with configurable silence auto-quench (`None` for offline compliance runs).
    pub fn with_auto_quench(sample_rate: u32, auto_quench_sec: Option<f64>) -> Self {
        let sr_u32 = sample_rate.max(8_000);
        let sr = sr_u32 as f64;
        let (s1, s2) = compute_k_weighting_coeffs(sr);
        let tp_phases = [
            build_hann_sinc_phase(0.0),
            build_hann_sinc_phase(0.25),
            build_hann_sinc_phase(0.50),
            build_hann_sinc_phase(0.75),
        ];
        Self {
            sr_u32,
            sr,
            auto_quench_sec,
            s1,
            s2,
            kz: [0.0; 8],
            sub_len: (sr / 40.0).round().max(8.0) as usize,
            sub_acc: 0.0,
            sub_n: 0,
            ring_25ms: [0.0; SUB_SLOTS_TOTAL],
            ring_idx: 0,
            ring_fill: 0,
            sub_since_hop: 0,
            i_cnt: [0; BS1770_HIST_BINS],
            i_energy: [0.0; BS1770_HIST_BINS],
            abs_sum_i: 0.0,
            abs_cnt_i: 0,
            s_cnt: [0; BS1770_HIST_BINS],
            s_energy: [0.0; BS1770_HIST_BINS],
            abs_sum_s: 0.0,
            abs_cnt_s: 0,
            tp_phases,
            tp_hist_l: [0.0; TP_TAPS_PER_PHASE],
            tp_hist_r: [0.0; TP_TAPS_PER_PHASE],
            tp_idx: 0,
            hop_tp_l: 0.0,
            hop_tp_r: 0.0,
            hop_sample_peak: 0.0,
            env_tp_l: 0.0,
            env_tp_r: 0.0,
            env_sample_peak: 0.0,
            hold_tp_l: 0.0,
            hold_tp_r: 0.0,
            hold_timer_l: 0.0,
            hold_timer_r: 0.0,
            rms_ms: 0.0,
            rms_alpha: 1.0 - (-1.0 / (sr * 0.250)).exp(),
            isp_cooldown: 0,
            isp_over_count: 0,
            isp_warn_active: false,
            isp_clip_active: false,
            frame: LoudnessMetrologyFrame::default(),
        }
    }

    /// Recomputes K-weighting biquad coefficients for a new sample rate with zero heap allocations.
    pub fn ensure_sample_rate(&mut self, sample_rate: u32) {
        let sr_u32 = sample_rate.max(8_000);
        if sr_u32 == self.sr_u32 {
            return;
        }
        self.sr_u32 = sr_u32;
        self.sr = sr_u32 as f64;
        let (s1, s2) = compute_k_weighting_coeffs(self.sr);
        self.s1 = s1;
        self.s2 = s2;
        self.sub_len = (self.sr / 40.0).round().max(8.0) as usize;
        self.rms_alpha = 1.0 - (-1.0 / (self.sr * 0.250)).exp();
        self.reset_immediate_zero();
    }

    /// Immediately resets all K-weighting filters, sliding windows, histograms, peak holds,
    /// and ISP counters to exact cold baseline.
    pub fn reset_immediate_zero(&mut self) {
        self.kz = [0.0; 8];
        self.sub_acc = 0.0;
        self.sub_n = 0;
        self.ring_25ms = [0.0; SUB_SLOTS_TOTAL];
        self.ring_idx = 0;
        self.ring_fill = 0;
        self.sub_since_hop = 0;
        self.i_cnt = [0; BS1770_HIST_BINS];
        self.i_energy = [0.0; BS1770_HIST_BINS];
        self.abs_sum_i = 0.0;
        self.abs_cnt_i = 0;
        self.s_cnt = [0; BS1770_HIST_BINS];
        self.s_energy = [0.0; BS1770_HIST_BINS];
        self.abs_sum_s = 0.0;
        self.abs_cnt_s = 0;
        self.tp_hist_l = [0.0; TP_TAPS_PER_PHASE];
        self.tp_hist_r = [0.0; TP_TAPS_PER_PHASE];
        self.tp_idx = 0;
        self.hop_tp_l = 0.0;
        self.hop_tp_r = 0.0;
        self.hop_sample_peak = 0.0;
        self.env_tp_l = 0.0;
        self.env_tp_r = 0.0;
        self.env_sample_peak = 0.0;
        self.hold_tp_l = 0.0;
        self.hold_tp_r = 0.0;
        self.hold_timer_l = 0.0;
        self.hold_timer_r = 0.0;
        self.rms_ms = 0.0;
        self.isp_cooldown = 0;
        self.isp_over_count = 0;
        self.isp_warn_active = false;
        self.isp_clip_active = false;
        self.frame = LoudnessMetrologyFrame::default();
    }

    #[inline(always)]
    pub fn step_sample(&mut self, xl_raw: f64, xr_raw: f64) {
        let xl = sanitize_sample_f64(xl_raw);
        let xr = sanitize_sample_f64(xr_raw);

        // BS.1770-4 K-weighting stage 1 (high-shelf) + stage 2 (RLB high-pass), DF2T f64.
        let l1 = sanitize_state_f64(self.s1[0] * xl + self.kz[0]);
        self.kz[0] = sanitize_state_f64(self.s1[1] * xl - self.s1[3] * l1 + self.kz[1]);
        self.kz[1] = sanitize_state_f64(self.s1[2] * xl - self.s1[4] * l1);
        let l2 = sanitize_state_f64(self.s2[0] * l1 + self.kz[2]);
        self.kz[2] = sanitize_state_f64(self.s2[1] * l1 - self.s2[3] * l2 + self.kz[3]);
        self.kz[3] = sanitize_state_f64(self.s2[2] * l1 - self.s2[4] * l2);

        let r1 = sanitize_state_f64(self.s1[0] * xr + self.kz[4]);
        self.kz[4] = sanitize_state_f64(self.s1[1] * xr - self.s1[3] * r1 + self.kz[5]);
        self.kz[5] = sanitize_state_f64(self.s1[2] * xr - self.s1[4] * r1);
        let r2 = sanitize_state_f64(self.s2[0] * r1 + self.kz[6]);
        self.kz[6] = sanitize_state_f64(self.s2[1] * r1 - self.s2[3] * r2 + self.kz[7]);
        self.kz[7] = sanitize_state_f64(self.s2[2] * r1 - self.s2[4] * r2);

        // Channel-averaged stereo K-weighted power: 0 dBFS 1 kHz stereo sine -> -3.047 LUFS.
        let k_pwr = 0.5 * fin0_f64(l2 * l2 + r2 * r2).min(1.0e8);
        self.sub_acc += k_pwr;
        self.sub_n += 1;

        // 1x digital sample peak tracker
        let smp_pk = xl.abs().max(xr.abs());
        if smp_pk > self.hop_sample_peak {
            self.hop_sample_peak = smp_pk;
        }

        // 4x oversampled 48-tap Hann-windowed sinc polyphase FIR interpolator
        self.tp_hist_l[self.tp_idx] = xl;
        self.tp_hist_r[self.tp_idx] = xr;
        let mut tp_l = xl.abs();
        let mut tp_r = xr.abs();
        for phase in &self.tp_phases {
            let mut sum_l = 0.0_f64;
            let mut sum_r = 0.0_f64;
            for (k, &coef) in phase.iter().enumerate() {
                let h_idx = (self.tp_idx + TP_TAPS_PER_PHASE - k) % TP_TAPS_PER_PHASE;
                sum_l += self.tp_hist_l[h_idx] * coef;
                sum_r += self.tp_hist_r[h_idx] * coef;
            }
            tp_l = tp_l.max(sum_l.abs());
            tp_r = tp_r.max(sum_r.abs());
        }
        self.tp_idx = (self.tp_idx + 1) % TP_TAPS_PER_PHASE;
        tp_l = sanitize_sample_f64(tp_l).abs();
        tp_r = sanitize_sample_f64(tp_r).abs();

        if tp_l > self.hop_tp_l {
            self.hop_tp_l = tp_l;
        }
        if tp_r > self.hop_tp_r {
            self.hop_tp_r = tp_r;
        }

        let tp_max = tp_l.max(tp_r);
        if tp_max > ISP_WARN_LIN {
            self.isp_warn_active = true;
        }
        if self.isp_cooldown > 0 {
            self.isp_cooldown -= 1;
        }
        if tp_max > ISP_CLIP_LIN {
            self.isp_clip_active = true;
            if self.isp_cooldown == 0 {
                self.isp_over_count = self.isp_over_count.saturating_add(1);
                self.isp_cooldown = ISP_EVENT_COOLDOWN_SAMPLES;
            }
        }

        let raw_pwr = 0.5 * fin0_f64(xl * xl + xr * xr).min(256.0);
        self.rms_ms = flush_denorm_f64(self.rms_ms + self.rms_alpha * (raw_pwr - self.rms_ms));

        if self.sub_n >= self.sub_len {
            let slot_ms = self.sub_acc / self.sub_n as f64;
            self.sub_acc = 0.0;
            self.sub_n = 0;
            self.push_25ms_slot(slot_ms);
        }
    }

    pub fn apply_silence_damp(&mut self, damp: f64) {
        let d = if damp.is_finite() { damp.clamp(0.0, 1.0) } else { 0.0 };
        self.env_tp_l *= d;
        self.env_tp_r *= d;
        self.env_sample_peak *= d;
        if self.env_tp_l < 1.0e-7 {
            self.env_tp_l = 0.0;
        }
        if self.env_tp_r < 1.0e-7 {
            self.env_tp_r = 0.0;
        }
        if self.env_sample_peak < 1.0e-7 {
            self.env_sample_peak = 0.0;
        }
        self.rms_ms *= d * d;
        if self.rms_ms < 1.0e-12 {
            self.rms_ms = 0.0;
        }
        for z in &mut self.kz {
            *z *= d;
            if z.abs() < 1.0e-8 {
                *z = 0.0;
            }
        }
        let d2 = d * d;
        self.sub_acc *= d2;
        if self.sub_acc < 1.0e-12 {
            self.sub_acc = 0.0;
        }
        for v in &mut self.ring_25ms {
            *v *= d2;
            if *v < 1.0e-12 {
                *v = 0.0;
            }
        }
    }

    /// Commits one analysis hop (typically 256 samples) and returns the sanitized metrology frame.
    pub fn commit_hop(&mut self, silent_samples: u64, hop_samples: usize) -> LoudnessMetrologyFrame {
        let dt = (hop_samples.max(1) as f64) / self.sr;
        let silence_sec = silent_samples as f64 / self.sr;
        if let Some(quench_sec) = self.auto_quench_sec {
            if silence_sec >= quench_sec {
                self.reset_immediate_zero();
                return self.frame;
            }
        }

        // Ballistic peak envelopes (~120 ms release) + 1.5 s peak-hold with 12 dB/s fall.
        let rel = (-dt / 0.120).exp();
        self.env_tp_l = (self.env_tp_l * rel).max(self.hop_tp_l);
        self.env_tp_r = (self.env_tp_r * rel).max(self.hop_tp_r);
        self.env_sample_peak = (self.env_sample_peak * rel).max(self.hop_sample_peak);
        self.hop_tp_l = 0.0;
        self.hop_tp_r = 0.0;
        self.hop_sample_peak = 0.0;

        let hold_fall = 10.0_f64.powf((-HOLD_DECAY_DB_PER_SEC * dt) / 20.0);
        if self.env_tp_l >= self.hold_tp_l {
            self.hold_tp_l = self.env_tp_l;
            self.hold_timer_l = HOLD_DURATION_SEC;
        } else if self.hold_timer_l > 0.0 {
            self.hold_timer_l = (self.hold_timer_l - dt).max(0.0);
        } else {
            self.hold_tp_l *= hold_fall;
        }
        if self.env_tp_r >= self.hold_tp_r {
            self.hold_tp_r = self.env_tp_r;
            self.hold_timer_r = HOLD_DURATION_SEC;
        } else if self.hold_timer_r > 0.0 {
            self.hold_timer_r = (self.hold_timer_r - dt).max(0.0);
        } else {
            self.hold_tp_r *= hold_fall;
        }

        let m_ms = self.window_mean_ms(SUB_SLOTS_MOMENTARY);
        let s_ms = self.window_mean_ms(SUB_SLOTS_TOTAL);
        let m_lu = ms_to_lufs(m_ms);
        let s_lu = ms_to_lufs(s_ms);

        let tp_l_db = lin_to_dbtp(self.env_tp_l);
        let tp_r_db = lin_to_dbtp(self.env_tp_r);
        let hold_l_db = lin_to_dbtp(self.hold_tp_l);
        let hold_r_db = lin_to_dbtp(self.hold_tp_r);
        let tp_max_db = tp_l_db.max(tp_r_db);
        let hold_max_db = hold_l_db.max(hold_r_db);
        let smp_db = lin_to_dbtp(self.env_sample_peak);

        if hold_max_db <= -1.0 {
            self.isp_warn_active = false;
        }
        if hold_max_db <= 0.0 {
            self.isp_clip_active = false;
        }

        let mom_f = fin0(m_lu as f32).clamp(LOUDNESS_FLOOR_LUFS, 12.0);
        let st_f = fin0(s_lu as f32).clamp(LOUDNESS_FLOOR_LUFS, 12.0);
        let int_f = if self.abs_cnt_i > 0 {
            self.frame.integrated_lufs
        } else if mom_f > LOUDNESS_FLOOR_LUFS {
            mom_f
        } else {
            LOUDNESS_FLOOR_LUFS
        };

        let plr = if st_f > LOUDNESS_FLOOR_LUFS + 0.5 && hold_max_db > SILENCE_FLOOR_DB as f64 + 1.0 {
            fin0((hold_max_db as f32) - st_f).clamp(0.0, 60.0)
        } else {
            0.0
        };
        let rms_lin = self.rms_ms.max(0.0).sqrt();
        let tp_max_lin = self.env_tp_l.max(self.env_tp_r);
        let crest = if rms_lin > 1.0e-6 && tp_max_lin > rms_lin {
            fin0((20.0 * (tp_max_lin / rms_lin).log10()) as f32).clamp(0.0, 60.0)
        } else {
            0.0
        };

        self.frame.momentary_lufs = mom_f;
        self.frame.short_term_lufs = st_f;
        self.frame.integrated_lufs = int_f;
        self.frame.true_peak_dbfs = fin0(tp_max_db as f32).clamp(SILENCE_FLOOR_DB, 36.0);
        self.frame.true_peak_l_dbtp = fin0(tp_l_db as f32).clamp(SILENCE_FLOOR_DB, 36.0);
        self.frame.true_peak_r_dbtp = fin0(tp_r_db as f32).clamp(SILENCE_FLOOR_DB, 36.0);
        self.frame.true_peak_hold_l_dbtp = fin0(hold_l_db as f32).clamp(SILENCE_FLOOR_DB, 36.0);
        self.frame.true_peak_hold_r_dbtp = fin0(hold_r_db as f32).clamp(SILENCE_FLOOR_DB, 36.0);
        self.frame.sample_peak_dbfs = fin0(smp_db as f32).clamp(SILENCE_FLOOR_DB, 36.0);
        self.frame.plr_lu = plr;
        self.frame.isp_warn_flag = if self.isp_warn_active { 1.0 } else { 0.0 };
        self.frame.isp_clip_flag = if self.isp_clip_active { 1.0 } else { 0.0 };
        self.frame.isp_over_count = self.isp_over_count;
        self.frame.crest_factor_db = crest;
        self.frame
    }

    pub fn current_frame(&self) -> LoudnessMetrologyFrame {
        self.frame
    }

    fn push_25ms_slot(&mut self, slot_ms: f64) {
        self.ring_25ms[self.ring_idx] = fin0_f64(slot_ms).max(0.0);
        self.ring_idx = (self.ring_idx + 1) % SUB_SLOTS_TOTAL;
        if self.ring_fill < SUB_SLOTS_TOTAL {
            self.ring_fill += 1;
        }
        self.sub_since_hop += 1;
        if self.sub_since_hop < SUB_SLOTS_PER_HOP {
            return;
        }
        self.sub_since_hop = 0;

        // 100 ms (10 Hz) BS.1770-4 gating block update
        if self.ring_fill >= SUB_SLOTS_MOMENTARY {
            let m_ms = self.completed_mean_ms(SUB_SLOTS_MOMENTARY);
            let m_lu = ms_to_lufs(m_ms);
            if m_lu > HIST_MIN_LU {
                let b = lu_to_bin750(m_lu);
                self.i_cnt[b] = self.i_cnt[b].saturating_add(1);
                self.i_energy[b] += m_ms;
                self.abs_sum_i += m_ms;
                self.abs_cnt_i = self.abs_cnt_i.saturating_add(1);
            }
        }
        if self.ring_fill >= SUB_SLOTS_TOTAL {
            let s_ms = self.completed_mean_ms(SUB_SLOTS_TOTAL);
            let s_lu = ms_to_lufs(s_ms);
            if s_lu > HIST_MIN_LU {
                let b = lu_to_bin750(s_lu);
                self.s_cnt[b] = self.s_cnt[b].saturating_add(1);
                self.s_energy[b] += s_ms;
                self.abs_sum_s += s_ms;
                self.abs_cnt_s = self.abs_cnt_s.saturating_add(1);
            }
        }
        self.recompute_gated_stats();
    }

    fn completed_mean_ms(&self, slots: usize) -> f64 {
        let count = self.ring_fill.min(slots);
        if count == 0 {
            return 0.0;
        }
        let mut sum = 0.0_f64;
        for k in 0..count {
            let idx = (self.ring_idx + SUB_SLOTS_TOTAL - 1 - k) % SUB_SLOTS_TOTAL;
            sum += self.ring_25ms[idx];
        }
        sum / count as f64
    }

    fn window_mean_ms(&self, slots: usize) -> f64 {
        let sl = self.sub_len as f64;
        if self.ring_fill >= slots {
            let full = slots - 1;
            let mut sum = self.sub_acc;
            for k in 0..full {
                let idx = (self.ring_idx + SUB_SLOTS_TOTAL - 1 - k) % SUB_SLOTS_TOTAL;
                sum += self.ring_25ms[idx] * sl;
            }
            let oldest_idx = (self.ring_idx + SUB_SLOTS_TOTAL - slots) % SUB_SLOTS_TOTAL;
            let rem = (self.sub_len.saturating_sub(self.sub_n)) as f64;
            sum += self.ring_25ms[oldest_idx] * rem;
            sum / (slots as f64 * sl)
        } else {
            let denom = self.ring_fill as f64 * sl + self.sub_n as f64;
            if denom <= 0.0 {
                return 0.0;
            }
            let mut sum = self.sub_acc;
            for k in 0..self.ring_fill {
                let idx = (self.ring_idx + SUB_SLOTS_TOTAL - 1 - k) % SUB_SLOTS_TOTAL;
                sum += self.ring_25ms[idx] * sl;
            }
            sum / denom
        }
    }

    fn recompute_gated_stats(&mut self) {
        if self.abs_cnt_i > 0 {
            let abs_lu = ms_to_lufs(self.abs_sum_i / self.abs_cnt_i as f64);
            let rel_gate = abs_lu - 10.0;
            let start_bin = lu_to_bin750(rel_gate);
            let mut g_sum = 0.0_f64;
            let mut g_cnt = 0_u64;
            for b in start_bin..BS1770_HIST_BINS {
                g_sum += self.i_energy[b];
                g_cnt += self.i_cnt[b] as u64;
            }
            if g_cnt > 0 {
                self.frame.integrated_lufs =
                    fin0(ms_to_lufs(g_sum / g_cnt as f64) as f32).clamp(LOUDNESS_FLOOR_LUFS, 12.0);
            }
        }

        if self.abs_cnt_s >= 2 {
            let s_abs_lu = ms_to_lufs(self.abs_sum_s / self.abs_cnt_s as f64);
            let start_bin = lu_to_bin750(s_abs_lu - 20.0);
            let mut valid_cnt = 0_u64;
            for b in start_bin..BS1770_HIST_BINS {
                valid_cnt += self.s_cnt[b] as u64;
            }
            if valid_cnt >= 2 {
                let lu_10 = hist_percentile_lu(&self.s_cnt, start_bin, valid_cnt, 0.10);
                let lu_95 = hist_percentile_lu(&self.s_cnt, start_bin, valid_cnt, 0.95);
                self.frame.lra_lu = fin0((lu_95 - lu_10) as f32).clamp(0.0, 60.0);
            }
        }

        // Populate 64-bin 1.0 LU display histogram across -62.0..+2.0 LUFS
        let src = if self.abs_cnt_s >= 2 { &self.s_cnt } else { &self.i_cnt };
        let mut raw = [0_u32; LOUDNESS_DIST_BINS];
        let mut max_bin = 0_u32;
        for (d, slot) in raw.iter_mut().enumerate() {
            let lu_start = DIST_MIN_LU + d as f64;
            let b0 = ((lu_start - HIST_MIN_LU) * 10.0).round().max(0.0) as usize;
            let b1 = (b0 + 10).min(BS1770_HIST_BINS);
            let mut c = 0_u32;
            for &cnt in &src[b0..b1] {
                c = c.saturating_add(cnt);
            }
            *slot = c;
            if c > max_bin {
                max_bin = c;
            }
        }
        if max_bin > 0 {
            let inv = 1.0 / max_bin as f32;
            for d in 0..LOUDNESS_DIST_BINS {
                self.frame.loudness_dist_64[d] = (raw[d] as f32 * inv).clamp(0.0, 1.0);
            }
        } else {
            self.frame.loudness_dist_64 = [0.0; LOUDNESS_DIST_BINS];
        }
    }
}

fn hist_percentile_lu(cnt: &[u32; BS1770_HIST_BINS], start_bin: usize, total: u64, q: f64) -> f64 {
    let target_pos = (total as f64 * q).clamp(0.0, total as f64);
    let mut acc = 0.0_f64;
    for (b, &c_u32) in cnt.iter().enumerate().skip(start_bin) {
        if c_u32 == 0 {
            continue;
        }
        let c = c_u32 as f64;
        if acc + c >= target_pos {
            let frac = ((target_pos - acc) / c).clamp(0.0, 1.0);
            return HIST_MIN_LU + (b as f64 + frac) * 0.1;
        }
        acc += c;
    }
    HIST_MAX_LU
}

fn compute_k_weighting_coeffs(fs: f64) -> ([f64; 5], [f64; 5]) {
    let s1 = {
        let f0 = 1681.974_450_955_533;
        let g = 3.999_843_853_973_347;
        let q = 0.707_175_236_955_419_6;
        let k = (PI * f0 / fs).tan();
        let vh = 10.0_f64.powf(g / 20.0);
        let vb = vh.powf(0.499_666_774_154_541_6);
        let a0 = 1.0 + k / q + k * k;
        [
            (vh + (vb * k) / q + k * k) / a0,
            (2.0 * (k * k - vh)) / a0,
            (vh - (vb * k) / q + k * k) / a0,
            (2.0 * (k * k - 1.0)) / a0,
            (1.0 - k / q + k * k) / a0,
        ]
    };
    let s2 = {
        let f0 = 38.135_470_876_024_44;
        let q = 0.500_327_037_323_877_3;
        let k = (PI * f0 / fs).tan();
        let a0 = 1.0 + k / q + k * k;
        [
            1.0 / a0,
            -2.0 / a0,
            1.0 / a0,
            (2.0 * (k * k - 1.0)) / a0,
            (1.0 - k / q + k * k) / a0,
        ]
    };
    (s1, s2)
}

/// Builds one 12-tap phase of the 48-tap (4x) Hann-windowed sinc polyphase True-Peak FIR.
fn build_hann_sinc_phase(frac: f64) -> [f64; TP_TAPS_PER_PHASE] {
    let mut out = [0.0_f64; TP_TAPS_PER_PHASE];
    let mut sum = 0.0_f64;
    for (k, slot) in out.iter_mut().enumerate() {
        let t = (k as f64 - 5.0) - frac;
        let sinc = if t.abs() < 1.0e-12 {
            1.0
        } else {
            (PI * t).sin() / (PI * t)
        };
        let u = ((t + 6.0) / 12.0).clamp(0.0, 1.0);
        let win = 0.5 * (1.0 - (2.0 * PI * u).cos());
        let v = sinc * win;
        *slot = v;
        sum += v;
    }
    let inv = 1.0 / sum.max(1.0e-12);
    for slot in &mut out {
        *slot *= inv;
    }
    out
}

#[inline(always)]
fn sanitize_sample_f64(v: f64) -> f64 {
    if v.is_finite() { v.clamp(-16.0, 16.0) } else { 0.0 }
}

#[inline(always)]
fn sanitize_state_f64(v: f64) -> f64 {
    if v.is_finite() {
        flush_denorm_f64(v.clamp(-1.0e6, 1.0e6))
    } else {
        0.0
    }
}

#[inline(always)]
fn ms_to_lufs(ms: f64) -> f64 {
    if ms > 1.0e-12 {
        (-0.691 + 10.0 * ms.log10()).clamp(LOUDNESS_FLOOR_LUFS as f64, 12.0)
    } else {
        LOUDNESS_FLOOR_LUFS as f64
    }
}

#[inline(always)]
fn lin_to_dbtp(lin: f64) -> f64 {
    if lin < 1.0e-6 {
        SILENCE_FLOOR_DB as f64
    } else {
        (20.0 * lin.log10()).clamp(SILENCE_FLOOR_DB as f64, 36.0)
    }
}

#[inline(always)]
fn lu_to_bin750(lu: f64) -> usize {
    let b = ((lu - HIST_MIN_LU) * 10.0).floor() as isize;
    b.clamp(0, (BS1770_HIST_BINS - 1) as isize) as usize
}

#[cfg(test)]
#[path = "loudness_metrology_tests.rs"]
mod tests;
