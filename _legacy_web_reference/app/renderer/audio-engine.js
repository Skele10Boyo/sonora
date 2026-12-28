// Sonora ES — High-Efficiency Zero-Allocation Web Audio Engine
// Multi-source router, 5-Band Parametric EQ, Sony DBFB & DSEE HX DSP,
// Mid/Side Monitor Matrix, Spectrum Freeze, Studio Synth, and Zero-GC Telemetry.

import { EQ_BANDS, SOUNDFIELD_MODES } from './presets.js';
import { wasmDsp, WASM_SIMD_BYTES } from './wasm-dsp.js';
import { attachTransientWorklet } from './transient-worklet.js';
import { loadCustomIrFromArrayBuffer as parseCustomIrBuffer } from './ir-loader.js';
import { parseAutoEqText } from './autoeq-parser.js';
import { R128LoudnessMeter } from './r128-meter.js';
import { attachBeatKeyWorklet } from './beat-key-worklet.js';
import {
  attachHarmonicCqtWorklet,
  CQT_NOTE_COUNT,
  CQT_AZIMUTH_BANDS,
} from './harmonic-cqt-worklet.js';
import {
  ACOUSTIC_REVERB_WORKLET_NAME,
  createAcousticReverbWorkletBlobUrl,
} from './acoustic-reverb-worklet.js';
import {
  InlineDspEngine,
  ISO_GRAPHIC_FREQS,
  PARAMETRIC_DEFAULT_BANDS,
  DYNAMIC_EQ_DEFAULT_BANDS,
  parseRoomEqProfile,
  bindCalibrationToSink,
  getCalibrationForSink,
  unbindCalibrationFromSink,
  listSinkCalibrations,
  exportSinkCalibrations,
  importSinkCalibrations,
  SAFETY_CEILING_LINEAR,
  SOUNDFIELD_ACOUSTIC_PROFILES,
  normalizeSoundfieldMode,
  isVirtualCableCaptureDevice,
  validateOutputSinkForCapture,
  selectSafePhysicalOutputSink,
  CROSSFEED_MODES,
  normalizeCrossfeedMode,
  MASTERING_WORKLET_SOURCE,
  createMasteringWorkletBlobUrl,
} from './inline-dsp-engine.js';
import {
  ReferenceTrackPlayer,
  parseAudioFileMetadata,
  isSupportedAudioFile,
} from './reference-track-player.js';
import {
  CALIBRATION_SIGNALS,
  normalizeCalibrationSignal,
  createCalibrationLoopAudioBuffer,
} from './calibration-generator.js';

export { CROSSFEED_MODES, normalizeCrossfeedMode };

const ACOUSTIC_ROOM_MIX_DEFAULTS = Object.freeze({
  hall: 0.16,
  opera: 0.14,
  church: 0.20,
  jazz: 0.13,
  stadium: 0.15,
  studio: 0.11,
});

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Dedicated Real-Time AudioWorklet Processor (executes Rust WASM SIMD128 DSP on isolated audio thread)
// + ITU-R BS.1770-4 / EBU R128 loudness engine (K-weighting, Momentary, Short-Term, gated Integrated, LRA).
const SONORA_WORKLET_SRC = `
const LU_BINS = 1000;      // histogram: -70 .. +30 LUFS @ 0.1 LU resolution
const LU_MIN = -70;
function luToBin(lu) { const b = Math.floor((lu - LU_MIN) * 10); return b < 0 ? 0 : (b >= LU_BINS ? LU_BINS - 1 : b); }
function msToLu(ms) { return ms > 1e-12 ? -0.691 + 10 * Math.log10(ms) : -120; }

class SonoraDspWorklet extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.wasm = null;
    this.tl = null;
    this.tr = null;
    this.tel = null;
    this.frameCount = 0;
    this.emitStride = 256;   // ~187.5 Hz @ 48kHz default; drops to 128 (375 Hz) in 120–240 FPS mode
    this.pitchStride = 15;   // ~12.5 Hz pitch updates regardless of telemetry cadence
    this.needPitch = true;
    this.pitchCounter = 0;
    this.lastPitchHz = -1;
    this.msgBuf = new Float32Array(11);

    // ---- BS.1770-4 K-weighting (pre-filter high-shelf + RLB high-pass), exact for any sample rate ----
    const fs = sampleRate;
    {
      const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
      const K = Math.tan(Math.PI * f0 / fs), Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
      const a0 = 1 + K / Q + K * K;
      this.s1 = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
    }
    {
      const f0 = 38.13547087602444, Q = 0.5003270373238773;
      const K = Math.tan(Math.PI * f0 / fs), a0 = 1 + K / Q + K * K;
      this.s2 = [1, -2, 1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
    }
    this.kz = new Float64Array(8); // [L s1 z1,z2, L s2 z1,z2, R s1 z1,z2, R s2 z1,z2]
    this.blockLen = Math.round(fs / 10); // 100 ms gating step
    this.blockAcc = 0;
    this.blockN = 0;
    this.ring = new Float64Array(30); // last 3 s of 100 ms block energies
    this.ringIdx = 0;
    this.ringFill = 0;
    this.resetLoudness();

    const wasmBytes = options && options.processorOptions && options.processorOptions.wasmBytes;
    if (wasmBytes) {
      try {
        const mod = new WebAssembly.Module(wasmBytes);
        const inst = new WebAssembly.Instance(mod, {});
        const ex = inst.exports;
        const mem = ex.memory.buffer;
        this.wasm = ex;
        this.tl = new Float32Array(mem, ex.ptr_time_l(), 1024);
        this.tr = new Float32Array(mem, ex.ptr_time_r(), 1024);
        this.tel = new Float32Array(mem, ex.ptr_telemetry(), 12);
      } catch (err) {}
    }

    this.port.onmessage = (e) => {
      const d = e.data;
      if (!d) return;
      if (typeof d.needPitch === 'boolean') {
        this.needPitch = d.needPitch;
        if (d.needPitch) this.pitchCounter = this.pitchStride;
        else this.lastPitchHz = -1;
      }
      if (typeof d.highRate === 'boolean') {
        this.emitStride = d.highRate ? 128 : 256;
        this.pitchStride = d.highRate ? 30 : 15;
      }
      if (d.resetLoudness) this.resetLoudness();
    };
  }

  resetLoudness() {
    this.mom = -120; this.st = -120; this.integ = -120; this.lra = 0;
    this.iCnt = new Uint32Array(LU_BINS); this.iSum = new Float64Array(LU_BINS);
    this.sCnt = new Uint32Array(LU_BINS); this.sSum = new Float64Array(LU_BINS);
    this.absSumI = 0; this.absCntI = 0; this.absSumS = 0; this.absCntS = 0;
    this.ring.fill(0); this.ringFill = 0; this.ringIdx = 0;
    this.blockAcc = 0; this.blockN = 0; this.blocksSinceStat = 0;
  }

  kWeightEnergy(chL, chR, len) {
    const a = this.s1, b = this.s2, z = this.kz;
    let acc = 0;
    for (let c = 0; c < 2; c++) {
      const x = c === 0 ? chL : chR;
      const o = c * 4;
      let z1 = z[o], z2 = z[o + 1], y1 = z[o + 2], y2 = z[o + 3];
      for (let i = 0; i < len; i++) {
        // Transposed Direct Form II, two cascaded biquads
        const v = x[i];
        const s = a[0] * v + z1;
        z1 = a[1] * v - a[3] * s + z2;
        z2 = a[2] * v - a[4] * s;
        const k = s + y1;            // b0 = 1
        y1 = -2 * s - b[3] * k + y2; // b1 = -2
        y2 = s - b[4] * k;           // b2 = 1
        acc += k * k;
      }
      z[o] = z1; z[o + 1] = z2; z[o + 2] = y1; z[o + 3] = y2;
    }
    // Flush denormals on silence
    for (let i = 0; i < 8; i++) if (Math.abs(z[i]) < 1e-25) z[i] = 0;
    return acc;
  }

  pushBlock(ms) {
    this.ring[this.ringIdx] = ms;
    this.ringIdx = (this.ringIdx + 1) % 30;
    if (this.ringFill < 30) this.ringFill++;
    // Momentary (400 ms) & Short-Term (3 s) mean-square
    let m = 0, s = 0;
    for (let k = 0; k < this.ringFill; k++) {
      const v = this.ring[(this.ringIdx - 1 - k + 30) % 30];
      if (k < 4) m += v;
      s += v;
    }
    const mMs = m / Math.min(4, this.ringFill);
    const sMs = s / this.ringFill;
    this.mom = msToLu(mMs);
    this.st = msToLu(sMs);
    // Integrated: 400 ms blocks with 75 % overlap, absolute gate -70 LUFS
    if (this.ringFill >= 4 && this.mom > LU_MIN) {
      const bi = luToBin(this.mom);
      this.iCnt[bi]++; this.iSum[bi] += mMs;
      this.absSumI += mMs; this.absCntI++;
    }
    // LRA: short-term values (3 s window) sampled at 10 Hz, absolute gate -70
    if (this.ringFill >= 30 && this.st > LU_MIN) {
      const bs = luToBin(this.st);
      this.sCnt[bs]++; this.sSum[bs] += sMs;
      this.absSumS += sMs; this.absCntS++;
    }
    if (++this.blocksSinceStat >= 5) { this.blocksSinceStat = 0; this.computeGated(); }
  }

  computeGated() {
    // Integrated loudness: relative gate = (abs-gated loudness) - 10 LU
    if (this.absCntI > 0) {
      const rel = msToLu(this.absSumI / this.absCntI) - 10;
      const start = luToBin(rel);
      let sum = 0, cnt = 0;
      for (let b = start; b < LU_BINS; b++) { sum += this.iSum[b]; cnt += this.iCnt[b]; }
      this.integ = cnt > 0 ? msToLu(sum / cnt) : -120;
    }
    // Loudness Range (EBU Tech 3342): relative gate -20 LU, 10th..95th percentile spread
    if (this.absCntS > 0) {
      const rel = msToLu(this.absSumS / this.absCntS) - 20;
      const start = luToBin(rel);
      let total = 0;
      for (let b = start; b < LU_BINS; b++) total += this.sCnt[b];
      if (total > 1) {
        const lo = total * 0.10, hi = total * 0.95;
        let run = 0, pLo = -1, pHi = -1;
        for (let b = start; b < LU_BINS; b++) {
          run += this.sCnt[b];
          if (pLo < 0 && run > lo) pLo = b;
          if (pHi < 0 && run > hi) { pHi = b; break; }
        }
        this.lra = pLo >= 0 && pHi >= 0 ? (pHi - pLo) / 10 : 0;
      }
    }
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input.length) return true;

    const chL = input[0];
    const chR = input.length > 1 ? input[1] : chL;
    const len = chL.length; // 128 frames per render quantum

    // ---- BS.1770 loudness (independent of WASM availability) ----
    this.blockAcc += this.kWeightEnergy(chL, chR, len);
    this.blockN += len;
    if (this.blockN >= this.blockLen) {
      this.pushBlock(this.blockAcc / this.blockN);
      this.blockAcc = 0;
      this.blockN = 0;
    }

    if (!this.wasm) return true;

    // Chronologically ordered sliding 1024-sample window in WASM linear memory
    // (no ring seam, so 4x Hermite true-peak & NSDF pitch never straddle a discontinuity)
    this.tl.copyWithin(0, len);
    this.tr.copyWithin(0, len);
    this.tl.set(chL, 1024 - len);
    this.tr.set(chR, 1024 - len);

    this.frameCount += len;
    // Emit high-rate telemetry (187.5 Hz default / 375 Hz quantum-locked in 120–240 FPS mode)
    if (this.frameCount >= this.emitStride) {
      this.frameCount = 0;
      this.wasm.analyze_frame(1024, 0);
      const tp4x = this.wasm.compute_true_peak_4x(1024);

      this.pitchCounter++;
      if (this.needPitch && this.pitchCounter >= this.pitchStride) {
        this.pitchCounter = 0;
        const rmsEst = Math.sqrt((this.tel[0] + this.tel[1]) / 2048);
        this.lastPitchHz = rmsEst > 0.008 ? this.wasm.detect_pitch_simd(1024, sampleRate) : -1;
      }

      const m = this.msgBuf;
      m[0] = this.tel[0]; // sumL
      m[1] = this.tel[1]; // sumR
      m[2] = this.tel[2]; // peakL
      m[3] = this.tel[3]; // peakR
      m[4] = this.tel[4]; // dot
      m[5] = tp4x;        // 4x oversampled inter-sample true peak
      m[6] = this.lastPitchHz;
      m[7] = this.mom;    // LUFS-M (400 ms)
      m[8] = this.st;     // LUFS-S (3 s)
      m[9] = this.integ;  // LUFS-I (dual-gated, programme)
      m[10] = this.lra;   // LRA (LU)
      this.port.postMessage(m);
    }
    return true;
  }
}
registerProcessor('sonora-dsp-worklet', SonoraDspWorklet);
`;

export function freqToNote(freq, out = null) {
  const target = out || { name: '—', octave: '', cents: 0, midi: -1, label: '—', freq: 0 };
  if (!freq || !isFinite(freq) || freq < 20 || freq > 20000) {
    target.name = '—';
    target.octave = '';
    target.cents = 0;
    target.midi = -1;
    target.label = '—';
    target.freq = 0;
    return target;
  }
  const prevMidi = target.midi;
  const midiFloat = 69 + 12 * Math.log2(freq / 440);
  const midi = Math.round(midiFloat);
  const cents = Math.round((midiFloat - midi) * 100);
  const name = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  target.name = name;
  target.octave = octave;
  target.cents = cents;
  target.midi = midi;
  if (prevMidi !== midi || !target.label || target.label === '—') {
    target.label = `${name}${octave}`;
  }
  target.freq = freq;
  return target;
}

export class SonoraAudioEngine {
  constructor(analyzer) {
    this.analyzer = analyzer;
    this.ctx = analyzer.audioCtx;
    this.inlineDsp = new InlineDspEngine({ audioCtx: this.ctx, sampleRate: this.ctx.sampleRate || 48000 });
    this.dspBridgeActive = false;
    this.activeCaptureLabel = '';
    this.outputSinkLabel = '';
    this.safeMonitorBlockedReason = '';
    this.analyserTapPos = 'post';

    // Master input & 5-band full-parametric EQ (tunable Gain, Frequency & Q)
    this.inputGain = this.ctx.createGain();
    this.eqBypass = false;
    this.eqGains = [0, 0, 0, 0, 0];
    this.eqFreqs = EQ_BANDS.map((b) => b.freq);
    this.eqQs = EQ_BANDS.map((b) => b.q);

    this.eqNodes = EQ_BANDS.map((b) => {
      const f = this.ctx.createBiquadFilter();
      f.type = b.type;
      f.frequency.value = b.freq;
      f.Q.value = b.q;
      f.gain.value = 0;
      return f;
    });

    // Sony DBFB (Dynamic Bass Feedback — 56 / 70 / 120 Hz clean linear low-shelf)
    this.dbfbEnabled = false;
    this.dbfbFreq = 56;
    this.dbfbFilter = this.ctx.createBiquadFilter();
    this.dbfbFilter.type = 'lowshelf';
    this.dbfbFilter.frequency.value = 56;
    this.dbfbFilter.Q.value = 0.76;
    this.dbfbFilter.gain.value = 0;

    // Sony DSEE HX (Harmonic High-Frequency Air & Presence Restorer)
    this.dseeEnabled = false;
    this.dseeFilter = this.ctx.createBiquadFilter();
    this.dseeFilter.type = 'highshelf';
    this.dseeFilter.frequency.value = 10500;
    this.dseeFilter.gain.value = 0;

    // TC-K950ES Analog Tape Harmonic Exciter / Soft-Clipper (0% = bypassed linear path)
    this.tapeDrive = 0; // 0..1
    this.tapeShaper = this.ctx.createWaveShaper();
    this.tapeShaper.oversample = '2x';
    this.tapeDry = this.ctx.createGain();
    this.tapeWet = this.ctx.createGain();
    this.tapeOut = this.ctx.createGain();
    this.tapeDry.gain.value = 1.0;
    this.tapeWet.gain.value = 0.0;
    this.tapeConnected = false;

    // Stereo Tempo-Synced Ping-Pong Dub Delay (zero cost when mix == 0)
    this.delayMix = 0;      // 0..0.75
    this.delayTimeSec = 0.34;
    this.delayFeedback = 0.36;
    this.delayNodeL = this.ctx.createDelay(2.0);
    this.delayNodeR = this.ctx.createDelay(2.0);
    this.delayNodeL.delayTime.value = 0.34;
    this.delayNodeR.delayTime.value = 0.51;
    this.delayFbL = this.ctx.createGain();
    this.delayFbR = this.ctx.createGain();
    this.delayFbL.gain.value = 0.36;
    this.delayFbR.gain.value = 0.36;
    this.delayFilter = this.ctx.createBiquadFilter();
    this.delayFilter.type = 'lowpass';
    this.delayFilter.frequency.value = 4200;
    this.delayMerger = this.ctx.createChannelMerger(2);
    this.delayWet = this.ctx.createGain();
    this.delayWet.gain.value = 0;
    this.delayConnected = false;

    this.delayFilter.connect(this.delayNodeL);
    this.delayNodeL.connect(this.delayFbL);
    this.delayFbL.connect(this.delayNodeR);
    this.delayNodeR.connect(this.delayFbR);
    this.delayFbR.connect(this.delayNodeL);
    this.delayNodeL.connect(this.delayMerger, 0, 0);
    this.delayNodeR.connect(this.delayMerger, 0, 1);
    this.delayMerger.connect(this.delayWet);

    // Cold-boot SOURCE DIRECT / BYPASS; acoustic room presets run via 'sonora-acoustic-reverb' AudioWorklet.
    // Dual-ConvolverNode slots (_sfSlotA / _sfSlotB, normalize = false) are reserved strictly for custom .wav IRs.
    this.soundfieldMode = 'bypass';
    this.soundfieldMix = 0.16;
    this.restoreDspOnLaunch = false;
    this.roomSize = 0.5;
    this.decayScale = 1.0;
    this.preDelayMs = null; // null = preset default
    this.earlyLateBalance = 0.52;
    this.hfDamping = 0.48;
    this.graphicEq10 = new Array(10).fill(0);
    this.parametricEq4 = PARAMETRIC_DEFAULT_BANDS.map((b) => ({ ...b }));
    this.dbfbAmount = 1.0;
    this.masteringWorkletNode = null;
    this.masteringWorkletActive = false;
    this._masteringWorkletGrDb = 0;
    this.acousticReverbNode = null;
    this.acousticReverbActive = false;
    this._acousticReverbConnected = false;

    this._irCache = new Map();
    this.sfPreDelay = this.ctx.createDelay(0.20);
    this.sfPreDelay.delayTime.value = 0.026;
    this.sfInSplit = typeof this.ctx.createChannelSplitter === 'function' ? this.ctx.createChannelSplitter(2) : null;

    const makeTrueStereoSlot = () => {
      const cLL = this.ctx.createConvolver();
      const cLR = this.ctx.createConvolver();
      const cRL = this.ctx.createConvolver();
      const cRR = this.ctx.createConvolver();
      cLL.normalize = false; cLR.normalize = false; cRL.normalize = false; cRR.normalize = false;
      const merge = typeof this.ctx.createChannelMerger === 'function' ? this.ctx.createChannelMerger(2) : null;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      if (merge) {
        cLL.connect(merge, 0, 0);
        cRL.connect(merge, 0, 0);
        cLR.connect(merge, 0, 1);
        cRR.connect(merge, 0, 1);
        merge.connect(gain);
      } else {
        cLL.connect(gain);
      }
      if (this.sfInSplit) {
        this.sfInSplit.connect(cLL, 0);
        this.sfInSplit.connect(cLR, 0);
        this.sfInSplit.connect(cRL, 1);
        this.sfInSplit.connect(cRR, 1);
      }
      return { cLL, cLR, cRL, cRR, merge, gain };
    };

    this._sfSlotA = makeTrueStereoSlot();
    this._sfSlotB = makeTrueStereoSlot();
    this.sfConvA = this._sfSlotA.cLL; // back-compat aliases
    this.sfConvB = this._sfSlotB.cLL;
    this.sfGainA = this._sfSlotA.gain;
    this.sfGainB = this._sfSlotB.gain;
    this._sfActiveSlot = 0;
    this.convolver = this.sfConvA;

    this.sfToneHP = this.ctx.createBiquadFilter();
    this.sfToneHP.type = 'highpass';
    this.sfToneHP.frequency.value = 95;
    this.sfToneHP.Q.value = 0.65;
    this.sfToneLP = this.ctx.createBiquadFilter();
    this.sfToneLP.type = 'lowpass';
    this.sfToneLP.frequency.value = 6800;
    this.sfToneLP.Q.value = 0.65;

    // Unmodulated direct wet path for user-loaded custom .wav IRs (zero chorus coloration)
    this.sfDirectWet = this.ctx.createGain();
    this.sfDirectWet.gain.value = 1.0;
    this.sfModWet = this.ctx.createGain();
    this.sfModWet.gain.value = 0.0;
    this._sfModStarted = false;
    this._sfModLfos = [];
    if (typeof this.ctx.createChannelSplitter === 'function' && typeof this.ctx.createChannelMerger === 'function') {
      this.sfModSplit = this.ctx.createChannelSplitter(2);
      this.sfModDelayL = this.ctx.createDelay(0.02);
      this.sfModDelayR = this.ctx.createDelay(0.02);
      this.sfModDelayL.delayTime.value = 0.0014;
      this.sfModDelayR.delayTime.value = 0.0014;
      this.sfModMerge = this.ctx.createChannelMerger(2);
      this.sfModSplit.connect(this.sfModDelayL, 0);
      this.sfModSplit.connect(this.sfModDelayR, 1);
      this.sfModDelayL.connect(this.sfModMerge, 0, 0);
      this.sfModDelayR.connect(this.sfModMerge, 0, 1);
      this.sfModMerge.connect(this.sfModWet);
    } else {
      this.sfModSplit = null;
      this.sfModDelayL = null;
      this.sfModDelayR = null;
      this.sfModMerge = null;
    }

    this.sfDryGain = this.ctx.createGain();
    this.sfWetGain = this.ctx.createGain();
    this.sfSum = this.ctx.createGain();
    this.sfDryGain.gain.value = 1.0;
    this.sfWetGain.gain.value = 0.0;
    this.sfConnected = false;

    if (this.sfInSplit) {
      this.sfPreDelay.connect(this.sfInSplit);
    } else {
      this.sfPreDelay.connect(this.sfConvA);
      this.sfPreDelay.connect(this.sfConvB);
    }
    this.sfGainA.connect(this.sfToneHP);
    this.sfGainB.connect(this.sfToneHP);
    this.sfToneHP.connect(this.sfToneLP);
    this.sfToneLP.connect(this.sfDirectWet);
    this.sfDirectWet.connect(this.sfWetGain);
    if (this.sfModSplit) {
      this.sfToneLP.connect(this.sfModSplit);
      this.sfModWet.connect(this.sfWetGain);
    }

    // Mastering brickwall peak limiter (-36..0 dB ceiling + optional loudness makeup)
    this.limiterCeiling = -0.2;
    this.limiterAutoMakeup = false;
    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -0.2;
    this.limiter.knee.value = 1.5;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.0015;
    this.limiter.release.value = 0.09;
    this.limiterMakeup = this.ctx.createGain();
    this.limiterMakeup.gain.value = 1.0;

    // -0.3 dBFS soft-knee brickwall safety limiter WaveShaper (2x oversampled, odd 4097 curve)
    this.limiterShaper = this.ctx.createWaveShaper();
    this.limiterShaper.oversample = '2x';
    this.limiterShaper.curve = this.inlineDsp.makeSoftKneeLimiterCurve(4097);

    // Pro-Q / Pulsar 8200 / Soothe 2 / SurferEQ innovations (zero-bloat native Biquad/Gain)
    this.eqAutoGain = false;
    this.eqAdaptiveQ = false;
    this.eqSoloBand = -1;
    this.surfPitch = false;
    this.eqAutoGainNode = this.ctx.createGain();
    this.eqAutoGainNode.gain.value = 1.0;

    // Band Audition Solo (hold Alt/Right-click a band in Pro-Q to hear isolated swept frequency)
    this.soloFilter = this.ctx.createBiquadFilter();
    this.soloFilter.type = 'bandpass';
    this.soloFilter.frequency.value = 1000;
    this.soloFilter.Q.value = 2.4;
    this.soloDryGain = this.ctx.createGain();
    this.soloWetGain = this.ctx.createGain();
    this.soloDryGain.gain.value = 1.0;
    this.soloWetGain.gain.value = 0.0;

    // 3-Band Dynamic Resonance Suppressor ("Soothe" De-Harshing)
    this.sootheDepth = 0; // 0..1
    this.sootheFreqs = new Float32Array([2350, 4650, 7900]);
    this.sootheReduction = new Float32Array(3);
    this.sootheNodes = Array.from(this.sootheFreqs, (hz) => {
      const f = this.ctx.createBiquadFilter();
      f.type = 'peaking';
      f.frequency.value = hz;
      f.Q.value = 3.1;
      f.gain.value = 0;
      return f;
    });

    // Stereo / Mono / Mid / Side Monitoring + Continuous M/S Stereo Width Expander (0%..200%)
    this.monitorMode = 'stereo'; // 'stereo' | 'mono' | 'mid' | 'side'
    this.stereoWidth = 1.0;      // 0.0 = Mono, 1.0 = Natural Stereo, 2.0 = Ultra-Wide Side Boost
    this.masterBypass = false;   // Instant click-free A/B Dry vs Processed Mastering Compare
    this.dryBypassGain = this.ctx.createGain();
    this.wetMasterGain = this.ctx.createGain();
    this.dryBypassGain.gain.value = 0.0;
    this.wetMasterGain.gain.value = 1.0;

    this.matrixSplit = this.ctx.createChannelSplitter(2);
    this.matrixMerge = this.ctx.createChannelMerger(2);
    this.gLL = this.ctx.createGain();
    this.gRL = this.ctx.createGain();
    this.gLR = this.ctx.createGain();
    this.gRR = this.ctx.createGain();

    this.matrixSplit.connect(this.gLL, 0);
    this.matrixSplit.connect(this.gRL, 1);
    this.matrixSplit.connect(this.gLR, 0);
    this.matrixSplit.connect(this.gRR, 1);
    this.gLL.connect(this.matrixMerge, 0, 0);
    this.gRL.connect(this.matrixMerge, 0, 0);
    this.gLR.connect(this.matrixMerge, 0, 1);
    this.gRR.connect(this.matrixMerge, 0, 1);
    this._applyMonitorGains();

    // Binaural Headphone Crossfeed sub-graph (inserted between matrixMerge and limiter)
    // Unity passthrough when 'off' or when MasteringDspWorklet owns DSP.
    this.crossfeedMode = 'off';
    this.xfInput = this.ctx.createGain();
    this.xfDryBypass = this.ctx.createGain();
    this.xfWetOut = this.ctx.createGain();
    this.xfOutput = this.ctx.createGain();
    this.xfDryBypass.gain.value = 1.0;
    this.xfWetOut.gain.value = 0.0;
    this.xfSplit = null;
    this.xfMerge = null;
    this.xfDelayL = null;
    this.xfDelayR = null;
    this.xfLpDirL = null;
    this.xfLpDirR = null;
    this.xfLpDelL = null;
    this.xfLpDelR = null;
    this.xfNegGainL = null;
    this.xfNegGainR = null;
    this.xfCrossGainL = null;
    this.xfCrossGainR = null;
    this.xfInput.connect(this.xfDryBypass);
    this.xfDryBypass.connect(this.xfOutput);
    if (
      typeof this.ctx.createChannelSplitter === 'function'
      && typeof this.ctx.createChannelMerger === 'function'
      && typeof this.ctx.createDelay === 'function'
    ) {
      this.xfSplit = this.ctx.createChannelSplitter(2);
      this.xfMerge = this.ctx.createChannelMerger(2);
      this.xfDelayL = this.ctx.createDelay(0.01);
      this.xfDelayR = this.ctx.createDelay(0.01);
      this.xfDelayL.delayTime.value = 0.000300;
      this.xfDelayR.delayTime.value = 0.000300;
      this.xfLpDirL = this.ctx.createBiquadFilter();
      this.xfLpDirR = this.ctx.createBiquadFilter();
      this.xfLpDelL = this.ctx.createBiquadFilter();
      this.xfLpDelR = this.ctx.createBiquadFilter();
      for (const flt of [this.xfLpDirL, this.xfLpDirR, this.xfLpDelL, this.xfLpDelR]) {
        flt.type = 'lowpass';
        flt.frequency.value = 700;
        flt.Q.value = 0.5;
      }
      this.xfNegGainL = this.ctx.createGain();
      this.xfNegGainR = this.ctx.createGain();
      this.xfCrossGainL = this.ctx.createGain();
      this.xfCrossGainR = this.ctx.createGain();
      this.xfNegGainL.gain.value = 0;
      this.xfNegGainR.gain.value = 0;
      this.xfCrossGainL.gain.value = 0;
      this.xfCrossGainR.gain.value = 0;

      this.xfInput.connect(this.xfSplit);
      // Direct unity path
      this.xfSplit.connect(this.xfMerge, 0, 0);
      this.xfSplit.connect(this.xfMerge, 1, 1);
      // Differential head-shadow LP subtraction on own channel
      this.xfSplit.connect(this.xfLpDirL, 0);
      this.xfLpDirL.connect(this.xfNegGainL);
      this.xfNegGainL.connect(this.xfMerge, 0, 0);
      this.xfSplit.connect(this.xfLpDirR, 1);
      this.xfLpDirR.connect(this.xfNegGainR);
      this.xfNegGainR.connect(this.xfMerge, 0, 1);
      // Interaural delayed + head-shadow LP cross-feed into opposite ear
      this.xfSplit.connect(this.xfDelayL, 0);
      this.xfDelayL.connect(this.xfLpDelL);
      this.xfLpDelL.connect(this.xfCrossGainL);
      this.xfCrossGainL.connect(this.xfMerge, 0, 1);
      this.xfSplit.connect(this.xfDelayR, 1);
      this.xfDelayR.connect(this.xfLpDelR);
      this.xfLpDelR.connect(this.xfCrossGainR);
      this.xfCrossGainR.connect(this.xfMerge, 0, 0);

      this.xfMerge.connect(this.xfWetOut);
      this.xfWetOut.connect(this.xfOutput);
    }

    this.tapBus = this.ctx.createGain();
    this.tapPostGain = this.ctx.createGain();
    this.tapPreGain = this.ctx.createGain();
    this.tapPostGain.gain.value = 1.0;
    this.tapPreGain.gain.value = 0.0;
    this.analyserTapNode = this.ctx.createGain();

    this._userVolume = 0.85;
    this.speakerGain = this.ctx.createGain();
    this.speakerGain.gain.value = 0.85;
    this.speakerConnected = false;
    this.inputMonitor = false;
    this.visualOnlyMonitorMuted = false;
    this.calibrationMuted = false;
    this._tabSuppressed = false;
    this.liveProcessTab = true;
    this.outputSinkId = '';

    // Permanent 0-gain pull sink connected to ctx.destination:
    // Guarantees Chromium/Electron WebAudio continuously pulls MediaStreamAudioSourceNode,
    // AnalyserNodes, and AudioWorkletNode during muted System/Mic capture without speaker feedback.
    this.silentPull = this.ctx.createGain();
    this.silentPull.gain.value = 0;

    // Recording destination (60fps WebM clip capture)
    this.recordDest = this.ctx.createMediaStreamDestination();

    // Dedicated stereo, multi-resolution post/pre-DSP (4096-pt bass + 1024-pt 21ms transient), & Pre-EQ analysers
    this.splitter = this.ctx.createChannelSplitter(2);
    this.analyserL = this.ctx.createAnalyser();
    this.analyserR = this.ctx.createAnalyser();
    this.analyserMain = this.ctx.createAnalyser();
    this.analyserFast = this.ctx.createAnalyser();
    this.analyserPre = this.ctx.createAnalyser();
    this.analyserPost = this.ctx.createAnalyser();
    this.analyserMid = this.ctx.createAnalyser();
    this.analyserSide = this.ctx.createAnalyser();
    this.analyserL.fftSize = 1024;
    this.analyserR.fftSize = 1024;
    this.analyserMain.fftSize = 4096;
    this.analyserFast.fftSize = 1024;
    this.analyserPre.fftSize = 2048;
    this.analyserPost.fftSize = 2048;
    this.analyserMid.fftSize = 1024;
    this.analyserSide.fftSize = 1024;
    this.analyserL.smoothingTimeConstant = 0;
    this.analyserR.smoothingTimeConstant = 0;
    this.analyserMain.smoothingTimeConstant = 0;
    this.analyserFast.smoothingTimeConstant = 0;
    this.analyserPre.smoothingTimeConstant = 0;
    this.analyserPost.smoothingTimeConstant = 0;
    this.analyserMid.smoothingTimeConstant = 0;
    this.analyserSide.smoothingTimeConstant = 0;

    // Dedicated silence-gate gain node feeding audioMotion-analyzer so dither/compressor release never flickers bars
    this.amGateGain = this.ctx.createGain();
    this.amGateGain.gain.value = 0;
    this._signalGateOpen = false;
    this._silenceMs = 9999;

    // On-demand phase-accurate Mid (0.5*(L+R)) & Side (0.5*(L-R)) spectral bus
    this.msSplit = this.ctx.createChannelSplitter(2);
    this.msInvR = this.ctx.createGain();
    this.msInvR.gain.value = -1.0;
    this.msMidSum = this.ctx.createGain();
    this.msMidSum.gain.value = 0.5;
    this.msSideSum = this.ctx.createGain();
    this.msSideSum.gain.value = 0.5;

    // Wire DSP chain:
    //   Wet: inputGain -> EQ -> AutoGain -> Soothe(3) -> DBFB -> DSEE -> Tape -> Soundfield(dual) + Delay -> Matrix -> Crossfeed -> Limiter -> Makeup -> SafetyWaveShaper(-0.3dBFS) -> wetMasterGain -> soloDryGain -> tapBus
    //   Dry: inputGain -> dryBypassGain -> tapBus (click-free A/B Dry unity bypass)
    this.inputGain.connect(this.analyserPre);
    let prev = this.inputGain;
    for (const node of this.eqNodes) {
      prev.connect(node);
      prev = node;
    }
    prev.connect(this.eqAutoGainNode);
    prev = this.eqAutoGainNode;
    for (const sNode of this.sootheNodes) {
      prev.connect(sNode);
      prev = sNode;
    }
    prev.connect(this.dbfbFilter);
    this.dbfbFilter.connect(this.dseeFilter);
    this.dseeFilter.connect(this.tapeDry);
    this.tapeDry.connect(this.tapeOut);
    this.tapeWet.connect(this.tapeOut);
    this.tapeOut.connect(this.sfDryGain);
    this.sfDryGain.connect(this.sfSum);
    this.sfWetGain.connect(this.sfSum);
    this.delayWet.connect(this.sfSum);
    this.sfSum.connect(this.matrixSplit);
    this.matrixMerge.connect(this.xfInput);
    this.xfOutput.connect(this.limiter);
    this.limiter.connect(this.limiterMakeup);
    this.limiterMakeup.connect(this.limiterShaper);
    this.limiterShaper.connect(this.soloDryGain);
    this.soloDryGain.connect(this.wetMasterGain);
    this.wetMasterGain.connect(this.tapBus);
    this.inputGain.connect(this.dryBypassGain);
    this.dryBypassGain.connect(this.tapBus);
    this.inputGain.connect(this.soloFilter);
    this.soloFilter.connect(this.soloWetGain);
    this.soloWetGain.connect(this.tapBus);

    // Expose live node handles on inlineDsp without duplicating nodes
    this.inlineDsp.input = this.inputGain;
    this.inlineDsp.preBypassTap = this.dryBypassGain;
    this.inlineDsp.limiterShaper = this.limiterShaper;
    this.inlineDsp.output = this.tapBus;
    this.inlineDsp?.attachPostLimiterTapSource?.(this.tapBus);

    // Selectable Pre/Post analyser tap bus (speakers & recorder always tap post-DSP tapBus)
    this.tapBus.connect(this.tapPostGain);
    this.inputGain.connect(this.tapPreGain);
    this.tapPostGain.connect(this.analyserTapNode);
    this.tapPreGain.connect(this.analyserTapNode);

    // Connect analyserTapNode to silence-gated audioMotion + custom analysers + M/S branch + silent pull sink
    this.analyserTapNode.connect(this.amGateGain);
    this.analyzer.connectInput(this.amGateGain);
    this.analyserTapNode.connect(this.analyserMain);
    this.analyserTapNode.connect(this.analyserFast);
    this.analyserTapNode.connect(this.splitter);
    this.splitter.connect(this.analyserL, 0);
    this.splitter.connect(this.analyserR, 1);
    this.analyserTapNode.connect(this.msSplit);
    this.msSplit.connect(this.msMidSum, 0);
    this.msSplit.connect(this.msMidSum, 1);
    this.msMidSum.connect(this.analyserMid);
    this.analyserMid.connect(this.silentPull);
    this.msSplit.connect(this.msSideSum, 0);
    this.msSplit.connect(this.msInvR, 1);
    this.msInvR.connect(this.msSideSum);
    this.msSideSum.connect(this.analyserSide);
    this.analyserSide.connect(this.silentPull);
    this.analyserTapNode.connect(this.silentPull);
    this.tapBus.connect(this.analyserPost);
    this.analyserPost.connect(this.silentPull);
    this.tapBus.connect(this.silentPull);
    this.silentPull.connect(this.ctx.destination);
    this.recordTapOn = false;

    // Dedicated Multi-Threaded AudioWorklet DSP Node (runs Rust WASM SIMD128 + BS.1770-4 loudness off main thread)
    this.workletActive = false;
    this.workletNode = null;
    this._workletFresh = false;
    this._workletState = new Float32Array(11);
    this._lastNeedPitchSent = true;
    this._highRateWorklet = true;
    this._initAudioWorklet();

    // Pre-allocated typed arrays backed directly by Rust WASM linear memory (zero copy, zero GC)
    this.wasm = wasmDsp;
    this.timeL = wasmDsp.active
      ? wasmDsp.viewTimeL(this.analyserL.fftSize)
      : new Float32Array(this.analyserL.fftSize);
    this.timeR = wasmDsp.active
      ? wasmDsp.viewTimeR(this.analyserR.fftSize)
      : new Float32Array(this.analyserR.fftSize);
    this.freqL = new Uint8Array(this.analyserL.frequencyBinCount);
    this.freqR = new Uint8Array(this.analyserR.frequencyBinCount);
    this.freqMain = wasmDsp.active
      ? wasmDsp.viewFreqMain(this.analyserMain.frequencyBinCount)
      : new Uint8Array(this.analyserMain.frequencyBinCount);

    // 32-bit IEEE Float continuous multi-resolution & M/S spectral buffers (zero 8-bit stair-stepping, up to 240 FPS)
    const nBins = this.analyserMain.frequencyBinCount; // 2048
    const msBins = this.analyserMid.frequencyBinCount; // 512
    this.floatDbMain = new Float32Array(nBins);
    this.floatDbFast = new Float32Array(this.analyserFast.frequencyBinCount); // 512
    this.floatDbPre = new Float32Array(this.analyserPre.frequencyBinCount);   // 1024
    this.floatDbPost = new Float32Array(this.analyserPost.frequencyBinCount); // 1024
    this.timePre = new Float32Array(this.analyserPre.fftSize);                // 2048
    this.timePost = new Float32Array(this.analyserPost.fftSize);              // 2048
    this.floatDbPre.fill(-140);
    this.floatDbPost.fill(-140);
    this._transferSynth = null;
    this.floatDbMid = new Float32Array(msBins);
    this.floatDbSide = new Float32Array(msBins);
    this.specFloat = new Float32Array(nBins);
    this.specSmooth = new Float32Array(nBins);
    this.specPeaks = new Float32Array(nBins);
    this.specPeakVel = new Float32Array(nBins);
    this.specPreSmooth = new Float32Array(this.analyserPre.frequencyBinCount);
    this.specMid = new Float32Array(msBins);
    this.specSide = new Float32Array(msBins);
    this._tiltLut = new Float32Array(nBins);
    this._tiltPreLut = new Float32Array(this.analyserPre.frequencyBinCount);
    this._tiltMsLut = new Float32Array(msBins);

    // Frame-rate-independent ballistics & spectral slope settings
    this.ballisticsMode = 'precision'; // 'fast' | 'precision' | 'smooth' | 'analog'
    this.spectrumTilt = 3.0;           // dB/octave anchored at 1 kHz (3.0 = Pink-flat studio standard)
    this._rebuildTiltLut();

    // Optional frozen spectrum snapshot + Mastering Target Reference Curve
    this.frozenActive = false;
    this.frozenFreq = new Uint8Array(nBins);
    this.frozenFloat = new Float32Array(nBins);

    // Source state + A-B Seamless Track Loop
    this.kind = null;
    this.subLabel = '';
    this.captureTargetId = '';
    this.activeStream = null;
    this.activeNode = null;
    this._streamSinkEl = null;
    this._idleSince = 0;
    this._suspendPromise = null;
    this._buffersCleared = false;
    this.abPointA = null;
    this.abPointB = null;

    // Playlist queue
    this.queue = [];
    this.queueIndex = -1;
    this.audioEl = null;
    this.audioElNode = null;
    this.loopMode = 'all';
    this.playbackRate = 1.0;

    // Reference track lossless decoder/player + metadata state
    this.trackMeta = null;
    this.label = '';
    this._refModeActive = false;
    this._refStateScratch = {
      loaded: false,
      playing: false,
      loop: false,
      currentTime: 0,
      duration: 0,
      progress: 0,
      title: '',
      artist: '',
      album: '',
      displayTitle: '',
      format: '',
      sampleRate: 0,
      bitDepth: 0,
      channels: 0,
      waveformPeaks: null,
      queueLength: 0,
      queueIndex: -1,
      shuffle: false,
      repeatMode: 'off',
      loopA: null,
      loopB: null,
      abLoopActive: false,
    };
    this.referencePlayer = new ReferenceTrackPlayer({
      audioCtx: this.ctx,
      destinationNode: this.inputGain,
      onStateChange: () => {
        if (this._refModeActive && this.kind === 'file') {
          this._syncReferenceTrackMeta();
        }
        this.onChange?.();
      },
    });

    // Studio Synth, Calibration Generator & Live Stream Pause state
    this.synthMode = 'nocturne';
    this.synthPlaying = false;
    this.activeCalibrationSignal = null;
    this._lastCalibrationSignal = 'pink-20dbfs';
    this.streamPaused = false;
    this.synthTimers = [];
    this.synthNodes = [];

    // Telemetry state & reusable output struct (strictly 0 allocations/frame)
    this.peakHoldL = -96;
    this.peakHoldR = -96;
    this.dbSmoothL = -96;
    this.dbSmoothR = -96;
    this.truePeak = -96;
    this.lufsSmooth = -60;
    this.lufsM = -120;
    this.lufsS = -120;
    this.lufsI = -120;
    this.lra = 0;
    this.corrSmooth = 1;
    this.balanceSmooth = 0;
    this.prevBassEnergy = 0;
    this.lufsHistory = new Float32Array(240).fill(-120);
    this.lufsHistHead = 0;
    this.lufsHistLen = 0;
    this._lufsHistAcc = 0;
    this.onsetTimes = new Float64Array(16);
    this.onsetCount = 0;
    this.tapTimes = [];
    this.bpm = 0;
    this.beatPhase = 0;
    this.downbeatPulse = 0;
    this.beatConfidence = 0;
    this.keyIndex = 0;
    this.keyMode = 'major';
    this.rootNote = 'C';
    this.keyName = 'C maj';
    this.keyConfidence = 0;
    this.keyHueDeg = 0;
    this._chroma12 = new Float32Array(12);
    this._beatKeyHandle = null;
    this._cqtHandle = null;
    this._cqtNotes84 = new Float32Array(CQT_NOTE_COUNT);
    this._cqtAzimuth16 = new Float32Array(CQT_AZIMUTH_BANDS);
    this._cqtSideRatio16 = new Float32Array(CQT_AZIMUTH_BANDS);
    this._cqtHarmonicEnergy = 0;
    this._cqtPercussiveEnergy = 0;
    this._cqtSpectralCentroidHz = 440;
    this._cqtListeners = new Set();
    this._dynEqEnabled = false;
    this._dynEqBands = DYNAMIC_EQ_DEFAULT_BANDS.map((b) => ({ ...b }));
    this._roomEqProfile = null;
    this._roomEqBypass = false;
    this._deviceChangeCleanup = null;
    this._r128ConsumerActive = false;
    this._transferCoherenceConsumerActive = false;
    this._transferTapActive = false;
    this._heavyMeterConsumersState = {
      r128Active: false,
      transferCoherenceActive: false,
    };
    this._sfNormCacheKey = undefined;
    this._sfNormCacheVal = 'off';
    this._transferEvalOpts = {
      sampleRate: this.ctx.sampleRate || 48000,
      abDry: false,
      eqBypass: false,
      calBypass: false,
      eqGains: this.eqGains,
      eqFreqs: this.eqFreqs,
      eqQs: this.eqQs,
      graphicEq10: this.graphicEq10,
      parametricEq4: this.parametricEq4,
      calProfile: null,
      dbfb: false,
      dbfbFreq: 56,
      dsee: false,
      soundfield: 'off',
      soundfieldMix: 0.16,
      decayScale: 1.0,
      hfDamping: 0.48,
    };
    this._transferResult = {
      floatDbPre: null,
      floatDbPost: null,
      timePre: null,
      timePost: null,
      transferSampleRate: this.ctx.sampleRate || 48000,
      transferLookaheadSamples: 0,
      masterBypass: false,
      soundfield: 'off',
      sfMix: 0,
      gainDb: null,
      phaseDeg: null,
      coherence: null,
    };
    this._autoEqProfile = null;
    this._autoEqBypass = false;
    this._customIrVersion = 0;
    this.r128Meter = new R128LoudnessMeter(this.ctx.sampleRate || 48000);
    this._cachedR128Snapshot = this.r128Meter.getSnapshot();
    this.lastPitchCalc = 0;
    this.pitch = { freq: 0, name: '—', octave: '', cents: 0, midi: -1, label: '—' };
    this.peakFreqInfo = { freq: 0, name: '—', octave: '', cents: 0, midi: -1, label: '—', bin: 0, val: 0 };

    this._telemetry = {
      rmsL: 0, rmsR: 0, rmsLin: 0,
      dbL: -96, dbR: -96, dbPeakL: -96, dbPeakR: -96,
      peakHoldL: -96, peakHoldR: -96,
      truePeak: -96, lufs: -60,
      lufsM: -120, lufsS: -120, lufsI: -120, lra: 0,
      plr: 0, psr: 0,
      crest: 0, corr: 1, lrBalance: 0,
      bass: 0, mid: 0, high: 0, bpm: 0,
      beatPhase: 0,
      downbeatPulse: 0,
      beatConfidence: 0,
      keyIndex: 0,
      keyMode: 'major',
      rootNote: 'C',
      keyName: 'C maj',
      keyConfidence: 0,
      keyHueDeg: 0,
      chroma12: this._chroma12,
      r128: this.r128Meter.getSnapshot(),
      pitch: this.pitch,
      peakBin: this.peakFreqInfo,
      timeL: this.timeL, timeR: this.timeR,
      freqL: this.freqL, freqR: this.freqR,
      freqMain: this.freqMain,
      specFloat: this.specFloat,
      specSmooth: this.specSmooth,
      specPeaks: this.specPeaks,
      specPre: this.specPreSmooth,
      specMid: this.specMid,
      specSide: this.specSide,
      floatDbMid: this.floatDbMid,
      floatDbSide: this.floatDbSide,
      floatDbMain: this.floatDbMain,
      floatDbPre: this.floatDbPre,
      floatDbPost: this.floatDbPost,
      timePre: this.timePre,
      timePost: this.timePost,
      transferSampleRate: this.ctx.sampleRate,
      transferLookaheadSamples: 0,
      masterBypass: false,
      graphicEq10: this.graphicEq10,
      parametricEq4: this.parametricEq4,
      calEqProfile: this._autoEqProfile,
      calBypass: this._autoEqBypass,
      dbfbFreq: this.dbfbFreq,
      dbfbAmount: this.dbfbAmount,
      msActive: false,
      preActive: false,
      frozenActive: false,
      frozenFreq: this.frozenFreq,
      frozenFloat: this.frozenFloat,
      lufsHistory: this.lufsHistory,
      lufsHistHead: 0,
      lufsHistLen: 0,
      dbfb: false, dsee: false,
      crossfeedMode: 'off',
      soundfield: 'off',
      gainReduction: 0,
      workletActive: false,
      sampleRate: this.ctx.sampleRate,
    };

    this.onChange = () => {};
    this.onToast = () => {};
    this.onCaptureIssue = () => {};
  }

  async _initAudioWorklet() {
    if (!this._transientHandle && this.ctx?.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        this._transientHandle = await attachTransientWorklet(this.ctx, this.analyserTapNode || this.tapBus, this.silentPull);
      } catch {
        this._transientHandle = null;
      }
    }
    if (!this._beatKeyHandle && this.ctx?.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        this._beatKeyHandle = await attachBeatKeyWorklet(this.ctx, this.analyserTapNode || this.tapBus, this.silentPull);
      } catch {
        this._beatKeyHandle = null;
      }
    }
    if (!this._cqtHandle && this.ctx?.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        this._cqtHandle = await attachHarmonicCqtWorklet(this.ctx, this.analyserTapNode || this.tapBus, this.silentPull);
        if (this._cqtHandle?.latch && this._cqtListeners?.size) {
          for (const fn of this._cqtListeners) {
            try { fn(this._cqtHandle.latch); } catch {}
          }
        }
      } catch {
        this._cqtHandle = null;
      }
    }
    this._initMasteringWorklet().catch(() => {});
    this._initAcousticReverbWorklet().catch(() => {});
    if (!wasmDsp.active || !this.ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') {
      return;
    }
    let blobUrl = '';
    try {
      const blob = new Blob([SONORA_WORKLET_SRC], { type: 'application/javascript' });
      blobUrl = URL.createObjectURL(blob);
      try {
        await this.ctx.audioWorklet.addModule(blobUrl);
      } catch {
        // file:// (null origin) rejects blob: worklet modules in Chromium — data: URLs are allowed
        const b64 = btoa(unescape(encodeURIComponent(SONORA_WORKLET_SRC)));
        await this.ctx.audioWorklet.addModule(`data:application/javascript;base64,${b64}`);
      }
      const node = new AudioWorkletNode(this.ctx, 'sonora-dsp-worklet', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: 'explicit',
        processorOptions: { wasmBytes: WASM_SIMD_BYTES },
      });
      node.port.onmessage = (e) => {
        const d = e.data;
        if (d && d.length >= 7) {
          this._workletState.set(d.length <= 11 ? d : d.subarray(0, 11));
          this._workletFresh = true;
        }
      };
      (this.analyserTapNode || this.tapBus).connect(node);
      node.connect(this.silentPull);
      node.port.postMessage({ highRate: this._highRateWorklet, needPitch: this._lastNeedPitchSent });
      this.workletNode = node;
      this.workletActive = true;
    } catch {
      this.workletActive = false;
    } finally {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    }
  }

  _postMastering(msg) {
    if (this.masteringWorkletActive && this.masteringWorkletNode) {
      try { this.masteringWorkletNode.port.postMessage(msg); } catch {}
    }
  }

  _syncFallbackNodeGains() {
    // When the Float64 MasteringDspWorklet owns EQ/DBFB/DSEE/width/limiting, keep fallback nodes unity
    // so signal is never double-filtered or double-limited.
    const useFallback = !this.masteringWorkletActive;
    const eqOff = !useFallback || this.eqBypass || this.masterBypass;
    for (let i = 0; i < this.eqNodes.length; i++) {
      this._setParam(this.eqNodes[i].gain, eqOff ? 0 : this.eqGains[i], 0.02);
    }
    this._setParam(this.dbfbFilter.gain, (useFallback && this.dbfbEnabled && !this.masterBypass) ? (6.0 * this.dbfbAmount) : 0, 0.02);
    this._setParam(this.dseeFilter.gain, (useFallback && this.dseeEnabled && !this.masterBypass) ? 3.8 : 0, 0.02);
    this._applyLimiterParams();
    this._applyMonitorGains();
    this._applyCrossfeedNodes();
  }

  async _initMasteringWorklet() {
    if (!this.ctx?.audioWorklet || typeof AudioWorkletNode === 'undefined') {
      this.masteringWorkletActive = false;
      return false;
    }
    let blobUrl = '';
    try {
      blobUrl = createMasteringWorkletBlobUrl();
      if (blobUrl) {
        try {
          await this.ctx.audioWorklet.addModule(blobUrl);
        } catch {
          // file:// (null origin) rejects blob: worklet modules in Chromium — data: URLs are allowed
          const b64 = btoa(unescape(encodeURIComponent(MASTERING_WORKLET_SOURCE)));
          await this.ctx.audioWorklet.addModule(`data:application/javascript;base64,${b64}`);
        }
      } else {
        const b64 = btoa(unescape(encodeURIComponent(MASTERING_WORKLET_SOURCE)));
        await this.ctx.audioWorklet.addModule(`data:application/javascript;base64,${b64}`);
      }

      const initialState = {
        graphicEq10: this.graphicEq10,
        parametricEq4: this.parametricEq4,
        eqBypass: this.eqBypass,
        calibrationProfile: this._autoEqProfile,
        calibrationBypass: this._autoEqBypass,
        dynEqEnabled: this._dynEqEnabled,
        dynEqBands: this._dynEqBands,
        roomEqProfile: this._roomEqProfile,
        roomEqBypass: this._roomEqBypass,
        dbfb: { enabled: this.dbfbEnabled, freq: this.dbfbFreq, amount: this.dbfbAmount },
        dsee: this.dseeEnabled,
        stereoWidth: this.stereoWidth,
        crossfeedMode: this.crossfeedMode,
        ceilingDb: Math.min(-0.2, this.limiterCeiling),
        abDry: this.masterBypass,
      };
      const node = new AudioWorkletNode(this.ctx, 'sonora-mastering-dsp', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: 'explicit',
        processorOptions: { initialState },
      });
      node.port.onmessage = (e) => {
        const d = e.data;
        if (d && d.length >= 1 && Number.isFinite(d[0])) {
          this._masteringWorkletGrDb = d[0];
        }
      };

      // Swap smoothly onto the post-makeup mastering bus (fallback nodes zeroed cleanly)
      try { this.limiterMakeup.disconnect(this.limiterShaper); } catch {}
      try { this.limiterShaper.disconnect(this.soloDryGain); } catch {}
      this.limiterMakeup.connect(node);
      node.connect(this.soloDryGain);

      this.masteringWorkletNode = node;
      this.masteringWorkletActive = true;
      // Only push legacy 5-band into graphic EQ if user has no explicit 10-band adjustments
      const hasGeq10 = this.graphicEq10.some((v) => Math.abs(v) > 0.01);
      if (!hasGeq10 && this.eqGains.some((v) => Math.abs(v) > 0.01)) {
        this._postMastering({ eqGains5: this.eqGains });
      }
      this._syncFallbackNodeGains();
      return true;
    } catch {
      this.masteringWorkletActive = false;
      this.masteringWorkletNode = null;
      return false;
    } finally {
      if (blobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(blobUrl);
      }
    }
  }

  _postAcousticReverb(msg) {
    if (this.acousticReverbActive && this.acousticReverbNode) {
      try { this.acousticReverbNode.port.postMessage(msg); } catch {}
    }
  }

  _setGainImmediate(param, val) {
    if (!param) return;
    try { param.cancelScheduledValues(this.ctx.currentTime || 0); } catch {}
    if (this.ctx.state === 'running' && typeof param.setValueAtTime === 'function') {
      param.setValueAtTime(val, this.ctx.currentTime);
    } else {
      param.value = val;
    }
  }

  _detachAcousticReverbBus() {
    if (this._acousticReverbConnected && this.acousticReverbNode) {
      try { this.tapeOut.disconnect(this.acousticReverbNode); } catch {}
      try { this.acousticReverbNode.disconnect(this.sfSum); } catch {}
      this._acousticReverbConnected = false;
    }
  }

  _detachCustomConvolverBus() {
    if (this.sfConnected) {
      try { this.tapeOut.disconnect(this.sfPreDelay); } catch {}
      this.sfConnected = false;
    }
    this._setParam(this.sfGainA.gain, 0, 0.02);
    this._setParam(this.sfGainB.gain, 0, 0.02);
  }

  _buildAcousticWorkletPayload(override = {}) {
    const norm = normalizeSoundfieldMode(this.soundfieldMode);
    const isRoom = norm !== 'off' && norm !== 'custom';
    return {
      mode: (isRoom && !this.masterBypass) ? norm : 'off',
      mix: this.soundfieldMix,
      abDry: Boolean(this.masterBypass),
      roomSize: this.roomSize,
      decayScale: this.decayScale,
      preDelayMs: this.preDelayMs,
      earlyLateBalance: this.earlyLateBalance,
      hfDamping: this.hfDamping,
      wetOnly: false,
      ...override,
    };
  }

  _syncSoundfieldBusRouting() {
    const norm = normalizeSoundfieldMode(this.soundfieldMode);
    const isCustom = norm === 'custom' && Boolean(this.inlineDsp?.getCustomImpulseMeta());
    const isRoom = norm !== 'off' && norm !== 'custom';

    // Bypass / Off / missing custom IR: pure unity dry path
    if (this.masterBypass || norm === 'off' || (norm === 'custom' && !isCustom)) {
      this._detachCustomConvolverBus();
      this._detachAcousticReverbBus();
      this._setGainImmediate(this.sfWetGain.gain, 0.0);
      this._setGainImmediate(this.sfDryGain.gain, 1.0);
      this._postAcousticReverb(this._buildAcousticWorkletPayload({ mode: 'off', mix: 0 }));
      return;
    }

    // Room preset: owned exclusively by sonora-acoustic-reverb AudioWorklet (zero dry doubling)
    if (isRoom) {
      this._detachCustomConvolverBus();
      if (this.acousticReverbActive && this.acousticReverbNode) {
        this._setGainImmediate(this.sfDryGain.gain, 0.0);
        this._setGainImmediate(this.sfWetGain.gain, 0.0);
        if (!this._acousticReverbConnected) {
          this.tapeOut.connect(this.acousticReverbNode);
          this.acousticReverbNode.connect(this.sfSum);
          this._acousticReverbConnected = true;
        }
        this._postAcousticReverb(this._buildAcousticWorkletPayload());
      } else {
        // Clean unity dry fallback before worklet loads (never load procedural noise into ConvolverNode)
        this._setGainImmediate(this.sfWetGain.gain, 0.0);
        this._setGainImmediate(this.sfDryGain.gain, 1.0);
      }
      return;
    }

    // Custom user-loaded .wav IR: owned exclusively by dual-ConvolverNode (normalize = false)
    this._detachAcousticReverbBus();
    this._postAcousticReverb(this._buildAcousticWorkletPayload({ mode: 'off', mix: 0 }));
    if (this.sfDirectWet) this._setGainImmediate(this.sfDirectWet.gain, 1.0);
    if (this.sfModWet) this._setGainImmediate(this.sfModWet.gain, 0.0);

    const bundle = this._buildImpulseBuffer('custom');
    const prevIdx = this._sfActiveSlot;
    const nextIdx = 1 - prevIdx;
    const prevGain = prevIdx === 0 ? this.sfGainA.gain : this.sfGainB.gain;
    const nextGain = nextIdx === 0 ? this.sfGainA.gain : this.sfGainB.gain;
    const nextSlot = nextIdx === 0 ? this._sfSlotA : this._sfSlotB;
    if (bundle && nextSlot) {
      this._assignSlotBuffers(nextSlot, bundle);
      this.convolver = nextSlot.cLL;
    }

    this._applySoundfieldVoicing('custom');
    if (!this.sfConnected) {
      this.tapeOut.connect(this.sfPreDelay);
      this.sfConnected = true;
    }

    // 45ms equal-power click-free dual-ConvolverNode crossfade
    const fadeSec = 0.045;
    if (this.ctx.state === 'running' && typeof prevGain.setValueCurveAtTime === 'function') {
      const now = this.ctx.currentTime;
      const steps = 8;
      const curveIn = new Float32Array(steps);
      const curveOut = new Float32Array(steps);
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        curveIn[i] = Math.sin(t * Math.PI * 0.5);
        curveOut[i] = Math.cos(t * Math.PI * 0.5);
      }
      try {
        prevGain.cancelScheduledValues(now);
        nextGain.cancelScheduledValues(now);
        prevGain.setValueCurveAtTime(curveOut, now, fadeSec);
        nextGain.setValueCurveAtTime(curveIn, now, fadeSec);
      } catch {
        this._setParam(prevGain, 0, 0.015);
        this._setParam(nextGain, 1, 0.015);
      }
    } else {
      prevGain.cancelScheduledValues(0);
      nextGain.cancelScheduledValues(0);
      prevGain.value = 0;
      nextGain.value = 1;
    }
    this._sfActiveSlot = nextIdx;
    this._applySoundfieldMix();
  }

  async _initAcousticReverbWorklet() {
    if (!this.ctx?.audioWorklet || typeof AudioWorkletNode === 'undefined') {
      this.acousticReverbActive = false;
      return false;
    }
    let blobUrl = '';
    try {
      blobUrl = createAcousticReverbWorkletBlobUrl();
      if (!blobUrl) {
        this.acousticReverbActive = false;
        return false;
      }
      await this.ctx.audioWorklet.addModule(blobUrl);
      const initialState = this._buildAcousticWorkletPayload();
      const node = new AudioWorkletNode(this.ctx, ACOUSTIC_REVERB_WORKLET_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: 'explicit',
        processorOptions: { initialState },
      });
      this.acousticReverbNode = node;
      this.acousticReverbActive = true;
      this._postAcousticReverb(initialState);
      this._syncSoundfieldBusRouting();
      return true;
    } catch {
      this.acousticReverbActive = false;
      this.acousticReverbNode = null;
      this._acousticReverbConnected = false;
      return false;
    } finally {
      if (blobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(blobUrl);
      }
    }
  }

  _rebuildTiltLut() {
    const sr = this.ctx.sampleRate || 48000;
    const nBins = this._tiltLut.length;
    const binHz = (sr * 0.5) / nBins;
    const slope = Number.isFinite(this.spectrumTilt) ? this.spectrumTilt : 0;
    for (let i = 0; i < nBins; i++) {
      const hz = Math.max(20, i * binHz);
      this._tiltLut[i] = slope === 0 ? 0 : Math.max(-12, Math.min(18, slope * Math.log2(hz / 650)));
    }
    const nPre = this._tiltPreLut.length;
    const preBinHz = (sr * 0.5) / nPre;
    for (let i = 0; i < nPre; i++) {
      const hz = Math.max(20, i * preBinHz);
      this._tiltPreLut[i] = slope === 0 ? 0 : Math.max(-12, Math.min(18, slope * Math.log2(hz / 650)));
    }
    const nMs = this._tiltMsLut.length;
    const msBinHz = (sr * 0.5) / nMs;
    for (let i = 0; i < nMs; i++) {
      const hz = Math.max(20, i * msBinHz);
      this._tiltMsLut[i] = slope === 0 ? 0 : Math.max(-12, Math.min(18, slope * Math.log2(hz / 650)));
    }
  }

  setBallistics(mode) {
    const valid = ['fast', 'precision', 'smooth', 'analog'];
    this.ballisticsMode = valid.includes(mode) ? mode : 'precision';
    const amMap = {
      fast:      { smoothing: 0.22, gravity: 11.5 },
      precision: { smoothing: 0.34, gravity: 9.5 },
      smooth:    { smoothing: 0.46, gravity: 7.0 },
      analog:    { smoothing: 0.54, gravity: 5.5 },
    }[this.ballisticsMode];
    if (this.analyzer) {
      this.analyzer.smoothing = amMap.smoothing;
      this.analyzer.gravity = amMap.gravity;
    }
    return this.ballisticsMode;
  }

  setSpectrumTilt(dbPerOct) {
    const n = Number(dbPerOct);
    this.spectrumTilt = Number.isFinite(n) ? Math.max(-6, Math.min(6, n)) : 3.0;
    this._rebuildTiltLut();
    return this.spectrumTilt;
  }

  setHighRateTelemetry(highRate) {
    this._highRateWorklet = !!highRate;
    if (this.workletNode) {
      try { this.workletNode.port.postMessage({ highRate: this._highRateWorklet }); } catch {}
    }
  }

  hasActiveDsp() {
    if (this.masterBypass) return false;
    if (
      this.dbfbEnabled
      || this.dseeEnabled
      || this.tapeDrive > 0.01
      || this.delayMix > 0.01
      || this._getNormalizedSoundfieldMode() !== 'off'
      || this.crossfeedMode !== 'off'
      || (this._autoEqProfile && !this._autoEqBypass)
    ) {
      return true;
    }
    if (!this.eqBypass) {
      for (let i = 0; i < this.eqGains.length; i++) {
        if (Math.abs(this.eqGains[i]) > 0.1) return true;
      }
    }
    return false;
  }

  async ensureContext() {
    this._idleSince = 0;
    if (this._suspendPromise) {
      await this._suspendPromise;
    }
    this.inlineDsp?.attachPostLimiterTapSource?.(this.tapBus);
    this.referencePlayer?.setDestination?.(this.ctx, this.inputGain);
    if (this.ctx.state !== 'running') {
      await this.ctx.resume();
    }
    if (
      this.ctx.state === 'running'
      && this.speakerConnected
      && this.isSpeakerOutputPermitted()
      && this.speakerGain.gain.value === 0
      && this._userVolume > 0
    ) {
      const now = this.ctx.currentTime;
      try {
        this.speakerGain.gain.cancelScheduledValues(now);
        this.speakerGain.gain.setValueAtTime(0.0, now);
        this.speakerGain.gain.linearRampToValueAtTime(this._userVolume, now + 0.40);
      } catch {
        this.speakerGain.gain.value = this._userVolume;
      }
    }
  }

  _setParam(param, val, tc = 0.02) {
    if (this.ctx.state === 'running') {
      param.setTargetAtTime(val, this.ctx.currentTime, tc);
    } else {
      param.cancelScheduledValues(0);
      param.value = val;
    }
  }

  /** Attach/detach the WebM recorder tap so the MediaStreamDestination only runs while recording. */
  setRecordTap(on) {
    on = !!on;
    if (on === this.recordTapOn) return;
    this.recordTapOn = on;
    if (on) {
      this.tapBus.connect(this.recordDest);
      this.inlineDsp?.attachPostLimiterTapSource?.(this.tapBus);
      this.inlineDsp?.setWetCaptureTapEnabled?.(true);
      this.ensureContext().catch(() => {});
    } else {
      try { this.tapBus.disconnect(this.recordDest); } catch {}
      this.inlineDsp?.setWetCaptureTapEnabled?.(false);
    }
  }

  getWetCaptureStream() {
    return this.inlineDsp?.getWetCaptureStream?.() || this.recordDest?.stream || null;
  }

  /**
   * Idle watchdog (called from sample): suspends the AudioContext when idle so the OS audio
   * thread and Web Audio DSP graph consume 0% CPU until playback or capture starts.
   */
  _idleWatchdog(nowMs) {
    if (this.ctx.state !== 'running' || this.recordTapOn || this.isPlaying()) {
      this._idleSince = 0;
      return;
    }
    if (!this._idleSince) {
      this._idleSince = nowMs;
      return;
    }
    const timeoutMs = this.kind === null ? 300 : 2500;
    if (nowMs - this._idleSince > timeoutMs) {
      this._idleSince = 0;
      this._suspendPromise = this.ctx.suspend().catch(() => {}).finally(() => {
        this._suspendPromise = null;
        if (this.isPlaying() || this.recordTapOn) {
          this.ctx.resume().catch(() => {});
        }
      });
    }
  }

  setVolume(v) {
    const n = Number(v);
    const clamped = Math.min(1, Math.max(0, Number.isFinite(n) ? n : this._userVolume));
    this._userVolume = clamped;
    if (this.speakerConnected && this.isSpeakerOutputPermitted()) {
      this._setParam(this.speakerGain.gain, clamped, 0.015);
    }
    if (this.analyzer) this.analyzer.volume = clamped;
    return clamped;
  }

  _applyEffectiveQ(index) {
    if (!this.eqNodes[index]) return;
    const baseQ = this.eqQs[index];
    const gAbs = Math.abs(this.eqGains[index] || 0);
    // Proportional / Adaptive Q (console-style: deeper boost/cut tightens bandwidth musically)
    const effQ = this.eqAdaptiveQ ? Math.min(12.0, baseQ * (1 + gAbs * 0.085)) : baseQ;
    this._setParam(this.eqNodes[index].Q, effQ, 0.02);
    if (this.eqSoloBand === index) {
      this._setParam(this.soloFilter.Q, Math.max(1.2, Math.min(10, effQ * 1.4)), 0.02);
    }
  }

  _updateEqAutoGain() {
    if (!this.eqAutoGain || this.eqBypass || this.masterBypass) {
      this._setParam(this.eqAutoGainNode.gain, 1.0, 0.025);
      return;
    }
    // Energy-weighted average EQ gain offset so perceived loudness stays matched during A/B
    const weights = [0.22, 0.24, 0.24, 0.18, 0.12];
    let weightedDb = 0;
    for (let i = 0; i < this.eqGains.length; i++) {
      weightedDb += (this.eqGains[i] || 0) * weights[i];
    }
    const compDb = Math.max(-9, Math.min(9, -weightedDb * 0.82));
    this._setParam(this.eqAutoGainNode.gain, Math.pow(10, compDb / 20), 0.025);
  }

  setEqGain(index, db) {
    if (!this.eqNodes[index]) return;
    const n = Number(db);
    const clamped = Math.max(-18, Math.min(18, Number.isFinite(n) ? n : 0));
    this.eqGains[index] = clamped;
    this.inlineDsp?.setEqGain(index, clamped);
    this._postMastering({ eqGains5: this.eqGains });
    if (!this.masteringWorkletActive && !this.eqBypass && !this.masterBypass) {
      this._setParam(this.eqNodes[index].gain, clamped, 0.02);
    } else if (this.masteringWorkletActive) {
      this._setParam(this.eqNodes[index].gain, 0, 0.02);
    }
    if (this.eqAdaptiveQ) this._applyEffectiveQ(index);
    this._updateEqAutoGain();
  }

  setGraphicEqBand(idx, db) {
    if (idx < 0 || idx >= 10) return 0;
    const n = Number(db);
    const clamped = Math.max(-12, Math.min(12, Number.isFinite(n) ? n : 0));
    this.graphicEq10[idx] = clamped;
    this.inlineDsp?.setGraphicEq10(this.graphicEq10);
    this._postMastering({ graphicEq10: this.graphicEq10 });
    return clamped;
  }

  setGraphicEq10(gains) {
    if (!gains || typeof gains.length !== 'number') return this.graphicEq10;
    for (let i = 0; i < Math.min(10, gains.length); i++) {
      const n = Number(gains[i]);
      this.graphicEq10[i] = Math.max(-12, Math.min(12, Number.isFinite(n) ? n : 0));
    }
    this.inlineDsp?.setGraphicEq10(this.graphicEq10);
    this._postMastering({ graphicEq10: this.graphicEq10 });
    return this.graphicEq10;
  }

  setParametricBand(idx, cfg = {}) {
    if (idx < 0 || idx >= 4 || !cfg || typeof cfg !== 'object') return null;
    const cur = this.parametricEq4[idx];
    const next = {
      ...cur,
      ...(cfg.type ? { type: cfg.type } : {}),
      ...(cfg.freq !== undefined && Number.isFinite(Number(cfg.freq)) ? { freq: Math.max(20, Math.min(20000, Number(cfg.freq))) } : {}),
      ...(cfg.gainDb !== undefined && Number.isFinite(Number(cfg.gainDb)) ? { gainDb: Math.max(-18, Math.min(18, Number(cfg.gainDb))) } : {}),
      ...(cfg.q !== undefined && Number.isFinite(Number(cfg.q)) ? { q: Math.max(0.2, Math.min(16, Number(cfg.q))) } : {}),
    };
    this.parametricEq4[idx] = next;
    this.inlineDsp?.setParametricEq4(this.parametricEq4);
    this._postMastering({ type: 'parametricBand', index: idx, band: next });
    return next;
  }

  setParametricEq4(bands) {
    if (!Array.isArray(bands)) return this.parametricEq4;
    for (let i = 0; i < Math.min(4, bands.length); i++) {
      if (bands[i]) this.setParametricBand(i, bands[i]);
    }
    return this.parametricEq4;
  }

  setEqFreq(index, hz) {
    if (!this.eqNodes[index]) return;
    const n = Number(hz);
    const clamped = Math.max(20, Math.min(20000, Number.isFinite(n) && n > 0 ? n : EQ_BANDS[index].freq));
    this.eqFreqs[index] = clamped;
    this.inlineDsp?.setEqFreq(index, clamped);
    this._setParam(this.eqNodes[index].frequency, clamped, 0.02);
    if (this.eqSoloBand === index) {
      this._setParam(this.soloFilter.frequency, clamped, 0.015);
    }
  }

  setEqQ(index, q) {
    if (!this.eqNodes[index]) return;
    const n = Number(q);
    const clamped = Math.max(0.25, Math.min(12.0, Number.isFinite(n) && n > 0 ? n : EQ_BANDS[index].q));
    this.eqQs[index] = clamped;
    this.inlineDsp?.setEqQ(index, clamped);
    this._applyEffectiveQ(index);
  }

  setEqBypass(bypass) {
    this.eqBypass = !!bypass;
    this.inlineDsp?.setEqBypass(this.eqBypass);
    this._postMastering({ eqBypass: this.eqBypass });
    const off = this.masteringWorkletActive || this.eqBypass || this.masterBypass;
    for (let i = 0; i < this.eqNodes.length; i++) {
      this._setParam(this.eqNodes[i].gain, off ? 0 : this.eqGains[i], 0.02);
    }
    this._updateEqAutoGain();
  }

  setEqAutoGain(on) {
    this.eqAutoGain = !!on;
    this._updateEqAutoGain();
    return this.eqAutoGain;
  }

  setEqAdaptiveQ(on) {
    this.eqAdaptiveQ = !!on;
    for (let i = 0; i < this.eqNodes.length; i++) this._applyEffectiveQ(i);
    return this.eqAdaptiveQ;
  }

  setEqSoloBand(bandIdx) {
    const idx = Number.isInteger(bandIdx) && bandIdx >= 0 && bandIdx < this.eqNodes.length ? bandIdx : -1;
    this.eqSoloBand = idx;
    if (idx >= 0) {
      this._setParam(this.soloFilter.frequency, this.eqFreqs[idx], 0.012);
      this._setParam(this.soloFilter.Q, Math.max(1.2, Math.min(10, this.eqQs[idx] * 1.4)), 0.012);
      this._setParam(this.soloDryGain.gain, 0.0, 0.012);
      this._setParam(this.soloWetGain.gain, 1.35, 0.012);
    } else {
      this._setParam(this.soloDryGain.gain, 1.0, 0.015);
      this._setParam(this.soloWetGain.gain, 0.0, 0.015);
    }
    return this.eqSoloBand;
  }

  setSurfPitch(on) {
    this.surfPitch = !!on;
    return this.surfPitch;
  }

  setSootheDepth(depth) {
    const n = Number(depth);
    this.sootheDepth = Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
    if (this.sootheDepth <= 0.005 || this.masterBypass) {
      for (let i = 0; i < this.sootheNodes.length; i++) {
        this.sootheReduction[i] = 0;
        this._setParam(this.sootheNodes[i].gain, 0, 0.025);
      }
    }
    return this.sootheDepth;
  }

  setDBFB(on) {
    this.dbfbEnabled = !!on;
    this.inlineDsp?.setDbfb(this.dbfbEnabled, this.dbfbAmount);
    this._postMastering({ dbfb: { enabled: this.dbfbEnabled, freq: this.dbfbFreq, amount: this.dbfbAmount } });
    this._setParam(this.dbfbFilter.gain, (!this.masteringWorkletActive && this.dbfbEnabled && !this.masterBypass) ? (6.0 * this.dbfbAmount) : 0, 0.025);
    return this.dbfbEnabled;
  }

  setDbfbAmount(amount) {
    const n = Number(amount);
    this.dbfbAmount = Math.max(0, Math.min(1, Number.isFinite(n) ? n : 1.0));
    this.inlineDsp?.setDbfb(this.dbfbEnabled, this.dbfbAmount);
    this._postMastering({ dbfb: { enabled: this.dbfbEnabled, freq: this.dbfbFreq, amount: this.dbfbAmount } });
    this._setParam(this.dbfbFilter.gain, (!this.masteringWorkletActive && this.dbfbEnabled && !this.masterBypass) ? (6.0 * this.dbfbAmount) : 0, 0.025);
    return this.dbfbAmount;
  }

  setDbfbFrequency(hz) {
    const n = Number(hz);
    const freq = (n === 56 || n === 58 || n === 62 || n === 70 || n === 120)
      ? n
      : (Number.isFinite(n) ? Math.max(35, Math.min(180, n)) : 56);
    this.dbfbFreq = freq;
    this.inlineDsp?.setDbfbFrequency(freq);
    this._postMastering({ dbfb: { enabled: this.dbfbEnabled, freq: this.dbfbFreq, amount: this.dbfbAmount } });
    this._setParam(this.dbfbFilter.frequency, freq, 0.02);
    return this.dbfbFreq;
  }

  setDSEE(on) {
    this.dseeEnabled = !!on;
    this.inlineDsp?.setDsee(this.dseeEnabled);
    this._postMastering({ dsee: this.dseeEnabled });
    this._setParam(this.dseeFilter.gain, (!this.masteringWorkletActive && this.dseeEnabled && !this.masterBypass) ? 3.8 : 0, 0.025);
    return this.dseeEnabled;
  }

  setAnalyserTapPosition(pos) {
    const next = pos === 'pre' ? 'pre' : 'post';
    this.analyserTapPos = next;
    if (this.tapPreGain && this.tapPostGain) {
      this._setParam(this.tapPreGain.gain, next === 'pre' ? 1.0 : 0.0, 0.012);
      this._setParam(this.tapPostGain.gain, next === 'post' ? 1.0 : 0.0, 0.012);
    }
    return this.analyserTapPos;
  }

  /* -------- TC-K950ES Analog Tape Harmonic Saturation -------- */
  _makeTapeCurve(drive) {
    // Odd table length (2049) guarantees exact curve[1024] === 0.0 (zero DC on silence)
    const n = 2049;
    const curve = new Float32Array(n);
    const k = 1 + drive * 8.5;
    const norm = 1 / Math.tanh(k);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      // Subtle asymmetric 2nd-order tape warmth tapered at rails + smooth tanh soft-clip
      const even = 0.045 * drive * x * x * (1 - x * x);
      curve[i] = Math.tanh(x * k + even) * norm;
    }
    curve[1024] = 0;
    return curve;
  }

  setTapeDrive(amount) {
    const n = Number(amount);
    this.tapeDrive = Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
    if (this.tapeDrive <= 0.005 || this.masterBypass) {
      this._setParam(this.tapeWet.gain, 0, 0.02);
      this._setParam(this.tapeDry.gain, 1.0, 0.02);
      if (this.tapeConnected) {
        try { this.dseeFilter.disconnect(this.tapeShaper); } catch {}
        try { this.tapeShaper.disconnect(this.tapeWet); } catch {}
        this.tapeConnected = false;
      }
      return this.tapeDrive;
    }

    this.tapeShaper.curve = this._makeTapeCurve(this.tapeDrive);
    if (!this.tapeConnected) {
      this.dseeFilter.connect(this.tapeShaper);
      this.tapeShaper.connect(this.tapeWet);
      this.tapeConnected = true;
    }
    const wet = Math.min(1, this.tapeDrive * 1.05);
    const dry = 1 - wet * 0.72;
    this._setParam(this.tapeDry.gain, dry, 0.02);
    this._setParam(this.tapeWet.gain, wet * 0.88, 0.02);
    return this.tapeDrive;
  }

  /* -------- Stereo Ping-Pong Dub Delay -------- */
  setDelayMix(mix) {
    const n = Number(mix);
    this.delayMix = Math.max(0, Math.min(0.75, Number.isFinite(n) ? n : 0));
    if (this.delayMix <= 0.005 || this.masterBypass) {
      this._setParam(this.delayWet.gain, 0, 0.025);
      if (this.delayConnected) {
        try { this.tapeOut.disconnect(this.delayFilter); } catch {}
        this.delayConnected = false;
      }
      return this.delayMix;
    }
    if (!this.delayConnected) {
      this.tapeOut.connect(this.delayFilter);
      this.delayConnected = true;
    }
    this._setParam(this.delayWet.gain, this.delayMix, 0.025);
    return this.delayMix;
  }

  setDelayTime(sec) {
    const n = Number(sec);
    this.delayTimeSec = Math.max(0.06, Math.min(1.2, Number.isFinite(n) ? n : 0.34));
    this._setParam(this.delayNodeL.delayTime, this.delayTimeSec, 0.03);
    this._setParam(this.delayNodeR.delayTime, Math.min(1.8, this.delayTimeSec * 1.5), 0.03);
    return this.delayTimeSec;
  }

  setDelayFeedback(fb) {
    const n = Number(fb);
    this.delayFeedback = Math.max(0, Math.min(0.82, Number.isFinite(n) ? n : 0.36));
    this._setParam(this.delayFbL.gain, this.delayFeedback, 0.025);
    this._setParam(this.delayFbR.gain, this.delayFeedback, 0.025);
    return this.delayFeedback;
  }

  setLimiterCeiling(db) {
    const n = Number(db);
    this.limiterCeiling = Math.max(-36, Math.min(0, Number.isFinite(n) ? n : -0.2));
    this._applyLimiterParams();
    return this.limiterCeiling;
  }

  setLimiterAutoMakeup(on) {
    this.limiterAutoMakeup = !!on;
    this._applyLimiterParams();
    return this.limiterAutoMakeup;
  }

  _applyLimiterParams() {
    if (this.masterBypass) {
      this._setParam(this.limiter.threshold, 0, 0.02);
      this._setParam(this.limiter.ratio, 1, 0.02);
      this._setParam(this.limiterMakeup.gain, 1.0, 0.02);
      return;
    }
    if (this.masteringWorkletActive) {
      // Worklet owns -0.2 dBFS true-peak lookahead brickwall limiting; keep fallback compressor bypassed
      this._setParam(this.limiter.threshold, 0, 0.02);
      this._setParam(this.limiter.ratio, 1, 0.02);
      this._postMastering({ ceilingDb: Math.min(-0.2, this.limiterCeiling) });
    } else {
      this._setParam(this.limiter.threshold, this.limiterCeiling, 0.015);
      this._setParam(this.limiter.ratio, 20, 0.015);
    }
    // When Auto-Makeup is ON, compensate ~58% of threshold reduction so dragging down drives dense loudness;
    // when OFF, pure brickwall ceiling audibly clamps output level down to exact threshold ceiling.
    const makeupDb = this.limiterAutoMakeup ? Math.min(18, Math.max(0, (-this.limiterCeiling - 0.2) * 0.58)) : 0;
    this._setParam(this.limiterMakeup.gain, Math.pow(10, makeupDb / 20), 0.02);
  }

  /* -------- Instant Click-Free Parallel A/B Dry vs Processed Compare -------- */
  setMasterBypass(bypass) {
    this.masterBypass = !!bypass;
    this.inlineDsp?.setAbDry(this.masterBypass);
    this._postMastering({ abDry: this.masterBypass });
    if (this.dryBypassGain && this.wetMasterGain) {
      if (this.masteringWorkletActive) {
        // Use the worklet's 1.5 ms delay-matched dry ring crossfader for comb-free unity A/B
        this._setParam(this.dryBypassGain.gain, 0.0, 0.015);
        this._setParam(this.wetMasterGain.gain, 1.0, 0.015);
      } else {
        this._setParam(this.dryBypassGain.gain, this.masterBypass ? 1.0 : 0.0, 0.015);
        this._setParam(this.wetMasterGain.gain, this.masterBypass ? 0.0 : 1.0, 0.015);
      }
    }
    this.setEqBypass(this.eqBypass);
    this.setDBFB(this.dbfbEnabled);
    this.setDSEE(this.dseeEnabled);
    this.setTapeDrive(this.tapeDrive);
    this.setDelayMix(this.delayMix);
    this.setSoundfield(this.soundfieldMode, { preserveMix: true });
    this._applyLimiterParams();
    this._applyMonitorGains();
    this._applyCrossfeedNodes();
    return this.masterBypass;
  }

  /* -------- Sony DSP-1 / TA-E1000ESD True-Stereo (LL, LR, RL, RR) Dual-Convolver Digital Soundfield -------- */
  _ensureSoundfieldLfos() {
    if (this._sfModStarted || !this.sfModDelayL || !this.sfModDelayR || typeof this.ctx.createOscillator !== 'function') {
      return;
    }
    try {
      const lfoA = this.ctx.createOscillator();
      const lfoACos = this.ctx.createOscillator();
      lfoA.type = 'sine';
      lfoA.frequency.value = 0.35;
      if (typeof this.ctx.createPeriodicWave === 'function') {
        const cosWave = this.ctx.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0]));
        lfoACos.setPeriodicWave(cosWave);
      } else {
        lfoACos.type = 'triangle';
      }
      lfoACos.frequency.value = 0.35;

      const lfoB = this.ctx.createOscillator();
      const lfoBCos = this.ctx.createOscillator();
      lfoB.type = 'sine';
      lfoB.frequency.value = 0.52;
      if (typeof this.ctx.createPeriodicWave === 'function') {
        const cosWaveB = this.ctx.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0]));
        lfoBCos.setPeriodicWave(cosWaveB);
      } else {
        lfoBCos.type = 'triangle';
      }
      lfoBCos.frequency.value = 0.52;

      const gAL = this.ctx.createGain(); gAL.gain.value = 0.00038;
      const gAR = this.ctx.createGain(); gAR.gain.value = 0.00038;
      const gBL = this.ctx.createGain(); gBL.gain.value = 0.00022;
      const gBR = this.ctx.createGain(); gBR.gain.value = 0.00022;

      lfoA.connect(gAL); gAL.connect(this.sfModDelayL.delayTime);
      lfoACos.connect(gAR); gAR.connect(this.sfModDelayR.delayTime);
      lfoB.connect(gBL); gBL.connect(this.sfModDelayL.delayTime);
      lfoBCos.connect(gBR); gBR.connect(this.sfModDelayR.delayTime);

      lfoA.start(); lfoACos.start(); lfoB.start(); lfoBCos.start();
      this._sfModLfos = [lfoA, lfoACos, lfoB, lfoBCos, gAL, gAR, gBL, gBR];
      this._sfModStarted = true;
    } catch {
      this._sfModStarted = false;
    }
  }

  _irAcousticCacheKey(modeId) {
    const sr = this.ctx.sampleRate || 48000;
    const dKey = Math.round(this.decayScale * 20) / 20;
    const pdKey = this.preDelayMs === null ? 'def' : Math.round(this.preDelayMs);
    const elKey = Math.round(this.earlyLateBalance * 20) / 20;
    const hfKey = Math.round(this.hfDamping * 20) / 20;
    return `${modeId}:${sr}:${dKey}:${pdKey}:${elKey}:${hfKey}`;
  }

  _buildImpulseBuffer(metaOrId) {
    const modeId = normalizeSoundfieldMode(typeof metaOrId === 'string' ? metaOrId : metaOrId?.id);
    // ConvolverNode is reserved strictly for user-loaded custom .wav IRs.
    if (modeId !== 'custom') return null;
    const sr = this.ctx.sampleRate || 48000;
    const cacheKey = `custom:${sr}:v${this._customIrVersion}`;
    const cached = this._irCache.get(cacheKey);
    if (cached) return cached;

    const ir = this.inlineDsp?.getImpulse('custom');
    if (!ir || !ir.ll || ir.ll.length === 0) return null;

    if (this._irCache.size > 16) this._irCache.clear();
    const len = Math.max(2, ir.ll.length);
    const mkMono = (arr) => {
      const b = this.ctx.createBuffer(1, len, sr);
      b.getChannelData(0).set(arr);
      return b;
    };
    const stereoBuf = this.ctx.createBuffer(2, len, sr);
    stereoBuf.getChannelData(0).set(ir.left);
    stereoBuf.getChannelData(1).set(ir.right);

    const bundle = {
      ll: mkMono(ir.ll),
      lr: mkMono(ir.lr),
      rl: mkMono(ir.rl),
      rr: mkMono(ir.rr),
      stereo: stereoBuf,
    };
    this._irCache.set(cacheKey, bundle);
    return bundle;
  }

  _clearCustomIrCache() {
    for (const key of this._irCache.keys()) {
      if (key.startsWith('custom:')) this._irCache.delete(key);
    }
  }

  _getNormalizedSoundfieldMode() {
    const raw = this.soundfieldMode;
    if (this._sfNormCacheVal && raw === this._sfNormCacheKey) return this._sfNormCacheVal;
    this._sfNormCacheKey = raw;
    this._sfNormCacheVal = normalizeSoundfieldMode(raw);
    return this._sfNormCacheVal;
  }

  setHeavyMeterConsumers({ r128Active = false, transferCoherenceActive = false } = {}) {
    const nextR128 = Boolean(r128Active);
    const nextTransfer = Boolean(transferCoherenceActive);
    this._r128ConsumerActive = nextR128;
    this._transferCoherenceConsumerActive = nextTransfer;
    this._transferTapActive = nextTransfer;
    const state = this._heavyMeterConsumersState;
    state.r128Active = nextR128;
    state.transferCoherenceActive = nextTransfer;
    return state;
  }

  getHeavyMeterConsumers() {
    const state = this._heavyMeterConsumersState;
    state.r128Active = this._r128ConsumerActive;
    state.transferCoherenceActive = this._transferCoherenceConsumerActive;
    return state;
  }

  getAnalysisData(...args) {
    return this.sample(...args);
  }

  setTransferTapActive(on) {
    const next = Boolean(on);
    this._transferCoherenceConsumerActive = next;
    this._transferTapActive = next;
    this._heavyMeterConsumersState.transferCoherenceActive = next;
    return this._transferTapActive;
  }

  _ensureTransferSynth() {
    if (!this._transferEvalOpts) {
      this._transferEvalOpts = {
        sampleRate: this.ctx?.sampleRate || 48000,
        abDry: false,
        eqBypass: false,
        calBypass: false,
        eqGains: this.eqGains,
        eqFreqs: this.eqFreqs,
        eqQs: this.eqQs,
        graphicEq10: this.graphicEq10,
        parametricEq4: this.parametricEq4,
        calProfile: null,
        dbfb: false,
        dbfbFreq: 56,
        dsee: false,
        soundfield: 'off',
        soundfieldMix: 0.16,
        decayScale: 1.0,
        hfDamping: 0.48,
      };
    }
    if (!this._transferResult) {
      this._transferResult = {
        floatDbPre: null,
        floatDbPost: null,
        timePre: null,
        timePost: null,
        transferSampleRate: this.ctx?.sampleRate || 48000,
        transferLookaheadSamples: 0,
        masterBypass: false,
        soundfield: 'off',
        sfMix: 0,
        gainDb: null,
        phaseDeg: null,
        coherence: null,
      };
    }
    if (this._transferSynth) return this._transferSynth;
    const N = 2048;
    const bins = N >> 1;
    const bits = 11;
    const rev = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      let x = i;
      let r = 0;
      for (let b = 0; b < bits; b++) {
        r = (r << 1) | (x & 1);
        x >>>= 1;
      }
      rev[i] = r;
    }
    const cos = new Float64Array(bins);
    const sin = new Float64Array(bins);
    for (let i = 0; i < bins; i++) {
      const a = (2 * Math.PI * i) / N;
      cos[i] = Math.cos(a);
      sin[i] = Math.sin(a);
    }
    this._transferSynth = {
      N,
      bins,
      rev,
      cos,
      sin,
      freqs: new Float32Array(bins),
      gainDb: new Float32Array(bins),
      phaseDeg: new Float32Array(bins),
      coherence: new Float32Array(bins),
      floatDbPre: new Float32Array(bins),
      floatDbPost: new Float32Array(bins),
      timePre: new Float32Array(N),
      timePost: new Float32Array(N),
      reX: new Float64Array(N),
      imX: new Float64Array(N),
      reY: new Float64Array(N),
      imY: new Float64Array(N),
      basePhi: new Float64Array(bins),
    };
    // Deterministic pseudo-random excitation phase table (zero Math.random allocations)
    let seed = 0x51a7f3c9;
    for (let k = 0; k < bins; k++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      this._transferSynth.basePhi[k] = (seed / 4294967296) * Math.PI * 2;
    }
    return this._transferSynth;
  }

  _ifftRealInto(re, im, out, synth, scale) {
    const { N, rev, cos, sin } = synth;
    for (let i = 0; i < N; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1;
      const step = N / size;
      for (let start = 0; start < N; start += size) {
        for (let i = 0, k = 0; i < half; i++, k += step) {
          const wr = cos[k];
          const wi = sin[k]; // positive sign for inverse FFT
          const even = start + i;
          const odd = even + half;
          const ro = re[odd];
          const io = im[odd];
          const tr = wr * ro - wi * io;
          const ti = wr * io + wi * ro;
          re[odd] = re[even] - tr;
          im[odd] = im[even] - ti;
          re[even] += tr;
          im[even] += ti;
        }
      }
    }
    for (let i = 0; i < N; i++) {
      out[i] = re[i] * scale;
    }
  }

  /**
   * Zero-GC synthetic pre/post dual-FFT showcase telemetry reflecting live EQ, GEQ10,
   * PEQ4, AutoEQ, DBFB, DSEE, Soundfield decorrelation, and exact A/B Dry bypass flatness.
   */
  synthesizeTransferShowcaseTelemetry(dspState = null, timeSec = 0) {
    const s = this._ensureTransferSynth();
    const { N, bins, freqs, gainDb, phaseDeg, coherence, floatDbPre, floatDbPost, timePre, timePost, reX, imX, reY, imY, basePhi } = s;
    const ds = dspState && typeof dspState === 'object' ? dspState : null;
    const sr = Math.max(8000, Number(ds?.sampleRate) || this.ctx.sampleRate || 48000);
    const t = Number.isFinite(Number(timeSec)) ? Number(timeSec) : 0;

    for (let k = 0; k < bins; k++) {
      freqs[k] = k === 0 ? 1 : (k * sr) / N;
    }

    const abDry = Boolean(ds?.abDry ?? ds?.masterBypass ?? this.masterBypass);
    const evalOpts = this._transferEvalOpts;
    evalOpts.sampleRate = sr;
    evalOpts.abDry = abDry;
    evalOpts.eqBypass = ds?.eqBypass !== undefined ? Boolean(ds.eqBypass) : this.eqBypass;
    evalOpts.calBypass = ds?.calBypass !== undefined ? Boolean(ds.calBypass) : this._autoEqBypass;
    evalOpts.eqGains = ds?.eqGains || this.eqGains;
    evalOpts.eqFreqs = ds?.eqFreqs || this.eqFreqs;
    evalOpts.eqQs = ds?.eqQs || this.eqQs;
    evalOpts.graphicEq10 = ds?.graphicEq10 || this.graphicEq10;
    evalOpts.parametricEq4 = ds?.parametricEq4 || this.parametricEq4;
    evalOpts.calProfile = ds?.calProfile !== undefined ? ds.calProfile : (ds?.calEqProfile !== undefined ? ds.calEqProfile : this._autoEqProfile);
    evalOpts.dbfb = ds?.dbfb !== undefined ? Boolean(ds.dbfb) : this.dbfbEnabled;
    evalOpts.dbfbFreq = Number.isFinite(Number(ds?.dbfbFreq)) ? Number(ds.dbfbFreq) : this.dbfbFreq;
    evalOpts.dsee = ds?.dsee !== undefined ? Boolean(ds.dsee) : this.dseeEnabled;
    evalOpts.soundfield = ds?.soundfield !== undefined ? ds.soundfield : this._getNormalizedSoundfieldMode();
    evalOpts.soundfieldMix = Number.isFinite(Number(ds?.sfMix ?? ds?.soundfieldMix)) ? Number(ds?.sfMix ?? ds?.soundfieldMix) : this.soundfieldMix;
    evalOpts.decayScale = Number.isFinite(Number(ds?.decayScale)) ? Number(ds.decayScale) : this.decayScale;
    evalOpts.hfDamping = Number.isFinite(Number(ds?.hfDamping)) ? Number(ds.hfDamping) : this.hfDamping;

    if (this.inlineDsp?.evaluateAnalyticalTransferSpectrum) {
      this.inlineDsp.evaluateAnalyticalTransferSpectrum(freqs, gainDb, phaseDeg, coherence, evalOpts);
    } else {
      gainDb.fill(0);
      phaseDeg.fill(0);
      coherence.fill(1);
    }

    reX[0] = 0; imX[0] = 0;
    reY[0] = 0; imY[0] = 0;
    reX[bins] = 0; imX[bins] = 0;
    reY[bins] = 0; imY[bins] = 0;
    floatDbPre[0] = -96;
    floatDbPost[0] = -96;

    const degToRad = Math.PI / 180;
    const invLogBase = 20 / Math.LN10;
    for (let k = 1; k < bins; k++) {
      const f = freqs[k];
      // Broadband pink (-3 dB/oct) excitation anchored ~-22 dBFS @ 100 Hz with gentle temporal breathing
      const pulse = 1 + 0.08 * Math.sin(t * 2.1 + k * 0.07) + 0.04 * Math.cos(t * 0.85 - k * 0.025);
      const mag = 0.085 * Math.sqrt(100 / Math.max(20, f)) * pulse;
      const phi = basePhi[k] + t * (0.6 + (k % 7) * 0.13);
      const xr = mag * Math.cos(phi);
      const xi = mag * Math.sin(phi);
      const mk = N - k;

      reX[k] = xr;
      imX[k] = xi;
      reX[mk] = xr;
      imX[mk] = -xi;
      floatDbPre[k] = Math.max(-96, Math.log(Math.max(1e-7, mag)) * invLogBase);

      if (abDry) {
        reY[k] = xr;
        imY[k] = xi;
        reY[mk] = xr;
        imY[mk] = -xi;
        floatDbPost[k] = floatDbPre[k];
      } else {
        const gLin = Math.pow(10, gainDb[k] / 20);
        const ph = phaseDeg[k] * degToRad;
        const c = coherence[k] < 0 ? 0 : (coherence[k] > 1 ? 1 : coherence[k]);
        const sc = Math.sqrt(c);
        const sd = Math.sqrt(1 - c);
        const hr = gLin * Math.cos(ph) * sc;
        const hi = gLin * Math.sin(ph) * sc;
        const phiOrth = phi + Math.PI * 0.5 + 2.399963229728653 * k + t * 1.9;
        const dMag = gLin * sd * mag;
        const yr = (xr * hr - xi * hi) + dMag * Math.cos(phiOrth);
        const yi = (xr * hi + xi * hr) + dMag * Math.sin(phiOrth);
        reY[k] = yr;
        imY[k] = yi;
        reY[mk] = yr;
        imY[mk] = -yi;
        const postMag = Math.hypot(yr, yi);
        floatDbPost[k] = Math.max(-96, Math.log(Math.max(1e-7, postMag)) * invLogBase);
      }
    }

    // Scale inverse FFT so time-domain waveforms sit cleanly inside [-0.9, +0.9]
    const ifftScale = 0.085;
    this._ifftRealInto(reX, imX, timePre, s, ifftScale);
    this._ifftRealInto(reY, imY, timePost, s, ifftScale);

    const res = this._transferResult;
    res.floatDbPre = floatDbPre;
    res.floatDbPost = floatDbPost;
    res.timePre = timePre;
    res.timePost = timePost;
    res.transferSampleRate = sr;
    res.transferLookaheadSamples = 0;
    res.masterBypass = abDry;
    res.soundfield = abDry ? 'off' : evalOpts.soundfield;
    res.sfMix = abDry ? 0 : evalOpts.soundfieldMix;
    res.gainDb = gainDb;
    res.phaseDeg = phaseDeg;
    res.coherence = coherence;
    return res;
  }

  loadCustomIrArrayBuffer(arrayBuffer, name = 'Custom IR') {
    const ir = parseCustomIrBuffer(arrayBuffer, {
      targetSampleRate: this.ctx.sampleRate || 48000,
      name,
    });
    const meta = this.inlineDsp.setCustomImpulse(ir, { name: ir.name || name });
    this._customIrVersion++;
    this._clearCustomIrCache();
    this.setSoundfield('custom');
    this.onChange();
    return meta;
  }

  clearCustomIr() {
    this.inlineDsp?.clearCustomImpulse();
    this._customIrVersion++;
    this._clearCustomIrCache();
    if (this.soundfieldMode === 'custom') {
      this.setSoundfield('off');
    }
    this.onChange();
    return null;
  }

  getCustomIrMeta() {
    return this.inlineDsp?.getCustomImpulseMeta() || null;
  }

  applyAutoEqProfile(textOrProfile, name = 'AutoEQ Profile') {
    const profile = typeof textOrProfile === 'string'
      ? parseAutoEqText(textOrProfile, { name })
      : textOrProfile;
    if (!profile || profile.ok === false || !Array.isArray(profile.filters) || profile.filters.length === 0) {
      return profile && typeof profile === 'object'
        ? profile
        : { ok: false, error: 'Invalid AutoEQ profile.', filters: [], graphicEq10: Array(10).fill(0), preampDb: 0 };
    }
    this._autoEqProfile = profile;
    this.inlineDsp?.setCalibrationProfile(profile);
    this._postMastering({
      calibrationProfile: profile,
      calibrationBypass: this._autoEqBypass,
    });
    this.onChange();
    return profile;
  }

  clearAutoEqProfile() {
    this._autoEqProfile = null;
    this.inlineDsp?.clearCalibrationProfile();
    this._postMastering({ clearCalibration: true });
    this.onChange();
    return null;
  }

  setCalibrationBypass(on) {
    this._autoEqBypass = Boolean(on);
    this.inlineDsp?.setCalibrationBypass(this._autoEqBypass);
    this._postMastering({ calibrationBypass: this._autoEqBypass });
    this.onChange();
    return this._autoEqBypass;
  }

  getAutoEqState() {
    return {
      active: Boolean(this._autoEqProfile),
      bypass: this._autoEqBypass,
      profile: this._autoEqProfile,
      name: this._autoEqProfile?.name || '',
      format: this._autoEqProfile?.format || '',
      preampDb: this._autoEqProfile?.preampDb ?? 0,
      summary: this._autoEqProfile?.summary || '',
      bandCount: this._autoEqProfile?.filters?.length ?? 0,
    };
  }

  getCqtLatch() {
    return this._cqtHandle?.latch || null;
  }

  onCqtLatchReady(cb) {
    if (typeof cb !== 'function') return () => {};
    this._cqtListeners.add(cb);
    if (this._cqtHandle?.latch) {
      try { cb(this._cqtHandle.latch); } catch {}
    }
    return () => this._cqtListeners.delete(cb);
  }

  setDynamicEqEnabled(on) {
    this._dynEqEnabled = Boolean(on);
    this.inlineDsp?.setDynamicEqEnabled?.(this._dynEqEnabled);
    this._postMastering({ dynEqEnabled: this._dynEqEnabled });
    this.onChange();
    return this._dynEqEnabled;
  }

  setDynamicEqBand(idx, cfg) {
    const i = Number(idx);
    if (!Number.isInteger(i) || i < 0 || i >= 3 || !cfg || typeof cfg !== 'object') {
      return this.getDynamicEqState();
    }
    const prev = this._dynEqBands[i] || { ...DYNAMIC_EQ_DEFAULT_BANDS[i] };
    const next = { ...prev, ...cfg };
    this._dynEqBands[i] = next;
    this.inlineDsp?.setDynamicEqBand?.(i, next);
    this._postMastering({ dynEqBand: { index: i, band: next } });
    this.onChange();
    return this.getDynamicEqState();
  }

  setDynamicEqBands(bands) {
    if (Array.isArray(bands)) {
      for (let i = 0; i < Math.min(3, bands.length); i++) {
        if (bands[i] && typeof bands[i] === 'object') {
          this._dynEqBands[i] = { ...DYNAMIC_EQ_DEFAULT_BANDS[i], ...this._dynEqBands[i], ...bands[i] };
        }
      }
      this.inlineDsp?.setDynamicEqBands?.(this._dynEqBands);
      this._postMastering({ dynEqBands: this._dynEqBands });
      this.onChange();
    }
    return this.getDynamicEqState();
  }

  getDynamicEqState() {
    return {
      enabled: Boolean(this._dynEqEnabled),
      bands: this._dynEqBands.map((b) => ({ ...b })),
    };
  }

  applyRoomEqProfile(textOrProfile, name = 'Room EQ Profile') {
    const sr = this.ctx?.sampleRate || 48000;
    const profile = typeof textOrProfile === 'string'
      ? parseRoomEqProfile(textOrProfile, { name, sampleRate: sr })
      : textOrProfile;
    if (!profile || profile.ok === false || !Array.isArray(profile.filters) || profile.filters.length === 0) {
      return profile && typeof profile === 'object'
        ? profile
        : { ok: false, error: 'Invalid Room EQ profile.', filters: [], preampDb: 0 };
    }
    this._roomEqProfile = profile;
    this.inlineDsp?.setRoomEqProfile?.(profile);
    this._postMastering({ roomEqProfile: profile, roomEqBypass: this._roomEqBypass });
    this.onChange();
    return profile;
  }

  clearRoomEqProfile() {
    this._roomEqProfile = null;
    this.inlineDsp?.clearRoomEqProfile?.();
    this._postMastering({ clearRoomEq: true });
    this.onChange();
    return null;
  }

  setRoomEqBypass(on) {
    this._roomEqBypass = Boolean(on);
    this.inlineDsp?.setRoomEqBypass?.(this._roomEqBypass);
    this._postMastering({ roomEqBypass: this._roomEqBypass });
    this.onChange();
    return this._roomEqBypass;
  }

  getRoomEqState() {
    const p = this._roomEqProfile;
    return {
      active: Boolean(p),
      bypass: Boolean(this._roomEqBypass),
      profile: p || null,
      name: p?.name || '',
      format: p?.format || '',
      preampDb: p?.preampDb ?? 0,
      summary: p?.summary || '',
      bandCount: p?.filters?.length ?? 0,
    };
  }

  bindActiveCalibrationToSink(sinkId, sinkLabel = '') {
    const id = typeof sinkId === 'string' && sinkId.trim() ? sinkId.trim() : (this.outputSinkId || 'default');
    return bindCalibrationToSink(id, {
      autoEqId: this._autoEqProfile?.id || '',
      autoEqProfile: this._autoEqProfile || null,
      roomEqProfile: this._roomEqProfile || null,
      crossfeedMode: this.crossfeedMode || 'off',
      dynEqState: this.getDynamicEqState(),
      label: sinkLabel || this.outputSinkLabel || id,
      updatedAt: new Date().toISOString(),
    });
  }

  getCalibrationForSink(sinkId, sinkLabel = '') {
    return getCalibrationForSink(sinkId, sinkLabel);
  }

  attachDeviceChangeMonitor(onDeviceChange) {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices) return () => {};
    if (this._deviceChangeCleanup) this._deviceChangeCleanup();
    const handler = async () => {
      try {
        const outputs = await this.listAudioOutputs();
        if (typeof onDeviceChange === 'function') onDeviceChange(outputs);
      } catch {}
    };
    if (typeof navigator.mediaDevices.addEventListener === 'function') {
      navigator.mediaDevices.addEventListener('devicechange', handler);
      this._deviceChangeCleanup = () => {
        try { navigator.mediaDevices.removeEventListener('devicechange', handler); } catch {}
      };
    } else {
      const prev = navigator.mediaDevices.ondevicechange;
      navigator.mediaDevices.ondevicechange = handler;
      this._deviceChangeCleanup = () => {
        if (navigator.mediaDevices.ondevicechange === handler) {
          navigator.mediaDevices.ondevicechange = prev || null;
        }
      };
    }
    return this._deviceChangeCleanup;
  }

  _assignSlotBuffers(slot, bundle) {
    if (!slot || !bundle) return;
    if (this.sfInSplit) {
      slot.cLL.buffer = bundle.ll;
      slot.cLR.buffer = bundle.lr;
      slot.cRL.buffer = bundle.rl;
      slot.cRR.buffer = bundle.rr;
    } else {
      slot.cLL.buffer = bundle.stereo;
    }
  }

  _applySoundfieldVoicing(modeId) {
    const mode = normalizeSoundfieldMode(modeId);
    if (mode === 'custom') {
      this._setParam(this.sfPreDelay.delayTime, 0, 0.025);
      this._setParam(this.sfToneHP.frequency, 20, 0.025);
      this._setParam(this.sfToneLP.frequency, 20000, 0.025);
      return;
    }
    const p = SOUNDFIELD_ACOUSTIC_PROFILES[mode] || SOUNDFIELD_ACOUSTIC_PROFILES.hall;
    const preMs = this.preDelayMs !== null ? this.preDelayMs : (p.preDelayMs * this.decayScale);
    this._setParam(this.sfPreDelay.delayTime, Math.min(0.18, Math.max(0, preMs * 0.001)), 0.025);
    this._setParam(this.sfToneHP.frequency, p.hpHz, 0.025);
    const dampScale = 1.38 - this.hfDamping * 0.78;
    this._setParam(this.sfToneLP.frequency, Math.max(1800, Math.min(18000, p.lpHz * dampScale)), 0.025);
  }

  setAcousticParams(params = {}) {
    const prevMode = this.soundfieldMode;
    if (params.decayScale !== undefined && Number.isFinite(Number(params.decayScale))) {
      this.decayScale = Math.max(0.4, Math.min(1.6, Number(params.decayScale)));
      this.roomSize = Math.max(0, Math.min(1, (this.decayScale - 0.65) / 0.70));
    }
    if (params.preDelayMs !== undefined) {
      if (params.preDelayMs === null || params.preDelayMs === '') {
        this.preDelayMs = null;
      } else if (Number.isFinite(Number(params.preDelayMs))) {
        this.preDelayMs = Math.max(0, Math.min(160, Number(params.preDelayMs)));
      }
    }
    if (params.earlyLateBalance !== undefined && Number.isFinite(Number(params.earlyLateBalance))) {
      this.earlyLateBalance = Math.max(0, Math.min(1, Number(params.earlyLateBalance)));
    }
    if (params.hfDamping !== undefined && Number.isFinite(Number(params.hfDamping))) {
      this.hfDamping = Math.max(0, Math.min(1, Number(params.hfDamping)));
    }
    if (params.wetMix !== undefined && Number.isFinite(Number(params.wetMix))) {
      this.setSoundfieldMix(params.wetMix);
    }
    if (params.stereoWidth !== undefined && Number.isFinite(Number(params.stereoWidth))) {
      this.setStereoWidth(params.stereoWidth);
    }

    this.inlineDsp?.setAcousticParams({
      decayScale: this.decayScale,
      preDelayMs: this.preDelayMs,
      earlyLateBalance: this.earlyLateBalance,
      hfDamping: this.hfDamping,
      wetMix: this.soundfieldMix,
      stereoWidth: this.stereoWidth,
    });

    const normPrev = normalizeSoundfieldMode(prevMode);
    if (normPrev !== 'off' && normPrev !== 'custom' && !this.masterBypass) {
      this._postAcousticReverb(this._buildAcousticWorkletPayload());
    }
    return {
      decayScale: this.decayScale,
      preDelayMs: this.preDelayMs,
      earlyLateBalance: this.earlyLateBalance,
      hfDamping: this.hfDamping,
      wetMix: this.soundfieldMix,
      stereoWidth: this.stereoWidth,
    };
  }

  setRoomSize(norm) {
    const n = Number(norm);
    this.roomSize = Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0.5));
    this.decayScale = 0.65 + this.roomSize * 0.70;
    this.inlineDsp?.setRoomSize(this.roomSize);
    const normMode = normalizeSoundfieldMode(this.soundfieldMode);
    if (normMode !== 'off' && normMode !== 'custom' && !this.masterBypass) {
      this._postAcousticReverb({ roomSize: this.roomSize, decayScale: this.decayScale });
    }
    return this.roomSize;
  }

  setSoundfield(modeId, opts = {}) {
    const norm = normalizeSoundfieldMode(modeId);
    const meta = SOUNDFIELD_MODES.find((m) => m.id === norm) || SOUNDFIELD_MODES[0];
    this.soundfieldMode = norm === 'off' ? 'bypass' : norm;

    const isRoom = norm !== 'off' && norm !== 'custom';
    const p = SOUNDFIELD_ACOUSTIC_PROFILES[norm];
    if (isRoom) {
      if (p && this.preDelayMs === null) {
        this.earlyLateBalance = p.earlyLateDefault ?? this.earlyLateBalance;
        this.hfDamping = p.hfDampingDefault ?? this.hfDamping;
      }
      if (opts?.preserveMix !== true && ACOUSTIC_ROOM_MIX_DEFAULTS[norm] !== undefined) {
        this.soundfieldMix = ACOUSTIC_ROOM_MIX_DEFAULTS[norm];
        this.inlineDsp?.setSoundfieldMix(this.soundfieldMix);
      }
    }
    this.inlineDsp?.setSoundfield(norm);

    const missingCustom = norm === 'custom' && !this.inlineDsp?.getCustomImpulseMeta();
    if (norm === 'off' || missingCustom || (norm !== 'custom' && meta.code === 0) || this.masterBypass) {
      this._detachCustomConvolverBus();
      this._detachAcousticReverbBus();
      this._setGainImmediate(this.sfWetGain.gain, 0.0);
      this._setGainImmediate(this.sfDryGain.gain, 1.0);
      this._postAcousticReverb(this._buildAcousticWorkletPayload({ mode: 'off', mix: 0 }));
      return this.soundfieldMode;
    }

    this._syncSoundfieldBusRouting();
    return this.soundfieldMode;
  }

  setSoundfieldMix(mix) {
    const n = Number(mix);
    this.soundfieldMix = Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
    this.inlineDsp?.setSoundfieldMix(this.soundfieldMix);
    const norm = normalizeSoundfieldMode(this.soundfieldMode);
    if (norm === 'custom' && !this.masterBypass) {
      this._applySoundfieldMix();
    } else if (norm !== 'off' && norm !== 'custom' && !this.masterBypass) {
      this._postAcousticReverb({ mix: this.soundfieldMix });
    }
    return this.soundfieldMix;
  }

  _applySoundfieldMix() {
    const w = this.soundfieldMix;
    const dry = Math.cos(w * Math.PI * 0.36);
    const wet = Math.sin(w * Math.PI * 0.5) * 1.18;
    this._setParam(this.sfDryGain.gain, dry, 0.025);
    this._setParam(this.sfWetGain.gain, wet, 0.025);
  }

  /* -------- Seamless A-B Track Loop -------- */
  toggleABLoop() {
    if (this.kind !== 'file') return 'off';
    const cur = this._refModeActive && this.referencePlayer?.loaded
      ? this.referencePlayer.getCurrentTime()
      : (this.audioEl ? (this.audioEl.currentTime || 0) : null);
    if (cur === null) return 'off';
    if (this.abPointA === null) {
      this.abPointA = cur;
      this.abPointB = null;
      return 'A';
    }
    if (this.abPointB === null) {
      if (cur > this.abPointA + 0.4) {
        this.abPointB = cur;
        return 'AB';
      }
      this.abPointA = cur;
      return 'A';
    }
    this.abPointA = null;
    this.abPointB = null;
    return 'off';
  }

  clearABLoop() {
    this.abPointA = null;
    this.abPointB = null;
  }

  setMonitorMode(mode) {
    this.monitorMode = mode;
    this._applyMonitorGains();
    return this.monitorMode;
  }

  setStereoWidth(width) {
    const n = Number(width);
    this.stereoWidth = Math.max(0, Math.min(1.8, Number.isFinite(n) ? n : 1.0));
    this.inlineDsp?.setStereoWidth(this.stereoWidth);
    this._postMastering({ stereoWidth: this.stereoWidth });
    this._applyMonitorGains();
    return this.stereoWidth;
  }

  _applyMonitorGains() {
    let ll = 1, rl = 0, lr = 0, rr = 1;
    if (this.monitorMode === 'mono' || this.monitorMode === 'mid') {
      ll = 0.5; rl = 0.5; lr = 0.5; rr = 0.5;
    } else if (this.monitorMode === 'side') {
      ll = 0.5; rl = -0.5; lr = -0.5; rr = 0.5;
    } else if (!this.masteringWorkletActive) {
      // Mid/Side Continuous Stereo Width Matrix (fallback when worklet is unavailable):
      const w = this.masterBypass ? 1.0 : this.stereoWidth;
      ll = 0.5 * (1 + w);
      rl = 0.5 * (1 - w);
      lr = 0.5 * (1 - w);
      rr = 0.5 * (1 + w);
    }
    this._setParam(this.gLL.gain, ll, 0.015);
    this._setParam(this.gRL.gain, rl, 0.015);
    this._setParam(this.gLR.gain, lr, 0.015);
    this._setParam(this.gRR.gain, rr, 0.015);
  }

  setCrossfeedMode(mode) {
    const next = normalizeCrossfeedMode(mode);
    this.crossfeedMode = next;
    this.inlineDsp?.setCrossfeedMode(next);
    this._postMastering({ crossfeedMode: next });
    this._applyCrossfeedNodes();
    this.onChange?.();
    return next;
  }

  getCrossfeedMode() {
    return this.crossfeedMode;
  }

  cycleCrossfeedMode() {
    const idx = CROSSFEED_MODES.indexOf(this.crossfeedMode);
    const next = CROSSFEED_MODES[(idx + 1) % CROSSFEED_MODES.length];
    return this.setCrossfeedMode(next);
  }

  _applyCrossfeedNodes() {
    if (!this.xfDryBypass || !this.xfWetOut) return;
    const useWebAudio = !this.masteringWorkletActive && !this.masterBypass && this.crossfeedMode !== 'off' && Boolean(this.xfSplit);
    if (!useWebAudio) {
      this._setParam(this.xfDryBypass.gain, 1.0, 0.015);
      this._setParam(this.xfWetOut.gain, 0.0, 0.015);
      if (this.xfNegGainL && this.xfNegGainR && this.xfCrossGainL && this.xfCrossGainR) {
        this._setParam(this.xfNegGainL.gain, 0.0, 0.015);
        this._setParam(this.xfNegGainR.gain, 0.0, 0.015);
        this._setParam(this.xfCrossGainL.gain, 0.0, 0.015);
        this._setParam(this.xfCrossGainR.gain, 0.0, 0.015);
      }
      return;
    }
    const is60 = this.crossfeedMode === 'monitors-60';
    const tau = is60 ? 0.000300 : 0.000260;
    const gCross = is60 ? 0.30 : 0.22;
    this._setParam(this.xfDelayL.delayTime, tau, 0.015);
    this._setParam(this.xfDelayR.delayTime, tau, 0.015);
    this._setParam(this.xfNegGainL.gain, -gCross, 0.015);
    this._setParam(this.xfNegGainR.gain, -gCross, 0.015);
    this._setParam(this.xfCrossGainL.gain, gCross, 0.015);
    this._setParam(this.xfCrossGainR.gain, gCross, 0.015);
    this._setParam(this.xfDryBypass.gain, 0.0, 0.015);
    this._setParam(this.xfWetOut.gain, 1.0, 0.015);
  }

  toggleFreeze() {
    if (!this.frozenActive) {
      this.frozenFloat.set(this.specSmooth);
      for (let i = 0; i < this.frozenFreq.length; i++) {
        this.frozenFreq[i] = (this.specSmooth[i] * 255 + 0.5) | 0;
      }
      this.frozenActive = true;
    } else {
      this.frozenActive = false;
    }
    return this.frozenActive;
  }

  isSpeakerOutputPermitted() {
    if (this.kind === 'file') return true;
    if (this.kind === 'synth') return !this.calibrationMuted;
    if (this.kind === 'system' && this._tabSuppressed === true) return true;
    if (
      this.kind === 'mic'
      && (this.dspBridgeActive || isVirtualCableCaptureDevice(this.activeCaptureLabel))
      && Boolean(this.outputSinkId)
      && validateOutputSinkForCapture({
        captureLabel: this.activeCaptureLabel || 'CABLE Output',
        sinkId: this.outputSinkId,
        sinkLabel: this.outputSinkLabel || '',
        bridgeActive: this.dspBridgeActive,
      }).allowed === true
      && this.inputMonitor === true
    ) {
      return true;
    }
    return false;
  }

  setCalibrationMuted(muted) {
    this.calibrationMuted = Boolean(muted);
    if (this.kind === 'synth') {
      this._setSpeakerOutput(!this.calibrationMuted);
    }
    this.onChange?.();
    return this.calibrationMuted;
  }

  getDspSafetyStatus() {
    const sfNorm = normalizeSoundfieldMode(this.soundfieldMode);
    const activeDsp = this.hasActiveDsp();
    const visualOnlyMuted = Boolean(this.visualOnlyMonitorMuted);
    const wetMix = (sfNorm !== 'off' && !this.masterBypass) ? this.soundfieldMix : 0;
    const wetDb = wetMix > 1e-4 ? (20 * Math.log10(wetMix)) : -Infinity;
    let status = 'source-direct';
    let label = 'SOURCE DIRECT';
    if (visualOnlyMuted) {
      status = 'visual-only';
      label = 'VISUAL-ONLY';
    } else if (activeDsp) {
      status = 'dsp-active';
      label = 'DSP ACTIVE';
    }
    return {
      status,
      label,
      visualOnlyMuted,
      speakerConnected: Boolean(this.speakerConnected),
      soundfieldMode: this.soundfieldMode,
      wetMix,
      wetDb,
      hasActiveDsp: activeDsp,
    };
  }

  _setSpeakerOutput(enabled) {
    const allow = Boolean(enabled) && this.isSpeakerOutputPermitted();
    if (allow && !this.speakerConnected) {
      const g = this.speakerGain.gain;
      const target = this._userVolume;
      if (this.ctx.state === 'running') {
        const now = this.ctx.currentTime;
        try {
          g.cancelScheduledValues(now);
          g.setValueAtTime(0.0, now);
          g.linearRampToValueAtTime(target, now + 0.40);
        } catch {
          g.value = target;
        }
      } else {
        try { g.cancelScheduledValues(0); } catch {}
        g.value = 0.0;
      }
      this.tapBus.connect(this.speakerGain);
      this.speakerGain.connect(this.ctx.destination);
      this.speakerConnected = true;
    } else if (!allow && this.speakerConnected) {
      try { this.tapBus.disconnect(this.speakerGain); } catch {}
      try { this.speakerGain.disconnect(this.ctx.destination); } catch {}
      this.speakerConnected = false;
    }
  }

  setInputMonitor(on) {
    const want = Boolean(on);
    if (!want) {
      this.inputMonitor = false;
      if (this.kind === 'system' && this._tabSuppressed === true) {
        this.visualOnlyMonitorMuted = false;
        this._setSpeakerOutput(true);
      } else if (this.kind === 'system' || this.kind === 'mic') {
        this.visualOnlyMonitorMuted = true;
        this._setSpeakerOutput(false);
      }
      return false;
    }

    if (this.kind === 'system') {
      if (this._tabSuppressed === true) {
        this.inputMonitor = true;
        this.visualOnlyMonitorMuted = false;
        this.safeMonitorBlockedReason = '';
        this._setSpeakerOutput(true);
        return true;
      }
      this.inputMonitor = false;
      this.visualOnlyMonitorMuted = true;
      this.safeMonitorBlockedReason = 'Visual-Only Analyzer Mode: Speaker monitor is muted to prevent double-monitoring / feedback.';
      this._setSpeakerOutput(false);
      this.onToast?.(this.safeMonitorBlockedReason);
      this.onChange?.();
      return false;
    }

    if (this.kind === 'mic') {
      const isVirtualInsert = this.dspBridgeActive || isVirtualCableCaptureDevice(this.activeCaptureLabel);
      const sinkAllowed = Boolean(this.outputSinkId) && validateOutputSinkForCapture({
        captureLabel: this.activeCaptureLabel || 'CABLE Output',
        sinkId: this.outputSinkId,
        sinkLabel: this.outputSinkLabel || '',
        bridgeActive: this.dspBridgeActive,
      }).allowed === true;
      if (isVirtualInsert && sinkAllowed) {
        this.inputMonitor = true;
        this.visualOnlyMonitorMuted = false;
        this.safeMonitorBlockedReason = '';
        this._setSpeakerOutput(true);
        return true;
      }
      this.inputMonitor = false;
      this.visualOnlyMonitorMuted = true;
      this.safeMonitorBlockedReason = 'Visual-Only Analyzer Mode: Speaker monitor is muted to prevent double-monitoring / feedback.';
      this._setSpeakerOutput(false);
      this.onToast?.(this.safeMonitorBlockedReason);
      this.onChange?.();
      return false;
    }

    this.inputMonitor = false;
    return false;
  }

  setLiveProcessTab(on) {
    this.liveProcessTab = !!on;
    return this.liveProcessTab;
  }

  async listAudioOutputs() {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return [];
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter((d) => d.kind === 'audiooutput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Audio Output ${idx + 1}`,
        }));
    } catch {
      return [];
    }
  }

  setOutputSink(sinkId) {
    return this.setOutputDevice(sinkId);
  }

  getMasteringState() {
    return {
      isoFreqs: ISO_GRAPHIC_FREQS,
      graphicEq10: [...this.graphicEq10],
      parametricEq4: this.parametricEq4.map((b) => ({ ...b })),
      dbfbEnabled: this.dbfbEnabled,
      dbfbFreq: this.dbfbFreq,
      dbfbAmount: this.dbfbAmount,
      dseeEnabled: this.dseeEnabled,
      stereoWidth: this.stereoWidth,
      crossfeedMode: this.crossfeedMode,
      limiterCeiling: this.limiterCeiling,
      masteringWorkletActive: this.masteringWorkletActive,
      gainReductionDb: this.masteringWorkletActive ? this._masteringWorkletGrDb : (this.limiter.reduction || 0),
      sampleRate: this.ctx.sampleRate || 48000,
    };
  }

  async setOutputDevice(sinkId) {
    const id = typeof sinkId === 'string' ? sinkId : '';
    let sinkLabel = '';
    if (id) {
      const outputs = await this.listAudioOutputs();
      const hit = outputs.find((d) => d.deviceId === id);
      sinkLabel = hit?.label || '';
    }
    if (this.dspBridgeActive || isVirtualCableCaptureDevice(this.activeCaptureLabel)) {
      const check = validateOutputSinkForCapture({
        captureLabel: this.activeCaptureLabel || 'CABLE Output',
        sinkId: id,
        sinkLabel,
        bridgeActive: this.dspBridgeActive,
      });
      if (!check.allowed) {
        this.safeMonitorBlockedReason = check.reason;
        this.onToast(check.reason);
        this.onChange();
        return false;
      }
    }
    if (typeof this.ctx.setSinkId === 'function') {
      try {
        await this.ctx.setSinkId(id);
        this.outputSinkId = id;
        this.outputSinkLabel = sinkLabel;
        if (!isVirtualCableCaptureDevice(this.activeCaptureLabel) || id) {
          this.safeMonitorBlockedReason = '';
        }
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  _cleanupLiveStream() {
    this._tabSuppressed = false;
    if (this._streamSinkEl) {
      try {
        this._streamSinkEl.pause();
        this._streamSinkEl.srcObject = null;
      } catch {}
    }
    if (this.activeStream) {
      try {
        this.activeStream.getTracks().forEach((t) => t.stop());
      } catch {}
      this.activeStream = null;
    }
  }

  _attachLiveStream(stream, kind, labelText) {
    const audioTracks = stream.getAudioTracks();
    const audioOnlyStream = new MediaStream(audioTracks);

    // Muted HTMLAudioElement sink ensures Chromium/Electron pumps real-time frames into WebAudio
    // MediaStreamAudioSourceNode even when speaker output is muted (Chromium Issue #933677).
    if (!this._streamSinkEl && typeof Audio !== 'undefined') {
      this._streamSinkEl = new Audio();
      this._streamSinkEl.muted = true;
      this._streamSinkEl.volume = 0;
      this._streamSinkEl.autoplay = true;
    }
    if (this._streamSinkEl) {
      try {
        this._streamSinkEl.srcObject = audioOnlyStream;
        this._streamSinkEl.play().catch(() => {});
      } catch {}
    }

    // If capturing a Browser Tab whose original tab output was muted via suppressLocalAudioPlayback,
    // automatically enable Sonora's live processed DSP speaker output with zero double-audio or feedback!
    const aSettings = audioTracks[0]?.getSettings?.() || {};
    const vSettings = stream.getVideoTracks()[0]?.getSettings?.() || {};
    this._tabSuppressed = vSettings.displaySurface === 'browser' && aSettings.suppressLocalAudioPlayback === true;

    this.activeStream = stream;
    this.streamPaused = false;
    if (this.inputGain) this._setParam(this.inputGain.gain, 1.0, 0.01);
    const src = this.ctx.createMediaStreamSource(audioOnlyStream);
    src.connect(this.inputGain);
    this.activeNode = src;
    this.kind = kind;
    this.subLabel = labelText;

    if (kind === 'system' && this._tabSuppressed === true) {
      this.visualOnlyMonitorMuted = false;
      this.safeMonitorBlockedReason = '';
      this._setSpeakerOutput(true);
    } else if (kind === 'mic' && (this.dspBridgeActive || isVirtualCableCaptureDevice(this.activeCaptureLabel))) {
      // Verified VB-Cable insert is gated on outputSinkId verification via setInputMonitor(true).
      const permitted = this.isSpeakerOutputPermitted();
      this.visualOnlyMonitorMuted = !permitted;
      this._setSpeakerOutput(permitted);
    } else {
      // All other live inputs (Mic, Stereo Mix, What U Hear, non-suppressed Desktop/WASAPI loopback)
      this.inputMonitor = false;
      this.visualOnlyMonitorMuted = true;
      this.safeMonitorBlockedReason = 'Visual-Only Analyzer Mode: Speaker monitor is muted to prevent double-monitoring / feedback.';
      this._setSpeakerOutput(false);
    }

    const primaryTrack = audioTracks[0];
    if (primaryTrack) {
      primaryTrack.addEventListener('ended', () => {
        if (this.activeStream === stream) {
          this.stopCurrent();
          this.onToast('Audio capture ended');
        }
      });
    }
  }

  stopCurrent({ silent = false } = {}) {
    this._stopSynth();
    this.clearABLoop();
    if (this.activeNode) {
      try { this.activeNode.disconnect(); } catch {}
      this.activeNode = null;
    }
    this._cleanupLiveStream();
    if (this.audioEl) {
      this.audioEl.pause();
    }
    if (this.referencePlayer?.playing || this._refModeActive) {
      this.referencePlayer?.stop?.();
    }
    this._refModeActive = false;
    this.trackMeta = null;
    this.label = '';
    if (this.dspBridgeActive) {
      this.dspBridgeActive = false;
      window.desktop?.stopDspBridge?.().catch(() => {});
    }
    this.streamPaused = false;
    this.inputMonitor = false;
    this.visualOnlyMonitorMuted = false;
    this.activeCaptureLabel = '';
    this.safeMonitorBlockedReason = '';
    if (this.inputGain) this._setParam(this.inputGain.gain, 1.0, 0.01);
    this._setSpeakerOutput(false);
    this.resetLoudness();
    this.kind = null;
    this.subLabel = '';
    this.captureTargetId = '';
    if (!silent) this.onChange();
  }

  /* ---------------- System / Application / Browser Tab Audio Capture ---------------- */
  async startSystem(opts = {}) {
    const isElectron = !!window.desktop?.isElectron;
    try {
      // Kick off AudioContext resume synchronously on the click gesture, await after media acquisition
      const ctxReady = this.ensureContext();
      let stream = null;

      if (isElectron) {
        try {
          await window.desktop.setCaptureTarget?.({
            sourceId: opts.sourceId || '',
            useSystemPicker: !!opts.useSystemPicker,
          });
        } catch {}

        // 1. Primary Electron 35 WASAPI loopback path (no sampleRate/channelCount constraints that reject synthetic loopback!)
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
          });
        } catch (err) {
          stream = null;
          if (opts.useSystemPicker) throw err;
        }

        // 2. Automatic fallback to classic Electron chromeMediaSource: 'desktop' loopback
        if ((!stream || !stream.getAudioTracks().length) && !opts.useSystemPicker) {
          if (stream) {
            try { stream.getTracks().forEach((t) => t.stop()); } catch {}
          }
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              mandatory: {
                chromeMediaSource: 'desktop',
              },
            },
            video: {
              mandatory: {
                chromeMediaSource: 'desktop',
                ...(opts.sourceId ? { chromeMediaSourceId: opts.sourceId } : {}),
                maxWidth: 320,
                maxHeight: 180,
                maxFrameRate: 5,
              },
            },
          });
        }
      } else {
        // Browser capture (Chrome, Edge, Brave, Opera, Firefox) — invoked synchronously on user gesture
        if (!navigator.mediaDevices?.getDisplayMedia) {
          this.onCaptureIssue('unsupported', opts);
          this.onToast('System/tab audio capture requires a Chromium browser or the Sonora desktop app');
          return false;
        }
        const preferredOpts = {
          video: opts.surface ? { displaySurface: opts.surface } : true,
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            suppressLocalAudioPlayback: !!(opts.surface === 'browser' && this.liveProcessTab),
          },
          preferCurrentTab: false,
          selfBrowserSurface: 'include',
          systemAudio: 'include',
          surfaceSwitching: 'include',
        };
        try {
          stream = await navigator.mediaDevices.getDisplayMedia(preferredOpts);
        } catch (err) {
          if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
            throw err;
          }
          // Fallback for browsers that reject newer hint fields
          stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        }
      }

      await ctxReady;

      if (!stream || !stream.getAudioTracks().length) {
        if (stream) {
          try { stream.getTracks().forEach((t) => t.stop()); } catch {}
        }
        this.onCaptureIssue('no-audio-track', opts);
        this.onToast('No audio track received — turn ON "Share tab/system audio" in the picker');
        return false;
      }

      const rawLabel = stream.getAudioTracks()[0]?.label || '';
      const cleanRaw = (!rawLabel || /^System Audio$/i.test(rawLabel) || /^loopback$/i.test(rawLabel))
        ? 'System Audio Loopback'
        : rawLabel;
      const chosenLabel = opts.sourceName
        ? `System · ${opts.sourceName}`
        : cleanRaw;

      this.stopCurrent({ silent: true });
      this.captureTargetId = opts.sourceId || '';
      this._attachLiveStream(stream, 'system', chosenLabel);
      this.onCaptureIssue(null, opts);
      this.onChange();
      if (!opts.silentToast) {
        this.onToast(`Capturing: ${this.subLabel}`);
      }
      return true;
    } catch (err) {
      const cancelled = err && (err.name === 'NotAllowedError' || err.name === 'AbortError');
      this.onCaptureIssue(cancelled ? 'cancelled' : 'error', { ...opts, error: err?.message || '' });
      if (!opts.silentToast) {
        this.onToast(cancelled ? 'Audio capture selection cancelled' : 'Could not start system audio — open Audio Input Hub for options');
      }
      return false;
    }
  }

  /* ---------------- Audio Inputs, Loopback Mixers, Virtual Cables & Microphones ---------------- */
  async listAudioInputs(requestPermission = false) {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return [];
      if (requestPermission && navigator.mediaDevices.getUserMedia) {
        try {
          const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
          probe.getTracks().forEach((t) => t.stop());
        } catch {}
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      const loopbackRe = /(stereo mix|what u hear|loopback|vb-audio|cable|voicemeeter|blackhole|soundflower|monitor of|virtual|wave out|mix)/i;
      const inputs = devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => {
          const label = d.label || `Audio Input ${idx + 1}`;
          return {
            deviceId: d.deviceId,
            groupId: d.groupId || '',
            label,
            unlocked: !!d.label,
            isLoopback: loopbackRe.test(label),
          };
        });
      // Sort loopback / virtual cables first so desktop routing devices are effortless to spot
      inputs.sort((a, b) => Number(b.isLoopback) - Number(a.isLoopback));
      return inputs;
    } catch {
      return [];
    }
  }

  async _acquireRawStereoStream(deviceId = '') {
    const strictAudio = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 2,
    };
    if (deviceId) strictAudio.deviceId = { exact: deviceId };
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: strictAudio });
    } catch (err) {
      if (err && (err.name === 'OverconstrainedError' || err.name === 'ConstraintNotSatisfiedError')) {
        const fallbackAudio = {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        };
        if (deviceId) fallbackAudio.deviceId = { exact: deviceId };
        return navigator.mediaDevices.getUserMedia({ audio: fallbackAudio });
      }
      throw err;
    }
  }

  async startMic(deviceId = '', customLabel = '') {
    try {
      const ctxReady = this.ensureContext();
      const stream = await this._acquireRawStereoStream(deviceId);
      await ctxReady;
      const trackLabel = customLabel || stream.getAudioTracks()[0]?.label || 'Audio Input';
      this.stopCurrent({ silent: true });
      this.activeCaptureLabel = trackLabel;
      this.safeMonitorBlockedReason = '';
      this._attachLiveStream(stream, 'mic', trackLabel);

      if (isVirtualCableCaptureDevice(trackLabel)) {
        const outputs = await this.listAudioOutputs();
        const safe = selectSafePhysicalOutputSink(outputs, {
          captureLabel: trackLabel,
          preferredSinkId: this.outputSinkId,
        });
        if (safe.safe && safe.sinkId) {
          const locked = await this.setOutputDevice(safe.sinkId);
          if (locked) {
            this.setInputMonitor(true);
            this.onToast(`Inline DSP monitoring ON → ${safe.label}`);
          } else {
            this.inputMonitor = false;
            this.visualOnlyMonitorMuted = true;
            this._setSpeakerOutput(false);
            this.safeMonitorBlockedReason = 'Could not lock safe physical speaker output — wet monitoring muted.';
            this.onToast(this.safeMonitorBlockedReason);
          }
        } else {
          this.inputMonitor = false;
          this.visualOnlyMonitorMuted = true;
          this._setSpeakerOutput(false);
          this.safeMonitorBlockedReason = safe.reason || 'Feedback Guard: Select physical speakers before monitoring virtual cable.';
          this.onToast(this.safeMonitorBlockedReason);
        }
      } else {
        this.onToast(`Live input: ${this.subLabel}`);
      }

      this.onCaptureIssue(null, {});
      this.onChange();
      return true;
    } catch {
      this.onToast('Audio input permission denied or device unavailable');
      return false;
    }
  }

  /* ---------------- Windows Live Chrome / System Virtual DSP Bridge ---------------- */
  async startDspBridge(physicalSinkId = '') {
    if (!window.desktop?.startDspBridge) {
      return {
        ok: false,
        code: 'DESKTOP_REQUIRED',
        error: 'Live Chrome / Windows DSP Bridge runs in the Sonora Windows desktop build.',
      };
    }

    // Query current Windows physical default BEFORE switching playback endpoint to CABLE Input
    let preferredName = '';
    try {
      const winOutputs = await window.desktop.listAudioOutputs?.();
      preferredName = winOutputs?.currentDefault?.Name || winOutputs?.previousDefaultName || '';
    } catch {}

    // Unlock WebAudio device labels and verify a safe non-virtual physical speaker sink FIRST
    const inputs = await this.listAudioInputs(true);
    const outputs = await this.listAudioOutputs();
    const safe = selectSafePhysicalOutputSink(outputs, {
      captureLabel: 'CABLE Output',
      preferredSinkId: physicalSinkId || this.outputSinkId,
      preferredName,
    });
    if (!safe.safe || !safe.sinkId) {
      this.safeMonitorBlockedReason = safe.reason || 'No safe non-virtual physical speakers available.';
      this.onChange();
      return {
        ok: false,
        code: 'NO_SAFE_PHYSICAL_SINK',
        error: this.safeMonitorBlockedReason,
      };
    }
    const sinkCheck = validateOutputSinkForCapture({
      captureLabel: 'CABLE Output',
      sinkId: safe.sinkId,
      sinkLabel: safe.label,
      bridgeActive: true,
    });
    if (!sinkCheck.allowed) {
      this.safeMonitorBlockedReason = sinkCheck.reason;
      this.onChange();
      return {
        ok: false,
        code: 'NO_SAFE_PHYSICAL_SINK',
        error: sinkCheck.reason,
      };
    }

    const locked = await this.setOutputDevice(safe.sinkId);
    if (!locked) {
      this.safeMonitorBlockedReason = 'Could not lock WebAudio output onto selected physical speakers.';
      this.onChange();
      return {
        ok: false,
        code: 'NO_SAFE_PHYSICAL_SINK',
        error: this.safeMonitorBlockedReason,
      };
    }

    const route = await window.desktop.startDspBridge();
    if (!route || !route.ok) {
      return route || { ok: false, error: 'Could not activate Windows virtual audio bridge.' };
    }

    const virtualRe = /(sonora dsp|sonora virtual|cable output|vb-audio|voicemeeter out)/i;
    const match = inputs.find((d) =>
      (route.virtualCaptureName && d.label.toLowerCase().includes(route.virtualCaptureName.toLowerCase().slice(0, 14)))
      || virtualRe.test(d.label)
    );
    if (!match) {
      await window.desktop.stopDspBridge().catch(() => {});
      return {
        ok: false,
        code: 'CAPTURE_NOT_FOUND',
        error: 'Virtual loopback capture endpoint was not found in Web Audio device list.',
      };
    }

    try {
      await this.ensureContext();
      const stream = await this._acquireRawStereoStream(match.deviceId);
      this.stopCurrent({ silent: true });
      this.activeCaptureLabel = match.label;
      this.dspBridgeActive = true;
      this.safeMonitorBlockedReason = '';
      this._attachLiveStream(stream, 'mic', `Chrome DSP Bridge · ${match.label}`);
      this.setInputMonitor(true);
      this.onChange();
      const baseMs = Math.round(((this.ctx.baseLatency || 0.008) + (this.ctx.outputLatency || 0.008)) * 1000);
      this.onToast(`Live Chrome DSP Bridge ON (~${baseMs} ms) → ${safe.label}`);
      return { ok: true, latencyMs: baseMs, captureLabel: match.label, sinkId: safe.sinkId, sinkLabel: safe.label, route };
    } catch {
      this.dspBridgeActive = false;
      await window.desktop.stopDspBridge().catch(() => {});
      return { ok: false, error: 'Could not open low-latency virtual capture stream.' };
    }
  }

  async stopDspBridge() {
    this.setInputMonitor(false);
    if (this.dspBridgeActive) {
      this.stopCurrent({ silent: true });
      this.dspBridgeActive = false;
    }
    let res = { ok: true, bridgeActive: false };
    if (window.desktop?.stopDspBridge) {
      res = await window.desktop.stopDspBridge().catch(() => ({ ok: true, bridgeActive: false }));
    }
    this.onChange();
    this.onToast('Live Chrome DSP Bridge OFF — Windows default playback output restored');
    return res;
  }

  /* ---------------- Local Files & Playlist Queue ---------------- */
  _syncReferenceTrackMeta() {
    if (!this.referencePlayer) return null;
    const st = this.referencePlayer.getState(this._refStateScratch);
    this.trackMeta = {
      title: st.title,
      artist: st.artist,
      album: st.album,
      displayTitle: st.displayTitle,
      format: st.format,
      sampleRate: st.sampleRate,
      bitDepth: st.bitDepth,
      channels: st.channels,
    };
    if (st.displayTitle) {
      this.label = st.displayTitle;
      this.subLabel = st.displayTitle;
    }
    return st;
  }

  _enrichQueueItemMetadataAsync(item, file) {
    if (!item || !file || typeof file.slice !== 'function' || typeof isSupportedAudioFile !== 'function') return;
    if (!isSupportedAudioFile(file)) return;
    const headLen = Math.min(Number(file.size) || 262144, 262144);
    const headBlob = file.slice(0, headLen);
    if (!headBlob || typeof headBlob.arrayBuffer !== 'function') return;
    headBlob.arrayBuffer()
      .then(async (buf) => {
        let meta = parseAudioFileMetadata(buf, file.name || item.fileName || '');
        if ((!meta.title || !meta.artist) && Number(file.size) > headLen) {
          try {
            const tailBlob = file.slice(file.size - 128, file.size);
            if (tailBlob && typeof tailBlob.arrayBuffer === 'function') {
              const tailBuf = await tailBlob.arrayBuffer();
              const tailMeta = parseAudioFileMetadata(tailBuf, file.name || item.fileName || '');
              if (!meta.title && tailMeta.title) meta.title = tailMeta.title;
              if (!meta.artist && tailMeta.artist) meta.artist = tailMeta.artist;
              if (!meta.album && tailMeta.album) meta.album = tailMeta.album;
              meta.displayTitle = (meta.artist && meta.title)
                ? `${meta.artist} — ${meta.title}`
                : (meta.title || meta.artist || meta.displayTitle);
            }
          } catch {}
        }
        item.title = meta.title;
        item.artist = meta.artist;
        item.album = meta.album;
        item.displayTitle = meta.displayTitle;
        item.format = meta.format;
        item.sampleRate = meta.sampleRate;
        item.bitDepth = meta.bitDepth;
        item.channels = meta.channels;
        if (meta.displayTitle) item.name = meta.displayTitle;
        const activeIdx = this.queue.indexOf(item);
        if (!this._refModeActive && this.kind === 'file' && activeIdx >= 0 && activeIdx === this.queueIndex) {
          this.trackMeta = meta;
          this.label = item.displayTitle || item.name;
          this.subLabel = this.label;
        }
        this.onChange?.();
      })
      .catch(() => {});
  }

  async loadReferenceTrack(fileOrBuffer, opts = {}) {
    await this.ensureContext();
    this._stopSynth();
    this.clearABLoop();
    this._cleanupLiveStream();
    if (this.audioEl) {
      try { this.audioEl.pause(); } catch {}
    }
    if (this.activeNode && this.activeNode !== this.audioElNode) {
      try { this.activeNode.disconnect(); } catch {}
      this.activeNode = null;
    }

    this.referencePlayer.setDestination(this.ctx, this.inputGain);
    const autoPlay = opts.autoPlay !== false;
    if (opts.loop !== undefined) this.referencePlayer.setLoop(opts.loop);
    if (opts.playbackRate !== undefined) this.referencePlayer.setPlaybackRate(opts.playbackRate);

    let state;
    if (fileOrBuffer && typeof fileOrBuffer.arrayBuffer === 'function') {
      state = await this.referencePlayer.loadFile(fileOrBuffer, {
        fileName: opts.fileName || fileOrBuffer.name || '',
        mimeType: opts.mimeType || fileOrBuffer.type || '',
        autoPlay,
      });
    } else if (fileOrBuffer instanceof ArrayBuffer || ArrayBuffer.isView(fileOrBuffer)) {
      state = await this.referencePlayer.loadArrayBuffer(fileOrBuffer, {
        fileName: opts.fileName || '',
        mimeType: opts.mimeType || '',
        autoPlay,
      });
    } else {
      throw new Error('loadReferenceTrack expects a File, Blob, ArrayBuffer, or TypedArray.');
    }

    this._refModeActive = true;
    this.kind = 'file';
    this.visualOnlyMonitorMuted = false;
    this.safeMonitorBlockedReason = '';
    this._setSpeakerOutput(true);
    this._syncReferenceTrackMeta();
    if (!this.subLabel && opts.fileName) {
      const fb = parseAudioFileMetadata(null, opts.fileName);
      this.label = fb.displayTitle;
      this.subLabel = fb.displayTitle;
    }
    this.onChange?.();
    this.onToast(this.subLabel || 'Reference Track Loaded');
    return {
      ...state,
      metadata: this.trackMeta,
    };
  }

  getReferenceTrackTitle() {
    if (this._refModeActive && this.referencePlayer?.loaded) {
      return this.referencePlayer.metadata.displayTitle || this.trackMeta?.displayTitle || this.subLabel || '';
    }
    if (this.trackMeta?.displayTitle) return this.trackMeta.displayTitle;
    if (this.kind === 'file' && this.queueIndex >= 0 && this.queue[this.queueIndex]) {
      const item = this.queue[this.queueIndex];
      return item.displayTitle || item.name || this.subLabel || '';
    }
    return this.subLabel || '';
  }

  getReferenceTrackState(outObj = null) {
    if (this._refModeActive && this.referencePlayer) {
      return this.referencePlayer.getState(outObj);
    }
    const target = outObj || {
      loaded: false,
      playing: false,
      loop: false,
      currentTime: 0,
      duration: 0,
      progress: 0,
      title: '',
      artist: '',
      album: '',
      displayTitle: '',
      format: '',
      sampleRate: 0,
      bitDepth: 0,
      channels: 0,
      waveformPeaks: null,
      queueLength: 0,
      queueIndex: -1,
      shuffle: false,
      repeatMode: 'off',
      loopA: null,
      loopB: null,
      abLoopActive: false,
    };
    const item = (this.kind === 'file' && this.queueIndex >= 0) ? this.queue[this.queueIndex] : null;
    const meta = this.trackMeta || item;
    const dur = (this.audioEl && Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0)
      ? this.audioEl.duration
      : 0;
    const cur = (this.audioEl && Number.isFinite(this.audioEl.currentTime) && this.audioEl.currentTime >= 0)
      ? Math.min(dur > 0 ? dur : this.audioEl.currentTime, this.audioEl.currentTime)
      : 0;
    target.loaded = Boolean(item && this.kind === 'file');
    target.playing = this.kind === 'file' && Boolean(this.audioEl && !this.audioEl.paused && !this.audioEl.ended);
    target.loop = this.loopMode === 'one';
    target.currentTime = cur;
    target.duration = dur;
    target.progress = dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0;
    target.title = meta?.title || '';
    target.artist = meta?.artist || '';
    target.album = meta?.album || '';
    target.displayTitle = meta?.displayTitle || item?.name || this.subLabel || '';
    target.format = meta?.format || '';
    target.sampleRate = meta?.sampleRate || 0;
    target.bitDepth = meta?.bitDepth || 0;
    target.channels = meta?.channels || 0;
    target.waveformPeaks = null;
    target.queueLength = this.queue.length;
    target.queueIndex = this.queueIndex;
    target.shuffle = false;
    target.repeatMode = this.loopMode === 'one' ? 'one' : (this.loopMode === 'all' ? 'all' : 'off');
    target.loopA = this.abPointA;
    target.loopB = this.abPointB;
    target.abLoopActive = this.abPointA !== null && this.abPointB !== null && this.abPointB > this.abPointA;
    return target;
  }

  async enqueueReferenceTracks(filesOrItems, opts = {}) {
    await this.ensureContext();
    this._stopSynth();
    this.clearABLoop();
    this._cleanupLiveStream();
    if (this.audioEl) {
      try { this.audioEl.pause(); } catch {}
    }
    if (this.activeNode && this.activeNode !== this.audioElNode) {
      try { this.activeNode.disconnect(); } catch {}
      this.activeNode = null;
    }
    this.referencePlayer.setDestination(this.ctx, this.inputGain);
    const snap = await this.referencePlayer.enqueueFiles(filesOrItems, opts);
    if (this.referencePlayer.loaded) {
      this._refModeActive = true;
      this.kind = 'file';
      this.visualOnlyMonitorMuted = false;
      this.safeMonitorBlockedReason = '';
      this._setSpeakerOutput(true);
      this._syncReferenceTrackMeta();
    }
    this.onChange?.();
    return snap;
  }

  async nextReferenceTrack(opts = {}) {
    if (!this.referencePlayer) return null;
    await this.ensureContext();
    this.referencePlayer.setDestination(this.ctx, this.inputGain);
    const st = await this.referencePlayer.next(opts);
    if (this.referencePlayer.loaded) {
      this._refModeActive = true;
      this.kind = 'file';
      this.visualOnlyMonitorMuted = false;
      this.safeMonitorBlockedReason = '';
      this._setSpeakerOutput(true);
      this._syncReferenceTrackMeta();
    }
    this.onChange?.();
    return st;
  }

  async prevReferenceTrack(opts = {}) {
    if (!this.referencePlayer) return null;
    await this.ensureContext();
    this.referencePlayer.setDestination(this.ctx, this.inputGain);
    const st = await this.referencePlayer.prev(opts);
    if (this.referencePlayer.loaded) {
      this._refModeActive = true;
      this.kind = 'file';
      this.visualOnlyMonitorMuted = false;
      this.safeMonitorBlockedReason = '';
      this._setSpeakerOutput(true);
      this._syncReferenceTrackMeta();
    }
    this.onChange?.();
    return st;
  }

  async jumpToReferenceTrack(index, opts = {}) {
    if (!this.referencePlayer) return null;
    await this.ensureContext();
    this.referencePlayer.setDestination(this.ctx, this.inputGain);
    const st = await this.referencePlayer.jumpTo(index, opts);
    if (this.referencePlayer.loaded) {
      this._refModeActive = true;
      this.kind = 'file';
      this.visualOnlyMonitorMuted = false;
      this.safeMonitorBlockedReason = '';
      this._setSpeakerOutput(true);
      this._syncReferenceTrackMeta();
    }
    this.onChange?.();
    return st;
  }

  removeReferenceTrack(indexOrId) {
    if (!this.referencePlayer) return null;
    const snap = this.referencePlayer.removeTrack(indexOrId);
    if (this._refModeActive && !this.referencePlayer.loaded) {
      this._refModeActive = false;
      this.trackMeta = null;
      this.label = '';
      if (this.kind === 'file') {
        this.kind = null;
        this.subLabel = '';
      }
    } else if (this._refModeActive) {
      this._syncReferenceTrackMeta();
    }
    this.onChange?.();
    return snap;
  }

  setReferenceShuffle(enabled) {
    return this.referencePlayer?.setShuffle(enabled) ?? false;
  }

  setReferenceRepeatMode(mode) {
    return this.referencePlayer?.setRepeatMode(mode) ?? 'off';
  }

  setReferenceLoopA(timeSec) {
    return this.referencePlayer?.setLoopA(timeSec) ?? { loopA: null, loopB: null, abLoopActive: false };
  }

  setReferenceLoopB(timeSec) {
    return this.referencePlayer?.setLoopB(timeSec) ?? { loopA: null, loopB: null, abLoopActive: false };
  }

  clearReferenceABLoop() {
    this.abPointA = null;
    this.abPointB = null;
    return this.referencePlayer?.clearABLoop() ?? { loopA: null, loopB: null, abLoopActive: false };
  }

  getReferenceQueue() {
    return this.referencePlayer?.getQueueSnapshot() ?? {
      items: [],
      queueIndex: -1,
      queueLength: 0,
      shuffle: false,
      repeatMode: 'off',
    };
  }

  addFiles(fileList, autoPlay = true) {
    const added = [];
    const hasObjectUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
    for (const file of Array.from(fileList || [])) {
      if (!file) continue;
      const initialMeta = parseAudioFileMetadata(null, file.name || '');
      const fallbackName = String(file.name || '').replace(/\.[^.]+$/, '');
      const displayName = initialMeta.displayTitle || fallbackName;
      const item = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: displayName,
        fileName: file.name || '',
        url: hasObjectUrl ? URL.createObjectURL(file) : '',
        file,
        title: initialMeta.title,
        artist: initialMeta.artist,
        album: initialMeta.album,
        displayTitle: displayName,
        format: initialMeta.format,
        sampleRate: initialMeta.sampleRate,
        bitDepth: initialMeta.bitDepth,
        channels: initialMeta.channels,
      };
      this.queue.push(item);
      added.push(item);
      this._enrichQueueItemMetadataAsync(item, file);
    }
    if (!added.length) return;
    if (autoPlay && (this.kind !== 'file' || this.queueIndex < 0)) {
      this.playQueueIndex(this.queue.length - added.length);
    } else {
      this.onChange();
      this.onToast(`Added ${added.length} track${added.length > 1 ? 's' : ''} to queue`);
    }
  }

  removeQueueItem(index) {
    if (index < 0 || index >= this.queue.length) return;
    const [removed] = this.queue.splice(index, 1);
    if (removed?.url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(removed.url);
    }
    if (index === this.queueIndex) {
      if (this.queue.length) {
        this.playQueueIndex(Math.min(index, this.queue.length - 1));
      } else {
        this.queueIndex = -1;
        if (this.kind === 'file') this.stopCurrent();
      }
    } else if (index < this.queueIndex) {
      this.queueIndex -= 1;
    }
    this.onChange();
  }

  async playQueueIndex(index) {
    if (index < 0 || index >= this.queue.length) return;
    await this.ensureContext();
    this.clearABLoop();
    const item = this.queue[index];
    this.queueIndex = index;
    if (this._refModeActive) {
      this.referencePlayer?.stop?.();
      this._refModeActive = false;
    }

    if (this.kind !== 'file') {
      this._stopSynth();
      if (this.activeNode && this.activeNode !== this.audioElNode) {
        try { this.activeNode.disconnect(); } catch {}
      }
      this._cleanupLiveStream();
    }

    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.crossOrigin = 'anonymous';
      this.audioElNode = this.ctx.createMediaElementSource(this.audioEl);
      this.audioEl.addEventListener('ended', () => {
        if (this.loopMode === 'one') {
          this.audioEl.currentTime = 0;
          this.audioEl.play().catch(() => {});
        } else if (this.queueIndex + 1 < this.queue.length) {
          this.playQueueIndex(this.queueIndex + 1);
        } else if (this.loopMode === 'all' && this.queue.length > 0) {
          this.playQueueIndex(0);
        } else {
          this.onChange();
        }
      });
    }

    try { this.audioElNode.disconnect(); } catch {}
    this.audioElNode.connect(this.inputGain);
    this.activeNode = this.audioElNode;
    this.kind = 'file';
    this.visualOnlyMonitorMuted = false;
    this.safeMonitorBlockedReason = '';
    this._setSpeakerOutput(true);

    this.audioEl.src = item.url;
    this.audioEl.playbackRate = this.playbackRate;
    await this.audioEl.play().catch(() => {});
    this.trackMeta = {
      title: item.title || '',
      artist: item.artist || '',
      album: item.album || '',
      displayTitle: item.displayTitle || item.name,
      format: item.format || '',
      sampleRate: item.sampleRate || 0,
      bitDepth: item.bitDepth || 0,
      channels: item.channels || 0,
    };
    this.label = item.displayTitle || item.name;
    this.subLabel = this.label;
    this.onChange();
    this.onToast(this.subLabel);
  }

  nextTrack() {
    if (!this.queue.length) return;
    this.playQueueIndex((this.queueIndex + 1) % this.queue.length);
  }

  prevTrack() {
    if (!this.queue.length) return;
    if (this.audioEl && this.audioEl.currentTime > 3) {
      this.audioEl.currentTime = 0;
      return;
    }
    this.playQueueIndex((this.queueIndex - 1 + this.queue.length) % this.queue.length);
  }

  setPlaybackRate(rate) {
    this.playbackRate = rate;
    if (this.audioEl) this.audioEl.playbackRate = rate;
    this.referencePlayer?.setPlaybackRate?.(rate);
    this.onChange();
  }

  togglePlayPause() {
    if (this.kind === 'file' && this._refModeActive && this.referencePlayer?.loaded) {
      const wasPlaying = this.referencePlayer.playing;
      if (!wasPlaying) {
        this.ensureContext()
          .then(() => {
            this.referencePlayer.play();
            this.onChange();
          })
          .catch(() => this.onChange());
      } else {
        this.referencePlayer.pause();
        this.onChange();
      }
      return true;
    }
    if (this.kind === 'file' && this.audioEl) {
      if (this.audioEl.paused || this.audioEl.ended) {
        if (this.audioEl.ended) this.audioEl.currentTime = 0;
        this.ensureContext()
          .then(() => this.audioEl.play())
          .then(() => this.onChange())
          .catch(() => this.onChange());
      } else {
        this.audioEl.pause();
        this.onChange();
      }
      return true;
    }
    if (this.kind === 'synth') {
      if (this.synthPlaying) {
        if (this.activeCalibrationSignal) {
          this._lastCalibrationSignal = this.activeCalibrationSignal;
        }
        this._stopSynth();
        this.onChange();
        this.onToast('Test signal paused');
      } else if (this.synthMode === 'calibration') {
        this.startCalibrationSignal(this._lastCalibrationSignal).catch(() => this.onChange());
      } else {
        this.startSynth(this.synthMode).catch(() => this.onChange());
      }
      return true;
    }
    if (this.kind === 'system' || this.kind === 'mic') {
      this.streamPaused = !this.streamPaused;
      if (this.streamPaused) {
        if (this.inputGain) this._setParam(this.inputGain.gain, 0.0, 0.015);
        this.onToast('Live capture paused');
      } else {
        this.ensureContext().catch(() => {});
        if (this.inputGain) this._setParam(this.inputGain.gain, 1.0, 0.015);
        this.onToast('Live capture resumed');
      }
      this.onChange();
      return true;
    }
    return false;
  }

  isPlaying() {
    if (this.kind === 'file' && this._refModeActive && this.referencePlayer) {
      return Boolean(this.referencePlayer.playing);
    }
    if (this.kind === 'file' && this.audioEl) return !this.audioEl.paused && !this.audioEl.ended;
    if (this.kind === 'synth') return this.synthPlaying;
    if (this.kind === 'system' || this.kind === 'mic') return !this.streamPaused;
    return false;
  }

  /* ---------------- Built-in Acoustic Calibration Signal Generator ---------------- */
  async startCalibrationSignal(signalId = 'pink-20dbfs') {
    const mode = normalizeCalibrationSignal(signalId);
    const meta = CALIBRATION_SIGNALS.find((s) => s.id === mode) || CALIBRATION_SIGNALS[0];
    await this.ensureContext();
    this.stopCurrent({ silent: true });

    const buf = createCalibrationLoopAudioBuffer(this.ctx, mode, 6.0);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const calGain = this.ctx.createGain();
    calGain.gain.setValueAtTime(1.0, this.ctx.currentTime);
    src.connect(calGain);
    calGain.connect(this.inputGain);
    src.start(0);

    this.synthMode = 'calibration';
    this.synthPlaying = true;
    this.activeCalibrationSignal = mode;
    this._lastCalibrationSignal = mode;
    this.kind = 'synth';
    this.visualOnlyMonitorMuted = false;
    this.safeMonitorBlockedReason = '';
    this.subLabel = `Calibration · ${meta.label}`;
    this.activeNode = calGain;
    this.synthNodes.push(src, calGain);
    this._setSpeakerOutput(!this.calibrationMuted);
    this.onChange();
    this.onToast(this.subLabel);
    return mode;
  }

  stopCalibrationSignal() {
    if (!this.activeCalibrationSignal) return false;
    this._stopSynth();
    if (this.kind === 'synth') {
      this.activeNode = null;
      this.kind = null;
      this.subLabel = '';
      this._setSpeakerOutput(false);
    }
    this.onChange();
    return true;
  }

  getActiveCalibrationSignal() {
    return this.activeCalibrationSignal;
  }

  /* ---------------- Built-in Studio Soundscape & Reference Generator ---------------- */
  async startSynth(mode = this.synthMode) {
    await this.ensureContext();
    this.stopCurrent({ silent: true });
    this.synthMode = mode;
    this.synthPlaying = true;
    this.activeCalibrationSignal = null;
    this.kind = 'synth';
    this.visualOnlyMonitorMuted = false;
    this.safeMonitorBlockedReason = '';

    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.001, this.ctx.currentTime);
    master.gain.linearRampToValueAtTime(0.45, this.ctx.currentTime + 0.35);
    master.connect(this.inputGain);
    this.activeNode = master;
    this._setSpeakerOutput(!this.calibrationMuted);
    this.synthNodes.push(master);

    if (mode === 'nocturne') {
      this.subLabel = 'Nocturne · Ambient Synth';
      this._buildNocturneSynth(master);
    } else if (mode === 'focus') {
      this.subLabel = 'Warm Rain · Focus Noise';
      this._buildFocusNoise(master);
    } else if (mode === 'pink') {
      this.subLabel = 'Pink Noise · -3 dB/oct RTA';
      this._buildPinkNoise(master);
    } else if (mode === 'tone440') {
      this.subLabel = 'Reference Tone · A4 440 Hz';
      this._buildReferenceTone(master, 440);
    } else if (mode === 'tone1k') {
      this.subLabel = 'Reference Tone · 1.00 kHz';
      this._buildReferenceTone(master, 1000);
    } else if (mode === 'sweep') {
      this.subLabel = 'Sine Sweep · 24 Hz–16 kHz';
      this._buildLogSweep(master);
    } else if (mode === 'stereo') {
      this.subLabel = 'Stereo L / R Phase Check';
      this._buildStereoPing(master);
    }

    this.onChange();
    this.onToast(this.subLabel);
  }

  _stopSynth() {
    this.synthPlaying = false;
    this.activeCalibrationSignal = null;
    this.synthTimers.forEach((id) => clearInterval(id));
    this.synthTimers = [];
    this.synthNodes.forEach((n) => {
      try { if (typeof n.stop === 'function') n.stop(); } catch {}
      try { n.disconnect(); } catch {}
    });
    this.synthNodes = [];
  }

  _buildNocturneSynth(master) {
    const chords = [
      [174.61, 220.0, 261.63, 329.63, 392.0],
      [146.83, 220.0, 261.63, 329.63, 349.23],
      [116.54, 174.61, 220.0, 293.66, 349.23],
      [130.81, 196.0, 233.08, 293.66, 329.63],
    ];

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2100;
    filter.Q.value = 1.1;

    const delayL = this.ctx.createDelay(1.0);
    const delayR = this.ctx.createDelay(1.0);
    delayL.delayTime.value = 0.288;
    delayR.delayTime.value = 0.432;
    const fbL = this.ctx.createGain();
    const fbR = this.ctx.createGain();
    fbL.gain.value = 0.32;
    fbR.gain.value = 0.32;
    const merger = this.ctx.createChannelMerger(2);
    const wet = this.ctx.createGain();
    wet.gain.value = 0.34;

    filter.connect(master);
    filter.connect(delayL);
    filter.connect(delayR);
    delayL.connect(fbL); fbL.connect(delayR);
    delayR.connect(fbR); fbR.connect(delayL);
    delayL.connect(merger, 0, 0);
    delayR.connect(merger, 0, 1);
    merger.connect(wet);
    wet.connect(master);

    this.synthNodes.push(filter, delayL, delayR, fbL, fbR, merger, wet);

    let step = 0;
    const beatMs = 288;

    const triggerStep = () => {
      if (!this.synthPlaying || document.hidden) return;
      const now = this.ctx.currentTime;
      const chord = chords[Math.floor(step / 16) % chords.length];

      if (step % 16 === 0) {
        chord.forEach((freq, idx) => {
          const osc = this.ctx.createOscillator();
          const pan = this.ctx.createStereoPanner();
          const g = this.ctx.createGain();
          osc.type = idx === 0 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(freq, now);
          osc.detune.setValueAtTime((idx - 2) * 4.5, now);
          pan.pan.setValueAtTime(((idx / (chord.length - 1)) - 0.5) * 0.75, now);

          g.gain.setValueAtTime(0.0001, now);
          g.gain.linearRampToValueAtTime(idx === 0 ? 0.16 : 0.085, now + 0.8);
          g.gain.exponentialRampToValueAtTime(0.0008, now + 4.8);

          osc.connect(pan); pan.connect(g); g.connect(filter);
          osc.start(now);
          osc.stop(now + 4.9);
        });
      }

      if (step % 8 === 0 || step % 16 === 6 || step % 16 === 14) {
        const kick = this.ctx.createOscillator();
        const kg = this.ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(118, now);
        kick.frequency.exponentialRampToValueAtTime(42, now + 0.14);
        kg.gain.setValueAtTime(0.38, now);
        kg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        kick.connect(kg); kg.connect(master);
        kick.start(now);
        kick.stop(now + 0.36);
      }

      const arpNote = chord[(step * 2 + (step % 3)) % chord.length] * (step % 4 === 0 ? 4 : 2);
      if (step % 2 === 0 || step % 7 === 0) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const pan = this.ctx.createStereoPanner();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(arpNote, now);
        pan.pan.setValueAtTime(Math.sin(step * 0.7) * 0.65, now);

        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.09, now + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.72);

        osc.connect(g); g.connect(pan); pan.connect(filter);
        osc.start(now);
        osc.stop(now + 0.75);
      }

      if (step % 4 === 2) {
        const len = Math.floor(this.ctx.sampleRate * 0.05);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
        const ns = this.ctx.createBufferSource();
        ns.buffer = buf;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 6800;
        const ng = this.ctx.createGain();
        ng.gain.value = 0.085;
        ns.connect(hp); hp.connect(ng); ng.connect(master);
        ns.start(now);
      }
      step++;
    };

    triggerStep();
    this.synthTimers.push(setInterval(triggerStep, beatMs));
  }

  _buildPinkNoise(master) {
    // Paul Kellet precision -3dB/oct Pink Noise generator (standard Sony SEQ-333ES RTA calibration signal)
    const len = this.ctx.sampleRate * 4;
    const buf = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.045;
        b6 = w * 0.115926;
      }
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(master);
    src.start();
    this.synthNodes.push(src);
  }

  _buildFocusNoise(master) {
    const len = this.ctx.sampleRate * 4;
    const buf = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.032 * white) / 1.032;
        data[i] = lastOut * 2.4;
      }
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 950;

    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 0.09;
    lfoGain.gain.value = 320;
    lfo.connect(lfoGain);
    lfoGain.connect(lp.frequency);

    const gNoise = this.ctx.createGain();
    gNoise.gain.value = 0.55;
    src.connect(lp); lp.connect(gNoise); gNoise.connect(master);

    const oL = this.ctx.createOscillator();
    const oR = this.ctx.createOscillator();
    const pL = this.ctx.createStereoPanner();
    const pR = this.ctx.createStereoPanner();
    const gD = this.ctx.createGain();
    oL.frequency.value = 136.1;
    oR.frequency.value = 140.1;
    pL.pan.value = -0.6;
    pR.pan.value = 0.6;
    gD.gain.value = 0.045;
    oL.connect(pL); pL.connect(gD);
    oR.connect(pR); pR.connect(gD);
    gD.connect(master);

    src.start(); lfo.start(); oL.start(); oR.start();
    this.synthNodes.push(src, lp, lfo, lfoGain, gNoise, oL, oR, pL, pR, gD);
  }

  _buildReferenceTone(master, freq) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    g.gain.value = 0.35;
    osc.connect(g); g.connect(master);
    osc.start();
    this.synthNodes.push(osc, g);
  }

  _buildLogSweep(master) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    g.gain.value = 0.32;
    osc.connect(g); g.connect(master);
    const schedule = () => {
      const now = this.ctx.currentTime;
      osc.frequency.cancelScheduledValues(now);
      osc.frequency.setValueAtTime(24, now);
      osc.frequency.exponentialRampToValueAtTime(16000, now + 8.0);
    };
    osc.start();
    schedule();
    this.synthTimers.push(setInterval(schedule, 8200));
    this.synthNodes.push(osc, g);
  }

  _buildStereoPing(master) {
    let side = -1;
    const ping = () => {
      if (!this.synthPlaying) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const pan = this.ctx.createStereoPanner();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = side < 0 ? 330 : 495;
      pan.pan.value = side;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.32, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc.connect(pan); pan.connect(g); g.connect(master);
      osc.start(now); osc.stop(now + 0.58);
      side *= -1;
    };
    ping();
    this.synthTimers.push(setInterval(ping, 750));
  }

  /* ---------------- Zero-Allocation Real-Time DSP Telemetry ---------------- */
  resetPeakHold() {
    this.peakHoldL = -96;
    this.peakHoldR = -96;
    this.truePeak = -96;
  }

  resetLoudness() {
    this.lufsM = -120;
    this.lufsS = -120;
    this.lufsI = -120;
    this.lra = 0;
    this.lufsHistory.fill(-120);
    this.lufsHistHead = 0;
    this.lufsHistLen = 0;
    this.r128Meter?.reset();
    if (this.r128Meter) this._cachedR128Snapshot = this.r128Meter.getSnapshot();
    if (this.workletNode) {
      try { this.workletNode.port.postMessage({ resetLoudness: true }); } catch {}
    }
  }

  tapTempo() {
    const now = performance.now();
    this.tapTimes = this.tapTimes.filter((t) => now - t < 2500);
    this.tapTimes.push(now);
    if (this.tapTimes.length >= 2) {
      let sum = 0;
      for (let i = 1; i < this.tapTimes.length; i++) sum += this.tapTimes[i] - this.tapTimes[i - 1];
      const avg = sum / (this.tapTimes.length - 1);
      if (avg > 220 && avg < 1500) this.bpm = Math.round(60000 / avg);
    }
    return this.bpm;
  }

  sample(nowMs, needStereoFreq = false, needPitch = true, needWave = true, dtSec = 0.01667, needPreSpec = false, needMsSpec = false) {
    this._idleWatchdog(nowMs);
    const out = this._telemetry;
    const dt = dtSec > 0.0005 && dtSec < 0.1 ? dtSec : 0.01667;
    const transferActive = this._transferCoherenceConsumerActive || this._transferTapActive;

    // Enforce seamless A-B repeat loop when playing library audio
    if (this.kind === 'file' && this.abPointA !== null && this.abPointB !== null) {
      if (this._refModeActive && this.referencePlayer?.loaded) {
        if (!this.referencePlayer.abLoopActive && this.referencePlayer.getCurrentTime() >= this.abPointB) {
          this.referencePlayer.seek(this.abPointA);
        }
      } else if (this.audioEl && this.audioEl.currentTime >= this.abPointB) {
        this.audioEl.currentTime = this.abPointA;
      }
    }

    // Fast-path when AudioContext is suspended (0 Web Audio reads, 0 SIMD work)
    if (this.ctx.state !== 'running') {
      this._signalGateOpen = false;
      this._silenceMs = 9999;
      if (this.amGateGain.gain.value !== 0) this.amGateGain.gain.value = 0;
      if (!this._buffersCleared) {
        this.timeL.fill(0);
        this.timeR.fill(0);
        this.freqMain.fill(0);
        this.freqL.fill(0);
        this.freqR.fill(0);
        this.specFloat.fill(0);
        this.specPreSmooth.fill(0);
        this.floatDbPre.fill(-140);
        this.floatDbPost.fill(-140);
        this.timePre.fill(0);
        this.timePost.fill(0);
        this.specMid.fill(0);
        this.specSide.fill(0);
        freqToNote(0, this.pitch);
        this.peakFreqInfo.val = 0;
        this._buffersCleared = true;
      }
      // Strictly monotonic fast decay to dead zero on pause/stop
      const relIdle = Math.exp(-dt / 0.036);
      const gravIdle = 3.8 * dt;
      for (let i = 0; i < this.specSmooth.length; i++) {
        const sm = this.specSmooth[i] * relIdle;
        this.specSmooth[i] = sm < 0.002 ? 0 : sm;
        this.freqMain[i] = (this.specSmooth[i] * 255 + 0.5) | 0;
        if (this.specPeaks[i] > 0) {
          const v = this.specPeakVel[i] + gravIdle;
          this.specPeakVel[i] = v;
          const np = this.specPeaks[i] - v * dt;
          this.specPeaks[i] = np > 0.002 ? np : 0;
        }
      }
      this.peakHoldL = Math.max(-96, this.peakHoldL - 44 * dt);
      this.peakHoldR = Math.max(-96, this.peakHoldR - 44 * dt);
      this.dbSmoothL = Math.max(-96, this.dbSmoothL - 96 * dt);
      this.dbSmoothR = Math.max(-96, this.dbSmoothR - 96 * dt);
      const lufsAlpha = 1 - Math.exp(-dt * 12);
      this.lufsSmooth += (-72 - this.lufsSmooth) * lufsAlpha;
      this.prevBassEnergy *= Math.exp(-dt * 24);
      out.rmsL = 0; out.rmsR = 0; out.rmsLin = 0;
      out.dbL = this.dbSmoothL; out.dbR = this.dbSmoothR; out.dbPeakL = -96; out.dbPeakR = -96;
      out.peakHoldL = this.peakHoldL; out.peakHoldR = this.peakHoldR;
      out.truePeak = this.truePeak; out.lufs = this.lufsSmooth;
      out.lufsM = -120; out.lufsS = -120; out.lufsI = this.lufsI; out.lra = this.lra;
      out.plr = 0; out.psr = 0; out.lrBalance = this.balanceSmooth;
      out.crest = 0; out.corr = this.corrSmooth;
      out.bass = 0; out.mid = 0; out.high = 0; out.bpm = this.bpm;
      out.beatPhase = this.beatPhase;
      out.downbeatPulse = 0;
      out.beatConfidence = 0;
      out.keyIndex = this.keyIndex;
      out.keyMode = this.keyMode;
      out.rootNote = this.rootNote;
      out.keyName = this.keyName;
      out.keyConfidence = 0;
      out.keyHueDeg = this.keyHueDeg;
      out.chroma12 = this._chroma12;
      out.r128 = this._r128ConsumerActive ? this.r128Meter.getSnapshot() : this._cachedR128Snapshot;
      out.msActive = false;
      out.preActive = false;
      out.frozenActive = this.frozenActive;
      out.lufsHead = this.lufsHistHead;
      out.lufsHistHead = this.lufsHistHead;
      out.lufsHistLen = this.lufsHistLen;
      out.subFrameTransients = null;
      out.dbfb = this.dbfbEnabled; out.dsee = this.dseeEnabled;
      out.dbfbFreq = this.dbfbFreq;
      out.dbfbAmount = this.dbfbAmount;
      out.eqBypass = this.eqBypass;
      out.masterBypass = Boolean(this.masterBypass);
      out.crossfeedMode = this.masterBypass ? 'off' : this.crossfeedMode;
      out.soundfield = this.masterBypass ? 'off' : this._getNormalizedSoundfieldMode();
      out.visualOnlyMonitorMuted = this.visualOnlyMonitorMuted;
      out.calibrationMuted = this.calibrationMuted;
      out.sfMix = this.soundfieldMix;
      out.roomSize = this.roomSize;
      out.tapeDrive = this.tapeDrive;
      out.delayMix = this.delayMix;
      out.limiterCeiling = this.limiterCeiling;
      out.gainReduction = 0;
      out.graphicEq10 = this.graphicEq10;
      out.parametricEq4 = this.parametricEq4;
      out.calEqProfile = this._autoEqProfile;
      out.calBypass = this._autoEqBypass;
      out.roomEqProfile = this._roomEqProfile;
      out.roomEqBypass = this._roomEqBypass;
      out.dynEqEnabled = this._dynEqEnabled;
      out.notes84 = this._cqtNotes84;
      out.azimuth16 = this._cqtAzimuth16;
      out.sideRatio16 = this._cqtSideRatio16;
      out.harmonicEnergy = 0;
      out.percussiveEnergy = 0;
      out.spectralCentroidHz = 440;
      out.floatDbMain = this.floatDbMain;
      out.floatDbPre = this.floatDbPre;
      out.floatDbPost = this.floatDbPost;
      out.timePre = this.timePre;
      out.timePost = this.timePost;
      out.transferSampleRate = this.ctx.sampleRate;
      out.transferLookaheadSamples = this.masteringWorkletActive
        ? Math.round((this.ctx.sampleRate || 48000) * 0.0015)
        : 0;
      out.workletActive = this.workletActive;
      out.masteringWorkletActive = this.masteringWorkletActive;
      out.sampleRate = this.ctx.sampleRate;
      return out;
    }

    this._buffersCleared = false;

    // Notify AudioWorklet when pitch detection requirement changes
    if (this.workletActive && this.workletNode && needPitch !== this._lastNeedPitchSent) {
      this._lastNeedPitchSent = needPitch;
      this.workletNode.port.postMessage({ needPitch });
    }

    // 1. Measure Time-Domain Signal FIRST so the Hysteresis Silence Gate governs all spectral & meter outputs
    const useWorklet = this.workletActive && this._workletFresh;
    if (needWave || !useWorklet) {
      this.analyserL.getFloatTimeDomainData(this.timeL);
      this.analyserR.getFloatTimeDomainData(this.timeR);
    }

    const n = this.timeL.length;
    let sumL = 0, sumR = 0, peakL = 0, peakR = 0, dot = 0, tp4x = 0;
    if (useWorklet) {
      const ws = this._workletState;
      sumL = ws[0]; sumR = ws[1]; peakL = ws[2]; peakR = ws[3]; dot = ws[4]; tp4x = ws[5];
      this.lufsM = ws[7];
      this.lufsS = ws[8];
      this.lufsI = ws[9];
      this.lra = ws[10];
    } else if (wasmDsp.active) {
      wasmDsp.analyzeFrame(n, 0);
      const t = wasmDsp.telemetry;
      sumL = t[0]; sumR = t[1]; peakL = t[2]; peakR = t[3]; dot = t[4];
      tp4x = wasmDsp.computeTruePeak4x ? wasmDsp.computeTruePeak4x(n) : 0;
    } else {
      for (let i = 0; i < n; i++) {
        const l = this.timeL[i];
        const r = this.timeR[i];
        sumL += l * l;
        sumR += r * r;
        const al = l < 0 ? -l : l;
        const ar = r < 0 ? -r : r;
        if (al > peakL) peakL = al;
        if (ar > peakR) peakR = ar;
        dot += l * r;
      }
    }

    const rmsL = Math.sqrt(sumL / n);
    const rmsR = Math.sqrt(sumR / n);
    const rmsLin = Math.sqrt((sumL + sumR) / (2 * n));
    const samplePeak = peakL > peakR ? peakL : peakR;
    const peakLin = tp4x > samplePeak ? tp4x : samplePeak;

    // Hysteresis Silence Gate: prevents compressor-release pumping & sub-audible dither from ever flickering bars
    const playingNow = this.isPlaying();
    if (!playingNow) {
      this._signalGateOpen = false;
      this._silenceMs = 9999;
    } else if (peakLin > 0.00055 || rmsLin > 0.00025) {
      this._signalGateOpen = true;
      this._silenceMs = 0;
    } else if (peakLin < 0.00032 && rmsLin < 0.00016) {
      this._silenceMs += dt * 1000;
      if (this._silenceMs >= 45) {
        this._signalGateOpen = false;
      }
    }
    const gateOpen = this._signalGateOpen;

    // Gate audioMotion-analyzer input cleanly so its internal bars fall to zero with zero upward ticks
    this._setParam(this.amGateGain.gain, gateOpen ? 1.0 : 0.0, gateOpen ? 0.002 : 0.010);

    // 2. Multi-Resolution 32-bit Float Spectral Fusion (Strictly Monotonic Decay when Silent)
    const bMode = this.ballisticsMode;
    const tauAtt = bMode === 'fast' ? 0.0020 : bMode === 'smooth' ? 0.0070 : bMode === 'analog' ? 0.0120 : 0.0032;
    const tauRel = bMode === 'fast' ? 0.0400 : bMode === 'smooth' ? 0.1200 : bMode === 'analog' ? 0.1750 : 0.0680;
    const peakAccel = bMode === 'fast' ? 2.40 : bMode === 'smooth' ? 1.25 : bMode === 'analog' ? 0.90 : 1.75;
    const aAtt = 1 - Math.exp(-dt / tauAtt);
    const aRel = 1 - Math.exp(-dt / tauRel);
    const gravStep = peakAccel * dt;

    const sRaw = this.specFloat;
    const sSmooth = this.specSmooth;
    const sPeaks = this.specPeaks;
    const sVel = this.specPeakVel;
    const fBytes = this.freqMain;
    const nBins = sRaw.length;
    const minDb = -84;
    const invSpan = 1 / 64; // [-84 dB .. -20 dB] -> [0.0 .. 1.0]

    if (!gateOpen) {
      // Strictly monotonic fast decay: NO bin can EVER rise while silent
      const silDecay = Math.exp(-dt / 0.036);
      const silGrav = gravStep * 3.5;
      for (let i = 0; i < nBins; i++) {
        sRaw[i] = 0;
        const prev = sSmooth[i];
        let sm = prev * silDecay;
        if (sm < 0.002) sm = 0;
        if (sm > prev) sm = prev;
        sSmooth[i] = sm;
        fBytes[i] = (sm * 255 + 0.5) | 0;
        if (sPeaks[i] > sm) {
          const v = sVel[i] + silGrav;
          sVel[i] = v;
          const np = sPeaks[i] - v * dt;
          sPeaks[i] = np > sm ? (np < 0.002 ? 0 : np) : sm;
        } else {
          sPeaks[i] = sm;
        }
      }
      if (needPreSpec || transferActive) {
        const preSm = this.specPreSmooth;
        for (let i = 0; i < preSm.length; i++) {
          const v = preSm[i] * silDecay;
          preSm[i] = v < 0.002 ? 0 : v;
        }
        this.floatDbPre.fill(-140);
        this.floatDbPost.fill(-140);
        this.timePre.fill(0);
        this.timePost.fill(0);
      }
      if (needMsSpec) {
        const mOut = this.specMid, sOut = this.specSide;
        for (let i = 0; i < mOut.length; i++) {
          const vm = mOut[i] * silDecay;
          const vs = sOut[i] * silDecay;
          mOut[i] = vm < 0.002 ? 0 : vm;
          sOut[i] = vs < 0.002 ? 0 : vs;
        }
      }
      if (needStereoFreq) {
        for (let i = 0; i < this.freqL.length; i++) {
          this.freqL[i] = (this.freqL[i] * silDecay) | 0;
          this.freqR[i] = (this.freqR[i] * silDecay) | 0;
        }
      }
    } else {
      this.analyserMain.getFloatFrequencyData(this.floatDbMain);
      this.analyserFast.getFloatFrequencyData(this.floatDbFast);
      const fMainDb = this.floatDbMain;
      const fFastDb = this.floatDbFast;
      const tilt = this._tiltLut;

      for (let i = 0; i < nBins; i++) {
        const rawSlow = fMainDb[i];
        const slowDb = rawSlow > -140 ? rawSlow : -140;
        let fusedDb = slowDb;
        if (i > 15) {
          const fi = i * 0.25;
          const idx0 = fi | 0;
          const frac = fi - idx0;
          const d0 = fFastDb[idx0] > -140 ? fFastDb[idx0] : -140;
          const d1 = idx0 + 1 < 512 && fFastDb[idx0 + 1] > -140 ? fFastDb[idx0 + 1] : d0;
          const fastDb = d0 + (d1 - d0) * frac;
          const wFast = i >= 64 ? 0.72 : ((i - 15) * (0.72 / 49));
          fusedDb = slowDb + (fastDb - slowDb) * wFast;
        }

        // Per-bin raw noise floor guard BEFORE applying +18dB tilt
        let norm = 0;
        if (fusedDb > -84.0) {
          norm = (fusedDb + tilt[i] - minDb) * invSpan;
          if (norm < 0) norm = 0;
          else if (norm > 1) norm = 1;
        }

        sRaw[i] = norm;
        const prev = sSmooth[i];
        let sm = prev + (norm - prev) * (norm > prev ? aAtt : aRel);
        if (sm < 0.0015 && norm === 0) sm = 0;
        sSmooth[i] = sm;
        fBytes[i] = (sm * 255 + 0.5) | 0;

        if (sm >= sPeaks[i]) {
          sPeaks[i] = sm;
          sVel[i] = 0;
        } else {
          const v = sVel[i] + gravStep;
          sVel[i] = v;
          const np = sPeaks[i] - v * dt;
          sPeaks[i] = np > sm ? np : sm;
        }
      }

      // Optional Pre-EQ Ghost Spectrum / Live Dual-Channel Transfer-Coherence Tap
      if (needPreSpec || transferActive) {
        this.analyserPre.getFloatFrequencyData(this.floatDbPre);
        this.analyserPost.getFloatFrequencyData(this.floatDbPost);
        if (typeof this.analyserPre.getFloatTimeDomainData === 'function') {
          this.analyserPre.getFloatTimeDomainData(this.timePre);
        }
        if (typeof this.analyserPost.getFloatTimeDomainData === 'function') {
          this.analyserPost.getFloatTimeDomainData(this.timePost);
        }
        if ((needPreSpec && this.hasActiveDsp()) || transferActive) {
          const preDb = this.floatDbPre;
          const preSm = this.specPreSmooth;
          const preTilt = this._tiltPreLut;
          for (let i = 0; i < preDb.length; i++) {
            const d = preDb[i] > -140 ? preDb[i] : -140;
            let norm = 0;
            if (d > -84.0) {
              norm = (d + preTilt[i] - minDb) * invSpan;
              if (norm < 0) norm = 0;
              else if (norm > 1) norm = 1;
            }
            const prev = preSm[i];
            preSm[i] = prev + (norm - prev) * (norm > prev ? aAtt : aRel);
          }
        }
      }

      // Optional On-Demand True Phase-Accurate Mid (L+R) vs Side (L-R) Dual Spectrum
      if (needMsSpec) {
        this.analyserMid.getFloatFrequencyData(this.floatDbMid);
        this.analyserSide.getFloatFrequencyData(this.floatDbSide);
        const mDb = this.floatDbMid, sDb = this.floatDbSide;
        const mOut = this.specMid, sOut = this.specSide;
        const msTilt = this._tiltMsLut;
        for (let i = 0; i < mDb.length; i++) {
          const dm = mDb[i] > -140 ? mDb[i] : -140;
          let nm = 0;
          if (dm > -84.0) {
            nm = (dm + msTilt[i] - minDb) * invSpan;
            if (nm < 0) nm = 0; else if (nm > 1) nm = 1;
          }
          mOut[i] += (nm - mOut[i]) * (nm > mOut[i] ? aAtt : aRel);

          const ds = sDb[i] > -140 ? sDb[i] : -140;
          let ns = 0;
          if (ds > -84.0) {
            ns = (ds + msTilt[i] - minDb) * invSpan;
            if (ns < 0) ns = 0; else if (ns > 1) ns = 1;
          }
          sOut[i] += (ns - sOut[i]) * (ns > sOut[i] ? aAtt : aRel);
        }
      }

      if (needStereoFreq) {
        this.analyserL.getByteFrequencyData(this.freqL);
        this.analyserR.getByteFrequencyData(this.freqR);
      }
    }

    const dspActive = (needPreSpec && this.hasActiveDsp()) || transferActive;
    const f = this.freqMain;
    let bass = 0, mid = 0, high = 0, maxBin = 2, maxVal = 0;
    if (gateOpen) {
      if (wasmDsp.active) {
        wasmDsp.analyzeFrame(0, f.length);
        const t = wasmDsp.telemetry;
        bass = t[5]; mid = t[6]; high = t[7]; maxBin = t[8] | 0; maxVal = t[9];
      } else {
        let sBass = 0, sMid = 0, sHigh = 0;
        for (let i = 1; i <= 420; i++) {
          const v = f[i];
          if (i <= 14) sBass += v;
          else if (i <= 110) sMid += v;
          else sHigh += v;
          if (i >= 3 && v > maxVal) { maxVal = v; maxBin = i; }
        }
        bass = sBass / (14 * 255);
        mid = sMid / (96 * 255);
        high = sHigh / (310 * 255);
      }
    }

    const rawDbL = gateOpen && rmsL > 1e-5 ? 20 * Math.log10(rmsL) : -96;
    const rawDbR = gateOpen && rmsR > 1e-5 ? 20 * Math.log10(rmsR) : -96;
    const dbPeakL = gateOpen && peakL > 1e-5 ? 20 * Math.log10(peakL) : -96;
    const dbPeakR = gateOpen && peakR > 1e-5 ? 20 * Math.log10(peakR) : -96;
    const dbPeak = gateOpen && peakLin > 1e-5 ? 20 * Math.log10(peakLin) : -96;
    const dbRms = gateOpen && rmsLin > 1e-5 ? 20 * Math.log10(rmsLin) : -96;

    // Frame-rate-independent dB meter & peak-hold ballistics (snappy monotonic falloff on silence)
    const dbAtt = 1 - Math.exp(-dt / 0.006);
    const dbRel = 1 - Math.exp(-dt / (gateOpen ? 0.055 : 0.036));
    this.dbSmoothL += (rawDbL - this.dbSmoothL) * (rawDbL > this.dbSmoothL ? dbAtt : dbRel);
    this.dbSmoothR += (rawDbR - this.dbSmoothR) * (rawDbR > this.dbSmoothR ? dbAtt : dbRel);
    if (!gateOpen && this.dbSmoothL < -94.5) this.dbSmoothL = -96;
    if (!gateOpen && this.dbSmoothR < -94.5) this.dbSmoothR = -96;
    const dbL = this.dbSmoothL;
    const dbR = this.dbSmoothR;

    const pkRate = gateOpen ? 24.0 : 44.0;
    this.peakHoldL = Math.max(dbPeakL, this.peakHoldL - pkRate * dt);
    this.peakHoldR = Math.max(dbPeakR, this.peakHoldR - pkRate * dt);
    if (dbPeak > this.truePeak) this.truePeak = dbPeak;

    // Only run main-thread BS.1770-4 / 4-phase Kaiser-sinc oversampling + 120-sector radar when an R128 consumer is active
    let r128Snap = this._cachedR128Snapshot;
    if (this._r128ConsumerActive) {
      if (gateOpen && (!useWorklet || needWave)) {
        const step = Math.min(n, Math.max(128, Math.round(dt * (this.ctx.sampleRate || 48000))));
        r128Snap = this.r128Meter.process(this.timeL, this.timeR, n - step, n);
        this._cachedR128Snapshot = r128Snap;
      } else {
        r128Snap = this.r128Meter.getSnapshot();
        this._cachedR128Snapshot = r128Snap;
      }
    }

    const approxLufs = Math.max(-72, dbRms - 0.691);
    const lufsAlpha = 1 - Math.exp(-dt * (gateOpen ? 7.5 : 12));
    this.lufsSmooth += (approxLufs - this.lufsSmooth) * lufsAlpha;
    if (!useWorklet) {
      this.lufsM = r128Snap.lufsM > -119 ? r128Snap.lufsM : approxLufs;
      this.lufsS = r128Snap.lufsS > -119 ? r128Snap.lufsS : this.lufsSmooth;
      this.lufsI = r128Snap.lufsI > -119 ? r128Snap.lufsI : this.lufsSmooth;
      this.lra = r128Snap.lra;
      if (r128Snap.maxTruePeakDb > this.truePeak) this.truePeak = r128Snap.maxTruePeakDb;
    }
    const primaryLufs = (useWorklet || r128Snap.lufsS > -90) && this.lufsS > -90 ? this.lufsS : this.lufsSmooth;
    const crest = gateOpen && peakLin > 1e-4 ? Math.max(0, r128Snap.crestDb > 0 ? r128Snap.crestDb : (dbPeak - dbRms)) : 0;

    const stPeak = Math.max(dbPeak, this.peakHoldL, this.peakHoldR);
    // Peak-to-Loudness Ratio (PLR) & Short-Term Dynamic Range (PSR — Metric AB style)
    const plr = (this.truePeak > -80 && this.lufsI > -70) ? Math.max(0, this.truePeak - this.lufsI) : 0;
    const psr = (stPeak > -80 && primaryLufs > -70) ? Math.max(0, stPeak - primaryLufs) : 0;

    // Scrolling 60-second LUFS strip history (~4 Hz sampling)
    this._lufsHistAcc += dt;
    if (this._lufsHistAcc >= 0.25) {
      this._lufsHistAcc -= 0.25;
      this.lufsHistory[this.lufsHistHead] = primaryLufs;
      this.lufsHistHead = (this.lufsHistHead + 1) % 240;
      if (this.lufsHistLen < 240) this.lufsHistLen++;
    }

    const denom = Math.sqrt(sumL * sumR);
    const corr = gateOpen && denom > 1e-6 ? Math.max(-1, Math.min(1, dot / denom)) : 0;
    const corrAlpha = 1 - Math.exp(-dt * 10);
    this.corrSmooth += (corr - this.corrSmooth) * corrAlpha;
    const rawBal = gateOpen && (rmsL + rmsR) > 1e-5 ? (rmsR - rmsL) / (rmsL + rmsR) : 0;
    this.balanceSmooth += (rawBal - this.balanceSmooth) * corrAlpha;

    if (maxVal > 35) {
      // Parabolic sub-bin interpolation around maxBin for exact Hz peak readout
      const v0 = maxBin > 1 ? sSmooth[maxBin - 1] : sSmooth[maxBin];
      const v1 = sSmooth[maxBin];
      const v2 = maxBin + 1 < nBins ? sSmooth[maxBin + 1] : sSmooth[maxBin];
      const dSub = (v0 - 2 * v1 + v2);
      const fracBin = Math.abs(dSub) > 1e-5 ? Math.max(-0.5, Math.min(0.5, 0.5 * (v0 - v2) / dSub)) : 0;
      const peakHz = (maxBin + fracBin) * ((this.ctx.sampleRate / 2) / f.length);
      freqToNote(peakHz, this.peakFreqInfo);
      this.peakFreqInfo.bin = maxBin;
      this.peakFreqInfo.val = sSmooth[maxBin];
    } else {
      this.peakFreqInfo.val = 0;
    }

    // Consume off-main-thread Beat/BPM/Phase & Key/Chroma AudioWorklet latch when active
    const bkSnap = (this.ctx.state === 'running' && this._beatKeyHandle?.latch)
      ? this._beatKeyHandle.latch.consumeFrame()
      : null;
    if (bkSnap && bkSnap.active) {
      if (bkSnap.bpm >= 60 && (!this.tapTimes.length || nowMs - this.tapTimes[this.tapTimes.length - 1] > 5000)) {
        this.bpm = Math.round(bkSnap.bpm);
      }
      this.beatPhase = bkSnap.beatPhase;
      this.downbeatPulse = bkSnap.downbeatPulse;
      this.beatConfidence = bkSnap.beatConfidence;
      this.keyIndex = bkSnap.keyIndex;
      this.keyMode = bkSnap.keyMode;
      this.rootNote = bkSnap.rootNote;
      this.keyName = bkSnap.keyName;
      this.keyConfidence = bkSnap.keyConfidence;
      this.keyHueDeg = bkSnap.keyHueDeg;
      this._chroma12.set(bkSnap.chroma12);
    }

    // Consume off-main-thread 84-semitone Harmonic CQT & 16-band stereo azimuth AudioWorklet latch
    const cqtSnap = (this.ctx.state === 'running' && this._cqtHandle?.latch)
      ? this._cqtHandle.latch.consumeFrame()
      : null;
    if (cqtSnap) {
      if (cqtSnap.notes84) this._cqtNotes84.set(cqtSnap.notes84);
      if (cqtSnap.azimuth16) this._cqtAzimuth16.set(cqtSnap.azimuth16);
      if (cqtSnap.sideRatio16) this._cqtSideRatio16.set(cqtSnap.sideRatio16);
      if (Number.isFinite(cqtSnap.harmonicEnergy)) this._cqtHarmonicEnergy = cqtSnap.harmonicEnergy;
      if (Number.isFinite(cqtSnap.percussiveEnergy)) this._cqtPercussiveEnergy = cqtSnap.percussiveEnergy;
      if (Number.isFinite(cqtSnap.spectralCentroidHz)) this._cqtSpectralCentroidHz = cqtSnap.spectralCentroidHz;
    }

    // Onset-flux auto BPM fallback (zero array allocation)
    const flux = bass - this.prevBassEnergy;
    const bassTrackAlpha = 1 - Math.exp(-dt * 18);
    this.prevBassEnergy += (bass - this.prevBassEnergy) * bassTrackAlpha;
    if (flux > 0.11 && bass > 0.22) {
      const lastIdx = (this.onsetCount - 1 + 16) % 16;
      const lastOnset = this.onsetCount > 0 ? this.onsetTimes[lastIdx] : 0;
      if (nowMs - lastOnset > 260) {
        this.onsetTimes[this.onsetCount % 16] = nowMs;
        this.onsetCount++;
        const validLen = Math.min(16, this.onsetCount);
        if (validLen >= 5 && (!this.tapTimes.length || nowMs - this.tapTimes[this.tapTimes.length - 1] > 5000)) {
          let sumDiff = 0, cnt = 0;
          for (let k = 1; k < validLen; k++) {
            const t1 = this.onsetTimes[(this.onsetCount - k + 16) % 16];
            const t0 = this.onsetTimes[(this.onsetCount - k - 1 + 16) % 16];
            const d = t1 - t0;
            if (d >= 260 && d <= 1150) { sumDiff += d; cnt++; }
          }
          if (cnt >= 3 && !(bkSnap && bkSnap.active && bkSnap.beatConfidence > 0.25)) {
            let est = 60000 / (sumDiff / cnt);
            while (est < 72) est *= 2;
            while (est > 168) est /= 2;
            this.bpm = this.bpm ? Math.round(this.bpm * 0.82 + est * 0.18) : Math.round(est);
          }
        }
      }
    }

    // Pitch Detection: use off-main-thread AudioWorklet NSDF result when available, else main-thread WASM SIMD
    if (needPitch && nowMs - this.lastPitchCalc > 65) {
      this.lastPitchCalc = nowMs;
      if (useWorklet) {
        const wFreq = this._workletState[6];
        if (gateOpen && rmsLin > 0.008 && wFreq > 32 && wFreq < 4200) {
          freqToNote(wFreq, this.pitch);
        } else {
          freqToNote(0, this.pitch);
        }
      } else if (gateOpen && rmsLin > 0.008) {
        const freq = wasmDsp.active
          ? wasmDsp.detectPitch(n, this.ctx.sampleRate)
          : this._detectPitch(this.timeL, this.ctx.sampleRate);
        if (freq > 32 && freq < 4200) {
          freqToNote(freq, this.pitch);
        }
      } else {
        freqToNote(0, this.pitch);
      }
    }

    // SurferEQ-style Pitch Tracking: smoothly surf Band 3 (Mid) frequency onto detected fundamental note
    if (this.surfPitch && !this.masterBypass && this.pitch.freq > 60 && this.pitch.freq < 3600) {
      const targetHz = Math.max(120, Math.min(3400, this.pitch.freq));
      const surfAlpha = 1 - Math.exp(-dt * 12);
      const nextHz = this.eqFreqs[2] + (targetHz - this.eqFreqs[2]) * surfAlpha;
      this.eqFreqs[2] = nextHz;
      this._setParam(this.eqNodes[2].frequency, nextHz, 0.025);
    }

    // 3-Band Dynamic Resonance Suppressor ("Soothe" De-Harshing): audibly ducks harsh spikes > local average
    if (this.sootheDepth > 0.005 && !this.masterBypass && gateOpen && rmsLin > 0.004) {
      const binHz = (this.ctx.sampleRate * 0.5) / nBins;
      const att = 1 - Math.exp(-dt * 26);
      const rel = 1 - Math.exp(-dt * 7.5);
      for (let b = 0; b < 3; b++) {
        const cBin = Math.min(nBins - 6, Math.max(6, (this.sootheFreqs[b] / binHz) | 0));
        // Local peak vs broader neighborhood average => spectral harshness excess
        const localPeak = Math.max(sSmooth[cBin - 1], sSmooth[cBin], sSmooth[cBin + 1]);
        const neighAvg = (sSmooth[cBin - 5] + sSmooth[cBin - 3] + sSmooth[cBin + 3] + sSmooth[cBin + 5]) * 0.25;
        const excess = Math.max(0, (localPeak - neighAvg * 1.04) * 1.8 + Math.max(0, localPeak - 0.52) * 0.85);
        const targetCut = -Math.min(11.5, excess * 15.5 * this.sootheDepth);
        const cur = this.sootheReduction[b];
        const next = cur + (targetCut - cur) * (targetCut < cur ? att : rel);
        this.sootheReduction[b] = next;
        this._setParam(this.sootheNodes[b].gain, next, 0.02);
      }
    } else if (this.sootheReduction[0] < -0.02 || this.sootheReduction[1] < -0.02 || this.sootheReduction[2] < -0.02) {
      const rel = 1 - Math.exp(-dt * 12);
      for (let b = 0; b < 3; b++) {
        this.sootheReduction[b] *= (1 - rel);
        if (Math.abs(this.sootheReduction[b]) < 0.02) this.sootheReduction[b] = 0;
        this._setParam(this.sootheNodes[b].gain, this.sootheReduction[b], 0.02);
      }
    }

    out.rmsL = gateOpen ? rmsL : 0; out.rmsR = gateOpen ? rmsR : 0; out.rmsLin = gateOpen ? rmsLin : 0;
    out.dbL = dbL; out.dbR = dbR; out.dbPeakL = dbPeakL; out.dbPeakR = dbPeakR;
    out.peakHoldL = this.peakHoldL; out.peakHoldR = this.peakHoldR;
    out.truePeak = this.truePeak; out.lufs = primaryLufs;
    out.lufsM = this.lufsM; out.lufsS = this.lufsS; out.lufsI = this.lufsI; out.lra = this.lra;
    out.plr = plr; out.psr = psr;
    out.crest = crest; out.corr = this.corrSmooth; out.lrBalance = this.balanceSmooth;
    out.bass = bass; out.mid = mid; out.high = high; out.bpm = this.bpm;
    out.beatPhase = this.beatPhase;
    out.downbeatPulse = this.downbeatPulse;
    out.beatConfidence = this.beatConfidence;
    out.keyIndex = this.keyIndex;
    out.keyMode = this.keyMode;
    out.rootNote = this.rootNote;
    out.keyName = this.keyName;
    out.keyConfidence = this.keyConfidence;
    out.keyHueDeg = this.keyHueDeg;
    out.chroma12 = this._chroma12;
    out.r128 = r128Snap;
    out.msActive = !!needMsSpec;
    out.preActive = dspActive || this.sootheDepth > 0.005;
    out.frozenActive = this.frozenActive;
    out.lufsHistHead = this.lufsHistHead;
    out.lufsHistLen = this.lufsHistLen;
    out.dbfb = this.dbfbEnabled && !this.masterBypass;
    out.dbfbFreq = this.dbfbFreq;
    out.dbfbAmount = this.dbfbAmount;
    out.dsee = this.dseeEnabled && !this.masterBypass;
    out.eqBypass = this.eqBypass;
    out.masterBypass = Boolean(this.masterBypass);
    out.graphicEq10 = this.graphicEq10;
    out.parametricEq4 = this.parametricEq4;
    out.calEqProfile = this._autoEqProfile;
    out.calBypass = this._autoEqBypass;
    out.roomEqProfile = this._roomEqProfile;
    out.roomEqBypass = this._roomEqBypass;
    out.dynEqEnabled = this._dynEqEnabled;
    out.notes84 = this._cqtNotes84;
    out.azimuth16 = this._cqtAzimuth16;
    out.sideRatio16 = this._cqtSideRatio16;
    out.harmonicEnergy = this._cqtHarmonicEnergy;
    out.percussiveEnergy = this._cqtPercussiveEnergy;
    out.spectralCentroidHz = this._cqtSpectralCentroidHz;
    out.floatDbMain = this.floatDbMain;
    out.floatDbPre = this.floatDbPre;
    out.floatDbPost = this.floatDbPost;
    out.timePre = this.timePre;
    out.timePost = this.timePost;
    out.transferSampleRate = this.ctx.sampleRate;
    out.transferLookaheadSamples = this.masteringWorkletActive
      ? Math.round((this.ctx.sampleRate || 48000) * 0.0015)
      : 0;
    out.soundfield = this.masterBypass ? 'off' : this._getNormalizedSoundfieldMode();
    out.visualOnlyMonitorMuted = this.visualOnlyMonitorMuted;
    out.calibrationMuted = this.calibrationMuted;
    out.crossfeedMode = this.masterBypass ? 'off' : this.crossfeedMode;
    out.sfMix = this.soundfieldMix;
    out.roomSize = this.roomSize;
    out.tapeDrive = this.tapeDrive;
    out.delayMix = this.delayMix;
    out.limiterCeiling = this.limiterCeiling;
    out.gainReduction = this.masteringWorkletActive
      ? (this._masteringWorkletGrDb || 0)
      : (this.limiter.reduction || 0);
    out.analyserTap = this.analyserTapPos;
    out.inlineDspSafe = !this.safeMonitorBlockedReason;
    out.safeMonitorBlockedReason = this.safeMonitorBlockedReason;
    out.sootheDepth = this.masterBypass ? 0 : this.sootheDepth;
    out.sootheFreqs = this.sootheFreqs;
    out.sootheReduction = this.sootheReduction;
    out.eqSoloBand = this.eqSoloBand;
    out.eqAutoGain = this.eqAutoGain;
    out.eqAdaptiveQ = this.eqAdaptiveQ;
    out.surfPitch = this.surfPitch;
    out.workletActive = this.workletActive;
    out.masteringWorkletActive = this.masteringWorkletActive;
    out.subFrameTransients = (this.ctx.state === 'running' && this._transientHandle?.latch)
      ? this._transientHandle.latch.consumeFrame()
      : null;
    out.sampleRate = this.ctx.sampleRate;
    return out;
  }

  _detectPitch(buf, sampleRate) {
    const size = 1024;
    const minLag = Math.floor(sampleRate / 1800);
    const maxLag = Math.min(size - 2, Math.floor(sampleRate / 48));
    let bestLag = -1;
    let bestCorr = 0;

    for (let lag = minLag; lag < maxLag; lag++) {
      let c = 0, norm = 0;
      for (let i = 0; i < size - lag; i += 2) {
        const a = buf[i], b = buf[i + lag];
        c += a * b;
        norm += a * a + b * b;
      }
      const val = norm > 0 ? (2 * c) / norm : 0;
      if (val > 0.72 && val > bestCorr) {
        bestCorr = val;
        bestLag = lag;
      }
    }
    return bestLag > 0 ? sampleRate / bestLag : -1;
  }
}
