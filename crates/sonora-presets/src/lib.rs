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
            default: 1.05,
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

const SHADER_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "anisotropy",
        label: "Anisotropy",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.78,
            step: 0.02,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "palette",
        label: "Palette",
        kind: PresetParamKind::ChoiceEnum {
            options: &["Cyan/Coral", "Champagne", "Amber VFD"],
            default_index: 0,
        },
    },
];

const DECK_BOUNDS: SceneAabb = SceneAabb::new(Vec3::new(-1.5, -0.8, -1.5), Vec3::new(1.5, 0.8, 1.5));

pub const PRESET_CATALOG: &[PresetMetadata] = &[
    PresetMetadata {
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
            yaw_rad: 0.34,   // ~19.5° hero 3/4 view showing bevels & rosewood cheek
            pitch_rad: -0.22, // ~-12.6° elevated studio tripod
            distance: 0.78,
            fov_y_rad: 0.628_318_55, // 36°
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: DECK_PARAMS,
    },
    PresetMetadata {
        id: "sony-es-ta-e9000",
        title: "Sony ES Reference Deck",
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
    },
    PresetMetadata {
        id: "car-pioneer-oel-p99",
        title: "Pioneer OEL Headunit",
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
    },
    PresetMetadata {
        id: "lab-tektronix-crt",
        title: "Tektronix CRT Scope",
        subtitle: "512x256 P31 Phosphor Persistence & XY Vectorscope",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::CrtPhosphorScope,
        glb_path: Some("assets/models/sony_es_reference_deck.glb"),
        material_set: "dark_nextel_enamel",
        tripod: TripodPose {
            target: Vec3::new(-0.02, 0.01, 0.0),
            yaw_rad: 0.14,
            pitch_rad: -0.12,
            distance: 0.68,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: DECK_PARAMS,
    },
    PresetMetadata {
        id: "optics-cqt-orrery",
        title: "CQT Harmonic Orrery",
        subtitle: "84-Bin Constant-Q Pitch-Class Phase Ring",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::Procedural3d,
        display_kind: HardwareDisplayKind::VfdCyanCoral,
        glb_path: Some("assets/models/f3_diagnostic_showcase.glb"),
        material_set: "champagne_es_aluminum",
        tripod: TripodPose {
            target: Vec3::ZERO,
            yaw_rad: 0.42,
            pitch_rad: -0.26,
            distance: 0.85,
            fov_y_rad: 0.663_225_1,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: SHADER_PARAMS,
    },
    PresetMetadata {
        id: "kinetic-ferrofluid-stage",
        title: "Kinetic Ferrofluid Stage",
        subtitle: "Low-Latency Transient Crown & Magnetic Plinth",
        realm: VisualRealm::KineticPhysics,
        engine: SceneEngineKind::Procedural3d,
        display_kind: HardwareDisplayKind::OelDotMatrix,
        glb_path: Some("assets/models/f3_diagnostic_showcase.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::ZERO,
            yaw_rad: -0.35,
            pitch_rad: -0.28,
            distance: 0.88,
            fov_y_rad: 0.663_225_1,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: SHADER_PARAMS,
    },
    PresetMetadata {
        id: "soundart-concrete-monolith",
        title: "Concrete Sound Monolith",
        subtitle: "Board-Formed Acoustic Chamber & Spectral Relief",
        realm: VisualRealm::SoundArt,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCyanCoral,
        glb_path: Some("assets/models/f3_diagnostic_showcase.glb"),
        material_set: "board_formed_concrete",
        tripod: TripodPose {
            target: Vec3::ZERO,
            yaw_rad: 0.52,
            pitch_rad: -0.20,
            distance: 0.90,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: DECK_PARAMS,
    },
    PresetMetadata {
        id: "shader-anisotropic-prism",
        title: "Anisotropic Caustic Prism",
        subtitle: "Split-Sum IBL Dispersion & Brushed Foil Shader",
        realm: VisualRealm::OpticalShaders,
        engine: SceneEngineKind::OpticalShader,
        display_kind: HardwareDisplayKind::CrtPhosphorScope,
        glb_path: Some("assets/models/f3_diagnostic_showcase.glb"),
        material_set: "woven_fr4_pcb",
        tripod: TripodPose {
            target: Vec3::ZERO,
            yaw_rad: -0.22,
            pitch_rad: -0.24,
            distance: 0.82,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: SHADER_PARAMS,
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

    #[test]
    fn catalog_covers_all_7_visual_realms() {
        for realm in VisualRealm::ALL {
            assert!(
                !presets_in_realm(realm).is_empty(),
                "missing preset for realm {:?}",
                realm
            );
        }
        assert!(find_preset_by_id("f3-diagnostic-pbr").is_some());
    }
}
