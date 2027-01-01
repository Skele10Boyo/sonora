pub mod alpine_cda_9887;
pub mod decal;
pub mod faceplate_kenwood_kdc;
pub mod faceplate_seq_333;
pub mod faceplate_sony_xrc900;
pub mod faceplate_ta_e9000;
pub mod klark_dn60;
pub mod materials;
pub mod pioneer_p99rs;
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
pub use silkscreen::{
    fit_aspect_snapped, pack_silk_key, shared_sans_bold, snap_rect_px, DeckSilkscreenBuffer,
    DeckSilkscreenCanvas, SilkAlign, SilkArrowDir,
};

use std::sync::Arc;

use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, PresetParamValue, PresentationMode, SoundfieldVenue,
};

use crate::displays::controller::{is_snapshot_silent, snapshot_has_iso31};
use crate::displays::DisplayController;

/// Live 4-zone horizontal display-to-bezel cavity radiosity probe.
/// Each zone stores `[r, g, b, intensity]` in linear space; `radiance_rgb = zone.rgb * zone.w`.
/// Strictly `[[0.0; 4]; 4]` whenever `AudioFrameSnapshot` is silent.
pub type CavityRadiance4 = [[f32; 4]; 4];

/// Computes deterministic 4-zone horizontal cavity bounce light directly from `AudioFrameSnapshot`
/// on the CPU (zero GPU stall) colored by each bespoke unit's active display emission palette.
pub fn compute_cavity_radiance_4zone(
    preset_id: &str,
    snap: &AudioFrameSnapshot,
    dimmer_gain: f32,
    accent_override: Option<[f32; 3]>,
) -> CavityRadiance4 {
    let gain = fin0(dimmer_gain).clamp(0.0, 1.25);
    let pcm_silent = snap
        .pcm_lr
        .iter()
        .all(|lr| fin0(lr[0]).abs() <= 5.0e-4 && fin0(lr[1]).abs() <= 5.0e-4);
    if gain <= 1.0e-5 || (is_snapshot_silent(snap) && pcm_silent) {
        return [[0.0; 4]; 4];
    }

    let mix3 = |a: [f32; 3], b: [f32; 3], t: f32| -> [f32; 3] {
        let u = t.clamp(0.0, 1.0);
        [
            a[0] + (b[0] - a[0]) * u,
            a[1] + (b[1] - a[1]) * u,
            a[2] + (b[2] - a[2]) * u,
        ]
    };

    // 4 horizontal spectral quarters across the display cutout (Left -> Right):
    // Zone 0: Sub-bass/Bass (iso31[0..=7]), Zone 1: Low-Mid (8..=15),
    // Zone 2: Presence (16..=22), Zone 3: Brilliance (23..=30).
    let has_iso = snapshot_has_iso31(snap);
    let mut e = [0.0_f32; 4];
    if preset_id == "hw-ta-n77" {
        let mut sq_l = 0.0_f32;
        let mut sq_r = 0.0_f32;
        let mut pk_l = 0.0_f32;
        let mut pk_r = 0.0_f32;
        for i in 0..512 {
            let l = fin0(snap.pcm_lr[i][0]).abs().max(fin0(snap.waveform_512_l[i]).abs());
            let r = fin0(snap.pcm_lr[i][1]).abs().max(fin0(snap.waveform_512_r[i]).abs());
            sq_l += l * l;
            sq_r += r * r;
            pk_l = pk_l.max(l);
            pk_r = pk_r.max(r);
        }
        let mut iso_sq_l = 0.0_f32;
        let mut iso_sq_r = 0.0_f32;
        for i in 0..31 {
            let bl = fin0(snap.iso31_l[i]).max(0.0);
            let br = fin0(snap.iso31_r[i]).max(0.0);
            iso_sq_l += bl * bl;
            iso_sq_r += br * br;
        }
        let rms_l = (sq_l / 512.0).sqrt().max((iso_sq_l / 31.0).sqrt());
        let rms_r = (sq_r / 512.0).sqrt().max((iso_sq_r / 31.0).sqrt());
        let lvl_l = (rms_l * 1.45).max(pk_l * 0.72).clamp(0.0, 1.0);
        let lvl_r = (rms_r * 1.45).max(pk_r * 0.72).clamp(0.0, 1.0);
        e = [lvl_l, lvl_l * 0.92, lvl_r * 0.92, lvl_r];
    } else if has_iso {
        const RANGES: [(usize, usize); 4] = [(0, 8), (8, 16), (16, 23), (23, 31)];
        for (zi, &(lo, hi)) in RANGES.iter().enumerate() {
            let mut sum_sq = 0.0_f32;
            let mut mx = 0.0_f32;
            for b in lo..hi {
                let v = fin0(snap.iso31_l[b])
                    .max(fin0(snap.iso31_r[b]))
                    .max(fin0(snap.iso31_mid[b]))
                    .max(0.0);
                sum_sq += v * v;
                mx = mx.max(v);
            }
            let rms = (sum_sq / (hi - lo) as f32).sqrt();
            e[zi] = (0.65 * rms + 0.35 * mx).clamp(0.0, 1.0);
        }
    } else {
        for zi in 0..4 {
            let lo = zi * 16;
            let hi = lo + 16;
            let mut sum_sq = 0.0_f32;
            let mut mx = 0.0_f32;
            for b in lo..hi {
                let v = fin0(snap.bands_64_l[b]).max(fin0(snap.bands_64_r[b])).max(0.0);
                sum_sq += v * v;
                mx = mx.max(v);
            }
            let rms = (sum_sq / 16.0).sqrt();
            e[zi] = (0.65 * rms + 0.35 * mx).clamp(0.0, 1.0);
        }
    }

    let mut out = [[0.0_f32; 4]; 4];
    for z in 0..4 {
        let energy = e[z];
        if energy <= 1.0e-5 {
            continue;
        }
        let intensity = (energy * gain).clamp(0.0, 1.0);
        let crest = ((energy - 0.68) / 0.32).clamp(0.0, 1.0);
        let rgb = match preset_id {
            "hw-ta-e2000" => {
                if z < 2 {
                    mix3([1.00, 0.46, 0.09], [0.95, 0.62, 0.24], crest * 0.45)
                } else {
                    mix3([0.16, 0.95, 0.80], [1.00, 0.32, 0.12], crest * 0.65)
                }
            }
            "hw-ta-n77" => mix3([1.00, 0.48, 0.11], [1.00, 0.14, 0.05], crest * 0.85),
            "hw-seq-333" => mix3([0.306, 0.949, 0.894], [1.000, 0.392, 0.220], 0.25 + 0.50 * crest),
            "hw-seq-711" => {
                if z == 0 || z == 3 {
                    mix3([0.16, 0.90, 0.98], [1.00, 0.34, 0.16], crest * 0.35)
                } else {
                    mix3([0.42, 0.68, 0.74], [1.00, 0.30, 0.14], crest * 0.55)
                }
            }
            "technics-sh8066-touch" => mix3([0.14, 0.95, 0.78], [1.00, 0.38, 0.12], crest * 0.70),
            "sansui-se9-servo" => mix3([0.12, 0.84, 1.00], [0.92, 0.56, 0.38], crest * 0.55),
            "klark-dn60-rt60" => [1.00, 0.11, 0.07],
            "car-pioneer-p99rs" => mix3([0.62, 0.84, 1.00], [0.92, 0.96, 1.00], crest * 0.45),
            "car-sony-xr-c900" => {
                let accent = accent_override.unwrap_or([1.00, 0.62, 0.17]);
                if z >= 2 {
                    mix3([0.30, 0.91, 1.00], accent, 0.50 + 0.35 * crest)
                } else {
                    mix3([0.30, 0.91, 1.00], accent, 0.25 + 0.30 * crest)
                }
            }
            "car-alpine-cda9887" => {
                let base = accent_override.unwrap_or([0.16, 0.78, 1.00]);
                if z == 3 {
                    mix3(base, [0.18, 0.92, 0.54], 0.42)
                } else {
                    base
                }
            }
            "car-kenwood-kdc" => {
                // Blend electric cyan (#38BDF8), emerald (#34D399), gold (#FBBF24), and crimson (#F43F5E)
                match z {
                    0 => mix3([0.22, 0.74, 0.97], [0.20, 0.83, 0.60], crest * 0.45),
                    1 => mix3([0.20, 0.83, 0.60], [0.98, 0.75, 0.14], crest * 0.55),
                    2 => mix3([0.98, 0.75, 0.14], [0.96, 0.25, 0.37], crest * 0.55),
                    _ => mix3([0.22, 0.74, 0.97], [0.96, 0.25, 0.37], 0.45 + 0.40 * crest),
                }
            }
            "hw-ta-e9000" => {
                if z < 2 {
                    mix3([1.00, 0.72, 0.30], [1.00, 0.91, 0.68], crest * 0.50)
                } else {
                    mix3([0.37, 0.97, 0.87], [1.00, 0.34, 0.22], crest * 0.55)
                }
            }
            _ => [0.22, 0.88, 0.84],
        };
        out[z] = [rgb[0], rgb[1], rgb[2], intensity];
    }
    out
}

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
        "hw-ta-e2000"
            | "hw-ta-n77"
            | "hw-ta-e9000"
            | "hw-seq-333"
            | "hw-seq-711"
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
        "hw-seq-711" => Some(Box::new(sony_seq_711::SonySeq711Faceplate::new_with_cache(
            device,
            queue,
            decal_cache,
            materials,
        ))),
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
    fn registry_covers_all_twelve_bespoke_units() {
        for id in [
            "hw-ta-e2000",
            "hw-ta-n77",
            "hw-ta-e9000",
            "hw-seq-333",
            "hw-seq-711",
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
        assert!(!is_registered_bespoke_faceplate("hw-str-d2020"));
    }

    #[test]
    fn cavity_radiance_is_strictly_zero_in_silence_and_spatially_tracks_bands() {
        let silent = AudioFrameSnapshot::default();
        let all_ids = [
            "hw-ta-e2000",
            "hw-ta-n77",
            "hw-ta-e9000",
            "hw-seq-333",
            "hw-seq-711",
            "technics-sh8066-touch",
            "sansui-se9-servo",
            "klark-dn60-rt60",
            "car-pioneer-p99rs",
            "car-sony-xr-c900",
            "car-alpine-cda9887",
            "car-kenwood-kdc",
        ];
        for id in all_ids {
            assert_eq!(
                compute_cavity_radiance_4zone(id, &silent, 1.0, None),
                [[0.0; 4]; 4],
                "{id} must emit exact zero cavity radiance in silence"
            );
        }

        let mut bass = AudioFrameSnapshot::default();
        for b in 0..6 {
            bass.iso31_l[b] = 0.85;
            bass.iso31_r[b] = 0.85;
        }
        let mut treble = AudioFrameSnapshot::default();
        for b in 25..31 {
            treble.iso31_l[b] = 0.85;
            treble.iso31_r[b] = 0.85;
        }

        for id in [
            "hw-ta-e2000",
            "hw-ta-e9000",
            "hw-seq-333",
            "hw-seq-711",
            "technics-sh8066-touch",
            "sansui-se9-servo",
            "klark-dn60-rt60",
            "car-pioneer-p99rs",
            "car-sony-xr-c900",
            "car-alpine-cda9887",
            "car-kenwood-kdc",
        ] {
            let rad_bass = compute_cavity_radiance_4zone(id, &bass, 1.0, None);
            assert!(
                rad_bass[0][3] > 0.35 && rad_bass[3][3] == 0.0 && rad_bass[0][3] > rad_bass[3][3] * 4.0,
                "{id} bass zone tracking failed: {rad_bass:?}"
            );
            let rad_treble = compute_cavity_radiance_4zone(id, &treble, 1.0, None);
            assert!(
                rad_treble[3][3] > 0.35
                    && rad_treble[0][3] == 0.0
                    && rad_treble[3][3] > rad_treble[0][3] * 4.0,
                "{id} treble zone tracking failed: {rad_treble:?}"
            );
        }

        // On TA-N77ES, left-only vs right-only stereo signal tracks left vs right wattmeter zones.
        let mut left_only = AudioFrameSnapshot::default();
        let mut right_only = AudioFrameSnapshot::default();
        for i in 0..512 {
            left_only.pcm_lr[i][0] = 0.72;
            right_only.pcm_lr[i][1] = 0.72;
        }
        let n77_l = compute_cavity_radiance_4zone("hw-ta-n77", &left_only, 1.0, None);
        let n77_r = compute_cavity_radiance_4zone("hw-ta-n77", &right_only, 1.0, None);
        assert!(n77_l[0][3] > 0.5 && n77_l[3][3] == 0.0, "n77 L failed: {n77_l:?}");
        assert!(n77_r[3][3] > 0.5 && n77_r[0][3] == 0.0, "n77 R failed: {n77_r:?}");
        assert_eq!(
            compute_cavity_radiance_4zone("hw-ta-n77", &left_only, 0.0, None),
            [[0.0; 4]; 4],
            "n77 lamp off must emit zero cavity radiance"
        );
    }
}
