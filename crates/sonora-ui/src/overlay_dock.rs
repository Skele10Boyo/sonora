use sonora_core::{
    format_dvr_badge_tabular, AudioFrameSnapshot, PresentationMode, DVR_CAPACITY_FRAMES,
    TestSignalMode,
};

use crate::glyph_atlas::UiFontRole;
use crate::layout::{dvr_track_span, StudioLayout, StudioUiHitTarget, StudioUiState, UiRect};
use crate::overlay_render::StudioUiOverlay;

impl StudioUiOverlay {
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn push_dvr_and_dock(
        &mut self,
        _width: u32,
        _height: u32,
        w: f32,
        dpi: f32,
        a: f32,
        layout: &StudioLayout,
        state: &StudioUiState,
        _snap: &AudioFrameSnapshot,
    ) {
        if let Some(dvr_r) = layout.dvr_track_rect {
            let rule_a = if !state.dvr.is_live { 1.0 } else { a };
            self.push_rect(dvr_r, self.col(0x07, 0x08, 0x0c, 0.94 * rule_a));
            self.push_rect(
                UiRect::new(0.0, (dvr_r.bottom() - 1.0).max(0.0), w, 1.0),
                self.col(0xff, 0xff, 0xff, 0.12 * rule_a),
            );
            let (tx0, tx1) = dvr_track_span(dvr_r, w);
            let t_len = (tx1 - tx0).max(1.0);
            let cy = dvr_r.y + dvr_r.h * 0.5;
            self.push_rect(UiRect::new(tx0, cy - 0.5, t_len, 1.5), self.col(0xff, 0xff, 0xff, 0.18 * rule_a));
            let play_u = state.dvr.playhead_norm_01();
            let play_x = tx0 + play_u * t_len;
            let prog_col = if state.dvr.is_live {
                self.col(0xe2, 0xe7, 0xf0, 0.62 * rule_a)
            } else {
                self.col(0xff, 0x4d, 0x4f, 0.88 * rule_a)
            };
            self.push_rect(UiRect::new(tx0, cy - 0.75, (play_x - tx0).max(1.0), 1.5), prog_col);
            let max_back = state.dvr.len.min(DVR_CAPACITY_FRAMES);
            let denom = (DVR_CAPACITY_FRAMES - 1) as f32;
            let mut last_tick_x = f32::NEG_INFINITY;
            let vermilion = self.col(0xff, 0x4d, 0x4f, 0.95 * rule_a);
            for back in (0..max_back).rev() {
                if state.dvr.clip_at_frames_back(back) {
                    let u = 1.0 - back as f32 / denom;
                    let mx = tx0 + u * t_len;
                    if mx - last_tick_x >= 1.5 {
                        self.push_rect(UiRect::new(mx - 1.0, dvr_r.y + 1.0, 2.0, (dvr_r.h - 2.5).max(4.0)), vermilion);
                        last_tick_x = mx;
                    }
                }
            }
            self.push_rounded_rect(
                UiRect::new(play_x - 1.5, dvr_r.y + 1.0, 3.0, (dvr_r.h - 2.5).max(5.0)),
                1.5,
                self.col(0xf5, 0xf7, 0xfa, rule_a),
            );
        }

        // 1. Floating Smoked-Glass Command Dock
        if a > 0.01 {
            let dock = layout.top_bar_bounds;
            self.push_smoked_glass(dock, (14.0 * dpi).round(), [18, 21, 27], 0.88 * a, dpi);

            let txt_pri = self.col(0xf5, 0xf7, 0xfa, a);
            let txt_sec = self.col(0xb8, 0xc0, 0xcc, a);
            let txt_mut = self.col(0x7e, 0x87, 0x96, a);
            let gold = self.col(0xf2, 0xc1, 0x4e, a);
            let emerald = self.col(0x2e, 0xe5, 0x85, a);
            let amber = self.col(0xf5, 0xa6, 0x23, a);
            let coral = self.col(0xff, 0x4d, 0x4f, a);

            let btn_style = |this: &Self, target: StudioUiHitTarget, active: bool| -> ([f32; 4], [f32; 4]) {
                let hov = state.hovered_target == Some(target);
                if active {
                    (this.col(0x2e, 0x35, 0x42, 0.96 * a), this.col(0xff, 0xff, 0xff, 0.22 * a))
                } else if hov {
                    (this.col(0x24, 0x2a, 0x35, 0.92 * a), this.col(0xff, 0xff, 0xff, 0.18 * a))
                } else {
                    (this.col(0x18, 0x1d, 0x26, 0.78 * a), this.col(0xff, 0xff, 0xff, 0.09 * a))
                }
            };

            let r_btn = (8.0 * dpi).round();
            let r_pill = (9.0 * dpi).round();

            // Left Zone: [ ‹ ] [ Preset Title ] [ ★ ] [ › ]
            let (pf, pb) = btn_style(self, StudioUiHitTarget::PrevPreset, false);
            self.push_bordered_rounded(layout.prev_btn_rect, r_btn, pf, pb);
            self.push_role_text_centered(UiFontRole::Primary, layout.prev_btn_rect, "‹", 0.0, txt_pri, false);

            let rp = layout.preset_selector_rect;
            let (prf, prb) = btn_style(self, StudioUiHitTarget::PresetPicker, state.is_vault_open());
            self.push_bordered_rounded(rp, r_pill, prf, prb);
            let chev_x = rp.right() - (16.0 * dpi).round();
            self.push_role_text(
                UiFontRole::Body,
                chev_x,
                rp.y + rp.h * 0.5,
                rp.right() - 2.0,
                "▾",
                0.0,
                txt_sec,
                false,
            );
            let title_max_w = (chev_x - (rp.x + (12.0 * dpi).round()) - (6.0 * dpi).round()).max(20.0);
            let disp_title = self.atlas.truncate_to_width(
                Some(&self.fonts),
                UiFontRole::Primary,
                &state.preset_title,
                title_max_w,
                0.0,
            );
            self.push_role_text(
                UiFontRole::Primary,
                rp.x + (12.0 * dpi).round(),
                rp.y + rp.h * 0.5,
                chev_x - (4.0 * dpi).round(),
                &disp_title,
                0.0,
                txt_pri,
                false,
            );

            let is_fav = state.favorites.contains(&state.preset_id);
            let (ff, fb) = if is_fav {
                (self.col(0x2c, 0x24, 0x12, 0.90 * a), self.col(0xf2, 0xc1, 0x4e, 0.55 * a))
            } else {
                btn_style(self, StudioUiHitTarget::FavoriteToggle, false)
            };
            self.push_bordered_rounded(layout.fav_btn_rect, r_btn, ff, fb);
            self.draw_star(
                layout.fav_btn_rect.x + layout.fav_btn_rect.w * 0.5,
                layout.fav_btn_rect.y + layout.fav_btn_rect.h * 0.5,
                (7.2 * dpi).round(),
                is_fav,
                if is_fav { gold } else { txt_sec },
            );

            let (nf, nb) = btn_style(self, StudioUiHitTarget::NextPreset, false);
            self.push_bordered_rounded(layout.next_btn_rect, r_btn, nf, nb);
            self.push_role_text_centered(UiFontRole::Primary, layout.next_btn_rect, "›", 0.0, txt_pri, false);

            // Optional [ L | R ] Bay Focus segmented pill (visible when Dual-Bay is active)
            if let (Some(rbg), Some(rbl), Some(rbr)) = (
                layout.bay_focus_group_rect,
                layout.bay_focus_left_rect,
                layout.bay_focus_right_rect,
            ) {
                self.push_bordered_rounded(
                    rbg,
                    r_pill,
                    self.col(10, 12, 16, 0.78 * a),
                    self.col(0x2e, 0xe5, 0x85, 0.36 * a),
                );
                let inner_r = (r_pill - (2.5 * dpi).round()).max(4.0);
                let left_active = state.active_bay_focus == sonora_core::BayFocus::Left;
                let active_r = if left_active { rbl } else { rbr };
                self.push_bordered_rounded(
                    active_r,
                    inner_r,
                    self.col(0x13, 0x35, 0x26, 0.96 * a),
                    self.col(0x2e, 0xe5, 0x85, 0.68 * a),
                );
                self.push_role_text_centered(
                    if left_active { UiFontRole::Primary } else { UiFontRole::Body },
                    rbl,
                    "L",
                    0.0,
                    if left_active { emerald } else { txt_sec },
                    false,
                );
                self.push_role_text_centered(
                    if !left_active { UiFontRole::Primary } else { UiFontRole::Body },
                    rbr,
                    "R",
                    0.0,
                    if !left_active { emerald } else { txt_sec },
                    false,
                );
            }

            // Optional DVR / Ghost Reference pills
            if let Some(rdvr) = layout.dvr_badge_rect {
                self.push_bordered_rounded(rdvr, r_btn, self.col(0x24, 0x11, 0x11, 0.95 * a), self.col(0xff, 0x4d, 0x4f, 0.65 * a));
                let dvr_lbl = format_dvr_badge_tabular(state.dvr.offset_seconds());
                self.push_role_text_centered(UiFontRole::Numeric, rdvr, &dvr_lbl, 0.0, coral, true);
            }
            if let Some(rref) = layout.ghost_ref_badge_rect {
                self.push_bordered_rounded(rref, r_btn, self.col(0x24, 0x1d, 0x0e, 0.95 * a), self.col(0xf2, 0xc1, 0x4e, 0.60 * a));
                self.push_role_text_centered(UiFontRole::Numeric, rref, state.ghost_ref.mode.strip_tag(), 0.0, gold, false);
            }

            // Center Zone: Recessed Audio Capsule + Dual-Row 18-Segment Stereo L/R Micro-Meter
            let ra = layout.audio_menu_btn_rect;
            let audio_bdr = if state.audio_menu_open {
                self.col(0x2e, 0xe5, 0x85, 0.50 * a)
            } else if state.hovered_target == Some(StudioUiHitTarget::AudioMenuToggle) {
                self.col(0xff, 0xff, 0xff, 0.18 * a)
            } else {
                self.col(0xff, 0xff, 0xff, 0.08 * a)
            };
            self.push_bordered_rounded(ra, r_pill, self.col(10, 12, 16, 0.72 * a), audio_bdr);

            let dot_hex = if state.audio_live_dbfs_l.max(state.audio_live_dbfs_r) >= -3.0 {
                [0xff, 0x4d, 0x4f]
            } else if state.test_signal_mode != TestSignalMode::Off {
                [0xf5, 0xa6, 0x23]
            } else if state.audio_stream_active {
                [0x2e, 0xe5, 0x85]
            } else {
                [0x56, 0x60, 0x70]
            };
            self.push_tally_jewel(
                ra.x + (13.0 * dpi).round(),
                ra.y + ra.h * 0.5,
                (5.2 * dpi).round(),
                0.45,
                dot_hex,
                a,
            );

            self.draw_stereo_micro_meter(
                layout.audio_meter_rect,
                state.audio_live_dbfs_l,
                state.audio_live_dbfs_r,
                dpi,
                a,
            );

            let short_dev = state
                .audio_device_label
                .replace("System Audio (Windows Default Output)", "System Loopback")
                .replace("System Audio (Default Output)", "System Loopback")
                .replace("[Loopback] ", "")
                .replace("[Input] ", "");
            let audio_txt_raw = if ra.w < 210.0 * dpi {
                short_dev
            } else {
                format!("Audio: {short_dev}")
            };
            let audio_lbl_x = ra.x + (24.0 * dpi).round();
            let audio_chev_w = (12.0 * dpi).round();
            let audio_max_w = (layout.audio_meter_rect.x - audio_lbl_x - audio_chev_w - (8.0 * dpi).round()).max(20.0);
            let audio_txt = self.atlas.truncate_to_width(
                Some(&self.fonts),
                UiFontRole::Body,
                &audio_txt_raw,
                audio_max_w,
                0.0,
            );
            let end_ax = self.push_role_text(
                UiFontRole::Body,
                audio_lbl_x,
                ra.y + ra.h * 0.5,
                layout.audio_meter_rect.x - audio_chev_w - (4.0 * dpi).round(),
                &audio_txt,
                0.0,
                txt_pri,
                false,
            );
            self.push_role_text(
                UiFontRole::Body,
                (end_ax + (4.0 * dpi).round()).min(layout.audio_meter_rect.x - audio_chev_w),
                ra.y + ra.h * 0.5,
                layout.audio_meter_rect.x - 2.0,
                "▾",
                0.0,
                txt_sec,
                false,
            );

            // Right Zone: [ Dual ] [ Strip ] [ Faceplate | Bare ] [ Tune ▾ ]
            let ice_cyan = self.col(0x5c, 0xc8, 0xff, a);
            let rd = layout.dual_bay_btn_rect;
            let (df, db) = if state.dual_bay_enabled {
                (
                    self.col(0x13, 0x35, 0x26, 0.96 * a),
                    self.col(0x2e, 0xe5, 0x85, 0.65 * a),
                )
            } else {
                btn_style(self, StudioUiHitTarget::DualBayToggle, false)
            };
            self.push_bordered_rounded(rd, r_pill, df, db);
            self.push_role_text_centered(
                if state.dual_bay_enabled { UiFontRole::Primary } else { UiFontRole::Body },
                rd,
                "Dual",
                0.0,
                if state.dual_bay_enabled { emerald } else { txt_sec },
                false,
            );

            let rs = layout.strip_mode_btn_rect;
            let (sf, sb) = if state.strip_mode_active {
                (
                    self.col(0x12, 0x28, 0x38, 0.96 * a),
                    self.col(0x5c, 0xc8, 0xff, 0.68 * a),
                )
            } else {
                btn_style(self, StudioUiHitTarget::StripModeToggle, false)
            };
            self.push_bordered_rounded(rs, r_pill, sf, sb);
            self.push_role_text_centered(
                if state.strip_mode_active { UiFontRole::Primary } else { UiFontRole::Body },
                rs,
                "Strip",
                0.0,
                if state.strip_mode_active { ice_cyan } else { txt_sec },
                false,
            );

            let rv = layout.view_mode_btn_rect;
            self.push_bordered_rounded(rv, r_pill, self.col(10, 12, 16, 0.72 * a), self.col(0xff, 0xff, 0xff, 0.09 * a));
            let fp_allowed = state.has_bespoke_faceplate;
            let eff_fp = fp_allowed && state.presentation_mode == PresentationMode::FrontFaceplate2D;
            let inner_r = (r_pill - (2.5 * dpi).round()).max(4.0);
            if eff_fp {
                self.push_rounded_rect(layout.view_faceplate_rect, inner_r, self.col(0x2e, 0x35, 0x42, a));
            } else {
                self.push_rounded_rect(layout.view_bare_rect, inner_r, self.col(0x2e, 0x35, 0x42, a));
            }
            let fp_fg = if !fp_allowed {
                txt_mut
            } else if eff_fp {
                txt_pri
            } else {
                txt_sec
            };
            let bare_fg = if !eff_fp { txt_pri } else { txt_sec };
            let fp_lbl = if layout.view_faceplate_rect.w < 68.0 { "Panel" } else { "Faceplate" };
            let fp_role = if eff_fp { UiFontRole::Primary } else { UiFontRole::Body };
            let bare_role = if !eff_fp { UiFontRole::Primary } else { UiFontRole::Body };
            self.push_role_text_centered(fp_role, layout.view_faceplate_rect, fp_lbl, 0.0, fp_fg, false);
            self.push_role_text_centered(bare_role, layout.view_bare_rect, "Bare", 0.0, bare_fg, false);

            let rt = layout.tune_btn_rect;
            let (tf, tb) = btn_style(self, StudioUiHitTarget::TuneToggle, state.tuning_open);
            let test_on = state.test_signal_mode != TestSignalMode::Off;
            let tb_final = if test_on { self.col(0xf5, 0xa6, 0x23, 0.58 * a) } else { tb };
            self.push_bordered_rounded(rt, r_pill, tf, tb_final);
            self.push_role_text_centered(
                if state.tuning_open { UiFontRole::Primary } else { UiFontRole::Body },
                rt,
                "Tune ▾",
                0.0,
                if test_on { amber } else { txt_pri },
                false,
            );
            let _ = emerald;
        }

    }
}
