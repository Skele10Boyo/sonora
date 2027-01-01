use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller;

pub const MHC99_NUM_BANDS: usize = 15;
pub const MHC99_NUM_SEGS: i32 = 20;
pub const MHC99_WATERFALL_SLICES: usize = 8;

/// Exact 1995 Sony MHC-99ES 15-band graphic spectrum analyzer center frequencies (Hz).
pub const MHC99_BANDS_15_HZ: [f32; MHC99_NUM_BANDS] = [
    31.5, 50.0, 80.0, 125.0, 200.0, 315.0, 500.0, 800.0, 1250.0, 2000.0, 3150.0, 5000.0, 8000.0,
    12_500.0, 16_000.0,
];
pub const MHC99_BAND_LABELS: [&str; MHC99_NUM_BANDS] = [
    "31.5", "50", "80", "125", "200", "315", "500", "800", "1.25k", "2k", "3.15k", "5k", "8k",
    "12.5k", "16k",
];
pub const MHC99_INPUT_LABELS: [&str; 5] = ["CD", "TUNER", "TAPE A/B", "MD / VIDEO", "PHONO"];
pub const MHC99_INPUT_SHORT: [&str; 5] = ["CD", "TUNER", "TAPE A/B", "MD/VIDEO", "PHONO"];
pub const MHC99_VFD_VIEW_LABELS: [&str; 3] = [
    "3D WATERFALL + RTA",
    "15-BAND PEAK HOLD",
    "BI-AMP CROSSOVER MATRIX",
];
pub const MHC99_VFD_VIEW_SHORT: [&str; 3] = ["3D WATERFALL", "15-BAND RTA", "BI-AMP MATRIX"];
pub const MHC99_GROOVE_DBFB_LABELS: [&str; 4] = [
    "FLAT / SOURCE DIRECT",
    "DBFB NORMAL",
    "DBFB HIGH",
    "GROOVE EXTREME",
];
pub const MHC99_GROOVE_DBFB_SHORT: [&str; 4] = ["FLAT", "DBFB NORM", "DBFB HIGH", "GROOVE"];
pub const MHC99_SURROUND_LABELS: [&str; 4] = ["OFF", "HALL", "JAZZ CLUB", "LIVE ARENA"];
pub const MHC99_PFILE_NAMES: [&str; 5] = [
    "P1 ROCK",
    "P2 POP",
    "P3 JAZZ",
    "P4 CLASSIC",
    "P5 GROOVE",
];
pub const MHC99_PFILE_CURVES_15: [[f32; MHC99_NUM_BANDS]; 5] = [
    [4.0, 5.0, 4.0, 2.0, 0.0, -1.5, -2.0, -1.0, 1.0, 2.5, 4.0, 5.0, 5.0, 4.0, 3.0],
    [1.0, 2.5, 3.5, 2.0, 0.5, 0.0, 0.5, 1.5, 2.5, 3.0, 2.5, 2.0, 2.5, 2.0, 1.5],
    [2.0, 3.0, 2.5, 1.5, 0.5, 0.0, -0.5, 0.5, 1.5, 2.0, 2.5, 3.0, 2.5, 1.5, 1.0],
    [1.5, 2.0, 1.5, 0.5, 0.0, 0.0, 0.0, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 2.5, 2.0],
    [6.0, 7.5, 6.5, 4.0, 1.5, -1.0, -2.0, -1.0, 0.5, 2.0, 3.5, 4.5, 5.5, 5.0, 4.0],
];
pub const MHC99_FM_PRESETS_MHZ: [f32; 5] = [88.1, 91.5, 98.7, 101.9, 106.7];
pub const MHC99_AM_PRESETS_KHZ: [u32; 5] = [660, 880, 1010, 1280, 1520];

const PEAK_HOLD_SEC: f32 = 0.650;
const PEAK_DECAY_PER_SEC: f32 = 0.56;
const WATERFALL_PUSH_SEC: f32 = 0.032;
const ATTACK_RATE: f32 = 30.0;
const RELEASE_RATE: f32 = 6.2;

/// Maps normalized motorized gain (`0.0..=1.0`) onto calibrated `-60.0..=0.0 dB`.
pub fn mhc99_gain_norm_to_db(gain_norm: f32, muted: bool) -> f32 {
    let base = -60.0 * (1.0 - fin0(gain_norm).clamp(0.0, 1.0));
    if muted {
        (base - 20.0).max(-60.0)
    } else {
        base
    }
}

/// Evaluates combined 15-band GEQ + Bass/Treble shelves + DBFB/GROOVE contour normalized to `[-1.0..=1.0]`.
pub fn mhc99_eval_eq_contour_15(
    geq_on: bool,
    geq_15_db: &[f32; MHC99_NUM_BANDS],
    bass_db: f32,
    treble_db: f32,
    groove_dbfb_mode: u8,
) -> [f32; MHC99_NUM_BANDS] {
    let mut out = [0.0_f32; MHC99_NUM_BANDS];
    for (i, &hz) in MHC99_BANDS_15_HZ.iter().enumerate() {
        let low_w = 1.0 / (1.0 + (hz / 145.0).powf(1.9));
        let dbfb_w = 1.0 / (1.0 + (hz / 96.0).powf(2.3));
        let high_w = 1.0 / (1.0 + (3200.0 / hz).powf(1.9));
        let pres_w = 1.0 / (1.0 + (5200.0 / hz).powf(2.0));
        let mode_db = match groove_dbfb_mode {
            1 => 4.5 * dbfb_w,
            2 => 8.0 * dbfb_w,
            3 => 10.5 * dbfb_w + 3.5 * pres_w,
            _ => 0.0,
        };
        let geq_db = if geq_on { fin0(geq_15_db[i]) } else { 0.0 };
        let total = geq_db + fin0(bass_db) * low_w + fin0(treble_db) * high_w + mode_db;
        out[i] = (fin0(total) / 12.0).clamp(-1.0, 1.0);
    }
    out
}

/// Deterministic integer-snapped `1:1` physical-pixel layout for the Sony MHC-99ES VFD.
/// Depends strictly on `(total_w, total_h, is_bare)` — zero audio dependence.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdMhc99EsGeometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub main_rect: [f32; 4],
    pub side_rect: [f32; 4],
    pub hdr_digit_rect: [f32; 4],
    /// `[0] = HIGH`, `[1] = LOW` vertical bi-amp meter boxes (`[x0, y0, x1, y1]`).
    pub bi_amp_bars: [[f32; 4]; 2],
    /// `[0] = BI-AMP`, `[1] = DBFB/GROOVE`, `[2] = SURROUND` (`[x0, y0, x1, y1]`).
    pub stencil_boxes: [[f32; 4]; 3],
}

impl VfdMhc99EsGeometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);
        let top_strip_h = ((hf * if is_bare { 0.115 } else { 0.165 }).round() as u32).clamp(26, 108);
        let bot_strip_h = ((hf * if is_bare { 0.085 } else { 0.125 }).round() as u32).clamp(20, 84);
        let body_y0 = top_strip_h as f32;
        let body_h = th.saturating_sub(top_strip_h + bot_strip_h).max(90) as f32;

        let pad_x = ((wf * if is_bare { 0.022 } else { 0.020 }).round() as u32).clamp(8, 84);
        let gap_z = ((wf * 0.020).round() as u32).clamp(6, 56);
        let inner_w = tw.saturating_sub(2 * pad_x + gap_z).max(220);
        let main_w = (((inner_w as f32 * 0.745) / 15.0).floor() as u32 * 15).max(150);
        let side_w = inner_w.saturating_sub(main_w).max(60);
        let main_x0 = pad_x as f32;
        let side_x0 = (pad_x + main_w + gap_z) as f32;
        let side_wf = side_w as f32;

        // Top 8-char 14-segment vacuum readout centered inside the top ribbon.
        let dig_h = ((top_strip_h as f32) * 0.64).round().clamp(14.0, 56.0);
        let dig_w = (wf * 0.28).round().clamp(96.0, 460.0);
        let dig_x0 = ((wf - dig_w) * 0.50).round();
        let dig_y0 = (((top_strip_h as f32) - dig_h) * 0.50).round();

        // Side bay: upper dual Bi-Amp power bars (`HIGH` & `LOW`), lower 3 stacked stencil badges.
        let meter_y0 = (body_y0 + body_h * 0.13).round();
        let meter_h = (body_h * 0.44).round().max(32.0);
        let meter_gap = (side_wf * 0.14).round().max(6.0);
        let bar_w = ((side_wf - meter_gap * 3.0) * 0.5).floor().max(12.0);
        let bar_x0 = (side_x0 + meter_gap).round();
        let bar_x1 = (bar_x0 + bar_w + meter_gap).round();
        let bi_amp_bars = [
            [bar_x0, meter_y0, bar_x0 + bar_w, meter_y0 + meter_h],
            [bar_x1, meter_y0, bar_x1 + bar_w, meter_y0 + meter_h],
        ];

        let st_y0 = (body_y0 + body_h * 0.64).round();
        let st_bot = (body_y0 + body_h * 0.96).round().max(st_y0 + 36.0);
        let st_gap = (body_h * 0.025).round().max(3.0);
        let st_h = ((st_bot - st_y0 - 2.0 * st_gap) / 3.0).floor().max(10.0);
        let st_pad = (side_wf * 0.05).round().max(3.0);
        let stencil_boxes = [
            [side_x0 + st_pad, st_y0, side_x0 + side_wf - st_pad, st_y0 + st_h],
            [
                side_x0 + st_pad,
                st_y0 + st_h + st_gap,
                side_x0 + side_wf - st_pad,
                st_y0 + 2.0 * st_h + st_gap,
            ],
            [
                side_x0 + st_pad,
                st_y0 + 2.0 * (st_h + st_gap),
                side_x0 + side_wf - st_pad,
                st_y0 + 3.0 * st_h + 2.0 * st_gap,
            ],
        ];

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            top_strip_h,
            bot_strip_h,
            main_rect: [main_x0, body_y0, main_w as f32, body_h],
            side_rect: [side_x0, body_y0, side_wf, body_h],
            hdr_digit_rect: [dig_x0, dig_y0, dig_w, dig_h],
            bi_amp_bars,
            stencil_boxes,
        }
    }
}

/// 16-byte-aligned uniform buffer for the 3-plane Sony MHC-99ES VFD compute shader.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdMhc99EsUniform {
    pub canvas: [f32; 4],             // [tw, th, top_h, bot_h]
    pub main_rect: [f32; 4],          // 15-band 3D waterfall / RTA / crossover arena
    pub side_rect: [f32; 4],          // Bi-Amp power bars + status stencil bay
    pub hdr_digit_rect: [f32; 4],     // 8-char 14-segment top vacuum readout
    pub optics: [f32; 4],             // [dimmer_gain, groove_dbfb_mode, silent_gate, punch]
    pub panel_a: [f32; 4],            // [vfd_view, input_idx, surround_mode, muted_01]
    pub panel_b: [f32; 4],            // [vol_norm, geq_on_01, selected_band, pfile_idx]
    pub bi_amp: [f32; 4],             // [low_lvl, high_lvl, low_pk, high_pk]
    pub tuner_info: [f32; 4],         // [tuner_is_am_01, dot_mask_f32, eq_active_01, timer_on_01]
    pub digits_a: [u32; 4],           // chars 0..4
    pub digits_b: [u32; 4],           // chars 4..8
    pub bi_amp_bars: [[f32; 4]; 2],   // [0]=HIGH, [1]=LOW
    pub stencil_boxes: [[f32; 4]; 3], // [0]=BI-AMP, [1]=DBFB/GROOVE, [2]=SURROUND
    pub levels_15: [[f32; 4]; 4],
    pub peaks_15: [[f32; 4]; 4],
    pub eq_15: [[f32; 4]; 4],
    /// Chronological ring history ordered newest (`slice 0`) -> oldest (`slice 7`).
    pub waterfall_8x15: [[f32; 4]; 32],
}

impl Default for VfdMhc99EsUniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct InkCacheKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) vfd_view: u8,
    pub(super) input_idx: u8,
    pub(super) groove_dbfb_mode: u8,
    pub(super) surround_mode: u8,
    pub(super) pfile_idx: u8,
    pub(super) geq_on: bool,
    pub(super) muted: bool,
    pub(super) timer_on: bool,
    pub(super) vol_db_q: i16,
    pub(super) bass_q: i16,
    pub(super) treble_q: i16,
    pub(super) tuner_is_am: bool,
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

pub(super) fn pack_hdr_digits(
    input_idx: u8,
    tuner_is_am: bool,
    tuner_freq_khz: u32,
    sr_hz: u32,
    muted: bool,
    groove_dbfb_mode: u8,
) -> ([u32; 4], [u32; 4], u32) {
    let (txt, dots): (String, u32) = if muted {
        ("MUTE-20 ".to_string(), 0)
    } else if input_idx == 1 {
        if tuner_is_am {
            (format!("AM {:>4} ", tuner_freq_khz.clamp(530, 1710)), 0)
        } else {
            let tenths = (tuner_freq_khz.clamp(87_500, 108_000) + 50) / 100;
            (format!("FM {:>3}{} ", tenths / 10, tenths % 10), 1u32 << 5)
        }
    } else if groove_dbfb_mode == 3 && sr_hz < 8_000 {
        ("GROOVE  ".to_string(), 0)
    } else {
        let khz_tenths = (sr_hz.max(8_000) + 50) / 100;
        let (whole, frac) = (khz_tenths / 10, khz_tenths % 10);
        let tag = match input_idx {
            0 => "CD",
            2 => "TP",
            3 => "MD",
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
    let f_lo = fc * 0.78;
    let f_hi = (fc * 1.28).min(19_500.0);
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
    let tilt = 0.96 + (bi as f32 / (MHC99_NUM_BANDS - 1) as f32) * 0.38;
    ((pk * 0.64 + (sum / n.max(1) as f32) * 0.36).max(cqt_pk * 0.88) * tilt * 1.18).clamp(0.0, 1.0)
}

/// Zero-allocation 15-band Sony MHC-99ES audio + fixed 8-slice waterfall ring history.
#[derive(Clone, Copy, Debug)]
pub struct Mhc99EsAudioState {
    pub levels: [f32; MHC99_NUM_BANDS],
    pub peaks: [f32; MHC99_NUM_BANDS],
    pub timers: [f32; MHC99_NUM_BANDS],
    pub waterfall_ring: [[f32; MHC99_NUM_BANDS]; MHC99_WATERFALL_SLICES],
    pub ring_head: usize,
    slice_accum_sec: f32,
    pub bi_amp_low: f32,
    pub bi_amp_high: f32,
    pub bi_amp_peak_low: f32,
    pub bi_amp_peak_high: f32,
    bi_amp_timer_low: f32,
    bi_amp_timer_high: f32,
    pub punch: f32,
    pub silent_gate: f32,
    pub bounce_energy: f32,
}

impl Default for Mhc99EsAudioState {
    fn default() -> Self {
        Self {
            levels: [0.0; MHC99_NUM_BANDS],
            peaks: [0.0; MHC99_NUM_BANDS],
            timers: [0.0; MHC99_NUM_BANDS],
            waterfall_ring: [[0.0; MHC99_NUM_BANDS]; MHC99_WATERFALL_SLICES],
            ring_head: 0,
            slice_accum_sec: 0.0,
            bi_amp_low: 0.0,
            bi_amp_high: 0.0,
            bi_amp_peak_low: 0.0,
            bi_amp_peak_high: 0.0,
            bi_amp_timer_low: 0.0,
            bi_amp_timer_high: 0.0,
            punch: 0.0,
            silent_gate: 0.0,
            bounce_energy: 0.0,
        }
    }
}

impl Mhc99EsAudioState {
    pub fn pack_15(v: &[f32; MHC99_NUM_BANDS]) -> [[f32; 4]; 4] {
        [
            [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
            [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
            [fin0(v[8]), fin0(v[9]), fin0(v[10]), fin0(v[11])],
            [fin0(v[12]), fin0(v[13]), fin0(v[14]), 0.0],
        ]
    }

    pub fn pack_waterfall(&self) -> [[f32; 4]; 32] {
        let mut out = [[0.0_f32; 4]; 32];
        for age in 0..MHC99_WATERFALL_SLICES {
            let idx = (self.ring_head + MHC99_WATERFALL_SLICES - age) % MHC99_WATERFALL_SLICES;
            let p = Self::pack_15(&self.waterfall_ring[idx]);
            out[age * 4..age * 4 + 4].copy_from_slice(&p);
        }
        out
    }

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
            for row in &mut self.waterfall_ring {
                controller::damp_slice_f32(row, damp);
            }
            self.slice_accum_sec = 0.0;
            for v in [
                &mut self.bi_amp_low,
                &mut self.bi_amp_high,
                &mut self.bi_amp_peak_low,
                &mut self.bi_amp_peak_high,
                &mut self.bi_amp_timer_low,
                &mut self.bi_amp_timer_high,
                &mut self.punch,
                &mut self.silent_gate,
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
        for (i, &fc) in MHC99_BANDS_15_HZ.iter().enumerate() {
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
                let tilt = 0.96 + (i as f32 / (MHC99_NUM_BANDS - 1) as f32) * 0.24;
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

        // Push 3D waterfall slice on fixed cadence while keeping head synced to live levels.
        self.slice_accum_sec += dt;
        if self.slice_accum_sec >= WATERFALL_PUSH_SEC {
            self.slice_accum_sec -= WATERFALL_PUSH_SEC;
            self.ring_head = (self.ring_head + 1) % MHC99_WATERFALL_SLICES;
        }
        self.waterfall_ring[self.ring_head] = self.levels;

        // Bi-Amp crossover split: LOW woofer amp (31.5..315 Hz, bands 0..=5), HIGH mid/tweeter (500..16k, 6..=14).
        let (mut lo_sq, mut lo_pk) = (0.0_f32, 0.0_f32);
        for &lv in &self.levels[0..6] {
            lo_sq += lv * lv;
            lo_pk = lo_pk.max(lv);
        }
        let (mut hi_sq, mut hi_pk) = (0.0_f32, 0.0_f32);
        for &lv in &self.levels[6..15] {
            hi_sq += lv * lv;
            hi_pk = hi_pk.max(lv);
        }
        let low_t = ((lo_sq / 6.0).sqrt() * 0.65 + lo_pk * 0.45).clamp(0.0, 1.0);
        let high_t = ((hi_sq / 9.0).sqrt() * 0.65 + hi_pk * 0.45).clamp(0.0, 1.0);
        for (cur, pk, tm, tgt) in [
            (&mut self.bi_amp_low, &mut self.bi_amp_peak_low, &mut self.bi_amp_timer_low, low_t),
            (&mut self.bi_amp_high, &mut self.bi_amp_peak_high, &mut self.bi_amp_timer_high, high_t),
        ] {
            let nv = (*cur + (tgt - *cur) * if tgt >= *cur { atk } else { rel }).clamp(0.0, 1.0);
            *cur = if nv < 1.0e-4 { 0.0 } else { nv };
            if *cur >= *pk {
                *pk = *cur;
                *tm = PEAK_HOLD_SEC;
            } else if *tm > 0.0 {
                *tm = (*tm - dt).max(0.0);
            } else {
                *pk = (*pk - PEAK_DECAY_PER_SEC * dt).max(*cur);
            }
        }
        let avg_band = (sum_e / MHC99_NUM_BANDS as f32).clamp(0.0, 1.0);
        self.silent_gate += (1.0 - self.silent_gate) * 0.65;
        self.bounce_energy += (avg_band - self.bounce_energy) * 0.28;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mhc99_bands_contour_bi_amp_and_uniform_alignment_are_exact() {
        assert_eq!(
            MHC99_BANDS_15_HZ,
            [
                31.5, 50.0, 80.0, 125.0, 200.0, 315.0, 500.0, 800.0, 1250.0, 2000.0, 3150.0,
                5000.0, 8000.0, 12_500.0, 16_000.0
            ]
        );
        assert_eq!(MHC99_BAND_LABELS.len(), 15);
        assert_eq!(std::mem::size_of::<VfdMhc99EsUniform>() % 16, 0);
        assert_eq!(mhc99_gain_norm_to_db(1.0, false), 0.0);
        assert_eq!(mhc99_gain_norm_to_db(0.0, false), -60.0);
        assert!(mhc99_gain_norm_to_db(0.75, true) < mhc99_gain_norm_to_db(0.75, false));
        let groove = mhc99_eval_eq_contour_15(false, &[0.0; 15], 0.0, 0.0, 3);
        assert!(groove[0] > 0.7 && groove[13] > 0.2);
        let flat = mhc99_eval_eq_contour_15(false, &[4.0; 15], 0.0, 0.0, 0);
        assert!(flat.iter().all(|&v| v == 0.0));
    }

    #[test]
    fn mhc99_waterfall_ring_separates_bi_amp_and_drops_strictly_to_zero_on_silence() {
        let mut st = Mhc99EsAudioState::default();
        let mut bass = AudioFrameSnapshot::default();
        for b in 0..8 {
            bass.iso31_mid[b] = 0.75;
        }
        bass.transient_punch = 0.65;
        for _ in 0..16 {
            st.step_audio(&bass, 1.0 / 60.0);
        }
        assert!(st.bi_amp_low > st.bi_amp_high * 2.0, "bi-amp split failed: lo={} hi={}", st.bi_amp_low, st.bi_amp_high);
        assert!(st.waterfall_ring.iter().flatten().any(|&v| v > 0.25));
        let silent = AudioFrameSnapshot::default();
        for _ in 0..32 {
            st.step_audio(&silent, 1.0 / 60.0);
        }
        assert_eq!(st.silent_gate, 0.0);
        assert_eq!(st.bounce_energy, 0.0);
        assert_eq!(st.levels, [0.0; MHC99_NUM_BANDS]);
        assert_eq!(st.peaks, [0.0; MHC99_NUM_BANDS]);
        assert_eq!(st.bi_amp_low, 0.0);
        assert_eq!(st.bi_amp_high, 0.0);
        assert_eq!(st.bi_amp_peak_low, 0.0);
        assert_eq!(st.bi_amp_peak_high, 0.0);
        for slice in &st.waterfall_ring {
            assert_eq!(*slice, [0.0; MHC99_NUM_BANDS]);
        }
    }
}
