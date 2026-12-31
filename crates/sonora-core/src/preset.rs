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
    RtaGlacier64Prism,
    RtaTungsten48Tube,
    RtaObsidianSpline,
    RtaPrismSilk,
    RtaDieterBraun31,
    RtaClassicHifiVfd24,
    RtaHorizonLine,
    RtaVelvetPulse,
    RtaBlueprint,
    RtaLiquidSilk,
    RtaRidgeHorizon,
    ScopePolarStereo,
    ScopeBifrostPrism,
    ScopeStereoCascade,
    ScopePhosphorP31,
    ScopeSolarisCorona,
    ScopeDeepCurrent,
    ScopeOrbitalHalo,
    ScopeEmberGlow,
    ScopeMelodicBloom,
    NdspStems,
    NdspWaterfall,
    NdspOvertones,
    NdspIso226,
    NdspTransient,
    SonyUp897Thermal,
    SansuiSe9Servo,
    TechnicsSh8066Touch,
    KlarkDn60Rt60,
    SonyRollyKinetic,
    FluidMatrixRta,
    KineticFlipdotRta,
    PhysUltrasonicLevitator,
    OpticsFiberMagiceye,
    VoxelPulseVoid,
    VoxelNoirShadowbox,
    VoxelHorizonMirror,
    VoxelCrystalStrata,
    PcbEnigBusRta,
    PcbKaptonFlexAsic,
    CausticGraniteRiver,
    CausticBorosilicateOrgan,
    NatureBasaltMagma,
    NatureOnyxVein,
    NatureBiolumBark,
    VuTaN77Es,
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
                | Self::VfdCarSonyBlackPanel
                | Self::VfdCarSonyXrC900
        )
    }

    pub const fn is_wave05_car_vfd(self) -> bool {
        matches!(
            self,
            Self::VfdCarAlpine7909Stack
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

    pub const fn is_wave11_rta_sculpture(self) -> bool {
        matches!(
            self,
            Self::RtaGlacier64Prism
                | Self::RtaTungsten48Tube
                | Self::RtaObsidianSpline
                | Self::RtaPrismSilk
                | Self::RtaDieterBraun31
                | Self::RtaClassicHifiVfd24
        )
    }

    pub const fn is_wave12_rta_sculpture(self) -> bool {
        matches!(
            self,
            Self::RtaHorizonLine
                | Self::RtaVelvetPulse
                | Self::RtaBlueprint
                | Self::RtaLiquidSilk
                | Self::RtaRidgeHorizon
        )
    }

    pub const fn is_wave13_stereo_scope(self) -> bool {
        matches!(
            self,
            Self::ScopePolarStereo
                | Self::ScopeBifrostPrism
                | Self::ScopeStereoCascade
                | Self::ScopePhosphorP31
                | Self::ScopeSolarisCorona
        )
    }

    pub const fn is_wave14_stereo_cqt_scope(self) -> bool {
        matches!(
            self,
            Self::ScopeDeepCurrent
                | Self::ScopeOrbitalHalo
                | Self::ScopeEmberGlow
                | Self::ScopeMelodicBloom
        )
    }

    pub const fn is_wave15_ndsp_console(self) -> bool {
        matches!(
            self,
            Self::NdspStems
                | Self::NdspWaterfall
                | Self::NdspOvertones
                | Self::NdspIso226
                | Self::NdspTransient
        )
    }

    pub const fn is_wave16_flagship_console(self) -> bool {
        matches!(
            self,
            Self::SonyUp897Thermal
                | Self::SansuiSe9Servo
                | Self::TechnicsSh8066Touch
                | Self::KlarkDn60Rt60
                | Self::SonyRollyKinetic
        )
    }

    pub const fn is_wave20_physical_optics(self) -> bool {
        matches!(
            self,
            Self::FluidMatrixRta
                | Self::KineticFlipdotRta
                | Self::PhysUltrasonicLevitator
                | Self::OpticsFiberMagiceye
        )
    }

    pub const fn is_wave21_voxel_pcb(self) -> bool {
        matches!(
            self,
            Self::VoxelPulseVoid
                | Self::VoxelNoirShadowbox
                | Self::VoxelHorizonMirror
                | Self::VoxelCrystalStrata
                | Self::PcbEnigBusRta
                | Self::PcbKaptonFlexAsic
        )
    }

    pub const fn is_wave22_caustic_nature(self) -> bool {
        matches!(
            self,
            Self::CausticGraniteRiver
                | Self::CausticBorosilicateOrgan
                | Self::NatureBasaltMagma
                | Self::NatureOnyxVein
                | Self::NatureBiolumBark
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

impl PresetParamKind {
    pub fn default_value(self) -> PresetParamValue {
        match self {
            Self::FloatSlider { default, min, max, .. } => {
                PresetParamValue::Float(crate::math::fin0(default).clamp(min, max))
            }
            Self::Toggle { default } => PresetParamValue::Bool(default),
            Self::ChoiceEnum {
                options,
                default_index,
            } => {
                let max_idx = options.len().saturating_sub(1);
                PresetParamValue::Choice(default_index.min(max_idx))
            }
        }
    }

    pub fn sanitize_value(self, val: PresetParamValue) -> PresetParamValue {
        match (self, val) {
            (Self::FloatSlider { min, max, .. }, PresetParamValue::Float(v)) => {
                PresetParamValue::Float(crate::math::fin0(v).clamp(min, max))
            }
            (Self::Toggle { .. }, PresetParamValue::Bool(b)) => PresetParamValue::Bool(b),
            (Self::ChoiceEnum { options, .. }, PresetParamValue::Choice(idx)) => {
                PresetParamValue::Choice(idx.min(options.len().saturating_sub(1)))
            }
            _ => self.default_value(),
        }
    }

    pub fn to_normalized(self, val: PresetParamValue) -> f32 {
        match (self, self.sanitize_value(val)) {
            (Self::FloatSlider { min, max, .. }, PresetParamValue::Float(v)) => {
                let span = (max - min).max(1.0e-6);
                ((v - min) / span).clamp(0.0, 1.0)
            }
            (Self::Toggle { .. }, PresetParamValue::Bool(b)) => {
                if b { 1.0 } else { 0.0 }
            }
            (Self::ChoiceEnum { options, .. }, PresetParamValue::Choice(idx)) => {
                let denom = options.len().saturating_sub(1).max(1) as f32;
                (idx as f32 / denom).clamp(0.0, 1.0)
            }
            _ => 0.0,
        }
    }

    pub fn from_normalized(self, norm_01: f32) -> PresetParamValue {
        let t = crate::math::fin0(norm_01).clamp(0.0, 1.0);
        match self {
            Self::FloatSlider { min, max, step, .. } => {
                let raw = min + (max - min) * t;
                let snapped = if step > 0.0 && step.is_finite() {
                    min + ((raw - min) / step).round() * step
                } else {
                    raw
                };
                PresetParamValue::Float(crate::math::fin0(snapped).clamp(min, max))
            }
            Self::Toggle { .. } => PresetParamValue::Bool(t >= 0.5),
            Self::ChoiceEnum { options, .. } => {
                let max_idx = options.len().saturating_sub(1);
                let idx = (t * max_idx as f32).round() as usize;
                PresetParamValue::Choice(idx.min(max_idx))
            }
        }
    }

    pub fn format_value(self, val: PresetParamValue) -> String {
        match (self, self.sanitize_value(val)) {
            (Self::FloatSlider { step, unit, .. }, PresetParamValue::Float(v)) => {
                let (num, eps) = if step >= 1.0 {
                    (0, 0.5)
                } else if step >= 0.1 {
                    (1, 0.05)
                } else {
                    (2, 0.005)
                };
                let sv = crate::math::sanitize_signed_zero_eps(v, eps);
                let num_s = match num {
                    0 => format!("{sv:.0}"),
                    1 => format!("{sv:.1}"),
                    _ => format!("{sv:.2}"),
                };
                if unit.is_empty() {
                    num_s
                } else {
                    format!("{num_s} {unit}")
                }
            }
            (Self::Toggle { .. }, PresetParamValue::Bool(b)) => {
                if b { "ON".into() } else { "OFF".into() }
            }
            (Self::ChoiceEnum { options, .. }, PresetParamValue::Choice(idx)) => options
                .get(idx)
                .copied()
                .unwrap_or("")
                .to_string(),
            _ => String::new(),
        }
    }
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

/// Engine-agnostic preset descriptor shared by `sonora-presets`, `sonora-render`, and `sonora-ui`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PresetMetadata {
    pub id: &'static str,
    pub title: &'static str,
    pub subtitle: &'static str,
    pub realm: VisualRealm,
    pub engine: SceneEngineKind,
    pub display_kind: HardwareDisplayKind,
    pub has_physical_faceplate: bool,
    /// `true` iff this preset has a bespoke photorealistic 2.5D faceplate compositor.
    /// Single source of truth for default presentation mode and `[ Faceplate | Bare ]` pill enabling.
    pub has_bespoke_faceplate: bool,
    pub glb_path: Option<&'static str>,
    pub material_set: &'static str,
    pub tripod: TripodPose,
    pub bounds: SceneAabb,
    pub params: &'static [PresetParamDescriptor],
}

impl PresetMetadata {
    pub const fn default_presentation_mode(&self) -> PresentationMode {
        if self.has_bespoke_faceplate {
            PresentationMode::FrontFaceplate2D
        } else {
            PresentationMode::BareSpectrum
        }
    }

    pub const fn effective_presentation_mode(
        &self,
        requested: PresentationMode,
    ) -> PresentationMode {
        if self.has_physical_faceplate {
            requested
        } else {
            PresentationMode::BareSpectrum
        }
    }

    pub fn faceplate_profile(&self) -> (FaceplateFamily, FaceplateFinish, [f32; 3]) {
        let id = self.id;
        if id.starts_with("pcb-") {
            return (
                FaceplateFamily::ExposedPcb,
                FaceplateFinish::MatteObsidianBlack,
                [0.95, 0.62, 0.14],
            );
        }
        if id.starts_with("car-") {
            let (finish, accent) = match id {
                "car-sony-mobile-es" | "car-pioneer-p99rs" => {
                    (FaceplateFinish::ChampagneGold, [0.16, 0.92, 0.72])
                }
                "car-alpine-7909" | "car-jvc-kameleon" | "car-pioneer-deh-p9400mp" => {
                    (FaceplateFinish::BrushedSilverAluminum, [0.14, 0.85, 0.96])
                }
                "car-alpine-cda9887"
                | "car-kenwood-kdc"
                | "car-eclipse-dsp"
                | "car-sony-cdx-m8800" => {
                    (FaceplateFinish::DarkAnodizedTitanium, [0.22, 0.76, 1.00])
                }
                _ => (FaceplateFinish::MatteObsidianBlack, [0.12, 0.95, 0.68]),
            };
            return (FaceplateFamily::Car1Din, finish, accent);
        }
        if matches!(id, "sony-pcm1630-bar" | "sony-up897-thermal" | "klark-dn60-rt60") {
            let (finish, accent) = if id == "sony-pcm1630-bar" {
                (FaceplateFinish::DarkAnodizedTitanium, [1.00, 0.36, 0.14])
            } else if id == "klark-dn60-rt60" {
                (FaceplateFinish::BrushedSilverAluminum, [0.98, 0.32, 0.12])
            } else {
                (FaceplateFinish::BrushedSilverAluminum, [0.18, 0.78, 0.98])
            };
            return (FaceplateFamily::MasteringBridge, finish, accent);
        }
        let (finish, accent) = match id {
            "hw-seq-333" | "hw-sony-mhc-99es" => {
                (FaceplateFinish::ChampagneGold, [0.12, 0.95, 0.70])
            }
            "hw-ta-n77" => (FaceplateFinish::DarkAnodizedTitanium, [1.00, 0.62, 0.20]),
            "hw-seq-711" => (FaceplateFinish::MatteObsidianBlack, [0.30, 0.95, 1.00]),
            "hw-ta-e2000" | "hw-ta-e1000" | "hw-str-d2020" | "sony-rolly-kinetic" => {
                (FaceplateFinish::DarkAnodizedTitanium, [0.14, 0.96, 0.72])
            }
            "technics-sh8066-touch" => {
                (FaceplateFinish::MatteObsidianBlack, [0.24, 0.95, 0.82])
            }
            "sansui-se9-servo" => {
                (FaceplateFinish::DarkAnodizedTitanium, [0.17, 0.90, 1.00])
            }
            _ => (FaceplateFinish::MatteObsidianBlack, [0.14, 0.94, 0.72]),
        };
        (FaceplateFamily::HiFiRack, finish, accent)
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
