use sonora_core::{
    PresetParamDescriptor, PresetParamKind,
};

pub(crate) const DEEP_CURRENT_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const ORBITAL_HALO_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const EMBER_GLOW_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const MELODIC_BLOOM_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const NDSP_STEMS_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const NDSP_WATERFALL_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const NDSP_OVERTONES_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const NDSP_ISO226_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const NDSP_TRANSIENT_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const UP897_POLARITY_OPTS: &[&str] = &["Paper", "Film"];
pub(crate) const SONY_UP897_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const SE9_CURVE_OPTS: &[&str] = &["Flat", "Room-Comp", "Loudness", "JDM"];
pub(crate) const SE9_STEP_OPTS: &[&str] = &["1 dB", "2 dB", "3 dB"];
pub(crate) const SANSUI_SE9_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const SH8066_CURVE_OPTS: &[&str] = &["Flat", "Vocal", "Warm", "Air"];
pub(crate) const SH8066_WIN_OPTS: &[&str] = &["20 dB", "30 dB", "45 dB"];
pub(crate) const TECHNICS_SH8066_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const DN60_BALL_OPTS: &[&str] = &["1 Fast", "2 Med", "3 Slow"];
pub(crate) const DN60_SCALE_OPTS: &[&str] = &["1 dB/div", "2 dB/div"];
pub(crate) const DN60_WEIGHT_OPTS: &[&str] = &["Flat", "A-Weight"];
pub(crate) const KLARK_DN60_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const P99RS_OEL_MODE_OPTS: &[&str] = &["31-Band RTA", "Dual L/R Bars", "Twin Arcs"];
pub(crate) const P99RS_XOVER_OPTS: &[&str] = &["Off", "4-Way LR24"];
pub(crate) const PIONEER_P99RS_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const CDA9887_VIEW_OPTS: &[&str] = &["24-Band + Cabin", "Imprint 5-Band", "6-Ch PreOut"];
pub(crate) const CDA9887_ILLUM_OPTS: &[&str] = &["Cobalt Blue", "Emerald + Blue", "Crimson + Blue", "Amber + Red"];
pub(crate) const ALPINE_CDA9887_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const XRC900_DSP_MODE_OPTS: &[&str] =
    &["FIR RTA + PEQ", "4-Way FIR X-Over", "Cabin Align + Peak"];
pub(crate) const XRC900_ILLUM_OPTS: &[&str] = &["Mobile ES Amber", "Mobile ES Emerald"];
pub(crate) const SONY_XRC900_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "xrc900_dsp_mode",
        label: "DSP Mode",
        kind: PresetParamKind::ChoiceEnum { options: XRC900_DSP_MODE_OPTS, default_index: 0 },
    },
    PresetParamDescriptor {
        id: "xrc900_illum",
        label: "Illumination",
        kind: PresetParamKind::ChoiceEnum { options: XRC900_ILLUM_OPTS, default_index: 0 },
    },
    PresetParamDescriptor {
        id: "phosphor_core",
        label: "VFD Core",
        kind: PresetParamKind::FloatSlider { min: 0.0, max: 1.0, default: 0.42, step: 0.02, unit: "" },
    },
];

pub(crate) const KDC_DISP_MODE_OPTS: &[&str] = &[
    "3D Waterfall",
    "G-Analyzer Twin",
    "64-Color Skyline",
    "System Q-EX / E's+",
];
pub(crate) const KDC_ILLUM_OPTS: &[&str] = &["eXcelon Crimson", "Kenwood Emerald"];
pub(crate) const KENWOOD_KDC_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "kdc_disp_mode",
        label: "FL Mode",
        kind: PresetParamKind::ChoiceEnum { options: KDC_DISP_MODE_OPTS, default_index: 0 },
    },
    PresetParamDescriptor {
        id: "kdc_illum",
        label: "Illumination",
        kind: PresetParamKind::ChoiceEnum { options: KDC_ILLUM_OPTS, default_index: 0 },
    },
    PresetParamDescriptor {
        id: "phosphor_core",
        label: "FL Core",
        kind: PresetParamKind::FloatSlider { min: 0.0, max: 1.0, default: 0.45, step: 0.02, unit: "" },
    },
];

pub(crate) const ROLLY_PALETTE_OPTS: &[&str] = &["Cold White", "Cyan-Violet", "Warm Gold"];
pub(crate) const SONY_ROLLY_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const FLUID_MATRIX_RTA_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const KINETIC_FLIPDOT_RTA_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const PHYS_ULTRASONIC_LEVITATOR_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const OPTICS_FIBER_MAGICEYE_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const VOXEL_PULSE_VOID_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const VOXEL_NOIR_SHADOWBOX_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const VOXEL_HORIZON_MIRROR_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const VOXEL_CRYSTAL_STRATA_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const PCB_ENIG_BUS_RTA_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const PCB_KAPTON_FLEX_ASIC_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const CAUSTIC_GRANITE_RIVER_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const CAUSTIC_BOROSILICATE_ORGAN_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const NATURE_BASALT_MAGMA_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const NATURE_ONYX_VEIN_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const NATURE_BIOLUM_BARK_PARAMS: &[PresetParamDescriptor] = &[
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

/// Diagnostic showcase kept available strictly for Stage F3's verification test harness.

pub(crate) const TA_N77ES_PARAMS: &[PresetParamDescriptor] = &[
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

pub(crate) const TA_E9000_VFD_MODE_OPTS: &[&str] = &[
    "18-Band Cinema RTA",
    "DCS 5.1 Reflection Stage",
    "3-Band PEQ + RTA",
];

pub(crate) const TA_E9000_SF_OPTS: &[&str] = &[
    "2CH DIRECT",
    "CINEMA EX-A",
    "VIRTUAL M.D.",
    "HALL A",
    "JAZZ CLUB",
];

pub(crate) const TA_E9000ES_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "e9000_vfd_mode",
        label: "VFD Mode",
        kind: PresetParamKind::ChoiceEnum {
            options: TA_E9000_VFD_MODE_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "e9000_sound_field",
        label: "Sound Field",
        kind: PresetParamKind::ChoiceEnum {
            options: TA_E9000_SF_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "phosphor_core",
        label: "VFD Core",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.46,
            step: 0.02,
            unit: "",
        },
    },
];

pub(crate) const SEQ_333_OVERLAY_OPTS: &[&str] = &["RTA + EQ Curve", "RTA Only", "EQ Curve + Peak"];
pub(crate) const SEQ_333_DIMMER_OPTS: &[&str] = &["100%", "72%", "48%"];
pub(crate) const SEQ_333ES_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "seq333_phosphor_gain",
        label: "VFD Phosphor Gain",
        kind: PresetParamKind::FloatSlider { min: 0.45, max: 1.65, default: 1.00, step: 0.05, unit: "x" },
    },
    PresetParamDescriptor {
        id: "seq333_eq_overlay",
        label: "EQ Curve Overlay",
        kind: PresetParamKind::ChoiceEnum { options: SEQ_333_OVERLAY_OPTS, default_index: 0 },
    },
    PresetParamDescriptor {
        id: "seq333_dimmer",
        label: "Dimmer",
        kind: PresetParamKind::ChoiceEnum { options: SEQ_333_DIMMER_OPTS, default_index: 0 },
    },
];

pub(crate) use crate::params_mastering_e::*;
