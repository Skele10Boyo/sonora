use glam::Vec3;
use sonora_core::{EqChannel, SoundfieldVenue, TripodOrbitCamera};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ControlAction {
    Volume,
    Balance,
    BassEq,
    TrebleEq,
    GraphicEqBand(usize),
    GraphicFader { channel: EqChannel, band: usize },
    ParametricEqBand(usize),
    StepVolumeUp,
    StepVolumeDown,
    StepBassUp,
    StepBassDown,
    StepTrebleUp,
    StepTrebleDown,
    StepParametricEq { band: usize, up: bool },
    StepGraphicEq { band: usize, up: bool },
    CursorFreqPrev,
    CursorFreqNext,
    CursorLevelUp,
    CursorLevelDown,
    CursorRule,
    SelectEqChannel(EqChannel),
    EqFlat,
    EqReverse,
    RecallEqPreset(u8),
    JogShuttle,
    ToggleBypass,
    SelectVenue(SoundfieldVenue),
    ToggleDbfb,
    ToggleSurround,
}

/// Interactive hardware control bounding box extracted from named `.glb` nodes
/// (`Knob_*`, `Dial_*`, `Encoder_*`, `Fader_*`, `Slider_*`, `Switch_*`, `Toggle_*`, `Button_*`, `Wing_*`, `Cursor_Rule`).
#[derive(Clone, Debug)]
pub struct InteractiveControl {
    pub name: String,
    pub action: ControlAction,
    pub min: Vec3,
    pub max: Vec3,
    pub tight_min: Vec3,
    pub tight_max: Vec3,
    pub world_center: Vec3,
    pub hit_radius: f32,
    pub outward_normal_world: Vec3,
    pub batch_index: usize,
    pub instance_index: usize,
    pub base_translation: Vec3,
    pub normalized_value: f32,
    pub manual_engaged: bool,
}

#[derive(Clone, Copy, Debug)]
pub struct HitControl {
    pub control_index: usize,
    pub action: ControlAction,
    pub distance: f32,
}

pub fn classify_control_name(name: &str) -> Option<ControlAction> {
    if name.starts_with("Knob_Volume") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_Balance") {
        Some(ControlAction::Balance)
    } else if name.starts_with("Knob_Bass") {
        Some(ControlAction::BassEq)
    } else if name.starts_with("Knob_Treble") {
        Some(ControlAction::TrebleEq)
    } else if name.starts_with("Knob_Sub") {
        Some(ControlAction::GraphicEqBand(0))
    } else if name.starts_with("Knob_Fader") {
        Some(ControlAction::Balance)
    } else if name.starts_with("Knob_Jog") || name.starts_with("Knob_Audio") {
        Some(ControlAction::JogShuttle)
    } else if let Some(rest) = name.strip_prefix("Knob_Eq_") {
        rest.parse::<usize>().ok().map(ControlAction::ParametricEqBand)
    } else if let Some(rest) = name.strip_prefix("Fader_Eq_") {
        rest.parse::<usize>().ok().map(ControlAction::GraphicEqBand)
    } else if let Some(rest) = name.strip_prefix("Fader_L") {
        rest.parse::<usize>().ok().map(|band| ControlAction::GraphicFader {
            channel: EqChannel::LeftOrMid,
            band,
        })
    } else if let Some(rest) = name.strip_prefix("Fader_R") {
        rest.parse::<usize>().ok().map(|band| ControlAction::GraphicFader {
            channel: EqChannel::RightOrSide,
            band,
        })
    } else if let Some(rest) = name.strip_prefix("Fader_") {
        rest.parse::<usize>()
            .ok()
            .filter(|&b| b < 9)
            .map(|b| ControlAction::GraphicEqBand(b + 1))
    } else if name.starts_with("Button_VolumeUp") {
        Some(ControlAction::StepVolumeUp)
    } else if name.starts_with("Button_VolumeDown") {
        Some(ControlAction::StepVolumeDown)
    } else if name.starts_with("Button_BassUp") {
        Some(ControlAction::StepBassUp)
    } else if name.starts_with("Button_BassDown") {
        Some(ControlAction::StepBassDown)
    } else if name.starts_with("Button_TrebleUp") {
        Some(ControlAction::StepTrebleUp)
    } else if name.starts_with("Button_TrebleDown") {
        Some(ControlAction::StepTrebleDown)
    } else if let Some(rest) = name.strip_prefix("Button_EqUp_") {
        rest.parse::<usize>()
            .ok()
            .map(|band| ControlAction::StepParametricEq { band, up: true })
    } else if let Some(rest) = name.strip_prefix("Button_EqDown_") {
        rest.parse::<usize>()
            .ok()
            .map(|band| ControlAction::StepParametricEq { band, up: false })
    } else if let Some(rest) = name.strip_prefix("Button_GraphicUp_") {
        rest.parse::<usize>()
            .ok()
            .map(|band| ControlAction::StepGraphicEq { band, up: true })
    } else if let Some(rest) = name.strip_prefix("Button_GraphicDown_") {
        rest.parse::<usize>()
            .ok()
            .map(|band| ControlAction::StepGraphicEq { band, up: false })
    } else if name.starts_with("Button_FreqPrev") || name.starts_with("Button_BandPrev") {
        Some(ControlAction::CursorFreqPrev)
    } else if name.starts_with("Button_FreqNext") || name.starts_with("Button_BandNext") {
        Some(ControlAction::CursorFreqNext)
    } else if name.starts_with("Button_LevelUp") {
        Some(ControlAction::CursorLevelUp)
    } else if name.starts_with("Button_LevelDown") {
        Some(ControlAction::CursorLevelDown)
    } else if name.starts_with("Button_ChanLR") {
        Some(ControlAction::SelectEqChannel(EqChannel::StereoLinked))
    } else if name.starts_with("Button_ChanL") {
        Some(ControlAction::SelectEqChannel(EqChannel::LeftOrMid))
    } else if name.starts_with("Button_ChanR") {
        Some(ControlAction::SelectEqChannel(EqChannel::RightOrSide))
    } else if name.starts_with("Button_Flat") {
        Some(ControlAction::EqFlat)
    } else if name.starts_with("Button_Reverse") {
        Some(ControlAction::EqReverse)
    } else if let Some(rest) = name
        .strip_prefix("Button_Memory_")
        .or_else(|| name.strip_prefix("Button_Chiclet_"))
    {
        rest.parse::<u8>()
            .ok()
            .and_then(|n| (1..=6).contains(&n).then_some(ControlAction::RecallEqPreset(n - 1)))
    } else if name.starts_with("Button_Rock") {
        Some(ControlAction::RecallEqPreset(0))
    } else if name.starts_with("Button_Vocal") {
        Some(ControlAction::RecallEqPreset(4))
    } else if name.starts_with("Button_Presence") {
        Some(ControlAction::RecallEqPreset(5))
    } else if name.starts_with("Button_Groove") {
        Some(ControlAction::RecallEqPreset(6))
    } else if name.starts_with("Button_Subwoofer")
        || name.starts_with("Button_Mbp")
        || name.starts_with("Button_Asl")
    {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_Bypass") || name.starts_with("Button_Defeat") {
        Some(ControlAction::ToggleBypass)
    } else if name.starts_with("Button_Hall") {
        Some(ControlAction::SelectVenue(SoundfieldVenue::Hall1))
    } else if name.starts_with("Button_Opera") {
        Some(ControlAction::SelectVenue(SoundfieldVenue::OperaHouse))
    } else if name.starts_with("Button_Jazz") {
        Some(ControlAction::SelectVenue(SoundfieldVenue::JazzClub))
    } else if name.starts_with("Button_Church") {
        Some(ControlAction::SelectVenue(SoundfieldVenue::Church))
    } else if name.starts_with("Button_Stadium") {
        Some(ControlAction::SelectVenue(SoundfieldVenue::Stadium))
    } else if name.starts_with("Button_Studio") {
        Some(ControlAction::SelectVenue(SoundfieldVenue::Studio))
    } else if let Some(rest) = name.strip_prefix("Touch_Eq_") {
        rest.parse::<usize>()
            .ok()
            .filter(|&b| b < 10)
            .map(ControlAction::GraphicEqBand)
    } else if name.starts_with("Button_Bbe") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_Sfc")
        || name.starts_with("Button_Dso")
        || name.starts_with("Button_Imprint")
        || name.starts_with("Button_Voice")
        || name.starts_with("Button_Sfeq")
    {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Button_Source") {
        Some(ControlAction::ToggleBypass)
    } else if name.starts_with("Button_Home") {
        Some(ControlAction::EqFlat)
    } else if name.starts_with("Button_TrackPrev") {
        Some(ControlAction::CursorFreqPrev)
    } else if name.starts_with("Button_TrackNext") {
        Some(ControlAction::CursorFreqNext)
    } else if name.starts_with("Knob_SplRange") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_Sweep") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Knob_Wide") {
        Some(ControlAction::BassEq)
    } else if name.starts_with("Touch_Source") {
        Some(ControlAction::ToggleBypass)
    } else if name.starts_with("Touch_Bbe") || name.starts_with("Button_Epicenter") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Touch_Ieq")
        || name.starts_with("Button_SrsWow")
        || name.starts_with("Button_ProMode")
    {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Touch_VolUp") {
        Some(ControlAction::StepVolumeUp)
    } else if name.starts_with("Touch_VolDown") {
        Some(ControlAction::StepVolumeDown)
    } else if name.starts_with("Touch_TrackPrev") {
        Some(ControlAction::CursorFreqPrev)
    } else if name.starts_with("Touch_TrackNext") {
        Some(ControlAction::CursorFreqNext)
    } else if let Some(rest) = name.strip_prefix("Touch_Preset_") {
        rest.parse::<u8>()
            .ok()
            .and_then(|n| (1..=6).contains(&n).then_some(ControlAction::RecallEqPreset(n - 1)))
    } else if name.starts_with("Button_Dbfb") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_Surround") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_Joystick") || name.starts_with("Button_Joystick") {
        Some(ControlAction::JogShuttle)
    } else if name.starts_with("Button_Live") {
        Some(ControlAction::SelectVenue(SoundfieldVenue::JazzClub))
    } else if name.starts_with("Button_BassDrive") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_Disp") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_Freq") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_Span") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Knob_Ampl") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_DpxPeak") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_DpxHold") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Button_DpxPreset") {
        Some(ControlAction::RecallEqPreset(1))
    } else if name.starts_with("Button_DpxFlat") {
        Some(ControlAction::EqFlat)
    } else if name.starts_with("Button_Cue") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_Play") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_BrowseZoom") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Button_BeatSync") {
        Some(ControlAction::SelectVenue(SoundfieldVenue::Stadium))
    } else if name.starts_with("Knob_Vfo") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_Pbt") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_Filter") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Button_Band") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Knob_SpiralGain") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_SpiralTilt") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_SpiralLink") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Button_SpiralLock") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Button_Modern") {
        Some(ControlAction::SelectVenue(SoundfieldVenue::Studio))
    } else if name.starts_with("Button_Acoustic") {
        Some(ControlAction::SelectVenue(SoundfieldVenue::OperaHouse))
    } else if name.starts_with("Button_Club") {
        Some(ControlAction::SelectVenue(SoundfieldVenue::Stadium))
    } else if name.starts_with("Knob_MasterTrim") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_RadarScale") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_RadarMode") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_RadarRta") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Button_RadarReset") {
        Some(ControlAction::EqFlat)
    } else if name.starts_with("Knob_FreqZoom") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_FloorThresh") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_SpecPalette") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_SpecHold") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_ScopeGain") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_ScopePersist") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Button_ScopeMode") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_ScopeHold") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Button_MonoCheck") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_PhaseHold") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_HarmonicDecay") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_TonnetzSens") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_TriadLock") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_FifthsGrid") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_GlacierTilt") {
        Some(ControlAction::BassEq)
    } else if name.starts_with("Knob_GlacierDecay") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_GlacierDispersion") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Button_GlacierHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_GlacierMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_FilamentBias") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_CoolingTau") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Button_TungstenHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_TungstenRange") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_ObsidianTilt") {
        Some(ControlAction::TrebleEq)
    } else if name.starts_with("Knob_ObsidianLeq") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Button_ObsidianHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_ObsidianMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_SilkDispersion") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_SilkDamping") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_SilkBloom") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_SilkHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_SilkMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_DieterRange") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_DieterHold") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Button_DieterFlat") {
        Some(ControlAction::EqFlat)
    } else if name.starts_with("Button_DieterHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_DieterPower") {
        Some(ControlAction::ToggleBypass)
    } else if name.starts_with("Knob_HifiAttenuator") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_HifiPeakHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_HifiDecay") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Button_HifiCal") {
        Some(ControlAction::EqFlat)
    } else if name.starts_with("Knob_RippleDamping") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_TwilightShift") {
        Some(ControlAction::TrebleEq)
    } else if name.starts_with("Button_HorizonHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_HorizonMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_HarmonicBody") {
        Some(ControlAction::BassEq)
    } else if name.starts_with("Knob_EmberBloom") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_VelvetHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_VelvetMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Cursor_Rule") {
        Some(ControlAction::CursorRule)
    } else if name.starts_with("Knob_CursorFreq") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_GridScale") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_BlueprintHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_BlueprintAuto") {
        Some(ControlAction::EqFlat)
    } else if name.starts_with("Knob_LiquidViscosity") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_LiquidTension") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Button_LiquidHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_LiquidMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_SliceSpeed") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_RidgeElevation") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_RidgeHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_RidgeMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_StageWidth") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_PolarPeakHold") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_PolarPanorama") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_PolarMs") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_BifrostDispersion") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_BifrostSpine") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_BifrostHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_BifrostSpread") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_CascadeDecayL") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_CascadeDecayR") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Button_CascadeFreeze") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_CascadeMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_ScopeTimeDiv") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_ScopeVoltsDiv") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_ScopeTrigLevel") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Button_ScopeXyMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Button_ScopeTrigHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Knob_SolarisFlare") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_SolarisLoop") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_SolarisTemp") {
        Some(ControlAction::TrebleEq)
    } else if name.starts_with("Button_SolarisHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_SolarisMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_FlowVelocity") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_DepthStrata") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_CurrentHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_CurrentMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_HaloGain") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_HaloDamping") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Button_HaloHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_HaloMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_EmberDrive") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_EmberDraft") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Button_EmberHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_EmberMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_BloomGain") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_BloomHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_BloomSymmetry") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Button_BloomOctave") {
        Some(ControlAction::TrebleEq)
    } else if name.starts_with("Knob_StemSub") {
        Some(ControlAction::GraphicEqBand(0))
    } else if name.starts_with("Knob_StemDrums") {
        Some(ControlAction::GraphicEqBand(2))
    } else if name.starts_with("Knob_StemVox") {
        Some(ControlAction::GraphicEqBand(5))
    } else if name.starts_with("Knob_StemAir") {
        Some(ControlAction::GraphicEqBand(8))
    } else if name.starts_with("Button_StemSub") {
        Some(ControlAction::RecallEqPreset(0))
    } else if name.starts_with("Button_StemDrums") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_StemVox") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Button_StemAir") {
        Some(ControlAction::EqFlat)
    } else if name.starts_with("Knob_WfPitch") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_WfDepth") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_WfFloor") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_WfHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Knob_HarmCursor") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_HarmSens") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_HarmMode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Button_HarmHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Knob_IsoSplRef") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Button_IsoExcess") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Button_IsoPeak") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Knob_IsoTrim") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_TrAttack") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_TrRelease") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Knob_TrRatio") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_TrReset") {
        Some(ControlAction::EqFlat)
    } else if name.starts_with("Knob_Up897Contrast") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Knob_Up897Scroll") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_Up897Gamma") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_Up897Feed") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_Up897Invert") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_Se9Output") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_Se9Pink") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Button_Se9AutoComp") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Touch_Sh8066Low") {
        Some(ControlAction::GraphicEqBand(1))
    } else if name.starts_with("Touch_Sh8066LoMid") {
        Some(ControlAction::GraphicEqBand(3))
    } else if name.starts_with("Touch_Sh8066HiMid") {
        Some(ControlAction::GraphicEqBand(6))
    } else if name.starts_with("Touch_Sh8066High") {
        Some(ControlAction::GraphicEqBand(8))
    } else if let Some(rest) = name.strip_prefix("Button_Sh8066Mem") {
        rest.parse::<u8>()
            .ok()
            .and_then(|n| (1..=8).contains(&n).then_some(ControlAction::RecallEqPreset((n - 1).min(6))))
    } else if name.starts_with("Button_Sh8066EqPlus") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_Sh8066Spectrum") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Button_Sh8066Display") {
        Some(ControlAction::EqFlat)
    } else if name.starts_with("Knob_Sh8066MicAtt") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_Dn60Response") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_Dn60Scale") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_Dn60RefDb") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Button_Dn60MemA") {
        Some(ControlAction::RecallEqPreset(0))
    } else if name.starts_with("Button_Dn60MemB") {
        Some(ControlAction::RecallEqPreset(1))
    } else if name.starts_with("Button_Dn60MemC") {
        Some(ControlAction::RecallEqPreset(2))
    } else if name.starts_with("Button_Dn60PkHold") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_Dn60Rt60") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_RollyWingSpan") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Knob_RollySens") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_RollyRingMode") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Button_RollyChoreo") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_Tension") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_Field") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Knob_Backlight") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Switch_Mode") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_Gain") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_Decay") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_PeakHold") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_Range") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Knob_Phase") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Knob_LaserGain") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_Damping") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Switch_Harmonic") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Knob_InputTrim") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_FiberClad") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_TubeBias") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Switch_Ballistics") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_Pitch") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Knob_RailPulse") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_Halo") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Switch_Chroma") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_Depth") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_Bracket") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Knob_Mode") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_Symmetry") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Knob_Filament") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Switch_Gradient") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_Cascade") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Knob_LaserFrame") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_AmberCore") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Switch_Reticle") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Knob_BusGain") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_TracePulse") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_SolderGlint") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Switch_Ledger") {
        Some(ControlAction::ToggleSurround)
    } else if name.starts_with("Knob_Translucency") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_TraceShadow") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Knob_PeakGold") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Knob_AsicClock") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_Drive") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_Refraction") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Knob_CopperCove") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_Dispersion") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Knob_Meniscus") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_Vortex") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Knob_CausticThrow") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_Kelvin") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Knob_MagmaTemp") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_FissureDepth") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Knob_CrustRake") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_EmberHold") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Knob_CrystalDepth") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Knob_RubyInclusion") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_AgateMask") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Knob_Foxfire") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Knob_MossDew") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Knob_SporeCrest") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Knob_BarkDepth") {
        Some(ControlAction::ParametricEqBand(3))
    } else if name.starts_with("Button_Mode") {
        Some(ControlAction::SelectVenue(SoundfieldVenue::Studio))
    } else if name.starts_with("Button_Peak") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Button_Scale") {
        Some(ControlAction::RecallEqPreset(1))
    } else if name.starts_with("Button_Eq") {
        Some(ControlAction::EqFlat)
    } else if name.starts_with("Dial_Volume") || name.starts_with("Encoder_Volume") {
        Some(ControlAction::Volume)
    } else if name.starts_with("Dial_") || name.starts_with("Encoder_") {
        Some(ControlAction::ParametricEqBand(2))
    } else if let Some(rest) = name.strip_prefix("Slider_Eq_") {
        rest.parse::<usize>().ok().map(ControlAction::GraphicEqBand)
    } else if let Some(rest) = name.strip_prefix("Slider_L") {
        rest.parse::<usize>().ok().map(|band| ControlAction::GraphicFader {
            channel: EqChannel::LeftOrMid,
            band,
        })
    } else if let Some(rest) = name.strip_prefix("Slider_R") {
        rest.parse::<usize>().ok().map(|band| ControlAction::GraphicFader {
            channel: EqChannel::RightOrSide,
            band,
        })
    } else if name.starts_with("Slider_") {
        Some(ControlAction::Balance)
    } else if name.starts_with("Wing_Left") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Wing_Right") {
        Some(ControlAction::ParametricEqBand(2))
    } else if name.starts_with("Wing_") {
        Some(ControlAction::ParametricEqBand(0))
    } else if name.starts_with("Switch_Bypass")
        || name.starts_with("Switch_Power")
        || name.starts_with("Toggle_Bypass")
        || name.starts_with("Toggle_Power")
    {
        Some(ControlAction::ToggleBypass)
    } else if name.starts_with("Switch_") || name.starts_with("Toggle_") {
        Some(ControlAction::ToggleDbfb)
    } else if name.starts_with("Knob_") {
        Some(ControlAction::ParametricEqBand(1))
    } else if name.starts_with("Button_") {
        Some(ControlAction::ToggleSurround)
    } else {
        None
    }
}

/// Slab ray-AABB intersection returning entry distance if `t >= 0`.
pub fn ray_aabb_hit(origin: Vec3, dir: Vec3, min: Vec3, max: Vec3) -> Option<f32> {
    let mut tmin = 0.0_f32;
    let mut tmax = f32::MAX;
    for axis in 0..3 {
        let o = origin[axis];
        let d = dir[axis];
        if d.abs() < 1.0e-8 {
            if o < min[axis] || o > max[axis] {
                return None;
            }
        } else {
            let inv = 1.0 / d;
            let mut t1 = (min[axis] - o) * inv;
            let mut t2 = (max[axis] - o) * inv;
            if t1 > t2 {
                std::mem::swap(&mut t1, &mut t2);
            }
            tmin = tmin.max(t1);
            tmax = tmax.min(t2);
            if tmin > tmax {
                return None;
            }
        }
    }
    Some(tmin)
}

pub fn ray_intersect_controls(
    controls: &[InteractiveControl],
    cursor_px: (f32, f32),
    viewport_size: (f32, f32),
    camera: &TripodOrbitCamera,
) -> Option<HitControl> {
    ray_intersect_controls_offset(controls, cursor_px, viewport_size, camera, Vec3::ZERO)
}

/// Ray-AABB control picking with a uniform world-space offset (used for floating Tier 2 exploded controls).
pub fn ray_intersect_controls_offset(
    controls: &[InteractiveControl],
    cursor_px: (f32, f32),
    viewport_size: (f32, f32),
    camera: &TripodOrbitCamera,
    world_offset: Vec3,
) -> Option<HitControl> {
    let (origin, dir) =
        camera.ray_from_pixel(cursor_px.0, cursor_px.1, viewport_size.0, viewport_size.1);
    let mut best: Option<HitControl> = None;
    for (idx, ctrl) in controls.iter().enumerate() {
        if let Some(dist) = ray_aabb_hit(origin, dir, ctrl.min + world_offset, ctrl.max + world_offset) {
            if best.map_or(true, |b| dist < b.distance) {
                best = Some(HitControl {
                    control_index: idx,
                    action: ctrl.action,
                    distance: dist,
                });
            }
        }
    }
    best
}

/// Physical interactive widget archetype for diegetic 3D callout styling and gauges.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ControlWidgetKind {
    RotaryKnob,
    LinearFader,
    TouchPad,
    PushSwitch,
}

pub const MAGNETIC_CENTER_DETENT_RADIUS: f32 = 0.032;

pub fn classify_control_widget_kind(name: &str) -> ControlWidgetKind {
    if name.starts_with("Knob_") || name.starts_with("Dial_") || name.starts_with("Encoder_") {
        ControlWidgetKind::RotaryKnob
    } else if name.starts_with("Fader_") || name.starts_with("Slider_") || name.starts_with("Cursor_Rule") {
        ControlWidgetKind::LinearFader
    } else if name.starts_with("Touch_") {
        ControlWidgetKind::TouchPad
    } else {
        ControlWidgetKind::PushSwitch
    }
}

pub fn control_is_bipolar(name: &str, action: ControlAction) -> bool {
    matches!(
        action,
        ControlAction::Balance
            | ControlAction::BassEq
            | ControlAction::TrebleEq
            | ControlAction::GraphicEqBand(_)
            | ControlAction::GraphicFader { .. }
            | ControlAction::ParametricEqBand(_)
            | ControlAction::JogShuttle
    ) || name.contains("Output")
        || name.contains("Trim")
        || name.contains("Pink")
}

pub fn control_default_norm(name: &str, action: ControlAction) -> f32 {
    if name.starts_with("Knob_IsoSplRef") {
        2.0 / 3.0 // 80 PHON calibrated reference
    } else if control_is_bipolar(name, action) || matches!(action, ControlAction::CursorRule) {
        0.5
    } else if matches!(action, ControlAction::Volume) {
        0.72
    } else {
        1.0
    }
}

/// Applies a tactile magnetic center-detent around normalized `0.5` for bipolar controls.
/// Returns `(snapped_norm, detent_latched)`.
pub fn apply_magnetic_center_detent(raw_norm: f32, is_bipolar: bool) -> (f32, bool) {
    let clamped = sonora_core::fin0(raw_norm).clamp(0.0, 1.0);
    if !is_bipolar {
        return (clamped, false);
    }
    let r = MAGNETIC_CENTER_DETENT_RADIUS;
    if (clamped - 0.5).abs() <= r {
        return (0.5, true);
    }
    let span = (0.5 - r).max(1.0e-4);
    let mapped = if clamped < 0.5 - r {
        (clamped / span) * 0.5
    } else {
        0.5 + ((clamped - (0.5 + r)) / span) * 0.5
    };
    (mapped.clamp(0.0, 1.0), false)
}

fn split_camel_upper(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 6);
    let chars: Vec<char> = s.chars().collect();
    for (i, &ch) in chars.iter().enumerate() {
        if ch == '_' {
            if !out.is_empty() && !out.ends_with(' ') {
                out.push(' ');
            }
            continue;
        }
        if i > 0 && ch.is_ascii_uppercase() {
            let prev = chars[i - 1];
            if prev.is_ascii_lowercase() || prev.is_ascii_digit() {
                if !out.ends_with(' ') {
                    out.push(' ');
                }
            }
        }
        out.push(ch.to_ascii_uppercase());
    }
    out.trim().to_string()
}

fn format_signed_db(db: f32) -> String {
    let clean = sonora_core::sanitize_signed_zero_eps(db, 0.05);
    format!("{clean:+.1} dB")
}

/// Formats uppercase Swiss `(LABEL, LIVE_VALUE)` copy for any interactive 3D control node.
/// Uses `sanitize_signed_zero_eps` so `-0.0` never appears.
pub fn format_control_callout(name: &str, action: ControlAction, norm_val: f32) -> (String, String) {
    let v = sonora_core::fin0(norm_val).clamp(0.0, 1.0);
    if name.starts_with("Knob_IsoSplRef") {
        let phon = (40.0 + v * 60.0).round();
        return ("SPL REF".into(), format!("{phon:.0} PHON"));
    }
    if name.starts_with("Knob_Se9Output") {
        return ("OUTPUT".into(), format_signed_db((v - 0.5) * 24.0));
    }
    if name.starts_with("Knob_Se9Pink") {
        return ("PINK TRIM".into(), format_signed_db((v - 0.5) * 18.0));
    }
    if name.starts_with("Knob_TrAttack") {
        let ms = 0.4 + v * 36.0;
        return ("TR ATTACK".into(), format!("{ms:.1} ms"));
    }
    if name.starts_with("Knob_TrRelease") {
        let ms = 25.0 + v * 475.0;
        return ("TR RELEASE".into(), format!("{ms:.0} ms"));
    }
    if name.starts_with("Knob_TrRatio") {
        let ratio = 1.0 + v * 11.0;
        return ("TR RATIO".into(), format!("{ratio:.1}:1"));
    }
    if name.starts_with("Knob_Volume") {
        let db = (v - 0.72) * 32.0;
        return ("VOLUME".into(), format_signed_db(db));
    }
    if name.starts_with("Knob_Balance") {
        let tilt = (v - 0.5) * 9.0;
        return ("BALANCE".into(), format_signed_db(tilt));
    }
    if name.starts_with("Knob_Bass") {
        return ("BASS".into(), format_signed_db((v - 0.5) * 24.0));
    }
    if name.starts_with("Knob_Treble") {
        return ("TREBLE".into(), format_signed_db((v - 0.5) * 24.0));
    }
    if name.starts_with("Knob_Sub") {
        return ("SUB EQ".into(), format_signed_db((v - 0.5) * 24.0));
    }
    if name.starts_with("Knob_MasterTrim") || name.starts_with("Knob_IsoTrim") {
        return ("TRIM".into(), format_signed_db((v - 0.5) * 18.0));
    }
    if let Some(rest) = name.strip_prefix("Fader_L") {
        let idx = rest.parse::<usize>().unwrap_or(0);
        let iso = sonora_core::SEQ_7_TO_ISO_10_IDX[idx.min(6)];
        let hz = sonora_core::ISO_GRAPHIC_10_FREQS_HZ[iso];
        let lbl = if hz >= 1000.0 {
            format!("L {:.1}K", hz / 1000.0)
        } else {
            format!("L {hz:.0}HZ")
        };
        return (lbl, format_signed_db((v - 0.5) * 24.0));
    }
    if let Some(rest) = name.strip_prefix("Fader_R") {
        let idx = rest.parse::<usize>().unwrap_or(0);
        let iso = sonora_core::SEQ_7_TO_ISO_10_IDX[idx.min(6)];
        let hz = sonora_core::ISO_GRAPHIC_10_FREQS_HZ[iso];
        let lbl = if hz >= 1000.0 {
            format!("R {:.1}K", hz / 1000.0)
        } else {
            format!("R {hz:.0}HZ")
        };
        return (lbl, format_signed_db((v - 0.5) * 24.0));
    }
    if let Some(rest) = name.strip_prefix("Fader_Eq_") {
        let b = rest.parse::<usize>().unwrap_or(0).min(9);
        let hz = sonora_core::ISO_GRAPHIC_10_FREQS_HZ[b];
        let lbl = if hz >= 1000.0 {
            format!("EQ {:.1}K", hz / 1000.0)
        } else {
            format!("EQ {hz:.0}HZ")
        };
        return (lbl, format_signed_db((v - 0.5) * 24.0));
    }
    if let Some(rest) = name.strip_prefix("Knob_Eq_") {
        let b = rest.parse::<usize>().unwrap_or(0).min(4);
        let hz = sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[b];
        let lbl = if hz >= 1000.0 {
            format!("PEQ {:.1}K", hz / 1000.0)
        } else {
            format!("PEQ {hz:.0}HZ")
        };
        return (lbl, format_signed_db((v - 0.5) * 24.0));
    }
    if name.starts_with("Cursor_Rule") {
        let hz = 20.0 * 1000.0_f32.powf(v);
        let val = if hz >= 1000.0 {
            format!("{:.2} kHz", hz / 1000.0)
        } else {
            format!("{hz:.0} Hz")
        };
        return ("CURSOR".into(), val);
    }

    let stripped = name
        .strip_prefix("Knob_")
        .or_else(|| name.strip_prefix("Dial_"))
        .or_else(|| name.strip_prefix("Encoder_"))
        .or_else(|| name.strip_prefix("Fader_"))
        .or_else(|| name.strip_prefix("Slider_"))
        .or_else(|| name.strip_prefix("Touch_"))
        .or_else(|| name.strip_prefix("Button_"))
        .or_else(|| name.strip_prefix("Switch_"))
        .or_else(|| name.strip_prefix("Toggle_"))
        .or_else(|| name.strip_prefix("Wing_"))
        .unwrap_or(name);
    let label = split_camel_upper(stripped);
    let value = match classify_control_widget_kind(name) {
        ControlWidgetKind::PushSwitch => {
            if v >= 0.5 {
                "ENGAGED".into()
            } else {
                "READY".into()
            }
        }
        _ if control_is_bipolar(name, action) => format_signed_db((v - 0.5) * 24.0),
        _ => format!("{:.0}%", v * 100.0),
    };
    (label, value)
}

/// Projects a 3D interactive control's front crown anchor into viewport pixels.
/// Returns `Some((cx_px, cy_px, knob_radius_px, step_12mm_px))` or `None` if behind the camera.
pub fn project_control_anchor(
    ctrl: &InteractiveControl,
    camera: &TripodOrbitCamera,
    viewport_w: f32,
    viewport_h: f32,
) -> Option<(f32, f32, f32, f32)> {
    project_control_anchor_offset(ctrl, camera, viewport_w, viewport_h, Vec3::ZERO)
}

/// Projects a 3D interactive control's front crown anchor into viewport pixels with a world offset.
pub fn project_control_anchor_offset(
    ctrl: &InteractiveControl,
    camera: &TripodOrbitCamera,
    viewport_w: f32,
    viewport_h: f32,
    world_offset: Vec3,
) -> Option<(f32, f32, f32, f32)> {
    let w = viewport_w.max(1.0);
    let h = viewport_h.max(1.0);
    let ext = (ctrl.tight_max - ctrl.tight_min).abs();
    let n_out = if ctrl.outward_normal_world.length_squared() > 1.0e-6 {
        ctrl.outward_normal_world.normalize()
    } else {
        Vec3::Z
    };
    let crown_half_depth = 0.5 * (ext.x * n_out.x.abs() + ext.y * n_out.y.abs() + ext.z * n_out.z.abs());
    let center = ctrl.world_center + n_out * (crown_half_depth - 0.002).max(0.0) + world_offset;
    let vp = camera.view_proj_matrix(w / h);
    let clip = vp * center.extend(1.0);
    if !clip.w.is_finite() || clip.w <= 1.0e-4 {
        return None;
    }
    let ndc = clip.truncate() / clip.w;
    let cx = (ndc.x * 0.5 + 0.5) * w;
    let cy = (0.5 - ndc.y * 0.5) * h;

    let (_, right, _) = camera.basis();
    let probe = center + right * 0.012; // physical 12 mm offset perpendicular to sightline
    let p_clip = vp * probe.extend(1.0);
    let step_12mm_px = if p_clip.w.is_finite() && p_clip.w > 1.0e-4 {
        let p_ndc = p_clip.truncate() / p_clip.w;
        let px = (p_ndc.x * 0.5 + 0.5) * w;
        let py = (0.5 - p_ndc.y * 0.5) * h;
        ((px - cx).hypot(py - cy)).clamp(14.0, 42.0)
    } else {
        26.0
    };

    let world_r = (0.5 * ext.x.max(ext.y)).max(0.006);
    let knob_radius_px = (step_12mm_px * (world_r / 0.012)).clamp(10.0, 84.0);
    Some((cx, cy, knob_radius_px, step_12mm_px))
}

fn project_pt_px(camera: &TripodOrbitCamera, world_pt: Vec3, viewport_w: f32, viewport_h: f32) -> Option<(f32, f32)> {
    let w = viewport_w.max(1.0);
    let h = viewport_h.max(1.0);
    let clip = camera.view_proj_matrix(w / h) * world_pt.extend(1.0);
    if !clip.w.is_finite() || clip.w <= 1.0e-4 {
        return None;
    }
    let ndc = clip.truncate() / clip.w;
    Some(((ndc.x * 0.5 + 0.5) * w, (0.5 - ndc.y * 0.5) * h))
}

/// Projects the three Watchmaker Exploded CAD Tier anchor points (`TIER 03`, `TIER 02`, `TIER 01`)
/// along the separated console layers in viewport pixels.
pub fn project_watchmaker_tier_anchors(
    scene: &crate::glb_scene::GlbScene,
    camera: &TripodOrbitCamera,
    viewport_w: f32,
    viewport_h: f32,
    explode_t: f32,
) -> Option<[(String, String, (f32, f32)); 3]> {
    let t = sonora_core::fin0(explode_t).clamp(0.0, 1.0);
    if t <= 0.35 || scene.tier_offsets_m[3] <= 1.0e-5 {
        return None;
    }
    let axis = scene.explode_axis;
    let (cmin, cmax) = scene.chassis_world_aabb;
    let disp_aabb = scene.display_world_aabb.unwrap_or((cmin, cmax));
    let glass_aabb = scene.glass_world_aabb.unwrap_or(disp_aabb);
    let ctrl_aabb = scene.controls_world_aabb.unwrap_or((
        Vec3::new(cmin.x + (cmax.x - cmin.x) * 0.65, cmin.y, cmax.z - 0.02),
        Vec3::new(cmax.x, cmax.y, cmax.z),
    ));

    // Anchor on clean perimeter points so leaders point directly to each floating tier edge.
    let glass_anchor = Vec3::new(
        glass_aabb.0.x + (glass_aabb.1.x - glass_aabb.0.x) * 0.16,
        glass_aabb.0.y + (glass_aabb.1.y - glass_aabb.0.y) * 0.86,
        0.5 * (glass_aabb.0.z + glass_aabb.1.z),
    ) + axis * (scene.tier_offsets_m[3] * t);

    let ctrl_anchor = Vec3::new(
        ctrl_aabb.0.x + (ctrl_aabb.1.x - ctrl_aabb.0.x) * 0.86,
        ctrl_aabb.0.y + (ctrl_aabb.1.y - ctrl_aabb.0.y) * 0.32,
        0.5 * (ctrl_aabb.0.z + ctrl_aabb.1.z),
    ) + axis * (scene.tier_offsets_m[2] * t);

    let disp_anchor = Vec3::new(
        disp_aabb.0.x + (disp_aabb.1.x - disp_aabb.0.x) * 0.82,
        disp_aabb.0.y + (disp_aabb.1.y - disp_aabb.0.y) * 0.84,
        0.5 * (disp_aabb.0.z + disp_aabb.1.z),
    ) + axis * (scene.tier_offsets_m[1] * t);

    let g_px = project_pt_px(camera, glass_anchor, viewport_w, viewport_h)?;
    let c_px = project_pt_px(camera, ctrl_anchor, viewport_w, viewport_h)?;
    let d_px = project_pt_px(camera, disp_anchor, viewport_w, viewport_h)?;

    Some([
        ("TIER 03".into(), "138nm MgF2 AR GLASS".into(), g_px),
        (
            "TIER 02".into(),
            format!("CNC CONTROLS ({} ACTIVE)", scene.controls.len()),
            c_px,
        ),
        (
            "TIER 01".into(),
            format!(
                "RGBA16F HDR DISPLAY ({}x{})",
                scene.display_tex_size.0, scene.display_tex_size.1
            ),
            d_px,
        ),
    ])
}

/// Damped spring (`zeta = 0.86`) driving smooth double-click control resets back to neutral detent.
#[derive(Clone, Copy, Debug)]
pub struct ControlSpringReset {
    pub control_index: usize,
    pub action: ControlAction,
    pub spring: sonora_core::DampedSpring1D,
}

impl ControlSpringReset {
    pub fn new(control_index: usize, action: ControlAction, current_norm: f32, target_norm: f32) -> Self {
        let mut spring = sonora_core::DampedSpring1D::new(current_norm);
        spring.set_goal(target_norm);
        Self {
            control_index,
            action,
            spring,
        }
    }

    /// Steps the reset spring and returns `(new_normalized_value, finished)`.
    pub fn step(&mut self, dt_sec: f32) -> (f32, bool) {
        let val = self
            .spring
            .step(dt_sec, 24.0, sonora_core::SPRING_ZETA_DEFAULT)
            .clamp(0.0, 1.0);
        (val, self.spring.is_at_rest())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wave08_control_names_classify_without_shadowing_eq_steps() {
        assert_eq!(classify_control_name("Knob_Joystick"), Some(ControlAction::JogShuttle));
        assert_eq!(classify_control_name("Button_Joystick"), Some(ControlAction::JogShuttle));
        assert_eq!(
            classify_control_name("Button_Live"),
            Some(ControlAction::SelectVenue(SoundfieldVenue::JazzClub))
        );
        assert_eq!(classify_control_name("Button_BassDrive"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_Disp"), Some(ControlAction::ToggleSurround));
        assert_eq!(
            classify_control_name("Button_Mode"),
            Some(ControlAction::SelectVenue(SoundfieldVenue::Studio))
        );
        assert_eq!(classify_control_name("Button_Peak"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_Scale"), Some(ControlAction::RecallEqPreset(1)));
        assert_eq!(classify_control_name("Button_Eq"), Some(ControlAction::EqFlat));
        assert_eq!(
            classify_control_name("Button_EqUp_0"),
            Some(ControlAction::StepParametricEq { band: 0, up: true })
        );
        assert_eq!(
            classify_control_name("Button_EqDown_0"),
            Some(ControlAction::StepParametricEq { band: 0, up: false })
        );
    }

    #[test]
    fn wave09_control_names_classify_cleanly() {
        assert_eq!(classify_control_name("Knob_Freq"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_Span"), Some(ControlAction::ParametricEqBand(3)));
        assert_eq!(classify_control_name("Knob_Ampl"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_DpxPeak"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_DpxHold"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Button_DpxPreset"), Some(ControlAction::RecallEqPreset(1)));
        assert_eq!(classify_control_name("Button_DpxFlat"), Some(ControlAction::EqFlat));
        assert_eq!(classify_control_name("Button_Cue"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_Play"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_BrowseZoom"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(
            classify_control_name("Button_BeatSync"),
            Some(ControlAction::SelectVenue(SoundfieldVenue::Stadium))
        );
        assert_eq!(classify_control_name("Knob_Vfo"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_Pbt"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_Filter"), Some(ControlAction::ParametricEqBand(3)));
        assert_eq!(classify_control_name("Button_Band"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Knob_SpiralGain"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Knob_SpiralTilt"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_SpiralLink"), Some(ControlAction::ParametricEqBand(3)));
        assert_eq!(classify_control_name("Button_SpiralLock"), Some(ControlAction::ToggleSurround));
        assert_eq!(
            classify_control_name("Button_Modern"),
            Some(ControlAction::SelectVenue(SoundfieldVenue::Studio))
        );
        assert_eq!(
            classify_control_name("Button_Acoustic"),
            Some(ControlAction::SelectVenue(SoundfieldVenue::OperaHouse))
        );
        assert_eq!(
            classify_control_name("Button_Club"),
            Some(ControlAction::SelectVenue(SoundfieldVenue::Stadium))
        );
        assert_eq!(classify_control_name("Knob_MasterTrim"), Some(ControlAction::Volume));
    }

    #[test]
    fn wave10_control_names_classify_cleanly() {
        assert_eq!(classify_control_name("Knob_RadarScale"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_RadarMode"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_RadarRta"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Button_RadarReset"), Some(ControlAction::EqFlat));
        assert_eq!(classify_control_name("Knob_FreqZoom"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_FloorThresh"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_SpecPalette"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_SpecHold"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_ScopeGain"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Knob_ScopePersist"), Some(ControlAction::ParametricEqBand(3)));
        assert_eq!(classify_control_name("Button_ScopeMode"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_ScopeHold"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Touch_Eq_0"), Some(ControlAction::GraphicEqBand(0)));
        assert_eq!(classify_control_name("Touch_Eq_7"), Some(ControlAction::GraphicEqBand(7)));
        assert_eq!(classify_control_name("Button_MonoCheck"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_PhaseHold"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_HarmonicDecay"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_TonnetzSens"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_TriadLock"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_FifthsGrid"), Some(ControlAction::ToggleSurround));
    }

    #[test]
    fn wave11_control_names_classify_cleanly() {
        assert_eq!(classify_control_name("Knob_GlacierTilt"), Some(ControlAction::BassEq));
        assert_eq!(classify_control_name("Knob_GlacierDecay"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_GlacierDispersion"), Some(ControlAction::ParametricEqBand(3)));
        assert_eq!(classify_control_name("Button_GlacierHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_GlacierMode"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_FilamentBias"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Knob_CoolingTau"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Button_TungstenHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_TungstenRange"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_ObsidianTilt"), Some(ControlAction::TrebleEq));
        assert_eq!(classify_control_name("Knob_ObsidianLeq"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Button_ObsidianHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_ObsidianMode"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_SilkDispersion"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_SilkDamping"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_SilkBloom"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_SilkHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_SilkMode"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_DieterRange"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Knob_DieterHold"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Button_DieterFlat"), Some(ControlAction::EqFlat));
        assert_eq!(classify_control_name("Button_DieterHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_DieterPower"), Some(ControlAction::ToggleBypass));
        assert_eq!(classify_control_name("Knob_HifiAttenuator"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_HifiPeakHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_HifiDecay"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Button_HifiCal"), Some(ControlAction::EqFlat));
    }

    #[test]
    fn wave12_control_names_classify_cleanly() {
        assert_eq!(classify_control_name("Knob_RippleDamping"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_TwilightShift"), Some(ControlAction::TrebleEq));
        assert_eq!(classify_control_name("Button_HorizonHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_HorizonMode"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_HarmonicBody"), Some(ControlAction::BassEq));
        assert_eq!(classify_control_name("Knob_EmberBloom"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_VelvetHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_VelvetMode"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Cursor_Rule"), Some(ControlAction::CursorRule));
        assert_eq!(classify_control_name("Knob_CursorFreq"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_GridScale"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_BlueprintHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_BlueprintAuto"), Some(ControlAction::EqFlat));
        assert_eq!(classify_control_name("Knob_LiquidViscosity"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_LiquidTension"), Some(ControlAction::ParametricEqBand(3)));
        assert_eq!(classify_control_name("Button_LiquidHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_LiquidMode"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_SliceSpeed"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_RidgeElevation"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_RidgeHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_RidgeMode"), Some(ControlAction::ToggleSurround));
    }

    #[test]
    fn wave13_control_names_classify_cleanly() {
        assert_eq!(classify_control_name("Knob_StageWidth"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_PolarPeakHold"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_PolarPanorama"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_PolarMs"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_BifrostDispersion"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_BifrostSpine"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_BifrostHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_BifrostSpread"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_CascadeDecayL"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_CascadeDecayR"), Some(ControlAction::ParametricEqBand(3)));
        assert_eq!(classify_control_name("Button_CascadeFreeze"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_CascadeMode"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_ScopeTimeDiv"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_ScopeVoltsDiv"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Knob_ScopeTrigLevel"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Button_ScopeXyMode"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Button_ScopeTrigHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Knob_SolarisFlare"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Knob_SolarisLoop"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_SolarisTemp"), Some(ControlAction::TrebleEq));
        assert_eq!(classify_control_name("Button_SolarisHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_SolarisMode"), Some(ControlAction::ToggleSurround));
    }

    #[test]
    fn wave14_control_names_classify_cleanly() {
        assert_eq!(classify_control_name("Knob_FlowVelocity"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_DepthStrata"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_CurrentHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_CurrentMode"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_HaloGain"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Knob_HaloDamping"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Button_HaloHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_HaloMode"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_EmberDrive"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Knob_EmberDraft"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Button_EmberHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_EmberMode"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_BloomGain"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_BloomHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_BloomSymmetry"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Button_BloomOctave"), Some(ControlAction::TrebleEq));
    }

    #[test]
    fn wave15_control_names_classify_cleanly() {
        assert_eq!(classify_control_name("Knob_StemSub"), Some(ControlAction::GraphicEqBand(0)));
        assert_eq!(classify_control_name("Knob_StemDrums"), Some(ControlAction::GraphicEqBand(2)));
        assert_eq!(classify_control_name("Knob_StemVox"), Some(ControlAction::GraphicEqBand(5)));
        assert_eq!(classify_control_name("Knob_StemAir"), Some(ControlAction::GraphicEqBand(8)));
        assert_eq!(classify_control_name("Button_StemSub"), Some(ControlAction::RecallEqPreset(0)));
        assert_eq!(classify_control_name("Button_StemDrums"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_StemVox"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Button_StemAir"), Some(ControlAction::EqFlat));
        assert_eq!(classify_control_name("Knob_WfPitch"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_WfDepth"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_WfFloor"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_WfHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Knob_HarmCursor"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_HarmSens"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_HarmMode"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Button_HarmHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Knob_IsoSplRef"), Some(ControlAction::ParametricEqBand(0)));
        assert_eq!(classify_control_name("Button_IsoExcess"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Button_IsoPeak"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Knob_IsoTrim"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Knob_TrAttack"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_TrRelease"), Some(ControlAction::ParametricEqBand(3)));
        assert_eq!(classify_control_name("Knob_TrRatio"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_TrReset"), Some(ControlAction::EqFlat));
    }

    #[test]
    fn wave16_control_names_classify_cleanly() {
        assert_eq!(classify_control_name("Knob_Up897Contrast"), Some(ControlAction::ParametricEqBand(0)));
        assert_eq!(classify_control_name("Knob_Up897Scroll"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_Up897Gamma"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_Up897Feed"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_Up897Invert"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_Se9Output"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Knob_Se9Pink"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Button_Se9AutoComp"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Button_Defeat"), Some(ControlAction::ToggleBypass));
        assert_eq!(classify_control_name("Touch_Sh8066Low"), Some(ControlAction::GraphicEqBand(1)));
        assert_eq!(classify_control_name("Touch_Sh8066LoMid"), Some(ControlAction::GraphicEqBand(3)));
        assert_eq!(classify_control_name("Touch_Sh8066HiMid"), Some(ControlAction::GraphicEqBand(6)));
        assert_eq!(classify_control_name("Touch_Sh8066High"), Some(ControlAction::GraphicEqBand(8)));
        assert_eq!(classify_control_name("Button_Sh8066Mem1"), Some(ControlAction::RecallEqPreset(0)));
        assert_eq!(classify_control_name("Button_Sh8066Mem8"), Some(ControlAction::RecallEqPreset(6)));
        assert_eq!(classify_control_name("Button_Sh8066EqPlus"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_Sh8066Spectrum"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Button_Sh8066Display"), Some(ControlAction::EqFlat));
        assert_eq!(classify_control_name("Knob_Sh8066MicAtt"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Knob_Dn60Response"), Some(ControlAction::ParametricEqBand(1)));
        assert_eq!(classify_control_name("Knob_Dn60Scale"), Some(ControlAction::ParametricEqBand(2)));
        assert_eq!(classify_control_name("Knob_Dn60RefDb"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Button_Dn60MemA"), Some(ControlAction::RecallEqPreset(0)));
        assert_eq!(classify_control_name("Button_Dn60MemB"), Some(ControlAction::RecallEqPreset(1)));
        assert_eq!(classify_control_name("Button_Dn60MemC"), Some(ControlAction::RecallEqPreset(2)));
        assert_eq!(classify_control_name("Button_Dn60PkHold"), Some(ControlAction::ToggleDbfb));
        assert_eq!(classify_control_name("Button_Dn60Rt60"), Some(ControlAction::ToggleSurround));
        assert_eq!(classify_control_name("Knob_RollyWingSpan"), Some(ControlAction::ParametricEqBand(0)));
        assert_eq!(classify_control_name("Knob_RollySens"), Some(ControlAction::Volume));
        assert_eq!(classify_control_name("Knob_RollyRingMode"), Some(ControlAction::ParametricEqBand(3)));
        assert_eq!(classify_control_name("Button_RollyChoreo"), Some(ControlAction::ToggleSurround));
    }

    #[test]
    fn wave17a_cohort_a_control_names_classify_cleanly() {
        let names = [
            "Button_BassDown", "Button_BassUp", "Button_Bbe", "Button_Bypass",
            "Button_ChanL", "Button_ChanLR", "Button_ChanR",
            "Button_Chiclet_1", "Button_Chiclet_2", "Button_Chiclet_3",
            "Button_Chiclet_4", "Button_Chiclet_5", "Button_Chiclet_6",
            "Button_Church", "Button_Dbfb", "Button_DpxFlat", "Button_DpxHold",
            "Button_DpxPeak", "Button_Dso", "Button_EqDown_0", "Button_EqDown_2",
            "Button_EqDown_4", "Button_EqUp_0", "Button_EqUp_2", "Button_EqUp_4",
            "Button_Flat", "Button_FreqNext", "Button_FreqPrev",
            "Button_GraphicDown_0", "Button_GraphicDown_1", "Button_GraphicDown_2",
            "Button_GraphicDown_3", "Button_GraphicDown_4", "Button_GraphicDown_5",
            "Button_GraphicDown_6", "Button_GraphicUp_0", "Button_GraphicUp_1",
            "Button_GraphicUp_2", "Button_GraphicUp_3", "Button_GraphicUp_4",
            "Button_GraphicUp_5", "Button_GraphicUp_6", "Button_Groove", "Button_Hall",
            "Button_Imprint", "Button_Jazz", "Button_LevelDown", "Button_LevelUp",
            "Button_Memory_1", "Button_Memory_2", "Button_Memory_3",
            "Button_Memory_4", "Button_Memory_5", "Button_Memory_6",
            "Button_Opera", "Button_Presence", "Button_Reverse", "Button_Sfc",
            "Button_Source", "Button_Stadium", "Button_Studio", "Button_Subwoofer",
            "Button_Surround", "Button_TrebleDown", "Button_TrebleUp", "Button_Vocal",
            "Button_VolumeDown", "Button_VolumeUp",
            "Fader_0", "Fader_1", "Fader_2", "Fader_3", "Fader_4", "Fader_5",
            "Fader_6", "Fader_7", "Fader_8",
            "Fader_L0", "Fader_L1", "Fader_L2", "Fader_L3", "Fader_L4", "Fader_L5", "Fader_L6",
            "Fader_R0", "Fader_R1", "Fader_R2", "Fader_R3", "Fader_R4", "Fader_R5", "Fader_R6",
            "Knob_Balance", "Knob_Bass", "Knob_Eq_0", "Knob_Eq_1", "Knob_Eq_2",
            "Knob_Eq_3", "Knob_Eq_4", "Knob_Fader", "Knob_Jog", "Knob_MasterTrim",
            "Knob_Sub", "Knob_Treble", "Knob_Volume",
        ];
        for name in names {
            assert!(
                classify_control_name(name).is_some(),
                "Wave 17A Cohort A control `{name}` failed classify_control_name"
            );
        }
    }

    #[test]
    fn wave17b_cohort_b_control_names_classify_cleanly() {
        const COHORT_B_CONTROLS: [&str; 112] = [
            "Button_Acoustic", "Button_Asl", "Button_Band", "Button_BandNext", "Button_BandPrev",
            "Button_BassDrive", "Button_Bbe", "Button_BeatSync", "Button_Chiclet_1", "Button_Chiclet_2",
            "Button_Chiclet_3", "Button_Chiclet_4", "Button_Chiclet_5", "Button_Chiclet_6", "Button_Club",
            "Button_Cue", "Button_Dbfb", "Button_Defeat", "Button_Disp", "Button_DpxFlat",
            "Button_DpxHold", "Button_DpxPeak", "Button_DpxPreset", "Button_Dso", "Button_Epicenter",
            "Button_Eq", "Button_FifthsGrid", "Button_Flat", "Button_Hall", "Button_Home",
            "Button_Jazz", "Button_LevelDown", "Button_LevelUp", "Button_Live", "Button_Mbp",
            "Button_Memory_1", "Button_Memory_2", "Button_Memory_3", "Button_Memory_4", "Button_Mode",
            "Button_Modern", "Button_MonoCheck", "Button_Peak", "Button_PhaseHold", "Button_Play",
            "Button_ProMode", "Button_RadarMode", "Button_RadarReset", "Button_RadarRta", "Button_Rock",
            "Button_Scale", "Button_ScopeHold", "Button_ScopeMode", "Button_Sfc", "Button_Sfeq",
            "Button_Source", "Button_SpecHold", "Button_SpecPalette", "Button_SpiralLock", "Button_SrsWow",
            "Button_Studio", "Button_Subwoofer", "Button_Surround", "Button_TrackNext", "Button_TrackPrev",
            "Button_TriadLock", "Button_Vocal", "Button_Voice", "Button_VolumeDown", "Button_VolumeUp",
            "Knob_Ampl", "Knob_Audio", "Knob_BrowseZoom", "Knob_Filter", "Knob_FloorThresh",
            "Knob_Freq", "Knob_FreqZoom", "Knob_HarmonicDecay", "Knob_Jog", "Knob_Joystick",
            "Knob_MasterTrim", "Knob_Pbt", "Knob_RadarScale", "Knob_ScopeGain", "Knob_ScopePersist",
            "Knob_Span", "Knob_SpiralGain", "Knob_SpiralLink", "Knob_SpiralTilt", "Knob_SplRange",
            "Knob_Sweep", "Knob_TonnetzSens", "Knob_Vfo", "Knob_Volume", "Knob_Wide",
            "Touch_Bbe", "Touch_Eq_0", "Touch_Eq_1", "Touch_Eq_2", "Touch_Eq_3",
            "Touch_Eq_4", "Touch_Eq_5", "Touch_Eq_6", "Touch_Eq_7", "Touch_Eq_8",
            "Touch_Eq_9", "Touch_Ieq", "Touch_Preset_1", "Touch_Preset_2", "Touch_Source",
            "Touch_VolDown", "Touch_VolUp",
        ];
        for name in COHORT_B_CONTROLS {
            assert!(
                classify_control_name(name).is_some(),
                "Wave 17B Cohort B control `{name}` failed classify_control_name"
            );
        }
    }

    #[test]
    fn wave18b_magnetic_detent_callout_and_spring_reset() {
        assert_eq!(apply_magnetic_center_detent(0.50, true), (0.5, true));
        assert_eq!(apply_magnetic_center_detent(0.525, true), (0.5, true));
        assert_eq!(apply_magnetic_center_detent(0.472, true), (0.5, true));
        let (low_v, low_latched) = apply_magnetic_center_detent(0.44, true);
        assert!(!low_latched && low_v < 0.5 && low_v > 0.45);
        let (hi_v, hi_latched) = apply_magnetic_center_detent(0.56, true);
        assert!(!hi_latched && hi_v > 0.5 && hi_v < 0.55);
        assert_eq!(apply_magnetic_center_detent(0.50, false), (0.5, false));
        assert_eq!(apply_magnetic_center_detent(f32::NAN, true), (0.0, false));

        let (lbl, val) = format_control_callout("Knob_IsoSplRef", ControlAction::ParametricEqBand(0), 2.0 / 3.0);
        assert_eq!(lbl, "SPL REF");
        assert_eq!(val, "80 PHON");

        let (olbl, oval) = format_control_callout("Knob_Se9Output", ControlAction::Volume, 0.5);
        assert_eq!(olbl, "OUTPUT");
        assert_eq!(oval, "+0.0 dB");

        let (_, near_zero) = format_control_callout("Knob_Balance", ControlAction::Balance, 0.499);
        assert!(!near_zero.contains("-0.0"), "unexpected negative zero: {near_zero}");

        let mut reset = ControlSpringReset::new(0, ControlAction::Balance, 0.92, 0.5);
        let mut done = false;
        let mut cur = 0.92;
        for _ in 0..90 {
            let (v, fin) = reset.step(1.0 / 60.0);
            cur = v;
            done = fin;
            if done {
                break;
            }
        }
        assert!(done && (cur - 0.5).abs() < 1.0e-5, "reset spring did not converge: cur={cur}, done={done}");
    }

    #[test]
    fn wave20_control_names_classify_cleanly() {
        let presets: [&[&str]; 4] = [
            &["Knob_Tension", "Knob_Field", "Knob_Backlight", "Switch_Mode"],
            &["Knob_Gain", "Knob_Decay", "Knob_PeakHold", "Knob_Range"],
            &["Knob_Phase", "Knob_LaserGain", "Knob_Damping", "Switch_Harmonic"],
            &["Knob_InputTrim", "Knob_FiberClad", "Knob_TubeBias", "Switch_Ballistics"],
        ];
        for names in presets {
            let mut seen = Vec::new();
            for &name in names {
                let action = classify_control_name(name)
                    .unwrap_or_else(|| panic!("Wave 20 control `{name}` failed classify_control_name"));
                assert!(
                    !seen.contains(&action),
                    "duplicate ControlAction {action:?} inside Wave 20 preset controls {names:?}"
                );
                seen.push(action);
                let (lbl, _val) = format_control_callout(name, action, 0.5);
                assert!(!lbl.is_empty(), "empty callout label for {name}");
            }
        }
    }

    #[test]
    fn moved_fader_updates_raycast_and_anchor_assembled_and_exploded() {
        let mut cam = TripodOrbitCamera::new(
            sonora_core::TripodPose {
                target: Vec3::ZERO,
                yaw_rad: 0.0,
                pitch_rad: 0.0,
                distance: 0.65,
                fov_y_rad: 36.0_f32.to_radians(),
                near: 0.02,
                far: 20.0,
            },
            sonora_core::SceneAabb::default(),
        );
        cam.snap_to_tripod();

        let make_ctrl = |cy: f32| InteractiveControl {
            name: "Fader_L0".into(),
            action: ControlAction::GraphicFader {
                channel: EqChannel::LeftOrMid,
                band: 0,
            },
            min: Vec3::new(-0.010, cy - 0.008, 0.000),
            max: Vec3::new(0.010, cy + 0.008, 0.012),
            tight_min: Vec3::new(-0.006, cy - 0.004, 0.004),
            tight_max: Vec3::new(0.006, cy + 0.004, 0.008),
            world_center: Vec3::new(0.0, cy, 0.006),
            hit_radius: 0.006,
            outward_normal_world: Vec3::Z,
            batch_index: 0,
            instance_index: 0,
            base_translation: Vec3::ZERO,
            normalized_value: 0.5,
            manual_engaged: true,
        };

        let rest = make_ctrl(0.0);
        let moved = make_ctrl(0.014); // +14 mm travel
        let tier2_off = Vec3::new(0.0, 0.0, 0.046);

        let a_rest = project_control_anchor_offset(&rest, &cam, 1920.0, 1080.0, Vec3::ZERO).unwrap();
        let a_moved = project_control_anchor_offset(&moved, &cam, 1920.0, 1080.0, Vec3::ZERO).unwrap();
        assert!(
            a_moved.1 < a_rest.1 - 12.0,
            "expected moved fader anchor Y to shift upward on screen: rest={a_rest:?}, moved={a_moved:?}"
        );
        assert!(ray_intersect_controls_offset(&[moved.clone()], (a_moved.0, a_moved.1), (1920.0, 1080.0), &cam, Vec3::ZERO).is_some());
        assert!(ray_intersect_controls_offset(&[moved.clone()], (a_rest.0, a_rest.1), (1920.0, 1080.0), &cam, Vec3::ZERO).is_none());

        let a_exp = project_control_anchor_offset(&moved, &cam, 1920.0, 1080.0, tier2_off).unwrap();
        assert!(ray_intersect_controls_offset(&[moved], (a_exp.0, a_exp.1), (1920.0, 1080.0), &cam, tier2_off).is_some());
    }

    #[test]
    fn wave21_control_names_classify_cleanly() {
        let presets: [&[&str]; 6] = [
            &["Knob_Pitch", "Knob_RailPulse", "Knob_Halo", "Switch_Chroma"],
            &["Knob_Gain", "Knob_Depth", "Knob_Bracket", "Knob_Mode"],
            &["Knob_Symmetry", "Knob_LaserGain", "Knob_Filament", "Switch_Gradient"],
            &["Knob_Cascade", "Knob_LaserFrame", "Knob_AmberCore", "Switch_Reticle"],
            &["Knob_BusGain", "Knob_TracePulse", "Knob_SolderGlint", "Switch_Ledger"],
            &["Knob_Translucency", "Knob_TraceShadow", "Knob_PeakGold", "Knob_AsicClock"],
        ];
        for names in presets {
            let mut seen = Vec::new();
            for &name in names {
                let action = classify_control_name(name)
                    .unwrap_or_else(|| panic!("Wave 21 control `{name}` failed classify_control_name"));
                assert!(
                    !seen.contains(&action),
                    "duplicate ControlAction {action:?} inside Wave 21 preset controls {names:?}"
                );
                seen.push(action);
                let (lbl, _val) = format_control_callout(name, action, 0.5);
                assert!(!lbl.is_empty(), "empty callout label for {name}");
            }
        }
    }

    #[test]
    fn wave22_control_names_classify_cleanly() {
        let presets: [&[&str]; 5] = [
            &["Knob_Drive", "Knob_Refraction", "Knob_CopperCove", "Knob_Dispersion"],
            &["Knob_Meniscus", "Knob_Vortex", "Knob_CausticThrow", "Knob_Kelvin"],
            &["Knob_MagmaTemp", "Knob_FissureDepth", "Knob_CrustRake", "Knob_EmberHold"],
            &["Knob_Backlight", "Knob_CrystalDepth", "Knob_RubyInclusion", "Knob_AgateMask"],
            &["Knob_Foxfire", "Knob_MossDew", "Knob_SporeCrest", "Knob_BarkDepth"],
        ];
        for names in presets {
            let mut seen = Vec::new();
            for &name in names {
                let action = classify_control_name(name)
                    .unwrap_or_else(|| panic!("Wave 22 control `{name}` failed classify_control_name"));
                assert!(
                    !seen.contains(&action),
                    "duplicate ControlAction {action:?} inside Wave 22 preset controls {names:?}"
                );
                seen.push(action);
                let (lbl, _val) = format_control_callout(name, action, 0.5);
                assert!(!lbl.is_empty(), "empty callout label for {name}");
            }
        }
    }
}
