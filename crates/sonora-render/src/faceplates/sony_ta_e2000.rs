use bytemuck::{Pod, Zeroable};
use sonora_core::{DspChainState, PresentationMode, SoundfieldVenue};

use crate::faceplates::FaceplateButtonCommand;

pub const E2000_DECK_REF_W: f32 = 1120.0;
pub const E2000_DECK_REF_H: f32 = 462.0;

pub const E2000_EMBLEM_W: u32 = 864;
pub const E2000_EMBLEM_H: u32 = 160;
const EMBLEM_SS: u32 = 4;

pub const E2000_SILK_W: u32 = 1024;
pub const E2000_SILK_SLOT_H: u32 = 48;
pub const E2000_SILK_SLOTS: usize = 28;
pub const E2000_SILK_H: u32 = 1536;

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
    pub sony_emblem_rect: [f32; 4],
    pub es_badge_rect: [f32; 4],
    pub series_badge_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    /// `[0] = SPACE MIX`, `[1] = ROOM SIZE`, `[2] = MASTER ATTENUATOR`
    pub knobs: [[f32; 4]; 3],
    /// `0` = POWER, `1..=8` = upper row, `9..=17` = source selector row
    pub buttons: [[f32; 4]; 18],
}

impl SonyTaE2000Layout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.max(320) as f32;
        let h = vp_h.max(200) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let avail_h = (h - inset).max(160.0);

        if mode == PresentationMode::BareSpectrum {
            return Self {
                vp_w: w,
                vp_h: h,
                top_inset_px: inset,
                is_faceplate_2d: false,
                scale: 1.0,
                unit_s: 1.0,
                deck_rect: [0.0, inset, w, avail_h],
                fascia_rect: [0.0, inset, w, avail_h],
                cheek_w: 0.0,
                seam_w: 0.0,
                header_rule_y: inset,
                vfd_rect: [0.0, inset, w, avail_h],
                bay_rect: [0.0; 4],
                sony_emblem_rect: [0.0; 4],
                es_badge_rect: [0.0; 4],
                series_badge_rect: [0.0; 4],
                phones_jack: [0.0; 4],
                knobs: [[0.0; 4]; 3],
                buttons: [[0.0; 4]; 18],
            };
        }

        // Aspect-preserving centered 1120:462 deck stage (max_width <= 93% viewport, clear of top bar).
        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.90).min(avail_h - 28.0).max(115.0);
        let scale = (max_w / E2000_DECK_REF_W).min(max_h / E2000_DECK_REF_H);
        let deck_w = (E2000_DECK_REF_W * scale).round();
        let deck_h = (E2000_DECK_REF_H * scale).round();
        let deck_x = ((w - deck_w) * 0.5).floor();
        let deck_y = (inset + (avail_h - deck_h) * 0.50)
            .floor()
            .max(inset + 8.0);

        // Santos rosewood side cheeks (2.5% deck width each) + 2 px recessed reveal groove.
        let cheek_w = (deck_w * 0.025).round().max(6.0);
        let seam_w = (2.0 * scale.clamp(0.75, 1.5)).round().max(2.0);
        let rx = (deck_x + cheek_w + seam_w).round();
        let rw = (deck_w - 2.0 * (cheek_w + seam_w)).max(200.0).round();
        let proud_y = (1.5 * scale).round().max(1.0);
        let ry = (deck_y + proud_y).round();
        let rh = (deck_h - 2.0 * proud_y).max(100.0).round();

        let s = rw / 1060.0;
        let header_cy = ry + 0.052 * rh;
        let header_rule_y = (ry + 0.091 * rh).round();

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

        // Exact 1973 Yasuo Kuroki SONY emblem + ES ingot housing (series badge width adjusted when atlas built).
        let sony_h = (15.5 * s).round().max(8.0);
        let sony_w = (sony_h * (1080.0 / 200.0)).round();
        let sony_y = (header_cy - sony_h * 0.5).round();
        let es_h = (17.5 * s).round().max(9.0);
        let es_w = (es_h * 2.22).round();
        let es_x = (vx + sony_w + 12.0 * s).round();
        let es_y = (header_cy - es_h * 0.5).round();
        let ser_h = (17.5 * s).round().max(9.0);
        let ser_x = (es_x + es_w + 11.0 * s).round();
        let ser_y = (header_cy - ser_h * 0.5).round();
        let ser_w = (150.0 * s).round();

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
            sony_emblem_rect: [vx, sony_y, sony_w, sony_h],
            es_badge_rect: [es_x, es_y, es_w, es_h],
            series_badge_rect: [ser_x, ser_y, ser_w, ser_h],
            phones_jack: [phones_cx, phones_cy, phones_r, 0.0],
            knobs,
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.vfd_rect[2].round() as u32).max(320),
            (self.vfd_rect[3].round() as u32).max(200),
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
// Exact 1973 Yasuo Kuroki Clarendon slab-serif SONY vector emblem rasterizer
// (1080 x 200 space, even-odd fill, 4x4 supersampled -> 864 x 160 Rgba8Unorm)
// -----------------------------------------------------------------------------

enum PathCmd {
    Move(f32, f32),
    Line(f32, f32),
    Cubic(f32, f32, f32, f32, f32, f32),
    Close,
}

fn sony_1973_kuroki_edges() -> Vec<(f32, f32, f32, f32)> {
    use PathCmd::{Close, Cubic, Line, Move};
    let cmds: &[PathCmd] = &[
        // 'S'
        Move(202.0, 10.0),
        Line(202.0, 62.0),
        Line(176.0, 62.0),
        Cubic(174.0, 34.0, 148.0, 22.0, 108.0, 22.0),
        Cubic(68.0, 22.0, 49.0, 34.0, 49.0, 51.0),
        Cubic(49.0, 69.0, 69.0, 76.0, 122.0, 83.0),
        Cubic(182.0, 91.0, 214.0, 108.0, 214.0, 144.0),
        Cubic(214.0, 180.0, 176.0, 198.0, 112.0, 198.0),
        Cubic(75.0, 198.0, 50.0, 189.0, 34.0, 176.0),
        Cubic(28.0, 180.0, 26.0, 185.0, 25.0, 192.0),
        Line(6.0, 192.0),
        Line(6.0, 134.0),
        Line(31.0, 134.0),
        Cubic(35.0, 166.0, 66.0, 178.0, 110.0, 178.0),
        Cubic(150.0, 178.0, 173.0, 166.0, 173.0, 147.0),
        Cubic(173.0, 128.0, 150.0, 120.0, 98.0, 113.0),
        Cubic(40.0, 105.0, 10.0, 88.0, 10.0, 53.0),
        Cubic(10.0, 18.0, 48.0, 2.0, 108.0, 2.0),
        Cubic(140.0, 2.0, 163.0, 10.0, 178.0, 20.0),
        Cubic(182.0, 16.0, 184.0, 13.0, 185.0, 10.0),
        Close,
        // 'O' outer
        Move(392.0, 2.0),
        Cubic(470.0, 2.0, 518.0, 41.0, 518.0, 100.0),
        Cubic(518.0, 159.0, 470.0, 198.0, 392.0, 198.0),
        Cubic(314.0, 198.0, 266.0, 159.0, 266.0, 100.0),
        Cubic(266.0, 41.0, 314.0, 2.0, 392.0, 2.0),
        Close,
        // 'O' inner cutout
        Move(392.0, 23.0),
        Cubic(343.0, 23.0, 322.0, 53.0, 322.0, 100.0),
        Cubic(322.0, 147.0, 343.0, 177.0, 392.0, 177.0),
        Cubic(441.0, 177.0, 462.0, 147.0, 462.0, 100.0),
        Cubic(462.0, 53.0, 441.0, 23.0, 392.0, 23.0),
        Close,
        // 'N'
        Move(562.0, 6.0),
        Line(638.0, 6.0),
        Line(732.0, 140.0),
        Line(732.0, 34.0),
        Cubic(732.0, 27.0, 725.0, 25.0, 704.0, 25.0),
        Line(704.0, 6.0),
        Line(786.0, 6.0),
        Line(786.0, 25.0),
        Cubic(767.0, 25.0, 761.0, 27.0, 761.0, 34.0),
        Line(761.0, 194.0),
        Line(726.0, 194.0),
        Line(621.0, 44.0),
        Line(621.0, 166.0),
        Cubic(621.0, 173.0, 628.0, 175.0, 648.0, 175.0),
        Line(648.0, 194.0),
        Line(562.0, 194.0),
        Line(562.0, 175.0),
        Cubic(584.0, 175.0, 591.0, 173.0, 591.0, 166.0),
        Line(591.0, 34.0),
        Cubic(591.0, 27.0, 584.0, 25.0, 562.0, 25.0),
        Close,
        // 'Y'
        Move(822.0, 6.0),
        Line(924.0, 6.0),
        Line(924.0, 25.0),
        Cubic(906.0, 25.0, 902.0, 28.0, 908.0, 37.0),
        Line(955.0, 102.0),
        Line(1001.0, 37.0),
        Cubic(1007.0, 28.0, 1003.0, 25.0, 982.0, 25.0),
        Line(982.0, 6.0),
        Line(1074.0, 6.0),
        Line(1074.0, 25.0),
        Cubic(1053.0, 25.0, 1044.0, 28.0, 1034.0, 41.0),
        Line(973.0, 122.0),
        Line(973.0, 166.0),
        Cubic(973.0, 173.0, 981.0, 175.0, 1004.0, 175.0),
        Line(1004.0, 194.0),
        Line(894.0, 194.0),
        Line(894.0, 175.0),
        Cubic(918.0, 175.0, 926.0, 173.0, 926.0, 166.0),
        Line(926.0, 122.0),
        Line(860.0, 39.0),
        Cubic(850.0, 28.0, 841.0, 25.0, 822.0, 25.0),
        Close,
    ];

    let sx = (E2000_EMBLEM_W * EMBLEM_SS) as f32 / 1080.0;
    let sy = (E2000_EMBLEM_H * EMBLEM_SS) as f32 / 200.0;
    let mut edges = Vec::with_capacity(1024);
    let mut cur = (0.0_f32, 0.0_f32);
    let mut start = (0.0_f32, 0.0_f32);
    let push_edge = |edges: &mut Vec<(f32, f32, f32, f32)>, a: (f32, f32), b: (f32, f32)| {
        if (b.1 - a.1).abs() > 1.0e-5 {
            edges.push((a.0, a.1, b.0, b.1));
        }
    };

    for cmd in cmds {
        match *cmd {
            Move(x, y) => {
                cur = (x * sx, y * sy);
                start = cur;
            }
            Line(x, y) => {
                let nxt = (x * sx, y * sy);
                push_edge(&mut edges, cur, nxt);
                cur = nxt;
            }
            Cubic(x1, y1, x2, y2, x3, y3) => {
                let p0 = cur;
                let p1 = (x1 * sx, y1 * sy);
                let p2 = (x2 * sx, y2 * sy);
                let p3 = (x3 * sx, y3 * sy);
                let mut prev = p0;
                const SEGS: usize = 48;
                for step in 1..=SEGS {
                    let t = step as f32 / SEGS as f32;
                    let mt = 1.0 - t;
                    let b0 = mt * mt * mt;
                    let b1 = 3.0 * mt * mt * t;
                    let b2 = 3.0 * mt * t * t;
                    let b3 = t * t * t;
                    let nxt = (
                        b0 * p0.0 + b1 * p1.0 + b2 * p2.0 + b3 * p3.0,
                        b0 * p0.1 + b1 * p1.1 + b2 * p2.1 + b3 * p3.1,
                    );
                    push_edge(&mut edges, prev, nxt);
                    prev = nxt;
                }
                cur = p3;
            }
            Close => {
                push_edge(&mut edges, cur, start);
                cur = start;
            }
        }
    }
    edges
}

fn sample_cov_bilinear(cov: &[f32], w: usize, h: usize, fx: f32, fy: f32) -> f32 {
    if fx < -0.5 || fy < -0.5 || fx > (w as f32 - 0.5) || fy > (h as f32 - 0.5) {
        return 0.0;
    }
    let cx = fx.clamp(0.0, (w - 1) as f32);
    let cy = fy.clamp(0.0, (h - 1) as f32);
    let x0 = cx.floor() as usize;
    let y0 = cy.floor() as usize;
    let x1 = (x0 + 1).min(w - 1);
    let y1 = (y0 + 1).min(h - 1);
    let tx = cx - x0 as f32;
    let ty = cy - y0 as f32;
    let c00 = cov[y0 * w + x0];
    let c10 = cov[y0 * w + x1];
    let c01 = cov[y1 * w + x0];
    let c11 = cov[y1 * w + x1];
    let top = c00 + (c10 - c00) * tx;
    let bot = c01 + (c11 - c01) * tx;
    top + (bot - top) * ty
}

/// Rasterizes the 4x4-supersampled 1973 Yasuo Kuroki `SONY` wordmark (`864 x 160` `Rgba8Unorm`):
/// - `R`: anti-aliased glyph coverage
/// - `G`: shifted-up coverage (for top diamond-bevel specular edge highlight)
/// - `B`: shifted-up-left coverage (for `1 px` micro-emboss cast drop shadow below)
/// - `A`: `255`
pub fn rasterize_sony_1973_emblem_rgba() -> Vec<u8> {
    let ss_w = (E2000_EMBLEM_W * EMBLEM_SS) as usize;
    let ss_h = (E2000_EMBLEM_H * EMBLEM_SS) as usize;
    let out_w = E2000_EMBLEM_W as usize;
    let out_h = E2000_EMBLEM_H as usize;

    let edges = sony_1973_kuroki_edges();
    let mut mask = vec![0u8; ss_w * ss_h];
    let mut xs: Vec<f32> = Vec::with_capacity(32);

    for sy in 0..ss_h {
        let y = sy as f32 + 0.5;
        xs.clear();
        for &(x0, y0, x1, y1) in &edges {
            if (y0 <= y && y1 > y) || (y1 <= y && y0 > y) {
                let t = (y - y0) / (y1 - y0);
                xs.push(x0 + t * (x1 - x0));
            }
        }
        xs.sort_by(|a, b| a.total_cmp(b));
        let row_off = sy * ss_w;
        for pair in xs.chunks_exact(2) {
            let x_start = (pair[0].ceil() as i32).clamp(0, ss_w as i32) as usize;
            let x_end = (pair[1].floor() as i32 + 1).clamp(0, ss_w as i32) as usize;
            if x_start < x_end {
                mask[row_off + x_start..row_off + x_end].fill(1);
            }
        }
    }

    let mut cov = vec![0.0_f32; out_w * out_h];
    let inv_area = 1.0 / (EMBLEM_SS * EMBLEM_SS) as f32;
    let ss = EMBLEM_SS as usize;
    for oy in 0..out_h {
        for ox in 0..out_w {
            let mut sum = 0u32;
            for ky in 0..ss {
                let row = (oy * ss + ky) * ss_w + ox * ss;
                for kx in 0..ss {
                    sum += mask[row + kx] as u32;
                }
            }
            cov[oy * out_w + ox] = sum as f32 * inv_area;
        }
    }

    let mut rgba = vec![0u8; out_w * out_h * 4];
    for oy in 0..out_h {
        for ox in 0..out_w {
            let c_base = cov[oy * out_w + ox];
            let c_up = sample_cov_bilinear(&cov, out_w, out_h, ox as f32, oy as f32 - 2.2);
            let c_sh = sample_cov_bilinear(&cov, out_w, out_h, ox as f32 - 1.2, oy as f32 - 3.6);
            let idx = (oy * out_w + ox) * 4;
            rgba[idx] = (c_base.clamp(0.0, 1.0) * 255.0).round() as u8;
            rgba[idx + 1] = (c_up.clamp(0.0, 1.0) * 255.0).round() as u8;
            rgba[idx + 2] = (c_sh.clamp(0.0, 1.0) * 255.0).round() as u8;
            rgba[idx + 3] = 255;
        }
    }
    rgba
}

// -----------------------------------------------------------------------------
// High-DPI Native-Pixel Silkscreen & Italic Serif ES Font Atlas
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
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "C:\\Windows\\Fonts\\segoeuib.ttf",
        "C:\\Windows\\Fonts\\arialbd.ttf",
        "C:\\Windows\\Fonts\\arial.ttf",
    ])
}

fn load_serif_italic_bold() -> Option<fontdue::Font> {
    load_first_font(&[
        "/usr/share/fonts/truetype/liberation/LiberationSerif-BoldItalic.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSerifBoldItalic.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
        "C:\\Windows\\Fonts\\georgiaz.ttf",
        "C:\\Windows\\Fonts\\timesbi.ttf",
        "C:\\Windows\\Fonts\\georgiab.ttf",
    ])
}

/// Analytical anti-aliased infinity symbol (`∞`) when a TTF lacks Unicode U+221E.
fn stamp_infinity(pixels: &mut [u8], y_base: usize, pen_x: f32, cy: f32, px_size: f32) -> f32 {
    let r = (px_size * 0.24).max(2.0);
    let sep = r * 1.02;
    let stroke = (px_size * 0.11).max(0.9);
    let w = (sep * 2.0 + r * 2.0 + stroke + 2.0).ceil();
    let cx = pen_x + w * 0.5;
    let x0 = (cx - w * 0.5 - 1.0).floor().max(0.0) as usize;
    let x1 = (cx + w * 0.5 + 1.0).ceil().min(E2000_SILK_W as f32) as usize;
    let y0 = (cy - r - stroke - 1.0).floor().max(0.0) as usize;
    let y1 = (cy + r + stroke + 1.0).ceil().min(E2000_SILK_SLOT_H as f32) as usize;
    let stride = E2000_SILK_W as usize;
    for ry in y0..y1 {
        let dy = ry as f32 + 0.5 - cy;
        let row = (y_base + ry) * stride;
        for rx in x0..x1 {
            let fx = rx as f32 + 0.5 - cx;
            let d1 = ((fx + sep) * (fx + sep) + dy * dy).sqrt() - r;
            let d2 = ((fx - sep) * (fx - sep) + dy * dy).sqrt() - r;
            let d = d1.abs().min(d2.abs()) - stroke * 0.5;
            let cov = (1.0 - ((d + 0.6) / 1.2).clamp(0.0, 1.0)).clamp(0.0, 1.0);
            let u8c = (cov * 255.0).round() as u8;
            if u8c > pixels[row + rx] {
                pixels[row + rx] = u8c;
            }
        }
    }
    w
}

/// Analytical anti-aliased middle dot (`·`) when a TTF lacks U+00B7.
fn stamp_mid_dot(pixels: &mut [u8], y_base: usize, pen_x: f32, cy: f32, px_size: f32) -> f32 {
    let r = (px_size * 0.13).max(1.2);
    let w = (px_size * 0.36).ceil().max(4.0);
    let cx = pen_x + w * 0.5;
    let x0 = (cx - r - 2.0).floor().max(0.0) as usize;
    let x1 = (cx + r + 2.0).ceil().min(E2000_SILK_W as f32) as usize;
    let y0 = (cy - r - 2.0).floor().max(0.0) as usize;
    let y1 = (cy + r + 2.0).ceil().min(E2000_SILK_SLOT_H as f32) as usize;
    let stride = E2000_SILK_W as usize;
    for ry in y0..y1 {
        let dy = ry as f32 + 0.5 - cy;
        let row = (y_base + ry) * stride;
        for rx in x0..x1 {
            let dx = rx as f32 + 0.5 - cx;
            let d = (dx * dx + dy * dy).sqrt() - r;
            let cov = (1.0 - ((d + 0.6) / 1.2).clamp(0.0, 1.0)).clamp(0.0, 1.0);
            let u8c = (cov * 255.0).round() as u8;
            if u8c > pixels[row + rx] {
                pixels[row + rx] = u8c;
            }
        }
    }
    w
}

fn rasterize_slot(
    pixels: &mut [u8],
    slot: usize,
    text: &str,
    font: Option<&fontdue::Font>,
    px_size: f32,
    tracking_px: f32,
) -> (f32, f32) {
    let y_base = slot * E2000_SILK_SLOT_H as usize;
    let stride = E2000_SILK_W as usize;
    for row in 0..E2000_SILK_SLOT_H as usize {
        let off = (y_base + row) * stride;
        pixels[off..off + stride].fill(0);
    }

    let size = px_size.clamp(6.0, (E2000_SILK_SLOT_H - 6) as f32);
    if let Some(f) = font {
        let (ascent, descent) = f
            .horizontal_line_metrics(size)
            .map(|m| (m.ascent.ceil(), m.descent.floor()))
            .unwrap_or(((size * 0.80).ceil(), -(size * 0.18).ceil()));
        let line_h = (ascent - descent).ceil().clamp(8.0, (E2000_SILK_SLOT_H - 2) as f32);
        let pad_top = ((E2000_SILK_SLOT_H as f32 - line_h) * 0.5).floor().max(0.0);
        let baseline_y = pad_top + ascent;
        let mid_y = pad_top + ascent * 0.56;

        let mut pen_x = 2.0_f32;
        let max_x = (E2000_SILK_W - 2) as f32;
        for ch in text.chars() {
            if pen_x >= max_x {
                break;
            }
            if ch == '∞' && f.lookup_glyph_index(ch) == 0 {
                pen_x += stamp_infinity(pixels, y_base, pen_x, mid_y, size) + tracking_px;
                continue;
            }
            if ch == '·' && f.lookup_glyph_index(ch) == 0 {
                pen_x += stamp_mid_dot(pixels, y_base, pen_x, mid_y, size) + tracking_px;
                continue;
            }
            let (metrics, bitmap) = f.rasterize(ch, size);
            let gx0 = (pen_x + metrics.xmin as f32).round() as i32;
            let gy0 = (baseline_y - metrics.ymin as f32 - metrics.height as f32).round() as i32;
            if gx0 + metrics.width as i32 > E2000_SILK_W as i32 - 1 {
                break;
            }
            for by in 0..metrics.height {
                let dst_y = gy0 + by as i32;
                if dst_y < 0 || dst_y >= E2000_SILK_SLOT_H as i32 {
                    continue;
                }
                let row_off = (y_base + dst_y as usize) * stride;
                for bx in 0..metrics.width {
                    let dst_x = gx0 + bx as i32;
                    if dst_x < 0 || dst_x >= E2000_SILK_W as i32 {
                        continue;
                    }
                    let cov = bitmap[by * metrics.width + bx];
                    let idx = row_off + dst_x as usize;
                    if cov > pixels[idx] {
                        pixels[idx] = cov;
                    }
                }
            }
            pen_x += metrics.advance_width + tracking_px;
        }
        let text_w = (pen_x - tracking_px).ceil().clamp(1.0, E2000_SILK_W as f32);
        (text_w, E2000_SILK_SLOT_H as f32)
    } else {
        // Minimal block fallback when no system fonts exist.
        let ch_w = (size * 0.56).round().max(4.0) as usize;
        let ch_h = (size * 0.78).round().max(6.0) as usize;
        let y0 = (E2000_SILK_SLOT_H as usize).saturating_sub(ch_h) / 2;
        let mut pen_x = 2usize;
        for ch in text.chars() {
            if pen_x + ch_w + 1 >= stride {
                break;
            }
            if ch != ' ' {
                for ry in 0..ch_h {
                    let row_off = (y_base + y0 + ry) * stride;
                    for rx in 0..ch_w {
                        if rx == 0 || rx + 1 == ch_w || ry == 0 || ry + 1 == ch_h {
                            pixels[row_off + pen_x + rx] = 220;
                        }
                    }
                }
            }
            pen_x += ch_w + 2;
        }
        (pen_x.clamp(1, stride) as f32, E2000_SILK_SLOT_H as f32)
    }
}

/// Dedicated static GPU compositor for `hw-ta-e2000` (`Sony ES TA-E2000ESD`).
/// All textures & pipelines are created once globally inside `SonoraRenderer::from_adapter`
/// (zero per-frame allocations and zero VRAM leak across preset switches).
pub struct SonyTaE2000Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    _sony_tex: wgpu::Texture,
    sony_view: wgpu::TextureView,
    sans_font: Option<fontdue::Font>,
    serif_font: Option<fontdue::Font>,
    silk_tex: wgpu::Texture,
    silk_view: wgpu::TextureView,
    silk_pixels: Vec<u8>,
    silk_dims: [(f32, f32); E2000_SILK_SLOTS],
    cached_scale_hundredths: Option<u32>,
}

impl SonyTaE2000Faceplate {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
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
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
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

        // Pre-rasterize and upload 4x4-supersampled 1973 Yasuo Kuroki SONY emblem once at startup.
        let sony_rgba = rasterize_sony_1973_emblem_rgba();
        let sony_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_ta_e2000_sony_1973_emblem"),
            size: wgpu::Extent3d {
                width: E2000_EMBLEM_W,
                height: E2000_EMBLEM_H,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &sony_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &sony_rgba,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(E2000_EMBLEM_W * 4),
                rows_per_image: Some(E2000_EMBLEM_H),
            },
            wgpu::Extent3d {
                width: E2000_EMBLEM_W,
                height: E2000_EMBLEM_H,
                depth_or_array_layers: 1,
            },
        );
        let sony_view = sony_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let silk_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_ta_e2000_silk_atlas"),
            size: wgpu::Extent3d {
                width: E2000_SILK_W,
                height: E2000_SILK_H,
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
        let silk_view = silk_tex.create_view(&wgpu::TextureViewDescriptor::default());

        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            _sony_tex: sony_tex,
            sony_view,
            sans_font: load_sans_bold(),
            serif_font: load_serif_italic_bold(),
            silk_tex,
            silk_view,
            silk_pixels: vec![0u8; (E2000_SILK_W * E2000_SILK_H) as usize],
            silk_dims: [(1.0, E2000_SILK_SLOT_H as f32); E2000_SILK_SLOTS],
            cached_scale_hundredths: None,
        }
    }

    fn ensure_silkscreen(&mut self, queue: &wgpu::Queue, unit_s: f32) {
        let s = unit_s.clamp(0.45, 3.0);
        let key = (s * 100.0).round() as u32;
        if self.cached_scale_hundredths == Some(key) {
            return;
        }
        let sans = self.sans_font.as_ref();
        let serif = self.serif_font.as_ref().or(sans);

        self.silk_dims[0] = rasterize_slot(&mut self.silk_pixels, 0, "ES", serif, 12.6 * s, 0.5 * s);
        self.silk_dims[1] = rasterize_slot(
            &mut self.silk_pixels,
            1,
            "SERIES 2000 · REFERENCE",
            sans,
            9.2 * s,
            0.55 * s,
        );
        self.silk_dims[2] = rasterize_slot(
            &mut self.silk_pixels,
            2,
            "DIGITAL PROCESSING CONTROL AMPLIFIER",
            sans,
            10.2 * s,
            0.55 * s,
        );
        self.silk_dims[3] = rasterize_slot(
            &mut self.silk_pixels,
            3,
            "TA-E2000ESD",
            sans,
            13.2 * s,
            0.70 * s,
        );
        self.silk_dims[4] = rasterize_slot(
            &mut self.silk_pixels,
            4,
            "MASTER ATTENUATOR",
            sans,
            9.0 * s,
            0.60 * s,
        );
        self.silk_dims[5] = rasterize_slot(&mut self.silk_pixels, 5, "-∞", sans, 9.2 * s, 0.2 * s);
        self.silk_dims[6] = rasterize_slot(&mut self.silk_pixels, 6, "0dB", sans, 8.2 * s, 0.2 * s);
        self.silk_dims[7] = rasterize_slot(&mut self.silk_pixels, 7, "PHONES", sans, 8.2 * s, 0.45 * s);
        self.silk_dims[8] = rasterize_slot(&mut self.silk_pixels, 8, "SPACE MIX", sans, 8.0 * s, 0.45 * s);
        self.silk_dims[9] = rasterize_slot(&mut self.silk_pixels, 9, "ROOM SIZE", sans, 8.0 * s, 0.45 * s);

        for (i, label) in E2000_BTN_LABELS.iter().enumerate() {
            let px = if i == 0 {
                7.8 * s
            } else if i <= 8 {
                7.6 * s
            } else {
                7.2 * s
            };
            self.silk_dims[10 + i] = rasterize_slot(&mut self.silk_pixels, 10 + i, label, sans, px, 0.32 * s);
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
                bytes_per_row: Some(E2000_SILK_W),
                rows_per_image: Some(E2000_SILK_H),
            },
            wgpu::Extent3d {
                width: E2000_SILK_W,
                height: E2000_SILK_H,
                depth_or_array_layers: 1,
            },
        );
        self.cached_scale_hundredths = Some(key);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn build_uniform(
        &mut self,
        queue: &wgpu::Queue,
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
        let s = layout.unit_s;
        if layout.is_faceplate_2d {
            self.ensure_silkscreen(queue, s);
        }

        let mut silk_rects = [[0.0_f32; 4]; E2000_SILK_SLOTS];
        let mut series_badge_rect = layout.series_badge_rect;

        if layout.is_faceplate_2d {
            let rx = layout.fascia_rect[0];
            let ry = layout.fascia_rect[1];
            let rw = layout.fascia_rect[2];
            let rh = layout.fascia_rect[3];
            let header_cy = ry + 0.052 * rh;

            // Slot 0: ES gold serif engraving centered inside es_badge_rect.
            let (w0, h0) = self.silk_dims[0];
            let eb = layout.es_badge_rect;
            silk_rects[0] = [
                (eb[0] + (eb[2] - w0) * 0.50).round(),
                (eb[1] + (eb[3] - h0) * 0.52).round(),
                w0,
                h0,
            ];

            // Slot 1: SERIES 2000 · REFERENCE badge dynamically sized around measured text.
            let (w1, h1) = self.silk_dims[1];
            series_badge_rect[2] = (w1 + 16.0 * s).round();
            silk_rects[1] = [
                (series_badge_rect[0] + (series_badge_rect[2] - w1) * 0.5).round(),
                (series_badge_rect[1] + (series_badge_rect[3] - h1) * 0.5).round(),
                w1,
                h1,
            ];

            // Slot 3: TA-E2000ESD right-aligned to fascia content right margin.
            let right_x = (rx + rw - 0.025 * rw).round();
            let (w3, h3) = self.silk_dims[3];
            silk_rects[3] = [(right_x - w3).round(), (header_cy - h3 * 0.5).round(), w3, h3];

            // Slot 2: DIGITAL PROCESSING CONTROL AMPLIFIER placed left of TA-E2000ESD.
            let (w2, h2) = self.silk_dims[2];
            silk_rects[2] = [
                (silk_rects[3][0] - 14.0 * s - w2).round(),
                (header_cy - h2 * 0.5).round(),
                w2,
                h2,
            ];

            // Slot 4..6: MASTER ATTENUATOR label and -∞ / 0dB radial scale marks.
            let att = layout.knobs[2];
            let (w4, h4) = self.silk_dims[4];
            silk_rects[4] = [
                (att[0] - w4 * 0.5).round(),
                (att[1] + att[2] + 19.0 * s - h4 * 0.5).round(),
                w4,
                h4,
            ];
            let start_a = -1.25 * std::f32::consts::PI;
            let end_a = 0.25 * std::f32::consts::PI;
            let mark_r = att[2] + 14.5 * s;
            let (w5, h5) = self.silk_dims[5];
            silk_rects[5] = [
                (att[0] + start_a.cos() * mark_r - w5 * 0.5).round(),
                (att[1] + start_a.sin() * mark_r - h5 * 0.5 + 1.0 * s).round(),
                w5,
                h5,
            ];
            let (w6, h6) = self.silk_dims[6];
            silk_rects[6] = [
                (att[0] + end_a.cos() * (mark_r + 2.5 * s) - w6 * 0.5).round(),
                (att[1] + end_a.sin() * (mark_r + 2.5 * s) - h6 * 0.5 + 1.0 * s).round(),
                w6,
                h6,
            ];

            // Slot 7: PHONES below 1/4" gold stereo jack.
            let (w7, h7) = self.silk_dims[7];
            silk_rects[7] = [
                (layout.phones_jack[0] - w7 * 0.5).round(),
                (layout.phones_jack[1] + layout.phones_jack[2] + 11.0 * s - h7 * 0.5).round(),
                w7,
                h7,
            ];

            // Slots 8..9: SPACE MIX / ROOM SIZE below twin rotary sub-knobs.
            for ki in 0..2 {
                let k = layout.knobs[ki];
                let (wk, hk) = self.silk_dims[8 + ki];
                silk_rects[8 + ki] = [
                    (k[0] - wk * 0.5).round(),
                    (k[1] + k[2] + 14.5 * s - hk * 0.5).round(),
                    wk,
                    hk,
                ];
            }

            // Slots 10..28: centered inside each of the 18 sculpted tactile pushbuttons.
            for bi in 0..18 {
                let b = layout.buttons[bi];
                let (wb, hb) = self.silk_dims[10 + bi];
                silk_rects[10 + bi] = [
                    ((b[0] + b[2] - wb) * 0.5).round(),
                    ((b[1] + b[3] - hb) * 0.5).round(),
                    wb,
                    hb,
                ];
            }
        }

        // Pack live button LED states: [lit_01, led_r, led_g, led_b]
        let mut btn_states = [[0.0_f32; 4]; 18];
        let amber = [1.00, 0.635, 0.220];   // #ffa238
        let emerald = [0.220, 0.949, 0.596]; // #38f298
        let cyan = [0.345, 0.949, 0.863];    // #58f2dc
        let orange = [1.000, 0.353, 0.157];  // #ff5a28
        let red_tally = [1.000, 0.341, 0.220]; // #ff5738

        let active_v = dsp.soundfield.venue;
        let is_wet = !dsp.dsp_bypass;

        // 0: POWER (always lit emerald)
        btn_states[0] = [1.0, emerald[0], emerald[1], emerald[2]];
        // 1..=4: HALL, CHURCH, JAZZ, PLATE
        btn_states[1] = [if is_wet && active_v == SoundfieldVenue::Hall1 { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        btn_states[2] = [if is_wet && active_v == SoundfieldVenue::Church { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        btn_states[3] = [if is_wet && active_v == SoundfieldVenue::JazzClub { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        btn_states[4] = [if is_wet && active_v == SoundfieldVenue::Studio { 1.0 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        // 5: CONTOUR (DBFB), 6: AIR HX, 7: FLAT (SOURCE DIRECT), 8: DISPLAY (no LED lens: -1)
        btn_states[5] = [if dsp.dbfb_enabled { 1.0 } else { 0.0 }, red_tally[0], red_tally[1], red_tally[2]];
        btn_states[6] = [if state.air_hx_enabled { 1.0 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        btn_states[7] = [if dsp.dsp_bypass { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        btn_states[8] = [-1.0, amber[0], amber[1], amber[2]];

        // 9..=17: 9 contiguous source selector buttons (default lit: CD = index 6 -> button 15)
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
            series_badge_rect,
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
                    resource: wgpu::BindingResource::TextureView(&self.sony_view),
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
    fn sony_1973_kuroki_emblem_rasterizes_all_four_letters_with_hole_in_o() {
        let rgba = rasterize_sony_1973_emblem_rgba();
        assert_eq!(rgba.len(), (E2000_EMBLEM_W * E2000_EMBLEM_H * 4) as usize);

        let alpha_at = |x_1080: f32, y_200: f32| -> u8 {
            let ox = ((x_1080 / 1080.0) * E2000_EMBLEM_W as f32) as usize;
            let oy = ((y_200 / 200.0) * E2000_EMBLEM_H as f32) as usize;
            rgba[(oy * E2000_EMBLEM_W as usize + ox) * 4]
        };

        // Solid ink checks inside S, O ring, N stem, Y stem
        assert!(alpha_at(112.0, 100.0) > 200, "S crossbar should be filled");
        assert!(alpha_at(294.0, 100.0) > 200, "O left ring should be filled");
        assert!(alpha_at(606.0, 100.0) > 200, "N left stem should be filled");
        assert!(alpha_at(950.0, 150.0) > 200, "Y stem should be filled");
        // Even-odd inner cutout check inside O center
        assert!(alpha_at(392.0, 100.0) < 10, "O inner counter must be hollow (even-odd)");
    }

    #[test]
    fn ta_e2000_layout_respects_1120_462_ratio_and_hit_tests() {
        let l1080 = SonyTaE2000Layout::compute(1920, 1080, 44.0, PresentationMode::FrontFaceplate2D);
        let ratio = l1080.deck_rect[2] / l1080.deck_rect[3];
        assert!((ratio - (1120.0 / 462.0)).abs() < 0.02, "unexpected ratio {ratio}");
        assert!(l1080.deck_rect[2] <= 1920.0 * 0.93);
        assert!(l1080.deck_rect[1] >= 44.0);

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
