use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresentationMode};

pub const ENIG_DECK_REF_W: f32 = 1060.0;
pub const ENIG_DECK_REF_H: f32 = 470.0;
pub const PCB_ENIG32_SILK_AR: f32 = 1045.0 / 60.0;

pub const ENIG_DEFAULT_TRACE_PULSE: f32 = 1.10;
pub const ENIG_DEFAULT_SPECULAR: f32 = 1.05;
pub const ENIG_DEFAULT_VIA_HALO: f32 = 0.85;

/// Interactive panel-local state for Bespoke Unit #22 (`ENIG-32` CNC ESD Metrology Test Jig).
#[derive(Clone, Copy, Debug)]
pub struct PcbEnigState {
    pub power_on: bool,
    /// `SW1`: `[0: PEAK HOLD, 1: TRACE PULSE, 2: GHOST REF, 3: -10dB PAD]`.
    pub dip_switches: [bool; 4],
    pub bypass_on: bool,
    pub clear_peaks_epoch: u32,
    pub trace_pulse: f32,
    pub enig_specular: f32,
    pub via_halo: f32,
}

impl Default for PcbEnigState {
    fn default() -> Self {
        Self {
            power_on: true,
            dip_switches: [true, true, false, false],
            bypass_on: false,
            clear_peaks_epoch: 0,
            trace_pulse: ENIG_DEFAULT_TRACE_PULSE,
            enig_specular: ENIG_DEFAULT_SPECULAR,
            via_halo: ENIG_DEFAULT_VIA_HALO,
        }
    }
}

impl PcbEnigState {
    pub fn trace_pulse_norm(&self) -> f32 {
        ((self.trace_pulse - 0.15) / (1.85 - 0.15)).clamp(0.0, 1.0)
    }

    pub fn enig_specular_norm(&self) -> f32 {
        ((self.enig_specular - 0.25) / (1.80 - 0.25)).clamp(0.0, 1.0)
    }

    pub fn via_halo_norm(&self) -> f32 {
        ((self.via_halo - 0.10) / (1.60 - 0.10)).clamp(0.0, 1.0)
    }

    pub fn set_trace_pulse_from_norm(&mut self, norm: f32) {
        self.trace_pulse = (0.15 + fin0(norm).clamp(0.0, 1.0) * (1.85 - 0.15)).clamp(0.15, 1.85);
    }

    pub fn set_enig_specular_from_norm(&mut self, norm: f32) {
        self.enig_specular = (0.25 + fin0(norm).clamp(0.0, 1.0) * (1.80 - 0.25)).clamp(0.25, 1.80);
    }

    pub fn set_via_halo_from_norm(&mut self, norm: f32) {
        self.via_halo = (0.10 + fin0(norm).clamp(0.0, 1.0) * (1.60 - 0.10)).clamp(0.10, 1.60);
    }

    pub fn knob_norm(&self, idx: usize, input_gain_norm: f32) -> f32 {
        match idx {
            0 => self.trace_pulse_norm(),
            1 => self.enig_specular_norm(),
            2 => self.via_halo_norm(),
            _ => fin0(input_gain_norm).clamp(0.0, 1.0),
        }
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, sonora_core::PresetParamValue)]) {
        for &(id, val) in params {
            if let sonora_core::PresetParamValue::Float(v) = val {
                let fv = fin0(v);
                match id {
                    "trace_pulse" => self.trace_pulse = fv.clamp(0.15, 1.85),
                    "enig_specular" => self.enig_specular = fv.clamp(0.25, 1.80),
                    "via_halo" => self.via_halo = fv.clamp(0.10, 1.60),
                    _ => {}
                }
            }
        }
    }

    pub fn silk_state_hash(&self, input_gain_norm: f32) -> i32 {
        let mut h = 0x811c_9dc5_u32;
        let dip_bits = u8::from(self.dip_switches[0])
            | (u8::from(self.dip_switches[1]) << 1)
            | (u8::from(self.dip_switches[2]) << 2)
            | (u8::from(self.dip_switches[3]) << 3);
        let q = [
            (self.trace_pulse * 100.0).round() as i32,
            (self.enig_specular * 100.0).round() as i32,
            (self.via_halo * 100.0).round() as i32,
            (fin0(input_gain_norm).clamp(0.0, 1.0) * 100.0).round() as i32,
            i32::from(self.power_on),
            i32::from(self.bypass_on),
            i32::from(dip_bits),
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

/// Pixel-snapped `1060 : 470` CNC ESD metrology bench jig & matte-black FR-4 carrier layout.
#[derive(Clone, Copy, Debug)]
pub struct PcbEnigLayout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub bulkhead_rect: [f32; 4],
    pub pcb_rect: [f32; 4],
    pub header_rect: [f32; 4],
    pub fab_silk_rect: [f32; 4],
    pub frontend_rect: [f32; 4],
    pub asic_rect: [f32; 4],
    pub dip_bank_rect: [f32; 4],
    pub disp_bezel_rect: [f32; 4],
    pub disp_rect: [f32; 4],
    pub trim_bay_rect: [f32; 4],
    /// `[x0, y0, x1, y1]` for `+5V / HV RAIL` gold toggle switch.
    pub rail_toggle_rect: [f32; 4],
    /// `[cx, cy, r, 0.0]`: emerald `PLL LOCK` and amber `OCXO` `0603` SMD LEDs.
    pub pll_led: [f32; 4],
    pub ocxo_led: [f32; 4],
    /// `[cx, cy, r, 0.0]`: 4 corner gold M3 hex standoffs with star-ground washers.
    pub standoffs: [[f32; 4]; 4],
    /// `[cx, cy, r, 0.0]`: 3 left bulkhead gold `50-OHM` SMA coax jacks (`L-IN`, `R-IN`, `10M OCXO`).
    pub sma_jacks: [[f32; 4]; 3],
    /// `[cx, cy, r, 0.0]`: 3 IPC optical fiducial targets on carrier PCB.
    pub fiducials: [[f32; 4]; 3],
    /// `[x0, y0, x1, y1]`: `SW1` 4-position gold piano DIP-switch rockers.
    pub dip_rects: [[f32; 4]; 4],
    /// `[x0, y0, x1, y1]`: 3 tactile gold-dome PCB micro-switches (`CAL/FLAT`, `PEAK CLR`, `BYPASS`).
    pub tact_rects: [[f32; 4]; 3],
    /// `[cx, cy, r, norm]`: `0..2` cermet trimpots (`TRACE PULSE`, `ENIG SPEC`, `VIA HALO`), `3` `INPUT LEVEL`.
    pub knobs: [[f32; 4]; 4],
}

impl PcbEnigLayout {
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
                bulkhead_rect: [0.0; 4],
                pcb_rect: [0.0, 0.0, w, h],
                header_rect: [0.0; 4],
                fab_silk_rect: [0.0; 4],
                frontend_rect: [0.0; 4],
                asic_rect: [0.0; 4],
                dip_bank_rect: [0.0; 4],
                disp_bezel_rect: [0.0, 0.0, w, h],
                disp_rect: [0.0, 0.0, w, h],
                trim_bay_rect: [0.0; 4],
                rail_toggle_rect: [0.0; 4],
                pll_led: [0.0; 4],
                ocxo_led: [0.0; 4],
                standoffs: [[0.0; 4]; 4],
                sma_jacks: [[0.0; 4]; 3],
                fiducials: [[0.0; 4]; 3],
                dip_rects: [[0.0; 4]; 4],
                tact_rects: [[0.0; 4]; 3],
                knobs: [[0.0; 4]; 4],
            };
        }

        let max_w = (w * 0.94).min(w - 28.0).max(240.0);
        let max_h = (avail_h * 0.90).min(avail_h - 22.0).max(120.0);
        let scale = (max_w / ENIG_DECK_REF_W).min(max_h / ENIG_DECK_REF_H);
        let deck_w = (ENIG_DECK_REF_W * scale).round();
        let deck_h = (ENIG_DECK_REF_H * scale).round();
        let rx = ((w - deck_w) * 0.5).round();
        let ry = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 8.0);
        let s = deck_w / ENIG_DECK_REF_W;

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

        let bulkhead_rect = wh(8.0, 62.0, 52.0, 408.0);
        let pcb_rect = wh(58.0, 14.0, 1038.0, 456.0);
        let header_rect = wh(72.0, 24.0, 1024.0, 68.0);

        let f_h = (25.0 * s).round().max(6.0).min((header_rect[3] - 8.0).max(6.0));
        let f_w = (f_h * PCB_ENIG32_SILK_AR).min(header_rect[2] * 0.62);
        let f_eff_h = f_w / PCB_ENIG32_SILK_AR;
        let fab_silk_rect = [
            (header_rect[0] + 14.0 * s).round(),
            (header_rect[1] + (header_rect[3] - f_eff_h) * 0.50).round(),
            f_w,
            f_eff_h,
        ];

        let frontend_rect = wh(72.0, 78.0, 308.0, 442.0);
        let rail_toggle_rect = box_e(84.0, 88.0, 138.0, 126.0);
        let pll_led = circ(180.0, 101.0, 4.6);
        let ocxo_led = circ(248.0, 101.0, 4.6);
        let asic_rect = wh(116.0, 148.0, 232.0, 264.0);
        let dip_bank_rect = wh(82.0, 294.0, 298.0, 356.0);
        let dip_rects = [
            box_e(92.0, 302.0, 136.0, 348.0),
            box_e(142.0, 302.0, 186.0, 348.0),
            box_e(192.0, 302.0, 236.0, 348.0),
            box_e(242.0, 302.0, 286.0, 348.0),
        ];
        let tact_rects = [
            box_e(82.0, 386.0, 148.0, 426.0),
            box_e(157.0, 386.0, 223.0, 426.0),
            box_e(232.0, 386.0, 298.0, 426.0),
        ];

        let disp_bezel_rect = wh(318.0, 78.0, 1024.0, 366.0);
        let disp_rect = wh(326.0, 86.0, 1016.0, 358.0);
        let trim_bay_rect = wh(318.0, 374.0, 1024.0, 442.0);

        let standoffs = [
            circ(24.0, 24.0, 10.5),
            circ(1036.0, 24.0, 10.5),
            circ(24.0, 446.0, 10.5),
            circ(1036.0, 446.0, 10.5),
        ];
        let sma_jacks = [
            circ(30.0, 122.0, 13.5),
            circ(30.0, 235.0, 13.5),
            circ(30.0, 348.0, 13.5),
        ];
        let fiducials = [
            circ(66.0, 22.0, 4.2),
            circ(1030.0, 22.0, 4.2),
            circ(66.0, 448.0, 4.2),
        ];
        let knobs = [
            [(rx + 452.0 * s).round(), (ry + 408.0 * s).round(), (15.5 * s).max(4.0), 0.5],
            [(rx + 626.0 * s).round(), (ry + 408.0 * s).round(), (15.5 * s).max(4.0), 0.5],
            [(rx + 800.0 * s).round(), (ry + 408.0 * s).round(), (15.5 * s).max(4.0), 0.5],
            [(rx + 982.0 * s).round(), (ry + 408.0 * s).round(), (20.0 * s).max(5.0), 0.5],
        ];

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            scale,
            unit_s: s,
            deck_rect: [rx, ry, deck_w, deck_h],
            bulkhead_rect,
            pcb_rect,
            header_rect,
            fab_silk_rect,
            frontend_rect,
            asic_rect,
            dip_bank_rect,
            disp_bezel_rect,
            disp_rect,
            trim_bay_rect,
            rail_toggle_rect,
            pll_led,
            ocxo_led,
            standoffs,
            sma_jacks,
            fiducials,
            dip_rects,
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

    pub fn hit_test_rail_toggle(&self, x: f32, y: f32) -> bool {
        let r = self.rail_toggle_rect;
        self.is_faceplate_2d && x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]
    }

    pub fn hit_test_dip(&self, x: f32, y: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        self.dip_rects
            .iter()
            .position(|b| x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])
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

/// 16-byte-aligned uniform buffer for `faceplate_pcb_enig.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct PcbEnigUniform {
    pub canvas_and_mode: [f32; 4],  // [vp_w, vp_h, top_inset, is_faceplate_2d]
    pub deck_rect: [f32; 4],        // [x, y, w, h]
    pub bulkhead_rect: [f32; 4],    // [x, y, w, h]
    pub pcb_rect: [f32; 4],         // [x, y, w, h]
    pub header_rect: [f32; 4],      // [x, y, w, h]
    pub fab_silk_rect: [f32; 4],    // [x, y, w, h]
    pub frontend_rect: [f32; 4],    // [x, y, w, h]
    pub asic_rect: [f32; 4],        // [x, y, w, h]
    pub dip_bank_rect: [f32; 4],    // [x, y, w, h]
    pub disp_bezel_rect: [f32; 4],  // [x, y, w, h]
    pub disp_rect: [f32; 4],        // [x, y, w, h]
    pub trim_bay_rect: [f32; 4],    // [x, y, w, h]
    pub rail_toggle_rect: [f32; 4], // [x0, y0, x1, y1]
    pub pll_led: [f32; 4],          // [cx, cy, r, intensity]
    pub ocxo_led: [f32; 4],         // [cx, cy, r, intensity]
    pub scale_and_hover: [f32; 4],  // [unit_s, hovered_ctrl_kind_idx, hovered_knob, power_on]
    pub dip_states: [f32; 4],       // [peak_hold, trace_pulse, ghost_ref, pad_10db]
    pub flags: [f32; 4],            // [bypass_on, enig_spec, via_halo, 0.0]
    pub standoffs: [[f32; 4]; 4],
    pub sma_jacks: [[f32; 4]; 3],
    pub fiducials: [[f32; 4]; 3],
    pub dip_rects: [[f32; 4]; 4],
    pub tact_rects: [[f32; 4]; 3],
    pub knobs: [[f32; 4]; 4],
    pub cavity_radiance: [[f32; 4]; 4],
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pcb_enig_uniform_aligned_and_layout_disjoint_including_mobile() {
        assert_eq!(std::mem::size_of::<PcbEnigUniform>() % 16, 0);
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
            let l = PcbEnigLayout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            assert!(l.deck_rect[2] > 0.0 && l.deck_rect[3] > 0.0);
            assert!(l.disp_rect[2] > 0.0 && l.disp_rect[3] > 0.0);
            // Frontend strictly left of display bezel.
            assert!(
                l.frontend_rect[0] + l.frontend_rect[2] <= l.disp_bezel_rect[0] + 0.5,
                "frontend overlaps display bezel at {vw}x{vh}"
            );
            // Trim bay strictly below display bezel.
            assert!(
                l.trim_bay_rect[1] >= l.disp_bezel_rect[1] + l.disp_bezel_rect[3] - 0.5,
                "trim bay overlaps display bezel at {vw}x{vh}"
            );
            // Bulkhead strictly left of carrier PCB.
            assert!(
                l.bulkhead_rect[0] + l.bulkhead_rect[2] <= l.pcb_rect[0] + 0.5,
                "bulkhead overlaps PCB at {vw}x{vh}"
            );
            // Verify every rectangular interactive box is pairwise disjoint (toggle + 4 DIP + 3 tact).
            let boxes: [[f32; 4]; 8] = [
                l.rail_toggle_rect,
                l.dip_rects[0],
                l.dip_rects[1],
                l.dip_rects[2],
                l.dip_rects[3],
                l.tact_rects[0],
                l.tact_rects[1],
                l.tact_rects[2],
            ];
            for i in 0..boxes.len() {
                for j in (i + 1)..boxes.len() {
                    let (a, b) = (boxes[i], boxes[j]);
                    let ov = a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
                    assert!(!ov, "control box {i} overlaps {j} at {vw}x{vh}: {a:?} vs {b:?}");
                }
            }
            // Verify trimpot/encoder circles are disjoint from each other and from display cutout.
            let dr = l.disp_rect;
            for (ki, k) in l.knobs.iter().enumerate() {
                assert!(k[1] - k[2] >= dr[1] + dr[3] - 0.5, "knob {ki} hits cutout at {vw}x{vh}");
                for (kj, m) in l.knobs.iter().enumerate().skip(ki + 1) {
                    let d = ((k[0] - m[0]).powi(2) + (k[1] - m[1]).powi(2)).sqrt();
                    assert!(d > k[2] + m[2], "knob {ki} overlaps {kj} at {vw}x{vh}");
                }
            }
            // QFP-64 ASIC body stays clear of DIP bank and rail toggle.
            let asic_y1 = l.asic_rect[1] + l.asic_rect[3];
            assert!(l.rail_toggle_rect[3] < l.asic_rect[1], "toggle hits ASIC at {vw}x{vh}");
            assert!(asic_y1 < l.dip_bank_rect[1], "ASIC hits DIP bank at {vw}x{vh}");
        }
    }
}
