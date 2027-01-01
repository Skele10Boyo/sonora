pub mod alpine_cda_9887;
pub mod decal;
pub mod faceplate_kenwood_kdc;
pub mod faceplate_mhc_99es;
pub mod faceplate_pcb_enig;
pub mod faceplate_pcb_kapton;
pub mod faceplate_seq_333;
pub mod faceplate_seq_411;
pub mod faceplate_sony_rolly;
pub mod faceplate_sony_xrc900;
pub mod faceplate_str_av850;
pub mod faceplate_str_d1011s;
pub mod faceplate_str_d2020;
pub mod faceplate_ta_e1000;
pub mod faceplate_ta_e9000;
pub mod faceplate_technics_ge90;
pub mod faceplate_up897;
pub mod klark_dn60;
pub mod materials;
pub mod pioneer_p99rs;
pub mod radiosity;
pub mod sansui_se_9;
pub mod silkscreen;
pub mod sony_seq_711;
pub mod sony_ta_e2000;
pub mod sony_ta_n77es;
pub mod technics_sh_8066;

pub use decal::{
    create_decal_trilinear_sampler, BrandDecalCache, DecalCpuMipChain, DecalTexture,
    SonySharedBrandDecals,
};
pub use materials::{
    create_material_periodic_sampler, OpticalMaterialCpuMipChain, OpticalMaterialPack,
    OpticalMaterialTexture,
};
pub use radiosity::{compute_cavity_radiance_4zone, CavityRadiance4};
pub use silkscreen::{
    fit_aspect_snapped, pack_silk_key, shared_sans_bold, snap_rect_px, DeckSilkscreenBuffer,
    DeckSilkscreenCanvas, SilkAlign, SilkArrowDir,
};

use std::sync::Arc;

use sonora_core::{AudioFrameSnapshot, DspChainState, PresetParamValue, PresentationMode, SoundfieldVenue};

use crate::displays::DisplayController;

/// Returns `true` when `preset_id` has a registered bespoke photorealistic 2.5D faceplate.
#[inline]
pub fn has_bespoke_faceplate_2d(preset_id: &str) -> bool {
    is_registered_bespoke_faceplate(preset_id)
}

/// Returns `true` when `create_bespoke_faceplate` constructs a bespoke faceplate for `preset_id`.
#[inline]
pub fn is_registered_bespoke_faceplate(preset_id: &str) -> bool {
    matches!(
        preset_id,
        "sony-up897-thermal"
            | "sony-rolly-kinetic"
            | "pcb-enig-bus-rta"
            | "pcb-kapton-flex-asic"
            | "hw-sony-str-d1011s"
            | "hw-sony-mhc-99es"
            | "hw-str-av850"
            | "hw-str-d2020"
            | "hw-ta-e1000"
            | "hw-ta-e2000"
            | "hw-ta-n77"
            | "hw-ta-e9000"
            | "hw-seq-333"
            | "hw-seq-411"
            | "hw-seq-711"
            | "technics-vfd"
            | "technics-sh8066-touch"
            | "sansui-se9-servo"
            | "klark-dn60-rt60"
            | "car-pioneer-p99rs"
            | "car-sony-xr-c900"
            | "car-alpine-cda9887"
            | "car-kenwood-kdc"
    )
}

/// Instantiates the polymorphic bespoke faceplate for `preset_id`, lazily pulling brand decals
/// through `decal_cache` and binding shared seamless optical material tiles from `materials`.
pub fn create_bespoke_faceplate(
    preset_id: &str,
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    decal_cache: &mut BrandDecalCache,
    materials: &Arc<OpticalMaterialPack>,
) -> Option<Box<dyn BespokeFaceplate>> {
    match preset_id {
        "pcb-kapton-flex-asic" => Some(Box::new(
            faceplate_pcb_kapton::PcbKaptonFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "pcb-enig-bus-rta" => Some(Box::new(
            faceplate_pcb_enig::PcbEnigFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "sony-up897-thermal" => Some(Box::new(
            faceplate_up897::SonyUp897Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "sony-rolly-kinetic" => Some(Box::new(
            faceplate_sony_rolly::SonyRollyFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-sony-mhc-99es" => Some(Box::new(
            faceplate_mhc_99es::SonyMhc99EsFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-sony-str-d1011s" => Some(Box::new(
            faceplate_str_d1011s::SonyStrD1011SFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-str-av850" => Some(Box::new(
            faceplate_str_av850::SonyStrAv850Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-str-d2020" => Some(Box::new(
            faceplate_str_d2020::SonyStrD2020Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-ta-e1000" => Some(Box::new(
            faceplate_ta_e1000::SonyTaE1000Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-ta-e2000" => Some(Box::new(sony_ta_e2000::SonyTaE2000Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "hw-ta-n77" => Some(Box::new(sony_ta_n77es::SonyTaN77EsFaceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "hw-ta-e9000" => Some(Box::new(
            faceplate_ta_e9000::SonyTaE9000Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "hw-seq-333" => Some(Box::new(faceplate_seq_333::SonySeq333Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "hw-seq-411" => Some(Box::new(faceplate_seq_411::SonySeq411Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "hw-seq-711" => Some(Box::new(sony_seq_711::SonySeq711Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "technics-vfd" => Some(Box::new(
            faceplate_technics_ge90::TechnicsGe90Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "technics-sh8066-touch" => Some(Box::new(
            technics_sh_8066::TechnicsSh8066Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "sansui-se9-servo" => Some(Box::new(sansui_se_9::SansuiSe9Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "klark-dn60-rt60" => Some(Box::new(klark_dn60::KlarkDn60Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
        "car-pioneer-p99rs" => Some(Box::new(
            pioneer_p99rs::PioneerP99RsFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-sony-xr-c900" => Some(Box::new(
            faceplate_sony_xrc900::SonyXrC900Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-alpine-cda9887" => Some(Box::new(
            alpine_cda_9887::AlpineCda9887Faceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        "car-kenwood-kdc" => Some(Box::new(
            faceplate_kenwood_kdc::KenwoodKdcFaceplate::new_with_cache(
                device,
                queue,
                decal_cache,
                materials,
            ),
        )),
        _ => None,
    }
}

/// Geometry and host-state snapshot supplied to pointer hit-testing and drag handlers.
#[derive(Clone, Copy)]
pub struct FaceplateHitCtx {
    pub vp_w: u32,
    pub vp_h: u32,
    pub top_inset_px: f32,
    pub mode: PresentationMode,
    pub custom_param_norms: [f32; 3],
    pub input_gain_norm: f32,
    pub dn60_live_levels: Option<[f32; 31]>,
}

/// Per-frame context passed to `BespokeFaceplate::sync_and_prepare`.
pub struct FaceplatePrepareCtx<'a> {
    pub device: &'a wgpu::Device,
    pub queue: &'a wgpu::Queue,
    pub vp_w: u32,
    pub vp_h: u32,
    pub top_inset_px: f32,
    pub mode: PresentationMode,
    pub dt_sec: f32,
    pub snap: &'a AudioFrameSnapshot,
    pub cavity_radiance: CavityRadiance4,
    pub input_gain_norm: f32,
    pub controller: Option<&'a mut (dyn DisplayController + 'static)>,
}

/// Per-frame context passed to `BespokeFaceplate::draw`.
pub struct FaceplateDrawCtx<'a> {
    pub device: &'a wgpu::Device,
    pub queue: &'a wgpu::Queue,
    pub vp_w: u32,
    pub vp_h: u32,
    pub top_inset_px: f32,
    pub mode: PresentationMode,
    pub dsp: &'a DspChainState,
    pub snap: &'a AudioFrameSnapshot,
    pub custom_param_norms: [f32; 3],
    pub input_gain_norm: f32,
    pub audio_energy: f32,
    pub vfd_bounce_energy: f32,
    pub cavity_radiance: CavityRadiance4,
}

/// Declarative host-level side effects emitted when interacting with a bespoke 2.5D faceplate.
#[derive(Clone, Debug, PartialEq)]
pub enum FaceplateHostEffect {
    ToggleBareSpectrum,
    ToggleDbfb,
    ToggleBypass,
    ResetParams,
    FlatSourceDirect,
    SelectVenue(SoundfieldVenue),
    SetAirHxEq(bool),
    SetCustomParam { index: usize, norm: f32 },
    SetInputGainNorm(f32),
    ResetCustomParam(usize),
    ResetInputGain,
    SyncChoiceParam {
        param_id: &'static str,
        choice_idx: usize,
    },
    StatusFlash {
        message: String,
        duration_sec: f32,
    },
    SaveConfig,
}

/// Result returned by `BespokeFaceplate::on_pointer_down` and `on_pointer_drag`.
#[derive(Clone, Debug, Default)]
pub struct FaceplateInputOutcome {
    pub consumed: bool,
    pub effects: Vec<FaceplateHostEffect>,
}

impl FaceplateInputOutcome {
    pub fn consumed() -> Self {
        Self {
            consumed: true,
            effects: Vec::new(),
        }
    }

    pub fn with_flash(message: impl Into<String>, duration_sec: f32) -> Self {
        Self {
            consumed: true,
            effects: vec![FaceplateHostEffect::StatusFlash {
                message: message.into(),
                duration_sec,
            }],
        }
    }
}

/// Unified polymorphic interface implemented by every bespoke photorealistic 2.5D hardware unit.
pub trait BespokeFaceplate: Send {
    fn preset_id(&self) -> &'static str;

    /// Exact integer-snapped deck silhouette rectangle `[x, y, w, h]`.
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode)
        -> [f32; 4];

    /// Exact integer-snapped physical pixel rect `[x, y, w, h]` for the unit's live display cutout.
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4];

    /// Native pixel target resolution for the unit's live display compute pass.
    fn display_target_size(
        &self,
        vp_w: u32,
        vp_h: u32,
        top_inset_px: f32,
        mode: PresentationMode,
    ) -> (u32, u32);

    /// Current `1:1` silkscreen texture dimensions `(w, h)`.
    fn silk_dimensions(&self) -> (u32, u32);

    /// Exact dynamic `R8Unorm` silkscreen VRAM residency in bytes (`0` when released to `1x1`).
    fn silk_vram_bytes(&self) -> u64 {
        let (w, h) = self.silk_dimensions();
        if w <= 1 && h <= 1 {
            0
        } else {
            (w as u64) * (h as u64)
        }
    }

    /// Steps internal panel physics (e.g., motorized servos), syncs panel state to the active
    /// `DisplayController`, and ensures the `1:1` `DeckSilkscreenBuffer` matches viewport size.
    /// Returns exact signed VRAM byte delta.
    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64;

    /// Releases dynamic silkscreen/auxiliary GPU buffers, returning exact signed VRAM byte delta.
    fn release_residency(&mut self, device: &wgpu::Device) -> i64;

    /// Applies live `Tune ▾` parameter descriptor updates.
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]);

    /// Optional legacy Wave 01 VFD coupling `(source_code, air_hx_enabled)` for `hw-ta-e2000`.
    fn legacy_wave01_vfd_state(&self) -> Option<(f32, bool)> {
        None
    }

    /// Optional live display dimmer/lamp gain and accent RGB override for 4-zone cavity radiosity.
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        (1.0, None)
    }

    /// Optional debug/audit configuration hook (e.g. `range_x01`, `select_memory`, `eq_on`).
    fn configure_audit_param(&mut self, _key: &str, _value: f32) {}

    /// Updates internal hover highlight state and returns `true` when hovering an interactive control.
    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool;

    /// Clears all internal hover highlights.
    fn clear_hover(&mut self);

    /// Returns `true` when an interactive knob/fader/touch drag is currently captured.
    fn is_dragging(&self) -> bool;

    /// Handles left-button pointer down on the faceplate.
    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx)
        -> FaceplateInputOutcome;

    /// Handles pointer motion while `is_dragging()` is `true`.
    fn on_pointer_drag(
        &mut self,
        x_px: f32,
        y_px: f32,
        dx: f32,
        dy: f32,
        ctx: &FaceplateHitCtx,
    ) -> FaceplateInputOutcome;

    /// Releases any active knob, fader, or touch-matrix drag capture.
    fn on_pointer_up(&mut self);

    /// Renders the bespoke hardware chassis + composited `display_view` into `target_view`.
    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        ctx: &FaceplateDrawCtx<'_>,
    );
}

/// Helper to check whether a knob click at `knob_idx` is a `< 300ms` double-click.
#[inline]
pub(crate) fn track_knob_click(
    slot: &mut Option<(std::time::Instant, usize)>,
    knob_idx: usize,
) -> bool {
    let now = std::time::Instant::now();
    let is_double = slot
        .is_some_and(|(prev, pk)| pk == knob_idx && now.duration_since(prev).as_millis() < 300);
    *slot = Some((now, knob_idx));
    is_double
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
    Seq333PowerStatus,
    CycleSeq333Routing,
    SelectSeq333Input(u8),
    ToggleSeq333MicCal,
    ToggleSeq333Character,
    CycleSeq333Display,
    CycleSeq333Dimmer,
    CycleSeq333EqMode,
    Seq333CursorLevelUp,
    Seq333CursorLevelDown,
    Seq333CursorBandPrev,
    Seq333CursorBandNext,
    SelectSeq333Memory(u8),
    FlatSeq333Curve,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_covers_all_twenty_three_bespoke_units() {
        for id in [
            "sony-up897-thermal",
            "sony-rolly-kinetic",
            "pcb-enig-bus-rta",
            "pcb-kapton-flex-asic",
            "hw-sony-mhc-99es",
            "hw-sony-str-d1011s",
            "hw-str-av850",
            "hw-str-d2020",
            "hw-ta-e1000",
            "hw-ta-e2000",
            "hw-ta-n77",
            "hw-ta-e9000",
            "hw-seq-333",
            "hw-seq-411",
            "hw-seq-711",
            "technics-vfd",
            "technics-sh8066-touch",
            "sansui-se9-servo",
            "klark-dn60-rt60",
            "car-pioneer-p99rs",
            "car-sony-xr-c900",
            "car-alpine-cda9887",
            "car-kenwood-kdc",
        ] {
            assert!(is_registered_bespoke_faceplate(id), "missing {id}");
            assert!(has_bespoke_faceplate_2d(id), "missing legacy alias {id}");
        }
    }
}
