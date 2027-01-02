use std::f32::consts::TAU;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller;

pub const P8600_RTA_BANDS: usize = 16;
pub const P8600_EQ_BANDS: usize = 13;

/// Authentic Pioneer Premier DEH-P8600MP 16-band OEL RTA center frequencies (Hz).
pub const BANDS_16_P8600_RTA_HZ: [f32; P8600_RTA_BANDS] = [
    31.5, 48.0, 72.0, 110.0, 165.0, 250.0, 380.0, 580.0, 880.0, 1320.0, 2000.0, 3050.0, 4600.0,
    7000.0, 10_600.0, 16_000.0,
];

pub const P8600_16_HZ_LABELS: [&str; P8600_RTA_BANDS] = [
    "31.5", "48", "72", "110", "165", "250", "380", "580", "880", "1.3k", "2k", "3.1k", "4.6k",
    "7k", "10.6k", "16k",
];

/// Authentic 2004 DEH-P8600MP 13-band Auto-EQ / Easy-EQ center frequencies (Hz).
pub const BANDS_13_P8600_EQ_HZ: [f32; P8600_EQ_BANDS] = [
    50.0, 80.0, 125.0, 200.0, 315.0, 500.0, 800.0, 1250.0, 2000.0, 3150.0, 5000.0, 8000.0,
    12_500.0,
];

pub const P8600_13_HZ_LABELS: [&str; P8600_EQ_BANDS] = [
    "50", "80", "125", "200", "315", "500", "800", "1.25k", "2k", "3.15k", "5k", "8k", "12.5k",
];

pub const P8600_OEL_MODE_LABELS: [&str; 3] = [
    "3D HORIZON + 16-BAND RTA",
    "13-BAND AUTO-EQ + DOT MATRIX",
    "DUAL ANALOG VU + RTA BRIDGE",
];

pub const P8600_EASY_EQ_LABELS: [&str; 5] = [
    "SUPER BASS",
    "POWERFUL",
    "NATURAL",
    "VOCAL",
    "FLAT",
];

pub const P8600_EASY_EQ_HUD_TAGS: [&str; 5] = ["S.BASS", "POWERFUL", "NATURAL", "VOCAL", "FLAT"];

/// Deterministic 13-band Pioneer Easy-EQ target curves (dB) matching `P8600_EASY_EQ_LABELS`.
pub const P8600_EASY_EQ_CURVES_13_DB: [[f32; P8600_EQ_BANDS]; 5] = [
    // 0: SUPER BASS
    [6.0, 5.5, 4.0, 1.5, 0.0, -0.5, 0.0, 0.5, 1.0, 1.5, 2.0, 2.0, 1.5],
    // 1: POWERFUL
    [5.0, 4.5, 3.0, 1.0, -1.0, -1.5, -0.5, 1.0, 2.5, 3.5, 4.5, 4.5, 4.0],
    // 2: NATURAL
    [2.5, 2.0, 1.0, 0.0, -0.5, 0.0, 0.5, 1.0, 1.5, 1.5, 1.0, 1.0, 0.5],
    // 3: VOCAL
    [-2.0, -1.5, -0.5, 1.0, 2.5, 3.5, 4.0, 4.0, 3.0, 1.5, 0.0, -1.0, -1.5],
    // 4: FLAT
    [0.0; P8600_EQ_BANDS],
];

const TAU_ATTACK: f32 = 0.004;
const TAU_DECAY: f32 = 0.140;
const PEAK_HOLD_SEC: f32 = 0.55;
const PEAK_GRAVITY: f32 = 1.85;
const SILENCE_TAU: f32 = 0.025;

/// Deterministic integer-snapped `1:1` physical-pixel layout for the DEH-P8600MP Color-OEL screen.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct P8600DisplayGeom {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub dock_clear_y: u32,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub top_rule_y: f32,
    pub bot_rule_y: f32,
    pub plot_rect: [f32; 4],
    pub center_bar_rect: [f32; 4],
    pub vu_l_rect: [f32; 4],
    pub vu_r_rect: [f32; 4],
    pub bridge_rect: [f32; 4],
    pub horizon_y: f32,
}

impl P8600DisplayGeom {
    pub fn compute(w: u32, h: u32, is_bare: bool) -> Self {
        let tw = w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let dock_clear_y = if is_bare { 76_u32 } else { 0_u32 };
        let avail_h = th.saturating_sub(dock_clear_y).max(120);

        let top_strip_h = ((avail_h as f32 * if is_bare { 0.085 } else { 0.145 }).round() as u32)
            .clamp(18, 72)
            .min(avail_h / 3);
        let bot_strip_h = ((avail_h as f32 * if is_bare { 0.082 } else { 0.130 }).round() as u32)
            .clamp(16, 62)
            .min(avail_h / 3);

        let top_rule_y = (dock_clear_y + top_strip_h) as f32;
        let bot_rule_y = th.saturating_sub(bot_strip_h) as f32;
        let body_h = (bot_rule_y - top_rule_y).max(60.0);

        let pad_x = ((tw as f32 * 0.024).round() as u32).clamp(8, 44) as f32;
        let pad_v = (body_h * 0.065).round().clamp(4.0, 22.0);
        let plot_y = (top_rule_y + pad_v).round();
        let plot_h = (bot_rule_y - pad_v - plot_y).max(48.0);
        let plot_w = (tw as f32 - 2.0 * pad_x).max(208.0).floor();
        let horizon_y = (plot_y + plot_h * 0.44).round();

        let bar_h = (plot_h * 0.14).round().clamp(8.0, 44.0);
        let center_bar_rect = [pad_x, (plot_y + plot_h - bar_h).round(), plot_w, bar_h];

        let vu_w = (plot_w * 0.27).round().clamp(72.0, plot_w * 0.34);
        let vu_gap = (plot_w * 0.028).round().clamp(8.0, 32.0);
        let vu_l_rect = [pad_x, plot_y, vu_w, plot_h];
        let vu_r_rect = [(pad_x + plot_w - vu_w).round(), plot_y, vu_w, plot_h];
        let bridge_x = (pad_x + vu_w + vu_gap).round();
        let bridge_w = (plot_w - 2.0 * (vu_w + vu_gap)).max(80.0);
        let bridge_rect = [bridge_x, plot_y, bridge_w, plot_h];

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            dock_clear_y,
            top_strip_h,
            bot_strip_h,
            top_rule_y,
            bot_rule_y,
            plot_rect: [pad_x, plot_y, plot_w, plot_h],
            center_bar_rect,
            vu_l_rect,
            vu_r_rect,
            bridge_rect,
            horizon_y,
        }
    }
}

/// 16-byte-aligned uniform buffer for `oel_pioneer_p8600.wgsl` (`496` bytes).
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct OelPioneerP8600Uniform {
    pub canvas: [f32; 4],           // [tw, th, top_rule_y, bot_rule_y]
    pub plot_rect: [f32; 4],        // [x, y, w, h]
    pub center_bar_rect: [f32; 4],  // [x, y, w, h]
    pub vu_l_rect: [f32; 4],        // [x, y, w, h]
    pub vu_r_rect: [f32; 4],        // [x, y, w, h]
    pub bridge_rect: [f32; 4],      // [x, y, w, h]
    pub horiz_and_optics: [f32; 4], // [horizon_y, oel_brightness, signal_gate, dock_clear_y]
    pub panel_state: [f32; 4],      // [oel_mode, easy_eq, vu_l, vu_r]
    pub stereo_ribbons: [f32; 4],   // [bar_l, bar_r, ribbon_cqt, ribbon_wave]
    pub dynamics: [f32; 4],         // [punch, phase_t, bbe_on, auto_eq_on]
    pub levels_16: [[f32; 4]; 4],
    pub peaks_16: [[f32; 4]; 4],
    pub levels_13: [[f32; 4]; 4],
    pub peaks_13: [[f32; 4]; 4],
    pub eq_curve_13: [[f32; 4]; 4],
}

impl Default for OelPioneerP8600Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct InkCacheKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) oel_mode: u8,
    pub(super) easy_eq: u8,
    pub(super) bbe_on: bool,
    pub(super) auto_eq_on: bool,
    pub(super) att_on: bool,
    pub(super) pwr_off: bool,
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

pub(super) fn pack_16(v: &[f32; P8600_RTA_BANDS]) -> [[f32; 4]; 4] {
    [
        [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
        [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
        [fin0(v[8]), fin0(v[9]), fin0(v[10]), fin0(v[11])],
        [fin0(v[12]), fin0(v[13]), fin0(v[14]), fin0(v[15])],
    ]
}

pub(super) fn pack_13(v: &[f32; P8600_EQ_BANDS]) -> [[f32; 4]; 4] {
    [
        [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
        [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
        [fin0(v[8]), fin0(v[9]), fin0(v[10]), fin0(v[11])],
        [fin0(v[12]), 0.0, 0.0, 0.0],
    ]
}

fn sample_band_fallback(spec_512: &[f32; 512], cqt_84: &[f32; 84], fc: f32, bi: usize, n_bands: usize) -> f32 {
    let ls = 1000.0_f32.ln();
    let f_lo = (fc * 0.78).max(20.0);
    let f_hi = (fc * 1.28).min(19_500.0);
    let b0 = (((f_lo / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).floor() as usize;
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
    let tilt = 1.0 + (bi as f32 / n_bands.max(1) as f32) * 0.42;
    ((pk * 0.64 + (sum / n.max(1) as f32) * 0.36).max(cqt_pk * 0.88) * tilt * 1.18).clamp(0.0, 1.0)
}

fn step_bank<const N: usize>(
    freqs: &[f32; N],
    levels: &mut [f32; N],
    peaks: &mut [f32; N],
    timers: &mut [f32; N],
    vels: &mut [f32; N],
    snap: &AudioFrameSnapshot,
    has_iso: bool,
    punch: f32,
    atk: f32,
    rel: f32,
    dt: f32,
) -> f32 {
    let mut sum_e = 0.0_f32;
    for (i, &fc) in freqs.iter().enumerate() {
        let tilt = 0.96 + (i as f32 / (N.saturating_sub(1).max(1)) as f32) * 0.30;
        let raw = if has_iso {
            let m = controller::sample_iso31_rta01(&snap.iso31_mid, &snap.percussive_energy_31, punch, fc);
            let mut cqt_v = 0.0_f32;
            if fc < 4200.0 {
                let ci = (((fc / 32.703_197).max(1.0).log2() * 12.0).round() as i32).clamp(0, 83) as usize;
                cqt_v = fin0(snap.cqt_84[ci]).clamp(0.0, 1.0);
            }
            ((m * 0.86 + cqt_v * 0.22) * tilt).clamp(0.0, 0.96)
        } else {
            sample_band_fallback(&snap.bands_512_mid, &snap.cqt_84, fc, i, N).clamp(0.0, 0.96)
        };
        let cur = levels[i];
        let nv = (cur + (raw - cur) * if raw >= cur { atk } else { rel }).clamp(0.0, 0.96);
        levels[i] = if nv < 1.0e-5 { 0.0 } else { nv };
        if levels[i] >= peaks[i] {
            peaks[i] = levels[i];
            timers[i] = PEAK_HOLD_SEC;
            vels[i] = 0.0;
        } else if timers[i] > 0.0 {
            timers[i] = (timers[i] - dt).max(0.0);
        } else {
            vels[i] = (vels[i] + PEAK_GRAVITY * dt).min(2.2);
            peaks[i] = (peaks[i] - vels[i] * dt).max(levels[i]);
        }
        sum_e += levels[i];
    }
    sum_e / N.max(1) as f32
}

/// Zero-allocation dual-bank (`16-band RTA` + `13-band Auto-EQ`) OEL ballistics & strict silence gate.
#[derive(Clone, Copy, Debug)]
pub struct P8600AudioState {
    pub levels_16: [f32; P8600_RTA_BANDS],
    pub peaks_16: [f32; P8600_RTA_BANDS],
    timers_16: [f32; P8600_RTA_BANDS],
    vels_16: [f32; P8600_RTA_BANDS],
    pub levels_13: [f32; P8600_EQ_BANDS],
    pub peaks_13: [f32; P8600_EQ_BANDS],
    timers_13: [f32; P8600_EQ_BANDS],
    vels_13: [f32; P8600_EQ_BANDS],
    pub vu_l: f32,
    pub vu_r: f32,
    pub bar_l: f32,
    pub bar_r: f32,
    pub ribbon_cqt: f32,
    pub ribbon_wave: f32,
    pub punch: f32,
    silence_sec: f32,
    pub signal_gate: f32,
    pub bounce_energy: f32,
    pub phase_t: f32,
}

impl Default for P8600AudioState {
    fn default() -> Self {
        Self {
            levels_16: [0.0; P8600_RTA_BANDS],
            peaks_16: [0.0; P8600_RTA_BANDS],
            timers_16: [0.0; P8600_RTA_BANDS],
            vels_16: [0.0; P8600_RTA_BANDS],
            levels_13: [0.0; P8600_EQ_BANDS],
            peaks_13: [0.0; P8600_EQ_BANDS],
            timers_13: [0.0; P8600_EQ_BANDS],
            vels_13: [0.0; P8600_EQ_BANDS],
            vu_l: 0.0,
            vu_r: 0.0,
            bar_l: 0.0,
            bar_r: 0.0,
            ribbon_cqt: 0.0,
            ribbon_wave: 0.0,
            punch: 0.0,
            silence_sec: 0.0,
            signal_gate: 0.0,
            bounce_energy: 0.0,
            phase_t: 0.0,
        }
    }
}

impl P8600AudioState {
    pub fn reset(&mut self) {
        *self = Self::default();
    }

    pub fn step_audio(&mut self, snap: &AudioFrameSnapshot, dt_sec: f32, pwr_off: bool) {
        if pwr_off {
            self.reset();
            return;
        }
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        let (mut pk_l, mut pk_r) = (0.0_f32, 0.0_f32);
        for i in 0..512 {
            pk_l = pk_l.max(fin0(snap.pcm_lr[i][0]).abs()).max(fin0(snap.waveform_512_l[i]).abs());
            pk_r = pk_r.max(fin0(snap.pcm_lr[i][1]).abs()).max(fin0(snap.waveform_512_r[i]).abs());
        }
        let silent = controller::is_snapshot_silent(snap) && pk_l.max(pk_r) <= 5.0e-4;
        if silent {
            self.silence_sec += dt;
            let damp = (-dt / SILENCE_TAU).exp();
            let decay = |s: &mut [f32]| {
                for v in s.iter_mut() {
                    *v *= damp;
                    if !v.is_finite() || v.abs() < 1.0e-5 { *v = 0.0; }
                }
            };
            decay(&mut self.levels_16); decay(&mut self.peaks_16);
            decay(&mut self.timers_16); decay(&mut self.vels_16);
            decay(&mut self.levels_13); decay(&mut self.peaks_13);
            decay(&mut self.timers_13); decay(&mut self.vels_13);
            for v in [
                &mut self.vu_l, &mut self.vu_r, &mut self.bar_l, &mut self.bar_r,
                &mut self.ribbon_cqt, &mut self.ribbon_wave, &mut self.punch, &mut self.bounce_energy,
            ] {
                *v *= damp;
                if !v.is_finite() || v.abs() < 1.0e-5 { *v = 0.0; }
            }
            let mut max_e = self.vu_l.max(self.vu_r).max(self.bar_l.max(self.bar_r));
            for i in 0..P8600_RTA_BANDS { max_e = max_e.max(self.levels_16[i]).max(self.peaks_16[i]); }
            for i in 0..P8600_EQ_BANDS { max_e = max_e.max(self.levels_13[i]).max(self.peaks_13[i]); }
            self.signal_gate = if max_e < 1.0e-5 {
                0.0
            } else {
                let g = (max_e * 3.0).clamp(0.0, 1.0) * (-self.silence_sec / 0.05).exp();
                if g < 1.0e-5 { 0.0 } else { g }
            };
            return;
        }

        self.silence_sec = 0.0;
        self.signal_gate = 1.0;
        self.phase_t = (self.phase_t + dt * 2.4).rem_euclid(TAU);
        let has_iso = controller::snapshot_has_iso31(snap);
        let atk = 1.0 - (-dt / TAU_ATTACK).exp();
        let rel = 1.0 - (-dt / TAU_DECAY).exp();
        let vu_rel = 1.0 - (-dt / 0.240).exp();
        let bar_rel = 1.0 - (-dt / 0.095).exp();
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        self.punch = punch;

        let avg16 = step_bank(
            &BANDS_16_P8600_RTA_HZ, &mut self.levels_16, &mut self.peaks_16,
            &mut self.timers_16, &mut self.vels_16, snap, has_iso, punch, atk, rel, dt,
        );
        let avg13 = step_bank(
            &BANDS_13_P8600_EQ_HZ, &mut self.levels_13, &mut self.peaks_13,
            &mut self.timers_13, &mut self.vels_13, snap, has_iso, punch, atk, rel, dt,
        );

        let tgt_l = (pk_l * 1.15).max(fin0(snap.rms_l) * 1.60).clamp(0.0, 1.0);
        let tgt_r = (pk_r * 1.15).max(fin0(snap.rms_r) * 1.60).clamp(0.0, 1.0);
        self.vu_l = (self.vu_l + (tgt_l - self.vu_l) * if tgt_l >= self.vu_l { atk } else { vu_rel }).clamp(0.0, 1.0);
        self.vu_r = (self.vu_r + (tgt_r - self.vu_r) * if tgt_r >= self.vu_r { atk } else { vu_rel }).clamp(0.0, 1.0);
        self.bar_l = (self.bar_l + (tgt_l - self.bar_l) * if tgt_l >= self.bar_l { atk } else { bar_rel }).clamp(0.0, 1.0);
        self.bar_r = (self.bar_r + (tgt_r - self.bar_r) * if tgt_r >= self.bar_r { atk } else { bar_rel }).clamp(0.0, 1.0);

        let cqt_sum: f32 = snap.cqt_84.iter().map(|&x| fin0(x).clamp(0.0, 1.0)).sum::<f32>() / 84.0;
        self.ribbon_cqt += (cqt_sum - self.ribbon_cqt) * 0.35;
        self.ribbon_wave += (pk_l.max(pk_r) - self.ribbon_wave) * 0.35;
        let avg = (0.5 * (avg16 + avg13)).clamp(0.0, 1.0);
        self.bounce_energy += (avg - self.bounce_energy) * 0.28;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn p8600_bands_uniform_and_geometry_clamps() {
        assert_eq!(BANDS_16_P8600_RTA_HZ.len(), 16);
        assert_eq!(BANDS_13_P8600_EQ_HZ.len(), 13);
        assert_eq!(P8600_16_HZ_LABELS.len(), 16);
        assert_eq!(P8600_13_HZ_LABELS.len(), 13);
        assert_eq!(std::mem::size_of::<OelPioneerP8600Uniform>() % 16, 0);
        let g = P8600DisplayGeom::compute(160, 80, false);
        assert_eq!((g.total_w, g.total_h), (320, 200));
        let gb = P8600DisplayGeom::compute(1920, 1080, true);
        assert_eq!(gb.dock_clear_y, 76);
        assert!(gb.horizon_y > gb.plot_rect[1] && gb.horizon_y < gb.plot_rect[1] + gb.plot_rect[3]);
        assert!(gb.bridge_rect[0] > gb.vu_l_rect[0] + gb.vu_l_rect[2]);
        assert!(gb.vu_r_rect[0] > gb.bridge_rect[0] + gb.bridge_rect[2]);
    }

    #[test]
    fn p8600_audio_state_resets_and_gates_to_exact_zero() {
        let mut st = P8600AudioState::default();
        assert_eq!(st.signal_gate, 0.0);
        let mut live = AudioFrameSnapshot::default();
        for b in 0..24 {
            live.iso31_mid[b] = 0.80;
            live.iso31_l[b] = 0.84;
            live.iso31_r[b] = 0.72;
        }
        live.transient_punch = 0.65;
        live.rms_l = 0.55;
        live.rms_r = 0.48;
        for _ in 0..14 {
            st.step_audio(&live, 1.0 / 60.0, false);
        }
        assert_eq!(st.signal_gate, 1.0);
        assert!(st.levels_16[0] > 0.30 && st.levels_13[0] > 0.30 && st.vu_l > 0.30);

        let silent = AudioFrameSnapshot::default();
        for _ in 0..60 {
            st.step_audio(&silent, 1.0 / 60.0, false);
        }
        assert_eq!(st.signal_gate, 0.0);
        assert_eq!(st.levels_16, [0.0; 16]);
        assert_eq!(st.levels_13, [0.0; 13]);
        assert_eq!(st.vu_l, 0.0);
        assert_eq!(st.vu_r, 0.0);

        st.step_audio(&live, 1.0 / 60.0, false);
        st.reset();
        assert_eq!(st.signal_gate, 0.0);
        assert_eq!(st.bounce_energy, 0.0);
    }
}
