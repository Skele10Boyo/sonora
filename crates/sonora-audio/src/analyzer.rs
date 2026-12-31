use std::f64::consts::PI;
use std::sync::Arc;

use realfft::num_complex::Complex;
use realfft::{RealFftPlanner, RealToComplex};
use sonora_core::{
    fin0, fin0_f64, flush_denorm_f64, lin_to_db_floor, AudioFrameSnapshot, ChordQuality,
    NowPlayingSlot, TripleBufferWriter, AZIMUTH_BANDS, CHROMA_BINS, CQT_BINS, PHASE_CORR_BANDS,
    SILENCE_FLOOR_DB, STEREO_PCM_1024,
};

use crate::multirate_iec61260::MultirateIec61260Bank;
use crate::stereo_metrology::StereoMasteringMeter;

pub const FFT_FAST_SIZE: usize = 1024;
pub const FFT_FAST_BINS: usize = FFT_FAST_SIZE / 2 + 1;
pub const FFT_SUB_SIZE: usize = 8192;
pub const FFT_SUB_BINS: usize = FFT_SUB_SIZE / 2 + 1;
const HIST_MASK: usize = FFT_SUB_SIZE - 1;
const CQT_LANES: usize = 88; // 84 bins padded to multiple of 8 for clean AVX2/SSE/NEON SIMD
const ONSET_CAP: usize = 512;
const LU_BINS: usize = 1000;
const LU_MIN: f64 = -70.0;
const ANALYSIS_HOP: usize = 256;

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
struct AlignedCqtBank {
    wr: [f64; CQT_LANES],
    wi: [f64; CQT_LANES],
    gain: [f64; CQT_LANES],
    // 3-stage cascaded complex damped resonator states for L and R
    s1_re_l: [f64; CQT_LANES],
    s1_im_l: [f64; CQT_LANES],
    s2_re_l: [f64; CQT_LANES],
    s2_im_l: [f64; CQT_LANES],
    s3_re_l: [f64; CQT_LANES],
    s3_im_l: [f64; CQT_LANES],
    s1_re_r: [f64; CQT_LANES],
    s1_im_r: [f64; CQT_LANES],
    s2_re_r: [f64; CQT_LANES],
    s2_im_r: [f64; CQT_LANES],
    s3_re_r: [f64; CQT_LANES],
    s3_im_r: [f64; CQT_LANES],
}

impl AlignedCqtBank {
    fn new(sr: f64) -> Self {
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
    fn step_sample(&mut self, xl: f64, xr: f64) {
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

    fn flush_denormals(&mut self) {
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

    fn scale_and_flush(&mut self, damp: f64) {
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

struct Bs1770Meter {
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
    momentary_lufs: f32,
    short_term_lufs: f32,
    integrated_lufs: f32,
    lra_lu: f32,
    true_peak_dbfs: f32,
    crest_factor_db: f32,
}

impl Bs1770Meter {
    fn new(fs: f64) -> Self {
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
    fn step_sample(&mut self, xl: f64, xr: f64) {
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

    fn update_frame_scalars(&mut self) {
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

    fn apply_silence_damp(&mut self, damp: f64) {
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

/// Complete lock-free, zero-allocation visual audio analyzer publishing `AudioFrameSnapshot`
/// to a wait-free `TripleBufferWriter`.
pub struct AudioAnalyzer {
    sr: f64,
    sr_u32: u32,
    writer: TripleBufferWriter<AudioFrameSnapshot>,
    frame_seq: u64,
    dsp_bypass_flag: bool,

    // Stereo history ring (8192 samples)
    hist_l: Box<[f32; FFT_SUB_SIZE]>,
    hist_r: Box<[f32; FFT_SUB_SIZE]>,
    hist_pos: usize,
    samples_since_hop: usize,

    // Dual-resolution FFT plans & pre-allocated scratch buffers
    fft_fast: Arc<dyn RealToComplex<f32>>,
    fft_sub: Arc<dyn RealToComplex<f32>>,
    win_hann_1024: Box<[f32; FFT_FAST_SIZE]>,
    win_bh_8192: Box<[f32; FFT_SUB_SIZE]>,
    fast_in: Box<[f32; FFT_FAST_SIZE]>,
    sub_in: Box<[f32; FFT_SUB_SIZE]>,
    fast_spec_l: Box<[Complex<f32>; FFT_FAST_BINS]>,
    fast_spec_r: Box<[Complex<f32>; FFT_FAST_BINS]>,
    sub_spec_l: Box<[Complex<f32>; FFT_SUB_BINS]>,
    sub_spec_r: Box<[Complex<f32>; FFT_SUB_BINS]>,
    fast_scratch: Vec<Complex<f32>>,
    sub_scratch: Vec<Complex<f32>>,
    hann_scale: f64,
    bh_scale: f64,

    // Fused spectra scratch (4097 virtual bins mapped on 8192 grid)
    fused_l: Box<[f32; FFT_SUB_BINS]>,
    fused_r: Box<[f32; FFT_SUB_BINS]>,
    fused_mid: Box<[f32; FFT_SUB_BINS]>,
    fused_side: Box<[f32; FFT_SUB_BINS]>,

    // Precomputed logarithmic band bin ranges with sub-bin interpolation
    bands_64_range: [LogBandMap; 64],
    bands_128_range: [LogBandMap; 128],
    bands_512_range: [LogBandMap; 512],

    // SIMD-aligned 84-bin 3-stage CQT + HPSS horizontal sustain EMA
    cqt: Box<AlignedCqtBank>,
    cqt_raw: [f32; CQT_BINS],
    cqt_h_ema: [f32; CQT_BINS],

    // Krumhansl-Kessler 24 key templates + 36 triad chord templates
    key_templates: [[f64; CHROMA_BINS]; 24],
    chord_templates: [[f64; CHROMA_BINS]; 48],

    // Spectral flux & Tempo PLL
    prev_mag_fast: Box<[f32; FFT_FAST_BINS]>,
    onset_ring: Box<[f32; ONSET_CAP]>,
    onset_idx: usize,
    onset_fill: usize,
    hops_since_ac: usize,
    hop_rate: f64,
    bpm: f64,
    beat_phase: f64,
    downbeat_pulse: f64,
    prev_flux: f64,

    // Ballistics envelopes
    fast_transient: f64,
    punch_groove: f64,
    macro_envelope: f64,
    spectral_centroid_hz: f32,

    // Haas azimuth & 8-band stereo phase correlation
    haas_azimuth_rad: f64,
    phase_edges_hz: [f64; PHASE_CORR_BANDS + 1],
    phase_ll: [f64; PHASE_CORR_BANDS],
    phase_rr: [f64; PHASE_CORR_BANDS],
    phase_lr: [f64; PHASE_CORR_BANDS],

    // BS.1770-4 K-weighted loudness & true-peak meter
    r128: Bs1770Meter,

    // Continuous digital-silence sample counter for true-zero decay after 80 ms
    silent_samples: u64,

    // 4-tier octave-decimated IEC 61260 Class-1 1/3-octave filterbank + HPSS
    iec31: Box<MultirateIec61260Bank>,

    // Zero-allocation 4-band TPT SVF phase correlometer, M/S level meter & 64-bin azimuth histogram
    stereo_meter: Box<StereoMasteringMeter>,

    // Live hardware stream format telemetry & optional lock-free Now-Playing slot
    stream_sample_rate_hz: u32,
    stream_bits_per_sample: u8,
    stream_is_float: bool,
    stream_is_loopback: bool,
    now_playing_slot: Option<Arc<NowPlayingSlot>>,
}

impl AudioAnalyzer {
    pub fn new(sample_rate: u32, writer: TripleBufferWriter<AudioFrameSnapshot>) -> Self {
        let sr_u32 = sample_rate.max(8_000);
        let sr = sr_u32 as f64;
        let mut planner = RealFftPlanner::<f32>::new();
        let fft_fast = planner.plan_fft_forward(FFT_FAST_SIZE);
        let fft_sub = planner.plan_fft_forward(FFT_SUB_SIZE);
        let fast_scratch = fft_fast.make_scratch_vec();
        let sub_scratch = fft_sub.make_scratch_vec();

        // Hann 1024 window + coherent gain normalization
        let mut win_hann_1024 = Box::new([0.0_f32; FFT_FAST_SIZE]);
        let mut hann_sum = 0.0_f64;
        for i in 0..FFT_FAST_SIZE {
            let w = 0.5 * (1.0 - (2.0 * PI * i as f64 / (FFT_FAST_SIZE - 1) as f64).cos());
            win_hann_1024[i] = w as f32;
            hann_sum += w;
        }
        let hann_scale = 2.0 / hann_sum.max(1.0);

        // 4-term Blackman-Harris 8192 window (-92 dB sidelobes for sharp 20-120 Hz bass separation)
        let mut win_bh_8192 = Box::new([0.0_f32; FFT_SUB_SIZE]);
        let mut bh_sum = 0.0_f64;
        for i in 0..FFT_SUB_SIZE {
            let a = 2.0 * PI * i as f64 / (FFT_SUB_SIZE - 1) as f64;
            let w = 0.35875 - 0.48829 * a.cos() + 0.14128 * (2.0 * a).cos() - 0.01168 * (3.0 * a).cos();
            win_bh_8192[i] = w as f32;
            bh_sum += w;
        }
        let bh_scale = 2.0 / bh_sum.max(1.0);

        let key_templates = build_key_templates();
        let chord_templates = build_chord_templates();

        let f_max = (sr * 0.48).min(20_000.0);
        let bands_64_range = build_log_band_ranges::<64>(sr, f_max);
        let bands_128_range = build_log_band_ranges::<128>(sr, f_max);
        let bands_512_range = build_log_band_ranges::<512>(sr, f_max);

        Self {
            sr,
            sr_u32,
            writer,
            frame_seq: 0,
            dsp_bypass_flag: true,
            hist_l: Box::new([0.0; FFT_SUB_SIZE]),
            hist_r: Box::new([0.0; FFT_SUB_SIZE]),
            hist_pos: 0,
            samples_since_hop: 0,
            fft_fast,
            fft_sub,
            win_hann_1024,
            win_bh_8192,
            fast_in: Box::new([0.0; FFT_FAST_SIZE]),
            sub_in: Box::new([0.0; FFT_SUB_SIZE]),
            fast_spec_l: Box::new([Complex::new(0.0, 0.0); FFT_FAST_BINS]),
            fast_spec_r: Box::new([Complex::new(0.0, 0.0); FFT_FAST_BINS]),
            sub_spec_l: Box::new([Complex::new(0.0, 0.0); FFT_SUB_BINS]),
            sub_spec_r: Box::new([Complex::new(0.0, 0.0); FFT_SUB_BINS]),
            fast_scratch,
            sub_scratch,
            hann_scale,
            bh_scale,
            fused_l: Box::new([0.0; FFT_SUB_BINS]),
            fused_r: Box::new([0.0; FFT_SUB_BINS]),
            fused_mid: Box::new([0.0; FFT_SUB_BINS]),
            fused_side: Box::new([0.0; FFT_SUB_BINS]),
            bands_64_range,
            bands_128_range,
            bands_512_range,
            cqt: Box::new(AlignedCqtBank::new(sr)),
            cqt_raw: [0.0; CQT_BINS],
            cqt_h_ema: [0.0; CQT_BINS],
            key_templates,
            chord_templates,
            prev_mag_fast: Box::new([0.0; FFT_FAST_BINS]),
            onset_ring: Box::new([0.0; ONSET_CAP]),
            onset_idx: 0,
            onset_fill: 0,
            hops_since_ac: 0,
            hop_rate: sr / ANALYSIS_HOP as f64,
            bpm: 120.0,
            beat_phase: 0.0,
            downbeat_pulse: 0.0,
            prev_flux: 0.0,
            fast_transient: 0.0,
            punch_groove: 0.0,
            macro_envelope: 0.0,
            spectral_centroid_hz: 0.0,
            haas_azimuth_rad: 0.0,
            phase_edges_hz: [20.0, 60.0, 160.0, 400.0, 900.0, 2200.0, 5500.0, 11_000.0, 20_000.0],
            phase_ll: [0.0; PHASE_CORR_BANDS],
            phase_rr: [0.0; PHASE_CORR_BANDS],
            phase_lr: [0.0; PHASE_CORR_BANDS],
            r128: Bs1770Meter::new(sr),
            silent_samples: 0,
            iec31: Box::new(MultirateIec61260Bank::new(sr_u32)),
            stereo_meter: Box::new(StereoMasteringMeter::new(sr_u32)),
            stream_sample_rate_hz: sr_u32,
            stream_bits_per_sample: 32,
            stream_is_float: true,
            stream_is_loopback: true,
            now_playing_slot: None,
        }
    }

    pub fn set_dsp_bypass_flag(&mut self, bypass: bool) {
        self.dsp_bypass_flag = bypass;
    }

    pub fn set_stream_format(&mut self, sr_hz: u32, bits: u8, is_float: bool, is_loopback: bool) {
        self.stream_sample_rate_hz = sr_hz.max(8_000);
        self.stream_bits_per_sample = match bits {
            16 | 24 | 32 => bits,
            _ => 32,
        };
        self.stream_is_float = is_float;
        self.stream_is_loopback = is_loopback;
    }

    pub fn set_now_playing_slot(&mut self, slot: Arc<NowPlayingSlot>) {
        self.now_playing_slot = Some(slot);
    }

    pub fn set_sample_rate_hz(&mut self, sample_rate: u32) {
        let sr_u32 = sample_rate.max(8_000);
        if sr_u32 == self.sr_u32 {
            return;
        }
        let sr = sr_u32 as f64;
        self.sr_u32 = sr_u32;
        self.sr = sr;
        self.hop_rate = sr / ANALYSIS_HOP as f64;
        let f_max = (sr * 0.48).min(20_000.0);
        self.bands_64_range = build_log_band_ranges::<64>(sr, f_max);
        self.bands_128_range = build_log_band_ranges::<128>(sr, f_max);
        self.bands_512_range = build_log_band_ranges::<512>(sr, f_max);
        self.iec31.ensure_sample_rate(sr_u32);
        self.stereo_meter.ensure_sample_rate(sr_u32);
    }

    /// Immediately zeroes the latest 1024-sample stereo capture window and SVF crossover
    /// states when the 35 ms WASAPI idle stall watchdog triggers.
    pub fn notify_watchdog_stall(&mut self) {
        let start_1024 = self.hist_pos.wrapping_sub(STEREO_PCM_1024) & HIST_MASK;
        for i in 0..STEREO_PCM_1024 {
            let idx = (start_1024 + i) & HIST_MASK;
            self.hist_l[idx] = 0.0;
            self.hist_r[idx] = 0.0;
        }
        self.stereo_meter.reset_immediate_zero();
        self.silent_samples = self.silent_samples.max(STEREO_PCM_1024 as u64);
    }

    /// Processes a block of stereo frames with zero heap allocations and publishes fresh
    /// `AudioFrameSnapshot` updates to the wait-free triple buffer.
    pub fn process_stereo_frames(&mut self, frames: &[[f32; 2]]) {
        if frames.is_empty() {
            return;
        }
        let mut published = false;
        for frame in frames {
            let xl = fin0(frame[0]).clamp(-16.0, 16.0);
            let xr = fin0(frame[1]).clamp(-16.0, 16.0);
            if xl.abs().max(xr.abs()) <= 1.0e-6 {
                self.silent_samples = self.silent_samples.saturating_add(1);
            } else {
                self.silent_samples = 0;
            }

            self.hist_l[self.hist_pos] = xl;
            self.hist_r[self.hist_pos] = xr;
            self.hist_pos = (self.hist_pos + 1) & HIST_MASK;

            self.cqt.step_sample(xl as f64, xr as f64);
            self.iec31.step_sample(xl as f64, xr as f64);
            self.stereo_meter.step_sample(xl as f64, xr as f64);
            self.r128.step_sample(xl as f64, xr as f64);

            self.samples_since_hop += 1;
            if self.samples_since_hop >= ANALYSIS_HOP {
                self.samples_since_hop = 0;
                self.cqt.flush_denormals();
                self.run_analysis_hop();
                published = true;
            }
        }

        if !published && frames.len() >= 64 {
            self.cqt.flush_denormals();
            self.run_analysis_hop();
        }
    }

    fn run_analysis_hop(&mut self) {
        // 1. Copy windowed 1024-sample Hann buffers (most recent 1024 samples)
        let start_1024 = self.hist_pos.wrapping_sub(FFT_FAST_SIZE) & HIST_MASK;
        for i in 0..FFT_FAST_SIZE {
            let idx = (start_1024 + i) & HIST_MASK;
            self.fast_in[i] = self.hist_l[idx] * self.win_hann_1024[i];
        }
        let _ = self.fft_fast.process_with_scratch(
            &mut *self.fast_in,
            &mut *self.fast_spec_l,
            &mut self.fast_scratch,
        );

        for i in 0..FFT_FAST_SIZE {
            let idx = (start_1024 + i) & HIST_MASK;
            self.fast_in[i] = self.hist_r[idx] * self.win_hann_1024[i];
        }
        let _ = self.fft_fast.process_with_scratch(
            &mut *self.fast_in,
            &mut *self.fast_spec_r,
            &mut self.fast_scratch,
        );

        // 2. Copy windowed 8192-sample Blackman-Harris buffers
        for i in 0..FFT_SUB_SIZE {
            let idx = (self.hist_pos + i) & HIST_MASK;
            self.sub_in[i] = self.hist_l[idx] * self.win_bh_8192[i];
        }
        let _ = self.fft_sub.process_with_scratch(
            &mut *self.sub_in,
            &mut *self.sub_spec_l,
            &mut self.sub_scratch,
        );

        for i in 0..FFT_SUB_SIZE {
            let idx = (self.hist_pos + i) & HIST_MASK;
            self.sub_in[i] = self.hist_r[idx] * self.win_bh_8192[i];
        }
        let _ = self.fft_sub.process_with_scratch(
            &mut *self.sub_in,
            &mut *self.sub_spec_r,
            &mut self.sub_scratch,
        );

        // 3. Fuse 8192-BH (20..120 Hz pure, cosine crossfade 120..360 Hz) with 1024-Hann (>= 360 Hz)
        let df_sub = self.sr / FFT_SUB_SIZE as f64;
        let ratio = FFT_FAST_SIZE as f64 / FFT_SUB_SIZE as f64; // 1/8
        let h_scale = self.hann_scale;
        let b_scale = self.bh_scale;

        for k in 0..FFT_SUB_BINS {
            let f = k as f64 * df_sub;
            let w_sub = if f <= 120.0 {
                1.0
            } else if f >= 360.0 {
                0.0
            } else {
                let u = (f - 120.0) / 240.0;
                0.5 * (1.0 + (PI * u).cos())
            };
            let w_fast = 1.0 - w_sub;

            // 8192-BH complex L/R -> Mid/Side
            let sl = self.sub_spec_l[k];
            let sr = self.sub_spec_r[k];
            let sub_ml = ((sl.re as f64).hypot(sl.im as f64)) * b_scale;
            let sub_mr = ((sr.re as f64).hypot(sr.im as f64)) * b_scale;
            let sub_mm = (0.5 * (sl.re + sr.re) as f64).hypot(0.5 * (sl.im + sr.im) as f64) * b_scale;
            let sub_ms = (0.5 * (sl.re - sr.re) as f64).hypot(0.5 * (sl.im - sr.im) as f64) * b_scale;

            // Interpolate 1024-Hann magnitude at matching frequency
            let f_pos = (k as f64 * ratio).min((FFT_FAST_BINS - 1) as f64);
            let i0 = f_pos.floor() as usize;
            let i1 = (i0 + 1).min(FFT_FAST_BINS - 1);
            let frac = (f_pos - i0 as f64) as f32;
            let fl0 = self.fast_spec_l[i0];
            let fl1 = self.fast_spec_l[i1];
            let fr0 = self.fast_spec_r[i0];
            let fr1 = self.fast_spec_r[i1];

            let fl_re = fl0.re + (fl1.re - fl0.re) * frac;
            let fl_im = fl0.im + (fl1.im - fl0.im) * frac;
            let fr_re = fr0.re + (fr1.re - fr0.re) * frac;
            let fr_im = fr0.im + (fr1.im - fr0.im) * frac;

            let fast_ml = (fl_re as f64).hypot(fl_im as f64) * h_scale;
            let fast_mr = (fr_re as f64).hypot(fr_im as f64) * h_scale;
            let fast_mm = (0.5 * (fl_re + fr_re) as f64).hypot(0.5 * (fl_im + fr_im) as f64) * h_scale;
            let fast_ms = (0.5 * (fl_re - fr_re) as f64).hypot(0.5 * (fl_im - fr_im) as f64) * h_scale;

            self.fused_l[k] = fin0((w_sub * sub_ml + w_fast * fast_ml) as f32);
            self.fused_r[k] = fin0((w_sub * sub_mr + w_fast * fast_mr) as f32);
            self.fused_mid[k] = fin0((w_sub * sub_mm + w_fast * fast_mm) as f32);
            self.fused_side[k] = fin0((w_sub * sub_ms + w_fast * fast_ms) as f32);
        }

        // 4. Spectral flux, spectral centroid, and 8-band stereo phase correlation from 1024-FFT
        let df_fast = self.sr / FFT_FAST_SIZE as f64;
        let mut flux_all = 0.0_f64;
        let mut flux_low = 0.0_f64;
        let mut cent_num = 0.0_f64;
        let mut cent_den = 0.0_f64;
        let mut band_ll = [0.0_f64; PHASE_CORR_BANDS];
        let mut band_rr = [0.0_f64; PHASE_CORR_BANDS];
        let mut band_lr = [0.0_f64; PHASE_CORR_BANDS];

        for k in 1..FFT_FAST_BINS {
            let f = k as f64 * df_fast;
            let xl = self.fast_spec_l[k];
            let xr = self.fast_spec_r[k];
            let ml = (xl.re as f64).hypot(xl.im as f64) * h_scale;
            let mr = (xr.re as f64).hypot(xr.im as f64) * h_scale;
            let m_avg = 0.5 * (ml + mr);
            let prev = self.prev_mag_fast[k] as f64;
            let diff = (m_avg - prev).max(0.0);
            flux_all += diff;
            if f <= 160.0 {
                flux_low += diff * 2.5;
            }
            self.prev_mag_fast[k] = fin0(m_avg as f32);

            cent_num += f * m_avg;
            cent_den += m_avg;

            for b in 0..PHASE_CORR_BANDS {
                if f >= self.phase_edges_hz[b] && f < self.phase_edges_hz[b + 1] {
                    band_ll[b] += xl.re as f64 * xl.re as f64 + xl.im as f64 * xl.im as f64;
                    band_rr[b] += xr.re as f64 * xr.re as f64 + xr.im as f64 * xr.im as f64;
                    band_lr[b] += xl.re as f64 * xr.re as f64 + xl.im as f64 * xr.im as f64;
                    break;
                }
            }
        }

        self.spectral_centroid_hz = if cent_den > 1.0e-7 {
            fin0((cent_num / cent_den) as f32).clamp(0.0, 24_000.0)
        } else {
            0.0
        };

        // Smooth 8-band stereo phase correlation
        let pc_alpha = 0.35;
        let mut phase_corr_8 = [0.0_f32; PHASE_CORR_BANDS];
        for b in 0..PHASE_CORR_BANDS {
            self.phase_ll[b] = flush_denorm_f64(self.phase_ll[b] + pc_alpha * (band_ll[b] - self.phase_ll[b]));
            self.phase_rr[b] = flush_denorm_f64(self.phase_rr[b] + pc_alpha * (band_rr[b] - self.phase_rr[b]));
            self.phase_lr[b] = flush_denorm_f64(self.phase_lr[b] + pc_alpha * (band_lr[b] - self.phase_lr[b]));
            let denom = (self.phase_ll[b] * self.phase_rr[b]).sqrt();
            phase_corr_8[b] = if denom > 1.0e-12 {
                fin0((self.phase_lr[b] / denom) as f32).clamp(-1.0, 1.0)
            } else {
                0.0
            };
        }

        // 5. Read 84-bin CQT + HPSS (horizontal sustain EMA vs vertical 5-bin semitone median)
        let mut cqt_harm = [0.0_f32; CQT_BINS];
        let mut cqt_perc = [0.0_f32; CQT_BINS];
        let mut az_num = [0.0_f64; AZIMUTH_BANDS];
        let mut az_den = [0.0_f64; AZIMUTH_BANDS];
        let mut side_p = [0.0_f64; AZIMUTH_BANDS];
        let mut mid_p = [0.0_f64; AZIMUTH_BANDS];
        let mut total_el = 0.0_f64;
        let mut total_er = 0.0_f64;

        for k in 0..CQT_BINS {
            let l_re = self.cqt.s3_re_l[k];
            let l_im = self.cqt.s3_im_l[k];
            let r_re = self.cqt.s3_re_r[k];
            let r_im = self.cqt.s3_im_r[k];

            let mag_l = 2.0 * l_re.hypot(l_im);
            let mag_r = 2.0 * r_re.hypot(r_im);
            let mag = (0.5 * (mag_l + mag_r)).min(4.0);
            // Smooth linear-to-visual gain without distorting peak argmax locking
            self.cqt_raw[k] = fin0(mag as f32).clamp(0.0, 1.0);
            self.cqt_h_ema[k] += 0.14 * (self.cqt_raw[k] - self.cqt_h_ema[k]);

            let pl = mag_l * mag_l;
            let pr = mag_r * mag_r;
            total_el += pl;
            total_er += pr;

            let m_re = 0.5 * (l_re + r_re);
            let m_im = 0.5 * (l_im + r_im);
            let s_re = 0.5 * (l_re - r_re);
            let s_im = 0.5 * (l_im - r_im);

            let ab = (k * AZIMUTH_BANDS) / CQT_BINS;
            az_num[ab] += pr - pl;
            az_den[ab] += pr + pl;
            mid_p[ab] += m_re * m_re + m_im * m_im;
            side_p[ab] += s_re * s_re + s_im * s_im;
        }

        let mut h_sum = 0.0_f32;
        let mut p_sum = 0.0_f32;
        for k in 0..CQT_BINS {
            let mut nbr = [0.0_f32; 5];
            for (j, slot) in nbr.iter_mut().enumerate() {
                let idx = (k as isize + j as isize - 2).clamp(0, (CQT_BINS - 1) as isize) as usize;
                *slot = self.cqt_raw[idx];
            }
            nbr.sort_by(|a, b| a.total_cmp(b));
            let v_med = nbr[2];
            let h_sustain = self.cqt_h_ema[k];
            let p_est = (self.cqt_raw[k] - v_med).max(0.0);
            let h2 = h_sustain * h_sustain;
            let p2 = p_est * p_est;
            let mask_h = if h2 + p2 > 1.0e-10 { h2 / (h2 + p2) } else { 0.5 };
            cqt_harm[k] = self.cqt_raw[k] * mask_h;
            cqt_perc[k] = self.cqt_raw[k] * (1.0 - mask_h);
            h_sum += cqt_harm[k];
            p_sum += cqt_perc[k];
        }
        let h_energy = (h_sum / CQT_BINS as f32 * 4.0).clamp(0.0, 1.0);
        let p_energy = (p_sum / CQT_BINS as f32 * 4.0).clamp(0.0, 1.0);

        // 16-band azimuth & side ratio + Haas precedence cross-correlation azimuth
        let mut azimuth_16 = [0.0_f32; AZIMUTH_BANDS];
        let mut side_ratio_16 = [0.0_f32; AZIMUTH_BANDS];
        for b in 0..AZIMUTH_BANDS {
            azimuth_16[b] = if az_den[b] > 1.0e-12 {
                fin0((az_num[b] / az_den[b]) as f32).clamp(-1.0, 1.0)
            } else {
                0.0
            };
            let ms_tot = mid_p[b] + side_p[b];
            side_ratio_16[b] = if ms_tot > 1.0e-12 {
                fin0((side_p[b] / ms_tot) as f32).clamp(0.0, 1.0)
            } else {
                0.0
            };
        }
        let pan_az = if total_el + total_er > 1.0e-12 {
            ((total_er - total_el) / (total_er + total_el)).clamp(-1.0, 1.0) * std::f64::consts::FRAC_PI_2
        } else {
            0.0
        };
        let itd_az = self.estimate_haas_itd_rad();
        let target_az = (0.65 * pan_az + 0.35 * itd_az)
            .clamp(-std::f64::consts::FRAC_PI_2, std::f64::consts::FRAC_PI_2);
        self.haas_azimuth_rad += 0.25 * (target_az - self.haas_azimuth_rad);

        self.iec31.commit_hpss_frame();
        let silence_sec = self.silent_samples as f64 / self.sr;
        let dt = ANALYSIS_HOP as f64 / self.sr;
        if silence_sec > 0.080 {
            let damp = (-dt / 0.040).exp();
            self.cqt.scale_and_flush(damp);
            self.iec31.apply_silence_damp(damp);
            self.stereo_meter.apply_silence_damp(damp);
            self.r128.apply_silence_damp(damp);
            for v in &mut self.cqt_h_ema {
                *v *= damp as f32;
                if *v < 1.0e-7 {
                    *v = 0.0;
                }
            }
            for b in 0..PHASE_CORR_BANDS {
                self.phase_ll[b] *= damp * damp;
                self.phase_rr[b] *= damp * damp;
                self.phase_lr[b] *= damp * damp;
                if self.phase_ll[b] < 1.0e-14 {
                    self.phase_ll[b] = 0.0;
                }
                if self.phase_rr[b] < 1.0e-14 {
                    self.phase_rr[b] = 0.0;
                }
                if self.phase_lr[b].abs() < 1.0e-14 {
                    self.phase_lr[b] = 0.0;
                }
            }
            self.haas_azimuth_rad *= damp;
            if self.haas_azimuth_rad.abs() < 1.0e-7 {
                self.haas_azimuth_rad = 0.0;
            }
        }

        // 6. Octave-folded 12-tone Chroma + Key/Chord detection
        let mut chroma_12 = [0.0_f32; CHROMA_BINS];
        let mut chroma_max = 0.0_f32;
        for k in 0..CQT_BINS {
            let pc = k % CHROMA_BINS;
            chroma_12[pc] += self.cqt_raw[k];
            if chroma_12[pc] > chroma_max {
                chroma_max = chroma_12[pc];
            }
        }
        let chroma_norm_gate = ((chroma_max - 0.002) / 0.018).clamp(0.0, 1.0);
        if chroma_max > 1.0e-6 {
            let inv = chroma_norm_gate / chroma_max;
            for c in &mut chroma_12 {
                *c = (*c * inv).clamp(0.0, 1.0);
            }
        }
        let (key_root, key_minor, key_conf) = detect_key(&chroma_12, &self.key_templates);
        let (chord_root, chord_qual, chord_conf) = detect_chord(&chroma_12, &self.chord_templates);

        // 7. Tempo / Beat-Phase PLL tracker
        let combined_flux = (0.045 * (flux_all + flux_low)).clamp(0.0, 1.0);
        self.onset_ring[self.onset_idx] = combined_flux as f32;
        self.onset_idx = (self.onset_idx + 1) % ONSET_CAP;
        if self.onset_fill < ONSET_CAP {
            self.onset_fill += 1;
        }
        self.hops_since_ac += 1;
        if self.hops_since_ac >= 16 {
            self.hops_since_ac = 0;
            self.update_tempo_autocorr();
        }
        if silence_sec <= 0.050 && (combined_flux > 0.005 || self.macro_envelope > 0.020) {
            self.beat_phase += (self.bpm / 60.0) * dt;
            // PLL phase pull toward strong onsets
            if combined_flux > 0.25 && combined_flux > self.prev_flux * 1.15 {
                let err = if self.beat_phase > 0.5 {
                    1.0 - self.beat_phase
                } else {
                    -self.beat_phase
                };
                self.beat_phase += err * 0.14;
                if self.beat_phase < 0.0 {
                    self.beat_phase += 1.0;
                }
            }
            if self.beat_phase >= 1.0 {
                self.beat_phase = self.beat_phase.rem_euclid(1.0);
                self.downbeat_pulse = 1.0;
            } else {
                self.downbeat_pulse *= (-dt / 0.090).exp();
            }
        } else {
            self.downbeat_pulse *= (-dt / 0.040).exp();
            if self.downbeat_pulse < 1.0e-7 {
                self.downbeat_pulse = 0.0;
            }
        }
        self.prev_flux = combined_flux;

        // 8. Ballistics envelopes
        if silence_sec > 0.080 {
            let damp = (-dt / 0.040).exp();
            self.fast_transient *= damp;
            self.punch_groove *= damp;
            self.macro_envelope *= damp;
            self.downbeat_pulse *= damp;
            self.beat_phase *= damp;
            if self.beat_phase < 1.0e-5 {
                self.beat_phase = 0.0;
            }
            if self.fast_transient < 1.0e-7 {
                self.fast_transient = 0.0;
            }
            if self.punch_groove < 1.0e-7 {
                self.punch_groove = 0.0;
            }
            if self.macro_envelope < 1.0e-7 {
                self.macro_envelope = 0.0;
            }
            if self.downbeat_pulse < 1.0e-7 {
                self.downbeat_pulse = 0.0;
            }
        } else {
            let fast_att = 1.0 - (-dt / 0.002).exp();
            let fast_rel = 1.0 - (-dt / 0.055).exp();
            let punch_att = 1.0 - (-dt / 0.008).exp();
            let punch_rel = 1.0 - (-dt / 0.160).exp();
            let macro_att = 1.0 - (-dt / 0.120).exp();
            let macro_rel = 1.0 - (-dt / 0.450).exp();

            let fc = if combined_flux > self.fast_transient { fast_att } else { fast_rel };
            self.fast_transient += fc * (combined_flux - self.fast_transient);

            let punch_tgt = (0.55 * combined_flux + 0.45 * p_energy as f64).clamp(0.0, 1.0);
            let pc = if punch_tgt > self.punch_groove { punch_att } else { punch_rel };
            self.punch_groove += pc * (punch_tgt - self.punch_groove);

            let mc = if h_energy as f64 > self.macro_envelope { macro_att } else { macro_rel };
            self.macro_envelope += mc * (h_energy as f64 - self.macro_envelope);
        }

        // 9. Update BS.1770-4 scalars
        self.r128.update_frame_scalars();

        // 10. Write snapshot into lock-free triple buffer and publish
        self.frame_seq = self.frame_seq.wrapping_add(1);
        let seq = self.frame_seq;
        let sr_u32 = self.sr_u32;
        let dsp_bypass = self.dsp_bypass_flag;

        // Copy latest 512 waveform samples into snapshot
        let start_wave = self.hist_pos.wrapping_sub(512) & HIST_MASK;
        let snap = self.writer.write_slot();
        snap.frame_seq = seq;
        snap.sample_rate = sr_u32;
        snap.dsp_bypass = dsp_bypass;

        map_log_bands(&self.fused_l, &self.bands_64_range, &mut snap.bands_64_l);
        map_log_bands(&self.fused_r, &self.bands_64_range, &mut snap.bands_64_r);
        map_log_bands(&self.fused_mid, &self.bands_64_range, &mut snap.bands_64_mid);
        map_log_bands(&self.fused_side, &self.bands_64_range, &mut snap.bands_64_side);

        map_log_bands(&self.fused_l, &self.bands_128_range, &mut snap.bands_128_l);
        map_log_bands(&self.fused_r, &self.bands_128_range, &mut snap.bands_128_r);
        map_log_bands(&self.fused_mid, &self.bands_128_range, &mut snap.bands_128_mid);
        map_log_bands(&self.fused_side, &self.bands_128_range, &mut snap.bands_128_side);

        map_log_bands(&self.fused_l, &self.bands_512_range, &mut snap.bands_512_l);
        map_log_bands(&self.fused_r, &self.bands_512_range, &mut snap.bands_512_r);
        map_log_bands(&self.fused_mid, &self.bands_512_range, &mut snap.bands_512_mid);
        map_log_bands(&self.fused_side, &self.bands_512_range, &mut snap.bands_512_side);

        for i in 0..512 {
            let idx = (start_wave + i) & HIST_MASK;
            let l = self.hist_l[idx];
            let r = self.hist_r[idx];
            snap.waveform_512_l[i] = l;
            snap.waveform_512_r[i] = r;
            snap.pcm_lr[i] = [l, r];
        }
        let start_1024 = self.hist_pos.wrapping_sub(STEREO_PCM_1024) & HIST_MASK;
        for i in 0..STEREO_PCM_1024 {
            let idx = (start_1024 + i) & HIST_MASK;
            snap.stereo_pcm_1024[i] = [self.hist_l[idx], self.hist_r[idx]];
        }
        let sm = self
            .stereo_meter
            .compute_hop_metrics(&snap.stereo_pcm_1024, self.silent_samples);
        snap.phase_corr_4 = sm.phase_corr_4;
        snap.rms_l = sm.rms_l;
        snap.rms_r = sm.rms_r;
        snap.rms_mid = sm.rms_mid;
        snap.rms_side = sm.rms_side;
        snap.peak_l = sm.peak_l;
        snap.peak_r = sm.peak_r;
        snap.peak_mid = sm.peak_mid;
        snap.peak_side = sm.peak_side;
        snap.azimuth_64 = sm.azimuth_64;
        // Rising-edge zero-crossing trigger over first half of the 512-frame unwindowed stereo ring.
        let mut best_trig: u32 = 0;
        let mut best_slope: f32 = 0.0;
        for i in 1..256usize {
            let prev = 0.5 * (snap.pcm_lr[i - 1][0] + snap.pcm_lr[i - 1][1]);
            let cur = 0.5 * (snap.pcm_lr[i][0] + snap.pcm_lr[i][1]);
            let ahead = 0.5 * (snap.pcm_lr[(i + 4).min(511)][0] + snap.pcm_lr[(i + 4).min(511)][1]);
            if prev <= 0.0 && cur > 0.0 && ahead > 0.0015 {
                let slope = ahead - prev;
                if slope > best_slope {
                    best_slope = slope;
                    best_trig = i as u32;
                }
            }
        }
        snap.trigger_offset = best_trig;

        snap.cqt_84 = self.cqt_raw;
        snap.cqt_harmonic_84 = cqt_harm;
        snap.cqt_percussive_84 = cqt_perc;
        snap.chroma_12 = chroma_12;
        snap.dominant_key_root = key_root;
        snap.dominant_key_minor = key_minor;
        snap.key_confidence = key_conf;
        snap.dominant_chord_root = chord_root;
        snap.dominant_chord_quality = chord_qual;
        snap.chord_confidence = chord_conf;

        snap.bpm = self.bpm as f32;
        snap.beat_phase = self.beat_phase as f32;
        snap.downbeat_pulse = self.downbeat_pulse as f32;

        snap.fast_transient = self.fast_transient as f32;
        snap.punch_groove = self.punch_groove as f32;
        snap.macro_envelope = self.macro_envelope as f32;
        snap.harmonic_energy = h_energy;
        snap.percussive_energy = p_energy;
        snap.spectral_centroid_hz = self.spectral_centroid_hz;
        snap.crest_factor_db = self.r128.crest_factor_db;
        snap.haas_azimuth_rad = self.haas_azimuth_rad as f32;
        snap.azimuth_16 = azimuth_16;
        snap.side_ratio_16 = side_ratio_16;
        snap.phase_corr_8 = phase_corr_8;

        snap.momentary_lufs = self.r128.momentary_lufs;
        snap.short_term_lufs = self.r128.short_term_lufs;
        snap.integrated_lufs = self.r128.integrated_lufs;
        snap.lra_lu = self.r128.lra_lu;
        snap.true_peak_dbfs = self.r128.true_peak_dbfs;

        snap.iso31_l = self.iec31.iso31_l;
        snap.iso31_r = self.iec31.iso31_r;
        snap.iso31_mid = self.iec31.iso31_mid;
        snap.harmonic_energy_31 = self.iec31.harmonic_energy_31;
        snap.percussive_energy_31 = self.iec31.percussive_energy_31;
        snap.transient_punch = self.iec31.transient_punch;
        snap.stream_sample_rate_hz = self.stream_sample_rate_hz;
        snap.stream_bits_per_sample = self.stream_bits_per_sample;
        snap.stream_is_float = self.stream_is_float;
        snap.stream_is_loopback = self.stream_is_loopback;
        if let Some(slot) = self.now_playing_slot.as_ref() {
            let (bytes, len) = slot.read();
            snap.set_now_playing_bytes(bytes, len);
        }

        snap.sanitize_in_place();
        self.writer.publish();
    }

    fn estimate_haas_itd_rad(&self) -> f64 {
        let max_lag = ((0.001 * self.sr).round() as isize).clamp(8, 64);
        let win = 256usize;
        let base = self.hist_pos.wrapping_sub(win + max_lag as usize) & HIST_MASK;
        let mut best_lag = 0isize;
        let mut best_score = 0.0_f64;
        for lag in -max_lag..=max_lag {
            let mut acc = 0.0_f64;
            for i in 0..win {
                let il = (base + i) & HIST_MASK;
                let ir = (base as isize + i as isize + lag) as usize & HIST_MASK;
                acc += self.hist_l[il] as f64 * self.hist_r[ir] as f64;
            }
            if acc > best_score {
                best_score = acc;
                best_lag = lag;
            }
        }
        (best_lag as f64 / max_lag as f64) * std::f64::consts::FRAC_PI_2
    }

    fn update_tempo_autocorr(&mut self) {
        let min_lag = ((self.hop_rate * 60.0) / 190.0).round().max(4.0) as usize;
        let max_lag = ((self.hop_rate * 60.0) / 60.0).round().min((ONSET_CAP - 16) as f64) as usize;
        if self.onset_fill < max_lag + 16 {
            return;
        }
        let n = self.onset_fill.min(ONSET_CAP);
        let mut mean = 0.0_f64;
        for i in 0..n {
            let idx = (self.onset_idx + ONSET_CAP - n + i) % ONSET_CAP;
            mean += self.onset_ring[idx] as f64;
        }
        mean /= n as f64;
        let mut best_lag = 0usize;
        let mut best_score = 0.0_f64;
        for lag in min_lag..=max_lag {
            let mut corr = 0.0_f64;
            for i in lag..n {
                let a_idx = (self.onset_idx + ONSET_CAP - n + i) % ONSET_CAP;
                let b_idx = (self.onset_idx + ONSET_CAP - n + i - lag) % ONSET_CAP;
                corr += (self.onset_ring[a_idx] as f64 - mean) * (self.onset_ring[b_idx] as f64 - mean);
            }
            let bpm_cand = 60.0 * self.hop_rate / lag as f64;
            // Gentle perceptual prior centered near 120 BPM prevents octave doubling/halving
            let prior = (-(bpm_cand.ln() - 120.0_f64.ln()).powi(2) / 0.36).exp();
            let score = corr * prior;
            if score > best_score {
                best_score = score;
                best_lag = lag;
            }
        }
        if best_lag > 0 && best_score > 1.0e-5 {
            let est_bpm = (60.0 * self.hop_rate / best_lag as f64).clamp(60.0, 190.0);
            self.bpm += 0.25 * (est_bpm - self.bpm);
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct LogBandMap {
    k0: usize,
    k1: usize,
    frac: f32,
    sub_bin: bool,
}

fn build_log_band_ranges<const N: usize>(sr: f64, f_max: f64) -> [LogBandMap; N] {
    let f_min = 20.0_f64;
    let df = sr / FFT_SUB_SIZE as f64;
    let log_ratio = (f_max / f_min).ln();
    std::array::from_fn(|b| {
        let f0 = f_min * (log_ratio * b as f64 / N as f64).exp();
        let f1 = f_min * (log_ratio * (b + 1) as f64 / N as f64).exp();
        let pos0 = (f0 / df).clamp(1.0, (FFT_SUB_BINS - 1) as f64);
        let pos1 = (f1 / df).clamp(pos0, (FFT_SUB_BINS - 1) as f64);
        if pos1 - pos0 <= 1.0 {
            let fc = (f0 * f1).sqrt();
            let pos = (fc / df).clamp(1.0, (FFT_SUB_BINS - 2) as f64);
            let k0 = pos.floor() as usize;
            let frac = (pos - k0 as f64) as f32;
            LogBandMap {
                k0,
                k1: k0 + 1,
                frac,
                sub_bin: true,
            }
        } else {
            let k0 = (pos0.floor() as usize).clamp(1, FFT_SUB_BINS - 1);
            let k1 = (pos1.ceil() as usize).clamp(k0 + 1, FFT_SUB_BINS);
            LogBandMap {
                k0,
                k1,
                frac: 0.0,
                sub_bin: false,
            }
        }
    })
}

fn map_log_bands<const N: usize>(
    mag_bins: &[f32; FFT_SUB_BINS],
    ranges: &[LogBandMap; N],
    out: &mut [f32; N],
) {
    for b in 0..N {
        let r = ranges[b];
        let db = if r.sub_bin {
            let m0 = mag_bins[r.k0];
            let m1 = mag_bins[r.k1];
            let db0 = if m0 > 1.0e-6 { 20.0 * m0.log10() } else { -120.0 };
            let db1 = if m1 > 1.0e-6 { 20.0 * m1.log10() } else { -120.0 };
            db0 + (db1 - db0) * r.frac
        } else {
            let mut p = 0.0_f32;
            for &v in &mag_bins[r.k0..r.k1] {
                if v > p {
                    p = v;
                }
            }
            if p > 1.0e-6 { 20.0 * p.log10() } else { -120.0 }
        };
        out[b] = fin0((db + 90.0) / 90.0).clamp(0.0, 1.0);
    }
}

fn build_key_templates() -> [[f64; CHROMA_BINS]; 24] {
    let kk_maj = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
    let kk_min = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
    let mut out = [[0.0_f64; CHROMA_BINS]; 24];
    for root in 0..12 {
        let mut tm = [0.0_f64; 12];
        let mut tn = [0.0_f64; 12];
        for i in 0..12 {
            tm[i] = kk_maj[(i + 12 - root) % 12];
            tn[i] = kk_min[(i + 12 - root) % 12];
        }
        out[root] = zero_mean_unit_norm(tm);
        out[12 + root] = zero_mean_unit_norm(tn);
    }
    out
}

fn build_chord_templates() -> [[f64; CHROMA_BINS]; 48] {
    let shapes: [[usize; 3]; 4] = [
        [0, 4, 7], // Major
        [0, 3, 7], // Minor
        [0, 3, 6], // Diminished
        [0, 4, 8], // Augmented
    ];
    let mut out = [[0.0_f64; CHROMA_BINS]; 48];
    for q in 0..4 {
        for root in 0..12 {
            let mut t = [0.0_f64; 12];
            for &iv in &shapes[q] {
                t[(root + iv) % 12] = 1.0;
            }
            out[q * 12 + root] = zero_mean_unit_norm(t);
        }
    }
    out
}

fn zero_mean_unit_norm(mut v: [f64; 12]) -> [f64; 12] {
    let mean = v.iter().sum::<f64>() / 12.0;
    let mut norm_sq = 0.0_f64;
    for x in &mut v {
        *x -= mean;
        norm_sq += *x * *x;
    }
    let inv = 1.0 / norm_sq.sqrt().max(1.0e-12);
    for x in &mut v {
        *x *= inv;
    }
    v
}

fn detect_key(chroma: &[f32; 12], templates: &[[f64; 12]; 24]) -> (u8, bool, f32) {
    let mut v = [0.0_f64; 12];
    for i in 0..12 {
        v[i] = chroma[i] as f64;
    }
    let norm = v.iter().map(|x| x * x).sum::<f64>().sqrt();
    if norm < 1.0e-5 {
        return (0, false, 0.0);
    }
    let vn = zero_mean_unit_norm(v);
    let mut best_idx = 0usize;
    let mut best_corr = -2.0_f64;
    for (idx, t) in templates.iter().enumerate() {
        let dot: f64 = vn.iter().zip(t.iter()).map(|(a, b)| a * b).sum();
        if dot > best_corr {
            best_corr = dot;
            best_idx = idx;
        }
    }
    let root = (best_idx % 12) as u8;
    let minor = best_idx >= 12;
    (root, minor, fin0(best_corr as f32).clamp(0.0, 1.0))
}

fn detect_chord(chroma: &[f32; 12], templates: &[[f64; 12]; 48]) -> (u8, ChordQuality, f32) {
    let mut v = [0.0_f64; 12];
    for i in 0..12 {
        v[i] = chroma[i] as f64;
    }
    let norm = v.iter().map(|x| x * x).sum::<f64>().sqrt();
    if norm < 1.0e-5 {
        return (0, ChordQuality::None, 0.0);
    }
    let vn = zero_mean_unit_norm(v);
    let mut best_idx = 0usize;
    let mut best_corr = -2.0_f64;
    for (idx, t) in templates.iter().enumerate() {
        let dot: f64 = vn.iter().zip(t.iter()).map(|(a, b)| a * b).sum();
        if dot > best_corr {
            best_corr = dot;
            best_idx = idx;
        }
    }
    let qual = match best_idx / 12 {
        0 => ChordQuality::Major,
        1 => ChordQuality::Minor,
        2 => ChordQuality::Diminished,
        _ => ChordQuality::Augmented,
    };
    (
        (best_idx % 12) as u8,
        qual,
        fin0(best_corr as f32).clamp(0.0, 1.0),
    )
}
