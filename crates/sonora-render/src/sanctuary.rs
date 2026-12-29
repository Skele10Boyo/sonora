use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, PresetParamValue};
use wgpu::util::DeviceExt;

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::DiegeticBounceLight;
use crate::glb_scene::PbrSharedPipeline;

pub const DUST_MOTE_COUNT: u32 = 3_000;
const SLIT_ZS: [f32; 7] = [-5.1, -3.75, -2.4, -1.05, 0.3, 1.65, 3.0];

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
struct DustMote {
    pos_size: [f32; 4],
    vel_seed: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
struct SanctuaryUniform {
    dt_and_time: [f32; 4], // [dt_sec, elapsed_sec, warmth_01, harmonic_sustain]
    tuning: [f32; 4],      // [exposure_ev, user_warmth_01, beam_scatter, 0.0]
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
struct WaterVertex {
    pos: [f32; 3],
    uv: [f32; 2],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
struct BeamVertex {
    pos: [f32; 3],
    normal: [f32; 3],
    params: [f32; 4], // [axial_t, across_u, edge_v, layer_w]
}

/// Shared lightweight pipelines for `cin3d-brutalist-sanctuary` (water + volumetric beams + dust motes).
pub struct SanctuaryPipeline {
    cs_bgl: wgpu::BindGroupLayout,
    render_bgl: wgpu::BindGroupLayout,
    cs_motes: wgpu::ComputePipeline,
    water_pipe_1x: wgpu::RenderPipeline,
    beams_pipe_1x: wgpu::RenderPipeline,
    motes_pipe_1x: wgpu::RenderPipeline,
    water_pipe_4x: Option<wgpu::RenderPipeline>,
    beams_pipe_4x: Option<wgpu::RenderPipeline>,
    motes_pipe_4x: Option<wgpu::RenderPipeline>,
    render_layout: wgpu::PipelineLayout,
    shader: wgpu::ShaderModule,
}

/// Active-only GPU buffers for `cin3d-brutalist-sanctuary` dropped immediately on preset switch.
pub struct SanctuaryRuntime {
    uniform_buf: wgpu::Buffer,
    _motes_buf: wgpu::Buffer,
    water_vb: wgpu::Buffer,
    water_ib: wgpu::Buffer,
    water_idx_count: u32,
    beams_vb: wgpu::Buffer,
    beams_ib: wgpu::Buffer,
    beams_idx_count: u32,
    cs_bg: wgpu::BindGroup,
    render_bg: wgpu::BindGroup,
    pub total_triangles: u32,
    pub vram_bytes: u64,
    elapsed_sec: f32,
    pub warmth_01: f32,
    pub harmonic_sustain: f32,
    pub exposure_ev: f32,
    pub sun_warmth_k: f32,
    pub beam_scatter: f32,
    pub audio_energy: f32,
}

impl SanctuaryPipeline {
    pub fn new(
        device: &wgpu::Device,
        audio_group0: &AudioGroup0Resources,
        pbr: &PbrSharedPipeline,
    ) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_sanctuary_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/sanctuary.wgsl").into()),
        });

        let cs_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_sanc_cs_bgl"),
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
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });

        let render_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_sanc_render_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::VERTEX,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });

        let cs_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_sanctuary_motes_cs_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/sanctuary_motes_cs.wgsl").into()),
        });
        let cs_layout = audio_group0.create_preset_pipeline_layout(device, &[&cs_bgl]);
        let cs_motes = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_sanc_cs_motes"),
            layout: Some(&cs_layout),
            module: &cs_shader,
            entry_point: Some("cs_advect_motes"),
            compilation_options: Default::default(),
            cache: None,
        });

        let render_layout =
            audio_group0.create_preset_pipeline_layout(device, &[&pbr.cam_bgl, &render_bgl]);

        let water_pipe_1x = build_water_pipe(device, &render_layout, &shader, 1);
        let beams_pipe_1x = build_beams_pipe(device, &render_layout, &shader, 1);
        let motes_pipe_1x = build_motes_pipe(device, &render_layout, &shader, 1);

        Self {
            cs_bgl,
            render_bgl,
            cs_motes,
            water_pipe_1x,
            beams_pipe_1x,
            motes_pipe_1x,
            water_pipe_4x: None,
            beams_pipe_4x: None,
            motes_pipe_4x: None,
            render_layout,
            shader,
        }
    }

    pub fn ensure_4x_pipelines(&mut self, device: &wgpu::Device) {
        if self.water_pipe_4x.is_some() {
            return;
        }
        self.water_pipe_4x = Some(build_water_pipe(device, &self.render_layout, &self.shader, 4));
        self.beams_pipe_4x = Some(build_beams_pipe(device, &self.render_layout, &self.shader, 4));
        self.motes_pipe_4x = Some(build_motes_pipe(device, &self.render_layout, &self.shader, 4));
    }

    pub fn create_runtime(&self, device: &wgpu::Device) -> SanctuaryRuntime {
        // Deterministically seed 3,000 dust motes inside the sanctuary nave (with bias near the 7 sunbeams)
        let mut motes = Vec::with_capacity(DUST_MOTE_COUNT as usize);
        let mut rng = 0x51C3_D202_u64;
        let mut next_f = || -> f32 {
            rng = rng.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((rng >> 33) as f32) / (u32::MAX as f32 * 0.5)
        };
        for i in 0..DUST_MOTE_COUNT {
            let y = 0.08 + next_f() * 4.30;
            let z = if i % 3 != 0 {
                // 2/3 seeded near the 7 sunbeam shafts for rich atmospheric bokeh
                let zk = SLIT_ZS[(i as usize) % 7];
                zk + (next_f() - 0.5) * 0.65
            } else {
                -6.4 + next_f() * 9.8
            };
            let x_slit = -3.2 + next_f() * 4.4;
            let x = if i % 3 != 0 {
                (x_slit - (4.55 - y) * 0.6745085).clamp(-4.2, 2.7)
            } else {
                -4.1 + next_f() * 6.8
            };
            let size = 0.0038 + next_f() * 0.0054;
            motes.push(DustMote {
                pos_size: [x, y, z, size],
                vel_seed: [0.0, 0.05, 0.0, next_f()],
            });
        }

        let motes_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_sanc_motes"),
            contents: bytemuck::cast_slice(&motes),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let uniform_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_sanc_uniform"),
            contents: bytemuck::bytes_of(&SanctuaryUniform {
                dt_and_time: [0.016, 1.0, 0.45, 0.5],
                tuning: [1.18, 0.50, 1.00, 0.0],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let (water_verts, water_idx) = build_water_grid(8, 16);
        let water_vb = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_sanc_water_vb"),
            contents: bytemuck::cast_slice(&water_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let water_ib = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_sanc_water_ib"),
            contents: bytemuck::cast_slice(&water_idx),
            usage: wgpu::BufferUsages::INDEX,
        });

        let (beam_verts, beam_idx) = build_7_volumetric_beams();
        let beams_vb = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_sanc_beams_vb"),
            contents: bytemuck::cast_slice(&beam_verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let beams_ib = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_sanc_beams_ib"),
            contents: bytemuck::cast_slice(&beam_idx),
            usage: wgpu::BufferUsages::INDEX,
        });

        let cs_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_sanc_cs_bg"),
            layout: &self.cs_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: motes_buf.as_entire_binding(),
                },
            ],
        });
        let render_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_sanc_render_bg"),
            layout: &self.render_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: motes_buf.as_entire_binding(),
                },
            ],
        });

        let water_tris = (water_idx.len() / 3) as u32;
        let beam_tris = (beam_idx.len() / 3) as u32;
        let vram_bytes = (motes.len() * std::mem::size_of::<DustMote>()
            + std::mem::size_of::<SanctuaryUniform>()
            + water_verts.len() * std::mem::size_of::<WaterVertex>()
            + water_idx.len() * std::mem::size_of::<u32>()
            + beam_verts.len() * std::mem::size_of::<BeamVertex>()
            + beam_idx.len() * std::mem::size_of::<u32>()) as u64;

        SanctuaryRuntime {
            uniform_buf,
            _motes_buf: motes_buf,
            water_vb,
            water_ib,
            water_idx_count: water_idx.len() as u32,
            beams_vb,
            beams_ib,
            beams_idx_count: beam_idx.len() as u32,
            cs_bg,
            render_bg,
            total_triangles: water_tris + beam_tris + DUST_MOTE_COUNT,
            vram_bytes,
            elapsed_sec: 1.0,
            warmth_01: 0.45,
            harmonic_sustain: 0.55,
            exposure_ev: 1.18,
            sun_warmth_k: 4100.0,
            beam_scatter: 1.00,
            audio_energy: 0.0,
        }
    }

    pub fn update_and_dispatch_compute(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        rt: &mut SanctuaryRuntime,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        let dt = dt_sec.clamp(0.001, 0.05);
        rt.elapsed_sec += dt;

        // CQT spectral centroid blends with user Shift+A color temperature across 3400K..4800K
        let centroid = fin0(snap.spectral_centroid_hz);
        let centroid_w = ((centroid - 450.0) / 3600.0).clamp(0.0, 1.0);
        let user_w = ((fin0(rt.sun_warmth_k) - 3400.0) / 1400.0).clamp(0.0, 1.0);
        let target_w = (0.65 * user_w + 0.35 * centroid_w).clamp(0.0, 1.0);
        rt.warmth_01 += (target_w - rt.warmth_01) * 0.12;

        let mut e_sum = 0.0_f32;
        for i in 0..64 {
            let v = snap.bands_128_mid[i];
            if v.is_finite() {
                e_sum += v.clamp(0.0, 1.5);
            }
        }
        let target_e = (e_sum / 64.0).clamp(0.0, 1.0);
        rt.audio_energy = (rt.audio_energy + (target_e - rt.audio_energy) * 0.28).clamp(0.0, 1.0);

        let target_h = fin0(snap.harmonic_energy)
            .clamp(0.0, 1.0)
            .max(rt.audio_energy * 0.90)
            .max(0.22);
        rt.harmonic_sustain += (target_h - rt.harmonic_sustain) * 0.15;

        let u = SanctuaryUniform {
            dt_and_time: [dt, rt.elapsed_sec, rt.warmth_01, rt.harmonic_sustain],
            tuning: [
                fin0(rt.exposure_ev).clamp(0.5, 2.0),
                user_w,
                fin0(rt.beam_scatter).clamp(0.25, 1.80),
                0.0,
            ],
        };
        queue.write_buffer(&rt.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_sanc_dust_compute"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.cs_motes);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &rt.cs_bg, &[]);
        pass.dispatch_workgroups(DUST_MOTE_COUNT.div_ceil(64), 1, 1);
    }
}

impl SanctuaryRuntime {
    pub fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                match id {
                    "exposure" => self.exposure_ev = fin0(v).clamp(0.5, 2.0),
                    "sun_warmth" => self.sun_warmth_k = fin0(v).clamp(3400.0, 4800.0),
                    "beam_scatter" => self.beam_scatter = fin0(v).clamp(0.25, 1.80),
                    _ => {}
                }
            }
        }
    }

    pub fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("exposure".into(), self.exposure_ev),
            ("sun_warmth".into(), self.sun_warmth_k),
            ("beam_scatter".into(), self.beam_scatter),
        ]
    }

    pub fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 1.80, -1.20, 4.50],
            color_power: [1.00, 0.78, 0.48, 0.08 + 0.62 * self.audio_energy.clamp(0.0, 1.0)],
        }
    }
}

impl SanctuaryPipeline {
    /// Appends 3 draw calls into the active HDR render pass:
    /// (1) obsidian water surface, (2) 7 parallel 34-deg volumetric sunbeams, (3) 3,000 instanced motes.
    pub fn draw_into_pass<'a>(
        &'a self,
        pass: &mut wgpu::RenderPass<'a>,
        audio_group0: &'a AudioGroup0Resources,
        pbr: &'a PbrSharedPipeline,
        rt: &'a SanctuaryRuntime,
        msaa_samples: u32,
    ) -> (u32, u32) {
        let wp = if msaa_samples > 1 {
            self.water_pipe_4x.as_ref().unwrap_or(&self.water_pipe_1x)
        } else {
            &self.water_pipe_1x
        };
        let bp = if msaa_samples > 1 {
            self.beams_pipe_4x.as_ref().unwrap_or(&self.beams_pipe_1x)
        } else {
            &self.beams_pipe_1x
        };
        let mp = if msaa_samples > 1 {
            self.motes_pipe_4x.as_ref().unwrap_or(&self.motes_pipe_1x)
        } else {
            &self.motes_pipe_1x
        };

        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &pbr.cam_bind_group, &[]);
        pass.set_bind_group(2, &rt.render_bg, &[]);

        // Draw 1: Sunken obsidian water surface
        pass.set_pipeline(wp);
        pass.set_vertex_buffer(0, rt.water_vb.slice(..));
        pass.set_index_buffer(rt.water_ib.slice(..), wgpu::IndexFormat::Uint32);
        pass.draw_indexed(0..rt.water_idx_count, 0, 0..1);

        // Draw 2: 7 parallel 34-degree volumetric sunbeams
        pass.set_pipeline(bp);
        pass.set_vertex_buffer(0, rt.beams_vb.slice(..));
        pass.set_index_buffer(rt.beams_ib.slice(..), wgpu::IndexFormat::Uint32);
        pass.draw_indexed(0..rt.beams_idx_count, 0, 0..1);

        // Draw 3: 3,000 hardware-instanced dust motes (1 tri each)
        pass.set_pipeline(mp);
        pass.draw(0..3, 0..DUST_MOTE_COUNT);

        (3, rt.total_triangles)
    }
}

fn build_water_grid(nx: u32, nz: u32) -> (Vec<WaterVertex>, Vec<u32>) {
    let x0 = -2.08_f32;
    let x1 = 2.08_f32;
    let z0 = -6.35_f32;
    let z1 = 3.15_f32;
    let y = -0.04_f32;
    let mut verts = Vec::with_capacity(((nx + 1) * (nz + 1)) as usize);
    for iz in 0..=nz {
        let vz = iz as f32 / nz as f32;
        let z = z0 + (z1 - z0) * vz;
        for ix in 0..=nx {
            let ux = ix as f32 / nx as f32;
            let x = x0 + (x1 - x0) * ux;
            verts.push(WaterVertex { pos: [x, y, z], uv: [ux, vz] });
        }
    }
    let mut idx = Vec::with_capacity((nx * nz * 6) as usize);
    let stride = nx + 1;
    for iz in 0..nz {
        for ix in 0..nx {
            let i0 = iz * stride + ix;
            let i1 = i0 + 1;
            let i2 = i0 + stride;
            let i3 = i2 + 1;
            // CCW outward facing +Y normal
            idx.extend_from_slice(&[i0, i2, i3, i0, i3, i1]);
        }
    }
    (verts, idx)
}

fn build_7_volumetric_beams() -> (Vec<BeamVertex>, Vec<u32>) {
    let mut verts = Vec::new();
    let mut idx = Vec::new();
    let tan34 = 34.0_f32.to_radians().tan(); // 0.6745085
    let y_top = 4.55_f32;
    let y_bot = -0.02_f32;
    let drop_x = (y_top - y_bot) * tan34;
    let x_left_top = -3.20_f32;
    let x_right_top = 1.05_f32;
    // 4 nested soft volumetric sheets per ceiling slit for crisp view-independent density
    let z_layers: [(f32, f32); 4] = [(-0.12, 0.55), (-0.04, 0.92), (0.04, 0.92), (0.12, 0.55)];
    let x_layers: [(f32, f32); 2] = [(-0.95, 0.72), (0.95, 0.72)];

    for &zk in &SLIT_ZS {
        // Longitudinal sheets facing +/- Z
        for &(dz, lw) in &z_layers {
            let z_top = zk + dz;
            let z_bot = zk + dz * 1.45;
            let base = verts.len() as u32;
            let n = [0.0, 0.0, if dz >= 0.0 { 1.0 } else { -1.0 }];
            verts.push(BeamVertex { pos: [x_left_top, y_top, z_top], normal: n, params: [0.0, -1.0, dz / 0.14, lw] });
            verts.push(BeamVertex { pos: [x_right_top, y_top, z_top], normal: n, params: [0.0, 1.0, dz / 0.14, lw] });
            verts.push(BeamVertex { pos: [x_right_top - drop_x, y_bot, z_bot], normal: n, params: [1.0, 1.0, dz / 0.14, lw] });
            verts.push(BeamVertex { pos: [x_left_top - drop_x, y_bot, z_bot], normal: n, params: [1.0, -1.0, dz / 0.14, lw] });
            idx.extend_from_slice(&[base, base + 3, base + 2, base, base + 2, base + 1]);
        }
        // Subtle transverse cross sheets facing +/- X so edge-on views retain volume
        for &(u_side, lw) in &x_layers {
            let xt = 0.5 * (x_left_top + x_right_top) + u_side * 0.5 * (x_right_top - x_left_top);
            let base = verts.len() as u32;
            let n = [if u_side >= 0.0 { 0.829 } else { -0.829 }, -0.559 * u_side.signum(), 0.0];
            verts.push(BeamVertex { pos: [xt, y_top, zk - 0.14], normal: n, params: [0.0, u_side * 0.5, -0.85, lw] });
            verts.push(BeamVertex { pos: [xt, y_top, zk + 0.14], normal: n, params: [0.0, u_side * 0.5, 0.85, lw] });
            verts.push(BeamVertex { pos: [xt - drop_x, y_bot, zk + 0.22], normal: n, params: [1.0, u_side * 0.5, 0.85, lw] });
            verts.push(BeamVertex { pos: [xt - drop_x, y_bot, zk - 0.22], normal: n, params: [1.0, u_side * 0.5, -0.85, lw] });
            idx.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        }
    }
    (verts, idx)
}

fn build_water_pipe(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    sample_count: u32,
) -> wgpu::RenderPipeline {
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("sonora_sanc_water_pipe"),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_water"),
            compilation_options: Default::default(),
            buffers: &[Some(wgpu::VertexBufferLayout {
                array_stride: std::mem::size_of::<WaterVertex>() as u64,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x2],
            })],
        },
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: Some(wgpu::Face::Back),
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
            entry_point: Some("fs_water"),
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

fn build_beams_pipe(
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
        label: Some("sonora_sanc_beams_pipe"),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_beams"),
            compilation_options: Default::default(),
            buffers: &[Some(wgpu::VertexBufferLayout {
                array_stride: std::mem::size_of::<BeamVertex>() as u64,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x4],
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
            entry_point: Some("fs_beams"),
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

fn build_motes_pipe(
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
        label: Some("sonora_sanc_motes_pipe"),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_motes"),
            compilation_options: Default::default(),
            buffers: &[],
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
            entry_point: Some("fs_motes"),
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
