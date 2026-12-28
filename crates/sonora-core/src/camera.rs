use glam::{Mat4, Vec3, Vec4};

const MAX_PITCH_RAD: f32 = 89.0_f32 * std::f32::consts::PI / 180.0;
const ORBIT_SENSITIVITY_RAD_PER_PX: f32 = 0.0055;
const DAMP_TAU_SEC: f32 = 0.018;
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

/// Stationary tripod camera with damped orbit, 1:1 cursor-locked view-plane pan
/// from any askew angle, logarithmic wheel dolly, and `R` / double-click reset.
///
/// Exhibits strictly zero autonomous drift, sway, or bass shake when untouched.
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
        }
    }

    pub fn home_pose(&self) -> TripodPose {
        self.home
    }

    pub fn bounds(&self) -> SceneAabb {
        self.bounds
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
        }
        self.goal_target = next.goal_target;
        self.goal_yaw_rad = next.goal_yaw_rad;
        self.goal_pitch_rad = next.goal_pitch_rad;
        self.goal_distance = next.goal_distance;
    }

    /// World-space camera eye position.
    /// Negative `pitch_rad` elevates the camera above `target.y` looking downward.
    #[inline]
    pub fn eye_position(&self) -> Vec3 {
        let cp = self.pitch_rad.cos();
        let offset = Vec3::new(
            cp * self.yaw_rad.sin(),
            -self.pitch_rad.sin(),
            cp * self.yaw_rad.cos(),
        ) * self.distance;
        self.target + offset
    }

    /// Instantaneous orthonormal camera basis `(forward, right, up_cam)`.
    #[inline]
    pub fn basis(&self) -> (Vec3, Vec3, Vec3) {
        let f = (self.target - self.eye_position()).normalize_or_zero();
        let world_up = Vec3::Y;
        let r = f.cross(world_up).normalize_or_zero();
        let u_cam = r.cross(f);
        (f, r, u_cam)
    }

    #[inline]
    pub fn view_matrix(&self) -> Mat4 {
        glam::camera::rh::view::look_at_mat4(self.eye_position(), self.target, Vec3::Y)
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
        let s = (2.0 * self.distance * (self.home.fov_y_rad * 0.5).tan()) / viewport_h_px.max(1.0);
        let delta = (-dx_px * r + dy_px * u_cam) * s;
        let next = self.bounds.clamp_point(self.target + delta);
        self.target = next;
        self.goal_target = next;
    }

    /// Scroll wheel zoom: logarithmic distance dolly.
    pub fn zoom_wheel(&mut self, scroll_lines: f32) {
        if !scroll_lines.is_finite() {
            return;
        }
        let min_d = (self.home.distance * 0.25).max(0.08);
        let max_d = (self.home.distance * 3.5).max(min_d + 0.1);
        self.goal_distance = (self.goal_distance * (-scroll_lines * 0.12).exp()).clamp(min_d, max_d);
    }

    /// `R` / double-click reset: smoothly glides back to `home` tripod pose.
    pub fn reset_to_tripod(&mut self) {
        self.goal_target = self.home.target;
        self.goal_yaw_rad = self.home.yaw_rad;
        self.goal_pitch_rad = self.home.pitch_rad;
        self.goal_distance = self.home.distance;
    }

    /// Immediately snaps to `home` tripod pose without damping delay.
    pub fn snap_to_tripod(&mut self) {
        self.reset_to_tripod();
        self.target = self.home.target;
        self.yaw_rad = self.home.yaw_rad;
        self.pitch_rad = self.home.pitch_rad;
        self.distance = self.home.distance;
    }

    /// Returns `true` when camera differs noticeably from `home`.
    pub fn is_modified(&self) -> bool {
        (self.target - self.home.target).length_squared() > 1.0e-7
            || (self.yaw_rad - self.home.yaw_rad).abs() > 1.0e-4
            || (self.pitch_rad - self.home.pitch_rad).abs() > 1.0e-4
            || (self.distance - self.home.distance).abs() > 1.0e-4
    }

    /// Exponentially damps current pose toward user-driven goals (`tau ≈ 18 ms`).
    /// Strictly zero mutation when already at rest.
    pub fn tick(&mut self, dt_sec: f32) {
        let dt = if dt_sec.is_finite() && dt_sec > 0.0 {
            dt_sec.min(0.25)
        } else {
            return;
        };
        let alpha = 1.0 - (-dt / DAMP_TAU_SEC).exp();

        let td = self.goal_target - self.target;
        if td.length_squared() <= SNAP_EPS * SNAP_EPS {
            self.target = self.goal_target;
        } else {
            self.target += td * alpha;
        }

        let yd = self.goal_yaw_rad - self.yaw_rad;
        if yd.abs() <= SNAP_EPS {
            self.yaw_rad = self.goal_yaw_rad;
        } else {
            self.yaw_rad += yd * alpha;
        }

        let pd = self.goal_pitch_rad - self.pitch_rad;
        if pd.abs() <= SNAP_EPS {
            self.pitch_rad = self.goal_pitch_rad;
        } else {
            self.pitch_rad = (self.pitch_rad + pd * alpha).clamp(-MAX_PITCH_RAD, MAX_PITCH_RAD);
        }

        let dd = self.goal_distance - self.distance;
        if dd.abs() <= SNAP_EPS {
            self.distance = self.goal_distance;
        } else {
            self.distance += dd * alpha;
        }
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
}
