use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_alpine_7909_stack::{
    ALPINE_3347_BANDS, ALPINE_3347_MEM_PRESETS_DB, LOWER_VFD_V_START, UPPER_VFD_V_END,
};

/// Authentic 1990 Alpine Juba 7909J + 3347 Twin-DIN (`178 W x 100 H mm`) proportions.
pub const ALPINE_7909_DECK_REF_W: f32 = 960.0;
pub const ALPINE_7909_DECK_REF_H: f32 = 520.0;
pub const UPPER_VFD_REF_W: f32 = 510.0;
pub const UPPER_VFD_REF_H: f32 = 60.0;
pub const LOWER_VFD_REF_W: f32 = 568.0;
pub const LOWER_VFD_REF_H: f32 = 185.0;
pub const ALPINE_BADGE_AR: f32 = 795.0 / 142.0;
pub const ALPINE_7909_SILK_AR: f32 = 894.0 / 104.0;

pub const A7909_LUMINANCE_CYCLE: [f32; 3] = [1.00, 0.72, 0.55];

/// Interactive panel-local state for `car-alpine-7909` (`Juba 7909J + 3347 Reference Stack`).
#[derive(Clone, Copy, Debug)]
pub struct Alpine7909State {
    pub pwr_off: bool,
    pub sfc_venue: u8,
    pub disp_mode: u8,
    pub vfd_luminance: f32,
    pub bbe_on: bool,
    pub subw_mode: u8,
    pub dap_on: bool,
    pub dx_on: bool,
    pub disc_in: bool,
    pub chiclet_idx: u8,
    pub mem_idx: u8,
    pub selected_band: u8,
    pub user_eq_db: [f32; ALPINE_3347_BANDS],
    pub volume_norm: f32,
}

impl Default for Alpine7909State {
    fn default() -> Self {
        Self {
            pwr_off: false,
            sfc_venue: 1,      // 1 = CONCERT HALL (matches ALPINE_7909_PARAMS)
            disp_mode: 0,      // 0 = 11-BAND RTA + S.F.C. SPLINE
            vfd_luminance: 1.0,
            bbe_on: true,
            subw_mode: 1,      // 0 = OFF, 1 = 0 deg NORM, 2 = 180 deg REV
            dap_on: true,
            dx_on: false,
            disc_in: true,
            chiclet_idx: 0,
            mem_idx: 0,
            selected_band: 5,  // 1K Hz
            user_eq_db: ALPINE_3347_MEM_PRESETS_DB[0],
            volume_norm: 0.76,
        }
    }
}

impl Alpine7909State {
    pub fn lum_norm(&self) -> f32 {
        ((self.vfd_luminance - 0.55) / 0.80).clamp(0.0, 1.0)
    }

    pub fn cycle_sfc_venue(&mut self) -> u8 {
        self.sfc_venue = (self.sfc_venue + 1) % 5;
        self.sfc_venue
    }

    pub fn toggle_cds_bypass(&mut self) -> u8 {
        if self.sfc_venue == 0 {
            self.sfc_venue = 1;
        } else {
            self.sfc_venue = 0;
        }
        self.sfc_venue
    }

    pub fn cycle_disp_mode(&mut self) -> u8 {
        self.disp_mode = (self.disp_mode + 1) % 3;
        self.disp_mode
    }

    pub fn cycle_subw(&mut self) -> u8 {
        self.subw_mode = (self.subw_mode + 1) % 3;
        self.subw_mode
    }

    pub fn cycle_luminance(&mut self) -> f32 {
        self.vfd_luminance = if self.vfd_luminance > 0.86 {
            A7909_LUMINANCE_CYCLE[1]
        } else if self.vfd_luminance > 0.63 {
            A7909_LUMINANCE_CYCLE[2]
        } else {
            A7909_LUMINANCE_CYCLE[0]
        };
        self.vfd_luminance
    }

    pub fn select_memory(&mut self, idx: u8) -> u8 {
        let m = idx.min(3);
        self.mem_idx = m;
        self.user_eq_db = ALPINE_3347_MEM_PRESETS_DB[m as usize];
        m
    }

    pub fn step_band(&mut self, delta: i32) -> u8 {
        let next = (self.selected_band as i32 + delta).rem_euclid(ALPINE_3347_BANDS as i32);
        self.selected_band = next as u8;
        self.selected_band
    }

    pub fn nudge_selected_db(&mut self, delta_db: f32) -> f32 {
        let i = self.selected_band.min((ALPINE_3347_BANDS - 1) as u8) as usize;
        self.user_eq_db[i] = (fin0(self.user_eq_db[i]) + fin0(delta_db)).clamp(-12.0, 12.0);
        self.user_eq_db[i]
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("a7909_sfc_venue", PresetParamValue::Choice(i)) => self.sfc_venue = (i as u8).min(4),
                ("a7909_sfc_venue", PresetParamValue::Float(v)) => {
                    self.sfc_venue = fin0(v).round().clamp(0.0, 4.0) as u8;
                }
                ("a7909_disp_mode", PresetParamValue::Choice(i)) => self.disp_mode = (i as u8).min(2),
                ("a7909_disp_mode", PresetParamValue::Float(v)) => {
                    self.disp_mode = fin0(v).round().clamp(0.0, 2.0) as u8;
                }
                ("a7909_blackout_dim", PresetParamValue::Float(v)) => {
                    self.vfd_luminance = fin0(v).clamp(0.55, 1.35);
                }
                _ => {}
            }
        }
    }
}

/// Complete integer-snapped Twin-DIN stacked layout (`960 : 520`) for `car-alpine-7909`.
#[derive(Clone, Copy, Debug)]
pub struct Alpine7909Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub unit_s: f32,
    pub split_y: f32,
    pub deck_rect: [f32; 4],
    pub upper_fascia: [f32; 4],
    pub lower_fascia: [f32; 4],
    pub bensi_handle_rect: [f32; 4],
    pub cd_slot_rect: [f32; 4],
    pub brow_plate_rect: [f32; 4],
    pub alpine_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub upper_vfd_bezel_rect: [f32; 4],
    pub upper_vfd_rect: [f32; 4],
    pub chiclet_well_rect: [f32; 4],
    pub lower_vfd_bezel_rect: [f32; 4],
    pub lower_vfd_rect: [f32; 4],
    pub knob_vol: [f32; 4],
    /// `0=EJECT, 1=CDS, 2=D.A.P., 3=M.S.<, 4=M.S.>, 5..=10=CHICLETS 1..6, 11=DX, 12=A.ME,`
    /// `13=S.F.C., 14=BBE, 15=SUBW, 16=BAND<, 17=BAND>, 18=LVL-, 19=LVL+, 20=DISP, 21..=24=M1..M4`.
    pub buttons: [[f32; 4]; 25],
}

impl Alpine7909Layout {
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
                split_y: 0.0,
                deck_rect: [0.0, 0.0, w, h],
                upper_fascia: [0.0; 4],
                lower_fascia: [0.0; 4],
                bensi_handle_rect: [0.0; 4],
                cd_slot_rect: [0.0; 4],
                brow_plate_rect: [0.0; 4],
                alpine_badge_rect: [0.0; 4],
                model_silk_rect: [0.0; 4],
                upper_vfd_bezel_rect: [0.0; 4],
                upper_vfd_rect: [0.0; 4],
                chiclet_well_rect: [0.0; 4],
                lower_vfd_bezel_rect: [0.0, 0.0, w, h],
                lower_vfd_rect: [0.0, 0.0, w, h],
                knob_vol: [0.0; 4],
                buttons: [[0.0; 4]; 25],
            };
        }

        let max_w = (w * 0.92).min((w - 24.0).max(240.0)).max(240.0);
        let h_frac = if avail_h < 460.0 {
            0.86
        } else if w / avail_h > 2.6 {
            0.72
        } else {
            0.76
        };
        let max_h = (avail_h * h_frac).min((avail_h - 20.0).max(120.0)).max(120.0);
        let scale = (max_w / ALPINE_7909_DECK_REF_W).min(max_h / ALPINE_7909_DECK_REF_H);
        let dw = (ALPINE_7909_DECK_REF_W * scale).round().max(220.0);
        let dh = (ALPINE_7909_DECK_REF_H * scale).round().max(118.0);
        let dx = ((w - dw) * 0.5).round();
        let dy = (inset + (avail_h - dh) * 0.50).round().max(inset + 8.0);
        let s = dw / ALPINE_7909_DECK_REF_W;

        let r = |x: f32, y: f32, rw: f32, rh: f32| -> [f32; 4] {
            [(dx + x * s).round(), (dy + y * s).round(), (rw * s).round(), (rh * s).round()]
        };
        let mb = |x0: f32, y0: f32, x1: f32, y1: f32| -> [f32; 4] {
            [(dx + x0 * s).round(), (dy + y0 * s).round(), (dx + x1 * s).round(), (dy + y1 * s).round()]
        };

        let alp_h = (24.0 * s).round().max(8.0);
        let alp_w = (alp_h * ALPINE_BADGE_AR).round();
        let mod_h = (21.0 * s).round().max(7.0);
        let mod_w = (mod_h * ALPINE_7909_SILK_AR).round();

        let mut buttons = [[0.0_f32; 4]; 25];
        buttons[0] = mb(846.0, 40.0, 922.0, 72.0);   // EJECT
        buttons[1] = mb(744.0, 88.0, 828.0, 122.0);  // CDS / B.OUT
        buttons[2] = mb(838.0, 88.0, 922.0, 122.0);  // D.A.P.
        buttons[3] = mb(744.0, 128.0, 828.0, 162.0); // M.S. <
        buttons[4] = mb(838.0, 128.0, 922.0, 162.0); // M.S. >
        for i in 0..6 {
            let x0 = 215.0 + i as f32 * 86.0;
            buttons[5 + i] = mb(x0, 181.0, x0 + 74.0, 233.0);
        }
        buttons[11] = mb(744.0, 181.0, 828.0, 233.0); // DX
        buttons[12] = mb(838.0, 181.0, 922.0, 233.0); // A.ME
        buttons[13] = mb(28.0, 310.0, 176.0, 366.0);  // S.F.C.
        buttons[14] = mb(28.0, 376.0, 176.0, 432.0);  // BBE
        buttons[15] = mb(28.0, 442.0, 176.0, 498.0);  // SUBW
        buttons[16] = mb(784.0, 308.0, 854.0, 350.0); // BAND <
        buttons[17] = mb(862.0, 308.0, 932.0, 350.0); // BAND >
        buttons[18] = mb(784.0, 356.0, 854.0, 398.0); // LEVEL -
        buttons[19] = mb(862.0, 356.0, 932.0, 398.0); // LEVEL +
        buttons[20] = mb(784.0, 404.0, 932.0, 444.0); // DISP
        for k in 0..4 {
            let x0 = 784.0 + k as f32 * 38.0;
            buttons[21 + k] = mb(x0, 450.0, x0 + 33.0, 500.0);
        }

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            unit_s: s,
            split_y: (dy + 258.0 * s).round(),
            deck_rect: [dx, dy, dw, dh],
            upper_fascia: r(14.0, 10.0, 932.0, 244.0),
            lower_fascia: r(14.0, 262.0, 932.0, 248.0),
            bensi_handle_rect: r(24.0, 15.0, 912.0, 16.0),
            cd_slot_rect: r(204.0, 44.0, 624.0, 22.0),
            brow_plate_rect: r(24.0, 268.0, 912.0, 32.0),
            alpine_badge_rect: [(dx + 34.0 * s).round(), (dy + 42.0 * s).round(), alp_w, alp_h],
            model_silk_rect: [(dx + 924.0 * s - mod_w).round(), (dy + 273.5 * s).round(), mod_w, mod_h],
            upper_vfd_bezel_rect: r(204.0, 88.0, 526.0, 74.0),
            upper_vfd_rect: r(212.0, 95.0, UPPER_VFD_REF_W, UPPER_VFD_REF_H),
            chiclet_well_rect: r(204.0, 174.0, 526.0, 66.0),
            lower_vfd_bezel_rect: r(188.0, 306.0, 584.0, 198.0),
            lower_vfd_rect: r(196.0, 312.0, LOWER_VFD_REF_W, LOWER_VFD_REF_H),
            knob_vol: [(dx + 110.0 * s).round(), (dy + 162.0 * s).round(), (44.0 * s).round().max(9.0), 0.76],
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        if !self.is_faceplate_2d {
            return (
                (self.vp_w.round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
                (self.vp_h.round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
            );
        }
        let lo_frac = 1.0 - LOWER_VFD_V_START;
        let th = ((self.lower_vfd_rect[3] / lo_frac).round() as u32)
            .clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let tw = ((th as f32 * lo_frac * (LOWER_VFD_REF_W / LOWER_VFD_REF_H)).round() as u32)
            .clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let _ = UPPER_VFD_V_END;
        (tw, th)
    }

    /// Maps the lower `3347` display cutout back to the matching upper `7909J` cutout rectangle.
    pub fn upper_from_lower_cutout(lower_rect: [f32; 4]) -> [f32; 4] {
        let s = lower_rect[2] / LOWER_VFD_REF_W;
        [
            (lower_rect[0] + (212.0 - 196.0) * s).round(),
            (lower_rect[1] + (95.0 - 312.0) * s).round(),
            (UPPER_VFD_REF_W * s).round(),
            (UPPER_VFD_REF_H * s).round(),
        ]
    }

    pub fn hit_test_knob(&self, px: f32, py: f32) -> bool {
        if !self.is_faceplate_2d { return false; }
        let (dx, dy) = (px - self.knob_vol[0], py - self.knob_vol[1]);
        let r = self.knob_vol[2] + 6.0 * self.unit_s;
        dx * dx + dy * dy <= r * r
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d { return None; }
        self.buttons.iter().position(|b| px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3])
    }

    pub fn hit_test_upper_vfd(&self, px: f32, py: f32) -> bool {
        if !self.is_faceplate_2d { return false; }
        let v = self.upper_vfd_bezel_rect;
        px >= v[0] && px <= v[0] + v[2] && py >= v[1] && py <= v[1] + v[3]
    }

    pub fn hit_test_lower_vfd(&self, px: f32, py: f32) -> bool {
        if !self.is_faceplate_2d { return false; }
        let v = self.lower_vfd_bezel_rect;
        px >= v[0] && px <= v[0] + v[2] && py >= v[1] && py <= v[1] + v[3]
    }
}

/// 16-byte-aligned uniform buffer for `faceplate_alpine_7909.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct Alpine7909Uniform {
    pub canvas_and_mode: [f32; 4], // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    pub deck_rect: [f32; 4],
    pub upper_fascia: [f32; 4],
    pub lower_fascia: [f32; 4],
    pub bensi_handle_rect: [f32; 4],
    pub cd_slot_rect: [f32; 4],
    pub brow_plate_rect: [f32; 4],
    pub alpine_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub upper_vfd_bezel_rect: [f32; 4],
    pub upper_vfd_rect: [f32; 4],
    pub chiclet_well_rect: [f32; 4],
    pub lower_vfd_bezel_rect: [f32; 4],
    pub lower_vfd_rect: [f32; 4],
    pub knob_vol: [f32; 4],
    pub optics: [f32; 4],          // [unit_s, vfd_luminance, pwr_off_01, avg_radiosity]
    pub interact: [f32; 4],        // [hovered_btn, hovered_knob, disc_in_01, split_y]
    pub buttons: [[f32; 4]; 25],
    pub btn_states: [[f32; 4]; 25],
    pub cavity_radiance: [[f32; 4]; 4],
}

#[cfg(test)]
mod tests {
    use super::*;

    fn overlaps(a: [f32; 4], b: [f32; 4]) -> bool {
        a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
    }
    fn xywh_xyxy(r: [f32; 4]) -> [f32; 4] { [r[0], r[1], r[0] + r[2], r[1] + r[3]] }

    #[test]
    fn alpine_7909_layout_has_zero_overlap_from_mobile_to_5k() {
        assert_eq!(std::mem::size_of::<Alpine7909Uniform>() % 16, 0);
        for (w, h) in [(390, 844), (1120, 320), (1280, 720), (1920, 1080), (2556, 1440), (5120, 420), (5120, 1440), (5120, 2160)] {
            let l = Alpine7909Layout::compute(w, h, 48.0, PresentationMode::FrontFaceplate2D);
            let ub = xywh_xyxy(l.upper_vfd_bezel_rect);
            let lb = xywh_xyxy(l.lower_vfd_bezel_rect);
            let (tw, th) = l.display_target_size();
            assert!(tw >= 320 && th >= 200, "{w}x{h}: target clamp failed ({tw}x{th})");
            for (i, &bi) in l.buttons.iter().enumerate() {
                assert!(bi[2] > bi[0] && bi[3] > bi[1], "{w}x{h}: deg btn {i}");
                assert!(!overlaps(bi, ub) && !overlaps(bi, lb), "{w}x{h}: btn {i} hits VFD");
                for (j, &bj) in l.buttons.iter().enumerate().skip(i + 1) {
                    assert!(!overlaps(bi, bj), "{w}x{h}: btn {i} hits btn {j}");
                }
            }
            let kr = [l.knob_vol[0] - l.knob_vol[2], l.knob_vol[1] - l.knob_vol[2], l.knob_vol[0] + l.knob_vol[2], l.knob_vol[1] + l.knob_vol[2]];
            assert!(!overlaps(kr, ub) && !overlaps(kr, lb), "{w}x{h}: knob hits VFD");
            for (i, &bi) in l.buttons.iter().enumerate() {
                assert!(!overlaps(kr, bi), "{w}x{h}: knob hits btn {i}");
            }
            let ab = xywh_xyxy(l.alpine_badge_rect);
            let mb = xywh_xyxy(l.model_silk_rect);
            assert!(!overlaps(ab, mb) && !overlaps(ab, ub) && !overlaps(mb, lb), "{w}x{h}: decal overlap");
        }
        let mut st = Alpine7909State::default();
        assert_eq!(st.toggle_cds_bypass(), 0);
        assert_eq!(st.toggle_cds_bypass(), 1);
        assert_eq!(st.cycle_disp_mode(), 1);
        st.apply_tune_params(&[("a7909_sfc_venue", PresetParamValue::Choice(3)), ("a7909_blackout_dim", PresetParamValue::Float(1.2))]);
        assert_eq!(st.sfc_venue, 3);
        assert!((st.vfd_luminance - 1.2).abs() < 1.0e-5);
    }
}
