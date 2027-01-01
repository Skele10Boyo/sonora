use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_car_sony_xe744::{
    XE744_FACTORY_CURVES_9, XE744_NUM_BANDS,
};

/// Authentic 1993 Sony XE-744 1-DIN (`178 x 50 mm`) reference silhouette.
pub const XE744_DECK_REF_W: f32 = 1068.0;
pub const XE744_DECK_REF_H: f32 = 308.0;
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_XE744_MODEL_SILK_AR: f32 = 1059.0 / 65.0;

pub const XE744_DIMMER_CYCLE: [f32; 3] = [0.92, 0.62, 0.36];

/// Interactive panel-local state for `car-sony-xe744` (`1993 Sony XE-744 1-DIN Synthesized EQ`).
#[derive(Clone, Copy, Debug)]
pub struct SonyXe744State {
    /// `0 = ON`, `1 = ATT (-20 dB)`, `2 = OFF`.
    pub pwr_att_mode: u8,
    /// `0 = F+R`, `1 = FRONT`, `2 = REAR`, `3 = OFF`.
    pub eq_routing: u8,
    /// `0 = OFF`, `1 = 70 Hz`, `2 = 100 Hz`, `3 = 150 Hz`.
    pub sub_lpf: u8,
    /// `0 = BAR+PEAK`, `1 = MIRROR`, `2 = VALLEY`, `3 = EQ+RTA`.
    pub disp_pattern: u8,
    pub illum_dimmer: f32,
    /// `0 = POPS`, `1 = ROCK`, `2 = JAZZ`, `3 = VOCAL`, `4 = USER 1`, `5 = USER 2`, `6 = FLAT`.
    pub preset_idx: u8,
    pub user_curves_9: [[f32; XE744_NUM_BANDS]; 2],
    pub eq_9_db: [f32; XE744_NUM_BANDS],
    pub selected_band: u8,
    pub memory_armed: bool,
    pub sub_level: f32,
    pub input_override: Option<f32>,
}

impl Default for SonyXe744State {
    fn default() -> Self {
        Self {
            pwr_att_mode: 0,
            eq_routing: 0,
            sub_lpf: 1, // 70 Hz (-18 dB/oct) default matching SONY_XE744_PARAMS
            disp_pattern: 0,
            illum_dimmer: 0.92,
            preset_idx: 0, // POPS
            user_curves_9: [XE744_FACTORY_CURVES_9[4], XE744_FACTORY_CURVES_9[5]],
            eq_9_db: XE744_FACTORY_CURVES_9[0],
            selected_band: 4, // 1k Hz
            memory_armed: false,
            sub_level: 0.72,
            input_override: None,
        }
    }
}

impl SonyXe744State {
    pub fn effective_input_norm(&self, host_input_gain_norm: f32) -> f32 {
        self.input_override
            .unwrap_or_else(|| fin0(host_input_gain_norm))
            .clamp(0.0, 1.0)
    }

    pub fn dimmer_norm(&self) -> f32 {
        ((self.illum_dimmer - 0.25) / 0.75).clamp(0.0, 1.0)
    }

    pub fn cycle_pwr_att(&mut self) -> u8 {
        self.pwr_att_mode = (self.pwr_att_mode + 1) % 3;
        self.pwr_att_mode
    }

    pub fn cycle_eq_routing(&mut self) -> u8 {
        self.eq_routing = (self.eq_routing + 1) % 4;
        self.eq_routing
    }

    pub fn cycle_sub_lpf(&mut self) -> u8 {
        self.sub_lpf = (self.sub_lpf + 1) % 4;
        self.sub_lpf
    }

    pub fn cycle_disp_pattern(&mut self) -> u8 {
        self.disp_pattern = (self.disp_pattern + 1) % 4;
        self.disp_pattern
    }

    pub fn cycle_dimmer(&mut self) -> f32 {
        self.illum_dimmer = if self.illum_dimmer > 0.76 {
            XE744_DIMMER_CYCLE[1]
        } else if self.illum_dimmer > 0.48 {
            XE744_DIMMER_CYCLE[2]
        } else {
            XE744_DIMMER_CYCLE[0]
        };
        self.illum_dimmer
    }

    pub fn step_band(&mut self, delta: i32) -> u8 {
        let next = (self.selected_band as i32 + delta).rem_euclid(XE744_NUM_BANDS as i32);
        self.selected_band = next as u8;
        self.selected_band
    }

    pub fn nudge_selected_db(&mut self, delta_db: f32) -> f32 {
        let i = self.selected_band.min((XE744_NUM_BANDS - 1) as u8) as usize;
        self.eq_9_db[i] = (fin0(self.eq_9_db[i]) + fin0(delta_db)).clamp(-12.0, 12.0);
        if self.eq_routing == 3 {
            self.eq_routing = 0;
        }
        self.eq_9_db[i]
    }

    pub fn press_preset_or_user(&mut self, idx: u8) -> (bool, u8) {
        let p = idx.min(5);
        if self.memory_armed && (p == 4 || p == 5) {
            self.user_curves_9[(p - 4) as usize] = self.eq_9_db;
            self.preset_idx = p;
            self.memory_armed = false;
            return (true, p);
        }
        self.memory_armed = false;
        self.preset_idx = p;
        self.eq_9_db = if p < 4 {
            XE744_FACTORY_CURVES_9[p as usize]
        } else {
            self.user_curves_9[(p - 4) as usize]
        };
        if self.eq_routing == 3 {
            self.eq_routing = 0;
        }
        (false, p)
    }

    /// Clicking `MEMORY / FLAT` flattens to `FLAT` when non-flat, or toggles `MEM ARM` when flat.
    pub fn press_memory_or_flat(&mut self) -> bool {
        let is_flat = self.eq_9_db.iter().all(|&g| g.abs() < 1.0e-3);
        if is_flat {
            self.memory_armed = !self.memory_armed;
        } else {
            self.eq_9_db = [0.0; XE744_NUM_BANDS];
            self.preset_idx = 6;
            self.memory_armed = false;
        }
        self.memory_armed
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("xe744_disp_pattern", PresetParamValue::Choice(i)) => {
                    self.disp_pattern = (i as u8).min(3);
                }
                ("xe744_sub_lpf", PresetParamValue::Choice(i)) => {
                    self.sub_lpf = (i as u8).min(3);
                }
                ("xe744_illum_dimmer", PresetParamValue::Float(v)) => {
                    self.illum_dimmer = fin0(v).clamp(0.25, 1.0);
                }
                _ => {}
            }
        }
    }
}

/// Deterministic integer-snapped `1068 : 308` 1-DIN layout for `car-sony-xe744`.
/// Strictly zero control/VFD overlap from compact mobile `390 x 844` up to `5120 x 2160`.
#[derive(Clone, Copy, Debug)]
pub struct SonyXe744Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub inner_bezel_rect: [f32; 4],
    pub latch_rect: [f32; 4],
    pub sony_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub rocker_housing_rect: [f32; 4],
    /// `[cx, cy, r, norm]`: `[0] = SUB LEVEL`, `[1] = INPUT / FADER`.
    pub knobs: [[f32; 4]; 2],
    /// `0=PWR/ATT, 1=EQ, 2=SUB LPF, 3=DISP/SENS, 4=DIMMER,`
    /// `5=1 POPS, 6=2 ROCK, 7=3 JAZZ, 8=4 VOCAL, 9=USER 1, 10=USER 2, 11=MEM/FLAT,`
    /// `12=LEVEL +, 13=LEVEL -, 14=BAND <, 15=BAND >`.
    pub buttons: [[f32; 4]; 16],
}

impl SonyXe744Layout {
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
                unit_s: 1.0,
                deck_rect: [0.0, 0.0, w, h],
                inner_bezel_rect: [0.0, 0.0, w, h],
                latch_rect: [0.0; 4],
                sony_badge_rect: [0.0; 4],
                model_silk_rect: [0.0; 4],
                vfd_bezel_rect: [0.0, 0.0, w, h],
                vfd_rect: [0.0, 0.0, w, h],
                rocker_housing_rect: [0.0; 4],
                knobs: [[0.0; 4]; 2],
                buttons: [[0.0; 4]; 16],
            };
        }

        let max_w = (w * 0.92).min((w - 24.0).max(240.0)).max(240.0);
        let h_frac = if avail_h < 460.0 {
            0.84
        } else if w / avail_h > 2.6 {
            0.405
        } else {
            0.470
        };
        let max_h = (avail_h * h_frac).min((avail_h - 24.0).max(96.0)).max(96.0);
        let scale = (max_w / XE744_DECK_REF_W).min(max_h / XE744_DECK_REF_H);
        let dw = (XE744_DECK_REF_W * scale).round().max(160.0);
        let dh = (XE744_DECK_REF_H * scale).round().max(72.0);
        let dx = ((w - dw) * 0.5).round();
        let dy = (inset + (avail_h - dh) * 0.50).round().max(inset + 10.0);
        let s = dw / XE744_DECK_REF_W;

        let r = |x: f32, y: f32, rw: f32, rh: f32| -> [f32; 4] {
            [
                (dx + x * s).round(),
                (dy + y * s).round(),
                (rw * s).round(),
                (rh * s).round(),
            ]
        };
        let mb = |x0: f32, y0: f32, x1: f32, y1: f32| -> [f32; 4] {
            [
                (dx + x0 * s).round(),
                (dy + y0 * s).round(),
                (dx + x1 * s).round(),
                (dy + y1 * s).round(),
            ]
        };

        let sony_h = (18.5 * s).round().max(6.0);
        let sony_w = (sony_h * SONY_WORDMARK_AR).round();
        let model_h = (19.5 * s).round().max(6.0);
        let model_w = (model_h * SONY_XE744_MODEL_SILK_AR).round();

        // Lower 7-key genre/memory row spanning x: 196..744 (`7 * 72 + 6 * 7.33 = 548`).
        let mut buttons = [[0.0_f32; 4]; 16];
        buttons[0] = mb(32.0, 54.0, 182.0, 90.0);   // PWR / ATT
        buttons[1] = mb(32.0, 98.0, 182.0, 134.0);  // EQ
        buttons[2] = mb(32.0, 142.0, 182.0, 178.0); // SUB LPF
        buttons[3] = mb(32.0, 186.0, 182.0, 222.0); // DISP / SENS
        buttons[4] = mb(32.0, 240.0, 182.0, 282.0); // DIMMER
        for i in 0..7 {
            let x0 = 196.0 + i as f32 * 79.0;
            buttons[5 + i] = mb(x0, 240.0, x0 + 72.0, 282.0);
        }
        // Sculpted 4-way synthesized tuning pad (`rocker_housing_rect = r(836, 82, 132, 132)`).
        buttons[12] = mb(874.0, 82.0, 930.0, 122.0);  // LEVEL +
        buttons[13] = mb(874.0, 174.0, 930.0, 214.0); // LEVEL -
        buttons[14] = mb(836.0, 126.0, 876.0, 170.0); // BAND <
        buttons[15] = mb(928.0, 126.0, 968.0, 170.0); // BAND >

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            unit_s: s,
            deck_rect: [dx, dy, dw, dh],
            inner_bezel_rect: r(14.0, 12.0, 1040.0, 284.0),
            latch_rect: r(1038.0, 24.0, 12.0, 28.0),
            sony_badge_rect: [(dx + 32.0 * s).round(), (dy + 21.0 * s).round(), sony_w, sony_h],
            model_silk_rect: [
                (dx + 1028.0 * s - model_w).round(),
                (dy + 20.5 * s).round(),
                model_w,
                model_h,
            ],
            vfd_bezel_rect: r(196.0, 52.0, 548.0, 176.0),
            vfd_rect: r(204.0, 59.0, 532.0, 162.0),
            rocker_housing_rect: r(836.0, 82.0, 132.0, 132.0),
            knobs: [
                [(dx + 792.0 * s).round(), (dy + 148.0 * s).round(), (26.0 * s).round().max(8.0), 0.72],
                [(dx + 1012.0 * s).round(), (dy + 148.0 * s).round(), (26.0 * s).round().max(8.0), 0.50],
            ],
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
        for (i, k) in self.knobs.iter().enumerate() {
            let (dx, dy) = (px - k[0], py - k[1]);
            let r = k[2] + 6.0 * self.unit_s;
            if dx * dx + dy * dy <= r * r {
                return Some(i);
            }
        }
        None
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
        if !self.is_faceplate_2d {
            return false;
        }
        let v = self.vfd_bezel_rect;
        px >= v[0] && px <= v[0] + v[2] && py >= v[1] && py <= v[1] + v[3]
    }
}

/// 16-byte-aligned uniform buffer for `faceplate_sony_xe744.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct SonyXe744Uniform {
    pub canvas_and_mode: [f32; 4], // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    pub deck_rect: [f32; 4],
    pub inner_bezel_rect: [f32; 4],
    pub latch_rect: [f32; 4],
    pub sony_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub rocker_housing_rect: [f32; 4],
    /// `[unit_s, illum_dimmer, pwr_att_mode, avg_radiosity]`.
    pub optics: [f32; 4],
    /// `[hovered_btn, hovered_knob, memory_armed_01, sub_lpf]`.
    pub interact: [f32; 4],
    pub knobs: [[f32; 4]; 2],
    pub buttons: [[f32; 4]; 16],
    /// `[active_01, r, g, b]` per front-panel button.
    pub btn_states: [[f32; 4]; 16],
    pub cavity_radiance: [[f32; 4]; 4],
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rects_overlap(a: [f32; 4], b: [f32; 4]) -> bool {
        a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
    }

    fn xywh_to_xyxy(r: [f32; 4]) -> [f32; 4] {
        [r[0], r[1], r[0] + r[2], r[1] + r[3]]
    }

    #[test]
    fn xe744_layout_has_zero_control_vfd_overlap_across_mobile_to_5k() {
        for (w, h) in [
            (390, 844),
            (1120, 320),
            (1280, 720),
            (1920, 1080),
            (5120, 420),
            (5120, 1440),
            (5120, 2160),
        ] {
            let l = SonyXe744Layout::compute(w, h, 48.0, PresentationMode::FrontFaceplate2D);
            let vfd_b = xywh_to_xyxy(l.vfd_bezel_rect);
            let vfd_i = xywh_to_xyxy(l.vfd_rect);
            assert!(
                vfd_i[0] >= vfd_b[0] && vfd_i[1] >= vfd_b[1] && vfd_i[2] <= vfd_b[2] && vfd_i[3] <= vfd_b[3],
                "{w}x{h}: vfd_rect escaped vfd_bezel_rect ({vfd_i:?} vs {vfd_b:?})"
            );
            for (i, &bi) in l.buttons.iter().enumerate() {
                assert!(bi[2] > bi[0] && bi[3] > bi[1], "{w}x{h}: degenerate btn {i}");
                assert!(!rects_overlap(bi, vfd_b), "{w}x{h}: btn {i} overlaps VFD");
                for (j, &bj) in l.buttons.iter().enumerate().skip(i + 1) {
                    assert!(!rects_overlap(bi, bj), "{w}x{h}: btn {i} overlaps btn {j}");
                }
            }
            for (ki, k) in l.knobs.iter().enumerate() {
                let kr = [k[0] - k[2], k[1] - k[2], k[0] + k[2], k[1] + k[2]];
                assert!(!rects_overlap(kr, vfd_b), "{w}x{h}: knob {ki} overlaps VFD");
                for (i, &bi) in l.buttons.iter().enumerate() {
                    assert!(!rects_overlap(kr, bi), "{w}x{h}: knob {ki} overlaps btn {i}");
                }
            }
            let sb = xywh_to_xyxy(l.sony_badge_rect);
            let mb = xywh_to_xyxy(l.model_silk_rect);
            assert!(!rects_overlap(sb, mb), "{w}x{h}: decals overlap");
            assert!(!rects_overlap(sb, vfd_b) && !rects_overlap(mb, vfd_b), "{w}x{h}: decal overlaps VFD");
        }
    }

    #[test]
    fn xe744_state_band_level_memory_and_param_sync() {
        assert_eq!(std::mem::size_of::<SonyXe744Uniform>() % 16, 0);
        let mut st = SonyXe744State::default();
        assert_eq!(st.sub_lpf, 1);
        assert_eq!(st.disp_pattern, 0);

        st.step_band(2);
        assert_eq!(st.selected_band, 6);
        let g = st.nudge_selected_db(2.5);
        assert!((g - 5.5).abs() < 1.0e-4);

        // Flatten then arm memory and store into USER 1.
        assert!(!st.press_memory_or_flat());
        assert_eq!(st.preset_idx, 6);
        assert!(st.press_memory_or_flat());
        let saved = [3.0_f32; XE744_NUM_BANDS];
        st.eq_9_db = saved;
        let (stored, idx) = st.press_preset_or_user(4);
        assert!(stored && idx == 4);
        assert_eq!(st.user_curves_9[0], saved);

        st.apply_tune_params(&[
            ("xe744_disp_pattern", PresetParamValue::Choice(3)),
            ("xe744_sub_lpf", PresetParamValue::Choice(2)),
            ("xe744_illum_dimmer", PresetParamValue::Float(0.55)),
        ]);
        assert_eq!(st.disp_pattern, 3);
        assert_eq!(st.sub_lpf, 2);
        assert!((st.illum_dimmer - 0.55).abs() < 1.0e-5);
    }
}
