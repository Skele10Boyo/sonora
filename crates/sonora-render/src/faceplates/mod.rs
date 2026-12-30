pub mod alpine_cda_9887;
pub mod decal;
pub mod klark_dn60;
pub mod pioneer_p99rs;
pub mod sansui_se_9;
pub mod sony_seq_711;
pub mod sony_ta_e2000;
pub mod sony_ta_n77es;
pub mod technics_sh_8066;

pub use decal::{
    create_decal_trilinear_sampler, DecalCpuMipChain, DecalTexture, SonySharedBrandDecals,
};

use sonora_core::SoundfieldVenue;

/// Returns `true` when `preset_id` has a bespoke photorealistic 2.5D faceplate pipeline.
/// All other presets remain on `BareSpectrum` by default until upgraded.
#[inline]
pub fn has_bespoke_faceplate_2d(preset_id: &str) -> bool {
    matches!(
        preset_id,
        "hw-ta-e2000"
            | "hw-ta-n77"
            | "hw-seq-711"
            | "technics-sh8066-touch"
            | "sansui-se9-servo"
            | "klark-dn60-rt60"
            | "car-pioneer-p99rs"
            | "car-alpine-cda9887"
    )
}

/// Interactive button commands emitted by both generic and bespoke 2.5D hardware faceplates.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FaceplateButtonCommand {
    SwitchBareSpectrum,
    ToggleDbfb,
    ToggleBypass,
    ResetParams,
    SelectVenue(SoundfieldVenue),
    SelectSource(u8),
    ToggleAirHx,
    CycleVfdDimmer,
    FlatSourceDirect,
    N77PowerStatus,
    ToggleN77MeterLamp,
    CycleN77LampDim,
    ToggleN77RangeX01,
    ToggleN77PeakHold,
    Seq711PowerStatus,
    ToggleSeq711EqOn,
    SelectSeq711Line,
    ToggleSeq711Tape,
    CycleSeq711Dimmer,
    Seq711CursorGainUp,
    Seq711CursorGainDown,
    Seq711CursorBandPrev,
    Seq711CursorBandNext,
    SelectSeq711Memory(u8),
    ToggleSeq711Character,
    FlatSeq711Curve,
    CycleSeq711Display,
    Sh8066PowerStatus,
    SelectSh8066Channel(u8),
    SelectSh8066SpectrumMode,
    SelectSh8066EqLevelMode,
    ToggleSh8066EqOn,
    ToggleSh8066Lock,
    SelectSh8066Memory(u8),
    FlatSh8066Curve,
    Se9PowerStatus,
    SelectSe9Memory(u8),
    FlatSe9Curve,
    ToggleSe9DisplayLeft,
    ToggleSe9DisplayRight,
    SetSe9EqOn(bool),
    SelectSe9Monitor(u8),
    Dn60PowerStatus,
    ToggleDn60InputMic,
    ToggleDn60AWeight,
    ToggleDn60Resln,
    CycleDn60Resp,
    ToggleDn60DetectorPeak,
    ToggleDn60MaxHold,
    ClearDn60Peaks,
    SelectDn60Memory(u8),
    ToggleDn60Store,
    CycleDn60Intensity,
    CycleP99RsSource,
    CycleP99RsDispMode,
    CycleP99RsDimmer,
    ToggleP99RsXover,
    ToggleP99RsAutoTa,
    PressP99RsBandEsc,
    PressP99RsEject,
    CycleCda9887Source,
    PressCda9887Band,
    ToggleCda9887Imprint,
    CycleCda9887Illum,
    SelectCda9887Preset(u8),
    CycleCda9887View,
    ToggleCda9887Mx,
    CycleCda9887Dimmer,
    PressCda9887Eject,
}
