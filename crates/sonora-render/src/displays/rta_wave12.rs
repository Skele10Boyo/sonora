use bytemuck::{Pod, Zeroable};
use glam::Vec3;
use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue, SoundfieldVenue,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{
    DiegeticBounceLight, DisplayController, DisplayProvider, BEZEL_SAFE_INSET_PX,
};
use crate::glb_scene::GlbScene;

pub const W12_HORIZON_W: u32 = 1536;
pub const W12_HORIZON_H: u32 = 512;
pub const W12_VELVET_W: u32 = 1280;
pub const W12_VELVET_H: u32 = 512;
pub const W12_BLUEPRINT_W: u32 = 1536;
pub const W12_BLUEPRINT_H: u32 = 512;
pub const W12_LIQUID_LUT_W: u32 = 1536;
pub const W12_LIQUID_LUT_H: u32 = 512;
pub const W12_RIDGE_W: u32 = 1280;
pub const W12_RIDGE_H: u32 = 512;

const RIDGE_SLICES: usize = 28;
const RIDGE_BANDS: usize = 128;
const MAX_BUF_VEC4: usize = RIDGE_SLICES * RIDGE_BANDS; // 3584 vec4s covers all 5 presets cleanly
const LIQUID_TROUGH_FLOOR_Y: f32 = 0.012;
const LIQUID_MIN_H: f32 = 0.010;
const LIQUID_MAX_H: f32 = 0.056;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct RtaWave12Uniform {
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

fn sample_log_band(snap: &AudioFrameSnapshot, u01: f32, tilt_db_per_oct: f32) -> (f32, f32) {
    let u = u01.clamp(0.0, 1.0);
    let freq_hz = 20.0 * 1000.0_f32.powf(u);
    let oct_from_1k = (freq_hz / 1000.0).log2();
    let tilt_gain = 10.0_f32.powf((tilt_db_per_oct * oct_from_1k) / 20.0);

    let f_pos = u * 127.0;
    let i0 = (f_pos.floor() as usize).min(127);
    let i1 = (i0 + 1).min(127);
    let t = f_pos - i0 as f32;
    let mid = fin0(snap.bands_128_mid[i0]) * (1.0 - t) + fin0(snap.bands_128_mid[i1]) * t;
    let side = fin0(snap.bands_128_side[i0]) * (1.0 - t) + fin0(snap.bands_128_side[i1]) * t;

    let cqt_pos = u * 83.0;
    let c0 = (cqt_pos.floor() as usize).min(83);
    let c1 = (c0 + 1).min(83);
    let ct = cqt_pos - c0 as f32;
    let cqt = fin0(snap.cqt_84[c0]) * (1.0 - ct) + fin0(snap.cqt_84[c1]) * ct;

    let level = ((mid * 0.62 + cqt * 0.46) * tilt_gain).clamp(0.0, 1.15);
    let side_w = side.clamp(0.0, 1.0);
    (level, side_w)
}

fn sample_hpss_band(snap: &AudioFrameSnapshot, u01: f32) -> (f32, f32) {
    let u = u01.clamp(0.0, 1.0);
    let cqt_pos = u * 83.0;
    let c0 = (cqt_pos.floor() as usize).min(83);
    let c1 = (c0 + 1).min(83);
    let ct = cqt_pos - c0 as f32;
    let harm = fin0(snap.cqt_harmonic_84[c0]) * (1.0 - ct) + fin0(snap.cqt_harmonic_84[c1]) * ct;
    let perc = fin0(snap.cqt_percussive_84[c0]) * (1.0 - ct) + fin0(snap.cqt_percussive_84[c1]) * ct;

    let f_pos = u * 127.0;
    let i0 = (f_pos.floor() as usize).min(127);
    let i1 = (i0 + 1).min(127);
    let t = f_pos - i0 as f32;
    let mid = fin0(snap.bands_128_mid[i0]) * (1.0 - t) + fin0(snap.bands_128_mid[i1]) * t;

    let h_out = (harm * 0.72 + mid * 0.42).clamp(0.0, 1.15);
    let p_out = (perc * 0.85 + mid * 0.20 * fin0(snap.fast_transient)).clamp(0.0, 1.2);
    (h_out, p_out)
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
        HardwareDisplayKind::RtaHorizonLine => (W12_HORIZON_W, W12_HORIZON_H),
        HardwareDisplayKind::RtaVelvetPulse => (W12_VELVET_W, W12_VELVET_H),
        HardwareDisplayKind::RtaBlueprint => (W12_BLUEPRINT_W, W12_BLUEPRINT_H),
        HardwareDisplayKind::RtaLiquidSilk => (W12_LIQUID_LUT_W, W12_LIQUID_LUT_H),
        HardwareDisplayKind::RtaRidgeHorizon => (W12_RIDGE_W, W12_RIDGE_H),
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

/// Modular `DisplayProvider` hosting all 5 Wave 12 optical, liquid-mercury & isometric RTA sculptures.
pub struct RtaWave12Provider {
    bgl: wgpu::BindGroupLayout,
    pipe_horizon_line: wgpu::ComputePipeline,
    pipe_velvet_pulse: wgpu::ComputePipeline,
    pipe_blueprint: wgpu::ComputePipeline,
    pipe_liquid_silk: wgpu::ComputePipeline,
    pipe_ridge_horizon: wgpu::ComputePipeline,
}

impl RtaWave12Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave12_rta_bgl"),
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

        let pipe_horizon_line = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "rta_horizon_line",
            include_str!("../shaders/rta_horizon_line.wgsl"),
        );
        let pipe_velvet_pulse = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "rta_velvet_pulse",
            include_str!("../shaders/rta_velvet_pulse.wgsl"),
        );
        let pipe_blueprint = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "rta_blueprint",
            include_str!("../shaders/rta_blueprint.wgsl"),
        );
        let pipe_liquid_silk = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "rta_liquid_silk",
            include_str!("../shaders/rta_liquid_silk.wgsl"),
        );
        let pipe_ridge_horizon = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "rta_ridge_horizon",
            include_str!("../shaders/rta_ridge_horizon.wgsl"),
        );

        Self {
            bgl,
            pipe_horizon_line,
            pipe_velvet_pulse,
            pipe_blueprint,
            pipe_liquid_silk,
            pipe_ridge_horizon,
        }
    }

    fn pipeline_for(&self, kind: HardwareDisplayKind) -> wgpu::ComputePipeline {
        match kind {
            HardwareDisplayKind::RtaHorizonLine => self.pipe_horizon_line.clone(),
            HardwareDisplayKind::RtaVelvetPulse => self.pipe_velvet_pulse.clone(),
            HardwareDisplayKind::RtaBlueprint => self.pipe_blueprint.clone(),
            HardwareDisplayKind::RtaLiquidSilk => self.pipe_liquid_silk.clone(),
            HardwareDisplayKind::RtaRidgeHorizon => self.pipe_ridge_horizon.clone(),
            _ => self.pipe_horizon_line.clone(),
        }
    }
}

impl DisplayProvider for RtaWave12Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind.is_wave12_rta_sculpture()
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
            label: Some("sonora_wave12_display_tex"),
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
            label: Some("sonora_wave12_uniform"),
            size: std::mem::size_of::<RtaWave12Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bands_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wave12_bands"),
            size: (MAX_BUF_VEC4 * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave12_bg"),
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
            + std::mem::size_of::<RtaWave12Uniform>() as u64
            + (MAX_BUF_VEC4 * 16) as u64;

        let mut ctrl = RtaWave12Controller {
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
            // Horizon Line params
            ripple_damping: 0.55,
            twilight_shift: 0.35,
            horizon_glow: 1.0,
            // Velvet Pulse params
            harmonic_body: 1.0,
            ember_bloom: 1.05,
            needle_decay_ms: 210.0,
            // Blueprint params
            db_per_div: 10.0,
            cursor_slew_ms: 140.0,
            cyan_exposure: 1.05,
            cursor_u: 0.5,
            cursor_lv: 0.35,
            // Liquid Silk params
            mercury_viscosity: 0.52,
            surface_tension: 0.65,
            rim_accent: 0.65,
            // Ridge Horizon params
            slice_speed: 1.25,
            elevation_gain: 1.05,
            depth_perspective: 0.88,
            // State buffers
            bands_smooth: vec![0.0; 256],
            bands_aux: vec![0.0; 256],
            bands_peak: vec![0.0; 256],
            peak_timers: vec![0.0; 256],
            prev_mid: [0.0; 128],
            spark_phase: vec![0.0; 128],
            wave_vel: [0.0; 64],
            wave_height: [0.0; 64],
            rib_base_scale_y: [1.0; 64],
            rib_names: (0..64).map(|i| format!("Rib_{i:02}")).collect(),
            ridge_ring: vec![0.0; RIDGE_SLICES * RIDGE_BANDS],
            ridge_head: 0,
            ridge_accum: 0.0,
            gpu_buf: vec![[0.0; 4]; MAX_BUF_VEC4],
            last_bounce: DiegeticBounceLight::default(),
        };
        ctrl.init_defaults();
        Box::new(ctrl)
    }
}

/// Active runtime controller driving physics, 3D `Cursor_Rule` / `Rib_00..63` articulation,
/// 28-slice ridge ring buffer, `DiegeticBounceLight`, and GPU `@compute` dispatch for Wave 12.
pub struct RtaWave12Controller {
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
    ripple_damping: f32,
    twilight_shift: f32,
    horizon_glow: f32,
    harmonic_body: f32,
    ember_bloom: f32,
    needle_decay_ms: f32,
    db_per_div: f32,
    cursor_slew_ms: f32,
    cyan_exposure: f32,
    cursor_u: f32,
    cursor_lv: f32,
    mercury_viscosity: f32,
    surface_tension: f32,
    rim_accent: f32,
    slice_speed: f32,
    elevation_gain: f32,
    depth_perspective: f32,
    bands_smooth: Vec<f32>,
    bands_aux: Vec<f32>,
    bands_peak: Vec<f32>,
    peak_timers: Vec<f32>,
    prev_mid: [f32; 128],
    spark_phase: Vec<f32>,
    wave_vel: [f32; 64],
    wave_height: [f32; 64],
    rib_base_scale_y: [f32; 64],
    rib_names: Vec<String>,
    ridge_ring: Vec<f32>,
    ridge_head: usize,
    ridge_accum: f32,
    gpu_buf: Vec<[f32; 4]>,
    last_bounce: DiegeticBounceLight,
}

impl RtaWave12Controller {
    fn init_defaults(&mut self) {
        let _ = BEZEL_SAFE_INSET_PX;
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

    fn update_horizon_line(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> RtaWave12Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let alpha_atk = 1.0 - (-dt / 0.022).exp();
        let alpha_dec = 1.0 - (-dt / (0.18 + 0.42 * self.ripple_damping)).exp();

        let mut sub_e = 0.0_f32;
        let mut side_sum = 0.0_f32;
        let mut peak_u = 0.25_f32;
        let mut peak_val = 0.0_f32;
        let mut avg = 0.0_f32;

        for i in 0..256 {
            let u = i as f32 / 255.0;
            let (raw, side_w) = sample_log_band(snap, u, 1.8);
            let target = (raw * gain * 0.84).clamp(0.0, 0.86);
            let s = self.bands_smooth[i];
            let next = if target > s {
                s + (target - s) * alpha_atk
            } else {
                s + (target - s) * alpha_dec
            };
            self.bands_smooth[i] = next;
            self.bands_aux[i] = self.bands_aux[i] * 0.85 + side_w * 0.15;
            Self::update_peak_hold(
                next,
                &mut self.bands_peak[i],
                &mut self.peak_timers[i],
                0.75,
                0.42,
                dt,
                self.hold_toggle,
            );
            if next > peak_val {
                peak_val = next;
                peak_u = u;
            }
            if i < 28 {
                sub_e += next;
            }
            side_sum += self.bands_aux[i];
            avg += next;
            self.gpu_buf[i] = [next, self.bands_peak[i], self.bands_aux[i], target];
        }
        sub_e /= 28.0;
        let side_avg = side_sum / 256.0;
        avg /= 256.0;

        let peak_hz = 20.0 * 1000.0_f32.powf(peak_u);
        let peak_db = 20.0 * peak_val.max(0.001).log10();

        // Warm solar-gold horizon bounce onto obsidian mirror baseplate
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.088, 0.055, 0.18],
            color_power: [1.00, 0.62, 0.22, 0.14 + 0.42 * avg + 0.18 * sub_e],
        };

        RtaWave12Uniform {
            params_a: [
                self.ripple_damping,
                self.twilight_shift,
                self.horizon_glow,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                sub_e,
                side_avg,
            ],
            aux_a: [peak_u, peak_hz, peak_db, avg],
            ..Default::default()
        }
    }

    fn update_velvet_pulse(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> RtaWave12Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let h_atk = 1.0 - (-dt / 0.036).exp();
        let h_dec = 1.0 - (-dt / 0.34).exp();
        let p_atk = 1.0 - (-dt / 0.012).exp();
        let p_dec = 1.0 - (-dt / (self.needle_decay_ms * 0.001).clamp(0.05, 0.7)).exp();

        let mut h_sum = 0.0_f32;
        let mut p_sum = 0.0_f32;
        for i in 0..128 {
            let u = i as f32 / 127.0;
            let (raw_h, raw_p) = sample_hpss_band(snap, u);
            let raw_mid = fin0(snap.bands_128_mid[i]);
            let flux = (raw_mid - self.prev_mid[i]).max(0.0) * 2.6;
            self.prev_mid[i] = raw_mid;
            let th = (raw_h * gain).clamp(0.0, 1.0);
            let tp = ((raw_p + flux) * gain).clamp(0.0, 1.0);
            let sh = self.bands_smooth[i];
            let nh = if th > sh {
                sh + (th - sh) * h_atk
            } else {
                sh + (th - sh) * h_dec
            };
            let sp = self.bands_aux[i];
            let np = if tp > sp {
                sp + (tp - sp) * p_atk
            } else {
                sp + (tp - sp) * p_dec
            };
            self.bands_smooth[i] = nh;
            self.bands_aux[i] = np;
            self.spark_phase[i] = (self.spark_phase[i] + dt * (0.25 + 0.9 * np)).fract();
            Self::update_peak_hold(
                nh,
                &mut self.bands_peak[i],
                &mut self.peak_timers[i],
                0.85,
                0.38,
                dt,
                self.hold_toggle,
            );
            h_sum += nh;
            p_sum += np;
            self.gpu_buf[i] = [nh, np, self.bands_peak[i], self.spark_phase[i]];
        }
        let h_avg = h_sum / 128.0;
        let p_avg = p_sum / 128.0;
        let hpss_ratio = h_avg / (h_avg + p_avg + 0.001);

        // Warm velvet-rose & champagne lounge glow spilling onto brass faceplate & rosewood cheeks
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.015, 0.088, 0.17],
            color_power: [0.95, 0.34, 0.42, 0.14 + 0.36 * h_avg + 0.24 * p_avg],
        };

        RtaWave12Uniform {
            params_a: [
                self.harmonic_body,
                self.ember_bloom,
                self.needle_decay_ms,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                hpss_ratio,
                fin0(snap.fast_transient),
            ],
            ..Default::default()
        }
    }

    fn update_blueprint(
        &mut self,
        dt: f32,
        snap: &AudioFrameSnapshot,
        scene: Option<&mut GlbScene>,
    ) -> RtaWave12Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let alpha_atk = 1.0 - (-dt / 0.025).exp();
        let alpha_dec = 1.0 - (-dt / 0.24).exp();
        let scale_factor = (10.0 / self.db_per_div.clamp(6.0, 20.0)).clamp(0.5, 1.65);

        let mut peak_idx = 0usize;
        let mut peak_val = 0.0_f32;
        let mut avg = 0.0_f32;
        for i in 0..60 {
            let u = i as f32 / 59.0;
            let (raw, _) = sample_log_band(snap, u, 3.0);
            let target = (raw * gain * scale_factor).clamp(0.0, 1.0);
            let s = self.bands_smooth[i];
            let next = if target > s {
                s + (target - s) * alpha_atk
            } else {
                s + (target - s) * alpha_dec
            };
            self.bands_smooth[i] = next;
            Self::update_peak_hold(
                next,
                &mut self.bands_peak[i],
                &mut self.peak_timers[i],
                0.90,
                0.40,
                dt,
                self.hold_toggle,
            );
            if next > peak_val {
                peak_val = next;
                peak_idx = i;
            }
            avg += next;
            self.gpu_buf[i] = [next, self.bands_peak[i], raw, 0.0];
        }
        avg /= 60.0;

        let auto_peak_u = peak_idx as f32 / 59.0;
        let slew_alpha = 1.0 - (-dt / (self.cursor_slew_ms * 0.001).clamp(0.02, 0.6)).exp();
        let manual_u = scene
            .as_deref()
            .and_then(|sc| sc.control_manual_value("Cursor_Rule"));

        if let Some(mu) = manual_u {
            self.cursor_u = mu.clamp(0.0, 1.0);
        } else if avg > 1.0e-4 {
            self.cursor_u += (auto_peak_u - self.cursor_u) * slew_alpha;
        }
        self.cursor_u = self.cursor_u.clamp(0.0, 1.0);

        let cur_bi = ((self.cursor_u * 59.0).round() as usize).min(59);
        self.cursor_lv = self.bands_smooth[cur_bi];

        let offset_x = (self.cursor_u - 0.5) * GlbScene::CURSOR_RULE_TRAVEL_METERS;
        if let Some(sc) = scene {
            if manual_u.is_none() {
                sc.sync_control_normalized("Cursor_Rule", self.cursor_u);
            }
            let _ = sc.stage_node_articulation(
                "Cursor_Rule",
                Vec3::new(offset_x, 0.0, 0.0),
                Vec3::ONE,
                [self.cursor_u, self.cursor_lv, 0.0, 0.0],
            );
        }

        let peak_hz = 20.0 * 1000.0_f32.powf(self.cursor_u);
        let peak_db = (20.0 * self.cursor_lv.max(0.001).log10()).clamp(-60.0, 0.0);
        let lo_avg = (self.bands_smooth[6] + self.bands_smooth[10]) * 0.5;
        let hi_avg = (self.bands_smooth[44] + self.bands_smooth[50]) * 0.5;
        let slope_db_oct = ((hi_avg.max(0.01) / lo_avg.max(0.01)).log10() * 20.0 / 6.0).clamp(-18.0, 18.0);

        // Cool cyanotype drafting-table glow onto satin aluminum bezel & steel T-square
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.036, 0.082, 0.19],
            color_power: [0.24, 0.58, 1.00, 0.16 + 0.30 * avg + 0.10 * self.cyan_exposure],
        };

        RtaWave12Uniform {
            params_a: [
                self.db_per_div,
                self.cursor_slew_ms,
                self.cyan_exposure,
                if manual_u.is_some() { 0.0 } else { 1.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                self.cursor_u,
                self.cursor_lv,
            ],
            aux_a: [peak_hz, peak_db, slope_db_oct, peak_hz],
            aux_b: [self.cursor_u, self.cursor_lv, 0.0, 0.0],
            label_a: pack_ascii8(&format_hz8(peak_hz)),
            label_b: pack_ascii8(&format!("{peak_db:+.1}dB")),
            label_c: pack_ascii8(&format!("{:.0}dB/DIV", self.db_per_div)),
            label_d: pack_ascii8(&format!("{slope_db_oct:+.1}dB/O")),
        }
    }

    fn update_liquid_silk(
        &mut self,
        dt: f32,
        snap: &AudioFrameSnapshot,
        scene: Option<&mut GlbScene>,
    ) -> RtaWave12Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let damping = (0.72 + 0.24 * self.mercury_viscosity).clamp(0.70, 0.96);
        let tension = (self.surface_tension * 22.0).clamp(2.0, 32.0);
        let spring_k = 28.0;

        let mut target_buf = [0.0_f32; 64];
        for (i, slot) in target_buf.iter_mut().enumerate() {
            let u = i as f32 / 63.0;
            let (raw, _) = sample_log_band(snap, u, 1.6);
            *slot = (raw * gain).clamp(0.0, 1.0);
        }

        // Shallow-water coupled meniscus solver (viscous damping + neighbor tension Laplacian)
        let mut avg = 0.0_f32;
        let mut peak_e = 0.0_f32;
        for i in 0usize..64 {
            let prev = self.wave_height[i.saturating_sub(1)];
            let next = self.wave_height[(i + 1).min(63)];
            let lap = (prev + next - 2.0 * self.wave_height[i]) * tension;
            let force = (target_buf[i] - self.wave_height[i]) * spring_k + lap;
            let vel = (self.wave_vel[i] + force * dt) * damping.powf(dt * 60.0);
            self.wave_vel[i] = vel.clamp(-8.0, 8.0);
            if !self.hold_toggle {
                self.wave_height[i] = (self.wave_height[i] + vel * dt).clamp(0.0, 1.0);
            }
            avg += self.wave_height[i];
            peak_e = peak_e.max(self.wave_height[i]);
        }
        avg /= 64.0;
        if self.silence_sec > 0.10 {
            let damp = (-dt / 0.040).exp();
            crate::displays::controller::damp_slice_f32(&mut self.wave_height, damp);
            crate::displays::controller::damp_slice_f32(&mut self.wave_vel, damp);
            avg = self.wave_height.iter().sum::<f32>() / 64.0;
            peak_e = self.wave_height.iter().copied().fold(0.0_f32, f32::max);
        }

        for i in 0usize..64 {
            let h_l = self.wave_height[i.saturating_sub(1)];
            let h_r = self.wave_height[(i + 1).min(63)];
            let slope = ((h_r - h_l) * 18.0).clamp(-2.5, 2.5);
            self.gpu_buf[i] = [self.wave_height[i], slope, self.wave_vel[i], target_buf[i]];
        }

        if let Some(sc) = scene {
            for i in 0..64 {
                let u = i as f32 / 63.0;
                let lv = self.wave_height[i];
                let slope = self.gpu_buf[i][1];
                let h_m = LIQUID_MIN_H + (LIQUID_MAX_H - LIQUID_MIN_H) * lv.powf(0.88);
                let sy = (h_m / self.rib_base_scale_y[i].max(0.004)).clamp(0.10, 8.0);
                let _ = sc.stage_node_articulation(
                    &self.rib_names[i],
                    Vec3::new(0.0, LIQUID_TROUGH_FLOOR_Y - LIQUID_TROUGH_FLOOR_Y, 0.0),
                    Vec3::new(1.0, sy, 1.0),
                    [u, lv, lv.powf(1.6), slope],
                );
            }
        }

        // Cool specular silver-cyan studio bounce onto stainless basin inner chamfers
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.052, 0.035, 0.17],
            color_power: [0.76, 0.88, 1.00, 0.14 + 0.36 * avg + 0.12 * peak_e],
        };

        RtaWave12Uniform {
            params_a: [
                self.mercury_viscosity,
                self.surface_tension,
                self.rim_accent,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                avg,
                peak_e,
            ],
            ..Default::default()
        }
    }

    fn update_ridge_horizon(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> RtaWave12Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let alpha = 1.0 - (-dt / 0.028).exp();
        let mut avg = 0.0_f32;
        for b in 0..RIDGE_BANDS {
            let u = b as f32 / (RIDGE_BANDS - 1) as f32;
            let (raw, _) = sample_log_band(snap, u, 3.0);
            let target = (raw * gain).clamp(0.0, 1.0);
            self.bands_smooth[b] += (target - self.bands_smooth[b]) * alpha;
            avg += self.bands_smooth[b];
        }
        avg /= RIDGE_BANDS as f32;

        let ridge_silent = crate::displays::controller::is_snapshot_silent(snap) && avg < 1.0e-4;
        if !self.hold_toggle && !ridge_silent {
            // Advance ring buffer smoothly at slice_speed (~1 slice every 32 ms at 1.25x)
            let interval = (0.040 / self.slice_speed.clamp(0.25, 3.0)).clamp(0.012, 0.18);
            self.ridge_accum += dt;
            if self.ridge_accum >= interval {
                self.ridge_accum %= interval;
                self.ridge_head = (self.ridge_head + RIDGE_SLICES - 1) % RIDGE_SLICES;
            }
            let head_base = self.ridge_head * RIDGE_BANDS;
            for b in 0..RIDGE_BANDS {
                self.ridge_ring[head_base + b] = self.bands_smooth[b];
            }
        }
        let slice_phase = if ridge_silent {
            0.0
        } else {
            (self.ridge_accum * self.slice_speed / 0.040).clamp(0.0, 0.99)
        };

        // Pack ordered front-to-back [s=0 newest .. s=27 oldest]
        for s in 0..RIDGE_SLICES {
            let ring_idx = (self.ridge_head + s) % RIDGE_SLICES;
            let r_base = ring_idx * RIDGE_BANDS;
            let g_base = s * RIDGE_BANDS;
            for b in 0..RIDGE_BANDS {
                self.gpu_buf[g_base + b] = [self.ridge_ring[r_base + b], 0.0, 0.0, 0.0];
            }
        }

        // Warm copper-cyan bounce onto inner angled copper shadowbox bevels
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.020, 0.068, 0.16],
            color_power: [0.95, 0.56, 0.34, 0.14 + 0.38 * avg],
        };

        RtaWave12Uniform {
            params_a: [
                self.slice_speed,
                self.elevation_gain,
                self.depth_perspective,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                slice_phase,
                avg,
            ],
            ..Default::default()
        }
    }
}

impl DisplayController for RtaWave12Controller {
    fn mount(&mut self, _device: &wgpu::Device, _queue: &wgpu::Queue, scene: Option<&mut GlbScene>) {
        if self.kind == HardwareDisplayKind::RtaLiquidSilk {
            if let Some(sc) = scene {
                for i in 0..64 {
                    if let Some(s) = sc.node_base_scale(&self.rib_names[i]) {
                        self.rib_base_scale_y[i] = s.y.max(0.004);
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
            crate::displays::controller::damp_slice_f32(&mut self.peak_timers, damp);
            crate::displays::controller::damp_slice_f32(&mut self.prev_mid, damp);
            crate::displays::controller::damp_slice_f32(&mut self.wave_vel, damp);
            crate::displays::controller::damp_slice_f32(&mut self.wave_height, damp);
            crate::displays::controller::damp_slice_f32(&mut self.ridge_ring, damp);
            self.cursor_lv *= damp;
            if self.cursor_lv < 1.0e-4 { self.cursor_lv = 0.0; }
        }

        let u = match self.kind {
            HardwareDisplayKind::RtaHorizonLine => self.update_horizon_line(dt, snap),
            HardwareDisplayKind::RtaVelvetPulse => self.update_velvet_pulse(dt, snap),
            HardwareDisplayKind::RtaBlueprint => {
                self.update_blueprint(dt, snap, scene.as_deref_mut())
            }
            HardwareDisplayKind::RtaLiquidSilk => {
                self.update_liquid_silk(dt, snap, scene.as_deref_mut())
            }
            HardwareDisplayKind::RtaRidgeHorizon => self.update_ridge_horizon(dt, snap),
            _ => RtaWave12Uniform::default(),
        };

        if let Some(sc) = scene {
            sc.flush_articulated_batches(queue);
        }

        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(&self.bands_buf, 0, bytemuck::cast_slice(&self.gpu_buf));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave12_compute_pass"),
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
            crate::displays::controller::create_display_target(device, "sonora_wave12_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave12_native_bg"),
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
                    "ripple_damping" => self.ripple_damping = v.clamp(0.15, 1.0),
                    "twilight_shift" => self.twilight_shift = v.clamp(0.0, 1.0),
                    "horizon_glow" => self.horizon_glow = v.clamp(0.25, 2.0),
                    "harmonic_body" => self.harmonic_body = v.clamp(0.35, 1.6),
                    "ember_bloom" => self.ember_bloom = v.clamp(0.25, 2.0),
                    "needle_decay_ms" => self.needle_decay_ms = v.clamp(60.0, 600.0),
                    "db_per_div" => self.db_per_div = v.clamp(6.0, 20.0),
                    "cursor_slew_ms" => self.cursor_slew_ms = v.clamp(40.0, 500.0),
                    "cyan_exposure" => self.cyan_exposure = v.clamp(0.45, 1.8),
                    "mercury_viscosity" => self.mercury_viscosity = v.clamp(0.15, 0.95),
                    "surface_tension" => self.surface_tension = v.clamp(0.10, 1.20),
                    "rim_accent" => self.rim_accent = v.clamp(0.0, 1.5),
                    "slice_speed" => self.slice_speed = v.clamp(0.25, 3.0),
                    "elevation_gain" => self.elevation_gain = v.clamp(0.35, 1.8),
                    "depth_perspective" => self.depth_perspective = v.clamp(0.35, 1.4),
                    _ => {}
                }
            }
        }
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.hold_toggle = state.dbfb_enabled;
        self.mode_toggle = state.soundfield.venue != SoundfieldVenue::Bypass;
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        self.master_volume_norm = norm.clamp(0.0, 1.0);
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        self.last_bounce
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        match self.kind {
            HardwareDisplayKind::RtaHorizonLine => vec![
                ("ripple_damping".into(), self.ripple_damping),
                ("twilight_shift".into(), self.twilight_shift),
                ("horizon_glow".into(), self.horizon_glow),
            ],
            HardwareDisplayKind::RtaVelvetPulse => vec![
                ("harmonic_body".into(), self.harmonic_body),
                ("ember_bloom".into(), self.ember_bloom),
                ("needle_decay_ms".into(), self.needle_decay_ms),
            ],
            HardwareDisplayKind::RtaBlueprint => vec![
                ("db_per_div".into(), self.db_per_div),
                ("cursor_slew_ms".into(), self.cursor_slew_ms),
                ("cyan_exposure".into(), self.cyan_exposure),
            ],
            HardwareDisplayKind::RtaLiquidSilk => vec![
                ("mercury_viscosity".into(), self.mercury_viscosity),
                ("surface_tension".into(), self.surface_tension),
                ("rim_accent".into(), self.rim_accent),
            ],
            HardwareDisplayKind::RtaRidgeHorizon => vec![
                ("slice_speed".into(), self.slice_speed),
                ("elevation_gain".into(), self.elevation_gain),
                ("depth_perspective".into(), self.depth_perspective),
            ],
            _ => Vec::new(),
        }
    }
}
