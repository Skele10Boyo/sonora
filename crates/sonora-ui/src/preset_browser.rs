use std::collections::BTreeSet;

use sonora_core::{HardwareDisplayKind, PresetMetadata, STUDIO_SCENE_SLOT_COUNT};
use sonora_presets::PRESET_CATALOG;

use crate::primitives::UiRect;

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
        | HardwareDisplayKind::MasteringLogSpectrogram
        | HardwareDisplayKind::MasteringLoudnessRadar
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
    if dk.is_sony_wave01()
        || matches!(
            dk,
            HardwareDisplayKind::VfdTaE1000Esd
                | HardwareDisplayKind::VfdStrAv850
                | HardwareDisplayKind::VfdStrD1011S
        )
    {
        "W01"
    } else if dk.is_wave02_vfd()
        || matches!(
            dk,
            HardwareDisplayKind::VfdSeq333Es
                | HardwareDisplayKind::VfdSeq711
                | HardwareDisplayKind::VfdSeq411
                | HardwareDisplayKind::VfdTechnicsGe90
                | HardwareDisplayKind::VfdMhc99Es
        )
    {
        "W02"
    } else if dk.is_wave03_car_vfd()
        || matches!(
            dk,
            HardwareDisplayKind::VfdCarSonyXe744
                | HardwareDisplayKind::VfdCarSonyXe90Mk2
                | HardwareDisplayKind::VfdCarAlpine3331
                | HardwareDisplayKind::VfdCarPioneerCarrozzeria
        )
    {
        "W03"
    } else if dk.is_wave04_car_oel()
        || dk == HardwareDisplayKind::OelCarPioneerDehP8600
        || dk == HardwareDisplayKind::OelCarPioneerP99Rs
        || dk == HardwareDisplayKind::VfdCarSonyBlackPanel
        || dk == HardwareDisplayKind::VfdCarSonyXrC900
    {
        "W04"
    } else if dk.is_wave05_car_vfd()
        || matches!(
            dk,
            HardwareDisplayKind::VfdCarAlpine7909Stack | HardwareDisplayKind::OelCarAlpineCda9887
        )
    {
        "W05"
    } else if dk.is_wave06_car_vfd() {
        "W06"
    } else if dk.is_wave07_car_vfd() || dk == HardwareDisplayKind::FlCarKenwoodKdcX969 {
        "W07"
    } else if dk.is_wave08_car_display() {
        "W08"
    } else if dk.is_wave09_mastering_display() {
        "W09"
    } else if dk.is_wave10_mastering_display()
        || matches!(
            dk,
            HardwareDisplayKind::MasteringMsVectorscope
                | HardwareDisplayKind::MasteringLogSpectrogram
                | HardwareDisplayKind::MasteringLoudnessRadar
        )
    {
        "W10"
    } else if dk.is_wave11_rta_sculpture() {
        "W11"
    } else if dk.is_wave12_rta_sculpture() {
        "W12"
    } else if dk.is_wave13_stereo_scope() || dk == HardwareDisplayKind::ScopePhosphorP31 {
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

