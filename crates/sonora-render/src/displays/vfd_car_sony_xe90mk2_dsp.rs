use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller;

pub const XE90MK2_NUM_BANDS: usize = 9;
pub const XE90MK2_NUM_SEGS: i32 = 16;

/// Exact Sony XE-90 / XE-90MkII 9-fader center frequencies (Hz).
pub const XE90MK2_BANDS_9_HZ: [f32; XE90MK2_NUM_BANDS] = [
    60.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16_000.0,
];
pub const XE90MK2_COL_LABELS: [&str; 10] = [
    "SUB", "60", "125", "250", "500", "1k", "2k", "4k", "8k", "16k",
];
pub const XE90MK2_BAND_LABELS: [&str; XE90MK2_NUM_BANDS] = [
    "60Hz", "125Hz", "250Hz", "500Hz", "1kHz", "2kHz", "4kHz", "8kHz", "16kHz",
];
pub const XE90MK2_CONTOUR_LABELS: [&str; 5] = [
    "Flat 0 dB",
    "Cruiser Loudness",
    "Vocal Presence",
    "Punch Sub +6 dB",
    "Acoustic Smooth",
];
pub const XE90MK2_CONTOUR_SHORT: [&str; 6] = [
    "FLAT 0dB",
    "CRUISER",
    "VOCAL",
    "PUNCH +6",
    "ACOUSTIC",
    "CUSTOM",
];
pub const XE90MK2_SUB_XOVER_LABELS: [&str; 3] = [
    "SUB OFF",
    "80 Hz (-12 dB/oct)",
    "120 Hz (-12 dB/oct)",
];
pub const XE90MK2_SUB_XOVER_SHORT: [&str; 3] = [
    "SUB OFF",
    "SUB 80Hz",
    "SUB 120Hz",
];
pub const XE90MK2_SUB_XOVER_HZ: [f32; 3] = [0.0, 80.0, 120.0];

/// Authentic 9-band contour curves (dB, clamped `[-12..+12]`) mapped to `xe90_eq_contour`.
pub const XE90MK2_CONTOUR_CURVES_9: [[f32; XE90MK2_NUM_BANDS]; 5] = [
    [0.0; XE90MK2_NUM_BANDS],                              // 0: Flat 0 dB
    [4.5, 3.0, 1.0, -1.5, -2.0, 0.5, 2.5, 4.0, 4.5],       // 1: Cruiser Loudness
    [-2.0, -1.0, 0.5, 2.5, 4.5, 4.0, 2.0, 0.0, -1.0],      // 2: Vocal Presence
    [6.0, 5.0, 2.0, -1.0, -1.5, 0.0, 1.5, 3.0, 3.5],       // 3: Punch Sub +6 dB
    [2.0, 2.5, 1.5, 0.5, -0.5, 1.0, 2.0, 2.5, 1.5],        // 4: Acoustic Smooth
];

const PEAK_HOLD_SEC: f32 = 0.650;
const PEAK_DECAY_PER_SEC: f32 = 0.58;
const ATTACK_RATE: f32 = 28.0;
const RELEASE_RATE: f32 = 6.0;

/// 2nd-order Butterworth (`-12 dB/oct`) low-pass magnitude at `freq_hz` for cutoff `fc_hz`.
#[inline]
pub fn xe90mk2_butterworth2_lpf_mag(freq_hz: f32, fc_hz: f32) -> f32 {
    if fc_hz <= 1.0 {
        return 0.0;
    }
    let ratio = (freq_hz.max(1.0) / fc_hz).max(0.0);
    let r2 = ratio * ratio;
    1.0 / (1.0 + r2 * r2).sqrt()
}

/// Deterministic integer-snapped `1:1` physical-pixel layout for the Sony XE-90MkII RTA VFD.
/// Depends strictly on `(total_w, total_h, is_bare)` — zero audio dependence.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdCarSonyXe90Mk2Geometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub dock_clear_y: u32,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub top_rule_y: f32,
    pub bot_rule_y: f32,
    pub l_ladder_rect: [f32; 4],
    pub sub_rect: [f32; 4],
    pub bands_rect: [f32; 4],
    pub badge_rect: [f32; 4],
    pub r_ladder_rect: [f32; 4],
    /// `[0]` = EQ ON/DEFEAT pill, `[1]` = SUB XOVER pill, `[2]` = CONTOUR / PEAK pill (`[x0, y0, x1, y1]`).
    pub stencil_boxes: [[f32; 4]; 3],
}

impl VfdCarSonyXe90Mk2Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let wf = tw as f32;

        // Reserve >= 76 px at top in Bare mode so centered top transport pill never overlaps VFD headers.
        let dock_clear_y = if is_bare { 76_u32.min(th / 3) } else { 0_u32 };
        let avail_h = th.saturating_sub(dock_clear_y).max(22);
        let top_strip_h = ((avail_h as f32 * if is_bare { 0.082 } else { 0.175 }).round() as u32)
            .clamp(5, 86)
            .min(avail_h / 3);
        let bot_strip_h = ((avail_h as f32 * if is_bare { 0.082 } else { 0.155 }).round() as u32)
            .clamp(5, 76)
            .min(avail_h / 3);

        let top_rule_y = (dock_clear_y + top_strip_h) as f32;
        let bot_rule_y = th.saturating_sub(bot_strip_h) as f32;
        let body_h = (bot_rule_y - top_rule_y).max(10.0);
        let pad_v = (body_h * 0.075).round().clamp(1.0, 28.0);
        let plot_y0 = (top_rule_y + pad_v).round();
        let plot_h = (body_h - pad_v * 2.0).max(8.0).round();

        let margin_x = ((wf * if is_bare { 0.028 } else { 0.018 }).round() as u32).clamp(4, 128);
        let gap_sm = ((wf * 0.010).round() as u32).clamp(3, 44);
        let gap_md = ((wf * 0.016).round() as u32).clamp(4, 68);
        let inner_w = tw
            .saturating_sub(margin_x * 2 + gap_sm * 2 + gap_md * 2)
            .max(96);

        let lad_w = ((inner_w as f32 * 0.044).round() as u32).clamp(8, 160);
        let sub_w = ((inner_w as f32 * 0.078).round() as u32).clamp(12, 280);
        let badge_w = ((inner_w as f32 * 0.155).round() as u32).clamp(24, 560);
        let rem_w = inner_w.saturating_sub(lad_w * 2 + sub_w + badge_w).max(54);
        let bands_w = ((rem_w / 9) * 9).max(54);
        let extra = rem_w.saturating_sub(bands_w);

        let l_x0 = margin_x as f32;
        let sub_x0 = (margin_x + lad_w + gap_sm) as f32;
        let bands_x0 = (margin_x + lad_w + gap_sm + sub_w + gap_md) as f32;
        let badge_x0 = (margin_x + lad_w + gap_sm + sub_w + gap_md + bands_w + gap_md) as f32;
        let badge_wf = (badge_w + extra) as f32;
        let r_x0 = (badge_x0 + badge_wf + gap_sm as f32).round();

        let st_x0 = (badge_x0 + badge_wf * 0.05).round();
        let st_x1 = (badge_x0 + badge_wf * 0.95).round();
        let st_gap = (plot_h * 0.08).round().clamp(1.0, 26.0);
        let st_h = ((plot_h - st_gap * 2.0) / 3.0).floor().max(2.0);
        let st_total_h = st_h * 3.0 + st_gap * 2.0;
        let st_y0 = (plot_y0 + (plot_h - st_total_h) * 0.5).round();
        let stencil_boxes = [
            [st_x0, st_y0, st_x1, st_y0 + st_h],
            [st_x0, st_y0 + st_h + st_gap, st_x1, st_y0 + 2.0 * st_h + st_gap],
            [
                st_x0,
                st_y0 + 2.0 * (st_h + st_gap),
                st_x1,
                st_y0 + 3.0 * st_h + 2.0 * st_gap,
            ],
        ];

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            dock_clear_y,
            top_strip_h,
            bot_strip_h,
            top_rule_y,
            bot_rule_y,
            l_ladder_rect: [l_x0, plot_y0, lad_w as f32, plot_h],
            sub_rect: [sub_x0, plot_y0, sub_w as f32, plot_h],
            bands_rect: [bands_x0, plot_y0, bands_w as f32, plot_h],
            badge_rect: [badge_x0, plot_y0, badge_wf, plot_h],
            r_ladder_rect: [r_x0, plot_y0, lad_w as f32, plot_h],
            stencil_boxes,
        }
    }
}

/// 16-byte-aligned uniform buffer for the 3-plane Sony XE-90MkII VFD compute shader.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdCarSonyXe90Mk2Uniform {
    pub canvas: [f32; 4],             // [tw, th, top_rule_y, bot_rule_y]
    pub l_ladder_rect: [f32; 4],      // Far-left L peak ladder [x, y, w, h]
    pub sub_rect: [f32; 4],           // SUB column rect [x, y, w, h]
    pub bands_rect: [f32; 4],         // 9-band RTA + contour arena [x, y, w, h]
    pub badge_rect: [f32; 4],         // 3 status pills container [x, y, w, h]
    pub r_ladder_rect: [f32; 4],      // Far-right R peak ladder [x, y, w, h]
    pub optics: [f32; 4],             // [amber_dimmer, silent_gate, punch, sub_xover]
    pub panel_a: [f32; 4],            // [eq_enabled_01, peak_hold_01, contour_code, sub_level]
    pub meters: [f32; 4],             // [sub_lvl, sub_pk, l_meter, r_meter]
    pub ladder_peaks: [f32; 4],       // [l_peak, r_peak, dock_clear_y, input_gain_norm]
    pub stencil_boxes: [[f32; 4]; 3], // [0]=EQ ON/OFF, [1]=SUB XOVER, [2]=CONTOUR/PEAK
    pub levels_9: [[f32; 4]; 3],
    pub peaks_9: [[f32; 4]; 3],
    pub eq_9: [[f32; 4]; 3],          // Normalized [-1..+1] across +/-12 dB
}

impl Default for VfdCarSonyXe90Mk2Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct InkCacheKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) eq_enabled: bool,
    pub(super) sub_xover: u8,
    pub(super) contour_code: u8,
    pub(super) peak_hold_on: bool,
    pub(super) sub_pct: u8,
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

fn sample_band_fallback(spec_512: &[f32; 512], cqt_84: &[f32; 84], fc: f32, bi: usize) -> f32 {
    let ls = 1000.0_f32.ln();
    let f_lo = fc * 0.72;
    let f_hi = (fc * 1.38).min(19_500.0);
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
    let tilt = 1.0 + (bi as f32 / XE90MK2_NUM_BANDS as f32) * 0.40;
    ((pk * 0.64 + (sum / n.max(1) as f32) * 0.36).max(cqt_pk * 0.88) * tilt * 1.18).clamp(0.0, 1.0)
}

fn sample_sub_xover_energy(
    snap: &AudioFrameSnapshot,
    has_iso: bool,
    sub_xover: u8,
    sub_level: f32,
) -> f32 {
    let cutoff = XE90MK2_SUB_XOVER_HZ[sub_xover.min(2) as usize];
    let drive = fin0(sub_level).clamp(0.0, 1.0);
    if cutoff <= 1.0 {
        return 0.0;
    }
    const PROBE_HZ: [f32; 8] = [28.0, 40.0, 56.0, 72.0, 88.0, 108.0, 132.0, 165.0];
    let mut w_sum = 0.0_f32;
    let mut e_sq = 0.0_f32;
    let mut pk = 0.0_f32;
    for &hz in &PROBE_HZ {
        let h = xe90mk2_butterworth2_lpf_mag(hz, cutoff);
        let raw = if has_iso {
            controller::sample_iso31_rta01(
                &snap.iso31_mid,
                &snap.percussive_energy_31,
                fin0(snap.transient_punch),
                hz,
            )
        } else {
            sample_band_fallback(&snap.bands_512_mid, &snap.cqt_84, hz, 0)
        };
        let weighted = raw * h;
        e_sq += weighted * weighted;
        pk = pk.max(weighted);
        w_sum += h;
    }
    let rms = (e_sq / w_sum.max(0.5)).sqrt();
    let gain = 0.30 + 0.90 * drive;
    ((rms * 0.56 + pk * 0.54) * gain).clamp(0.0, 1.0)
}

/// Zero-allocation 9-band + SUB + L/R audio ballistics & strict silence gate for `car-sony-xe90mk2`.
#[derive(Clone, Copy, Debug)]
pub struct Xe90Mk2AudioState {
    pub levels: [f32; XE90MK2_NUM_BANDS],
    pub peaks: [f32; XE90MK2_NUM_BANDS],
    timers: [f32; XE90MK2_NUM_BANDS],
    pub sub_lvl: f32,
    pub sub_pk: f32,
    sub_timer: f32,
    pub l_meter: f32,
    pub r_meter: f32,
    pub l_peak: f32,
    pub r_peak: f32,
    l_timer: f32,
    r_timer: f32,
    pub punch: f32,
    pub silent_gate: f32,
    pub bounce_energy: f32,
}

impl Default for Xe90Mk2AudioState {
    fn default() -> Self {
        Self {
            levels: [0.0; XE90MK2_NUM_BANDS],
            peaks: [0.0; XE90MK2_NUM_BANDS],
            timers: [0.0; XE90MK2_NUM_BANDS],
            sub_lvl: 0.0,
            sub_pk: 0.0,
            sub_timer: 0.0,
            l_meter: 0.0,
            r_meter: 0.0,
            l_peak: 0.0,
            r_peak: 0.0,
            l_timer: 0.0,
            r_timer: 0.0,
            punch: 0.0,
            silent_gate: 0.0,
            bounce_energy: 0.0,
        }
    }
}

impl Xe90Mk2AudioState {
    pub fn pack_9(v: &[f32; XE90MK2_NUM_BANDS]) -> [[f32; 4]; 3] {
        [
            [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
            [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
            [fin0(v[8]), 0.0, 0.0, 0.0],
        ]
    }

    fn update_peak(level: f32, peak: &mut f32, timer: &mut f32, hold_on: bool, dt: f32) {
        if !hold_on {
            *peak = level;
            *timer = 0.0;
            return;
        }
        if level >= *peak {
            *peak = level;
            *timer = PEAK_HOLD_SEC;
        } else if *timer > 0.0 {
            *timer = (*timer - dt).max(0.0);
        } else {
            *peak = (*peak - PEAK_DECAY_PER_SEC * dt).max(level);
        }
    }

    pub fn step_audio(
        &mut self,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
        sub_xover: u8,
        sub_level: f32,
        peak_hold_on: bool,
    ) {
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
        let silent = controller::is_snapshot_silent(snap) && pk_pcm <= 5.0e-4;
        if silent {
            let damp = (-dt * 42.0).exp();
            controller::damp_slice_f32(&mut self.levels, damp);
            controller::damp_slice_f32(&mut self.peaks, damp);
            controller::damp_slice_f32(&mut self.timers, damp);
            self.silent_gate = 0.0;
            for v in [
                &mut self.sub_lvl,
                &mut self.sub_pk,
                &mut self.sub_timer,
                &mut self.l_meter,
                &mut self.r_meter,
                &mut self.l_peak,
                &mut self.r_peak,
                &mut self.l_timer,
                &mut self.r_timer,
                &mut self.punch,
                &mut self.bounce_energy,
            ] {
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
        for (i, &fc) in XE90MK2_BANDS_9_HZ.iter().enumerate() {
            let raw = if has_iso {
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
                let tilt = 0.98 + (i as f32 / (XE90MK2_NUM_BANDS - 1) as f32) * 0.24;
                ((rta * 0.86 + cqt_v * 0.22) * tilt).clamp(0.0, 1.0)
            } else {
                sample_band_fallback(&snap.bands_512_mid, &snap.cqt_84, fc, i)
            };
            let nv = (self.levels[i] + (raw - self.levels[i]) * if raw >= self.levels[i] { atk } else { rel })
                .clamp(0.0, 1.0);
            self.levels[i] = if nv < 1.0e-4 { 0.0 } else { nv };
            Self::update_peak(self.levels[i], &mut self.peaks[i], &mut self.timers[i], peak_hold_on, dt);
            sum_e += self.levels[i];
        }

        let sub_tgt = sample_sub_xover_energy(snap, has_iso, sub_xover, sub_level);
        let ns = (self.sub_lvl + (sub_tgt - self.sub_lvl) * if sub_tgt >= self.sub_lvl { atk } else { rel })
            .clamp(0.0, 1.0);
        self.sub_lvl = if ns < 1.0e-4 { 0.0 } else { ns };
        Self::update_peak(self.sub_lvl, &mut self.sub_pk, &mut self.sub_timer, peak_hold_on, dt);

        let mut rms_l = 0.0_f32;
        let mut rms_r = 0.0_f32;
        for i in 0..512 {
            rms_l = rms_l.max(fin0(snap.waveform_512_l[i]).abs());
            rms_r = rms_r.max(fin0(snap.waveform_512_r[i]).abs());
        }
        let tl = (rms_l * 1.15).clamp(0.0, 1.0);
        let tr = (rms_r * 1.15).clamp(0.0, 1.0);
        self.l_meter = (self.l_meter + (tl - self.l_meter) * if tl >= self.l_meter { atk } else { rel }).clamp(0.0, 1.0);
        self.r_meter = (self.r_meter + (tr - self.r_meter) * if tr >= self.r_meter { atk } else { rel }).clamp(0.0, 1.0);
        Self::update_peak(self.l_meter, &mut self.l_peak, &mut self.l_timer, peak_hold_on, dt);
        Self::update_peak(self.r_meter, &mut self.r_peak, &mut self.r_timer, peak_hold_on, dt);

        let avg = ((sum_e + self.sub_lvl) / (XE90MK2_NUM_BANDS as f32 + 1.0)).clamp(0.0, 1.0);
        self.silent_gate = 1.0;
        self.bounce_energy += (avg - self.bounce_energy) * 0.28;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn xe90mk2_bands_lpf_clearance_and_uniform_alignment() {
        assert_eq!(
            XE90MK2_BANDS_9_HZ,
            [60.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16_000.0]
        );
        assert_eq!(XE90MK2_COL_LABELS.len(), 10);
        assert_eq!(std::mem::size_of::<VfdCarSonyXe90Mk2Uniform>() % 16, 0);

        // At 100 Hz, -12 dB/oct 2nd-order LPF magnitude strictly increases from OFF (0) < 80 Hz < 120 Hz.
        assert_eq!(xe90mk2_butterworth2_lpf_mag(100.0, 0.0), 0.0);
        let m80 = xe90mk2_butterworth2_lpf_mag(100.0, 80.0);
        let m120 = xe90mk2_butterworth2_lpf_mag(100.0, 120.0);
        assert!(m80 < m120, "LPF order failed: {m80} vs {m120}");

        // Pure-spectrum Bare mode reserves >= 74 px top clearance at 1080p, 5120x1440, and 5120x2160.
        for (w, h) in [(1920, 1080), (5120, 1440), (5120, 2160)] {
            let g = VfdCarSonyXe90Mk2Geometry::compute(w, h, true);
            assert!(g.dock_clear_y >= 74, "{w}x{h} Bare dock_clear_y={} < 74", g.dock_clear_y);
            assert!((g.bands_rect[2].round() as u32) % 9 == 0);
        }
        // Compact mobile VFD cutout (`~335x33`) clamps to create_display_target min `(335, 200)` without overlap.
        let gm = VfdCarSonyXe90Mk2Geometry::compute(335, 33, false);
        assert_eq!((gm.total_w, gm.total_h), (335, 200));
        assert!(gm.bands_rect[2] >= 54.0 && gm.bands_rect[3] >= 8.0);
        assert!(gm.sub_rect[0] + gm.sub_rect[2] < gm.bands_rect[0]);
        assert!(gm.bands_rect[0] + gm.bands_rect[2] < gm.badge_rect[0]);
    }

    #[test]
    fn xe90mk2_audio_state_gates_strictly_to_zero_in_silence() {
        let mut st = Xe90Mk2AudioState::default();
        let mut live = AudioFrameSnapshot::default();
        for b in 0..10 {
            live.iso31_mid[b] = 0.72;
        }
        live.transient_punch = 0.6;
        for i in 0..512 {
            live.waveform_512_l[i] = 0.55;
            live.waveform_512_r[i] = 0.45;
        }
        for _ in 0..14 {
            st.step_audio(&live, 1.0 / 60.0, 1, 0.85, true);
        }
        assert_eq!(st.silent_gate, 1.0);
        assert!(st.sub_lvl > 0.20 && st.levels[0] > 0.25 && st.l_meter > 0.30);

        let silent = AudioFrameSnapshot::default();
        st.step_audio(&silent, 1.0 / 60.0, 1, 0.85, true);
        assert_eq!(st.silent_gate, 0.0);
        for _ in 0..32 {
            st.step_audio(&silent, 1.0 / 60.0, 1, 0.85, true);
        }
        assert_eq!(st.sub_lvl, 0.0);
        assert_eq!(st.sub_pk, 0.0);
        assert_eq!(st.l_meter, 0.0);
        assert_eq!(st.r_meter, 0.0);
        assert_eq!(st.l_peak, 0.0);
        assert_eq!(st.r_peak, 0.0);
        assert_eq!(st.levels, [0.0; XE90MK2_NUM_BANDS]);
        assert_eq!(st.peaks, [0.0; XE90MK2_NUM_BANDS]);
        assert_eq!(st.bounce_energy, 0.0);
    }
}
