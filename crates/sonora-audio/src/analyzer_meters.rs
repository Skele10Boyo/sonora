use std::f64::consts::PI;

use sonora_core::{
    fin0, fin0_f64, flush_denorm_f64, lin_to_db_floor, CQT_BINS, SILENCE_FLOOR_DB,
};

pub(crate) const CQT_LANES: usize = 88; // 84 bins padded to multiple of 8 for clean AVX2/SSE/NEON SIMD
pub(crate) const LU_BINS: usize = 1000;
const LU_MIN: f64 = -70.0;

/// Exact 12-TET frequency of CQT bin `0..84` (`C1 = 32.703 Hz` [0], `A4 = 440.0 Hz` [45], `B7 = 3951.07 Hz` [83]).
#[inline]
pub fn cqt_bin_freq_hz(bin: usize) -> f64 {
    440.0 * 2.0_f64.powf((bin as f64 - 45.0) / 12.0)
}

/// Maps a frequency in Hz to its nearest CQT semitone bin (`0..83`).
#[inline]
pub fn freq_to_cqt_bin(freq_hz: f32) -> usize {
    if !freq_hz.is_finite() || freq_hz <= 0.0 {
        return 0;
    }
    let bin = (69.0 + 12.0 * (freq_hz as f64 / 440.0).log2() - 24.0).round() as isize;
    bin.clamp(0, (CQT_BINS - 1) as isize) as usize
}

#[repr(align(64))]
pub(crate) struct AlignedCqtBank {
    pub(crate) wr: [f64; CQT_LANES],
    pub(crate) wi: [f64; CQT_LANES],
    pub(crate) gain: [f64; CQT_LANES],
    // 3-stage cascaded complex damped resonator states for L and R
    pub(crate) s1_re_l: [f64; CQT_LANES],
    pub(crate) s1_im_l: [f64; CQT_LANES],
    pub(crate) s2_re_l: [f64; CQT_LANES],
    pub(crate) s2_im_l: [f64; CQT_LANES],
    pub(crate) s3_re_l: [f64; CQT_LANES],
    pub(crate) s3_im_l: [f64; CQT_LANES],
    pub(crate) s1_re_r: [f64; CQT_LANES],
    pub(crate) s1_im_r: [f64; CQT_LANES],
    pub(crate) s2_re_r: [f64; CQT_LANES],
    pub(crate) s2_im_r: [f64; CQT_LANES],
    pub(crate) s3_re_r: [f64; CQT_LANES],
    pub(crate) s3_im_r: [f64; CQT_LANES],
}

impl AlignedCqtBank {
    pub(crate) fn new(sr: f64) -> Self {
        let mut bank = Self {
            wr: [0.0; CQT_LANES],
            wi: [0.0; CQT_LANES],
            gain: [0.0; CQT_LANES],
            s1_re_l: [0.0; CQT_LANES],
            s1_im_l: [0.0; CQT_LANES],
            s2_re_l: [0.0; CQT_LANES],
            s2_im_l: [0.0; CQT_LANES],
            s3_re_l: [0.0; CQT_LANES],
            s3_im_l: [0.0; CQT_LANES],
            s1_re_r: [0.0; CQT_LANES],
            s1_im_r: [0.0; CQT_LANES],
            s2_re_r: [0.0; CQT_LANES],
            s2_im_r: [0.0; CQT_LANES],
            s3_re_r: [0.0; CQT_LANES],
            s3_im_r: [0.0; CQT_LANES],
        };
        let nyquist_lim = sr * 0.45;
        for k in 0..CQT_BINS {
            let f = cqt_bin_freq_hz(k);
            // Smooth Q taper: 11.0 at C1 -> 15.0 at C2 -> 18.0 across C3..B7 (sharp single-bin lock)
            let q = if k < 24 {
                let t = k as f64 / 24.0;
                11.0 + 7.0 * (t * t * (3.0 - 2.0 * t))
            } else {
                18.0
            };
            if f <= nyquist_lim {
                let w = 2.0 * PI * f / sr;
                let r = (-w / (2.0 * q)).exp();
                bank.wr[k] = r * w.cos();
                bank.wi[k] = r * w.sin();
                bank.gain[k] = 1.0 - r;
            }
        }
        bank
    }

    #[inline(always)]
    pub(crate) fn step_sample(&mut self, xl: f64, xr: f64) {
        // Branchless contiguous loops across 88-lane 64-byte-aligned SoA arrays auto-vectorize cleanly.
        for k in 0..CQT_LANES {
            let wr = self.wr[k];
            let wi = self.wi[k];
            let g = self.gain[k];

            // Left channel 3-stage complex damped resonator cascade
            let l1r = wr * self.s1_re_l[k] - wi * self.s1_im_l[k] + g * xl;
            let l1i = wi * self.s1_re_l[k] + wr * self.s1_im_l[k];
            self.s1_re_l[k] = l1r;
            self.s1_im_l[k] = l1i;

            let l2r = wr * self.s2_re_l[k] - wi * self.s2_im_l[k] + g * l1r;
            let l2i = wi * self.s2_re_l[k] + wr * self.s2_im_l[k] + g * l1i;
            self.s2_re_l[k] = l2r;
            self.s2_im_l[k] = l2i;

            let l3r = wr * self.s3_re_l[k] - wi * self.s3_im_l[k] + g * l2r;
            let l3i = wi * self.s3_re_l[k] + wr * self.s3_im_l[k] + g * l2i;
            self.s3_re_l[k] = l3r;
            self.s3_im_l[k] = l3i;

            // Right channel 3-stage complex damped resonator cascade
            let r1r = wr * self.s1_re_r[k] - wi * self.s1_im_r[k] + g * xr;
            let r1i = wi * self.s1_re_r[k] + wr * self.s1_im_r[k];
            self.s1_re_r[k] = r1r;
            self.s1_im_r[k] = r1i;

            let r2r = wr * self.s2_re_r[k] - wi * self.s2_im_r[k] + g * r1r;
            let r2i = wi * self.s2_re_r[k] + wr * self.s2_im_r[k] + g * r1i;
            self.s2_re_r[k] = r2r;
            self.s2_im_r[k] = r2i;

            let r3r = wr * self.s3_re_r[k] - wi * self.s3_im_r[k] + g * r2r;
            let r3i = wi * self.s3_re_r[k] + wr * self.s3_im_r[k] + g * r2i;
            self.s3_re_r[k] = r3r;
            self.s3_im_r[k] = r3i;
        }
    }

    pub(crate) fn flush_denormals(&mut self) {
        for k in 0..CQT_LANES {
            self.s1_re_l[k] = flush_denorm_f64(self.s1_re_l[k]);
            self.s1_im_l[k] = flush_denorm_f64(self.s1_im_l[k]);
            self.s2_re_l[k] = flush_denorm_f64(self.s2_re_l[k]);
            self.s2_im_l[k] = flush_denorm_f64(self.s2_im_l[k]);
            self.s3_re_l[k] = flush_denorm_f64(self.s3_re_l[k]);
            self.s3_im_l[k] = flush_denorm_f64(self.s3_im_l[k]);

            self.s1_re_r[k] = flush_denorm_f64(self.s1_re_r[k]);
            self.s1_im_r[k] = flush_denorm_f64(self.s1_im_r[k]);
            self.s2_re_r[k] = flush_denorm_f64(self.s2_re_r[k]);
            self.s2_im_r[k] = flush_denorm_f64(self.s2_im_r[k]);
            self.s3_re_r[k] = flush_denorm_f64(self.s3_re_r[k]);
            self.s3_im_r[k] = flush_denorm_f64(self.s3_im_r[k]);
        }
    }

    pub(crate) fn scale_and_flush(&mut self, damp: f64) {
        #[inline(always)]
        fn damp_one(v: f64, d: f64) -> f64 {
            let s = v * d;
            if s.abs() < 1.0e-7 { 0.0 } else { s }
        }
        for k in 0..CQT_LANES {
            self.s1_re_l[k] = damp_one(self.s1_re_l[k], damp);
            self.s1_im_l[k] = damp_one(self.s1_im_l[k], damp);
            self.s2_re_l[k] = damp_one(self.s2_re_l[k], damp);
            self.s2_im_l[k] = damp_one(self.s2_im_l[k], damp);
            self.s3_re_l[k] = damp_one(self.s3_re_l[k], damp);
            self.s3_im_l[k] = damp_one(self.s3_im_l[k], damp);

            self.s1_re_r[k] = damp_one(self.s1_re_r[k], damp);
            self.s1_im_r[k] = damp_one(self.s1_im_r[k], damp);
            self.s2_re_r[k] = damp_one(self.s2_re_r[k], damp);
            self.s2_im_r[k] = damp_one(self.s2_im_r[k], damp);
            self.s3_re_r[k] = damp_one(self.s3_re_r[k], damp);
            self.s3_im_r[k] = damp_one(self.s3_im_r[k], damp);
        }
    }
}

pub(crate) struct Bs1770Meter {
    s1: [f64; 5],
    s2: [f64; 5],
    kz: [f64; 8], // [L s1 z1, L s1 z2, L s2 z1, L s2 z2, R s1 z1, ...]
    block_len: usize,
    block_acc: f64,
    block_n: usize,
    ring: [f64; 30],
    ring_idx: usize,
    ring_fill: usize,
    i_cnt: Box<[u32; LU_BINS]>,
    i_sum: Box<[f64; LU_BINS]>,
    s_cnt: Box<[u32; LU_BINS]>,
    s_sum: Box<[f64; LU_BINS]>,
    abs_sum_i: f64,
    abs_cnt_i: u64,
    tp_phases: [[f64; 12]; 4],
    tp_hist_l: [f64; 12],
    tp_hist_r: [f64; 12],
    tp_idx: usize,
    peak_lin: f64,
    rms_ms: f64,
    env_coeff: f64,
    pub(crate) momentary_lufs: f32,
    pub(crate) short_term_lufs: f32,
    pub(crate) integrated_lufs: f32,
    pub(crate) lra_lu: f32,
    pub(crate) true_peak_dbfs: f32,
    pub(crate) crest_factor_db: f32,
}

impl Bs1770Meter {
    pub(crate) fn new(fs: f64) -> Self {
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
            [1.0, -2.0, 1.0, (2.0 * (k * k - 1.0)) / a0, (1.0 - k / q + k * k) / a0]
        };
        let tp_phases = [
            build_polyphase_phase(0.0),
            build_polyphase_phase(0.25),
            build_polyphase_phase(0.5),
            build_polyphase_phase(0.75),
        ];

        Self {
            s1,
            s2,
            kz: [0.0; 8],
            block_len: (fs / 10.0).round().max(16.0) as usize,
            block_acc: 0.0,
            block_n: 0,
            ring: [0.0; 30],
            ring_idx: 0,
            ring_fill: 0,
            i_cnt: Box::new([0; LU_BINS]),
            i_sum: Box::new([0.0; LU_BINS]),
            s_cnt: Box::new([0; LU_BINS]),
            s_sum: Box::new([0.0; LU_BINS]),
            abs_sum_i: 0.0,
            abs_cnt_i: 0,
            tp_phases,
            tp_hist_l: [0.0; 12],
            tp_hist_r: [0.0; 12],
            tp_idx: 0,
            peak_lin: 0.0,
            rms_ms: 0.0,
            env_coeff: 1.0 - (-1.0 / (fs * 0.250)).exp(),
            momentary_lufs: SILENCE_FLOOR_DB,
            short_term_lufs: SILENCE_FLOOR_DB,
            integrated_lufs: SILENCE_FLOOR_DB,
            lra_lu: 0.0,
            true_peak_dbfs: SILENCE_FLOOR_DB,
            crest_factor_db: 0.0,
        }
    }

    #[inline(always)]
    pub(crate) fn step_sample(&mut self, xl: f64, xr: f64) {
        // K-weighting stage 1 + stage 2 (DF2T f64)
        let l1 = self.s1[0] * xl + self.kz[0];
        self.kz[0] = flush_denorm_f64(self.s1[1] * xl - self.s1[3] * l1 + self.kz[1]);
        self.kz[1] = flush_denorm_f64(self.s1[2] * xl - self.s1[4] * l1);
        let l2 = self.s2[0] * l1 + self.kz[2];
        self.kz[2] = flush_denorm_f64(self.s2[1] * l1 - self.s2[3] * l2 + self.kz[3]);
        self.kz[3] = flush_denorm_f64(self.s2[2] * l1 - self.s2[4] * l2);

        let r1 = self.s1[0] * xr + self.kz[4];
        self.kz[4] = flush_denorm_f64(self.s1[1] * xr - self.s1[3] * r1 + self.kz[5]);
        self.kz[5] = flush_denorm_f64(self.s1[2] * xr - self.s1[4] * r1);
        let r2 = self.s2[0] * r1 + self.kz[6];
        self.kz[6] = flush_denorm_f64(self.s2[1] * r1 - self.s2[3] * r2 + self.kz[7]);
        self.kz[7] = flush_denorm_f64(self.s2[2] * r1 - self.s2[4] * r2);

        self.block_acc += fin0_f64(l2 * l2 + r2 * r2);
        self.block_n += 1;

        // 4x polyphase True Peak FIR
        self.tp_hist_l[self.tp_idx] = xl;
        self.tp_hist_r[self.tp_idx] = xr;
        let mut max_tp = xl.abs().max(xr.abs());
        for phase in &self.tp_phases {
            let mut sum_l = 0.0_f64;
            let mut sum_r = 0.0_f64;
            for (k, &coef) in phase.iter().enumerate() {
                let h_idx = (self.tp_idx + 12 - k) % 12;
                sum_l += self.tp_hist_l[h_idx] * coef;
                sum_r += self.tp_hist_r[h_idx] * coef;
            }
            max_tp = max_tp.max(sum_l.abs()).max(sum_r.abs());
        }
        self.tp_idx = (self.tp_idx + 1) % 12;

        // Peak/RMS envelope for true peak & crest factor
        self.peak_lin = (self.peak_lin * (1.0 - self.env_coeff * 0.2)).max(max_tp);
        let pwr = 0.5 * (xl * xl + xr * xr);
        self.rms_ms = flush_denorm_f64(self.rms_ms + self.env_coeff * (pwr - self.rms_ms));

        if self.block_n >= self.block_len {
            let ms = self.block_acc / self.block_n as f64;
            self.block_acc = 0.0;
            self.block_n = 0;
            self.push_sub_block(ms);
        }
    }

    fn push_sub_block(&mut self, ms: f64) {
        self.ring[self.ring_idx] = ms;
        self.ring_idx = (self.ring_idx + 1) % 30;
        if self.ring_fill < 30 {
            self.ring_fill += 1;
        }

        let mut sum_m = 0.0_f64;
        let mut sum_s = 0.0_f64;
        let count_m = self.ring_fill.min(4);
        for k in 0..self.ring_fill {
            let idx = (self.ring_idx + 30 - 1 - k) % 30;
            let v = self.ring[idx];
            if k < count_m {
                sum_m += v;
            }
            sum_s += v;
        }
        let m_ms = if count_m > 0 { sum_m / count_m as f64 } else { 0.0 };
        let s_ms = if self.ring_fill > 0 { sum_s / self.ring_fill as f64 } else { 0.0 };
        let m_lu = ms_to_lufs(m_ms);
        let s_lu = ms_to_lufs(s_ms);
        self.momentary_lufs = fin0(m_lu as f32).clamp(SILENCE_FLOOR_DB, 36.0);
        self.short_term_lufs = fin0(s_lu as f32).clamp(SILENCE_FLOOR_DB, 36.0);

        if m_lu >= LU_MIN {
            let b = lu_to_bin(m_lu);
            self.i_cnt[b] = self.i_cnt[b].saturating_add(1);
            self.i_sum[b] += m_ms;
            self.abs_sum_i += m_ms;
            self.abs_cnt_i += 1;
        }
        if s_lu >= LU_MIN {
            let b = lu_to_bin(s_lu);
            self.s_cnt[b] = self.s_cnt[b].saturating_add(1);
            self.s_sum[b] += s_ms;
        }

        self.recompute_gated_stats();
    }

    fn recompute_gated_stats(&mut self) {
        if self.abs_cnt_i > 0 {
            let abs_lu = ms_to_lufs(self.abs_sum_i / self.abs_cnt_i as f64);
            let rel_gate = abs_lu - 10.0;
            let start_bin = lu_to_bin(rel_gate);
            let mut g_sum = 0.0_f64;
            let mut g_cnt = 0_u64;
            for b in start_bin..LU_BINS {
                g_sum += self.i_sum[b];
                g_cnt += self.i_cnt[b] as u64;
            }
            if g_cnt > 0 {
                self.integrated_lufs = fin0(ms_to_lufs(g_sum / g_cnt as f64) as f32)
                    .clamp(SILENCE_FLOOR_DB, 36.0);
            }
        }

        let mut s_total_sum = 0.0_f64;
        let mut s_total_cnt = 0_u64;
        for b in 0..LU_BINS {
            s_total_sum += self.s_sum[b];
            s_total_cnt += self.s_cnt[b] as u64;
        }
        if s_total_cnt >= 2 {
            let s_abs_lu = ms_to_lufs(s_total_sum / s_total_cnt as f64);
            let start_bin = lu_to_bin(s_abs_lu - 20.0);
            let mut valid_cnt = 0_u64;
            for b in start_bin..LU_BINS {
                valid_cnt += self.s_cnt[b] as u64;
            }
            if valid_cnt >= 2 {
                let target_10 = (valid_cnt as f64 * 0.10).floor() as u64;
                let target_95 = (valid_cnt as f64 * 0.95).floor() as u64;
                let mut acc = 0_u64;
                let mut lu_10 = LU_MIN;
                let mut lu_95 = LU_MIN;
                let mut got_10 = false;
                for b in start_bin..LU_BINS {
                    acc += self.s_cnt[b] as u64;
                    let bin_lu = LU_MIN + b as f64 * 0.1;
                    if !got_10 && acc >= target_10 {
                        lu_10 = bin_lu;
                        got_10 = true;
                    }
                    if acc >= target_95 {
                        lu_95 = bin_lu;
                        break;
                    }
                }
                self.lra_lu = fin0((lu_95 - lu_10) as f32).clamp(0.0, 60.0);
            }
        }
    }

    pub(crate) fn update_frame_scalars(&mut self) {
        self.true_peak_dbfs = if self.peak_lin < 1.0e-5 {
            SILENCE_FLOOR_DB
        } else {
            lin_to_db_floor(self.peak_lin).clamp(SILENCE_FLOOR_DB, 36.0)
        };
        let rms_lin = self.rms_ms.max(0.0).sqrt();
        self.crest_factor_db = if rms_lin > 1.0e-6 && self.peak_lin > rms_lin {
            fin0((20.0 * (self.peak_lin / rms_lin).log10()) as f32).clamp(0.0, 60.0)
        } else {
            0.0
        };
    }

    pub(crate) fn apply_silence_damp(&mut self, damp: f64) {
        self.peak_lin *= damp;
        if self.peak_lin < 1.0e-7 {
            self.peak_lin = 0.0;
        }
        self.rms_ms *= damp * damp;
        if self.rms_ms < 1.0e-12 {
            self.rms_ms = 0.0;
        }
        for z in &mut self.kz {
            *z *= damp;
            if z.abs() < 1.0e-8 {
                *z = 0.0;
            }
        }
        for v in &mut self.ring {
            *v *= damp * damp;
            if *v < 1.0e-12 {
                *v = 0.0;
            }
        }
        if self.ring.iter().all(|&v| v < 1.0e-10) {
            self.momentary_lufs = SILENCE_FLOOR_DB;
            self.short_term_lufs = SILENCE_FLOOR_DB;
        }
    }
}

fn bessel_i0(x: f64) -> f64 {
    let mut sum = 1.0_f64;
    let mut term = 1.0_f64;
    let y = x * x * 0.25;
    for k in 1..25 {
        term *= y / (k * k) as f64;
        sum += term;
        if term < 1.0e-12 * sum {
            break;
        }
    }
    sum
}

fn build_polyphase_phase(frac: f64) -> [f64; 12] {
    let beta = 5.0;
    let fc = 0.98;
    let inv_i0 = 1.0 / bessel_i0(beta);
    let mut out = [0.0_f64; 12];
    let mut sum = 0.0_f64;
    for (k, slot) in out.iter_mut().enumerate() {
        let t = (k as f64 - 5.5) - frac;
        let x = t * fc;
        let sinc = if x.abs() < 1.0e-12 {
            1.0
        } else {
            (PI * x).sin() / (PI * x)
        };
        let u = (t / 6.0).clamp(-1.0, 1.0);
        let win = bessel_i0(beta * (1.0 - u * u).max(0.0).sqrt()) * inv_i0;
        let v = fc * sinc * win;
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
fn ms_to_lufs(ms: f64) -> f64 {
    if ms > 1.0e-12 {
        -0.691 + 10.0 * ms.log10()
    } else {
        SILENCE_FLOOR_DB as f64
    }
}

#[inline(always)]
fn lu_to_bin(lu: f64) -> usize {
    let b = ((lu - LU_MIN) * 10.0).floor() as isize;
    b.clamp(0, (LU_BINS - 1) as isize) as usize
}
