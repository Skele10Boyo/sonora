use std::f64::consts::PI;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicU8, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{SampleFormat, Stream, StreamConfig};
use sonora_core::{fin0, triple_buffer, AudioFrameSnapshot, TestSignalMode, TripleBufferReader};

use crate::analyzer::AudioAnalyzer;
use crate::dsp_chain::{DspChain, DspCommandHandle};
use crate::io::{AudioIoError, SpscStereoRingBuffer};

/// Timeout after which Windows WASAPI loopback callbacks are treated as paused/idle,
/// causing the worker to inject zero-filled silence frames so spectrum bars decay cleanly.
pub const WASAPI_IDLE_WATCHDOG_NS: u64 = 35_000_000;

/// Selectable unified audio capture source for Windows WASAPI loopback and inputs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AudioCaptureSource {
    SystemLoopbackDefault,
    SystemLoopbackDevice { name: String },
    InputDefault,
    InputDevice { name: String },
}

impl Default for AudioCaptureSource {
    fn default() -> Self {
        Self::default_for_platform()
    }
}

impl AudioCaptureSource {
    pub const fn default_for_platform() -> Self {
        // Default on Windows (and attempted first on other OSes with graceful input fallback)
        // to capturing desktop system audio output loopback.
        Self::SystemLoopbackDefault
    }

    pub fn display_label(&self) -> String {
        match self {
            Self::SystemLoopbackDefault => "System Audio (Default Output)".to_string(),
            Self::SystemLoopbackDevice { name } => format!("[Loopback] {name}"),
            Self::InputDefault => "Default Input (Mic / Line-In)".to_string(),
            Self::InputDevice { name } => format!("[Input] {name}"),
        }
    }

    pub fn short_label(&self) -> String {
        match self {
            Self::SystemLoopbackDefault => "System Audio".to_string(),
            Self::SystemLoopbackDevice { name } => name.clone(),
            Self::InputDefault => "Default Input".to_string(),
            Self::InputDevice { name } => name.clone(),
        }
    }
}

/// Enumerates unified output loopback + input capture sources via `cpal`.
pub fn enumerate_capture_sources() -> Vec<AudioCaptureSource> {
    let mut sources = Vec::with_capacity(12);
    sources.push(AudioCaptureSource::SystemLoopbackDefault);

    let host = cpal::default_host();
    if let Ok(devs) = host.output_devices() {
        let mut seen = Vec::<String>::new();
        for dev in devs {
            if let Ok(desc) = dev.description() {
                let name = desc.name().trim().to_string();
                if !name.is_empty() && !seen.iter().any(|s| s == &name) {
                    seen.push(name.clone());
                    sources.push(AudioCaptureSource::SystemLoopbackDevice { name });
                }
            }
        }
    }

    sources.push(AudioCaptureSource::InputDefault);
    if let Ok(devs) = host.input_devices() {
        let mut seen = Vec::<String>::new();
        for dev in devs {
            if let Ok(desc) = dev.description() {
                let name = desc.name().trim().to_string();
                if !name.is_empty() && !seen.iter().any(|s| s == &name) {
                    seen.push(name.clone());
                    sources.push(AudioCaptureSource::InputDevice { name });
                }
            }
        }
    }
    sources
}

/// Zero-allocation sample format normalization trait supporting all Windows WASAPI / cpal formats.
pub trait SampleToF32: Copy {
    fn to_f32_norm(self) -> f32;
}

impl SampleToF32 for f32 {
    #[inline(always)]
    fn to_f32_norm(self) -> f32 {
        fin0(self)
    }
}

impl SampleToF32 for f64 {
    #[inline(always)]
    fn to_f32_norm(self) -> f32 {
        fin0(self as f32)
    }
}

impl SampleToF32 for i16 {
    #[inline(always)]
    fn to_f32_norm(self) -> f32 {
        self as f32 / 32_768.0
    }
}

impl SampleToF32 for i32 {
    #[inline(always)]
    fn to_f32_norm(self) -> f32 {
        (self as f64 / 2_147_483_648.0) as f32
    }
}

impl SampleToF32 for u16 {
    #[inline(always)]
    fn to_f32_norm(self) -> f32 {
        (self as f32 - 32_768.0) / 32_768.0
    }
}

impl SampleToF32 for i8 {
    #[inline(always)]
    fn to_f32_norm(self) -> f32 {
        self as f32 / 128.0
    }
}

impl SampleToF32 for u8 {
    #[inline(always)]
    fn to_f32_norm(self) -> f32 {
        (self as f32 - 128.0) / 128.0
    }
}

/// Converts an interleaved slice of any sample format and channel count (`1`, `2`, `6`, `8`, ...)
/// into stereo `[L, R]` `f32` frames with zero heap allocations.
///
/// - `1ch` (mono): duplicates `ch[0]` into `[L, R]`
/// - `2ch` (stereo): maps `[ch[0], ch[1]]`
/// - `> 2ch` (e.g. 5.1 / 7.1 surround): extracts Front Left (`ch[0]`) and Front Right (`ch[1]`)
#[inline]
pub fn convert_interleaved_chunk_to_stereo<T: SampleToF32>(
    interleaved: &[T],
    channels: usize,
    gain_lin: f32,
    out_stereo: &mut [[f32; 2]],
) -> usize {
    if channels == 0 || out_stereo.is_empty() {
        return 0;
    }
    let gain = if gain_lin.is_finite() { gain_lin } else { 1.0 };
    let avail_frames = interleaved.len() / channels;
    let n = avail_frames.min(out_stereo.len());
    if channels == 1 {
        for (i, dst) in out_stereo.iter_mut().take(n).enumerate() {
            let v = fin0(interleaved[i].to_f32_norm() * gain).clamp(-8.0, 8.0);
            *dst = [v, v];
        }
    } else {
        for (i, dst) in out_stereo.iter_mut().take(n).enumerate() {
            let base = i * channels;
            let l = fin0(interleaved[base].to_f32_norm() * gain).clamp(-8.0, 8.0);
            let r = fin0(interleaved[base + 1].to_f32_norm() * gain).clamp(-8.0, 8.0);
            *dst = [l, r];
        }
    }
    n
}

#[inline]
fn push_interleaved_to_ring<T: SampleToF32>(
    data: &[T],
    channels: usize,
    ring: &SpscStereoRingBuffer,
    last_cb_ns: &AtomicU64,
    epoch: Instant,
) {
    if channels == 0 || data.is_empty() {
        return;
    }
    let mut stack = [[0.0_f32; 2]; 512];
    let ch_stride = 512 * channels;
    let mut off = 0usize;
    while off < data.len() {
        let end = (off + ch_stride).min(data.len());
        let n = convert_interleaved_chunk_to_stereo(&data[off..end], channels, 1.0, &mut stack);
        if n > 0 {
            ring.push_frames(&stack[..n]);
        }
        off = end;
    }
    let now_ns = epoch.elapsed().as_nanos().min(u64::MAX as u128) as u64;
    last_cb_ns.store(now_ns.max(1), Ordering::Release);
}

fn decimation_factor_for_sr(sample_rate: u32) -> usize {
    if sample_rate > 104_000 {
        4
    } else if sample_rate > 52_000 {
        2
    } else {
        1
    }
}

/// Zero-allocation stereo anti-aliasing low-pass decimator (`1x`, `2x`, `4x`)
/// keeping 8192-FFT sub-bass resolution sharp across `44.1..192 kHz` drivers.
pub struct StereoDecimator {
    factor: usize,
    phase: usize,
    // 2-pole Butterworth biquad (DF2T) coefficients
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: [f32; 2],
    z2: [f32; 2],
}

impl StereoDecimator {
    pub fn new(input_sample_rate: u32) -> Self {
        let sr = input_sample_rate.max(8_000) as f64;
        let factor = decimation_factor_for_sr(input_sample_rate);
        if factor == 1 {
            return Self {
                factor: 1,
                phase: 0,
                b0: 1.0,
                b1: 0.0,
                b2: 0.0,
                a1: 0.0,
                a2: 0.0,
                z1: [0.0; 2],
                z2: [0.0; 2],
            };
        }
        let target_nyq = (sr / factor as f64) * 0.45;
        let fc = target_nyq.min(20_000.0);
        let k = (PI * fc / sr).tan();
        let q = std::f64::consts::FRAC_1_SQRT_2;
        let norm = 1.0 / (1.0 + k / q + k * k);
        Self {
            factor,
            phase: 0,
            b0: (k * k * norm) as f32,
            b1: (2.0 * k * k * norm) as f32,
            b2: (k * k * norm) as f32,
            a1: (2.0 * (k * k - 1.0) * norm) as f32,
            a2: ((1.0 - k / q + k * k) * norm) as f32,
            z1: [0.0; 2],
            z2: [0.0; 2],
        }
    }

    pub fn factor(&self) -> usize {
        self.factor
    }

    pub fn output_sample_rate(input_sample_rate: u32) -> u32 {
        input_sample_rate.max(8_000) / decimation_factor_for_sr(input_sample_rate) as u32
    }

    #[inline]
    pub fn process(&mut self, input: &[[f32; 2]], output: &mut [[f32; 2]]) -> usize {
        if self.factor <= 1 {
            let n = input.len().min(output.len());
            output[..n].copy_from_slice(&input[..n]);
            return n;
        }
        let mut written = 0usize;
        for frame in input {
            let mut out = [0.0_f32; 2];
            for ch in 0..2 {
                let x = fin0(frame[ch]);
                let y = self.b0 * x + self.z1[ch];
                self.z1[ch] = fin0(self.b1 * x - self.a1 * y + self.z2[ch]);
                self.z2[ch] = fin0(self.b2 * x - self.a2 * y);
                out[ch] = y;
            }
            self.phase += 1;
            if self.phase >= self.factor {
                self.phase = 0;
                if written < output.len() {
                    output[written] = out;
                    written += 1;
                } else {
                    break;
                }
            }
        }
        written
    }
}

/// Built-in zero-allocation calibration test signal generator (`TestSignalMode`).
pub struct TestSignalGenerator {
    sr: f64,
    mode: TestSignalMode,
    frame_idx: u64,
    rng_state: u64,
    pink_l: [f64; 7],
    pink_r: [f64; 7],
    tone_phase: f64,
    sweep_phase: f64,
    kick_phase: f64,
    chord_phases: [f64; 6],
}

impl TestSignalGenerator {
    pub fn new(sample_rate: u32, mode: TestSignalMode) -> Self {
        Self {
            sr: sample_rate.max(8_000) as f64,
            mode,
            frame_idx: 0,
            rng_state: 0x51C0_417E_2026_1229,
            pink_l: [0.0; 7],
            pink_r: [0.0; 7],
            tone_phase: 0.0,
            sweep_phase: 0.0,
            kick_phase: 0.0,
            chord_phases: [0.0; 6],
        }
    }

    pub fn set_mode(&mut self, mode: TestSignalMode) {
        if self.mode != mode {
            self.mode = mode;
            self.frame_idx = 0;
            self.tone_phase = 0.0;
            self.sweep_phase = 0.0;
            self.kick_phase = 0.0;
        }
    }

    pub fn mode(&self) -> TestSignalMode {
        self.mode
    }

    #[inline(always)]
    fn next_white(&mut self) -> f64 {
        let mut x = self.rng_state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.rng_state = x;
        let z = x.wrapping_mul(0x2545_F491_4F6C_DD1D);
        ((z >> 11) as f64 / (1_u64 << 53) as f64) * 2.0 - 1.0
    }

    #[inline(always)]
    fn step_pink(state: &mut [f64; 7], white: f64) -> f64 {
        state[0] = 0.99886 * state[0] + white * 0.0555179;
        state[1] = 0.99332 * state[1] + white * 0.0750759;
        state[2] = 0.96900 * state[2] + white * 0.1538520;
        state[3] = 0.86650 * state[3] + white * 0.3104856;
        state[4] = 0.55000 * state[4] + white * 0.5329522;
        state[5] = -0.7616 * state[5] - white * 0.0168980;
        let out = state[0] + state[1] + state[2] + state[3] + state[4] + state[5] + state[6] + white * 0.5362;
        state[6] = white * 0.115926;
        // Scale to approximately -14 dBFS RMS balanced 1/f noise
        out * 0.068
    }

    pub fn fill_stereo(&mut self, out: &mut [[f32; 2]]) {
        if self.mode == TestSignalMode::Off {
            for f in out.iter_mut() {
                *f = [0.0, 0.0];
            }
            return;
        }
        for f in out.iter_mut() {
            *f = self.next_frame();
            self.frame_idx = self.frame_idx.wrapping_add(1);
        }
    }

    #[inline]
    fn next_frame(&mut self) -> [f32; 2] {
        match self.mode {
            TestSignalMode::Off => [0.0, 0.0],
            TestSignalMode::PinkNoise => {
                let wl = self.next_white();
                let wr = self.next_white();
                let l = Self::step_pink(&mut self.pink_l, wl);
                let r = Self::step_pink(&mut self.pink_r, wr * 0.72 + wl * 0.28);
                [fin0(l as f32).clamp(-0.98, 0.98), fin0(r as f32).clamp(-0.98, 0.98)]
            }
            TestSignalMode::MusicPulse => {
                let t = self.frame_idx as f64 / self.sr;
                let beat_sec = 60.0 / 118.0;
                let beat_pos = (t / beat_sec).fract();
                let beat_num = (t / beat_sec).floor() as usize;
                let bt = beat_pos * beat_sec;

                let wl = self.next_white();
                let wr = self.next_white();
                let kick_env = (-bt / 0.095).exp();
                let kick_freq = 48.0 + 108.0 * (-bt / 0.024).exp();
                self.kick_phase += 2.0 * PI * kick_freq / self.sr;
                let kick = self.kick_phase.sin() * kick_env * 0.50;

                let snare = if beat_num % 2 == 1 {
                    let s_env = (-bt / 0.052).exp();
                    (wl * 0.62 + (2.0 * PI * 210.0 * t).sin() * 0.38) * s_env * 0.26
                } else {
                    0.0
                };
                let hat_t = (t / (beat_sec * 0.5)).fract() * beat_sec * 0.5;
                let hat = (wl - wr * 0.4) * (-hat_t / 0.014).exp() * 0.09;

                // Harmonic chord swell spanning low-mid to brilliance bands
                let freqs = [110.0_f64, 220.0, 329.63, 440.0, 659.25, 3951.07];
                let swell = 0.55 + 0.45 * (2.0 * PI * 0.5 * t / beat_sec).sin().abs();
                let mut ch_l = 0.0_f64;
                let mut ch_r = 0.0_f64;
                for (i, &hz) in freqs.iter().enumerate() {
                    self.chord_phases[i] += 2.0 * PI * hz / self.sr;
                    let amp = if i == 5 { 0.045 } else { 0.085 - i as f64 * 0.008 };
                    let s = self.chord_phases[i].sin() * amp * swell;
                    if i % 2 == 0 {
                        ch_l += s;
                        ch_r += s * 0.78;
                    } else {
                        ch_l += s * 0.74;
                        ch_r += s;
                    }
                }
                let l = kick + snare + hat + ch_l;
                let r = kick + snare - hat * 0.85 + ch_r;
                [fin0(l as f32).clamp(-0.98, 0.98), fin0(r as f32).clamp(-0.98, 0.98)]
            }
            TestSignalMode::LogSweep => {
                // Continuous 6-second logarithmic sine sweep 20 Hz -> 20 kHz at -10 dBFS
                let period = 6.0_f64;
                let u = ((self.frame_idx as f64 / self.sr) / period).fract();
                let f = 20.0 * (1000.0_f64).powf(u);
                self.sweep_phase += 2.0 * PI * f / self.sr;
                if self.sweep_phase > 2.0 * PI * 1024.0 {
                    self.sweep_phase -= 2.0 * PI * 1024.0;
                }
                let s = (self.sweep_phase.sin() * 0.31622777) as f32;
                [fin0(s), fin0(s)]
            }
            TestSignalMode::Tone1kHz => {
                // Phase-accurate 1000 Hz stereo sine at -12.0 dBFS (0.25118864 peak)
                self.tone_phase += 2.0 * PI * 1000.0 / self.sr;
                if self.tone_phase >= 2.0 * PI {
                    self.tone_phase -= 2.0 * PI;
                }
                let s = (self.tone_phase.sin() * 0.25118864) as f32;
                [fin0(s), fin0(s)]
            }
        }
    }
}

/// Deterministic, zero-allocation capture worker core combining live SPSC hardware ring drain,
/// `35 ms` WASAPI idle loopback watchdog, optional test signal generation, gain trim, DSP, and FFT.
pub struct AudioWorkerCore {
    capture_sr: u32,
    analyzer_sr: u32,
    decimator: StereoDecimator,
    dsp: DspChain,
    analyzer: AudioAnalyzer,
    test_gen: TestSignalGenerator,
    ring: Arc<SpscStereoRingBuffer>,
    last_callback_ns: Arc<AtomicU64>,
    raw_scratch: Box<[[f32; 2]; 2048]>,
    dec_scratch: Box<[[f32; 2]; 2048]>,
    callback_stalled: bool,
}

impl AudioWorkerCore {
    pub fn new(
        capture_sample_rate: u32,
        ring: Arc<SpscStereoRingBuffer>,
        last_callback_ns: Arc<AtomicU64>,
        writer: sonora_core::TripleBufferWriter<AudioFrameSnapshot>,
    ) -> (Self, DspCommandHandle) {
        let decimator = StereoDecimator::new(capture_sample_rate);
        let analyzer_sr = StereoDecimator::output_sample_rate(capture_sample_rate);
        let dsp = DspChain::new(analyzer_sr);
        let cmd = dsp.command_handle();
        let mut analyzer = AudioAnalyzer::new(analyzer_sr, writer);
        analyzer.set_stream_format(capture_sample_rate, 32, true, true);
        let test_gen = TestSignalGenerator::new(analyzer_sr, TestSignalMode::Off);
        (
            Self {
                capture_sr: capture_sample_rate.max(8_000),
                analyzer_sr,
                decimator,
                dsp,
                analyzer,
                test_gen,
                ring,
                last_callback_ns,
                raw_scratch: Box::new([[0.0; 2]; 2048]),
                dec_scratch: Box::new([[0.0; 2]; 2048]),
                callback_stalled: false,
            },
            cmd,
        )
    }

    pub fn set_stream_format(&mut self, sr_hz: u32, bits: u8, is_float: bool, is_loopback: bool) {
        self.analyzer
            .set_stream_format(sr_hz, bits, is_float, is_loopback);
    }

    pub fn set_now_playing_slot(&mut self, slot: Arc<sonora_core::NowPlayingSlot>) {
        self.analyzer.set_now_playing_slot(slot);
    }

    pub fn update_capture_stream_format(
        &mut self,
        capture_sr: u32,
        bits: u8,
        is_float: bool,
        is_loopback: bool,
    ) {
        let sr = capture_sr.max(8_000);
        if sr != self.capture_sr {
            self.capture_sr = sr;
            self.decimator = StereoDecimator::new(sr);
            let new_an_sr = StereoDecimator::output_sample_rate(sr);
            if new_an_sr != self.analyzer_sr {
                self.analyzer_sr = new_an_sr;
                self.analyzer.set_sample_rate_hz(new_an_sr);
                self.test_gen = TestSignalGenerator::new(new_an_sr, TestSignalMode::Off);
            }
        }
        self.analyzer
            .set_stream_format(sr, bits, is_float, is_loopback);
    }

    pub fn analyzer_sample_rate(&self) -> u32 {
        self.analyzer_sr
    }

    pub fn is_callback_stalled(&self) -> bool {
        self.callback_stalled
    }

    pub fn tick_worker(
        &mut self,
        now_ns: u64,
        elapsed_dt_sec: f32,
        test_mode: TestSignalMode,
        input_gain_db: f32,
    ) {
        let gain_db = fin0(input_gain_db).clamp(-12.0, 24.0);
        let gain_lin = 10.0_f32.powf(gain_db / 20.0);
        let dt_clamped = fin0(elapsed_dt_sec).clamp(0.001, 0.050);

        self.dsp.sync_pending_venue();
        self.test_gen.set_mode(test_mode);

        if test_mode != TestSignalMode::Off {
            // Drain stale hardware frames so switching back to live audio starts fresh.
            while self.ring.pop_frames(&mut *self.raw_scratch) > 0 {}
            self.callback_stalled = false;
            let frames = ((dt_clamped * self.analyzer_sr as f32).round() as usize).clamp(64, 2048);
            self.test_gen.fill_stereo(&mut self.dec_scratch[..frames]);
            for f in &mut self.dec_scratch[..frames] {
                f[0] = fin0(f[0] * gain_lin).clamp(-4.0, 4.0);
                f[1] = fin0(f[1] * gain_lin).clamp(-4.0, 4.0);
            }
            self.dsp.process_stereo_in_place(&mut self.dec_scratch[..frames]);
            self.analyzer.set_dsp_bypass_flag(self.dsp.is_bypassed());
            self.analyzer.process_stereo_frames(&self.dec_scratch[..frames]);
            return;
        }

        // Live audio path: pop captured hardware frames (zero fake fallback).
        let mut total_popped = 0usize;
        for _ in 0..16 {
            let popped = self.ring.pop_frames(&mut *self.raw_scratch);
            if popped == 0 {
                break;
            }
            total_popped += popped;
            let n = self.decimator.process(&self.raw_scratch[..popped], &mut *self.dec_scratch);
            if n > 0 {
                for f in &mut self.dec_scratch[..n] {
                    f[0] = fin0(f[0] * gain_lin).clamp(-4.0, 4.0);
                    f[1] = fin0(f[1] * gain_lin).clamp(-4.0, 4.0);
                }
                self.dsp.process_stereo_in_place(&mut self.dec_scratch[..n]);
                self.analyzer.set_dsp_bypass_flag(self.dsp.is_bypassed());
                self.analyzer.process_stereo_frames(&self.dec_scratch[..n]);
            }
        }

        if total_popped == 0 {
            let last_ns = self.last_callback_ns.load(Ordering::Acquire);
            if now_ns.saturating_sub(last_ns) > WASAPI_IDLE_WATCHDOG_NS {
                // Windows WASAPI loopback stops firing callbacks when zero apps emit audio.
                // Inject zero-filled silence frames so spectrum bars decay cleanly to 0.0.
                self.callback_stalled = true;
                self.analyzer.notify_watchdog_stall();
                let silent_n =
                    ((dt_clamped * self.analyzer_sr as f32).round() as usize).clamp(64, 2048);
                for f in &mut self.dec_scratch[..silent_n] {
                    *f = [0.0, 0.0];
                }
                self.dsp.process_stereo_in_place(&mut self.dec_scratch[..silent_n]);
                self.analyzer.set_dsp_bypass_flag(self.dsp.is_bypassed());
                self.analyzer.process_stereo_frames(&self.dec_scratch[..silent_n]);
            }
        } else {
            self.callback_stalled = false;
        }
    }
}

pub enum CaptureWorkerMsg {
    SwitchSource(AudioCaptureSource),
    RefreshSources,
    Shutdown,
}

#[derive(Clone, Debug)]
pub struct CaptureTelemetry {
    pub active_source: AudioCaptureSource,
    pub available_sources: Vec<AudioCaptureSource>,
    pub stream_active: bool,
    pub callback_stalled: bool,
    pub sample_rate: u32,
    pub channels: u16,
    pub format_label: &'static str,
    pub bits_per_sample: u8,
    pub is_float: bool,
    pub is_loopback: bool,
    pub status_note: String,
}

pub(crate) fn sample_format_telemetry(fmt: SampleFormat) -> (&'static str, u8, bool) {
    match fmt {
        SampleFormat::F32 => ("F32", 32, true),
        SampleFormat::F64 => ("F64", 32, true),
        SampleFormat::I32 => ("I32", 32, false),
        SampleFormat::U32 => ("U32", 32, false),
        SampleFormat::I24 => ("I24", 24, false),
        SampleFormat::U24 => ("U24", 24, false),
        SampleFormat::I16 => ("I16", 16, false),
        SampleFormat::U16 => ("U16", 16, false),
        SampleFormat::I8 => ("I8", 16, false),
        SampleFormat::U8 => ("U8", 16, false),
        _ => ("PCM", 32, false),
    }
}

fn build_ring_capture_stream(
    dev: &cpal::Device,
    cfg: StreamConfig,
    fmt: SampleFormat,
    channels: usize,
    ring: Arc<SpscStereoRingBuffer>,
    last_cb_ns: Arc<AtomicU64>,
    epoch: Instant,
) -> Result<Stream, AudioIoError> {
    let err_fn = |err| {
        eprintln!("[sonora-audio] live capture stream error: {err}");
    };
    macro_rules! build_fmt {
        ($ty:ty) => {{
            let r = Arc::clone(&ring);
            let ts = Arc::clone(&last_cb_ns);
            dev.build_input_stream(
                cfg,
                move |data: &[$ty], _| push_interleaved_to_ring(data, channels, &r, &ts, epoch),
                err_fn,
                None,
            )
            .map_err(|e| AudioIoError::Cpal(e.to_string()))
        }};
    }
    match fmt {
        SampleFormat::F32 => build_fmt!(f32),
        SampleFormat::F64 => build_fmt!(f64),
        SampleFormat::I16 => build_fmt!(i16),
        SampleFormat::I32 => build_fmt!(i32),
        SampleFormat::U16 => build_fmt!(u16),
        SampleFormat::I8 => build_fmt!(i8),
        SampleFormat::U8 => build_fmt!(u8),
        other => Err(AudioIoError::NoSupportedConfig(format!(
            "unsupported sample format {other:?}"
        ))),
    }
}

struct OpenedStreamInfo {
    stream: Stream,
    sr: u32,
    ch: u16,
    fmt_label: &'static str,
    bits: u8,
    is_float: bool,
    is_loopback: bool,
}

fn open_source_stream(
    source: &AudioCaptureSource,
    ring: Arc<SpscStereoRingBuffer>,
    last_cb_ns: Arc<AtomicU64>,
    epoch: Instant,
) -> Result<OpenedStreamInfo, AudioIoError> {
    let host = cpal::default_host();
    match source {
        AudioCaptureSource::SystemLoopbackDefault => {
            if let Some(dev) = host.default_output_device() {
                if let Ok(cfg) = dev.default_output_config() {
                    let sr = cfg.sample_rate();
                    let ch = cfg.channels();
                    let fmt = cfg.sample_format();
                    let (fmt_label, bits, is_float) = sample_format_telemetry(fmt);
                    let stream_cfg: StreamConfig = cfg.into();
                    // On Windows WASAPI, build_input_stream on an eRender device enables
                    // AUDCLNT_STREAMFLAGS_LOOPBACK automatically in cpal 0.18.
                    if let Ok(stream) = build_ring_capture_stream(
                        &dev,
                        stream_cfg,
                        fmt,
                        ch as usize,
                        Arc::clone(&ring),
                        Arc::clone(&last_cb_ns),
                        epoch,
                    ) {
                        stream.play().map_err(|e| AudioIoError::Cpal(e.to_string()))?;
                        return Ok(OpenedStreamInfo {
                            stream,
                            sr,
                            ch,
                            fmt_label,
                            bits,
                            is_float,
                            is_loopback: true,
                        });
                    }
                }
            }
            // Non-Windows fallback: attempt default input device if loopback is unavailable.
            if !cfg!(target_os = "windows") {
                if let Some(dev) = host.default_input_device() {
                    if let Ok(cfg) = dev.default_input_config() {
                        let sr = cfg.sample_rate();
                        let ch = cfg.channels();
                        let fmt = cfg.sample_format();
                        let (fmt_label, bits, is_float) = sample_format_telemetry(fmt);
                        let stream_cfg: StreamConfig = cfg.into();
                        let stream = build_ring_capture_stream(
                            &dev,
                            stream_cfg,
                            fmt,
                            ch as usize,
                            ring,
                            last_cb_ns,
                            epoch,
                        )?;
                        stream.play().map_err(|e| AudioIoError::Cpal(e.to_string()))?;
                        return Ok(OpenedStreamInfo {
                            stream,
                            sr,
                            ch,
                            fmt_label,
                            bits,
                            is_float,
                            is_loopback: false,
                        });
                    }
                }
            }
            Err(AudioIoError::DeviceNotFound(
                "default output loopback unavailable".into(),
            ))
        }
        AudioCaptureSource::SystemLoopbackDevice { name } => {
            let needle = name.trim().to_ascii_lowercase();
            let devs = host
                .output_devices()
                .map_err(|e| AudioIoError::Cpal(e.to_string()))?;
            for dev in devs {
                let dname = dev
                    .description()
                    .map(|d| d.name().to_string())
                    .unwrap_or_default();
                if dname.to_ascii_lowercase() == needle
                    || dname.to_ascii_lowercase().contains(&needle)
                {
                    let cfg = dev
                        .default_output_config()
                        .map_err(|e| AudioIoError::NoSupportedConfig(e.to_string()))?;
                    let sr = cfg.sample_rate();
                    let ch = cfg.channels();
                    let fmt = cfg.sample_format();
                    let (fmt_label, bits, is_float) = sample_format_telemetry(fmt);
                    let stream_cfg: StreamConfig = cfg.into();
                    let stream = build_ring_capture_stream(
                        &dev,
                        stream_cfg,
                        fmt,
                        ch as usize,
                        ring,
                        last_cb_ns,
                        epoch,
                    )?;
                    stream.play().map_err(|e| AudioIoError::Cpal(e.to_string()))?;
                    return Ok(OpenedStreamInfo {
                        stream,
                        sr,
                        ch,
                        fmt_label,
                        bits,
                        is_float,
                        is_loopback: true,
                    });
                }
            }
            Err(AudioIoError::DeviceNotFound(name.clone()))
        }
        AudioCaptureSource::InputDefault => {
            let dev = host
                .default_input_device()
                .ok_or_else(|| AudioIoError::DeviceNotFound("default input device".into()))?;
            let cfg = dev
                .default_input_config()
                .map_err(|e| AudioIoError::NoSupportedConfig(e.to_string()))?;
            let sr = cfg.sample_rate();
            let ch = cfg.channels();
            let fmt = cfg.sample_format();
            let (fmt_label, bits, is_float) = sample_format_telemetry(fmt);
            let stream_cfg: StreamConfig = cfg.into();
            let stream =
                build_ring_capture_stream(&dev, stream_cfg, fmt, ch as usize, ring, last_cb_ns, epoch)?;
            stream.play().map_err(|e| AudioIoError::Cpal(e.to_string()))?;
            Ok(OpenedStreamInfo {
                stream,
                sr,
                ch,
                fmt_label,
                bits,
                is_float,
                is_loopback: false,
            })
        }
        AudioCaptureSource::InputDevice { name } => {
            let needle = name.trim().to_ascii_lowercase();
            let devs = host
                .input_devices()
                .map_err(|e| AudioIoError::Cpal(e.to_string()))?;
            for dev in devs {
                let dname = dev
                    .description()
                    .map(|d| d.name().to_string())
                    .unwrap_or_default();
                if dname.to_ascii_lowercase() == needle
                    || dname.to_ascii_lowercase().contains(&needle)
                {
                    let cfg = dev
                        .default_input_config()
                        .map_err(|e| AudioIoError::NoSupportedConfig(e.to_string()))?;
                    let sr = cfg.sample_rate();
                    let ch = cfg.channels();
                    let fmt = cfg.sample_format();
                    let (fmt_label, bits, is_float) = sample_format_telemetry(fmt);
                    let stream_cfg: StreamConfig = cfg.into();
                    let stream = build_ring_capture_stream(
                        &dev,
                        stream_cfg,
                        fmt,
                        ch as usize,
                        ring,
                        last_cb_ns,
                        epoch,
                    )?;
                    stream.play().map_err(|e| AudioIoError::Cpal(e.to_string()))?;
                    return Ok(OpenedStreamInfo {
                        stream,
                        sr,
                        ch,
                        fmt_label,
                        bits,
                        is_float,
                        is_loopback: false,
                    });
                }
            }
            Err(AudioIoError::DeviceNotFound(name.clone()))
        }
    }
}

/// Shared handles for controlling the live capture worker thread without locks on the hot path.
pub struct LiveCaptureControl {
    pub tx: Sender<CaptureWorkerMsg>,
    pub telemetry: Arc<Mutex<CaptureTelemetry>>,
    pub test_signal_mode: Arc<AtomicU8>,
    pub input_gain_db_bits: Arc<AtomicU32>,
    pub stream_active: Arc<AtomicBool>,
    pub callback_stalled: Arc<AtomicBool>,
    pub active_sr: Arc<AtomicU32>,
    pub now_playing_slot: Arc<sonora_core::NowPlayingSlot>,
}

pub fn spawn_live_capture_worker(
    initial_source: AudioCaptureSource,
    initial_gain_db: f32,
) -> (
    DspCommandHandle,
    TripleBufferReader<AudioFrameSnapshot>,
    LiveCaptureControl,
    Arc<AtomicBool>,
    JoinHandle<()>,
) {
    let (writer, rx) = triple_buffer(AudioFrameSnapshot::default());
    let ring = Arc::new(SpscStereoRingBuffer::with_capacity_pow2(65_536));
    let last_cb_ns = Arc::new(AtomicU64::new(0));
    let epoch = Instant::now();

    let (tx, cmd_rx): (Sender<CaptureWorkerMsg>, Receiver<CaptureWorkerMsg>) = mpsc::channel();
    let stop_flag = Arc::new(AtomicBool::new(false));
    let stop_w = Arc::clone(&stop_flag);
    let test_signal_mode = Arc::new(AtomicU8::new(TestSignalMode::Off.as_u8()));
    let test_w = Arc::clone(&test_signal_mode);
    let input_gain_db_bits = Arc::new(AtomicU32::new(fin0(initial_gain_db).clamp(-12.0, 24.0).to_bits()));
    let gain_w = Arc::clone(&input_gain_db_bits);
    let stream_active = Arc::new(AtomicBool::new(false));
    let active_w = Arc::clone(&stream_active);
    let callback_stalled = Arc::new(AtomicBool::new(true));
    let stalled_w = Arc::clone(&callback_stalled);
    let active_sr = Arc::new(AtomicU32::new(48_000));
    let sr_w = Arc::clone(&active_sr);
    let now_playing_slot = Arc::new(sonora_core::NowPlayingSlot::new());

    let initial_sources = enumerate_capture_sources();
    let telemetry = Arc::new(Mutex::new(CaptureTelemetry {
        active_source: initial_source.clone(),
        available_sources: initial_sources,
        stream_active: false,
        callback_stalled: true,
        sample_rate: 48_000,
        channels: 2,
        format_label: "F32",
        bits_per_sample: 32,
        is_float: true,
        is_loopback: true,
        status_note: "Initializing...".into(),
    }));
    let tel_w = Arc::clone(&telemetry);

    let initial_stream = open_source_stream(
        &initial_source,
        Arc::clone(&ring),
        Arc::clone(&last_cb_ns),
        epoch,
    );
    let (mut active_stream, init_sr, init_ch, init_fmt, init_bits, init_float, init_loop, init_note) =
        match initial_stream {
            Ok(info) => {
                active_w.store(true, Ordering::Release);
                sr_w.store(info.sr, Ordering::Release);
                (
                    Some(info.stream),
                    info.sr,
                    info.ch,
                    info.fmt_label,
                    info.bits,
                    info.is_float,
                    info.is_loopback,
                    "Live".to_string(),
                )
            }
            Err(e) => {
                active_w.store(false, Ordering::Release);
                (
                    None,
                    48_000,
                    2,
                    "F32",
                    32,
                    true,
                    matches!(
                        initial_source,
                        AudioCaptureSource::SystemLoopbackDefault
                            | AudioCaptureSource::SystemLoopbackDevice { .. }
                    ),
                    format!("Standby ({e})"),
                )
            }
        };
    if let Ok(mut t) = tel_w.lock() {
        t.stream_active = active_stream.is_some();
        t.sample_rate = init_sr;
        t.channels = init_ch;
        t.format_label = init_fmt;
        t.bits_per_sample = init_bits;
        t.is_float = init_float;
        t.is_loopback = init_loop;
        t.status_note = init_note;
    }

    let (mut core, dsp_cmd) = AudioWorkerCore::new(init_sr, Arc::clone(&ring), Arc::clone(&last_cb_ns), writer);
    core.set_stream_format(init_sr, init_bits, init_float, init_loop);
    core.set_now_playing_slot(Arc::clone(&now_playing_slot));

    let worker = thread::spawn(move || {
        let mut last_tick = Instant::now();
        let mut empty_buf = [[0.0_f32; 2]; 256];
        while !stop_w.load(Ordering::Acquire) {
            // Drain non-blocking device switch / refresh commands
            while let Ok(msg) = cmd_rx.try_recv() {
                match msg {
                    CaptureWorkerMsg::Shutdown => {
                        drop(active_stream.take());
                        return;
                    }
                    CaptureWorkerMsg::RefreshSources => {
                        let list = enumerate_capture_sources();
                        if let Ok(mut t) = tel_w.lock() {
                            t.available_sources = list;
                        }
                    }
                    CaptureWorkerMsg::SwitchSource(src) => {
                        // Drop old stream before opening the new one
                        drop(active_stream.take());
                        while ring.pop_frames(&mut empty_buf) > 0 {}
                        last_cb_ns.store(0, Ordering::Release);
                        match open_source_stream(&src, Arc::clone(&ring), Arc::clone(&last_cb_ns), epoch) {
                            Ok(info) => {
                                core.update_capture_stream_format(
                                    info.sr,
                                    info.bits,
                                    info.is_float,
                                    info.is_loopback,
                                );
                                active_stream = Some(info.stream);
                                active_w.store(true, Ordering::Release);
                                sr_w.store(info.sr, Ordering::Release);
                                if let Ok(mut t) = tel_w.lock() {
                                    t.active_source = src;
                                    t.stream_active = true;
                                    t.sample_rate = info.sr;
                                    t.channels = info.ch;
                                    t.format_label = info.fmt_label;
                                    t.bits_per_sample = info.bits;
                                    t.is_float = info.is_float;
                                    t.is_loopback = info.is_loopback;
                                    t.status_note = "Live".into();
                                }
                            }
                            Err(e) => {
                                active_w.store(false, Ordering::Release);
                                if let Ok(mut t) = tel_w.lock() {
                                    t.active_source = src;
                                    t.stream_active = false;
                                    t.status_note = format!("Standby ({e})");
                                }
                            }
                        }
                    }
                }
            }

            let now_inst = Instant::now();
            let dt = now_inst.duration_since(last_tick).as_secs_f32().clamp(0.001, 0.050);
            last_tick = now_inst;
            let now_ns = epoch.elapsed().as_nanos().min(u64::MAX as u128) as u64;
            let test_mode = TestSignalMode::from_u8(test_w.load(Ordering::Relaxed));
            let gain_db = f32::from_bits(gain_w.load(Ordering::Relaxed));

            core.tick_worker(now_ns, dt, test_mode, gain_db);
            stalled_w.store(core.is_callback_stalled(), Ordering::Release);
            if let Ok(mut t) = tel_w.try_lock() {
                t.callback_stalled = core.is_callback_stalled();
            }

            thread::sleep(Duration::from_millis(4));
        }
        drop(active_stream.take());
    });

    let ctrl = LiveCaptureControl {
        tx,
        telemetry,
        test_signal_mode,
        input_gain_db_bits,
        stream_active,
        callback_stalled,
        active_sr,
        now_playing_slot,
    };
    (dsp_cmd, rx, ctrl, stop_flag, worker)
}
