use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, ChordQuality, DspChainState, HardwareDisplayKind, PresetParamValue,
    SoundfieldVenue,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{
    DiegeticBounceLight, DisplayController, DisplayProvider, BEZEL_SAFE_INSET_PX,
};
use crate::glb_scene::GlbScene;

pub const W14_DEEP_CURRENT_W: u32 = 1536;
pub const W14_DEEP_CURRENT_H: u32 = 512;
pub const W14_ORBITAL_HALO_W: u32 = 1024;
pub const W14_ORBITAL_HALO_H: u32 = 1024;
pub const W14_EMBER_GLOW_W: u32 = 1280;
pub const W14_EMBER_GLOW_H: u32 = 512;
pub const W14_MELODIC_BLOOM_W: u32 = 1024;
pub const W14_MELODIC_BLOOM_H: u32 = 1024;

const MAX_BUF_VEC4: usize = 256;
const CURRENT_LANES: usize = 32;
const FLOOR_BANDS: usize = 64;
const EMBER_BANDS: usize = 48;
const MAX_SPARKS: usize = 96;
const CQT_COUNT: usize = 84;
const SPECTRAL_TILT_DB_PER_OCT: f32 = 1.8; // Moderate 1.6-2.0 dB/oct Wave 12+ standard
const CQT_TILT_DB_PER_OCT: f32 = 1.7;

const PITCH_NAMES: [&str; 12] = [
    "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
];

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct ScopesWave14Uniform {
    pub params_a: [f32; 4],
    pub params_b: [f32; 4],
    pub aux_a: [f32; 4],
    pub aux_b: [f32; 4],
    pub label_a: [u32; 4],
    pub label_b: [u32; 4],
    pub label_c: [u32; 4],
    pub label_d: [u32; 4],
}

#[derive(Clone, Copy, Debug, Default)]
struct EmberSpark {
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    temp: f32,
    life: f32,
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

fn sample_stereo_log_band(snap: &AudioFrameSnapshot, u01: f32) -> (f32, f32, f32, f32) {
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
    let mid = fin0(snap.bands_128_mid[i0]) * (1.0 - t) + fin0(snap.bands_128_mid[i1]) * t;
    let side = fin0(snap.bands_128_side[i0]) * (1.0 - t) + fin0(snap.bands_128_side[i1]) * t;

    (
        (l * tilt_gain).clamp(0.0, 1.15),
        (r * tilt_gain).clamp(0.0, 1.15),
        (mid * tilt_gain).clamp(0.0, 1.15),
        (side * tilt_gain).clamp(0.0, 1.15),
    )
}

fn sample_azimuth_band(snap: &AudioFrameSnapshot, u01: f32) -> (f32, f32, f32) {
    let a_pos = u01.clamp(0.0, 1.0) * 15.0;
    let a0 = (a_pos.floor() as usize).min(15);
    let a1 = (a0 + 1).min(15);
    let at = a_pos - a0 as f32;
    let az = fin0(snap.azimuth_16[a0]) * (1.0 - at) + fin0(snap.azimuth_16[a1]) * at;
    let sr = fin0(snap.side_ratio_16[a0]) * (1.0 - at) + fin0(snap.side_ratio_16[a1]) * at;

    let p_pos = u01.clamp(0.0, 1.0) * 7.0;
    let p0 = (p_pos.floor() as usize).min(7);
    let p1 = (p0 + 1).min(7);
    let pt = p_pos - p0 as f32;
    let corr = fin0(snap.phase_corr_8[p0]) * (1.0 - pt) + fin0(snap.phase_corr_8[p1]) * pt;
    (az.clamp(-1.0, 1.0), sr.clamp(0.0, 1.0), corr.clamp(-1.0, 1.0))
}

fn display_dims(kind: HardwareDisplayKind) -> (u32, u32) {
    match kind {
        HardwareDisplayKind::ScopeDeepCurrent => (W14_DEEP_CURRENT_W, W14_DEEP_CURRENT_H),
        HardwareDisplayKind::ScopeOrbitalHalo => (W14_ORBITAL_HALO_W, W14_ORBITAL_HALO_H),
        HardwareDisplayKind::ScopeEmberGlow => (W14_EMBER_GLOW_W, W14_EMBER_GLOW_H),
        HardwareDisplayKind::ScopeMelodicBloom => (W14_MELODIC_BLOOM_W, W14_MELODIC_BLOOM_H),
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

/// Modular `DisplayProvider` hosting all 4 Wave 14 stereo soundstage & 84-bin CQT rosette scopes.
pub struct ScopesWave14Provider {
    bgl: wgpu::BindGroupLayout,
    pipe_deep_current: wgpu::ComputePipeline,
    pipe_orbital_halo: wgpu::ComputePipeline,
    pipe_ember_glow: wgpu::ComputePipeline,
    pipe_melodic_bloom: wgpu::ComputePipeline,
}

impl ScopesWave14Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave14_scopes_bgl"),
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

        let pipe_deep_current = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_deep_current",
            include_str!("../shaders/scope_deep_current.wgsl"),
        );
        let pipe_orbital_halo = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_orbital_halo",
            include_str!("../shaders/scope_orbital_halo.wgsl"),
        );
        let pipe_ember_glow = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_ember_glow",
            include_str!("../shaders/scope_ember_glow.wgsl"),
        );
        let pipe_melodic_bloom = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_melodic_bloom",
            include_str!("../shaders/scope_melodic_bloom.wgsl"),
        );

        Self {
            bgl,
            pipe_deep_current,
            pipe_orbital_halo,
            pipe_ember_glow,
            pipe_melodic_bloom,
        }
    }

    fn pipeline_for(&self, kind: HardwareDisplayKind) -> wgpu::ComputePipeline {
        match kind {
            HardwareDisplayKind::ScopeDeepCurrent => self.pipe_deep_current.clone(),
            HardwareDisplayKind::ScopeOrbitalHalo => self.pipe_orbital_halo.clone(),
            HardwareDisplayKind::ScopeEmberGlow => self.pipe_ember_glow.clone(),
            HardwareDisplayKind::ScopeMelodicBloom => self.pipe_melodic_bloom.clone(),
            _ => self.pipe_deep_current.clone(),
        }
    }
}

impl DisplayProvider for ScopesWave14Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind.is_wave14_stereo_cqt_scope()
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
            label: Some("sonora_wave14_display_tex"),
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
            label: Some("sonora_wave14_uniform"),
            size: std::mem::size_of::<ScopesWave14Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let data_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wave14_data"),
            size: (MAX_BUF_VEC4 * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave14_bg"),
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
                    resource: data_buf.as_entire_binding(),
                },
            ],
        });
        let vram_bytes = (w * h) as u64 * 8
            + std::mem::size_of::<ScopesWave14Uniform>() as u64
            + (MAX_BUF_VEC4 * 16) as u64;

        let ctrl = ScopesWave14Controller {
            kind,
            width: w,
            height: h,
            bgl: self.bgl.clone(),
            pipeline: self.pipeline_for(kind),
            _tex: tex,
            view,
            uniform_buf,
            data_buf,
            bind_group,
            vram_bytes,
            time_sec: 0.0,
            silence_sec: 0.0,
            master_volume_norm: 0.72,
            hold_toggle: false,
            mode_toggle: false,
            // Deep Current
            flow_velocity: 1.05,
            depth_strata: 1.00,
            biolum_gain: 1.08,
            // Orbital Halo
            halo_gain: 1.05,
            gyro_damping: 0.85,
            stereo_spread: 1.05,
            // Ember Glow
            harmonic_drive: 1.05,
            draft_buoyancy: 1.05,
            spark_flux: 1.15,
            prev_ember_band: [0.0; EMBER_BANDS],
            sparks: [EmberSpark::default(); MAX_SPARKS],
            spark_cursor: 0,
            // Melodic Bloom
            bloom_gain: 1.08,
            iridescence_shift: 0.65,
            shell_decay_ms: 220.0,
            // Shared ballistics buffers
            smooth_a: [0.0; 128],
            smooth_b: [0.0; 128],
            peak_a: [0.0; 128],
            peak_b: [0.0; 128],
            timer_a: [0.0; 128],
            timer_b: [0.0; 128],
            gpu_buf: vec![[0.0; 4]; MAX_BUF_VEC4],
            last_bounce: DiegeticBounceLight::default(),
        };
        let _ = BEZEL_SAFE_INSET_PX;
        Box::new(ctrl)
    }
}

pub struct ScopesWave14Controller {
    kind: HardwareDisplayKind,
    width: u32,
    height: u32,
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    _tex: wgpu::Texture,
    view: wgpu::TextureView,
    uniform_buf: wgpu::Buffer,
    data_buf: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    vram_bytes: u64,
    time_sec: f32,
    silence_sec: f32,
    master_volume_norm: f32,
    hold_toggle: bool,
    mode_toggle: bool,
    // Deep Current
    flow_velocity: f32,
    depth_strata: f32,
    biolum_gain: f32,
    // Orbital Halo
    halo_gain: f32,
    gyro_damping: f32,
    stereo_spread: f32,
    // Ember Glow
    harmonic_drive: f32,
    draft_buoyancy: f32,
    spark_flux: f32,
    prev_ember_band: [f32; EMBER_BANDS],
    sparks: [EmberSpark; MAX_SPARKS],
    spark_cursor: usize,
    // Melodic Bloom
    bloom_gain: f32,
    iridescence_shift: f32,
    shell_decay_ms: f32,
    // Shared ballistics
    smooth_a: [f32; 128],
    smooth_b: [f32; 128],
    peak_a: [f32; 128],
    peak_b: [f32; 128],
    timer_a: [f32; 128],
    timer_b: [f32; 128],
    gpu_buf: Vec<[f32; 4]>,
    last_bounce: DiegeticBounceLight,
}

impl ScopesWave14Controller {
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
        } else if !freeze {
            if *timer > 0.0 {
                *timer = (*timer - dt).max(0.0);
            } else {
                *peak = (*peak - fall_rate * dt).max(level);
            }
        }
    }

    fn update_deep_current(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> ScopesWave14Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk = 1.0 - (-dt / 0.024).exp();
        let dec = 1.0 - (-dt / 0.25).exp();

        let mut avg = 0.0_f32;
        let mut side_sum = 0.0_f32;
        let mut corr_sum = 0.0_f32;

        for li in 0..CURRENT_LANES {
            let u = li as f32 / (CURRENT_LANES - 1) as f32;
            let (_, _, raw_m, raw_s) = sample_stereo_log_band(snap, u);
            let (az_raw, sr_raw, corr) = sample_azimuth_band(snap, u);
            let tm = (raw_m * gain).clamp(0.0, 1.0);
            let ts = (raw_s * gain).clamp(0.0, 1.0);

            self.smooth_a[li] += (tm - self.smooth_a[li]) * if tm > self.smooth_a[li] { atk } else { dec };
            self.smooth_b[li] += (ts - self.smooth_b[li]) * if ts > self.smooth_b[li] { atk } else { dec };
            Self::update_peak_hold(
                self.smooth_a[li],
                &mut self.peak_a[li],
                &mut self.timer_a[li],
                0.75,
                0.36,
                dt,
                self.hold_toggle,
            );
            avg += self.smooth_a[li];
            side_sum += sr_raw;
            corr_sum += corr;
            self.gpu_buf[li] = [
                self.smooth_a[li],
                self.smooth_b[li],
                az_raw,
                self.peak_a[li],
            ];
        }
        avg /= CURRENT_LANES as f32;
        let side_avg = side_sum / CURRENT_LANES as f32;
        let corr_avg = corr_sum / CURRENT_LANES as f32;

        for bi in 0..FLOOR_BANDS {
            let u = bi as f32 / (FLOOR_BANDS - 1) as f32;
            let (raw_l, raw_r, raw_m, _) = sample_stereo_log_band(snap, u);
            let tl = (raw_m * gain).clamp(0.0, 1.0);
            let idx = CURRENT_LANES + bi;
            self.smooth_a[idx] += (tl - self.smooth_a[idx]) * if tl > self.smooth_a[idx] { atk } else { dec };
            Self::update_peak_hold(
                self.smooth_a[idx],
                &mut self.peak_a[idx],
                &mut self.timer_a[idx],
                0.80,
                0.40,
                dt,
                self.hold_toggle,
            );
            self.gpu_buf[idx] = [
                self.smooth_a[idx],
                self.peak_a[idx],
                (raw_l * gain).clamp(0.0, 1.0),
                (raw_r * gain).clamp(0.0, 1.0),
            ];
        }

        let width_pct = (side_avg * 140.0).clamp(0.0, 200.0);
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.018, 0.092, 0.22],
            color_power: [0.16, 0.92, 0.84, 0.14 + 0.40 * avg + 0.10 * side_avg],
        };

        ScopesWave14Uniform {
            params_a: [
                self.flow_velocity,
                self.depth_strata,
                self.biolum_gain,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                width_pct,
                avg,
            ],
            aux_a: [corr_avg, side_avg, 0.0, 0.0],
            label_a: pack_ascii8(&format!("FLW {:3.1}X", self.flow_velocity)),
            label_b: pack_ascii8(&format!("W {:3.0}%", width_pct)),
            label_c: pack_ascii8(&format!("C {:+.2}", corr_avg)),
            label_d: pack_ascii8(if self.mode_toggle { "SPLIT HI" } else { "LAMINAR" }),
            ..Default::default()
        }
    }

    fn update_orbital_halo(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> ScopesWave14Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk = 1.0 - (-dt / 0.020).exp();
        let dec = 1.0 - (-dt / (0.18 * self.gyro_damping.clamp(0.3, 1.8))).exp();

        let mut avg = 0.0_f32;
        let mut l_rms = 0.0_f32;
        let mut r_rms = 0.0_f32;
        let mut side_sum = 0.0_f32;
        let mut corr_sum = 0.0_f32;

        for bi in 0..64 {
            let u = bi as f32 / 63.0;
            let (raw_l, raw_r, _, _) = sample_stereo_log_band(snap, u);
            let tl = (raw_l * gain).clamp(0.0, 1.0);
            let tr = (raw_r * gain).clamp(0.0, 1.0);

            self.smooth_a[bi] += (tl - self.smooth_a[bi]) * if tl > self.smooth_a[bi] { atk } else { dec };
            self.smooth_b[bi] += (tr - self.smooth_b[bi]) * if tr > self.smooth_b[bi] { atk } else { dec };
            Self::update_peak_hold(
                self.smooth_a[bi],
                &mut self.peak_a[bi],
                &mut self.timer_a[bi],
                0.85,
                0.38,
                dt,
                self.hold_toggle,
            );
            Self::update_peak_hold(
                self.smooth_b[bi],
                &mut self.peak_b[bi],
                &mut self.timer_b[bi],
                0.85,
                0.38,
                dt,
                self.hold_toggle,
            );
            avg += 0.5 * (self.smooth_a[bi] + self.smooth_b[bi]);
            l_rms += self.smooth_a[bi] * self.smooth_a[bi];
            r_rms += self.smooth_b[bi] * self.smooth_b[bi];
            self.gpu_buf[bi] = [
                self.smooth_a[bi],
                self.smooth_b[bi],
                self.peak_a[bi],
                self.peak_b[bi],
            ];
        }
        avg /= 64.0;
        l_rms = (l_rms / 64.0).sqrt();
        r_rms = (r_rms / 64.0).sqrt();

        // 4 nested multi-band M/S coherence ellipses
        for ei in 0..4 {
            let u = (ei as f32 + 0.5) / 4.0;
            let (raw_l, raw_r, raw_m, raw_s) = sample_stereo_log_band(snap, u);
            let (_, sr, corr) = sample_azimuth_band(snap, u);
            let tilt = ((raw_r - raw_l) / (raw_r + raw_l + 0.04)).clamp(-0.85, 0.85) * 0.72
                + (ei as f32 - 1.5) * 0.14;
            let mid_e = (raw_m * gain).clamp(0.0, 1.0);
            let side_e = (raw_s * gain).clamp(0.0, 1.0);
            self.gpu_buf[64 + ei] = [mid_e, side_e, corr, tilt];
            side_sum += sr;
            corr_sum += corr;
        }
        let side_avg = side_sum / 4.0;
        let corr_avg = corr_sum / 4.0;
        let width_pct = (side_avg * 145.0 * self.stereo_spread).clamp(0.0, 200.0);

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.104, 0.082, 0.21],
            color_power: [0.36, 0.78, 1.00, 0.14 + 0.38 * avg],
        };

        ScopesWave14Uniform {
            params_a: [
                self.halo_gain,
                self.gyro_damping,
                self.stereo_spread,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                corr_avg,
                avg,
            ],
            aux_a: [width_pct, fin0(snap.haas_azimuth_rad), l_rms, r_rms],
            label_a: pack_ascii8(&format!("C {:+.2}", corr_avg)),
            label_b: pack_ascii8(&format!("W {:3.0}%", width_pct)),
            label_c: pack_ascii8(if self.mode_toggle { "GYRO ON" } else { "MS LOCK" }),
            ..Default::default()
        }
    }

    fn update_ember_glow(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> ScopesWave14Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk = 1.0 - (-dt / 0.018).exp();
        let dec = 1.0 - (-dt / 0.24).exp();

        let mut avg = 0.0_f32;
        let mut max_e = 0.0_f32;
        let mut flux_sum = 0.0_f32;

        for bi in 0..EMBER_BANDS {
            let u = bi as f32 / (EMBER_BANDS - 1) as f32;
            let (_, _, raw_m, raw_s) = sample_stereo_log_band(snap, u);
            let raw_e = ((raw_m * 0.82 + raw_s * 0.35) * gain).clamp(0.0, 1.15);

            // Positive frame-to-frame spectral flux (x2.5 boost, 0.04 threshold) sheds crisp embers
            let pos_delta = (raw_e - self.prev_ember_band[bi]).max(0.0);
            let flux = (pos_delta * 2.5 * self.spark_flux).clamp(0.0, 1.2);
            self.prev_ember_band[bi] = raw_e;

            let te = raw_e.clamp(0.0, 1.0);
            self.smooth_a[bi] += (te - self.smooth_a[bi]) * if te > self.smooth_a[bi] { atk } else { dec };
            Self::update_peak_hold(
                self.smooth_a[bi],
                &mut self.peak_a[bi],
                &mut self.timer_a[bi],
                0.85,
                0.35,
                dt,
                self.hold_toggle,
            );
            avg += self.smooth_a[bi];
            max_e = max_e.max(self.smooth_a[bi]);
            flux_sum += flux;
            self.gpu_buf[bi] = [self.smooth_a[bi], self.peak_a[bi], flux.min(1.0), 0.0];

            if !self.hold_toggle && pos_delta > 0.04 {
                let s_idx = self.spark_cursor;
                self.spark_cursor = (self.spark_cursor + 1) % MAX_SPARKS;
                let seed = ((s_idx as f32) * 1.618_034 + self.time_sec * 7.13).sin();
                let x_spawn = (bi as f32 + 0.5) / EMBER_BANDS as f32;
                let y_spawn = (self.smooth_a[bi] * 0.82).clamp(0.06, 0.80);
                self.sparks[s_idx] = EmberSpark {
                    x: (x_spawn + seed * 0.008).clamp(0.02, 0.98),
                    y: y_spawn,
                    vx: seed * 0.035,
                    vy: (0.14 + flux * 0.24) * self.draft_buoyancy,
                    temp: (0.72 + flux * 0.28).clamp(0.60, 1.0),
                    life: 1.0,
                };
            }
        }
        avg /= EMBER_BANDS as f32;
        let flux_avg = (flux_sum / EMBER_BANDS as f32).clamp(0.0, 1.0);

        // Continuous curl-noise buoyant drift & cooling across all 96 spark slots
        let mut active_sparks = 0u32;
        for si in 0..MAX_SPARKS {
            let sp = &mut self.sparks[si];
            if sp.life > 0.02 {
                if !self.hold_toggle {
                    let curl_x = (sp.y * 13.0 + self.time_sec * 2.4).sin() * 0.045
                        + (sp.x * 19.0 - self.time_sec * 1.7).cos() * 0.025;
                    sp.vx = sp.vx * 0.92 + curl_x * dt * 2.2;
                    sp.x = (sp.x + sp.vx * dt).clamp(0.02, 0.98);
                    sp.y += sp.vy * dt * self.draft_buoyancy;
                    sp.life -= dt * (0.48 + 0.25 * (1.0 - self.draft_buoyancy.clamp(0.4, 1.6)));
                    sp.temp = (sp.temp - dt * 0.22).max(0.20);
                    if sp.y > 0.94 || sp.life <= 0.02 {
                        sp.life = 0.0;
                    }
                }
                if sp.life > 0.02 {
                    active_sparks += 1;
                }
            }
            self.gpu_buf[64 + si] = [sp.x, sp.y, sp.temp, sp.life.max(0.0)];
        }

        let peak_db = (20.0 * max_e.max(0.001).log10()).clamp(-60.0, 0.0);
        let disp_db = if peak_db.abs() < 0.05 { 0.0 } else { peak_db };
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.018, 0.098, 0.21],
            color_power: [1.00, 0.44, 0.12, 0.14 + 0.42 * avg + 0.16 * flux_avg],
        };

        ScopesWave14Uniform {
            params_a: [
                self.harmonic_drive,
                self.draft_buoyancy,
                self.spark_flux,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                flux_avg,
                avg,
            ],
            aux_a: [peak_db, active_sparks as f32, 0.0, 0.0],
            label_a: pack_ascii8(&format!("DRV {:3.1}X", self.harmonic_drive)),
            label_b: pack_ascii8(&format!("SPK {:3}", active_sparks)),
            label_c: pack_ascii8(&format!("PK{:5.1}", disp_db)),
            ..Default::default()
        }
    }

    fn update_melodic_bloom(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> ScopesWave14Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk = 1.0 - (-dt / 0.024).exp();
        let dec = 1.0 - (-dt / (self.shell_decay_ms * 0.001).clamp(0.06, 0.75)).exp();

        let mut avg = 0.0_f32;
        let mut h_avg = 0.0_f32;

        for bi in 0..CQT_COUNT {
            let oct = bi / 12;
            let oct_from_mid = oct as f32 - 3.0;
            let tilt = 10.0_f32.powf((CQT_TILT_DB_PER_OCT * oct_from_mid) / 20.0);
            let raw = (fin0(snap.cqt_84[bi]) * tilt * gain).clamp(0.0, 1.0);
            let h_raw = (fin0(snap.cqt_harmonic_84[bi]) * tilt * gain).clamp(0.0, 1.0);

            self.smooth_a[bi] += (raw - self.smooth_a[bi]) * if raw > self.smooth_a[bi] { atk } else { dec };
            self.smooth_b[bi] += (h_raw - self.smooth_b[bi]) * if h_raw > self.smooth_b[bi] { atk } else { dec };
            Self::update_peak_hold(
                self.smooth_a[bi],
                &mut self.peak_a[bi],
                &mut self.timer_a[bi],
                0.85,
                0.34,
                dt,
                self.hold_toggle,
            );
            avg += self.smooth_a[bi];
            h_avg += self.smooth_b[bi];
            self.gpu_buf[bi] = [self.smooth_a[bi], self.smooth_b[bi], self.peak_a[bi], raw];
        }
        avg /= CQT_COUNT as f32;
        h_avg /= CQT_COUNT as f32;

        let chord_root = PITCH_NAMES[(snap.dominant_chord_root as usize) % 12];
        let chord_q = match snap.dominant_chord_quality {
            ChordQuality::Major => "MAJ",
            ChordQuality::Minor => "MIN",
            ChordQuality::Diminished => "DIM",
            ChordQuality::Augmented => "AUG",
            ChordQuality::None => "CQT",
        };
        let key_root = PITCH_NAMES[(snap.dominant_key_root as usize) % 12];
        let key_q = if snap.dominant_key_minor { "m" } else { "M" };

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.104, 0.082, 0.22],
            color_power: [0.48, 0.86, 0.78, 0.14 + 0.38 * avg + 0.14 * h_avg],
        };

        let chord_s = format!("{chord_root} {chord_q}");
        let key_s = format!("K:{key_root} {key_q}");
        let pad_c = |s: &str| {
            let len = s.len().min(8);
            let left = (8 - len) / 2;
            format!("{}{s}", " ".repeat(left))
        };

        ScopesWave14Uniform {
            params_a: [
                self.bloom_gain,
                self.iridescence_shift,
                if self.mode_toggle { 1.0 } else { 0.0 },
                if self.iridescence_shift > 0.85 { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                snap.dominant_key_root as f32,
                avg,
            ],
            aux_a: [fin0(snap.chord_confidence), h_avg, 0.0, 0.0],
            label_a: pack_ascii8(&pad_c(&chord_s)),
            label_b: pack_ascii8(&pad_c(&key_s)),
            ..Default::default()
        }
    }
}

impl DisplayController for ScopesWave14Controller {
    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        _scene: Option<&mut GlbScene>,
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
            crate::displays::controller::damp_slice_f32(&mut self.prev_ember_band, damp);
            for sp in &mut self.sparks {
                sp.life *= damp;
                sp.temp *= damp;
                if sp.life < 1.0e-4 { sp.life = 0.0; sp.temp = 0.0; }
            }
            crate::displays::controller::damp_slice_f32(&mut self.smooth_a, damp);
            crate::displays::controller::damp_slice_f32(&mut self.smooth_b, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_a, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_b, damp);
            crate::displays::controller::damp_slice_f32(&mut self.timer_a, damp);
            crate::displays::controller::damp_slice_f32(&mut self.timer_b, damp);
        }

        let u = match self.kind {
            HardwareDisplayKind::ScopeDeepCurrent => self.update_deep_current(dt, snap),
            HardwareDisplayKind::ScopeOrbitalHalo => self.update_orbital_halo(dt, snap),
            HardwareDisplayKind::ScopeEmberGlow => self.update_ember_glow(dt, snap),
            HardwareDisplayKind::ScopeMelodicBloom => self.update_melodic_bloom(dt, snap),
            _ => ScopesWave14Uniform::default(),
        };

        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(&self.data_buf, 0, bytemuck::cast_slice(&self.gpu_buf));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave14_compute_pass"),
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
            crate::displays::controller::create_display_target(device, "sonora_wave14_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave14_native_bg"),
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
                    resource: self.data_buf.as_entire_binding(),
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
                    "flow_velocity" => self.flow_velocity = v.clamp(0.35, 2.20),
                    "depth_strata" => self.depth_strata = v.clamp(0.35, 1.80),
                    "biolum_gain" => self.biolum_gain = v.clamp(0.45, 1.80),
                    "halo_gain" => self.halo_gain = v.clamp(0.45, 1.75),
                    "gyro_damping" => self.gyro_damping = v.clamp(0.20, 1.60),
                    "stereo_spread" => self.stereo_spread = v.clamp(0.40, 1.80),
                    "harmonic_drive" => self.harmonic_drive = v.clamp(0.45, 1.75),
                    "draft_buoyancy" => self.draft_buoyancy = v.clamp(0.35, 2.00),
                    "spark_flux" => self.spark_flux = v.clamp(0.40, 2.20),
                    "bloom_gain" => self.bloom_gain = v.clamp(0.45, 1.75),
                    "iridescence_shift" => self.iridescence_shift = v.clamp(0.00, 1.50),
                    "shell_decay_ms" => self.shell_decay_ms = v.clamp(60.0, 750.0),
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
            HardwareDisplayKind::ScopeDeepCurrent => vec![
                ("flow_velocity".into(), self.flow_velocity),
                ("depth_strata".into(), self.depth_strata),
                ("biolum_gain".into(), self.biolum_gain),
            ],
            HardwareDisplayKind::ScopeOrbitalHalo => vec![
                ("halo_gain".into(), self.halo_gain),
                ("gyro_damping".into(), self.gyro_damping),
                ("stereo_spread".into(), self.stereo_spread),
            ],
            HardwareDisplayKind::ScopeEmberGlow => vec![
                ("harmonic_drive".into(), self.harmonic_drive),
                ("draft_buoyancy".into(), self.draft_buoyancy),
                ("spark_flux".into(), self.spark_flux),
            ],
            HardwareDisplayKind::ScopeMelodicBloom => vec![
                ("bloom_gain".into(), self.bloom_gain),
                ("iridescence_shift".into(), self.iridescence_shift),
                ("shell_decay_ms".into(), self.shell_decay_ms),
            ],
            _ => Vec::new(),
        }
    }
}
