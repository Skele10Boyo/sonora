use bytemuck::{Pod, Zeroable};
use glam::Vec3;
use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
};
use wgpu::util::DeviceExt;

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{
    DiegeticBounceLight, DisplayController, DisplayProvider, BEZEL_SAFE_INSET_PX,
};
use crate::glb_scene::GlbScene;

pub const W11_LUT_W: u32 = 1536;
pub const W11_LUT_H: u32 = 512;
pub const W11_OBSIDIAN_W: u32 = 1536;
pub const W11_OBSIDIAN_H: u32 = 512;
pub const W11_SILK_W: u32 = 1536;
pub const W11_SILK_H: u32 = 512;
pub const W11_DIETER_W: u32 = 1280;
pub const W11_DIETER_H: u32 = 384;
pub const W11_HIFI_W: u32 = 1536;
pub const W11_HIFI_H: u32 = 384;

const MAX_BANDS: usize = 256;
const GLACIER_TROUGH_Y: f32 = 0.012;
const GLACIER_MIN_H: f32 = 0.009;
const GLACIER_MAX_H: f32 = 0.098;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct RtaWave11Uniform {
    pub params_a: [f32; 4],
    pub params_b: [f32; 4],
    pub aux_a: [f32; 4],
    pub aux_b: [f32; 4],
    pub label_a: [u32; 4],
    pub label_b: [u32; 4],
    pub label_c: [u32; 4],
    pub label_d: [u32; 4],
}

fn pack_ascii8(text: &str) -> [u32; 4] {
    let mut b = [b' '; 8];
    for (i, ch) in text.bytes().take(8).enumerate() {
        b[i] = ch;
    }
    [
        (b[0] as u32) | ((b[1] as u32) << 16),
        (b[2] as u32) | ((b[3] as u32) << 16),
        (b[4] as u32) | ((b[5] as u32) << 16),
        (b[6] as u32) | ((b[7] as u32) << 16),
    ]
}

fn sample_log_band(snap: &AudioFrameSnapshot, u01: f32, tilt_db_per_oct: f32, ch: u8) -> f32 {
    let u = u01.clamp(0.0, 1.0);
    let freq_hz = 20.0 * (1000.0_f32).powf(u);
    let oct_from_1k = (freq_hz / 1000.0).log2();
    let tilt_gain = 10.0_f32.powf((tilt_db_per_oct * oct_from_1k) / 20.0);

    let f_pos = u * 127.0;
    let i0 = (f_pos.floor() as usize).min(127);
    let i1 = (i0 + 1).min(127);
    let t = f_pos - i0 as f32;
    let src = match ch {
        1 => &snap.bands_128_l,
        2 => &snap.bands_128_r,
        _ => &snap.bands_128_mid,
    };
    let s128 = fin0(src[i0]) * (1.0 - t) + fin0(src[i1]) * t;

    let cqt_pos = u * 83.0;
    let c0 = (cqt_pos.floor() as usize).min(83);
    let c1 = (c0 + 1).min(83);
    let ct = cqt_pos - c0 as f32;
    let cqt = fin0(snap.cqt_84[c0]) * (1.0 - ct) + fin0(snap.cqt_84[c1]) * ct;

    let raw = match ch {
        1 | 2 => s128 * 0.72 + cqt * 0.34,
        _ => s128 * 0.62 + cqt * 0.48,
    };
    (raw * tilt_gain).clamp(0.0, 1.25)
}

fn note_and_cents_label(freq_hz: f32) -> String {
    let f = freq_hz.clamp(20.0, 20000.0);
    let midi = 69.0 + 12.0 * (f / 440.0).log2();
    let nearest = midi.round();
    let cents = ((midi - nearest) * 100.0).round() as i32;
    let note_idx = ((nearest as i32).rem_euclid(12)) as usize;
    let octave = (nearest as i32 / 12) - 1;
    let name = match note_idx {
        0 => "C",
        1 => "C#",
        2 => "D",
        3 => "D#",
        4 => "E",
        5 => "F",
        6 => "F#",
        7 => "G",
        8 => "G#",
        9 => "A",
        10 => "A#",
        _ => "B",
    };
    format!("{name}{octave}{cents:+03}c")
}

fn format_hz8(freq_hz: f32) -> String {
    let f = freq_hz.clamp(20.0, 20000.0);
    if f >= 1000.0 {
        format!("{:.2}kHz", f / 1000.0)
    } else {
        format!("{f:.0}Hz")
    }
}

fn display_dims(kind: HardwareDisplayKind) -> (u32, u32) {
    match kind {
        HardwareDisplayKind::RtaGlacier64Prism | HardwareDisplayKind::RtaTungsten48Tube => {
            (W11_LUT_W, W11_LUT_H)
        }
        HardwareDisplayKind::RtaObsidianSpline => (W11_OBSIDIAN_W, W11_OBSIDIAN_H),
        HardwareDisplayKind::RtaPrismSilk => (W11_SILK_W, W11_SILK_H),
        HardwareDisplayKind::RtaDieterBraun31 => (W11_DIETER_W, W11_DIETER_H),
        HardwareDisplayKind::RtaClassicHifiVfd24 => (W11_HIFI_W, W11_HIFI_H),
        _ => (256, 64),
    }
}

fn make_compute_pipe(
    device: &wgpu::Device,
    audio_group0: &AudioGroup0Resources,
    bgl1: &wgpu::BindGroupLayout,
    label: &str,
    src: &str,
) -> wgpu::ComputePipeline {
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some(label),
        source: wgpu::ShaderSource::Wgsl(src.into()),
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

/// Modular `DisplayProvider` hosting all 6 Wave 11 bespoke 3D RTA sculpture pipelines.
pub struct RtaWave11Provider {
    bgl: wgpu::BindGroupLayout,
    pipe_glacier: wgpu::ComputePipeline,
    pipe_tungsten: wgpu::ComputePipeline,
    pipe_obsidian: wgpu::ComputePipeline,
    pipe_prism_silk: wgpu::ComputePipeline,
    pipe_dieter: wgpu::ComputePipeline,
    pipe_classic_hifi: wgpu::ComputePipeline,
}

impl RtaWave11Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave11_rta_bgl"),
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

        let pipe_glacier = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "rta_glacier",
            include_str!("../shaders/rta_glacier.wgsl"),
        );
        let pipe_tungsten = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "rta_tungsten",
            include_str!("../shaders/rta_tungsten.wgsl"),
        );
        let pipe_obsidian = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "rta_obsidian",
            include_str!("../shaders/rta_obsidian.wgsl"),
        );
        let pipe_prism_silk = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "rta_prism_silk",
            include_str!("../shaders/rta_prism_silk.wgsl"),
        );
        let pipe_dieter = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "rta_dieter",
            include_str!("../shaders/rta_dieter.wgsl"),
        );
        let pipe_classic_hifi = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "rta_classic_hifi",
            include_str!("../shaders/rta_classic_hifi.wgsl"),
        );

        Self {
            bgl,
            pipe_glacier,
            pipe_tungsten,
            pipe_obsidian,
            pipe_prism_silk,
            pipe_dieter,
            pipe_classic_hifi,
        }
    }

    fn pipeline_for(&self, kind: HardwareDisplayKind) -> wgpu::ComputePipeline {
        match kind {
            HardwareDisplayKind::RtaGlacier64Prism => self.pipe_glacier.clone(),
            HardwareDisplayKind::RtaTungsten48Tube => self.pipe_tungsten.clone(),
            HardwareDisplayKind::RtaObsidianSpline => self.pipe_obsidian.clone(),
            HardwareDisplayKind::RtaPrismSilk => self.pipe_prism_silk.clone(),
            HardwareDisplayKind::RtaDieterBraun31 => self.pipe_dieter.clone(),
            HardwareDisplayKind::RtaClassicHifiVfd24 => self.pipe_classic_hifi.clone(),
            _ => self.pipe_glacier.clone(),
        }
    }
}

impl DisplayProvider for RtaWave11Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind.is_wave11_rta_sculpture()
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        let (w, h) = display_dims(kind);
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_wave11_display_tex"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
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
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wave11_uniform_buf"),
            size: std::mem::size_of::<RtaWave11Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let init_bands = vec![[0.0_f32; 4]; MAX_BANDS];
        let bands_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_wave11_bands_buf"),
            contents: bytemuck::cast_slice(&init_bands),
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave11_bg"),
            layout: &self.bgl,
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
                    resource: bands_buf.as_entire_binding(),
                },
            ],
        });
        let vram_bytes = (w * h) as u64 * 8
            + std::mem::size_of::<RtaWave11Uniform>() as u64
            + (MAX_BANDS * 16) as u64;

        let mut ctrl = RtaWave11Controller {
            kind,
            width: w,
            height: h,
            bgl: self.bgl.clone(),
            pipeline: self.pipeline_for(kind),
            _tex: tex,
            view,
            uniform_buf,
            bands_buf,
            bind_group,
            vram_bytes,
            time_sec: 0.0,
            silence_sec: 0.0,
            master_volume_norm: 0.72,
            hold_toggle: false,
            mode_toggle: false,
            // Tunable parameters (populated with exact per-preset defaults)
            pink_tilt_db: 3.5,
            decay_ms: 240.0,
            peak_hold_ms: 750.0,
            filament_bias: 1.05,
            cooling_tau_ms: 240.0,
            leq_window_sec: 3.0,
            cauchy_dispersion: 1.0,
            silk_damping: 0.76,
            vitrine_bloom: 0.85,
            db_range: 48.0,
            filament_glow: 0.75,
            // Ballistic state
            bands_smooth: vec![0.0; MAX_BANDS],
            bands_aux: vec![0.0; MAX_BANDS],
            bands_peak: vec![0.0; MAX_BANDS],
            bands_extra: vec![0.0; MAX_BANDS],
            peak_timers: vec![0.0; MAX_BANDS],
            master_lr: [0.0; 2],
            master_lr_peak: [0.0; 2],
            master_lr_timer: [0.0; 2],
            gpu_bands: vec![[0.0; 4]; MAX_BANDS],
            glacier_base_scale_y: [0.03; 64],
            glacier_base_cap_y: [0.04; 64],
            last_bounce: DiegeticBounceLight::default(),
            prism_names: (0..64).map(|i| format!("Prism_{i:02}")).collect(),
            cap_names: (0..64).map(|i| format!("Cap_{i:02}")).collect(),
            filament_names: (0..48).map(|i| format!("Filament_{i:02}")).collect(),
        };
        ctrl.init_defaults();
        Box::new(ctrl)
    }
}

/// Active runtime controller driving physics, 3D node articulation, diegetic bounce spill,
/// and GPU `@compute` dispatch for any Wave 11 RTA sculpture preset.
pub struct RtaWave11Controller {
    kind: HardwareDisplayKind,
    width: u32,
    height: u32,
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    _tex: wgpu::Texture,
    view: wgpu::TextureView,
    uniform_buf: wgpu::Buffer,
    bands_buf: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    vram_bytes: u64,
    time_sec: f32,
    silence_sec: f32,
    master_volume_norm: f32,
    hold_toggle: bool,
    mode_toggle: bool,
    pink_tilt_db: f32,
    decay_ms: f32,
    peak_hold_ms: f32,
    filament_bias: f32,
    cooling_tau_ms: f32,
    leq_window_sec: f32,
    cauchy_dispersion: f32,
    silk_damping: f32,
    vitrine_bloom: f32,
    db_range: f32,
    filament_glow: f32,
    bands_smooth: Vec<f32>,
    bands_aux: Vec<f32>,
    bands_peak: Vec<f32>,
    bands_extra: Vec<f32>,
    peak_timers: Vec<f32>,
    master_lr: [f32; 2],
    master_lr_peak: [f32; 2],
    master_lr_timer: [f32; 2],
    gpu_bands: Vec<[f32; 4]>,
    glacier_base_scale_y: [f32; 64],
    glacier_base_cap_y: [f32; 64],
    last_bounce: DiegeticBounceLight,
    prism_names: Vec<String>,
    cap_names: Vec<String>,
    filament_names: Vec<String>,
}

impl RtaWave11Controller {
    fn init_defaults(&mut self) {
        let _ = BEZEL_SAFE_INSET_PX;
        match self.kind {
            HardwareDisplayKind::RtaGlacier64Prism => {
                self.pink_tilt_db = 3.5;
                self.decay_ms = 240.0;
                self.peak_hold_ms = 750.0;
            }
            HardwareDisplayKind::RtaTungsten48Tube => {
                self.filament_bias = 1.05;
                self.cooling_tau_ms = 240.0;
                self.pink_tilt_db = 3.0;
            }
            HardwareDisplayKind::RtaObsidianSpline => {
                self.pink_tilt_db = 3.5;
                self.leq_window_sec = 3.0;
                self.peak_hold_ms = 900.0;
            }
            HardwareDisplayKind::RtaPrismSilk => {
                self.cauchy_dispersion = 1.0;
                self.silk_damping = 0.76;
                self.vitrine_bloom = 0.85;
            }
            HardwareDisplayKind::RtaDieterBraun31 => {
                self.db_range = 48.0;
                self.decay_ms = 280.0;
                self.peak_hold_ms = 700.0;
            }
            HardwareDisplayKind::RtaClassicHifiVfd24 => {
                self.decay_ms = 260.0;
                self.peak_hold_ms = 650.0;
                self.filament_glow = 0.75;
            }
            _ => {}
        }
    }

    fn update_peak_hold(
        level: f32,
        peak: &mut f32,
        timer: &mut f32,
        hold_sec: f32,
        fall_rate: f32,
        dt: f32,
        freeze: bool,
    ) {
        if level >= *peak {
            *peak = level;
            *timer = hold_sec;
        } else if freeze {
            // Keep peak held when HOLD toggle is engaged
        } else if *timer > 0.0 {
            *timer = (*timer - dt).max(0.0);
        } else {
            *peak = (*peak - fall_rate * dt).max(level);
        }
    }

    fn update_glacier(
        &mut self,
        dt: f32,
        snap: &AudioFrameSnapshot,
        scene: Option<&mut GlbScene>,
    ) -> RtaWave11Uniform {
        let tau_d = (self.decay_ms * 0.001).clamp(0.04, 1.2);
        let alpha_atk = 1.0 - (-dt / 0.020).exp();
        let alpha_dec = 1.0 - (-dt / tau_d).exp();
        let hold_sec = (self.peak_hold_ms * 0.001).clamp(0.1, 2.5);
        let gain = 0.72 + 0.56 * self.master_volume_norm;

        let mut lo_e = 0.0_f32;
        let mut mid_e = 0.0_f32;
        let mut hi_e = 0.0_f32;
        for i in 0..64 {
            let u = i as f32 / 63.0;
            let raw = (sample_log_band(snap, u, self.pink_tilt_db, 0) * gain).clamp(0.0, 1.0);
            let s = self.bands_smooth[i];
            let next = if raw > s {
                s + (raw - s) * alpha_atk
            } else {
                s + (raw - s) * alpha_dec
            };
            self.bands_smooth[i] = next.clamp(0.0, 1.0);
            Self::update_peak_hold(
                self.bands_smooth[i],
                &mut self.bands_peak[i],
                &mut self.peak_timers[i],
                hold_sec,
                0.55,
                dt,
                self.hold_toggle,
            );
            self.gpu_bands[i] = [self.bands_smooth[i], self.bands_peak[i], raw, 0.0];
            if i < 16 {
                lo_e += next;
            } else if i < 42 {
                mid_e += next;
            } else {
                hi_e += next;
            }
        }
        lo_e /= 16.0;
        mid_e /= 26.0;
        hi_e /= 22.0;

        if let Some(sc) = scene {
            for i in 0..64 {
                let u = i as f32 / 63.0;
                let lv = self.bands_smooth[i];
                let pk = self.bands_peak[i];
                let prism_h = GLACIER_MIN_H + (GLACIER_MAX_H - GLACIER_MIN_H) * lv.powf(0.86);
                let peak_h = GLACIER_MIN_H + (GLACIER_MAX_H - GLACIER_MIN_H) * pk.powf(0.86);
                let sy = (prism_h / self.glacier_base_scale_y[i].max(0.004)).clamp(0.10, 12.0);
                let _ = sc.stage_node_articulation(
                    &self.prism_names[i],
                    Vec3::ZERO,
                    Vec3::new(1.0, sy, 1.0),
                    [u, lv, 0.0, 0.0],
                );
                let cap_world_y = GLACIER_TROUGH_Y + peak_h + 0.0045;
                let _ = sc.stage_node_articulation(
                    &self.cap_names[i],
                    Vec3::new(0.0, cap_world_y - self.glacier_base_cap_y[i], 0.0),
                    Vec3::ONE,
                    [u, pk, 1.0, 0.0],
                );
            }
        }

        let avg_lum = (0.35 * lo_e + 0.45 * mid_e + 0.20 * hi_e).clamp(0.0, 1.0);
        // Glacial cyan bounce onto wet-slate reflection trough & silver plinth chamfers
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.048, -0.006, 0.16],
            color_power: [
                0.08 + 0.26 * hi_e,
                0.56 + 0.28 * mid_e,
                0.96,
                0.18 + 0.62 * avg_lum,
            ],
        };

        RtaWave11Uniform {
            params_a: [
                self.pink_tilt_db,
                self.decay_ms,
                self.peak_hold_ms,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                if self.mode_toggle { 1.35 } else { 0.85 },
                0.0,
            ],
            ..Default::default()
        }
    }

    fn update_tungsten(
        &mut self,
        dt: f32,
        snap: &AudioFrameSnapshot,
        scene: Option<&mut GlbScene>,
    ) -> RtaWave11Uniform {
        let tau_atk = 0.018_f32; // ~18 ms resistive Joule heating
        let tau_cool = (self.cooling_tau_ms * 0.001).clamp(0.06, 1.2);
        let hold_sec = 0.55_f32;
        let gain = (0.72 + 0.56 * self.master_volume_norm) * self.filament_bias.clamp(0.5, 1.8);

        let mut mean_t = 0.0_f32;
        let mut hot_t = 0.0_f32;
        for i in 0..48 {
            let u = i as f32 / 47.0;
            let raw = (sample_log_band(snap, u, self.pink_tilt_db, 0) * gain).clamp(0.0, 1.0);
            let idle_floor = 0.0_f32;
            let drive = raw.max(idle_floor);
            let mut temp = self.bands_smooth[i].clamp(0.0, 1.0);
            if drive > temp {
                // Fast resistive Joule heating
                let alpha = 1.0 - (-dt / tau_atk).exp();
                temp += (drive - temp) * alpha;
            } else {
                // Asymmetric Stefan-Boltzmann T^4 radiative cooling tail
                let cool_rate = (temp * temp * temp * temp).max(0.04) * (dt / tau_cool) * 3.8;
                temp = (temp - cool_rate).max(drive);
            }
            self.bands_smooth[i] = temp.clamp(0.0, 1.0);
            Self::update_peak_hold(
                self.bands_smooth[i],
                &mut self.bands_peak[i],
                &mut self.peak_timers[i],
                hold_sec,
                0.35,
                dt,
                self.hold_toggle,
            );
            self.gpu_bands[i] = [self.bands_smooth[i], self.bands_peak[i], raw, self.filament_bias];
            mean_t += self.bands_smooth[i];
            hot_t = hot_t.max(self.bands_smooth[i]);
        }
        mean_t /= 48.0;

        if let Some(sc) = scene {
            for i in 0..48 {
                let u = i as f32 / 47.0;
                let t_n = self.bands_smooth[i];
                let _ = sc.stage_node_articulation(
                    &self.filament_names[i],
                    Vec3::ZERO,
                    Vec3::ONE,
                    [u, t_n, 2.0, 0.0],
                );
            }
        }

        // Warm Planckian amber bounce bathing machined brass collars & dark-bronze deck
        let tint_g = 0.24 + 0.34 * hot_t;
        let tint_b = 0.02 + 0.14 * hot_t * hot_t;
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.072, 0.005, 0.18],
            color_power: [1.0, tint_g, tint_b, 0.22 + 0.72 * mean_t],
        };

        RtaWave11Uniform {
            params_a: [
                self.filament_bias,
                self.cooling_tau_ms,
                self.pink_tilt_db,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                mean_t,
                hot_t,
            ],
            ..Default::default()
        }
    }

    fn update_obsidian(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> RtaWave11Uniform {
        let leq_alpha = 1.0 - (-dt / self.leq_window_sec.clamp(0.4, 8.0)).exp();
        let atk = 1.0 - (-dt / 0.022).exp();
        let dec = 1.0 - (-dt / 0.160).exp();
        let hold_sec = (self.peak_hold_ms * 0.001).clamp(0.15, 2.8);
        let gain = 0.74 + 0.52 * self.master_volume_norm;

        let mut dom_idx = 0usize;
        let mut dom_val = 0.0_f32;
        let mut sum_e = 0.0_f32;
        for i in 0..256 {
            let u = i as f32 / 255.0;
            let raw = (sample_log_band(snap, u, self.pink_tilt_db, 0) * gain).clamp(0.0, 1.0);
            let s = self.bands_smooth[i];
            let next = if raw > s {
                s + (raw - s) * atk
            } else {
                s + (raw - s) * dec
            };
            self.bands_smooth[i] = next;
            self.bands_aux[i] += (raw - self.bands_aux[i]) * leq_alpha;
            Self::update_peak_hold(
                next,
                &mut self.bands_peak[i],
                &mut self.peak_timers[i],
                hold_sec,
                0.35,
                dt,
                self.hold_toggle,
            );
            self.gpu_bands[i] = [self.bands_smooth[i], self.bands_aux[i], self.bands_peak[i], raw];
            sum_e += next;
            if next > dom_val {
                dom_val = next;
                dom_idx = i;
            }
        }
        let pk_u = dom_idx as f32 / 255.0;
        let peak_hz = 20.0 * (1000.0_f32).powf(pk_u);
        let peak_db = (dom_val.max(0.001).log10() * 20.0).clamp(-60.0, 0.0);
        let avg_e = sum_e / 256.0;

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.088, 0.014, 0.14],
            color_power: [0.68, 0.78, 0.96, 0.06 + 0.18 * avg_e],
        };

        RtaWave11Uniform {
            params_a: [
                self.pink_tilt_db,
                self.leq_window_sec,
                self.peak_hold_ms,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                pk_u,
                dom_val,
            ],
            aux_a: [peak_hz, fin0(snap.crest_factor_db), avg_e, 0.0],
            label_a: pack_ascii8(&format_hz8(peak_hz)),
            label_b: pack_ascii8(&note_and_cents_label(peak_hz)),
            label_c: pack_ascii8(&format!("{peak_db:+.1}dB")),
            label_d: pack_ascii8(&format!("{:+.1}dB/o", self.pink_tilt_db)),
            ..Default::default()
        }
    }

    fn update_prism_silk(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> RtaWave11Uniform {
        let damp = self.silk_damping.clamp(0.15, 0.96);
        let alpha = (1.0 - damp).clamp(0.04, 0.85) * (dt * 60.0).clamp(0.25, 2.0);
        let a_c = alpha.clamp(0.04, 0.90);
        let gain = 0.72 + 0.56 * self.master_volume_norm;

        let mut avg = 0.0_f32;
        let mut lo_v = 0.0_f32;
        let mut hi_v = 0.0_f32;
        for i in 0..256 {
            let u = i as f32 / 255.0;
            let l_raw = (sample_log_band(snap, u, 2.8, 1) * gain).clamp(0.0, 1.0);
            let r_raw = (sample_log_band(snap, u, 2.8, 2) * gain).clamp(0.0, 1.0);
            let cqt_i = ((u * 83.0).round() as usize).min(83);
            let h_raw = (fin0(snap.cqt_harmonic_84[cqt_i]) * 1.15 * gain).clamp(0.0, 1.0);
            let p_raw = (fin0(snap.cqt_percussive_84[cqt_i]) * 1.25 * gain).clamp(0.0, 1.0);

            if !self.hold_toggle {
                self.bands_smooth[i] += (l_raw - self.bands_smooth[i]) * a_c;
                self.bands_aux[i] += (r_raw - self.bands_aux[i]) * a_c;
                self.bands_peak[i] += (h_raw - self.bands_peak[i]) * (a_c * 0.65);
                self.bands_extra[i] += (p_raw - self.bands_extra[i]) * (a_c * 1.15).min(0.95);
            }
            self.gpu_bands[i] = [
                self.bands_smooth[i],
                self.bands_aux[i],
                self.bands_peak[i],
                self.bands_extra[i],
            ];
            let s = 0.25 * (self.bands_smooth[i] + self.bands_aux[i] + self.bands_peak[i] + self.bands_extra[i]);
            avg += s;
            if i < 64 {
                lo_v += s;
            } else if i > 180 {
                hi_v += s;
            }
        }
        avg /= 256.0;
        lo_v /= 64.0;
        hi_v /= 75.0;

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.068, 0.025, 0.16],
            color_power: [
                0.28 + 0.52 * hi_v,
                0.68 + 0.18 * avg,
                0.56 + 0.36 * lo_v,
                0.14 + 0.36 * avg * self.vitrine_bloom,
            ],
        };

        RtaWave11Uniform {
            params_a: [
                self.cauchy_dispersion,
                self.silk_damping,
                self.vitrine_bloom,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [self.time_sec, if self.hold_toggle { 1.0 } else { 0.0 }, avg, 0.0],
            ..Default::default()
        }
    }

    fn update_dieter(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> RtaWave11Uniform {
        let tau_d = (self.decay_ms * 0.001).clamp(0.05, 1.2);
        let alpha_atk = 1.0 - (-dt / 0.018).exp();
        let alpha_dec = 1.0 - (-dt / tau_d).exp();
        let hold_sec = (self.peak_hold_ms * 0.001).clamp(0.1, 2.5);
        let range_scale = (48.0 / self.db_range.clamp(24.0, 72.0)).clamp(0.65, 1.65);
        let gain = (0.74 + 0.56 * self.master_volume_norm) * range_scale;

        let mut avg = 0.0_f32;
        let mut hot = 0.0_f32;
        for i in 0..31 {
            let u = i as f32 / 30.0;
            let raw = (sample_log_band(snap, u, if self.mode_toggle { 0.0 } else { 2.5 }, 0) * gain).clamp(0.0, 1.0);
            let s = self.bands_smooth[i];
            let next = if raw > s {
                s + (raw - s) * alpha_atk
            } else {
                s + (raw - s) * alpha_dec
            };
            self.bands_smooth[i] = next;
            Self::update_peak_hold(
                next,
                &mut self.bands_peak[i],
                &mut self.peak_timers[i],
                hold_sec,
                0.50,
                dt,
                self.hold_toggle,
            );
            self.gpu_bands[i] = [self.bands_smooth[i], self.bands_peak[i], raw, 0.0];
            avg += next;
            hot = hot.max(next);
        }
        avg /= 31.0;

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.068, 0.020, 0.14],
            color_power: [
                0.10 + 0.55 * (hot - 0.65).max(0.0),
                0.56,
                0.22,
                0.08 + 0.22 * avg,
            ],
        };

        RtaWave11Uniform {
            params_a: [
                self.db_range,
                self.decay_ms,
                self.peak_hold_ms,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [self.time_sec, if self.hold_toggle { 1.0 } else { 0.0 }, 0.0, 0.0],
            label_a: pack_ascii8(&format!("{:.0}dB", self.db_range)),
            label_b: pack_ascii8(&format!("{:.0}ms", self.decay_ms)),
            ..Default::default()
        }
    }

    fn update_classic_hifi(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> RtaWave11Uniform {
        let tau_d = (self.decay_ms * 0.001).clamp(0.05, 1.2);
        let alpha_atk = 1.0 - (-dt / 0.016).exp();
        let alpha_dec = 1.0 - (-dt / tau_d).exp();
        let hold_sec = (self.peak_hold_ms * 0.001).clamp(0.1, 2.5);
        let gain = 0.72 + 0.56 * self.master_volume_norm;

        let mut avg = 0.0_f32;
        let mut l_max = 0.0_f32;
        let mut r_max = 0.0_f32;
        for i in 0..24 {
            let u = i as f32 / 23.0;
            let raw = (sample_log_band(snap, u, 2.5, 0) * gain).clamp(0.0, 1.0);
            l_max = l_max.max(sample_log_band(snap, u, 1.5, 1) * gain);
            r_max = r_max.max(sample_log_band(snap, u, 1.5, 2) * gain);
            let s = self.bands_smooth[i];
            let next = if raw > s {
                s + (raw - s) * alpha_atk
            } else {
                s + (raw - s) * alpha_dec
            };
            self.bands_smooth[i] = next;
            Self::update_peak_hold(
                next,
                &mut self.bands_peak[i],
                &mut self.peak_timers[i],
                hold_sec,
                0.55,
                dt,
                self.hold_toggle,
            );
            self.gpu_bands[i] = [self.bands_smooth[i], self.bands_peak[i], raw, 0.0];
            avg += next;
        }
        avg /= 24.0;

        for (ch, raw) in [(0usize, l_max.clamp(0.0, 1.0)), (1usize, r_max.clamp(0.0, 1.0))] {
            let s = self.master_lr[ch];
            self.master_lr[ch] = if raw > s {
                s + (raw - s) * alpha_atk
            } else {
                s + (raw - s) * alpha_dec
            };
            Self::update_peak_hold(
                self.master_lr[ch],
                &mut self.master_lr_peak[ch],
                &mut self.master_lr_timer[ch],
                hold_sec,
                0.55,
                dt,
                self.hold_toggle,
            );
        }

        // Cyan-turquoise VFD glow onto brushed aluminum chamfer below smoked glass
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.045, 0.068, 0.16],
            color_power: [0.08, 0.88, 0.62, 0.12 + 0.34 * avg],
        };

        RtaWave11Uniform {
            params_a: [
                self.decay_ms,
                self.peak_hold_ms,
                self.filament_glow,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                self.master_lr[0],
                self.master_lr[1],
            ],
            aux_a: [self.master_lr_peak[0], self.master_lr_peak[1], self.master_volume_norm, 0.0],
            label_a: pack_ascii8(&format!("{:.0}ms", self.decay_ms)),
            ..Default::default()
        }
    }
}

impl DisplayController for RtaWave11Controller {
    fn mount(&mut self, _device: &wgpu::Device, _queue: &wgpu::Queue, scene: Option<&mut GlbScene>) {
        if self.kind == HardwareDisplayKind::RtaGlacier64Prism {
            if let Some(sc) = scene {
                for i in 0..64 {
                    if let Some(s) = sc.node_base_scale(&self.prism_names[i]) {
                        self.glacier_base_scale_y[i] = s.y.max(0.004);
                    }
                    if let Some(t) = sc.node_base_translation(&self.cap_names[i]) {
                        self.glacier_base_cap_y[i] = t.y;
                    }
                }
            }
        }
    }

    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        mut scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        let dt = dt_sec.clamp(0.001, 0.1);
        let _t_scale = 1.0 - ((self.silence_sec - 0.08) / 0.18).clamp(0.0, 1.0);
        self.time_sec += dt * _t_scale;
        if crate::displays::controller::is_snapshot_silent(snap) {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }
        if self.silence_sec > 0.10 {
            let damp = (-dt / 0.040).exp();
            crate::displays::controller::damp_slice_f32(&mut self.bands_smooth, damp);
            crate::displays::controller::damp_slice_f32(&mut self.bands_aux, damp);
            crate::displays::controller::damp_slice_f32(&mut self.bands_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.bands_extra, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_timers, damp);
            crate::displays::controller::damp_slice_f32(&mut self.master_lr, damp);
            crate::displays::controller::damp_slice_f32(&mut self.master_lr_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.master_lr_timer, damp);
        }

        let u = match self.kind {
            HardwareDisplayKind::RtaGlacier64Prism => {
                self.update_glacier(dt, snap, scene.as_deref_mut())
            }
            HardwareDisplayKind::RtaTungsten48Tube => {
                self.update_tungsten(dt, snap, scene.as_deref_mut())
            }
            HardwareDisplayKind::RtaObsidianSpline => self.update_obsidian(dt, snap),
            HardwareDisplayKind::RtaPrismSilk => self.update_prism_silk(dt, snap),
            HardwareDisplayKind::RtaDieterBraun31 => self.update_dieter(dt, snap),
            HardwareDisplayKind::RtaClassicHifiVfd24 => self.update_classic_hifi(dt, snap),
            _ => RtaWave11Uniform::default(),
        };

        if let Some(sc) = scene {
            sc.flush_articulated_batches(queue);
        }

        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(&self.bands_buf, 0, bytemuck::cast_slice(&self.gpu_bands));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave11_compute_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bind_group, &[]);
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
            crate::displays::controller::create_display_target(device, "sonora_wave11_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave11_native_bg"),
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
                    resource: self.bands_buf.as_entire_binding(),
                },
            ],
        });
        self._tex = tex;
        self.view = view;
        self.bind_group = bg;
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
                let v = fin0(v);
                match id {
                    "pink_tilt_db" => self.pink_tilt_db = v.clamp(-6.0, 9.0),
                    "prism_decay_ms" | "led_decay_ms" | "vfd_decay_ms" => {
                        self.decay_ms = v.clamp(60.0, 900.0);
                    }
                    "peak_hold_ms" => self.peak_hold_ms = v.clamp(150.0, 2500.0),
                    "filament_bias" => self.filament_bias = v.clamp(0.5, 1.8),
                    "cooling_tau_ms" => self.cooling_tau_ms = v.clamp(80.0, 900.0),
                    "leq_window_sec" => self.leq_window_sec = v.clamp(0.5, 8.0),
                    "cauchy_dispersion" => self.cauchy_dispersion = v.clamp(0.15, 2.0),
                    "silk_damping" => self.silk_damping = v.clamp(0.2, 0.96),
                    "vitrine_bloom" => self.vitrine_bloom = v.clamp(0.25, 1.8),
                    "db_range" => self.db_range = v.clamp(24.0, 72.0),
                    "filament_glow" => self.filament_glow = v.clamp(0.0, 1.6),
                    _ => {}
                }
            }
        }
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.hold_toggle = state.dbfb_enabled;
        self.mode_toggle = state.soundfield.venue != sonora_core::SoundfieldVenue::Bypass;
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        self.master_volume_norm = norm.clamp(0.0, 1.0);
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        self.last_bounce
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        match self.kind {
            HardwareDisplayKind::RtaGlacier64Prism => vec![
                ("pink_tilt_db".into(), self.pink_tilt_db),
                ("prism_decay_ms".into(), self.decay_ms),
                ("peak_hold_ms".into(), self.peak_hold_ms),
            ],
            HardwareDisplayKind::RtaTungsten48Tube => vec![
                ("filament_bias".into(), self.filament_bias),
                ("cooling_tau_ms".into(), self.cooling_tau_ms),
                ("pink_tilt_db".into(), self.pink_tilt_db),
            ],
            HardwareDisplayKind::RtaObsidianSpline => vec![
                ("pink_tilt_db".into(), self.pink_tilt_db),
                ("leq_window_sec".into(), self.leq_window_sec),
                ("peak_hold_ms".into(), self.peak_hold_ms),
            ],
            HardwareDisplayKind::RtaPrismSilk => vec![
                ("cauchy_dispersion".into(), self.cauchy_dispersion),
                ("silk_damping".into(), self.silk_damping),
                ("vitrine_bloom".into(), self.vitrine_bloom),
            ],
            HardwareDisplayKind::RtaDieterBraun31 => vec![
                ("db_range".into(), self.db_range),
                ("led_decay_ms".into(), self.decay_ms),
                ("peak_hold_ms".into(), self.peak_hold_ms),
            ],
            HardwareDisplayKind::RtaClassicHifiVfd24 => vec![
                ("vfd_decay_ms".into(), self.decay_ms),
                ("peak_hold_ms".into(), self.peak_hold_ms),
                ("filament_glow".into(), self.filament_glow),
            ],
            _ => Vec::new(),
        }
    }
}
