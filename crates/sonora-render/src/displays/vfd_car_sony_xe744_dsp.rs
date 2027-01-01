use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller;

pub const XE744_NUM_BANDS: usize = 9;
pub const XE744_NUM_SEGS: i32 = 18;

/// Exact 1993 Sony Mobile XE-744 9-band ISO graphic equalizer center frequencies (Hz).
pub const XE744_BANDS_9_HZ: [f32; XE744_NUM_BANDS] = [
    60.0, 120.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16_000.0,
];
pub const XE744_COL_LABELS: [&str; 10] = [
    "SUB", "60", "120", "250", "500", "1k", "2k", "4k", "8k", "16k",
];
pub const XE744_BAND_LABELS: [&str; XE744_NUM_BANDS] = [
    "60Hz", "120Hz", "250Hz", "500Hz", "1kHz", "2kHz", "4kHz", "8kHz", "16kHz",
];
pub const XE744_DISP_PATTERN_LABELS: [&str; 4] = [
    "BAR + PEAK HOLD",
    "MIRROR HORIZON",
    "FLOATING VALLEY",
    "EQ CURVE + RTA",
];
pub const XE744_DISP_PATTERN_SHORT: [&str; 4] = [
    "BAR+PEAK",
    "MIRROR",
    "VALLEY",
    "EQ+RTA",
];
pub const XE744_SUB_LPF_LABELS: [&str; 4] = [
    "LPF OFF",
    "70 Hz (-18 dB/oct)",
    "100 Hz (-18 dB/oct)",
    "150 Hz (-18 dB/oct)",
];
pub const XE744_SUB_LPF_SHORT: [&str; 4] = [
    "LPF OFF",
    "LPF 70Hz",
    "LPF 100Hz",
    "LPF 150Hz",
];
pub const XE744_SUB_LPF_CUTOFF_HZ: [f32; 4] = [0.0, 70.0, 100.0, 150.0];
pub const XE744_EQ_ROUTING_LABELS: [&str; 4] = [
    "EQ: F+R",
    "EQ: FRONT",
    "EQ: REAR",
    "EQ: OFF",
];
pub const XE744_PRESET_LABELS: [&str; 7] = [
    "POPS", "ROCK", "JAZZ", "VOCAL", "USER 1", "USER 2", "FLAT",
];
/// Authentic Sony Mobile XE-744 9-band preset EQ curves in dB (`[-12..+12]`).
pub const XE744_FACTORY_CURVES_9: [[f32; XE744_NUM_BANDS]; 7] = [
    [2.0, 3.0, 1.5, 0.0, -0.5, 1.5, 3.0, 3.5, 2.5],  // 0: POPS
    [5.0, 4.0, 1.0, -1.5, -2.5, -0.5, 2.5, 4.5, 5.0], // 1: ROCK
    [3.0, 2.5, 1.0, 0.0, -1.0, 0.5, 2.0, 2.5, 1.5],  // 2: JAZZ
    [-2.0, -1.0, 0.5, 2.5, 4.0, 3.5, 2.0, 0.0, -1.0], // 3: VOCAL
    [3.5, 2.0, 0.0, -1.0, 0.0, 1.0, 2.0, 3.0, 2.5],  // 4: USER 1 default
    [4.5, 3.5, 2.0, 0.0, -1.5, 0.5, 2.0, 3.5, 4.0],  // 5: USER 2 default
    [0.0; XE744_NUM_BANDS],                           // 6: FLAT
];

const PEAK_HOLD_SEC: f32 = 0.650;
const PEAK_DECAY_PER_SEC: f32 = 0.58;
const ATTACK_RATE: f32 = 30.0;
const RELEASE_RATE: f32 = 6.2;

/// 3rd-order Butterworth (`-18 dB/oct`) low-pass magnitude at `freq_hz` for cutoff `fc_hz`.
#[inline]
pub fn xe744_butterworth3_lpf_mag(freq_hz: f32, fc_hz: f32) -> f32 {
    if fc_hz <= 1.0 {
        return 0.0;
    }
    let ratio = (freq_hz.max(1.0) / fc_hz).max(0.0);
    let r2 = ratio * ratio;
    let r6 = r2 * r2 * r2;
    1.0 / (1.0 + r6).sqrt()
}

/// Deterministic integer-snapped `1:1` physical-pixel layout for the 1993 Sony XE-744 VFD.
/// Depends strictly on `(total_w, total_h, is_bare)` — zero audio dependence.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdCarSonyXe744Geometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub sub_rect: [f32; 4],
    pub bands_rect: [f32; 4],
    pub side_rect: [f32; 4],
    /// `[0]` = EQ routing pill, `[1]` = LPF pill, `[2]` = Genre/Memory pill (`[x0, y0, x1, y1]`).
    pub stencil_boxes: [[f32; 4]; 3],
    /// `[x, y, w, h]` for vertical `F/R` balance ladder inside `side_rect`.
    pub fader_rect: [f32; 4],
}

impl VfdCarSonyXe744Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);

        let top_strip_h = ((hf * if is_bare { 0.120 } else { 0.170 }).round() as u32).clamp(24, 98);
        let bot_strip_h = ((hf * if is_bare { 0.095 } else { 0.135 }).round() as u32).clamp(20, 76);
        let body_y0 = top_strip_h as f32;
        let body_h = th.saturating_sub(top_strip_h + bot_strip_h).max(90) as f32;

        let left_margin = ((wf * if is_bare { 0.042 } else { 0.056 }).round() as u32).clamp(18, 128);
        let right_pad = ((wf * 0.020).round() as u32).clamp(8, 56);
        let gap_sub = ((wf * 0.016).round() as u32).clamp(6, 36);
        let gap_side = ((wf * 0.018).round() as u32).clamp(8, 42);
        let inner_w = tw.saturating_sub(left_margin + right_pad + gap_sub + gap_side).max(200);

        let sub_w = ((inner_w as f32 * 0.095).round() as u32).clamp(24, 220);
        let side_w = ((inner_w as f32 * 0.215).round() as u32).clamp(64, 460);
        let rem_w = inner_w.saturating_sub(sub_w + side_w).max(90);
        let bands_w = ((rem_w / 9) * 9).max(90);
        let extra = rem_w.saturating_sub(bands_w);

        let sub_x0 = left_margin as f32;
        let bands_x0 = (left_margin + sub_w + gap_sub) as f32;
        let side_x0 = (left_margin + sub_w + gap_sub + bands_w + gap_side) as f32;
        let side_wf = (side_w + extra) as f32;

        let pad_v = (body_h * 0.07).round().max(4.0);
        let plot_y0 = body_y0 + pad_v;
        let plot_h = (body_h - pad_v * 2.0).max(52.0);

        let st_x0 = (side_x0 + side_wf * 0.05).round();
        let st_x1 = (side_x0 + side_wf * 0.95).round();
        let st_area_y0 = plot_y0;
        let st_area_h = (plot_h * 0.56).round().max(38.0);
        let st_gap = (st_area_h * 0.10).round().max(3.0);
        let st_h = ((st_area_h - st_gap * 2.0) / 3.0).floor().max(10.0);
        let stencil_boxes = [
            [st_x0, st_area_y0, st_x1, st_area_y0 + st_h],
            [st_x0, st_area_y0 + st_h + st_gap, st_x1, st_area_y0 + 2.0 * st_h + st_gap],
            [
                st_x0,
                st_area_y0 + 2.0 * (st_h + st_gap),
                st_x1,
                st_area_y0 + 3.0 * st_h + 2.0 * st_gap,
            ],
        ];

        let fr_y0 = (st_area_y0 + st_area_h + (plot_h * 0.09).max(5.0)).round();
        let fr_h = ((plot_y0 + plot_h) - fr_y0).max(20.0);
        let fr_w = (side_wf * 0.52).round().max(26.0);
        let fr_x0 = (side_x0 + (side_wf - fr_w) * 0.5).round();

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            top_strip_h,
            bot_strip_h,
            sub_rect: [sub_x0, plot_y0, sub_w as f32, plot_h],
            bands_rect: [bands_x0, plot_y0, bands_w as f32, plot_h],
            side_rect: [side_x0, plot_y0, side_wf, plot_h],
            stencil_boxes,
            fader_rect: [fr_x0, fr_y0, fr_w, fr_h],
        }
    }
}

/// 16-byte-aligned uniform buffer for the 3-plane 1993 Sony XE-744 VFD compute shader.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdCarSonyXe744Uniform {
    pub canvas: [f32; 4],             // [tw, th, top_h, bot_h]
    pub sub_rect: [f32; 4],           // Dedicated SUB column rect [x, y, w, h]
    pub bands_rect: [f32; 4],         // 9-band ISO spectrum rect [x, y, w, h]
    pub side_rect: [f32; 4],          // Stencil pills + F/R ladder bay [x, y, w, h]
    pub fader_rect: [f32; 4],         // Vertical F/R balance ladder [x, y, w, h]
    pub optics: [f32; 4],             // [illum_dimmer, silent_gate, punch, sub_lpf]
    pub panel_a: [f32; 4],            // [disp_pattern, eq_routing, preset_idx, selected_band]
    pub panel_b: [f32; 4],            // [eq_active_01, sub_drive, input_fader_norm, pwr_att_mode]
    pub sub_vals: [f32; 4],           // [sub_lvl, sub_pk, l_meter, r_meter]
    pub stencil_boxes: [[f32; 4]; 3], // [0]=EQ routing, [1]=LPF, [2]=Preset
    pub levels_9: [[f32; 4]; 3],      // 9 live band levels
    pub peaks_9: [[f32; 4]; 3],       // 9 peak-hold caps
    pub eq_9: [[f32; 4]; 3],          // 9 normalized EQ offsets [-1..1]
}

impl Default for VfdCarSonyXe744Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct InkCacheKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) disp_pattern: u8,
    pub(super) sub_lpf: u8,
    pub(super) eq_routing: u8,
    pub(super) preset_idx: u8,
    pub(super) selected_band: u8,
    pub(super) sel_gain_q: i16,
    pub(super) sub_pct: u8,
    pub(super) pwr_att_mode: u8,
    pub(super) memory_armed: bool,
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
    let tilt = 1.0 + (bi as f32 / XE744_NUM_BANDS as f32) * 0.40;
    ((pk * 0.64 + (sum / n.max(1) as f32) * 0.36).max(cqt_pk * 0.88) * tilt * 1.18).clamp(0.0, 1.0)
}

fn sample_sub_lpf_energy(
    snap: &AudioFrameSnapshot,
    has_iso: bool,
    sub_lpf: u8,
    sub_drive: f32,
) -> f32 {
    let cutoff = XE744_SUB_LPF_CUTOFF_HZ[sub_lpf.min(3) as usize];
    let drive = fin0(sub_drive).clamp(0.0, 1.0);
    if cutoff <= 1.0 {
        // Passive attenuated sub monitor when LPF is OFF.
        let base = if has_iso {
            controller::sample_iso31_rta01(&snap.iso31_mid, &snap.percussive_energy_31, 0.0, 60.0)
        } else {
            sample_band_fallback(&snap.bands_512_mid, &snap.cqt_84, 60.0, 0)
        };
        return (base * 0.25 * drive).clamp(0.0, 1.0);
    }
    const PROBE_HZ: [f32; 8] = [28.0, 40.0, 56.0, 72.0, 90.0, 112.0, 138.0, 168.0];
    let mut w_sum = 0.0_f32;
    let mut e_sq = 0.0_f32;
    let mut pk = 0.0_f32;
    for &hz in &PROBE_HZ {
        let h = xe744_butterworth3_lpf_mag(hz, cutoff);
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
    let gain = 0.35 + 0.85 * drive;
    ((rms * 0.58 + pk * 0.52) * gain).clamp(0.0, 1.0)
}

/// Zero-allocation 9-band + SUB audio ballistics & strict silence gate for `car-sony-xe744`.
#[derive(Clone, Copy, Debug)]
pub struct Xe744AudioState {
    pub levels: [f32; XE744_NUM_BANDS],
    pub peaks: [f32; XE744_NUM_BANDS],
    timers: [f32; XE744_NUM_BANDS],
    pub sub_lvl: f32,
    pub sub_pk: f32,
    sub_timer: f32,
    pub l_meter: f32,
    pub r_meter: f32,
    pub punch: f32,
    pub silent_gate: f32,
    pub bounce_energy: f32,
}

impl Default for Xe744AudioState {
    fn default() -> Self {
        Self {
            levels: [0.0; XE744_NUM_BANDS],
            peaks: [0.0; XE744_NUM_BANDS],
            timers: [0.0; XE744_NUM_BANDS],
            sub_lvl: 0.0,
            sub_pk: 0.0,
            sub_timer: 0.0,
            l_meter: 0.0,
            r_meter: 0.0,
            punch: 0.0,
            silent_gate: 0.0,
            bounce_energy: 0.0,
        }
    }
}

impl Xe744AudioState {
    pub fn pack_9(v: &[f32; XE744_NUM_BANDS]) -> [[f32; 4]; 3] {
        [
            [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
            [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
            [fin0(v[8]), 0.0, 0.0, 0.0],
        ]
    }

    pub fn step_audio(
        &mut self,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
        sub_lpf: u8,
        sub_level: f32,
        pwr_att_mode: u8,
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
        let silent = pwr_att_mode == 2 || (controller::is_snapshot_silent(snap) && pk_pcm <= 5.0e-4);
        if silent {
            let damp = (-dt * 38.0).exp();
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

        let att_scale = if pwr_att_mode == 1 { 0.316 } else { 1.0 };
        let (atk, rel) = (1.0 - (-dt * ATTACK_RATE).exp(), 1.0 - (-dt * RELEASE_RATE).exp());
        let punch = (fin0(snap.transient_punch) * att_scale).clamp(0.0, 1.0);
        self.punch = punch;

        let mut sum_e = 0.0_f32;
        for (i, &fc) in XE744_BANDS_9_HZ.iter().enumerate() {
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
                let tilt = 0.98 + (i as f32 / (XE744_NUM_BANDS - 1) as f32) * 0.24;
                ((rta * 0.86 + cqt_v * 0.22) * tilt).clamp(0.0, 1.0)
            } else {
                sample_band_fallback(&snap.bands_512_mid, &snap.cqt_84, fc, i)
            };
            let tgt = (raw * att_scale).clamp(0.0, 1.0);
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

        let sub_tgt = (sample_sub_lpf_energy(snap, has_iso, sub_lpf, sub_level) * att_scale).clamp(0.0, 1.0);
        let ns = (self.sub_lvl + (sub_tgt - self.sub_lvl) * if sub_tgt >= self.sub_lvl { atk } else { rel })
            .clamp(0.0, 1.0);
        self.sub_lvl = if ns < 1.0e-4 { 0.0 } else { ns };
        if self.sub_lvl >= self.sub_pk {
            self.sub_pk = self.sub_lvl;
            self.sub_timer = PEAK_HOLD_SEC;
        } else if self.sub_timer > 0.0 {
            self.sub_timer = (self.sub_timer - dt).max(0.0);
        } else {
            self.sub_pk = (self.sub_pk - PEAK_DECAY_PER_SEC * dt).max(self.sub_lvl);
        }

        let mut rms_l = 0.0_f32;
        let mut rms_r = 0.0_f32;
        for i in 0..512 {
            rms_l = rms_l.max(fin0(snap.waveform_512_l[i]).abs());
            rms_r = rms_r.max(fin0(snap.waveform_512_r[i]).abs());
        }
        self.l_meter = (rms_l * 1.15 * att_scale).clamp(0.0, 1.0);
        self.r_meter = (rms_r * 1.15 * att_scale).clamp(0.0, 1.0);

        let avg = ((sum_e + self.sub_lvl) / (XE744_NUM_BANDS as f32 + 1.0)).clamp(0.0, 1.0);
        self.silent_gate = 1.0;
        self.bounce_energy += (avg - self.bounce_energy) * 0.28;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn xe744_bands_lpf_selectivity_and_uniform_alignment() {
        assert_eq!(
            XE744_BANDS_9_HZ,
            [60.0, 120.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16_000.0]
        );
        assert_eq!(XE744_COL_LABELS.len(), 10);
        assert_eq!(std::mem::size_of::<VfdCarSonyXe744Uniform>() % 16, 0);

        // At 110 Hz, -18 dB/oct LPF magnitude strictly increases with cutoff (70 < 100 < 150 Hz).
        let m70 = xe744_butterworth3_lpf_mag(110.0, 70.0);
        let m100 = xe744_butterworth3_lpf_mag(110.0, 100.0);
        let m150 = xe744_butterworth3_lpf_mag(110.0, 150.0);
        assert!(m70 < m100 && m100 < m150, "LPF order failed: {m70} {m100} {m150}");
    }

    #[test]
    fn xe744_audio_state_gates_strictly_to_zero_in_silence() {
        let mut st = Xe744AudioState::default();
        let mut live = AudioFrameSnapshot::default();
        for b in 0..10 {
            live.iso31_mid[b] = 0.72;
        }
        live.transient_punch = 0.6;
        for _ in 0..14 {
            st.step_audio(&live, 1.0 / 60.0, 2, 0.85, 0);
        }
        assert_eq!(st.silent_gate, 1.0);
        assert!(st.sub_lvl > 0.25);
        assert!(st.levels[0] > 0.25);

        let silent = AudioFrameSnapshot::default();
        st.step_audio(&silent, 1.0 / 60.0, 2, 0.85, 0);
        assert_eq!(st.silent_gate, 0.0);
        for _ in 0..32 {
            st.step_audio(&silent, 1.0 / 60.0, 2, 0.85, 0);
        }
        assert_eq!(st.sub_lvl, 0.0);
        assert_eq!(st.sub_pk, 0.0);
        assert_eq!(st.levels, [0.0; XE744_NUM_BANDS]);
        assert_eq!(st.peaks, [0.0; XE744_NUM_BANDS]);
        assert_eq!(st.bounce_energy, 0.0);
    }
}
