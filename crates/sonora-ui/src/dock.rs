use std::collections::BTreeSet;

use sonora_core::{
    fin0, BayFocus, DvrTimelineView, EqOverlayMode, GhostTonalComparison, PresentationMode,
    SoundfieldVenue, StudioPlinthProfile, StudioSceneSlot, TestSignalMode, VisualRealm, STUDIO_SCENE_SLOT_COUNT,
};
use sonora_render::QualityProfile;

use crate::popovers::{DiegeticCalloutState, WatchmakerTierCallout};
use crate::preset_browser::{filter_vault_presets_with_favorites, VaultTechFilter};
use crate::primitives::{
    CALLOUT_FADE_DURATION_SEC, GALLERY_IDLE_HIDE_SEC, PRESET_DISSOLVE_DURATION_SEC, UiRect,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StudioUiHitTarget {
    PrevPreset,
    PresetPicker,
    FavoriteToggle,
    NextPreset,
    BayFocusLeft,
    BayFocusRight,
    DualBayToggle,
    StripModeToggle,
    ViewModeToggle,
    ViewFaceplate,
    ViewBare,
    AudioMenuToggle,
    TestMenuToggle,
    GainSlider,
    TuneToggle,
    PinToggle,
    AudioSourceItem(usize),
    AudioRefreshDevices,
    TestSignalItem(usize),
    TuneReset,
    TuneDspToggle,
    TuneSlider(usize),
    VaultTab(usize),
    VaultSceneSlot(usize),
    VaultRowStar(usize),
    VaultRow(usize),
    DvrTrack,
    DspBypassButton,
    DspVenuePill(usize),
    DspRefChip(usize),
    DspEqBand(usize),
}

#[derive(Clone, Debug)]
pub struct StudioUiState {
    pub preset_id: String,
    pub preset_index: usize,
    pub preset_title: String,
    pub preset_realm: VisualRealm,
    pub presentation_mode: PresentationMode,
    pub has_physical_faceplate: bool,
    pub has_bespoke_faceplate: bool,
    pub dual_bay_enabled: bool,
    pub active_bay_focus: BayFocus,
    pub strip_mode_active: bool,
    pub compact_strip_auto_hide: bool,
    pub top_bar_pinned: bool,
    pub dpi_scale: f32,
    pub audio_device_label: String,
    pub audio_sources: Vec<String>,
    pub audio_active_source_idx: usize,
    pub audio_live_dbfs: f32,
    pub audio_live_dbfs_l: f32,
    pub audio_live_dbfs_r: f32,
    pub audio_live_level_01: f32,
    pub audio_stream_active: bool,
    pub audio_menu_open: bool,
    pub audio_menu_scroll: usize,
    pub test_menu_open: bool,
    pub test_signal_mode: TestSignalMode,
    pub input_gain_db: f32,
    pub hovered_target: Option<StudioUiHitTarget>,
    pub studio_plinth: StudioPlinthProfile,
    pub dsp_bypass: bool,
    pub eq_overlay: EqOverlayMode,
    pub quality: QualityProfile,
    pub atlas_open: bool,
    pub atlas_filter: Option<VisualRealm>,
    pub vault_open: bool,
    pub vault_query: String,
    pub vault_filter: VaultTechFilter,
    pub vault_selected_row: usize,
    pub vault_scroll_offset: usize,
    pub favorites: BTreeSet<String>,
    pub scene_slots: [Option<StudioSceneSlot>; STUDIO_SCENE_SLOT_COUNT],
    pub status_flash: Option<(String, f32)>,
    pub tuning_open: bool,
    pub dsp_drawer_open: bool,
    pub dsp_venue: SoundfieldVenue,
    pub dsp_dbfb_enabled: bool,
    pub dsp_graphic_eq_db: [f32; 10],
    pub tuning_params: Vec<(String, String, f32)>,
    pub dvr: DvrTimelineView,
    pub ghost_ref: GhostTonalComparison,
    pub explode_t: f32,
    pub watchmaker_tiers: Option<[WatchmakerTierCallout; 3]>,
    pub pointer_idle_sec: f32,
    pub bar_opacity: f32,
    pub preset_dissolve_rem_sec: f32,
    pub control_hovered_or_dragged: bool,
    pub callout: Option<DiegeticCalloutState>,
    pub fps: f32,
    pub frame_ms: f32,
    pub draw_calls: u32,
}

impl Default for StudioUiState {
    fn default() -> Self {
        Self {
            preset_id: "hw-ta-e2000".into(),
            preset_index: 0,
            preset_title: "Sony ES TA-E2000ESD".into(),
            preset_realm: VisualRealm::SonyEsHeritage,
            presentation_mode: PresentationMode::BareSpectrum,
            has_physical_faceplate: true,
            has_bespoke_faceplate: true,
            dual_bay_enabled: false,
            active_bay_focus: BayFocus::Left,
            strip_mode_active: false,
            compact_strip_auto_hide: false,
            top_bar_pinned: true,
            dpi_scale: 1.0,
            audio_device_label: "System Loopback".into(),
            audio_sources: vec!["System Audio (Default Output)".into()],
            audio_active_source_idx: 0,
            audio_live_dbfs: -120.0,
            audio_live_dbfs_l: -120.0,
            audio_live_dbfs_r: -120.0,
            audio_live_level_01: 0.0,
            audio_stream_active: false,
            audio_menu_open: false,
            audio_menu_scroll: 0,
            test_menu_open: false,
            test_signal_mode: TestSignalMode::Off,
            input_gain_db: 0.0,
            hovered_target: None,
            studio_plinth: StudioPlinthProfile::ObsidianSlate,
            dsp_bypass: true,
            eq_overlay: EqOverlayMode::Off,
            quality: QualityProfile::NominalDesktop,
            atlas_open: false,
            atlas_filter: None,
            vault_open: false,
            vault_query: String::new(),
            vault_filter: VaultTechFilter::All,
            vault_selected_row: 0,
            vault_scroll_offset: 0,
            favorites: BTreeSet::new(),
            scene_slots: std::array::from_fn(|_| None),
            status_flash: None,
            tuning_open: false,
            dsp_drawer_open: false,
            dsp_venue: SoundfieldVenue::Bypass,
            dsp_dbfb_enabled: false,
            dsp_graphic_eq_db: [0.0; 10],
            tuning_params: Vec::new(),
            dvr: DvrTimelineView::default(),
            ghost_ref: GhostTonalComparison::default(),
            explode_t: 0.0,
            watchmaker_tiers: None,
            pointer_idle_sec: 0.0,
            bar_opacity: 1.0,
            preset_dissolve_rem_sec: 0.0,
            control_hovered_or_dragged: false,
            callout: None,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
        }
    }
}

impl StudioUiState {
    #[inline]
    pub fn eff_dpi(&self) -> f32 {
        fin0(self.dpi_scale).clamp(1.0, 4.0)
    }

    pub fn is_vault_open(&self) -> bool {
        self.vault_open || self.atlas_open
    }

    pub fn has_open_drawer(&self) -> bool {
        self.is_vault_open()
            || self.tuning_open
            || self.dsp_drawer_open
            || self.audio_menu_open
            || self.test_menu_open
    }

    pub fn open_vault(&mut self) {
        self.vault_open = true;
        self.atlas_open = false;
        self.audio_menu_open = false;
        self.test_menu_open = false;
        self.tuning_open = false;
        self.vault_selected_row = 0;
        self.vault_scroll_offset = 0;
        self.notify_pointer_activity();
    }

    pub fn close_all_drawers(&mut self) {
        self.vault_open = false;
        self.atlas_open = false;
        self.tuning_open = false;
        self.dsp_drawer_open = false;
        self.audio_menu_open = false;
        self.test_menu_open = false;
        self.notify_pointer_activity();
    }

    pub fn vault_push_char(&mut self, ch: char) {
        if self.vault_query.len() < 48 {
            self.vault_query.push(ch);
            self.vault_selected_row = 0;
            self.vault_scroll_offset = 0;
        }
        self.notify_pointer_activity();
    }

    pub fn vault_backspace(&mut self) {
        self.vault_query.pop();
        self.vault_selected_row = 0;
        self.vault_scroll_offset = 0;
        self.notify_pointer_activity();
    }

    pub fn vault_move_selection(&mut self, delta: isize) {
        let matches =
            filter_vault_presets_with_favorites(&self.vault_query, self.vault_filter, &self.favorites);
        if matches.is_empty() {
            self.vault_selected_row = 0;
            self.vault_scroll_offset = 0;
            return;
        }
        let max_idx = matches.len().saturating_sub(1) as isize;
        self.vault_selected_row = (self.vault_selected_row as isize + delta).clamp(0, max_idx) as usize;
        self.notify_pointer_activity();
    }

    pub fn vault_confirm_preset_index(&self) -> Option<usize> {
        let matches =
            filter_vault_presets_with_favorites(&self.vault_query, self.vault_filter, &self.favorites);
        matches
            .get(self.vault_selected_row)
            .copied()
            .or_else(|| matches.first().copied())
    }

    pub fn trigger_preset_dissolve(&mut self) {
        self.preset_dissolve_rem_sec = PRESET_DISSOLVE_DURATION_SEC;
    }

    pub fn trigger_status_flash(&mut self, msg: impl Into<String>, duration_sec: f32) {
        let d = fin0(duration_sec).max(0.05);
        self.status_flash = Some((msg.into(), d));
        self.pointer_idle_sec = 0.0;
        self.bar_opacity = 1.0;
    }

    /// Advances the `4.0 s` idle auto-hide fade (`< 90 ms` wake when unpinned),
    /// `120 ms` optical cross-dissolve, status flash timer, and `550 ms` callout fade.
    pub fn tick_ui(&mut self, dt_sec: f32) {
        let dt = fin0(dt_sec).clamp(0.0, 0.25);

        if let Some((_, ref mut rem)) = self.status_flash {
            *rem -= dt;
            if *rem <= 0.0 {
                self.status_flash = None;
            }
        }

        let idle_hide_sec = if self.compact_strip_auto_hide {
            1.6_f32
        } else {
            GALLERY_IDLE_HIDE_SEC
        };
        let force_visible = (self.top_bar_pinned && !self.compact_strip_auto_hide)
            || self.has_open_drawer()
            || self.control_hovered_or_dragged
            || !self.dvr.is_live
            || self.dvr.hover_datum_zone
            || self.status_flash.is_some();

        if force_visible {
            self.pointer_idle_sec = 0.0;
            if self.status_flash.is_some() || (self.top_bar_pinned && !self.compact_strip_auto_hide) {
                self.bar_opacity = 1.0;
            } else {
                let wake_alpha = 1.0 - (-dt * 52.0).exp();
                self.bar_opacity = (self.bar_opacity + (1.0 - self.bar_opacity) * wake_alpha).clamp(0.0, 1.0);
            }
        } else {
            self.pointer_idle_sec += dt;
            if self.pointer_idle_sec >= idle_hide_sec {
                let hide_alpha = 1.0 - (-dt * 9.5).exp();
                self.bar_opacity = (self.bar_opacity * (1.0 - hide_alpha)).clamp(0.0, 1.0);
                if self.bar_opacity < 0.004 {
                    self.bar_opacity = 0.0;
                }
            } else {
                let wake_alpha = 1.0 - (-dt * 52.0).exp();
                self.bar_opacity = (self.bar_opacity + (1.0 - self.bar_opacity) * wake_alpha).clamp(0.0, 1.0);
                if self.bar_opacity > 0.996 {
                    self.bar_opacity = 1.0;
                }
            }
        }

        if self.preset_dissolve_rem_sec > 0.0 {
            self.preset_dissolve_rem_sec = (self.preset_dissolve_rem_sec - dt).max(0.0);
        }

        let mut clear_callout = false;
        if let Some(ref mut co) = self.callout {
            if co.engaged {
                co.fade_elapsed_sec = 0.0;
                co.opacity = 1.0;
            } else {
                co.fade_elapsed_sec += dt;
                if co.fade_elapsed_sec >= CALLOUT_FADE_DURATION_SEC {
                    clear_callout = true;
                } else {
                    let t = (co.fade_elapsed_sec / CALLOUT_FADE_DURATION_SEC).clamp(0.0, 1.0);
                    co.opacity = (1.0 - t) * (1.0 - t);
                }
            }
        }
        if clear_callout {
            self.callout = None;
        }
    }

    pub fn tick_auto_hide(&mut self, dt_sec: f32) {
        self.tick_ui(dt_sec);
    }

    pub fn notify_pointer_activity(&mut self) {
        self.pointer_idle_sec = 0.0;
    }
}

/// Complete DPI-scaled geometry for the Floating Smoked-Glass Command Dock, popovers,
/// Preset Command Palette, and Mastering DSP Drawer.
#[derive(Clone, Debug)]
pub struct StudioLayout {
    pub dpi_scale: f32,
    pub dvr_track_rect: Option<UiRect>,
    pub dvr_badge_rect: Option<UiRect>,
    pub ghost_ref_badge_rect: Option<UiRect>,
    pub top_bar_bounds: UiRect,
    pub prev_btn_rect: UiRect,
    pub preset_selector_rect: UiRect,
    pub fav_btn_rect: UiRect,
    pub next_btn_rect: UiRect,
    pub bay_focus_group_rect: Option<UiRect>,
    pub bay_focus_left_rect: Option<UiRect>,
    pub bay_focus_right_rect: Option<UiRect>,
    pub dual_bay_btn_rect: UiRect,
    pub strip_mode_btn_rect: UiRect,
    pub view_mode_btn_rect: UiRect,
    pub view_faceplate_rect: UiRect,
    pub view_bare_rect: UiRect,
    pub audio_menu_btn_rect: UiRect,
    pub audio_meter_rect: UiRect,
    pub test_menu_btn_rect: UiRect,
    pub gain_slider_rect: Option<UiRect>,
    pub pin_btn_rect: UiRect,
    pub audio_dropdown_rect: Option<UiRect>,
    pub audio_refresh_rect: Option<UiRect>,
    pub test_dropdown_rect: Option<UiRect>,
    pub tune_reset_rect: Option<UiRect>,
    pub tune_dsp_btn_rect: Option<UiRect>,
    pub tune_test_pills: [UiRect; 5],
    pub audio_io_rect: UiRect,
    pub dsp_safety_badge_rect: UiRect,
    pub eq_overlay_btn_rect: UiRect,
    pub quality_selector_rect: UiRect,
    pub reset_tripod_rect: UiRect,
    pub telemetry_readout_rect: UiRect,
    pub lufs_cell_rect: Option<UiRect>,
    pub dbtp_cell_rect: UiRect,
    pub plinth_cell_rect: Option<UiRect>,
    pub vault_btn_rect: UiRect,
    pub tune_btn_rect: UiRect,
    pub dsp_btn_rect: Option<UiRect>,
    pub visible_bar_cells: Vec<UiRect>,
    pub atlas_drawer_rect: Option<UiRect>,
    pub tuning_drawer_rect: Option<UiRect>,
    pub realm_tabs: [UiRect; 6],
}

impl StudioLayout {
    pub fn top_bar_controls(&self) -> &[UiRect] {
        &self.visible_bar_cells
    }
}

