use bytemuck::{Pod, Zeroable};
use sonora_core::{
    extract_loudness_matched_bands_db, fin0, AudioFrameSnapshot, DspChainState,
    GhostReferenceMode, GhostTonalComparison, HardwareDisplayKind, PresetParamValue,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{
    DiegeticBounceLight, DisplayController, DisplayProvider, BEZEL_SAFE_INSET_PX,
};
use crate::glb_scene::GlbScene;

pub const W20_DISP_W: u32 = 1536;
pub const W20_DISP_H: u32 = 512;

const MAX_STATE_VEC4: usize = 128; // 0..48 primary per-band state, 64..112 aux per-band state
const SPECTRAL_TILT_DB_PER_OCT: f32 = 1.75;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct Wave20Uniform {
    pub params_a: [f32; 4],
    pub params_b: [f32; 4],
    pub aux_a: [f32; 4],
    pub aux_b: [f32; 4],
}

fn make_compute_pipe(
    device: &wgpu::Device,
    audio_group0: &AudioGroup0Resources,
    bgl1: &wgpu::BindGroupLayout,
    label: &str,
    src: &str,
) -> wgpu::ComputePipeline {
    let full_src = format!("{GROUP0_WGSL_HEADER}\n{src}");
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some(label),
        source: wgpu::ShaderSource::Wgsl(full_src.into()),
    });
    let layout = audio_group0.create_preset_pipeline_layout(device, &[bgl1]);
    device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some(label),
        layout: Some(&layout),
        module: &module,
        entry_point: Some("main"),
        compilation_options: Default::default(),
        cache: None,
    })
}

fn sample_log_band_energy(snap: &AudioFrameSnapshot, u01: f32) -> f32 {
    let u = u01.clamp(0.0, 1.0);
    let freq_hz = 20.0 * 1000.0_f32.powf(u);
    let oct_from_1k = (freq_hz / 1000.0).log2();
    let tilt_gain = 10.0_f32.powf((SPECTRAL_TILT_DB_PER_OCT * oct_from_1k) / 20.0);

    let f_pos = u * 127.0;
    let i0 = (f_pos.floor() as usize).min(127);
    let i1 = (i0 + 1).min(127);
    let t = f_pos - i0 as f32;
    let l = fin0(snap.bands_128_l[i0]) * (1.0 - t) + fin0(snap.bands_128_l[i1]) * t;
    let r = fin0(snap.bands_128_r[i0]) * (1.0 - t) + fin0(snap.bands_128_r[i1]) * t;
    let mid = 0.5 * (l + r);

    let m_pos = u * 63.0;
    let m0 = (m_pos.floor() as usize).min(63);
    let m1 = (m0 + 1).min(63);
    let mt = m_pos - m0 as f32;
    let b64 = fin0(snap.bands_64_mid[m0]) * (1.0 - mt) + fin0(snap.bands_64_mid[m1]) * mt;

    ((0.68 * mid + 0.32 * b64) * tilt_gain).clamp(0.0, 1.0)
}

fn interp_ref_rel_db(ref_rel_db_64: &[f32; 64], u01: f32) -> f32 {
    let pos = u01.clamp(0.0, 1.0) * 63.0;
    let i0 = (pos.floor() as usize).min(63);
    let i1 = (i0 + 1).min(63);
    let t = pos - i0 as f32;
    fin0(ref_rel_db_64[i0]) * (1.0 - t) + fin0(ref_rel_db_64[i1]) * t
}

fn compute_ghost_target_height(
    snap: &AudioFrameSnapshot,
    ghost: &GhostTonalComparison,
    u01: f32,
) -> f32 {
    if !ghost.mode.is_active() {
        return 0.0;
    }
    let (_, anchor_lufs_s, active_mask) = extract_loudness_matched_bands_db(snap);
    let anchor_db = if active_mask != 0 {
        // Approximate spectral K-weighted mean in dBFS
        let mut sum = 0.0_f32;
        let mut cnt = 0usize;
        for b in 0..64 {
            let v = fin0(snap.bands_64_mid[b]).clamp(0.0, 1.0);
            if v > 1.0e-4 {
                sum += v * 90.0 - 90.0;
                cnt += 1;
            }
        }
        if cnt > 0 { sum / cnt as f32 } else { anchor_lufs_s.clamp(-65.0, -8.0) }
    } else {
        -30.0
    };
    let freq_hz = 20.0 * 1000.0_f32.powf(u01.clamp(0.0, 1.0));
    let tilt_gain = 10.0_f32.powf((SPECTRAL_TILT_DB_PER_OCT * (freq_hz / 1000.0).log2()) / 20.0);
    let ref_db = anchor_db + interp_ref_rel_db(&ghost.ref_rel_db_64, u01);
    let ref_lin = ((ref_db + 90.0) / 90.0).clamp(0.0, 1.0) * tilt_gain;
    ref_lin.clamp(0.0, 0.98)
}

/// Modular `DisplayProvider` hosting the 4 Wave 20 Physical-Optics & Electro-Fluidic consoles.
pub struct Wave20PhysicalOpticsProvider {
    bgl: wgpu::BindGroupLayout,
    pipe_fluid: wgpu::ComputePipeline,
    pipe_flipdot: wgpu::ComputePipeline,
    pipe_levitator: wgpu::ComputePipeline,
    pipe_fiber: wgpu::ComputePipeline,
}

impl Wave20PhysicalOpticsProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave20_physical_optics_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });

        let pipe_fluid = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "fluid_matrix_rta",
            include_str!("../shaders/fluid_matrix_rta.wgsl"),
        );
        let pipe_flipdot = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "kinetic_flipdot_rta",
            include_str!("../shaders/kinetic_flipdot_rta.wgsl"),
        );
        let pipe_levitator = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "phys_ultrasonic_levitator",
            include_str!("../shaders/phys_ultrasonic_levitator.wgsl"),
        );
        let pipe_fiber = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "optics_fiber_magiceye",
            include_str!("../shaders/optics_fiber_magiceye.wgsl"),
        );

        Self {
            bgl,
            pipe_fluid,
            pipe_flipdot,
            pipe_levitator,
            pipe_fiber,
        }
    }
}

impl DisplayProvider for Wave20PhysicalOpticsProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind.is_wave20_physical_optics()
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        let pipeline = match kind {
            HardwareDisplayKind::FluidMatrixRta => self.pipe_fluid.clone(),
            HardwareDisplayKind::KineticFlipdotRta => self.pipe_flipdot.clone(),
            HardwareDisplayKind::PhysUltrasonicLevitator => self.pipe_levitator.clone(),
            HardwareDisplayKind::OpticsFiberMagiceye => self.pipe_fiber.clone(),
            _ => self.pipe_fluid.clone(),
        };
        Box::new(Wave20PhysicalOpticsController::new(
            device, &self.bgl, pipeline, kind,
        ))
    }
}

pub struct Wave20PhysicalOpticsController {
    kind: HardwareDisplayKind,
    width: u32,
    height: u32,
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    _tex: wgpu::Texture,
    view: wgpu::TextureView,
    uniform_buf: wgpu::Buffer,
    state_buf: wgpu::Buffer,
    bg: wgpu::BindGroup,
    vram_bytes: u64,
    // Per-preset 3 Shift+A live parameters
    params: [f32; 3],
    // Physics / ballistics arrays (up to 48 channels)
    live_level: [f32; 48],
    peak_level: [f32; 48],
    velocity_or_theta: [f32; 48],
    hold_timers: [f32; 48],
    em84_level: [f32; 4],
    em84_peak: [f32; 4],
    ghost_ref: GhostTonalComparison,
    last_frame_seq: Option<u64>,
    time_sec: f32,
    silence_sec: f32,
    mean_energy: f32,
    master_volume_norm: f32,
    dsp_bypass: bool,
    cpu_state_staging: Vec<[f32; 4]>,
}

impl Wave20PhysicalOpticsController {
    fn default_params(kind: HardwareDisplayKind) -> [f32; 3] {
        match kind {
            HardwareDisplayKind::FluidMatrixRta => [0.56, 0.62, 2700.0],
            HardwareDisplayKind::KineticFlipdotRta => [1.00, 1.00, 0.68],
            HardwareDisplayKind::PhysUltrasonicLevitator => [1.00, 1.05, 0.54],
            HardwareDisplayKind::OpticsFiberMagiceye => [1.00, 320.0, 0.88],
            _ => [0.5, 0.5, 0.5],
        }
    }

    pub fn new(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        pipeline: wgpu::ComputePipeline,
        kind: HardwareDisplayKind,
    ) -> Self {
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_wave20_display_rgba16f"),
            size: wgpu::Extent3d {
                width: W20_DISP_W,
                height: W20_DISP_H,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
        let uniform_size = std::mem::size_of::<Wave20Uniform>() as u64;
        let state_size = (MAX_STATE_VEC4 * std::mem::size_of::<[f32; 4]>()) as u64;

        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wave20_uniform"),
            size: uniform_size,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let state_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wave20_band_state"),
            size: state_size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave20_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: state_buf.as_entire_binding(),
                },
            ],
        });

        let vram_bytes = (W20_DISP_W as u64 * W20_DISP_H as u64 * 8) + uniform_size + state_size;
        let _ = BEZEL_SAFE_INSET_PX;

        Self {
            width: W20_DISP_W,
            height: W20_DISP_H,
            bgl: bgl.clone(),
            kind,
            pipeline,
            _tex: tex,
            view,
            uniform_buf,
            state_buf,
            bg,
            vram_bytes,
            params: Self::default_params(kind),
            live_level: [0.0; 48],
            peak_level: [0.0; 48],
            velocity_or_theta: [0.0; 48],
            hold_timers: [0.0; 48],
            em84_level: [0.1; 4],
            em84_peak: [0.12; 4],
            ghost_ref: GhostTonalComparison {
                mode: GhostReferenceMode::Off,
                ..GhostTonalComparison::default()
            },
            last_frame_seq: None,
            time_sec: 0.0,
            silence_sec: 0.0,
            mean_energy: 0.0,
            master_volume_norm: 0.72,
            dsp_bypass: true,
            cpu_state_staging: vec![[0.0; 4]; MAX_STATE_VEC4],
        }
    }

    fn active_band_count(&self) -> usize {
        match self.kind {
            HardwareDisplayKind::FluidMatrixRta => 24,
            HardwareDisplayKind::KineticFlipdotRta => 48,
            HardwareDisplayKind::PhysUltrasonicLevitator => 32,
            HardwareDisplayKind::OpticsFiberMagiceye => 32,
            _ => 32,
        }
    }
}

impl DisplayController for Wave20PhysicalOpticsController {
    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        let dt_raw = fin0(dt_sec).clamp(0.001, 0.05);
        let is_jump = match self.last_frame_seq {
            None => true,
            Some(prev) => snap.frame_seq < prev || snap.frame_seq > prev.saturating_add(4),
        };
        let is_frozen = self.last_frame_seq == Some(snap.frame_seq);
        let dt = if is_frozen { 0.0 } else { dt_raw };
        self.last_frame_seq = Some(snap.frame_seq);
        let _t_scale = 1.0 - ((self.silence_sec - 0.08) / 0.18).clamp(0.0, 1.0);
        self.time_sec += dt * _t_scale;
        if crate::displays::controller::is_snapshot_silent(snap) {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }
        if self.silence_sec > 0.10 {
            let damp = (-dt / 0.040).exp();
            crate::displays::controller::damp_slice_f32(&mut self.live_level, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_level, damp);
            crate::displays::controller::damp_slice_f32(&mut self.velocity_or_theta, damp);
            crate::displays::controller::damp_slice_f32(&mut self.hold_timers, damp);
            crate::displays::controller::damp_slice_f32(&mut self.em84_level, damp);
            crate::displays::controller::damp_slice_f32(&mut self.em84_peak, damp);
            self.mean_energy *= damp;
            if self.mean_energy < 1.0e-4 { self.mean_energy = 0.0; }
        }

        let n_bands = self.active_band_count();
        let fast_tr = fin0(snap.fast_transient).clamp(0.0, 1.0);
        let mut e_sum = 0.0_f32;
        let mut hf_sum = 0.0_f32;
        let mut hf_cnt = 0usize;

        for i in 0..n_bands {
            let u = (i as f32 + 0.5) / n_bands as f32;
            let raw = sample_log_band_energy(snap, u);
            e_sum += raw;
            if u > 0.65 {
                hf_sum += raw;
                hf_cnt += 1;
            }
            let ghost_y = compute_ghost_target_height(snap, &self.ghost_ref, u);

            if is_jump {
                self.live_level[i] = raw;
                self.peak_level[i] = (raw * (1.0 + 0.14 * fast_tr)).clamp(raw, 1.0);
                self.velocity_or_theta[i] = match self.kind {
                    HardwareDisplayKind::KineticFlipdotRta => std::f32::consts::PI * (raw.clamp(0.0, 1.0)),
                    _ => 0.0,
                };
                self.hold_timers[i] = 0.35;
            } else if !is_frozen {
                match self.kind {
                    HardwareDisplayKind::FluidMatrixRta => {
                        let pinch = self.params[1].clamp(0.15, 1.0);
                        let prev = self.live_level[i];
                        let k = if raw > prev { 0.42 } else { 0.16 };
                        self.live_level[i] = (prev + (raw - prev) * k).clamp(0.0, 1.0);
                        self.velocity_or_theta[i] = ((self.live_level[i] - prev) / dt.max(0.008)).clamp(-4.0, 4.0);
                        if self.live_level[i] >= self.peak_level[i] {
                            self.peak_level[i] = self.live_level[i];
                            self.hold_timers[i] = 0.25 + 0.85 * pinch;
                        } else if self.hold_timers[i] > 0.0 {
                            self.hold_timers[i] = (self.hold_timers[i] - dt).max(0.0);
                        } else {
                            let drop_rate = 0.48 - 0.28 * pinch;
                            self.peak_level[i] = (self.peak_level[i] - drop_rate * dt).max(self.live_level[i]);
                        }
                    }
                    HardwareDisplayKind::KineticFlipdotRta => {
                        let flip_vel = self.params[1].clamp(0.40, 1.80);
                        let prev = self.live_level[i];
                        let alpha = if raw > prev { (18.0 * flip_vel * dt).clamp(0.15, 0.85) } else { (6.5 * flip_vel * dt).clamp(0.08, 0.55) };
                        self.live_level[i] = (prev + (raw - prev) * alpha).clamp(0.0, 1.0);
                        // Frontier disc ~18 ms axial cosine snap rotation angle [0..PI]
                        let target_theta = if (raw - prev).abs() > 0.03 {
                            std::f32::consts::PI * 0.52
                        } else {
                            std::f32::consts::PI * self.live_level[i].clamp(0.0, 1.0)
                        };
                        let t_alpha = (28.0 * flip_vel * dt).clamp(0.18, 0.90);
                        self.velocity_or_theta[i] += (target_theta - self.velocity_or_theta[i]) * t_alpha;
                        if self.live_level[i] >= self.peak_level[i] {
                            self.peak_level[i] = self.live_level[i];
                            self.hold_timers[i] = 0.65;
                        } else if self.hold_timers[i] > 0.0 {
                            self.hold_timers[i] = (self.hold_timers[i] - dt).max(0.0);
                        } else {
                            self.peak_level[i] = (self.peak_level[i] - 0.36 * dt).max(self.live_level[i]);
                        }
                    }
                    HardwareDisplayKind::PhysUltrasonicLevitator => {
                        let stiffness = self.params[0].clamp(0.25, 1.80);
                        let omega = 14.0 * stiffness;
                        let disp = raw - self.live_level[i];
                        let accel = disp * omega * omega - self.velocity_or_theta[i] * (2.0 * 0.72 * omega);
                        self.velocity_or_theta[i] = (self.velocity_or_theta[i] + accel * dt).clamp(-8.0, 8.0);
                        self.live_level[i] = (self.live_level[i] + self.velocity_or_theta[i] * dt).clamp(0.0, 1.0);
                        if self.live_level[i] >= self.peak_level[i] {
                            self.peak_level[i] = self.live_level[i];
                            self.hold_timers[i] = 0.55;
                        } else if self.hold_timers[i] > 0.0 {
                            self.hold_timers[i] = (self.hold_timers[i] - dt).max(0.0);
                        } else {
                            self.peak_level[i] = (self.peak_level[i] - 0.40 * dt).max(self.live_level[i]);
                        }
                    }
                    HardwareDisplayKind::OpticsFiberMagiceye => {
                        let tau_sec = (self.params[1] / 1000.0).clamp(0.08, 0.90);
                        let prev = self.live_level[i];
                        let decay_k = 1.0 - (-dt / tau_sec).exp();
                        self.live_level[i] = if raw >= prev {
                            prev + (raw - prev) * 0.65
                        } else {
                            prev + (raw - prev) * decay_k.clamp(0.0, 0.90)
                        };
                        if self.live_level[i] >= self.peak_level[i] {
                            self.peak_level[i] = self.live_level[i];
                            self.hold_timers[i] = 0.45 + 0.55 * tau_sec;
                        } else if self.hold_timers[i] > 0.0 {
                            self.hold_timers[i] = (self.hold_timers[i] - dt).max(0.0);
                        } else {
                            self.peak_level[i] = (self.peak_level[i] - (0.28 / tau_sec.max(0.25)) * dt).max(self.live_level[i]);
                        }
                    }
                    _ => {}
                }
            }

            self.cpu_state_staging[i] = [
                fin0(self.live_level[i]).clamp(0.0, 1.0),
                fin0(self.peak_level[i]).clamp(0.0, 1.0),
                fin0(self.velocity_or_theta[i]),
                fin0(ghost_y),
            ];
            let edge_sin = self.velocity_or_theta[i].sin().abs();
            self.cpu_state_staging[64 + i] = [
                fin0(edge_sin),
                fin0(self.time_sec + i as f32 * 0.37),
                fin0(self.hold_timers[i].clamp(0.0, 1.0)),
                fin0(snap.harmonic_energy).clamp(0.0, 1.0),
            ];
        }

        // Sub-band EM84 tube closure drivers (LOW / LO-MID / HI-MID / AIR)
        let em_ranges = [(0, 8), (8, 16), (16, 24), (24, 32)];
        for (ti, &(a, b)) in em_ranges.iter().enumerate() {
            let mut s = 0.0_f32;
            let mut p = 0.0_f32;
            let lim = b.min(n_bands);
            for k in a.min(lim)..lim {
                s += self.live_level[k];
                p = p.max(self.peak_level[k]);
            }
            let cnt = (lim.saturating_sub(a.min(lim))).max(1) as f32;
            let lvl = ((s / cnt) * 1.15 + 0.12 * fast_tr).clamp(0.0, 1.0);
            if is_jump {
                self.em84_level[ti] = lvl;
                self.em84_peak[ti] = p.max(lvl);
            } else if !is_frozen {
                self.em84_level[ti] += (lvl - self.em84_level[ti]) * 0.36;
                self.em84_peak[ti] = self.em84_peak[ti].max(p).max(self.em84_level[ti]);
                self.em84_peak[ti] = (self.em84_peak[ti] - 0.32 * dt).max(self.em84_level[ti]);
            }
        }

        self.mean_energy = (e_sum / n_bands.max(1) as f32).clamp(0.0, 1.0);
        let hf_tremor = if hf_cnt > 0 {
            (hf_sum / hf_cnt as f32).clamp(0.0, 1.0)
        } else {
            0.0
        };

        let u = Wave20Uniform {
            params_a: [
                fin0(self.params[0]),
                fin0(self.params[1]),
                fin0(self.params[2]),
                if self.ghost_ref.mode.is_active() { 1.0 } else { 0.0 },
            ],
            params_b: [
                fin0(self.time_sec),
                fin0(dt),
                fast_tr,
                hf_tremor,
            ],
            aux_a: self.em84_level.map(fin0),
            aux_b: self.em84_peak.map(fin0),
        };

        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(
            &self.state_buf,
            0,
            bytemuck::cast_slice(&self.cpu_state_staging),
        );

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave20_physical_optics_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.width.div_ceil(16), self.height.div_ceil(16), 1);
    }

    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = width.max(320);
        let h = height.max(200);
        if self.width == w && self.height == h {
            return 0;
        }
        let old_bytes = (self.width as u64) * (self.height as u64) * 8;
        let (tex, view, new_bytes) =
            crate::displays::controller::create_display_target(device, "sonora_wave20_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave20_native_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: self.uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: self.state_buf.as_entire_binding(),
                },
            ],
        });
        self._tex = tex;
        self.view = view;
        self.bg = bg;
        self.width = w;
        self.height = h;
        let delta = new_bytes as i64 - old_bytes as i64;
        self.vram_bytes = (self.vram_bytes as i64 + delta).max(0) as u64;
        delta
    }

    fn active_vram_bytes(&self) -> u64 {
        self.vram_bytes
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                let fv = fin0(v);
                match (self.kind, id) {
                    (HardwareDisplayKind::FluidMatrixRta, "surface_tension") => {
                        self.params[0] = fv.clamp(0.15, 1.00);
                    }
                    (HardwareDisplayKind::FluidMatrixRta, "magnetic_pinch") => {
                        self.params[1] = fv.clamp(0.15, 1.00);
                    }
                    (HardwareDisplayKind::FluidMatrixRta, "cell_kelvin") => {
                        self.params[2] = fv.clamp(2400.0, 4200.0);
                    }
                    (HardwareDisplayKind::KineticFlipdotRta, "graze_intensity") => {
                        self.params[0] = fv.clamp(0.35, 1.65);
                    }
                    (HardwareDisplayKind::KineticFlipdotRta, "flip_velocity") => {
                        self.params[1] = fv.clamp(0.40, 1.80);
                    }
                    (HardwareDisplayKind::KineticFlipdotRta, "gold_anisotropy") => {
                        self.params[2] = fv.clamp(0.15, 1.00);
                    }
                    (HardwareDisplayKind::PhysUltrasonicLevitator, "node_stiffness") => {
                        self.params[0] = fv.clamp(0.25, 1.80);
                    }
                    (HardwareDisplayKind::PhysUltrasonicLevitator, "laser_sheet_gain") => {
                        self.params[1] = fv.clamp(0.35, 1.75);
                    }
                    (HardwareDisplayKind::PhysUltrasonicLevitator, "standing_mist") => {
                        self.params[2] = fv.clamp(0.10, 1.00);
                    }
                    (HardwareDisplayKind::OpticsFiberMagiceye, "fiber_pitch") => {
                        self.params[0] = fv.clamp(0.35, 1.65);
                    }
                    (HardwareDisplayKind::OpticsFiberMagiceye, "phosphor_persistence") => {
                        self.params[1] = fv.clamp(80.0, 900.0);
                    }
                    (HardwareDisplayKind::OpticsFiberMagiceye, "heater_glow") => {
                        self.params[2] = fv.clamp(0.20, 1.50);
                    }
                    _ => {}
                }
            }
        }
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.dsp_bypass = state.dsp_bypass;
    }

    fn sync_ghost_reference(&mut self, ghost: &GhostTonalComparison) {
        self.ghost_ref = *ghost;
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        self.master_volume_norm = fin0(norm).clamp(0.0, 1.0);
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let e = self.mean_energy.clamp(0.0, 1.0);
        match self.kind {
            HardwareDisplayKind::FluidMatrixRta => DiegeticBounceLight {
                pos_radius: [-0.02, 0.02, 0.14, 0.56],
                color_power: [1.00, 0.56, 0.18, 0.10 + 0.62 * e],
            },
            HardwareDisplayKind::KineticFlipdotRta => DiegeticBounceLight {
                pos_radius: [-0.04, 0.01, 0.14, 0.52],
                color_power: [0.92, 0.74, 0.36, 0.04 + 0.38 * e],
            },
            HardwareDisplayKind::PhysUltrasonicLevitator => DiegeticBounceLight {
                pos_radius: [0.0, 0.02, 0.14, 0.58],
                color_power: [0.24, 0.86, 0.96, 0.06 + 0.68 * e],
            },
            HardwareDisplayKind::OpticsFiberMagiceye => DiegeticBounceLight {
                pos_radius: [0.0, 0.02, 0.15, 0.56],
                color_power: [0.22, 0.94, 0.74, 0.06 + 0.66 * e],
            },
            _ => DiegeticBounceLight::default(),
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        match self.kind {
            HardwareDisplayKind::FluidMatrixRta => vec![
                ("surface_tension".into(), self.params[0]),
                ("magnetic_pinch".into(), self.params[1]),
                ("cell_kelvin".into(), self.params[2]),
                ("ghost_active".into(), if self.ghost_ref.mode.is_active() { 1.0 } else { 0.0 }),
            ],
            HardwareDisplayKind::KineticFlipdotRta => vec![
                ("graze_intensity".into(), self.params[0]),
                ("flip_velocity".into(), self.params[1]),
                ("gold_anisotropy".into(), self.params[2]),
                ("ghost_active".into(), if self.ghost_ref.mode.is_active() { 1.0 } else { 0.0 }),
            ],
            HardwareDisplayKind::PhysUltrasonicLevitator => vec![
                ("node_stiffness".into(), self.params[0]),
                ("laser_sheet_gain".into(), self.params[1]),
                ("standing_mist".into(), self.params[2]),
                ("ghost_active".into(), if self.ghost_ref.mode.is_active() { 1.0 } else { 0.0 }),
            ],
            HardwareDisplayKind::OpticsFiberMagiceye => vec![
                ("fiber_pitch".into(), self.params[0]),
                ("phosphor_persistence".into(), self.params[1]),
                ("heater_glow".into(), self.params[2]),
                ("ghost_active".into(), if self.ghost_ref.mode.is_active() { 1.0 } else { 0.0 }),
            ],
            _ => Vec::new(),
        }
    }
}
