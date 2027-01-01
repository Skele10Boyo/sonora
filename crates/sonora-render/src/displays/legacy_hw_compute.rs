use sonora_core::{AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{self, DiegeticBounceLight};

pub const DISP_W_VFD: u32 = 64;
pub const DISP_H_VFD: u32 = 64;
pub const DISP_H_CRT: u32 = 64;

/// Dispatches compact legacy hardware display `@compute` shaders (`vfd_compute`,
/// `oel_compute`, `crt_compute`) into an `Rgba16Float` texture for `F3_DIAGNOSTIC_*` presets.
pub struct HardwareDisplayCompute {
    bgl_out: wgpu::BindGroupLayout,
    vfd_pipeline: wgpu::ComputePipeline,
    oel_pipeline: wgpu::ComputePipeline,
    crt_pipeline: wgpu::ComputePipeline,
    tex_vfd: wgpu::Texture,
    pub view_vfd: wgpu::TextureView,
    bg_vfd: wgpu::BindGroup,
    vfd_w: u32,
    vfd_h: u32,
    tex_crt: wgpu::Texture,
    pub view_crt: wgpu::TextureView,
    bg_crt: wgpu::BindGroup,
    crt_w: u32,
    crt_h: u32,
    pub master_volume_norm: f32,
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

        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl_out]);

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

        let vram_bytes = ((DISP_W_VFD * DISP_H_VFD) + (DISP_W_VFD * DISP_H_CRT)) as u64 * 8;

        Self {
            bgl_out,
            vfd_pipeline,
            oel_pipeline,
            crt_pipeline,
            tex_vfd,
            view_vfd,
            bg_vfd,
            vfd_w: DISP_W_VFD,
            vfd_h: DISP_H_VFD,
            tex_crt,
            view_crt,
            bg_crt,
            crt_w: DISP_W_VFD,
            crt_h: DISP_H_CRT,
            master_volume_norm: 0.72,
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
            HardwareDisplayKind::VfdCyanCoral | HardwareDisplayKind::OelDotMatrix => {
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
                self.tex_vfd = tex;
                self.view_vfd = view;
                self.bg_vfd = bg;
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
                HardwareDisplayKind::VfdCyanCoral,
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

    pub fn apply_preset_params(&mut self, _params: &[(&str, PresetParamValue)]) {}

    pub fn reset_state(&mut self) {}

    pub fn sync_dsp_state(&mut self, _state: &DspChainState) {}

    pub fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight::default()
    }

    pub fn debug_param_summary(&self) -> Vec<(String, f32)> {
        Vec::new()
    }

    pub fn update_uniform(&mut self, _queue: &wgpu::Queue, _snap: &AudioFrameSnapshot, _dt_sec: f32) {}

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
            HardwareDisplayKind::VfdCyanCoral => {
                (&self.vfd_pipeline, &self.bg_vfd, self.vfd_w, self.vfd_h)
            }
            HardwareDisplayKind::OelDotMatrix => {
                (&self.oel_pipeline, &self.bg_vfd, self.vfd_w, self.vfd_h)
            }
            HardwareDisplayKind::CrtPhosphorScope => {
                (&self.crt_pipeline, &self.bg_crt, self.crt_w, self.crt_h)
            }
            _ => return,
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
