use std::f32::consts::TAU;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

pub const E9000_NUM_BANDS: usize = 18;
const PEAK_HOLD_SEC: f32 = 0.62;
const PEAK_DECAY_PER_SEC: f32 = 0.56;
const ATTACK_RATE: f32 = 24.0;
const RELEASE_RATE: f32 = 6.2;

pub const E9000_INPUTS: [&str; 8] = [
    "DVD OPT", "CD COAX", "MD/DAT", "TV/SAT", "LD/RF", "TAPE", "TUNER", "PHONO",
];
pub const E9000_SOUND_FIELDS: [&str; 5] = [
    "2CH DIRECT", "CINEMA EX-A", "VIRTUAL M.D.", "HALL A", "JAZZ CLUB",
];
pub const E9000_EQ_PRESETS: [&str; 4] = ["FLAT", "CINEMA REF", "WARM ES", "DYNAMIC"];
pub const E9000_DIMMER_GAINS: [f32; 4] = [1.00, 0.80, 0.62, 0.46];

pub const E9000_BANDS_18_HZ: [f32; E9000_NUM_BANDS] = [
    25.0, 37.0, 55.0, 82.0, 122.0, 181.0, 269.0, 400.0, 594.0,
    883.0, 1312.0, 1950.0, 2898.0, 4307.0, 6400.0, 9512.0, 14_135.0, 20_000.0,
];

/// Calibrated volume curve: `0.0 -> -72.0 dB`, `0.78 -> -18.0 dB`, `1.0 -> 0.0 dB`.
#[inline]
pub fn e9000_volume_norm_to_db(norm: f32) -> f32 {
    let n = fin0(norm).clamp(0.0, 1.0);
    if n <= 0.78 {
        -72.0 + (n / 0.78) * 54.0
    } else {
        -18.0 + ((n - 0.78) / 0.22) * 18.0
    }
}

/// Exact integer-snapped VFD layout for `Sony ES TA-E9000ES`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdTaE9000Geometry {
    pub total_w: u32, pub total_h: u32, pub ink_w: u32, pub ink_h: u32, pub is_bare: bool,
    pub top_h: f32, pub bot_h: f32,
    pub plot_x0: f32, pub plot_y0: f32, pub plot_w: f32, pub plot_h: f32,
    pub spk_x0: f32, pub spk_y0: f32, pub spk_w: f32, pub spk_h: f32,
}

impl VfdTaE9000Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(128, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(64, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);
        let (ink_w, ink_h) = if (tw as u64) * (th as u64) <= 2_097_152 {
            (tw, th)
        } else {
            ((tw / 2).max(1), (th / 2).max(1))
        };
        let top_h = (hf * 0.175).round().clamp(18.0, if is_bare { 72.0 } else { 44.0 });
        let bot_h = (hf * 0.115).round().clamp(12.0, if is_bare { 44.0 } else { 26.0 });
        let spk_w = (wf * 0.180).round().clamp(24.0, (wf * 0.24).max(24.0));
        let spk_x0 = (wf - spk_w - (wf * 0.014).round().max(4.0)).round();
        let spk_y0 = top_h + 4.0;
        let spk_h = (hf - top_h - bot_h - 8.0).max(40.0);
        let plot_x0 = (wf * 0.022).round().max(8.0);
        let plot_w = (spk_x0 - plot_x0 - (wf * 0.020).round().max(8.0)).max(80.0);
        let plot_y0 = top_h + 4.0;
        let plot_h = (hf - top_h - bot_h - 8.0).max(40.0);
        Self { total_w: tw, total_h: th, ink_w, ink_h, is_bare, top_h, bot_h, plot_x0, plot_y0, plot_w, plot_h, spk_x0, spk_y0, spk_w, spk_h }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdTaE9000Uniform {
    pub canvas: [f32; 4],
    pub plot_rect: [f32; 4],
    pub spk_rect: [f32; 4],
    pub optics: [f32; 4],
    pub state_a: [f32; 4],
    pub audio_a: [f32; 4],
    pub spk_lvls_a: [f32; 4],
    pub spk_lvls_b: [f32; 4],
    pub levels_18: [[f32; 4]; 5],
    pub peaks_18: [[f32; 4]; 5],
}

impl Default for VfdTaE9000Uniform {
    fn default() -> Self { Self::zeroed() }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    ink_w: u32, ink_h: u32, is_bare: bool, vfd_mode: u8, sf_mode: u8, eq_preset: u8,
    input_idx: u8, stream_diag: bool, muted: bool, vol_db_tenths: i32, stream_hash: u64,
}

fn fnv1a_stream(sr: u32, bits: u8, is_float: bool, title: &[u8]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    let mut mix = |b: u8| { h ^= b as u64; h = h.wrapping_mul(0x0000_0100_0000_01b3); };
    for b in sr.to_le_bytes() { mix(b); }
    mix(bits);
    mix(u8::from(is_float));
    for &b in title { mix(b); }
    h
}

fn create_r8_tex(device: &wgpu::Device, label: &str, w: u32, h: u32) -> (wgpu::Texture, wgpu::TextureView, u64) {
    let (tw, th) = (w.max(1), h.max(1));
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d { width: tw, height: th, depth_or_array_layers: 1 },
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
fn sample_band_fallback(spec_512: &[f32; 512], fc: f32) -> f32 {
    let ls = 1000.0_f32.ln();
    let b0 = ((((fc * 0.80).max(20.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).floor() as usize;
    let b1 = ((((fc * 1.24).min(20_000.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).ceil() as usize;
    let (mut pk, mut sum, mut n) = (0.0_f32, 0.0_f32, 0usize);
    for v in &spec_512[b0.min(511)..=b1.min(511)] {
        let fv = fin0(*v).max(0.0);
        pk = pk.max(fv);
        sum += fv;
        n += 1;
    }
    (pk * 0.65 + (sum / n.max(1) as f32) * 0.35).clamp(0.0, 1.0)
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdTaE9000Es`.
pub struct VfdTaE9000Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdTaE9000Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_ta_e9000_bgl"),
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
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2, visibility: vis, count: None,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                },
            ],
        });
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let full_src = format!("{GROUP0_WGSL_HEADER}\n{}", include_str!("../shaders/vfd_ta_e9000.wgsl"));
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_ta_e9000_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!("[WGSL vfd_ta_e9000] {:?} at {:?}: {}", m.message_type, m.location, m.message);
            }
            panic!("WGSL validation failed for vfd_ta_e9000: {err}");
        }
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_ta_e9000_pipeline"),
            layout: Some(&layout),
            module: &shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdTaE9000Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VfdTaE9000Es
    }
    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(TaE9000VfdDisplay::new(device, self.bgl.clone(), self.pipeline.clone()))
    }
}

/// Zero-allocation CPU ballistics state strictly locked to exact `0.0` in digital silence.
#[derive(Clone, Copy, Debug)]
pub struct TaE9000AudioState {
    pub levels_18: [f32; E9000_NUM_BANDS],
    pub peaks_18: [f32; E9000_NUM_BANDS],
    pub timers_18: [f32; E9000_NUM_BANDS],
    /// `[L, C, R, SL, SR, SW]`
    pub ch_6: [f32; 6],
    pub mid_energy: f32,
    pub side_energy: f32,
    pub sub_energy: f32,
    pub wave_phase: f32,
    pub punch: f32,
    pub silent_gate: f32,
    pub bounce_energy: f32,
}

impl Default for TaE9000AudioState {
    fn default() -> Self {
        Self {
            levels_18: [0.0; E9000_NUM_BANDS],
            peaks_18: [0.0; E9000_NUM_BANDS],
            timers_18: [0.0; E9000_NUM_BANDS],
            ch_6: [0.0; 6],
            mid_energy: 0.0,
            side_energy: 0.0,
            sub_energy: 0.0,
            wave_phase: 0.0,
            punch: 0.0,
            silent_gate: 0.0,
            bounce_energy: 0.0,
        }
    }
}

impl TaE9000AudioState {
    pub fn step_audio(&mut self, snap: &AudioFrameSnapshot, dt_sec: f32, sf_mode: u8) {
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        let (mut sq_l, mut sq_r, mut pk_pcm) = (0.0_f32, 0.0_f32, 0.0_f32);
        for i in 0..512 {
            let l = fin0(snap.pcm_lr[i][0]).abs().max(fin0(snap.waveform_512_l[i]).abs());
            let r = fin0(snap.pcm_lr[i][1]).abs().max(fin0(snap.waveform_512_r[i]).abs());
            sq_l += l * l;
            sq_r += r * r;
            pk_pcm = pk_pcm.max(l.max(r));
        }
        let mut iso_sq = 0.0_f32;
        for b in 0..31 {
            let v = fin0(snap.iso31_mid[b]).max(fin0(snap.iso31_l[b])).max(fin0(snap.iso31_r[b])).max(0.0);
            iso_sq += v * v;
        }
        let rms_lin = if controller::is_snapshot_silent(snap) && pk_pcm <= 5.0e-4 {
            0.0
        } else {
            ((sq_l + sq_r) / 1024.0).sqrt().max((iso_sq / 31.0).sqrt())
        };

        if rms_lin > 1.5e-4 {
            let atk = 1.0 - (-dt * ATTACK_RATE).exp();
            let rel = 1.0 - (-dt * RELEASE_RATE).exp();
            let has_iso = controller::snapshot_has_iso31(snap);
            let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
            self.punch = punch;
            self.wave_phase = (self.wave_phase + dt * 2.2).rem_euclid(TAU);

            let mut sum_e = 0.0_f32;
            for (bi, &fc) in E9000_BANDS_18_HZ.iter().enumerate() {
                let tgt = if has_iso {
                    let lin = controller::sample_iso31_lin_log(&snap.iso31_mid, fc).max(
                        0.5 * (controller::sample_iso31_lin_log(&snap.iso31_l, fc)
                            + controller::sample_iso31_lin_log(&snap.iso31_r, fc)),
                    );
                    if lin <= 1.0e-5 {
                        0.0
                    } else {
                        let perc = controller::sample_iso31_lin_log(&snap.percussive_energy_31, fc);
                        (controller::iso31_lin_to_rta01(lin)
                            * (1.06 + 0.16 * bi as f32 / (E9000_NUM_BANDS - 1) as f32)
                            + 0.12 * controller::iso31_lin_to_rta01(perc) * punch)
                            .clamp(0.0, 1.0)
                    }
                } else {
                    sample_band_fallback(&snap.bands_512_mid, fc)
                };
                let cur = self.levels_18[bi];
                let nv = (cur + (tgt - cur) * if tgt >= cur { atk } else { rel }).clamp(0.0, 1.0);
                self.levels_18[bi] = nv;
                if nv >= self.peaks_18[bi] {
                    self.peaks_18[bi] = nv;
                    self.timers_18[bi] = PEAK_HOLD_SEC;
                } else if self.timers_18[bi] > 0.0 {
                    self.timers_18[bi] = (self.timers_18[bi] - dt).max(0.0);
                } else {
                    self.peaks_18[bi] = (self.peaks_18[bi] - PEAK_DECAY_PER_SEC * dt).max(nv);
                }
                sum_e += nv;
            }

            // 5.1 channel energies: L, R, Mid (C), Side (SL/SR), <80Hz Sub (SW).
            let (mut l_sum, mut r_sum, mut mid_s, mut side_s, mut sub_s) = (0.0_f32, 0.0_f32, 0.0_f32, 0.0_f32, 0.0_f32);
            for b in 0..31 {
                let vl = if has_iso { fin0(snap.iso31_l[b]).max(0.0) } else { fin0(snap.bands_512_l[(b * 16).min(511)]).max(0.0) };
                let vr = if has_iso { fin0(snap.iso31_r[b]).max(0.0) } else { fin0(snap.bands_512_r[(b * 16).min(511)]).max(0.0) };
                l_sum += vl * vl;
                r_sum += vr * vr;
                if (10..=24).contains(&b) {
                    mid_s += 0.5 * (vl + vr);
                    side_s += (vl - vr).abs();
                }
                if b <= 6 {
                    sub_s += 0.5 * (vl + vr);
                }
            }
            let norm_ch = |v: f32| if has_iso { controller::iso31_lin_to_rta01(v) } else { v.clamp(0.0, 1.0) };
            let t_l = norm_ch((l_sum / 31.0).sqrt());
            let t_r = norm_ch((r_sum / 31.0).sqrt());
            let t_mid = norm_ch(mid_s / 15.0);
            let t_side = (norm_ch(side_s / 15.0) * 1.15 + 0.18 * (t_l + t_r) * 0.5).clamp(0.0, 1.0);
            let t_sub = norm_ch(sub_s / 7.0);
            let sur = sf_mode != 0;
            let targets = [
                t_l,
                if sur { t_mid } else { 0.0 },
                t_r,
                if sur { (t_side * 0.96).min(1.0) } else { 0.0 },
                if sur { (t_side * 1.04).min(1.0) } else { 0.0 },
                if sur { t_sub } else { 0.0 },
            ];
            for (c, t) in self.ch_6.iter_mut().zip(targets) {
                *c += (t - *c) * if t >= *c { atk } else { rel };
                if *c < 1.0e-4 { *c = 0.0; }
            }
            self.mid_energy += (t_mid - self.mid_energy) * atk;
            self.side_energy += (t_side - self.side_energy) * atk;
            self.sub_energy += (t_sub - self.sub_energy) * atk;
            self.silent_gate += (1.0 - self.silent_gate) * 0.55;
            self.bounce_energy += ((sum_e / E9000_NUM_BANDS as f32).clamp(0.0, 1.0) - self.bounce_energy) * 0.28;
        } else {
            // Gate C strict silence lock: monotonic exp(-dt * 30.0) decay snapping < 1e-4 to 0.0.
            let damp = (-dt * 30.0).exp();
            let decay = |v: &mut f32| {
                *v *= damp;
                if !v.is_finite() || *v < 1.0e-4 { *v = 0.0; }
            };
            for arr in [&mut self.levels_18, &mut self.peaks_18, &mut self.timers_18] {
                for v in arr { decay(v); }
            }
            for v in &mut self.ch_6 { decay(v); }
            for v in [&mut self.mid_energy, &mut self.side_energy, &mut self.sub_energy, &mut self.punch, &mut self.silent_gate, &mut self.bounce_energy] {
                decay(v);
            }
        }
    }
}

/// Active-only 3-Plane Warm Amber-Gold & Ice-Aqua VFD Controller for `hw-ta-e9000`.
pub struct TaE9000VfdDisplay {
    bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline, uniform_buf: wgpu::Buffer,
    _tex: wgpu::Texture, view: wgpu::TextureView, bg: wgpu::BindGroup,
    out_w: u32, out_h: u32, out_bytes: u64,
    ink_tex: wgpu::Texture, ink_view: wgpu::TextureView, ink_w: u32, ink_h: u32,
    ink_cpu: Vec<u8>, ink_bytes: u64, ink_key: Option<InkCacheKey>, ink_dirty: bool,
    geom: VfdTaE9000Geometry,
    pub audio: TaE9000AudioState,
    vfd_mode: u8, sf_mode: u8, eq_preset: u8, input_idx: u8,
    stream_diag: bool, dimmer_gain: f32, muted: bool, volume_norm: f32,
    is_bare: bool, phosphor_core: f32,
    stream_sr_hz: u32, stream_bits: u8, stream_is_float: bool,
    now_playing_utf8: [u8; 64], now_playing_len: u8,
}

impl TaE9000VfdDisplay {
    fn make_bg(device: &wgpu::Device, bgl: &wgpu::BindGroupLayout, view: &wgpu::TextureView, ubo: &wgpu::Buffer, ink: &wgpu::TextureView) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_ta_e9000_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(view) },
                wgpu::BindGroupEntry { binding: 1, resource: ubo.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(ink) },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (640, 220);
        let (tex, view, out_bytes) = controller::create_display_target(device, "sonora_vfd_ta_e9000_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_ta_e9000_uniform"),
            size: std::mem::size_of::<VfdTaE9000Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = VfdTaE9000Geometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) = create_r8_tex(device, "sonora_vfd_ta_e9000_ink_r8", geom.ink_w, geom.ink_h);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &ink_view);
        let mut this = Self {
            bgl, pipeline, uniform_buf, _tex: tex, view, bg,
            out_w: init_w, out_h: init_h, out_bytes,
            ink_tex, ink_view, ink_w: geom.ink_w, ink_h: geom.ink_h,
            ink_cpu: Vec::new(), ink_bytes, ink_key: None, ink_dirty: false, geom,
            audio: TaE9000AudioState::default(),
            vfd_mode: 0, sf_mode: 0, eq_preset: 0, input_idx: 0,
            stream_diag: false, dimmer_gain: 1.0, muted: false, volume_norm: 0.78,
            is_bare: false, phosphor_core: 0.46,
            stream_sr_hz: 48_000, stream_bits: 24, stream_is_float: false,
            now_playing_utf8: [0; 64], now_playing_len: 0,
        };
        this.rasterize_ink();
        this
    }

    fn current_ink_key(&self) -> InkCacheKey {
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        InkCacheKey {
            ink_w: self.geom.ink_w, ink_h: self.geom.ink_h, is_bare: self.geom.is_bare,
            vfd_mode: self.vfd_mode, sf_mode: self.sf_mode, eq_preset: self.eq_preset,
            input_idx: self.input_idx, stream_diag: self.stream_diag, muted: self.muted,
            vol_db_tenths: (e9000_volume_norm_to_db(self.volume_norm) * 10.0).round() as i32,
            stream_hash: fnv1a_stream(self.stream_sr_hz, self.stream_bits, self.stream_is_float, &self.now_playing_utf8[..n]),
        }
    }

    fn rasterize_ink(&mut self) {
        let g = self.geom;
        let (bw, bh) = (g.ink_w as usize, g.ink_h as usize);
        let (sx, sy) = (g.ink_w as f32 / g.total_w as f32, g.ink_h as f32 / g.total_h as f32);
        self.ink_cpu.resize(bw * bh, 0);
        self.ink_cpu.fill(0);
        let mut c = DeckSilkscreenCanvas::new(&mut self.ink_cpu, bw, bh, shared_sans_bold());
        let fs_top = (g.top_h * 0.40 * sy).clamp(6.5, 24.0);
        let fs_bot = (g.bot_h * 0.48 * sy).clamp(6.0, 18.0);
        let fs_spk = (g.spk_w * 0.125 * sx).clamp(5.5, 16.0);

        // Top dot-matrix header: [INPUT] + format | GSMTC or STREAM diagnostic | volume or [MUTING].
        let sr = if self.stream_sr_hz >= 8_000 { self.stream_sr_hz } else { 48_000 };
        let bits = if self.stream_bits > 0 { self.stream_bits } else { 24 };
        let spdif_bits = if self.stream_is_float || bits > 24 { 24 } else { bits };
        let sr_khz = (sr as f64 / 1000.0).round() as u32;
        let fmt_txt = format!("{:.1}kHz {spdif_bits}BIT", sr as f64 / 1000.0);
        let in_lbl = E9000_INPUTS[self.input_idx.min(7) as usize];
        let sf_lbl = E9000_SOUND_FIELDS[self.sf_mode.min(4) as usize];
        let eq_lbl = E9000_EQ_PRESETS[self.eq_preset.min(3) as usize];
        let top_cy = g.top_h * 0.50 * sy;
        let wf = g.total_w as f32;
        c.draw_text(&format!("[{in_lbl}]"), 8.0 * sx, top_cy, fs_top, 0.12, SilkAlign::Left, Some(wf * 0.22 * sx));

        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        let ticker = if self.stream_diag {
            format!("LINEAR PCM [{sr_khz}kHz] >>> STREAM=PCM {spdif_bits}BITS")
        } else {
            std::str::from_utf8(&self.now_playing_utf8[..n]).ok().map(str::trim).filter(|s| !s.is_empty())
                .map(|s| format!("{fmt_txt} \u{00b7} {}", s.chars().take(28).collect::<String>()))
                .unwrap_or_else(|| format!("{fmt_txt} \u{00b7} {sf_lbl}"))
        };
        c.draw_text(&ticker, wf * 0.50 * sx, top_cy, fs_top * 0.86, 0.10, SilkAlign::Center, Some(wf * 0.54 * sx));

        let vol_txt = if self.muted {
            "[MUTING]".to_string()
        } else {
            format!("{:.1} dB", e9000_volume_norm_to_db(self.volume_norm))
        };
        c.draw_text(&vol_txt, (wf - 8.0) * sx, top_cy, fs_top * 0.96, 0.12, SilkAlign::Right, Some(wf * 0.20 * sx));

        // Bottom Hz scale / active mode readout.
        let bot_cy = (g.total_h as f32 - g.bot_h * 0.50) * sy;
        if self.vfd_mode == 1 {
            c.draw_text(&format!("DCS 5.1 STAGE \u{00b7} {sf_lbl}"), (g.plot_x0 + g.plot_w * 0.5) * sx, bot_cy, fs_bot, 0.14, SilkAlign::Center, Some(g.plot_w * 0.94 * sx));
        } else if self.vfd_mode == 2 {
            c.draw_text(&format!("20Hz  \u{00b7}  EQ: {eq_lbl}  \u{00b7}  \u{00b1}12dB  \u{00b7}  20kHz"), (g.plot_x0 + g.plot_w * 0.5) * sx, bot_cy, fs_bot, 0.12, SilkAlign::Center, Some(g.plot_w * 0.94 * sx));
        } else {
            for (u, lbl) in [(0.03, "25"), (0.14, "63"), (0.27, "160"), (0.40, "400"), (0.53, "1k"), (0.67, "2.5k"), (0.81, "6.3k"), (0.95, "20k")] {
                c.draw_text(lbl, (g.plot_x0 + g.plot_w * u) * sx, bot_cy, fs_bot * 0.90, 0.08, SilkAlign::Center, Some(36.0 * sx));
            }
        }
        c.draw_text("5.1 CH", (g.spk_x0 + g.spk_w * 0.5) * sx, bot_cy, fs_bot * 0.88, 0.12, SilkAlign::Center, Some(g.spk_w * sx));

        // Persistent right-hand 5.1 speaker box labels in upper slot (clear of lower live fill bar).
        let cw = (g.spk_w - 8.0) / 3.0;
        let rh = (g.spk_h - 10.0) / 3.0;
        for (lbl, cx_r, cy_r) in [
            ("L", cw * 0.5 + 1.0, rh * 0.34 + 1.0),
            ("C", cw * 1.5 + 4.0, rh * 0.34 + 1.0),
            ("R", cw * 2.5 + 7.0, rh * 0.34 + 1.0),
            ("SL", cw * 0.65 + 2.0, rh * 1.34 + 5.0),
            ("SR", cw * 2.35 + 6.0, rh * 1.34 + 5.0),
            ("SW", g.spk_w * 0.5, rh * 2.34 + 8.5),
        ] {
            c.draw_text(lbl, (g.spk_x0 + cx_r) * sx, (g.spk_y0 + cy_r) * sy, fs_spk, 0.06, SilkAlign::Center, Some(cw * sx));
        }

        self.ink_key = Some(self.current_ink_key());
        self.ink_dirty = true;
    }

    fn pack_18(v: &[f32; E9000_NUM_BANDS]) -> [[f32; 4]; 5] {
        [
            [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
            [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
            [fin0(v[8]), fin0(v[9]), fin0(v[10]), fin0(v[11])],
            [fin0(v[12]), fin0(v[13]), fin0(v[14]), fin0(v[15])],
            [fin0(v[16]), fin0(v[17]), 0.0, 0.0],
        ]
    }
}

impl DisplayController for TaE9000VfdDisplay {
    fn display_view(&self) -> &wgpu::TextureView { &self.view }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdTaE9000Uniform>() as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("e9000_vfd_mode", PresetParamValue::Choice(idx)) => self.vfd_mode = (idx as u8).min(2),
                ("e9000_sound_field", PresetParamValue::Choice(idx)) => self.sf_mode = (idx as u8).min(4),
                ("phosphor_core", PresetParamValue::Float(v)) => self.phosphor_core = fin0(v).clamp(0.0, 1.0),
                _ => {}
            }
        }
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        self.volume_norm = fin0(norm).clamp(0.0, 1.0);
    }

    fn sync_ta_e9000_panel(
        &mut self, vfd_mode: u8, sf_mode: u8, eq_preset: u8, input_idx: u8,
        stream_diag: bool, dimmer_gain: f32, muted: bool, volume_norm: f32, is_bare_viewport: bool,
    ) {
        self.vfd_mode = vfd_mode.min(2);
        self.sf_mode = sf_mode.min(4);
        self.eq_preset = eq_preset.min(3);
        self.input_idx = input_idx.min(7);
        self.stream_diag = stream_diag;
        self.dimmer_gain = fin0(dimmer_gain).clamp(0.25, 1.25);
        self.muted = muted;
        self.volume_norm = fin0(volume_norm).clamp(0.0, 1.0);
        self.is_bare = is_bare_viewport;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, -0.02, 0.16, 0.52],
            color_power: [1.00, 0.72, 0.30, (0.04 + 0.52 * self.audio.bounce_energy.clamp(0.0, 1.0)) * self.dimmer_gain],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let (tw, th) = (width.clamp(128, crate::quality::MAX_RENDER_WIDTH_PX), height.clamp(64, crate::quality::MAX_RENDER_HEIGHT_PX));
        let new_geom = VfdTaE9000Geometry::compute(tw, th, self.is_bare);
        if self.out_w == tw && self.out_h == th && self.geom == new_geom { return 0; }
        let mut delta = 0i64;
        if self.out_w != tw || self.out_h != th {
            let old_b = self.out_bytes as i64;
            let (tex, view, bytes) = controller::create_display_target(device, "sonora_vfd_ta_e9000_out", tw, th);
            self._tex = tex; self.view = view; self.out_w = tw; self.out_h = th; self.out_bytes = bytes;
            delta += bytes as i64 - old_b;
        }
        let old_ink = self.ink_bytes as i64;
        if self.ink_w != new_geom.ink_w || self.ink_h != new_geom.ink_h {
            let (tex, view, bytes) = create_r8_tex(device, "sonora_vfd_ta_e9000_ink_r8", new_geom.ink_w, new_geom.ink_h);
            self.ink_tex = tex; self.ink_view = view; self.ink_w = new_geom.ink_w; self.ink_h = new_geom.ink_h;
            self.ink_bytes = bytes; self.ink_key = None;
            delta += bytes as i64 - old_ink;
        }
        self.geom = new_geom;
        self.rasterize_ink();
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
        if self.ink_key != Some(self.current_ink_key()) { self.rasterize_ink(); }
        if self.ink_dirty {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo { texture: &self.ink_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                &self.ink_cpu,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(self.ink_w), rows_per_image: Some(self.ink_h) },
                wgpu::Extent3d { width: self.ink_w, height: self.ink_h, depth_or_array_layers: 1 },
            );
            self.ink_dirty = false;
        }
        self.audio.step_audio(snap, dt_sec, self.sf_mode);
        let g = self.geom;
        let u = VfdTaE9000Uniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.top_h, g.bot_h],
            plot_rect: [g.plot_x0, g.plot_y0, g.plot_w, g.plot_h],
            spk_rect: [g.spk_x0, g.spk_y0, g.spk_w, g.spk_h],
            optics: [self.dimmer_gain, self.phosphor_core, self.audio.wave_phase, self.audio.silent_gate],
            state_a: [self.vfd_mode as f32, self.sf_mode as f32, self.eq_preset as f32, if self.muted { 1.0 } else { 0.0 }],
            audio_a: [self.audio.punch, self.audio.mid_energy, self.audio.side_energy, self.audio.sub_energy],
            spk_lvls_a: [self.audio.ch_6[0], self.audio.ch_6[1], self.audio.ch_6[2], self.audio.ch_6[3]],
            spk_lvls_b: [self.audio.ch_6[4], self.audio.ch_6[5], 0.0, 0.0],
            levels_18: Self::pack_18(&self.audio.levels_18),
            peaks_18: Self::pack_18(&self.audio.peaks_18),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_ta_e9000_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("vfd_mode".into(), self.vfd_mode as f32),
            ("sf_mode".into(), self.sf_mode as f32),
            ("eq_preset".into(), self.eq_preset as f32),
            ("muted".into(), if self.muted { 1.0 } else { 0.0 }),
            ("dimmer_gain".into(), self.dimmer_gain),
            ("phosphor_core".into(), self.phosphor_core),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rta_and_51_channels_decay_strictly_to_zero_in_silence() {
        let mut st = TaE9000AudioState::default();
        let mut loud = AudioFrameSnapshot::default();
        for i in 0..512 {
            loud.pcm_lr[i] = [0.65, -0.42];
            loud.waveform_512_l[i] = 0.65;
            loud.waveform_512_r[i] = -0.42;
        }
        for b in 0..31 {
            loud.iso31_mid[b] = 0.62;
            loud.iso31_l[b] = 0.72;
            loud.iso31_r[b] = 0.44;
            loud.percussive_energy_31[b] = 0.50;
        }
        loud.transient_punch = 0.85;
        for _ in 0..30 { st.step_audio(&loud, 1.0 / 60.0, 1); }
        assert!(st.levels_18[3] > 0.25 && st.peaks_18[3] >= st.levels_18[3]);
        assert!(st.ch_6.iter().all(|&v| v > 0.20));

        let silent = AudioFrameSnapshot::default();
        for _ in 0..45 { st.step_audio(&silent, 1.0 / 60.0, 1); }
        assert!(st.levels_18.iter().all(|&v| v == 0.0));
        assert!(st.peaks_18.iter().all(|&v| v == 0.0));
        assert!(st.ch_6.iter().all(|&v| v == 0.0));
        assert_eq!((st.mid_energy, st.side_energy, st.sub_energy, st.silent_gate), (0.0, 0.0, 0.0, 0.0));
        assert_eq!(std::mem::size_of::<VfdTaE9000Uniform>() % 16, 0);
        assert!((e9000_volume_norm_to_db(0.78) - (-18.0)).abs() < 1.0e-4);
        assert!((e9000_volume_norm_to_db(0.0) - (-72.0)).abs() < 1.0e-4);
        assert!((e9000_volume_norm_to_db(1.0) - 0.0).abs() < 1.0e-4);
    }

    #[test]
    fn vram_stays_below_64mib_at_5k_bare_spectrum() {
        let g = VfdTaE9000Geometry::compute(5120, 1440, true);
        let total = (g.total_w as u64) * (g.total_h as u64) * 8 + (g.ink_w as u64) * (g.ink_h as u64) + std::mem::size_of::<VfdTaE9000Uniform>() as u64;
        assert!(total <= crate::MAX_PRESET_VRAM_BYTES, "5K VRAM {total} > 64 MiB");
    }
}
