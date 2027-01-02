use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_car_pioneer_carrozzeria::CARROZZERIA_NUM_BANDS;

/// Authentic 2001 JDM Pioneer Carrozzeria FH-P999MDR 2-DIN (`178 x 100 mm`) silhouette.
pub const CARROZZERIA_DECK_REF_W: f32 = 960.0;
pub const CARROZZERIA_DECK_REF_H: f32 = 520.0;
pub const PIONEER_BADGE_AR: f32 = 796.0 / 157.0;
pub const CARROZZERIA_SILK_AR: f32 = 835.0 / 72.0;

pub const CARROZZERIA_DIMMER_CYCLE: [f32; 3] = [1.00, 1.25, 0.72];
pub const CARROZZERIA_PRESET_OFFSETS_15: [[f32; CARROZZERIA_NUM_BANDS]; 6] = [
    [0.0; CARROZZERIA_NUM_BANDS],
    [1.5, 1.2, 0.5, 0.0, -0.5, 0.0, 0.5, 0.8, 1.0, 1.2, 1.5, 1.2, 1.0, 0.8, 0.5],
    [3.0, 2.5, 1.5, 0.0, -1.0, -1.0, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 2.0, 1.5, 1.0],
    [-1.0, -0.5, 0.0, 0.8, 1.5, 2.2, 2.5, 2.2, 1.5, 0.8, 0.0, -0.5, -0.5, -1.0, -1.0],
    [4.0, 3.2, 2.0, 0.5, -0.5, -0.8, -0.5, 0.0, 0.8, 1.5, 2.0, 2.2, 2.0, 1.5, 1.2],
    [0.5, 0.5, 0.2, 0.0, 0.0, 0.0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2, 1.4, 1.2, 1.0],
];

/// Interactive panel-local state for `car-pioneer-carrozzeria` (`2001 Carrozzeria FH-P999MDR`).
#[derive(Clone, Copy, Debug)]
pub struct CarrozzeriaFhp999State {
    pub pwr_off: bool,
    pub att_on: bool,
    /// `0 = 3D STAGE REFLECTION`, `1 = DUAL-SLOPE PRISM RTA`, `2 = SFC STUDIO HORIZON`.
    pub theater_mode: u8,
    /// `0 = STUDIO`, `1 = JAZZ`, `2 = CLUB`, `3 = CONCERT`, `4 = FLAT`.
    pub sfc_mode: u8,
    pub oel_dimmer: f32,
    pub auto_eq_on: bool,
    pub eq_enabled: bool,
    pub mdlp_rec: bool,
    pub preset_idx: u8,
    pub user_eq_offset_db: [f32; CARROZZERIA_NUM_BANDS],
    pub selected_band: u8,
    pub vol_override: Option<f32>,
    pub source_idx: u8,
    pub cd_eject_pulse: f32,
    pub md_eject_pulse: f32,
}

impl Default for CarrozzeriaFhp999State {
    fn default() -> Self {
        Self {
            pwr_off: false,
            att_on: false,
            theater_mode: 0,
            sfc_mode: 0,
            oel_dimmer: 1.00,
            auto_eq_on: true,
            eq_enabled: true,
            mdlp_rec: false,
            preset_idx: 0,
            user_eq_offset_db: [0.0; CARROZZERIA_NUM_BANDS],
            selected_band: 7,
            vol_override: None,
            source_idx: 0,
            cd_eject_pulse: 0.0,
            md_eject_pulse: 0.0,
        }
    }
}

impl CarrozzeriaFhp999State {
    pub fn effective_volume_norm(&self, host_input_gain_norm: f32) -> f32 {
        self.vol_override
            .unwrap_or_else(|| fin0(host_input_gain_norm))
            .clamp(0.0, 1.0)
    }

    pub fn dimmer_norm(&self) -> f32 {
        ((self.oel_dimmer - 0.55) / 0.80).clamp(0.0, 1.0)
    }

    pub fn cycle_theater_mode(&mut self) -> u8 {
        self.theater_mode = (self.theater_mode + 1) % 3;
        self.theater_mode
    }

    pub fn cycle_sfc_mode(&mut self) -> u8 {
        self.sfc_mode = (self.sfc_mode + 1) % 5;
        self.eq_enabled = true;
        self.sfc_mode
    }

    pub fn cycle_dimmer(&mut self) -> f32 {
        self.oel_dimmer = if self.oel_dimmer < 0.88 {
            CARROZZERIA_DIMMER_CYCLE[0]
        } else if self.oel_dimmer < 1.12 {
            CARROZZERIA_DIMMER_CYCLE[1]
        } else {
            CARROZZERIA_DIMMER_CYCLE[2]
        };
        self.oel_dimmer
    }

    pub fn step_band(&mut self, delta: i32) -> u8 {
        let next = (self.selected_band as i32 + delta).rem_euclid(CARROZZERIA_NUM_BANDS as i32);
        self.selected_band = next as u8;
        self.selected_band
    }

    pub fn nudge_selected_db(&mut self, delta: f32) -> f32 {
        let i = self.selected_band.min((CARROZZERIA_NUM_BANDS - 1) as u8) as usize;
        self.user_eq_offset_db[i] = (fin0(self.user_eq_offset_db[i]) + fin0(delta)).clamp(-6.0, 6.0);
        self.eq_enabled = true;
        self.user_eq_offset_db[i]
    }

    pub fn select_preset(&mut self, idx: u8) -> u8 {
        let p = idx.min(5);
        self.preset_idx = p;
        self.user_eq_offset_db = CARROZZERIA_PRESET_OFFSETS_15[p as usize];
        self.eq_enabled = true;
        p
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("fhp999_disp_theater", PresetParamValue::Choice(i)) => {
                    self.theater_mode = (i as u8).min(2);
                }
                ("fhp999_disp_theater", PresetParamValue::Float(v)) => {
                    self.theater_mode = fin0(v).round().clamp(0.0, 2.0) as u8;
                }
                ("fhp999_sfc_mode", PresetParamValue::Choice(i)) => {
                    self.sfc_mode = (i as u8).min(4);
                }
                ("fhp999_sfc_mode", PresetParamValue::Float(v)) => {
                    self.sfc_mode = fin0(v).round().clamp(0.0, 4.0) as u8;
                }
                ("fhp999_oel_dimmer", PresetParamValue::Float(v)) => {
                    self.oel_dimmer = fin0(v).clamp(0.55, 1.35);
                }
                _ => {}
            }
        }
    }
}

/// Deterministic integer-snapped `960 : 520` 2-DIN layout for `car-pioneer-carrozzeria`.
/// Zero overlapping controls, slots, decals, or display cutouts across `390x844` .. `5120x2160`.
#[derive(Clone, Copy, Debug)]
pub struct CarrozzeriaFhp999Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub cd_slot_rect: [f32; 4],
    pub md_slot_rect: [f32; 4],
    pub preset_well_rect: [f32; 4],
    pub pioneer_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub rocker_housing_rect: [f32; 4],
    /// `[cx, cy, r, vol_norm]` large left pop-out rotary cylinder.
    pub knob_vol: [f32; 4],
    /// `0=CD EJECT, 1=BAND/ESC, 2=ENT, 3=DISP/SCRL,`
    /// `4=UP, 5=DOWN, 6=LEFT, 7=RIGHT, 8=PUSH MENU,`
    /// `9=SFC, 10=EQ, 11=MD REC, 12=MD EJECT, 13..=18=PRESET 1..6, 19=ATT/OFF`.
    pub buttons: [[f32; 4]; 20],
}

impl CarrozzeriaFhp999Layout {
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
                fascia_rect: [0.0, 0.0, w, h],
                cd_slot_rect: [0.0; 4],
                md_slot_rect: [0.0; 4],
                preset_well_rect: [0.0; 4],
                pioneer_badge_rect: [0.0; 4],
                model_silk_rect: [0.0; 4],
                vfd_bezel_rect: [0.0, 0.0, w, h],
                vfd_rect: [0.0, 0.0, w, h],
                rocker_housing_rect: [0.0; 4],
                knob_vol: [0.0; 4],
                buttons: [[0.0; 4]; 20],
            };
        }

        let max_w = (w * 0.90).min((w - 28.0).max(240.0)).max(240.0);
        let h_frac = if avail_h < 460.0 {
            0.86
        } else if w / avail_h > 2.6 {
            0.80
        } else {
            0.78
        };
        let max_h = (avail_h * h_frac).min((avail_h - 24.0).max(120.0)).max(120.0);
        let scale = (max_w / CARROZZERIA_DECK_REF_W).min(max_h / CARROZZERIA_DECK_REF_H);
        let dw = (CARROZZERIA_DECK_REF_W * scale).round().max(180.0);
        let dh = (CARROZZERIA_DECK_REF_H * scale).round().max(96.0);
        let dx = ((w - dw) * 0.5).round();
        let dy = (inset + (avail_h - dh) * 0.50).round().max(inset + 10.0);
        let s = dw / CARROZZERIA_DECK_REF_W;

        let r = |x: f32, y: f32, rw: f32, rh: f32| -> [f32; 4] {
            [(dx + x * s).round(), (dy + y * s).round(), (rw * s).round(), (rh * s).round()]
        };
        let mb = |x0: f32, y0: f32, x1: f32, y1: f32| -> [f32; 4] {
            [(dx + x0 * s).round(), (dy + y0 * s).round(), (dx + x1 * s).round(), (dy + y1 * s).round()]
        };

        let mut buttons = [[0.0_f32; 4]; 20];
        buttons[0] = mb(774.0, 28.0, 838.0, 62.0); // CD EJECT
        buttons[1] = mb(34.0, 256.0, 174.0, 290.0); // BAND/ESC
        buttons[2] = mb(34.0, 298.0, 174.0, 332.0); // ENT
        buttons[3] = mb(34.0, 340.0, 174.0, 374.0); // DISP/SCRL

        // Right 4-way cross-pad rocker (`AUDIO / TRACK / FOLDER`) + dished center cap.
        buttons[4] = mb(836.0, 118.0, 876.0, 150.0); // UP
        buttons[5] = mb(836.0, 206.0, 876.0, 238.0); // DOWN
        buttons[6] = mb(796.0, 158.0, 828.0, 198.0); // LEFT
        buttons[7] = mb(884.0, 158.0, 916.0, 198.0); // RIGHT
        buttons[8] = mb(834.0, 156.0, 878.0, 200.0); // PUSH MENU / AUTO-EQ

        buttons[9] = mb(786.0, 256.0, 926.0, 290.0); // SFC
        buttons[10] = mb(786.0, 298.0, 926.0, 332.0); // EQ
        buttons[11] = mb(786.0, 340.0, 926.0, 374.0); // MD REC / COMP
        buttons[12] = mb(736.0, 396.0, 800.0, 430.0); // MD EJECT

        for i in 0..6 {
            let x0 = 206.0 + i as f32 * 92.0;
            buttons[13 + i] = mb(x0, 450.0, x0 + 82.0, 484.0);
        }
        buttons[19] = mb(34.0, 450.0, 174.0, 484.0); // ATT / OFF

        // Both emblems sit strictly inside the dark obsidian-sapphire bezel brow/skirt for razor contrast.
        let pio_h = (19.0 * s).round().max(6.0);
        let pio_w = (pio_h * PIONEER_BADGE_AR).round();
        let mod_h = (18.0 * s).round().max(6.0);
        let mod_w = (mod_h * CARROZZERIA_SILK_AR).round();

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            unit_s: s,
            deck_rect: [dx, dy, dw, dh],
            fascia_rect: r(14.0, 12.0, 932.0, 496.0),
            cd_slot_rect: r(186.0, 28.0, 572.0, 34.0),
            md_slot_rect: r(236.0, 396.0, 488.0, 34.0),
            preset_well_rect: r(196.0, 444.0, 568.0, 46.0),
            pioneer_badge_rect: [(dx + 214.0 * s).round(), (dy + 85.0 * s).round(), pio_w, pio_h],
            model_silk_rect: [(dx + 214.0 * s).round(), (dy + 353.0 * s).round(), mod_w, mod_h],
            vfd_bezel_rect: r(196.0, 76.0, 568.0, 304.0),
            vfd_rect: r(213.0, 114.0, 534.0, 230.0),
            rocker_housing_rect: r(792.0, 114.0, 128.0, 128.0),
            knob_vol: [
                (dx + 104.0 * s).round(),
                (dy + 178.0 * s).round(),
                (52.0 * s).round().max(12.0),
                0.72,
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

    pub fn hit_test_knob(&self, px: f32, py: f32) -> bool {
        if !self.is_faceplate_2d {
            return false;
        }
        let k = self.knob_vol;
        let (dx, dy) = (px - k[0], py - k[1]);
        let r = k[2] + 8.0 * self.unit_s;
        dx * dx + dy * dy <= r * r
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

/// 16-byte-aligned uniform buffer for `faceplate_pioneer_carrozzeria.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct CarrozzeriaFhp999Uniform {
    pub canvas_and_mode: [f32; 4], // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub cd_slot_rect: [f32; 4],
    pub md_slot_rect: [f32; 4],
    pub preset_well_rect: [f32; 4],
    pub pioneer_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub rocker_housing_rect: [f32; 4],
    /// `[unit_s, oel_dimmer, pwr_off_01, avg_radiosity]`.
    pub optics: [f32; 4],
    /// `[hovered_btn, hovered_knob_01, cd_eject_pulse, md_eject_pulse]`.
    pub interact: [f32; 4],
    /// `[cx, cy, r, vol_norm]`.
    pub knob_vol: [f32; 4],
    pub buttons: [[f32; 4]; 20],
    /// `[lit_01, r, g, b]` per button.
    pub btn_states: [[f32; 4]; 20],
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
    fn carrozzeria_layout_zero_overlaps_and_decals_seated_on_obsidian_bezel() {
        assert_eq!(std::mem::size_of::<CarrozzeriaFhp999Uniform>() % 16, 0);
        for (w, h) in [
            (390, 844),
            (1120, 320),
            (1280, 720),
            (1920, 1080),
            (5120, 420),
            (5120, 1440),
            (5120, 2160),
        ] {
            let l = CarrozzeriaFhp999Layout::compute(w, h, 48.0, PresentationMode::FrontFaceplate2D);
            let (tw, th) = l.display_target_size();
            assert!(tw >= 320 && th >= 200, "{w}x{h}: target clamp failed {tw}x{th}");
            let vb = xyxy(l.vfd_bezel_rect);
            let vr = xyxy(l.vfd_rect);
            let cd = xyxy(l.cd_slot_rect);
            let md = xyxy(l.md_slot_rect);
            let pb = xyxy(l.pioneer_badge_rect);
            let ms = xyxy(l.model_silk_rect);
            let kr = [
                l.knob_vol[0] - l.knob_vol[2],
                l.knob_vol[1] - l.knob_vol[2],
                l.knob_vol[0] + l.knob_vol[2],
                l.knob_vol[1] + l.knob_vol[2],
            ];
            assert!(vr[0] >= vb[0] && vr[1] >= vb[1] && vr[2] <= vb[2] && vr[3] <= vb[3]);
            // Decals MUST sit inside the dark obsidian bezel and outside the active OEL cutout.
            assert!(pb[0] >= vb[0] && pb[1] >= vb[1] && pb[2] <= vb[2] && pb[3] <= vb[3], "{w}x{h}: pioneer badge escaped bezel");
            assert!(ms[0] >= vb[0] && ms[1] >= vb[1] && ms[2] <= vb[2] && ms[3] <= vb[3], "{w}x{h}: model silk escaped bezel");
            assert!(!overlap(pb, vr) && !overlap(ms, vr) && !overlap(pb, ms), "{w}x{h}: decal overlaps cutout");
            assert!(!overlap(cd, vb) && !overlap(md, vb) && !overlap(kr, vb), "{w}x{h}: slot/knob overlaps bezel");
            for (i, &bi) in l.buttons.iter().enumerate() {
                assert!(bi[2] > bi[0] && bi[3] > bi[1], "{w}x{h}: degenerate btn {i}");
                assert!(!overlap(bi, vb) && !overlap(bi, cd) && !overlap(bi, md) && !overlap(bi, kr), "{w}x{h}: btn {i} overlaps feature");
                for (j, &bj) in l.buttons.iter().enumerate().skip(i + 1) {
                    assert!(!overlap(bi, bj), "{w}x{h}: btn {i} overlaps btn {j}");
                }
            }
        }
    }

    #[test]
    fn carrozzeria_state_cycles_and_accepts_choice_and_float_params() {
        let mut st = CarrozzeriaFhp999State::default();
        assert_eq!(st.cycle_theater_mode(), 1);
        assert_eq!(st.cycle_sfc_mode(), 1);
        assert_eq!(st.select_preset(3), 3);
        st.apply_tune_params(&[
            ("fhp999_disp_theater", PresetParamValue::Float(2.0)),
            ("fhp999_sfc_mode", PresetParamValue::Choice(2)),
            ("fhp999_oel_dimmer", PresetParamValue::Float(1.20)),
        ]);
        assert_eq!(st.theater_mode, 2);
        assert_eq!(st.sfc_mode, 2);
        assert!((st.oel_dimmer - 1.20).abs() < 1.0e-5);
    }
}
