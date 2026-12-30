use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{DspChainState, PresentationMode, SoundfieldVenue};

use crate::faceplates::decal::{
    create_decal_trilinear_sampler, DecalTexture, SonySharedBrandDecals,
};
use crate::faceplates::FaceplateButtonCommand;

pub const E2000_DECK_REF_W: f32 = 1120.0;
pub const E2000_DECK_REF_H: f32 = 462.0;

// Native pixel aspect ratios of the 4 Nano-Banana 2K transparent RGBA header decals.
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_ES_INGOT_AR: f32 = 667.0 / 418.0;
pub const SONY_SERIES2000_AR: f32 = 967.0 / 159.0;
pub const SONY_MODEL_SILK_AR: f32 = 1313.0 / 139.0;

/// Legacy fixed-slot count retained for uniform layout compatibility.
pub const E2000_SILK_SLOTS: usize = 24;

pub const E2000_SOURCES: [&str; 9] = [
    "VIDEO 1", "VIDEO 2", "OPTICAL", "COAX", "TUNER", "PHONO", "CD", "DAT", "TAPE",
];

pub const E2000_BTN_LABELS: [&str; 18] = [
    "POWER", "HALL", "CHURCH", "JAZZ", "PLATE", "CONTOUR", "AIR HX", "FLAT", "DISPLAY",
    "VIDEO 1", "VIDEO 2", "OPTICAL", "COAX", "TUNER", "PHONO", "CD", "DAT", "TAPE",
];

/// Interactive panel-local state for the bespoke `Sony ES TA-E2000ESD` front panel.
#[derive(Clone, Copy, Debug)]
pub struct SonyTaE2000State {
    pub active_source: u8,
    pub source_explicitly_selected: bool,
    pub air_hx_enabled: bool,
    pub dimmer_idx: u8,
}

impl Default for SonyTaE2000State {
    fn default() -> Self {
        Self {
            active_source: 6, // Default lit tally LED: CD
            source_explicitly_selected: false, // VFD header starts on OPTICAL 1 until clicked
            air_hx_enabled: false,
            dimmer_idx: 0, // 100% brightness
        }
    }
}

impl SonyTaE2000State {
    pub fn select_source(&mut self, idx: u8) {
        self.active_source = idx.min(8);
        self.source_explicitly_selected = true;
    }

    pub fn cycle_dimmer(&mut self) -> u8 {
        self.dimmer_idx = (self.dimmer_idx + 1) % 3;
        self.dimmer_idx
    }

    pub fn dimmer_gain(&self) -> f32 {
        match self.dimmer_idx {
            1 => 0.76,
            2 => 0.54,
            _ => 1.0,
        }
    }

    /// `0.0` defaults VFD telemetry header to `"OPTICAL 1"`; `1.0..=9.0` selects clicked input.
    pub fn vfd_source_code(&self) -> f32 {
        if !self.source_explicitly_selected {
            0.0
        } else {
            (self.active_source.min(8) + 1) as f32
        }
    }
}

/// Complete pixel-snapped `1120 : 462` orthographic layout for `hw-ta-e2000`.
#[derive(Clone, Copy, Debug)]
pub struct SonyTaE2000Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub cheek_w: f32,
    pub seam_w: f32,
    pub header_rule_y: f32,
    pub vfd_rect: [f32; 4],
    pub bay_rect: [f32; 4],
    /// Native aspect-ratio decal rects `[x, y, w, h]`.
    pub sony_emblem_rect: [f32; 4],
    pub es_badge_rect: [f32; 4],
    pub series_badge_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    /// `[0] = SPACE MIX`, `[1] = ROOM SIZE`, `[2] = MASTER ATTENUATOR`
    pub knobs: [[f32; 4]; 3],
    /// `0` = POWER, `1..=8` = upper row, `9..=17` = source selector row
    pub buttons: [[f32; 4]; 18],
}

impl SonyTaE2000Layout {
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
                cheek_w: 0.0,
                seam_w: 0.0,
                header_rule_y: 0.0,
                vfd_rect: [0.0, 0.0, w, h],
                bay_rect: [0.0; 4],
                sony_emblem_rect: [0.0; 4],
                es_badge_rect: [0.0; 4],
                series_badge_rect: [0.0; 4],
                model_decal_rect: [0.0; 4],
                phones_jack: [0.0; 4],
                knobs: [[0.0; 4]; 3],
                buttons: [[0.0; 4]; 18],
            };
        }

        // Aspect-preserving centered 1120:462 deck stage (max_width <= 93% viewport, clear of dock).
        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.90).min(avail_h - 28.0).max(115.0);
        let scale = (max_w / E2000_DECK_REF_W).min(max_h / E2000_DECK_REF_H);
        let deck_w = (E2000_DECK_REF_W * scale).round();
        let deck_h = (E2000_DECK_REF_H * scale).round();
        let deck_x = ((w - deck_w) * 0.5).round();
        let deck_y = (inset + (avail_h - deck_h) * 0.50)
            .round()
            .max(inset + 14.0);

        // Santos rosewood side cheeks (2.5% deck width each) + crisp recessed reveal groove.
        let cheek_w = (deck_w * 0.025).round().max(6.0);
        let seam_w = (2.0 * scale.clamp(0.75, 2.5)).round().max(2.0);
        let rx = (deck_x + cheek_w + seam_w).round();
        let rw = (deck_w - 2.0 * (cheek_w + seam_w)).max(200.0).round();
        let proud_y = (1.5 * scale).round().max(1.0);
        let ry = (deck_y + proud_y).round();
        let rh = (deck_h - 2.0 * proud_y).max(100.0).round();

        let s = rw / 1060.0;
        let header_cy = (ry + 0.048 * rh).round();
        let header_rule_y = (ry + 0.092 * rh).round();

        // Exact TA-E2000ESD VFD opening (77.5% rw x 61.5% rh at (2.5%, 11.7%)).
        let vx = (rx + 0.025 * rw).round();
        let vy = (ry + 0.117 * rh).round();
        let vw = (0.775 * rw).round();
        let vh = (0.615 * rh).round();

        // Large right-hand MASTER ATTENUATOR wheel (r = 4.5% rw, cx = rx + rw - 8.8% rw).
        let att_cx = (rx + rw - 0.088 * rw).round();
        let att_cy = (vy + 0.5 * vh).round();
        let att_r = (0.045 * rw).round().max(12.0);

        // Recessed lower flip-down control bay spanning full inner fascia content width.
        let bay_x = vx;
        let bay_w = (0.950 * rw).round();
        let bay_y = (vy + vh + 0.039 * rh).round();
        let bay_h = ((ry + rh - 0.030 * rh) - bay_y).round().max(36.0);

        // Upper fascia header branding decals — integer-snapped x/y/h, exact native aspect ratio (`w = h * AR`).
        let sony_h = (19.5 * s).round().max(6.0);
        let sony_w = sony_h * SONY_WORDMARK_AR;
        let sony_x = (vx - sony_w * (12.0 / 1537.0)).round();
        let sony_y = (header_cy - sony_h * 0.5).round();

        let es_h = (22.5 * s).round().max(7.0);
        let es_w = es_h * SONY_ES_INGOT_AR;
        let es_x = (sony_x + sony_w + 10.5 * s).round();
        let es_y = (header_cy - es_h * 0.5).round();

        let ser_h = (19.0 * s).round().max(6.0);
        let ser_w = ser_h * SONY_SERIES2000_AR;
        let ser_x = (es_x + es_w + 10.0 * s).round();
        let ser_y = (header_cy - ser_h * 0.5).round();

        let right_margin = rx + rw - 0.025 * rw;
        let mod_h = (19.5 * s).round().max(6.0);
        let mod_w = mod_h * SONY_MODEL_SILK_AR;
        let mod_x = (right_margin - mod_w * (1.0 - 10.0 / 1313.0)).round();
        let mod_y = (header_cy - mod_h * 0.5).round();

        // Control Bay internal geometry (relative to bay_h so it remains balanced at any resolution).
        let btn_h = (22.0 * s).clamp(10.0, bay_h * 0.28).round();
        let row0_y = (bay_y + bay_h * 0.21).round();
        let row1_y = (bay_y + bay_h * 0.64).round();

        let pwr_x0 = (bay_x + 15.0 * s).round();
        let pwr_w = (54.0 * s).round().max(24.0);
        let phones_cx = (bay_x + 102.0 * s).round();
        let phones_cy = (bay_y + bay_h * 0.43).round();
        let phones_r = (10.5 * s).round().max(4.0);

        let bank_x0 = (bay_x + 138.0 * s).round();
        let bank_x1 = (bay_x + bay_w - 186.0 * s).round();
        let bank_w = (bank_x1 - bank_x0).max(160.0);

        let mut buttons = [[0.0_f32; 4]; 18];
        buttons[0] = [pwr_x0, row0_y, pwr_x0 + pwr_w, row0_y + btn_h];

        // Upper row: 8 sculpted tactile pushbuttons with crisp recessed gap channels.
        let gap_u = (5.5 * s).max(2.0).round();
        let bw_u = ((bank_w - gap_u * 7.0) / 8.0).floor().max(14.0);
        let total_u = bw_u * 8.0 + gap_u * 7.0;
        let ux_start = (bank_x0 + (bank_w - total_u) * 0.5).round();
        for i in 0..8 {
            let x0 = ux_start + i as f32 * (bw_u + gap_u);
            buttons[1 + i] = [x0, row0_y, x0 + bw_u, row0_y + btn_h];
        }

        // Lower row: 9 contiguous sculpted ES source selector buttons.
        let gap_l = (2.0 * s).max(1.0).round();
        let bw_l = ((bank_w - gap_l * 8.0) / 9.0).floor().max(12.0);
        let total_l = bw_l * 9.0 + gap_l * 8.0;
        let lx_start = (bank_x0 + (bank_w - total_l) * 0.5).round();
        for i in 0..9 {
            let x0 = lx_start + i as f32 * (bw_l + gap_l);
            buttons[9 + i] = [x0, row1_y, x0 + bw_l, row1_y + btn_h];
        }

        // Twin right-end sub-knobs (SPACE MIX & ROOM SIZE) + large MASTER ATTENUATOR.
        let sub_r = (20.0 * s).round().max(8.0);
        let sub_cy = (bay_y + bay_h * 0.45).round();
        let mix_cx = (bay_x + bay_w - 128.0 * s).round();
        let room_cx = (bay_x + bay_w - 48.0 * s).round();

        let knobs = [
            [mix_cx, sub_cy, sub_r, 0.5],
            [room_cx, sub_cy, sub_r, 0.5],
            [att_cx, att_cy, att_r, 0.33],
        ];

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            scale,
            unit_s: s,
            deck_rect: [deck_x, deck_y, deck_w, deck_h],
            fascia_rect: [rx, ry, rw, rh],
            cheek_w,
            seam_w,
            header_rule_y,
            vfd_rect: [vx, vy, vw, vh],
            bay_rect: [bay_x, bay_y, bay_w, bay_h],
            sony_emblem_rect: [sony_x, sony_y, sony_w, sony_h],
            es_badge_rect: [es_x, es_y, es_w, es_h],
            series_badge_rect: [ser_x, ser_y, ser_w, ser_h],
            model_decal_rect: [mod_x, mod_y, mod_w, mod_h],
            phones_jack: [phones_cx, phones_cy, phones_r, 0.0],
            knobs,
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.vfd_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.vfd_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    /// Maps knob hit-test index to `sonora-app` slots: `0` = SPACE MIX (param 0),
    /// `1` = ROOM SIZE (param 1), `3` = MASTER ATTENUATOR (Input Gain).
    pub fn hit_test_knob(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        let map_idx = [0usize, 1usize, 3usize];
        for (i, k) in self.knobs.iter().enumerate() {
            let dx = px - k[0];
            let dy = py - k[1];
            let hit_r = k[2] + 8.0 * self.unit_s.max(0.7);
            if dx * dx + dy * dy <= hit_r * hit_r {
                return Some(map_idx[i]);
            }
        }
        None
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<(usize, FaceplateButtonCommand)> {
        if !self.is_faceplate_2d {
            return None;
        }
        for (i, b) in self.buttons.iter().enumerate() {
            if px >= b[0] && px <= b[2] && py >= b[1] - 5.0 && py <= b[3] + 2.0 {
                let cmd = match i {
                    0 => FaceplateButtonCommand::CycleVfdDimmer,
                    1 => FaceplateButtonCommand::SelectVenue(SoundfieldVenue::Hall1),
                    2 => FaceplateButtonCommand::SelectVenue(SoundfieldVenue::Church),
                    3 => FaceplateButtonCommand::SelectVenue(SoundfieldVenue::JazzClub),
                    4 => FaceplateButtonCommand::SelectVenue(SoundfieldVenue::Studio),
                    5 => FaceplateButtonCommand::ToggleDbfb,
                    6 => FaceplateButtonCommand::ToggleAirHx,
                    7 => FaceplateButtonCommand::FlatSourceDirect,
                    8 => FaceplateButtonCommand::SwitchBareSpectrum,
                    9..=17 => FaceplateButtonCommand::SelectSource((i - 9) as u8),
                    _ => return None,
                };
                return Some((i, cmd));
            }
        }
        None
    }
}

/// Strictly 16-byte-aligned WGSL uniform layout for `faceplate_sony_ta_e2000.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SonyTaE2000Uniform {
    pub canvas_and_mode: [f32; 4],
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub bay_rect: [f32; 4],
    pub cheek_and_scale: [f32; 4],
    pub sony_emblem_rect: [f32; 4],
    pub es_badge_rect: [f32; 4],
    pub series_badge_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    pub optics_and_hover: [f32; 4],
    pub hover_btn_and_audio: [f32; 4],
    pub knobs: [[f32; 4]; 3],
    pub buttons: [[f32; 4]; 18],
    pub btn_states: [[f32; 4]; 18],
    pub silk_rects: [[f32; 4]; E2000_SILK_SLOTS],
}

impl Default for SonyTaE2000Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

// -----------------------------------------------------------------------------
// High-DPI Native-Pixel Control Silkscreen Font Atlas (knobs, jacks, pushbuttons)
// -----------------------------------------------------------------------------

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

/// Analytical anti-aliased infinity symbol (`∞`) when a TTF lacks Unicode U+221E.
fn stamp_infinity_canvas(
    pixels: &mut [u8],
    cw: usize,
    ch: usize,
    pen_x: f32,
    cy: f32,
    px_size: f32,
) -> f32 {
    let r = (px_size * 0.24).max(2.0);
    let sep = r * 1.02;
    let stroke = (px_size * 0.11).max(0.95);
    let w = (sep * 2.0 + r * 2.0 + stroke + 2.0).ceil();
    let cx = pen_x + w * 0.5;
    let x0 = (cx - w * 0.5 - 1.0).floor().max(0.0) as usize;
    let x1 = (cx + w * 0.5 + 1.0).ceil().min(cw as f32) as usize;
    let y0 = (cy - r - stroke - 1.0).floor().max(0.0) as usize;
    let y1 = (cy + r + stroke + 1.0).ceil().min(ch as f32) as usize;
    for ry in y0..y1 {
        let dy = ry as f32 + 0.5 - cy;
        let row = ry * cw;
        for rx in x0..x1 {
            let fx = rx as f32 + 0.5 - cx;
            let d1 = ((fx + sep) * (fx + sep) + dy * dy).sqrt() - r;
            let d2 = ((fx - sep) * (fx - sep) + dy * dy).sqrt() - r;
            let d = d1.abs().min(d2.abs()) - stroke * 0.5;
            let cov = (1.0 - ((d + 0.5) / 1.0).clamp(0.0, 1.0)).clamp(0.0, 1.0);
            let u8c = (cov * 255.0).round() as u8;
            if u8c > pixels[row + rx] {
                pixels[row + rx] = u8c;
            }
        }
    }
    w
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
            if ch == '∞' && f.lookup_glyph_index(ch) == 0 {
                let r = (px_size * 0.24).max(2.0);
                let stroke = (px_size * 0.11).max(0.95);
                w += (r * 4.04 + stroke + 2.0).ceil() + tracking_px;
            } else {
                w += f.metrics(ch, px_size).advance_width + tracking_px;
            }
        }
        (w - tracking_px).max(0.0)
    } else {
        let ch_w = (px_size * 0.56).round().max(4.0);
        text.chars().count() as f32 * (ch_w + 2.0)
    }
}

/// Rasterizes a silkscreen label centered at deck-local integer pixels `(cx_px, cy_px)`
/// directly at its live physical pixel font size with zero bilinear scaling.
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
    let mut size = px_size.round().max(7.0);
    let mut track = tracking_px;
    if let Some(max_w) = max_width_px {
        let measured = measure_label_width(text, font, size, track);
        if measured > max_w && measured > 1.0 {
            let shrink = (max_w / measured).clamp(0.55, 1.0);
            size = (size * shrink).floor().max(6.5);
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
        let cap_mid = (ascent + descent) * 0.5;
        let baseline_y = (cy_px + cap_mid).round();

        let mut pen_x = start_x;
        for ch_c in text.chars() {
            if ch_c == '∞' && f.lookup_glyph_index(ch_c) == 0 {
                pen_x += stamp_infinity_canvas(pixels, cw, ch, pen_x, cy_px.round(), size) + track;
                continue;
            }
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
    } else {
        let ch_w = (size * 0.56).round().max(4.0) as i32;
        let ch_h = (size * 0.78).round().max(6.0) as i32;
        let y0 = (cy_px - ch_h as f32 * 0.5).round() as i32;
        let mut pen_x = start_x.round() as i32;
        for ch_c in text.chars() {
            if ch_c != ' ' {
                for ry in 0..ch_h {
                    let dy = y0 + ry;
                    if dy < 0 || dy >= ch as i32 {
                        continue;
                    }
                    let row_off = dy as usize * cw;
                    for rx in 0..ch_w {
                        let dx = pen_x + rx;
                        if dx < 0 || dx >= cw as i32 {
                            continue;
                        }
                        if rx == 0 || rx + 1 == ch_w || ry == 0 || ry + 1 == ch_h {
                            pixels[row_off + dx as usize] = 220;
                        }
                    }
                }
            }
            pen_x += ch_w + 2;
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct DeckSilkCacheKey {
    deck_w: u32,
    deck_h: u32,
    fascia_rel_x: i32,
    fascia_rel_y: i32,
    fascia_w: u32,
    fascia_h: u32,
}

fn create_silk_tex(device: &wgpu::Device, w: u32, h: u32) -> (wgpu::Texture, wgpu::TextureView) {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("sonora_ta_e2000_silk_deck_1to1"),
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

/// Dedicated static GPU compositor for `hw-ta-e2000` (`Sony ES TA-E2000ESD`).
/// Brand decals & pipelines live globally; the `R8Unorm` control silkscreen overlay scales
/// dynamically to exact integer `(deck_w, deck_h)` physical pixels (up to `8192x4320`)
/// and releases back to a `1x1` placeholder when unloaded.
pub struct SonyTaE2000Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_es: Arc<DecalTexture>,
    decal_series: DecalTexture,
    decal_model: DecalTexture,
    sans_font: Option<fontdue::Font>,
    silk_tex: wgpu::Texture,
    silk_view: wgpu::TextureView,
    silk_w: u32,
    silk_h: u32,
    silk_pixels: Vec<u8>,
    silk_cache_key: Option<DeckSilkCacheKey>,
    silk_vram_bytes: u64,
}

impl SonyTaE2000Faceplate {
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
            label: Some("sonora_ta_e2000_fp_bgl"),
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
                tex_entry(1), // t_disp (live VFD display texture)
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(3), // t_silk (1:1 deck-space control silkscreen overlay)
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(5), // t_decal_sony
                tex_entry(6), // t_decal_es
                tex_entry(7), // t_decal_series
                tex_entry(8), // t_decal_model
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_sony_ta_e2000_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_sony_ta_e2000.wgsl").into(),
            ),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_ta_e2000_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_ta_e2000_fp_pipeline"),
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
            label: Some("sonora_ta_e2000_fp_uniform"),
            size: std::mem::size_of::<SonyTaE2000Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_ta_e2000_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);

        // Reuse shared SONY + ES decals and load TA-E2000ESD-specific decals with Lanczos-3 mip chains.
        let decal_sony = shared.sony_wordmark;
        let decal_es = shared.es_ingot;
        let decal_series =
            DecalTexture::from_branding_file(device, queue, "sony_series2000_reference.png");
        let decal_model =
            DecalTexture::from_branding_file(device, queue, "sony_ta_e2000esd_model_silk.png");

        let (silk_tex, silk_view) = create_silk_tex(device, 1, 1);

        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_sony,
            decal_es,
            decal_series,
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

    pub fn decal_aspect_ratios(&self) -> [f32; 4] {
        [
            self.decal_sony.aspect_ratio(),
            self.decal_es.aspect_ratio(),
            self.decal_series.aspect_ratio(),
            self.decal_model.aspect_ratio(),
        ]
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

    /// Dynamically rebuilds the `R8Unorm` silkscreen overlay at exact integer `(deck_w, deck_h)`
    /// physical pixels (up to `8192x4320`), rasterizing every label directly at live physical size.
    pub fn ensure_deck_silkscreen(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        layout: &SonyTaE2000Layout,
    ) -> i64 {
        if !layout.is_faceplate_2d {
            return self.release_silkscreen(device);
        }
        let dw = (layout.deck_rect[2].round() as u32).clamp(1, crate::quality::MAX_RENDER_WIDTH_PX);
        let dh = (layout.deck_rect[3].round() as u32).clamp(1, crate::quality::MAX_RENDER_HEIGHT_PX);
        let key = DeckSilkCacheKey {
            deck_w: dw,
            deck_h: dh,
            fascia_rel_x: (layout.fascia_rect[0] - layout.deck_rect[0]).round() as i32,
            fascia_rel_y: (layout.fascia_rect[1] - layout.deck_rect[1]).round() as i32,
            fascia_w: layout.fascia_rect[2].round() as u32,
            fascia_h: layout.fascia_rect[3].round() as u32,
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

        // MASTER ATTENUATOR + -∞ / 0dB radial markings
        let att = layout.knobs[2];
        rasterize_centered_on_deck(
            &mut self.silk_pixels,
            cw,
            ch,
            "MASTER ATTENUATOR",
            sans,
            att[0] - dx,
            att[1] + att[2] + 19.0 * s - dy,
            9.0 * s,
            0.55 * s,
            None,
        );
        let start_a = -1.25 * std::f32::consts::PI;
        let end_a = 0.25 * std::f32::consts::PI;
        let mark_r = att[2] + 14.5 * s;
        rasterize_centered_on_deck(
            &mut self.silk_pixels,
            cw,
            ch,
            "-∞",
            sans,
            att[0] + start_a.cos() * mark_r - dx,
            att[1] + start_a.sin() * mark_r + 1.0 * s - dy,
            9.2 * s,
            0.2 * s,
            None,
        );
        rasterize_centered_on_deck(
            &mut self.silk_pixels,
            cw,
            ch,
            "0dB",
            sans,
            att[0] + end_a.cos() * (mark_r + 2.5 * s) - dx,
            att[1] + end_a.sin() * (mark_r + 2.5 * s) + 1.0 * s - dy,
            8.2 * s,
            0.2 * s,
            None,
        );

        // PHONES below 1/4" gold stereo jack
        rasterize_centered_on_deck(
            &mut self.silk_pixels,
            cw,
            ch,
            "PHONES",
            sans,
            layout.phones_jack[0] - dx,
            layout.phones_jack[1] + layout.phones_jack[2] + 11.0 * s - dy,
            8.2 * s,
            0.40 * s,
            None,
        );

        // Twin rotary sub-knobs (SPACE MIX / ROOM SIZE)
        for (ki, lbl) in ["SPACE MIX", "ROOM SIZE"].iter().enumerate() {
            let k = layout.knobs[ki];
            rasterize_centered_on_deck(
                &mut self.silk_pixels,
                cw,
                ch,
                lbl,
                sans,
                k[0] - dx,
                k[1] + k[2] + 14.5 * s - dy,
                8.0 * s,
                0.40 * s,
                None,
            );
        }

        // All 18 tactile pushbutton silkscreen labels centered at exact button pixel centers
        for (i, label) in E2000_BTN_LABELS.iter().enumerate() {
            let b = layout.buttons[i];
            let px = if i == 0 {
                7.8 * s
            } else if i <= 8 {
                7.6 * s
            } else {
                7.2 * s
            };
            let max_bw = ((b[2] - b[0]) - 4.0 * s.max(1.0)).max(12.0);
            rasterize_centered_on_deck(
                &mut self.silk_pixels,
                cw,
                ch,
                label,
                sans,
                (b[0] + b[2]) * 0.5 - dx,
                (b[1] + b[3]) * 0.5 - dy,
                px,
                0.30 * s,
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
        layout: &SonyTaE2000Layout,
        state: &SonyTaE2000State,
        dsp: &DspChainState,
        custom_params: [f32; 3],
        input_gain_norm: f32,
        audio_energy: f32,
        vfd_bounce_energy: f32,
        hovered_knob: i32,
        hovered_btn: i32,
    ) -> SonyTaE2000Uniform {
        let silk_rects = [[0.0_f32; 4]; E2000_SILK_SLOTS];

        // Pack live button LED states: [lit_01, led_r, led_g, led_b]
        let mut btn_states = [[0.0_f32; 4]; 18];
        let amber = [1.00, 0.635, 0.220];   // #ffa238
        let emerald = [0.220, 0.949, 0.596]; // #38f298
        let cyan = [0.345, 0.949, 0.863];    // #58f2dc
        let orange = [1.000, 0.353, 0.157];  // #ff5a28
        let red_tally = [1.000, 0.341, 0.220]; // #ff5738

        let active_v = dsp.soundfield.venue;
        let is_wet = !dsp.dsp_bypass;

        btn_states[0] = [1.0, emerald[0], emerald[1], emerald[2]];
        btn_states[1] = [if is_wet && active_v == SoundfieldVenue::Hall1 { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        btn_states[2] = [if is_wet && active_v == SoundfieldVenue::Church { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        btn_states[3] = [if is_wet && active_v == SoundfieldVenue::JazzClub { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        btn_states[4] = [if is_wet && active_v == SoundfieldVenue::Studio { 1.0 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        btn_states[5] = [if dsp.dbfb_enabled { 1.0 } else { 0.0 }, red_tally[0], red_tally[1], red_tally[2]];
        btn_states[6] = [if state.air_hx_enabled { 1.0 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        btn_states[7] = [if dsp.dsp_bypass { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        btn_states[8] = [-1.0, amber[0], amber[1], amber[2]];

        for si in 0..9 {
            let lit = if state.active_source as usize == si { 1.0 } else { 0.0 };
            btn_states[9 + si] = [lit, orange[0], orange[1], orange[2]];
        }

        let mut knobs = layout.knobs;
        knobs[0][3] = custom_params[0].clamp(0.0, 1.0);
        knobs[1][3] = custom_params[1].clamp(0.0, 1.0);
        knobs[2][3] = input_gain_norm.clamp(0.0, 1.0);

        let vfd_spill_amber = (0.18 + 0.82 * vfd_bounce_energy.clamp(0.0, 1.0)) * state.dimmer_gain();
        let vfd_spill_cyan = (0.14 + 0.55 * vfd_bounce_energy.clamp(0.0, 1.0)) * state.dimmer_gain();

        SonyTaE2000Uniform {
            canvas_and_mode: [
                layout.vp_w,
                layout.vp_h,
                layout.top_inset_px,
                if layout.is_faceplate_2d { 1.0 } else { 0.0 },
            ],
            deck_rect: layout.deck_rect,
            fascia_rect: layout.fascia_rect,
            vfd_rect: layout.vfd_rect,
            bay_rect: layout.bay_rect,
            cheek_and_scale: [layout.cheek_w, layout.seam_w, layout.unit_s, layout.header_rule_y],
            sony_emblem_rect: layout.sony_emblem_rect,
            es_badge_rect: layout.es_badge_rect,
            series_badge_rect: layout.series_badge_rect,
            model_decal_rect: layout.model_decal_rect,
            phones_jack: layout.phones_jack,
            optics_and_hover: [
                vfd_spill_amber,
                vfd_spill_cyan,
                state.dimmer_gain(),
                hovered_knob as f32,
            ],
            hover_btn_and_audio: [
                hovered_btn as f32,
                audio_energy.clamp(0.0, 1.0),
                if dsp.dbfb_enabled { 1.0 } else { 0.0 },
                if state.air_hx_enabled { 1.0 } else { 0.0 },
            ],
            knobs,
            buttons: layout.buttons,
            btn_states,
            silk_rects,
        }
    }

    pub fn draw(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        enc: &mut wgpu::CommandEncoder,
        hdr_target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        uniform: &SonyTaE2000Uniform,
    ) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(uniform));
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_ta_e2000_fp_bg"),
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
                    resource: wgpu::BindingResource::TextureView(&self.decal_es.view),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(&self.decal_series.view),
                },
                wgpu::BindGroupEntry {
                    binding: 8,
                    resource: wgpu::BindingResource::TextureView(&self.decal_model.view),
                },
            ],
        });
        let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_ta_e2000_fp_pass"),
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

    #[test]
    fn ta_e2000_layout_respects_1120_462_ratio_decal_aspects_and_hit_tests() {
        let l1080 = SonyTaE2000Layout::compute(1920, 1080, 56.0, PresentationMode::FrontFaceplate2D);
        let ratio = l1080.deck_rect[2] / l1080.deck_rect[3];
        assert!((ratio - (1120.0 / 462.0)).abs() < 0.02, "unexpected ratio {ratio}");
        assert!(l1080.deck_rect[2] <= 1920.0 * 0.93);
        assert!(l1080.deck_rect[1] >= 56.0);

        // Verify all 4 Nano-Banana decals preserve exact native pixel aspect ratios with zero stretching.
        let check_ar = |r: [f32; 4], expected_ar: f32, name: &str| {
            let got = r[2] / r[3];
            assert!(
                (got - expected_ar).abs() < 1.0e-4,
                "{name} aspect mismatch: got={got:.6} expected={expected_ar:.6}"
            );
        };
        check_ar(l1080.sony_emblem_rect, SONY_WORDMARK_AR, "sony");
        check_ar(l1080.es_badge_rect, SONY_ES_INGOT_AR, "es");
        check_ar(l1080.series_badge_rect, SONY_SERIES2000_AR, "series");
        check_ar(l1080.model_decal_rect, SONY_MODEL_SILK_AR, "model");
        // Left and right header groups must stay comfortably separated.
        assert!(
            l1080.series_badge_rect[0] + l1080.series_badge_rect[2] + 64.0
                < l1080.model_decal_rect[0],
            "left and right header decals too close"
        );

        let att = l1080.knobs[2];
        assert_eq!(l1080.hit_test_knob(att[0], att[1]), Some(3));
        assert_eq!(l1080.hit_test_knob(l1080.knobs[0][0], l1080.knobs[0][1]), Some(0));
        assert_eq!(l1080.hit_test_knob(l1080.knobs[1][0], l1080.knobs[1][1]), Some(1));

        let b_cd = l1080.buttons[15];
        assert_eq!(
            l1080.hit_test_button((b_cd[0] + b_cd[2]) * 0.5, (b_cd[1] + b_cd[3]) * 0.5),
            Some((15, FaceplateButtonCommand::SelectSource(6)))
        );
        let b_disp = l1080.buttons[8];
        assert_eq!(
            l1080.hit_test_button((b_disp[0] + b_disp[2]) * 0.5, (b_disp[1] + b_disp[3]) * 0.5),
            Some((8, FaceplateButtonCommand::SwitchBareSpectrum))
        );
    }
}
