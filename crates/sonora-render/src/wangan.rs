use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue};
use wgpu::util::DeviceExt;

use crate::audio_gpu::AudioGroup0Resources;
use crate::glb_scene::PbrSharedPipeline;

/// Rock-steady Shuto Expressway highway cruise velocity (`112 km/h`).
/// Tunnel lamp & road motion advances strictly at this constant speed with zero audio coupling.
pub const WANGAN_CRUISE_KMH: f32 = 112.0;
const WANGAN_CRUISE_MPS: f32 = WANGAN_CRUISE_KMH / 3.6;
const SODIUM_LAMP_PITCH_M: f32 = 6.0;
const TUNNEL_LOOP_M: f32 = 48.0;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
struct WanganUniform {
    // [elapsed_sec, scroll_m, cruise_mps, sodium_phase_01]
    motion: [f32; 4],
    // [exposure_ev, sodium_glare, 0.0, 0.0]
    tuning: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
struct TunnelVertex {
    pos: [f32; 3],
    normal: [f32; 3],
    uv: [f32; 2],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
struct FxVertex {
    pos: [f32; 3],
    uv: [f32; 2],
}

/// Shared pipelines for `cin3d-wangan-cockpit` (curved Shuto tunnel + sodium glare + windshield rain).
pub struct WanganPipeline {
    render_bgl: wgpu::BindGroupLayout,
    render_layout: wgpu::PipelineLayout,
    shader: wgpu::ShaderModule,
    tunnel_pipe_1x: wgpu::RenderPipeline,
    glare_pipe_1x: wgpu::RenderPipeline,
    glass_pipe_1x: wgpu::RenderPipeline,
    tunnel_pipe_4x: Option<wgpu::RenderPipeline>,
    glare_pipe_4x: Option<wgpu::RenderPipeline>,
    glass_pipe_4x: Option<wgpu::RenderPipeline>,
}

/// Active-only GPU buffers for `cin3d-wangan-cockpit` dropped cleanly in `SonoraRenderer::unload_preset()`.
pub struct WanganRuntime {
    uniform_buf: wgpu::Buffer,
    tunnel_vb: wgpu::Buffer,
    tunnel_ib: wgpu::Buffer,
    tunnel_idx_count: u32,
    glare_vb: wgpu::Buffer,
    glare_ib: wgpu::Buffer,
    glare_idx_count: u32,
    glass_vb: wgpu::Buffer,
    glass_ib: wgpu::Buffer,
    glass_idx_count: u32,
    render_bg: wgpu::BindGroup,
    pub total_triangles: u32,
    pub vram_bytes: u64,
    elapsed_sec: f32,
    pub exposure_ev: f32,
    pub sodium_glare: f32,
}

impl WanganRuntime {
    pub fn sodium_phase_01(&self) -> f32 {
        ((self.elapsed_sec * WANGAN_CRUISE_MPS) / SODIUM_LAMP_PITCH_M).fract()
    }

    pub fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                match id {
                    "exposure" => self.exposure_ev = fin0(v).clamp(0.5, 2.0),
                    "sodium_glare" => self.sodium_glare = fin0(v).clamp(0.4, 1.8),
                    _ => {}
                }
            }
        }
    }
}

impl WanganPipeline {
    pub fn new(
        device: &wgpu::Device,
        audio_group0: &AudioGroup0Resources,
        pbr: &PbrSharedPipeline,
    ) -> Self {
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_wangan_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/wangan.wgsl").into()),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        let err = pollster::block_on(scope.pop());
        if let Some(e) = err {
            for m in &info.messages {
                eprintln!(
                    "[WGSL wangan.wgsl] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for wangan.wgsl: {e}");
        }

        let render_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wangan_render_bgl"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });

        let render_layout =
            audio_group0.create_preset_pipeline_layout(device, &[&pbr.cam_bgl, &render_bgl]);

        let tunnel_pipe_1x = build_tunnel_pipe(device, &render_layout, &shader, 1);
        let glare_pipe_1x = build_glare_pipe(device, &render_layout, &shader, 1);
        let glass_pipe_1x = build_glass_pipe(device, &render_layout, &shader, 1);

        Self {
            render_bgl,
            render_layout,
            shader,
            tunnel_pipe_1x,
            glare_pipe_1x,
            glass_pipe_1x,
            tunnel_pipe_4x: None,
            glare_pipe_4x: None,
            glass_pipe_4x: None,
        }
    }

    pub fn ensure_4x_pipelines(&mut self, device: &wgpu::Device) {
        if self.tunnel_pipe_4x.is_some() {
            return;
        }
        self.tunnel_pipe_4x = Some(build_tunnel_pipe(device, &self.render_layout, &self.shader, 4));
        self.glare_pipe_4x = Some(build_glare_pipe(device, &self.render_layout, &self.shader, 4));
        self.glass_pipe_4x = Some(build_glass_pipe(device, &self.render_layout, &self.shader, 4));
    }

    pub fn create_runtime(&self, device: &wgpu::Device) -> WanganRuntime {
        let (tunnel_verts, tunnel_idx) = build_curved_tunnel_mesh();
        let (glare_verts, glare_idx) = build_sodium_glare_mesh();
        let (glass_verts, glass_idx) = build_windshield_mesh();

        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wangan_uniform"),
            size: std::mem::size_of::<WanganUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let tunnel_vb = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_wangan_tunnel_vb"),
            contents: bytemuck::cast_slice(&tunnel_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let tunnel_ib = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_wangan_tunnel_ib"),
            contents: bytemuck::cast_slice(&tunnel_idx),
            usage: wgpu::BufferUsages::INDEX,
        });
        let glare_vb = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_wangan_glare_vb"),
            contents: bytemuck::cast_slice(&glare_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let glare_ib = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_wangan_glare_ib"),
            contents: bytemuck::cast_slice(&glare_idx),
            usage: wgpu::BufferUsages::INDEX,
        });
        let glass_vb = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_wangan_glass_vb"),
            contents: bytemuck::cast_slice(&glass_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let glass_ib = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_wangan_glass_ib"),
            contents: bytemuck::cast_slice(&glass_idx),
            usage: wgpu::BufferUsages::INDEX,
        });

        let render_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wangan_render_bg"),
            layout: &self.render_bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform_buf.as_entire_binding(),
            }],
        });

        let total_tris = ((tunnel_idx.len() + glare_idx.len() + glass_idx.len()) / 3) as u32;
        let vram_bytes = (std::mem::size_of::<WanganUniform>()
            + tunnel_verts.len() * std::mem::size_of::<TunnelVertex>()
            + tunnel_idx.len() * std::mem::size_of::<u32>()
            + glare_verts.len() * std::mem::size_of::<FxVertex>()
            + glare_idx.len() * std::mem::size_of::<u32>()
            + glass_verts.len() * std::mem::size_of::<FxVertex>()
            + glass_idx.len() * std::mem::size_of::<u32>()) as u64;

        WanganRuntime {
            uniform_buf,
            tunnel_vb,
            tunnel_ib,
            tunnel_idx_count: tunnel_idx.len() as u32,
            glare_vb,
            glare_ib,
            glare_idx_count: glare_idx.len() as u32,
            glass_vb,
            glass_ib,
            glass_idx_count: glass_idx.len() as u32,
            render_bg,
            total_triangles: total_tris,
            vram_bytes,
            elapsed_sec: 1.35,
            exposure_ev: 1.06,
            sodium_glare: 1.00,
        }
    }

    pub fn update_uniform(&self, queue: &wgpu::Queue, rt: &mut WanganRuntime, dt_sec: f32) {
        let dt = dt_sec.clamp(0.0, 0.1);
        rt.elapsed_sec += dt;
        let scroll_m = (rt.elapsed_sec * WANGAN_CRUISE_MPS) % TUNNEL_LOOP_M;
        let sodium_phase = rt.sodium_phase_01();
        let u = WanganUniform {
            motion: [rt.elapsed_sec, scroll_m, WANGAN_CRUISE_MPS, sodium_phase],
            tuning: [
                fin0(rt.exposure_ev).clamp(0.5, 2.0),
                fin0(rt.sodium_glare).clamp(0.4, 1.8),
                0.0,
                0.0,
            ],
        };
        queue.write_buffer(&rt.uniform_buf, 0, bytemuck::bytes_of(&u));
    }

    /// Appends 3 draw calls into the active HDR render pass:
    /// (1) curved Shuto tunnel, (2) warm 2100K sodium glare cones, (3) raked windshield rain glass.
    pub fn draw_into_pass<'a>(
        &'a self,
        pass: &mut wgpu::RenderPass<'a>,
        audio_group0: &'a AudioGroup0Resources,
        pbr: &'a PbrSharedPipeline,
        rt: &'a WanganRuntime,
        msaa_samples: u32,
    ) -> (u32, u32) {
        let tp = if msaa_samples > 1 {
            self.tunnel_pipe_4x.as_ref().unwrap_or(&self.tunnel_pipe_1x)
        } else {
            &self.tunnel_pipe_1x
        };
        let gp = if msaa_samples > 1 {
            self.glare_pipe_4x.as_ref().unwrap_or(&self.glare_pipe_1x)
        } else {
            &self.glare_pipe_1x
        };
        let wp = if msaa_samples > 1 {
            self.glass_pipe_4x.as_ref().unwrap_or(&self.glass_pipe_1x)
        } else {
            &self.glass_pipe_1x
        };

        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &pbr.cam_bind_group, &[]);
        pass.set_bind_group(2, &rt.render_bg, &[]);

        pass.set_pipeline(tp);
        pass.set_vertex_buffer(0, rt.tunnel_vb.slice(..));
        pass.set_index_buffer(rt.tunnel_ib.slice(..), wgpu::IndexFormat::Uint32);
        pass.draw_indexed(0..rt.tunnel_idx_count, 0, 0..1);

        pass.set_pipeline(gp);
        pass.set_vertex_buffer(0, rt.glare_vb.slice(..));
        pass.set_index_buffer(rt.glare_ib.slice(..), wgpu::IndexFormat::Uint32);
        pass.draw_indexed(0..rt.glare_idx_count, 0, 0..1);

        pass.set_pipeline(wp);
        pass.set_vertex_buffer(0, rt.glass_vb.slice(..));
        pass.set_index_buffer(rt.glass_ib.slice(..), wgpu::IndexFormat::Uint32);
        pass.draw_indexed(0..rt.glass_idx_count, 0, 0..1);

        (3, rt.total_triangles)
    }
}

#[inline]
fn tunnel_center_x(z: f32) -> f32 {
    let dz = (z + 0.42).min(0.0);
    0.0042 * dz * dz
}

fn build_curved_tunnel_mesh() -> (Vec<TunnelVertex>, Vec<u32>) {
    // Clockwise perimeter when looking down -Z so (i0, i2, i1) faces inward CCW.
    let profile: Vec<([f32; 2], [f32; 2])> = vec![
        ([3.80, -0.82], [0.0, 1.0]),
        ([1.90, -0.82], [0.0, 1.0]),
        ([0.00, -0.82], [0.0, 1.0]),
        ([-1.90, -0.82], [0.0, 1.0]),
        ([-3.80, -0.82], [0.0, 1.0]),
        ([-3.80, -0.82], [1.0, 0.0]),
        ([-3.80, 0.35], [1.0, 0.0]),
        ([-3.80, 1.45], [0.92, -0.38]),
        ([-3.05, 2.15], [0.64, -0.77]),
        ([-1.85, 2.52], [0.28, -0.96]),
        ([0.00, 2.62], [0.0, -1.0]),
        ([1.85, 2.52], [-0.28, -0.96]),
        ([3.05, 2.15], [-0.64, -0.77]),
        ([3.80, 1.45], [-0.92, -0.38]),
        ([3.80, 0.35], [-1.0, 0.0]),
        ([3.80, -0.82], [-1.0, 0.0]),
        ([3.80, -0.82], [0.0, 1.0]),
    ];
    let p_count = profile.len();
    let z_segs = 38usize;
    let z0 = -0.42_f32;
    let z1 = -46.0_f32;

    let mut verts = Vec::with_capacity((z_segs + 1) * p_count);
    let mut idx = Vec::with_capacity(z_segs * (p_count - 1) * 6);

    for iz in 0..=z_segs {
        let fz = iz as f32 / z_segs as f32;
        let z = z0 + (z1 - z0) * fz;
        let xc = tunnel_center_x(z);
        let d_mouth = z0 - z;
        for (ip, &(xy, nxy)) in profile.iter().enumerate() {
            verts.push(TunnelVertex {
                pos: [xc + xy[0], xy[1], z],
                normal: [nxy[0], nxy[1], 0.0],
                uv: [ip as f32 / (p_count - 1) as f32, d_mouth],
            });
        }
    }
    for iz in 0..z_segs {
        for ip in 0..(p_count - 1) {
            let i0 = (iz * p_count + ip) as u32;
            let i1 = i0 + 1;
            let i2 = ((iz + 1) * p_count + ip) as u32;
            let i3 = i2 + 1;
            // Inward-facing CCW winding
            idx.extend_from_slice(&[i0, i2, i3, i0, i3, i1]);
        }
    }
    (verts, idx)
}

fn build_sodium_glare_mesh() -> (Vec<FxVertex>, Vec<u32>) {
    // Two longitudinal additive glow ribbons hanging softly beneath the twin overhead sodium lines
    let z_segs = 28usize;
    let z0 = -1.2_f32;
    let z1 = -42.0_f32;
    let mut verts = Vec::new();
    let mut idx = Vec::new();
    for &side in &[-1.48_f32, 1.48_f32] {
        let base = verts.len() as u32;
        for iz in 0..=z_segs {
            let fz = iz as f32 / z_segs as f32;
            let z = z0 + (z1 - z0) * fz;
            let cx = tunnel_center_x(z) + side;
            verts.push(FxVertex {
                pos: [cx - 0.95, 2.48, z],
                uv: [0.0, 0.0],
            });
            verts.push(FxVertex {
                pos: [cx + 0.95, 2.48, z],
                uv: [1.0, 0.0],
            });
            verts.push(FxVertex {
                pos: [cx - 1.35, 0.10, z],
                uv: [0.0, 1.0],
            });
            verts.push(FxVertex {
                pos: [cx + 1.35, 0.10, z],
                uv: [1.0, 1.0],
            });
        }
        for iz in 0..z_segs {
            let r0 = base + (iz as u32) * 4;
            let r1 = r0 + 4;
            // Top horizontal ribbon + dropped cone face
            idx.extend_from_slice(&[r0, r0 + 1, r1 + 1, r0, r1 + 1, r1]);
            idx.extend_from_slice(&[r0 + 2, r0 + 3, r1 + 3, r0 + 2, r1 + 3, r1 + 2]);
        }
    }
    (verts, idx)
}

fn build_windshield_mesh() -> (Vec<FxVertex>, Vec<u32>) {
    // Raked coupe windshield plane bridging left/right A-pillars behind rearview mirror
    let nu = 10usize;
    let nv = 6usize;
    let mut verts = Vec::with_capacity((nu + 1) * (nv + 1));
    let mut idx = Vec::with_capacity(nu * nv * 6);
    for iv in 0..=nv {
        let fv = iv as f32 / nv as f32;
        let y = 0.08 + fv * 0.39;
        let z = -0.24 + fv * 0.28;
        let half_w = 0.62 - fv * 0.04;
        for iu in 0..=nu {
            let fu = iu as f32 / nu as f32;
            let x = (fu * 2.0 - 1.0) * half_w;
            let arch = -0.025 * (fu * 2.0 - 1.0).powi(2);
            verts.push(FxVertex {
                pos: [x, y, z + arch],
                uv: [fu, fv],
            });
        }
    }
    for iv in 0..nv {
        for iu in 0..nu {
            let i0 = (iv * (nu + 1) + iu) as u32;
            let i1 = i0 + 1;
            let i2 = ((iv + 1) * (nu + 1) + iu) as u32;
            let i3 = i2 + 1;
            idx.extend_from_slice(&[i0, i1, i3, i0, i3, i2]);
        }
    }
    (verts, idx)
}

fn build_tunnel_pipe(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    sample_count: u32,
) -> wgpu::RenderPipeline {
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("sonora_wangan_tunnel_pipe"),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_tunnel"),
            compilation_options: Default::default(),
            buffers: &[Some(wgpu::VertexBufferLayout {
                array_stride: std::mem::size_of::<TunnelVertex>() as u64,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x2],
            })],
        },
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: None,
            ..Default::default()
        },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth24Plus,
            depth_write_enabled: Some(true),
            depth_compare: Some(wgpu::CompareFunction::LessEqual),
            stencil: wgpu::StencilState::default(),
            bias: wgpu::DepthBiasState::default(),
        }),
        multisample: wgpu::MultisampleState {
            count: sample_count,
            mask: !0,
            alpha_to_coverage_enabled: false,
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some("fs_tunnel"),
            compilation_options: Default::default(),
            targets: &[Some(wgpu::ColorTargetState {
                format: wgpu::TextureFormat::Rgba16Float,
                blend: None,
                write_mask: wgpu::ColorWrites::ALL,
            })],
        }),
        multiview_mask: None,
        cache: None,
    })
}

fn build_glare_pipe(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    sample_count: u32,
) -> wgpu::RenderPipeline {
    let additive = wgpu::BlendState {
        color: wgpu::BlendComponent {
            src_factor: wgpu::BlendFactor::One,
            dst_factor: wgpu::BlendFactor::One,
            operation: wgpu::BlendOperation::Add,
        },
        alpha: wgpu::BlendComponent {
            src_factor: wgpu::BlendFactor::Zero,
            dst_factor: wgpu::BlendFactor::One,
            operation: wgpu::BlendOperation::Add,
        },
    };
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("sonora_wangan_glare_pipe"),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_glare"),
            compilation_options: Default::default(),
            buffers: &[Some(wgpu::VertexBufferLayout {
                array_stride: std::mem::size_of::<FxVertex>() as u64,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x2],
            })],
        },
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: None,
            ..Default::default()
        },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth24Plus,
            depth_write_enabled: Some(false),
            depth_compare: Some(wgpu::CompareFunction::LessEqual),
            stencil: wgpu::StencilState::default(),
            bias: wgpu::DepthBiasState::default(),
        }),
        multisample: wgpu::MultisampleState {
            count: sample_count,
            mask: !0,
            alpha_to_coverage_enabled: false,
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some("fs_glare"),
            compilation_options: Default::default(),
            targets: &[Some(wgpu::ColorTargetState {
                format: wgpu::TextureFormat::Rgba16Float,
                blend: Some(additive),
                write_mask: wgpu::ColorWrites::ALL,
            })],
        }),
        multiview_mask: None,
        cache: None,
    })
}

fn build_glass_pipe(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    sample_count: u32,
) -> wgpu::RenderPipeline {
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("sonora_wangan_glass_pipe"),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_windshield"),
            compilation_options: Default::default(),
            buffers: &[Some(wgpu::VertexBufferLayout {
                array_stride: std::mem::size_of::<FxVertex>() as u64,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x2],
            })],
        },
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: None,
            ..Default::default()
        },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth24Plus,
            depth_write_enabled: Some(false),
            depth_compare: Some(wgpu::CompareFunction::LessEqual),
            stencil: wgpu::StencilState::default(),
            bias: wgpu::DepthBiasState::default(),
        }),
        multisample: wgpu::MultisampleState {
            count: sample_count,
            mask: !0,
            alpha_to_coverage_enabled: false,
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some("fs_windshield"),
            compilation_options: Default::default(),
            targets: &[Some(wgpu::ColorTargetState {
                format: wgpu::TextureFormat::Rgba16Float,
                blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                write_mask: wgpu::ColorWrites::ALL,
            })],
        }),
        multiview_mask: None,
        cache: None,
    })
}
