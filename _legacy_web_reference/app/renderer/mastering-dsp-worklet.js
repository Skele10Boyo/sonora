// Sonora — 32-Bit Mastering AudioWorklet & Zero-Allocation Float64 DSP Kernel
// Shared verbatim between Node offline verification and the real-time AudioWorkletProcessor
// ('sonora-mastering-dsp') via MasteringDspKernel.toString().
//
// Signal flow:
//   10-Band ISO Graphic EQ (Float64 DF2T)
//   -> 4-Band Parametric Mastering EQ (Float64 DF2T)
//   -> 3-Band Dynamic Mastering EQ (Float64 DF2T sidechain + ballistic envelope)
//   -> 10-Band Headphone AutoEQ Calibration Bank (orthogonal to eqBypass)
//   -> 12-Band Room / Speaker Correction Bank (Nyquist-decramped Float64 DF2T, orthogonal to AutoEQ & eqBypass)
//   -> Sony DBFB Dynamic Bass Servo (clean linear 3-stage RMS-controlled 56 Hz low-shelf, Q=0.76, max +6.0 dB)
//   -> DSEE Harmonic Air High-Shelf (+3.8 dB @ 10.5 kHz)
//   -> Mid/Side (M/S) Stereo Soundstage Expander (0.0 mono .. 1.8 ultra-wide)
//   -> Zero-Allocation Float64 Binaural Headphone Crossfeed (off / monitors-60 / nearfield-45)
//   -> 1.5 ms True-Peak Lookahead + 2x Polyphase Half-Band Oversampled Soft-Knee Clipper (-0.2 dBFS ceiling)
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

export const DYNAMIC_EQ_DEFAULT_BANDS = Object.freeze([
  Object.freeze({
    id: 'lowBoom',
    label: 'Low Boom',
    minFreq: 25,
    maxFreq: 160,
    type: 'peaking',
    freq: 85,
    q: 1.0,
    thresholdDb: -18,
    maxRangeDb: -6,
    attackMs: 12,
    releaseMs: 140,
    enabled: true,
  }),
  Object.freeze({
    id: 'harshness',
    label: 'Presence / De-Ess',
    minFreq: 2500,
    maxFreq: 6500,
    type: 'peaking',
    freq: 4200,
    q: 1.8,
    thresholdDb: -20,
    maxRangeDb: -6,
    attackMs: 6,
    releaseMs: 90,
    enabled: true,
  }),
  Object.freeze({
    id: 'airBand',
    label: 'Air Band',
    minFreq: 8000,
    maxFreq: 16000,
    type: 'highshelf',
    freq: 11500,
    q: 0.707,
    thresholdDb: -22,
    maxRangeDb: -4,
    attackMs: 8,
    releaseMs: 120,
    enabled: true,
  }),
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

    // 3-band Dynamic Mastering EQ (pre-allocated Float64 sidechain, ballistics & dynamic filters)
    this.dynEqEnabled = false;
    this.dynEqIds = ['lowBoom', 'harshness', 'airBand'];
    this.dynEqMinFreqs = new Float64Array([25, 2500, 8000]);
    this.dynEqMaxFreqs = new Float64Array([160, 6500, 16000]);
    this.dynEqTypes = ['peaking', 'peaking', 'highshelf'];
    this.dynEqFreqs = new Float64Array([85, 4200, 11500]);
    this.dynEqQs = new Float64Array([1.0, 1.8, 0.707]);
    this.dynEqThreshDb = new Float64Array([-18, -20, -22]);
    this.dynEqMaxRangeDb = new Float64Array([-6, -6, -4]);
    this.dynEqAttackMs = new Float64Array([12, 6, 8]);
    this.dynEqReleaseMs = new Float64Array([140, 90, 120]);
    this.dynEqBandEnabled = new Uint8Array([1, 1, 1]);
    this.dynEqAttCoeff = new Float64Array(3);
    this.dynEqRelCoeff = new Float64Array(3);
    this.dynEqEnv = new Float64Array(3);
    this.dynEqGainDb = new Float64Array(3);
    this.dynEqActive = new Uint8Array(3);
    this.dynEqScCoeffs = new Float64Array(3 * 5);
    this.dynEqScState = new Float64Array(3 * 4);
    this.dynEqFiltCoeffs = new Float64Array(3 * 5);
    this.dynEqFiltState = new Float64Array(3 * 4);
    this.dynEqCtrlCount = 0;

    // Dedicated 12-biquad Room / Speaker Correction Bank (orthogonal to AutoEQ, GEQ, PEQ, and eqBypass)
    this.roomEqTypes = new Array(12).fill('peaking');
    this.roomEqFreqs = new Float64Array([31.25, 62.5, 100, 160, 250, 500, 1000, 2000, 4000, 8000, 12000, 16000]);
    this.roomEqGains = new Float64Array(12);
    this.roomEqQs = new Float64Array(12);
    this.roomEqQs.fill(1.4142135623730951);
    this.roomEqCoeffs = new Float64Array(60);
    this.roomEqState = new Float64Array(48);
    this.roomEqActive = new Uint8Array(12);
    this.roomEqBandCount = 0;
    this.roomEqPreampDb = 0.0;
    this.roomEqPreampLin = 1.0;
    this.roomEqProfileActive = false;
    this.roomEqBypass = false;

    // Sony DBFB Dynamic Bass Servo (clean linear pole-anchored 2nd-order low-shelf)
    this.dbfbEnabled = false;
    this.dbfbFreq = 56;
    this.dbfbAmount = 1.0; // 0..1 (max +6.0 dB at low levels)
    this.dbfbShelfCoeffs = new Float64Array(5);
    this.dbfbShelfState = new Float64Array(4);
    this.dbfbLpCoeffs = new Float64Array(5);
    this.dbfbLpState = new Float64Array(2); // mono 130 Hz detector LP DF2T state
    this.dbfbMs1 = 0;
    this.dbfbMs2 = 0;
    this.dbfbMs3 = 0;
    this.dbfbDetSeeded = false;
    this.dbfbRmsEnv = 0;
    this.dbfbGainDb = 0;
    this.dbfbShelfActive = 0;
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

    // Zero-latency 6-tap sample history for 2x polyphase half-band soft-knee clipper
    this.osL0 = 0; this.osL1 = 0; this.osL2 = 0; this.osL3 = 0; this.osL4 = 0; this.osL5 = 0;
    this.osR0 = 0; this.osR1 = 0; this.osR2 = 0; this.osR3 = 0; this.osR4 = 0; this.osR5 = 0;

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
    this.dbfbMsCoeff = 1 - Math.exp(-1 / (sr * 0.220));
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
    this.dynEqEnv.fill(0);
    this.dynEqGainDb.fill(0);
    this.dynEqActive.fill(0);
    this.dynEqScState.fill(0);
    this.dynEqFiltState.fill(0);
    this.dynEqCtrlCount = 0;
    for (let i = 0; i < 3; i++) {
      const o = i * 5;
      this.dynEqFiltCoeffs[o] = 1;
      this.dynEqFiltCoeffs[o + 1] = 0;
      this.dynEqFiltCoeffs[o + 2] = 0;
      this.dynEqFiltCoeffs[o + 3] = 0;
      this.dynEqFiltCoeffs[o + 4] = 0;
    }
    this.roomEqState.fill(0);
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
    this.osL0 = 0; this.osL1 = 0; this.osL2 = 0; this.osL3 = 0; this.osL4 = 0; this.osL5 = 0;
    this.osR0 = 0; this.osR1 = 0; this.osR2 = 0; this.osR3 = 0; this.osR4 = 0; this.osR5 = 0;
    this.dbfbMs1 = 0;
    this.dbfbMs2 = 0;
    this.dbfbMs3 = 0;
    this.dbfbDetSeeded = false;
    this.dbfbRmsEnv = 0;
    this.dbfbGainDb = 0;
    this.dbfbShelfActive = 0;
    this.dbfbCtrlCount = 0;
    this._updateDbfbCoeffs(true);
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
    } else if (type === 'highpass') {
      b0 = (1 + cosw) * 0.5;
      b1 = -(1 + cosw);
      b2 = (1 + cosw) * 0.5;
      a0 = 1 + alpha;
      a1 = -2 * cosw;
      a2 = 1 - alpha;
    } else if (type === 'bandpass') {
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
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

  _writeDecrampedRbjCoeffs(out, offset, type, freqHz, qVal, gainDb) {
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

    if (f0 > 0.1 * sr && (type === 'peaking' || type === 'highshelf')) {
      const absDb = db < 0 ? -db : db;
      const G = Math.pow(10, absDb / 20);
      const A = Math.sqrt(G);
      const w0a = (2 * Math.PI * f0) / sr;
      const un = (sr * 0.5) / f0;
      const un2 = un * un;

      let g1Sq;
      let wp;
      let sigma;
      let targetAtW0Sq;

      if (type === 'peaking') {
        const oneMinusUn2 = 1 - un2;
        const sq = oneMinusUn2 * oneMinusUn2;
        const nTerm = (A * un) / Q;
        const dTerm = un / (A * Q);
        g1Sq = (sq + nTerm * nTerm) / Math.max(1e-18, sq + dTerm * dTerm);
        wp = w0a;
        sigma = wp / (2 * Q * A);
        targetAtW0Sq = G * G;
      } else {
        const sqrtA = Math.sqrt(A);
        const numRe = 1 - A * un2;
        const denRe = A - un2;
        const midTerm = (sqrtA * un) / Q;
        const midSq = midTerm * midTerm;
        g1Sq = (A * A * (numRe * numRe + midSq)) / Math.max(1e-18, denRe * denRe + midSq);
        wp = w0a * sqrtA;
        sigma = wp / (2 * Q);
        targetAtW0Sq = G;
      }

      const wd2 = wp * wp - sigma * sigma;
      const expNegS = Math.exp(-sigma);
      const pa1 = wd2 > 0
        ? -2 * expNegS * Math.cos(Math.sqrt(wd2))
        : -2 * expNegS * Math.cosh(Math.sqrt(-wd2));
      const pa2 = Math.exp(-2 * sigma);

      const cosw = Math.cos(w0a);
      const phi0 = 0.5 + 0.5 * cosw;
      const phi1 = 0.5 - 0.5 * cosw;
      const phi01 = phi0 * phi1;

      if (phi01 >= 1e-12) {
        const A0 = (1 + pa1 + pa2) * (1 + pa1 + pa2);
        const A1 = (1 - pa1 + pa2) * (1 - pa1 + pa2);
        const A2 = -16 * pa2;
        const denomW0 = A0 * phi0 + A1 * phi1 + A2 * phi01;
        const B0 = A0;
        const B1 = A1 * g1Sq;
        const B2 = (targetAtW0Sq * denomW0 - B0 * phi0 - B1 * phi1) / phi01;
        const sqrtB0 = Math.sqrt(Math.max(0, B0));
        const sqrtB1 = Math.sqrt(Math.max(0, B1));
        const sSum = 0.5 * (sqrtB0 + sqrtB1);
        const pb1 = 0.5 * (sqrtB0 - sqrtB1);
        const disc = sSum * sSum + B2 * 0.25;
        if (Number.isFinite(disc) && disc >= 0) {
          const pb0 = 0.5 * (sSum + Math.sqrt(disc));
          const pb2 = sSum - pb0;
          let b0 = pb0, b1 = pb1, b2 = pb2, a1 = pa1, a2 = pa2;
          if (db < 0) {
            if (Math.abs(pb0) > 1e-12) {
              const inv = 1 / pb0;
              b0 = inv;
              b1 = pa1 * inv;
              b2 = pa2 * inv;
              a1 = pb1 * inv;
              a2 = pb2 * inv;
            } else {
              a2 = 2; // force fallback
            }
          }
          if (
            Number.isFinite(b0) && Number.isFinite(b1) && Number.isFinite(b2) &&
            Number.isFinite(a1) && Number.isFinite(a2) &&
            Math.abs(a2) < 0.999999 && Math.abs(a1) < 0.999999 + a2
          ) {
            out[offset] = b0;
            out[offset + 1] = b1;
            out[offset + 2] = b2;
            out[offset + 3] = a1;
            out[offset + 4] = a2;
            return;
          }
        }
      }
    }

    this._writeRbjCoeffs(out, offset, type, f0, Q, db);
  }

  _recomputeAllCoeffs() {
    for (let i = 0; i < 10; i++) {
      this._recomputeGeqBand(i);
    }
    for (let i = 0; i < 4; i++) {
      this._recomputePeqBand(i);
    }
    for (let i = 0; i < 3; i++) {
      this._recomputeDynEqBand(i);
    }
    for (let i = 0; i < 10; i++) {
      this._recomputeCalBand(i);
    }
    for (let i = 0; i < 12; i++) {
      this._recomputeRoomEqBand(i);
    }
    this._updateDbfbCoeffs(true);
    this._writeRbjCoeffs(this.dbfbLpCoeffs, 0, 'lowpass', 130, 0.707, 0);
    this._writeRbjCoeffs(this.dseeCoeffs, 0, 'highshelf', 10500, 0.707, 3.8);
    this._recomputeCrossfeedCoeffs();
  }

  _recomputeDynEqBand(idx) {
    const sr = this.sampleRate;
    const type = this.dynEqTypes[idx];
    const freq = Math.max(10, Math.min(sr * 0.485, this.dynEqFreqs[idx]));
    const q = Math.max(0.2, Math.min(16.0, this.dynEqQs[idx]));
    const scType = type === 'highshelf' ? 'highpass' : (type === 'lowshelf' ? 'lowpass' : 'bandpass');
    this._writeRbjCoeffs(this.dynEqScCoeffs, idx * 5, scType, freq, q, 0);
    const attMs = Math.max(0.5, Math.min(250, this.dynEqAttackMs[idx]));
    const relMs = Math.max(10, Math.min(2000, this.dynEqReleaseMs[idx]));
    this.dynEqAttCoeff[idx] = 1 - Math.exp(-1 / (sr * (attMs * 0.001)));
    this.dynEqRelCoeff[idx] = 1 - Math.exp(-1 / (sr * (relMs * 0.001)));
    const curGain = this.dynEqGainDb[idx];
    this.dynEqActive[idx] = (this.dynEqBandEnabled[idx] && Math.abs(curGain) > 1e-4) ? 1 : 0;
    this._writeDecrampedRbjCoeffs(this.dynEqFiltCoeffs, idx * 5, type, freq, q, curGain);
  }

  _recomputeRoomEqBand(idx) {
    const g = this.roomEqGains[idx];
    const type = this.roomEqTypes[idx];
    const isPass = type === 'lowpass' || type === 'highpass' || type === 'bandpass';
    this.roomEqActive[idx] = (idx < this.roomEqBandCount && (isPass || Math.abs(g) > 1e-4)) ? 1 : 0;
    this._writeDecrampedRbjCoeffs(this.roomEqCoeffs, idx * 5, type, this.roomEqFreqs[idx], this.roomEqQs[idx], g);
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

  _computeDbfbTargetGainDb() {
    if (!this.dbfbEnabled || this.dbfbAmount <= 1e-4) return 0.0;
    const rms = this.dbfbRmsEnv;
    const lo = 0.1778279410038923; // -15 dBFS
    const hi = 0.5011872336272722; // -6 dBFS
    let comp = 1.0;
    if (rms >= hi) {
      comp = 0.0;
    } else if (rms > lo) {
      const u = (rms - lo) / (hi - lo);
      comp = 0.5 * (1.0 + Math.cos(Math.PI * u));
    }
    return 6.0 * this.dbfbAmount * comp;
  }

  _writePoleAnchoredLowShelf(out, offset, freqHz, qVal, gainDb) {
    const sr = this.sampleRate;
    const fc = Math.max(10, Math.min(sr * 0.45, Number(freqHz) || 56));
    const Q = Math.max(0.15, Math.min(18.0, Number(qVal) || 0.76));
    const db = Number.isFinite(gainDb) ? gainDb : 0;
    if (Math.abs(db) < 1e-4) {
      out[offset] = 1;
      out[offset + 1] = 0;
      out[offset + 2] = 0;
      out[offset + 3] = 0;
      out[offset + 4] = 0;
      return;
    }
    // Pole-anchored bilinear 2nd-order resonant low-shelf (fixed poles across gain modulation)
    const K = Math.tan((Math.PI * fc) / sr);
    const K2 = K * K;
    const G = Math.pow(10, db / 20);
    const invQ = 1 / Q;
    const sqrtGOverQ = Math.sqrt(G) * invQ;
    const b0 = 1 + sqrtGOverQ * K + G * K2;
    const b1 = 2 * (G * K2 - 1);
    const b2 = 1 - sqrtGOverQ * K + G * K2;
    const a0 = 1 + invQ * K + K2;
    const a1 = 2 * (K2 - 1);
    const a2 = 1 - invQ * K + K2;
    const invA0 = 1 / a0;
    out[offset] = b0 * invA0;
    out[offset + 1] = b1 * invA0;
    out[offset + 2] = b2 * invA0;
    out[offset + 3] = a1 * invA0;
    out[offset + 4] = a2 * invA0;
  }

  _updateDbfbCoeffs(force = false) {
    const targetDb = this._computeDbfbTargetGainDb();
    if (force || Math.abs(targetDb - this.dbfbGainDb) > 0.0005 || (targetDb === 0 && this.dbfbGainDb !== 0)) {
      this.dbfbGainDb = targetDb;
      const wasActive = this.dbfbShelfActive;
      const isActive = Math.abs(targetDb) > 1e-4 ? 1 : 0;
      this.dbfbShelfActive = isActive;
      if (!isActive && wasActive) {
        this.dbfbShelfState.fill(0);
      }
      this._writePoleAnchoredLowShelf(this.dbfbShelfCoeffs, 0, this.dbfbFreq, 0.76, targetDb);
    }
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

  setDynamicEqEnabled(on) {
    const next = Boolean(on);
    const prev = this.dynEqEnabled;
    this.dynEqEnabled = next;
    if (!next && prev) {
      this.dynEqEnv.fill(0);
      this.dynEqGainDb.fill(0);
      this.dynEqActive.fill(0);
      this.dynEqScState.fill(0);
      this.dynEqFiltState.fill(0);
      this.dynEqCtrlCount = 0;
      for (let i = 0; i < 3; i++) {
        const o = i * 5;
        this.dynEqFiltCoeffs[o] = 1;
        this.dynEqFiltCoeffs[o + 1] = 0;
        this.dynEqFiltCoeffs[o + 2] = 0;
        this.dynEqFiltCoeffs[o + 3] = 0;
        this.dynEqFiltCoeffs[o + 4] = 0;
      }
    }
    return this.dynEqEnabled;
  }

  setDynamicEqBand(idx, cfg = {}) {
    if (idx < 0 || idx >= 3 || !cfg || typeof cfg !== 'object') return null;
    if (cfg.type === 'lowshelf' || cfg.type === 'peaking' || cfg.type === 'highshelf') {
      this.dynEqTypes[idx] = cfg.type;
    }
    if (cfg.freq !== undefined) {
      const f = Number(cfg.freq);
      if (Number.isFinite(f)) {
        const lo = this.dynEqMinFreqs[idx];
        const hi = Math.min(this.dynEqMaxFreqs[idx], this.sampleRate * 0.485);
        this.dynEqFreqs[idx] = Math.max(lo, Math.min(Math.max(lo, hi), f));
      }
    }
    if (cfg.q !== undefined) {
      const q = Number(cfg.q);
      if (Number.isFinite(q)) {
        this.dynEqQs[idx] = Math.max(0.2, Math.min(16.0, q));
      }
    }
    if (cfg.thresholdDb !== undefined || cfg.threshold !== undefined) {
      const th = Number(cfg.thresholdDb !== undefined ? cfg.thresholdDb : cfg.threshold);
      if (Number.isFinite(th)) {
        this.dynEqThreshDb[idx] = Math.max(-48, Math.min(0, th));
      }
    }
    if (cfg.maxRangeDb !== undefined || cfg.rangeDb !== undefined || cfg.maxRange !== undefined) {
      const mr = Number(
        cfg.maxRangeDb !== undefined ? cfg.maxRangeDb : (cfg.rangeDb !== undefined ? cfg.rangeDb : cfg.maxRange)
      );
      if (Number.isFinite(mr)) {
        this.dynEqMaxRangeDb[idx] = Math.max(-12, Math.min(6, mr));
      }
    }
    if (cfg.attackMs !== undefined) {
      const att = Number(cfg.attackMs);
      if (Number.isFinite(att)) {
        this.dynEqAttackMs[idx] = Math.max(0.5, Math.min(250, att));
      }
    }
    if (cfg.releaseMs !== undefined) {
      const rel = Number(cfg.releaseMs);
      if (Number.isFinite(rel)) {
        this.dynEqReleaseMs[idx] = Math.max(10, Math.min(2000, rel));
      }
    }
    if (cfg.enabled !== undefined) {
      this.dynEqBandEnabled[idx] = cfg.enabled ? 1 : 0;
      if (!cfg.enabled) {
        this.dynEqEnv[idx] = 0;
        this.dynEqGainDb[idx] = 0;
        this.dynEqActive[idx] = 0;
        const so = idx * 4;
        this.dynEqScState[so] = 0; this.dynEqScState[so + 1] = 0;
        this.dynEqScState[so + 2] = 0; this.dynEqScState[so + 3] = 0;
        this.dynEqFiltState[so] = 0; this.dynEqFiltState[so + 1] = 0;
        this.dynEqFiltState[so + 2] = 0; this.dynEqFiltState[so + 3] = 0;
      }
    }
    this._recomputeDynEqBand(idx);
    return {
      id: this.dynEqIds[idx],
      type: this.dynEqTypes[idx],
      freq: this.dynEqFreqs[idx],
      q: this.dynEqQs[idx],
      minFreq: this.dynEqMinFreqs[idx],
      maxFreq: this.dynEqMaxFreqs[idx],
      thresholdDb: this.dynEqThreshDb[idx],
      maxRangeDb: this.dynEqMaxRangeDb[idx],
      attackMs: this.dynEqAttackMs[idx],
      releaseMs: this.dynEqReleaseMs[idx],
      enabled: this.dynEqBandEnabled[idx] === 1,
      gainDb: this.dynEqGainDb[idx],
    };
  }

  setDynamicEqBands(bands) {
    if (!Array.isArray(bands)) return;
    const len = Math.min(3, bands.length);
    for (let i = 0; i < len; i++) {
      if (bands[i]) this.setDynamicEqBand(i, bands[i]);
    }
  }

  getDynamicEqState() {
    return {
      enabled: this.dynEqEnabled,
      bands: [0, 1, 2].map((i) => ({
        id: this.dynEqIds[i],
        type: this.dynEqTypes[i],
        freq: this.dynEqFreqs[i],
        q: this.dynEqQs[i],
        minFreq: this.dynEqMinFreqs[i],
        maxFreq: this.dynEqMaxFreqs[i],
        thresholdDb: this.dynEqThreshDb[i],
        maxRangeDb: this.dynEqMaxRangeDb[i],
        attackMs: this.dynEqAttackMs[i],
        releaseMs: this.dynEqReleaseMs[i],
        enabled: this.dynEqBandEnabled[i] === 1,
        gainDb: this.dynEqGainDb[i],
      })),
      gainDb: [this.dynEqGainDb[0], this.dynEqGainDb[1], this.dynEqGainDb[2]],
    };
  }

  setRoomEqProfile(profile = null) {
    if (!profile || profile.ok === false || !Array.isArray(profile.filters) || profile.filters.length === 0) {
      return this.clearRoomEqProfile();
    }
    this.roomEqActive.fill(0);
    this.roomEqGains.fill(0);
    this.roomEqState.fill(0);

    const rawPre = Number(profile.preampDb);
    const preampDb = Number.isFinite(rawPre) ? Math.max(-24, Math.min(12, rawPre)) : 0;
    this.roomEqPreampDb = preampDb;
    this.roomEqPreampLin = Math.abs(preampDb) > 1e-4 ? Math.pow(10, preampDb / 20) : 1.0;

    let count = 0;
    for (let i = 0; i < profile.filters.length && count < 12; i++) {
      const f = profile.filters[i];
      if (!f || f.enabled === false) continue;
      const ft = f.type;
      const type = (
        ft === 'lowshelf' || ft === 'highshelf' || ft === 'peaking' ||
        ft === 'lowpass' || ft === 'highpass' || ft === 'bandpass'
      ) ? ft : 'peaking';
      const freqRaw = Number(f.freq);
      const gainRaw = Number(f.gainDb !== undefined ? f.gainDb : f.gain);
      const qRaw = Number(f.q);
      this.roomEqTypes[count] = type;
      this.roomEqFreqs[count] = Number.isFinite(freqRaw)
        ? Math.max(10, Math.min(this.sampleRate * 0.485, freqRaw))
        : 1000;
      this.roomEqGains[count] = Number.isFinite(gainRaw) ? Math.max(-24, Math.min(24, gainRaw)) : 0;
      this.roomEqQs[count] = Number.isFinite(qRaw) ? Math.max(0.15, Math.min(18.0, qRaw)) : 1.4142135623730951;
      count++;
    }

    this.roomEqBandCount = count;
    for (let i = 0; i < 12; i++) {
      this._recomputeRoomEqBand(i);
    }
    this.roomEqProfileActive = count > 0 || Math.abs(this.roomEqPreampDb) > 1e-4;
    return this.roomEqProfileActive;
  }

  clearRoomEqProfile() {
    const defaults = [31.25, 62.5, 100, 160, 250, 500, 1000, 2000, 4000, 8000, 12000, 16000];
    this.roomEqBandCount = 0;
    this.roomEqGains.fill(0);
    this.roomEqActive.fill(0);
    this.roomEqState.fill(0);
    this.roomEqPreampDb = 0.0;
    this.roomEqPreampLin = 1.0;
    this.roomEqProfileActive = false;
    for (let i = 0; i < 12; i++) {
      this.roomEqTypes[i] = 'peaking';
      this.roomEqFreqs[i] = defaults[i];
      this.roomEqQs[i] = 1.4142135623730951;
      this._recomputeRoomEqBand(i);
    }
    return false;
  }

  setRoomEqBypass(on) {
    this.roomEqBypass = Boolean(on);
    return this.roomEqBypass;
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
    this._updateDbfbCoeffs(true);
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
    this._updateDbfbCoeffs(true);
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
      dynEqEnabled: this.dynEqEnabled,
      dynEqBands: [0, 1, 2].map((i) => ({
        id: this.dynEqIds[i],
        type: this.dynEqTypes[i],
        freq: this.dynEqFreqs[i],
        q: this.dynEqQs[i],
        minFreq: this.dynEqMinFreqs[i],
        maxFreq: this.dynEqMaxFreqs[i],
        thresholdDb: this.dynEqThreshDb[i],
        maxRangeDb: this.dynEqMaxRangeDb[i],
        attackMs: this.dynEqAttackMs[i],
        releaseMs: this.dynEqReleaseMs[i],
        enabled: this.dynEqBandEnabled[i] === 1,
        gainDb: this.dynEqGainDb[i],
      })),
      dynEqGainDb: [this.dynEqGainDb[0], this.dynEqGainDb[1], this.dynEqGainDb[2]],
      calProfileActive: this.calProfileActive,
      calBypass: this.calBypass,
      calPreampDb: this.calPreampDb,
      calBandCount: this.calBandCount,
      roomEqProfileActive: this.roomEqProfileActive,
      roomEqBypass: this.roomEqBypass,
      roomEqPreampDb: this.roomEqPreampDb,
      roomEqBandCount: this.roomEqBandCount,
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

    const dynEn = this.dynEqBandEnabled;
    const dynScC = this.dynEqScCoeffs;
    const dynScS = this.dynEqScState;
    const dynFC = this.dynEqFiltCoeffs;
    const dynFS = this.dynEqFiltState;
    const dynA = this.dynEqActive;
    const dynEnv = this.dynEqEnv;
    const dynGainDb = this.dynEqGainDb;
    const dynThreshDb = this.dynEqThreshDb;
    const dynMaxRangeDb = this.dynEqMaxRangeDb;
    const dynAttC = this.dynEqAttCoeff;
    const dynRelC = this.dynEqRelCoeff;
    const dynTypes = this.dynEqTypes;
    const dynFreqs = this.dynEqFreqs;
    const dynQs = this.dynEqQs;
    let dynCtrlCount = this.dynEqCtrlCount;

    const calC = this.calCoeffs;
    const calS = this.calState;
    const calA = this.calActive;
    const calBandCount = this.calBandCount;
    const calPreampLin = this.calPreampLin;

    const roomC = this.roomEqCoeffs;
    const roomS = this.roomEqState;
    const roomA = this.roomEqActive;
    const roomBandCount = this.roomEqBandCount;
    const roomPreampLin = this.roomEqPreampLin;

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

    let osL0 = this.osL0, osL1 = this.osL1, osL2 = this.osL2, osL3 = this.osL3, osL4 = this.osL4, osL5 = this.osL5;
    let osR0 = this.osR0, osR1 = this.osR1, osR2 = this.osR2, osR3 = this.osR3, osR4 = this.osR4, osR5 = this.osR5;

    let limGain = this.limGain;
    let limSlowGain = this.limSlowGain;
    const limAtt = this.limAttCoeff;
    const limFastRel = this.limFastRelCoeff;
    const limSlowRel = this.limSlowRelCoeff;
    const limSlowTrack = this.limSlowTrackCoeff;

    const ceil = this.userCeilingLinear;
    const knee = ceil >= 0.97 ? 0.9441 : ceil * 0.955; // strict unity up to -0.50 dBFS at default -0.2 dBFS ceiling
    const span = ceil - knee;

    const widthCoeff = this.widthCoeff;
    const targetWidth = this.targetWidth;
    let curWidth = this.curWidth;

    const abTarget = this.abDry ? 1.0 : 0.0;
    const abStep = this.abStep;
    let abMix = this.abMix;

    const doEq = !this.eqBypass;
    const doDynEq = this.dynEqEnabled && !this.eqBypass;
    const doCal = this.calProfileActive && !this.calBypass;
    const doRoomEq = this.roomEqProfileActive && !this.roomEqBypass;
    const doDbfb = this.dbfbEnabled && this.dbfbAmount > 1e-4;
    const doDsee = this.dseeEnabled;
    const dbfbMsCoeff = this.dbfbMsCoeff;
    let dbfbMs1 = this.dbfbMs1;
    let dbfbMs2 = this.dbfbMs2;
    let dbfbMs3 = this.dbfbMs3;
    let dbfbDetSeeded = this.dbfbDetSeeded;
    let dbfbRmsEnv = this.dbfbRmsEnv;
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

      // 2a. 3-Band Dynamic Mastering EQ (sidechain detect + ballistics; coeffs refreshed every 32 samples)
      if (doDynEq) {
        const updateDynCoeffs = ((++dynCtrlCount & 31) === 0);
        for (let b = 0; b < 3; b++) {
          if (!dynEn[b]) continue;
          const co = b * 5;
          const so = b * 4;

          // Sidechain filter (bandpass for peaking bands, highpass/lowpass for shelves)
          const sb0 = dynScC[co], sb1 = dynScC[co + 1], sb2 = dynScC[co + 2], sa1 = dynScC[co + 3], sa2 = dynScC[co + 4];
          let sz1L = dynScS[so], sz2L = dynScS[so + 1];
          const scL = sb0 * l + sz1L;
          sz1L = sb1 * l - sa1 * scL + sz2L;
          sz2L = sb2 * l - sa2 * scL;
          dynScS[so] = sz1L;
          dynScS[so + 1] = sz2L;

          let sz1R = dynScS[so + 2], sz2R = dynScS[so + 3];
          const scR = sb0 * r + sz1R;
          sz1R = sb1 * r - sa1 * scR + sz2R;
          sz2R = sb2 * r - sa2 * scR;
          dynScS[so + 2] = sz1R;
          dynScS[so + 3] = sz2R;

          // Stereo-linked ballistic envelope follower
          const absL = scL < 0 ? -scL : scL;
          const absR = scR < 0 ? -scR : scR;
          const det = absL > absR ? absL : absR;
          let env = dynEnv[b];
          env += (det - env) * (det > env ? dynAttC[b] : dynRelC[b]);
          dynEnv[b] = env;

          if (updateDynCoeffs) {
            const envDb = env > 1e-6 ? (20 * Math.log10(env)) : -120.0;
            const overDb = envDb - dynThreshDb[b];
            const nextGain = overDb > 0 ? (dynMaxRangeDb[b] * Math.tanh(overDb * 0.125)) : 0.0;
            dynGainDb[b] = nextGain;
            const isAct = Math.abs(nextGain) > 1e-4 ? 1 : 0;
            if (!isAct && dynA[b]) {
              dynFS[so] = 0; dynFS[so + 1] = 0; dynFS[so + 2] = 0; dynFS[so + 3] = 0;
            }
            dynA[b] = isAct;
            this._writeDecrampedRbjCoeffs(dynFC, co, dynTypes[b], dynFreqs[b], dynQs[b], nextGain);
          }

          if (dynA[b]) {
            const fb0 = dynFC[co], fb1 = dynFC[co + 1], fb2 = dynFC[co + 2], fa1 = dynFC[co + 3], fa2 = dynFC[co + 4];
            let fz1L = dynFS[so], fz2L = dynFS[so + 1];
            const yL = fb0 * l + fz1L;
            fz1L = fb1 * l - fa1 * yL + fz2L;
            fz2L = fb2 * l - fa2 * yL;
            dynFS[so] = fz1L;
            dynFS[so + 1] = fz2L;
            l = yL;

            let fz1R = dynFS[so + 2], fz2R = dynFS[so + 3];
            const yR = fb0 * r + fz1R;
            fz1R = fb1 * r - fa1 * yR + fz2R;
            fz2R = fb2 * r - fa2 * yR;
            dynFS[so + 2] = fz1R;
            dynFS[so + 3] = fz2R;
            r = yR;
          }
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

      // 2c. Dedicated 12-Band Room / Speaker Correction Bank (orthogonal to AutoEQ & eqBypass; bypassed by abDry)
      if (doRoomEq) {
        if (roomPreampLin !== 1.0) {
          l *= roomPreampLin;
          r *= roomPreampLin;
        }
        for (let b = 0; b < roomBandCount; b++) {
          if (!roomA[b]) continue;
          const co = b * 5;
          const so = b * 4;
          const b0 = roomC[co], b1 = roomC[co + 1], b2 = roomC[co + 2], a1 = roomC[co + 3], a2 = roomC[co + 4];
          let z1L = roomS[so], z2L = roomS[so + 1];
          const yL = b0 * l + z1L;
          z1L = b1 * l - a1 * yL + z2L;
          z2L = b2 * l - a2 * yL;
          roomS[so] = z1L;
          roomS[so + 1] = z2L;
          l = yL;

          let z1R = roomS[so + 2], z2R = roomS[so + 3];
          const yR = b0 * r + z1R;
          z1R = b1 * r - a1 * yR + z2R;
          z2R = b2 * r - a2 * yR;
          roomS[so + 2] = z1R;
          roomS[so + 3] = z2R;
          r = yR;
        }
      }

      // 3. Clean Linear Sony DBFB Dynamic Bass Servo (130 Hz mono LP -> 3-stage 220 ms RMS -> pole-anchored low-shelf)
      if (doDbfb) {
        const mono = 0.5 * (l + r);
        const lb0 = dbfbLC[0], lb1 = dbfbLC[1], lb2 = dbfbLC[2], la1 = dbfbLC[3], la2 = dbfbLC[4];
        let lz1 = dbfbLS[0], lz2 = dbfbLS[1];
        const bDet = lb0 * mono + lz1;
        lz1 = lb1 * mono - la1 * bDet + lz2;
        lz2 = lb2 * mono - la2 * bDet;
        dbfbLS[0] = lz1;
        dbfbLS[1] = lz2;

        const sq = bDet * bDet;
        if (!dbfbDetSeeded && sq > 1e-12) {
          const seed = 2.0 * sq;
          dbfbMs1 = seed;
          dbfbMs2 = seed;
          dbfbMs3 = seed;
          dbfbDetSeeded = true;
        } else {
          dbfbMs1 += (sq - dbfbMs1) * dbfbMsCoeff;
          dbfbMs2 += (dbfbMs1 - dbfbMs2) * dbfbMsCoeff;
          dbfbMs3 += (dbfbMs2 - dbfbMs3) * dbfbMsCoeff;
        }

        if ((++dbfbCtrlCount & 31) === 0) {
          dbfbRmsEnv = dbfbMs3 > 0 ? Math.sqrt(dbfbMs3) : 0;
          this.dbfbRmsEnv = dbfbRmsEnv;
          this._updateDbfbCoeffs(false);
        }

        if (this.dbfbShelfActive) {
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

      // 6b. Zero-latency 2x polyphase half-band oversampled soft-knee true-peak clipper
      // Symmetric half-band FIR h = [0.5859375, -0.09765625, 0.01171875] (sum=0.5 per side => DC gain 1.0).
      // Strict bit-exact Float64 unity passthrough whenever max(|L|, |R|) <= knee (-0.50 dBFS default).
      osL0 = osL1; osL1 = osL2; osL2 = osL3; osL3 = osL4; osL4 = osL5; osL5 = outWL;
      osR0 = osR1; osR1 = osR2; osR2 = osR3; osR3 = osR4; osR4 = osR5; osR5 = outWR;

      const axL = Math.abs(outWL);
      const axR = Math.abs(outWR);
      if (axL > knee || axR > knee) {
        if (axL > knee) {
          const midOsL = 0.5859375 * (osL2 + osL3) - 0.09765625 * (osL1 + osL4) + 0.01171875 * (osL0 + osL5);
          const amL = Math.abs(midOsL);
          const y = knee + span * Math.tanh((axL - knee) / span);
          const clipCur = outWL >= 0 ? (y > ceil ? ceil : y) : (y > ceil ? -ceil : -y);
          let clipMid = midOsL;
          if (amL > knee) {
            const ym = knee + span * Math.tanh((amL - knee) / span);
            clipMid = midOsL >= 0 ? (ym > ceil ? ceil : ym) : (ym > ceil ? -ceil : -ym);
          }
          const resCur = outWL - clipCur;
          const resMid = midOsL - clipMid;
          // Cancel excess midpoint aliasing residual without double-clipping or flipping sample polarity
          if (midOsL * outWL > 0 && Math.abs(resMid) > Math.abs(resCur)) {
            const cand = clipCur - 0.5 * (resMid - resCur);
            outWL = cand * clipCur >= 0 ? cand : 0;
          } else {
            outWL = clipCur;
          }
          if (outWL > ceil) outWL = ceil;
          else if (outWL < -ceil) outWL = -ceil;
        }

        if (axR > knee) {
          const midOsR = 0.5859375 * (osR2 + osR3) - 0.09765625 * (osR1 + osR4) + 0.01171875 * (osR0 + osR5);
          const amR = Math.abs(midOsR);
          const y = knee + span * Math.tanh((axR - knee) / span);
          const clipCur = outWR >= 0 ? (y > ceil ? ceil : y) : (y > ceil ? -ceil : -y);
          let clipMid = midOsR;
          if (amR > knee) {
            const ym = knee + span * Math.tanh((amR - knee) / span);
            clipMid = midOsR >= 0 ? (ym > ceil ? ceil : ym) : (ym > ceil ? -ceil : -ym);
          }
          const resCur = outWR - clipCur;
          const resMid = midOsR - clipMid;
          if (midOsR * outWR > 0 && Math.abs(resMid) > Math.abs(resCur)) {
            const cand = clipCur - 0.5 * (resMid - resCur);
            outWR = cand * clipCur >= 0 ? cand : 0;
          } else {
            outWR = clipCur;
          }
          if (outWR > ceil) outWR = ceil;
          else if (outWR < -ceil) outWR = -ceil;
        }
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
    for (let i = 0; i < 12; i++) {
      if (Math.abs(dynScS[i]) < 1e-24) dynScS[i] = 0;
      if (Math.abs(dynFS[i]) < 1e-24) dynFS[i] = 0;
    }
    for (let i = 0; i < 3; i++) if (dynEnv[i] < 1e-24) dynEnv[i] = 0;
    for (let i = 0; i < 40; i++) if (Math.abs(calS[i]) < 1e-24) calS[i] = 0;
    for (let i = 0; i < 48; i++) if (Math.abs(roomS[i]) < 1e-24) roomS[i] = 0;
    for (let i = 0; i < 4; i++) {
      if (Math.abs(dbfbSS[i]) < 1e-24) dbfbSS[i] = 0;
      if (Math.abs(dseeS[i]) < 1e-24) dseeS[i] = 0;
      if (Math.abs(xfShelfS[i]) < 1e-24) xfShelfS[i] = 0;
    }
    if (Math.abs(dbfbLS[0]) < 1e-24) dbfbLS[0] = 0;
    if (Math.abs(dbfbLS[1]) < 1e-24) dbfbLS[1] = 0;
    if (dbfbMs1 < 1e-30) dbfbMs1 = 0;
    if (dbfbMs2 < 1e-30) dbfbMs2 = 0;
    if (dbfbMs3 < 1e-30) dbfbMs3 = 0;
    if (dbfbRmsEnv < 1e-24) dbfbRmsEnv = 0;
    if (Math.abs(xfLpDirectL) < 1e-24) xfLpDirectL = 0;
    if (Math.abs(xfLpDirectR) < 1e-24) xfLpDirectR = 0;
    if (Math.abs(xfLpDelL) < 1e-24) xfLpDelL = 0;
    if (Math.abs(xfLpDelR) < 1e-24) xfLpDelR = 0;

    this.ringIdx = ringIdx;
    this.dqHead = dqHead;
    this.dqTail = dqTail;
    this.sampleCounter = t;
    this.dynEqCtrlCount = dynCtrlCount;
    this.hL0 = hL0; this.hL1 = hL1; this.hL2 = hL2; this.hL3 = hL3;
    this.hR0 = hR0; this.hR1 = hR1; this.hR2 = hR2; this.hR3 = hR3;
    this.osL0 = osL0; this.osL1 = osL1; this.osL2 = osL2; this.osL3 = osL3; this.osL4 = osL4; this.osL5 = osL5;
    this.osR0 = osR0; this.osR1 = osR1; this.osR2 = osR2; this.osR3 = osR3; this.osR4 = osR4; this.osR5 = osR5;
    this.limGain = limGain;
    this.limSlowGain = limSlowGain;
    this.curWidth = curWidth;
    this.abMix = abMix;
    this.dbfbMs1 = dbfbMs1;
    this.dbfbMs2 = dbfbMs2;
    this.dbfbMs3 = dbfbMs3;
    this.dbfbDetSeeded = dbfbDetSeeded;
    this.dbfbRmsEnv = dbfbRmsEnv;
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
    if (typeof msg.dynEqEnabled === 'boolean') k.setDynamicEqEnabled(msg.dynEqEnabled);
    if (Array.isArray(msg.dynEqBands)) k.setDynamicEqBands(msg.dynEqBands);
    if (msg.type === 'dynEqBand' && typeof msg.index === 'number') {
      k.setDynamicEqBand(msg.index, msg.band || msg);
    } else if (msg.dynEqBand && typeof msg.dynEqBand === 'object' && typeof msg.dynEqBand.index === 'number') {
      k.setDynamicEqBand(msg.dynEqBand.index, msg.dynEqBand);
    }
    if (msg.clearCalibration) k.clearCalibrationProfile();
    if (msg.calibrationProfile !== undefined) k.setCalibrationProfile(msg.calibrationProfile);
    if (typeof msg.calibrationBypass === 'boolean') k.setCalibrationBypass(msg.calibrationBypass);
    if (msg.clearRoomEq) k.clearRoomEqProfile();
    if (msg.roomEqProfile !== undefined) k.setRoomEqProfile(msg.roomEqProfile);
    if (typeof msg.roomEqBypass === 'boolean') k.setRoomEqBypass(msg.roomEqBypass);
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
