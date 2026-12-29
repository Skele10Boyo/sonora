use std::collections::BTreeSet;

use sonora_core::{
    fin0, sanitize_signed_zero_eps, DvrTimelineView, EqOverlayMode, GhostReferenceMode,
    GhostTonalComparison, HardwareDisplayKind, PresentationMode, PresetMetadata, SoundfieldVenue,
    StudioPlinthProfile, StudioSceneSlot, TestSignalMode, VisualRealm, STUDIO_SCENE_SLOT_COUNT,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::QualityProfile;

pub const TALLY_PEAK_CLIP_DBTP: f32 = -0.3;
pub const GALLERY_IDLE_HIDE_SEC: f32 = 2.2;
pub const CALLOUT_FADE_DURATION_SEC: f32 = 0.550;
pub const PRESET_DISSOLVE_DURATION_SEC: f32 = 0.120;
pub const DVR_TRACK_HEIGHT_PX: f32 = 12.0;
pub const TOP_BAR_HEIGHT_PX: f32 = 44.0;
pub const AUDIO_MENU_ROW_H: f32 = 28.0;
pub const AUDIO_MENU_MAX_ROWS: usize = 10;

/// Single semantic tally jewel state enforcing the Precision Noir `94 / 5 / 1` chromatic law.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TallyState {
    SourceDirectEmerald,
    DspOrClipVermilion,
}

impl TallyState {
    pub fn evaluate(dsp_bypass: bool, true_peak_dbfs: f32) -> Self {
        let peak = fin0(true_peak_dbfs);
        if dsp_bypass && peak < TALLY_PEAK_CLIP_DBTP {
            Self::SourceDirectEmerald
        } else {
            Self::DspOrClipVermilion
        }
    }

    /// Exact sRGB hex bytes (`#22e58a` Sony ES Emerald or `#ff5738` Warm Vermilion).
    pub const fn srgb_hex(self) -> [u8; 3] {
        match self {
            Self::SourceDirectEmerald => [0x22, 0xe5, 0x8a],
            Self::DspOrClipVermilion => [0xff, 0x57, 0x38],
        }
    }

    pub fn label(dsp_bypass: bool, true_peak_dbfs: f32) -> &'static str {
        let peak = fin0(true_peak_dbfs);
        if peak >= TALLY_PEAK_CLIP_DBTP {
            "PEAK CLIP"
        } else if dsp_bypass {
            "SOURCE DIRECT"
        } else {
            "DSP ACTIVE"
        }
    }
}

pub const fn plinth_short_tag(profile: StudioPlinthProfile) -> &'static str {
    match profile {
        StudioPlinthProfile::ObsidianSlate => "SLATE",
        StudioPlinthProfile::KissatenWalnut => "WALNUT",
        StudioPlinthProfile::CleanroomTitanium => "TITANIUM",
        StudioPlinthProfile::OledMidnightVoid => "VOID",
    }
}

/// Formats `LUFS-S` into an invariant 6-character tabular slot (`"-120.0"` .. `" +36.0"`),
/// sanitized with `sanitize_signed_zero_eps` so `-0.0` never occurs.
pub fn format_lufs_short_tabular(lufs: f32) -> String {
    format_db_slot_6(lufs)
}

/// Formats `dBTP` True Peak into an invariant 6-character tabular slot (`"-120.0"` .. `" +36.0"`),
/// sanitized with `sanitize_signed_zero_eps` so `-0.0` never occurs.
pub fn format_dbtp_tabular(dbtp: f32) -> String {
    format_db_slot_6(dbtp)
}

fn format_db_slot_6(raw: f32) -> String {
    let clamped = fin0(raw).clamp(-120.0, 36.0);
    let clean = sanitize_signed_zero_eps(clamped, 0.05);
    if clean == 0.0 {
        "  +0.0".to_string()
    } else if clean > 0.0 {
        format!("{clean:+6.1}")
    } else {
        format!("{clean:6.1}")
    }
}

/// Display technology category filter pills inside the `Ctrl+K` Preset Vault.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum VaultTechFilter {
    #[default]
    All,
    Favorites,
    Vfd,
    Oel,
    Led,
    Crt,
    Thermal,
    Hdr,
}

impl VaultTechFilter {
    pub const ALL: [Self; 8] = [
        Self::All,
        Self::Favorites,
        Self::Vfd,
        Self::Oel,
        Self::Led,
        Self::Crt,
        Self::Thermal,
        Self::Hdr,
    ];

    pub const fn label(self) -> &'static str {
        match self {
            Self::All => "ALL",
            Self::Favorites => "FAV *",
            Self::Vfd => "VFD",
            Self::Oel => "OEL",
            Self::Led => "LED",
            Self::Crt => "CRT",
            Self::Thermal => "THERMAL",
            Self::Hdr => "HDR",
        }
    }

    pub const fn cycle_next(self) -> Self {
        match self {
            Self::All => Self::Favorites,
            Self::Favorites => Self::Vfd,
            Self::Vfd => Self::Oel,
            Self::Oel => Self::Led,
            Self::Led => Self::Crt,
            Self::Crt => Self::Thermal,
            Self::Thermal => Self::Hdr,
            Self::Hdr => Self::All,
        }
    }
}

pub fn classify_preset_display_tech(preset: &PresetMetadata) -> VaultTechFilter {
    match preset.display_kind {
        HardwareDisplayKind::SonyUp897Thermal => VaultTechFilter::Thermal,
        HardwareDisplayKind::CrtPhosphorScope
        | HardwareDisplayKind::ScopePhosphorP31
        | HardwareDisplayKind::ScopePolarStereo
        | HardwareDisplayKind::ScopeStereoCascade
        | HardwareDisplayKind::DpxTektronixRsa5126B
        | HardwareDisplayKind::MasteringMsVectorscope
        | HardwareDisplayKind::RtaBlueprint => VaultTechFilter::Crt,
        HardwareDisplayKind::OelDotMatrix
        | HardwareDisplayKind::OelCarPioneerDehP8600
        | HardwareDisplayKind::OelCarPioneerP99Rs
        | HardwareDisplayKind::OelCarAlpineCda9887
        | HardwareDisplayKind::OelCarPioneerDehP9400Mp
        | HardwareDisplayKind::OledCarSonyXav9500Es
        | HardwareDisplayKind::SonyRollyKinetic
        | HardwareDisplayKind::TechnicsSh8066Touch => VaultTechFilter::Oel,
        HardwareDisplayKind::LedCarAudioControlEqs
        | HardwareDisplayKind::RgbPioneerClubDeck
        | HardwareDisplayKind::KlarkDn60Rt60
        | HardwareDisplayKind::SansuiSe9Servo
        | HardwareDisplayKind::RtaDieterBraun31
        | HardwareDisplayKind::MasteringMultibandCorrelometer
        | HardwareDisplayKind::KineticFlipdotRta => VaultTechFilter::Led,
        HardwareDisplayKind::VfdCyanCoral
        | HardwareDisplayKind::VfdStrD2020
        | HardwareDisplayKind::VfdTaE1000Esd
        | HardwareDisplayKind::VfdTaE2000Esd
        | HardwareDisplayKind::VfdStrD1011S
        | HardwareDisplayKind::VfdStrAv850
        | HardwareDisplayKind::VfdSeq333Es
        | HardwareDisplayKind::VfdSeq711
        | HardwareDisplayKind::VfdSeq411
        | HardwareDisplayKind::VfdMhc99Es
        | HardwareDisplayKind::VfdTechnicsGe90
        | HardwareDisplayKind::VfdCarSonyXe744
        | HardwareDisplayKind::VfdCarSonyXe90Mk2
        | HardwareDisplayKind::VfdCarAlpine3331
        | HardwareDisplayKind::VfdCarPioneerCarrozzeria
        | HardwareDisplayKind::VfdCarSonyBlackPanel
        | HardwareDisplayKind::VfdCarSonyXrC900
        | HardwareDisplayKind::VfdCarAlpine7909Stack
        | HardwareDisplayKind::VfdCarSonyCdxM8800
        | HardwareDisplayKind::VfdCarSonyXe8Mk2
        | HardwareDisplayKind::VfdCarSonyXplodM630
        | HardwareDisplayKind::VfdCarAlpineCda7930
        | HardwareDisplayKind::PictCarJvcKameleon
        | HardwareDisplayKind::FlCarKenwoodKdcX969
        | HardwareDisplayKind::VfdCarEclipseCd8455
        | HardwareDisplayKind::VfdCarJdmTower
        | HardwareDisplayKind::VfdWanganCockpit2Din
        | HardwareDisplayKind::RtaClassicHifiVfd24
        | HardwareDisplayKind::RtaTungsten48Tube
        | HardwareDisplayKind::OpticsFiberMagiceye => VaultTechFilter::Vfd,
        HardwareDisplayKind::FluidMatrixRta
        | HardwareDisplayKind::PhysUltrasonicLevitator
        | HardwareDisplayKind::VoxelPulseVoid
        | HardwareDisplayKind::VoxelNoirShadowbox
        | HardwareDisplayKind::VoxelHorizonMirror
        | HardwareDisplayKind::VoxelCrystalStrata
        | HardwareDisplayKind::CausticGraniteRiver
        | HardwareDisplayKind::CausticBorosilicateOrgan
        | HardwareDisplayKind::NatureBasaltMagma
        | HardwareDisplayKind::NatureOnyxVein
        | HardwareDisplayKind::NatureBiolumBark => VaultTechFilter::Hdr,
        HardwareDisplayKind::PcbEnigBusRta | HardwareDisplayKind::PcbKaptonFlexAsic => {
            VaultTechFilter::Led
        }
        _ => VaultTechFilter::Hdr,
    }
}

pub fn preset_wave_tag(index: usize) -> &'static str {
    let Some(p) = PRESET_CATALOG.get(index) else {
        return "W00";
    };
    let dk = p.display_kind;
    if dk.is_sony_wave01() {
        "W01"
    } else if dk.is_wave02_vfd() {
        "W02"
    } else if dk.is_wave03_car_vfd() {
        "W03"
    } else if dk.is_wave04_car_oel() {
        "W04"
    } else if dk.is_wave05_car_vfd() {
        "W05"
    } else if dk.is_wave06_car_vfd() {
        "W06"
    } else if dk.is_wave07_car_vfd() {
        "W07"
    } else if dk.is_wave08_car_display() {
        "W08"
    } else if dk.is_wave09_mastering_display() {
        "W09"
    } else if dk.is_wave10_mastering_display() {
        "W10"
    } else if dk.is_wave11_rta_sculpture() {
        "W11"
    } else if dk.is_wave12_rta_sculpture() {
        "W12"
    } else if dk.is_wave13_stereo_scope() {
        "W13"
    } else if dk.is_wave14_stereo_cqt_scope() {
        "W14"
    } else if dk.is_wave15_ndsp_console() {
        "W15"
    } else if dk.is_wave16_flagship_console() {
        "W16"
    } else if dk.is_wave20_physical_optics() {
        "W20"
    } else if dk.is_wave21_voxel_pcb() {
        "W21"
    } else if dk.is_wave22_caustic_nature() {
        "W22"
    } else {
        "REF"
    }
}

fn fuzzy_subseq_score(haystack: &str, needle: &str) -> Option<i32> {
    if needle.is_empty() {
        return Some(100);
    }
    if let Some(pos) = haystack.find(needle) {
        return Some(200 - (pos as i32).min(120));
    }
    let mut hi = haystack.chars();
    let mut score = 80_i32;
    let mut last_gap = 0_i32;
    for nc in needle.chars() {
        let mut found = false;
        let mut gap = 0_i32;
        while let Some(hc) = hi.next() {
            if hc == nc {
                found = true;
                break;
            }
            gap += 1;
        }
        if !found {
            return None;
        }
        last_gap += gap;
    }
    score -= last_gap.min(70);
    Some(score.max(1))
}

/// Instantaneous case-insensitive fuzzy search across all catalog presets by ID, title,
/// subtitle, realm, wave tag, display tech, or favorite membership.
pub fn filter_vault_presets(query: &str, filter: VaultTechFilter) -> Vec<usize> {
    let empty = BTreeSet::new();
    filter_vault_presets_with_favorites(query, filter, &empty)
}

/// Favorites-aware variant of `filter_vault_presets`.
pub fn filter_vault_presets_with_favorites(
    query: &str,
    filter: VaultTechFilter,
    favorites: &BTreeSet<String>,
) -> Vec<usize> {
    let q = query.trim().to_ascii_lowercase();
    let tokens: Vec<&str> = q.split_whitespace().collect();
    let mut scored: Vec<(i32, usize)> = Vec::with_capacity(PRESET_CATALOG.len());

    for (idx, preset) in PRESET_CATALOG.iter().enumerate() {
        let tech = classify_preset_display_tech(preset);
        match filter {
            VaultTechFilter::All => {}
            VaultTechFilter::Favorites => {
                if !favorites.contains(preset.id) {
                    continue;
                }
            }
            _ => {
                if tech != filter {
                    continue;
                }
            }
        }
        if tokens.is_empty() {
            scored.push((1000 - idx as i32, idx));
            continue;
        }
        let wave = preset_wave_tag(idx);
        let hay = format!(
            "{} {} {} {} {} {} {}",
            preset.id,
            preset.title,
            preset.subtitle,
            preset.realm.display_name(),
            preset.realm.short_code(),
            wave,
            tech.label()
        )
        .to_ascii_lowercase();

        let mut total = 0_i32;
        let mut ok = true;
        for tok in &tokens {
            if let Some(sc) = fuzzy_subseq_score(&hay, tok) {
                total += sc;
            } else {
                ok = false;
                break;
            }
        }
        if ok {
            if preset.id.to_ascii_lowercase().starts_with(&q) {
                total += 150;
            }
            scored.push((total, idx));
        }
    }

    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    scored.into_iter().map(|(_, idx)| idx).collect()
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct UiRect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

impl UiRect {
    pub const fn new(x: f32, y: f32, w: f32, h: f32) -> Self {
        Self { x, y, w, h }
    }

    pub fn right(self) -> f32 {
        self.x + self.w
    }

    pub fn bottom(self) -> f32 {
        self.y + self.h
    }

    pub fn contains(self, px: f32, py: f32) -> bool {
        px >= self.x && px <= self.right() && py >= self.y && py <= self.bottom()
    }

    pub fn intersects(self, other: UiRect) -> bool {
        if self.w <= 0.0 || self.h <= 0.0 || other.w <= 0.0 || other.h <= 0.0 {
            return false;
        }
        self.x < other.right() - 0.01
            && self.right() > other.x + 0.01
            && self.y < other.bottom() - 0.01
            && self.bottom() > other.y + 0.01
    }
}

/// Live 3D-anchored diegetic control callout state (`12 mm` elbow leader + Swiss micro-tag).
#[derive(Clone, Debug)]
pub struct DiegeticCalloutState {
    pub control_name: String,
    pub label: String,
    pub value_text: String,
    pub normalized_value: f32,
    pub is_rotary: bool,
    pub is_bipolar: bool,
    pub anchor_px: (f32, f32),
    pub knob_radius_px: f32,
    pub step_12mm_px: f32,
    pub engaged: bool,
    pub fade_elapsed_sec: f32,
    pub opacity: f32,
}

impl DiegeticCalloutState {
    pub fn engaged_now(
        control_name: String,
        label: String,
        value_text: String,
        normalized_value: f32,
        is_rotary: bool,
        is_bipolar: bool,
        anchor_px: (f32, f32),
        knob_radius_px: f32,
        step_12mm_px: f32,
    ) -> Self {
        Self {
            control_name,
            label,
            value_text,
            normalized_value: fin0(normalized_value).clamp(0.0, 1.0),
            is_rotary,
            is_bipolar,
            anchor_px,
            knob_radius_px: knob_radius_px.clamp(8.0, 88.0),
            step_12mm_px: step_12mm_px.clamp(14.0, 46.0),
            engaged: true,
            fade_elapsed_sec: 0.0,
            opacity: 1.0,
        }
    }
}

/// Viewport-clamped geometry for a `12 mm` diegetic 3D control callout.
#[derive(Clone, Copy, Debug)]
pub struct DiegeticCalloutLayout {
    pub tag_rect: UiRect,
    pub anchor_start_px: (f32, f32),
    pub elbow_px: (f32, f32),
    pub tag_attach_px: (f32, f32),
    pub knob_center_px: (f32, f32),
    pub arc_radius_px: f32,
}

/// Computes a viewport-clamped `12 mm` elbow leader and micro-callout rect that dynamically
/// flips left/right/up/down and never collides with the Swiss Telemetry Strip or open drawers.
pub fn compute_diegetic_callout_layout(
    width: u32,
    height: u32,
    studio_layout: &StudioLayout,
    bar_opacity: f32,
    callout: &DiegeticCalloutState,
) -> DiegeticCalloutLayout {
    let w = width.max(320) as f32;
    let h = height.max(320) as f32;
    let margin = 12.0_f32;
    let safe_top = if bar_opacity > 0.01 {
        studio_layout.top_bar_bounds.bottom() + 8.0
    } else {
        margin
    };
    let safe_bottom = studio_layout
        .tuning_drawer_rect
        .map(|tr| tr.y - 10.0)
        .unwrap_or(h - margin)
        .max(safe_top + 40.0);

    let full_text_len = callout.label.chars().count() + 3 + callout.value_text.chars().count();
    let tag_w = (full_text_len as f32 * 7.6 + 26.0).clamp(112.0, (w - margin * 2.0).min(280.0));
    let tag_h = 26.0_f32;

    let ax = fin0(callout.anchor_px.0).clamp(margin, w - margin);
    let ay = fin0(callout.anchor_px.1).clamp(safe_top + 2.0, safe_bottom - 2.0);
    let arc_r = (callout.knob_radius_px + 6.0).clamp(14.0, 94.0);
    let step = callout.step_12mm_px.clamp(16.0, 42.0);

    // Prefer upper-right leader; flip horizontally/vertically if near edges or telemetry strip
    let horiz_need = step * 0.85 + 14.0 + tag_w;
    let go_right = ax + horiz_need <= w - margin
        || (ax - horiz_need < margin && ax <= w * 0.5);
    let dx_dir = if go_right { 1.0_f32 } else { -1.0_f32 };

    let vert_need = step * 0.72 + tag_h * 0.5;
    let go_up = ay - vert_need >= safe_top;
    let dy_dir = if go_up { -1.0_f32 } else { 1.0_f32 };

    let start_offset = if callout.is_rotary {
        arc_r + 1.5
    } else {
        6.0
    };
    let anchor_start = (
        (ax + dx_dir * start_offset * 0.72).clamp(margin, w - margin),
        (ay + dy_dir * start_offset * 0.69).clamp(safe_top, safe_bottom),
    );
    let elbow_x = (anchor_start.0 + dx_dir * step * 0.72).clamp(margin + 6.0, w - margin - 6.0);
    let elbow_y = (anchor_start.1 + dy_dir * step * 0.68)
        .clamp(safe_top + tag_h * 0.5, safe_bottom - tag_h * 0.5);

    let shelf_len = 14.0_f32;
    let raw_tag_x = if go_right {
        elbow_x + shelf_len
    } else {
        elbow_x - shelf_len - tag_w
    };
    let tag_x = raw_tag_x.clamp(margin, (w - margin - tag_w).max(margin));
    let tag_y = (elbow_y - tag_h * 0.5).clamp(safe_top, (safe_bottom - tag_h).max(safe_top));
    let tag_rect = UiRect::new(tag_x, tag_y, tag_w, tag_h);

    let attach_x = if go_right {
        tag_rect.x
    } else {
        tag_rect.right()
    };
    let attach_y = tag_rect.y + tag_rect.h * 0.5;

    DiegeticCalloutLayout {
        tag_rect,
        anchor_start_px: anchor_start,
        elbow_px: (elbow_x, attach_y),
        tag_attach_px: (attach_x, attach_y),
        knob_center_px: (ax, ay),
        arc_radius_px: arc_r,
    }
}

/// Projected 3D anchor and copy for one Watchmaker Exploded CAD Tier leader.
#[derive(Clone, Debug, PartialEq)]
pub struct WatchmakerTierCallout {
    pub tier_label: String,
    pub detail_text: String,
    pub anchor_px: (f32, f32),
}

/// Viewport-clamped, de-collided layout for one Watchmaker Tier elbow leader.
#[derive(Clone, Copy, Debug)]
pub struct WatchmakerCalloutLayout {
    pub tag_rect: UiRect,
    pub anchor_start_px: (f32, f32),
    pub elbow_px: (f32, f32),
    pub tag_attach_px: (f32, f32),
}

/// Interactive mouse hit target reported by `hit_test_studio_ui`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StudioUiHitTarget {
    PrevPreset,
    PresetPicker,
    FavoriteToggle,
    NextPreset,
    ViewModeToggle,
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

/// Complete Studio UI overlay state.
#[derive(Clone, Debug)]
pub struct StudioUiState {
    pub preset_id: String,
    pub preset_index: usize,
    pub preset_title: String,
    pub preset_realm: VisualRealm,
    pub presentation_mode: PresentationMode,
    pub has_physical_faceplate: bool,
    pub top_bar_pinned: bool,
    pub audio_device_label: String,
    pub audio_sources: Vec<String>,
    pub audio_active_source_idx: usize,
    pub audio_live_dbfs: f32,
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
            preset_id: "hw-str-d2020".into(),
            preset_index: 0,
            preset_title: "F3 Diagnostic ES Showcase".into(),
            preset_realm: VisualRealm::SonyEsHeritage,
            presentation_mode: PresentationMode::BareSpectrum,
            has_physical_faceplate: true,
            top_bar_pinned: true,
            audio_device_label: "System Audio (Default Output)".into(),
            audio_sources: vec!["System Audio (Default Output)".into()],
            audio_active_source_idx: 0,
            audio_live_dbfs: -120.0,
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

    /// Advances the `2.2s` gallery-stage auto-hide fade (`< 90 ms` wake when unpinned),
    /// `120 ms` optical cross-dissolve, status flash timer, and `550 ms` callout release fade.
    pub fn tick_ui(&mut self, dt_sec: f32) {
        let dt = fin0(dt_sec).clamp(0.0, 0.25);

        if let Some((_, ref mut rem)) = self.status_flash {
            *rem -= dt;
            if *rem <= 0.0 {
                self.status_flash = None;
            }
        }

        if self.top_bar_pinned
            || self.has_open_drawer()
            || self.control_hovered_or_dragged
            || !self.dvr.is_live
            || self.dvr.hover_datum_zone
            || self.status_flash.is_some()
        {
            self.pointer_idle_sec = 0.0;
            if self.status_flash.is_some() || self.top_bar_pinned {
                self.bar_opacity = 1.0;
            } else {
                let wake_alpha = 1.0 - (-dt * 52.0).exp();
                self.bar_opacity = (self.bar_opacity + (1.0 - self.bar_opacity) * wake_alpha).clamp(0.0, 1.0);
            }
        } else {
            self.pointer_idle_sec += dt;
            if self.pointer_idle_sec >= GALLERY_IDLE_HIDE_SEC {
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

/// Non-overlapping computed geometry for the optional `12 px` DVR Timeline Rule, mouse-first
/// `44 px` Top Studio Control Bar, dropdown menus, `Ctrl+K` Preset Vault, and bottom decks.
#[derive(Clone, Debug)]
pub struct StudioLayout {
    pub dvr_track_rect: Option<UiRect>,
    pub dvr_badge_rect: Option<UiRect>,
    pub ghost_ref_badge_rect: Option<UiRect>,
    pub top_bar_bounds: UiRect,
    pub prev_btn_rect: UiRect,
    pub preset_selector_rect: UiRect,
    pub fav_btn_rect: UiRect,
    pub next_btn_rect: UiRect,
    pub view_mode_btn_rect: UiRect,
    pub audio_menu_btn_rect: UiRect,
    pub test_menu_btn_rect: UiRect,
    pub gain_slider_rect: Option<UiRect>,
    pub pin_btn_rect: UiRect,
    pub audio_dropdown_rect: Option<UiRect>,
    pub audio_refresh_rect: Option<UiRect>,
    pub test_dropdown_rect: Option<UiRect>,
    pub tune_reset_rect: Option<UiRect>,
    pub tune_dsp_btn_rect: Option<UiRect>,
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
    pub realm_tabs: [UiRect; 8],
}

impl StudioLayout {
    pub fn top_bar_controls(&self) -> &[UiRect] {
        &self.visible_bar_cells
    }
}

/// Responsive layout solver guaranteeing strictly `0` overlapping controls from
/// `390x844` mobile portrait up to `5120x1440` 32:9 super-ultrawide.
pub fn compute_studio_layout(width: u32, height: u32, state: &StudioUiState) -> StudioLayout {
    let w = width.max(320) as f32;
    let h = height.max(320) as f32;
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
        view_mode_btn_rect,
        audio_menu_btn_rect,
        test_menu_btn_rect,
        gain_slider_rect,
        tune_btn_rect,
        dsp_btn_rect,
        pin_btn_rect,
        dvr_badge_rect,
        ghost_ref_badge_rect,
        visible_bar_cells,
    ) = if w < 960.0 {
        let pad = 6.0_f32;
        let gap = 4.0_f32;
        let row_h = 25.0_f32;
        let inner_w = (w - pad * 2.0).max(240.0);

        let y0 = strip_y_base + 5.0;
        let y1 = y0 + row_h + gap;

        let w_prev = 26.0_f32;
        let w_fav = 26.0_f32;
        let w_next = 26.0_f32;
        let w_pin = 44.0_f32;
        let w_preset = (inner_w - w_prev - w_fav - w_next - w_pin - gap * 4.0).max(80.0);
        let mut x = pad;
        let r_prev = UiRect::new(x, y0, w_prev, row_h);
        x = r_prev.right() + gap;
        let r_preset = UiRect::new(x, y0, w_preset, row_h);
        x = r_preset.right() + gap;
        let r_fav = UiRect::new(x, y0, w_fav, row_h);
        x = r_fav.right() + gap;
        let r_next = UiRect::new(x, y0, w_next, row_h);
        x = r_next.right() + gap;
        let r_pin = UiRect::new(x, y0, w_pin, row_h);

        let r1_avail = (inner_w - gap * 3.0).max(160.0);
        let w_view = (r1_avail * 0.24).floor().max(48.0);
        let w_audio = (r1_avail * 0.34).floor().max(64.0);
        let w_test = (r1_avail * 0.22).floor().max(44.0);
        let w_tune = (r1_avail - w_view - w_audio - w_test).max(40.0);
        let mut x1 = pad;
        let r_view = UiRect::new(x1, y1, w_view, row_h);
        x1 = r_view.right() + gap;
        let r_audio = UiRect::new(x1, y1, w_audio, row_h);
        x1 = r_audio.right() + gap;
        let r_test = UiRect::new(x1, y1, w_test, row_h);
        x1 = r_test.right() + gap;
        let r_tune = UiRect::new(x1, y1, w_tune, row_h);

        let mut cells = vec![
            r_prev, r_preset, r_fav, r_next, r_pin, r_view, r_audio, r_test, r_tune,
        ];
        let mut r_dvr_b = None;
        let mut r_ref_b = None;
        let bar_h = if show_dvr_badge || show_ref_badge {
            let y2 = y1 + row_h + gap;
            if show_dvr_badge && show_ref_badge {
                let d_w = ((inner_w - gap) * 0.56).max(96.0);
                let ref_w = (inner_w - gap - d_w).max(64.0);
                let rd = UiRect::new(pad, y2, d_w, row_h);
                let rr = UiRect::new(rd.right() + gap, y2, ref_w, row_h);
                cells.push(rd);
                cells.push(rr);
                r_dvr_b = Some(rd);
                r_ref_b = Some(rr);
            } else if show_dvr_badge {
                let rd = UiRect::new(pad, y2, inner_w.min(180.0), row_h);
                cells.push(rd);
                r_dvr_b = Some(rd);
            } else {
                let rr = UiRect::new(pad, y2, inner_w.min(156.0), row_h);
                cells.push(rr);
                r_ref_b = Some(rr);
            }
            (y2 + row_h + 5.0) - strip_y_base
        } else {
            64.0_f32
        };

        (
            UiRect::new(0.0, strip_y_base, w, bar_h),
            r_prev,
            r_preset,
            r_fav,
            r_next,
            r_view,
            r_audio,
            r_test,
            None,
            r_tune,
            None,
            r_pin,
            r_dvr_b,
            r_ref_b,
            cells,
        )
    } else {
        // Mouse-first 44 px Top Studio Control Bar
        let bar_h = TOP_BAR_HEIGHT_PX;
        let row_h = 30.0_f32;
        let y = strip_y_base + (bar_h - row_h) * 0.5;
        let pad_x = 12.0_f32;
        let gap = 6.0_f32;
        let grid_w = (w - pad_x * 2.0).min(2320.0);
        let start_x = ((w - grid_w) * 0.5).max(pad_x);

        let w_prev = 28.0_f32;
        let w_fav = 28.0_f32;
        let w_next = 28.0_f32;
        let w_view = 116.0_f32;
        let w_test = 108.0_f32;
        let w_tune = 70.0_f32;
        let w_pin = 52.0_f32;
        let w_dvr = if show_dvr_badge { 88.0_f32 } else { 0.0 };
        let w_ref = if show_ref_badge { 68.0_f32 } else { 0.0 };

        let mut show_gain = w >= 1140.0;
        let mut show_dsp = w >= 1260.0;
        let calc_rem = |s_gain: bool, s_dsp: bool| -> (usize, f32) {
            let slots = 9
                + usize::from(s_gain)
                + usize::from(s_dsp)
                + usize::from(show_dvr_badge)
                + usize::from(show_ref_badge);
            let fixed = w_prev
                + w_fav
                + w_next
                + w_view
                + w_test
                + if s_gain { 126.0 } else { 0.0 }
                + w_tune
                + if s_dsp { 56.0 } else { 0.0 }
                + w_pin
                + w_dvr
                + w_ref;
            let gaps = gap * (slots.saturating_sub(1) as f32);
            (slots, grid_w - fixed - gaps)
        };
        if calc_rem(show_gain, show_dsp).1 < 350.0 {
            show_dsp = false;
        }
        if calc_rem(show_gain, show_dsp).1 < 310.0 {
            show_gain = false;
        }
        let (slot_count, rem) = calc_rem(show_gain, show_dsp);
        let rem_safe = rem.max(240.0);
        let w_audio = (rem_safe * 0.45).clamp(160.0, 316.0);
        let w_preset = (rem_safe - w_audio).max(110.0);
        let w_gain = if show_gain { 126.0_f32 } else { 0.0 };
        let w_dsp = if show_dsp { 56.0_f32 } else { 0.0 };

        let mut x = start_x;
        let mut cells = Vec::with_capacity(slot_count);

        let r_prev = UiRect::new(x, y, w_prev, row_h);
        cells.push(r_prev);
        x = r_prev.right() + gap;

        let r_preset = UiRect::new(x, y, w_preset, row_h);
        cells.push(r_preset);
        x = r_preset.right() + gap;

        let r_fav = UiRect::new(x, y, w_fav, row_h);
        cells.push(r_fav);
        x = r_fav.right() + gap;

        let r_next = UiRect::new(x, y, w_next, row_h);
        cells.push(r_next);
        x = r_next.right() + gap;

        let r_dvr_b = show_dvr_badge.then(|| {
            let r = UiRect::new(x, y, w_dvr, row_h);
            cells.push(r);
            x = r.right() + gap;
            r
        });

        let r_ref_b = show_ref_badge.then(|| {
            let r = UiRect::new(x, y, w_ref, row_h);
            cells.push(r);
            x = r.right() + gap;
            r
        });

        let r_view = UiRect::new(x, y, w_view, row_h);
        cells.push(r_view);
        x = r_view.right() + gap;

        let r_audio = UiRect::new(x, y, w_audio, row_h);
        cells.push(r_audio);
        x = r_audio.right() + gap;

        let r_test = UiRect::new(x, y, w_test, row_h);
        cells.push(r_test);
        x = r_test.right() + gap;

        let r_gain = show_gain.then(|| {
            let r = UiRect::new(x, y, w_gain, row_h);
            cells.push(r);
            x = r.right() + gap;
            r
        });

        let r_tune = UiRect::new(x, y, w_tune, row_h);
        cells.push(r_tune);
        x = r_tune.right() + gap;

        let r_dsp = show_dsp.then(|| {
            let r = UiRect::new(x, y, w_dsp, row_h);
            cells.push(r);
            x = r.right() + gap;
            r
        });

        let r_pin = UiRect::new(x, y, w_pin, row_h);
        cells.push(r_pin);

        (
            UiRect::new(0.0, strip_y_base, w, bar_h),
            r_prev,
            r_preset,
            r_fav,
            r_next,
            r_view,
            r_audio,
            r_test,
            r_gain,
            r_tune,
            r_dsp,
            r_pin,
            r_dvr_b,
            r_ref_b,
            cells,
        )
    };

    // Anchored Audio Source Dropdown
    let (audio_dropdown_rect, audio_refresh_rect) = if state.audio_menu_open {
        let vis_rows = audio_dropdown_visible_rows(state.audio_sources.len());
        let dw = 360.0_f32.min((w - 16.0).max(200.0));
        let dh = 28.0 + vis_rows as f32 * AUDIO_MENU_ROW_H + 9.0 + 28.0 + 8.0;
        let dx = audio_menu_btn_rect.x.clamp(8.0, (w - 8.0 - dw).max(8.0));
        let dy = top_bar_bounds.bottom() + 4.0;
        let dr = UiRect::new(dx, dy, dw, dh.min((h - dy - 8.0).max(80.0)));
        let refresh_r = UiRect::new(dr.x + 8.0, dr.bottom() - 36.0, (dr.w - 16.0).max(40.0), 28.0);
        (Some(dr), Some(refresh_r))
    } else {
        (None, None)
    };

    // Anchored Test Signal Dropdown
    let test_dropdown_rect = if state.test_menu_open {
        let dw = 236.0_f32.min((w - 16.0).max(180.0));
        let dh = 28.0 + TestSignalMode::ALL.len() as f32 * AUDIO_MENU_ROW_H + 8.0;
        let dx = test_menu_btn_rect.x.clamp(8.0, (w - 8.0 - dw).max(8.0));
        let dy = top_bar_bounds.bottom() + 4.0;
        Some(UiRect::new(dx, dy, dw, dh.min((h - dy - 8.0).max(80.0))))
    } else {
        None
    };

    // Bottom-third frosted-glass deck (`Tune` Parameter Strip or `DSP` Mastering Drawer)
    let tuning_drawer_rect = if state.tuning_open || state.dsp_drawer_open {
        let (deck_w, deck_h) = if state.dsp_drawer_open {
            ((w - 24.0).min(1040.0), (h * 0.27).clamp(184.0, 236.0))
        } else {
            ((w - 24.0).min(960.0), (h * 0.24).clamp(152.0, 204.0))
        };
        let deck_x = (w - deck_w) * 0.5;
        let deck_y = (h - 14.0 - deck_h).max(top_bar_bounds.bottom() + 14.0);
        Some(UiRect::new(deck_x, deck_y, deck_w, deck_h))
    } else {
        None
    };

    let (tune_reset_rect, tune_dsp_btn_rect) = if state.tuning_open && !state.dsp_drawer_open {
        if let Some(tr) = tuning_drawer_rect {
            let rr = UiRect::new(tr.right() - 20.0 - 66.0, tr.y + 9.0, 66.0, 22.0);
            let dr = UiRect::new(rr.x - 8.0 - 78.0, tr.y + 9.0, 78.0, 22.0);
            (Some(rr), Some(dr))
        } else {
            (None, None)
        }
    } else {
        (None, None)
    };

    // Centered `Ctrl+K` Preset Vault smoked-glass drawer (strictly non-overlapping with bar & bottom deck)
    let atlas_drawer_rect = if state.is_vault_open() {
        let vault_w = (w - 24.0).min(880.0);
        let vault_x = (w - vault_w) * 0.5;
        let vault_y = top_bar_bounds.bottom() + 14.0;
        let bottom_limit = tuning_drawer_rect
            .map(|tr| tr.y - 12.0)
            .unwrap_or(h - 24.0);
        let vault_h = (bottom_limit - vault_y).clamp(120.0, 548.0);
        Some(UiRect::new(vault_x, vault_y, vault_w, vault_h))
    } else {
        None
    };

    let realm_tabs = if let Some(vr) = atlas_drawer_rect {
        let pad_x = 20.0_f32;
        let tab_gap = 4.0_f32;
        let tab_w = ((vr.w - pad_x * 2.0 - tab_gap * 7.0) / 8.0).max(20.0);
        let tab_y = vr.y + 84.0;
        std::array::from_fn(|i| {
            UiRect::new(vr.x + pad_x + i as f32 * (tab_w + tab_gap), tab_y, tab_w, 24.0)
        })
    } else {
        [zero; 8]
    };

    StudioLayout {
        dvr_track_rect,
        dvr_badge_rect,
        ghost_ref_badge_rect,
        top_bar_bounds,
        prev_btn_rect,
        preset_selector_rect,
        fav_btn_rect,
        next_btn_rect,
        view_mode_btn_rect,
        audio_menu_btn_rect,
        test_menu_btn_rect,
        gain_slider_rect,
        pin_btn_rect,
        audio_dropdown_rect,
        audio_refresh_rect,
        test_dropdown_rect,
        tune_reset_rect,
        tune_dsp_btn_rect,
        audio_io_rect: audio_menu_btn_rect,
        dsp_safety_badge_rect: audio_menu_btn_rect,
        eq_overlay_btn_rect: dsp_btn_rect.unwrap_or(zero),
        quality_selector_rect: zero,
        reset_tripod_rect: zero,
        telemetry_readout_rect: zero,
        lufs_cell_rect: None,
        dbtp_cell_rect: audio_menu_btn_rect,
        plinth_cell_rect: None,
        vault_btn_rect: preset_selector_rect,
        tune_btn_rect,
        dsp_btn_rect,
        visible_bar_cells,
        atlas_drawer_rect,
        tuning_drawer_rect,
        realm_tabs,
    }
}

pub fn audio_dropdown_visible_rows(source_count: usize) -> usize {
    source_count.clamp(1, AUDIO_MENU_MAX_ROWS)
}

pub fn audio_dropdown_row_rect(menu: UiRect, vis_idx: usize) -> UiRect {
    UiRect::new(
        menu.x + 6.0,
        menu.y + 28.0 + vis_idx as f32 * AUDIO_MENU_ROW_H,
        (menu.w - 12.0).max(40.0),
        AUDIO_MENU_ROW_H - 2.0,
    )
}

pub fn test_dropdown_row_rect(menu: UiRect, idx: usize) -> UiRect {
    UiRect::new(
        menu.x + 6.0,
        menu.y + 28.0 + idx as f32 * AUDIO_MENU_ROW_H,
        (menu.w - 12.0).max(40.0),
        AUDIO_MENU_ROW_H - 2.0,
    )
}

pub fn db_to_gain_norm(db: f32) -> f32 {
    ((fin0(db) + 12.0) / 36.0).clamp(0.0, 1.0)
}

pub fn gain_norm_to_db(norm: f32) -> f32 {
    (-12.0 + fin0(norm).clamp(0.0, 1.0) * 36.0).clamp(-12.0, 24.0)
}

/// Maps cursor X inside `gain_slider_rect` to normalized `[0.0, 1.0]` with magnetic `0.0 dB` detent.
pub fn gain_norm_at(slider: UiRect, px: f32) -> f32 {
    let track_x0 = slider.x + 36.0;
    let track_w = (slider.w - 44.0).max(16.0);
    let raw = ((fin0(px) - track_x0) / track_w).clamp(0.0, 1.0);
    let zero_norm = 12.0 / 36.0;
    if (raw - zero_norm).abs() < 0.032 {
        zero_norm
    } else {
        raw
    }
}

/// Unified mouse hit-testing for the Top Studio Control Bar, open dropdowns, Vault, DVR, and decks.
pub fn hit_test_studio_ui(
    width: u32,
    height: u32,
    state: &StudioUiState,
    px: f32,
    py: f32,
) -> Option<StudioUiHitTarget> {
    let layout = compute_studio_layout(width, height, state);

    // 1. Floating dropdown menus take top priority
    if state.audio_menu_open {
        if let Some(ar) = layout.audio_dropdown_rect {
            if ar.contains(px, py) {
                if layout.audio_refresh_rect.is_some_and(|r| r.contains(px, py)) {
                    return Some(StudioUiHitTarget::AudioRefreshDevices);
                }
                let vis = audio_dropdown_visible_rows(state.audio_sources.len());
                let max_scroll = state.audio_sources.len().saturating_sub(vis);
                let scroll = state.audio_menu_scroll.min(max_scroll);
                for vi in 0..vis {
                    let row_r = audio_dropdown_row_rect(ar, vi);
                    if row_r.contains(px, py) {
                        let idx = scroll + vi;
                        if idx < state.audio_sources.len() {
                            return Some(StudioUiHitTarget::AudioSourceItem(idx));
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

    // 3. Top Studio Control Bar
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
            if layout.view_mode_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::ViewModeToggle);
            }
            if layout.audio_menu_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::AudioMenuToggle);
            }
            if layout.test_menu_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::TestMenuToggle);
            }
            if layout.gain_slider_rect.is_some_and(|r| r.contains(px, py)) {
                return Some(StudioUiHitTarget::GainSlider);
            }
            if layout.tune_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::TuneToggle);
            }
            if layout.dsp_btn_rect.is_some_and(|r| r.contains(px, py)) {
                return Some(StudioUiHitTarget::TuneDspToggle);
            }
            if layout.pin_btn_rect.contains(px, py) {
                return Some(StudioUiHitTarget::PinToggle);
            }
        }
    }

    // 4. Preset Vault
    if state.is_vault_open() {
        if let Some(vr) = layout.atlas_drawer_rect {
            if vr.contains(px, py) {
                for (ti, tr_tab) in layout.realm_tabs.iter().enumerate() {
                    if tr_tab.contains(px, py) {
                        return Some(StudioUiHitTarget::VaultTab(ti));
                    }
                }
                for si in 0..STUDIO_SCENE_SLOT_COUNT {
                    if vault_scene_slot_rect(vr, si).contains(px, py) {
                        return Some(StudioUiHitTarget::VaultSceneSlot(si));
                    }
                }
                let matches = filter_vault_presets_with_favorites(
                    &state.vault_query,
                    state.vault_filter,
                    &state.favorites,
                );
                let max_rows = vault_visible_row_count(vr);
                let sel = state.vault_selected_row.min(matches.len().saturating_sub(1));
                let scroll = if sel >= state.vault_scroll_offset + max_rows {
                    sel + 1 - max_rows
                } else if sel < state.vault_scroll_offset {
                    sel
                } else {
                    state.vault_scroll_offset
                };
                for vis_i in 0..max_rows {
                    let rr = vault_row_rect(vr, vis_i);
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

    // 5. Bottom-third Tune or DSP deck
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
                if layout.tune_reset_rect.is_some_and(|r| r.contains(px, py)) {
                    return Some(StudioUiHitTarget::TuneReset);
                }
                if layout.tune_dsp_btn_rect.is_some_and(|r| r.contains(px, py)) {
                    return Some(StudioUiHitTarget::TuneDspToggle);
                }
                for s_idx in 0..state.tuning_params.len() {
                    let track = tuning_param_slider_rect(tr, s_idx);
                    let pad = UiRect::new(track.x, track.y - 8.0, track.w, track.h + 16.0);
                    if pad.contains(px, py) {
                        return Some(StudioUiHitTarget::TuneSlider(s_idx));
                    }
                }
            }
        }
    }

    None
}

/// Returns the horizontal `(start_x, end_x)` pixel span of the interactive DVR scrub track.
pub fn dvr_track_span(dvr_rect: UiRect, viewport_w: f32) -> (f32, f32) {
    if viewport_w >= 960.0 {
        let grid_w = (viewport_w - 28.0).min(2320.0);
        let sx = ((viewport_w - grid_w) * 0.5).max(14.0);
        (sx + 48.0, (sx + grid_w - 40.0).max(sx + 100.0))
    } else {
        (dvr_rect.x + 42.0, (dvr_rect.right() - 36.0).max(dvr_rect.x + 80.0))
    }
}

/// Maps a viewport X pixel coordinate onto `[0.0 (-60.0s), 1.0 (LIVE)]` along the DVR track.
pub fn dvr_scrub_norm_at(dvr_rect: UiRect, viewport_w: f32, px: f32) -> f32 {
    let (x0, x1) = dvr_track_span(dvr_rect, viewport_w);
    ((fin0(px) - x0) / (x1 - x0).max(1.0)).clamp(0.0, 1.0)
}

pub fn vault_search_rect(vault: UiRect) -> UiRect {
    UiRect::new(vault.x + 20.0, vault.y + 44.0, (vault.w - 40.0).max(80.0), 30.0)
}

/// Clickable 8-slot Studio Scene Strip pill inside the `Ctrl+K` Preset Vault.
pub fn vault_scene_slot_rect(vault: UiRect, slot_idx: usize) -> UiRect {
    let i = slot_idx.min(STUDIO_SCENE_SLOT_COUNT.saturating_sub(1));
    let pad_x = 20.0_f32;
    let gap = 4.0_f32;
    let total_w = (vault.w - pad_x * 2.0).max(160.0);
    let slot_w = (total_w - gap * (STUDIO_SCENE_SLOT_COUNT - 1) as f32) / STUDIO_SCENE_SLOT_COUNT as f32;
    UiRect::new(vault.x + pad_x + i as f32 * (slot_w + gap), vault.y + 114.0, slot_w, 22.0)
}

pub fn vault_row_rect(vault: UiRect, visible_row: usize) -> UiRect {
    UiRect::new(
        vault.x + 20.0,
        vault.y + 148.0 + visible_row as f32 * 32.0,
        (vault.w - 40.0).max(80.0),
        29.0,
    )
}

/// Minimalist etched titanium favorite-star click target at the left edge of a Vault row.
pub fn vault_row_star_rect(row: UiRect) -> UiRect {
    UiRect::new(row.x + 4.0, row.y + 3.5, 22.0, 22.0)
}

pub fn vault_visible_row_count(vault: UiRect) -> usize {
    let avail = (vault.bottom() - 28.0) - (vault.y + 148.0);
    (avail / 32.0).floor().max(1.0) as usize
}

/// Computes the non-overlapping track rectangle for `Shift+A` preset parameter slider `index`.
/// Uses a 3-column horizontal Swiss grid on `drawer.w >= 680` and stacks vertically on narrow panes.
pub fn tuning_param_slider_rect(drawer: UiRect, index: usize) -> UiRect {
    if drawer.w >= 680.0 {
        let pad_x = 20.0_f32;
        let col_gap = 24.0_f32;
        let col_w = ((drawer.w - pad_x * 2.0 - col_gap * 2.0) / 3.0).max(120.0);
        let col = index % 3;
        let row = index / 3;
        let x = drawer.x + pad_x + col as f32 * (col_w + col_gap);
        let y = drawer.y + 92.0 + row as f32 * 48.0;
        UiRect::new(x, y, col_w, 10.0)
    } else {
        let pad_x = 16.0_f32;
        let y = drawer.y + 62.0 + index as f32 * 44.0;
        UiRect::new(drawer.x + pad_x, y, (drawer.w - pad_x * 2.0).max(40.0), 10.0)
    }
}

pub fn dsp_bypass_button_rect(drawer: UiRect) -> UiRect {
    if drawer.w >= 680.0 {
        UiRect::new(drawer.x + 18.0, drawer.y + 42.0, 148.0, 24.0)
    } else {
        UiRect::new(drawer.x + 14.0, drawer.y + 38.0, 150.0_f32.min(drawer.w - 28.0), 22.0)
    }
}

pub const DSP_DRAWER_VENUES: [SoundfieldVenue; 6] = [
    SoundfieldVenue::Bypass,
    SoundfieldVenue::Hall1,
    SoundfieldVenue::OperaHouse,
    SoundfieldVenue::JazzClub,
    SoundfieldVenue::Church,
    SoundfieldVenue::Studio,
];

#[inline]
fn dsp_split_x(drawer: UiRect) -> f32 {
    drawer.x + drawer.w * 0.49
}

pub fn dsp_venue_pill_rect(drawer: UiRect, idx: usize) -> Option<UiRect> {
    if drawer.w < 680.0 || idx >= DSP_DRAWER_VENUES.len() {
        return None;
    }
    let start_x = drawer.x + 174.0;
    let end_x = dsp_split_x(drawer) - 10.0;
    let gap = 4.0_f32;
    let avail = (end_x - start_x).max(0.0);
    let pill_w = ((avail - gap * 5.0) / 6.0).max(36.0);
    Some(UiRect::new(
        start_x + idx as f32 * (pill_w + gap),
        drawer.y + 42.0,
        pill_w,
        24.0,
    ))
}

/// Clickable reference profile chips (`OFF`, `HARMAN`, `15 IPS`, `SUB`, `LIVE`) inside the `E` Drawer.
pub fn dsp_ref_chip_rect(drawer: UiRect, idx: usize) -> UiRect {
    let i = idx.min(GhostReferenceMode::ALL.len() - 1);
    let gap = 4.0_f32;
    if drawer.w >= 680.0 {
        let start_x = dsp_split_x(drawer) + 12.0;
        let avail = (drawer.right() - 18.0 - start_x).max(100.0);
        let cw = (avail - gap * 4.0) / 5.0;
        UiRect::new(start_x + i as f32 * (cw + gap), drawer.y + 42.0, cw, 24.0)
    } else {
        let start_x = drawer.x + 14.0;
        let avail = (drawer.w - 28.0).max(100.0);
        let cw = (avail - gap * 4.0) / 5.0;
        UiRect::new(start_x + i as f32 * (cw + gap), drawer.y + 66.0, cw, 20.0)
    }
}

pub fn dsp_eq_band_rect(drawer: UiRect, band: usize) -> UiRect {
    let gap = 6.0_f32;
    if drawer.w >= 680.0 {
        let start_x = drawer.x + 18.0;
        let end_x = dsp_split_x(drawer) - 10.0;
        let usable_w = (end_x - start_x - gap * 9.0).max(100.0);
        let bw = usable_w / 10.0;
        let top_y = drawer.y + 78.0;
        let h = (drawer.bottom() - 26.0 - top_y).max(40.0);
        UiRect::new(start_x + band.min(9) as f32 * (bw + gap), top_y, bw, h)
    } else {
        let pad_x = 14.0_f32;
        let usable_w = (drawer.w - pad_x * 2.0 - gap * 9.0).max(100.0);
        let bw = usable_w / 10.0;
        let top_y = drawer.y + 92.0;
        let h = 42.0_f32;
        UiRect::new(drawer.x + pad_x + band.min(9) as f32 * (bw + gap), top_y, bw, h)
    }
}

/// Rect for the 64-band Live vs. Ghost Reference Tonal Balance Graph + 3-zone delta readouts.
pub fn dsp_ghost_graph_rect(drawer: UiRect) -> UiRect {
    if drawer.w >= 680.0 {
        let x = dsp_split_x(drawer) + 12.0;
        let w = (drawer.right() - 18.0 - x).max(120.0);
        let y = drawer.y + 78.0;
        let h = (drawer.bottom() - 16.0 - y).max(60.0);
        UiRect::new(x, y, w, h)
    } else {
        let x = drawer.x + 14.0;
        let w = (drawer.w - 28.0).max(100.0);
        let y = drawer.y + 150.0;
        let h = (drawer.bottom() - 10.0 - y).max(36.0);
        UiRect::new(x, y, w, h)
    }
}

/// Computes 3 viewport-clamped, strictly non-overlapping Watchmaker Architectural Elbow Leaders
/// for `TIER 03`, `TIER 02`, and `TIER 01`.
pub fn compute_watchmaker_callouts_layout(
    width: u32,
    height: u32,
    studio_layout: &StudioLayout,
    bar_opacity: f32,
    active_knob_callout: Option<&DiegeticCalloutLayout>,
    tiers: &[WatchmakerTierCallout; 3],
) -> [WatchmakerCalloutLayout; 3] {
    let w = width.max(320) as f32;
    let h = height.max(320) as f32;
    let margin = 12.0_f32;
    let safe_top = if bar_opacity > 0.01 || studio_layout.dvr_track_rect.is_some() {
        studio_layout.top_bar_bounds.bottom() + 10.0
    } else {
        margin
    };
    let safe_bottom = studio_layout
        .tuning_drawer_rect
        .map(|tr| tr.y - 10.0)
        .unwrap_or(h - margin)
        .max(safe_top + 86.0);

    let mut placed: Vec<UiRect> = Vec::with_capacity(4);
    if let Some(kc) = active_knob_callout {
        placed.push(kc.tag_rect);
    }

    let mut results = [WatchmakerCalloutLayout {
        tag_rect: UiRect::default(),
        anchor_start_px: (0.0, 0.0),
        elbow_px: (0.0, 0.0),
        tag_attach_px: (0.0, 0.0),
    }; 3];

    let gap_buf = 6.0_f32;
    for (i, tier) in tiers.iter().enumerate() {
        let char_len = tier.tier_label.chars().count() + 3 + tier.detail_text.chars().count();
        let tag_w = (char_len as f32 * 6.55 + 22.0).clamp(168.0, (w - margin * 2.0).min(278.0));
        let tag_h = 24.0_f32;

        let ax = fin0(tier.anchor_px.0).clamp(margin, w - margin);
        let ay = fin0(tier.anchor_px.1).clamp(safe_top + 4.0, safe_bottom - 4.0);

        // Fan Tier 03 left and Tiers 02/01 above/below the console silhouette into clean negative space.
        let prefer_left = i == 0;
        let go_right = if prefer_left {
            ax - (tag_w + 68.0) < margin
        } else {
            ax + (tag_w + 60.0) <= w - margin
        };
        let dx_dir = if go_right { 1.0_f32 } else { -1.0_f32 };
        let y_bias = if h >= 720.0 {
            match i {
                0 => -68.0_f32,
                1 => 96.0_f32,
                _ => -136.0_f32,
            }
        } else {
            match i {
                0 => -50.0_f32,
                1 => 68.0_f32,
                _ => -88.0_f32,
            }
        };
        let x_gap = match i {
            0 => 64.0_f32,
            1 => 60.0_f32,
            _ => 24.0_f32,
        };

        let raw_x = if go_right {
            (ax + x_gap).clamp(margin, (w - margin - tag_w).max(margin))
        } else {
            (ax - x_gap - tag_w).clamp(margin, (w - margin - tag_w).max(margin))
        };
        let mut tag_y = (ay + y_bias - tag_h * 0.5).clamp(safe_top, (safe_bottom - tag_h).max(safe_top));

        // Deterministic de-collision against already-placed tags & optional knob callout
        for _ in 0..12 {
            let cand = UiRect::new(raw_x, tag_y, tag_w, tag_h);
            let mut hit: Option<UiRect> = None;
            for &prev in &placed {
                let padded = UiRect::new(
                    prev.x - gap_buf,
                    prev.y - gap_buf,
                    prev.w + gap_buf * 2.0,
                    prev.h + gap_buf * 2.0,
                );
                if cand.intersects(padded) {
                    hit = Some(prev);
                    break;
                }
            }
            let Some(prev) = hit else {
                break;
            };
            let push_down = prev.bottom() + gap_buf;
            let push_up = prev.y - gap_buf - tag_h;
            if push_down + tag_h <= safe_bottom {
                tag_y = push_down;
            } else if push_up >= safe_top {
                tag_y = push_up;
            } else {
                break;
            }
        }

        let tag_rect = UiRect::new(raw_x, tag_y, tag_w, tag_h);
        placed.push(tag_rect);
        let attach_x = if go_right { tag_rect.x } else { tag_rect.right() };
        let attach_y = tag_rect.y + tag_rect.h * 0.5;
        let elbow_x = (attach_x - dx_dir * 16.0).clamp(margin + 2.0, w - margin - 2.0);
        results[i] = WatchmakerCalloutLayout {
            tag_rect,
            anchor_start_px: (ax, ay),
            elbow_px: (elbow_x, attach_y),
            tag_attach_px: (attach_x, attach_y),
        };
    }

    results
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn studio_layout_has_zero_overlaps_across_all_resolutions() {
        let viewports = [
            (390, 844),
            (1280, 720),
            (1920, 1080),
            (2560, 1440),
            (3440, 1440),
            (5120, 1440),
        ];
        let states = [
            (false, false, false, false, false),
            (true, false, false, false, false),
            (false, true, false, false, false),
            (false, false, true, false, false),
            (true, true, false, false, false),
            (true, false, true, false, false),
            (false, false, false, true, false),
            (false, false, false, false, true),
        ];

        let mock_sources = vec![
            "System Audio (Windows Default Output)".to_string(),
            "[Loopback] Speakers (Realtek Audio)".to_string(),
            "[Loopback] Headphones (DAC USB)".to_string(),
            "[Loopback] HDMI Monitor".to_string(),
            "[Input] Microphone Array".to_string(),
            "[Input] Line In (Interface)".to_string(),
        ];

        for (w, h) in viewports {
            for (vault_open, tuning_open, dsp_drawer_open, audio_menu_open, test_menu_open) in states {
                let st = StudioUiState {
                    vault_open,
                    tuning_open,
                    dsp_drawer_open,
                    audio_menu_open,
                    test_menu_open,
                    audio_sources: mock_sources.clone(),
                    tuning_params: vec![
                        ("DRIVE".into(), "50%".into(), 0.5),
                        ("GLOW".into(), "60%".into(), 0.6),
                        ("DECAY".into(), "40%".into(), 0.4),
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
                        "control {i} out of bounds at {w}x{h}: {a:?}"
                    );
                    assert!(
                        a.w >= 24.0 && a.h >= 20.0,
                        "control {i} too small at {w}x{h}: {a:?}"
                    );
                    for (j, b) in ctrls.iter().enumerate().skip(i + 1) {
                        assert!(
                            !a.intersects(*b),
                            "controls {i} and {j} overlap at {w}x{h}: {a:?} vs {b:?}"
                        );
                    }
                }
                if let Some(ar) = layout.audio_dropdown_rect {
                    assert!(!ar.intersects(layout.top_bar_bounds), "audio dropdown overlaps bar at {w}x{h}");
                    assert!(ar.x >= 0.0 && ar.right() <= w as f32 + 0.01 && ar.bottom() <= h as f32 + 0.01);
                    let rr = layout.audio_refresh_rect.expect("refresh button");
                    assert!(rr.x >= ar.x && rr.right() <= ar.right() && rr.bottom() <= ar.bottom());
                    let r0 = audio_dropdown_row_rect(ar, 0);
                    assert_eq!(
                        hit_test_studio_ui(w, h, &st, r0.x + 8.0, r0.y + 8.0),
                        Some(StudioUiHitTarget::AudioSourceItem(0))
                    );
                    assert_eq!(
                        hit_test_studio_ui(w, h, &st, rr.x + 8.0, rr.y + 8.0),
                        Some(StudioUiHitTarget::AudioRefreshDevices)
                    );
                }
                if let Some(tm) = layout.test_dropdown_rect {
                    assert!(!tm.intersects(layout.top_bar_bounds), "test dropdown overlaps bar at {w}x{h}");
                    assert!(tm.x >= 0.0 && tm.right() <= w as f32 + 0.01 && tm.bottom() <= h as f32 + 0.01);
                    let t0 = test_dropdown_row_rect(tm, 2);
                    assert_eq!(
                        hit_test_studio_ui(w, h, &st, t0.x + 8.0, t0.y + 8.0),
                        Some(StudioUiHitTarget::TestSignalItem(2))
                    );
                }
                if let Some(vr) = layout.atlas_drawer_rect {
                    assert!(!vr.intersects(layout.top_bar_bounds), "vault overlaps strip at {w}x{h}");
                    for (i, a) in layout.realm_tabs.iter().enumerate() {
                        for (j, b) in layout.realm_tabs.iter().enumerate().skip(i + 1) {
                            assert!(!a.intersects(*b), "vault tabs {i} & {j} overlap at {w}x{h}");
                        }
                    }
                }
                if let Some(tr) = layout.tuning_drawer_rect {
                    assert!(!tr.intersects(layout.top_bar_bounds), "deck overlaps strip at {w}x{h}");
                    if let (Some(rr), Some(dr)) = (layout.tune_reset_rect, layout.tune_dsp_btn_rect) {
                        assert!(!rr.intersects(dr), "tune reset & dsp buttons overlap at {w}x{h}");
                        assert!(rr.right() <= tr.right() + 0.01 && dr.x >= tr.x - 0.01);
                    }
                }
                if let (Some(vr), Some(tr)) = (layout.atlas_drawer_rect, layout.tuning_drawer_rect) {
                    assert!(!vr.intersects(tr), "vault and bottom deck overlap at {w}x{h}: {vr:?} vs {tr:?}");
                }
                if !audio_menu_open && !test_menu_open {
                    assert_eq!(
                        hit_test_studio_ui(w, h, &st, layout.prev_btn_rect.x + 4.0, layout.prev_btn_rect.y + 4.0),
                        Some(StudioUiHitTarget::PrevPreset)
                    );
                    assert_eq!(
                        hit_test_studio_ui(w, h, &st, layout.view_mode_btn_rect.x + 4.0, layout.view_mode_btn_rect.y + 4.0),
                        Some(StudioUiHitTarget::ViewModeToggle)
                    );
                    assert_eq!(
                        hit_test_studio_ui(w, h, &st, layout.audio_menu_btn_rect.x + 4.0, layout.audio_menu_btn_rect.y + 4.0),
                        Some(StudioUiHitTarget::AudioMenuToggle)
                    );
                    assert_eq!(
                        hit_test_studio_ui(w, h, &st, layout.test_menu_btn_rect.x + 4.0, layout.test_menu_btn_rect.y + 4.0),
                        Some(StudioUiHitTarget::TestMenuToggle)
                    );
                    assert_eq!(
                        hit_test_studio_ui(w, h, &st, layout.pin_btn_rect.x + 4.0, layout.pin_btn_rect.y + 4.0),
                        Some(StudioUiHitTarget::PinToggle)
                    );
                }
            }
        }
    }

    #[test]
    fn tally_9451_tabular_slots_and_idle_fade_envelope() {
        assert_eq!(TallyState::evaluate(true, -12.0), TallyState::SourceDirectEmerald);
        assert_eq!(TallyState::evaluate(true, -0.31), TallyState::SourceDirectEmerald);
        assert_eq!(TallyState::evaluate(true, -0.30), TallyState::DspOrClipVermilion);
        assert_eq!(TallyState::evaluate(true, 0.2), TallyState::DspOrClipVermilion);
        assert_eq!(TallyState::evaluate(false, -24.0), TallyState::DspOrClipVermilion);
        assert_eq!(TallyState::SourceDirectEmerald.srgb_hex(), [0x22, 0xe5, 0x8a]);
        assert_eq!(TallyState::DspOrClipVermilion.srgb_hex(), [0xff, 0x57, 0x38]);

        assert_eq!(format_dbtp_tabular(-0.0), "  +0.0");
        assert_eq!(format_dbtp_tabular(-0.04), "  +0.0");
        assert_eq!(format_dbtp_tabular(f32::NAN), "  +0.0");
        assert_eq!(format_lufs_short_tabular(-120.0).len(), 6);
        assert_eq!(format_lufs_short_tabular(-14.2).len(), 6);
        assert_eq!(format_lufs_short_tabular(36.0).len(), 6);

        // Pinned top bar stays visible indefinitely by default
        let mut pinned = StudioUiState::default();
        assert!(pinned.top_bar_pinned);
        for _ in 0..240 {
            pinned.tick_ui(1.0 / 60.0);
        }
        assert_eq!(pinned.bar_opacity, 1.0, "pinned top bar should remain visible");

        // Unpinned bar obeys 2.2s auto-hide and <90ms wake
        let mut st = StudioUiState::default();
        st.top_bar_pinned = false;
        for _ in 0..120 {
            st.tick_ui(1.0 / 60.0); // 2.0s < 2.2s
        }
        assert!(st.bar_opacity > 0.99, "bar hid before 2.2s: {}", st.bar_opacity);
        for _ in 0..90 {
            st.tick_ui(1.0 / 60.0); // 3.5s total
        }
        assert_eq!(st.bar_opacity, 0.0, "bar did not fade to 0% after idle");

        st.notify_pointer_activity();
        for _ in 0..5 {
            st.tick_ui(1.0 / 60.0); // 83 ms < 90 ms
        }
        assert!(st.bar_opacity > 0.98, "bar did not wake within 90ms: {}", st.bar_opacity);
    }

    #[test]
    fn vault_indexes_all_75_presets_and_fuzzy_searches() {
        let all = filter_vault_presets("", VaultTechFilter::All);
        assert!(PRESET_CATALOG.len() >= 90);
        assert_eq!(all.len(), PRESET_CATALOG.len());
        for f in VaultTechFilter::ALL
            .into_iter()
            .skip(1)
            .filter(|&tf| tf != VaultTechFilter::Favorites)
        {
            let sub = filter_vault_presets("", f);
            assert!(!sub.is_empty(), "expected non-empty Vault filter {f:?}");
        }
        let hits = filter_vault_presets("e2000", VaultTechFilter::Vfd);
        assert!(!hits.is_empty());
        assert_eq!(PRESET_CATALOG[hits[0]].id, "hw-ta-e2000");

        let thermal = filter_vault_presets("thermal", VaultTechFilter::Thermal);
        assert_eq!(thermal.len(), 1);
        assert_eq!(PRESET_CATALOG[thermal[0]].id, "sony-up897-thermal");
    }

    #[test]
    fn favorites_scene_strip_and_status_flash_zero_overlaps() {
        let mut favs = BTreeSet::new();
        favs.insert("car-sony-mobile-es".to_string());
        favs.insert("sansui-se9-servo".to_string());
        let fav_hits = filter_vault_presets_with_favorites("", VaultTechFilter::Favorites, &favs);
        assert_eq!(fav_hits.len(), 2);
        let q_hits = filter_vault_presets_with_favorites("sansui-se9-servo", VaultTechFilter::Favorites, &favs);
        assert_eq!(q_hits.len(), 1);
        assert_eq!(PRESET_CATALOG[q_hits[0]].id, "sansui-se9-servo");
        assert!(filter_vault_presets_with_favorites("hw-ta-e2000", VaultTechFilter::Favorites, &favs).is_empty());
        assert!(!filter_vault_presets_with_favorites("hw-ta-e2000", VaultTechFilter::All, &favs).is_empty());

        let viewports = [
            (390, 844),
            (1280, 720),
            (1920, 1080),
            (2560, 1440),
            (3440, 1440),
            (5120, 1440),
        ];
        for (w, h) in viewports {
            let mut st = StudioUiState {
                vault_open: true,
                favorites: favs.clone(),
                ..StudioUiState::default()
            };
            st.trigger_status_flash("SCENE 01 SAVED", 1.4);
            let layout = compute_studio_layout(w, h, &st);
            let vr = layout.atlas_drawer_rect.expect("vault open");
            assert_eq!(layout.realm_tabs.len(), 8);
            for (i, a) in layout.realm_tabs.iter().enumerate() {
                assert!(a.x >= vr.x && a.right() <= vr.right() + 0.01);
                for (j, b) in layout.realm_tabs.iter().enumerate().skip(i + 1) {
                    assert!(!a.intersects(*b), "tabs {i} & {j} overlap at {w}x{h}");
                }
            }
            let slots: Vec<UiRect> = (0..STUDIO_SCENE_SLOT_COUNT)
                .map(|si| vault_scene_slot_rect(vr, si))
                .collect();
            for (i, a) in slots.iter().enumerate() {
                assert!(a.x >= vr.x && a.right() <= vr.right() + 0.01);
                assert!(a.y >= layout.realm_tabs[0].bottom() - 0.01);
                for (j, b) in slots.iter().enumerate().skip(i + 1) {
                    assert!(!a.intersects(*b), "scene slots {i} & {j} overlap at {w}x{h}");
                }
            }
            let r0 = vault_row_rect(vr, 0);
            let star0 = vault_row_star_rect(r0);
            assert!(r0.y >= slots[0].bottom() - 0.01);
            assert!(star0.x >= r0.x && star0.right() <= r0.right() && star0.y >= r0.y && star0.bottom() <= r0.bottom());
        }

        let mut st = StudioUiState::default();
        st.top_bar_pinned = false;
        for _ in 0..240 {
            st.tick_ui(1.0 / 60.0);
        }
        assert_eq!(st.bar_opacity, 0.0);
        st.trigger_status_flash("FRAME CAPTURED", 0.320);
        assert_eq!(st.bar_opacity, 1.0);
        st.tick_ui(0.200);
        assert!(st.status_flash.is_some());
        assert_eq!(st.bar_opacity, 1.0);
        st.tick_ui(0.200);
        assert!(st.status_flash.is_none());
    }

    #[test]
    fn wave19_dvr_ghost_ref_and_watchmaker_zero_overlaps() {
        let viewports = [
            (390, 844),
            (1280, 720),
            (1920, 1080),
            (2560, 1440),
            (3440, 1440),
            (5120, 1440),
        ];
        let tiers = [
            WatchmakerTierCallout {
                tier_label: "TIER 03".into(),
                detail_text: "138nm MgF2 AR GLASS".into(),
                anchor_px: (640.0, 340.0),
            },
            WatchmakerTierCallout {
                tier_label: "TIER 02".into(),
                detail_text: "CNC CONTROLS (6 ACTIVE)".into(),
                anchor_px: (650.0, 380.0),
            },
            WatchmakerTierCallout {
                tier_label: "TIER 01".into(),
                detail_text: "RGBA16F HDR DISPLAY (1280x512)".into(),
                anchor_px: (640.0, 360.0),
            },
        ];

        for (w, h) in viewports {
            let mut st = StudioUiState {
                dsp_drawer_open: true,
                explode_t: 1.0,
                ..StudioUiState::default()
            };
            st.dvr.is_live = false;
            st.dvr.len = 3_600;
            st.dvr.cursor_frames_back = 852; // -14.2s
            st.ghost_ref.mode = GhostReferenceMode::HarmanNeutralMaster;
            st.watchmaker_tiers = Some(tiers.clone());

            let layout = compute_studio_layout(w, h, &st);
            let dvr_r = layout.dvr_track_rect.expect("DVR track visible when frozen");
            assert_eq!(dvr_r.h, DVR_TRACK_HEIGHT_PX);
            assert!(dvr_r.bottom() <= layout.top_bar_bounds.y + 0.01);
            assert!(layout.dvr_badge_rect.is_some());
            assert!(layout.ghost_ref_badge_rect.is_some());

            // Scrub mapping monotonic in [0, 1]
            let (tx0, tx1) = dvr_track_span(dvr_r, w as f32);
            assert!((dvr_scrub_norm_at(dvr_r, w as f32, tx0) - 0.0).abs() < 1e-4);
            assert!((dvr_scrub_norm_at(dvr_r, w as f32, tx1) - 1.0).abs() < 1e-4);

            // E Mastering Drawer internals non-overlapping
            let dr = layout.tuning_drawer_rect.expect("E drawer open");
            let mut inner = vec![dsp_bypass_button_rect(dr), dsp_ghost_graph_rect(dr)];
            for vi in 0..DSP_DRAWER_VENUES.len() {
                if let Some(p) = dsp_venue_pill_rect(dr, vi) {
                    inner.push(p);
                }
            }
            for ci in 0..GhostReferenceMode::ALL.len() {
                inner.push(dsp_ref_chip_rect(dr, ci));
            }
            for bi in 0..10 {
                inner.push(dsp_eq_band_rect(dr, bi));
            }
            for (i, a) in inner.iter().enumerate() {
                assert!(
                    a.x >= dr.x - 0.01 && a.right() <= dr.right() + 0.01 && a.y >= dr.y - 0.01 && a.bottom() <= dr.bottom() + 0.01,
                    "E drawer rect {i} escaped at {w}x{h}: {a:?} vs {dr:?}"
                );
                for (j, b) in inner.iter().enumerate().skip(i + 1) {
                    assert!(!a.intersects(*b), "E drawer rects {i} & {j} overlap at {w}x{h}: {a:?} vs {b:?}");
                }
            }

            // Watchmaker 3-tier callouts clamped and mutually non-overlapping
            let scaled_tiers = [
                WatchmakerTierCallout { anchor_px: (w as f32 * 0.48, h as f32 * 0.40), ..tiers[0].clone() },
                WatchmakerTierCallout { anchor_px: (w as f32 * 0.50, h as f32 * 0.44), ..tiers[1].clone() },
                WatchmakerTierCallout { anchor_px: (w as f32 * 0.49, h as f32 * 0.42), ..tiers[2].clone() },
            ];
            let wl = compute_watchmaker_callouts_layout(w, h, &layout, 1.0, None, &scaled_tiers);
            for i in 0..3 {
                let a = wl[i].tag_rect;
                assert!(
                    a.x >= 0.0 && a.right() <= w as f32 + 0.01 && a.y >= layout.top_bar_bounds.bottom() - 0.01 && a.bottom() <= dr.y + 0.01,
                    "watchmaker tag {i} out of safe bounds at {w}x{h}: {a:?}"
                );
                for j in (i + 1)..3 {
                    assert!(
                        !a.intersects(wl[j].tag_rect),
                        "watchmaker tags {i} & {j} overlap at {w}x{h}: {a:?} vs {:?}",
                        wl[j].tag_rect
                    );
                }
            }
        }
    }
}
