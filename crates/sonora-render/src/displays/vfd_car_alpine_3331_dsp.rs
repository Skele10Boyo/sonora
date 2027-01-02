use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller;

pub const ALPINE_3331_NUM_BANDS: usize = 11;
pub const ALPINE_3331_NUM_SEGS: i32 = 14;

/// Exact 1991 Alpine 3331 11-band ISO graphic equalizer center frequencies (Hz).
pub const ALPINE_3331_BANDS_11_HZ: [f32; ALPINE_3331_NUM_BANDS] = [
    31.5, 63.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 12_000.0, 16_000.0,
];
pub const ALPINE_3331_COL_LABELS: [&str; 12] = [
    "SUB", "31.5", "63", "125", "250", "500", "1k", "2k", "4k", "8k", "12k", "16k",
];
pub const ALPINE_3331_BAND_LABELS: [&str; ALPINE_3331_NUM_BANDS] = [
    "31.5Hz", "63Hz", "125Hz", "250Hz", "500Hz", "1kHz", "2kHz", "4kHz", "8kHz", "12kHz", "16kHz",
];
pub const ALPINE_3331_DISP_MODE_LABELS: [&str; 3] = [
    "11-BAND RTA + PEAK",
    "EQ CURVE + RTA",
    "DUAL PEAK HOLD",
];
pub const ALPINE_3331_DISP_MODE_SHORT: [&str; 3] = [
    "RTA+PEAK",
    "EQ+RTA",
    "DUAL PK",
];
pub const ALPINE_3331_SUB_PHASE_LPF_LABELS: [&str; 4] = [
    "SUB OFF",
    "80 Hz / 0\u{00b0} NORM",
    "80 Hz / 180\u{00b0} REV",
    "120 Hz / 0\u{00b0} NORM",
];
pub const ALPINE_3331_SUB_PHASE_LPF_SHORT: [&str; 4] = [
    "SUB OFF",
    "80Hz 0\u{00b0}",
    "80Hz 180\u{00b0}",
    "120Hz 0\u{00b0}",
];
pub const ALPINE_3331_SUB_LPF_CUTOFF_HZ: [f32; 4] = [0.0, 80.0, 80.0, 120.0];
pub const ALPINE_3331_PRESET_LABELS: [&str; 6] = [
    "PRESET 1", "PRESET 2", "PRESET 3", "PRESET 4", "PRESET 5", "PRESET 6",
];

/// Authentic 1991 Alpine 3331 11-band preset EQ curves in dB (`[-12..+12]`) mapped to chiclets `1..6`.
pub const ALPINE_3331_FACTORY_CURVES_11: [[f32; ALPINE_3331_NUM_BANDS]; 6] = [
    // 1: ROCK / DYNAMIC LOUDNESS
    [4.5, 4.0, 2.0, 0.0, -1.5, -2.0, -0.5, 2.0, 4.0, 4.5, 4.0],
    // 2: JAZZ / WARM ACOUSTIC
    [2.5, 3.0, 2.0, 0.5, -0.5, -1.0, 0.5, 1.5, 2.5, 2.0, 1.5],
    // 3: VOCAL PRESENCE
    [-1.5, -1.0, 0.0, 1.5, 3.0, 4.0, 3.5, 2.0, 0.5, -0.5, -1.0],
    // 4: SUB BASS PUNCH
    [6.5, 5.5, 3.0, 0.5, -1.0, -1.5, 0.0, 1.5, 2.5, 3.0, 2.5],
    // 5: CRISP HI-FI STUDIO
    [2.0, 1.5, 0.5, -0.5, 0.0, 0.5, 1.5, 2.5, 3.5, 4.0, 3.5],
    // 6: REFERENCE FLAT
    [0.0; ALPINE_3331_NUM_BANDS],
];

const PEAK_HOLD_SEC: f32 = 0.650;
const PEAK_DECAY_PER_SEC: f32 = 0.58;
const PEAK2_HOLD_SEC: f32 = 1.450;
const PEAK2_DECAY_PER_SEC: f32 = 0.24;
const ATTACK_RATE: f32 = 30.0;
const RELEASE_RATE: f32 = 6.2;

/// 2nd-order Butterworth (`-12 dB/oct`) subwoofer low-pass magnitude at `freq_hz` for `fc_hz`.
#[inline]
pub fn alpine_3331_sub_lpf_mag(freq_hz: f32, fc_hz: f32) -> f32 {
    if fc_hz <= 1.0 {
        return 0.0;
    }
    let ratio = (freq_hz.max(1.0) / fc_hz).max(0.0);
    let r2 = ratio * ratio;
    1.0 / (1.0 + r2 * r2).sqrt()
}

/// Deterministic integer-snapped `1:1` physical-pixel layout for the 1991 Alpine 3331 VFD.
/// Depends strictly on `(total_w, total_h, is_bare)` — zero audio dependence.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdCarAlpine3331Geometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub dock_clear_y: u32,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub top_rule_y: f32,
    pub bot_rule_y: f32,
    pub sub_rect: [f32; 4],
    pub bands_rect: [f32; 4],
    pub side_rect: [f32; 4],
    /// `[0]=OVER, [1]=EQ/DEFEAT, [2]=SUB PHASE/LPF, [3]=PRESET/MEM` (`[x0, y0, x1, y1]`).
    pub stencil_boxes: [[f32; 4]; 4],
}

impl VfdCarAlpine3331Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        // 1-DIN minimum target clamp: (320, 200) matching create_display_target.
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let wf = tw as f32;

        // Reserve >= 76 px at top in Bare mode so centered floating transport pill never overlaps headers.
        let dock_clear_y = if is_bare { 76_u32.min(th / 3) } else { 0_u32 };
        let avail_h = th.saturating_sub(dock_clear_y).max(60);
        let top_strip_h = ((avail_h as f32 * if is_bare { 0.085 } else { 0.175 }).round() as u32)
            .clamp(20, 96)
            .min(avail_h / 3);
        let bot_strip_h = ((avail_h as f32 * if is_bare { 0.085 } else { 0.145 }).round() as u32)
            .clamp(18, 76)
            .min(avail_h / 3);

        let top_rule_y = (dock_clear_y + top_strip_h) as f32;
        let bot_rule_y = th.saturating_sub(bot_strip_h) as f32;
        let body_h = (bot_rule_y - top_rule_y).max(48.0);
        let pad_v = (body_h * 0.070).round().clamp(3.0, 28.0);
        let plot_y0 = (top_rule_y + pad_v).round();
        let plot_h = (body_h - pad_v * 2.0).max(36.0).round();

        let left_margin = ((wf * if is_bare { 0.040 } else { 0.050 }).round() as u32).clamp(14, 128);
        let right_pad = ((wf * 0.018).round() as u32).clamp(6, 56);
        let gap_sub = ((wf * 0.014).round() as u32).clamp(5, 36);
        let gap_side = ((wf * 0.016).round() as u32).clamp(6, 42);
        let inner_w = tw
            .saturating_sub(left_margin + right_pad + gap_sub + gap_side)
            .max(180);

        let sub_w = ((inner_w as f32 * 0.082).round() as u32).clamp(20, 220);
        let side_w = ((inner_w as f32 * 0.185).round() as u32).clamp(56, 460);
        let rem_w = inner_w.saturating_sub(sub_w + side_w).max(110);
        let bands_w = ((rem_w / ALPINE_3331_NUM_BANDS as u32) * ALPINE_3331_NUM_BANDS as u32).max(110);
        let extra = rem_w.saturating_sub(bands_w);

        let sub_x0 = left_margin as f32;
        let bands_x0 = (left_margin + sub_w + gap_sub) as f32;
        let side_x0 = (left_margin + sub_w + gap_sub + bands_w + gap_side) as f32;
        let side_wf = (side_w + extra) as f32;

        let st_x0 = (side_x0 + side_wf * 0.05).round();
        let st_x1 = (side_x0 + side_wf * 0.95).round();
        let st_gap = (plot_h * 0.065).round().clamp(2.0, 20.0);
        let st_h = ((plot_h - st_gap * 3.0) / 4.0).floor().max(8.0);
        let st_total = st_h * 4.0 + st_gap * 3.0;
        let st_y0 = (plot_y0 + (plot_h - st_total) * 0.5).round();
        let stencil_boxes = [
            [st_x0, st_y0, st_x1, st_y0 + st_h],
            [st_x0, st_y0 + (st_h + st_gap), st_x1, st_y0 + 2.0 * st_h + st_gap],
            [st_x0, st_y0 + 2.0 * (st_h + st_gap), st_x1, st_y0 + 3.0 * st_h + 2.0 * st_gap],
            [st_x0, st_y0 + 3.0 * (st_h + st_gap), st_x1, st_y0 + 4.0 * st_h + 3.0 * st_gap],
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
            sub_rect: [sub_x0, plot_y0, sub_w as f32, plot_h],
            bands_rect: [bands_x0, plot_y0, bands_w as f32, plot_h],
            side_rect: [side_x0, plot_y0, side_wf, plot_h],
            stencil_boxes,
        }
    }
}

/// 16-byte-aligned uniform buffer for the 3-plane 1991 Alpine 3331 VFD compute shader.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdCarAlpine3331Uniform {
    pub canvas: [f32; 4],             // [tw, th, top_rule_y, bot_rule_y]
    pub sub_rect: [f32; 4],           // Dedicated SUB column rect [x, y, w, h]
    pub bands_rect: [f32; 4],         // 11-band ISO spectrum rect [x, y, w, h]
    pub side_rect: [f32; 4],          // Stencil pills bay [x, y, w, h]
    pub optics: [f32; 4],             // [emerald_dimmer, silent_gate, punch, sub_phase_lpf]
    pub panel_a: [f32; 4],            // [disp_mode, eq_defeat_01, preset_idx, selected_band]
    pub panel_b: [f32; 4],            // [pwr_off_01, sub_level, over_clip_01, dock_clear_y]
    pub sub_vals: [f32; 4],           // [sub_lvl, sub_pk, sub_pk2, input_fader_norm]
    pub stencil_boxes: [[f32; 4]; 4], // [0]=OVER, [1]=EQ/DEFEAT, [2]=SUB PHASE/LPF, [3]=PRESET/MEM
    pub levels_11: [[f32; 4]; 3],     // 11 live band levels
    pub peaks_11: [[f32; 4]; 3],      // 11 fast peak-hold caps
    pub peaks2_11: [[f32; 4]; 3],     // 11 slow dual-peak-hold caps
    pub eq_11: [[f32; 4]; 3],         // 11 normalized EQ offsets [-1..1]
}

impl Default for VfdCarAlpine3331Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct InkCacheKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) disp_mode: u8,
    pub(super) sub_phase_lpf: u8,
    pub(super) eq_defeat: bool,
    pub(super) preset_idx: u8,
    pub(super) selected_band: u8,
    pub(super) sel_gain_q: i16,
    pub(super) sub_pct: u8,
    pub(super) pwr_off: bool,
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
    let f_lo = (fc * 0.74).max(20.0);
    let f_hi = (fc * 1.34).min(19_500.0);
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
    let tilt = 1.0 + (bi as f32 / ALPINE_3331_NUM_BANDS as f32) * 0.42;
    ((pk * 0.64 + (sum / n.max(1) as f32) * 0.36).max(cqt_pk * 0.88) * tilt * 1.18).clamp(0.0, 1.0)
}

fn sample_sub_lpf_energy(
    snap: &AudioFrameSnapshot,
    has_iso: bool,
    sub_phase_lpf: u8,
    sub_drive: f32,
) -> f32 {
    let cutoff = ALPINE_3331_SUB_LPF_CUTOFF_HZ[sub_phase_lpf.min(3) as usize];
    let drive = fin0(sub_drive).clamp(0.0, 1.0);
    if cutoff <= 1.0 {
        return 0.0;
    }
    const PROBE_HZ: [f32; 8] = [25.0, 35.0, 50.0, 66.0, 84.0, 104.0, 126.0, 152.0];
    let mut w_sum = 0.0_f32;
    let mut e_sq = 0.0_f32;
    let mut pk = 0.0_f32;
    for &hz in &PROBE_HZ {
        let h = alpine_3331_sub_lpf_mag(hz, cutoff);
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
    let gain = 0.38 + 0.84 * drive;
    ((rms * 0.56 + pk * 0.54) * gain).clamp(0.0, 1.0)
}

/// Zero-allocation 11-band + SUB audio ballistics & strict silence gate for `car-alpine-3331`.
#[derive(Clone, Copy, Debug)]
pub struct Alpine3331AudioState {
    pub levels: [f32; ALPINE_3331_NUM_BANDS],
    pub peaks: [f32; ALPINE_3331_NUM_BANDS],
    timers: [f32; ALPINE_3331_NUM_BANDS],
    pub peaks2: [f32; ALPINE_3331_NUM_BANDS],
    timers2: [f32; ALPINE_3331_NUM_BANDS],
    pub sub_lvl: f32,
    pub sub_pk: f32,
    sub_timer: f32,
    pub sub_pk2: f32,
    sub_timer2: f32,
    pub over_clip: f32,
    pub punch: f32,
    pub silent_gate: f32,
    pub bounce_energy: f32,
}

impl Default for Alpine3331AudioState {
    fn default() -> Self {
        Self {
            levels: [0.0; ALPINE_3331_NUM_BANDS],
            peaks: [0.0; ALPINE_3331_NUM_BANDS],
            timers: [0.0; ALPINE_3331_NUM_BANDS],
            peaks2: [0.0; ALPINE_3331_NUM_BANDS],
            timers2: [0.0; ALPINE_3331_NUM_BANDS],
            sub_lvl: 0.0,
            sub_pk: 0.0,
            sub_timer: 0.0,
            sub_pk2: 0.0,
            sub_timer2: 0.0,
            over_clip: 0.0,
            punch: 0.0,
            silent_gate: 0.0,
            bounce_energy: 0.0,
        }
    }
}

impl Alpine3331AudioState {
    pub fn pack_11(v: &[f32; ALPINE_3331_NUM_BANDS]) -> [[f32; 4]; 3] {
        [
            [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
            [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
            [fin0(v[8]), fin0(v[9]), fin0(v[10]), 0.0],
        ]
    }

    pub fn step_audio(
        &mut self,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
        sub_phase_lpf: u8,
        sub_level: f32,
        pwr_off: bool,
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
        let silent = pwr_off || (controller::is_snapshot_silent(snap) && pk_pcm <= 5.0e-4);
        if silent {
            let damp = (-dt * 38.0).exp();
            controller::damp_slice_f32(&mut self.levels, damp);
            controller::damp_slice_f32(&mut self.peaks, damp);
            controller::damp_slice_f32(&mut self.timers, damp);
            controller::damp_slice_f32(&mut self.peaks2, damp);
            controller::damp_slice_f32(&mut self.timers2, damp);
            self.silent_gate = 0.0;
            for v in [
                &mut self.sub_lvl,
                &mut self.sub_pk,
                &mut self.sub_timer,
                &mut self.sub_pk2,
                &mut self.sub_timer2,
                &mut self.over_clip,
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
        let mut max_band = 0.0_f32;
        for (i, &fc) in ALPINE_3331_BANDS_11_HZ.iter().enumerate() {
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
                let tilt = 0.96 + (i as f32 / (ALPINE_3331_NUM_BANDS - 1) as f32) * 0.28;
                ((rta * 0.86 + cqt_v * 0.22) * tilt).clamp(0.0, 1.0)
            } else {
                sample_band_fallback(&snap.bands_512_mid, &snap.cqt_84, fc, i)
            };
            let nv = (self.levels[i] + (raw - self.levels[i]) * if raw >= self.levels[i] { atk } else { rel })
                .clamp(0.0, 1.0);
            self.levels[i] = if nv < 1.0e-4 { 0.0 } else { nv };
            max_band = max_band.max(self.levels[i]);

            if self.levels[i] >= self.peaks[i] {
                self.peaks[i] = self.levels[i];
                self.timers[i] = PEAK_HOLD_SEC;
            } else if self.timers[i] > 0.0 {
                self.timers[i] = (self.timers[i] - dt).max(0.0);
            } else {
                self.peaks[i] = (self.peaks[i] - PEAK_DECAY_PER_SEC * dt).max(self.levels[i]);
            }

            if self.levels[i] >= self.peaks2[i] {
                self.peaks2[i] = self.levels[i];
                self.timers2[i] = PEAK2_HOLD_SEC;
            } else if self.timers2[i] > 0.0 {
                self.timers2[i] = (self.timers2[i] - dt).max(0.0);
            } else {
                self.peaks2[i] = (self.peaks2[i] - PEAK2_DECAY_PER_SEC * dt).max(self.levels[i]);
            }
            sum_e += self.levels[i];
        }

        let sub_tgt = sample_sub_lpf_energy(snap, has_iso, sub_phase_lpf, sub_level);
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
        if self.sub_lvl >= self.sub_pk2 {
            self.sub_pk2 = self.sub_lvl;
            self.sub_timer2 = PEAK2_HOLD_SEC;
        } else if self.sub_timer2 > 0.0 {
            self.sub_timer2 = (self.sub_timer2 - dt).max(0.0);
        } else {
            self.sub_pk2 = (self.sub_pk2 - PEAK2_DECAY_PER_SEC * dt).max(self.sub_lvl);
        }

        let clip_hit = f32::from(pk_pcm >= 0.88 || max_band >= 0.88);
        self.over_clip = if clip_hit > 0.5 {
            1.0
        } else {
            (self.over_clip - 2.4 * dt).max(0.0)
        };

        let avg = ((sum_e + self.sub_lvl) / (ALPINE_3331_NUM_BANDS as f32 + 1.0)).clamp(0.0, 1.0);
        self.silent_gate = 1.0;
        self.bounce_energy += (avg - self.bounce_energy) * 0.28;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alpine_3331_bands_lpf_and_uniform_alignment() {
        assert_eq!(
            ALPINE_3331_BANDS_11_HZ,
            [31.5, 63.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 12_000.0, 16_000.0]
        );
        assert_eq!(ALPINE_3331_COL_LABELS.len(), 12);
        assert_eq!(std::mem::size_of::<VfdCarAlpine3331Uniform>() % 16, 0);

        // At 100 Hz, 120 Hz LPF passes strictly more energy than 80 Hz LPF.
        let m80 = alpine_3331_sub_lpf_mag(100.0, 80.0);
        let m120 = alpine_3331_sub_lpf_mag(100.0, 120.0);
        assert!(m80 < m120, "LPF order failed: {m80} vs {m120}");

        // 1-DIN minimum clamp check.
        let g = VfdCarAlpine3331Geometry::compute(180, 90, false);
        assert_eq!((g.total_w, g.total_h), (320, 200));
        let g_bare = VfdCarAlpine3331Geometry::compute(1920, 1080, true);
        assert_eq!(g_bare.dock_clear_y, 76);
    }

    #[test]
    fn alpine_3331_audio_state_gates_strictly_to_zero_in_silence() {
        let mut st = Alpine3331AudioState::default();
        let mut live = AudioFrameSnapshot::default();
        for b in 0..12 {
            live.iso31_mid[b] = 0.78;
        }
        live.transient_punch = 0.65;
        for _ in 0..14 {
            st.step_audio(&live, 1.0 / 60.0, 1, 0.82, false);
        }
        assert_eq!(st.silent_gate, 1.0);
        assert!(st.sub_lvl > 0.25);
        assert!(st.levels[0] > 0.25);

        let silent = AudioFrameSnapshot::default();
        st.step_audio(&silent, 1.0 / 60.0, 1, 0.82, false);
        assert_eq!(st.silent_gate, 0.0);
        for _ in 0..32 {
            st.step_audio(&silent, 1.0 / 60.0, 1, 0.82, false);
        }
        assert_eq!(st.sub_lvl, 0.0);
        assert_eq!(st.sub_pk, 0.0);
        assert_eq!(st.sub_pk2, 0.0);
        assert_eq!(st.levels, [0.0; ALPINE_3331_NUM_BANDS]);
        assert_eq!(st.peaks, [0.0; ALPINE_3331_NUM_BANDS]);
        assert_eq!(st.peaks2, [0.0; ALPINE_3331_NUM_BANDS]);
        assert_eq!(st.over_clip, 0.0);
        assert_eq!(st.bounce_energy, 0.0);
    }
}
