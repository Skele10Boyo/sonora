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

pub const W13_POLAR_W: u32 = 1280;
pub const W13_POLAR_H: u32 = 640;
pub const W13_BIFROST_W: u32 = 1536;
pub const W13_BIFROST_H: u32 = 512;
pub const W13_CASCADE_W: u32 = 1536;
pub const W13_CASCADE_H: u32 = 512;
pub const W13_PHOSPHOR_W: u32 = 1024;
pub const W13_PHOSPHOR_H: u32 = 768;
pub const W13_SOLARIS_W: u32 = 1024;
pub const W13_SOLARIS_H: u32 = 1024;

const MAX_BUF_VEC4: usize = 2048;
const CASCADE_SLICES: usize = 24;
const CASCADE_BANDS: usize = 64;
const SPECTRAL_TILT_DB_PER_OCT: f32 = 1.8; // Moderate 1.6-2.0 dB/oct Wave 12+ standard

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct ScopesWave13Uniform {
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
        HardwareDisplayKind::ScopePolarStereo => (W13_POLAR_W, W13_POLAR_H),
        HardwareDisplayKind::ScopeBifrostPrism => (W13_BIFROST_W, W13_BIFROST_H),
        HardwareDisplayKind::ScopeStereoCascade => (W13_CASCADE_W, W13_CASCADE_H),
        HardwareDisplayKind::ScopePhosphorP31 => (W13_PHOSPHOR_W, W13_PHOSPHOR_H),
        HardwareDisplayKind::ScopeSolarisCorona => (W13_SOLARIS_W, W13_SOLARIS_H),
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

/// Modular `DisplayProvider` hosting all 5 Wave 13 stereo goniometer, crystal bridge,
/// split waterfall, triggered P31 oscilloscope, and heliocentric corona presets.
pub struct ScopesWave13Provider {
    bgl: wgpu::BindGroupLayout,
    pipe_polar: wgpu::ComputePipeline,
    pipe_bifrost: wgpu::ComputePipeline,
    pipe_cascade: wgpu::ComputePipeline,
    pipe_phosphor: wgpu::ComputePipeline,
    pipe_solaris: wgpu::ComputePipeline,
}

impl ScopesWave13Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave13_scopes_bgl"),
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

        let pipe_polar = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_polar_stereo",
            include_str!("../shaders/scope_polar_stereo.wgsl"),
        );
        let pipe_bifrost = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_bifrost",
            include_str!("../shaders/scope_bifrost.wgsl"),
        );
        let pipe_cascade = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_stereo_cascade",
            include_str!("../shaders/scope_stereo_cascade.wgsl"),
        );
        let pipe_phosphor = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_phosphor_p31",
            include_str!("../shaders/scope_phosphor_p31.wgsl"),
        );
        let pipe_solaris = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_solaris",
            include_str!("../shaders/scope_solaris.wgsl"),
        );

        Self {
            bgl,
            pipe_polar,
            pipe_bifrost,
            pipe_cascade,
            pipe_phosphor,
            pipe_solaris,
        }
    }

    fn pipeline_for(&self, kind: HardwareDisplayKind) -> wgpu::ComputePipeline {
        match kind {
            HardwareDisplayKind::ScopePolarStereo => self.pipe_polar.clone(),
            HardwareDisplayKind::ScopeBifrostPrism => self.pipe_bifrost.clone(),
            HardwareDisplayKind::ScopeStereoCascade => self.pipe_cascade.clone(),
            HardwareDisplayKind::ScopePhosphorP31 => self.pipe_phosphor.clone(),
            HardwareDisplayKind::ScopeSolarisCorona => self.pipe_solaris.clone(),
            _ => self.pipe_polar.clone(),
        }
    }
}

impl DisplayProvider for ScopesWave13Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind.is_wave13_stereo_scope()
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
            label: Some("sonora_wave13_display_tex"),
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
            label: Some("sonora_wave13_uniform"),
            size: std::mem::size_of::<ScopesWave13Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let data_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wave13_data"),
            size: (MAX_BUF_VEC4 * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave13_bg"),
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
            + std::mem::size_of::<ScopesWave13Uniform>() as u64
            + (MAX_BUF_VEC4 * 16) as u64;

        let mut ctrl = ScopesWave13Controller {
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
            // Polar Stereo
            stage_width: 1.0,
            peak_hold_sec: 0.85,
            lobe_gain: 1.05,
            // Bifrost
            prism_dispersion: 1.0,
            spine_glow: 1.15,
            beam_gain: 1.02,
            // Stereo Cascade
            decay_left_ms: 210.0,
            decay_right_ms: 210.0,
            cascade_elev: 1.05,
            cascade_ring_l: vec![0.0; CASCADE_SLICES * CASCADE_BANDS],
            cascade_ring_r: vec![0.0; CASCADE_SLICES * CASCADE_BANDS],
            cascade_head: 0,
            cascade_accum: 0.0,
            // Phosphor Scope
            time_div_ms: 2.0,
            volts_gain: 1.05,
            xy_vector_mix: 0.0,
            persist_l: [0.0; 256],
            persist_r: [0.0; 256],
            // Solaris
            flare_gain: 1.05,
            loop_tension: 0.85,
            blackbody_temp: 1.0,
            // Shared ballistics buffers
            smooth_a: [0.0; 128],
            smooth_b: [0.0; 128],
            peak_a: [0.0; 128],
            peak_b: [0.0; 128],
            timer_a: [0.0; 128],
            timer_b: [0.0; 128],
            az_smooth: [0.0; 64],
            az_peak: [0.0; 64],
            persist_lobe: [0.0; 64],
            gpu_buf: vec![[0.0; 4]; MAX_BUF_VEC4],
            last_bounce: DiegeticBounceLight::default(),
        };
        ctrl.init_defaults();
        Box::new(ctrl)
    }
}

pub struct ScopesWave13Controller {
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
    stage_width: f32,
    peak_hold_sec: f32,
    lobe_gain: f32,
    prism_dispersion: f32,
    spine_glow: f32,
    beam_gain: f32,
    decay_left_ms: f32,
    decay_right_ms: f32,
    cascade_elev: f32,
    cascade_ring_l: Vec<f32>,
    cascade_ring_r: Vec<f32>,
    cascade_head: usize,
    cascade_accum: f32,
    time_div_ms: f32,
    volts_gain: f32,
    xy_vector_mix: f32,
    persist_l: [f32; 256],
    persist_r: [f32; 256],
    flare_gain: f32,
    loop_tension: f32,
    blackbody_temp: f32,
    smooth_a: [f32; 128],
    smooth_b: [f32; 128],
    peak_a: [f32; 128],
    peak_b: [f32; 128],
    timer_a: [f32; 128],
    timer_b: [f32; 128],
    az_smooth: [f32; 64],
    az_peak: [f32; 64],
    persist_lobe: [f32; 64],
    gpu_buf: Vec<[f32; 4]>,
    last_bounce: DiegeticBounceLight,
}

impl ScopesWave13Controller {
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
        } else if !freeze {
            if *timer > 0.0 {
                *timer = (*timer - dt).max(0.0);
            } else {
                *peak = (*peak - fall_rate * dt).max(level);
            }
        }
    }

    fn update_polar_stereo(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> ScopesWave13Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk = 1.0 - (-dt / 0.024).exp();
        let dec = 1.0 - (-dt / 0.24).exp();
        let p_dec = 1.0 - (-dt / self.peak_hold_sec.clamp(0.15, 2.5)).exp();

        let mut avg = 0.0_f32;
        let mut side_avg = 0.0_f32;
        let mut corr_avg = 0.0_f32;
        let mut peak_az_deg = 0.0_f32;
        let mut max_e = 0.0_f32;

        for i in 0..64 {
            let u = i as f32 / 63.0;
            let (raw_l, raw_r, raw_m, raw_s) = sample_stereo_log_band(snap, u);
            let (az_raw, sr_raw, corr) = sample_azimuth_band(snap, u);
            let energy = ((raw_m * 0.75 + raw_s * 0.45) * gain).clamp(0.0, 1.0);
            let cur = self.smooth_a[i];
            let next = if energy > cur {
                cur + (energy - cur) * atk
            } else {
                cur + (energy - cur) * dec
            };
            self.smooth_a[i] = next;

            // Derive directional azimuth from both analyzer azimuth_16 and L/R energy balance
            let lr_az = ((raw_r - raw_l) / (raw_r + raw_l + 0.02)).clamp(-1.0, 1.0);
            let az_mix = (az_raw * 0.55 + lr_az * 0.45).clamp(-1.0, 1.0);
            self.az_smooth[i] += (az_mix - self.az_smooth[i]) * (1.0 - (-dt / 0.060).exp());

            if self.hold_toggle {
                if next > self.persist_lobe[i] {
                    self.persist_lobe[i] = next;
                    self.az_peak[i] = self.az_smooth[i];
                }
            } else {
                if next > self.persist_lobe[i] * 0.96 || self.az_smooth[i].abs() > self.az_peak[i].abs() {
                    self.az_peak[i] = self.az_smooth[i];
                } else {
                    self.az_peak[i] *= 1.0 - p_dec * 0.35;
                }
                self.persist_lobe[i] = (self.persist_lobe[i] * (1.0 - p_dec)).max(next);
            }

            if next > max_e {
                max_e = next;
                peak_az_deg = self.az_smooth[i] * 90.0 * self.stage_width;
            }
            avg += next;
            side_avg += sr_raw;
            corr_avg += corr;
            self.gpu_buf[i] = [
                next,
                self.az_smooth[i],
                self.az_peak[i],
                self.persist_lobe[i],
            ];
        }
        avg /= 64.0;
        side_avg /= 64.0;
        corr_avg /= 64.0;

        // Lower 32-band L/R panorama balance RTA
        for i in 0..32 {
            let u = i as f32 / 31.0;
            let (raw_l, raw_r, raw_m, raw_s) = sample_stereo_log_band(snap, u);
            let tl = (raw_l * gain).clamp(0.0, 1.0);
            let tr = (raw_r * gain).clamp(0.0, 1.0);
            self.smooth_a[64 + i] += (tl - self.smooth_a[64 + i]) * atk;
            self.smooth_b[64 + i] += (tr - self.smooth_b[64 + i]) * atk;
            self.gpu_buf[64 + i] = [
                self.smooth_a[64 + i],
                self.smooth_b[64 + i],
                (raw_m * gain).clamp(0.0, 1.0),
                (raw_s * gain).clamp(0.0, 1.0),
            ];
        }

        let width_pct = (side_avg * 140.0 * self.stage_width).clamp(0.0, 200.0);
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.056, 0.072, 0.18],
            color_power: [0.16, 0.90, 0.72, 0.14 + 0.36 * avg],
        };

        ScopesWave13Uniform {
            params_a: [
                self.stage_width,
                self.peak_hold_sec,
                self.lobe_gain,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                fin0(snap.haas_azimuth_rad),
                avg,
            ],
            aux_a: [peak_az_deg, width_pct, corr_avg, 0.0],
            label_a: pack_ascii8(&format!("W {:3.0}%", width_pct)),
            label_b: pack_ascii8(&format!("AZ{:+4.0}", peak_az_deg.clamp(-90.0, 90.0))),
            label_c: pack_ascii8(&format!("C {:+.2}", corr_avg)),
            label_d: pack_ascii8(if self.mode_toggle { "M-S ON" } else { "PAN ON" }),
            ..Default::default()
        }
    }

    fn update_bifrost(
        &mut self,
        dt: f32,
        snap: &AudioFrameSnapshot,
        scene: Option<&mut GlbScene>,
    ) -> ScopesWave13Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk = 1.0 - (-dt / 0.020).exp();
        let dec = 1.0 - (-dt / 0.22).exp();

        let mut l_max = 0.0_f32;
        let mut r_max = 0.0_f32;
        let mut mid_sum = 0.0_f32;
        let mut side_sum = 0.0_f32;

        for i in 0..64 {
            let u = i as f32 / 63.0;
            let (raw_l, raw_r, raw_m, raw_s) = sample_stereo_log_band(snap, u);
            let tl = (raw_l * gain).clamp(0.0, 1.0);
            let tr = (raw_r * gain).clamp(0.0, 1.0);
            let tm = (raw_m * gain).clamp(0.0, 1.0);
            let ts = (raw_s * gain).clamp(0.0, 1.0);

            self.smooth_a[i] += (tl - self.smooth_a[i]) * if tl > self.smooth_a[i] { atk } else { dec };
            self.smooth_b[i] += (tr - self.smooth_b[i]) * if tr > self.smooth_b[i] { atk } else { dec };
            self.smooth_a[64 + i] += (tm - self.smooth_a[64 + i]) * atk;
            self.smooth_b[64 + i] += (ts - self.smooth_b[64 + i]) * atk;

            Self::update_peak_hold(
                self.smooth_a[i],
                &mut self.peak_a[i],
                &mut self.timer_a[i],
                0.85,
                0.42,
                dt,
                self.hold_toggle,
            );
            Self::update_peak_hold(
                self.smooth_b[i],
                &mut self.peak_b[i],
                &mut self.timer_b[i],
                0.85,
                0.42,
                dt,
                self.hold_toggle,
            );
            l_max = l_max.max(self.smooth_a[i]);
            r_max = r_max.max(self.smooth_b[i]);
            mid_sum += self.smooth_a[64 + i];
            side_sum += self.smooth_b[64 + i];

            self.gpu_buf[i] = [
                self.smooth_a[i],
                self.smooth_b[i],
                self.peak_a[i],
                self.peak_b[i],
            ];
            self.gpu_buf[64 + i] = [self.smooth_a[64 + i], self.smooth_b[64 + i], 0.0, 0.0];
        }

        let mid_avg = mid_sum / 64.0;
        let side_avg = side_sum / 64.0;
        let spread_pct = ((side_avg / (mid_avg + side_avg + 0.01)) * 180.0).clamp(0.0, 100.0);
        let mid_glow = (0.18 + mid_avg * 1.15 * self.spine_glow).clamp(0.0, 2.0);

        if let Some(sc) = scene {
            let _ = sc.stage_node_articulation(
                "Central_Prism",
                Vec3::ZERO,
                Vec3::ONE,
                [0.50, mid_glow, 0.0, 0.0],
            );
        }

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.088, 0.068, 0.20],
            color_power: [0.46, 0.84, 0.96, 0.14 + 0.36 * mid_avg + 0.14 * side_avg],
        };

        let l_db = (20.0 * l_max.max(0.001).log10()).clamp(-60.0, 0.0);
        let r_db = (20.0 * r_max.max(0.001).log10()).clamp(-60.0, 0.0);

        ScopesWave13Uniform {
            params_a: [
                self.prism_dispersion,
                self.spine_glow,
                self.beam_gain,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                mid_avg,
                spread_pct,
            ],
            label_a: pack_ascii8(&format!("SPR {:3.0}%", spread_pct)),
            label_b: pack_ascii8(&format!("L{:+.1}dB", l_db)),
            label_c: pack_ascii8(&format!("R{:+.1}dB", r_db)),
            ..Default::default()
        }
    }

    fn update_stereo_cascade(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> ScopesWave13Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk = 1.0 - (-dt / 0.022).exp();
        let dec_l = 1.0 - (-dt / (self.decay_left_ms * 0.001).clamp(0.0, 0.9)).exp();
        let dec_r = 1.0 - (-dt / (self.decay_right_ms * 0.001).clamp(0.0, 0.9)).exp();

        let mut avg = 0.0_f32;
        for b in 0..CASCADE_BANDS {
            let u = b as f32 / (CASCADE_BANDS - 1) as f32;
            let (raw_l, raw_r, _, _) = sample_stereo_log_band(snap, u);
            let tl = (raw_l * gain).clamp(0.0, 1.0);
            let tr = (raw_r * gain).clamp(0.0, 1.0);
            self.smooth_a[b] += (tl - self.smooth_a[b]) * if tl > self.smooth_a[b] { atk } else { dec_l };
            self.smooth_b[b] += (tr - self.smooth_b[b]) * if tr > self.smooth_b[b] { atk } else { dec_r };
            avg += 0.5 * (self.smooth_a[b] + self.smooth_b[b]);
        }
        avg /= CASCADE_BANDS as f32;

        let casc_silent = crate::displays::controller::is_snapshot_silent(snap) && avg < 1.0e-4;
        if !self.hold_toggle && !casc_silent {
            let interval = 0.036;
            self.cascade_accum += dt;
            if self.cascade_accum >= interval {
                self.cascade_accum %= interval;
                self.cascade_head = (self.cascade_head + CASCADE_SLICES - 1) % CASCADE_SLICES;
            }
            let hbase = self.cascade_head * CASCADE_BANDS;
            for b in 0..CASCADE_BANDS {
                self.cascade_ring_l[hbase + b] = self.smooth_a[b];
                self.cascade_ring_r[hbase + b] = self.smooth_b[b];
            }
        }
        let slice_phase = if casc_silent {
            0.0
        } else {
            (self.cascade_accum / 0.036).clamp(0.0, 0.99)
        };

        for s in 0..CASCADE_SLICES {
            let ring_i = (self.cascade_head + s) % CASCADE_SLICES;
            let r_base = ring_i * CASCADE_BANDS;
            let g_base = s * CASCADE_BANDS;
            for b in 0..CASCADE_BANDS {
                self.gpu_buf[g_base + b] = [
                    self.cascade_ring_l[r_base + b],
                    self.cascade_ring_r[r_base + b],
                    0.0,
                    0.0,
                ];
            }
        }

        let mut corr_sum = 0.0_f32;
        let base_coh = CASCADE_SLICES * CASCADE_BANDS;
        for c in 0..32 {
            let u = c as f32 / 31.0;
            let (_, _, corr) = sample_azimuth_band(snap, u);
            let corr01 = ((corr + 1.0) * 0.5).clamp(0.0, 1.0);
            let eng = 0.5 * (self.smooth_a[c * 2] + self.smooth_b[c * 2]);
            corr_sum += corr;
            self.gpu_buf[base_coh + c] = [corr01, eng, 0.0, 0.0];
        }
        let corr_avg = corr_sum / 32.0;

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.068, 0.072, 0.20],
            color_power: [0.62, 0.72, 0.58, 0.14 + 0.34 * avg],
        };

        ScopesWave13Uniform {
            params_a: [
                self.decay_left_ms,
                self.decay_right_ms,
                self.cascade_elev,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                slice_phase,
                avg,
            ],
            aux_a: [corr_avg, 0.0, 0.0, 0.0],
            label_a: pack_ascii8("L CH CYN"),
            label_b: pack_ascii8("R CH AMB"),
            label_c: pack_ascii8(&format!("C {:+.2}", corr_avg)),
            ..Default::default()
        }
    }

    fn update_phosphor_scope(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> ScopesWave13Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let trig_off = snap.trigger_offset.min(511) as usize;
        let persist_decay = (1.0 - dt * 3.8).clamp(0.65, 0.94);

        let mut rms_acc = 0.0_f32;
        for i in 0..256 {
            let idx = (trig_off + i).min(511);
            let sl = fin0(snap.pcm_lr[idx][0]).clamp(-2.0, 2.0);
            let sr = fin0(snap.pcm_lr[idx][1]).clamp(-2.0, 2.0);
            rms_acc += 0.5 * (sl * sl + sr * sr);
            if !self.hold_toggle {
                self.persist_l[i] = self.persist_l[i] * persist_decay + sl * (1.0 - persist_decay) * 0.85;
                self.persist_r[i] = self.persist_r[i] * persist_decay + sr * (1.0 - persist_decay) * 0.85;
            }
            self.gpu_buf[i] = [self.persist_l[i], self.persist_r[i], 0.0, 0.0];
        }
        let rms = (rms_acc / 256.0).sqrt();

        // Lower 128-band P31 FFT spectrum trace
        let atk = 1.0 - (-dt / 0.020).exp();
        let dec = 1.0 - (-dt / 0.22).exp();
        for i in 0..128 {
            let u = i as f32 / 127.0;
            let (_, _, raw_m, _) = sample_stereo_log_band(snap, u);
            let target = (raw_m * gain).clamp(0.0, 1.0);
            self.smooth_a[i] += (target - self.smooth_a[i]) * if target > self.smooth_a[i] { atk } else { dec };
            Self::update_peak_hold(
                self.smooth_a[i],
                &mut self.peak_a[i],
                &mut self.timer_a[i],
                0.75,
                0.38,
                dt,
                self.hold_toggle,
            );
            self.gpu_buf[256 + i] = [self.smooth_a[i], self.peak_a[i], target, 0.0];
        }

        // Front button OR Shift+A slider toggles cleanly into XY Stereo Lissajous mode
        let xy_active = (self.xy_vector_mix >= 0.5) ^ self.mode_toggle;
        let time_scale = (2.0 / self.time_div_ms.clamp(0.5, 8.0)).clamp(0.25, 2.5);

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [-0.056, 0.012, 0.072, 0.16],
            color_power: [0.196, 1.000, 0.494, 0.12 + 0.34 * rms.clamp(0.0, 1.0)],
        };

        ScopesWave13Uniform {
            params_a: [
                time_scale,
                self.volts_gain,
                0.15,
                if xy_active { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                snap.trigger_offset as f32,
                rms,
            ],
            label_a: pack_ascii8(&format!("{:.1}ms/D", self.time_div_ms)),
            label_b: pack_ascii8(&format!("{:.1}V/D", 1.0 / self.volts_gain.max(0.25))),
            label_c: pack_ascii8(if xy_active { "XY VECT" } else { "YT+FFT" }),
            label_d: pack_ascii8(if self.hold_toggle { "TRIG HLD" } else { "TRIG RUN" }),
            ..Default::default()
        }
    }

    fn update_solaris(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> ScopesWave13Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk = 1.0 - (-dt / 0.022).exp();
        let dec = 1.0 - (-dt / 0.25).exp();

        let mut avg = 0.0_f32;
        for i in 0..64 {
            let u = i as f32 / 63.0;
            let (raw_l, raw_r, _, _) = sample_stereo_log_band(snap, u);
            let tl = (raw_l * gain).clamp(0.0, 1.0);
            let tr = (raw_r * gain).clamp(0.0, 1.0);
            self.smooth_a[i] += (tl - self.smooth_a[i]) * if tl > self.smooth_a[i] { atk } else { dec };
            self.smooth_b[i] += (tr - self.smooth_b[i]) * if tr > self.smooth_b[i] { atk } else { dec };

            Self::update_peak_hold(
                self.smooth_a[i],
                &mut self.peak_a[i],
                &mut self.timer_a[i],
                0.85,
                0.35,
                dt,
                self.hold_toggle,
            );
            Self::update_peak_hold(
                self.smooth_b[i],
                &mut self.peak_b[i],
                &mut self.timer_b[i],
                0.85,
                0.35,
                dt,
                self.hold_toggle,
            );
            avg += 0.5 * (self.smooth_a[i] + self.smooth_b[i]);
            self.gpu_buf[i] = [
                self.smooth_a[i],
                self.smooth_b[i],
                self.peak_a[i],
                self.peak_b[i],
            ];
        }
        avg /= 64.0;

        let mut corr_sum = 0.0_f32;
        for p in 0..32 {
            let u = p as f32 / 31.0;
            let (_, _, corr) = sample_azimuth_band(snap, u);
            let corr01 = ((corr + 1.0) * 0.5).clamp(0.0, 1.0);
            let eng = 0.5 * (self.smooth_a[p * 2] + self.smooth_b[p * 2]);
            corr_sum += corr;
            self.gpu_buf[64 + p] = [corr01, eng, 0.0, 0.0];
        }
        let corr_avg = corr_sum / 32.0;
        let lufs = fin0(snap.momentary_lufs).clamp(-70.0, 0.0);
        let crest = fin0(snap.crest_factor_db).clamp(0.0, 36.0);

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.108, 0.072, 0.19],
            color_power: [1.00, 0.56, 0.16, 0.16 + 0.42 * avg],
        };

        ScopesWave13Uniform {
            params_a: [
                self.flare_gain,
                self.loop_tension,
                self.blackbody_temp,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                corr_avg,
                avg,
            ],
            aux_a: [lufs, crest, 0.0, 0.0],
            label_a: pack_ascii8(&format!("{lufs:+5.1}LU")),
            label_b: pack_ascii8(&format!("CR{crest:4.1}dB")),
            label_c: pack_ascii8(&format!("C {:+.2}", corr_avg)),
            ..Default::default()
        }
    }
}

impl DisplayController for ScopesWave13Controller {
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
            crate::displays::controller::damp_slice_f32(&mut self.cascade_ring_l, damp);
            crate::displays::controller::damp_slice_f32(&mut self.cascade_ring_r, damp);
            crate::displays::controller::damp_slice_f32(&mut self.persist_l, damp);
            crate::displays::controller::damp_slice_f32(&mut self.persist_r, damp);
            crate::displays::controller::damp_slice_f32(&mut self.smooth_a, damp);
            crate::displays::controller::damp_slice_f32(&mut self.smooth_b, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_a, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_b, damp);
            crate::displays::controller::damp_slice_f32(&mut self.timer_a, damp);
            crate::displays::controller::damp_slice_f32(&mut self.timer_b, damp);
            crate::displays::controller::damp_slice_f32(&mut self.az_smooth, damp);
            crate::displays::controller::damp_slice_f32(&mut self.az_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.persist_lobe, damp);
        }

        let u = match self.kind {
            HardwareDisplayKind::ScopePolarStereo => self.update_polar_stereo(dt, snap),
            HardwareDisplayKind::ScopeBifrostPrism => {
                self.update_bifrost(dt, snap, scene.as_deref_mut())
            }
            HardwareDisplayKind::ScopeStereoCascade => self.update_stereo_cascade(dt, snap),
            HardwareDisplayKind::ScopePhosphorP31 => self.update_phosphor_scope(dt, snap),
            HardwareDisplayKind::ScopeSolarisCorona => self.update_solaris(dt, snap),
            _ => ScopesWave13Uniform::default(),
        };

        if let Some(sc) = scene {
            sc.flush_articulated_batches(queue);
        }

        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(&self.data_buf, 0, bytemuck::cast_slice(&self.gpu_buf));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave13_compute_pass"),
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
            crate::displays::controller::create_display_target(device, "sonora_wave13_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave13_native_bg"),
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
                    "stage_width" => self.stage_width = v.clamp(0.35, 1.80),
                    "peak_hold_sec" => self.peak_hold_sec = v.clamp(0.15, 2.50),
                    "lobe_gain" => self.lobe_gain = v.clamp(0.40, 1.80),
                    "prism_dispersion" => self.prism_dispersion = v.clamp(0.45, 1.65),
                    "spine_glow" => self.spine_glow = v.clamp(0.35, 2.00),
                    "beam_gain" => self.beam_gain = v.clamp(0.45, 1.80),
                    "decay_left_ms" => self.decay_left_ms = v.clamp(50.0, 900.0),
                    "decay_right_ms" => self.decay_right_ms = v.clamp(50.0, 900.0),
                    "cascade_elev" => self.cascade_elev = v.clamp(0.45, 1.80),
                    "time_div_ms" => self.time_div_ms = v.clamp(0.5, 8.0),
                    "volts_gain" => self.volts_gain = v.clamp(0.40, 2.40),
                    "xy_vector_mix" => self.xy_vector_mix = v.clamp(0.0, 1.0),
                    "flare_gain" => self.flare_gain = v.clamp(0.45, 1.80),
                    "loop_tension" => self.loop_tension = v.clamp(0.20, 1.50),
                    "blackbody_temp" => self.blackbody_temp = v.clamp(0.55, 1.55),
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
            HardwareDisplayKind::ScopePolarStereo => vec![
                ("stage_width".into(), self.stage_width),
                ("peak_hold_sec".into(), self.peak_hold_sec),
                ("lobe_gain".into(), self.lobe_gain),
            ],
            HardwareDisplayKind::ScopeBifrostPrism => vec![
                ("prism_dispersion".into(), self.prism_dispersion),
                ("spine_glow".into(), self.spine_glow),
                ("beam_gain".into(), self.beam_gain),
            ],
            HardwareDisplayKind::ScopeStereoCascade => vec![
                ("decay_left_ms".into(), self.decay_left_ms),
                ("decay_right_ms".into(), self.decay_right_ms),
                ("cascade_elev".into(), self.cascade_elev),
            ],
            HardwareDisplayKind::ScopePhosphorP31 => vec![
                ("time_div_ms".into(), self.time_div_ms),
                ("volts_gain".into(), self.volts_gain),
                ("xy_vector_mix".into(), self.xy_vector_mix),
            ],
            HardwareDisplayKind::ScopeSolarisCorona => vec![
                ("flare_gain".into(), self.flare_gain),
                ("loop_tension".into(), self.loop_tension),
                ("blackbody_temp".into(), self.blackbody_temp),
            ],
            _ => Vec::new(),
        }
    }
}
