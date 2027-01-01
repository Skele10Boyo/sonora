use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller;

pub const UP897_BANDS: usize = 64;
pub const UP897_SONO_ROWS: usize = 96;
pub const UP897_SONO_ROW_VEC4: usize = 16; // 64 bands packed 4 per vec4
pub const UP897_RTA_BASE: usize = UP897_SONO_ROWS * UP897_SONO_ROW_VEC4; // 1536
pub const UP897_DATA_VEC4: usize = UP897_RTA_BASE + UP897_BANDS; // 1600

const PEAK_HOLD_SEC: f32 = 0.75;
const PEAK_DECAY_PER_SEC: f32 = 0.42;
const ATTACK_RATE: f32 = 34.0;
const RELEASE_RATE: f32 = 6.8;

/// Deterministic `1:1` native-DPI layout for the Sony UP-897MD thermal sonogram + 64-band RTA.
/// Depends strictly on `(total_w, total_h, is_bare)` — zero audio dependence.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Up897ThermalGeometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub hdr_h: f32,
    pub ftr_h: f32,
    /// Left 66% glossy `UPP-110HG` sheet / blue-base film `[x, y, w, h]`.
    pub sono_sheet_rect: [f32; 4],
    /// Inner thermal sonogram plot inside `sono_sheet_rect` (excludes ruler margins & header/footer) `[x, y, w, h]`.
    pub sono_plot_rect: [f32; 4],
    /// Right 34% clinical OSD & 64-band live RTA slate panel `[x, y, w, h]`.
    pub rta_panel_rect: [f32; 4],
    /// Inner 64-band RTA bargraph plot `[x, y, w, h]`.
    pub rta_plot_rect: [f32; 4],
    /// `2 x 2` clinical status badge boxes `[x0, y0, x1, y1]`.
    pub badges: [[f32; 4]; 4],
}

impl Up897ThermalGeometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);

        let pad_x = (wf * if is_bare { 0.018 } else { 0.022 }).round().clamp(8.0, 96.0);
        let pad_y = (hf * if is_bare { 0.020 } else { 0.026 }).round().clamp(8.0, 72.0);
        let gutter = (wf * 0.015).round().clamp(8.0, 56.0);
        let inner_w = (wf - 2.0 * pad_x - gutter).max(200.0);

        let sono_w = (inner_w * 0.66).round().max(120.0);
        let rta_w = (inner_w - sono_w).max(80.0);
        let sheet_h = (hf - 2.0 * pad_y).max(96.0);
        let hdr_h = (sheet_h * if is_bare { 0.070 } else { 0.088 }).round().clamp(18.0, 92.0);
        let ftr_h = (sheet_h * if is_bare { 0.056 } else { 0.070 }).round().clamp(14.0, 68.0);

        let sono_sheet_rect = [pad_x, pad_y, sono_w, sheet_h];
        let margin_x = (sono_w * 0.026).round().clamp(10.0, 52.0);
        let sono_plot_y0 = pad_y + hdr_h + 4.0;
        let sono_plot_h = (sheet_h - hdr_h - ftr_h - 8.0).max(40.0);
        let sono_plot_rect = [
            pad_x + margin_x,
            sono_plot_y0,
            (sono_w - 2.0 * margin_x).max(60.0),
            sono_plot_h,
        ];

        let rta_x0 = pad_x + sono_w + gutter;
        let rta_panel_rect = [rta_x0, pad_y, rta_w, sheet_h];
        let badge_pad = (rta_w * 0.026).round().clamp(4.0, 24.0);
        let badge_gap = (rta_w * 0.028).round().clamp(4.0, 22.0);
        let badge_w = ((rta_w - 2.0 * badge_pad - badge_gap) * 0.5).floor().max(24.0);
        let badge_h = (sheet_h * 0.082).round().clamp(18.0, 76.0);
        let by0_top = pad_y + (sheet_h * 0.018).round().clamp(4.0, 20.0);
        let by0_bot = by0_top + badge_h + badge_gap.min(20.0);
        let bx0_l = rta_x0 + badge_pad;
        let bx0_r = bx0_l + badge_w + badge_gap;
        let badges = [
            [bx0_l, by0_top, bx0_l + badge_w, by0_top + badge_h],
            [bx0_r, by0_top, bx0_r + badge_w, by0_top + badge_h],
            [bx0_l, by0_bot, bx0_l + badge_w, by0_bot + badge_h],
            [bx0_r, by0_bot, bx0_r + badge_w, by0_bot + badge_h],
        ];

        let db_axis_w = (rta_w * 0.125).round().clamp(28.0, 132.0);
        let rta_plot_y0 = by0_bot + badge_h + (sheet_h * 0.044).round().clamp(10.0, 46.0);
        let rta_plot_h = (pad_y + sheet_h - ftr_h - rta_plot_y0 - 4.0).max(40.0);
        let rta_plot_rect = [
            rta_x0 + db_axis_w,
            rta_plot_y0,
            (rta_w - db_axis_w - badge_pad).max(40.0),
            rta_plot_h,
        ];

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            hdr_h,
            ftr_h,
            sono_sheet_rect,
            sono_plot_rect,
            rta_panel_rect,
            rta_plot_rect,
            badges,
        }
    }
}

/// 16-byte-aligned uniform buffer for the `1:1` Sony UP-897MD thermal compute shader.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct Up897ThermalUniform {
    pub canvas: [f32; 4],          // [tw, th, hdr_h, ftr_h]
    pub sono_sheet_rect: [f32; 4], // [x, y, w, h]
    pub sono_plot_rect: [f32; 4],  // [x, y, w, h]
    pub rta_panel_rect: [f32; 4],  // [x, y, w, h]
    pub rta_plot_rect: [f32; 4],   // [x, y, w, h]
    pub badges: [[f32; 4]; 4],     // 2x2 [x0, y0, x1, y1]
    pub params_a: [f32; 4],        // [char_contrast, scroll_rate, polarity_film_01, bright_trim]
    pub state_a: [f32; 4],         // [scroll_frac, burn_heat, silent_gate, power_on_01]
    pub state_b: [f32; 4],         // [freeze_copy_01, print_pulse_01, time_sec, avg_energy]
}

impl Default for Up897ThermalUniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Up897InkKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) power_on: bool,
    pub(super) polarity_film: bool,
    pub(super) freeze_copy: bool,
    pub(super) is_printing: bool,
    pub(super) contrast_q: i16,
    pub(super) scroll_q: i16,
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

fn sample_band_64(
    snap: &AudioFrameSnapshot,
    bi: usize,
    has_iso: bool,
    punch: f32,
) -> f32 {
    let u = bi as f32 / (UP897_BANDS - 1) as f32;
    let fc = 20.0 * 1000.0_f32.powf(u);
    let mut cqt_v = 0.0_f32;
    if fc < 4400.0 {
        let cf = ((fc / 32.703_197).max(1.0).log2() * 12.0).clamp(0.0, 83.0);
        let c0 = cf.floor() as usize;
        let c1 = (c0 + 1).min(83);
        let ct = cf - c0 as f32;
        cqt_v = fin0(snap.cqt_84[c0]) * (1.0 - ct) + fin0(snap.cqt_84[c1]) * ct;
    }
    let tilt = 0.90 + u * 0.34;
    if has_iso {
        let rta = controller::sample_iso31_rta01(&snap.iso31_mid, &snap.percussive_energy_31, punch, fc);
        ((rta * 0.68 + cqt_v * 0.42) * tilt).clamp(0.0, 1.0)
    } else {
        let lf = u * 127.0;
        let i0 = (lf.floor() as usize).min(127);
        let i1 = (i0 + 1).min(127);
        let lt = lf - i0 as f32;
        let b_l = fin0(snap.bands_128_l[i0]) * (1.0 - lt) + fin0(snap.bands_128_l[i1]) * lt;
        let b_r = fin0(snap.bands_128_r[i0]) * (1.0 - lt) + fin0(snap.bands_128_r[i1]) * lt;
        let b_mid = (b_l.max(b_r) * 0.72 + (b_l + b_r) * 0.14).clamp(0.0, 1.0);
        let s_idx = (u * 511.0).round() as usize;
        let spec_v = fin0(snap.bands_512_mid[s_idx.min(511)]).clamp(0.0, 1.0);
        ((b_mid * 0.64 + cqt_v * 0.40 + spec_v * 0.22) * tilt).clamp(0.0, 1.0)
    }
}

/// Zero-allocation 64-band x 96-row thermal sonogram + live RTA audio state.
#[derive(Clone, Debug)]
pub struct Up897AudioState {
    pub sono_rows: Vec<[f32; UP897_BANDS]>,
    pub rta_env: [f32; UP897_BANDS],
    pub rta_peak: [f32; UP897_BANDS],
    pub rta_hold_t: [f32; UP897_BANDS],
    pub scroll_acc: f32,
    pub burn_heat: f32,
    pub silent_gate: f32,
    pub bounce_energy: f32,
    pub avg_energy: f32,
    pub time_sec: f32,
}

impl Default for Up897AudioState {
    fn default() -> Self {
        Self {
            sono_rows: vec![[0.0; UP897_BANDS]; UP897_SONO_ROWS],
            rta_env: [0.0; UP897_BANDS],
            rta_peak: [0.0; UP897_BANDS],
            rta_hold_t: [0.0; UP897_BANDS],
            scroll_acc: 0.0,
            burn_heat: 0.0,
            silent_gate: 0.0,
            bounce_energy: 0.0,
            avg_energy: 0.0,
            time_sec: 0.0,
        }
    }
}

impl Up897AudioState {
    pub fn step_audio(
        &mut self,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
        scroll_rate: f32,
        freeze_copy: bool,
        print_pulse_01: f32,
        power_on: bool,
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
        let silent = !power_on || (controller::is_snapshot_silent(snap) && pk_pcm <= 5.0e-4);
        if silent {
            let damp = (-dt * 38.0).exp();
            controller::damp_slice_f32(&mut self.rta_env, damp);
            controller::damp_slice_f32(&mut self.rta_peak, damp);
            controller::damp_slice_f32(&mut self.rta_hold_t, damp);
            for row in &mut self.sono_rows {
                controller::damp_slice_f32(row, damp);
            }
            for v in [
                &mut self.burn_heat,
                &mut self.silent_gate,
                &mut self.bounce_energy,
                &mut self.avg_energy,
            ] {
                *v *= damp;
                if !v.is_finite() || *v < 1.0e-4 {
                    *v = 0.0;
                }
            }
            return;
        }

        self.time_sec += dt;
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        let (atk, rel) = (1.0 - (-dt * ATTACK_RATE).exp(), 1.0 - (-dt * RELEASE_RATE).exp());
        let mut sum_e = 0.0_f32;
        let mut max_e = 0.0_f32;
        let mut newest = [0.0_f32; UP897_BANDS];

        for bi in 0..UP897_BANDS {
            let tgt = sample_band_64(snap, bi, has_iso, punch);
            let cur = self.rta_env[bi];
            let nv = (cur + (tgt - cur) * if tgt >= cur { atk } else { rel }).clamp(0.0, 1.0);
            let clean = if nv < 1.0e-4 { 0.0 } else { nv };
            self.rta_env[bi] = clean;
            newest[bi] = clean;

            if clean >= self.rta_peak[bi] {
                self.rta_peak[bi] = clean;
                self.rta_hold_t[bi] = PEAK_HOLD_SEC;
            } else if !freeze_copy {
                if self.rta_hold_t[bi] > 0.0 {
                    self.rta_hold_t[bi] = (self.rta_hold_t[bi] - dt).max(0.0);
                } else {
                    self.rta_peak[bi] = (self.rta_peak[bi] - PEAK_DECAY_PER_SEC * dt).max(clean);
                }
            }
            sum_e += clean;
            max_e = max_e.max(clean);
        }

        if !freeze_copy {
            let advance = dt * scroll_rate.clamp(0.35, 2.20) * (115.0 + 65.0 * print_pulse_01.clamp(0.0, 1.0));
            self.scroll_acc += advance;
            let shifts = (self.scroll_acc.floor() as usize).min(UP897_SONO_ROWS);
            self.scroll_acc = self.scroll_acc.fract();
            if shifts > 0 {
                if shifts >= UP897_SONO_ROWS {
                    for row in &mut self.sono_rows {
                        *row = newest;
                    }
                } else {
                    self.sono_rows.copy_within(shifts..UP897_SONO_ROWS, 0);
                    let start = UP897_SONO_ROWS - shifts;
                    for row in &mut self.sono_rows[start..UP897_SONO_ROWS] {
                        *row = newest;
                    }
                }
            } else if let Some(last) = self.sono_rows.last_mut() {
                *last = newest;
            }
        }

        let avg = (sum_e / UP897_BANDS as f32).clamp(0.0, 1.0);
        let burn_tgt = (max_e * 0.72 + avg * 0.45 + print_pulse_01.clamp(0.0, 1.0) * 0.35).clamp(0.0, 1.0);
        self.avg_energy = avg;
        self.burn_heat += (burn_tgt - self.burn_heat) * 0.45;
        self.silent_gate += (1.0 - self.silent_gate) * 0.65;
        self.bounce_energy += (avg - self.bounce_energy) * 0.30;
    }

    pub fn pack_gpu_buf(&self, out: &mut [[f32; 4]; UP897_DATA_VEC4]) {
        for r in 0..UP897_SONO_ROWS {
            let row = &self.sono_rows[r];
            let base = r * UP897_SONO_ROW_VEC4;
            for c in 0..UP897_SONO_ROW_VEC4 {
                let i = c * 4;
                out[base + c] = [fin0(row[i]), fin0(row[i + 1]), fin0(row[i + 2]), fin0(row[i + 3])];
            }
        }
        for bi in 0..UP897_BANDS {
            out[UP897_RTA_BASE + bi] = [
                fin0(self.rta_env[bi]),
                fin0(self.rta_peak[bi]),
                0.0,
                0.0,
            ];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn up897_uniform_alignment_and_geometry_bounds() {
        assert_eq!(std::mem::size_of::<Up897ThermalUniform>() % 16, 0);
        assert_eq!(UP897_DATA_VEC4, 1600);
        for (w, h, bare) in [
            (320, 200, false),
            (640, 220, false),
            (1920, 1080, false),
            (5120, 1440, false),
            (5120, 2160, true),
            (8192, 4320, true),
        ] {
            let g = Up897ThermalGeometry::compute(w, h, bare);
            assert!(g.sono_plot_rect[2] > 0.0 && g.sono_plot_rect[3] > 0.0);
            assert!(g.rta_plot_rect[2] > 0.0 && g.rta_plot_rect[3] > 0.0);
            assert!(g.sono_sheet_rect[0] + g.sono_sheet_rect[2] < g.rta_panel_rect[0]);
            assert!(g.rta_panel_rect[0] + g.rta_panel_rect[2] <= w as f32 + 0.5);
            assert!(g.sono_plot_rect[1] + g.sono_plot_rect[3] <= g.sono_sheet_rect[1] + g.sono_sheet_rect[3]);
            assert!(g.rta_plot_rect[1] + g.rta_plot_rect[3] <= g.rta_panel_rect[1] + g.rta_panel_rect[3]);
        }
    }

    #[test]
    fn up897_audio_drops_strictly_to_zero_on_silence_and_power_off() {
        let mut st = Up897AudioState::default();
        let mut loud = AudioFrameSnapshot::default();
        for i in 0..128 {
            loud.bands_128_l[i] = 0.72;
            loud.bands_128_r[i] = 0.64;
        }
        for i in 0..84 {
            loud.cqt_84[i] = 0.75;
        }
        for _ in 0..24 {
            st.step_audio(&loud, 1.0 / 60.0, 1.0, false, 0.0, true);
        }
        assert!(st.burn_heat > 0.25);
        assert!(st.rta_env.iter().any(|&v| v > 0.30));
        assert!(st.sono_rows.iter().flatten().any(|&v| v > 0.30));

        let silent = AudioFrameSnapshot::default();
        for _ in 0..32 {
            st.step_audio(&silent, 1.0 / 60.0, 1.0, false, 0.0, true);
        }
        assert_eq!(st.burn_heat, 0.0);
        assert_eq!(st.silent_gate, 0.0);
        assert_eq!(st.bounce_energy, 0.0);
        assert_eq!(st.avg_energy, 0.0);
        assert_eq!(st.rta_env, [0.0; UP897_BANDS]);
        assert_eq!(st.rta_peak, [0.0; UP897_BANDS]);
        for row in &st.sono_rows {
            assert_eq!(*row, [0.0; UP897_BANDS]);
        }
    }
}
