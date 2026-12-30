use glam::Vec3;
use sonora_core::{
    FaceplateFamily, FaceplateFinish, HardwareDisplayKind, PresetMetadata,
    PresetParamDescriptor, PresetParamKind, SceneAabb, SceneEngineKind, TripodPose, VisualRealm,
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
    PresetParamDescriptor {
        id: "beam_scatter",
        label: "Beam Scatter",
        kind: PresetParamKind::FloatSlider {
            min: 0.25,
            max: 1.80,
            default: 1.00,
            step: 0.05,
            unit: "x",
        },
    },
];

const MINIMETERS_QUAD_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "rta_tilt_db",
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
        id: "mm_peak_hold_ms",
        label: "Peak Hold",
        kind: PresetParamKind::FloatSlider {
            min: 150.0,
            max: 2000.0,
            default: 750.0,
            step: 50.0,
            unit: "ms",
        },
    },
    PresetParamDescriptor {
        id: "mm_trace_gain",
        label: "Trace Gain",
        kind: PresetParamKind::FloatSlider {
            min: 0.40,
            max: 2.00,
            default: 1.00,
            step: 0.05,
            unit: "x",
        },
    },
];

const COHORT_A_VFD_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "phosphor_core",
        label: "Core Glow",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.38,
            step: 0.02,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "graticule_exc",
        label: "Etched Grid",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.55,
            step: 0.05,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "anode_mesh",
        label: "Anode Mesh",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.35,
            step: 0.05,
            unit: "",
        },
    },
];

const COHORT_A_OEL_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "phosphor_core",
        label: "OEL Core",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.35,
            step: 0.02,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "graticule_exc",
        label: "Etched Grid",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.55,
            step: 0.05,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "scan_contrast",
        label: "Pixel Pitch",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.45,
            step: 0.05,
            unit: "",
        },
    },
];

/// Wave 17A Legacy Cohort A — first 23 presets promoted from legacy exemption to Wave 11+ strict compliance.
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

/// Wave 17B Legacy Cohort B — final 22 presets promoted from legacy exemption to Wave 11+ strict compliance.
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

const METER_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "phosphor_core",
        label: "Core Glow",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.36,
            step: 0.02,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "graticule_exc",
        label: "Etched Grid",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.55,
            step: 0.05,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "rta_tilt",
        label: "RTA Tilt",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 6.0,
            default: 3.0,
            step: 0.25,
            unit: "dB/oct",
        },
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

/// Wave 02 bespoke multi-band VFD graphic equalizers and spectrum stacks.
pub const WAVE02_SPECTRUM_IDS: [&str; 5] = [
    "hw-seq-333",
    "hw-seq-711",
    "hw-seq-411",
    "hw-sony-mhc-99es",
    "technics-vfd",
];

/// Wave 03 golden-era car audio multi-band spectrum equalizers (Group A).
pub const WAVE03_CAR_IDS: [&str; 4] = [
    "car-sony-xe744",
    "car-sony-xe90mk2",
    "car-alpine-3331",
    "car-pioneer-carrozzeria",
];

/// Wave 04 Pioneer OEL dot-matrix & Sony Black-Panel / Mobile ES car spectrum decks (Group B).
pub const WAVE04_CAR_IDS: [&str; 4] = [
    "car-pioneer-oel",
    "car-pioneer-p99rs",
    "car-sony-blackpanel",
    "car-sony-xr-c900",
];

/// Wave 05 Alpine 7909J+3347 stack, Biolite CDA-9887 & Sony Motion Blade / Mobile ES XAV-9500ES.
pub const WAVE05_CAR_IDS: [&str; 4] = [
    "car-alpine-7909",
    "car-alpine-cda9887",
    "car-sony-cdx-m8800",
    "car-sony-mobile-es",
];

/// Wave 06 Sony XE-8MkII/Xplod CDX-M630, Alpine CDA-7930 & Pioneer DEH-P9400MP car spectrum decks.
pub const WAVE06_CAR_IDS: [&str; 4] = [
    "car-sony-xe8mk2",
    "car-sony-xplod-m630",
    "car-alpine-cda7930",
    "car-pioneer-deh-p9400mp",
];

/// Wave 07 JVC El Kameleon, Kenwood eXcelon KDC-X969, Eclipse CD8455 & AudioControl SA-3055/Epicenter.
pub const WAVE07_CAR_IDS: [&str; 4] = [
    "car-jvc-kameleon",
    "car-kenwood-kdc",
    "car-eclipse-dsp",
    "car-audiocontrol-eqs",
];

const WANGAN_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "exposure",
        label: "Exposure",
        kind: PresetParamKind::FloatSlider {
            min: 0.6,
            max: 1.8,
            default: 1.06,
            step: 0.05,
            unit: "EV",
        },
    },
    PresetParamDescriptor {
        id: "sodium_glare",
        label: "Sodium Glare",
        kind: PresetParamKind::FloatSlider {
            min: 0.4,
            max: 1.8,
            default: 1.00,
            step: 0.05,
            unit: "x",
        },
    },
    PresetParamDescriptor {
        id: "phosphor_core",
        label: "VFD Core",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.38,
            step: 0.02,
            unit: "",
        },
    },
];

const WANGAN_COCKPIT_BOUNDS: SceneAabb =
    SceneAabb::new(Vec3::new(-0.38, -0.16, -0.32), Vec3::new(0.38, 0.30, 0.38));

/// Wave 08 1992 JDM Center Tower, 1999 Skyline GT-R R34 Polyphony MFD (DSP RTA), and Wangan Tunnel Cockpit.
pub const WAVE08_AUTOMOTIVE_IDS: [&str; 3] = [
    "car-jdm-tower",
    "auto8-r34mfd",
    "cin3d-wangan-cockpit",
];

/// Wave 09 bespoke 3D mastering bridges, DJ tri-band deck, SDR panadapter, harmonic spiral, and Tektronix RSA5126B DPX.
pub const WAVE09_MASTERING_IDS: [&str; 5] = [
    "spec-rtsa-dpx",
    "rgb-waveform",
    "tele-sdr-waterfall",
    "harmonic-spiral",
    "tonal-balance",
];

/// Wave 10 bespoke 3D loudness radar, logarithmic spectrogram, M/S vectorscope, 8-band correlometer, and Euler Tonnetz.
pub const WAVE10_MASTERING_IDS: [&str; 5] = [
    "loudness-radar",
    "spectrogram",
    "vectorscope",
    "multiband-correlometer",
    "tonnetz-harmony",
];

const GLACIER_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "pink_tilt_db",
        label: "Pink Tilt",
        kind: PresetParamKind::FloatSlider { min: -6.0, max: 9.0, default: 3.5, step: 0.5, unit: "dB/oct" },
    },
    PresetParamDescriptor {
        id: "prism_decay_ms",
        label: "Ballistic Decay",
        kind: PresetParamKind::FloatSlider { min: 60.0, max: 900.0, default: 240.0, step: 20.0, unit: "ms" },
    },
    PresetParamDescriptor {
        id: "peak_hold_ms",
        label: "Peak Hold",
        kind: PresetParamKind::FloatSlider { min: 150.0, max: 2000.0, default: 750.0, step: 50.0, unit: "ms" },
    },
];

const TUNGSTEN_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "filament_bias",
        label: "Filament Bias",
        kind: PresetParamKind::FloatSlider { min: 0.5, max: 1.8, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "cooling_tau_ms",
        label: "Thermal Inertia",
        kind: PresetParamKind::FloatSlider { min: 80.0, max: 900.0, default: 240.0, step: 20.0, unit: "ms" },
    },
    PresetParamDescriptor {
        id: "pink_tilt_db",
        label: "Pink Tilt",
        kind: PresetParamKind::FloatSlider { min: -6.0, max: 9.0, default: 3.0, step: 0.5, unit: "dB/oct" },
    },
];

const OBSIDIAN_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "pink_tilt_db",
        label: "Pink Tilt",
        kind: PresetParamKind::FloatSlider { min: -6.0, max: 9.0, default: 3.5, step: 0.5, unit: "dB/oct" },
    },
    PresetParamDescriptor {
        id: "leq_window_sec",
        label: "Leq Window",
        kind: PresetParamKind::FloatSlider { min: 0.5, max: 8.0, default: 3.0, step: 0.5, unit: "s" },
    },
    PresetParamDescriptor {
        id: "peak_hold_ms",
        label: "Peak Hold",
        kind: PresetParamKind::FloatSlider { min: 150.0, max: 2500.0, default: 900.0, step: 50.0, unit: "ms" },
    },
];

const PRISM_SILK_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "cauchy_dispersion",
        label: "Dispersion",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 2.0, default: 1.0, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "silk_damping",
        label: "Silk Damping",
        kind: PresetParamKind::FloatSlider { min: 0.2, max: 0.96, default: 0.76, step: 0.02, unit: "" },
    },
    PresetParamDescriptor {
        id: "vitrine_bloom",
        label: "Vitrine Bloom",
        kind: PresetParamKind::FloatSlider { min: 0.25, max: 1.8, default: 0.85, step: 0.05, unit: "x" },
    },
];

const DIETER_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "db_range",
        label: "Scale Range",
        kind: PresetParamKind::FloatSlider { min: 24.0, max: 72.0, default: 48.0, step: 6.0, unit: "dB" },
    },
    PresetParamDescriptor {
        id: "led_decay_ms",
        label: "Ballistic Decay",
        kind: PresetParamKind::FloatSlider { min: 60.0, max: 900.0, default: 280.0, step: 20.0, unit: "ms" },
    },
    PresetParamDescriptor {
        id: "peak_hold_ms",
        label: "Peak Hold",
        kind: PresetParamKind::FloatSlider { min: 150.0, max: 2000.0, default: 700.0, step: 50.0, unit: "ms" },
    },
];

const CLASSIC_HIFI_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "vfd_decay_ms",
        label: "Ballistic Decay",
        kind: PresetParamKind::FloatSlider { min: 60.0, max: 900.0, default: 260.0, step: 20.0, unit: "ms" },
    },
    PresetParamDescriptor {
        id: "peak_hold_ms",
        label: "Peak Hold",
        kind: PresetParamKind::FloatSlider { min: 150.0, max: 2000.0, default: 650.0, step: 50.0, unit: "ms" },
    },
    PresetParamDescriptor {
        id: "filament_glow",
        label: "Filament Glow",
        kind: PresetParamKind::FloatSlider { min: 0.0, max: 1.6, default: 0.75, step: 0.05, unit: "x" },
    },
];

/// Wave 11 bespoke 3D RTA sculptures A (glacier, tungsten, obsidian, prism-silk, dieter, classic-hifi).
pub const WAVE11_RTA_IDS: [&str; 6] = [
    "glacier",
    "tungsten",
    "obsidian",
    "prism-silk",
    "dieter",
    "classic-hifi",
];

const HORIZON_LINE_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "ripple_damping",
        label: "Ripple Damping",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.0, default: 0.55, step: 0.05, unit: "" },
    },
    PresetParamDescriptor {
        id: "twilight_shift",
        label: "Twilight Shift",
        kind: PresetParamKind::FloatSlider { min: 0.0, max: 1.0, default: 0.35, step: 0.05, unit: "" },
    },
    PresetParamDescriptor {
        id: "horizon_glow",
        label: "Horizon Glow",
        kind: PresetParamKind::FloatSlider { min: 0.25, max: 2.0, default: 1.0, step: 0.05, unit: "x" },
    },
];

const VELVET_PULSE_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "harmonic_body",
        label: "Harmonic Body",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 1.6, default: 1.0, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "ember_bloom",
        label: "Ember Bloom",
        kind: PresetParamKind::FloatSlider { min: 0.25, max: 2.0, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "needle_decay_ms",
        label: "Needle Decay",
        kind: PresetParamKind::FloatSlider { min: 60.0, max: 600.0, default: 210.0, step: 15.0, unit: "ms" },
    },
];

const BLUEPRINT_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "db_per_div",
        label: "Grid Scale",
        kind: PresetParamKind::FloatSlider { min: 6.0, max: 20.0, default: 10.0, step: 2.0, unit: "dB" },
    },
    PresetParamDescriptor {
        id: "cursor_slew_ms",
        label: "Cursor Slew",
        kind: PresetParamKind::FloatSlider { min: 40.0, max: 500.0, default: 140.0, step: 20.0, unit: "ms" },
    },
    PresetParamDescriptor {
        id: "cyan_exposure",
        label: "Cyan Exposure",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 1.8, default: 1.05, step: 0.05, unit: "EV" },
    },
];

const LIQUID_SILK_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "mercury_viscosity",
        label: "Viscosity",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 0.95, default: 0.52, step: 0.05, unit: "" },
    },
    PresetParamDescriptor {
        id: "surface_tension",
        label: "Surface Tension",
        kind: PresetParamKind::FloatSlider { min: 0.10, max: 1.20, default: 0.65, step: 0.05, unit: "" },
    },
    PresetParamDescriptor {
        id: "rim_accent",
        label: "Rim Accent",
        kind: PresetParamKind::FloatSlider { min: 0.0, max: 1.5, default: 0.65, step: 0.05, unit: "x" },
    },
];

const RIDGE_HORIZON_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "slice_speed",
        label: "Slice Speed",
        kind: PresetParamKind::FloatSlider { min: 0.25, max: 3.0, default: 1.25, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "elevation_gain",
        label: "Elevation Gain",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 1.8, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "depth_perspective",
        label: "Perspective",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 1.4, default: 0.88, step: 0.05, unit: "" },
    },
];

/// Wave 12 bespoke 3D optical, liquid-mercury & isometric RTA sculptures B.
pub const WAVE12_RTA_IDS: [&str; 5] = [
    "horizon-line",
    "velvet-pulse",
    "blueprint",
    "liquid-silk",
    "ridge-horizon",
];

const POLAR_STEREO_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "stage_width",
        label: "Stage Width",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 1.80, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "peak_hold_sec",
        label: "Peak Hold",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 2.50, default: 0.85, step: 0.05, unit: "s" },
    },
    PresetParamDescriptor {
        id: "lobe_gain",
        label: "Lobe Gain",
        kind: PresetParamKind::FloatSlider { min: 0.40, max: 1.80, default: 1.05, step: 0.05, unit: "x" },
    },
];

const BIFROST_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "prism_dispersion",
        label: "Dispersion",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 1.65, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "spine_glow",
        label: "Spine Glow",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 2.00, default: 1.15, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "beam_gain",
        label: "Beam Gain",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 1.80, default: 1.02, step: 0.05, unit: "x" },
    },
];

const STEREO_CASCADE_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "decay_left_ms",
        label: "L Decay",
        kind: PresetParamKind::FloatSlider { min: 50.0, max: 900.0, default: 210.0, step: 10.0, unit: "ms" },
    },
    PresetParamDescriptor {
        id: "decay_right_ms",
        label: "R Decay",
        kind: PresetParamKind::FloatSlider { min: 50.0, max: 900.0, default: 210.0, step: 10.0, unit: "ms" },
    },
    PresetParamDescriptor {
        id: "cascade_elev",
        label: "Elevation",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 1.80, default: 1.05, step: 0.05, unit: "x" },
    },
];

const PHOSPHOR_SCOPE_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "time_div_ms",
        label: "Time/Div",
        kind: PresetParamKind::FloatSlider { min: 0.5, max: 8.0, default: 2.0, step: 0.25, unit: "ms" },
    },
    PresetParamDescriptor {
        id: "volts_gain",
        label: "Volts Gain",
        kind: PresetParamKind::FloatSlider { min: 0.40, max: 2.40, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "xy_vector_mix",
        label: "XY Vector Mode",
        kind: PresetParamKind::FloatSlider { min: 0.0, max: 1.0, default: 0.0, step: 0.05, unit: "" },
    },
];

const SOLARIS_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "flare_gain",
        label: "Flare Gain",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 1.80, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "loop_tension",
        label: "Arc Tension",
        kind: PresetParamKind::FloatSlider { min: 0.20, max: 1.50, default: 0.85, step: 0.05, unit: "" },
    },
    PresetParamDescriptor {
        id: "blackbody_temp",
        label: "Plasma Temp",
        kind: PresetParamKind::FloatSlider { min: 0.55, max: 1.55, default: 1.00, step: 0.05, unit: "" },
    },
];

/// Wave 13 bespoke 3D stereo goniometers, crystal bridge, split waterfall, P31 scope & Solaris.
pub const WAVE13_SCOPE_IDS: [&str; 5] = [
    "polar-stereo",
    "bifrost",
    "stereo-cascade",
    "phosphor-scope",
    "solaris",
];

const DEEP_CURRENT_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "flow_velocity",
        label: "Flow Velocity",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 2.20, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "depth_strata",
        label: "Depth Strata",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 1.80, default: 1.00, step: 0.05, unit: "" },
    },
    PresetParamDescriptor {
        id: "biolum_gain",
        label: "Biolum Gain",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 1.80, default: 1.08, step: 0.05, unit: "x" },
    },
];

const ORBITAL_HALO_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "halo_gain",
        label: "Halo Gain",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 1.75, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "gyro_damping",
        label: "Gyro Damping",
        kind: PresetParamKind::FloatSlider { min: 0.20, max: 1.60, default: 0.85, step: 0.05, unit: "" },
    },
    PresetParamDescriptor {
        id: "stereo_spread",
        label: "Stereo Spread",
        kind: PresetParamKind::FloatSlider { min: 0.40, max: 1.80, default: 1.05, step: 0.05, unit: "x" },
    },
];

const EMBER_GLOW_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "harmonic_drive",
        label: "Harmonic Drive",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 1.75, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "draft_buoyancy",
        label: "Draft Buoyancy",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 2.00, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "spark_flux",
        label: "Spark Flux",
        kind: PresetParamKind::FloatSlider { min: 0.40, max: 2.20, default: 1.15, step: 0.05, unit: "x" },
    },
];

const MELODIC_BLOOM_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "bloom_gain",
        label: "Bloom Gain",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 1.75, default: 1.08, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "iridescence_shift",
        label: "Iridescence",
        kind: PresetParamKind::FloatSlider { min: 0.00, max: 1.50, default: 0.65, step: 0.05, unit: "" },
    },
    PresetParamDescriptor {
        id: "shell_decay_ms",
        label: "Shell Decay",
        kind: PresetParamKind::FloatSlider { min: 60.0, max: 750.0, default: 220.0, step: 10.0, unit: "ms" },
    },
];

/// Wave 14 bespoke 3D stereo soundstage & 84-bin CQT rosette scopes.
pub const WAVE14_SCOPE_IDS: [&str; 4] = [
    "deep-current",
    "orbital-halo",
    "ember-glow",
    "melodic-bloom",
];

const NDSP_STEMS_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "stem_separation",
        label: "Separation",
        kind: PresetParamKind::FloatSlider { min: 0.40, max: 2.00, default: 1.15, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "stem_scroll_speed",
        label: "Scroll Speed",
        kind: PresetParamKind::FloatSlider { min: 0.40, max: 2.00, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "rta_stack_gain",
        label: "RTA Contrast",
        kind: PresetParamKind::FloatSlider { min: 0.50, max: 1.80, default: 1.08, step: 0.05, unit: "x" },
    },
];

const NDSP_WATERFALL_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "wf_pitch_deg",
        label: "Pitch Angle",
        kind: PresetParamKind::FloatSlider { min: 18.0, max: 62.0, default: 36.0, step: 1.0, unit: "deg" },
    },
    PresetParamDescriptor {
        id: "wf_time_depth",
        label: "Time Depth",
        kind: PresetParamKind::FloatSlider { min: 0.40, max: 1.80, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "wf_floor_db",
        label: "Floor dB",
        kind: PresetParamKind::FloatSlider { min: -72.0, max: -24.0, default: -54.0, step: 2.0, unit: "dB" },
    },
];

const NDSP_OVERTONES_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "harm_cursor_n",
        label: "Harm Cursor",
        kind: PresetParamKind::FloatSlider { min: 1.0, max: 16.0, default: 4.0, step: 1.0, unit: "f0" },
    },
    PresetParamDescriptor {
        id: "harm_sensitivity",
        label: "Sensitivity",
        kind: PresetParamKind::FloatSlider { min: 0.50, max: 2.00, default: 1.10, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "comb_glow",
        label: "Comb Glow",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 1.80, default: 1.12, step: 0.05, unit: "x" },
    },
];

const NDSP_ISO226_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "iso_spl_ref",
        label: "SPL Ref Phon",
        kind: PresetParamKind::FloatSlider { min: 60.0, max: 90.0, default: 80.0, step: 10.0, unit: "P" },
    },
    PresetParamDescriptor {
        id: "iso_trim_db",
        label: "Trim Gain",
        kind: PresetParamKind::FloatSlider { min: -12.0, max: 12.0, default: 0.0, step: 0.5, unit: "dB" },
    },
    PresetParamDescriptor {
        id: "iso_excess_gain",
        label: "Excess Glow",
        kind: PresetParamKind::FloatSlider { min: 0.50, max: 1.80, default: 1.10, step: 0.05, unit: "x" },
    },
];

const NDSP_TRANSIENT_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "tr_attack_gate",
        label: "Attack Gate",
        kind: PresetParamKind::FloatSlider { min: 0.05, max: 1.00, default: 0.25, step: 0.05, unit: "" },
    },
    PresetParamDescriptor {
        id: "tr_sustain_rel_ms",
        label: "Sustain Rel",
        kind: PresetParamKind::FloatSlider { min: 60.0, max: 600.0, default: 220.0, step: 10.0, unit: "ms" },
    },
    PresetParamDescriptor {
        id: "tr_split_ratio",
        label: "Split Ratio",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 2.00, default: 1.15, step: 0.05, unit: "x" },
    },
];

/// Wave 15 Group 03D Next-Gen Compute DSP consoles A.
pub const WAVE15_NDSP_IDS: [&str; 5] = [
    "ndsp-stems",
    "ndsp-waterfall",
    "ndsp-overtones",
    "ndsp-iso226",
    "ndsp-transient",
];

const UP897_POLARITY_OPTS: &[&str] = &["Paper", "Film"];
const SONY_UP897_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "up897_char_contrast",
        label: "Char Contrast",
        kind: PresetParamKind::FloatSlider { min: 0.55, max: 2.10, default: 1.25, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "up897_scroll_rate",
        label: "Scroll Rate",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 2.20, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "up897_polarity",
        label: "Polarity",
        kind: PresetParamKind::ChoiceEnum { options: UP897_POLARITY_OPTS, default_index: 0 },
    },
];

const SE9_CURVE_OPTS: &[&str] = &["Flat", "Room-Comp", "Loudness", "JDM"];
const SE9_STEP_OPTS: &[&str] = &["1 dB", "2 dB", "3 dB"];
const SANSUI_SE9_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "se9_curve_mode",
        label: "Compu Target",
        kind: PresetParamKind::ChoiceEnum { options: SE9_CURVE_OPTS, default_index: 2 },
    },
    PresetParamDescriptor {
        id: "se9_step_db",
        label: "RTA Step",
        kind: PresetParamKind::ChoiceEnum { options: SE9_STEP_OPTS, default_index: 0 },
    },
    PresetParamDescriptor {
        id: "se9_mesh_glow",
        label: "Mesh Glow",
        kind: PresetParamKind::FloatSlider { min: 0.40, max: 1.80, default: 1.00, step: 0.05, unit: "x" },
    },
];

const SH8066_CURVE_OPTS: &[&str] = &["Flat", "Vocal", "Warm", "Air"];
const SH8066_WIN_OPTS: &[&str] = &["20 dB", "30 dB", "45 dB"];
const TECHNICS_SH8066_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "sh8066_curve_preset",
        label: "Touch Curve",
        kind: PresetParamKind::ChoiceEnum { options: SH8066_CURVE_OPTS, default_index: 1 },
    },
    PresetParamDescriptor {
        id: "sh8066_eq_blend",
        label: "EQ-Plus Blend",
        kind: PresetParamKind::FloatSlider { min: 0.00, max: 1.00, default: 0.55, step: 0.05, unit: "" },
    },
    PresetParamDescriptor {
        id: "sh8066_dyn_window",
        label: "Range Window",
        kind: PresetParamKind::ChoiceEnum { options: SH8066_WIN_OPTS, default_index: 1 },
    },
];

const DN60_BALL_OPTS: &[&str] = &["1 Fast", "2 Med", "3 Slow"];
const DN60_SCALE_OPTS: &[&str] = &["1 dB/div", "2 dB/div"];
const DN60_WEIGHT_OPTS: &[&str] = &["Flat", "A-Weight"];
const KLARK_DN60_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "dn60_ballistics",
        label: "Ballistics",
        kind: PresetParamKind::ChoiceEnum { options: DN60_BALL_OPTS, default_index: 1 },
    },
    PresetParamDescriptor {
        id: "dn60_scale_div",
        label: "dB Scale",
        kind: PresetParamKind::ChoiceEnum { options: DN60_SCALE_OPTS, default_index: 0 },
    },
    PresetParamDescriptor {
        id: "dn60_a_weight",
        label: "Weighting",
        kind: PresetParamKind::ChoiceEnum { options: DN60_WEIGHT_OPTS, default_index: 0 },
    },
];

const P99RS_OEL_MODE_OPTS: &[&str] = &["31-Band RTA", "Dual L/R Bars", "Twin Arcs"];
const P99RS_XOVER_OPTS: &[&str] = &["Off", "4-Way LR24"];
const PIONEER_P99RS_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "p99rs_oel_mode",
        label: "OEL Mode",
        kind: PresetParamKind::ChoiceEnum { options: P99RS_OEL_MODE_OPTS, default_index: 0 },
    },
    PresetParamDescriptor {
        id: "p99rs_xover",
        label: "4-Way X-Over",
        kind: PresetParamKind::ChoiceEnum { options: P99RS_XOVER_OPTS, default_index: 1 },
    },
    PresetParamDescriptor {
        id: "phosphor_core",
        label: "OEL Core",
        kind: PresetParamKind::FloatSlider { min: 0.0, max: 1.0, default: 0.42, step: 0.02, unit: "" },
    },
];

const CDA9887_VIEW_OPTS: &[&str] = &["24-Band + Cabin", "Imprint 5-Band", "6-Ch PreOut"];
const CDA9887_ILLUM_OPTS: &[&str] = &["Cobalt Blue", "Emerald + Blue", "Crimson + Blue", "Amber + Red"];
const ALPINE_CDA9887_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "cda9887_view",
        label: "BioLite View",
        kind: PresetParamKind::ChoiceEnum { options: CDA9887_VIEW_OPTS, default_index: 0 },
    },
    PresetParamDescriptor {
        id: "cda9887_illum",
        label: "Illumination",
        kind: PresetParamKind::ChoiceEnum { options: CDA9887_ILLUM_OPTS, default_index: 1 },
    },
    PresetParamDescriptor {
        id: "phosphor_core",
        label: "OLED Core",
        kind: PresetParamKind::FloatSlider { min: 0.0, max: 1.0, default: 0.45, step: 0.02, unit: "" },
    },
];

const ROLLY_PALETTE_OPTS: &[&str] = &["Cold White", "Cyan-Violet", "Warm Gold"];
const SONY_ROLLY_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "rolly_wing_gain",
        label: "Wing Gain",
        kind: PresetParamKind::FloatSlider { min: 0.40, max: 2.00, default: 1.15, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "rolly_oel_palette",
        label: "OEL Palette",
        kind: PresetParamKind::ChoiceEnum { options: ROLLY_PALETTE_OPTS, default_index: 0 },
    },
    PresetParamDescriptor {
        id: "rolly_ring_focus",
        label: "Ring Focus",
        kind: PresetParamKind::FloatSlider { min: 0.00, max: 1.00, default: 0.45, step: 0.05, unit: "" },
    },
];

/// Wave 16 Group 03E Flagship — Cunning Hardware, Motorized/Touch EQ & Kinetic Spectrum Consoles.
pub const WAVE16_FLAGSHIP_IDS: [&str; 5] = [
    "sony-up897-thermal",
    "sansui-se9-servo",
    "technics-sh8066-touch",
    "klark-dn60-rt60",
    "sony-rolly-kinetic",
];

const FLUID_MATRIX_RTA_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "surface_tension",
        label: "Surface Tension",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.00, default: 0.56, step: 0.02, unit: "" },
    },
    PresetParamDescriptor {
        id: "magnetic_pinch",
        label: "Magnetic Pinch",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.00, default: 0.62, step: 0.02, unit: "" },
    },
    PresetParamDescriptor {
        id: "cell_kelvin",
        label: "Cell Kelvin",
        kind: PresetParamKind::FloatSlider { min: 2400.0, max: 4200.0, default: 2700.0, step: 50.0, unit: "K" },
    },
];

const KINETIC_FLIPDOT_RTA_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "graze_intensity",
        label: "Graze Intensity",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 1.65, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "flip_velocity",
        label: "Flip Velocity",
        kind: PresetParamKind::FloatSlider { min: 0.40, max: 1.80, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "gold_anisotropy",
        label: "Gold Anisotropy",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.00, default: 0.68, step: 0.02, unit: "" },
    },
];

const PHYS_ULTRASONIC_LEVITATOR_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "node_stiffness",
        label: "Node Stiffness",
        kind: PresetParamKind::FloatSlider { min: 0.25, max: 1.80, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "laser_sheet_gain",
        label: "Laser Sheet Gain",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 1.75, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "standing_mist",
        label: "Standing Mist",
        kind: PresetParamKind::FloatSlider { min: 0.10, max: 1.00, default: 0.54, step: 0.02, unit: "" },
    },
];

const OPTICS_FIBER_MAGICEYE_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "fiber_pitch",
        label: "Fiber Pitch",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 1.65, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "phosphor_persistence",
        label: "Phosphor Persistence",
        kind: PresetParamKind::FloatSlider { min: 80.0, max: 900.0, default: 320.0, step: 20.0, unit: "ms" },
    },
    PresetParamDescriptor {
        id: "heater_glow",
        label: "Heater Glow",
        kind: PresetParamKind::FloatSlider { min: 0.20, max: 1.50, default: 0.88, step: 0.04, unit: "x" },
    },
];

/// Wave 20 Physical-Optics & Electro-Fluidic Hardware Quartet (75 -> 79 strict presets).
pub const WAVE20_PHYSICAL_OPTICS_IDS: [&str; 4] = [
    "fluid-matrix-rta",
    "kinetic-flipdot-rta",
    "phys-ultrasonic-levitator",
    "optics-fiber-magiceye",
];

const VOXEL_PULSE_VOID_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "voxel_density",
        label: "Voxel Density",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 1.65, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "seam_rail_pulse",
        label: "Seam Rail Pulse",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.85, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "volumetric_halo",
        label: "Volumetric Halo",
        kind: PresetParamKind::FloatSlider { min: 0.20, max: 1.80, default: 0.95, step: 0.05, unit: "x" },
    },
];

const VOXEL_NOIR_SHADOWBOX_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "checker_depth",
        label: "Checker Depth",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 1.65, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "bracket_hold",
        label: "Bracket Hold",
        kind: PresetParamKind::FloatSlider { min: 0.20, max: 1.80, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "ice_ruby_balance",
        label: "Ice / Ruby Balance",
        kind: PresetParamKind::FloatSlider { min: 0.00, max: 1.00, default: 0.50, step: 0.05, unit: "" },
    },
];

const VOXEL_HORIZON_MIRROR_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "datum_laser",
        label: "Datum Laser",
        kind: PresetParamKind::FloatSlider { min: 0.30, max: 1.85, default: 1.10, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "filament_glint",
        label: "Filament Glint",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.80, default: 0.95, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "spectral_span",
        label: "Spectral Span",
        kind: PresetParamKind::FloatSlider { min: 0.50, max: 1.40, default: 1.00, step: 0.05, unit: "x" },
    },
];

const VOXEL_CRYSTAL_STRATA_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "strata_cascade",
        label: "Strata Cascade",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 1.65, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "threshold_frame",
        label: "Threshold Frame",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.80, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "crystal_bevel_tir",
        label: "Crystal Bevel TIR",
        kind: PresetParamKind::FloatSlider { min: 0.00, max: 1.50, default: 0.80, step: 0.05, unit: "x" },
    },
];

const PCB_ENIG_BUS_RTA_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "trace_pulse",
        label: "Trace Pulse",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.85, default: 1.10, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "enig_specular",
        label: "ENIG Specular",
        kind: PresetParamKind::FloatSlider { min: 0.25, max: 1.80, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "via_halo",
        label: "Via Halo",
        kind: PresetParamKind::FloatSlider { min: 0.10, max: 1.60, default: 0.85, step: 0.05, unit: "x" },
    },
];

const PCB_KAPTON_FLEX_ASIC_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "kapton_scatter",
        label: "Kapton Scatter",
        kind: PresetParamKind::FloatSlider { min: 0.25, max: 1.85, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "copper_contrast",
        label: "Copper Contrast",
        kind: PresetParamKind::FloatSlider { min: 0.25, max: 1.85, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "ice_gold_split",
        label: "Ice / Gold Split",
        kind: PresetParamKind::FloatSlider { min: 0.25, max: 0.90, default: 0.62, step: 0.05, unit: "" },
    },
];

/// Wave 21 Volumetric Voxel-Light Quartet + Exposed PCB & Flex-Circuit Duo (79 -> 85 strict presets).
pub const WAVE21_VOXEL_PCB_IDS: [&str; 6] = [
    "voxel-pulse-void",
    "voxel-noir-shadowbox",
    "voxel-horizon-mirror",
    "voxel-crystal-strata",
    "pcb-enig-bus-rta",
    "pcb-kapton-flex-asic",
];

const CAUSTIC_GRANITE_RIVER_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "lens_index_eta",
        label: "Lens Index (eta)",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 1.90, default: 1.20, step: 0.05, unit: "n" },
    },
    PresetParamDescriptor {
        id: "copper_cove",
        label: "Copper Cove",
        kind: PresetParamKind::FloatSlider { min: 0.00, max: 1.80, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "granite_mica",
        label: "Granite Mica",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.80, default: 1.05, step: 0.05, unit: "x" },
    },
];

const CAUSTIC_BOROSILICATE_ORGAN_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "cavitation_plume",
        label: "Cavitation Plume",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.85, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "caustic_throw",
        label: "Caustic Throw",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.85, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "copper_moon_tint",
        label: "Copper / Moon Tint",
        kind: PresetParamKind::FloatSlider { min: 0.00, max: 1.00, default: 0.32, step: 0.05, unit: "" },
    },
];

const NATURE_BASALT_MAGMA_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "magma_kelvin",
        label: "Magma Kelvin",
        kind: PresetParamKind::FloatSlider { min: 0.35, max: 1.65, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "crust_grazing",
        label: "Crust Grazing",
        kind: PresetParamKind::FloatSlider { min: 0.20, max: 1.85, default: 1.10, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "ember_cooling",
        label: "Ember Cooling",
        kind: PresetParamKind::FloatSlider { min: 0.20, max: 1.80, default: 1.00, step: 0.05, unit: "x" },
    },
];

const NATURE_ONYX_VEIN_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "subsurface_bleed",
        label: "Subsurface Bleed",
        kind: PresetParamKind::FloatSlider { min: 0.20, max: 1.85, default: 1.05, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "quartz_amber_mix",
        label: "Quartz / Amber Mix",
        kind: PresetParamKind::FloatSlider { min: 0.00, max: 1.00, default: 0.48, step: 0.05, unit: "" },
    },
    PresetParamDescriptor {
        id: "facet_refraction",
        label: "Facet Refraction",
        kind: PresetParamKind::FloatSlider { min: 0.25, max: 1.85, default: 1.05, step: 0.05, unit: "x" },
    },
];

const NATURE_BIOLUM_BARK_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "foxfire_intensity",
        label: "Foxfire Intensity",
        kind: PresetParamKind::FloatSlider { min: 0.25, max: 1.85, default: 1.08, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "dewdrop_glint",
        label: "Dewdrop Glint",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.85, default: 1.10, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "spore_violet_crest",
        label: "Spore Violet Crest",
        kind: PresetParamKind::FloatSlider { min: 0.15, max: 1.85, default: 1.00, step: 0.05, unit: "x" },
    },
];

/// Wave 22 Refractive Caustic Duo + Organic Nature Fissure Trio (85 -> 90 strict presets).
pub const WAVE22_CAUSTIC_NATURE_IDS: [&str; 5] = [
    "caustic-granite-river",
    "caustic-borosilicate-organ",
    "nature-basalt-magma",
    "nature-onyx-vein",
    "nature-biolum-bark",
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
    has_physical_faceplate: false,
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
    has_physical_faceplate: true,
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
    has_physical_faceplate: true,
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

/// User-facing preset catalog containing exclusively bespoke scenes and real hardware decks (20 active).
pub const PRESET_CATALOG: &[PresetMetadata] = &[
    PresetMetadata {
        id: "hw-str-d2020",
        title: "Sony STR-D2020 Control Center",
        subtitle: "1990 Charcoal Aluminum Fascia · 7-Band VFD · Raycast DSP",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdStrD2020,
        has_physical_faceplate: true,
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
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "cin3d-brutalist-sanctuary",
        title: "Brutalist Light Sanctuary",
        subtitle: "Tadao Ando Board-Formed Concrete · 7 Sunbeams · 3,000 Motes",
        realm: VisualRealm::SoundArt,
        engine: SceneEngineKind::BrutalistSanctuary3d,
        display_kind: HardwareDisplayKind::None,
        has_physical_faceplate: false,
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
        has_physical_faceplate: false,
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
        params: MINIMETERS_QUAD_PARAMS,
    },
    PresetMetadata {
        id: "hw-ta-e1000",
        title: "Sony TA-E1000ESD Preamp",
        subtitle: "1989 Satin-Black ES + Rosewood · 10-Band RTA & D.R.C. Curve VFD",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdTaE1000Esd,
        has_physical_faceplate: true,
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
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "hw-ta-e2000",
        title: "Sony TA-E2000ESD Preamp",
        subtitle: "1992 Satin-Black ES + Santos Rosewood · 13-Band RTA + 5-Band Parametric VFD",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdTaE2000Esd,
        has_physical_faceplate: true,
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
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "hw-sony-str-d1011s",
        title: "Sony STR-D1011S Receiver",
        subtitle: "1993 Charcoal Hi-Fi · 9-Band VFD · DBFB & Pro Logic Readout",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdStrD1011S,
        has_physical_faceplate: true,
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
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "hw-str-av850",
        title: "Sony STR-AV850 Receiver",
        subtitle: "1987 Architectural Grid · 7-Band VFD · Legato Linear Ladder",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdStrAv850,
        has_physical_faceplate: true,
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
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "hw-seq-333",
        title: "Sony SEQ-333ES Dual RTA/EQ",
        subtitle: "1989 Satin-Black ES + Rosewood · Dual 10+10 True-Stereo VFD",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdSeq333Es,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/hw-seq-333.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.004, -0.010),
            yaw_rad: 0.16,
            pitch_rad: -0.12,
            distance: 0.68,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "hw-seq-711",
        title: "Sony SEQ-711 Graphic EQ",
        subtitle: "1991 Black-Anodized 2U · Dual-Stereo 7-Band Cyan/Vermilion VFD · 4-Way Cursor Pad",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdSeq711,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/hw-seq-711.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.004, -0.008),
            yaw_rad: 0.14,
            pitch_rad: -0.11,
            distance: 0.62,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "hw-seq-411",
        title: "Sony SEQ-411 14-Fader EQ",
        subtitle: "14 Mechanical Red-LED 3D Sliders · Central 7-Band Split RTA VFD",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdSeq411,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/hw-seq-411.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.002, -0.008),
            yaw_rad: 0.12,
            pitch_rad: -0.10,
            distance: 0.62,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "hw-sony-mhc-99es",
        title: "Sony MHC-99ES Mini-Stack",
        subtitle: "Twin-Chassis Titanium ES · 15-Band 3D-Stepped Waterfall VFD",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdMhc99Es,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/hw-sony-mhc-99es.glb"),
        material_set: "champagne_es_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.004, -0.015),
            yaw_rad: 0.22,
            pitch_rad: -0.11,
            distance: 0.72,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "technics-vfd",
        title: "Technics SH-GE90 DSP/EQ",
        subtitle: "1992 Curved-Top Charcoal-Umber · 24-Band Cyan/Coral VFD · Jog",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdTechnicsGe90,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/technics-vfd.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.004, -0.008),
            yaw_rad: 0.16,
            pitch_rad: -0.12,
            distance: 0.62,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-sony-xe744",
        title: "Sony XE-744 Synthesized EQ",
        subtitle: "1-DIN Console Pod · 9-Band Cyan/Coral VFD · Amber Micro-Keys",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarSonyXe744,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-sony-xe744.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.004, -0.004),
            yaw_rad: 0.16,
            pitch_rad: -0.13,
            distance: 0.35,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-sony-xe90mk2",
        title: "Sony XE-90MkII 9-Fader EQ",
        subtitle: "1-DIN Console Pod · 9 Amber-LED Sliders · Live RTA Matrix",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarSonyXe90Mk2,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-sony-xe90mk2.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.004, -0.004),
            yaw_rad: 0.15,
            pitch_rad: -0.13,
            distance: 0.35,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-alpine-3331",
        title: "Alpine 3331 11-Band RTA/EQ",
        subtitle: "1-DIN Matte-Black Extruded · 6 Emerald Chiclets · 11-Band Matrix",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarAlpine3331,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-alpine-3331.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.004, -0.004),
            yaw_rad: 0.16,
            pitch_rad: -0.14,
            distance: 0.35,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-pioneer-carrozzeria",
        title: "Carrozzeria FH-P999MDR",
        subtitle: "2-DIN Champagne-Silver JDM · Curved Smoked Glass · 15-Band VFD",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarPioneerCarrozzeria,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-pioneer-carrozzeria.glb"),
        material_set: "champagne_es_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.006, -0.004),
            yaw_rad: 0.18,
            pitch_rad: -0.13,
            distance: 0.38,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-pioneer-oel",
        title: "Pioneer Premier DEH-P8600MP",
        subtitle: "1-DIN Motorized Gunmetal · 256x64 Dual-Color Cyan/Amber OEL",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::OelCarPioneerDehP8600,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-pioneer-oel.glb"),
        material_set: "champagne_es_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.003, -0.004),
            yaw_rad: 0.15,
            pitch_rad: -0.12,
            distance: 0.33,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_OEL_PARAMS,
    },
    PresetMetadata {
        id: "car-pioneer-p99rs",
        title: "Pioneer DEX-P99RS Reference",
        subtitle: "Copper-Chassis 1-DIN Master · 31-Band Pure-White OEL · 4-Way DSP",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::OelCarPioneerP99Rs,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-pioneer-p99rs.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.003, -0.006),
            yaw_rad: 0.16,
            pitch_rad: -0.12,
            distance: 0.33,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: PIONEER_P99RS_PARAMS,
    },
    PresetMetadata {
        id: "car-sony-blackpanel",
        title: "Sony CDX-M600 Black Panel",
        subtitle: "Stealth Obsidian Glass 1-DIN · 7-Color 13-Band FL · DSO & D-BASS",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarSonyBlackPanel,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-sony-blackpanel.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.003, -0.004),
            yaw_rad: 0.17,
            pitch_rad: -0.13,
            distance: 0.34,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-sony-xr-c900",
        title: "Sony Mobile ES XR-C900 + XDP-4000X",
        subtitle: "Twin-DIN Satin-Black & Gold Stack · 20-Band RTA + 10-Band PEQ VFD",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarSonyXrC900,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-sony-xr-c900.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.004, -0.004),
            yaw_rad: 0.17,
            pitch_rad: -0.12,
            distance: 0.38,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-alpine-7909",
        title: "Alpine 7909J + 3347 Stack",
        subtitle: "Twin-DIN Pull-Out Handle · 6 Emerald Chiclets · 11-Band SFC VFD",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarAlpine7909Stack,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-alpine-7909.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.004, -0.004),
            yaw_rad: 0.16,
            pitch_rad: -0.12,
            distance: 0.38,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-alpine-cda9887",
        title: "Alpine CDA-9887 BioLite",
        subtitle: "Gunmetal-Titanium 1-DIN \u{00b7} 24-Band BioLite OLED \u{00b7} Imprint MultEQ",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::OelCarAlpineCda9887,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-alpine-cda9887.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.003, -0.004),
            yaw_rad: 0.15,
            pitch_rad: -0.12,
            distance: 0.33,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: ALPINE_CDA9887_PARAMS,
    },
    PresetMetadata {
        id: "car-sony-cdx-m8800",
        title: "Sony Xplod CDX-M8800 Motion Blade",
        subtitle: "1-DIN Metallic Blade Ridge · Crimson Rotary · 14-Band Blue/Crimson FL",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarSonyCdxM8800,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-sony-cdx-m8800.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.003, -0.004),
            yaw_rad: 0.16,
            pitch_rad: -0.13,
            distance: 0.34,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-sony-mobile-es",
        title: "Sony Mobile ES XAV-9500ES",
        subtitle: "Floating 10.1\" CNC Glass · 32-Band Hi-Res RTA · 14-Band PEQ OLED",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::OledCarSonyXav9500Es,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-sony-mobile-es.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.002, 0.008),
            yaw_rad: 0.15,
            pitch_rad: -0.10,
            distance: 0.44,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_OEL_PARAMS,
    },
    PresetMetadata {
        id: "car-sony-xe8mk2",
        title: "Sony XE-8MkII VFD Equalizer",
        subtitle: "1-DIN Carbon Pod · 8-Band Cyan + Coral SUB VFD · Band/Level Rockers",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarSonyXe8Mk2,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-sony-xe8mk2.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.003, -0.004),
            yaw_rad: 0.16,
            pitch_rad: -0.13,
            distance: 0.34,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-sony-xplod-m630",
        title: "Sony Xplod CDX-M630",
        subtitle: "1-DIN Crimson Wing Stealth · 14-Band Blue/Crimson FL · EQ7 & DSO/MBP",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarSonyXplodM630,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-sony-xplod-m630.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.003, -0.004),
            yaw_rad: 0.16,
            pitch_rad: -0.13,
            distance: 0.34,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-alpine-cda7930",
        title: "Alpine CDA-7930 1-Bit DAC",
        subtitle: "1-DIN Matte Slate · 6 Emerald Chiclets · 9-Band Emerald/Amber VFD",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarAlpineCda7930,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-alpine-cda7930.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.003, -0.004),
            yaw_rad: 0.15,
            pitch_rad: -0.12,
            distance: 0.34,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-pioneer-deh-p9400mp",
        title: "Pioneer DEH-P9400MP OEL",
        subtitle: "1-DIN Champagne-Pewter Dual-Knob · 256×64 19-Band Cyan/Gold OEL",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::OelCarPioneerDehP9400Mp,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-pioneer-deh-p9400mp.glb"),
        material_set: "champagne_es_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.003, -0.004),
            yaw_rad: 0.15,
            pitch_rad: -0.12,
            distance: 0.34,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_OEL_PARAMS,
    },
    PresetMetadata {
        id: "car-jvc-kameleon",
        title: "JVC KD-SHX700 El Kameleon",
        subtitle: "Zero-Protrusion Stealth Glass 1-DIN · 256-Color PICT 16-Band Spectrum · BBE & 7-Band iEQ",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::PictCarJvcKameleon,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-jvc-kameleon.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.003, -0.004),
            yaw_rad: 0.16,
            pitch_rad: -0.12,
            distance: 0.34,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_OEL_PARAMS,
    },
    PresetMetadata {
        id: "car-kenwood-kdc",
        title: "Kenwood eXcelon KDC-X969",
        subtitle: "Motorized Gunmetal & Chrome 1-DIN · 12-Band 4-Tone FL + Stereo G-Analyzer · SRS WOW",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::FlCarKenwoodKdcX969,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-kenwood-kdc.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.003, -0.004),
            yaw_rad: 0.16,
            pitch_rad: -0.13,
            distance: 0.34,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-eclipse-dsp",
        title: "Eclipse CD8455 8V Competition DSP",
        subtitle: "Twin Cobalt-Halo Rotary SQ 1-DIN · 16-Band RTA + 10-Band Narrow-Q PEQ · Time-Align",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarEclipseCd8455,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-eclipse-dsp.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.003, -0.004),
            yaw_rad: 0.15,
            pitch_rad: -0.12,
            distance: 0.34,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "car-audiocontrol-eqs",
        title: "AudioControl SA-3055 + The Epicenter",
        subtitle: "Dual-Chassis Billet Rack Pod · 30x10 1/3-Octave LED RTA · Sub-Bass Pulsing Epicenter",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::LedCarAudioControlEqs,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-audiocontrol-eqs.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.002, -0.006),
            yaw_rad: 0.16,
            pitch_rad: -0.12,
            distance: 0.43,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_OEL_PARAMS,
    },
    PresetMetadata {
        id: "car-jdm-tower",
        title: "1992 JDM Triple-DIN Center Tower",
        subtitle: "Bubble-Era Stitched Vinyl Stack · 13-Band Dual-Rail VFD + Waterfall · MD/Cassette Slave",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VfdCarJdmTower,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/car-jdm-tower.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.002, -0.004),
            yaw_rad: 0.16,
            pitch_rad: -0.12,
            distance: 0.46,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_VFD_PARAMS,
    },
    PresetMetadata {
        id: "auto8-r34mfd",
        title: "Skyline GT-R R34 Polyphony MFD",
        subtitle: "BNR34 Hooded 5.8\" TFT · DSP Audio RTA Mode · 20-Band Amber-Gold + SUB/Crest/Phase",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::TftAuto8R34Mfd,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/auto8-r34mfd.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.002, -0.004),
            yaw_rad: 0.15,
            pitch_rad: -0.11,
            distance: 0.39,
            fov_y_rad: 0.628_318_55,
            near: 0.01,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: COHORT_A_OEL_PARAMS,
    },
    PresetMetadata {
        id: "cin3d-wangan-cockpit",
        title: "Wangan Tunnel Cockpit & 2-DIN VFD",
        subtitle: "Steady 112 km/h Shuto Expressway Cruise · Rain Windshield · 16-Band Cyan/Coral VFD",
        realm: VisualRealm::CarAudioOel,
        engine: SceneEngineKind::WanganTunnel3d,
        display_kind: HardwareDisplayKind::VfdWanganCockpit2Din,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/cin3d-wangan-cockpit.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(-0.015, 0.045, 0.0),
            yaw_rad: 0.08,
            pitch_rad: -0.14,
            distance: 0.72,
            fov_y_rad: 0.820_304_75,
            near: 0.02,
            far: 60.0,
        },
        bounds: WANGAN_COCKPIT_BOUNDS,
        params: WANGAN_PARAMS,
    },
    PresetMetadata {
        id: "spec-rtsa-dpx",
        title: "Tektronix RSA5126B Real-Time DPX",
        subtitle: "Protected 26.5 GHz Benchtop RF Flagship · 512x256 DPX Rainbow Persistence · N-Type 50 Ω",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::DpxTektronixRsa5126B,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/spec-rtsa-dpx.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.004, 0.0),
            yaw_rad: 0.08,
            pitch_rad: -0.10,
            distance: 0.56,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: METER_PARAMS,
    },
    PresetMetadata {
        id: "rgb-waveform",
        title: "Pioneer CDJ-3000 Tri-Band RGB Deck",
        subtitle: "Angled 9\" Club Display Bridge · Low/Mid/High Scrolling Waveform · 32-Band RTA",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::RgbPioneerClubDeck,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/rgb-waveform.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.004, 0.006),
            yaw_rad: 0.08,
            pitch_rad: -0.26,
            distance: 0.48,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: METER_PARAMS,
    },
    PresetMetadata {
        id: "tele-sdr-waterfall",
        title: "HF/VHF SDR Panadapter & Waterfall",
        subtitle: "Machined VFO Flywheel Console · -130..-10 dBm Panadapter · Scrolling Plasma Waterfall",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::SdrPanadapterWaterfall,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/tele-sdr-waterfall.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.002, 0.004),
            yaw_rad: 0.08,
            pitch_rad: -0.10,
            distance: 0.50,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: METER_PARAMS,
    },
    PresetMetadata {
        id: "harmonic-spiral",
        title: "Optical Constant-Q Harmonic Spiral",
        subtitle: "62° CNC Optical Turret · 7-Octave 84-Bin CQT Spiral · 12-Spoke 2f/3f Filaments",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::OpticHarmonicSpiral,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/harmonic-spiral.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.006, 0.002),
            yaw_rad: 0.06,
            pitch_rad: -0.34,
            distance: 0.48,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: METER_PARAMS,
    },
    PresetMetadata {
        id: "tonal-balance",
        title: "Mastering Tonal Balance Console",
        subtitle: "25° Titanium Wedge · MODERN / ACOUSTIC / CLUB Corridors · 64-Band Spline + Crest",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::MasteringTonalBalance,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/tonal-balance.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.002, 0.004),
            yaw_rad: 0.08,
            pitch_rad: -0.32,
            distance: 0.50,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: METER_PARAMS,
    },
    PresetMetadata {
        id: "loudness-radar",
        title: "TC Clarity-M BS.1770 Loudness Radar",
        subtitle: "Tilted Broadcast Meter Pod · 120-Segment Polar Radar · 32-Band K-Weighted RTA",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::MasteringLoudnessRadar,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/loudness-radar.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.004, 0.002),
            yaw_rad: 0.08,
            pitch_rad: -0.26,
            distance: 0.45,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: METER_PARAMS,
    },
    PresetMetadata {
        id: "spectrogram",
        title: "Logarithmic Mastering Spectrogram",
        subtitle: "Panoramic Titanium Bridge · 20 Hz–20 kHz 90 dB Magma Waterfall · 64-Band RTA Slice",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::MasteringLogSpectrogram,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/spectrogram.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.002, 0.004),
            yaw_rad: 0.07,
            pitch_rad: -0.30,
            distance: 0.52,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: METER_PARAMS,
    },
    PresetMetadata {
        id: "vectorscope",
        title: "Hooded M/S Lissajous Vectorscope",
        subtitle: "Dark-Nextel Glare-Hood Goniometer · 512x512 P31 Phosphor Cloud · 24-Band M/S RTA",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::MasteringMsVectorscope,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/vectorscope.glb"),
        material_set: "dark_nextel_enamel",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.006, 0.004),
            yaw_rad: 0.07,
            pitch_rad: -0.10,
            distance: 0.54,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: METER_PARAMS,
    },
    PresetMetadata {
        id: "multiband-correlometer",
        title: "8-Band Crossover Phase Correlometer",
        subtitle: "Brushed Gunmetal Phase Bridge · Bipolar r_k + dBFS Columns · Coherence History",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::MasteringMultibandCorrelometer,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/multiband-correlometer.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.002, 0.004),
            yaw_rad: 0.08,
            pitch_rad: -0.28,
            distance: 0.51,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: METER_PARAMS,
    },
    PresetMetadata {
        id: "tonnetz-harmony",
        title: "Euler Tonnetz Harmonic Lattice",
        subtitle: "Smoked-Crystal & Brass Tablet · Isometric 12-Tone Network · 84-Bin CQT Ribbon",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::HarmonicEulerTonnetz,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/tonnetz-harmony.glb"),
        material_set: "champagne_es_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.004, 0.004),
            yaw_rad: 0.07,
            pitch_rad: -0.32,
            distance: 0.50,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: METER_PARAMS,
    },
    PresetMetadata {
        id: "glacier",
        title: "Glacier 64 Prism RTA",
        subtitle: "64 Articulated Sapphire-Ice Hex Prisms · Diamond Peak Caps · Wet-Slate Trough",
        realm: VisualRealm::SoundArt,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::RtaGlacier64Prism,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/glacier.glb"),
        material_set: "silver_anodized_basalt_slate",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.042, 0.002),
            yaw_rad: 0.14,
            pitch_rad: -0.24,
            distance: 0.56,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: GLACIER_PARAMS,
    },
    PresetMetadata {
        id: "tungsten",
        title: "Tungsten 48 Vacuum RTA",
        subtitle: "48 Two-Tier Borosilicate Vacuum Tubes · Planckian 1100–3200 K Tungsten Cores",
        realm: VisualRealm::SoundArt,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::RtaTungsten48Tube,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/tungsten.glb"),
        material_set: "brushed_bronze_gunmetal_brass",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.068, 0.002),
            yaw_rad: 0.14,
            pitch_rad: -0.22,
            distance: 0.58,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: TUNGSTEN_PARAMS,
    },
    PresetMetadata {
        id: "obsidian",
        title: "Obsidian Mastering Spline",
        subtitle: "Stealth Billet Monolith · 3s Leq Platinum Fill · 1.5px Catmull-Rom Peak Crosshair",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::RtaObsidianSpline,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/obsidian.glb"),
        material_set: "matte_black_billet_titanium",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.065, 0.006),
            yaw_rad: 0.06,
            pitch_rad: -0.18,
            distance: 0.54,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: OBSIDIAN_PARAMS,
    },
    PresetMetadata {
        id: "prism-silk",
        title: "Prism Silk Vitrine",
        subtitle: "Museum Optical Glass Chamber · 4-Envelope Cauchy Dispersive Silk + Caustics",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::RtaPrismSilk,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/prism-silk.glb"),
        material_set: "clear_borosilicate_anodized",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.056, 0.010),
            yaw_rad: 0.08,
            pitch_rad: -0.20,
            distance: 0.56,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: PRISM_SILK_PARAMS,
    },
    PresetMetadata {
        id: "dieter",
        title: "Dieter LED 31-Band RTA",
        subtitle: "Braun Frankfurt Basalt Console · 31×24 Recessed Flat-Top Solid-State LED Dies",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::RtaDieterBraun31,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/dieter.glb"),
        material_set: "braun_basalt_enamel",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.050, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.28,
            distance: 0.55,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: DIETER_PARAMS,
    },
    PresetMetadata {
        id: "classic-hifi",
        title: "VFD 24-Band Reference Deck",
        subtitle: "1990s Full-Width Hi-Fi Component · Dual-Rail Split-Anode Cyan VFD + L/R Peak",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::RtaClassicHifiVfd24,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/classic-hifi.glb"),
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.044, 0.012),
            yaw_rad: 0.07,
            pitch_rad: -0.14,
            distance: 0.56,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: CLASSIC_HIFI_PARAMS,
    },
    PresetMetadata {
        id: "horizon-line",
        title: "Horizon Line Quartz Monolith",
        subtitle: "Smoked-Quartz Optical Plate · Solar-Gold Horizon · Capillary Water Reflection",
        realm: VisualRealm::OpticalShaders,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::RtaHorizonLine,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/horizon-line.glb"),
        material_set: "smoked_quartz_brushed_titanium",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.072, 0.004),
            yaw_rad: 0.06,
            pitch_rad: -0.14,
            distance: 0.56,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: HORIZON_LINE_PARAMS,
    },
    PresetMetadata {
        id: "velvet-pulse",
        title: "Velvet Pulse Lounge RTA",
        subtitle: "Honduras Rosewood & Smoked-Bronze · HPSS Harmonic Cushion · Pearl Needles",
        realm: VisualRealm::SoundArt,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::RtaVelvetPulse,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/velvet-pulse.glb"),
        material_set: "honduras_rosewood_champagne_brass",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.002, 0.018),
            yaw_rad: 0.12,
            pitch_rad: -0.14,
            distance: 0.53,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: VELVET_PULSE_PARAMS,
    },
    PresetMetadata {
        id: "blueprint",
        title: "Blueprint Cyanotype Light-Table",
        subtitle: "Tilted Architectural Drafting Table · Articulated 3D Cursor Rule · ISO Hatch",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::RtaBlueprint,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/blueprint.glb"),
        material_set: "clear_anodized_cyanotype",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.014, 0.008),
            yaw_rad: 0.06,
            pitch_rad: -0.26,
            distance: 0.56,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: BLUEPRINT_PARAMS,
    },
    PresetMetadata {
        id: "liquid-silk",
        title: "Liquid Silk Mercury Trough",
        subtitle: "CNC Stainless Basin · 64 Seamless Specular Liquid-Chrome Meniscus Ribs",
        realm: VisualRealm::KineticPhysics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::RtaLiquidSilk,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/liquid-silk.glb"),
        material_set: "cnc_stainless_liquid_mercury",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.024, 0.004),
            yaw_rad: 0.14,
            pitch_rad: -0.34,
            distance: 0.56,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: LIQUID_SILK_PARAMS,
    },
    PresetMetadata {
        id: "ridge-horizon",
        title: "Ridge Horizon Shadowbox",
        subtitle: "Copper-Obsidian Gallery Bezel · 28-Slice Hidden-Line Isometric Relief",
        realm: VisualRealm::SoundArt,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::RtaRidgeHorizon,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/ridge-horizon.glb"),
        material_set: "matte_obsidian_brushed_copper",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.002, 0.016),
            yaw_rad: 0.09,
            pitch_rad: -0.14,
            distance: 0.55,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: RIDGE_HORIZON_PARAMS,
    },
    PresetMetadata {
        id: "polar-stereo",
        title: "Polar Stereo Goniometer",
        subtitle: "180° Hemispherical Azimuth Radar · Haas Energy Lobes · 32-Band L/R RTA",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::ScopePolarStereo,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/polar-stereo.glb"),
        material_set: "satin_dark_slate_anodized",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.022, 0.008),
            yaw_rad: 0.08,
            pitch_rad: -0.14,
            distance: 0.56,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: POLAR_STEREO_PARAMS,
    },
    PresetMetadata {
        id: "bifrost",
        title: "Bifrost Prismatic Bridge",
        subtitle: "Canted Dual-Wing Bridge · Refractive Central Crystal Spine · 64+64 Beams",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::ScopeBifrostPrism,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/bifrost.glb"),
        material_set: "brushed_titanium_quartz_prism",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.068, 0.006),
            yaw_rad: 0.06,
            pitch_rad: -0.14,
            distance: 0.62,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: BIFROST_PARAMS,
    },
    PresetMetadata {
        id: "stereo-cascade",
        title: "Stereo Cascade Butterfly",
        subtitle: "Twin-Canted L/R Split Waterfall · 24-Slice Cyan/Amber · Coherence Tower",
        realm: VisualRealm::SoundArt,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::ScopeStereoCascade,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/stereo-cascade.glb"),
        material_set: "dark_anodized_studio_bronze",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.066, 0.006),
            yaw_rad: 0.07,
            pitch_rad: -0.18,
            distance: 0.59,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: STEREO_CASCADE_PARAMS,
    },
    PresetMetadata {
        id: "phosphor-scope",
        title: "Phosphor Scope P31 CRO",
        subtitle: "Domed Borosilicate CRT · Triggered sonora_pcm_lr · 128-Band FFT & XY",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::ScopePhosphorP31,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/phosphor-scope.glb"),
        material_set: "cadet_slate_borosilicate_ptfe",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.004, 0.008),
            yaw_rad: 0.14,
            pitch_rad: -0.12,
            distance: 0.56,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: PHOSPHOR_SCOPE_PARAMS,
    },
    PresetMetadata {
        id: "solaris",
        title: "Solaris Corona Turret",
        subtitle: "Billet Black-and-Gold Ring · 128 Blackbody Prominences · Eclipse Phase Core",
        realm: VisualRealm::OpticalShaders,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::ScopeSolarisCorona,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/solaris.glb"),
        material_set: "billet_black_gold_corona",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.098, 0.006),
            yaw_rad: 0.08,
            pitch_rad: -0.11,
            distance: 0.58,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: SOLARIS_PARAMS,
    },
    PresetMetadata {
        id: "deep-current",
        title: "Deep Current Flow",
        subtitle: "Pelagic Anodized Viewport · 32 Laminar Stereo Currents · 64-Band Floor RTA",
        realm: VisualRealm::KineticPhysics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::ScopeDeepCurrent,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/deep-current.glb"),
        material_set: "marine_navy_anodized_stainless",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.008, 0.008),
            yaw_rad: 0.06,
            pitch_rad: -0.11,
            distance: 0.62,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: DEEP_CURRENT_PARAMS,
    },
    PresetMetadata {
        id: "orbital-halo",
        title: "Orbital Halo Turret",
        subtitle: "Gimbaled Titanium Ring · 128-Seg L/R Halo · Gyroscopic M/S Phase Core",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::ScopeOrbitalHalo,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/orbital-halo.glb"),
        material_set: "brushed_titanium_trunnion_yoke",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.112, 0.004),
            yaw_rad: 0.08,
            pitch_rad: -0.11,
            distance: 0.62,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: ORBITAL_HALO_PARAMS,
    },
    PresetMetadata {
        id: "ember-glow",
        title: "Ember Glow Console",
        subtitle: "Blackened-Brass & Walnut · 48-Band Molten Stage · Buoyant Flux Sparks",
        realm: VisualRealm::SoundArt,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::ScopeEmberGlow,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/ember-glow.glb"),
        material_set: "blackened_brass_american_walnut",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.008, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.59,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: EMBER_GLOW_PARAMS,
    },
    PresetMetadata {
        id: "melodic-bloom",
        title: "Melodic Bloom CQT",
        subtitle: "Champagne-Silver Optical Dish · 12×7 84-Bin CQT Rosette · Chord Star",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::ScopeMelodicBloom,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/melodic-bloom.glb"),
        material_set: "champagne_silver_dark_sapphire",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.124, 0.004),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.68,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: MELODIC_BLOOM_PARAMS,
    },
    PresetMetadata {
        id: "ndsp-stems",
        title: "4-Stem HPSS Separator",
        subtitle: "Angled Dark-Slate Bridge · 4-Lane Stem Envelopes · 64-Band Stacked RTA",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::NdspStems,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/ndsp-stems.glb"),
        material_set: "dark_slate_cnc_bridge",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.008, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.62,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: NDSP_STEMS_PARAMS,
    },
    PresetMetadata {
        id: "ndsp-waterfall",
        title: "3D Mesh Waterfall Stage",
        subtitle: "Chamfered Gunmetal Viewport · 64×32 Perspective Wire-Mesh Terrain",
        realm: VisualRealm::KineticPhysics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::NdspWaterfall,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/ndsp-waterfall.glb"),
        material_set: "chamfered_gunmetal_viewport",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.006, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.64,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: NDSP_WATERFALL_PARAMS,
    },
    PresetMetadata {
        id: "ndsp-overtones",
        title: "Overtone Series Comb",
        subtitle: "Brushed Silver-Titanium Metrology · f0 Lock · 16 Even/Odd Harmonics",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::NdspOvertones,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/ndsp-overtones.glb"),
        material_set: "brushed_silver_titanium",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.008, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.58,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: NDSP_OVERTONES_PARAMS,
    },
    PresetMetadata {
        id: "ndsp-iso226",
        title: "ISO 226:2023 Phon RTA",
        subtitle: "Dark Titanium Desk Unit · Equal-Loudness Contours · Fatigue Excess",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::NdspIso226,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/ndsp-iso226.glb"),
        material_set: "dark_titanium_champagne",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.008, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.59,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: NDSP_ISO226_PARAMS,
    },
    PresetMetadata {
        id: "ndsp-transient",
        title: "Transient Splitter Bridge",
        subtitle: "Obsidian & Brushed Bronze · Center-Zero Bipolar Attack vs Sustain RTA",
        realm: VisualRealm::SoundArt,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::NdspTransient,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/ndsp-transient.glb"),
        material_set: "obsidian_brushed_bronze",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.008, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.58,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: NDSP_TRANSIENT_PARAMS,
    },
    PresetMetadata {
        id: "sony-up897-thermal",
        title: "Sony UP-897MD Thermal",
        subtitle: "Medical Thermal Sonogram Printer · 64-Band CQT Paper & Live RTA",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::SonyUp897Thermal,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/sony-up897-thermal.glb"),
        material_set: "medical_offwhite_charcoal",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.004, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.58,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: SONY_UP897_PARAMS,
    },
    PresetMetadata {
        id: "sansui-se9-servo",
        title: "Sansui SE-9 Compu-EQ",
        subtitle: "1983 Charcoal-Graphite 3U · 16 Motorized L/R Faders & 8-Octave + Level Blue-Aqua VFD",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::SansuiSe9Servo,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/sansui-se9-servo.glb"),
        material_set: "brushed_silver_jdm",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.002, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.10,
            distance: 0.68,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: SANSUI_SE9_PARAMS,
    },
    PresetMetadata {
        id: "technics-sh8066-touch",
        title: "Technics SH-8066 Touch",
        subtitle: "1985 Technics Brown 2U · 12-Band + Full-Range Aqua/Coral VFD · 12×13 Direct-Touch EQ",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::TechnicsSh8066Touch,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/technics-sh8066-touch.glb"),
        material_set: "satin_gunmetal_champagne",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.002, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.10,
            distance: 0.68,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: TECHNICS_SH8066_PARAMS,
    },
    PresetMetadata {
        id: "klark-dn60-rt60",
        title: "Klark Teknik DN60 RT60",
        subtitle: "Brushed-Silver 19\" 3U Rack · 30-Band ISO + O/L GaAsP Ruby LED RTA",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::KlarkDn60Rt60,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/klark-dn60-rt60.glb"),
        material_set: "british_creme_silver_ruby",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.002, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.10,
            distance: 0.68,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: KLARK_DN60_PARAMS,
    },
    PresetMetadata {
        id: "sony-rolly-kinetic",
        title: "Sony Rolly SEP-10BT OEL",
        subtitle: "Kinetic Pearl Ovoid · Opposing Servo Wings & 360° Polar Orrery",
        realm: VisualRealm::KineticPhysics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::SonyRollyKinetic,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/sony-rolly-kinetic.glb"),
        material_set: "obsidian_titanium_pearl",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.004, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.12,
            distance: 0.58,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: SONY_ROLLY_PARAMS,
    },
    PresetMetadata {
        id: "fluid-matrix-rta",
        title: "Ferrofluid Matrix Cell RTA",
        subtitle: "24-Coil Magnetic Ferrofluid · 2700K Alabaster Cell & Walnut Cheeks",
        realm: VisualRealm::KineticPhysics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::FluidMatrixRta,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/fluid_matrix_rta.glb"),
        material_set: "obsidian_walnut_ferrofluid",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.002, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.64,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: FLUID_MATRIX_RTA_PARAMS,
    },
    PresetMetadata {
        id: "kinetic-flipdot-rta",
        title: "AlfaZeta Flip-Dot Console",
        subtitle: "48x20 Bistable 24k Gold & Vermilion Discs · 3400K Grazing Shadow-Box",
        realm: VisualRealm::KineticPhysics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::KineticFlipdotRta,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/kinetic_flipdot_rta.glb"),
        material_set: "charcoal_titanium_flipdot",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.002, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.68,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: KINETIC_FLIPDOT_RTA_PARAMS,
    },
    PresetMetadata {
        id: "phys-ultrasonic-levitator",
        title: "40 kHz Ultrasonic Levitator",
        subtitle: "Phased Piezo Towers · Levitating Microspheres & 488/594nm Laser Sheets",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::PhysUltrasonicLevitator,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/phys_ultrasonic_levitator.glb"),
        material_set: "noir_titanium_brass_optics",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.002, 0.006),
            yaw_rad: 0.07,
            pitch_rad: -0.12,
            distance: 0.68,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: PHYS_ULTRASONIC_LEVITATOR_PARAMS,
    },
    PresetMetadata {
        id: "optics-fiber-magiceye",
        title: "Schott Fiber & EM84 Bridge",
        subtitle: "Coherent Hex Fiber Taper · Quad P31 Magic-Eye Tubes & Santos Rosewood",
        realm: VisualRealm::OpticalShaders,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::OpticsFiberMagiceye,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/optics_fiber_magiceye.glb"),
        material_set: "champagne_rosewood_schott",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.002, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.70,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: OPTICS_FIBER_MAGICEYE_PARAMS,
    },
    PresetMetadata {
        id: "voxel-pulse-void",
        title: "Voxel Pulse Void",
        subtitle: "3D Perspective Micro-LED Point Cloud · Seam Vector Rails & Obsidian Frame",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VoxelPulseVoid,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/voxel_pulse_void.glb"),
        material_set: "obsidian_titanium_voxel_void",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.0, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.10,
            distance: 0.66,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: VOXEL_PULSE_VOID_PARAMS,
    },
    PresetMetadata {
        id: "voxel-noir-shadowbox",
        title: "Precision Noir Shadowbox",
        subtitle: "Staggered Ruby/Ice 3D Voxel Matrix · 22mm Cavity & Floating Staple Brackets",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VoxelNoirShadowbox,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/voxel_noir_shadowbox.glb"),
        material_set: "charcoal_stainless_shadowbox",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.0, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.68,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: VOXEL_NOIR_SHADOWBOX_PARAMS,
    },
    PresetMetadata {
        id: "voxel-horizon-mirror",
        title: "Voxel Horizon Mirror",
        subtitle: "Bi-Symmetric 3D Point-Cloud Monoliths · Dual Red Laser Datum & Clamps",
        realm: VisualRealm::OpticalShaders,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VoxelHorizonMirror,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/voxel_horizon_mirror.glb"),
        material_set: "obsidian_gunmetal_horizon",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.0, 0.008),
            yaw_rad: 0.06,
            pitch_rad: -0.09,
            distance: 0.69,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: VOXEL_HORIZON_MIRROR_PARAMS,
    },
    PresetMetadata {
        id: "voxel-crystal-strata",
        title: "Voxel Crystal Strata",
        subtitle: "45° Smoked-Borosilicate Monolith · 5-Tier 3D Z-Cascade & Red Reticles",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VoxelCrystalStrata,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/voxel_crystal_strata.glb"),
        material_set: "smoked_crystal_titanium",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.0, 0.008),
            yaw_rad: 0.08,
            pitch_rad: -0.11,
            distance: 0.67,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: VOXEL_CRYSTAL_STRATA_PARAMS,
    },
    PresetMetadata {
        id: "pcb-enig-bus-rta",
        title: "ENIG-32 Gold Bus PCB RTA",
        subtitle: "Matte-Black FR-4 · 24k Gold Serpentine Bus, 0402 SMDs & Ceramic ASIC",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::PcbEnigBusRta,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/pcb_enig_bus_rta.glb"),
        material_set: "obsidian_enig_gold_fr4",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.001, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.69,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: PCB_ENIG_BUS_RTA_PARAMS,
    },
    PresetMetadata {
        id: "pcb-kapton-flex-asic",
        title: "Kapton HN Flex & Ceramic ASIC",
        subtitle: "Translucent Amber Polyimide · Rolled Copper Bus & Open-Cavity Gold Die",
        realm: VisualRealm::LabMastering,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::PcbKaptonFlexAsic,
        has_physical_faceplate: true,
        glb_path: Some("assets/models/pcb_kapton_flex_asic.glb"),
        material_set: "gunmetal_kapton_alumina",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.001, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.70,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: PCB_KAPTON_FLEX_ASIC_PARAMS,
    },
    PresetMetadata {
        id: "caustic-granite-river",
        title: "Water-Lens Caustic River",
        subtitle: "Clamped Quartz Cylinder · 2700K Copper Cove · 32-Band Granite Caustics",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::CausticGraniteRiver,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/caustic_granite_river.glb"),
        material_set: "gunmetal_quartz_copper_granite",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.002, 0.010),
            yaw_rad: 0.06,
            pitch_rad: -0.10,
            distance: 0.69,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: CAUSTIC_GRANITE_RIVER_PARAMS,
    },
    PresetMetadata {
        id: "caustic-borosilicate-organ",
        title: "Borosilicate Pipe Organ",
        subtitle: "24-Tube Meniscus Organ · Copper Manifold · Emerald Granite Caustics",
        realm: VisualRealm::HarmonicOptics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::CausticBorosilicateOrgan,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/caustic_borosilicate_organ.glb"),
        material_set: "emerald_granite_copper_manifold",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.004, 0.014),
            yaw_rad: 0.07,
            pitch_rad: -0.12,
            distance: 0.72,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: CAUSTIC_BOROSILICATE_ORGAN_PARAMS,
    },
    PresetMetadata {
        id: "nature-basalt-magma",
        title: "Volcanic Basalt & Magma RTA",
        subtitle: "Cleaved Basalt Collar · Gunmetal Exo-Cradle · 28 Tectonic Faults",
        realm: VisualRealm::SoundArt,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::NatureBasaltMagma,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/nature_basalt_magma.glb"),
        material_set: "gunmetal_vesicular_basalt",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.002, 0.012),
            yaw_rad: 0.07,
            pitch_rad: -0.10,
            distance: 0.70,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: NATURE_BASALT_MAGMA_PARAMS,
    },
    PresetMetadata {
        id: "nature-onyx-vein",
        title: "Bookmatched Smoky Onyx RTA",
        subtitle: "Oiled-Bronze Monoblock · 24 Quartz/Amber/Ruby Trans-Illuminated Veins",
        realm: VisualRealm::SoundArt,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::NatureOnyxVein,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/nature_onyx_vein.glb"),
        material_set: "oiled_bronze_smoky_onyx",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.000, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.10,
            distance: 0.69,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: NATURE_ONYX_VEIN_PARAMS,
    },
    PresetMetadata {
        id: "nature-biolum-bark",
        title: "Bioluminescent Bark Vitrine",
        subtitle: "Sapphire Vitrine · Redwood Bark Shoulders · 24 Foxfire Mycelium Canyons",
        realm: VisualRealm::KineticPhysics,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::NatureBiolumBark,
        has_physical_faceplate: false,
        glb_path: Some("assets/models/nature_biolum_bark.glb"),
        material_set: "matte_black_sapphire_sequoia",
        tripod: TripodPose {
            target: Vec3::new(0.0, 0.000, 0.008),
            yaw_rad: 0.07,
            pitch_rad: -0.11,
            distance: 0.70,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 20.0,
        },
        bounds: DECK_BOUNDS,
        params: NATURE_BIOLUM_BARK_PARAMS,
    },
    PresetMetadata {
        id: "hw-ta-n77",
        title: "Sony TA-N77ES Power Amp",
        subtitle: "1989 Gibraltar Chassis + Santos Rosewood · Twin 270W Panoramic Analog Meters",
        realm: VisualRealm::SonyEsHeritage,
        engine: SceneEngineKind::GlbHardwareDeck,
        display_kind: HardwareDisplayKind::VuTaN77Es,
        has_physical_faceplate: true,
        glb_path: None,
        material_set: "satin_black_hairline_aluminum",
        tripod: TripodPose {
            target: Vec3::new(0.0, -0.004, -0.012),
            yaw_rad: 0.18,
            pitch_rad: -0.12,
            distance: 0.76,
            fov_y_rad: 0.628_318_55,
            near: 0.02,
            far: 40.0,
        },
        bounds: DECK_BOUNDS,
        params: TA_N77ES_PARAMS,
    },
];

const TA_N77ES_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "atten_left",
        label: "Attenuator L",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.86,
            step: 0.01,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "atten_right",
        label: "Attenuator R",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.86,
            step: 0.01,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "lamp_warmth",
        label: "Lamp Trim",
        kind: PresetParamKind::FloatSlider {
            min: 0.45,
            max: 1.12,
            default: 0.94,
            step: 0.02,
            unit: "",
        },
    },
];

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

#[cfg(test)]
mod tests {
    use super::*;
    use sonora_core::PresentationMode;
    use std::collections::HashSet;

    #[test]
    fn catalog_exposes_seventy_five_bespoke_presets_without_diagnostic_placeholders() {
        assert_eq!(PRESET_CATALOG.len(), 91, "expected 91 active bespoke presets");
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
        for id in WAVE02_SPECTRUM_IDS {
            assert!(
                find_preset_by_id(id).is_some(),
                "missing Wave 02 spectrum preset {id}"
            );
        }
        for id in WAVE03_CAR_IDS {
            assert!(
                find_preset_by_id(id).is_some(),
                "missing Wave 03 car audio preset {id}"
            );
        }
        for id in WAVE04_CAR_IDS {
            assert!(
                find_preset_by_id(id).is_some(),
                "missing Wave 04 car audio OEL preset {id}"
            );
        }
        for id in WAVE05_CAR_IDS {
            assert!(
                find_preset_by_id(id).is_some(),
                "missing Wave 05 car audio preset {id}"
            );
        }
        for id in WAVE06_CAR_IDS {
            assert!(
                find_preset_by_id(id).is_some(),
                "missing Wave 06 car audio preset {id}"
            );
        }
        for id in WAVE07_CAR_IDS {
            assert!(
                find_preset_by_id(id).is_some(),
                "missing Wave 07 car audio preset {id}"
            );
        }
        for id in WAVE08_AUTOMOTIVE_IDS {
            assert!(
                find_preset_by_id(id).is_some(),
                "missing Wave 08 automotive preset {id}"
            );
        }
        for id in WAVE09_MASTERING_IDS {
            assert!(
                find_preset_by_id(id).is_some(),
                "missing Wave 09 mastering preset {id}"
            );
        }
        for id in WAVE10_MASTERING_IDS {
            assert!(
                find_preset_by_id(id).is_some(),
                "missing Wave 10 mastering preset {id}"
            );
        }
        for id in WAVE11_RTA_IDS {
            let p = find_preset_by_id(id)
                .unwrap_or_else(|| panic!("missing Wave 11 RTA sculpture preset {id}"));
            assert_eq!(
                p.params.len(),
                3,
                "Wave 11 preset {id} must declare exactly 3 functional Shift+A params"
            );
        }
        for id in WAVE12_RTA_IDS {
            let p = find_preset_by_id(id)
                .unwrap_or_else(|| panic!("missing Wave 12 RTA sculpture preset {id}"));
            assert_eq!(
                p.params.len(),
                3,
                "Wave 12 preset {id} must declare exactly 3 functional Shift+A params"
            );
        }
        for id in WAVE13_SCOPE_IDS {
            let p = find_preset_by_id(id)
                .unwrap_or_else(|| panic!("missing Wave 13 stereo & scope preset {id}"));
            assert_eq!(
                p.params.len(),
                3,
                "Wave 13 preset {id} must declare exactly 3 functional Shift+A params"
            );
        }
        for id in WAVE14_SCOPE_IDS {
            let p = find_preset_by_id(id)
                .unwrap_or_else(|| panic!("missing Wave 14 stereo & CQT scope preset {id}"));
            assert_eq!(
                p.params.len(),
                3,
                "Wave 14 preset {id} must declare exactly 3 functional Shift+A params"
            );
        }
        for id in WAVE15_NDSP_IDS {
            let p = find_preset_by_id(id)
                .unwrap_or_else(|| panic!("missing Wave 15 Next-Gen DSP preset {id}"));
            assert_eq!(
                p.params.len(),
                3,
                "Wave 15 preset {id} must declare exactly 3 functional Shift+A params"
            );
        }
        for id in WAVE16_FLAGSHIP_IDS {
            let p = find_preset_by_id(id)
                .unwrap_or_else(|| panic!("missing Wave 16 Flagship preset {id}"));
            assert_eq!(
                p.params.len(),
                3,
                "Wave 16 preset {id} must declare exactly 3 functional Shift+A params"
            );
        }
        for id in WAVE20_PHYSICAL_OPTICS_IDS {
            let p = find_preset_by_id(id)
                .unwrap_or_else(|| panic!("missing Wave 20 Physical-Optics preset {id}"));
            assert_eq!(
                p.params.len(),
                3,
                "Wave 20 preset {id} must declare exactly 3 functional Shift+A params"
            );
        }
        for id in WAVE21_VOXEL_PCB_IDS {
            let p = find_preset_by_id(id)
                .unwrap_or_else(|| panic!("missing Wave 21 Voxel/PCB preset {id}"));
            assert_eq!(
                p.params.len(),
                3,
                "Wave 21 preset {id} must declare exactly 3 functional Shift+A params"
            );
        }
        for id in WAVE22_CAUSTIC_NATURE_IDS {
            let p = find_preset_by_id(id)
                .unwrap_or_else(|| panic!("missing Wave 22 Caustic/Nature preset {id}"));
            assert_eq!(
                p.params.len(),
                3,
                "Wave 22 preset {id} must declare exactly 3 functional Shift+A params"
            );
        }
        assert_eq!(WAVE17A_COHORT_A_IDS.len(), 23);
        assert_eq!(WAVE17B_COHORT_B_IDS.len(), 22);
        assert_eq!(WAVE17A_COHORT_A_IDS.len() + WAVE17B_COHORT_B_IDS.len(), 45);
        for (i, &id) in WAVE17A_COHORT_A_IDS.iter().enumerate() {
            assert_eq!(
                PRESET_CATALOG[i].id, id,
                "PRESET_CATALOG[{i}] must match WAVE17A_COHORT_A_IDS[{i}]"
            );
            assert_eq!(
                PRESET_CATALOG[i].params.len(),
                3,
                "Wave 17A Cohort A preset {id} must declare exactly 3 functional Shift+A params"
            );
        }
        for (j, &id) in WAVE17B_COHORT_B_IDS.iter().enumerate() {
            let idx = 23 + j;
            assert_eq!(
                PRESET_CATALOG[idx].id, id,
                "PRESET_CATALOG[{idx}] must match WAVE17B_COHORT_B_IDS[{j}]"
            );
            assert_eq!(
                PRESET_CATALOG[idx].params.len(),
                3,
                "Wave 17B Cohort B preset {id} must declare exactly 3 functional Shift+A params"
            );
        }
        for p in PRESET_CATALOG {
            assert_eq!(
                p.params.len(),
                3,
                "preset {} must declare exactly 3 functional Shift+A params (100% catalog parity)",
                p.id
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
            if p.id == "hw-ta-n77" {
                assert!(p.glb_path.is_none(), "hw-ta-n77 is 2.5D-only without a GLB");
                continue;
            }
            let glb = p.glb_path.expect("bespoke preset must reference a GLB");
            assert!(
                unique_glbs.insert(glb),
                "duplicate GLB reused across user-facing presets: {glb}"
            );
        }
        assert!(!presets_in_realm(VisualRealm::SonyEsHeritage).is_empty());
        assert!(!presets_in_realm(VisualRealm::CarAudioOel).is_empty());
        assert!(!presets_in_realm(VisualRealm::SoundArt).is_empty());
        assert!(!presets_in_realm(VisualRealm::LabMastering).is_empty());
        assert!(!presets_in_realm(VisualRealm::HarmonicOptics).is_empty());
        assert!(!presets_in_realm(VisualRealm::KineticPhysics).is_empty());
        assert!(!presets_in_realm(VisualRealm::OpticalShaders).is_empty());

        let fp_true = PRESET_CATALOG.iter().filter(|p| p.has_physical_faceplate).count();
        let fp_false = PRESET_CATALOG.iter().filter(|p| !p.has_physical_faceplate).count();
        assert_eq!(PRESET_CATALOG.len(), 91);
        assert_eq!(fp_true, 39, "expected exactly 39 physical-faceplate presets");
        assert_eq!(fp_false, 52, "expected exactly 52 bare-spectrum presets");
        for p in PRESET_CATALOG {
            if p.has_physical_faceplate {
                assert_eq!(
                    p.effective_presentation_mode(PresentationMode::FrontFaceplate2D),
                    PresentationMode::FrontFaceplate2D
                );
                assert_eq!(
                    p.effective_presentation_mode(PresentationMode::BareSpectrum),
                    PresentationMode::BareSpectrum
                );
                let _ = preset_faceplate_profile(p);
            } else {
                assert_eq!(
                    p.effective_presentation_mode(PresentationMode::FrontFaceplate2D),
                    PresentationMode::BareSpectrum
                );
            }
        }
    }
}
