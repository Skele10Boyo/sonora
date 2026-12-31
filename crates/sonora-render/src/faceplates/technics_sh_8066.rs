use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{PresetParamValue, PresentationMode};

use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::materials::OpticalMaterialPack;
use crate::faceplates::{
    pack_silk_key, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer, FaceplateButtonCommand,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateInputOutcome, FaceplatePrepareCtx, SilkAlign,
};

/// Exact real-world Technics SH-8066 slim chassis ratio (`430 mm x 105 mm ~ 4.09 : 1`).
pub const SH8066_DECK_REF_W: f32 = 950.0;
pub const SH8066_DECK_REF_H: f32 = 232.0;

// Native pixel aspect ratios of the 3 Nano-Banana decals loaded by Technics SH-8066.
pub const TECHNICS_WORDMARK_AR: f32 = 791.0 / 166.0;
pub const TECHNICS_SH8066_SILK_AR: f32 = 1125.0 / 134.0;
pub const TECHNICS_DIRECT_TOUCH_AR: f32 = 1098.0 / 167.0;

pub const SH8066_NUM_BANDS: usize = 12;
pub const SH8066_NUM_ROWS: usize = 13;

pub const SH8066_BANDS_HZ: [f32; SH8066_NUM_BANDS] = [
    25.0, 40.0, 63.0, 100.0, 160.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];
pub const SH8066_BAND_LABELS: [&str; SH8066_NUM_BANDS] = [
    "25", "40", "63", "100", "160", "250", "500", "1k", "2k", "4k", "8k", "16k",
];
pub const SH8066_LEFT_BTNS: [&str; 7] = ["L", "R", "L·R", "SPECTRUM", "EQ LEVEL", "EQ ON", "LOCK"];
pub const SH8066_MEM_BTNS: [&str; 8] = ["1", "2", "3", "4", "5", "6", "7", "8"];

/// 3 immutable factory ROM preset curves (`MEMORY 1..3`) matching the SH-8066 manual.
pub const SH8066_FACTORY_CURVES_DB: [[i8; SH8066_NUM_BANDS]; 3] = [
    [6, 6, 4, 2, 0, -2, -2, 0, 2, 4, 6, 8],     // 1: Acoustic Smile
    [-4, -2, 0, 2, 4, 6, 6, 4, 2, 0, -2, -2],   // 2: Vocal Presence
    [0; SH8066_NUM_BANDS],                      // 3: Studio Flat
];

#[inline]
pub fn snap_db_2(db: i8) -> i8 {
    let clamped = (db as i16).clamp(-12, 12);
    (((clamped as f32) / 2.0).round() as i8 * 2).clamp(-12, 12)
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Sh8066ChannelMode {
    Left = 0,
    Right = 1,
    #[default]
    StereoLR = 2,
}

impl Sh8066ChannelMode {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn from_u8(v: u8) -> Self {
        match v {
            0 => Self::Left,
            1 => Self::Right,
            _ => Self::StereoLR,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::Left => "L",
            Self::Right => "R",
            Self::StereoLR => "L·R",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Sh8066DisplayMode {
    #[default]
    SpectrumPlusEq = 0,
    SpectrumOnly = 1,
    EqLevelOnly = 2,
}

impl Sh8066DisplayMode {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::SpectrumOnly,
            2 => Self::EqLevelOnly,
            _ => Self::SpectrumPlusEq,
        }
    }

    pub const fn short_label(self) -> &'static str {
        match self {
            Self::SpectrumPlusEq => "SPECTRUM + EQ",
            Self::SpectrumOnly => "SPECTRUM",
            Self::EqLevelOnly => "EQ LEVEL",
        }
    }
}

/// Interactive panel-local state for the bespoke `Technics SH-8066` Direct-Touch EQ.
/// Audio playback remains strictly `SOURCE DIRECT (DRY)` during all visual curve edits.
#[derive(Clone, Copy, Debug)]
pub struct TechnicsSh8066State {
    pub live_l_db: [i8; SH8066_NUM_BANDS],
    pub live_r_db: [i8; SH8066_NUM_BANDS],
    pub user_curves_l_db: [[i8; SH8066_NUM_BANDS]; 5],
    pub user_curves_r_db: [[i8; SH8066_NUM_BANDS]; 5],
    /// `0..=2` = fixed factory ROM (`1..=3`), `3..=7` = editable user memory (`4..=8`).
    pub active_memory: u8,
    pub channel_mode: Sh8066ChannelMode,
    pub display_mode: Sh8066DisplayMode,
    pub eq_on: bool,
    pub locked: bool,
    pub last_touch_band: Option<usize>,
}

impl Default for TechnicsSh8066State {
    fn default() -> Self {
        let mut user_l = [[0i8; SH8066_NUM_BANDS]; 5];
        let mut user_r = [[0i8; SH8066_NUM_BANDS]; 5];
        // Seed user memory banks with musical starting curves so recalling 4..8 looks alive.
        user_l[0] = [4, 4, 2, 0, -2, -2, 0, 2, 4, 4, 2, 0];
        user_r[0] = [4, 4, 2, 0, -2, -2, 0, 2, 4, 4, 2, 0];
        user_l[1] = [8, 6, 4, 2, 0, 0, 0, 0, 2, 2, 4, 4];
        user_r[1] = [8, 6, 4, 2, 0, 0, 0, 0, 2, 2, 4, 4];
        user_l[2] = [-2, -2, 0, 2, 4, 4, 2, 2, 4, 6, 6, 4];
        user_r[2] = [-2, -2, 0, 2, 4, 4, 2, 2, 4, 6, 6, 4];
        user_l[3] = [0, 0, 2, 2, 0, -2, -2, 0, 2, 4, 6, 8];
        user_r[3] = [0, 0, 2, 2, 0, -2, -2, 0, 2, 4, 6, 8];
        user_l[4] = [0; SH8066_NUM_BANDS];
        user_r[4] = [0; SH8066_NUM_BANDS];
        Self {
            live_l_db: SH8066_FACTORY_CURVES_DB[0],
            live_r_db: SH8066_FACTORY_CURVES_DB[0],
            user_curves_l_db: user_l,
            user_curves_r_db: user_r,
            active_memory: 0,
            channel_mode: Sh8066ChannelMode::StereoLR,
            display_mode: Sh8066DisplayMode::SpectrumPlusEq,
            eq_on: true,
            locked: false,
            last_touch_band: None,
        }
    }
}

impl TechnicsSh8066State {
    pub fn select_memory(&mut self, slot: u8) -> u8 {
        let s = slot.min(7);
        self.active_memory = s;
        if s < 3 {
            let c = SH8066_FACTORY_CURVES_DB[s as usize];
            self.live_l_db = c;
            self.live_r_db = c;
        } else {
            let ui = (s - 3) as usize;
            self.live_l_db = self.user_curves_l_db[ui];
            self.live_r_db = self.user_curves_r_db[ui];
        }
        self.last_touch_band = None;
        s
    }

    pub fn select_channel(&mut self, ch: Sh8066ChannelMode) {
        self.channel_mode = ch;
        self.last_touch_band = None;
    }

    fn ensure_writable_user_slot(&mut self) -> usize {
        if self.active_memory < 3 {
            self.user_curves_l_db[0] = self.live_l_db;
            self.user_curves_r_db[0] = self.live_r_db;
            self.active_memory = 3; // MEMORY 4
        }
        (self.active_memory - 3) as usize
    }

    pub fn apply_touch(&mut self, band: usize, db: i8) -> bool {
        if self.locked {
            return false;
        }
        let b = band.min(SH8066_NUM_BANDS - 1);
        let snapped = snap_db_2(db);
        let ui = self.ensure_writable_user_slot();
        match self.channel_mode {
            Sh8066ChannelMode::Left => {
                self.live_l_db[b] = snapped;
                self.user_curves_l_db[ui][b] = snapped;
            }
            Sh8066ChannelMode::Right => {
                self.live_r_db[b] = snapped;
                self.user_curves_r_db[ui][b] = snapped;
            }
            Sh8066ChannelMode::StereoLR => {
                self.live_l_db[b] = snapped;
                self.live_r_db[b] = snapped;
                self.user_curves_l_db[ui][b] = snapped;
                self.user_curves_r_db[ui][b] = snapped;
            }
        }
        true
    }

    pub fn apply_touch_stroke(&mut self, band: usize, db: i8) -> bool {
        if self.locked {
            return false;
        }
        let dst_b = band.min(SH8066_NUM_BANDS - 1);
        let dst_db = snap_db_2(db);
        if let Some(prev_b) = self.last_touch_band {
            let p = prev_b.min(SH8066_NUM_BANDS - 1);
            if p != dst_b {
                let start_db = match self.channel_mode {
                    Sh8066ChannelMode::Right => self.live_r_db[p],
                    _ => self.live_l_db[p],
                } as f32;
                let steps = (dst_b as isize - p as isize).unsigned_abs();
                let dir: isize = if dst_b > p { 1 } else { -1 };
                for s_i in 1..=steps {
                    let t = s_i as f32 / steps as f32;
                    let cur_b = (p as isize + dir * s_i as isize) as usize;
                    let interp = (start_db + (dst_db as f32 - start_db) * t).round() as i8;
                    let _ = self.apply_touch(cur_b, interp);
                }
            } else {
                let _ = self.apply_touch(dst_b, dst_db);
            }
        } else {
            let _ = self.apply_touch(dst_b, dst_db);
        }
        self.last_touch_band = Some(dst_b);
        true
    }

    pub fn flatten_active_curve(&mut self) -> bool {
        if self.locked {
            return false;
        }
        let ui = self.ensure_writable_user_slot();
        match self.channel_mode {
            Sh8066ChannelMode::Left => {
                self.live_l_db = [0; SH8066_NUM_BANDS];
                self.user_curves_l_db[ui] = [0; SH8066_NUM_BANDS];
            }
            Sh8066ChannelMode::Right => {
                self.live_r_db = [0; SH8066_NUM_BANDS];
                self.user_curves_r_db[ui] = [0; SH8066_NUM_BANDS];
            }
            Sh8066ChannelMode::StereoLR => {
                self.live_l_db = [0; SH8066_NUM_BANDS];
                self.live_r_db = [0; SH8066_NUM_BANDS];
                self.user_curves_l_db[ui] = [0; SH8066_NUM_BANDS];
                self.user_curves_r_db[ui] = [0; SH8066_NUM_BANDS];
            }
        }
        self.last_touch_band = None;
        true
    }
}

/// Complete pixel-snapped `950 : 232` orthographic layout for `technics-sh8066-touch`.
/// Authentic 1985 Matsushita/Technics `"Technics Brown"` dark quartz umber-bronze fascia.
#[derive(Clone, Copy, Debug)]
pub struct TechnicsSh8066Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub end_bevel_w: f32,
    pub util_seam_x: f32,
    pub bay_seam_x: f32,
    pub header_rule_y: f32,
    pub lower_groove_y: f32,
    pub vfd_rect: [f32; 4],
    pub touch_pad_rect: [f32; 4],
    pub touch_grid_rect: [f32; 4],
    pub technics_decal_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub touch_badge_rect: [f32; 4],
    /// `[cx, cy, outer_r, 0.0]` for the machined silver 1/4-inch `MIC` calibration jack.
    pub mic_jack: [f32; 4],
    /// `0`: `POWER`
    /// `1..=3`: `L`, `R`, `L·R`
    /// `4..=5`: `SPECTRUM`, `EQ LEVEL`
    /// `6..=7`: `EQ ON`, `LOCK`
    /// `8..=15`: `MEMORY 1..8`
    /// `16`: `FLAT`
    pub buttons: [[f32; 4]; 17],
}

impl TechnicsSh8066Layout {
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
                util_seam_x: 0.0,
                bay_seam_x: 0.0,
                header_rule_y: 0.0,
                lower_groove_y: 0.0,
                vfd_rect: [0.0, 0.0, w, h],
                touch_pad_rect: [0.0; 4],
                touch_grid_rect: [0.0; 4],
                technics_decal_rect: [0.0; 4],
                model_decal_rect: [0.0; 4],
                touch_badge_rect: [0.0; 4],
                mic_jack: [0.0; 4],
                buttons: [[0.0; 4]; 17],
            };
        }

        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.445).min(avail_h - 28.0).max(100.0);
        let scale = (max_w / SH8066_DECK_REF_W).min(max_h / SH8066_DECK_REF_H);
        let deck_w = (SH8066_DECK_REF_W * scale).round();
        let deck_h = (SH8066_DECK_REF_H * scale).round();
        let deck_x = ((w - deck_w) * 0.5).round();
        let deck_y = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 14.0);

        let rx = deck_x;
        let ry = deck_y;
        let rw = deck_w;
        let rh = deck_h;
        let s = rw / SH8066_DECK_REF_W;
        let end_bevel_w = (4.0 * s).round().max(2.0);

        let util_seam_x = (rx + 92.0 * s).round();
        let bay_seam_x = (rx + 556.0 * s).round();
        let header_rule_y = (ry + 40.0 * s).round();
        let lower_groove_y = (ry + 177.0 * s).round();

        // Matched twin cavities: left fluorescent VFD + right capacitive Direct-Touch acrylic panel
        let vx = (rx + 106.0 * s).round();
        let vy = (ry + 46.0 * s).round();
        let vw = (434.0 * s).round().max(180.0);
        let vh = (124.0 * s).round().max(64.0);

        let tx = (rx + 572.0 * s).round();
        let ty = vy;
        let tw = (358.0 * s).round().max(160.0);
        let th = vh;

        // Exact integer-multiple 12x13 Direct-Touch coordinate grid inside touch_pad_rect
        let pad_l = (29.0 * s).round();
        let pad_r = (10.0 * s).round();
        let pad_t = (8.0 * s).round();
        let pad_b = (16.0 * s).round();
        let raw_gw = (tw - pad_l - pad_r).max(120.0);
        let raw_gh = (th - pad_t - pad_b).max(65.0);
        let cell_w = (raw_gw / SH8066_NUM_BANDS as f32).floor().max(8.0);
        let cell_h = (raw_gh / SH8066_NUM_ROWS as f32).floor().max(4.0);
        let gw = cell_w * SH8066_NUM_BANDS as f32;
        let gh = cell_h * SH8066_NUM_ROWS as f32;
        let gx = (tx + pad_l + (raw_gw - gw) * 0.5).round();
        let gy = (ty + pad_t + (raw_gh - gh) * 0.5).round();

        // Upper header decals — native aspect ratio preserved, integer-snapped origin/height
        let header_cy = (ry + 21.5 * s).round();
        let tech_h = (17.5 * s).round().max(6.0);
        let tech_w = tech_h * TECHNICS_WORDMARK_AR;
        let tech_x = vx;
        let tech_y = (header_cy - tech_h * 0.5).round();

        let mod_h = (15.5 * s).round().max(6.0);
        let mod_w = mod_h * TECHNICS_SH8066_SILK_AR;
        let mod_x = (tech_x + tech_w + 16.0 * s).round();
        let mod_y = (header_cy - mod_h * 0.5).round();

        let badge_h = (17.0 * s).round().max(6.0);
        let badge_w = badge_h * TECHNICS_DIRECT_TOUCH_AR;
        let badge_x = (tx + (tw - badge_w) * 0.5).round();
        let badge_y = (header_cy - badge_h * 0.5).round();

        // Left utility column: 1/4-inch machined chrome MIC calibration jack
        let mic_cx = (rx + 51.0 * s).round();
        let mic_cy = (ry + 144.0 * s).round();
        let mic_r = (13.0 * s).round().max(5.0);

        let mut buttons = [[0.0_f32; 4]; 17];

        // 0: POWER (stand-by / on) push switch
        buttons[0] = [
            (rx + 20.0 * s).round(),
            (ry + 66.0 * s).round(),
            (rx + 82.0 * s).round(),
            (ry + 88.0 * s).round(),
        ];

        // Lower twin micro-switch row (1..=16)
        let row_y0 = (ry + 196.0 * s).round();
        let row_y1 = (ry + 215.0 * s).round();

        // Left switch cluster centered under VFD: [L R L·R]  [SPECTRUM EQ LEVEL]  [EQ ON LOCK]
        let cw_ch = (42.0 * s).round().max(14.0);
        let cw_mode = (63.0 * s).round().max(24.0);
        let cw_ctrl = (52.0 * s).round().max(20.0);
        let g_sm = (5.0 * s).round().max(2.0);
        let g_gp = (14.0 * s).round().max(4.0);
        let total_left_w = 3.0 * cw_ch + 2.0 * g_sm + g_gp + 2.0 * cw_mode + g_sm + g_gp + 2.0 * cw_ctrl + g_sm;
        let mut cx = (vx + (vw - total_left_w) * 0.5).round();
        for i in 0..3 {
            buttons[1 + i] = [cx, row_y0, cx + cw_ch, row_y1];
            cx += cw_ch + g_sm;
        }
        cx = cx - g_sm + g_gp;
        for i in 0..2 {
            buttons[4 + i] = [cx, row_y0, cx + cw_mode, row_y1];
            cx += cw_mode + g_sm;
        }
        cx = cx - g_sm + g_gp;
        for i in 0..2 {
            buttons[6 + i] = [cx, row_y0, cx + cw_ctrl, row_y1];
            cx += cw_ctrl + g_sm;
        }

        // Right switch cluster aligned under Direct-Touch matrix: [1..8]  [FLAT]
        let mem_w = (32.0 * s).round().max(12.0);
        let flat_w = (52.0 * s).round().max(20.0);
        let g_mem = (5.0 * s).round().max(2.0);
        let g_flat = (11.0 * s).round().max(3.0);
        let total_right_w = 8.0 * mem_w + 7.0 * g_mem + g_flat + flat_w;
        let mut mx = (tx + (tw - total_right_w) * 0.5).round();
        for i in 0..8 {
            buttons[8 + i] = [mx, row_y0, mx + mem_w, row_y1];
            mx += mem_w + g_mem;
        }
        mx = mx - g_mem + g_flat;
        buttons[16] = [mx, row_y0, mx + flat_w, row_y1];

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
            util_seam_x,
            bay_seam_x,
            header_rule_y,
            lower_groove_y,
            vfd_rect: [vx, vy, vw, vh],
            touch_pad_rect: [tx, ty, tw, th],
            touch_grid_rect: [gx, gy, gw, gh],
            technics_decal_rect: [tech_x, tech_y, tech_w, tech_h],
            model_decal_rect: [mod_x, mod_y, mod_w, mod_h],
            touch_badge_rect: [badge_x, badge_y, badge_w, badge_h],
            mic_jack: [mic_cx, mic_cy, mic_r, 0.0],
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
            let has_top_led = i <= 15;
            let y_pad_top = if has_top_led { 8.0 * self.unit_s } else { 0.0 };
            let y_pad_bot = if has_top_led { 2.0 } else { 0.0 };
            if px >= b[0] && px <= b[2] && py >= b[1] - y_pad_top && py <= b[3] + y_pad_bot {
                let cmd = match i {
                    0 => FaceplateButtonCommand::Sh8066PowerStatus,
                    1 => FaceplateButtonCommand::SelectSh8066Channel(0),
                    2 => FaceplateButtonCommand::SelectSh8066Channel(1),
                    3 => FaceplateButtonCommand::SelectSh8066Channel(2),
                    4 => FaceplateButtonCommand::SelectSh8066SpectrumMode,
                    5 => FaceplateButtonCommand::SelectSh8066EqLevelMode,
                    6 => FaceplateButtonCommand::ToggleSh8066EqOn,
                    7 => FaceplateButtonCommand::ToggleSh8066Lock,
                    8..=15 => FaceplateButtonCommand::SelectSh8066Memory((i - 8) as u8),
                    16 => FaceplateButtonCommand::FlatSh8066Curve,
                    _ => return None,
                };
                return Some((i, cmd));
            }
        }
        None
    }

    /// Maps a pixel position on the `12 x 13` capacitive `DIRECT-TOUCH` coordinate grid
    /// to `(band 0..=11, db -12..=+12 step 2)`.
    pub fn hit_test_touch_matrix(&self, px: f32, py: f32) -> Option<(usize, i8)> {
        if !self.is_faceplate_2d {
            return None;
        }
        let g = self.touch_grid_rect;
        if g[2] <= 1.0 || g[3] <= 1.0 {
            return None;
        }
        let pad = 3.0 * self.unit_s;
        if px < g[0] - pad || px > g[0] + g[2] + pad || py < g[1] - pad || py > g[1] + g[3] + pad {
            return None;
        }
        self.trace_touch_clamped(px, py)
    }

    /// Same as `hit_test_touch_matrix` but clamps coordinates to the grid bounds for smooth dragging.
    pub fn trace_touch_clamped(&self, px: f32, py: f32) -> Option<(usize, i8)> {
        if !self.is_faceplate_2d {
            return None;
        }
        let g = self.touch_grid_rect;
        if g[2] <= 1.0 || g[3] <= 1.0 {
            return None;
        }
        let col_w = g[2] / SH8066_NUM_BANDS as f32;
        let row_h = g[3] / SH8066_NUM_ROWS as f32;
        let band = (((px - g[0]) / col_w).floor() as i32).clamp(0, (SH8066_NUM_BANDS - 1) as i32)
            as usize;
        let row_top = (((py - g[1]) / row_h).floor() as i32).clamp(0, (SH8066_NUM_ROWS - 1) as i32);
        let db = (12 - 2 * row_top) as i8;
        Some((band, db))
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct TechnicsSh8066Uniform {
    pub canvas_and_mode: [f32; 4],     // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    pub deck_rect: [f32; 4],           // [deck_x, deck_y, deck_w, deck_h]
    pub fascia_rect: [f32; 4],         // [rx, ry, rw, rh]
    pub vfd_rect: [f32; 4],            // [vx, vy, vw, vh]
    pub touch_pad_rect: [f32; 4],      // [tx, ty, tw, th]
    pub touch_grid_rect: [f32; 4],     // [gx, gy, gw, gh]
    pub seams_and_scale: [f32; 4],     // [util_seam_x, bay_seam_x, header_rule_y, unit_s]
    pub groove_and_flags: [f32; 4],    // [lower_groove_y, end_bevel_w, audio_energy, locked_01]
    pub flags_b: [f32; 4],             // [channel_mode, eq_on_01, hover_btn, hover_touch_01]
    pub technics_decal_rect: [f32; 4], // [x, y, w, h]
    pub model_decal_rect: [f32; 4],    // [x, y, w, h]
    pub touch_badge_rect: [f32; 4],    // [x, y, w, h]
    pub mic_jack: [f32; 4],            // [cx, cy, r, 0.0]
    pub eq_l_db: [[f32; 4]; 3],        // 12 bands Left EQ dB (-12..+12)
    pub eq_r_db: [[f32; 4]; 3],        // 12 bands Right EQ dB (-12..+12)
    pub buttons: [[f32; 4]; 17],
    pub btn_states: [[f32; 4]; 17],    // [led_amt, led_r, led_g, led_b]
    pub cavity_radiance: [[f32; 4]; 4],
}

impl Default for TechnicsSh8066Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

/// Dedicated static GPU compositor for `technics-sh8066-touch` (`Technics SH-8066`).
/// Loads ONLY the 3 Technics decals lazily via `BrandDecalCache` and binds shared optical materials.
pub struct TechnicsSh8066Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_technics: std::sync::Arc<DecalTexture>,
    decal_model: std::sync::Arc<DecalTexture>,
    decal_touch: std::sync::Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: TechnicsSh8066State,
    hovered_btn: i32,
    hovered_touch: bool,
    dragging_touch: bool,
}

impl TechnicsSh8066Faceplate {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
        let mut cache = BrandDecalCache::new(device);
        let materials = Arc::new(OpticalMaterialPack::load(device, queue));
        Self::new_with_cache(device, queue, &mut cache, &materials)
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
            label: Some("sonora_sh_8066_fp_bgl"),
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
                tex_entry(1), // t_disp (live 12+1 fluorescent VFD)
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(3), // t_silk (1:1 deck-space control + touch-grid legends)
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(5), // t_decal_technics
                tex_entry(6), // t_decal_model
                tex_entry(7), // t_decal_touch
                wgpu::BindGroupLayoutEntry {
                    binding: 8,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(9), // t_mat_al_black
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_technics_sh_8066_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_technics_sh_8066.wgsl").into(),
            ),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_sh_8066_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_sh_8066_fp_pipeline"),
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
            label: Some("sonora_sh_8066_fp_uniform"),
            size: std::mem::size_of::<TechnicsSh8066Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_sh_8066_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);

        // Load exclusively the 3 Technics SH-8066 decals lazily via BrandDecalCache.
        let decal_technics =
            decal_cache.get_or_load(device, queue, "technics_wordmark_metal.png");
        let decal_model =
            decal_cache.get_or_load(device, queue, "technics_sh8066_model_silk.png");
        let decal_touch =
            decal_cache.get_or_load(device, queue, "technics_direct_touch_badge.png");

        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_technics,
            decal_model,
            decal_touch,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_sh_8066_silk"),
            state: TechnicsSh8066State::default(),
            hovered_btn: -1,
            hovered_touch: false,
            dragging_touch: false,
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
        layout: &TechnicsSh8066Layout,
    ) -> i64 {
        let extra = pack_silk_key((layout.bay_seam_x - layout.deck_rect[0]).round() as i32, 0);
        self.silkscreen.ensure_size(
            device,
            queue,
            layout.is_faceplate_2d,
            layout.deck_rect[2],
            layout.deck_rect[3],
            extra,
            |canvas| {
                let dx = layout.deck_rect[0];
                let dy = layout.deck_rect[1];
                let s = layout.unit_s;

                // 1. Left utility column captions (POWER stand-by / on, MIC RP-3800E)
                let pwr = layout.buttons[0];
                canvas.draw_text(
                    "stand-by / on",
                    (pwr[0] + pwr[2]) * 0.5 - dx,
                    (pwr[1] - 15.0 * s) - dy,
                    5.8 * s,
                    0.25 * s,
                    SilkAlign::Center,
                    Some(70.0 * s),
                );
                canvas.draw_text(
                    "POWER",
                    (pwr[0] + pwr[2]) * 0.5 - dx,
                    (pwr[1] + pwr[3]) * 0.5 - dy,
                    7.4 * s,
                    0.40 * s,
                    SilkAlign::Center,
                    Some((pwr[2] - pwr[0]) - 6.0 * s),
                );
                let mic_cx = layout.mic_jack[0] - dx;
                let mic_cy = layout.mic_jack[1] - dy;
                let mic_r = layout.mic_jack[2];
                canvas.draw_text(
                    "MIC",
                    mic_cx,
                    mic_cy - mic_r - 9.0 * s,
                    6.8 * s,
                    0.45 * s,
                    SilkAlign::Center,
                    None,
                );
                canvas.draw_text(
                    "RP-3800E",
                    mic_cx,
                    mic_cy + mic_r + 8.5 * s,
                    5.5 * s,
                    0.25 * s,
                    SilkAlign::Center,
                    Some(68.0 * s),
                );

                // 2. Direct-Touch 12x13 coordinate matrix legends (dB scale on left, 25..16k Hz on bottom)
                let tg = layout.touch_grid_rect;
                let col_w = tg[2] / SH8066_NUM_BANDS as f32;
                let row_h = tg[3] / SH8066_NUM_ROWS as f32;
                for &(row_idx, lbl) in &[
                    (0usize, "+12"),
                    (3, "+6"),
                    (6, "0"),
                    (9, "-6"),
                    (12, "-12"),
                ] {
                    let ry_c = tg[1] + (row_idx as f32 + 0.5) * row_h - dy;
                    canvas.draw_text(
                        lbl,
                        (tg[0] - 4.5 * s) - dx,
                        ry_c,
                        5.8 * s,
                        0.15 * s,
                        SilkAlign::Right,
                        Some(22.0 * s),
                    );
                }
                canvas.draw_text(
                    "dB",
                    (tg[0] - 4.5 * s) - dx,
                    tg[1] + 1.5 * row_h - dy,
                    5.0 * s,
                    0.1,
                    SilkAlign::Right,
                    None,
                );
                let freq_cy = (tg[1] + tg[3] + 8.0 * s) - dy;
                for (bi, lbl) in SH8066_BAND_LABELS.iter().enumerate() {
                    let bx_c = tg[0] + (bi as f32 + 0.5) * col_w - dx;
                    canvas.draw_text(
                        lbl,
                        bx_c,
                        freq_cy,
                        5.8 * s,
                        0.1,
                        SilkAlign::Center,
                        Some((col_w - 2.0).max(10.0)),
                    );
                }

                // 3. Lower switch strip group headers (y = 183.5 * s)
                let grp_y = (layout.fascia_rect[1] + 183.5 * s) - dy;
                let grp_specs: [(usize, usize, &str); 6] = [
                    (1, 3, "CHANNEL"),
                    (4, 5, "DISPLAY MODE"),
                    (6, 7, "CONTROL"),
                    (8, 10, "1–3 PRESET"),
                    (11, 15, "4–8 USER MEMORY"),
                    (16, 16, "RESET"),
                ];
                for (i0, i1, lbl) in grp_specs {
                    let x0 = layout.buttons[i0][0];
                    let x1 = layout.buttons[i1][2];
                    canvas.draw_text(
                        lbl,
                        (x0 + x1) * 0.5 - dx,
                        grp_y,
                        5.2 * s,
                        0.45 * s,
                        SilkAlign::Center,
                        Some((x1 - x0 + 6.0 * s).max(28.0)),
                    );
                }

                // 4. Lower left micro-switch keycap legends (1..=7)
                for (i, label) in SH8066_LEFT_BTNS.iter().enumerate() {
                    let b = layout.buttons[1 + i];
                    let max_bw = ((b[2] - b[0]) - 5.0 * s.max(1.0)).max(10.0);
                    let px_sz = if label.len() <= 3 { 7.0 * s } else { 6.2 * s };
                    canvas.draw_text(
                        label,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 - dy,
                        px_sz,
                        0.20 * s,
                        SilkAlign::Center,
                        Some(max_bw),
                    );
                }

                // 5. Lower right MEMORY 1..8 and FLAT legends (8..=16)
                for (i, label) in SH8066_MEM_BTNS.iter().enumerate() {
                    let b = layout.buttons[8 + i];
                    let max_bw = ((b[2] - b[0]) - 4.0 * s.max(1.0)).max(10.0);
                    canvas.draw_text(
                        label,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 - dy,
                        7.2 * s,
                        0.15 * s,
                        SilkAlign::Center,
                        Some(max_bw),
                    );
                }
                let fb = layout.buttons[16];
                canvas.draw_text(
                    "FLAT",
                    (fb[0] + fb[2]) * 0.5 - dx,
                    (fb[1] + fb[3]) * 0.5 - dy,
                    6.5 * s,
                    0.25 * s,
                    SilkAlign::Center,
                    Some(((fb[2] - fb[0]) - 5.0 * s).max(12.0)),
                );
            },
        )
    }

    pub fn build_uniform(
        &self,
        layout: &TechnicsSh8066Layout,
        state: &TechnicsSh8066State,
        audio_energy: f32,
        hovered_btn: i32,
        hovered_touch: bool,
        cavity_radiance: CavityRadiance4,
    ) -> TechnicsSh8066Uniform {
        let aqua = [0.235, 0.949, 0.824];       // #3CF2D2 Technics fluorescent mint-aqua
        let coral_amber = [1.000, 0.440, 0.220]; // #FF7038
        let warm_amber = [1.000, 0.651, 0.220];  // #FFA638
        let power_led = [1.000, 0.340, 0.140];
        let lock_red = [1.000, 0.175, 0.145];

        let mut btn_states = [[0.0_f32; 4]; 17];
        btn_states[0] = [1.0, power_led[0], power_led[1], power_led[2]];
        btn_states[1] = [
            if state.channel_mode == Sh8066ChannelMode::Left { 1.0 } else { 0.0 },
            aqua[0], aqua[1], aqua[2],
        ];
        btn_states[2] = [
            if state.channel_mode == Sh8066ChannelMode::Right { 1.0 } else { 0.0 },
            aqua[0], aqua[1], aqua[2],
        ];
        btn_states[3] = [
            if state.channel_mode == Sh8066ChannelMode::StereoLR { 1.0 } else { 0.0 },
            aqua[0], aqua[1], aqua[2],
        ];
        btn_states[4] = [
            if state.display_mode != Sh8066DisplayMode::EqLevelOnly { 1.0 } else { 0.0 },
            aqua[0], aqua[1], aqua[2],
        ];
        btn_states[5] = [
            if state.display_mode == Sh8066DisplayMode::EqLevelOnly { 1.0 } else { 0.0 },
            coral_amber[0], coral_amber[1], coral_amber[2],
        ];
        btn_states[6] = [
            if state.eq_on { 1.0 } else { 0.0 },
            warm_amber[0], warm_amber[1], warm_amber[2],
        ];
        btn_states[7] = [
            if state.locked { 1.0 } else { 0.0 },
            lock_red[0], lock_red[1], lock_red[2],
        ];
        for i in 0..8 {
            let active = state.active_memory == i as u8;
            let c = if i < 3 { warm_amber } else { aqua };
            btn_states[8 + i] = [if active { 1.0 } else { 0.0 }, c[0], c[1], c[2]];
        }
        btn_states[16] = [0.0, coral_amber[0], coral_amber[1], coral_amber[2]];

        let pack12 = |arr: &[i8; SH8066_NUM_BANDS]| -> [[f32; 4]; 3] {
            [
                [arr[0] as f32, arr[1] as f32, arr[2] as f32, arr[3] as f32],
                [arr[4] as f32, arr[5] as f32, arr[6] as f32, arr[7] as f32],
                [arr[8] as f32, arr[9] as f32, arr[10] as f32, arr[11] as f32],
            ]
        };

        TechnicsSh8066Uniform {
            canvas_and_mode: [
                layout.vp_w,
                layout.vp_h,
                layout.top_inset_px,
                if layout.is_faceplate_2d { 1.0 } else { 0.0 },
            ],
            deck_rect: layout.deck_rect,
            fascia_rect: layout.fascia_rect,
            vfd_rect: layout.vfd_rect,
            touch_pad_rect: layout.touch_pad_rect,
            touch_grid_rect: layout.touch_grid_rect,
            seams_and_scale: [
                layout.util_seam_x,
                layout.bay_seam_x,
                layout.header_rule_y,
                layout.unit_s,
            ],
            groove_and_flags: [
                layout.lower_groove_y,
                layout.end_bevel_w,
                audio_energy.clamp(0.0, 1.0),
                if state.locked { 1.0 } else { 0.0 },
            ],
            flags_b: [
                state.channel_mode.as_u8() as f32,
                if state.eq_on { 1.0 } else { 0.0 },
                hovered_btn as f32,
                if hovered_touch { 1.0 } else { 0.0 },
            ],
            technics_decal_rect: layout.technics_decal_rect,
            model_decal_rect: layout.model_decal_rect,
            touch_badge_rect: layout.touch_badge_rect,
            mic_jack: layout.mic_jack,
            eq_l_db: pack12(&state.live_l_db),
            eq_r_db: pack12(&state.live_r_db),
            buttons: layout.buttons,
            btn_states,
            cavity_radiance,
        }
    }

    pub fn draw(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        enc: &mut wgpu::CommandEncoder,
        hdr_target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        uniform: &TechnicsSh8066Uniform,
    ) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(uniform));
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_sh_8066_fp_bg"),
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
                    resource: wgpu::BindingResource::TextureView(self.silkscreen.view()),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::Sampler(&self.decal_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&self.decal_technics.view),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(&self.decal_model.view),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(&self.decal_touch.view),
                },
                wgpu::BindGroupEntry {
                    binding: 8,
                    resource: wgpu::BindingResource::Sampler(&self.materials.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 9,
                    resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view),
                },
            ],
        });
        let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_sh_8066_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: hdr_target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color {
                        r: 0.0025,
                        g: 0.0022,
                        b: 0.0020,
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

impl BespokeFaceplate for TechnicsSh8066Faceplate {
    fn preset_id(&self) -> &'static str {
        "technics-sh8066-touch"
    }

    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        TechnicsSh8066Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }

    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        TechnicsSh8066Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D)
            .vfd_rect
    }

    fn display_target_size(
        &self,
        vp_w: u32,
        vp_h: u32,
        top_inset_px: f32,
        mode: PresentationMode,
    ) -> (u32, u32) {
        TechnicsSh8066Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }

    fn silk_dimensions(&self) -> (u32, u32) {
        self.silkscreen.dimensions()
    }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare_vp = ctx.mode == PresentationMode::BareSpectrum;
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_sh_8066_panel(
                self.state.live_l_db,
                self.state.live_r_db,
                self.state.active_memory,
                self.state.channel_mode.as_u8(),
                self.state.display_mode.as_u8(),
                self.state.eq_on,
                self.state.locked,
                is_bare_vp,
            );
        }
        let layout = TechnicsSh8066Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &layout)
    }

    fn release_residency(&mut self, device: &wgpu::Device) -> i64 {
        self.release_silkscreen(device)
    }

    fn apply_preset_params(&mut self, _params: &[(&str, PresetParamValue)]) {}

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "select_memory" => {
                self.state.select_memory(value.round().clamp(0.0, 7.0) as u8);
            }
            "channel_mode" => {
                self.state.select_channel(Sh8066ChannelMode::from_u8(
                    value.round().clamp(0.0, 2.0) as u8,
                ));
            }
            "display_mode" => {
                self.state.display_mode =
                    Sh8066DisplayMode::from_u8(value.round().clamp(0.0, 2.0) as u8);
            }
            "eq_on" => self.state.eq_on = value >= 0.5,
            "locked" => self.state.locked = value >= 0.5,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let layout = TechnicsSh8066Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let btn = layout.hit_test_button(x_px, y_px).map(|(i, _)| i);
        let touch = btn.is_none() && layout.hit_test_touch_matrix(x_px, y_px).is_some();
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_touch = touch;
        btn.is_some() || touch
    }

    fn clear_hover(&mut self) {
        self.hovered_btn = -1;
        self.hovered_touch = false;
    }

    fn is_dragging(&self) -> bool {
        self.dragging_touch
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let layout = TechnicsSh8066Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some((_, cmd)) = layout.hit_test_button(x_px, y_px) {
            let msg = match cmd {
                FaceplateButtonCommand::Sh8066PowerStatus => "SH-8066 POWER ON".to_string(),
                FaceplateButtonCommand::SelectSh8066Channel(ch) => {
                    let mode = Sh8066ChannelMode::from_u8(ch);
                    self.state.select_channel(mode);
                    format!("CHANNEL: {}", mode.label())
                }
                FaceplateButtonCommand::SelectSh8066SpectrumMode => {
                    let next = if self.state.display_mode == Sh8066DisplayMode::SpectrumPlusEq {
                        Sh8066DisplayMode::SpectrumOnly
                    } else {
                        Sh8066DisplayMode::SpectrumPlusEq
                    };
                    self.state.display_mode = next;
                    format!("MODE: {}", next.short_label())
                }
                FaceplateButtonCommand::SelectSh8066EqLevelMode => {
                    self.state.display_mode = Sh8066DisplayMode::EqLevelOnly;
                    "MODE: EQ LEVEL".to_string()
                }
                FaceplateButtonCommand::ToggleSh8066EqOn => {
                    let next = !self.state.eq_on;
                    self.state.eq_on = next;
                    if next { "EQ OVERLAY ON" } else { "EQ OVERLAY OFF" }.to_string()
                }
                FaceplateButtonCommand::ToggleSh8066Lock => {
                    let next = !self.state.locked;
                    self.state.locked = next;
                    self.dragging_touch = false;
                    if next { "DIRECT TOUCH LOCKED" } else { "DIRECT TOUCH UNLOCKED" }.to_string()
                }
                FaceplateButtonCommand::SelectSh8066Memory(slot) => {
                    let m = self.state.select_memory(slot);
                    let kind = if m < 3 { "PRESET" } else { "USER" };
                    format!("MEMORY {} ({kind})", m + 1)
                }
                FaceplateButtonCommand::FlatSh8066Curve => {
                    if self.state.flatten_active_curve() {
                        format!("M{} FLAT (0 dB)", self.state.active_memory + 1)
                    } else {
                        "DIRECT TOUCH LOCKED".to_string()
                    }
                }
                _ => return FaceplateInputOutcome::default(),
            };
            return FaceplateInputOutcome::with_flash(msg, 0.9);
        }

        if let Some((band, db)) = layout.hit_test_touch_matrix(x_px, y_px) {
            if self.state.locked {
                return FaceplateInputOutcome::with_flash("DIRECT TOUCH LOCKED", 0.9);
            }
            self.dragging_touch = true;
            self.state.last_touch_band = None;
            if self.state.apply_touch_stroke(band, db) {
                let b_lbl = SH8066_BAND_LABELS.get(band).copied().unwrap_or("1k");
                let ch_lbl = self.state.channel_mode.label();
                let mem = self.state.active_memory + 1;
                return FaceplateInputOutcome::with_flash(
                    format!("TOUCH M{mem} {ch_lbl} {b_lbl}Hz {db:+}dB"),
                    0.8,
                );
            }
            return FaceplateInputOutcome::consumed();
        }

        FaceplateInputOutcome::default()
    }

    fn on_pointer_drag(
        &mut self,
        x_px: f32,
        y_px: f32,
        _dx: f32,
        _dy: f32,
        ctx: &FaceplateHitCtx,
    ) -> FaceplateInputOutcome {
        if !self.dragging_touch {
            return FaceplateInputOutcome::default();
        }
        let layout = TechnicsSh8066Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some((band, db)) = layout.trace_touch_clamped(x_px, y_px) {
            if self.state.apply_touch_stroke(band, db) {
                let b_lbl = SH8066_BAND_LABELS.get(band).copied().unwrap_or("1k");
                let ch_lbl = self.state.channel_mode.label();
                let mem = self.state.active_memory + 1;
                return FaceplateInputOutcome::with_flash(
                    format!("TOUCH M{mem} {ch_lbl} {b_lbl}Hz {db:+}dB"),
                    0.65,
                );
            }
        }
        FaceplateInputOutcome::consumed()
    }

    fn on_pointer_up(&mut self) {
        self.dragging_touch = false;
        self.state.last_touch_band = None;
    }

    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        ctx: &FaceplateDrawCtx<'_>,
    ) {
        let layout = TechnicsSh8066Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let u = self.build_uniform(
            &layout,
            &self.state,
            ctx.audio_energy,
            self.hovered_btn,
            self.hovered_touch,
            ctx.cavity_radiance,
        );
        self.draw(ctx.device, ctx.queue, encoder, target_view, display_view, &u);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rects_overlap(a: [f32; 4], b: [f32; 4]) -> bool {
        a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
    }

    #[test]
    fn sh8066_layout_respects_decals_zero_overlap_and_all_17_hit_tests() {
        let l1080 = TechnicsSh8066Layout::compute(1920, 1080, 56.0, PresentationMode::FrontFaceplate2D);
        assert_eq!(l1080.deck_rect, l1080.fascia_rect, "SH-8066 is full-metal chassis");
        assert!(l1080.deck_rect[1] >= 56.0);

        // Native AR preserved for all 3 Technics Nano-Banana decals
        assert!(
            (l1080.technics_decal_rect[2] / l1080.technics_decal_rect[3] - TECHNICS_WORDMARK_AR).abs()
                < 1.0e-4
        );
        assert!(
            (l1080.model_decal_rect[2] / l1080.model_decal_rect[3] - TECHNICS_SH8066_SILK_AR).abs()
                < 1.0e-4
        );
        assert!(
            (l1080.touch_badge_rect[2] / l1080.touch_badge_rect[3] - TECHNICS_DIRECT_TOUCH_AR).abs()
                < 1.0e-4
        );

        // Zero decal overlap, zero bay overlap
        assert!(!rects_overlap(
            [
                l1080.technics_decal_rect[0],
                l1080.technics_decal_rect[1],
                l1080.technics_decal_rect[0] + l1080.technics_decal_rect[2],
                l1080.technics_decal_rect[1] + l1080.technics_decal_rect[3],
            ],
            [
                l1080.model_decal_rect[0],
                l1080.model_decal_rect[1],
                l1080.model_decal_rect[0] + l1080.model_decal_rect[2],
                l1080.model_decal_rect[1] + l1080.model_decal_rect[3],
            ],
        ));
        assert!(l1080.vfd_rect[0] + l1080.vfd_rect[2] < l1080.bay_seam_x);
        assert!(l1080.touch_pad_rect[0] > l1080.bay_seam_x);
        assert!(l1080.touch_badge_rect[0] > l1080.bay_seam_x);
        assert!(
            l1080.model_decal_rect[0] + l1080.model_decal_rect[2] < l1080.bay_seam_x,
            "SH-8066 model silkscreen should stay inside left bay header"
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

        // Verify all 17 button hit-tests
        let expected = [
            FaceplateButtonCommand::Sh8066PowerStatus,
            FaceplateButtonCommand::SelectSh8066Channel(0),
            FaceplateButtonCommand::SelectSh8066Channel(1),
            FaceplateButtonCommand::SelectSh8066Channel(2),
            FaceplateButtonCommand::SelectSh8066SpectrumMode,
            FaceplateButtonCommand::SelectSh8066EqLevelMode,
            FaceplateButtonCommand::ToggleSh8066EqOn,
            FaceplateButtonCommand::ToggleSh8066Lock,
            FaceplateButtonCommand::SelectSh8066Memory(0),
            FaceplateButtonCommand::SelectSh8066Memory(1),
            FaceplateButtonCommand::SelectSh8066Memory(2),
            FaceplateButtonCommand::SelectSh8066Memory(3),
            FaceplateButtonCommand::SelectSh8066Memory(4),
            FaceplateButtonCommand::SelectSh8066Memory(5),
            FaceplateButtonCommand::SelectSh8066Memory(6),
            FaceplateButtonCommand::SelectSh8066Memory(7),
            FaceplateButtonCommand::FlatSh8066Curve,
        ];
        for (i, exp) in expected.iter().enumerate() {
            let b = l1080.buttons[i];
            assert_eq!(
                l1080.hit_test_button((b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5),
                Some((i, *exp)),
                "button {i} hit-test mismatch"
            );
        }

        // BareSpectrum fills 5K edge-to-edge
        let lbare = TechnicsSh8066Layout::compute(5120, 1440, 56.0, PresentationMode::BareSpectrum);
        assert_eq!(lbare.display_target_size(), (5120, 1440));
        assert_eq!(lbare.hit_test_touch_matrix(100.0, 100.0), None);
    }

    #[test]
    fn direct_touch_matrix_hit_testing_covers_all_12x13_cells_and_rejects_outside() {
        let l5k = TechnicsSh8066Layout::compute(5120, 1440, 56.0, PresentationMode::FrontFaceplate2D);
        let g = l5k.touch_grid_rect;
        let col_w = g[2] / 12.0;
        let row_h = g[3] / 13.0;
        for band in 0..12usize {
            let cx = g[0] + (band as f32 + 0.5) * col_w;
            for row_top in 0..13usize {
                let cy = g[1] + (row_top as f32 + 0.5) * row_h;
                let expected_db = (12 - 2 * row_top as i32) as i8;
                assert_eq!(
                    l5k.hit_test_touch_matrix(cx, cy),
                    Some((band, expected_db)),
                    "cell ({band}, row={row_top}) hit-test mismatch"
                );
            }
        }
        assert_eq!(l5k.hit_test_touch_matrix(g[0] - 40.0, g[1] + 20.0), None);
        assert_eq!(l5k.hit_test_touch_matrix(g[0] + g[2] + 40.0, g[1] + 20.0), None);
        assert_eq!(l5k.hit_test_touch_matrix(g[0] + 20.0, g[1] - 40.0), None);
        assert_eq!(l5k.hit_test_touch_matrix(g[0] + 20.0, g[1] + g[3] + 40.0), None);

        // Verify clamped drag keeps tracing at corners
        assert_eq!(l5k.trace_touch_clamped(g[0] - 50.0, g[1] - 50.0), Some((0, 12)));
        assert_eq!(
            l5k.trace_touch_clamped(g[0] + g[2] + 50.0, g[1] + g[3] + 50.0),
            Some((11, -12))
        );
    }

    #[test]
    fn sh8066_lock_guard_and_channel_memory_semantics_work() {
        let mut st = TechnicsSh8066State::default();
        assert_eq!(st.active_memory, 0);
        assert_eq!(st.live_l_db, SH8066_FACTORY_CURVES_DB[0]);

        // Factory preset 1..3 promoted to MEMORY 4 on first touch so factory ROM stays immutable
        assert!(st.apply_touch(0, 10));
        assert_eq!(st.active_memory, 3);
        assert_eq!(st.live_l_db[0], 10);
        assert_eq!(st.live_r_db[0], 10);

        // Separate L / R editing
        st.select_channel(Sh8066ChannelMode::Left);
        assert!(st.apply_touch(5, 8));
        assert_eq!(st.live_l_db[5], 8);
        assert_eq!(st.live_r_db[5], -2);

        st.select_channel(Sh8066ChannelMode::Right);
        assert!(st.apply_touch(5, -6));
        assert_eq!(st.live_l_db[5], 8);
        assert_eq!(st.live_r_db[5], -6);

        // Drag stroke interpolation fills intermediate bands
        st.select_channel(Sh8066ChannelMode::StereoLR);
        st.last_touch_band = None;
        assert!(st.apply_touch_stroke(2, 0));
        assert!(st.apply_touch_stroke(6, 8));
        assert_eq!(st.live_l_db[2], 0);
        assert_eq!(st.live_l_db[4], 4);
        assert_eq!(st.live_l_db[6], 8);

        // LOCK protects curve against touch edits AND flatten
        st.locked = true;
        let saved_l = st.live_l_db;
        let saved_r = st.live_r_db;
        assert!(!st.apply_touch(1, -12));
        assert!(!st.apply_touch_stroke(9, -12));
        assert!(!st.flatten_active_curve());
        assert_eq!(st.live_l_db, saved_l);
        assert_eq!(st.live_r_db, saved_r);

        // Unlock & flatten works; factory preset 1 remained intact
        st.locked = false;
        assert!(st.flatten_active_curve());
        assert_eq!(st.live_l_db, [0; 12]);
        assert_eq!(st.live_r_db, [0; 12]);
        st.select_memory(0);
        assert_eq!(st.live_l_db, SH8066_FACTORY_CURVES_DB[0]);
    }
}
