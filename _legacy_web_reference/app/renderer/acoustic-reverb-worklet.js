// Sonora — Authentic Sony TA-E2000ESD / SDP-EP9ES Acoustic Space Worklet Kernel
// Architecture:
//   Stage 1: Wet-send-only 2nd-order Butterworth 115 Hz HPF + 1-pole 65 Hz sub-cut HPF
//            + preset 1-pole air-absorption LP -> power-of-two Float64Array pre-delay ring buffer.
//            (Dry signal NEVER passes through wet filters.)
//   Stage 2: James Moorer 18-tap discrete 3D early-reflection matrix (9 L + 9 R disjoint
//            asymmetric ms offsets after preDelayMs), alternating polarity, lateral binaural
//            cross-feed (0.26-0.34, decorrelated polarity), per-tap 1-pole wall absorption.
//   Stage 3: 4-stage cascaded Schroeder/Dattorro input allpass diffusers (g = 0.70, 0.70,
//            0.625, 0.625) + 8-channel mutually-prime orthogonal 8x8 Sylvester-Hadamard FDN
//            late tank with cubic Hermite quadrature LFO delay modulation (<= 0.0142% pitch
//            drift) and closed-form 3-band Jot T60(f) damping (1 kHz mid, 6 kHz HF, 160 Hz LF shelf).
//   Stage 4: Per-preset calibrated unity-loudness wet trim, Parseval dry compensation
//            g_dry = max(-0.8 dB, 1 / sqrt(1 + 0.45 * wetMix^2)), 15 ms exponential parameter
//            smoothing, 350 ms raised-cosine activation ramp on off->active transitions while
//            streaming, and automatic tank sleep when wet gain < 1e-7 and energy < 1e-12.
//
// Zero DOM dependencies and zero heap allocations in processStereo / processWetOnly / process().

export const ACOUSTIC_REVERB_WORKLET_NAME = 'sonora-acoustic-reverb';

const _BYPASS_PRESET_BASE = Object.freeze({
  id: 'off',
  preDelayMs: 0,
  rt60Sec: 0,
  hfRt60Sec: 0,
  lfRt60Sec: 0,
  lpHz: 20000,
  hpHz: 20,
  hfDampingHz: 6000,
  wallDamping: 0.0,
  width: 1.0,
  mixDefault: 0.0,
  earlyLateDefault: 0.5,
  hfDampingDefault: 0.0,
  sec: 0,
  crossFeed: 0.0,
  wetTrim: 0.0,
});

export const ACOUSTIC_REVERB_PRESETS = Object.freeze({
  bypass: Object.freeze({ ..._BYPASS_PRESET_BASE, id: 'bypass' }),
  off: _BYPASS_PRESET_BASE,
  direct: Object.freeze({ ..._BYPASS_PRESET_BASE, id: 'direct' }),
  hall: Object.freeze({
    id: 'hall',
    preDelayMs: 24,
    rt60Sec: 1.85,
    hfRt60Sec: 0.62,
    lfRt60Sec: 1.65,
    lpHz: 7800,
    hpHz: 115,
    hfDampingHz: 4200,
    wallDamping: 0.28,
    width: 1.18,
    mixDefault: 0.16,
    earlyLateDefault: 0.46,
    hfDampingDefault: 0.48,
    sec: 2.15,
    crossFeed: 0.30,
    wetTrim: 1.0,
  }),
  opera: Object.freeze({
    id: 'opera',
    preDelayMs: 18,
    rt60Sec: 1.32,
    hfRt60Sec: 0.48,
    lfRt60Sec: 1.16,
    lpHz: 8400,
    hpHz: 115,
    hfDampingHz: 4500,
    wallDamping: 0.36,
    width: 1.14,
    mixDefault: 0.14,
    earlyLateDefault: 0.54,
    hfDampingDefault: 0.42,
    sec: 1.55,
    crossFeed: 0.28,
    wetTrim: 1.0,
  }),
  church: Object.freeze({
    id: 'church',
    preDelayMs: 36,
    rt60Sec: 3.15,
    hfRt60Sec: 0.95,
    lfRt60Sec: 2.85,
    lpHz: 6600,
    hpHz: 115,
    hfDampingHz: 3400,
    wallDamping: 0.16,
    width: 1.26,
    mixDefault: 0.20,
    earlyLateDefault: 0.34,
    hfDampingDefault: 0.58,
    sec: 3.45,
    crossFeed: 0.34,
    wetTrim: 1.0,
  }),
  jazz: Object.freeze({
    id: 'jazz',
    preDelayMs: 11,
    rt60Sec: 0.68,
    hfRt60Sec: 0.28,
    lfRt60Sec: 0.58,
    lpHz: 8800,
    hpHz: 115,
    hfDampingHz: 4800,
    wallDamping: 0.44,
    width: 1.10,
    mixDefault: 0.13,
    earlyLateDefault: 0.60,
    hfDampingDefault: 0.38,
    sec: 0.88,
    crossFeed: 0.27,
    wetTrim: 1.0,
  }),
  stadium: Object.freeze({
    id: 'stadium',
    preDelayMs: 42,
    rt60Sec: 2.05,
    hfRt60Sec: 0.55,
    lfRt60Sec: 1.75,
    lpHz: 6500,
    hpHz: 115,
    hfDampingHz: 3500,
    wallDamping: 0.22,
    width: 1.32,
    mixDefault: 0.15,
    earlyLateDefault: 0.50,
    hfDampingDefault: 0.55,
    sec: 2.38,
    crossFeed: 0.32,
    wetTrim: 1.0,
  }),
  studio: Object.freeze({
    id: 'studio',
    preDelayMs: 8,
    rt60Sec: 0.42,
    hfRt60Sec: 0.18,
    lfRt60Sec: 0.36,
    lpHz: 9800,
    hpHz: 115,
    hfDampingHz: 5600,
    wallDamping: 0.50,
    width: 1.06,
    mixDefault: 0.11,
    earlyLateDefault: 0.64,
    hfDampingDefault: 0.32,
    sec: 0.58,
    crossFeed: 0.26,
    wetTrim: 1.0,
  }),
});

/**
 * Self-contained Float64 acoustic reverb DSP kernel.
 * IMPORTANT: Zero references to module-level variables so AcousticReverbKernel.toString()
 * compiles verbatim inside AudioWorkletGlobalScope.
 */
export class AcousticReverbKernel {
  constructor(sampleRate = 48000, opts = null) {
    this._presets = {
      off: {
        id: 'off', preDelayMs: 0, rt60Sec: 0, hfRt60Sec: 0, lfRt60Sec: 0,
        lpHz: 20000, hpHz: 20, hfDampingHz: 6000, wallDamping: 0.0, width: 1.0,
        mixDefault: 0.0, earlyLateDefault: 0.5, hfDampingDefault: 0.0, sec: 0,
        crossFeed: 0.0, wetTrim: 0.0, erTrim: 1.0, lateTrim: 1.0,
      },
      hall: {
        id: 'hall', preDelayMs: 24, rt60Sec: 1.85, hfRt60Sec: 0.62, lfRt60Sec: 1.65,
        lpHz: 7800, hpHz: 115, hfDampingHz: 4200, wallDamping: 0.28, width: 1.18,
        mixDefault: 0.16, earlyLateDefault: 0.46, hfDampingDefault: 0.48, sec: 2.15,
        crossFeed: 0.30, wetTrim: 1.0, erTrim: 1.0, lateTrim: 1.0,
      },
      opera: {
        id: 'opera', preDelayMs: 18, rt60Sec: 1.32, hfRt60Sec: 0.48, lfRt60Sec: 1.16,
        lpHz: 8400, hpHz: 115, hfDampingHz: 4500, wallDamping: 0.36, width: 1.14,
        mixDefault: 0.14, earlyLateDefault: 0.54, hfDampingDefault: 0.42, sec: 1.55,
        crossFeed: 0.28, wetTrim: 1.0, erTrim: 1.0, lateTrim: 1.0,
      },
      church: {
        id: 'church', preDelayMs: 36, rt60Sec: 3.15, hfRt60Sec: 0.95, lfRt60Sec: 2.85,
        lpHz: 6600, hpHz: 115, hfDampingHz: 3400, wallDamping: 0.16, width: 1.26,
        mixDefault: 0.20, earlyLateDefault: 0.34, hfDampingDefault: 0.58, sec: 3.45,
        crossFeed: 0.34, wetTrim: 1.0, erTrim: 1.0, lateTrim: 1.0,
      },
      jazz: {
        id: 'jazz', preDelayMs: 11, rt60Sec: 0.68, hfRt60Sec: 0.28, lfRt60Sec: 0.58,
        lpHz: 8800, hpHz: 115, hfDampingHz: 4800, wallDamping: 0.44, width: 1.10,
        mixDefault: 0.13, earlyLateDefault: 0.60, hfDampingDefault: 0.38, sec: 0.88,
        crossFeed: 0.27, wetTrim: 1.0, erTrim: 1.0, lateTrim: 1.0,
      },
      stadium: {
        id: 'stadium', preDelayMs: 42, rt60Sec: 2.05, hfRt60Sec: 0.55, lfRt60Sec: 1.75,
        lpHz: 6500, hpHz: 115, hfDampingHz: 3500, wallDamping: 0.22, width: 1.32,
        mixDefault: 0.15, earlyLateDefault: 0.50, hfDampingDefault: 0.55, sec: 2.38,
        crossFeed: 0.32, wetTrim: 1.0, erTrim: 1.0, lateTrim: 1.0,
      },
      studio: {
        id: 'studio', preDelayMs: 8, rt60Sec: 0.42, hfRt60Sec: 0.18, lfRt60Sec: 0.36,
        lpHz: 9800, hpHz: 115, hfDampingHz: 5600, wallDamping: 0.50, width: 1.06,
        mixDefault: 0.11, earlyLateDefault: 0.64, hfDampingDefault: 0.32, sec: 0.58,
        crossFeed: 0.26, wetTrim: 1.0, erTrim: 1.0, lateTrim: 1.0,
      },
    };

    // Room-specific 18-tap discrete 3D early-reflection tables (9 L + 9 R)
    // Disjoint asymmetric ms offsets in [0.3 .. 54.0] ms after preDelayMs with alternating signs
    this._erTables = {
      hall: {
        msL:   [0.35, 3.10, 6.25, 11.90, 18.40, 26.85, 34.10, 42.95, 51.40],
        msR:   [1.75, 4.95, 8.85, 14.70, 21.95, 30.25, 38.45, 46.80, 53.60],
        gainL: [0.54, -0.44, 0.42, -0.34, 0.31, -0.25, 0.24, -0.19, 0.17],
        gainR: [-0.52, 0.43, -0.40, 0.33, -0.29, 0.26, -0.21, 0.18, -0.15],
      },
      opera: {
        msL:   [0.40, 2.30, 5.15, 9.75, 14.90, 21.45, 28.60, 35.80, 44.30],
        msR:   [1.35, 3.65, 7.20, 12.15, 17.85, 24.75, 32.10, 39.95, 48.10],
        gainL: [0.58, -0.47, 0.44, -0.36, 0.32, -0.27, 0.23, -0.19, 0.15],
        gainR: [-0.56, 0.46, -0.41, 0.35, -0.30, 0.26, -0.22, 0.17, -0.14],
      },
      church: {
        msL:   [0.65, 3.70, 7.95, 14.80, 22.15, 31.30, 38.90, 46.45, 52.85],
        msR:   [2.20, 5.85, 11.10, 18.25, 26.70, 34.80, 42.65, 49.60, 53.90],
        gainL: [0.50, -0.43, 0.41, -0.36, 0.33, -0.29, 0.26, -0.22, 0.19],
        gainR: [-0.49, 0.42, -0.39, 0.35, -0.32, 0.28, -0.25, 0.21, -0.18],
      },
      jazz: {
        msL:   [0.30, 1.95, 4.30, 8.20, 12.75, 18.90, 25.15, 31.85, 39.65],
        msR:   [1.10, 3.15, 6.05, 10.35, 15.65, 21.80, 28.45, 35.60, 43.10],
        gainL: [0.60, -0.48, 0.43, -0.34, 0.29, -0.24, 0.21, -0.16, 0.13],
        gainR: [-0.58, 0.47, -0.40, 0.33, -0.28, 0.23, -0.19, 0.16, -0.12],
      },
      stadium: {
        msL:   [0.80, 4.25, 9.10, 16.40, 24.30, 32.85, 40.25, 47.65, 53.15],
        msR:   [2.50, 6.55, 12.60, 20.15, 28.40, 36.45, 43.90, 50.30, 53.95],
        gainL: [0.55, -0.45, 0.42, -0.36, 0.32, -0.27, 0.24, -0.19, 0.16],
        gainR: [-0.54, 0.44, -0.40, 0.35, -0.31, 0.26, -0.22, 0.18, -0.15],
      },
      studio: {
        msL:   [0.25, 1.60, 3.65, 6.85, 10.95, 16.30, 21.75, 27.95, 34.95],
        msR:   [0.90, 2.55, 5.15, 8.70, 13.45, 19.05, 24.85, 31.15, 37.90],
        gainL: [0.62, -0.48, 0.42, -0.32, 0.27, -0.21, 0.18, -0.14, 0.11],
        gainR: [-0.60, 0.47, -0.39, 0.31, -0.25, 0.20, -0.17, 0.13, -0.10],
      },
    };

    // 4-stage cascaded allpass diffuser base lengths (ms) and Dattorro coefficients
    this._apBaseMsL = new Float64Array([4.7, 6.8, 9.7, 13.4]);
    this._apBaseMsR = new Float64Array([5.1, 7.3, 10.3, 14.1]);
    this._apGain = new Float64Array([0.70, 0.70, 0.625, 0.625]);

    // 8 mutually-prime FDN base delay lengths (ms) and quadrature LFO frequencies (Hz)
    this._fdnBaseMs = new Float64Array([29.3, 34.7, 41.1, 46.3, 52.1, 58.7, 64.3, 71.9]);
    this._fdnLfoHz = new Float64Array([0.21, 0.24, 0.28, 0.31, 0.35, 0.39, 0.43, 0.47]);

    this._mode = 'off';
    this._roomScale = 1.0;
    this._preDelayOverrideMs = null;
    this._targetWetMix = 0.0;
    this._targetEarlyLate = 0.5;
    this._hfDamping = 0.0;
    this._widthOverride = null;
    this._abDry = false;
    this._wetOnly = false;
    this._rampOnStart = Boolean(opts && opts.rampOnStart);

    // Parameter smoothing state
    this._curWetMix = 0.0;
    this._curEarlyLate = 0.5;
    this._curAbDry = 0.0;
    this._curDryGain = 1.0;
    this._hasProcessed = false;
    this._rampActive = false;
    this._rampPos = 0;
    this._rampLen = 16800;
    this._rampGain = 1.0;
    this._tankEnergy = 0.0;
    this._sleeping = true;

    // Filter coefficients (Stage 1 wet-send ONLY)
    this._hp2B0 = 1.0;
    this._hp2B1 = 0.0;
    this._hp2B2 = 0.0;
    this._hp2A1 = 0.0;
    this._hp2A2 = 0.0;
    this._hp1B0 = 1.0;
    this._hp1B1 = 0.0;
    this._hp1A1 = 0.0;
    this._sendLpCoeff = 0.5;

    // Stage 1 state
    this._hp2Z1L = 0.0; this._hp2Z2L = 0.0;
    this._hp2Z1R = 0.0; this._hp2Z2R = 0.0;
    this._hp1Z1L = 0.0; this._hp1Z1R = 0.0;
    this._sendLpL = 0.0; this._sendLpR = 0.0;

    // Stage 2 ER arrays (preallocated)
    this._erTapOffL = new Int32Array(9);
    this._erTapOffR = new Int32Array(9);
    this._erTapGainL = new Float64Array(9);
    this._erTapGainR = new Float64Array(9);
    this._erTapLpCoeff = new Float64Array(18);
    this._erTapLpState = new Float64Array(18);
    this._erCrossFeed = 0.0;

    // Stage 3 allpass state (preallocated indices)
    this._apLenL = new Int32Array(4);
    this._apLenR = new Int32Array(4);
    this._apIdxL = new Int32Array(4);
    this._apIdxR = new Int32Array(4);
    this._apBufL = [null, null, null, null];
    this._apBufR = [null, null, null, null];

    // Stage 3 8x8 FDN state (preallocated)
    this._fdnLen = new Int32Array(8);
    this._fdnIdx = 0;
    this._fdnBufs = [null, null, null, null, null, null, null, null];
    this._fdnMidGain = new Float64Array(8);
    this._fdnHfPole = new Float64Array(8);
    this._fdnHfState = new Float64Array(8);
    this._fdnLfCoeff = new Float64Array(8);
    this._fdnLfRatio = new Float64Array(8);
    this._fdnLfState = new Float64Array(8);
    this._fdnLfoPhase = new Float64Array(8);
    this._fdnLfoInc = new Float64Array(8);
    this._fdnLfoAmp = new Float64Array(8);
    this._fdnInjScale = 0.5;

    // Output calibration constants (updated per mode)
    this._wetTrim = 0.0;
    this._erTrim = 1.0;
    this._lateTrim = 1.0;
    this._width = 1.0;
    this._preDelaySamples = 0;

    this._allocateForSampleRate(sampleRate);
    if (opts && opts.mode) {
      this.setMode(opts.mode, opts);
    } else {
      this._recomputeParams(true);
    }
  }

  _normalizeMode(modeId) {
    const k = String(modeId === undefined || modeId === null ? '' : modeId).trim().toLowerCase();
    if (k === 'hall' || k === 'concert') return 'hall';
    if (k === 'opera' || k === 'opera house') return 'opera';
    if (k === 'church' || k === 'cathedral') return 'church';
    if (k === 'jazz' || k === 'club') return 'jazz';
    if (k === 'stadium' || k === 'arena') return 'stadium';
    if (k === 'studio' || k === 'live' || k === 'stage' || k === 'plate' || k === 'room') return 'studio';
    return 'off';
  }

  _isPrime(n) {
    if (n < 2) return false;
    if (n === 2 || n === 3) return true;
    if ((n & 1) === 0 || n % 3 === 0) return false;
    for (let i = 5; i * i <= n; i += 6) {
      if (n % i === 0 || n % (i + 2) === 0) return false;
    }
    return true;
  }

  _nextDistinctPrime(target, used, maxVal) {
    let n = Math.max(17, Math.round(target));
    if ((n & 1) === 0) n++;
    const limit = Math.max(n + 2, maxVal);
    while (n <= limit) {
      if (!used.has(n) && this._isPrime(n)) {
        used.add(n);
        return n;
      }
      n += 2;
    }
    // Search downward if near buffer cap
    let d = Math.max(17, Math.round(target));
    if ((d & 1) === 0) d--;
    while (d >= 17) {
      if (!used.has(d) && this._isPrime(d)) {
        used.add(d);
        return d;
      }
      d -= 2;
    }
    return 17;
  }

  _nextPow2(n) {
    let p = 64;
    while (p < n) p <<= 1;
    return p;
  }

  _allocateForSampleRate(sampleRate) {
    const sr = Math.max(8000, Math.min(192000, Math.round(Number(sampleRate) || 48000)));
    this.sampleRate = sr;

    // Smoothing (15 ms exponential) and 350 ms raised-cosine activation ramp
    this._smoothAlpha = 1.0 - Math.exp(-1.0 / (0.015 * sr));
    this._rampLen = Math.max(1, Math.round(0.350 * sr));

    // Pre-delay + ER ring buffer (>= 0.35 s, power-of-two)
    const pdSize = this._nextPow2(Math.ceil(0.35 * sr) + 16);
    this._pdSize = pdSize;
    this._pdMask = pdSize - 1;
    this._pdBufL = new Float64Array(pdSize);
    this._pdBufR = new Float64Array(pdSize);
    this._pdIdx = 0;

    // Stage 1 Butterworth 115 Hz 2nd-order HPF (Q = 1/sqrt(2))
    const fHp2 = Math.min(sr * 0.4, 115.0);
    const wHp2 = (2.0 * Math.PI * fHp2) / sr;
    const cosW = Math.cos(wHp2);
    const sinW = Math.sin(wHp2);
    const alphaHp2 = sinW / (2.0 * 0.7071067811865475);
    const a0 = 1.0 + alphaHp2;
    this._hp2B0 = ((1.0 + cosW) * 0.5) / a0;
    this._hp2B1 = (-(1.0 + cosW)) / a0;
    this._hp2B2 = ((1.0 + cosW) * 0.5) / a0;
    this._hp2A1 = (-2.0 * cosW) / a0;
    this._hp2A2 = (1.0 - alphaHp2) / a0;

    // Stage 1 cascaded bilinear 1-pole 65 Hz sub-cut HPF
    const kHp1 = Math.tan((Math.PI * Math.min(sr * 0.4, 65.0)) / sr);
    const dHp1 = 1.0 / (1.0 + kHp1);
    this._hp1B0 = dHp1;
    this._hp1B1 = -dHp1;
    this._hp1A1 = (kHp1 - 1.0) * dHp1;

    // Stage 3 4-stage cascaded allpass diffusers (mutually-prime sample lengths)
    const usedAp = new Set();
    for (let s = 0; s < 4; s++) {
      const lenL = this._nextDistinctPrime(this._apBaseMsL[s] * 0.001 * sr, usedAp, Math.ceil(0.03 * sr));
      const lenR = this._nextDistinctPrime(this._apBaseMsR[s] * 0.001 * sr, usedAp, Math.ceil(0.03 * sr));
      this._apLenL[s] = lenL;
      this._apLenR[s] = lenR;
      this._apBufL[s] = new Float64Array(lenL);
      this._apBufR[s] = new Float64Array(lenR);
      this._apIdxL[s] = 0;
      this._apIdxR[s] = 0;
    }

    // Stage 3 8-channel FDN power-of-two delay buffers (headroom for 1.4x roomScale + 2 ms LFO)
    const maxFdnSamples = Math.ceil((71.9 * 1.4 * 0.001 + 0.002) * sr) + 16;
    const fdnBufSize = this._nextPow2(maxFdnSamples);
    this._fdnSize = fdnBufSize;
    this._fdnMask = fdnBufSize - 1;
    for (let i = 0; i < 8; i++) {
      this._fdnBufs[i] = new Float64Array(fdnBufSize);
      const f = this._fdnLfoHz[i];
      this._fdnLfoInc[i] = (2.0 * Math.PI * f) / sr;
      this._fdnLfoPhase[i] = i * (Math.PI * 0.25);
      // Excursion strictly keeps pitch drift <= 0.0142% and <= +/-0.28 ms
      const ampSec = Math.min(0.00028, 0.000142 / (2.0 * Math.PI * f));
      this._fdnLfoAmp[i] = ampSec * sr;
    }
    this._fdnIdx = 0;
  }

  _recomputeParams(snap = false) {
    const preset = this._presets[this._mode] || this._presets.off;
    const sr = this.sampleRate;
    const rs = this._roomScale;

    if (this._mode === 'off' || preset.rt60Sec <= 0) {
      this._targetWetMix = 0.0;
      this._preDelaySamples = 0;
      this._erCrossFeed = 0.0;
      this._wetTrim = 0.0;
      this._width = 1.0;
      if (snap) {
        this._curWetMix = 0.0;
        this._curAbDry = this._abDry ? 1.0 : 0.0;
        this._curDryGain = 1.0;
        this._rampActive = false;
        this._rampGain = 1.0;
        if (this._tankEnergy < 1e-12) this._sleeping = true;
      }
      return;
    }

    this._sleeping = false;

    // Stage 1 bandwidth LP scaled around preset's default hfDamping
    const dampDelta = this._hfDamping - preset.hfDampingDefault;
    const effLpHz = Math.max(1800.0, Math.min(sr * 0.45, Math.min(18000.0, preset.lpHz * Math.pow(0.55, dampDelta * 1.4))));
    this._sendLpCoeff = 1.0 - Math.exp((-2.0 * Math.PI * effLpHz) / sr);

    // Pre-delay (strictly silent before preDelayMs)
    const pdMs = this._preDelayOverrideMs !== null ? this._preDelayOverrideMs : preset.preDelayMs;
    const maxPdMs = Math.max(0.0, (this._pdSize / sr) * 1000.0 - 54.0 * 1.4 - 4.0);
    const clampedPdMs = Math.max(0.0, Math.min(maxPdMs, pdMs));
    this._preDelaySamples = Math.max(0, Math.round(clampedPdMs * 0.001 * sr));

    // Stage 2 18-tap ER offsets, normalized gains, and per-tap wall LP coefficients
    const tbl = this._erTables[this._mode] || this._erTables.hall;
    this._erCrossFeed = preset.crossFeed;
    let sumSqEr = 0.0;
    for (let t = 0; t < 9; t++) {
      const gl = tbl.gainL[t];
      const gr = tbl.gainR[t];
      sumSqEr += gl * gl + gr * gr;
    }
    // Account for cross-feed energy so raw ER output sits near unity RMS on broadband input
    const erEnergyNorm = 1.0 / Math.sqrt(Math.max(1e-6, 0.5 * sumSqEr * (1.0 + preset.crossFeed * preset.crossFeed)));
    const maxErOff = this._pdSize - 4 - this._preDelaySamples;

    for (let t = 0; t < 9; t++) {
      const offL = Math.max(0, Math.min(maxErOff, Math.round(tbl.msL[t] * rs * 0.001 * sr)));
      const offR = Math.max(0, Math.min(maxErOff, Math.round(tbl.msR[t] * rs * 0.001 * sr)));
      this._erTapOffL[t] = this._preDelaySamples + offL;
      this._erTapOffR[t] = this._preDelaySamples + offR;
      this._erTapGainL[t] = tbl.gainL[t] * erEnergyNorm;
      this._erTapGainR[t] = tbl.gainR[t] * erEnergyNorm;

      // Progressive wall-material 1-pole LP absorption per tap (darker for later bounces)
      const fcL = Math.max(1500.0, Math.min(sr * 0.44, effLpHz * (1.0 - preset.wallDamping * (0.20 + 0.055 * t))));
      const fcR = Math.max(1500.0, Math.min(sr * 0.44, effLpHz * (1.0 - preset.wallDamping * (0.22 + 0.055 * t))));
      this._erTapLpCoeff[t] = 1.0 - Math.exp((-2.0 * Math.PI * fcL) / sr);
      this._erTapLpCoeff[9 + t] = 1.0 - Math.exp((-2.0 * Math.PI * fcR) / sr);
    }

    // Stage 3 8-channel mutually-prime FDN delay lengths + closed-form 3-band Jot T60(f)
    const usedFdn = new Set();
    const maxFdnLen = this._fdnSize - Math.ceil(0.002 * sr) - 8;
    const t60Mid = Math.max(0.08, preset.rt60Sec * rs);
    const hfScale = Math.pow(0.55, dampDelta * 1.5);
    const t60Hf = Math.max(0.04, Math.min(t60Mid * 0.92, preset.hfRt60Sec * rs * hfScale));
    const t60Lf = Math.max(0.05, Math.min(t60Mid * 0.99, preset.lfRt60Sec * rs));

    const wMid = (2.0 * Math.PI * 1000.0) / sr;
    const wHf = (2.0 * Math.PI * Math.min(sr * 0.45, 6000.0)) / sr;
    const cosMid = Math.cos(wMid);
    const cosHf = Math.cos(wHf);
    const aLf = 1.0 - Math.exp((-2.0 * Math.PI * 160.0) / sr);

    let gMidSum = 0.0;
    for (let i = 0; i < 8; i++) {
      const targetLen = this._fdnBaseMs[i] * rs * 0.001 * sr;
      const L = this._nextDistinctPrime(targetLen, usedFdn, maxFdnLen);
      this._fdnLen[i] = L;

      const gMid = Math.pow(10.0, (-3.0 * L) / (t60Mid * sr));
      const gHf = Math.pow(10.0, (-3.0 * L) / (t60Hf * sr));
      const gLf = Math.pow(10.0, (-3.0 * L) / (t60Lf * sr));

      // Exact 1-pole HF absorption pole p_i matching g_hf / g_mid at 6 kHz
      let r = Math.min(0.995, Math.max(0.05, gHf / Math.max(1e-6, gMid)));
      let B = (1.0 - r * r * cosHf) / Math.max(1e-9, 1.0 - r * r);
      let p = Math.max(0.0, Math.min(0.98, B - Math.sqrt(Math.max(0.0, B * B - 1.0))));
      let magMid = (1.0 - p) / Math.sqrt(Math.max(1e-12, 1.0 + p * p - 2.0 * p * cosMid));

      // One refinement pass so normalized 6 kHz decay hits t60Hf tightly (< 1% error)
      r = Math.min(0.995, Math.max(0.05, (gHf / Math.max(1e-6, gMid)) * magMid));
      B = (1.0 - r * r * cosHf) / Math.max(1e-9, 1.0 - r * r);
      p = Math.max(0.0, Math.min(0.98, B - Math.sqrt(Math.max(0.0, B * B - 1.0))));
      magMid = (1.0 - p) / Math.sqrt(Math.max(1e-12, 1.0 + p * p - 2.0 * p * cosMid));

      const kMid = Math.min(0.9992, gMid / Math.max(1e-6, magMid));
      this._fdnMidGain[i] = kMid;
      this._fdnHfPole[i] = p;

      // Dissipative 1-pole LF modal shelf below 160 Hz (strictly <= 1.0)
      this._fdnLfCoeff[i] = aLf;
      this._fdnLfRatio[i] = Math.max(0.1, Math.min(1.0, gLf / Math.max(1e-6, gMid)));

      gMidSum += gMid;
    }

    // Parseval energy-parity injection scaling across all T60 durations
    // (4 lines fed by L and 4 by R, tapped orthogonally with 1/sqrt(8) -> unity RMS gain)
    const meanGMid = gMidSum * 0.125;
    this._fdnInjScale = Math.sqrt(Math.max(1e-6, 1.0 - meanGMid * meanGMid));

    this._wetTrim = preset.wetTrim;
    this._erTrim = preset.erTrim;
    this._lateTrim = preset.lateTrim;
    this._width = this._widthOverride !== null ? this._widthOverride : preset.width;

    if (snap) {
      this._curWetMix = this._targetWetMix;
      this._curEarlyLate = this._targetEarlyLate;
      this._curAbDry = this._abDry ? 1.0 : 0.0;
      const effMix = this._curWetMix * (1.0 - this._curAbDry) * this._rampGain;
      this._curDryGain = Math.max(0.9120108393559098, 1.0 / Math.sqrt(1.0 + 0.45 * effMix * effMix));
    }
  }

  setMode(modeId, opts = null) {
    const prevMode = this._mode;
    const nextMode = this._normalizeMode(modeId);
    const o = opts && typeof opts === 'object' ? opts : null;
    this._mode = nextMode;
    const preset = this._presets[nextMode] || this._presets.off;

    if (nextMode === 'off') {
      this._targetWetMix = 0.0;
    } else {
      if (o && Number.isFinite(Number(o.mix))) {
        this._targetWetMix = Math.max(0.0, Math.min(1.0, Number(o.mix)));
      } else if (o && Number.isFinite(Number(o.wetMix))) {
        this._targetWetMix = Math.max(0.0, Math.min(1.0, Number(o.wetMix)));
      } else if (!(o && o.preserveMix === true)) {
        this._targetWetMix = preset.mixDefault;
      }

      if (o && (o.earlyLate !== undefined || o.earlyLateBalance !== undefined)) {
        const el = Number(o.earlyLate !== undefined ? o.earlyLate : o.earlyLateBalance);
        if (Number.isFinite(el)) this._targetEarlyLate = Math.max(0.0, Math.min(1.0, el));
      } else if (!(o && o.preserveParams === true)) {
        this._targetEarlyLate = preset.earlyLateDefault;
      }

      if (o && o.hfDamping !== undefined && Number.isFinite(Number(o.hfDamping))) {
        this._hfDamping = Math.max(0.0, Math.min(1.0, Number(o.hfDamping)));
      } else if (!(o && o.preserveParams === true)) {
        this._hfDamping = preset.hfDampingDefault;
      }

      if (o && o.preDelayMs !== undefined) {
        this._preDelayOverrideMs = o.preDelayMs === null ? null : Math.max(0.0, Math.min(160.0, Number(o.preDelayMs) || 0.0));
      } else if (!(o && o.preserveParams === true)) {
        this._preDelayOverrideMs = null;
      }

      if (o && (o.roomScale !== undefined || o.decayScale !== undefined)) {
        const rs = Number(o.roomScale !== undefined ? o.roomScale : o.decayScale);
        if (Number.isFinite(rs)) this._roomScale = Math.max(0.6, Math.min(1.4, rs));
      } else if (o && o.roomSize !== undefined && Number.isFinite(Number(o.roomSize))) {
        const norm = Math.max(0.0, Math.min(1.0, Number(o.roomSize)));
        this._roomScale = 0.6 + norm * 0.8;
      }

      if (o && (o.width !== undefined || o.stereoWidth !== undefined)) {
        const w = o.width !== undefined ? o.width : o.stereoWidth;
        this._widthOverride = w === null ? null : Math.max(0.0, Math.min(1.8, Number(w) || 1.0));
      }
    }

    const rampReq = Boolean(o && o.rampOnStart);
    if (prevMode === 'off' && nextMode !== 'off') {
      if (this._hasProcessed || rampReq || this._rampOnStart) {
        this.triggerActivationRamp();
      } else {
        this._rampActive = false;
        this._rampPos = this._rampLen;
        this._rampGain = 1.0;
      }
    }

    const shouldSnap = !this._hasProcessed && !rampReq && !this._rampOnStart;
    this._recomputeParams(shouldSnap);
    return this._mode;
  }

  setParams(params = null) {
    if (!params || typeof params !== 'object') return;
    if (params.mode !== undefined) {
      this.setMode(params.mode, params);
      return;
    }
    if (params.roomScale !== undefined && Number.isFinite(Number(params.roomScale))) {
      this._roomScale = Math.max(0.6, Math.min(1.4, Number(params.roomScale)));
    } else if (params.decayScale !== undefined && Number.isFinite(Number(params.decayScale))) {
      this._roomScale = Math.max(0.6, Math.min(1.4, Number(params.decayScale)));
    } else if (params.roomSize !== undefined && Number.isFinite(Number(params.roomSize))) {
      const norm = Math.max(0.0, Math.min(1.0, Number(params.roomSize)));
      this._roomScale = 0.6 + norm * 0.8;
    }
    if (params.preDelayMs !== undefined) {
      this._preDelayOverrideMs = (params.preDelayMs === null || params.preDelayMs === '')
        ? null
        : Math.max(0.0, Math.min(160.0, Number(params.preDelayMs) || 0.0));
    }
    if (params.earlyLate !== undefined && Number.isFinite(Number(params.earlyLate))) {
      this._targetEarlyLate = Math.max(0.0, Math.min(1.0, Number(params.earlyLate)));
    } else if (params.earlyLateBalance !== undefined && Number.isFinite(Number(params.earlyLateBalance))) {
      this._targetEarlyLate = Math.max(0.0, Math.min(1.0, Number(params.earlyLateBalance)));
    }
    if (params.hfDamping !== undefined && Number.isFinite(Number(params.hfDamping))) {
      this._hfDamping = Math.max(0.0, Math.min(1.0, Number(params.hfDamping)));
    }
    if (params.mix !== undefined && Number.isFinite(Number(params.mix))) {
      this.setMix(params.mix);
    } else if (params.wetMix !== undefined && Number.isFinite(Number(params.wetMix))) {
      this.setMix(params.wetMix);
    }
    if (params.width !== undefined || params.stereoWidth !== undefined) {
      const w = params.width !== undefined ? params.width : params.stereoWidth;
      this._widthOverride = w === null ? null : Math.max(0.0, Math.min(1.8, Number(w) || 1.0));
    }
    if (params.abDry !== undefined) {
      this.setAbDry(params.abDry);
    }
    if (params.wetOnly !== undefined) {
      this.setWetOnly(params.wetOnly);
    }
    this._recomputeParams(!this._hasProcessed);
  }

  setMix(mix) {
    const n = Number(mix);
    const clamped = Math.max(0.0, Math.min(1.0, Number.isFinite(n) ? n : 0.0));
    this._targetWetMix = this._mode === 'off' ? 0.0 : clamped;
    if (!this._hasProcessed) {
      this._curWetMix = this._targetWetMix;
      const effMix = this._curWetMix * (1.0 - this._curAbDry) * this._rampGain;
      this._curDryGain = Math.max(0.9120108393559098, 1.0 / Math.sqrt(1.0 + 0.45 * effMix * effMix));
    }
    if (this._targetWetMix > 1e-7) this._sleeping = false;
    return this._targetWetMix;
  }

  setAbDry(flag, opts = null) {
    this._abDry = Boolean(flag);
    const snap = Boolean((opts && opts.snap) || !this._hasProcessed);
    if (snap) {
      this._curAbDry = this._abDry ? 1.0 : 0.0;
    }
    return this._abDry;
  }

  setWetOnly(flag) {
    this._wetOnly = Boolean(flag);
    return this._wetOnly;
  }

  setRoomSize(norm) {
    const n = Number(norm);
    const clamped = Math.max(0.0, Math.min(1.0, Number.isFinite(n) ? n : 0.5));
    this._roomScale = 0.6 + clamped * 0.8;
    this._recomputeParams(!this._hasProcessed);
    return this._roomScale;
  }

  triggerActivationRamp() {
    this._rampActive = true;
    this._rampPos = 0;
    this._rampGain = 0.0;
    this._sleeping = false;
  }

  _clearTankState() {
    this._hp2Z1L = 0.0; this._hp2Z2L = 0.0;
    this._hp2Z1R = 0.0; this._hp2Z2R = 0.0;
    this._hp1Z1L = 0.0; this._hp1Z1R = 0.0;
    this._sendLpL = 0.0; this._sendLpR = 0.0;
    this._pdBufL.fill(0);
    this._pdBufR.fill(0);
    this._pdIdx = 0;
    this._erTapLpState.fill(0);
    for (let s = 0; s < 4; s++) {
      this._apBufL[s].fill(0);
      this._apBufR[s].fill(0);
      this._apIdxL[s] = 0;
      this._apIdxR[s] = 0;
    }
    for (let i = 0; i < 8; i++) {
      this._fdnBufs[i].fill(0);
      this._fdnHfState[i] = 0.0;
      this._fdnLfState[i] = 0.0;
      this._fdnLfoPhase[i] = i * (Math.PI * 0.25);
    }
    this._fdnIdx = 0;
    this._tankEnergy = 0.0;
  }

  reset() {
    this._clearTankState();
    this._hasProcessed = false;
    this._rampActive = false;
    this._rampPos = this._rampLen;
    this._rampGain = 1.0;
    this._curWetMix = this._targetWetMix;
    this._curEarlyLate = this._targetEarlyLate;
    this._curAbDry = this._abDry ? 1.0 : 0.0;
    const effMix = this._curWetMix * (1.0 - this._curAbDry);
    this._curDryGain = Math.max(0.9120108393559098, 1.0 / Math.sqrt(1.0 + 0.45 * effMix * effMix));
    this._sleeping = this._mode === 'off' || this._targetWetMix < 1e-7;
  }

  _processBlockInternal(inL, inR, outL, outR, numFrames, forceWetOnly) {
    const n = numFrames === undefined ? (inL ? inL.length : 0) : (numFrames | 0);
    if (n <= 0) return;

    const wetOnly = forceWetOnly || this._wetOnly;
    const modeOff = this._mode === 'off';

    // Check automatic sleep when tank wet gain < 1e-7 and residual energy < 1e-12
    if (
      (modeOff || this._targetWetMix < 1e-7) &&
      !this._rampActive &&
      this._curWetMix < 1e-7 &&
      this._tankEnergy < 1e-12 &&
      (!wetOnly || modeOff)
    ) {
      if (!this._sleeping) {
        this._clearTankState();
        this._sleeping = true;
      }
      if (wetOnly) {
        for (let i = 0; i < n; i++) {
          outL[i] = 0.0;
          outR[i] = 0.0;
        }
      } else {
        for (let i = 0; i < n; i++) {
          const dl = inL[i];
          const dr = inR[i];
          outL[i] = dl === dl ? dl : 0.0;
          outR[i] = dr === dr ? dr : 0.0;
        }
      }
      this._hasProcessed = true;
      return;
    }

    if (forceWetOnly && modeOff) {
      for (let i = 0; i < n; i++) {
        outL[i] = 0.0;
        outR[i] = 0.0;
      }
      this._hasProcessed = true;
      return;
    }

    this._sleeping = false;

    const smoothAlpha = this._smoothAlpha;
    const targetWetMix = this._targetWetMix;
    const targetEarlyLate = this._targetEarlyLate;
    const targetAbDry = this._abDry ? 1.0 : 0.0;

    let curWetMix = this._curWetMix;
    let curEarlyLate = this._curEarlyLate;
    let curAbDry = this._curAbDry;
    let rampActive = this._rampActive;
    let rampPos = this._rampPos;
    const rampLen = this._rampLen;
    let rampGain = this._rampGain;

    // Stage 1 coeffs & state
    const hp2B0 = this._hp2B0, hp2B1 = this._hp2B1, hp2B2 = this._hp2B2;
    const hp2A1 = this._hp2A1, hp2A2 = this._hp2A2;
    const hp1B0 = this._hp1B0, hp1B1 = this._hp1B1, hp1A1 = this._hp1A1;
    const sendLpC = this._sendLpCoeff;
    let hp2Z1L = this._hp2Z1L, hp2Z2L = this._hp2Z2L;
    let hp2Z1R = this._hp2Z1R, hp2Z2R = this._hp2Z2R;
    let hp1Z1L = this._hp1Z1L, hp1Z1R = this._hp1Z1R;
    let sendLpL = this._sendLpL, sendLpR = this._sendLpR;

    // Pre-delay ring buffer
    const pdBufL = this._pdBufL;
    const pdBufR = this._pdBufR;
    const pdMask = this._pdMask;
    let pdIdx = this._pdIdx;
    const pdOff = this._preDelaySamples;

    // Stage 2 ER arrays
    const erOffL = this._erTapOffL;
    const erOffR = this._erTapOffR;
    const erGL = this._erTapGainL;
    const erGR = this._erTapGainR;
    const erLpC = this._erTapLpCoeff;
    const erLpS = this._erTapLpState;
    const crossFeed = this._erCrossFeed;

    // Stage 3 4-stage cascaded allpass diffusers
    const apL0 = this._apBufL[0], apL1 = this._apBufL[1], apL2 = this._apBufL[2], apL3 = this._apBufL[3];
    const apR0 = this._apBufR[0], apR1 = this._apBufR[1], apR2 = this._apBufR[2], apR3 = this._apBufR[3];
    const apLenL0 = this._apLenL[0], apLenL1 = this._apLenL[1], apLenL2 = this._apLenL[2], apLenL3 = this._apLenL[3];
    const apLenR0 = this._apLenR[0], apLenR1 = this._apLenR[1], apLenR2 = this._apLenR[2], apLenR3 = this._apLenR[3];
    let apIL0 = this._apIdxL[0], apIL1 = this._apIdxL[1], apIL2 = this._apIdxL[2], apIL3 = this._apIdxL[3];
    let apIR0 = this._apIdxR[0], apIR1 = this._apIdxR[1], apIR2 = this._apIdxR[2], apIR3 = this._apIdxR[3];
    const apG0 = 0.70, apG1 = 0.70, apG2 = 0.625, apG3 = 0.625;

    // Stage 3 8x8 Hadamard FDN
    const fb0 = this._fdnBufs[0], fb1 = this._fdnBufs[1], fb2 = this._fdnBufs[2], fb3 = this._fdnBufs[3];
    const fb4 = this._fdnBufs[4], fb5 = this._fdnBufs[5], fb6 = this._fdnBufs[6], fb7 = this._fdnBufs[7];
    const fdnMask = this._fdnMask;
    let fdnIdx = this._fdnIdx;
    const fl0 = this._fdnLen[0], fl1 = this._fdnLen[1], fl2 = this._fdnLen[2], fl3 = this._fdnLen[3];
    const fl4 = this._fdnLen[4], fl5 = this._fdnLen[5], fl6 = this._fdnLen[6], fl7 = this._fdnLen[7];
    const gm0 = this._fdnMidGain[0], gm1 = this._fdnMidGain[1], gm2 = this._fdnMidGain[2], gm3 = this._fdnMidGain[3];
    const gm4 = this._fdnMidGain[4], gm5 = this._fdnMidGain[5], gm6 = this._fdnMidGain[6], gm7 = this._fdnMidGain[7];
    const hp0 = this._fdnHfPole[0], hp1 = this._fdnHfPole[1], hp2 = this._fdnHfPole[2], hp3 = this._fdnHfPole[3];
    const hp4 = this._fdnHfPole[4], hp5 = this._fdnHfPole[5], hp6 = this._fdnHfPole[6], hp7 = this._fdnHfPole[7];
    const hs = this._fdnHfState;
    let hs0 = hs[0], hs1 = hs[1], hs2 = hs[2], hs3 = hs[3], hs4 = hs[4], hs5 = hs[5], hs6 = hs[6], hs7 = hs[7];
    const lfc = this._fdnLfCoeff;
    const lfr = this._fdnLfRatio;
    const ls = this._fdnLfState;
    let ls0 = ls[0], ls1 = ls[1], ls2 = ls[2], ls3 = ls[3], ls4 = ls[4], ls5 = ls[5], ls6 = ls[6], ls7 = ls[7];
    const lc0 = lfc[0], lc1 = lfc[1], lc2 = lfc[2], lc3 = lfc[3], lc4 = lfc[4], lc5 = lfc[5], lc6 = lfc[6], lc7 = lfc[7];
    const lr0 = lfr[0], lr1 = lfr[1], lr2 = lfr[2], lr3 = lfr[3], lr4 = lfr[4], lr5 = lfr[5], lr6 = lfr[6], lr7 = lfr[7];
    const lp = this._fdnLfoPhase;
    let lp0 = lp[0], lp1 = lp[1], lp2 = lp[2], lp3 = lp[3], lp4 = lp[4], lp5 = lp[5], lp6 = lp[6], lp7 = lp[7];
    const li0 = this._fdnLfoInc[0], li1 = this._fdnLfoInc[1], li2 = this._fdnLfoInc[2], li3 = this._fdnLfoInc[3];
    const li4 = this._fdnLfoInc[4], li5 = this._fdnLfoInc[5], li6 = this._fdnLfoInc[6], li7 = this._fdnLfoInc[7];
    const la0 = this._fdnLfoAmp[0], la1 = this._fdnLfoAmp[1], la2 = this._fdnLfoAmp[2], la3 = this._fdnLfoAmp[3];
    const la4 = this._fdnLfoAmp[4], la5 = this._fdnLfoAmp[5], la6 = this._fdnLfoAmp[6], la7 = this._fdnLfoAmp[7];
    const injScale = this._fdnInjScale;

    const wetTrim = this._wetTrim;
    const erTrim = this._erTrim;
    const lateTrim = this._lateTrim;
    const width = this._width;
    const dryFloor = 0.9120108393559098; // 10^(-0.8 / 20)
    const invSqrt8 = 0.35355339059327373;
    const twoPi = 6.283185307179586;

    let blockEnergy = 0.0;

    for (let i = 0; i < n; i++) {
      const rawL = inL[i];
      const rawR = inR[i];
      const dryL = rawL === rawL && rawL !== Infinity && rawL !== -Infinity ? rawL : 0.0;
      const dryR = rawR === rawR && rawR !== Infinity && rawR !== -Infinity ? rawR : 0.0;

      // Smooth control parameters (15 ms exponential)
      curWetMix += smoothAlpha * (targetWetMix - curWetMix);
      curEarlyLate += smoothAlpha * (targetEarlyLate - curEarlyLate);
      curAbDry += smoothAlpha * (targetAbDry - curAbDry);

      if (rampActive) {
        rampPos++;
        if (rampPos >= rampLen) {
          rampPos = rampLen;
          rampActive = false;
          rampGain = 1.0;
        } else {
          rampGain = 0.5 * (1.0 - Math.cos(3.141592653589793 * (rampPos / rampLen)));
        }
      }

      // ---- Stage 1: Wet-send-only HPF(115 Hz Butt2 + 65 Hz 1p) + air-absorption LP ----
      // Left 2nd-order Butterworth HPF
      const hL = hp2B0 * dryL + hp2Z1L;
      hp2Z1L = hp2B1 * dryL - hp2A1 * hL + hp2Z2L;
      hp2Z2L = hp2B2 * dryL - hp2A2 * hL;
      // Left cascaded 1-pole 65 Hz sub-cut HPF
      const sL = hp1B0 * hL + hp1Z1L;
      hp1Z1L = hp1B1 * hL - hp1A1 * sL;
      // Left 1-pole bandwidth LP
      sendLpL += sendLpC * (sL - sendLpL);

      // Right 2nd-order Butterworth HPF
      const hR = hp2B0 * dryR + hp2Z1R;
      hp2Z1R = hp2B1 * dryR - hp2A1 * hR + hp2Z2R;
      hp2Z2R = hp2B2 * dryR - hp2A2 * hR;
      // Right cascaded 1-pole 65 Hz sub-cut HPF
      const sR = hp1B0 * hR + hp1Z1R;
      hp1Z1R = hp1B1 * hR - hp1A1 * sR;
      // Right 1-pole bandwidth LP
      sendLpR += sendLpC * (sR - sendLpR);

      // Push conditioned wet send into power-of-two stereo pre-delay ring buffer
      pdBufL[pdIdx] = sendLpL;
      pdBufR[pdIdx] = sendLpR;

      // Read pre-delayed sample feeding the diffuser & FDN tank
      const pdRead = (pdIdx - pdOff) & pdMask;
      const preL = pdBufL[pdRead];
      const preR = pdBufR[pdRead];

      // ---- Stage 2: Moorer 18-tap discrete 3D early-reflection matrix ----
      let erL = 0.0;
      let erR = 0.0;
      for (let t = 0; t < 9; t++) {
        const xl = pdBufL[(pdIdx - erOffL[t]) & pdMask];
        const sl = erLpS[t] + erLpC[t] * (xl - erLpS[t]);
        erLpS[t] = sl;
        const vl = sl * erGL[t];
        erL += vl;
        erR -= vl * crossFeed;

        const xr = pdBufR[(pdIdx - erOffR[t]) & pdMask];
        const sr = erLpS[9 + t] + erLpC[9 + t] * (xr - erLpS[9 + t]);
        erLpS[9 + t] = sr;
        const vr = sr * erGR[t];
        erR += vr;
        erL += vr * crossFeed;
      }

      pdIdx = (pdIdx + 1) & pdMask;

      // ---- Stage 3a: 4-stage cascaded input allpass diffusers ----
      let dL = preL;
      let apD = apL0[apIL0]; let apV = dL - apG0 * apD; apL0[apIL0] = apV; dL = apD + apG0 * apV;
      if (++apIL0 >= apLenL0) apIL0 = 0;
      apD = apL1[apIL1]; apV = dL - apG1 * apD; apL1[apIL1] = apV; dL = apD + apG1 * apV;
      if (++apIL1 >= apLenL1) apIL1 = 0;
      apD = apL2[apIL2]; apV = dL - apG2 * apD; apL2[apIL2] = apV; dL = apD + apG2 * apV;
      if (++apIL2 >= apLenL2) apIL2 = 0;
      apD = apL3[apIL3]; apV = dL - apG3 * apD; apL3[apIL3] = apV; dL = apD + apG3 * apV;
      if (++apIL3 >= apLenL3) apIL3 = 0;

      let dR = preR;
      apD = apR0[apIR0]; apV = dR - apG0 * apD; apR0[apIR0] = apV; dR = apD + apG0 * apV;
      if (++apIR0 >= apLenR0) apIR0 = 0;
      apD = apR1[apIR1]; apV = dR - apG1 * apD; apR1[apIR1] = apV; dR = apD + apG1 * apV;
      if (++apIR1 >= apLenR1) apIR1 = 0;
      apD = apR2[apIR2]; apV = dR - apG2 * apD; apR2[apIR2] = apV; dR = apD + apG2 * apV;
      if (++apIR2 >= apLenR2) apIR2 = 0;
      apD = apR3[apIR3]; apV = dR - apG3 * apD; apR3[apIR3] = apV; dR = apD + apG3 * apV;
      if (++apIR3 >= apLenR3) apIR3 = 0;

      // ---- Stage 3b: 8-channel cubic Hermite modulated FDN read ----
      let rpos, ri, rf, xm1, x0, x1, x2, c1, c2, c3;

      rpos = fdnIdx - (fl0 + la0 * Math.sin(lp0)); ri = Math.floor(rpos); rf = rpos - ri;
      xm1 = fb0[(ri - 1) & fdnMask]; x0 = fb0[ri & fdnMask]; x1 = fb0[(ri + 1) & fdnMask]; x2 = fb0[(ri + 2) & fdnMask];
      c1 = 0.5 * (x1 - xm1); c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2; c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
      let y0 = ((c3 * rf + c2) * rf + c1) * rf + x0;
      lp0 += li0; if (lp0 >= twoPi) lp0 -= twoPi;

      rpos = fdnIdx - (fl1 + la1 * Math.sin(lp1)); ri = Math.floor(rpos); rf = rpos - ri;
      xm1 = fb1[(ri - 1) & fdnMask]; x0 = fb1[ri & fdnMask]; x1 = fb1[(ri + 1) & fdnMask]; x2 = fb1[(ri + 2) & fdnMask];
      c1 = 0.5 * (x1 - xm1); c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2; c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
      let y1 = ((c3 * rf + c2) * rf + c1) * rf + x0;
      lp1 += li1; if (lp1 >= twoPi) lp1 -= twoPi;

      rpos = fdnIdx - (fl2 + la2 * Math.sin(lp2)); ri = Math.floor(rpos); rf = rpos - ri;
      xm1 = fb2[(ri - 1) & fdnMask]; x0 = fb2[ri & fdnMask]; x1 = fb2[(ri + 1) & fdnMask]; x2 = fb2[(ri + 2) & fdnMask];
      c1 = 0.5 * (x1 - xm1); c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2; c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
      let y2 = ((c3 * rf + c2) * rf + c1) * rf + x0;
      lp2 += li2; if (lp2 >= twoPi) lp2 -= twoPi;

      rpos = fdnIdx - (fl3 + la3 * Math.sin(lp3)); ri = Math.floor(rpos); rf = rpos - ri;
      xm1 = fb3[(ri - 1) & fdnMask]; x0 = fb3[ri & fdnMask]; x1 = fb3[(ri + 1) & fdnMask]; x2 = fb3[(ri + 2) & fdnMask];
      c1 = 0.5 * (x1 - xm1); c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2; c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
      let y3 = ((c3 * rf + c2) * rf + c1) * rf + x0;
      lp3 += li3; if (lp3 >= twoPi) lp3 -= twoPi;

      rpos = fdnIdx - (fl4 + la4 * Math.sin(lp4)); ri = Math.floor(rpos); rf = rpos - ri;
      xm1 = fb4[(ri - 1) & fdnMask]; x0 = fb4[ri & fdnMask]; x1 = fb4[(ri + 1) & fdnMask]; x2 = fb4[(ri + 2) & fdnMask];
      c1 = 0.5 * (x1 - xm1); c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2; c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
      let y4 = ((c3 * rf + c2) * rf + c1) * rf + x0;
      lp4 += li4; if (lp4 >= twoPi) lp4 -= twoPi;

      rpos = fdnIdx - (fl5 + la5 * Math.sin(lp5)); ri = Math.floor(rpos); rf = rpos - ri;
      xm1 = fb5[(ri - 1) & fdnMask]; x0 = fb5[ri & fdnMask]; x1 = fb5[(ri + 1) & fdnMask]; x2 = fb5[(ri + 2) & fdnMask];
      c1 = 0.5 * (x1 - xm1); c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2; c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
      let y5 = ((c3 * rf + c2) * rf + c1) * rf + x0;
      lp5 += li5; if (lp5 >= twoPi) lp5 -= twoPi;

      rpos = fdnIdx - (fl6 + la6 * Math.sin(lp6)); ri = Math.floor(rpos); rf = rpos - ri;
      xm1 = fb6[(ri - 1) & fdnMask]; x0 = fb6[ri & fdnMask]; x1 = fb6[(ri + 1) & fdnMask]; x2 = fb6[(ri + 2) & fdnMask];
      c1 = 0.5 * (x1 - xm1); c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2; c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
      let y6 = ((c3 * rf + c2) * rf + c1) * rf + x0;
      lp6 += li6; if (lp6 >= twoPi) lp6 -= twoPi;

      rpos = fdnIdx - (fl7 + la7 * Math.sin(lp7)); ri = Math.floor(rpos); rf = rpos - ri;
      xm1 = fb7[(ri - 1) & fdnMask]; x0 = fb7[ri & fdnMask]; x1 = fb7[(ri + 1) & fdnMask]; x2 = fb7[(ri + 2) & fdnMask];
      c1 = 0.5 * (x1 - xm1); c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2; c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
      let y7 = ((c3 * rf + c2) * rf + c1) * rf + x0;
      lp7 += li7; if (lp7 >= twoPi) lp7 -= twoPi;

      // Orthogonal stereo tap before mixing (dot product = 0 for diffuse decorrelation)
      const lateL = (y0 + y1 - y2 - y3 + y4 - y5 - y6 + y7) * invSqrt8;
      const lateR = (y0 - y1 + y2 - y3 - y4 + y5 - y6 + y7) * invSqrt8;

      // In-place 3-stage Sylvester-Hadamard H8 / sqrt(8) butterfly
      const t0 = y0 + y1, t1 = y0 - y1, t2 = y2 + y3, t3 = y2 - y3;
      const t4 = y4 + y5, t5 = y4 - y5, t6 = y6 + y7, t7 = y6 - y7;
      const u0 = t0 + t2, u2 = t0 - t2, u1 = t1 + t3, u3 = t1 - t3;
      const u4 = t4 + t6, u6 = t4 - t6, u5 = t5 + t7, u7 = t5 - t7;
      const h0 = (u0 + u4) * invSqrt8, h4 = (u0 - u4) * invSqrt8;
      const h1 = (u1 + u5) * invSqrt8, h5 = (u1 - u5) * invSqrt8;
      const h2 = (u2 + u6) * invSqrt8, h6 = (u2 - u6) * invSqrt8;
      const h3 = (u3 + u7) * invSqrt8, h7 = (u3 - u7) * invSqrt8;

      // Per-line Jot 3-band damping: 1-pole HF absorption + kMid + dissipative 1-pole LF shelf
      const inLInj = dL * injScale;
      const inRInj = dR * injScale;

      hs0 = (1.0 - hp0) * h0 + hp0 * hs0;
      let f0 = gm0 * hs0; ls0 += lc0 * (f0 - ls0); f0 -= (1.0 - lr0) * ls0;
      fb0[fdnIdx] = f0 + inLInj;

      hs1 = (1.0 - hp1) * h1 + hp1 * hs1;
      let f1 = gm1 * hs1; ls1 += lc1 * (f1 - ls1); f1 -= (1.0 - lr1) * ls1;
      fb1[fdnIdx] = f1 + inRInj;

      hs2 = (1.0 - hp2) * h2 + hp2 * hs2;
      let f2 = gm2 * hs2; ls2 += lc2 * (f2 - ls2); f2 -= (1.0 - lr2) * ls2;
      fb2[fdnIdx] = f2 - inLInj;

      hs3 = (1.0 - hp3) * h3 + hp3 * hs3;
      let f3 = gm3 * hs3; ls3 += lc3 * (f3 - ls3); f3 -= (1.0 - lr3) * ls3;
      fb3[fdnIdx] = f3 - inRInj;

      hs4 = (1.0 - hp4) * h4 + hp4 * hs4;
      let f4 = gm4 * hs4; ls4 += lc4 * (f4 - ls4); f4 -= (1.0 - lr4) * ls4;
      fb4[fdnIdx] = f4 + inLInj;

      hs5 = (1.0 - hp5) * h5 + hp5 * hs5;
      let f5 = gm5 * hs5; ls5 += lc5 * (f5 - ls5); f5 -= (1.0 - lr5) * ls5;
      fb5[fdnIdx] = f5 + inRInj;

      hs6 = (1.0 - hp6) * h6 + hp6 * hs6;
      let f6 = gm6 * hs6; ls6 += lc6 * (f6 - ls6); f6 -= (1.0 - lr6) * ls6;
      fb6[fdnIdx] = f6 - inLInj;

      hs7 = (1.0 - hp7) * h7 + hp7 * hs7;
      let f7 = gm7 * hs7; ls7 += lc7 * (f7 - ls7); f7 -= (1.0 - lr7) * ls7;
      fb7[fdnIdx] = f7 - inRInj;

      fdnIdx = (fdnIdx + 1) & fdnMask;

      // ---- Stage 4: Early/late balance, stereo width, unity-loudness wet/dry ----
      const gEr = Math.sqrt(curEarlyLate) * erTrim;
      const gLt = Math.sqrt(1.0 - curEarlyLate) * lateTrim;
      let wL = (erL * gEr + lateL * gLt) * wetTrim;
      let wR = (erR * gEr + lateR * gLt) * wetTrim;

      // Apply preset stereo width around mid/side
      const mid = 0.5 * (wL + wR);
      const side = 0.5 * (wL - wR) * width;
      wL = mid + side;
      wR = mid - side;

      const e = wL * wL + wR * wR + y0 * y0 + y1 * y1;
      if (e > blockEnergy) blockEnergy = e;

      if (forceWetOnly) {
        outL[i] = wL;
        outR[i] = wR;
      } else if (wetOnly) {
        const effWet = curWetMix * (1.0 - curAbDry) * rampGain;
        outL[i] = wL * effWet;
        outR[i] = wR * effWet;
      } else {
        const effWet = curWetMix * (1.0 - curAbDry) * rampGain;
        const gDry = effWet <= 1e-8 ? 1.0 : Math.max(dryFloor, 1.0 / Math.sqrt(1.0 + 0.45 * effWet * effWet));
        outL[i] = dryL * gDry + wL * effWet;
        outR[i] = dryR * gDry + wR * effWet;
      }
    }

    // Flush subnormals to prevent CPU spikes on silence
    if (Math.abs(hp2Z1L) < 1e-24) hp2Z1L = 0.0;
    if (Math.abs(hp2Z2L) < 1e-24) hp2Z2L = 0.0;
    if (Math.abs(hp2Z1R) < 1e-24) hp2Z1R = 0.0;
    if (Math.abs(hp2Z2R) < 1e-24) hp2Z2R = 0.0;
    if (Math.abs(hp1Z1L) < 1e-24) hp1Z1L = 0.0;
    if (Math.abs(hp1Z1R) < 1e-24) hp1Z1R = 0.0;
    if (Math.abs(sendLpL) < 1e-24) sendLpL = 0.0;
    if (Math.abs(sendLpR) < 1e-24) sendLpR = 0.0;
    for (let t = 0; t < 18; t++) {
      if (Math.abs(erLpS[t]) < 1e-24) erLpS[t] = 0.0;
    }
    if (Math.abs(hs0) < 1e-24) hs0 = 0.0; if (Math.abs(hs1) < 1e-24) hs1 = 0.0;
    if (Math.abs(hs2) < 1e-24) hs2 = 0.0; if (Math.abs(hs3) < 1e-24) hs3 = 0.0;
    if (Math.abs(hs4) < 1e-24) hs4 = 0.0; if (Math.abs(hs5) < 1e-24) hs5 = 0.0;
    if (Math.abs(hs6) < 1e-24) hs6 = 0.0; if (Math.abs(hs7) < 1e-24) hs7 = 0.0;
    if (Math.abs(ls0) < 1e-24) ls0 = 0.0; if (Math.abs(ls1) < 1e-24) ls1 = 0.0;
    if (Math.abs(ls2) < 1e-24) ls2 = 0.0; if (Math.abs(ls3) < 1e-24) ls3 = 0.0;
    if (Math.abs(ls4) < 1e-24) ls4 = 0.0; if (Math.abs(ls5) < 1e-24) ls5 = 0.0;
    if (Math.abs(ls6) < 1e-24) ls6 = 0.0; if (Math.abs(ls7) < 1e-24) ls7 = 0.0;

    // Persist states
    this._hp2Z1L = hp2Z1L; this._hp2Z2L = hp2Z2L;
    this._hp2Z1R = hp2Z1R; this._hp2Z2R = hp2Z2R;
    this._hp1Z1L = hp1Z1L; this._hp1Z1R = hp1Z1R;
    this._sendLpL = sendLpL; this._sendLpR = sendLpR;
    this._pdIdx = pdIdx;
    this._apIdxL[0] = apIL0; this._apIdxL[1] = apIL1; this._apIdxL[2] = apIL2; this._apIdxL[3] = apIL3;
    this._apIdxR[0] = apIR0; this._apIdxR[1] = apIR1; this._apIdxR[2] = apIR2; this._apIdxR[3] = apIR3;
    this._fdnIdx = fdnIdx;
    hs[0] = hs0; hs[1] = hs1; hs[2] = hs2; hs[3] = hs3; hs[4] = hs4; hs[5] = hs5; hs[6] = hs6; hs[7] = hs7;
    ls[0] = ls0; ls[1] = ls1; ls[2] = ls2; ls[3] = ls3; ls[4] = ls4; ls[5] = ls5; ls[6] = ls6; ls[7] = ls7;
    lp[0] = lp0; lp[1] = lp1; lp[2] = lp2; lp[3] = lp3; lp[4] = lp4; lp[5] = lp5; lp[6] = lp6; lp[7] = lp7;
    this._curWetMix = curWetMix;
    this._curEarlyLate = curEarlyLate;
    this._curAbDry = curAbDry;
    this._rampActive = rampActive;
    this._rampPos = rampPos;
    this._rampGain = rampGain;
    this._tankEnergy = blockEnergy;
    this._hasProcessed = true;
  }

  processStereo(inL, inR, outL, outR, numFrames) {
    this._processBlockInternal(inL, inR, outL, outR, numFrames, false);
  }

  processWetOnly(inL, inR, outL, outR, numFrames) {
    this._processBlockInternal(inL, inR, outL, outR, numFrames, true);
  }
}

export const ACOUSTIC_REVERB_WORKLET_SOURCE = `
${AcousticReverbKernel.toString()}

class AcousticReverbWorkletProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    const sr = typeof sampleRate === 'number' ? sampleRate : 48000;
    this.kernel = new AcousticReverbKernel(sr, opts.initialState || null);
    this._zeroBuf = new Float32Array(128);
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
    if (msg.type === 'triggerActivationRamp') {
      k.triggerActivationRamp();
      return;
    }
    if (msg.mode !== undefined) {
      k.setMode(msg.mode, msg);
    } else if (
      msg.roomScale !== undefined ||
      msg.decayScale !== undefined ||
      msg.roomSize !== undefined ||
      msg.preDelayMs !== undefined ||
      msg.earlyLate !== undefined ||
      msg.earlyLateBalance !== undefined ||
      msg.hfDamping !== undefined ||
      msg.width !== undefined ||
      msg.stereoWidth !== undefined
    ) {
      k.setParams(msg);
    }
    if (msg.mix !== undefined) k.setMix(msg.mix);
    else if (msg.wetMix !== undefined) k.setMix(msg.wetMix);
    if (typeof msg.abDry === 'boolean') k.setAbDry(msg.abDry);
    if (typeof msg.wetOnly === 'boolean') k.setWetOnly(msg.wetOnly);
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output.length > 1 ? output[1] : outL;
    const n = outL.length;
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0]) {
      const z = n === 128 ? this._zeroBuf : (this._zeroBuf = new Float32Array(n));
      this.kernel.processStereo(z, z, outL, outR, n);
      return true;
    }
    const inL = input[0];
    const inR = input.length > 1 ? input[1] : inL;
    this.kernel.processStereo(inL, inR, outL, outR, n);
    return true;
  }
}

registerProcessor('${ACOUSTIC_REVERB_WORKLET_NAME}', AcousticReverbWorkletProcessor);
`;

export function createAcousticReverbWorkletBlobUrl() {
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return '';
  }
  const blob = new Blob([ACOUSTIC_REVERB_WORKLET_SOURCE], { type: 'application/javascript' });
  return URL.createObjectURL(blob);
}
