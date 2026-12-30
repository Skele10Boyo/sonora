use glam::Vec3;
use sonora_core::{DampedSpring1D, StudioPlinthProfile, SPRING_ZETA_DEFAULT};

pub const CEREMONY_DURATION_SEC: f32 = 0.420;
pub const CEREMONY_FILAMENT_END_SEC: f32 = 0.280;
pub const CEREMONY_RELAY_LOCK_SEC: f32 = 0.310;
const PLINTH_SPRING_OMEGA: f32 = 17.5;
const EXPLODE_SPRING_OMEGA: f32 = 18.0;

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

