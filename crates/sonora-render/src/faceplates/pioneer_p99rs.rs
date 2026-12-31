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

/// Exact Single-DIN Pioneer DEX-P99RS orthographic reference proportions (`3.35 : 1`).
pub const P99RS_DECK_REF_W: f32 = 938.0;
pub const P99RS_DECK_REF_H: f32 = 280.0;

// Native pixel aspect ratios of the 2 Nano-Banana decals loaded by Pioneer DEX-P99RS.
pub const PIONEER_BADGE_AR: f32 = 796.0 / 157.0;
pub const P99RS_MODEL_SILK_AR: f32 = 1139.0 / 144.0;

/// Official 31 ISO 1/3-octave RTA center frequencies (Hz).
pub const P99RS_ISO_31_FREQS_HZ: [f32; 31] = [
    20.0, 25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0, 160.0, 200.0, 250.0, 315.0, 400.0,
    500.0, 630.0, 800.0, 1000.0, 1250.0, 1600.0, 2000.0, 2500.0, 3150.0, 4000.0, 5000.0, 6300.0,
    8000.0, 10_000.0, 12_500.0, 16_000.0, 20_000.0,
];

/// Non-overlapping octave anchor indices and labels for the bottom OEL graticule.
pub const P99RS_OCTAVE_ANCHORS: [(usize, &str); 11] = [
    (0, "20"),
    (3, "40"),
    (6, "80"),
    (9, "160"),
    (12, "315"),
    (15, "630"),
    (18, "1.25k"),
    (21, "2.5k"),
    (24, "5k"),
    (27, "10k"),
    (30, "20k"),
];

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum P99RsDisplayMode {
    #[default]
    Rta31RibbonXover = 0,
    DualLrBargraphs = 1,
    TwinOutputArcs = 2,
}

impl P99RsDisplayMode {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::DualLrBargraphs,
            2 => Self::TwinOutputArcs,
            _ => Self::Rta31RibbonXover,
        }
    }

    pub const fn next(self) -> Self {
        match self {
            Self::Rta31RibbonXover => Self::DualLrBargraphs,
            Self::DualLrBargraphs => Self::TwinOutputArcs,
            Self::TwinOutputArcs => Self::Rta31RibbonXover,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::Rta31RibbonXover => "31-BAND RTA + RIBBON",
            Self::DualLrBargraphs => "DUAL L/R BARGRAPHS",
            Self::TwinOutputArcs => "TWIN dB ARC METERS",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum P99RsDimmerStep {
    #[default]
    Full = 0,
    Mid = 1,
    Night = 2,
}

impl P99RsDimmerStep {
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

    pub const fn oel_gain(self) -> f32 {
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
pub enum P99RsSourceKind {
    #[default]
    CdLpcm = 0,
    UsbWav = 1,
    Aux1 = 2,
    Aux2 = 3,
}

impl P99RsSourceKind {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::UsbWav,
            2 => Self::Aux1,
            3 => Self::Aux2,
            _ => Self::CdLpcm,
        }
    }

    pub const fn next(self) -> Self {
        match self {
            Self::CdLpcm => Self::UsbWav,
            Self::UsbWav => Self::Aux1,
            Self::Aux1 => Self::Aux2,
            Self::Aux2 => Self::CdLpcm,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::CdLpcm => "CD / LPCM",
            Self::UsbWav => "USB / WAV",
            Self::Aux1 => "AUX 1",
            Self::Aux2 => "AUX 2",
        }
    }

    pub const fn oel_header(self) -> &'static str {
        match self {
            Self::CdLpcm => "MASTER \u{00b7} LPCM 24-BIT / 96 kHz",
            Self::UsbWav => "MASTER \u{00b7} USB WAV 24-BIT / 96 kHz",
            Self::Aux1 => "MASTER \u{00b7} AUX 1 ANALOG DIRECT",
            Self::Aux2 => "MASTER \u{00b7} AUX 2 ANALOG DIRECT",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum P99RsXoverFocus {
    #[default]
    All4Way = 0,
    Sub = 1,
    Low = 2,
    Mid = 3,
    High = 4,
}

impl P99RsXoverFocus {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn next(self) -> Self {
        match self {
            Self::All4Way => Self::Sub,
            Self::Sub => Self::Low,
            Self::Low => Self::Mid,
            Self::Mid => Self::High,
            Self::High => Self::All4Way,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::All4Way => "4-WAY ALL",
            Self::Sub => "SUB LPF 80Hz",
            Self::Low => "LOW BPF 80-250Hz",
            Self::Mid => "MID BPF 250-4kHz",
            Self::High => "HIGH HPF 4kHz",
        }
    }
}

/// Interactive panel-local state for the bespoke `Pioneer DEX-P99RS` Copper-Chassis Reference Deck.
/// Audio playback stays strictly `SOURCE DIRECT (DRY)` across every control action.
#[derive(Clone, Copy, Debug)]
pub struct PioneerP99RsState {
    pub disp_mode: P99RsDisplayMode,
    pub dimmer: P99RsDimmerStep,
    pub source: P99RsSourceKind,
    pub xover_on: bool,
    pub auto_ta_on: bool,
    pub xover_focus: P99RsXoverFocus,
    /// Normalized `[0..1]` mapping `VOL 00..62`; default `50/62` = `VOL 50 / ATT -12.0 dB`.
    pub vol_norm: f32,
    /// Normalized `[0..1]` rotary angle for the right `MULTI-CONTROL` jog encoder.
    pub multi_norm: f32,
    pub last_tune_oel_mode: usize,
    pub last_tune_xover: usize,
}

impl Default for PioneerP99RsState {
    fn default() -> Self {
        Self {
            disp_mode: P99RsDisplayMode::Rta31RibbonXover,
            dimmer: P99RsDimmerStep::Full,
            source: P99RsSourceKind::CdLpcm,
            xover_on: true,
            auto_ta_on: true,
            xover_focus: P99RsXoverFocus::All4Way,
            vol_norm: 50.0 / 62.0,
            multi_norm: 0.50,
            last_tune_oel_mode: 0,
            last_tune_xover: 1,
        }
    }
}

impl PioneerP99RsState {
    pub fn vol_step(&self) -> u8 {
        (self.vol_norm.clamp(0.0, 1.0) * 62.0).round() as u8
    }

    pub fn set_vol_norm(&mut self, norm: f32) {
        self.vol_norm = if norm.is_finite() {
            norm.clamp(0.0, 1.0)
        } else {
            50.0 / 62.0
        };
    }

    /// Returns `None` at `VOL 00` (`-INF dB`), else `Some(-((62 - step) as f32))`.
    pub fn att_db(&self) -> Option<f32> {
        let step = self.vol_step();
        if step == 0 {
            None
        } else {
            Some(-((62u8.saturating_sub(step)) as f32))
        }
    }

    pub fn format_vol_readout(&self) -> String {
        let step = self.vol_step();
        match self.att_db() {
            None => format!("VOL {step:02} / ATT -INF dB"),
            Some(db) => {
                let abs_db = db.abs();
                if abs_db < 0.05 {
                    format!("VOL {step:02} / ATT  0.0 dB")
                } else {
                    format!("VOL {step:02} / ATT -{abs_db:.1} dB")
                }
            }
        }
    }

    pub fn cycle_disp_mode(&mut self) -> P99RsDisplayMode {
        self.disp_mode = self.disp_mode.next();
        self.last_tune_oel_mode = self.disp_mode.as_u8() as usize;
        self.disp_mode
    }

    pub fn cycle_dimmer(&mut self) -> P99RsDimmerStep {
        self.dimmer = self.dimmer.next();
        self.dimmer
    }

    pub fn cycle_source(&mut self) -> P99RsSourceKind {
        self.source = self.source.next();
        self.source
    }

    pub fn toggle_xover(&mut self) -> bool {
        self.xover_on = !self.xover_on;
        self.last_tune_xover = usize::from(self.xover_on);
        self.xover_on
    }

    pub fn toggle_auto_ta(&mut self) -> bool {
        self.auto_ta_on = !self.auto_ta_on;
        self.auto_ta_on
    }

    pub fn cycle_xover_focus(&mut self) -> P99RsXoverFocus {
        self.xover_focus = self.xover_focus.next();
        self.multi_norm = match self.xover_focus {
            P99RsXoverFocus::All4Way => 0.50,
            P99RsXoverFocus::Sub => 0.14,
            P99RsXoverFocus::Low => 0.34,
            P99RsXoverFocus::Mid => 0.66,
            P99RsXoverFocus::High => 0.88,
        };
        self.xover_focus
    }

    pub fn press_band_esc(&mut self) {
        self.xover_focus = P99RsXoverFocus::All4Way;
        self.multi_norm = 0.50;
        self.disp_mode = P99RsDisplayMode::Rta31RibbonXover;
        self.last_tune_oel_mode = 0;
    }

    /// Syncs `Tune ▾` popover choices (`p99rs_oel_mode`, `p99rs_xover`) only when their
    /// index actually changes, preserving manual front-panel button presses.
    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("p99rs_oel_mode", PresetParamValue::Choice(i)) => {
                    let idx = i.min(2);
                    if idx != self.last_tune_oel_mode {
                        self.last_tune_oel_mode = idx;
                        self.disp_mode = P99RsDisplayMode::from_u8(idx as u8);
                    }
                }
                ("p99rs_xover", PresetParamValue::Choice(i)) => {
                    let idx = i.min(1);
                    if idx != self.last_tune_xover {
                        self.last_tune_xover = idx;
                        self.xover_on = idx > 0;
                    }
                }
                ("p99rs_xover", PresetParamValue::Bool(b)) => {
                    let idx = usize::from(b);
                    if idx != self.last_tune_xover {
                        self.last_tune_xover = idx;
                        self.xover_on = b;
                    }
                }
                _ => {}
            }
        }
    }
}

/// Complete pixel-snapped Single-DIN (`938 : 280 ~ 3.35 : 1`) orthographic layout for `car-pioneer-p99rs`.
#[derive(Clone, Copy, Debug)]
pub struct PioneerP99RsLayout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub pioneer_badge_rect: [f32; 4],
    pub disc_slot_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub oel_bezel_rect: [f32; 4],
    pub oel_rect: [f32; 4],
    pub horizon_bar_rect: [f32; 4],
    /// Symmetrical rotary encoders `[cx, cy, radius, norm_01]`: `0`=`VOLUME`, `1`=`MULTI-CONTROL`.
    pub knobs: [[f32; 4]; 2],
    /// 7 interactive rects `[x0, y0, x1, y1]`:
    /// `0`=`SRC`, `1`=`DISP`, `2`=`DIMMER`, `3`=`X-OVER`, `4`=`AUTO TA`, `5`=`BAND/ESC`, `6`=`EJECT`.
    pub buttons: [[f32; 4]; 7],
}

impl PioneerP99RsLayout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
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
                pioneer_badge_rect: [0.0; 4],
                disc_slot_rect: [0.0; 4],
                model_silk_rect: [0.0; 4],
                oel_bezel_rect: [0.0, 0.0, w, h],
                oel_rect: [0.0, 0.0, w, h],
                horizon_bar_rect: [0.0; 4],
                knobs: [[0.0; 4]; 2],
                buttons: [[0.0; 4]; 7],
            };
        }

        let max_w = (w * 0.91).min(w - 32.0).max(280.0);
        let h_frac = if w / avail_h > 2.6 { 0.392 } else { 0.455 };
        let max_h = (avail_h * h_frac).min(avail_h - 28.0).max(100.0);
        let scale = (max_w / P99RS_DECK_REF_W).min(max_h / P99RS_DECK_REF_H);
        let deck_w = (P99RS_DECK_REF_W * scale).round();
        let deck_h = (P99RS_DECK_REF_H * scale).round();
        let deck_x = ((w - deck_w) * 0.5).round();
        let deck_y = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 14.0);
        let s = deck_w / P99RS_DECK_REF_W;

        let fascia_rect = [
            (deck_x + 12.0 * s).round(),
            (deck_y + 10.0 * s).round(),
            (deck_w - 24.0 * s).round(),
            (deck_h - 20.0 * s).round(),
        ];

        // Upper brow decals + stealth felt-lined disc slot
        let pioneer_h = (22.0 * s).round().max(10.0);
        let pioneer_badge_rect = [
            (deck_x + 28.0 * s).round(),
            (deck_y + 20.0 * s).round(),
            pioneer_h * PIONEER_BADGE_AR,
            pioneer_h,
        ];
        let disc_slot_rect = [
            (deck_x + 248.0 * s).round(),
            (deck_y + 27.0 * s).round(),
            (442.0 * s).round(),
            (11.0 * s).round().max(5.0),
        ];
        let model_h = (19.0 * s).round().max(9.0);
        let model_silk_rect = [
            (deck_x + 714.0 * s).round(),
            (deck_y + 22.0 * s).round(),
            model_h * P99RS_MODEL_SILK_AR,
            model_h,
        ];

        // Central wide optical OEL window (`937 x 249` at 5120x1440 -> fits unbroken in 1000x560 crop)
        let oel_bezel_rect = [
            (deck_x + 218.0 * s).round(),
            (deck_y + 55.0 * s).round(),
            (502.0 * s).round(),
            (142.0 * s).round(),
        ];
        let oel_rect = [
            (deck_x + 228.0 * s).round(),
            (deck_y + 63.0 * s).round(),
            (482.0 * s).round().max(128.0),
            (128.0 * s).round().max(64.0),
        ];

        // Full-width brushed satin-chrome horizon trim bar
        let horizon_bar_rect = [
            (deck_x + 24.0 * s).round(),
            (deck_y + 214.0 * s).round(),
            (890.0 * s).round(),
            (36.0 * s).round(),
        ];

        // Symmetrical twin diamond-cut spun-aluminum rotary encoders
        let knob_r = (42.0 * s).round().max(14.0);
        let knob_cy = (deck_y + 127.0 * s).round();
        let knobs = [
            [(deck_x + 115.0 * s).round(), knob_cy, knob_r, 50.0 / 62.0],
            [(deck_x + 823.0 * s).round(), knob_cy, knob_r, 0.50],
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
            mk_btn(32.0, 218.0, 92.0, 246.0),   // 0: SRC
            mk_btn(98.0, 218.0, 158.0, 246.0),  // 1: DISP
            mk_btn(164.0, 218.0, 228.0, 246.0), // 2: DIMMER
            mk_btn(710.0, 218.0, 774.0, 246.0), // 3: X-OVER
            mk_btn(780.0, 218.0, 840.0, 246.0), // 4: AUTO TA
            mk_btn(846.0, 218.0, 906.0, 246.0), // 5: BAND / ESC
            mk_btn(880.0, 21.0, 914.0, 42.0),   // 6: EJECT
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
            pioneer_badge_rect,
            disc_slot_rect,
            model_silk_rect,
            oel_bezel_rect,
            oel_rect,
            horizon_bar_rect,
            knobs,
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.oel_rect[2].round() as u32).clamp(128, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.oel_rect[3].round() as u32).clamp(64, crate::quality::MAX_RENDER_HEIGHT_PX),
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
            FaceplateButtonCommand::CycleP99RsSource,
            FaceplateButtonCommand::CycleP99RsDispMode,
            FaceplateButtonCommand::CycleP99RsDimmer,
            FaceplateButtonCommand::ToggleP99RsXover,
            FaceplateButtonCommand::ToggleP99RsAutoTa,
            FaceplateButtonCommand::PressP99RsBandEsc,
            FaceplateButtonCommand::PressP99RsEject,
        ];
        for (i, b) in self.buttons.iter().enumerate() {
            if px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3] {
                return Some((i, cmds[i]));
            }
        }
        None
    }
}

/// Exact 16-byte-aligned uniform layout mirrored in `faceplate_pioneer_p99rs.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct PioneerP99RsUniform {
    /// `[vp_w, vp_h, top_inset_px, is_faceplate_2d]`
    pub canvas_and_mode: [f32; 4],
    /// `[dx, dy, dw, dh]`
    pub deck_rect: [f32; 4],
    /// `[fx, fy, fw, fh]`
    pub fascia_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub pioneer_badge_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub disc_slot_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub model_silk_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub oel_bezel_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub oel_rect: [f32; 4],
    /// `[x, y, w, h]`
    pub horizon_bar_rect: [f32; 4],
    /// `[cx, cy, r, vol_norm]`
    pub knob_vol: [f32; 4],
    /// `[cx, cy, r, multi_norm]`
    pub knob_multi: [f32; 4],
    /// `[unit_s, halo_gain, oel_gain, audio_energy]`
    pub optics: [f32; 4],
    /// `[hover_btn, hover_knob, disp_mode, xover_focus]`
    pub interact: [f32; 4],
    /// 7 button rects `[x0, y0, x1, y1]`
    pub buttons: [[f32; 4]; 7],
    /// Per-button state `[active_01, accent_code, 0.0, 0.0]`
    pub btn_states: [[f32; 4]; 7],
    pub cavity_radiance: [[f32; 4]; 4],
}

/// Dedicated static GPU compositor for `car-pioneer-p99rs` (`Pioneer DEX-P99RS`).
/// Loads ONLY the 2 Pioneer decals lazily via `BrandDecalCache`.
pub struct PioneerP99RsFaceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_pioneer: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: PioneerP99RsState,
    hovered_btn: i32,
    hovered_knob: i32,
    active_drag_knob: Option<(usize, f32)>,
    last_knob_click: Option<(std::time::Instant, usize)>,
}

impl PioneerP99RsFaceplate {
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
            label: Some("sonora_p99rs_fp_bgl"),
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
                tex_entry(1), // t_disp (live 1:1 pure-white OEL target)
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(3), // t_silk (1:1 backlit fontdue legends)
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(5), // t_decal_pioneer (pioneer_tuningfork_metal.png)
                tex_entry(6), // t_decal_model   (pioneer_dex_p99rs_silk.png)
                wgpu::BindGroupLayoutEntry {
                    binding: 7,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(8), // t_mat_al_silver
                tex_entry(9), // t_mat_al_black
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_pioneer_p99rs_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_pioneer_p99rs.wgsl").into(),
            ),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_p99rs_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_p99rs_fp_pipeline"),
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
            label: Some("sonora_p99rs_fp_uniform"),
            size: std::mem::size_of::<PioneerP99RsUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_p99rs_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);

        let decal_pioneer = decal_cache.get_or_load(device, queue, "pioneer_tuningfork_metal.png");
        let decal_model = decal_cache.get_or_load(device, queue, "pioneer_dex_p99rs_silk.png");

        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_pioneer,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_p99rs_silk_r8"),
            state: PioneerP99RsState::default(),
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
        layout: &PioneerP99RsLayout,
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

                canvas.draw_text(
                    "VOLUME",
                    layout.knobs[0][0] - dx,
                    196.0 * s,
                    7.2 * s,
                    0.70 * s,
                    crate::faceplates::SilkAlign::Center,
                    Some(96.0 * s),
                );
                canvas.draw_text(
                    "MULTI-CONTROL",
                    layout.knobs[1][0] - dx,
                    196.0 * s,
                    6.8 * s,
                    0.48 * s,
                    crate::faceplates::SilkAlign::Center,
                    Some(124.0 * s),
                );

                let hb = layout.horizon_bar_rect;
                canvas.draw_text(
                    "PURE OEL REFERENCE  \u{00b7}  4-WAY DIGITAL NETWORK",
                    (hb[0] + hb[2] * 0.5) - dx,
                    (hb[1] + hb[3] * 0.5) - dy,
                    7.8 * s,
                    0.65 * s,
                    crate::faceplates::SilkAlign::Center,
                    Some(420.0 * s),
                );

                let key_legends: [(usize, &str, f32); 7] = [
                    (0, "SRC", 7.6),
                    (1, "DISP", 7.6),
                    (2, "DIMMER", 6.8),
                    (3, "X-OVER", 6.8),
                    (4, "AUTO TA", 6.6),
                    (5, "BAND/ESC", 6.0),
                    (6, "EJECT", 5.2),
                ];
                for (bi, lbl, sz) in key_legends {
                    let b = layout.buttons[bi];
                    canvas.draw_text(
                        lbl,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 - dy,
                        sz * s,
                        0.24 * s,
                        crate::faceplates::SilkAlign::Center,
                        Some(((b[2] - b[0]) - 6.0 * s).max(16.0)),
                    );
                }
            },
        )
    }

    pub fn build_uniform(
        &self,
        layout: &PioneerP99RsLayout,
        state: &PioneerP99RsState,
        audio_energy: f32,
        hovered_btn: i32,
        hovered_knob: i32,
        cavity_radiance: CavityRadiance4,
    ) -> PioneerP99RsUniform {
        let mut btn_states = [[0.0_f32; 4]; 7];
        btn_states[0] = [if state.source != P99RsSourceKind::CdLpcm { 0.8 } else { 0.35 }, 0.0, 0.0, 0.0];
        btn_states[1] = [if state.disp_mode != P99RsDisplayMode::Rta31RibbonXover { 1.0 } else { 0.45 }, 1.0, 0.0, 0.0];
        btn_states[2] = [if state.dimmer != P99RsDimmerStep::Full { 1.0 } else { 0.35 }, 0.0, 0.0, 0.0];
        btn_states[3] = [if state.xover_on { 1.0 } else { 0.0 }, 2.0, 0.0, 0.0];
        btn_states[4] = [if state.auto_ta_on { 1.0 } else { 0.0 }, 1.0, 0.0, 0.0];
        btn_states[5] = [if state.xover_focus != P99RsXoverFocus::All4Way { 0.9 } else { 0.0 }, 0.0, 0.0, 0.0];
        btn_states[6] = [0.0, 0.0, 0.0, 0.0];

        PioneerP99RsUniform {
            canvas_and_mode: [
                layout.vp_w,
                layout.vp_h,
                layout.top_inset_px,
                if layout.is_faceplate_2d { 1.0 } else { 0.0 },
            ],
            deck_rect: layout.deck_rect,
            fascia_rect: layout.fascia_rect,
            pioneer_badge_rect: layout.pioneer_badge_rect,
            disc_slot_rect: layout.disc_slot_rect,
            model_silk_rect: layout.model_silk_rect,
            oel_bezel_rect: layout.oel_bezel_rect,
            oel_rect: layout.oel_rect,
            horizon_bar_rect: layout.horizon_bar_rect,
            knob_vol: [
                layout.knobs[0][0],
                layout.knobs[0][1],
                layout.knobs[0][2],
                state.vol_norm.clamp(0.0, 1.0),
            ],
            knob_multi: [
                layout.knobs[1][0],
                layout.knobs[1][1],
                layout.knobs[1][2],
                state.multi_norm.clamp(0.0, 1.0),
            ],
            optics: [
                layout.unit_s,
                state.dimmer.halo_gain(),
                state.dimmer.oel_gain(),
                if audio_energy.is_finite() {
                    audio_energy.clamp(0.0, 1.0)
                } else {
                    0.0
                },
            ],
            interact: [
                hovered_btn as f32,
                hovered_knob as f32,
                state.disp_mode.as_u8() as f32,
                state.xover_focus.as_u8() as f32,
            ],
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
        uniform: &PioneerP99RsUniform,
    ) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(uniform));
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_p99rs_fp_bg"),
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
                    resource: wgpu::BindingResource::TextureView(&self.decal_pioneer.view),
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
                    resource: wgpu::BindingResource::TextureView(&self.materials.clear_silver_al.view),
                },
                wgpu::BindGroupEntry {
                    binding: 9,
                    resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view),
                },
            ],
        });

        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_p99rs_fp_pass"),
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

impl BespokeFaceplate for PioneerP99RsFaceplate {
    fn preset_id(&self) -> &'static str {
        "car-pioneer-p99rs"
    }

    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        PioneerP99RsLayout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }

    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        PioneerP99RsLayout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D)
            .oel_rect
    }

    fn display_target_size(
        &self,
        vp_w: u32,
        vp_h: u32,
        top_inset_px: f32,
        mode: PresentationMode,
    ) -> (u32, u32) {
        PioneerP99RsLayout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }

    fn silk_dimensions(&self) -> (u32, u32) {
        self.silkscreen.dimensions()
    }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare_vp = ctx.mode == PresentationMode::BareSpectrum;
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_pioneer_p99rs_panel(
                self.state.disp_mode.as_u8(),
                self.state.xover_on,
                self.state.xover_focus.as_u8(),
                self.state.auto_ta_on,
                self.state.dimmer.oel_gain(),
                self.state.vol_step(),
                self.state.source.as_u8(),
                is_bare_vp,
            );
        }
        let layout = PioneerP99RsLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &layout)
    }

    fn release_residency(&mut self, device: &wgpu::Device) -> i64 {
        self.release_silkscreen(device)
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        self.state.apply_tune_params(params);
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let layout = PioneerP99RsLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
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
        let layout = PioneerP99RsLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(k_idx) = layout.hit_test_knob(x_px, y_px) {
            let is_double = track_knob_click(&mut self.last_knob_click, k_idx);
            let mut effects = Vec::new();
            if is_double {
                if k_idx == 0 {
                    self.state.set_vol_norm(50.0 / 62.0);
                    effects.push(FaceplateHostEffect::StatusFlash {
                        message: self.state.format_vol_readout(),
                        duration_sec: 0.8,
                    });
                } else if k_idx == 1 {
                    self.state.xover_focus = P99RsXoverFocus::All4Way;
                    self.state.multi_norm = 0.50;
                    effects.push(FaceplateHostEffect::StatusFlash {
                        message: "MULTI: 4-WAY ALL".to_string(),
                        duration_sec: 0.8,
                    });
                }
                effects.push(FaceplateHostEffect::SaveConfig);
            } else {
                let cur_v = if k_idx == 0 {
                    self.state.vol_norm
                } else {
                    let focus = self.state.cycle_xover_focus();
                    effects.push(FaceplateHostEffect::StatusFlash {
                        message: format!("MULTI: {}", focus.label()),
                        duration_sec: 0.8,
                    });
                    self.state.multi_norm
                };
                self.active_drag_knob = Some((k_idx, cur_v));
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
            FaceplateButtonCommand::CycleP99RsSource => {
                let src = self.state.cycle_source();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: format!("SOURCE: {}", src.label()),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::CycleP99RsDispMode => {
                let m = self.state.cycle_disp_mode();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "p99rs_oel_mode",
                    choice_idx: m.as_u8() as usize,
                });
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: format!("OEL: {}", m.label()),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::CycleP99RsDimmer => {
                let d = self.state.cycle_dimmer();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: format!("DIMMER: {}", d.label()),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::ToggleP99RsXover => {
                let on = self.state.toggle_xover();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "p99rs_xover",
                    choice_idx: usize::from(on),
                });
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: if on { "4-WAY X-OVER ON" } else { "4-WAY X-OVER OFF" }.to_string(),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::ToggleP99RsAutoTa => {
                let on = self.state.toggle_auto_ta();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: if on { "AUTO TA ON" } else { "AUTO TA OFF" }.to_string(),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::PressP99RsBandEsc => {
                self.state.press_band_esc();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "p99rs_oel_mode",
                    choice_idx: 0,
                });
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: "BAND / ESC: 31-BAND RTA".to_string(),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::PressP99RsEject => {
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: "EJECT — NO DISC (LPCM REFERENCE)".to_string(),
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
        if k_idx == 0 {
            self.state.set_vol_norm(next_v);
            FaceplateInputOutcome::with_flash(self.state.format_vol_readout(), 0.65)
        } else {
            self.state.multi_norm = next_v;
            let focus = match (next_v * 5.0).floor() as usize {
                0 => P99RsXoverFocus::Sub,
                1 => P99RsXoverFocus::Low,
                2 => P99RsXoverFocus::All4Way,
                3 => P99RsXoverFocus::Mid,
                _ => P99RsXoverFocus::High,
            };
            self.state.xover_focus = focus;
            FaceplateInputOutcome::with_flash(format!("MULTI: {}", focus.label()), 0.65)
        }
    }

    fn on_pointer_up(&mut self) {
        self.active_drag_knob = None;
    }

    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        (self.state.dimmer.oel_gain(), None)
    }

    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        ctx: &FaceplateDrawCtx<'_>,
    ) {
        let layout = PioneerP99RsLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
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
    fn p99rs_layout_zero_overlap_and_hit_tests() {
        for &(w, h, inset) in &[
            (1920u32, 1080u32, 52.0f32),
            (5120, 1440, 52.0),
            (5120, 2160, 65.0),
        ] {
            let l = PioneerP99RsLayout::compute(w, h, inset, PresentationMode::FrontFaceplate2D);
            assert!(l.oel_rect[2] > 128.0 && l.oel_rect[3] > 64.0);
            assert_eq!(
                l.display_target_size(),
                (l.oel_rect[2].round() as u32, l.oel_rect[3].round() as u32)
            );

            // Knobs hit-test cleanly at center and do not overlap OEL bezel or buttons
            for (ki, k) in l.knobs.iter().enumerate() {
                assert_eq!(l.hit_test_knob(k[0], k[1]), Some(ki), "{w}x{h} knob {ki}");
                assert!(
                    k[0] + k[2] < l.oel_bezel_rect[0] || k[0] - k[2] > l.oel_bezel_rect[0] + l.oel_bezel_rect[2],
                    "{w}x{h} knob {ki} overlapped OEL bezel"
                );
            }

            // All 7 buttons hit-test cleanly at center with zero pairwise overlap
            for (i, a) in l.buttons.iter().enumerate() {
                let cx = (a[0] + a[2]) * 0.5;
                let cy = (a[1] + a[3]) * 0.5;
                assert_eq!(l.hit_test_button(cx, cy).map(|x| x.0), Some(i), "{w}x{h} btn {i}");
                assert!(a[0] >= l.fascia_rect[0] && a[2] <= l.fascia_rect[0] + l.fascia_rect[2]);
                assert!(a[1] >= l.fascia_rect[1] && a[3] <= l.fascia_rect[1] + l.fascia_rect[3]);
                for (j, b) in l.buttons.iter().enumerate().skip(i + 1) {
                    let ov = a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
                    assert!(!ov, "{w}x{h} buttons {i} and {j} overlapped");
                }
            }

            // Decals stay cleanly separated from disc slot and EJECT button
            let pb = l.pioneer_badge_rect;
            let ds = l.disc_slot_rect;
            let ms = l.model_silk_rect;
            let ej = l.buttons[6];
            assert!(pb[0] + pb[2] + 8.0 < ds[0], "{w}x{h} pioneer badge too close to disc slot");
            assert!(ds[0] + ds[2] + 8.0 < ms[0], "{w}x{h} disc slot too close to model silk");
            assert!(ms[0] + ms[2] + 6.0 < ej[0], "{w}x{h} model silk too close to EJECT");
        }
    }

    #[test]
    fn p99rs_state_cyclers_volume_and_tune_coupling() {
        let mut st = PioneerP99RsState::default();
        assert_eq!(st.vol_step(), 50);
        assert_eq!(st.att_db(), Some(-12.0));
        assert_eq!(st.format_vol_readout(), "VOL 50 / ATT -12.0 dB");

        st.set_vol_norm(0.0);
        assert_eq!(st.vol_step(), 0);
        assert_eq!(st.att_db(), None);
        assert_eq!(st.format_vol_readout(), "VOL 00 / ATT -INF dB");

        st.set_vol_norm(1.0);
        assert_eq!(st.vol_step(), 62);
        assert_eq!(st.att_db(), Some(0.0));
        assert_eq!(st.format_vol_readout(), "VOL 62 / ATT  0.0 dB");

        assert_eq!(st.cycle_disp_mode(), P99RsDisplayMode::DualLrBargraphs);
        assert_eq!(st.cycle_disp_mode(), P99RsDisplayMode::TwinOutputArcs);
        assert_eq!(st.cycle_disp_mode(), P99RsDisplayMode::Rta31RibbonXover);

        assert_eq!(st.cycle_dimmer(), P99RsDimmerStep::Mid);
        assert_eq!(st.cycle_dimmer(), P99RsDimmerStep::Night);
        assert_eq!(st.cycle_dimmer(), P99RsDimmerStep::Full);

        assert!(!st.toggle_xover());
        assert!(st.toggle_xover());

        assert_eq!(st.cycle_source(), P99RsSourceKind::UsbWav);
        assert_eq!(st.cycle_xover_focus(), P99RsXoverFocus::Sub);
        st.press_band_esc();
        assert_eq!(st.xover_focus, P99RsXoverFocus::All4Way);
        assert_eq!(st.disp_mode, P99RsDisplayMode::Rta31RibbonXover);

        // Tune choice changes override only when changed
        st.apply_tune_params(&[
            ("p99rs_oel_mode", PresetParamValue::Choice(2)),
            ("p99rs_xover", PresetParamValue::Choice(0)),
        ]);
        assert_eq!(st.disp_mode, P99RsDisplayMode::TwinOutputArcs);
        assert!(!st.xover_on);
        assert!(st.toggle_xover());
        // Unchanged choice value (0) must NOT clobber front-panel toggle
        st.last_tune_xover = 1;
        st.apply_tune_params(&[("p99rs_xover", PresetParamValue::Choice(1))]);
        assert!(st.xover_on);
    }

    #[test]
    fn p99rs_uniform_size_is_16b_aligned() {
        assert_eq!(std::mem::size_of::<PioneerP99RsUniform>() % 16, 0);
    }
}
