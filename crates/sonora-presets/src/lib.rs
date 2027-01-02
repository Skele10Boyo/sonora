mod catalog;
mod params_a;
mod params_b;
mod params_c;
mod params_mastering_e;

pub use catalog::PRESET_CATALOG;
pub use params_c::{
    ALPINE_7909_PARAMS, CARROZZERIA_FHP999_PARAMS, PIONEER_P8600_PARAMS, SONY_BLACKPANEL_PARAMS,
};

use params_a::*;
use glam::Vec3;
use sonora_core::{
    TripodPose, FaceplateFamily, FaceplateFinish, HardwareDisplayKind, PresetMetadata,
    SceneEngineKind, VisualRealm,
};

pub const WAVE17A_COHORT_A_IDS: [&str; 23] = [
    "hw-str-d2020",
    "cin3d-brutalist-sanctuary",
    "minimeters-quad",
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
    "car-sony-cdx-m8800",
];

pub const WAVE17B_COHORT_B_IDS: [&str; 22] = [
    "car-sony-mobile-es",
    "car-sony-xe8mk2",
    "car-sony-xplod-m630",
    "car-alpine-cda7930",
    "car-pioneer-deh-p9400mp",
    "car-jvc-kameleon",
    "car-kenwood-kdc",
    "car-eclipse-dsp",
    "car-audiocontrol-eqs",
    "car-jdm-tower",
    "auto8-r34mfd",
    "cin3d-wangan-cockpit",
    "spec-rtsa-dpx",
    "rgb-waveform",
    "tele-sdr-waterfall",
    "harmonic-spiral",
    "tonal-balance",
    "loudness-radar",
    "spectrogram",
    "vectorscope",
    "multiband-correlometer",
    "tonnetz-harmony",
];

pub const F4_GOLDEN_IDS: [&str; 3] = [
    "hw-str-d2020",
    "cin3d-brutalist-sanctuary",
    "minimeters-quad",
];

pub const WAVE01_SONY_IDS: [&str; 4] = [
    "hw-ta-e1000",
    "hw-ta-e2000",
    "hw-sony-str-d1011s",
    "hw-str-av850",
];

pub const WAVE02_SPECTRUM_IDS: [&str; 5] = [
    "hw-seq-333",
    "hw-seq-711",
    "hw-seq-411",
    "hw-sony-mhc-99es",
    "technics-vfd",
];

pub const WAVE03_CAR_IDS: [&str; 4] = [
    "car-sony-xe744",
    "car-sony-xe90mk2",
    "car-alpine-3331",
    "car-pioneer-carrozzeria",
];

pub const WAVE04_CAR_IDS: [&str; 4] = [
    "car-pioneer-oel",
    "car-pioneer-p99rs",
    "car-sony-blackpanel",
    "car-sony-xr-c900",
];

pub const WAVE05_CAR_IDS: [&str; 4] = [
    "car-alpine-7909",
    "car-alpine-cda9887",
    "car-sony-cdx-m8800",
    "car-sony-mobile-es",
];

pub const WAVE06_CAR_IDS: [&str; 4] = [
    "car-sony-xe8mk2",
    "car-sony-xplod-m630",
    "car-alpine-cda7930",
    "car-pioneer-deh-p9400mp",
];

pub const WAVE07_CAR_IDS: [&str; 4] = [
    "car-jvc-kameleon",
    "car-kenwood-kdc",
    "car-eclipse-dsp",
    "car-audiocontrol-eqs",
];

pub const WAVE08_AUTOMOTIVE_IDS: [&str; 3] = [
    "car-jdm-tower",
    "auto8-r34mfd",
    "cin3d-wangan-cockpit",
];

pub const WAVE09_MASTERING_IDS: [&str; 5] = [
    "spec-rtsa-dpx",
    "rgb-waveform",
    "tele-sdr-waterfall",
    "harmonic-spiral",
    "tonal-balance",
];

pub const WAVE10_MASTERING_IDS: [&str; 5] = [
    "loudness-radar",
    "spectrogram",
    "vectorscope",
    "multiband-correlometer",
    "tonnetz-harmony",
];

pub const WAVE11_RTA_IDS: [&str; 6] = [
    "glacier",
    "tungsten",
    "obsidian",
    "prism-silk",
    "dieter",
    "classic-hifi",
];

pub const WAVE12_RTA_IDS: [&str; 5] = [
    "horizon-line",
    "velvet-pulse",
    "blueprint",
    "liquid-silk",
    "ridge-horizon",
];

/// Wave 13 bespoke 3D stereo goniometers, crystal bridge, split waterfall, P31 scope & Solaris.
pub const WAVE13_SCOPE_IDS: [&str; 5] = [
    "polar-stereo",
    "bifrost",
    "stereo-cascade",
    "phosphor-scope",
    "solaris",
];

pub const WAVE14_SCOPE_IDS: [&str; 4] = [
    "deep-current",
    "orbital-halo",
    "ember-glow",
    "melodic-bloom",
];

pub const WAVE15_NDSP_IDS: [&str; 5] = [
    "ndsp-stems",
    "ndsp-waterfall",
    "ndsp-overtones",
    "ndsp-iso226",
    "ndsp-transient",
];

pub const WAVE16_FLAGSHIP_IDS: [&str; 5] = [
    "sony-up897-thermal",
    "sansui-se9-servo",
    "technics-sh8066-touch",
    "klark-dn60-rt60",
    "sony-rolly-kinetic",
];

pub const WAVE20_PHYSICAL_OPTICS_IDS: [&str; 4] = [
    "fluid-matrix-rta",
    "kinetic-flipdot-rta",
    "phys-ultrasonic-levitator",
    "optics-fiber-magiceye",
];

pub const WAVE21_VOXEL_PCB_IDS: [&str; 6] = [
    "voxel-pulse-void",
    "voxel-noir-shadowbox",
    "voxel-horizon-mirror",
    "voxel-crystal-strata",
    "pcb-enig-bus-rta",
    "pcb-kapton-flex-asic",
];

pub const WAVE22_CAUSTIC_NATURE_IDS: [&str; 5] = [
    "caustic-granite-river",
    "caustic-borosilicate-organ",
    "nature-basalt-magma",
    "nature-onyx-vein",
    "nature-biolum-bark",
];

/// Intentionally excluded from the user-facing `PRESET_CATALOG`.
pub const F3_DIAGNOSTIC_PRESET: PresetMetadata = PresetMetadata {
    id: "f3-diagnostic-pbr",
    title: "F3 Diagnostic ES Showcase",
    subtitle: "Anisotropic Champagne Metal + Clearcoat Rosewood + VFD",
    realm: VisualRealm::SonyEsHeritage,
    engine: SceneEngineKind::GlbHardwareDeck,
    display_kind: HardwareDisplayKind::VfdCyanCoral,
    has_physical_faceplate: false,
    has_bespoke_faceplate: false,
    glb_path: None,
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
    has_physical_faceplate: true,
    has_bespoke_faceplate: false,
    glb_path: None,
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
    has_physical_faceplate: true,
    has_bespoke_faceplate: false,
    glb_path: None,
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

/// User-facing preset catalog containing exclusively bespoke scenes and real hardware decks (22 active).

pub fn presets_in_realm(realm: VisualRealm) -> Vec<&'static PresetMetadata> {
    PRESET_CATALOG.iter().filter(|p| p.realm == realm).collect()
}

pub fn find_preset_by_id(id: &str) -> Option<&'static PresetMetadata> {
    PRESET_CATALOG.iter().find(|p| p.id == id)
}


/// Maps any physical-faceplate preset to its authentic 2D front-elevation chassis family & finish.
pub fn preset_faceplate_profile(preset: &PresetMetadata) -> (FaceplateFamily, FaceplateFinish) {
    let (family, finish, _accent) = preset.faceplate_profile();
    (family, finish)
}

/// Selects an authentic companion preset for the Right Bay when Dual-Bay is enabled
/// for the first time or when no right-bay preset has been saved yet.
pub fn default_companion_preset_id(left_id: &str) -> &'static str {
    match left_id {
        "hw-str-d2020" => "hw-seq-711",
        "hw-sony-str-d1011s" => "hw-str-d2020",
        "hw-str-av850" => "hw-seq-411",
        "hw-ta-e1000" => "hw-seq-333",
        "hw-ta-e2000" => "hw-ta-n77",
        "hw-ta-n77" => "hw-ta-e2000",
        "hw-ta-e9000" => "hw-ta-e2000",
        "hw-seq-333" => "hw-ta-n77",
        "hw-seq-711" => "hw-ta-n77",
        "hw-seq-411" => "hw-str-d2020",
        "hw-sony-mhc-99es" => "hw-ta-e9000",
        "technics-vfd" => "technics-sh8066-touch",
        "technics-sh8066-touch" => "sansui-se9-servo",
        "sansui-se9-servo" => "technics-sh8066-touch",
        "sony-up897-thermal" => "klark-dn60-rt60",
        "sony-rolly-kinetic" => "hw-sony-mhc-99es",
        "pcb-enig-bus-rta" => "sony-up897-thermal",
        "pcb-kapton-flex-asic" => "pcb-enig-bus-rta",
        "klark-dn60-rt60" => {
            if find_preset_by_id("vectorscope").is_some() {
                "vectorscope"
            } else {
                "hw-ta-n77"
            }
        }
        "car-sony-xe744" => "car-sony-xr-c900",
        "car-sony-xe90mk2" => "car-sony-xe744",
        "car-alpine-3331" => "car-alpine-cda9887",
        "car-alpine-7909" => "car-alpine-3331",
        "car-pioneer-carrozzeria" => "car-pioneer-p99rs",
        "car-pioneer-oel" => "car-pioneer-p99rs",
        "car-pioneer-p99rs" => "car-alpine-cda9887",
        "car-sony-blackpanel" => "car-sony-xr-c900",
        "car-sony-xr-c900" => "car-pioneer-p99rs",
        "car-alpine-cda9887" => "car-pioneer-p99rs",
        "car-kenwood-kdc" => "car-alpine-cda9887",
        "vectorscope" => "phosphor-scope",
        "phosphor-scope" => "vectorscope",
        "spectrogram" => "loudness-radar",
        "loudness-radar" => "spectrogram",
        _ => "hw-ta-n77",
    }
}

#[cfg(test)]
mod catalog_tests;
