use crate::math::fin0;

pub const SOURCE_DIRECT_LABEL: &str = "SOURCE DIRECT (DRY)";
pub const ACTIVE_DSP_LABEL: &str = "INLINE DSP (WET)";

pub const ISO_GRAPHIC_10_FREQS_HZ: [f32; 10] = [
    31.25, 62.5, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];

pub const SEQ_7_BANDS_HZ: [f32; 7] = [63.0, 160.0, 400.0, 1000.0, 2500.0, 6300.0, 16000.0];
pub const SEQ_7_TO_ISO_10_IDX: [usize; 7] = [1, 2, 3, 5, 6, 8, 9];

pub const DEFAULT_PARAMETRIC_5_FREQS_HZ: [f32; 5] = [60.0, 230.0, 910.0, 3600.0, 12000.0];

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum SoundfieldVenue {
    #[default]
    Bypass,
    Hall1,
    OperaHouse,
    JazzClub,
    Church,
    Stadium,
    Studio,
    CustomIr,
}

impl SoundfieldVenue {
    pub fn display_name(self) -> &'static str {
        match self {
            Self::Bypass => SOURCE_DIRECT_LABEL,
            Self::Hall1 => "HALL 1",
            Self::OperaHouse => "OPERA HOUSE",
            Self::JazzClub => "JAZZ CLUB",
            Self::Church => "CHURCH",
            Self::Stadium => "STADIUM",
            Self::Studio => "STUDIO",
            Self::CustomIr => "CUSTOM IR",
        }
    }

    /// Returns canonical acoustic baseline parameters for each Sony ES venue.
    pub fn default_params(self) -> SoundfieldParams {
        match self {
            Self::Bypass => SoundfieldParams {
                venue: Self::Bypass,
                room_size: 0.0,
                wall_absorbency: 0.0,
                er_level: 0.0,
                rt60_sec: 0.0,
            },
            Self::Hall1 => SoundfieldParams {
                venue: Self::Hall1,
                room_size: 0.85,
                wall_absorbency: 0.28,
                er_level: 0.46,
                rt60_sec: 1.85,
            },
            Self::OperaHouse => SoundfieldParams {
                venue: Self::OperaHouse,
                room_size: 0.72,
                wall_absorbency: 0.36,
                er_level: 0.54,
                rt60_sec: 1.32,
            },
            Self::JazzClub => SoundfieldParams {
                venue: Self::JazzClub,
                room_size: 0.45,
                wall_absorbency: 0.44,
                er_level: 0.60,
                rt60_sec: 0.68,
            },
            Self::Church => SoundfieldParams {
                venue: Self::Church,
                room_size: 1.0,
                wall_absorbency: 0.16,
                er_level: 0.34,
                rt60_sec: 3.15,
            },
            Self::Stadium => SoundfieldParams {
                venue: Self::Stadium,
                room_size: 1.2,
                wall_absorbency: 0.22,
                er_level: 0.50,
                rt60_sec: 2.05,
            },
            Self::Studio => SoundfieldParams {
                venue: Self::Studio,
                room_size: 0.35,
                wall_absorbency: 0.50,
                er_level: 0.64,
                rt60_sec: 0.42,
            },
            Self::CustomIr => SoundfieldParams {
                venue: Self::CustomIr,
                room_size: 1.0,
                wall_absorbency: 0.20,
                er_level: 0.0,
                rt60_sec: 1.50,
            },
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum BiquadFilterType {
    #[default]
    Peaking,
    LowShelf,
    HighShelf,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum EqChannel {
    LeftOrMid,
    RightOrSide,
    #[default]
    StereoLinked,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ParametricBandConfig {
    pub freq_hz: f32,
    pub gain_db: f32,
    pub q: f32,
    pub filter_type: BiquadFilterType,
}

impl ParametricBandConfig {
    pub const fn flat(freq_hz: f32, filter_type: BiquadFilterType) -> Self {
        Self {
            freq_hz,
            gain_db: 0.0,
            q: 0.70710677,
            filter_type,
        }
    }

    pub fn sanitize(&mut self) {
        self.freq_hz = fin0(self.freq_hz).clamp(20.0, 20_000.0);
        self.gain_db = fin0(self.gain_db).clamp(-15.0, 15.0);
        self.q = fin0(self.q).clamp(0.2, 18.0);
    }
}

pub fn default_parametric_eq_5() -> [ParametricBandConfig; 5] {
    [
        ParametricBandConfig::flat(DEFAULT_PARAMETRIC_5_FREQS_HZ[0], BiquadFilterType::LowShelf),
        ParametricBandConfig::flat(DEFAULT_PARAMETRIC_5_FREQS_HZ[1], BiquadFilterType::Peaking),
        ParametricBandConfig::flat(DEFAULT_PARAMETRIC_5_FREQS_HZ[2], BiquadFilterType::Peaking),
        ParametricBandConfig::flat(DEFAULT_PARAMETRIC_5_FREQS_HZ[3], BiquadFilterType::Peaking),
        ParametricBandConfig::flat(DEFAULT_PARAMETRIC_5_FREQS_HZ[4], BiquadFilterType::HighShelf),
    ]
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SoundfieldParams {
    pub venue: SoundfieldVenue,
    pub room_size: f32,
    pub wall_absorbency: f32,
    pub er_level: f32,
    pub rt60_sec: f32,
}

impl Default for SoundfieldParams {
    fn default() -> Self {
        SoundfieldVenue::Bypass.default_params()
    }
}

impl SoundfieldParams {
    pub fn sanitize(&mut self) {
        self.room_size = fin0(self.room_size).clamp(0.0, 1.5);
        self.wall_absorbency = fin0(self.wall_absorbency).clamp(0.0, 0.98);
        self.er_level = fin0(self.er_level).clamp(0.0, 1.0);
        self.rt60_sec = fin0(self.rt60_sec).clamp(0.0, 4.0);
    }
}

/// Complete inline mastering DSP state.
///
/// Cold-boot safety invariant: `Default::default()` and `cold_boot_from_session(_)`
/// ALWAYS initialize in `SOURCE DIRECT (DRY)`.
#[derive(Clone, Debug, PartialEq)]
pub struct DspChainState {
    pub dsp_bypass: bool,
    pub reverb_wet: f32,
    pub dbfb_enabled: bool,
    pub dbfb_gain_db: f32,
    pub graphic_eq_db: [f32; 10],
    pub graphic_eq_r_db: [f32; 10],
    pub parametric_eq_l: [ParametricBandConfig; 5],
    pub parametric_eq_r: [ParametricBandConfig; 5],
    pub mid_side_eq: bool,
    pub soundfield: SoundfieldParams,
}

impl Default for DspChainState {
    fn default() -> Self {
        Self {
            dsp_bypass: true,
            reverb_wet: 0.0,
            dbfb_enabled: false,
            dbfb_gain_db: 0.0,
            graphic_eq_db: [0.0; 10],
            graphic_eq_r_db: [0.0; 10],
            parametric_eq_l: default_parametric_eq_5(),
            parametric_eq_r: default_parametric_eq_5(),
            mid_side_eq: false,
            soundfield: SoundfieldParams::default(),
        }
    }
}

impl DspChainState {
    /// Strict cold-boot safety sanitizer: regardless of what venue, DBFB, or EQ state
    /// was active when the previous session closed, cold boot ALWAYS starts in
    /// `SOURCE DIRECT (DRY)` until the user explicitly engages wet DSP.
    pub fn cold_boot_from_session(_previous_session: Option<&DspChainState>) -> Self {
        Self::default()
    }

    /// Returns `"SOURCE DIRECT (DRY)"` when bypassed, otherwise `"INLINE DSP (WET)"`.
    pub fn operating_label(&self) -> &'static str {
        if self.dsp_bypass {
            SOURCE_DIRECT_LABEL
        } else {
            ACTIVE_DSP_LABEL
        }
    }

    /// Returns `true` iff every wet DSP stage is strictly flat/off and bypassed.
    pub fn is_source_direct_dry(&self) -> bool {
        self.dsp_bypass
            && self.reverb_wet == 0.0
            && !self.dbfb_enabled
            && self.dbfb_gain_db == 0.0
            && self.graphic_eq_db.iter().all(|&g| g == 0.0)
            && self.graphic_eq_r_db.iter().all(|&g| g == 0.0)
            && self.parametric_eq_l.iter().all(|b| b.gain_db == 0.0)
            && self.parametric_eq_r.iter().all(|b| b.gain_db == 0.0)
            && self.soundfield.venue == SoundfieldVenue::Bypass
    }

    /// Immediately resets all state to `SOURCE DIRECT (DRY)` (used by `Shift+B`).
    pub fn latch_panic_bypass(&mut self) {
        *self = Self::default();
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum KeyCode {
    B,
    L,
    R,
    Space,
    Escape,
    Other(u32),
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub struct KeyModifiers {
    pub shift: bool,
    pub ctrl: bool,
    pub alt: bool,
    pub meta: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct KeyEvent {
    pub code: KeyCode,
    pub modifiers: KeyModifiers,
}

impl KeyEvent {
    pub const fn shift_b() -> Self {
        Self {
            code: KeyCode::B,
            modifiers: KeyModifiers {
                shift: true,
                ctrl: false,
                alt: false,
                meta: false,
            },
        }
    }

    pub const fn shift_l() -> Self {
        Self {
            code: KeyCode::L,
            modifiers: KeyModifiers {
                shift: true,
                ctrl: false,
                alt: false,
                meta: false,
            },
        }
    }
    pub const fn ctrl_r() -> Self {
        Self {
            code: KeyCode::R,
            modifiers: KeyModifiers {
                shift: false,
                ctrl: true,
                alt: false,
                meta: false,
            },
        }
    }

    pub const fn shift_r() -> Self {
        Self {
            code: KeyCode::R,
            modifiers: KeyModifiers {
                shift: true,
                ctrl: false,
                alt: false,
                meta: false,
            },
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum GlobalCommand {
    /// Immediate `Shift+B` hardware panic bypass -> `SOURCE DIRECT (DRY)`.
    PanicBypassSourceDirect,
    /// `Shift+L` cycles calibrated studio plinth lighting environment (`0..3`).
    CycleStudioPlinth,
    /// `Ctrl+R` cycles loudness-matched Ghost Reference DNA profile.
    CycleGhostReference,
    /// `Shift+R` captures rolling integrated 64-band Ghost Reference DNA profile.
    CaptureGhostReference,
}

/// Application-wide shortcut classifier that fires regardless of active UI deck or view.
pub struct GlobalShortcutRouter;

impl GlobalShortcutRouter {
    pub fn classify(event: KeyEvent) -> Option<GlobalCommand> {
        if event.modifiers.shift
            && !event.modifiers.ctrl
            && !event.modifiers.alt
            && !event.modifiers.meta
        {
            match event.code {
                KeyCode::B => Some(GlobalCommand::PanicBypassSourceDirect),
                KeyCode::L => Some(GlobalCommand::CycleStudioPlinth),
                KeyCode::R => Some(GlobalCommand::CaptureGhostReference),
                _ => None,
            }
        } else if event.modifiers.ctrl
            && !event.modifiers.shift
            && !event.modifiers.alt
            && !event.modifiers.meta
        {
            match event.code {
                KeyCode::R => Some(GlobalCommand::CycleGhostReference),
                _ => None,
            }
        } else {
            None
        }
    }
}
