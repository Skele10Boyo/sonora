use std::collections::HashMap;
use std::path::Path;

use glam::{Mat4, Quat, Vec3};
use sonora_core::DampedSpring1D;
use wgpu::util::DeviceExt;

use crate::audio_gpu::AudioGroup0Resources;
use crate::ibl::StudioIblResources;
use crate::picking::{classify_control_name, InteractiveControl};


use crate::glb_scene::{
    CameraUniform, GlbScene, InstanceData, InstancedBatch, MaterialUniform, NodeInstanceRecord,
    VertexPbr,
};
use crate::kinematics::{
    ControlKinematics, ControlKinematicsKind, BUTTON_DEPRESS_METERS, EXPLODE_TIER0_CHASSIS_M,
    EXPLODE_TIER1_DISPLAY_M, EXPLODE_TIER2_CONTROLS_M, EXPLODE_TIER3_GLASS_M, ROCKER_HALF_TILT_RAD,
    ROTARY_HALF_SWEEP_RAD, SLIDE_SWITCH_TRAVEL_METERS, WING_HALF_FLARE_RAD,
};
use crate::stage_optics::StageOpticsState;

/// Shared PBR pipelines & bind group layouts cached globally across preset switches.
pub struct PbrSharedPipeline {
    pub cam_bgl: wgpu::BindGroupLayout,
    pub mat_bgl: wgpu::BindGroupLayout,
    pub mat_sampler: wgpu::Sampler,
    pub opaque_pipe_1x: wgpu::RenderPipeline,
    pub blend_pipe_1x: wgpu::RenderPipeline,
    pub opaque_pipe_4x: Option<wgpu::RenderPipeline>,
    pub blend_pipe_4x: Option<wgpu::RenderPipeline>,
    pub cam_buffer: wgpu::Buffer,
    pub cam_bind_group: wgpu::BindGroup,
    pub stage_optics: StageOpticsState,
}

impl PbrSharedPipeline {
    pub fn new(
        device: &wgpu::Device,
        audio_group0: &AudioGroup0Resources,
        ibl: &StudioIblResources,
    ) -> Self {
        let cam_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_pbr_cam_ibl_bgl"),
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

        let mat_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_pbr_mat_bgl"),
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
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });

        let mat_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_pbr_mat_sampler"),
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::Repeat,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_pbr_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/pbr.wgsl").into()),
        });

        let layout = audio_group0.create_preset_pipeline_layout(device, &[&cam_bgl, &mat_bgl]);
        let opaque_pipe_1x = build_pbr_pipeline(device, &layout, &shader, false, 1);
        let blend_pipe_1x = build_pbr_pipeline(device, &layout, &shader, true, 1);

        let cam_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_pbr_cam_uniform"),
            size: std::mem::size_of::<CameraUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let cam_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_pbr_cam_bg"),
            layout: &cam_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: cam_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&ibl.env_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&ibl.brdf_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::Sampler(&ibl.sampler),
                },
            ],
        });

        Self {
            cam_bgl,
            mat_bgl,
            mat_sampler,
            opaque_pipe_1x,
            blend_pipe_1x,
            opaque_pipe_4x: None,
            blend_pipe_4x: None,
            cam_buffer,
            cam_bind_group,
            stage_optics: StageOpticsState::default(),
        }
    }

    pub fn update_camera(&self, queue: &wgpu::Queue, uniform: &CameraUniform) {
        queue.write_buffer(&self.cam_buffer, 0, bytemuck::bytes_of(uniform));
    }

    /// Lazily compiles 4x MSAA pipelines only when `UltraStudio` is actually requested.
    pub fn ensure_4x_pipelines(
        &mut self,
        device: &wgpu::Device,
        audio_group0: &AudioGroup0Resources,
    ) {
        if self.opaque_pipe_4x.is_some() {
            return;
        }
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_pbr_wgsl_4x"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/pbr.wgsl").into()),
        });
        let layout =
            audio_group0.create_preset_pipeline_layout(device, &[&self.cam_bgl, &self.mat_bgl]);
        self.opaque_pipe_4x = Some(build_pbr_pipeline(device, &layout, &shader, false, 4));
        self.blend_pipe_4x = Some(build_pbr_pipeline(device, &layout, &shader, true, 4));
    }

    pub fn load_glb_scene(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        glb_path: &Path,
        display_view: &wgpu::TextureView,
    ) -> Result<GlbScene, String> {
        let (doc, buffers, images) =
            gltf::import(glb_path).map_err(|e| format!("gltf import failed for {}: {e}", glb_path.display()))?;

        let mut uploaded_textures = Vec::new();
        let mut mat_buffers = Vec::new();
        let mut vram_bytes = 0u64;

        // Determine sRGB vs linear accurately from material base_color_texture usage
        // (supports deduplicated PNG textures inside glTF 2.0 `.glb` files).
        let mut srgb_indices = std::collections::HashSet::new();
        let mut linear_indices = std::collections::HashSet::new();
        for mat in doc.materials() {
            if let Some(bc) = mat.pbr_metallic_roughness().base_color_texture() {
                srgb_indices.insert(bc.texture().source().index());
            }
            if let Some(nt) = mat.normal_texture() {
                linear_indices.insert(nt.texture().source().index());
            }
            if let Some(ot) = mat.occlusion_texture() {
                linear_indices.insert(ot.texture().source().index());
            }
        }

        // Upload each glTF image once with CPU-generated mipmap pyramid
        let mut tex_views = Vec::with_capacity(images.len());
        for (idx, img) in images.iter().enumerate() {
            let (rgba, w, h) = image_to_rgba8(img);
            let is_srgb = if srgb_indices.contains(&idx) {
                true
            } else if linear_indices.contains(&idx) {
                false
            } else {
                idx % 2 == 0
            };
            let (tex, view, bytes) = upload_mipmapped_rgba8(device, queue, &rgba, w, h, is_srgb);
            vram_bytes += bytes;
            uploaded_textures.push(tex);
            tex_views.push(view);
        }

        // Walk glTF scene hierarchy recursively preserving parent_world, base TRS, and node order
        struct RawNodeInstance {
            name: String,
            parent_world: Mat4,
            base_t: Vec3,
            base_r: Quat,
            base_s: Vec3,
            world_mat: Mat4,
        }

        fn visit_node(
            node: gltf::Node<'_>,
            parent_world: Mat4,
            visited: &mut std::collections::HashSet<usize>,
            groups: &mut HashMap<usize, Vec<RawNodeInstance>>,
        ) {
            if !visited.insert(node.index()) {
                return;
            }
            let (t, r, s) = node.transform().decomposed();
            let base_t = Vec3::from(t);
            let base_r = Quat::from_xyzw(r[0], r[1], r[2], r[3]);
            let base_s = Vec3::from(s);
            let local_mat = Mat4::from_scale_rotation_translation(base_s, base_r, base_t);
            let world_mat = parent_world * local_mat;
            if let Some(mesh) = node.mesh() {
                let name = node.name().unwrap_or("Node").to_string();
                groups.entry(mesh.index()).or_default().push(RawNodeInstance {
                    name,
                    parent_world,
                    base_t,
                    base_r,
                    base_s,
                    world_mat,
                });
            }
            for child in node.children() {
                visit_node(child, world_mat, visited, groups);
            }
        }

        // Group node instances by mesh_index for hardware instancing (<= 15 draw calls)
        let mut groups: HashMap<usize, Vec<RawNodeInstance>> = HashMap::new();
        let mut visited_nodes = std::collections::HashSet::new();
        for scene in doc.scenes() {
            for root in scene.nodes() {
                visit_node(root, Mat4::IDENTITY, &mut visited_nodes, &mut groups);
            }
        }
        // Include any unreferenced nodes at identity parent_world
        for node in doc.nodes() {
            if !visited_nodes.contains(&node.index()) {
                visit_node(node, Mat4::IDENTITY, &mut visited_nodes, &mut groups);
            }
        }

        let mut batches = Vec::new();
        let mut controls = Vec::new();
        let mut nodes = Vec::new();
        let mut node_lookup = HashMap::new();
        let mut total_triangles = 0u32;
        let mut display_world_aabb: Option<(Vec3, Vec3)> = None;
        let mut glass_world_aabb: Option<(Vec3, Vec3)> = None;
        let mut controls_world_aabb: Option<(Vec3, Vec3)> = None;
        let mut display_normal_sum = Vec3::ZERO;
        let mut glass_normal_sum = Vec3::ZERO;
        let mut chassis_min = Vec3::splat(f32::MAX);
        let mut chassis_max = Vec3::splat(f32::MIN);
        let glb_name_lower = glb_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let is_sanctuary_glb = glb_name_lower.contains("sanctuary");
        let is_wangan_glb = glb_name_lower.contains("wangan");
        let glb_is_arch = is_sanctuary_glb || is_wangan_glb;
        let arch_scale = if is_sanctuary_glb {
            0.0_f32
        } else if is_wangan_glb {
            0.45_f32
        } else {
            1.0_f32
        };
        let mut has_plinth = false;
        let mut split_plinth_batches: Vec<(Vec<VertexPbr>, Vec<u32>, Mat4)> = Vec::new();

        let mut mesh_indices: Vec<usize> = groups.keys().copied().collect();
        mesh_indices.sort();

        for mesh_idx in mesh_indices {
            let gltf_mesh = doc.meshes().nth(mesh_idx).ok_or("missing mesh index")?;
            let mesh_name_lower = gltf_mesh.name().unwrap_or("").to_ascii_lowercase();
            let prim = gltf_mesh.primitives().next().ok_or("empty mesh primitive")?;
            let reader = prim.reader(|b| Some(&buffers[b.index()]));

            let positions: Vec<[f32; 3]> = reader
                .read_positions()
                .ok_or("mesh missing POSITION")?
                .collect();
            let normals: Vec<[f32; 3]> = reader
                .read_normals()
                .map(|it| it.collect())
                .unwrap_or_else(|| vec![[0.0, 0.0, 1.0]; positions.len()]);
            let tangents: Vec<[f32; 4]> = reader
                .read_tangents()
                .map(|it| it.collect())
                .unwrap_or_else(|| vec![[1.0, 0.0, 0.0, 1.0]; positions.len()]);
            let uvs: Vec<[f32; 2]> = reader
                .read_tex_coords(0)
                .map(|tc| tc.into_f32().collect())
                .unwrap_or_else(|| vec![[0.0, 0.0]; positions.len()]);
            let raw_indices: Vec<u32> = reader
                .read_indices()
                .ok_or("mesh missing indices")?
                .into_u32()
                .collect();

            let mat = prim.material();
            let mat_name = mat.name().unwrap_or("").to_ascii_lowercase();
            let pbr = mat.pbr_metallic_roughness();
            let (is_glass, is_display) = classify_glass_and_display(&mat_name, mat.alpha_mode());
            let is_liquid_mercury = mat_name.contains("liquid_mercury");
            let is_sculpture_emitter = mat_name.contains("sculpture_emitter");
            let is_backlit = mat_name.contains("backlit");
            let is_wood = mat_name.contains("wood") || mat_name.contains("rosewood");
            let is_lacquer = mat_name.contains("obsidian")
                || mat_name.contains("acrylic")
                || mat_name.contains("piano")
                || mat_name.contains("wet_slate");
            let is_metal = pbr.metallic_factor() > 0.5;
            let is_plinth_mesh = !is_glass
                && !is_display
                && !mat_name.contains("wet_slate")
                && (mat_name == "mat_studio_slate"
                    || mat_name == "mat_concrete_plinth"
                    || mesh_name_lower.contains("plinth")
                    || mesh_name_lower.contains("studio_slate")
                    || mesh_name_lower.contains("stage_desk"));

            let verts: Vec<VertexPbr> = (0..positions.len())
                .map(|i| VertexPbr {
                    pos: positions[i],
                    normal: normals[i],
                    tangent: tangents[i],
                    uv: uvs[i],
                })
                .collect();

            let entries = groups.remove(&mesh_idx).unwrap();
            let can_split_baked_bench = !glb_is_arch
                && !is_glass
                && !is_display
                && !is_backlit
                && !is_sculpture_emitter
                && !is_liquid_mercury
                && !is_plinth_mesh
                && !mat_name.contains("wet_slate")
                && entries.len() == 1
                && !mesh_name_lower.contains("knob")
                && !mesh_name_lower.contains("btn")
                && !mesh_name_lower.contains("button")
                && !mesh_name_lower.contains("fader")
                && !mesh_name_lower.contains("keypad")
                && !mesh_name_lower.contains("emitter")
                && !mesh_name_lower.contains("switch")
                && !mesh_name_lower.contains("dial");

            let indices = if can_split_baked_bench {
                if let Some((body_idx, slab_idx)) = split_baked_bench_slab(&positions, &raw_indices)
                {
                    let mut remap: HashMap<u32, u32> = HashMap::new();
                    let mut s_verts = Vec::new();
                    let mut s_idxs = Vec::with_capacity(slab_idx.len());
                    for vi in slab_idx {
                        let new_vi = *remap.entry(vi).or_insert_with(|| {
                            let id = s_verts.len() as u32;
                            s_verts.push(verts[vi as usize]);
                            id
                        });
                        s_idxs.push(new_vi);
                    }
                    has_plinth = true;
                    split_plinth_batches.push((s_verts, s_idxs, entries[0].world_mat));
                    body_idx
                } else {
                    raw_indices
                }
            } else {
                raw_indices
            };

            // Local AABB computed over active mesh indices so split baked-bench slabs shrink
            // chassis_foot tightly to the actual console feet for accurate contact-hardening AO.
            let mut local_min = Vec3::splat(f32::MAX);
            let mut local_max = Vec3::splat(f32::MIN);
            for &vi in &indices {
                let v = Vec3::from(positions[vi as usize]);
                local_min = local_min.min(v);
                local_max = local_max.max(v);
            }
            if local_min.x > local_max.x {
                local_min = Vec3::ZERO;
                local_max = Vec3::ZERO;
            }
            let local_ext = local_max - local_min;

            let vertex_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sonora_glb_vb"),
                contents: bytemuck::cast_slice(&verts),
                usage: wgpu::BufferUsages::VERTEX,
            });
            let index_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sonora_glb_ib"),
                contents: bytemuck::cast_slice(&indices),
                usage: wgpu::BufferUsages::INDEX,
            });
            vram_bytes += (verts.len() * std::mem::size_of::<VertexPbr>()) as u64;
            vram_bytes += (indices.len() * std::mem::size_of::<u32>()) as u64;

            let batch_idx = batches.len();
            let mut batch_has_interactive_control = false;
            let mut instances = Vec::with_capacity(entries.len());
            for (inst_idx, raw) in entries.into_iter().enumerate() {
                if is_display || is_glass {
                    for tri in indices.chunks_exact(3) {
                        let p0 = raw
                            .world_mat
                            .transform_point3(Vec3::from(positions[tri[0] as usize]));
                        let p1 = raw
                            .world_mat
                            .transform_point3(Vec3::from(positions[tri[1] as usize]));
                        let p2 = raw
                            .world_mat
                            .transform_point3(Vec3::from(positions[tri[2] as usize]));
                        let tri_cross = (p1 - p0).cross(p2 - p0);
                        let l = tri_cross.length();
                        if l > 1.0e-10 && (tri_cross.z / l) > -0.15 {
                            if is_display {
                                display_normal_sum += tri_cross;
                            } else {
                                glass_normal_sum += tri_cross;
                            }
                        }
                    }
                }
                let is_plinth_inst = !mat_name.contains("wet_slate")
                    && (is_plinth_mesh || raw.name == "Stage_Plinth");
                if is_plinth_inst {
                    has_plinth = true;
                }
                let is_rotary = !is_glass
                    && !is_display
                    && !is_backlit
                    && !is_sculpture_emitter
                    && !is_liquid_mercury
                    && !is_plinth_inst
                    && (raw.name.starts_with("Knob_")
                        || raw.name.starts_with("Switch_")
                        || raw.name.starts_with("Dial_")
                        || raw.name.starts_with("Encoder_")
                        || mesh_name_lower.contains("knob")
                        || mesh_name_lower.contains("switch")
                        || mesh_name_lower.contains("dial")
                        || mesh_name_lower.contains("jog")
                        || mesh_name_lower.contains("encoder"));
                let (role, r_outer) = if is_plinth_inst {
                    (3.0_f32, 0.0_f32)
                } else if is_rotary {
                    if local_ext.x < local_ext.y * 0.75 && (local_ext.y - local_ext.z).abs() < 0.004 {
                        (2.0_f32, 0.5 * local_ext.y.max(local_ext.z))
                    } else {
                        (1.0_f32, 0.5 * local_ext.x.max(local_ext.y))
                    }
                } else {
                    (0.0_f32, 0.0_f32)
                };

                instances.push(InstanceData {
                    model: raw.world_mat.to_cols_array_2d(),
                    params: [1.0, 0.0, role, r_outer],
                });
                let rec_base = NodeInstanceRecord {
                    batch_index: batch_idx,
                    instance_index: inst_idx,
                    parent_world: raw.parent_world,
                    base_translation: raw.base_t,
                    base_rotation: raw.base_r,
                    base_scale: raw.base_s,
                    local_translation: Vec3::ZERO,
                    local_rotation: Quat::IDENTITY,
                    local_scale: Vec3::ONE,
                    local_aabb: (local_min, local_max),
                    control_index: None,
                };
                // Tight (unpadded) world AABB for accurate optical spill and plinth footing
                let mut tight_min = Vec3::splat(f32::MAX);
                let mut tight_max = Vec3::splat(f32::MIN);
                for mask in 0..8 {
                    let corner = Vec3::new(
                        if mask & 1 == 0 { local_min.x } else { local_max.x },
                        if mask & 2 == 0 { local_min.y } else { local_max.y },
                        if mask & 4 == 0 { local_min.z } else { local_max.z },
                    );
                    let wp = raw.world_mat.transform_point3(corner);
                    tight_min = tight_min.min(wp);
                    tight_max = tight_max.max(wp);
                }
                if is_display {
                    display_world_aabb = Some(match display_world_aabb {
                        Some((a, b)) => (a.min(tight_min), b.max(tight_max)),
                        None => (tight_min, tight_max),
                    });
                } else if is_glass {
                    glass_world_aabb = Some(match glass_world_aabb {
                        Some((a, b)) => (a.min(tight_min), b.max(tight_max)),
                        None => (tight_min, tight_max),
                    });
                }
                if !is_plinth_inst {
                    chassis_min = chassis_min.min(tight_min);
                    chassis_max = chassis_max.max(tight_max);
                }

                let control_index = if let Some(action) = classify_control_name(&raw.name) {
                    batch_has_interactive_control = true;
                    controls_world_aabb = Some(match controls_world_aabb {
                        Some((a, b)) => (a.min(tight_min), b.max(tight_max)),
                        None => (tight_min, tight_max),
                    });
                    let (w_min, w_max) = rec_base.world_aabb(raw.world_mat);
                    let tight_center = 0.5 * (tight_min + tight_max);
                    let tight_he = 0.5 * (tight_max - tight_min);
                    let ci = controls.len();
                    controls.push(InteractiveControl {
                        name: raw.name.clone(),
                        action,
                        min: w_min,
                        max: w_max,
                        tight_min,
                        tight_max,
                        world_center: tight_center,
                        hit_radius: tight_he.x.max(tight_he.y).max(tight_he.z).max(0.004),
                        outward_normal_world: Vec3::Z,
                        batch_index: batch_idx,
                        instance_index: inst_idx,
                        base_translation: raw.base_t,
                        normalized_value: 0.5,
                        manual_engaged: false,
                    });
                    Some(ci)
                } else {
                    None
                };
                let node_idx = nodes.len();
                let mut rec = rec_base;
                rec.control_index = control_index;
                nodes.push(rec);
                node_lookup.insert(raw.name, node_idx);
            }

            let tier_explode_m = if is_glass {
                EXPLODE_TIER3_GLASS_M * arch_scale
            } else if !is_display && batch_has_interactive_control {
                EXPLODE_TIER2_CONTROLS_M * arch_scale
            } else if is_display || is_sculpture_emitter || is_liquid_mercury {
                EXPLODE_TIER1_DISPLAY_M * arch_scale
            } else {
                EXPLODE_TIER0_CHASSIS_M
            };

            let instance_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sonora_glb_inst_buf"),
                contents: bytemuck::cast_slice(&instances),
                usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            });
            vram_bytes += (instances.len() * std::mem::size_of::<InstanceData>()) as u64;

            let ar_idx = pbr
                .base_color_texture()
                .map(|t| t.texture().source().index())
                .unwrap_or(0)
                .min(tex_views.len().saturating_sub(1));
            let nm_idx = mat
                .normal_texture()
                .map(|t| t.texture().source().index())
                .unwrap_or(ar_idx)
                .min(tex_views.len().saturating_sub(1));

            let mat_uniform = MaterialUniform {
                base_color_factor: pbr.base_color_factor(),
                emissive_factor: [
                    mat.emissive_factor()[0],
                    mat.emissive_factor()[1],
                    mat.emissive_factor()[2],
                    if is_liquid_mercury {
                        4.0
                    } else if is_sculpture_emitter {
                        3.0
                    } else if is_display {
                        1.0
                    } else if is_backlit {
                        2.0
                    } else {
                        0.0
                    },
                ],
                pbr_flags: if is_liquid_mercury {
                    [1.0, 0.04, 0.0, 1.0]
                } else {
                    [
                        pbr.metallic_factor(),
                        pbr.roughness_factor(),
                        if is_metal { 0.78 } else { 0.0 },
                        if is_lacquer {
                            0.94
                        } else if is_wood {
                            0.85
                        } else {
                            0.0
                        },
                    ]
                },
                glass_flags: if is_liquid_mercury {
                    [0.0, tier_explode_m, 0.04, 1.30]
                } else {
                    [
                        if is_glass { 1.0 } else { 0.0 },
                        tier_explode_m,
                        if is_lacquer { 0.045 } else { 0.09 },
                        1.12,
                    ]
                },
            };
            let mat_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sonora_glb_mat_uniform"),
                contents: bytemuck::bytes_of(&mat_uniform),
                usage: wgpu::BufferUsages::UNIFORM,
            });

            let material_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("sonora_glb_mat_bg"),
                layout: &self.mat_bgl,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: mat_buf.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&tex_views[ar_idx]),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&tex_views[nm_idx]),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(display_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::Sampler(&self.mat_sampler),
                    },
                ],
            });
            mat_buffers.push(mat_buf);

            let tri_per_inst = (indices.len() / 3) as u32;
            total_triangles = total_triangles.saturating_add(tri_per_inst * instances.len() as u32);

            batches.push(InstancedBatch {
                vertex_buf,
                index_buf,
                index_count: indices.len() as u32,
                instance_buf,
                instances,
                dirty: false,
                material_bind_group,
                is_transparent: is_glass,
                triangle_count: tri_per_inst,
            });
        }

        if chassis_min.x > chassis_max.x {
            chassis_min = Vec3::new(-0.22, -0.075, -0.15);
            chassis_max = Vec3::new(0.22, 0.075, 0.08);
        }

        // Emit any baked bench slabs split out of chassis/feet meshes as procedural studio plinths.
        if !split_plinth_batches.is_empty() {
            let mat_uniform = MaterialUniform {
                base_color_factor: [1.0, 1.0, 1.0, 1.0],
                emissive_factor: [0.0, 0.0, 0.0, 0.0],
                pbr_flags: [0.02, 0.68, 0.0, 0.08],
                glass_flags: [0.0, 0.0, 0.14, 1.0],
            };
            let mat_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sonora_split_plinth_mat_u"),
                contents: bytemuck::bytes_of(&mat_uniform),
                usage: wgpu::BufferUsages::UNIFORM,
            });
            let safe_view = tex_views.first().unwrap_or(display_view);
            for (s_verts, s_idxs, world_mat) in split_plinth_batches {
                let vertex_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("sonora_split_plinth_vb"),
                    contents: bytemuck::cast_slice(&s_verts),
                    usage: wgpu::BufferUsages::VERTEX,
                });
                let index_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("sonora_split_plinth_ib"),
                    contents: bytemuck::cast_slice(&s_idxs),
                    usage: wgpu::BufferUsages::INDEX,
                });
                let instances = vec![InstanceData {
                    model: world_mat.to_cols_array_2d(),
                    params: [1.0, 0.0, 3.0, 0.0],
                }];
                let instance_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("sonora_split_plinth_inst"),
                    contents: bytemuck::cast_slice(&instances),
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                });
                vram_bytes += (s_verts.len() * std::mem::size_of::<VertexPbr>()) as u64;
                vram_bytes += (s_idxs.len() * std::mem::size_of::<u32>()) as u64;
                vram_bytes += (instances.len() * std::mem::size_of::<InstanceData>()) as u64;
                let material_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("sonora_split_plinth_mat_bg"),
                    layout: &self.mat_bgl,
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 0,
                            resource: mat_buf.as_entire_binding(),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: wgpu::BindingResource::TextureView(safe_view),
                        },
                        wgpu::BindGroupEntry {
                            binding: 2,
                            resource: wgpu::BindingResource::TextureView(safe_view),
                        },
                        wgpu::BindGroupEntry {
                            binding: 3,
                            resource: wgpu::BindingResource::TextureView(display_view),
                        },
                        wgpu::BindGroupEntry {
                            binding: 4,
                            resource: wgpu::BindingResource::Sampler(&self.mat_sampler),
                        },
                    ],
                });
                let tri_cnt = (s_idxs.len() / 3) as u32;
                total_triangles = total_triangles.saturating_add(tri_cnt);
                batches.push(InstancedBatch {
                    vertex_buf,
                    index_buf,
                    index_count: s_idxs.len() as u32,
                    instance_buf,
                    instances,
                    dirty: false,
                    material_bind_group,
                    is_transparent: false,
                    triangle_count: tri_cnt,
                });
            }
            mat_buffers.push(mat_buf);
        }

        // Synthesize a lightweight studio plinth slab for hardware decks that don't embed one.
        let chassis_w = chassis_max.x - chassis_min.x;
        let chassis_d = chassis_max.z - chassis_min.z;
        if !has_plinth && !glb_is_arch && chassis_w < 1.2 {
            let pad_x = (0.16 * chassis_w).clamp(0.048, 0.105);
            let pad_z_back = (0.32 * chassis_d).clamp(0.040, 0.095);
            let pad_z_front = (0.55 * chassis_d).clamp(0.075, 0.130);
            let x0 = chassis_min.x - pad_x;
            let x1 = chassis_max.x + pad_x;
            let y1 = chassis_min.y;
            let y0 = y1 - 0.020;
            let z0 = chassis_min.z - pad_z_back;
            let z1 = chassis_max.z + pad_z_front;

            let c = 0.0022_f32.min(0.25 * (y1 - y0));
            let s = std::f32::consts::FRAC_1_SQRT_2;
            let mut p_verts: Vec<VertexPbr> = Vec::with_capacity(40);
            let mut p_idxs: Vec<u32> = Vec::with_capacity(60);
            let mut push_quad = |c_pts: [[f32; 3]; 4], n: [f32; 3], t: [f32; 4]| {
                let base = p_verts.len() as u32;
                let uvs = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
                for i in 0..4 {
                    p_verts.push(VertexPbr {
                        pos: c_pts[i],
                        normal: n,
                        tangent: t,
                        uv: uvs[i],
                    });
                }
                p_idxs.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
            };
            // Outward CCW faces with 2.2 mm 45-deg top perimeter micro-chamfer
            push_quad([[x0 + c, y1, z1 - c], [x1 - c, y1, z1 - c], [x1 - c, y1, z0 + c], [x0 + c, y1, z0 + c]], [0.0, 1.0, 0.0], [1.0, 0.0, 0.0, 1.0]); // +Y top inner
            push_quad([[x0, y1 - c, z1], [x1, y1 - c, z1], [x1 - c, y1, z1 - c], [x0 + c, y1, z1 - c]], [0.0, s, s], [1.0, 0.0, 0.0, 1.0]); // +Z/+Y chamfer
            push_quad([[x1, y1 - c, z0], [x0, y1 - c, z0], [x0 + c, y1, z0 + c], [x1 - c, y1, z0 + c]], [0.0, s, -s], [-1.0, 0.0, 0.0, 1.0]); // -Z/+Y chamfer
            push_quad([[x1, y1 - c, z1], [x1, y1 - c, z0], [x1 - c, y1, z0 + c], [x1 - c, y1, z1 - c]], [s, s, 0.0], [0.0, 0.0, -1.0, 1.0]); // +X/+Y chamfer
            push_quad([[x0, y1 - c, z0], [x0, y1 - c, z1], [x0 + c, y1, z1 - c], [x0 + c, y1, z0 + c]], [-s, s, 0.0], [0.0, 0.0, 1.0, 1.0]); // -X/+Y chamfer
            push_quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0.0, -1.0, 0.0], [1.0, 0.0, 0.0, 1.0]); // -Y bottom
            push_quad([[x0, y0, z1], [x1, y0, z1], [x1, y1 - c, z1], [x0, y1 - c, z1]], [0.0, 0.0, 1.0], [1.0, 0.0, 0.0, 1.0]); // +Z wall
            push_quad([[x1, y0, z0], [x0, y0, z0], [x0, y1 - c, z0], [x1, y1 - c, z0]], [0.0, 0.0, -1.0], [-1.0, 0.0, 0.0, 1.0]); // -Z wall
            push_quad([[x1, y0, z1], [x1, y0, z0], [x1, y1 - c, z0], [x1, y1 - c, z1]], [1.0, 0.0, 0.0], [0.0, 0.0, -1.0, 1.0]); // +X wall
            push_quad([[x0, y0, z0], [x0, y0, z1], [x0, y1 - c, z1], [x0, y1 - c, z0]], [-1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 1.0]); // -X wall
            let plinth_tris = (p_idxs.len() / 3) as u32;

            let vertex_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sonora_auto_plinth_vb"),
                contents: bytemuck::cast_slice(&p_verts),
                usage: wgpu::BufferUsages::VERTEX,
            });
            let index_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sonora_auto_plinth_ib"),
                contents: bytemuck::cast_slice(&p_idxs),
                usage: wgpu::BufferUsages::INDEX,
            });
            let instances = vec![InstanceData {
                model: Mat4::IDENTITY.to_cols_array_2d(),
                params: [1.0, 0.0, 3.0, 0.0],
            }];
            let instance_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sonora_auto_plinth_inst"),
                contents: bytemuck::cast_slice(&instances),
                usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            });
            vram_bytes += (p_verts.len() * std::mem::size_of::<VertexPbr>()) as u64;
            vram_bytes += (p_idxs.len() * std::mem::size_of::<u32>()) as u64;
            vram_bytes += (instances.len() * std::mem::size_of::<InstanceData>()) as u64;

            let mat_uniform = MaterialUniform {
                base_color_factor: [1.0, 1.0, 1.0, 1.0],
                emissive_factor: [0.0, 0.0, 0.0, 0.0],
                pbr_flags: [0.02, 0.68, 0.0, 0.08],
                glass_flags: [0.0, 0.0, 0.14, 1.0],
            };
            let mat_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sonora_auto_plinth_mat_u"),
                contents: bytemuck::bytes_of(&mat_uniform),
                usage: wgpu::BufferUsages::UNIFORM,
            });
            let safe_view = tex_views.first().unwrap_or(display_view);
            let material_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("sonora_auto_plinth_mat_bg"),
                layout: &self.mat_bgl,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: mat_buf.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(safe_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(safe_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(display_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::Sampler(&self.mat_sampler),
                    },
                ],
            });
            mat_buffers.push(mat_buf);
            total_triangles = total_triangles.saturating_add(plinth_tris);
            batches.push(InstancedBatch {
                vertex_buf,
                index_buf,
                index_count: p_idxs.len() as u32,
                instance_buf,
                instances,
                dirty: false,
                material_bind_group,
                is_transparent: false,
                triangle_count: plinth_tris,
            });
        }

        let display_outward_normal = if display_normal_sum.length_squared() > 1.0e-10 {
            display_normal_sum.normalize()
        } else if glass_normal_sum.length_squared() > 1.0e-10 {
            glass_normal_sum.normalize()
        } else {
            Vec3::Z
        };
        let explode_axis = if is_sanctuary_glb {
            Vec3::Z
        } else {
            display_outward_normal
        };
        let tier_offsets_m = [
            EXPLODE_TIER0_CHASSIS_M,
            EXPLODE_TIER1_DISPLAY_M * arch_scale,
            EXPLODE_TIER2_CONTROLS_M * arch_scale,
            EXPLODE_TIER3_GLASS_M * arch_scale,
        ];
        let disp_tex = display_view.texture();
        let display_tex_size = (disp_tex.width(), disp_tex.height());

        // Build per-control load-time kinematics with safe chassis and peer-control travel clamping.
        let mut kinematics: Vec<ControlKinematics> = Vec::with_capacity(controls.len());
        let chassis_ext_y = (chassis_max.y - chassis_min.y).max(0.01);
        for (ci, ctrl) in controls.iter().enumerate() {
            let Some(&node_idx) = node_lookup.get(&ctrl.name) else {
                continue;
            };
            let rec = &nodes[node_idx];
            let (lmin, lmax) = rec.local_aabb;
            let local_center = 0.5 * (lmin + lmax);
            let local_ext = (lmax - lmin).max(Vec3::splat(1.0e-5));
            let parent_rot_inv = (rec.parent_world * Mat4::from_quat(rec.base_rotation)).inverse();
            let raw_local_n = parent_rot_inv
                .transform_vector3(display_outward_normal)
                .normalize_or(Vec3::Z);
            let local_outward_normal = if raw_local_n.z.abs() > 0.96 {
                Vec3::new(0.0, 0.0, raw_local_n.z.signum())
            } else if raw_local_n.x.abs() > 0.96 {
                Vec3::new(raw_local_n.x.signum(), 0.0, 0.0)
            } else if raw_local_n.y.abs() > 0.96 {
                Vec3::new(0.0, raw_local_n.y.signum(), 0.0)
            } else {
                raw_local_n
            };
            let rest_radial_half_ext = 0.5 * (ctrl.tight_max - ctrl.tight_min);
            let name = ctrl.name.as_str();

            let (kind, local_pivot, local_axis, travel_span_m, max_angle_rad, init_val, momentary) =
                if name.starts_with("Knob_")
                    || name.starts_with("Dial_")
                    || name.starts_with("Encoder_")
                {
                    let is_side_wheel =
                        local_ext.x < local_ext.y * 0.75 && (local_ext.y - local_ext.z).abs() < 0.004;
                    let shaft_axis = if is_side_wheel {
                        Vec3::X
                    } else {
                        local_outward_normal
                    };
                    (
                        ControlKinematicsKind::Rotary,
                        local_center,
                        shaft_axis,
                        0.0,
                        ROTARY_HALF_SWEEP_RAD,
                        0.5,
                        false,
                    )
                } else if name.starts_with("Cursor_Rule") {
                    (
                        ControlKinematicsKind::LinearFader,
                        local_center,
                        Vec3::X,
                        GlbScene::CURSOR_RULE_TRAVEL_METERS,
                        0.0,
                        0.5,
                        false,
                    )
                } else if name.starts_with("Fader_") || name.starts_with("Slider_") {
                    let is_horiz = name.contains("Horiz")
                        || name.contains("Balance")
                        || name.contains("Cross");
                    let world_track = if is_horiz {
                        Vec3::Y
                            .cross(display_outward_normal)
                            .normalize_or(Vec3::X)
                    } else {
                        (Vec3::Y - display_outward_normal * Vec3::Y.dot(display_outward_normal))
                            .normalize_or(Vec3::Y)
                    };
                    let track_local = parent_rot_inv
                        .transform_vector3(world_track)
                        .normalize_or(Vec3::Y);
                    let is_numbered_micro = name
                        .strip_prefix("Fader_")
                        .is_some_and(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()));
                    let travel_span_m = if is_numbered_micro {
                        GlbScene::MICRO_FADER_TRAVEL_METERS
                    } else {
                        let mut max_half = if chassis_ext_y < 0.070 {
                            GlbScene::MICRO_FADER_TRAVEL_METERS * 0.5
                        } else {
                            0.014_f32
                        };

                        // Clamp half-travel against chassis perimeter and co-linear neighbor controls.
                        let abs_track = world_track.abs();
                        let cap_half = 0.5 * (ctrl.tight_max - ctrl.tight_min).abs().dot(abs_track);
                        let c_proj = ctrl.world_center.dot(world_track);
                        let mut cmin_p = f32::MAX;
                        let mut cmax_p = f32::MIN;
                        for mask in 0..8 {
                            let corner = Vec3::new(
                                if mask & 1 == 0 { chassis_min.x } else { chassis_max.x },
                                if mask & 2 == 0 { chassis_min.y } else { chassis_max.y },
                                if mask & 4 == 0 { chassis_min.z } else { chassis_max.z },
                            );
                            let p = corner.dot(world_track);
                            cmin_p = cmin_p.min(p);
                            cmax_p = cmax_p.max(p);
                        }
                        let bound_up = (cmax_p - c_proj - cap_half - 0.003).max(0.004);
                        let bound_dn = (c_proj - cmin_p - cap_half - 0.003).max(0.004);
                        max_half = max_half.min(bound_up).min(bound_dn);

                        let perp_axis = world_track
                            .cross(display_outward_normal)
                            .normalize_or(Vec3::X);
                        let cap_w = (ctrl.tight_max - ctrl.tight_min)
                            .abs()
                            .dot(perp_axis.abs())
                            .max(0.006);
                        for (oi, other) in controls.iter().enumerate() {
                            if oi == ci || other.name.starts_with("Cursor_Rule") {
                                continue;
                            }
                            let lateral = (other.world_center - ctrl.world_center)
                                .dot(perp_axis)
                                .abs();
                            if lateral < cap_w * 0.85 {
                                let gap = (other.world_center - ctrl.world_center)
                                    .dot(world_track)
                                    .abs();
                                let other_half = 0.5
                                    * (other.tight_max - other.tight_min).abs().dot(abs_track);
                                let avail = (gap - cap_half - other_half - 0.002).max(0.004);
                                let peer_is_linear = other.name.starts_with("Fader_")
                                    || other.name.starts_with("Slider_");
                                max_half = max_half.min(if peer_is_linear { avail * 0.5 } else { avail });
                            }
                        }
                        2.0 * max_half.clamp(0.004, 0.014)
                    };

                    (
                        ControlKinematicsKind::LinearFader,
                        local_center,
                        track_local,
                        travel_span_m,
                        0.0,
                        0.5,
                        false,
                    )
                } else if name.starts_with("Wing_") {
                    (
                        ControlKinematicsKind::KineticWing,
                        Vec3::new(lmin.x, local_center.y, local_center.z),
                        Vec3::Z,
                        0.0,
                        WING_HALF_FLARE_RAD,
                        0.5,
                        false,
                    )
                } else if name.starts_with("Switch_") || name.starts_with("Toggle_") {
                    if name.contains("Slide") && local_ext.y > local_ext.z * 2.0 {
                        (
                            ControlKinematicsKind::SlideSwitch,
                            local_center,
                            Vec3::Y,
                            SLIDE_SWITCH_TRAVEL_METERS,
                            0.0,
                            0.5,
                            false,
                        )
                    } else {
                        let axis = if (local_ext.x - local_ext.y).abs() < 0.004 {
                            local_outward_normal
                        } else {
                            Vec3::X
                        };
                        (
                            ControlKinematicsKind::RockerSwitch,
                            local_center,
                            axis,
                            0.0,
                            ROCKER_HALF_TILT_RAD,
                            0.5,
                            false,
                        )
                    }
                } else if name.starts_with("Button_") {
                    (
                        ControlKinematicsKind::PushButton,
                        local_center,
                        local_outward_normal,
                        BUTTON_DEPRESS_METERS,
                        0.0,
                        0.0,
                        true,
                    )
                } else {
                    (
                        ControlKinematicsKind::TouchSensor,
                        local_center,
                        local_outward_normal,
                        0.0,
                        0.0,
                        0.0,
                        false,
                    )
                };

            kinematics.push(ControlKinematics {
                control_index: ci,
                node_index: node_idx,
                kind,
                local_pivot,
                local_axis,
                local_outward_normal,
                rest_local_aabb: (lmin, lmax),
                rest_radial_half_ext,
                travel_span_m,
                max_angle_rad,
                spring: DampedSpring1D::new(init_val),
                active_glow: 0.0,
                momentary,
            });
        }
        for ctrl in &mut controls {
            ctrl.outward_normal_world = display_outward_normal;
        }

        Ok(GlbScene {
            batches,
            controls,
            kinematics,
            nodes,
            node_lookup,
            display_world_aabb: display_world_aabb.or(glass_world_aabb),
            glass_world_aabb,
            controls_world_aabb,
            chassis_world_aabb: (chassis_min, chassis_max),
            explode_axis,
            display_outward_normal,
            tier_offsets_m,
            display_tex_size,
            is_architectural: glb_is_arch,
            total_triangles,
            vram_bytes,
            _textures: uploaded_textures,
            _buffers: mat_buffers,
        })
    }
}

/// Splits a disjoint baked studio-bench slab (common in legacy `hw-*.glb`, `car-*.glb`, and
/// `minimeters-quad.glb` chassis/feet meshes) into its own index list so it receives procedural
/// `StudioPlinthProfile` shading and `DiegeticBounceLight` spill without emitting a double plinth.
fn split_baked_bench_slab(
    positions: &[[f32; 3]],
    indices: &[u32],
) -> Option<(Vec<u32>, Vec<u32>)> {
    if positions.is_empty() || indices.len() < 6 {
        return None;
    }
    let tri_count = indices.len() / 3;
    let mut parent: Vec<usize> = (0..positions.len()).collect();
    fn find(parent: &mut [usize], mut x: usize) -> usize {
        while parent[x] != x {
            let p = parent[x];
            parent[x] = parent[p];
            x = parent[x];
        }
        x
    }
    let mut key_map: HashMap<(i32, i32, i32), usize> = HashMap::with_capacity(positions.len());
    let mut mesh_min_y = f32::MAX;
    for (i, p) in positions.iter().enumerate() {
        mesh_min_y = mesh_min_y.min(p[1]);
        let key = (
            (p[0] * 2000.0).round() as i32,
            (p[1] * 2000.0).round() as i32,
            (p[2] * 2000.0).round() as i32,
        );
        if let Some(&prev) = key_map.get(&key) {
            let ra = find(&mut parent, i);
            let rb = find(&mut parent, prev);
            if ra != rb {
                parent[ra] = rb;
            }
        } else {
            key_map.insert(key, i);
        }
    }
    for tri in indices.chunks_exact(3) {
        let a = find(&mut parent, tri[0] as usize);
        let b = find(&mut parent, tri[1] as usize);
        let c = find(&mut parent, tri[2] as usize);
        if a != b {
            parent[b] = a;
        }
        if a != c {
            parent[c] = a;
        }
    }

    let mut comp_bounds: HashMap<usize, (Vec3, Vec3, usize)> = HashMap::new();
    for tri in indices.chunks_exact(3) {
        let r = find(&mut parent, tri[0] as usize);
        let entry = comp_bounds
            .entry(r)
            .or_insert((Vec3::splat(f32::MAX), Vec3::splat(f32::MIN), 0));
        entry.2 += 1;
        for &vi in tri {
            let p = Vec3::from(positions[vi as usize]);
            entry.0 = entry.0.min(p);
            entry.1 = entry.1.max(p);
        }
    }

    let mut slab_roots = Vec::new();
    let mut slab_tri_total = 0usize;
    for (r, (mn, mx, cnt)) in comp_bounds {
        let w = mx.x - mn.x;
        let h = mx.y - mn.y;
        let d = mx.z - mn.z;
        if w > 0.28 && d > 0.18 && h > 0.002 && h <= 0.042 && (mn.y - mesh_min_y).abs() < 0.005 {
            slab_roots.push(r);
            slab_tri_total += cnt;
        }
    }
    if slab_roots.is_empty() || slab_tri_total >= tri_count {
        return None;
    }

    let mut body_indices = Vec::with_capacity(indices.len() - slab_tri_total * 3);
    let mut slab_indices = Vec::with_capacity(slab_tri_total * 3);
    for tri in indices.chunks_exact(3) {
        let r = find(&mut parent, tri[0] as usize);
        if slab_roots.contains(&r) {
            slab_indices.extend_from_slice(tri);
        } else {
            body_indices.extend_from_slice(tri);
        }
    }
    Some((body_indices, slab_indices))
}

fn build_pbr_pipeline(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    transparent: bool,
    sample_count: u32,
) -> wgpu::RenderPipeline {
    let blend = transparent.then_some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING);
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(if transparent { "sonora_pbr_blend" } else { "sonora_pbr_opaque" }),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_main"),
            compilation_options: Default::default(),
            buffers: &[Some(VertexPbr::LAYOUT), Some(InstanceData::LAYOUT)],
        },
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: if transparent { None } else { Some(wgpu::Face::Back) },
            ..Default::default()
        },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth24Plus,
            depth_write_enabled: Some(!transparent),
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
            entry_point: Some("fs_main"),
            compilation_options: Default::default(),
            targets: &[Some(wgpu::ColorTargetState {
                format: wgpu::TextureFormat::Rgba16Float,
                blend,
                write_mask: wgpu::ColorWrites::ALL,
            })],
        }),
        multiview_mask: None,
        cache: None,
    })
}

fn image_to_rgba8(img: &gltf::image::Data) -> (Vec<u8>, u32, u32) {
    let count = (img.width * img.height) as usize;
    let rgba = match img.format {
        gltf::image::Format::R8G8B8A8 => img.pixels.clone(),
        gltf::image::Format::R8G8B8 => {
            let mut out = Vec::with_capacity(count * 4);
            for c in img.pixels.chunks_exact(3) {
                out.extend_from_slice(&[c[0], c[1], c[2], 255]);
            }
            out
        }
        _ => {
            let mut out = vec![255u8; count * 4];
            for i in 0..count.min(img.pixels.len()) {
                let v = img.pixels[i];
                out[i * 4] = v;
                out[i * 4 + 1] = v;
                out[i * 4 + 2] = v;
            }
            out
        }
    };
    (rgba, img.width, img.height)
}

fn upload_mipmapped_rgba8(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    base: &[u8],
    width: u32,
    height: u32,
    srgb: bool,
) -> (wgpu::Texture, wgpu::TextureView, u64) {
    let mips = ((width.max(height) as f32).log2().floor() as u32 + 1).min(8);
    let format = if srgb {
        wgpu::TextureFormat::Rgba8UnormSrgb
    } else {
        wgpu::TextureFormat::Rgba8Unorm
    };
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("sonora_pbr_packed_tex"),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: mips,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });

    let mut cur_w = width;
    let mut cur_h = height;
    let mut cur = base.to_vec();
    let mut bytes = 0u64;

    for mip in 0..mips {
        bytes += cur.len() as u64;
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &tex,
                mip_level: mip,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &cur,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(cur_w * 4),
                rows_per_image: Some(cur_h),
            },
            wgpu::Extent3d {
                width: cur_w,
                height: cur_h,
                depth_or_array_layers: 1,
            },
        );
        if mip + 1 < mips {
            let nw = (cur_w / 2).max(1);
            let nh = (cur_h / 2).max(1);
            let mut next = vec![0u8; (nw * nh * 4) as usize];
            for y in 0..nh {
                for x in 0..nw {
                    let mut sum = [0u32; 4];
                    for dy in 0..2 {
                        let sy = (y * 2 + dy).min(cur_h - 1);
                        for dx in 0..2 {
                            let sx = (x * 2 + dx).min(cur_w - 1);
                            let idx = ((sy * cur_w + sx) * 4) as usize;
                            for c in 0..4 {
                                sum[c] += cur[idx + c] as u32;
                            }
                        }
                    }
                    let dst = ((y * nw + x) * 4) as usize;
                    for c in 0..4 {
                        next[dst + c] = (sum[c] / 4) as u8;
                    }
                }
            }
            cur_w = nw;
            cur_h = nh;
            cur = next;
        }
    }

    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view, bytes)
}

fn classify_glass_and_display(mat_name_lower: &str, alpha_mode: gltf::material::AlphaMode) -> (bool, bool) {
    let is_glass = mat_name_lower.contains("glass") || alpha_mode == gltf::material::AlphaMode::Blend;
    let is_display = !is_glass
        && (mat_name_lower.contains("display")
            || mat_name_lower.contains("vfd")
            || mat_name_lower.contains("oel")
            || mat_name_lower.contains("minimeters"));
    (is_glass, is_display)
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn glb_glass_and_display_classification_has_zero_collisions() {
        let cases: &[(&str, gltf::material::AlphaMode, bool, bool)] = &[
            ("mat_smoked_glass", gltf::material::AlphaMode::Blend, true, false),
            ("glass_bezel_ar", gltf::material::AlphaMode::Opaque, true, false),
            ("acrylic_cover", gltf::material::AlphaMode::Blend, true, false),
            ("mat_vfd_display", gltf::material::AlphaMode::Opaque, false, true),
            ("mat_oel_display", gltf::material::AlphaMode::Opaque, false, true),
            ("mat_display_screen", gltf::material::AlphaMode::Opaque, false, true),
            ("mat_minimeters_screen", gltf::material::AlphaMode::Opaque, false, true),
            ("glass_vfd_cover", gltf::material::AlphaMode::Blend, true, false),
            ("mat_champagne_metal", gltf::material::AlphaMode::Opaque, false, false),
            ("mat_enamel_body", gltf::material::AlphaMode::Opaque, false, false),
        ];
        for &(mname, alpha, exp_glass, exp_disp) in cases {
            let (is_glass, is_display) = classify_glass_and_display(mname, alpha);
            assert!(
                !(is_glass && is_display),
                "{mname}: classified as both glass and display"
            );
            assert_eq!(
                (is_glass, is_display),
                (exp_glass, exp_disp),
                "{mname} ({alpha:?}) classification mismatch"
            );
        }
    }
}
