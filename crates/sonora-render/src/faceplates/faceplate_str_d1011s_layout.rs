use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_str_d1011s::{
    STR_D1011S_AM_PRESETS_KHZ, STR_D1011S_FM_PRESETS_MHZ,
};

pub const STR_D1011S_DECK_REF_W: f32 = 1140.0;
pub const STR_D1011S_DECK_REF_H: f32 = 396.0;
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_STR_D1011S_SILK_AR: f32 = 1080.0 / 58.0;

pub(super) const DIMMER_CYCLE: [f32; 3] = [0.92, 0.64, 0.36];
pub(super) const DELAY_CYCLE: [u8; 3] = [15, 20, 30];

/// Interactive panel-local state for the 1993 `Sony STR-D1011S` Dolby Pro-Logic AV Receiver.
#[derive(Clone, Copy, Debug)]
pub struct SonyStrD1011SState {
    pub input_idx: u8,
    pub pro_logic_mode: u8,
    pub dbfb_mode: u8,
    pub dbfb_level: f32,
    pub vfd_dimmer: f32,
    pub muted: bool,
    pub speakers_a: bool,
    pub speakers_b: bool,
    pub bass_db: f32,
    pub treble_db: f32,
    pub balance: f32,
    pub delay_ms: u8,
    pub rear_level_db: i8,
    pub test_tone: bool,
    pub tuner_is_am: bool,
    pub tuner_preset_idx: u8,
    pub tuner_freq_khz: u32,
    pub fm_presets_khz: [u32; 10],
    pub am_presets_khz: [u32; 10],
    pub memory_armed: bool,
    pub volume_override: Option<f32>,
    pub servo_vol_pos: f32,
    pub servo_vol_vel: f32,
    pub servo_initialized: bool,
}

impl Default for SonyStrD1011SState {
    fn default() -> Self {
        let mut fm = [0u32; 10];
        for (i, &mhz) in STR_D1011S_FM_PRESETS_MHZ.iter().enumerate() {
            fm[i] = (mhz * 1000.0).round() as u32;
        }
        Self {
            input_idx: 3, // CD showcasing live 9-band VFD + WASAPI stream readout
            pro_logic_mode: 1, // PRO LOGIC NORMAL
            dbfb_mode: 1, // LOW
            dbfb_level: 0.50,
            vfd_dimmer: 0.92,
            muted: false,
            speakers_a: true,
            speakers_b: false,
            bass_db: 0.0,
            treble_db: 0.0,
            balance: 0.0,
            delay_ms: 20,
            rear_level_db: 0,
            test_tone: false,
            tuner_is_am: false,
            tuner_preset_idx: 2,
            tuner_freq_khz: fm[2],
            fm_presets_khz: fm,
            am_presets_khz: STR_D1011S_AM_PRESETS_KHZ,
            memory_armed: false,
            volume_override: None,
            servo_vol_pos: 0.0,
            servo_vol_vel: 0.0,
            servo_initialized: false,
        }
    }
}

impl SonyStrD1011SState {
    pub fn target_volume_norm(&self, host_input_gain_norm: f32) -> f32 {
        self.volume_override
            .unwrap_or_else(|| fin0(host_input_gain_norm))
            .clamp(0.0, 1.0)
    }

    /// Critically-damped second-order servo inertia tracking `MASTER VOLUME`.
    /// Snaps on cold init (zero drift in Gate C) and during direct manual drag.
    pub fn step_servo(&mut self, target_vol: f32, dt_sec: f32, is_manual_drag: bool) {
        let tgt = fin0(target_vol).clamp(0.0, 1.0);
        if !self.servo_initialized || is_manual_drag {
            self.servo_vol_pos = tgt;
            self.servo_vol_vel = 0.0;
            self.servo_initialized = true;
            return;
        }
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        if dt <= 1.0e-6 {
            return;
        }
        let omega = 18.0_f32;
        let h = dt * 0.25;
        let mut pos = self.servo_vol_pos;
        let mut vel = self.servo_vol_vel;
        for _ in 0..4 {
            let acc = omega * omega * (tgt - pos) - 2.0 * omega * vel;
            vel += acc * h;
            pos = (pos + vel * h).clamp(0.0, 1.0);
        }
        if (tgt - pos).abs() < 1.0e-4 && vel.abs() < 1.0e-4 {
            self.servo_vol_pos = tgt;
            self.servo_vol_vel = 0.0;
        } else {
            self.servo_vol_pos = pos;
            self.servo_vol_vel = vel;
        }
    }

    pub fn tone_norm(&self, idx: usize) -> f32 {
        match idx {
            0 => ((self.bass_db + 10.0) / 20.0).clamp(0.0, 1.0),
            1 => ((self.treble_db + 10.0) / 20.0).clamp(0.0, 1.0),
            _ => ((self.balance + 1.0) * 0.5).clamp(0.0, 1.0),
        }
    }

    pub fn set_tone_norm(&mut self, idx: usize, norm: f32) {
        let n = fin0(norm).clamp(0.0, 1.0);
        match idx {
            0 => self.bass_db = (n * 20.0 - 10.0).round().clamp(-10.0, 10.0),
            1 => self.treble_db = (n * 20.0 - 10.0).round().clamp(-10.0, 10.0),
            _ => self.balance = ((n * 2.0 - 1.0) * 10.0).round() / 10.0,
        }
    }

    pub fn recall_or_store_preset(&mut self, idx: u8) -> bool {
        let i = idx.min(9) as usize;
        self.input_idx = 6;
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
        self.input_idx = 6;
        self.tuner_is_am = !self.tuner_is_am;
        let i = self.tuner_preset_idx.min(9) as usize;
        self.tuner_freq_khz = if self.tuner_is_am {
            self.am_presets_khz[i]
        } else {
            self.fm_presets_khz[i]
        };
    }

    pub fn step_tuner_freq(&mut self, up: bool) {
        self.input_idx = 6;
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

    pub fn cycle_center_mode(&mut self) {
        self.pro_logic_mode = match self.pro_logic_mode {
            1 => 2,
            2 => 3,
            3 => 4,
            _ => 1,
        };
    }

    pub fn cycle_delay(&mut self) {
        self.delay_ms = match self.delay_ms {
            15 => DELAY_CYCLE[1],
            20 => DELAY_CYCLE[2],
            _ => DELAY_CYCLE[0],
        };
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
                ("d1011s_pro_logic", PresetParamValue::Choice(i)) => {
                    self.pro_logic_mode = (i as u8).min(6);
                }
                ("d1011s_dbfb_level", PresetParamValue::Float(v)) => {
                    self.dbfb_level = fin0(v).clamp(0.0, 1.0);
                }
                ("d1011s_vfd_dimmer", PresetParamValue::Float(v)) => {
                    self.vfd_dimmer = fin0(v).clamp(0.25, 1.0);
                }
                _ => {}
            }
        }
    }
}

/// Pixel-snapped `1140 : 396` sculpted rounded-charcoal layout for `hw-sony-str-d1011s`.
/// Guarantees zero button/knob/VFD overlap from `(320, 200)` and `(390, 844)` through `(5120, 2160)`.
#[derive(Clone, Copy, Debug)]
pub struct SonyStrD1011SLayout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub brow_arch_y: f32,
    pub ledge_y: f32,
    pub left_split_x: f32,
    pub right_split_x: f32,
    pub deck_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub sony_emblem_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    /// `[cx, cy, radius, val_norm]` for `0=BASS`, `1=TREBLE`, `2=BALANCE`, `3=MASTER VOLUME (96px dia)`.
    pub knobs: [[f32; 4]; 4],
    /// `0=POWER, 1..=3=SPEAKERS A/B/OFF, 4..=7=DELAY/CENTER/REAR/TEST, 8..=12=FM-AM/TUN-/TUN+/MEM/DISP,`
    /// `13..=22=1..9/0, 23=SURROUND MODE, 24=DBFB, 25..=32=8 INPUTS, 33=MUTING`.
    pub buttons: [[f32; 4]; 34],
}

impl SonyStrD1011SLayout {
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
                brow_arch_y: 0.0,
                ledge_y: 0.0,
                left_split_x: 0.0,
                right_split_x: 0.0,
                deck_rect: [0.0, 0.0, w, h],
                vfd_bezel_rect: [0.0, 0.0, w, h],
                vfd_rect: [0.0, 0.0, w, h],
                sony_emblem_rect: [0.0; 4],
                model_decal_rect: [0.0; 4],
                phones_jack: [0.0; 4],
                knobs: [[0.0; 4]; 4],
                buttons: [[0.0; 4]; 34],
            };
        }

        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.80).min(avail_h - 28.0).max(96.0);
        let scale = (max_w / STR_D1011S_DECK_REF_W).min(max_h / STR_D1011S_DECK_REF_H);
        let deck_w = (STR_D1011S_DECK_REF_W * scale).round();
        let deck_h = (STR_D1011S_DECK_REF_H * scale).round();
        let rx = ((w - deck_w) * 0.5).round();
        let ry = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 12.0);
        let s = deck_w / STR_D1011S_DECK_REF_W;

        let brow_arch_y = (ry + 52.0 * s).round();
        let ledge_y = (ry + 284.0 * s).round();
        let left_split_x = (rx + 220.0 * s).round();
        let right_split_x = (rx + 934.0 * s).round();

        let b_rect = |x0: f32, y0: f32, x1: f32, y1: f32| -> [f32; 4] {
            let lx0 = (rx + x0 * s).round();
            let ly0 = (ry + y0 * s).round();
            let lx1 = (rx + x1 * s).round().max(lx0 + 2.0);
            let ly1 = (ry + y1 * s).round().max(ly0 + 2.0);
            [lx0, ly0, lx1, ly1]
        };

        let mut buttons = [[0.0_f32; 4]; 34];
        // Left section: soft-beveled POWER & SPEAKERS A/B/OFF.
        buttons[0] = b_rect(22.0, 64.0, 122.0, 96.0);
        buttons[1] = b_rect(22.0, 118.0, 80.0, 146.0);
        buttons[2] = b_rect(86.0, 118.0, 144.0, 146.0);
        buttons[3] = b_rect(150.0, 118.0, 208.0, 146.0);

        // Surround setup row + tuner utility keys.
        buttons[4] = b_rect(230.0, 210.0, 298.0, 236.0);
        buttons[5] = b_rect(304.0, 210.0, 372.0, 236.0);
        buttons[6] = b_rect(378.0, 210.0, 446.0, 236.0);
        buttons[7] = b_rect(452.0, 210.0, 520.0, 236.0);
        buttons[8] = b_rect(542.0, 210.0, 614.0, 236.0);
        buttons[9] = b_rect(620.0, 210.0, 692.0, 236.0);
        buttons[10] = b_rect(698.0, 210.0, 770.0, 236.0);
        buttons[11] = b_rect(776.0, 210.0, 848.0, 236.0);
        buttons[12] = b_rect(854.0, 210.0, 926.0, 236.0);

        // 10-key Quartz tuner preset bank + SURROUND MODE + DBFB.
        for i in 0..10 {
            let x0 = 230.0 + i as f32 * 48.0;
            buttons[13 + i] = b_rect(x0, 246.0, x0 + 42.0, 272.0);
        }
        buttons[23] = b_rect(720.0, 246.0, 820.0, 272.0);
        buttons[24] = b_rect(826.0, 246.0, 926.0, 272.0);

        // Lower sculpted pill-bevel source selector row (8 inputs, LED pip above each).
        for i in 0..8 {
            let x0 = 230.0 + i as f32 * 88.0;
            buttons[25 + i] = b_rect(x0, 316.0, x0 + 80.0, 362.0);
        }
        // Right MUTING bar below motorized volume cylinder.
        buttons[33] = b_rect(976.0, 316.0, 1094.0, 356.0);

        let knobs = [
            [(rx + 48.0 * s).round(), (ry + 214.0 * s).round(), (18.0 * s).max(4.5), 0.5],
            [(rx + 114.0 * s).round(), (ry + 214.0 * s).round(), (18.0 * s).max(4.5), 0.5],
            [(rx + 180.0 * s).round(), (ry + 214.0 * s).round(), (18.0 * s).max(4.5), 0.5],
            [(rx + 1035.0 * s).round(), (ry + 182.0 * s).round(), (48.0 * s).max(12.0), 0.5],
        ];

        // Center smoked-acrylic VFD bezel strictly bounded inside brow, left/right splits, and surround row.
        let bx0 = (rx + 230.0 * s).round().max(left_split_x + 2.0);
        let by0 = (ry + 58.0 * s).round().max(brow_arch_y + 2.0);
        let bx1 = (rx + 926.0 * s).round().min(right_split_x - 2.0).max(bx0 + 16.0);
        let by1 = (ry + 196.0 * s).round().min(buttons[4][1] - 3.0).max(by0 + 12.0);
        let (bw, bh) = (bx1 - bx0, by1 - by0);
        let pad = (6.0 * s).round().clamp(1.0, (bw.min(bh) * 0.14).floor().max(1.0));

        let header_cy = (ry + 26.0 * s).round();
        let sony_h = (20.0 * s).round().max(4.0);
        let sony_w = sony_h * SONY_WORDMARK_AR;
        let mod_h = (18.0 * s).round().max(4.0);
        let mod_w = mod_h * SONY_STR_D1011S_SILK_AR;

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            scale,
            unit_s: s,
            brow_arch_y,
            ledge_y,
            left_split_x,
            right_split_x,
            deck_rect: [rx, ry, deck_w, deck_h],
            vfd_bezel_rect: [bx0, by0, bw, bh],
            vfd_rect: [bx0 + pad, by0 + pad, (bw - 2.0 * pad).max(8.0), (bh - 2.0 * pad).max(6.0)],
            sony_emblem_rect: [(rx + 24.0 * s).round(), (header_cy - sony_h * 0.5).round(), sony_w, sony_h],
            model_decal_rect: [(rx + deck_w - 24.0 * s - mod_w).round(), (header_cy - mod_h * 0.5).round(), mod_w, mod_h],
            phones_jack: [(rx + 52.0 * s).round(), (ry + 338.0 * s).round(), (13.5 * s).max(3.5), 0.0],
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
            dx * dx + dy * dy <= (k[2] + 5.0 * self.unit_s).powi(2)
        })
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
pub struct SonyStrD1011SUniform {
    pub canvas_and_mode: [f32; 4],
    pub deck_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub seams_and_scale: [f32; 4], // [brow_arch_y, ledge_y, left_split_x, right_split_x]
    pub sony_emblem_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    pub hover_and_scale: [f32; 4], // [hovered_btn, hovered_knob, unit_s, dimmer_gain]
    pub flags: [f32; 4],           // [muted_01, dbfb_mode, pro_logic_on_01, selected_input]
    pub knobs: [[f32; 4]; 4],
    pub buttons: [[f32; 4]; 34],
    pub btn_states: [[f32; 4]; 34],
    pub cavity_radiance: [[f32; 4]; 4],
}

impl Default for SonyStrD1011SUniform {
    fn default() -> Self {
        Self::zeroed()
    }
}
