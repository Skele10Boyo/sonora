use std::collections::HashMap;
use std::path::Path;

use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Quat, Vec3};
use wgpu::util::DeviceExt;

use crate::audio_gpu::AudioGroup0Resources;
use crate::ibl::StudioIblResources;
use crate::picking::{classify_control_name, InteractiveControl};

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VertexPbr {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub tangent: [f32; 4],
    pub uv: [f32; 2],
}

impl VertexPbr {
    pub const LAYOUT: wgpu::VertexBufferLayout<'static> = wgpu::VertexBufferLayout {
        array_stride: std::mem::size_of::<VertexPbr>() as wgpu::BufferAddress,
        step_mode: wgpu::VertexStepMode::Vertex,
        attributes: &wgpu::vertex_attr_array![
            0 => Float32x3,
            1 => Float32x3,
            2 => Float32x4,
            3 => Float32x2
        ],
    };
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct InstanceData {
    pub model: [[f32; 4]; 4],
    pub params: [f32; 4], // [emissive_boost, active_glow, 0, 0]
}

impl InstanceData {
    pub const LAYOUT: wgpu::VertexBufferLayout<'static> = wgpu::VertexBufferLayout {
        array_stride: std::mem::size_of::<InstanceData>() as wgpu::BufferAddress,
        step_mode: wgpu::VertexStepMode::Instance,
        attributes: &wgpu::vertex_attr_array![
            4 => Float32x4,
            5 => Float32x4,
            6 => Float32x4,
            7 => Float32x4,
            8 => Float32x4
        ],
    };
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct CameraUniform {
    pub view_proj: [[f32; 4]; 4],
    pub eye_pos: [f32; 4],
    pub quality: [f32; 4],      // [exposure, bloom_threshold, time_sec, msaa_samples]
    pub bounce_pos: [f32; 4],   // [emitter_x, emitter_y, emitter_z, falloff_radius_m]
    pub bounce_color: [f32; 4], // [linear_r, linear_g, linear_b, bounce_power]
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
struct MaterialUniform {
    base_color_factor: [f32; 4],
    emissive_factor: [f32; 4], // .w = use_display_tex (0=pbr, 1=display, 2=backlit, 3=sculpture_emitter)
    pbr_flags: [f32; 4],       // [metallic, roughness, anisotropy, clearcoat]
    glass_flags: [f32; 4],     // [is_glass, ior, clearcoat_rough, ibl_intensity]
}

pub struct InstancedBatch {
    pub vertex_buf: wgpu::Buffer,
    pub index_buf: wgpu::Buffer,
    pub index_count: u32,
    pub instance_buf: wgpu::Buffer,
    pub instances: Vec<InstanceData>,
    pub dirty: bool,
    pub material_bind_group: wgpu::BindGroup,
    pub is_transparent: bool,
    pub triangle_count: u32,
}

/// Runtime transform record for a named glTF node instance allowing O(1) local articulation
/// without re-uploading vertex buffers.
#[derive(Clone, Debug)]
pub struct NodeInstanceRecord {
    pub batch_index: usize,
    pub instance_index: usize,
    pub parent_world: Mat4,
    pub base_translation: Vec3,
    pub base_rotation: Quat,
    pub base_scale: Vec3,
    pub local_translation: Vec3,
    pub local_rotation: Quat,
    pub local_scale: Vec3,
    pub local_aabb: (Vec3, Vec3),
    pub control_index: Option<usize>,
}

impl NodeInstanceRecord {
    pub fn effective_matrix(&self) -> Mat4 {
        let t = self.base_translation + self.base_rotation * self.local_translation;
        let r = self.base_rotation * self.local_rotation;
        let s = self.base_scale * self.local_scale;
        self.parent_world * Mat4::from_scale_rotation_translation(s, r, t)
    }

    fn world_aabb(&self, model: Mat4) -> (Vec3, Vec3) {
        let (lmin, lmax) = self.local_aabb;
        let mut w_min = Vec3::splat(f32::MAX);
        let mut w_max = Vec3::splat(f32::MIN);
        for mask in 0..8 {
            let corner = Vec3::new(
                if mask & 1 == 0 { lmin.x } else { lmax.x },
                if mask & 2 == 0 { lmin.y } else { lmax.y },
                if mask & 4 == 0 { lmin.z } else { lmax.z },
            );
            let wp = model.transform_point3(corner);
            w_min = w_min.min(wp);
            w_max = w_max.max(wp);
        }
        (w_min - Vec3::splat(0.004), w_max + Vec3::splat(0.004))
    }
}

/// Active-only glTF 2.0 `.glb` scene resources dropped immediately on preset switch.
pub struct GlbScene {
    pub batches: Vec<InstancedBatch>,
    pub controls: Vec<InteractiveControl>,
    pub nodes: Vec<NodeInstanceRecord>,
    pub node_lookup: HashMap<String, usize>,
    pub total_triangles: u32,
    pub vram_bytes: u64,
    _textures: Vec<wgpu::Texture>,
    _buffers: Vec<wgpu::Buffer>,
}

impl GlbScene {
    pub fn draw_calls(&self) -> u32 {
        self.batches.len() as u32
    }

    pub fn has_node(&self, name: &str) -> bool {
        self.node_lookup.contains_key(name)
    }

    pub fn node_model_matrix(&self, name: &str) -> Option<Mat4> {
        let &idx = self.node_lookup.get(name)?;
        self.nodes.get(idx).map(NodeInstanceRecord::effective_matrix)
    }

    pub fn node_base_translation(&self, name: &str) -> Option<Vec3> {
        let &idx = self.node_lookup.get(name)?;
        self.nodes.get(idx).map(|n| n.base_translation)
    }

    pub fn node_base_scale(&self, name: &str) -> Option<Vec3> {
        let &idx = self.node_lookup.get(name)?;
        self.nodes.get(idx).map(|n| n.base_scale)
    }

    pub fn node_instance_params(&self, name: &str) -> Option<[f32; 4]> {
        let &idx = self.node_lookup.get(name)?;
        let rec = self.nodes.get(idx)?;
        self.batches
            .get(rec.batch_index)?
            .instances
            .get(rec.instance_index)
            .map(|inst| inst.params)
    }

    fn upload_node_record(&mut self, queue: &wgpu::Queue, node_idx: usize, active_glow: Option<f32>) {
        let rec = &self.nodes[node_idx];
        let model = rec.effective_matrix();
        if let Some(ci) = rec.control_index {
            let (min, max) = rec.world_aabb(model);
            if let Some(ctrl) = self.controls.get_mut(ci) {
                ctrl.min = min;
                ctrl.max = max;
            }
        }
        if let Some(batch) = self.batches.get_mut(rec.batch_index) {
            if let Some(inst) = batch.instances.get_mut(rec.instance_index) {
                inst.model = model.to_cols_array_2d();
                if let Some(glow) = active_glow {
                    inst.params[1] = glow;
                }
                let offset = (rec.instance_index * std::mem::size_of::<InstanceData>()) as u64;
                queue.write_buffer(&batch.instance_buf, offset, bytemuck::bytes_of(inst));
            }
        }
    }

    /// O(1) runtime local rotation override on a named glTF node without vertex buffer re-uploads.
    pub fn set_node_rotation(&mut self, queue: &wgpu::Queue, name: &str, local_rot: Quat) -> bool {
        let Some(&idx) = self.node_lookup.get(name) else {
            return false;
        };
        self.nodes[idx].local_rotation = local_rot;
        self.upload_node_record(queue, idx, None);
        true
    }

    /// O(1) runtime local translation offset override on a named glTF node without vertex buffer re-uploads.
    pub fn set_node_translation(&mut self, queue: &wgpu::Queue, name: &str, local_offset: Vec3) -> bool {
        let Some(&idx) = self.node_lookup.get(name) else {
            return false;
        };
        self.nodes[idx].local_translation = local_offset;
        self.upload_node_record(queue, idx, None);
        true
    }

    /// O(1) runtime local scale override on a named glTF node without vertex buffer re-uploads.
    pub fn set_node_scale(&mut self, queue: &wgpu::Queue, name: &str, local_scale: Vec3) -> bool {
        let Some(&idx) = self.node_lookup.get(name) else {
            return false;
        };
        self.nodes[idx].local_scale = local_scale;
        self.upload_node_record(queue, idx, None);
        true
    }

    /// Stages local translation, scale, and per-instance shader parameters into the CPU instance
    /// buffer and marks its batch dirty without issuing a per-node GPU write_buffer call.
    pub fn stage_node_articulation(
        &mut self,
        name: &str,
        local_offset: Vec3,
        local_scale: Vec3,
        params: [f32; 4],
    ) -> bool {
        let Some(&node_idx) = self.node_lookup.get(name) else {
            return false;
        };
        let rec = &mut self.nodes[node_idx];
        rec.local_translation = local_offset;
        rec.local_scale = local_scale;
        let model = rec.effective_matrix();
        let batch_index = rec.batch_index;
        let instance_index = rec.instance_index;
        let control_index = rec.control_index;
        let new_aabb = control_index.map(|_| rec.world_aabb(model));
        if let (Some(ci), Some((min, max))) = (control_index, new_aabb) {
            if let Some(ctrl) = self.controls.get_mut(ci) {
                ctrl.min = min;
                ctrl.max = max;
            }
        }
        if let Some(batch) = self.batches.get_mut(batch_index) {
            if let Some(inst) = batch.instances.get_mut(instance_index) {
                inst.model = model.to_cols_array_2d();
                inst.params = params;
                batch.dirty = true;
            }
        }
        true
    }

    /// Returns the manually dragged normalized value for a control if the user has engaged it.
    pub fn control_manual_value(&self, name: &str) -> Option<f32> {
        self.controls
            .iter()
            .find(|c| c.name == name)
            .and_then(|c| c.manual_engaged.then_some(c.normalized_value))
    }

    /// Updates a control's normalized value during automated tracking without setting `manual_engaged`.
    pub fn sync_control_normalized(&mut self, name: &str, norm_01: f32) {
        if let Some(ctrl) = self.controls.iter_mut().find(|c| c.name == name) {
            ctrl.normalized_value = norm_01.clamp(0.0, 1.0);
        }
    }

    /// Releases a manual drag override on a control so automated tracking can resume.
    pub fn clear_control_manual(&mut self, name: &str) {
        if let Some(ctrl) = self.controls.iter_mut().find(|c| c.name == name) {
            ctrl.manual_engaged = false;
        }
    }

    /// Uploads every dirty instanced batch with a single `queue.write_buffer` per batch.
    pub fn flush_articulated_batches(&mut self, queue: &wgpu::Queue) {
        for batch in &mut self.batches {
            if batch.dirty {
                queue.write_buffer(&batch.instance_buf, 0, bytemuck::cast_slice(&batch.instances));
                batch.dirty = false;
            }
        }
    }

    /// Vertical slot travel (meters) for 3D graphic EQ faders (`-12 dB .. +12 dB`).
    pub const FADER_TRAVEL_METERS: f32 = 0.032;

    /// Vertical slot travel (meters) for 1-DIN car micro-faders (`Fader_0..8`, `±6 mm`).
    pub const MICRO_FADER_TRAVEL_METERS: f32 = 0.012;

    /// Horizontal travel (meters) for `blueprint` articulated 3D cursor straightedge (`Cursor_Rule`).
    pub const CURSOR_RULE_TRAVEL_METERS: f32 = 0.336;

    /// Updates a picked knob/fader/button/cursor instance transform and uploads directly to GPU via its `NodeInstanceRecord`.
    pub fn set_control_visual(&mut self, queue: &wgpu::Queue, control_idx: usize, norm_val: f32, active: bool) {
        let (node_name, v) = {
            let Some(ctrl) = self.controls.get_mut(control_idx) else {
                return;
            };
            let v = norm_val.clamp(0.0, 1.0);
            ctrl.normalized_value = v;
            if ctrl.name.starts_with("Cursor_Rule") {
                ctrl.manual_engaged = true;
            }
            (ctrl.name.clone(), v)
        };
        let Some(&node_idx) = self.node_lookup.get(&node_name) else {
            return;
        };
        if node_name.starts_with("Knob_") {
            self.nodes[node_idx].local_rotation = Quat::from_rotation_z((v - 0.5) * 4.5);
            self.upload_node_record(queue, node_idx, Some(if active { 1.0 } else { 0.0 }));
        } else if node_name.starts_with("Fader_") {
            let is_micro = node_name
                .strip_prefix("Fader_")
                .is_some_and(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()));
            let travel = if is_micro {
                Self::MICRO_FADER_TRAVEL_METERS
            } else {
                Self::FADER_TRAVEL_METERS
            };
            let offset = Vec3::new(0.0, (v - 0.5) * travel, 0.0);
            let _ = self.set_node_translation(queue, &node_name, offset);
            self.upload_node_record(queue, node_idx, Some(if active { 1.0 } else { 0.0 }));
        } else if node_name.starts_with("Cursor_Rule") {
            self.nodes[node_idx].local_translation =
                Vec3::new((v - 0.5) * Self::CURSOR_RULE_TRAVEL_METERS, 0.0, 0.0);
            self.upload_node_record(queue, node_idx, Some(if active { 1.0 } else { 0.0 }));
        } else if node_name.starts_with("Button_") {
            self.nodes[node_idx].local_translation =
                Vec3::new(0.0, 0.0, if active { -0.0018 } else { 0.0 });
            self.upload_node_record(queue, node_idx, Some(if active { 1.0 } else { 0.0 }));
        } else {
            self.upload_node_record(queue, node_idx, Some(if active { 1.0 } else { 0.0 }));
        }
    }
}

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

        let mut mesh_indices: Vec<usize> = groups.keys().copied().collect();
        mesh_indices.sort();

        for mesh_idx in mesh_indices {
            let gltf_mesh = doc.meshes().nth(mesh_idx).ok_or("missing mesh index")?;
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
            let indices: Vec<u32> = reader
                .read_indices()
                .ok_or("mesh missing indices")?
                .into_u32()
                .collect();

            // Local AABB for ray-picking interactive nodes
            let mut local_min = Vec3::splat(f32::MAX);
            let mut local_max = Vec3::splat(f32::MIN);
            for p in &positions {
                let v = Vec3::from(*p);
                local_min = local_min.min(v);
                local_max = local_max.max(v);
            }

            let verts: Vec<VertexPbr> = (0..positions.len())
                .map(|i| VertexPbr {
                    pos: positions[i],
                    normal: normals[i],
                    tangent: tangents[i],
                    uv: uvs[i],
                })
                .collect();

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

            let entries = groups.remove(&mesh_idx).unwrap();
            let batch_idx = batches.len();
            let mut instances = Vec::with_capacity(entries.len());
            for (inst_idx, raw) in entries.into_iter().enumerate() {
                instances.push(InstanceData {
                    model: raw.world_mat.to_cols_array_2d(),
                    params: [1.0, 0.0, 0.0, 0.0],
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
                let control_index = if let Some(action) = classify_control_name(&raw.name) {
                    let (w_min, w_max) = rec_base.world_aabb(raw.world_mat);
                    let ci = controls.len();
                    controls.push(InteractiveControl {
                        name: raw.name.clone(),
                        action,
                        min: w_min,
                        max: w_max,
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

            let instance_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("sonora_glb_inst_buf"),
                contents: bytemuck::cast_slice(&instances),
                usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            });
            vram_bytes += (instances.len() * std::mem::size_of::<InstanceData>()) as u64;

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
                    [0.0, 1.52, 0.04, 1.30]
                } else {
                    [
                        if is_glass { 1.0 } else { 0.0 },
                        1.52,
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

        Ok(GlbScene {
            batches,
            controls,
            nodes,
            node_lookup,
            total_triangles,
            vram_bytes,
            _textures: uploaded_textures,
            _buffers: mat_buffers,
        })
    }
}

fn build_pbr_pipeline(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    transparent: bool,
    sample_count: u32,
) -> wgpu::RenderPipeline {
    let blend = transparent.then_some(wgpu::BlendState::ALPHA_BLENDING);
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
        let models_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../assets/models");
        let mut entries: Vec<_> = std::fs::read_dir(&models_dir)
            .expect("assets/models directory must exist")
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| p.extension().and_then(|s| s.to_str()) == Some("glb"))
            .collect();
        entries.sort();
        assert!(
            entries.len() >= 70,
            "expected all catalog GLB assets in {:?}, found {}",
            models_dir,
            entries.len()
        );

        let mut glass_nodes = 0usize;
        let mut display_nodes = 0usize;
        for path in entries {
            let fname = path.file_name().unwrap().to_string_lossy();
            let (doc, _, _) = gltf::import(&path)
                .unwrap_or_else(|e| panic!("failed to import {fname}: {e}"));
            for node in doc.nodes() {
                let nname = node.name().unwrap_or("");
                let Some(mesh) = node.mesh() else { continue };
                for prim in mesh.primitives() {
                    let mat = prim.material();
                    let mname = mat.name().unwrap_or("").to_ascii_lowercase();
                    let (is_glass, is_display) = classify_glass_and_display(&mname, mat.alpha_mode());
                    assert!(
                        !(is_glass && is_display),
                        "{fname}/{nname} ({mname}): classified as both glass and display"
                    );
                    if nname.starts_with("Glass_") {
                        assert!(
                            is_glass && !is_display,
                            "{fname}/{nname} ({mname}): Glass_* node misclassified (is_glass={is_glass}, is_display={is_display})"
                        );
                        glass_nodes += 1;
                    } else if nname.starts_with("Display_") {
                        assert!(
                            is_display && !is_glass,
                            "{fname}/{nname} ({mname}): Display_* node misclassified (is_glass={is_glass}, is_display={is_display})"
                        );
                        display_nodes += 1;
                    }
                }
            }
        }
        assert!(
            glass_nodes >= 70 && display_nodes >= 70,
            "expected full catalog coverage, saw glass_nodes={glass_nodes}, display_nodes={display_nodes}"
        );
    }
}
