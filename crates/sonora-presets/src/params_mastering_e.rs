use sonora_core::{PresetParamDescriptor, PresetParamKind};

pub(crate) const VECTORSCOPE_PALETTE_OPTS: &[&str] = &[
    "Spectral Chromatic",
    "Tektronix P31 Emerald",
    "Broadcast Ice-Cyan",
    "Mojave P3 Amber",
];
pub(crate) const VECTORSCOPE_AUTO_FAN_OPTS: &[&str] = &[
    "Auto + Azimuth Fan",
    "Auto-Gain Only",
    "0 dB + Azimuth Fan",
    "0 dB Fixed Only",
];
pub(crate) const VECTORSCOPE_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "phosphor_palette",
        label: "Phosphor Palette",
        kind: PresetParamKind::ChoiceEnum {
            options: VECTORSCOPE_PALETTE_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "persistence",
        label: "Persistence",
        kind: PresetParamKind::FloatSlider {
            min: 0.04,
            max: 0.36,
            default: 0.11,
            step: 0.01,
            unit: "s",
        },
    },
    PresetParamDescriptor {
        id: "auto_gain_fan",
        label: "Auto-Gain / Fan",
        kind: PresetParamKind::ChoiceEnum {
            options: VECTORSCOPE_AUTO_FAN_OPTS,
            default_index: 0,
        },
    },
];

pub(crate) const SPECTROGRAM_PALETTE_OPTS: &[&str] = &[
    "Mastering Magma HDR",
    "Amber Phosphor",
    "Monochrome Ice",
    "Mid/Side Stereo Diff",
];
pub(crate) const SPECTROGRAM_WINDOW_RIDGE_OPTS: &[&str] = &[
    "4s · Ridge + Hold",
    "2s Fast · Ridge + Hold",
    "8s Deep · Ridge + Hold",
    "4s · Ridge Only",
    "4s · Smooth + Hold",
    "4s · Smooth Only",
];
pub(crate) const SPECTROGRAM_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "spec_palette",
        label: "Palette",
        kind: PresetParamKind::ChoiceEnum {
            options: SPECTROGRAM_PALETTE_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "dynamic_floor_db",
        label: "Dynamic Floor",
        kind: PresetParamKind::FloatSlider {
            min: -120.0,
            max: -60.0,
            default: -96.0,
            step: 1.0,
            unit: "dB",
        },
    },
    PresetParamDescriptor {
        id: "window_ridge_mode",
        label: "Window / Ridge",
        kind: PresetParamKind::ChoiceEnum {
            options: SPECTROGRAM_WINDOW_RIDGE_OPTS,
            default_index: 0,
        },
    },
];
