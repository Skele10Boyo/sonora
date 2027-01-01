use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller;

pub const STR_AV850_NUM_BANDS: usize = 7;
pub const STR_AV850_NUM_SEGS: i32 = 16;
pub const STR_AV850_LADDER_STEPS: i32 = 22;

/// Exact 1987 Sony STR-AV850 7-band spectrum analyzer center frequencies (Hz).
pub const STR_AV850_BANDS_7_HZ: [f32; STR_AV850_NUM_BANDS] = [
    63.0, 160.0, 400.0, 1000.0, 2500.0, 6300.0, 16_000.0,
];
pub const STR_AV850_BAND_LABELS: [&str; STR_AV850_NUM_BANDS] = [
    "63", "160", "400", "1k", "2.5k", "6.3k", "16k",
];
pub const STR_AV850_INPUT_LABELS: [&str; 8] = [
    "VIDEO 1",
    "VIDEO 2",
    "TV",
    "CD",
    "TAPE 1",
    "TAPE 2 / DAT",
    "PHONO",
    "TUNER",
];
pub const STR_AV850_INPUT_SHORT: [&str; 8] = [
    "VIDEO 1", "VIDEO 2", "TV", "CD", "TAPE 1", "DAT/TP2", "PHONO", "TUNER",
];
pub const STR_AV850_SURR_LABELS: [&str; 4] = [
    "STEREO DIRECT",
    "DOLBY SURR",
    "HALL",
    "SIMULATED",
];
pub const STR_AV850_FM_PRESETS_MHZ: [f32; 10] = [
    88.1, 91.5, 98.7, 100.3, 101.9, 103.5, 104.7, 105.9, 106.7, 107.9,
];
pub const STR_AV850_AM_PRESETS_KHZ: [u32; 10] = [
    590, 660, 770, 880, 1010, 1130, 1280, 1410, 1520, 1650,
];

const PEAK_HOLD_SEC: f32 = 0.650;
const PEAK_DECAY_PER_SEC: f32 = 0.58;
const ATTACK_RATE: f32 = 30.0;
const RELEASE_RATE: f32 = 6.5;

/// Maps normalized electronic gain (`0.0..=1.0`) monotonically onto `0..=22` Legato Linear rungs.
pub fn av850_gain_norm_to_step22(gain_norm: f32, muted: bool) -> u8 {
    let raw = (fin0(gain_norm).clamp(0.0, 1.0) * STR_AV850_LADDER_STEPS as f32).round() as i32;
    if muted {
        if raw > 0 {
            (raw - 7).max(1) as u8
        } else {
            0
        }
    } else {
        raw.clamp(0, STR_AV850_LADDER_STEPS) as u8
    }
}

/// Maps normalized electronic gain (`0.0..=1.0`) onto calibrated `-60.0..=0.0 dB`.
pub fn av850_gain_norm_to_db(gain_norm: f32, muted: bool) -> f32 {
    let base = -60.0 * (1.0 - fin0(gain_norm).clamp(0.0, 1.0));
    if muted {
        (base - 20.0).max(-60.0)
    } else {
        base
    }
}

/// Deterministic integer-snapped `1:1` physical-pixel geometry for the 1987 Sony STR-AV850 3-zone VFD.
/// Depends strictly on `(total_w, total_h, is_bare)` — zero audio dependence.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdStrAv850Geometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub z1_rect: [f32; 4],
    pub z2_rect: [f32; 4],
    pub z3_rect: [f32; 4],
    /// `[x0, y0, x1, y1]` for `[SURROUND]`, `[DBFB]`, `[LEGATO LINEAR]` inside `z2_rect`.
    pub stencil_boxes: [[f32; 4]; 3],
    pub z2_digit_rect: [f32; 4],
    pub z2_tele_cy: f32,
}

impl VfdStrAv850Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);
        let top_strip_h = ((hf * if is_bare { 0.105 } else { 0.160 }).round() as u32).clamp(22, 86);
        let bot_strip_h = ((hf * if is_bare { 0.085 } else { 0.125 }).round() as u32).clamp(18, 68);
        let body_y0 = top_strip_h as f32;
        let body_h = th.saturating_sub(top_strip_h + bot_strip_h).max(80) as f32;

        let pad_x = ((wf * if is_bare { 0.025 } else { 0.022 }).round() as u32).clamp(8, 84);
        let gap_z = ((wf * 0.018).round() as u32).clamp(6, 48);
        let inner_w = tw.saturating_sub(2 * pad_x + 2 * gap_z).max(200);
        let z1_w = (((inner_w as f32 * 0.365) / 7.0).floor() as u32 * 7).max(70);
        let z3_w = (((inner_w as f32 * 0.255) / 22.0).floor() as u32 * 22).max(66);
        let z2_w = inner_w.saturating_sub(z1_w + z3_w).max(64);
        let z1_x0 = pad_x as f32;
        let z2_x0 = (pad_x + z1_w + gap_z) as f32;
        let z3_x0 = (pad_x + z1_w + gap_z + z2_w + gap_z) as f32;

        let z2_wf = z2_w as f32;
        let pad_d = (z2_wf * 0.03).round().max(3.0);
        let dig_y0 = (body_y0 + body_h * 0.06).round();
        let dig_h = (body_h * 0.44).round().max(24.0);
        let z2_digit_rect = [z2_x0 + pad_d, dig_y0, (z2_wf - 2.0 * pad_d).max(40.0), dig_h];
        let z2_tele_cy = (body_y0 + body_h * 0.625).round();

        let st_y0 = (body_y0 + body_h * 0.74).round();
        let st_y1 = (body_y0 + body_h * 0.96).round().max(st_y0 + 12.0);
        let st_gap = (z2_wf * 0.025).round().max(3.0);
        let st_avail = (z2_wf - 2.0 * pad_d - 2.0 * st_gap).max(48.0);
        let w_surr = (st_avail * 0.31).round();
        let w_dbfb = (st_avail * 0.21).round();
        let w_leg = (st_avail - w_surr - w_dbfb).max(18.0);
        let sx0 = (z2_x0 + pad_d).round();
        let sx1 = (sx0 + w_surr + st_gap).round();
        let sx2 = (sx1 + w_dbfb + st_gap).round();
        let stencil_boxes = [
            [sx0, st_y0, sx0 + w_surr, st_y1],
            [sx1, st_y0, sx1 + w_dbfb, st_y1],
            [sx2, st_y0, sx2 + w_leg, st_y1],
        ];

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            top_strip_h,
            bot_strip_h,
            z1_rect: [z1_x0, body_y0, z1_w as f32, body_h],
            z2_rect: [z2_x0, body_y0, z2_wf, body_h],
            z3_rect: [z3_x0, body_y0, z3_w as f32, body_h],
            stencil_boxes,
            z2_digit_rect,
            z2_tele_cy,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdStrAv850Uniform {
    pub canvas: [f32; 4],        // [tw, th, top_h, bot_h]
    pub z1_rect: [f32; 4],       // Left: 7-band spectrum analyzer
    pub z2_rect: [f32; 4],       // Center: Quartz synthesizer + stream telemetry + stencils
    pub z3_rect: [f32; 4],       // Right: 22-step Legato Linear volume ladder
    pub z2_digit_rect: [f32; 4], // 8-char 14-seg digit bay inside z2_rect
    pub optics: [f32; 4],        // [dimmer_gain, dbfb_boost, silent_gate, punch]
    pub panel_a: [f32; 4],       // [input_idx, surr_mode, dbfb_on_01, muted_01]
    pub panel_b: [f32; 4],       // [vol_norm, vol_steps_22, bass_db, treble_db]
    pub tuner_info: [f32; 4],    // [tuner_is_am_01, tuner_preset_idx, dot_mask_f32, memory_armed_01]
    pub digits_a: [u32; 4],      // chars 0..4 (ASCII uppercase / digits)
    pub digits_b: [u32; 4],      // chars 4..8
    pub stencil_boxes: [[f32; 4]; 3],
    pub levels_7: [[f32; 4]; 2],
    pub peaks_7: [[f32; 4]; 2],
}

impl Default for VfdStrAv850Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct InkCacheKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) input_idx: u8,
    pub(super) surr_mode: u8,
    pub(super) dbfb_on: bool,
    pub(super) muted: bool,
    pub(super) speakers_a: bool,
    pub(super) speakers_b: bool,
    pub(super) bass_db: i8,
    pub(super) treble_db: i8,
    pub(super) vol_step22: u8,
    pub(super) tuner_is_am: bool,
    pub(super) tuner_preset_idx: u8,
    pub(super) tuner_freq_khz: u32,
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

/// Formats the 8-character primary 14-segment Zone 2 vacuum display + decimal dot bitmask.
pub(super) fn pack_zone2_digits(
    input_idx: u8,
    tuner_is_am: bool,
    tuner_freq_khz: u32,
    sr_hz: u32,
    muted: bool,
) -> ([u32; 4], [u32; 4], u32) {
    let (txt, dots): (String, u32) = if muted {
        ("MUTE-20 ".to_string(), 0)
    } else if input_idx == 7 {
        if tuner_is_am {
            (format!("AM {:>4} ", tuner_freq_khz.clamp(530, 1710)), 0)
        } else {
            let tenths = ((tuner_freq_khz.clamp(87_500, 108_000) + 50) / 100) as u32;
            let whole = tenths / 10;
            let frac = tenths % 10;
            (format!("FM {:>3}{} ", whole, frac), 1u32 << 5)
        }
    } else {
        let khz_tenths = ((sr_hz.max(8_000) + 50) / 100) as u32;
        let whole = khz_tenths / 10;
        let frac = khz_tenths % 10;
        let tag = match input_idx {
            0 => "V1",
            1 => "V2",
            2 => "TV",
            3 => "CD",
            4 => "T1",
            5 => "DT",
            _ => "PH",
        };
        if whole >= 100 {
            (format!("{tag} {:>3}K ", whole), 0)
        } else {
            (format!("{tag} {:>2}{}K ", whole, frac), 1u32 << 4)
        }
    };
    let mut bytes = [b' '; 8];
    for (i, b) in txt.bytes().take(8).enumerate() {
        bytes[i] = b.to_ascii_uppercase();
    }
    let da = [bytes[0] as u32, bytes[1] as u32, bytes[2] as u32, bytes[3] as u32];
    let db = [bytes[4] as u32, bytes[5] as u32, bytes[6] as u32, bytes[7] as u32];
    (da, db, dots)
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
    let tilt = 0.96 + (bi as f32 / 6.0) * 0.36;
    ((pk * 0.64 + (sum / n.max(1) as f32) * 0.36).max(cqt_pk * 0.88) * tilt * 1.18).clamp(0.0, 1.0)
}

/// Zero-allocation 7-band Sony STR-AV850 audio ballistics locked strictly to `0.0` in silence.
#[derive(Clone, Copy, Debug)]
pub struct StrAv850AudioState {
    pub levels: [f32; STR_AV850_NUM_BANDS],
    pub peaks: [f32; STR_AV850_NUM_BANDS],
    pub timers: [f32; STR_AV850_NUM_BANDS],
    pub punch: f32,
    pub silent_gate: f32,
    pub bounce_energy: f32,
}

impl Default for StrAv850AudioState {
    fn default() -> Self {
        Self {
            levels: [0.0; STR_AV850_NUM_BANDS],
            peaks: [0.0; STR_AV850_NUM_BANDS],
            timers: [0.0; STR_AV850_NUM_BANDS],
            punch: 0.0,
            silent_gate: 0.0,
            bounce_energy: 0.0,
        }
    }
}

impl StrAv850AudioState {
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
            controller::damp_slice_f32(&mut self.levels, damp);
            controller::damp_slice_f32(&mut self.peaks, damp);
            controller::damp_slice_f32(&mut self.timers, damp);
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
        for (i, &fc) in STR_AV850_BANDS_7_HZ.iter().enumerate() {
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
                let tilt = 0.94 + (i as f32 / 6.0) * 0.16;
                ((rta * 0.86 + cqt_v * 0.22) * tilt).clamp(0.0, 1.0)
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
            sum_e += self.levels[i];
        }
        self.silent_gate += (1.0 - self.silent_gate) * 0.65;
        self.bounce_energy += ((sum_e / 7.0).clamp(0.0, 1.0) - self.bounce_energy) * 0.28;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn av850_bands_and_legato_ladder_are_exact() {
        assert_eq!(STR_AV850_BANDS_7_HZ, [63.0, 160.0, 400.0, 1000.0, 2500.0, 6300.0, 16_000.0]);
        assert_eq!(av850_gain_norm_to_step22(0.0, false), 0);
        assert_eq!(av850_gain_norm_to_step22(1.0, false), 22);
        let mut prev = 0u8;
        for i in 0..=44 {
            let cur = av850_gain_norm_to_step22(i as f32 / 44.0, false);
            assert!(cur >= prev);
            prev = cur;
        }
        assert!(av850_gain_norm_to_step22(0.75, true) < av850_gain_norm_to_step22(0.75, false));
        assert_eq!(av850_gain_norm_to_db(1.0, false), 0.0);
        assert_eq!(av850_gain_norm_to_db(0.0, false), -60.0);
    }

    #[test]
    fn av850_audio_state_drops_strictly_to_zero_on_silence() {
        let mut st = StrAv850AudioState::default();
        let mut hot = AudioFrameSnapshot::default();
        hot.iso31_mid = [0.65; 31];
        hot.transient_punch = 0.7;
        for _ in 0..12 {
            st.step_audio(&hot, 1.0 / 60.0);
        }
        assert!(st.silent_gate > 0.9 && st.levels[0] > 0.3);
        let silent = AudioFrameSnapshot::default();
        for _ in 0..30 {
            st.step_audio(&silent, 1.0 / 60.0);
        }
        assert_eq!(st.silent_gate, 0.0);
        assert_eq!(st.bounce_energy, 0.0);
        assert_eq!(st.levels, [0.0; 7]);
        assert_eq!(st.peaks, [0.0; 7]);
    }
}
