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

pub const W21_DISP_W: u32 = 1536;
pub const W21_DISP_H: u32 = 512;

/// `0..32`: `[live, peak, velocity_or_phase, ghost_y]`
/// `32..64`: 4-tap receding Z-strata cascade `[z1, z2, z3, z4]`
/// `64..96`: `[pulse_phase, hold_timer, stereo_lr_diff, transient_burst]`
const MAX_STATE_VEC4: usize = 192;
const SPECTRAL_TILT_DB_PER_OCT: f32 = 1.75;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct Wave21Uniform {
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

fn sample_log_band_lr(snap: &AudioFrameSnapshot, u01: f32) -> (f32, f32) {
    let u = u01.clamp(0.0, 1.0);
    let freq_hz = 20.0 * 1000.0_f32.powf(u);
    let oct_from_1k = (freq_hz / 1000.0).log2();
    let tilt_gain = 10.0_f32.powf((SPECTRAL_TILT_DB_PER_OCT * oct_from_1k) / 20.0);

    let f_pos = u * 127.0;
    let i0 = (f_pos.floor() as usize).min(127);
    let i1 = (i0 + 1).min(127);
    let t = f_pos - i0 as f32;
    let l = (fin0(snap.bands_128_l[i0]) * (1.0 - t) + fin0(snap.bands_128_l[i1]) * t) * tilt_gain;
    let r = (fin0(snap.bands_128_r[i0]) * (1.0 - t) + fin0(snap.bands_128_r[i1]) * t) * tilt_gain;

    let m_pos = u * 63.0;
    let m0 = (m_pos.floor() as usize).min(63);
    let m1 = (m0 + 1).min(63);
    let mt = m_pos - m0 as f32;
    let b64 = (fin0(snap.bands_64_mid[m0]) * (1.0 - mt) + fin0(snap.bands_64_mid[m1]) * mt) * tilt_gain;

    let mid = (0.68 * (0.5 * (l + r)) + 0.32 * b64).clamp(0.0, 1.0);
    let diff = (l - r).clamp(-1.0, 1.0);
    (mid, diff)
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
    let freq_hz = 20.0 * 1000.0_f32.powf(u01.clamp(0.0, 1.0));
    let tilt_gain = 10.0_f32.powf((SPECTRAL_TILT_DB_PER_OCT * (freq_hz / 1000.0).log2()) / 20.0);
    let ref_db = anchor_db + interp_ref_rel_db(&ghost.ref_rel_db_64, u01);
    let ref_lin = ((ref_db + 90.0) / 90.0).clamp(0.0, 1.0) * tilt_gain;
    ref_lin.clamp(0.0, 0.98)
}

/// Modular `DisplayProvider` hosting the 6 Wave 21 Volumetric Voxel-Light & PCB/Flex-Circuit consoles.
pub struct Wave21VoxelPcbProvider {
    bgl: wgpu::BindGroupLayout,
    pipe_void: wgpu::ComputePipeline,
    pipe_shadowbox: wgpu::ComputePipeline,
    pipe_horizon: wgpu::ComputePipeline,
    pipe_crystal: wgpu::ComputePipeline,
    pipe_enig: wgpu::ComputePipeline,
    pipe_kapton: wgpu::ComputePipeline,
}

impl Wave21VoxelPcbProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave21_voxel_pcb_bgl"),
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

        let pipe_void = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "voxel_pulse_void",
            include_str!("../shaders/voxel_pulse_void.wgsl"),
        );
        let pipe_shadowbox = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "voxel_noir_shadowbox",
            include_str!("../shaders/voxel_noir_shadowbox.wgsl"),
        );
        let pipe_horizon = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "voxel_horizon_mirror",
            include_str!("../shaders/voxel_horizon_mirror.wgsl"),
        );
        let pipe_crystal = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "voxel_crystal_strata",
            include_str!("../shaders/voxel_crystal_strata.wgsl"),
        );
        let pipe_enig = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "pcb_enig_bus_rta",
            include_str!("../shaders/pcb_enig_bus_rta.wgsl"),
        );
        let pipe_kapton = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "pcb_kapton_flex_asic",
            include_str!("../shaders/pcb_kapton_flex_asic.wgsl"),
        );

        Self {
            bgl,
            pipe_void,
            pipe_shadowbox,
            pipe_horizon,
            pipe_crystal,
            pipe_enig,
            pipe_kapton,
        }
    }
}

impl DisplayProvider for Wave21VoxelPcbProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind.is_wave21_voxel_pcb()
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        let pipeline = match kind {
            HardwareDisplayKind::VoxelPulseVoid => self.pipe_void.clone(),
            HardwareDisplayKind::VoxelNoirShadowbox => self.pipe_shadowbox.clone(),
            HardwareDisplayKind::VoxelHorizonMirror => self.pipe_horizon.clone(),
            HardwareDisplayKind::VoxelCrystalStrata => self.pipe_crystal.clone(),
            HardwareDisplayKind::PcbEnigBusRta => self.pipe_enig.clone(),
            HardwareDisplayKind::PcbKaptonFlexAsic => self.pipe_kapton.clone(),
            _ => self.pipe_void.clone(),
        };
        Box::new(Wave21VoxelPcbController::new(
            device, &self.bgl, pipeline, kind,
        ))
    }
}

pub struct Wave21VoxelPcbController {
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
    params: [f32; 3],
    live_level: [f32; 32],
    peak_level: [f32; 32],
    velocity: [f32; 32],
    hold_timers: [f32; 32],
    strata_hist: [[f32; 4]; 32],
    pulse_phase: [f32; 32],
    transient_burst: [f32; 32],
    ghost_ref: GhostTonalComparison,
    last_frame_seq: Option<u64>,
    time_sec: f32,
    silence_sec: f32,
    mean_energy: f32,
    master_volume_norm: f32,
    dsp_bypass: bool,
    cpu_state_staging: Vec<[f32; 4]>,
}

impl Wave21VoxelPcbController {
    fn default_params(kind: HardwareDisplayKind) -> [f32; 3] {
        match kind {
            HardwareDisplayKind::VoxelPulseVoid => [1.00, 1.05, 0.95],
            HardwareDisplayKind::VoxelNoirShadowbox => [1.00, 1.00, 0.50],
            HardwareDisplayKind::VoxelHorizonMirror => [1.10, 0.95, 1.00],
            HardwareDisplayKind::VoxelCrystalStrata => [1.00, 1.05, 0.80],
            HardwareDisplayKind::PcbEnigBusRta => [1.10, 1.05, 0.85],
            HardwareDisplayKind::PcbKaptonFlexAsic => [1.05, 1.05, 0.62],
            _ => [1.0, 1.0, 0.8],
        }
    }

    fn active_band_count(&self) -> usize {
        match self.kind {
            HardwareDisplayKind::VoxelPulseVoid => 16,
            HardwareDisplayKind::VoxelNoirShadowbox => 16,
            HardwareDisplayKind::VoxelHorizonMirror => 20,
            HardwareDisplayKind::VoxelCrystalStrata => 24,
            HardwareDisplayKind::PcbEnigBusRta => 32,
            HardwareDisplayKind::PcbKaptonFlexAsic => 24,
            _ => 24,
        }
    }

    pub fn new(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        pipeline: wgpu::ComputePipeline,
        kind: HardwareDisplayKind,
    ) -> Self {
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_wave21_display_rgba16f"),
            size: wgpu::Extent3d {
                width: W21_DISP_W,
                height: W21_DISP_H,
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
        let uniform_size = std::mem::size_of::<Wave21Uniform>() as u64;
        let state_size = (MAX_STATE_VEC4 * std::mem::size_of::<[f32; 4]>()) as u64;

        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wave21_uniform"),
            size: uniform_size,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let state_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wave21_band_state"),
            size: state_size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave21_bg"),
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

        let vram_bytes = (W21_DISP_W as u64 * W21_DISP_H as u64 * 8) + uniform_size + state_size;
        let _ = BEZEL_SAFE_INSET_PX;

        Self {
            width: W21_DISP_W,
            height: W21_DISP_H,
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
            live_level: [0.0; 32],
            peak_level: [0.0; 32],
            velocity: [0.0; 32],
            hold_timers: [0.0; 32],
            strata_hist: [[0.0; 4]; 32],
            pulse_phase: [0.0; 32],
            transient_burst: [0.0; 32],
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
}

impl DisplayController for Wave21VoxelPcbController {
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
            crate::displays::controller::damp_slice_f32(&mut self.velocity, damp);
            crate::displays::controller::damp_slice_f32(&mut self.hold_timers, damp);
            for row in &mut self.strata_hist { crate::displays::controller::damp_slice_f32(row, damp); }
            crate::displays::controller::damp_slice_f32(&mut self.pulse_phase, damp);
            crate::displays::controller::damp_slice_f32(&mut self.transient_burst, damp);
            self.mean_energy *= damp;
            if self.mean_energy < 1.0e-4 { self.mean_energy = 0.0; }
        }

        let n_bands = self.active_band_count();
        let fast_tr = fin0(snap.fast_transient).clamp(0.0, 1.0);
        let downbeat = fin0(snap.downbeat_pulse).clamp(0.0, 1.0);
        let mut e_sum = 0.0_f32;
        let mut bass_sum = 0.0_f32;
        let mut mid_sum = 0.0_f32;
        let mut air_sum = 0.0_f32;
        let mut bal_sum = 0.0_f32;
        let mut peak_global = 0.0_f32;
        let mut bass_cnt = 0usize;
        let mut mid_cnt = 0usize;
        let mut air_cnt = 0usize;

        for i in 0..n_bands {
            let u = (i as f32 + 0.5) / n_bands as f32;
            let (raw, lr_diff) = sample_log_band_lr(snap, u);
            e_sum += raw;
            bal_sum += lr_diff;
            if u < 0.25 {
                bass_sum += raw;
                bass_cnt += 1;
            } else if u < 0.72 {
                mid_sum += raw;
                mid_cnt += 1;
            } else {
                air_sum += raw;
                air_cnt += 1;
            }
            let ghost_y = compute_ghost_target_height(snap, &self.ghost_ref, u);

            if is_jump {
                self.live_level[i] = raw;
                self.peak_level[i] = (raw * (1.0 + 0.14 * fast_tr)).clamp(raw, 1.0);
                self.velocity[i] = 0.0;
                self.hold_timers[i] = 0.42;
                let seed_wave = 0.88 + 0.12 * (i as f32 * 0.75).sin();
                self.strata_hist[i] = [
                    (raw * 0.90 * seed_wave).clamp(0.0, 1.0),
                    (raw * 0.76 * (0.95 + 0.05 * (i as f32).cos())).clamp(0.0, 1.0),
                    (raw * 0.62).clamp(0.0, 1.0),
                    (raw * 0.48).clamp(0.0, 1.0),
                ];
                self.transient_burst[i] = fast_tr * raw;
            } else if !is_frozen {
                let prev = self.live_level[i];
                let atk_k = if raw > prev { 0.52 } else { 0.18 };
                self.live_level[i] = (prev + (raw - prev) * atk_k).clamp(0.0, 1.0);
                self.velocity[i] = ((self.live_level[i] - prev) / dt.max(0.008)).clamp(-5.0, 5.0);

                // Smooth 4-tap receding temporal Z-strata cascade
                let h0 = self.strata_hist[i][0];
                let h1 = self.strata_hist[i][1];
                let h2 = self.strata_hist[i][2];
                let h3 = self.strata_hist[i][3];
                self.strata_hist[i][0] = (h0 + (self.live_level[i] - h0) * (10.0 * dt).clamp(0.08, 0.75)).clamp(0.0, 1.0);
                self.strata_hist[i][1] = (h1 + (h0 - h1) * (6.5 * dt).clamp(0.05, 0.60)).clamp(0.0, 1.0);
                self.strata_hist[i][2] = (h2 + (h1 - h2) * (4.5 * dt).clamp(0.04, 0.50)).clamp(0.0, 1.0);
                self.strata_hist[i][3] = (h3 + (h2 - h3) * (3.2 * dt).clamp(0.03, 0.42)).clamp(0.0, 1.0);

                let hold_mult = match self.kind {
                    HardwareDisplayKind::VoxelNoirShadowbox => self.params[1].clamp(0.20, 1.80),
                    _ => 1.0,
                };
                if self.live_level[i] >= self.peak_level[i] {
                    self.peak_level[i] = self.live_level[i];
                    self.hold_timers[i] = 0.34 + 0.42 * hold_mult;
                } else if self.hold_timers[i] > 0.0 {
                    self.hold_timers[i] = (self.hold_timers[i] - dt).max(0.0);
                } else {
                    let drop = 0.42 / hold_mult.max(0.45);
                    self.peak_level[i] = (self.peak_level[i] - drop * dt).max(self.live_level[i]);
                }

                let surge = (raw - prev).max(0.0) * 2.4 + 0.45 * fast_tr * raw;
                self.transient_burst[i] = (self.transient_burst[i] * (-7.5 * dt).exp() + surge * 0.45).clamp(0.0, 1.0);
                self.pulse_phase[i] = (self.pulse_phase[i] + dt * (1.2 + 2.8 * self.live_level[i])) % 6.283_185_5;
            }
            peak_global = peak_global.max(self.peak_level[i]);

            self.cpu_state_staging[i] = [
                fin0(self.live_level[i]).clamp(0.0, 1.0),
                fin0(self.peak_level[i]).clamp(0.0, 1.0),
                fin0(self.velocity[i]),
                fin0(ghost_y),
            ];
            self.cpu_state_staging[32 + i] = self.strata_hist[i].map(|v| fin0(v).clamp(0.0, 1.0));
            self.cpu_state_staging[64 + i] = [
                fin0(self.pulse_phase[i]),
                fin0(self.hold_timers[i].clamp(0.0, 1.0)),
                fin0(lr_diff),
                fin0(self.transient_burst[i]).clamp(0.0, 1.0),
            ];
        }

        let inv_n = 1.0 / n_bands.max(1) as f32;
        self.mean_energy = (e_sum * inv_n).clamp(0.0, 1.0);
        let bass_e = if bass_cnt > 0 { (bass_sum / bass_cnt as f32).clamp(0.0, 1.0) } else { 0.0 };
        let mid_e = if mid_cnt > 0 { (mid_sum / mid_cnt as f32).clamp(0.0, 1.0) } else { 0.0 };
        let air_e = if air_cnt > 0 { (air_sum / air_cnt as f32).clamp(0.0, 1.0) } else { 0.0 };

        let u = Wave21Uniform {
            params_a: [
                fin0(self.params[0]),
                fin0(self.params[1]),
                fin0(self.params[2]),
                if self.ghost_ref.mode.is_active() { 1.0 } else { 0.0 },
            ],
            params_b: [fin0(self.time_sec), fin0(dt), fast_tr, downbeat],
            aux_a: [self.mean_energy, bass_e, mid_e, air_e],
            aux_b: [fin0(bal_sum * inv_n), fin0(peak_global), 0.0, 0.0],
        };

        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(&self.state_buf, 0, bytemuck::cast_slice(&self.cpu_state_staging));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave21_voxel_pcb_pass"),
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
            crate::displays::controller::create_display_target(device, "sonora_wave21_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave21_native_bg"),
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
                    (HardwareDisplayKind::VoxelPulseVoid, "voxel_density") => {
                        self.params[0] = fv.clamp(0.35, 1.65);
                    }
                    (HardwareDisplayKind::VoxelPulseVoid, "seam_rail_pulse") => {
                        self.params[1] = fv.clamp(0.15, 1.85);
                    }
                    (HardwareDisplayKind::VoxelPulseVoid, "volumetric_halo") => {
                        self.params[2] = fv.clamp(0.20, 1.80);
                    }
                    (HardwareDisplayKind::VoxelNoirShadowbox, "checker_depth") => {
                        self.params[0] = fv.clamp(0.35, 1.65);
                    }
                    (HardwareDisplayKind::VoxelNoirShadowbox, "bracket_hold") => {
                        self.params[1] = fv.clamp(0.20, 1.80);
                    }
                    (HardwareDisplayKind::VoxelNoirShadowbox, "ice_ruby_balance") => {
                        self.params[2] = fv.clamp(0.0, 1.0);
                    }
                    (HardwareDisplayKind::VoxelHorizonMirror, "datum_laser") => {
                        self.params[0] = fv.clamp(0.30, 1.85);
                    }
                    (HardwareDisplayKind::VoxelHorizonMirror, "filament_glint") => {
                        self.params[1] = fv.clamp(0.15, 1.80);
                    }
                    (HardwareDisplayKind::VoxelHorizonMirror, "spectral_span") => {
                        self.params[2] = fv.clamp(0.50, 1.40);
                    }
                    (HardwareDisplayKind::VoxelCrystalStrata, "strata_cascade") => {
                        self.params[0] = fv.clamp(0.35, 1.65);
                    }
                    (HardwareDisplayKind::VoxelCrystalStrata, "threshold_frame") => {
                        self.params[1] = fv.clamp(0.15, 1.80);
                    }
                    (HardwareDisplayKind::VoxelCrystalStrata, "crystal_bevel_tir") => {
                        self.params[2] = fv.clamp(0.0, 1.50);
                    }
                    (HardwareDisplayKind::PcbEnigBusRta, "trace_pulse") => {
                        self.params[0] = fv.clamp(0.15, 1.85);
                    }
                    (HardwareDisplayKind::PcbEnigBusRta, "enig_specular") => {
                        self.params[1] = fv.clamp(0.25, 1.80);
                    }
                    (HardwareDisplayKind::PcbEnigBusRta, "via_halo") => {
                        self.params[2] = fv.clamp(0.10, 1.60);
                    }
                    (HardwareDisplayKind::PcbKaptonFlexAsic, "kapton_scatter") => {
                        self.params[0] = fv.clamp(0.25, 1.85);
                    }
                    (HardwareDisplayKind::PcbKaptonFlexAsic, "copper_contrast") => {
                        self.params[1] = fv.clamp(0.25, 1.85);
                    }
                    (HardwareDisplayKind::PcbKaptonFlexAsic, "ice_gold_split") => {
                        self.params[2] = fv.clamp(0.25, 0.90);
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
            HardwareDisplayKind::VoxelPulseVoid => DiegeticBounceLight {
                pos_radius: [0.0, 0.02, 0.14, 0.62],
                color_power: [1.00, 0.16, 0.10, 0.08 + 0.72 * e],
            },
            HardwareDisplayKind::VoxelNoirShadowbox => DiegeticBounceLight {
                pos_radius: [0.0, 0.02, 0.14, 0.60],
                color_power: [0.92, 0.28, 0.42, 0.07 + 0.66 * e],
            },
            HardwareDisplayKind::VoxelHorizonMirror => DiegeticBounceLight {
                pos_radius: [0.0, 0.02, 0.14, 0.62],
                color_power: [1.00, 0.24, 0.16, 0.08 + 0.70 * e],
            },
            HardwareDisplayKind::VoxelCrystalStrata => DiegeticBounceLight {
                pos_radius: [0.0, 0.02, 0.14, 0.60],
                color_power: [1.00, 0.48, 0.22, 0.08 + 0.68 * e],
            },
            HardwareDisplayKind::PcbEnigBusRta => DiegeticBounceLight {
                pos_radius: [-0.02, 0.02, 0.14, 0.56],
                color_power: [0.32, 0.90, 0.48, 0.07 + 0.64 * e],
            },
            HardwareDisplayKind::PcbKaptonFlexAsic => DiegeticBounceLight {
                pos_radius: [-0.03, 0.02, 0.14, 0.58],
                color_power: [0.98, 0.62, 0.22, 0.08 + 0.68 * e],
            },
            _ => DiegeticBounceLight::default(),
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        let g = if self.ghost_ref.mode.is_active() { 1.0 } else { 0.0 };
        match self.kind {
            HardwareDisplayKind::VoxelPulseVoid => vec![
                ("voxel_density".into(), self.params[0]),
                ("seam_rail_pulse".into(), self.params[1]),
                ("volumetric_halo".into(), self.params[2]),
                ("ghost_active".into(), g),
            ],
            HardwareDisplayKind::VoxelNoirShadowbox => vec![
                ("checker_depth".into(), self.params[0]),
                ("bracket_hold".into(), self.params[1]),
                ("ice_ruby_balance".into(), self.params[2]),
                ("ghost_active".into(), g),
            ],
            HardwareDisplayKind::VoxelHorizonMirror => vec![
                ("datum_laser".into(), self.params[0]),
                ("filament_glint".into(), self.params[1]),
                ("spectral_span".into(), self.params[2]),
                ("ghost_active".into(), g),
            ],
            HardwareDisplayKind::VoxelCrystalStrata => vec![
                ("strata_cascade".into(), self.params[0]),
                ("threshold_frame".into(), self.params[1]),
                ("crystal_bevel_tir".into(), self.params[2]),
                ("ghost_active".into(), g),
            ],
            HardwareDisplayKind::PcbEnigBusRta => vec![
                ("trace_pulse".into(), self.params[0]),
                ("enig_specular".into(), self.params[1]),
                ("via_halo".into(), self.params[2]),
                ("ghost_active".into(), g),
            ],
            HardwareDisplayKind::PcbKaptonFlexAsic => vec![
                ("kapton_scatter".into(), self.params[0]),
                ("copper_contrast".into(), self.params[1]),
                ("ice_gold_split".into(), self.params[2]),
                ("ghost_active".into(), g),
            ],
            _ => Vec::new(),
        }
    }
}
