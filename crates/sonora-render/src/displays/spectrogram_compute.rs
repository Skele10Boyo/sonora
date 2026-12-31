use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::displays::spectrogram_view::{SpectrogramViewResources, SpectrogramViewUniform};
use crate::glb_scene::GlbScene;

pub const SPEC_HISTORY_COLS: u32 = 1024;
pub const SPEC_FREQ_BINS: u32 = 512;
pub const SPEC_HISTORY_TEX_BYTES: u64 = (SPEC_HISTORY_COLS as u64) * (SPEC_FREQ_BINS as u64) * 8;
pub const SPEC_RING_BUF_BYTES: u64 = (SPEC_HISTORY_COLS as u64) * (SPEC_FREQ_BINS as u64) * 8;
pub const SPEC_TRACE_TEX_BYTES: u64 = (SPEC_FREQ_BINS as u64) * 8;
pub const SPEC_TRACE_BUF_BYTES: u64 = (SPEC_FREQ_BINS as u64) * 16;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct SpectrogramComputeUniform {
    /// `[col_start_f, n_cols_f, floor_db, palette_i_f]`
    pub ring_cfg: [f32; 4],
    /// `[ridge_sharpening_01, silence_flag, quench_mode_f, recolor_only_f]`
    pub mode_cfg: [f32; 4],
    /// `[trace_atk, trace_rel, peak_hold_fall_db, ms_smooth_alpha]`
    pub ballistics: [f32; 4],
    /// `[quench_damp_db, peak_hold_enabled_f, ridge_mix_floor, 0.0]`
    pub quench_cfg: [f32; 4],
}

/// Shared compiled GPU compute pipelines owned by `SpectrogramProvider` (zero VRAM until active).
pub struct SpectrogramPipelines {
    pub bgl: wgpu::BindGroupLayout,
    pub write_cols_pipe: wgpu::ComputePipeline,
    pub recolor_quench_pipe: wgpu::ComputePipeline,
}

impl SpectrogramPipelines {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_spectrogram_compute_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
            ],
        });

        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let src = format!(
            "{}\n{}",
            crate::audio_gpu::GROUP0_WGSL_HEADER,
            include_str!("../shaders/spectrogram_compute.wgsl")
        );
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_spectrogram_compute_wgsl"),
            source: wgpu::ShaderSource::Wgsl(src.into()),
        });
        let make = |label: &str, entry: &str| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(&layout),
                module: &module,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                cache: None,
            })
        };
        Self {
            bgl,
            write_cols_pipe: make("sonora_spectrogram_write_cols", "cs_write_columns"),
            recolor_quench_pipe: make("sonora_spectrogram_recolor_quench", "cs_recolor_or_quench"),
        }
    }
}

/// Lazy provider registered in `DisplayControllerRegistry` for `HardwareDisplayKind::MasteringLogSpectrogram`.
pub struct SpectrogramProvider {
    pipes: Arc<SpectrogramPipelines>,
}

impl SpectrogramProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        Self {
            pipes: Arc::new(SpectrogramPipelines::new(device, audio_group0)),
        }
    }
}

impl DisplayProvider for SpectrogramProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::MasteringLogSpectrogram
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(SpectrogramController::new(device, Arc::clone(&self.pipes)))
    }
}

/// Per-bay lazy ring-buffer reassigned spectrogram controller.
/// Allocates `4.0 MB` history texture + `4.0 MB` acoustic ring + `12 KB` trace + view silkscreen
/// strictly while `"spectrogram"` is mounted; dropping releases `100%` of VRAM.
pub struct SpectrogramController {
    pipes: Arc<SpectrogramPipelines>,
    compute_uniform_buf: wgpu::Buffer,
    _ring_buf: wgpu::Buffer,
    _trace_buf: wgpu::Buffer,
    pub(crate) history_tex: wgpu::Texture,
    history_view: wgpu::TextureView,
    pub(crate) _trace_tex: wgpu::Texture,
    trace_view: wgpu::TextureView,
    compute_bg: wgpu::BindGroup,
    view: SpectrogramViewResources,

    // User-tunable parameters (`Tune ▾` popover + programmatic overrides)
    pub palette_mode: u8,
    pub floor_db: f32,
    pub time_window_sec: f32,
    pub ridge_sharpening: f32,
    pub peak_hold_enabled: bool,
    pub window_ridge_mode: u8,

    // Ring advancement & silence quench state
    pub head_col: u32,
    head_frac: f32,
    last_frame_seq: u64,
    silence_hold_sec: f32,
    quench_frames_run: u32,
    ring_all_zero: bool,
    dirty_recolor: bool,

    // Smoothed metrology readouts (strictly zeroed in silence)
    pub peak_hz: f32,
    pub centroid_hz: f32,
    pub crest_db: f32,
    pub ms_width: f32,
    pub is_silent: bool,
    pub bounce_energy: f32,
}

impl SpectrogramController {
    pub fn new(device: &wgpu::Device, pipes: Arc<SpectrogramPipelines>) -> Self {
        let compute_uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_spectrogram_compute_u"),
            size: std::mem::size_of::<SpectrogramComputeUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let ring_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_spectrogram_ring_4mb"),
            size: SPEC_RING_BUF_BYTES,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let trace_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_spectrogram_trace_buf"),
            size: SPEC_TRACE_BUF_BYTES,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let history_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_spectrogram_history_rgba16f"),
            size: wgpu::Extent3d {
                width: SPEC_HISTORY_COLS,
                height: SPEC_FREQ_BINS,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::STORAGE_BINDING
                | wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let history_view = history_tex.create_view(&wgpu::TextureViewDescriptor::default());
        let trace_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_spectrogram_trace_rgba16f"),
            size: wgpu::Extent3d {
                width: SPEC_FREQ_BINS,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::STORAGE_BINDING
                | wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let trace_view = trace_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let compute_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_spectrogram_compute_bg"),
            layout: &pipes.bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: compute_uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: ring_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: trace_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&history_view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(&trace_view),
                },
            ],
        });

        let view = SpectrogramViewResources::new(device, &history_view, &trace_view);

        Self {
            pipes,
            compute_uniform_buf,
            _ring_buf: ring_buf,
            _trace_buf: trace_buf,
            history_tex,
            history_view,
            _trace_tex: trace_tex,
            trace_view,
            compute_bg,
            view,
            palette_mode: 0,
            floor_db: -96.0,
            time_window_sec: 4.0,
            ridge_sharpening: 1.0,
            peak_hold_enabled: true,
            window_ridge_mode: 0,
            head_col: 0,
            head_frac: 0.0,
            last_frame_seq: 0,
            silence_hold_sec: 1.0,
            quench_frames_run: 0,
            ring_all_zero: true,
            dirty_recolor: false,
            peak_hz: 0.0,
            centroid_hz: 0.0,
            crest_db: 0.0,
            ms_width: 0.0,
            is_silent: true,
            bounce_energy: 0.0,
        }
    }

    pub fn history_texture(&self) -> &wgpu::Texture {
        &self.history_tex
    }

    fn sync_window_ridge_mode(&mut self, mode: u8) {
        let m = mode.min(5);
        self.window_ridge_mode = m;
        let (win_s, ridge, hold) = match m {
            1 => (2.0, 1.0, true),
            2 => (8.0, 1.0, true),
            3 => (4.0, 1.0, false),
            4 => (4.0, 0.0, true),
            5 => (4.0, 0.0, false),
            _ => (4.0, 1.0, true),
        };
        if (self.ridge_sharpening - ridge).abs() > 1.0e-3 {
            self.dirty_recolor = true;
        }
        self.time_window_sec = win_s;
        self.ridge_sharpening = ridge;
        self.peak_hold_enabled = hold;
    }

    fn is_frame_silent(snap: &AudioFrameSnapshot) -> bool {
        let peak_amp = snap
            .peak_l
            .abs()
            .max(snap.peak_r.abs())
            .max(snap.peak_mid.abs())
            .max(snap.peak_side.abs());
        if peak_amp > 1.0e-5 {
            return false;
        }
        for &db in &snap.spec_reassigned_dbfs {
            if db > -114.0 {
                return false;
            }
        }
        true
    }

    fn update_telemetry(&mut self, snap: &AudioFrameSnapshot, eff_dt: f32) -> bool {
        let silent = Self::is_frame_silent(snap);
        self.is_silent = silent;
        if silent {
            self.silence_hold_sec += eff_dt;
            let damp = (-eff_dt / 0.025).exp().clamp(0.0, 0.65);
            self.bounce_energy *= damp;
            if self.bounce_energy < 1.0e-3 {
                self.bounce_energy = 0.0;
            }
            if self.silence_hold_sec > 0.030 {
                self.peak_hz = 0.0;
                self.centroid_hz = 0.0;
                self.crest_db = 0.0;
                self.ms_width = 0.0;
            } else {
                self.crest_db *= damp;
                self.ms_width *= damp;
            }
            return true;
        }

        self.silence_hold_sec = 0.0;
        self.quench_frames_run = 0;
        self.ring_all_zero = false;

        let alpha = (1.0 - (-eff_dt / 0.060).exp()).clamp(0.10, 0.85);
        let pk_tgt = fin0(snap.reassigned_peak_hz).clamp(0.0, 20_000.0);
        let ct_tgt = fin0(snap.reassigned_centroid_hz).clamp(0.0, 20_000.0);
        let cr_tgt = fin0(snap.spectral_crest_db).clamp(0.0, 60.0);
        let ms_tgt = fin0(snap.reassigned_ms_width).clamp(0.0, 1.0);
        if self.peak_hz <= 1.0 {
            self.peak_hz = pk_tgt;
            self.centroid_hz = ct_tgt;
            self.crest_db = cr_tgt;
            self.ms_width = ms_tgt;
        } else {
            self.peak_hz += (pk_tgt - self.peak_hz) * alpha;
            self.centroid_hz += (ct_tgt - self.centroid_hz) * alpha;
            self.crest_db += (cr_tgt - self.crest_db) * alpha;
            self.ms_width += (ms_tgt - self.ms_width) * alpha;
        }

        let max_db = snap
            .spec_reassigned_dbfs
            .iter()
            .copied()
            .fold(-120.0_f32, f32::max);
        let energy_01 = ((max_db - self.floor_db) / (-self.floor_db).max(12.0)).clamp(0.0, 1.0);
        self.bounce_energy += (energy_01 - self.bounce_energy) * 0.30;
        false
    }

    fn sync_view_uniform(&mut self) {
        let l = self.view.last_layout;
        let all_cold = self.is_silent && self.ring_all_zero;
        let head_pos_f = (self.head_col as f32) + self.head_frac;
        let peak_norm = if all_cold || self.peak_hz <= 20.0 {
            0.0
        } else {
            ((self.peak_hz.clamp(20.0, 20_000.0) / 20.0).ln() / 1000.0_f32.ln()).clamp(0.0, 1.0)
        };
        let cent_norm = if all_cold || self.centroid_hz <= 20.0 {
            0.0
        } else {
            ((self.centroid_hz.clamp(20.0, 20_000.0) / 20.0).ln() / 1000.0_f32.ln()).clamp(0.0, 1.0)
        };
        self.view.uniform_state = SpectrogramViewUniform {
            viewport: [
                l.vp_w as f32,
                l.vp_h as f32,
                l.top_inset_px,
                if all_cold { 1.0 } else { 0.0 },
            ],
            wf_rect: l.wf_rect,
            rta_rect: l.rta_rect,
            footer_rect: l.footer_rect,
            dyn_strip: l.dyn_strip,
            params: [
                head_pos_f,
                SPEC_HISTORY_COLS as f32,
                self.palette_mode as f32,
                self.floor_db,
            ],
            flags: [
                if self.peak_hold_enabled { 1.0 } else { 0.0 },
                self.ridge_sharpening,
                self.time_window_sec,
                if self.is_silent { 1.0 } else { 0.0 },
            ],
            metrics: [
                peak_norm,
                cent_norm,
                if all_cold { 0.0 } else { (self.crest_db / 48.0).clamp(0.0, 1.0) },
                if all_cold { 0.0 } else { self.ms_width.clamp(0.0, 1.0) },
            ],
        };
    }
}

impl DisplayController for SpectrogramController {
    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        let dt = fin0(dt_sec).clamp(0.001, 0.100);
        let audio_dt = if self.last_frame_seq != 0 && snap.frame_seq > self.last_frame_seq {
            let hops = (snap.frame_seq - self.last_frame_seq).min(32) as f32;
            hops * (256.0 / snap.sample_rate.max(8_000) as f32)
        } else {
            0.0
        };
        if snap.frame_seq > 0 {
            self.last_frame_seq = snap.frame_seq;
        }
        let eff_dt = dt.max(audio_dt).clamp(0.001, 0.100);
        let silent = self.update_telemetry(snap, eff_dt);

        let cols_per_sec = (SPEC_HISTORY_COLS as f32) / self.time_window_sec.clamp(1.0, 12.0);
        let advance = eff_dt * cols_per_sec;
        let col_start = (self.head_col + 1) & 1023;
        let total = self.head_frac + advance;
        let mut n_cols = total.floor() as u32;
        self.head_frac = total - (n_cols as f32);
        if n_cols == 0 && !silent {
            n_cols = 1;
        }
        n_cols = n_cols.min(64);
        if n_cols > 0 {
            self.head_col = (self.head_col + n_cols) & 1023;
        }

        let quench_active = silent && !self.ring_all_zero && self.silence_hold_sec > 0.030;
        let recolor_only = self.dirty_recolor;
        self.dirty_recolor = false;

        let u = SpectrogramComputeUniform {
            ring_cfg: [
                col_start as f32,
                n_cols.max(1) as f32,
                self.floor_db,
                self.palette_mode as f32,
            ],
            mode_cfg: [
                self.ridge_sharpening,
                if silent { 1.0 } else { 0.0 },
                if quench_active { 1.0 } else { 0.0 },
                if recolor_only { 1.0 } else { 0.0 },
            ],
            ballistics: [
                (1.0 - (-eff_dt / 0.018).exp()).clamp(0.15, 0.92),
                (1.0 - (-eff_dt / 0.110).exp()).clamp(0.08, 0.72),
                24.0 * eff_dt,
                (1.0 - (-eff_dt / 0.075).exp()).clamp(0.10, 0.85),
            ],
            quench_cfg: [
                18.0,
                if self.peak_hold_enabled { 1.0 } else { 0.0 },
                0.0,
                0.0,
            ],
        };
        queue.write_buffer(&self.compute_uniform_buf, 0, bytemuck::bytes_of(&u));

        if n_cols > 0 && (!silent || !self.ring_all_zero) {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_spectrogram_write_cols_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipes.write_cols_pipe);
            pass.set_bind_group(0, &audio_group0.bind_group, &[]);
            pass.set_bind_group(1, &self.compute_bg, &[]);
            pass.dispatch_workgroups(SPEC_FREQ_BINS / 64, n_cols, 1);
        }

        if recolor_only || quench_active {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_spectrogram_recolor_quench_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipes.recolor_quench_pipe);
            pass.set_bind_group(0, &audio_group0.bind_group, &[]);
            pass.set_bind_group(1, &self.compute_bg, &[]);
            pass.dispatch_workgroups(SPEC_HISTORY_COLS / 16, SPEC_FREQ_BINS / 16, 1);
            if quench_active {
                self.quench_frames_run += 1;
                if self.quench_frames_run >= 8 {
                    self.ring_all_zero = true;
                }
            }
        }
    }

    fn display_view(&self) -> &wgpu::TextureView {
        &self.history_view
    }

    fn active_vram_bytes(&self) -> u64 {
        SPEC_HISTORY_TEX_BYTES
            + SPEC_RING_BUF_BYTES
            + SPEC_TRACE_TEX_BYTES
            + SPEC_TRACE_BUF_BYTES
            + std::mem::size_of::<SpectrogramComputeUniform>() as u64
            + self.view.vram_bytes()
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("spec_palette" | "palette", PresetParamValue::Choice(idx)) => {
                    let next = idx.min(3) as u8;
                    if next != self.palette_mode {
                        self.palette_mode = next;
                        self.dirty_recolor = true;
                    }
                }
                ("spec_palette" | "palette", PresetParamValue::Float(v)) => {
                    let next = v.round().clamp(0.0, 3.0) as u8;
                    if next != self.palette_mode {
                        self.palette_mode = next;
                        self.dirty_recolor = true;
                    }
                }
                ("dynamic_floor_db" | "floor_db", PresetParamValue::Float(v)) => {
                    let next = fin0(v).clamp(-120.0, -60.0);
                    if (next - self.floor_db).abs() > 0.05 {
                        self.floor_db = next;
                        self.dirty_recolor = true;
                    }
                }
                ("window_ridge_mode", PresetParamValue::Choice(idx)) => {
                    self.sync_window_ridge_mode(idx.min(5) as u8);
                }
                ("window_ridge_mode", PresetParamValue::Float(v)) => {
                    self.sync_window_ridge_mode(v.round().clamp(0.0, 5.0) as u8);
                }
                ("time_window_sec" | "scroll_speed", PresetParamValue::Float(v)) => {
                    self.time_window_sec = fin0(v).clamp(1.0, 12.0);
                }
                ("ridge_sharpening", PresetParamValue::Float(v)) => {
                    let next = fin0(v).clamp(0.0, 1.0);
                    if (next - self.ridge_sharpening).abs() > 1.0e-3 {
                        self.ridge_sharpening = next;
                        self.dirty_recolor = true;
                    }
                }
                ("ridge_sharpening", PresetParamValue::Bool(b)) => {
                    let next = if b { 1.0 } else { 0.0 };
                    if (next - self.ridge_sharpening).abs() > 1.0e-3 {
                        self.ridge_sharpening = next;
                        self.dirty_recolor = true;
                    }
                }
                ("peak_hold", PresetParamValue::Bool(b)) => {
                    self.peak_hold_enabled = b;
                }
                _ => {}
            }
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let tint = match self.palette_mode {
            1 => [1.00, 0.56, 0.14],
            2 => [0.22, 0.78, 1.00],
            3 => [0.24, 0.94, 0.74],
            _ => [0.98, 0.44, 0.22],
        };
        DiegeticBounceLight {
            pos_radius: [0.0, 0.0, 0.25, 1.4],
            color_power: [tint[0], tint[1], tint[2], (self.bounce_energy * 0.62).clamp(0.0, 0.65)],
        }
    }

    fn ensure_resolution(&mut self, _device: &wgpu::Device, _width: u32, _height: u32) -> i64 {
        0
    }

    fn prepare_direct_view(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        vp_w: u32,
        vp_h: u32,
        top_inset_px: f32,
    ) -> i64 {
        let all_cold = self.is_silent && self.ring_all_zero;
        let delta = self.view.prepare(
            device,
            queue,
            &self.history_view,
            &self.trace_view,
            vp_w,
            vp_h,
            top_inset_px,
            self.palette_mode,
            self.floor_db,
            self.time_window_sec,
            all_cold,
            self.peak_hz,
            self.centroid_hz,
            self.crest_db,
            self.ms_width,
        );
        self.sync_view_uniform();
        delta
    }

    fn draw_direct_hdr(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        target_hdr_view: &wgpu::TextureView,
    ) -> bool {
        self.view.draw(queue, encoder, target_hdr_view);
        true
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("spec_palette".to_string(), self.palette_mode as f32),
            ("dynamic_floor_db".to_string(), self.floor_db),
            ("window_ridge_mode".to_string(), self.window_ridge_mode as f32),
        ]
    }
}
