use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresentationMode};

pub const KAPTON_DECK_REF_W: f32 = 1060.0;
pub const KAPTON_DECK_REF_H: f32 = 470.0;
pub const PCB_KAPTON_SILK_AR: f32 = 825.0 / 54.0;

pub const KAPTON_DEFAULT_SCATTER: f32 = 1.05;
pub const KAPTON_DEFAULT_COPPER_CONTRAST: f32 = 1.05;
pub const KAPTON_DEFAULT_ICE_GOLD_SPLIT: f32 = 0.62;

/// Interactive panel-local state for Bespoke Unit #23 (Kapton-HN Flex & Open-Cavity Ceramic ASIC Rig).
#[derive(Clone, Copy, Debug)]
pub struct PcbKaptonState {
    pub zif_bias_on: bool,
    pub sss_backlight_on: bool,
    pub peak_hold_on: bool,
    pub ghost_ref_on: bool,
    pub bypass_on: bool,
    pub clear_peaks_epoch: u32,
    pub kapton_scatter: f32,
    pub copper_contrast: f32,
    pub ice_gold_split: f32,
}

impl Default for PcbKaptonState {
    fn default() -> Self {
        Self {
            zif_bias_on: true,
            sss_backlight_on: true,
            peak_hold_on: true,
            ghost_ref_on: false,
            bypass_on: false,
            clear_peaks_epoch: 0,
            kapton_scatter: KAPTON_DEFAULT_SCATTER,
            copper_contrast: KAPTON_DEFAULT_COPPER_CONTRAST,
            ice_gold_split: KAPTON_DEFAULT_ICE_GOLD_SPLIT,
        }
    }
}

impl PcbKaptonState {
    pub fn kapton_scatter_norm(&self) -> f32 {
        ((self.kapton_scatter - 0.25) / (1.85 - 0.25)).clamp(0.0, 1.0)
    }

    pub fn copper_contrast_norm(&self) -> f32 {
        ((self.copper_contrast - 0.25) / (1.85 - 0.25)).clamp(0.0, 1.0)
    }

    pub fn ice_gold_split_norm(&self) -> f32 {
        ((self.ice_gold_split - 0.25) / (0.90 - 0.25)).clamp(0.0, 1.0)
    }

    pub fn set_kapton_scatter_from_norm(&mut self, norm: f32) {
        self.kapton_scatter = (0.25 + fin0(norm).clamp(0.0, 1.0) * (1.85 - 0.25)).clamp(0.25, 1.85);
    }

    pub fn set_copper_contrast_from_norm(&mut self, norm: f32) {
        self.copper_contrast = (0.25 + fin0(norm).clamp(0.0, 1.0) * (1.85 - 0.25)).clamp(0.25, 1.85);
    }

    pub fn set_ice_gold_split_from_norm(&mut self, norm: f32) {
        self.ice_gold_split = (0.25 + fin0(norm).clamp(0.0, 1.0) * (0.90 - 0.25)).clamp(0.25, 0.90);
    }

    pub fn knob_norm(&self, idx: usize, input_gain_norm: f32) -> f32 {
        match idx {
            0 => self.kapton_scatter_norm(),
            1 => self.copper_contrast_norm(),
            2 => self.ice_gold_split_norm(),
            _ => fin0(input_gain_norm).clamp(0.0, 1.0),
        }
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, sonora_core::PresetParamValue)]) {
        for &(id, val) in params {
            if let sonora_core::PresetParamValue::Float(v) = val {
                let fv = fin0(v);
                match id {
                    "kapton_scatter" => self.kapton_scatter = fv.clamp(0.25, 1.85),
                    "copper_contrast" => self.copper_contrast = fv.clamp(0.25, 1.85),
                    "ice_gold_split" => self.ice_gold_split = fv.clamp(0.25, 0.90),
                    _ => {}
                }
            }
        }
    }

    pub fn silk_state_hash(&self, input_gain_norm: f32) -> i32 {
        let mut h = 0x811c_9dc5_u32;
        let bits = u8::from(self.zif_bias_on)
            | (u8::from(self.sss_backlight_on) << 1)
            | (u8::from(self.peak_hold_on) << 2)
            | (u8::from(self.ghost_ref_on) << 3)
            | (u8::from(self.bypass_on) << 4);
        let q = [
            (self.kapton_scatter * 100.0).round() as i32,
            (self.copper_contrast * 100.0).round() as i32,
            (self.ice_gold_split * 100.0).round() as i32,
            (fin0(input_gain_norm).clamp(0.0, 1.0) * 100.0).round() as i32,
            i32::from(bits),
        ];
        for v in q {
            for b in v.to_le_bytes() {
                h ^= b as u32;
                h = h.wrapping_mul(0x0100_0193);
            }
        }
        h as i32
    }
}

/// Pixel-snapped `1060 : 470` satin gunmetal-titanium probe carrier & open-cavity Kyocera ASIC layout.
#[derive(Clone, Copy, Debug)]
pub struct PcbKaptonLayout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub header_rect: [f32; 4],
    pub asic_silk_rect: [f32; 4],
    pub zif_bay_rect: [f32; 4],
    /// `[x0, y0, x1, y1]` for `ZIF LATCH / BIAS` mechanical cam-lever switch.
    pub zif_cam_rect: [f32; 4],
    /// `[cx, cy, r, 0.0]`: ice-cyan `COF BIAS` and warm amber `SUBSTRATE` `0603` status LEDs.
    pub cof_led: [f32; 4],
    pub sub_led: [f32; 4],
    pub zif_socket_rect: [f32; 4],
    pub stiffener_top_rect: [f32; 4],
    pub stiffener_bot_rect: [f32; 4],
    pub disp_bezel_rect: [f32; 4],
    pub disp_rect: [f32; 4],
    pub asic_bay_rect: [f32; 4],
    pub asic_pkg_rect: [f32; 4],
    pub asic_plaque_rect: [f32; 4],
    pub control_bay_rect: [f32; 4],
    /// `[cx, cy, r, 0.0]`: 4 corner stainless steel precision alignment dowels.
    pub dowels: [[f32; 4]; 4],
    /// `[x0, y0, x1, y1]`: 5 tactile gold-dome probe keys (`SSS`, `PK HOLD`, `GHOST`, `PK CLR`, `BYPASS`).
    pub tact_rects: [[f32; 4]; 5],
    /// `[cx, cy, r, norm]`: 4 precision micrometer vernier titanium-copper drum dials.
    pub knobs: [[f32; 4]; 4],
}

impl PcbKaptonLayout {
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
                asic_silk_rect: [0.0; 4],
                zif_bay_rect: [0.0; 4],
                zif_cam_rect: [0.0; 4],
                cof_led: [0.0; 4],
                sub_led: [0.0; 4],
                zif_socket_rect: [0.0; 4],
                stiffener_top_rect: [0.0; 4],
                stiffener_bot_rect: [0.0; 4],
                disp_bezel_rect: [0.0, 0.0, w, h],
                disp_rect: [0.0, 0.0, w, h],
                asic_bay_rect: [0.0; 4],
                asic_pkg_rect: [0.0; 4],
                asic_plaque_rect: [0.0; 4],
                control_bay_rect: [0.0; 4],
                dowels: [[0.0; 4]; 4],
                tact_rects: [[0.0; 4]; 5],
                knobs: [[0.0; 4]; 4],
            };
        }

        let max_w = (w * 0.94).min(w - 28.0).max(240.0);
        let max_h = (avail_h * 0.90).min(avail_h - 22.0).max(120.0);
        let scale = (max_w / KAPTON_DECK_REF_W).min(max_h / KAPTON_DECK_REF_H);
        let deck_w = (KAPTON_DECK_REF_W * scale).round();
        let deck_h = (KAPTON_DECK_REF_H * scale).round();
        let rx = ((w - deck_w) * 0.5).round();
        let ry = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 8.0);
        let s = deck_w / KAPTON_DECK_REF_W;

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
        let circ = |cx: f32, cy: f32, r: f32| -> [f32; 4] {
            [(rx + cx * s).round(), (ry + cy * s).round(), (r * s).max(1.8), 0.0]
        };

        let header_rect = wh(46.0, 16.0, 1014.0, 66.0);
        let s_h = (24.0 * s).round().max(6.0).min((header_rect[3] - 8.0).max(6.0));
        let s_w = (s_h * PCB_KAPTON_SILK_AR).min(header_rect[2] * 0.56);
        let s_eff_h = s_w / PCB_KAPTON_SILK_AR;
        let asic_silk_rect = [
            (header_rect[0] + 14.0 * s).round(),
            (header_rect[1] + (header_rect[3] - s_eff_h) * 0.50).round(),
            s_w,
            s_eff_h,
        ];

        let zif_bay_rect = wh(18.0, 76.0, 136.0, 368.0);
        let zif_cam_rect = box_e(28.0, 96.0, 126.0, 146.0);
        let cof_led = circ(48.0, 174.0, 4.5);
        let sub_led = circ(104.0, 174.0, 4.5);
        let zif_socket_rect = wh(74.0, 206.0, 130.0, 354.0);

        let stiffener_top_rect = wh(142.0, 74.0, 804.0, 86.0);
        let stiffener_bot_rect = wh(142.0, 358.0, 804.0, 370.0);
        let disp_bezel_rect = wh(142.0, 76.0, 804.0, 368.0);
        let disp_rect = wh(150.0, 86.0, 796.0, 358.0);

        let asic_bay_rect = wh(812.0, 76.0, 1042.0, 368.0);
        let asic_pkg_rect = wh(829.0, 92.0, 1025.0, 288.0);
        let asic_plaque_rect = wh(824.0, 300.0, 1030.0, 358.0);

        let control_bay_rect = wh(46.0, 376.0, 1014.0, 452.0);
        let dowels = [
            circ(26.0, 26.0, 9.5),
            circ(1034.0, 26.0, 9.5),
            circ(26.0, 444.0, 9.5),
            circ(1034.0, 444.0, 9.5),
        ];
        let tact_rects = [
            box_e(52.0, 404.0, 117.0, 442.0),
            box_e(125.0, 404.0, 190.0, 442.0),
            box_e(198.0, 404.0, 263.0, 442.0),
            box_e(271.0, 404.0, 336.0, 442.0),
            box_e(344.0, 404.0, 409.0, 442.0),
        ];
        let knobs = [
            [(rx + 532.0 * s).round(), (ry + 414.0 * s).round(), (15.5 * s).max(4.0), 0.5],
            [(rx + 682.0 * s).round(), (ry + 414.0 * s).round(), (15.5 * s).max(4.0), 0.5],
            [(rx + 832.0 * s).round(), (ry + 414.0 * s).round(), (15.5 * s).max(4.0), 0.5],
            [(rx + 984.0 * s).round(), (ry + 414.0 * s).round(), (18.5 * s).max(4.8), 0.5],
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
            asic_silk_rect,
            zif_bay_rect,
            zif_cam_rect,
            cof_led,
            sub_led,
            zif_socket_rect,
            stiffener_top_rect,
            stiffener_bot_rect,
            disp_bezel_rect,
            disp_rect,
            asic_bay_rect,
            asic_pkg_rect,
            asic_plaque_rect,
            control_bay_rect,
            dowels,
            tact_rects,
            knobs,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.disp_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.disp_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    pub fn hit_test_zif_cam(&self, x: f32, y: f32) -> bool {
        let r = self.zif_cam_rect;
        self.is_faceplate_2d && x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]
    }

    pub fn hit_test_tact(&self, x: f32, y: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        self.tact_rects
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
}

/// 16-byte-aligned uniform buffer for `faceplate_pcb_kapton.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct PcbKaptonUniform {
    pub canvas_and_mode: [f32; 4],    // [vp_w, vp_h, top_inset, is_faceplate_2d]
    pub deck_rect: [f32; 4],          // [x, y, w, h]
    pub header_rect: [f32; 4],        // [x, y, w, h]
    pub asic_silk_rect: [f32; 4],     // [x, y, w, h]
    pub zif_bay_rect: [f32; 4],       // [x, y, w, h]
    pub zif_cam_rect: [f32; 4],       // [x0, y0, x1, y1]
    pub zif_socket_rect: [f32; 4],    // [x, y, w, h]
    pub cof_led: [f32; 4],            // [cx, cy, r, intensity]
    pub sub_led: [f32; 4],            // [cx, cy, r, intensity]
    pub stiffener_top_rect: [f32; 4], // [x, y, w, h]
    pub stiffener_bot_rect: [f32; 4], // [x, y, w, h]
    pub disp_bezel_rect: [f32; 4],    // [x, y, w, h]
    pub disp_rect: [f32; 4],          // [x, y, w, h]
    pub asic_bay_rect: [f32; 4],      // [x, y, w, h]
    pub asic_pkg_rect: [f32; 4],      // [x, y, w, h]
    pub asic_plaque_rect: [f32; 4],   // [x, y, w, h]
    pub control_bay_rect: [f32; 4],   // [x, y, w, h]
    pub scale_and_hover: [f32; 4],    // [unit_s, hovered_btn, hovered_knob, zif_bias_on]
    pub tact_states: [f32; 4],        // [sss_on, peak_hold_on, ghost_ref_on, bypass_on]
    pub params_a: [f32; 4],           // [kapton_scatter, copper_contrast, ice_gold_split, 0.0]
    pub dowels: [[f32; 4]; 4],
    pub tact_rects: [[f32; 4]; 5],
    pub knobs: [[f32; 4]; 4],
    pub cavity_radiance: [[f32; 4]; 4],
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pcb_kapton_uniform_aligned_and_layout_disjoint_including_mobile() {
        assert_eq!(std::mem::size_of::<PcbKaptonUniform>() % 16, 0);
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
            let l = PcbKaptonLayout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            assert!(l.deck_rect[2] > 0.0 && l.deck_rect[3] > 0.0);
            assert!(l.disp_rect[2] > 0.0 && l.disp_rect[3] > 0.0);
            // Major bay disjointness.
            assert!(l.zif_bay_rect[0] + l.zif_bay_rect[2] <= l.disp_bezel_rect[0] + 0.5, "zif hits disp at {vw}x{vh}");
            assert!(l.disp_bezel_rect[0] + l.disp_bezel_rect[2] <= l.asic_bay_rect[0] + 0.5, "disp hits asic at {vw}x{vh}");
            assert!(l.header_rect[1] + l.header_rect[3] <= l.disp_bezel_rect[1] + 0.5, "hdr hits disp at {vw}x{vh}");
            assert!(l.control_bay_rect[1] >= l.disp_bezel_rect[1] + l.disp_bezel_rect[3] - 0.5, "ctrl hits disp at {vw}x{vh}");
            // ASIC package clear of plaque.
            assert!(l.asic_pkg_rect[1] + l.asic_pkg_rect[3] < l.asic_plaque_rect[1], "asic pkg hits plaque at {vw}x{vh}");
            // ZIF cam lever clear of LEDs and ribbon socket.
            assert!(l.zif_cam_rect[3] < l.cof_led[1] - l.cof_led[2], "zif cam hits cof_led at {vw}x{vh}");
            assert!(l.cof_led[1] + l.cof_led[2] < l.zif_socket_rect[1], "cof_led hits socket at {vw}x{vh}");
            // Corner dowels stay strictly outside header and control bay X spans.
            for (di, d) in l.dowels.iter().enumerate() {
                if di == 0 || di == 2 {
                    assert!(d[0] + d[2] <= l.header_rect[0] + 0.5, "dowel {di} hits hdr/ctrl at {vw}x{vh}");
                } else {
                    assert!(d[0] - d[2] >= l.header_rect[0] + l.header_rect[2] - 0.5, "dowel {di} hits hdr/ctrl at {vw}x{vh}");
                }
            }
            // All 6 interactive rectangles pairwise disjoint.
            let boxes: [[f32; 4]; 6] = [
                l.zif_cam_rect,
                l.tact_rects[0],
                l.tact_rects[1],
                l.tact_rects[2],
                l.tact_rects[3],
                l.tact_rects[4],
            ];
            for i in 0..boxes.len() {
                for j in (i + 1)..boxes.len() {
                    let (a, b) = (boxes[i], boxes[j]);
                    let ov = a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
                    assert!(!ov, "control box {i} overlaps {j} at {vw}x{vh}: {a:?} vs {b:?}");
                }
            }
            // Vernier drum dials disjoint from cutout, tact keys, and each other.
            let dr = l.disp_rect;
            for (ki, k) in l.knobs.iter().enumerate() {
                assert!(k[1] - k[2] >= dr[1] + dr[3] - 0.5, "knob {ki} hits cutout at {vw}x{vh}");
                assert!(k[0] - k[2] > l.tact_rects[4][2], "knob {ki} hits tact bank at {vw}x{vh}");
                for (kj, m) in l.knobs.iter().enumerate().skip(ki + 1) {
                    let d = ((k[0] - m[0]).powi(2) + (k[1] - m[1]).powi(2)).sqrt();
                    assert!(d > k[2] + m[2], "knob {ki} overlaps {kj} at {vw}x{vh}");
                }
            }
            // Right-aligned knob label intervals stay disjoint from preceding knob & tact bank.
            let s = l.unit_s;
            let k0_lbl_x0 = l.knobs[0][0] - l.knobs[0][2] - 10.0 * s - 84.0 * s;
            assert!(k0_lbl_x0 >= l.tact_rects[4][2] + 2.0 * s, "knob 0 label hits tact bank at {vw}x{vh}");
            for ki in 1..4 {
                let lbl_x0 = l.knobs[ki][0] - l.knobs[ki][2] - 10.0 * s - 96.0 * s;
                let prev_x1 = l.knobs[ki - 1][0] + l.knobs[ki - 1][2];
                assert!(lbl_x0 >= prev_x1 + 2.0 * s, "knob {ki} label hits knob {} at {vw}x{vh}", ki - 1);
            }
        }
    }
}
