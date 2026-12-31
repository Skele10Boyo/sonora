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

/// Exact EIA 19-inch 3U studio rack proportions (`482.6 mm x 133.35 mm ~ 3.62 : 1`).
pub const DN60_DECK_REF_W: f32 = 964.0;
pub const DN60_DECK_REF_H: f32 = 266.0;

// Native pixel aspect ratios of the 2 Nano-Banana decals loaded by Klark Teknik DN60.
pub const KLARK_NAMEPLATE_AR: f32 = 788.0 / 240.0;
pub const KLARK_MODEL_PLATE_AR: f32 = 1101.0 / 185.0;

pub const DN60_NUM_ISO_BANDS: usize = 30;
pub const DN60_TOTAL_COLS: usize = 31; // 30 ISO 1/3-octave + 31st OVERALL (O/L)
pub const DN60_NUM_ROWS: usize = 16;

/// Official 30 Klark Teknik DN60 ISO 1/3-octave center frequencies (Hz).
pub const DN60_ISO_FREQS_HZ: [f32; DN60_NUM_ISO_BANDS] = [
    25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0, 160.0, 200.0, 250.0, 315.0, 400.0, 500.0,
    630.0, 800.0, 1000.0, 1250.0, 1600.0, 2000.0, 2500.0, 3150.0, 4000.0, 5000.0, 6300.0, 8000.0,
    10000.0, 12500.0, 16000.0, 20000.0,
];

/// Crisp ISO 1/3-octave bottom graticule labels (staggered two-tier layout prevents collisions).
pub const DN60_ISO_LABELS: [&str; DN60_NUM_ISO_BANDS] = [
    "25", "31.5", "40", "50", "63", "80", "100", "125", "160", "200", "250", "315", "400", "500",
    "630", "800", "1k", "1.25k", "1.6k", "2k", "2.5k", "3.15k", "4k", "5k", "6.3k", "8k", "10k",
    "12.5k", "16k", "20k",
];

/// 3 seeded studio acoustic reference curves (`MEM 1..3`) normalized `[0..1]`, hidden on cold boot
/// (`active_memory == None`) until explicitly recalled or overlaid by the engineer.
pub const DN60_DEFAULT_MEMORIES_NORM: [[f32; DN60_TOTAL_COLS]; 3] = [
    // MEM 1: Studio Flat Reference Curve (-0.5..+0.5 dB room line around mid-scale)
    [
        0.54, 0.56, 0.58, 0.58, 0.59, 0.59, 0.60, 0.60, 0.60, 0.60, 0.60, 0.60, 0.60, 0.60, 0.60,
        0.60, 0.60, 0.60, 0.60, 0.59, 0.59, 0.58, 0.58, 0.56, 0.55, 0.53, 0.50, 0.47, 0.44, 0.40,
        0.70,
    ],
    // MEM 2: X-Curve Cinema Calibration (gentle LF rise, -3 dB/oct roll-off above 2 kHz)
    [
        0.62, 0.65, 0.66, 0.66, 0.64, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62,
        0.62, 0.62, 0.62, 0.61, 0.60, 0.56, 0.52, 0.48, 0.44, 0.40, 0.36, 0.33, 0.30, 0.27, 0.25,
        0.72,
    ],
    // MEM 3: Nearfield Room Tilt (+2 dB sub-bass, slight 250 Hz desk dip, silky air)
    [
        0.68, 0.72, 0.70, 0.68, 0.64, 0.62, 0.56, 0.50, 0.54, 0.58, 0.52, 0.56, 0.60, 0.62, 0.62,
        0.62, 0.60, 0.58, 0.56, 0.54, 0.56, 0.58, 0.57, 0.54, 0.50, 0.46, 0.42, 0.38, 0.34, 0.30,
        0.74,
    ],
];

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Dn60InputMode {
    #[default]
    Line = 0,
    Mic = 1,
}

impl Dn60InputMode {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::Line => "LINE",
            Self::Mic => "MIC",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Dn60ResponseMode {
    Fast1 = 0,
    #[default]
    Med2 = 1,
    Slow3 = 2,
}

impl Dn60ResponseMode {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn from_u8(v: u8) -> Self {
        match v {
            0 => Self::Fast1,
            2 => Self::Slow3,
            _ => Self::Med2,
        }
    }

    pub const fn next(self) -> Self {
        match self {
            Self::Fast1 => Self::Med2,
            Self::Med2 => Self::Slow3,
            Self::Slow3 => Self::Fast1,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::Fast1 => "1 FAST",
            Self::Med2 => "2 MED",
            Self::Slow3 => "3 SLOW",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Dn60DetectorMode {
    #[default]
    Avg = 0,
    Peak = 1,
}

impl Dn60DetectorMode {
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::Avg => "AVG",
            Self::Peak => "PEAK",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dn60MemoryOutcome {
    Stored(u8),
    Recalled(u8),
    Cleared(u8),
}

/// Interactive panel-local state for the bespoke `Klark Teknik DN60` studio RTA.
/// Audio playback stays strictly `SOURCE DIRECT (DRY)` across every control action.
#[derive(Clone, Copy, Debug)]
pub struct KlarkDn60State {
    pub input_mode: Dn60InputMode,
    pub a_weighting: bool,
    pub res_2db: bool,
    pub resp_mode: Dn60ResponseMode,
    pub detector_mode: Dn60DetectorMode,
    pub max_hold_on: bool,
    pub clear_peaks_epoch: u32,
    pub store_armed: bool,
    pub active_memory: Option<u8>,
    pub memories_norm: [[f32; DN60_TOTAL_COLS]; 3],
    /// Normalized `[0..1]` mapping `[-30, -20, -10, 0, +10]` dBu; default `0.75` = `0 dBu`.
    pub ref_level_norm: f32,
    /// `0` = `100%`, `1` = `75%`, `2` = `55%`.
    pub intensity_step: u8,
    pub last_tune_ballistics: usize,
    pub last_tune_scale_div: usize,
    pub last_tune_a_weight: usize,
}

impl Default for KlarkDn60State {
    fn default() -> Self {
        Self {
            input_mode: Dn60InputMode::Line,
            a_weighting: false,
            res_2db: false,
            resp_mode: Dn60ResponseMode::Med2,
            detector_mode: Dn60DetectorMode::Avg,
            max_hold_on: true,
            clear_peaks_epoch: 0,
            store_armed: false,
            active_memory: None,
            memories_norm: DN60_DEFAULT_MEMORIES_NORM,
            ref_level_norm: 0.75,
            intensity_step: 0,
            last_tune_ballistics: 1,
            last_tune_scale_div: 0,
            last_tune_a_weight: 0,
        }
    }
}

impl KlarkDn60State {
    pub fn toggle_input_mode(&mut self) -> Dn60InputMode {
        self.input_mode = match self.input_mode {
            Dn60InputMode::Line => Dn60InputMode::Mic,
            Dn60InputMode::Mic => Dn60InputMode::Line,
        };
        self.input_mode
    }

    pub fn toggle_a_weighting(&mut self) -> bool {
        self.a_weighting = !self.a_weighting;
        self.last_tune_a_weight = usize::from(self.a_weighting);
        self.a_weighting
    }

    pub fn toggle_resln(&mut self) -> bool {
        self.res_2db = !self.res_2db;
        self.last_tune_scale_div = usize::from(self.res_2db);
        self.res_2db
    }

    pub fn cycle_resp(&mut self) -> Dn60ResponseMode {
        self.resp_mode = self.resp_mode.next();
        self.last_tune_ballistics = self.resp_mode.as_u8() as usize;
        self.resp_mode
    }

    pub fn toggle_detector(&mut self) -> Dn60DetectorMode {
        self.detector_mode = match self.detector_mode {
            Dn60DetectorMode::Avg => Dn60DetectorMode::Peak,
            Dn60DetectorMode::Peak => Dn60DetectorMode::Avg,
        };
        self.detector_mode
    }

    pub fn toggle_max_hold(&mut self) -> bool {
        self.max_hold_on = !self.max_hold_on;
        self.max_hold_on
    }

    pub fn trigger_clear_peaks(&mut self) -> u32 {
        self.clear_peaks_epoch = self.clear_peaks_epoch.wrapping_add(1);
        self.clear_peaks_epoch
    }

    pub fn toggle_store_armed(&mut self) -> bool {
        self.store_armed = !self.store_armed;
        self.store_armed
    }

    /// Either captures the live 31-band trace into `slot` (when `STORE` is armed) or toggles
    /// displaying `MEM slot` as an amber-ruby comparison overlay.
    pub fn press_memory_slot(
        &mut self,
        slot: u8,
        live_31: &[f32; DN60_TOTAL_COLS],
    ) -> Dn60MemoryOutcome {
        let s = slot.min(2);
        if self.store_armed {
            let dst = &mut self.memories_norm[s as usize];
            for (i, v) in live_31.iter().enumerate() {
                dst[i] = if v.is_finite() { v.clamp(0.0, 1.0) } else { 0.0 };
            }
            self.store_armed = false;
            self.active_memory = Some(s);
            Dn60MemoryOutcome::Stored(s)
        } else if self.active_memory == Some(s) {
            self.active_memory = None;
            Dn60MemoryOutcome::Cleared(s)
        } else {
            self.active_memory = Some(s);
            Dn60MemoryOutcome::Recalled(s)
        }
    }

    pub fn cycle_intensity(&mut self) -> u8 {
        self.intensity_step = (self.intensity_step + 1) % 3;
        self.intensity_step
    }

    pub fn intensity_gain(&self) -> f32 {
        match self.intensity_step {
            1 => 0.80,
            2 => 0.62,
            _ => 1.00,
        }
    }

    pub fn intensity_percent(&self) -> u32 {
        match self.intensity_step {
            1 => 75,
            2 => 55,
            _ => 100,
        }
    }

    pub fn ref_level_dbu(&self) -> f32 {
        -30.0 + self.ref_level_norm.clamp(0.0, 1.0) * 40.0
    }

    /// Visual display calibration shift in dB (exact `0.0` at default `ref_level_norm == 0.75`).
    pub fn ref_offset_db(&self) -> f32 {
        (0.75 - self.ref_level_norm.clamp(0.0, 1.0)) * 16.0
    }

    pub fn active_memory_i32(&self) -> i32 {
        match self.active_memory {
            Some(s) => s.min(2) as i32,
            None => -1,
        }
    }

    pub fn active_memory_curve(&self) -> [f32; DN60_TOTAL_COLS] {
        match self.active_memory {
            Some(s) => self.memories_norm[s.min(2) as usize],
            None => [0.0; DN60_TOTAL_COLS],
        }
    }

    /// Syncs `Tune ▾` popover choices (`dn60_ballistics`, `dn60_scale_div`, `dn60_a_weight`)
    /// only when their index actually changes, preserving manual front-panel button presses.
    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("dn60_ballistics", PresetParamValue::Choice(i)) => {
                    let idx = i.min(2);
                    if idx != self.last_tune_ballistics {
                        self.last_tune_ballistics = idx;
                        self.resp_mode = Dn60ResponseMode::from_u8(idx as u8);
                    }
                }
                ("dn60_scale_div", PresetParamValue::Choice(i)) => {
                    let idx = i.min(1);
                    if idx != self.last_tune_scale_div {
                        self.last_tune_scale_div = idx;
                        self.res_2db = idx > 0;
                    }
                }
                ("dn60_a_weight", PresetParamValue::Choice(i)) => {
                    let idx = i.min(1);
                    if idx != self.last_tune_a_weight {
                        self.last_tune_a_weight = idx;
                        self.a_weighting = idx > 0;
                    }
                }
                ("dn60_a_weight", PresetParamValue::Bool(b)) => {
                    let idx = usize::from(b);
                    if idx != self.last_tune_a_weight {
                        self.last_tune_a_weight = idx;
                        self.a_weighting = b;
                    }
                }
                _ => {}
            }
        }
    }
}

/// Complete pixel-snapped EIA 19-inch 3U (`964 : 266`) orthographic layout for `klark-dn60-rt60`.
#[derive(Clone, Copy, Debug)]
pub struct KlarkDn60Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub ear_seam_l: f32,
    pub ear_seam_r: f32,
    pub header_rule_y: f32,
    pub left_bay_seam_x: f32,
    pub right_bay_seam_x: f32,
    /// 4 punched oval 19-inch rack-mount slots: `[cx, cy, half_w, half_h]`.
    pub rack_slots: [[f32; 4]; 4],
    pub nameplate_rect: [f32; 4],
    pub model_plate_rect: [f32; 4],
    pub led_window_rect: [f32; 4],
    /// `[cx, cy, outer_r, 0.0]` for balanced 3-pin female XLR `MIC INPUT`.
    pub xlr_socket: [f32; 4],
    /// `[cx, cy, radius, norm_01]` for stepped `REF LEVEL` collet knob.
    pub knobs: [[f32; 4]; 1],
    /// `[cx, cy, radius, 0.0]` for recessed brass screwdriver `INTENSITY` trim pot.
    pub trim_pot: [f32; 4],
    /// `[cx, cy, radius, 0.0]` for right-bay mains power jewel LED.
    pub power_jewel: [f32; 4],
    /// 13 interactive rects `[x0, y0, x1, y1]`:
    /// `0`=`LINE/MIC`, `1`=`A-WTG`, `2`=`RESLN`, `3`=`RESP`, `4`=`AVG/PK`,
    /// `5`=`MAX HOLD`, `6`=`CLEAR`, `7`=`MEM 1`, `8`=`MEM 2`, `9`=`MEM 3`,
    /// `10`=`STORE`, `11`=`POWER`, `12`=`INTENSITY` trimmer hit rect.
    pub buttons: [[f32; 4]; 13],
}

impl KlarkDn60Layout {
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
                ear_seam_l: 0.0,
                ear_seam_r: 0.0,
                header_rule_y: 0.0,
                left_bay_seam_x: 0.0,
                right_bay_seam_x: 0.0,
                rack_slots: [[0.0; 4]; 4],
                nameplate_rect: [0.0; 4],
                model_plate_rect: [0.0; 4],
                led_window_rect: [0.0, 0.0, w, h],
                xlr_socket: [0.0; 4],
                knobs: [[0.0; 4]; 1],
                trim_pot: [0.0; 4],
                power_jewel: [0.0; 4],
                buttons: [[0.0; 4]; 13],
            };
        }

        let max_w = (w * 0.91).min(w - 32.0).max(280.0);
        let h_frac = if w / avail_h > 2.6 { 0.396 } else { 0.455 };
        let max_h = (avail_h * h_frac).min(avail_h - 28.0).max(100.0);
        let scale = (max_w / DN60_DECK_REF_W).min(max_h / DN60_DECK_REF_H);
        let deck_w = (DN60_DECK_REF_W * scale).round();
        let deck_h = (DN60_DECK_REF_H * scale).round();
        let deck_x = ((w - deck_w) * 0.5).round();
        let deck_y = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 14.0);

        let rx = deck_x;
        let ry = deck_y;
        let rw = deck_w;
        let rh = deck_h;
        let s = rw / DN60_DECK_REF_W;

        let ear_seam_l = (rx + 44.0 * s).round();
        let ear_seam_r = (rx + rw - 44.0 * s).round();
        let header_rule_y = (ry + 50.0 * s).round();
        let left_bay_seam_x = (rx + 286.0 * s).round();
        let right_bay_seam_x = (rx + 796.0 * s).round();

        let slot_hw = (9.5 * s).round().max(4.0);
        let slot_hh = (5.25 * s).round().max(2.5);
        let rack_slots = [
            [(rx + 22.0 * s).round(), (ry + 36.0 * s).round(), slot_hw, slot_hh],
            [(rx + 22.0 * s).round(), (ry + rh - 36.0 * s).round(), slot_hw, slot_hh],
            [(rx + rw - 22.0 * s).round(), (ry + 36.0 * s).round(), slot_hw, slot_hh],
            [(rx + rw - 22.0 * s).round(), (ry + rh - 36.0 * s).round(), slot_hw, slot_hh],
        ];

        // Central smoked burgundy LED cavity (965 px wide at 5120x1440 -> fits inside 1000x560 crop)
        let led_x = (rx + 305.0 * s).round();
        let led_y = (ry + 58.0 * s).round();
        let led_w = (472.0 * s).round().max(320.0);
        let led_h = (132.0 * s).round().max(120.0);
        let led_window_rect = [led_x, led_y, led_w, led_h];

        // Upper-band Nano-Banana decals (exact native pixel AR locked, integer-snapped origin/height)
        let np_h = (34.0 * s).round().max(10.0);
        let np_w = np_h * KLARK_NAMEPLATE_AR;
        let np_x = (rx + 54.0 * s).round();
        let np_y = (ry + 8.0 * s).round();

        let mp_h = (26.0 * s).round().max(8.0);
        let mp_w = mp_h * KLARK_MODEL_PLATE_AR;
        let mp_x = (led_x + led_w - mp_w).round();
        let mp_y = (ry + 12.0 * s).round();

        // Left Input & Calibration Bay
        let xlr_socket = [
            (rx + 108.0 * s).round(),
            (ry + 124.0 * s).round(),
            (25.0 * s).round().max(10.0),
            0.0,
        ];
        let knobs = [[
            (rx + 222.0 * s).round(),
            (ry + 124.0 * s).round(),
            (19.0 * s).round().max(8.0),
            0.75,
        ]];
        let trim_cx = (rx + 238.0 * s).round();
        let trim_cy = (ry + 228.0 * s).round();
        let trim_r = (8.5 * s).round().max(4.0);
        let trim_pot = [trim_cx, trim_cy, trim_r, 0.0];

        // Lower switch bank row (`y = 219..237`)
        let by0 = (ry + 219.0 * s).round();
        let by1 = (ry + 237.0 * s).round();
        let mk_btn = |x0: f32, x1: f32| -> [f32; 4] {
            [(rx + x0 * s).round(), by0, (rx + x1 * s).round(), by1]
        };

        let mut buttons = [[0.0_f32; 4]; 13];
        buttons[0] = mk_btn(64.0, 116.0);  // LINE / MIC
        buttons[1] = mk_btn(132.0, 184.0); // A-WTG
        buttons[2] = mk_btn(305.0, 351.0); // RESLN
        buttons[3] = mk_btn(357.0, 403.0); // RESP
        buttons[4] = mk_btn(409.0, 455.0); // AVG / PK
        buttons[5] = mk_btn(475.0, 525.0); // MAX HOLD
        buttons[6] = mk_btn(531.0, 575.0); // CLEAR
        buttons[7] = mk_btn(595.0, 637.0); // MEM 1
        buttons[8] = mk_btn(642.0, 684.0); // MEM 2
        buttons[9] = mk_btn(689.0, 731.0); // MEM 3
        buttons[10] = mk_btn(736.0, 777.0); // STORE
        // Heavy mains rocker switch (Right Bay)
        buttons[11] = [
            (rx + 835.0 * s).round(),
            (ry + 140.0 * s).round(),
            (rx + 881.0 * s).round(),
            (ry + 192.0 * s).round(),
        ];
        // Recessed brass screwdriver INTENSITY trimmer hit rect
        let thit = (11.5 * s).round().max(8.0);
        buttons[12] = [trim_cx - thit, trim_cy - thit, trim_cx + thit, trim_cy + thit];

        let power_jewel = [
            (rx + 858.0 * s).round(),
            (ry + 110.0 * s).round(),
            (5.5 * s).round().max(3.0),
            0.0,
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
            ear_seam_l,
            ear_seam_r,
            header_rule_y,
            left_bay_seam_x,
            right_bay_seam_x,
            rack_slots,
            nameplate_rect: [np_x, np_y, np_w, np_h],
            model_plate_rect: [mp_x, mp_y, mp_w, mp_h],
            led_window_rect,
            xlr_socket,
            knobs,
            trim_pot,
            power_jewel,
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.led_window_rect[2].round() as u32)
                .clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.led_window_rect[3].round() as u32)
                .clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    pub fn hit_test_knob(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        let k = self.knobs[0];
        let dx = px - k[0];
        let dy = py - k[1];
        let hit_r = k[2] + 7.5 * self.unit_s.max(0.7);
        if dx * dx + dy * dy <= hit_r * hit_r {
            Some(0)
        } else {
            None
        }
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<(usize, FaceplateButtonCommand)> {
        if !self.is_faceplate_2d {
            return None;
        }
        for (i, b) in self.buttons.iter().enumerate() {
            let y_pad_top = if i < 11 { 10.0 * self.unit_s } else { 2.0 };
            let y_pad_bot = 2.0;
            if px >= b[0] && px <= b[2] && py >= b[1] - y_pad_top && py <= b[3] + y_pad_bot {
                let cmd = match i {
                    0 => FaceplateButtonCommand::ToggleDn60InputMic,
                    1 => FaceplateButtonCommand::ToggleDn60AWeight,
                    2 => FaceplateButtonCommand::ToggleDn60Resln,
                    3 => FaceplateButtonCommand::CycleDn60Resp,
                    4 => FaceplateButtonCommand::ToggleDn60DetectorPeak,
                    5 => FaceplateButtonCommand::ToggleDn60MaxHold,
                    6 => FaceplateButtonCommand::ClearDn60Peaks,
                    7..=9 => FaceplateButtonCommand::SelectDn60Memory((i - 7) as u8),
                    10 => FaceplateButtonCommand::ToggleDn60Store,
                    11 => FaceplateButtonCommand::Dn60PowerStatus,
                    12 => FaceplateButtonCommand::CycleDn60Intensity,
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
pub struct KlarkDn60Uniform {
    pub canvas_and_mode: [f32; 4], // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    pub deck_rect: [f32; 4],       // [dx, dy, dw, dh]
    pub fascia_rect: [f32; 4],     // [rx, ry, rw, rh]
    pub seams: [f32; 4],           // [ear_seam_l, ear_seam_r, header_rule_y, unit_s]
    pub bay_seams: [f32; 4],       // [left_bay_seam_x, right_bay_seam_x, hover_btn, hover_knob]
    pub led_window_rect: [f32; 4], // [lx, ly, lw, lh]
    pub nameplate_rect: [f32; 4],  // [x, y, w, h]
    pub model_plate_rect: [f32; 4],// [x, y, w, h]
    pub xlr_socket: [f32; 4],      // [cx, cy, r, 0.0]
    pub knob_ref: [f32; 4],        // [cx, cy, r, norm_01]
    pub trim_pot: [f32; 4],        // [cx, cy, r, intensity_step]
    pub power_jewel: [f32; 4],     // [cx, cy, r, audio_energy]
    pub flags: [f32; 4],           // [resp_mode, 0.0, 0.0, 0.0]
    pub rack_slots: [[f32; 4]; 4],
    pub buttons: [[f32; 4]; 13],
    /// `[led_amt, r, g, b]` for switches `0..13`.
    pub btn_states: [[f32; 4]; 13],
    pub cavity_radiance: [[f32; 4]; 4],
}

impl Default for KlarkDn60Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

/// Dedicated static GPU compositor for `klark-dn60-rt60` (`Klark Teknik DN60`).
/// Loads ONLY the 2 Klark Teknik decals lazily via `BrandDecalCache`.
pub struct KlarkDn60Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_nameplate: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: KlarkDn60State,
    hovered_btn: i32,
    hovered_knob: i32,
    active_drag_knob: Option<(usize, f32)>,
    last_knob_click: Option<(std::time::Instant, usize)>,
}

impl KlarkDn60Faceplate {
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
            label: Some("sonora_dn60_fp_bgl"),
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
                tex_entry(1), // t_disp (live 31x16 GaAsP ruby LED matrix)
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(3), // t_silk (1:1 black-on-silver studio silkscreen)
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(5), // t_decal_nameplate (klark_teknik_nameplate.png)
                tex_entry(6), // t_decal_model     (klark_dn60_model_plate.png)
                wgpu::BindGroupLayoutEntry {
                    binding: 7,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(8), // t_mat_al_silver
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_klark_dn60_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_klark_dn60.wgsl").into(),
            ),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_dn60_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_dn60_fp_pipeline"),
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
            label: Some("sonora_dn60_fp_uniform"),
            size: std::mem::size_of::<KlarkDn60Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_dn60_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);

        let decal_nameplate =
            decal_cache.get_or_load(device, queue, "klark_teknik_nameplate.png");
        let decal_model =
            decal_cache.get_or_load(device, queue, "klark_dn60_model_plate.png");

        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_nameplate,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_dn60_silk"),
            state: KlarkDn60State::default(),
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
        layout: &KlarkDn60Layout,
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
                let ry = layout.fascia_rect[1];
                let s = layout.unit_s;

                // 0. Upper header right-side studio badge text
                canvas.draw_text(
                    "1/3 OCTAVE ISO",
                    (layout.fascia_rect[0] + layout.fascia_rect[2] - 58.0 * s) - dx,
                    (ry + 25.0 * s) - dy,
                    5.8 * s,
                    0.35 * s,
                    SilkAlign::Right,
                    Some(92.0 * s),
                );

                // 1. Left Bay: XLR MIC INPUT + REF LEVEL radial scale + lower switch legends
                let xlr_cx = layout.xlr_socket[0] - dx;
                let xlr_cy = layout.xlr_socket[1] - dy;
                canvas.draw_text(
                    "MIC INPUT",
                    xlr_cx,
                    (ry + 74.0 * s) - dy,
                    6.5 * s,
                    0.45 * s,
                    SilkAlign::Center,
                    Some(90.0 * s),
                );
                canvas.draw_text(
                    "PUSH",
                    xlr_cx,
                    xlr_cy - layout.xlr_socket[2] + 3.2 * s,
                    3.9 * s,
                    0.15 * s,
                    SilkAlign::Center,
                    Some(22.0 * s),
                );
                canvas.draw_text(
                    "BALANCED",
                    xlr_cx,
                    (ry + 168.0 * s) - dy,
                    5.2 * s,
                    0.30 * s,
                    SilkAlign::Center,
                    Some(86.0 * s),
                );

                let k_cx = layout.knobs[0][0] - dx;
                let k_cy = layout.knobs[0][1] - dy;
                let k_r = layout.knobs[0][2];
                canvas.draw_text(
                    "REF LEVEL",
                    k_cx,
                    (ry + 74.0 * s) - dy,
                    6.5 * s,
                    0.45 * s,
                    SilkAlign::Center,
                    Some(90.0 * s),
                );
                let rad_lbl_r = k_r + 14.5 * s;
                for &(deg, lbl) in &[
                    (-135.0_f32, "-30"),
                    (-67.5, "-20"),
                    (0.0, "-10"),
                    (67.5, "0"),
                    (135.0, "+10"),
                ] {
                    let rad = deg.to_radians();
                    let lx = k_cx + rad.sin() * rad_lbl_r;
                    let ly = k_cy - rad.cos() * rad_lbl_r;
                    canvas.draw_text(
                        lbl,
                        lx,
                        ly,
                        5.0 * s,
                        0.05 * s,
                        SilkAlign::Center,
                        Some(22.0 * s),
                    );
                }
                canvas.draw_text(
                    "dBu / dB SPL",
                    k_cx,
                    (ry + 168.0 * s) - dy,
                    5.0 * s,
                    0.22 * s,
                    SilkAlign::Center,
                    Some(88.0 * s),
                );

                // Button face legends (0..=10) + bottom group labels
                let btn_legends: [(usize, &str, f32); 11] = [
                    (0, "LINE / MIC", 5.2),
                    (1, "A-WTG", 5.6),
                    (2, "RESLN", 5.4),
                    (3, "RESP", 5.6),
                    (4, "AVG / PK", 5.1),
                    (5, "MAX HOLD", 5.0),
                    (6, "CLEAR", 5.2),
                    (7, "MEM 1", 5.0),
                    (8, "MEM 2", 5.0),
                    (9, "MEM 3", 5.0),
                    (10, "STORE", 5.0),
                ];
                for (bi, lbl, sz) in btn_legends {
                    let b = layout.buttons[bi];
                    canvas.draw_text(
                        lbl,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 - dy,
                        sz * s,
                        0.15 * s,
                        SilkAlign::Center,
                        Some(((b[2] - b[0]) - 5.0 * s).max(12.0)),
                    );
                }

                // Above-switch micro-legends for clarity
                let b0 = layout.buttons[0];
                let b1 = layout.buttons[1];
                let b2 = layout.buttons[2];
                let b3 = layout.buttons[3];
                let b4 = layout.buttons[4];
                canvas.draw_text(
                    "MIC",
                    (b0[0] + b0[2]) * 0.5 - dx,
                    (b0[1] - 18.0 * s) - dy,
                    4.5 * s,
                    0.15 * s,
                    SilkAlign::Center,
                    Some(46.0 * s),
                );
                canvas.draw_text(
                    "A-WT",
                    (b1[0] + b1[2]) * 0.5 - dx,
                    (b1[1] - 18.0 * s) - dy,
                    4.5 * s,
                    0.15 * s,
                    SilkAlign::Center,
                    Some(46.0 * s),
                );
                canvas.draw_text(
                    "1dB / 2dB",
                    (b2[0] + b2[2]) * 0.5 - dx,
                    (b2[1] - 18.0 * s) - dy,
                    4.4 * s,
                    0.10 * s,
                    SilkAlign::Center,
                    Some(48.0 * s),
                );
                // 3-LED RESP triad numbering (1 = FAST, 2 = MED, 3 = SLOW)
                let r_cx = (b3[0] + b3[2]) * 0.5 - dx;
                let r_num_y = (b3[1] - 18.0 * s) - dy;
                for (i, num) in ["1", "2", "3"].iter().enumerate() {
                    let off_x = (i as f32 - 1.0) * 12.0 * s;
                    canvas.draw_text(
                        num,
                        r_cx + off_x,
                        r_num_y,
                        4.5 * s,
                        0.05 * s,
                        SilkAlign::Center,
                        Some(10.0 * s),
                    );
                }
                canvas.draw_text(
                    "PK",
                    (b4[0] + b4[2]) * 0.5 - dx,
                    (b4[1] - 18.0 * s) - dy,
                    4.5 * s,
                    0.15 * s,
                    SilkAlign::Center,
                    Some(44.0 * s),
                );
                canvas.draw_text(
                    "TRIM",
                    layout.trim_pot[0] - dx,
                    (b0[1] - 10.0 * s) - dy,
                    4.4 * s,
                    0.15 * s,
                    SilkAlign::Center,
                    Some(44.0 * s),
                );

                let sub_y = (ry + 248.0 * s) - dy;
                canvas.draw_text(
                    "INPUT",
                    (b0[0] + b0[2]) * 0.5 - dx,
                    sub_y,
                    5.0 * s,
                    0.35 * s,
                    SilkAlign::Center,
                    Some(52.0 * s),
                );
                canvas.draw_text(
                    "WEIGHTING",
                    (b1[0] + b1[2]) * 0.5 - dx,
                    sub_y,
                    5.0 * s,
                    0.25 * s,
                    SilkAlign::Center,
                    Some(58.0 * s),
                );
                canvas.draw_text(
                    "INTENSITY",
                    layout.trim_pot[0] - dx,
                    sub_y,
                    5.0 * s,
                    0.25 * s,
                    SilkAlign::Center,
                    Some(62.0 * s),
                );
                canvas.draw_text(
                    "SCALE",
                    (b2[0] + b2[2]) * 0.5 - dx,
                    sub_y,
                    5.0 * s,
                    0.30 * s,
                    SilkAlign::Center,
                    Some(48.0 * s),
                );
                canvas.draw_text(
                    "RESPONSE",
                    (b3[0] + b3[2]) * 0.5 - dx,
                    sub_y,
                    5.0 * s,
                    0.22 * s,
                    SilkAlign::Center,
                    Some(50.0 * s),
                );
                canvas.draw_text(
                    "DETECTOR",
                    (b4[0] + b4[2]) * 0.5 - dx,
                    sub_y,
                    5.0 * s,
                    0.22 * s,
                    SilkAlign::Center,
                    Some(50.0 * s),
                );
                canvas.draw_text(
                    "PEAK HOLD",
                    (layout.buttons[5][0] + layout.buttons[6][2]) * 0.5 - dx,
                    sub_y,
                    5.0 * s,
                    0.35 * s,
                    SilkAlign::Center,
                    Some(96.0 * s),
                );
                canvas.draw_text(
                    "SPECTRUM MEMORY",
                    (layout.buttons[7][0] + layout.buttons[10][2]) * 0.5 - dx,
                    sub_y,
                    5.0 * s,
                    0.40 * s,
                    SilkAlign::Center,
                    Some(180.0 * s),
                );

                // Right Mains Bay legends
                let pwr_cx = layout.power_jewel[0] - dx;
                canvas.draw_text(
                    "MAINS",
                    pwr_cx,
                    (ry + 74.0 * s) - dy,
                    6.5 * s,
                    0.45 * s,
                    SilkAlign::Center,
                    Some(70.0 * s),
                );
                canvas.draw_text(
                    "ON",
                    pwr_cx,
                    (ry + 127.0 * s) - dy,
                    5.2 * s,
                    0.35 * s,
                    SilkAlign::Center,
                    Some(40.0 * s),
                );
                canvas.draw_text(
                    "POWER",
                    pwr_cx,
                    (ry + 206.0 * s) - dy,
                    6.0 * s,
                    0.45 * s,
                    SilkAlign::Center,
                    Some(66.0 * s),
                );
                canvas.draw_text(
                    "230V / 115V ~",
                    pwr_cx,
                    sub_y,
                    4.8 * s,
                    0.20 * s,
                    SilkAlign::Center,
                    Some(82.0 * s),
                );
            },
        )
    }

    pub fn build_uniform(
        &self,
        layout: &KlarkDn60Layout,
        state: &KlarkDn60State,
        audio_energy: f32,
        hovered_btn: i32,
        hovered_knob: i32,
        cavity_radiance: CavityRadiance4,
    ) -> KlarkDn60Uniform {
        let ruby = [1.000, 0.145, 0.145];
        let amber = [1.000, 0.650, 0.140];
        let green = [0.180, 0.940, 0.360];

        let mut btn_states = [[0.0_f32; 4]; 13];
        btn_states[0] = [
            if state.input_mode == Dn60InputMode::Mic { 1.0 } else { 0.0 },
            amber[0], amber[1], amber[2],
        ];
        btn_states[1] = [
            if state.a_weighting { 1.0 } else { 0.0 },
            amber[0], amber[1], amber[2],
        ];
        btn_states[2] = [
            if state.res_2db { 1.0 } else { 0.0 },
            green[0], green[1], green[2],
        ];
        // Switch 3 (RESP) uses triad rendered directly from flags.x == resp_mode
        btn_states[3] = [1.0, amber[0], amber[1], amber[2]];
        btn_states[4] = [
            if state.detector_mode == Dn60DetectorMode::Peak { 1.0 } else { 0.0 },
            ruby[0], ruby[1], ruby[2],
        ];
        btn_states[5] = [
            if state.max_hold_on { 1.0 } else { 0.0 },
            ruby[0], ruby[1], ruby[2],
        ];
        btn_states[6] = [0.0, amber[0], amber[1], amber[2]]; // Momentary CLEAR
        for i in 0..3 {
            let on = state.active_memory == Some(i as u8);
            btn_states[7 + i] = [if on { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]];
        }
        btn_states[10] = [
            if state.store_armed { 1.0 } else { 0.0 },
            ruby[0], ruby[1], ruby[2],
        ];
        btn_states[11] = [1.0, ruby[0], ruby[1], ruby[2]];
        btn_states[12] = [state.intensity_step as f32, amber[0], amber[1], amber[2]];

        KlarkDn60Uniform {
            canvas_and_mode: [
                layout.vp_w,
                layout.vp_h,
                layout.top_inset_px,
                if layout.is_faceplate_2d { 1.0 } else { 0.0 },
            ],
            deck_rect: layout.deck_rect,
            fascia_rect: layout.fascia_rect,
            seams: [
                layout.ear_seam_l,
                layout.ear_seam_r,
                layout.header_rule_y,
                layout.unit_s,
            ],
            bay_seams: [
                layout.left_bay_seam_x,
                layout.right_bay_seam_x,
                hovered_btn as f32,
                hovered_knob as f32,
            ],
            led_window_rect: layout.led_window_rect,
            nameplate_rect: layout.nameplate_rect,
            model_plate_rect: layout.model_plate_rect,
            xlr_socket: layout.xlr_socket,
            knob_ref: [
                layout.knobs[0][0],
                layout.knobs[0][1],
                layout.knobs[0][2],
                state.ref_level_norm.clamp(0.0, 1.0),
            ],
            trim_pot: [
                layout.trim_pot[0],
                layout.trim_pot[1],
                layout.trim_pot[2],
                state.intensity_step as f32,
            ],
            power_jewel: [
                layout.power_jewel[0],
                layout.power_jewel[1],
                layout.power_jewel[2],
                audio_energy.clamp(0.0, 1.0),
            ],
            flags: [state.resp_mode.as_u8() as f32, 0.0, 0.0, 0.0],
            rack_slots: layout.rack_slots,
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
        uniform: &KlarkDn60Uniform,
    ) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(uniform));
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_dn60_fp_bg"),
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
                    resource: wgpu::BindingResource::TextureView(&self.decal_nameplate.view),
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
            ],
        });
        let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_dn60_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: hdr_target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color {
                        r: 0.0020,
                        g: 0.0022,
                        b: 0.0028,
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

impl BespokeFaceplate for KlarkDn60Faceplate {
    fn preset_id(&self) -> &'static str {
        "klark-dn60-rt60"
    }

    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        KlarkDn60Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }

    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        KlarkDn60Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D)
            .led_window_rect
    }

    fn display_target_size(
        &self,
        vp_w: u32,
        vp_h: u32,
        top_inset_px: f32,
        mode: PresentationMode,
    ) -> (u32, u32) {
        KlarkDn60Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }

    fn silk_dimensions(&self) -> (u32, u32) {
        self.silkscreen.dimensions()
    }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare_vp = ctx.mode == PresentationMode::BareSpectrum;
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_klark_dn60_panel(
                self.state.input_mode == Dn60InputMode::Mic,
                self.state.a_weighting,
                self.state.res_2db,
                self.state.resp_mode.as_u8(),
                self.state.detector_mode == Dn60DetectorMode::Peak,
                self.state.max_hold_on,
                self.state.clear_peaks_epoch,
                self.state.active_memory_i32(),
                self.state.active_memory_curve(),
                self.state.ref_offset_db(),
                self.state.intensity_gain(),
                is_bare_vp,
            );
        }
        let layout = KlarkDn60Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &layout)
    }

    fn release_residency(&mut self, device: &wgpu::Device) -> i64 {
        self.release_silkscreen(device)
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        self.state.apply_tune_params(params);
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "res_2db" => self.state.res_2db = value >= 0.5,
            "a_weighting" => self.state.a_weighting = value >= 0.5,
            "active_memory" => {
                self.state.active_memory = if value < 0.0 {
                    None
                } else {
                    Some(value.round().clamp(0.0, 2.0) as u8)
                };
            }
            "max_hold_on" => self.state.max_hold_on = value >= 0.5,
            "intensity_step" => {
                self.state.intensity_step = value.round().clamp(0.0, 2.0) as u8;
            }
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let layout = KlarkDn60Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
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
        let layout = KlarkDn60Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(k_idx) = layout.hit_test_knob(x_px, y_px) {
            let is_double = track_knob_click(&mut self.last_knob_click, k_idx);
            if is_double && k_idx == 0 {
                self.state.ref_level_norm = 0.75;
                return FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![
                        FaceplateHostEffect::StatusFlash {
                            message: "DN60 REF LEVEL 0.0 dBu".to_string(),
                            duration_sec: 0.8,
                        },
                        FaceplateHostEffect::SaveConfig,
                    ],
                };
            }
            self.active_drag_knob = Some((k_idx, self.state.ref_level_norm));
            return FaceplateInputOutcome::consumed();
        }

        let Some((_, cmd)) = layout.hit_test_button(x_px, y_px) else {
            return FaceplateInputOutcome::default();
        };
        let mut effects = Vec::new();
        match cmd {
            FaceplateButtonCommand::Dn60PowerStatus => {
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: "DN60 POWER ON".to_string(),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::ToggleDn60InputMic => {
                let m = self.state.toggle_input_mode();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: format!("INPUT: {}", m.label()),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::ToggleDn60AWeight => {
                let on = self.state.toggle_a_weighting();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "dn60_a_weight",
                    choice_idx: usize::from(on),
                });
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: if on { "WEIGHTING: A-WTG" } else { "WEIGHTING: FLAT" }.to_string(),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::ToggleDn60Resln => {
                let two_db = self.state.toggle_resln();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "dn60_scale_div",
                    choice_idx: usize::from(two_db),
                });
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: if two_db {
                        "RESLN: 2 dB/DIV"
                    } else {
                        "RESLN: 1 dB/DIV"
                    }
                    .to_string(),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::CycleDn60Resp => {
                let r = self.state.cycle_resp();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "dn60_ballistics",
                    choice_idx: r.as_u8() as usize,
                });
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: format!("RESPONSE: {}", r.label()),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::ToggleDn60DetectorPeak => {
                let d = self.state.toggle_detector();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: format!("DETECTOR: {}", d.label()),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::ToggleDn60MaxHold => {
                let on = self.state.toggle_max_hold();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: if on { "MAX HOLD ON" } else { "MAX HOLD OFF" }.to_string(),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::ClearDn60Peaks => {
                self.state.trigger_clear_peaks();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: "PEAKS CLEARED".to_string(),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::SelectDn60Memory(slot) => {
                let live_31 = ctx.dn60_live_levels.unwrap_or([0.0; DN60_TOTAL_COLS]);
                let msg = match self.state.press_memory_slot(slot, &live_31) {
                    Dn60MemoryOutcome::Stored(m) => format!("STORED MEM {}", m + 1),
                    Dn60MemoryOutcome::Recalled(m) => format!("OVERLAY MEM {}", m + 1),
                    Dn60MemoryOutcome::Cleared(m) => format!("MEM {} OFF", m + 1),
                };
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: msg,
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::ToggleDn60Store => {
                let armed = self.state.toggle_store_armed();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: if armed {
                        "STORE ARMED — PRESS MEM 1..3"
                    } else {
                        "STORE CANCELLED"
                    }
                    .to_string(),
                    duration_sec: 0.9,
                });
            }
            FaceplateButtonCommand::CycleDn60Intensity => {
                self.state.cycle_intensity();
                let pct = self.state.intensity_percent();
                effects.push(FaceplateHostEffect::StatusFlash {
                    message: format!("LED INTENSITY {pct}%"),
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
            self.state.ref_level_norm = next_v;
            let dbu = self.state.ref_level_dbu();
            return FaceplateInputOutcome::with_flash(
                format!("DN60 REF LEVEL {dbu:+.1} dBu"),
                0.65,
            );
        }
        FaceplateInputOutcome::consumed()
    }

    fn on_pointer_up(&mut self) {
        self.active_drag_knob = None;
    }

    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        (self.state.intensity_gain(), None)
    }

    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        ctx: &FaceplateDrawCtx<'_>,
    ) {
        let layout = KlarkDn60Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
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

    fn rects_overlap(a: [f32; 4], b: [f32; 4]) -> bool {
        a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
    }

    #[test]
    fn dn60_state_controls_memory_store_and_tune_sync() {
        let mut st = KlarkDn60State::default();
        assert_eq!(st.active_memory, None);
        assert_eq!(st.ref_level_norm, 0.75);
        assert_eq!(st.ref_offset_db(), 0.0);
        assert_eq!(st.intensity_gain(), 1.0);

        // Input, A-WTG, RESLN, RESP, Detector, Max Hold, Clear, Intensity
        assert_eq!(st.toggle_input_mode(), Dn60InputMode::Mic);
        assert!(st.toggle_a_weighting());
        assert!(st.toggle_resln());
        assert_eq!(st.cycle_resp(), Dn60ResponseMode::Slow3);
        assert_eq!(st.cycle_resp(), Dn60ResponseMode::Fast1);
        assert_eq!(st.toggle_detector(), Dn60DetectorMode::Peak);
        assert!(!st.toggle_max_hold());
        assert_eq!(st.trigger_clear_peaks(), 1);
        assert_eq!(st.cycle_intensity(), 1);
        assert_eq!(st.intensity_percent(), 75);
        assert_eq!(st.cycle_intensity(), 2);
        assert_eq!(st.intensity_percent(), 55);
        assert_eq!(st.cycle_intensity(), 0);
        assert_eq!(st.intensity_percent(), 100);

        // STORE armed -> live capture into MEM 2
        let mut live = [0.25_f32; DN60_TOTAL_COLS];
        live[5] = 0.88;
        live[30] = 0.94;
        assert!(st.toggle_store_armed());
        assert_eq!(st.press_memory_slot(1, &live), Dn60MemoryOutcome::Stored(1));
        assert!(!st.store_armed);
        assert_eq!(st.active_memory, Some(1));
        assert_eq!(st.memories_norm[1][5], 0.88);
        assert_eq!(st.memories_norm[1][30], 0.94);

        // Pressing active slot again clears overlay
        assert_eq!(st.press_memory_slot(1, &live), Dn60MemoryOutcome::Cleared(1));
        assert_eq!(st.active_memory, None);
        // Pressing inactive slot recalls overlay without overwriting
        assert_eq!(st.press_memory_slot(0, &live), Dn60MemoryOutcome::Recalled(0));
        assert_eq!(st.active_memory, Some(0));
        assert_ne!(st.memories_norm[0][5], 0.88);

        // Tune popover changes only apply when choice index actually differs
        let mut s2 = KlarkDn60State::default();
        s2.toggle_resln(); // manual 2 dB override
        s2.apply_tune_params(&[("dn60_scale_div", PresetParamValue::Choice(1))]);
        assert!(s2.res_2db);
        s2.apply_tune_params(&[("dn60_scale_div", PresetParamValue::Choice(0))]);
        assert!(!s2.res_2db);
        s2.apply_tune_params(&[
            ("dn60_ballistics", PresetParamValue::Choice(0)),
            ("dn60_a_weight", PresetParamValue::Choice(1)),
        ]);
        assert_eq!(s2.resp_mode, Dn60ResponseMode::Fast1);
        assert!(s2.a_weighting);
    }

    #[test]
    fn dn60_layout_respects_decals_rack_ears_zero_overlap_and_hit_testing() {
        for &(w, h, inset) in &[(1920u32, 1080u32, 56.0_f32), (5120, 1440, 66.0)] {
            let l = KlarkDn60Layout::compute(w, h, inset, PresentationMode::FrontFaceplate2D);
            assert!(l.is_faceplate_2d);
            let np = [
                l.nameplate_rect[0],
                l.nameplate_rect[1],
                l.nameplate_rect[0] + l.nameplate_rect[2],
                l.nameplate_rect[1] + l.nameplate_rect[3],
            ];
            let mp = [
                l.model_plate_rect[0],
                l.model_plate_rect[1],
                l.model_plate_rect[0] + l.model_plate_rect[2],
                l.model_plate_rect[1] + l.model_plate_rect[3],
            ];
            let led = [
                l.led_window_rect[0],
                l.led_window_rect[1],
                l.led_window_rect[0] + l.led_window_rect[2],
                l.led_window_rect[1] + l.led_window_rect[3],
            ];
            assert!(!rects_overlap(np, mp), "nameplate & model plate overlap at {w}x{h}");
            assert!(!rects_overlap(np, led), "nameplate overlaps LED cavity at {w}x{h}");
            assert!(!rects_overlap(mp, led), "model plate overlaps LED cavity at {w}x{h}");
            assert!(np[0] > l.ear_seam_l && mp[2] < l.ear_seam_r);

            // Exact hit-testing for REF LEVEL knob and all 13 interactive rects
            assert_eq!(l.hit_test_knob(l.knobs[0][0], l.knobs[0][1]), Some(0));
            for (i, b) in l.buttons.iter().enumerate() {
                let cx = 0.5 * (b[0] + b[2]);
                let cy = 0.5 * (b[1] + b[3]);
                let hit = l.hit_test_button(cx, cy).expect("button hit");
                assert_eq!(hit.0, i);
                for (j, other) in l.buttons.iter().enumerate() {
                    if i != j {
                        assert!(!rects_overlap(*b, *other), "buttons {i} and {j} overlap");
                    }
                }
            }
            if w == 5120 {
                assert!(
                    l.led_window_rect[2] <= 980.0 && l.deck_rect[3] <= 556.0,
                    "5K layout must fit inside 1000x560 1:1 audit crops: deck={:?} led={:?}",
                    l.deck_rect,
                    l.led_window_rect
                );
            }
        }
        let bare = KlarkDn60Layout::compute(5120, 1440, 0.0, PresentationMode::BareSpectrum);
        assert_eq!(bare.display_target_size(), (5120, 1440));
        assert_eq!(bare.hit_test_knob(200.0, 200.0), None);
        assert_eq!(bare.hit_test_button(200.0, 200.0), None);
    }
}
