use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue, SCOPE_PCM_2048};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::displays::scope_view::ScopeViewResources;
use crate::glb_scene::GlbScene;

pub const SCOPE_W: u32 = 1536;
pub const SCOPE_H: u32 = 768;
pub const SCOPE_LATTICE_WORDS: usize = (SCOPE_W as usize) * (SCOPE_H as usize) * 3;
pub const SCOPE_LATTICE_BYTES: u64 = (SCOPE_LATTICE_WORDS * std::mem::size_of::<u32>()) as u64;
pub const SCOPE_TEX_BYTES: u64 = (SCOPE_W as u64) * (SCOPE_H as u64) * 8;
pub const SCOPE_PCM_BUF_BYTES: u64 = (SCOPE_PCM_2048 * 2 * std::mem::size_of::<f32>()) as u64;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct ScopeComputeUniform {
    /// `[decay_alpha, span_samples, frac_trig, trace_mode_f]`
    pub core_params: [f32; 4],
    /// `[silence_flag, floor_u32_f, min_step_u32_f, dwell_v0]`
    pub physics: [f32; 4],
    /// `[peak_max, max_cell_u32_f, exposure_scale, soft_knee_div]`
    pub lattice: [f32; 4],
    /// `[force_zero_flag, vert_gain, 0.0, 0.0]`
    pub extra: [f32; 4],
}

/// Shared compiled GPU compute pipelines owned by `ScopeProvider` (zero VRAM until active).
pub struct ScopePipelines {
    pub bgl: wgpu::BindGroupLayout,
    pub decay_pipe: wgpu::ComputePipeline,
    pub splat_pipe: wgpu::ComputePipeline,
    pub resolve_pipe: wgpu::ComputePipeline,
}

impl ScopePipelines {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_scope_compute_bgl"),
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
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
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
            ],
        });

        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let src = format!(
            "{}\n{}",
            crate::audio_gpu::GROUP0_WGSL_HEADER,
            include_str!("../shaders/scope_compute.wgsl")
        );
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_scope_compute_wgsl"),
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
            decay_pipe: make("sonora_scope_decay", "cs_decay"),
            splat_pipe: make("sonora_scope_splat", "cs_splat"),
            resolve_pipe: make("sonora_scope_resolve", "cs_resolve"),
        }
    }
}

/// Lazy provider registered in `DisplayControllerRegistry` for `HardwareDisplayKind::ScopePhosphorP31`.
pub struct ScopeProvider {
    pipes: Arc<ScopePipelines>,
}

impl ScopeProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        Self {
            pipes: Arc::new(ScopePipelines::new(device, audio_group0)),
        }
    }
}

impl DisplayProvider for ScopeProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::ScopePhosphorP31
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(ScopeController::new(device, Arc::clone(&self.pipes)))
    }
}

/// Per-bay lazy `65,536`-substep Catmull-Rom DPO CRT oscilloscope controller.
/// Allocates `13.50 MiB` atomic lattice + `9.00 MiB` `Rgba16Float` + `16 KiB` PCM strictly while
/// `"phosphor-scope"` is mounted; dropping it releases `100%` of GPU VRAM.
pub struct ScopeController {
    pipes: Arc<ScopePipelines>,
    compute_uniform_buf: wgpu::Buffer,
    pcm_buf: wgpu::Buffer,
    _lattice_buf: wgpu::Buffer,
    pub(crate) phosphor_tex: wgpu::Texture,
    phosphor_view: wgpu::TextureView,
    compute_bg: wgpu::BindGroup,
    view: ScopeViewResources,
    pcm_staging: Box<[[f32; 2]; SCOPE_PCM_2048]>,

    // User-tunable parameters (`Tune ▾` popover)
    pub trace_mode: u8,
    pub timebase_mode: u8,
    pub persistence_sec: f32,

    // Silence & quench tracking (isolated locally; never pollutes shared is_snapshot_silent)
    pub is_silent: bool,
    silence_frames: u32,
    pub lattice_all_zero: bool,

    // Telemetry cached for crisp 1:1 Tektronix character-generator readouts
    pub f0_hz: f32,
    pub period_samples: f32,
    pub pitch_conf: f32,
    pub frac_trig: f32,
    pub trig_locked: bool,
    pub crest_l_db: f32,
    pub crest_r_db: f32,
    pub lr_delay_samples: f32,
    pub sample_rate_hz: f32,
    pub span_samples: f32,
    pub tb_pitch_locked: bool,
    pub bounce_energy: f32,
}

impl ScopeController {
    pub fn new(device: &wgpu::Device, pipes: Arc<ScopePipelines>) -> Self {
        let compute_uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_scope_compute_u"),
            size: std::mem::size_of::<ScopeComputeUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let pcm_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_scope_pcm2048"),
            size: SCOPE_PCM_BUF_BYTES,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let lattice_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_scope_lattice_13_5mb"),
            size: SCOPE_LATTICE_BYTES,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let phosphor_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_scope_phosphor_rgba16f"),
            size: wgpu::Extent3d {
                width: SCOPE_W,
                height: SCOPE_H,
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
        let phosphor_view = phosphor_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let compute_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_scope_compute_bg"),
            layout: &pipes.bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: compute_uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: pcm_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: lattice_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&phosphor_view),
                },
            ],
        });

        let view = ScopeViewResources::new(device, &phosphor_view);

        Self {
            pipes,
            compute_uniform_buf,
            pcm_buf,
            _lattice_buf: lattice_buf,
            phosphor_tex,
            phosphor_view,
            compute_bg,
            view,
            pcm_staging: Box::new([[0.0; 2]; SCOPE_PCM_2048]),
            trace_mode: 0,
            timebase_mode: 1,
            persistence_sec: 0.085,
            is_silent: true,
            silence_frames: 16,
            lattice_all_zero: true,
            f0_hz: 0.0,
            period_samples: 0.0,
            pitch_conf: 0.0,
            frac_trig: 0.0,
            trig_locked: false,
            crest_l_db: 0.0,
            crest_r_db: 0.0,
            lr_delay_samples: 0.0,
            sample_rate_hz: 48_000.0,
            span_samples: 480.0,
            tb_pitch_locked: false,
            bounce_energy: 0.0,
        }
    }

    pub fn phosphor_texture(&self) -> &wgpu::Texture {
        &self.phosphor_tex
    }

    /// Isolated silence check for `ScopeController` (keeps shared `is_snapshot_silent` clean).
    #[inline]
    pub fn is_frame_silent(snap: &AudioFrameSnapshot) -> bool {
        if snap
            .scope_pcm_2048
            .iter()
            .any(|p| fin0(p[0]).abs() > 1.0e-5 || fin0(p[1]).abs() > 1.0e-5)
        {
            return false;
        }
        if snap
            .stereo_pcm_1024
            .iter()
            .any(|p| fin0(p[0]).abs() > 1.0e-5 || fin0(p[1]).abs() > 1.0e-5)
        {
            return false;
        }
        !snap
            .pcm_lr
            .iter()
            .any(|p| fin0(p[0]).abs() > 1.0e-5 || fin0(p[1]).abs() > 1.0e-5)
    }

    fn compute_active_span_samples(
        timebase_mode: u8,
        sr_hz: f32,
        period_samples: f32,
        pitch_conf: f32,
    ) -> (f32, bool) {
        let sr = sr_hz.max(8_000.0);
        let pitch_ok = pitch_conf >= 0.45 && period_samples >= 8.0;
        match timebase_mode {
            0 => {
                if pitch_ok {
                    ((1.0 * period_samples).clamp(32.0, 2040.0), true)
                } else {
                    ((0.005 * sr).clamp(256.0, 2040.0), false)
                }
            }
            1 => {
                if pitch_ok {
                    ((2.0 * period_samples).clamp(32.0, 2040.0), true)
                } else {
                    ((0.010 * sr).clamp(256.0, 2040.0), false)
                }
            }
            2 => {
                if pitch_ok {
                    ((4.0 * period_samples).clamp(32.0, 2040.0), true)
                } else {
                    ((0.020 * sr).clamp(256.0, 2040.0), false)
                }
            }
            3 => ((0.005 * sr).clamp(256.0, 2040.0), false),
            4 => ((0.015 * sr).clamp(256.0, 2040.0), false),
            _ => ((0.040 * sr).clamp(256.0, 2040.0), false),
        }
    }

    fn stage_pcm_and_telemetry(&mut self, snap: &AudioFrameSnapshot, dt: f32) -> (bool, f32) {
        let has_s2048 = snap
            .scope_pcm_2048
            .iter()
            .any(|p| fin0(p[0]).abs() > 1.0e-5 || fin0(p[1]).abs() > 1.0e-5);
        let has_s1024 = !has_s2048
            && snap
                .stereo_pcm_1024
                .iter()
                .any(|p| fin0(p[0]).abs() > 1.0e-5 || fin0(p[1]).abs() > 1.0e-5);
        let has_p512 = !has_s2048
            && !has_s1024
            && snap
                .pcm_lr
                .iter()
                .any(|p| fin0(p[0]).abs() > 1.0e-5 || fin0(p[1]).abs() > 1.0e-5);

        let silent = !has_s2048 && !has_s1024 && !has_p512;
        self.is_silent = silent;
        self.sample_rate_hz = snap.sample_rate.max(8_000) as f32;

        if silent {
            self.silence_frames = self.silence_frames.saturating_add(1);
            self.f0_hz = 0.0;
            self.period_samples = 0.0;
            self.pitch_conf = 0.0;
            self.frac_trig = 0.0;
            self.trig_locked = false;
            self.crest_l_db = 0.0;
            self.crest_r_db = 0.0;
            self.lr_delay_samples = 0.0;
            self.tb_pitch_locked = false;
            let (span, _) = Self::compute_active_span_samples(
                self.timebase_mode,
                self.sample_rate_hz,
                0.0,
                0.0,
            );
            self.span_samples = span;
            let damp = (-dt / 0.025).exp().clamp(0.0, 0.65);
            self.bounce_energy *= damp;
            if self.bounce_energy < 1.0e-3 {
                self.bounce_energy = 0.0;
            }
            return (true, 0.0);
        }

        self.silence_frames = 0;
        self.lattice_all_zero = false;
        let mut peak_max = 0.0_f32;
        let mut sum_sq = 0.0_f64;
        for i in 0..SCOPE_PCM_2048 {
            let [rl, rr] = if has_s2048 {
                snap.scope_pcm_2048[i]
            } else if has_s1024 {
                snap.stereo_pcm_1024[i & 1023]
            } else {
                snap.pcm_lr[i & 511]
            };
            let l = fin0(rl).clamp(-4.0, 4.0);
            let r = fin0(rr).clamp(-4.0, 4.0);
            self.pcm_staging[i] = [l, r];
            peak_max = peak_max.max(l.abs()).max(r.abs());
            sum_sq += (l as f64) * (l as f64) + (r as f64) * (r as f64);
        }
        let rms = (sum_sq / (2.0 * SCOPE_PCM_2048 as f64)).sqrt() as f32;
        let target_bounce = (rms * 1.35 + peak_max * 0.25).clamp(0.0, 1.0);
        let b_k = if target_bounce > self.bounce_energy { 0.45 } else { 0.16 };
        self.bounce_energy += (target_bounce - self.bounce_energy) * b_k;

        self.f0_hz = if has_s2048 { fin0(snap.scope_f0_hz).clamp(0.0, 24_000.0) } else { 0.0 };
        self.period_samples = if has_s2048 { fin0(snap.scope_period_samples).clamp(0.0, 4096.0) } else { 0.0 };
        self.pitch_conf = if has_s2048 { fin0(snap.scope_pitch_conf).clamp(0.0, 1.0) } else { 0.0 };
        self.frac_trig = if has_s2048 { fin0(snap.scope_frac_trig).clamp(0.0, 0.9999) } else { 0.0 };
        self.trig_locked = has_s2048 && snap.scope_trig_locked;
        self.crest_l_db = if has_s2048 { fin0(snap.scope_crest_l_db).clamp(0.0, 60.0) } else { 0.0 };
        self.crest_r_db = if has_s2048 { fin0(snap.scope_crest_r_db).clamp(0.0, 60.0) } else { 0.0 };
        self.lr_delay_samples = if has_s2048 { fin0(snap.scope_lr_delay_samples).clamp(-64.0, 64.0) } else { 0.0 };

        let (span, locked_tb) = Self::compute_active_span_samples(
            self.timebase_mode,
            self.sample_rate_hz,
            self.period_samples,
            self.pitch_conf,
        );
        self.span_samples = span;
        self.tb_pitch_locked = locked_tb && self.trig_locked;
        (false, peak_max)
    }
}

impl DisplayController for ScopeController {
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
        let (silent, peak_max) = self.stage_pcm_and_telemetry(snap, dt);
        let force_zero = silent && !self.lattice_all_zero && self.silence_frames >= 7;

        let tau_eff = if silent {
            0.014
        } else {
            self.persistence_sec.clamp(0.025, 0.240)
        };
        let decay_alpha = (-dt / tau_eff).exp().clamp(0.0, 0.992);
        let (floor_u32, min_step_u32) = if silent { (512.0, 256.0) } else { (10.0, 1.0) };

        let compute_u = ScopeComputeUniform {
            core_params: [
                decay_alpha,
                self.span_samples,
                self.frac_trig,
                self.trace_mode as f32,
            ],
            physics: [
                if silent { 1.0 } else { 0.0 },
                floor_u32,
                min_step_u32,
                0.35,
            ],
            lattice: [peak_max, 131_072.0, 0.85, 0.78],
            extra: [if force_zero { 1.0 } else { 0.0 }, 0.50, 0.0, 0.0],
        };
        queue.write_buffer(&self.compute_uniform_buf, 0, bytemuck::bytes_of(&compute_u));
        if !silent {
            queue.write_buffer(&self.pcm_buf, 0, bytemuck::cast_slice(self.pcm_staging.as_slice()));
        }

        let gx = SCOPE_W / 16;
        let gy = SCOPE_H / 16;
        if !self.lattice_all_zero {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_scope_decay_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipes.decay_pipe);
            pass.set_bind_group(0, &audio_group0.bind_group, &[]);
            pass.set_bind_group(1, &self.compute_bg, &[]);
            pass.dispatch_workgroups(gx, gy, 1);
        }
        // Z-Axis CRT Auto-Blanking: skip splat pass completely in silence.
        if !silent && peak_max > 1.0e-5 {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_scope_splat_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipes.splat_pipe);
            pass.set_bind_group(0, &audio_group0.bind_group, &[]);
            pass.set_bind_group(1, &self.compute_bg, &[]);
            pass.dispatch_workgroups(256, 1, 1);
        }
        if !self.lattice_all_zero || !silent {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_scope_resolve_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipes.resolve_pipe);
            pass.set_bind_group(0, &audio_group0.bind_group, &[]);
            pass.set_bind_group(1, &self.compute_bg, &[]);
            pass.dispatch_workgroups(gx, gy, 1);
        }
        if force_zero {
            self.lattice_all_zero = true;
        }
    }

    fn display_view(&self) -> &wgpu::TextureView {
        &self.phosphor_view
    }

    fn active_vram_bytes(&self) -> u64 {
        SCOPE_LATTICE_BYTES
            + SCOPE_TEX_BYTES
            + SCOPE_PCM_BUF_BYTES
            + std::mem::size_of::<ScopeComputeUniform>() as u64
            + self.view.vram_bytes()
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("trace_mode", PresetParamValue::Choice(idx)) => {
                    self.trace_mode = idx.min(3) as u8;
                }
                ("trace_mode", PresetParamValue::Float(v)) => {
                    self.trace_mode = v.round().clamp(0.0, 3.0) as u8;
                }
                ("timebase_mode", PresetParamValue::Choice(idx)) => {
                    self.timebase_mode = idx.min(5) as u8;
                }
                ("timebase_mode", PresetParamValue::Float(v)) => {
                    self.timebase_mode = v.round().clamp(0.0, 5.0) as u8;
                }
                ("persistence", PresetParamValue::Float(v)) => {
                    self.persistence_sec = fin0(v).clamp(0.025, 0.240);
                }
                _ => {}
            }
        }
        let (span, locked_tb) = Self::compute_active_span_samples(
            self.timebase_mode,
            self.sample_rate_hz,
            if self.is_silent { 0.0 } else { self.period_samples },
            if self.is_silent { 0.0 } else { self.pitch_conf },
        );
        self.span_samples = span;
        self.tb_pitch_locked = !self.is_silent && locked_tb && self.trig_locked;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let tint = match self.trace_mode {
            2 => [0.35, 0.90, 0.42],
            3 => [0.20, 0.98, 0.52],
            _ => [0.20, 0.92, 0.72],
        };
        DiegeticBounceLight {
            pos_radius: [0.0, 0.0, 0.25, 1.4],
            color_power: [tint[0], tint[1], tint[2], (self.bounce_energy * 0.58).clamp(0.0, 0.62)],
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
        self.view.prepare(
            device,
            queue,
            &self.phosphor_view,
            vp_w,
            vp_h,
            top_inset_px,
            self.trace_mode,
            self.timebase_mode,
            self.span_samples,
            self.sample_rate_hz,
            self.tb_pitch_locked,
            self.is_silent && self.lattice_all_zero,
            self.trig_locked,
            self.f0_hz,
            self.period_samples,
            self.crest_l_db,
            self.crest_r_db,
            self.lr_delay_samples,
        )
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
            ("trace_mode".to_string(), self.trace_mode as f32),
            ("timebase_mode".to_string(), self.timebase_mode as f32),
            ("persistence".to_string(), self.persistence_sec),
        ]
    }
}
