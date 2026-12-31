use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{PresetParamValue, PresentationMode};

use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::materials::OpticalMaterialPack;
use crate::faceplates::{
    track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateButtonCommand, FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect,
    FaceplateInputOutcome, FaceplatePrepareCtx,
};

/// Exact Single-DIN Alpine CDA-9887 orthographic reference proportions (`3.35 : 1`).
pub const CDA9887_DECK_REF_W: f32 = 944.0;
pub const CDA9887_DECK_REF_H: f32 = 282.0;

// Native pixel aspect ratios of the 2 Nano-Banana decals loaded by Alpine CDA-9887.
pub const ALPINE_BADGE_AR: f32 = 795.0 / 142.0;
pub const CDA9887_SILK_AR: f32 = 847.0 / 147.0;

/// Official 24-band BioLite RTA center frequencies (Hz) spanning `20 Hz .. 20 kHz`.
pub const CDA9887_BIOLITE_24_FREQS_HZ: [f32; 24] = [
    20.0, 25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 140.0, 200.0, 280.0, 400.0, 560.0, 800.0,
    1120.0, 1600.0, 2240.0, 3150.0, 4500.0, 6300.0, 9000.0, 12_500.0, 16_000.0, 20_000.0,
];

/// 11 non-overlapping ISO frequency graticule anchors aligned under the 24-band BioLite RTA.
pub const CDA9887_ISO_ANCHORS: [(usize, &str); 11] = [
    (1, "25"),
    (4, "50"),
    (7, "100"),
    (9, "200"),
    (11, "400"),
    (13, "800"),
    (15, "1.6k"),
    (17, "3.2k"),
    (19, "6.3k"),
    (21, "12.5k"),
    (23, "20k"),
];

/// 5-Band Parametric Imprint MultEQ center frequencies (Hz).
pub const CDA9887_PEQ_5_FREQS_HZ: [f32; 5] = [63.0, 200.0, 800.0, 3200.0, 12_500.0];

/// 6 visual Imprint MultEQ parametric curves (`(gain_db, Q)` per band, `-6..+6 dB`, `Q in {1.0, 1.5, 3.0}`).
/// Audio playback remains strictly `SOURCE DIRECT (DRY)`; `6 / FLAT` zeroes the visual curve.
pub const CDA9887_PEQ_PRESETS: [[(f32, f32); 5]; 6] = [
    // 1 / M.I.X. (Imprint Reference Contour)
    [(2.8, 1.0), (1.0, 1.5), (-0.8, 1.5), (1.8, 1.5), (2.4, 1.0)],
    // 2 / RPT (Vocal Clarity)
    [(-1.2, 1.5), (0.6, 1.5), (3.4, 1.5), (2.6, 1.0), (0.5, 1.5)],
    // 3 / T.CORR (Cabin Bass Tight)
    [(4.2, 1.5), (-2.0, 3.0), (0.8, 1.5), (1.6, 1.5), (2.2, 1.0)],
    // 4 / X-OVER (Stage Warmth)
    [(3.5, 1.0), (2.0, 1.5), (-1.5, 1.5), (-0.6, 1.5), (1.5, 1.0)],
    // 5 / EQ (Dynamic V-Curve)
    [(4.8, 1.0), (1.2, 1.5), (-2.8, 1.5), (2.4, 1.5), (4.5, 1.0)],
    // 6 / FLAT (Zeroed Reference)
    [(0.0, 1.0), (0.0, 1.0), (0.0, 1.0), (0.0, 1.0), (0.0, 1.0)],
];

pub const CDA9887_PRESET_NAMES: [&str; 6] = [
    "M.I.X.", "RPT", "T.CORR", "X-OVER", "EQ", "FLAT",
];

#[inline]
pub(crate) fn safe_clamp_f32(v: f32, lo: f32, hi: f32) -> f32 {
    v.clamp(lo, hi.max(lo))
}

#[inline]
pub(crate) fn safe_clamp_u32(v: u32, lo: u32, hi: u32) -> u32 {
    v.clamp(lo, hi.max(lo))
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Cda9887ViewMode {
    #[default]
    Rta24CabinWavefront = 0,
    ImprintMultEq5Band = 1,
    PreOut6ChMeters = 2,
}

impl Cda9887ViewMode {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::ImprintMultEq5Band,
            2 => Self::PreOut6ChMeters,
            _ => Self::Rta24CabinWavefront,
        }
    }

    pub const fn next(self) -> Self {
        match self {
            Self::Rta24CabinWavefront => Self::ImprintMultEq5Band,
            Self::ImprintMultEq5Band => Self::PreOut6ChMeters,
            Self::PreOut6ChMeters => Self::Rta24CabinWavefront,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::Rta24CabinWavefront => "24-BAND RTA + CABIN",
            Self::ImprintMultEq5Band => "IMPRINT 5-BAND PEQ",
            Self::PreOut6ChMeters => "6-CH 4V PREOUT METERS",
        }
    }
}

/// Official 4-color Alpine CDA-9887 illumination palettes.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Cda9887IllumPalette {
    CobaltBlue = 0,
    #[default]
    EmeraldBlue = 1,
    CrimsonBlue = 2,
    AmberRed = 3,
}

impl Cda9887IllumPalette {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn from_u8(v: u8) -> Self {
        match v {
            0 => Self::CobaltBlue,
            2 => Self::CrimsonBlue,
            3 => Self::AmberRed,
            _ => Self::EmeraldBlue,
        }
    }

    pub const fn next(self) -> Self {
        match self {
            Self::CobaltBlue => Self::EmeraldBlue,
            Self::EmeraldBlue => Self::CrimsonBlue,
            Self::CrimsonBlue => Self::AmberRed,
            Self::AmberRed => Self::CobaltBlue,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::CobaltBlue => "COBALT BLUE",
            Self::EmeraldBlue => "EMERALD + BLUE",
            Self::CrimsonBlue => "CRIMSON + BLUE",
            Self::AmberRed => "AMBER + RED",
        }
    }

    /// Primary linear RGB for the `2x2` frosted chicklet quad & rotary encoder collar ring.
    pub const fn primary_linear_rgb(self) -> [f32; 3] {
        match self {
            Self::CobaltBlue => [0.06, 0.42, 1.00],  // #1E88FF
            Self::EmeraldBlue => [0.05, 0.96, 0.28], // #18E67A
            Self::CrimsonBlue => [1.00, 0.05, 0.08], // #FF2E40
            Self::AmberRed => [1.00, 0.34, 0.03],    // #FF8C1A
        }
    }

    /// Secondary linear RGB for lower `1..6` preset keys & right vertical transport strip.
    pub const fn secondary_linear_rgb(self) -> [f32; 3] {
        match self {
            Self::CobaltBlue => [0.06, 0.42, 1.00],  // #1E88FF
            Self::EmeraldBlue => [0.06, 0.42, 1.00], // #1E88FF
            Self::CrimsonBlue => [0.06, 0.42, 1.00], // #1E88FF
            Self::AmberRed => [1.00, 0.05, 0.08],    // #FF2E40
        }
    }

    /// BioLite Polymer-OLED crest/wavefront/status accent linear RGB.
    pub const fn biolite_accent_rgb(self) -> [f32; 3] {
        match self {
            Self::CobaltBlue => [0.10, 0.48, 1.00],  // #2B95FF
            Self::EmeraldBlue => [0.06, 0.98, 0.30], // #20E882
            Self::CrimsonBlue => [1.00, 0.07, 0.11], // #FF3648
            Self::AmberRed => [1.00, 0.38, 0.05],    // #FF9424
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Cda9887DimmerStep {
    #[default]
    Full = 0,
    Mid = 1,
    Night = 2,
}

impl Cda9887DimmerStep {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn next(self) -> Self {
        match self {
            Self::Full => Self::Mid,
            Self::Mid => Self::Night,
            Self::Night => Self::Full,
        }
    }

    pub const fn biolite_gain(self) -> f32 {
        match self {
            Self::Full => 1.00,
            Self::Mid => 0.74,
            Self::Night => 0.50,
        }
    }

    pub const fn halo_gain(self) -> f32 {
        match self {
            Self::Full => 1.00,
            Self::Mid => 0.66,
            Self::Night => 0.38,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::Full => "FULL",
            Self::Mid => "MID",
            Self::Night => "NIGHT",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Cda9887SourceKind {
    #[default]
    CdImprint = 0,
    AiNetIpod = 1,
    UsbPcm = 2,
    AuxIn = 3,
}

impl Cda9887SourceKind {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::AiNetIpod,
            2 => Self::UsbPcm,
            3 => Self::AuxIn,
            _ => Self::CdImprint,
        }
    }

    pub const fn next(self) -> Self {
        match self {
            Self::CdImprint => Self::AiNetIpod,
            Self::AiNetIpod => Self::UsbPcm,
            Self::UsbPcm => Self::AuxIn,
            Self::AuxIn => Self::CdImprint,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::CdImprint => "CD / IMPRINT",
            Self::AiNetIpod => "Ai-NET / iPod",
            Self::UsbPcm => "USB / PCM",
            Self::AuxIn => "AUX DIRECT",
        }
    }

    pub const fn biolite_header(self) -> &'static str {
        match self {
            Self::CdImprint => "IMPRINT MultEQ \u{00b7} 24-BIT BURR-BROWN",
            Self::AiNetIpod => "Ai-NET DIGITAL \u{00b7} 24-BIT BURR-BROWN",
            Self::UsbPcm => "USB 24-BIT DAC \u{00b7} IMPRINT MultEQ",
            Self::AuxIn => "AUX DIRECT IN \u{00b7} 24-BIT BURR-BROWN",
        }
    }
}

/// Interactive panel-local state for `car-alpine-cda9887` (`Alpine CDA-9887 BioLite`).
/// Audio playback stays strictly `SOURCE DIRECT (DRY)` across every control action.
#[derive(Clone, Copy, Debug)]
pub struct AlpineCda9887State {
    pub view_mode: Cda9887ViewMode,
    pub illum: Cda9887IllumPalette,
    pub dimmer: Cda9887DimmerStep,
    pub source: Cda9887SourceKind,
    pub imprint_on: bool,
    pub mx_pro_on: bool,
    /// `0..=5` recalling `CDA9887_PEQ_PRESETS`; `5` (`6 / FLAT`) zeroes the visual PEQ curve.
    pub preset_idx: u8,
    /// Normalized `[0..1]` mapping `VOL 00..35`; default `24.0 / 35.0` = `VOL 24`.
    pub vol_norm: f32,
    pub last_tune_view: usize,
    pub last_tune_illum: usize,
}

impl Default for AlpineCda9887State {
    fn default() -> Self {
        Self {
            view_mode: Cda9887ViewMode::Rta24CabinWavefront,
            illum: Cda9887IllumPalette::EmeraldBlue,
            dimmer: Cda9887DimmerStep::Full,
            source: Cda9887SourceKind::CdImprint,
            imprint_on: true,
            mx_pro_on: true,
            preset_idx: 0,
            vol_norm: 24.0 / 35.0,
            last_tune_view: 0,
            last_tune_illum: 1,
        }
    }
}

impl AlpineCda9887State {
    pub fn vol_step(&self) -> u8 {
        safe_clamp_f32(self.vol_norm, 0.0, 1.0).mul_add(35.0, 0.0).round() as u8
    }

    pub fn set_vol_norm(&mut self, norm: f32) {
        self.vol_norm = if norm.is_finite() {
            safe_clamp_f32(norm, 0.0, 1.0)
        } else {
            24.0 / 35.0
        };
    }

    pub fn format_vol_readout(&self) -> String {
        format!("VOL {:02}", self.vol_step())
    }

    pub fn cycle_view(&mut self) -> Cda9887ViewMode {
        self.view_mode = self.view_mode.next();
        self.last_tune_view = self.view_mode.as_u8() as usize;
        self.view_mode
    }

    pub fn cycle_illum(&mut self) -> Cda9887IllumPalette {
        self.illum = self.illum.next();
        self.last_tune_illum = self.illum.as_u8() as usize;
        self.illum
    }

    pub fn cycle_dimmer(&mut self) -> Cda9887DimmerStep {
        self.dimmer = self.dimmer.next();
        self.dimmer
    }

    pub fn cycle_source(&mut self) -> Cda9887SourceKind {
        self.source = self.source.next();
        self.source
    }

    pub fn toggle_imprint(&mut self) -> bool {
        self.imprint_on = !self.imprint_on;
        self.imprint_on
    }

    pub fn toggle_mx_pro(&mut self) -> bool {
        self.mx_pro_on = !self.mx_pro_on;
        self.mx_pro_on
    }

    pub fn press_band(&mut self) {
        self.view_mode = Cda9887ViewMode::Rta24CabinWavefront;
        self.last_tune_view = 0;
    }

    pub fn select_preset(&mut self, idx: u8) -> u8 {
        self.preset_idx = idx.min(5);
        if self.preset_idx == 5 {
            self.imprint_on = true;
        }
        self.preset_idx
    }

    pub fn active_peq_curve(&self) -> [(f32, f32); 5] {
        CDA9887_PEQ_PRESETS[self.preset_idx.min(5) as usize]
    }

    /// Syncs `Tune ▾` popover choices (`cda9887_view`, `cda9887_illum`) only when their
    /// index actually changes, preserving manual front-panel button presses.
    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("cda9887_view", PresetParamValue::Choice(i)) => {
                    let idx = i.min(2);
                    if idx != self.last_tune_view {
                        self.last_tune_view = idx;
                        self.view_mode = Cda9887ViewMode::from_u8(idx as u8);
                    }
                }
                ("cda9887_illum", PresetParamValue::Choice(i)) => {
                    let idx = i.min(3);
                    if idx != self.last_tune_illum {
                        self.last_tune_illum = idx;
                        self.illum = Cda9887IllumPalette::from_u8(idx as u8);
                    }
                }
                _ => {}
            }
        }
    }
}

/// Complete integer-snapped Single-DIN (`944 : 282 ~ 3.35 : 1`) orthographic layout for `car-alpine-cda9887`.
#[derive(Clone, Copy, Debug)]
pub struct AlpineCda9887Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub alpine_badge_rect: [f32; 4],
    pub disc_slot_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub left_pod_rect: [f32; 4],
    pub chicklet_well_rect: [f32; 4],
    pub biolite_bezel_rect: [f32; 4],
    pub biolite_rect: [f32; 4],
    /// Single pop-out satin-silver rotary encoder `[cx, cy, r, vol_norm]`.
    pub knobs: [[f32; 4]; 1],
    /// 14 interactive rects `[x0, y0, x1, y1]`:
    /// - `0..3`: `2x2` frosted chicklet quad (`SOURCE`, `BAND`, `IMPRINT`, `ILLUM`)
    /// - `4..9`: lower preset row (`1 M.I.X.`, `2 RPT`, `3 T.CORR`, `4 X-OVER`, `5 EQ`, `6 FLAT`)
    /// - `10..13`: right vertical strip (`VIEW`, `MX`, `DIMMER`, `EJECT`)
    pub buttons: [[f32; 4]; 14],
}

impl AlpineCda9887Layout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = safe_clamp_u32(vp_w, 320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = safe_clamp_u32(vp_h, 200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = safe_clamp_f32(top_inset_px, 0.0, h * 0.25).round();
        let avail_h = (h - inset).max(160.0);

        if mode == PresentationMode::BareSpectrum {
            return Self {
                vp_w: w,
                vp_h: h,
                top_inset_px: 0.0,
                is_faceplate_2d: false,
                scale: 1.0,
                unit_s: 1.0,
                deck_rect: [0.0, 0.0, w, h],
                fascia_rect: [0.0, 0.0, w, h],
                alpine_badge_rect: [0.0; 4],
                disc_slot_rect: [0.0; 4],
                model_silk_rect: [0.0; 4],
                left_pod_rect: [0.0; 4],
                chicklet_well_rect: [0.0; 4],
                biolite_bezel_rect: [0.0, 0.0, w, h],
                biolite_rect: [0.0, 0.0, w, h],
                knobs: [[0.0; 4]; 1],
                buttons: [[0.0; 4]; 14],
            };
        }

        let max_w = (w * 0.91).min((w - 32.0).max(240.0)).max(240.0);
        let h_frac = if w / avail_h > 2.6 { 0.392 } else { 0.455 };
        let max_h = (avail_h * h_frac).min((avail_h - 28.0).max(96.0)).max(96.0);
        let scale = (max_w / CDA9887_DECK_REF_W).min(max_h / CDA9887_DECK_REF_H);
        let deck_w = (CDA9887_DECK_REF_W * scale).round().max(120.0);
        let deck_h = (CDA9887_DECK_REF_H * scale).round().max(60.0);
        let deck_x = ((w - deck_w) * 0.5).round();
        let deck_y = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 12.0);
        let s = deck_w / CDA9887_DECK_REF_W;

        let fascia_rect = [
            (deck_x + 12.0 * s).round(),
            (deck_y + 10.0 * s).round(),
            (deck_w - 24.0 * s).round().max(80.0),
            (deck_h - 20.0 * s).round().max(40.0),
        ];

        // Upper brow: 5-stripe /////ALPINE badge + stealth felt-lined CD slot + CDA-9887 BioLite silk
        let badge_h = (22.0 * s).round().max(7.0);
        let alpine_badge_rect = [
            (deck_x + 24.0 * s).round(),
            (deck_y + 19.0 * s).round(),
            badge_h * ALPINE_BADGE_AR,
            badge_h,
        ];
        let disc_slot_rect = [
            (deck_x + 180.0 * s).round(),
            (deck_y + 25.0 * s).round(),
            (508.0 * s).round().max(40.0),
            (11.0 * s).round().max(4.0),
        ];
        let silk_h = (20.0 * s).round().max(6.0);
        let model_silk_rect = [
            (deck_x + 712.0 * s).round(),
            (deck_y + 20.0 * s).round(),
            silk_h * CDA9887_SILK_AR,
            silk_h,
        ];

        // Sculpted brushed satin-silver left driver control pod
        let left_pod_rect = [
            (deck_x + 22.0 * s).round(),
            (deck_y + 50.0 * s).round(),
            (306.0 * s).round().max(40.0),
            (208.0 * s).round().max(32.0),
        ];
        let chicklet_well_rect = [
            (deck_x + 30.0 * s).round(),
            (deck_y + 74.0 * s).round(),
            (142.0 * s).round().max(24.0),
            (130.0 * s).round().max(24.0),
        ];

        // Single pop-out satin-silver rotary encoder on the right side of the left control pod
        let knob_r = (44.0 * s).round().max(10.0);
        let knobs = [[
            (deck_x + 250.0 * s).round(),
            (deck_y + 139.0 * s).round(),
            knob_r,
            24.0 / 35.0,
        ]];

        // Central-right recessed BioLite Polymer-OLED display lens (`934 x 255` at 5120x1440!)
        let biolite_bezel_rect = [
            (deck_x + 342.0 * s).round(),
            (deck_y + 50.0 * s).round(),
            (504.0 * s).round().max(40.0),
            (148.0 * s).round().max(24.0),
        ];
        let biolite_rect = [
            (deck_x + 352.0 * s).round(),
            (deck_y + 58.0 * s).round(),
            (484.0 * s).round().max(32.0),
            (132.0 * s).round().max(16.0),
        ];

        let mk_btn = |x0: f32, y0: f32, x1: f32, y1: f32| -> [f32; 4] {
            [
                (deck_x + x0 * s).round(),
                (deck_y + y0 * s).round(),
                (deck_x + x1 * s).round(),
                (deck_y + y1 * s).round(),
            ]
        };

        let buttons = [
            // 0..3: Iconic 2x2 translucent frosted Alpine chicklet quad
            mk_btn(36.0, 80.0, 98.0, 136.0),   // 0: SOURCE
            mk_btn(104.0, 80.0, 166.0, 136.0), // 1: BAND
            mk_btn(36.0, 142.0, 98.0, 198.0),  // 2: IMPRINT
            mk_btn(104.0, 142.0, 166.0, 198.0),// 3: ILLUM
            // 4..9: Lower 1..6 angled metallic/backlit preset chicklets
            mk_btn(344.0, 212.0, 422.0, 250.0), // 4: 1 / M.I.X.
            mk_btn(428.0, 212.0, 506.0, 250.0), // 5: 2 / RPT
            mk_btn(512.0, 212.0, 590.0, 250.0), // 6: 3 / T.CORR
            mk_btn(596.0, 212.0, 674.0, 250.0), // 7: 4 / X-OVER
            mk_btn(680.0, 212.0, 758.0, 250.0), // 8: 5 / EQ
            mk_btn(764.0, 212.0, 844.0, 250.0), // 9: 6 / FLAT
            // 10..13: Right vertical sculpted control strip
            mk_btn(860.0, 52.0, 922.0, 112.0),  // 10: VIEW
            mk_btn(860.0, 120.0, 922.0, 180.0), // 11: MX
            mk_btn(860.0, 188.0, 922.0, 250.0), // 12: DIMMER
            mk_btn(860.0, 19.0, 922.0, 43.0),   // 13: EJECT
        ];

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            scale,
            unit_s: s,
            deck_rect: [deck_x, deck_y, deck_w, deck_h],
            fascia_rect,
            alpine_badge_rect,
            disc_slot_rect,
            model_silk_rect,
            left_pod_rect,
            chicklet_well_rect,
            biolite_bezel_rect,
            biolite_rect,
            knobs,
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            safe_clamp_u32(
                self.biolite_rect[2].round() as u32,
                128,
                crate::quality::MAX_RENDER_WIDTH_PX,
            ),
            safe_clamp_u32(
                self.biolite_rect[3].round() as u32,
                64,
                crate::quality::MAX_RENDER_HEIGHT_PX,
            ),
        )
    }

    pub fn hit_test_knob(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        let pad = 6.0 * self.unit_s;
        for (i, k) in self.knobs.iter().enumerate() {
            let dx = px - k[0];
            let dy = py - k[1];
            let r = k[2] + pad;
            if dx * dx + dy * dy <= r * r {
                return Some(i);
            }
        }
        None
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<(usize, FaceplateButtonCommand)> {
        if !self.is_faceplate_2d {
            return None;
        }
        let cmds = [
            FaceplateButtonCommand::CycleCda9887Source,
            FaceplateButtonCommand::PressCda9887Band,
            FaceplateButtonCommand::ToggleCda9887Imprint,
            FaceplateButtonCommand::CycleCda9887Illum,
            FaceplateButtonCommand::SelectCda9887Preset(0),
            FaceplateButtonCommand::SelectCda9887Preset(1),
            FaceplateButtonCommand::SelectCda9887Preset(2),
            FaceplateButtonCommand::SelectCda9887Preset(3),
            FaceplateButtonCommand::SelectCda9887Preset(4),
            FaceplateButtonCommand::SelectCda9887Preset(5),
            FaceplateButtonCommand::CycleCda9887View,
            FaceplateButtonCommand::ToggleCda9887Mx,
            FaceplateButtonCommand::CycleCda9887Dimmer,
            FaceplateButtonCommand::PressCda9887Eject,
        ];
        for (i, b) in self.buttons.iter().enumerate() {
            if px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3] {
                return Some((i, cmds[i]));
            }
        }
        None
    }
}

/// Exact 16-byte-aligned uniform layout mirrored in `faceplate_alpine_cda_9887.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct AlpineCda9887Uniform {
    /// `[vp_w, vp_h, top_inset_px, is_faceplate_2d]`
    pub canvas_and_mode: [f32; 4],
    /// `[dx, dy, dw, dh]`
    pub deck_rect: [f32; 4],
    /// `[fx, fy, fw, fh]`
    pub fascia_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub alpine_badge_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub disc_slot_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub model_silk_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub left_pod_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub chicklet_well_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub biolite_bezel_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub biolite_rect: [f32; 4],
    /// `[cx, cy, r, vol_norm]`
    pub knob_vol: [f32; 4],
    /// `[unit_s, halo_gain, biolite_gain, audio_energy]`
    pub optics: [f32; 4],
    /// `[hover_btn, hover_knob, preset_idx, illum_idx]`
    pub interact: [f32; 4],
    /// Primary illumination linear RGB (2x2 chicklet quad & rotary encoder collar ring).
    pub illum_primary: [f32; 4],
    /// Secondary illumination linear RGB (1..6 preset keys & right vertical strip).
    pub illum_secondary: [f32; 4],
    /// BioLite accent linear RGB (display bezel bounce spill).
    pub biolite_accent: [f32; 4],
    /// 14 interactive button rects `[x0, y0, x1, y1]`.
    pub buttons: [[f32; 4]; 14],
    /// Per-button state `[active_01, is_primary_palette, 0.0, 0.0]`.
    pub btn_states: [[f32; 4]; 14],
    pub cavity_radiance: [[f32; 4]; 4],
}

/// Dedicated static GPU compositor for `car-alpine-cda9887` (`Alpine CDA-9887 BioLite`).
/// Strictly loads ONLY the 2 Alpine decals lazily via `BrandDecalCache`.
pub struct AlpineCda9887Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_alpine: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: AlpineCda9887State,
    hovered_btn: i32,
    hovered_knob: i32,
    active_drag_knob: Option<(usize, f32)>,
    last_knob_click: Option<(std::time::Instant, usize)>,
}

impl AlpineCda9887Faceplate {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        materials: &Arc<OpticalMaterialPack>,
    ) -> Self {
        let mut cache = BrandDecalCache::new(device);
        Self::new_with_cache(device, queue, &mut cache, materials)
    }

    pub fn new_with_cache(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        decal_cache: &mut BrandDecalCache,
        materials: &Arc<OpticalMaterialPack>,
    ) -> Self {
        let tex_entry = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_cda9887_fp_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                tex_entry(1), // t_disp (live 1:1 BioLite Polymer-OLED target)
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(3), // t_silk (1:1 fontdue legends)
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(5), // t_decal_alpine (alpine_five_stripe_metal.png)
                tex_entry(6), // t_decal_model  (alpine_cda_9887_biolite_silk.png)
                wgpu::BindGroupLayoutEntry {
                    binding: 7,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(8), // t_mat_al_black
                tex_entry(9), // t_mat_al_silver
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_alpine_cda_9887_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_alpine_cda_9887.wgsl").into(),
            ),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_cda9887_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_cda9887_fp_pipeline"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Rgba16Float,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });

        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_cda9887_fp_uniform"),
            size: std::mem::size_of::<AlpineCda9887Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_cda9887_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);

        let decal_alpine = decal_cache.get_or_load(device, queue, "alpine_five_stripe_metal.png");
        let decal_model =
            decal_cache.get_or_load(device, queue, "alpine_cda_9887_biolite_silk.png");

        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_alpine,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_cda9887_silk_r8"),
            state: AlpineCda9887State::default(),
            hovered_btn: -1,
            hovered_knob: -1,
            active_drag_knob: None,
            last_knob_click: None,
        }
    }

    pub fn silk_dimensions(&self) -> (u32, u32) {
        self.silkscreen.dimensions()
    }

    pub fn release_silkscreen(&mut self, device: &wgpu::Device) -> i64 {
        self.silkscreen.release(device)
    }

    pub fn ensure_deck_silkscreen(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        layout: &AlpineCda9887Layout,
    ) -> i64 {
        self.silkscreen.ensure_size(
            device,
            queue,
            layout.is_faceplate_2d,
            layout.deck_rect[2],
            layout.deck_rect[3],
            0,
            |canvas| {
                let dx = layout.deck_rect[0];
                let dy = layout.deck_rect[1];
                let s = layout.unit_s;

                canvas.draw_text("FUNCTION", 101.0 * s, 63.0 * s, 6.8 * s, 0.65 * s, crate::faceplates::SilkAlign::Center, Some(134.0 * s));
                canvas.draw_text("ROTARY COMMAND", 250.0 * s, 63.0 * s, 6.4 * s, 0.55 * s, crate::faceplates::SilkAlign::Center, Some(138.0 * s));
                canvas.draw_text("QUAD ILLUMINATION", 101.0 * s, 224.0 * s, 5.8 * s, 0.35 * s, crate::faceplates::SilkAlign::Center, Some(134.0 * s));
                canvas.draw_text("PUSH ENTER / VOL", 250.0 * s, 224.0 * s, 6.4 * s, 0.40 * s, crate::faceplates::SilkAlign::Center, Some(134.0 * s));

                let quad_legends: [(usize, &str, f32); 4] = [
                    (0, "SOURCE", 7.4),
                    (1, "BAND", 7.8),
                    (2, "IMPRINT", 7.1),
                    (3, "ILLUM", 7.6),
                ];
                for (bi, lbl, sz) in quad_legends {
                    let b = layout.buttons[bi];
                    canvas.draw_text(
                        lbl,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 - dy,
                        sz * s,
                        0.28 * s,
                        crate::faceplates::SilkAlign::Center,
                        Some(((b[2] - b[0]) - 14.0 * s).max(16.0)),
                    );
                }

                for pi in 0..6usize {
                    let b = layout.buttons[4 + pi];
                    let cy = (b[1] + b[3]) * 0.5 - dy + 2.5 * s;
                    let num_txt = format!("{}", pi + 1);
                    canvas.draw_text(
                        &num_txt,
                        (b[0] + 15.0 * s) - dx,
                        cy,
                        11.6 * s,
                        0.0,
                        crate::faceplates::SilkAlign::Center,
                        Some(18.0 * s),
                    );
                    let sub_x = ((b[0] + 27.0 * s) + (b[2] - 6.0 * s)) * 0.5 - dx;
                    let sub_max_w = ((b[2] - b[0]) - 32.0 * s).max(14.0);
                    canvas.draw_text(
                        CDA9887_PRESET_NAMES[pi],
                        sub_x,
                        cy,
                        6.8 * s,
                        0.24 * s,
                        crate::faceplates::SilkAlign::Center,
                        Some(sub_max_w),
                    );
                }

                let right_legends: [(usize, &str, f32); 4] = [
                    (10, "VIEW", 8.0),
                    (11, "MX", 8.8),
                    (12, "DIMMER", 6.8),
                    (13, "EJECT", 5.8),
                ];
                for (bi, lbl, sz) in right_legends {
                    let b = layout.buttons[bi];
                    canvas.draw_text(
                        lbl,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 - dy,
                        sz * s,
                        0.28 * s,
                        crate::faceplates::SilkAlign::Center,
                        Some(((b[2] - b[0]) - 10.0 * s).max(16.0)),
                    );
                }
            },
        )
    }

    pub fn build_uniform(
        &self,
        layout: &AlpineCda9887Layout,
        state: &AlpineCda9887State,
        audio_energy: f32,
        hovered_btn: i32,
        hovered_knob: i32,
        cavity_radiance: CavityRadiance4,
    ) -> AlpineCda9887Uniform {
        let mut btn_states = [[0.0_f32; 4]; 14];
        btn_states[0] = [
            if state.source != Cda9887SourceKind::CdImprint { 1.0 } else { 0.68 },
            1.0, 0.0, 0.0,
        ];
        btn_states[1] = [0.68, 1.0, 0.0, 0.0];
        btn_states[2] = [if state.imprint_on { 1.0 } else { 0.25 }, 1.0, 0.0, 0.0];
        btn_states[3] = [1.0, 1.0, 0.0, 0.0];
        for pi in 0..6usize {
            btn_states[4 + pi] = [
                if state.preset_idx as usize == pi { 1.0 } else { 0.30 },
                0.0, 0.0, 0.0,
            ];
        }
        btn_states[10] = [
            if state.view_mode != Cda9887ViewMode::Rta24CabinWavefront { 1.0 } else { 0.42 },
            0.0, 0.0, 0.0,
        ];
        btn_states[11] = [if state.mx_pro_on { 1.0 } else { 0.22 }, 0.0, 0.0, 0.0];
        btn_states[12] = [
            if state.dimmer != Cda9887DimmerStep::Full { 1.0 } else { 0.36 },
            0.0, 0.0, 0.0,
        ];
        btn_states[13] = [0.28, 0.0, 0.0, 0.0];

        let p_rgb = state.illum.primary_linear_rgb();
        let s_rgb = state.illum.secondary_linear_rgb();
        let b_rgb = state.illum.biolite_accent_rgb();

        AlpineCda9887Uniform {
            canvas_and_mode: [
                layout.vp_w,
                layout.vp_h,
                layout.top_inset_px,
                if layout.is_faceplate_2d { 1.0 } else { 0.0 },
            ],
            deck_rect: layout.deck_rect,
            fascia_rect: layout.fascia_rect,
            alpine_badge_rect: layout.alpine_badge_rect,
            disc_slot_rect: layout.disc_slot_rect,
            model_silk_rect: layout.model_silk_rect,
            left_pod_rect: layout.left_pod_rect,
            chicklet_well_rect: layout.chicklet_well_rect,
            biolite_bezel_rect: layout.biolite_bezel_rect,
            biolite_rect: layout.biolite_rect,
            knob_vol: [
                layout.knobs[0][0],
                layout.knobs[0][1],
                layout.knobs[0][2],
                safe_clamp_f32(state.vol_norm, 0.0, 1.0),
            ],
            optics: [
                layout.unit_s,
                state.dimmer.halo_gain(),
                state.dimmer.biolite_gain(),
                if audio_energy.is_finite() {
                    safe_clamp_f32(audio_energy, 0.0, 1.0)
                } else {
                    0.0
                },
            ],
            interact: [
                hovered_btn as f32,
                hovered_knob as f32,
                state.preset_idx as f32,
                state.illum.as_u8() as f32,
            ],
            illum_primary: [p_rgb[0], p_rgb[1], p_rgb[2], 1.0],
            illum_secondary: [s_rgb[0], s_rgb[1], s_rgb[2], 1.0],
            biolite_accent: [b_rgb[0], b_rgb[1], b_rgb[2], 1.0],
            buttons: layout.buttons,
            btn_states,
            cavity_radiance,
        }
    }

    pub fn draw(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        disp_view: &wgpu::TextureView,
        uniform: &AlpineCda9887Uniform,
    ) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(uniform));
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_cda9887_fp_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(disp_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(self.silkscreen.view()),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::Sampler(&self.decal_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&self.decal_alpine.view),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(&self.decal_model.view),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::Sampler(&self.materials.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 8,
                    resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view),
                },
                wgpu::BindGroupEntry {
                    binding: 9,
                    resource: wgpu::BindingResource::TextureView(&self.materials.clear_silver_al.view),
                },
            ],
        });

        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_cda9887_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &bg, &[]);
        pass.draw(0..3, 0..1);
    }
}

impl BespokeFaceplate for AlpineCda9887Faceplate {
    fn preset_id(&self) -> &'static str {
        "car-alpine-cda9887"
    }

    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        AlpineCda9887Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }

    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        AlpineCda9887Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D)
            .biolite_rect
    }

    fn display_target_size(
        &self,
        vp_w: u32,
        vp_h: u32,
        top_inset_px: f32,
        mode: PresentationMode,
    ) -> (u32, u32) {
        AlpineCda9887Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }

    fn silk_dimensions(&self) -> (u32, u32) {
        self.silkscreen.dimensions()
    }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare_vp = ctx.mode == PresentationMode::BareSpectrum;
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_alpine_cda9887_panel(
                self.state.view_mode.as_u8(),
                self.state.illum.as_u8(),
                self.state.imprint_on,
                self.state.mx_pro_on,
                self.state.preset_idx,
                self.state.dimmer.biolite_gain(),
                self.state.vol_step(),
                self.state.source.as_u8(),
                is_bare_vp,
            );
        }
        let layout = AlpineCda9887Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &layout)
    }

    fn release_residency(&mut self, device: &wgpu::Device) -> i64 {
        self.release_silkscreen(device)
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        self.state.apply_tune_params(params);
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let layout = AlpineCda9887Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let knob = layout.hit_test_knob(x_px, y_px);
        let btn = layout.hit_test_button(x_px, y_px).map(|(i, _)| i);
        self.hovered_knob = knob.map(|i| i as i32).unwrap_or(-1);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        knob.is_some() || btn.is_some()
    }

    fn clear_hover(&mut self) {
        self.hovered_knob = -1;
        self.hovered_btn = -1;
    }

    fn is_dragging(&self) -> bool {
        self.active_drag_knob.is_some()
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let layout = AlpineCda9887Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(k_idx) = layout.hit_test_knob(x_px, y_px) {
            let is_double = track_knob_click(&mut self.last_knob_click, k_idx);
            let mut effects = Vec::new();
            if is_double {
                self.state.set_vol_norm(24.0 / 35.0);
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: self.state.format_vol_readout(),
                    duration_sec: 0.8,
                });
                effects.push(FaceplateHostEffect::SaveConfig);
            } else {
                self.active_drag_knob = Some((k_idx, self.state.vol_norm));
            }
            return FaceplateInputOutcome {
                consumed: true,
                effects,
            };
        }

        let Some((_, cmd)) = layout.hit_test_button(x_px, y_px) else {
            return FaceplateInputOutcome::default();
        };
        let mut effects = Vec::new();
        match cmd {
            FaceplateButtonCommand::CycleCda9887Source => {
                let src = self.state.cycle_source();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: format!("SOURCE: {}", src.label()),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::PressCda9887Band => {
                self.state.press_band();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "cda9887_view",
                    choice_idx: 0,
                });
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: "BAND: 24-BAND RTA + CABIN".to_string(),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::ToggleCda9887Imprint => {
                let on = self.state.toggle_imprint();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: if on { "IMPRINT MultEQ ON" } else { "IMPRINT MultEQ OFF" }.to_string(),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::CycleCda9887Illum => {
                let pal = self.state.cycle_illum();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "cda9887_illum",
                    choice_idx: pal.as_u8() as usize,
                });
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: format!("ILLUM: {}", pal.label()),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::SelectCda9887Preset(pi) => {
                let sel = self.state.select_preset(pi);
                let name = CDA9887_PRESET_NAMES[sel.min(5) as usize];
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: format!("PEQ {}: {} (VISUAL CURVE)", sel + 1, name),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::CycleCda9887View => {
                let vm = self.state.cycle_view();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "cda9887_view",
                    choice_idx: vm.as_u8() as usize,
                });
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: format!("BIOLITE: {}", vm.label()),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::ToggleCda9887Mx => {
                let on = self.state.toggle_mx_pro();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: if on { "MX PRO ON" } else { "MX PRO OFF" }.to_string(),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::CycleCda9887Dimmer => {
                let d = self.state.cycle_dimmer();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: format!("DIMMER: {}", d.label()),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::PressCda9887Eject => {
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: "EJECT — NO DISC (24-BIT DAC DRY)".to_string(),
                    duration_sec: 0.9,
                });
            }
            _ => return FaceplateInputOutcome::default(),
        }
        FaceplateInputOutcome {
            consumed: true,
            effects,
        }
    }

    fn on_pointer_drag(
        &mut self,
        _x_px: f32,
        _y_px: f32,
        dx: f32,
        dy: f32,
        _ctx: &FaceplateHitCtx,
    ) -> FaceplateInputOutcome {
        let Some((k_idx, raw_val)) = self.active_drag_knob else {
            return FaceplateInputOutcome::default();
        };
        let next_v = (raw_val - dy * 0.006 + dx * 0.002).clamp(0.0, 1.0);
        self.active_drag_knob = Some((k_idx, next_v));
        self.state.set_vol_norm(next_v);
        FaceplateInputOutcome::with_flash(self.state.format_vol_readout(), 0.65)
    }

    fn on_pointer_up(&mut self) {
        self.active_drag_knob = None;
    }

    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        (
            self.state.dimmer.biolite_gain(),
            Some(self.state.illum.biolite_accent_rgb()),
        )
    }

    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        ctx: &FaceplateDrawCtx<'_>,
    ) {
        let layout = AlpineCda9887Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let u = self.build_uniform(
            &layout,
            &self.state,
            ctx.audio_energy,
            self.hovered_btn,
            self.hovered_knob,
            ctx.cavity_radiance,
        );
        self.draw(ctx.device, ctx.queue, encoder, target_view, display_view, &u);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cda9887_layout_zero_overlap_extreme_aspect_ratios_and_hit_tests() {
        for &(w, h, inset) in &[
            (320u32, 200u32, 0.0f32),
            (390, 844, 52.0),
            (1280, 720, 52.0),
            (1920, 1080, 52.0),
            (5120, 1440, 52.0),
            (5120, 2160, 65.0),
        ] {
            let l = AlpineCda9887Layout::compute(w, h, inset, PresentationMode::FrontFaceplate2D);
            assert!(l.biolite_rect[2] > 32.0 && l.biolite_rect[3] > 16.0);
            let (dw, dh) = l.display_target_size();
            assert!((128..=crate::quality::MAX_RENDER_WIDTH_PX).contains(&dw));
            assert!((64..=crate::quality::MAX_RENDER_HEIGHT_PX).contains(&dh));

            // Single pop-out rotary encoder hit-test & clearance from BioLite bezel
            let k = l.knobs[0];
            assert_eq!(l.hit_test_knob(k[0], k[1]), Some(0), "{w}x{h} knob 0");
            assert!(
                k[0] + k[2] < l.biolite_bezel_rect[0],
                "{w}x{h} knob overlapped BioLite bezel"
            );

            // All 14 buttons hit-test cleanly with zero pairwise overlap and stay inside fascia
            for (i, a) in l.buttons.iter().enumerate() {
                let cx = (a[0] + a[2]) * 0.5;
                let cy = (a[1] + a[3]) * 0.5;
                assert_eq!(l.hit_test_button(cx, cy).map(|x| x.0), Some(i), "{w}x{h} btn {i}");
                assert!(
                    a[0] >= l.fascia_rect[0] - 1.0 && a[2] <= l.fascia_rect[0] + l.fascia_rect[2] + 1.0,
                    "{w}x{h} btn {i} x outside fascia"
                );
                assert!(
                    a[1] >= l.fascia_rect[1] - 1.0 && a[3] <= l.fascia_rect[1] + l.fascia_rect[3] + 1.0,
                    "{w}x{h} btn {i} y outside fascia"
                );
                for (j, b) in l.buttons.iter().enumerate().skip(i + 1) {
                    let ov = a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
                    assert!(!ov, "{w}x{h} buttons {i} and {j} overlapped");
                }
            }

            // Verify upper brow decals stay cleanly separated from disc slot & EJECT
            let ab = l.alpine_badge_rect;
            let ds = l.disc_slot_rect;
            let ms = l.model_silk_rect;
            let ej = l.buttons[13];
            assert!(ab[0] + ab[2] < ds[0], "{w}x{h} alpine badge overlapped disc slot");
            assert!(ds[0] + ds[2] < ms[0], "{w}x{h} disc slot overlapped model silk");
            assert!(ms[0] + ms[2] < ej[0], "{w}x{h} model silk overlapped EJECT");
        }
    }

    #[test]
    fn cda9887_state_4color_illum_presets_volume_and_tune_coupling() {
        let mut st = AlpineCda9887State::default();
        assert_eq!(st.illum, Cda9887IllumPalette::EmeraldBlue);
        assert_eq!(st.view_mode, Cda9887ViewMode::Rta24CabinWavefront);
        assert_eq!(st.vol_step(), 24);
        assert_eq!(st.format_vol_readout(), "VOL 24");

        // 4-color illumination cycler
        assert_eq!(st.cycle_illum(), Cda9887IllumPalette::CrimsonBlue);
        assert_eq!(st.cycle_illum(), Cda9887IllumPalette::AmberRed);
        assert_eq!(st.cycle_illum(), Cda9887IllumPalette::CobaltBlue);
        assert_eq!(st.cycle_illum(), Cda9887IllumPalette::EmeraldBlue);

        // View cycler & BAND reset
        assert_eq!(st.cycle_view(), Cda9887ViewMode::ImprintMultEq5Band);
        assert_eq!(st.cycle_view(), Cda9887ViewMode::PreOut6ChMeters);
        assert_eq!(st.cycle_view(), Cda9887ViewMode::Rta24CabinWavefront);
        let _ = st.cycle_view();
        st.press_band();
        assert_eq!(st.view_mode, Cda9887ViewMode::Rta24CabinWavefront);

        // Preset 6 / FLAT zeroes all 5 PEQ bands
        assert_eq!(st.select_preset(5), 5);
        for &(g, _q) in &st.active_peq_curve() {
            assert_eq!(g, 0.0);
        }
        assert_eq!(st.select_preset(2), 2);
        assert!(st.active_peq_curve()[0].0 > 0.0);

        // Toggles & dimmer & source
        assert!(!st.toggle_imprint());
        assert!(st.toggle_imprint());
        assert!(!st.toggle_mx_pro());
        assert!(st.toggle_mx_pro());
        assert_eq!(st.cycle_dimmer(), Cda9887DimmerStep::Mid);
        assert_eq!(st.cycle_dimmer(), Cda9887DimmerStep::Night);
        assert_eq!(st.cycle_dimmer(), Cda9887DimmerStep::Full);
        assert_eq!(st.cycle_source(), Cda9887SourceKind::AiNetIpod);

        // Tune choice sync overrides only on change
        st.apply_tune_params(&[
            ("cda9887_view", PresetParamValue::Choice(2)),
            ("cda9887_illum", PresetParamValue::Choice(3)),
        ]);
        assert_eq!(st.view_mode, Cda9887ViewMode::PreOut6ChMeters);
        assert_eq!(st.illum, Cda9887IllumPalette::AmberRed);
        assert_eq!(st.cycle_illum(), Cda9887IllumPalette::CobaltBlue); // updates last_tune_illum to 0
        // Unchanged choice value (0) must NOT clobber a manual override
        st.illum = Cda9887IllumPalette::EmeraldBlue;
        st.apply_tune_params(&[("cda9887_illum", PresetParamValue::Choice(0))]);
        assert_eq!(st.illum, Cda9887IllumPalette::EmeraldBlue);
    }

    #[test]
    fn cda9887_uniform_size_is_16b_aligned() {
        assert_eq!(std::mem::size_of::<AlpineCda9887Uniform>() % 16, 0);
    }
}
