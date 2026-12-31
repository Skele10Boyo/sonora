use std::f64::consts::PI;
use std::sync::Arc;

use realfft::num_complex::Complex;
use realfft::{RealFftPlanner, RealToComplex};
use sonora_core::{
    fin0, REASSIGNED_F_MAX_HZ, REASSIGNED_F_MIN_HZ, REASSIGNED_SPEC_BINS, SILENCE_FLOOR_DB,
};

const HIST_LEN: usize = 8192;
const HIST_MASK: usize = HIST_LEN - 1;
const N0: usize = 4096;
const N1: usize = 1024;
const N2: usize = 256;
const BINS0: usize = N0 / 2 + 1;
const BINS1: usize = N1 / 2 + 1;
const BINS2: usize = N2 / 2 + 1;
const LOG_RATIO: f64 = 6.907_755_278_982_137; // ln(20000 / 20) = ln(1000)
const SILENCE_PWR_FLOOR: f64 = 1.0e-12; // -120 dBFS
const PEAK_HOLD_SEC: f32 = 0.55;
const PEAK_FALL_DB_PER_SEC: f32 = 28.0;
const PEAK_SILENCE_FALL_DB_PER_SEC: f32 = 360.0;

// Normalized 5-tap Gaussian kernel (sigma = 0.45 bins) for sharp reassigned ridge deposition.
const SPLAT_OFFSETS: [isize; 5] = [-2, -1, 0, 1, 2];
const SPLAT_SIGMA: f64 = 0.45;

#[derive(Clone, Copy, Debug)]
pub struct ReassignedSpectralFrame {
    pub spec_reassigned_dbfs: [f32; REASSIGNED_SPEC_BINS],
    pub spec_raw_dbfs: [f32; REASSIGNED_SPEC_BINS],
    pub spec_ms_balance: [f32; REASSIGNED_SPEC_BINS],
    pub spec_peak_hold_dbfs: [f32; REASSIGNED_SPEC_BINS],
    pub reassigned_centroid_hz: f32,
    pub spectral_crest_db: f32,
    pub reassigned_peak_hz: f32,
    pub reassigned_ms_width: f32,
}

impl Default for ReassignedSpectralFrame {
    fn default() -> Self {
        Self {
            spec_reassigned_dbfs: [SILENCE_FLOOR_DB; REASSIGNED_SPEC_BINS],
            spec_raw_dbfs: [SILENCE_FLOOR_DB; REASSIGNED_SPEC_BINS],
            spec_ms_balance: [0.0; REASSIGNED_SPEC_BINS],
            spec_peak_hold_dbfs: [SILENCE_FLOOR_DB; REASSIGNED_SPEC_BINS],
            reassigned_centroid_hz: 0.0,
            spectral_crest_db: 0.0,
            reassigned_peak_hz: 0.0,
            reassigned_ms_width: 0.0,
        }
    }
}

struct ReassignTier<const N: usize, const B: usize> {
    fft: Arc<dyn RealToComplex<f32>>,
    win_w: Box<[f32; N]>,
    win_d: Box<[f32; N]>,
    in_buf: Box<[f32; N]>,
    spec_wl: Box<[Complex<f32>; B]>,
    spec_wr: Box<[Complex<f32>; B]>,
    spec_dl: Box<[Complex<f32>; B]>,
    spec_dr: Box<[Complex<f32>; B]>,
    raw_tot: Box<[f64; B]>,
    raw_side: Box<[f64; B]>,
    scratch: Vec<Complex<f32>>,
    coh_scale_sq: f64,
    inv_enbw: f64,
}

impl<const N: usize, const B: usize> ReassignTier<N, B> {
    fn new(planner: &mut RealFftPlanner<f32>) -> Self {
        let fft = planner.plan_fft_forward(N);
        let scratch = fft.make_scratch_vec();
        let mut win_w = Box::new([0.0_f32; N]);
        let mut win_d = Box::new([0.0_f32; N]);
        let mut sum_w = 0.0_f64;
        let mut sum_w2 = 0.0_f64;
        // 4-term Blackman-Harris periodic window and exact analytic scaled derivative (N/2pi)*dw/dn.
        const A0: f64 = 0.35875;
        const A1: f64 = 0.48829;
        const A2: f64 = 0.14128;
        const A3: f64 = 0.01168;
        for n in 0..N {
            let ph = 2.0 * PI * (n as f64) / (N as f64);
            let w = A0 - A1 * ph.cos() + A2 * (2.0 * ph).cos() - A3 * (3.0 * ph).cos();
            let d = A1 * ph.sin() - 2.0 * A2 * (2.0 * ph).sin() + 3.0 * A3 * (3.0 * ph).sin();
            win_w[n] = w as f32;
            win_d[n] = d as f32;
            sum_w += w;
            sum_w2 += w * w;
        }
        let coh_scale = 2.0 / sum_w.max(1.0);
        let coh_scale_sq = coh_scale * coh_scale;
        let inv_enbw = (sum_w * sum_w) / ((N as f64) * sum_w2.max(1.0e-12));
        Self {
            fft,
            win_w,
            win_d,
            in_buf: Box::new([0.0; N]),
            spec_wl: Box::new([Complex::new(0.0, 0.0); B]),
            spec_wr: Box::new([Complex::new(0.0, 0.0); B]),
            spec_dl: Box::new([Complex::new(0.0, 0.0); B]),
            spec_dr: Box::new([Complex::new(0.0, 0.0); B]),
            raw_tot: Box::new([0.0; B]),
            raw_side: Box::new([0.0; B]),
            scratch,
            coh_scale_sq,
            inv_enbw,
        }
    }

    fn run_ffts(&mut self, hist_l: &[f32; HIST_LEN], hist_r: &[f32; HIST_LEN], hist_pos: usize) {
        let start = hist_pos.wrapping_sub(N) & HIST_MASK;
        for i in 0..N {
            self.in_buf[i] = hist_l[(start + i) & HIST_MASK] * self.win_w[i];
        }
        let _ = self.fft.process_with_scratch(&mut *self.in_buf, &mut *self.spec_wl, &mut self.scratch);
        for i in 0..N {
            self.in_buf[i] = hist_r[(start + i) & HIST_MASK] * self.win_w[i];
        }
        let _ = self.fft.process_with_scratch(&mut *self.in_buf, &mut *self.spec_wr, &mut self.scratch);
        for i in 0..N {
            self.in_buf[i] = hist_l[(start + i) & HIST_MASK] * self.win_d[i];
        }
        let _ = self.fft.process_with_scratch(&mut *self.in_buf, &mut *self.spec_dl, &mut self.scratch);
        for i in 0..N {
            self.in_buf[i] = hist_r[(start + i) & HIST_MASK] * self.win_d[i];
        }
        let _ = self.fft.process_with_scratch(&mut *self.in_buf, &mut *self.spec_dr, &mut self.scratch);
    }

    #[allow(clippy::too_many_arguments)]
    fn scatter_reassigned(
        &mut self,
        sr: f64,
        f_max: f64,
        tier_id: u8,
        transient_boost: f64,
        acc_tot: &mut [f64; REASSIGNED_SPEC_BINS],
        acc_side: &mut [f64; REASSIGNED_SPEC_BINS],
        acc_wt: &mut [f64; REASSIGNED_SPEC_BINS],
    ) -> f64 {
        let df = sr / (N as f64);
        let f_min = REASSIGNED_F_MIN_HZ as f64;
        let max_bin = (B - 1) as f64;
        let mut energy_sum = 0.0_f64;

        self.raw_tot[0] = 0.0;
        self.raw_side[0] = 0.0;
        for k in 1..(B - 1) {
            let wl = self.spec_wl[k];
            let wr = self.spec_wr[k];
            let dl = self.spec_dl[k];
            let dr = self.spec_dr[k];

            // Stereo power identity: E_tot = |M|^2 + |S|^2 = 0.5*(|L|^2 + |R|^2)
            let m_re = 0.5 * (wl.re as f64 + wr.re as f64);
            let m_im = 0.5 * (wl.im as f64 + wr.im as f64);
            let s_re = 0.5 * (wl.re as f64 - wr.re as f64);
            let s_im = 0.5 * (wl.im as f64 - wr.im as f64);
            let p_mid = (m_re * m_re + m_im * m_im) * self.coh_scale_sq;
            let p_side = (s_re * s_re + s_im * s_im) * self.coh_scale_sq;
            let p_tot = p_mid + p_side;
            self.raw_tot[k] = p_tot;
            self.raw_side[k] = p_side;
            energy_sum += p_tot;

            if p_tot <= 1.0e-13 {
                continue;
            }
            let denom = (wl.re as f64) * (wl.re as f64)
                + (wl.im as f64) * (wl.im as f64)
                + (wr.re as f64) * (wr.re as f64)
                + (wr.im as f64) * (wr.im as f64);
            if denom <= 1.0e-20 {
                continue;
            }
            // Auger-Flandrin instantaneous frequency offset with exact sign for d(n) = (N/2pi)*dw/dn.
            let num = ((dl.re as f64) * (wl.im as f64) - (dl.im as f64) * (wl.re as f64))
                + ((dr.re as f64) * (wr.im as f64) - (dr.im as f64) * (wr.re as f64));
            let dk = num / denom;
            if !dk.is_finite() || dk.abs() > 3.0 {
                continue;
            }
            let k_hat = k as f64 + dk;
            if k_hat < 0.5 || k_hat > max_bin - 0.5 {
                continue;
            }
            let f_hat = k_hat * df;
            if f_hat < f_min || f_hat > f_max {
                continue;
            }

            let w_base = tier_crossover_weight(tier_id, f_hat);
            let w_tier = if tier_id == 2 && transient_boost > 0.0 && (280.0..5000.0).contains(&f_hat) {
                w_base.max(transient_boost)
            } else {
                w_base
            };
            if w_tier <= 1.0e-4 {
                continue;
            }

            let u = ((f_hat / f_min).ln() / LOG_RATIO) * ((REASSIGNED_SPEC_BINS - 1) as f64);
            let center = u.round() as isize;
            let p_dep = p_tot * self.inv_enbw * w_tier;
            let s_dep = p_side * self.inv_enbw * w_tier;

            let mut wsum = 0.0_f64;
            let mut kw = [0.0_f64; 5];
            let inv_2s2 = 1.0 / (2.0 * SPLAT_SIGMA * SPLAT_SIGMA);
            for (t, &off) in SPLAT_OFFSETS.iter().enumerate() {
                let b_idx = center + off;
                if b_idx >= 0 && b_idx < REASSIGNED_SPEC_BINS as isize {
                    let dist = (b_idx as f64) - u;
                    let g = (-dist * dist * inv_2s2).exp();
                    kw[t] = g;
                    wsum += g;
                }
            }
            if wsum <= 1.0e-12 {
                continue;
            }
            let inv_ws = 1.0 / wsum;
            for (t, &off) in SPLAT_OFFSETS.iter().enumerate() {
                let b_idx = center + off;
                if b_idx >= 0 && b_idx < REASSIGNED_SPEC_BINS as isize {
                    let wi = kw[t] * inv_ws;
                    let bi = b_idx as usize;
                    acc_tot[bi] += p_dep * wi;
                    acc_side[bi] += s_dep * wi;
                    acc_wt[bi] += w_tier * wi;
                }
            }
        }
        self.raw_tot[B - 1] = 0.0;
        self.raw_side[B - 1] = 0.0;
        energy_sum
    }
}

#[inline]
fn tier_crossover_weight(tier_id: u8, f_hz: f64) -> f64 {
    let w0 = if f_hz <= 180.0 {
        1.0
    } else if f_hz >= 440.0 {
        0.0
    } else {
        let u = (f_hz - 180.0) / 260.0;
        0.5 * (1.0 + (PI * u).cos())
    };
    let w2 = if f_hz <= 2200.0 {
        0.0
    } else if f_hz >= 5000.0 {
        1.0
    } else {
        let u = (f_hz - 2200.0) / 2800.0;
        0.5 * (1.0 - (PI * u).cos())
    };
    match tier_id {
        0 => w0,
        1 => (1.0 - w0 - w2).max(0.0),
        _ => w2,
    }
}

#[inline]
fn sample_raw_power<const B: usize>(bins: &[f64; B], f_lo: f64, f_hi: f64, df: f64) -> f64 {
    let max_k = (B - 1) as f64;
    let p0 = (f_lo / df).clamp(1.0, max_k);
    let p1 = (f_hi / df).clamp(p0, max_k);
    if p1 - p0 <= 1.0 {
        let fc = (f_lo * f_hi).sqrt();
        let pos = (fc / df).clamp(1.0, max_k - 1.0);
        let k0 = pos.floor() as usize;
        let frac = pos - k0 as f64;
        bins[k0] + (bins[k0 + 1] - bins[k0]) * frac
    } else {
        let k0 = (p0.floor() as usize).clamp(1, B - 1);
        let k1 = (p1.ceil() as usize).clamp(k0 + 1, B);
        let mut peak = 0.0_f64;
        for &v in &bins[k0..k1] {
            if v > peak {
                peak = v;
            }
        }
        peak
    }
}

#[inline]
fn pwr_to_dbfs(p: f64) -> f32 {
    if p > SILENCE_PWR_FLOOR {
        fin0((10.0 * p.log10()) as f32).clamp(SILENCE_FLOOR_DB, 0.0)
    } else {
        SILENCE_FLOOR_DB
    }
}

/// Zero-allocation 3-tier (`4096`/`1024`/`256`) Auger-Flandrin frequency-reassigned spectral
/// front-end outputting `512` log-spaced bins (`20 Hz .. 20 kHz`) with M/S energy balance.
pub struct SpectralReassignmentAnalyzer {
    sr_u32: u32,
    sr_f64: f64,
    f_max: f64,
    tier0: ReassignTier<N0, BINS0>,
    tier1: ReassignTier<N1, BINS1>,
    tier2: ReassignTier<N2, BINS2>,
    bin_f_lo: Box<[f64; REASSIGNED_SPEC_BINS]>,
    bin_f_hi: Box<[f64; REASSIGNED_SPEC_BINS]>,
    bin_f_center: Box<[f64; REASSIGNED_SPEC_BINS]>,
    acc_tot: Box<[f64; REASSIGNED_SPEC_BINS]>,
    acc_side: Box<[f64; REASSIGNED_SPEC_BINS]>,
    acc_wt: Box<[f64; REASSIGNED_SPEC_BINS]>,
    peak_hold_dbfs: Box<[f32; REASSIGNED_SPEC_BINS]>,
    peak_hold_timer: Box<[f32; REASSIGNED_SPEC_BINS]>,
    tier2_flux_ema: f64,
}

impl SpectralReassignmentAnalyzer {
    pub fn new(sample_rate_hz: u32) -> Self {
        let sr_u32 = sample_rate_hz.max(8_000);
        let sr_f64 = sr_u32 as f64;
        let mut planner = RealFftPlanner::<f32>::new();
        let mut inst = Self {
            sr_u32,
            sr_f64,
            f_max: (sr_f64 * 0.48).min(REASSIGNED_F_MAX_HZ as f64),
            tier0: ReassignTier::new(&mut planner),
            tier1: ReassignTier::new(&mut planner),
            tier2: ReassignTier::new(&mut planner),
            bin_f_lo: Box::new([20.0; REASSIGNED_SPEC_BINS]),
            bin_f_hi: Box::new([20.0; REASSIGNED_SPEC_BINS]),
            bin_f_center: Box::new([20.0; REASSIGNED_SPEC_BINS]),
            acc_tot: Box::new([0.0; REASSIGNED_SPEC_BINS]),
            acc_side: Box::new([0.0; REASSIGNED_SPEC_BINS]),
            acc_wt: Box::new([0.0; REASSIGNED_SPEC_BINS]),
            peak_hold_dbfs: Box::new([SILENCE_FLOOR_DB; REASSIGNED_SPEC_BINS]),
            peak_hold_timer: Box::new([0.0; REASSIGNED_SPEC_BINS]),
            tier2_flux_ema: 0.0,
        };
        inst.rebuild_freq_tables();
        inst
    }

    pub fn ensure_sample_rate(&mut self, sample_rate_hz: u32) {
        let sr_u32 = sample_rate_hz.max(8_000);
        if sr_u32 == self.sr_u32 {
            return;
        }
        self.sr_u32 = sr_u32;
        self.sr_f64 = sr_u32 as f64;
        self.f_max = (self.sr_f64 * 0.48).min(REASSIGNED_F_MAX_HZ as f64);
        self.rebuild_freq_tables();
    }

    fn rebuild_freq_tables(&mut self) {
        let f_min = REASSIGNED_F_MIN_HZ as f64;
        let denom = (REASSIGNED_SPEC_BINS - 1) as f64;
        for b in 0..REASSIGNED_SPEC_BINS {
            let fc = f_min * (LOG_RATIO * (b as f64) / denom).exp();
            let lo = f_min * (LOG_RATIO * ((b as f64 - 0.5).max(0.0)) / denom).exp();
            let hi = f_min * (LOG_RATIO * ((b as f64 + 0.5).min(denom)) / denom).exp();
            self.bin_f_center[b] = fc;
            self.bin_f_lo[b] = lo;
            self.bin_f_hi[b] = hi;
        }
    }

    /// Immediately zeroes peak-hold envelopes and transient flux EMA (used on stall watchdog / silence).
    pub fn reset_immediate_zero(&mut self) {
        self.peak_hold_dbfs.fill(SILENCE_FLOOR_DB);
        self.peak_hold_timer.fill(0.0);
        self.tier2_flux_ema = 0.0;
    }

    pub fn compute_hop(
        &mut self,
        hist_l: &[f32; HIST_LEN],
        hist_r: &[f32; HIST_LEN],
        hist_pos: usize,
        silent_samples: u64,
        hop_samples: usize,
    ) -> ReassignedSpectralFrame {
        if silent_samples >= 4096 {
            self.reset_immediate_zero();
            return ReassignedSpectralFrame::default();
        }

        let sr = self.sr_f64;
        let f_max = self.f_max;
        let dt = (hop_samples as f64 / sr).clamp(0.0005, 0.1) as f32;

        self.acc_tot.fill(0.0);
        self.acc_side.fill(0.0);
        self.acc_wt.fill(0.0);

        self.tier0.run_ffts(hist_l, hist_r, hist_pos);
        self.tier1.run_ffts(hist_l, hist_r, hist_pos);
        self.tier2.run_ffts(hist_l, hist_r, hist_pos);

        // Estimate Tier 2 broadband energy first to detect sharp transient clicks (>2.8x EMA).
        let mut t2_energy = 0.0_f64;
        for k in 1..(BINS2 - 1) {
            let wl = self.tier2.spec_wl[k];
            let wr = self.tier2.spec_wr[k];
            t2_energy += 0.5
                * ((wl.re * wl.re + wl.im * wl.im + wr.re * wr.re + wr.im * wr.im) as f64)
                * self.tier2.coh_scale_sq;
        }
        let ema = self.tier2_flux_ema;
        let surge = if ema > 1.0e-9 { t2_energy / ema } else { 0.0 };
        let transient_boost = if t2_energy > 1.0e-4 && surge > 2.8 {
            ((surge - 2.8) / 4.0).clamp(0.0, 0.85)
        } else {
            0.0
        };
        let alpha_ema = if t2_energy > ema { 0.18 } else { 0.08 };
        self.tier2_flux_ema = ema + alpha_ema * (t2_energy - ema);
        if self.tier2_flux_ema < 1.0e-12 {
            self.tier2_flux_ema = 0.0;
        }

        let _ = self.tier0.scatter_reassigned(
            sr, f_max, 0, 0.0, &mut self.acc_tot, &mut self.acc_side, &mut self.acc_wt,
        );
        let _ = self.tier1.scatter_reassigned(
            sr, f_max, 1, 0.0, &mut self.acc_tot, &mut self.acc_side, &mut self.acc_wt,
        );
        let _ = self.tier2.scatter_reassigned(
            sr, f_max, 2, transient_boost, &mut self.acc_tot, &mut self.acc_side, &mut self.acc_wt,
        );

        let df0 = sr / (N0 as f64);
        let df1 = sr / (N1 as f64);
        let df2 = sr / (N2 as f64);
        let accel_silence = silent_samples >= 1024;
        let fall_rate = if accel_silence { PEAK_SILENCE_FALL_DB_PER_SEC } else { PEAK_FALL_DB_PER_SEC };

        let mut out = ReassignedSpectralFrame::default();
        let mut total_pwr = 0.0_f64;
        let mut side_pwr_sum = 0.0_f64;
        let mut cent_num = 0.0_f64;
        let mut cent_den = 0.0_f64;
        let mut max_pwr = 0.0_f64;
        let mut peak_bin = 0usize;

        for b in 0..REASSIGNED_SPEC_BINS {
            let fc = self.bin_f_center[b];
            let f_lo = self.bin_f_lo[b];
            let f_hi = self.bin_f_hi[b];
            let p_re = self.acc_tot[b];
            let p_side = self.acc_side[b];

            let w0 = tier_crossover_weight(0, fc);
            let w1 = tier_crossover_weight(1, fc);
            let w2 = tier_crossover_weight(2, fc);
            let raw0 = sample_raw_power(&self.tier0.raw_tot, f_lo, f_hi, df0);
            let raw1 = sample_raw_power(&self.tier1.raw_tot, f_lo, f_hi, df1);
            let raw2 = sample_raw_power(&self.tier2.raw_tot, f_lo, f_hi, df2);
            let p_raw = w0 * raw0 + w1 * raw1 + w2 * raw2;

            let db_re = pwr_to_dbfs(p_re);
            let db_raw = pwr_to_dbfs(p_raw);
            let ms_bal = if p_re > 1.0e-11 {
                fin0((p_side / p_re) as f32).clamp(0.0, 1.0)
            } else {
                0.0
            };

            if db_re >= self.peak_hold_dbfs[b] && !accel_silence {
                self.peak_hold_dbfs[b] = db_re;
                self.peak_hold_timer[b] = PEAK_HOLD_SEC;
            } else if !accel_silence && self.peak_hold_timer[b] > 0.0 {
                self.peak_hold_timer[b] = (self.peak_hold_timer[b] - dt).max(0.0);
            } else {
                if accel_silence {
                    self.peak_hold_timer[b] = 0.0;
                }
                let next = (self.peak_hold_dbfs[b] - fall_rate * dt).max(SILENCE_FLOOR_DB);
                self.peak_hold_dbfs[b] = next.max(if accel_silence { SILENCE_FLOOR_DB } else { db_re });
            }

            out.spec_reassigned_dbfs[b] = db_re;
            out.spec_raw_dbfs[b] = db_raw;
            out.spec_ms_balance[b] = ms_bal;
            out.spec_peak_hold_dbfs[b] = self.peak_hold_dbfs[b];

            if p_re > SILENCE_PWR_FLOOR {
                let amp = p_re.sqrt();
                total_pwr += p_re;
                side_pwr_sum += p_side;
                cent_num += fc * amp;
                cent_den += amp;
                if p_re > max_pwr {
                    max_pwr = p_re;
                    peak_bin = b;
                }
            }
        }

        let max_db = pwr_to_dbfs(max_pwr);
        if max_db > -108.0 && total_pwr > 1.0e-11 {
            // Parabolic log-bin refinement for exact sub-bin peak frequency readout.
            let y1 = out.spec_reassigned_dbfs[peak_bin] as f64;
            let refine = if peak_bin > 0 && peak_bin + 1 < REASSIGNED_SPEC_BINS {
                let y0 = out.spec_reassigned_dbfs[peak_bin - 1] as f64;
                let y2 = out.spec_reassigned_dbfs[peak_bin + 1] as f64;
                let den = y0 - 2.0 * y1 + y2;
                if den.abs() > 1.0e-6 {
                    (0.5 * (y0 - y2) / den).clamp(-0.5, 0.5)
                } else {
                    0.0
                }
            } else {
                0.0
            };
            let pk_u = (peak_bin as f64 + refine).clamp(0.0, (REASSIGNED_SPEC_BINS - 1) as f64);
            let pk_hz = (REASSIGNED_F_MIN_HZ as f64)
                * (LOG_RATIO * pk_u / ((REASSIGNED_SPEC_BINS - 1) as f64)).exp();
            out.reassigned_peak_hz = fin0(pk_hz as f32).clamp(0.0, 24_000.0);

            if cent_den > 1.0e-9 {
                out.reassigned_centroid_hz = fin0((cent_num / cent_den) as f32).clamp(0.0, 24_000.0);
            }
            let rms_bin = (total_pwr / (REASSIGNED_SPEC_BINS as f64)).sqrt();
            let peak_amp = max_pwr.sqrt();
            if rms_bin > 1.0e-9 && peak_amp > rms_bin {
                out.spectral_crest_db = fin0((20.0 * (peak_amp / rms_bin).log10()) as f32).clamp(0.0, 60.0);
            }
            out.reassigned_ms_width = fin0((side_pwr_sum / total_pwr) as f32).clamp(0.0, 1.0);
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sonora_core::freq_to_reassigned_bin_f32;

    fn analyze_sine(freq_hz: f32, l_gain: f32, r_gain: f32) -> ReassignedSpectralFrame {
        let sr = 48_000_u32;
        let mut an = SpectralReassignmentAnalyzer::new(sr);
        let mut hl = [0.0_f32; HIST_LEN];
        let mut hr = [0.0_f32; HIST_LEN];
        let tau = std::f64::consts::TAU;
        for i in 0..HIST_LEN {
            let s = (tau * (freq_hz as f64) * (i as f64) / (sr as f64)).sin() as f32;
            hl[i] = s * l_gain;
            hr[i] = s * r_gain;
        }
        an.compute_hop(&hl, &hr, 0, 0, 256)
    }

    #[test]
    fn sine_peaks_sidelobes_mid_side_and_silence_reset() {
        for freq in [100.0_f32, 1000.0, 10_000.0] {
            let f = analyze_sine(freq, 0.5, 0.5);
            let (pk_bin, &pk_db) = f
                .spec_reassigned_dbfs
                .iter()
                .enumerate()
                .max_by(|a, b| a.1.total_cmp(b.1))
                .unwrap();
            let expected = freq_to_reassigned_bin_f32(freq);
            assert!(
                (pk_bin as f32 - expected).abs() <= 1.0,
                "{freq} Hz: peak bin {pk_bin} vs expected {expected:.2} (db={pk_db:.1})"
            );
            assert!(pk_db > -18.0, "{freq} Hz: weak peak {pk_db:.2} dBFS");
            let max_sl = f
                .spec_reassigned_dbfs
                .iter()
                .enumerate()
                .filter(|(b, _)| (*b as isize - pk_bin as isize).abs() > 5)
                .map(|(_, &db)| db)
                .fold(SILENCE_FLOOR_DB, f32::max);
            assert!(
                pk_db - max_sl > 55.0,
                "{freq} Hz: sidelobe suppression {:.1} dB <= 55 dB (pk={pk_db:.1}, sl={max_sl:.1})",
                pk_db - max_sl
            );
            assert!(f.spec_ms_balance[pk_bin] < 0.01);
        }

        // Mid vs Side equal dBFS and clean separation
        let mid = analyze_sine(1000.0, 0.5, 0.5);
        let side = analyze_sine(1000.0, 0.5, -0.5);
        let pk_b = freq_to_reassigned_bin_f32(1000.0).round() as usize;
        let mid_pk = mid.spec_reassigned_dbfs[pk_b.saturating_sub(1)..=(pk_b + 1).min(511)]
            .iter()
            .copied()
            .fold(SILENCE_FLOOR_DB, f32::max);
        let side_pk = side.spec_reassigned_dbfs[pk_b.saturating_sub(1)..=(pk_b + 1).min(511)]
            .iter()
            .copied()
            .fold(SILENCE_FLOOR_DB, f32::max);
        assert!((mid_pk - side_pk).abs() < 0.5, "M={mid_pk:.2} vs S={side_pk:.2}");
        assert!(mid.reassigned_ms_width < 0.01);
        assert!(side.reassigned_ms_width > 0.99);

        // Simultaneous 50 Hz bass + 1 ms click transient sharpness
        let sr = 48_000_u32;
        let mut an = SpectralReassignmentAnalyzer::new(sr);
        let mut hl = [0.0_f32; HIST_LEN];
        let mut hr = [0.0_f32; HIST_LEN];
        for i in 0..HIST_LEN {
            let bass = 0.4 * (std::f64::consts::TAU * 50.0 * (i as f64) / (sr as f64)).sin() as f32;
            hl[i] = bass;
            hr[i] = bass;
        }
        let _ = an.compute_hop(&hl, &hr, 0, 0, 256);
        for i in (HIST_LEN - 48)..HIST_LEN {
            let click = 0.75 * (-((i - (HIST_LEN - 48)) as f32) / 10.0).exp();
            hl[i] += click;
            hr[i] += click;
        }
        let mixed = an.compute_hop(&hl, &hr, 0, 0, 256);
        let b50 = freq_to_reassigned_bin_f32(50.0).round() as usize;
        let p50 = mixed.spec_reassigned_dbfs[b50.saturating_sub(1)..=(b50 + 1)]
            .iter()
            .copied()
            .fold(SILENCE_FLOOR_DB, f32::max);
        let b6k = freq_to_reassigned_bin_f32(6000.0).round() as usize;
        assert!(p50 > -20.0 && mixed.spec_reassigned_dbfs[b6k] > -75.0);

        // Silence reset yields exact floor & zero scalars
        let zero = [0.0_f32; HIST_LEN];
        let sil = an.compute_hop(&zero, &zero, 0, 4096, 256);
        assert!(sil.spec_reassigned_dbfs.iter().all(|&v| v == SILENCE_FLOOR_DB));
        assert!(sil.spec_peak_hold_dbfs.iter().all(|&v| v == SILENCE_FLOOR_DB));
        assert_eq!(sil.reassigned_centroid_hz, 0.0);
        assert_eq!(sil.spectral_crest_db, 0.0);
        assert_eq!(sil.reassigned_peak_hz, 0.0);
        assert_eq!(sil.reassigned_ms_width, 0.0);
    }
}
