use crate::camera::{SceneAabb, TripodPose};

/// The 7 canonical Visuals Atlas realms.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum VisualRealm {
    SonyEsHeritage,
    CarAudioOel,
    LabMastering,
    HarmonicOptics,
    KineticPhysics,
    SoundArt,
    OpticalShaders,
}

impl VisualRealm {
    pub const ALL: [VisualRealm; 7] = [
        Self::SonyEsHeritage,
        Self::CarAudioOel,
        Self::LabMastering,
        Self::HarmonicOptics,
        Self::KineticPhysics,
        Self::SoundArt,
        Self::OpticalShaders,
    ];

    pub fn display_name(self) -> &'static str {
        match self {
            Self::SonyEsHeritage => "Sony ES Heritage",
            Self::CarAudioOel => "Car Audio & OEL",
            Self::LabMastering => "Lab & Mastering",
            Self::HarmonicOptics => "Harmonic Optics",
            Self::KineticPhysics => "Kinetic & Fluid",
            Self::SoundArt => "Sound Art",
            Self::OpticalShaders => "Optical Shaders",
        }
    }

    pub fn short_code(self) -> &'static str {
        match self {
            Self::SonyEsHeritage => "ES",
            Self::CarAudioOel => "OEL",
            Self::LabMastering => "LAB",
            Self::HarmonicOptics => "CQT",
            Self::KineticPhysics => "KIN",
            Self::SoundArt => "ART",
            Self::OpticalShaders => "OPT",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum SceneEngineKind {
    GlbHardwareDeck,
    BrutalistSanctuary3d,
    WanganTunnel3d,
    Procedural3d,
    OpticalShader,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum HardwareDisplayKind {
    #[default]
    None,
    VfdCyanCoral,
    VfdStrD2020,
    VfdTaE1000Esd,
    VfdTaE2000Esd,
    VfdStrD1011S,
    VfdStrAv850,
    VfdSeq333Es,
    VfdSeq711,
    VfdSeq411,
    VfdMhc99Es,
    VfdTechnicsGe90,
    VfdCarSonyXe744,
    VfdCarSonyXe90Mk2,
    VfdCarAlpine3331,
    VfdCarPioneerCarrozzeria,
    OelCarPioneerDehP8600,
    OelCarPioneerP99Rs,
    VfdCarSonyBlackPanel,
    VfdCarSonyXrC900,
    VfdCarAlpine7909Stack,
    OelCarAlpineCda9887,
    VfdCarSonyCdxM8800,
    OledCarSonyXav9500Es,
    VfdCarSonyXe8Mk2,
    VfdCarSonyXplodM630,
    VfdCarAlpineCda7930,
    OelCarPioneerDehP9400Mp,
    PictCarJvcKameleon,
    FlCarKenwoodKdcX969,
    VfdCarEclipseCd8455,
    LedCarAudioControlEqs,
    VfdCarJdmTower,
    TftAuto8R34Mfd,
    VfdWanganCockpit2Din,
    OelDotMatrix,
    CrtPhosphorScope,
    MiniMetersQuad,
    DpxTektronixRsa5126B,
    RgbPioneerClubDeck,
    SdrPanadapterWaterfall,
    OpticHarmonicSpiral,
    MasteringTonalBalance,
    MasteringLoudnessRadar,
    MasteringLogSpectrogram,
    MasteringMsVectorscope,
    MasteringMultibandCorrelometer,
    HarmonicEulerTonnetz,
}

impl HardwareDisplayKind {
    pub const fn is_sony_wave01(self) -> bool {
        matches!(
            self,
            Self::VfdTaE1000Esd | Self::VfdTaE2000Esd | Self::VfdStrD1011S | Self::VfdStrAv850
        )
    }

    pub const fn is_wave02_vfd(self) -> bool {
        matches!(
            self,
            Self::VfdSeq333Es
                | Self::VfdSeq711
                | Self::VfdSeq411
                | Self::VfdMhc99Es
                | Self::VfdTechnicsGe90
        )
    }

    pub const fn is_wave03_car_vfd(self) -> bool {
        matches!(
            self,
            Self::VfdCarSonyXe744
                | Self::VfdCarSonyXe90Mk2
                | Self::VfdCarAlpine3331
                | Self::VfdCarPioneerCarrozzeria
        )
    }

    pub const fn is_wave04_car_oel(self) -> bool {
        matches!(
            self,
            Self::OelCarPioneerDehP8600
                | Self::OelCarPioneerP99Rs
                | Self::VfdCarSonyBlackPanel
                | Self::VfdCarSonyXrC900
        )
    }

    pub const fn is_wave05_car_vfd(self) -> bool {
        matches!(
            self,
            Self::VfdCarAlpine7909Stack
                | Self::OelCarAlpineCda9887
                | Self::VfdCarSonyCdxM8800
                | Self::OledCarSonyXav9500Es
        )
    }

    pub const fn is_wave06_car_vfd(self) -> bool {
        matches!(
            self,
            Self::VfdCarSonyXe8Mk2
                | Self::VfdCarSonyXplodM630
                | Self::VfdCarAlpineCda7930
                | Self::OelCarPioneerDehP9400Mp
        )
    }

    pub const fn is_wave07_car_vfd(self) -> bool {
        matches!(
            self,
            Self::PictCarJvcKameleon
                | Self::FlCarKenwoodKdcX969
                | Self::VfdCarEclipseCd8455
                | Self::LedCarAudioControlEqs
        )
    }

    pub const fn is_wave08_car_display(self) -> bool {
        matches!(
            self,
            Self::VfdCarJdmTower | Self::TftAuto8R34Mfd | Self::VfdWanganCockpit2Din
        )
    }

    pub const fn is_wave09_mastering_display(self) -> bool {
        matches!(
            self,
            Self::DpxTektronixRsa5126B
                | Self::RgbPioneerClubDeck
                | Self::SdrPanadapterWaterfall
                | Self::OpticHarmonicSpiral
                | Self::MasteringTonalBalance
        )
    }

    pub const fn is_wave10_mastering_display(self) -> bool {
        matches!(
            self,
            Self::MasteringLoudnessRadar
                | Self::MasteringLogSpectrogram
                | Self::MasteringMsVectorscope
                | Self::MasteringMultibandCorrelometer
                | Self::HarmonicEulerTonnetz
        )
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PresetParamKind {
    FloatSlider {
        min: f32,
        max: f32,
        default: f32,
        step: f32,
        unit: &'static str,
    },
    Toggle {
        default: bool,
    },
    ChoiceEnum {
        options: &'static [&'static str],
        default_index: usize,
    },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PresetParamDescriptor {
    pub id: &'static str,
    pub label: &'static str,
    pub kind: PresetParamKind,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PresetParamValue {
    Float(f32),
    Bool(bool),
    Choice(usize),
}

/// Engine-agnostic preset descriptor shared by `sonora-presets`, `sonora-render`, and `sonora-ui`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PresetMetadata {
    pub id: &'static str,
    pub title: &'static str,
    pub subtitle: &'static str,
    pub realm: VisualRealm,
    pub engine: SceneEngineKind,
    pub display_kind: HardwareDisplayKind,
    pub glb_path: Option<&'static str>,
    pub material_set: &'static str,
    pub tripod: TripodPose,
    pub bounds: SceneAabb,
    pub params: &'static [PresetParamDescriptor],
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
