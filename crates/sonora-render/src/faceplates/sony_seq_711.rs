use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::PresentationMode;

use crate::faceplates::decal::{
    create_decal_trilinear_sampler, DecalTexture, SonySharedBrandDecals,
};
use crate::faceplates::FaceplateButtonCommand;

pub const SEQ711_DECK_REF_W: f32 = 1140.0;
pub const SEQ711_DECK_REF_H: f32 = 340.0;

// Native pixel aspect ratios of the 2 Nano-Banana decals used by Sony SEQ-711.
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_SEQ_711_SILK_AR: f32 = 1019.0 / 167.0;

pub const SEQ711_BAND_LABELS: [&str; 7] = ["63", "160", "400", "1k", "2.5k", "6.3k", "16k"];
pub const SEQ711_LEFT_BTNS: [&str; 5] = ["POWER", "EQ ON", "LINE", "TAPE", "DIMMER"];
pub const SEQ711_MEM_BTNS: [&str; 5] = ["M1", "M2", "M3", "M4", "M5"];
pub const SEQ711_UTIL_BTNS: [&str; 3] = ["CHARACTER", "FLAT", "DISPLAY"];

pub const SEQ711_FACTORY_CURVES_DB: [[i8; 7]; 5] = [
    [6, 4, 0, -2, 2, 4, 6],   // M1: gentle smile
    [-2, 0, 2, 6, 6, 2, 0],   // M2: vocal presence
    [8, 6, 2, -2, 0, 4, 6],   // M3: warm loudness
    [0, 0, 0, 2, 4, 6, 8],    // M4: treble air
    [0, 0, 0, 0, 0, 0, 0],    // M5: flat / custom
];

/// VFD display mode cycled by the right-hand `DISPLAY` switch.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Seq711DisplayMode {
    #[default]
    SpectrumPlusEq = 0,
    SpectrumOnly = 1,
    EqPlusPeak = 2,
}

impl Seq711DisplayMode {
    pub const fn cycle_next(self) -> Self {
        match self {
            Self::SpectrumPlusEq => Self::SpectrumOnly,
            Self::SpectrumOnly => Self::EqPlusPeak,
            Self::EqPlusPeak => Self::SpectrumPlusEq,
        }
    }

    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::SpectrumOnly,
            2 => Self::EqPlusPeak,
            _ => Self::SpectrumPlusEq,
        }
    }

    pub const fn vfd_header_legend(self, eq_on: bool) -> &'static str {
        match self {
            Self::SpectrumPlusEq if eq_on => "DUAL CHANNEL SPECTRUM + EQ OVERLAY",
            Self::SpectrumPlusEq | Self::SpectrumOnly => "DUAL CHANNEL SPECTRUM ANALYZER",
            Self::EqPlusPeak => "PROGRAMMABLE 7-BAND EQ CURVE",
        }
    }

    pub const fn short_label(self) -> &'static str {
        match self {
            Self::SpectrumPlusEq => "SPECTRUM + EQ",
            Self::SpectrumOnly => "SPECTRUM ONLY",
            Self::EqPlusPeak => "EQ + PEAK",
        }
    }
}

/// Interactive panel-local state for the bespoke `Sony SEQ-711` graphic equalizer.
/// Visual EQ curve controls never alter audio DSP output (`SOURCE DIRECT (DRY)` remains intact).
#[derive(Clone, Copy, Debug)]
pub struct SonySeq711State {
    pub memory_curves_db: [[i8; 7]; 5],
    pub active_memory: u8,
    pub selected_band: u8,
    pub cursor_adjusted: bool,
    pub display_mode: Seq711DisplayMode,
    pub eq_on: bool,
    pub peak_hold_on: bool,
    pub tape_monitor: bool,
    /// `0` = FULL (`1.0`), `1` = MID (`0.70`), `2` = NIGHT (`0.44`).
    pub dimmer_idx: u8,
}

impl Default for SonySeq711State {
    fn default() -> Self {
        Self {
            memory_curves_db: SEQ711_FACTORY_CURVES_DB,
            active_memory: 0,
            selected_band: 3, // 1 kHz
            cursor_adjusted: true,
            display_mode: Seq711DisplayMode::SpectrumPlusEq,
            eq_on: true,
            peak_hold_on: true,
            tape_monitor: false,
            dimmer_idx: 0,
        }
    }
}

impl SonySeq711State {
    pub fn active_curve_db(&self) -> [i8; 7] {
        self.memory_curves_db[(self.active_memory as usize).min(4)]
    }

    pub fn select_memory(&mut self, idx: u8) -> u8 {
        let m = idx.min(4);
        self.active_memory = m;
        self.cursor_adjusted = true;
        m
    }

    pub fn step_band_prev(&mut self) -> u8 {
        self.selected_band = if self.selected_band == 0 {
            6
        } else {
            self.selected_band - 1
        };
        self.cursor_adjusted = true;
        self.selected_band
    }

    pub fn step_band_next(&mut self) -> u8 {
        self.selected_band = (self.selected_band + 1) % 7;
        self.cursor_adjusted = true;
        self.selected_band
    }

    pub fn step_gain_db(&mut self, delta_db: i8) -> i8 {
        let m = (self.active_memory as usize).min(4);
        let b = (self.selected_band as usize).min(6);
        let next = (self.memory_curves_db[m][b] as i16 + delta_db as i16).clamp(-12, 12) as i8;
        // Snap cleanly to 2 dB steps.
        let snapped = (((next as f32) / 2.0).round() as i8 * 2).clamp(-12, 12);
        self.memory_curves_db[m][b] = snapped;
        self.cursor_adjusted = true;
        snapped
    }

    pub fn flatten_active_curve(&mut self) {
        let m = (self.active_memory as usize).min(4);
        self.memory_curves_db[m] = [0; 7];
        self.cursor_adjusted = true;
    }

    pub fn cycle_display_mode(&mut self) -> Seq711DisplayMode {
        self.display_mode = self.display_mode.cycle_next();
        self.display_mode
    }

    pub fn cycle_dimmer(&mut self) -> u8 {
        self.dimmer_idx = (self.dimmer_idx + 1) % 3;
        self.dimmer_idx
    }

    pub fn dimmer_gain(&self) -> f32 {
        match self.dimmer_idx {
            1 => 0.70,
            2 => 0.44,
            _ => 1.0,
        }
    }
}

/// Complete pixel-snapped `1140 : 340` orthographic layout for `hw-seq-711`.
/// Sleek full-metal brushed black-anodized 1990s component (no wooden side cheeks).
#[derive(Clone, Copy, Debug)]
pub struct SonySeq711Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub end_bevel_w: f32,
    pub bay_seam_x: f32,
    pub header_rule_y: f32,
    pub lower_groove_y: f32,
    pub vfd_rect: [f32; 4],
    pub sony_emblem_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub cursor_header_xy: [f32; 2],
    pub cursor_pad_rect: [f32; 4],
    pub cursor_center_xy: [f32; 2],
    pub cursor_dish_r: f32,
    /// `0..=4`: `POWER`, `EQ ON`, `LINE`, `TAPE`, `DIMMER`
    /// `5..=8`: `▲ +dB`, `▼ -dB`, `◄ BAND`, `BAND ►`
    /// `9..=13`: `M1`..`M5`
    /// `14..=16`: `CHARACTER`, `FLAT`, `DISPLAY`
    pub buttons: [[f32; 4]; 17],
}

impl SonySeq711Layout {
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
                end_bevel_w: 0.0,
                bay_seam_x: 0.0,
                header_rule_y: 0.0,
                lower_groove_y: 0.0,
                vfd_rect: [0.0, 0.0, w, h],
                sony_emblem_rect: [0.0; 4],
                model_decal_rect: [0.0; 4],
                cursor_header_xy: [0.0; 2],
                cursor_pad_rect: [0.0; 4],
                cursor_center_xy: [0.0; 2],
                cursor_dish_r: 0.0,
                buttons: [[0.0; 4]; 17],
            };
        }

        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.74).min(avail_h - 28.0).max(110.0);
        let scale = (max_w / SEQ711_DECK_REF_W).min(max_h / SEQ711_DECK_REF_H);
        let deck_w = (SEQ711_DECK_REF_W * scale).round();
        let deck_h = (SEQ711_DECK_REF_H * scale).round();
        let deck_x = ((w - deck_w) * 0.5).round();
        let deck_y = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 14.0);

        let rx = deck_x;
        let ry = deck_y;
        let rw = deck_w;
        let rh = deck_h;
        let s = rw / SEQ711_DECK_REF_W;
        let end_bevel_w = (4.5 * s).round().max(2.0);

        // ~68% left VFD bay, ~32% right Electronic Cursor Control bay
        let bay_seam_x = (rx + 0.680 * rw).round();
        let header_rule_y = (ry + 43.0 * s).round();
        let lower_groove_y = (ry + 256.0 * s).round();

        // Wide dual-stereo smoked-glass VFD cavity
        let vx = (rx + 26.0 * s).round();
        let vy = (ry + 48.0 * s).round();
        let vw = (bay_seam_x - 18.0 * s - vx).round().max(180.0);
        let vh = (188.0 * s).round().max(64.0);

        // Upper-left chrome SONY wordmark aligned to VFD left margin
        let sony_h = (19.0 * s).round().max(6.0);
        let sony_w = sony_h * SONY_WORDMARK_AR;
        let sony_x = (vx - sony_w * (12.0 / 1537.0)).round();
        let sony_y = (ry + 23.5 * s - sony_h * 0.5).round();

        // Right control bay margins
        let col_x0 = (bay_seam_x + 20.0 * s).round();
        let col_x1 = (rx + rw - 24.0 * s).round();
        let col_w = (col_x1 - col_x0).max(80.0);
        let col_cx = ((col_x0 + col_x1) * 0.5).round();

        // Upper-right two-line model silkscreen (STEREO GRAPHIC EQUALIZER / SEQ-711)
        let mod_h = (23.0 * s).round().max(7.0);
        let mod_w = mod_h * SONY_SEQ_711_SILK_AR;
        let mod_x = col_x0;
        let mod_y = (ry + 24.0 * s - mod_h * 0.5).round();

        // ELECTRONIC CURSOR CONTROL header & sculpted 4-way pad
        let cursor_header_xy = [col_cx, (ry + 57.0 * s).round()];
        let pad_w = (188.0 * s).round();
        let pad_h = (92.0 * s).round();
        let pad_x = (col_cx - pad_w * 0.5).round();
        let pad_y = (ry + 68.0 * s).round();
        let pad_cy = (pad_y + pad_h * 0.5).round();
        let cursor_dish_r = (13.0 * s).round().max(5.0);

        let mut buttons = [[0.0_f32; 4]; 17];

        // 0..=4: Lower-left rectangular Sony switch strip (POWER, EQ ON, LINE, TAPE, DIMMER)
        let pwr_w = (68.0 * s).round().max(24.0);
        let pwr_y0 = (ry + 280.0 * s).round();
        let pwr_y1 = (ry + 308.0 * s).round();
        buttons[0] = [vx, pwr_y0, vx + pwr_w, pwr_y1];

        let sw_w = (68.0 * s).round().max(22.0);
        let sw_gap = (10.0 * s).round().max(3.0);
        let sw_x0 = (vx + pwr_w + 24.0 * s).round();
        let sw_y0 = (ry + 282.0 * s).round();
        let sw_y1 = (ry + 306.0 * s).round();
        for i in 0..4 {
            let x0 = sw_x0 + i as f32 * (sw_w + sw_gap);
            buttons[1 + i] = [x0, sw_y0, x0 + sw_w, sw_y1];
        }

        // 5..=8: Sculpted 4-way directional cursor keys (▲ +dB, ▼ -dB, ◄ BAND, BAND ►)
        buttons[5] = [
            (col_cx - 38.0 * s).round(),
            (pad_cy - 41.0 * s).round(),
            (col_cx + 38.0 * s).round(),
            (pad_cy - 16.0 * s).round(),
        ];
        buttons[6] = [
            (col_cx - 38.0 * s).round(),
            (pad_cy + 16.0 * s).round(),
            (col_cx + 38.0 * s).round(),
            (pad_cy + 41.0 * s).round(),
        ];
        buttons[7] = [
            (col_cx - 86.0 * s).round(),
            (pad_cy - 13.5 * s).round(),
            (col_cx - 20.0 * s).round(),
            (pad_cy + 13.5 * s).round(),
        ];
        buttons[8] = [
            (col_cx + 20.0 * s).round(),
            (pad_cy - 13.5 * s).round(),
            (col_cx + 86.0 * s).round(),
            (pad_cy + 13.5 * s).round(),
        ];

        // 9..=13: M1..M5 Preset Recall row with recessed cyan LED lenses above
        let btn_m_gap = (8.0 * s).round().max(2.0);
        let btn_m_w = ((col_w - 4.0 * btn_m_gap) / 5.0).floor().max(16.0);
        let btn_m_y0 = (ry + 182.0 * s).round();
        let btn_m_y1 = (ry + 206.0 * s).round();
        for i in 0..5 {
            let x0 = col_x0 + i as f32 * (btn_m_w + btn_m_gap);
            buttons[9 + i] = [x0, btn_m_y0, x0 + btn_m_w, btn_m_y1];
        }

        // 14..=16: CHARACTER / FLAT / DISPLAY utility row (aligned horizontally with lower-left strip)
        let btn_u_gap = (9.0 * s).round().max(2.0);
        let btn_u_w = ((col_w - 2.0 * btn_u_gap) / 3.0).floor().max(24.0);
        for i in 0..3 {
            let x0 = col_x0 + i as f32 * (btn_u_w + btn_u_gap);
            buttons[14 + i] = [x0, sw_y0, x0 + btn_u_w, sw_y1];
        }

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            scale,
            unit_s: s,
            deck_rect: [deck_x, deck_y, deck_w, deck_h],
            fascia_rect: [rx, ry, rw, rh],
            end_bevel_w,
            bay_seam_x,
            header_rule_y,
            lower_groove_y,
            vfd_rect: [vx, vy, vw, vh],
            sony_emblem_rect: [sony_x, sony_y, sony_w, sony_h],
            model_decal_rect: [mod_x, mod_y, mod_w, mod_h],
            cursor_header_xy,
            cursor_pad_rect: [pad_x, pad_y, pad_w, pad_h],
            cursor_center_xy: [col_cx, pad_cy],
            cursor_dish_r,
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.vfd_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.vfd_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    pub fn hit_test_knob(&self, _px: f32, _py: f32) -> Option<usize> {
        None
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<(usize, FaceplateButtonCommand)> {
        if !self.is_faceplate_2d {
            return None;
        }
        for (i, b) in self.buttons.iter().enumerate() {
            let has_top_led = i <= 4 || (9..=13).contains(&i);
            let y_pad_top = if has_top_led { 9.0 * self.unit_s } else { 0.0 };
            let y_pad_bot = if has_top_led { 2.0 } else { 0.0 };
            if px >= b[0] && px <= b[2] && py >= b[1] - y_pad_top && py <= b[3] + y_pad_bot {
                let cmd = match i {
                    0 => FaceplateButtonCommand::Seq711PowerStatus,
                    1 => FaceplateButtonCommand::ToggleSeq711EqOn,
                    2 => FaceplateButtonCommand::SelectSeq711Line,
                    3 => FaceplateButtonCommand::ToggleSeq711Tape,
                    4 => FaceplateButtonCommand::CycleSeq711Dimmer,
                    5 => FaceplateButtonCommand::Seq711CursorGainUp,
                    6 => FaceplateButtonCommand::Seq711CursorGainDown,
                    7 => FaceplateButtonCommand::Seq711CursorBandPrev,
                    8 => FaceplateButtonCommand::Seq711CursorBandNext,
                    9..=13 => FaceplateButtonCommand::SelectSeq711Memory((i - 9) as u8),
                    14 => FaceplateButtonCommand::ToggleSeq711Character,
                    15 => FaceplateButtonCommand::FlatSeq711Curve,
                    16 => FaceplateButtonCommand::CycleSeq711Display,
                    _ => return None,
                };
                return Some((i, cmd));
            }
        }
        None
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SonySeq711Uniform {
    pub canvas_and_mode: [f32; 4],   // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    pub deck_rect: [f32; 4],         // [deck_x, deck_y, deck_w, deck_h]
    pub fascia_rect: [f32; 4],       // [rx, ry, rw, rh]
    pub vfd_rect: [f32; 4],          // [vx, vy, vw, vh]
    pub seams_and_scale: [f32; 4],   // [bay_seam_x, header_rule_y, lower_groove_y, unit_s]
    pub bevel_and_flags: [f32; 4],   // [end_bevel_w, dimmer_gain, audio_energy, eq_on_01]
    pub sony_emblem_rect: [f32; 4],  // [x, y, w, h]
    pub model_decal_rect: [f32; 4],  // [x, y, w, h]
    pub cursor_pad_rect: [f32; 4],   // [x, y, w, h]
    pub cursor_center: [f32; 4],     // [cx, cy, dish_r, hover_btn_idx]
    pub buttons: [[f32; 4]; 17],
    pub btn_states: [[f32; 4]; 17],  // [led_amt, led_r, led_g, led_b]
}

impl Default for SonySeq711Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

fn load_first_font(candidates: &[&str]) -> Option<fontdue::Font> {
    for p in candidates {
        if let Ok(bytes) = std::fs::read(p) {
            if let Ok(f) = fontdue::Font::from_bytes(bytes, fontdue::FontSettings::default()) {
                return Some(f);
            }
        }
    }
    None
}

fn load_sans_bold() -> Option<fontdue::Font> {
    load_first_font(&[
        "C:\\Windows\\Fonts\\seguisb.ttf",
        "C:\\Windows\\Fonts\\segoeuib.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
        "C:\\Windows\\Fonts\\arialbd.ttf",
        "C:\\Windows\\Fonts\\arial.ttf",
    ])
}

#[derive(Clone, Copy, Debug)]
enum ArrowDir {
    Up,
    Down,
    Left,
    Right,
}

#[allow(clippy::too_many_arguments)]
fn stamp_arrow_triangle(
    pixels: &mut [u8],
    cw: usize,
    ch: usize,
    cx: f32,
    cy: f32,
    half_span: f32,
    dir: ArrowDir,
) {
    let (v0, v1, v2) = match dir {
        ArrowDir::Up => (
            (cx, cy - half_span * 0.78),
            (cx - half_span * 0.92, cy + half_span * 0.68),
            (cx + half_span * 0.92, cy + half_span * 0.68),
        ),
        ArrowDir::Down => (
            (cx, cy + half_span * 0.78),
            (cx - half_span * 0.92, cy - half_span * 0.68),
            (cx + half_span * 0.92, cy - half_span * 0.68),
        ),
        ArrowDir::Left => (
            (cx - half_span * 0.78, cy),
            (cx + half_span * 0.68, cy - half_span * 0.92),
            (cx + half_span * 0.68, cy + half_span * 0.92),
        ),
        ArrowDir::Right => (
            (cx + half_span * 0.78, cy),
            (cx - half_span * 0.68, cy - half_span * 0.92),
            (cx - half_span * 0.68, cy + half_span * 0.92),
        ),
    };

    let min_x = v0.0.min(v1.0).min(v2.0).floor().max(0.0) as usize;
    let max_x = v0.0.max(v1.0).max(v2.0).ceil().min(cw as f32) as usize;
    let min_y = v0.1.min(v1.1).min(v2.1).floor().max(0.0) as usize;
    let max_y = v0.1.max(v1.1).max(v2.1).ceil().min(ch as f32) as usize;

    let edge_signed_dist = |p: (f32, f32), a: (f32, f32), b: (f32, f32)| -> f32 {
        let ex = b.0 - a.0;
        let ey = b.1 - a.1;
        let len = (ex * ex + ey * ey).sqrt().max(1.0e-5);
        ((p.0 - a.0) * ey - (p.1 - a.1) * ex) / len
    };

    // Orient winding so interior is negative
    let area2 = (v1.0 - v0.0) * (v2.1 - v0.1) - (v2.0 - v0.0) * (v1.1 - v0.1);
    let (a, b, c) = if area2 >= 0.0 {
        (v0, v1, v2)
    } else {
        (v0, v2, v1)
    };

    for ry in min_y..max_y {
        let fy = ry as f32 + 0.5;
        let row = ry * cw;
        for rx in min_x..max_x {
            let fx = rx as f32 + 0.5;
            let d0 = edge_signed_dist((fx, fy), a, b);
            let d1 = edge_signed_dist((fx, fy), b, c);
            let d2 = edge_signed_dist((fx, fy), c, a);
            let sd = d0.max(d1).max(d2);
            let cov = (1.0 - ((sd + 0.5) / 1.0).clamp(0.0, 1.0)).clamp(0.0, 1.0);
            let u8c = (cov * 255.0).round() as u8;
            if u8c > pixels[row + rx] {
                pixels[row + rx] = u8c;
            }
        }
    }
}

fn measure_label_width(
    text: &str,
    font: Option<&fontdue::Font>,
    px_size: f32,
    tracking_px: f32,
) -> f32 {
    if let Some(f) = font {
        let mut w = 0.0_f32;
        for ch in text.chars() {
            w += f.metrics(ch, px_size).advance_width + tracking_px;
        }
        (w - tracking_px).max(0.0)
    } else {
        let ch_w = (px_size * 0.56).round().max(4.0);
        text.chars().count() as f32 * (ch_w + 2.0)
    }
}

#[allow(clippy::too_many_arguments)]
fn rasterize_centered_on_deck(
    pixels: &mut [u8],
    cw: usize,
    ch: usize,
    text: &str,
    font: Option<&fontdue::Font>,
    cx_px: f32,
    cy_px: f32,
    px_size: f32,
    tracking_px: f32,
    max_width_px: Option<f32>,
) {
    let mut size = px_size.round().max(6.5);
    let mut track = tracking_px;
    if let Some(max_w) = max_width_px {
        let measured = measure_label_width(text, font, size, track);
        if measured > max_w && measured > 1.0 {
            let shrink = (max_w / measured).clamp(0.55, 1.0);
            size = (size * shrink).floor().max(6.0);
            track *= shrink;
        }
    }
    let total_w = measure_label_width(text, font, size, track);
    let start_x = (cx_px - total_w * 0.5).round();

    if let Some(f) = font {
        let (ascent, descent) = f
            .horizontal_line_metrics(size)
            .map(|m| (m.ascent, m.descent))
            .unwrap_or((size * 0.78, -size * 0.22));
        let baseline_y = (cy_px + (ascent + descent) * 0.5).round();

        let mut pen_x = start_x;
        for ch_c in text.chars() {
            let (metrics, bitmap) = f.rasterize(ch_c, size);
            let gx0 = (pen_x + metrics.xmin as f32).round() as i32;
            let gy0 = (baseline_y - metrics.ymin as f32 - metrics.height as f32).round() as i32;
            for by in 0..metrics.height {
                let dst_y = gy0 + by as i32;
                if dst_y < 0 || dst_y >= ch as i32 {
                    continue;
                }
                let row_off = dst_y as usize * cw;
                for bx in 0..metrics.width {
                    let dst_x = gx0 + bx as i32;
                    if dst_x < 0 || dst_x >= cw as i32 {
                        continue;
                    }
                    let cov = bitmap[by * metrics.width + bx];
                    let idx = row_off + dst_x as usize;
                    if cov > pixels[idx] {
                        pixels[idx] = cov;
                    }
                }
            }
            pen_x += metrics.advance_width + track;
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn rasterize_arrow_and_label(
    pixels: &mut [u8],
    cw: usize,
    ch: usize,
    label: &str,
    dir: ArrowDir,
    arrow_first: bool,
    font: Option<&fontdue::Font>,
    cx_px: f32,
    cy_px: f32,
    px_size: f32,
    s: f32,
) {
    let size = px_size.round().max(6.5);
    let track = 0.22 * s;
    let txt_w = measure_label_width(label, font, size, track);
    let arrow_half = (size * 0.36).max(2.6);
    let arrow_w = arrow_half * 1.9;
    let gap = (4.2 * s).max(2.5);
    let total_w = arrow_w + gap + txt_w;
    let left_x = cx_px - total_w * 0.5;
    if arrow_first {
        stamp_arrow_triangle(pixels, cw, ch, left_x + arrow_w * 0.5, cy_px, arrow_half, dir);
        rasterize_centered_on_deck(
            pixels,
            cw,
            ch,
            label,
            font,
            left_x + arrow_w + gap + txt_w * 0.5,
            cy_px,
            size,
            track,
            None,
        );
    } else {
        rasterize_centered_on_deck(
            pixels,
            cw,
            ch,
            label,
            font,
            left_x + txt_w * 0.5,
            cy_px,
            size,
            track,
            None,
        );
        stamp_arrow_triangle(
            pixels,
            cw,
            ch,
            left_x + txt_w + gap + arrow_w * 0.5,
            cy_px,
            arrow_half,
            dir,
        );
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Seq711SilkCacheKey {
    deck_w: u32,
    deck_h: u32,
    bay_seam_rel_x: i32,
}

fn create_silk_tex(device: &wgpu::Device, w: u32, h: u32) -> (wgpu::Texture, wgpu::TextureView) {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("sonora_seq_711_silk_deck_1to1"),
        size: wgpu::Extent3d {
            width: w.max(1),
            height: h.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::R8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view)
}

/// Dedicated static GPU compositor for `hw-seq-711` (`Sony SEQ-711`).
/// Reuses shared `SONY` chrome wordmark GPU texture via `SonySharedBrandDecals`.
pub struct SonySeq711Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_model: DecalTexture,
    sans_font: Option<fontdue::Font>,
    silk_tex: wgpu::Texture,
    silk_view: wgpu::TextureView,
    silk_w: u32,
    silk_h: u32,
    silk_pixels: Vec<u8>,
    silk_cache_key: Option<Seq711SilkCacheKey>,
    silk_vram_bytes: u64,
}

impl SonySeq711Faceplate {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
        let shared = SonySharedBrandDecals::new(device, queue);
        Self::new_with_shared(device, queue, shared)
    }

    pub fn new_with_shared(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        shared: SonySharedBrandDecals,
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
            label: Some("sonora_seq_711_fp_bgl"),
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
                tex_entry(1), // t_disp (live dual-stereo VFD)
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(3), // t_silk (1:1 deck-space control silkscreen)
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(5), // t_decal_sony (shared)
                tex_entry(6), // t_decal_model (sony_seq_711_model_silk.png)
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_sony_seq_711_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_sony_seq_711.wgsl").into(),
            ),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_seq_711_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_seq_711_fp_pipeline"),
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
            label: Some("sonora_seq_711_fp_uniform"),
            size: std::mem::size_of::<SonySeq711Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_seq_711_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);

        // Reuse shared SONY wordmark GPU texture; load only the SEQ-711 model silkscreen decal.
        let decal_sony = shared.sony_wordmark;
        let decal_model =
            DecalTexture::from_branding_file(device, queue, "sony_seq_711_model_silk.png");

        let (silk_tex, silk_view) = create_silk_tex(device, 1, 1);

        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_sony,
            decal_model,
            sans_font: load_sans_bold(),
            silk_tex,
            silk_view,
            silk_w: 1,
            silk_h: 1,
            silk_pixels: Vec::new(),
            silk_cache_key: None,
            silk_vram_bytes: 0,
        }
    }

    pub fn silk_dimensions(&self) -> (u32, u32) {
        (self.silk_w, self.silk_h)
    }

    pub fn release_silkscreen(&mut self, device: &wgpu::Device) -> i64 {
        if self.silk_w == 1 && self.silk_h == 1 && self.silk_vram_bytes == 0 {
            return 0;
        }
        let old = self.silk_vram_bytes as i64;
        let (tex, view) = create_silk_tex(device, 1, 1);
        self.silk_tex = tex;
        self.silk_view = view;
        self.silk_w = 1;
        self.silk_h = 1;
        self.silk_pixels.clear();
        self.silk_pixels.shrink_to_fit();
        self.silk_cache_key = None;
        self.silk_vram_bytes = 0;
        -old
    }

    pub fn ensure_deck_silkscreen(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        layout: &SonySeq711Layout,
    ) -> i64 {
        if !layout.is_faceplate_2d {
            return self.release_silkscreen(device);
        }
        let dw = (layout.deck_rect[2].round() as u32).clamp(1, crate::quality::MAX_RENDER_WIDTH_PX);
        let dh = (layout.deck_rect[3].round() as u32).clamp(1, crate::quality::MAX_RENDER_HEIGHT_PX);
        let key = Seq711SilkCacheKey {
            deck_w: dw,
            deck_h: dh,
            bay_seam_rel_x: (layout.bay_seam_x - layout.deck_rect[0]).round() as i32,
        };
        if self.silk_cache_key == Some(key) {
            return 0;
        }

        let old_bytes = self.silk_vram_bytes as i64;
        if self.silk_w != dw || self.silk_h != dh {
            let (tex, view) = create_silk_tex(device, dw, dh);
            self.silk_tex = tex;
            self.silk_view = view;
            self.silk_w = dw;
            self.silk_h = dh;
        }
        let cw = dw as usize;
        let ch = dh as usize;
        self.silk_pixels.resize(cw * ch, 0);
        self.silk_pixels.fill(0);

        let dx = layout.deck_rect[0];
        let dy = layout.deck_rect[1];
        let s = layout.unit_s;
        let sans = self.sans_font.as_ref();

        // Lower-left switch strip labels (POWER, EQ ON, LINE, TAPE, DIMMER)
        for (i, label) in SEQ711_LEFT_BTNS.iter().enumerate() {
            let b = layout.buttons[i];
            let max_bw = ((b[2] - b[0]) - 6.0 * s.max(1.0)).max(12.0);
            let px_sz = if i == 0 { 8.4 * s } else { 7.8 * s };
            rasterize_centered_on_deck(
                &mut self.silk_pixels,
                cw,
                ch,
                label,
                sans,
                (b[0] + b[2]) * 0.5 - dx,
                (b[1] + b[3]) * 0.5 - dy,
                px_sz,
                0.30 * s,
                Some(max_bw),
            );
        }

        // Right-bay header legend: ELECTRONIC CURSOR CONTROL
        rasterize_centered_on_deck(
            &mut self.silk_pixels,
            cw,
            ch,
            "ELECTRONIC CURSOR CONTROL",
            sans,
            layout.cursor_header_xy[0] - dx,
            layout.cursor_header_xy[1] - dy,
            7.8 * s,
            0.70 * s,
            Some((layout.fascia_rect[0] + layout.fascia_rect[2] - layout.bay_seam_x - 36.0 * s).max(80.0)),
        );

        // 4-Way Cursor Pad directional legends with analytical arrow triangles
        let pad_specs = [
            (5usize, "+dB", ArrowDir::Up, true),
            (6usize, "-dB", ArrowDir::Down, true),
            (7usize, "BAND", ArrowDir::Left, true),
            (8usize, "BAND", ArrowDir::Right, false),
        ];
        for (bi, lbl, dir, arrow_first) in pad_specs {
            let b = layout.buttons[bi];
            rasterize_arrow_and_label(
                &mut self.silk_pixels,
                cw,
                ch,
                lbl,
                dir,
                arrow_first,
                sans,
                (b[0] + b[2]) * 0.5 - dx,
                (b[1] + b[3]) * 0.5 - dy,
                7.6 * s,
                s,
            );
        }

        // Preset Memory header centered between cursor pad bezel and M1..M5 LED lenses
        let m0 = layout.buttons[9];
        let m4 = layout.buttons[13];
        rasterize_centered_on_deck(
            &mut self.silk_pixels,
            cw,
            ch,
            "MEMORY",
            sans,
            (m0[0] + m4[2]) * 0.5 - dx,
            (m0[1] - 13.0 * s) - dy,
            6.8 * s,
            0.85 * s,
            None,
        );

        // M1..M5 Preset Recall button legends
        for (i, label) in SEQ711_MEM_BTNS.iter().enumerate() {
            let b = layout.buttons[9 + i];
            let max_bw = ((b[2] - b[0]) - 6.0 * s.max(1.0)).max(10.0);
            rasterize_centered_on_deck(
                &mut self.silk_pixels,
                cw,
                ch,
                label,
                sans,
                (b[0] + b[2]) * 0.5 - dx,
                (b[1] + b[3]) * 0.5 - dy,
                8.2 * s,
                0.35 * s,
                Some(max_bw),
            );
        }

        // CHARACTER / FLAT / DISPLAY utility button legends
        for (i, label) in SEQ711_UTIL_BTNS.iter().enumerate() {
            let b = layout.buttons[14 + i];
            let max_bw = ((b[2] - b[0]) - 8.0 * s.max(1.0)).max(16.0);
            rasterize_centered_on_deck(
                &mut self.silk_pixels,
                cw,
                ch,
                label,
                sans,
                (b[0] + b[2]) * 0.5 - dx,
                (b[1] + b[3]) * 0.5 - dy,
                7.4 * s,
                0.32 * s,
                Some(max_bw),
            );
        }

        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.silk_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &self.silk_pixels,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(dw),
                rows_per_image: Some(dh),
            },
            wgpu::Extent3d {
                width: dw,
                height: dh,
                depth_or_array_layers: 1,
            },
        );

        self.silk_cache_key = Some(key);
        let new_bytes = (cw as u64) * (ch as u64);
        self.silk_vram_bytes = new_bytes;
        new_bytes as i64 - old_bytes
    }

    #[allow(clippy::too_many_arguments)]
    pub fn build_uniform(
        &self,
        layout: &SonySeq711Layout,
        state: &SonySeq711State,
        audio_energy: f32,
        hovered_btn: i32,
    ) -> SonySeq711Uniform {
        let emerald = [0.220, 0.949, 0.596];
        let vermilion = [1.000, 0.369, 0.227]; // #FF5E3A
        let amber = [1.000, 0.620, 0.200];
        let cyan = [0.298, 0.949, 1.000];      // #4CF2FF

        let dim_g = state.dimmer_gain();
        let mut btn_states = [[0.0_f32; 4]; 17];
        // Lower-left switches
        btn_states[0] = [1.0, emerald[0], emerald[1], emerald[2]]; // POWER
        btn_states[1] = [if state.eq_on { 1.0 } else { 0.0 }, vermilion[0], vermilion[1], vermilion[2]];
        btn_states[2] = [if !state.tape_monitor { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        btn_states[3] = [if state.tape_monitor { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        btn_states[4] = [dim_g, cyan[0], cyan[1], cyan[2]];
        // 4-Way cursor keys (no top LEDs, subtle cyan tint hint on hover only)
        for i in 5..9 {
            btn_states[i] = [0.0, cyan[0], cyan[1], cyan[2]];
        }
        // M1..M5 preset recall cyan LED lenses
        for i in 0..5 {
            let active = state.active_memory == i as u8;
            btn_states[9 + i] = [if active { 1.0 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        }
        // Utility row (active highlight tint on CHARACTER / DISPLAY)
        btn_states[14] = [if state.peak_hold_on { 0.85 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        btn_states[15] = [0.0, vermilion[0], vermilion[1], vermilion[2]];
        btn_states[16] = [
            if state.display_mode != Seq711DisplayMode::SpectrumOnly {
                0.75
            } else {
                0.0
            },
            vermilion[0],
            vermilion[1],
            vermilion[2],
        ];

        SonySeq711Uniform {
            canvas_and_mode: [
                layout.vp_w,
                layout.vp_h,
                layout.top_inset_px,
                if layout.is_faceplate_2d { 1.0 } else { 0.0 },
            ],
            deck_rect: layout.deck_rect,
            fascia_rect: layout.fascia_rect,
            vfd_rect: layout.vfd_rect,
            seams_and_scale: [
                layout.bay_seam_x,
                layout.header_rule_y,
                layout.lower_groove_y,
                layout.unit_s,
            ],
            bevel_and_flags: [
                layout.end_bevel_w,
                dim_g,
                audio_energy.clamp(0.0, 1.0),
                if state.eq_on { 1.0 } else { 0.0 },
            ],
            sony_emblem_rect: layout.sony_emblem_rect,
            model_decal_rect: layout.model_decal_rect,
            cursor_pad_rect: layout.cursor_pad_rect,
            cursor_center: [
                layout.cursor_center_xy[0],
                layout.cursor_center_xy[1],
                layout.cursor_dish_r,
                hovered_btn as f32,
            ],
            buttons: layout.buttons,
            btn_states,
        }
    }

    pub fn draw(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        enc: &mut wgpu::CommandEncoder,
        hdr_target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        uniform: &SonySeq711Uniform,
    ) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(uniform));
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_seq_711_fp_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(display_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&self.silk_view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::Sampler(&self.decal_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&self.decal_sony.view),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(&self.decal_model.view),
                },
            ],
        });
        let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_seq_711_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: hdr_target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color {
                        r: 0.002,
                        g: 0.002,
                        b: 0.003,
                        a: 1.0,
                    }),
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

#[cfg(test)]
mod tests {
    use super::*;

    fn rects_overlap(a: [f32; 4], b: [f32; 4]) -> bool {
        a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
    }

    #[test]
    fn seq_711_layout_respects_decals_zero_overlap_and_all_17_hit_tests() {
        let l1080 = SonySeq711Layout::compute(1920, 1080, 56.0, PresentationMode::FrontFaceplate2D);
        let ratio = l1080.deck_rect[2] / l1080.deck_rect[3];
        assert!(
            (ratio - (SEQ711_DECK_REF_W / SEQ711_DECK_REF_H)).abs() < 0.02,
            "unexpected SEQ-711 ratio {ratio}"
        );
        assert_eq!(l1080.deck_rect, l1080.fascia_rect, "SEQ-711 has full-metal chassis, no wood cheeks");
        assert!(l1080.deck_rect[1] >= 56.0);

        // Native AR preserved for both Nano-Banana decals
        assert!((l1080.sony_emblem_rect[2] / l1080.sony_emblem_rect[3] - SONY_WORDMARK_AR).abs() < 1.0e-4);
        assert!((l1080.model_decal_rect[2] / l1080.model_decal_rect[3] - SONY_SEQ_711_SILK_AR).abs() < 1.0e-4);

        // VFD occupies ~68% left bay and does not intersect right-bay seam or model decal
        assert!(l1080.vfd_rect[0] + l1080.vfd_rect[2] < l1080.bay_seam_x);
        assert!(l1080.model_decal_rect[0] > l1080.bay_seam_x);
        assert!(
            l1080.model_decal_rect[0] + l1080.model_decal_rect[2]
                < l1080.fascia_rect[0] + l1080.fascia_rect[2]
        );

        // Zero AABB overlap among all 17 interactive buttons
        for i in 0..17 {
            for j in (i + 1)..17 {
                assert!(
                    !rects_overlap(l1080.buttons[i], l1080.buttons[j]),
                    "buttons {i} and {j} overlap: {:?} vs {:?}",
                    l1080.buttons[i],
                    l1080.buttons[j]
                );
            }
        }

        // Verify all 17 hit-tests map cleanly to their exact commands
        let expected = [
            FaceplateButtonCommand::Seq711PowerStatus,
            FaceplateButtonCommand::ToggleSeq711EqOn,
            FaceplateButtonCommand::SelectSeq711Line,
            FaceplateButtonCommand::ToggleSeq711Tape,
            FaceplateButtonCommand::CycleSeq711Dimmer,
            FaceplateButtonCommand::Seq711CursorGainUp,
            FaceplateButtonCommand::Seq711CursorGainDown,
            FaceplateButtonCommand::Seq711CursorBandPrev,
            FaceplateButtonCommand::Seq711CursorBandNext,
            FaceplateButtonCommand::SelectSeq711Memory(0),
            FaceplateButtonCommand::SelectSeq711Memory(1),
            FaceplateButtonCommand::SelectSeq711Memory(2),
            FaceplateButtonCommand::SelectSeq711Memory(3),
            FaceplateButtonCommand::SelectSeq711Memory(4),
            FaceplateButtonCommand::ToggleSeq711Character,
            FaceplateButtonCommand::FlatSeq711Curve,
            FaceplateButtonCommand::CycleSeq711Display,
        ];
        for (i, exp) in expected.iter().enumerate() {
            let b = l1080.buttons[i];
            assert_eq!(
                l1080.hit_test_button((b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5),
                Some((i, *exp)),
                "button {i} hit-test mismatch"
            );
        }

        // BareSpectrum spans 100% of 5K viewport edge-to-edge
        let lbare = SonySeq711Layout::compute(5120, 1440, 56.0, PresentationMode::BareSpectrum);
        assert_eq!(lbare.display_target_size(), (5120, 1440));
    }

    #[test]
    fn seq_711_state_cursor_memory_flat_and_dimmer_work() {
        let mut st = SonySeq711State::default();
        assert_eq!(st.active_memory, 0);
        assert_eq!(st.selected_band, 3);
        assert_eq!(st.active_curve_db()[3], -2);

        st.step_gain_db(2);
        assert_eq!(st.active_curve_db()[3], 0);
        for _ in 0..10 {
            st.step_gain_db(2);
        }
        assert_eq!(st.active_curve_db()[3], 12);
        for _ in 0..16 {
            st.step_gain_db(-2);
        }
        assert_eq!(st.active_curve_db()[3], -12);

        st.step_band_prev();
        assert_eq!(st.selected_band, 2);
        for _ in 0..5 {
            st.step_band_next();
        }
        assert_eq!(st.selected_band, 0);
        st.step_band_prev();
        assert_eq!(st.selected_band, 6);

        st.flatten_active_curve();
        assert_eq!(st.active_curve_db(), [0; 7]);

        st.select_memory(1);
        assert_eq!(st.active_memory, 1);
        assert_eq!(st.active_curve_db(), SEQ711_FACTORY_CURVES_DB[1]);

        assert_eq!(st.dimmer_gain(), 1.0);
        st.cycle_dimmer();
        assert_eq!(st.dimmer_gain(), 0.70);
        st.cycle_dimmer();
        assert_eq!(st.dimmer_gain(), 0.44);
        st.cycle_dimmer();
        assert_eq!(st.dimmer_gain(), 1.0);

        assert_eq!(
            st.display_mode.vfd_header_legend(true),
            "DUAL CHANNEL SPECTRUM + EQ OVERLAY"
        );
        assert_eq!(
            st.cycle_display_mode().vfd_header_legend(true),
            "DUAL CHANNEL SPECTRUM ANALYZER"
        );
        assert_eq!(
            st.cycle_display_mode().vfd_header_legend(true),
            "PROGRAMMABLE 7-BAND EQ CURVE"
        );
    }
}
