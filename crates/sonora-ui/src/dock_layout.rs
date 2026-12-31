use sonora_core::{GhostReferenceMode, TestSignalMode, STUDIO_SCENE_SLOT_COUNT};

use crate::dock::{StudioLayout, StudioUiHitTarget, StudioUiState};
use crate::popovers::{
    audio_dropdown_visible_rows, audio_popover_entries,
    dsp_bypass_button_rect, dsp_eq_band_rect, dsp_ref_chip_rect, dsp_venue_pill_rect, is_loopback_audio_source,
    test_dropdown_row_rect, tuning_param_slider_rect_dpi, AudioMenuEntry, DSP_DRAWER_VENUES,
};
use crate::preset_browser::{
    filter_vault_presets_with_favorites, vault_row_rect_dpi, vault_row_star_rect,
    vault_scene_slot_rect_dpi, vault_visible_row_count_dpi,
};
use crate::primitives::{AUDIO_MENU_ROW_H, DVR_TRACK_HEIGHT_PX, UiRect};

/// DPI-aware responsive layout solver guaranteeing strictly `0` overlapping controls from
/// `390x844` portrait mobile up to `5120x1440` super-ultrawide and `1.0x..3.0x` HiDPI scaling.
pub fn compute_studio_layout(width: u32, height: u32, state: &StudioUiState) -> StudioLayout {
    let w = width.max(320) as f32;
    let h = height.max(320) as f32;
    let dpi = state.eff_dpi();
    let zero = UiRect::new(0.0, 0.0, 0.0, 0.0);

    let show_dvr_rule = state.dvr.is_rule_visible(state.bar_opacity);
    let dvr_track_rect = show_dvr_rule.then_some(UiRect::new(0.0, 0.0, w, DVR_TRACK_HEIGHT_PX));
    let strip_y_base = if show_dvr_rule { DVR_TRACK_HEIGHT_PX } else { 0.0 };
    let show_dvr_badge = !state.dvr.is_live;
    let show_ref_badge = state.ghost_ref.mode.is_active();

    let (
        top_bar_bounds,
        prev_btn_rect,
        preset_selector_rect,
        fav_btn_rect,
        next_btn_rect,
        bay_focus_group_rect,
        bay_focus_left_rect,
        bay_focus_right_rect,
        dual_bay_btn_rect,
        strip_mode_btn_rect,
        view_mode_btn_rect,
        view_faceplate_rect,
        view_bare_rect,
        audio_menu_btn_rect,
        audio_meter_rect,
        tune_btn_rect,
        dvr_badge_rect,
        ghost_ref_badge_rect,
        visible_bar_cells,
    ) = if w < 960.0 * dpi {
        // Compact 2-row floating capsule for narrow panes / phones (e.g. 390x844)
        let pad_x = 6.0_f32;
        let gap = 4.0_f32;
        let dock_x = 8.0_f32;
        let dock_w = (w - 16.0).max(280.0);
        let dock_top = strip_y_base + 8.0;
        let inner_w = (dock_w - pad_x * 2.0).max(240.0);
        let row_h = 28.0_f32;
        let y0 = dock_top + 6.0;
        let y1 = y0 + row_h + gap;

        let nav_w = 28.0_f32;
        let bay_w = if state.dual_bay_enabled { 54.0_f32 } else { 0.0_f32 };
        let bay_gap = if state.dual_bay_enabled { gap } else { 0.0_f32 };
        let w_preset = (inner_w - nav_w * 3.0 - bay_w - bay_gap - gap * 3.0).max(68.0);
        let mut x = dock_x + pad_x;
        let r_prev = UiRect::new(x, y0, nav_w, row_h);
        x = r_prev.right() + gap;
        let r_preset = UiRect::new(x, y0, w_preset, row_h);
        x = r_preset.right() + gap;
        let r_fav = UiRect::new(x, y0, nav_w, row_h);
        x = r_fav.right() + gap;
        let r_next = UiRect::new(x, y0, nav_w, row_h);
        x = r_next.right();
        let (r_bay_group, r_bay_l, r_bay_r) = if state.dual_bay_enabled {
            let rg = UiRect::new(x + gap, y0, bay_w, row_h);
            let seg_pad = 2.0_f32;
            let seg_gap = 2.0_f32;
            let sw = ((rg.w - seg_pad * 2.0 - seg_gap) * 0.5).floor();
            let rl = UiRect::new(rg.x + seg_pad, rg.y + seg_pad, sw, rg.h - seg_pad * 2.0);
            let rr = UiRect::new(
                rl.right() + seg_gap,
                rg.y + seg_pad,
                rg.right() - seg_pad - (rl.right() + seg_gap),
                rg.h - seg_pad * 2.0,
            );
            (Some(rg), Some(rl), Some(rr))
        } else {
            (None, None, None)
        };

        let w_dual = 42.0_f32;
        let w_strip = 44.0_f32;
        let w_view = 98.0_f32;
        let w_tune = 56.0_f32;
        let w_audio = (inner_w - w_dual - w_strip - w_view - w_tune - gap * 4.0).max(72.0);
        let mut x1 = dock_x + pad_x;
        let r_audio = UiRect::new(x1, y1, w_audio, row_h);
        x1 = r_audio.right() + gap;
        let r_dual = UiRect::new(x1, y1, w_dual, row_h);
        x1 = r_dual.right() + gap;
        let r_strip = UiRect::new(x1, y1, w_strip, row_h);
        x1 = r_strip.right() + gap;
        let r_view = UiRect::new(x1, y1, w_view, row_h);
        x1 = r_view.right() + gap;
        let r_tune = UiRect::new(x1, y1, w_tune, row_h);

        let seg_pad = 2.0_f32;
        let seg_w = ((r_view.w - seg_pad * 2.0 - 2.0) * 0.5).floor();
        let r_fp = UiRect::new(r_view.x + seg_pad, r_view.y + seg_pad, seg_w, r_view.h - seg_pad * 2.0);
        let r_bare = UiRect::new(r_fp.right() + 2.0, r_view.y + seg_pad, r_view.right() - seg_pad - (r_fp.right() + 2.0), r_view.h - seg_pad * 2.0);

        let meter_w = 48.0_f32.min((r_audio.w * 0.42).max(20.0));
        let r_meter = UiRect::new(r_audio.right() - 18.0 - meter_w, r_audio.y + (r_audio.h - 12.0) * 0.5, meter_w, 12.0);

        let mut cells = vec![r_prev, r_preset, r_fav, r_next];
        if let Some(rg) = r_bay_group {
            cells.push(rg);
        }
        cells.extend([r_audio, r_dual, r_strip, r_view, r_tune]);
        let mut r_dvr_b = None;
        let mut r_ref_b = None;
        let dock_h = if show_dvr_badge || show_ref_badge {
            let y2 = y1 + row_h + gap;
            if show_dvr_badge && show_ref_badge {
                let d_w = ((inner_w - gap) * 0.56).floor().max(84.0);
                let ref_w = (inner_w - gap - d_w).max(64.0);
                let rd = UiRect::new(dock_x + pad_x, y2, d_w, 24.0);
                let rr = UiRect::new(rd.right() + gap, y2, ref_w, 24.0);
                cells.push(rd);
                cells.push(rr);
                r_dvr_b = Some(rd);
                r_ref_b = Some(rr);
            } else if show_dvr_badge {
                let rd = UiRect::new(dock_x + pad_x, y2, inner_w.min(160.0), 24.0);
                cells.push(rd);
                r_dvr_b = Some(rd);
            } else {
                let rr = UiRect::new(dock_x + pad_x, y2, inner_w.min(140.0), 24.0);
                cells.push(rr);
                r_ref_b = Some(rr);
            }
            (y2 + 24.0 + 6.0) - dock_top
        } else {
            (y1 + row_h + 6.0) - dock_top
        };

        (
            UiRect::new(dock_x, dock_top, dock_w, dock_h),
            r_prev,
            r_preset,
            r_fav,
            r_next,
            r_bay_group,
            r_bay_l,
            r_bay_r,
            r_dual,
            r_strip,
            r_view,
            r_fp,
            r_bare,
            r_audio,
            r_meter,
            r_tune,
            r_dvr_b,
            r_ref_b,
            cells,
        )
    } else {
        // Spacious Floating Smoked-Glass Command Dock (centered near top edge)
        let dock_top = if show_dvr_rule {
            DVR_TRACK_HEIGHT_PX + (8.0 * dpi).round()
        } else {
            (14.0 * dpi).round()
        };
        let dock_h = (52.0 * dpi).round();
        let dock_w = (w - 40.0 * dpi).clamp(880.0 * dpi, 1240.0 * dpi).round();
        let dock_x = ((w - dock_w) * 0.5).round();

        let pad_x = (10.0 * dpi).round();
        let gap = (6.0 * dpi).round();
        let nav_sz = (34.0 * dpi).round();
        let pill_h = (36.0 * dpi).round();
        let nav_y = dock_top + ((dock_h - nav_sz) * 0.5).round();
        let pill_y = dock_top + ((dock_h - pill_h) * 0.5).round();

        let compact = dock_w < 1100.0 * dpi;
        let w_bay = if state.dual_bay_enabled {
            (if compact { 58.0 } else { 66.0 } * dpi).round()
        } else {
            0.0
        };
        let w_dual = (if compact { 52.0 } else { 60.0 } * dpi).round();
        let w_strip = (if compact { 52.0 } else { 60.0 } * dpi).round();
        let w_view = (if compact { 142.0 } else { 172.0 } * dpi).round();
        let w_tune = (if compact { 76.0 } else { 88.0 } * dpi).round();
        let w_dvr = if show_dvr_badge { (82.0 * dpi).round() } else { 0.0 };
        let w_ref = if show_ref_badge { (62.0 * dpi).round() } else { 0.0 };
        let extra_left = (if state.dual_bay_enabled { w_bay + gap } else { 0.0 })
            + (if show_dvr_badge { w_dvr + gap } else { 0.0 })
            + (if show_ref_badge { w_ref + gap } else { 0.0 });

        let left_fixed = nav_sz * 3.0 + gap * 3.0 + extra_left;
        let right_total = w_dual + gap + w_strip + gap + w_view + gap + w_tune;
        let zone_gap = (12.0 * dpi).round();
        let inner_w = dock_w - pad_x * 2.0;
        let mid_budget = (inner_w - left_fixed - right_total - zone_gap * 2.0).max(160.0 * dpi);

        let w_preset = (mid_budget * 0.44)
            .clamp(116.0 * dpi, 280.0 * dpi)
            .round()
            .min((mid_budget - 196.0 * dpi).max(96.0 * dpi));
        let max_audio_w = (mid_budget - w_preset).max(96.0 * dpi);
        let w_audio = max_audio_w.clamp(96.0 * dpi, 356.0 * dpi).round();

        let mut cells = Vec::with_capacity(12);

        // Left Zone: [ ‹ ] [ Preset Title Pill ] [ ★ ] [ › ] ([ L | R ]) (+ optional DVR/REF badges)
        let mut lx = dock_x + pad_x;
        let r_prev = UiRect::new(lx, nav_y, nav_sz, nav_sz);
        cells.push(r_prev);
        lx = r_prev.right() + gap;

        let r_preset = UiRect::new(lx, pill_y, w_preset, pill_h);
        cells.push(r_preset);
        lx = r_preset.right() + gap;

        let r_fav = UiRect::new(lx, nav_y, nav_sz, nav_sz);
        cells.push(r_fav);
        lx = r_fav.right() + gap;

        let r_next = UiRect::new(lx, nav_y, nav_sz, nav_sz);
        cells.push(r_next);
        lx = r_next.right();

        let (r_bay_group, r_bay_l, r_bay_r) = if state.dual_bay_enabled {
            let rg = UiRect::new(lx + gap, pill_y, w_bay, pill_h);
            let seg_pad = (3.0 * dpi).round();
            let seg_gap = (2.0 * dpi).round();
            let sw = ((rg.w - seg_pad * 2.0 - seg_gap) * 0.5).floor();
            let rl = UiRect::new(rg.x + seg_pad, rg.y + seg_pad, sw, rg.h - seg_pad * 2.0);
            let rr = UiRect::new(
                rl.right() + seg_gap,
                rg.y + seg_pad,
                (rg.right() - seg_pad - (rl.right() + seg_gap)).max(16.0),
                rg.h - seg_pad * 2.0,
            );
            cells.push(rg);
            lx = rg.right();
            (Some(rg), Some(rl), Some(rr))
        } else {
            (None, None, None)
        };

        let r_dvr_b = show_dvr_badge.then(|| {
            let r = UiRect::new(lx + gap, pill_y, w_dvr, pill_h);
            cells.push(r);
            lx = r.right();
            r
        });
        let r_ref_b = show_ref_badge.then(|| {
            let r = UiRect::new(lx + gap, pill_y, w_ref, pill_h);
            cells.push(r);
            lx = r.right();
            r
        });

        // Right Zone: [ Dual ] [ Strip ] [ Faceplate | Bare ] [ Tune ▾ ]
        let right_end = dock_x + dock_w - pad_x;
        let r_tune = UiRect::new(right_end - w_tune, pill_y, w_tune, pill_h);
        let r_view = UiRect::new(r_tune.x - gap - w_view, pill_y, w_view, pill_h);
        let r_strip = UiRect::new(r_view.x - gap - w_strip, pill_y, w_strip, pill_h);
        let r_dual = UiRect::new(r_strip.x - gap - w_dual, pill_y, w_dual, pill_h);
        let seg_pad = (3.0 * dpi).round();
        let seg_gap = (2.0 * dpi).round();
        let seg_fp_w = ((r_view.w - seg_pad * 2.0 - seg_gap) * 0.56).round();
        let r_fp = UiRect::new(
            r_view.x + seg_pad,
            r_view.y + seg_pad,
            seg_fp_w,
            r_view.h - seg_pad * 2.0,
        );
        let r_bare = UiRect::new(
            r_fp.right() + seg_gap,
            r_view.y + seg_pad,
            (r_view.right() - seg_pad - (r_fp.right() + seg_gap)).max(24.0),
            r_view.h - seg_pad * 2.0,
        );

        // Center Zone: Audio capsule + inline 18-segment dual-row L/R LED micro-meter
        let avail_center_x0 = lx + zone_gap;
        let avail_center_x1 = r_dual.x - zone_gap;
        let actual_audio_w = w_audio
            .min((avail_center_x1 - avail_center_x0).max(80.0 * dpi))
            .round();
        let cx_audio = (avail_center_x0 + ((avail_center_x1 - avail_center_x0) - actual_audio_w) * 0.5).round();
        let r_audio = UiRect::new(cx_audio, pill_y, actual_audio_w, pill_h);
        let meter_w = (110.0 * dpi).round().min((r_audio.w * 0.42).round().max(40.0 * dpi));
        let meter_h = (12.0 * dpi).round();
        let r_meter = UiRect::new(
            r_audio.right() - (10.0 * dpi).round() - meter_w,
            r_audio.y + ((r_audio.h - meter_h) * 0.5).round(),
            meter_w,
            meter_h,
        );

        cells.push(r_audio);
        cells.push(r_dual);
        cells.push(r_strip);
        cells.push(r_view);
        cells.push(r_tune);

        (
            UiRect::new(dock_x, dock_top, dock_w, dock_h),
            r_prev,
            r_preset,
            r_fav,
            r_next,
            r_bay_group,
            r_bay_l,
            r_bay_r,
            r_dual,
            r_strip,
            r_view,
            r_fp,
            r_bare,
            r_audio,
            r_meter,
            r_tune,
            r_dvr_b,
            r_ref_b,
            cells,
        )
    };

    // Anchored Grouped Audio Source Popover (360 * dpi wide, 36 * dpi rows)
    let (audio_dropdown_rect, audio_refresh_rect) = if state.audio_menu_open {
        let vis_rows = audio_dropdown_visible_rows(state.audio_sources.len());
        let start = state
            .audio_menu_scroll
            .min(state.audio_sources.len().saturating_sub(vis_rows));
        let has_lb = state
            .audio_sources
            .iter()
            .skip(start)
            .take(vis_rows)
            .any(|s| is_loopback_audio_source(s));
        let has_in = state
            .audio_sources
            .iter()
            .skip(start)
            .take(vis_rows)
            .any(|s| !is_loopback_audio_source(s));
        let grp_hdr_total =
            (usize::from(has_lb) + usize::from(has_in)) as f32 * (22.0 * dpi).round()
                + if has_lb && has_in { (4.0 * dpi).round() } else { 0.0 };
        let dw = (360.0 * dpi).round().min((w - 16.0).max(220.0));
        let refresh_h = (32.0 * dpi).round();
        let row_pitch = (AUDIO_MENU_ROW_H * dpi).round();
        let dh = (34.0 * dpi).round()
            + grp_hdr_total
            + vis_rows as f32 * row_pitch
            + (12.0 * dpi).round()
            + refresh_h
            + (10.0 * dpi).round();
        let dx = audio_menu_btn_rect
            .x
            .round()
            .clamp(8.0, (w - 8.0 - dw).max(8.0));
        let dy = (top_bar_bounds.bottom() + (8.0 * dpi).round()).round();
        let dr = UiRect::new(dx, dy, dw, dh.min((h - dy - 8.0).max(120.0)));
        let pad_x = (8.0 * dpi).round();
        let refresh_r = UiRect::new(
            dr.x + pad_x,
            dr.bottom() - (10.0 * dpi).round() - refresh_h,
            (dr.w - pad_x * 2.0).max(40.0),
            refresh_h,
        );
        (Some(dr), Some(refresh_r))
    } else {
        (None, None)
    };

    // Standalone Test Signal Dropdown (preserved for legacy compatibility / benchmark tests)
    let test_dropdown_rect = if state.test_menu_open {
        let dw = (240.0 * dpi).round().min((w - 16.0).max(180.0));
        let dh = (32.0 * dpi).round()
            + TestSignalMode::ALL.len() as f32 * (AUDIO_MENU_ROW_H * dpi).round()
            + (10.0 * dpi).round();
        let dx = tune_btn_rect
            .x
            .round()
            .clamp(8.0, (w - 8.0 - dw).max(8.0));
        let dy = (top_bar_bounds.bottom() + (8.0 * dpi).round()).round();
        Some(UiRect::new(dx, dy, dw, dh.min((h - dy - 8.0).max(100.0))))
    } else {
        None
    };

    // `E` Mastering DSP Drawer (bottom-third) OR Right-Aligned Frosted `Tune ▾` Popover.
    // Modal Preset Browser suppresses the top-right `Tune` popover so they never overlap.
    let tuning_drawer_rect = if state.dsp_drawer_open {
        let deck_w = (w - 24.0).min(1040.0 * dpi);
        let deck_h = (h * 0.27).clamp(184.0, 236.0 * dpi);
        let deck_x = ((w - deck_w) * 0.5).round();
        let deck_y = (h - 14.0 - deck_h).max(top_bar_bounds.bottom() + 14.0).round();
        Some(UiRect::new(deck_x, deck_y, deck_w, deck_h))
    } else if state.tuning_open && !state.is_vault_open() {
        let pw = (340.0 * dpi).round().min((w - 16.0).max(220.0));
        let py = (top_bar_bounds.bottom() + (8.0 * dpi).round()).round();
        let ph = (368.0 * dpi).round().min((h - py - 12.0).max(200.0));
        let px = (tune_btn_rect.right() - pw)
            .round()
            .clamp(8.0, (w - 8.0 - pw).max(8.0));
        Some(UiRect::new(px, py, pw, ph))
    } else {
        None
    };

    // Controls inside the Frosted `Tune ▾` Popover
    let mut gain_slider_rect = None;
    let mut tune_test_pills = [zero; 5];
    let (tune_reset_rect, tune_dsp_btn_rect) =
        if state.tuning_open && !state.dsp_drawer_open && !state.is_vault_open() {
            if let Some(tr) = tuning_drawer_rect {
                let pad = (18.0 * dpi).round();
                let ix = tr.x + pad;
                let iw = (tr.w - pad * 2.0).max(80.0);
                gain_slider_rect = Some(UiRect::new(
                    ix,
                    tr.y + (44.0 * dpi).round(),
                    iw,
                    (6.0 * dpi).round().max(6.0),
                ));
                let seg_y = tr.y + (264.0 * dpi).round();
                let seg_h = (32.0 * dpi).round();
                let seg_gap = (3.0 * dpi).round();
                let seg_w = ((iw - seg_gap * 4.0) / 5.0).max(24.0);
                for i in 0..5 {
                    let x0 = ix + i as f32 * (seg_w + seg_gap);
                    let w_i = if i == 4 { (ix + iw) - x0 } else { seg_w };
                    tune_test_pills[i] = UiRect::new(x0, seg_y, w_i, seg_h);
                }
                let fh = (28.0 * dpi).round();
                let fy = tr.bottom() - (14.0 * dpi).round() - fh;
                let rr = UiRect::new(tr.right() - pad - (96.0 * dpi).round(), fy, (96.0 * dpi).round(), fh);
                let dr = UiRect::new(ix, fy, (136.0 * dpi).round().min((rr.x - ix - 8.0).max(40.0)), fh);
                (Some(rr), Some(dr))
            } else {
                (None, None)
            }
        } else {
            (None, None)
        };

    // Centered Preset Command Palette modal
    let atlas_drawer_rect = if state.is_vault_open() {
        let vault_w = (w - 32.0 * dpi).min(860.0 * dpi).max(280.0).round();
        let vault_x = ((w - vault_w) * 0.5).round();
        let vault_y = (top_bar_bounds.bottom() + (12.0 * dpi).round()).round();
        let bottom_limit = tuning_drawer_rect
            .filter(|tr| tr.y > h * 0.55)
            .map(|tr| tr.y - (12.0 * dpi).round())
            .unwrap_or(h - (20.0 * dpi).round());
        let vault_h = (bottom_limit - vault_y).clamp(220.0, (596.0 * dpi).round());
        Some(UiRect::new(vault_x, vault_y, vault_w, vault_h))
    } else {
        None
    };

    let realm_tabs = if let Some(vr) = atlas_drawer_rect {
        let pad_x = (20.0 * dpi).round().min(vr.w * 0.05);
        let tab_gap = (6.0 * dpi).round();
        let tab_w = ((vr.w - pad_x * 2.0 - tab_gap * 5.0) / 6.0).max(24.0);
        let tab_y = vr.y + (90.0 * dpi).round();
        let tab_h = (30.0 * dpi).round();
        std::array::from_fn(|i| {
            UiRect::new(vr.x + pad_x + i as f32 * (tab_w + tab_gap), tab_y, tab_w, tab_h)
        })
    } else {
        [zero; 6]
    };

    StudioLayout {
        dpi_scale: dpi,
        dvr_track_rect,
        dvr_badge_rect,
        ghost_ref_badge_rect,
        top_bar_bounds,
        prev_btn_rect,
        preset_selector_rect,
        fav_btn_rect,
        next_btn_rect,
        bay_focus_group_rect,
        bay_focus_left_rect,
        bay_focus_right_rect,
        dual_bay_btn_rect,
        strip_mode_btn_rect,
        view_mode_btn_rect,
        view_faceplate_rect,
        view_bare_rect,
        audio_menu_btn_rect,
        audio_meter_rect,
        test_menu_btn_rect: tune_btn_rect,
        gain_slider_rect,
        pin_btn_rect: tune_btn_rect,
        audio_dropdown_rect,
        audio_refresh_rect,
        test_dropdown_rect,
        tune_reset_rect,
        tune_dsp_btn_rect,
        tune_test_pills,
        audio_io_rect: audio_menu_btn_rect,
        dsp_safety_badge_rect: audio_menu_btn_rect,
        eq_overlay_btn_rect: zero,
        quality_selector_rect: zero,
        reset_tripod_rect: zero,
        telemetry_readout_rect: zero,
        lufs_cell_rect: None,
        dbtp_cell_rect: audio_menu_btn_rect,
        plinth_cell_rect: None,
        vault_btn_rect: preset_selector_rect,
        tune_btn_rect,
        dsp_btn_rect: None,
        visible_bar_cells,
        atlas_drawer_rect,
        tuning_drawer_rect,
        realm_tabs,
    }
}

/// Unified mouse hit-testing for the Floating Command Dock, popovers, Preset Browser, DVR & DSP drawer.
pub fn hit_test_studio_ui(
    width: u32,
    height: u32,
    state: &StudioUiState,
    px: f32,
    py: f32,
) -> Option<StudioUiHitTarget> {
    let layout = compute_studio_layout(width, height, state);
    let dpi = layout.dpi_scale;

    // 1. Floating dropdown menus take top priority
    if state.audio_menu_open {
        if let Some(ar) = layout.audio_dropdown_rect {
            if ar.contains(px, py) {
                if layout.audio_refresh_rect.is_some_and(|r| r.contains(px, py)) {
                    return Some(StudioUiHitTarget::AudioRefreshDevices);
                }
                for entry in audio_popover_entries(ar, &state.audio_sources, state.audio_menu_scroll, dpi) {
                    if let AudioMenuEntry::DeviceRow { rect, source_idx } = entry {
                        if rect.contains(px, py) {
                            return Some(StudioUiHitTarget::AudioSourceItem(source_idx));
                        }
                    }
                }
                return None;
            }
        }
    }

    if state.test_menu_open {
        if let Some(tr_m) = layout.test_dropdown_rect {
            if tr_m.contains(px, py) {
                for i in 0..TestSignalMode::ALL.len() {
                    if test_dropdown_row_rect(tr_m, i).contains(px, py) {
                        return Some(StudioUiHitTarget::TestSignalItem(i));
                    }
                }
                return None;
            }
        }
    }

    // 2. DVR timeline rule
    if layout.dvr_track_rect.is_some_and(|r| r.contains(px, py)) {
        return Some(StudioUiHitTarget::DvrTrack);
    }

    // 3. Floating Smoked-Glass Command Dock
    if state.top_bar_pinned || state.bar_opacity > 0.05 {
        if layout.top_bar_bounds.contains(px, py) {
            if layout.prev_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::PrevPreset);
            }
            if layout.preset_selector_rect.contains(px, py) {
                return Some(StudioUiHitTarget::PresetPicker);
            }
            if layout.fav_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::FavoriteToggle);
            }
            if layout.next_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::NextPreset);
            }
            if layout.bay_focus_left_rect.is_some_and(|r| r.contains(px, py)) {
                return Some(StudioUiHitTarget::BayFocusLeft);
            }
            if layout.bay_focus_right_rect.is_some_and(|r| r.contains(px, py)) {
                return Some(StudioUiHitTarget::BayFocusRight);
            }
            if layout.dual_bay_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::DualBayToggle);
            }
            if layout.strip_mode_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::StripModeToggle);
            }
            if layout.view_faceplate_rect.contains(px, py) {
                return Some(StudioUiHitTarget::ViewFaceplate);
            }
            if layout.view_bare_rect.contains(px, py) {
                return Some(StudioUiHitTarget::ViewBare);
            }
            if layout.view_mode_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::ViewModeToggle);
            }
            if layout.audio_menu_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::AudioMenuToggle);
            }
            if layout.tune_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::TuneToggle);
            }
        }
    }

    // 4. Preset Command Palette Modal
    if state.is_vault_open() {
        if let Some(vr) = layout.atlas_drawer_rect {
            if vr.contains(px, py) {
                for (ti, tr_tab) in layout.realm_tabs.iter().enumerate() {
                    if tr_tab.contains(px, py) {
                        return Some(StudioUiHitTarget::VaultTab(ti));
                    }
                }
                for si in 0..STUDIO_SCENE_SLOT_COUNT {
                    if vault_scene_slot_rect_dpi(vr, si, dpi).contains(px, py) {
                        return Some(StudioUiHitTarget::VaultSceneSlot(si));
                    }
                }
                let matches = filter_vault_presets_with_favorites(
                    &state.vault_query,
                    state.vault_filter,
                    &state.favorites,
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
                for vis_i in 0..max_rows {
                    let rr = vault_row_rect_dpi(vr, vis_i, dpi);
                    if rr.contains(px, py) {
                        if let Some(&cat_idx) = matches.get(scroll + vis_i) {
                            if vault_row_star_rect(rr).contains(px, py) {
                                return Some(StudioUiHitTarget::VaultRowStar(cat_idx));
                            }
                            return Some(StudioUiHitTarget::VaultRow(cat_idx));
                        }
                    }
                }
                return None;
            }
        }
    }

    // 5. Frosted `Tune ▾` Popover OR Bottom-Third `E` Mastering DSP Drawer
    if let Some(tr) = layout.tuning_drawer_rect {
        if tr.contains(px, py) {
            if state.dsp_drawer_open {
                if dsp_bypass_button_rect(tr).contains(px, py) {
                    return Some(StudioUiHitTarget::DspBypassButton);
                }
                for ci in 0..GhostReferenceMode::ALL.len() {
                    if dsp_ref_chip_rect(tr, ci).contains(px, py) {
                        return Some(StudioUiHitTarget::DspRefChip(ci));
                    }
                }
                for vi in 0..DSP_DRAWER_VENUES.len() {
                    if dsp_venue_pill_rect(tr, vi).is_some_and(|r| r.contains(px, py)) {
                        return Some(StudioUiHitTarget::DspVenuePill(vi));
                    }
                }
                for b in 0..10 {
                    if dsp_eq_band_rect(tr, b).contains(px, py) {
                        return Some(StudioUiHitTarget::DspEqBand(b));
                    }
                }
            } else {
                if let Some(gr) = layout.gain_slider_rect {
                    if gr.pad_y(10.0 * dpi).contains(px, py) {
                        return Some(StudioUiHitTarget::GainSlider);
                    }
                }
                for i in 0..5 {
                    if layout.tune_test_pills[i].contains(px, py) {
                        return Some(StudioUiHitTarget::TestSignalItem(i));
                    }
                }
                if layout.tune_reset_rect.is_some_and(|r| r.contains(px, py)) {
                    return Some(StudioUiHitTarget::TuneReset);
                }
                if layout.tune_dsp_btn_rect.is_some_and(|r| r.contains(px, py)) {
                    return Some(StudioUiHitTarget::TuneDspToggle);
                }
                for s_idx in 0..state.tuning_params.len().min(3) {
                    let track = tuning_param_slider_rect_dpi(tr, s_idx, dpi);
                    if track.pad_y(10.0 * dpi).contains(px, py) {
                        return Some(StudioUiHitTarget::TuneSlider(s_idx));
                    }
                }
            }
        }
    }

    None
}

