use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

pub const UP897_DECK_REF_W: f32 = 980.0;
pub const UP897_DECK_REF_H: f32 = 470.0;
pub const SONY_CHROME_AR: f32 = 1537.0 / 304.0;
pub const SONY_UP897MD_SILK_AR: f32 = 826.0 / 59.0;

pub const UP897_DEFAULT_CONTRAST: f32 = 1.25;
pub const UP897_DEFAULT_SCROLL: f32 = 1.00;
pub const UP897_DEFAULT_BRIGHT: f32 = 1.00;
pub const UP897_FEED_SPEED_CYCLE: [f32; 3] = [0.75, 1.00, 1.65];

/// Interactive panel-local state for the `Sony UP-897MD Medical Video Graphic Printer`.
#[derive(Clone, Copy, Debug)]
pub struct SonyUp897State {
    pub power_on: bool,
    /// `0` = `UPP-110HG` Glossy Paper, `1` = Blue-Base Radiology Film.
    pub polarity: u8,
    pub char_contrast: f32,
    pub scroll_rate: f32,
    pub bright_trim: f32,
    /// `0` = Contrast, `1` = Scroll Rate.
    pub jog_mode: u8,
    pub freeze_copy: bool,
    pub print_pulse_sec: f32,
    pub alarm_flash_sec: f32,
}

impl Default for SonyUp897State {
    fn default() -> Self {
        Self {
            power_on: true,
            polarity: 0,
            char_contrast: UP897_DEFAULT_CONTRAST,
            scroll_rate: UP897_DEFAULT_SCROLL,
            bright_trim: UP897_DEFAULT_BRIGHT,
            jog_mode: 0,
            freeze_copy: false,
            print_pulse_sec: 0.0,
            alarm_flash_sec: 0.0,
        }
    }
}

impl SonyUp897State {
    pub fn step_timers(&mut self, dt_sec: f32) {
        let dt = fin0(dt_sec).clamp(0.0, 0.1);
        if self.print_pulse_sec > 0.0 {
            self.print_pulse_sec = (self.print_pulse_sec - dt).max(0.0);
        }
        if self.alarm_flash_sec > 0.0 {
            self.alarm_flash_sec = (self.alarm_flash_sec - dt).max(0.0);
        }
    }

    pub fn print_pulse_01(&self) -> f32 {
        (self.print_pulse_sec / 2.0).clamp(0.0, 1.0)
    }

    pub fn contrast_norm(&self) -> f32 {
        ((self.char_contrast - 0.55) / (2.10 - 0.55)).clamp(0.0, 1.0)
    }

    pub fn scroll_norm(&self) -> f32 {
        ((self.scroll_rate - 0.35) / (2.20 - 0.35)).clamp(0.0, 1.0)
    }

    pub fn bright_norm(&self) -> f32 {
        ((self.bright_trim - 0.65) / (1.35 - 0.65)).clamp(0.0, 1.0)
    }

    pub fn knob_norm(&self, idx: usize) -> f32 {
        match idx {
            0 => self.contrast_norm(),
            1 => self.bright_norm(),
            _ => {
                if self.jog_mode == 0 {
                    self.contrast_norm()
                } else {
                    self.scroll_norm()
                }
            }
        }
    }

    pub fn set_contrast_from_norm(&mut self, norm: f32) {
        self.char_contrast = (0.55 + fin0(norm).clamp(0.0, 1.0) * (2.10 - 0.55)).clamp(0.55, 2.10);
    }

    pub fn set_scroll_from_norm(&mut self, norm: f32) {
        self.scroll_rate = (0.35 + fin0(norm).clamp(0.0, 1.0) * (2.20 - 0.35)).clamp(0.35, 2.20);
    }

    pub fn set_bright_from_norm(&mut self, norm: f32) {
        self.bright_trim = (0.65 + fin0(norm).clamp(0.0, 1.0) * (1.35 - 0.65)).clamp(0.65, 1.35);
    }

    pub fn cycle_feed_speed(&mut self) -> f32 {
        let next = if self.scroll_rate < 0.88 {
            UP897_FEED_SPEED_CYCLE[1]
        } else if self.scroll_rate < 1.35 {
            UP897_FEED_SPEED_CYCLE[2]
        } else {
            UP897_FEED_SPEED_CYCLE[0]
        };
        self.scroll_rate = next;
        self.alarm_flash_sec = 0.85;
        next
    }

    pub fn lcd_lines(&self) -> (String, String) {
        if !self.power_on {
            return ("STANDBY  UP-897MD".into(), "PRESS POWER I/O".into());
        }
        let line1 = if self.print_pulse_sec > 0.02 {
            "PRINTING  325DPI".into()
        } else if self.polarity >= 1 {
            "FILM  REV  325DPI".into()
        } else {
            "READY  UPP-110HG".into()
        };
        let tag = if self.freeze_copy {
            "HOLD"
        } else if self.jog_mode == 0 {
            "J:CTR"
        } else {
            "J:SPD"
        };
        let line2 = format!("C:{:.2} S:{:.2} {tag}", self.char_contrast, self.scroll_rate);
        (line1, line2)
    }

    pub fn lcd_hash(&self) -> i32 {
        let (l1, l2) = self.lcd_lines();
        let mut h = 0x811c_9dc5_u32;
        for b in l1.bytes().chain(std::iter::once(b'|')).chain(l2.bytes()) {
            h ^= b as u32;
            h = h.wrapping_mul(0x0100_0193);
        }
        h as i32
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("up897_char_contrast", PresetParamValue::Float(v)) => {
                    self.char_contrast = fin0(v).clamp(0.55, 2.10);
                }
                ("up897_scroll_rate", PresetParamValue::Float(v)) => {
                    self.scroll_rate = fin0(v).clamp(0.35, 2.20);
                }
                ("up897_polarity", PresetParamValue::Choice(i)) => {
                    self.polarity = i.min(1) as u8;
                }
                ("up897_polarity", PresetParamValue::Float(v)) => {
                    self.polarity = u8::from(v >= 0.5);
                }
                _ => {}
            }
        }
    }
}

/// Pixel-snapped `980 : 470` clinical front-elevation layout for `sony-up897-thermal`.
#[derive(Clone, Copy, Debug)]
pub struct SonyUp897Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub header_rect: [f32; 4],
    pub sony_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub disp_bezel_rect: [f32; 4],
    pub disp_rect: [f32; 4],
    pub tear_bar_rect: [f32; 4],
    pub control_bay_rect: [f32; 4],
    pub lcd_rect: [f32; 4],
    /// `[cx, cy, r, 0.0]`: `0 = READY` (emerald), `1 = ALARM` (amber).
    pub ready_led: [f32; 4],
    pub alarm_led: [f32; 4],
    /// `[cx, cy, r, norm]`: `0 = CONTR`, `1 = BRIGHT`, `2 = JOG`.
    pub knobs: [[f32; 4]; 3],
    /// `[x0, y0, x1, y1]`: `0 = POWER`, `1 = OPEN`, `2 = FEED`, `3 = COPY`, `4 = PRINT`, `5 = MENU`.
    pub buttons: [[f32; 4]; 6],
}

impl SonyUp897Layout {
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
                header_rect: [0.0; 4],
                sony_badge_rect: [0.0; 4],
                model_silk_rect: [0.0; 4],
                disp_bezel_rect: [0.0, 0.0, w, h],
                disp_rect: [0.0, 0.0, w, h],
                tear_bar_rect: [0.0; 4],
                control_bay_rect: [0.0; 4],
                lcd_rect: [0.0; 4],
                ready_led: [0.0; 4],
                alarm_led: [0.0; 4],
                knobs: [[0.0; 4]; 3],
                buttons: [[0.0; 4]; 6],
            };
        }

        let max_w = (w * 0.92).min(w - 32.0).max(220.0);
        let max_h = (avail_h * 0.90).min(avail_h - 24.0).max(120.0);
        let scale = (max_w / UP897_DECK_REF_W).min(max_h / UP897_DECK_REF_H);
        let deck_w = (UP897_DECK_REF_W * scale).round();
        let deck_h = (UP897_DECK_REF_H * scale).round();
        let rx = ((w - deck_w) * 0.5).round();
        let ry = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 10.0);
        let s = deck_w / UP897_DECK_REF_W;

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

        let header_rect = wh(24.0, 16.0, 956.0, 68.0);
        let s_h = (22.0 * s).round().max(6.0).min((header_rect[3] - 8.0).max(6.0));
        let s_w = (s_h * SONY_CHROME_AR).min(header_rect[2] * 0.28);
        let s_eff_h = s_w / SONY_CHROME_AR;
        let sony_badge_rect = [
            (header_rect[0] + 22.0 * s).round(),
            (header_rect[1] + (header_rect[3] - s_eff_h) * 0.50).round(),
            s_w,
            s_eff_h,
        ];

        let m_h = (19.0 * s).round().max(5.0).min((header_rect[3] - 10.0).max(5.0));
        let m_w = (m_h * SONY_UP897MD_SILK_AR).min(header_rect[2] * 0.52);
        let m_eff_h = m_w / SONY_UP897MD_SILK_AR;
        let model_silk_rect = [
            (header_rect[0] + header_rect[2] - m_w - 22.0 * s).round(),
            (header_rect[1] + (header_rect[3] - m_eff_h) * 0.50).round(),
            m_w,
            m_eff_h,
        ];

        let disp_bezel_rect = wh(24.0, 82.0, 726.0, 442.0);
        let disp_rect = wh(36.0, 94.0, 714.0, 400.0);
        let tear_bar_rect = wh(36.0, 406.0, 492.0, 432.0);
        let control_bay_rect = wh(740.0, 82.0, 956.0, 442.0);
        let lcd_rect = wh(754.0, 146.0, 942.0, 198.0);

        let ready_led = [
            (rx + 868.0 * s).round(),
            (ry + 111.0 * s).round(),
            (4.8 * s).max(2.0),
            0.0,
        ];
        let alarm_led = [
            (rx + 918.0 * s).round(),
            (ry + 111.0 * s).round(),
            (4.8 * s).max(2.0),
            0.0,
        ];

        let knobs = [
            [(rx + 784.0 * s).round(), (ry + 322.0 * s).round(), (16.5 * s).max(4.5), 0.5],
            [(rx + 912.0 * s).round(), (ry + 322.0 * s).round(), (16.5 * s).max(4.5), 0.5],
            [(rx + 848.0 * s).round(), (ry + 250.0 * s).round(), (31.0 * s).max(8.0), 0.5],
        ];

        let buttons = [
            box_e(754.0, 95.0, 834.0, 131.0),  // 0: POWER
            box_e(754.0, 366.0, 842.0, 395.0), // 1: OPEN
            box_e(854.0, 366.0, 942.0, 395.0), // 2: FEED
            box_e(754.0, 403.0, 842.0, 432.0), // 3: COPY
            box_e(854.0, 403.0, 942.0, 432.0), // 4: PRINT
            box_e(818.0, 310.0, 878.0, 336.0), // 5: MENU (JOG MODE)
        ];

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            scale,
            unit_s: s,
            deck_rect: [rx, ry, deck_w, deck_h],
            header_rect,
            sony_badge_rect,
            model_silk_rect,
            disp_bezel_rect,
            disp_rect,
            tear_bar_rect,
            control_bay_rect,
            lcd_rect,
            ready_led,
            alarm_led,
            knobs,
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.disp_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.disp_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    pub fn hit_test_button(&self, x: f32, y: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        self.buttons
            .iter()
            .position(|b| x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])
    }

    pub fn hit_test_knob(&self, x: f32, y: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        self.knobs.iter().position(|k| {
            let (dx, dy) = (x - k[0], y - k[1]);
            dx * dx + dy * dy <= (k[2] + 5.0 * self.unit_s).powi(2)
        })
    }

    pub fn hit_test_lcd(&self, x: f32, y: f32) -> bool {
        let r = self.lcd_rect;
        self.is_faceplate_2d && x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]
    }

    pub fn hit_test_display(&self, x: f32, y: f32) -> bool {
        let r = self.disp_rect;
        self.is_faceplate_2d && x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]
    }
}

/// 16-byte-aligned uniform buffer for `faceplate_up897.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SonyUp897Uniform {
    pub canvas_and_mode: [f32; 4],   // [vp_w, vp_h, top_inset, is_faceplate_2d]
    pub deck_rect: [f32; 4],         // [x, y, w, h]
    pub header_rect: [f32; 4],       // [x, y, w, h]
    pub sony_badge_rect: [f32; 4],   // [x, y, w, h]
    pub model_silk_rect: [f32; 4],   // [x, y, w, h]
    pub disp_bezel_rect: [f32; 4],   // [x, y, w, h]
    pub disp_rect: [f32; 4],         // [x, y, w, h]
    pub tear_bar_rect: [f32; 4],     // [x, y, w, h]
    pub control_bay_rect: [f32; 4],  // [x, y, w, h]
    pub lcd_rect: [f32; 4],          // [x, y, w, h]
    pub ready_led: [f32; 4],         // [cx, cy, r, intensity]
    pub alarm_led: [f32; 4],         // [cx, cy, r, intensity]
    pub scale_and_hover: [f32; 4],   // [unit_s, hovered_btn, hovered_knob, power_on]
    pub flags: [f32; 4],             // [polarity_film, freeze_copy, print_pulse, jog_mode]
    pub knobs: [[f32; 4]; 3],
    pub buttons: [[f32; 4]; 6],
    pub cavity_radiance: [[f32; 4]; 4],
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn up897_uniform_aligned_and_layout_disjoint_across_viewports() {
        assert_eq!(std::mem::size_of::<SonyUp897Uniform>() % 16, 0);
        for (vw, vh) in [
            (320, 200),
            (390, 844),
            (1120, 320),
            (1280, 720),
            (1920, 1080),
            (2557, 2160),
            (5120, 420),
            (5120, 1440),
            (5120, 2160),
        ] {
            let l = SonyUp897Layout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            assert!(l.deck_rect[2] > 0.0 && l.deck_rect[3] > 0.0);
            assert!(l.disp_rect[2] > 0.0 && l.disp_rect[3] > 0.0);
            // Tear bar strictly below display cutout.
            assert!(l.tear_bar_rect[1] >= l.disp_rect[1] + l.disp_rect[3] - 0.5, "{vw}x{vh}");
            // Control bay strictly right of display bezel.
            assert!(l.control_bay_rect[0] >= l.disp_bezel_rect[0] + l.disp_bezel_rect[2] - 0.5, "{vw}x{vh}");
            // Buttons strictly pairwise disjoint.
            for i in 0..l.buttons.len() {
                for j in (i + 1)..l.buttons.len() {
                    let (a, b) = (l.buttons[i], l.buttons[j]);
                    let ov = a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
                    assert!(!ov, "buttons {i} and {j} overlap at {vw}x{vh}: {a:?} vs {b:?}");
                }
            }
            // Knobs strictly outside buttons.
            for (ki, k) in l.knobs.iter().enumerate() {
                for (bi, b) in l.buttons.iter().enumerate() {
                    let cx = k[0].clamp(b[0], b[2]);
                    let cy = k[1].clamp(b[1], b[3]);
                    let d2 = (k[0] - cx).powi(2) + (k[1] - cy).powi(2);
                    assert!(d2 > (k[2] * 0.85).powi(2), "knob {ki} hits btn {bi} at {vw}x{vh}");
                }
            }
        }
    }
}
