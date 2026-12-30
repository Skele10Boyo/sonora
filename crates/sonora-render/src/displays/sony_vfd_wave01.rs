use std::f32::consts::PI;

use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, BiquadFilterType, DspChainState, HardwareDisplayKind,
    PresetParamValue, SoundfieldVenue, ISO_GRAPHIC_10_FREQS_HZ,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::DiegeticBounceLight;

pub const WAVE01_W_STD: u32 = 1024;
pub const WAVE01_H_STD: u32 = 256;
pub const WAVE01_W_E2000: u32 = 1280;
pub const WAVE01_H_E2000: u32 = 256;

const PEAK_HOLD_SEC: f32 = 0.650;
const PEAK_DECAY_PER_SEC: f32 = 0.62;

pub const BANDS_13_E2000_HZ: [f32; 13] = [
    40.0, 63.0, 100.0, 160.0, 250.0, 400.0, 630.0, 1000.0, 1600.0, 2500.0, 4000.0, 8000.0, 16000.0,
];
pub const BANDS_10_HZ: [f32; 10] = [
    31.5, 63.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];
pub const BANDS_9_D1011S_HZ: [f32; 9] = [
    40.0, 80.0, 160.0, 315.0, 630.0, 1250.0, 2500.0, 5000.0, 10000.0,
];
pub const BANDS_7_AV850_HZ: [f32; 7] = [63.0, 160.0, 400.0, 1000.0, 2500.0, 6300.0, 16000.0];

/// 16-byte-aligned uniform buffer shared by all 4 Wave 01 Sony multi-band VFD compute shaders.
/// Total size: 448 bytes (`28 x vec4`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct SonyWave01VfdUniform {
    pub band_levels_12: [[f32; 4]; 3],
    pub peak_holds_12: [[f32; 4]; 3],
    pub eq_band_markers_12: [[f32; 4]; 3],
    pub eq_curve_32: [[f32; 4]; 8],
    /// `[dbfb_active, dbfb_gain_norm, surround_active, venue_code]`
    pub status_a: [f32; 4],
    /// `[master_volume_norm, dsp_bypass, bass_norm, treble_norm]`
    pub status_b: [f32; 4],
    /// 3 parametric anchor nodes `[log_freq_01, gain_norm, q, active]` (Low, Mid, High)
    pub para_nodes_3: [[f32; 4]; 3],
    /// `[phosphor_core, graticule_exc, anode_mesh, 0.0]`
    pub tuning: [f32; 4],
    /// `[bits_per_sample, rate_len, footer_len, is_loopback_01]`
    pub stream_meta: [u32; 4],
    /// Packed ASCII bytes (4 chars per u32, LE) for live rate string (e.g. `"48.0 kHz"`).
    pub rate_packed: [u32; 4],
    /// Packed single-byte VFD glyph codes (4 chars per u32, LE) for footer string (<= 48 chars).
    pub footer_packed: [[u32; 4]; 3],
}

fn pack_12(vals: &[f32; 12]) -> [[f32; 4]; 3] {
    [
        [fin0(vals[0]), fin0(vals[1]), fin0(vals[2]), fin0(vals[3])],
        [fin0(vals[4]), fin0(vals[5]), fin0(vals[6]), fin0(vals[7])],
        [fin0(vals[8]), fin0(vals[9]), fin0(vals[10]), fin0(vals[11])],
    ]
}

fn pack_12_from_13(vals: &[f32; 13]) -> [[f32; 4]; 3] {
    [
        [fin0(vals[0]), fin0(vals[1]), fin0(vals[2]), fin0(vals[3])],
        [fin0(vals[4]), fin0(vals[5]), fin0(vals[6]), fin0(vals[7])],
        [fin0(vals[8]), fin0(vals[9]), fin0(vals[10]), fin0(vals[11])],
    ]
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

/// Evaluates analytical magnitude response (in dB) of an RBJ biquad filter at `freq_hz`.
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

fn eval_total_eq_db(state: &DspChainState, freq_hz: f32) -> f32 {
    let mut db = 0.0_f32;
    for b in &state.parametric_eq_l {
        db += rbj_mag_db(b.filter_type, b.freq_hz, b.gain_db, b.q, freq_hz);
    }
    let log_f = freq_hz.max(20.0).log2();
    for (i, &g) in state.graphic_eq_db.iter().enumerate() {
        if g.abs() > 1.0e-3 {
            let fc = ISO_GRAPHIC_10_FREQS_HZ[i];
            let dist = (log_f - fc.log2()).abs();
            db += g * (-dist * dist * 2.2).exp();
        }
    }
    if state.dbfb_enabled && state.dbfb_gain_db > 0.0 {
        db += rbj_mag_db(BiquadFilterType::LowShelf, 75.0, state.dbfb_gain_db * 0.65, 0.85, freq_hz);
    }
    fin0(db).clamp(-12.0, 12.0)
}

/// Shared Wave 01 Sony multi-band VFD compute pipelines compiled once globally.
pub struct SonyVfdWave01Pipelines {
    bgl: wgpu::BindGroupLayout,
    pipe_e1000: wgpu::ComputePipeline,
    pipe_e2000: wgpu::ComputePipeline,
    pipe_d1011s: wgpu::ComputePipeline,
    pipe_av850: wgpu::ComputePipeline,
}

impl SonyVfdWave01Pipelines {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave01_vfd_bgl"),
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
            pipe_e1000: make("vfd_ta_e1000", include_str!("../shaders/vfd_ta_e1000.wgsl")),
            pipe_e2000: make("vfd_ta_e2000", include_str!("../shaders/vfd_ta_e2000.wgsl")),
            pipe_d1011s: make("vfd_str_d1011s", include_str!("../shaders/vfd_str_d1011s.wgsl")),
            pipe_av850: make("vfd_str_av850", include_str!("../shaders/vfd_str_av850.wgsl")),
        }
    }

    pub fn create_runtime(&self, device: &wgpu::Device, kind: HardwareDisplayKind) -> SonyVfdWave01Runtime {
        let (width, height, label) = match kind {
            HardwareDisplayKind::VfdTaE2000Esd => (WAVE01_W_E2000, WAVE01_H_E2000, "sonora_vfd_ta_e2000"),
            HardwareDisplayKind::VfdTaE1000Esd => (WAVE01_W_STD, WAVE01_H_STD, "sonora_vfd_ta_e1000"),
            HardwareDisplayKind::VfdStrD1011S => (WAVE01_W_STD, WAVE01_H_STD, "sonora_vfd_str_d1011s"),
            _ => (WAVE01_W_STD, WAVE01_H_STD, "sonora_vfd_str_av850"),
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
            label: Some("sonora_wave01_vfd_uniform"),
            size: std::mem::size_of::<SonyWave01VfdUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave01_vfd_bg"),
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
            + std::mem::size_of::<SonyWave01VfdUniform>() as u64;

        SonyVfdWave01Runtime {
            kind,
            width,
            height,
            _tex: tex,
            view,
            bg,
            uniform_buf,
            levels: [0.0; 13],
            peaks: [0.0; 13],
            peak_timers: [0.0; 13],
            eq_markers: [0.0; 12],
            eq_curve_32: [0.0; 32],
            para_nodes_3: [[0.2, 0.0, 0.85, 0.0], [0.5, 0.0, 0.85, 0.0], [0.8, 0.0, 0.85, 0.0]],
            dbfb_active: false,
            dbfb_gain_norm: 0.0,
            surround_active: false,
            venue_code: 0.0,
            master_volume_norm: 0.72,
            dsp_bypass: true,
            bass_norm: 0.0,
            treble_norm: 0.0,
            e2000_source_code: 0.0,
            e2000_air_hx: false,
            tuning: [0.38, 0.55, 0.35],
            bounce_energy: 0.0,
            silence_sec: 0.0,
            vram_bytes,
        }
    }

    pub fn resize_runtime(
        &self,
        device: &wgpu::Device,
        rt: &mut SonyVfdWave01Runtime,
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
            crate::displays::controller::create_display_target(device, "sonora_sony_vfd_wave01_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_sony_vfd_wave01_bg_native"),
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
        rt: &mut SonyVfdWave01Runtime,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        rt.update_uniform(queue, snap, dt_sec);
        let pipe = match rt.kind {
            HardwareDisplayKind::VfdTaE1000Esd => &self.pipe_e1000,
            HardwareDisplayKind::VfdTaE2000Esd => &self.pipe_e2000,
            HardwareDisplayKind::VfdStrD1011S => &self.pipe_d1011s,
            _ => &self.pipe_av850,
        };
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave01_vfd_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(pipe);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &rt.bg, &[]);
        pass.dispatch_workgroups(rt.width.div_ceil(16), rt.height.div_ceil(16), 1);
    }
}

/// Active-only GPU display target + CPU ballistic/peak-hold state for one Wave 01 Sony unit.
pub struct SonyVfdWave01Runtime {
    pub kind: HardwareDisplayKind,
    pub width: u32,
    pub height: u32,
    _tex: wgpu::Texture,
    pub view: wgpu::TextureView,
    bg: wgpu::BindGroup,
    uniform_buf: wgpu::Buffer,
    levels: [f32; 13],
    peaks: [f32; 13],
    peak_timers: [f32; 13],
    eq_markers: [f32; 12],
    eq_curve_32: [f32; 32],
    para_nodes_3: [[f32; 4]; 3],
    pub dbfb_active: bool,
    pub dbfb_gain_norm: f32,
    pub surround_active: bool,
    pub venue_code: f32,
    pub master_volume_norm: f32,
    pub dsp_bypass: bool,
    pub bass_norm: f32,
    pub treble_norm: f32,
    pub e2000_source_code: f32,
    pub e2000_air_hx: bool,
    pub tuning: [f32; 3],
    pub bounce_energy: f32,
    silence_sec: f32,
    pub vram_bytes: u64,
}

impl SonyVfdWave01Runtime {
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
            HardwareDisplayKind::VfdTaE2000Esd => [1.00, 0.64, 0.22],
            _ => [0.16, 0.92, 0.78],
        };
        DiegeticBounceLight {
            pos_radius: [0.0, 0.06, 0.16, 0.55],
            color_power: [color[0], color[1], color[2], 0.06 + 0.58 * self.bounce_energy.clamp(0.0, 1.0)],
        }
    }

    pub fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.dbfb_active = state.dbfb_enabled;
        self.dbfb_gain_norm = (fin0(state.dbfb_gain_db) / 12.0).clamp(0.0, 1.0);
        self.surround_active = state.soundfield.venue != SoundfieldVenue::Bypass;
        self.venue_code = venue_to_code(state.soundfield.venue);
        self.dsp_bypass = state.dsp_bypass;

        let bass_db = state.graphic_eq_db[1] * 0.65 + state.parametric_eq_l[0].gain_db * 0.75;
        let treble_db = state.graphic_eq_db[8] * 0.65 + state.parametric_eq_l[4].gain_db * 0.75;
        self.bass_norm = (fin0(bass_db) / 12.0).clamp(-1.0, 1.0);
        self.treble_norm = (fin0(treble_db) / 12.0).clamp(-1.0, 1.0);

        let all_eq_zero = state.parametric_eq_l.iter().all(|b| b.gain_db.abs() < 1.0e-3)
            && state.graphic_eq_db.iter().all(|&g| g.abs() < 1.0e-3);
        let is_e2000 = self.kind == HardwareDisplayKind::VfdTaE2000Esd;

        if is_e2000 && state.dsp_bypass && all_eq_zero && !state.dbfb_enabled {
            self.eq_curve_32 = [0.0; 32];
        } else {
            for i in 0..32 {
                let frac = i as f32 / 31.0;
                let hz = 20.0 * (1000.0_f32).powf(frac);
                let db = eval_total_eq_db(state, hz);
                self.eq_curve_32[i] = (fin0(db).clamp(-12.0, 12.0) / 12.0).clamp(-1.0, 1.0);
            }
        }

        let centers: &[f32] = match self.kind {
            HardwareDisplayKind::VfdStrD1011S => &BANDS_9_D1011S_HZ,
            HardwareDisplayKind::VfdStrAv850 => &BANDS_7_AV850_HZ,
            _ => &BANDS_10_HZ,
        };
        self.eq_markers = [0.0; 12];
        if !is_e2000 {
            for (i, &hz) in centers.iter().enumerate() {
                self.eq_markers[i] = (eval_total_eq_db(state, hz) / 12.0).clamp(-1.0, 1.0);
            }
        }

        let para_indices = [0usize, 2usize, 4usize];
        for (slot, &idx) in para_indices.iter().enumerate() {
            let b = state.parametric_eq_l[idx];
            self.para_nodes_3[slot] = [
                freq_to_log01(b.freq_hz),
                (fin0(b.gain_db) / 12.0).clamp(-1.0, 1.0),
                fin0(b.q).clamp(0.2, 12.0),
                if b.gain_db.abs() > 0.05 || !state.dsp_bypass {
                    1.0
                } else {
                    0.0
                },
            ];
        }
    }

    pub fn update_uniform(&mut self, queue: &wgpu::Queue, snap: &AudioFrameSnapshot, dt_sec: f32) {
        let dt = dt_sec.clamp(0.0, 0.25);
        if crate::displays::controller::is_snapshot_silent(snap) {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }
        let is_e2000 = self.kind == HardwareDisplayKind::VfdTaE2000Esd;
        let centers: &[f32] = match self.kind {
            HardwareDisplayKind::VfdTaE2000Esd => &BANDS_13_E2000_HZ,
            HardwareDisplayKind::VfdStrD1011S => &BANDS_9_D1011S_HZ,
            HardwareDisplayKind::VfdStrAv850 => &BANDS_7_AV850_HZ,
            _ => &BANDS_10_HZ,
        };
        let n_bands = centers.len();

        let has_iso31 = crate::displays::controller::snapshot_has_iso31(snap);
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        for b in 0..n_bands {
            let fc = centers[b];
            let target = if has_iso31 {
                let tilt = 1.0 + (b as f32 / n_bands.max(1) as f32) * 0.22;
                let raw = crate::displays::controller::sample_iso31_rta01(
                    &snap.iso31_mid,
                    &snap.percussive_energy_31,
                    punch,
                    fc,
                ) * tilt;
                (raw * 1.06 + 0.04 * punch).clamp(0.0, 1.0)
            } else {
                let f_lo = fc * 0.72;
                let f_hi = (fc * 1.38).min(19_500.0);
                let bin_lo = (freq_to_log01(f_lo) * 511.0).floor().clamp(0.0, 511.0) as usize;
                let bin_hi = (freq_to_log01(f_hi) * 511.0).ceil().clamp(bin_lo as f32, 511.0) as usize;
                let mut spec_peak = 0.0_f32;
                let mut spec_sum = 0.0_f32;
                let mut count = 0usize;
                for k in bin_lo..=bin_hi {
                    let v = fin0(snap.bands_512_mid[k]);
                    spec_peak = spec_peak.max(v);
                    spec_sum += v;
                    count += 1;
                }
                let spec_avg = spec_sum / count.max(1) as f32;

                // Blend CQT energy inside musical octave span (32.7..3951 Hz) for crisp bass/mid separation
                let mut cqt_peak = 0.0_f32;
                if fc < 4200.0 {
                    let c_lo = (((f_lo / 32.703_197).max(1.0).log2() * 12.0).floor() as i32)
                        .clamp(0, 83) as usize;
                    let c_hi = (((f_hi / 32.703_197).max(1.0).log2() * 12.0).ceil() as i32)
                        .clamp(c_lo as i32, 83) as usize;
                    for c in c_lo..=c_hi {
                        cqt_peak = cqt_peak.max(fin0(snap.cqt_84[c]));
                    }
                }

                // Perceptual upper-band tilt compensation so high-band VFD columns stay visibly vibrant
                let tilt = 1.0 + (b as f32 / n_bands.max(1) as f32) * 0.42;
                let raw = (spec_peak * 0.62 + spec_avg * 0.38).max(cqt_peak * 0.90) * tilt;
                (raw * 1.18 + 0.05 * fin0(snap.fast_transient)).clamp(0.0, 1.0)
            };

            // Snappy attack, musical VFD phosphor decay
            if target >= self.levels[b] {
                self.levels[b] = self.levels[b] * 0.25 + target * 0.75;
            } else {
                let fall = (2.8 * dt).clamp(0.0, 1.0);
                self.levels[b] = (self.levels[b] + (target - self.levels[b]) * fall).max(0.0);
            }

            if self.levels[b] >= self.peaks[b] {
                self.peaks[b] = self.levels[b];
                self.peak_timers[b] = PEAK_HOLD_SEC;
            } else if self.peak_timers[b] > 0.0 {
                self.peak_timers[b] = (self.peak_timers[b] - dt).max(0.0);
            } else {
                self.peaks[b] = (self.peaks[b] - PEAK_DECAY_PER_SEC * dt).max(self.levels[b]);
            }
        }
        let mut e_sum = 0.0_f32;
        for &v in &self.levels[..n_bands] {
            if v.is_finite() {
                e_sum += v.clamp(0.0, 1.0);
            }
        }
        let e_target = (e_sum / n_bands.max(1) as f32).clamp(0.0, 1.0);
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
            self.bass_norm *= damp; if self.bass_norm < 1.0e-4 { self.bass_norm = 0.0; }
            self.treble_norm *= damp; if self.treble_norm < 1.0e-4 { self.treble_norm = 0.0; }
            self.bounce_energy *= damp; if self.bounce_energy < 1.0e-4 { self.bounce_energy = 0.0; }
        }
        let eq_band_markers_12 = if is_e2000 {
            [
                [
                    fin0(self.levels[12]),
                    fin0(self.peaks[12]),
                    fin0(self.e2000_source_code),
                    if self.e2000_air_hx { 1.0 } else { 0.0 },
                ],
                [0.0; 4],
                [0.0; 4],
            ]
        } else {
            pack_12(&self.eq_markers)
        };
        let sr_hz = if snap.stream_sample_rate_hz >= 8_000 {
            snap.stream_sample_rate_hz
        } else {
            48_000
        };
        let bits = if snap.stream_bits_per_sample > 0 {
            snap.stream_bits_per_sample as u32
        } else {
            24
        };
        let (rate_packed, rate_len) = pack_rate_khz(sr_hz);
        let (footer_packed, footer_len) = pack_footer_bytes(snap);
        let u = SonyWave01VfdUniform {
            band_levels_12: pack_12_from_13(&self.levels),
            peak_holds_12: pack_12_from_13(&self.peaks),
            eq_band_markers_12,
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
                fin0(self.bass_norm).clamp(-1.0, 1.0),
                fin0(self.treble_norm).clamp(-1.0, 1.0),
            ],
            para_nodes_3: self.para_nodes_3,
            tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
            stream_meta: [
                bits,
                rate_len,
                footer_len,
                if snap.stream_is_loopback { 1 } else { 0 },
            ],
            rate_packed,
            footer_packed,
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
    }
}

fn pack_bytes_u32_4(bytes: &[u8]) -> [u32; 4] {
    let mut words = [0_u32; 4];
    for (i, &b) in bytes.iter().take(16).enumerate() {
        words[i >> 2] |= (b as u32) << ((i & 3) * 8);
    }
    words
}

fn pack_rate_khz(sr_hz: u32) -> ([u32; 4], u32) {
    let mut buf = [0_u8; 16];
    let tenths = ((sr_hz as u64) + 50) / 100;
    let whole = tenths / 10;
    let frac = (tenths % 10) as u8;
    let mut digits = [0_u8; 8];
    let mut dlen = 0usize;
    let mut rem = whole;
    if rem == 0 {
        digits[0] = b'0';
        dlen = 1;
    } else {
        while rem > 0 && dlen < digits.len() {
            digits[dlen] = b'0' + (rem % 10) as u8;
            rem /= 10;
            dlen += 1;
        }
    }
    let mut pos = 0usize;
    for i in (0..dlen).rev() {
        buf[pos] = digits[i];
        pos += 1;
    }
    buf[pos] = b'.';
    pos += 1;
    buf[pos] = b'0' + frac;
    pos += 1;
    for &b in b" kHz" {
        buf[pos] = b;
        pos += 1;
    }
    (pack_bytes_u32_4(&buf[..pos]), pos as u32)
}

fn pack_footer_bytes(snap: &AudioFrameSnapshot) -> ([[u32; 4]; 3], u32) {
    const DEFAULT_FOOTER: &[u8] = b"SOURCE DIRECT \xB7 STUDIO MONITOR";
    let src: &[u8] = if snap.now_playing_len > 0 {
        let n = (snap.now_playing_len as usize).min(40).min(snap.now_playing_utf8.len());
        &snap.now_playing_utf8[..n]
    } else {
        DEFAULT_FOOTER
    };
    let mut words = [[0_u32; 4]; 3];
    for (i, &b) in src.iter().take(48).enumerate() {
        words[i >> 4][(i >> 2) & 3] |= (b as u32) << ((i & 3) * 8);
    }
    (words, src.len().min(48) as u32)
}
