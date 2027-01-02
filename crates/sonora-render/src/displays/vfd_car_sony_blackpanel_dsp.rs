use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller;

pub const M600_BANDS: usize = 13;

/// Authentic 2000 Sony CDX-M600 Active Black Panel 13-band FL center frequencies (Hz).
pub const BANDS_13_M600_HZ: [f32; M600_BANDS] = [
    40.0, 63.0, 100.0, 160.0, 250.0, 400.0, 630.0, 1000.0, 1600.0, 2500.0, 4000.0, 8000.0,
    16_000.0,
];

pub const M600_13_HZ_LABELS: [&str; M600_BANDS] = [
    "40", "63", "100", "160", "250", "400", "630", "1k", "1.6k", "2.5k", "4k", "8k", "16k",
];

pub const M600_ABP_PATTERN_LABELS: [&str; 3] = [
    "3D ISOMETRIC FL & DSO",
    "ABP CLASSIC & MOTION",
    "D-BASS CONTOUR MATRIX",
];

pub const M600_DBASS_HUD_TAGS: [&str; 4] = ["D-BASS OFF", "D-BASS 1", "D-BASS 2", "D-BASS 3"];
pub const M600_DSO_HUD_TAGS: [&str; 4] = ["DSO OFF", "DSO 1", "DSO 2", "DSO 3"];

const M600_DBASS_WEIGHTS_13: [f32; M600_BANDS] = [
    0.82, 1.00, 0.84, 0.46, 0.18, 0.05, 0.00, -0.04, 0.00, 0.04, 0.08, 0.10, 0.08,
];

const TAU_ATTACK: f32 = 0.0042;
const TAU_DECAY: f32 = 0.145;
const PEAK_HOLD_SEC: f32 = 0.54;
const PEAK_GRAVITY: f32 = 1.90;
const SILENCE_TAU: f32 = 0.025;

/// Computes Sony `D-BASS Auto Level Adjust` contour across the 13 CDX-M600 bands.
/// Automatically tapers boost slightly at high master RMS to emulate real D-BASS protection.
pub fn compute_dbass_curve_13(dbass_level: u8, master_rms: f32) -> [f32; M600_BANDS] {
    let lv = dbass_level.min(3);
    if lv == 0 {
        return [0.0; M600_BANDS];
    }
    let peak = [0.0_f32, 0.35, 0.65, 0.94][lv as usize];
    let rms = fin0(master_rms).clamp(0.0, 1.0);
    let auto_taper = 1.0 - 0.34 * ((rms - 0.35) / 0.55).clamp(0.0, 1.0);
    let scale = peak * auto_taper;
    let mut out = [0.0_f32; M600_BANDS];
    for (i, slot) in out.iter_mut().enumerate() {
        *slot = (M600_DBASS_WEIGHTS_13[i] * scale).clamp(-0.95, 0.95);
    }
    out
}

/// Deterministic integer-snapped `1:1` physical-pixel layout for the CDX-M600 Active Black Panel.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BlackPanelDisplayGeom {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub dock_clear_y: u32,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub top_rule_y: f32,
    pub bot_rule_y: f32,
    pub dbass_meter_rect: [f32; 4],
    pub motion_l_rect: [f32; 4],
    pub motion_r_rect: [f32; 4],
    pub rta_mode0_rect: [f32; 4],
    pub dso_rect: [f32; 4],
    pub ladder_l_rect: [f32; 4],
    pub ladder_r_rect: [f32; 4],
    pub rta_mode1_rect: [f32; 4],
    pub rta_mode2_rect: [f32; 4],
    pub dso_cx: f32,
    pub dso_cy: f32,
}

impl BlackPanelDisplayGeom {
    pub fn compute(w: u32, h: u32, is_bare: bool) -> Self {
        let tw = w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let dock_clear_y = if is_bare { 76_u32 } else { 0_u32 };
        let avail_h = th.saturating_sub(dock_clear_y).max(120);

        let top_strip_h = ((avail_h as f32 * if is_bare { 0.085 } else { 0.145 }).round() as u32)
            .clamp(20, 74)
            .min(avail_h / 3);
        let bot_strip_h = ((avail_h as f32 * if is_bare { 0.082 } else { 0.130 }).round() as u32)
            .clamp(16, 60)
            .min(avail_h / 3);

        let top_rule_y = (dock_clear_y + top_strip_h) as f32;
        let bot_rule_y = th.saturating_sub(bot_strip_h) as f32;
        let body_h = (bot_rule_y - top_rule_y).max(60.0);

        let pad_x = ((tw as f32 * 0.022).round() as u32).clamp(8, 44) as f32;
        let inner_w = (tw as f32 - 2.0 * pad_x).max(240.0).floor();
        let pad_v = (body_h * 0.068).round().clamp(4.0, 22.0);
        let plot_y = (top_rule_y + pad_v).round();
        let plot_h = (bot_rule_y - pad_v - plot_y).max(48.0);

        let dbass_w = (inner_w * 0.082).round().clamp(24.0, 76.0);
        let dbass_h = (top_strip_h as f32 * 0.56).round().clamp(10.0, 42.0);
        let dbass_x = (pad_x + inner_w * 0.375).round();
        let dbass_y = (dock_clear_y as f32 + (top_strip_h as f32 - dbass_h) * 0.50).round();
        let dbass_meter_rect = [dbass_x, dbass_y, dbass_w, dbass_h];

        let ticker_w = (inner_w * 0.030).round().clamp(9.0, 36.0);
        let ticker_gap = (inner_w * 0.016).round().clamp(5.0, 22.0);
        let motion_l_rect = [pad_x, plot_y, ticker_w, plot_h];
        let motion_r_rect = [(pad_x + inner_w - ticker_w).round(), plot_y, ticker_w, plot_h];

        let mid_x = (pad_x + ticker_w + ticker_gap).round();
        let mid_w = (inner_w - 2.0 * (ticker_w + ticker_gap)).max(196.0).floor();

        // Pattern 0: 13 wide 3D isometric FL bars (~68%) + right-flank 3-arc DSO soundstage radar (~29%).
        let split_gap = (mid_w * 0.028).round().clamp(8.0, 32.0);
        let rta0_w = ((mid_w - split_gap) * 0.695).floor().max(120.0);
        let dso_x = (mid_x + rta0_w + split_gap).round();
        let dso_w = (mid_x + mid_w - dso_x).max(60.0);
        let rta_mode0_rect = [mid_x, plot_y, rta0_w, plot_h];
        let dso_rect = [dso_x, plot_y, dso_w, plot_h];
        let dso_cx = dso_x + dso_w * 0.50;
        let dso_cy = (plot_y + plot_h * 0.84).round();

        // Pattern 1: Dual L/R stereo ladders flanking 13 classic zoned ABP FL bars.
        let lad_w = (mid_w * 0.056).round().clamp(14.0, 48.0);
        let lad_gap = (mid_w * 0.022).round().clamp(6.0, 22.0);
        let ladder_l_rect = [mid_x, plot_y, lad_w, plot_h];
        let ladder_r_rect = [(mid_x + mid_w - lad_w).round(), plot_y, lad_w, plot_h];
        let rta1_x = (mid_x + lad_w + lad_gap).round();
        let rta1_w = (mid_w - 2.0 * (lad_w + lad_gap)).max(120.0).floor();
        let rta_mode1_rect = [rta1_x, plot_y, rta1_w, plot_h];

        // Pattern 2: Full-width 13-band fine dot-matrix + live D-BASS auto-level transfer curve.
        let rta_mode2_rect = [mid_x, plot_y, mid_w, plot_h];

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            dock_clear_y,
            top_strip_h,
            bot_strip_h,
            top_rule_y,
            bot_rule_y,
            dbass_meter_rect,
            motion_l_rect,
            motion_r_rect,
            rta_mode0_rect,
            dso_rect,
            ladder_l_rect,
            ladder_r_rect,
            rta_mode1_rect,
            rta_mode2_rect,
            dso_cx,
            dso_cy,
        }
    }
}

/// 16-byte-aligned uniform buffer for `vfd_car_sony_blackpanel.wgsl` (`416` bytes).
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdCarSonyBlackPanelUniform {
    pub canvas: [f32; 4],           // [tw, th, top_rule_y, bot_rule_y]
    pub dbass_meter_rect: [f32; 4], // [x, y, w, h]
    pub motion_l_rect: [f32; 4],    // [x, y, w, h]
    pub motion_r_rect: [f32; 4],    // [x, y, w, h]
    pub rta_rect: [f32; 4],         // active pattern 13-band RTA rect
    pub dso_rect: [f32; 4],         // Pattern 0 right-flank DSO radar rect
    pub ladder_l_rect: [f32; 4],    // Pattern 1 L stereo ladder rect
    pub ladder_r_rect: [f32; 4],    // Pattern 1 R stereo ladder rect
    pub dso_and_optics: [f32; 4],   // [dso_cx, dso_cy, fl_brightness, signal_gate]
    pub panel_state: [f32; 4],      // [abp_pattern, dbass_level, dso_stage, dock_clear_y]
    pub stereo_state: [f32; 4],     // [meter_l, meter_r, stereo_width, motion_phase]
    pub dynamics: [f32; 4],         // [punch, master_rms, rep_on, shuf_on]
    pub levels_13: [[f32; 4]; 4],
    pub peaks_13: [[f32; 4]; 4],
    pub dbass_curve_13: [[f32; 4]; 4],
}

impl Default for VfdCarSonyBlackPanelUniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct InkCacheKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) abp_pattern: u8,
    pub(super) dbass_level: u8,
    pub(super) dso_stage: u8,
    pub(super) rep_on: bool,
    pub(super) shuf_on: bool,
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

pub(super) fn pack_13(v: &[f32; M600_BANDS]) -> [[f32; 4]; 4] {
    [
        [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
        [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
        [fin0(v[8]), fin0(v[9]), fin0(v[10]), fin0(v[11])],
        [fin0(v[12]), 0.0, 0.0, 0.0],
    ]
}

fn sample_band_fallback(spec_512: &[f32; 512], cqt_84: &[f32; 84], fc: f32, bi: usize) -> f32 {
    let ls = 1000.0_f32.ln();
    let f_lo = (fc * 0.76).max(20.0);
    let f_hi = (fc * 1.32).min(19_500.0);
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
    let tilt = 1.0 + (bi as f32 / M600_BANDS as f32) * 0.44;
    ((pk * 0.64 + (sum / n.max(1) as f32) * 0.36).max(cqt_pk * 0.88) * tilt * 1.20).clamp(0.0, 1.0)
}

/// Zero-allocation 13-band CDX-M600 FL ballistics, D-BASS auto-level, DSO correlation & silence gate.
#[derive(Clone, Copy, Debug)]
pub struct BlackPanelAudioState {
    pub levels_13: [f32; M600_BANDS],
    pub peaks_13: [f32; M600_BANDS],
    timers_13: [f32; M600_BANDS],
    vels_13: [f32; M600_BANDS],
    pub meter_l: f32,
    pub meter_r: f32,
    pub master_rms: f32,
    pub stereo_width: f32,
    pub punch: f32,
    pub motion_phase: f32,
    pub bounce_energy: f32,
    silence_sec: f32,
    pub signal_gate: f32,
}

impl Default for BlackPanelAudioState {
    fn default() -> Self {
        Self {
            levels_13: [0.0; M600_BANDS],
            peaks_13: [0.0; M600_BANDS],
            timers_13: [0.0; M600_BANDS],
            vels_13: [0.0; M600_BANDS],
            meter_l: 0.0,
            meter_r: 0.0,
            master_rms: 0.0,
            stereo_width: 0.85,
            punch: 0.0,
            motion_phase: 0.0,
            bounce_energy: 0.0,
            silence_sec: 0.0,
            signal_gate: 0.0,
        }
    }
}

impl BlackPanelAudioState {
    pub fn reset(&mut self) {
        *self = Self::default();
    }

    pub fn step_audio(
        &mut self,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
        dbass_level: u8,
        pwr_off: bool,
    ) {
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
                    if !v.is_finite() || v.abs() < 1.0e-5 {
                        *v = 0.0;
                    }
                }
            };
            decay(&mut self.levels_13);
            decay(&mut self.peaks_13);
            decay(&mut self.timers_13);
            decay(&mut self.vels_13);
            for v in [
                &mut self.meter_l,
                &mut self.meter_r,
                &mut self.master_rms,
                &mut self.punch,
                &mut self.bounce_energy,
            ] {
                *v *= damp;
                if !v.is_finite() || v.abs() < 1.0e-5 {
                    *v = 0.0;
                }
            }
            let mut max_e = self.meter_l.max(self.meter_r).max(self.master_rms);
            for i in 0..M600_BANDS {
                max_e = max_e.max(self.levels_13[i]).max(self.peaks_13[i]);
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
        self.motion_phase = (self.motion_phase + dt * 0.92).rem_euclid(1.0);
        let has_iso = controller::snapshot_has_iso31(snap);
        let atk = 1.0 - (-dt / TAU_ATTACK).exp();
        let rel = 1.0 - (-dt / TAU_DECAY).exp();
        let meter_rel = 1.0 - (-dt / 0.110).exp();
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        self.punch = punch;

        let rms_now = (0.5 * (fin0(snap.rms_l) + fin0(snap.rms_r))).clamp(0.0, 1.0);
        self.master_rms = (self.master_rms + (rms_now - self.master_rms) * 0.25).clamp(0.0, 1.0);
        let dbass_curve = compute_dbass_curve_13(dbass_level, self.master_rms);

        let mut corr_sum = 0.0_f32;
        for &c in &snap.phase_corr_8 {
            corr_sum += fin0(c);
        }
        let avg_corr = (corr_sum / 8.0).clamp(-1.0, 1.0);
        let target_width = (0.95 - avg_corr * 0.35 + fin0(snap.reassigned_ms_width) * 0.32).clamp(0.35, 1.45);
        self.stereo_width += (target_width - self.stereo_width) * 0.22;

        let mut sum_e = 0.0_f32;
        for (i, &fc) in BANDS_13_M600_HZ.iter().enumerate() {
            let tilt = 0.96 + (i as f32 / (M600_BANDS - 1) as f32) * 0.30;
            let mut raw = if has_iso {
                let m = controller::sample_iso31_rta01(&snap.iso31_mid, &snap.percussive_energy_31, punch, fc);
                let mut cqt_v = 0.0_f32;
                if fc < 4200.0 {
                    let ci = (((fc / 32.703_197).max(1.0).log2() * 12.0).round() as i32).clamp(0, 83) as usize;
                    cqt_v = fin0(snap.cqt_84[ci]).clamp(0.0, 1.0);
                }
                ((m * 0.86 + cqt_v * 0.22) * tilt).clamp(0.0, 0.97)
            } else {
                sample_band_fallback(&snap.bands_512_mid, &snap.cqt_84, fc, i).clamp(0.0, 0.97)
            };
            if raw > 1.0e-4 && dbass_level > 0 {
                raw = (raw + 0.14 * dbass_curve[i].max(0.0)).clamp(0.0, 0.97);
            }
            let cur = self.levels_13[i];
            let nv = (cur + (raw - cur) * if raw >= cur { atk } else { rel }).clamp(0.0, 0.97);
            self.levels_13[i] = if nv < 1.0e-5 { 0.0 } else { nv };
            if self.levels_13[i] >= self.peaks_13[i] {
                self.peaks_13[i] = self.levels_13[i];
                self.timers_13[i] = PEAK_HOLD_SEC;
                self.vels_13[i] = 0.0;
            } else if self.timers_13[i] > 0.0 {
                self.timers_13[i] = (self.timers_13[i] - dt).max(0.0);
            } else {
                self.vels_13[i] = (self.vels_13[i] + PEAK_GRAVITY * dt).min(2.3);
                self.peaks_13[i] = (self.peaks_13[i] - self.vels_13[i] * dt).max(self.levels_13[i]);
            }
            sum_e += self.levels_13[i];
        }

        let tgt_l = (pk_l * 1.15).max(fin0(snap.rms_l) * 1.65).clamp(0.0, 1.0);
        let tgt_r = (pk_r * 1.15).max(fin0(snap.rms_r) * 1.65).clamp(0.0, 1.0);
        self.meter_l = (self.meter_l + (tgt_l - self.meter_l) * if tgt_l >= self.meter_l { atk } else { meter_rel }).clamp(0.0, 1.0);
        self.meter_r = (self.meter_r + (tgt_r - self.meter_r) * if tgt_r >= self.meter_r { atk } else { meter_rel }).clamp(0.0, 1.0);
        let avg = (sum_e / M600_BANDS as f32).clamp(0.0, 1.0);
        self.bounce_energy += (avg - self.bounce_energy) * 0.28;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn m600_uniform_bands_geometry_and_dbass_auto_taper() {
        assert_eq!(BANDS_13_M600_HZ.len(), 13);
        assert_eq!(M600_13_HZ_LABELS.len(), 13);
        assert_eq!(std::mem::size_of::<VfdCarSonyBlackPanelUniform>() % 16, 0);
        let g = BlackPanelDisplayGeom::compute(160, 80, false);
        assert_eq!((g.total_w, g.total_h), (320, 200));
        let gb = BlackPanelDisplayGeom::compute(1920, 1080, true);
        assert_eq!(gb.dock_clear_y, 76);
        assert!(gb.rta_mode0_rect[0] > gb.motion_l_rect[0] + gb.motion_l_rect[2]);
        assert!(gb.dso_rect[0] > gb.rta_mode0_rect[0] + gb.rta_mode0_rect[2]);
        assert!(gb.motion_r_rect[0] > gb.dso_rect[0] + gb.dso_rect[2]);

        let c_off = compute_dbass_curve_13(0, 0.2);
        assert_eq!(c_off, [0.0; 13]);
        let c_quiet = compute_dbass_curve_13(3, 0.15);
        let c_loud = compute_dbass_curve_13(3, 0.90);
        assert!(c_quiet[1] > c_loud[1], "D-BASS auto-level must taper boost at high RMS");
        assert!(c_quiet[1] > c_quiet[6]);
    }

    #[test]
    fn m600_audio_state_resets_and_gates_to_exact_zero() {
        let mut st = BlackPanelAudioState::default();
        assert_eq!(st.signal_gate, 0.0);
        let mut live = AudioFrameSnapshot::default();
        for b in 0..24 {
            live.iso31_mid[b] = 0.78;
            live.iso31_l[b] = 0.82;
            live.iso31_r[b] = 0.70;
        }
        live.transient_punch = 0.62;
        live.rms_l = 0.50;
        live.rms_r = 0.44;
        for _ in 0..14 {
            st.step_audio(&live, 1.0 / 60.0, 2, false);
        }
        assert_eq!(st.signal_gate, 1.0);
        assert!(st.levels_13[1] > 0.35 && st.meter_l > 0.30);

        let silent = AudioFrameSnapshot::default();
        for _ in 0..64 {
            st.step_audio(&silent, 1.0 / 60.0, 2, false);
        }
        assert_eq!(st.signal_gate, 0.0);
        assert_eq!(st.levels_13, [0.0; 13]);
        assert_eq!(st.meter_l, 0.0);
        assert_eq!(st.meter_r, 0.0);

        st.step_audio(&live, 1.0 / 60.0, 2, false);
        st.reset();
        assert_eq!(st.signal_gate, 0.0);
        assert_eq!(st.bounce_energy, 0.0);
    }
}
