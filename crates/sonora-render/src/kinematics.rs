use glam::{Quat, Vec3};
use sonora_core::DampedSpring1D;

pub const EXPLODE_TIER0_CHASSIS_M: f32 = 0.0;
pub const EXPLODE_TIER1_DISPLAY_M: f32 = 0.024;
pub const EXPLODE_TIER2_CONTROLS_M: f32 = 0.046;
pub const EXPLODE_TIER3_GLASS_M: f32 = 0.068;

pub const CONTROL_KINEMATICS_ZETA: f32 = 0.88;
pub const CONTROL_KINEMATICS_OMEGA: f32 = 34.0;
pub const ROTARY_HALF_SWEEP_RAD: f32 = 135.0_f32 * std::f32::consts::PI / 180.0;
pub const ROCKER_HALF_TILT_RAD: f32 = 9.0_f32 * std::f32::consts::PI / 180.0;
pub const WING_HALF_FLARE_RAD: f32 = 12.0_f32 * std::f32::consts::PI / 180.0;
pub const BUTTON_DEPRESS_METERS: f32 = 0.0014;
pub const SLIDE_SWITCH_TRAVEL_METERS: f32 = 0.0050; // +/- 2.5 mm

/// Physical articulation archetype for an interactive `.glb` control node.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ControlKinematicsKind {
    Rotary,
    LinearFader,
    RockerSwitch,
    SlideSwitch,
    PushButton,
    KineticWing,
    TouchSensor,
}

/// Per-control load-time pivot, articulation axis, clearance bounds, and damped spring state.
/// Stored inside `GlbScene` so `SonoraRenderer` remains locked at 48 fields (`0` new fields).
#[derive(Clone, Debug)]
pub struct ControlKinematics {
    pub control_index: usize,
    pub node_index: usize,
    pub kind: ControlKinematicsKind,
    pub local_pivot: Vec3,
    pub local_axis: Vec3,
    pub local_outward_normal: Vec3,
    pub rest_local_aabb: (Vec3, Vec3),
    pub rest_radial_half_ext: Vec3,
    pub travel_span_m: f32,
    pub max_angle_rad: f32,
    pub spring: DampedSpring1D,
    pub active_glow: f32,
    pub momentary: bool,
}

impl ControlKinematics {
    pub fn spring_value_for_norm(&self, norm_val: f32) -> f32 {
        norm_val.clamp(0.0, 1.0)
    }

    pub fn local_transform_for(&self, val_01: f32, node_scale: Vec3) -> (Quat, Vec3) {
        let v = val_01.clamp(0.0, 1.0);
        match self.kind {
            ControlKinematicsKind::Rotary
            | ControlKinematicsKind::RockerSwitch
            | ControlKinematicsKind::KineticWing => {
                let angle = (v - 0.5) * 2.0 * self.max_angle_rad;
                let axis = if self.local_axis.length_squared() > 1.0e-8 {
                    self.local_axis.normalize()
                } else {
                    Vec3::Z
                };
                let rot = Quat::from_axis_angle(axis, angle);
                let scaled_p = node_scale * self.local_pivot;
                (rot, scaled_p - rot * scaled_p)
            }
            ControlKinematicsKind::LinearFader | ControlKinematicsKind::SlideSwitch => {
                let axis = if self.local_axis.length_squared() > 1.0e-8 {
                    self.local_axis.normalize()
                } else {
                    Vec3::Y
                };
                (Quat::IDENTITY, axis * ((v - 0.5) * self.travel_span_m))
            }
            ControlKinematicsKind::PushButton => {
                let n_out = if self.local_outward_normal.length_squared() > 1.0e-8 {
                    self.local_outward_normal.normalize()
                } else {
                    Vec3::Z
                };
                (Quat::IDENTITY, -n_out * (v * self.travel_span_m))
            }
            ControlKinematicsKind::TouchSensor => (Quat::IDENTITY, Vec3::ZERO),
        }
    }
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn control_kinematics_rotary_fader_switch_button_wing_and_spring() {
        let make_kin = |kind, pivot, axis, max_angle_rad, travel_span_m| ControlKinematics {
            control_index: 0,
            node_index: 0,
            kind,
            local_pivot: pivot,
            local_axis: axis,
            local_outward_normal: Vec3::Z,
            rest_local_aabb: (pivot - Vec3::splat(0.01), pivot + Vec3::splat(0.01)),
            rest_radial_half_ext: Vec3::splat(0.01),
            travel_span_m,
            max_angle_rad,
            spring: DampedSpring1D::new(0.5),
            active_glow: 0.0,
            momentary: kind == ControlKinematicsKind::PushButton,
        };

        // Rotary: -135 deg (0.0) .. +135 deg (1.0), preserves local pivot centroid
        let pivot = Vec3::new(0.012, -0.008, 0.004);
        let knob = make_kin(
            ControlKinematicsKind::Rotary,
            pivot,
            Vec3::Z,
            ROTARY_HALF_SWEEP_RAD,
            0.0,
        );
        let (r0, t0) = knob.local_transform_for(0.0, Vec3::ONE);
        let (r1, t1) = knob.local_transform_for(1.0, Vec3::ONE);
        let q_lo = Quat::from_rotation_z(-135.0_f32.to_radians());
        let q_hi = Quat::from_rotation_z(135.0_f32.to_radians());
        assert!(r0.angle_between(q_lo).abs() < 1.0e-3 && (r0.dot(q_lo).abs() - 1.0).abs() < 1.0e-6);
        assert!(r1.angle_between(q_hi).abs() < 1.0e-3 && (r1.dot(q_hi).abs() - 1.0).abs() < 1.0e-6);
        assert!((r0 * pivot + t0 - pivot).length() < 1.0e-6);
        assert!((r1 * pivot + t1 - pivot).length() < 1.0e-6);
        let rotated_t = r1 * Vec3::X;
        assert!((rotated_t.dot(Vec3::X) - 135.0_f32.to_radians().cos()).abs() < 1.0e-4);
        assert!((rotated_t.dot(Vec3::Y) - 135.0_f32.to_radians().sin()).abs() < 1.0e-4);

        // Linear Fader: +/- 14 mm
        let fader = make_kin(ControlKinematicsKind::LinearFader, Vec3::ZERO, Vec3::Y, 0.0, 0.028);
        assert!((fader.local_transform_for(0.0, Vec3::ONE).1 - Vec3::new(0.0, -0.014, 0.0)).length() < 1.0e-6);
        assert!((fader.local_transform_for(1.0, Vec3::ONE).1 - Vec3::new(0.0, 0.014, 0.0)).length() < 1.0e-6);

        // Rocker Switch: +/- 9 deg
        let rocker = make_kin(ControlKinematicsKind::RockerSwitch, Vec3::ZERO, Vec3::X, ROCKER_HALF_TILT_RAD, 0.0);
        let q_rocker = Quat::from_rotation_x(9.0_f32.to_radians());
        let r_rocker = rocker.local_transform_for(1.0, Vec3::ONE).0;
        assert!(r_rocker.angle_between(q_rocker).abs() < 1.0e-3 && (r_rocker.dot(q_rocker).abs() - 1.0).abs() < 1.0e-6);

        // Slide Switch: +/- 2.5 mm
        let slide = make_kin(ControlKinematicsKind::SlideSwitch, Vec3::ZERO, Vec3::Y, 0.0, SLIDE_SWITCH_TRAVEL_METERS);
        assert!((slide.local_transform_for(1.0, Vec3::ONE).1.y - 0.0025).abs() < 1.0e-6);

        // Push Button: 1.4 mm inward along -normal
        let btn = make_kin(ControlKinematicsKind::PushButton, Vec3::ZERO, Vec3::Z, 0.0, BUTTON_DEPRESS_METERS);
        assert!((btn.local_transform_for(0.0, Vec3::ONE).1).length() < 1.0e-6);
        assert!((btn.local_transform_for(1.0, Vec3::ONE).1 - Vec3::new(0.0, 0.0, -0.0014)).length() < 1.0e-6);

        // Kinetic Wing: +/- 12 deg hinge flare
        let wing = make_kin(ControlKinematicsKind::KineticWing, Vec3::new(0.0, 0.0, 0.0), Vec3::Z, WING_HALF_FLARE_RAD, 0.0);
        let q_wing = Quat::from_rotation_z(12.0_f32.to_radians());
        let r_wing = wing.local_transform_for(1.0, Vec3::ONE).0;
        assert!(r_wing.angle_between(q_wing).abs() < 1.0e-3 && (r_wing.dot(q_wing).abs() - 1.0).abs() < 1.0e-6);

        // Spring zeta = 0.88, omega = 34.0 smooth convergence
        let mut sp = DampedSpring1D::new(0.0);
        sp.set_goal(1.0);
        let mut peak = 0.0_f32;
        for _ in 0..40 {
            let v = sp.step(1.0 / 120.0, CONTROL_KINEMATICS_OMEGA, CONTROL_KINEMATICS_ZETA);
            peak = peak.max(v);
        }
        assert!((sp.value - 1.0).abs() < 0.005, "spring did not settle: {}", sp.value);
        assert!(peak <= 1.02, "spring overshot excessively: {peak}");
    }
}
