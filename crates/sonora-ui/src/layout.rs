use sonora_core::{
    fin0, sanitize_signed_zero_eps, EqOverlayMode, HardwareDisplayKind, PresetMetadata,
    SoundfieldVenue, StudioPlinthProfile, VisualRealm,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::QualityProfile;

pub const TALLY_PEAK_CLIP_DBTP: f32 = -0.3;
pub const GALLERY_IDLE_HIDE_SEC: f32 = 2.2;
pub const CALLOUT_FADE_DURATION_SEC: f32 = 0.550;
pub const PRESET_DISSOLVE_DURATION_SEC: f32 = 0.120;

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

/// Display technology category filter pills inside the `Ctrl+K` 75-Preset Vault.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum VaultTechFilter {
    #[default]
    All,
    Vfd,
    Oel,
    Led,
    Crt,
    Thermal,
    Hdr,
}

impl VaultTechFilter {
    pub const ALL: [Self; 7] = [
        Self::All,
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
            Self::All => Self::Vfd,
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
        | HardwareDisplayKind::MasteringMultibandCorrelometer => VaultTechFilter::Led,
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
        | HardwareDisplayKind::RtaTungsten48Tube => VaultTechFilter::Vfd,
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

/// Instantaneous case-insensitive fuzzy search across all 75 presets by ID, title,
/// subtitle, realm, wave tag, or display tech.
pub fn filter_vault_presets(query: &str, filter: VaultTechFilter) -> Vec<usize> {
    let q = query.trim().to_ascii_lowercase();
    let tokens: Vec<&str> = q.split_whitespace().collect();
    let mut scored: Vec<(i32, usize)> = Vec::with_capacity(PRESET_CATALOG.len());

    for (idx, preset) in PRESET_CATALOG.iter().enumerate() {
        let tech = classify_preset_display_tech(preset);
        if filter != VaultTechFilter::All && tech != filter {
            continue;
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

/// Complete Studio UI overlay state.
#[derive(Clone, Debug)]
pub struct StudioUiState {
    pub preset_id: String,
    pub preset_index: usize,
    pub preset_title: String,
    pub preset_realm: VisualRealm,
    pub audio_device_label: String,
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
    pub tuning_open: bool,
    pub dsp_drawer_open: bool,
    pub dsp_venue: SoundfieldVenue,
    pub dsp_dbfb_enabled: bool,
    pub dsp_graphic_eq_db: [f32; 10],
    pub tuning_params: Vec<(String, String, f32)>,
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
            audio_device_label: "Synthetic Mastering Mix".into(),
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
            tuning_open: false,
            dsp_drawer_open: false,
            dsp_venue: SoundfieldVenue::Bypass,
            dsp_dbfb_enabled: false,
            dsp_graphic_eq_db: [0.0; 10],
            tuning_params: Vec::new(),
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
        self.is_vault_open() || self.tuning_open || self.dsp_drawer_open
    }

    pub fn open_vault(&mut self) {
        self.vault_open = true;
        self.atlas_open = false;
        self.vault_selected_row = 0;
        self.vault_scroll_offset = 0;
        self.notify_pointer_activity();
    }

    pub fn close_all_drawers(&mut self) {
        self.vault_open = false;
        self.atlas_open = false;
        self.tuning_open = false;
        self.dsp_drawer_open = false;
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
        let matches = filter_vault_presets(&self.vault_query, self.vault_filter);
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
        let matches = filter_vault_presets(&self.vault_query, self.vault_filter);
        matches
            .get(self.vault_selected_row)
            .copied()
            .or_else(|| matches.first().copied())
    }

    pub fn trigger_preset_dissolve(&mut self) {
        self.preset_dissolve_rem_sec = PRESET_DISSOLVE_DURATION_SEC;
    }

    /// Advances the `2.2s` gallery-stage auto-hide fade (`< 90 ms` wake), `120 ms` optical
    /// cross-dissolve, and `550 ms` diegetic 3D control callout release fade.
    pub fn tick_ui(&mut self, dt_sec: f32) {
        let dt = fin0(dt_sec).clamp(0.0, 0.25);

        if self.has_open_drawer() || self.control_hovered_or_dragged {
            self.pointer_idle_sec = 0.0;
            let wake_alpha = 1.0 - (-dt * 52.0).exp();
            self.bar_opacity = (self.bar_opacity + (1.0 - self.bar_opacity) * wake_alpha).clamp(0.0, 1.0);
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

/// Non-overlapping computed geometry for the Precision Noir Swiss Telemetry Strip,
/// centered `Ctrl+K` 75-Preset Vault, and bottom-third frosted-glass decks.
#[derive(Clone, Debug)]
pub struct StudioLayout {
    pub top_bar_bounds: UiRect,
    pub preset_selector_rect: UiRect,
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
    pub realm_tabs: [UiRect; 7],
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

    let (
        top_bar_bounds,
        dsp_safety_badge_rect,
        preset_selector_rect,
        lufs_cell_rect,
        dbtp_cell_rect,
        plinth_cell_rect,
        vault_btn_rect,
        tune_btn_rect,
        dsp_btn_rect,
        telemetry_readout_rect,
        visible_bar_cells,
    ) = if w < 960.0 {
        // Compact 2-row narrow/mobile layout with priority elision (0 overlaps, 0 clipping)
        let pad = 6.0_f32;
        let gap = 4.0_f32;
        let row_h = 24.0_f32;
        let inner_w = (w - pad * 2.0).max(200.0);

        let y0 = pad;
        let y1 = y0 + row_h + gap;
        let bar_h = y1 + row_h + pad;

        let tally_w = ((inner_w - gap) * 0.43).max(96.0);
        let preset_w = (inner_w - gap - tally_w).max(96.0);
        let r_tally = UiRect::new(pad, y0, tally_w, row_h);
        let r_preset = UiRect::new(r_tally.right() + gap, y0, preset_w, row_h);

        let dbtp_w = ((inner_w - gap * 2.0) * 0.30).max(76.0);
        let vault_w = ((inner_w - gap * 2.0) * 0.35).max(86.0);
        let tune_w = (inner_w - gap * 2.0 - dbtp_w - vault_w).max(86.0);
        let r_dbtp = UiRect::new(pad, y1, dbtp_w, row_h);
        let r_vault = UiRect::new(r_dbtp.right() + gap, y1, vault_w, row_h);
        let r_tune = UiRect::new(r_vault.right() + gap, y1, tune_w, row_h);

        (
            UiRect::new(0.0, 0.0, w, bar_h),
            r_tally,
            r_preset,
            None,
            r_dbtp,
            None,
            r_vault,
            r_tune,
            None,
            zero,
            vec![r_tally, r_preset, r_dbtp, r_vault, r_tune],
        )
    } else {
        // Precision Noir single-datum Swiss Telemetry Strip (`38 px`, centered datum grid on 32:9)
        let bar_h = 38.0_f32;
        let row_h = 26.0_f32;
        let y = (bar_h - row_h) * 0.5;
        let gap = 2.0_f32;
        let pad_x = 14.0_f32;

        let grid_w = (w - pad_x * 2.0).min(2320.0);
        let start_x = ((w - grid_w) * 0.5).max(pad_x);

        let show_lufs = w >= 1100.0;
        let show_plinth = w >= 1180.0;
        let show_dsp_btn = w >= 1060.0;
        let show_perf = w >= 1360.0;

        let w_tally = 152.0_f32;
        let w_lufs = if show_lufs { 126.0_f32 } else { 0.0 };
        let w_dbtp = 114.0_f32;
        let w_plinth = if show_plinth { 96.0_f32 } else { 0.0 };
        let w_vault = 138.0_f32;
        let w_tune = 136.0_f32;
        let w_dsp_btn = if show_dsp_btn { 82.0_f32 } else { 0.0 };
        let w_perf = if show_perf { 150.0_f32 } else { 0.0 };

        let slot_count = 5
            + usize::from(show_lufs)
            + usize::from(show_plinth)
            + usize::from(show_dsp_btn)
            + usize::from(show_perf);
        let fixed_sum = w_tally + w_lufs + w_dbtp + w_plinth + w_vault + w_tune + w_dsp_btn + w_perf;
        let total_gaps = gap * (slot_count.saturating_sub(1) as f32);
        let w_preset = (grid_w - fixed_sum - total_gaps).max(160.0);

        let mut x = start_x;
        let mut cells = Vec::with_capacity(slot_count);

        let r_tally = UiRect::new(x, y, w_tally, row_h);
        cells.push(r_tally);
        x = r_tally.right() + gap;

        let r_preset = UiRect::new(x, y, w_preset, row_h);
        cells.push(r_preset);
        x = r_preset.right() + gap;

        let r_lufs = show_lufs.then(|| {
            let r = UiRect::new(x, y, w_lufs, row_h);
            cells.push(r);
            x = r.right() + gap;
            r
        });

        let r_dbtp = UiRect::new(x, y, w_dbtp, row_h);
        cells.push(r_dbtp);
        x = r_dbtp.right() + gap;

        let r_plinth = show_plinth.then(|| {
            let r = UiRect::new(x, y, w_plinth, row_h);
            cells.push(r);
            x = r.right() + gap;
            r
        });

        let r_vault = UiRect::new(x, y, w_vault, row_h);
        cells.push(r_vault);
        x = r_vault.right() + gap;

        let r_tune = UiRect::new(x, y, w_tune, row_h);
        cells.push(r_tune);
        x = r_tune.right() + gap;

        let r_dsp_btn = show_dsp_btn.then(|| {
            let r = UiRect::new(x, y, w_dsp_btn, row_h);
            cells.push(r);
            x = r.right() + gap;
            r
        });

        let r_perf = if show_perf {
            let r = UiRect::new(x, y, w_perf, row_h);
            cells.push(r);
            r
        } else {
            zero
        };

        (
            UiRect::new(0.0, 0.0, w, bar_h),
            r_tally,
            r_preset,
            r_lufs,
            r_dbtp,
            r_plinth,
            r_vault,
            r_tune,
            r_dsp_btn,
            r_perf,
            cells,
        )
    };

    // Bottom-third frosted-glass deck (`Shift+A` Parameter Strip or `E` Mastering DSP Drawer)
    let tuning_drawer_rect = if state.tuning_open || state.dsp_drawer_open {
        let deck_w = (w - 24.0).min(960.0);
        let deck_h = (h * 0.24).clamp(152.0, 204.0);
        let deck_x = (w - deck_w) * 0.5;
        let deck_y = (h - 14.0 - deck_h).max(top_bar_bounds.bottom() + 14.0);
        Some(UiRect::new(deck_x, deck_y, deck_w, deck_h))
    } else {
        None
    };

    // Centered `Ctrl+K` 75-Preset Vault smoked-glass drawer (strictly non-overlapping with bar & bottom deck)
    let atlas_drawer_rect = if state.is_vault_open() {
        let vault_w = (w - 24.0).min(880.0);
        let vault_x = (w - vault_w) * 0.5;
        let vault_y = top_bar_bounds.bottom() + 14.0;
        let bottom_limit = tuning_drawer_rect
            .map(|tr| tr.y - 12.0)
            .unwrap_or(h - 24.0);
        let vault_h = (bottom_limit - vault_y).clamp(120.0, 520.0);
        Some(UiRect::new(vault_x, vault_y, vault_w, vault_h))
    } else {
        None
    };

    let realm_tabs = if let Some(vr) = atlas_drawer_rect {
        let pad_x = 20.0_f32;
        let tab_gap = 6.0_f32;
        let tab_w = ((vr.w - pad_x * 2.0 - tab_gap * 6.0) / 7.0).max(24.0);
        let tab_y = vr.y + 84.0;
        std::array::from_fn(|i| {
            UiRect::new(vr.x + pad_x + i as f32 * (tab_w + tab_gap), tab_y, tab_w, 24.0)
        })
    } else {
        [zero; 7]
    };

    StudioLayout {
        top_bar_bounds,
        preset_selector_rect,
        audio_io_rect: plinth_cell_rect.unwrap_or(zero),
        dsp_safety_badge_rect,
        eq_overlay_btn_rect: dsp_btn_rect.unwrap_or(zero),
        quality_selector_rect: lufs_cell_rect.unwrap_or(zero),
        reset_tripod_rect: dbtp_cell_rect,
        telemetry_readout_rect,
        lufs_cell_rect,
        dbtp_cell_rect,
        plinth_cell_rect,
        vault_btn_rect,
        tune_btn_rect,
        dsp_btn_rect,
        visible_bar_cells,
        atlas_drawer_rect,
        tuning_drawer_rect,
        realm_tabs,
    }
}

pub fn vault_search_rect(vault: UiRect) -> UiRect {
    UiRect::new(vault.x + 20.0, vault.y + 44.0, (vault.w - 40.0).max(80.0), 30.0)
}

pub fn vault_row_rect(vault: UiRect, visible_row: usize) -> UiRect {
    UiRect::new(
        vault.x + 20.0,
        vault.y + 120.0 + visible_row as f32 * 32.0,
        (vault.w - 40.0).max(80.0),
        29.0,
    )
}

pub fn vault_visible_row_count(vault: UiRect) -> usize {
    let avail = (vault.bottom() - 28.0) - (vault.y + 120.0);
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
    UiRect::new(drawer.x + 20.0, drawer.y + 42.0, 160.0_f32.min(drawer.w - 40.0), 26.0)
}

pub const DSP_DRAWER_VENUES: [SoundfieldVenue; 6] = [
    SoundfieldVenue::Bypass,
    SoundfieldVenue::Hall1,
    SoundfieldVenue::OperaHouse,
    SoundfieldVenue::JazzClub,
    SoundfieldVenue::Church,
    SoundfieldVenue::Studio,
];

pub fn dsp_venue_pill_rect(drawer: UiRect, idx: usize) -> Option<UiRect> {
    if drawer.w < 680.0 || idx >= DSP_DRAWER_VENUES.len() {
        return None;
    }
    let start_x = drawer.x + 196.0;
    let gap = 6.0_f32;
    let avail = (drawer.right() - 20.0 - start_x).max(0.0);
    let pill_w = ((avail - gap * 5.0) / 6.0).max(52.0);
    Some(UiRect::new(
        start_x + idx as f32 * (pill_w + gap),
        drawer.y + 42.0,
        pill_w,
        26.0,
    ))
}

pub fn dsp_eq_band_rect(drawer: UiRect, band: usize) -> UiRect {
    let pad_x = 20.0_f32;
    let gap = 8.0_f32;
    let usable_w = (drawer.w - pad_x * 2.0 - gap * 9.0).max(100.0);
    let bw = usable_w / 10.0;
    let top_y = drawer.y + 84.0;
    let h = (drawer.bottom() - 28.0 - top_y).max(32.0);
    UiRect::new(drawer.x + pad_x + band.min(9) as f32 * (bw + gap), top_y, bw, h)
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
            (false, false, false),
            (true, false, false),
            (false, true, false),
            (false, false, true),
            (true, true, false),
            (true, false, true),
        ];

        for (w, h) in viewports {
            for (vault_open, tuning_open, dsp_drawer_open) in states {
                let st = StudioUiState {
                    vault_open,
                    tuning_open,
                    dsp_drawer_open,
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
                }
                if let (Some(vr), Some(tr)) = (layout.atlas_drawer_rect, layout.tuning_drawer_rect) {
                    assert!(!vr.intersects(tr), "vault and bottom deck overlap at {w}x{h}: {vr:?} vs {tr:?}");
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

        let mut st = StudioUiState::default();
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
        assert_eq!(all.len(), 75);
        for f in VaultTechFilter::ALL.into_iter().skip(1) {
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
}
