use std::f64::consts::PI;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{BufferSize, SampleFormat, Stream, StreamConfig};
use sonora_core::{fin0, triple_buffer, AudioFrameSnapshot, TripleBufferReader};

use crate::analyzer::AudioAnalyzer;
use crate::dsp_chain::{DspChain, DspCommandHandle};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum EndpointDirection {
    Capture,
    LoopbackRender,
    PhysicalRender,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AudioEndpointInfo {
    pub id: String,
    pub name: String,
    pub direction: EndpointDirection,
    pub is_default: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FeedbackInterlockError {
    VirtualSinkBlocked {
        sink_name: String,
        sink_id: String,
        matched_token: &'static str,
    },
    ExactLoopbackEndpointMatch {
        capture: String,
        output: String,
    },
    VirtualFamilyFeedbackLoop {
        family: &'static str,
        capture: String,
        output: String,
    },
    UnverifiedDefaultSink {
        capture: String,
    },
}

impl std::fmt::Display for FeedbackInterlockError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::VirtualSinkBlocked {
                sink_name,
                sink_id,
                matched_token,
            } => write!(
                f,
                "feedback interlock blocked virtual output sink \"{sink_name}\" ({sink_id}) matching \"{matched_token}\""
            ),
            Self::ExactLoopbackEndpointMatch { capture, output } => write!(
                f,
                "feedback interlock blocked output \"{output}\" because it matches loopback capture \"{capture}\""
            ),
            Self::VirtualFamilyFeedbackLoop {
                family,
                capture,
                output,
            } => write!(
                f,
                "feedback interlock blocked matched virtual family \"{family}\" ({capture} -> {output})"
            ),
            Self::UnverifiedDefaultSink { capture } => write!(
                f,
                "feedback interlock blocked unverified default output while capturing \"{capture}\""
            ),
        }
    }
}

impl std::error::Error for FeedbackInterlockError {}

#[derive(Debug)]
pub enum AudioIoError {
    Interlock(FeedbackInterlockError),
    DeviceNotFound(String),
    NoSupportedConfig(String),
    Cpal(String),
    Platform(String),
}

impl std::fmt::Display for AudioIoError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Interlock(e) => write!(f, "{e}"),
            Self::DeviceNotFound(msg) => write!(f, "audio device not found: {msg}"),
            Self::NoSupportedConfig(msg) => write!(f, "no supported audio stream config: {msg}"),
            Self::Cpal(msg) => write!(f, "cpal audio error: {msg}"),
            Self::Platform(msg) => write!(f, "platform audio error: {msg}"),
        }
    }
}

impl std::error::Error for AudioIoError {}

impl From<FeedbackInterlockError> for AudioIoError {
    fn from(value: FeedbackInterlockError) -> Self {
        Self::Interlock(value)
    }
}

const VIRTUAL_ENDPOINT_TOKENS: &[&str] = &[
    "vb-audio",
    "virtual cable",
    "cable input",
    "cable output",
    "cable-a",
    "cable-b",
    "hi-fi cable",
    "voicemeeter",
    "blackhole",
    "soundflower",
    "sonora virtual",
    "sonora dsp",
    "virtual audio",
    "loopback",
];

/// Returns the matched virtual/loopback token if `name` or `id` looks like a virtual cable.
pub fn is_virtual_loopback_endpoint(name: &str, id: &str) -> Option<&'static str> {
    let n = name.to_ascii_lowercase();
    let i = id.to_ascii_lowercase();
    for &tok in VIRTUAL_ENDPOINT_TOKENS {
        if n.contains(tok) || i.contains(tok) {
            return Some(tok);
        }
    }
    None
}

fn detect_virtual_family(name: &str, id: &str) -> Option<&'static str> {
    let s = format!("{} {}", name.to_ascii_lowercase(), id.to_ascii_lowercase());
    if s.contains("vb-audio") || s.contains("cable input") || s.contains("cable output") || s.contains("virtual cable") {
        Some("vb-cable")
    } else if s.contains("voicemeeter") {
        Some("voicemeeter")
    } else if s.contains("sonora virtual") || s.contains("sonora dsp") {
        Some("sonora-virtual")
    } else if s.contains("blackhole") {
        Some("blackhole")
    } else if s.contains("soundflower") {
        Some("soundflower")
    } else {
        None
    }
}

/// Hard Virtual-Cable Feedback Loop Interlock.
///
/// Refuses routing wet speaker output to any virtual loopback sink (`VB-Audio`,
/// `Virtual Cable`, `CABLE Input`, etc.), matching virtual cable family, unverified
/// default sinks under loopback/virtual capture, or the exact endpoint being captured.
pub fn validate_output_sink_interlock(
    capture: &AudioEndpointInfo,
    output: &AudioEndpointInfo,
) -> Result<(), FeedbackInterlockError> {
    if let Some(tok) = is_virtual_loopback_endpoint(&output.name, &output.id) {
        return Err(FeedbackInterlockError::VirtualSinkBlocked {
            sink_name: output.name.clone(),
            sink_id: output.id.clone(),
            matched_token: tok,
        });
    }

    let cap_id = capture.id.trim();
    let out_id = output.id.trim();
    let cap_name = capture.name.trim();
    let out_name = output.name.trim();

    if (!cap_id.is_empty() && cap_id.eq_ignore_ascii_case(out_id))
        || (!cap_name.is_empty() && cap_name.eq_ignore_ascii_case(out_name))
    {
        return Err(FeedbackInterlockError::ExactLoopbackEndpointMatch {
            capture: capture.name.clone(),
            output: output.name.clone(),
        });
    }

    if let (Some(cf), Some(of)) = (
        detect_virtual_family(&capture.name, &capture.id),
        detect_virtual_family(&output.name, &output.id),
    ) {
        if cf == of {
            return Err(FeedbackInterlockError::VirtualFamilyFeedbackLoop {
                family: cf,
                capture: capture.name.clone(),
                output: output.name.clone(),
            });
        }
    }

    let cap_is_loopback_or_virtual = capture.direction == EndpointDirection::LoopbackRender
        || is_virtual_loopback_endpoint(&capture.name, &capture.id).is_some();
    if cap_is_loopback_or_virtual
        && (out_id.is_empty() || out_id.eq_ignore_ascii_case("default") || out_name.is_empty())
    {
        return Err(FeedbackInterlockError::UnverifiedDefaultSink {
            capture: capture.name.clone(),
        });
    }

    Ok(())
}

/// Selects a verified safe physical speaker output endpoint for `capture`.
pub fn select_safe_physical_output<'a>(
    capture: &AudioEndpointInfo,
    outputs: &'a [AudioEndpointInfo],
    preferred_id: Option<&str>,
) -> Result<&'a AudioEndpointInfo, FeedbackInterlockError> {
    if let Some(pref) = preferred_id.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(dev) = outputs.iter().find(|d| d.id.trim().eq_ignore_ascii_case(pref)) {
            validate_output_sink_interlock(capture, dev)?;
            return Ok(dev);
        }
    }

    let mut last_err = FeedbackInterlockError::UnverifiedDefaultSink {
        capture: capture.name.clone(),
    };
    for dev in outputs {
        match validate_output_sink_interlock(capture, dev) {
            Ok(()) => return Ok(dev),
            Err(e) => last_err = e,
        }
    }
    Err(last_err)
}

/// Pre-allocated lock-free SPSC stereo ring buffer connecting capture/DSP -> speaker output.
#[repr(align(64))]
struct CachePaddedAtomicUsize(AtomicUsize);

pub struct SpscStereoRingBuffer {
    buf: Box<[[f32; 2]]>,
    mask: usize,
    write_pos: CachePaddedAtomicUsize,
    read_pos: CachePaddedAtomicUsize,
}

impl SpscStereoRingBuffer {
    pub fn with_capacity_pow2(capacity: usize) -> Self {
        let cap = capacity.next_power_of_two().max(256);
        Self {
            buf: vec![[0.0; 2]; cap].into_boxed_slice(),
            mask: cap - 1,
            write_pos: CachePaddedAtomicUsize(AtomicUsize::new(0)),
            read_pos: CachePaddedAtomicUsize(AtomicUsize::new(0)),
        }
    }

    /// Pushes as many stereo frames as fit without blocking or allocating.
    ///
    /// # Safety
    /// Must only be called from a single producer thread.
    #[inline]
    pub fn push_frames(&self, frames: &[[f32; 2]]) -> usize {
        let cap = self.buf.len();
        let w = self.write_pos.0.load(Ordering::Relaxed);
        let r = self.read_pos.0.load(Ordering::Acquire);
        let free = cap.saturating_sub(w.wrapping_sub(r));
        let count = frames.len().min(free);
        let base_ptr = self.buf.as_ptr() as *mut [f32; 2];
        for (i, &frame) in frames.iter().take(count).enumerate() {
            let slot = (w.wrapping_add(i)) & self.mask;
            // SAFETY: Single producer owns slots in `[w, r + cap)`.
            unsafe {
                base_ptr.add(slot).write([fin0(frame[0]), fin0(frame[1])]);
            }
        }
        self.write_pos.0.store(w.wrapping_add(count), Ordering::Release);
        count
    }

    /// Pops stereo frames into `out`, zero-filling cleanly on underrun.
    ///
    /// # Safety
    /// Must only be called from a single consumer thread.
    #[inline]
    pub fn pop_frames(&self, out: &mut [[f32; 2]]) -> usize {
        let r = self.read_pos.0.load(Ordering::Relaxed);
        let w = self.write_pos.0.load(Ordering::Acquire);
        let avail = w.wrapping_sub(r);
        let count = out.len().min(avail);
        for (i, dst) in out.iter_mut().take(count).enumerate() {
            let slot = (r.wrapping_add(i)) & self.mask;
            *dst = self.buf[slot];
        }
        for dst in out.iter_mut().skip(count) {
            *dst = [0.0, 0.0];
        }
        self.read_pos.0.store(r.wrapping_add(count), Ordering::Release);
        count
    }
}

unsafe impl Sync for SpscStereoRingBuffer {}
unsafe impl Send for SpscStereoRingBuffer {}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PathologicalRegime {
    Silence,
    NaN,
    PosInf,
    NegInf,
    SubnormalDenormal,
    FullScaleSquareClip,
    DcOffsetPlus5,
    DiracImpulse,
    MixedChaos,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum SynthSignalMode {
    ReferenceMasterMix,
    CalibrationSine { freq_hz: f32, gain_linear: f32 },
    PathologicalFuzz(PathologicalRegime),
}

/// Deterministic zero-allocation Reference Mastering Signal Synthesizer for Linux CI,
/// headless 5K rendering, calibration tones, and pathological fuzzing.
pub struct ReferenceMasteringSynthesizer {
    sr: f64,
    mode: SynthSignalMode,
    frame_idx: u64,
    rng_state: u64,
    // 7-pole Paul Kellet pink-noise state
    pink: [f64; 7],
    // Haas delay buffer for chord stereo widening (~0.45 ms)
    haas_buf: [f64; 64],
    haas_pos: usize,
    // Sine/sweep phase accumulators
    sine_phase: f64,
    bass_phase: f64,
    sweep_phase: f64,
    kick_phase: f64,
    chord_phases: [f64; 4],
}

impl ReferenceMasteringSynthesizer {
    pub fn new(sample_rate: u32, mode: SynthSignalMode) -> Self {
        Self {
            sr: sample_rate.max(8_000) as f64,
            mode,
            frame_idx: 0,
            rng_state: 0x534F_4E4F_5241_4632,
            pink: [0.0; 7],
            haas_buf: [0.0; 64],
            haas_pos: 0,
            sine_phase: 0.0,
            bass_phase: 0.0,
            sweep_phase: 0.0,
            kick_phase: 0.0,
            chord_phases: [0.0; 4],
        }
    }

    pub fn set_mode(&mut self, mode: SynthSignalMode) {
        self.mode = mode;
        self.frame_idx = 0;
    }

    #[inline(always)]
    fn next_white(&mut self) -> f64 {
        // Deterministic SplitMix64 PRNG mapped to [-1.0, 1.0]
        self.rng_state = self.rng_state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.rng_state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^= z >> 31;
        ((z >> 11) as f64 / (1_u64 << 53) as f64) * 2.0 - 1.0
    }

    #[inline(always)]
    fn next_pink(&mut self, white: f64) -> f64 {
        self.pink[0] = 0.99886 * self.pink[0] + white * 0.0555179;
        self.pink[1] = 0.99332 * self.pink[1] + white * 0.0750759;
        self.pink[2] = 0.96900 * self.pink[2] + white * 0.1538520;
        self.pink[3] = 0.86650 * self.pink[3] + white * 0.3104856;
        self.pink[4] = 0.55000 * self.pink[4] + white * 0.5329522;
        self.pink[5] = -0.7616 * self.pink[5] - white * 0.0168980;
        let out = self.pink[0]
            + self.pink[1]
            + self.pink[2]
            + self.pink[3]
            + self.pink[4]
            + self.pink[5]
            + self.pink[6]
            + white * 0.5362;
        self.pink[6] = white * 0.115926;
        out * 0.11
    }

    pub fn fill_stereo(&mut self, out: &mut [[f32; 2]]) {
        for frame in out.iter_mut() {
            *frame = self.next_frame();
            self.frame_idx = self.frame_idx.wrapping_add(1);
        }
    }

    #[inline]
    fn next_frame(&mut self) -> [f32; 2] {
        match self.mode {
            SynthSignalMode::CalibrationSine {
                freq_hz,
                gain_linear,
            } => {
                let s = (self.sine_phase.sin() * gain_linear as f64) as f32;
                self.sine_phase += 2.0 * PI * (freq_hz as f64) / self.sr;
                if self.sine_phase > 2.0 * PI {
                    self.sine_phase -= 2.0 * PI;
                }
                [s, s]
            }
            SynthSignalMode::PathologicalFuzz(regime) => {
                self.next_pathological_frame(regime, self.frame_idx)
            }
            SynthSignalMode::ReferenceMasterMix => self.next_reference_mix_frame(),
        }
    }

    #[inline]
    fn next_pathological_frame(&self, regime: PathologicalRegime, idx: u64) -> [f32; 2] {
        match regime {
            PathologicalRegime::Silence => [0.0, 0.0],
            PathologicalRegime::NaN => {
                if idx % 2 == 0 {
                    [f32::NAN, f32::from_bits(0x7FC0_1234)]
                } else {
                    [f32::from_bits(0xFFC0_ABCD), f32::NAN]
                }
            }
            PathologicalRegime::PosInf => [f32::INFINITY, f32::INFINITY],
            PathologicalRegime::NegInf => [f32::NEG_INFINITY, f32::NEG_INFINITY],
            PathologicalRegime::SubnormalDenormal => {
                let tiny = if idx % 2 == 0 {
                    f32::from_bits(1)
                } else {
                    -f32::from_bits(0x007F_FFFF)
                };
                [tiny, -tiny]
            }
            PathologicalRegime::FullScaleSquareClip => {
                if (idx / 16) % 2 == 0 {
                    [1.0, -1.0]
                } else {
                    [-1.0, 1.0]
                }
            }
            PathologicalRegime::DcOffsetPlus5 => [5.0, 5.0],
            PathologicalRegime::DiracImpulse => {
                if idx == 0 || idx % 8192 == 0 {
                    [1.0, 1.0]
                } else {
                    [0.0, 0.0]
                }
            }
            PathologicalRegime::MixedChaos => match (idx / 64) % 8 {
                0 => self.next_pathological_frame(PathologicalRegime::Silence, idx),
                1 => self.next_pathological_frame(PathologicalRegime::NaN, idx),
                2 => self.next_pathological_frame(PathologicalRegime::PosInf, idx),
                3 => self.next_pathological_frame(PathologicalRegime::NegInf, idx),
                4 => self.next_pathological_frame(PathologicalRegime::SubnormalDenormal, idx),
                5 => self.next_pathological_frame(PathologicalRegime::FullScaleSquareClip, idx),
                6 => self.next_pathological_frame(PathologicalRegime::DcOffsetPlus5, idx),
                _ => self.next_pathological_frame(PathologicalRegime::DiracImpulse, idx),
            },
        }
    }

    fn next_reference_mix_frame(&mut self) -> [f32; 2] {
        let t = self.frame_idx as f64 / self.sr;
        let beat_sec = 60.0 / 124.0;
        let beat_pos = (t / beat_sec).fract();
        let beat_num = (t / beat_sec).floor() as usize;
        let beat_t = beat_pos * beat_sec;

        let white = self.next_white();
        let pink = self.next_pink(white);

        // 1. Drum transients: pitch-swept kick + snare + metallic hi-hat
        let kick_env = (-beat_t / 0.085).exp();
        let kick_freq = 48.0 + 110.0 * (-beat_t / 0.022).exp();
        self.kick_phase += 2.0 * PI * kick_freq / self.sr;
        let kick = self.kick_phase.sin() * kick_env * 0.42;

        let snare = if beat_num % 2 == 1 {
            let env = (-beat_t / 0.055).exp();
            (white * 0.65 + (2.0 * PI * 195.0 * t).sin() * 0.35) * env * 0.24
        } else {
            0.0
        };
        let sub_pos = (t / (beat_sec * 0.5)).fract() * beat_sec * 0.5;
        let hat = white * (-sub_pos / 0.015).exp() * 0.09;

        // 2. Bassline (A1, F1, C2, G1 rotation per bar)
        let bass_freqs = [55.0_f64, 43.6535, 65.4064, 48.9994];
        let bass_f = bass_freqs[(beat_num / 4) % 4];
        self.bass_phase += 2.0 * PI * bass_f / self.sr;
        let bass = (self.bass_phase.sin() * 0.78 + (self.bass_phase * 2.0).sin() * 0.22) * 0.22;

        // 3. Stereo Haas-widened harmonic chord triad (A minor: A3, C4, E4, A4)
        let chord_freqs = [220.0_f64, 261.6256, 329.6276, 440.0];
        let mut chord_m = 0.0_f64;
        for (i, &cf) in chord_freqs.iter().enumerate() {
            self.chord_phases[i] += 2.0 * PI * cf / self.sr;
            chord_m += self.chord_phases[i].sin() * 0.06;
        }
        let haas_delay = ((0.00045 * self.sr).round() as usize).clamp(1, 60);
        self.haas_buf[self.haas_pos] = chord_m;
        let delayed_chord = self.haas_buf[(self.haas_pos + 64 - haas_delay) % 64];
        self.haas_pos = (self.haas_pos + 1) % 64;

        // 4. Slow log-frequency pink-noise + sine sweep bed (25 Hz -> 16 kHz)
        let sweep_t = (t * 0.125).fract();
        let sweep_f = 25.0 * (16_000.0_f64 / 25.0).powf(sweep_t);
        self.sweep_phase += 2.0 * PI * sweep_f / self.sr;
        let bed = pink * 0.12 + self.sweep_phase.sin() * 0.04;

        let l = kick + snare + hat + bass + chord_m + bed;
        let r = kick + snare - hat * 0.8 + bass + delayed_chord + bed;
        [fin0(l as f32).clamp(-0.98, 0.98), fin0(r as f32).clamp(-0.98, 0.98)]
    }
}

/// Unified runtime owning DSP command handle + wait-free snapshot reader.
/// Works seamlessly in headless mode (Linux CI / bench) or live WASAPI / cpal mode.
pub struct SonoraAudioRuntime {
    sample_rate: u32,
    dsp_cmd: DspCommandHandle,
    snapshot_rx: TripleBufferReader<AudioFrameSnapshot>,
    stop_flag: Arc<AtomicBool>,
    worker: Option<JoinHandle<()>>,
    live_ctrl: Option<crate::capture::LiveCaptureControl>,
    #[allow(dead_code)]
    live_streams: Vec<Stream>,
    headless_dsp: Option<DspChain>,
    headless_analyzer: Option<AudioAnalyzer>,
    headless_synth: Option<ReferenceMasteringSynthesizer>,
}

impl SonoraAudioRuntime {
    /// Creates a headless synchronous runtime starting strictly in `SOURCE DIRECT (DRY)`.
    pub fn new_headless(sample_rate: u32, synth_mode: SynthSignalMode) -> Self {
        let (tx, rx) = triple_buffer(AudioFrameSnapshot::default());
        let dsp = DspChain::new(sample_rate);
        let cmd = dsp.command_handle();
        let analyzer = AudioAnalyzer::new(sample_rate, tx);
        let synth = ReferenceMasteringSynthesizer::new(sample_rate, synth_mode);

        Self {
            sample_rate: sample_rate.max(8_000),
            dsp_cmd: cmd,
            snapshot_rx: rx,
            stop_flag: Arc::new(AtomicBool::new(false)),
            worker: None,
            live_ctrl: None,
            live_streams: Vec::new(),
            headless_dsp: Some(dsp),
            headless_analyzer: Some(analyzer),
            headless_synth: Some(synth),
        }
    }

    /// Starts live Windows WASAPI loopback / input capture on a dedicated worker thread with
    /// `35 ms` idle callback stall watchdog and built-in `TestSignalMode::Off` default.
    /// Never injects fake demo audio when no hardware audio is playing or available.
    pub fn start_live_capture(
        initial_source: crate::capture::AudioCaptureSource,
        initial_gain_db: f32,
    ) -> Self {
        let (dsp_cmd, rx, ctrl, stop_flag, worker) =
            crate::capture::spawn_live_capture_worker(initial_source, initial_gain_db);
        let sr = ctrl.active_sr.load(Ordering::Acquire).max(8_000);
        Self {
            sample_rate: sr,
            dsp_cmd,
            snapshot_rx: rx,
            stop_flag,
            worker: Some(worker),
            live_ctrl: Some(ctrl),
            live_streams: Vec::new(),
            headless_dsp: None,
            headless_analyzer: None,
            headless_synth: None,
        }
    }

    /// Spawns a background deterministic synthesizer thread (Linux dev/CI live pump).
    pub fn start_synthetic_background(sample_rate: u32, synth_mode: SynthSignalMode) -> Self {
        let (tx, rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut dsp = DspChain::new(sample_rate);
        let cmd = dsp.command_handle();
        let mut analyzer = AudioAnalyzer::new(sample_rate, tx);
        let mut synth = ReferenceMasteringSynthesizer::new(sample_rate, synth_mode);
        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_worker = Arc::clone(&stop_flag);
        let sr = sample_rate.max(8_000);

        let worker = thread::spawn(move || {
            let mut block = [[0.0_f32; 2]; 256];
            let block_dur = Duration::from_secs_f64(256.0 / sr as f64);
            while !stop_worker.load(Ordering::Acquire) {
                synth.fill_stereo(&mut block);
                dsp.sync_pending_venue();
                dsp.process_stereo_in_place(&mut block);
                analyzer.set_dsp_bypass_flag(dsp.is_bypassed());
                analyzer.process_stereo_frames(&block);
                thread::sleep(block_dur);
            }
        });

        Self {
            sample_rate: sr,
            dsp_cmd: cmd,
            snapshot_rx: rx,
            stop_flag,
            worker: Some(worker),
            live_ctrl: None,
            live_streams: Vec::new(),
            headless_dsp: None,
            headless_analyzer: None,
            headless_synth: None,
        }
    }

    pub fn set_test_signal_mode(&self, mode: sonora_core::TestSignalMode) {
        if let Some(ctrl) = self.live_ctrl.as_ref() {
            ctrl.test_signal_mode.store(mode.as_u8(), Ordering::Release);
        }
    }

    pub fn test_signal_mode(&self) -> sonora_core::TestSignalMode {
        self.live_ctrl
            .as_ref()
            .map(|c| sonora_core::TestSignalMode::from_u8(c.test_signal_mode.load(Ordering::Acquire)))
            .unwrap_or(sonora_core::TestSignalMode::Off)
    }

    pub fn set_input_gain_db(&self, gain_db: f32) {
        if let Some(ctrl) = self.live_ctrl.as_ref() {
            let g = fin0(gain_db).clamp(-12.0, 24.0);
            ctrl.input_gain_db_bits.store(g.to_bits(), Ordering::Release);
        }
    }

    pub fn input_gain_db(&self) -> f32 {
        self.live_ctrl
            .as_ref()
            .map(|c| f32::from_bits(c.input_gain_db_bits.load(Ordering::Acquire)))
            .unwrap_or(0.0)
    }

    pub fn request_switch_source(&self, source: crate::capture::AudioCaptureSource) {
        if let Some(ctrl) = self.live_ctrl.as_ref() {
            let _ = ctrl.tx.send(crate::capture::CaptureWorkerMsg::SwitchSource(source));
        }
    }

    pub fn request_refresh_sources(&self) {
        if let Some(ctrl) = self.live_ctrl.as_ref() {
            let _ = ctrl.tx.send(crate::capture::CaptureWorkerMsg::RefreshSources);
        }
    }

    pub fn capture_telemetry(&self) -> Option<crate::capture::CaptureTelemetry> {
        self.live_ctrl
            .as_ref()
            .and_then(|c| c.telemetry.try_lock().ok().map(|t| t.clone()))
    }

    pub fn now_playing_slot(&self) -> Option<Arc<sonora_core::NowPlayingSlot>> {
        self.live_ctrl
            .as_ref()
            .map(|c| Arc::clone(&c.now_playing_slot))
    }

    pub fn is_capture_active(&self) -> bool {
        self.live_ctrl
            .as_ref()
            .map(|c| c.stream_active.load(Ordering::Acquire))
            .unwrap_or(false)
    }

    pub fn is_callback_stalled(&self) -> bool {
        self.live_ctrl
            .as_ref()
            .map(|c| c.callback_stalled.load(Ordering::Acquire))
            .unwrap_or(false)
    }

    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    pub fn dsp_command(&self) -> DspCommandHandle {
        self.dsp_cmd.clone()
    }

    /// Immediately latches `Shift+B` panic bypass (`SOURCE DIRECT (DRY)` via 5ms cosine ramp).
    pub fn trigger_panic_bypass(&mut self) {
        self.dsp_cmd.trigger_panic_bypass();
        if let Some(dsp) = self.headless_dsp.as_mut() {
            dsp.trigger_panic_bypass();
        }
    }

    /// Reads the newest analysis snapshot without locking or blocking.
    pub fn read_snapshot(&mut self) -> &AudioFrameSnapshot {
        self.snapshot_rx.read()
    }

    /// Synchronously synthesizes, processes, and analyzes `frames` in headless mode.
    pub fn pump_headless_synth(&mut self, buf: &mut [[f32; 2]]) {
        if let Some(synth) = self.headless_synth.as_mut() {
            synth.fill_stereo(buf);
        }
        self.pump_headless_buffer(buf);
    }

    /// Synchronously processes caller-supplied stereo frames through `DspChain` and `AudioAnalyzer`.
    pub fn pump_headless_buffer(&mut self, buf: &mut [[f32; 2]]) {
        if let Some(dsp) = self.headless_dsp.as_mut() {
            dsp.sync_pending_venue();
            dsp.process_stereo_in_place(buf);
            if let Some(an) = self.headless_analyzer.as_mut() {
                an.set_dsp_bypass_flag(dsp.is_bypassed());
                an.process_stereo_frames(buf);
            }
        }
    }

    pub fn headless_dsp_mut(&mut self) -> Option<&mut DspChain> {
        self.headless_dsp.as_mut()
    }

    /// Opens live audio capture (+ optional interlocked physical speaker output sink) via `cpal`.
    /// On Windows this supports native WASAPI loopback on the active default render endpoint
    /// or user-selected capture devices such as `CABLE Output (VB-Audio Virtual Cable)`.
    pub fn start_live_io(
        capture_selector: Option<&str>,
        speaker_selector: Option<&str>,
    ) -> Result<Self, AudioIoError> {
        let host = cpal::default_host();

        let (capture_dev, capture_info, cap_cfg) =
            resolve_capture_device(&host, capture_selector)?;

        let speaker_plan = if let Some(spk_sel) = speaker_selector {
            let (spk_dev, spk_info, spk_cfg) = resolve_output_device(&host, spk_sel)?;
            // Hard Virtual-Cable Feedback Loop Interlock BEFORE opening any output client.
            validate_output_sink_interlock(&capture_info, &spk_info)?;
            Some((spk_dev, spk_info, spk_cfg))
        } else {
            None
        };

        let sr = cap_cfg.sample_rate();
        let (tx, rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut dsp = DspChain::new(sr);
        let cmd = dsp.command_handle();
        let mut analyzer = AudioAnalyzer::new(sr, tx);
        let ring = Arc::new(SpscStereoRingBuffer::with_capacity_pow2(16_384));
        let ring_prod = Arc::clone(&ring);
        let has_speaker = speaker_plan.is_some();

        let cap_channels = cap_cfg.channels() as usize;
        let cap_format = cap_cfg.sample_format();
        let (_, cap_bits, cap_is_float) = crate::capture::sample_format_telemetry(cap_format);
        let cap_is_loopback = capture_info.direction == EndpointDirection::LoopbackRender;
        analyzer.set_stream_format(sr, cap_bits, cap_is_float, cap_is_loopback);
        let cap_stream_cfg: StreamConfig = cap_cfg.into();
        let mut scratch = vec![[0.0_f32; 2]; 2048];

        let input_stream = build_typed_input_stream(
            &capture_dev,
            cap_stream_cfg,
            cap_format,
            cap_channels,
            move |data: &[f32]| {
                process_interleaved_capture(
                    data,
                    cap_channels,
                    &mut scratch,
                    &mut dsp,
                    &mut analyzer,
                    has_speaker.then_some(ring_prod.as_ref()),
                );
            },
        )?;
        input_stream
            .play()
            .map_err(|e| AudioIoError::Cpal(e.to_string()))?;

        let mut live_streams = vec![input_stream];

        if let Some((spk_dev, spk_info, spk_cfg)) = speaker_plan {
            let spk_channels = spk_cfg.channels() as usize;
            let spk_format = spk_cfg.sample_format();
            let mut spk_stream_cfg: StreamConfig = spk_cfg.into();
            if let Some(min_frames) = query_low_latency_period_frames(&spk_info, spk_stream_cfg.sample_rate) {
                spk_stream_cfg.buffer_size = BufferSize::Fixed(min_frames);
            }
            let mut pop_scratch = vec![[0.0_f32; 2]; 2048];
            let ring_cons = Arc::clone(&ring);
            let output_stream = build_typed_output_stream(
                &spk_dev,
                spk_stream_cfg,
                spk_format,
                spk_channels,
                move |out: &mut [f32]| {
                    let frames = out.len() / spk_channels.max(1);
                    let mut off = 0;
                    while off < frames {
                        let n = (frames - off).min(pop_scratch.len());
                        ring_cons.pop_frames(&mut pop_scratch[..n]);
                        for i in 0..n {
                            let l = fin0(pop_scratch[i][0]).clamp(-1.0, 1.0);
                            let r = fin0(pop_scratch[i][1]).clamp(-1.0, 1.0);
                            let base = (off + i) * spk_channels;
                            if spk_channels >= 2 {
                                out[base] = l;
                                out[base + 1] = r;
                                for c in 2..spk_channels {
                                    out[base + c] = 0.0;
                                }
                            } else if spk_channels == 1 {
                                out[base] = 0.5 * (l + r);
                            }
                        }
                        off += n;
                    }
                },
            )?;
            output_stream
                .play()
                .map_err(|e| AudioIoError::Cpal(e.to_string()))?;
            live_streams.push(output_stream);
        }

        Ok(Self {
            sample_rate: sr,
            dsp_cmd: cmd,
            snapshot_rx: rx,
            stop_flag: Arc::new(AtomicBool::new(false)),
            worker: None,
            live_ctrl: None,
            live_streams,
            headless_dsp: None,
            headless_analyzer: None,
            headless_synth: None,
        })
    }
}

impl Drop for SonoraAudioRuntime {
    fn drop(&mut self) {
        self.stop_flag.store(true, Ordering::Release);
        if let Some(ctrl) = self.live_ctrl.as_ref() {
            let _ = ctrl.tx.send(crate::capture::CaptureWorkerMsg::Shutdown);
        }
        if let Some(h) = self.worker.take() {
            let _ = h.join();
        }
    }
}

fn process_interleaved_capture(
    interleaved: &[f32],
    channels: usize,
    scratch: &mut [[f32; 2]],
    dsp: &mut DspChain,
    analyzer: &mut AudioAnalyzer,
    ring_out: Option<&SpscStereoRingBuffer>,
) {
    let ch = channels.max(1);
    let total_frames = interleaved.len() / ch;
    let mut off = 0;
    while off < total_frames {
        let n = (total_frames - off).min(scratch.len());
        for i in 0..n {
            let base = (off + i) * ch;
            let l = fin0(interleaved[base]);
            let r = if ch >= 2 {
                fin0(interleaved[base + 1])
            } else {
                l
            };
            scratch[i] = [l, r];
        }
        dsp.process_stereo_in_place(&mut scratch[..n]);
        analyzer.set_dsp_bypass_flag(dsp.is_bypassed());
        analyzer.process_stereo_frames(&scratch[..n]);
        if let Some(ring) = ring_out {
            ring.push_frames(&scratch[..n]);
        }
        off += n;
    }
}

fn describe_device(dev: &cpal::Device, direction: EndpointDirection, is_default: bool) -> AudioEndpointInfo {
    let id = dev.id().map(|d| d.to_string()).unwrap_or_default();
    let name = dev
        .description()
        .map(|d| d.name().to_string())
        .unwrap_or_else(|_| id.clone());
    AudioEndpointInfo {
        id,
        name,
        direction,
        is_default,
    }
}

fn build_typed_input_stream<F>(
    dev: &cpal::Device,
    cfg: StreamConfig,
    fmt: SampleFormat,
    _channels: usize,
    mut cb: F,
) -> Result<Stream, AudioIoError>
where
    F: FnMut(&[f32]) + Send + 'static,
{
    use crate::capture::SampleToF32;
    let err_fn = |err| {
        eprintln!("[sonora-audio] capture stream error: {err}");
    };
    macro_rules! stream_conv {
        ($ty:ty) => {{
            dev.build_input_stream(
                cfg,
                move |data: &[$ty], _| {
                    let mut buf = [0.0_f32; 512];
                    let mut off = 0usize;
                    while off < data.len() {
                        let n = (data.len() - off).min(buf.len());
                        for i in 0..n {
                            buf[i] = data[off + i].to_f32_norm();
                        }
                        cb(&buf[..n]);
                        off += n;
                    }
                },
                err_fn,
                None,
            )
            .map_err(|e| AudioIoError::Cpal(e.to_string()))
        }};
    }
    match fmt {
        SampleFormat::F32 => dev
            .build_input_stream(cfg, move |data: &[f32], _| cb(data), err_fn, None)
            .map_err(|e| AudioIoError::Cpal(e.to_string())),
        SampleFormat::F64 => stream_conv!(f64),
        SampleFormat::I16 => stream_conv!(i16),
        SampleFormat::I32 => stream_conv!(i32),
        SampleFormat::U16 => stream_conv!(u16),
        SampleFormat::I8 => stream_conv!(i8),
        SampleFormat::U8 => stream_conv!(u8),
        other => Err(AudioIoError::NoSupportedConfig(format!(
            "unsupported input sample format {other:?}"
        ))),
    }
}

fn build_typed_output_stream<F>(
    dev: &cpal::Device,
    cfg: StreamConfig,
    fmt: SampleFormat,
    _channels: usize,
    mut cb: F,
) -> Result<Stream, AudioIoError>
where
    F: FnMut(&mut [f32]) + Send + 'static,
{
    let err_fn = |err| {
        eprintln!("[sonora-audio] speaker render stream error: {err}");
    };
    let mut conv = Vec::<f32>::with_capacity(4096);
    match fmt {
        SampleFormat::F32 => dev
            .build_output_stream(cfg, move |data: &mut [f32], _| cb(data), err_fn, None)
            .map_err(|e| AudioIoError::Cpal(e.to_string())),
        SampleFormat::I16 => dev
            .build_output_stream(
                cfg,
                move |data: &mut [i16], _| {
                    conv.resize(data.len(), 0.0);
                    cb(&mut conv);
                    for (dst, &src) in data.iter_mut().zip(conv.iter()) {
                        *dst = (fin0(src).clamp(-1.0, 1.0) * 32_767.0) as i16;
                    }
                },
                err_fn,
                None,
            )
            .map_err(|e| AudioIoError::Cpal(e.to_string())),
        SampleFormat::I32 => dev
            .build_output_stream(
                cfg,
                move |data: &mut [i32], _| {
                    conv.resize(data.len(), 0.0);
                    cb(&mut conv);
                    for (dst, &src) in data.iter_mut().zip(conv.iter()) {
                        *dst = (fin0(src).clamp(-1.0, 1.0) as f64 * 2_147_483_647.0) as i32;
                    }
                },
                err_fn,
                None,
            )
            .map_err(|e| AudioIoError::Cpal(e.to_string())),
        other => Err(AudioIoError::NoSupportedConfig(format!(
            "unsupported output sample format {other:?}"
        ))),
    }
}

#[cfg(target_os = "windows")]
pub mod wasapi {
    use super::*;
    use windows::Win32::Devices::Properties::DEVPKEY_Device_FriendlyName;
    use windows::Win32::Foundation::{PROPERTYKEY, RPC_E_CHANGED_MODE};
    use windows::Win32::Media::Audio::{
        eAll, eCapture, eConsole, eRender, IAudioClient, IAudioClient3, IMMDevice,
        IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED, STGM_READ,
    };

    struct ComGuard {
        should_uninit: bool,
    }

    impl ComGuard {
        fn init_mta() -> Result<Self, AudioIoError> {
            // SAFETY: Thread-local COM initialization handling already-initialized STA/MTA threads.
            let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            if hr.is_ok() {
                Ok(Self { should_uninit: true })
            } else if hr == RPC_E_CHANGED_MODE {
                Ok(Self {
                    should_uninit: false,
                })
            } else {
                Err(AudioIoError::Platform(format!(
                    "CoInitializeEx failed: 0x{:08X}",
                    hr.0 as u32
                )))
            }
        }
    }

    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.should_uninit {
                unsafe { CoUninitialize() };
            }
        }
    }

    /// Queries the minimum shared-mode engine scheduling period in frames via `IAudioClient3`,
    /// falling back to `IAudioClient::GetDevicePeriod` default period.
    pub fn query_wasapi_shared_min_period_frames(
        imm_device: &IMMDevice,
        sample_rate: u32,
    ) -> Option<u32> {
        let _com = ComGuard::init_mta().ok()?;
        unsafe {
            if let Ok(client3) = imm_device.Activate::<IAudioClient3>(CLSCTX_ALL, None) {
                let mix_fmt = client3.GetMixFormat().ok()?;
                let mut default_p = 0u32;
                let mut fundamental_p = 0u32;
                let mut min_p = 0u32;
                let mut max_p = 0u32;
                let res = client3.GetSharedModeEnginePeriod(
                    mix_fmt,
                    &mut default_p,
                    &mut fundamental_p,
                    &mut min_p,
                    &mut max_p,
                );
                CoTaskMemFree(Some(mix_fmt.cast()));
                if res.is_ok() && min_p > 0 {
                    return Some(min_p);
                }
            }
            if let Ok(client) = imm_device.Activate::<IAudioClient>(CLSCTX_ALL, None) {
                let mut default_hns = 0i64;
                let mut min_hns = 0i64;
                if client
                    .GetDevicePeriod(Some(&mut default_hns), Some(&mut min_hns))
                    .is_ok()
                    && default_hns > 0
                {
                    let frames = ((default_hns as f64) * 1.0e-7 * sample_rate as f64).round() as u32;
                    return Some(frames.max(64));
                }
            }
        }
        None
    }

    /// Enumerates active Windows Core Audio render & capture endpoints via `MMDeviceEnumerator`.
    pub fn enumerate_wasapi_endpoints() -> Result<Vec<AudioEndpointInfo>, AudioIoError> {
        let _com = ComGuard::init_mta()?;
        let mut out = Vec::new();
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| AudioIoError::Platform(format!("MMDeviceEnumerator: {e}")))?;

            let default_render_id = enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .ok()
                .and_then(|d| d.GetId().ok())
                .and_then(|p| p.to_string().ok())
                .unwrap_or_default();
            let default_capture_id = enumerator
                .GetDefaultAudioEndpoint(eCapture, eConsole)
                .ok()
                .and_then(|d| d.GetId().ok())
                .and_then(|p| p.to_string().ok())
                .unwrap_or_default();

            for flow in [eRender, eCapture] {
                let coll = enumerator
                    .EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE)
                    .map_err(|e| AudioIoError::Platform(format!("EnumAudioEndpoints: {e}")))?;
                let count = coll
                    .GetCount()
                    .map_err(|e| AudioIoError::Platform(format!("GetCount: {e}")))?;
                for i in 0..count {
                    let Ok(dev) = coll.Item(i) else { continue };
                    let Ok(id_pwstr) = dev.GetId() else { continue };
                    let id = id_pwstr.to_string().unwrap_or_default();
                    let name = dev
                        .OpenPropertyStore(STGM_READ)
                        .ok()
                        .and_then(|store| {
                            store
                                .GetValue(&DEVPKEY_Device_FriendlyName as *const _ as *const PROPERTYKEY)
                                .ok()
                        })
                        .map(|prop| prop.to_string())
                        .filter(|s| !s.is_empty())
                        .unwrap_or_else(|| id.clone());
                    if flow == eRender {
                        let is_def = !default_render_id.is_empty() && id == default_render_id;
                        out.push(AudioEndpointInfo {
                            id: id.clone(),
                            name: name.clone(),
                            direction: EndpointDirection::LoopbackRender,
                            is_default: is_def,
                        });
                        out.push(AudioEndpointInfo {
                            id,
                            name,
                            direction: EndpointDirection::PhysicalRender,
                            is_default: is_def,
                        });
                    } else {
                        let is_def = !default_capture_id.is_empty() && id == default_capture_id;
                        out.push(AudioEndpointInfo {
                            id,
                            name,
                            direction: EndpointDirection::Capture,
                            is_default: is_def,
                        });
                    }
                }
            }
            let _ = eAll;
        }
        Ok(out)
    }

    pub fn query_period_by_id(endpoint_id: &str, sample_rate: u32) -> Option<u32> {
        let _com = ComGuard::init_mta().ok()?;
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
            let clean = endpoint_id.strip_prefix("wasapi:").unwrap_or(endpoint_id);
            let wide: Vec<u16> = clean.encode_utf16().chain(std::iter::once(0)).collect();
            let dev = enumerator
                .GetDevice(windows::core::PCWSTR(wide.as_ptr()))
                .ok()?;
            query_wasapi_shared_min_period_frames(&dev, sample_rate)
        }
    }
}

#[cfg(target_os = "windows")]
fn resolve_capture_device(
    host: &cpal::Host,
    selector: Option<&str>,
) -> Result<(cpal::Device, AudioEndpointInfo, cpal::SupportedStreamConfig), AudioIoError> {
    if let Some(sel) = selector.map(str::trim).filter(|s| !s.is_empty()) {
        let needle = sel.to_ascii_lowercase();
        if let Ok(in_devs) = host.input_devices() {
            for dev in in_devs {
                let info = describe_device(&dev, EndpointDirection::Capture, false);
                if info.id.to_ascii_lowercase().contains(&needle)
                    || info.name.to_ascii_lowercase().contains(&needle)
                {
                    let cfg = dev
                        .default_input_config()
                        .map_err(|e| AudioIoError::NoSupportedConfig(e.to_string()))?;
                    return Ok((dev, info, cfg));
                }
            }
        }
        if let Ok(out_devs) = host.output_devices() {
            for dev in out_devs {
                let info = describe_device(&dev, EndpointDirection::LoopbackRender, false);
                if info.id.to_ascii_lowercase().contains(&needle)
                    || info.name.to_ascii_lowercase().contains(&needle)
                {
                    // CRITICAL cpal 0.18.2 WASAPI loopback rule:
                    // On eRender devices, query `default_output_config()`, NOT `default_input_config()`.
                    // `build_input_stream()` then sets AUDCLNT_STREAMFLAGS_LOOPBACK automatically.
                    let cfg = dev
                        .default_output_config()
                        .map_err(|e| AudioIoError::NoSupportedConfig(e.to_string()))?;
                    return Ok((dev, info, cfg));
                }
            }
        }
        return Err(AudioIoError::DeviceNotFound(sel.to_string()));
    }

    // Default: active default render endpoint WASAPI loopback.
    let dev = host
        .default_output_device()
        .ok_or_else(|| AudioIoError::DeviceNotFound("default WASAPI render endpoint".into()))?;
    let info = describe_device(&dev, EndpointDirection::LoopbackRender, true);
    let cfg = dev
        .default_output_config()
        .map_err(|e| AudioIoError::NoSupportedConfig(e.to_string()))?;
    Ok((dev, info, cfg))
}

#[cfg(not(target_os = "windows"))]
fn resolve_capture_device(
    host: &cpal::Host,
    selector: Option<&str>,
) -> Result<(cpal::Device, AudioEndpointInfo, cpal::SupportedStreamConfig), AudioIoError> {
    if let Some(sel) = selector.map(str::trim).filter(|s| !s.is_empty()) {
        let needle = sel.to_ascii_lowercase();
        let devs = host
            .input_devices()
            .map_err(|e| AudioIoError::Cpal(e.to_string()))?;
        for dev in devs {
            let info = describe_device(&dev, EndpointDirection::Capture, false);
            if info.id.to_ascii_lowercase().contains(&needle)
                || info.name.to_ascii_lowercase().contains(&needle)
            {
                let cfg = dev
                    .default_input_config()
                    .map_err(|e| AudioIoError::NoSupportedConfig(e.to_string()))?;
                return Ok((dev, info, cfg));
            }
        }
        return Err(AudioIoError::DeviceNotFound(sel.to_string()));
    }
    let dev = host
        .default_input_device()
        .ok_or_else(|| AudioIoError::DeviceNotFound("default cpal input device".into()))?;
    let info = describe_device(&dev, EndpointDirection::Capture, true);
    let cfg = dev
        .default_input_config()
        .map_err(|e| AudioIoError::NoSupportedConfig(e.to_string()))?;
    Ok((dev, info, cfg))
}

fn resolve_output_device(
    host: &cpal::Host,
    selector: &str,
) -> Result<(cpal::Device, AudioEndpointInfo, cpal::SupportedStreamConfig), AudioIoError> {
    let needle = selector.trim().to_ascii_lowercase();
    let devs = host
        .output_devices()
        .map_err(|e| AudioIoError::Cpal(e.to_string()))?;
    for dev in devs {
        let info = describe_device(&dev, EndpointDirection::PhysicalRender, false);
        if info.id.to_ascii_lowercase().contains(&needle)
            || info.name.to_ascii_lowercase().contains(&needle)
        {
            let cfg = dev
                .default_output_config()
                .map_err(|e| AudioIoError::NoSupportedConfig(e.to_string()))?;
            return Ok((dev, info, cfg));
        }
    }
    Err(AudioIoError::DeviceNotFound(selector.to_string()))
}

#[cfg(target_os = "windows")]
fn query_low_latency_period_frames(info: &AudioEndpointInfo, sample_rate: u32) -> Option<u32> {
    wasapi::query_period_by_id(&info.id, sample_rate)
}

#[cfg(not(target_os = "windows"))]
fn query_low_latency_period_frames(_info: &AudioEndpointInfo, _sample_rate: u32) -> Option<u32> {
    None
}
