use std::f64::consts::{FRAC_1_SQRT_2, PI};

use sonora_core::{
    fin0, flush_denorm_f64, AZIMUTH_HIST_BINS, PHASE_CORR_4_BANDS, STEREO_PCM_1024,
};

const RING_MASK: usize = STEREO_PCM_1024 - 1;
const CROSSOVER_LOW_HZ: f64 = 200.0;
const CROSSOVER_HIGH_HZ: f64 = 2500.0;
const SILENCE_ENERGY_FLOOR: f64 = 1.0e-6;
const SILENCE_CHAN_FLOOR: f64 = 1.0e-9;
const SILENCE_PEAK_FLOOR: f32 = 1.0e-5;
const CORR_EPS: f64 = 1.0e-18;

/// Zero-allocation stereo Cytomic TPT Butterworth SVF stage (`Q = 1/sqrt(2)`).
/// Identical coefficients on L and R guarantee zero phase skew between channels so
/// pure mono (`L == R`) yields exact `+1.0` and polarity-inverted (`L == -R`) yields `-1.0`.
#[derive(Clone, Copy, Debug)]
struct StereoTptSvf {
    a1: f64,
    a2: f64,
    a3: f64,
    k: f64,
    ic1_eq_l: f64,
    ic2_eq_l: f64,
    ic1_eq_r: f64,
    ic2_eq_r: f64,
}

impl StereoTptSvf {
    fn new(sample_rate: f64, cutoff_hz: f64) -> Self {
        let mut s = Self {
            a1: 0.0,
            a2: 0.0,
            a3: 0.0,
            k: std::f64::consts::SQRT_2,
            ic1_eq_l: 0.0,
            ic2_eq_l: 0.0,
            ic1_eq_r: 0.0,
            ic2_eq_r: 0.0,
        };
        s.set_cutoff(sample_rate, cutoff_hz);
        s
    }

    fn set_cutoff(&mut self, sample_rate: f64, cutoff_hz: f64) {
        let sr = sample_rate.max(8_000.0);
        let fc = cutoff_hz.clamp(20.0, sr * 0.42);
        let g = (PI * fc / sr).tan();
        let k = std::f64::consts::SQRT_2; // 1 / Q for Q = 1/sqrt(2) Butterworth
        let a1 = 1.0 / (1.0 + g * (g + k));
        let a2 = g * a1;
        let a3 = g * a2;
        self.a1 = a1;
        self.a2 = a2;
        self.a3 = a3;
        self.k = k;
    }

    #[inline(always)]
    fn step_lp_hp(&mut self, xl: f64, xr: f64) -> ((f64, f64), (f64, f64)) {
        let v3_l = xl - self.ic2_eq_l;
        let v1_l = self.a1 * self.ic1_eq_l + self.a2 * v3_l;
        let v2_l = self.ic2_eq_l + self.a2 * self.ic1_eq_l + self.a3 * v3_l;
        self.ic1_eq_l = flush_denorm_f64(2.0 * v1_l - self.ic1_eq_l);
        self.ic2_eq_l = flush_denorm_f64(2.0 * v2_l - self.ic2_eq_l);
        let lp_l = v2_l;
        let hp_l = xl - self.k * v1_l - v2_l;

        let v3_r = xr - self.ic2_eq_r;
        let v1_r = self.a1 * self.ic1_eq_r + self.a2 * v3_r;
        let v2_r = self.ic2_eq_r + self.a2 * self.ic1_eq_r + self.a3 * v3_r;
        self.ic1_eq_r = flush_denorm_f64(2.0 * v1_r - self.ic1_eq_r);
        self.ic2_eq_r = flush_denorm_f64(2.0 * v2_r - self.ic2_eq_r);
        let lp_r = v2_r;
        let hp_r = xr - self.k * v1_r - v2_r;

        ((lp_l, lp_r), (hp_l, hp_r))
    }

    fn damp_and_flush(&mut self, damp: f64) {
        self.ic1_eq_l *= damp;
        self.ic2_eq_l *= damp;
        self.ic1_eq_r *= damp;
        self.ic2_eq_r *= damp;
        if self.ic1_eq_l.abs() < 1.0e-7 {
            self.ic1_eq_l = 0.0;
        }
        if self.ic2_eq_l.abs() < 1.0e-7 {
            self.ic2_eq_l = 0.0;
        }
        if self.ic1_eq_r.abs() < 1.0e-7 {
            self.ic1_eq_r = 0.0;
        }
        if self.ic2_eq_r.abs() < 1.0e-7 {
            self.ic2_eq_r = 0.0;
        }
    }

    fn reset(&mut self) {
        self.ic1_eq_l = 0.0;
        self.ic2_eq_l = 0.0;
        self.ic1_eq_r = 0.0;
        self.ic2_eq_r = 0.0;
    }
}

/// Output snapshot slice computed by `StereoMasteringMeter::compute_hop_metrics`.
#[derive(Clone, Copy, Debug)]
pub struct StereoMetrologyFrame {
    pub phase_corr_4: [f32; PHASE_CORR_4_BANDS],
    pub rms_l: f32,
    pub rms_r: f32,
    pub rms_mid: f32,
    pub rms_side: f32,
    pub peak_l: f32,
    pub peak_r: f32,
    pub peak_mid: f32,
    pub peak_side: f32,
    pub azimuth_64: [f32; AZIMUTH_HIST_BINS],
}

impl Default for StereoMetrologyFrame {
    fn default() -> Self {
        Self {
            phase_corr_4: [0.0; PHASE_CORR_4_BANDS],
            rms_l: 0.0,
            rms_r: 0.0,
            rms_mid: 0.0,
            rms_side: 0.0,
            peak_l: 0.0,
            peak_r: 0.0,
            peak_mid: 0.0,
            peak_side: 0.0,
            azimuth_64: [0.0; AZIMUTH_HIST_BINS],
        }
    }
}

/// Pre-allocated zero-allocation 4-band phase correlometer, M/S level meter, and
/// 64-bin `180°` stereo azimuth histogram synchronized to a `1024`-sample capture window.
pub struct StereoMasteringMeter {
    sr_u32: u32,
    svf_low: StereoTptSvf,
    svf_high: StereoTptSvf,
    ring_low: Box<[[f32; 2]; STEREO_PCM_1024]>,
    ring_mid: Box<[[f32; 2]; STEREO_PCM_1024]>,
    ring_high: Box<[[f32; 2]; STEREO_PCM_1024]>,
    pos: usize,
}

impl StereoMasteringMeter {
    pub fn new(sample_rate_hz: u32) -> Self {
        let sr = sample_rate_hz.max(8_000);
        Self {
            sr_u32: sr,
            svf_low: StereoTptSvf::new(sr as f64, CROSSOVER_LOW_HZ),
            svf_high: StereoTptSvf::new(sr as f64, CROSSOVER_HIGH_HZ),
            ring_low: Box::new([[0.0; 2]; STEREO_PCM_1024]),
            ring_mid: Box::new([[0.0; 2]; STEREO_PCM_1024]),
            ring_high: Box::new([[0.0; 2]; STEREO_PCM_1024]),
            pos: 0,
        }
    }

    pub fn ensure_sample_rate(&mut self, sample_rate_hz: u32) {
        let sr = sample_rate_hz.max(8_000);
        if sr == self.sr_u32 {
            return;
        }
        self.sr_u32 = sr;
        self.svf_low.set_cutoff(sr as f64, CROSSOVER_LOW_HZ);
        self.svf_high.set_cutoff(sr as f64, CROSSOVER_HIGH_HZ);
    }

    #[inline(always)]
    pub fn step_sample(&mut self, xl: f64, xr: f64) {
        let ((low_l, low_r), (hp_l, hp_r)) = self.svf_low.step_lp_hp(xl, xr);
        let ((mid_l, mid_r), (high_l, high_r)) = self.svf_high.step_lp_hp(hp_l, hp_r);
        let i = self.pos;
        self.ring_low[i] = [low_l as f32, low_r as f32];
        self.ring_mid[i] = [mid_l as f32, mid_r as f32];
        self.ring_high[i] = [high_l as f32, high_r as f32];
        self.pos = (i + 1) & RING_MASK;
    }

    pub fn apply_silence_damp(&mut self, damp: f64) {
        self.svf_low.damp_and_flush(damp);
        self.svf_high.damp_and_flush(damp);
    }

    /// Immediately zeroes all crossover state and 1024-sample band rings on capture stall.
    pub fn reset_immediate_zero(&mut self) {
        self.svf_low.reset();
        self.svf_high.reset();
        self.ring_low.fill([0.0; 2]);
        self.ring_mid.fill([0.0; 2]);
        self.ring_high.fill([0.0; 2]);
        self.pos = 0;
    }

    /// Evaluates broadband + 3-band Pearson correlation, broadband L/R/M/S RMS & peak,
    /// and the 64-spoke `180°` stereo azimuth histogram over the latest `1024` frames.
    pub fn compute_hop_metrics(
        &self,
        stereo_1024: &[[f32; 2]; STEREO_PCM_1024],
        silent_samples: u64,
    ) -> StereoMetrologyFrame {
        if silent_samples >= STEREO_PCM_1024 as u64 {
            return StereoMetrologyFrame::default();
        }

        let mut sum_l2 = 0.0_f64;
        let mut sum_r2 = 0.0_f64;
        let mut sum_lr = 0.0_f64;
        let mut sum_m2 = 0.0_f64;
        let mut sum_s2 = 0.0_f64;
        let mut peak_l = 0.0_f32;
        let mut peak_r = 0.0_f32;
        let mut peak_mid = 0.0_f32;
        let mut peak_side = 0.0_f32;

        let mut az_energy = [0.0_f64; AZIMUTH_HIST_BINS];

        for &[l_raw, r_raw] in stereo_1024.iter() {
            let l = fin0(l_raw);
            let r = fin0(r_raw);
            let m = 0.5 * (l + r);
            let s = 0.5 * (r - l);

            peak_l = peak_l.max(l.abs());
            peak_r = peak_r.max(r.abs());
            peak_mid = peak_mid.max(m.abs());
            peak_side = peak_side.max(s.abs());

            let ld = l as f64;
            let rd = r as f64;
            let md = m as f64;
            let sd = s as f64;
            sum_l2 += ld * ld;
            sum_r2 += rd * rd;
            sum_lr += ld * rd;
            sum_m2 += md * md;
            sum_s2 += sd * sd;

            let x = (rd - ld) * FRAC_1_SQRT_2;
            let y = (ld + rd) * FRAC_1_SQRT_2;
            let e = x * x + y * y;
            if e > 1.0e-10 {
                // Fold lower hemisphere through the origin so +/-45° diagonals & M axis stay sharp.
                let (fx, fy) = if y < -1.0e-7 { (-x, -y) } else { (x, y) };
                let angle = fx.atan2(fy); // [-PI/2 .. +PI/2], -45° = L, 0° = M, +45° = R
                let u = ((angle / PI) + 0.5).clamp(0.0, 1.0) * (AZIMUTH_HIST_BINS - 1) as f64;
                let i0 = u.floor() as usize;
                let i1 = (i0 + 1).min(AZIMUTH_HIST_BINS - 1);
                let frac = u - i0 as f64;
                az_energy[i0] += e * (1.0 - frac);
                az_energy[i1] += e * frac;
            }
        }

        if peak_l.max(peak_r) <= SILENCE_PEAK_FLOOR {
            return StereoMetrologyFrame::default();
        }

        let inv_n = 1.0 / STEREO_PCM_1024 as f64;
        let rms_l = fin0((sum_l2 * inv_n).sqrt() as f32).clamp(0.0, 4.0);
        let rms_r = fin0((sum_r2 * inv_n).sqrt() as f32).clamp(0.0, 4.0);
        let rms_mid = fin0((sum_m2 * inv_n).sqrt() as f32).clamp(0.0, 4.0);
        let rms_side = fin0((sum_s2 * inv_n).sqrt() as f32).clamp(0.0, 4.0);

        let corr_broad = pearson_corr(sum_l2, sum_r2, sum_lr);
        let corr_low = band_pearson_corr(&self.ring_low);
        let corr_mid = band_pearson_corr(&self.ring_mid);
        let corr_high = band_pearson_corr(&self.ring_high);

        // Smooth 3-tap azimuth lobe and map RMS spoke amplitude onto [-54 .. 0 dBFS].
        let mut az_raw = [0.0_f64; AZIMUTH_HIST_BINS];
        for i in 0..AZIMUTH_HIST_BINS {
            let im = i.saturating_sub(1);
            let ip = (i + 1).min(AZIMUTH_HIST_BINS - 1);
            az_raw[i] = 0.22 * az_energy[im] + 0.56 * az_energy[i] + 0.22 * az_energy[ip];
        }
        let mut azimuth_64 = [0.0_f32; AZIMUTH_HIST_BINS];
        let mut max_az = 0.0_f64;
        for &v in &az_raw {
            if v > max_az {
                max_az = v;
            }
        }
        let norm_ref = max_az.max(1.0e-12);
        for (i, dst) in azimuth_64.iter_mut().enumerate() {
            let amp = (az_raw[i] * inv_n).sqrt() * 2.4;
            if amp <= 1.0e-3 {
                *dst = 0.0;
            } else {
                let rel = (az_raw[i] / norm_ref).sqrt();
                let db_norm = ((20.0 * amp.log10() + 54.0) / 54.0).clamp(0.0, 1.0);
                *dst = fin0((db_norm * (0.42 + 0.58 * rel)) as f32).clamp(0.0, 1.0);
            }
        }

        StereoMetrologyFrame {
            phase_corr_4: [corr_broad, corr_low, corr_mid, corr_high],
            rms_l,
            rms_r,
            rms_mid,
            rms_side,
            peak_l: fin0(peak_l).clamp(0.0, 4.0),
            peak_r: fin0(peak_r).clamp(0.0, 4.0),
            peak_mid: fin0(peak_mid).clamp(0.0, 4.0),
            peak_side: fin0(peak_side).clamp(0.0, 4.0),
            azimuth_64,
        }
    }
}

#[inline]
fn pearson_corr(sum_l2: f64, sum_r2: f64, sum_lr: f64) -> f32 {
    if sum_l2 + sum_r2 <= SILENCE_ENERGY_FLOOR
        || sum_l2 <= SILENCE_CHAN_FLOOR
        || sum_r2 <= SILENCE_CHAN_FLOOR
    {
        return 0.0;
    }
    let denom = (sum_l2 * sum_r2 + CORR_EPS).sqrt();
    fin0((sum_lr / denom) as f32).clamp(-1.0, 1.0)
}

#[inline]
fn band_pearson_corr(ring: &[[f32; 2]; STEREO_PCM_1024]) -> f32 {
    let mut sum_l2 = 0.0_f64;
    let mut sum_r2 = 0.0_f64;
    let mut sum_lr = 0.0_f64;
    for &[l_raw, r_raw] in ring.iter() {
        let l = l_raw as f64;
        let r = r_raw as f64;
        sum_l2 += l * l;
        sum_r2 += r * r;
        sum_lr += l * r;
    }
    pearson_corr(sum_l2, sum_r2, sum_lr)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run_signal(freq_hz: f32, l_gain: f32, r_gain: f32, phase_r: f32) -> ([[f32; 2]; STEREO_PCM_1024], StereoMetrologyFrame) {
        let sr = 48_000_u32;
        let mut meter = StereoMasteringMeter::new(sr);
        let mut pcm = [[0.0_f32; 2]; STEREO_PCM_1024];
        let warm = 4096usize;
        for i in 0..(warm + STEREO_PCM_1024) {
            let ph = std::f32::consts::TAU * freq_hz * i as f32 / sr as f32;
            let l = ph.sin() * l_gain;
            let r = (ph + phase_r).sin() * r_gain;
            meter.step_sample(l as f64, r as f64);
            if i >= warm {
                pcm[i - warm] = [l, r];
            }
        }
        let m = meter.compute_hop_metrics(&pcm, 0);
        (pcm, m)
    }

    #[test]
    fn silence_and_crossover_correlations_are_exact() {
        let meter = StereoMasteringMeter::new(48_000);
        let silent = [[0.0_f32; 2]; STEREO_PCM_1024];
        let ms = meter.compute_hop_metrics(&silent, 1024);
        assert_eq!(ms.phase_corr_4, [0.0; 4]);
        assert_eq!(ms.rms_l, 0.0);
        assert_eq!(ms.peak_mid, 0.0);
        assert!(ms.azimuth_64.iter().all(|&v| v == 0.0));

        // Pure mono 100 Hz -> LOW > +0.98 & BROAD > +0.98
        let (_, m_low) = run_signal(100.0, 0.5, 0.5, 0.0);
        assert!(m_low.phase_corr_4[0] > 0.98 && m_low.phase_corr_4[1] > 0.98);
        // Pure mono peak azimuth bin sits centered near 31..32
        let (mono_idx, _) = m_low.azimuth_64.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).unwrap();
        assert!((30..=33).contains(&mono_idx), "mono azimuth bin {mono_idx}");

        // Out-of-phase 1 kHz -> MID < -0.98 & BROAD < -0.98
        let (_, m_opp) = run_signal(1000.0, 0.5, 0.5, std::f32::consts::PI);
        assert!(m_opp.phase_corr_4[0] < -0.98 && m_opp.phase_corr_4[2] < -0.98);
        assert!(m_opp.rms_mid < 1.0e-5 && m_opp.rms_side > 0.30);

        // High-band 8 kHz mono -> HIGH > +0.98
        let (_, m_hi) = run_signal(8000.0, 0.5, 0.5, 0.0);
        assert!(m_hi.phase_corr_4[3] > 0.98);

        // Pure Left (R == 0) -> corr == 0.0 (no NaN), azimuth peak near bin 16 (-45°)
        let (_, m_left) = run_signal(440.0, 0.5, 0.0, 0.0);
        assert_eq!(m_left.phase_corr_4[0], 0.0);
        let (l_idx, _) = m_left.azimuth_64.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).unwrap();
        assert!((14..=18).contains(&l_idx), "left azimuth bin {l_idx}");

        // Pure Right (L == 0) -> corr == 0.0, azimuth peak near bin 47..48 (+45°)
        let (_, m_right) = run_signal(440.0, 0.0, 0.5, 0.0);
        assert_eq!(m_right.phase_corr_4[0], 0.0);
        let (r_idx, _) = m_right.azimuth_64.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).unwrap();
        assert!((45..=49).contains(&r_idx), "right azimuth bin {r_idx}");
    }
}
