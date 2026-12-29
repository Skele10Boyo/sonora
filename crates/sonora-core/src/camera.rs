use glam::{Mat4, Vec3, Vec4};

const MAX_PITCH_RAD: f32 = 89.0_f32 * std::f32::consts::PI / 180.0;
const ORBIT_SENSITIVITY_RAD_PER_PX: f32 = 0.0055;
const SPRING_OMEGA_ORBIT: f32 = 34.0;
const SPRING_OMEGA_RESET: f32 = 18.2;
const SPRING_OMEGA_PRESENCE: f32 = 6.5;
const SPRING_OMEGA_CURSOR: f32 = 14.0;
const SPRING_OMEGA_DOLLY: f32 = 18.5;
pub const DRAWER_Z_DOLLY_RATIO: f32 = 1.045;
pub const EXPLODE_Z_DOLLY_RATIO: f32 = 1.12;
const MICRO_PRESENCE_IDLE_SEC: f32 = 3.0;
const MICRO_PRESENCE_MAX_ANGLE_DEG: f32 = 0.14;
const MICRO_PRESENCE_PARALLAX_M: f32 = 0.0015;
const SNAP_EPS: f32 = 1.0e-7;

/// Axis-aligned scene bounding box clamping `TripodOrbitCamera::target` during pan.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SceneAabb {
    pub min: Vec3,
    pub max: Vec3,
}

impl Default for SceneAabb {
    fn default() -> Self {
        Self {
            min: Vec3::new(-4.0, -2.0, -4.0),
            max: Vec3::new(4.0, 2.0, 4.0),
        }
    }
}

impl SceneAabb {
    pub const fn new(min: Vec3, max: Vec3) -> Self {
        Self { min, max }
    }

    #[inline]
    pub fn clamp_point(&self, p: Vec3) -> Vec3 {
        p.clamp(self.min, self.max)
    }
}

/// Canonical stationary home tripod pose for a preset.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TripodPose {
    pub target: Vec3,
    pub yaw_rad: f32,
    pub pitch_rad: f32,
    pub distance: f32,
    pub fov_y_rad: f32,
    pub near: f32,
    pub far: f32,
}

impl Default for TripodPose {
    fn default() -> Self {
        Self {
            target: Vec3::ZERO,
            yaw_rad: 0.0,
            pitch_rad: -12.0_f32.to_radians(),
            distance: 0.92,
            fov_y_rad: 36.0_f32.to_radians(),
            near: 0.02,
            far: 40.0,
        }
    }
}

/// Stationary tripod camera with second-order damped spring (`zeta = 0.86`) orbit/zoom/reset,
/// 1:1 cursor-locked view-plane pan from any askew angle, and opt-in sub-threshold micro-presence.
///
/// Exhibits strictly zero autonomous drift, sway, or bass shake when micro-presence is disabled
/// (the default for deterministic headless bench renders).
#[derive(Clone, Debug, PartialEq)]
pub struct TripodOrbitCamera {
    home: TripodPose,
    bounds: SceneAabb,

    pub target: Vec3,
    pub yaw_rad: f32,
    pub pitch_rad: f32,
    pub distance: f32,

    goal_target: Vec3,
    goal_yaw_rad: f32,
    goal_pitch_rad: f32,
    goal_distance: f32,

    vel_target: Vec3,
    vel_yaw: f32,
    vel_pitch: f32,
    vel_distance: f32,
    reset_glide: bool,

    presence_enabled: bool,
    cursor_idle_sec: f32,
    audio_active: bool,
    interacting: bool,
    presence_phase_sec: f32,
    presence_blend: crate::math::DampedSpring1D,
    cursor_norm_x: crate::math::DampedSpring1D,
    cursor_norm_y: crate::math::DampedSpring1D,
    drawer_dolly_scale: crate::math::DampedSpring1D,
    explode_t: f32,
}

impl TripodOrbitCamera {
    pub fn new(home: TripodPose, bounds: SceneAabb) -> Self {
        let clamped_pitch = home.pitch_rad.clamp(-MAX_PITCH_RAD, MAX_PITCH_RAD);
        let clamped_dist = home.distance.max(0.05);
        let clamped_target = bounds.clamp_point(home.target);
        let clean_home = TripodPose {
            target: clamped_target,
            pitch_rad: clamped_pitch,
            distance: clamped_dist,
            near: home.near.max(0.001),
            far: home.far.max(home.near + 1.0),
            ..home
        };
        Self {
            home: clean_home,
            bounds,
            target: clean_home.target,
            yaw_rad: clean_home.yaw_rad,
            pitch_rad: clean_home.pitch_rad,
            distance: clean_home.distance,
            goal_target: clean_home.target,
            goal_yaw_rad: clean_home.yaw_rad,
            goal_pitch_rad: clean_home.pitch_rad,
            goal_distance: clean_home.distance,
            vel_target: Vec3::ZERO,
            vel_yaw: 0.0,
            vel_pitch: 0.0,
            vel_distance: 0.0,
            reset_glide: false,
            presence_enabled: false,
            cursor_idle_sec: 0.0,
            audio_active: false,
            interacting: false,
            presence_phase_sec: 0.0,
            presence_blend: crate::math::DampedSpring1D::new(0.0),
            cursor_norm_x: crate::math::DampedSpring1D::new(0.0),
            cursor_norm_y: crate::math::DampedSpring1D::new(0.0),
            drawer_dolly_scale: crate::math::DampedSpring1D::new(1.0),
            explode_t: 0.0,
        }
    }

    pub fn home_pose(&self) -> TripodPose {
        self.home
    }

    pub fn bounds(&self) -> SceneAabb {
        self.bounds
    }

    pub fn set_micro_presence_enabled(&mut self, enabled: bool) {
        self.presence_enabled = enabled;
        if !enabled {
            self.presence_blend.snap(0.0);
        }
    }

    pub fn micro_presence_enabled(&self) -> bool {
        self.presence_enabled
    }

    pub fn notify_cursor_activity(&mut self, norm_x: f32, norm_y: f32) {
        self.cursor_idle_sec = 0.0;
        if norm_x.is_finite() {
            self.cursor_norm_x.set_goal(norm_x.clamp(-1.0, 1.0));
        }
        if norm_y.is_finite() {
            self.cursor_norm_y.set_goal(norm_y.clamp(-1.0, 1.0));
        }
    }

    pub fn set_interacting(&mut self, active: bool) {
        self.interacting = active;
        if active {
            self.cursor_idle_sec = 0.0;
        }
    }

    pub fn presence_blend_value(&self) -> f32 {
        self.presence_blend.value
    }

    pub fn set_drawer_open(&mut self, open: bool) {
        self.drawer_dolly_scale
            .set_goal(if open { DRAWER_Z_DOLLY_RATIO } else { 1.0 });
    }

    pub fn snap_drawer_open(&mut self, open: bool) {
        self.drawer_dolly_scale
            .snap(if open { DRAWER_Z_DOLLY_RATIO } else { 1.0 });
    }

    pub fn drawer_dolly_factor(&self) -> f32 {
        self.drawer_dolly_scale.value
    }

    pub fn set_explode_t(&mut self, t: f32) {
        self.explode_t = crate::math::fin0(t).clamp(0.0, 1.0);
    }

    pub fn explode_t(&self) -> f32 {
        self.explode_t
    }

    #[inline]
    pub fn explode_dolly_factor(&self) -> f32 {
        1.0 + (EXPLODE_Z_DOLLY_RATIO - 1.0) * self.explode_t
    }

    #[inline]
    pub fn effective_distance(&self) -> f32 {
        (self.distance * self.drawer_dolly_scale.value * self.explode_dolly_factor()).max(0.05)
    }

    pub fn set_home(&mut self, home: TripodPose, bounds: SceneAabb, snap: bool) {
        let next = Self::new(home, bounds);
        self.home = next.home;
        self.bounds = next.bounds;
        if snap {
            self.target = next.target;
            self.yaw_rad = next.yaw_rad;
            self.pitch_rad = next.pitch_rad;
            self.distance = next.distance;
            self.vel_target = Vec3::ZERO;
            self.vel_yaw = 0.0;
            self.vel_pitch = 0.0;
            self.vel_distance = 0.0;
            self.reset_glide = false;
        }
        self.goal_target = next.goal_target;
        self.goal_yaw_rad = next.goal_yaw_rad;
        self.goal_pitch_rad = next.goal_pitch_rad;
        self.goal_distance = next.goal_distance;
    }

    #[inline]
    fn compute_eye_and_target(&self) -> (Vec3, Vec3) {
        let eff_dist = self.effective_distance();
        if !self.presence_enabled || self.presence_blend.value <= 1.0e-6 {
            let cp = self.pitch_rad.cos();
            let offset = Vec3::new(
                cp * self.yaw_rad.sin(),
                -self.pitch_rad.sin(),
                cp * self.yaw_rad.cos(),
            ) * eff_dist;
            return (self.target + offset, self.target);
        }

        let b = self.presence_blend.value.clamp(0.0, 1.0);
        let dyaw = MICRO_PRESENCE_MAX_ANGLE_DEG.to_radians()
            * (self.presence_phase_sec * 0.43).sin()
            * b;
        let dpitch = (MICRO_PRESENCE_MAX_ANGLE_DEG * 0.72).to_radians()
            * (self.presence_phase_sec * 0.31 + 0.9).sin()
            * b;
        let eff_yaw = self.yaw_rad + dyaw;
        let eff_pitch = (self.pitch_rad + dpitch).clamp(-MAX_PITCH_RAD, MAX_PITCH_RAD);
        let cp = eff_pitch.cos();
        let base_eye = self.target
            + Vec3::new(cp * eff_yaw.sin(), -eff_pitch.sin(), cp * eff_yaw.cos()) * eff_dist;
        let fwd = (self.target - base_eye).normalize_or_zero();
        let right = fwd.cross(Vec3::Y).normalize_or_zero();
        let up_cam = right.cross(fwd);
        let parallax = (right * self.cursor_norm_x.value - up_cam * self.cursor_norm_y.value)
            * (MICRO_PRESENCE_PARALLAX_M * b);
        (base_eye + parallax, self.target + parallax * 0.35)
    }

    /// World-space camera eye position.
    /// Negative `pitch_rad` elevates the camera above `target.y` looking downward.
    #[inline]
    pub fn eye_position(&self) -> Vec3 {
        self.compute_eye_and_target().0
    }

    /// Instantaneous orthonormal camera basis `(forward, right, up_cam)`.
    #[inline]
    pub fn basis(&self) -> (Vec3, Vec3, Vec3) {
        let (eye, tgt) = self.compute_eye_and_target();
        let f = (tgt - eye).normalize_or_zero();
        let world_up = Vec3::Y;
        let r = f.cross(world_up).normalize_or_zero();
        let u_cam = r.cross(f);
        (f, r, u_cam)
    }

    #[inline]
    pub fn view_matrix(&self) -> Mat4 {
        let (eye, tgt) = self.compute_eye_and_target();
        glam::camera::rh::view::look_at_mat4(eye, tgt, Vec3::Y)
    }

    #[inline]
    pub fn proj_matrix(&self, aspect: f32) -> Mat4 {
        // wgpu NDC uses right-handed view space mapped to Z in [0, 1], Y-up (`directx` convention in glam 0.34).
        glam::camera::rh::proj::directx::perspective(
            self.home.fov_y_rad,
            aspect.max(0.05),
            self.home.near,
            self.home.far,
        )
    }

    #[inline]
    pub fn view_proj_matrix(&self, aspect: f32) -> Mat4 {
        self.proj_matrix(aspect) * self.view_matrix()
    }

    /// Left-click drag: orbits `yaw_rad` and clamped `pitch_rad` (`[-89°, +89°]`).
    pub fn orbit_pixels(&mut self, dx_px: f32, dy_px: f32) {
        if !dx_px.is_finite() || !dy_px.is_finite() {
            return;
        }
        self.reset_glide = false;
        self.goal_yaw_rad -= dx_px * ORBIT_SENSITIVITY_RAD_PER_PX;
        self.goal_pitch_rad = (self.goal_pitch_rad - dy_px * ORBIT_SENSITIVITY_RAD_PER_PX)
            .clamp(-MAX_PITCH_RAD, MAX_PITCH_RAD);
    }

    /// Right-click / middle-click drag: 1:1 cursor-locked view-plane pan from any askew angle.
    pub fn pan_pixels(&mut self, dx_px: f32, dy_px: f32, viewport_h_px: f32) {
        if !dx_px.is_finite() || !dy_px.is_finite() {
            return;
        }
        let (_f, r, u_cam) = self.basis();
        let s = (2.0 * self.effective_distance() * (self.home.fov_y_rad * 0.5).tan())
            / viewport_h_px.max(1.0);
        let delta = (-dx_px * r + dy_px * u_cam) * s;
        let next = self.bounds.clamp_point(self.target + delta);
        self.target = next;
        self.goal_target = next;
        self.vel_target = Vec3::ZERO;
    }

    /// Scroll wheel zoom: logarithmic distance dolly.
    pub fn zoom_wheel(&mut self, scroll_lines: f32) {
        if !scroll_lines.is_finite() {
            return;
        }
        self.reset_glide = false;
        let min_d = (self.home.distance * 0.25).max(0.08);
        let max_d = (self.home.distance * 3.5).max(min_d + 0.1);
        self.goal_distance = (self.goal_distance * (-scroll_lines * 0.12).exp()).clamp(min_d, max_d);
    }

    /// `R` / double-click reset: glides smoothly back to `home` tripod pose (`~280 ms`, `zeta = 0.86`).
    pub fn reset_to_tripod(&mut self) {
        self.reset_glide = true;
        self.goal_target = self.home.target;
        self.goal_yaw_rad = self.home.yaw_rad;
        self.goal_pitch_rad = self.home.pitch_rad;
        self.goal_distance = self.home.distance;
    }

    /// Immediately snaps to `home` tripod pose without damping delay.
    pub fn snap_to_tripod(&mut self) {
        self.reset_to_tripod();
        self.reset_glide = false;
        self.target = self.home.target;
        self.yaw_rad = self.home.yaw_rad;
        self.pitch_rad = self.home.pitch_rad;
        self.distance = self.home.distance;
        self.vel_target = Vec3::ZERO;
        self.vel_yaw = 0.0;
        self.vel_pitch = 0.0;
        self.vel_distance = 0.0;
    }

    /// Glides smoothly (`zeta = 0.86`, `SPRING_OMEGA_RESET`) to a saved studio scene camera pose.
    pub fn glide_to_pose(&mut self, yaw_rad: f32, pitch_rad: f32, distance: f32) {
        self.reset_glide = true;
        self.goal_target = self.home.target;
        self.goal_yaw_rad = crate::math::fin0(yaw_rad);
        self.goal_pitch_rad = crate::math::fin0(pitch_rad).clamp(-MAX_PITCH_RAD, MAX_PITCH_RAD);
        let d = crate::math::fin0(distance);
        let max_d = (self.home.far * 0.8).max(0.1);
        self.goal_distance = if d <= 0.05 {
            self.home.distance
        } else {
            d.clamp(0.05, max_d)
        };
    }

    /// Immediately snaps to a saved studio scene camera pose without damping delay.
    pub fn snap_to_pose(&mut self, yaw_rad: f32, pitch_rad: f32, distance: f32) {
        self.glide_to_pose(yaw_rad, pitch_rad, distance);
        self.reset_glide = false;
        self.target = self.goal_target;
        self.yaw_rad = self.goal_yaw_rad;
        self.pitch_rad = self.goal_pitch_rad;
        self.distance = self.goal_distance;
        self.vel_target = Vec3::ZERO;
        self.vel_yaw = 0.0;
        self.vel_pitch = 0.0;
        self.vel_distance = 0.0;
    }

    /// Returns `true` when camera differs noticeably from `home`.
    pub fn is_modified(&self) -> bool {
        (self.target - self.home.target).length_squared() > 1.0e-7
            || (self.yaw_rad - self.home.yaw_rad).abs() > 1.0e-4
            || (self.pitch_rad - self.home.pitch_rad).abs() > 1.0e-4
            || (self.distance - self.home.distance).abs() > 1.0e-4
    }

    /// Steps second-order spring kinematics (`zeta = 0.86`).
    /// Strictly zero mutation when already at rest and micro-presence is disabled.
    pub fn tick(&mut self, dt_sec: f32) {
        let dt = if dt_sec.is_finite() && dt_sec > 0.0 {
            dt_sec.min(0.25)
        } else {
            return;
        };
        let omega = if self.reset_glide {
            SPRING_OMEGA_RESET
        } else {
            SPRING_OMEGA_ORBIT
        };
        let zeta = crate::math::SPRING_ZETA_DEFAULT;

        for axis in 0..3 {
            let mut sp = crate::math::DampedSpring1D {
                value: self.target[axis],
                velocity: self.vel_target[axis],
                goal: self.goal_target[axis],
            };
            self.target[axis] = sp.step(dt, omega, zeta);
            self.vel_target[axis] = sp.velocity;
        }

        let mut sy = crate::math::DampedSpring1D {
            value: self.yaw_rad,
            velocity: self.vel_yaw,
            goal: self.goal_yaw_rad,
        };
        self.yaw_rad = sy.step(dt, omega, zeta);
        self.vel_yaw = sy.velocity;

        let mut sp = crate::math::DampedSpring1D {
            value: self.pitch_rad,
            velocity: self.vel_pitch,
            goal: self.goal_pitch_rad,
        };
        let next_pitch = sp.step(dt, omega, zeta);
        if next_pitch < -MAX_PITCH_RAD {
            self.pitch_rad = -MAX_PITCH_RAD;
            self.vel_pitch = 0.0;
        } else if next_pitch > MAX_PITCH_RAD {
            self.pitch_rad = MAX_PITCH_RAD;
            self.vel_pitch = 0.0;
        } else {
            self.pitch_rad = next_pitch;
            self.vel_pitch = sp.velocity;
        }

        let mut sd = crate::math::DampedSpring1D {
            value: self.distance,
            velocity: self.vel_distance,
            goal: self.goal_distance,
        };
        self.distance = sd.step(dt, omega, zeta).max(0.05);
        self.vel_distance = sd.velocity;

        self.drawer_dolly_scale
            .step(dt, SPRING_OMEGA_DOLLY, zeta);

        if (self.target - self.goal_target).length_squared() <= SNAP_EPS * SNAP_EPS
            && (self.yaw_rad - self.goal_yaw_rad).abs() <= SNAP_EPS
            && (self.pitch_rad - self.goal_pitch_rad).abs() <= SNAP_EPS
            && (self.distance - self.goal_distance).abs() <= SNAP_EPS
        {
            self.reset_glide = false;
        }
    }

    /// Steps second-order camera springs plus optional idle Lissajous/cursor micro-presence.
    pub fn tick_with_audio(&mut self, dt_sec: f32, audio_active: bool) {
        self.tick(dt_sec);
        self.audio_active = audio_active;
        if !self.presence_enabled || !dt_sec.is_finite() || dt_sec <= 0.0 {
            return;
        }
        let dt = dt_sec.min(0.25);
        if self.interacting {
            self.cursor_idle_sec = 0.0;
        } else {
            self.cursor_idle_sec += dt;
        }
        self.presence_phase_sec += dt;
        self.cursor_norm_x
            .step(dt, SPRING_OMEGA_CURSOR, crate::math::SPRING_ZETA_DEFAULT);
        self.cursor_norm_y
            .step(dt, SPRING_OMEGA_CURSOR, crate::math::SPRING_ZETA_DEFAULT);
        let want = if self.cursor_idle_sec >= MICRO_PRESENCE_IDLE_SEC
            && self.audio_active
            && !self.interacting
        {
            1.0
        } else {
            0.0
        };
        self.presence_blend.set_goal(want);
        self.presence_blend
            .step(dt, SPRING_OMEGA_PRESENCE, crate::math::SPRING_ZETA_DEFAULT);
    }

    /// Generates a world-space ray `(origin, dir)` from viewport pixel coordinates.
    pub fn ray_from_pixel(&self, px: f32, py: f32, viewport_w: f32, viewport_h: f32) -> (Vec3, Vec3) {
        let w = viewport_w.max(1.0);
        let h = viewport_h.max(1.0);
        let ndc_x = (px / w) * 2.0 - 1.0;
        let ndc_y = 1.0 - (py / h) * 2.0;
        let inv_vp = self.view_proj_matrix(w / h).inverse();
        let p_near = inv_vp * Vec4::new(ndc_x, ndc_y, 0.0, 1.0);
        let p_far = inv_vp * Vec4::new(ndc_x, ndc_y, 1.0, 1.0);
        let near_w = p_near.truncate() / p_near.w.max(1.0e-6);
        let far_w = p_far.truncate() / p_far.w.max(1.0e-6);
        (near_w, (far_w - near_w).normalize_or_zero())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project_to_px(cam: &TripodOrbitCamera, world_pt: Vec3, w: f32, h: f32) -> (f32, f32) {
        let clip = cam.view_proj_matrix(w / h) * Vec4::new(world_pt.x, world_pt.y, world_pt.z, 1.0);
        let ndc = clip.truncate() / clip.w;
        ((ndc.x * 0.5 + 0.5) * w, (0.5 - ndc.y * 0.5) * h)
    }

    #[test]
    fn stationary_tripod_zero_drift_10k_frames() {
        let pose = TripodPose {
            target: Vec3::new(0.02, 0.04, 0.0),
            yaw_rad: 18.0_f32.to_radians(),
            pitch_rad: -15.0_f32.to_radians(),
            distance: 1.15,
            fov_y_rad: 36.0_f32.to_radians(),
            near: 0.02,
            far: 40.0,
        };
        let mut cam = TripodOrbitCamera::new(pose, SceneAabb::default());
        let eye0 = cam.eye_position();
        let vp0 = cam.view_proj_matrix(16.0 / 9.0);

        for _ in 0..10_000 {
            cam.tick(1.0 / 60.0);
        }

        assert_eq!(cam.eye_position(), eye0, "eye position drifted with zero input");
        assert_eq!(
            cam.view_proj_matrix(16.0 / 9.0),
            vp0,
            "view_proj matrix drifted with zero input"
        );
        assert!(!cam.is_modified());
    }

    #[test]
    fn askew_angle_pan_is_1_to_1_cursor_locked() {
        let bounds = SceneAabb::new(Vec3::splat(-50.0), Vec3::splat(50.0));
        let pose = TripodPose {
            target: Vec3::ZERO,
            yaw_rad: 37.0_f32.to_radians(),
            pitch_rad: -28.0_f32.to_radians(),
            distance: 1.6,
            fov_y_rad: 40.0_f32.to_radians(),
            near: 0.02,
            far: 100.0,
        };

        for (w, h) in [(2560.0_f32, 1440.0_f32), (5120.0_f32, 1440.0_f32)] {
            let mut cam = TripodOrbitCamera::new(pose, bounds);
            let p0 = cam.target;
            let (x0, y0) = project_to_px(&cam, p0, w, h);

            let dx = 137.0_f32;
            let dy = -83.0_f32;
            cam.pan_pixels(dx, dy, h);

            let (x1, y1) = project_to_px(&cam, p0, w, h);
            assert!(
                (x1 - x0 - dx).abs() < 0.01,
                "{w}x{h}: expected dx={dx}, got {}",
                x1 - x0
            );
            assert!(
                (y1 - y0 - dy).abs() < 0.01,
                "{w}x{h}: expected dy={dy}, got {}",
                y1 - y0
            );
        }
    }

    #[test]
    fn orbit_clamps_pitch_and_reset_glides_home() {
        let mut cam = TripodOrbitCamera::new(TripodPose::default(), SceneAabb::default());
        cam.orbit_pixels(120.0, 50_000.0);
        for _ in 0..60 {
            cam.tick(1.0 / 60.0);
        }
        assert!(cam.pitch_rad >= -MAX_PITCH_RAD - 1.0e-5);
        assert!(cam.is_modified());

        cam.zoom_wheel(3.0);
        cam.reset_to_tripod();
        for _ in 0..120 {
            cam.tick(1.0 / 60.0);
        }
        assert!(!cam.is_modified());
        assert!((cam.eye_position() - TripodOrbitCamera::new(TripodPose::default(), SceneAabb::default()).eye_position()).length() < 1.0e-4);
    }

    #[test]
    fn drawer_z_dolly_couples_with_zeta_086_and_restores_exact() {
        let pose = TripodPose::default();
        let mut cam = TripodOrbitCamera::new(pose, SceneAabb::default());
        let eye_closed = cam.eye_position();
        assert_eq!(cam.drawer_dolly_factor(), 1.0);
        assert_eq!(cam.effective_distance(), pose.distance);

        cam.set_drawer_open(true);
        let mut peak_factor = 1.0_f32;
        for _ in 0..90 {
            cam.tick(1.0 / 60.0);
            peak_factor = peak_factor.max(cam.drawer_dolly_factor());
        }
        assert!(
            (cam.drawer_dolly_factor() - DRAWER_Z_DOLLY_RATIO).abs() < 1.0e-4,
            "expected dolly factor {DRAWER_Z_DOLLY_RATIO}, got {}",
            cam.drawer_dolly_factor()
        );
        assert!(
            peak_factor <= DRAWER_Z_DOLLY_RATIO + 0.015,
            "zeta=0.86 overshoot too high: {peak_factor}"
        );
        let open_dist = (cam.eye_position() - cam.target).length();
        assert!((open_dist - pose.distance * DRAWER_Z_DOLLY_RATIO).abs() < 1.0e-4);

        cam.set_drawer_open(false);
        for _ in 0..120 {
            cam.tick(1.0 / 60.0);
        }
        assert!((cam.drawer_dolly_factor() - 1.0).abs() < 1.0e-6);
        assert!((cam.eye_position() - eye_closed).length() < 1.0e-6);
    }

    #[test]
    fn glide_to_pose_converges_without_overshoot_spike() {
        let mut cam = TripodOrbitCamera::new(TripodPose::default(), SceneAabb::default());
        let goal_yaw = 0.55_f32;
        let goal_pitch = -0.32_f32;
        let goal_dist = 1.25_f32;
        cam.glide_to_pose(goal_yaw, goal_pitch, goal_dist);
        let mut max_yaw = 0.0_f32;
        for _ in 0..90 {
            cam.tick(1.0 / 60.0);
            max_yaw = max_yaw.max(cam.yaw_rad);
        }
        assert!((cam.yaw_rad - goal_yaw).abs() < 1.0e-3);
        assert!((cam.pitch_rad - goal_pitch).abs() < 1.0e-3);
        assert!((cam.distance - goal_dist).abs() < 1.0e-3);
        assert!(max_yaw <= goal_yaw + 0.02);
    }
}
