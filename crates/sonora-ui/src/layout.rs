use std::collections::BTreeSet;

use sonora_core::{
    fin0, sanitize_signed_zero_eps, DvrTimelineView, EqOverlayMode, GhostReferenceMode,
    GhostTonalComparison, HardwareDisplayKind, PresentationMode, PresetMetadata, SoundfieldVenue,
    StudioPlinthProfile, StudioSceneSlot, TestSignalMode, VisualRealm, STUDIO_SCENE_SLOT_COUNT,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::QualityProfile;

pub const TALLY_PEAK_CLIP_DBTP: f32 = -0.3;
pub const GALLERY_IDLE_HIDE_SEC: f32 = 4.0;
pub const CALLOUT_FADE_DURATION_SEC: f32 = 0.550;
pub const PRESET_DISSOLVE_DURATION_SEC: f32 = 0.120;
pub const DVR_TRACK_HEIGHT_PX: f32 = 12.0;
pub const TOP_BAR_HEIGHT_PX: f32 = 44.0;
pub const AUDIO_MENU_ROW_H: f32 = 36.0;
pub const AUDIO_MENU_MAX_ROWS: usize = 10;

/// Downward stage inset applied to `PresentationMode::FrontFaceplate2D` while the Floating
/// Smoked-Glass Command Dock is visible, shifting the chassis center down by `~28 * dpi` px.
#[inline]
pub fn dock_faceplate_offset_px(dpi_scale: f32, bar_opacity: f32) -> f32 {
    56.0 * dpi_scale.clamp(1.0, 4.0) * bar_opacity.clamp(0.0, 1.0)
}

/// Single semantic tally jewel state enforcing crisp status signaling.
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

    pub const fn srgb_hex(self) -> [u8; 3] {
        match self {
            Self::SourceDirectEmerald => [0x2e, 0xe5, 0x85],
            Self::DspOrClipVermilion => [0xff, 0x4d, 0x4f],
        }
    }

    pub fn label(dsp_bypass: bool, true_peak_dbfs: f32) -> &'static str {
        let peak = fin0(true_peak_dbfs);
        if peak >= TALLY_PEAK_CLIP_DBTP {
            "PEAK CLIP"
        } else if dsp_bypass {
            "Source Direct"
        } else {
            "DSP Active"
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

/// Clean 6-pill category filters inside the Preset Command Palette (`All`, `Favorites ★`,
/// `Hardware`, `Spectrum`, `3D/Optical`, `Mastering`).
/// Variant `Vfd` maps to `"Hardware"` (with `Hardware` alias) to preserve existing benchmark calls.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum VaultTechFilter {
    #[default]
    All,
    Favorites,
    /// Displays as `"Hardware"` (vintage audio decks, VFD/OEL faceplates, car/rack units).
    Vfd,
    /// Displays as `"Spectrum"` (RTA bars, LED arrays, PCB/servo analyzers).
    Led,
    /// Displays as `"3D/Optical"` (fluid, caustic, voxel, nature & optical sculptures).
    Hdr,
    /// Displays as `"Mastering"` (CRT scopes, vectorscopes, DPX, blueprint & thermal monitors).
    Crt,
}

impl VaultTechFilter {
    #[allow(non_upper_case_globals)]
    pub const Hardware: Self = Self::Vfd;

    pub const ALL: [Self; 6] = [
        Self::All,
        Self::Favorites,
        Self::Vfd,
        Self::Led,
        Self::Hdr,
        Self::Crt,
    ];

    pub const fn label(self) -> &'static str {
        match self {
            Self::All => "All",
            Self::Favorites => "Favorites ★",
            Self::Vfd => "Hardware",
            Self::Led => "Spectrum",
            Self::Hdr => "3D/Optical",
            Self::Crt => "Mastering",
        }
    }

    pub const fn cycle_next(self) -> Self {
        match self {
            Self::All => Self::Favorites,
            Self::Favorites => Self::Vfd,
            Self::Vfd => Self::Led,
            Self::Led => Self::Hdr,
            Self::Hdr => Self::Crt,
            Self::Crt => Self::All,
        }
    }
}

pub fn classify_preset_display_tech(preset: &PresetMetadata) -> VaultTechFilter {
    match preset.display_kind {
        HardwareDisplayKind::SonyUp897Thermal
        | HardwareDisplayKind::CrtPhosphorScope
        | HardwareDisplayKind::ScopePhosphorP31
        | HardwareDisplayKind::ScopePolarStereo
        | HardwareDisplayKind::ScopeStereoCascade
        | HardwareDisplayKind::DpxTektronixRsa5126B
        | HardwareDisplayKind::MasteringMsVectorscope
        | HardwareDisplayKind::RtaBlueprint => VaultTechFilter::Crt,

        HardwareDisplayKind::LedCarAudioControlEqs
        | HardwareDisplayKind::RgbPioneerClubDeck
        | HardwareDisplayKind::KlarkDn60Rt60
        | HardwareDisplayKind::SansuiSe9Servo
        | HardwareDisplayKind::RtaDieterBraun31
        | HardwareDisplayKind::MasteringMultibandCorrelometer
        | HardwareDisplayKind::KineticFlipdotRta
        | HardwareDisplayKind::PcbEnigBusRta
        | HardwareDisplayKind::PcbKaptonFlexAsic
        | HardwareDisplayKind::RtaClassicHifiVfd24
        | HardwareDisplayKind::RtaTungsten48Tube => VaultTechFilter::Led,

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
        | HardwareDisplayKind::NatureBiolumBark
        | HardwareDisplayKind::OpticsFiberMagiceye => VaultTechFilter::Hdr,

        _ => VaultTechFilter::Vfd,
    }
}

pub fn preset_wave_tag(index: usize) -> &'static str {
    let Some(p) = PRESET_CATALOG.get(index) else {
        return "W00";
    };
    let dk = p.display_kind;
    if dk.is_sony_wave01() {
        "W01"
    } else if dk.is_wave02_vfd() || dk == HardwareDisplayKind::VfdSeq711 {
        "W02"
    } else if dk.is_wave03_car_vfd() {
        "W03"
    } else if dk.is_wave04_car_oel() || dk == HardwareDisplayKind::OelCarPioneerP99Rs {
        "W04"
    } else if dk.is_wave05_car_vfd() || dk == HardwareDisplayKind::OelCarAlpineCda9887 {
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

pub fn filter_vault_presets(query: &str, filter: VaultTechFilter) -> Vec<usize> {
    let empty = BTreeSet::new();
    filter_vault_presets_with_favorites(query, filter, &empty)
}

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

    pub fn pad_y(self, py: f32) -> Self {
        Self::new(self.x, self.y - py, self.w, self.h + py * 2.0)
    }
}

/// Returns `true` when an audio source label belongs in `System Output Loopback`.
pub fn is_loopback_audio_source(label: &str) -> bool {
    let lo = label.to_ascii_lowercase();
    !(lo.contains("[input]") || lo.contains("microphone") || lo.contains("line in") || lo.contains("mic "))
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum AudioMenuEntry {
    GroupHeader { rect: UiRect, title: &'static str },
    DeviceRow { rect: UiRect, source_idx: usize },
}

/// Builds grouped `System Output Loopback` + `Audio Input` rows for the Audio Source popover.
pub fn audio_popover_entries(
    menu: UiRect,
    sources: &[String],
    scroll: usize,
    dpi: f32,
) -> Vec<AudioMenuEntry> {
    let d = dpi.clamp(1.0, 4.0);
    let vis = audio_dropdown_visible_rows(sources.len());
    let max_scroll = sources.len().saturating_sub(vis);
    let start = scroll.min(max_scroll);

    let mut loopback_idxs = Vec::new();
    let mut input_idxs = Vec::new();
    for (idx, s) in sources.iter().enumerate().skip(start).take(vis) {
        if is_loopback_audio_source(s) {
            loopback_idxs.push(idx);
        } else {
            input_idxs.push(idx);
        }
    }

    let hdr_h = (22.0 * d).round();
    let row_pitch = (AUDIO_MENU_ROW_H * d).round();
    let row_h = (row_pitch - (2.0 * d).round()).max(24.0);
    let pad_x = (8.0 * d).round();
    let inner_w = (menu.w - pad_x * 2.0).max(40.0);
    let mut y = menu.y + (34.0 * d).round();
    let max_y = menu.bottom() - (46.0 * d).round();

    let mut entries = Vec::with_capacity(loopback_idxs.len() + input_idxs.len() + 2);
    if !loopback_idxs.is_empty() && y + hdr_h <= max_y {
        entries.push(AudioMenuEntry::GroupHeader {
            rect: UiRect::new(menu.x + pad_x, y, inner_w, hdr_h),
            title: "System Output Loopback",
        });
        y += hdr_h;
        for idx in loopback_idxs {
            if y + row_h > max_y {
                break;
            }
            entries.push(AudioMenuEntry::DeviceRow {
                rect: UiRect::new(menu.x + pad_x, y, inner_w, row_h),
                source_idx: idx,
            });
            y += row_pitch;
        }
    }
    if !input_idxs.is_empty() && y + hdr_h <= max_y {
        if !entries.is_empty() {
            y += (4.0 * d).round();
        }
        entries.push(AudioMenuEntry::GroupHeader {
            rect: UiRect::new(menu.x + pad_x, y, inner_w, hdr_h),
            title: "Audio Input",
        });
        y += hdr_h;
        for idx in input_idxs {
            if y + row_h > max_y {
                break;
            }
            entries.push(AudioMenuEntry::DeviceRow {
                rect: UiRect::new(menu.x + pad_x, y, inner_w, row_h),
                source_idx: idx,
            });
            y += row_pitch;
        }
    }
    entries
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

#[derive(Clone, Copy, Debug)]
pub struct DiegeticCalloutLayout {
    pub tag_rect: UiRect,
    pub anchor_start_px: (f32, f32),
    pub elbow_px: (f32, f32),
    pub tag_attach_px: (f32, f32),
    pub knob_center_px: (f32, f32),
    pub arc_radius_px: f32,
}

/// Computes a viewport-clamped `12 mm` elbow leader that avoids the Floating Command Dock,
/// top-right `Tune ▾` popover, and bottom `E` Mastering DSP Drawer.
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
    let bottom_drawer = studio_layout.tuning_drawer_rect.filter(|tr| tr.y > h * 0.55);
    let top_popover = studio_layout.tuning_drawer_rect.filter(|tr| tr.y <= h * 0.55);
    let safe_bottom = bottom_drawer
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

    let horiz_need = step * 0.85 + 14.0 + tag_w;
    let go_right = ax + horiz_need <= w - margin || (ax - horiz_need < margin && ax <= w * 0.5);
    let dx_dir = if go_right { 1.0_f32 } else { -1.0_f32 };

    let vert_need = step * 0.72 + tag_h * 0.5;
    let go_up = ay - vert_need >= safe_top;
    let dy_dir = if go_up { -1.0_f32 } else { 1.0_f32 };

    let start_offset = if callout.is_rotary { arc_r + 1.5 } else { 6.0 };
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
    let mut tag_x = raw_tag_x.clamp(margin, (w - margin - tag_w).max(margin));
    let mut tag_y = (elbow_y - tag_h * 0.5).clamp(safe_top, (safe_bottom - tag_h).max(safe_top));

    if let Some(pop) = top_popover {
        let cand = UiRect::new(tag_x, tag_y, tag_w, tag_h);
        if cand.intersects(pop) {
            if pop.x - 10.0 - tag_w >= margin {
                tag_x = pop.x - 10.0 - tag_w;
            } else if pop.bottom() + 10.0 + tag_h <= safe_bottom {
                tag_y = pop.bottom() + 10.0;
            } else {
                tag_x = (pop.x - 10.0 - tag_w).max(margin);
            }
        }
    }

    let tag_rect = UiRect::new(tag_x, tag_y, tag_w, tag_h);
    let attach_x = if go_right { tag_rect.x } else { tag_rect.right() };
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

#[derive(Clone, Debug, PartialEq)]
pub struct WatchmakerTierCallout {
    pub tier_label: String,
    pub detail_text: String,
    pub anchor_px: (f32, f32),
}

#[derive(Clone, Copy, Debug)]
pub struct WatchmakerCalloutLayout {
    pub tag_rect: UiRect,
    pub anchor_start_px: (f32, f32),
    pub elbow_px: (f32, f32),
    pub tag_attach_px: (f32, f32),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StudioUiHitTarget {
    PrevPreset,
    PresetPicker,
    FavoriteToggle,
    NextPreset,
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
        view_mode_btn_rect,
        view_faceplate_rect,
        view_bare_rect,
        audio_menu_btn_rect,
        audio_meter_rect,
        tune_btn_rect,
        dvr_badge_rect,
        ghost_ref_badge_rect,
        visible_bar_cells,
    ) = if w < 660.0 * dpi {
        // Compact 2-row floating capsule for narrow portrait panes (e.g. 390x844)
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
        let w_preset = (inner_w - nav_w * 3.0 - gap * 3.0).max(88.0);
        let mut x = dock_x + pad_x;
        let r_prev = UiRect::new(x, y0, nav_w, row_h);
        x = r_prev.right() + gap;
        let r_preset = UiRect::new(x, y0, w_preset, row_h);
        x = r_preset.right() + gap;
        let r_fav = UiRect::new(x, y0, nav_w, row_h);
        x = r_fav.right() + gap;
        let r_next = UiRect::new(x, y0, nav_w, row_h);

        let w_tune = 72.0_f32;
        let w_view = 128.0_f32;
        let w_audio = (inner_w - w_view - w_tune - gap * 2.0).max(96.0);
        let mut x1 = dock_x + pad_x;
        let r_audio = UiRect::new(x1, y1, w_audio, row_h);
        x1 = r_audio.right() + gap;
        let r_view = UiRect::new(x1, y1, w_view, row_h);
        x1 = r_view.right() + gap;
        let r_tune = UiRect::new(x1, y1, w_tune, row_h);

        let seg_pad = 2.0_f32;
        let seg_w = ((r_view.w - seg_pad * 2.0 - 2.0) * 0.5).floor();
        let r_fp = UiRect::new(r_view.x + seg_pad, r_view.y + seg_pad, seg_w, r_view.h - seg_pad * 2.0);
        let r_bare = UiRect::new(r_fp.right() + 2.0, r_view.y + seg_pad, r_view.right() - seg_pad - (r_fp.right() + 2.0), r_view.h - seg_pad * 2.0);

        let meter_w = 48.0_f32.min((r_audio.w * 0.42).max(24.0));
        let r_meter = UiRect::new(r_audio.right() - 22.0 - meter_w, r_audio.y + (r_audio.h - 12.0) * 0.5, meter_w, 12.0);

        let mut cells = vec![r_prev, r_preset, r_fav, r_next, r_audio, r_view, r_tune];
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
        let dock_w = (w - 40.0 * dpi).clamp(640.0 * dpi, 1120.0 * dpi).round();
        let dock_x = ((w - dock_w) * 0.5).round();

        let pad_x = (10.0 * dpi).round();
        let gap = (6.0 * dpi).round();
        let nav_sz = (34.0 * dpi).round();
        let pill_h = (36.0 * dpi).round();
        let nav_y = dock_top + ((dock_h - nav_sz) * 0.5).round();
        let pill_y = dock_top + ((dock_h - pill_h) * 0.5).round();

        let compact = dock_w < 900.0 * dpi;
        let w_view = (if compact { 142.0 } else { 172.0 } * dpi).round();
        let w_tune = (if compact { 76.0 } else { 88.0 } * dpi).round();
        let w_dvr = if show_dvr_badge { (82.0 * dpi).round() } else { 0.0 };
        let w_ref = if show_ref_badge { (62.0 * dpi).round() } else { 0.0 };
        let extra_left = (if show_dvr_badge { w_dvr + gap } else { 0.0 })
            + (if show_ref_badge { w_ref + gap } else { 0.0 });

        let left_fixed = nav_sz * 3.0 + gap * 3.0 + extra_left;
        let right_total = w_view + gap + w_tune;
        let zone_gap = (12.0 * dpi).round();
        let inner_w = dock_w - pad_x * 2.0;
        let mid_budget = (inner_w - left_fixed - right_total - zone_gap * 2.0).max(200.0 * dpi);

        let w_preset = (mid_budget * 0.44)
            .clamp(116.0 * dpi, 280.0 * dpi)
            .round()
            .min((mid_budget - 196.0 * dpi).max(96.0 * dpi));
        let max_audio_w = (mid_budget - w_preset).max(168.0 * dpi);
        let w_audio = max_audio_w.clamp(180.0 * dpi, 356.0 * dpi).round();

        let mut cells = Vec::with_capacity(9);

        // Left Zone: [ ‹ ] [ Preset Title Pill ] [ ★ ] [ › ] (+ optional DVR/REF badges)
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

        // Right Zone: [ Faceplate | Bare ] [ Tune ▾ ]
        let right_end = dock_x + dock_w - pad_x;
        let r_tune = UiRect::new(right_end - w_tune, pill_y, w_tune, pill_h);
        let r_view = UiRect::new(r_tune.x - gap - w_view, pill_y, w_view, pill_h);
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
        let avail_center_x1 = r_view.x - zone_gap;
        let actual_audio_w = w_audio.min((avail_center_x1 - avail_center_x0).max(140.0 * dpi)).round();
        let cx_audio = (avail_center_x0 + ((avail_center_x1 - avail_center_x0) - actual_audio_w) * 0.5).round();
        let r_audio = UiRect::new(cx_audio, pill_y, actual_audio_w, pill_h);
        let meter_w = (110.0 * dpi).round().min((r_audio.w * 0.42).round().max(48.0 * dpi));
        let meter_h = (12.0 * dpi).round();
        let r_meter = UiRect::new(
            r_audio.right() - (10.0 * dpi).round() - meter_w,
            r_audio.y + ((r_audio.h - meter_h) * 0.5).round(),
            meter_w,
            meter_h,
        );

        cells.push(r_audio);
        cells.push(r_view);
        cells.push(r_tune);

        (
            UiRect::new(dock_x, dock_top, dock_w, dock_h),
            r_prev,
            r_preset,
            r_fav,
            r_next,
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

pub fn audio_dropdown_visible_rows(source_count: usize) -> usize {
    source_count.clamp(1, AUDIO_MENU_MAX_ROWS)
}

/// Returns the non-overlapping row slot geometry inside the Audio Source popover.
pub fn audio_dropdown_row_rect(menu: UiRect, vis_idx: usize) -> UiRect {
    let dpi = (menu.w / 360.0).clamp(1.0, 2.5);
    let pitch = (AUDIO_MENU_ROW_H * dpi).round();
    UiRect::new(
        menu.x + (8.0 * dpi).round(),
        menu.y + (34.0 * dpi).round() + vis_idx as f32 * pitch,
        (menu.w - (16.0 * dpi).round()).max(40.0),
        (pitch - (2.0 * dpi).round()).max(24.0),
    )
}

pub fn test_dropdown_row_rect(menu: UiRect, idx: usize) -> UiRect {
    let dpi = (menu.w / 240.0).clamp(1.0, 2.5);
    let pitch = (AUDIO_MENU_ROW_H * dpi).round();
    UiRect::new(
        menu.x + (6.0 * dpi).round(),
        menu.y + (32.0 * dpi).round() + idx as f32 * pitch,
        (menu.w - (12.0 * dpi).round()).max(40.0),
        (pitch - (2.0 * dpi).round()).max(24.0),
    )
}

/// Maps `Input Gain` dB (`-24.0 ..= +24.0`, `0.0 dB` dead center) to `[0.0, 1.0]`.
pub fn db_to_gain_norm(db: f32) -> f32 {
    ((fin0(db) + 24.0) / 48.0).clamp(0.0, 1.0)
}

/// Maps normalized `[0.0, 1.0]` back to `Input Gain` dB (`-24.0 ..= +24.0`).
pub fn gain_norm_to_db(norm: f32) -> f32 {
    (-24.0 + fin0(norm).clamp(0.0, 1.0) * 48.0).clamp(-24.0, 24.0)
}

/// Maps cursor X inside the `Input Gain` slider track to `[0.0, 1.0]` with `0.0 dB` center snap.
pub fn gain_norm_at(track: UiRect, px: f32) -> f32 {
    let raw = ((fin0(px) - track.x) / track.w.max(1.0)).clamp(0.0, 1.0);
    if (raw - 0.5).abs() < 0.028 {
        0.5
    } else {
        raw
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

pub fn dvr_track_span(dvr_rect: UiRect, viewport_w: f32) -> (f32, f32) {
    if viewport_w >= 960.0 {
        let grid_w = (viewport_w - 28.0).min(2320.0);
        let sx = ((viewport_w - grid_w) * 0.5).max(14.0);
        (sx + 48.0, (sx + grid_w - 40.0).max(sx + 100.0))
    } else {
        (dvr_rect.x + 42.0, (dvr_rect.right() - 36.0).max(dvr_rect.x + 80.0))
    }
}

pub fn dvr_scrub_norm_at(dvr_rect: UiRect, viewport_w: f32, px: f32) -> f32 {
    let (x0, x1) = dvr_track_span(dvr_rect, viewport_w);
    ((fin0(px) - x0) / (x1 - x0).max(1.0)).clamp(0.0, 1.0)
}

#[inline]
fn infer_vault_dpi(vault: UiRect) -> f32 {
    if vault.w > 900.0 {
        (vault.w / 860.0).clamp(1.0, 4.0)
    } else {
        1.0
    }
}

pub fn vault_search_rect_dpi(vault: UiRect, dpi: f32) -> UiRect {
    let d = dpi.clamp(1.0, 4.0);
    let pad_x = (20.0 * d).round().min(vault.w * 0.05);
    UiRect::new(
        vault.x + pad_x,
        vault.y + (46.0 * d).round(),
        (vault.w - pad_x * 2.0).max(80.0),
        (36.0 * d).round(),
    )
}

pub fn vault_search_rect(vault: UiRect) -> UiRect {
    vault_search_rect_dpi(vault, infer_vault_dpi(vault))
}

pub fn vault_scene_slot_rect_dpi(vault: UiRect, slot_idx: usize, dpi: f32) -> UiRect {
    let d = dpi.clamp(1.0, 4.0);
    let i = slot_idx.min(STUDIO_SCENE_SLOT_COUNT.saturating_sub(1));
    let pad_x = (20.0 * d).round().min(vault.w * 0.05);
    let gap = (5.0 * d).round();
    let total_w = (vault.w - pad_x * 2.0).max(160.0);
    let slot_w = (total_w - gap * (STUDIO_SCENE_SLOT_COUNT - 1) as f32) / STUDIO_SCENE_SLOT_COUNT as f32;
    UiRect::new(
        vault.x + pad_x + i as f32 * (slot_w + gap),
        vault.y + (128.0 * d).round(),
        slot_w,
        (26.0 * d).round(),
    )
}

pub fn vault_scene_slot_rect(vault: UiRect, slot_idx: usize) -> UiRect {
    vault_scene_slot_rect_dpi(vault, slot_idx, infer_vault_dpi(vault))
}

pub fn vault_row_rect_dpi(vault: UiRect, visible_row: usize, dpi: f32) -> UiRect {
    let d = dpi.clamp(1.0, 4.0);
    let pad_x = (20.0 * d).round().min(vault.w * 0.05);
    let pitch = (40.0 * d).round();
    UiRect::new(
        vault.x + pad_x,
        vault.y + (168.0 * d).round() + visible_row as f32 * pitch,
        (vault.w - pad_x * 2.0).max(80.0),
        (36.0 * d).round(),
    )
}

pub fn vault_row_rect(vault: UiRect, visible_row: usize) -> UiRect {
    vault_row_rect_dpi(vault, visible_row, infer_vault_dpi(vault))
}

pub fn vault_row_star_rect(row: UiRect) -> UiRect {
    let sz = (row.h - 8.0).clamp(20.0, 36.0);
    UiRect::new(row.x + 6.0, row.y + (row.h - sz) * 0.5, sz, sz)
}

pub fn vault_visible_row_count_dpi(vault: UiRect, dpi: f32) -> usize {
    let d = dpi.clamp(1.0, 4.0);
    let pitch = (40.0 * d).round();
    let footer_h = (34.0 * d).round();
    let avail = (vault.bottom() - footer_h) - (vault.y + (168.0 * d).round());
    (avail / pitch).floor().max(1.0) as usize
}

pub fn vault_visible_row_count(vault: UiRect) -> usize {
    vault_visible_row_count_dpi(vault, infer_vault_dpi(vault))
}

pub fn tuning_param_slider_rect_dpi(drawer: UiRect, index: usize, dpi: f32) -> UiRect {
    let d = dpi.clamp(1.0, 4.0);
    let pad_x = (18.0 * d).round();
    let y = drawer.y + ((102.0 + index as f32 * 50.0) * d).round();
    UiRect::new(
        drawer.x + pad_x,
        y,
        (drawer.w - pad_x * 2.0).max(40.0),
        (6.0 * d).round().max(6.0),
    )
}

pub fn tuning_param_slider_rect(drawer: UiRect, index: usize) -> UiRect {
    let dpi = if drawer.w > 400.0 && drawer.h > 420.0 {
        (drawer.w / 340.0).clamp(1.0, 4.0)
    } else {
        1.0
    };
    tuning_param_slider_rect_dpi(drawer, index, dpi)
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
    let bottom_drawer = studio_layout.tuning_drawer_rect.filter(|tr| tr.y > h * 0.55);
    let safe_bottom = bottom_drawer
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
    fn bespoke_faceplate_pill_unlocks_only_eight_bespoke_units() {
        let unlocked: Vec<&str> = PRESET_CATALOG
            .iter()
            .filter(|p| sonora_render::has_bespoke_faceplate_2d(p.id))
            .map(|p| p.id)
            .collect();
        assert_eq!(
            unlocked,
            vec![
                "hw-ta-e2000",
                "hw-seq-711",
                "car-pioneer-p99rs",
                "car-alpine-cda9887",
                "sansui-se9-servo",
                "technics-sh8066-touch",
                "klark-dn60-rt60",
                "hw-ta-n77",
            ]
        );
    }
}
