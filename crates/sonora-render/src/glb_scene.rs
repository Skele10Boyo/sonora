use std::collections::HashMap;
use std::path::Path;

use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Quat, Vec3};
use sonora_core::{DampedSpring1D, StudioPlinthProfile, SPRING_ZETA_DEFAULT};
use wgpu::util::DeviceExt;

use crate::audio_gpu::AudioGroup0Resources;
use crate::ibl::StudioIblResources;
use crate::picking::{classify_control_name, InteractiveControl};

pub const CEREMONY_DURATION_SEC: f32 = 0.420;
pub const CEREMONY_FILAMENT_END_SEC: f32 = 0.280;
pub const CEREMONY_RELAY_LOCK_SEC: f32 = 0.310;
pub const EXPLODE_TIER0_CHASSIS_M: f32 = 0.0;
pub const EXPLODE_TIER1_DISPLAY_M: f32 = 0.024;
pub const EXPLODE_TIER2_CONTROLS_M: f32 = 0.046;
pub const EXPLODE_TIER3_GLASS_M: f32 = 0.068;
const PLINTH_SPRING_OMEGA: f32 = 17.5;
const EXPLODE_SPRING_OMEGA: f32 = 18.0;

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

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CeremonySample {
    pub progress_01: f32,
    pub display_anode_gain: f32,
    pub filament_680nm_glow: f32,
    pub relay_locked: bool,
    pub effective_radiance_ramp: f32,
}

#[inline]
fn smoothstep_f32(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = ((x - edge0) / (edge1 - edge0).max(1.0e-6)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Evaluates the `420 ms` cold-cathode & protection-relay electrical power-on ceremony envelope.
///
/// - `0..280 ms`: warm `680 nm` cathode filament pre-glow while active display segments hold muted.
/// - `310 ms`: protection-relay lock.
/// - `310..420 ms`: smooth capacitor charge-up sweep into full display anode radiance (`1.0`).
pub fn eval_power_on_ceremony(elapsed_sec: f32) -> CeremonySample {
    let t = if elapsed_sec.is_finite() {
        elapsed_sec.max(0.0)
    } else {
        CEREMONY_DURATION_SEC
    };
    let progress_01 = (t / CEREMONY_DURATION_SEC).clamp(0.0, 1.0);
    let relay_locked = t >= CEREMONY_RELAY_LOCK_SEC;
    let display_anode_gain = if t >= CEREMONY_DURATION_SEC {
        1.0
    } else if t < CEREMONY_RELAY_LOCK_SEC {
        0.045 * smoothstep_f32(0.0, CEREMONY_RELAY_LOCK_SEC, t)
    } else {
        let u = ((t - CEREMONY_RELAY_LOCK_SEC) / (CEREMONY_DURATION_SEC - CEREMONY_RELAY_LOCK_SEC))
            .clamp(0.0, 1.0);
        let s = u * u * (3.0 - 2.0 * u);
        let cap = (1.0 - (-3.8 * u).exp()) / (1.0 - (-3.8_f32).exp());
        (0.045 + 0.955 * (cap * 0.55 + s * 0.45)).clamp(0.0, 1.0)
    };
    let filament_680nm_glow = if t >= 0.345 {
        0.0
    } else if t < CEREMONY_FILAMENT_END_SEC {
        smoothstep_f32(0.0, 0.22, t)
    } else {
        1.0 - smoothstep_f32(CEREMONY_FILAMENT_END_SEC, 0.345, t)
    };
    let effective_radiance_ramp = (display_anode_gain * 0.92 + progress_01 * 0.08).clamp(0.0, 1.0);
    CeremonySample {
        progress_01,
        display_anode_gain,
        filament_680nm_glow,
        relay_locked,
        effective_radiance_ramp,
    }
}

/// CPU mirror of `pbr.wgsl` analytic `138 nm` `MgF2` quarter-wave thin-film Airy Fresnel reflectance
/// (`n1 = 1.38`, `d = 138 nm`, `n_sub = 1.88`, `lambdas = [650, 540, 465] nm`) plus bounded
/// secondary inner-wall ghost weight (`<= 0.030`).
pub fn eval_mgf2_thin_film_fresnel(cos_theta0: f32) -> ([f32; 3], f32) {
    let c0 = if cos_theta0.is_finite() {
        cos_theta0.clamp(0.001, 1.0)
    } else {
        1.0
    };
    let n1 = 1.38_f32;
    let n2 = 1.88_f32;
    let d_nm = 138.0_f32;
    let s2 = (1.0 - c0 * c0).max(0.0);
    let c1 = (1.0 - s2 / (n1 * n1)).max(1.0e-4).sqrt();
    let c2 = (1.0 - s2 / (n2 * n2)).max(1.0e-4).sqrt();

    let rs01 = (c0 - n1 * c1) / (c0 + n1 * c1).max(1.0e-5);
    let rp01 = (n1 * c0 - c1) / (n1 * c0 + c1).max(1.0e-5);
    let rs12 = (n1 * c1 - n2 * c2) / (n1 * c1 + n2 * c2).max(1.0e-5);
    let rp12 = (n2 * c1 - n1 * c2) / (n2 * c1 + n1 * c2).max(1.0e-5);

    let lambdas = [650.0_f32, 540.0_f32, 465.0_f32];
    let mut rgb = [0.0_f32; 3];
    for i in 0..3 {
        let delta = 4.0 * std::f32::consts::PI * n1 * d_nm * c1 / lambdas[i];
        let cd = delta.cos();
        let rs_num = rs01 * rs01 + rs12 * rs12 + 2.0 * rs01 * rs12 * cd;
        let rs_den = (1.0 + rs01 * rs01 * rs12 * rs12 + 2.0 * rs01 * rs12 * cd).max(1.0e-5);
        let rp_num = rp01 * rp01 + rp12 * rp12 + 2.0 * rp01 * rp12 * cd;
        let rp_den = (1.0 + rp01 * rp01 * rp12 * rp12 + 2.0 * rp01 * rp12 * cd).max(1.0e-5);
        let r_airy = (0.5 * (rs_num / rs_den + rp_num / rp_den)).clamp(0.0, 1.0);
        rgb[i] = if r_airy.is_finite() { r_airy } else { 0.0 };
    }
    let ghost_w = (0.010 + 0.020 * (1.0 - c2).clamp(0.0, 1.0).powi(4)).clamp(0.0, 0.030);
    (rgb, ghost_w)
}

/// CPU mirror of `pbr.wgsl` branchless `NaN`-proof anisotropic GGX NDF + Smith visibility term.
pub fn eval_anisotropic_ggx_safe(
    n_in: Vec3,
    t_hint_in: Vec3,
    v_in: Vec3,
    l_in: Vec3,
    roughness_in: f32,
    anisotropy_in: f32,
) -> f32 {
    if !n_in.is_finite() || !v_in.is_finite() || !l_in.is_finite() {
        return 0.0;
    }
    let n = if n_in.length_squared() > 1.0e-10 {
        n_in.normalize()
    } else {
        Vec3::Z
    };
    let v = if v_in.length_squared() > 1.0e-10 {
        v_in.normalize()
    } else {
        return 0.0;
    };
    let l = if l_in.length_squared() > 1.0e-10 {
        l_in.normalize()
    } else {
        return 0.0;
    };
    let h_raw = v + l;
    if h_raw.length_squared() <= 1.0e-10 {
        return 0.0;
    }
    let h = h_raw.normalize();

    let t_hint = if t_hint_in.is_finite() {
        t_hint_in
    } else {
        Vec3::X
    };
    let t_proj = t_hint - n * n.dot(t_hint);
    let t = if t_proj.length_squared() > 1.0e-8 {
        t_proj.normalize()
    } else {
        let fallback_up = if n.z.abs() < 0.999 { Vec3::Z } else { Vec3::Y };
        fallback_up.cross(n).normalize_or_zero()
    };
    let b = n.cross(t).normalize_or_zero();

    let r = if roughness_in.is_finite() {
        roughness_in.clamp(0.035, 0.98)
    } else {
        0.5
    };
    let aniso = if anisotropy_in.is_finite() {
        anisotropy_in.clamp(-1.0, 1.0)
    } else {
        0.0
    };
    let ax = (r * (1.0 - aniso * 0.72)).max(0.04);
    let ay = (r * (1.0 + aniso * 0.85)).max(0.06);

    let ndh = n.dot(h).max(0.0);
    let ndv = n.dot(v).max(0.001);
    let ndl = n.dot(l).max(0.001);
    let tdh = t.dot(h);
    let bdh = b.dot(h);

    let q = (tdh * tdh) / (ax * ax) + (bdh * bdh) / (ay * ay) + ndh * ndh;
    let d_aniso = 1.0 / (std::f32::consts::PI * ax * ay * q * q).max(1.0e-5);
    let g_v = 0.25 / (ndv * ndl + 0.15).max(0.15);
    let res = d_aniso * g_v;
    if res.is_finite() && res >= 0.0 {
        res
    } else {
        0.0
    }
}

#[derive(Clone, Copy, Debug)]
struct PlinthProfileParams {
    albedo_rough: [f32; 4], // [r, g, b, roughness]
    key_rgb: [f32; 3],
    rim_rgb: [f32; 3],
    fill_rgb: [f32; 3],
    ibl_tint_scale: [f32; 4], // [tint_r, tint_g, tint_b, ibl_ambient_mult]
    clear_rgb: [f32; 3],
    surface_meta: [f32; 2], // [clearcoat, metallic]
    weights: [f32; 4],      // [obsidian, walnut, titanium, oled]
}

fn plinth_profile_params(profile: StudioPlinthProfile) -> PlinthProfileParams {
    match profile {
        StudioPlinthProfile::ObsidianSlate => PlinthProfileParams {
            albedo_rough: [0.014, 0.016, 0.020, 0.68],
            key_rgb: [2.90, 2.72, 2.42],
            rim_rgb: [1.15, 1.55, 2.05],
            fill_rgb: [0.68, 0.72, 0.78],
            ibl_tint_scale: [1.00, 1.00, 1.00, 1.00],
            clear_rgb: [0.015, 0.018, 0.024],
            surface_meta: [0.08, 0.02],
            weights: [1.0, 0.0, 0.0, 0.0],
        },
        StudioPlinthProfile::KissatenWalnut => PlinthProfileParams {
            albedo_rough: [0.052, 0.022, 0.009, 0.44],
            key_rgb: [2.75, 1.98, 1.28],
            rim_rgb: [1.75, 1.08, 0.62],
            fill_rgb: [0.58, 0.44, 0.32],
            ibl_tint_scale: [1.12, 0.88, 0.66, 0.90],
            clear_rgb: [0.012, 0.007, 0.004],
            surface_meta: [0.34, 0.02],
            weights: [0.0, 1.0, 0.0, 0.0],
        },
        StudioPlinthProfile::CleanroomTitanium => PlinthProfileParams {
            albedo_rough: [0.145, 0.158, 0.178, 0.40],
            key_rgb: [2.75, 2.86, 3.05],
            rim_rgb: [1.45, 1.72, 2.15],
            fill_rgb: [0.88, 0.94, 1.04],
            ibl_tint_scale: [0.94, 1.00, 1.08, 1.12],
            clear_rgb: [0.036, 0.042, 0.052],
            surface_meta: [0.14, 0.42],
            weights: [0.0, 0.0, 1.0, 0.0],
        },
        StudioPlinthProfile::OledMidnightVoid => PlinthProfileParams {
            albedo_rough: [0.005, 0.006, 0.008, 0.54],
            key_rgb: [0.18, 0.20, 0.25],
            rim_rgb: [0.36, 0.48, 0.68],
            fill_rgb: [0.04, 0.045, 0.055],
            ibl_tint_scale: [0.32, 0.36, 0.44, 0.14],
            clear_rgb: [0.000, 0.000, 0.000],
            surface_meta: [0.18, 0.04],
            weights: [0.0, 0.0, 0.0, 1.0],
        },
    }
}

/// Wave 18A stage lighting, studio plinth crossfade (`zeta = 0.86`), and power-on ceremony state.
/// Stored inside `PbrSharedPipeline` so `SonoraRenderer` gains `0` new fields.
#[derive(Clone, Debug)]
pub struct StageOpticsState {
    target_plinth: StudioPlinthProfile,
    plinth_albedo_rough: [DampedSpring1D; 4],
    key_rgb: [DampedSpring1D; 3],
    rim_rgb: [DampedSpring1D; 3],
    fill_rgb: [DampedSpring1D; 3],
    ibl_tint_scale: [DampedSpring1D; 4],
    clear_rgb: [DampedSpring1D; 3],
    surface_meta: [DampedSpring1D; 2],
    profile_weights: [DampedSpring1D; 4],
    ceremony_active: bool,
    ceremony_elapsed_sec: f32,
    exploded: bool,
    explode_spring: DampedSpring1D,
}

impl Default for StageOpticsState {
    fn default() -> Self {
        let p = plinth_profile_params(StudioPlinthProfile::ObsidianSlate);
        Self {
            target_plinth: StudioPlinthProfile::ObsidianSlate,
            plinth_albedo_rough: p.albedo_rough.map(DampedSpring1D::new),
            key_rgb: p.key_rgb.map(DampedSpring1D::new),
            rim_rgb: p.rim_rgb.map(DampedSpring1D::new),
            fill_rgb: p.fill_rgb.map(DampedSpring1D::new),
            ibl_tint_scale: p.ibl_tint_scale.map(DampedSpring1D::new),
            clear_rgb: p.clear_rgb.map(DampedSpring1D::new),
            surface_meta: p.surface_meta.map(DampedSpring1D::new),
            profile_weights: p.weights.map(DampedSpring1D::new),
            // Headless default: ceremony already complete (1.0) for deterministic bench baselines.
            ceremony_active: false,
            ceremony_elapsed_sec: 0.50,
            // Headless default: exploded CAD closed (0.0) for deterministic bench baselines.
            exploded: false,
            explode_spring: DampedSpring1D::new(0.0),
        }
    }
}

impl StageOpticsState {
    pub fn studio_plinth(&self) -> StudioPlinthProfile {
        self.target_plinth
    }

    pub fn is_exploded(&self) -> bool {
        self.exploded
    }

    pub fn explode_t(&self) -> f32 {
        self.explode_spring.value.clamp(0.0, 1.0)
    }

    pub fn set_exploded(&mut self, exploded: bool, immediate: bool) {
        self.exploded = exploded;
        let goal = if exploded { 1.0 } else { 0.0 };
        if immediate {
            self.explode_spring.snap(goal);
        } else {
            self.explode_spring.set_goal(goal);
        }
    }

    pub fn toggle_exploded(&mut self) -> bool {
        let next = !self.exploded;
        self.set_exploded(next, false);
        next
    }

    pub fn set_studio_plinth(&mut self, profile: StudioPlinthProfile, immediate: bool) {
        self.target_plinth = profile;
        let p = plinth_profile_params(profile);
        if immediate {
            for (s, v) in self.plinth_albedo_rough.iter_mut().zip(p.albedo_rough) {
                s.snap(v);
            }
            for (s, v) in self.key_rgb.iter_mut().zip(p.key_rgb) {
                s.snap(v);
            }
            for (s, v) in self.rim_rgb.iter_mut().zip(p.rim_rgb) {
                s.snap(v);
            }
            for (s, v) in self.fill_rgb.iter_mut().zip(p.fill_rgb) {
                s.snap(v);
            }
            for (s, v) in self.ibl_tint_scale.iter_mut().zip(p.ibl_tint_scale) {
                s.snap(v);
            }
            for (s, v) in self.clear_rgb.iter_mut().zip(p.clear_rgb) {
                s.snap(v);
            }
            for (s, v) in self.surface_meta.iter_mut().zip(p.surface_meta) {
                s.snap(v);
            }
            for (s, v) in self.profile_weights.iter_mut().zip(p.weights) {
                s.snap(v);
            }
        } else {
            for (s, v) in self.plinth_albedo_rough.iter_mut().zip(p.albedo_rough) {
                s.set_goal(v);
            }
            for (s, v) in self.key_rgb.iter_mut().zip(p.key_rgb) {
                s.set_goal(v);
            }
            for (s, v) in self.rim_rgb.iter_mut().zip(p.rim_rgb) {
                s.set_goal(v);
            }
            for (s, v) in self.fill_rgb.iter_mut().zip(p.fill_rgb) {
                s.set_goal(v);
            }
            for (s, v) in self.ibl_tint_scale.iter_mut().zip(p.ibl_tint_scale) {
                s.set_goal(v);
            }
            for (s, v) in self.clear_rgb.iter_mut().zip(p.clear_rgb) {
                s.set_goal(v);
            }
            for (s, v) in self.surface_meta.iter_mut().zip(p.surface_meta) {
                s.set_goal(v);
            }
            for (s, v) in self.profile_weights.iter_mut().zip(p.weights) {
                s.set_goal(v);
            }
        }
    }

    pub fn cycle_studio_plinth(&mut self) -> StudioPlinthProfile {
        let next = self.target_plinth.cycle_next();
        self.set_studio_plinth(next, false);
        next
    }

    pub fn start_power_on_ceremony(&mut self) {
        self.ceremony_active = true;
        self.ceremony_elapsed_sec = 0.0;
    }

    pub fn set_power_on_ceremony_time(&mut self, elapsed_sec: f32) {
        self.ceremony_active = false;
        self.ceremony_elapsed_sec = if elapsed_sec.is_finite() {
            elapsed_sec.max(0.0)
        } else {
            0.50
        };
    }

    pub fn ceremony_sample(&self) -> CeremonySample {
        eval_power_on_ceremony(self.ceremony_elapsed_sec)
    }

    pub fn tick(&mut self, dt_sec: f32) {
        let dt = if dt_sec.is_finite() && dt_sec > 0.0 {
            dt_sec.min(0.25)
        } else {
            return;
        };
        for s in self
            .plinth_albedo_rough
            .iter_mut()
            .chain(self.key_rgb.iter_mut())
            .chain(self.rim_rgb.iter_mut())
            .chain(self.fill_rgb.iter_mut())
            .chain(self.ibl_tint_scale.iter_mut())
            .chain(self.clear_rgb.iter_mut())
            .chain(self.surface_meta.iter_mut())
            .chain(self.profile_weights.iter_mut())
        {
            s.step(dt, PLINTH_SPRING_OMEGA, SPRING_ZETA_DEFAULT);
        }
        self.explode_spring
            .step(dt, EXPLODE_SPRING_OMEGA, SPRING_ZETA_DEFAULT);
        if self.ceremony_active {
            self.ceremony_elapsed_sec = (self.ceremony_elapsed_sec + dt).min(1.0);
            if self.ceremony_elapsed_sec >= CEREMONY_DURATION_SEC {
                self.ceremony_active = false;
            }
        }
    }

    pub fn clear_color(&self) -> wgpu::Color {
        wgpu::Color {
            r: self.clear_rgb[0].value.clamp(0.0, 1.0) as f64,
            g: self.clear_rgb[1].value.clamp(0.0, 1.0) as f64,
            b: self.clear_rgb[2].value.clamp(0.0, 1.0) as f64,
            a: 1.0,
        }
    }

    pub fn plinth_albedo_vec(&self) -> [f32; 4] {
        [
            self.plinth_albedo_rough[0].value.clamp(0.0, 1.0),
            self.plinth_albedo_rough[1].value.clamp(0.0, 1.0),
            self.plinth_albedo_rough[2].value.clamp(0.0, 1.0),
            self.plinth_albedo_rough[3].value.clamp(0.05, 0.98),
        ]
    }

    pub fn stage_key_vec(&self) -> [f32; 4] {
        [
            self.key_rgb[0].value.max(0.0),
            self.key_rgb[1].value.max(0.0),
            self.key_rgb[2].value.max(0.0),
            self.surface_meta[0].value.clamp(0.0, 1.0),
        ]
    }

    pub fn stage_rim_vec(&self) -> [f32; 4] {
        [
            self.rim_rgb[0].value.max(0.0),
            self.rim_rgb[1].value.max(0.0),
            self.rim_rgb[2].value.max(0.0),
            self.surface_meta[1].value.clamp(0.0, 1.0),
        ]
    }

    pub fn stage_fill_ibl_vec(&self) -> [f32; 4] {
        [
            self.fill_rgb[0].value.max(0.0),
            self.fill_rgb[1].value.max(0.0),
            self.fill_rgb[2].value.max(0.0),
            self.ibl_tint_scale[3].value.clamp(0.0, 2.0),
        ]
    }

    pub fn stage_ibl_tint_vec(&self) -> [f32; 4] {
        [
            self.ibl_tint_scale[0].value.max(0.0),
            self.ibl_tint_scale[1].value.max(0.0),
            self.ibl_tint_scale[2].value.max(0.0),
            self.profile_weights[1].value.clamp(0.0, 1.0),
        ]
    }

    pub fn stage_fx_vec(&self) -> [f32; 4] {
        let cer = self.ceremony_sample();
        [
            self.profile_weights[2].value.clamp(0.0, 1.0),
            self.profile_weights[3].value.clamp(0.0, 1.0),
            cer.display_anode_gain,
            cer.filament_680nm_glow,
        ]
    }
}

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
struct MaterialUniform {
    base_color_factor: [f32; 4],
    emissive_factor: [f32; 4], // .w = use_display_tex (0=pbr, 1=display, 2=backlit, 3=sculpture_emitter, 4=mercury)
    pbr_flags: [f32; 4],       // [metallic, roughness, anisotropy, clearcoat]
    glass_flags: [f32; 4],     // [is_glass, tier_explode_m, clearcoat_rough, ibl_intensity]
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
