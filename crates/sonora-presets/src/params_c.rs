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
