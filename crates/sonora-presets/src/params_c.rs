use sonora_core::{PresetParamDescriptor, PresetParamKind};

pub(crate) const TA_E1000_DIMMER_OPTS: &[&str] = &["100%", "72%", "48%"];

pub(crate) const TA_E1000ESD_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "e1000_phosphor_gain",
        label: "VFD Phosphor Gain",
        kind: PresetParamKind::FloatSlider {
            min: 0.45,
            max: 1.65,
            default: 1.00,
            step: 0.05,
            unit: "x",
        },
    },
    PresetParamDescriptor {
        id: "e1000_drc_slope",
        label: "D.R.C. Slope",
        kind: PresetParamKind::FloatSlider {
            min: -9.0,
            max: 9.0,
            default: 0.0,
            step: 1.0,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "e1000_dimmer",
        label: "Dimmer",
        kind: PresetParamKind::ChoiceEnum {
            options: TA_E1000_DIMMER_OPTS,
            default_index: 0,
        },
    },
];

pub(crate) const STR_D2020_DIMMER_OPTS: &[&str] = &["100%", "72%", "48%"];

pub(crate) const STR_D2020_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "d2020_phosphor_gain",
        label: "VFD Phosphor Gain",
        kind: PresetParamKind::FloatSlider {
            min: 0.45,
            max: 1.65,
            default: 1.00,
            step: 0.05,
            unit: "x",
        },
    },
    PresetParamDescriptor {
        id: "d2020_dbfb_contour",
        label: "DBFB Contour",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 12.0,
            default: 6.0,
            step: 0.5,
            unit: "dB",
        },
    },
    PresetParamDescriptor {
        id: "d2020_dimmer",
        label: "Dimmer",
        kind: PresetParamKind::ChoiceEnum {
            options: STR_D2020_DIMMER_OPTS,
            default_index: 0,
        },
    },
];

pub(crate) const SEQ_411_PIP_OPTS: &[&str] =
    &["Split RTA + Pips", "Pure Split RTA", "Dual L/R EQ Curve"];
pub(crate) const SEQ_411_DIMMER_OPTS: &[&str] = &["100%", "70%"];

pub(crate) const SEQ_411_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "seq411_phosphor_gain",
        label: "FL Phosphor Gain",
        kind: PresetParamKind::FloatSlider {
            min: 0.45,
            max: 1.65,
            default: 1.00,
            step: 0.05,
            unit: "x",
        },
    },
    PresetParamDescriptor {
        id: "seq411_fader_pips",
        label: "Fader Pip Overlay",
        kind: PresetParamKind::ChoiceEnum {
            options: SEQ_411_PIP_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "seq411_dimmer",
        label: "Dimmer",
        kind: PresetParamKind::ChoiceEnum {
            options: SEQ_411_DIMMER_OPTS,
            default_index: 0,
        },
    },
];

pub(crate) const GE90_DSP_OPTS: &[&str] = &[
    "FLAT / BYPASS",
    "HALL",
    "LIVE",
    "DISCO",
    "CHURCH",
    "STADIUM",
    "THEATER",
];
pub(crate) const GE90_EQ_OPTS: &[&str] =
    &["HEAVY", "CLEAR", "SOFT", "VOCAL", "HEADPHONE", "CAR"];
pub(crate) const GE90_SPEC_OPTS: &[&str] =
    &["24-BAND BAR + PEAK", "EQ CURVE + RTA", "AURORA HOLD"];

pub(crate) const TECHNICS_GE90_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "ge90_dsp_mode",
        label: "Sound Field",
        kind: PresetParamKind::ChoiceEnum {
            options: GE90_DSP_OPTS,
            default_index: 1,
        },
    },
    PresetParamDescriptor {
        id: "ge90_eq_preset",
        label: "Fixed EQ",
        kind: PresetParamKind::ChoiceEnum {
            options: GE90_EQ_OPTS,
            default_index: 1,
        },
    },
    PresetParamDescriptor {
        id: "ge90_spectrum_mode",
        label: "Spectrum Mode",
        kind: PresetParamKind::ChoiceEnum {
            options: GE90_SPEC_OPTS,
            default_index: 0,
        },
    },
];

pub(crate) const AV850_SURROUND_OPTS: &[&str] = &[
    "STEREO DIRECT",
    "DOLBY SURROUND",
    "HALL",
    "SIMULATED",
];

pub(crate) const STR_AV850_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "av850_surround_mode",
        label: "Surround Mode",
        kind: PresetParamKind::ChoiceEnum {
            options: AV850_SURROUND_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "av850_dbfb_boost",
        label: "DBFB Boost",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.55,
            step: 0.05,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "av850_vfd_dimmer",
        label: "VFD Dimmer",
        kind: PresetParamKind::FloatSlider {
            min: 0.25,
            max: 1.0,
            default: 0.92,
            step: 0.01,
            unit: "",
        },
    },
];

pub(crate) const D1011S_PRO_LOGIC_OPTS: &[&str] = &[
    "2CH STEREO",
    "PRO LOGIC NORMAL",
    "PRO LOGIC WIDE",
    "PRO LOGIC PHANTOM",
    "3CH LOGIC",
    "HALL",
    "THEATER",
];

pub(crate) const STR_D1011S_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "d1011s_pro_logic",
        label: "Pro-Logic Mode",
        kind: PresetParamKind::ChoiceEnum {
            options: D1011S_PRO_LOGIC_OPTS,
            default_index: 1,
        },
    },
    PresetParamDescriptor {
        id: "d1011s_dbfb_level",
        label: "DBFB Contour",
        kind: PresetParamKind::FloatSlider {
            min: 0.0,
            max: 1.0,
            default: 0.50,
            step: 0.05,
            unit: "",
        },
    },
    PresetParamDescriptor {
        id: "d1011s_vfd_dimmer",
        label: "VFD Dimmer",
        kind: PresetParamKind::FloatSlider {
            min: 0.25,
            max: 1.0,
            default: 0.92,
            step: 0.01,
            unit: "",
        },
    },
];

pub(crate) const MHC99_VFD_VIEW_OPTS: &[&str] = &[
    "3D WATERFALL + RTA",
    "15-BAND PEAK HOLD",
    "BI-AMP CROSSOVER MATRIX",
];

pub(crate) const MHC99_GROOVE_DBFB_OPTS: &[&str] = &[
    "FLAT / SOURCE DIRECT",
    "DBFB NORMAL",
    "DBFB HIGH",
    "GROOVE EXTREME",
];

pub(crate) const SONY_MHC_99ES_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "mhc99_vfd_view",
        label: "VFD Display View",
        kind: PresetParamKind::ChoiceEnum {
            options: MHC99_VFD_VIEW_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "mhc99_groove_dbfb",
        label: "DBFB / Groove",
        kind: PresetParamKind::ChoiceEnum {
            options: MHC99_GROOVE_DBFB_OPTS,
            default_index: 1,
        },
    },
    PresetParamDescriptor {
        id: "mhc99_vfd_dimmer",
        label: "VFD Dimmer",
        kind: PresetParamKind::FloatSlider {
            min: 0.25,
            max: 1.0,
            default: 0.92,
            step: 0.01,
            unit: "",
        },
    },
];

pub(crate) const XE744_DISP_PATTERN_OPTS: &[&str] = &[
    "BAR + PEAK HOLD",
    "MIRROR HORIZON",
    "FLOATING VALLEY",
    "EQ CURVE + RTA",
];

pub(crate) const XE744_SUB_LPF_OPTS: &[&str] = &[
    "LPF OFF",
    "70 Hz (-18 dB/oct)",
    "100 Hz (-18 dB/oct)",
    "150 Hz (-18 dB/oct)",
];

pub(crate) const SONY_XE744_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "xe744_disp_pattern",
        label: "Display Pattern",
        kind: PresetParamKind::ChoiceEnum {
            options: XE744_DISP_PATTERN_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "xe744_sub_lpf",
        label: "Subwoofer LPF",
        kind: PresetParamKind::ChoiceEnum {
            options: XE744_SUB_LPF_OPTS,
            default_index: 1,
        },
    },
    PresetParamDescriptor {
        id: "xe744_illum_dimmer",
        label: "Amber / VFD Dimmer",
        kind: PresetParamKind::FloatSlider {
            min: 0.25,
            max: 1.0,
            default: 0.92,
            step: 0.01,
            unit: "",
        },
    },
];

pub(crate) const XE90_EQ_CONTOUR_OPTS: &[&str] = &[
    "Flat 0 dB",
    "Cruiser Loudness",
    "Vocal Presence",
    "Punch Sub +6 dB",
    "Acoustic Smooth",
];

pub(crate) const XE90_SUB_XOVER_OPTS: &[&str] = &[
    "SUB OFF",
    "80 Hz (-12 dB/oct)",
    "120 Hz (-12 dB/oct)",
];

pub(crate) const SONY_XE90MK2_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "xe90_eq_contour",
        label: "EQ Contour",
        kind: PresetParamKind::ChoiceEnum {
            options: XE90_EQ_CONTOUR_OPTS,
            default_index: 1,
        },
    },
    PresetParamDescriptor {
        id: "xe90_sub_xover",
        label: "Sub Crossover",
        kind: PresetParamKind::ChoiceEnum {
            options: XE90_SUB_XOVER_OPTS,
            default_index: 1,
        },
    },
    PresetParamDescriptor {
        id: "xe90_amber_dimmer",
        label: "Amber / VFD Dimmer",
        kind: PresetParamKind::FloatSlider {
            min: 0.25,
            max: 1.0,
            default: 0.92,
            step: 0.01,
            unit: "",
        },
    },
];

pub(crate) const ALPINE_3331_DISP_MODE_OPTS: &[&str] = &[
    "11-BAND RTA + PEAK",
    "EQ CURVE + RTA",
    "DUAL PEAK HOLD",
];

pub(crate) const ALPINE_3331_SUB_PHASE_LPF_OPTS: &[&str] = &[
    "SUB OFF",
    "80 Hz / 0\u{00b0} NORM",
    "80 Hz / 180\u{00b0} REV",
    "120 Hz / 0\u{00b0} NORM",
];

pub(crate) const ALPINE_3331_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "a3331_disp_mode",
        label: "Display Mode",
        kind: PresetParamKind::ChoiceEnum {
            options: ALPINE_3331_DISP_MODE_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "a3331_sub_phase_lpf",
        label: "Sub Phase / LPF",
        kind: PresetParamKind::ChoiceEnum {
            options: ALPINE_3331_SUB_PHASE_LPF_OPTS,
            default_index: 1,
        },
    },
    PresetParamDescriptor {
        id: "a3331_emerald_dimmer",
        label: "Emerald / VFD Dimmer",
        kind: PresetParamKind::FloatSlider {
            min: 0.25,
            max: 1.0,
            default: 0.92,
            step: 0.01,
            unit: "",
        },
    },
];
pub const FHP999_THEATER_OPTS: &[&str] = &[
    "3D STAGE REFLECTION",
    "DUAL-SLOPE PRISM RTA",
    "SFC STUDIO HORIZON",
];

pub const FHP999_SFC_OPTS: &[&str] = &["STUDIO", "JAZZ", "CLUB", "CONCERT", "FLAT"];

pub const CARROZZERIA_FHP999_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "fhp999_disp_theater",
        label: "ENT Theater Mode",
        kind: PresetParamKind::ChoiceEnum {
            options: FHP999_THEATER_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "fhp999_sfc_mode",
        label: "SFC Sound Field",
        kind: PresetParamKind::ChoiceEnum {
            options: FHP999_SFC_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "fhp999_oel_dimmer",
        label: "OEL Luminance",
        kind: PresetParamKind::FloatSlider {
            min: 0.55,
            max: 1.35,
            default: 1.00,
            step: 0.05,
            unit: "x",
        },
    },
];

pub const P8600_OEL_MODE_OPTS: &[&str] = &[
    "3D HORIZON + 16-BAND RTA",
    "13-BAND AUTO-EQ + DOT MATRIX",
    "DUAL ANALOG VU + RTA BRIDGE",
];

pub const P8600_EASY_EQ_OPTS: &[&str] = &[
    "SUPER BASS",
    "POWERFUL",
    "NATURAL",
    "VOCAL",
    "FLAT",
];

pub const PIONEER_P8600_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "p8600_oel_mode",
        label: "ENT OEL Display Mode",
        kind: PresetParamKind::ChoiceEnum {
            options: P8600_OEL_MODE_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "p8600_easy_eq",
        label: "Easy-EQ / BBE Curve",
        kind: PresetParamKind::ChoiceEnum {
            options: P8600_EASY_EQ_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "p8600_oel_brightness",
        label: "OEL Brightness",
        kind: PresetParamKind::FloatSlider {
            min: 0.55,
            max: 1.35,
            default: 1.00,
            step: 0.05,
            unit: "x",
        },
    },
];

pub const M600_ABP_PATTERN_OPTS: &[&str] = &[
    "3D ISOMETRIC FL & DSO",
    "ABP CLASSIC & MOTION",
    "D-BASS CONTOUR MATRIX",
];

pub const M600_DBASS_OPTS: &[&str] = &["OFF", "D-BASS 1", "D-BASS 2", "D-BASS 3"];

pub const M600_DSO_OPTS: &[&str] = &["OFF", "DSO 1", "DSO 2", "DSO 3"];

pub const SONY_BLACKPANEL_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "m600_abp_pattern",
        label: "ABP Spectrum Pattern",
        kind: PresetParamKind::ChoiceEnum {
            options: M600_ABP_PATTERN_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "m600_dbass_level",
        label: "D-BASS Auto-Level",
        kind: PresetParamKind::ChoiceEnum {
            options: M600_DBASS_OPTS,
            default_index: 2,
        },
    },
    PresetParamDescriptor {
        id: "m600_dso_stage",
        label: "DSO Soundstage Lift",
        kind: PresetParamKind::ChoiceEnum {
            options: M600_DSO_OPTS,
            default_index: 2,
        },
    },
];

pub const A7909_SFC_VENUE_OPTS: &[&str] = &[
    "BYPASS (CDS)",
    "CONCERT HALL",
    "LIVE CLUB",
    "JAZZ STUDIO",
    "STADIUM",
];

pub const A7909_DISP_MODE_OPTS: &[&str] = &[
    "11-BAND RTA + S.F.C. SPLINE",
    "DUAL L/R SPLIT 11-BAND RTA",
    "JUBA CDS PEAK & NODE MATRIX",
];

pub const ALPINE_7909_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "a7909_sfc_venue",
        label: "3347 S.F.C. Sound Field",
        kind: PresetParamKind::ChoiceEnum {
            options: A7909_SFC_VENUE_OPTS,
            default_index: 1,
        },
    },
    PresetParamDescriptor {
        id: "a7909_disp_mode",
        label: "3347 Analyzer Mode",
        kind: PresetParamKind::ChoiceEnum {
            options: A7909_DISP_MODE_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "a7909_blackout_dim",
        label: "Juba VFD Luminance",
        kind: PresetParamKind::FloatSlider {
            min: 0.55,
            max: 1.35,
            default: 1.00,
            step: 0.05,
            unit: "x",
        },
    },
];
