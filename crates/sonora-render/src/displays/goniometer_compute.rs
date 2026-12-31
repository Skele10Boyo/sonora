use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue, AZIMUTH_HIST_BINS,
    STEREO_PCM_1024,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{
    DiegeticBounceLight, DisplayController, DisplayProvider,
};
use crate::displays::goniometer_view::GoniometerViewResources;
use crate::glb_scene::GlbScene;

pub const PHOSPHOR_DIM: u32 = 1024;
pub const PHOSPHOR_LATTICE_WORDS: usize = (PHOSPHOR_DIM as usize) * (PHOSPHOR_DIM as usize) * 3;
pub const PHOSPHOR_LATTICE_BYTES: u64 = (PHOSPHOR_LATTICE_WORDS * std::mem::size_of::<u32>()) as u64;
pub const PHOSPHOR_TEX_BYTES: u64 = (PHOSPHOR_DIM as u64) * (PHOSPHOR_DIM as u64) * 8;
pub const PCM_1024_BUF_BYTES: u64 = (STEREO_PCM_1024 * 2 * std::mem::size_of::<f32>()) as u64;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct GoniometerComputeUniform {
    /// `[decay_alpha, effective_gain, silence_flag, phosphor_mode_f]`
    pub core_params: [f32; 4],
    /// `[peak_max, floor_u32_f, min_step_u32_f, dwell_v0]`
    pub physics: [f32; 4],
    /// `[grid_dim_f, max_cell_u32_f, exposure_scale, soft_rim]`
    pub lattice: [f32; 4],
    /// `[spectral_centroid_hz, rms_mid, rms_side, transient_punch]`
    pub telemetry: [f32; 4],
}

/// Shared compiled GPU compute pipelines owned by `GoniometerProvider` (zero VRAM allocation until active).
pub struct GoniometerPipelines {
    pub bgl: wgpu::BindGroupLayout,
    pub decay_pipe: wgpu::ComputePipeline,
    pub splat_pipe: wgpu::ComputePipeline,
    pub resolve_pipe: wgpu::ComputePipeline,
}

impl GoniometerPipelines {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_goniometer_compute_bgl"),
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
            include_str!("../shaders/goniometer_compute.wgsl")
        );
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_goniometer_compute_wgsl"),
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
            decay_pipe: make("sonora_goniometer_decay", "cs_decay"),
            splat_pipe: make("sonora_goniometer_splat", "cs_splat"),
            resolve_pipe: make("sonora_goniometer_resolve", "cs_resolve"),
        }
    }
}

/// Lazy provider registered in `DisplayControllerRegistry` for `HardwareDisplayKind::MasteringMsVectorscope`.
pub struct GoniometerProvider {
    pipes: Arc<GoniometerPipelines>,
}

impl GoniometerProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        Self {
            pipes: Arc::new(GoniometerPipelines::new(device, audio_group0)),
        }
    }
}

impl DisplayProvider for GoniometerProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::MasteringMsVectorscope
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(GoniometerController::new(device, Arc::clone(&self.pipes)))
    }
}

/// Per-bay lazy `65,536`-point Catmull-Rom phosphor goniometer controller.
/// Allocates `12.0 MB` atomic lattice + `8.0 MB` `Rgba16Float` + `8 KB` PCM + view silkscreen
/// strictly while `"vectorscope"` is mounted; dropping it releases `100%` of VRAM.
pub struct GoniometerController {
    pipes: Arc<GoniometerPipelines>,
    compute_uniform_buf: wgpu::Buffer,
    pcm_buf: wgpu::Buffer,
    _lattice_buf: wgpu::Buffer,
    pub(crate) phosphor_tex: wgpu::Texture,
    phosphor_view: wgpu::TextureView,
    compute_bg: wgpu::BindGroup,
    view: GoniometerViewResources,
    pcm_staging: Box<[[f32; 2]; STEREO_PCM_1024]>,

    // User-tunable parameters (`Tune ▾` popover)
    pub phosphor_mode: u8,
    pub persistence_sec: f32,
    pub auto_gain_fan_mode: u8,
    pub auto_gain_enabled: bool,
    pub azimuth_fan_enabled: bool,

    // Smoothed ballistic state (strictly 0.0 in silence)
    pub auto_gain_db: f32,
    pub corr_smooth: [f32; 4],
    pub meter_lin: [f32; 4],
    pub meter_peak_lin: [f32; 4],
    pub meter_peak_hold_sec: [f32; 4],
    pub balance_lr: f32,
    pub az_rms: [f32; AZIMUTH_HIST_BINS],
    pub az_peak: [f32; AZIMUTH_HIST_BINS],
    pub is_silent: bool,
    pub bounce_energy: f32,
}

impl GoniometerController {
    pub fn new(device: &wgpu::Device, pipes: Arc<GoniometerPipelines>) -> Self {
        let compute_uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_goniometer_compute_u"),
            size: std::mem::size_of::<GoniometerComputeUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let pcm_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_goniometer_pcm1024"),
            size: PCM_1024_BUF_BYTES,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let lattice_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_goniometer_lattice_12mb"),
            size: PHOSPHOR_LATTICE_BYTES,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let phosphor_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_goniometer_phosphor_rgba16f"),
            size: wgpu::Extent3d {
                width: PHOSPHOR_DIM,
                height: PHOSPHOR_DIM,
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
            label: Some("sonora_goniometer_compute_bg"),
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

        let view = GoniometerViewResources::new(device, &phosphor_view);

        Self {
            pipes,
            compute_uniform_buf,
            pcm_buf,
            _lattice_buf: lattice_buf,
            phosphor_tex,
            phosphor_view,
            compute_bg,
            view,
            pcm_staging: Box::new([[0.0; 2]; STEREO_PCM_1024]),
            phosphor_mode: 0,
            persistence_sec: 0.11,
            auto_gain_fan_mode: 0,
            auto_gain_enabled: true,
            azimuth_fan_enabled: true,
            auto_gain_db: 0.0,
            corr_smooth: [0.0; 4],
            meter_lin: [0.0; 4],
            meter_peak_lin: [0.0; 4],
            meter_peak_hold_sec: [0.0; 4],
            balance_lr: 0.0,
            az_rms: [0.0; AZIMUTH_HIST_BINS],
            az_peak: [0.0; AZIMUTH_HIST_BINS],
            is_silent: true,
            bounce_energy: 0.0,
        }
    }

    pub fn phosphor_texture(&self) -> &wgpu::Texture {
        &self.phosphor_tex
    }

    fn sync_auto_gain_fan_mode(&mut self, mode: u8) {
        let m = mode.min(3);
        self.auto_gain_fan_mode = m;
        self.auto_gain_enabled = matches!(m, 0 | 1);
        self.azimuth_fan_enabled = matches!(m, 0 | 2);
    }

    fn lin_to_dbfs_norm(lin: f32) -> f32 {
        let v = fin0(lin);
        if v <= 1.0e-3 {
            return 0.0;
        }
        let db = 20.0 * v.log10();
        ((db + 60.0) / 60.0).clamp(0.0, 1.0)
    }

    fn update_ballistics(&mut self, snap: &AudioFrameSnapshot, dt: f32) -> (bool, f32, f32) {
        let has_s1024 = snap
            .stereo_pcm_1024
            .iter()
            .any(|p| fin0(p[0]).abs() > 1.0e-5 || fin0(p[1]).abs() > 1.0e-5);
        let has_p512 = !has_s1024
            && snap
                .pcm_lr
                .iter()
                .any(|p| fin0(p[0]).abs() > 1.0e-5 || fin0(p[1]).abs() > 1.0e-5);

        let mut peak_max = snap
            .peak_l
            .abs()
            .max(snap.peak_r.abs())
            .max(snap.peak_mid.abs())
            .max(snap.peak_side.abs());
        let mut sum_sq = 0.0_f64;

        for i in 0..STEREO_PCM_1024 {
            let [rl, rr] = if has_s1024 {
                snap.stereo_pcm_1024[i]
            } else if has_p512 {
                snap.pcm_lr[i & 511]
            } else {
                [0.0, 0.0]
            };
            let l = fin0(rl).clamp(-4.0, 4.0);
            let r = fin0(rr).clamp(-4.0, 4.0);
            self.pcm_staging[i] = [l, r];
            peak_max = peak_max.max(l.abs()).max(r.abs());
            sum_sq += (l as f64) * (l as f64) + (r as f64) * (r as f64);
        }

        let rms_pair = (sum_sq / (2.0 * STEREO_PCM_1024 as f64)).sqrt() as f32;
        let rms_eff = fin0(snap.rms_l.max(snap.rms_r).max(rms_pair));
        let silent = peak_max <= 1.0e-5 && fin0(snap.rms_l).max(fin0(snap.rms_r)) <= 1.0e-5;
        self.is_silent = silent;

        if silent {
            let damp = (-dt / 0.025).exp().clamp(0.0, 0.65);
            self.auto_gain_db *= damp;
            if self.auto_gain_db.abs() < 0.05 {
                self.auto_gain_db = 0.0;
            }
            for c in &mut self.corr_smooth {
                *c *= damp;
                if c.abs() < 0.005 {
                    *c = 0.0;
                }
            }
            for i in 0..4 {
                self.meter_lin[i] *= damp;
                self.meter_peak_lin[i] *= damp;
                self.meter_peak_hold_sec[i] = 0.0;
                if self.meter_lin[i] < 1.0e-3 {
                    self.meter_lin[i] = 0.0;
                }
                if self.meter_peak_lin[i] < 1.0e-3 {
                    self.meter_peak_lin[i] = 0.0;
                }
            }
            self.balance_lr *= damp;
            if self.balance_lr.abs() < 0.005 {
                self.balance_lr = 0.0;
            }
            for i in 0..AZIMUTH_HIST_BINS {
                self.az_rms[i] *= damp;
                self.az_peak[i] *= damp;
                if self.az_rms[i] < 1.0e-3 {
                    self.az_rms[i] = 0.0;
                }
                if self.az_peak[i] < 1.0e-3 {
                    self.az_peak[i] = 0.0;
                }
            }
            self.bounce_energy *= damp;
            if self.bounce_energy < 1.0e-3 {
                self.bounce_energy = 0.0;
            }
            return (true, 0.0, 1.0);
        }

        // Smooth Auto-Gain (1.0 .. +24.0 dB) keeping quiet mastering passages readable
        let target_db = if self.auto_gain_enabled && rms_eff > 1.0e-4 {
            (-3.5 - 20.0 * rms_eff.log10()).clamp(0.0, 24.0)
        } else {
            0.0
        };
        let ag_tau = if target_db < self.auto_gain_db { 0.045 } else { 0.28 };
        let ag_a = (1.0 - (-dt / ag_tau).exp()).clamp(0.0, 1.0);
        self.auto_gain_db += (target_db - self.auto_gain_db) * ag_a;
        let eff_gain = 10.0_f32.powf(self.auto_gain_db / 20.0).clamp(1.0, 15.85);

        // 4-band Pearson correlation smoothing
        let corr_a = (1.0 - (-dt / 0.055).exp()).clamp(0.0, 1.0);
        for i in 0..4 {
            let tgt = fin0(snap.phase_corr_4[i]).clamp(-1.0, 1.0);
            self.corr_smooth[i] += (tgt - self.corr_smooth[i]) * corr_a;
        }

        // L / R / MID / SIDE level meters + 450 ms peak hold
        let targets = [
            fin0(snap.peak_l.max(snap.rms_l * 1.414)),
            fin0(snap.peak_r.max(snap.rms_r * 1.414)),
            fin0(snap.peak_mid.max(snap.rms_mid * 1.414)),
            fin0(snap.peak_side.max(snap.rms_side * 1.414)),
        ];
        let atk = (1.0 - (-dt / 0.014).exp()).clamp(0.0, 1.0);
        let rel = (1.0 - (-dt / 0.240).exp()).clamp(0.0, 1.0);
        for i in 0..4 {
            let k = if targets[i] > self.meter_lin[i] { atk } else { rel };
            self.meter_lin[i] += (targets[i] - self.meter_lin[i]) * k;
            if targets[i] >= self.meter_peak_lin[i] {
                self.meter_peak_lin[i] = targets[i];
                self.meter_peak_hold_sec[i] = 0.45;
            } else if self.meter_peak_hold_sec[i] > 0.0 {
                self.meter_peak_hold_sec[i] = (self.meter_peak_hold_sec[i] - dt).max(0.0);
            } else {
                self.meter_peak_lin[i] = (self.meter_peak_lin[i] * (-dt / 0.32).exp()).max(0.0);
            }
        }

        let lr_sum = fin0(snap.rms_l + snap.rms_r);
        let bal_tgt = if lr_sum > 1.0e-5 {
            ((snap.rms_r - snap.rms_l) / lr_sum).clamp(-1.0, 1.0)
        } else {
            0.0
        };
        self.balance_lr += (bal_tgt - self.balance_lr) * corr_a;

        // 64-spoke 180-deg azimuth RMS lobe & peak contour
        let az_atk = (1.0 - (-dt / 0.032).exp()).clamp(0.0, 1.0);
        let az_rel = (1.0 - (-dt / 0.160).exp()).clamp(0.0, 1.0);
        let az_pk_rel = (-dt / 0.340).exp();
        for i in 0..AZIMUTH_HIST_BINS {
            let tgt = fin0(snap.azimuth_64[i]).clamp(0.0, 1.0);
            let k = if tgt > self.az_rms[i] { az_atk } else { az_rel };
            self.az_rms[i] += (tgt - self.az_rms[i]) * k;
            if tgt >= self.az_peak[i] {
                self.az_peak[i] = tgt;
            } else {
                self.az_peak[i] = (self.az_peak[i] * az_pk_rel).max(self.az_rms[i]);
            }
        }

        let target_bounce = (rms_eff * 1.45 + peak_max * 0.25).clamp(0.0, 1.0);
        let b_k = if target_bounce > self.bounce_energy { 0.45 } else { 0.16 };
        self.bounce_energy += (target_bounce - self.bounce_energy) * b_k;

        (false, peak_max, eff_gain)
    }

    fn sync_view_uniform(&mut self) {
        let l = self.view.last_layout;
        let mut az_rms_v = [[0.0_f32; 4]; 16];
        let mut az_pk_v = [[0.0_f32; 4]; 16];
        for g in 0..16 {
            let b = g * 4;
            az_rms_v[g] = [
                self.az_rms[b],
                self.az_rms[b + 1],
                self.az_rms[b + 2],
                self.az_rms[b + 3],
            ];
            az_pk_v[g] = [
                self.az_peak[b],
                self.az_peak[b + 1],
                self.az_peak[b + 2],
                self.az_peak[b + 3],
            ];
        }
        let all_zero = self.is_silent
            && self.meter_peak_lin.iter().all(|&v| v == 0.0)
            && self.az_peak.iter().all(|&v| v == 0.0)
            && self.corr_smooth.iter().all(|&v| v == 0.0);
        let silent_f = if all_zero { 1.0 } else { 0.0 };
        let meter_lvl = if all_zero {
            [0.0; 4]
        } else {
            [
                Self::lin_to_dbfs_norm(self.meter_lin[0]),
                Self::lin_to_dbfs_norm(self.meter_lin[1]),
                Self::lin_to_dbfs_norm(self.meter_lin[2]),
                Self::lin_to_dbfs_norm(self.meter_lin[3]),
            ]
        };
        let meter_peak = if all_zero {
            [0.0; 4]
        } else {
            [
                Self::lin_to_dbfs_norm(self.meter_peak_lin[0]),
                Self::lin_to_dbfs_norm(self.meter_peak_lin[1]),
                Self::lin_to_dbfs_norm(self.meter_peak_lin[2]),
                Self::lin_to_dbfs_norm(self.meter_peak_lin[3]),
            ]
        };

        self.view.uniform_state = crate::displays::goniometer_view::GoniometerViewUniform {
            viewport: [
                l.vp_w as f32,
                l.vp_h as f32,
                l.top_inset_px,
                if l.wings_enabled { 1.0 } else { 0.0 },
            ],
            scope: [
                l.scope_cx,
                l.scope_cy,
                l.scope_r,
                if self.azimuth_fan_enabled { 1.0 } else { 0.0 },
            ],
            left_wing: l.left_wing,
            right_wing: l.right_wing,
            dyn_strip: l.dyn_strip,
            state: [
                silent_f,
                self.phosphor_mode as f32,
                self.auto_gain_db,
                self.balance_lr,
            ],
            corr_4: self.corr_smooth,
            meter_lvl,
            meter_peak,
            az_rms: az_rms_v,
            az_peak: az_pk_v,
        };
    }
}

impl DisplayController for GoniometerController {
    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        let dt = dt_sec.clamp(0.001, 0.100);
        let (silent, peak_max, eff_gain) = self.update_ballistics(snap, dt);

        let tau_eff = if silent {
            self.persistence_sec.min(0.025)
        } else {
            self.persistence_sec.clamp(0.04, 0.36)
        };
        let decay_alpha = (-dt / tau_eff).exp().clamp(0.0, 0.992);
        let (floor_u32, min_step_u32) = if silent { (192.0, 96.0) } else { (12.0, 1.0) };

        let compute_u = GoniometerComputeUniform {
            core_params: [
                decay_alpha,
                eff_gain,
                if silent { 1.0 } else { 0.0 },
                self.phosphor_mode as f32,
            ],
            physics: [peak_max, floor_u32, min_step_u32, 0.048],
            lattice: [PHOSPHOR_DIM as f32, 196_608.0, 0.45, 0.955],
            telemetry: [
                fin0(snap.spectral_centroid_hz),
                fin0(snap.rms_mid),
                fin0(snap.rms_side),
                fin0(snap.transient_punch),
            ],
        };
        queue.write_buffer(&self.compute_uniform_buf, 0, bytemuck::bytes_of(&compute_u));
        if !silent {
            queue.write_buffer(&self.pcm_buf, 0, bytemuck::cast_slice(self.pcm_staging.as_slice()));
        }

        let groups_xy = PHOSPHOR_DIM / 16;
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_goniometer_decay_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipes.decay_pipe);
            pass.set_bind_group(0, &audio_group0.bind_group, &[]);
            pass.set_bind_group(1, &self.compute_bg, &[]);
            pass.dispatch_workgroups(groups_xy, groups_xy, 1);
        }
        if !silent && peak_max > 1.0e-5 {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_goniometer_splat_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipes.splat_pipe);
            pass.set_bind_group(0, &audio_group0.bind_group, &[]);
            pass.set_bind_group(1, &self.compute_bg, &[]);
            pass.dispatch_workgroups(256, 1, 1);
        }
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_goniometer_resolve_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipes.resolve_pipe);
            pass.set_bind_group(0, &audio_group0.bind_group, &[]);
            pass.set_bind_group(1, &self.compute_bg, &[]);
            pass.dispatch_workgroups(groups_xy, groups_xy, 1);
        }
    }

    fn display_view(&self) -> &wgpu::TextureView {
        &self.phosphor_view
    }

    fn active_vram_bytes(&self) -> u64 {
        PHOSPHOR_LATTICE_BYTES
            + PHOSPHOR_TEX_BYTES
            + PCM_1024_BUF_BYTES
            + std::mem::size_of::<GoniometerComputeUniform>() as u64
            + self.view.vram_bytes()
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("phosphor_mode" | "phosphor_palette", PresetParamValue::Choice(idx)) => {
                    self.phosphor_mode = idx.min(3) as u8;
                }
                ("phosphor_mode" | "phosphor_palette", PresetParamValue::Float(v)) => {
                    self.phosphor_mode = v.round().clamp(0.0, 3.0) as u8;
                }
                ("persistence_sec" | "persistence", PresetParamValue::Float(v)) => {
                    self.persistence_sec = fin0(v).clamp(0.04, 0.36);
                }
                ("auto_gain_fan", PresetParamValue::Choice(idx)) => {
                    self.sync_auto_gain_fan_mode(idx.min(3) as u8);
                }
                ("auto_gain_fan", PresetParamValue::Float(v)) => {
                    self.sync_auto_gain_fan_mode(v.round().clamp(0.0, 3.0) as u8);
                }
                ("auto_gain", PresetParamValue::Bool(b)) => {
                    self.auto_gain_enabled = b;
                    self.auto_gain_fan_mode = match (self.auto_gain_enabled, self.azimuth_fan_enabled) {
                        (true, true) => 0,
                        (true, false) => 1,
                        (false, true) => 2,
                        (false, false) => 3,
                    };
                }
                ("azimuth_fan", PresetParamValue::Bool(b)) => {
                    self.azimuth_fan_enabled = b;
                    self.auto_gain_fan_mode = match (self.auto_gain_enabled, self.azimuth_fan_enabled) {
                        (true, true) => 0,
                        (true, false) => 1,
                        (false, true) => 2,
                        (false, false) => 3,
                    };
                }
                _ => {}
            }
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let tint = match self.phosphor_mode {
            1 => [0.18, 0.96, 0.58],
            2 => [0.22, 0.78, 1.00],
            3 => [1.00, 0.62, 0.18],
            _ => [0.22, 0.88, 0.82],
        };
        let p = (self.bounce_energy * 0.62).clamp(0.0, 0.65);
        DiegeticBounceLight {
            pos_radius: [0.0, 0.0, 0.25, 1.4],
            color_power: [tint[0], tint[1], tint[2], p],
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
        let delta = self.view.prepare(
            device,
            queue,
            &self.phosphor_view,
            vp_w,
            vp_h,
            top_inset_px,
            self.phosphor_mode,
            self.auto_gain_enabled,
            self.auto_gain_db,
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
            ("phosphor_mode".to_string(), self.phosphor_mode as f32),
            ("persistence_sec".to_string(), self.persistence_sec),
            ("auto_gain_fan".to_string(), self.auto_gain_fan_mode as f32),
        ]
    }
}
