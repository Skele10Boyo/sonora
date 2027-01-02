use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

/// Authentic 2000 Sony CDX-M600 Active Black Panel 1-DIN motorized flap (`188 x 58 mm`) aspect `3.2 : 1`.
pub const M600_DECK_REF_W: f32 = 960.0;
pub const M600_DECK_REF_H: f32 = 300.0;
pub const M600_SONY_BADGE_AR: f32 = 1537.0 / 304.0;
pub const M600_SILK_AR: f32 = 972.0 / 87.0;

pub const M600_BRIGHTNESS_CYCLE: [f32; 3] = [1.00, 1.25, 0.72];

/// Interactive panel-local state for `car-sony-blackpanel` (`2000 Sony CDX-M600 Active Black Panel`).
#[derive(Clone, Copy, Debug)]
pub struct SonyBlackPanelState {
    pub pwr_off: bool,
    pub att_on: bool,
    /// `0 = 3D ISOMETRIC FL & DSO`, `1 = ABP CLASSIC & MOTION`, `2 = D-BASS CONTOUR MATRIX`.
    pub abp_pattern: u8,
    /// `0 = OFF`, `1 = D-BASS 1`, `2 = D-BASS 2`, `3 = D-BASS 3`.
    pub dbass_level: u8,
    /// `0 = OFF`, `1 = DSO 1`, `2 = DSO 2`, `3 = DSO 3`.
    pub dso_stage: u8,
    pub fl_brightness: f32,
    pub rep_on: bool,
    pub shuf_on: bool,
    pub vol_override: Option<f32>,
    pub flap_open_pulse: f32,
}

impl Default for SonyBlackPanelState {
    fn default() -> Self {
        Self {
            pwr_off: false,
            att_on: false,
            abp_pattern: 0,
            dbass_level: 2,
            dso_stage: 2,
            fl_brightness: 1.00,
            rep_on: true,
            shuf_on: true,
            vol_override: None,
            flap_open_pulse: 0.0,
        }
    }
}

impl SonyBlackPanelState {
    pub fn effective_volume_norm(&self, host_input_gain_norm: f32) -> f32 {
        self.vol_override
            .unwrap_or_else(|| fin0(host_input_gain_norm))
            .clamp(0.0, 1.0)
    }

    pub fn cycle_abp_pattern(&mut self, delta: i32) -> u8 {
        self.abp_pattern = (self.abp_pattern as i32 + delta).rem_euclid(3) as u8;
        self.abp_pattern
    }

    pub fn cycle_dbass(&mut self) -> u8 {
        self.dbass_level = (self.dbass_level + 1) % 4;
        self.dbass_level
    }

    pub fn step_dbass(&mut self, delta: i32) -> u8 {
        self.dbass_level = (self.dbass_level as i32 + delta).clamp(0, 3) as u8;
        self.dbass_level
    }

    pub fn cycle_dso(&mut self) -> u8 {
        self.dso_stage = (self.dso_stage + 1) % 4;
        self.dso_stage
    }

    pub fn step_dso(&mut self, delta: i32) -> u8 {
        self.dso_stage = (self.dso_stage as i32 + delta).clamp(0, 3) as u8;
        self.dso_stage
    }

    pub fn cycle_brightness(&mut self) -> f32 {
        self.fl_brightness = if self.fl_brightness < 0.88 {
            M600_BRIGHTNESS_CYCLE[0]
        } else if self.fl_brightness < 1.12 {
            M600_BRIGHTNESS_CYCLE[1]
        } else {
            M600_BRIGHTNESS_CYCLE[2]
        };
        self.fl_brightness
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("m600_abp_pattern", PresetParamValue::Choice(i)) => self.abp_pattern = (i as u8).min(2),
                ("m600_abp_pattern", PresetParamValue::Float(v)) => self.abp_pattern = fin0(v).round().clamp(0.0, 2.0) as u8,
                ("m600_dbass_level", PresetParamValue::Choice(i)) => self.dbass_level = (i as u8).min(3),
                ("m600_dbass_level", PresetParamValue::Float(v)) => self.dbass_level = fin0(v).round().clamp(0.0, 3.0) as u8,
                ("m600_dso_stage", PresetParamValue::Choice(i)) => self.dso_stage = (i as u8).min(3),
                ("m600_dso_stage", PresetParamValue::Float(v)) => self.dso_stage = fin0(v).round().clamp(0.0, 3.0) as u8,
                _ => {}
            }
        }
    }
}

/// Deterministic integer-snapped `960 : 300` stealth obsidian Active Black Panel layout.
#[derive(Clone, Copy, Debug)]
pub struct SonyBlackPanelLayout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub bezel_rect: [f32; 4],
    pub glass_rect: [f32; 4],
    pub hinge_seam_rect: [f32; 4],
    pub abp_rect: [f32; 4],
    pub ir_window_rect: [f32; 4],
    /// `[cx, cy, outer_r, inner_r]` for left-flank under-glass white optical cross-navigation cluster.
    pub cross_center: [f32; 4],
    pub sony_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    /// `0=OPEN (crimson top-right), 1=OFF (top-left), 2=UP, 3=DOWN, 4=LEFT, 5=RIGHT, 6=MENU, 7=D-BASS, 8=DSO`.
    pub buttons: [[f32; 4]; 9],
}

impl SonyBlackPanelLayout {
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
                bezel_rect: [0.0, 0.0, w, h],
                glass_rect: [0.0, 0.0, w, h],
                hinge_seam_rect: [0.0; 4],
                abp_rect: [0.0, 0.0, w, h],
                ir_window_rect: [0.0; 4],
                cross_center: [0.0; 4],
                sony_badge_rect: [0.0; 4],
                model_silk_rect: [0.0; 4],
                buttons: [[0.0; 4]; 9],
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
        let scale = (max_w / M600_DECK_REF_W).min(max_h / M600_DECK_REF_H);
        let dw = (M600_DECK_REF_W * scale).round().max(180.0);
        let dh = (M600_DECK_REF_H * scale).round().max(56.0);
        let dx = ((w - dw) * 0.5).round();
        let dy = (inset + (avail_h - dh) * 0.50).round().max(inset + 10.0);
        let s = dw / M600_DECK_REF_W;

        let r = |x: f32, y: f32, rw: f32, rh: f32| -> [f32; 4] {
            [(dx + x * s).round(), (dy + y * s).round(), (rw * s).round(), (rh * s).round()]
        };
        let mb = |x0: f32, y0: f32, x1: f32, y1: f32| -> [f32; 4] {
            [(dx + x0 * s).round(), (dy + y0 * s).round(), (dx + x1 * s).round(), (dy + y1 * s).round()]
        };

        let mut buttons = [[0.0_f32; 4]; 9];
        buttons[0] = mb(854.0, 26.0, 926.0, 54.0);  // OPEN (signature top-right crimson key)
        buttons[1] = mb(36.0, 28.0, 88.0, 50.0);    // OFF micro-key
        buttons[2] = mb(87.0, 84.0, 123.0, 116.0);  // UP optical arrow
        buttons[3] = mb(87.0, 180.0, 123.0, 212.0); // DOWN optical arrow
        buttons[4] = mb(41.0, 130.0, 73.0, 166.0);  // LEFT optical arrow
        buttons[5] = mb(137.0, 130.0, 169.0, 166.0);// RIGHT optical arrow
        buttons[6] = mb(85.0, 128.0, 125.0, 168.0); // MENU center focal ring
        buttons[7] = mb(38.0, 228.0, 100.0, 252.0); // D-BASS flush under-glass touch key
        buttons[8] = mb(108.0, 228.0, 170.0, 252.0);// DSO flush under-glass touch key

        let sony_h = (17.0 * s).round().max(5.0);
        let sony_w = (sony_h * M600_SONY_BADGE_AR).round();
        let sony_x = (dx + 552.0 * s - sony_w * 0.5).round();
        let sony_y = (dy + 31.0 * s).round();

        let mod_h = (18.0 * s).round().max(5.0);
        let mod_w = (mod_h * M600_SILK_AR).round();
        let mod_x = (dx + 552.0 * s - mod_w * 0.5).round();
        let mod_y = (dy + 251.0 * s).round();

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            unit_s: s,
            deck_rect: [dx, dy, dw, dh],
            bezel_rect: r(10.0, 8.0, 940.0, 284.0),
            glass_rect: r(24.0, 20.0, 912.0, 260.0),
            hinge_seam_rect: r(28.0, 282.0, 904.0, 5.0),
            abp_rect: r(192.0, 62.0, 720.0, 180.0),
            ir_window_rect: r(96.0, 29.0, 32.0, 20.0),
            cross_center: [
                (dx + 105.0 * s).round(),
                (dy + 148.0 * s).round(),
                (54.0 * s).round().max(12.0),
                (20.0 * s).round().max(5.0),
            ],
            sony_badge_rect: [sony_x, sony_y, sony_w, sony_h],
            model_silk_rect: [mod_x, mod_y, mod_w, mod_h],
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.abp_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.abp_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d { return None; }
        self.buttons.iter().position(|b| px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3])
    }

    pub fn hit_test_abp(&self, px: f32, py: f32) -> bool {
        if !self.is_faceplate_2d { return false; }
        let v = self.abp_rect;
        px >= v[0] && px <= v[0] + v[2] && py >= v[1] && py <= v[1] + v[3]
    }
}

/// 16-byte-aligned uniform buffer for `faceplate_sony_blackpanel.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct SonyBlackPanelUniform {
    pub canvas_and_mode: [f32; 4], // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    pub deck_rect: [f32; 4],
    pub bezel_rect: [f32; 4],
    pub glass_rect: [f32; 4],
    pub hinge_seam_rect: [f32; 4],
    pub abp_rect: [f32; 4],
    pub ir_window_rect: [f32; 4],
    pub cross_center: [f32; 4],
    pub sony_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    /// `[unit_s, fl_brightness, pwr_off_01, avg_radiosity]`.
    pub optics: [f32; 4],
    /// `[hovered_btn, flap_open_pulse, dbass_level, dso_stage]`.
    pub interact: [f32; 4],
    pub buttons: [[f32; 4]; 9],
    /// `[lit_01, r, g, b]` per button.
    pub btn_states: [[f32; 4]; 9],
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
    fn m600_layout_zero_overlaps_across_all_viewports() {
        assert_eq!(std::mem::size_of::<SonyBlackPanelUniform>() % 16, 0);
        for (w, h) in [
            (390, 844), (1120, 320), (1280, 720), (1920, 1080),
            (2560, 1440), (5120, 420), (5120, 1440), (5120, 2160),
        ] {
            let l = SonyBlackPanelLayout::compute(w, h, 48.0, PresentationMode::FrontFaceplate2D);
            let (tw, th) = l.display_target_size();
            assert!(tw >= 320 && th >= 200, "{w}x{h}: target clamp failed {tw}x{th}");
            let gl = xyxy(l.glass_rect);
            let vr = xyxy(l.abp_rect);
            let sb = xyxy(l.sony_badge_rect);
            let ms = xyxy(l.model_silk_rect);
            let ir = xyxy(l.ir_window_rect);
            assert!(vr[0] >= gl[0] && vr[1] >= gl[1] && vr[2] <= gl[2] && vr[3] <= gl[3], "{w}x{h}: abp escaped glass");
            assert!(sb[0] >= gl[0] && sb[1] >= gl[1] && sb[2] <= gl[2] && sb[3] <= gl[3], "{w}x{h}: sony badge escaped glass");
            assert!(ms[0] >= gl[0] && ms[1] >= gl[1] && ms[2] <= gl[2] && ms[3] <= gl[3], "{w}x{h}: model silk escaped glass");
            assert!(!overlap(sb, vr) && !overlap(ms, vr) && !overlap(sb, ms) && !overlap(ir, vr), "{w}x{h}: decal/IR overlaps cutout");
            for (i, &bi) in l.buttons.iter().enumerate() {
                assert!(bi[2] > bi[0] && bi[3] > bi[1], "{w}x{h}: degenerate btn {i}");
                assert!(!overlap(bi, vr), "{w}x{h}: btn {i} overlaps abp cutout");
                assert!(!overlap(bi, sb) && !overlap(bi, ms), "{w}x{h}: btn {i} overlaps decal");
                assert!(!overlap(bi, ir), "{w}x{h}: btn {i} overlaps IR window");
                for (j, &bj) in l.buttons.iter().enumerate().skip(i + 1) {
                    assert!(!overlap(bi, bj), "{w}x{h}: btn {i} overlaps btn {j}");
                }
            }
        }
    }

    #[test]
    fn m600_state_cycles_and_accepts_choice_and_float_params() {
        let mut st = SonyBlackPanelState::default();
        assert_eq!(st.cycle_abp_pattern(1), 1);
        assert_eq!(st.cycle_dbass(), 3);
        assert_eq!(st.cycle_dso(), 3);
        st.apply_tune_params(&[
            ("m600_abp_pattern", PresetParamValue::Float(2.0)),
            ("m600_dbass_level", PresetParamValue::Choice(1)),
            ("m600_dso_stage", PresetParamValue::Float(3.0)),
        ]);
        assert_eq!(st.abp_pattern, 2);
        assert_eq!(st.dbass_level, 1);
        assert_eq!(st.dso_stage, 3);
    }
}
