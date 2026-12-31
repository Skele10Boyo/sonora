use sonora_core::{fin0, ChordQuality, CHROMA_BINS};

use crate::analyzer::{FFT_SUB_BINS, FFT_SUB_SIZE};

#[derive(Clone, Copy, Debug)]
pub(crate) struct LogBandMap {
    k0: usize,
    k1: usize,
    frac: f32,
    sub_bin: bool,
}

pub(crate) fn build_log_band_ranges<const N: usize>(sr: f64, f_max: f64) -> [LogBandMap; N] {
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

pub(crate) fn map_log_bands<const N: usize>(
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

pub(crate) fn build_key_templates() -> [[f64; CHROMA_BINS]; 24] {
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

pub(crate) fn build_chord_templates() -> [[f64; CHROMA_BINS]; 48] {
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

pub(crate) fn detect_key(chroma: &[f32; 12], templates: &[[f64; 12]; 24]) -> (u8, bool, f32) {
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

pub(crate) fn detect_chord(chroma: &[f32; 12], templates: &[[f64; 12]; 48]) -> (u8, ChordQuality, f32) {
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

pub(crate) fn build_analysis_windows<const FAST: usize, const SUB: usize>() -> (
    Box<[f32; FAST]>,
    f64,
    Box<[f32; SUB]>,
    f64,
) {
    let mut win_hann = Box::new([0.0_f32; FAST]);
    let mut hann_sum = 0.0_f64;
    for i in 0..FAST {
        let w = 0.5 * (1.0 - (std::f64::consts::TAU * i as f64 / (FAST - 1) as f64).cos());
        win_hann[i] = w as f32;
        hann_sum += w;
    }
    let hann_scale = 2.0 / hann_sum.max(1.0);

    let mut win_bh = Box::new([0.0_f32; SUB]);
    let mut bh_sum = 0.0_f64;
    for i in 0..SUB {
        let a = std::f64::consts::TAU * i as f64 / (SUB - 1) as f64;
        let w = 0.35875 - 0.48829 * a.cos() + 0.14128 * (2.0 * a).cos() - 0.01168 * (3.0 * a).cos();
        win_bh[i] = w as f32;
        bh_sum += w;
    }
    let bh_scale = 2.0 / bh_sum.max(1.0);
    (win_hann, hann_scale, win_bh, bh_scale)
}

pub(crate) fn compute_rising_trigger_offset(pcm_lr: &[[f32; 2]; 512]) -> u32 {
    let mut best_trig: u32 = 0;
    let mut best_slope: f32 = 0.0;
    for i in 1..256usize {
        let prev = 0.5 * (pcm_lr[i - 1][0] + pcm_lr[i - 1][1]);
        let cur = 0.5 * (pcm_lr[i][0] + pcm_lr[i][1]);
        let ahead = 0.5 * (pcm_lr[(i + 4).min(511)][0] + pcm_lr[(i + 4).min(511)][1]);
        if prev <= 0.0 && cur > 0.0 && ahead > 0.0015 {
            let slope = ahead - prev;
            if slope > best_slope {
                best_slope = slope;
                best_trig = i as u32;
            }
        }
    }
    best_trig
}

pub(crate) fn estimate_haas_itd_rad(
    hist_l: &[f32; FFT_SUB_SIZE],
    hist_r: &[f32; FFT_SUB_SIZE],
    hist_pos: usize,
    sr: f64,
) -> f64 {
    let mask = FFT_SUB_SIZE - 1;
    let max_lag = ((0.001 * sr).round() as isize).clamp(8, 64);
    let win = 256usize;
    let base = hist_pos.wrapping_sub(win + max_lag as usize) & mask;
    let mut best_lag = 0isize;
    let mut best_score = 0.0_f64;
    for lag in -max_lag..=max_lag {
        let mut acc = 0.0_f64;
        for i in 0..win {
            let il = (base + i) & mask;
            let ir = (base as isize + i as isize + lag) as usize & mask;
            acc += hist_l[il] as f64 * hist_r[ir] as f64;
        }
        if acc > best_score {
            best_score = acc;
            best_lag = lag;
        }
    }
    (best_lag as f64 / max_lag as f64) * std::f64::consts::FRAC_PI_2
}

pub(crate) fn estimate_tempo_bpm(
    onset_ring: &[f32],
    onset_idx: usize,
    onset_fill: usize,
    hop_rate: f64,
) -> Option<f64> {
    let cap = onset_ring.len();
    let min_lag = ((hop_rate * 60.0) / 190.0).round().max(4.0) as usize;
    let max_lag = ((hop_rate * 60.0) / 60.0).round().min((cap - 16) as f64) as usize;
    if onset_fill < max_lag + 16 {
        return None;
    }
    let n = onset_fill.min(cap);
    let mut mean = 0.0_f64;
    for i in 0..n {
        let idx = (onset_idx + cap - n + i) % cap;
        mean += onset_ring[idx] as f64;
    }
    mean /= n as f64;
    let mut best_lag = 0usize;
    let mut best_score = 0.0_f64;
    for lag in min_lag..=max_lag {
        let mut corr = 0.0_f64;
        for i in lag..n {
            let a_idx = (onset_idx + cap - n + i) % cap;
            let b_idx = (onset_idx + cap - n + i - lag) % cap;
            corr += (onset_ring[a_idx] as f64 - mean) * (onset_ring[b_idx] as f64 - mean);
        }
        let bpm_cand = 60.0 * hop_rate / lag as f64;
        let prior = (-(bpm_cand.ln() - 120.0_f64.ln()).powi(2) / 0.36).exp();
        let score = corr * prior;
        if score > best_score {
            best_score = score;
            best_lag = lag;
        }
    }
    (best_lag > 0 && best_score > 1.0e-5)
        .then(|| (60.0 * hop_rate / best_lag as f64).clamp(60.0, 190.0))
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn compute_cqt_hpss_and_azimuth<const CQT: usize, const AZ: usize>(
    cqt_raw: &[f32; CQT],
    cqt_h_ema: &[f32; CQT],
    az_num: &[f64; AZ],
    az_den: &[f64; AZ],
    mid_p: &[f64; AZ],
    side_p: &[f64; AZ],
) -> ([f32; CQT], [f32; CQT], f32, f32, [f32; AZ], [f32; AZ]) {
    let mut cqt_harm = [0.0_f32; CQT];
    let mut cqt_perc = [0.0_f32; CQT];
    let mut h_sum = 0.0_f32;
    let mut p_sum = 0.0_f32;
    for k in 0..CQT {
        let mut nbr = [0.0_f32; 5];
        for (j, slot) in nbr.iter_mut().enumerate() {
            let idx = (k as isize + j as isize - 2).clamp(0, (CQT - 1) as isize) as usize;
            *slot = cqt_raw[idx];
        }
        nbr.sort_by(|a, b| a.total_cmp(b));
        let h_sustain = cqt_h_ema[k];
        let p_est = (cqt_raw[k] - nbr[2]).max(0.0);
        let h2 = h_sustain * h_sustain;
        let p2 = p_est * p_est;
        let mask_h = if h2 + p2 > 1.0e-10 { h2 / (h2 + p2) } else { 0.5 };
        cqt_harm[k] = cqt_raw[k] * mask_h;
        cqt_perc[k] = cqt_raw[k] * (1.0 - mask_h);
        h_sum += cqt_harm[k];
        p_sum += cqt_perc[k];
    }
    let h_energy = (h_sum / CQT as f32 * 4.0).clamp(0.0, 1.0);
    let p_energy = (p_sum / CQT as f32 * 4.0).clamp(0.0, 1.0);
    let mut azimuth_16 = [0.0_f32; AZ];
    let mut side_ratio_16 = [0.0_f32; AZ];
    for b in 0..AZ {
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
    (cqt_harm, cqt_perc, h_energy, p_energy, azimuth_16, side_ratio_16)
}

