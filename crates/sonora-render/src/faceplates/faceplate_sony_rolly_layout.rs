use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::oel_sony_rolly::RollyWingServo;

pub const ROLLY_DECK_REF_W: f32 = 980.0;
pub const ROLLY_DECK_REF_H: f32 = 500.0;
pub const SONY_CHROME_AR: f32 = 1537.0 / 304.0;
pub const SONY_ROLLY_SILK_AR: f32 = 1039.0 / 59.0;

pub const ROLLY_DEFAULT_WING_GAIN: f32 = 1.15;
pub const ROLLY_DEFAULT_RING_FOCUS: f32 = 0.45;
pub const ROLLY_DIMMER_LEVELS: [f32; 3] = [1.00, 0.72, 0.45];

/// Interactive state for the `2007 Sony Rolly SEP-10BT` kinetic ovoid & studio telemetry cradle.
#[derive(Clone, Copy, Debug)]
pub struct SonyRollyState {
    pub power_on: bool,
    /// `0` = Cold White, `1` = Cyan-Violet, `2` = Warm Gold.
    pub oel_palette: u8,
    pub wing_gain: f32,
    pub ring_focus: f32,
    pub wing_hold: bool,
    pub bt_stream_usb: bool,
    pub dimmer_idx: u8,
    pub servo: RollyWingServo,
    pub wheel_phase_l: f32,
    pub wheel_phase_r: f32,
    pub led_energy_l: f32,
    pub led_energy_r: f32,
}

impl Default for SonyRollyState {
    fn default() -> Self {
        Self {
            power_on: true,
            oel_palette: 0,
            wing_gain: ROLLY_DEFAULT_WING_GAIN,
            ring_focus: ROLLY_DEFAULT_RING_FOCUS,
            wing_hold: false,
            bt_stream_usb: false,
            dimmer_idx: 0,
            servo: RollyWingServo::default(),
            wheel_phase_l: 0.0,
            wheel_phase_r: 0.0,
            led_energy_l: 0.0,
            led_energy_r: 0.0,
        }
    }
}

impl SonyRollyState {
    #[inline]
    pub fn dimmer_gain(&self) -> f32 {
        ROLLY_DIMMER_LEVELS[(self.dimmer_idx as usize).min(2)]
    }

    #[inline]
    pub fn wing_gain_norm(&self) -> f32 {
        ((self.wing_gain - 0.40) / (2.00 - 0.40)).clamp(0.0, 1.0)
    }

    #[inline]
    pub fn set_wing_gain_from_norm(&mut self, norm: f32) {
        self.wing_gain = (0.40 + fin0(norm).clamp(0.0, 1.0) * (2.00 - 0.40)).clamp(0.40, 2.00);
    }

    #[inline]
    pub fn ring_focus_norm(&self) -> f32 {
        fin0(self.ring_focus).clamp(0.0, 1.0)
    }

    #[inline]
    pub fn set_ring_focus_from_norm(&mut self, norm: f32) {
        self.ring_focus = fin0(norm).clamp(0.0, 1.0);
    }

    #[inline]
    pub fn palette_label(&self) -> &'static str {
        match self.oel_palette {
            0 => "COLD WHITE",
            1 => "CYAN-VIOLET",
            _ => "WARM GOLD",
        }
    }

    #[inline]
    pub fn palette_accent_rgb(&self) -> [f32; 3] {
        match self.oel_palette {
            0 => [0.80, 0.92, 1.00],
            1 => [0.34, 0.72, 1.00],
            _ => [1.00, 0.76, 0.30],
        }
    }

    pub fn silk_state_hash(&self) -> i32 {
        let mut h = 0x811c_9dc5_u32;
        let bits = [
            u8::from(self.power_on),
            self.oel_palette,
            u8::from(self.wing_hold),
            u8::from(self.bt_stream_usb),
            self.dimmer_idx,
            (self.ring_focus * 100.0).round() as u8,
            (self.wing_gain * 50.0).round() as u8,
        ];
        for b in bits {
            h ^= b as u32;
            h = h.wrapping_mul(0x0100_0193);
        }
        h as i32
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("rolly_wing_gain", PresetParamValue::Float(v)) => {
                    self.wing_gain = fin0(v).clamp(0.40, 2.00);
                }
                ("rolly_oel_palette", PresetParamValue::Choice(i)) => {
                    self.oel_palette = i.min(2) as u8;
                }
                ("rolly_oel_palette", PresetParamValue::Float(v)) => {
                    self.oel_palette = (fin0(v).round() as i32).clamp(0, 2) as u8;
                }
                ("rolly_ring_focus", PresetParamValue::Float(v)) => {
                    self.ring_focus = fin0(v).clamp(0.0, 1.0);
                }
                _ => {}
            }
        }
    }
}

/// Pixel-snapped `980 : 500` elevation layout for the `Sony Rolly SEP-10BT` ovoid & titanium cradle.
#[derive(Clone, Copy, Debug)]
pub struct SonyRollyLayout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub cradle_rect: [f32; 4],
    pub saddle_rect: [f32; 4],
    /// `[cx, cy, rx, ry]` of the central pearl-white ovoid core.
    pub ovoid_center_radii: [f32; 4],
    /// `[l_in_x, l_out_x, r_in_x, r_out_x]` of the twin 700-color RGB LED rings.
    pub led_rings_x: [f32; 4],
    /// `[x0, y0, x1, y1]`: `0 = Left Drive Wheel (Wing Gain)`, `1 = Right Drive Wheel (Volume)`.
    pub wheels: [[f32; 4]; 2],
    /// `[x0, y0, x1, y1]`: `0 = PLAY/MOTION jewel`, `1 = POWER/BT indicator`.
    pub ovoid_btns: [[f32; 4]; 2],
    pub sony_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub disp_bezel_rect: [f32; 4],
    pub disp_rect: [f32; 4],
    /// `[x0, y0, x1, y1]`: `0 = BT/STREAM`, `1 = MOTION SERVO`, `2 = OEL PALETTE`, `3 = DIMMER`.
    pub dock_btns: [[f32; 4]; 4],
    /// `[cx, cy, r, norm]` of the `RING FOCUS` rotary trim knob.
    pub ring_focus_knob: [f32; 4],
    /// `[x_right, cy]` anchor for `"RING FOCUS"` silkscreen label strictly left of the knob.
    pub ring_focus_lbl_anchor: [f32; 2],
}

impl SonyRollyLayout {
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
                deck_rect: [0.0, 0.0, w, h],
                cradle_rect: [0.0; 4],
                saddle_rect: [0.0; 4],
                ovoid_center_radii: [0.0; 4],
                led_rings_x: [0.0; 4],
                wheels: [[0.0; 4]; 2],
                ovoid_btns: [[0.0; 4]; 2],
                sony_badge_rect: [0.0; 4],
                model_silk_rect: [0.0; 4],
                disp_bezel_rect: [0.0, 0.0, w, h],
                disp_rect: [0.0, 0.0, w, h],
                dock_btns: [[0.0; 4]; 4],
                ring_focus_knob: [0.0; 4],
                ring_focus_lbl_anchor: [0.0; 2],
            };
        }

        let max_w = (w * 0.92).min(w - 28.0).max(220.0);
        let max_h = (avail_h * 0.90).min(avail_h - 22.0).max(120.0);
        let scale = (max_w / ROLLY_DECK_REF_W).min(max_h / ROLLY_DECK_REF_H);
        let deck_w = (ROLLY_DECK_REF_W * scale).round();
        let deck_h = (ROLLY_DECK_REF_H * scale).round();
        let rx = ((w - deck_w) * 0.5).round();
        let ry = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 8.0);
        let s = deck_w / ROLLY_DECK_REF_W;

        let wh = |x0: f32, y0: f32, x1: f32, y1: f32| -> [f32; 4] {
            let lx0 = (rx + x0 * s).round();
            let ly0 = (ry + y0 * s).round();
            let lx1 = (rx + x1 * s).round().max(lx0 + 4.0);
            let ly1 = (ry + y1 * s).round().max(ly0 + 4.0);
            [lx0, ly0, lx1 - lx0, ly1 - ly0]
        };
        let box_e = |x0: f32, y0: f32, x1: f32, y1: f32| -> [f32; 4] {
            let lx0 = (rx + x0 * s).round();
            let ly0 = (ry + y0 * s).round();
            let lx1 = (rx + x1 * s).round().max(lx0 + 4.0);
            let ly1 = (ry + y1 * s).round().max(ly0 + 4.0);
            [lx0, ly0, lx1, ly1]
        };

        let ovoid_center_radii = [
            (rx + 490.0 * s).round(),
            (ry + 101.0 * s).round(),
            (148.0 * s).round(),
            (85.0 * s).round(),
        ];
        let led_rings_x = [
            (rx + 398.0 * s).round(),
            (rx + 406.0 * s).round(),
            (rx + 574.0 * s).round(),
            (rx + 582.0 * s).round(),
        ];
        let wheels = [
            box_e(372.0, 26.0, 398.0, 176.0), // 0: Left wheel (wing gain)
            box_e(582.0, 26.0, 608.0, 176.0), // 1: Right wheel (master volume)
        ];
        let ovoid_btns = [
            box_e(468.0, 74.0, 512.0, 102.0),  // 0: PLAY / MOTION jewel
            box_e(522.0, 122.0, 558.0, 146.0), // 1: POWER / BT
        ];

        let cradle_rect = wh(18.0, 180.0, 962.0, 488.0);
        let saddle_rect = wh(336.0, 166.0, 644.0, 196.0);

        let s_h = (19.5 * s).round().max(5.0).min(24.0 * s);
        let s_w = (s_h * SONY_CHROME_AR).min(260.0 * s);
        let s_eff_h = s_w / SONY_CHROME_AR;
        let sony_badge_rect = [
            (rx + 40.0 * s).round(),
            (ry + 199.0 * s - s_eff_h * 0.5).round(),
            s_w,
            s_eff_h,
        ];

        let m_h = (15.0 * s).round().max(4.0).min(20.0 * s);
        let m_w = (m_h * SONY_ROLLY_SILK_AR).min(276.0 * s);
        let m_eff_h = m_w / SONY_ROLLY_SILK_AR;
        let model_silk_rect = [
            (rx + 942.0 * s - m_w).round(),
            (ry + 199.0 * s - m_eff_h * 0.5).round(),
            m_w,
            m_eff_h,
        ];

        let disp_bezel_rect = wh(36.0, 218.0, 944.0, 424.0);
        let disp_rect = wh(48.0, 228.0, 932.0, 414.0);

        let dock_btns = [
            box_e(48.0, 438.0, 196.0, 472.0),  // 0: BT / STREAM
            box_e(212.0, 438.0, 384.0, 472.0), // 1: MOTION SERVO
            box_e(400.0, 438.0, 564.0, 472.0), // 2: OEL PALETTE
            box_e(784.0, 438.0, 932.0, 472.0), // 3: DIMMER
        ];
        let ring_focus_knob = [
            (rx + 696.0 * s).round(),
            (ry + 455.0 * s).round(),
            (16.5 * s).max(4.0),
            0.45,
        ];
        let ring_focus_lbl_anchor = [
            (rx + 670.0 * s).round(),
            (ry + 455.0 * s).round(),
        ];

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            scale,
            unit_s: s,
            deck_rect: [rx, ry, deck_w, deck_h],
            cradle_rect,
            saddle_rect,
            ovoid_center_radii,
            led_rings_x,
            wheels,
            ovoid_btns,
            sony_badge_rect,
            model_silk_rect,
            disp_bezel_rect,
            disp_rect,
            dock_btns,
            ring_focus_knob,
            ring_focus_lbl_anchor,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.disp_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.disp_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    fn hit_box(b: [f32; 4], x: f32, y: f32) -> bool {
        x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]
    }

    pub fn hit_test_wheel(&self, x: f32, y: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        self.wheels.iter().position(|&b| Self::hit_box(b, x, y))
    }

    pub fn hit_test_ovoid_btn(&self, x: f32, y: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        self.ovoid_btns.iter().position(|&b| Self::hit_box(b, x, y))
    }

    pub fn hit_test_dock_btn(&self, x: f32, y: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        self.dock_btns.iter().position(|&b| Self::hit_box(b, x, y))
    }

    pub fn hit_test_ring_knob(&self, x: f32, y: f32) -> bool {
        if !self.is_faceplate_2d {
            return false;
        }
        let k = self.ring_focus_knob;
        let (dx, dy) = (x - k[0], y - k[1]);
        dx * dx + dy * dy <= (k[2] + 5.0 * self.unit_s).powi(2)
    }

    pub fn hit_test_display(&self, x: f32, y: f32) -> bool {
        let r = self.disp_rect;
        self.is_faceplate_2d && x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]
    }
}

/// 16-byte-aligned uniform buffer for `faceplate_sony_rolly.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SonyRollyUniform {
    pub canvas_and_mode: [f32; 4],    // [vp_w, vp_h, top_inset, is_faceplate_2d]
    pub deck_rect: [f32; 4],          // [x, y, w, h]
    pub cradle_rect: [f32; 4],        // [x, y, w, h]
    pub saddle_rect: [f32; 4],        // [x, y, w, h]
    pub ovoid_center_radii: [f32; 4], // [cx, cy, rx, ry]
    pub led_rings_x: [f32; 4],        // [l_in, l_out, r_in, r_out]
    pub sony_badge_rect: [f32; 4],    // [x, y, w, h]
    pub model_silk_rect: [f32; 4],    // [x, y, w, h]
    pub disp_bezel_rect: [f32; 4],    // [x, y, w, h]
    pub disp_rect: [f32; 4],          // [x, y, w, h]
    pub ring_focus_knob: [f32; 4],    // [cx, cy, r, norm]
    pub wing_and_phase: [f32; 4],     // [wing_l, wing_r, wheel_phase_l, wheel_phase_r]
    pub led_and_pal: [f32; 4],        // [led_l, led_r, oel_palette, power_on]
    pub scale_and_hover: [f32; 4],    // [unit_s, hover_code, dimmer_gain, wing_hold]
    pub flags: [f32; 4],              // [bt_stream_usb, vol_norm, wing_gain_norm, ring_focus_norm]
    pub wheels: [[f32; 4]; 2],
    pub ovoid_btns: [[f32; 4]; 2],
    pub dock_btns: [[f32; 4]; 4],
    pub cavity_radiance: [[f32; 4]; 4],
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rolly_uniform_aligned_and_zero_control_oel_overlap_including_mobile_390x844() {
        assert_eq!(std::mem::size_of::<SonyRollyUniform>() % 16, 0);
        let rects_overlap = |a: [f32; 4], b: [f32; 4]| a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
        for (vw, vh) in [
            (320, 200),
            (390, 844),
            (1120, 320),
            (1280, 720),
            (1920, 1080),
            (2559, 1440),
            (5120, 420),
            (5120, 1440),
            (5120, 2160),
        ] {
            let l = SonyRollyLayout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            let disp_box = [l.disp_rect[0], l.disp_rect[1], l.disp_rect[0] + l.disp_rect[2], l.disp_rect[1] + l.disp_rect[3]];
            let bez_box = [l.disp_bezel_rect[0], l.disp_bezel_rect[1], l.disp_bezel_rect[0] + l.disp_bezel_rect[2], l.disp_bezel_rect[1] + l.disp_bezel_rect[3]];
            let sony_box = [l.sony_badge_rect[0], l.sony_badge_rect[1], l.sony_badge_rect[0] + l.sony_badge_rect[2], l.sony_badge_rect[1] + l.sony_badge_rect[3]];
            let silk_box = [l.model_silk_rect[0], l.model_silk_rect[1], l.model_silk_rect[0] + l.model_silk_rect[2], l.model_silk_rect[1] + l.model_silk_rect[3]];
            let sad_box = [l.saddle_rect[0], l.saddle_rect[1], l.saddle_rect[0] + l.saddle_rect[2], l.saddle_rect[1] + l.saddle_rect[3]];

            assert!(!rects_overlap(sony_box, sad_box), "sony badge hit saddle at {vw}x{vh}");
            assert!(!rects_overlap(silk_box, sad_box), "model silk hit saddle at {vw}x{vh}");
            assert!(!rects_overlap(sony_box, silk_box), "decals overlap at {vw}x{vh}");

            for (i, w) in l.wheels.iter().enumerate() {
                assert!(!rects_overlap(*w, disp_box), "wheel {i} hits disp at {vw}x{vh}");
                for (j, ob) in l.ovoid_btns.iter().enumerate() {
                    assert!(!rects_overlap(*w, *ob), "wheel {i} hits ovoid_btn {j} at {vw}x{vh}");
                }
            }
            assert!(!rects_overlap(l.ovoid_btns[0], l.ovoid_btns[1]), "ovoid btns overlap at {vw}x{vh}");

            for (i, db) in l.dock_btns.iter().enumerate() {
                assert!(!rects_overlap(*db, bez_box), "dock_btn {i} hits OEL bezel at {vw}x{vh}");
                for (j, db2) in l.dock_btns.iter().enumerate().skip(i + 1) {
                    assert!(!rects_overlap(*db, *db2), "dock_btns {i}&{j} overlap at {vw}x{vh}");
                }
                let k = l.ring_focus_knob;
                let cx = k[0].clamp(db[0], db[2]);
                let cy = k[1].clamp(db[1], db[3]);
                let d2 = (k[0] - cx).powi(2) + (k[1] - cy).powi(2);
                assert!(d2 > (k[2] * 0.90).powi(2), "ring knob hits dock_btn {i} at {vw}x{vh}");
            }
            assert!(l.ring_focus_knob[1] - l.ring_focus_knob[2] >= bez_box[3] - 0.5, "ring knob hits bezel at {vw}x{vh}");
        }
    }
}
