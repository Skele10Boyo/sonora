use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_car_alpine_3331::{
    ALPINE_3331_FACTORY_CURVES_11, ALPINE_3331_NUM_BANDS,
};

/// Authentic 1991 Alpine 3331 1-DIN (`178 x 50 mm`) extruded faceplate silhouette.
pub const ALPINE_3331_DECK_REF_W: f32 = 1068.0;
pub const ALPINE_3331_DECK_REF_H: f32 = 312.0;
pub const ALPINE_BADGE_AR: f32 = 795.0 / 142.0;
pub const ALPINE_3331_MODEL_SILK_AR: f32 = 943.0 / 66.0;

pub const ALPINE_3331_DIMMER_CYCLE: [f32; 3] = [0.92, 0.62, 0.36];

/// Interactive panel-local state for `car-alpine-3331` (`1991 Alpine 3331 11-Band Computer Graphic EQ`).
#[derive(Clone, Copy, Debug)]
pub struct Alpine3331State {
    pub pwr_off: bool,
    pub eq_defeat: bool,
    /// `0 = 11-BAND RTA + PEAK`, `1 = EQ CURVE + RTA`, `2 = DUAL PEAK HOLD`.
    pub disp_mode: u8,
    /// `0 = SUB OFF`, `1 = 80 Hz / 0 deg NORM`, `2 = 80 Hz / 180 deg REV`, `3 = 120 Hz / 0 deg NORM`.
    pub sub_phase_lpf: u8,
    pub emerald_dimmer: f32,
    /// Active translucent emerald chiclet preset `0..=5` (`1..=6`).
    pub preset_idx: u8,
    pub stored_curves_11: [[f32; ALPINE_3331_NUM_BANDS]; 6],
    pub eq_11_db: [f32; ALPINE_3331_NUM_BANDS],
    pub selected_band: u8,
    pub memory_armed: bool,
    pub sub_level: f32,
    pub input_override: Option<f32>,
}

impl Default for Alpine3331State {
    fn default() -> Self {
        Self {
            pwr_off: false,
            eq_defeat: false,
            disp_mode: 0,
            sub_phase_lpf: 1, // 80 Hz / 0 deg NORM matching ALPINE_3331_PARAMS
            emerald_dimmer: 0.92,
            preset_idx: 0,
            stored_curves_11: ALPINE_3331_FACTORY_CURVES_11,
            eq_11_db: ALPINE_3331_FACTORY_CURVES_11[0],
            selected_band: 5, // 1k Hz
            memory_armed: false,
            sub_level: 0.74,
            input_override: None,
        }
    }
}

impl Alpine3331State {
    pub fn effective_input_norm(&self, host_input_gain_norm: f32) -> f32 {
        self.input_override
            .unwrap_or_else(|| fin0(host_input_gain_norm))
            .clamp(0.0, 1.0)
    }

    pub fn dimmer_norm(&self) -> f32 {
        ((self.emerald_dimmer - 0.25) / 0.75).clamp(0.0, 1.0)
    }

    pub fn toggle_power(&mut self) -> bool {
        self.pwr_off = !self.pwr_off;
        self.pwr_off
    }

    pub fn toggle_defeat(&mut self) -> bool {
        self.eq_defeat = !self.eq_defeat;
        self.eq_defeat
    }

    pub fn cycle_disp_mode(&mut self) -> u8 {
        self.disp_mode = (self.disp_mode + 1) % 3;
        self.disp_mode
    }

    pub fn cycle_sub_phase_lpf(&mut self) -> u8 {
        self.sub_phase_lpf = (self.sub_phase_lpf + 1) % 4;
        self.sub_phase_lpf
    }

    pub fn cycle_dimmer(&mut self) -> f32 {
        self.emerald_dimmer = if self.emerald_dimmer > 0.76 {
            ALPINE_3331_DIMMER_CYCLE[1]
        } else if self.emerald_dimmer > 0.48 {
            ALPINE_3331_DIMMER_CYCLE[2]
        } else {
            ALPINE_3331_DIMMER_CYCLE[0]
        };
        self.emerald_dimmer
    }

    pub fn step_band(&mut self, delta: i32) -> u8 {
        let next = (self.selected_band as i32 + delta).rem_euclid(ALPINE_3331_NUM_BANDS as i32);
        self.selected_band = next as u8;
        self.selected_band
    }

    pub fn nudge_selected_db(&mut self, delta_db: f32) -> f32 {
        let i = self.selected_band.min((ALPINE_3331_NUM_BANDS - 1) as u8) as usize;
        self.eq_11_db[i] = (fin0(self.eq_11_db[i]) + fin0(delta_db)).clamp(-12.0, 12.0);
        self.eq_defeat = false;
        self.eq_11_db[i]
    }

    pub fn press_chiclet(&mut self, idx: u8) -> (bool, u8) {
        let p = idx.min(5);
        if self.memory_armed {
            self.stored_curves_11[p as usize] = self.eq_11_db;
            self.preset_idx = p;
            self.memory_armed = false;
            return (true, p);
        }
        self.preset_idx = p;
        self.eq_11_db = self.stored_curves_11[p as usize];
        self.eq_defeat = false;
        (false, p)
    }

    pub fn toggle_memory_arm(&mut self) -> bool {
        self.memory_armed = !self.memory_armed;
        self.memory_armed
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("a3331_disp_mode", PresetParamValue::Choice(i)) => {
                    self.disp_mode = (i as u8).min(2);
                }
                ("a3331_sub_phase_lpf", PresetParamValue::Choice(i)) => {
                    self.sub_phase_lpf = (i as u8).min(3);
                }
                ("a3331_emerald_dimmer", PresetParamValue::Float(v)) => {
                    self.emerald_dimmer = fin0(v).clamp(0.25, 1.0);
                }
                _ => {}
            }
        }
    }
}

/// Deterministic integer-snapped `1068 : 312` 1-DIN layout for `car-alpine-3331`.
/// Strictly zero control/VFD/decal overlap from compact mobile `390 x 844` up to `5120 x 2160`.
#[derive(Clone, Copy, Debug)]
pub struct Alpine3331Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub inner_bezel_rect: [f32; 4],
    pub chiclet_well_rect: [f32; 4],
    pub alpine_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub rocker_housing_rect: [f32; 4],
    /// `[cx, cy, r, norm]`: `[0] = SUBWOOFER LEVEL`, `[1] = INPUT / FADER`.
    pub knobs: [[f32; 4]; 2],
    /// `0=PWR, 1=DEFEAT, 2=DISP, 3=SUB PHASE, 4=DIMMER,`
    /// `5..=10 = 6 Translucent Emerald Square Chiclets (1..6), 11=M.E.M.O.,`
    /// `12=LEVEL +, 13=LEVEL -, 14=BAND <, 15=BAND >`.
    pub buttons: [[f32; 4]; 16],
}

impl Alpine3331Layout {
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
                chiclet_well_rect: [0.0; 4],
                alpine_badge_rect: [0.0; 4],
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
        let scale = (max_w / ALPINE_3331_DECK_REF_W).min(max_h / ALPINE_3331_DECK_REF_H);
        let dw = (ALPINE_3331_DECK_REF_W * scale).round().max(160.0);
        let dh = (ALPINE_3331_DECK_REF_H * scale).round().max(72.0);
        let dx = ((w - dw) * 0.5).round();
        let dy = (inset + (avail_h - dh) * 0.50).round().max(inset + 10.0);
        let s = dw / ALPINE_3331_DECK_REF_W;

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

        let alp_h = (19.5 * s).round().max(6.0);
        let alp_w = (alp_h * ALPINE_BADGE_AR).round();
        let model_h = (18.5 * s).round().max(6.0);
        let model_w = (model_h * ALPINE_3331_MODEL_SILK_AR).round();

        let mut buttons = [[0.0_f32; 4]; 16];
        // Left Function Cluster (`0..4`).
        buttons[0] = mb(26.0, 52.0, 174.0, 88.0);   // PWR
        buttons[1] = mb(26.0, 96.0, 174.0, 132.0);  // DEFEAT
        buttons[2] = mb(26.0, 140.0, 174.0, 176.0); // DISP
        buttons[3] = mb(26.0, 184.0, 174.0, 220.0); // SUB PHASE / LPF
        buttons[4] = mb(26.0, 238.0, 174.0, 286.0); // ILLUM DIM

        // Signature 6 Translucent Emerald Square Chiclets (`1..6`) + M.E.M.O. store key.
        for i in 0..6 {
            let x0 = 196.0 + i as f32 * 72.0;
            buttons[5 + i] = mb(x0, 238.0, x0 + 62.0, 286.0);
        }
        buttons[11] = mb(634.0, 238.0, 736.0, 286.0); // M.E.M.O.

        // Right sculpted 4-way Computer Rocker (`BAND < / >` & `LEVEL + / -`) with generous gaps for mobile.
        buttons[12] = mb(874.0, 84.0, 922.0, 124.0);  // LEVEL +
        buttons[13] = mb(874.0, 180.0, 922.0, 220.0); // LEVEL -
        buttons[14] = mb(830.0, 130.0, 870.0, 174.0); // BAND <
        buttons[15] = mb(926.0, 130.0, 966.0, 174.0); // BAND >

        let knob_r = (24.0 * s).round().max(7.0);
        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            unit_s: s,
            deck_rect: [dx, dy, dw, dh],
            inner_bezel_rect: r(12.0, 10.0, 1044.0, 292.0),
            chiclet_well_rect: r(190.0, 233.0, 434.0, 58.0),
            alpine_badge_rect: [(dx + 26.0 * s).round(), (dy + 17.5 * s).round(), alp_w, alp_h],
            model_silk_rect: [
                (dx + 1040.0 * s - model_w).round(),
                (dy + 18.0 * s).round(),
                model_w,
                model_h,
            ],
            vfd_bezel_rect: r(190.0, 50.0, 546.0, 174.0),
            vfd_rect: r(198.0, 57.0, 530.0, 160.0),
            rocker_housing_rect: r(830.0, 84.0, 136.0, 136.0),
            knobs: [
                [(dx + 786.0 * s).round(), (dy + 152.0 * s).round(), knob_r, 0.74],
                [(dx + 1012.0 * s).round(), (dy + 152.0 * s).round(), knob_r, 0.50],
            ],
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        // 1-DIN minimum target clamp: (320, 200) matching create_display_target.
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

/// 16-byte-aligned uniform buffer for `faceplate_alpine_3331.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct Alpine3331Uniform {
    pub canvas_and_mode: [f32; 4], // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    pub deck_rect: [f32; 4],
    pub inner_bezel_rect: [f32; 4],
    pub chiclet_well_rect: [f32; 4],
    pub alpine_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub rocker_housing_rect: [f32; 4],
    /// `[unit_s, emerald_dimmer, pwr_off_01, avg_radiosity]`.
    pub optics: [f32; 4],
    /// `[hovered_btn, hovered_knob, memory_armed_01, sub_phase_lpf]`.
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
    fn alpine_3331_layout_has_zero_control_vfd_overlap_across_mobile_to_5k() {
        for (w, h) in [
            (390, 844),
            (1120, 320),
            (1280, 720),
            (1920, 1080),
            (5120, 420),
            (5120, 1440),
            (5120, 2160),
        ] {
            let l = Alpine3331Layout::compute(w, h, 48.0, PresentationMode::FrontFaceplate2D);
            let vfd_b = xywh_to_xyxy(l.vfd_bezel_rect);
            let vfd_i = xywh_to_xyxy(l.vfd_rect);
            assert!(
                vfd_i[0] >= vfd_b[0] && vfd_i[1] >= vfd_b[1] && vfd_i[2] <= vfd_b[2] && vfd_i[3] <= vfd_b[3],
                "{w}x{h}: vfd_rect escaped vfd_bezel_rect ({vfd_i:?} vs {vfd_b:?})"
            );
            let (tw, th) = l.display_target_size();
            assert!(tw >= 320 && th >= 200, "{w}x{h}: 1-DIN min clamp failed ({tw}x{th})");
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
            let ab = xywh_to_xyxy(l.alpine_badge_rect);
            let mb = xywh_to_xyxy(l.model_silk_rect);
            assert!(!rects_overlap(ab, mb), "{w}x{h}: decals overlap");
            assert!(!rects_overlap(ab, vfd_b) && !rects_overlap(mb, vfd_b), "{w}x{h}: decal overlaps VFD");
        }
    }

    #[test]
    fn alpine_3331_state_chiclets_memory_and_param_sync() {
        assert_eq!(std::mem::size_of::<Alpine3331Uniform>() % 16, 0);
        let mut st = Alpine3331State::default();
        assert_eq!(st.sub_phase_lpf, 1);
        assert_eq!(st.disp_mode, 0);

        st.step_band(2);
        assert_eq!(st.selected_band, 7);
        let g = st.nudge_selected_db(2.5);
        assert!((g - 4.5).abs() < 1.0e-4);

        assert!(st.toggle_memory_arm());
        let saved = [3.5_f32; ALPINE_3331_NUM_BANDS];
        st.eq_11_db = saved;
        let (stored, idx) = st.press_chiclet(4);
        assert!(stored && idx == 4);
        assert_eq!(st.stored_curves_11[4], saved);

        st.apply_tune_params(&[
            ("a3331_disp_mode", PresetParamValue::Choice(2)),
            ("a3331_sub_phase_lpf", PresetParamValue::Choice(2)),
            ("a3331_emerald_dimmer", PresetParamValue::Float(0.60)),
        ]);
        assert_eq!(st.disp_mode, 2);
        assert_eq!(st.sub_phase_lpf, 2);
        assert!((st.emerald_dimmer - 0.60).abs() < 1.0e-5);
    }
}
