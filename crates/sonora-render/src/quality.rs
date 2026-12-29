pub const MAX_RESIDENT_VRAM_BYTES: u64 = 250 * 1024 * 1024; // 250 MB budget
pub const MAX_PRESET_VRAM_BYTES: u64 = 64 * 1024 * 1024; // 64 MB per active preset (fits 1:1 5120x1440 Rgba16Float)
pub const MAX_NOMINAL_PIXELS: u64 = 2560 * 1440; // 3_686_400 QHD pixel area cap
const MAX_ECO_PIXELS: u64 = 1920 * 1080;

#[inline]
fn round_even_min2(v: f64) -> u32 {
    (((v * 0.5).round() as u32).saturating_mul(2)).max(2)
}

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
    /// - `EcoLaptop`: `0.65x` linear scale capped by `1920x1080` pixel area (even ints >= 2)
    /// - `NominalDesktop`: `1.0x` capped by QHD pixel area (`3_686_400`, `5120x1440 -> 3620x1018`)
    /// - `UltraStudio`: uncapped native (`1.0x`)
    pub fn internal_render_resolution(self, output_w: u32, output_h: u32) -> (u32, u32) {
        let w = output_w.max(1) as f64;
        let h = output_h.max(1) as f64;
        match self {
            Self::EcoLaptop => {
                let sw = w * 0.65;
                let sh = h * 0.65;
                let scale = ((MAX_ECO_PIXELS as f64 / (sw * sh)).sqrt()).min(1.0);
                (round_even_min2(sw * scale), round_even_min2(sh * scale))
            }
            Self::NominalDesktop => {
                let scale = ((MAX_NOMINAL_PIXELS as f64 / (w * h)).sqrt()).min(1.0);
                (round_even_min2(w * scale), round_even_min2(h * scale))
            }
            Self::UltraStudio => (output_w.max(2), output_h.max(2)),
        }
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
