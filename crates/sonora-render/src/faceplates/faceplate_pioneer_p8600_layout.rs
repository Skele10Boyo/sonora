use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::oel_pioneer_p8600::P8600_EQ_BANDS;

/// Authentic 2004 Pioneer Premier DEH-P8600MP 1-DIN motorized flap (`182 x 53 mm`) aspect `3.2 : 1`.
pub const P8600_DECK_REF_W: f32 = 960.0;
pub const P8600_DECK_REF_H: f32 = 300.0;
pub const P8600_PIONEER_BADGE_AR: f32 = 796.0 / 157.0;
pub const P8600_SILK_AR: f32 = 958.0 / 128.0;

pub const P8600_BRIGHTNESS_CYCLE: [f32; 3] = [1.00, 1.25, 0.72];

pub const P8600_PRESET_OFFSETS_13: [[f32; P8600_EQ_BANDS]; 6] = [
    [0.0; P8600_EQ_BANDS],
    [1.5, 1.2, 0.5, 0.0, -0.5, 0.0, 0.5, 1.0, 1.2, 1.5, 1.2, 1.0, 0.5],
    [3.0, 2.2, 1.2, 0.0, -1.0, -0.8, 0.0, 0.8, 1.5, 2.0, 2.2, 2.0, 1.5],
    [-1.0, -0.5, 0.0, 1.0, 2.0, 2.5, 2.0, 1.0, 0.5, 0.0, -0.5, -0.5, -1.0],
    [4.0, 3.0, 1.8, 0.5, -0.5, -0.5, 0.0, 0.5, 1.2, 1.8, 2.0, 1.8, 1.2],
    [0.5, 0.5, 0.2, 0.0, 0.0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2, 1.2, 1.0],
];

/// Interactive panel-local state for `car-pioneer-oel` (`2004 Pioneer Premier DEH-P8600MP`).
#[derive(Clone, Copy, Debug)]
pub struct PioneerP8600State {
    pub pwr_off: bool,
    pub att_on: bool,
    /// `0 = 3D HORIZON + 16-BAND RTA`, `1 = 13-BAND AUTO-EQ + DOT MATRIX`, `2 = DUAL ANALOG VU + RTA BRIDGE`.
    pub oel_mode: u8,
    /// `0 = SUPER BASS`, `1 = POWERFUL`, `2 = NATURAL`, `3 = VOCAL`, `4 = FLAT`.
    pub easy_eq: u8,
    pub oel_brightness: f32,
    pub bbe_on: bool,
    pub auto_eq_on: bool,
    pub preset_idx: u8,
    pub user_eq_13_db: [f32; P8600_EQ_BANDS],
    pub selected_band: u8,
    pub vol_override: Option<f32>,
    pub source_idx: u8,
    pub flap_open_pulse: f32,
}

impl Default for PioneerP8600State {
    fn default() -> Self {
        Self {
            pwr_off: false,
            att_on: false,
            oel_mode: 0,
            easy_eq: 0,
            oel_brightness: 1.00,
            bbe_on: true,
            auto_eq_on: true,
            preset_idx: 0,
            user_eq_13_db: [0.0; P8600_EQ_BANDS],
            selected_band: 6,
            vol_override: None,
            source_idx: 0,
            flap_open_pulse: 0.0,
        }
    }
}

impl PioneerP8600State {
    pub fn effective_volume_norm(&self, host_input_gain_norm: f32) -> f32 {
        self.vol_override
            .unwrap_or_else(|| fin0(host_input_gain_norm))
            .clamp(0.0, 1.0)
    }

    pub fn brightness_norm(&self) -> f32 {
        ((self.oel_brightness - 0.55) / 0.80).clamp(0.0, 1.0)
    }

    pub fn cycle_oel_mode(&mut self) -> u8 {
        self.oel_mode = (self.oel_mode + 1) % 3;
        self.oel_mode
    }

    pub fn cycle_easy_eq(&mut self) -> u8 {
        self.easy_eq = (self.easy_eq + 1) % 5;
        self.auto_eq_on = self.easy_eq != 4;
        self.easy_eq
    }

    pub fn cycle_brightness(&mut self) -> f32 {
        self.oel_brightness = if self.oel_brightness < 0.88 {
            P8600_BRIGHTNESS_CYCLE[0]
        } else if self.oel_brightness < 1.12 {
            P8600_BRIGHTNESS_CYCLE[1]
        } else {
            P8600_BRIGHTNESS_CYCLE[2]
        };
        self.oel_brightness
    }

    pub fn step_band(&mut self, delta: i32) -> u8 {
        let next = (self.selected_band as i32 + delta).rem_euclid(P8600_EQ_BANDS as i32);
        self.selected_band = next as u8;
        self.selected_band
    }

    pub fn nudge_selected_db(&mut self, delta: f32) -> f32 {
        let i = self.selected_band.min((P8600_EQ_BANDS - 1) as u8) as usize;
        self.user_eq_13_db[i] = (fin0(self.user_eq_13_db[i]) + fin0(delta)).clamp(-6.0, 6.0);
        self.auto_eq_on = true;
        self.user_eq_13_db[i]
    }

    pub fn select_preset(&mut self, idx: u8) -> u8 {
        let p = idx.min(5);
        self.preset_idx = p;
        self.user_eq_13_db = P8600_PRESET_OFFSETS_13[p as usize];
        self.auto_eq_on = true;
        p
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("p8600_oel_mode", PresetParamValue::Choice(i)) => self.oel_mode = (i as u8).min(2),
                ("p8600_oel_mode", PresetParamValue::Float(v)) => self.oel_mode = fin0(v).round().clamp(0.0, 2.0) as u8,
                ("p8600_easy_eq", PresetParamValue::Choice(i)) => self.easy_eq = (i as u8).min(4),
                ("p8600_easy_eq", PresetParamValue::Float(v)) => self.easy_eq = fin0(v).round().clamp(0.0, 4.0) as u8,
                ("p8600_oel_brightness", PresetParamValue::Float(v)) => self.oel_brightness = fin0(v).clamp(0.55, 1.35),
                _ => {}
            }
        }
    }
}

/// Deterministic integer-snapped `960 : 300` 1-DIN motorized flap layout for `car-pioneer-oel`.
#[derive(Clone, Copy, Debug)]
pub struct PioneerP8600Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub trim_rail_rect: [f32; 4],
    pub oel_bezel_rect: [f32; 4],
    pub oel_rect: [f32; 4],
    pub pioneer_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub preset_well_rect: [f32; 4],
    pub rocker_housing_rect: [f32; 4],
    /// `[cx, cy, r, vol_norm]` pop-out left rotary commander.
    pub knob_vol: [f32; 4],
    /// `0=BAND/ESC, 1=ENT, 2=DISP/SCRL, 3=OPEN,`
    /// `4=UP, 5=DOWN, 6=LEFT, 7=RIGHT, 8=FUNC,`
    /// `9=EQ, 10=BBE/BMX, 11..=16=PRESET 1..6`.
    pub buttons: [[f32; 4]; 17],
}

impl PioneerP8600Layout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let avail_h = (h - inset).max(150.0);

        if mode == PresentationMode::BareSpectrum {
            return Self {
                vp_w: w,
                vp_h: h,
                top_inset_px: 0.0,
                is_faceplate_2d: false,
                unit_s: 1.0,
                deck_rect: [0.0, 0.0, w, h],
                fascia_rect: [0.0, 0.0, w, h],
                trim_rail_rect: [0.0; 4],
                oel_bezel_rect: [0.0, 0.0, w, h],
                oel_rect: [0.0, 0.0, w, h],
                pioneer_badge_rect: [0.0; 4],
                model_silk_rect: [0.0; 4],
                preset_well_rect: [0.0; 4],
                rocker_housing_rect: [0.0; 4],
                knob_vol: [0.0; 4],
                buttons: [[0.0; 4]; 17],
            };
        }

        let max_w = (w * 0.90).min((w - 28.0).max(240.0)).max(240.0);
        let h_frac = if avail_h < 440.0 {
            0.84
        } else if w / avail_h > 2.6 {
            0.78
        } else {
            0.74
        };
        let max_h = (avail_h * h_frac).min((avail_h - 24.0).max(110.0)).max(110.0);
        let scale = (max_w / P8600_DECK_REF_W).min(max_h / P8600_DECK_REF_H);
        let dw = (P8600_DECK_REF_W * scale).round().max(180.0);
        let dh = (P8600_DECK_REF_H * scale).round().max(56.0);
        let dx = ((w - dw) * 0.5).round();
        let dy = (inset + (avail_h - dh) * 0.50).round().max(inset + 10.0);
        let s = dw / P8600_DECK_REF_W;

        let r = |x: f32, y: f32, rw: f32, rh: f32| -> [f32; 4] {
            [(dx + x * s).round(), (dy + y * s).round(), (rw * s).round(), (rh * s).round()]
        };
        let mb = |x0: f32, y0: f32, x1: f32, y1: f32| -> [f32; 4] {
            [(dx + x0 * s).round(), (dy + y0 * s).round(), (dx + x1 * s).round(), (dy + y1 * s).round()]
        };

        let mut buttons = [[0.0_f32; 4]; 17];
        buttons[0] = mb(36.0, 168.0, 184.0, 198.0); // BAND / ESC
        buttons[1] = mb(36.0, 206.0, 184.0, 236.0); // ENT
        buttons[2] = mb(36.0, 244.0, 184.0, 274.0); // DISP / SCRL
        buttons[3] = mb(852.0, 24.0, 924.0, 50.0);  // OPEN (silver cap, dark ink)
        buttons[4] = mb(832.0, 62.0, 868.0, 92.0);  // UP
        buttons[5] = mb(832.0, 144.0, 868.0, 174.0);// DOWN
        buttons[6] = mb(794.0, 100.0, 824.0, 136.0);// LEFT
        buttons[7] = mb(876.0, 100.0, 906.0, 136.0);// RIGHT
        buttons[8] = mb(830.0, 98.0, 870.0, 138.0); // FUNC center cap
        buttons[9] = mb(776.0, 198.0, 924.0, 232.0);// EQ
        buttons[10] = mb(776.0, 242.0, 924.0, 276.0);// BBE / BMX
        for i in 0..6 {
            let x0 = 211.0 + i as f32 * 90.0;
            buttons[11 + i] = mb(x0, 250.0, x0 + 84.0, 276.0);
        }

        let pio_h = (16.0 * s).round().max(5.0);
        let pio_w = (pio_h * P8600_PIONEER_BADGE_AR).round();
        let mod_h = (17.0 * s).round().max(5.0);
        let mod_w = (mod_h * P8600_SILK_AR).round();

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            unit_s: s,
            deck_rect: [dx, dy, dw, dh],
            fascia_rect: r(12.0, 10.0, 936.0, 280.0),
            trim_rail_rect: r(22.0, 18.0, 916.0, 264.0),
            oel_bezel_rect: r(204.0, 24.0, 552.0, 214.0),
            oel_rect: r(220.0, 56.0, 520.0, 148.0),
            pioneer_badge_rect: [(dx + 220.0 * s).round(), (dy + 32.0 * s).round(), pio_w, pio_h],
            model_silk_rect: [(dx + 220.0 * s).round(), (dy + 212.0 * s).round(), mod_w, mod_h],
            preset_well_rect: r(204.0, 246.0, 552.0, 34.0),
            rocker_housing_rect: r(790.0, 58.0, 120.0, 120.0),
            knob_vol: [
                (dx + 110.0 * s).round(),
                (dy + 104.0 * s).round(),
                (44.0 * s).round().max(11.0),
                0.72,
            ],
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.oel_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.oel_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    pub fn hit_test_knob(&self, px: f32, py: f32) -> bool {
        if !self.is_faceplate_2d { return false; }
        let k = self.knob_vol;
        let (dx, dy) = (px - k[0], py - k[1]);
        let r = k[2] + 8.0 * self.unit_s;
        dx * dx + dy * dy <= r * r
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d { return None; }
        self.buttons.iter().position(|b| px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3])
    }

    pub fn hit_test_oel(&self, px: f32, py: f32) -> bool {
        if !self.is_faceplate_2d { return false; }
        let v = self.oel_bezel_rect;
        px >= v[0] && px <= v[0] + v[2] && py >= v[1] && py <= v[1] + v[3]
    }
}

/// 16-byte-aligned uniform buffer for `faceplate_pioneer_p8600.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct PioneerP8600Uniform {
    pub canvas_and_mode: [f32; 4], // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub trim_rail_rect: [f32; 4],
    pub oel_bezel_rect: [f32; 4],
    pub oel_rect: [f32; 4],
    pub pioneer_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub preset_well_rect: [f32; 4],
    pub rocker_housing_rect: [f32; 4],
    /// `[unit_s, oel_brightness, pwr_off_01, avg_radiosity]`.
    pub optics: [f32; 4],
    /// `[hovered_btn, hovered_knob_01, flap_open_pulse, bbe_on_01]`.
    pub interact: [f32; 4],
    /// `[cx, cy, r, vol_norm]`.
    pub knob_vol: [f32; 4],
    pub buttons: [[f32; 4]; 17],
    /// `[lit_01, r, g, b]` per button.
    pub btn_states: [[f32; 4]; 17],
    pub cavity_radiance: [[f32; 4]; 4],
}

#[cfg(test)]
mod tests {
    use super::*;

    fn overlap(a: [f32; 4], b: [f32; 4]) -> bool {
        a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
    }

    fn xyxy(r: [f32; 4]) -> [f32; 4] {
        [r[0], r[1], r[0] + r[2], r[1] + r[3]]
    }

    #[test]
    fn p8600_layout_zero_overlaps_and_decals_seated_on_obsidian_bezel() {
        assert_eq!(std::mem::size_of::<PioneerP8600Uniform>() % 16, 0);
        for (w, h) in [
            (390, 844), (1120, 320), (1280, 720), (1920, 1080),
            (2560, 1440), (5120, 420), (5120, 1440), (5120, 2160),
        ] {
            let l = PioneerP8600Layout::compute(w, h, 48.0, PresentationMode::FrontFaceplate2D);
            let (tw, th) = l.display_target_size();
            assert!(tw >= 320 && th >= 200, "{w}x{h}: target clamp failed {tw}x{th}");
            let vb = xyxy(l.oel_bezel_rect);
            let vr = xyxy(l.oel_rect);
            let pb = xyxy(l.pioneer_badge_rect);
            let ms = xyxy(l.model_silk_rect);
            let kr = [l.knob_vol[0] - l.knob_vol[2], l.knob_vol[1] - l.knob_vol[2], l.knob_vol[0] + l.knob_vol[2], l.knob_vol[1] + l.knob_vol[2]];
            assert!(vr[0] >= vb[0] && vr[1] >= vb[1] && vr[2] <= vb[2] && vr[3] <= vb[3]);
            assert!(pb[0] >= vb[0] && pb[1] >= vb[1] && pb[2] <= vb[2] && pb[3] <= vb[3], "{w}x{h}: pioneer badge escaped bezel");
            assert!(ms[0] >= vb[0] && ms[1] >= vb[1] && ms[2] <= vb[2] && ms[3] <= vb[3], "{w}x{h}: model silk escaped bezel");
            assert!(!overlap(pb, vr) && !overlap(ms, vr) && !overlap(pb, ms), "{w}x{h}: decal overlaps cutout");
            assert!(!overlap(kr, vb), "{w}x{h}: knob overlaps bezel");
            for (i, &bi) in l.buttons.iter().enumerate() {
                assert!(bi[2] > bi[0] && bi[3] > bi[1], "{w}x{h}: degenerate btn {i}");
                assert!(!overlap(bi, vb) && !overlap(bi, kr), "{w}x{h}: btn {i} overlaps bezel/knob");
                for (j, &bj) in l.buttons.iter().enumerate().skip(i + 1) {
                    assert!(!overlap(bi, bj), "{w}x{h}: btn {i} overlaps btn {j}");
                }
            }
        }
    }

    #[test]
    fn p8600_state_cycles_and_accepts_choice_and_float_params() {
        let mut st = PioneerP8600State::default();
        assert_eq!(st.cycle_oel_mode(), 1);
        assert_eq!(st.cycle_easy_eq(), 1);
        assert_eq!(st.select_preset(4), 4);
        st.apply_tune_params(&[
            ("p8600_oel_mode", PresetParamValue::Float(2.0)),
            ("p8600_easy_eq", PresetParamValue::Choice(3)),
            ("p8600_oel_brightness", PresetParamValue::Float(1.20)),
        ]);
        assert_eq!(st.oel_mode, 2);
        assert_eq!(st.easy_eq, 3);
        assert!((st.oel_brightness - 1.20).abs() < 1.0e-5);
    }
}
