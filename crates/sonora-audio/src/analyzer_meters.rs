use std::f64::consts::PI;

use sonora_core::{flush_denorm_f64, CQT_BINS};

pub(crate) const CQT_LANES: usize = 88; // 84 bins padded to multiple of 8 for clean AVX2/SSE/NEON SIMD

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
