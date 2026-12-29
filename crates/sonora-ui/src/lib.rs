pub mod glyph_atlas;
pub mod layout;
pub mod overlay_render;

pub use glyph_atlas::{is_tabular_slot_char, GlyphAtlas, GlyphInfo, ATLAS_SIZE};
pub use layout::{
    classify_preset_display_tech, compute_diegetic_callout_layout, compute_studio_layout,
    compute_watchmaker_callouts_layout, dsp_bypass_button_rect, dsp_eq_band_rect,
    dsp_ghost_graph_rect, dsp_ref_chip_rect, dsp_venue_pill_rect, dvr_scrub_norm_at,
    dvr_track_span, filter_vault_presets, filter_vault_presets_with_favorites,
    format_dbtp_tabular, format_lufs_short_tabular, plinth_short_tag, preset_wave_tag,
    tuning_param_slider_rect, vault_row_rect, vault_row_star_rect, vault_scene_slot_rect,
    vault_search_rect, vault_visible_row_count, DiegeticCalloutLayout, DiegeticCalloutState,
    StudioLayout, StudioUiState, TallyState, UiRect, VaultTechFilter, WatchmakerCalloutLayout,
    WatchmakerTierCallout, CALLOUT_FADE_DURATION_SEC, DSP_DRAWER_VENUES, DVR_TRACK_HEIGHT_PX,
    GALLERY_IDLE_HIDE_SEC, PRESET_DISSOLVE_DURATION_SEC, TALLY_PEAK_CLIP_DBTP,
};
pub use overlay_render::StudioUiOverlay;
