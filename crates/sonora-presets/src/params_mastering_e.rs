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

pub(crate) const LOUDNESS_STANDARD_OPTS: &[&str] = &[
    "Streaming -14 LUFS / -1 dBTP",
    "Apple/Atmos -16 LUFS / -1 dBTP",
    "Broadcast EBU R128 -23 LUFS / -1 dBTP",
    "Club/Master -9 LUFS / -0.3 dBTP",
];
pub(crate) const LOUDNESS_HISTORY_SCALE_OPTS: &[&str] = &[
    "30s · Absolute LUFS",
    "15s · Absolute LUFS",
    "60s · Absolute LUFS",
    "120s · Absolute LUFS",
    "30s · Relative LU",
    "15s · Relative LU",
    "60s · Relative LU",
    "120s · Relative LU",
];
pub(crate) const LOUDNESS_PALETTE_OPTS: &[&str] = &[
    "Mastering Emerald / Amber / Ruby",
    "Broadcast Ice / Cyan",
    "Amber Phosphor",
    "Monochrome Studio",
];
pub(crate) const LOUDNESS_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "target_standard",
        label: "Target Standard",
        kind: PresetParamKind::ChoiceEnum {
            options: LOUDNESS_STANDARD_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "history_scale_mode",
        label: "History / Scale",
        kind: PresetParamKind::ChoiceEnum {
            options: LOUDNESS_HISTORY_SCALE_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "loudness_palette",
        label: "Palette",
        kind: PresetParamKind::ChoiceEnum {
            options: LOUDNESS_PALETTE_OPTS,
            default_index: 0,
        },
    },
];

pub(crate) const PHOSPHOR_SCOPE_TRACE_OPTS: &[&str] = &[
    "Dual Overlay L + R",
    "Split Dual-Beam L / R",
    "Mid / Side Mastering Overlay",
    "Tektronix 2465B Monochrome P31",
];
pub(crate) const PHOSPHOR_SCOPE_TIMEBASE_OPTS: &[&str] = &[
    "Auto 1.0 Cycle",
    "Auto 2.0 Cycles",
    "Auto 4.0 Cycles",
    "Fixed 0.50 ms/div",
    "Fixed 1.50 ms/div",
    "Fixed 4.00 ms/div",
];
pub(crate) const PHOSPHOR_SCOPE_PARAMS: &[PresetParamDescriptor] = &[
    PresetParamDescriptor {
        id: "trace_mode",
        label: "Trace & Phosphor",
        kind: PresetParamKind::ChoiceEnum {
            options: PHOSPHOR_SCOPE_TRACE_OPTS,
            default_index: 0,
        },
    },
    PresetParamDescriptor {
        id: "timebase_mode",
        label: "Timebase / Cycles",
        kind: PresetParamKind::ChoiceEnum {
            options: PHOSPHOR_SCOPE_TIMEBASE_OPTS,
            default_index: 1,
        },
    },
    PresetParamDescriptor {
        id: "persistence",
        label: "Persistence",
        kind: PresetParamKind::FloatSlider {
            min: 0.025,
            max: 0.240,
            default: 0.085,
            step: 0.005,
            unit: "s",
        },
    },
];
