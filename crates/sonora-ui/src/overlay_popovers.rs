use sonora_core::{
    format_tonal_delta_db_tabular, AudioFrameSnapshot, GhostReferenceMode, SoundfieldVenue, TestSignalMode,
    GHOST_REF_BANDS, SOURCE_DIRECT_LABEL,
};
use sonora_presets::PRESET_CATALOG;

use crate::glyph_atlas::UiFontRole;
use crate::layout::{
    audio_popover_entries, classify_preset_display_tech, compute_diegetic_callout_layout,
    compute_watchmaker_callouts_layout, db_to_gain_norm, dsp_bypass_button_rect, dsp_eq_band_rect,
    dsp_ghost_graph_rect, dsp_ref_chip_rect, dsp_venue_pill_rect,
    filter_vault_presets_with_favorites, preset_wave_tag, test_dropdown_row_rect,
    tuning_param_slider_rect_dpi, vault_row_rect_dpi, vault_row_star_rect,
    vault_scene_slot_rect_dpi, vault_search_rect_dpi, vault_visible_row_count_dpi, AudioMenuEntry,
    StudioLayout, StudioUiHitTarget, StudioUiState, TallyState, UiRect, VaultTechFilter, DSP_DRAWER_VENUES,
};
use crate::overlay_render::StudioUiOverlay;
use crate::overlay_shader::{ISO_BAND_LABELS, TEST_PILL_LABELS};

impl StudioUiOverlay {
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn push_vault_modal(
        &mut self,
        _w: f32,
        _h: f32,
        dpi: f32,
        _a: f32,
        layout: &StudioLayout,
        state: &StudioUiState,
    ) {
        // 2. Centered Spacious Preset Command Palette Modal
        if let Some(vr) = layout.atlas_drawer_rect {
            self.push_smoked_glass(vr, (16.0 * dpi).round(), [18, 21, 27], 0.94, dpi);
            let txt_pri = self.col(0xf5, 0xf7, 0xfa, 1.0);
            let txt_sec = self.col(0xb8, 0xc0, 0xcc, 1.0);
            let txt_mut = self.col(0x7e, 0x87, 0x96, 1.0);
            let gold = self.col(0xf2, 0xc1, 0x4e, 1.0);
            let hairline = self.col(0xff, 0xff, 0xff, 0.10);
            let pad_x = (20.0 * dpi).round().min(vr.w * 0.05);

            let matches = filter_vault_presets_with_favorites(
                &state.vault_query,
                state.vault_filter,
                &state.favorites,
            );
            self.push_role_text(
                UiFontRole::ModalTitle,
                vr.x + pad_x,
                vr.y + (24.0 * dpi).round(),
                vr.right() - (160.0 * dpi).round(),
                "Preset Browser",
                0.0,
                txt_pri,
                false,
            );
            let count_txt = format!("{} / {}  ·  Esc to close", matches.len(), PRESET_CATALOG.len());
            let cw = self.atlas.measure_role(Some(&self.fonts), UiFontRole::Body, &count_txt, 0.0, false);
            self.push_role_text(
                UiFontRole::Body,
                vr.right() - pad_x - cw,
                vr.y + (24.0 * dpi).round(),
                vr.right() - pad_x + 2.0,
                &count_txt,
                0.0,
                txt_sec,
                false,
            );

            // Search box
            let sr = vault_search_rect_dpi(vr, dpi);
            self.push_bordered_rounded(
                sr,
                (8.0 * dpi).round(),
                self.col(10, 12, 16, 0.85),
                self.col(0xff, 0xff, 0xff, 0.14),
            );
            let s_label = if state.vault_query.is_empty() {
                "Search presets by name, ID, or hardware (e.g. ta-e2000, sony, scope)…"
            } else {
                &state.vault_query
            };
            let s_col = if state.vault_query.is_empty() { txt_mut } else { txt_pri };
            let end_x = self.push_role_text(
                UiFontRole::Body,
                sr.x + (14.0 * dpi).round(),
                sr.y + sr.h * 0.5,
                sr.right() - (14.0 * dpi).round(),
                s_label,
                0.0,
                s_col,
                false,
            );
            if !state.vault_query.is_empty() {
                self.push_rect(
                    UiRect::new(end_x + 2.0, sr.y + (8.0 * dpi).round(), 1.5, sr.h - (16.0 * dpi).round()),
                    txt_pri,
                );
            }

            // 6 Category Filter Pills (All, Favorites ★, Hardware, Spectrum, 3D/Optical, Mastering)
            for (i, tf) in VaultTechFilter::ALL.iter().enumerate() {
                let pr = layout.realm_tabs[i];
                let selected = state.vault_filter == *tf;
                let is_fav = *tf == VaultTechFilter::Favorites;
                let (fill, border, fg) = if selected && is_fav {
                    (self.col(0x2c, 0x24, 0x12, 0.96), self.col(0xf2, 0xc1, 0x4e, 0.65), gold)
                } else if selected {
                    (self.col(0x2e, 0x35, 0x42, 0.98), self.col(0xff, 0xff, 0xff, 0.28), txt_pri)
                } else if is_fav && !state.favorites.is_empty() {
                    (self.col(0x20, 0x1b, 0x10, 0.65), self.col(0xf2, 0xc1, 0x4e, 0.32), gold)
                } else {
                    (self.col(0x10, 0x13, 0x19, 0.82), hairline, txt_sec)
                };
                self.push_bordered_rounded(pr, (7.0 * dpi).round(), fill, border);
                let role = if selected { UiFontRole::Primary } else { UiFontRole::Body };
                self.push_role_text_centered(role, pr, tf.label(), 0.0, fg, false);
            }

            // 8 Scene Slot Pills
            for si in 0..state.scene_slots.len() {
                let slot_r = vault_scene_slot_rect_dpi(vr, si, dpi);
                if let Some(slot) = &state.scene_slots[si] {
                    self.push_bordered_rounded(
                        slot_r,
                        (6.0 * dpi).round(),
                        self.col(0x24, 0x1e, 0x10, 0.92),
                        self.col(0xf2, 0xc1, 0x4e, 0.55),
                    );
                    let short_id = slot.preset_id.split('-').last().unwrap_or(&slot.preset_id);
                    let lbl = if slot_r.w >= 96.0 * dpi {
                        format!("S{} · {}", si + 1, short_id)
                    } else {
                        format!("S{}★", si + 1)
                    };
                    self.push_role_text_centered(UiFontRole::Numeric, slot_r, &lbl, 0.0, gold, false);
                } else {
                    self.push_bordered_rounded(
                        slot_r,
                        (6.0 * dpi).round(),
                        self.col(0x0d, 0x10, 0x16, 0.74),
                        self.col(0xff, 0xff, 0xff, 0.09),
                    );
                    let lbl = format!("{}", si + 1);
                    self.push_role_text_centered(UiFontRole::Numeric, slot_r, &lbl, 0.0, txt_mut, true);
                }
            }

            self.push_rect(
                UiRect::new(vr.x + pad_x, vr.y + (161.0 * dpi).round(), (vr.w - pad_x * 2.0).max(0.0), 1.0),
                hairline,
            );

            let max_rows = vault_visible_row_count_dpi(vr, dpi);
            let sel = state.vault_selected_row.min(matches.len().saturating_sub(1));
            let scroll = if sel >= state.vault_scroll_offset + max_rows {
                sel + 1 - max_rows
            } else if sel < state.vault_scroll_offset {
                sel
            } else {
                state.vault_scroll_offset
            };

            if matches.is_empty() {
                let msg = if state.vault_filter == VaultTechFilter::Favorites {
                    "No favorite presets yet. Click a star on any row or in the dock."
                } else {
                    "No presets match your search query."
                };
                self.push_role_text(
                    UiFontRole::Body,
                    vr.x + pad_x,
                    vr.y + (192.0 * dpi).round(),
                    vr.right() - pad_x,
                    msg,
                    0.0,
                    txt_sec,
                    false,
                );
            } else {
                for vis_i in 0..max_rows {
                    let list_i = scroll + vis_i;
                    let Some(&cat_idx) = matches.get(list_i) else { break; };
                    let p = &PRESET_CATALOG[cat_idx];
                    let rr = vault_row_rect_dpi(vr, vis_i, dpi);
                    let is_sel = list_i == sel;
                    let is_cur = cat_idx == state.preset_index;
                    let is_fav = state.favorites.contains(p.id);
                    let hov = state.hovered_target == Some(StudioUiHitTarget::VaultRow(cat_idx));
                    if is_sel || hov {
                        self.push_rounded_rect(rr, (7.0 * dpi).round(), self.col(0x2e, 0x35, 0x42, 0.85));
                        self.push_rect(
                            UiRect::new(rr.x, rr.y + (7.0 * dpi).round(), (2.5 * dpi).round(), rr.h - (14.0 * dpi).round()),
                            self.col(0x2e, 0xe5, 0x85, 1.0),
                        );
                    } else if is_cur {
                        self.push_rounded_rect(rr, (7.0 * dpi).round(), self.col(0x1e, 0x24, 0x30, 0.75));
                    }

                    let star_r = vault_row_star_rect(rr);
                    self.draw_star(
                        star_r.x + star_r.w * 0.5,
                        star_r.y + star_r.h * 0.5,
                        (6.8 * dpi).round(),
                        is_fav,
                        if is_fav { gold } else { txt_mut },
                    );

                    let right_tag_w = (96.0 * dpi).round();
                    let wave_x = rr.x + star_r.w + (12.0 * dpi).round();
                    let title_x = wave_x + (44.0 * dpi).round();
                    self.push_role_text(
                        UiFontRole::Numeric,
                        wave_x,
                        rr.y + rr.h * 0.5,
                        title_x - 4.0,
                        preset_wave_tag(cat_idx),
                        0.0,
                        txt_mut,
                        true,
                    );
                    let title_clip = (rr.right() - right_tag_w - (12.0 * dpi).round()).max(title_x + 40.0);
                    let title_str = self.atlas.truncate_to_width(
                        Some(&self.fonts),
                        UiFontRole::Primary,
                        p.title,
                        title_clip - title_x,
                        0.0,
                    );
                    self.push_role_text(
                        UiFontRole::Primary,
                        title_x,
                        rr.y + rr.h * 0.5,
                        title_clip,
                        &title_str,
                        0.0,
                        txt_pri,
                        false,
                    );
                    let cat_lbl = classify_preset_display_tech(p).label();
                    let cw_lbl = self.atlas.measure_role(Some(&self.fonts), UiFontRole::Body, cat_lbl, 0.0, false);
                    self.push_role_text(
                        UiFontRole::Body,
                        (rr.right() - (12.0 * dpi).round() - cw_lbl).max(title_clip + 6.0),
                        rr.y + rr.h * 0.5,
                        rr.right() - (10.0 * dpi).round(),
                        cat_lbl,
                        0.0,
                        txt_sec,
                        false,
                    );
                }
            }

            let foot_h = (34.0 * dpi).round();
            self.push_rect(
                UiRect::new(vr.x + pad_x, vr.bottom() - foot_h, (vr.w - pad_x * 2.0).max(0.0), 1.0),
                hairline,
            );
            self.push_role_text(
                UiFontRole::Body,
                vr.x + pad_x,
                vr.bottom() - foot_h * 0.5,
                vr.right() - pad_x,
                "Click to load  ·  Scroll wheel to browse  ·  ↑/↓ & Enter  ·  Tab switches filter",
                0.0,
                txt_sec,
                false,
            );
        }

    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn push_tune_and_dsp(
        &mut self,
        _width: u32,
        _height: u32,
        dpi: f32,
        _a: f32,
        layout: &StudioLayout,
        state: &StudioUiState,
        snap: &AudioFrameSnapshot,
    ) {
        // 3. Frosted `Tune ▾` Popover OR Bottom-Third `E` Mastering DSP Drawer
        if let Some(tr) = layout.tuning_drawer_rect {
            let txt_pri = self.col(0xf5, 0xf7, 0xfa, 1.0);
            let txt_sec = self.col(0xb8, 0xc0, 0xcc, 1.0);
            let txt_mut = self.col(0x7e, 0x87, 0x96, 1.0);
            let emerald = self.col(0x2e, 0xe5, 0x85, 1.0);
            let amber = self.col(0xf5, 0xa6, 0x23, 1.0);
            let hairline = self.col(0xff, 0xff, 0xff, 0.10);

            if state.dsp_drawer_open {
                self.push_kawase_glass(tr, (14.0 * dpi).round(), 0.88, dpi);
                let split_x = tr.x + tr.w * 0.49;
                let left_clip_r = if tr.w >= 680.0 { split_x - 10.0 } else { tr.right() - 16.0 };
                self.push_role_text(UiFontRole::Body, tr.x + 20.0, tr.y + 21.0, left_clip_r, "MASTERING DSP ENGINE", 0.4, txt_pri, false);
                if tr.w >= 680.0 {
                    self.push_rect(UiRect::new(split_x, tr.y + 12.0, 1.0, (tr.h - 24.0).max(20.0)), hairline);
                    self.push_role_text(UiFontRole::Body, split_x + 12.0, tr.y + 21.0, tr.right() - 100.0, "GHOST REFERENCE DNA", 0.4, txt_pri, false);
                }

                let br = dsp_bypass_button_rect(tr);
                let tally = TallyState::evaluate(state.dsp_bypass, snap.true_peak_dbfs);
                self.push_bordered_rounded(br, 5.0, self.col(0x16, 0x18, 0x1f, 0.94), self.col(0xff, 0xff, 0xff, 0.22));
                self.push_tally_jewel(br.x + 14.0, br.y + br.h * 0.5, 6.5, 0.40, tally.srgb_hex(), 1.0);
                let blbl = if state.dsp_bypass { SOURCE_DIRECT_LABEL } else { "DSP ACTIVE" };
                self.push_role_text(UiFontRole::Numeric, br.x + 26.0, br.y + br.h * 0.5, br.right() - 6.0, blbl, 0.0, txt_pri, false);

                for (vi, venue) in DSP_DRAWER_VENUES.iter().enumerate() {
                    if let Some(vr_p) = dsp_venue_pill_rect(tr, vi) {
                        let active = state.dsp_venue == *venue && !state.dsp_bypass;
                        let is_byp = *venue == SoundfieldVenue::Bypass && state.dsp_bypass;
                        let (fill, border, fg) = if active || is_byp {
                            (self.col(0x2e, 0x35, 0x42, 0.95), self.col(0xff, 0xff, 0xff, 0.36), txt_pri)
                        } else {
                            (self.col(0x0c, 0x0e, 0x13, 0.88), self.col(0xff, 0xff, 0xff, 0.14), txt_sec)
                        };
                        self.push_bordered_rounded(vr_p, 4.0, fill, border);
                        let lbl = match venue {
                            SoundfieldVenue::Bypass => "BYPASS",
                            SoundfieldVenue::Hall1 => "HALL 1",
                            SoundfieldVenue::OperaHouse => "OPERA",
                            SoundfieldVenue::JazzClub => "JAZZ",
                            SoundfieldVenue::Church => "CHURCH",
                            SoundfieldVenue::Studio => "STUDIO",
                            _ => "VENUE",
                        };
                        self.push_role_text_centered(UiFontRole::Numeric, vr_p, lbl, 0.0, fg, false);
                    }
                }

                let gold = self.col(0xf2, 0xc1, 0x4e, 1.0);
                let live_cyan = self.col(0x82, 0xdc, 0xff, 0.95);
                for (ci, mode) in GhostReferenceMode::ALL.iter().enumerate() {
                    let cr = dsp_ref_chip_rect(tr, ci);
                    let selected = state.ghost_ref.mode == *mode;
                    let (fill, border, fg) = if selected && mode.is_active() {
                        (self.col(0x24, 0x1d, 0x0e, 0.96), self.col(0xf2, 0xc1, 0x4e, 0.78), gold)
                    } else if selected {
                        (self.col(0x2e, 0x35, 0x42, 0.95), self.col(0xff, 0xff, 0xff, 0.36), txt_pri)
                    } else {
                        (self.col(0x0c, 0x0e, 0x13, 0.88), self.col(0xff, 0xff, 0xff, 0.14), txt_sec)
                    };
                    self.push_bordered_rounded(cr, 4.0, fill, border);
                    self.push_role_text_centered(UiFontRole::Numeric, cr, mode.chip_label(), 0.0, fg, false);
                }

                for band in 0..10 {
                    let br_eq = dsp_eq_band_rect(tr, band);
                    let cx = br_eq.x + br_eq.w * 0.5;
                    let cy = br_eq.y + br_eq.h * 0.5;
                    self.push_rect(UiRect::new(cx - 1.0, br_eq.y + 4.0, 2.0, (br_eq.h - 8.0).max(8.0)), self.col(0xff, 0xff, 0xff, 0.14));
                    self.push_rect(UiRect::new(cx - 8.0, cy - 0.5, 16.0, 1.0), self.col(0xff, 0xff, 0xff, 0.22));
                    let db = state.dsp_graphic_eq_db[band].clamp(-12.0, 12.0);
                    let norm = (db / 24.0 + 0.5).clamp(0.0, 1.0);
                    let travel = (br_eq.h - 14.0).max(8.0);
                    let cap_y = br_eq.bottom() - 7.0 - norm * travel;
                    let fill_top = cap_y.min(cy);
                    let fill_h = (cap_y - cy).abs();
                    if fill_h > 1.0 {
                        self.push_rect(UiRect::new(cx - 2.0, fill_top, 4.0, fill_h), self.col(0xf5, 0xf7, 0xfa, 0.72));
                    }
                    self.push_rounded_rect(UiRect::new(cx - 10.0, cap_y - 3.5, 20.0, 7.0), 2.0, txt_pri);
                    let lbl_r = UiRect::new(br_eq.x, br_eq.bottom() + 2.0, br_eq.w, 16.0);
                    self.push_role_text_centered(UiFontRole::Numeric, lbl_r, ISO_BAND_LABELS[band], 0.0, txt_mut, true);
                }

                let gr = dsp_ghost_graph_rect(tr);
                self.push_bordered_rounded(gr, 5.0, self.col(0x05, 0x06, 0x0a, 0.72), self.col(0xff, 0xff, 0xff, 0.11));
                let hdr_h = if gr.h >= 68.0 { 22.0 } else { 0.0 };
                if hdr_h > 0.0 {
                    let zone_w = (gr.w - 16.0) / 3.0;
                    for (zi, (lbl, delta)) in [
                        ("LOW Δ", state.ghost_ref.low_delta_db),
                        ("MID Δ", state.ghost_ref.mid_delta_db),
                        ("AIR Δ", state.ghost_ref.air_delta_db),
                    ].iter().enumerate() {
                        let zx = gr.x + 8.0 + zi as f32 * zone_w;
                        let zy = gr.y + hdr_h * 0.5;
                        let l_end = self.push_role_text(UiFontRole::Numeric, zx, zy, zx + zone_w, lbl, 0.0, txt_sec, false);
                        let val_str = if state.ghost_ref.mode.is_active() {
                            format_tonal_delta_db_tabular(*delta)
                        } else {
                            "   --- dB".to_string()
                        };
                        self.push_role_text(UiFontRole::Numeric, l_end + 4.0, zy, zx + zone_w - 2.0, &val_str, 0.0, txt_pri, true);
                    }
                    self.push_rect(UiRect::new(gr.x + 6.0, gr.y + hdr_h, (gr.w - 12.0).max(4.0), 1.0), self.col(0xff, 0xff, 0xff, 0.07));
                }
                let plot_x = gr.x + 8.0;
                let plot_y = gr.y + hdr_h + 6.0;
                let plot_w = (gr.w - 16.0).max(20.0);
                let plot_h = (gr.h - hdr_h - 14.0).max(16.0);
                let map_y = |db: f32| -> f32 {
                    let t = ((db.clamp(-24.0, 12.0) + 24.0) / 36.0).clamp(0.0, 1.0);
                    plot_y + (1.0 - t) * plot_h
                };
                let step_x = plot_w / (GHOST_REF_BANDS - 1) as f32;
                if state.ghost_ref.mode.is_active() {
                    for b in 0..(GHOST_REF_BANDS - 1) {
                        self.push_aa_line(
                            (plot_x + b as f32 * step_x, map_y(state.ghost_ref.ref_rel_db_64[b])),
                            (plot_x + (b + 1) as f32 * step_x, map_y(state.ghost_ref.ref_rel_db_64[b + 1])),
                            1.8,
                            gold,
                        );
                    }
                }
                for b in 0..(GHOST_REF_BANDS - 1) {
                    self.push_aa_line(
                        (plot_x + b as f32 * step_x, map_y(state.ghost_ref.live_rel_db_64[b])),
                        (plot_x + (b + 1) as f32 * step_x, map_y(state.ghost_ref.live_rel_db_64[b + 1])),
                        1.5,
                        live_cyan,
                    );
                }
            } else {
                // Right-Aligned Frosted `Tune ▾` Popover (340 * dpi wide, 18 * dpi internal padding)
                self.push_smoked_glass(tr, (14.0 * dpi).round(), [20, 24, 31], 0.95, dpi);
                let pad = (18.0 * dpi).round();
                let ix = tr.x + pad;
                let iw = (tr.w - pad * 2.0).max(80.0);

                // 1. Input Gain slider (-24.0 dB .. +24.0 dB, 0.0 dB center tick)
                if let Some(gr) = layout.gain_slider_rect {
                    self.push_role_text(UiFontRole::Body, ix, tr.y + (24.0 * dpi).round(), tr.right() - (100.0 * dpi).round(), "Input Gain", 0.0, txt_pri, false);
                    let clean_db = if state.input_gain_db.abs() < 0.05 { 0.0 } else { state.input_gain_db.clamp(-24.0, 24.0) };
                    let val_txt = format!("{clean_db:+5.1}");
                    let unit_txt = "dB";
                    let unit_w = self.atlas.measure_role(Some(&self.fonts), UiFontRole::Numeric, unit_txt, 0.0, false);
                    let val_w = self.atlas.measure_role(Some(&self.fonts), UiFontRole::Numeric, &val_txt, 0.0, true);
                    let unit_x = tr.right() - pad - unit_w;
                    let val_x = unit_x - (4.0 * dpi).round() - val_w;
                    self.push_role_text(UiFontRole::Numeric, val_x, tr.y + (24.0 * dpi).round(), unit_x, &val_txt, 0.0, txt_pri, true);
                    self.push_role_text(UiFontRole::Numeric, unit_x, tr.y + (24.0 * dpi).round(), tr.right() - pad + 2.0, unit_txt, 0.0, txt_pri, false);
                    self.draw_tactile_slider(gr, db_to_gain_norm(clean_db), true, [0x2e, 0xe5, 0x85], dpi);
                }

                // 2. Active Preset Parameter Sliders (up to 3)
                for i in 0..3 {
                    let track = tuning_param_slider_rect_dpi(tr, i, dpi);
                    if track.bottom() > tr.y + (222.0 * dpi).round() {
                        break;
                    }
                    let (label, norm) = if let Some((l, _, n)) = state.tuning_params.get(i) {
                        (l.as_str(), n.clamp(0.0, 1.0))
                    } else {
                        ("—", 0.5)
                    };
                    let lbl_y = track.y - (16.0 * dpi).round();
                    self.push_role_text(UiFontRole::Body, ix, lbl_y, tr.right() - (82.0 * dpi).round(), label, 0.0, txt_sec, false);
                    let pct = format!("{:3.0}%", norm * 100.0);
                    let pw = self.atlas.measure_role(Some(&self.fonts), UiFontRole::Numeric, &pct, 0.0, true);
                    self.push_role_text(UiFontRole::Numeric, tr.right() - pad - pw, lbl_y, tr.right() - pad + 2.0, &pct, 0.0, txt_pri, true);
                    self.draw_tactile_slider(track, norm, false, [0xf5, 0xf7, 0xfa], dpi);
                }

                self.push_rect(UiRect::new(ix, tr.y + (226.0 * dpi).round(), iw, 1.0), hairline);

                // 3. Test Signal 5-Way Segmented Pill Row ([ Off | Pink | Pulse | Sweep | 1kHz ])
                self.push_role_text(UiFontRole::Body, ix, tr.y + (246.0 * dpi).round(), tr.right() - pad, "Test Signal", 0.0, txt_sec, false);
                let seg_bg = UiRect::new(
                    ix,
                    layout.tune_test_pills[0].y,
                    iw,
                    layout.tune_test_pills[0].h,
                );
                self.push_bordered_rounded(
                    seg_bg,
                    (8.0 * dpi).round(),
                    self.col(10, 12, 16, 0.78),
                    self.col(0xff, 0xff, 0xff, 0.08),
                );
                for (i, mode) in TestSignalMode::ALL.iter().enumerate() {
                    let pr = layout.tune_test_pills[i];
                    let active = state.test_signal_mode == *mode;
                    let hov = state.hovered_target == Some(StudioUiHitTarget::TestSignalItem(i));
                    if active {
                        let (fill, fg) = if *mode == TestSignalMode::Off {
                            (self.col(0x2e, 0x35, 0x42, 1.0), txt_pri)
                        } else {
                            (self.col(0x3a, 0x2b, 0x10, 0.98), amber)
                        };
                        self.push_rounded_rect(pr, (6.0 * dpi).round(), fill);
                        self.push_role_text_centered(UiFontRole::Numeric, pr, TEST_PILL_LABELS[i], 0.0, fg, false);
                    } else {
                        if hov {
                            self.push_rounded_rect(pr, (6.0 * dpi).round(), self.col(0x22, 0x27, 0x32, 0.85));
                        }
                        self.push_role_text_centered(UiFontRole::Numeric, pr, TEST_PILL_LABELS[i], 0.0, txt_sec, false);
                    }
                }

                // 4. Footer: Source Direct indicator left + Reset Tune pill right
                let div_y = tr.bottom() - (54.0 * dpi).round();
                self.push_rect(UiRect::new(ix, div_y, iw, 1.0), hairline);
                if let Some(dr) = layout.tune_dsp_btn_rect {
                    let dot_rgb = if state.dsp_bypass { [0x2e, 0xe5, 0x85] } else { [0xf5, 0xa6, 0x23] };
                    self.push_tally_jewel(dr.x + (8.0 * dpi).round(), dr.y + dr.h * 0.5, (5.2 * dpi).round(), 0.45, dot_rgb, 1.0);
                    let lbl = if state.dsp_bypass { "Source Direct" } else { "DSP Active" };
                    let fg = if state.dsp_bypass { emerald } else { amber };
                    self.push_role_text(UiFontRole::Body, dr.x + (18.0 * dpi).round(), dr.y + dr.h * 0.5, dr.right(), lbl, 0.0, fg, false);
                }
                if let Some(rr) = layout.tune_reset_rect {
                    let hov = state.hovered_target == Some(StudioUiHitTarget::TuneReset);
                    let fill = if hov { self.col(0x2e, 0x35, 0x42, 0.98) } else { self.col(0x20, 0x25, 0x30, 0.92) };
                    let bdr = if hov { self.col(0xff, 0xff, 0xff, 0.24) } else { self.col(0xff, 0xff, 0xff, 0.12) };
                    self.push_bordered_rounded(rr, (7.0 * dpi).round(), fill, bdr);
                    self.push_role_text_centered(UiFontRole::Numeric, rr, "Reset Tune", 0.0, txt_pri, false);
                }
            }
        }

    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn push_callouts_and_menus(
        &mut self,
        width: u32,
        height: u32,
        _w: f32,
        _h: f32,
        dpi: f32,
        a: f32,
        layout: &StudioLayout,
        state: &StudioUiState,
    ) {
        // 4. Diegetic 3D Callouts & Watchmaker Leaders
        if let Some(ref co) = state.callout {
            let ca = co.opacity.clamp(0.0, 1.0);
            if ca > 0.01 && !state.is_vault_open() {
                let cl = compute_diegetic_callout_layout(width, height, &layout, a, co);
                if co.is_rotary {
                    self.push_radial_arc_gauge(cl.knob_center_px.0, cl.knob_center_px.1, cl.arc_radius_px, co.normalized_value, co.is_bipolar, ca);
                }
                let line_col = self.col(0xe2, 0xe7, 0xf0, 0.72 * ca);
                self.push_aa_line(cl.anchor_start_px, cl.elbow_px, 1.1, line_col);
                self.push_aa_line(cl.elbow_px, cl.tag_attach_px, 1.1, line_col);
                self.push_bordered_rounded(cl.tag_rect, 5.0, self.col(18, 21, 27, 0.92 * ca), self.col(0xff, 0xff, 0xff, 0.20 * ca));
                let tr_tag = cl.tag_rect;
                let cy = tr_tag.y + tr_tag.h * 0.5;
                let end_lbl = self.push_role_text(UiFontRole::Numeric, tr_tag.x + 10.0, cy, tr_tag.right() - 8.0, &co.label, 0.0, self.col(0xb8, 0xc0, 0xcc, ca), false);
                let end_dot = self.push_role_text(UiFontRole::Numeric, end_lbl + 4.0, cy, tr_tag.right() - 6.0, "·", 0.0, self.col(0x7e, 0x87, 0x96, ca), false);
                self.push_role_text(UiFontRole::Numeric, end_dot + 5.0, cy, tr_tag.right() - 8.0, &co.value_text, 0.0, self.col(0xf5, 0xf7, 0xfa, ca), true);
            }
        }

        if state.explode_t > 0.35 && !state.is_vault_open() {
            if let Some(ref tiers) = state.watchmaker_tiers {
                let wa = ((state.explode_t - 0.35) / 0.30).clamp(0.0, 1.0);
                let active_kc = state.callout.as_ref().filter(|co| co.opacity > 0.01).map(|co| compute_diegetic_callout_layout(width, height, &layout, a, co));
                let tier_layouts = compute_watchmaker_callouts_layout(width, height, &layout, a, active_kc.as_ref(), tiers);
                for (i, (tier, tl)) in tiers.iter().zip(tier_layouts.iter()).enumerate() {
                    let accent_rgb = match i { 0 => [0x82, 0xdc, 0xff], 1 => [0xf5, 0xf7, 0xfa], _ => [0xf2, 0xc1, 0x4e] };
                    let lc = self.col(accent_rgb[0], accent_rgb[1], accent_rgb[2], 0.75 * wa);
                    self.push_aa_line(tl.anchor_start_px, tl.elbow_px, 1.1, lc);
                    self.push_aa_line(tl.elbow_px, tl.tag_attach_px, 1.1, lc);
                    self.push_bordered_rounded(tl.tag_rect, 4.0, self.col(18, 21, 27, 0.92 * wa), self.col(accent_rgb[0], accent_rgb[1], accent_rgb[2], 0.34 * wa));
                    let tr_tag = tl.tag_rect;
                    let cy = tr_tag.y + tr_tag.h * 0.5;
                    let end_lbl = self.push_role_text(UiFontRole::Numeric, tr_tag.x + 8.0, cy, tr_tag.right() - 6.0, &tier.tier_label, 0.0, self.col(accent_rgb[0], accent_rgb[1], accent_rgb[2], wa), false);
                    self.push_role_text(UiFontRole::Numeric, end_lbl + 6.0, cy, tr_tag.right() - 6.0, &tier.detail_text, 0.0, self.col(0xf5, 0xf7, 0xfa, wa), true);
                }
            }
        }

        // 5. Grouped Audio Source Popover (360 * dpi wide, 36 * dpi rows)
        if state.audio_menu_open {
            if let Some(ar) = layout.audio_dropdown_rect {
                let txt_pri = self.col(0xf5, 0xf7, 0xfa, 1.0);
                let txt_sec = self.col(0xb8, 0xc0, 0xcc, 1.0);
                let txt_mut = self.col(0x7e, 0x87, 0x96, 1.0);
                let emerald = self.col(0x2e, 0xe5, 0x85, 1.0);
                let hairline = self.col(0xff, 0xff, 0xff, 0.10);

                self.push_smoked_glass(ar, (14.0 * dpi).round(), [20, 24, 31], 0.95, dpi);
                self.push_role_text(
                    UiFontRole::Primary,
                    ar.x + (14.0 * dpi).round(),
                    ar.y + (18.0 * dpi).round(),
                    ar.right() - (14.0 * dpi).round(),
                    "Audio Source",
                    0.0,
                    txt_pri,
                    false,
                );
                self.push_rect(
                    UiRect::new(ar.x + (10.0 * dpi).round(), ar.y + (32.0 * dpi).round(), (ar.w - (20.0 * dpi).round()).max(0.0), 1.0),
                    hairline,
                );

                for entry in audio_popover_entries(ar, &state.audio_sources, state.audio_menu_scroll, dpi) {
                    match entry {
                        AudioMenuEntry::GroupHeader { rect, title } => {
                            self.push_role_text(
                                UiFontRole::Numeric,
                                rect.x + (8.0 * dpi).round(),
                                rect.y + rect.h * 0.5,
                                rect.right() - (8.0 * dpi).round(),
                                title,
                                0.0,
                                txt_mut,
                                false,
                            );
                        }
                        AudioMenuEntry::DeviceRow { rect, source_idx } => {
                            let Some(raw_label) = state.audio_sources.get(source_idx) else { continue; };
                            let active = source_idx == state.audio_active_source_idx;
                            let hov = state.hovered_target == Some(StudioUiHitTarget::AudioSourceItem(source_idx));
                            if active {
                                self.push_bordered_rounded(
                                    rect,
                                    (8.0 * dpi).round(),
                                    self.col(0x16, 0x2b, 0x22, 0.96),
                                    self.col(0x2e, 0xe5, 0x85, 0.42),
                                );
                            } else if hov {
                                self.push_rounded_rect(rect, (8.0 * dpi).round(), self.col(0x28, 0x2f, 0x3b, 0.95));
                            }
                            let dot_rgb = if active { [0x2e, 0xe5, 0x85] } else { [0x52, 0x5c, 0x6b] };
                            self.push_tally_jewel(
                                rect.x + (13.0 * dpi).round(),
                                rect.y + rect.h * 0.5,
                                (4.6 * dpi).round(),
                                0.46,
                                dot_rgb,
                                1.0,
                            );
                            let clean_lbl = raw_label
                                .replace("[Loopback] ", "")
                                .replace("[Input] ", "");
                            let right_reserve = if active { (26.0 * dpi).round() } else { (10.0 * dpi).round() };
                            let text_x = rect.x + (26.0 * dpi).round();
                            let disp = self.atlas.truncate_to_width(
                                Some(&self.fonts),
                                UiFontRole::Body,
                                &clean_lbl,
                                (rect.right() - right_reserve - text_x).max(20.0),
                                0.0,
                            );
                            self.push_role_text(
                                UiFontRole::Body,
                                text_x,
                                rect.y + rect.h * 0.5,
                                rect.right() - right_reserve,
                                &disp,
                                0.0,
                                if active { txt_pri } else { txt_sec },
                                false,
                            );
                            if active {
                                self.push_role_text(
                                    UiFontRole::Primary,
                                    rect.right() - (22.0 * dpi).round(),
                                    rect.y + rect.h * 0.5,
                                    rect.right() - (4.0 * dpi).round(),
                                    "✓",
                                    0.0,
                                    emerald,
                                    false,
                                );
                            }
                        }
                    }
                }

                if let Some(rr) = layout.audio_refresh_rect {
                    self.push_rect(
                        UiRect::new(ar.x + (10.0 * dpi).round(), rr.y - (6.0 * dpi).round(), (ar.w - (20.0 * dpi).round()).max(0.0), 1.0),
                        hairline,
                    );
                    let hov = state.hovered_target == Some(StudioUiHitTarget::AudioRefreshDevices);
                    let fill = if hov { self.col(0x2e, 0x35, 0x42, 0.98) } else { self.col(0x1f, 0x24, 0x2e, 0.92) };
                    let bdr = if hov { self.col(0xff, 0xff, 0xff, 0.24) } else { self.col(0xff, 0xff, 0xff, 0.12) };
                    self.push_bordered_rounded(rr, (8.0 * dpi).round(), fill, bdr);
                    self.push_role_text_centered(UiFontRole::Body, rr, "Refresh Devices", 0.0, txt_pri, false);
                }
            }
        }

        // 6. Standalone Test Signal Dropdown
        if state.test_menu_open {
            if let Some(tm) = layout.test_dropdown_rect {
                let txt_pri = self.col(0xf5, 0xf7, 0xfa, 1.0);
                let txt_sec = self.col(0xb8, 0xc0, 0xcc, 1.0);
                let amber = self.col(0xf5, 0xa6, 0x23, 1.0);
                self.push_smoked_glass(tm, (14.0 * dpi).round(), [20, 24, 31], 0.95, dpi);
                self.push_role_text(UiFontRole::Primary, tm.x + (12.0 * dpi).round(), tm.y + (16.0 * dpi).round(), tm.right() - (12.0 * dpi).round(), "Test Signal", 0.0, txt_pri, false);
                for (i, mode) in TestSignalMode::ALL.iter().enumerate() {
                    let row_r = test_dropdown_row_rect(tm, i);
                    let active = state.test_signal_mode == *mode;
                    if active {
                        self.push_rounded_rect(row_r, (7.0 * dpi).round(), self.col(0x2e, 0x35, 0x42, 0.96));
                    }
                    self.push_role_text(
                        UiFontRole::Body,
                        row_r.x + (12.0 * dpi).round(),
                        row_r.y + row_r.h * 0.5,
                        row_r.right() - (8.0 * dpi).round(),
                        mode.menu_label(),
                        0.0,
                        if active && *mode != TestSignalMode::Off { amber } else { txt_sec },
                        false,
                    );
                }
            }
        }

    }
}
