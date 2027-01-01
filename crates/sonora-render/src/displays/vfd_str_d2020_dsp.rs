use std::f32::consts::{PI, TAU};

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, BiquadFilterType, DspChainState, ISO_GRAPHIC_10_FREQS_HZ};

use crate::displays::controller;

pub const STR_D2020_NUM_BANDS: usize = 11;
pub const STR_D2020_NUM_SEGS: i32 = 20;
const PEAK_HOLD_SEC: f32 = 0.62;
const PEAK_DECAY_PER_SEC: f32 = 0.58;
const ATTACK_RATE: f32 = 25.0;
const RELEASE_RATE: f32 = 6.2;

pub const STR_D2020_BANDS_11_HZ: [f32; STR_D2020_NUM_BANDS] = [
    40.0, 80.0, 160.0, 315.0, 630.0, 1250.0, 2500.0, 5000.0, 8000.0, 12500.0, 16000.0,
];
pub const STR_D2020_BAND_SHORT: [&str; STR_D2020_NUM_BANDS] = [
    "40", "80", "160", "315", "630", "1.2k", "2.5k", "5k", "8k", "12k", "16k",
];
pub const STR_D2020_TONE_LABELS: [&str; 3] = ["BASS", "MID", "TREBLE"];
pub const STR_D2020_SURR_LABELS: [&str; 5] = [
    "DIRECT",
    "HALL",
    "DOLBY SURR",
    "SIMULATED",
    "STADIUM",
];
pub const STR_D2020_INPUT_LABELS: [&str; 7] = [
    "OPTICAL",
    "COAXIAL",
    "CD",
    "TUNER",
    "DAT / TAPE",
    "VIDEO 1",
    "PHONO",
];
pub const STR_D2020_DIMMER_GAINS: [f32; 3] = [1.00, 0.72, 0.48];
pub const STR_D2020_FM_PRESETS_MHZ: [f32; 10] = [
    88.10, 92.30, 98.70, 99.50, 101.10, 102.70, 104.30, 105.90, 106.70, 107.50,
];
pub const STR_D2020_AM_PRESETS_KHZ: [u16; 10] = [
    590, 710, 1010, 880, 1130, 1280, 1360, 1440, 1520, 1620,
];
pub const STR_D2020_MODE_LABELS: [&str; 3] = [
    "PEQ + 11-BAND VFD",
    "11-BAND RTA + 130W L/R",
    "SURROUND 15-30ms DELAY",
];

/// Calibrated volume curve: `0.0 -> -72.0 dB`, `0.76 -> -18.0 dB`, `1.0 -> 0.0 dB`.
#[inline]
pub fn d2020_volume_norm_to_db(norm: f32) -> f32 {
    let n = fin0(norm).clamp(0.0, 1.0);
    if n <= 0.76 {
        -72.0 + (n / 0.76) * 54.0
    } else {
        -18.0 + ((n - 0.76) / 0.24) * 18.0
    }
}

/// Evaluates DBFB low-end shelf/bump response (dB) centered at `55 Hz`.
#[inline]
pub fn eval_dbfb_boost_db(freq_hz: f32, dbfb_on: bool, contour_db: f32) -> f32 {
    if !dbfb_on || contour_db.abs() < 1.0e-3 {
        return 0.0;
    }
    let oct = (freq_hz.max(20.0) / 55.0).log2();
    fin0(contour_db).clamp(0.0, 12.0) * (-oct * oct * 1.15).exp()
}

/// Exact integer-snapped `1:1` physical-pixel layout for the `Sony STR-D2020` dual-zone VFD.
/// Depends strictly on `(total_w, total_h, is_bare)` so Gate D preset-0 soak has 0-byte drift.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdStrD2020Geometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub m0_left_rect: [f32; 4],
    pub m0_right_rect: [f32; 4],
    pub m1_rta_rect: [f32; 4],
    pub m1_lr_rect: [f32; 4],
    pub m2_stage_rect: [f32; 4],
    pub m2_rta_rect: [f32; 4],
    pub dbfb_badge_x01: [f32; 2],
}

impl VfdStrD2020Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);
        let top_strip_h = ((hf * 0.155).round() as u32).clamp(22, if is_bare { 108 } else { 96 });
        let bot_strip_h = ((hf * 0.120).round() as u32).clamp(18, if is_bare { 72 } else { 68 });
        let plot_y0 = top_strip_h as f32 + 4.0;
        let plot_h = (th.saturating_sub(top_strip_h + bot_strip_h) as f32 - 8.0).max(60.0);
        let pad_x = (wf * 0.024).round().clamp(10.0, 72.0);
        let gap = (wf * 0.020).round().clamp(8.0, 56.0);
        let avail_w = (wf - 2.0 * pad_x - gap).max(200.0);

        let m0_lw = (avail_w * 0.38).round();
        let m0_rw = (avail_w - m0_lw).max(100.0);
        let m1_rw = (avail_w * 0.78).round();
        let m1_lrw = (avail_w - m1_rw).max(48.0);
        let m2_sw = (avail_w * 0.55).round();
        let m2_rw = (avail_w - m2_sw).max(96.0);

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            top_strip_h,
            bot_strip_h,
            m0_left_rect: [pad_x, plot_y0, m0_lw, plot_h],
            m0_right_rect: [pad_x + m0_lw + gap, plot_y0, m0_rw, plot_h],
            m1_rta_rect: [pad_x, plot_y0, m1_rw, plot_h],
            m1_lr_rect: [pad_x + m1_rw + gap, plot_y0, m1_lrw, plot_h],
            m2_stage_rect: [pad_x, plot_y0, m2_sw, plot_h],
            m2_rta_rect: [pad_x + m2_sw + gap, plot_y0, m2_rw, plot_h],
            dbfb_badge_x01: [(wf * 0.725).round(), (wf * 0.805).round()],
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdStrD2020Uniform {
    pub canvas: [f32; 4],
    pub left_rect: [f32; 4],
    pub right_rect: [f32; 4],
    pub optics: [f32; 4],
    pub state_a: [f32; 4],
    pub state_b: [f32; 4],
    pub badge_info: [f32; 4],
    pub audio_a: [f32; 4],
    pub tone_gains: [f32; 4],
    pub levels_11: [[f32; 4]; 3],
    pub peaks_11: [[f32; 4]; 3],
    pub host_eq_16: [[f32; 4]; 4],
}

impl Default for VfdStrD2020Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

pub(crate) fn fnv1a_stream(sr: u32, bits: u8, is_float: bool, title: &[u8]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    let mut mix = |b: u8| {
        h ^= b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    };
    for b in sr.to_le_bytes() {
        mix(b);
    }
    mix(bits);
    mix(u8::from(is_float));
    for &b in title {
        mix(b);
    }
    h
}

pub(crate) fn eval_host_eq_db(state: &DspChainState, freq_hz: f32) -> f32 {
    let mut db = 0.0_f32;
    for b in &state.parametric_eq_l {
        if b.gain_db.abs() < 1.0e-3 {
            continue;
        }
        let a = 10.0_f32.powf(b.gain_db.clamp(-12.0, 12.0) / 40.0);
        let w0 = 2.0 * PI * b.freq_hz.clamp(20.0, 20_000.0) / 48_000.0;
        let alpha = w0.sin() / (2.0 * b.q.clamp(0.3, 12.0));
        let cw = w0.cos();
        let (b0, b1, b2, a0, a1, a2) = match b.filter_type {
            BiquadFilterType::Peaking => (
                1.0 + alpha * a,
                -2.0 * cw,
                1.0 - alpha * a,
                1.0 + alpha / a,
                -2.0 * cw,
                1.0 - alpha / a,
            ),
            BiquadFilterType::LowShelf => {
                let s = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) - (a - 1.0) * cw + s),
                    2.0 * a * ((a - 1.0) - (a + 1.0) * cw),
                    a * ((a + 1.0) - (a - 1.0) * cw - s),
                    (a + 1.0) + (a - 1.0) * cw + s,
                    -2.0 * ((a - 1.0) + (a + 1.0) * cw),
                    (a + 1.0) + (a - 1.0) * cw - s,
                )
            }
            BiquadFilterType::HighShelf => {
                let s = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) + (a - 1.0) * cw + s),
                    -2.0 * a * ((a - 1.0) + (a + 1.0) * cw),
                    a * ((a + 1.0) + (a - 1.0) * cw - s),
                    (a + 1.0) - (a - 1.0) * cw + s,
                    2.0 * ((a - 1.0) - (a + 1.0) * cw),
                    (a + 1.0) - (a - 1.0) * cw - s,
                )
            }
        };
        let w = 2.0 * PI * freq_hz.clamp(20.0, 20_000.0) / 48_000.0;
        let (c1, s1, c2, s2) = (w.cos(), w.sin(), (2.0 * w).cos(), (2.0 * w).sin());
        let (nr, ni) = (b0 + b1 * c1 + b2 * c2, -(b1 * s1 + b2 * s2));
        let (dr, di) = (a0 + a1 * c1 + a2 * c2, -(a1 * s1 + a2 * s2));
        db += 10.0 * ((nr * nr + ni * ni) / (dr * dr + di * di).max(1.0e-12)).max(1.0e-12).log10();
    }
    let lf = freq_hz.max(20.0).log2();
    for (i, &g) in state.graphic_eq_db.iter().enumerate() {
        if g.abs() > 1.0e-3 {
            let d = (lf - ISO_GRAPHIC_10_FREQS_HZ[i].log2()).abs();
            db += g * (-d * d * 2.2).exp();
        }
    }
    fin0(db).clamp(-12.0, 12.0)
}

fn sample_band_fallback(spec_512: &[f32; 512], fc: f32, bi: usize) -> f32 {
    let ls = 1000.0_f32.ln();
    let b0 = ((((fc * 0.72).max(20.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).floor() as usize;
    let b1 = ((((fc * 1.38).min(19_500.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).ceil() as usize;
    let (mut pk, mut sum, mut n) = (0.0_f32, 0.0_f32, 0usize);
    for v in &spec_512[b0.min(511)..=b1.min(511)] {
        let fv = fin0(*v).max(0.0);
        pk = pk.max(fv);
        sum += fv;
        n += 1;
    }
    ((pk * 0.66 + (sum / n.max(1) as f32) * 0.34) * (1.0 + (bi as f32 / 11.0) * 0.32) * 1.18)
        .clamp(0.0, 1.0)
}

/// Zero-allocation CPU ballistics for the `Sony STR-D2020` 11-band RTA, 130W L/R peaks & delay stage.
#[derive(Clone, Copy, Debug)]
pub struct StrD2020AudioState {
    pub levels_11: [f32; STR_D2020_NUM_BANDS],
    pub peaks_11: [f32; STR_D2020_NUM_BANDS],
    pub timers_11: [f32; STR_D2020_NUM_BANDS],
    pub lr_levels: [f32; 2],
    pub lr_peaks: [f32; 2],
    pub lr_timers: [f32; 2],
    pub refl_energy: f32,
    pub wave_phase: f32,
    pub punch: f32,
    pub silent_gate: f32,
    pub bounce_energy: f32,
}

impl Default for StrD2020AudioState {
    fn default() -> Self {
        Self {
            levels_11: [0.0; STR_D2020_NUM_BANDS],
            peaks_11: [0.0; STR_D2020_NUM_BANDS],
            timers_11: [0.0; STR_D2020_NUM_BANDS],
            lr_levels: [0.0; 2],
            lr_peaks: [0.0; 2],
            lr_timers: [0.0; 2],
            refl_energy: 0.0,
            wave_phase: 0.0,
            punch: 0.0,
            silent_gate: 0.0,
            bounce_energy: 0.0,
        }
    }
}

impl StrD2020AudioState {
    pub fn step_audio(&mut self, snap: &AudioFrameSnapshot, dt_sec: f32) {
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        let (mut sq_l, mut sq_r, mut pk_l, mut pk_r) = (0.0_f32, 0.0_f32, 0.0_f32, 0.0_f32);
        for i in 0..512 {
            let l = fin0(snap.pcm_lr[i][0]).abs().max(fin0(snap.waveform_512_l[i]).abs());
            let r = fin0(snap.pcm_lr[i][1]).abs().max(fin0(snap.waveform_512_r[i]).abs());
            sq_l += l * l;
            sq_r += r * r;
            pk_l = pk_l.max(l);
            pk_r = pk_r.max(r);
        }
        if controller::is_snapshot_silent(snap) && pk_l.max(pk_r) <= 5.0e-4 {
            let damp = (-dt * 30.0).exp();
            controller::damp_slice_f32(&mut self.levels_11, damp);
            controller::damp_slice_f32(&mut self.peaks_11, damp);
            controller::damp_slice_f32(&mut self.timers_11, damp);
            controller::damp_slice_f32(&mut self.lr_levels, damp);
            controller::damp_slice_f32(&mut self.lr_peaks, damp);
            controller::damp_slice_f32(&mut self.lr_timers, damp);
            for v in [
                &mut self.refl_energy,
                &mut self.punch,
                &mut self.silent_gate,
                &mut self.bounce_energy,
            ] {
                *v *= damp;
                if !v.is_finite() || v.abs() < 1.0e-4 {
                    *v = 0.0;
                }
            }
            return;
        }

        let atk = 1.0 - (-dt * ATTACK_RATE).exp();
        let rel = 1.0 - (-dt * RELEASE_RATE).exp();
        let has_iso = controller::snapshot_has_iso31(snap);
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        self.punch = punch;
        self.wave_phase = (self.wave_phase + dt * 2.6).rem_euclid(TAU);

        let mut sum_e = 0.0_f32;
        for (i, &fc) in STR_D2020_BANDS_11_HZ.iter().enumerate() {
            let tgt = if has_iso {
                let lin = controller::sample_iso31_lin_log(&snap.iso31_mid, fc).max(
                    0.5 * (controller::sample_iso31_lin_log(&snap.iso31_l, fc)
                        + controller::sample_iso31_lin_log(&snap.iso31_r, fc)),
                );
                if lin <= 1.0e-5 {
                    0.0
                } else {
                    let perc = controller::sample_iso31_lin_log(&snap.percussive_energy_31, fc);
                    (controller::iso31_lin_to_rta01(lin) * (0.96 + 0.22 * (i as f32 / 10.0))
                        + 0.12 * controller::iso31_lin_to_rta01(perc) * punch)
                        .clamp(0.0, 1.0)
                }
            } else {
                sample_band_fallback(&snap.bands_512_mid, fc, i)
            };
            let rate = if tgt >= self.levels_11[i] { atk } else { rel };
            let nv = (self.levels_11[i] + (tgt - self.levels_11[i]) * rate).clamp(0.0, 1.0);
            self.levels_11[i] = if nv < 1.0e-4 { 0.0 } else { nv };
            if self.levels_11[i] >= self.peaks_11[i] {
                self.peaks_11[i] = self.levels_11[i];
                self.timers_11[i] = PEAK_HOLD_SEC;
            } else if self.timers_11[i] > 0.0 {
                self.timers_11[i] = (self.timers_11[i] - dt).max(0.0);
            } else {
                self.peaks_11[i] = (self.peaks_11[i] - PEAK_DECAY_PER_SEC * dt).max(self.levels_11[i]);
            }
            sum_e += self.levels_11[i];
        }

        let mean_e = (sum_e / STR_D2020_NUM_BANDS as f32).clamp(0.0, 1.0);
        let iso_l_rms = (snap.iso31_l.iter().map(|&v| fin0(v).max(0.0).powi(2)).sum::<f32>() / 31.0).sqrt();
        let iso_r_rms = (snap.iso31_r.iter().map(|&v| fin0(v).max(0.0).powi(2)).sum::<f32>() / 31.0).sqrt();
        let targets_lr = [
            ((sq_l / 512.0).sqrt().max(iso_l_rms) * 1.45).max(pk_l * 0.72).clamp(0.0, 1.0),
            ((sq_r / 512.0).sqrt().max(iso_r_rms) * 1.45).max(pk_r * 0.72).clamp(0.0, 1.0),
        ];
        for ch in 0..2 {
            let t = targets_lr[ch];
            let r = if t >= self.lr_levels[ch] { atk } else { rel };
            self.lr_levels[ch] = (self.lr_levels[ch] + (t - self.lr_levels[ch]) * r).clamp(0.0, 1.0);
            if self.lr_levels[ch] >= self.lr_peaks[ch] {
                self.lr_peaks[ch] = self.lr_levels[ch];
                self.lr_timers[ch] = PEAK_HOLD_SEC;
            } else if self.lr_timers[ch] > 0.0 {
                self.lr_timers[ch] = (self.lr_timers[ch] - dt).max(0.0);
            } else {
                self.lr_peaks[ch] = (self.lr_peaks[ch] - PEAK_DECAY_PER_SEC * dt).max(self.lr_levels[ch]);
            }
        }
        self.refl_energy += ((mean_e * 1.15 + punch * 0.25).clamp(0.0, 1.0) - self.refl_energy) * atk;
        self.silent_gate += (1.0 - self.silent_gate) * 0.60;
        self.bounce_energy += (mean_e - self.bounce_energy) * 0.28;
    }
}
