use std::f32::consts::{PI, TAU};

use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, BiquadFilterType, DspChainState, HardwareDisplayKind,
    PresetParamValue, ISO_GRAPHIC_10_FREQS_HZ,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

pub const TA_E1000_NUM_BANDS: usize = 10;
pub const TA_E1000_NUM_SEGS: i32 = 22;
const PEAK_HOLD_SEC: f32 = 0.62;
const PEAK_DECAY_PER_SEC: f32 = 0.60;
const ATTACK_RATE: f32 = 25.0;
const RELEASE_RATE: f32 = 6.2;

pub const TA_E1000_BANDS_10_HZ: [f32; TA_E1000_NUM_BANDS] = [
    31.5, 63.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];
pub const TA_E1000_BAND_SHORT: [&str; TA_E1000_NUM_BANDS] = [
    "31", "63", "125", "250", "500", "1k", "2k", "4k", "8k", "16k",
];
pub const TA_E1000_PEQ_FREQS_HZ: [f32; 3] = [80.0, 1000.0, 8000.0];
pub const TA_E1000_Q_VALUES: [f32; 4] = [0.7, 1.4, 2.8, 5.6];
pub const TA_E1000_BAND_LABELS: [&str; 3] = ["LOW", "MID", "HIGH"];
pub const TA_E1000_SF_LABELS: [&str; 5] = ["DIRECT", "HALL", "OPERA", "JAZZ", "DOLBY"];
pub const TA_E1000_INPUT_LABELS: [&str; 7] = ["OPT 1", "OPT 2", "COAX", "CD", "DAT", "TUNER", "PHONO"];
pub const TA_E1000_CENTER_LABELS: [&str; 3] = ["3-BAND PEQ", "EARLY REF", "PEQ + REF"];
pub const TA_E1000_DIMMER_GAINS: [f32; 3] = [1.00, 0.72, 0.48];

/// Calibrated volume curve: `0.0 -> -72.0 dB`, `0.78 -> -18.0 dB`, `1.0 -> 0.0 dB`.
#[inline]
pub fn e1000_volume_norm_to_db(norm: f32) -> f32 {
    let n = fin0(norm).clamp(0.0, 1.0);
    if n <= 0.78 { -72.0 + (n / 0.78) * 54.0 } else { -18.0 + ((n - 0.78) / 0.22) * 18.0 }
}

/// Shared D.R.C. soft-knee transfer function (`u_in` in `0..1` = `-60..0 dB`, `slope` in `-9..+9`).
/// Matches `vfd_ta_e1000.wgsl` verbatim.
#[inline]
pub fn drc_transfer_u(u_in: f32, slope_step: f32) -> f32 {
    let u = fin0(u_in).clamp(0.0, 1.0);
    let s = fin0(slope_step).clamp(-9.0, 9.0) / 9.0;
    if s.abs() < 1.0e-4 { return u; }
    if s > 0.0 {
        let dx = u - 0.48;
        let excess = 0.5 * (dx + (dx * dx + 0.0064).sqrt());
        (u + 0.16 * s * (1.0 - u) * u.sqrt() - 0.72 * s * excess).clamp(0.0, 1.0)
    } else {
        let e = -s;
        let thr = 0.60;
        if u >= thr { u } else { (thr * (u / thr).clamp(0.0, 1.0).powf(1.0 + 1.55 * e)).clamp(0.0, 1.0) }
    }
}

/// Exact integer-snapped `1:1` physical-pixel 3-Zone layout for the `Sony TA-E1000ESD` VFD.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdTaE1000Geometry {
    pub total_w: u32, pub total_h: u32, pub is_bare: bool,
    pub top_strip_h: u32, pub bot_strip_h: u32,
    pub z1_rect: [f32; 4], pub drc_box_rect: [f32; 4], pub gr_bar_rect: [f32; 4],
    pub z2_rect: [f32; 4], pub z3_rect: [f32; 4],
}

impl VfdTaE1000Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);
        // Compact 1:1 R8Unorm top/bottom ink strip keeps 5K BareSpectrum well below 64 MiB.
        let top_strip_h = ((hf * 0.145).round() as u32).clamp(22, if is_bare { 108 } else { 96 });
        let bot_strip_h = ((hf * 0.115).round() as u32).clamp(18, if is_bare { 72 } else { 68 });
        let plot_y0 = top_strip_h as f32 + 4.0;
        let plot_h = (th.saturating_sub(top_strip_h + bot_strip_h) as f32 - 8.0).max(60.0);
        let pad_x = (wf * 0.022).round().clamp(10.0, 72.0);
        let gap = (wf * 0.018).round().clamp(8.0, 56.0);
        let avail_w = (wf - 2.0 * pad_x - 2.0 * gap).max(240.0);
        let z1_w = (avail_w * 0.27).round();
        let z2_w = (avail_w * 0.35).round();
        let z3_w = (avail_w - z1_w - z2_w).max(80.0);
        let z1_x = pad_x;
        let z2_x = z1_x + z1_w + gap;
        let z3_x = z2_x + z2_w + gap;
        let gr_w = (z1_w * 0.13).round().clamp(10.0, 36.0);
        let gr_gap = (z1_w * 0.045).round().clamp(5.0, 18.0);
        let drc_w = (z1_w - gr_w - gr_gap).max(40.0);
        let drc_side = drc_w.min(plot_h * 0.96).round();
        let drc_x = z1_x + ((drc_w - drc_side) * 0.5).round();
        let drc_y = plot_y0 + ((plot_h - drc_side) * 0.5).round();
        let gr_x = z1_x + z1_w - gr_w;
        Self {
            total_w: tw, total_h: th, is_bare, top_strip_h, bot_strip_h,
            z1_rect: [z1_x, plot_y0, z1_w, plot_h],
            drc_box_rect: [drc_x, drc_y, drc_side, drc_side],
            gr_bar_rect: [gr_x, drc_y, gr_w, drc_side],
            z2_rect: [z2_x, plot_y0, z2_w, plot_h],
            z3_rect: [z3_x, plot_y0, z3_w, plot_h],
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdTaE1000Uniform {
    pub canvas: [f32; 4], pub z1_rect: [f32; 4], pub drc_box_rect: [f32; 4],
    pub gr_bar_rect: [f32; 4], pub z2_rect: [f32; 4], pub z3_rect: [f32; 4],
    pub optics: [f32; 4], pub state_a: [f32; 4], pub state_b: [f32; 4],
    pub audio_a: [f32; 4], pub peq_gains: [f32; 4], pub peq_qs: [f32; 4],
    pub levels_10: [[f32; 4]; 3], pub peaks_10: [[f32; 4]; 3], pub host_eq_16: [[f32; 4]; 4],
}
impl Default for VfdTaE1000Uniform { fn default() -> Self { Self::zeroed() } }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    out_w: u32, out_h: u32, is_bare: bool, peq_on: bool, drc_on: bool, surr_on: bool,
    drc_step: i8, vfd_center_mode: u8, sf_prog: u8, input_idx: u8, muted: bool,
    vol_db_tenths: i32, stream_hash: u64,
}

fn fnv1a_stream(sr: u32, bits: u8, is_float: bool, title: &[u8]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    let mut mix = |b: u8| { h ^= b as u64; h = h.wrapping_mul(0x0000_0100_0000_01b3); };
    for b in sr.to_le_bytes() { mix(b); }
    mix(bits); mix(u8::from(is_float));
    for &b in title { mix(b); }
    h
}

fn create_r8_tex(device: &wgpu::Device, label: &str, w: u32, h: u32) -> (wgpu::Texture, wgpu::TextureView, u64) {
    let (tw, th) = (w.max(1), h.max(1));
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d { width: tw, height: th, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::R8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view, (tw as u64) * (th as u64))
}

fn eval_host_eq_db(state: &DspChainState, freq_hz: f32) -> f32 {
    let mut db = 0.0_f32;
    for b in &state.parametric_eq_l {
        if b.gain_db.abs() < 1.0e-3 { continue; }
        let a = 10.0_f32.powf(b.gain_db.clamp(-12.0, 12.0) / 40.0);
        let w0 = 2.0 * PI * b.freq_hz.clamp(20.0, 20_000.0) / 48_000.0;
        let alpha = w0.sin() / (2.0 * b.q.clamp(0.3, 12.0));
        let cw = w0.cos();
        let (b0, b1, b2, a0, a1, a2) = match b.filter_type {
            BiquadFilterType::Peaking => (1.0 + alpha * a, -2.0 * cw, 1.0 - alpha * a, 1.0 + alpha / a, -2.0 * cw, 1.0 - alpha / a),
            BiquadFilterType::LowShelf => {
                let s = 2.0 * a.sqrt() * alpha;
                (a * ((a + 1.0) - (a - 1.0) * cw + s), 2.0 * a * ((a - 1.0) - (a + 1.0) * cw), a * ((a + 1.0) - (a - 1.0) * cw - s),
                 (a + 1.0) + (a - 1.0) * cw + s, -2.0 * ((a - 1.0) + (a + 1.0) * cw), (a + 1.0) + (a - 1.0) * cw - s)
            }
            BiquadFilterType::HighShelf => {
                let s = 2.0 * a.sqrt() * alpha;
                (a * ((a + 1.0) + (a - 1.0) * cw + s), -2.0 * a * ((a - 1.0) + (a + 1.0) * cw), a * ((a + 1.0) + (a - 1.0) * cw - s),
                 (a + 1.0) - (a - 1.0) * cw + s, 2.0 * ((a - 1.0) - (a + 1.0) * cw), (a + 1.0) - (a - 1.0) * cw - s)
            }
        };
        let w = 2.0 * PI * freq_hz.clamp(20.0, 20_000.0) / 48_000.0;
        let (c1, s1, c2, s2) = (w.cos(), w.sin(), (2.0 * w).cos(), (2.0 * w).sin());
        let nr = b0 + b1 * c1 + b2 * c2; let ni = -(b1 * s1 + b2 * s2);
        let dr = a0 + a1 * c1 + a2 * c2; let di = -(a1 * s1 + a2 * s2);
        db += 10.0 * ((nr * nr + ni * ni) / (dr * dr + di * di).max(1.0e-12)).max(1.0e-12).log10();
    }
    let lf = freq_hz.max(20.0).log2();
    for (i, &g) in state.graphic_eq_db.iter().enumerate() {
        if g.abs() > 1.0e-3 {
            let d = (lf - ISO_GRAPHIC_10_FREQS_HZ[i].log2()).abs();
            db += g * (-d * d * 2.2).exp();
        }
    }
    fin0(db).clamp(-12.0, 12.0)
}

fn sample_band_fallback(spec_512: &[f32; 512], fc: f32, bi: usize) -> f32 {
    let ls = 1000.0_f32.ln();
    let b0 = ((((fc * 0.72).max(20.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).floor() as usize;
    let b1 = ((((fc * 1.38).min(19_500.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).ceil() as usize;
    let (mut pk, mut sum, mut n) = (0.0_f32, 0.0_f32, 0usize);
    for v in &spec_512[b0.min(511)..=b1.min(511)] {
        let fv = fin0(*v).max(0.0);
        pk = pk.max(fv); sum += fv; n += 1;
    }
    ((pk * 0.66 + (sum / n.max(1) as f32) * 0.34) * (1.0 + (bi as f32 / 10.0) * 0.34) * 1.18).clamp(0.0, 1.0)
}

/// Zero-allocation CPU ballistics & D.R.C. operating-point tracker strictly locked to `0.0` in silence.
#[derive(Clone, Copy, Debug)]
pub struct TaE1000AudioState {
    pub levels_10: [f32; TA_E1000_NUM_BANDS], pub peaks_10: [f32; TA_E1000_NUM_BANDS],
    pub timers_10: [f32; TA_E1000_NUM_BANDS],
    pub u_in_active: f32, pub gr_exp_delta: f32, pub refl_energy: f32,
    pub wave_phase: f32, pub punch: f32, pub silent_gate: f32, pub bounce_energy: f32,
}

impl Default for TaE1000AudioState {
    fn default() -> Self {
        Self {
            levels_10: [0.0; TA_E1000_NUM_BANDS], peaks_10: [0.0; TA_E1000_NUM_BANDS],
            timers_10: [0.0; TA_E1000_NUM_BANDS],
            u_in_active: 0.0, gr_exp_delta: 0.0, refl_energy: 0.0,
            wave_phase: 0.0, punch: 0.0, silent_gate: 0.0, bounce_energy: 0.0,
        }
    }
}

impl TaE1000AudioState {
    pub fn step_audio(&mut self, snap: &AudioFrameSnapshot, dt_sec: f32, drc_on: bool, drc_step: i8) {
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        let (mut sq, mut pk_pcm) = (0.0_f32, 0.0_f32);
        for i in 0..512 {
            let l = fin0(snap.pcm_lr[i][0]).abs().max(fin0(snap.waveform_512_l[i]).abs());
            let r = fin0(snap.pcm_lr[i][1]).abs().max(fin0(snap.waveform_512_r[i]).abs());
            sq += l * l + r * r;
            pk_pcm = pk_pcm.max(l.max(r));
        }
        let mut iso_sq = 0.0_f32;
        for b in 0..31 {
            let v = fin0(snap.iso31_mid[b]).max(fin0(snap.iso31_l[b])).max(fin0(snap.iso31_r[b])).max(0.0);
            iso_sq += v * v;
        }
        let rms = ((sq / 1024.0).sqrt()).max((iso_sq / 31.0).sqrt());
        if controller::is_snapshot_silent(snap) && pk_pcm <= 5.0e-4 {
            let damp = (-dt * 30.0).exp();
            for s in [&mut self.levels_10, &mut self.peaks_10, &mut self.timers_10] {
                controller::damp_slice_f32(s, damp);
            }
            for v in [&mut self.u_in_active, &mut self.gr_exp_delta, &mut self.refl_energy, &mut self.punch, &mut self.silent_gate, &mut self.bounce_energy] {
                *v *= damp;
                if !v.is_finite() || v.abs() < 1.0e-4 { *v = 0.0; }
            }
            return;
        }

        let (atk, rel) = (1.0 - (-dt * ATTACK_RATE).exp(), 1.0 - (-dt * RELEASE_RATE).exp());
        let has_iso = controller::snapshot_has_iso31(snap);
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        self.punch = punch;
        self.wave_phase = (self.wave_phase + dt * 2.4).rem_euclid(TAU);

        let mut sum_e = 0.0_f32;
        for (i, &fc) in TA_E1000_BANDS_10_HZ.iter().enumerate() {
            let tgt = if has_iso {
                let lin = controller::sample_iso31_lin_log(&snap.iso31_mid, fc).max(
                    0.5 * (controller::sample_iso31_lin_log(&snap.iso31_l, fc) + controller::sample_iso31_lin_log(&snap.iso31_r, fc)),
                );
                if lin <= 1.0e-5 { 0.0 } else {
                    let perc = controller::sample_iso31_lin_log(&snap.percussive_energy_31, fc);
                    (controller::iso31_lin_to_rta01(lin) * (0.96 + 0.22 * (i as f32 / 9.0)) + 0.12 * controller::iso31_lin_to_rta01(perc) * punch).clamp(0.0, 1.0)
                }
            } else { sample_band_fallback(&snap.bands_512_mid, fc, i) };
            let nv = (self.levels_10[i] + (tgt - self.levels_10[i]) * if tgt >= self.levels_10[i] { atk } else { rel }).clamp(0.0, 1.0);
            self.levels_10[i] = if nv < 1.0e-4 { 0.0 } else { nv };
            if self.levels_10[i] >= self.peaks_10[i] { self.peaks_10[i] = self.levels_10[i]; self.timers_10[i] = PEAK_HOLD_SEC; }
            else if self.timers_10[i] > 0.0 { self.timers_10[i] = (self.timers_10[i] - dt).max(0.0); }
            else { self.peaks_10[i] = (self.peaks_10[i] - PEAK_DECAY_PER_SEC * dt).max(self.levels_10[i]); }
            sum_e += self.levels_10[i];
        }

        let in_db = if rms <= 1.0e-5 { -60.0 } else { (20.0 * rms.log10()).clamp(-60.0, 0.0) };
        let u_tgt = ((in_db + 60.0) / 60.0).clamp(0.0, 1.0);
        self.u_in_active += (u_tgt - self.u_in_active) * if u_tgt >= self.u_in_active { atk } else { rel };
        let eff_slope = if drc_on { drc_step as f32 } else { 0.0 };
        let delta_tgt = (drc_transfer_u(self.u_in_active, eff_slope) - self.u_in_active).clamp(-0.65, 0.65);
        self.gr_exp_delta += (delta_tgt - self.gr_exp_delta) * atk;
        let mean_e = (sum_e / TA_E1000_NUM_BANDS as f32).clamp(0.0, 1.0);
        self.refl_energy += ((mean_e * 1.15 + punch * 0.25).clamp(0.0, 1.0) - self.refl_energy) * atk;
        self.silent_gate += (1.0 - self.silent_gate) * 0.60;
        self.bounce_energy += (mean_e - self.bounce_energy) * 0.28;
    }
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdTaE1000Esd`.
pub struct VfdTaE1000Provider { bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline }

impl VfdTaE1000Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_ta_e1000_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0, visibility: vis, count: None,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1, visibility: vis, count: None,
                    ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2, visibility: vis, count: None,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
                    },
                },
            ],
        });
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let full_src = format!("{GROUP0_WGSL_HEADER}\n{}", include_str!("../shaders/vfd_ta_e1000.wgsl"));
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_ta_e1000_wgsl"), source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!("[WGSL vfd_ta_e1000] {:?} at {:?}: {}", m.message_type, m.location, m.message);
            }
            panic!("WGSL validation failed for vfd_ta_e1000: {err}");
        }
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_ta_e1000_pipeline"), layout: Some(&layout),
            module: &shader, entry_point: Some("main"), compilation_options: Default::default(), cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdTaE1000Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool { kind == HardwareDisplayKind::VfdTaE1000Esd }
    fn create_controller(&self, device: &wgpu::Device, _queue: &wgpu::Queue, _audio: &AudioGroup0Resources, _kind: HardwareDisplayKind) -> Box<dyn DisplayController> {
        Box::new(VfdTaE1000Controller::new(device, self.bgl.clone(), self.pipeline.clone()))
    }
}

/// Active-only 3-Plane 3-Zone VFD Controller for `hw-ta-e1000` (`Sony ES TA-E1000ESD`).
pub struct VfdTaE1000Controller {
    bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline, uniform_buf: wgpu::Buffer,
    _tex: wgpu::Texture, view: wgpu::TextureView, bg: wgpu::BindGroup,
    out_w: u32, out_h: u32, out_bytes: u64,
    ink_tex: wgpu::Texture, ink_view: wgpu::TextureView, ink_w: u32, ink_h: u32,
    ink_cpu: Vec<u8>, ink_bytes: u64, ink_key: Option<InkCacheKey>, ink_dirty: bool,
    geom: VfdTaE1000Geometry,
    pub audio: TaE1000AudioState,
    peq_on: bool, drc_on: bool, surr_on: bool, selected_band: u8,
    peq_gains_db: [f32; 3], peq_q_steps: [u8; 3], drc_step: i8, vfd_center_mode: u8,
    sf_prog: u8, input_idx: u8, dimmer_gain: f32, phosphor_gain: f32,
    muted: bool, volume_norm: f32, is_bare: bool,
    host_eq_16: [f32; 16], host_eq_active: bool,
    stream_sr_hz: u32, stream_bits: u8, stream_is_float: bool,
    now_playing_utf8: [u8; 64], now_playing_len: u8,
}

impl VfdTaE1000Controller {
    fn make_bg(device: &wgpu::Device, bgl: &wgpu::BindGroupLayout, out_v: &wgpu::TextureView, ubo: &wgpu::Buffer, ink_v: &wgpu::TextureView) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_ta_e1000_bg"), layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(out_v) },
                wgpu::BindGroupEntry { binding: 1, resource: ubo.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(ink_v) },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (640, 260);
        let (tex, view, out_bytes) = controller::create_display_target(device, "sonora_vfd_ta_e1000_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_ta_e1000_uniform"), size: std::mem::size_of::<VfdTaE1000Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let geom = VfdTaE1000Geometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) = create_r8_tex(device, "sonora_vfd_ta_e1000_ink_r8", geom.total_w, geom.top_strip_h + geom.bot_strip_h);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &ink_view);
        Self {
            bgl, pipeline, uniform_buf, _tex: tex, view, bg, out_w: init_w, out_h: init_h, out_bytes,
            ink_tex, ink_view, ink_w: geom.total_w, ink_h: geom.top_strip_h + geom.bot_strip_h,
            ink_cpu: Vec::new(), ink_bytes, ink_key: None, ink_dirty: false, geom,
            audio: TaE1000AudioState::default(),
            peq_on: true, drc_on: true, surr_on: false, selected_band: 1,
            peq_gains_db: [0.0; 3], peq_q_steps: [1; 3], drc_step: 0, vfd_center_mode: 0,
            sf_prog: 0, input_idx: 0, dimmer_gain: 1.0, phosphor_gain: 1.0,
            muted: false, volume_norm: 0.78, is_bare: false, host_eq_16: [0.0; 16], host_eq_active: false,
            stream_sr_hz: 48_000, stream_bits: 24, stream_is_float: false,
            now_playing_utf8: [0; 64], now_playing_len: 0,
        }
    }

    fn current_ink_key(&self) -> InkCacheKey {
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        InkCacheKey {
            out_w: self.out_w, out_h: self.out_h, is_bare: self.is_bare,
            peq_on: self.peq_on, drc_on: self.drc_on, surr_on: self.surr_on,
            drc_step: self.drc_step, vfd_center_mode: self.vfd_center_mode,
            sf_prog: self.sf_prog, input_idx: self.input_idx, muted: self.muted,
            vol_db_tenths: (e1000_volume_norm_to_db(self.volume_norm) * 10.0).round() as i32,
            stream_hash: fnv1a_stream(self.stream_sr_hz, self.stream_bits, self.stream_is_float, &self.now_playing_utf8[..n]),
        }
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (iw, ih) = (g.total_w.max(1), (g.top_strip_h + g.bot_strip_h).max(1));
        let old_b = self.ink_bytes as i64;
        if self.ink_w != iw || self.ink_h != ih {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_ta_e1000_ink_r8", iw, ih);
            self.ink_tex = t; self.ink_view = v; self.ink_w = iw; self.ink_h = ih; self.ink_bytes = b;
        }
        self.ink_cpu.resize((iw * ih) as usize, 0);
        self.ink_cpu.fill(0);
        let mut c = DeckSilkscreenCanvas::new(&mut self.ink_cpu, iw as usize, ih as usize, shared_sans_bold());
        let (wf, top_h, bot_h) = (g.total_w as f32, g.top_strip_h as f32, g.bot_strip_h as f32);
        let top_cy = (top_h * 0.48).round();
        let bot_cy = top_h + (bot_h * 0.50).round();
        let fs_top = (top_h * 0.34).clamp(6.8, 26.0);
        let fs_bot = (bot_h * 0.36).clamp(6.4, 20.0);

        let sr = if self.stream_sr_hz >= 8_000 { self.stream_sr_hz } else { 48_000 };
        let bits = if self.stream_bits > 0 && !self.stream_is_float && self.stream_bits <= 24 { self.stream_bits } else { 24 };
        let in_lbl = TA_E1000_INPUT_LABELS[self.input_idx.min(6) as usize];
        let left_badge = format!("[{in_lbl} \u{00b7} {:.1}kHz {bits}BIT]", sr as f64 / 1000.0);
        c.draw_text(&left_badge, g.z1_rect[0], top_cy, fs_top * 0.90, 0.14, SilkAlign::Left, Some(wf * 0.28));

        let drc_txt = if !self.drc_on { "OFF" } else if self.drc_step > 0 { "COMP" } else if self.drc_step < 0 { "EXP" } else { "LIN" };
        let drc_full = if self.drc_on && self.drc_step != 0 { format!("{drc_txt}{:+}", self.drc_step) } else { drc_txt.to_string() };
        let sf_lbl = TA_E1000_SF_LABELS[self.sf_prog.min(4) as usize];
        let mid_boxes = format!("{}  [D.R.C.: {drc_full}]  [SURR: {sf_lbl}]", if self.peq_on { "[PEQ]" } else { "PEQ" });
        let vol_txt = if self.muted { "[MUTING]".to_string() } else { format!("{:.1} dB", e1000_volume_norm_to_db(self.volume_norm)) };
        let n_t = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        let ticker = std::str::from_utf8(&self.now_playing_utf8[..n_t]).ok().map(str::trim).filter(|s| !s.is_empty()).map(|s| s.chars().take(22).collect::<String>());
        let mid_str = match ticker {
            Some(t) => format!("{mid_boxes}  \u{00b7}  {t}"),
            None => mid_boxes,
        };
        c.draw_text(&mid_str, wf * 0.56, top_cy, fs_top * 0.84, 0.12, SilkAlign::Center, Some(wf * 0.50));
        c.draw_text(&vol_txt, g.z3_rect[0] + g.z3_rect[2], top_cy, fs_top * 0.94, 0.12, SilkAlign::Right, Some(wf * 0.16));

        // Bottom zone legends.
        c.draw_text("-60", g.drc_box_rect[0], bot_cy, fs_bot * 0.86, 0.08, SilkAlign::Left, None);
        c.draw_text("D.R.C.", g.drc_box_rect[0] + g.drc_box_rect[2] * 0.5, bot_cy, fs_bot * 0.90, 0.10, SilkAlign::Center, None);
        c.draw_text("0", g.drc_box_rect[0] + g.drc_box_rect[2], bot_cy, fs_bot * 0.86, 0.08, SilkAlign::Right, None);
        c.draw_text("GR", g.gr_bar_rect[0] + g.gr_bar_rect[2] * 0.5, bot_cy, fs_bot * 0.84, 0.06, SilkAlign::Center, None);

        if self.vfd_center_mode == 1 {
            for (u, lbl) in [(0.04, "0ms"), (0.36, "60"), (0.68, "120"), (0.96, "180ms")] {
                c.draw_text(lbl, g.z2_rect[0] + g.z2_rect[2] * u, bot_cy, fs_bot * 0.84, 0.06, SilkAlign::Center, None);
            }
        } else if self.vfd_center_mode == 2 {
            c.draw_text(&format!("PEQ + EARLY REF \u{00b7} {sf_lbl}"), g.z2_rect[0] + g.z2_rect[2] * 0.5, bot_cy, fs_bot * 0.84, 0.10, SilkAlign::Center, Some(g.z2_rect[2]));
        } else {
            for (u, lbl) in [(0.04, "20"), (0.23, "100"), (0.56, "1k"), (0.86, "10k"), (0.97, "20k")] {
                c.draw_text(lbl, g.z2_rect[0] + g.z2_rect[2] * u, bot_cy, fs_bot * 0.84, 0.06, SilkAlign::Center, None);
            }
        }

        let bw = g.z3_rect[2] / TA_E1000_NUM_BANDS as f32;
        for (i, lbl) in TA_E1000_BAND_SHORT.iter().enumerate() {
            c.draw_text(lbl, g.z3_rect[0] + (i as f32 + 0.5) * bw, bot_cy, fs_bot * 0.82, 0.04, SilkAlign::Center, Some((bw - 2.0).max(10.0)));
        }
        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
        self.ink_bytes as i64 - old_b
    }

    fn pack_10(v: &[f32; TA_E1000_NUM_BANDS]) -> [[f32; 4]; 3] {
        [
            [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
            [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
            [fin0(v[8]), fin0(v[9]), 0.0, 0.0],
        ]
    }
}

impl DisplayController for VfdTaE1000Controller {
    fn display_view(&self) -> &wgpu::TextureView { &self.view }
    fn active_vram_bytes(&self) -> u64 { self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdTaE1000Uniform>() as u64 }
    fn set_master_volume_norm(&mut self, norm: f32) { self.volume_norm = fin0(norm).clamp(0.0, 1.0); }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("e1000_phosphor_gain", PresetParamValue::Float(v)) => self.phosphor_gain = fin0(v).clamp(0.45, 1.65),
                ("e1000_drc_slope", PresetParamValue::Float(v)) => self.drc_step = (fin0(v).round() as i8).clamp(-9, 9),
                ("e1000_dimmer", PresetParamValue::Choice(i)) => self.dimmer_gain = TA_E1000_DIMMER_GAINS[i.min(2)],
                _ => {}
            }
        }
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        let any_eq = state.parametric_eq_l.iter().any(|b| b.gain_db.abs() > 0.05) || state.graphic_eq_db.iter().any(|&g| g.abs() > 0.05);
        self.host_eq_active = !state.dsp_bypass && any_eq;
        for i in 0..16 {
            let hz = 20.0 * 1000.0_f32.powf(i as f32 / 15.0);
            self.host_eq_16[i] = eval_host_eq_db(state, hz);
        }
    }

    fn sync_ta_e1000_panel(
        &mut self, peq_on: bool, drc_on: bool, surr_on: bool, selected_band: u8,
        peq_gains_db: [f32; 3], peq_q_steps: [u8; 3], drc_step: i8, vfd_center_mode: u8,
        sf_prog: u8, input_idx: u8, dimmer_gain: f32, phosphor_gain: f32, muted: bool,
        volume_norm: f32, is_bare_viewport: bool,
    ) {
        self.peq_on = peq_on; self.drc_on = drc_on; self.surr_on = surr_on;
        self.selected_band = selected_band.min(2); self.peq_gains_db = peq_gains_db;
        self.peq_q_steps = peq_q_steps; self.drc_step = drc_step.clamp(-9, 9);
        self.vfd_center_mode = vfd_center_mode.min(2); self.sf_prog = sf_prog.min(4);
        self.input_idx = input_idx.min(6); self.dimmer_gain = fin0(dimmer_gain).clamp(0.25, 1.25);
        self.phosphor_gain = fin0(phosphor_gain).clamp(0.45, 1.65); self.muted = muted;
        self.volume_norm = fin0(volume_norm).clamp(0.0, 1.0); self.is_bare = is_bare_viewport;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.02, 0.16, 0.54],
            color_power: [1.00, 0.64, 0.22, (0.04 + 0.54 * self.audio.bounce_energy.clamp(0.0, 1.0)) * self.dimmer_gain],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let (tw, th) = (width.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX), height.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX));
        let ng = VfdTaE1000Geometry::compute(tw, th, self.is_bare);
        if self.out_w == tw && self.out_h == th && self.geom == ng { return 0; }
        let mut delta = 0i64;
        if self.out_w != tw || self.out_h != th {
            let old_b = self.out_bytes as i64;
            let (tex, view, bytes) = controller::create_display_target(device, "sonora_vfd_ta_e1000_out", tw, th);
            self._tex = tex; self.view = view; self.out_w = tw; self.out_h = th; self.out_bytes = bytes;
            delta += bytes as i64 - old_b;
        }
        self.geom = ng;
        delta += self.rebuild_ink(device);
        self.bg = Self::make_bg(device, &self.bgl, &self.view, &self.uniform_buf, &self.ink_view);
        delta
    }

    fn dispatch_compute(
        &mut self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources, _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot, dt_sec: f32,
    ) {
        self.stream_sr_hz = snap.stream_sample_rate_hz;
        self.stream_bits = snap.stream_bits_per_sample;
        self.stream_is_float = snap.stream_is_float;
        self.now_playing_utf8 = snap.now_playing_utf8;
        self.now_playing_len = snap.now_playing_len;
        if self.ink_key != Some(self.current_ink_key()) {
            // Avoid device handle in dispatch; ink dimensions only change in ensure_resolution.
            if self.ink_w == self.geom.total_w && self.ink_h == self.geom.top_strip_h + self.geom.bot_strip_h {
                let g = self.geom;
                let (iw, ih) = (self.ink_w, self.ink_h);
                self.ink_cpu.resize((iw * ih) as usize, 0);
                self.ink_cpu.fill(0);
                let mut c = DeckSilkscreenCanvas::new(&mut self.ink_cpu, iw as usize, ih as usize, shared_sans_bold());
                let (wf, top_h, bot_h) = (g.total_w as f32, g.top_strip_h as f32, g.bot_strip_h as f32);
                let (top_cy, bot_cy) = ((top_h * 0.48).round(), top_h + (bot_h * 0.50).round());
                let (fs_top, fs_bot) = ((top_h * 0.34).clamp(6.8, 26.0), (bot_h * 0.36).clamp(6.4, 20.0));
                let sr = if self.stream_sr_hz >= 8_000 { self.stream_sr_hz } else { 48_000 };
                let bits = if self.stream_bits > 0 && !self.stream_is_float && self.stream_bits <= 24 { self.stream_bits } else { 24 };
                let in_lbl = TA_E1000_INPUT_LABELS[self.input_idx.min(6) as usize];
                c.draw_text(&format!("[{in_lbl} \u{00b7} {:.1}kHz {bits}BIT]", sr as f64 / 1000.0), g.z1_rect[0], top_cy, fs_top * 0.90, 0.14, SilkAlign::Left, Some(wf * 0.28));
                let drc_txt = if !self.drc_on { "OFF" } else if self.drc_step > 0 { "COMP" } else if self.drc_step < 0 { "EXP" } else { "LIN" };
                let drc_full = if self.drc_on && self.drc_step != 0 { format!("{drc_txt}{:+}", self.drc_step) } else { drc_txt.to_string() };
                let sf_lbl = TA_E1000_SF_LABELS[self.sf_prog.min(4) as usize];
                let mid_boxes = format!("{}  [D.R.C.: {drc_full}]  [SURR: {sf_lbl}]", if self.peq_on { "[PEQ]" } else { "PEQ" });
                let n_t = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
                let mid_str = std::str::from_utf8(&self.now_playing_utf8[..n_t]).ok().map(str::trim).filter(|s| !s.is_empty())
                    .map(|s| format!("{mid_boxes}  \u{00b7}  {}", s.chars().take(22).collect::<String>())).unwrap_or(mid_boxes);
                c.draw_text(&mid_str, wf * 0.56, top_cy, fs_top * 0.84, 0.12, SilkAlign::Center, Some(wf * 0.50));
                let vol_txt = if self.muted { "[MUTING]".to_string() } else { format!("{:.1} dB", e1000_volume_norm_to_db(self.volume_norm)) };
                c.draw_text(&vol_txt, g.z3_rect[0] + g.z3_rect[2], top_cy, fs_top * 0.94, 0.12, SilkAlign::Right, Some(wf * 0.16));
                c.draw_text("-60", g.drc_box_rect[0], bot_cy, fs_bot * 0.86, 0.08, SilkAlign::Left, None);
                c.draw_text("D.R.C.", g.drc_box_rect[0] + g.drc_box_rect[2] * 0.5, bot_cy, fs_bot * 0.90, 0.10, SilkAlign::Center, None);
                c.draw_text("0", g.drc_box_rect[0] + g.drc_box_rect[2], bot_cy, fs_bot * 0.86, 0.08, SilkAlign::Right, None);
                c.draw_text("GR", g.gr_bar_rect[0] + g.gr_bar_rect[2] * 0.5, bot_cy, fs_bot * 0.84, 0.06, SilkAlign::Center, None);
                if self.vfd_center_mode == 1 {
                    for (u, lbl) in [(0.04, "0ms"), (0.36, "60"), (0.68, "120"), (0.96, "180ms")] { c.draw_text(lbl, g.z2_rect[0] + g.z2_rect[2] * u, bot_cy, fs_bot * 0.84, 0.06, SilkAlign::Center, None); }
                } else if self.vfd_center_mode == 2 {
                    c.draw_text(&format!("PEQ + EARLY REF \u{00b7} {sf_lbl}"), g.z2_rect[0] + g.z2_rect[2] * 0.5, bot_cy, fs_bot * 0.84, 0.10, SilkAlign::Center, Some(g.z2_rect[2]));
                } else {
                    for (u, lbl) in [(0.04, "20"), (0.23, "100"), (0.56, "1k"), (0.86, "10k"), (0.97, "20k")] { c.draw_text(lbl, g.z2_rect[0] + g.z2_rect[2] * u, bot_cy, fs_bot * 0.84, 0.06, SilkAlign::Center, None); }
                }
                let bw = g.z3_rect[2] / TA_E1000_NUM_BANDS as f32;
                for (i, lbl) in TA_E1000_BAND_SHORT.iter().enumerate() { c.draw_text(lbl, g.z3_rect[0] + (i as f32 + 0.5) * bw, bot_cy, fs_bot * 0.82, 0.04, SilkAlign::Center, Some((bw - 2.0).max(10.0))); }
                self.ink_key = Some(self.current_ink_key());
                self.ink_dirty = true;
            }
        }
        if self.ink_dirty {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo { texture: &self.ink_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                &self.ink_cpu,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(self.ink_w), rows_per_image: Some(self.ink_h) },
                wgpu::Extent3d { width: self.ink_w, height: self.ink_h, depth_or_array_layers: 1 },
            );
            self.ink_dirty = false;
        }
        self.audio.step_audio(snap, dt_sec, self.drc_on, self.drc_step);
        let g = self.geom;
        let local_flat = self.peq_gains_db.iter().all(|&v| v.abs() < 0.05);
        let mirror_host = self.is_bare && local_flat && self.host_eq_active && self.peq_on;
        let mut h_eq = [[0.0_f32; 4]; 4];
        for i in 0..4 { h_eq[i] = [self.host_eq_16[i * 4], self.host_eq_16[i * 4 + 1], self.host_eq_16[i * 4 + 2], self.host_eq_16[i * 4 + 3]]; }
        let u = VfdTaE1000Uniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.top_strip_h as f32, g.bot_strip_h as f32],
            z1_rect: g.z1_rect, drc_box_rect: g.drc_box_rect, gr_bar_rect: g.gr_bar_rect,
            z2_rect: g.z2_rect, z3_rect: g.z3_rect,
            optics: [self.dimmer_gain, self.phosphor_gain, self.audio.silent_gate, self.audio.punch],
            state_a: [f32::from(self.peq_on), f32::from(self.drc_on), f32::from(self.surr_on), self.vfd_center_mode as f32],
            state_b: [self.drc_step as f32, self.sf_prog as f32, self.selected_band as f32, f32::from(self.muted)],
            audio_a: [self.audio.u_in_active, self.audio.gr_exp_delta, self.audio.refl_energy, self.audio.wave_phase],
            peq_gains: [fin0(self.peq_gains_db[0]), fin0(self.peq_gains_db[1]), fin0(self.peq_gains_db[2]), f32::from(mirror_host)],
            peq_qs: [TA_E1000_Q_VALUES[self.peq_q_steps[0].min(3) as usize], TA_E1000_Q_VALUES[self.peq_q_steps[1].min(3) as usize], TA_E1000_Q_VALUES[self.peq_q_steps[2].min(3) as usize], 0.0],
            levels_10: Self::pack_10(&self.audio.levels_10),
            peaks_10: Self::pack_10(&self.audio.peaks_10),
            host_eq_16: h_eq,
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor { label: Some("sonora_vfd_ta_e1000_pass"), timestamp_writes: None });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ta_e1000_drc_curve_5k_vram_and_silence_zero_stop() {
        assert!((drc_transfer_u(0.5, 0.0) - 0.5).abs() < 1e-5);
        assert!(drc_transfer_u(0.85, 9.0) < 0.85, "compressor must attenuate peaks");
        assert!(drc_transfer_u(0.30, -9.0) < 0.30, "expander must pull down low levels");
        assert_eq!(std::mem::size_of::<VfdTaE1000Uniform>() % 16, 0);

        let g5k = VfdTaE1000Geometry::compute(5120, 1440, true);
        let total = (5120u64 * 1440 * 8) + (g5k.total_w as u64 * (g5k.top_strip_h + g5k.bot_strip_h) as u64) + std::mem::size_of::<VfdTaE1000Uniform>() as u64;
        assert!(total <= crate::quality::MAX_PRESET_VRAM_BYTES, "5K Bare VRAM {total} > 64 MiB");

        let mut st = TaE1000AudioState::default();
        let mut hot = AudioFrameSnapshot::default();
        for b in 0..31 { hot.iso31_mid[b] = 0.65; hot.iso31_l[b] = 0.65; hot.iso31_r[b] = 0.65; }
        for _ in 0..20 { st.step_audio(&hot, 1.0 / 60.0, true, 6); }
        assert!(st.silent_gate > 0.5 && st.u_in_active > 0.5 && st.gr_exp_delta.abs() > 0.02);
        let silent = AudioFrameSnapshot::default();
        for _ in 0..90 { st.step_audio(&silent, 1.0 / 60.0, true, 6); }
        assert_eq!(st.silent_gate, 0.0);
        assert_eq!(st.u_in_active, 0.0);
        assert_eq!(st.gr_exp_delta, 0.0);
        assert_eq!(st.levels_10, [0.0; TA_E1000_NUM_BANDS]);
        assert_eq!(st.peaks_10, [0.0; TA_E1000_NUM_BANDS]);
    }
}
