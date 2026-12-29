use std::f32::consts::PI;

use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, BiquadFilterType, DspChainState, HardwareDisplayKind,
    PresetParamValue, SoundfieldVenue, ISO_GRAPHIC_10_FREQS_HZ, SEQ_7_BANDS_HZ,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::DiegeticBounceLight;

pub const WAVE02_W_WIDE: u32 = 1280;
pub const WAVE02_H_STD: u32 = 256;
pub const WAVE02_W_STD: u32 = 1024;
pub const WAVE02_H_MHC: u32 = 384;

const PEAK_HOLD_SEC: f32 = 0.650;
const PEAK_DECAY_PER_SEC: f32 = 0.62;

pub const BANDS_10_HZ: [f32; 10] = [
    31.5, 63.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];
pub const BANDS_15_MHC_HZ: [f32; 15] = [
    31.5, 50.0, 80.0, 125.0, 200.0, 315.0, 500.0, 800.0, 1250.0, 2000.0, 3150.0, 5000.0, 8000.0,
    12500.0, 16000.0,
];
pub const BANDS_24_GE90_HZ: [f32; 24] = [
    31.5, 40.0, 53.0, 70.0, 92.0, 120.0, 160.0, 210.0, 275.0, 360.0, 475.0, 625.0, 825.0, 1090.0,
    1430.0, 1890.0, 2490.0, 3280.0, 4320.0, 5700.0, 7510.0, 9900.0, 12800.0, 16000.0,
];

/// 16-byte-aligned uniform buffer shared by all 5 Wave 02 multi-band VFD compute shaders.
/// Total size: 464 bytes (`29 x vec4<f32>`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct SonyWave02VfdUniform {
    pub levels_24: [[f32; 4]; 6],
    pub peaks_24: [[f32; 4]; 6],
    pub eq_markers_24: [[f32; 4]; 6],
    pub eq_curve_32: [[f32; 4]; 8],
    /// `[dbfb_active, dbfb_gain_norm, surround_active, venue_code]`
    pub status_a: [f32; 4],
    /// `[master_volume_norm, dsp_bypass, l_peak_meter, r_peak_meter]`
    pub status_b: [f32; 4],
    /// `[phosphor_core, graticule_exc, anode_mesh, 0.0]`
    pub tuning: [f32; 4],
}

fn pack_24(vals: &[f32; 24]) -> [[f32; 4]; 6] {
    let mut out = [[0.0_f32; 4]; 6];
    for i in 0..6 {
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
        db += rbj_mag_db(BiquadFilterType::LowShelf, 75.0, state.dbfb_gain_db * 0.65, 0.85, freq_hz);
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
    let f_hi = (fc * spread_hi).min(19_500.0);
    let bin_lo = (freq_to_log01(f_lo) * 511.0).floor().clamp(0.0, 511.0) as usize;
    let bin_hi = (freq_to_log01(f_hi) * 511.0).ceil().clamp(bin_lo as f32, 511.0) as usize;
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
            let c_lo = (((f_lo / 32.703_197).max(1.0).log2() * 12.0).floor() as i32)
                .clamp(0, 83) as usize;
            let c_hi = (((f_hi / 32.703_197).max(1.0).log2() * 12.0).ceil() as i32)
                .clamp(c_lo as i32, 83) as usize;
            for c in c_lo..=c_hi {
                cqt_peak = cqt_peak.max(fin0(cqt[c]));
            }
        }
    }

    let tilt = 1.0 + (band_idx as f32 / n_bands.max(1) as f32) * 0.44;
    let raw = (spec_peak * 0.64 + spec_avg * 0.36).max(cqt_peak * 0.88) * tilt;
    (raw * 1.18 + 0.045 * fin0(transient)).clamp(0.0, 1.0)
}

/// Shared Wave 02 multi-band VFD compute pipelines compiled once globally.
pub struct SonyVfdWave02Pipelines {
    bgl: wgpu::BindGroupLayout,
    pipe_seq333: wgpu::ComputePipeline,
    pipe_seq711: wgpu::ComputePipeline,
    pipe_seq411: wgpu::ComputePipeline,
    pipe_mhc99es: wgpu::ComputePipeline,
    pipe_ge90: wgpu::ComputePipeline,
}

impl SonyVfdWave02Pipelines {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave02_vfd_bgl"),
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
            let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some(label),
                source: wgpu::ShaderSource::Wgsl(src.into()),
            });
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
            pipe_seq333: make("vfd_seq_333", include_str!("../shaders/vfd_seq_333.wgsl")),
            pipe_seq711: make("vfd_seq_711", include_str!("../shaders/vfd_seq_711.wgsl")),
            pipe_seq411: make("vfd_seq_411", include_str!("../shaders/vfd_seq_411.wgsl")),
            pipe_mhc99es: make("vfd_mhc_99es", include_str!("../shaders/vfd_mhc_99es.wgsl")),
            pipe_ge90: make(
                "vfd_technics_ge90",
                include_str!("../shaders/vfd_technics_ge90.wgsl"),
            ),
        }
    }

    pub fn create_runtime(
        &self,
        device: &wgpu::Device,
        kind: HardwareDisplayKind,
    ) -> SonyVfdWave02Runtime {
        let (width, height, label) = match kind {
            HardwareDisplayKind::VfdSeq333Es => (WAVE02_W_WIDE, WAVE02_H_STD, "sonora_vfd_seq_333"),
            HardwareDisplayKind::VfdSeq711 => (WAVE02_W_STD, WAVE02_H_STD, "sonora_vfd_seq_711"),
            HardwareDisplayKind::VfdSeq411 => (WAVE02_W_STD, WAVE02_H_STD, "sonora_vfd_seq_411"),
            HardwareDisplayKind::VfdMhc99Es => (WAVE02_W_STD, WAVE02_H_MHC, "sonora_vfd_mhc_99es"),
            _ => (WAVE02_W_WIDE, WAVE02_H_STD, "sonora_vfd_technics_ge90"),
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
            label: Some("sonora_wave02_vfd_uniform"),
            size: std::mem::size_of::<SonyWave02VfdUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave02_vfd_bg"),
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
            + std::mem::size_of::<SonyWave02VfdUniform>() as u64;

        SonyVfdWave02Runtime {
            kind,
            width,
            height,
            _tex: tex,
            view,
            bg,
            uniform_buf,
            levels: [0.0; 24],
            peaks: [0.0; 24],
            peak_timers: [0.0; 24],
            eq_markers: [0.0; 24],
            eq_curve_32: [0.0; 32],
            dbfb_active: false,
            dbfb_gain_norm: 0.0,
            surround_active: false,
            venue_code: 0.0,
            master_volume_norm: 0.72,
            dsp_bypass: true,
            l_meter: 0.0,
            r_meter: 0.0,
            tuning: [0.38, 0.55, 0.35],
            bounce_energy: 0.0,
            silence_sec: 0.0,
            vram_bytes,
        }
    }

    pub fn resize_runtime(
        &self,
        device: &wgpu::Device,
        rt: &mut SonyVfdWave02Runtime,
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
            crate::displays::controller::create_display_target(device, "sonora_sony_vfd_wave02_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_sony_vfd_wave02_bg_native"),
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
        rt: &mut SonyVfdWave02Runtime,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        rt.update_uniform(queue, snap, dt_sec);
        let pipe = match rt.kind {
            HardwareDisplayKind::VfdSeq333Es => &self.pipe_seq333,
            HardwareDisplayKind::VfdSeq711 => &self.pipe_seq711,
            HardwareDisplayKind::VfdSeq411 => &self.pipe_seq411,
            HardwareDisplayKind::VfdMhc99Es => &self.pipe_mhc99es,
            _ => &self.pipe_ge90,
        };
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave02_vfd_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(pipe);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &rt.bg, &[]);
        pass.dispatch_workgroups(rt.width.div_ceil(16), rt.height.div_ceil(16), 1);
    }
}

/// Active-only GPU display target + CPU ballistic/peak-hold state for one Wave 02 spectrum unit.
pub struct SonyVfdWave02Runtime {
    pub kind: HardwareDisplayKind,
    pub width: u32,
    pub height: u32,
    _tex: wgpu::Texture,
    pub view: wgpu::TextureView,
    bg: wgpu::BindGroup,
    uniform_buf: wgpu::Buffer,
    levels: [f32; 24],
    peaks: [f32; 24],
    peak_timers: [f32; 24],
    eq_markers: [f32; 24],
    eq_curve_32: [f32; 32],
    pub dbfb_active: bool,
    pub dbfb_gain_norm: f32,
    pub surround_active: bool,
    pub venue_code: f32,
    pub master_volume_norm: f32,
    pub dsp_bypass: bool,
    pub l_meter: f32,
    pub r_meter: f32,
    pub tuning: [f32; 3],
    pub bounce_energy: f32,
    silence_sec: f32,
    pub vram_bytes: u64,
}

impl SonyVfdWave02Runtime {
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
        vec![
            ("phosphor_core".into(), self.tuning[0]),
            ("graticule_exc".into(), self.tuning[1]),
            ("anode_mesh".into(), self.tuning[2]),
        ]
    }

    pub fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let color = match self.kind {
            HardwareDisplayKind::VfdTechnicsGe90 => [0.22, 0.90, 0.84],
            HardwareDisplayKind::VfdMhc99Es => [0.24, 0.88, 0.94],
            _ => [0.16, 0.92, 0.78],
        };
        DiegeticBounceLight {
            pos_radius: [0.0, 0.06, 0.16, 0.55],
            color_power: [color[0], color[1], color[2], 0.06 + 0.58 * self.bounce_energy.clamp(0.0, 1.0)],
        }
    }

    fn step_ballistic(&mut self, slot: usize, target: f32, dt: f32) {
        if target >= self.levels[slot] {
            self.levels[slot] = self.levels[slot] * 0.24 + target * 0.76;
        } else {
            let fall = (2.8 * dt).clamp(0.0, 1.0);
            self.levels[slot] = (self.levels[slot] + (target - self.levels[slot]) * fall).max(0.0);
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

        self.eq_markers = [0.0; 24];
        match self.kind {
            HardwareDisplayKind::VfdSeq333Es => {
                for (i, &hz) in BANDS_10_HZ.iter().enumerate() {
                    self.eq_markers[i] = (eval_channel_eq_db(state, hz, false) / 12.0).clamp(-1.0, 1.0);
                    self.eq_markers[10 + i] =
                        (eval_channel_eq_db(state, hz, true) / 12.0).clamp(-1.0, 1.0);
                }
            }
            HardwareDisplayKind::VfdSeq711 => {
                for (i, &hz) in SEQ_7_BANDS_HZ.iter().enumerate() {
                    self.eq_markers[i] = (eval_channel_eq_db(state, hz, false) / 12.0).clamp(-1.0, 1.0);
                }
            }
            HardwareDisplayKind::VfdSeq411 => {
                for (i, &hz) in SEQ_7_BANDS_HZ.iter().enumerate() {
                    let l_db = eval_channel_eq_db(state, hz, false);
                    let r_db = eval_channel_eq_db(state, hz, true);
                    self.eq_markers[i] = (0.5 * (l_db + r_db) / 12.0).clamp(-1.0, 1.0);
                    self.eq_markers[10 + i] = (l_db / 12.0).clamp(-1.0, 1.0);
                    self.eq_markers[17 + i] = (r_db / 12.0).clamp(-1.0, 1.0);
                }
            }
            HardwareDisplayKind::VfdMhc99Es => {
                for (i, &hz) in BANDS_15_MHC_HZ.iter().enumerate() {
                    self.eq_markers[i] = (eval_channel_eq_db(state, hz, false) / 12.0).clamp(-1.0, 1.0);
                }
            }
            _ => {
                for (i, &hz) in BANDS_24_GE90_HZ.iter().enumerate() {
                    self.eq_markers[i] = (eval_channel_eq_db(state, hz, false) / 12.0).clamp(-1.0, 1.0);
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

        match self.kind {
            HardwareDisplayKind::VfdSeq333Es => {
                // Strictly independent Left [0..10] and Right [10..20] true-stereo spectrum analyzers
                for (i, &fc) in BANDS_10_HZ.iter().enumerate() {
                    let lv_l =
                        sample_band_energy(&snap.bands_512_l, None, fc, i, 10, tr, 0.72, 1.38);
                    let lv_r =
                        sample_band_energy(&snap.bands_512_r, None, fc, i, 10, tr, 0.72, 1.38);
                    self.step_ballistic(i, lv_l, dt);
                    self.step_ballistic(10 + i, lv_r, dt);
                }
            }
            HardwareDisplayKind::VfdSeq711 => {
                for (i, &fc) in SEQ_7_BANDS_HZ.iter().enumerate() {
                    let lv = sample_band_energy(
                        &snap.bands_512_mid,
                        Some(&snap.cqt_84),
                        fc,
                        i,
                        7,
                        tr,
                        0.68,
                        1.45,
                    );
                    self.step_ballistic(i, lv, dt);
                }
                self.step_ballistic(8, self.l_meter, dt);
                self.step_ballistic(9, self.r_meter, dt);
            }
            HardwareDisplayKind::VfdSeq411 => {
                for (i, &fc) in SEQ_7_BANDS_HZ.iter().enumerate() {
                    let lv_m = sample_band_energy(
                        &snap.bands_512_mid,
                        Some(&snap.cqt_84),
                        fc,
                        i,
                        7,
                        tr,
                        0.68,
                        1.45,
                    );
                    let lv_l =
                        sample_band_energy(&snap.bands_512_l, None, fc, i, 7, tr, 0.68, 1.45);
                    let lv_r =
                        sample_band_energy(&snap.bands_512_r, None, fc, i, 7, tr, 0.68, 1.45);
                    self.step_ballistic(i, lv_m, dt);
                    self.step_ballistic(10 + i, lv_l, dt);
                    self.step_ballistic(17 + i, lv_r, dt);
                }
            }
            HardwareDisplayKind::VfdMhc99Es => {
                for (i, &fc) in BANDS_15_MHC_HZ.iter().enumerate() {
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
            _ => {
                for (i, &fc) in BANDS_24_GE90_HZ.iter().enumerate() {
                    let lv = sample_band_energy(
                        &snap.bands_512_mid,
                        Some(&snap.cqt_84),
                        fc,
                        i,
                        24,
                        tr,
                        0.84,
                        1.19,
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
            HardwareDisplayKind::VfdSeq333Es => 20.0,
            HardwareDisplayKind::VfdSeq711 => 9.0,
            HardwareDisplayKind::VfdSeq411 => 21.0,
            HardwareDisplayKind::VfdMhc99Es => 15.0,
            _ => 24.0,
        };
        let e_target = (e_sum / n_active).clamp(0.0, 1.0);
        self.bounce_energy = (self.bounce_energy + (e_target - self.bounce_energy) * 0.28).clamp(0.0, 1.0);

        let mut eq_packed = [[0.0_f32; 4]; 8];
        for i in 0..8 {
            eq_packed[i] = [
                fin0(self.eq_curve_32[i * 4]),
                fin0(self.eq_curve_32[i * 4 + 1]),
                fin0(self.eq_curve_32[i * 4 + 2]),
                fin0(self.eq_curve_32[i * 4 + 3]),
            ];
        }

        if self.silence_sec > 0.10 {
            let damp = (-dt / 0.040).exp();
            crate::displays::controller::damp_slice_f32(&mut self.levels, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peaks, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_timers, damp);
            self.l_meter *= damp; if self.l_meter < 1.0e-4 { self.l_meter = 0.0; }
            self.r_meter *= damp; if self.r_meter < 1.0e-4 { self.r_meter = 0.0; }
            self.bounce_energy *= damp; if self.bounce_energy < 1.0e-4 { self.bounce_energy = 0.0; }
        }
        let u = SonyWave02VfdUniform {
            levels_24: pack_24(&self.levels),
            peaks_24: pack_24(&self.peaks),
            eq_markers_24: pack_24(&self.eq_markers),
            eq_curve_32: eq_packed,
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
            tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
    }
}
