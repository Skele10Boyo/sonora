pub const MAX_RESIDENT_VRAM_BYTES: u64 = 250 * 1024 * 1024; // 250 MB budget

/// Nominal-GPU performance governor profile.
/// Defaults strictly to `NominalDesktop` (everyday PC balanced quality).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum QualityProfile {
    EcoLaptop,
    #[default]
    NominalDesktop,
    UltraStudio,
}

impl QualityProfile {
    pub const ALL: [QualityProfile; 3] = [Self::EcoLaptop, Self::NominalDesktop, Self::UltraStudio];

    pub fn label(self) -> &'static str {
        match self {
            Self::EcoLaptop => "Eco",
            Self::NominalDesktop => "Nominal",
            Self::UltraStudio => "Ultra",
        }
    }

    pub fn msaa_samples(self) -> u32 {
        match self {
            Self::EcoLaptop => 1,
            Self::NominalDesktop => 1,
            Self::UltraStudio => 4,
        }
    }

    pub fn gtao_enabled(self) -> bool {
        false
    }

    pub fn planar_reflections_enabled(self) -> bool {
        matches!(self, Self::UltraStudio)
    }

    pub fn bloom_mip_count(self) -> usize {
        match self {
            Self::EcoLaptop => 3,
            Self::NominalDesktop => 4,
            Self::UltraStudio => 5,
        }
    }

    /// Computes internal 3D scene render resolution for a given output viewport size.
    /// - `EcoLaptop`: `0.65x` scale capped at `1920x1080`
    /// - `NominalDesktop`: `1.0x` capped proportionally inside `2560x1440` (`5120x1440 -> 2560x720`)
    /// - `UltraStudio`: uncapped native (`1.0x`)
    pub fn internal_render_resolution(self, output_w: u32, output_h: u32) -> (u32, u32) {
        let ow = output_w.max(1) as f64;
        let oh = output_h.max(1) as f64;
        let (scale, max_w, max_h) = match self {
            Self::EcoLaptop => (0.65_f64, 1920.0_f64, 1080.0_f64),
            Self::NominalDesktop => (1.0_f64, 2560.0_f64, 1440.0_f64),
            Self::UltraStudio => (1.0_f64, f64::MAX, f64::MAX),
        };
        let mut w = ow * scale;
        let mut h = oh * scale;
        let cap_scale = (max_w / w).min(max_h / h).min(1.0);
        w *= cap_scale;
        h *= cap_scale;
        ((w.round() as u32).max(16), (h.round() as u32).max(16))
    }
}

/// Swapchain pacing mode (`Vsync60` default -> `PresentMode::Fifo`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum FrameCapMode {
    #[default]
    Vsync60,
    Unlocked120,
}

impl FrameCapMode {
    pub fn present_mode(self) -> wgpu::PresentMode {
        match self {
            Self::Vsync60 => wgpu::PresentMode::Fifo,
            Self::Unlocked120 => wgpu::PresentMode::AutoNoVsync,
        }
    }
}

/// Tracks active-only VRAM residency across shared caches and the single resident preset.
#[derive(Clone, Copy, Debug, Default)]
pub struct VramResidencyBudget {
    pub shared_bytes: u64,
    pub active_preset_bytes: u64,
    pub post_target_bytes: u64,
}

impl VramResidencyBudget {
    pub fn total_bytes(&self) -> u64 {
        self.shared_bytes
            .saturating_add(self.active_preset_bytes)
            .saturating_add(self.post_target_bytes)
    }

    pub fn within_budget(&self) -> bool {
        self.total_bytes() <= MAX_RESIDENT_VRAM_BYTES
    }
}
