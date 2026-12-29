use std::f32::consts::PI;

use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, BiquadFilterType, DspChainState, HardwareDisplayKind,
    PresetParamValue, SoundfieldVenue, ISO_GRAPHIC_10_FREQS_HZ,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::DiegeticBounceLight;

pub const WAVE07_W: u32 = 1024;
pub const WAVE07_H: u32 = 256;

const PEAK_HOLD_KDC_SEC: f32 = 0.650;
const PEAK_HOLD_ECLIPSE_SEC: f32 = 0.600;
const PEAK_HOLD_DEFAULT_SEC: f32 = 0.560;
const PEAK_DECAY_PER_SEC: f32 = 0.44;

/// 16-band spectrum analyzer center frequencies (JVC KD-SHX700 El Kameleon & Eclipse CD8455).
pub const BANDS_16_WAVE07_HZ: [f32; 16] = [
    31.5, 45.0, 63.0, 90.0, 125.0, 180.0, 250.0, 355.0, 500.0, 710.0, 1000.0, 1400.0, 2200.0,
    4000.0, 8000.0, 16_000.0,
];

/// 7-Band iEQ anchor frequencies for JVC KD-SHX700 El Kameleon.
pub const EQ7_KAMELEON_HZ: [f32; 7] = [60.0, 150.0, 400.0, 1000.0, 2400.0, 6000.0, 15_000.0];

/// 12-band FL spectrum analyzer center frequencies for Kenwood eXcelon KDC-X969.
pub const BANDS_12_KDC_HZ: [f32; 12] = [
    40.0, 63.0, 100.0, 160.0, 250.0, 400.0, 630.0, 1000.0, 1800.0, 3500.0, 7500.0, 16_000.0,
];

/// 6-band System Q-EX EQ anchor frequencies for Kenwood eXcelon KDC-X969.
pub const EQ6_KDC_HZ: [f32; 6] = [60.0, 160.0, 400.0, 1000.0, 2500.0, 10_000.0];

/// 30 ISO 1/3-octave RTA center frequencies (25 Hz - 20 kHz) for AudioControl SA-3055.
pub const BANDS_30_ISO_HZ: [f32; 30] = [
    25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0, 160.0, 200.0, 250.0, 315.0, 400.0, 500.0,
    630.0, 800.0, 1000.0, 1250.0, 1600.0, 2000.0, 2500.0, 3150.0, 4000.0, 5000.0, 6300.0, 8000.0,
    10_000.0, 12_500.0, 16_000.0, 20_000.0,
];

/// 16-byte-aligned uniform buffer shared by all 4 Wave 07 car audio compute shaders.
/// Total size: 528 bytes (`33 x vec4<f32>`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct CarWave07VfdUniform {
    pub levels_32: [[f32; 4]; 8],
    pub peaks_32: [[f32; 4]; 8],
    pub eq_curve_32: [[f32; 4]; 8],
    pub eq_nodes_16: [[f32; 4]; 4],
    /// `[dbfb_on, dbfb_gain_norm, surround_on, venue_code]`
    pub status_a: [f32; 4],
    /// `[master_volume_norm, dsp_bypass, l_meter, r_meter]`
    pub status_b: [f32; 4],
    /// `[anim_time_sec, beat_phase, transient_env, stereo_width]`
    pub anim: [f32; 4],
    /// `[g_vec_x, g_vec_y, ta_focus_norm, epicenter_sub_pulse]`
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

fn eval_channel_eq_db(state: &DspChainState, freq_hz: f32, right_channel: bool, narrow_q: bool) -> f32 {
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
        let q = if narrow_q {
            (b.q * 2.2).clamp(0.8, 12.0)
        } else {
            b.q
        };
        db += rbj_mag_db(b.filter_type, b.freq_hz, b.gain_db, q, freq_hz);
    }
    let log_f = freq_hz.max(20.0).log2();
    let spread = if narrow_q { 4.2 } else { 2.3 };
    for (i, &g) in geq.iter().enumerate() {
        if g.abs() > 1.0e-3 {
            let fc = ISO_GRAPHIC_10_FREQS_HZ[i];
            let dist = (log_f - fc.log2()).abs();
            db += g * (-dist * dist * spread).exp();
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

/// Shared Wave 07 car audio competition spectrum compute pipelines
/// (JVC El Kameleon, Kenwood eXcelon KDC-X969, Eclipse CD8455, AudioControl SA-3055 + Epicenter).
pub struct CarVfdWave07Pipelines {
    bgl: wgpu::BindGroupLayout,
    pipe_jvc_kameleon: wgpu::ComputePipeline,
    pipe_kenwood_kdc: wgpu::ComputePipeline,
    pipe_eclipse_dsp: wgpu::ComputePipeline,
    pipe_audiocontrol: wgpu::ComputePipeline,
}

impl CarVfdWave07Pipelines {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave07_car_vfd_bgl"),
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
        let build = |label: &str, wgsl: &str| {
            let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
            let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some(label),
                source: wgpu::ShaderSource::Wgsl(wgsl.into()),
            });
            let info = pollster::block_on(shader.get_compilation_info());
            let err = pollster::block_on(scope.pop());
            if let Some(e) = err {
                for m in &info.messages {
                    eprintln!(
                        "[WGSL {label}] {:?} at {:?}: {}",
                        m.message_type, m.location, m.message
                    );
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
            pipe_jvc_kameleon: build(
                "pict_car_jvc_kameleon",
                include_str!("../shaders/pict_car_jvc_kameleon.wgsl"),
            ),
            pipe_kenwood_kdc: build(
                "fl_car_kenwood_kdc_x969",
                include_str!("../shaders/fl_car_kenwood_kdc_x969.wgsl"),
            ),
            pipe_eclipse_dsp: build(
                "vfd_car_eclipse_cd8455",
                include_str!("../shaders/vfd_car_eclipse_cd8455.wgsl"),
            ),
            pipe_audiocontrol: build(
                "led_car_audiocontrol_eqs",
                include_str!("../shaders/led_car_audiocontrol_eqs.wgsl"),
            ),
        }
    }

    pub fn create_runtime(
        &self,
        device: &wgpu::Device,
        kind: HardwareDisplayKind,
    ) -> CarVfdWave07Runtime {
        let label = match kind {
            HardwareDisplayKind::PictCarJvcKameleon => "sonora_pict_car_jvc_kameleon",
            HardwareDisplayKind::FlCarKenwoodKdcX969 => "sonora_fl_car_kenwood_kdc_x969",
            HardwareDisplayKind::VfdCarEclipseCd8455 => "sonora_vfd_car_eclipse_cd8455",
            _ => "sonora_led_car_audiocontrol_eqs",
        };
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d {
                width: WAVE07_W,
                height: WAVE07_H,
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
            label: Some("sonora_wave07_car_vfd_uniform"),
            size: std::mem::size_of::<CarWave07VfdUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave07_car_vfd_bg"),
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
        let vram_bytes =
            (WAVE07_W * WAVE07_H) as u64 * 8 + std::mem::size_of::<CarWave07VfdUniform>() as u64;

        CarVfdWave07Runtime {
            kind,
            width: WAVE07_W,
            height: WAVE07_H,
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
            l_meter: 0.06,
            r_meter: 0.06,
            g_vec_x: 0.0,
            g_vec_y: 0.0,
            epicenter_sub_pulse: 0.08,
            anim_time_sec: 0.0,
            tuning: match kind {
                HardwareDisplayKind::PictCarJvcKameleon | HardwareDisplayKind::LedCarAudioControlEqs => [0.35, 0.55, 0.45],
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
        rt: &mut CarVfdWave07Runtime,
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
            crate::displays::controller::create_display_target(device, "sonora_car_vfd_wave07_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_car_vfd_wave07_bg_native"),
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
        rt: &mut CarVfdWave07Runtime,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        rt.update_uniform(queue, snap, dt_sec);
        let pipe = match rt.kind {
            HardwareDisplayKind::PictCarJvcKameleon => &self.pipe_jvc_kameleon,
            HardwareDisplayKind::FlCarKenwoodKdcX969 => &self.pipe_kenwood_kdc,
            HardwareDisplayKind::VfdCarEclipseCd8455 => &self.pipe_eclipse_dsp,
            _ => &self.pipe_audiocontrol,
        };
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave07_car_vfd_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(pipe);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &rt.bg, &[]);
        pass.dispatch_workgroups(rt.width.div_ceil(16), rt.height.div_ceil(16), 1);
    }
}

pub struct CarVfdWave07Runtime {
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
    pub g_vec_x: f32,
    pub g_vec_y: f32,
    pub epicenter_sub_pulse: f32,
    anim_time_sec: f32,
    pub tuning: [f32; 3],
    pub bounce_energy: f32,
    silence_sec: f32,
    pub vram_bytes: u64,
}

impl CarVfdWave07Runtime {
    fn is_oel(&self) -> bool {
        matches!(
            self.kind,
            HardwareDisplayKind::PictCarJvcKameleon | HardwareDisplayKind::LedCarAudioControlEqs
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
            HardwareDisplayKind::PictCarJvcKameleon => [0.22, 0.88, 0.98],
            HardwareDisplayKind::FlCarKenwoodKdcX969 => [0.18, 0.92, 0.86],
            HardwareDisplayKind::VfdCarEclipseCd8455 => [0.24, 0.82, 1.00],
            _ => [0.98, 0.42, 0.16],
        };
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.45],
            color_power: [color[0], color[1], color[2], 0.06 + 0.58 * self.bounce_energy.clamp(0.0, 1.0)],
        }
    }
    fn step_ballistic(&mut self, slot: usize, target_lv: f32, dt: f32, hold_sec: f32) {
        if target_lv >= self.levels[slot] {
            self.levels[slot] = self.levels[slot] * 0.22 + target_lv * 0.78;
        } else {
            let fall = (2.8 * dt).clamp(0.0, 1.0);
            self.levels[slot] =
                (self.levels[slot] + (target_lv - self.levels[slot]) * fall).max(0.0);
        }
        if self.levels[slot] >= self.peaks[slot] {
            self.peaks[slot] = self.levels[slot];
            self.peak_timers[slot] = hold_sec;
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

        let narrow_q = self.kind == HardwareDisplayKind::VfdCarEclipseCd8455;
        for i in 0..32 {
            let frac = i as f32 / 31.0;
            let hz = 20.0 * (1000.0_f32).powf(frac);
            let l_db = eval_channel_eq_db(state, hz, false, narrow_q);
            let r_db = eval_channel_eq_db(state, hz, true, narrow_q);
            self.eq_curve_32[i] = (0.5 * (l_db + r_db) / 12.0).clamp(-1.0, 1.0);
        }

        self.eq_nodes_16 = [0.0; 16];
        match self.kind {
            HardwareDisplayKind::PictCarJvcKameleon => {
                for (i, &hz) in EQ7_KAMELEON_HZ.iter().enumerate() {
                    let l_db = eval_channel_eq_db(state, hz, false, false);
                    let r_db = eval_channel_eq_db(state, hz, true, false);
                    self.eq_nodes_16[i] = (0.5 * (l_db + r_db) / 12.0).clamp(-1.0, 1.0);
                }
            }
            HardwareDisplayKind::FlCarKenwoodKdcX969 => {
                for (i, &hz) in EQ6_KDC_HZ.iter().enumerate() {
                    let l_db = eval_channel_eq_db(state, hz, false, false);
                    let r_db = eval_channel_eq_db(state, hz, true, false);
                    self.eq_nodes_16[i] = (0.5 * (l_db + r_db) / 12.0).clamp(-1.0, 1.0);
                }
            }
            HardwareDisplayKind::VfdCarEclipseCd8455 => {
                for (i, &hz) in ISO_GRAPHIC_10_FREQS_HZ.iter().enumerate() {
                    let l_db = eval_channel_eq_db(state, hz, false, true);
                    let r_db = eval_channel_eq_db(state, hz, true, true);
                    self.eq_nodes_16[i] = (0.5 * (l_db + r_db) / 12.0).clamp(-1.0, 1.0);
                }
            }
            _ => {
                for (i, &hz) in ISO_GRAPHIC_10_FREQS_HZ.iter().enumerate() {
                    let l_db = eval_channel_eq_db(state, hz, false, false);
                    let r_db = eval_channel_eq_db(state, hz, true, false);
                    self.eq_nodes_16[i] = (0.5 * (l_db + r_db) / 12.0).clamp(-1.0, 1.0);
                }
            }
        }
    }

    pub fn build_uniform(&mut self, snap: &AudioFrameSnapshot, dt_sec: f32) -> CarWave07VfdUniform {
        let dt = dt_sec.clamp(0.0, 0.25);
        if crate::displays::controller::is_snapshot_silent(snap) {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }
        let _t_scale = 1.0 - ((self.silence_sec - 0.08) / 0.18).clamp(0.0, 1.0);
        self.anim_time_sec = (self.anim_time_sec + dt * _t_scale) % 3600.0;
        let tr = fin0(snap.fast_transient).clamp(0.0, 1.0);
        let perc = fin0(snap.percussive_energy).clamp(0.0, 1.0);

        let mut peak_l = 0.0_f32;
        let mut peak_r = 0.0_f32;
        for &s in &snap.waveform_512_l {
            peak_l = peak_l.max(fin0(s).abs());
        }
        for &s in &snap.waveform_512_r {
            peak_r = peak_r.max(fin0(s).abs());
        }
        let target_l = (peak_l * 1.15).clamp(0.0, 1.0);
        let target_r = (peak_r * 1.15).clamp(0.0, 1.0);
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

        // Stereo Haas lateral pan X & sub-bass impulse Y for G-Analyzer & Time-Align telemetry
        let az_norm = (fin0(snap.haas_azimuth_rad) / 0.78).clamp(-1.0, 1.0);
        let pan_lr = ((self.r_meter - self.l_meter) * 2.2).clamp(-1.0, 1.0);
        let gx_target = (az_norm * 0.55 + pan_lr * 0.45).clamp(-0.95, 0.95);
        let sub_58 = sample_band_energy(
            &snap.bands_512_mid,
            Some(&snap.cqt_84),
            58.0,
            0,
            12,
            tr,
            0.55,
            1.45,
        );
        let gy_target = (sub_58 * 0.68 + tr * 0.42 + perc * 0.25 - 0.18).clamp(-0.85, 0.92);

        let gx_rate = (9.5 * dt).clamp(0.0, 1.0);
        self.g_vec_x = fin0(self.g_vec_x + (gx_target - self.g_vec_x) * gx_rate).clamp(-0.95, 0.95);
        let gy_rate = if gy_target >= self.g_vec_y {
            (18.0 * dt).clamp(0.0, 1.0)
        } else {
            (5.0 * dt).clamp(0.0, 1.0)
        };
        self.g_vec_y = fin0(self.g_vec_y + (gy_target - self.g_vec_y) * gy_rate).clamp(-0.85, 0.92);

        match self.kind {
            HardwareDisplayKind::PictCarJvcKameleon => {
                for (i, &fc) in BANDS_16_WAVE07_HZ.iter().enumerate() {
                    let lv = sample_band_energy(
                        &snap.bands_512_mid,
                        Some(&snap.cqt_84),
                        fc,
                        i,
                        16,
                        tr,
                        0.80,
                        1.25,
                    );
                    self.step_ballistic(i, lv, dt, PEAK_HOLD_DEFAULT_SEC);
                }
            }
            HardwareDisplayKind::FlCarKenwoodKdcX969 => {
                for (i, &fc) in BANDS_12_KDC_HZ.iter().enumerate() {
                    let lv = sample_band_energy(
                        &snap.bands_512_mid,
                        Some(&snap.cqt_84),
                        fc,
                        i,
                        12,
                        tr,
                        0.76,
                        1.30,
                    );
                    self.step_ballistic(i, lv, dt, PEAK_HOLD_KDC_SEC);
                }
            }
            HardwareDisplayKind::VfdCarEclipseCd8455 => {
                for (i, &fc) in BANDS_16_WAVE07_HZ.iter().enumerate() {
                    let lv = sample_band_energy(
                        &snap.bands_512_mid,
                        Some(&snap.cqt_84),
                        fc,
                        i,
                        16,
                        tr,
                        0.82,
                        1.22,
                    );
                    self.step_ballistic(i, lv, dt, PEAK_HOLD_ECLIPSE_SEC);
                }
            }
            _ => {
                for (i, &fc) in BANDS_30_ISO_HZ.iter().enumerate() {
                    let lv = sample_band_energy(
                        &snap.bands_512_mid,
                        Some(&snap.cqt_84),
                        fc,
                        i,
                        30,
                        tr,
                        0.89,
                        1.12,
                    );
                    self.step_ballistic(i, lv, dt, PEAK_HOLD_DEFAULT_SEC);
                }
                let sub_80 = (0.30 * self.levels[0]
                    + 0.32 * self.levels[1]
                    + 0.22 * self.levels[2]
                    + 0.16 * self.levels[4])
                    .max(self.levels[1] * 0.92);
                let restore_gain = 0.72
                    + 0.38 * if self.dbfb_active { 1.0 } else { 0.0 }
                    + 0.30 * fin0(self.dbfb_gain_norm);
                let pulse_target = (sub_80 * restore_gain).clamp(0.0, 1.0);
                if pulse_target >= self.epicenter_sub_pulse {
                    self.epicenter_sub_pulse =
                        (self.epicenter_sub_pulse * 0.25 + pulse_target * 0.75).clamp(0.0, 1.0);
                } else {
                    let fall = (2.4 * dt).clamp(0.0, 1.0);
                    self.epicenter_sub_pulse = (self.epicenter_sub_pulse
                        + (pulse_target - self.epicenter_sub_pulse) * fall)
                        .clamp(0.0, 1.0);
                }
                self.levels[31] = fin0(self.epicenter_sub_pulse);
            }
        }

        let n_active = match self.kind {
            HardwareDisplayKind::FlCarKenwoodKdcX969 => 12.0,
            HardwareDisplayKind::LedCarAudioControlEqs => 30.0,
            _ => 16.0,
        };
        let e_sum: f32 = self.levels.iter().filter(|v| v.is_finite()).map(|v| v.clamp(0.0, 1.0)).sum();
        let e_target = (e_sum / n_active).clamp(0.0, 1.0);
        self.bounce_energy = (self.bounce_energy + (e_target - self.bounce_energy) * 0.28).clamp(0.0, 1.0);

        let ta_focus_norm = (0.5 + 0.35 * self.g_vec_x).clamp(0.1, 0.9);
        if self.silence_sec > 0.10 {
            let damp = (-dt / 0.040).exp();
            crate::displays::controller::damp_slice_f32(&mut self.levels, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peaks, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_timers, damp);
            self.l_meter *= damp; if self.l_meter < 1.0e-4 { self.l_meter = 0.0; }
            self.r_meter *= damp; if self.r_meter < 1.0e-4 { self.r_meter = 0.0; }
            self.g_vec_x *= damp; if self.g_vec_x.abs() < 1.0e-4 { self.g_vec_x = 0.0; }
            self.g_vec_y *= damp; if self.g_vec_y.abs() < 1.0e-4 { self.g_vec_y = 0.0; }
            self.epicenter_sub_pulse *= damp; if self.epicenter_sub_pulse < 1.0e-4 { self.epicenter_sub_pulse = 0.0; }
            self.bounce_energy *= damp; if self.bounce_energy < 1.0e-4 { self.bounce_energy = 0.0; }
        }
        CarWave07VfdUniform {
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
                tr,
                fin0(stereo_width),
            ],
            stage_ta: [
                fin0(self.g_vec_x),
                fin0(self.g_vec_y),
                fin0(ta_focus_norm),
                fin0(self.epicenter_sub_pulse),
            ],
            tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
        }
    }

    pub fn update_uniform(&mut self, queue: &wgpu::Queue, snap: &AudioFrameSnapshot, dt_sec: f32) {
        let u = self.build_uniform(snap, dt_sec);
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio_gpu::HeadlessRenderContext;

    #[test]
    fn wave07_uniform_is_528_bytes() {
        assert_eq!(std::mem::size_of::<CarWave07VfdUniform>(), 528);
    }

    #[test]
    fn wave07_shaders_compile_under_naga_and_scrub_non_finite_inputs() {
        let ctx = HeadlessRenderContext::new_headless()
            .expect("expected headless Vulkan/Lavapipe adapter");
        let group0 = AudioGroup0Resources::new(&ctx.device);
        let pipes = CarVfdWave07Pipelines::new(&ctx.device, &group0);

        let mut bad_snap = AudioFrameSnapshot::default();
        bad_snap.haas_azimuth_rad = f32::NAN;
        bad_snap.fast_transient = f32::INFINITY;
        bad_snap.percussive_energy = f32::NEG_INFINITY;
        bad_snap.beat_phase = f32::NAN;
        bad_snap.bands_512_mid[0] = f32::NAN;
        bad_snap.bands_512_mid[5] = f32::INFINITY;
        bad_snap.phase_corr_8[0] = f32::NAN;

        for kind in [
            HardwareDisplayKind::PictCarJvcKameleon,
            HardwareDisplayKind::FlCarKenwoodKdcX969,
            HardwareDisplayKind::VfdCarEclipseCd8455,
            HardwareDisplayKind::LedCarAudioControlEqs,
        ] {
            let mut rt = pipes.create_runtime(&ctx.device, kind);
            let mut dsp = DspChainState::default();
            dsp.dbfb_enabled = true;
            dsp.dbfb_gain_db = f32::NAN;
            dsp.soundfield = SoundfieldVenue::JazzClub.default_params();
            rt.sync_dsp_state(&dsp);
            let u = rt.build_uniform(&bad_snap, 0.016);
            for v in bytemuck::cast_slice::<CarWave07VfdUniform, f32>(std::slice::from_ref(&u)) {
                assert!(v.is_finite(), "non-finite uniform field on {kind:?}: {v}");
            }
        }
    }
}
