use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue, LOUDNESS_FLOOR_LUFS};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::displays::loudness_view::{LoudnessViewResources, LoudnessViewUniform};
use crate::glb_scene::GlbScene;

pub const LOUD_HISTORY_COLS: u32 = 1024;
pub const LOUD_HISTORY_ROWS: u32 = 2;
pub const LOUD_DIST_TEX_W: u32 = 80;
pub const LOUD_HISTORY_TEX_BYTES: u64 = (LOUD_HISTORY_COLS as u64) * (LOUD_HISTORY_ROWS as u64) * 8;
pub const LOUD_HISTORY_BUF_BYTES: u64 = (LOUD_HISTORY_COLS as u64) * (LOUD_HISTORY_ROWS as u64) * 16;
pub const LOUD_DIST_TEX_BYTES: u64 = (LOUD_DIST_TEX_W as u64) * 8;
pub const LOUD_DIST_BUF_BYTES: u64 = (LOUD_DIST_TEX_W as u64) * 16;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LoudnessStandard {
    pub index: u8,
    pub label: &'static str,
    pub target_lufs: f32,
    pub ceiling_dbtp: f32,
}

pub const LOUDNESS_STANDARDS: [LoudnessStandard; 4] = [
    LoudnessStandard { index: 0, label: "STREAMING -14", target_lufs: -14.0, ceiling_dbtp: -1.0 },
    LoudnessStandard { index: 1, label: "APPLE/ATMOS -16", target_lufs: -16.0, ceiling_dbtp: -1.0 },
    LoudnessStandard { index: 2, label: "EBU R128 -23", target_lufs: -23.0, ceiling_dbtp: -1.0 },
    LoudnessStandard { index: 3, label: "CLUB/MASTER -9", target_lufs: -9.0, ceiling_dbtp: -0.3 },
];

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct LoudnessComputeUniform {
    /// `[col_start_f, n_cols_f, silence_flag, quench_mode_f]`
    pub ring_cfg: [f32; 4],
    /// `[trace_atk, trace_rel, hist_atk, hist_rel]`
    pub ballistics: [f32; 4],
    /// `[damp_db, force_zero_flag, ceiling_dbtp, target_lufs]`
    pub quench_cfg: [f32; 4],
    /// `[hold_fall_db, 0.0, 0.0, 0.0]`
    pub extra_cfg: [f32; 4],
}

/// Shared compiled GPU compute pipelines owned by `LoudnessProvider` (zero VRAM until active).
pub struct LoudnessPipelines {
    pub bgl: wgpu::BindGroupLayout,
    pub step_pipe: wgpu::ComputePipeline,
    pub quench_pipe: wgpu::ComputePipeline,
}

impl LoudnessPipelines {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_loudness_compute_bgl"),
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
            include_str!("../shaders/loudness_compute.wgsl")
        );
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_loudness_compute_wgsl"),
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
            step_pipe: make("sonora_loudness_step_pipe", "cs_step_loudness"),
            quench_pipe: make("sonora_loudness_quench_pipe", "cs_quench_loudness"),
        }
    }
}

/// Lazy provider registered in `DisplayControllerRegistry` for `HardwareDisplayKind::MasteringLoudnessRadar`.
pub struct LoudnessProvider {
    pipes: Arc<LoudnessPipelines>,
}

impl LoudnessProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        Self {
            pipes: Arc::new(LoudnessPipelines::new(device, audio_group0)),
        }
    }
}

impl DisplayProvider for LoudnessProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::MasteringLoudnessRadar
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(LoudnessController::new(device, Arc::clone(&self.pipes)))
    }
}

/// Lazy per-bay ITU-R BS.1770-4 / EBU R128 loudness, LRA, PLR & 4x true-peak history controller.
/// Frees `100%` of GPU resources immediately upon drop (0-byte leak on preset switch / bay close).
pub struct LoudnessController {
    pipes: Arc<LoudnessPipelines>,
    compute_uniform_buf: wgpu::Buffer,
    _history_buf: wgpu::Buffer,
    _dist_buf: wgpu::Buffer,
    pub(crate) history_tex: wgpu::Texture,
    history_view: wgpu::TextureView,
    pub(crate) _dist_tex: wgpu::Texture,
    dist_view: wgpu::TextureView,
    compute_bg: wgpu::BindGroup,
    view: LoudnessViewResources,

    // User-tunable parameters (`Tune ▾` popover + programmatic overrides)
    pub target_standard: u8,
    pub history_scale_mode: u8,
    pub history_window_sec: f32,
    pub relative_scale: bool,
    pub palette_mode: u8,
    pub peak_hold_decay_db_per_sec: f32,

    // Ring scroll & silence quench state
    pub head_col: u32,
    head_frac: f32,
    last_frame_seq: u64,
    silence_hold_sec: f32,
    quench_frames_run: u32,
    pub ring_all_zero: bool,

    // Smoothed metrology readouts for zero-alloc deck text & bounce light
    pub momentary_lufs: f32,
    pub short_term_lufs: f32,
    pub integrated_lufs: f32,
    pub lra_lu: f32,
    pub true_peak_l_dbtp: f32,
    pub true_peak_r_dbtp: f32,
    pub true_peak_hold_l_dbtp: f32,
    pub true_peak_hold_r_dbtp: f32,
    pub plr_lu: f32,
    pub isp_warn_flag: f32,
    pub isp_clip_flag: f32,
    pub isp_over_count: u32,
    pub is_silent: bool,
    pub bounce_energy: f32,
}

impl LoudnessController {
    pub fn new(device: &wgpu::Device, pipes: Arc<LoudnessPipelines>) -> Self {
        let compute_uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_loudness_compute_u"),
            size: std::mem::size_of::<LoudnessComputeUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let history_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_loudness_history_buf"),
            size: LOUD_HISTORY_BUF_BYTES,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let dist_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_loudness_dist_buf"),
            size: LOUD_DIST_BUF_BYTES,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let history_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_loudness_history_rgba16f"),
            size: wgpu::Extent3d {
                width: LOUD_HISTORY_COLS,
                height: LOUD_HISTORY_ROWS,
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
        let dist_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_loudness_dist_rgba16f"),
            size: wgpu::Extent3d {
                width: LOUD_DIST_TEX_W,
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
        let dist_view = dist_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let compute_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_loudness_compute_bg"),
            layout: &pipes.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: compute_uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: history_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: dist_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&history_view) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(&dist_view) },
            ],
        });

        let view = LoudnessViewResources::new(device, &history_view, &dist_view);

        Self {
            pipes,
            compute_uniform_buf,
            _history_buf: history_buf,
            _dist_buf: dist_buf,
            history_tex,
            history_view,
            _dist_tex: dist_tex,
            dist_view,
            compute_bg,
            view,
            target_standard: 0,
            history_scale_mode: 0,
            history_window_sec: 30.0,
            relative_scale: false,
            palette_mode: 0,
            peak_hold_decay_db_per_sec: 12.0,
            head_col: 0,
            head_frac: 0.0,
            last_frame_seq: 0,
            silence_hold_sec: 1.0,
            quench_frames_run: 0,
            ring_all_zero: true,
            momentary_lufs: LOUDNESS_FLOOR_LUFS,
            short_term_lufs: LOUDNESS_FLOOR_LUFS,
            integrated_lufs: LOUDNESS_FLOOR_LUFS,
            lra_lu: 0.0,
            true_peak_l_dbtp: -120.0,
            true_peak_r_dbtp: -120.0,
            true_peak_hold_l_dbtp: -120.0,
            true_peak_hold_r_dbtp: -120.0,
            plr_lu: 0.0,
            isp_warn_flag: 0.0,
            isp_clip_flag: 0.0,
            isp_over_count: 0,
            is_silent: true,
            bounce_energy: 0.0,
        }
    }

    pub fn active_standard(&self) -> LoudnessStandard {
        LOUDNESS_STANDARDS[(self.target_standard as usize).min(3)]
    }

    pub fn history_texture(&self) -> &wgpu::Texture {
        &self.history_tex
    }

    fn sync_history_scale_mode(&mut self, mode: u8) {
        let m = mode.min(7);
        self.history_scale_mode = m;
        self.relative_scale = m >= 4;
        self.history_window_sec = match m & 3 {
            1 => 15.0,
            2 => 60.0,
            3 => 120.0,
            _ => 30.0,
        };
    }

    fn is_frame_silent(snap: &AudioFrameSnapshot) -> bool {
        if snap.momentary_lufs > -69.5
            || snap.short_term_lufs > -69.5
            || snap.integrated_lufs > -69.5
            || snap.true_peak_dbfs > -115.0
            || snap.true_peak_l_dbtp > -115.0
            || snap.true_peak_r_dbtp > -115.0
            || snap.true_peak_hold_l_dbtp > -115.0
            || snap.true_peak_hold_r_dbtp > -115.0
            || snap.peak_l.abs() > 1.0e-5
            || snap.peak_r.abs() > 1.0e-5
            || snap.isp_warn_flag > 0.01
            || snap.isp_clip_flag > 0.01
            || snap.isp_over_count > 0
        {
            return false;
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
                self.momentary_lufs = LOUDNESS_FLOOR_LUFS;
                self.short_term_lufs = LOUDNESS_FLOOR_LUFS;
                self.integrated_lufs = LOUDNESS_FLOOR_LUFS;
                self.lra_lu = 0.0;
                self.true_peak_l_dbtp = -120.0;
                self.true_peak_r_dbtp = -120.0;
                self.true_peak_hold_l_dbtp = -120.0;
                self.true_peak_hold_r_dbtp = -120.0;
                self.plr_lu = 0.0;
                self.isp_warn_flag = 0.0;
                self.isp_clip_flag = 0.0;
                self.isp_over_count = 0;
            }
            return true;
        }

        self.silence_hold_sec = 0.0;
        self.quench_frames_run = 0;
        self.ring_all_zero = false;

        self.momentary_lufs = fin0(snap.momentary_lufs).clamp(LOUDNESS_FLOOR_LUFS, 12.0);
        self.short_term_lufs = fin0(snap.short_term_lufs).clamp(LOUDNESS_FLOOR_LUFS, 12.0);
        self.integrated_lufs = fin0(snap.integrated_lufs).clamp(LOUDNESS_FLOOR_LUFS, 12.0);
        self.lra_lu = fin0(snap.lra_lu).clamp(0.0, 60.0);
        self.true_peak_l_dbtp = fin0(snap.true_peak_l_dbtp).clamp(-120.0, 36.0);
        self.true_peak_r_dbtp = fin0(snap.true_peak_r_dbtp).clamp(-120.0, 36.0);
        self.true_peak_hold_l_dbtp = fin0(snap.true_peak_hold_l_dbtp).clamp(-120.0, 36.0);
        self.true_peak_hold_r_dbtp = fin0(snap.true_peak_hold_r_dbtp).clamp(-120.0, 36.0);
        self.plr_lu = fin0(snap.plr_lu).clamp(0.0, 60.0);
        let std = self.active_standard();
        let tp_max = self.true_peak_l_dbtp.max(self.true_peak_r_dbtp);
        self.isp_warn_flag = if snap.isp_warn_flag > 0.5 || tp_max > std.ceiling_dbtp { 1.0 } else { 0.0 };
        self.isp_clip_flag = if snap.isp_clip_flag > 0.5 || tp_max > 0.0 { 1.0 } else { 0.0 };
        self.isp_over_count = snap.isp_over_count;

        let e = ((self.momentary_lufs + 52.0) / 48.0).clamp(0.0, 1.0);
        self.bounce_energy += (e - self.bounce_energy) * 0.25;
        false
    }

    fn sync_view_uniform(&mut self) {
        let l = self.view.last_layout;
        let std = self.active_standard();
        let all_cold = self.is_silent && self.ring_all_zero;
        let head_pos_f = (self.head_col as f32) + self.head_frac;
        self.view.uniform_state = LoudnessViewUniform {
            viewport: [l.vp_w as f32, l.vp_h as f32, l.top_inset_px, if all_cold { 1.0 } else { 0.0 }],
            tp_rect: l.tp_rect,
            lu_rect: l.lu_rect,
            dist_rect: l.dist_rect,
            bar_rect: l.bar_rect,
            deck_rect: l.deck_rect,
            params: [head_pos_f, LOUD_HISTORY_COLS as f32, self.palette_mode as f32, if self.relative_scale { 1.0 } else { 0.0 }],
            target_cfg: [std.target_lufs, std.ceiling_dbtp, self.history_window_sec, if self.is_silent { 1.0 } else { 0.0 }],
            alerts: [
                if all_cold { 0.0 } else { self.isp_warn_flag },
                if all_cold { 0.0 } else { self.isp_clip_flag },
                if all_cold { 0.0 } else { self.lra_lu },
                if all_cold { 0.0 } else { self.plr_lu },
            ],
        };
    }
}

impl DisplayController for LoudnessController {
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
        let std = self.active_standard();

        let cols_per_sec = (LOUD_HISTORY_COLS as f32) / self.history_window_sec.clamp(5.0, 180.0);
        let advance = eff_dt * cols_per_sec;
        let total = self.head_frac + advance;
        let step_cols = (total.floor() as u32).min(63);
        self.head_frac = (total - (step_cols as f32)).clamp(0.0, 0.999_9);
        let (col_start, n_cols) = if !silent {
            let start = self.head_col;
            self.head_col = (self.head_col + step_cols) & 1023;
            (start, step_cols + 1)
        } else if !self.ring_all_zero && step_cols > 0 {
            let start = (self.head_col + 1) & 1023;
            self.head_col = (self.head_col + step_cols) & 1023;
            (start, step_cols)
        } else {
            (self.head_col, 0)
        };

        let quench_active = silent && !self.ring_all_zero && self.silence_hold_sec > 0.030;
        let force_zero = quench_active && self.quench_frames_run >= 5;

        let u = LoudnessComputeUniform {
            ring_cfg: [
                col_start as f32,
                n_cols as f32,
                if silent { 1.0 } else { 0.0 },
                if quench_active { 1.0 } else { 0.0 },
            ],
            ballistics: [
                (1.0 - (-eff_dt / 0.025).exp()).clamp(0.18, 0.94),
                (1.0 - (-eff_dt / 0.140).exp()).clamp(0.10, 0.72),
                (1.0 - (-eff_dt / 0.090).exp()).clamp(0.12, 0.85),
                (1.0 - (-eff_dt / 0.250).exp()).clamp(0.06, 0.55),
            ],
            quench_cfg: [
                22.0,
                if force_zero { 1.0 } else { 0.0 },
                std.ceiling_dbtp,
                std.target_lufs,
            ],
            extra_cfg: [self.peak_hold_decay_db_per_sec * eff_dt, 0.0, 0.0, 0.0],
        };
        queue.write_buffer(&self.compute_uniform_buf, 0, bytemuck::bytes_of(&u));

        if !silent || !self.ring_all_zero {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_loudness_step_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipes.step_pipe);
            pass.set_bind_group(0, &audio_group0.bind_group, &[]);
            pass.set_bind_group(1, &self.compute_bg, &[]);
            pass.dispatch_workgroups(2, 1, 1);
        }

        if quench_active {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_loudness_quench_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipes.quench_pipe);
            pass.set_bind_group(0, &audio_group0.bind_group, &[]);
            pass.set_bind_group(1, &self.compute_bg, &[]);
            pass.dispatch_workgroups(LOUD_HISTORY_COLS / 64, 1, 1);
            self.quench_frames_run += 1;
            if self.quench_frames_run >= 6 {
                self.ring_all_zero = true;
            }
        }
    }

    fn display_view(&self) -> &wgpu::TextureView {
        &self.history_view
    }

    fn active_vram_bytes(&self) -> u64 {
        LOUD_HISTORY_TEX_BYTES
            + LOUD_HISTORY_BUF_BYTES
            + LOUD_DIST_TEX_BYTES
            + LOUD_DIST_BUF_BYTES
            + std::mem::size_of::<LoudnessComputeUniform>() as u64
            + self.view.vram_bytes()
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("target_standard", PresetParamValue::Choice(idx)) => {
                    self.target_standard = idx.min(3) as u8;
                }
                ("target_standard", PresetParamValue::Float(v)) => {
                    self.target_standard = v.round().clamp(0.0, 3.0) as u8;
                }
                ("history_scale_mode", PresetParamValue::Choice(idx)) => {
                    self.sync_history_scale_mode(idx.min(7) as u8);
                }
                ("history_scale_mode", PresetParamValue::Float(v)) => {
                    self.sync_history_scale_mode(v.round().clamp(0.0, 7.0) as u8);
                }
                ("history_window_sec", PresetParamValue::Float(v)) => {
                    self.history_window_sec = fin0(v).clamp(15.0, 120.0);
                }
                ("scale_mode", PresetParamValue::Choice(idx)) => {
                    self.relative_scale = idx != 0;
                }
                ("scale_mode", PresetParamValue::Bool(b)) => {
                    self.relative_scale = b;
                }
                ("loudness_palette" | "palette", PresetParamValue::Choice(idx)) => {
                    self.palette_mode = idx.min(3) as u8;
                }
                ("loudness_palette" | "palette", PresetParamValue::Float(v)) => {
                    self.palette_mode = v.round().clamp(0.0, 3.0) as u8;
                }
                ("peak_hold_decay", PresetParamValue::Float(v)) => {
                    self.peak_hold_decay_db_per_sec = fin0(v).clamp(2.0, 36.0);
                }
                _ => {}
            }
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let tint = if self.isp_clip_flag > 0.5 && !self.is_silent {
            [1.00, 0.16, 0.24]
        } else {
            match self.palette_mode {
                1 => [0.18, 0.78, 1.00],
                2 => [1.00, 0.62, 0.16],
                3 => [0.82, 0.88, 0.94],
                _ => [0.12, 0.92, 0.68],
            }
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
        let all_cold = self.is_silent && self.ring_all_zero;
        let std = self.active_standard();
        let delta = self.view.prepare(
            device,
            queue,
            &self.history_view,
            &self.dist_view,
            vp_w,
            vp_h,
            top_inset_px,
            self.palette_mode,
            self.target_standard,
            std.target_lufs,
            std.ceiling_dbtp,
            self.history_window_sec,
            self.relative_scale,
            all_cold,
            self.integrated_lufs,
            self.short_term_lufs,
            self.momentary_lufs,
            self.lra_lu,
            self.true_peak_l_dbtp,
            self.true_peak_r_dbtp,
            self.plr_lu,
            self.isp_warn_flag > 0.5,
            self.isp_clip_flag > 0.5,
            self.isp_over_count,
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
            ("target_standard".to_string(), self.target_standard as f32),
            ("history_scale_mode".to_string(), self.history_scale_mode as f32),
            ("loudness_palette".to_string(), self.palette_mode as f32),
        ]
    }
}
