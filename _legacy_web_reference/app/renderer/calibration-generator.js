// Sonora — Zero-GC Acoustic Calibration Signal Generator
// Produces deterministic, strictly safety-clamped (<= -12.0 dBFS / 0.251188643150958 linear)
// acoustic reference signals for headphone, monitor, and analyzer calibration.
// Zero DOM dependencies. Named ES exports ONLY (compatible with app/build-preview.mjs).

export const MAX_CALIBRATION_DBFS = -12.0;
export const MAX_CALIBRATION_LINEAR = 0.251188643150958; // 10^(-12.0 / 20)

export const CALIBRATION_SIGNALS = Object.freeze([
  Object.freeze({
    id: 'pink-20dbfs',
    label: 'Pink Noise (-20 dBFS)',
    shortLabel: 'PINK -20',
    desc: 'Paul Kellet 7-pole pink noise (-3 dB/oct), calibrated to -20 dBFS RMS',
    targetDb: -20.0,
    maxPeakDb: MAX_CALIBRATION_DBFS,
    cycleSec: 6.0,
  }),
  Object.freeze({
    id: 'sweep-20-20k',
    label: 'Log Sweep (20 Hz–20 kHz)',
    shortLabel: 'SWEEP',
    desc: 'Exponential sine sweep 20 Hz to 20 kHz (6.0 s cycle, 15 ms cosine fade), -14 dBFS',
    targetDb: -14.0,
    maxPeakDb: MAX_CALIBRATION_DBFS,
    cycleSec: 6.0,
  }),
  Object.freeze({
    id: 'tone-1k-14lufs',
    label: '1 kHz Tone (-14 LUFS)',
    shortLabel: '1K -14LUFS',
    desc: 'Stereo in-phase 1000.0 Hz sine calibrated to -14.0 LUFS ITU-R BS.1770-4',
    targetDb: -14.0,
    maxPeakDb: MAX_CALIBRATION_DBFS,
    cycleSec: 6.0,
  }),
  Object.freeze({
    id: 'phase-polarity-pulse',
    label: 'Phase / Polarity Pulse',
    shortLabel: 'PHASE',
    desc: '2.0 s 4-phase check (L+, R+, L+R in-phase, L=-R out-of-phase), -12.5 dBFS peak',
    targetDb: -12.5,
    maxPeakDb: MAX_CALIBRATION_DBFS,
    cycleSec: 2.0,
  }),
]);

const SIGNAL_IDS = Object.freeze(CALIBRATION_SIGNALS.map((s) => s.id));
const TWO_PI = Math.PI * 2;
const PINK_RMS_SCALE = 0.0574; // Paul Kellet refined filter scaled to ~-20 dBFS RMS after <= -12 dBFS clamp
const SWEEP_AMP = 0.19952623149688797; // 10^(-14.0 / 20)
const SWEEP_F0 = 20.0;
const SWEEP_F1 = 20000.0;
const SWEEP_RATIO = SWEEP_F1 / SWEEP_F0;
const SWEEP_LN_RATIO = Math.log(SWEEP_RATIO);
const SWEEP_CYCLE_SEC = 6.0;
const SWEEP_FADE_SEC = 0.015;
// Exact stereo in-phase 1000 Hz sine amplitude yielding -14.0 LUFS under ITU-R BS.1770-4 K-weighting (+0.698 dB @ 1 kHz)
const TONE_1K_14LUFS_AMP = 0.1993722821828913;
const PULSE_PEAK_AMP = 0.23713737056616552; // 10^(-12.5 / 20), strictly <= MAX_CALIBRATION_LINEAR
const PULSE_CYCLE_SEC = 2.0;

export function normalizeCalibrationSignal(mode) {
  const key = String(mode ?? '').trim().toLowerCase();
  if (SIGNAL_IDS.includes(key)) return key;
  if (key === 'pink' || key === 'pink-noise' || key === 'pink20') return 'pink-20dbfs';
  if (key === 'sweep' || key === 'log-sweep' || key === 'chirp') return 'sweep-20-20k';
  if (key === 'tone' || key === 'tone1k' || key === '1k' || key === '1khz') return 'tone-1k-14lufs';
  if (key === 'phase' || key === 'polarity' || key === 'pulse' || key === 'phase-pulse') return 'phase-polarity-pulse';
  return 'pink-20dbfs';
}

function clampCalSample(x) {
  if (!Number.isFinite(x)) return 0;
  if (x > MAX_CALIBRATION_LINEAR) return MAX_CALIBRATION_LINEAR;
  if (x < -MAX_CALIBRATION_LINEAR) return -MAX_CALIBRATION_LINEAR;
  return x;
}

/**
 * Deterministic asymmetric polarity pulse inside a 0.5 s slot.
 * Sharp positive excursion (+1.0) followed by a gentle negative recovery tail (~-0.22)
 * so loudspeaker polarity and phase cancellation are unmistakable on scopes and by ear.
 */
function evaluatePolarityPulse(slotTimeSec) {
  const t0 = 0.04;
  if (slotTimeSec < t0 || slotTimeSec > t0 + 0.14) return 0;
  const u = slotTimeSec - t0;
  const rise = 1.0 - Math.exp(-u / 0.0012);
  const env = rise * Math.exp(-u / 0.018);
  const carrier = Math.sin(TWO_PI * 110.0 * u) * 0.85 + Math.sin(TWO_PI * 220.0 * u) * 0.35;
  // Normalize peak ~1.0 before scaling by PULSE_PEAK_AMP, biased positive for clear polarity read
  const raw = env * (0.45 + 0.72 * carrier);
  if (raw > 1.0) return 1.0;
  if (raw < -1.0) return -1.0;
  return raw;
}

/**
 * Zero-GC deterministic acoustic calibration signal generator.
 */
export class CalibrationSignalGenerator {
  constructor({ mode = 'pink-20dbfs', sampleRate = 48000, seed = 0x504e4b31 } = {}) {
    this.mode = normalizeCalibrationSignal(mode);
    const sr = Number(sampleRate);
    this.sampleRate = Number.isFinite(sr) && sr >= 8000 ? Math.min(384000, Math.round(sr)) : 48000;
    this._baseSeed = (seed >>> 0) || 0x504e4b31;

    // Flat numeric state fields — zero allocations during fillBlock()
    this._sampleIndex = 0;
    this._rngL = this._baseSeed;
    this._rngR = (this._baseSeed ^ 0x9e3779b9) >>> 0;
    this._b0L = 0; this._b1L = 0; this._b2L = 0; this._b3L = 0; this._b4L = 0; this._b5L = 0; this._b6L = 0;
    this._b0R = 0; this._b1R = 0; this._b2R = 0; this._b3R = 0; this._b4R = 0; this._b5R = 0; this._b6R = 0;
  }

  setMode(mode) {
    const next = normalizeCalibrationSignal(mode);
    if (next !== this.mode) {
      this.mode = next;
      this.reset();
    }
    return this.mode;
  }

  getMode() {
    return this.mode;
  }

  reset() {
    this._sampleIndex = 0;
    this._rngL = this._baseSeed;
    this._rngR = (this._baseSeed ^ 0x9e3779b9) >>> 0;
    this._b0L = 0; this._b1L = 0; this._b2L = 0; this._b3L = 0; this._b4L = 0; this._b5L = 0; this._b6L = 0;
    this._b0R = 0; this._b1R = 0; this._b2R = 0; this._b3R = 0; this._b4R = 0; this._b5R = 0; this._b6R = 0;
  }

  /**
   * Fill pre-allocated stereo buffers with the selected calibration signal.
   * Zero heap allocations and hard-clamped strictly <= MAX_CALIBRATION_LINEAR (-12.0 dBFS).
   */
  fillBlock(outL, outR, mode = this.mode, sampleRate = this.sampleRate) {
    const n = outL ? outL.length : 0;
    if (n === 0) return 0;
    const dstR = outR || outL;
    const activeMode = normalizeCalibrationSignal(mode);
    const srRaw = Number(sampleRate);
    const sr = Number.isFinite(srRaw) && srRaw >= 8000 ? srRaw : this.sampleRate;
    const invSr = 1 / sr;
    let idx = this._sampleIndex;
    let peak = 0;

    if (activeMode === 'pink-20dbfs') {
      let rngL = this._rngL;
      let rngR = this._rngR;
      let b0L = this._b0L, b1L = this._b1L, b2L = this._b2L, b3L = this._b3L, b4L = this._b4L, b5L = this._b5L, b6L = this._b6L;
      let b0R = this._b0R, b1R = this._b1R, b2R = this._b2R, b3R = this._b3R, b4R = this._b4R, b5R = this._b5R, b6R = this._b6R;

      for (let i = 0; i < n; i++) {
        // Deterministic Mulberry32 uniform [-1, 1] white noise — L channel
        rngL = (rngL + 0x6d2b79f5) | 0;
        let tL = Math.imul(rngL ^ (rngL >>> 15), 1 | rngL);
        tL = (tL + Math.imul(tL ^ (tL >>> 7), 61 | tL)) ^ tL;
        const wL = (((tL ^ (tL >>> 14)) >>> 0) * 4.656612873077393e-10) - 1.0;

        b0L = 0.99886 * b0L + wL * 0.0555179;
        b1L = 0.99332 * b1L + wL * 0.0750759;
        b2L = 0.96900 * b2L + wL * 0.1538520;
        b3L = 0.86650 * b3L + wL * 0.3104856;
        b4L = 0.55000 * b4L + wL * 0.5329522;
        b5L = -0.7616 * b5L - wL * 0.0168980;
        let sL = (b0L + b1L + b2L + b3L + b4L + b5L + b6L + wL * 0.5362) * PINK_RMS_SCALE;
        b6L = wL * 0.115926;

        // Deterministic Mulberry32 uniform [-1, 1] white noise — R channel (decorrelated)
        rngR = (rngR + 0x6d2b79f5) | 0;
        let tR = Math.imul(rngR ^ (rngR >>> 15), 1 | rngR);
        tR = (tR + Math.imul(tR ^ (tR >>> 7), 61 | tR)) ^ tR;
        const wR = (((tR ^ (tR >>> 14)) >>> 0) * 4.656612873077393e-10) - 1.0;

        b0R = 0.99886 * b0R + wR * 0.0555179;
        b1R = 0.99332 * b1R + wR * 0.0750759;
        b2R = 0.96900 * b2R + wR * 0.1538520;
        b3R = 0.86650 * b3R + wR * 0.3104856;
        b4R = 0.55000 * b4R + wR * 0.5329522;
        b5R = -0.7616 * b5R - wR * 0.0168980;
        let sR = (b0R + b1R + b2R + b3R + b4R + b5R + b6R + wR * 0.5362) * PINK_RMS_SCALE;
        b6R = wR * 0.115926;

        sL = clampCalSample(sL);
        sR = clampCalSample(sR);
        outL[i] = sL;
        if (dstR !== outL) dstR[i] = sR;
        const al = sL < 0 ? -sL : sL;
        const ar = sR < 0 ? -sR : sR;
        if (al > peak) peak = al;
        if (ar > peak) peak = ar;
        idx++;
      }

      this._rngL = rngL;
      this._rngR = rngR;
      this._b0L = b0L; this._b1L = b1L; this._b2L = b2L; this._b3L = b3L; this._b4L = b4L; this._b5L = b5L; this._b6L = b6L;
      this._b0R = b0R; this._b1R = b1R; this._b2R = b2R; this._b3R = b3R; this._b4R = b4R; this._b5R = b5R; this._b6R = b6R;
    } else if (activeMode === 'sweep-20-20k') {
      const k = (TWO_PI * SWEEP_F0 * SWEEP_CYCLE_SEC) / SWEEP_LN_RATIO;
      for (let i = 0; i < n; i++) {
        const t = (idx * invSr) % SWEEP_CYCLE_SEC;
        let env = 1.0;
        if (t < SWEEP_FADE_SEC) {
          env = 0.5 * (1.0 - Math.cos((Math.PI * t) / SWEEP_FADE_SEC));
        } else if (t > SWEEP_CYCLE_SEC - SWEEP_FADE_SEC) {
          const rem = SWEEP_CYCLE_SEC - t;
          env = 0.5 * (1.0 - Math.cos((Math.PI * rem) / SWEEP_FADE_SEC));
        }
        const phase = k * (Math.exp(SWEEP_LN_RATIO * (t / SWEEP_CYCLE_SEC)) - 1.0);
        const s = clampCalSample(Math.sin(phase) * SWEEP_AMP * env);
        outL[i] = s;
        if (dstR !== outL) dstR[i] = s;
        const av = s < 0 ? -s : s;
        if (av > peak) peak = av;
        idx++;
      }
    } else if (activeMode === 'tone-1k-14lufs') {
      const w = TWO_PI * 1000.0 * invSr;
      const amp = Math.min(MAX_CALIBRATION_LINEAR, TONE_1K_14LUFS_AMP);
      for (let i = 0; i < n; i++) {
        const s = clampCalSample(Math.sin(w * idx) * amp);
        outL[i] = s;
        if (dstR !== outL) dstR[i] = s;
        const av = s < 0 ? -s : s;
        if (av > peak) peak = av;
        idx++;
      }
    } else {
      // 'phase-polarity-pulse': 2.0 s repeating 4-phase sequence (0.5 s each)
      for (let i = 0; i < n; i++) {
        const t = (idx * invSr) % PULSE_CYCLE_SEC;
        let sL = 0;
        let sR = 0;
        if (t < 0.5) {
          sL = evaluatePolarityPulse(t) * PULSE_PEAK_AMP;
        } else if (t < 1.0) {
          sR = evaluatePolarityPulse(t - 0.5) * PULSE_PEAK_AMP;
        } else if (t < 1.5) {
          const p = evaluatePolarityPulse(t - 1.0) * PULSE_PEAK_AMP;
          sL = p;
          sR = p;
        } else {
          const p = evaluatePolarityPulse(t - 1.5) * PULSE_PEAK_AMP;
          sL = p;
          sR = -p;
        }
        sL = clampCalSample(sL);
        sR = clampCalSample(sR);
        outL[i] = sL;
        if (dstR !== outL) dstR[i] = sR;
        const al = sL < 0 ? -sL : sL;
        const ar = sR < 0 ? -sR : sR;
        if (al > peak) peak = al;
        if (ar > peak) peak = ar;
        idx++;
      }
    }

    this._sampleIndex = idx;
    return peak;
  }
}

export function synthesizeCalibrationBuffer(mode = 'pink-20dbfs', { sampleRate = 48000, frames = 96000 } = {}) {
  const activeMode = normalizeCalibrationSignal(mode);
  const srRaw = Number(sampleRate);
  const sr = Number.isFinite(srRaw) && srRaw >= 8000 ? Math.min(384000, Math.round(srRaw)) : 48000;
  const len = Math.max(1, Math.floor(Number(frames) || 96000));
  const left = new Float32Array(len);
  const right = new Float32Array(len);
  const gen = new CalibrationSignalGenerator({ mode: activeMode, sampleRate: sr });
  const peakLinear = gen.fillBlock(left, right, activeMode, sr);
  return {
    left,
    right,
    sampleRate: sr,
    frames: len,
    durationSec: len / sr,
    mode: activeMode,
    peakLinear,
    maxLinear: MAX_CALIBRATION_LINEAR,
  };
}

export function createCalibrationLoopAudioBuffer(audioCtx, mode = 'pink-20dbfs', durationSec = 6.0) {
  if (!audioCtx || typeof audioCtx.createBuffer !== 'function') {
    throw new Error('createCalibrationLoopAudioBuffer requires a valid AudioContext.');
  }
  const activeMode = normalizeCalibrationSignal(mode);
  const sr = Math.max(8000, Math.round(Number(audioCtx.sampleRate) || 48000));
  const dur = Math.max(0.5, Math.min(30.0, Number(durationSec) || 6.0));
  const frames = Math.max(1, Math.round(sr * dur));
  const buf = audioCtx.createBuffer(2, frames, sr);
  const chL = buf.getChannelData(0);
  const chR = buf.getChannelData(1);
  const gen = new CalibrationSignalGenerator({ mode: activeMode, sampleRate: sr });
  gen.fillBlock(chL, chR, activeMode, sr);
  return buf;
}
