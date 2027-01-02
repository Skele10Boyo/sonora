use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_car_sony_xe90mk2::{XE90MK2_CONTOUR_CURVES_9, XE90MK2_NUM_BANDS};

/// Authentic Sony XE-90MkII dual-tier 1-DIN pod silhouette (`1068 : 328`).
pub const XE90MK2_DECK_REF_W: f32 = 1068.0;
pub const XE90MK2_DECK_REF_H: f32 = 328.0;
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_XE90MK2_MODEL_SILK_AR: f32 = 1003.0 / 65.0;

/// Interactive panel-local state for `car-sony-xe90mk2` (`Sony XE-90MkII 9-Fader EQ`).
#[derive(Clone, Copy, Debug)]
pub struct SonyXe90Mk2State {
    pub eq_enabled: bool,
    /// `0 = SUB OFF`, `1 = 80 Hz (-12 dB/oct)`, `2 = 120 Hz (-12 dB/oct)`.
    pub sub_xover: u8,
    pub amber_dimmer: f32,
    /// `0 = Flat 0 dB`, `1 = Cruiser Loudness`, `2 = Vocal Presence`, `3 = Punch Sub +6 dB`, `4 = Acoustic Smooth`.
    pub contour_idx: u8,
    pub custom_curve: bool,
    pub peak_hold_on: bool,
    pub eq_9_db: [f32; XE90MK2_NUM_BANDS],
    /// Smoothly slewed amber slider-cap LED brightness (`0.0` when EQ defeated, `1.0` when EQ enabled).
    pub eq_led_anim: f32,
    pub sub_level: f32,
    pub input_override: Option<f32>,
}

impl Default for SonyXe90Mk2State {
    fn default() -> Self {
        Self {
            eq_enabled: true,
            sub_xover: 1, // 80 Hz (-12 dB/oct) default matching SONY_XE90MK2_PARAMS
            amber_dimmer: 0.92,
            contour_idx: 1, // Cruiser Loudness default matching SONY_XE90MK2_PARAMS
            custom_curve: false,
            peak_hold_on: true,
            eq_9_db: XE90MK2_CONTOUR_CURVES_9[1],
            eq_led_anim: 1.0,
            sub_level: 0.75,
            input_override: None,
        }
    }
}

impl SonyXe90Mk2State {
    pub fn effective_input_norm(&self, host_input_gain_norm: f32) -> f32 {
        self.input_override
            .unwrap_or_else(|| fin0(host_input_gain_norm))
            .clamp(0.0, 1.0)
    }

    pub fn contour_code(&self) -> u8 {
        if self.custom_curve {
            5
        } else {
            self.contour_idx.min(4)
        }
    }

    pub fn step_anim(&mut self, dt_sec: f32) {
        let dt = fin0(dt_sec).clamp(0.0, 0.25);
        let goal = if self.eq_enabled { 1.0 } else { 0.0 };
        let alpha = 1.0 - (-dt * 12.0).exp();
        self.eq_led_anim = (self.eq_led_anim + (goal - self.eq_led_anim) * alpha).clamp(0.0, 1.0);
        if (self.eq_led_anim - goal).abs() < 1.0e-3 {
            self.eq_led_anim = goal;
        }
    }

    pub fn toggle_eq(&mut self) -> bool {
        self.eq_enabled = !self.eq_enabled;
        self.eq_enabled
    }

    pub fn cycle_sub_xover(&mut self) -> u8 {
        self.sub_xover = (self.sub_xover + 1) % 3;
        self.sub_xover
    }

    pub fn press_curve_or_flat(&mut self) -> (bool, u8) {
        if self.custom_curve {
            self.custom_curve = false;
            self.contour_idx = 0;
            self.eq_9_db = XE90MK2_CONTOUR_CURVES_9[0];
            (true, 0)
        } else {
            let next = (self.contour_idx + 1) % 5;
            self.contour_idx = next;
            self.eq_9_db = XE90MK2_CONTOUR_CURVES_9[next as usize];
            (false, next)
        }
    }

    pub fn toggle_peak_hold(&mut self) -> bool {
        self.peak_hold_on = !self.peak_hold_on;
        self.peak_hold_on
    }

    pub fn set_fader_db(&mut self, idx: usize, db: f32) {
        if idx < XE90MK2_NUM_BANDS {
            self.eq_9_db[idx] = fin0(db).clamp(-12.0, 12.0);
            self.custom_curve = true;
            self.eq_enabled = true;
        }
    }

    pub fn reset_fader_db(&mut self, idx: usize) {
        if idx < XE90MK2_NUM_BANDS {
            self.eq_9_db[idx] = 0.0;
            self.custom_curve = true;
        }
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("xe90_eq_contour", PresetParamValue::Choice(i)) => {
                    let ci = i.min(4);
                    self.contour_idx = ci as u8;
                    self.custom_curve = false;
                    self.eq_9_db = XE90MK2_CONTOUR_CURVES_9[ci];
                }
                ("xe90_sub_xover", PresetParamValue::Choice(i)) => {
                    self.sub_xover = (i as u8).min(2);
                }
                ("xe90_amber_dimmer", PresetParamValue::Float(v)) => {
                    self.amber_dimmer = fin0(v).clamp(0.25, 1.0);
                }
                _ => {}
            }
        }
    }
}

/// Deterministic integer-snapped `1068 : 328` dual-tier 1-DIN layout for `car-sony-xe90mk2`.
/// Guarantees zero fader/VFD/knob/button/decal overlap from `390 x 844` mobile to `5120 x 2160`.
#[derive(Clone, Copy, Debug)]
pub struct SonyXe90Mk2Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub unit_s: f32,
    pub tier_seam_y: f32,
    pub deck_rect: [f32; 4],
    pub inner_bezel_rect: [f32; 4],
    pub sony_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub fader_bay_rect: [f32; 4],
    /// `[cx, cy, r, norm]`: `[0] = SUB LEVEL`, `[1] = FADER / GAIN`.
    pub knobs: [[f32; 4]; 2],
    /// `0 = EQ (ON/DEFEAT)`, `1 = SUB FREQ (OFF/80/120 Hz)`, `2 = CURVE / FLAT`, `3 = RTA / PEAK`.
    pub buttons: [[f32; 4]; 4],
    pub fader_x: [f32; XE90MK2_NUM_BANDS],
    pub fader_y_top: f32,
    pub fader_y_bot: f32,
    pub fader_cap_w: f32,
    pub fader_cap_h: f32,
}

impl SonyXe90Mk2Layout {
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
                tier_seam_y: 0.0,
                deck_rect: [0.0, 0.0, w, h],
                inner_bezel_rect: [0.0, 0.0, w, h],
                sony_badge_rect: [0.0; 4],
                model_silk_rect: [0.0; 4],
                vfd_bezel_rect: [0.0, 0.0, w, h],
                vfd_rect: [0.0, 0.0, w, h],
                fader_bay_rect: [0.0; 4],
                knobs: [[0.0; 4]; 2],
                buttons: [[0.0; 4]; 4],
                fader_x: [0.0; XE90MK2_NUM_BANDS],
                fader_y_top: 0.0,
                fader_y_bot: 0.0,
                fader_cap_w: 0.0,
                fader_cap_h: 0.0,
            };
        }

        let max_w = (w * 0.92).min((w - 24.0).max(240.0)).max(240.0);
        let h_frac = if avail_h < 460.0 {
            0.84
        } else if w / avail_h > 2.6 {
            0.44
        } else {
            0.50
        };
        let max_h = (avail_h * h_frac).min((avail_h - 24.0).max(100.0)).max(100.0);
        let scale = (max_w / XE90MK2_DECK_REF_W).min(max_h / XE90MK2_DECK_REF_H);
        let dw = (XE90MK2_DECK_REF_W * scale).round().max(160.0);
        let dh = (XE90MK2_DECK_REF_H * scale).round().max(80.0);
        let dx = ((w - dw) * 0.5).round();
        let dy = (inset + (avail_h - dh) * 0.50).round().max(inset + 10.0);
        let s = dw / XE90MK2_DECK_REF_W;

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

        let sony_h = (18.0 * s).round().max(6.0);
        let sony_w = (sony_h * SONY_WORDMARK_AR).round();
        let model_h = (18.0 * s).round().max(6.0);
        let model_w = (model_h * SONY_XE90MK2_MODEL_SILK_AR).round();

        let mut fader_x = [0.0_f32; XE90MK2_NUM_BANDS];
        for (i, slot) in fader_x.iter_mut().enumerate() {
            *slot = (dx + (294.0 + i as f32 * 60.0) * s).round();
        }

        let knobs = [
            [(dx + 878.0 * s).round(), (dy + 226.0 * s).round(), (30.0 * s).round().max(9.0), 0.75],
            [(dx + 986.0 * s).round(), (dy + 226.0 * s).round(), (30.0 * s).round().max(9.0), 0.50],
        ];
        let buttons = [
            mb(28.0, 174.0, 117.0, 228.0),  // 0: EQ (ON / DEFEAT)
            mb(125.0, 174.0, 214.0, 228.0), // 1: SUB FREQ (OFF / 80 / 120 Hz)
            mb(28.0, 238.0, 117.0, 292.0),  // 2: CURVE / FLAT
            mb(125.0, 238.0, 214.0, 292.0), // 3: RTA / PEAK
        ];

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            unit_s: s,
            tier_seam_y: (dy + 158.0 * s).round(),
            deck_rect: [dx, dy, dw, dh],
            inner_bezel_rect: r(12.0, 10.0, 1044.0, 308.0),
            sony_badge_rect: [(dx + 28.0 * s).round(), (dy + 17.5 * s).round(), sony_w, sony_h],
            model_silk_rect: [
                (dx + 1036.0 * s - model_w).round(),
                (dy + 17.5 * s).round(),
                model_w,
                model_h,
            ],
            vfd_bezel_rect: r(28.0, 42.0, 1012.0, 110.0),
            vfd_rect: r(36.0, 48.0, 996.0, 98.0),
            fader_bay_rect: r(228.0, 166.0, 584.0, 144.0),
            knobs,
            buttons,
            fader_x,
            fader_y_top: (dy + 186.0 * s).round(),
            fader_y_bot: (dy + 282.0 * s).round(),
            fader_cap_w: (28.0 * s).round().max(8.0),
            fader_cap_h: (16.0 * s).round().max(5.0),
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.vfd_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.vfd_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    pub fn fader_db_at_y(&self, py: f32) -> f32 {
        let span = (self.fader_y_bot - self.fader_y_top).max(1.0);
        let t = ((py - self.fader_y_top) / span).clamp(0.0, 1.0);
        let db = 12.0 - 24.0 * t;
        if db.abs() < 0.30 {
            0.0
        } else {
            db.clamp(-12.0, 12.0)
        }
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

    pub fn hit_test_fader(&self, px: f32, py: f32, clamped: Option<usize>) -> Option<(usize, f32)> {
        if !self.is_faceplate_2d {
            return None;
        }
        if let Some(fi) = clamped {
            return (fi < XE90MK2_NUM_BANDS).then(|| (fi, self.fader_db_at_y(py)));
        }
        if py < self.fader_y_top - self.fader_cap_h || py > self.fader_y_bot + self.fader_cap_h {
            return None;
        }
        let half_w = (22.0 * self.unit_s).max(self.fader_cap_w * 0.65);
        self.fader_x
            .iter()
            .position(|&fx| (px - fx).abs() <= half_w)
            .map(|fi| (fi, self.fader_db_at_y(py)))
    }

    pub fn hit_test_vfd(&self, px: f32, py: f32) -> bool {
        if !self.is_faceplate_2d {
            return false;
        }
        let v = self.vfd_bezel_rect;
        px >= v[0] && px <= v[0] + v[2] && py >= v[1] && py <= v[1] + v[3]
    }
}

/// 16-byte-aligned uniform buffer for `faceplate_sony_xe90mk2.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct SonyXe90Mk2Uniform {
    pub canvas_and_mode: [f32; 4], // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    pub deck_rect: [f32; 4],
    pub inner_bezel_rect: [f32; 4],
    pub sony_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub fader_bay_rect: [f32; 4],
    /// `[unit_s, amber_dimmer, eq_led_anim, tier_seam_y]`.
    pub optics: [f32; 4],
    /// `[hovered_btn, hovered_knob, hovered_fader, dragged_fader]`.
    pub interact: [f32; 4],
    /// `[fader_y_top, fader_y_bot, fader_cap_w, fader_cap_h]`.
    pub fader_geom: [f32; 4],
    pub fader_x: [[f32; 4]; 3],
    pub fader_db: [[f32; 4]; 3],
    pub knobs: [[f32; 4]; 2],
    pub buttons: [[f32; 4]; 4],
    /// `[active_01, r, g, b]` per left switch.
    pub btn_states: [[f32; 4]; 4],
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
    fn xe90mk2_layout_has_zero_overlap_across_mobile_to_5k() {
        for (w, h) in [
            (390, 844),
            (1120, 320),
            (1280, 720),
            (1920, 1080),
            (5120, 420),
            (5120, 1440),
            (5120, 2160),
        ] {
            let l = SonyXe90Mk2Layout::compute(w, h, 48.0, PresentationMode::FrontFaceplate2D);
            let vfd_b = xywh_to_xyxy(l.vfd_bezel_rect);
            let vfd_i = xywh_to_xyxy(l.vfd_rect);
            let fbay = xywh_to_xyxy(l.fader_bay_rect);
            assert!(
                vfd_i[0] >= vfd_b[0] && vfd_i[1] >= vfd_b[1] && vfd_i[2] <= vfd_b[2] && vfd_i[3] <= vfd_b[3],
                "{w}x{h}: vfd_rect escaped vfd_bezel_rect"
            );
            assert!(!rects_overlap(vfd_b, fbay), "{w}x{h}: VFD overlaps fader bay");
            for (i, &bi) in l.buttons.iter().enumerate() {
                assert!(bi[2] > bi[0] && bi[3] > bi[1], "{w}x{h}: degenerate btn {i}");
                assert!(!rects_overlap(bi, vfd_b), "{w}x{h}: btn {i} overlaps VFD");
                assert!(!rects_overlap(bi, fbay), "{w}x{h}: btn {i} overlaps fader bay");
                for (j, &bj) in l.buttons.iter().enumerate().skip(i + 1) {
                    assert!(!rects_overlap(bi, bj), "{w}x{h}: btn {i} overlaps btn {j}");
                }
            }
            for (fi, &fx) in l.fader_x.iter().enumerate() {
                let hw = l.fader_cap_w * 0.5;
                let fr = [fx - hw, l.fader_y_top - l.fader_cap_h * 0.5, fx + hw, l.fader_y_bot + l.fader_cap_h * 0.5];
                assert!(fr[0] >= fbay[0] && fr[2] <= fbay[2], "{w}x{h}: fader {fi} escaped bay");
                assert!(!rects_overlap(fr, vfd_b), "{w}x{h}: fader {fi} overlaps VFD");
                if fi + 1 < XE90MK2_NUM_BANDS {
                    assert!(fx + hw < l.fader_x[fi + 1] - hw, "{w}x{h}: fader {fi} overlaps neighbor");
                }
            }
            for (ki, k) in l.knobs.iter().enumerate() {
                let kr = [k[0] - k[2], k[1] - k[2], k[0] + k[2], k[1] + k[2]];
                assert!(!rects_overlap(kr, vfd_b), "{w}x{h}: knob {ki} overlaps VFD");
                assert!(!rects_overlap(kr, fbay), "{w}x{h}: knob {ki} overlaps fader bay");
            }
            let sb = xywh_to_xyxy(l.sony_badge_rect);
            let mb = xywh_to_xyxy(l.model_silk_rect);
            assert!(!rects_overlap(sb, mb), "{w}x{h}: decals overlap");
            assert!(!rects_overlap(sb, vfd_b) && !rects_overlap(mb, vfd_b), "{w}x{h}: decal overlaps VFD");
        }
    }

    #[test]
    fn xe90mk2_state_faders_contour_led_anim_and_tune_params() {
        assert_eq!(std::mem::size_of::<SonyXe90Mk2Uniform>() % 16, 0);
        let mut st = SonyXe90Mk2State::default();
        assert!(st.eq_enabled && st.peak_hold_on);
        assert_eq!(st.sub_xover, 1);
        assert_eq!(st.contour_idx, 1);

        st.set_fader_db(4, 6.5);
        assert!(st.custom_curve);
        assert!((st.eq_9_db[4] - 6.5).abs() < 1.0e-4);
        assert_eq!(st.contour_code(), 5);

        let (flattened, idx) = st.press_curve_or_flat();
        assert!(flattened && idx == 0 && !st.custom_curve);
        assert_eq!(st.eq_9_db, [0.0; XE90MK2_NUM_BANDS]);

        assert!(!st.toggle_eq());
        for _ in 0..40 {
            st.step_anim(1.0 / 60.0);
        }
        assert!(st.eq_led_anim < 0.05, "LED anim should dim toward 0 when EQ defeated");

        st.apply_tune_params(&[
            ("xe90_eq_contour", PresetParamValue::Choice(3)),
            ("xe90_sub_xover", PresetParamValue::Choice(2)),
            ("xe90_amber_dimmer", PresetParamValue::Float(0.60)),
        ]);
        assert_eq!(st.contour_idx, 3);
        assert_eq!(st.sub_xover, 2);
        assert!((st.amber_dimmer - 0.60).abs() < 1.0e-5);
    }
}
