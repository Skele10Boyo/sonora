use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller;

pub const STR_D1011S_NUM_BANDS: usize = 9;
pub const STR_D1011S_NUM_SEGS: i32 = 16;

/// Exact 1993 Sony STR-D1011S 9-band ISO spectrum analyzer center frequencies (Hz).
pub const STR_D1011S_BANDS_9_HZ: [f32; STR_D1011S_NUM_BANDS] = [
    40.0, 80.0, 160.0, 315.0, 630.0, 1250.0, 2500.0, 5000.0, 10_000.0,
];
pub const STR_D1011S_BAND_LABELS: [&str; STR_D1011S_NUM_BANDS] = [
    "40", "80", "160", "315", "630", "1.25k", "2.5k", "5k", "10k",
];
pub const STR_D1011S_INPUT_LABELS: [&str; 8] = [
    "VIDEO 1",
    "VIDEO 2",
    "LD / TV",
    "CD",
    "TAPE / MD",
    "DAT",
    "TUNER",
    "PHONO",
];
pub const STR_D1011S_INPUT_SHORT: [&str; 8] = [
    "VIDEO 1", "VIDEO 2", "LD / TV", "CD", "TAPE/MD", "DAT", "TUNER", "PHONO",
];
pub const STR_D1011S_PRO_LOGIC_LABELS: [&str; 7] = [
    "2CH STEREO",
    "PRO LOGIC NORMAL",
    "PRO LOGIC WIDE",
    "PRO LOGIC PHANTOM",
    "3CH LOGIC",
    "HALL",
    "THEATER",
];
pub const STR_D1011S_PRO_LOGIC_SHORT: [&str; 7] = [
    "2CH", "NORMAL", "WIDE", "PHANTOM", "3CH", "HALL", "THEATER",
];
pub const STR_D1011S_FM_PRESETS_MHZ: [f32; 10] = [
    88.1, 91.5, 98.7, 100.3, 101.9, 103.5, 104.7, 105.9, 106.7, 107.9,
];
pub const STR_D1011S_AM_PRESETS_KHZ: [u32; 10] = [
    590, 660, 770, 880, 1010, 1130, 1280, 1410, 1520, 1650,
];

const PEAK_HOLD_SEC: f32 = 0.650;
const PEAK_DECAY_PER_SEC: f32 = 0.58;
const ATTACK_RATE: f32 = 30.0;
const RELEASE_RATE: f32 = 6.5;

/// Active speaker channel flags `[L, C, R, S]` for each of the 7 Pro-Logic surround modes.
pub const fn d1011s_pro_logic_spk_mask(mode: u8) -> [bool; 4] {
    match mode {
        0 => [true, false, true, false], // 2CH STEREO
        1 => [true, true, true, true],   // PRO LOGIC NORMAL
        2 => [true, true, true, true],   // PRO LOGIC WIDE
        3 => [true, false, true, true],  // PRO LOGIC PHANTOM
        4 => [true, true, true, false],  // 3CH LOGIC
        5 => [true, false, true, true],  // HALL
        _ => [true, true, true, true],   // THEATER
    }
}

/// Maps normalized motorized gain (`0.0..=1.0`) onto calibrated `-60.0..=0.0 dB`.
pub fn d1011s_gain_norm_to_db(gain_norm: f32, muted: bool) -> f32 {
    let base = -60.0 * (1.0 - fin0(gain_norm).clamp(0.0, 1.0));
    if muted {
        (base - 20.0).max(-60.0)
    } else {
        base
    }
}

/// Evaluates analytical combined `BASS` + `TREBLE` + `DBFB` shelf contour in dB (`-12..=12`).
pub fn d1011s_eval_shelf_db(
    freq_hz: f32,
    bass_db: f32,
    treble_db: f32,
    dbfb_mode: u8,
    dbfb_level: f32,
) -> f32 {
    let f = freq_hz.clamp(20.0, 20_000.0);
    // Smooth analog shelving curves centered at 95 Hz (Bass), 65 Hz (DBFB), and 3.8 kHz (Treble).
    let low_w = 1.0 / (1.0 + (f / 145.0).powf(1.9));
    let dbfb_w = 1.0 / (1.0 + (f / 92.0).powf(2.4));
    let high_w = 1.0 / (1.0 + (3200.0 / f).powf(1.9));
    let dbfb_db = match dbfb_mode {
        0 => 0.0,
        1 => 5.0 * fin0(dbfb_level).clamp(0.0, 1.0),
        _ => 10.0 * fin0(dbfb_level).clamp(0.0, 1.0),
    };
    fin0(bass_db * low_w + dbfb_db * dbfb_w + treble_db * high_w).clamp(-12.0, 12.0)
}

/// Deterministic integer-snapped `1:1` physical-pixel geometry for the 1993 Sony STR-D1011S VFD.
/// Depends strictly on `(total_w, total_h, is_bare)` — zero audio dependence.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdStrD1011SGeometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub z1_rect: [f32; 4],
    pub z2_rect: [f32; 4],
    pub z2_digit_rect: [f32; 4],
    pub z2_tele_cy: f32,
    /// `[x0, y0, x1, y1]` for `[L, C, R, S]` speaker topology icons inside `z2_rect`.
    pub spk_boxes: [[f32; 4]; 4],
    /// `[x0, y0, x1, y1]` for `[DOLBY SURROUND PRO LOGIC, DBFB]` badges inside `z2_rect`.
    pub stencil_boxes: [[f32; 4]; 2],
}

impl VfdStrD1011SGeometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);
        let top_strip_h = ((hf * if is_bare { 0.110 } else { 0.165 }).round() as u32).clamp(24, 96);
        let bot_strip_h = ((hf * if is_bare { 0.095 } else { 0.135 }).round() as u32).clamp(20, 82);
        let body_y0 = top_strip_h as f32;
        let body_h = th.saturating_sub(top_strip_h + bot_strip_h).max(80) as f32;

        let pad_x = ((wf * if is_bare { 0.025 } else { 0.022 }).round() as u32).clamp(8, 84);
        let gap_z = ((wf * 0.022).round() as u32).clamp(6, 56);
        let inner_w = tw.saturating_sub(2 * pad_x + gap_z).max(200);
        let z1_w = (((inner_w as f32 * 0.525) / 9.0).floor() as u32 * 9).max(90);
        let z2_w = inner_w.saturating_sub(z1_w).max(90);
        let z1_x0 = pad_x as f32;
        let z2_x0 = (pad_x + z1_w + gap_z) as f32;
        let z2_wf = z2_w as f32;

        // Zone 2 splits horizontally into Speaker Topology (left 38%) and Telemetry/Badges (right 62%).
        let sub_gap = (z2_wf * 0.032).round().max(4.0);
        let spk_w = (z2_wf * 0.37).floor().max(52.0);
        let info_x0 = (z2_x0 + spk_w + sub_gap).round();
        let info_w = (z2_wf - spk_w - sub_gap).max(56.0);

        let sg = (spk_w * 0.055).round().max(2.0);
        let box_w = ((spk_w - 2.0 * sg) / 3.0).floor().max(12.0);
        let row_gap = (body_h * 0.09).round().max(4.0);
        let row_h = ((body_h * 0.80 - row_gap) * 0.5).floor().max(18.0);
        let top_y0 = (body_y0 + body_h * 0.10).round();
        let bot_y0 = (top_y0 + row_h + row_gap).round();
        let spk_grid_w = box_w * 3.0 + sg * 2.0;
        let spk_x_base = (z2_x0 + (spk_w - spk_grid_w) * 0.5).round();
        let s_w = (box_w * 1.48).round().min(spk_grid_w);
        let s_x0 = (spk_x_base + (spk_grid_w - s_w) * 0.5).round();
        let spk_boxes = [
            [spk_x_base, top_y0, spk_x_base + box_w, top_y0 + row_h],
            [
                spk_x_base + box_w + sg,
                top_y0,
                spk_x_base + box_w * 2.0 + sg,
                top_y0 + row_h,
            ],
            [
                spk_x_base + (box_w + sg) * 2.0,
                top_y0,
                spk_x_base + (box_w + sg) * 2.0 + box_w,
                top_y0 + row_h,
            ],
            [s_x0, bot_y0, s_x0 + s_w, bot_y0 + row_h],
        ];

        let dig_y0 = (body_y0 + body_h * 0.08).round();
        let dig_h = (body_h * 0.36).round().max(22.0);
        let z2_digit_rect = [info_x0, dig_y0, info_w, dig_h];
        let z2_tele_cy = (body_y0 + body_h * 0.57).round();

        let st_y0 = (body_y0 + body_h * 0.69).round();
        let st_y1 = (body_y0 + body_h * 0.95).round().max(st_y0 + 14.0);
        let st_gap = (info_w * 0.032).round().max(3.0);
        let st_avail = (info_w - st_gap).max(40.0);
        let w_pl = (st_avail * 0.68).round();
        let w_dbfb = (st_avail - w_pl).max(16.0);
        let stencil_boxes = [
            [info_x0, st_y0, info_x0 + w_pl, st_y1],
            [info_x0 + w_pl + st_gap, st_y0, info_x0 + w_pl + st_gap + w_dbfb, st_y1],
        ];

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            top_strip_h,
            bot_strip_h,
            z1_rect: [z1_x0, body_y0, z1_w as f32, body_h],
            z2_rect: [z2_x0, body_y0, z2_wf, body_h],
            z2_digit_rect,
            z2_tele_cy,
            spk_boxes,
            stencil_boxes,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdStrD1011SUniform {
    pub canvas: [f32; 4],        // [tw, th, top_h, bot_h]
    pub z1_rect: [f32; 4],       // Left: 9-band ISO spectrum analyzer + shelf curve
    pub z2_rect: [f32; 4],       // Right: Pro-Logic speaker topology + telemetry bay
    pub z2_digit_rect: [f32; 4], // 8-char 14-segment alphanumeric readout
    pub optics: [f32; 4],        // [dimmer_gain, dbfb_level, silent_gate, punch]
    pub panel_a: [f32; 4],       // [input_idx, pro_logic_mode, dbfb_mode, muted_01]
    pub panel_b: [f32; 4],       // [vol_norm, bass_db, treble_db, test_tone_01]
    pub tuner_info: [f32; 4],    // [tuner_is_am_01, tuner_preset_idx, dot_mask_f32, memory_armed_01]
    pub spk_flags: [f32; 4],     // [l_on, c_on, r_on, s_on]
    pub spk_levels: [f32; 4],    // [l_lvl, c_lvl, r_lvl, s_lvl]
    pub digits_a: [u32; 4],      // chars 0..4
    pub digits_b: [u32; 4],      // chars 4..8
    pub spk_boxes: [[f32; 4]; 4],
    pub stencil_boxes: [[f32; 4]; 2],
    pub levels_9: [[f32; 4]; 3],
    pub peaks_9: [[f32; 4]; 3],
    pub shelf_9: [[f32; 4]; 3],
}

impl Default for VfdStrD1011SUniform {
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
    pub(super) pro_logic_mode: u8,
    pub(super) dbfb_mode: u8,
    pub(super) muted: bool,
    pub(super) speakers_a: bool,
    pub(super) speakers_b: bool,
    pub(super) bass_q: i16,
    pub(super) treble_q: i16,
    pub(super) vol_db_q: i16,
    pub(super) delay_ms: u8,
    pub(super) rear_level_db: i8,
    pub(super) test_tone: bool,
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

/// Formats the 8-character primary 14-segment readout + decimal dot bitmask.
pub(super) fn pack_zone2_digits(
    input_idx: u8,
    tuner_is_am: bool,
    tuner_freq_khz: u32,
    sr_hz: u32,
    muted: bool,
    test_tone: bool,
) -> ([u32; 4], [u32; 4], u32) {
    let (txt, dots): (String, u32) = if muted {
        ("MUTE-20 ".to_string(), 0)
    } else if test_tone {
        ("TESTTONE".to_string(), 0)
    } else if input_idx == 6 {
        if tuner_is_am {
            (format!("AM {:>4} ", tuner_freq_khz.clamp(530, 1710)), 0)
        } else {
            let tenths = ((tuner_freq_khz.clamp(87_500, 108_000) + 50) / 100) as u32;
            (format!("FM {:>3}{} ", tenths / 10, tenths % 10), 1u32 << 5)
        }
    } else {
        let khz_tenths = ((sr_hz.max(8_000) + 50) / 100) as u32;
        let (whole, frac) = (khz_tenths / 10, khz_tenths % 10);
        let tag = match input_idx {
            0 => "V1",
            1 => "V2",
            2 => "LD",
            3 => "CD",
            4 => "TP",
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
    (
        [bytes[0] as u32, bytes[1] as u32, bytes[2] as u32, bytes[3] as u32],
        [bytes[4] as u32, bytes[5] as u32, bytes[6] as u32, bytes[7] as u32],
        dots,
    )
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
    let tilt = 0.96 + (bi as f32 / 8.0) * 0.34;
    ((pk * 0.64 + (sum / n.max(1) as f32) * 0.36).max(cqt_pk * 0.88) * tilt * 1.18).clamp(0.0, 1.0)
}

/// Zero-allocation 9-band Sony STR-D1011S audio + Pro-Logic matrix ballistics locked to `0.0` in silence.
#[derive(Clone, Copy, Debug)]
pub struct StrD1011SAudioState {
    pub levels: [f32; STR_D1011S_NUM_BANDS],
    pub peaks: [f32; STR_D1011S_NUM_BANDS],
    pub timers: [f32; STR_D1011S_NUM_BANDS],
    pub spk_levels: [f32; 4],
    pub punch: f32,
    pub silent_gate: f32,
    pub bounce_energy: f32,
}

impl Default for StrD1011SAudioState {
    fn default() -> Self {
        Self {
            levels: [0.0; STR_D1011S_NUM_BANDS],
            peaks: [0.0; STR_D1011S_NUM_BANDS],
            timers: [0.0; STR_D1011S_NUM_BANDS],
            spk_levels: [0.0; 4],
            punch: 0.0,
            silent_gate: 0.0,
            bounce_energy: 0.0,
        }
    }
}

impl StrD1011SAudioState {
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
            controller::damp_slice_f32(&mut self.spk_levels, damp);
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
        for (i, &fc) in STR_D1011S_BANDS_9_HZ.iter().enumerate() {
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
                let tilt = 0.94 + (i as f32 / 8.0) * 0.18;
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
        // Derive Pro-Logic L, C, R, S channel energy from stereo RMS + difference signal.
        let (mut sq_l, mut sq_r, mut sq_s) = (0.0_f32, 0.0_f32, 0.0_f32);
        for i in 0..512 {
            let l = fin0(snap.pcm_lr[i][0]);
            let r = fin0(snap.pcm_lr[i][1]);
            sq_l += l * l;
            sq_r += r * r;
            let d = (l - r) * 0.707;
            sq_s += d * d;
        }
        let avg_band = (sum_e / 9.0).clamp(0.0, 1.0);
        let l_t = (sq_l / 512.0).sqrt().mul_add(1.85, avg_band * 0.25).clamp(0.0, 1.0);
        let r_t = (sq_r / 512.0).sqrt().mul_add(1.85, avg_band * 0.25).clamp(0.0, 1.0);
        let c_t = ((l_t + r_t) * 0.45 + avg_band * 0.30).clamp(0.0, 1.0);
        let s_t = (sq_s / 512.0).sqrt().mul_add(2.15, avg_band * 0.18).clamp(0.0, 1.0);
        for (cur, tgt) in self.spk_levels.iter_mut().zip([l_t, c_t, r_t, s_t]) {
            let nv = (*cur + (tgt - *cur) * if tgt >= *cur { atk } else { rel }).clamp(0.0, 1.0);
            *cur = if nv < 1.0e-4 { 0.0 } else { nv };
        }
        self.silent_gate += (1.0 - self.silent_gate) * 0.65;
        self.bounce_energy += (avg_band - self.bounce_energy) * 0.28;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn d1011s_bands_pro_logic_masks_and_shelf_curve_are_exact() {
        assert_eq!(
            STR_D1011S_BANDS_9_HZ,
            [40.0, 80.0, 160.0, 315.0, 630.0, 1250.0, 2500.0, 5000.0, 10_000.0]
        );
        assert_eq!(d1011s_pro_logic_spk_mask(0), [true, false, true, false]);
        assert_eq!(d1011s_pro_logic_spk_mask(1), [true, true, true, true]);
        assert_eq!(d1011s_pro_logic_spk_mask(3), [true, false, true, true]);
        assert_eq!(d1011s_pro_logic_spk_mask(4), [true, true, true, false]);
        assert_eq!(d1011s_gain_norm_to_db(1.0, false), 0.0);
        assert_eq!(d1011s_gain_norm_to_db(0.0, false), -60.0);
        assert!(d1011s_gain_norm_to_db(0.75, true) < d1011s_gain_norm_to_db(0.75, false));
        let lo_boost = d1011s_eval_shelf_db(40.0, 4.0, -2.0, 2, 0.8);
        let hi_cut = d1011s_eval_shelf_db(10_000.0, 4.0, -2.0, 2, 0.8);
        assert!(lo_boost > 8.0 && hi_cut < -1.0);
        assert_eq!(std::mem::size_of::<VfdStrD1011SUniform>() % 16, 0);
    }

    #[test]
    fn d1011s_audio_state_drops_strictly_to_zero_on_silence() {
        let mut st = StrD1011SAudioState::default();
        let mut hot = AudioFrameSnapshot::default();
        hot.iso31_mid = [0.65; 31];
        hot.transient_punch = 0.7;
        for _ in 0..12 {
            st.step_audio(&hot, 1.0 / 60.0);
        }
        assert!(st.silent_gate > 0.9 && st.levels[0] > 0.3 && st.spk_levels[1] > 0.2);
        let silent = AudioFrameSnapshot::default();
        for _ in 0..30 {
            st.step_audio(&silent, 1.0 / 60.0);
        }
        assert_eq!(st.silent_gate, 0.0);
        assert_eq!(st.bounce_energy, 0.0);
        assert_eq!(st.levels, [0.0; 9]);
        assert_eq!(st.peaks, [0.0; 9]);
        assert_eq!(st.spk_levels, [0.0; 4]);
    }
}
