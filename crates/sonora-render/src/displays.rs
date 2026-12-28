use sonora_core::HardwareDisplayKind;

use crate::audio_gpu::AudioGroup0Resources;

pub const DISP_W_VFD: u32 = 1024;
pub const DISP_H_VFD: u32 = 256;
pub const DISP_H_CRT: u32 = 512;

/// Dispatches compact hardware display `@compute` shaders (`vfd_compute`, `oel_compute`, `crt_compute`)
/// into an `Rgba16Float` texture bound onto `Display_*` `.glb` meshes.
pub struct HardwareDisplayCompute {
    bgl_out: wgpu::BindGroupLayout,
    vfd_pipeline: wgpu::ComputePipeline,
    oel_pipeline: wgpu::ComputePipeline,
    crt_pipeline: wgpu::ComputePipeline,
    tex_vfd: wgpu::Texture,
    pub view_vfd: wgpu::TextureView,
    bg_vfd: wgpu::BindGroup,
    tex_crt: wgpu::Texture,
    pub view_crt: wgpu::TextureView,
    bg_crt: wgpu::BindGroup,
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

        let make_pipe = |label: &str, src: &str| {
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

        let vfd_pipeline = make_pipe("vfd_compute", include_str!("shaders/vfd_compute.wgsl"));
        let oel_pipeline = make_pipe("oel_compute", include_str!("shaders/oel_compute.wgsl"));
        let crt_pipeline = make_pipe("crt_compute", include_str!("shaders/crt_compute.wgsl"));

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
            tex_crt,
            view_crt,
            bg_crt,
            vram_bytes,
        }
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
            HardwareDisplayKind::None => return,
            HardwareDisplayKind::VfdCyanCoral => {
                (&self.vfd_pipeline, &self.bg_vfd, DISP_W_VFD, DISP_H_VFD)
            }
            HardwareDisplayKind::OelDotMatrix => {
                (&self.oel_pipeline, &self.bg_vfd, DISP_W_VFD, DISP_H_VFD)
            }
            HardwareDisplayKind::CrtPhosphorScope => {
                (&self.crt_pipeline, &self.bg_crt, DISP_W_VFD, DISP_H_CRT)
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
