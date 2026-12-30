use glam::Vec3;
use sonora_core::{
    PresetParamDescriptor, PresetParamKind, SceneAabb,
};

pub(crate) const DECK_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const SANCTUARY_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const MINIMETERS_QUAD_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const COHORT_A_VFD_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const COHORT_A_OEL_PARAMS: &[PresetParamDescriptor] = &[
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

/// Wave 17B Legacy Cohort B — final 22 presets promoted from legacy exemption to Wave 11+ strict compliance.

pub(crate) const METER_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const DECK_BOUNDS: SceneAabb = SceneAabb::new(Vec3::new(-1.5, -0.8, -1.5), Vec3::new(1.5, 0.8, 1.5));
pub(crate) const SANCTUARY_BOUNDS: SceneAabb =
    SceneAabb::new(Vec3::new(-4.4, -0.1, -6.8), Vec3::new(4.2, 4.4, 5.2));

/// The 3 Golden Nominal-GPU Archetype preset IDs verified in Stage F4.

/// Wave 01 Sony multi-band VFD spectrum preamps and receivers.

/// Wave 02 bespoke multi-band VFD graphic equalizers and spectrum stacks.

/// Wave 03 golden-era car audio multi-band spectrum equalizers (Group A).

/// Wave 04 Pioneer OEL dot-matrix & Sony Black-Panel / Mobile ES car spectrum decks (Group B).

/// Wave 05 Alpine 7909J+3347 stack, Biolite CDA-9887 & Sony Motion Blade / Mobile ES XAV-9500ES.

/// Wave 06 Sony XE-8MkII/Xplod CDX-M630, Alpine CDA-7930 & Pioneer DEH-P9400MP car spectrum decks.

/// Wave 07 JVC El Kameleon, Kenwood eXcelon KDC-X969, Eclipse CD8455 & AudioControl SA-3055/Epicenter.

pub(crate) const WANGAN_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const WANGAN_COCKPIT_BOUNDS: SceneAabb =
    SceneAabb::new(Vec3::new(-0.38, -0.16, -0.32), Vec3::new(0.38, 0.30, 0.38));

/// Wave 08 1992 JDM Center Tower, 1999 Skyline GT-R R34 Polyphony MFD (DSP RTA), and Wangan Tunnel Cockpit.

/// Wave 09 bespoke 3D mastering bridges, DJ tri-band deck, SDR panadapter, harmonic spiral, and Tektronix RSA5126B DPX.

/// Wave 10 bespoke 3D loudness radar, logarithmic spectrogram, M/S vectorscope, 8-band correlometer, and Euler Tonnetz.

pub(crate) const GLACIER_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const TUNGSTEN_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const OBSIDIAN_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const PRISM_SILK_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const DIETER_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const CLASSIC_HIFI_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const HORIZON_LINE_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const VELVET_PULSE_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const BLUEPRINT_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const LIQUID_SILK_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const RIDGE_HORIZON_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const POLAR_STEREO_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const BIFROST_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const STEREO_CASCADE_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const PHOSPHOR_SCOPE_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const SOLARIS_PARAMS: &[PresetParamDescriptor] = &[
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

