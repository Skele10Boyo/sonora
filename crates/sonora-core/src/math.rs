/// Returns `x` if finite (`!NaN && !Inf`), else `0.0`.
#[inline(always)]
pub fn fin0(x: f32) -> f32 {
    if x.is_finite() {
        x
    } else {
        0.0
    }
}

/// Returns `x` if finite (`!NaN && !Inf`), else `0.0`.
#[inline(always)]
pub fn fin0_f64(x: f64) -> f64 {
    if x.is_finite() {
        x
    } else {
        0.0
    }
}

/// Flushes non-finite values and subnormal/near-zero denormals to exact `0.0`.
#[inline(always)]
pub fn flush_denorm_f32(x: f32) -> f32 {
    if x.is_finite() && x.abs() >= 1.0e-30 {
        x
    } else {
        0.0
    }
}

/// Flushes non-finite values and subnormal/near-zero denormals to exact `0.0`.
#[inline(always)]
pub fn flush_denorm_f64(x: f64) -> f64 {
    if x.is_finite() && x.abs() >= 1.0e-30 {
        x
    } else {
        0.0
    }
}

/// Sanitizes non-finite values to `0.0` and clamps into the finite IEEE-754 binary16 range.
#[inline(always)]
pub fn clamp_f16_finite(x: f32) -> f32 {
    fin0(x).clamp(-65_504.0, 65_504.0)
}

/// Converts a linear amplitude ratio to dB with a finite floor of `-120.0 dB`.
#[inline(always)]
pub fn lin_to_db_floor(lin: f64) -> f32 {
    let v = fin0_f64(lin.abs());
    if v > 1.0e-6 {
        fin0((20.0 * v.log10()) as f32).max(-120.0)
    } else {
        -120.0
    }
}

/// Sanitizes non-finite values and clamps `-eps..eps` (including `-0.0`) to positive `0.0` before formatting.
#[inline(always)]
pub fn sanitize_signed_zero_eps(val: f32, eps: f32) -> f32 {
    let v = fin0(val);
    let e = fin0(eps).abs();
    if v.abs() < e || v == 0.0 {
        0.0
    } else {
        v
    }
}

/// Default under-damped second-order spring damping ratio (`zeta = 0.86`).
pub const SPRING_ZETA_DEFAULT: f32 = 0.86;

/// Analytical closed-form under-damped second-order spring (1D scalar).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DampedSpring1D {
    pub value: f32,
    pub velocity: f32,
    pub goal: f32,
}

impl Default for DampedSpring1D {
    fn default() -> Self {
        Self::new(0.0)
    }
}

impl DampedSpring1D {
    #[inline]
    pub const fn new(initial: f32) -> Self {
        Self {
            value: initial,
            velocity: 0.0,
            goal: initial,
        }
    }

    #[inline]
    pub fn snap(&mut self, v: f32) {
        let clean = fin0(v);
        self.value = clean;
        self.goal = clean;
        self.velocity = 0.0;
    }

    #[inline]
    pub fn set_goal(&mut self, g: f32) {
        if g.is_finite() {
            self.goal = g;
        }
    }

    #[inline]
    pub fn is_at_rest(&self) -> bool {
        (self.value - self.goal).abs() <= 1.0e-7 && self.velocity.abs() <= 1.0e-6
    }

    /// Advances the spring using the exact closed-form under-damped harmonic solution.
    pub fn step(&mut self, dt_sec: f32, omega_n: f32, zeta: f32) -> f32 {
        if !dt_sec.is_finite() || dt_sec <= 0.0 {
            return self.value;
        }
        let dt = dt_sec.min(0.25);
        let z = fin0(zeta).clamp(0.05, 0.995);
        let w = fin0(omega_n).max(0.5);
        let e0 = fin0(self.value - self.goal);
        let v0 = fin0(self.velocity);

        if e0.abs() <= 1.0e-7 && v0.abs() <= 1.0e-6 {
            self.value = self.goal;
            self.velocity = 0.0;
            return self.value;
        }

        let alpha = z * w;
        let wd = w * (1.0 - z * z).sqrt().max(1.0e-4);
        let exp_term = (-alpha * dt).exp();
        let c = (wd * dt).cos();
        let s = (wd * dt).sin();

        let e1 = exp_term * (e0 * c + ((v0 + alpha * e0) / wd) * s);
        let v1 = exp_term * (v0 * c - ((alpha * v0 + w * w * e0) / wd) * s);

        if !e1.is_finite() || !v1.is_finite() || (e1.abs() <= 1.0e-7 && v1.abs() <= 1.0e-6) {
            self.value = self.goal;
            self.velocity = 0.0;
        } else {
            self.value = self.goal + e1;
            self.velocity = v1;
        }
        self.value
    }
}

/// Analytical closed-form under-damped second-order spring (3D vector).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DampedSpring3D {
    pub x: DampedSpring1D,
    pub y: DampedSpring1D,
    pub z: DampedSpring1D,
}

impl DampedSpring3D {
    #[inline]
    pub const fn new(initial: [f32; 3]) -> Self {
        Self {
            x: DampedSpring1D::new(initial[0]),
            y: DampedSpring1D::new(initial[1]),
            z: DampedSpring1D::new(initial[2]),
        }
    }

    #[inline]
    pub fn snap(&mut self, v: [f32; 3]) {
        self.x.snap(v[0]);
        self.y.snap(v[1]);
        self.z.snap(v[2]);
    }

    #[inline]
    pub fn set_goal(&mut self, g: [f32; 3]) {
        self.x.set_goal(g[0]);
        self.y.set_goal(g[1]);
        self.z.set_goal(g[2]);
    }

    #[inline]
    pub fn value(&self) -> [f32; 3] {
        [self.x.value, self.y.value, self.z.value]
    }

    #[inline]
    pub fn step(&mut self, dt_sec: f32, omega_n: f32, zeta: f32) -> [f32; 3] {
        [
            self.x.step(dt_sec, omega_n, zeta),
            self.y.step(dt_sec, omega_n, zeta),
            self.z.step(dt_sec, omega_n, zeta),
        ]
    }
}

/// Calibrated physical studio plinth and lighting mood environments cycled via `Shift+L`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum StudioPlinthProfile {
    #[default]
    ObsidianSlate = 0,
    KissatenWalnut = 1,
    CleanroomTitanium = 2,
    OledMidnightVoid = 3,
}

impl StudioPlinthProfile {
    pub const ALL: [Self; 4] = [
        Self::ObsidianSlate,
        Self::KissatenWalnut,
        Self::CleanroomTitanium,
        Self::OledMidnightVoid,
    ];

    #[inline]
    pub const fn from_index(idx: usize) -> Self {
        match idx % 4 {
            0 => Self::ObsidianSlate,
            1 => Self::KissatenWalnut,
            2 => Self::CleanroomTitanium,
            _ => Self::OledMidnightVoid,
        }
    }

    #[inline]
    pub const fn index(self) -> usize {
        self as usize
    }

    #[inline]
    pub const fn cycle_next(self) -> Self {
        Self::from_index((self as usize) + 1)
    }

    #[inline]
    pub const fn label(self) -> &'static str {
        match self {
            Self::ObsidianSlate => "Obsidian Reference Slate",
            Self::KissatenWalnut => "Kissaten Walnut (2400K)",
            Self::CleanroomTitanium => "Cleanroom Titanium (5600K)",
            Self::OledMidnightVoid => "Pure OLED Midnight Void (0.000 Nit)",
        }
    }

    #[inline]
    pub const fn slug(self) -> &'static str {
        match self {
            Self::ObsidianSlate => "obsidian_slate",
            Self::KissatenWalnut => "kissaten_walnut",
            Self::CleanroomTitanium => "cleanroom_titanium",
            Self::OledMidnightVoid => "oled_void",
        }
    }
}

