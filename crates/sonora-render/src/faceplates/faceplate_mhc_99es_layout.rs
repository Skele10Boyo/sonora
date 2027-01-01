use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_mhc_99es::{
    MHC99_AM_PRESETS_KHZ, MHC99_FM_PRESETS_MHZ, MHC99_NUM_BANDS, MHC99_PFILE_CURVES_15,
};

pub const MHC99_DECK_REF_W: f32 = 880.0;
pub const MHC99_DECK_REF_H: f32 = 520.0;
pub const SONY_ES_INGOT_AR: f32 = 667.0 / 418.0;
pub const SONY_DARK_BRONZE_AR: f32 = 1018.0 / 205.0;
pub const SONY_MHC_99ES_SILK_AR: f32 = 1017.0 / 59.0;

pub(super) const DIMMER_CYCLE: [f32; 3] = [0.92, 0.64, 0.36];

/// Interactive panel-local state for the Twin-Chassis `1995 Sony MHC-99ES` Mini-ES Stack.
#[derive(Clone, Copy, Debug)]
pub struct SonyMhc99EsState {
    pub vfd_view: u8,
    pub groove_dbfb_mode: u8,
    pub vfd_dimmer: f32,
    pub input_idx: u8,
    pub surround_mode: u8,
    pub geq_on: bool,
    pub geq_15_db: [f32; MHC99_NUM_BANDS],
    pub pfile_idx: u8,
    pub selected_band: u8,
    pub bass_db: f32,
    pub treble_db: f32,
    pub muted: bool,
    pub timer_on: bool,
    pub tuner_is_am: bool,
    pub tuner_preset_idx: u8,
    pub tuner_freq_khz: u32,
    pub jog_norm: f32,
    pub volume_override: Option<f32>,
    pub servo_vol_pos: f32,
    pub servo_vol_vel: f32,
    pub servo_initialized: bool,
}

impl Default for SonyMhc99EsState {
    fn default() -> Self {
        Self {
            vfd_view: 0,
            groove_dbfb_mode: 1, // DBFB NORMAL
            vfd_dimmer: 0.92,
            input_idx: 0, // CD
            surround_mode: 1, // HALL
            geq_on: true,
            geq_15_db: MHC99_PFILE_CURVES_15[0],
            pfile_idx: 0,
            selected_band: 5,
            bass_db: 0.0,
            treble_db: 0.0,
            muted: false,
            timer_on: false,
            tuner_is_am: false,
            tuner_preset_idx: 2,
            tuner_freq_khz: (MHC99_FM_PRESETS_MHZ[2] * 1000.0).round() as u32,
            jog_norm: 0.5,
            volume_override: None,
            servo_vol_pos: 0.0,
            servo_vol_vel: 0.0,
            servo_initialized: false,
        }
    }
}

impl SonyMhc99EsState {
    pub fn target_volume_norm(&self, host_input_gain_norm: f32) -> f32 {
        self.volume_override
            .unwrap_or_else(|| fin0(host_input_gain_norm))
            .clamp(0.0, 1.0)
    }

    /// Critically-damped second-order servo inertia tracking `MASTER VOLUME`.
    pub fn step_servo(&mut self, target_vol: f32, dt_sec: f32, is_manual_drag: bool) {
        let tgt = fin0(target_vol).clamp(0.0, 1.0);
        if !self.servo_initialized || is_manual_drag {
            self.servo_vol_pos = tgt;
            self.servo_vol_vel = 0.0;
            self.servo_initialized = true;
            return;
        }
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        if dt <= 1.0e-6 {
            return;
        }
        let omega = 18.0_f32;
        let h = dt * 0.25;
        let mut pos = self.servo_vol_pos;
        let mut vel = self.servo_vol_vel;
        for _ in 0..4 {
            let acc = omega * omega * (tgt - pos) - 2.0 * omega * vel;
            vel += acc * h;
            pos = (pos + vel * h).clamp(0.0, 1.0);
        }
        if (tgt - pos).abs() < 1.0e-4 && vel.abs() < 1.0e-4 {
            self.servo_vol_pos = tgt;
            self.servo_vol_vel = 0.0;
        } else {
            self.servo_vol_pos = pos;
            self.servo_vol_vel = vel;
        }
    }

    pub fn knob_norm(&self, idx: usize) -> f32 {
        match idx {
            0 => self.jog_norm.clamp(0.0, 1.0),
            1 => ((self.bass_db + 10.0) / 20.0).clamp(0.0, 1.0),
            2 => ((self.treble_db + 10.0) / 20.0).clamp(0.0, 1.0),
            _ => self.servo_vol_pos.clamp(0.0, 1.0),
        }
    }

    pub fn set_jog_contour(&mut self, norm: f32) {
        let n = fin0(norm).clamp(0.0, 1.0);
        self.jog_norm = n;
        let band = ((n * (MHC99_NUM_BANDS - 1) as f32).round() as usize).min(MHC99_NUM_BANDS - 1);
        self.selected_band = band as u8;
        self.geq_on = true;
        // Gently tilt the selected band & neighbors so dragging the shuttle visibly shapes the contour.
        let tilt = (n * 2.0 - 1.0) * 6.0;
        for i in 0..MHC99_NUM_BANDS {
            let dist = (i as f32 - band as f32).abs();
            self.geq_15_db[i] = (MHC99_PFILE_CURVES_15[self.pfile_idx.min(4) as usize][i]
                + tilt * (-dist * dist * 0.35).exp())
            .clamp(-10.0, 10.0);
        }
    }

    pub fn reset_eq_flat(&mut self) {
        self.jog_norm = 0.5;
        self.selected_band = 7;
        self.geq_15_db = [0.0; MHC99_NUM_BANDS];
        self.geq_on = false;
    }

    pub fn recall_pfile(&mut self, idx: u8) {
        let p = idx.min(4);
        self.pfile_idx = p;
        self.geq_on = true;
        self.geq_15_db = MHC99_PFILE_CURVES_15[p as usize];
    }

    pub fn toggle_tuner_band(&mut self) {
        self.input_idx = 1;
        self.tuner_is_am = !self.tuner_is_am;
        let i = self.tuner_preset_idx.min(4) as usize;
        self.tuner_freq_khz = if self.tuner_is_am {
            MHC99_AM_PRESETS_KHZ[i]
        } else {
            (MHC99_FM_PRESETS_MHZ[i] * 1000.0).round() as u32
        };
    }

    pub fn dimmer_norm(&self) -> f32 {
        ((self.vfd_dimmer - 0.25) / 0.75).clamp(0.0, 1.0)
    }

    pub fn cycle_dimmer(&mut self) -> f32 {
        let next = if self.vfd_dimmer > 0.78 {
            DIMMER_CYCLE[1]
        } else if self.vfd_dimmer > 0.50 {
            DIMMER_CYCLE[2]
        } else {
            DIMMER_CYCLE[0]
        };
        self.vfd_dimmer = next;
        next
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("mhc99_vfd_view", PresetParamValue::Choice(i)) => {
                    self.vfd_view = (i as u8).min(2);
                }
                ("mhc99_groove_dbfb", PresetParamValue::Choice(i)) => {
                    self.groove_dbfb_mode = (i as u8).min(3);
                }
                ("mhc99_vfd_dimmer", PresetParamValue::Float(v)) => {
                    self.vfd_dimmer = fin0(v).clamp(0.25, 1.0);
                }
                _ => {}
            }
        }
    }
}

/// Pixel-snapped `880 : 520` Twin-Chassis Midi-ES stacked layout for `hw-sony-mhc-99es`.
#[derive(Clone, Copy, Debug)]
pub struct SonyMhc99EsLayout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub cheek_w: f32,
    pub seam_w: f32,
    pub seam_y: f32,
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub obsidian_trim_rect: [f32; 4],
    pub bi_amp_panel_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub es_badge_rect: [f32; 4],
    pub sony_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    /// `[cx, cy, r, norm]`: `0 = JOG/EQ SHUTTLE`, `1 = BASS`, `2 = TREBLE`, `3 = MASTER VOLUME (104px dia)`.
    pub knobs: [[f32; 4]; 4],
    /// `0=POWER, 1=BAND, 2=TIMER, 3=GEQ, 4=SPECTRUM, 5..=9=P.FILE 1..5, 10=EFFECT, 11=DIMMER,`
    /// `12=SOURCE DIRECT, 13=DBFB, 14=GROOVE, 15..=19=CD/TUNER/TAPE/MD/PHONO, 20=MUTING`.
    pub buttons: [[f32; 4]; 21],
}

impl SonyMhc99EsLayout {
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
                cheek_w: 0.0,
                seam_w: 0.0,
                seam_y: 0.0,
                deck_rect: [0.0, 0.0, w, h],
                fascia_rect: [0.0, 0.0, w, h],
                obsidian_trim_rect: [0.0; 4],
                bi_amp_panel_rect: [0.0; 4],
                vfd_bezel_rect: [0.0, 0.0, w, h],
                vfd_rect: [0.0, 0.0, w, h],
                es_badge_rect: [0.0; 4],
                sony_badge_rect: [0.0; 4],
                model_silk_rect: [0.0; 4],
                phones_jack: [0.0; 4],
                knobs: [[0.0; 4]; 4],
                buttons: [[0.0; 4]; 21],
            };
        }

        let max_w = (w * 0.92).min(w - 32.0).max(210.0);
        let max_h = (avail_h * 0.90).min(avail_h - 24.0).max(120.0);
        let scale = (max_w / MHC99_DECK_REF_W).min(max_h / MHC99_DECK_REF_H);
        let deck_w = (MHC99_DECK_REF_W * scale).round();
        let deck_h = (MHC99_DECK_REF_H * scale).round();
        let rx = ((w - deck_w) * 0.5).round();
        let ry = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 10.0);
        let s = deck_w / MHC99_DECK_REF_W;

        let cheek_w = (20.0 * s).round().max(4.0);
        let seam_w = (2.0 * s).round().max(1.0);
        let fx = rx + cheek_w + seam_w;
        let fw = (deck_w - 2.0 * (cheek_w + seam_w)).max(160.0);
        let seam_y = (ry + 256.0 * s).round();

        let b_rect = |x0: f32, y0: f32, x1: f32, y1: f32| -> [f32; 4] {
            let lx0 = (rx + x0 * s).round();
            let ly0 = (ry + y0 * s).round();
            let lx1 = (rx + x1 * s).round().max(lx0 + 3.0);
            let ly1 = (ry + y1 * s).round().max(ly0 + 3.0);
            [lx0, ly0, lx1, ly1]
        };
        let subdiv_row = |x0: f32, x1: f32, y0: f32, y1: f32, n: usize, out: &mut [[f32; 4]]| {
            let lx0 = (rx + x0 * s).round();
            let lx1 = (rx + x1 * s).round();
            let ly0 = (ry + y0 * s).round();
            let ly1 = (ry + y1 * s).round().max(ly0 + 3.0);
            let gap = (4.0 * s).round().max(1.0);
            let avail = (lx1 - lx0 - gap * (n.saturating_sub(1) as f32)).max(n as f32 * 2.0);
            let bw = (avail / n as f32).floor().max(2.0);
            for (i, slot) in out.iter_mut().take(n).enumerate() {
                let bx0 = lx0 + i as f32 * (bw + gap);
                *slot = [bx0, ly0, bx0 + bw, ly1];
            }
        };

        let mut buttons = [[0.0_f32; 4]; 21];
        // Upper deck left controls.
        buttons[0] = b_rect(34.0, 62.0, 140.0, 96.0);   // POWER
        buttons[1] = b_rect(34.0, 122.0, 140.0, 152.0); // TUNER BAND
        buttons[2] = b_rect(34.0, 172.0, 140.0, 202.0); // TIMER / SLEEP

        // Upper deck right controls beneath Jog Shuttle.
        subdiv_row(678.0, 846.0, 150.0, 174.0, 2, &mut buttons[3..5]);   // GEQ / SPECTRUM
        subdiv_row(678.0, 846.0, 182.0, 206.0, 5, &mut buttons[5..10]);  // P.FILE 1..5
        subdiv_row(678.0, 846.0, 214.0, 238.0, 2, &mut buttons[10..12]); // EFFECT / DIMMER

        // Lower deck drive / contour buttons & input selector row.
        subdiv_row(334.0, 664.0, 296.0, 342.0, 3, &mut buttons[12..15]); // SOURCE DIRECT / DBFB / GROOVE
        subdiv_row(264.0, 664.0, 418.0, 464.0, 5, &mut buttons[15..20]); // CD / TUNER / TAPE / MD / PHONO
        buttons[20] = b_rect(714.0, 456.0, 814.0, 486.0); // MUTING

        let knobs = [
            [(rx + 762.0 * s).round(), (ry + 94.0 * s).round(), (33.0 * s).max(7.0), 0.5],
            [(rx + 132.0 * s).round(), (ry + 436.0 * s).round(), (19.0 * s).max(4.5), 0.5],
            [(rx + 208.0 * s).round(), (ry + 436.0 * s).round(), (19.0 * s).max(4.5), 0.5],
            [(rx + 764.0 * s).round(), (ry + 372.0 * s).round(), (52.0 * s).max(12.0), 0.5],
        ];

        // Center panoramic smoked-obsidian VFD window with diamond-cut champagne bevel.
        let bx0 = (rx + 156.0 * s).round().max(buttons[0][2] + 3.0);
        let by0 = (ry + 54.0 * s).round();
        let bx1 = (rx + 664.0 * s).round().min(buttons[3][0] - 3.0).max(bx0 + 24.0);
        let by1 = (ry + 238.0 * s).round().min(seam_y - 3.0).max(by0 + 20.0);
        let (bw, bh) = (bx1 - bx0, by1 - by0);
        let pad = (6.0 * s).round().clamp(1.0, (bw.min(bh) * 0.14).floor().max(1.0));

        // Dark obsidian-anodized upper-right trim band framing gold-ivory MHC-99ES model silkscreen.
        let trim_x0 = (rx + 480.0 * s).round();
        let trim_y0 = (ry + 11.0 * s).round();
        let trim_x1 = (rx + 846.0 * s).round();
        let trim_y1 = (ry + 41.0 * s).round().max(trim_y0 + 8.0);
        let obsidian_trim_rect = [trim_x0, trim_y0, trim_x1 - trim_x0, trim_y1 - trim_y0];

        let mod_h = (17.0 * s).round().max(4.0).min((obsidian_trim_rect[3] - 4.0).max(4.0));
        let mod_w = (mod_h * SONY_MHC_99ES_SILK_AR).min((obsidian_trim_rect[2] - 8.0).max(8.0));
        let eff_mod_h = mod_w / SONY_MHC_99ES_SILK_AR;
        let model_silk_rect = [
            (trim_x0 + (obsidian_trim_rect[2] - mod_w) * 0.5).round(),
            (trim_y0 + (obsidian_trim_rect[3] - eff_mod_h) * 0.5).round(),
            mod_w,
            eff_mod_h,
        ];

        let hdr_cy = (ry + 26.0 * s).round();
        let es_h = (22.0 * s).round().max(4.0);
        let es_w = es_h * SONY_ES_INGOT_AR;
        let es_x = (rx + 34.0 * s).round();
        let sony_h = (18.0 * s).round().max(4.0);
        let sony_w = sony_h * SONY_DARK_BRONZE_AR;
        let sony_x = (es_x + es_w + 14.0 * s).round();

        let bi_amp_panel_rect = [
            (rx + 34.0 * s).round(),
            (ry + 286.0 * s).round(),
            (282.0 * s).round(),
            (66.0 * s).round(),
        ];

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            scale,
            unit_s: s,
            cheek_w,
            seam_w,
            seam_y,
            deck_rect: [rx, ry, deck_w, deck_h],
            fascia_rect: [fx, ry, fw, deck_h],
            obsidian_trim_rect,
            bi_amp_panel_rect,
            vfd_bezel_rect: [bx0, by0, bw, bh],
            vfd_rect: [bx0 + pad, by0 + pad, (bw - 2.0 * pad).max(8.0), (bh - 2.0 * pad).max(6.0)],
            es_badge_rect: [es_x, (hdr_cy - es_h * 0.5).round(), es_w, es_h],
            sony_badge_rect: [sony_x, (hdr_cy - sony_h * 0.5).round(), sony_w, sony_h],
            model_silk_rect,
            phones_jack: [(rx + 56.0 * s).round(), (ry + 436.0 * s).round(), (14.5 * s).max(3.5), 0.0],
            knobs,
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.vfd_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.vfd_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    pub fn hit_test_knob(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        self.knobs.iter().position(|k| {
            let (dx, dy) = (px - k[0], py - k[1]);
            dx * dx + dy * dy <= (k[2] + 5.0 * self.unit_s).powi(2)
        })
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
        let v = self.vfd_rect;
        self.is_faceplate_2d && px >= v[0] && px <= v[0] + v[2] && py >= v[1] && py <= v[1] + v[3]
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SonyMhc99EsUniform {
    pub canvas_and_mode: [f32; 4],
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub obsidian_trim_rect: [f32; 4],
    pub bi_amp_panel_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub es_badge_rect: [f32; 4],
    pub sony_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    pub seams_and_scale: [f32; 4], // [cheek_w, seam_w, seam_y, unit_s]
    pub hover_and_opts: [f32; 4],  // [hovered_btn, hovered_knob, dimmer_gain, audio_energy]
    pub flags: [f32; 4],           // [bi_amp_on, dbfb_mode, muted_01, vfd_view]
    pub knobs: [[f32; 4]; 4],
    pub buttons: [[f32; 4]; 21],
    pub btn_states: [[f32; 4]; 21],
    pub cavity_radiance: [[f32; 4]; 4],
}

impl Default for SonyMhc99EsUniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn overlaps(a: [f32; 4], b: [f32; 4]) -> bool {
        a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
    }
    fn rect_aabb(r: [f32; 4]) -> [f32; 4] {
        [r[0], r[1], r[0] + r[2], r[1] + r[3]]
    }

    #[test]
    fn mhc99_layout_zero_overlap_mobile_to_5k_and_exact_decal_framing() {
        for (vw, vh) in [
            (320, 200), (390, 844), (1120, 320), (1280, 720),
            (1920, 1080), (2557, 2160), (5120, 420), (5120, 1440), (5120, 2160),
        ] {
            let l = SonyMhc99EsLayout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            let (vfd_b, deck_b) = (rect_aabb(l.vfd_bezel_rect), rect_aabb(l.deck_rect));
            assert!(vfd_b[0] >= deck_b[0] && vfd_b[2] <= deck_b[2] && vfd_b[1] >= deck_b[1] && vfd_b[3] <= deck_b[3], "{vw}x{vh} VFD OOB");
            assert!(vfd_b[3] <= l.seam_y, "{vw}x{vh} VFD crosses twin-chassis seam");
            let trim_b = rect_aabb(l.obsidian_trim_rect);
            let mod_b = rect_aabb(l.model_silk_rect);
            assert!(mod_b[0] >= trim_b[0] && mod_b[2] <= trim_b[2] && mod_b[1] >= trim_b[1] && mod_b[3] <= trim_b[3], "{vw}x{vh} model silk outside obsidian trim");
            assert!(!overlaps(rect_aabb(l.es_badge_rect), rect_aabb(l.sony_badge_rect)));
            assert!(!overlaps(rect_aabb(l.sony_badge_rect), trim_b));
            assert!(((l.es_badge_rect[2] / l.es_badge_rect[3]) - SONY_ES_INGOT_AR).abs() < 0.04);
            assert!(((l.sony_badge_rect[2] / l.sony_badge_rect[3]) - SONY_DARK_BRONZE_AR).abs() < 0.04);
            assert!(((l.model_silk_rect[2] / l.model_silk_rect[3]) - SONY_MHC_99ES_SILK_AR).abs() < 0.05);
            for i in 0..21 {
                let b = l.buttons[i];
                assert!(b[0] >= deck_b[0] && b[2] <= deck_b[2] && b[1] >= deck_b[1] && b[3] <= deck_b[3], "{vw}x{vh} btn {i} OOB");
                assert!(!overlaps(b, vfd_b), "{vw}x{vh} btn {i} overlaps VFD");
                for j in (i + 1)..21 {
                    assert!(!overlaps(b, l.buttons[j]), "{vw}x{vh} btn {i} overlaps {j}");
                }
            }
            for ki in 0..4 {
                let k = l.knobs[ki];
                let kb = [k[0] - k[2], k[1] - k[2], k[0] + k[2], k[1] + k[2]];
                assert!(kb[0] >= deck_b[0] && kb[2] <= deck_b[2] && kb[1] >= deck_b[1] && kb[3] <= deck_b[3], "{vw}x{vh} knob {ki} OOB");
                assert!(!overlaps(kb, vfd_b), "{vw}x{vh} knob {ki} overlaps VFD");
                for bi in 0..21 {
                    assert!(!overlaps(kb, l.buttons[bi]), "{vw}x{vh} knob {ki} overlaps btn {bi}");
                }
            }
        }
        assert_eq!(std::mem::size_of::<SonyMhc99EsUniform>() % 16, 0);
    }

    #[test]
    fn mhc99_state_servo_jog_shuttle_and_pfile_work() {
        let mut st = SonyMhc99EsState::default();
        assert_eq!((st.input_idx, st.groove_dbfb_mode, st.vfd_view), (0, 1, 0));
        st.step_servo(0.45, 1.0 / 60.0, false);
        assert_eq!(st.servo_vol_pos, 0.45);
        st.step_servo(0.88, 1.0 / 60.0, false);
        assert!(st.servo_vol_pos > 0.45 && st.servo_vol_pos < 0.88);
        for _ in 0..90 {
            st.step_servo(0.88, 1.0 / 60.0, false);
        }
        assert!((st.servo_vol_pos - 0.88).abs() < 1e-4 && st.servo_vol_vel == 0.0);
        st.set_jog_contour(0.85);
        assert!(st.geq_on && st.selected_band >= 11);
        st.reset_eq_flat();
        assert!(!st.geq_on && st.geq_15_db.iter().all(|&v| v == 0.0));
        st.recall_pfile(4);
        assert_eq!(st.pfile_idx, 4);
        assert!(st.geq_on && st.geq_15_db[1] > 5.0);
        st.apply_tune_params(&[
            ("mhc99_vfd_view", PresetParamValue::Choice(2)),
            ("mhc99_groove_dbfb", PresetParamValue::Choice(3)),
            ("mhc99_vfd_dimmer", PresetParamValue::Float(0.50)),
        ]);
        assert_eq!((st.vfd_view, st.groove_dbfb_mode), (2, 3));
        assert!((st.vfd_dimmer - 0.50).abs() < 1e-4);
    }
}
