use std::f64::consts::{FRAC_1_SQRT_2, PI, TAU};

use sonora_core::{fin0, AudioFrameSnapshot, SCOPE_PCM_2048};

pub const SCOPE_RING_CAP: usize = 4096;
const SCOPE_RING_MASK: usize = SCOPE_RING_CAP - 1;
const NSDF_WIN_CAP: usize = 3840;
const DEC_FACTOR: usize = 4;
const DEC_WIN_CAP: usize = NSDF_WIN_CAP / DEC_FACTOR;
const MAX_KEY_MAXIMA: usize = 64;
const HAAS_MAX_LAG: i32 = 48;
const INV_SQRT2_F32: f32 = 0.707_106_77;
const MIN_F0_HZ: f64 = 25.0;
const MAX_F0_HZ: f64 = 2000.0;
const SILENCE_PEAK_THRESH: f32 = 1.0e-5;
const LOCK_CONF_THRESH: f32 = 0.45;
const HYST_CONF_THRESH: f32 = 0.55;
const MCLEOD_K_FACTOR: f64 = 0.82;

#[derive(Clone, Copy, Debug)]
struct BiquadLp {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    z1: f64,
    z2: f64,
}

impl BiquadLp {
    fn new(sr: f64, fc_hz: f64) -> Self {
        let mut f = Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            z1: 0.0,
            z2: 0.0,
        };
        f.set_cutoff(sr, fc_hz);
        f
    }

    fn set_cutoff(&mut self, sr: f64, fc_hz: f64) {
        let fc = fc_hz.clamp(20.0, sr * 0.44);
        let w0 = TAU * fc / sr;
        let cos_w = w0.cos();
        let sin_w = w0.sin();
        let alpha = sin_w * FRAC_1_SQRT_2;
        let a0 = 1.0 + alpha;
        self.b0 = ((1.0 - cos_w) * 0.5) / a0;
        self.b1 = (1.0 - cos_w) / a0;
        self.b2 = self.b0;
        self.a1 = (-2.0 * cos_w) / a0;
        self.a2 = (1.0 - alpha) / a0;
    }

    #[inline(always)]
    fn step(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.z1;
        let nz1 = self.b1 * x - self.a1 * y + self.z2;
        let nz2 = self.b2 * x - self.a2 * y;
        self.z1 = if nz1.abs() < 1.0e-20 { 0.0 } else { nz1 };
        self.z2 = if nz2.abs() < 1.0e-20 { 0.0 } else { nz2 };
        y
    }

    fn reset(&mut self) {
        self.z1 = 0.0;
        self.z2 = 0.0;
    }

    #[inline]
    fn eval_freq_response(&self, omega: f64) -> (f64, f64) {
        let c1 = omega.cos();
        let s1 = -omega.sin();
        let c2 = (2.0 * omega).cos();
        let s2 = -(2.0 * omega).sin();
        let nr = self.b0 + self.b1 * c1 + self.b2 * c2;
        let ni = self.b1 * s1 + self.b2 * s2;
        let dr = 1.0 + self.a1 * c1 + self.a2 * c2;
        let di = self.a1 * s1 + self.a2 * s2;
        let den = (dr * dr + di * di).max(1.0e-30);
        ((nr * dr + ni * di) / den, (ni * dr - nr * di) / den)
    }
}

#[derive(Clone, Copy, Debug)]
struct DcBlockHp {
    g: f64,
    a: f64,
    x1: f64,
    y1: f64,
}

impl DcBlockHp {
    fn new(sr: f64, fc_hz: f64) -> Self {
        let mut h = Self { g: 1.0, a: 1.0, x1: 0.0, y1: 0.0 };
        h.set_cutoff(sr, fc_hz);
        h
    }

    fn set_cutoff(&mut self, sr: f64, fc_hz: f64) {
        let g = 1.0 / (1.0 + PI * fc_hz.clamp(1.0, sr * 0.25) / sr);
        self.g = g;
        self.a = 2.0 * g - 1.0;
    }

    #[inline(always)]
    fn step(&mut self, x: f64) -> f64 {
        let y = self.g * (x - self.x1) + self.a * self.y1;
        self.x1 = x;
        self.y1 = if y.abs() < 1.0e-20 { 0.0 } else { y };
        y
    }

    fn reset(&mut self) {
        self.x1 = 0.0;
        self.y1 = 0.0;
    }

    #[inline]
    fn eval_freq_response(&self, omega: f64) -> (f64, f64) {
        let c1 = omega.cos();
        let s1 = -omega.sin();
        let nr = self.g * (1.0 - c1);
        let ni = -self.g * s1;
        let dr = 1.0 - self.a * c1;
        let di = -self.a * s1;
        let den = (dr * dr + di * di).max(1.0e-30);
        ((nr * dr + ni * di) / den, (ni * dr - nr * di) / den)
    }
}

#[inline]
fn eval_nsdf_lag(buf: &[f32], lag: usize) -> f64 {
    if lag >= buf.len() {
        return 0.0;
    }
    let n = buf.len() - lag;
    let mut acf = 0.0_f64;
    let mut energy = 0.0_f64;
    for j in 0..n {
        let a = buf[j] as f64;
        let b = buf[j + lag] as f64;
        acf += a * b;
        energy += a * a + b * b;
    }
    if energy <= 1.0e-18 {
        0.0
    } else {
        (2.0 * acf / energy).clamp(-1.0, 1.0)
    }
}

#[inline]
fn parabolic_peak(y_m1: f64, y_0: f64, y_p1: f64) -> (f64, f64) {
    let denom = 2.0 * (y_m1 - 2.0 * y_0 + y_p1);
    if denom.abs() <= 1.0e-12 {
        return (0.0, y_0);
    }
    let delta = ((y_m1 - y_p1) / denom).clamp(-0.5, 0.5);
    let peak = y_0 - 0.25 * (y_m1 - y_p1) * delta;
    (delta, peak)
}

#[inline]
fn compute_crest_db(peak: f32, sum_sq: f64, n: usize) -> f32 {
    if n == 0 {
        return 0.0;
    }
    let rms = (sum_sq / n as f64).sqrt() as f32;
    if rms <= 1.0e-5 || peak <= rms {
        return 0.0;
    }
    (20.0 * (peak / rms).log10()).clamp(0.0, 60.0)
}

/// Zero-allocation `4096`-sample McLeod NSDF sub-sample pitch-locked Schmitt-trigger engine.
/// Produces `2048` raw unblurred stereo pairs plus fundamental frequency, phase fraction,
/// L/R crest factors, and `±48`-sample Haas inter-channel delay telemetry.
pub struct ScopeTriggerEngine {
    sr: f64,
    ring_l: [f32; SCOPE_RING_CAP],
    ring_r: [f32; SCOPE_RING_CAP],
    ring_trig: [f32; SCOPE_RING_CAP],
    nsdf_in: [f32; NSDF_WIN_CAP],
    dec_buf: [f32; DEC_WIN_CAP],
    total_samples: u64,

    ema_mid_sq: f64,
    ema_side_sq: f64,
    ema_alpha: f64,
    use_side: bool,

    hp_trig: DcBlockHp,
    lp_trig: BiquadLp,
    trig_fc_hz: f64,

    prev_f0_hz: f64,
    prev_period: f64,
    prev_pitch_conf: f32,
    prev_trig_abs: f64,
    has_prev_trig: bool,
}

impl ScopeTriggerEngine {
    pub fn new(sample_rate: u32) -> Self {
        let sr = sample_rate.max(8_000) as f64;
        let trig_fc_hz = 900.0;
        Self {
            sr,
            ring_l: [0.0; SCOPE_RING_CAP],
            ring_r: [0.0; SCOPE_RING_CAP],
            ring_trig: [0.0; SCOPE_RING_CAP],
            nsdf_in: [0.0; NSDF_WIN_CAP],
            dec_buf: [0.0; DEC_WIN_CAP],
            total_samples: 0,
            ema_mid_sq: 0.0,
            ema_side_sq: 0.0,
            ema_alpha: 1.0 - (-1.0 / (sr * 0.015)).exp(),
            use_side: false,
            hp_trig: DcBlockHp::new(sr, 15.0),
            lp_trig: BiquadLp::new(sr, trig_fc_hz),
            trig_fc_hz,
            prev_f0_hz: 0.0,
            prev_period: 0.0,
            prev_pitch_conf: 0.0,
            prev_trig_abs: 0.0,
            has_prev_trig: false,
        }
    }

    pub fn ensure_sample_rate(&mut self, sample_rate: u32) {
        let sr = sample_rate.max(8_000) as f64;
        if (sr - self.sr).abs() < 1.0e-3 {
            return;
        }
        self.sr = sr;
        self.ema_alpha = 1.0 - (-1.0 / (sr * 0.015)).exp();
        self.hp_trig.set_cutoff(sr, 15.0);
        self.lp_trig.set_cutoff(sr, self.trig_fc_hz);
        self.prev_period = 0.0;
        self.prev_pitch_conf = 0.0;
        self.has_prev_trig = false;
    }

    pub fn reset_immediate_zero(&mut self) {
        self.ring_l.fill(0.0);
        self.ring_r.fill(0.0);
        self.ring_trig.fill(0.0);
        self.ema_mid_sq = 0.0;
        self.ema_side_sq = 0.0;
        self.use_side = false;
        self.hp_trig.reset();
        self.lp_trig.reset();
        self.trig_fc_hz = 900.0;
        self.lp_trig.set_cutoff(self.sr, self.trig_fc_hz);
        self.prev_f0_hz = 0.0;
        self.prev_period = 0.0;
        self.prev_pitch_conf = 0.0;
        self.prev_trig_abs = 0.0;
        self.has_prev_trig = false;
    }

    #[inline(always)]
    pub fn step_sample(&mut self, xl: f32, xr: f32) {
        let l = fin0(xl).clamp(-4.0, 4.0);
        let r = fin0(xr).clamp(-4.0, 4.0);
        let mid = 0.5 * (l + r);
        let side = INV_SQRT2_F32 * (l - r);

        let ms = (mid as f64) * (mid as f64);
        let ss = (side as f64) * (side as f64);
        self.ema_mid_sq += self.ema_alpha * (ms - self.ema_mid_sq);
        self.ema_side_sq += self.ema_alpha * (ss - self.ema_side_sq);
        if self.ema_mid_sq < 1.0e-20 {
            self.ema_mid_sq = 0.0;
        }
        if self.ema_side_sq < 1.0e-20 {
            self.ema_side_sq = 0.0;
        }

        if self.use_side {
            if self.ema_side_sq < 4.8 * self.ema_mid_sq {
                self.use_side = false;
            }
        } else if self.ema_side_sq > 6.25 * self.ema_mid_sq && self.ema_side_sq > 1.0e-11 {
            self.use_side = true;
        }

        let trig_raw = if self.use_side { side } else { mid } as f64;
        let hp_out = self.hp_trig.step(trig_raw);
        let trig_f = self.lp_trig.step(hp_out) as f32;

        let idx = (self.total_samples as usize) & SCOPE_RING_MASK;
        self.ring_l[idx] = l;
        self.ring_r[idx] = r;
        self.ring_trig[idx] = fin0(trig_f).clamp(-4.0, 4.0);
        self.total_samples = self.total_samples.wrapping_add(1);
    }

    fn clear_snapshot(snap: &mut AudioFrameSnapshot) {
        snap.scope_pcm_2048 = [[0.0; 2]; SCOPE_PCM_2048];
        snap.scope_f0_hz = 0.0;
        snap.scope_period_samples = 0.0;
        snap.scope_pitch_conf = 0.0;
        snap.scope_frac_trig = 0.0;
        snap.scope_trig_locked = false;
        snap.scope_crest_l_db = 0.0;
        snap.scope_crest_r_db = 0.0;
        snap.scope_lr_delay_samples = 0.0;
    }

    fn clear_continuity(&mut self) {
        self.prev_f0_hz = 0.0;
        self.prev_period = 0.0;
        self.prev_pitch_conf = 0.0;
        self.prev_trig_abs = 0.0;
        self.has_prev_trig = false;
    }

    /// Computes exact combined analytical phase delay in samples of the `ring_trig`
    /// `15 Hz` HPF + adaptive Butterworth LPF at `f0_hz`.
    fn trig_phase_delay_samples(&self, f0_hz: f64) -> f64 {
        if !f0_hz.is_finite() || f0_hz <= 10.0 {
            return 0.0;
        }
        let omega = TAU * f0_hz / self.sr;
        let (hr, hi) = self.hp_trig.eval_freq_response(omega);
        let (lr, li) = self.lp_trig.eval_freq_response(omega);
        let re = hr * lr - hi * li;
        let im = hr * li + hi * lr;
        let phi = im.atan2(re);
        (-phi / omega).clamp(-128.0, 512.0)
    }

    /// Runs coarse-to-fine McLeod NSDF pitch estimation (`25 Hz .. 2000 Hz`) over `nsdf_in[..win_len]`.
    fn estimate_pitch_nsdf(&mut self, win_len: usize, use_side: bool) -> (f64, f64, f32) {
        if win_len < 256 {
            return (0.0, 0.0, 0.0);
        }
        let start_abs = self.total_samples.wrapping_sub(win_len as u64);
        let mut mean = 0.0_f64;
        for i in 0..win_len {
            let idx = (start_abs.wrapping_add(i as u64) as usize) & SCOPE_RING_MASK;
            let s = if use_side {
                INV_SQRT2_F32 * (self.ring_l[idx] - self.ring_r[idx])
            } else {
                0.5 * (self.ring_l[idx] + self.ring_r[idx])
            };
            self.nsdf_in[i] = s;
            mean += s as f64;
        }
        mean /= win_len as f64;

        let mut aa = BiquadLp::new(self.sr, 2400.0);
        let mut dec_len = 0usize;
        for i in 0..win_len {
            let x = self.nsdf_in[i] as f64 - mean;
            self.nsdf_in[i] = x as f32;
            let y = aa.step(x);
            if i % DEC_FACTOR == 0 && dec_len < DEC_WIN_CAP {
                self.dec_buf[dec_len] = y as f32;
                dec_len += 1;
            }
        }

        let tau_min = ((self.sr / MAX_F0_HZ).floor() as usize).max(4);
        let tau_max = ((self.sr / MIN_F0_HZ).ceil() as usize)
            .min(1920)
            .min(win_len.saturating_sub(32));
        let tau_c_min = (tau_min / DEC_FACTOR).max(2);
        let tau_c_max = (tau_max / DEC_FACTOR).min(dec_len.saturating_sub(8));
        if tau_c_max <= tau_c_min + 2 {
            return (0.0, 0.0, 0.0);
        }

        // Collect positive-lobe key maxima after leaving the tau=0 lobe (McLeod & Wyvill 2005).
        let mut maxima: [(usize, f64); MAX_KEY_MAXIMA] = [(0, 0.0); MAX_KEY_MAXIMA];
        let mut n_max = 0usize;
        let mut passed_zero = false;
        let mut in_pos = false;
        let mut lobe_lag = 0usize;
        let mut lobe_val = -1.0_f64;

        let dec = &self.dec_buf[..dec_len];
        for tau_c in 1..=tau_c_max {
            let v = eval_nsdf_lag(dec, tau_c);
            if !passed_zero {
                if v <= 0.0 {
                    passed_zero = true;
                }
                continue;
            }
            if v > 0.0 {
                if !in_pos {
                    in_pos = true;
                    lobe_lag = tau_c;
                    lobe_val = v;
                } else if v > lobe_val {
                    lobe_val = v;
                    lobe_lag = tau_c;
                }
            } else if in_pos {
                if lobe_lag >= tau_c_min && n_max < MAX_KEY_MAXIMA {
                    maxima[n_max] = (lobe_lag, lobe_val);
                    n_max += 1;
                }
                in_pos = false;
            }
        }
        if in_pos && lobe_lag >= tau_c_min && n_max < MAX_KEY_MAXIMA {
            maxima[n_max] = (lobe_lag, lobe_val);
            n_max += 1;
        }
        if n_max == 0 {
            return (0.0, 0.0, 0.0);
        }

        let hyst_active = self.prev_pitch_conf >= HYST_CONF_THRESH && self.prev_period > 0.0;
        let mut global_max = 0.0_f64;
        for &(lag_c, val) in &maxima[..n_max] {
            let bonus = if hyst_active {
                let lag_f = (lag_c * DEC_FACTOR) as f64;
                if (lag_f - self.prev_period).abs() <= 0.03 * self.prev_period {
                    0.05
                } else {
                    0.0
                }
            } else {
                0.0
            };
            global_max = global_max.max(val + bonus);
        }
        if global_max < 0.25 {
            return (0.0, 0.0, 0.0);
        }

        let thresh = MCLEOD_K_FACTOR * global_max;
        let mut chosen_c = maxima[0].0;
        for &(lag_c, val) in &maxima[..n_max] {
            let bonus = if hyst_active {
                let lag_f = (lag_c * DEC_FACTOR) as f64;
                if (lag_f - self.prev_period).abs() <= 0.03 * self.prev_period {
                    0.05
                } else {
                    0.0
                }
            } else {
                0.0
            };
            if val + bonus >= thresh {
                chosen_c = lag_c;
                break;
            }
        }

        // Full-rate local NSDF refinement (±6 samples, extending ±4 if peak touches window edge).
        let center = chosen_c * DEC_FACTOR;
        let mut lo = center.saturating_sub(6).max(tau_min);
        let mut hi = (center + 6).min(tau_max);
        let full = &self.nsdf_in[..win_len];
        let mut best_tau = center.clamp(lo, hi);
        let mut best_val = -2.0_f64;
        for tau in lo..=hi {
            let v = eval_nsdf_lag(full, tau);
            if v > best_val {
                best_val = v;
                best_tau = tau;
            }
        }
        if best_tau == lo && lo > tau_min {
            let ext_lo = lo.saturating_sub(4).max(tau_min);
            for tau in ext_lo..lo {
                let v = eval_nsdf_lag(full, tau);
                if v > best_val {
                    best_val = v;
                    best_tau = tau;
                }
            }
            lo = ext_lo;
        } else if best_tau == hi && hi < tau_max {
            let ext_hi = (hi + 4).min(tau_max);
            for tau in (hi + 1)..=ext_hi {
                let v = eval_nsdf_lag(full, tau);
                if v > best_val {
                    best_val = v;
                    best_tau = tau;
                }
            }
            hi = ext_hi;
        }

        let _ = (lo, hi);
        let ym1 = eval_nsdf_lag(full, best_tau.saturating_sub(1).max(1));
        let yp1 = eval_nsdf_lag(full, (best_tau + 1).min(win_len.saturating_sub(1)));
        let (delta, interp_peak) = parabolic_peak(ym1, best_val, yp1);
        let period = (best_tau as f64 + delta).clamp(tau_min as f64, tau_max as f64);
        let f0_hz = (self.sr / period).clamp(MIN_F0_HZ, MAX_F0_HZ);
        let conf = interp_peak.clamp(0.0, 1.0) as f32;
        (f0_hz, period, conf)
    }

    /// Estimates inter-channel Haas lag in `[-48, +48]` samples via normalized cross-correlation.
    /// Positive lag means `R` is delayed relative to `L` (`R[n] ≈ L[n - lag]`).
    fn estimate_lr_haas_delay(pcm: &[[f32; 2]; SCOPE_PCM_2048]) -> f32 {
        let mut e_l = 0.0_f64;
        for pair in &pcm[HAAS_MAX_LAG as usize..SCOPE_PCM_2048 - HAAS_MAX_LAG as usize] {
            let l = pair[0] as f64;
            e_l += l * l;
        }
        if e_l <= 1.0e-10 {
            return 0.0;
        }

        let mut corr_vals = [0.0_f64; (HAAS_MAX_LAG * 2 + 1) as usize];
        let mut best_idx = HAAS_MAX_LAG as usize;
        let mut best_score = -2.0_f64;
        let mut best_raw = 0.0_f64;

        let n_start = HAAS_MAX_LAG as usize;
        let n_end = SCOPE_PCM_2048 - HAAS_MAX_LAG as usize;
        for lag in -HAAS_MAX_LAG..=HAAS_MAX_LAG {
            let mut dot = 0.0_f64;
            let mut e_r = 0.0_f64;
            for n in n_start..n_end {
                let l = pcm[n][0] as f64;
                let r_idx = (n as i32 + lag) as usize;
                let r = pcm[r_idx][1] as f64;
                dot += l * r;
                e_r += r * r;
            }
            let denom = (e_l * e_r).sqrt();
            let c = if denom > 1.0e-10 { dot / denom } else { 0.0 };
            let c_idx = (lag + HAAS_MAX_LAG) as usize;
            corr_vals[c_idx] = c;
            // Subtle tie-breaker favors smallest lag on strictly periodic high-frequency tones.
            let score = c - 0.002 * (lag.abs() as f64 / HAAS_MAX_LAG as f64);
            if score > best_score {
                best_score = score;
                best_idx = c_idx;
                best_raw = c;
            }
        }

        if best_raw <= 0.15 {
            return 0.0;
        }
        let lag_i = best_idx as i32 - HAAS_MAX_LAG;
        let delta = if best_idx > 0 && best_idx + 1 < corr_vals.len() {
            let (d, _) = parabolic_peak(
                corr_vals[best_idx - 1],
                corr_vals[best_idx],
                corr_vals[best_idx + 1],
            );
            d
        } else {
            0.0
        };
        (lag_i as f64 + delta).clamp(-(HAAS_MAX_LAG as f64), HAAS_MAX_LAG as f64) as f32
    }

    /// Extracts the pitch-locked `2048`-sample stereo window and inline metrology into `snap`.
    pub fn commit_hop_into(&mut self, silent_samples: u64, snap: &mut AudioFrameSnapshot) {
        if self.total_samples < SCOPE_PCM_2048 as u64 || silent_samples >= SCOPE_PCM_2048 as u64 {
            self.clear_continuity();
            Self::clear_snapshot(snap);
            return;
        }

        let head_abs = self.total_samples;
        let tail_start = head_abs.wrapping_sub(SCOPE_PCM_2048 as u64);
        let mut window_peak = 0.0_f32;
        let mut sum_mid_sq = 0.0_f64;
        let mut sum_side_sq = 0.0_f64;
        for i in 0..SCOPE_PCM_2048 {
            let idx = (tail_start.wrapping_add(i as u64) as usize) & SCOPE_RING_MASK;
            let l = self.ring_l[idx];
            let r = self.ring_r[idx];
            window_peak = window_peak.max(l.abs()).max(r.abs());
            let m = 0.5 * (l + r) as f64;
            let s = INV_SQRT2_F32 as f64 * (l - r) as f64;
            sum_mid_sq += m * m;
            sum_side_sq += s * s;
        }

        if window_peak <= SILENCE_PEAK_THRESH {
            self.clear_continuity();
            Self::clear_snapshot(snap);
            return;
        }

        let side_dominant = sum_side_sq > 6.25 * sum_mid_sq;
        let win_len = (self.total_samples as usize).min(NSDF_WIN_CAP);
        let (f0_hz, period, pitch_conf) = self.estimate_pitch_nsdf(win_len, side_dominant);
        let pitched = pitch_conf >= LOCK_CONF_THRESH && period >= 4.0;

        // Keep adaptive trigger LPF cutoff fixed while pitch is steady so phase delay has zero jitter.
        let target_fc = if pitched {
            (2.2 * f0_hz).clamp(180.0, 2400.0)
        } else {
            900.0
        };
        if !pitched || (target_fc - self.trig_fc_hz).abs() > 0.06 * self.trig_fc_hz {
            self.trig_fc_hz = target_fc;
            self.lp_trig.set_cutoff(self.sr, self.trig_fc_hz);
        }

        let d_samples = if pitched {
            self.trig_phase_delay_samples(f0_hz)
        } else {
            0.0
        };

        let oldest_abs = head_abs.saturating_sub((SCOPE_RING_CAP - 1) as u64);
        let max_k_trig = head_abs.saturating_sub(SCOPE_PCM_2048 as u64);
        let t_search = if pitched {
            (1.45 * period).clamp(96.0, 2000.0).ceil() as u64
        } else {
            512
        };

        // Measure local peak of ring_trig over the trigger search region.
        let search_lo = max_k_trig.saturating_sub(t_search).max(oldest_abs);
        let search_hi = head_abs.saturating_sub(2);
        let mut trig_peak = 0.0_f32;
        let mut k = search_lo;
        while k <= search_hi {
            let v = self.ring_trig[(k as usize) & SCOPE_RING_MASK].abs();
            if v > trig_peak {
                trig_peak = v;
            }
            k = k.wrapping_add(1);
        }

        let arm_thresh = -0.12 * trig_peak.max(1.0e-5);
        let mut armed = false;
        let mut chosen_abs: Option<f64> = None;
        let mut best_cost = f64::INFINITY;
        let ideal_raw = max_k_trig as f64 - if pitched { 0.5 * period } else { 0.0 };
        let phase_valid = pitched && self.has_prev_trig && (head_abs as f64 - self.prev_trig_abs) < 16_384.0;

        let mut k = search_lo;
        while k <= search_hi {
            let s0 = self.ring_trig[(k as usize) & SCOPE_RING_MASK];
            let s1 = self.ring_trig[((k + 1) as usize) & SCOPE_RING_MASK];
            if s0 <= arm_thresh {
                armed = true;
            }
            if armed && s0 <= 0.0 && s1 > 0.0 {
                let frac_filt = ((-s0 as f64) / ((s1 - s0) as f64 + 1.0e-12)).clamp(0.0, 0.9999);
                let raw_abs = k as f64 + frac_filt - d_samples;
                if raw_abs >= oldest_abs as f64 && raw_abs <= max_k_trig as f64 {
                    if phase_valid {
                        let elapsed = raw_abs - self.prev_trig_abs;
                        let pred = self.prev_trig_abs + (elapsed / period).round() * period;
                        let err = (raw_abs - pred).abs();
                        let tie = 1.0e-3 * (raw_abs - ideal_raw).abs() / period;
                        let cost = err + tie;
                        if cost < best_cost {
                            best_cost = cost;
                            chosen_abs = Some(raw_abs);
                        }
                    } else {
                        chosen_abs = Some(raw_abs);
                    }
                }
                armed = false;
            }
            k = k.wrapping_add(1);
        }

        let trig_locked = chosen_abs.is_some();
        let final_abs = chosen_abs.unwrap_or(max_k_trig as f64);
        let k_trig = (final_abs.floor() as u64).clamp(oldest_abs, max_k_trig);
        let frac_trig = if trig_locked {
            (final_abs - k_trig as f64).clamp(0.0, 0.9999) as f32
        } else {
            0.0
        };

        if trig_locked && pitched {
            self.prev_trig_abs = final_abs;
            self.has_prev_trig = true;
        } else if !pitched {
            self.has_prev_trig = false;
        }

        if pitched {
            self.prev_f0_hz = f0_hz;
            self.prev_period = period;
            self.prev_pitch_conf = pitch_conf;
        } else {
            self.prev_f0_hz = 0.0;
            self.prev_period = 0.0;
            self.prev_pitch_conf = pitch_conf;
        }

        let mut pk_l = 0.0_f32;
        let mut pk_r = 0.0_f32;
        let mut sq_l = 0.0_f64;
        let mut sq_r = 0.0_f64;
        for i in 0..SCOPE_PCM_2048 {
            let idx = (k_trig.wrapping_add(i as u64) as usize) & SCOPE_RING_MASK;
            let l = self.ring_l[idx];
            let r = self.ring_r[idx];
            snap.scope_pcm_2048[i] = [l, r];
            pk_l = pk_l.max(l.abs());
            pk_r = pk_r.max(r.abs());
            sq_l += (l as f64) * (l as f64);
            sq_r += (r as f64) * (r as f64);
        }

        snap.scope_f0_hz = if pitched { f0_hz as f32 } else { 0.0 };
        snap.scope_period_samples = if pitched { period as f32 } else { 0.0 };
        snap.scope_pitch_conf = pitch_conf;
        snap.scope_frac_trig = frac_trig;
        snap.scope_trig_locked = trig_locked && pitched;
        snap.scope_crest_l_db = compute_crest_db(pk_l, sq_l, SCOPE_PCM_2048);
        snap.scope_crest_r_db = compute_crest_db(pk_r, sq_r, SCOPE_PCM_2048);
        snap.scope_lr_delay_samples = Self::estimate_lr_haas_delay(&snap.scope_pcm_2048);
    }
}

#[cfg(test)]
#[path = "scope_trigger_tests.rs"]
mod tests;
