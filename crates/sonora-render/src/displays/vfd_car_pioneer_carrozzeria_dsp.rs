use std::f32::consts::TAU;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller;

pub const CARROZZERIA_NUM_BANDS: usize = 15;
pub const CARROZZERIA_LADDER_SEGS: i32 = 14;

/// Exact 2001 Pioneer Carrozzeria FH-P999MDR 15-band JDM spectrum center frequencies (Hz).
pub const BANDS_15_CARROZZERIA_HZ: [f32; CARROZZERIA_NUM_BANDS] = [
    40.0, 63.0, 100.0, 160.0, 250.0, 400.0, 630.0, 1000.0, 1600.0, 2500.0, 4000.0, 6300.0,
    10_000.0, 14_000.0, 18_000.0,
];

pub const CARROZZERIA_HZ_LABELS: [&str; CARROZZERIA_NUM_BANDS] = [
    "40", "63", "100", "160", "250", "400", "630", "1k", "1.6k", "2.5k", "4k", "6.3k", "10k",
    "14k", "18k",
];

pub const CARROZZERIA_THEATER_LABELS: [&str; 3] = [
    "3D STAGE REFLECTION",
    "DUAL-SLOPE PRISM RTA",
    "SFC STUDIO HORIZON",
];

pub const CARROZZERIA_SFC_LABELS: [&str; 5] = ["STUDIO", "JAZZ", "CLUB", "CONCERT", "FLAT"];

/// Deterministic 15-knot SFC acoustic transfer contour curves (dB) matching `CARROZZERIA_SFC_LABELS`.
pub const CARROZZERIA_SFC_CURVES_15_DB: [[f32; CARROZZERIA_NUM_BANDS]; 5] = [
    // 0: STUDIO
    [2.5, 2.0, 1.0, 0.0, -0.5, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 2.0, 1.5, 1.0, 0.5],
    // 1: JAZZ
    [3.5, 4.0, 3.0, 1.5, 0.5, -0.5, 1.0, 2.0, 2.5, 1.5, 1.0, 1.5, 2.0, 1.5, 1.0],
    // 2: CLUB
    [6.0, 5.5, 4.0, 1.5, -1.0, -2.0, -1.5, 0.0, 1.5, 3.0, 4.5, 5.0, 4.5, 3.5, 2.5],
    // 3: CONCERT
    [4.0, 3.5, 2.5, 1.0, 0.0, -0.5, 0.0, 0.5, 1.5, 2.5, 3.5, 4.0, 4.5, 4.0, 3.0],
    // 4: FLAT
    [0.0; CARROZZERIA_NUM_BANDS],
];

const TAU_ATTACK: f32 = 0.0045;
const TAU_DECAY: f32 = 0.145;
const PEAK_HOLD_SEC: f32 = 0.52;
const PEAK_GRAVITY: f32 = 1.85;
const SILENCE_TAU: f32 = 0.026;

/// Deterministic integer-snapped `1:1` physical-pixel layout for the FH-P999MDR panoramic OEL/VFD.
/// Depends strictly on `(total_w, total_h, is_bare)` with zero audio dependence.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CarrozzeriaDisplayGeom {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub dock_clear_y: u32,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub top_rule_y: f32,
    pub bot_rule_y: f32,
    /// `[x, y, w, h]` spanning upper theater pillars and lower mirrored stage floor.
    pub stage_rect: [f32; 4],
    pub l_ladder_rect: [f32; 4],
    pub r_ladder_rect: [f32; 4],
    pub horizon_y: f32,
    pub db_tick_x: f32,
    pub db_tick_w: f32,
    pub ladder_hdr_y: f32,
}

pub type VfdCarPioneerCarrozzeriaGeometry = CarrozzeriaDisplayGeom;

impl CarrozzeriaDisplayGeom {
    pub fn compute(w: u32, h: u32, is_bare: bool) -> Self {
        let tw = w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let dock_clear_y = if is_bare { 76_u32 } else { 0_u32 };
        let avail_h = th.saturating_sub(dock_clear_y).max(120);

        let top_strip_h = ((avail_h as f32 * if is_bare { 0.085 } else { 0.145 }).round() as u32)
            .clamp(20, 88)
            .min(avail_h / 3);
        let bot_strip_h = ((avail_h as f32 * if is_bare { 0.082 } else { 0.125 }).round() as u32)
            .clamp(16, 72)
            .min(avail_h / 3);

        let top_rule_y = (dock_clear_y + top_strip_h) as f32;
        let bot_rule_y = th.saturating_sub(bot_strip_h) as f32;
        let body_h = (bot_rule_y - top_rule_y).max(60.0);
        let pad_v = (body_h * 0.075).round().clamp(4.0, 26.0);
        let stage_top = (top_rule_y + pad_v).round();
        let floor_bot = (bot_rule_y - pad_v).round();
        let stage_total_h = (floor_bot - stage_top).max(60.0);
        let horizon_y = (stage_top + stage_total_h * 0.58).round();

        let left_pad = ((tw as f32 * 0.022).round() as u32).clamp(6, 48);
        let right_pad = left_pad;
        let ladder_w = ((tw as f32 * 0.024).round() as u32).clamp(7, 36);
        let tick_gutter_w = ((tw as f32 * 0.048).round() as u32).clamp(18, 68);
        let gap_mid = ((tw as f32 * 0.012).round() as u32).clamp(4, 24);

        let used_side = left_pad + ladder_w + tick_gutter_w + gap_mid + ladder_w + right_pad;
        let stage_avail_w = tw.saturating_sub(used_side).max(150);
        let stage_w = ((stage_avail_w / CARROZZERIA_NUM_BANDS as u32)
            * CARROZZERIA_NUM_BANDS as u32)
            .max(150);
        let slack = stage_avail_w.saturating_sub(stage_w);
        let stage_x = (left_pad + ladder_w + tick_gutter_w + slack / 2) as f32;
        let ladder_h = (horizon_y - stage_top).max(32.0);
        let r_ladder_x = (tw.saturating_sub(right_pad + ladder_w)) as f32;

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            dock_clear_y,
            top_strip_h,
            bot_strip_h,
            top_rule_y,
            bot_rule_y,
            stage_rect: [stage_x, stage_top, stage_w as f32, stage_total_h],
            l_ladder_rect: [left_pad as f32, stage_top, ladder_w as f32, ladder_h],
            r_ladder_rect: [r_ladder_x, stage_top, ladder_w as f32, ladder_h],
            horizon_y,
            db_tick_x: stage_x - 4.0,
            db_tick_w: (tick_gutter_w as f32 - 6.0).max(12.0),
            ladder_hdr_y: (horizon_y + (floor_bot - horizon_y) * 0.28).round(),
        }
    }
}

/// 16-byte-aligned uniform buffer for `vfd_car_pioneer_carrozzeria.wgsl` (`432` bytes).
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct CarrozzeriaFhp999VfdUniform {
    pub canvas: [f32; 4],           // [tw, th, top_rule_y, bot_rule_y]
    pub stage_rect: [f32; 4],       // [x, y, w, h]
    pub l_ladder_rect: [f32; 4],    // [x, y, w, h]
    pub r_ladder_rect: [f32; 4],    // [x, y, w, h]
    pub horiz_and_optics: [f32; 4], // [horizon_y, oel_dimmer, signal_gate, dock_clear_y]
    pub panel_state: [f32; 4],      // [theater_mode, sfc_mode, vu_l, vu_r]
    pub dynamics: [f32; 4],         // [punch, phase_t, auto_eq_01, att_01]
    pub levels_mid_16: [[f32; 4]; 4],
    pub levels_l_16: [[f32; 4]; 4],
    pub levels_r_16: [[f32; 4]; 4],
    pub peaks_16: [[f32; 4]; 4],
    pub sfc_16: [[f32; 4]; 4],
}

impl Default for CarrozzeriaFhp999VfdUniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct InkCacheKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) theater_mode: u8,
    pub(super) sfc_mode: u8,
    pub(super) auto_eq_on: bool,
    pub(super) mdlp_rec: bool,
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

pub(super) fn pack_15(v: &[f32; CARROZZERIA_NUM_BANDS]) -> [[f32; 4]; 4] {
    [
        [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
        [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
        [fin0(v[8]), fin0(v[9]), fin0(v[10]), fin0(v[11])],
        [fin0(v[12]), fin0(v[13]), fin0(v[14]), 0.0],
    ]
}

fn sample_band_fallback(spec_512: &[f32; 512], cqt_84: &[f32; 84], fc: f32, bi: usize) -> f32 {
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
    let tilt = 1.0 + (bi as f32 / CARROZZERIA_NUM_BANDS as f32) * 0.44;
    ((pk * 0.64 + (sum / n.max(1) as f32) * 0.36).max(cqt_pk * 0.88) * tilt * 1.18).clamp(0.0, 1.0)
}

/// Zero-allocation 15-band stereo OEL/VFD ballistics & strict silence gate for `car-pioneer-carrozzeria`.
#[derive(Clone, Copy, Debug)]
pub struct CarrozzeriaAudioState {
    pub levels_mid: [f32; CARROZZERIA_NUM_BANDS],
    pub levels_l: [f32; CARROZZERIA_NUM_BANDS],
    pub levels_r: [f32; CARROZZERIA_NUM_BANDS],
    pub peaks: [f32; CARROZZERIA_NUM_BANDS],
    peak_timers: [f32; CARROZZERIA_NUM_BANDS],
    peak_vel: [f32; CARROZZERIA_NUM_BANDS],
    pub vu_l: f32,
    pub vu_r: f32,
    pub punch: f32,
    silence_sec: f32,
    pub signal_gate: f32,
    pub bounce_energy: f32,
    pub phase_t: f32,
}

impl Default for CarrozzeriaAudioState {
    fn default() -> Self {
        Self {
            levels_mid: [0.0; CARROZZERIA_NUM_BANDS],
            levels_l: [0.0; CARROZZERIA_NUM_BANDS],
            levels_r: [0.0; CARROZZERIA_NUM_BANDS],
            peaks: [0.0; CARROZZERIA_NUM_BANDS],
            peak_timers: [0.0; CARROZZERIA_NUM_BANDS],
            peak_vel: [0.0; CARROZZERIA_NUM_BANDS],
            vu_l: 0.0,
            vu_r: 0.0,
            punch: 0.0,
            silence_sec: 0.0,
            signal_gate: 0.0,
            bounce_energy: 0.0,
            phase_t: 0.0,
        }
    }
}

impl CarrozzeriaAudioState {
    pub fn reset(&mut self) {
        *self = Self::default();
    }

    pub fn step_audio(&mut self, snap: &AudioFrameSnapshot, dt_sec: f32, pwr_off: bool) {
        if pwr_off {
            self.reset();
            return;
        }
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        let mut pk_l = 0.0_f32;
        let mut pk_r = 0.0_f32;
        for i in 0..512 {
            pk_l = pk_l
                .max(fin0(snap.pcm_lr[i][0]).abs())
                .max(fin0(snap.waveform_512_l[i]).abs());
            pk_r = pk_r
                .max(fin0(snap.pcm_lr[i][1]).abs())
                .max(fin0(snap.waveform_512_r[i]).abs());
        }
        let pk_pcm = pk_l.max(pk_r);
        let silent = controller::is_snapshot_silent(snap) && pk_pcm <= 5.0e-4;
        if silent {
            self.silence_sec += dt;
            let damp = (-dt / SILENCE_TAU).exp();
            let snap_slice = |vals: &mut [f32]| {
                for v in vals.iter_mut() {
                    *v *= damp;
                    if !v.is_finite() || v.abs() < 1.0e-5 {
                        *v = 0.0;
                    }
                }
            };
            snap_slice(&mut self.levels_mid);
            snap_slice(&mut self.levels_l);
            snap_slice(&mut self.levels_r);
            snap_slice(&mut self.peaks);
            snap_slice(&mut self.peak_timers);
            snap_slice(&mut self.peak_vel);
            for v in [&mut self.vu_l, &mut self.vu_r, &mut self.punch, &mut self.bounce_energy] {
                *v *= damp;
                if !v.is_finite() || *v < 1.0e-5 {
                    *v = 0.0;
                }
            }
            let mut max_e = self.vu_l.max(self.vu_r);
            for i in 0..CARROZZERIA_NUM_BANDS {
                max_e = max_e
                    .max(self.levels_mid[i])
                    .max(self.levels_l[i])
                    .max(self.levels_r[i])
                    .max(self.peaks[i]);
            }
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
        self.phase_t = (self.phase_t + dt * 2.2).rem_euclid(TAU);
        let has_iso = controller::snapshot_has_iso31(snap);
        let atk = 1.0 - (-dt / TAU_ATTACK).exp();
        let rel = 1.0 - (-dt / TAU_DECAY).exp();
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        self.punch = punch;

        let mut sum_e = 0.0_f32;
        for (i, &fc) in BANDS_15_CARROZZERIA_HZ.iter().enumerate() {
            let tilt = 0.96 + (i as f32 / (CARROZZERIA_NUM_BANDS - 1) as f32) * 0.30;
            let (raw_m, raw_l, raw_r) = if has_iso {
                let m = controller::sample_iso31_rta01(&snap.iso31_mid, &snap.percussive_energy_31, punch, fc);
                let l = controller::sample_iso31_rta01(&snap.iso31_l, &snap.percussive_energy_31, punch, fc);
                let r = controller::sample_iso31_rta01(&snap.iso31_r, &snap.percussive_energy_31, punch, fc);
                let mut cqt_v = 0.0_f32;
                if fc < 4200.0 {
                    let ci = (((fc / 32.703_197).max(1.0).log2() * 12.0).round() as i32).clamp(0, 83) as usize;
                    cqt_v = fin0(snap.cqt_84[ci]).clamp(0.0, 1.0);
                }
                (
                    ((m * 0.86 + cqt_v * 0.22) * tilt).clamp(0.0, 0.96),
                    ((l * 0.88 + cqt_v * 0.20) * tilt).clamp(0.0, 0.96),
                    ((r * 0.88 + cqt_v * 0.20) * tilt).clamp(0.0, 0.96),
                )
            } else {
                let m = sample_band_fallback(&snap.bands_512_mid, &snap.cqt_84, fc, i);
                let l = sample_band_fallback(&snap.bands_512_l, &snap.cqt_84, fc, i);
                let r = sample_band_fallback(&snap.bands_512_r, &snap.cqt_84, fc, i);
                (m.clamp(0.0, 0.96), l.clamp(0.0, 0.96), r.clamp(0.0, 0.96))
            };
            let step = |cur: f32, tgt: f32| {
                let nv = (cur + (tgt - cur) * if tgt >= cur { atk } else { rel }).clamp(0.0, 0.96);
                if nv < 1.0e-5 { 0.0 } else { nv }
            };
            self.levels_mid[i] = step(self.levels_mid[i], raw_m);
            self.levels_l[i] = step(self.levels_l[i], raw_l);
            self.levels_r[i] = step(self.levels_r[i], raw_r);

            let crest = self.levels_mid[i].max(0.5 * (self.levels_l[i] + self.levels_r[i]));
            if crest >= self.peaks[i] {
                self.peaks[i] = crest;
                self.peak_timers[i] = PEAK_HOLD_SEC;
                self.peak_vel[i] = 0.0;
            } else if self.peak_timers[i] > 0.0 {
                self.peak_timers[i] = (self.peak_timers[i] - dt).max(0.0);
            } else {
                self.peak_vel[i] = (self.peak_vel[i] + PEAK_GRAVITY * dt).min(2.2);
                self.peaks[i] = (self.peaks[i] - self.peak_vel[i] * dt).max(crest);
            }
            sum_e += self.levels_mid[i];
        }

        let vu_tgt_l = (pk_l * 1.12).max(fin0(snap.rms_l) * 1.55).clamp(0.0, 1.0);
        let vu_tgt_r = (pk_r * 1.12).max(fin0(snap.rms_r) * 1.55).clamp(0.0, 1.0);
        self.vu_l = (self.vu_l + (vu_tgt_l - self.vu_l) * if vu_tgt_l >= self.vu_l { atk } else { rel }).clamp(0.0, 1.0);
        self.vu_r = (self.vu_r + (vu_tgt_r - self.vu_r) * if vu_tgt_r >= self.vu_r { atk } else { rel }).clamp(0.0, 1.0);

        let avg = (sum_e / CARROZZERIA_NUM_BANDS as f32).clamp(0.0, 1.0);
        self.bounce_energy += (avg - self.bounce_energy) * 0.28;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn carrozzeria_bands_uniform_and_geometry_clamps() {
        assert_eq!(BANDS_15_CARROZZERIA_HZ.len(), 15);
        assert_eq!(CARROZZERIA_HZ_LABELS.len(), 15);
        assert_eq!(std::mem::size_of::<CarrozzeriaFhp999VfdUniform>() % 16, 0);
        let g = CarrozzeriaDisplayGeom::compute(160, 80, false);
        assert_eq!((g.total_w, g.total_h), (320, 200));
        assert_eq!(g.stage_rect[2] as u32 % 15, 0);
        let g_bare = CarrozzeriaDisplayGeom::compute(1920, 1080, true);
        assert_eq!(g_bare.dock_clear_y, 76);
        assert!(g_bare.horizon_y > g_bare.stage_rect[1] && g_bare.horizon_y < g_bare.stage_rect[1] + g_bare.stage_rect[3]);
    }

    #[test]
    fn carrozzeria_audio_state_resets_and_gates_to_exact_zero() {
        let mut st = CarrozzeriaAudioState::default();
        assert_eq!(st.signal_gate, 0.0);
        let mut live = AudioFrameSnapshot::default();
        for b in 0..18 {
            live.iso31_mid[b] = 0.80;
            live.iso31_l[b] = 0.84;
            live.iso31_r[b] = 0.72;
        }
        live.transient_punch = 0.70;
        for _ in 0..14 {
            st.step_audio(&live, 1.0 / 60.0, false);
        }
        assert_eq!(st.signal_gate, 1.0);
        assert!(st.levels_mid[0] > 0.30);

        let silent = AudioFrameSnapshot::default();
        for _ in 0..44 {
            st.step_audio(&silent, 1.0 / 60.0, false);
        }
        assert_eq!(st.signal_gate, 0.0);
        assert_eq!(st.levels_mid, [0.0; 15]);
        assert_eq!(st.peaks, [0.0; 15]);
        assert_eq!(st.vu_l, 0.0);
        assert_eq!(st.vu_r, 0.0);

        st.step_audio(&live, 1.0 / 60.0, false);
        st.reset();
        assert_eq!(st.signal_gate, 0.0);
        assert_eq!(st.bounce_energy, 0.0);
    }
}
