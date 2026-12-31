use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{PresetParamValue, PresentationMode};

use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::materials::OpticalMaterialPack;
use crate::faceplates::{
    track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateButtonCommand, FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect,
    FaceplateInputOutcome, FaceplatePrepareCtx, SilkAlign,
};

/// Exact real-world Sansui SE-9 tall chassis proportions (`430 mm x 148 mm ~ 2.905 : 1`).
pub const SE9_DECK_REF_W: f32 = 950.0;
pub const SE9_DECK_REF_H: f32 = 327.0;

// Native pixel aspect ratios of the 2 Nano-Banana decals loaded by Sansui SE-9.
pub const SANSUI_EMBLEM_AR: f32 = 447.0 / 380.0;
pub const SANSUI_SE9_SILK_AR: f32 = 1099.0 / 150.0;

pub const SE9_NUM_BANDS: usize = 8;
pub const SE9_NUM_FADERS: usize = 16; // 0..8 Left, 8..16 Right

/// Official 8 Sansui SE-9 octave center frequencies (Hz).
pub const SE9_BANDS_HZ: [f32; SE9_NUM_BANDS] = [
    80.0, 160.0, 315.0, 630.0, 1250.0, 2500.0, 5000.0, 10000.0,
];
pub const SE9_BAND_LABELS: [&str; SE9_NUM_BANDS] = [
    "80", "160", "315", "630", "1.25k", "2.5k", "5k", "10k",
];

/// 4 iconic motorized preset curves (`MEMORY 1..4`) in dB (`[-12.0 .. +12.0]`).
pub const SE9_MEMORY_CURVES_DB: [[f32; SE9_NUM_BANDS]; 4] = [
    [8.0, 5.5, 2.0, -1.5, -2.0, 1.5, 5.0, 7.5],   // MEMORY 1: Hi-Fi Loudness Smile
    [-3.0, -1.5, 1.0, 4.0, 6.5, 5.5, 2.0, -1.0],  // MEMORY 2: Studio Vocal Presence
    [4.5, 6.0, 4.0, 1.5, 0.0, -1.5, -3.0, -4.5],  // MEMORY 3: Warm Analog Tape
    [7.5, 4.0, 0.5, -2.5, -1.0, 2.5, 6.0, 9.0],   // MEMORY 4: Air & Sub Tilt
];

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Se9ChannelDisplayMode {
    Left = 0,
    Right = 1,
    #[default]
    StereoLR = 2,
}

impl Se9ChannelDisplayMode {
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
            Self::Left => "LEFT",
            Self::Right => "RIGHT",
            Self::StereoLR => "L+R",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Se9MonitorSource {
    #[default]
    Source = 0,
    Tape1 = 1,
    Tape2 = 2,
}

impl Se9MonitorSource {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::Tape1,
            2 => Self::Tape2,
            _ => Self::Source,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::Source => "SOURCE",
            Self::Tape1 => "TAPE 1",
            Self::Tape2 => "TAPE 2",
        }
    }
}

/// Interactive panel-local state for the bespoke `Sansui SE-9` Compu-Equalizer.
/// Audio playback remains strictly `SOURCE DIRECT (DRY)` during all visual fader edits.
#[derive(Clone, Copy, Debug)]
pub struct SansuiSe9State {
    pub current_l_db: [f32; SE9_NUM_BANDS],
    pub current_r_db: [f32; SE9_NUM_BANDS],
    pub target_l_db: [f32; SE9_NUM_BANDS],
    pub target_r_db: [f32; SE9_NUM_BANDS],
    pub active_memory: Option<u8>,
    pub is_flat_mode: bool,
    pub channel_mode: Se9ChannelDisplayMode,
    pub eq_on: bool,
    pub monitor_source: Se9MonitorSource,
    pub output_level_norm: f32,
    pub pink_noise_norm: f32,
    pub last_tune_curve_choice: usize,
}

impl Default for SansuiSe9State {
    fn default() -> Self {
        // Initialize BOTH current and target to MEMORY 1 so cold load in Gate C
        // starts completely settled with ZERO idle servo drift between baseline and silence.
        let m1 = SE9_MEMORY_CURVES_DB[0];
        Self {
            current_l_db: m1,
            current_r_db: m1,
            target_l_db: m1,
            target_r_db: m1,
            active_memory: Some(0),
            is_flat_mode: false,
            channel_mode: Se9ChannelDisplayMode::StereoLR,
            eq_on: true,
            monitor_source: Se9MonitorSource::Source,
            output_level_norm: 0.75,
            pink_noise_norm: 0.35,
            last_tune_curve_choice: 2,
        }
    }
}

impl SansuiSe9State {
    /// Selects `MEMORY 1..4` (`slot 0..=3`) and sets servo targets so `step_servo` glides them.
    pub fn select_memory(&mut self, slot: u8) -> u8 {
        let s = slot.min(3);
        let curve = SE9_MEMORY_CURVES_DB[s as usize];
        self.active_memory = Some(s);
        self.is_flat_mode = false;
        self.target_l_db = curve;
        self.target_r_db = curve;
        s
    }

    /// Commands all 16 motorized faders to glide smoothly to `0.0 dB`.
    pub fn trigger_flat(&mut self) {
        self.active_memory = None;
        self.is_flat_mode = true;
        self.target_l_db = [0.0; SE9_NUM_BANDS];
        self.target_r_db = [0.0; SE9_NUM_BANDS];
    }

    /// Directly sets a single fader (`0..8` Left, `8..16` Right) from pointer drag,
    /// immediately tracking the user's hand without servo lag.
    pub fn set_fader_manual_db(&mut self, fader_idx: usize, db: f32) {
        let v = db.clamp(-12.0, 12.0);
        if fader_idx < SE9_NUM_BANDS {
            self.current_l_db[fader_idx] = v;
            self.target_l_db[fader_idx] = v;
        } else if fader_idx < SE9_NUM_FADERS {
            let r = fader_idx - SE9_NUM_BANDS;
            self.current_r_db[r] = v;
            self.target_r_db[r] = v;
        } else {
            return;
        }
        self.active_memory = None;
        self.is_flat_mode = self
            .target_l_db
            .iter()
            .chain(self.target_r_db.iter())
            .all(|&x| x.abs() < 1.0e-4);
    }

    pub fn toggle_display_left(&mut self) -> Se9ChannelDisplayMode {
        self.channel_mode = match self.channel_mode {
            Se9ChannelDisplayMode::Left => Se9ChannelDisplayMode::StereoLR,
            _ => Se9ChannelDisplayMode::Left,
        };
        self.channel_mode
    }

    pub fn toggle_display_right(&mut self) -> Se9ChannelDisplayMode {
        self.channel_mode = match self.channel_mode {
            Se9ChannelDisplayMode::Right => Se9ChannelDisplayMode::StereoLR,
            _ => Se9ChannelDisplayMode::Right,
        };
        self.channel_mode
    }

    /// Advances all 16 motorized DC servo slide potentiometers toward their target dB values.
    /// Snaps cleanly to exact `target` once `|target - current| < 1e-4` so resting frames have
    /// zero idle motion. Returns `true` if any slider is still moving after this step.
    pub fn step_servo(&mut self, dt_sec: f32) -> bool {
        let dt = dt_sec.clamp(0.0, 0.10);
        let mut any_moving = false;
        let mut advance = |cur: &mut f32, tgt: f32| {
            let diff = tgt - *cur;
            if diff.abs() < 1.0e-4 {
                *cur = tgt;
                return;
            }
            // Realistic brisk DC motor slew (38 dB/s max cruise -> full -12..+12 travel ~0.65s),
            // transitioning smoothly into damped exponential settle inside +/-3 dB.
            let max_step = if diff.abs() > 3.0 {
                38.0 * dt
            } else {
                let exp_step = (diff * (1.0 - (-14.0 * dt).exp())).abs();
                exp_step.max(3.2 * dt).min(38.0 * dt)
            };
            let step = diff.signum() * max_step.min(diff.abs());
            *cur += step;
            if (tgt - *cur).abs() < 1.0e-4 {
                *cur = tgt;
            } else {
                any_moving = true;
            }
        };
        for i in 0..SE9_NUM_BANDS {
            advance(&mut self.current_l_db[i], self.target_l_db[i]);
            advance(&mut self.current_r_db[i], self.target_r_db[i]);
        }
        any_moving
    }

    pub fn active_memory_i32(&self) -> i32 {
        if self.is_flat_mode {
            4 // FLAT slot indicator
        } else if let Some(m) = self.active_memory {
            m as i32
        } else {
            -1
        }
    }

    /// Maps `Tune ▾` `Compu Target` (`SE9_CURVE_OPTS`: `0=Flat`, `1=Room-Comp`, `2=Loudness`, `3=JDM`)
    /// to smooth motorized servo glide across all 16 faders. No-op when unchanged so Gate C cold load
    /// stays completely settled with zero idle servo motion.
    pub fn apply_tune_curve_choice(&mut self, choice: usize) {
        let idx = choice.min(3);
        if idx == self.last_tune_curve_choice {
            return;
        }
        self.last_tune_curve_choice = idx;
        match idx {
            0 => self.trigger_flat(),
            1 => {
                self.select_memory(1);
            }
            2 => {
                self.select_memory(0);
            }
            _ => {
                self.select_memory(3);
            }
        }
    }
}

/// Complete pixel-snapped `950 : 327` (`430 x 148 mm`) orthographic layout for `sansui-se9-servo`.
#[derive(Clone, Copy, Debug)]
pub struct SansuiSe9Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub end_bevel_w: f32,
    pub header_rule_y: f32,
    pub util_seam_x: f32,
    pub console_knob_sep_x: f32,
    pub left_bay_rect: [f32; 4],
    pub right_bay_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub console_rect: [f32; 4],
    pub sansui_emblem_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    /// `[cx, cy, outer_r, 0.0]` for the 1/4-inch chrome `MIC` calibration jack.
    pub mic_jack: [f32; 4],
    pub fader_x_centers: [f32; SE9_NUM_FADERS],
    pub fader_y_top: f32,
    pub fader_y_bot: f32,
    pub fader_cap_w: f32,
    pub fader_cap_h: f32,
    /// `[cx, cy, radius, 0.0]` for `0`=`OUTPUT LEVEL`, `1`=`PINK NOISE LEVEL`.
    pub knobs: [[f32; 4]; 2],
    /// `0`: `POWER`
    /// `1..=4`: `MEMORY 1..4`
    /// `5`: `FLAT`
    /// `6`: `DISPLAY L`
    /// `7`: `DISPLAY R`
    /// `8`: `EQ ON`
    /// `9`: `DEFEAT`
    /// `10`: `SOURCE`
    /// `11`: `TAPE 1`
    /// `12`: `TAPE 2`
    pub buttons: [[f32; 4]; 13],
}

impl SansuiSe9Layout {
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
                header_rule_y: 0.0,
                util_seam_x: 0.0,
                console_knob_sep_x: 0.0,
                left_bay_rect: [0.0; 4],
                right_bay_rect: [0.0; 4],
                vfd_rect: [0.0, 0.0, w, h],
                console_rect: [0.0; 4],
                sansui_emblem_rect: [0.0; 4],
                model_decal_rect: [0.0; 4],
                mic_jack: [0.0; 4],
                fader_x_centers: [0.0; SE9_NUM_FADERS],
                fader_y_top: 0.0,
                fader_y_bot: 0.0,
                fader_cap_w: 0.0,
                fader_cap_h: 0.0,
                knobs: [[0.0; 4]; 2],
                buttons: [[0.0; 4]; 13],
            };
        }

        let max_w = (w * 0.90).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.472).min(avail_h - 28.0).max(110.0);
        let scale = (max_w / SE9_DECK_REF_W).min(max_h / SE9_DECK_REF_H);
        let deck_w = (SE9_DECK_REF_W * scale).round();
        let deck_h = (SE9_DECK_REF_H * scale).round();
        let deck_x = ((w - deck_w) * 0.5).round();
        let deck_y = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 14.0);

        let rx = deck_x;
        let ry = deck_y;
        let rw = deck_w;
        let rh = deck_h;
        let s = rw / SE9_DECK_REF_W;
        let end_bevel_w = (4.5 * s).round().max(2.0);

        let header_rule_y = (ry + 52.0 * s).round();
        let util_seam_x = (rx + 76.0 * s).round();

        // Upper-left Nano-Banana brand decals (native aspect ratio locked, integer-snapped origin/height)
        let emb_h = (32.0 * s).round().max(10.0);
        let emb_w = emb_h * SANSUI_EMBLEM_AR;
        let emb_x = (rx + 20.0 * s).round();
        let emb_y = (ry + 10.0 * s).round();

        let mod_h = (22.0 * s).round().max(8.0);
        let mod_w = mod_h * SANSUI_SE9_SILK_AR;
        let mod_x = (emb_x + emb_w + 15.0 * s).round();
        let mod_y = (ry + 15.0 * s).round();

        // Left & right motorized equalizer escutcheon bays
        let left_bay_rect = [
            (rx + 86.0 * s).round(),
            (ry + 60.0 * s).round(),
            (216.0 * s).round(),
            (222.0 * s).round(),
        ];
        let right_bay_rect = [
            (rx + 718.0 * s).round(),
            (ry + 60.0 * s).round(),
            (216.0 * s).round(),
            (222.0 * s).round(),
        ];

        // 16 vertical motorized fader centers (8 Left + 8 Right)
        let mut fader_x_centers = [0.0_f32; SE9_NUM_FADERS];
        for i in 0..SE9_NUM_BANDS {
            fader_x_centers[i] = (rx + (108.0 + (i as f32 + 0.5) * 23.5) * s).round();
            fader_x_centers[SE9_NUM_BANDS + i] =
                (rx + (740.0 + (i as f32 + 0.5) * 23.5) * s).round();
        }
        let fader_y_top = (ry + 96.0 * s).round();
        let fader_y_bot = (ry + 244.0 * s).round();
        let fader_cap_w = (17.2 * s).round().max(8.0);
        let fader_cap_h = (21.6 * s).round().max(10.0);

        // Central smoked-glass VFD & computer console directly beneath it
        let vx = (rx + 316.0 * s).round();
        let vy = (ry + 60.0 * s).round();
        let vw = (388.0 * s).round().max(180.0);
        let vh = (142.0 * s).round().max(80.0);
        let vfd_rect = [vx, vy, vw, vh];

        let console_rect = [vx, (ry + 210.0 * s).round(), vw, (100.0 * s).round()];
        let console_knob_sep_x = (rx + 604.0 * s).round();

        // Far-left utility column: 1/4-inch chrome MIC calibration jack
        let mic_jack = [
            (rx + 38.0 * s).round(),
            (ry + 216.0 * s).round(),
            (13.5 * s).round().max(5.0),
            0.0,
        ];

        // 13 tactile flat switches (0 = POWER, 1..=12 = central computer console)
        let mut buttons = [[0.0_f32; 4]; 13];
        buttons[0] = [
            (rx + 14.0 * s).round(),
            (ry + 86.0 * s).round(),
            (rx + 62.0 * s).round(),
            (ry + 108.0 * s).round(),
        ];

        let uy0 = (ry + 231.0 * s).round();
        let uy1 = (ry + 249.0 * s).round();
        let mem_w = (30.0 * s).round().max(12.0);
        let mem_g = (4.0 * s).round().max(2.0);
        let mut mx = (rx + 326.0 * s).round();
        for i in 0..4 {
            buttons[1 + i] = [mx, uy0, mx + mem_w, uy1];
            mx += mem_w + mem_g;
        }
        buttons[5] = [
            (rx + 466.0 * s).round(),
            uy0,
            (rx + 507.0 * s).round(),
            uy1,
        ];
        buttons[6] = [
            (rx + 518.0 * s).round(),
            uy0,
            (rx + 554.0 * s).round(),
            uy1,
        ];
        buttons[7] = [
            (rx + 558.0 * s).round(),
            uy0,
            (rx + 594.0 * s).round(),
            uy1,
        ];

        let ly0 = (ry + 276.0 * s).round();
        let ly1 = (ry + 294.0 * s).round();
        buttons[8] = [
            (rx + 326.0 * s).round(),
            ly0,
            (rx + 374.0 * s).round(),
            ly1,
        ];
        buttons[9] = [
            (rx + 379.0 * s).round(),
            ly0,
            (rx + 428.0 * s).round(),
            ly1,
        ];
        buttons[10] = [
            (rx + 440.0 * s).round(),
            ly0,
            (rx + 488.0 * s).round(),
            ly1,
        ];
        buttons[11] = [
            (rx + 493.0 * s).round(),
            ly0,
            (rx + 541.0 * s).round(),
            ly1,
        ];
        buttons[12] = [
            (rx + 546.0 * s).round(),
            ly0,
            (rx + 594.0 * s).round(),
            ly1,
        ];

        // Twin small knurled rotary trim knobs inside right sub-bay of central console
        let knob_r = (13.0 * s).round().max(6.0);
        let knob_cy = (ry + 258.0 * s).round();
        let knobs = [
            [(rx + 630.0 * s).round(), knob_cy, knob_r, 0.0],
            [(rx + 679.0 * s).round(), knob_cy, knob_r, 0.0],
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
            end_bevel_w,
            header_rule_y,
            util_seam_x,
            console_knob_sep_x,
            left_bay_rect,
            right_bay_rect,
            vfd_rect,
            console_rect,
            sansui_emblem_rect: [emb_x, emb_y, emb_w, emb_h],
            model_decal_rect: [mod_x, mod_y, mod_w, mod_h],
            mic_jack,
            fader_x_centers,
            fader_y_top,
            fader_y_bot,
            fader_cap_w,
            fader_cap_h,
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

    #[inline]
    pub fn fader_y_for_db(&self, db: f32) -> f32 {
        let t = ((12.0 - db.clamp(-12.0, 12.0)) / 24.0).clamp(0.0, 1.0);
        self.fader_y_top + (self.fader_y_bot - self.fader_y_top) * t
    }

    #[inline]
    pub fn fader_db_at_y(&self, py: f32, snap_detent: bool) -> f32 {
        let span = (self.fader_y_bot - self.fader_y_top).max(1.0);
        let t = ((py - self.fader_y_top) / span).clamp(0.0, 1.0);
        let db = 12.0 - 24.0 * t;
        if snap_detent && db.abs() < 0.35 {
            0.0
        } else {
            db.clamp(-12.0, 12.0)
        }
    }

    /// Hit-tests all `16` vertical motorized slide potentiometers (`0..8` Left, `8..16` Right).
    /// When `clamped_fader` is `Some(fi)`, tracks that slider smoothly anywhere vertically.
    pub fn hit_test_fader(
        &self,
        px: f32,
        py: f32,
        clamped_fader: Option<usize>,
    ) -> Option<(usize, f32)> {
        if !self.is_faceplate_2d {
            return None;
        }
        if let Some(fi) = clamped_fader {
            if fi < SE9_NUM_FADERS {
                return Some((fi, self.fader_db_at_y(py, true)));
            }
            return None;
        }
        let y_min = self.fader_y_top - self.fader_cap_h * 0.65;
        let y_max = self.fader_y_bot + self.fader_cap_h * 0.65;
        if py < y_min || py > y_max {
            return None;
        }
        let half_hit_w = (11.2 * self.unit_s).max(self.fader_cap_w * 0.55);
        for fi in 0..SE9_NUM_FADERS {
            if (px - self.fader_x_centers[fi]).abs() <= half_hit_w {
                return Some((fi, self.fader_db_at_y(py, true)));
            }
        }
        None
    }

    pub fn hit_test_knob(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        for (i, k) in self.knobs.iter().enumerate() {
            let dx = px - k[0];
            let dy = py - k[1];
            let hit_r = k[2] + 6.5 * self.unit_s.max(0.7);
            if dx * dx + dy * dy <= hit_r * hit_r {
                return Some(i);
            }
        }
        None
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<(usize, FaceplateButtonCommand)> {
        if !self.is_faceplate_2d {
            return None;
        }
        for (i, b) in self.buttons.iter().enumerate() {
            let y_pad_top = 8.0 * self.unit_s;
            let y_pad_bot = 2.0;
            if px >= b[0] && px <= b[2] && py >= b[1] - y_pad_top && py <= b[3] + y_pad_bot {
                let cmd = match i {
                    0 => FaceplateButtonCommand::Se9PowerStatus,
                    1..=4 => FaceplateButtonCommand::SelectSe9Memory((i - 1) as u8),
                    5 => FaceplateButtonCommand::FlatSe9Curve,
                    6 => FaceplateButtonCommand::ToggleSe9DisplayLeft,
                    7 => FaceplateButtonCommand::ToggleSe9DisplayRight,
                    8 => FaceplateButtonCommand::SetSe9EqOn(true),
                    9 => FaceplateButtonCommand::SetSe9EqOn(false),
                    10 => FaceplateButtonCommand::SelectSe9Monitor(0),
                    11 => FaceplateButtonCommand::SelectSe9Monitor(1),
                    12 => FaceplateButtonCommand::SelectSe9Monitor(2),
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
pub struct SansuiSe9Uniform {
    pub canvas_and_mode: [f32; 4],  // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    pub deck_rect: [f32; 4],        // [dx, dy, dw, dh]
    pub fascia_rect: [f32; 4],      // [rx, ry, rw, rh]
    pub left_bay_rect: [f32; 4],    // [x, y, w, h]
    pub right_bay_rect: [f32; 4],   // [x, y, w, h]
    pub vfd_rect: [f32; 4],         // [vx, vy, vw, vh]
    pub console_rect: [f32; 4],     // [x, y, w, h]
    pub seams_and_scale: [f32; 4],  // [header_rule_y, util_seam_x, console_knob_sep_x, unit_s]
    pub fader_geom: [f32; 4],       // [y_top, y_bot, cap_w, cap_h]
    pub flags_a: [f32; 4],          // [end_bevel_w, audio_energy, eq_on_01, hovered_fader]
    pub flags_b: [f32; 4],          // [hover_btn, hover_knob, 0.0, 0.0]
    pub emblem_rect: [f32; 4],      // [x, y, w, h]
    pub model_rect: [f32; 4],       // [x, y, w, h]
    pub mic_jack: [f32; 4],         // [cx, cy, r, 0.0]
    pub fader_x_centers: [[f32; 4]; 4],
    pub fader_db: [[f32; 4]; 4],
    pub knobs: [[f32; 4]; 2],       // [cx, cy, r, norm_01]
    pub buttons: [[f32; 4]; 13],
    pub btn_states: [[f32; 4]; 13], // [led_amt, led_r, led_g, led_b]
    pub cavity_radiance: [[f32; 4]; 4],
}

impl Default for SansuiSe9Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

/// Dedicated static GPU compositor for `sansui-se9-servo` (`Sansui SE-9`).
/// Loads ONLY the 2 Sansui decals lazily via `BrandDecalCache`.
pub struct SansuiSe9Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_emblem: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: SansuiSe9State,
    hovered_btn: i32,
    hovered_knob: i32,
    hovered_fader: i32,
    active_drag_knob: Option<(usize, f32)>,
    dragging_fader: Option<usize>,
    last_knob_click: Option<(std::time::Instant, usize)>,
}

impl SansuiSe9Faceplate {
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
            label: Some("sonora_se_9_fp_bgl"),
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
                tex_entry(1), // t_disp (live electric blue-aqua VFD)
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(3), // t_silk (1:1 deck-space control + fader escutcheon silkscreen)
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(5), // t_decal_emblem (sansui_emblem_gold.png)
                tex_entry(6), // t_decal_model  (sansui_se9_model_silk.png)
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
            label: Some("faceplate_sansui_se_9_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_sansui_se_9.wgsl").into(),
            ),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_se_9_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_se_9_fp_pipeline"),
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
            label: Some("sonora_se_9_fp_uniform"),
            size: std::mem::size_of::<SansuiSe9Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_se_9_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);

        // Load ONLY the 2 Sansui SE-9 decals lazily via BrandDecalCache.
        let decal_emblem =
            decal_cache.get_or_load(device, queue, "sansui_emblem_gold.png");
        let decal_model =
            decal_cache.get_or_load(device, queue, "sansui_se9_model_silk.png");

        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_emblem,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_se_9_silk"),
            state: SansuiSe9State::default(),
            hovered_btn: -1,
            hovered_knob: -1,
            hovered_fader: -1,
            active_drag_knob: None,
            dragging_fader: None,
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
        layout: &SansuiSe9Layout,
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

                // 0. Right header heritage caption
                canvas.draw_text(
                    "X-Y MOTORIZED SERVO · 8-OCTAVE ANALYZER",
                    (layout.fascia_rect[0] + layout.fascia_rect[2] - 20.0 * s) - dx,
                    (layout.fascia_rect[1] + 29.0 * s) - dy,
                    6.2 * s,
                    0.55 * s,
                    SilkAlign::Right,
                    Some(280.0 * s),
                );

                // 1. Left utility column: POWER + MIC jack
                let pwr = layout.buttons[0];
                canvas.draw_text(
                    "ON / STAND-BY",
                    (pwr[0] + pwr[2]) * 0.5 - dx,
                    (pwr[1] - 15.0 * s) - dy,
                    5.0 * s,
                    0.18 * s,
                    SilkAlign::Center,
                    Some(66.0 * s),
                );
                canvas.draw_text(
                    "POWER",
                    (pwr[0] + pwr[2]) * 0.5 - dx,
                    (pwr[1] + pwr[3]) * 0.5 - dy,
                    7.2 * s,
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
                    0.40 * s,
                    SilkAlign::Center,
                    None,
                );
                canvas.draw_text(
                    "CALIBRATION",
                    mic_cx,
                    mic_cy + mic_r + 9.0 * s,
                    5.0 * s,
                    0.18 * s,
                    SilkAlign::Center,
                    Some(66.0 * s),
                );

                // 2. Left & Right Motorized Equalizer Escutcheon Bays (headers, +12..-12 dB, 80..10k Hz)
                let bay_specs = [
                    (layout.left_bay_rect, 0usize, "LEFT EQUALIZER"),
                    (layout.right_bay_rect, SE9_NUM_BANDS, "RIGHT EQUALIZER"),
                ];
                for (bay, f_off, title) in bay_specs {
                    canvas.draw_text(
                        title,
                        bay[0] + bay[2] * 0.5 - dx,
                        (bay[1] + 10.0 * s) - dy,
                        6.2 * s,
                        0.70 * s,
                        SilkAlign::Center,
                        Some(bay[2] - 14.0 * s),
                    );
                    let scale_x = (bay[0] + 21.0 * s) - dx;
                    for &(db, lbl) in &[
                        (12.0_f32, "+12"),
                        (6.0, "+6"),
                        (0.0, "0"),
                        (-6.0, "-6"),
                        (-12.0, "-12"),
                    ] {
                        canvas.draw_text(
                            lbl,
                            scale_x,
                            layout.fader_y_for_db(db) - dy,
                            5.6 * s,
                            0.05 * s,
                            SilkAlign::Right,
                            Some(18.0 * s),
                        );
                    }
                    canvas.draw_text(
                        "dB",
                        scale_x,
                        layout.fader_y_for_db(9.0) - dy,
                        4.9 * s,
                        0.05 * s,
                        SilkAlign::Right,
                        Some(16.0 * s),
                    );
                    canvas.draw_text(
                        "Hz",
                        scale_x,
                        (bay[1] + bay[3] - 12.0 * s) - dy,
                        5.0 * s,
                        0.05 * s,
                        SilkAlign::Right,
                        Some(16.0 * s),
                    );
                    for (bi, lbl) in SE9_BAND_LABELS.iter().enumerate() {
                        canvas.draw_text(
                            lbl,
                            layout.fader_x_centers[f_off + bi] - dx,
                            (bay[1] + bay[3] - 12.0 * s) - dy,
                            5.5 * s,
                            0.05 * s,
                            SilkAlign::Center,
                            Some(21.5 * s),
                        );
                    }
                }

                // Architectural lower bay sub-captions
                let sub_y = (layout.fascia_rect[1] + 297.0 * s) - dy;
                canvas.draw_text(
                    "COMPUTERIZED X-Y SERVO MOTORIZED SLIDE CONTROLS",
                    layout.left_bay_rect[0] + layout.left_bay_rect[2] * 0.5 - dx,
                    sub_y,
                    4.8 * s,
                    0.30 * s,
                    SilkAlign::Center,
                    Some(layout.left_bay_rect[2] - 4.0 * s),
                );
                canvas.draw_text(
                    "INDEPENDENT RIGHT-CHANNEL EQUALIZATION BANK",
                    layout.right_bay_rect[0] + layout.right_bay_rect[2] * 0.5 - dx,
                    sub_y,
                    4.8 * s,
                    0.30 * s,
                    SilkAlign::Center,
                    Some(layout.right_bay_rect[2] - 4.0 * s),
                );

                // 3. Central Computer Console Group Headers
                let up_hdr_y = (layout.fascia_rect[1] + 217.5 * s) - dy;
                let lo_hdr_y = (layout.fascia_rect[1] + 262.5 * s) - dy;
                let grp_specs: [(usize, usize, f32, &str); 4] = [
                    (1, 5, up_hdr_y, "COMPUTER MEMORY"),
                    (6, 7, up_hdr_y, "DISPLAY"),
                    (8, 9, lo_hdr_y, "EQUALIZER"),
                    (10, 12, lo_hdr_y, "MONITOR / SOURCE"),
                ];
                for (i0, i1, hy, lbl) in grp_specs {
                    let x0 = layout.buttons[i0][0];
                    let x1 = layout.buttons[i1][2];
                    canvas.draw_text(
                        lbl,
                        (x0 + x1) * 0.5 - dx,
                        hy,
                        5.1 * s,
                        0.42 * s,
                        SilkAlign::Center,
                        Some((x1 - x0 + 6.0 * s).max(28.0)),
                    );
                }

                // 4. Console Button Keycap Legends (1..=12)
                let btn_labels: [(usize, &str, f32); 12] = [
                    (1, "1", 7.6),
                    (2, "2", 7.6),
                    (3, "3", 7.6),
                    (4, "4", 7.6),
                    (5, "FLAT", 6.2),
                    (6, "L", 7.2),
                    (7, "R", 7.2),
                    (8, "EQ ON", 6.0),
                    (9, "DEFEAT", 5.8),
                    (10, "SOURCE", 5.7),
                    (11, "TAPE 1", 5.8),
                    (12, "TAPE 2", 5.8),
                ];
                for (bi, lbl, sz) in btn_labels {
                    let b = layout.buttons[bi];
                    canvas.draw_text(
                        lbl,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 - dy,
                        sz * s,
                        0.22 * s,
                        SilkAlign::Center,
                        Some(((b[2] - b[0]) - 4.0 * s).max(10.0)),
                    );
                }

                // 5. Twin Rotary Trim Knob Sub-Bay Legends
                let k_bay_cx =
                    (layout.console_knob_sep_x + (layout.console_rect[0] + layout.console_rect[2]))
                        * 0.5
                        - dx;
                canvas.draw_text(
                    "LEVEL CONTROL",
                    k_bay_cx,
                    up_hdr_y,
                    5.0 * s,
                    0.35 * s,
                    SilkAlign::Center,
                    Some(92.0 * s),
                );
                let k0 = layout.knobs[0];
                let k1 = layout.knobs[1];
                canvas.draw_text(
                    "OUTPUT",
                    k0[0] - dx,
                    (k0[1] + k0[2] + 10.5 * s) - dy,
                    5.1 * s,
                    0.22 * s,
                    SilkAlign::Center,
                    Some(44.0 * s),
                );
                canvas.draw_text(
                    "LEVEL",
                    k0[0] - dx,
                    (k0[1] + k0[2] + 17.8 * s) - dy,
                    4.8 * s,
                    0.22 * s,
                    SilkAlign::Center,
                    Some(44.0 * s),
                );
                canvas.draw_text(
                    "PINK NOISE",
                    k1[0] - dx,
                    (k1[1] + k1[2] + 10.5 * s) - dy,
                    4.8 * s,
                    0.16 * s,
                    SilkAlign::Center,
                    Some(46.0 * s),
                );
                canvas.draw_text(
                    "LEVEL",
                    k1[0] - dx,
                    (k1[1] + k1[2] + 17.8 * s) - dy,
                    4.8 * s,
                    0.22 * s,
                    SilkAlign::Center,
                    Some(46.0 * s),
                );
            },
        )
    }

    pub fn build_uniform(
        &self,
        layout: &SansuiSe9Layout,
        state: &SansuiSe9State,
        audio_energy: f32,
        hovered_btn: i32,
        hovered_knob: i32,
        hovered_fader: i32,
        cavity_radiance: CavityRadiance4,
    ) -> SansuiSe9Uniform {
        let power_red = [1.000, 0.210, 0.145];
        let amber = [1.000, 0.706, 0.235];    // #FFB43C
        let emerald = [0.240, 0.960, 0.560];
        let ice_aqua = [0.173, 0.902, 1.000]; // #2CE6FF

        let mut btn_states = [[0.0_f32; 4]; 13];
        btn_states[0] = [1.0, power_red[0], power_red[1], power_red[2]];
        for i in 0..4 {
            let on = !state.is_flat_mode && state.active_memory == Some(i as u8);
            btn_states[1 + i] = [if on { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        }
        btn_states[5] = [
            if state.is_flat_mode { 1.0 } else { 0.0 },
            emerald[0],
            emerald[1],
            emerald[2],
        ];
        btn_states[6] = [
            if state.channel_mode != Se9ChannelDisplayMode::Right { 1.0 } else { 0.0 },
            ice_aqua[0],
            ice_aqua[1],
            ice_aqua[2],
        ];
        btn_states[7] = [
            if state.channel_mode != Se9ChannelDisplayMode::Left { 1.0 } else { 0.0 },
            ice_aqua[0],
            ice_aqua[1],
            ice_aqua[2],
        ];
        btn_states[8] = [
            if state.eq_on { 1.0 } else { 0.0 },
            emerald[0],
            emerald[1],
            emerald[2],
        ];
        btn_states[9] = [
            if !state.eq_on { 1.0 } else { 0.0 },
            power_red[0],
            power_red[1],
            power_red[2],
        ];
        for i in 0..3 {
            let on = state.monitor_source.as_u8() == i as u8;
            btn_states[10 + i] = [if on { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        }

        let pack16 = |arr: &[f32; SE9_NUM_FADERS]| -> [[f32; 4]; 4] {
            [
                [arr[0], arr[1], arr[2], arr[3]],
                [arr[4], arr[5], arr[6], arr[7]],
                [arr[8], arr[9], arr[10], arr[11]],
                [arr[12], arr[13], arr[14], arr[15]],
            ]
        };
        let fader_db_arr = [
            state.current_l_db[0], state.current_l_db[1], state.current_l_db[2], state.current_l_db[3],
            state.current_l_db[4], state.current_l_db[5], state.current_l_db[6], state.current_l_db[7],
            state.current_r_db[0], state.current_r_db[1], state.current_r_db[2], state.current_r_db[3],
            state.current_r_db[4], state.current_r_db[5], state.current_r_db[6], state.current_r_db[7],
        ];

        let mut knobs = layout.knobs;
        knobs[0][3] = state.output_level_norm.clamp(0.0, 1.0);
        knobs[1][3] = state.pink_noise_norm.clamp(0.0, 1.0);

        SansuiSe9Uniform {
            canvas_and_mode: [
                layout.vp_w,
                layout.vp_h,
                layout.top_inset_px,
                if layout.is_faceplate_2d { 1.0 } else { 0.0 },
            ],
            deck_rect: layout.deck_rect,
            fascia_rect: layout.fascia_rect,
            left_bay_rect: layout.left_bay_rect,
            right_bay_rect: layout.right_bay_rect,
            vfd_rect: layout.vfd_rect,
            console_rect: layout.console_rect,
            seams_and_scale: [
                layout.header_rule_y,
                layout.util_seam_x,
                layout.console_knob_sep_x,
                layout.unit_s,
            ],
            fader_geom: [
                layout.fader_y_top,
                layout.fader_y_bot,
                layout.fader_cap_w,
                layout.fader_cap_h,
            ],
            flags_a: [
                layout.end_bevel_w,
                audio_energy.clamp(0.0, 1.0),
                if state.eq_on { 1.0 } else { 0.0 },
                hovered_fader as f32,
            ],
            flags_b: [hovered_btn as f32, hovered_knob as f32, 0.0, 0.0],
            emblem_rect: layout.sansui_emblem_rect,
            model_rect: layout.model_decal_rect,
            mic_jack: layout.mic_jack,
            fader_x_centers: pack16(&layout.fader_x_centers),
            fader_db: pack16(&fader_db_arr),
            knobs,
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
        uniform: &SansuiSe9Uniform,
    ) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(uniform));
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_se_9_fp_bg"),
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
                    resource: wgpu::BindingResource::TextureView(&self.decal_emblem.view),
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
        let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_se_9_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: hdr_target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color {
                        r: 0.0020,
                        g: 0.0024,
                        b: 0.0030,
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

impl BespokeFaceplate for SansuiSe9Faceplate {
    fn preset_id(&self) -> &'static str {
        "sansui-se9-servo"
    }

    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SansuiSe9Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }

    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SansuiSe9Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D)
            .vfd_rect
    }

    fn display_target_size(
        &self,
        vp_w: u32,
        vp_h: u32,
        top_inset_px: f32,
        mode: PresentationMode,
    ) -> (u32, u32) {
        SansuiSe9Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }

    fn silk_dimensions(&self) -> (u32, u32) {
        self.silkscreen.dimensions()
    }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let _ = self.state.step_servo(ctx.dt_sec);
        let is_bare_vp = ctx.mode == PresentationMode::BareSpectrum;
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_se_9_panel(
                self.state.current_l_db,
                self.state.current_r_db,
                self.state.active_memory_i32(),
                self.state.channel_mode.as_u8(),
                self.state.eq_on,
                is_bare_vp,
            );
        }
        let layout = SansuiSe9Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &layout)
    }

    fn release_residency(&mut self, device: &wgpu::Device) -> i64 {
        self.release_silkscreen(device)
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let ("se9_curve_mode", PresetParamValue::Choice(idx)) = (id, val) {
                self.state.apply_tune_curve_choice(idx);
            }
        }
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "select_memory" => {
                let slot = value.round().clamp(0.0, 3.0) as u8;
                self.state.select_memory(slot);
                for _ in 0..90 {
                    if !self.state.step_servo(1.0 / 60.0) {
                        break;
                    }
                }
            }
            "flat" => {
                if value >= 0.5 {
                    self.state.trigger_flat();
                    for _ in 0..90 {
                        if !self.state.step_servo(1.0 / 60.0) {
                            break;
                        }
                    }
                }
            }
            "channel_mode" => {
                self.state.channel_mode =
                    Se9ChannelDisplayMode::from_u8(value.round().clamp(0.0, 2.0) as u8);
            }
            "eq_on" => self.state.eq_on = value >= 0.5,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let layout = SansuiSe9Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let knob = layout.hit_test_knob(x_px, y_px);
        let btn = layout.hit_test_button(x_px, y_px).map(|(i, _)| i);
        let fader = if knob.is_none() && btn.is_none() {
            layout.hit_test_fader(x_px, y_px, None).map(|(fi, _)| fi)
        } else {
            None
        };
        self.hovered_knob = knob.map(|i| i as i32).unwrap_or(-1);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_fader = fader.map(|i| i as i32).unwrap_or(-1);
        knob.is_some() || btn.is_some() || fader.is_some()
    }

    fn clear_hover(&mut self) {
        self.hovered_knob = -1;
        self.hovered_btn = -1;
        self.hovered_fader = -1;
    }

    fn is_dragging(&self) -> bool {
        self.active_drag_knob.is_some() || self.dragging_fader.is_some()
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let layout = SansuiSe9Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(k_idx) = layout.hit_test_knob(x_px, y_px) {
            let is_double = track_knob_click(&mut self.last_knob_click, k_idx);
            if is_double {
                if k_idx == 0 {
                    self.state.output_level_norm = 0.75;
                } else if k_idx == 1 {
                    self.state.pink_noise_norm = 0.35;
                }
                return FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![FaceplateHostEffect::SaveConfig],
                };
            }
            let cur_v = if k_idx == 0 {
                self.state.output_level_norm
            } else {
                self.state.pink_noise_norm
            };
            self.active_drag_knob = Some((k_idx, cur_v));
            return FaceplateInputOutcome::consumed();
        }

        if let Some((_, cmd)) = layout.hit_test_button(x_px, y_px) {
            let msg = match cmd {
                FaceplateButtonCommand::Se9PowerStatus => "SE-9 POWER ON".to_string(),
                FaceplateButtonCommand::SelectSe9Memory(slot) => {
                    let m = self.state.select_memory(slot);
                    format!("MEMORY {} (SERVO GLIDE)", m + 1)
                }
                FaceplateButtonCommand::FlatSe9Curve => {
                    self.state.trigger_flat();
                    "FLAT 0 dB (SERVO GLIDE)".to_string()
                }
                FaceplateButtonCommand::ToggleSe9DisplayLeft => {
                    let mode = self.state.toggle_display_left();
                    format!("DISPLAY: {}", mode.label())
                }
                FaceplateButtonCommand::ToggleSe9DisplayRight => {
                    let mode = self.state.toggle_display_right();
                    format!("DISPLAY: {}", mode.label())
                }
                FaceplateButtonCommand::SetSe9EqOn(on) => {
                    self.state.eq_on = on;
                    if on { "EQUALIZER ON" } else { "EQUALIZER DEFEAT" }.to_string()
                }
                FaceplateButtonCommand::SelectSe9Monitor(src) => {
                    let mon = Se9MonitorSource::from_u8(src);
                    self.state.monitor_source = mon;
                    format!("MONITOR: {}", mon.label())
                }
                _ => return FaceplateInputOutcome::default(),
            };
            return FaceplateInputOutcome::with_flash(msg, 0.9);
        }

        if let Some((f_idx, db)) = layout.hit_test_fader(x_px, y_px, None) {
            self.dragging_fader = Some(f_idx);
            self.state.set_fader_manual_db(f_idx, db);
            let ch_lbl = if f_idx < 8 { "L" } else { "R" };
            let b_lbl = SE9_BAND_LABELS.get(f_idx % 8).copied().unwrap_or("1k");
            return FaceplateInputOutcome::with_flash(
                format!("SE-9 {ch_lbl} {b_lbl}Hz {db:+.1}dB"),
                0.8,
            );
        }

        FaceplateInputOutcome::default()
    }

    fn on_pointer_drag(
        &mut self,
        x_px: f32,
        y_px: f32,
        dx: f32,
        dy: f32,
        ctx: &FaceplateHitCtx,
    ) -> FaceplateInputOutcome {
        if let Some((k_idx, raw_val)) = self.active_drag_knob {
            let next_v = (raw_val - dy * 0.006 + dx * 0.002).clamp(0.0, 1.0);
            self.active_drag_knob = Some((k_idx, next_v));
            if k_idx == 0 {
                self.state.output_level_norm = next_v;
            } else if k_idx == 1 {
                self.state.pink_noise_norm = next_v;
            }
            return FaceplateInputOutcome::consumed();
        }

        if let Some(fi) = self.dragging_fader {
            let layout = SansuiSe9Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
            if let Some((f_idx, db)) = layout.hit_test_fader(x_px, y_px, Some(fi)) {
                self.state.set_fader_manual_db(f_idx, db);
                let ch_lbl = if f_idx < 8 { "L" } else { "R" };
                let b_lbl = SE9_BAND_LABELS.get(f_idx % 8).copied().unwrap_or("1k");
                return FaceplateInputOutcome::with_flash(
                    format!("SE-9 {ch_lbl} {b_lbl}Hz {db:+.1}dB"),
                    0.65,
                );
            }
            return FaceplateInputOutcome::consumed();
        }

        FaceplateInputOutcome::default()
    }

    fn on_pointer_up(&mut self) {
        self.active_drag_knob = None;
        self.dragging_fader = None;
    }

    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        ctx: &FaceplateDrawCtx<'_>,
    ) {
        let layout = SansuiSe9Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let u = self.build_uniform(
            &layout,
            &self.state,
            ctx.audio_energy,
            self.hovered_btn,
            self.hovered_knob,
            self.hovered_fader,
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
    fn se9_16_fader_hit_test_and_manual_drag_are_exact_and_isolated() {
        let layout = SansuiSe9Layout::compute(5120, 1440, 66.0, PresentationMode::FrontFaceplate2D);
        let mut state = SansuiSe9State::default();

        for fi in 0..SE9_NUM_FADERS {
            let cx = layout.fader_x_centers[fi];
            // Top (+12 dB)
            let hit_hi = layout.hit_test_fader(cx, layout.fader_y_top, None);
            assert_eq!(hit_hi.map(|x| x.0), Some(fi), "fader {fi} top hit");
            assert!((hit_hi.unwrap().1 - 12.0).abs() < 0.05);

            // Center (0 dB magnetic detent)
            let y_mid = 0.5 * (layout.fader_y_top + layout.fader_y_bot);
            let hit_mid = layout.hit_test_fader(cx, y_mid, None).expect("center hit");
            assert_eq!(hit_mid.0, fi);
            assert_eq!(hit_mid.1, 0.0, "center detent must snap to exact 0.0 dB");

            // Bottom (-12 dB)
            let hit_lo = layout.hit_test_fader(cx, layout.fader_y_bot, None).expect("bot hit");
            assert_eq!(hit_lo.0, fi);
            assert!((hit_lo.1 + 12.0).abs() < 0.05);

            // Clamped drag far outside vertical & horizontal bounds tracks active fader cleanly
            let clamped = layout
                .hit_test_fader(cx + 250.0, layout.fader_y_top - 120.0, Some(fi))
                .expect("clamped drag");
            assert_eq!(clamped, (fi, 12.0));
            let clamped_bot = layout
                .hit_test_fader(cx - 250.0, layout.fader_y_bot + 120.0, Some(fi))
                .expect("clamped drag bot");
            assert_eq!(clamped_bot, (fi, -12.0));
        }

        // Manual drag updates ONLY the targeted slider and clears active_memory
        let prev_r0 = state.current_r_db[0];
        let prev_l1 = state.current_l_db[1];
        state.set_fader_manual_db(0, -7.5);
        assert_eq!(state.current_l_db[0], -7.5);
        assert_eq!(state.target_l_db[0], -7.5);
        assert_eq!(state.current_l_db[1], prev_l1);
        assert_eq!(state.current_r_db[0], prev_r0);
        assert_eq!(state.active_memory, None);
        assert!(!state.is_flat_mode);

        // Bare mode disables fader hit-testing
        let bare = SansuiSe9Layout::compute(5120, 1440, 0.0, PresentationMode::BareSpectrum);
        assert_eq!(bare.hit_test_fader(500.0, 500.0, None), None);
    }

    #[test]
    fn se9_memory_presets_and_flat_servo_glide_converge_to_exact_target() {
        let mut state = SansuiSe9State::default();
        // Cold default starts settled on MEMORY 1 (zero drift during Gate C)
        assert_eq!(state.active_memory, Some(0));
        assert_eq!(state.current_l_db, state.target_l_db);
        assert_eq!(state.current_r_db, state.target_r_db);
        assert!(!state.step_servo(1.0 / 60.0));

        // Verify MEMORY 2, 3, 4 and FLAT glide smoothly then snap to exact target
        for slot in [1u8, 2, 3, 0] {
            state.select_memory(slot);
            assert_eq!(state.active_memory, Some(slot));
            let expected = SE9_MEMORY_CURVES_DB[slot as usize];
            assert_eq!(state.target_l_db, expected);
            assert_eq!(state.target_r_db, expected);
            assert_ne!(state.current_l_db, expected, "must not teleport before servo step");

            let moving_first = state.step_servo(1.0 / 60.0);
            assert!(moving_first, "MEMORY {} should still be gliding after 1 frame", slot + 1);
            assert!(
                (state.current_l_db[0] - expected[0]).abs() > 0.01,
                "servo should glide incrementally, not snap on frame 1"
            );

            for _ in 0..60 {
                state.step_servo(1.0 / 60.0);
            }
            assert_eq!(state.current_l_db, expected);
            assert_eq!(state.current_r_db, expected);
            assert!(!state.step_servo(1.0 / 60.0), "settled servo must report zero motion");
        }

        // FLAT converges cleanly to exact 0.0 dB across all 16 faders
        state.select_memory(3);
        for _ in 0..60 {
            state.step_servo(1.0 / 60.0);
        }
        state.trigger_flat();
        assert!(state.is_flat_mode);
        assert_eq!(state.active_memory, None);
        assert!(state.step_servo(1.0 / 60.0));
        for _ in 0..60 {
            state.step_servo(1.0 / 60.0);
        }
        assert_eq!(state.current_l_db, [0.0; SE9_NUM_BANDS]);
        assert_eq!(state.current_r_db, [0.0; SE9_NUM_BANDS]);
        assert!(!state.step_servo(1.0 / 60.0));
    }

    #[test]
    fn se9_tune_curve_choice_is_noop_initially_and_glides_on_change() {
        let mut state = SansuiSe9State::default();
        assert_eq!(state.last_tune_curve_choice, 2);
        // No-op on initial choice 2 (Loudness) preserves Gate C settled state even after manual tweak
        state.set_fader_manual_db(0, -3.0);
        state.apply_tune_curve_choice(2);
        assert_eq!(state.current_l_db[0], -3.0);
        assert_eq!(state.target_l_db[0], -3.0);
        assert!(!state.step_servo(1.0 / 60.0));

        // 0 = Flat triggers motorized servo glide to 0.0 dB
        state.apply_tune_curve_choice(0);
        assert_eq!(state.last_tune_curve_choice, 0);
        assert!(state.is_flat_mode);
        assert!(state.step_servo(1.0 / 60.0));
        for _ in 0..60 {
            state.step_servo(1.0 / 60.0);
        }
        assert_eq!(state.current_l_db, [0.0; SE9_NUM_BANDS]);
        assert_eq!(state.current_r_db, [0.0; SE9_NUM_BANDS]);

        // 1 = Room-Comp -> MEMORY 2, 3 = JDM -> MEMORY 4, 2 = Loudness -> MEMORY 1
        for (choice, mem_slot) in [(1usize, 1u8), (3, 3), (2, 0)] {
            state.apply_tune_curve_choice(choice);
            assert_eq!(state.active_memory, Some(mem_slot));
            assert!(!state.is_flat_mode);
            let exp = SE9_MEMORY_CURVES_DB[mem_slot as usize];
            assert_eq!(state.target_l_db, exp);
            assert!(state.step_servo(1.0 / 60.0));
            for _ in 0..60 {
                state.step_servo(1.0 / 60.0);
            }
            assert_eq!(state.current_l_db, exp);
            assert_eq!(state.current_r_db, exp);
            assert!(!state.step_servo(1.0 / 60.0));
        }
    }

    #[test]
    fn se9_layout_respects_decals_zero_overlap_and_all_controls() {
        for &(w, h, inset) in &[(1920u32, 1080u32, 56.0_f32), (5120, 1440, 66.0)] {
            let l = SansuiSe9Layout::compute(w, h, inset, PresentationMode::FrontFaceplate2D);
            assert!(l.deck_rect[1] >= inset);

            // Native AR preserved on both Sansui decals
            assert!(
                (l.sansui_emblem_rect[2] / l.sansui_emblem_rect[3] - SANSUI_EMBLEM_AR).abs()
                    < 1.0e-4
            );
            assert!(
                (l.model_decal_rect[2] / l.model_decal_rect[3] - SANSUI_SE9_SILK_AR).abs() < 1.0e-4
            );

            let emb_box = [
                l.sansui_emblem_rect[0],
                l.sansui_emblem_rect[1],
                l.sansui_emblem_rect[0] + l.sansui_emblem_rect[2],
                l.sansui_emblem_rect[1] + l.sansui_emblem_rect[3],
            ];
            let mod_box = [
                l.model_decal_rect[0],
                l.model_decal_rect[1],
                l.model_decal_rect[0] + l.model_decal_rect[2],
                l.model_decal_rect[1] + l.model_decal_rect[3],
            ];
            assert!(!rects_overlap(emb_box, mod_box), "decals overlap at {w}x{h}");

            // Zero button overlap + every button hit-tests to itself
            for i in 0..l.buttons.len() {
                for j in (i + 1)..l.buttons.len() {
                    assert!(
                        !rects_overlap(l.buttons[i], l.buttons[j]),
                        "buttons {i} & {j} overlap at {w}x{h}"
                    );
                }
                let cx = 0.5 * (l.buttons[i][0] + l.buttons[i][2]);
                let cy = 0.5 * (l.buttons[i][1] + l.buttons[i][3]);
                assert_eq!(l.hit_test_button(cx, cy).map(|x| x.0), Some(i));
            }

            // Both rotary trim knobs hit-test cleanly and don't overlap each other or buttons
            for ki in 0..2 {
                let k = l.knobs[ki];
                assert_eq!(l.hit_test_knob(k[0], k[1]), Some(ki));
            }
            let k_dist = (l.knobs[1][0] - l.knobs[0][0]).abs();
            assert!(k_dist > l.knobs[0][2] + l.knobs[1][2] + 6.0);
        }
    }
}
