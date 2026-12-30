pub mod dock;
pub mod dock_layout;
pub mod glyph_atlas;
pub mod layout;
mod overlay_dock;
mod overlay_popovers;
pub mod overlay_render;
mod overlay_shader;
pub mod popovers;
pub mod preset_browser;
pub mod primitives;

pub use glyph_atlas::{
    is_tabular_fixed_punct, is_tabular_slot_char, GlyphAtlas, GlyphInfo, TierAtlas, UiFontFaces,
    UiFontRole, ATLAS_SIZE,
};
pub use layout::{
    audio_dropdown_row_rect, audio_dropdown_visible_rows, audio_popover_entries,
    classify_preset_display_tech, compute_diegetic_callout_layout, compute_studio_layout,
    compute_watchmaker_callouts_layout, db_to_gain_norm, dock_faceplate_offset_px,
    dsp_bypass_button_rect, dsp_eq_band_rect, dsp_ghost_graph_rect, dsp_ref_chip_rect,
    dsp_venue_pill_rect, dvr_scrub_norm_at, dvr_track_span, filter_vault_presets,
    filter_vault_presets_with_favorites, format_dbtp_tabular, format_lufs_short_tabular,
    gain_norm_at, gain_norm_to_db, hit_test_studio_ui, is_loopback_audio_source, plinth_short_tag,
    preset_wave_tag, test_dropdown_row_rect, tuning_param_slider_rect,
    tuning_param_slider_rect_dpi, vault_row_rect,
    vault_row_rect_dpi, vault_row_star_rect, vault_scene_slot_rect, vault_search_rect,
    vault_visible_row_count, AudioMenuEntry, DiegeticCalloutLayout, DiegeticCalloutState,
    StudioLayout, StudioUiHitTarget, StudioUiState, TallyState, UiRect, VaultTechFilter,
    WatchmakerCalloutLayout, WatchmakerTierCallout, AUDIO_MENU_MAX_ROWS, AUDIO_MENU_ROW_H,
    CALLOUT_FADE_DURATION_SEC, DSP_DRAWER_VENUES, DVR_TRACK_HEIGHT_PX, GALLERY_IDLE_HIDE_SEC,
    PRESET_DISSOLVE_DURATION_SEC, TALLY_PEAK_CLIP_DBTP, TOP_BAR_HEIGHT_PX,
};
pub use overlay_render::StudioUiOverlay;
