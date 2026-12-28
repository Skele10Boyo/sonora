// Sonora — Inline-Blob Beat, BPM, Beat-Phase & Krumhansl-Kessler Key Detector AudioWorklet
// Zero-allocation decimated (6 kHz) dual-band energy-flux autocorrelation tracker +
// 36-semitone (C2..B4) Goertzel chroma bank folded to 12 pitch classes.
// Loads via inline Blob module URL with data: base64 fallback for file:// standalone builds.

export const CHROMA_NOTE_NAMES = Object.freeze([
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
]);

const KEY_NAMES_MAJOR = Object.freeze(CHROMA_NOTE_NAMES.map((n) => `${n} maj`));
const KEY_NAMES_MINOR = Object.freeze(CHROMA_NOTE_NAMES.map((n) => `${n} min`));

export const BEAT_KEY_PACKET_LEN = 20; // 8 scalar headers + 12 chroma bins

/**
 * Pure zero-allocation beat/BPM/phase + 36-semitone Goertzel chroma/key detector.
 * IMPORTANT: Must remain completely self-contained (zero outer module references) so
 * BeatKeyDetectorKernel.toString() compiles cleanly inside AudioWorkletGlobalScope.
 */
export class BeatKeyDetectorKernel {
  constructor(sampleRate = 48000) {
    const rawSr = Number(sampleRate);
    const sr = Number.isFinite(rawSr) && rawSr >= 8000 ? Math.min(384000, rawSr) : 48000;
    this.sampleRate = sr;

    // Anti-alias 2-pole Butterworth LP + decimation to ~6000 Hz
    this._decimFactor = Math.max(1, Math.round(sr / 6000));
    this._decimRate = sr / this._decimFactor;
    this._decimCount = 0;

    {
      const fCut = Math.min(2600, this._decimRate * 0.43);
      const w0 = (2 * Math.PI * fCut) / sr;
      const cosw = Math.cos(w0);
      const sinw = Math.sin(w0);
      const alpha = sinw / (2 * 0.7071067811865476);
      const a0 = 1 + alpha;
      this._aaB0 = ((1 - cosw) * 0.5) / a0;
      this._aaB1 = (1 - cosw) / a0;
      this._aaB2 = ((1 - cosw) * 0.5) / a0;
      this._aaA1 = (-2 * cosw) / a0;
      this._aaA2 = (1 - alpha) / a0;
    }
    this._aaZ1 = 0;
    this._aaZ2 = 0;

    // 2-pole TPT low-kick split (< 160 Hz) on decimated 6 kHz stream
    {
      const g = Math.tan((Math.min(160, this._decimRate * 0.4) * Math.PI) / this._decimRate);
      this._gLow = g / (1 + g);
    }
    this._lowS1 = 0;
    this._lowS2 = 0;

    // Hop rate ~187.5 Hz (32 decimated samples @ 6000 Hz)
    this._hopSize = Math.max(8, Math.round(this._decimRate / 187.5));
    this._hopRate = this._decimRate / this._hopSize;
    this._hopPos = 0;
    this._accLowSq = 0;
    this._accMidSq = 0;
    this._prevELow = 0;
    this._prevEMid = 0;
    this._prevFlux = 0;
    this._envRms = 0;
    this._fluxThresh = 0.02;

    this._fluxCap = 768; // ~4.1 s @ 187.5 Hz
    this._fluxRing = new Float32Array(768);
    this._fluxCentered = new Float32Array(768);
    this._fluxIdx = 0;
    this._fluxFill = 0;
    this._autocorrStride = Math.max(8, Math.round(this._hopRate * 0.125));
    this._hopsSinceAc = 0;
    this._minLag = Math.max(4, Math.round((this._hopRate * 60) / 185));
    this._maxLag = Math.min(360, Math.round((this._hopRate * 60) / 60));
    this._pulseDecay = Math.exp(-1 / (this._hopRate * 0.090));

    // 36-semitone Goertzel bank (C2 = 65.40639 Hz .. B4 = 493.8833 Hz)
    this._numNotes = 36;
    this._gCoeff = new Float64Array(36);
    this._gS1 = new Float64Array(36);
    this._gS2 = new Float64Array(36);
    for (let m = 0; m < 36; m++) {
      const freq = 65.40639132514966 * Math.pow(2, m / 12);
      const omega = (2 * Math.PI * freq) / this._decimRate;
      this._gCoeff[m] = 2 * Math.cos(omega);
    }

    this._chromaFrameLen = Math.max(256, Math.round(this._decimRate * 0.25));
    this._chromaPos = 0;
    this._chromaWin = new Float32Array(this._chromaFrameLen);
    for (let i = 0; i < this._chromaFrameLen; i++) {
      this._chromaWin[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, this._chromaFrameLen - 1)));
    }
    this._rawChroma = new Float32Array(12);
    this.chroma12 = new Float32Array(12);

    // Precompute zero-mean unit-norm Krumhansl-Kessler Major (0..11) & Minor (12..23) templates
    const kkMaj = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
    const kkMin = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
    this._templates = new Float64Array(24 * 12);
    for (let root = 0; root < 12; root++) {
      let meanM = 0;
      let meanN = 0;
      for (let i = 0; i < 12; i++) {
        meanM += kkMaj[(i - root + 12) % 12];
        meanN += kkMin[(i - root + 12) % 12];
      }
      meanM /= 12;
      meanN /= 12;
      let normM = 0;
      let normN = 0;
      for (let i = 0; i < 12; i++) {
        const vm = kkMaj[(i - root + 12) % 12] - meanM;
        const vn = kkMin[(i - root + 12) % 12] - meanN;
        this._templates[root * 12 + i] = vm;
        this._templates[(12 + root) * 12 + i] = vn;
        normM += vm * vm;
        normN += vn * vn;
      }
      const invM = 1 / Math.sqrt(Math.max(1e-12, normM));
      const invN = 1 / Math.sqrt(Math.max(1e-12, normN));
      for (let i = 0; i < 12; i++) {
        this._templates[root * 12 + i] *= invM;
        this._templates[(12 + root) * 12 + i] *= invN;
      }
    }

    this._snapshot = {
      bpm: 0,
      beatPhase: 0,
      downbeatPulse: 0,
      beatConfidence: 0,
      keyIndex: 0,
      keyModeCode: 0,
      keyConfidence: 0,
      keyHueDeg: 0,
      chroma12: this.chroma12,
    };

    this.reset();
  }

  reset() {
    this._decimCount = 0;
    this._aaZ1 = 0;
    this._aaZ2 = 0;
    this._lowS1 = 0;
    this._lowS2 = 0;
    this._hopPos = 0;
    this._accLowSq = 0;
    this._accMidSq = 0;
    this._prevELow = 0;
    this._prevEMid = 0;
    this._prevFlux = 0;
    this._envRms = 0;
    this._fluxThresh = 0.02;
    this._fluxRing.fill(0);
    this._fluxCentered.fill(0);
    this._fluxIdx = 0;
    this._fluxFill = 0;
    this._hopsSinceAc = 0;

    this._gS1.fill(0);
    this._gS2.fill(0);
    this._chromaPos = 0;
    this._rawChroma.fill(0);
    this.chroma12.fill(0);

    this.bpm = 0;
    this.beatPhase = 0;
    this.downbeatPulse = 0;
    this.beatConfidence = 0;
    this.keyIndex = 0;
    this.keyModeCode = 0;
    this.keyConfidence = 0;
    this.keyHueDeg = 0;
    this._currentKey24 = 0;
    this._dirty = false;
    this._hasSignal = false;
  }

  _runAutocorrelation() {
    const fill = this._fluxFill;
    if (fill < this._maxLag + 16) return;

    const ring = this._fluxRing;
    const cap = this._fluxCap;
    const head = this._fluxIdx;
    const winLen = Math.min(fill, 768);
    const buf = this._fluxCentered;

    let mean = 0;
    for (let i = 0; i < winLen; i++) {
      let rIdx = head - winLen + i;
      if (rIdx < 0) rIdx += cap;
      const v = ring[rIdx];
      buf[i] = v;
      mean += v;
    }
    mean /= winLen;

    let zeroLag = 0;
    for (let i = 0; i < winLen; i++) {
      const d = buf[i] - mean;
      buf[i] = d;
      zeroLag += d * d;
    }
    if (zeroLag < 1e-7) {
      this.beatConfidence *= 0.85;
      if (this.beatConfidence < 0.01) this.beatConfidence = 0;
      return;
    }
    const norm0 = zeroLag / winLen;

    const minLag = this._minLag;
    const maxLag = Math.min(this._maxLag, winLen - 16);
    const hopRate = this._hopRate;
    const curBpm = this.bpm;
    const hasCurBpm = curBpm >= 58 && curBpm <= 190 && this.beatConfidence > 0.15;

    let bestLag = -1;
    let bestScore = -1;
    let bestRaw = 0;
    let prevScore = 0;
    let prevLag = -1;
    let bestLeft = 0;
    let bestRight = 0;
    let captureRight = false;

    for (let lag = minLag; lag <= maxLag; lag++) {
      const count = winLen - lag;
      let sum = 0;
      for (let i = 0; i < count; i++) {
        sum += buf[i] * buf[i + lag];
      }
      let rawCorr = sum / (count * norm0);

      // Harmonic comb reinforces true period over sub-harmonics
      const lag2 = lag << 1;
      if (lag2 < winLen - 16) {
        const c2 = winLen - lag2;
        let s2 = 0;
        for (let i = 0; i < c2; i++) {
          s2 += buf[i] * buf[i + lag2];
        }
        const r2 = s2 / (c2 * norm0);
        if (r2 > 0) rawCorr += 0.22 * r2;
      }

      const candBpm = (hopRate * 60) / lag;
      const logDist = Math.log2(candBpm / 120) / 0.58;
      const octavePrior = Math.exp(-0.5 * logDist * logDist);
      let contPrior = 1.0;
      if (hasCurBpm) {
        const dBpm = (candBpm - curBpm) / 14.0;
        contPrior = 0.72 + 0.28 * Math.exp(-0.5 * dBpm * dBpm);
      }
      const score = rawCorr * octavePrior * contPrior;

      if (captureRight) {
        bestRight = score;
        captureRight = false;
      }
      if (score > bestScore) {
        bestLeft = prevLag === lag - 1 ? prevScore : score;
        bestScore = score;
        bestRaw = rawCorr;
        bestLag = lag;
        bestRight = score;
        captureRight = true;
      }
      prevScore = score;
      prevLag = lag;
    }

    if (bestLag > 0 && bestRaw > 0.08) {
      // Parabolic sub-lag interpolation for crisp BPM accuracy
      const denom = bestLeft - 2 * bestScore + bestRight;
      const frac = Math.abs(denom) > 1e-6
        ? Math.max(-0.5, Math.min(0.5, (0.5 * (bestLeft - bestRight)) / denom))
        : 0;
      const refinedLag = Math.max(minLag, Math.min(maxLag, bestLag + frac));
      const estBpm = Math.max(60, Math.min(185, (hopRate * 60) / refinedLag));
      const rawConf = Math.max(0, Math.min(1, (bestRaw - 0.12) / 0.55));

      if (this.bpm <= 0 || this.beatConfidence < 0.15) {
        this.bpm = estBpm;
      } else {
        this.bpm += (estBpm - this.bpm) * 0.35;
      }
      this.beatConfidence += (rawConf - this.beatConfidence) * 0.42;
      this._dirty = true;
    } else {
      this.beatConfidence *= 0.88;
      if (this.beatConfidence < 0.01) this.beatConfidence = 0;
    }
  }

  _finishChromaFrame() {
    const coeff = this._gCoeff;
    const s1 = this._gS1;
    const s2 = this._gS2;
    const raw = this._rawChroma;
    raw.fill(0);

    for (let m = 0; m < 36; m++) {
      const a = s1[m];
      const b = s2[m];
      const pwr = a * a + b * b - coeff[m] * a * b;
      s1[m] = 0;
      s2[m] = 0;
      if (pwr > 0 && Number.isFinite(pwr)) {
        raw[m % 12] += Math.sqrt(pwr);
      }
    }

    let rawMax = 0;
    for (let i = 0; i < 12; i++) {
      if (raw[i] > rawMax) rawMax = raw[i];
    }

    const ch = this.chroma12;
    if (rawMax < 1e-2) {
      for (let i = 0; i < 12; i++) {
        ch[i] *= 0.82;
        if (ch[i] < 1e-4) ch[i] = 0;
      }
      this.keyConfidence *= 0.90;
      if (this.keyConfidence < 0.01) this.keyConfidence = 0;
      return;
    }

    const invMax = 1 / rawMax;
    let cMean = 0;
    for (let i = 0; i < 12; i++) {
      const norm = raw[i] * invMax;
      ch[i] += (norm - ch[i]) * 0.38;
      cMean += ch[i];
    }
    cMean /= 12;

    let cVar = 0;
    for (let i = 0; i < 12; i++) {
      const d = ch[i] - cMean;
      cVar += d * d;
    }
    const cNorm = Math.sqrt(cVar);
    if (cNorm < 1e-6) return;
    const invCNorm = 1 / cNorm;

    const tmpl = this._templates;
    let bestKey = 0;
    let bestCorr = -2;
    let secondCorr = -2;
    let curCorr = -2;

    for (let k = 0; k < 24; k++) {
      const off = k * 12;
      let dot = 0;
      for (let i = 0; i < 12; i++) {
        dot += (ch[i] - cMean) * invCNorm * tmpl[off + i];
      }
      if (k === this._currentKey24) curCorr = dot;
      if (dot > bestCorr) {
        secondCorr = bestCorr;
        bestCorr = dot;
        bestKey = k;
      } else if (dot > secondCorr) {
        secondCorr = dot;
      }
    }

    // Hysteresis prevents rapid flipping between closely related keys
    if (
      bestKey !== this._currentKey24
      && (this.keyConfidence < 0.15 || bestCorr > curCorr + 0.045)
    ) {
      this._currentKey24 = bestKey;
      this.keyIndex = bestKey % 12;
      this.keyModeCode = bestKey >= 12 ? 1 : 0;
      this.keyHueDeg = (this.keyIndex * 30) % 360;
    }

    const margin = Math.max(0, bestCorr - Math.max(-1, secondCorr));
    const confTarget = Math.max(0, Math.min(1, Math.max(0, bestCorr) * 0.75 + margin * 1.6));
    this.keyConfidence += (confTarget - this.keyConfidence) * 0.45;
    this._dirty = true;
  }

  /**
   * Process one stereo/mono block with zero allocations. Sanitizes NaN/Inf.
   */
  processBlock(ch0, ch1 = null) {
    if (!ch0 || ch0.length === 0) return false;
    const n = ch0.length;
    const hasR = Boolean(ch1 && ch1.length >= n);

    const aaB0 = this._aaB0;
    const aaB1 = this._aaB1;
    const aaB2 = this._aaB2;
    const aaA1 = this._aaA1;
    const aaA2 = this._aaA2;
    let aaZ1 = this._aaZ1;
    let aaZ2 = this._aaZ2;

    const gLow = this._gLow;
    let lowS1 = this._lowS1;
    let lowS2 = this._lowS2;

    const decimFactor = this._decimFactor;
    let decimCount = this._decimCount;

    const hopSize = this._hopSize;
    const hopRate = this._hopRate;
    let hopPos = this._hopPos;
    let accLowSq = this._accLowSq;
    let accMidSq = this._accMidSq;

    const gCoeff = this._gCoeff;
    const gS1 = this._gS1;
    const gS2 = this._gS2;
    const win = this._chromaWin;
    const chromaFrameLen = this._chromaFrameLen;
    let chromaPos = this._chromaPos;

    let anySignal = false;
    this._dirty = false;

    for (let i = 0; i < n; i++) {
      let l = ch0[i];
      if (!(l === l) || l > 8 || l < -8) l = 0;
      let mono = l;
      if (hasR) {
        let r = ch1[i];
        if (!(r === r) || r > 8 || r < -8) r = 0;
        mono = 0.5 * (l + r);
      }

      // 2-pole Butterworth anti-alias LP before decimation
      const y = aaB0 * mono + aaZ1;
      aaZ1 = aaB1 * mono - aaA1 * y + aaZ2;
      aaZ2 = aaB2 * mono - aaA2 * y;

      decimCount++;
      if (decimCount < decimFactor) continue;
      decimCount = 0;

      const x = y;
      const absX = x < 0 ? -x : x;
      if (absX > 1e-4) anySignal = true;

      // 2-pole TPT LP @ 160 Hz for kick-energy vs mid-band (160..2600 Hz) split
      let v = (x - lowS1) * gLow;
      const lp1 = v + lowS1;
      lowS1 = lp1 + v;
      v = (lp1 - lowS2) * gLow;
      const low = v + lowS2;
      lowS2 = low + v;
      const mid = x - low;

      accLowSq += low * low;
      accMidSq += mid * mid;

      // 36-semitone windowed Goertzel resonator bank
      const xw = x * win[chromaPos];
      for (let m = 0; m < 36; m++) {
        const s0 = xw + gCoeff[m] * gS1[m] - gS2[m];
        gS2[m] = gS1[m];
        gS1[m] = s0;
      }
      chromaPos++;
      if (chromaPos >= chromaFrameLen) {
        chromaPos = 0;
        this._finishChromaFrame();
      }

      // Hop-rate onset flux & phase-locked beat clock
      hopPos++;
      if (hopPos >= hopSize) {
        hopPos = 0;
        const eLow = Math.sqrt(accLowSq / hopSize);
        const eMid = Math.sqrt(accMidSq / hopSize);
        accLowSq = 0;
        accMidSq = 0;

        const dLow = eLow > this._prevELow ? (eLow - this._prevELow) : 0;
        const dMid = eMid > this._prevEMid ? (eMid - this._prevEMid) : 0;
        this._prevELow = eLow;
        this._prevEMid = eMid;

        const rawFlux = 1.6 * dLow + 0.7 * dMid;
        const smoothFlux = this._prevFlux * 0.35 + rawFlux * 0.65;
        this._prevFlux = rawFlux;

        const instRms = eLow + eMid;
        this._envRms += (instRms - this._envRms) * 0.08;
        const hasSig = this._envRms > 1e-4 || instRms > 5e-4;
        this._hasSignal = hasSig;

        this._fluxRing[this._fluxIdx] = smoothFlux;
        this._fluxIdx = (this._fluxIdx + 1) % this._fluxCap;
        if (this._fluxFill < this._fluxCap) this._fluxFill++;

        // Adaptive peak threshold for gentle phase-lock nudge
        this._fluxThresh += (smoothFlux * 1.45 - this._fluxThresh) * 0.04;
        if (this._fluxThresh < 0.012) this._fluxThresh = 0.012;

        // Decay downbeat pulse (90 ms exp)
        this.downbeatPulse *= this._pulseDecay;
        if (this.downbeatPulse < 0.002) this.downbeatPulse = 0;

        if (hasSig && this.bpm >= 60) {
          this.beatPhase += (this.bpm / 60) / hopRate;
          if (smoothFlux > this._fluxThresh && this.beatConfidence > 0.20) {
            const err = this.beatPhase > 0.5 ? (1.0 - this.beatPhase) : -this.beatPhase;
            this.beatPhase += err * 0.14;
            if (this.beatPhase < 0) this.beatPhase += 1.0;
          }
          if (this.beatPhase >= 1.0) {
            this.beatPhase -= Math.floor(this.beatPhase);
            this.downbeatPulse = 1.0;
          }
          this._dirty = true;
        } else if (!hasSig) {
          this.beatConfidence *= 0.992;
          if (this.beatConfidence < 0.01) this.beatConfidence = 0;
        }

        this._hopsSinceAc++;
        if (this._hopsSinceAc >= this._autocorrStride) {
          this._hopsSinceAc = 0;
          if (hasSig) {
            this._runAutocorrelation();
          }
        }
      }
    }

    // Flush denormals on filter states
    const d = 1e-20;
    this._aaZ1 = Math.abs(aaZ1) < d ? 0 : aaZ1;
    this._aaZ2 = Math.abs(aaZ2) < d ? 0 : aaZ2;
    this._lowS1 = Math.abs(lowS1) < d ? 0 : lowS1;
    this._lowS2 = Math.abs(lowS2) < d ? 0 : lowS2;
    this._decimCount = decimCount;
    this._hopPos = hopPos;
    this._accLowSq = accLowSq;
    this._accMidSq = accMidSq;
    this._chromaPos = chromaPos;

    return anySignal || this._hasSignal || this._dirty;
  }

  /**
   * Pack current state into a Float32Array(20):
   *   [0] bpm, [1] beatPhase, [2] downbeatPulse, [3] beatConfidence,
   *   [4] keyIndex, [5] keyModeCode (0=major,1=minor), [6] keyConfidence, [7] keyHueDeg,
   *   [8..19] chroma12[0..11]
   */
  pack(out) {
    if (!out || out.length < 8) return out;
    out[0] = Number.isFinite(this.bpm) ? this.bpm : 0;
    out[1] = Number.isFinite(this.beatPhase) ? this.beatPhase : 0;
    out[2] = Number.isFinite(this.downbeatPulse) ? this.downbeatPulse : 0;
    out[3] = Number.isFinite(this.beatConfidence) ? this.beatConfidence : 0;
    out[4] = this.keyIndex;
    out[5] = this.keyModeCode;
    out[6] = Number.isFinite(this.keyConfidence) ? this.keyConfidence : 0;
    out[7] = this.keyHueDeg;
    const maxChroma = Math.min(12, out.length - 8);
    for (let i = 0; i < maxChroma; i++) {
      const v = this.chroma12[i];
      out[8 + i] = Number.isFinite(v) ? v : 0;
    }
    return out;
  }

  consume(out = null) {
    if (out) return this.pack(out);
    return this.getSnapshot();
  }

  getSnapshot() {
    const s = this._snapshot;
    s.bpm = this.bpm;
    s.beatPhase = this.beatPhase;
    s.downbeatPulse = this.downbeatPulse;
    s.beatConfidence = this.beatConfidence;
    s.keyIndex = this.keyIndex;
    s.keyModeCode = this.keyModeCode;
    s.keyConfidence = this.keyConfidence;
    s.keyHueDeg = this.keyHueDeg;
    return s;
  }
}

/**
 * Main-thread zero-allocation latch unpacking Float32Array(20) (or 18+) telemetry packets
 * from `'sonora-beat-key-worklet'` into a reused snapshot object.
 */
export class BeatKeyWorkletLatch {
  constructor() {
    this._chroma12 = new Float32Array(12);
    this._enabled = true;
    this._hasPacket = false;
    this._snapshot = {
      bpm: 0,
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
      active: false,
    };

    this.handleMessage = (event) => {
      this.ingest(event?.data);
    };
  }

  get enabled() {
    return this._enabled;
  }

  setEnabled(bool) {
    this._enabled = Boolean(bool);
    if (!this._enabled) {
      this.reset();
    }
    return this._enabled;
  }

  ingest(packet) {
    if (!this._enabled || !packet || packet.length < 8) return false;
    const s = this._snapshot;
    const clamp01 = (x) => (Number.isFinite(x) ? (x < 0 ? 0 : (x > 1 ? 1 : x)) : 0);

    const bpm = Number(packet[0]);
    s.bpm = Number.isFinite(bpm) && bpm >= 0 ? Math.min(260, bpm) : 0;
    s.beatPhase = clamp01(Number(packet[1]));
    s.downbeatPulse = clamp01(Number(packet[2]));
    s.beatConfidence = clamp01(Number(packet[3]));

    const rawKeyIdx = Number(packet[4]);
    const keyIndex = Number.isFinite(rawKeyIdx) ? (((Math.round(rawKeyIdx) % 12) + 12) % 12) : 0;
    const isMinor = Number(packet[5]) >= 0.5;
    s.keyIndex = keyIndex;
    s.keyMode = isMinor ? 'minor' : 'major';
    s.rootNote = CHROMA_NOTE_NAMES[keyIndex];
    s.keyName = isMinor ? KEY_NAMES_MINOR[keyIndex] : KEY_NAMES_MAJOR[keyIndex];
    s.keyConfidence = clamp01(Number(packet[6]));

    const rawHue = Number(packet[7]);
    s.keyHueDeg = Number.isFinite(rawHue) ? (((rawHue % 360) + 360) % 360) : ((keyIndex * 30) % 360);

    const chromaCount = Math.min(12, Math.max(0, packet.length - 8));
    const ch = this._chroma12;
    for (let i = 0; i < chromaCount; i++) {
      ch[i] = clamp01(Number(packet[8 + i]));
    }
    for (let i = chromaCount; i < 12; i++) {
      ch[i] = 0;
    }

    this._hasPacket = true;
    s.active = true;
    return true;
  }

  consumeFrame() {
    this._snapshot.active = this._enabled && this._hasPacket;
    return this._snapshot;
  }

  getSnapshot() {
    return this._snapshot;
  }

  reset() {
    this._chroma12.fill(0);
    this._hasPacket = false;
    const s = this._snapshot;
    s.bpm = 0;
    s.beatPhase = 0;
    s.downbeatPulse = 0;
    s.beatConfidence = 0;
    s.keyIndex = 0;
    s.keyMode = 'major';
    s.rootNote = 'C';
    s.keyName = 'C maj';
    s.keyConfidence = 0;
    s.keyHueDeg = 0;
    s.active = false;
  }
}

/**
 * Self-contained AudioWorkletProcessor script registering `'sonora-beat-key-worklet'`.
 */
export const BEAT_KEY_WORKLET_SRC = `${BeatKeyDetectorKernel.toString()}

class SonoraBeatKeyWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this._kernel = new BeatKeyDetectorKernel(typeof sampleRate === 'number' ? sampleRate : 48000);
    this._out = new Float32Array(${BEAT_KEY_PACKET_LEN});
    this._enabled = true;
    this._quanta = 0;
    this._emitStride = 4; // ~93.75 Hz @ 48 kHz
    this.port.onmessage = (event) => {
      const msg = event && event.data;
      if (!msg) return;
      if (msg.type === 'enable') {
        this._enabled = Boolean(msg.enabled);
        if (!this._enabled) this._kernel.reset();
      } else if (msg.type === 'reset') {
        this._kernel.reset();
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs && inputs[0];
    const output = outputs && outputs[0];
    const inLen = input ? input.length : 0;
    const outLen = output ? output.length : 0;

    // Transparent pass-through
    for (let ch = 0; ch < outLen; ch++) {
      const dst = output[ch];
      const src = ch < inLen ? input[ch] : (inLen > 0 ? input[0] : null);
      if (src && src.length === dst.length) {
        dst.set(src);
      } else if (src) {
        const len = Math.min(dst.length, src.length);
        for (let i = 0; i < len; i++) dst[i] = src[i];
        for (let i = len; i < dst.length; i++) dst[i] = 0;
      } else {
        dst.fill(0);
      }
    }

    if (!this._enabled || inLen <= 0 || !input[0] || input[0].length === 0) {
      return true;
    }

    const active = this._kernel.processBlock(input[0], inLen > 1 ? input[1] : null);
    this._quanta++;
    if (this._quanta >= this._emitStride) {
      this._quanta = 0;
      if (active) {
        this._kernel.pack(this._out);
        this.port.postMessage(this._out);
      }
    }
    return true;
  }
}

registerProcessor('sonora-beat-key-worklet', SonoraBeatKeyWorklet);
`;

function encodeModuleBase64(source) {
  if (typeof btoa === 'function') {
    if (typeof TextEncoder !== 'undefined') {
      const bytes = new TextEncoder().encode(source);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    }
    return btoa(unescape(encodeURIComponent(source)));
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(source, 'utf8').toString('base64');
  }
  throw new Error('Base64 encoder unavailable');
}

/**
 * Loads `'sonora-beat-key-worklet'` via inline Blob module URL (with data: base64 fallback
 * for file:// standalone bundles), connects `sourceNode -> node -> sinkNode`, and returns
 * `{ node, latch, dispose() }`. Returns `null` gracefully if AudioWorklet is unavailable.
 */
export async function attachBeatKeyWorklet(audioCtx, sourceNode, sinkNode) {
  if (!audioCtx?.audioWorklet || typeof AudioWorkletNode === 'undefined') {
    return null;
  }

  let blobUrl = '';
  let loaded = false;
  try {
    if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const blob = new Blob([BEAT_KEY_WORKLET_SRC], { type: 'application/javascript' });
        blobUrl = URL.createObjectURL(blob);
        await audioCtx.audioWorklet.addModule(blobUrl);
        loaded = true;
      } catch {
        // file:// null origin rejects blob: worklet modules — try data: URL fallback
      }
    }
    if (!loaded) {
      const b64 = encodeModuleBase64(BEAT_KEY_WORKLET_SRC);
      await audioCtx.audioWorklet.addModule(`data:application/javascript;base64,${b64}`);
      loaded = true;
    }
  } catch {
    return null;
  } finally {
    if (blobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ }
    }
  }

  try {
    const node = new AudioWorkletNode(audioCtx, 'sonora-beat-key-worklet', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
    });
    const latch = new BeatKeyWorkletLatch();
    node.port.onmessage = latch.handleMessage;

    if (sourceNode && typeof sourceNode.connect === 'function') {
      sourceNode.connect(node);
    }
    if (sinkNode && typeof node.connect === 'function') {
      node.connect(sinkNode);
    }

    let disposed = false;
    return {
      node,
      latch,
      dispose() {
        if (disposed) return;
        disposed = true;
        latch.setEnabled(false);
        latch.reset();
        try {
          node.port.postMessage({ type: 'enable', enabled: false });
        } catch { /* ignore closed port */ }
        try { node.port.onmessage = null; } catch { /* ignore */ }
        if (sourceNode && typeof sourceNode.disconnect === 'function') {
          try { sourceNode.disconnect(node); } catch { /* ignore */ }
        }
        try { node.disconnect(); } catch { /* ignore */ }
      },
    };
  } catch {
    return null;
  }
}
