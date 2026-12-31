/// User-facing 2D presentation mode for presets with physical front panels.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum PresentationMode {
    #[default]
    BareSpectrum,
    FrontFaceplate2D,
}

impl PresentationMode {
    pub const fn label(self) -> &'static str {
        match self {
            Self::BareSpectrum => "Bare Spectrum",
            Self::FrontFaceplate2D => "2D Faceplate",
        }
    }

    pub const fn slug(self) -> &'static str {
        match self {
            Self::BareSpectrum => "bare",
            Self::FrontFaceplate2D => "faceplate2d",
        }
    }

    pub fn from_slug(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "bare" | "bare_spectrum" | "spectrum" => Some(Self::BareSpectrum),
            "faceplate2d" | "faceplate" | "front_faceplate_2d" | "2d" => {
                Some(Self::FrontFaceplate2D)
            }
            _ => None,
        }
    }

    pub const fn toggle(self) -> Self {
        match self {
            Self::BareSpectrum => Self::FrontFaceplate2D,
            Self::FrontFaceplate2D => Self::BareSpectrum,
        }
    }
}

/// Active bay focus selector for Dual-Bay side-by-side reference stacking.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum BayFocus {
    #[default]
    Left,
    Right,
}

/// Visual faceplate chassis family used by `FrontFaceplate2D`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum FaceplateFamily {
    HiFiRack,
    Car1Din,
    MasteringBridge,
    ExposedPcb,
}

/// Anodized / painted metallic finish used by `FrontFaceplate2D`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum FaceplateFinish {
    DarkAnodizedTitanium,
    BrushedSilverAluminum,
    ChampagneGold,
    MatteObsidianBlack,
}

/// Built-in reference calibration test signal mode (`Off` strictly uses live audio capture).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum TestSignalMode {
    #[default]
    Off,
    PinkNoise,
    MusicPulse,
    LogSweep,
    Tone1kHz,
}

impl TestSignalMode {
    pub const ALL: [Self; 5] = [
        Self::Off,
        Self::PinkNoise,
        Self::MusicPulse,
        Self::LogSweep,
        Self::Tone1kHz,
    ];

    pub const fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::PinkNoise,
            2 => Self::MusicPulse,
            3 => Self::LogSweep,
            4 => Self::Tone1kHz,
            _ => Self::Off,
        }
    }

    pub const fn as_u8(self) -> u8 {
        match self {
            Self::Off => 0,
            Self::PinkNoise => 1,
            Self::MusicPulse => 2,
            Self::LogSweep => 3,
            Self::Tone1kHz => 4,
        }
    }

    pub const fn short_label(self) -> &'static str {
        match self {
            Self::Off => "Off",
            Self::PinkNoise => "Pink Noise",
            Self::MusicPulse => "Music Pulse",
            Self::LogSweep => "20Hz-20kHz Sweep",
            Self::Tone1kHz => "1 kHz Tone",
        }
    }

    pub const fn menu_label(self) -> &'static str {
        match self {
            Self::Off => "Off (Live Audio)",
            Self::PinkNoise => "Pink Noise (-14 dBFS)",
            Self::MusicPulse => "Music Pulse (118 BPM)",
            Self::LogSweep => "20Hz-20kHz Sweep",
            Self::Tone1kHz => "1 kHz Tone (-12 dBFS)",
        }
    }
}

/// Unified 7-Mode `#btnEqLine` optional viewport EQ curve overlay.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum EqOverlayMode {
    #[default]
    Off,
    Silk,
    Trace,
    Horizon,
    Mirror,
    Bars,
    Multiband,
}

impl EqOverlayMode {
    pub const ALL: [EqOverlayMode; 7] = [
        Self::Off,
        Self::Silk,
        Self::Trace,
        Self::Horizon,
        Self::Mirror,
        Self::Bars,
        Self::Multiband,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Self::Off => "EQ: OFF",
            Self::Silk => "EQ: SILK",
            Self::Trace => "EQ: TRACE",
            Self::Horizon => "EQ: HORIZON",
            Self::Mirror => "EQ: MIRROR",
            Self::Bars => "EQ: BARS",
            Self::Multiband => "EQ: MBAND",
        }
    }

    pub fn cycle_next(self) -> Self {
        match self {
            Self::Off => Self::Silk,
            Self::Silk => Self::Trace,
            Self::Trace => Self::Horizon,
            Self::Horizon => Self::Mirror,
            Self::Mirror => Self::Bars,
            Self::Bars => Self::Multiband,
            Self::Multiband => Self::Off,
        }
    }
}
