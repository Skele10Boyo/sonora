// Sonora — 32-Bit Mastering AudioWorklet & Zero-Allocation Float64 DSP Kernel
// Shared verbatim between Node offline verification and the real-time AudioWorkletProcessor
// ('sonora-mastering-dsp') via MasteringDspKernel.toString().
//
// Signal flow:
//   10-Band ISO Graphic EQ (Float64 DF2T)
//   -> 4-Band Parametric Mastering EQ (Float64 DF2T)
//   -> Sony DBFB Dynamic Bass Synthesis (RMS-compensated ~62 Hz low-shelf + even-harmonic tanh saturation)
//   -> DSEE Harmonic Air High-Shelf (+3.8 dB @ 10.5 kHz)
//   -> Mid/Side (M/S) Stereo Soundstage Expander (0.0 mono .. 1.8 ultra-wide)
//   -> Zero-Allocation Float64 Binaural Headphone Crossfeed (off / monitors-60 / nearfield-45)
//   -> 1.5 ms True-Peak Lookahead Soft-Knee Brickwall Safety Limiter (-0.2 dBFS ceiling, 2x cubic/linear ISP)
//   -> Delay-Matched Click-Free A/B Dry Bypass Crossfader

export const ISO_GRAPHIC_FREQS = Object.freeze([
  31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000,
]);

export const PARAMETRIC_DEFAULT_BANDS = Object.freeze([
  Object.freeze({ id: 'lowShelf', type: 'lowshelf', freq: 80, gainDb: 0, q: 0.707 }),
  Object.freeze({ id: 'lowMid', type: 'peaking', freq: 320, gainDb: 0, q: 1.0 }),
  Object.freeze({ id: 'highMid', type: 'peaking', freq: 2800, gainDb: 0, q: 1.0 }),
  Object.freeze({ id: 'highShelf', type: 'highshelf', freq: 10000, gainDb: 0, q: 0.707 }),
]);

export const MASTERING_CEILING_DB = -0.2;
export const MASTERING_CEILING_LINEAR = 0.9772372209558107; // 10^(-0.2 / 20), strictly <= 0.978
export const LOOKAHEAD_MS = 1.5;

export const CROSSFEED_MODES = Object.freeze(['off', 'monitors-60', 'nearfield-45']);

export function normalizeCrossfeedMode(mode) {
  const key = String(mode ?? '').trim().toLowerCase();
  if (key === 'monitors-60' || key === 'monitors60' || key === '60' || key === 'monitors' || key === 'studio') {
    return 'monitors-60';
  }
  if (key === 'nearfield-45' || key === 'nearfield45' || key === '45' || key === 'nearfield' || key === 'subtle') {
    return 'nearfield-45';
  }
  return 'off';
}

/**
 * Pure zero-allocation mastering DSP processor using Float64Array biquad coefficients
 * and Direct Form II Transposed filter states.
 * IMPORTANT: Must remain completely self-contained (zero references to module-level variables)
 * so MasteringDspKernel.toString() compiles cleanly inside AudioWorkletGlobalScope.
 */
export class MasteringDspKernel {
  constructor(sampleRate = 48000) {
    this.isoFreqs = new Float64Array([31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
    this.ceilingLinear = 0.9772372209558107; // -0.2 dBFS
    this.userCeilingDb = -0.2;
    this.userCeilingLinear = this.ceilingLinear;

    // 10-band ISO Graphic EQ (±12 dB, constant Q = 1.414)
    this.geqGains = new Float64Array(10);
    this.geqCoeffs = new Float64Array(10 * 5);
    this.geqState = new Float64Array(10 * 4);
    this.geqActive = new Uint8Array(10);
    this.eqBypass = false;

    // 4-band Parametric Mastering EQ (Low Shelf, Low-Mid Peak, High-Mid Peak, High Shelf)
    this.peqTypes = ['lowshelf', 'peaking', 'peaking', 'highshelf'];
    this.peqFreqs = new Float64Array([80, 320, 2800, 10000]);
    this.peqGains = new Float64Array(4);
    this.peqQs = new Float64Array([0.707, 1.0, 1.0, 0.707]);
    this.peqCoeffs = new Float64Array(4 * 5);
    this.peqState = new Float64Array(4 * 4);
    this.peqActive = new Uint8Array(4);

    // 10-band Float64 AutoEQ Calibration biquad bank (orthogonal to eqBypass / geq / peq)
    this.calTypes = new Array(10).fill('peaking');
    this.calFreqs = new Float64Array([31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
    this.calGains = new Float64Array(10);
    this.calQs = new Float64Array(10);
    this.calQs.fill(1.4142135623730951);
    this.calCoeffs = new Float64Array(10 * 5);
    this.calState = new Float64Array(10 * 4);
    this.calActive = new Uint8Array(10);
    this.calBandCount = 0;
    this.calPreampDb = 0.0;
    this.calPreampLin = 1.0;
    this.calProfileActive = false;
    this.calBypass = false;

    // Sony DBFB Dynamic Bass Synthesis
    this.dbfbEnabled = false;
    this.dbfbFreq = 62;
    this.dbfbAmount = 0.75; // 0..1
    this.dbfbShelfCoeffs = new Float64Array(5);
    this.dbfbShelfState = new Float64Array(4);
    this.dbfbLpCoeffs = new Float64Array(5);
    this.dbfbLpState = new Float64Array(4);
    this.dbfbRmsEnv = 0;
    this.dbfbDcXL = 0;
    this.dbfbDcYL = 0;
    this.dbfbDcXR = 0;
    this.dbfbDcYR = 0;
    this.dbfbCtrlCount = 0;

    // DSEE Harmonic Air High-Shelf (+3.8 dB @ 10.5 kHz)
    this.dseeEnabled = false;
    this.dseeCoeffs = new Float64Array(5);
    this.dseeState = new Float64Array(4);

    // M/S Stereo Soundstage Expander (0.0 mono .. 1.8 ultra-wide)
    this.targetWidth = 1.0;
    this.curWidth = 1.0;

    // Zero-Allocation Float64 Binaural Headphone Crossfeed ('off' | 'monitors-60' | 'nearfield-45')
    this.crossfeedMode = 'off';
    this.xfBufL = new Float64Array(256);
    this.xfBufR = new Float64Array(256);
    this.xfIdx = 0;
    this.xfLpDirectL = 0;
    this.xfLpDirectR = 0;
    this.xfLpDelL = 0;
    this.xfLpDelR = 0;
    this.xfLpCoeff = 1 - Math.exp((-2 * Math.PI * 700) / 48000);
    this.xfDelaySamples = 0.000300 * 48000;
    this.xfGainCross = 0.0;
    this.xfShelfCoeffs = new Float64Array(5);
    this.xfShelfState = new Float64Array(4);

    // Delay-matched A/B Dry Bypass Crossfader
    this.abDry = false;
    this.abMix = 0.0; // 0 = wet processed, 1 = aligned dry
    this._hasProcessed = false;

    // 4-point cubic Hermite history for 2x inter-sample peak detection
    this.hL0 = 0; this.hL1 = 0; this.hL2 = 0; this.hL3 = 0;
    this.hR0 = 0; this.hR1 = 0; this.hR2 = 0; this.hR3 = 0;

    // Limiter gain envelopes
    this.limGain = 1.0;
    this.limSlowGain = 1.0;
    this.lastGainReductionDb = 0.0;
    this.lastPeakOut = 0.0;

    // Sample-rate-dependent buffers & coefficients
    this.sampleRate = 48000;
    this.lookaheadSamples = 72;
    this.ringIdx = 0;
    this.sampleCounter = 0;
    this.limBufL = new Float64Array(72);
    this.limBufR = new Float64Array(72);
    this.dryBufL = new Float64Array(72);
    this.dryBufR = new Float64Array(72);
    this.dqCap = 128;
    this.dqMask = 127;
    this.dqHead = 0;
    this.dqTail = 0;
    this.dqIdx = new Float64Array(128);
    this.dqVal = new Float64Array(128);

    this.setSampleRate(sampleRate);
  }

  setSampleRate(sampleRate) {
    const raw = Number(sampleRate);
    const sr = Number.isFinite(raw) ? Math.max(8000, Math.min(384000, Math.round(raw))) : 48000;
    this.sampleRate = sr;

    // Exact 1.5 ms pre-allocated lookahead stereo ring buffer
    const look = Math.max(8, Math.round(sr * 0.0015));
    if (look !== this.lookaheadSamples || this.limBufL.length !== look) {
      this.lookaheadSamples = look;
      this.limBufL = new Float64Array(look);
      this.limBufR = new Float64Array(look);
      this.dryBufL = new Float64Array(look);
      this.dryBufR = new Float64Array(look);
      let cap = 16;
      while (cap < look + 4) cap <<= 1;
      this.dqCap = cap;
      this.dqMask = cap - 1;
      this.dqIdx = new Float64Array(cap);
      this.dqVal = new Float64Array(cap);
    }

    // Time constants calibrated at native sample rate
    this.widthCoeff = 1 - Math.exp(-1 / (sr * 0.008));
    this.abStep = 1 / Math.max(16, Math.round(sr * 0.010)); // 10 ms click-free linear crossfade
    this.dbfbRmsCoeff = 1 - Math.exp(-1 / (sr * 0.080));
    this.xfLpCoeff = 1 - Math.exp((-2 * Math.PI * 700) / sr);
    this.limAttCoeff = 1 - Math.exp(-5.0 / this.lookaheadSamples);
    this.limFastRelCoeff = 1 - Math.exp(-1 / (sr * 0.045));
    this.limSlowRelCoeff = 1 - Math.exp(-1 / (sr * 0.180));
    this.limSlowTrackCoeff = 1 - Math.exp(-1 / (sr * 0.120));

    this._recomputeAllCoeffs();
    this.reset();
    return sr;
  }

  reset() {
    this.geqState.fill(0);
    this.peqState.fill(0);
    this.calState.fill(0);
    this.dbfbShelfState.fill(0);
    this.dbfbLpState.fill(0);
    this.dseeState.fill(0);
    this.xfBufL.fill(0);
    this.xfBufR.fill(0);
    this.xfIdx = 0;
    this.xfLpDirectL = 0;
    this.xfLpDirectR = 0;
    this.xfLpDelL = 0;
    this.xfLpDelR = 0;
    this.xfShelfState.fill(0);
    this.limBufL.fill(0);
    this.limBufR.fill(0);
    this.dryBufL.fill(0);
    this.dryBufR.fill(0);
    this.dqIdx.fill(0);
    this.dqVal.fill(1);
    this.dqHead = 0;
    this.dqTail = 0;
    this.ringIdx = 0;
    this.sampleCounter = 0;
    this.hL0 = 0; this.hL1 = 0; this.hL2 = 0; this.hL3 = 0;
    this.hR0 = 0; this.hR1 = 0; this.hR2 = 0; this.hR3 = 0;
    this.dbfbRmsEnv = 0;
    this.dbfbDcXL = 0; this.dbfbDcYL = 0;
    this.dbfbDcXR = 0; this.dbfbDcYR = 0;
    this.dbfbCtrlCount = 0;
    this.limGain = 1.0;
    this.limSlowGain = 1.0;
    this.lastGainReductionDb = 0.0;
    this.lastPeakOut = 0.0;
    this.curWidth = this.targetWidth;
    this.abMix = this.abDry ? 1.0 : 0.0;
    this._hasProcessed = false;
  }

  _writeRbjCoeffs(out, offset, type, freqHz, qVal, gainDb) {
    const sr = this.sampleRate;
    const f0 = Math.max(10, Math.min(sr * 0.485, Number(freqHz) || 1000));
    const Q = Math.max(0.15, Math.min(18.0, Number(qVal) || 0.707));
    const db = Number.isFinite(gainDb) ? gainDb : 0;

    if ((type === 'peaking' || type === 'lowshelf' || type === 'highshelf') && Math.abs(db) < 1e-4) {
      out[offset] = 1;
      out[offset + 1] = 0;
      out[offset + 2] = 0;
      out[offset + 3] = 0;
      out[offset + 4] = 0;
      return;
    }

    const A = Math.pow(10, db / 40);
    const w0 = (2 * Math.PI * f0) / sr;
    const cosw = Math.cos(w0);
    const sinw = Math.sin(w0);
    const alpha = sinw / (2 * Q);

    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
    if (type === 'lowshelf') {
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) - (A - 1) * cosw + twoSqrtAAlpha);
      b1 = 2 * A * ((A - 1) - (A + 1) * cosw);
      b2 = A * ((A + 1) - (A - 1) * cosw - twoSqrtAAlpha);
      a0 = (A + 1) + (A - 1) * cosw + twoSqrtAAlpha;
      a1 = -2 * ((A - 1) + (A + 1) * cosw);
      a2 = (A + 1) + (A - 1) * cosw - twoSqrtAAlpha;
    } else if (type === 'highshelf') {
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) + (A - 1) * cosw + twoSqrtAAlpha);
      b1 = -2 * A * ((A - 1) + (A + 1) * cosw);
      b2 = A * ((A + 1) + (A - 1) * cosw - twoSqrtAAlpha);
      a0 = (A + 1) - (A - 1) * cosw + twoSqrtAAlpha;
      a1 = 2 * ((A - 1) - (A + 1) * cosw);
      a2 = (A + 1) - (A - 1) * cosw - twoSqrtAAlpha;
    } else if (type === 'lowpass') {
      b0 = (1 - cosw) * 0.5;
      b1 = 1 - cosw;
      b2 = (1 - cosw) * 0.5;
      a0 = 1 + alpha;
      a1 = -2 * cosw;
      a2 = 1 - alpha;
    } else {
      // peaking
      b0 = 1 + alpha * A;
      b1 = -2 * cosw;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cosw;
      a2 = 1 - alpha / A;
    }

    const invA0 = 1 / a0;
    out[offset] = b0 * invA0;
    out[offset + 1] = b1 * invA0;
    out[offset + 2] = b2 * invA0;
    out[offset + 3] = a1 * invA0;
    out[offset + 4] = a2 * invA0;
  }

  _recomputeAllCoeffs() {
    for (let i = 0; i < 10; i++) {
      this._recomputeGeqBand(i);
    }
    for (let i = 0; i < 4; i++) {
      this._recomputePeqBand(i);
    }
    for (let i = 0; i < 10; i++) {
      this._recomputeCalBand(i);
    }
    this._updateDbfbCoeffs();
    this._writeRbjCoeffs(this.dbfbLpCoeffs, 0, 'lowpass', 110, 0.707, 0);
    this._writeRbjCoeffs(this.dseeCoeffs, 0, 'highshelf', 10500, 0.707, 3.8);
    this._recomputeCrossfeedCoeffs();
  }

  _recomputeCrossfeedCoeffs() {
    const sr = this.sampleRate;
    const mode = this.crossfeedMode;
    this.xfLpCoeff = 1 - Math.exp((-2 * Math.PI * 700) / sr);
    if (mode === 'monitors-60') {
      this.xfDelaySamples = Math.max(1, Math.min(254, 0.000300 * sr));
      this.xfGainCross = 0.30;
      // Subtle low-shelf center-bass compensation (180 Hz) keeping correlated 20-120 Hz mono strictly within +-0.08 dB
      this._writeRbjCoeffs(this.xfShelfCoeffs, 0, 'lowshelf', 180, 0.707, 0.08);
    } else if (mode === 'nearfield-45') {
      this.xfDelaySamples = Math.max(1, Math.min(254, 0.000260 * sr));
      this.xfGainCross = 0.22;
      this._writeRbjCoeffs(this.xfShelfCoeffs, 0, 'lowshelf', 180, 0.707, 0.05);
    } else {
      this.xfDelaySamples = Math.max(1, Math.min(254, 0.000300 * sr));
      this.xfGainCross = 0.0;
      this._writeRbjCoeffs(this.xfShelfCoeffs, 0, 'lowshelf', 140, 0.707, 0);
    }
  }

  _recomputeGeqBand(idx) {
    const g = this.geqGains[idx];
    const active = Math.abs(g) > 1e-4 ? 1 : 0;
    this.geqActive[idx] = active;
    // Constant-Q octave spacing: Q = sqrt(2) for crisp non-ringing 10-band graphic EQ
    this._writeRbjCoeffs(this.geqCoeffs, idx * 5, 'peaking', this.isoFreqs[idx], 1.4142135623730951, g);
  }

  _recomputePeqBand(idx) {
    const g = this.peqGains[idx];
    this.peqActive[idx] = Math.abs(g) > 1e-4 ? 1 : 0;
    this._writeRbjCoeffs(this.peqCoeffs, idx * 5, this.peqTypes[idx], this.peqFreqs[idx], this.peqQs[idx], g);
  }

  _recomputeCalBand(idx) {
    const g = this.calGains[idx];
    this.calActive[idx] = (idx < this.calBandCount && Math.abs(g) > 1e-4) ? 1 : 0;
    this._writeRbjCoeffs(this.calCoeffs, idx * 5, this.calTypes[idx], this.calFreqs[idx], this.calQs[idx], g);
  }

  _updateDbfbCoeffs() {
    // RMS-compensated low-shelf boost: richer at quiet listening levels, disciplined on heavy sub peaks
    const comp = Math.max(0.45, Math.min(1.0, 1.0 - Math.max(0, this.dbfbRmsEnv - 0.14) * 1.15));
    const gainDb = this.dbfbEnabled ? (6.4 * this.dbfbAmount * comp) : 0;
    this._writeRbjCoeffs(this.dbfbShelfCoeffs, 0, 'lowshelf', this.dbfbFreq, 0.78, gainDb);
  }

  setGraphicEqBand(idx, db) {
    if (idx < 0 || idx >= 10) return 0;
    const n = Number(db);
    const clamped = Math.max(-12, Math.min(12, Number.isFinite(n) ? n : 0));
    this.geqGains[idx] = clamped;
    this._recomputeGeqBand(idx);
    return clamped;
  }

  setGraphicEq10(gains) {
    if (!gains || typeof gains.length !== 'number') return this.geqGains;
    const len = Math.min(10, gains.length);
    for (let i = 0; i < len; i++) {
      this.setGraphicEqBand(i, gains[i]);
    }
    return this.geqGains;
  }

  /**
   * Backward-compatible 5-band [60, 230, 910, 3600, 12000] Hz mapping cleanly into the 10-band ISO graphic EQ.
   */
  setEqGains5(gains) {
    if (!gains || typeof gains.length !== 'number') return this.geqGains;
    const g0 = Number.isFinite(Number(gains[0])) ? Number(gains[0]) : 0;
    const g1 = Number.isFinite(Number(gains[1])) ? Number(gains[1]) : 0;
    const g2 = Number.isFinite(Number(gains[2])) ? Number(gains[2]) : 0;
    const g3 = Number.isFinite(Number(gains[3])) ? Number(gains[3]) : 0;
    const g4 = Number.isFinite(Number(gains[4])) ? Number(gains[4]) : 0;

    const mapped = [
      0.86 * g0,
      0.86 * g0,
      0.20 * g0 + 0.24 * g1,
      0.92 * g1,
      0.18 * g1 + 0.18 * g2,
      0.92 * g2,
      0.18 * g2 + 0.20 * g3,
      0.92 * g3,
      0.16 * g3 + 0.28 * g4,
      0.92 * g4,
    ];
    for (let i = 0; i < 10; i++) {
      this.setGraphicEqBand(i, mapped[i]);
    }
    return this.geqGains;
  }

  setParametricBand(idx, cfg = {}) {
    if (idx < 0 || idx >= 4 || !cfg || typeof cfg !== 'object') return null;
    if (cfg.type === 'lowshelf' || cfg.type === 'peaking' || cfg.type === 'highshelf') {
      this.peqTypes[idx] = cfg.type;
    }
    if (cfg.freq !== undefined) {
      const f = Number(cfg.freq);
      if (Number.isFinite(f)) {
        this.peqFreqs[idx] = Math.max(20, Math.min(Math.min(20000, this.sampleRate * 0.48), f));
      }
    }
    if (cfg.gainDb !== undefined || cfg.gain !== undefined) {
      const g = Number(cfg.gainDb !== undefined ? cfg.gainDb : cfg.gain);
      if (Number.isFinite(g)) {
        this.peqGains[idx] = Math.max(-18, Math.min(18, g));
      }
    }
    if (cfg.q !== undefined) {
      const q = Number(cfg.q);
      if (Number.isFinite(q)) {
        this.peqQs[idx] = Math.max(0.2, Math.min(16, q));
      }
    }
    this._recomputePeqBand(idx);
    return {
      type: this.peqTypes[idx],
      freq: this.peqFreqs[idx],
      gainDb: this.peqGains[idx],
      q: this.peqQs[idx],
    };
  }

  setParametricEq4(bands) {
    if (!Array.isArray(bands)) return;
    const len = Math.min(4, bands.length);
    for (let i = 0; i < len; i++) {
      if (bands[i]) this.setParametricBand(i, bands[i]);
    }
  }

  setBypassEq(on) {
    this.eqBypass = Boolean(on);
    return this.eqBypass;
  }

  setCalibrationProfile(profile = null) {
    if (!profile || profile.ok === false || !Array.isArray(profile.filters) || profile.filters.length === 0) {
      return this.clearCalibrationProfile();
    }
    this.calActive.fill(0);
    this.calGains.fill(0);
    this.calState.fill(0);

    const rawPre = Number(profile.preampDb);
    const preampDb = Number.isFinite(rawPre) ? Math.max(-24, Math.min(12, rawPre)) : 0;
    this.calPreampDb = preampDb;
    this.calPreampLin = Math.abs(preampDb) > 1e-4 ? Math.pow(10, preampDb / 20) : 1.0;

    let count = 0;
    for (let i = 0; i < profile.filters.length && count < 10; i++) {
      const f = profile.filters[i];
      if (!f || f.enabled === false) continue;
      const type = (f.type === 'lowshelf' || f.type === 'highshelf' || f.type === 'peaking')
        ? f.type
        : 'peaking';
      const freqRaw = Number(f.freq);
      const gainRaw = Number(f.gainDb !== undefined ? f.gainDb : f.gain);
      const qRaw = Number(f.q);
      this.calTypes[count] = type;
      this.calFreqs[count] = Number.isFinite(freqRaw)
        ? Math.max(10, Math.min(this.sampleRate * 0.485, freqRaw))
        : 1000;
      this.calGains[count] = Number.isFinite(gainRaw) ? Math.max(-24, Math.min(24, gainRaw)) : 0;
      this.calQs[count] = Number.isFinite(qRaw) ? Math.max(0.15, Math.min(18.0, qRaw)) : 1.4142135623730951;
      count++;
    }

    this.calBandCount = count;
    for (let i = 0; i < 10; i++) {
      this._recomputeCalBand(i);
    }
    this.calProfileActive = count > 0 || Math.abs(this.calPreampDb) > 1e-4;
    return this.calProfileActive;
  }

  clearCalibrationProfile() {
    this.calBandCount = 0;
    this.calGains.fill(0);
    this.calActive.fill(0);
    this.calState.fill(0);
    this.calPreampDb = 0.0;
    this.calPreampLin = 1.0;
    this.calProfileActive = false;
    for (let i = 0; i < 10; i++) {
      this.calTypes[i] = 'peaking';
      this.calFreqs[i] = this.isoFreqs[i];
      this.calQs[i] = 1.4142135623730951;
      this._recomputeCalBand(i);
    }
    return false;
  }

  setCalibrationBypass(on) {
    this.calBypass = Boolean(on);
    return this.calBypass;
  }

  setDbfb(enabled, amountOrFreq) {
    this.dbfbEnabled = Boolean(enabled);
    if (amountOrFreq !== undefined && Number.isFinite(Number(amountOrFreq))) {
      const v = Number(amountOrFreq);
      if (v > 2.0) {
        this.dbfbFreq = Math.max(35, Math.min(160, v));
      } else {
        this.dbfbAmount = Math.max(0, Math.min(1, v));
      }
    }
    this._updateDbfbCoeffs();
    return this.dbfbEnabled;
  }

  setDbfbParams({ enabled, freq, amount } = {}) {
    if (enabled !== undefined) this.dbfbEnabled = Boolean(enabled);
    if (freq !== undefined && Number.isFinite(Number(freq))) {
      this.dbfbFreq = Math.max(35, Math.min(160, Number(freq)));
    }
    if (amount !== undefined && Number.isFinite(Number(amount))) {
      this.dbfbAmount = Math.max(0, Math.min(1, Number(amount)));
    }
    this._updateDbfbCoeffs();
    return { enabled: this.dbfbEnabled, freq: this.dbfbFreq, amount: this.dbfbAmount };
  }

  setDsee(enabled) {
    this.dseeEnabled = Boolean(enabled);
    return this.dseeEnabled;
  }

  setStereoWidth(width) {
    const n = Number(width);
    this.targetWidth = Math.max(0.0, Math.min(1.8, Number.isFinite(n) ? n : 1.0));
    if (!this._hasProcessed) this.curWidth = this.targetWidth;
    return this.targetWidth;
  }

  setCrossfeedMode(mode) {
    const key = String(mode ?? '').trim().toLowerCase();
    let next = 'off';
    if (key === 'monitors-60' || key === 'monitors60' || key === '60' || key === 'monitors' || key === 'studio') {
      next = 'monitors-60';
    } else if (key === 'nearfield-45' || key === 'nearfield45' || key === '45' || key === 'nearfield' || key === 'subtle') {
      next = 'nearfield-45';
    }
    const prev = this.crossfeedMode;
    this.crossfeedMode = next;
    this._recomputeCrossfeedCoeffs();
    if (next !== prev && (next === 'off' || prev === 'off')) {
      this.xfBufL.fill(0);
      this.xfBufR.fill(0);
      this.xfIdx = 0;
      this.xfLpDirectL = 0;
      this.xfLpDirectR = 0;
      this.xfLpDelL = 0;
      this.xfLpDelR = 0;
      this.xfShelfState.fill(0);
    }
    return this.crossfeedMode;
  }

  getCrossfeedMode() {
    return this.crossfeedMode;
  }

  setLimiterCeilingDb(db) {
    const n = Number(db);
    const clamped = Math.max(-36, Math.min(-0.2, Number.isFinite(n) ? n : -0.2));
    this.userCeilingDb = clamped;
    this.userCeilingLinear = Math.min(this.ceilingLinear, Math.pow(10, clamped / 20));
    return this.userCeilingDb;
  }

  setAbDry(on, opts) {
    const next = Boolean(on);
    this.abDry = next;
    if ((opts && opts.snap) || !this._hasProcessed) {
      this.abMix = next ? 1.0 : 0.0;
    }
    return this.abDry;
  }

  getLatencySamples() {
    return this.lookaheadSamples;
  }

  getGainReductionDb() {
    return this.lastGainReductionDb;
  }

  getState() {
    return {
      sampleRate: this.sampleRate,
      lookaheadSamples: this.lookaheadSamples,
      ceilingDb: this.userCeilingDb,
      ceilingLinear: this.userCeilingLinear,
      geqGains: Array.from(this.geqGains),
      parametricBands: [0, 1, 2, 3].map((i) => ({
        type: this.peqTypes[i],
        freq: this.peqFreqs[i],
        gainDb: this.peqGains[i],
        q: this.peqQs[i],
      })),
      eqBypass: this.eqBypass,
      calProfileActive: this.calProfileActive,
      calBypass: this.calBypass,
      calPreampDb: this.calPreampDb,
      calBandCount: this.calBandCount,
      dbfbEnabled: this.dbfbEnabled,
      dbfbFreq: this.dbfbFreq,
      dbfbAmount: this.dbfbAmount,
      dseeEnabled: this.dseeEnabled,
      stereoWidth: this.targetWidth,
      crossfeedMode: this.crossfeedMode,
      abDry: this.abDry,
      gainReductionDb: this.lastGainReductionDb,
    };
  }

  /**
   * Process one stereo frame block strictly in-place or into pre-allocated output arrays.
   * Zero heap allocations!
   */
  processBlock(inL, inR, outL, outR) {
    const n = inL.length;
    const srcR = inR || inL;
    const dstL = outL || inL;
    const dstR = outR || srcR;

    const geqC = this.geqCoeffs;
    const geqS = this.geqState;
    const geqA = this.geqActive;

    const peqC = this.peqCoeffs;
    const peqS = this.peqState;
    const peqA = this.peqActive;

    const calC = this.calCoeffs;
    const calS = this.calState;
    const calA = this.calActive;
    const calBandCount = this.calBandCount;
    const calPreampLin = this.calPreampLin;

    const dbfbSC = this.dbfbShelfCoeffs;
    const dbfbSS = this.dbfbShelfState;
    const dbfbLC = this.dbfbLpCoeffs;
    const dbfbLS = this.dbfbLpState;
    const dseeC = this.dseeCoeffs;
    const dseeS = this.dseeState;

    const limBufL = this.limBufL;
    const limBufR = this.limBufR;
    const dryBufL = this.dryBufL;
    const dryBufR = this.dryBufR;
    const lookLen = this.lookaheadSamples;
    const dqIdx = this.dqIdx;
    const dqVal = this.dqVal;
    const dqMask = this.dqMask;

    let ringIdx = this.ringIdx;
    let dqHead = this.dqHead;
    let dqTail = this.dqTail;
    let t = this.sampleCounter;

    let hL0 = this.hL0, hL1 = this.hL1, hL2 = this.hL2, hL3 = this.hL3;
    let hR0 = this.hR0, hR1 = this.hR1, hR2 = this.hR2, hR3 = this.hR3;

    let limGain = this.limGain;
    let limSlowGain = this.limSlowGain;
    const limAtt = this.limAttCoeff;
    const limFastRel = this.limFastRelCoeff;
    const limSlowRel = this.limSlowRelCoeff;
    const limSlowTrack = this.limSlowTrackCoeff;

    const ceil = this.userCeilingLinear;
    const knee = ceil * 0.92;
    const span = ceil - knee;

    const widthCoeff = this.widthCoeff;
    const targetWidth = this.targetWidth;
    let curWidth = this.curWidth;

    const abTarget = this.abDry ? 1.0 : 0.0;
    const abStep = this.abStep;
    let abMix = this.abMix;

    const doEq = !this.eqBypass;
    const doCal = this.calProfileActive && !this.calBypass;
    const doDbfb = this.dbfbEnabled && this.dbfbAmount > 1e-4;
    const doDsee = this.dseeEnabled;
    const dbfbAmt = this.dbfbAmount;
    const dbfbRmsCoeff = this.dbfbRmsCoeff;
    let dbfbRmsEnv = this.dbfbRmsEnv;
    let dbfbDcXL = this.dbfbDcXL, dbfbDcYL = this.dbfbDcYL;
    let dbfbDcXR = this.dbfbDcXR, dbfbDcYR = this.dbfbDcYR;
    let dbfbCtrlCount = this.dbfbCtrlCount;

    const doCrossfeed = this.crossfeedMode !== 'off' && this.xfGainCross > 1e-6;
    const xfBufL = this.xfBufL;
    const xfBufR = this.xfBufR;
    const xfLpCoeff = this.xfLpCoeff;
    const xfGainCross = this.xfGainCross;
    const xfShelfC = this.xfShelfCoeffs;
    const xfShelfS = this.xfShelfState;
    const xfDelaySamples = this.xfDelaySamples;
    const xfDelayInt = Math.floor(xfDelaySamples);
    const xfDelayFrac = xfDelaySamples - xfDelayInt;
    let xfIdx = this.xfIdx;
    let xfLpDirectL = this.xfLpDirectL;
    let xfLpDirectR = this.xfLpDirectR;
    let xfLpDelL = this.xfLpDelL;
    let xfLpDelR = this.xfLpDelR;

    let blockMinGain = 1.0;
    let blockPeakOut = 0.0;

    for (let i = 0; i < n; i++) {
      let rawL = inL[i];
      let rawR = srcR[i];
      if (!Number.isFinite(rawL)) rawL = 0;
      if (!Number.isFinite(rawR)) rawR = 0;

      let l = rawL;
      let r = rawR;

      // 1. 10-Band ISO Graphic EQ (Float64 Direct Form II Transposed)
      if (doEq) {
        for (let b = 0; b < 10; b++) {
          if (!geqA[b]) continue;
          const co = b * 5;
          const so = b * 4;
          const b0 = geqC[co], b1 = geqC[co + 1], b2 = geqC[co + 2], a1 = geqC[co + 3], a2 = geqC[co + 4];
          let z1L = geqS[so], z2L = geqS[so + 1];
          const yL = b0 * l + z1L;
          z1L = b1 * l - a1 * yL + z2L;
          z2L = b2 * l - a2 * yL;
          geqS[so] = z1L;
          geqS[so + 1] = z2L;
          l = yL;

          let z1R = geqS[so + 2], z2R = geqS[so + 3];
          const yR = b0 * r + z1R;
          z1R = b1 * r - a1 * yR + z2R;
          z2R = b2 * r - a2 * yR;
          geqS[so + 2] = z1R;
          geqS[so + 3] = z2R;
          r = yR;
        }

        // 2. 4-Band Parametric Mastering EQ (Float64 Direct Form II Transposed)
        for (let b = 0; b < 4; b++) {
          if (!peqA[b]) continue;
          const co = b * 5;
          const so = b * 4;
          const b0 = peqC[co], b1 = peqC[co + 1], b2 = peqC[co + 2], a1 = peqC[co + 3], a2 = peqC[co + 4];
          let z1L = peqS[so], z2L = peqS[so + 1];
          const yL = b0 * l + z1L;
          z1L = b1 * l - a1 * yL + z2L;
          z2L = b2 * l - a2 * yL;
          peqS[so] = z1L;
          peqS[so + 1] = z2L;
          l = yL;

          let z1R = peqS[so + 2], z2R = peqS[so + 3];
          const yR = b0 * r + z1R;
          z1R = b1 * r - a1 * yR + z2R;
          z2R = b2 * r - a2 * yR;
          peqS[so + 2] = z1R;
          peqS[so + 3] = z2R;
          r = yR;
        }
      }

      // 2b. Dedicated 10-Band AutoEQ Calibration Bank (orthogonal to eqBypass; bypassed by abDry)
      if (doCal) {
        if (calPreampLin !== 1.0) {
          l *= calPreampLin;
          r *= calPreampLin;
        }
        for (let b = 0; b < calBandCount; b++) {
          if (!calA[b]) continue;
          const co = b * 5;
          const so = b * 4;
          const b0 = calC[co], b1 = calC[co + 1], b2 = calC[co + 2], a1 = calC[co + 3], a2 = calC[co + 4];
          let z1L = calS[so], z2L = calS[so + 1];
          const yL = b0 * l + z1L;
          z1L = b1 * l - a1 * yL + z2L;
          z2L = b2 * l - a2 * yL;
          calS[so] = z1L;
          calS[so + 1] = z2L;
          l = yL;

          let z1R = calS[so + 2], z2R = calS[so + 3];
          const yR = b0 * r + z1R;
          z1R = b1 * r - a1 * yR + z2R;
          z2R = b2 * r - a2 * yR;
          calS[so + 2] = z1R;
          calS[so + 3] = z2R;
          r = yR;
        }
      }

      // 3. Sony DBFB Dynamic Bass Synthesis (RMS-compensated low-shelf + musical even-harmonic sub tanh)
      if (doDbfb) {
        const monoAbs = 0.5 * (Math.abs(l) + Math.abs(r));
        dbfbRmsEnv += (monoAbs - dbfbRmsEnv) * dbfbRmsCoeff;
        if ((++dbfbCtrlCount & 31) === 0) {
          this.dbfbRmsEnv = dbfbRmsEnv;
          this._updateDbfbCoeffs();
        }
        // RMS-compensated low-shelf (~62 Hz)
        {
          const b0 = dbfbSC[0], b1 = dbfbSC[1], b2 = dbfbSC[2], a1 = dbfbSC[3], a2 = dbfbSC[4];
          let z1L = dbfbSS[0], z2L = dbfbSS[1];
          const yL = b0 * l + z1L;
          z1L = b1 * l - a1 * yL + z2L;
          z2L = b2 * l - a2 * yL;
          dbfbSS[0] = z1L; dbfbSS[1] = z2L;

          let z1R = dbfbSS[2], z2R = dbfbSS[3];
          const yR = b0 * r + z1R;
          z1R = b1 * r - a1 * yR + z2R;
          z2R = b2 * r - a2 * yR;
          dbfbSS[2] = z1R; dbfbSS[3] = z2R;
          l = yL;
          r = yR;
        }
        // Sub-bass even-harmonic saturation branch (lowpassed @ 110 Hz, zero DC on silence)
        {
          const b0 = dbfbLC[0], b1 = dbfbLC[1], b2 = dbfbLC[2], a1 = dbfbLC[3], a2 = dbfbLC[4];
          let z1L = dbfbLS[0], z2L = dbfbLS[1];
          const subL = b0 * l + z1L;
          z1L = b1 * l - a1 * subL + z2L;
          z2L = b2 * l - a2 * subL;
          dbfbLS[0] = z1L; dbfbLS[1] = z2L;

          let z1R = dbfbLS[2], z2R = dbfbLS[3];
          const subR = b0 * r + z1R;
          z1R = b1 * r - a1 * subR + z2R;
          z2R = b2 * r - a2 * subR;
          dbfbLS[2] = z1R; dbfbLS[3] = z2R;

          const drive = 1.0 + dbfbAmt * 1.5;
          const levelScale = Math.min(1.0, dbfbRmsEnv * 2.5);
          const bias = 0.14 * dbfbAmt * levelScale;
          const biasOffset = Math.tanh(bias * drive);
          const satL = (Math.tanh((subL + bias) * drive) - biasOffset) * (0.24 * dbfbAmt);
          const satR = (Math.tanh((subR + bias) * drive) - biasOffset) * (0.24 * dbfbAmt);

          // Tiny 1-pole DC blocker on asymmetric harmonic injection
          const dL = satL - dbfbDcXL + 0.996 * dbfbDcYL;
          dbfbDcXL = satL; dbfbDcYL = dL;
          const dR = satR - dbfbDcXR + 0.996 * dbfbDcYR;
          dbfbDcXR = satR; dbfbDcYR = dR;

          l += dL;
          r += dR;
        }
      }

      // 4. DSEE Harmonic Air High-Shelf (+3.8 dB @ 10.5 kHz)
      if (doDsee) {
        const b0 = dseeC[0], b1 = dseeC[1], b2 = dseeC[2], a1 = dseeC[3], a2 = dseeC[4];
        let z1L = dseeS[0], z2L = dseeS[1];
        const yL = b0 * l + z1L;
        z1L = b1 * l - a1 * yL + z2L;
        z2L = b2 * l - a2 * yL;
        dseeS[0] = z1L; dseeS[1] = z2L;
        l = yL;

        let z1R = dseeS[2], z2R = dseeS[3];
        const yR = b0 * r + z1R;
        z1R = b1 * r - a1 * yR + z2R;
        z2R = b2 * r - a2 * yR;
        dseeS[2] = z1R; dseeS[3] = z2R;
        r = yR;
      }

      // 5. Mid/Side Stereo Soundstage Expander (0.0 mono .. 1.8 ultra-wide)
      curWidth += (targetWidth - curWidth) * widthCoeff;
      if (Math.abs(curWidth - 1.0) > 1e-6) {
        const mid = 0.5 * (l + r);
        const side = 0.5 * (l - r) * curWidth;
        l = mid + side;
        r = mid - side;
      }

      // 5b. Zero-Allocation Float64 Binaural Headphone Crossfeed (differential Bauer/Meier + 700 Hz head-shadow LP + subtle 140 Hz shelf)
      if (doCrossfeed) {
        xfBufL[xfIdx] = l;
        xfBufR[xfIdx] = r;
        const i0 = (xfIdx - xfDelayInt) & 255;
        const i1 = (i0 - 1) & 255;
        const delXfL = xfBufL[i0] + (xfBufL[i1] - xfBufL[i0]) * xfDelayFrac;
        const delXfR = xfBufR[i0] + (xfBufR[i1] - xfBufR[i0]) * xfDelayFrac;
        xfIdx = (xfIdx + 1) & 255;

        xfLpDirectL += (l - xfLpDirectL) * xfLpCoeff;
        xfLpDirectR += (r - xfLpDirectR) * xfLpCoeff;
        xfLpDelL += (delXfL - xfLpDelL) * xfLpCoeff;
        xfLpDelR += (delXfR - xfLpDelR) * xfLpCoeff;

        const outXfL = l + xfGainCross * (xfLpDelR - xfLpDirectL);
        const outXfR = r + xfGainCross * (xfLpDelL - xfLpDirectR);

        // Subtle low-shelf center-bass compensation (~140 Hz)
        const sb0 = xfShelfC[0], sb1 = xfShelfC[1], sb2 = xfShelfC[2], sa1 = xfShelfC[3], sa2 = xfShelfC[4];
        let sz1L = xfShelfS[0], sz2L = xfShelfS[1];
        const ySL = sb0 * outXfL + sz1L;
        sz1L = sb1 * outXfL - sa1 * ySL + sz2L;
        sz2L = sb2 * outXfL - sa2 * ySL;
        xfShelfS[0] = sz1L; xfShelfS[1] = sz2L;

        let sz1R = xfShelfS[2], sz2R = xfShelfS[3];
        const ySR = sb0 * outXfR + sz1R;
        sz1R = sb1 * outXfR - sa1 * ySR + sz2R;
        sz2R = sb2 * outXfR - sa2 * ySR;
        xfShelfS[2] = sz1R; xfShelfS[3] = sz2R;

        l = ySL;
        r = ySR;
      }

      if (!Number.isFinite(l)) l = 0;
      if (!Number.isFinite(r)) r = 0;

      // 6. Lookahead Ring Buffers (exact delay match between processed wet & raw dry)
      const delL = limBufL[ringIdx];
      const delR = limBufR[ringIdx];
      const dryL = dryBufL[ringIdx];
      const dryR = dryBufR[ringIdx];
      limBufL[ringIdx] = l;
      limBufR[ringIdx] = r;
      dryBufL[ringIdx] = rawL;
      dryBufR[ringIdx] = rawR;
      ringIdx++;
      if (ringIdx >= lookLen) ringIdx = 0;

      // 2x midpoint cubic Hermite + linear inter-sample peak detector
      hL0 = hL1; hL1 = hL2; hL2 = hL3; hL3 = l;
      hR0 = hR1; hR1 = hR2; hR2 = hR3; hR3 = r;
      const midCubL = 0.5625 * (hL1 + hL2) - 0.0625 * (hL0 + hL3);
      const midCubR = 0.5625 * (hR1 + hR2) - 0.0625 * (hR0 + hR3);
      const midLinL = 0.5 * (hL1 + hL2);
      const midLinR = 0.5 * (hR1 + hR2);

      let detPeak = Math.abs(l);
      let tmp = Math.abs(r); if (tmp > detPeak) detPeak = tmp;
      tmp = Math.abs(midCubL); if (tmp > detPeak) detPeak = tmp;
      tmp = Math.abs(midCubR); if (tmp > detPeak) detPeak = tmp;
      tmp = Math.abs(midLinL); if (tmp > detPeak) detPeak = tmp;
      tmp = Math.abs(midLinR); if (tmp > detPeak) detPeak = tmp;

      const reqGain = detPeak > ceil ? (ceil / detPeak) : 1.0;

      // Monotonic sliding-window minimum over lookaheadSamples (O(1) amortized, zero alloc)
      while (dqHead !== dqTail && dqVal[(dqTail - 1) & dqMask] >= reqGain) {
        dqTail = (dqTail - 1) & dqMask;
      }
      dqIdx[dqTail] = t;
      dqVal[dqTail] = reqGain;
      dqTail = (dqTail + 1) & dqMask;
      while (dqHead !== dqTail && (t - dqIdx[dqHead]) >= lookLen) {
        dqHead = (dqHead + 1) & dqMask;
      }
      const winMinGain = dqVal[dqHead];
      t++;

      // Fast attack / program-dependent smooth release
      if (winMinGain < limGain) {
        limGain += (winMinGain - limGain) * limAtt;
      } else {
        // Blend between fast transient recovery (45ms) and slower sustained release (180ms)
        const sustain = Math.max(0, Math.min(1, (1.0 - limSlowGain) * 2.2));
        const relCoeff = limFastRel + (limSlowRel - limFastRel) * sustain;
        limGain += (winMinGain - limGain) * relCoeff;
      }
      limSlowGain += (limGain - limSlowGain) * limSlowTrack;
      if (limGain < blockMinGain) blockMinGain = limGain;

      let outWL = delL * limGain;
      let outWR = delR * limGain;

      // Final soft-knee brickwall safety clamp strictly <= ceil (-0.2 dBFS <= 0.978)
      const axL = Math.abs(outWL);
      if (axL > knee) {
        const y = knee + span * Math.tanh((axL - knee) / span);
        outWL = outWL >= 0 ? (y > ceil ? ceil : y) : (y > ceil ? -ceil : -y);
      }
      const axR = Math.abs(outWR);
      if (axR > knee) {
        const y = knee + span * Math.tanh((axR - knee) / span);
        outWR = outWR >= 0 ? (y > ceil ? ceil : y) : (y > ceil ? -ceil : -y);
      }

      if (!Number.isFinite(outWL)) outWL = 0;
      if (!Number.isFinite(outWR)) outWR = 0;

      // 7. Delay-Matched Click-Free A/B Dry Bypass Crossfader
      if (abMix < abTarget) {
        abMix += abStep;
        if (abMix > abTarget) abMix = abTarget;
      } else if (abMix > abTarget) {
        abMix -= abStep;
        if (abMix < abTarget) abMix = abTarget;
      }

      let finalL;
      let finalR;
      if (abMix >= 1.0) {
        finalL = dryL;
        finalR = dryR;
      } else if (abMix <= 0.0) {
        finalL = outWL;
        finalR = outWR;
      } else {
        finalL = outWL + (dryL - outWL) * abMix;
        finalR = outWR + (dryR - outWR) * abMix;
      }

      dstL[i] = finalL;
      dstR[i] = finalR;

      const pkL = Math.abs(finalL);
      const pkR = Math.abs(finalR);
      if (pkL > blockPeakOut) blockPeakOut = pkL;
      if (pkR > blockPeakOut) blockPeakOut = pkR;
    }

    // Flush subnormal states on silence so CPU never spikes on idle audio threads
    for (let i = 0; i < 40; i++) if (Math.abs(geqS[i]) < 1e-24) geqS[i] = 0;
    for (let i = 0; i < 16; i++) if (Math.abs(peqS[i]) < 1e-24) peqS[i] = 0;
    for (let i = 0; i < 40; i++) if (Math.abs(calS[i]) < 1e-24) calS[i] = 0;
    for (let i = 0; i < 4; i++) {
      if (Math.abs(dbfbSS[i]) < 1e-24) dbfbSS[i] = 0;
      if (Math.abs(dbfbLS[i]) < 1e-24) dbfbLS[i] = 0;
      if (Math.abs(dseeS[i]) < 1e-24) dseeS[i] = 0;
      if (Math.abs(xfShelfS[i]) < 1e-24) xfShelfS[i] = 0;
    }
    if (Math.abs(dbfbDcYL) < 1e-24) dbfbDcYL = 0;
    if (Math.abs(dbfbDcYR) < 1e-24) dbfbDcYR = 0;
    if (dbfbRmsEnv < 1e-24) dbfbRmsEnv = 0;
    if (Math.abs(xfLpDirectL) < 1e-24) xfLpDirectL = 0;
    if (Math.abs(xfLpDirectR) < 1e-24) xfLpDirectR = 0;
    if (Math.abs(xfLpDelL) < 1e-24) xfLpDelL = 0;
    if (Math.abs(xfLpDelR) < 1e-24) xfLpDelR = 0;

    this.ringIdx = ringIdx;
    this.dqHead = dqHead;
    this.dqTail = dqTail;
    this.sampleCounter = t;
    this.hL0 = hL0; this.hL1 = hL1; this.hL2 = hL2; this.hL3 = hL3;
    this.hR0 = hR0; this.hR1 = hR1; this.hR2 = hR2; this.hR3 = hR3;
    this.limGain = limGain;
    this.limSlowGain = limSlowGain;
    this.curWidth = curWidth;
    this.abMix = abMix;
    this.dbfbRmsEnv = dbfbRmsEnv;
    this.dbfbDcXL = dbfbDcXL; this.dbfbDcYL = dbfbDcYL;
    this.dbfbDcXR = dbfbDcXR; this.dbfbDcYR = dbfbDcYR;
    this.dbfbCtrlCount = dbfbCtrlCount;
    this.xfIdx = xfIdx;
    this.xfLpDirectL = xfLpDirectL;
    this.xfLpDirectR = xfLpDirectR;
    this.xfLpDelL = xfLpDelL;
    this.xfLpDelR = xfLpDelR;
    this.lastGainReductionDb = blockMinGain < 0.9999 ? (20 * Math.log10(Math.max(1e-6, blockMinGain))) : 0.0;
    this.lastPeakOut = blockPeakOut;
    this._hasProcessed = true;

    return blockPeakOut;
  }
}

export const MASTERING_WORKLET_SOURCE = `
${MasteringDspKernel.toString()}

class SonoraMasteringDspProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.kernel = new MasteringDspKernel(typeof sampleRate === 'number' ? sampleRate : 48000);
    this._telemBuf = new Float32Array(2);
    this._quantumCount = 0;

    if (opts.initialState) {
      this._applyMessage(opts.initialState);
    }

    this.port.onmessage = (e) => {
      if (e && e.data) this._applyMessage(e.data);
    };
  }

  _applyMessage(msg) {
    const k = this.kernel;
    if (msg.type === 'reset') {
      k.reset();
      return;
    }
    if (msg.graphicEq10) k.setGraphicEq10(msg.graphicEq10);
    if (msg.eqGains5) k.setEqGains5(msg.eqGains5);
    if (msg.parametricEq4) k.setParametricEq4(msg.parametricEq4);
    if (msg.type === 'parametricBand' && typeof msg.index === 'number') {
      k.setParametricBand(msg.index, msg.band || msg);
    }
    if (typeof msg.eqBypass === 'boolean') k.setBypassEq(msg.eqBypass);
    if (msg.clearCalibration) k.clearCalibrationProfile();
    if (msg.calibrationProfile !== undefined) k.setCalibrationProfile(msg.calibrationProfile);
    if (typeof msg.calibrationBypass === 'boolean') k.setCalibrationBypass(msg.calibrationBypass);
    if (msg.dbfb !== undefined) {
      if (typeof msg.dbfb === 'object' && msg.dbfb !== null) {
        k.setDbfbParams(msg.dbfb);
      } else {
        k.setDbfb(Boolean(msg.dbfb), msg.dbfbFreq !== undefined ? msg.dbfbFreq : msg.dbfbAmount);
      }
    }
    if (msg.dbfbFreq !== undefined || msg.dbfbAmount !== undefined) {
      k.setDbfbParams({ freq: msg.dbfbFreq, amount: msg.dbfbAmount });
    }
    if (typeof msg.dsee === 'boolean') k.setDsee(msg.dsee);
    if (typeof msg.stereoWidth === 'number') k.setStereoWidth(msg.stereoWidth);
    if (typeof msg.crossfeedMode === 'string') k.setCrossfeedMode(msg.crossfeedMode);
    if (typeof msg.ceilingDb === 'number') k.setLimiterCeilingDb(msg.ceilingDb);
    if (typeof msg.abDry === 'boolean') k.setAbDry(msg.abDry);
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output.length > 1 ? output[1] : outL;
    if (!input || input.length === 0 || !input[0]) {
      outL.fill(0);
      if (outR !== outL) outR.fill(0);
      return true;
    }
    const inL = input[0];
    const inR = input.length > 1 ? input[1] : inL;

    const peak = this.kernel.processBlock(inL, inR, outL, outR);
    if ((++this._quantumCount & 31) === 0) {
      const tb = this._telemBuf;
      tb[0] = this.kernel.lastGainReductionDb;
      tb[1] = peak;
      this.port.postMessage(tb);
    }
    return true;
  }
}

registerProcessor('sonora-mastering-dsp', SonoraMasteringDspProcessor);
`;

export function createMasteringWorkletBlobUrl() {
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return '';
  }
  const blob = new Blob([MASTERING_WORKLET_SOURCE], { type: 'application/javascript' });
  return URL.createObjectURL(blob);
}
