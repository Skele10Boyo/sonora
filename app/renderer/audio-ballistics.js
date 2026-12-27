// Sonora Cinema 3D — Physical Scale, Audio Ballistics & DSP Intelligence Driver
// Decouples raw FFT amplitude from global simulation speed via asymmetric spring envelopes.
// Enforces heavy geological and cosmic inertia while extracting Spectral Flux, Spectral Centroid,
// slow Macro-Phrase Envelopes (8–16s rolling RMS + Breakdown/Drop detector), Living Idle baseline,
// and rising-edge zero-crossing triggered stereo scope waveforms with synthetic quadrature R-channel.
// Zero per-frame heap allocations.

export const SCALE_TIERS = Object.freeze({
  TIER_1_COSMIC: Object.freeze({
    id: 'tier1-cosmic',
    label: 'Kinetic / Macro',
    energyAttack: 24.0,
    energyRelease: 5.5,
    subAttack: 32.0,
    subRelease: 6.2,
    midAttack: 22.0,
    midRelease: 6.0,
    highAttack: 40.0,
    highRelease: 8.5,
    incandescenceAttack: 26.0,
    incandescenceRelease: 4.5,
    coreFlashAttack: 65.0,
    coreFlashRelease: 8.5,
    convectionAttack: 16.0,
    convectionRelease: 4.2,
    maxSimSpeedBoost: 0.85,
    shockwaveCooldown: 0.45,
    shockwaveDuration: 1.25,
    shockwaveThreshold: 0.09,
    tremorDecay: 9.0,
    tremorGain: 0.022,
  }),
  TIER_2_ATMOSPHERIC: Object.freeze({
    id: 'tier2-atmospheric',
    label: 'Fluid / Kinetic',
    energyAttack: 32.0,
    energyRelease: 6.8,
    subAttack: 40.0,
    subRelease: 7.2,
    midAttack: 30.0,
    midRelease: 7.4,
    highAttack: 48.0,
    highRelease: 9.5,
    incandescenceAttack: 34.0,
    incandescenceRelease: 5.8,
    coreFlashAttack: 85.0,
    coreFlashRelease: 10.0,
    convectionAttack: 22.0,
    convectionRelease: 5.0,
    maxSimSpeedBoost: 1.15,
    shockwaveCooldown: 0.32,
    shockwaveDuration: 0.95,
    shockwaveThreshold: 0.09,
    tremorDecay: 10.5,
    tremorGain: 0.018,
  }),
  TIER_3_OPTICAL: Object.freeze({
    id: 'tier3-optical',
    label: 'Optical / Acoustic',
    energyAttack: 64.0,
    energyRelease: 11.0,
    subAttack: 72.0,
    subRelease: 11.5,
    midAttack: 68.0,
    midRelease: 12.0,
    highAttack: 96.0,
    highRelease: 14.5,
    incandescenceAttack: 72.0,
    incandescenceRelease: 9.0,
    coreFlashAttack: 140.0,
    coreFlashRelease: 14.0,
    convectionAttack: 42.0,
    convectionRelease: 8.5,
    maxSimSpeedBoost: 1.50,
    shockwaveCooldown: 0.20,
    shockwaveDuration: 0.65,
    shockwaveThreshold: 0.08,
    tremorDecay: 12.5,
    tremorGain: 0.014,
  }),
});

export const BALLISTICS_MODES = Object.freeze({
  fast: Object.freeze({ attackMul: 1.55, releaseMul: 1.35, simBoostScale: 1.0, phosphorDecayMul: 1.52 }),
  precision: Object.freeze({ attackMul: 1.0, releaseMul: 1.0, simBoostScale: 1.0, phosphorDecayMul: 1.0 }),
  smooth: Object.freeze({ attackMul: 0.62, releaseMul: 0.68, simBoostScale: 0.85, phosphorDecayMul: 0.70 }),
  analog: Object.freeze({ attackMul: 0.48, releaseMul: 0.52, simBoostScale: 0.78, phosphorDecayMul: 0.52 }),
});

export const DEFAULT_CUSTOM_BALLISTICS = Object.freeze({
  attackSpeed: 1.0,
  releaseDecay: 1.0,
  peakHoldHangMs: 120,
  transientSnapGain: 1.0,
});

function clampRange(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return n < min ? min : (n > max ? max : n);
}

/**
 * Normalizes and clamps custom ballistics tuning parameters to safe finite bounds.
 */
export function normalizeCustomBallistics(cfg) {
  const src = cfg && typeof cfg === 'object' ? cfg : DEFAULT_CUSTOM_BALLISTICS;
  return {
    attackSpeed: clampRange(src.attackSpeed, 0.25, 2.5, DEFAULT_CUSTOM_BALLISTICS.attackSpeed),
    releaseDecay: clampRange(src.releaseDecay, 0.25, 2.5, DEFAULT_CUSTOM_BALLISTICS.releaseDecay),
    peakHoldHangMs: clampRange(src.peakHoldHangMs, 0, 1200, DEFAULT_CUSTOM_BALLISTICS.peakHoldHangMs),
    transientSnapGain: clampRange(src.transientSnapGain, 0.2, 2.5, DEFAULT_CUSTOM_BALLISTICS.transientSnapGain),
  };
}

// Precomputed broadband antisymmetric FIR Hilbert-like quadrature impulse response
// Spans bass, midrange, and treble periods (odd offsets ±1..±35) with zero allocations.
const HILBERT_OFFSETS = [-35, -17, -7, -3, -1, 1, 3, 7, 17, 35];
const HILBERT_WEIGHTS = [
  -0.22, -0.30, -0.34, -0.40, -0.48,
  0.48, 0.40, 0.34, 0.30, 0.22,
];

const CHROMA_NOTE_NAMES = Object.freeze([
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
]);
const KEY_NAMES_MAJOR = Object.freeze(CHROMA_NOTE_NAMES.map((n) => `${n} maj`));
const KEY_NAMES_MINOR = Object.freeze(CHROMA_NOTE_NAMES.map((n) => `${n} min`));
const KK_MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function asymDamp(current, target, attack, release, dt) {
  const rate = target > current ? attack : release;
  const alpha = 1 - Math.exp(-Math.max(0.01, rate) * dt);
  return current + (target - current) * alpha;
}

/**
 * Pure zero-allocation extractor for rising-edge zero-crossing triggered stereo L/R oscilloscope frames.
 * - Finds a rock-solid rising-edge trigger point with holdoff continuity (analog CRT timebase lock).
 * - Automatically synthesizes a smooth 90-degree quadrature R-channel via FIR Hilbert kernel if mono.
 * - Generates an authentic Living Idle calibration trace + faint thermal floor when audio is silent.
 */
export function extractTriggeredScopeFrame(
  audioData,
  outL,
  outR,
  timeSec = 0,
  idleBlend = 0,
  holdoffState = null,
  outInfo = null
) {
  const N = outL.length;
  const srcL = audioData?.timeL;
  const srcR = audioData?.timeR;
  const srcLen = srcL && srcL.length >= 64 ? srcL.length : 0;

  // Measure live signal RMS & L/R stereo difference to detect silence vs mono vs true stereo
  let rmsSq = 0;
  let stereoDiffSq = 0;
  const hasSrcR = Boolean(srcR && srcR.length >= srcLen && srcLen > 0);
  if (srcLen > 0) {
    const stride = Math.max(1, (srcLen / 128) | 0);
    let samples = 0;
    for (let i = 0; i < srcLen; i += stride) {
      const l = srcL[i];
      if (!Number.isFinite(l)) continue;
      rmsSq += l * l;
      if (hasSrcR) {
        const r = srcR[i];
        if (Number.isFinite(r)) {
          const d = l - r;
          stereoDiffSq += d * d;
        }
      }
      samples += 1;
    }
    if (samples > 0) {
      rmsSq /= samples;
      stereoDiffSq /= samples;
    }
  }

  const sigRms = Math.sqrt(rmsSq);
  const effectiveIdle = sigRms < 0.004 ? 1.0 : clamp01(idleBlend);
  const activeWeight = 1.0 - effectiveIdle;

  // Software rising-edge zero-crossing trigger with hysteresis & holdoff stability
  let triggerIdx = 0;
  const maxStart = Math.max(0, srcLen - N - 8);
  if (srcLen > 0 && maxStart > 16 && activeWeight > 0.02) {
    const prevIdx = holdoffState ? holdoffState.lastTriggerIdx : 0;
    const searchStart = Math.min(maxStart - 1, Math.max(8, Math.min(prevIdx, (maxStart * 0.25) | 0)));
    const searchEnd = Math.min(maxStart, searchStart + Math.min(512, maxStart - searchStart));
    let bestIdx = searchStart;
    let bestSlope = -1;
    const threshold = sigRms * 0.05;

    for (let i = searchStart; i < searchEnd; i++) {
      const a = srcL[i - 1];
      const b = srcL[i];
      if (a <= threshold && b > threshold) {
        const slope = b - a;
        if (slope > bestSlope) {
          bestSlope = slope;
          bestIdx = i;
          // Accept first clean strong rising edge to keep phase stable
          if (slope > sigRms * 0.14) break;
        }
      }
    }
    triggerIdx = bestIdx;
    if (holdoffState) {
      holdoffState.lastTriggerIdx = triggerIdx;
      holdoffState.triggered = bestSlope > 0;
    }
  } else if (holdoffState) {
    holdoffState.triggered = false;
  }

  const isMono = !hasSrcR || stereoDiffSq < rmsSq * 0.004;
  // Auto-normalize gentle audio slightly so quiet breakdowns remain crisp while peaks fill 85% of CRT
  const normGain = sigRms > 0.004 ? Math.min(2.1, Math.max(0.85, 0.42 / Math.max(0.18, sigRms))) : 1.0;

  // Authentic Living Idle calibration wave (subtle harmonic breathing Lissajous + faint thermal floor)
  const slowPhase = timeSec * 0.55;
  const idleMorph = 0.5 + 0.5 * Math.sin(timeSec * 0.28);
  const idleAmp = 0.26 + 0.08 * Math.sin(timeSec * 0.65);

  let synRmsLSq = 0;
  let synRmsRSq = 0;
  for (let i = 0; i < N; i++) {
    const u = i / N;
    // Living Idle signal: gentle breathing 1:1 -> 2:3 harmonic calibration trace + micro thermal noise
    const th = u * Math.PI * 2.0 * 3.0 + timeSec * 1.15;
    const noiseSeed = Math.sin(i * 12.9898 + timeSec * 57.3) * 43758.5453;
    const thermal = ((noiseSeed - Math.floor(noiseSeed)) - 0.5) * 0.011;
    const idleL = idleAmp * (
      Math.sin(th) * (0.78 - 0.20 * idleMorph)
      + Math.sin(th * 2.0 + slowPhase) * (0.22 + 0.18 * idleMorph)
    ) + thermal;
    const idleR = idleAmp * (
      Math.cos(th + 0.22 * Math.sin(slowPhase)) * (0.76 - 0.18 * idleMorph)
      + Math.cos(th * 3.0 - slowPhase * 0.85) * (0.24 + 0.18 * idleMorph)
    ) - thermal * 0.85;

    let liveL = 0;
    let liveR = 0;
    if (srcLen > 0 && activeWeight > 0.001) {
      const idx = triggerIdx + ((i * Math.min(srcLen - triggerIdx, N)) / N) | 0;
      const clampedIdx = idx < srcLen ? idx : (srcLen - 1);
      const rawL = Number.isFinite(srcL[clampedIdx]) ? srcL[clampedIdx] : 0;
      liveL = Math.max(-1.05, Math.min(1.05, rawL * normGain));

      if (!isMono) {
        const rawR = Number.isFinite(srcR[clampedIdx]) ? srcR[clampedIdx] : 0;
        liveR = Math.max(-1.05, Math.min(1.05, rawR * normGain));
      } else {
        // Synthetic 90-degree broadband Hilbert quadrature R-channel for lush 2D stereo Lissajous on mono sources
        let q = 0;
        for (let k = 0; k < HILBERT_OFFSETS.length; k++) {
          const tap = clampedIdx + HILBERT_OFFSETS[k];
          const safeTap = tap < 0 ? 0 : (tap >= srcLen ? srcLen - 1 : tap);
          q += (srcL[safeTap] || 0) * HILBERT_WEIGHTS[k];
        }
        liveR = q * normGain;
        synRmsLSq += liveL * liveL;
        synRmsRSq += liveR * liveR;
      }
    }

    outL[i] = liveL * activeWeight + idleL * effectiveIdle;
    outR[i] = liveR * activeWeight + idleR * effectiveIdle;
  }

  // Zero-alloc RMS gain matching on synthesized mono quadrature channel so circular Lissajous stays balanced across bass/mid/high
  if (isMono && srcLen > 0 && activeWeight > 0.01 && synRmsRSq > 1e-6 && synRmsLSq > 1e-6) {
    const gainMatch = Math.max(0.45, Math.min(2.6, Math.sqrt(synRmsLSq / synRmsRSq)));
    for (let i = 0; i < N; i++) {
      outR[i] = Math.max(-1.05, Math.min(1.05, outR[i] * gainMatch));
    }
  }

  const triggered = holdoffState ? holdoffState.triggered : false;
  if (outInfo) {
    outInfo.triggered = triggered;
    outInfo.isMono = isMono;
    outInfo.effectiveIdle = effectiveIdle;
    outInfo.signalRms = sigRms;
    return outInfo;
  }
  return {
    triggered,
    isMono,
    effectiveIdle,
    signalRms: sigRms,
  };
}

export class AudioBallisticsDriver {
  constructor(tier = SCALE_TIERS.TIER_1_COSMIC, responseMode = 'precision') {
    this.tier = tier || SCALE_TIERS.TIER_1_COSMIC;
    this.responseMode = BALLISTICS_MODES[responseMode] ? responseMode : 'precision';
    this._subAvg = 0.15;
    this._highAvg = 0.12;
    this._shockCooldown = 0;
    this._lightningCooldown = 0;
    this._trauma = 0;
    this._prevSpec = new Float32Array(256);
    this._hasPrevSpec = false;
    this._bands64 = new Float32Array(64);
    this._peaks64 = new Float32Array(64);
    this._peakHold64 = new Float32Array(64);
    this._transients64 = new Float32Array(64);
    this._prevBands64 = new Float32Array(64);
    this._prevRawSub = 0;
    this._prevRawHigh = 0;
    this._transientLatch = null;
    this._beatKeyLatch = null;
    this._cqtLatch = null;
    this._customBallistics = { ...DEFAULT_CUSTOM_BALLISTICS };
    this._notes84 = new Float32Array(84);
    this._notePeaks84 = new Float32Array(84);
    this._notePeakHold84 = new Float32Array(84);
    this._azimuth16 = new Float32Array(16);
    this._sideRatio16 = new Float32Array(16);
    this._cqtFreqs84 = new Float64Array(84);
    for (let k = 0; k < 84; k++) {
      this._cqtFreqs84[k] = 440.0 * Math.pow(2.0, (k - 45.0) / 12.0);
    }
    this._chroma12 = new Float32Array(12);
    this._rawChroma12 = new Float32Array(12);
    this._kkTemplates = new Float64Array(24 * 12);
    for (let root = 0; root < 12; root++) {
      let meanM = 0;
      let meanN = 0;
      for (let i = 0; i < 12; i++) {
        meanM += KK_MAJOR_PROFILE[(i - root + 12) % 12];
        meanN += KK_MINOR_PROFILE[(i - root + 12) % 12];
      }
      meanM /= 12;
      meanN /= 12;
      let normM = 0;
      let normN = 0;
      for (let i = 0; i < 12; i++) {
        const vm = KK_MAJOR_PROFILE[(i - root + 12) % 12] - meanM;
        const vn = KK_MINOR_PROFILE[(i - root + 12) % 12] - meanN;
        this._kkTemplates[root * 12 + i] = vm;
        this._kkTemplates[(12 + root) * 12 + i] = vn;
        normM += vm * vm;
        normN += vn * vn;
      }
      const invM = 1 / Math.sqrt(Math.max(1e-12, normM));
      const invN = 1 / Math.sqrt(Math.max(1e-12, normN));
      for (let i = 0; i < 12; i++) {
        this._kkTemplates[root * 12 + i] *= invM;
        this._kkTemplates[(12 + root) * 12 + i] *= invN;
      }
    }
    this._fbPrevSub = 0;
    this._fbLastOnsetTime = -1;
    this._fbIntervals = new Float32Array(8);
    this._fbIntervalIdx = 0;
    this._fbIntervalCount = 0;
    this._fbBpm = 0;
    this._fbBeatPhase = 0;
    this._fbDownbeatPulse = 0;
    this._fbBeatConf = 0;
    this._fbCurrentKey24 = 0;

    // Pre-allocated state structure (zero GC per frame)
    this.state = {
      time: 0,
      simTime: 0,
      slowTime: 0,
      simRate: 1.0,
      energy: 0,
      subBass: 0,
      bass: 0,
      mid: 0,
      high: 0,
      incandescence: 0.25,
      coreFlash: 0,
      convection: 0.18,
      peakHold: 0,
      shockwavePhase: 1.0, // 0..1 active expansion, 1.0 = dormant
      shockwaveAmp: 0,
      shockwaveCount: 0,
      lightningFlash: 0,
      lightningSeed: 1.0,
      tremorX: 0,
      tremorY: 0,
      tremorZ: 0,
      trauma: 0,
      // Cinema Intelligence DSP metrics (zero per-frame heap allocations)
      spectralFlux: 0,
      spectralCentroid: 0.35,
      macroRms: 0.22,
      isBreakdown: 0,
      dropEnergy: 0,
      idleBlend: 0,
      fundamentalHz: 440,
      levelDb: -18,
      // Multi-Timescale Kinetic Punch channels + 64-band high-speed spectrum
      fastTransient: 0, // 1–8ms attack, 60–130ms crisp decay
      punchGroove: 0,   // 12–25ms attack, 160–280ms elastic decay
      macroEnvelope: 0, // 250ms+ musical phrasing
      bands64: this._bands64,
      peaks64: this._peaks64,
      transients64: this._transients64,
      // Beat/BPM/Phase & Krumhansl-Kessler Key/Chroma intelligence (zero allocations)
      bpm: 0,
      beatPhase: 0,
      downbeatPulse: 0,
      beatConfidence: 0,
      keyIndex: 0,
      keyMode: 'major',
      keyName: 'C maj',
      keyConfidence: 0,
      keyHueDeg: 0,
      chroma12: this._chroma12,
      // 84-Note Stereo Harmonic CQT, HPSS & 16-Band Azimuth/Width (zero allocations)
      notes84: this._notes84,
      notePeaks84: this._notePeaks84,
      azimuth16: this._azimuth16,
      sideRatio16: this._sideRatio16,
      harmonicEnergy: 0,
      percussiveEnergy: 0,
      spectralCentroidHz: 440,
    };
  }

  setTier(tier) {
    this.tier = tier || SCALE_TIERS.TIER_1_COSMIC;
  }

  attachTransientLatch(latch) {
    this._transientLatch = latch && typeof latch.consumeFrame === 'function' ? latch : null;
    return this._transientLatch;
  }

  attachBeatKeyLatch(latch) {
    this._beatKeyLatch = latch && typeof latch.consumeFrame === 'function' ? latch : null;
    return this._beatKeyLatch;
  }

  attachHarmonicCqtLatch(latch) {
    this._cqtLatch = latch && typeof latch.consumeFrame === 'function' ? latch : null;
    return this._cqtLatch;
  }

  setCustomBallistics(partial) {
    if (partial && typeof partial === 'object') {
      const cur = this._customBallistics;
      const merged = {
        attackSpeed: Object.prototype.hasOwnProperty.call(partial, 'attackSpeed') && partial.attackSpeed !== undefined
          ? partial.attackSpeed
          : cur.attackSpeed,
        releaseDecay: Object.prototype.hasOwnProperty.call(partial, 'releaseDecay') && partial.releaseDecay !== undefined
          ? partial.releaseDecay
          : cur.releaseDecay,
        peakHoldHangMs: Object.prototype.hasOwnProperty.call(partial, 'peakHoldHangMs') && partial.peakHoldHangMs !== undefined
          ? partial.peakHoldHangMs
          : cur.peakHoldHangMs,
        transientSnapGain: Object.prototype.hasOwnProperty.call(partial, 'transientSnapGain') && partial.transientSnapGain !== undefined
          ? partial.transientSnapGain
          : cur.transientSnapGain,
      };
      this._customBallistics = normalizeCustomBallistics(merged);
    }
    return { ...this._customBallistics };
  }

  getCustomBallistics() {
    return { ...this._customBallistics };
  }

  setResponseMode(mode) {
    this.responseMode = BALLISTICS_MODES[mode] ? mode : 'precision';
    return this.responseMode;
  }

  getPhosphorDecayMultiplier() {
    const resp = BALLISTICS_MODES[this.responseMode] || BALLISTICS_MODES.precision;
    return resp.phosphorDecayMul ?? 1.0;
  }

  reset(initialTime = 0) {
    const s = this.state;
    const t = Number.isFinite(initialTime) ? Math.max(0, initialTime) : 0;
    s.time = t;
    s.simTime = t;
    s.slowTime = t * 0.35;
    s.simRate = 1.0;
    s.energy = 0.22;
    s.subBass = 0.24;
    s.bass = 0.24;
    s.mid = 0.18;
    s.high = 0.15;
    s.incandescence = 0.32;
    s.coreFlash = 0.08;
    s.convection = 0.24;
    s.peakHold = 0.22;
    s.shockwavePhase = 0.35;
    s.shockwaveAmp = 0.42;
    s.shockwaveCount = 0;
    s.lightningFlash = 0;
    s.lightningSeed = 1.0;
    s.tremorX = 0;
    s.tremorY = 0;
    s.tremorZ = 0;
    s.trauma = 0;
    s.spectralFlux = 0.08;
    s.spectralCentroid = 0.36;
    s.macroRms = 0.24;
    s.isBreakdown = 0;
    s.dropEnergy = 0;
    s.idleBlend = 0;
    s.fundamentalHz = 440;
    s.levelDb = -14;
    s.fastTransient = 0;
    s.punchGroove = 0.24;
    s.macroEnvelope = 0.22;
    s.bpm = 0;
    s.beatPhase = 0;
    s.downbeatPulse = 0;
    s.beatConfidence = 0;
    s.keyIndex = 0;
    s.keyMode = 'major';
    s.keyName = 'C maj';
    s.keyConfidence = 0;
    s.keyHueDeg = 0;
    s.harmonicEnergy = 0;
    s.percussiveEnergy = 0;
    s.spectralCentroidHz = 440;
    this._subAvg = 0.2;
    this._highAvg = 0.14;
    this._shockCooldown = 0;
    this._lightningCooldown = 0;
    this._trauma = 0;
    this._prevRawSub = 0;
    this._prevRawHigh = 0;
    this._prevSpec.fill(0);
    this._bands64.fill(0);
    this._peaks64.fill(0);
    this._peakHold64.fill(0);
    this._transients64.fill(0);
    this._prevBands64.fill(0);
    this._notes84.fill(0);
    this._notePeaks84.fill(0);
    this._notePeakHold84.fill(0);
    this._azimuth16.fill(0);
    this._sideRatio16.fill(0);
    this._chroma12.fill(0);
    this._rawChroma12.fill(0);
    this._fbPrevSub = 0;
    this._fbLastOnsetTime = -1;
    this._fbIntervals.fill(0);
    this._fbIntervalIdx = 0;
    this._fbIntervalCount = 0;
    this._fbBpm = 0;
    this._fbBeatPhase = 0;
    this._fbDownbeatPulse = 0;
    this._fbBeatConf = 0;
    this._fbCurrentKey24 = 0;
    this._hasPrevSpec = false;
    this._transientLatch?.reset?.();
    this._beatKeyLatch?.reset?.();
    this._cqtLatch?.reset?.();
  }

  update(audioData, rawDt = 0.01667) {
    const dt = Number.isFinite(rawDt) ? Math.min(0.05, Math.max(0.0005, rawDt)) : 0.01667;
    const cfg = this.tier;
    const s = this.state;

    const rawBass = clamp01(audioData?.bass ?? 0);
    const rawMid = clamp01(audioData?.mid ?? 0);
    const rawHigh = clamp01(audioData?.high ?? 0);
    const rawRms = clamp01((audioData?.rmsLin ?? 0) * 4.0);
    const rawEnergy = clamp01(Math.max(rawRms, rawBass * 0.55 + rawMid * 0.30 + rawHigh * 0.15));

    // Extract ultra-low sub-bass + Spectral Flux (half-wave rectified bin delta) + Spectral Centroid (0..1)
    let rawSub = rawBass;
    let rawFlux = 0;
    let rawCentroid = clamp01((rawMid * 0.45 + rawHigh * 0.92) / Math.max(0.06, rawBass + rawMid + rawHigh));

    const spec = audioData?.specSmooth;
    const freqMain = audioData?.freqMain;
    const specLen = spec && spec.length >= 16 ? spec.length : (freqMain && freqMain.length >= 16 ? freqMain.length : 0);

    if (specLen >= 16) {
      let subAcc = 0;
      const subBins = Math.min(6, specLen);
      for (let i = 0; i < subBins; i++) {
        subAcc += clamp01(spec ? spec[i] : freqMain[i] / 255);
      }
      rawSub = clamp01((subAcc / subBins) * 0.72 + rawBass * 0.45);

      const stride = Math.max(1, (specLen / 256) | 0);
      let fluxSum = 0;
      let weightedSum = 0;
      let magSum = 0;
      let count = 0;
      for (let b = 0; b < 256; b++) {
        const idx = b * stride;
        if (idx >= specLen) break;
        const mag = clamp01(spec ? spec[idx] : freqMain[idx] / 255);
        if (this._hasPrevSpec) {
          const diff = mag - this._prevSpec[b];
          if (diff > 0) fluxSum += diff;
        }
        this._prevSpec[b] = mag;
        weightedSum += (b / 255) * mag;
        magSum += mag;
        count += 1;
      }
      this._hasPrevSpec = true;
      if (count > 0) {
        rawFlux = clamp01((fluxSum / count) * 9.5);
      }
      if (magSum > 0.01) {
        rawCentroid = clamp01(weightedSum / magSum);
      }
    } else {
      // Fallback spectral flux from macro energy delta when full FFT buffer unavailable
      rawFlux = clamp01(Math.max(0, rawEnergy - s.energy) * 3.8);
    }

    // Asymmetric spring-like exponential envelopes scaled by studio Ballistics Response mode + custom overrides
    const resp = BALLISTICS_MODES[this.responseMode] || BALLISTICS_MODES.precision;
    const cb = this._customBallistics;
    const atkMul = resp.attackMul * cb.attackSpeed;
    const relMul = resp.releaseMul * cb.releaseDecay;
    const holdSec = cb.peakHoldHangMs * 0.001;
    const trGain = cb.transientSnapGain;

    s.energy = asymDamp(s.energy, rawEnergy, cfg.energyAttack * atkMul, cfg.energyRelease * relMul, dt);
    s.subBass = asymDamp(s.subBass, rawSub, cfg.subAttack * atkMul, cfg.subRelease * relMul, dt);
    s.bass = asymDamp(s.bass, rawBass, cfg.subAttack * atkMul, cfg.subRelease * relMul, dt);
    s.mid = asymDamp(s.mid, rawMid, cfg.midAttack * atkMul, cfg.midRelease * relMul, dt);
    s.high = asymDamp(s.high, rawHigh, cfg.highAttack * atkMul, cfg.highRelease * relMul, dt);

    // Cinema Intelligence: Spectral Flux, Spectral Centroid, Macro-Phrase (10.5s RMS), Breakdown & Drop detector
    s.spectralFlux = asymDamp(s.spectralFlux, rawFlux, 22.0 * atkMul, 5.5 * relMul, dt);
    s.spectralCentroid = asymDamp(s.spectralCentroid, rawCentroid, 6.5, 4.0, dt);

    // 10.5-second rolling macro phrase energy (tracks verse vs breakdown vs chorus/drop)
    const macroAlpha = 1 - Math.exp(-dt / 10.5);
    s.macroRms = clamp01(s.macroRms + (rawEnergy - s.macroRms) * macroAlpha);

    // Living Idle Baseline: smooth 0..1 blend when input is silent/paused
    const isSilentFrame = rawEnergy < 0.022 && rawBass < 0.022 && rawMid < 0.022 && rawHigh < 0.022;
    s.idleBlend = asymDamp(s.idleBlend, isSilentFrame ? 1.0 : 0.0, 2.2, 10.5, dt);

    // Breakdown detector: active music whose instantaneous energy drops well below its 10s macro phrase average
    const breakdownTarget = (!isSilentFrame && s.macroRms > 0.14)
      ? clamp01((s.macroRms - s.energy) / Math.max(0.12, s.macroRms * 0.75))
      : 0;
    s.isBreakdown = asymDamp(s.isBreakdown, breakdownTarget, 1.8, 4.5, dt);

    // Drop detector: sudden surge above 10s macro phrase average reinforced by strong Spectral Flux
    const phraseSurge = Math.max(0, rawEnergy - s.macroRms - 0.14);
    const dropTarget = clamp01(phraseSurge * 2.6 + Math.max(0, rawFlux - 0.20) * 1.45);
    s.dropEnergy = asymDamp(s.dropEnergy, dropTarget, 16.0 * atkMul, 1.4 * relMul, dt);

    // Telemetry scalars for oscilloscope vector readouts
    const hz = Number(audioData?.pitchHz ?? audioData?.pitch?.freq);
    s.fundamentalHz = Number.isFinite(hz) && hz > 20 && hz < 20000
      ? hz
      : (isSilentFrame ? 440.0 : (60.0 + s.spectralCentroid * 2400.0));
    const dbVal = Number(audioData?.dbL);
    s.levelDb = Number.isFinite(dbVal)
      ? dbVal
      : (rawEnergy > 0.0005 ? Math.max(-60, 20 * Math.log10(rawEnergy)) : -60);

    // Peak hold with slow geological decay
    if (s.energy > s.peakHold) {
      s.peakHold = s.energy;
    } else {
      s.peakHold = Math.max(s.energy, s.peakHold - dt * (0.18 * relMul));
    }

    // Rolling onset baselines
    const avgAlpha = 1 - Math.exp(-1.15 * dt);
    const subDelta = rawSub - this._subAvg;
    const highDelta = rawHigh - this._highAvg;
    this._subAvg += (rawSub - this._subAvg) * avgAlpha;
    this._highAvg += (rawHigh - this._highAvg) * avgAlpha;

    // Internal thermal / radiative energy (decoupled from particle speed!)
    const targetIncand = clamp01(0.18 + s.subBass * 0.52 + s.energy * 0.34 + Math.max(0, subDelta) * 0.75);
    s.incandescence = asymDamp(s.incandescence, targetIncand, cfg.incandescenceAttack * atkMul, cfg.incandescenceRelease * relMul, dt);

    const flashImpulse = clamp01(Math.max(0, subDelta - 0.06) * 2.8 + Math.max(0, rawSub - 0.62) * 0.85);
    s.coreFlash = asymDamp(s.coreFlash, flashImpulse, cfg.coreFlashAttack * atkMul, cfg.coreFlashRelease * relMul, dt);

    const targetConv = clamp01(0.15 + s.bass * 0.45 + s.mid * 0.35 + s.peakHold * 0.2);
    s.convection = asymDamp(s.convection, targetConv, cfg.convectionAttack * atkMul, cfg.convectionRelease * relMul, dt);

    // Slow, majestic expanding shockwave front with refractory cooldown
    this._shockCooldown = Math.max(0, this._shockCooldown - dt);
    if (this._shockCooldown <= 0 && subDelta > cfg.shockwaveThreshold && rawSub > 0.34) {
      s.shockwavePhase = 0.0;
      s.shockwaveAmp = clamp01(0.55 + rawSub * 0.45 + subDelta * 0.9);
      s.shockwaveCount += 1;
      this._shockCooldown = cfg.shockwaveCooldown;
      this._trauma = Math.min(1.0, this._trauma + 0.36 + rawSub * 0.35);
    }

    if (s.shockwavePhase < 1.0) {
      s.shockwavePhase = Math.min(1.0, s.shockwavePhase + dt / cfg.shockwaveDuration);
      // Smooth envelope: rises rapidly at birth, decays gracefully as shell expands
      const env = Math.sin(Math.min(1, s.shockwavePhase * 4.5) * Math.PI * 0.5)
        * Math.pow(1.0 - s.shockwavePhase, 1.35);
      s.shockwaveAmp = Math.max(0, s.shockwaveAmp * (1 - dt * 0.14) * (0.25 + 0.75 * env) + env * 0.12);
      if (s.shockwavePhase >= 0.999) s.shockwaveAmp = 0;
    } else {
      s.shockwaveAmp = Math.max(0, s.shockwaveAmp - dt * 0.8);
    }

    // Rare branching volcanic lightning trigger (long cooldown, sharp decay)
    this._lightningCooldown = Math.max(0, this._lightningCooldown - dt);
    if (
      this._lightningCooldown <= 0
      && ((highDelta > 0.15 && rawHigh > 0.38) || (subDelta > 0.22 && rawEnergy > 0.52))
    ) {
      s.lightningFlash = 1.0;
      s.lightningSeed = ((s.lightningSeed * 1.6180339 + 0.317) % 97.0) + 1.0;
      this._lightningCooldown = 2.8 + ((s.lightningSeed * 13.7) % 2.4);
    } else {
      s.lightningFlash *= Math.exp(-5.8 * dt);
      if (s.lightningFlash < 0.004) s.lightningFlash = 0;
    }

    // Low-frequency seismic camera micro-tremor (trauma^2)
    this._trauma = Math.min(1.0, Math.max(0, this._trauma - cfg.tremorDecay * dt) + Math.max(0, subDelta - 0.12) * 0.65);
    s.trauma = this._trauma;
    const shake = this._trauma * this._trauma * cfg.tremorGain;
    s.time += dt;
    s.tremorX = Math.sin(s.time * 17.3) * Math.cos(s.time * 7.1) * shake;
    s.tremorY = Math.cos(s.time * 14.9) * Math.sin(s.time * 9.7) * shake;
    s.tremorZ = Math.sin(s.time * 11.1 + 1.4) * shake * 0.5;

    // Sub-frame AudioWorklet transient merge (2.67ms @ 48kHz high-water latch).
    // Bypassed strictly when audioData.deterministic === true to preserve reproducible renders.
    let subFrame = null;
    if (audioData?.deterministic !== true) {
      if (audioData?.subFrameTransients && audioData.subFrameTransients.active !== false) {
        subFrame = audioData.subFrameTransients;
      } else if (this._transientLatch) {
        const latched = this._transientLatch.consumeFrame();
        if (latched && latched.active && latched.quantumCount > 0) {
          subFrame = latched;
        }
      }
    }

    // Multi-Timescale Kinetic Punch DSP Channels (zero heap allocations)
    let rawFastOnset = clamp01(
      (Math.max(0, rawHigh - this._prevRawHigh) * 3.6
      + Math.max(0, rawSub - this._prevRawSub) * 2.8
      + rawFlux * 1.45) * trGain
    );
    if (subFrame) {
      const sfPeak = clamp01(subFrame.broadbandPeak);
      const sfFlux = clamp01(subFrame.broadbandFlux);
      const sfOnset = clamp01((sfFlux * 3.6 + Math.max(0, sfPeak - rawEnergy) * 0.95) * trGain);
      if (sfOnset > rawFastOnset) rawFastOnset = sfOnset;
    }
    const rawPunchTarget = clamp01(rawSub * 0.68 + rawBass * 0.34 + Math.max(0, subDelta) * 0.85);
    const rawMacroTarget = clamp01(rawEnergy * 0.72 + s.macroRms * 0.28);
    this._prevRawSub = rawSub;
    this._prevRawHigh = rawHigh;

    // 1–8ms crisp attack (320 s^-1 -> ~3ms tau), 60–130ms decay (12.5 s^-1 -> ~80ms tau)
    s.fastTransient = asymDamp(s.fastTransient, rawFastOnset, 320.0 * atkMul, 12.5 * relMul, dt);
    // 12–25ms attack (64 s^-1 -> ~15ms tau), 160–280ms elastic decay (5.2 s^-1 -> ~192ms tau)
    s.punchGroove = asymDamp(s.punchGroove, rawPunchTarget, 64.0 * atkMul, 5.2 * relMul, dt);
    // 250ms+ phrasing envelope (modulates palette/topology/drift, NEVER throttles foreground speed)
    s.macroEnvelope = asymDamp(s.macroEnvelope, rawMacroTarget, 3.2, 1.4, dt);

    // Zero-allocation 64-band high-speed smoothed log spectrum + ballistic peak-hold + transient pulses
    const bAtk = 1 - Math.exp(-Math.min(180.0, 95.0 * atkMul) * dt);
    const bRel = 1 - Math.exp(-Math.min(32.0, 11.5 * relMul) * dt);
    const trRel = Math.exp(-Math.min(28.0, 13.5 * relMul) * dt);
    const b64 = this._bands64;
    const p64 = this._peaks64;
    const h64 = this._peakHold64;
    const t64 = this._transients64;
    const prev64 = this._prevBands64;

    const sfBandPeaks = subFrame && subFrame.bandPeaks && subFrame.bandPeaks.length >= 4 ? subFrame.bandPeaks : null;
    const sfBandFlux = subFrame && subFrame.bandFlux && subFrame.bandFlux.length >= 4 ? subFrame.bandFlux : null;

    for (let i = 0; i < 64; i++) {
      let rawBin = 0;
      if (specLen >= 16) {
        const u = i / 63;
        const binF = Math.pow(u, 1.55) * (specLen * 0.72);
        const i0 = Math.min(specLen - 1, binF | 0);
        const i1 = Math.min(specLen - 1, i0 + 1);
        const frac = binF - i0;
        const v0 = spec ? (spec[i0] || 0) : ((freqMain[i0] || 0) / 255);
        const v1 = spec ? (spec[i1] || 0) : ((freqMain[i1] || 0) / 255);
        rawBin = clamp01(v0 + (v1 - v0) * frac);
      } else {
        const u = i / 63;
        rawBin = clamp01(u < 0.3 ? rawSub : u < 0.7 ? rawMid : rawHigh);
      }

      const prev = b64[i];
      const next = prev + (rawBin - prev) * (rawBin > prev ? bAtk : bRel);
      b64[i] = next;

      // Per-band transient spike on positive jump + 4-zone sub-frame worklet envelope
      // ([0..15]=sub, [16..31]=lowMid, [32..47]=highMid, [48..63]=air)
      const jump = rawBin - prev64[i];
      prev64[i] = rawBin;
      let trPulse = jump > 0.025 ? clamp01(jump * 3.8 * trGain) : 0;
      if (sfBandPeaks || sfBandFlux) {
        const zone = i >> 4;
        const zPeak = sfBandPeaks ? clamp01(sfBandPeaks[zone]) : 0;
        const zFlux = sfBandFlux ? clamp01(sfBandFlux[zone]) : 0;
        const sfBandPulse = clamp01((zFlux * 3.4 + Math.max(0, zPeak - rawBin) * 0.85) * trGain);
        if (sfBandPulse > trPulse) trPulse = sfBandPulse;
      }
      t64[i] = clamp01(Math.max(trPulse, t64[i] * trRel));
      if (t64[i] < 0.004) t64[i] = 0;

      // Ballistic peak hold with crisp gravity drop after custom peakHoldHangMs (default 120ms)
      if (next >= p64[i]) {
        p64[i] = next;
        h64[i] = holdSec;
      } else if (h64[i] > 0) {
        if (h64[i] > holdSec) h64[i] = holdSec;
        h64[i] = Math.max(0, h64[i] - dt);
      } else {
        p64[i] = Math.max(next, p64[i] - dt * (0.95 * relMul));
      }
    }

    // Kinetic simulation clock driven by punchGroove + fastTransient (never choked by geological inertia)
    const rawBoost = (s.punchGroove * 0.65 + s.fastTransient * 0.45 + s.convection * 0.25) * cfg.maxSimSpeedBoost * resp.simBoostScale;
    const clampedBoost = Math.min(cfg.maxSimSpeedBoost, Math.max(0, rawBoost));
    s.simRate = 1.0 + clampedBoost;
    s.simTime += dt * s.simRate;
    s.slowTime += dt * (0.35 + s.macroEnvelope * 0.5);

    // Beat/BPM/Phase & Krumhansl-Kessler Key/Chroma (zero allocations; deterministic ignores live latch)
    let bkLatched = null;
    if (audioData?.deterministic !== true && this._beatKeyLatch) {
      const candidate = this._beatKeyLatch.consumeFrame();
      if (candidate && candidate.active) bkLatched = candidate;
    }

    const ch = this._chroma12;
    if (bkLatched) {
      s.bpm = Number.isFinite(bkLatched.bpm) ? bkLatched.bpm : 0;
      s.beatPhase = clamp01(bkLatched.beatPhase);
      s.downbeatPulse = clamp01(bkLatched.downbeatPulse);
      s.beatConfidence = clamp01(bkLatched.beatConfidence);
      const ki = Number.isFinite(bkLatched.keyIndex) ? (((bkLatched.keyIndex | 0) % 12) + 12) % 12 : 0;
      const isMin = bkLatched.keyMode === 'minor';
      s.keyIndex = ki;
      s.keyMode = isMin ? 'minor' : 'major';
      s.keyName = isMin ? KEY_NAMES_MINOR[ki] : KEY_NAMES_MAJOR[ki];
      s.keyConfidence = clamp01(bkLatched.keyConfidence);
      s.keyHueDeg = Number.isFinite(bkLatched.keyHueDeg) ? (((bkLatched.keyHueDeg % 360) + 360) % 360) : ((ki * 30) % 360);
      const srcCh = bkLatched.chroma12;
      if (srcCh && srcCh.length >= 12) {
        for (let i = 0; i < 12; i++) ch[i] = clamp01(srcCh[i]);
      }
    } else {
      // Zero-GC deterministic FFT-bin chroma + bass-onset fallback
      const rawCh = this._rawChroma12;
      for (let i = 0; i < 12; i++) rawCh[i] = 0;

      if (specLen >= 16) {
        const sr = Number.isFinite(Number(audioData?.sampleRate)) && Number(audioData.sampleRate) >= 8000
          ? Number(audioData.sampleRate)
          : 48000;
        const binHz = (sr * 0.5) / specLen;
        const maxBin = Math.min(specLen - 1, Math.ceil(1200 / Math.max(1e-3, binHz)));
        for (let b = 1; b <= maxBin; b++) {
          const hzVal = b * binHz;
          if (hzVal < 65.0) continue;
          const mag = clamp01(spec ? spec[b] : freqMain[b] / 255);
          if (mag < 0.01) continue;
          const midi = Math.round(69 + 12 * Math.log2(hzVal / 440));
          const pc = ((midi % 12) + 12) % 12;
          rawCh[pc] += mag;
        }
      }

      let rawMax = 0;
      for (let i = 0; i < 12; i++) {
        if (rawCh[i] > rawMax) rawMax = rawCh[i];
      }
      if (rawMax > 0.02) {
        const invMax = 1 / rawMax;
        const cAlpha = 1 - Math.exp(-6.0 * dt);
        let cMean = 0;
        for (let i = 0; i < 12; i++) {
          ch[i] += (rawCh[i] * invMax - ch[i]) * cAlpha;
          cMean += ch[i];
        }
        cMean /= 12;
        let cVar = 0;
        for (let i = 0; i < 12; i++) {
          const d = ch[i] - cMean;
          cVar += d * d;
        }
        const cNorm = Math.sqrt(cVar);
        if (cNorm > 1e-6) {
          const invNorm = 1 / cNorm;
          const tmpl = this._kkTemplates;
          let bestKey = 0;
          let bestCorr = -2;
          let secondCorr = -2;
          let curCorr = -2;
          for (let k = 0; k < 24; k++) {
            const off = k * 12;
            let dot = 0;
            for (let i = 0; i < 12; i++) {
              dot += (ch[i] - cMean) * invNorm * tmpl[off + i];
            }
            if (k === this._fbCurrentKey24) curCorr = dot;
            if (dot > bestCorr) {
              secondCorr = bestCorr;
              bestCorr = dot;
              bestKey = k;
            } else if (dot > secondCorr) {
              secondCorr = dot;
            }
          }
          if (bestKey !== this._fbCurrentKey24 && (s.keyConfidence < 0.15 || bestCorr > curCorr + 0.05)) {
            this._fbCurrentKey24 = bestKey;
            s.keyIndex = bestKey % 12;
            const isMin = bestKey >= 12;
            s.keyMode = isMin ? 'minor' : 'major';
            s.keyName = isMin ? KEY_NAMES_MINOR[s.keyIndex] : KEY_NAMES_MAJOR[s.keyIndex];
            s.keyHueDeg = (s.keyIndex * 30) % 360;
          }
          const confTarget = clamp01(Math.max(0, bestCorr) * 0.72 + Math.max(0, bestCorr - Math.max(-1, secondCorr)) * 1.4);
          s.keyConfidence += (confTarget - s.keyConfidence) * (1 - Math.exp(-4.0 * dt));
        }
      } else {
        const chDecay = Math.exp(-3.5 * dt);
        for (let i = 0; i < 12; i++) ch[i] *= chDecay;
        s.keyConfidence *= Math.exp(-2.0 * dt);
        if (s.keyConfidence < 0.005) s.keyConfidence = 0;
      }

      // Bass-onset fallback for beat/BPM/phase
      const subJump = rawSub - this._fbPrevSub;
      this._fbPrevSub = rawSub;
      const pulseDecay = Math.exp(-dt / 0.090);
      this._fbDownbeatPulse *= pulseDecay;
      if (this._fbDownbeatPulse < 0.002) this._fbDownbeatPulse = 0;

      if (subJump > 0.08 && rawSub > 0.25 && (this._fbLastOnsetTime < 0 || s.time - this._fbLastOnsetTime > 0.26)) {
        if (this._fbLastOnsetTime >= 0) {
          const interval = s.time - this._fbLastOnsetTime;
          if (interval >= 0.26 && interval <= 1.25) {
            this._fbIntervals[this._fbIntervalIdx] = interval;
            this._fbIntervalIdx = (this._fbIntervalIdx + 1) & 7;
            if (this._fbIntervalCount < 8) this._fbIntervalCount++;
            if (this._fbIntervalCount >= 2) {
              let sumInt = 0;
              for (let i = 0; i < this._fbIntervalCount; i++) sumInt += this._fbIntervals[i];
              const avgInt = sumInt / this._fbIntervalCount;
              let estBpm = 60 / avgInt;
              while (estBpm < 60) estBpm *= 2;
              while (estBpm > 185) estBpm /= 2;
              this._fbBpm = this._fbBpm > 0 ? (this._fbBpm * 0.72 + estBpm * 0.28) : estBpm;
              // Variance-based confidence
              let varSum = 0;
              for (let i = 0; i < this._fbIntervalCount; i++) {
                const d = this._fbIntervals[i] - avgInt;
                varSum += d * d;
              }
              const std = Math.sqrt(varSum / this._fbIntervalCount);
              this._fbBeatConf = clamp01(1 - (std / Math.max(0.08, avgInt)) * 2.5);
            }
          }
        }
        this._fbLastOnsetTime = s.time;
        this._fbDownbeatPulse = 1.0;
        this._fbBeatPhase = 0;
      } else if (this._fbBpm >= 60 && !isSilentFrame) {
        this._fbBeatPhase += (this._fbBpm / 60) * dt;
        if (this._fbBeatPhase >= 1.0) {
          this._fbBeatPhase -= Math.floor(this._fbBeatPhase);
          this._fbDownbeatPulse = 1.0;
        }
      } else if (isSilentFrame) {
        this._fbBeatConf *= Math.exp(-1.5 * dt);
        if (this._fbBeatConf < 0.005) this._fbBeatConf = 0;
      }

      const providedBpm = Number(audioData?.bpm);
      s.bpm = (this._fbBpm >= 60)
        ? this._fbBpm
        : (Number.isFinite(providedBpm) && providedBpm >= 0 ? Math.min(260, providedBpm) : 0);
      s.beatPhase = clamp01(this._fbBeatPhase);
      s.downbeatPulse = clamp01(this._fbDownbeatPulse);
      s.beatConfidence = clamp01(this._fbBeatConf);
    }

    // 84-Note Stereo Harmonic CQT, HPSS & 16-Band Azimuth/Width (zero allocations; deterministic ignores live latch)
    const cqtObj = audioData?.cqt && typeof audioData.cqt === 'object' ? audioData.cqt : null;
    let cqtLatched = null;
    if (!cqtObj && audioData?.deterministic !== true && this._cqtLatch) {
      const candidate = this._cqtLatch.consumeFrame();
      if (candidate && candidate.active) cqtLatched = candidate;
    }

    const srcNotes = (cqtObj?.notes84 && cqtObj.notes84.length >= 84)
      ? cqtObj.notes84
      : ((audioData?.notes84 && audioData.notes84.length >= 84)
        ? audioData.notes84
        : ((cqtLatched?.notes84 && cqtLatched.notes84.length >= 84) ? cqtLatched.notes84 : null));
    const srcAz = (cqtObj?.azimuth16 && cqtObj.azimuth16.length >= 16)
      ? cqtObj.azimuth16
      : ((audioData?.azimuth16 && audioData.azimuth16.length >= 16)
        ? audioData.azimuth16
        : ((cqtLatched?.azimuth16 && cqtLatched.azimuth16.length >= 16) ? cqtLatched.azimuth16 : null));
    const srcSr = (cqtObj?.sideRatio16 && cqtObj.sideRatio16.length >= 16)
      ? cqtObj.sideRatio16
      : ((audioData?.sideRatio16 && audioData.sideRatio16.length >= 16)
        ? audioData.sideRatio16
        : ((cqtLatched?.sideRatio16 && cqtLatched.sideRatio16.length >= 16) ? cqtLatched.sideRatio16 : null));

    const n84 = this._notes84;
    const np84 = this._notePeaks84;
    const nh84 = this._notePeakHold84;
    const cqtFreqs = this._cqtFreqs84;
    const cqtSr = Number.isFinite(Number(audioData?.sampleRate)) && Number(audioData.sampleRate) >= 8000
      ? Number(audioData.sampleRate)
      : 48000;
    const cqtBinHz = specLen >= 16 ? ((cqtSr * 0.5) / specLen) : 0;

    let centNum = 0;
    let centDen = 0;
    for (let k = 0; k < 84; k++) {
      let rawNote = 0;
      if (srcNotes) {
        rawNote = clamp01(Number(srcNotes[k]));
      } else if (specLen >= 16 && cqtBinHz > 0) {
        const binF = cqtFreqs[k] / cqtBinHz;
        if (binF >= 0 && binF <= specLen - 1) {
          const i0 = binF | 0;
          const i1 = i0 + 1 < specLen ? i0 + 1 : i0;
          const frac = binF - i0;
          const v0 = spec ? (spec[i0] || 0) : ((freqMain[i0] || 0) / 255);
          const v1 = spec ? (spec[i1] || 0) : ((freqMain[i1] || 0) / 255);
          rawNote = clamp01(v0 + (v1 - v0) * frac);
        }
      } else {
        const idxF = (k / 83) * 63;
        const i0 = idxF | 0;
        const i1 = i0 < 63 ? i0 + 1 : 63;
        const frac = idxF - i0;
        rawNote = clamp01(b64[i0] + (b64[i1] - b64[i0]) * frac);
      }

      const prev = n84[k];
      const next = prev + (rawNote - prev) * (rawNote > prev ? bAtk : bRel);
      const val = Number.isFinite(next) ? clamp01(next) : 0;
      n84[k] = val;

      // Ballistic peak hold with custom peakHoldHangMs (default 120ms)
      if (val >= np84[k]) {
        np84[k] = val;
        nh84[k] = holdSec;
      } else if (nh84[k] > 0) {
        if (nh84[k] > holdSec) nh84[k] = holdSec;
        nh84[k] = Math.max(0, nh84[k] - dt);
      } else {
        np84[k] = Math.max(val, np84[k] - dt * (0.95 * relMul));
      }

      const w = val * val;
      centNum += w * cqtFreqs[k];
      centDen += w;
    }

    const az16 = this._azimuth16;
    const sr16 = this._sideRatio16;
    const rawLr = audioData?.lrBalance != null ? Number(audioData.lrBalance) : NaN;
    const fallbackAz = (!isSilentFrame && Number.isFinite(rawLr))
      ? (rawLr < -1 ? -1 : (rawLr > 1 ? 1 : rawLr))
      : 0;
    const rawWidth = audioData?.stereoWidth != null ? Number(audioData.stereoWidth) : NaN;
    const rawSide = audioData?.sideRatio != null ? Number(audioData.sideRatio) : NaN;
    const fallbackSr = isSilentFrame
      ? 0
      : (Number.isFinite(rawWidth)
        ? clamp01(rawWidth)
        : (Number.isFinite(rawSide) ? clamp01(rawSide) : Math.abs(fallbackAz) * 0.5));
    const azAlpha = 1 - Math.exp(-Math.min(180.0, 120.0 * atkMul) * dt);

    for (let b = 0; b < 16; b++) {
      let targetAz = fallbackAz;
      if (srcAz) {
        const aRaw = Number(srcAz[b]);
        targetAz = Number.isFinite(aRaw) ? (aRaw < -1 ? -1 : (aRaw > 1 ? 1 : aRaw)) : 0;
      }
      const nextAz = az16[b] + (targetAz - az16[b]) * azAlpha;
      az16[b] = Number.isFinite(nextAz) ? (nextAz < -1 ? -1 : (nextAz > 1 ? 1 : nextAz)) : 0;

      const targetSr = srcSr ? clamp01(Number(srcSr[b])) : fallbackSr;
      const nextSr = sr16[b] + (targetSr - sr16[b]) * azAlpha;
      sr16[b] = Number.isFinite(nextSr) ? clamp01(nextSr) : 0;
    }

    const rawHarmVal = cqtObj?.harmonicEnergy ?? audioData?.harmonicEnergy ?? cqtLatched?.harmonicEnergy;
    const rawPercVal = cqtObj?.percussiveEnergy ?? audioData?.percussiveEnergy ?? cqtLatched?.percussiveEnergy;
    const targetHarm = (rawHarmVal != null && Number.isFinite(Number(rawHarmVal)))
      ? clamp01(Number(rawHarmVal))
      : (isSilentFrame ? 0 : clamp01(Math.max(0, rawEnergy - (s.fastTransient * 0.85 + rawFlux * 0.45) * 0.55) * 0.95 + s.macroEnvelope * 0.15));
    const targetPerc = (rawPercVal != null && Number.isFinite(Number(rawPercVal)))
      ? clamp01(Number(rawPercVal))
      : (isSilentFrame ? 0 : clamp01(s.fastTransient * 0.85 + rawFlux * 0.45));

    s.harmonicEnergy = clamp01(asymDamp(s.harmonicEnergy, targetHarm, 55.0 * atkMul, 16.0 * relMul, dt));
    s.percussiveEnergy = clamp01(asymDamp(s.percussiveEnergy, targetPerc, 180.0 * atkMul, 11.0 * relMul, dt));

    const rawCentHz = Number(cqtObj?.spectralCentroidHz ?? audioData?.spectralCentroidHz ?? cqtLatched?.spectralCentroidHz);
    if (Number.isFinite(rawCentHz) && rawCentHz > 0) {
      s.spectralCentroidHz = rawCentHz < 20 ? 20 : (rawCentHz > 20000 ? 20000 : rawCentHz);
    } else if (centDen > 1e-8) {
      const cHz = centNum / centDen;
      s.spectralCentroidHz = Number.isFinite(cHz) ? (cHz < 32.70319566257483 ? 32.70319566257483 : (cHz > 3951.066410048992 ? 3951.066410048992 : cHz)) : 440;
    } else {
      s.spectralCentroidHz = 440;
    }

    return s;
  }
}
