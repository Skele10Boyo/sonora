use std::collections::HashMap;

use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Quat, Vec3};

use crate::picking::InteractiveControl;


pub use crate::glb_loader::PbrSharedPipeline;
pub use crate::kinematics::{
    ControlKinematics, ControlKinematicsKind, BUTTON_DEPRESS_METERS, CONTROL_KINEMATICS_OMEGA,
    CONTROL_KINEMATICS_ZETA, EXPLODE_TIER0_CHASSIS_M, EXPLODE_TIER1_DISPLAY_M,
    EXPLODE_TIER2_CONTROLS_M, EXPLODE_TIER3_GLASS_M, ROCKER_HALF_TILT_RAD, ROTARY_HALF_SWEEP_RAD,
    SLIDE_SWITCH_TRAVEL_METERS, WING_HALF_FLARE_RAD,
};
pub use crate::stage_optics::{
    eval_anisotropic_ggx_safe, eval_mgf2_thin_film_fresnel, eval_power_on_ceremony, CeremonySample,
    StageOpticsState, CEREMONY_DURATION_SEC, CEREMONY_FILAMENT_END_SEC, CEREMONY_RELAY_LOCK_SEC,
};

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
    pub params: [f32; 4], // [emissive_boost, active_glow, role (0=std,1=rotZ,2=rotX,3=plinth), r_outer_m]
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
    pub quality: [f32; 4],        // [exposure, mode_warmth, time_sec, msaa_samples]
    pub bounce_pos: [f32; 4],     // [emitter_x, emitter_y, emitter_z, falloff_radius_m]
    pub bounce_color: [f32; 4],   // [linear_r, linear_g, linear_b, bounce_power]
    pub bounce_rect: [f32; 4],    // [disp_half_w, disp_half_h, disp_z_front, console_bottom_y]
    pub chassis_foot: [f32; 4],   // [foot_cx, foot_cz, foot_half_w, foot_half_d]
    pub plinth_albedo: [f32; 4],  // [albedo_r, albedo_g, albedo_b, roughness]
    pub stage_key: [f32; 4],      // [key_r, key_g, key_b, plinth_clearcoat]
    pub stage_rim: [f32; 4],      // [rim_r, rim_g, rim_b, plinth_metallic]
    pub stage_fill_ibl: [f32; 4], // [fill_r, fill_g, fill_b, ibl_ambient_mult]
    pub stage_ibl_tint: [f32; 4], // [ibl_r, ibl_g, ibl_b, walnut_weight]
    pub stage_fx: [f32; 4],       // [titanium_weight, oled_weight, ceremony_anode_gain, ceremony_filament_680nm]
    pub explode_vec: [f32; 4],    // [axis_x, axis_y, axis_z, explode_t]
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub(crate) struct MaterialUniform {
    pub(crate) base_color_factor: [f32; 4],
    pub(crate) emissive_factor: [f32; 4], // .w = use_display_tex (0=pbr, 1=display, 2=backlit, 3=sculpture_emitter, 4=mercury)
    pub(crate) pbr_flags: [f32; 4],       // [metallic, roughness, anisotropy, clearcoat]
    pub(crate) glass_flags: [f32; 4],     // [is_glass, tier_explode_m, clearcoat_rough, ibl_intensity]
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

    pub(crate) fn world_aabb(&self, model: Mat4) -> (Vec3, Vec3) {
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
    pub kinematics: Vec<ControlKinematics>,
    pub nodes: Vec<NodeInstanceRecord>,
    pub node_lookup: HashMap<String, usize>,
    pub display_world_aabb: Option<(Vec3, Vec3)>,
    pub glass_world_aabb: Option<(Vec3, Vec3)>,
    pub controls_world_aabb: Option<(Vec3, Vec3)>,
    pub chassis_world_aabb: (Vec3, Vec3),
    pub explode_axis: Vec3,
    pub display_outward_normal: Vec3,
    pub tier_offsets_m: [f32; 4],
    pub display_tex_size: (u32, u32),
    pub is_architectural: bool,
    pub total_triangles: u32,
    pub vram_bytes: u64,
    pub(crate) _textures: Vec<wgpu::Texture>,
    pub(crate) _buffers: Vec<wgpu::Buffer>,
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

    fn update_control_bounds_from_model(&mut self, ci: usize, model: Mat4) {
        let Some(ctrl) = self.controls.get_mut(ci) else {
            return;
        };
        if let Some(kin) = self.kinematics.get(ci) {
            let world_center = model.transform_point3(kin.local_pivot);
            let n_out = model
                .transform_vector3(kin.local_outward_normal)
                .normalize_or(self.display_outward_normal);
            let (tight_min, tight_max) = if kin.kind == ControlKinematicsKind::Rotary {
                // Keep rotary collider footprint rotation-invariant so 45 deg turns never bloat into neighbors.
                (
                    world_center - kin.rest_radial_half_ext,
                    world_center + kin.rest_radial_half_ext,
                )
            } else {
                let (lmin, lmax) = kin.rest_local_aabb;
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
                (w_min, w_max)
            };
            ctrl.tight_min = tight_min;
            ctrl.tight_max = tight_max;
            ctrl.min = tight_min - Vec3::splat(0.004);
            ctrl.max = tight_max + Vec3::splat(0.004);
            ctrl.world_center = world_center;
            ctrl.outward_normal_world = n_out;
            let he = 0.5 * (tight_max - tight_min);
            ctrl.hit_radius = he.x.max(he.y).max(he.z).max(0.004);
        } else if let Some(&node_idx) = self.node_lookup.get(&ctrl.name) {
            let rec = &self.nodes[node_idx];
            let (min, max) = rec.world_aabb(model);
            ctrl.min = min;
            ctrl.max = max;
            ctrl.tight_min = min + Vec3::splat(0.004);
            ctrl.tight_max = max - Vec3::splat(0.004);
            ctrl.world_center = 0.5 * (ctrl.tight_min + ctrl.tight_max);
            ctrl.outward_normal_world = self.display_outward_normal;
        }
    }

    fn upload_node_record(&mut self, queue: &wgpu::Queue, node_idx: usize, active_glow: Option<f32>) {
        let (model, control_index, batch_index, instance_index) = {
            let rec = &self.nodes[node_idx];
            (
                rec.effective_matrix(),
                rec.control_index,
                rec.batch_index,
                rec.instance_index,
            )
        };
        if let Some(ci) = control_index {
            self.update_control_bounds_from_model(ci, model);
        }
        if let Some(batch) = self.batches.get_mut(batch_index) {
            if let Some(inst) = batch.instances.get_mut(instance_index) {
                inst.model = model.to_cols_array_2d();
                if let Some(glow) = active_glow {
                    inst.params[1] = glow;
                }
                let offset = (instance_index * std::mem::size_of::<InstanceData>()) as u64;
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
        let (model, batch_index, instance_index, control_index) = {
            let rec = &mut self.nodes[node_idx];
            rec.local_translation = local_offset;
            rec.local_scale = local_scale;
            (
                rec.effective_matrix(),
                rec.batch_index,
                rec.instance_index,
                rec.control_index,
            )
        };
        if let Some(ci) = control_index {
            self.update_control_bounds_from_model(ci, model);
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
    pub const FADER_TRAVEL_METERS: f32 = 0.028;

    /// Vertical slot travel (meters) for 1-DIN car micro-faders (`Fader_0..8`, `±6 mm`).
    pub const MICRO_FADER_TRAVEL_METERS: f32 = 0.012;

    /// Horizontal travel (meters) for `blueprint` articulated 3D cursor straightedge (`Cursor_Rule`).
    pub const CURSOR_RULE_TRAVEL_METERS: f32 = 0.336;

    fn apply_kinematics_pose(&mut self, kin_idx: usize) -> bool {
        let (node_idx, ctrl_idx, rot, trans, glow) = {
            let Some(kin) = self.kinematics.get(kin_idx) else {
                return false;
            };
            let Some(rec) = self.nodes.get(kin.node_index) else {
                return false;
            };
            let (r, t) = kin.local_transform_for(kin.spring.value, rec.base_scale * rec.local_scale);
            (kin.node_index, kin.control_index, r, t, kin.active_glow)
        };
        let (model, batch_index, instance_index) = {
            let rec = &mut self.nodes[node_idx];
            rec.local_rotation = rot;
            rec.local_translation = trans;
            (rec.effective_matrix(), rec.batch_index, rec.instance_index)
        };
        self.update_control_bounds_from_model(ctrl_idx, model);
        if let Some(batch) = self.batches.get_mut(batch_index) {
            if let Some(inst) = batch.instances.get_mut(instance_index) {
                inst.model = model.to_cols_array_2d();
                inst.params[1] = glow;
                batch.dirty = true;
            }
        }
        true
    }

    /// Sets a smooth critically-damped spring goal (`zeta = 0.88`, `omega = 34.0`) for an interactive control.
    pub fn set_control_target(&mut self, control_idx: usize, norm_val: f32, active: bool) {
        let v = norm_val.clamp(0.0, 1.0);
        if let Some(ctrl) = self.controls.get_mut(control_idx) {
            ctrl.normalized_value = v;
            ctrl.manual_engaged = true;
        }
        if let Some(kin) = self.kinematics.get_mut(control_idx) {
            let target = if kin.momentary && !active {
                0.0
            } else {
                kin.spring_value_for_norm(v)
            };
            kin.spring.set_goal(target);
            kin.active_glow = if active { 1.0 } else { 0.0 };
        }
    }

    /// Snaps an interactive control directly to `norm_val` and flushes its GPU matrix immediately.
    /// Used by deterministic headless verification suites and `set_control_visual`.
    pub fn set_control_value_immediate(
        &mut self,
        queue: &wgpu::Queue,
        control_idx: usize,
        norm_val: f32,
        active: bool,
    ) {
        let v = norm_val.clamp(0.0, 1.0);
        if let Some(ctrl) = self.controls.get_mut(control_idx) {
            ctrl.normalized_value = v;
            ctrl.manual_engaged = true;
        }
        if let Some(kin) = self.kinematics.get_mut(control_idx) {
            let target = if kin.kind == ControlKinematicsKind::PushButton && !active {
                0.0
            } else {
                kin.spring_value_for_norm(v)
            };
            kin.spring.snap(target);
            kin.active_glow = if active { 1.0 } else { 0.0 };
            let _ = self.apply_kinematics_pose(control_idx);
            self.flush_articulated_batches(queue);
        }
    }

    /// Snaps a named interactive control immediately for deterministic headless verification.
    pub fn set_control_by_name_immediate(
        &mut self,
        queue: &wgpu::Queue,
        name: &str,
        norm_val: f32,
        active: bool,
    ) -> bool {
        let Some(ci) = self.controls.iter().position(|c| c.name == name) else {
            return false;
        };
        self.set_control_value_immediate(queue, ci, norm_val, active);
        true
    }

    /// Applies visual scene slot `custom_params: [f32; 3]` across continuous controls (`Rotary`/`LinearFader`/`KineticWing`).
    pub fn apply_custom_params_kinematics(&mut self, queue: &wgpu::Queue, params: [f32; 3], immediate: bool) {
        let continuous_indices: Vec<usize> = self
            .kinematics
            .iter()
            .filter(|k| {
                matches!(
                    k.kind,
                    ControlKinematicsKind::Rotary
                        | ControlKinematicsKind::LinearFader
                        | ControlKinematicsKind::KineticWing
                )
            })
            .map(|k| k.control_index)
            .collect();
        for (slot_i, ci) in continuous_indices.into_iter().take(3).enumerate() {
            let v = sonora_core::fin0(params[slot_i]).clamp(0.0, 1.0);
            if immediate {
                self.set_control_value_immediate(queue, ci, v, false);
            } else {
                self.set_control_target(ci, v, false);
            }
        }
    }

    /// Steps every active `ControlKinematics` critically-damped spring (`zeta = 0.88`, `omega = 34.0`)
    /// and uploads dirty instanced batches with zero unnecessary GPU writes when settled.
    pub fn tick_control_kinematics(&mut self, queue: &wgpu::Queue, dt_sec: f32) -> bool {
        let dt = if dt_sec.is_finite() && dt_sec > 0.0 {
            dt_sec.min(0.25)
        } else {
            return false;
        };
        let mut dirty_indices = Vec::new();
        for (ki, kin) in self.kinematics.iter_mut().enumerate() {
            if !kin.spring.is_at_rest() {
                kin.spring
                    .step(dt, CONTROL_KINEMATICS_OMEGA, CONTROL_KINEMATICS_ZETA);
                dirty_indices.push(ki);
            }
        }
        if dirty_indices.is_empty() {
            return false;
        }
        for ki in dirty_indices {
            let _ = self.apply_kinematics_pose(ki);
        }
        self.flush_articulated_batches(queue);
        true
    }

    /// Updates a picked knob/fader/button/cursor instance transform immediately via `ControlKinematics`.
    pub fn set_control_visual(&mut self, queue: &wgpu::Queue, control_idx: usize, norm_val: f32, active: bool) {
        self.set_control_value_immediate(queue, control_idx, norm_val, active);
    }
}

