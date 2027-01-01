use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_str_av850::{
    STR_AV850_AM_PRESETS_KHZ, STR_AV850_FM_PRESETS_MHZ,
};

pub const STR_AV850_DECK_REF_W: f32 = 1140.0;
pub const STR_AV850_DECK_REF_H: f32 = 384.0;
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_STR_AV850_SILK_AR: f32 = 1077.0 / 58.0;

pub(super) const DIMMER_CYCLE: [f32; 3] = [0.92, 0.64, 0.36];

/// Interactive panel-local state for the 1987 `Sony STR-AV850` Architectural-Grid Receiver.
#[derive(Clone, Copy, Debug)]
pub struct SonyStrAv850State {
    pub input_idx: u8,
    pub surr_mode: u8,
    pub dbfb_on: bool,
    pub dbfb_boost: f32,
    pub vfd_dimmer: f32,
    pub muted: bool,
    pub speakers_a: bool,
    pub speakers_b: bool,
    pub bass_db: i8,
    pub treble_db: i8,
    pub balance_step: i8,
    pub tuner_is_am: bool,
    pub tuner_preset_idx: u8,
    pub tuner_freq_khz: u32,
    pub fm_presets_khz: [u32; 10],
    pub am_presets_khz: [u32; 10],
    pub memory_armed: bool,
    pub volume_override: Option<f32>,
}

impl Default for SonyStrAv850State {
    fn default() -> Self {
        let mut fm = [0u32; 10];
        for (i, &mhz) in STR_AV850_FM_PRESETS_MHZ.iter().enumerate() {
            fm[i] = (mhz * 1000.0).round() as u32;
        }
        Self {
            input_idx: 7, // TUNER showcasing "FM 98.7  QUARTZ LOCK  STEREO"
            surr_mode: 0,
            dbfb_on: true,
            dbfb_boost: 0.55,
            vfd_dimmer: 0.92,
            muted: false,
            speakers_a: true,
            speakers_b: false,
            bass_db: 0,
            treble_db: 0,
            balance_step: 0,
            tuner_is_am: false,
            tuner_preset_idx: 2, // FM 98.7 MHz
            tuner_freq_khz: fm[2],
            fm_presets_khz: fm,
            am_presets_khz: STR_AV850_AM_PRESETS_KHZ,
            memory_armed: false,
            volume_override: None,
        }
    }
}

impl SonyStrAv850State {
    pub fn effective_volume_norm(&self, host_input_gain_norm: f32) -> f32 {
        self.volume_override
            .unwrap_or_else(|| fin0(host_input_gain_norm))
            .clamp(0.0, 1.0)
    }

    pub fn recall_or_store_preset(&mut self, idx: u8) -> bool {
        let i = idx.min(9) as usize;
        self.input_idx = 7;
        self.tuner_preset_idx = i as u8;
        if self.memory_armed {
            self.memory_armed = false;
            if self.tuner_is_am {
                self.am_presets_khz[i] = self.tuner_freq_khz;
            } else {
                self.fm_presets_khz[i] = self.tuner_freq_khz;
            }
            return true;
        }
        self.tuner_freq_khz = if self.tuner_is_am {
            self.am_presets_khz[i]
        } else {
            self.fm_presets_khz[i]
        };
        false
    }

    pub fn toggle_tuner_band(&mut self) {
        self.input_idx = 7;
        self.tuner_is_am = !self.tuner_is_am;
        let i = self.tuner_preset_idx.min(9) as usize;
        self.tuner_freq_khz = if self.tuner_is_am {
            self.am_presets_khz[i]
        } else {
            self.fm_presets_khz[i]
        };
    }

    pub fn step_tuner_freq(&mut self, up: bool) {
        self.input_idx = 7;
        if self.tuner_is_am {
            let next = if up {
                self.tuner_freq_khz.saturating_add(10)
            } else {
                self.tuner_freq_khz.saturating_sub(10)
            };
            self.tuner_freq_khz = next.clamp(530, 1710);
        } else {
            let next = if up {
                self.tuner_freq_khz.saturating_add(200)
            } else {
                self.tuner_freq_khz.saturating_sub(200)
            };
            self.tuner_freq_khz = next.clamp(87_500, 108_000);
        }
    }

    pub fn dimmer_norm(&self) -> f32 {
        ((self.vfd_dimmer - 0.25) / 0.75).clamp(0.0, 1.0)
    }

    pub fn cycle_dimmer(&mut self) -> f32 {
        let next = if self.vfd_dimmer > 0.78 {
            DIMMER_CYCLE[1]
        } else if self.vfd_dimmer > 0.50 {
            DIMMER_CYCLE[2]
        } else {
            DIMMER_CYCLE[0]
        };
        self.vfd_dimmer = next;
        next
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("av850_surround_mode", PresetParamValue::Choice(i)) => {
                    self.surr_mode = (i as u8).min(3);
                }
                ("av850_dbfb_boost", PresetParamValue::Float(v)) => {
                    self.dbfb_boost = fin0(v).clamp(0.0, 1.0);
                }
                ("av850_vfd_dimmer", PresetParamValue::Float(v)) => {
                    self.vfd_dimmer = fin0(v).clamp(0.25, 1.0);
                }
                _ => {}
            }
        }
    }
}

/// Complete pixel-snapped `1140 : 384` rectilinear architectural-grid layout for `hw-str-av850`.
/// Clamps compact mobile (`390 x 844`) and minimum (`320 x 200`) bounds cleanly with zero overlap.
#[derive(Clone, Copy, Debug)]
pub struct SonyStrAv850Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub header_rule_y: f32,
    pub left_col_x1: f32,
    pub right_col_x0: f32,
    pub vfd_split_y: f32,
    pub keypad_split_y: f32,
    pub lower_proc_split_x: f32,
    pub left_seams: [f32; 3],
    pub deck_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub sony_emblem_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    pub vol_led_bar_rect: [f32; 4],
    /// `0=POWER, 1..=2=SPK A/B, 3..=4=BASS-/+, 5..=6=TREBLE-/+, 7..=8=BAL L/R,`
    /// `9..=18=KEY 1..9/0, 19=MEMORY, 20=FM/AM, 21..=22=TUNING-/+,`
    /// `23..=30=8 AV INPUTS, 31=SURROUND, 32=DBFB, 33=MUTING, 34=DISPLAY,`
    /// `35=VOLUME UP, 36=VOLUME DOWN`.
    pub buttons: [[f32; 4]; 37],
}

impl SonyStrAv850Layout {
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
                left_col_x1: 0.0,
                right_col_x0: 0.0,
                vfd_split_y: 0.0,
                keypad_split_y: 0.0,
                lower_proc_split_x: 0.0,
                left_seams: [0.0; 3],
                deck_rect: [0.0, 0.0, w, h],
                vfd_bezel_rect: [0.0, 0.0, w, h],
                vfd_rect: [0.0, 0.0, w, h],
                sony_emblem_rect: [0.0; 4],
                model_decal_rect: [0.0; 4],
                phones_jack: [0.0; 4],
                vol_led_bar_rect: [0.0; 4],
                buttons: [[0.0; 4]; 37],
            };
        }

        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.80).min(avail_h - 28.0).max(96.0);
        let scale = (max_w / STR_AV850_DECK_REF_W).min(max_h / STR_AV850_DECK_REF_H);
        let deck_w = (STR_AV850_DECK_REF_W * scale).round();
        let deck_h = (STR_AV850_DECK_REF_H * scale).round();
        let rx = ((w - deck_w) * 0.5).round();
        let ry = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 12.0);
        let s = deck_w / STR_AV850_DECK_REF_W;

        let header_rule_y = (ry + 48.0 * s).round();
        let left_col_x1 = (rx + 178.0 * s).round();
        let right_col_x0 = (rx + 936.0 * s).round();
        let vfd_split_y = (ry + 212.0 * s).round();
        let keypad_split_y = (ry + 270.0 * s).round();
        let lower_proc_split_x = (rx + 684.0 * s).round();
        let left_seams = [
            (ry + 104.0 * s).round(),
            (ry + 164.0 * s).round(),
            (ry + 314.0 * s).round(),
        ];

        let b_rect = |x0: f32, y0: f32, x1: f32, y1: f32| -> [f32; 4] {
            let lx0 = (rx + x0 * s).round();
            let ly0 = (ry + y0 * s).round();
            let lx1 = (rx + x1 * s).round().max(lx0 + 2.0);
            let ly1 = (ry + y1 * s).round().max(ly0 + 2.0);
            [lx0, ly0, lx1, ly1]
        };

        let mut buttons = [[0.0_f32; 4]; 37];
        // Left column: POWER, SPEAKERS A/B, BASS -/+, TREBLE -/+, BALANCE L/R.
        buttons[0] = b_rect(20.0, 60.0, 160.0, 92.0);
        buttons[1] = b_rect(20.0, 122.0, 86.0, 152.0);
        buttons[2] = b_rect(94.0, 122.0, 160.0, 152.0);
        buttons[3] = b_rect(20.0, 184.0, 86.0, 212.0);
        buttons[4] = b_rect(94.0, 184.0, 160.0, 212.0);
        buttons[5] = b_rect(20.0, 230.0, 86.0, 258.0);
        buttons[6] = b_rect(94.0, 230.0, 160.0, 258.0);
        buttons[7] = b_rect(20.0, 276.0, 86.0, 304.0);
        buttons[8] = b_rect(94.0, 276.0, 160.0, 304.0);

        // Center row 1: 10-key Direct Access Quartz preset pad + MEMORY + FM/AM + TUNING -/+.
        for i in 0..10 {
            let x0 = 190.0 + i as f32 * 46.0;
            buttons[9 + i] = b_rect(x0, 226.0, x0 + 40.0, 258.0);
        }
        buttons[19] = b_rect(656.0, 226.0, 718.0, 258.0);
        buttons[20] = b_rect(725.0, 226.0, 787.0, 258.0);
        buttons[21] = b_rect(795.0, 226.0, 856.0, 258.0);
        buttons[22] = b_rect(863.0, 226.0, 924.0, 258.0);

        // Center row 2: 8 AV input selector tiles + 4 acoustic processing tiles.
        for i in 0..8 {
            let x0 = 190.0 + i as f32 * 61.0;
            buttons[23 + i] = b_rect(x0, 294.0, x0 + 55.0, 354.0);
        }
        for i in 0..4 {
            let x0 = 694.0 + i as f32 * 59.0;
            buttons[31 + i] = b_rect(x0, 294.0, x0 + 53.0, 354.0);
        }

        // Right column: twin Electronic VOLUME rocker plates (no rotary volume knob).
        buttons[35] = b_rect(950.0, 100.0, 1120.0, 224.0);
        buttons[36] = b_rect(950.0, 232.0, 1120.0, 354.0);

        // Strictly clamp VFD bezel & cutout inside architectural grid lines (safe even at 320x200 / 390x844).
        let bx0 = (rx + 190.0 * s).round().max(left_col_x1 + 1.0);
        let by0 = (ry + 58.0 * s).round().max(header_rule_y + 1.0);
        let bx1 = (rx + 924.0 * s).round().min(right_col_x0 - 1.0).max(bx0 + 16.0);
        let by1 = (ry + 202.0 * s).round().min(vfd_split_y - 1.0).min(buttons[9][1] - 2.0).max(by0 + 12.0);
        let bw = bx1 - bx0;
        let bh = by1 - by0;
        let pad = (6.0 * s).round().clamp(1.0, (bw.min(bh) * 0.14).floor().max(1.0));
        let vfd_bezel_rect = [bx0, by0, bw, bh];
        let vfd_rect = [
            bx0 + pad,
            by0 + pad,
            (bw - 2.0 * pad).max(8.0),
            (bh - 2.0 * pad).max(6.0),
        ];

        let header_cy = (ry + 24.0 * s).round();
        let sony_h = (20.0 * s).round().max(4.0);
        let sony_w = sony_h * SONY_WORDMARK_AR;
        let mod_h = (18.5 * s).round().max(4.0);
        let mod_w = mod_h * SONY_STR_AV850_SILK_AR;

        let vol_bar = b_rect(950.0, 76.0, 1120.0, 90.0);
        let phones_jack = [
            (rx + 48.0 * s).round(),
            (ry + 344.0 * s).round(),
            (13.5 * s).max(3.5),
            0.0,
        ];

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            scale,
            unit_s: s,
            header_rule_y,
            left_col_x1,
            right_col_x0,
            vfd_split_y,
            keypad_split_y,
            lower_proc_split_x,
            left_seams,
            deck_rect: [rx, ry, deck_w, deck_h],
            vfd_bezel_rect,
            vfd_rect,
            sony_emblem_rect: [(rx + 22.0 * s).round(), (header_cy - sony_h * 0.5).round(), sony_w, sony_h],
            model_decal_rect: [(rx + deck_w - 22.0 * s - mod_w).round(), (header_cy - mod_h * 0.5).round(), mod_w, mod_h],
            phones_jack,
            vol_led_bar_rect: [vol_bar[0], vol_bar[1], vol_bar[2] - vol_bar[0], vol_bar[3] - vol_bar[1]],
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.vfd_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.vfd_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        self.buttons
            .iter()
            .position(|b| px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3])
    }

    pub fn hit_test_vfd(&self, px: f32, py: f32) -> bool {
        let v = self.vfd_rect;
        self.is_faceplate_2d && px >= v[0] && px <= v[0] + v[2] && py >= v[1] && py <= v[1] + v[3]
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SonyStrAv850Uniform {
    pub canvas_and_mode: [f32; 4],
    pub deck_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub grid_seams_a: [f32; 4], // [header_rule_y, left_col_x1, right_col_x0, unit_s]
    pub grid_seams_b: [f32; 4], // [vfd_split_y, keypad_split_y, lower_proc_split_x, vol_norm]
    pub left_seams: [f32; 4],   // [left_y0, left_y1, left_y2, dimmer_gain]
    pub sony_emblem_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    pub vol_led_bar_rect: [f32; 4],
    pub hover_and_flags: [f32; 4], // [hovered_btn, muted_01, dbfb_on_01, surr_on_01]
    pub buttons: [[f32; 4]; 37],
    pub btn_states: [[f32; 4]; 37],
    pub cavity_radiance: [[f32; 4]; 4],
}

impl Default for SonyStrAv850Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}
