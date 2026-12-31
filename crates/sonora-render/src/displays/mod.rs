pub mod biolite_alpine_cda9887;
pub mod car_oel_wave04;
pub mod car_vfd_wave03;
pub mod car_vfd_wave05;
pub mod car_vfd_wave06;
pub mod car_vfd_wave07;
pub mod car_vfd_wave08;
pub mod controller;
pub mod flagship_wave16;
pub mod goniometer_compute;
pub mod goniometer_view;
#[cfg(test)]
mod goniometer_tests;
pub mod led_klark_dn60;
pub mod mastering_wave09;
pub mod mastering_wave10;
pub mod ndsp_wave15;
pub mod oel_pioneer_p99rs;
pub mod physical_optics_wave20;
pub mod rta_wave11;
pub mod rta_wave12;
pub mod scopes_wave13;
pub mod scopes_wave14;
pub mod sony_vfd_wave01;
pub mod sony_vfd_wave02;
pub mod vfd_kenwood_kdc;
pub mod vfd_se_9;
pub mod vfd_seq_711;
pub mod vfd_sh_8066;
pub mod vfd_sony_xrc900;
pub mod vu_ta_n77es;
pub mod wave21_voxel_pcb;
pub mod wave22_caustic_nature;

pub use biolite_alpine_cda9887::{
    BioliteAlpineCda9887Controller, BioliteAlpineCda9887Provider, BioliteAlpineCda9887Uniform,
};
pub use car_oel_wave04::{CarOelWave04Pipelines, CarOelWave04Runtime, CarWave04OelUniform};
pub use led_klark_dn60::{LedKlarkDn60Controller, LedKlarkDn60Provider, LedKlarkDn60Uniform};
pub use oel_pioneer_p99rs::{OelPioneerP99RsController, OelPioneerP99RsProvider, OelPioneerP99RsUniform};
pub use vfd_kenwood_kdc::{
    KenwoodKdcVfdDisplay, VfdKenwoodKdcController, VfdKenwoodKdcGeometry, VfdKenwoodKdcProvider,
    VfdKenwoodKdcUniform,
};
pub use vfd_se_9::{VfdSe9Controller, VfdSe9Provider, VfdSe9Uniform};
pub use vfd_seq_711::{VfdSeq711Controller, VfdSeq711Provider, VfdSeq711Uniform};
pub use vfd_sh_8066::{VfdSh8066Controller, VfdSh8066Provider, VfdSh8066Uniform};
pub use vfd_sony_xrc900::{
    VfdSonyXrC900Controller, VfdSonyXrC900Geometry, VfdSonyXrC900Provider, VfdSonyXrC900Uniform,
};
pub use vu_ta_n77es::{VuTaN77EsController, VuTaN77EsProvider, VuTaN77EsUniform};
pub use car_vfd_wave03::{CarVfdWave03Pipelines, CarVfdWave03Runtime, CarWave03VfdUniform};
pub use car_vfd_wave05::{CarVfdWave05Pipelines, CarVfdWave05Runtime, CarWave05VfdUniform};
pub use car_vfd_wave06::{CarVfdWave06Pipelines, CarVfdWave06Runtime, CarWave06VfdUniform};
pub use car_vfd_wave07::{CarVfdWave07Pipelines, CarVfdWave07Runtime, CarWave07VfdUniform};
pub use car_vfd_wave08::{CarVfdWave08Pipelines, CarVfdWave08Runtime, CarWave08VfdUniform};
pub use controller::{
    DiegeticBounceLight, DisplayController, DisplayControllerRegistry, DisplayProvider,
    BEZEL_SAFE_INSET_PX,
};
pub use flagship_wave16::{
    Wave16FlagshipController, Wave16FlagshipProvider, Wave16FlagshipUniform,
};
pub use goniometer_compute::{GoniometerController, GoniometerPipelines, GoniometerProvider};
pub use mastering_wave09::{
    MasteringWave09Pipelines, MasteringWave09Runtime, MasteringWave09Uniform,
};
pub use mastering_wave10::{
    MasteringWave10Pipelines, MasteringWave10Runtime, MasteringWave10Uniform,
};
pub use ndsp_wave15::{NdspWave15Controller, NdspWave15Provider, NdspWave15Uniform};
pub use physical_optics_wave20::{
    Wave20PhysicalOpticsController, Wave20PhysicalOpticsProvider, Wave20Uniform, W20_DISP_H,
    W20_DISP_W,
};
pub use wave21_voxel_pcb::{
    Wave21Uniform, Wave21VoxelPcbController, Wave21VoxelPcbProvider, W21_DISP_H, W21_DISP_W,
};
pub use wave22_caustic_nature::{
    Wave22CausticNatureController, Wave22CausticNatureProvider, Wave22Uniform, W22_DISP_H,
    W22_DISP_W,
};
pub use rta_wave11::{RtaWave11Controller, RtaWave11Provider, RtaWave11Uniform};
pub use rta_wave12::{RtaWave12Controller, RtaWave12Provider, RtaWave12Uniform};
pub use scopes_wave13::{ScopesWave13Controller, ScopesWave13Provider, ScopesWave13Uniform};
pub use scopes_wave14::{ScopesWave14Controller, ScopesWave14Provider, ScopesWave14Uniform};
pub use sony_vfd_wave01::{
    SonyVfdWave01Pipelines, SonyVfdWave01Runtime, SonyWave01VfdUniform,
};
pub use sony_vfd_wave02::{
    SonyVfdWave02Pipelines, SonyVfdWave02Runtime, SonyWave02VfdUniform,
};

use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
    SoundfieldVenue,
};

use crate::audio_gpu::AudioGroup0Resources;

pub const DISP_W_VFD: u32 = 64;
pub const DISP_H_VFD: u32 = 64;
pub const DISP_H_CRT: u32 = 64;

/// 16-byte-aligned overlay uniform fed to `vfd_str_d2020.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct VfdOverlayUniform {
    pub eq_target_norm_7: [[f32; 4]; 2], // 7 ISO band EQ targets [-1..+1] for +/-12 dB
    pub peak_hold_7: [[f32; 4]; 2],      // 650 ms peak-hold values [0..1]
    pub status_flags: [f32; 4],          // [dbfb_active, surround_active, vol_norm, dsp_bypass]
    /// `[phosphor_core, graticule_exc, anode_mesh, 0.0]`
    pub tuning: [f32; 4],
}

const VFD_CENTERS_HZ: [f32; 7] = [63.0, 160.0, 400.0, 1000.0, 2500.0, 6300.0, 16000.0];
const PEAK_HOLD_DURATION_SEC: f32 = 0.650;
const PEAK_DECAY_PER_SEC: f32 = 0.55;

/// Dispatches compact hardware display `@compute` shaders (`vfd_compute`, `vfd_str_d2020`,
/// `oel_compute`, `crt_compute`) into an `Rgba16Float` texture bound onto `Display_*` `.glb` meshes.
pub struct HardwareDisplayCompute {
    bgl_out: wgpu::BindGroupLayout,
    bgl_vfd_str: wgpu::BindGroupLayout,
    vfd_pipeline: wgpu::ComputePipeline,
    vfd_str_pipeline: wgpu::ComputePipeline,
    oel_pipeline: wgpu::ComputePipeline,
    crt_pipeline: wgpu::ComputePipeline,
    tex_vfd: wgpu::Texture,
    pub view_vfd: wgpu::TextureView,
    bg_vfd: wgpu::BindGroup,
    bg_vfd_str: wgpu::BindGroup,
    vfd_overlay_buf: wgpu::Buffer,
    vfd_w: u32,
    vfd_h: u32,
    tex_crt: wgpu::Texture,
    pub view_crt: wgpu::TextureView,
    bg_crt: wgpu::BindGroup,
    crt_w: u32,
    crt_h: u32,
    pub peak_levels: [f32; 7],
    pub peak_hold_timers: [f32; 7],
    pub eq_targets_norm: [f32; 7],
    pub dbfb_active: bool,
    pub surround_active: bool,
    pub master_volume_norm: f32,
    pub dsp_bypass: bool,
    pub vfd_str_tuning: [f32; 3],
    pub vfd_str_energy: f32,
    silence_sec: f32,
    pub vram_bytes: u64,
}

impl HardwareDisplayCompute {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl_out = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_display_out_bgl"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::StorageTexture {
                    access: wgpu::StorageTextureAccess::WriteOnly,
                    format: wgpu::TextureFormat::Rgba16Float,
                    view_dimension: wgpu::TextureViewDimension::D2,
                },
                count: None,
            }],
        });

        let bgl_vfd_str = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_str_out_bgl"),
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

        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl_out]);
        let layout_str = audio_group0.create_preset_pipeline_layout(device, &[&bgl_vfd_str]);

        let make_pipe = |label: &str, pl: &wgpu::PipelineLayout, src: &str| {
            let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some(label),
                source: wgpu::ShaderSource::Wgsl(src.into()),
            });
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(pl),
                module: &shader,
                entry_point: Some("main"),
                compilation_options: Default::default(),
                cache: None,
            })
        };

        let vfd_pipeline = make_pipe("vfd_compute", &layout, include_str!("../shaders/vfd_compute.wgsl"));
        let vfd_str_pipeline = make_pipe(
            "vfd_str_d2020",
            &layout_str,
            include_str!("../shaders/vfd_str_d2020.wgsl"),
        );
        let oel_pipeline = make_pipe("oel_compute", &layout, include_str!("../shaders/oel_compute.wgsl"));
        let crt_pipeline = make_pipe("crt_compute", &layout, include_str!("../shaders/crt_compute.wgsl"));

        let make_tex = |label: &str, w: u32, h: u32| {
            let tex = device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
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
            let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(label),
                layout: &bgl_out,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                }],
            });
            (tex, view, bg)
        };

        let (tex_vfd, view_vfd, bg_vfd) = make_tex("sonora_display_1024x256", DISP_W_VFD, DISP_H_VFD);
        let (tex_crt, view_crt, bg_crt) = make_tex("sonora_display_1024x512", DISP_W_VFD, DISP_H_CRT);

        let vfd_overlay_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_str_overlay_uniform"),
            size: std::mem::size_of::<VfdOverlayUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bg_vfd_str = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_str_bg"),
            layout: &bgl_vfd_str,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view_vfd),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: vfd_overlay_buf.as_entire_binding(),
                },
            ],
        });

        let vram_bytes = ((DISP_W_VFD * DISP_H_VFD) + (DISP_W_VFD * DISP_H_CRT)) as u64 * 8
            + std::mem::size_of::<VfdOverlayUniform>() as u64;

        Self {
            bgl_out,
            bgl_vfd_str,
            vfd_pipeline,
            vfd_str_pipeline,
            oel_pipeline,
            crt_pipeline,
            tex_vfd,
            view_vfd,
            bg_vfd,
            bg_vfd_str,
            vfd_overlay_buf,
            vfd_w: DISP_W_VFD,
            vfd_h: DISP_H_VFD,
            tex_crt,
            view_crt,
            bg_crt,
            crt_w: DISP_W_VFD,
            crt_h: DISP_H_CRT,
            peak_levels: [0.0; 7],
            peak_hold_timers: [0.0; 7],
            eq_targets_norm: [0.0; 7],
            dbfb_active: false,
            surround_active: false,
            master_volume_norm: 0.72,
            dsp_bypass: true,
            vfd_str_tuning: [0.38, 0.55, 0.35],
            vfd_str_energy: 0.0,
            silence_sec: 0.0,
            vram_bytes,
        }
    }

    pub fn ensure_resolution_for_kind(
        &mut self,
        device: &wgpu::Device,
        kind: HardwareDisplayKind,
        width: u32,
        height: u32,
    ) -> i64 {
        let w = width.max(320);
        let h = height.max(200);
        match kind {
            HardwareDisplayKind::CrtPhosphorScope => {
                if self.crt_w == w && self.crt_h == h {
                    return 0;
                }
                let old_bytes = (self.crt_w as u64) * (self.crt_h as u64) * 8;
                let (tex, view, new_bytes) =
                    controller::create_display_target(device, "sonora_display_crt_native", w, h);
                let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("sonora_display_crt_bg_native"),
                    layout: &self.bgl_out,
                    entries: &[wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&view),
                    }],
                });
                self.tex_crt = tex;
                self.view_crt = view;
                self.bg_crt = bg;
                self.crt_w = w;
                self.crt_h = h;
                let delta = new_bytes as i64 - old_bytes as i64;
                self.vram_bytes = (self.vram_bytes as i64 + delta).max(0) as u64;
                delta
            }
            HardwareDisplayKind::VfdCyanCoral
            | HardwareDisplayKind::VfdStrD2020
            | HardwareDisplayKind::OelDotMatrix => {
                if self.vfd_w == w && self.vfd_h == h {
                    return 0;
                }
                let old_bytes = (self.vfd_w as u64) * (self.vfd_h as u64) * 8;
                let (tex, view, new_bytes) =
                    controller::create_display_target(device, "sonora_display_vfd_native", w, h);
                let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("sonora_display_vfd_bg_native"),
                    layout: &self.bgl_out,
                    entries: &[wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&view),
                    }],
                });
                let bg_str = device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("sonora_vfd_str_bg_native"),
                    layout: &self.bgl_vfd_str,
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 0,
                            resource: wgpu::BindingResource::TextureView(&view),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: self.vfd_overlay_buf.as_entire_binding(),
                        },
                    ],
                });
                self.tex_vfd = tex;
                self.view_vfd = view;
                self.bg_vfd = bg;
                self.bg_vfd_str = bg_str;
                self.vfd_w = w;
                self.vfd_h = h;
                let delta = new_bytes as i64 - old_bytes as i64;
                self.vram_bytes = (self.vram_bytes as i64 + delta).max(0) as u64;
                delta
            }
            _ => 0,
        }
    }

    /// Shrinks shared display targets back to their compact default sizes when unloading presets.
    pub fn reset_default_resolutions(&mut self, device: &wgpu::Device) -> i64 {
        let mut delta = 0i64;
        if self.vfd_w != DISP_W_VFD || self.vfd_h != DISP_H_VFD {
            delta += self.ensure_resolution_for_kind(
                device,
                HardwareDisplayKind::VfdStrD2020,
                DISP_W_VFD,
                DISP_H_VFD,
            );
        }
        if self.crt_w != DISP_W_VFD || self.crt_h != DISP_H_CRT {
            delta += self.ensure_resolution_for_kind(
                device,
                HardwareDisplayKind::CrtPhosphorScope,
                DISP_W_VFD,
                DISP_H_CRT,
            );
        }
        delta
    }

    pub fn reset_vfd_str_params(&mut self) {
        self.vfd_str_tuning = [0.38, 0.55, 0.35];
    }

    pub fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                match id {
                    "phosphor_core" => self.vfd_str_tuning[0] = fin0(v).clamp(0.0, 1.0),
                    "graticule_exc" => self.vfd_str_tuning[1] = fin0(v).clamp(0.0, 1.0),
                    "anode_mesh" => self.vfd_str_tuning[2] = fin0(v).clamp(0.0, 1.0),
                    _ => {}
                }
            }
        }
    }

    pub fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("phosphor_core".into(), self.vfd_str_tuning[0]),
            ("graticule_exc".into(), self.vfd_str_tuning[1]),
            ("anode_mesh".into(), self.vfd_str_tuning[2]),
        ]
    }

    pub fn reset_state(&mut self) {
        self.peak_levels = [0.0; 7];
        self.peak_hold_timers = [0.0; 7];
        self.vfd_str_energy = 0.0;
        self.silence_sec = 0.0;
    }

    pub fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.06, 0.16, 0.55],
            color_power: [0.16, 0.92, 0.78, 0.06 + 0.58 * self.vfd_str_energy.clamp(0.0, 1.0)],
        }
    }

    pub fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.dbfb_active = state.dbfb_enabled;
        self.surround_active = state.soundfield.venue != SoundfieldVenue::Bypass;
        self.dsp_bypass = state.dsp_bypass;
        // Evaluate smooth 7-band EQ target pips from live 5-band parametric + 10-band graphic EQ
        for (i, &hz) in VFD_CENTERS_HZ.iter().enumerate() {
            let mut db = 0.0_f32;
            let log_f = hz.log2();
            for b in &state.parametric_eq_l {
                if b.gain_db.abs() > 1.0e-3 {
                    let dist_oct = (log_f - b.freq_hz.max(20.0).log2()).abs();
                    let w = (-dist_oct * dist_oct * (b.q.max(0.35) * 1.4)).exp();
                    db += b.gain_db * w;
                }
            }
            let g_idx = ((i as f32 / 6.0) * 9.0).round() as usize;
            db += state.graphic_eq_db[g_idx.min(9)] * 0.6;
            self.eq_targets_norm[i] = (fin0(db) / 12.0).clamp(-1.0, 1.0);
        }
    }

    pub fn update_vfd_str_uniform(&mut self, queue: &wgpu::Queue, snap: &AudioFrameSnapshot, dt_sec: f32) {
        let dt = dt_sec.clamp(0.0, 0.25);
        if controller::is_snapshot_silent(snap) {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }
        let mut e_sum = 0.0_f32;
        for i in 0..64 {
            let v = snap.bands_128_mid[i];
            if v.is_finite() {
                e_sum += v.clamp(0.0, 1.5);
            }
        }
        let target_e = (e_sum / 64.0).clamp(0.0, 1.0);
        self.vfd_str_energy =
            (self.vfd_str_energy + (target_e - self.vfd_str_energy) * 0.28).clamp(0.0, 1.0);

        for b in 0..7 {
            let cqt_start = b * 12;
            let mut band_e = 0.0_f32;
            for j in 0..12 {
                band_e = band_e.max(fin0(snap.cqt_84[(cqt_start + j).min(83)]));
            }
            let s128_i = (((b as f32 + 0.5) / 7.0) * 108.0).clamp(0.0, 127.0) as usize;
            let spec_v = fin0(snap.bands_128_mid[s128_i]);
            let level = (band_e * 0.96).max(spec_v * 0.88).clamp(0.0, 1.0);

            if level >= self.peak_levels[b] {
                self.peak_levels[b] = level;
                self.peak_hold_timers[b] = PEAK_HOLD_DURATION_SEC;
            } else if self.peak_hold_timers[b] > 0.0 {
                self.peak_hold_timers[b] = (self.peak_hold_timers[b] - dt).max(0.0);
            } else {
                self.peak_levels[b] = (self.peak_levels[b] - PEAK_DECAY_PER_SEC * dt).max(level);
            }
        }
        if self.silence_sec > 0.10 {
            let damp = (-dt / 0.040).exp();
            controller::damp_slice_f32(&mut self.peak_levels, damp);
            controller::damp_slice_f32(&mut self.peak_hold_timers, damp);
            self.vfd_str_energy *= damp;
            if self.vfd_str_energy < 1.0e-4 {
                self.vfd_str_energy = 0.0;
            }
        }

        let u = VfdOverlayUniform {
            eq_target_norm_7: [
                [
                    self.eq_targets_norm[0],
                    self.eq_targets_norm[1],
                    self.eq_targets_norm[2],
                    self.eq_targets_norm[3],
                ],
                [
                    self.eq_targets_norm[4],
                    self.eq_targets_norm[5],
                    self.eq_targets_norm[6],
                    0.0,
                ],
            ],
            peak_hold_7: [
                [
                    self.peak_levels[0],
                    self.peak_levels[1],
                    self.peak_levels[2],
                    self.peak_levels[3],
                ],
                [
                    self.peak_levels[4],
                    self.peak_levels[5],
                    self.peak_levels[6],
                    0.0,
                ],
            ],
            status_flags: [
                if self.dbfb_active { 1.0 } else { 0.0 },
                if self.surround_active { 1.0 } else { 0.0 },
                self.master_volume_norm.clamp(0.0, 1.0),
                if self.dsp_bypass { 1.0 } else { 0.0 },
            ],
            tuning: [
                self.vfd_str_tuning[0],
                self.vfd_str_tuning[1],
                self.vfd_str_tuning[2],
                0.0,
            ],
        };
        queue.write_buffer(&self.vfd_overlay_buf, 0, bytemuck::bytes_of(&u));
    }

    pub fn active_view(&self, kind: HardwareDisplayKind) -> &wgpu::TextureView {
        match kind {
            HardwareDisplayKind::CrtPhosphorScope => &self.view_crt,
            _ => &self.view_vfd,
        }
    }

    pub fn dispatch(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        kind: HardwareDisplayKind,
    ) {
        let (pipeline, bg, w, h) = match kind {
            HardwareDisplayKind::None
            | HardwareDisplayKind::MiniMetersQuad
            | HardwareDisplayKind::VfdTaE1000Esd
            | HardwareDisplayKind::VfdTaE2000Esd
            | HardwareDisplayKind::VfdStrD1011S
            | HardwareDisplayKind::VfdStrAv850
            | HardwareDisplayKind::VfdSeq333Es
            | HardwareDisplayKind::VfdSeq711
            | HardwareDisplayKind::VfdSeq411
            | HardwareDisplayKind::VfdMhc99Es
            | HardwareDisplayKind::VfdTechnicsGe90
            | HardwareDisplayKind::VfdCarSonyXe744
            | HardwareDisplayKind::VfdCarSonyXe90Mk2
            | HardwareDisplayKind::VfdCarAlpine3331
            | HardwareDisplayKind::VfdCarPioneerCarrozzeria
            | HardwareDisplayKind::OelCarPioneerDehP8600
            | HardwareDisplayKind::OelCarPioneerP99Rs
            | HardwareDisplayKind::VfdCarSonyBlackPanel
            | HardwareDisplayKind::VfdCarSonyXrC900
            | HardwareDisplayKind::VfdCarAlpine7909Stack
            | HardwareDisplayKind::OelCarAlpineCda9887
            | HardwareDisplayKind::VfdCarSonyCdxM8800
            | HardwareDisplayKind::OledCarSonyXav9500Es
            | HardwareDisplayKind::VfdCarSonyXe8Mk2
            | HardwareDisplayKind::VfdCarSonyXplodM630
            | HardwareDisplayKind::VfdCarAlpineCda7930
            | HardwareDisplayKind::OelCarPioneerDehP9400Mp
            | HardwareDisplayKind::PictCarJvcKameleon
            | HardwareDisplayKind::FlCarKenwoodKdcX969
            | HardwareDisplayKind::VfdCarEclipseCd8455
            | HardwareDisplayKind::LedCarAudioControlEqs
            | HardwareDisplayKind::VfdCarJdmTower
            | HardwareDisplayKind::TftAuto8R34Mfd
            | HardwareDisplayKind::VfdWanganCockpit2Din
            | HardwareDisplayKind::DpxTektronixRsa5126B
            | HardwareDisplayKind::RgbPioneerClubDeck
            | HardwareDisplayKind::SdrPanadapterWaterfall
            | HardwareDisplayKind::OpticHarmonicSpiral
            | HardwareDisplayKind::MasteringTonalBalance
            | HardwareDisplayKind::MasteringLoudnessRadar
            | HardwareDisplayKind::MasteringLogSpectrogram
            | HardwareDisplayKind::MasteringMsVectorscope
            | HardwareDisplayKind::MasteringMultibandCorrelometer
            | HardwareDisplayKind::HarmonicEulerTonnetz
            | HardwareDisplayKind::RtaGlacier64Prism
            | HardwareDisplayKind::RtaTungsten48Tube
            | HardwareDisplayKind::RtaObsidianSpline
            | HardwareDisplayKind::RtaPrismSilk
            | HardwareDisplayKind::RtaDieterBraun31
            | HardwareDisplayKind::RtaClassicHifiVfd24
            | HardwareDisplayKind::RtaHorizonLine
            | HardwareDisplayKind::RtaVelvetPulse
            | HardwareDisplayKind::RtaBlueprint
            | HardwareDisplayKind::RtaLiquidSilk
            | HardwareDisplayKind::RtaRidgeHorizon
            | HardwareDisplayKind::ScopePolarStereo
            | HardwareDisplayKind::ScopeBifrostPrism
            | HardwareDisplayKind::ScopeStereoCascade
            | HardwareDisplayKind::ScopePhosphorP31
            | HardwareDisplayKind::ScopeSolarisCorona
            | HardwareDisplayKind::ScopeDeepCurrent
            | HardwareDisplayKind::ScopeOrbitalHalo
            | HardwareDisplayKind::ScopeEmberGlow
            | HardwareDisplayKind::ScopeMelodicBloom
            | HardwareDisplayKind::NdspStems
            | HardwareDisplayKind::NdspWaterfall
            | HardwareDisplayKind::NdspOvertones
            | HardwareDisplayKind::NdspIso226
            | HardwareDisplayKind::NdspTransient
            | HardwareDisplayKind::SonyUp897Thermal
            | HardwareDisplayKind::SansuiSe9Servo
            | HardwareDisplayKind::TechnicsSh8066Touch
            | HardwareDisplayKind::KlarkDn60Rt60
            | HardwareDisplayKind::SonyRollyKinetic
            | HardwareDisplayKind::FluidMatrixRta
            | HardwareDisplayKind::KineticFlipdotRta
            | HardwareDisplayKind::PhysUltrasonicLevitator
            | HardwareDisplayKind::OpticsFiberMagiceye
            | HardwareDisplayKind::VoxelPulseVoid
            | HardwareDisplayKind::VoxelNoirShadowbox
            | HardwareDisplayKind::VoxelHorizonMirror
            | HardwareDisplayKind::VoxelCrystalStrata
            | HardwareDisplayKind::PcbEnigBusRta
            | HardwareDisplayKind::PcbKaptonFlexAsic
            | HardwareDisplayKind::CausticGraniteRiver
            | HardwareDisplayKind::CausticBorosilicateOrgan
            | HardwareDisplayKind::NatureBasaltMagma
            | HardwareDisplayKind::NatureOnyxVein
            | HardwareDisplayKind::NatureBiolumBark
            | HardwareDisplayKind::VuTaN77Es => return,
            HardwareDisplayKind::VfdCyanCoral => {
                (&self.vfd_pipeline, &self.bg_vfd, self.vfd_w, self.vfd_h)
            }
            HardwareDisplayKind::VfdStrD2020 => {
                (&self.vfd_str_pipeline, &self.bg_vfd_str, self.vfd_w, self.vfd_h)
            }
            HardwareDisplayKind::OelDotMatrix => {
                (&self.oel_pipeline, &self.bg_vfd, self.vfd_w, self.vfd_h)
            }
            HardwareDisplayKind::CrtPhosphorScope => {
                (&self.crt_pipeline, &self.bg_crt, self.crt_w, self.crt_h)
            }
        };
        let _ = (&self.bgl_out, &self.tex_vfd, &self.tex_crt);
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_display_compute_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, bg, &[]);
        pass.dispatch_workgroups(w.div_ceil(16), h.div_ceil(16), 1);
    }
}

#[cfg(test)]
mod tests {
    const COHORT_A_SHADERS: [(&str, &str); 23] = [
        ("vfd_str_d2020.wgsl", include_str!("../shaders/vfd_str_d2020.wgsl")),
        ("minimeters_compute.wgsl", include_str!("../shaders/minimeters_compute.wgsl")),
        ("sanctuary.wgsl", include_str!("../shaders/sanctuary.wgsl")),
        ("sanctuary_motes_cs.wgsl", include_str!("../shaders/sanctuary_motes_cs.wgsl")),
        ("vfd_ta_e1000.wgsl", include_str!("../shaders/vfd_ta_e1000.wgsl")),
        ("vfd_ta_e2000.wgsl", include_str!("../shaders/vfd_ta_e2000.wgsl")),
        ("vfd_str_d1011s.wgsl", include_str!("../shaders/vfd_str_d1011s.wgsl")),
        ("vfd_str_av850.wgsl", include_str!("../shaders/vfd_str_av850.wgsl")),
        ("vfd_seq_333.wgsl", include_str!("../shaders/vfd_seq_333.wgsl")),
        ("vfd_seq_711.wgsl", include_str!("../shaders/vfd_seq_711.wgsl")),
        ("vfd_seq_411.wgsl", include_str!("../shaders/vfd_seq_411.wgsl")),
        ("vfd_mhc_99es.wgsl", include_str!("../shaders/vfd_mhc_99es.wgsl")),
        ("vfd_technics_ge90.wgsl", include_str!("../shaders/vfd_technics_ge90.wgsl")),
        ("vfd_car_sony_xe744.wgsl", include_str!("../shaders/vfd_car_sony_xe744.wgsl")),
        ("vfd_car_sony_xe90mk2.wgsl", include_str!("../shaders/vfd_car_sony_xe90mk2.wgsl")),
        ("vfd_car_alpine_3331.wgsl", include_str!("../shaders/vfd_car_alpine_3331.wgsl")),
        ("vfd_car_pioneer_carrozzeria.wgsl", include_str!("../shaders/vfd_car_pioneer_carrozzeria.wgsl")),
        ("oel_car_pioneer_p8600.wgsl", include_str!("../shaders/oel_car_pioneer_p8600.wgsl")),
        ("oel_car_pioneer_p99rs.wgsl", include_str!("../shaders/oel_car_pioneer_p99rs.wgsl")),
        ("vfd_car_sony_blackpanel.wgsl", include_str!("../shaders/vfd_car_sony_blackpanel.wgsl")),
        ("vfd_car_sony_xr_c900.wgsl", include_str!("../shaders/vfd_car_sony_xr_c900.wgsl")),
        ("vfd_car_alpine_7909.wgsl", include_str!("../shaders/vfd_car_alpine_7909.wgsl")),
        ("vfd_car_sony_cdx_m8800.wgsl", include_str!("../shaders/vfd_car_sony_cdx_m8800.wgsl")),
    ];

    const COHORT_B_SHADERS: [(&str, &str); 22] = [
        ("oled_car_sony_xav9500es.wgsl", include_str!("../shaders/oled_car_sony_xav9500es.wgsl")),
        ("vfd_car_sony_xe8mk2.wgsl", include_str!("../shaders/vfd_car_sony_xe8mk2.wgsl")),
        ("vfd_car_sony_xplod_m630.wgsl", include_str!("../shaders/vfd_car_sony_xplod_m630.wgsl")),
        ("vfd_car_alpine_cda7930.wgsl", include_str!("../shaders/vfd_car_alpine_cda7930.wgsl")),
        ("oel_car_pioneer_deh_p9400mp.wgsl", include_str!("../shaders/oel_car_pioneer_deh_p9400mp.wgsl")),
        ("pict_car_jvc_kameleon.wgsl", include_str!("../shaders/pict_car_jvc_kameleon.wgsl")),
        ("fl_car_kenwood_kdc_x969.wgsl", include_str!("../shaders/fl_car_kenwood_kdc_x969.wgsl")),
        ("vfd_car_eclipse_cd8455.wgsl", include_str!("../shaders/vfd_car_eclipse_cd8455.wgsl")),
        ("led_car_audiocontrol_eqs.wgsl", include_str!("../shaders/led_car_audiocontrol_eqs.wgsl")),
        ("vfd_car_jdm_tower.wgsl", include_str!("../shaders/vfd_car_jdm_tower.wgsl")),
        ("tft_auto8_r34mfd.wgsl", include_str!("../shaders/tft_auto8_r34mfd.wgsl")),
        ("vfd_cin3d_wangan_cockpit.wgsl", include_str!("../shaders/vfd_cin3d_wangan_cockpit.wgsl")),
        ("wangan.wgsl", include_str!("../shaders/wangan.wgsl")),
        ("dpx_tektronix_rsa5126b.wgsl", include_str!("../shaders/dpx_tektronix_rsa5126b.wgsl")),
        ("rgb_pioneer_club_deck.wgsl", include_str!("../shaders/rgb_pioneer_club_deck.wgsl")),
        ("sdr_panadapter_waterfall.wgsl", include_str!("../shaders/sdr_panadapter_waterfall.wgsl")),
        ("optic_harmonic_spiral.wgsl", include_str!("../shaders/optic_harmonic_spiral.wgsl")),
        ("mastering_tonal_balance.wgsl", include_str!("../shaders/mastering_tonal_balance.wgsl")),
        ("mastering_loudness_radar.wgsl", include_str!("../shaders/mastering_loudness_radar.wgsl")),
        ("mastering_log_spectrogram.wgsl", include_str!("../shaders/mastering_log_spectrogram.wgsl")),
        ("mastering_multiband_correlometer.wgsl", include_str!("../shaders/mastering_multiband_correlometer.wgsl")),
        ("harmonic_euler_tonnetz.wgsl", include_str!("../shaders/harmonic_euler_tonnetz.wgsl")),
    ];

    const WAVE20_SHADERS: [(&str, &str); 4] = [
        ("fluid_matrix_rta.wgsl", include_str!("../shaders/fluid_matrix_rta.wgsl")),
        ("kinetic_flipdot_rta.wgsl", include_str!("../shaders/kinetic_flipdot_rta.wgsl")),
        ("phys_ultrasonic_levitator.wgsl", include_str!("../shaders/phys_ultrasonic_levitator.wgsl")),
        ("optics_fiber_magiceye.wgsl", include_str!("../shaders/optics_fiber_magiceye.wgsl")),
    ];

    const WAVE21_SHADERS: [(&str, &str); 6] = [
        ("voxel_pulse_void.wgsl", include_str!("../shaders/voxel_pulse_void.wgsl")),
        ("voxel_noir_shadowbox.wgsl", include_str!("../shaders/voxel_noir_shadowbox.wgsl")),
        ("voxel_horizon_mirror.wgsl", include_str!("../shaders/voxel_horizon_mirror.wgsl")),
        ("voxel_crystal_strata.wgsl", include_str!("../shaders/voxel_crystal_strata.wgsl")),
        ("pcb_enig_bus_rta.wgsl", include_str!("../shaders/pcb_enig_bus_rta.wgsl")),
        ("pcb_kapton_flex_asic.wgsl", include_str!("../shaders/pcb_kapton_flex_asic.wgsl")),
    ];

    const WAVE22_SHADERS: [(&str, &str); 5] = [
        ("caustic_granite_river.wgsl", include_str!("../shaders/caustic_granite_river.wgsl")),
        ("caustic_borosilicate_organ.wgsl", include_str!("../shaders/caustic_borosilicate_organ.wgsl")),
        ("nature_basalt_magma.wgsl", include_str!("../shaders/nature_basalt_magma.wgsl")),
        ("nature_onyx_vein.wgsl", include_str!("../shaders/nature_onyx_vein.wgsl")),
        ("nature_biolum_bark.wgsl", include_str!("../shaders/nature_biolum_bark.wgsl")),
    ];

    const RESERVED_WGSL_IDS: &[&str] = &[
        "sample", "target", "filter", "mod", "ref", "type", "move", "self", "super", "box",
        "final", "macro", "match", "override", "priv", "typeof", "unsized", "virtual", "yield",
        "abstract",
    ];

    fn assert_no_reserved_word_bindings(shaders: &[(&str, &str)]) {
        for &(name, src) in shaders {
            for line in src.lines() {
                let code = line.split("//").next().unwrap_or("").trim();
                for kw in ["let ", "var ", "fn "] {
                    if let Some(rest) = code.strip_prefix(kw) {
                        let ident: String = rest
                            .chars()
                            .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
                            .collect();
                        assert!(
                            !RESERVED_WGSL_IDS.contains(&ident.as_str()),
                            "{name}: WGSL reserved word used as binding/fn identifier `{ident}` in `{code}`"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn cohort_a_wgsl_has_zero_reserved_word_bindings() {
        assert_no_reserved_word_bindings(&COHORT_A_SHADERS);
    }

    #[test]
    fn cohort_b_wgsl_has_zero_reserved_word_bindings() {
        assert_no_reserved_word_bindings(&COHORT_B_SHADERS);
    }

    #[test]
    fn wave20_wgsl_has_zero_reserved_word_bindings() {
        assert_no_reserved_word_bindings(&WAVE20_SHADERS);
    }

    #[test]
    fn wave21_wgsl_has_zero_reserved_word_bindings() {
        assert_no_reserved_word_bindings(&WAVE21_SHADERS);
    }

    const PASS2_TA_N77ES_SHADERS: [(&str, &str); 2] = [
        ("vu_ta_n77es.wgsl", include_str!("../shaders/vu_ta_n77es.wgsl")),
        (
            "faceplate_sony_ta_n77es.wgsl",
            include_str!("../shaders/faceplate_sony_ta_n77es.wgsl"),
        ),
    ];

    const PASS3_SEQ_711_SHADERS: [(&str, &str); 2] = [
        ("vfd_seq_711.wgsl", include_str!("../shaders/vfd_seq_711.wgsl")),
        (
            "faceplate_sony_seq_711.wgsl",
            include_str!("../shaders/faceplate_sony_seq_711.wgsl"),
        ),
    ];

    const PASS4_SH_8066_SHADERS: [(&str, &str); 2] = [
        ("vfd_sh_8066.wgsl", include_str!("../shaders/vfd_sh_8066.wgsl")),
        (
            "faceplate_technics_sh_8066.wgsl",
            include_str!("../shaders/faceplate_technics_sh_8066.wgsl"),
        ),
    ];

    const PASS6_KLARK_DN60_SHADERS: [(&str, &str); 2] = [
        ("led_klark_dn60.wgsl", include_str!("../shaders/led_klark_dn60.wgsl")),
        (
            "faceplate_klark_dn60.wgsl",
            include_str!("../shaders/faceplate_klark_dn60.wgsl"),
        ),
    ];

    const PASS7_PIONEER_P99RS_SHADERS: [(&str, &str); 2] = [
        ("oel_pioneer_p99rs.wgsl", include_str!("../shaders/oel_pioneer_p99rs.wgsl")),
        (
            "faceplate_pioneer_p99rs.wgsl",
            include_str!("../shaders/faceplate_pioneer_p99rs.wgsl"),
        ),
    ];

    const PASS8_ALPINE_CDA9887_SHADERS: [(&str, &str); 2] = [
        (
            "biolite_alpine_cda9887.wgsl",
            include_str!("../shaders/biolite_alpine_cda9887.wgsl"),
        ),
        (
            "faceplate_alpine_cda_9887.wgsl",
            include_str!("../shaders/faceplate_alpine_cda_9887.wgsl"),
        ),
    ];

    #[test]
    fn wave22_wgsl_has_zero_reserved_word_bindings() {
        assert_no_reserved_word_bindings(&WAVE22_SHADERS);
    }

    #[test]
    fn pass2_ta_n77es_wgsl_has_zero_reserved_word_bindings() {
        assert_no_reserved_word_bindings(&PASS2_TA_N77ES_SHADERS);
    }

    #[test]
    fn pass3_seq_711_wgsl_has_zero_reserved_word_bindings() {
        assert_no_reserved_word_bindings(&PASS3_SEQ_711_SHADERS);
    }

    #[test]
    fn pass4_sh_8066_wgsl_has_zero_reserved_word_bindings() {
        assert_no_reserved_word_bindings(&PASS4_SH_8066_SHADERS);
    }

    #[test]
    fn pass6_klark_dn60_wgsl_has_zero_reserved_word_bindings() {
        assert_no_reserved_word_bindings(&PASS6_KLARK_DN60_SHADERS);
    }

    #[test]
    fn pass7_pioneer_p99rs_wgsl_has_zero_reserved_word_bindings() {
        assert_no_reserved_word_bindings(&PASS7_PIONEER_P99RS_SHADERS);
    }

    #[test]
    fn pass8_alpine_cda9887_wgsl_has_zero_reserved_word_bindings() {
        assert_no_reserved_word_bindings(&PASS8_ALPINE_CDA9887_SHADERS);
    }

    const PASS_E1_GONIOMETER_SHADERS: [(&str, &str); 2] = [
        ("goniometer_compute.wgsl", include_str!("../shaders/goniometer_compute.wgsl")),
        ("goniometer_view.wgsl", include_str!("../shaders/goniometer_view.wgsl")),
    ];

    #[test]
    fn pass_e1_goniometer_wgsl_has_zero_reserved_word_bindings() {
        assert_no_reserved_word_bindings(&PASS_E1_GONIOMETER_SHADERS);
    }
}
