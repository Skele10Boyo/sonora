use bytemuck::{Pod, Zeroable};
use sonora_core::{
    extract_loudness_matched_bands_db, fin0, AudioFrameSnapshot, GhostTonalComparison,
};

use crate::displays::controller;

pub const ENIG_COLS: usize = 32;
pub const ENIG_ROWS: usize = 22;
/// `0..32`: `[live_level, peak_level, ghost_y, lr_diff]`
/// `32..64`: `[pulse_phase, hold_timer, transient_burst, pkt_drive]`
pub const ENIG_DATA_VEC4: usize = ENIG_COLS * 2;

const PEAK_HOLD_SEC: f32 = 0.72;
const PEAK_DECAY_PER_SEC: f32 = 0.44;
const ATTACK_RATE: f32 = 34.0;
const RELEASE_RATE: f32 = 7.4;
const SPECTRAL_TILT_DB_PER_OCT: f32 = 1.65;

/// Deterministic `1:1` native-DPI geometry for the ENIG-32 serpentine bus & `32 x 22` `0402` SMD RTA.
/// Depends strictly on `(total_w, total_h, is_bare)` with zero audio dependence.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PcbEnigBusGeometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    /// Inner matte-black FR-4 plane inside perimeter ENIG RF via-stitching rails `[x, y, w, h]`.
    pub board_rect: [f32; 4],
    /// Top WASAPI/GSMTC logic-packet telemetry silkscreen bar `[x, y, w, h]`.
    pub hdr_rect: [f32; 4],
    /// `D01..D32` column designator silkscreen strip above `matrix_rect` `[x, y, w, h]`.
    pub desig_rect: [f32; 4],
    /// Left `0 .. -48 dBFS` rail label gutter left of `matrix_rect` `[x, y, w, h]`.
    pub db_rail_rect: [f32; 4],
    /// Exact `32 x 22` physical `0402` SMD LED matrix bay `[x, y, w, h]`.
    pub matrix_rect: [f32; 4],
    /// Lower 32-pair 45-deg mitered 24k gold serpentine differential feeder bay `[x, y, w, h]`.
    pub feeder_rect: [f32; 4],
    /// Bottom ISO `25 Hz .. 20 kHz` bus lane silkscreen strip `[x, y, w, h]`.
    pub ftr_rect: [f32; 4],
}

impl PcbEnigBusGeometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);

        let rail_x = (wf * if is_bare { 0.014 } else { 0.018 })
            .round()
            .clamp(6.0, 56.0);
        let rail_y = (hf * if is_bare { 0.020 } else { 0.026 })
            .round()
            .clamp(6.0, 48.0);
        let board_rect = [
            rail_x,
            rail_y,
            (wf - 2.0 * rail_x).max(200.0),
            (hf - 2.0 * rail_y).max(120.0),
        ];

        let bx = board_rect[0];
        let by = board_rect[1];
        let bw = board_rect[2];
        let bh = board_rect[3];

        let inner_pad_x = (bw * 0.016).round().clamp(6.0, 42.0);
        let inner_pad_y = (bh * 0.016).round().clamp(4.0, 26.0);
        let hdr_h = (bh * if is_bare { 0.072 } else { 0.082 })
            .round()
            .clamp(16.0, 86.0);
        let desig_h = (bh * if is_bare { 0.052 } else { 0.060 })
            .round()
            .clamp(12.0, 56.0);
        let ftr_h = (bh * if is_bare { 0.060 } else { 0.068 })
            .round()
            .clamp(14.0, 62.0);
        let feeder_h = (bh * if is_bare { 0.145 } else { 0.155 })
            .round()
            .clamp(28.0, 190.0);

        let db_w = (bw * if is_bare { 0.050 } else { 0.064 })
            .round()
            .clamp(28.0, 150.0);
        let col_x0 = bx + inner_pad_x + db_w;
        let col_w = (bx + bw - inner_pad_x - col_x0).max(160.0);

        let hdr_rect = [bx + inner_pad_x, by + inner_pad_y, bw - 2.0 * inner_pad_x, hdr_h];
        let desig_y = hdr_rect[1] + hdr_rect[3] + 2.0;
        let desig_rect = [col_x0, desig_y, col_w, desig_h];

        let mat_y0 = desig_rect[1] + desig_rect[3] + 2.0;
        let ftr_y0 = by + bh - inner_pad_y - ftr_h;
        let feeder_y0 = ftr_y0 - feeder_h - 2.0;
        let mat_h = (feeder_y0 - mat_y0 - 4.0).max(66.0);

        let matrix_rect = [col_x0, mat_y0, col_w, mat_h];
        let db_rail_rect = [bx + inner_pad_x, mat_y0, (db_w - 4.0).max(18.0), mat_h];
        let feeder_rect = [col_x0, feeder_y0, col_w, feeder_h];
        let ftr_rect = [col_x0, ftr_y0, col_w, ftr_h];

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            board_rect,
            hdr_rect,
            desig_rect,
            db_rail_rect,
            matrix_rect,
            feeder_rect,
            ftr_rect,
        }
    }
}

/// 16-byte-aligned uniform block for `shaders/pcb_enig_bus_rta.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct PcbEnigBusUniform {
    pub canvas: [f32; 4],      // [tw, th, is_bare_01, power_on_01]
    pub board_rect: [f32; 4],  // [x, y, w, h]
    pub hdr_rect: [f32; 4],    // [x, y, w, h]
    pub matrix_rect: [f32; 4], // [x, y, w, h]
    pub feeder_rect: [f32; 4], // [x, y, w, h]
    pub params_a: [f32; 4],    // [trace_pulse, enig_specular, via_halo, ghost_on_01]
    pub state_a: [f32; 4],     // [time_sec, fast_transient, silent_gate, avg_energy]
    pub flags_a: [f32; 4],     // [peak_hold_01, trace_pulse_dip_01, pad_10db_01, bypass_01]
}

impl Default for PcbEnigBusUniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct PcbEnigInkKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) power_on: bool,
    pub(super) dip_mask: u8,
    pub(super) bypass_on: bool,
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

fn sample_col_lr(snap: &AudioFrameSnapshot, ci: usize, has_iso: bool, punch: f32) -> (f32, f32) {
    let u = (ci as f32 + 0.5) / ENIG_COLS as f32;
    let freq_hz = 25.0 * (20_000.0_f32 / 25.0).powf(u);
    let oct_from_1k = (freq_hz / 1000.0).log2();
    let tilt_gain = 10.0_f32.powf((SPECTRAL_TILT_DB_PER_OCT * oct_from_1k) / 20.0);

    let mut cqt_v = 0.0_f32;
    if freq_hz < 4400.0 {
        let cf = ((freq_hz / 32.703_197).max(1.0).log2() * 12.0).clamp(0.0, 83.0);
        let c0 = cf.floor() as usize;
        let c1 = (c0 + 1).min(83);
        let ct = cf - c0 as f32;
        cqt_v = fin0(snap.cqt_84[c0]) * (1.0 - ct) + fin0(snap.cqt_84[c1]) * ct;
    }

    let f_pos = u * 127.0;
    let i0 = (f_pos.floor() as usize).min(127);
    let i1 = (i0 + 1).min(127);
    let t = f_pos - i0 as f32;
    let bl = fin0(snap.bands_128_l[i0]) * (1.0 - t) + fin0(snap.bands_128_l[i1]) * t;
    let br = fin0(snap.bands_128_r[i0]) * (1.0 - t) + fin0(snap.bands_128_r[i1]) * t;
    let lr_diff = (bl - br).clamp(-1.0, 1.0);

    let level = if has_iso {
        let rta =
            controller::sample_iso31_rta01(&snap.iso31_mid, &snap.percussive_energy_31, punch, freq_hz);
        let band_mix = 0.52 * (0.5 * (bl + br)) * tilt_gain;
        (0.58 * rta + 0.24 * cqt_v + 0.28 * band_mix).clamp(0.0, 1.0)
    } else {
        let m_pos = u * 63.0;
        let m0 = (m_pos.floor() as usize).min(63);
        let m1 = (m0 + 1).min(63);
        let mt = m_pos - m0 as f32;
        let b64 = fin0(snap.bands_64_mid[m0]) * (1.0 - mt) + fin0(snap.bands_64_mid[m1]) * mt;
        let raw = (0.58 * (0.5 * (bl + br)) + 0.28 * b64 + 0.14 * cqt_v) * tilt_gain;
        raw.clamp(0.0, 1.0)
    };
    (level, lr_diff)
}

fn interp_ref_rel_db(ref_rel_db_64: &[f32; 64], u01: f32) -> f32 {
    let pos = u01.clamp(0.0, 1.0) * 63.0;
    let i0 = (pos.floor() as usize).min(63);
    let i1 = (i0 + 1).min(63);
    let t = pos - i0 as f32;
    fin0(ref_rel_db_64[i0]) * (1.0 - t) + fin0(ref_rel_db_64[i1]) * t
}

fn compute_ghost_height(
    snap: &AudioFrameSnapshot,
    ghost: &GhostTonalComparison,
    dip_ghost_ref: bool,
    ci: usize,
) -> f32 {
    let u = (ci as f32 + 0.5) / ENIG_COLS as f32;
    if ghost.mode.is_active() {
        let (_, anchor_lufs_s, active_mask) = extract_loudness_matched_bands_db(snap);
        let anchor_db = if active_mask != 0 {
            let mut sum = 0.0_f32;
            let mut cnt = 0usize;
            for b in 0..64 {
                let v = fin0(snap.bands_64_mid[b]).clamp(0.0, 1.0);
                if v > 1.0e-4 {
                    sum += v * 90.0 - 90.0;
                    cnt += 1;
                }
            }
            if cnt > 0 {
                sum / cnt as f32
            } else {
                anchor_lufs_s.clamp(-65.0, -8.0)
            }
        } else {
            -30.0
        };
        let freq_hz = 25.0 * (20_000.0_f32 / 25.0).powf(u);
        let tilt_gain =
            10.0_f32.powf((SPECTRAL_TILT_DB_PER_OCT * (freq_hz / 1000.0).log2()) / 20.0);
        let ref_db = anchor_db + interp_ref_rel_db(&ghost.ref_rel_db_64, u);
        return (((ref_db + 90.0) / 90.0).clamp(0.0, 1.0) * tilt_gain).clamp(0.0, 0.96);
    }
    if dip_ghost_ref {
        return (0.58 - 0.12 * u + 0.06 * (-(u - 0.16).powi(2) / 0.02).exp()).clamp(0.18, 0.82);
    }
    0.0
}

/// Zero-allocation 32-column x 22-row `0402` SMD LED & serpentine photon-pulse bus DSP state.
#[derive(Clone, Debug)]
pub struct PcbEnigAudioState {
    pub live_level: [f32; ENIG_COLS],
    pub peak_level: [f32; ENIG_COLS],
    pub hold_timers: [f32; ENIG_COLS],
    pub pulse_phase: [f32; ENIG_COLS],
    pub transient_burst: [f32; ENIG_COLS],
    pub ghost_y: [f32; ENIG_COLS],
    pub lr_diff: [f32; ENIG_COLS],
    pub last_clear_epoch: u32,
    pub silent_gate: f32,
    pub avg_energy: f32,
    pub bounce_energy: f32,
    pub time_sec: f32,
}

impl Default for PcbEnigAudioState {
    fn default() -> Self {
        Self {
            live_level: [0.0; ENIG_COLS],
            peak_level: [0.0; ENIG_COLS],
            hold_timers: [0.0; ENIG_COLS],
            pulse_phase: [0.0; ENIG_COLS],
            transient_burst: [0.0; ENIG_COLS],
            ghost_y: [0.0; ENIG_COLS],
            lr_diff: [0.0; ENIG_COLS],
            last_clear_epoch: 0,
            silent_gate: 0.0,
            avg_energy: 0.0,
            bounce_energy: 0.0,
            time_sec: 0.0,
        }
    }
}

impl PcbEnigAudioState {
    #[allow(clippy::too_many_arguments)]
    pub fn step_audio(
        &mut self,
        snap: &AudioFrameSnapshot,
        ghost: &GhostTonalComparison,
        dt_sec: f32,
        power_on: bool,
        dip_peak_hold: bool,
        dip_ghost_ref: bool,
        dip_pad_10db: bool,
        clear_peaks_epoch: u32,
    ) {
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        if clear_peaks_epoch != self.last_clear_epoch {
            self.last_clear_epoch = clear_peaks_epoch;
            self.peak_level = self.live_level;
            self.hold_timers = [0.0; ENIG_COLS];
        }

        let mut pk_pcm = 0.0_f32;
        for i in 0..512 {
            pk_pcm = pk_pcm
                .max(fin0(snap.pcm_lr[i][0]).abs())
                .max(fin0(snap.pcm_lr[i][1]).abs())
                .max(fin0(snap.waveform_512_l[i]).abs())
                .max(fin0(snap.waveform_512_r[i]).abs());
        }
        let silent = !power_on || (controller::is_snapshot_silent(snap) && pk_pcm <= 5.0e-4);
        if silent {
            let damp = (-dt * 38.0).exp();
            controller::damp_slice_f32(&mut self.live_level, damp);
            controller::damp_slice_f32(&mut self.peak_level, damp);
            controller::damp_slice_f32(&mut self.hold_timers, damp);
            controller::damp_slice_f32(&mut self.pulse_phase, damp);
            controller::damp_slice_f32(&mut self.transient_burst, damp);
            controller::damp_slice_f32(&mut self.ghost_y, damp);
            controller::damp_slice_f32(&mut self.lr_diff, damp);
            for v in [&mut self.silent_gate, &mut self.avg_energy, &mut self.bounce_energy] {
                *v *= damp;
                if !v.is_finite() || *v < 1.0e-4 {
                    *v = 0.0;
                }
            }
            return;
        }

        self.time_sec += dt;
        let has_iso = controller::snapshot_has_iso31(snap);
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        let fast_tr = fin0(snap.fast_transient).clamp(0.0, 1.0);
        let atk = 1.0 - (-dt * ATTACK_RATE).exp();
        let rel = 1.0 - (-dt * RELEASE_RATE).exp();
        let mut sum_e = 0.0_f32;

        for ci in 0..ENIG_COLS {
            let (raw_base, diff) = sample_col_lr(snap, ci, has_iso, punch);
            let tgt = if dip_pad_10db {
                (raw_base * 0.72 - 0.12).max(0.0)
            } else {
                raw_base
            };
            let prev = self.live_level[ci];
            let nv = (prev + (tgt - prev) * if tgt >= prev { atk } else { rel }).clamp(0.0, 1.0);
            let clean = if nv < 1.0e-4 { 0.0 } else { nv };
            self.live_level[ci] = clean;
            self.lr_diff[ci] = diff;
            self.ghost_y[ci] = compute_ghost_height(snap, ghost, dip_ghost_ref, ci);

            if !dip_peak_hold {
                self.peak_level[ci] = clean;
                self.hold_timers[ci] = 0.0;
            } else if clean >= self.peak_level[ci] {
                self.peak_level[ci] = clean;
                self.hold_timers[ci] = PEAK_HOLD_SEC;
            } else if self.hold_timers[ci] > 0.0 {
                self.hold_timers[ci] = (self.hold_timers[ci] - dt).max(0.0);
            } else {
                self.peak_level[ci] = (self.peak_level[ci] - PEAK_DECAY_PER_SEC * dt).max(clean);
            }

            let surge = (tgt - prev).max(0.0) * 2.5 + 0.45 * fast_tr * tgt;
            self.transient_burst[ci] =
                (self.transient_burst[ci] * (-7.5 * dt).exp() + surge * 0.45).clamp(0.0, 1.0);
            self.pulse_phase[ci] =
                (self.pulse_phase[ci] + dt * (1.3 + 2.8 * clean)) % std::f32::consts::TAU;
            sum_e += clean;
        }

        let avg = (sum_e / ENIG_COLS as f32).clamp(0.0, 1.0);
        self.avg_energy = avg;
        self.silent_gate += (1.0 - self.silent_gate) * 0.65;
        self.bounce_energy += (avg - self.bounce_energy) * 0.30;
    }

    pub fn pack_gpu_buf(&self, out: &mut [[f32; 4]; ENIG_DATA_VEC4]) {
        for ci in 0..ENIG_COLS {
            let live = fin0(self.live_level[ci]).clamp(0.0, 1.0);
            let peak = fin0(self.peak_level[ci]).clamp(live, 1.0);
            out[ci] = [live, peak, fin0(self.ghost_y[ci]), fin0(self.lr_diff[ci])];
            let burst = fin0(self.transient_burst[ci]).clamp(0.0, 1.0);
            out[ENIG_COLS + ci] = [
                fin0(self.pulse_phase[ci]),
                fin0(self.hold_timers[ci].clamp(0.0, 1.0)),
                burst,
                (live * 1.15 + burst * 0.90).clamp(0.0, 2.0),
            ];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sonora_core::GhostReferenceMode;

    #[test]
    fn pcb_enig_uniform_alignment_and_disjoint_geometry_up_to_8k() {
        assert_eq!(std::mem::size_of::<PcbEnigBusUniform>() % 16, 0);
        assert_eq!(ENIG_DATA_VEC4, 64);
        for (w, h, bare) in [
            (320, 200, false),
            (640, 360, true),
            (1145, 452, false),
            (1835, 724, false),
            (2925, 1153, false),
            (5120, 1440, true),
            (5120, 2160, true),
            (8192, 4320, true),
        ] {
            let g = PcbEnigBusGeometry::compute(w, h, bare);
            assert!(g.matrix_rect[2] > 0.0 && g.matrix_rect[3] > 0.0);
            assert!(g.feeder_rect[2] > 0.0 && g.feeder_rect[3] > 0.0);
            assert!(g.hdr_rect[1] + g.hdr_rect[3] <= g.desig_rect[1] + 0.5, "{w}x{h}");
            assert!(g.desig_rect[1] + g.desig_rect[3] <= g.matrix_rect[1] + 0.5, "{w}x{h}");
            assert!(g.matrix_rect[1] + g.matrix_rect[3] <= g.feeder_rect[1] + 0.5, "{w}x{h}");
            assert!(g.feeder_rect[1] + g.feeder_rect[3] <= g.ftr_rect[1] + 0.5, "{w}x{h}");
            assert!(g.db_rail_rect[0] + g.db_rail_rect[2] <= g.matrix_rect[0] + 0.5, "{w}x{h}");
            assert!(g.matrix_rect[0] + g.matrix_rect[2] <= w as f32 + 0.5, "{w}x{h}");
            assert!(g.ftr_rect[1] + g.ftr_rect[3] <= h as f32 + 0.5, "{w}x{h}");
        }
    }

    #[test]
    fn pcb_enig_audio_decays_to_exact_zero_on_silence_and_power_off() {
        let mut st = PcbEnigAudioState::default();
        let ghost = GhostTonalComparison {
            mode: GhostReferenceMode::Off,
            ..GhostTonalComparison::default()
        };
        let mut loud = AudioFrameSnapshot::default();
        for i in 0..128 {
            loud.bands_128_l[i] = 0.78;
            loud.bands_128_r[i] = 0.68;
        }
        for i in 0..64 {
            loud.bands_64_mid[i] = 0.74;
        }
        loud.fast_transient = 0.65;
        for _ in 0..24 {
            st.step_audio(&loud, &ghost, 1.0 / 60.0, true, true, true, false, 0);
        }
        assert!(st.silent_gate > 0.90);
        assert!(st.live_level.iter().any(|&v| v > 0.35));
        assert!(st.ghost_y.iter().any(|&v| v > 0.25));

        let silent = AudioFrameSnapshot::default();
        for _ in 0..32 {
            st.step_audio(&silent, &ghost, 1.0 / 60.0, true, true, true, false, 0);
        }
        assert_eq!(st.silent_gate, 0.0);
        assert_eq!(st.avg_energy, 0.0);
        assert_eq!(st.bounce_energy, 0.0);
        assert_eq!(st.live_level, [0.0; ENIG_COLS]);
        assert_eq!(st.peak_level, [0.0; ENIG_COLS]);
        assert_eq!(st.transient_burst, [0.0; ENIG_COLS]);
        assert_eq!(st.ghost_y, [0.0; ENIG_COLS]);

        // Power-off forces immediate decay even while loud audio arrives.
        for _ in 0..24 {
            st.step_audio(&loud, &ghost, 1.0 / 60.0, true, true, false, false, 0);
        }
        assert!(st.live_level.iter().any(|&v| v > 0.35));
        for _ in 0..32 {
            st.step_audio(&loud, &ghost, 1.0 / 60.0, false, true, false, false, 0);
        }
        assert_eq!(st.silent_gate, 0.0);
        assert_eq!(st.live_level, [0.0; ENIG_COLS]);
        assert_eq!(st.peak_level, [0.0; ENIG_COLS]);
    }
}
