pub mod decal;
pub mod sony_ta_e2000;

pub use decal::{create_decal_trilinear_sampler, DecalCpuMipChain, DecalTexture};

use sonora_core::SoundfieldVenue;

/// Returns `true` when `preset_id` has a bespoke photorealistic 2.5D faceplate pipeline.
/// All other presets remain on `BareSpectrum` by default until upgraded.
#[inline]
pub fn has_bespoke_faceplate_2d(preset_id: &str) -> bool {
    preset_id == "hw-ta-e2000"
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
}
