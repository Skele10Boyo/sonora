use std::f32::consts::PI;

use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, BiquadFilterType, DspChainState, HardwareDisplayKind,
    PresetParamValue, SoundfieldVenue, ISO_GRAPHIC_10_FREQS_HZ,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::DiegeticBounceLight;

pub const WAVE05_W_1DIN: u32 = 1024;
pub const WAVE05_H_1DIN: u32 = 256;
pub const WAVE05_H_2DIN: u32 = 384;
pub const WAVE05_W_9500ES: u32 = 1536;
pub const WAVE05_H_9500ES: u32 = 512;

const PEAK_HOLD_SEC: f32 = 0.650;
const PEAK_DECAY_PER_SEC: f32 = 0.60;

pub const BANDS_11_ALPINE_3347_HZ: [f32; 11] = [
    31.5, 63.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 12_000.0, 16_000.0,
];

pub const BANDS_15_BIOLITE_HZ: [f32; 15] = [
    25.0, 40.0, 63.0, 100.0, 160.0, 250.0, 400.0, 630.0, 1000.0, 1600.0, 2500.0, 4000.0, 6300.0,
    10_000.0, 16_000.0,
];

pub const BANDS_14_M8800_HZ: [f32; 14] = [
    31.5, 50.0, 80.0, 125.0, 200.0, 315.0, 500.0, 800.0, 1250.0, 2000.0, 3150.0, 5000.0, 8000.0,
    16_000.0,
];

pub const BANDS_32_XAV9500ES_HZ: [f32; 32] = [
    20.0, 25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0, 160.0, 200.0, 250.0, 315.0, 400.0,
    500.0, 630.0, 800.0, 1000.0, 1250.0, 1600.0, 2000.0, 2500.0, 3150.0, 4000.0, 5000.0, 6300.0,
    8000.0, 10_000.0, 12_500.0, 15_000.0, 17_500.0, 20_000.0,
];

pub const EQ7_M8800_HZ: [f32; 7] = [63.0, 160.0, 400.0, 1000.0, 2500.0, 6300.0, 16_000.0];
pub const EQ14_XAV9500ES_HZ: [f32; 14] = BANDS_14_M8800_HZ;

/// 16-byte-aligned uniform buffer shared by all 4 Wave 05 Alpine & Sony car audio compute shaders.
/// Total size: 528 bytes (`33 x vec4<f32>`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct CarWave05VfdUniform {
    pub levels_32: [[f32; 4]; 8],
    pub peaks_32: [[f32; 4]; 8],
    pub eq_curve_32: [[f32; 4]; 8],
    /// Discrete EQ node heights (5-band IMPRINT, 7-band EQ7, or 14-band Mobile ES PEQ).
    pub eq_nodes_16: [[f32; 4]; 4],
    /// `[dbfb_on, dbfb_gain_norm, surround_on, venue_code]`
    pub status_a: [f32; 4],
    /// `[master_volume_norm, dsp_bypass, l_meter, r_meter]`
    pub status_b: [f32; 4],
    /// `[anim_time_sec, beat_phase, transient_env, stereo_width]`
    pub anim: [f32; 4],
    /// `[fl_delay_cm, fr_delay_cm, eq_cursor_norm, mode_flags]`
    pub stage_ta: [f32; 4],
    /// `[phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]`
    pub tuning: [f32; 4],
}

fn pack_32(vals: &[f32; 32]) -> [[f32; 4]; 8] {
    let mut out = [[0.0_f32; 4]; 8];
    for i in 0..8 {
        let base = i * 4;
        out[i] = [
            fin0(vals[base]),
            fin0(vals[base + 1]),
            fin0(vals[base + 2]),
            fin0(vals[base + 3]),
        ];
    }
    out
}

fn pack_16(vals: &[f32; 16]) -> [[f32; 4]; 4] {
    let mut out = [[0.0_f32; 4]; 4];
    for i in 0..4 {
        let base = i * 4;
        out[i] = [
            fin0(vals[base]),
            fin0(vals[base + 1]),
            fin0(vals[base + 2]),
            fin0(vals[base + 3]),
        ];
    }
    out
}

fn venue_to_code(venue: SoundfieldVenue) -> f32 {
    match venue {
        SoundfieldVenue::Bypass => 0.0,
        SoundfieldVenue::Hall1 => 1.0,
        SoundfieldVenue::OperaHouse => 2.0,
        SoundfieldVenue::JazzClub => 3.0,
        SoundfieldVenue::Church => 4.0,
        SoundfieldVenue::Stadium => 5.0,
        SoundfieldVenue::Studio => 6.0,
        SoundfieldVenue::CustomIr => 7.0,
    }
}

fn freq_to_log01(hz: f32) -> f32 {
    ((hz.clamp(20.0, 20_000.0) / 20.0).ln() / (1000.0_f32).ln()).clamp(0.0, 1.0)
}

fn rbj_mag_db(filter_type: BiquadFilterType, fc_hz: f32, gain_db: f32, q: f32, freq_hz: f32) -> f32 {
    if !gain_db.is_finite() || gain_db.abs() < 1.0e-3 {
        return 0.0;
    }
    let sr = 48_000.0_f64;
    let f0 = (fc_hz as f64).clamp(20.0, 20_000.0);
    let f = (freq_hz as f64).clamp(20.0, 22_000.0);
    let q_val = (q as f64).clamp(0.2, 18.0);
    let a = 10.0_f64.powf((gain_db as f64).clamp(-15.0, 15.0) / 40.0);
    let w0 = 2.0 * PI as f64 * f0 / sr;
    let cos_w = w0.cos();
    let sin_w = w0.sin();
    let alpha = sin_w / (2.0 * q_val);

    let (b0, b1, b2, a0, a1, a2) = match filter_type {
        BiquadFilterType::Peaking => (
            1.0 + alpha * a,
            -2.0 * cos_w,
            1.0 - alpha * a,
            1.0 + alpha / a,
            -2.0 * cos_w,
            1.0 - alpha / a,
        ),
        BiquadFilterType::LowShelf => {
            let two_sa = 2.0 * a.sqrt() * alpha;
            (
                a * ((a + 1.0) - (a - 1.0) * cos_w + two_sa),
                2.0 * a * ((a - 1.0) - (a + 1.0) * cos_w),
                a * ((a + 1.0) - (a - 1.0) * cos_w - two_sa),
                (a + 1.0) + (a - 1.0) * cos_w + two_sa,
                -2.0 * ((a - 1.0) + (a + 1.0) * cos_w),
                (a + 1.0) + (a - 1.0) * cos_w - two_sa,
            )
        }
        BiquadFilterType::HighShelf => {
            let two_sa = 2.0 * a.sqrt() * alpha;
            (
                a * ((a + 1.0) + (a - 1.0) * cos_w + two_sa),
                -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w),
                a * ((a + 1.0) + (a - 1.0) * cos_w - two_sa),
                (a + 1.0) - (a - 1.0) * cos_w + two_sa,
                2.0 * ((a - 1.0) - (a + 1.0) * cos_w),
                (a + 1.0) - (a - 1.0) * cos_w - two_sa,
            )
        }
    };

    let w = 2.0 * PI as f64 * f / sr;
    let cw = w.cos();
    let sw = w.sin();
    let c2w = (2.0 * w).cos();
    let s2w = (2.0 * w).sin();

    let num_re = b0 + b1 * cw + b2 * c2w;
    let num_im = -(b1 * sw + b2 * s2w);
    let den_re = a0 + a1 * cw + a2 * c2w;
    let den_im = -(a1 * sw + a2 * s2w);

    let num_sq = num_re * num_re + num_im * num_im;
    let den_sq = (den_re * den_re + den_im * den_im).max(1.0e-18);
    let mag_db = 10.0 * (num_sq / den_sq).max(1.0e-12).log10();
    fin0(mag_db as f32).clamp(-18.0, 18.0)
}

fn eval_channel_eq_db(state: &DspChainState, freq_hz: f32, right_channel: bool) -> f32 {
    let mut db = 0.0_f32;
    let peq = if right_channel {
        &state.parametric_eq_r
    } else {
        &state.parametric_eq_l
    };
    let geq = if right_channel {
        &state.graphic_eq_r_db
    } else {
        &state.graphic_eq_db
    };
    for b in peq {
        db += rbj_mag_db(b.filter_type, b.freq_hz, b.gain_db, b.q, freq_hz);
    }
    let log_f = freq_hz.max(20.0).log2();
    for (i, &g) in geq.iter().enumerate() {
        if g.abs() > 1.0e-3 {
            let fc = ISO_GRAPHIC_10_FREQS_HZ[i];
            let dist = (log_f - fc.log2()).abs();
            db += g * (-dist * dist * 2.3).exp();
        }
    }
    if state.dbfb_enabled && state.dbfb_gain_db > 0.0 {
        db += rbj_mag_db(
            BiquadFilterType::LowShelf,
            75.0,
            state.dbfb_gain_db * 0.65,
            0.85,
            freq_hz,
        );
    }
    fin0(db).clamp(-12.0, 12.0)
}

fn sample_band_energy(
    spec_512: &[f32; 512],
    cqt_84: Option<&[f32; 84]>,
    fc: f32,
    band_idx: usize,
    n_bands: usize,
    transient: f32,
    spread_lo: f32,
    spread_hi: f32,
) -> f32 {
    let f_lo = fc * spread_lo;
    let f_hi = (fc * spread_hi).min(19_800.0);
    let bin_lo = (freq_to_log01(f_lo) * 511.0).floor().clamp(0.0, 511.0) as usize;
    let bin_hi = (freq_to_log01(f_hi) * 511.0)
        .ceil()
        .clamp(bin_lo as f32, 511.0) as usize;
    let mut spec_peak = 0.0_f32;
    let mut spec_sum = 0.0_f32;
    let mut count = 0usize;
    for k in bin_lo..=bin_hi {
        let v = fin0(spec_512[k]);
        spec_peak = spec_peak.max(v);
        spec_sum += v;
        count += 1;
    }
    let spec_avg = spec_sum / count.max(1) as f32;

    let mut cqt_peak = 0.0_f32;
    if let Some(cqt) = cqt_84 {
        if fc < 4200.0 {
            let c_lo = (((f_lo / 32.703_197).max(1.0).log2() * 12.0).floor() as i32).clamp(0, 83)
                as usize;
            let c_hi = (((f_hi / 32.703_197).max(1.0).log2() * 12.0).ceil() as i32)
                .clamp(c_lo as i32, 83) as usize;
            for c in c_lo..=c_hi {
                cqt_peak = cqt_peak.max(fin0(cqt[c]));
            }
        }
    }

    let tilt = 1.0 + (band_idx as f32 / n_bands.max(1) as f32) * 0.44;
    let raw = (spec_peak * 0.64 + spec_avg * 0.36).max(cqt_peak * 0.88) * tilt;
    (raw * 1.24 + 0.045 * fin0(transient)).clamp(0.0, 1.0)
}

/// Shared Wave 05 Alpine 7909J/Biolite & Sony Motion Blade/XAV-9500ES compute pipelines.
pub struct CarVfdWave05Pipelines {
    bgl: wgpu::BindGroupLayout,
    pipe_alpine_7909: wgpu::ComputePipeline,
    pipe_cda9887: wgpu::ComputePipeline,
    pipe_cdx_m8800: wgpu::ComputePipeline,
    pipe_xav9500es: wgpu::ComputePipeline,
}

impl CarVfdWave05Pipelines {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave05_car_vfd_bgl"),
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
            ],
        });

        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let make = |label: &str, src: &str| {
            let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
            let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some(label),
                source: wgpu::ShaderSource::Wgsl(src.into()),
            });
            let info = pollster::block_on(shader.get_compilation_info());
            let err = pollster::block_on(scope.pop());
            if let Some(e) = err {
                for m in &info.messages {
                    eprintln!("[WGSL {label}] {:?} at {:?}: {}", m.message_type, m.location, m.message);
                }
                panic!("WGSL validation failed for {label}: {e}");
            }
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(&layout),
                module: &shader,
                entry_point: Some("main"),
                compilation_options: Default::default(),
                cache: None,
            })
        };

        Self {
            bgl,
            pipe_alpine_7909: make(
                "vfd_car_alpine_7909",
                include_str!("../shaders/vfd_car_alpine_7909.wgsl"),
            ),
            pipe_cda9887: make(
                "oel_car_alpine_cda9887",
                include_str!("../shaders/oel_car_alpine_cda9887.wgsl"),
            ),
            pipe_cdx_m8800: make(
                "vfd_car_sony_cdx_m8800",
                include_str!("../shaders/vfd_car_sony_cdx_m8800.wgsl"),
            ),
            pipe_xav9500es: make(
                "oled_car_sony_xav9500es",
                include_str!("../shaders/oled_car_sony_xav9500es.wgsl"),
            ),
        }
    }

    pub fn create_runtime(
        &self,
        device: &wgpu::Device,
        kind: HardwareDisplayKind,
    ) -> CarVfdWave05Runtime {
        let (width, height, label) = match kind {
            HardwareDisplayKind::VfdCarAlpine7909Stack => {
                (WAVE05_W_1DIN, WAVE05_H_2DIN, "sonora_vfd_car_alpine_7909")
            }
            HardwareDisplayKind::OelCarAlpineCda9887 => {
                (WAVE05_W_1DIN, WAVE05_H_1DIN, "sonora_oel_car_alpine_cda9887")
            }
            HardwareDisplayKind::VfdCarSonyCdxM8800 => {
                (WAVE05_W_1DIN, WAVE05_H_1DIN, "sonora_vfd_car_sony_cdx_m8800")
            }
            _ => (WAVE05_W_9500ES, WAVE05_H_9500ES, "sonora_oled_car_sony_xav9500es"),
        };

        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d {
                width,
                height,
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
            label: Some("sonora_wave05_car_vfd_uniform"),
            size: std::mem::size_of::<CarWave05VfdUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave05_car_vfd_bg"),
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
            ],
        });

        let vram_bytes = (width as u64 * height as u64 * 8)
            + std::mem::size_of::<CarWave05VfdUniform>() as u64;

        CarVfdWave05Runtime {
            kind,
            width,
            height,
            _tex: tex,
            view,
            bg,
            uniform_buf,
            levels: [0.0; 32],
            peaks: [0.0; 32],
            peak_timers: [0.0; 32],
            eq_curve_32: [0.0; 32],
            eq_nodes_16: [0.0; 16],
            dbfb_active: false,
            dbfb_gain_norm: 0.0,
            surround_active: false,
            venue_code: 0.0,
            master_volume_norm: 0.72,
            dsp_bypass: true,
            l_meter: 0.0,
            r_meter: 0.0,
            anim_time_sec: 0.0,
            tuning: match kind {
                HardwareDisplayKind::OelCarAlpineCda9887 => [0.35, 0.55, 0.45],
                _ => [0.38, 0.55, 0.35],
            },
            bounce_energy: 0.0,
            silence_sec: 0.0,
            vram_bytes,
        }
    }

    pub fn resize_runtime(
        &self,
        device: &wgpu::Device,
        rt: &mut CarVfdWave05Runtime,
        width: u32,
        height: u32,
    ) -> i64 {
        let w = width.max(320);
        let h = height.max(200);
        if rt.width == w && rt.height == h {
            return 0;
        }
        let old_bytes = (rt.width as u64) * (rt.height as u64) * 8;
        let (tex, view, new_bytes) =
            crate::displays::controller::create_display_target(device, "sonora_car_vfd_wave05_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_car_vfd_wave05_bg_native"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: rt.uniform_buf.as_entire_binding(),
                },
            ],
        });
        rt._tex = tex;
        rt.view = view;
        rt.bg = bg;
        rt.width = w;
        rt.height = h;
        let delta = new_bytes as i64 - old_bytes as i64;
        rt.vram_bytes = (rt.vram_bytes as i64 + delta).max(0) as u64;
        delta
    }

    pub fn update_and_dispatch(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        rt: &mut CarVfdWave05Runtime,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        rt.update_uniform(queue, snap, dt_sec);
        let pipe = match rt.kind {
            HardwareDisplayKind::VfdCarAlpine7909Stack => &self.pipe_alpine_7909,
            HardwareDisplayKind::OelCarAlpineCda9887 => &self.pipe_cda9887,
            HardwareDisplayKind::VfdCarSonyCdxM8800 => &self.pipe_cdx_m8800,
            _ => &self.pipe_xav9500es,
        };
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave05_car_vfd_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(pipe);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &rt.bg, &[]);
        pass.dispatch_workgroups(rt.width.div_ceil(16), rt.height.div_ceil(16), 1);
    }
}

/// Active-only GPU display target + CPU ballistic/peak-hold state for one Wave 05 car deck.
pub struct CarVfdWave05Runtime {
    pub kind: HardwareDisplayKind,
    pub width: u32,
    pub height: u32,
    _tex: wgpu::Texture,
    pub view: wgpu::TextureView,
    bg: wgpu::BindGroup,
    uniform_buf: wgpu::Buffer,
    levels: [f32; 32],
    peaks: [f32; 32],
    peak_timers: [f32; 32],
    eq_curve_32: [f32; 32],
    eq_nodes_16: [f32; 16],
    pub dbfb_active: bool,
    pub dbfb_gain_norm: f32,
    pub surround_active: bool,
    pub venue_code: f32,
    pub master_volume_norm: f32,
    pub dsp_bypass: bool,
    pub l_meter: f32,
    pub r_meter: f32,
    anim_time_sec: f32,
    pub tuning: [f32; 3],
    pub bounce_energy: f32,
    silence_sec: f32,
    pub vram_bytes: u64,
}

impl CarVfdWave05Runtime {
    fn is_oel(&self) -> bool {
        matches!(
            self.kind,
            HardwareDisplayKind::OelCarAlpineCda9887 | HardwareDisplayKind::OledCarSonyXav9500Es
        )
    }

    pub fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                match id {
                    "phosphor_core" => self.tuning[0] = fin0(v).clamp(0.0, 1.0),
                    "graticule_exc" => self.tuning[1] = fin0(v).clamp(0.0, 1.0),
                    "anode_mesh" | "scan_contrast" => self.tuning[2] = fin0(v).clamp(0.0, 1.0),
                    _ => {}
                }
            }
        }
    }

    pub fn debug_param_summary(&self) -> Vec<(String, f32)> {
        let p3 = if self.is_oel() { "scan_contrast" } else { "anode_mesh" };
        vec![
            ("phosphor_core".into(), self.tuning[0]),
            ("graticule_exc".into(), self.tuning[1]),
            (p3.into(), self.tuning[2]),
        ]
    }

    pub fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let color = match self.kind {
            HardwareDisplayKind::VfdCarAlpine7909Stack => [0.16, 0.94, 0.56],
            HardwareDisplayKind::OelCarAlpineCda9887 => [0.22, 0.84, 1.00],
            HardwareDisplayKind::VfdCarSonyCdxM8800 => [0.96, 0.24, 0.20],
            _ => [0.20, 0.86, 1.00],
        };
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.45],
            color_power: [color[0], color[1], color[2], 0.06 + 0.58 * self.bounce_energy.clamp(0.0, 1.0)],
        }
    }

    fn step_ballistic(&mut self, slot: usize, target_lv: f32, dt: f32) {
        if target_lv >= self.levels[slot] {
            self.levels[slot] = self.levels[slot] * 0.22 + target_lv * 0.78;
        } else {
            let fall = (2.8 * dt).clamp(0.0, 1.0);
            self.levels[slot] =
                (self.levels[slot] + (target_lv - self.levels[slot]) * fall).max(0.0);
        }
        if self.levels[slot] >= self.peaks[slot] {
            self.peaks[slot] = self.levels[slot];
            self.peak_timers[slot] = PEAK_HOLD_SEC;
        } else if self.peak_timers[slot] > 0.0 {
            self.peak_timers[slot] = (self.peak_timers[slot] - dt).max(0.0);
        } else {
            self.peaks[slot] = (self.peaks[slot] - PEAK_DECAY_PER_SEC * dt).max(self.levels[slot]);
        }
    }

    pub fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.dbfb_active = state.dbfb_enabled;
        self.dbfb_gain_norm = (fin0(state.dbfb_gain_db) / 12.0).clamp(0.0, 1.0);
        self.surround_active = state.soundfield.venue != SoundfieldVenue::Bypass;
        self.venue_code = venue_to_code(state.soundfield.venue);
        self.dsp_bypass = state.dsp_bypass;

        for i in 0..32 {
            let frac = i as f32 / 31.0;
            let hz = 20.0 * (1000.0_f32).powf(frac);
            let l_db = eval_channel_eq_db(state, hz, false);
            let r_db = eval_channel_eq_db(state, hz, true);
            self.eq_curve_32[i] = (0.5 * (l_db + r_db) / 12.0).clamp(-1.0, 1.0);
        }

        self.eq_nodes_16 = [0.0; 16];
        match self.kind {
            HardwareDisplayKind::VfdCarAlpine7909Stack => {
                for (i, &hz) in BANDS_11_ALPINE_3347_HZ.iter().enumerate() {
                    self.eq_nodes_16[i] = (eval_channel_eq_db(state, hz, false) / 12.0).clamp(-1.0, 1.0);
                }
            }
            HardwareDisplayKind::OelCarAlpineCda9887 => {
                for i in 0..5 {
                    let b = &state.parametric_eq_l[i];
                    self.eq_nodes_16[i] = (fin0(b.gain_db) / 12.0).clamp(-1.0, 1.0);
                }
            }
            HardwareDisplayKind::VfdCarSonyCdxM8800 => {
                for (i, &hz) in EQ7_M8800_HZ.iter().enumerate() {
                    self.eq_nodes_16[i] = (eval_channel_eq_db(state, hz, false) / 12.0).clamp(-1.0, 1.0);
                }
            }
            _ => {
                for (i, &hz) in EQ14_XAV9500ES_HZ.iter().enumerate() {
                    let l_db = eval_channel_eq_db(state, hz, false);
                    let r_db = eval_channel_eq_db(state, hz, true);
                    self.eq_nodes_16[i] = (0.5 * (l_db + r_db) / 12.0).clamp(-1.0, 1.0);
                }
            }
        }
    }

    pub fn update_uniform(&mut self, queue: &wgpu::Queue, snap: &AudioFrameSnapshot, dt_sec: f32) {
        let dt = dt_sec.clamp(0.0, 0.25);
        if crate::displays::controller::is_snapshot_silent(snap) {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }
        let _t_scale = 1.0 - ((self.silence_sec - 0.08) / 0.18).clamp(0.0, 1.0);
        self.anim_time_sec = (self.anim_time_sec + dt * _t_scale) % 3600.0;
        let tr = fin0(snap.fast_transient);

        let mut rms_l = 0.0_f32;
        let mut rms_r = 0.0_f32;
        for &s in &snap.waveform_512_l {
            rms_l = rms_l.max(fin0(s).abs());
        }
        for &s in &snap.waveform_512_r {
            rms_r = rms_r.max(fin0(s).abs());
        }
        let target_l = (rms_l * 1.15).clamp(0.0, 1.0);
        let target_r = (rms_r * 1.15).clamp(0.0, 1.0);
        self.l_meter = if target_l >= self.l_meter {
            target_l
        } else {
            (self.l_meter - 1.6 * dt).max(target_l)
        };
        self.r_meter = if target_r >= self.r_meter {
            target_r
        } else {
            (self.r_meter - 1.6 * dt).max(target_r)
        };

        let mut corr_sum = 0.0_f32;
        for &c in &snap.phase_corr_8 {
            corr_sum += fin0(c);
        }
        let avg_corr = (corr_sum / 8.0).clamp(-1.0, 1.0);
        let stereo_width = (1.0 - avg_corr * 0.5).clamp(0.25, 1.5);

        match self.kind {
            HardwareDisplayKind::VfdCarAlpine7909Stack => {
                for (i, &fc) in BANDS_11_ALPINE_3347_HZ.iter().enumerate() {
                    let lv = sample_band_energy(
                        &snap.bands_512_mid,
                        Some(&snap.cqt_84),
                        fc,
                        i,
                        11,
                        tr,
                        0.74,
                        1.34,
                    );
                    self.step_ballistic(i, lv, dt);
                }
            }
            HardwareDisplayKind::OelCarAlpineCda9887 => {
                for (i, &fc) in BANDS_15_BIOLITE_HZ.iter().enumerate() {
                    let lv = sample_band_energy(
                        &snap.bands_512_mid,
                        Some(&snap.cqt_84),
                        fc,
                        i,
                        15,
                        tr,
                        0.78,
                        1.28,
                    );
                    self.step_ballistic(i, lv, dt);
                }
            }
            HardwareDisplayKind::VfdCarSonyCdxM8800 => {
                for (i, &fc) in BANDS_14_M8800_HZ.iter().enumerate() {
                    let lv = sample_band_energy(
                        &snap.bands_512_mid,
                        Some(&snap.cqt_84),
                        fc,
                        i,
                        14,
                        tr,
                        0.76,
                        1.30,
                    );
                    self.step_ballistic(i, lv, dt);
                }
            }
            _ => {
                for (i, &fc) in BANDS_32_XAV9500ES_HZ.iter().enumerate() {
                    let lv = sample_band_energy(
                        &snap.bands_512_mid,
                        Some(&snap.cqt_84),
                        fc,
                        i,
                        32,
                        tr,
                        0.88,
                        1.14,
                    );
                    self.step_ballistic(i, lv, dt);
                }
            }
        }

        let mut e_sum = 0.0_f32;
        for &v in &self.levels {
            if v.is_finite() {
                e_sum += v.clamp(0.0, 1.0);
            }
        }
        let n_active = match self.kind {
            HardwareDisplayKind::VfdCarAlpine7909Stack => 11.0,
            HardwareDisplayKind::OelCarAlpineCda9887 => 15.0,
            HardwareDisplayKind::VfdCarSonyCdxM8800 => 14.0,
            _ => 32.0,
        };
        let e_target = (e_sum / n_active).clamp(0.0, 1.0);
        self.bounce_energy = (self.bounce_energy + (e_target - self.bounce_energy) * 0.28).clamp(0.0, 1.0);

        if self.silence_sec > 0.10 {
            let damp = (-dt / 0.040).exp();
            crate::displays::controller::damp_slice_f32(&mut self.levels, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peaks, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_timers, damp);
            self.l_meter *= damp; if self.l_meter < 1.0e-4 { self.l_meter = 0.0; }
            self.r_meter *= damp; if self.r_meter < 1.0e-4 { self.r_meter = 0.0; }
            self.bounce_energy *= damp; if self.bounce_energy < 1.0e-4 { self.bounce_energy = 0.0; }
        }
        let u = CarWave05VfdUniform {
            levels_32: pack_32(&self.levels),
            peaks_32: pack_32(&self.peaks),
            eq_curve_32: pack_32(&self.eq_curve_32),
            eq_nodes_16: pack_16(&self.eq_nodes_16),
            status_a: [
                if self.dbfb_active { 1.0 } else { 0.0 },
                fin0(self.dbfb_gain_norm),
                if self.surround_active { 1.0 } else { 0.0 },
                fin0(self.venue_code),
            ],
            status_b: [
                fin0(self.master_volume_norm).clamp(0.0, 1.0),
                if self.dsp_bypass { 1.0 } else { 0.0 },
                fin0(self.l_meter).clamp(0.0, 1.0),
                fin0(self.r_meter).clamp(0.0, 1.0),
            ],
            anim: [
                fin0(self.anim_time_sec),
                fin0(snap.beat_phase),
                tr.clamp(0.0, 1.0),
                fin0(stereo_width),
            ],
            stage_ta: [132.0, 98.0, 0.5, 0.0],
            tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
    }
}
