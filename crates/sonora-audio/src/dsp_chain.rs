use std::f64::consts::{PI, SQRT_2};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;

use sonora_core::{
    fin0, fin0_f64, flush_denorm_f64, BiquadFilterType, DspChainState, EqChannel, SoundfieldParams,
    SoundfieldVenue, DEFAULT_PARAMETRIC_5_FREQS_HZ, ISO_GRAPHIC_10_FREQS_HZ,
};

pub use crate::reverb::{
    synthesize_sony_es_true_stereo_ir, AcousticReverbKernel, EarlyReflectionNetwork,
    PartitionedIrBank, UniformPartitionedConvolver,
};
pub use crate::wav_ir::{TrueStereoIr, WavIrError, WavIrLoader};

/// Atomic/lock-free EQ & matrix parameter command emitted by 3D knobs or 14-fader decks.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum EqBandCommand {
    SetGraphicBand {
        band: usize,
        gain_db: f32,
    },
    SetGraphicBandChannel {
        channel: EqChannel,
        band: usize,
        gain_db: f32,
    },
    SetParametricBand {
        channel: EqChannel,
        band: usize,
        freq_hz: f32,
        gain_db: f32,
        q: f32,
        filter_type: BiquadFilterType,
    },
    SetMidSideMode(bool),
}

#[inline(always)]
fn load_f32(a: &AtomicU32) -> f32 {
    fin0(f32::from_bits(a.load(Ordering::Acquire)))
}

#[inline(always)]
fn store_f32(a: &AtomicU32, v: f32) {
    a.store(fin0(v).to_bits(), Ordering::Release);
}

#[inline(always)]
fn encode_filter_type(ft: BiquadFilterType) -> u32 {
    match ft {
        BiquadFilterType::Peaking => 0,
        BiquadFilterType::LowShelf => 1,
        BiquadFilterType::HighShelf => 2,
    }
}

#[inline(always)]
fn decode_filter_type(code: u32) -> BiquadFilterType {
    match code {
        1 => BiquadFilterType::LowShelf,
        2 => BiquadFilterType::HighShelf,
        _ => BiquadFilterType::Peaking,
    }
}

#[inline(always)]
fn encode_venue(v: SoundfieldVenue) -> u32 {
    match v {
        SoundfieldVenue::Bypass => 0,
        SoundfieldVenue::Hall1 => 1,
        SoundfieldVenue::OperaHouse => 2,
        SoundfieldVenue::JazzClub => 3,
        SoundfieldVenue::Church => 4,
        SoundfieldVenue::Stadium => 5,
        SoundfieldVenue::Studio => 6,
        SoundfieldVenue::CustomIr => 7,
    }
}

#[inline(always)]
fn decode_venue(code: u32) -> SoundfieldVenue {
    match code {
        1 => SoundfieldVenue::Hall1,
        2 => SoundfieldVenue::OperaHouse,
        3 => SoundfieldVenue::JazzClub,
        4 => SoundfieldVenue::Church,
        5 => SoundfieldVenue::Stadium,
        6 => SoundfieldVenue::Studio,
        7 => SoundfieldVenue::CustomIr,
        _ => SoundfieldVenue::Bypass,
    }
}

struct AtomicParametricBand {
    freq_hz: AtomicU32,
    gain_db: AtomicU32,
    q: AtomicU32,
    filter_type: AtomicU32,
}

impl AtomicParametricBand {
    fn new(freq_hz: f32, filter_type: BiquadFilterType) -> Self {
        Self {
            freq_hz: AtomicU32::new(freq_hz.to_bits()),
            gain_db: AtomicU32::new(0.0_f32.to_bits()),
            q: AtomicU32::new(0.70710677_f32.to_bits()),
            filter_type: AtomicU32::new(encode_filter_type(filter_type)),
        }
    }

    fn reset_flat(&self) {
        store_f32(&self.gain_db, 0.0);
    }
}

/// Shared lock-free DSP parameter bus written by UI/input threads and read by the audio thread.
pub struct AtomicDspControl {
    dsp_bypass: AtomicBool,
    reverb_wet: AtomicU32,
    dbfb_enabled: AtomicBool,
    dbfb_gain_db: AtomicU32,
    mid_side_eq: AtomicBool,
    graphic_eq_db: [AtomicU32; 10],
    graphic_eq_r_db: [AtomicU32; 10],
    parametric_l: [AtomicParametricBand; 5],
    parametric_r: [AtomicParametricBand; 5],
    venue: AtomicU32,
    room_size: AtomicU32,
    wall_absorbency: AtomicU32,
    er_level: AtomicU32,
    rt60_sec: AtomicU32,
    soundfield_epoch: AtomicU64,
    panic_bypass_epoch: AtomicU64,
}

impl AtomicDspControl {
    /// Initializes strictly in `SOURCE DIRECT (DRY)`.
    pub fn new_cold_boot_dry() -> Self {
        let p_types = [
            BiquadFilterType::LowShelf,
            BiquadFilterType::Peaking,
            BiquadFilterType::Peaking,
            BiquadFilterType::Peaking,
            BiquadFilterType::HighShelf,
        ];
        Self {
            dsp_bypass: AtomicBool::new(true),
            reverb_wet: AtomicU32::new(0.0_f32.to_bits()),
            dbfb_enabled: AtomicBool::new(false),
            dbfb_gain_db: AtomicU32::new(0.0_f32.to_bits()),
            mid_side_eq: AtomicBool::new(false),
            graphic_eq_db: std::array::from_fn(|_| AtomicU32::new(0.0_f32.to_bits())),
            graphic_eq_r_db: std::array::from_fn(|_| AtomicU32::new(0.0_f32.to_bits())),
            parametric_l: std::array::from_fn(|i| {
                AtomicParametricBand::new(DEFAULT_PARAMETRIC_5_FREQS_HZ[i], p_types[i])
            }),
            parametric_r: std::array::from_fn(|i| {
                AtomicParametricBand::new(DEFAULT_PARAMETRIC_5_FREQS_HZ[i], p_types[i])
            }),
            venue: AtomicU32::new(encode_venue(SoundfieldVenue::Bypass)),
            room_size: AtomicU32::new(0.0_f32.to_bits()),
            wall_absorbency: AtomicU32::new(0.0_f32.to_bits()),
            er_level: AtomicU32::new(0.0_f32.to_bits()),
            rt60_sec: AtomicU32::new(0.0_f32.to_bits()),
            soundfield_epoch: AtomicU64::new(0),
            panic_bypass_epoch: AtomicU64::new(0),
        }
    }
}

/// Cloneable lock-free handle for UI controls, 3D rotary knobs, and `Shift+B` panic bypass.
#[derive(Clone)]
pub struct DspCommandHandle {
    ctrl: Arc<AtomicDspControl>,
}

impl DspCommandHandle {
    pub fn new(ctrl: Arc<AtomicDspControl>) -> Self {
        Self { ctrl }
    }

    pub fn is_dsp_bypassed(&self) -> bool {
        self.ctrl.dsp_bypass.load(Ordering::Acquire)
    }

    pub fn set_dsp_bypass(&self, bypass: bool) {
        self.ctrl.dsp_bypass.store(bypass, Ordering::Release);
    }

    pub fn set_reverb_wet(&self, wet: f32) {
        store_f32(&self.ctrl.reverb_wet, wet.clamp(0.0, 1.0));
        if wet > 0.0 {
            self.ctrl.dsp_bypass.store(false, Ordering::Release);
        }
    }

    pub fn set_dbfb(&self, enabled: bool, gain_db: f32) {
        let clamped = fin0(gain_db).clamp(0.0, 12.0);
        store_f32(&self.ctrl.dbfb_gain_db, clamped);
        self.ctrl.dbfb_enabled.store(enabled, Ordering::Release);
        if enabled && clamped > 0.0 {
            self.ctrl.dsp_bypass.store(false, Ordering::Release);
        }
    }

    pub fn set_soundfield(&self, mut params: SoundfieldParams) {
        params.sanitize();
        self.ctrl
            .venue
            .store(encode_venue(params.venue), Ordering::Release);
        store_f32(&self.ctrl.room_size, params.room_size);
        store_f32(&self.ctrl.wall_absorbency, params.wall_absorbency);
        store_f32(&self.ctrl.er_level, params.er_level);
        store_f32(&self.ctrl.rt60_sec, params.rt60_sec);
        self.ctrl.soundfield_epoch.fetch_add(1, Ordering::AcqRel);
        if params.venue != SoundfieldVenue::Bypass {
            self.ctrl.dsp_bypass.store(false, Ordering::Release);
        }
    }

    pub fn apply_eq_command(&self, cmd: EqBandCommand) {
        match cmd {
            EqBandCommand::SetGraphicBand { band, gain_db } => {
                if band < 10 {
                    let g = fin0(gain_db).clamp(-15.0, 15.0);
                    store_f32(&self.ctrl.graphic_eq_db[band], g);
                    store_f32(&self.ctrl.graphic_eq_r_db[band], g);
                    if g.abs() > 1.0e-5 {
                        self.ctrl.dsp_bypass.store(false, Ordering::Release);
                    }
                }
            }
            EqBandCommand::SetGraphicBandChannel {
                channel,
                band,
                gain_db,
            } => {
                if band < 10 {
                    let g = fin0(gain_db).clamp(-15.0, 15.0);
                    match channel {
                        EqChannel::LeftOrMid => store_f32(&self.ctrl.graphic_eq_db[band], g),
                        EqChannel::RightOrSide => store_f32(&self.ctrl.graphic_eq_r_db[band], g),
                        EqChannel::StereoLinked => {
                            store_f32(&self.ctrl.graphic_eq_db[band], g);
                            store_f32(&self.ctrl.graphic_eq_r_db[band], g);
                        }
                    }
                    if g.abs() > 1.0e-5 {
                        self.ctrl.dsp_bypass.store(false, Ordering::Release);
                    }
                }
            }
            EqBandCommand::SetParametricBand {
                channel,
                band,
                freq_hz,
                gain_db,
                q,
                filter_type,
            } => {
                if band >= 5 {
                    return;
                }
                let f = fin0(freq_hz).clamp(20.0, 20_000.0);
                let g = fin0(gain_db).clamp(-15.0, 15.0);
                let q = fin0(q).clamp(0.2, 18.0);
                let ft = encode_filter_type(filter_type);
                let write_band = |dst: &AtomicParametricBand| {
                    store_f32(&dst.freq_hz, f);
                    store_f32(&dst.gain_db, g);
                    store_f32(&dst.q, q);
                    dst.filter_type.store(ft, Ordering::Release);
                };
                match channel {
                    EqChannel::LeftOrMid => write_band(&self.ctrl.parametric_l[band]),
                    EqChannel::RightOrSide => write_band(&self.ctrl.parametric_r[band]),
                    EqChannel::StereoLinked => {
                        write_band(&self.ctrl.parametric_l[band]);
                        write_band(&self.ctrl.parametric_r[band]);
                    }
                }
                if g.abs() > 1.0e-5 {
                    self.ctrl.dsp_bypass.store(false, Ordering::Release);
                }
            }
            EqBandCommand::SetMidSideMode(enabled) => {
                self.ctrl.mid_side_eq.store(enabled, Ordering::Release);
            }
        }
    }

    /// Immediately latches `SOURCE DIRECT (DRY)` targets and signals the audio thread
    /// to execute the 5ms click-free raised-cosine panic bypass ramp.
    pub fn trigger_panic_bypass(&self) {
        self.ctrl.dsp_bypass.store(true, Ordering::Release);
        store_f32(&self.ctrl.reverb_wet, 0.0);
        self.ctrl.dbfb_enabled.store(false, Ordering::Release);
        store_f32(&self.ctrl.dbfb_gain_db, 0.0);
        self.ctrl.mid_side_eq.store(false, Ordering::Release);
        for g in &self.ctrl.graphic_eq_db {
            store_f32(g, 0.0);
        }
        for g in &self.ctrl.graphic_eq_r_db {
            store_f32(g, 0.0);
        }
        for b in &self.ctrl.parametric_l {
            b.reset_flat();
        }
        for b in &self.ctrl.parametric_r {
            b.reset_flat();
        }
        self.ctrl
            .venue
            .store(encode_venue(SoundfieldVenue::Bypass), Ordering::Release);
        store_f32(&self.ctrl.room_size, 0.0);
        store_f32(&self.ctrl.wall_absorbency, 0.0);
        store_f32(&self.ctrl.er_level, 0.0);
        store_f32(&self.ctrl.rt60_sec, 0.0);
        self.ctrl.panic_bypass_epoch.fetch_add(1, Ordering::AcqRel);
    }

    pub fn is_dbfb_enabled(&self) -> bool {
        self.ctrl.dbfb_enabled.load(Ordering::Acquire)
    }

    pub fn dbfb_gain_db(&self) -> f32 {
        load_f32(&self.ctrl.dbfb_gain_db)
    }

    pub fn reverb_wet(&self) -> f32 {
        load_f32(&self.ctrl.reverb_wet)
    }

    pub fn soundfield_venue(&self) -> SoundfieldVenue {
        decode_venue(self.ctrl.venue.load(Ordering::Acquire))
    }

    pub fn graphic_band_db(&self, band: usize) -> f32 {
        if band < 10 {
            load_f32(&self.ctrl.graphic_eq_db[band])
        } else {
            0.0
        }
    }

    pub fn graphic_band_channel_db(&self, channel: EqChannel, band: usize) -> f32 {
        if band >= 10 {
            return 0.0;
        }
        match channel {
            EqChannel::RightOrSide => load_f32(&self.ctrl.graphic_eq_r_db[band]),
            EqChannel::LeftOrMid | EqChannel::StereoLinked => {
                load_f32(&self.ctrl.graphic_eq_db[band])
            }
        }
    }

    pub fn parametric_band_l(&self, band: usize) -> sonora_core::ParametricBandConfig {
        let idx = band.min(4);
        let bl = &self.ctrl.parametric_l[idx];
        sonora_core::ParametricBandConfig {
            freq_hz: load_f32(&bl.freq_hz),
            gain_db: load_f32(&bl.gain_db),
            q: load_f32(&bl.q),
            filter_type: decode_filter_type(bl.filter_type.load(Ordering::Acquire)),
        }
    }

    /// Captures a snapshot of the current target DSP parameters.
    pub fn snapshot_state(&self) -> DspChainState {
        let mut s = DspChainState::default();
        s.dsp_bypass = self.ctrl.dsp_bypass.load(Ordering::Acquire);
        s.reverb_wet = load_f32(&self.ctrl.reverb_wet);
        s.dbfb_enabled = self.ctrl.dbfb_enabled.load(Ordering::Acquire);
        s.dbfb_gain_db = load_f32(&self.ctrl.dbfb_gain_db);
        s.mid_side_eq = self.ctrl.mid_side_eq.load(Ordering::Acquire);
        for i in 0..10 {
            s.graphic_eq_db[i] = load_f32(&self.ctrl.graphic_eq_db[i]);
            s.graphic_eq_r_db[i] = load_f32(&self.ctrl.graphic_eq_r_db[i]);
        }
        for i in 0..5 {
            let bl = &self.ctrl.parametric_l[i];
            s.parametric_eq_l[i].freq_hz = load_f32(&bl.freq_hz);
            s.parametric_eq_l[i].gain_db = load_f32(&bl.gain_db);
            s.parametric_eq_l[i].q = load_f32(&bl.q);
            s.parametric_eq_l[i].filter_type =
                decode_filter_type(bl.filter_type.load(Ordering::Acquire));

            let br = &self.ctrl.parametric_r[i];
            s.parametric_eq_r[i].freq_hz = load_f32(&br.freq_hz);
            s.parametric_eq_r[i].gain_db = load_f32(&br.gain_db);
            s.parametric_eq_r[i].q = load_f32(&br.q);
            s.parametric_eq_r[i].filter_type =
                decode_filter_type(br.filter_type.load(Ordering::Acquire));
        }
        s.soundfield = SoundfieldParams {
            venue: decode_venue(self.ctrl.venue.load(Ordering::Acquire)),
            room_size: load_f32(&self.ctrl.room_size),
            wall_absorbency: load_f32(&self.ctrl.wall_absorbency),
            er_level: load_f32(&self.ctrl.er_level),
            rt60_sec: load_f32(&self.ctrl.rt60_sec),
        };
        s
    }
}

#[derive(Clone, Copy, Debug)]
struct BiquadCoeffs {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
}

impl BiquadCoeffs {
    const UNITY: Self = Self {
        b0: 1.0,
        b1: 0.0,
        b2: 0.0,
        a1: 0.0,
        a2: 0.0,
    };

    fn rbj(filter_type: BiquadFilterType, freq_hz: f64, gain_db: f64, q: f64, sr: f64) -> Self {
        if !gain_db.is_finite() || gain_db.abs() < 1.0e-4 {
            return Self::UNITY;
        }
        let f0 = fin0_f64(freq_hz).clamp(15.0, (sr * 0.48).max(20.0));
        let q = fin0_f64(q).clamp(0.1, 20.0);
        let a = 10.0_f64.powf(fin0_f64(gain_db).clamp(-18.0, 18.0) / 40.0);
        let w0 = 2.0 * PI * f0 / sr;
        let cos_w = w0.cos();
        let sin_w = w0.sin();
        let alpha = sin_w / (2.0 * q);

        let (b0, b1, b2, a0, a1, a2) = match filter_type {
            BiquadFilterType::Peaking => (
                1.0 + alpha * a,
                -2.0 * cos_w,
                1.0 - alpha * a,
                1.0 + alpha / a,
                -2.0 * cos_w,
                1.0 - alpha / a,
            ),
            BiquadFilterType::LowShelf => {
                let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) - (a - 1.0) * cos_w + two_sqrt_a_alpha),
                    2.0 * a * ((a - 1.0) - (a + 1.0) * cos_w),
                    a * ((a + 1.0) - (a - 1.0) * cos_w - two_sqrt_a_alpha),
                    (a + 1.0) + (a - 1.0) * cos_w + two_sqrt_a_alpha,
                    -2.0 * ((a - 1.0) + (a + 1.0) * cos_w),
                    (a + 1.0) + (a - 1.0) * cos_w - two_sqrt_a_alpha,
                )
            }
            BiquadFilterType::HighShelf => {
                let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) + (a - 1.0) * cos_w + two_sqrt_a_alpha),
                    -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w),
                    a * ((a + 1.0) + (a - 1.0) * cos_w - two_sqrt_a_alpha),
                    (a + 1.0) - (a - 1.0) * cos_w + two_sqrt_a_alpha,
                    2.0 * ((a - 1.0) - (a + 1.0) * cos_w),
                    (a + 1.0) - (a - 1.0) * cos_w - two_sqrt_a_alpha,
                )
            }
        };

        let inv_a0 = if a0.abs() > 1.0e-12 { 1.0 / a0 } else { 1.0 };
        Self {
            b0: fin0_f64(b0 * inv_a0),
            b1: fin0_f64(b1 * inv_a0),
            b2: fin0_f64(b2 * inv_a0),
            a1: fin0_f64(a1 * inv_a0),
            a2: fin0_f64(a2 * inv_a0),
        }
    }
}

/// Transposed Direct Form II biquad in `f64` internal state with 15ms coefficient slewing.
#[derive(Clone, Copy, Debug)]
struct SlewedBiquadDf2t {
    cur: BiquadCoeffs,
    tgt: BiquadCoeffs,
    z1: f64,
    z2: f64,
    last_freq: f64,
    last_gain_db: f64,
    last_q: f64,
    last_type: BiquadFilterType,
}

impl SlewedBiquadDf2t {
    const fn unity(freq_hz: f64, q: f64, filter_type: BiquadFilterType) -> Self {
        Self {
            cur: BiquadCoeffs::UNITY,
            tgt: BiquadCoeffs::UNITY,
            z1: 0.0,
            z2: 0.0,
            last_freq: freq_hz,
            last_gain_db: 0.0,
            last_q: q,
            last_type: filter_type,
        }
    }

    fn set_target(&mut self, filter_type: BiquadFilterType, freq_hz: f64, gain_db: f64, q: f64, sr: f64) {
        if (freq_hz - self.last_freq).abs() > 1.0e-4
            || (gain_db - self.last_gain_db).abs() > 1.0e-4
            || (q - self.last_q).abs() > 1.0e-4
            || filter_type != self.last_type
        {
            self.last_freq = freq_hz;
            self.last_gain_db = gain_db;
            self.last_q = q;
            self.last_type = filter_type;
            self.tgt = BiquadCoeffs::rbj(filter_type, freq_hz, gain_db, q, sr);
        }
    }

    fn snap_unity_and_clear(&mut self) {
        self.cur = BiquadCoeffs::UNITY;
        self.tgt = BiquadCoeffs::UNITY;
        self.last_gain_db = 0.0;
        self.z1 = 0.0;
        self.z2 = 0.0;
    }

    #[inline(always)]
    fn process_sample(&mut self, x: f64, slew_alpha: f64) -> f64 {
        self.cur.b0 += slew_alpha * (self.tgt.b0 - self.cur.b0);
        self.cur.b1 += slew_alpha * (self.tgt.b1 - self.cur.b1);
        self.cur.b2 += slew_alpha * (self.tgt.b2 - self.cur.b2);
        self.cur.a1 += slew_alpha * (self.tgt.a1 - self.cur.a1);
        self.cur.a2 += slew_alpha * (self.tgt.a2 - self.cur.a2);

        let y = fin0_f64(self.cur.b0 * x + self.z1);
        self.z1 = flush_denorm_f64(self.cur.b1 * x - self.cur.a1 * y + self.z2);
        self.z2 = flush_denorm_f64(self.cur.b2 * x - self.cur.a2 * y);
        y
    }
}

/// Complete inline mastering DSP engine:
/// - Cold-boot default: `SOURCE DIRECT (DRY)`
/// - `Shift+B` 5ms click-free raised-cosine panic bypass ramp (`1.0 -> 0.0`)
/// - Adaptive RMS-sensing Sony `DBFB` (`f0 = 68 Hz`, `Q = 0.78`)
/// - 10-band ISO Graphic + 5-band Dual-Channel Parametric `f64` DF2T EQ + M/S matrix + 15ms slew
/// - Sony ES `AcousticReverbKernel` (uniform partitioned FFT convolver + 18-tap Moorer ER)
/// - Zero heap allocations in `process_stereo_in_place`
pub struct DspChain {
    sr: f64,
    ctrl: Arc<AtomicDspControl>,
    slew_alpha_15ms: f64,

    // DBFB adaptive RMS-sensing low-shelf (f0 = 68 Hz, Q = 0.78)
    dbfb_env_ms: f64,
    dbfb_att_coeff: f64,
    dbfb_rel_coeff: f64,
    dbfb_gain_slewed_db: f64,
    dbfb_l: SlewedBiquadDf2t,
    dbfb_r: SlewedBiquadDf2t,

    // 10-band ISO Graphic EQ + 5-band Dual-Channel Parametric EQ (f64 DF2T)
    geq_l: [SlewedBiquadDf2t; 10],
    geq_r: [SlewedBiquadDf2t; 10],
    peq_l: [SlewedBiquadDf2t; 5],
    peq_r: [SlewedBiquadDf2t; 5],

    // Acoustic Reverb Kernel
    reverb: AcousticReverbKernel,
    reverb_wet_slewed: f64,
    seen_soundfield_epoch: u64,
    seen_panic_epoch: u64,

    // 5ms click-free panic bypass cosine ramp
    panic_ramp_total: usize,
    panic_ramp_pos: usize,
    panic_ramp_active: bool,
    was_wet_active: bool,
}

impl DspChain {
    pub fn new(sample_rate: u32) -> Self {
        let sr_u32 = sample_rate.max(8_000);
        let sr = sr_u32 as f64;
        let ctrl = Arc::new(AtomicDspControl::new_cold_boot_dry());
        let slew_alpha_15ms = 1.0 - (-1.0 / (0.015 * sr)).exp();
        let panic_ramp_total = ((0.005 * sr).round() as usize).max(1);
        let p_types = [
            BiquadFilterType::LowShelf,
            BiquadFilterType::Peaking,
            BiquadFilterType::Peaking,
            BiquadFilterType::Peaking,
            BiquadFilterType::HighShelf,
        ];

        Self {
            sr,
            ctrl,
            slew_alpha_15ms,
            dbfb_env_ms: 0.0,
            dbfb_att_coeff: 1.0 - (-1.0 / (0.035 * sr)).exp(),
            dbfb_rel_coeff: 1.0 - (-1.0 / (0.220 * sr)).exp(),
            dbfb_gain_slewed_db: 0.0,
            dbfb_l: SlewedBiquadDf2t::unity(68.0, 0.78, BiquadFilterType::LowShelf),
            dbfb_r: SlewedBiquadDf2t::unity(68.0, 0.78, BiquadFilterType::LowShelf),
            geq_l: std::array::from_fn(|i| {
                SlewedBiquadDf2t::unity(
                    ISO_GRAPHIC_10_FREQS_HZ[i] as f64,
                    SQRT_2,
                    BiquadFilterType::Peaking,
                )
            }),
            geq_r: std::array::from_fn(|i| {
                SlewedBiquadDf2t::unity(
                    ISO_GRAPHIC_10_FREQS_HZ[i] as f64,
                    SQRT_2,
                    BiquadFilterType::Peaking,
                )
            }),
            peq_l: std::array::from_fn(|i| {
                SlewedBiquadDf2t::unity(
                    DEFAULT_PARAMETRIC_5_FREQS_HZ[i] as f64,
                    0.70710677,
                    p_types[i],
                )
            }),
            peq_r: std::array::from_fn(|i| {
                SlewedBiquadDf2t::unity(
                    DEFAULT_PARAMETRIC_5_FREQS_HZ[i] as f64,
                    0.70710677,
                    p_types[i],
                )
            }),
            reverb: AcousticReverbKernel::new(sr_u32),
            reverb_wet_slewed: 0.0,
            seen_soundfield_epoch: 0,
            seen_panic_epoch: 0,
            panic_ramp_total,
            panic_ramp_pos: 0,
            panic_ramp_active: false,
            was_wet_active: false,
        }
    }

    pub fn command_handle(&self) -> DspCommandHandle {
        DspCommandHandle::new(Arc::clone(&self.ctrl))
    }

    pub fn sample_rate(&self) -> u32 {
        self.sr as u32
    }

    pub fn panic_ramp_samples(&self) -> usize {
        self.panic_ramp_total
    }

    pub fn is_bypassed(&self) -> bool {
        self.ctrl.dsp_bypass.load(Ordering::Acquire) && !self.panic_ramp_active
    }

    pub fn is_panic_ramp_active(&self) -> bool {
        self.panic_ramp_active
    }

    /// Configures a Sony ES venue immediately on the owning thread (pre-warm / tests).
    pub fn configure_venue_immediate(&mut self, params: SoundfieldParams) {
        self.ctrl
            .venue
            .store(encode_venue(params.venue), Ordering::Release);
        store_f32(&self.ctrl.room_size, params.room_size);
        store_f32(&self.ctrl.wall_absorbency, params.wall_absorbency);
        store_f32(&self.ctrl.er_level, params.er_level);
        store_f32(&self.ctrl.rt60_sec, params.rt60_sec);
        if params.venue != SoundfieldVenue::Bypass {
            self.ctrl.dsp_bypass.store(false, Ordering::Release);
        }
        self.reverb.configure_venue(params);
        self.seen_soundfield_epoch = self.ctrl.soundfield_epoch.load(Ordering::Acquire);
    }

    /// Loads a custom 1/2/4-channel True-Stereo WAV IR directly into the acoustic engine.
    pub fn load_custom_ir(&mut self, ir: &TrueStereoIr) {
        self.reverb.load_custom_ir(ir);
        self.ctrl.dsp_bypass.store(false, Ordering::Release);
        self.ctrl
            .venue
            .store(encode_venue(SoundfieldVenue::CustomIr), Ordering::Release);
    }

    /// Immediately latches `Shift+B` panic bypass (`SOURCE DIRECT (DRY)` via 5ms cosine ramp).
    pub fn trigger_panic_bypass(&mut self) {
        self.command_handle().trigger_panic_bypass();
        self.check_panic_epoch();
    }

    /// Exposes the effective DBFB shelf boost currently being applied (in dB, `[0.0, 12.0]`).
    pub fn current_dbfb_applied_db(&self) -> f32 {
        fin0(self.dbfb_gain_slewed_db as f32)
    }

    /// Exposes active reverb IR partitions (for telemetry/tests).
    pub fn active_ir_partitions(&self) -> usize {
        self.reverb.active_ir_partitions()
    }

    /// Applies any pending Sony ES venue configuration change emitted via `DspCommandHandle`.
    /// Note: calling this outside the hot audio callback avoids synthesizing IR tables on the RT thread.
    pub fn sync_pending_venue(&mut self) {
        let ep = self.ctrl.soundfield_epoch.load(Ordering::Acquire);
        if ep != self.seen_soundfield_epoch {
            self.seen_soundfield_epoch = ep;
            let params = SoundfieldParams {
                venue: decode_venue(self.ctrl.venue.load(Ordering::Acquire)),
                room_size: load_f32(&self.ctrl.room_size),
                wall_absorbency: load_f32(&self.ctrl.wall_absorbency),
                er_level: load_f32(&self.ctrl.er_level),
                rt60_sec: load_f32(&self.ctrl.rt60_sec),
            };
            self.reverb.configure_venue(params);
        }
    }

    fn check_panic_epoch(&mut self) {
        let ep = self.ctrl.panic_bypass_epoch.load(Ordering::Acquire);
        if ep != self.seen_panic_epoch {
            self.seen_panic_epoch = ep;
            if self.was_wet_active {
                self.panic_ramp_active = true;
                self.panic_ramp_pos = 0;
            } else {
                self.hard_zero_all_wet_states();
            }
        }
    }

    fn hard_zero_all_wet_states(&mut self) {
        self.reverb.clear();
        self.reverb_wet_slewed = 0.0;
        self.dbfb_env_ms = 0.0;
        self.dbfb_gain_slewed_db = 0.0;
        self.dbfb_l.snap_unity_and_clear();
        self.dbfb_r.snap_unity_and_clear();
        for b in self.geq_l.iter_mut().chain(self.geq_r.iter_mut()) {
            b.snap_unity_and_clear();
        }
        for b in self.peq_l.iter_mut().chain(self.peq_r.iter_mut()) {
            b.snap_unity_and_clear();
        }
        self.panic_ramp_active = false;
        self.panic_ramp_pos = 0;
        self.was_wet_active = false;
    }

    /// Processes stereo `f32` frames **in place** with zero heap allocations and strict
    /// `fin0` sanitization on every input and output sample.
    pub fn process_stereo_in_place(&mut self, frames: &mut [[f32; 2]]) {
        self.check_panic_epoch();

        let bypassed = self.ctrl.dsp_bypass.load(Ordering::Acquire);
        if bypassed && !self.panic_ramp_active {
            // Strict bit-transparent SOURCE DIRECT (DRY) path with fin0 safety.
            for frame in frames.iter_mut() {
                frame[0] = fin0(frame[0]);
                frame[1] = fin0(frame[1]);
            }
            return;
        }

        // Pull lock-free atomic targets once per block (zero allocations, zero locks).
        let target_wet = if self.panic_ramp_active {
            0.0
        } else {
            (load_f32(&self.ctrl.reverb_wet) as f64).clamp(0.0, 1.0)
        };
        let dbfb_on = !self.panic_ramp_active && self.ctrl.dbfb_enabled.load(Ordering::Acquire);
        let dbfb_target_db = if dbfb_on {
            (load_f32(&self.ctrl.dbfb_gain_db) as f64).clamp(0.0, 12.0)
        } else {
            0.0
        };
        let mid_side = !self.panic_ramp_active && self.ctrl.mid_side_eq.load(Ordering::Acquire);

        if !self.panic_ramp_active {
            for i in 0..10 {
                let gl = (load_f32(&self.ctrl.graphic_eq_db[i]) as f64).clamp(-15.0, 15.0);
                let gr = (load_f32(&self.ctrl.graphic_eq_r_db[i]) as f64).clamp(-15.0, 15.0);
                let f = ISO_GRAPHIC_10_FREQS_HZ[i] as f64;
                self.geq_l[i].set_target(BiquadFilterType::Peaking, f, gl, SQRT_2, self.sr);
                self.geq_r[i].set_target(BiquadFilterType::Peaking, f, gr, SQRT_2, self.sr);
            }
            for i in 0..5 {
                let bl = &self.ctrl.parametric_l[i];
                self.peq_l[i].set_target(
                    decode_filter_type(bl.filter_type.load(Ordering::Acquire)),
                    load_f32(&bl.freq_hz) as f64,
                    load_f32(&bl.gain_db) as f64,
                    load_f32(&bl.q) as f64,
                    self.sr,
                );
                let br = &self.ctrl.parametric_r[i];
                self.peq_r[i].set_target(
                    decode_filter_type(br.filter_type.load(Ordering::Acquire)),
                    load_f32(&br.freq_hz) as f64,
                    load_f32(&br.gain_db) as f64,
                    load_f32(&br.q) as f64,
                    self.sr,
                );
            }
        }

        let alpha = self.slew_alpha_15ms;
        let ramp_total_f64 = self.panic_ramp_total as f64;

        for frame in frames.iter_mut() {
            // Clamp extreme non-physical input spikes prior to IIR/FFT stages to keep finite headroom.
            let dry_l = fin0(frame[0]).clamp(-16.0, 16.0) as f64;
            let dry_r = fin0(frame[1]).clamp(-16.0, 16.0) as f64;

            if bypassed && !self.panic_ramp_active {
                frame[0] = fin0(dry_l as f32);
                frame[1] = fin0(dry_r as f32);
                continue;
            }

            // 1. Adaptive RMS-sensing DBFB (f0 = 68 Hz, Q = 0.78)
            let pwr = 0.5 * (dry_l * dry_l + dry_r * dry_r);
            let env_c = if pwr > self.dbfb_env_ms {
                self.dbfb_att_coeff
            } else {
                self.dbfb_rel_coeff
            };
            self.dbfb_env_ms = flush_denorm_f64(self.dbfb_env_ms + env_c * (pwr - self.dbfb_env_ms));
            let rms_db = 10.0 * self.dbfb_env_ms.max(1.0e-12).log10();
            // Inverse program-level curve: full boost at <= -28 dBFS, tapers smoothly to 0 dB at >= -3 dBFS
            let t = ((rms_db + 28.0) / 25.0).clamp(0.0, 1.0);
            let inv_scale = 1.0 - t * t * (3.0 - 2.0 * t);
            let eff_dbfb_db = dbfb_target_db * inv_scale;
            self.dbfb_gain_slewed_db += alpha * (eff_dbfb_db - self.dbfb_gain_slewed_db);
            self.dbfb_l
                .set_target(BiquadFilterType::LowShelf, 68.0, self.dbfb_gain_slewed_db, 0.78, self.sr);
            self.dbfb_r
                .set_target(BiquadFilterType::LowShelf, 68.0, self.dbfb_gain_slewed_db, 0.78, self.sr);

            let mut l = self.dbfb_l.process_sample(dry_l, alpha);
            let mut r = self.dbfb_r.process_sample(dry_r, alpha);

            // 2. Bi-directional EQ cascade (f64 DF2T) with optional Mid/Side matrix
            if mid_side {
                let mut mid = 0.5 * (l + r);
                let mut side = 0.5 * (l - r);
                for b in &mut self.geq_l {
                    mid = b.process_sample(mid, alpha);
                }
                for b in &mut self.geq_r {
                    side = b.process_sample(side, alpha);
                }
                for b in &mut self.peq_l {
                    mid = b.process_sample(mid, alpha);
                }
                for b in &mut self.peq_r {
                    side = b.process_sample(side, alpha);
                }
                l = mid + side;
                r = mid - side;
            } else {
                for b in &mut self.geq_l {
                    l = b.process_sample(l, alpha);
                }
                for b in &mut self.geq_r {
                    r = b.process_sample(r, alpha);
                }
                for b in &mut self.peq_l {
                    l = b.process_sample(l, alpha);
                }
                for b in &mut self.peq_r {
                    r = b.process_sample(r, alpha);
                }
            }

            // 3. AcousticReverbKernel (18-tap Moorer ER + Uniform Partitioned True-Stereo FFT convolver)
            let rev_target = if self.panic_ramp_active {
                self.reverb_wet_slewed
            } else {
                target_wet
            };
            self.reverb_wet_slewed += alpha * (rev_target - self.reverb_wet_slewed);
            let (wet_l, wet_r) = self.reverb.process_wet_sample(l, r);
            // Parseval-safe wet/dry blend
            let g_dry = (1.0 / (1.0 + 0.45 * self.reverb_wet_slewed * self.reverb_wet_slewed).sqrt())
                .max(0.912);
            let proc_l = l * g_dry + wet_l * self.reverb_wet_slewed;
            let proc_r = r * g_dry + wet_r * self.reverb_wet_slewed;

            // 4. Click-free 5ms raised-cosine panic bypass ramp (`1.0 -> 0.0`)
            if self.panic_ramp_active {
                let k = self.panic_ramp_pos;
                let wet_gate = 0.5 * (1.0 + (PI * (k as f64) / ramp_total_f64).cos());
                let out_l = dry_l * (1.0 - wet_gate) + proc_l * wet_gate;
                let out_r = dry_r * (1.0 - wet_gate) + proc_r * wet_gate;
                frame[0] = fin0(out_l as f32);
                frame[1] = fin0(out_r as f32);

                self.panic_ramp_pos += 1;
                if self.panic_ramp_pos >= self.panic_ramp_total {
                    self.hard_zero_all_wet_states();
                }
            } else {
                self.was_wet_active = true;
                frame[0] = fin0(proc_l as f32);
                frame[1] = fin0(proc_r as f32);
            }
        }
    }
}
