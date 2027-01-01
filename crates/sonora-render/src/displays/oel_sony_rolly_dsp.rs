use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller;

pub const ROLLY_SPEC_BANDS: usize = 32;
pub const ROLLY_ORRERY_SECTORS: usize = 32;
pub const ROLLY_DATA_VEC4: usize = 64;

const PEAK_HOLD_SEC: f32 = 0.70;
const PEAK_DECAY_PER_SEC: f32 = 0.36;
const ATTACK_RATE: f32 = 30.0;
const RELEASE_RATE: f32 = 7.2;
const SERVO_OMEGA: f32 = 26.0;
const SERVO_ZETA: f32 = 0.72;

/// Deterministic `1:1` native-DPI layout for the Sony Rolly SEP-10BT panoramic Micro-OEL
/// bilateral spectrum and 360-degree M/S wing-aperture polar orrery.
/// Depends strictly on `(total_w, total_h, is_bare)` — zero audio dependence.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct OelSonyRollyGeometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub hdr_h: f32,
    pub ftr_h: f32,
    /// Left 32-band mirrored OEL spectrum plot `[x, y, w, h]`.
    pub left_spec_rect: [f32; 4],
    /// Right 32-band mirrored OEL spectrum plot `[x, y, w, h]`.
    pub right_spec_rect: [f32; 4],
    /// Center polar orrery & correlation bay `[x, y, w, h]`.
    pub center_panel_rect: [f32; 4],
    /// Center polar orrery geometry `[cx, cy, r_outer, r_arc]`.
    pub orrery_circle: [f32; 4],
    /// Sub-120 Hz `-1 .. +1` phase correlation bar `[x, y, w, h]`.
    pub corr_bar_rect: [f32; 4],
    /// 4 top telemetry badge boxes (2 over left wing, 2 over right wing) `[x0, y0, x1, y1]`.
    pub badges: [[f32; 4]; 4],
}

impl OelSonyRollyGeometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);

        let pad_x = (wf * if is_bare { 0.018 } else { 0.020 }).round().clamp(8.0, 96.0);
        let pad_y = (hf * if is_bare { 0.022 } else { 0.028 }).round().clamp(6.0, 72.0);
        let gutter = (wf * 0.014).round().clamp(6.0, 48.0);
        let db_margin = (wf * 0.022).round().clamp(18.0, 88.0);

        let usable_w = (wf - 2.0 * pad_x - 2.0 * gutter - 2.0 * db_margin).max(180.0);
        let center_w = (usable_w * 0.30).clamp(112.0, (hf - 2.0 * pad_y) * 1.18).round();
        let wing_w = ((usable_w - center_w) * 0.5).floor().max(60.0);
        let actual_center_w = (usable_w - 2.0 * wing_w).max(100.0);

        let inner_h = (hf - 2.0 * pad_y).max(100.0);
        let hdr_h = (inner_h * if is_bare { 0.088 } else { 0.115 }).round().clamp(18.0, 88.0);
        let ftr_h = (inner_h * if is_bare { 0.068 } else { 0.088 }).round().clamp(14.0, 62.0);
        let sp_gap = (inner_h * 0.032).round().clamp(4.0, 26.0);

        let left_x0 = pad_x + db_margin;
        let center_x0 = left_x0 + wing_w + gutter;
        let right_x0 = center_x0 + actual_center_w + gutter;

        let sp_y0 = pad_y + hdr_h + sp_gap;
        let sp_h = (pad_y + inner_h - ftr_h - sp_y0 - 2.0).max(40.0);
        let left_spec_rect = [left_x0, sp_y0, wing_w, sp_h];
        let right_spec_rect = [right_x0, sp_y0, wing_w, sp_h];
        let center_panel_rect = [center_x0, pad_y, actual_center_w, inner_h];

        let corr_h = (inner_h * 0.060).round().clamp(10.0, 38.0);
        let corr_gap = (inner_h * 0.024).round().clamp(4.0, 20.0);
        let corr_w = (actual_center_w * 0.62).round().max(48.0);
        let corr_x0 = (center_x0 + (actual_center_w - corr_w) * 0.5).round();
        let corr_y0 = (pad_y + inner_h - ftr_h * 0.25 - corr_h).round();
        let corr_bar_rect = [corr_x0, corr_y0, corr_w, corr_h];

        let orb_top = pad_y + hdr_h + (inner_h * 0.028).round().clamp(4.0, 22.0);
        let orb_bot = (corr_y0 - corr_gap).max(orb_top + 36.0);
        let orb_avail_h = orb_bot - orb_top;
        let orb_avail_w = (actual_center_w * 0.90).max(40.0);
        let r_arc = (orb_avail_h.min(orb_avail_w) * 0.48).floor().max(18.0);
        let r_outer = (r_arc * 0.87).floor().max(14.0);
        let cx = (center_x0 + actual_center_w * 0.5).round();
        let cy = ((orb_top + orb_bot) * 0.5).round();
        let orrery_circle = [cx, cy, r_outer, r_arc];

        let b_gap = (wing_w * 0.032).round().clamp(4.0, 22.0);
        let b_w = ((wing_w - b_gap) * 0.5).floor().max(24.0);
        let by0 = pad_y;
        let by1 = pad_y + hdr_h;
        let badges = [
            [left_x0, by0, left_x0 + b_w, by1],
            [left_x0 + b_w + b_gap, by0, left_x0 + wing_w, by1],
            [right_x0, by0, right_x0 + b_w, by1],
            [right_x0 + b_w + b_gap, by0, right_x0 + wing_w, by1],
        ];

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            hdr_h,
            ftr_h,
            left_spec_rect,
            right_spec_rect,
            center_panel_rect,
            orrery_circle,
            corr_bar_rect,
            badges,
        }
    }
}

/// 16-byte-aligned uniform buffer for the `1:1` Sony Rolly SEP-10BT micro-OEL compute shader.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct OelSonyRollyUniform {
    pub canvas: [f32; 4],            // [tw, th, hdr_h, ftr_h]
    pub left_spec_rect: [f32; 4],    // [x, y, w, h]
    pub right_spec_rect: [f32; 4],   // [x, y, w, h]
    pub center_panel_rect: [f32; 4], // [x, y, w, h]
    pub orrery_circle: [f32; 4],     // [cx, cy, r_outer, r_arc]
    pub corr_bar_rect: [f32; 4],     // [x, y, w, h]
    pub badges: [[f32; 4]; 4],       // [x0, y0, x1, y1]
    pub params_a: [f32; 4],          // [wing_gain, oel_palette, ring_focus, dimmer_gain]
    pub state_a: [f32; 4],           // [wing_angle_l, wing_angle_r, sub_corr, sig_gate]
    pub state_b: [f32; 4],           // [beat_pulse, avg_energy, power_on_01, wing_hold_01]
}

impl Default for OelSonyRollyUniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct RollyInkKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) power_on: bool,
    pub(super) oel_palette: u8,
    pub(super) wing_hold: bool,
    pub(super) bt_stream_usb: bool,
    pub(super) wing_gain_q: i16,
    pub(super) ring_focus_q: i16,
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

#[inline]
pub fn rolly_palette_rgb(palette_idx: u8) -> [f32; 3] {
    match palette_idx {
        0 => [0.80, 0.92, 1.00], // Cold White (MZ-RH1 inspired)
        1 => [0.34, 0.72, 1.00], // Cyan-Violet
        _ => [1.00, 0.76, 0.30], // Warm Gold
    }
}

/// Damped second-order servo dynamics driving the Sony Rolly SEP-10BT opposing acoustic wing hoods.
#[derive(Clone, Copy, Debug, Default)]
pub struct RollyWingServo {
    pub angle_l: f32,
    pub angle_r: f32,
    vel_l: f32,
    vel_r: f32,
}

impl RollyWingServo {
    #[inline]
    pub fn reset_closed(&mut self) {
        self.angle_l = 0.0;
        self.angle_r = 0.0;
        self.vel_l = 0.0;
        self.vel_r = 0.0;
    }

    pub fn step(
        &mut self,
        goal_l: f32,
        goal_r: f32,
        dt_sec: f32,
        wing_hold: bool,
        silent_or_off: bool,
    ) {
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        if silent_or_off {
            let damp = (-dt * 38.0).exp();
            self.angle_l *= damp;
            self.angle_r *= damp;
            self.vel_l *= damp;
            self.vel_r *= damp;
            if !self.angle_l.is_finite() || self.angle_l.abs() < 1.0e-4 {
                self.angle_l = 0.0;
                self.vel_l = 0.0;
            }
            if !self.angle_r.is_finite() || self.angle_r.abs() < 1.0e-4 {
                self.angle_r = 0.0;
                self.vel_r = 0.0;
            }
            return;
        }
        let gl = if wing_hold { 0.0 } else { fin0(goal_l).clamp(0.0, 1.0) };
        let gr = if wing_hold { 0.0 } else { fin0(goal_r).clamp(0.0, 1.0) };
        let sub = 2;
        let h = dt / sub as f32;
        let k = SERVO_OMEGA * SERVO_OMEGA;
        let c = 2.0 * SERVO_ZETA * SERVO_OMEGA;
        for _ in 0..sub {
            let acc_l = k * (gl - self.angle_l) - c * self.vel_l;
            self.vel_l += acc_l * h;
            self.angle_l = (self.angle_l + self.vel_l * h).clamp(0.0, 1.0);
            let acc_r = k * (gr - self.angle_r) - c * self.vel_r;
            self.vel_r += acc_r * h;
            self.angle_r = (self.angle_r + self.vel_r * h).clamp(0.0, 1.0);
        }
        if wing_hold && self.angle_l < 1.0e-3 && self.vel_l.abs() < 5.0e-3 {
            self.angle_l = 0.0;
            self.vel_l = 0.0;
        }
        if wing_hold && self.angle_r < 1.0e-3 && self.vel_r.abs() < 5.0e-3 {
            self.angle_r = 0.0;
            self.vel_r = 0.0;
        }
    }
}

/// Computes `(mid_rms, side_rms, beat_pulse, peak_pcm)` from `snap` for both faceplate and OLED DSP.
pub fn compute_rolly_ms_metrics(snap: &AudioFrameSnapshot) -> (f32, f32, f32, f32) {
    let mut pk_pcm = 0.0_f32;
    for i in 0..512 {
        pk_pcm = pk_pcm
            .max(fin0(snap.pcm_lr[i][0]).abs())
            .max(fin0(snap.pcm_lr[i][1]).abs())
            .max(fin0(snap.waveform_512_l[i]).abs())
            .max(fin0(snap.waveform_512_r[i]).abs());
    }
    let has_iso = controller::snapshot_has_iso31(snap);
    let mut mid_s = 0.0_f32;
    let mut side_s = 0.0_f32;
    if has_iso {
        for b in 0..31 {
            let l = controller::iso31_lin_to_rta01(snap.iso31_l[b]);
            let r = controller::iso31_lin_to_rta01(snap.iso31_r[b]);
            mid_s += 0.5 * (l + r);
            side_s += (l - r).abs();
        }
        mid_s /= 31.0;
        side_s /= 31.0;
    } else {
        for b in 0..128 {
            let l = fin0(snap.bands_128_l[b]).clamp(0.0, 1.0);
            let r = fin0(snap.bands_128_r[b]).clamp(0.0, 1.0);
            mid_s += 0.5 * (l + r);
            side_s += (l - r).abs();
        }
        mid_s /= 128.0;
        side_s /= 128.0;
    }
    let beat_p = fin0(snap.downbeat_pulse)
        .max(fin0(snap.fast_transient))
        .max(fin0(snap.transient_punch))
        .clamp(0.0, 1.0);
    (mid_s, side_s, beat_p, pk_pcm)
}

fn sample_log_lr_32(snap: &AudioFrameSnapshot, bi: usize, has_iso: bool, punch: f32) -> (f32, f32, f32) {
    let u = bi as f32 / (ROLLY_SPEC_BANDS - 1) as f32;
    let freq_hz = 32.0 * (16_000.0_f32 / 32.0).powf(u);
    let tilt = 0.90 + u * 0.34;
    if has_iso {
        let el = controller::sample_iso31_rta01(&snap.iso31_l, &snap.percussive_energy_31, punch, freq_hz);
        let er = controller::sample_iso31_rta01(&snap.iso31_r, &snap.percussive_energy_31, punch, freq_hz);
        (freq_hz, (el * tilt).clamp(0.0, 1.0), (er * tilt).clamp(0.0, 1.0))
    } else {
        let lf = u * 127.0;
        let i0 = (lf.floor() as usize).min(127);
        let i1 = (i0 + 1).min(127);
        let t = lf - i0 as f32;
        let l = fin0(snap.bands_128_l[i0]) * (1.0 - t) + fin0(snap.bands_128_l[i1]) * t;
        let r = fin0(snap.bands_128_r[i0]) * (1.0 - t) + fin0(snap.bands_128_r[i1]) * t;
        (freq_hz, (l * tilt).clamp(0.0, 1.0), (r * tilt).clamp(0.0, 1.0))
    }
}

/// Zero-allocation bilateral 32-band spectrum, 32-sector polar orrery, and servo audio state.
#[derive(Clone, Debug)]
pub struct RollyAudioState {
    pub env_l: [f32; ROLLY_SPEC_BANDS],
    pub env_r: [f32; ROLLY_SPEC_BANDS],
    pub peak_l: [f32; ROLLY_SPEC_BANDS],
    pub peak_r: [f32; ROLLY_SPEC_BANDS],
    pub hold_l: [f32; ROLLY_SPEC_BANDS],
    pub hold_r: [f32; ROLLY_SPEC_BANDS],
    pub az_32: [f32; ROLLY_ORRERY_SECTORS],
    pub harm_32: [f32; ROLLY_ORRERY_SECTORS],
    pub sub_corr: f32,
    pub beat_pulse: f32,
    pub avg_energy: f32,
    pub bounce_energy: f32,
    pub sig_gate: f32,
    pub servo: RollyWingServo,
}

impl Default for RollyAudioState {
    fn default() -> Self {
        Self {
            env_l: [0.0; ROLLY_SPEC_BANDS],
            env_r: [0.0; ROLLY_SPEC_BANDS],
            peak_l: [0.0; ROLLY_SPEC_BANDS],
            peak_r: [0.0; ROLLY_SPEC_BANDS],
            hold_l: [0.0; ROLLY_SPEC_BANDS],
            hold_r: [0.0; ROLLY_SPEC_BANDS],
            az_32: [0.0; ROLLY_ORRERY_SECTORS],
            harm_32: [0.0; ROLLY_ORRERY_SECTORS],
            sub_corr: 0.0,
            beat_pulse: 0.0,
            avg_energy: 0.0,
            bounce_energy: 0.0,
            sig_gate: 0.0,
            servo: RollyWingServo::default(),
        }
    }
}

impl RollyAudioState {
    pub fn step_audio(
        &mut self,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
        wing_gain: f32,
        wing_hold: bool,
        power_on: bool,
    ) {
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        let (mid_rms, side_rms, beat_p, pk_pcm) = compute_rolly_ms_metrics(snap);
        let silent = !power_on || (controller::is_snapshot_silent(snap) && pk_pcm <= 5.0e-4);
        if silent {
            let damp = (-dt * 38.0).exp();
            controller::damp_slice_f32(&mut self.env_l, damp);
            controller::damp_slice_f32(&mut self.env_r, damp);
            controller::damp_slice_f32(&mut self.peak_l, damp);
            controller::damp_slice_f32(&mut self.peak_r, damp);
            controller::damp_slice_f32(&mut self.hold_l, damp);
            controller::damp_slice_f32(&mut self.hold_r, damp);
            controller::damp_slice_f32(&mut self.az_32, damp);
            controller::damp_slice_f32(&mut self.harm_32, damp);
            for v in [
                &mut self.sub_corr,
                &mut self.beat_pulse,
                &mut self.avg_energy,
                &mut self.bounce_energy,
                &mut self.sig_gate,
            ] {
                *v *= damp;
                if !v.is_finite() || v.abs() < 1.0e-4 {
                    *v = 0.0;
                }
            }
            self.servo.step(0.0, 0.0, dt, wing_hold, true);
            return;
        }

        let has_iso = controller::snapshot_has_iso31(snap);
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        let (atk, rel) = (1.0 - (-dt * ATTACK_RATE).exp(), 1.0 - (-dt * RELEASE_RATE).exp());
        let mut avg = 0.0_f32;
        let mut sub_l2 = 0.0_f32;
        let mut sub_r2 = 0.0_f32;
        let mut sub_lr = 0.0_f32;

        for bi in 0..ROLLY_SPEC_BANDS {
            let (freq_hz, tl, tr) = sample_log_lr_32(snap, bi, has_iso, punch);
            let nl = (self.env_l[bi] + (tl - self.env_l[bi]) * if tl >= self.env_l[bi] { atk } else { rel }).clamp(0.0, 1.0);
            let nr = (self.env_r[bi] + (tr - self.env_r[bi]) * if tr >= self.env_r[bi] { atk } else { rel }).clamp(0.0, 1.0);
            self.env_l[bi] = if nl < 1.0e-4 { 0.0 } else { nl };
            self.env_r[bi] = if nr < 1.0e-4 { 0.0 } else { nr };

            for (lvl, pk, ht) in [
                (self.env_l[bi], &mut self.peak_l[bi], &mut self.hold_l[bi]),
                (self.env_r[bi], &mut self.peak_r[bi], &mut self.hold_r[bi]),
            ] {
                if lvl >= *pk {
                    *pk = lvl;
                    *ht = PEAK_HOLD_SEC;
                } else if *ht > 0.0 {
                    *ht = (*ht - dt).max(0.0);
                } else {
                    *pk = (*pk - PEAK_DECAY_PER_SEC * dt).max(lvl);
                }
            }

            avg += 0.5 * (self.env_l[bi] + self.env_r[bi]);
            if freq_hz <= 130.0 {
                sub_l2 += self.env_l[bi] * self.env_l[bi];
                sub_r2 += self.env_r[bi] * self.env_r[bi];
                sub_lr += self.env_l[bi] * self.env_r[bi];
            }
        }
        avg = (avg / ROLLY_SPEC_BANDS as f32).clamp(0.0, 1.0);
        let corr_raw = if sub_l2 * sub_r2 > 1.0e-8 {
            (sub_lr / (sub_l2 * sub_r2).sqrt()).clamp(-1.0, 1.0)
        } else {
            fin0(snap.phase_corr_4[0]).clamp(-1.0, 1.0)
        };
        self.sub_corr += (corr_raw - self.sub_corr) * 0.35;
        self.beat_pulse += (beat_p - self.beat_pulse) * 0.48;
        self.avg_energy = avg;
        self.bounce_energy += (avg - self.bounce_energy) * 0.32;
        self.sig_gate += (1.0 - self.sig_gate) * 0.65;

        for si in 0..ROLLY_ORRERY_SECTORS {
            let ang = (si as f32 / ROLLY_ORRERY_SECTORS as f32) * std::f32::consts::TAU - std::f32::consts::PI;
            let wl = ang.cos().max(0.0) * self.env_l[si];
            let wr = (-ang.cos()).max(0.0) * self.env_r[si];
            let az = (wl + wr + 0.42 * 0.5 * (self.env_l[(si * 3) % 32] + self.env_r[(si * 5) % 32])).clamp(0.0, 1.0);
            let ci = (si * 84 / ROLLY_ORRERY_SECTORS).min(83);
            let hm = (fin0(snap.cqt_harmonic_84[ci]).max(fin0(snap.cqt_84[ci]) * 0.85) + 0.14 * self.beat_pulse).clamp(0.0, 1.0);
            self.az_32[si] = if az < 1.0e-4 { 0.0 } else { az };
            self.harm_32[si] = if hm < 1.0e-4 { 0.0 } else { hm };
        }

        let gain = fin0(wing_gain).clamp(0.40, 2.00);
        let goal_l = ((side_rms * 2.1 + mid_rms * 0.72) * gain).clamp(0.0, 1.0);
        let goal_r = ((side_rms * 2.1 + mid_rms * 0.72 + beat_p * 0.18) * gain).clamp(0.0, 1.0);
        self.servo.step(goal_l, goal_r, dt, wing_hold, false);
    }

    pub fn pack_gpu_buf(&self, out: &mut [[f32; 4]; ROLLY_DATA_VEC4]) {
        for bi in 0..ROLLY_SPEC_BANDS {
            out[bi] = [
                fin0(self.env_l[bi]),
                fin0(self.peak_l[bi]),
                fin0(self.env_r[bi]),
                fin0(self.peak_r[bi]),
            ];
        }
        for si in 0..ROLLY_ORRERY_SECTORS {
            out[ROLLY_SPEC_BANDS + si] = [
                fin0(self.az_32[si]),
                fin0(self.harm_32[si]),
                fin0(self.sub_corr),
                fin0(self.beat_pulse),
            ];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rolly_uniform_alignment_and_geometry_bounds() {
        assert_eq!(std::mem::size_of::<OelSonyRollyUniform>() % 16, 0);
        assert_eq!(ROLLY_DATA_VEC4, 64);
        for (w, h, bare) in [
            (320, 200, false),
            (640, 220, false),
            (1920, 1080, false),
            (5120, 1440, false),
            (5120, 2160, true),
            (8192, 4320, true),
        ] {
            let g = OelSonyRollyGeometry::compute(w, h, bare);
            assert!(g.left_spec_rect[0] + g.left_spec_rect[2] < g.center_panel_rect[0]);
            assert!(g.center_panel_rect[0] + g.center_panel_rect[2] < g.right_spec_rect[0]);
            assert!(g.right_spec_rect[0] + g.right_spec_rect[2] <= w as f32 + 0.5);
            assert!(g.orrery_circle[3] > g.orrery_circle[2]);
            assert!(g.corr_bar_rect[1] + g.corr_bar_rect[3] <= h as f32 + 0.5);
        }
    }

    #[test]
    fn rolly_audio_articulates_wings_and_decays_to_exact_zero_on_silence() {
        let mut st = RollyAudioState::default();
        let mut loud = AudioFrameSnapshot::default();
        for i in 0..31 {
            loud.iso31_l[i] = 0.55;
            loud.iso31_r[i] = 0.32;
        }
        loud.downbeat_pulse = 0.78;
        for _ in 0..24 {
            st.step_audio(&loud, 1.0 / 60.0, 1.25, false, true);
        }
        assert!(st.sig_gate > 0.9);
        assert!(st.servo.angle_l > 0.25 && st.servo.angle_r > 0.25);

        for _ in 0..48 {
            st.step_audio(&loud, 1.0 / 60.0, 1.25, true, true);
        }
        assert_eq!(st.servo.angle_l, 0.0);
        assert_eq!(st.servo.angle_r, 0.0);

        let silent = AudioFrameSnapshot::default();
        for _ in 0..36 {
            st.step_audio(&silent, 1.0 / 60.0, 1.25, false, true);
        }
        assert_eq!(st.sig_gate, 0.0);
        assert_eq!(st.avg_energy, 0.0);
        assert_eq!(st.beat_pulse, 0.0);
        assert_eq!(st.sub_corr, 0.0);
        assert_eq!(st.env_l, [0.0; ROLLY_SPEC_BANDS]);
        assert_eq!(st.env_r, [0.0; ROLLY_SPEC_BANDS]);
        assert_eq!(st.peak_l, [0.0; ROLLY_SPEC_BANDS]);
        assert_eq!(st.peak_r, [0.0; ROLLY_SPEC_BANDS]);
        assert_eq!(st.az_32, [0.0; ROLLY_ORRERY_SECTORS]);
        assert_eq!(st.harm_32, [0.0; ROLLY_ORRERY_SECTORS]);
    }
}
