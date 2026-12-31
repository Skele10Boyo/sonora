use std::sync::atomic::{AtomicU64, Ordering};

use bytemuck::{Pod, Zeroable};
use half::f16;
use wgpu::util::DeviceExt;

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
struct BloomParams {
    mode: u32,
    threshold: f32,
    intensity: f32,
    knee_width: f32,
}

/// Paper-white multiplier for Windows 11 scRGB linear output (`1.0 scRGB = 80 nits`, `2.5 = 200 nits`).
pub const SCRGB_SDR_WHITE_SCALE: f32 = 2.5;

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
struct ToneParams {
    bloom_strength: f32,
    exposure: f32,
    out_w: f32,
    out_h: f32,
    hdr_output_mode: u32,
    sdr_white_scale: f32,
    _pad0: u32,
    _pad1: u32,
}

/// CPU mirror of `scrgb_extended_linear_hdr` in `tonemap.wgsl` / `kawase.wgsl`.
pub fn scrgb_tonemap_cpu(x: [f32; 3], sdr_white_scale: f32) -> [f32; 3] {
    let sx = x[0].max(0.0);
    let sy = x[1].max(0.0);
    let sz = x[2].max(0.0);
    let mx = sx.max(sy).max(sz);
    if mx <= 1.15 {
        return [sx * sdr_white_scale, sy * sdr_white_scale, sz * sdr_white_scale];
    }
    let base = 1.15 * sdr_white_scale;
    let peak_cap = 4.20 * sdr_white_scale;
    let mapped_mx = base + (peak_cap - base) * (1.0 - (-(mx - 1.15) * 1.10).exp());
    let scale = mapped_mx / mx;
    [sx * scale, sy * scale, sz * scale]
}

/// HDR post-processing pipeline:
/// 1. IEEE-754 bit-level `hdr_sanitize.wgsl` (`NaN`/`±Inf`/subnormal -> `0.0`, clamp `[0, 64]`)
/// 2. Half-res selective HDR bloom (`threshold = 1.15`, tight knee `1.15..1.45`)
/// 3. ACES Filmic tone mapping + triangular blue-noise dithering to output target format
/// 4. Optional 2-pass Dual-Kawase optical bokeh backdrop (`kawase.wgsl`, active only when a drawer is open)
pub struct PostChain {
    sanitize_bgl: wgpu::BindGroupLayout,
    sanitize_pipe: wgpu::ComputePipeline,
    bloom_bgl: wgpu::BindGroupLayout,
    bloom_pipe: wgpu::ComputePipeline,
    tone_bgl: wgpu::BindGroupLayout,
    tone_pipe: wgpu::RenderPipeline,
    kawase_down_pipe: wgpu::RenderPipeline,
    kawase_up_pipe: wgpu::RenderPipeline,
    kawase_active: bool,
    next_target_gen: AtomicU64,
    lin_sampler: wgpu::Sampler,
    tone_uniform: wgpu::Buffer,
    output_format: wgpu::TextureFormat,
}

pub struct PostTargets {
    pub generation: u64,
    pub width: u32,
    pub height: u32,
    pub msaa_samples: u32,
    pub need_depth: bool,
    pub hdr_raw_tex: wgpu::Texture,
    pub hdr_raw_view: wgpu::TextureView,
    pub hdr_msaa_view: Option<wgpu::TextureView>,
    pub depth_view: wgpu::TextureView,
    pub hdr_clean_tex: wgpu::Texture,
    pub hdr_clean_view: wgpu::TextureView,
    pub sanitize_bg: wgpu::BindGroup,
    pub bloom_views: Vec<wgpu::TextureView>,
    pub bloom_bgs: Vec<wgpu::BindGroup>,
    pub bloom_uniforms: Vec<wgpu::Buffer>,
    pub tone_bg: wgpu::BindGroup,
    pub kawase_half_tex: wgpu::Texture,
    pub kawase_half_view: wgpu::TextureView,
    pub kawase_quarter_tex: wgpu::Texture,
    pub kawase_quarter_view: wgpu::TextureView,
    pub kawase_up_bg: wgpu::BindGroup,
    pub vram_bytes: u64,
}

impl PostChain {
    pub fn new(device: &wgpu::Device, output_format: wgpu::TextureFormat) -> Self {
        let sanitize_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_hdr_sanitize_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
            ],
        });
        let sanitize_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hdr_sanitize_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/hdr_sanitize.wgsl").into()),
        });
        let sanitize_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_hdr_sanitize_pl"),
            bind_group_layouts: &[Some(&sanitize_bgl)],
            immediate_size: 0,
        });
        let sanitize_pipe = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_hdr_sanitize_pipe"),
            layout: Some(&sanitize_layout),
            module: &sanitize_shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });

        let bloom_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_bloom_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
            ],
        });
        let bloom_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("bloom_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/bloom.wgsl").into()),
        });
        let bloom_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_bloom_pl"),
            bind_group_layouts: &[Some(&bloom_bgl)],
            immediate_size: 0,
        });
        let bloom_pipe = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_bloom_pipe"),
            layout: Some(&bloom_layout),
            module: &bloom_shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });

        let tone_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_tonemap_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let tone_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("tonemap_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/tonemap.wgsl").into()),
        });
        let tone_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_tonemap_pl"),
            bind_group_layouts: &[Some(&tone_bgl)],
            immediate_size: 0,
        });
        let tone_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_tonemap_pipe"),
            layout: Some(&tone_layout),
            vertex: wgpu::VertexState {
                module: &tone_shader,
                entry_point: Some("vs_main"),
                compilation_options: Default::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &tone_shader,
                entry_point: Some("fs_main"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: output_format,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });

        let kawase_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("kawase_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/kawase.wgsl").into()),
        });
        let kawase_down_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_kawase_down_pipe"),
            layout: Some(&tone_layout),
            vertex: wgpu::VertexState {
                module: &kawase_shader,
                entry_point: Some("vs_main"),
                compilation_options: Default::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &kawase_shader,
                entry_point: Some("fs_downsample"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: output_format,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });
        let kawase_up_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_kawase_up_pipe"),
            layout: Some(&tone_layout),
            vertex: wgpu::VertexState {
                module: &kawase_shader,
                entry_point: Some("vs_main"),
                compilation_options: Default::default(),
                buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &kawase_shader,
                entry_point: Some("fs_upsample"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: output_format,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });

        let lin_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_post_lin_sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });

        let is_scrgb_hdr = output_format == wgpu::TextureFormat::Rgba16Float;
        let tone_uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_tone_uniform"),
            contents: bytemuck::bytes_of(&ToneParams {
                bloom_strength: 0.34,
                exposure: 1.0,
                out_w: 0.0,
                out_h: 0.0,
                hdr_output_mode: u32::from(is_scrgb_hdr),
                sdr_white_scale: if is_scrgb_hdr { SCRGB_SDR_WHITE_SCALE } else { 1.0 },
                _pad0: 0,
                _pad1: 0,
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        Self {
            sanitize_bgl,
            sanitize_pipe,
            bloom_bgl,
            bloom_pipe,
            tone_bgl,
            tone_pipe,
            kawase_down_pipe,
            kawase_up_pipe,
            kawase_active: false,
            next_target_gen: AtomicU64::new(1),
            lin_sampler,
            tone_uniform,
            output_format,
        }
    }

    pub fn output_format(&self) -> wgpu::TextureFormat {
        self.output_format
    }

    pub fn set_kawase_active(&mut self, active: bool) {
        self.kawase_active = active;
    }

    pub fn kawase_active(&self) -> bool {
        self.kawase_active
    }

    pub fn create_targets(
        &self,
        device: &wgpu::Device,
        width: u32,
        height: u32,
        msaa_samples: u32,
        bloom_mips: usize,
    ) -> PostTargets {
        self.create_targets_with_depth(device, width, height, msaa_samples, bloom_mips, true)
    }

    pub fn create_targets_with_depth(
        &self,
        device: &wgpu::Device,
        width: u32,
        height: u32,
        msaa_samples: u32,
        bloom_mips: usize,
        need_depth: bool,
    ) -> PostTargets {
        let w = width.max(16);
        let h = height.max(16);
        let mut vram_bytes = 0u64;

        let hdr_raw_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_hdr_raw"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                | wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let hdr_raw_view = hdr_raw_tex.create_view(&wgpu::TextureViewDescriptor::default());
        vram_bytes += (w * h) as u64 * 8;

        let hdr_msaa_view = if msaa_samples > 1 {
            let t = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("sonora_hdr_msaa"),
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: msaa_samples,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba16Float,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
                texture_binding_view_dimension: None,
            });
            vram_bytes += (w * h) as u64 * 8 * msaa_samples as u64;
            Some(t.create_view(&wgpu::TextureViewDescriptor::default()))
        } else {
            None
        };

        let (depth_w, depth_h) = if need_depth { (w, h) } else { (1, 1) };
        let depth_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_hdr_depth"),
            size: wgpu::Extent3d {
                width: depth_w,
                height: depth_h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: msaa_samples,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth24Plus,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let depth_view = depth_tex.create_view(&wgpu::TextureViewDescriptor::default());
        vram_bytes += (depth_w * depth_h) as u64 * 4 * msaa_samples as u64;

        let hdr_clean_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_hdr_clean"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::STORAGE_BINDING
                | wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let hdr_clean_view = hdr_clean_tex.create_view(&wgpu::TextureViewDescriptor::default());
        vram_bytes += (w * h) as u64 * 8;

        let sanitize_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_hdr_sanitize_bg"),
            layout: &self.sanitize_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&hdr_raw_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&hdr_clean_view),
                },
            ],
        });

        // In 2D mode tonemap.wgsl only samples bloom_views[0] (half-res tight phosphor halo),
        // saving unused mip VRAM and eliminating dead compute dispatches at 5K/8K.
        let eff_bloom_mips = if need_depth {
            bloom_mips
        } else {
            bloom_mips.min(1)
        };
        let mut bloom_views = Vec::with_capacity(eff_bloom_mips);
        let mut bloom_bgs = Vec::with_capacity(eff_bloom_mips);
        let mut bloom_uniforms = Vec::with_capacity(eff_bloom_mips);
        let mut bw = (w / 2).max(16);
        let mut bh = (h / 2).max(16);

        for mip in 0..eff_bloom_mips {
            let tex = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("sonora_bloom_mip"),
                size: wgpu::Extent3d {
                    width: bw,
                    height: bh,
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
            vram_bytes += (bw * bh) as u64 * 8;
            let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
            let ub = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sonora_bloom_uniform"),
                contents: bytemuck::bytes_of(&BloomParams {
                    mode: if mip == 0 { 0 } else { 1 },
                    threshold: 1.15,
                    intensity: if mip == 0 { 0.72 } else { 1.0 },
                    knee_width: 0.30,
                }),
                usage: wgpu::BufferUsages::UNIFORM,
            });
            let src_view = if mip == 0 {
                &hdr_clean_view
            } else {
                &bloom_views[mip - 1]
            };
            let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("sonora_bloom_bg"),
                layout: &self.bloom_bgl,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: ub.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(src_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::Sampler(&self.lin_sampler),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&view),
                    },
                ],
            });
            bloom_views.push(view);
            bloom_bgs.push(bg);
            bloom_uniforms.push(ub);
            bw = (bw / 2).max(8);
            bh = (bh / 2).max(8);
        }

        let bloom_sample_view = bloom_views.first().unwrap_or(&hdr_clean_view);
        let tone_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_tonemap_bg"),
            layout: &self.tone_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.tone_uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&hdr_clean_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(bloom_sample_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::Sampler(&self.lin_sampler),
                },
            ],
        });

        let kw_half_w = (w / 2).max(8);
        let kw_half_h = (h / 2).max(8);
        let kawase_half_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_kawase_half"),
            size: wgpu::Extent3d {
                width: kw_half_w,
                height: kw_half_h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: self.output_format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                | wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let kawase_half_view =
            kawase_half_tex.create_view(&wgpu::TextureViewDescriptor::default());
        let out_bpp: u64 = if self.output_format == wgpu::TextureFormat::Rgba16Float {
            8
        } else {
            4
        };
        vram_bytes += (kw_half_w * kw_half_h) as u64 * out_bpp;

        let kw_q_w = (w / 4).max(4);
        let kw_q_h = (h / 4).max(4);
        let kawase_quarter_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_kawase_quarter"),
            size: wgpu::Extent3d {
                width: kw_q_w,
                height: kw_q_h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: self.output_format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let kawase_quarter_view =
            kawase_quarter_tex.create_view(&wgpu::TextureViewDescriptor::default());
        vram_bytes += (kw_q_w * kw_q_h) as u64 * out_bpp;

        let kawase_up_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_kawase_up_bg"),
            layout: &self.tone_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.tone_uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&kawase_quarter_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&kawase_quarter_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::Sampler(&self.lin_sampler),
                },
            ],
        });

        let generation = self.next_target_gen.fetch_add(1, Ordering::Relaxed);

        PostTargets {
            generation,
            width: w,
            height: h,
            msaa_samples,
            need_depth,
            hdr_raw_tex,
            hdr_raw_view,
            hdr_msaa_view,
            depth_view,
            hdr_clean_tex,
            hdr_clean_view,
            sanitize_bg,
            bloom_views,
            bloom_bgs,
            bloom_uniforms,
            tone_bg,
            kawase_half_tex,
            kawase_half_view,
            kawase_quarter_tex,
            kawase_quarter_view,
            kawase_up_bg,
            vram_bytes,
        }
    }

    pub fn update_output_dims(&self, queue: &wgpu::Queue, output_w: u32, output_h: u32) {
        let is_scrgb_hdr = self.output_format == wgpu::TextureFormat::Rgba16Float;
        queue.write_buffer(
            &self.tone_uniform,
            0,
            bytemuck::bytes_of(&ToneParams {
                bloom_strength: 0.34,
                exposure: 1.0,
                out_w: output_w as f32,
                out_h: output_h as f32,
                hdr_output_mode: u32::from(is_scrgb_hdr),
                sdr_white_scale: if is_scrgb_hdr { SCRGB_SDR_WHITE_SCALE } else { 1.0 },
                _pad0: 0,
                _pad1: 0,
            }),
        );
    }

    pub fn dispatch_post(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        targets: &PostTargets,
        output_view: &wgpu::TextureView,
    ) {
        // 1. IEEE-754 bit-level HDR sanitizer
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_hdr_sanitize_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.sanitize_pipe);
            pass.set_bind_group(0, &targets.sanitize_bg, &[]);
            pass.dispatch_workgroups(targets.width.div_ceil(16), targets.height.div_ceil(16), 1);
        }

        // 2. Multi-mip selective bloom (threshold > 1.0)
        let mut bw = (targets.width / 2).max(16);
        let mut bh = (targets.height / 2).max(16);
        for bg in &targets.bloom_bgs {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_bloom_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.bloom_pipe);
            pass.set_bind_group(0, bg, &[]);
            pass.dispatch_workgroups(bw.div_ceil(16), bh.div_ceil(16), 1);
            bw = (bw / 2).max(8);
            bh = (bh / 2).max(8);
        }

        // 3. ACES Filmic tone-map + triangular blue-noise dithering
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("sonora_tonemap_pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: output_view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: 0.012,
                            g: 0.014,
                            b: 0.018,
                            a: 1.0,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.tone_pipe);
            pass.set_bind_group(0, &targets.tone_bg, &[]);
            pass.draw(0..3, 0..1);
        }

        // 4. Optional 2-pass Dual-Kawase optical bokeh backdrop (only while a spatial drawer is open)
        if self.kawase_active {
            {
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("sonora_kawase_downsample_pass"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &targets.kawase_quarter_view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                pass.set_pipeline(&self.kawase_down_pipe);
                pass.set_bind_group(0, &targets.tone_bg, &[]);
                pass.draw(0..3, 0..1);
            }
            {
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("sonora_kawase_upsample_pass"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &targets.kawase_half_view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                pass.set_pipeline(&self.kawase_up_pipe);
                pass.set_bind_group(0, &targets.kawase_up_bg, &[]);
                pass.draw(0..3, 0..1);
            }
        }
    }
}

/// GPU unit test helper verifying IEEE-754 bit-level `hdr_sanitize.wgsl` scrubs
/// quiet/signaling `NaN`, `+Inf`, `-Inf`, subnormals, negatives, and clamps `> 64.0`.
pub fn verify_ieee754_hdr_sanitize_gpu(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
) -> Result<(), String> {
    let w = 8u32;
    let h = 1u32;
    let src_tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("sanitize_test_src"),
        size: wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba16Float,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dst_tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("sanitize_test_dst"),
        size: wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba16Float,
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });

    // 8 hostile test texels (RGBA f16 bit patterns):
    // 0: quiet NaN, 1: signaling NaN, 2: +Inf, 3: -Inf,
    // 4: subnormal, 5: negative (-1.5), 6: HDR over 64 (128.0), 7: valid (1.25)
    let texels: [[u16; 4]; 8] = [
        [0x7E00, 0x7FFF, 0xFE00, 0x3C00],
        [0x7C01, 0x7DFF, 0xFC01, 0x3C00],
        [f16::INFINITY.to_bits(), f16::INFINITY.to_bits(), 0, 0x3C00],
        [f16::NEG_INFINITY.to_bits(), 0, 0, 0x3C00],
        [0x0001, 0x03FF, 0x8001, 0x3C00],
        [f16::from_f32(-1.5).to_bits(), 0, 0, 0x3C00],
        [f16::from_f32(128.0).to_bits(), f16::from_f32(64.5).to_bits(), 0, 0x3C00],
        [f16::from_f32(1.25).to_bits(), f16::from_f32(0.5).to_bits(), f16::from_f32(2.0).to_bits(), 0x3C00],
    ];
    let mut padded = vec![0u8; 256];
    let raw_bytes: &[u8] = bytemuck::cast_slice(&texels);
    padded[..raw_bytes.len()].copy_from_slice(raw_bytes);

    queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: &src_tex,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        &padded,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(256),
            rows_per_image: Some(1),
        },
        wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
    );

    let chain = PostChain::new(device, wgpu::TextureFormat::Rgba8UnormSrgb);
    let src_view = src_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let dst_view = dst_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("sanitize_test_bg"),
        layout: &chain.sanitize_bgl,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(&src_view),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::TextureView(&dst_view),
            },
        ],
    });

    let read_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("sanitize_test_readback"),
        size: 256,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("sanitize_test_enc"),
    });
    {
        let mut pass = enc.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sanitize_test_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&chain.sanitize_pipe);
        pass.set_bind_group(0, &bg, &[]);
        pass.dispatch_workgroups(1, 1, 1);
    }
    enc.copy_texture_to_buffer(
        wgpu::TexelCopyTextureInfo {
            texture: &dst_tex,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        wgpu::TexelCopyBufferInfo {
            buffer: &read_buf,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(256),
                rows_per_image: Some(1),
            },
        },
        wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
    );
    queue.submit(Some(enc.finish()));

    let slice = read_buf.slice(..);
    let (tx, rx) = std::sync::mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });
    let _ = device.poll(wgpu::PollType::wait_indefinitely());
    rx.recv()
        .map_err(|e| format!("recv failed: {e}"))?
        .map_err(|e| format!("map failed: {e:?}"))?;

    let mapped = slice
        .get_mapped_range()
        .map_err(|e| format!("get_mapped_range failed: {e:?}"))?;
    let words: &[u16] = bytemuck::cast_slice(&mapped[..64]);
    let f = |px: usize, ch: usize| f16::from_bits(words[px * 4 + ch]).to_f32();

    for px in 0..8 {
        for ch in 0..3 {
            let v = f(px, ch);
            if !v.is_finite() || v < 0.0 || v > 64.0 {
                return Err(format!("hdr_sanitize leaked invalid float {v} at ({px},{ch})"));
            }
        }
    }
    for px in 0..=5 {
        if f(px, 0) != 0.0 {
            return Err(format!("expected pixel {px} R == 0.0, got {}", f(px, 0)));
        }
    }
    if (f(6, 0) - 64.0).abs() > 0.01 {
        return Err(format!("expected pixel 6 R clamped to 64.0, got {}", f(6, 0)));
    }
    if (f(7, 0) - 1.25).abs() > 0.01 || (f(7, 2) - 2.0).abs() > 0.01 {
        return Err(format!("expected valid pixel 7 preserved, got {:?}", [f(7, 0), f(7, 1), f(7, 2)]));
    }

    drop(mapped);
    read_buf.unmap();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrgb_hdr_tonemap_preserves_chromaticity_and_paper_white_scale() {
        // Non-emissive paper white (1.0) maps strictly to 2.5 scRGB (200 nits)
        let white = scrgb_tonemap_cpu([1.0, 1.0, 1.0], SCRGB_SDR_WHITE_SCALE);
        assert!((white[0] - 2.5).abs() < 1e-4);
        assert!((white[1] - 2.5).abs() < 1e-4);
        assert!((white[2] - 2.5).abs() < 1e-4);

        // Silence stays exact 0.0
        assert_eq!(scrgb_tonemap_cpu([0.0, 0.0, 0.0], SCRGB_SDR_WHITE_SCALE), [0.0; 3]);

        // Emissive HDR highlight (> 1.15) maps into 7.5..10.5 scRGB while preserving exact R:G:B ratio
        let ruby = [4.0_f32, 0.4, 0.2];
        let mapped = scrgb_tonemap_cpu(ruby, SCRGB_SDR_WHITE_SCALE);
        assert!(mapped[0] > 7.5 && mapped[0] <= 10.51, "unexpected ruby R={}", mapped[0]);
        assert!((mapped[1] / mapped[0] - 0.1).abs() < 1e-4, "chroma shifted G/R");
        assert!((mapped[2] / mapped[0] - 0.05).abs() < 1e-4, "chroma shifted B/R");

        // Verify live GPU Rgba16Float tonemap shader matches CPU curve
        let instance = wgpu::Instance::default();
        let Ok(adapter) = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::LowPower,
            compatible_surface: None,
            force_fallback_adapter: false,
            apply_limit_buckets: false,
        })) else {
            return;
        };
        let Ok((device, queue)) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default())) else {
            return;
        };

        let chain = PostChain::new(&device, wgpu::TextureFormat::Rgba16Float);
        chain.update_output_dims(&queue, 4, 1);

        let src_hdr = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("scrgb_test_src"),
            size: wgpu::Extent3d { width: 4, height: 1, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let zero_bloom = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("scrgb_test_bloom"),
            size: wgpu::Extent3d { width: 4, height: 1, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let dst_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("scrgb_test_dst"),
            size: wgpu::Extent3d { width: 4, height: 1, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });

        let inputs: [[f32; 4]; 4] = [
            [0.0, 0.0, 0.0, 1.0],
            [1.0, 1.0, 1.0, 1.0],
            [4.0, 0.4, 0.2, 1.0],
            [0.2, 0.8, 0.6, 1.0],
        ];
        let mut src_bytes = vec![0u8; 256];
        for (i, px) in inputs.iter().enumerate() {
            for c in 0..4 {
                let bits = f16::from_f32(px[c]).to_bits().to_le_bytes();
                src_bytes[(i * 4 + c) * 2] = bits[0];
                src_bytes[(i * 4 + c) * 2 + 1] = bits[1];
            }
        }
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &src_hdr,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &src_bytes,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(256), rows_per_image: Some(1) },
            wgpu::Extent3d { width: 4, height: 1, depth_or_array_layers: 1 },
        );
        let zeros = vec![0u8; 256];
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &zero_bloom,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &zeros,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(256), rows_per_image: Some(1) },
            wgpu::Extent3d { width: 4, height: 1, depth_or_array_layers: 1 },
        );

        let src_view = src_hdr.create_view(&wgpu::TextureViewDescriptor::default());
        let bloom_view = zero_bloom.create_view(&wgpu::TextureViewDescriptor::default());
        let dst_view = dst_tex.create_view(&wgpu::TextureViewDescriptor::default());
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("scrgb_test_bg"),
            layout: &chain.tone_bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: chain.tone_uniform.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&src_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&bloom_view) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::Sampler(&chain.lin_sampler) },
            ],
        });
        let read_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("scrgb_test_read"),
            size: 256,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: None });
        {
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("scrgb_test_pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &dst_view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&chain.tone_pipe);
            pass.set_bind_group(0, &bg, &[]);
            pass.draw(0..3, 0..1);
        }
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &dst_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &read_buf,
                layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(256), rows_per_image: Some(1) },
            },
            wgpu::Extent3d { width: 4, height: 1, depth_or_array_layers: 1 },
        );
        queue.submit(Some(enc.finish()));
        let slice = read_buf.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |r| { let _ = tx.send(r); });
        let _ = device.poll(wgpu::PollType::wait_indefinitely());
        rx.recv().unwrap().unwrap();
        let data = slice.get_mapped_range().unwrap();
        let words: &[u16] = bytemuck::cast_slice(&data[..32]);
        for (i, inp) in inputs.iter().enumerate() {
            let exp = scrgb_tonemap_cpu([inp[0], inp[1], inp[2]], SCRGB_SDR_WHITE_SCALE);
            for c in 0..3 {
                let got = f16::from_bits(words[i * 4 + c]).to_f32();
                assert!((got - exp[c]).abs() < 0.03, "px {i} ch {c}: got {got}, exp {}", exp[c]);
            }
        }
        drop(data);
        read_buf.unmap();
    }
}
