use std::f32::consts::PI;

use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, BiquadFilterType, DspChainState, ISO_GRAPHIC_10_FREQS_HZ,
};

use crate::displays::controller;

pub const GE90_NUM_BANDS: usize = 24;
pub const GE90_NUM_SEGS: i32 = 16;

/// Exact 1992 Technics SH-GE90 24-band 1/3-octave center frequency array (Hz).
pub const GE90_BANDS_24_HZ: [f32; GE90_NUM_BANDS] = [
    31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0, 160.0, 220.0, 315.0, 450.0, 630.0, 800.0, 1000.0,
    1250.0, 1600.0, 2200.0, 3150.0, 4500.0, 6300.0, 8000.0, 10_000.0, 12_500.0, 16_000.0,
];
pub const GE90_BAND_LABELS: [&str; GE90_NUM_BANDS] = [
    "31.5", "40", "50", "63", "80", "100", "125", "160", "220", "315", "450", "630", "800", "1k",
    "1.25k", "1.6k", "2.2k", "3.15k", "4.5k", "6.3k", "8k", "10k", "12.5k", "16k",
];
pub const GE90_DSP_PILLS: [&str; 7] =
    ["FLAT", "HALL", "LIVE", "DISCO", "CHURCH", "STADIUM", "THEATER"];
pub const GE90_EQ_PILLS: [&str; 6] = ["HEAVY", "CLEAR", "SOFT", "VOCAL", "HP", "CAR"];
pub const GE90_DIMMER_GAINS: [f32; 3] = [1.00, 0.72, 0.48];
pub const GE90_FIXED_EQ_PEQ_DB: [[f32; 3]; 6] = [
    [7.5, -2.5, 5.5],  // HEAVY
    [2.5, 1.5, 6.5],   // CLEAR
    [-2.0, 1.0, -3.5], // SOFT
    [-1.5, 5.5, 1.5],  // VOCAL
    [4.0, 0.5, 3.5],   // HEADPHONE
    [6.5, -3.0, 4.5],  // CAR
];

const PEAK_HOLD_SEC: f32 = 0.650;
const PEAK_DECAY_PER_SEC: f32 = 0.60;
const AURORA_DECAY_PER_SEC: f32 = 0.42;
const ATTACK_RATE: f32 = 28.0;
const RELEASE_RATE: f32 = 6.8;

/// Integer-snapped `1:1` physical-pixel geometry for the 1992 `Technics SH-GE90` 24-band VFD.
/// Sizes depend strictly on `(total_w, total_h, is_bare)` — invariant to audio content.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdTechnicsGe90Geometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub scale_x0: u32,
    pub scale_w: u32,
    pub grid_x0: u32,
    pub grid_w: u32,
    pub grid_y0: u32,
    pub grid_h: u32,
    pub header_rule_y: u32,
}

impl VfdTechnicsGe90Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);
        let top_strip_h = ((hf * if is_bare { 0.095 } else { 0.175 }).round() as u32)
            .clamp(24, if is_bare { 86 } else { 96 });
        let bot_strip_h = ((hf * if is_bare { 0.075 } else { 0.125 }).round() as u32)
            .clamp(18, if is_bare { 68 } else { 72 });
        let grid_y0 = top_strip_h;
        let grid_h = th.saturating_sub(top_strip_h + bot_strip_h).max(80);
        let header_rule_y = top_strip_h.saturating_sub(4).max(1);
        let pad_x = ((wf * if is_bare { 0.020 } else { 0.018 }).round() as u32).clamp(8, 128);
        let scale_w = ((wf * if is_bare { 0.032 } else { 0.048 }).round() as u32).clamp(28, 108);
        let avail_w = tw.saturating_sub(2 * pad_x + scale_w).max(240);
        let grid_w = ((avail_w / 24) * 24).max(240);
        let scale_x0 = tw.saturating_sub(scale_w + grid_w) / 2;
        let grid_x0 = scale_x0 + scale_w;
        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            top_strip_h,
            bot_strip_h,
            scale_x0,
            scale_w,
            grid_x0,
            grid_w,
            grid_y0,
            grid_h,
            header_rule_y,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdTechnicsGe90Uniform {
    pub canvas: [f32; 4],      // [total_w, total_h, top_strip_h, bot_strip_h]
    pub grid: [f32; 4],        // [grid_x0, grid_w, grid_y0, grid_h]
    pub scale_box: [f32; 4],   // [scale_x0, scale_w, header_rule_y, is_bare_01]
    pub state_a: [f32; 4],     // [spectrum_mode, dsp_mode, eq_on_01, q_narrow_01]
    pub state_b: [f32; 4],     // [dimmer_gain, phosphor_gain, silent_gate, punch]
    pub peq_bands: [f32; 4],   // [low_band_idx, mid_band_idx, high_band_idx, selected_band]
    pub peq_gains_q: [f32; 4], // [low_db, mid_db, high_db, peq_q_val]
    pub pill_boxes: [[f32; 4]; 4],
    pub levels_24: [[f32; 4]; 6],
    pub peaks_24: [[f32; 4]; 6],
    pub trails_24: [[f32; 4]; 6],
}

impl Default for VfdTechnicsGe90Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct InkCacheKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) dsp_mode: u8,
    pub(super) eq_preset: u8,
    pub(super) user_slot: i8,
    pub(super) eq_on: bool,
    pub(super) q_narrow: bool,
    pub(super) jog_freq_mode: bool,
    pub(super) stream_hash: u64,
}

pub(super) fn fnv1a_stream(sr: u32, bits: u8, is_float: bool, now_playing: &[u8]) -> u64 {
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
    for &b in now_playing {
        mix(b);
    }
    h
}

pub(super) fn create_r8_tex(
    device: &wgpu::Device,
    label: &str,
    w: u32,
    h: u32,
) -> (wgpu::Texture, wgpu::TextureView, u64) {
    let (tw, th) = (w.max(1), h.max(1));
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: tw,
            height: th,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::R8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view, (tw as u64) * (th as u64))
}

fn rbj_mag_db(ft: BiquadFilterType, fc_hz: f32, gain_db: f32, q: f32, freq_hz: f32) -> f32 {
    if !gain_db.is_finite() || gain_db.abs() < 1.0e-3 {
        return 0.0;
    }
    let sr = 48_000.0_f64;
    let f0 = (fc_hz as f64).clamp(20.0, 20_000.0);
    let f = (freq_hz as f64).clamp(20.0, 22_000.0);
    let qv = (q as f64).clamp(0.2, 18.0);
    let a = 10.0_f64.powf((gain_db as f64).clamp(-15.0, 15.0) / 40.0);
    let w0 = 2.0 * PI as f64 * f0 / sr;
    let (cw0, alpha) = (w0.cos(), w0.sin() / (2.0 * qv));
    let (b0, b1, b2, a0, a1, a2) = match ft {
        BiquadFilterType::Peaking => (
            1.0 + alpha * a,
            -2.0 * cw0,
            1.0 - alpha * a,
            1.0 + alpha / a,
            -2.0 * cw0,
            1.0 - alpha / a,
        ),
        BiquadFilterType::LowShelf => {
            let t = 2.0 * a.sqrt() * alpha;
            (
                a * ((a + 1.0) - (a - 1.0) * cw0 + t),
                2.0 * a * ((a - 1.0) - (a + 1.0) * cw0),
                a * ((a + 1.0) - (a - 1.0) * cw0 - t),
                (a + 1.0) + (a - 1.0) * cw0 + t,
                -2.0 * ((a - 1.0) + (a + 1.0) * cw0),
                (a + 1.0) + (a - 1.0) * cw0 - t,
            )
        }
        BiquadFilterType::HighShelf => {
            let t = 2.0 * a.sqrt() * alpha;
            (
                a * ((a + 1.0) + (a - 1.0) * cw0 + t),
                -2.0 * a * ((a - 1.0) + (a + 1.0) * cw0),
                a * ((a + 1.0) + (a - 1.0) * cw0 - t),
                (a + 1.0) - (a - 1.0) * cw0 + t,
                2.0 * ((a - 1.0) - (a + 1.0) * cw0),
                (a + 1.0) - (a - 1.0) * cw0 - t,
            )
        }
    };
    let w = 2.0 * PI as f64 * f / sr;
    let (cw, sw, c2w, s2w) = (w.cos(), w.sin(), (2.0 * w).cos(), (2.0 * w).sin());
    let num = (b0 + b1 * cw + b2 * c2w).powi(2) + (-(b1 * sw + b2 * s2w)).powi(2);
    let den = ((a0 + a1 * cw + a2 * c2w).powi(2) + (-(a1 * sw + a2 * s2w)).powi(2)).max(1.0e-18);
    fin0((10.0 * (num / den).max(1.0e-12).log10()) as f32).clamp(-18.0, 18.0)
}

pub(super) fn eval_host_peq_3(state: &DspChainState, band_idx: [u8; 3]) -> [f32; 3] {
    let mut out = [0.0_f32; 3];
    for (slot, &bi) in band_idx.iter().enumerate() {
        let hz = GE90_BANDS_24_HZ[bi.min(23) as usize];
        let mut db = 0.0_f32;
        for b in &state.parametric_eq_l {
            db += rbj_mag_db(b.filter_type, b.freq_hz, b.gain_db, b.q, hz);
        }
        let lf = hz.max(20.0).log2();
        for (i, &g) in state.graphic_eq_db.iter().enumerate() {
            if g.abs() > 1.0e-3 {
                let d = (lf - ISO_GRAPHIC_10_FREQS_HZ[i].log2()).abs();
                db += g * (-d * d * 2.3).exp();
            }
        }
        if state.dbfb_enabled && state.dbfb_gain_db > 0.0 {
            db += rbj_mag_db(BiquadFilterType::LowShelf, 75.0, state.dbfb_gain_db * 0.65, 0.85, hz);
        }
        out[slot] = fin0(db).clamp(-12.0, 12.0);
    }
    out
}

fn sample_band_fallback(spec_512: &[f32; 512], cqt_84: &[f32; 84], fc: f32, bi: usize) -> f32 {
    let ls = 1000.0_f32.ln();
    let f_lo = fc * 0.84;
    let f_hi = (fc * 1.19).min(19_500.0);
    let b0 = (((f_lo.max(20.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).floor() as usize;
    let b1 = (((f_hi / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).ceil() as usize;
    let (mut pk, mut sum, mut n) = (0.0_f32, 0.0_f32, 0usize);
    for v in &spec_512[b0.min(511)..=b1.min(511)] {
        let fv = fin0(*v).max(0.0);
        pk = pk.max(fv);
        sum += fv;
        n += 1;
    }
    let mut cqt_pk = 0.0_f32;
    if fc < 4200.0 {
        let c0 = (((f_lo / 32.703_197).max(1.0).log2() * 12.0).floor() as i32).clamp(0, 83) as usize;
        let c1 = (((f_hi / 32.703_197).max(1.0).log2() * 12.0).ceil() as i32).clamp(c0 as i32, 83) as usize;
        for &c in &cqt_84[c0..=c1] {
            cqt_pk = cqt_pk.max(fin0(c));
        }
    }
    let tilt = 0.94 + (bi as f32 / 23.0) * 0.34;
    ((pk * 0.64 + (sum / n.max(1) as f32) * 0.36).max(cqt_pk * 0.86) * tilt * 1.16).clamp(0.0, 1.0)
}

/// Zero-allocation 24-band Technics SH-GE90 audio ballistics locked strictly to `0.0` in silence.
#[derive(Clone, Copy, Debug)]
pub struct Ge90AudioState {
    pub levels: [f32; GE90_NUM_BANDS],
    pub peaks: [f32; GE90_NUM_BANDS],
    pub aurora_trails: [f32; GE90_NUM_BANDS],
    pub timers: [f32; GE90_NUM_BANDS],
    pub punch: f32,
    pub silent_gate: f32,
    pub bounce_energy: f32,
}

impl Default for Ge90AudioState {
    fn default() -> Self {
        Self {
            levels: [0.0; GE90_NUM_BANDS],
            peaks: [0.0; GE90_NUM_BANDS],
            aurora_trails: [0.0; GE90_NUM_BANDS],
            timers: [0.0; GE90_NUM_BANDS],
            punch: 0.0,
            silent_gate: 0.0,
            bounce_energy: 0.0,
        }
    }
}

impl Ge90AudioState {
    pub fn step_audio(&mut self, snap: &AudioFrameSnapshot, dt_sec: f32) {
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        let has_iso = controller::snapshot_has_iso31(snap);
        let mut pk_pcm = 0.0_f32;
        for i in 0..512 {
            pk_pcm = pk_pcm
                .max(fin0(snap.pcm_lr[i][0]).abs())
                .max(fin0(snap.pcm_lr[i][1]).abs())
                .max(fin0(snap.waveform_512_l[i]).abs())
                .max(fin0(snap.waveform_512_r[i]).abs());
        }
        if controller::is_snapshot_silent(snap) && pk_pcm <= 5.0e-4 {
            let damp = (-dt * 38.0).exp();
            for s in [
                &mut self.levels,
                &mut self.peaks,
                &mut self.aurora_trails,
                &mut self.timers,
            ] {
                controller::damp_slice_f32(s, damp);
            }
            for v in [&mut self.punch, &mut self.silent_gate, &mut self.bounce_energy] {
                *v *= damp;
                if !v.is_finite() || *v < 1.0e-4 {
                    *v = 0.0;
                }
            }
            return;
        }
        let (atk, rel) = (1.0 - (-dt * ATTACK_RATE).exp(), 1.0 - (-dt * RELEASE_RATE).exp());
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        self.punch = punch;
        let mut sum_e = 0.0_f32;
        for (i, &fc) in GE90_BANDS_24_HZ.iter().enumerate() {
            let tgt = if has_iso {
                let rta = controller::sample_iso31_rta01(
                    &snap.iso31_mid,
                    &snap.percussive_energy_31,
                    punch,
                    fc,
                );
                let mut cqt_v = 0.0_f32;
                if fc < 4200.0 {
                    let ci = (((fc / 32.703_197).max(1.0).log2() * 12.0).round() as i32)
                        .clamp(0, 83) as usize;
                    cqt_v = fin0(snap.cqt_84[ci]).clamp(0.0, 1.0);
                }
                let tilt = 0.90 + (i as f32 / 23.0) * 0.14;
                ((rta * 0.84 + cqt_v * 0.24) * tilt).clamp(0.0, 1.0)
            } else {
                sample_band_fallback(&snap.bands_512_mid, &snap.cqt_84, fc, i)
            };
            let nv = (self.levels[i] + (tgt - self.levels[i]) * if tgt >= self.levels[i] { atk } else { rel })
                .clamp(0.0, 1.0);
            self.levels[i] = if nv < 1.0e-4 { 0.0 } else { nv };
            if self.levels[i] >= self.peaks[i] {
                self.peaks[i] = self.levels[i];
                self.timers[i] = PEAK_HOLD_SEC;
            } else if self.timers[i] > 0.0 {
                self.timers[i] = (self.timers[i] - dt).max(0.0);
            } else {
                self.peaks[i] = (self.peaks[i] - PEAK_DECAY_PER_SEC * dt).max(self.levels[i]);
            }
            if self.levels[i] >= self.aurora_trails[i] {
                self.aurora_trails[i] = self.levels[i];
            } else {
                self.aurora_trails[i] =
                    (self.aurora_trails[i] - AURORA_DECAY_PER_SEC * dt).max(self.levels[i]);
            }
            sum_e += self.levels[i];
        }
        self.silent_gate += (1.0 - self.silent_gate) * 0.65;
        self.bounce_energy += ((sum_e / 24.0).clamp(0.0, 1.0) - self.bounce_energy) * 0.28;
    }
}
