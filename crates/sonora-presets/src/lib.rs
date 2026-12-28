use glam::Vec3;
use sonora_core::{
    HardwareDisplayKind, PresetMetadata, PresetParamDescriptor, PresetParamKind, SceneAabb,
    SceneEngineKind, TripodPose, VisualRealm,
};

const DECK_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "exposure",
        label: "Exposure",
        kind: PresetParamKind::FloatSlider {
            min: 0.5,
            max: 2.0,
            default: 1.08,
            step: 0.05,
            unit: "EV",
        },
    },
    PresetParamDescriptor {
        id: "bloom",
        label: "Bloom",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.5,
            default: 0.42,
            step: 0.02,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "vfd_ghost",
        label: "Anode Ghost",
        kind: PresetParamKind::Toggle { default: true },
    },
];

const SANCTUARY_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "exposure",
        label: "Exposure",
        kind: PresetParamKind::FloatSlider {
            min: 0.5,
            max: 2.0,
            default: 1.18,
            step: 0.05,
            unit: "EV",
        },
    },
    PresetParamDescriptor {
        id: "sun_warmth",
        label: "Color Temp",
        kind: PresetParamKind::FloatSlider {
            min: 3400.0,
            max: 4800.0,
            default: 4100.0,
            step: 100.0,
            unit: "K",
        },
    },
];

const METER_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "rta_tilt",
        label: "RTA Tilt",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 6.0,
            default: 4.5,
            step: 0.5,
            unit: "dB/oct",
        },
    },
    PresetParamDescriptor {
        id: "peak_hold",
        label: "Peak Hold",
        kind: PresetParamKind::Toggle { default: true },
    },
];

const DECK_BOUNDS: SceneAabb = SceneAabb::new(Vec3::new(-1.5, -0.8, -1.5), Vec3::new(1.5, 0.8, 1.5));
const SANCTUARY_BOUNDS: SceneAabb =
    SceneAabb::new(Vec3::new(-4.4, -0.1, -6.8), Vec3::new(4.2, 4.4, 5.2));

/// The 3 Golden Nominal-GPU Archetype preset IDs verified in Stage F4.
pub const F4_GOLDEN_IDS: [&str; 3] = [
    "hw-str-d2020",
    "cin3d-brutalist-sanctuary",
    "minimeters-quad",
];

/// Wave 01 Sony multi-band VFD spectrum preamps and receivers.
pub const WAVE01_SONY_IDS: [&str; 4] = [
    "hw-ta-e1000",
    "hw-ta-e2000",
    "hw-sony-str-d1011s",
    "hw-str-av850",
];

/// Diagnostic showcase kept available strictly for Stage F3's verification test harness.
/// Intentionally excluded from the user-facing `PRESET_CATALOG`.
pub const F3_DIAGNOSTIC_PRESET: PresetMetadata = PresetMetadata {
    id: "f3-diagnostic-pbr",
    title: "F3 Diagnostic ES Showcase",
    subtitle: "Anisotropic Champagne Metal + Clearcoat Rosewood + VFD",
    realm: VisualRealm::SonyEsHeritage,
    engine: SceneEngineKind::GlbHardwareDeck,
    display_kind: HardwareDisplayKind::VfdCyanCoral,
    glb_path: Some("assets/models/f3_diagnostic_showcase.glb"),
    material_set: "champagne_es_aluminum",
    tripod: TripodPose {
        target: Vec3::new(0.0, -0.004, -0.02),
        yaw_rad: 0.34,
        pitch_rad: -0.22,
        distance: 0.78,
        fov_y_rad: 0.628_318_55,
        near: 0.02,
        far: 40.0,
    },
    bounds: DECK_BOUNDS,
    params: DECK_PARAMS,
};

/// Diagnostic placeholder ES deck kept strictly for Stage F3 verification tests.
pub const F3_DIAGNOSTIC_ES_PRESET: PresetMetadata = PresetMetadata {
    id: "sony-es-ta-e9000",
    title: "Sony ES Reference Deck (Diagnostic)",
    subtitle: "TA-E9000 / SEQ-333ES Champagne VFD Mastering Console",
    realm: VisualRealm::SonyEsHeritage,
    engine: SceneEngineKind::GlbHardwareDeck,
    display_kind: HardwareDisplayKind::VfdCyanCoral,
    glb_path: Some("assets/models/sony_es_reference_deck.glb"),
    material_set: "champagne_es_aluminum",
    tripod: TripodPose {
        target: Vec3::new(0.0, 0.0, 0.0),
        yaw_rad: 0.24,
        pitch_rad: -0.18,
        distance: 0.74,
        fov_y_rad: 0.628_318_55,
        near: 0.02,
        far: 40.0,
    },
    bounds: DECK_BOUNDS,
    params: DECK_PARAMS,
};

/// Diagnostic placeholder OEL headunit kept strictly for Stage F3 verification tests.
pub const F3_DIAGNOSTIC_CAR_PRESET: PresetMetadata = PresetMetadata {
    id: "car-pioneer-oel-p99",
    title: "Pioneer OEL Headunit (Diagnostic)",
    subtitle: "256x64 Integer Dot-Matrix OEL + Brushed Satin Fascia",
    realm: VisualRealm::CarAudioOel,
    engine: SceneEngineKind::GlbHardwareDeck,
    display_kind: HardwareDisplayKind::OelDotMatrix,
    glb_path: Some("assets/models/car_oel_headunit.glb"),
    material_set: "satin_black_hairline_aluminum",
    tripod: TripodPose {
        target: Vec3::new(0.0, 0.0, 0.0),
        yaw_rad: -0.26,
        pitch_rad: -0.14,
        distance: 0.34,
        fov_y_rad: 0.628_318_55,
        near: 0.01,
        far: 20.0,
    },
    bounds: DECK_BOUNDS,
    params: DECK_PARAMS,
};

/// User-facing preset catalog containing exclusively bespoke scenes and real hardware decks (7 active).
pub const PRESET_CATALOG: &[PresetMetadata] = &[
    PresetMetadata {
        id: "hw-str-d2020",
        title: "Sony STR-D2020 Control Center",
        subtitle: "1990 Charcoal Aluminum Fascia · 7-Band VFD · Raycast DSP",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdStrD2020,
        glb_path: Some("assets/models/hw-str-d2020.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.008, -0.015),
            yaw_rad: 0.20,
            pitch_rad: -0.14,
            distance: 0.68,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: DECK_PARAMS,
    },
    PresetMetadata {
        id: "cin3d-brutalist-sanctuary",
        title: "Brutalist Light Sanctuary",
        subtitle: "Tadao Ando Board-Formed Concrete · 7 Sunbeams · 3,000 Motes",
        realm: VisualRealm::SoundArt,
        engine: SceneEngineKind::BrutalistSanctuary3d,
        display_kind: HardwareDisplayKind::None,
        glb_path: Some("assets/models/cin3d-brutalist-sanctuary.glb"),
        material_set: "board_formed_concrete",
        tripod: TripodPose {
            target: Vec3::new(-0.85, 1.55, -2.50),
            yaw_rad: 0.28,
            pitch_rad: 0.04,
            distance: 6.10,
            fov_y_rad: 0.785_398_2, // 45° architectural lens
            near: 0.05,
            far: 80.0,
        },
        bounds: SANCTUARY_BOUNDS,
        params: SANCTUARY_PARAMS,
    },
    PresetMetadata {
        id: "minimeters-quad",
        title: "MiniMeters CNC Bridge",
        subtitle: "22° Brushed-Obsidian Meter Bridge · M/S · Wave · RTA · BS.1770-4",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::MiniMetersQuad,
        glb_path: Some("assets/models/minimeters-quad.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.008, 0.012),
            yaw_rad: 0.14,
            pitch_rad: -0.34,
            distance: 0.54,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: METER_PARAMS,
    },
    PresetMetadata {
        id: "hw-ta-e1000",
        title: "Sony TA-E1000ESD Preamp",
        subtitle: "1989 Satin-Black ES + Rosewood · 10-Band RTA & D.R.C. Curve VFD",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdTaE1000Esd,
        glb_path: Some("assets/models/hw-ta-e1000.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.006, -0.015),
            yaw_rad: 0.22,
            pitch_rad: -0.14,
            distance: 0.74,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: DECK_PARAMS,
    },
    PresetMetadata {
        id: "hw-ta-e2000",
        title: "Sony TA-E2000ESD Preamp",
        subtitle: "1992 Champagne ES + Rosewood · 10-Band RTA + 3-Band EQ Spline VFD",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdTaE2000Esd,
        glb_path: Some("assets/models/hw-ta-e2000.glb"),
        material_set: "champagne_es_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.006, -0.012),
            yaw_rad: 0.20,
            pitch_rad: -0.13,
            distance: 0.74,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: DECK_PARAMS,
    },
    PresetMetadata {
        id: "hw-sony-str-d1011s",
        title: "Sony STR-D1011S Receiver",
        subtitle: "1993 Charcoal Hi-Fi · 9-Band VFD · DBFB & Pro Logic Readout",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdStrD1011S,
        glb_path: Some("assets/models/hw-sony-str-d1011s.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.008, -0.014),
            yaw_rad: 0.20,
            pitch_rad: -0.14,
            distance: 0.68,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: DECK_PARAMS,
    },
    PresetMetadata {
        id: "hw-str-av850",
        title: "Sony STR-AV850 Receiver",
        subtitle: "1987 Architectural Grid · 7-Band VFD · Legato Linear Ladder",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdStrAv850,
        glb_path: Some("assets/models/hw-str-av850.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.008, -0.012),
            yaw_rad: 0.18,
            pitch_rad: -0.13,
            distance: 0.66,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: DECK_PARAMS,
    },
];

pub fn presets_in_realm(realm: VisualRealm) -> Vec<&'static PresetMetadata> {
    PRESET_CATALOG.iter().filter(|p| p.realm == realm).collect()
}

pub fn find_preset_by_id(id: &str) -> Option<&'static PresetMetadata> {
    PRESET_CATALOG.iter().find(|p| p.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn catalog_exposes_seven_bespoke_presets_without_diagnostic_placeholders() {
        assert_eq!(PRESET_CATALOG.len(), 7, "expected 7 active bespoke presets");
        for id in F4_GOLDEN_IDS {
            assert!(
                find_preset_by_id(id).is_some(),
                "missing golden F4 preset {id}"
            );
        }
        for id in WAVE01_SONY_IDS {
            assert!(
                find_preset_by_id(id).is_some(),
                "missing Wave 01 Sony preset {id}"
            );
        }
        for diag_id in ["f3-diagnostic-pbr", "sony-es-ta-e9000", "car-pioneer-oel-p99"] {
            assert!(
                find_preset_by_id(diag_id).is_none(),
                "diagnostic placeholder {diag_id} must not appear in user-facing PRESET_CATALOG"
            );
        }
        assert_eq!(
            F3_DIAGNOSTIC_PRESET.glb_path,
            Some("assets/models/f3_diagnostic_showcase.glb")
        );
        assert_eq!(
            F3_DIAGNOSTIC_ES_PRESET.glb_path,
            Some("assets/models/sony_es_reference_deck.glb")
        );
        assert_eq!(
            F3_DIAGNOSTIC_CAR_PRESET.glb_path,
            Some("assets/models/car_oel_headunit.glb")
        );

        let mut unique_glbs = HashSet::new();
        for p in PRESET_CATALOG {
            let glb = p.glb_path.expect("bespoke preset must reference a GLB");
            assert!(
                unique_glbs.insert(glb),
                "duplicate GLB reused across user-facing presets: {glb}"
            );
        }
        assert!(!presets_in_realm(VisualRealm::SonyEsHeritage).is_empty());
        assert!(!presets_in_realm(VisualRealm::SoundArt).is_empty());
        assert!(!presets_in_realm(VisualRealm::LabMastering).is_empty());
    }
}
