pub use crate::dock::{StudioLayout, StudioUiHitTarget, StudioUiState};
pub use crate::dock_layout::{compute_studio_layout, hit_test_studio_ui};
pub use crate::popovers::{
    audio_dropdown_row_rect, audio_dropdown_visible_rows, audio_popover_entries,
    compute_diegetic_callout_layout, compute_watchmaker_callouts_layout, dsp_bypass_button_rect,
    dsp_eq_band_rect, dsp_ghost_graph_rect, dsp_ref_chip_rect, dsp_venue_pill_rect,
    is_loopback_audio_source, test_dropdown_row_rect, tuning_param_slider_rect,
    tuning_param_slider_rect_dpi, AudioMenuEntry, DiegeticCalloutLayout, DiegeticCalloutState,
    WatchmakerCalloutLayout, WatchmakerTierCallout, DSP_DRAWER_VENUES,
};
pub use crate::preset_browser::{
    classify_preset_display_tech, filter_vault_presets, filter_vault_presets_with_favorites,
    preset_wave_tag, vault_row_rect, vault_row_rect_dpi, vault_row_star_rect,
    vault_scene_slot_rect, vault_scene_slot_rect_dpi, vault_search_rect, vault_search_rect_dpi,
    vault_visible_row_count, vault_visible_row_count_dpi, VaultTechFilter,
};
pub use crate::primitives::{
    db_to_gain_norm, dock_faceplate_offset_px, dvr_scrub_norm_at, dvr_track_span,
    format_dbtp_tabular, format_lufs_short_tabular, gain_norm_at, gain_norm_to_db,
    plinth_short_tag, TallyState, UiRect, AUDIO_MENU_MAX_ROWS, AUDIO_MENU_ROW_H,
    CALLOUT_FADE_DURATION_SEC, DVR_TRACK_HEIGHT_PX, GALLERY_IDLE_HIDE_SEC,
    PRESET_DISSOLVE_DURATION_SEC, TALLY_PEAK_CLIP_DBTP, TOP_BAR_HEIGHT_PX,
};

#[cfg(test)]
use sonora_presets::PRESET_CATALOG;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn studio_layout_has_zero_overlaps_across_all_resolutions_and_hidpi() {
        let viewports = [
            (390, 844, 1.0_f32),
            (1280, 720, 1.0),
            (1920, 1080, 1.0),
            (2560, 1440, 1.5),
            (3440, 1440, 1.0),
            (5120, 1440, 1.0),
        ];
        let states = [
            (false, false, false, false),
            (true, false, false, false),
            (false, true, false, false),
            (false, false, true, false),
            (true, true, false, false),
            (true, false, true, false),
            (false, false, false, true),
        ];

        let mock_sources = vec![
            "System Audio (Windows Default Output)".to_string(),
            "[Loopback] Speakers (Realtek Audio)".to_string(),
            "[Loopback] Headphones (DAC USB)".to_string(),
            "[Input] Microphone Array".to_string(),
            "[Input] Line In (Interface)".to_string(),
        ];

        for (w, h, dpi) in viewports {
            for (vault_open, tuning_open, dsp_drawer_open, audio_menu_open) in states {
                let st = StudioUiState {
                    dpi_scale: dpi,
                    vault_open,
                    tuning_open,
                    dsp_drawer_open,
                    audio_menu_open,
                    audio_sources: mock_sources.clone(),
                    tuning_params: vec![
                        ("Space Mix".into(), "50%".into(), 0.5),
                        ("Room Size".into(), "60%".into(), 0.6),
                        ("Decay".into(), "40%".into(), 0.4),
                    ],
                    ..StudioUiState::default()
                };
                let layout = compute_studio_layout(w, h, &st);
                let ctrls = layout.top_bar_controls();
                for (i, a) in ctrls.iter().enumerate() {
                    assert!(
                        a.x >= 0.0
                            && a.y >= 0.0
                            && a.right() <= w as f32 + 0.01
                            && a.bottom() <= h as f32 + 0.01,
                        "control {i} out of bounds at {w}x{h}@{dpi}x: {a:?}"
                    );
                    assert!(
                        a.w >= 24.0 && a.h >= 20.0,
                        "control {i} too small at {w}x{h}@{dpi}x: {a:?}"
                    );
                    for (j, b) in ctrls.iter().enumerate().skip(i + 1) {
                        assert!(
                            !a.intersects(*b),
                            "controls {i} and {j} overlap at {w}x{h}@{dpi}x: {a:?} vs {b:?}"
                        );
                    }
                }
                assert!(!layout.view_faceplate_rect.intersects(layout.view_bare_rect));
                if let Some(ar) = layout.audio_dropdown_rect {
                    assert!(!ar.intersects(layout.top_bar_bounds));
                    assert!(ar.x >= 0.0 && ar.right() <= w as f32 + 0.01 && ar.bottom() <= h as f32 + 0.01);
                    let rr = layout.audio_refresh_rect.expect("refresh button");
                    assert!(rr.x >= ar.x && rr.right() <= ar.right() && rr.bottom() <= ar.bottom());
                    let entries = audio_popover_entries(ar, &mock_sources, 0, dpi);
                    let first_dev = entries.iter().find_map(|e| match *e {
                        AudioMenuEntry::DeviceRow { rect, source_idx } => Some((rect, source_idx)),
                        _ => None,
                    });
                    if let Some((r0, idx0)) = first_dev {
                        assert_eq!(
                            hit_test_studio_ui(w, h, &st, r0.x + 8.0, r0.y + 8.0),
                            Some(StudioUiHitTarget::AudioSourceItem(idx0))
                        );
                    }
                    assert_eq!(
                        hit_test_studio_ui(w, h, &st, rr.x + 8.0, rr.y + 8.0),
                        Some(StudioUiHitTarget::AudioRefreshDevices)
                    );
                }
                if let Some(vr) = layout.atlas_drawer_rect {
                    assert!(!vr.intersects(layout.top_bar_bounds));
                    assert_eq!(layout.realm_tabs.len(), 6);
                    for (i, a) in layout.realm_tabs.iter().enumerate() {
                        for (j, b) in layout.realm_tabs.iter().enumerate().skip(i + 1) {
                            assert!(!a.intersects(*b), "vault tabs {i} & {j} overlap at {w}x{h}@{dpi}x");
                        }
                    }
                }
                if let Some(tr) = layout.tuning_drawer_rect {
                    assert!(!tr.intersects(layout.top_bar_bounds));
                    if let (Some(rr), Some(dr)) = (layout.tune_reset_rect, layout.tune_dsp_btn_rect) {
                        assert!(!rr.intersects(dr));
                        assert!(rr.right() <= tr.right() + 0.01 && dr.x >= tr.x - 0.01);
                    }
                }
                if let (Some(vr), Some(tr)) = (layout.atlas_drawer_rect, layout.tuning_drawer_rect) {
                    assert!(!vr.intersects(tr));
                }
                if !audio_menu_open {
                    assert_eq!(
                        hit_test_studio_ui(w, h, &st, layout.view_faceplate_rect.x + 4.0, layout.view_faceplate_rect.y + 4.0),
                        Some(StudioUiHitTarget::ViewFaceplate)
                    );
                    assert_eq!(
                        hit_test_studio_ui(w, h, &st, layout.view_bare_rect.x + 4.0, layout.view_bare_rect.y + 4.0),
                        Some(StudioUiHitTarget::ViewBare)
                    );
                }
            }
        }
    }

    #[test]
    fn gain_slider_centers_0db_and_idle_hides_after_4s() {
        assert!((db_to_gain_norm(0.0) - 0.5).abs() < 1.0e-5);
        assert!((gain_norm_to_db(0.5)).abs() < 1.0e-5);
        assert!((db_to_gain_norm(-24.0)).abs() < 1.0e-5);
        assert!((db_to_gain_norm(24.0) - 1.0).abs() < 1.0e-5);

        let mut st = StudioUiState::default();
        st.top_bar_pinned = false;
        for _ in 0..235 {
            st.tick_ui(1.0 / 60.0); // 3.92s < 4.0s
        }
        assert!(st.bar_opacity > 0.99, "dock hid before 4.0s: {}", st.bar_opacity);
        for _ in 0..90 {
            st.tick_ui(1.0 / 60.0);
        }
        assert_eq!(st.bar_opacity, 0.0, "dock did not fade to 0% after idle");

        st.notify_pointer_activity();
        for _ in 0..5 {
            st.tick_ui(1.0 / 60.0);
        }
        assert!(st.bar_opacity > 0.98, "dock did not wake within 90ms: {}", st.bar_opacity);
    }

    #[test]
    fn vault_6_categories_index_all_presets() {
        let all = filter_vault_presets("", VaultTechFilter::All);
        assert!(PRESET_CATALOG.len() >= 90);
        assert_eq!(all.len(), PRESET_CATALOG.len());
        for f in VaultTechFilter::ALL
            .into_iter()
            .skip(1)
            .filter(|&tf| tf != VaultTechFilter::Favorites)
        {
            assert!(!filter_vault_presets("", f).is_empty(), "empty filter {f:?}");
        }
        let hits = filter_vault_presets("e2000", VaultTechFilter::Hardware);
        assert!(!hits.is_empty());
        assert_eq!(PRESET_CATALOG[hits[0]].id, "hw-ta-e2000");

        let thermal = filter_vault_presets("thermal", VaultTechFilter::Crt);
        assert!(!thermal.is_empty());
        assert_eq!(PRESET_CATALOG[thermal[0]].id, "sony-up897-thermal");
    }

    #[test]
    fn bespoke_faceplate_pill_unlocks_only_twenty_bespoke_units() {
        let unlocked: Vec<&str> = PRESET_CATALOG
            .iter()
            .filter(|p| p.has_bespoke_faceplate)
            .map(|p| p.id)
            .collect();
        assert_eq!(
            unlocked,
            vec![
                "hw-str-d2020",
                "hw-ta-e1000",
                "hw-ta-e2000",
                "hw-sony-str-d1011s",
                "hw-str-av850",
                "hw-seq-333",
                "hw-seq-711",
                "hw-seq-411",
                "hw-sony-mhc-99es",
                "technics-vfd",
                "car-sony-xe744",
                "car-sony-xe90mk2",
                "car-alpine-3331",
                "car-pioneer-carrozzeria",
                "car-pioneer-oel",
                "car-pioneer-p99rs",
                "car-sony-blackpanel",
                "car-sony-xr-c900",
                "car-alpine-7909",
                "car-alpine-cda9887",
                "car-kenwood-kdc",
                "sony-up897-thermal",
                "sansui-se9-servo",
                "technics-sh8066-touch",
                "klark-dn60-rt60",
                "sony-rolly-kinetic",
                "pcb-enig-bus-rta",
                "pcb-kapton-flex-asic",
                "hw-ta-n77",
                "hw-ta-e9000",
            ]
        );
    }

    #[test]
    fn ui_dock_with_dual_and_strip_pills_has_zero_overlaps_720p_to_5k() {
        let viewports = [
            (390, 844, 1.0_f32),
            (1120, 320, 1.0),
            (1280, 720, 1.0),
            (1920, 1080, 1.0),
            (2560, 1440, 1.5),
            (3440, 1440, 1.0),
            (5120, 420, 1.0),
            (5120, 1440, 1.0),
        ];
        for (w, h, dpi) in viewports {
            for dual in [false, true] {
                for strip in [false, true] {
                    for badges in [false, true] {
                        let mut st = StudioUiState {
                            dpi_scale: dpi,
                            dual_bay_enabled: dual,
                            active_bay_focus: sonora_core::BayFocus::Right,
                            strip_mode_active: strip,
                            tuning_open: badges && h >= 500,
                            ..StudioUiState::default()
                        };
                        if badges {
                            st.dvr.is_live = false;
                            st.ghost_ref.mode = sonora_core::GhostReferenceMode::HarmanNeutralMaster;
                        }
                        let layout = compute_studio_layout(w, h, &st);
                        let ctrls = layout.top_bar_controls();
                        for (i, a) in ctrls.iter().enumerate() {
                            assert!(
                                a.x >= 0.0
                                    && a.y >= 0.0
                                    && a.right() <= w as f32 + 0.01
                                    && a.bottom() <= h as f32 + 0.01,
                                "control {i} OOB at {w}x{h}@{dpi}x dual={dual} strip={strip}: {a:?}"
                            );
                            assert!(
                                a.w >= 24.0 && a.h >= 20.0,
                                "control {i} too small at {w}x{h}@{dpi}x dual={dual}: {a:?}"
                            );
                            for (j, b) in ctrls.iter().enumerate().skip(i + 1) {
                                assert!(
                                    !a.intersects(*b),
                                    "controls {i} & {j} overlap at {w}x{h}@{dpi}x dual={dual} badges={badges}: {a:?} vs {b:?}"
                                );
                            }
                        }
                        assert_eq!(
                            hit_test_studio_ui(
                                w,
                                h,
                                &st,
                                layout.dual_bay_btn_rect.x + 6.0,
                                layout.dual_bay_btn_rect.y + 6.0,
                            ),
                            Some(StudioUiHitTarget::DualBayToggle)
                        );
                        assert_eq!(
                            hit_test_studio_ui(
                                w,
                                h,
                                &st,
                                layout.strip_mode_btn_rect.x + 6.0,
                                layout.strip_mode_btn_rect.y + 6.0,
                            ),
                            Some(StudioUiHitTarget::StripModeToggle)
                        );
                        if dual {
                            let rbl = layout.bay_focus_left_rect.expect("left bay pill");
                            let rbr = layout.bay_focus_right_rect.expect("right bay pill");
                            assert!(!rbl.intersects(rbr));
                            assert_eq!(
                                hit_test_studio_ui(w, h, &st, rbl.x + 4.0, rbl.y + 4.0),
                                Some(StudioUiHitTarget::BayFocusLeft)
                            );
                            assert_eq!(
                                hit_test_studio_ui(w, h, &st, rbr.x + 4.0, rbr.y + 4.0),
                                Some(StudioUiHitTarget::BayFocusRight)
                            );
                        }
                    }
                }
            }
        }

        // Verify compact strip mode uses 1.6s auto-hide even while pinned.
        let mut st = StudioUiState {
            top_bar_pinned: true,
            compact_strip_auto_hide: true,
            ..StudioUiState::default()
        };
        for _ in 0..90 {
            st.tick_ui(1.0 / 60.0); // 1.5s < 1.6s
        }
        assert!(st.bar_opacity > 0.99, "strip hid before 1.6s: {}", st.bar_opacity);
        for _ in 0..60 {
            st.tick_ui(1.0 / 60.0);
        }
        assert_eq!(st.bar_opacity, 0.0, "strip did not auto-hide to 0%");
    }
}


