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

