use std::f64::consts::PI;

use sonora_core::{fin0, ISO_31_BANDS, ISO_31_CENTERS_HZ};

const HPSS_FRAMES: usize = 9;
const SUBNORMAL_FLUSH: f64 = 1.0e-15;
const SILENCE_GATE: f64 = 1.0e-6;
const SILENCE_GATE_F32: f32 = 1.0e-6;
const MIN_SR_HZ: u32 = 32_000;
const MAX_SR_HZ: u32 = 384_000;

/// Tier 0 (`Fs`): 2.5..20 kHz | Tier 1 (`Fs/4`): 630..2 kHz
/// Tier 2 (`Fs/16`): 160..500 Hz | Tier 3 (`Fs/64`): 20..125 Hz
const TIER_RANGES: [std::ops::Range<usize>; 4] = [21..31, 15..21, 9..15, 0..9];
const BUTTER6_Q_DENOM: [f64; 3] = [
    1.931_851_652_578_136_6, // 2 * cos(pi/12)
    std::f64::consts::SQRT_2, // 2 * cos(pi/4)
    0.517_638_090_205_041_5, // 2 * cos(5*pi/12)
];

#[inline(always)]
fn flush_subnormal(v: f64) -> f64 {
    if v.is_finite() && v.abs() >= SUBNORMAL_FLUSH { v } else { 0.0 }
}

#[inline(always)]
fn gate_env(v: f64) -> f64 {
    if v.is_finite() && v >= SILENCE_GATE { v } else { 0.0 }
}

#[inline(always)]
fn update_env(env: f64, sample_abs: f64, alpha_atk: f64, rel_mul: f64) -> f64 {
    let next = if sample_abs > env {
        env + alpha_atk * (sample_abs - env)
    } else {
        env * rel_mul
    };
    gate_env(next)
}

#[derive(Clone, Copy, Debug, Default)]
struct SosStereo {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    z1_l: f64,
    z2_l: f64,
    z1_r: f64,
    z2_r: f64,
}

impl SosStereo {
    #[inline]
    fn lowpass(fs: f64, fc: f64, damp_2cos: f64) -> Self {
        let k = (PI * (fc / fs).clamp(1.0e-5, 0.46)).tan();
        let k2 = k * k;
        let a0 = 1.0 + damp_2cos * k + k2;
        let b0 = k2 / a0;
        Self {
            b0,
            b1: 2.0 * b0,
            b2: b0,
            a1: 2.0 * (k2 - 1.0) / a0,
            a2: (1.0 - damp_2cos * k + k2) / a0,
            ..Self::default()
        }
    }

    #[inline]
    fn bandpass(b0: f64, a1: f64, a2: f64) -> Self {
        Self { b0, b1: 0.0, b2: -b0, a1, a2, ..Self::default() }
    }

    #[inline(always)]
    fn step(&mut self, xl: f64, xr: f64) -> (f64, f64) {
        let yl = self.b0 * xl + self.z1_l;
        self.z1_l = flush_subnormal(self.b1 * xl - self.a1 * yl + self.z2_l);
        self.z2_l = flush_subnormal(self.b2 * xl - self.a2 * yl);
        let yr = self.b0 * xr + self.z1_r;
        self.z1_r = flush_subnormal(self.b1 * xr - self.a1 * yr + self.z2_r);
        self.z2_r = flush_subnormal(self.b2 * xr - self.a2 * yr);
        (yl, yr)
    }

    #[inline]
    fn damp_and_flush(&mut self, damp: f64) {
        self.z1_l = flush_subnormal(self.z1_l * damp);
        self.z2_l = flush_subnormal(self.z2_l * damp);
        self.z1_r = flush_subnormal(self.z1_r * damp);
        self.z2_r = flush_subnormal(self.z2_r * damp);
    }

    #[inline]
    fn reset_state(&mut self) {
        self.z1_l = 0.0;
        self.z2_l = 0.0;
        self.z1_r = 0.0;
        self.z2_r = 0.0;
    }
}

/// 6th-order Butterworth anti-alias lowpass 4x decimator (DF2T `f64` stereo).
#[derive(Clone, Copy, Debug, Default)]
struct Decimator4x {
    sections: [SosStereo; 3],
    phase: u8,
}

impl Decimator4x {
    fn configure(&mut self, fs_in: f64) {
        let f_lp = 0.088 * fs_in;
        for (i, sec) in self.sections.iter_mut().enumerate() {
            *sec = SosStereo::lowpass(fs_in, f_lp, BUTTER6_Q_DENOM[i]);
        }
        self.phase = 0;
    }

    #[inline(always)]
    fn push(&mut self, xl: f64, xr: f64) -> Option<(f64, f64)> {
        let (mut l, mut r) = (xl, xr);
        for sec in &mut self.sections {
            (l, r) = sec.step(l, r);
        }
        let p = self.phase;
        self.phase = (p + 1) & 3;
        if p == 0 { Some((l, r)) } else { None }
    }

    fn damp_and_flush(&mut self, damp: f64) {
        for sec in &mut self.sections {
            sec.damp_and_flush(damp);
        }
    }

    fn reset_state(&mut self) {
        for sec in &mut self.sections {
            sec.reset_state();
        }
        self.phase = 0;
    }
}

#[derive(Clone, Copy, Debug, Default)]
struct IsoBandFilter {
    active: bool,
    sections: [SosStereo; 3],
    alpha_atk: f64,
    rel_mul: f64,
    env_l: f64,
    env_r: f64,
    env_mid: f64,
}

impl IsoBandFilter {
    fn synthesize(fc: f64, fs_tier: f64) -> Self {
        let f_low = fc * 2.0_f64.powf(-1.0 / 6.0);
        let f_high = fc * 2.0_f64.powf(1.0 / 6.0);
        if f_high >= 0.47 * fs_tier || f_low <= 0.0 || fs_tier <= 0.0 {
            return Self::default();
        }
        // Exact bilinear pre-warping of 3rd-order analog Butterworth -> 6th-order bandpass
        let w1 = (PI * f_low / fs_tier).tan();
        let w2 = (PI * f_high / fs_tier).tan();
        let w0 = (w1 * w2).sqrt();
        let w0_sq = w0 * w0;
        let bw = w2 - w1;
        let omega0 = 2.0 * w0.atan();

        let a0_s0 = 1.0 + bw + w0_sq;
        let s0 = SosStereo::bandpass(
            bw / a0_s0,
            2.0 * (w0_sq - 1.0) / a0_s0,
            (1.0 - bw + w0_sq) / a0_s0,
        );

        let sqrt3_half = 0.5 * 3.0_f64.sqrt();
        let bw_sq = bw * bw;
        let disc_re = -0.5 * bw_sq - 4.0 * w0_sq;
        let disc_im = -sqrt3_half * bw_sq;
        let r = disc_re.hypot(disc_im);
        let u = (0.5 * (r + disc_re)).max(0.0).sqrt();
        let v = -(0.5 * (r - disc_re)).max(0.0).sqrt();
        let (p_re, p_im) = (-0.5 * bw, sqrt3_half * bw);
        let poles = [
            (0.5 * (p_re + u), 0.5 * (p_im + v)),
            (0.5 * (p_re - u), 0.5 * (p_im - v)),
        ];

        let (cw, sw) = (omega0.cos(), omega0.sin());
        let (c2w, s2w) = ((2.0 * omega0).cos(), (2.0 * omega0).sin());
        let num_mag = (1.0 - c2w).hypot(s2w);
        let build = |(sigma, eta): (f64, f64)| -> SosStereo {
            let den = (1.0 - sigma) * (1.0 - sigma) + eta * eta;
            let zr = (1.0 - sigma * sigma - eta * eta) / den;
            let a1 = -2.0 * zr;
            let a2 = ((1.0 + sigma) * (1.0 + sigma) + eta * eta) / den;
            let h0 = num_mag / (1.0 + a1 * cw + a2 * c2w).hypot(-(a1 * sw + a2 * s2w)).max(1.0e-18);
            SosStereo::bandpass(1.0 / h0.max(1.0e-18), a1, a2)
        };

        let tau_atk = (0.10 / fc).max(0.000_08);
        let tau_rel = (4.5 / fc).clamp(0.020, 0.220);
        Self {
            active: true,
            sections: [s0, build(poles[0]), build(poles[1])],
            alpha_atk: 1.0 - (-1.0 / (fs_tier * tau_atk)).exp(),
            rel_mul: (-1.0 / (fs_tier * tau_rel)).exp(),
            env_l: 0.0,
            env_r: 0.0,
            env_mid: 0.0,
        }
    }

    #[inline(always)]
    fn step(&mut self, xl: f64, xr: f64) {
        if !self.active {
            return;
        }
        let (mut l, mut r) = (xl, xr);
        for sec in &mut self.sections {
            (l, r) = sec.step(l, r);
        }
        self.env_l = update_env(self.env_l, l.abs(), self.alpha_atk, self.rel_mul);
        self.env_r = update_env(self.env_r, r.abs(), self.alpha_atk, self.rel_mul);
        self.env_mid = update_env(self.env_mid, (0.5 * (l * l + r * r)).sqrt(), self.alpha_atk, self.rel_mul);
    }

    fn damp_and_flush(&mut self, damp: f64) {
        for sec in &mut self.sections {
            sec.damp_and_flush(damp);
        }
        self.env_l = gate_env(self.env_l * damp);
        self.env_r = gate_env(self.env_r * damp);
        self.env_mid = gate_env(self.env_mid * damp);
    }

    fn reset_state(&mut self) {
        for sec in &mut self.sections {
            sec.reset_state();
        }
        self.env_l = 0.0;
        self.env_r = 0.0;
        self.env_mid = 0.0;
    }
}

/// Zero-allocation, sample-rate-adaptive (`32..=384 kHz`) 4-tier octave-decimated
/// IEC 61260 Class-1 1/3-octave stereo SOS biquad filterbank with real-time HPSS.
pub struct MultirateIec61260Bank {
    sample_rate_hz: u32,
    decim: [Decimator4x; 3],
    bands: [IsoBandFilter; ISO_31_BANDS],
    pub iso31_l: [f32; ISO_31_BANDS],
    pub iso31_r: [f32; ISO_31_BANDS],
    pub iso31_mid: [f32; ISO_31_BANDS],
    history_31: [[f32; ISO_31_BANDS]; HPSS_FRAMES],
    hist_cursor: usize,
    prev_mid_31: [f32; ISO_31_BANDS],
    pub harmonic_31: [f32; ISO_31_BANDS],
    pub percussive_31: [f32; ISO_31_BANDS],
    pub harmonic_energy_31: [f32; ISO_31_BANDS],
    pub percussive_energy_31: [f32; ISO_31_BANDS],
    pub transient_punch: f32,
    silent_samples: u64,
}

impl MultirateIec61260Bank {
    pub fn new(sample_rate_hz: u32) -> Self {
        let mut bank = Self {
            sample_rate_hz: 0,
            decim: [Decimator4x::default(); 3],
            bands: [IsoBandFilter::default(); ISO_31_BANDS],
            iso31_l: [0.0; ISO_31_BANDS],
            iso31_r: [0.0; ISO_31_BANDS],
            iso31_mid: [0.0; ISO_31_BANDS],
            history_31: [[0.0; ISO_31_BANDS]; HPSS_FRAMES],
            hist_cursor: 0,
            prev_mid_31: [0.0; ISO_31_BANDS],
            harmonic_31: [0.0; ISO_31_BANDS],
            percussive_31: [0.0; ISO_31_BANDS],
            harmonic_energy_31: [0.0; ISO_31_BANDS],
            percussive_energy_31: [0.0; ISO_31_BANDS],
            transient_punch: 0.0,
            silent_samples: 0,
        };
        bank.ensure_sample_rate(sample_rate_hz);
        bank
    }

    #[inline]
    pub fn sample_rate_hz(&self) -> u32 {
        self.sample_rate_hz
    }

    /// Recomputes filter coefficients in-place strictly only when `sample_rate_hz` changes.
    pub fn ensure_sample_rate(&mut self, sample_rate_hz: u32) {
        let sr_u32 = sample_rate_hz.clamp(MIN_SR_HZ, MAX_SR_HZ);
        if sr_u32 == self.sample_rate_hz {
            return;
        }
        let fs = sr_u32 as f64;
        self.sample_rate_hz = sr_u32;
        self.decim[0].configure(fs);
        self.decim[1].configure(fs * 0.25);
        self.decim[2].configure(fs * 0.0625);
        let tier_fs = [fs, fs * 0.25, fs * 0.0625, fs * 0.015_625];
        for (tier, range) in TIER_RANGES.iter().enumerate() {
            for b in range.clone() {
                self.bands[b] = IsoBandFilter::synthesize(ISO_31_CENTERS_HZ[b] as f64, tier_fs[tier]);
            }
        }
        self.reset();
    }

    pub fn reset(&mut self) {
        for d in &mut self.decim {
            d.reset_state();
        }
        for b in &mut self.bands {
            b.reset_state();
        }
        self.iso31_l = [0.0; ISO_31_BANDS];
        self.iso31_r = [0.0; ISO_31_BANDS];
        self.iso31_mid = [0.0; ISO_31_BANDS];
        self.history_31 = [[0.0; ISO_31_BANDS]; HPSS_FRAMES];
        self.hist_cursor = 0;
        self.prev_mid_31 = [0.0; ISO_31_BANDS];
        self.harmonic_31 = [0.0; ISO_31_BANDS];
        self.percussive_31 = [0.0; ISO_31_BANDS];
        self.harmonic_energy_31 = [0.0; ISO_31_BANDS];
        self.percussive_energy_31 = [0.0; ISO_31_BANDS];
        self.transient_punch = 0.0;
        self.silent_samples = 0;
    }

    #[inline(always)]
    pub fn step_sample(&mut self, xl: f64, xr: f64) {
        let l = if xl.is_finite() { xl.clamp(-16.0, 16.0) } else { 0.0 };
        let r = if xr.is_finite() { xr.clamp(-16.0, 16.0) } else { 0.0 };
        self.silent_samples = if l.abs().max(r.abs()) <= SILENCE_GATE {
            self.silent_samples.saturating_add(1)
        } else {
            0
        };
        for b in TIER_RANGES[0].clone() {
            self.bands[b].step(l, r);
        }
        if let Some((l1, r1)) = self.decim[0].push(l, r) {
            for b in TIER_RANGES[1].clone() {
                self.bands[b].step(l1, r1);
            }
            if let Some((l2, r2)) = self.decim[1].push(l1, r1) {
                for b in TIER_RANGES[2].clone() {
                    self.bands[b].step(l2, r2);
                }
                if let Some((l3, r3)) = self.decim[2].push(l2, r2) {
                    for b in TIER_RANGES[3].clone() {
                        self.bands[b].step(l3, r3);
                    }
                }
            }
        }
        self.sync_outputs();
    }

    #[inline(always)]
    fn sync_outputs(&mut self) {
        for b in 0..ISO_31_BANDS {
            let f = &self.bands[b];
            self.iso31_l[b] = if f.active { fin0(f.env_l as f32) } else { 0.0 };
            self.iso31_r[b] = if f.active { fin0(f.env_r as f32) } else { 0.0 };
            self.iso31_mid[b] = if f.active { fin0(f.env_mid as f32) } else { 0.0 };
        }
    }

    pub fn process_block(&mut self, frames: &[[f32; 2]]) {
        for frame in frames {
            self.step_sample(frame[0] as f64, frame[1] as f64);
        }
    }

    /// Updates the 9-frame temporal / 5-band spectral median HPSS decomposition
    /// and global `transient_punch` scalar with zero heap allocations.
    pub fn commit_hpss_frame(&mut self) {
        self.sync_outputs();
        self.history_31[self.hist_cursor] = self.iso31_mid;
        self.hist_cursor = (self.hist_cursor + 1) % HPSS_FRAMES;

        let (mut p_sum, mut e_sum, mut flux_p) = (0.0_f64, 0.0_f64, 0.0_f64);
        for b in 0..ISO_31_BANDS {
            let mid = self.iso31_mid[b];
            let prev = self.prev_mid_31[b];
            if mid > prev {
                flux_p += (mid - prev) as f64;
            }
            self.prev_mid_31[b] = mid;

            let mut t_win = [0.0_f32; HPSS_FRAMES];
            for (i, slot) in t_win.iter_mut().enumerate() {
                *slot = self.history_31[i][b];
            }
            t_win.sort_unstable_by(f32::total_cmp);
            let harm = t_win[4];

            let mut s_win = [0.0_f32; 5];
            for (j, slot) in s_win.iter_mut().enumerate() {
                let idx = b as isize + j as isize - 2;
                *slot = if (0..ISO_31_BANDS as isize).contains(&idx) {
                    self.iso31_mid[idx as usize]
                } else {
                    0.0
                };
            }
            s_win.sort_unstable_by(f32::total_cmp);
            let perc = s_win[2];

            self.harmonic_31[b] = if harm < SILENCE_GATE_F32 { 0.0 } else { harm };
            self.percussive_31[b] = if perc < SILENCE_GATE_F32 { 0.0 } else { perc };

            if mid <= SILENCE_GATE_F32 {
                self.percussive_energy_31[b] = 0.0;
                self.harmonic_energy_31[b] = 0.0;
            } else {
                let h2 = (harm as f64) * (harm as f64);
                let p2 = (perc as f64) * (perc as f64);
                let p_mask = if h2 + p2 > 1.0e-12 {
                    (p2 / (h2 + p2 + 1.0e-12)) as f32
                } else {
                    0.0
                };
                let pe = mid * p_mask;
                let he = mid * (1.0 - p_mask);
                self.percussive_energy_31[b] = if pe < SILENCE_GATE_F32 { 0.0 } else { pe };
                self.harmonic_energy_31[b] = if he < SILENCE_GATE_F32 { 0.0 } else { he };
                p_sum += pe as f64;
                e_sum += mid as f64;
            }
        }

        if e_sum <= 1.0e-5 {
            self.transient_punch = 0.0;
        } else {
            let r_p = p_sum / (e_sum + 1.0e-12);
            let lvl = (p_sum * 0.48).clamp(0.0, 1.0);
            let tgt = (r_p * lvl * 1.45 + flux_p * 0.42).clamp(0.0, 1.0) as f32;
            let coeff = if tgt > self.transient_punch { 0.85 } else { 0.25 };
            self.transient_punch =
                fin0(self.transient_punch + coeff * (tgt - self.transient_punch)).clamp(0.0, 1.0);
            if self.transient_punch < SILENCE_GATE_F32 {
                self.transient_punch = 0.0;
            }
        }
    }

    pub fn apply_silence_damp(&mut self, damp: f64) {
        for d in &mut self.decim {
            d.damp_and_flush(damp);
        }
        for b in &mut self.bands {
            b.damp_and_flush(damp);
        }
        self.sync_outputs();
        let d32 = damp as f32;
        for frame in &mut self.history_31 {
            for v in frame.iter_mut() {
                *v *= d32;
                if *v < SILENCE_GATE_F32 { *v = 0.0; }
            }
        }
        for arr in [
            &mut self.prev_mid_31,
            &mut self.harmonic_31,
            &mut self.percussive_31,
            &mut self.harmonic_energy_31,
            &mut self.percussive_energy_31,
        ] {
            for v in arr.iter_mut() {
                *v *= d32;
                if *v < SILENCE_GATE_F32 { *v = 0.0; }
            }
        }
        self.transient_punch *= d32;
        if self.transient_punch < SILENCE_GATE_F32 {
            self.transient_punch = 0.0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db_ratio(num: f32, den: f32) -> f32 {
        20.0 * (num.max(1.0e-12) / den.max(1.0e-12)).log10()
    }

    #[test]
    fn iec61260_sub_bass_31_5hz_rejects_adjacent_25hz_and_40hz() {
        for &sr in &[48_000_u32, 96_000_u32] {
            let mut bank = MultirateIec61260Bank::new(sr);
            for i in 0..(sr as usize) {
                let s = (2.0 * PI * 31.5 * i as f64 / sr as f64).sin() * 0.7;
                bank.step_sample(s, s * 0.85);
            }
            let rej_lo = db_ratio(bank.iso31_mid[2], bank.iso31_mid[1]);
            let rej_hi = db_ratio(bank.iso31_mid[2], bank.iso31_mid[3]);
            let rej_lo_l = db_ratio(bank.iso31_l[2], bank.iso31_l[1]);
            let rej_hi_r = db_ratio(bank.iso31_r[2], bank.iso31_r[3]);
            eprintln!(
                "[IEC61260 @{sr}Hz] 25Hz={:.5}, 31.5Hz={:.5}, 40Hz={:.5} | rej_lo={rej_lo:.2} dB, rej_hi={rej_hi:.2} dB (L_lo={rej_lo_l:.2}, R_hi={rej_hi_r:.2})",
                bank.iso31_mid[1], bank.iso31_mid[2], bank.iso31_mid[3]
            );
            assert!(rej_lo >= 15.0 && rej_hi >= 15.0 && rej_lo_l >= 15.0 && rej_hi_r >= 15.0);
        }
    }

    #[test]
    fn iec61260_high_band_transient_snaps_under_one_millisecond() {
        let sr = 48_000_u32;
        let mut bank = MultirateIec61260Bank::new(sr);
        let mut steady_peak = 0.0_f32;
        for i in 0..4800 {
            let s = (2.0 * PI * 5000.0 * i as f64 / sr as f64).sin() * 0.6;
            bank.step_sample(s, s);
            steady_peak = steady_peak.max(bank.iso31_mid[24]);
        }
        assert!(steady_peak > 0.25);

        bank.reset();
        let mut snap_sample = None;
        for i in 0..128 {
            let s = (2.0 * PI * 5000.0 * i as f64 / sr as f64).sin() * 0.6;
            bank.step_sample(s, s);
            if snap_sample.is_none() && bank.iso31_mid[24] >= 0.50 * steady_peak {
                snap_sample = Some(i + 1);
            }
        }
        let samples = snap_sample.expect("5 kHz burst never crossed 50% peak");
        eprintln!(
            "[IEC61260 @48kHz] 5 kHz 50%-peak snap latency = {samples} samples ({:.3} ms), steady={steady_peak:.4}",
            samples as f64 * 1000.0 / sr as f64
        );
        assert!(samples <= 48);

        let damp = (-256.0_f64 / (sr as f64 * 0.040)).exp();
        for n in 0..36_000 {
            bank.step_sample(0.0, 0.0);
            if n > 3840 && n % 256 == 0 {
                bank.apply_silence_damp(damp);
            }
        }
        assert_eq!(bank.iso31_l[24], 0.0);
        assert_eq!(bank.iso31_r[24], 0.0);
        assert_eq!(bank.iso31_mid[24], 0.0);
    }

    #[test]
    fn hpss_separates_steady_sine_vs_broadband_impulse() {
        let sr = 48_000_u32;
        let mut bank = MultirateIec61260Bank::new(sr);
        for hop in 0..20 {
            for i in 0..256 {
                let s = (2.0 * PI * 1000.0 * (hop * 256 + i) as f64 / sr as f64).sin() * 0.6;
                bank.step_sample(s, s);
            }
            bank.commit_hpss_frame();
        }
        let h_sine: f32 = bank.harmonic_energy_31.iter().sum();
        let p_sine: f32 = bank.percussive_energy_31.iter().sum();
        eprintln!("[HPSS sine 1kHz] harm_sum={h_sine:.4}, perc_sum={p_sine:.4}, ratio={:.2}x, punch={:.4}", h_sine / p_sine.max(1.0e-6), bank.transient_punch);
        assert!(h_sine > p_sine * 5.0, "steady sine must dominate harmonic: h={h_sine}, p={p_sine}");

        bank.reset();
        bank.step_sample(1.0, 1.0);
        for _ in 0..12 {
            bank.step_sample(0.0, 0.0);
        }
        bank.commit_hpss_frame();
        let h_imp: f32 = bank.harmonic_energy_31.iter().sum();
        let p_imp: f32 = bank.percussive_energy_31.iter().sum();
        eprintln!("[HPSS Dirac] harm_sum={h_imp:.4}, perc_sum={p_imp:.4}, ratio={:.2}x, punch={:.4}", p_imp / h_imp.max(1.0e-6), bank.transient_punch);
        assert!(p_imp > h_imp * 8.0, "broadband impulse must dominate percussive: h={h_imp}, p={p_imp}");
        assert!(bank.transient_punch > 0.25, "expected transient_punch > 0.25 on Dirac, got {}", bank.transient_punch);

        let damp = (-256.0_f64 / (sr as f64 * 0.040)).exp();
        for _ in 0..140 {
            for _ in 0..256 { bank.step_sample(0.0, 0.0); }
            bank.apply_silence_damp(damp);
        }
        assert_eq!(bank.transient_punch, 0.0);
        assert!(bank.harmonic_energy_31.iter().all(|&v| v == 0.0));
        assert!(bank.percussive_energy_31.iter().all(|&v| v == 0.0));
    }
}
