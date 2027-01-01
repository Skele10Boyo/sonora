use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_technics_ge90::{GE90_DIMMER_GAINS, GE90_FIXED_EQ_PEQ_DB};

pub const GE90_DECK_REF_W: f32 = 1140.0;
pub const GE90_DECK_REF_H: f32 = 296.0;
pub const TECHNICS_WORDMARK_AR: f32 = 791.0 / 166.0;
pub const TECHNICS_GE90_SILK_AR: f32 = 976.0 / 58.0;

pub(super) const BAND_NAMES: [&str; 3] = ["LOW", "MID", "HIGH"];
pub(super) const SPEC_NAMES: [&str; 3] = ["24-BAND BAR + PEAK", "EQ CURVE + RTA", "AURORA HOLD"];
const DEFAULT_PEQ_BANDS: [u8; 3] = [3, 13, 21]; // 63 Hz, 1.0 kHz, 10 kHz

/// Interactive panel-local state for the 1992 `Technics SH-GE90` Digital Sound Processor / 24-Band PEQ.
#[derive(Clone, Copy, Debug)]
pub struct TechnicsGe90State {
    pub dsp_mode: u8,
    pub last_nonzero_dsp: u8,
    pub eq_preset: u8,
    /// `None` = factory `FIXED EQ`, `Some(0)` = `USER 1`, `Some(1)` = `USER 2`.
    pub user_slot: Option<u8>,
    pub user_peq_db: [[f32; 3]; 2],
    pub user_peq_bands: [[u8; 3]; 2],
    pub eq_on: bool,
    pub spectrum_mode: u8,
    pub selected_band: u8,
    pub peq_band_idx: [u8; 3],
    pub peq_gains_db: [f32; 3],
    pub q_narrow: bool,
    pub jog_freq_mode: bool,
    pub dimmer_idx: u8,
    pub mic_vol_norm: f32,
    pub echo_level_norm: f32,
    pub voice_mute: bool,
    pub key_shift: i8,
}

impl Default for TechnicsGe90State {
    fn default() -> Self {
        Self {
            dsp_mode: 1,
            last_nonzero_dsp: 1,
            eq_preset: 1,
            user_slot: None,
            user_peq_db: [[4.5, -2.0, 5.0], [-1.0, 4.0, 3.5]],
            user_peq_bands: [DEFAULT_PEQ_BANDS, [2, 12, 20]],
            eq_on: true,
            spectrum_mode: 0,
            selected_band: 1,
            peq_band_idx: DEFAULT_PEQ_BANDS,
            peq_gains_db: GE90_FIXED_EQ_PEQ_DB[1],
            q_narrow: false,
            jog_freq_mode: false,
            dimmer_idx: 0,
            mic_vol_norm: 0.50,
            echo_level_norm: 0.35,
            voice_mute: false,
            key_shift: 0,
        }
    }
}

impl TechnicsGe90State {
    pub fn dimmer_gain(&self) -> f32 {
        GE90_DIMMER_GAINS[self.dimmer_idx.min(2) as usize]
    }

    pub fn select_fixed_eq(&mut self, idx: u8) {
        let p = idx.min(5);
        self.eq_preset = p;
        self.user_slot = None;
        self.eq_on = true;
        self.peq_band_idx = DEFAULT_PEQ_BANDS;
        self.peq_gains_db = GE90_FIXED_EQ_PEQ_DB[p as usize];
    }

    pub fn select_user_slot(&mut self, slot: u8) {
        let s = slot.min(1);
        self.user_slot = Some(s);
        self.eq_on = true;
        self.peq_band_idx = self.user_peq_bands[s as usize];
        self.peq_gains_db = self.user_peq_db[s as usize];
    }

    pub fn set_dsp_mode(&mut self, mode: u8) {
        let m = mode.min(6);
        self.dsp_mode = m;
        if m > 0 {
            self.last_nonzero_dsp = m;
        }
    }

    pub fn band_range(band: u8) -> (u8, u8) {
        match band {
            0 => (0, 7),
            1 => (8, 15),
            _ => (16, 23),
        }
    }

    pub fn jog_norm(&self) -> f32 {
        let bi = self.selected_band.min(2) as usize;
        if self.jog_freq_mode {
            let (lo, hi) = Self::band_range(self.selected_band);
            ((self.peq_band_idx[bi].clamp(lo, hi) - lo) as f32 / (hi - lo) as f32).clamp(0.0, 1.0)
        } else {
            ((fin0(self.peq_gains_db[bi]).clamp(-12.0, 12.0) + 12.0) / 24.0).clamp(0.0, 1.0)
        }
    }

    pub fn set_jog_from_norm(&mut self, norm: f32) {
        let nv = fin0(norm).clamp(0.0, 1.0);
        let bi = self.selected_band.min(2) as usize;
        if self.jog_freq_mode {
            let (lo, hi) = Self::band_range(self.selected_band);
            let b = (lo as f32 + nv * (hi - lo) as f32).round() as u8;
            self.peq_band_idx[bi] = b.clamp(lo, hi);
        } else {
            let db = nv * 24.0 - 12.0;
            self.peq_gains_db[bi] = ((db * 2.0).round() * 0.5).clamp(-12.0, 12.0);
            self.eq_on = true;
        }
        if let Some(u) = self.user_slot {
            self.user_peq_db[u as usize] = self.peq_gains_db;
            self.user_peq_bands[u as usize] = self.peq_band_idx;
        }
    }

    pub fn reset_selected_band_zero(&mut self) {
        let bi = self.selected_band.min(2) as usize;
        self.peq_gains_db[bi] = 0.0;
        if let Some(u) = self.user_slot {
            self.user_peq_db[u as usize] = self.peq_gains_db;
        }
    }

    pub fn reset_all_flat(&mut self) {
        self.peq_gains_db = [0.0; 3];
        if let Some(u) = self.user_slot {
            self.user_peq_db[u as usize] = [0.0; 3];
        }
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("ge90_dsp_mode", PresetParamValue::Choice(i)) => self.set_dsp_mode(i as u8),
                ("ge90_eq_preset", PresetParamValue::Choice(i)) => self.select_fixed_eq(i as u8),
                ("ge90_spectrum_mode", PresetParamValue::Choice(i)) => {
                    self.spectrum_mode = (i as u8).min(2);
                }
                _ => {}
            }
        }
    }
}

/// Complete pixel-snapped `1140 : 296` (`430 x 92 mm`) curved-top fascia layout for `technics-vfd`.
#[derive(Clone, Copy, Debug)]
pub struct TechnicsGe90Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub header_rule_y: f32,
    pub deck_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub tech_emblem_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub mic_jacks: [[f32; 4]; 2],
    /// `[0] = MIC VOL`, `[1] = ECHO LEVEL`, `[2] = oversized JOG shuttle dial`.
    pub knobs: [[f32; 4]; 3],
    /// `0=POWER, 1=EQ ON, 2=DSP ON, 3=VOICE MUTE, 4=KEY CTRL, 5..=10=FIXED EQ(6),`
    /// `11..=12=USER 1/2, 13..=18=SOUND FIELD(6), 19=BAND, 20=SLOPE, 21=DISPLAY, 22=DIMMER,`
    /// `23=JOG MODE, 24=PEQ FLAT`.
    pub buttons: [[f32; 4]; 25],
}

impl TechnicsGe90Layout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let avail_h = (h - inset).max(140.0);
        if mode == PresentationMode::BareSpectrum {
            return Self {
                vp_w: w,
                vp_h: h,
                top_inset_px: 0.0,
                is_faceplate_2d: false,
                scale: 1.0,
                unit_s: 1.0,
                header_rule_y: 0.0,
                deck_rect: [0.0, 0.0, w, h],
                vfd_bezel_rect: [0.0, 0.0, w, h],
                vfd_rect: [0.0, 0.0, w, h],
                tech_emblem_rect: [0.0; 4],
                model_decal_rect: [0.0; 4],
                mic_jacks: [[0.0; 4]; 2],
                knobs: [[0.0; 4]; 3],
                buttons: [[0.0; 4]; 25],
            };
        }

        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.80).min(avail_h - 28.0).max(96.0);
        let scale = (max_w / GE90_DECK_REF_W).min(max_h / GE90_DECK_REF_H);
        let deck_w = (GE90_DECK_REF_W * scale).round();
        let deck_h = (GE90_DECK_REF_H * scale).round();
        let rx = ((w - deck_w) * 0.5).round();
        let ry = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 12.0);
        let s = deck_w / GE90_DECK_REF_W;
        let header_cy = (ry + 26.0 * s).round();
        let header_rule_y = (ry + 49.0 * s).round();

        let btn = |x0: f32, y0: f32, bw: f32, bh: f32| {
            let x = (rx + x0 * s).round();
            let y = (ry + y0 * s).round();
            [x, y, x + (bw * s).round().max(3.0), y + (bh * s).round().max(3.0)]
        };
        let mut buttons = [[0.0_f32; 4]; 25];
        buttons[0] = btn(22.0, 12.0, 50.0, 28.0); // POWER paddle
        buttons[1] = btn(22.0, 66.0, 84.0, 30.0); // EQ ON / FLAT
        buttons[2] = btn(112.0, 66.0, 84.0, 30.0); // DSP ON / OFF
        buttons[3] = btn(22.0, 108.0, 84.0, 30.0); // VOICE MUTE
        buttons[4] = btn(112.0, 108.0, 84.0, 30.0); // KEY CONTROL

        for i in 0..6 {
            buttons[5 + i] = btn(212.0 + i as f32 * 54.0, 218.0, 50.0, 24.0);
        }
        buttons[11] = btn(542.0, 218.0, 48.0, 24.0); // USER 1
        buttons[12] = btn(594.0, 218.0, 48.0, 24.0); // USER 2
        for i in 0..6 {
            buttons[13 + i] = btn(212.0 + i as f32 * 84.0, 256.0, 80.0, 24.0);
        }
        for i in 0..4 {
            buttons[19 + i] = btn(660.0 + i as f32 * 64.0, 218.0, 60.0, 24.0);
        }
        buttons[23] = btn(730.0, 256.0, 96.0, 24.0); // JOG MODE
        buttons[24] = btn(834.0, 256.0, 80.0, 24.0); // PEQ FLAT

        let (bx, by) = ((rx + 212.0 * s).round(), (ry + 58.0 * s).round());
        let (bw, bh) = ((704.0 * s).round().max(120.0), (144.0 * s).round().max(32.0));
        let (pad_x, pad_y) = ((7.0 * s).round().max(2.0), (6.0 * s).round().max(2.0));
        let vfd_bezel_rect = [bx, by, bw, bh];
        let vfd_rect = [bx + pad_x, by + pad_y, (bw - 2.0 * pad_x).max(100.0), (bh - 2.0 * pad_y).max(28.0)];

        let tech_h = (20.0 * s).round().max(6.0);
        let tech_w = tech_h * TECHNICS_WORDMARK_AR;
        let mod_h = (15.5 * s).round().max(5.0);
        let mod_w = mod_h * TECHNICS_GE90_SILK_AR;

        let mic_jacks = [
            [(rx + 44.0 * s).round(), (ry + 216.0 * s).round(), (14.0 * s).max(5.0), 0.0],
            [(rx + 88.0 * s).round(), (ry + 216.0 * s).round(), (14.0 * s).max(5.0), 0.0],
        ];
        let knobs = [
            [(rx + 136.0 * s).round(), (ry + 216.0 * s).round(), (15.0 * s).max(5.5), 0.50],
            [(rx + 180.0 * s).round(), (ry + 216.0 * s).round(), (15.0 * s).max(5.5), 0.35],
            [(rx + 1025.0 * s).round(), (ry + 164.0 * s).round(), (64.0 * s).max(18.0), 0.50],
        ];

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            scale,
            unit_s: s,
            header_rule_y,
            deck_rect: [rx, ry, deck_w, deck_h],
            vfd_bezel_rect,
            vfd_rect,
            tech_emblem_rect: [(rx + 88.0 * s).round(), (header_cy - tech_h * 0.5).round(), tech_w, tech_h],
            model_decal_rect: [(rx + deck_w - 22.0 * s - mod_w).round(), (header_cy - mod_h * 0.5).round(), mod_w, mod_h],
            mic_jacks,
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

    pub fn hit_test_knob(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        self.knobs.iter().position(|k| {
            let (dx, dy) = (px - k[0], py - k[1]);
            dx * dx + dy * dy <= (k[2] * 1.15).powi(2)
        })
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        self.buttons
            .iter()
            .position(|b| px >= b[0] - 1.0 && px <= b[2] + 1.0 && py >= b[1] - 1.0 && py <= b[3] + 1.0)
    }

    pub fn hit_test_vfd(&self, px: f32, py: f32) -> bool {
        let v = self.vfd_rect;
        self.is_faceplate_2d && px >= v[0] && px <= v[0] + v[2] && py >= v[1] && py <= v[1] + v[3]
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct TechnicsGe90Uniform {
    pub canvas_and_mode: [f32; 4],
    pub deck_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub seams_and_scale: [f32; 4], // [header_rule_y, unit_s, dimmer_gain, eq_on_01]
    pub tech_emblem_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub hover_and_flags: [f32; 4], // [hover_knob, hover_btn, jog_freq_01, q_narrow_01]
    pub mic_jacks: [[f32; 4]; 2],
    pub knobs: [[f32; 4]; 3],
    pub buttons: [[f32; 4]; 25],
    pub btn_states: [[f32; 4]; 25],
    pub cavity_radiance: [[f32; 4]; 4],
}

impl Default for TechnicsGe90Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

