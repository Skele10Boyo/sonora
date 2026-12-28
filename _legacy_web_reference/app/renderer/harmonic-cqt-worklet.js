// Sonora Studio — Inline-Blob 84-Note Stereo Harmonic CQT, HPSS & 16-Band Azimuth AudioWorklet
// Stereo 2-stage cascaded complex damped resonator bank (C1..B7, MIDI 24..107, 12-TET) with
// smooth Q tapering, zero-allocation horizontal-EMA vs vertical-5-bin-median HPSS, and 16-band
// L/R azimuth + M/S stereo width extraction. Zero per-block heap allocations, NaN/Inf safe,
// denormal-flushed, and loadable via inline Blob URL with data: base64 fallback (file:// safe).

export const CQT_NOTE_COUNT = 84;
export const CQT_MIN_MIDI = 24; // C1 = 32.70319566257483 Hz .. B7 = 3951.066410048992 Hz (MIDI 24..107)
export const CQT_AZIMUTH_BANDS = 16;
export const HARMONIC_CQT_PACKET_LEN = 3 + CQT_NOTE_COUNT + CQT_AZIMUTH_BANDS + CQT_AZIMUTH_BANDS; // 119 floats

const CQT_NOTE_NAMES = Object.freeze([
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
]);

/**
 * Converts a MIDI note number to a 0-based CQT bin index (`midi - 24`).
 */
export function midiToCqtBin(midi) {
  if (!Number.isFinite(midi)) return 0;
  return midi - CQT_MIN_MIDI;
}

/**
 * Converts a frequency in Hz to the nearest CQT bin index (`0..83`, A4 440 Hz -> bin 45).
 */
export function freqToCqtBin(hz) {
  if (!Number.isFinite(hz) || hz <= 0) return 0;
  const bin = Math.round(69 + 12 * Math.log2(hz / 440) - CQT_MIN_MIDI);
  return bin < 0 ? 0 : (bin >= CQT_NOTE_COUNT ? CQT_NOTE_COUNT - 1 : bin);
}

/**
 * Converts a CQT bin index (`0..83`) to its 12-TET frequency in Hz (A440 tuning).
 */
export function cqtBinToFreq(bin) {
  const b = Number.isFinite(bin) ? bin : 0;
  return 440 * Math.pow(2, (b - 45) / 12);
}

/**
 * Converts a CQT bin index (`0..83`) to a scientific pitch name (e.g. 0='C1', 12='C2', 16='E2', 45='A4', 83='B7').
 */
export function cqtBinToNoteName(bin) {
  const b = Number.isFinite(bin)
    ? Math.max(0, Math.min(CQT_NOTE_COUNT - 1, Math.round(bin)))
    : 0;
  const midi = CQT_MIN_MIDI + b;
  const octave = Math.floor(midi / 12) - 1;
  return `${CQT_NOTE_NAMES[midi % 12]}${octave}`;
}

/**
 * Pure zero-allocation stereo 84-note 2-stage cascaded complex damped resonator CQT kernel
 * with HPSS (horizontal sustain EMA vs vertical 5-bin semitone median filter) and 16-band
 * stereo azimuth + M/S width decomposition.
 *
 * IMPORTANT: Completely self-contained (zero outer module references) so
 * `HarmonicCqtKernel.toString()` compiles cleanly inside `AudioWorkletGlobalScope`.
 */
export class HarmonicCqtKernel {
  constructor(sampleRate = 48000) {
    const rawSr = Number(sampleRate);
    const sr = Number.isFinite(rawSr) && rawSr >= 8000 ? Math.min(384000, rawSr) : 48000;
    this.sampleRate = sr;

    // 84 12-TET frequencies (C1=MIDI 24 .. B7=MIDI 107), A4=440 Hz at bin 45
    this._freqs = new Float64Array(84);
    this._wr = new Float64Array(84); // r * cos(omega)
    this._wi = new Float64Array(84); // r * sin(omega)
    this._g = new Float64Array(84);  // (1 - r) unity normalization per stage
    this._activeBin = new Uint8Array(84);

    const nyquistLimit = sr * 0.45;
    for (let k = 0; k < 84; k++) {
      const freq = 440.0 * Math.pow(2.0, (k - 45.0) / 12.0);
      this._freqs[k] = freq;

      // Smooth Q taper: 8.5 (C1) -> 10.5 (C2) -> 12.5 (C3) -> 16.8 (C5..B7)
      let q = 16.8;
      if (k < 24) {
        const t = k / 24.0;
        q = 8.5 + 4.0 * (t * t * (3.0 - 2.0 * t));
      } else if (k < 48) {
        const t = (k - 24.0) / 24.0;
        q = 12.5 + 4.3 * (t * t * (3.0 - 2.0 * t));
      }

      if (freq <= nyquistLimit) {
        const omega = (2.0 * Math.PI * freq) / sr;
        const r = Math.exp(-omega / (2.0 * q));
        this._wr[k] = r * Math.cos(omega);
        this._wi[k] = r * Math.sin(omega);
        this._g[k] = 1.0 - r;
        this._activeBin[k] = 1;
      } else {
        this._wr[k] = 0;
        this._wi[k] = 0;
        this._g[k] = 0;
        this._activeBin[k] = 0;
      }
    }

    // Precompute contiguous 16-subband partition covering all 84 semitones
    this._bandStart = new Int32Array(16);
    this._bandEnd = new Int32Array(16);
    for (let b = 0; b < 16; b++) {
      this._bandStart[b] = Math.floor((b * 84) / 16);
      this._bandEnd[b] = Math.floor(((b + 1) * 84) / 16);
    }

    // 2-stage cascaded complex resonator states (L and R)
    this._lr1 = new Float64Array(84);
    this._li1 = new Float64Array(84);
    this._lr2 = new Float64Array(84);
    this._li2 = new Float64Array(84);
    this._rr1 = new Float64Array(84);
    this._ri1 = new Float64Array(84);
    this._rr2 = new Float64Array(84);
    this._ri2 = new Float64Array(84);

    // Pre-allocated scratch buffers (zero heap allocation in processBlock)
    this._chunkCap = 128;
    this._workL = new Float32Array(128);
    this._workR = new Float32Array(128);
    this._rawSpec = new Float32Array(84);
    this._hEma = new Float32Array(84);
    this._pwrL = new Float64Array(84);
    this._pwrR = new Float64Array(84);
    this._pwrM = new Float64Array(84);
    this._pwrS = new Float64Array(84);

    // Pre-allocated outputs
    this.notes84 = new Float32Array(84);
    this.azimuth16 = new Float32Array(16);
    this.sideRatio16 = new Float32Array(16);
    this.harmonicEnergy = 0;
    this.percussiveEnergy = 0;
    this.spectralCentroidHz = 440;
    this._active = false;
    this._wasActive = false;

    this._snapshot = {
      notes84: this.notes84,
      azimuth16: this.azimuth16,
      sideRatio16: this.sideRatio16,
      harmonicEnergy: 0,
      percussiveEnergy: 0,
      spectralCentroidHz: 440,
      active: false,
    };
  }

  reset() {
    this._lr1.fill(0);
    this._li1.fill(0);
    this._lr2.fill(0);
    this._li2.fill(0);
    this._rr1.fill(0);
    this._ri1.fill(0);
    this._rr2.fill(0);
    this._ri2.fill(0);

    this._workL.fill(0);
    this._workR.fill(0);
    this._rawSpec.fill(0);
    this._hEma.fill(0);
    this._pwrL.fill(0);
    this._pwrR.fill(0);
    this._pwrM.fill(0);
    this._pwrS.fill(0);

    this.notes84.fill(0);
    this.azimuth16.fill(0);
    this.sideRatio16.fill(0);
    this.harmonicEnergy = 0;
    this.percussiveEnergy = 0;
    this.spectralCentroidHz = 440;
    this._active = false;
    this._wasActive = false;

    this._snapshot.harmonicEnergy = 0;
    this._snapshot.percussiveEnergy = 0;
    this._snapshot.spectralCentroidHz = 440;
    this._snapshot.active = false;
  }

  /**
   * Processes one mono or stereo audio block with zero allocations.
   * Handles arbitrary lengths by slicing into <= 128-sample chunks.
   * Sanitizes NaN/Inf to 0, clamps extreme clips, and flushes denormals to 0.
   * Returns `true` when audio or decaying resonator energy is active.
   */
  processBlock(ch0, ch1 = null) {
    const total = ch0 ? ch0.length : 0;
    if (total <= 0) return false;

    const hasCh1 = Boolean(ch1 && ch1.length >= total);
    const chunkCap = this._chunkCap;
    let anyActive = false;
    let offset = 0;

    while (offset < total) {
      const len = total - offset > chunkCap ? chunkCap : (total - offset);
      if (this._processChunk(ch0, hasCh1 ? ch1 : null, offset, len)) {
        anyActive = true;
      }
      offset += len;
    }

    this._wasActive = this._active;
    this._active = anyActive;
    return anyActive || this._wasActive;
  }

  _processChunk(ch0, ch1, offset, len) {
    const workL = this._workL;
    const workR = this._workR;
    const hasR = ch1 !== null;

    let bbSumSq = 0;
    let bbPeak = 0;
    for (let i = 0; i < len; i++) {
      let l = ch0[offset + i];
      if (!(l === l) || l === Infinity || l === -Infinity) l = 0;
      else if (l > 4.0) l = 4.0;
      else if (l < -4.0) l = -4.0;
      workL[i] = l;

      const al = l < 0 ? -l : l;
      if (al > bbPeak) bbPeak = al;

      if (hasR) {
        let r = ch1[offset + i];
        if (!(r === r) || r === Infinity || r === -Infinity) r = 0;
        else if (r > 4.0) r = 4.0;
        else if (r < -4.0) r = -4.0;
        workR[i] = r;

        const ar = r < 0 ? -r : r;
        if (ar > bbPeak) bbPeak = ar;
        bbSumSq += 0.5 * (l * l + r * r);
      } else {
        bbSumSq += l * l;
      }
    }

    const invN = 1.0 / len;
    const bbRms = Math.sqrt(bbSumSq * invN);

    const wrArr = this._wr;
    const wiArr = this._wi;
    const gArr = this._g;
    const activeBin = this._activeBin;

    const lr1Arr = this._lr1;
    const li1Arr = this._li1;
    const lr2Arr = this._lr2;
    const li2Arr = this._li2;
    const rr1Arr = this._rr1;
    const ri1Arr = this._ri1;
    const rr2Arr = this._rr2;
    const ri2Arr = this._ri2;

    const rawSpec = this._rawSpec;
    const pwrLArr = this._pwrL;
    const pwrRArr = this._pwrR;
    const pwrMArr = this._pwrM;
    const pwrSArr = this._pwrS;
    const notes = this.notes84;
    const freqs = this._freqs;

    const denorm = 1e-18;
    let maxNote = 0;
    let centNum = 0;
    let centDen = 0;

    // Bin-outer loop keeps resonator coefficients & states in CPU registers across the chunk
    for (let k = 0; k < 84; k++) {
      if (!activeBin[k]) {
        rawSpec[k] = 0;
        notes[k] = 0;
        pwrLArr[k] = 0;
        pwrRArr[k] = 0;
        pwrMArr[k] = 0;
        pwrSArr[k] = 0;
        continue;
      }

      const wr = wrArr[k];
      const wi = wiArr[k];
      const g = gArr[k];

      let lr1 = lr1Arr[k];
      let li1 = li1Arr[k];
      let lr2 = lr2Arr[k];
      let li2 = li2Arr[k];

      let pL = 0;
      let pR = 0;
      let pM = 0;
      let pS = 0;

      if (hasR) {
        let rr1 = rr1Arr[k];
        let ri1 = ri1Arr[k];
        let rr2 = rr2Arr[k];
        let ri2 = ri2Arr[k];

        for (let i = 0; i < len; i++) {
          const xl = workL[i];
          const xr = workR[i];

          const nlr1 = lr1 * wr - li1 * wi + g * xl;
          const nli1 = lr1 * wi + li1 * wr;
          lr1 = nlr1;
          li1 = nli1;

          const nlr2 = lr2 * wr - li2 * wi + g * nlr1;
          const nli2 = lr2 * wi + li2 * wr + g * nli1;
          lr2 = nlr2;
          li2 = nli2;

          const nrr1 = rr1 * wr - ri1 * wi + g * xr;
          const nri1 = rr1 * wi + ri1 * wr;
          rr1 = nrr1;
          ri1 = nri1;

          const nrr2 = rr2 * wr - ri2 * wi + g * nrr1;
          const nri2 = rr2 * wi + ri2 * wr + g * nri1;
          rr2 = nrr2;
          ri2 = nri2;

          pL += nlr2 * nlr2 + nli2 * nli2;
          pR += nrr2 * nrr2 + nri2 * nri2;

          const mRe = nlr2 + nrr2;
          const mIm = nli2 + nri2;
          const sRe = nlr2 - nrr2;
          const sIm = nli2 - nri2;
          pM += mRe * mRe + mIm * mIm;
          pS += sRe * sRe + sIm * sIm;
        }

        pM *= 0.25;
        pS *= 0.25;

        rr1Arr[k] = (rr1 > -denorm && rr1 < denorm) ? 0 : rr1;
        ri1Arr[k] = (ri1 > -denorm && ri1 < denorm) ? 0 : ri1;
        rr2Arr[k] = (rr2 > -denorm && rr2 < denorm) ? 0 : rr2;
        ri2Arr[k] = (ri2 > -denorm && ri2 < denorm) ? 0 : ri2;
      } else {
        for (let i = 0; i < len; i++) {
          const xl = workL[i];

          const nlr1 = lr1 * wr - li1 * wi + g * xl;
          const nli1 = lr1 * wi + li1 * wr;
          lr1 = nlr1;
          li1 = nli1;

          const nlr2 = lr2 * wr - li2 * wi + g * nlr1;
          const nli2 = lr2 * wi + li2 * wr + g * nli1;
          lr2 = nlr2;
          li2 = nli2;

          pL += nlr2 * nlr2 + nli2 * nli2;
        }

        // Mirror L into R so stereo switching never inherits stale R state
        rr1Arr[k] = (lr1 > -denorm && lr1 < denorm) ? 0 : lr1;
        ri1Arr[k] = (li1 > -denorm && li1 < denorm) ? 0 : li1;
        rr2Arr[k] = (lr2 > -denorm && lr2 < denorm) ? 0 : lr2;
        ri2Arr[k] = (li2 > -denorm && li2 < denorm) ? 0 : li2;
        pR = pL;
        pM = pL;
        pS = 0;
      }

      lr1Arr[k] = (lr1 > -denorm && lr1 < denorm) ? 0 : lr1;
      li1Arr[k] = (li1 > -denorm && li1 < denorm) ? 0 : li1;
      lr2Arr[k] = (lr2 > -denorm && lr2 < denorm) ? 0 : lr2;
      li2Arr[k] = (li2 > -denorm && li2 < denorm) ? 0 : li2;

      const avgL = pL * invN;
      const avgR = pR * invN;
      const avgM = pM * invN;
      const avgS = pS * invN;

      pwrLArr[k] = Number.isFinite(avgL) ? avgL : 0;
      pwrRArr[k] = Number.isFinite(avgR) ? avgR : 0;
      pwrMArr[k] = Number.isFinite(avgM) ? avgM : 0;
      pwrSArr[k] = Number.isFinite(avgS) ? avgS : 0;

      // Exact unity gain for a unit-amplitude real sinusoid at L=R: sqrt(2*(0.25 + 0.25)) = 1.0
      const stereoPwr = pwrLArr[k] + pwrRArr[k];
      let amp = stereoPwr > 0 ? Math.sqrt(2.0 * stereoPwr) : 0;
      if (!Number.isFinite(amp)) amp = 0;
      rawSpec[k] = amp;

      const clamped = amp > 1.0 ? 1.0 : amp;
      notes[k] = clamped;
      if (clamped > maxNote) maxNote = clamped;

      const w = clamped * clamped;
      centNum += w * freqs[k];
      centDen += w;
    }

    // Spectral centroid in Hz (power-weighted across 84 semitone bins; 440 Hz fallback on silence)
    if (centDen > 1e-10) {
      const c = centNum / centDen;
      this.spectralCentroidHz = Number.isFinite(c) ? (c < 32.70319566257483 ? 32.70319566257483 : (c > 3951.066410048992 ? 3951.066410048992 : c)) : 440.0;
    } else {
      this.spectralCentroidHz = 440.0;
    }

    // 16-Band Stereo Azimuth & M/S Width aggregation
    const azOut = this.azimuth16;
    const srOut = this.sideRatio16;
    const bStart = this._bandStart;
    const bEnd = this._bandEnd;
    for (let b = 0; b < 16; b++) {
      let sL = 0;
      let sR = 0;
      let sM = 0;
      let sS = 0;
      const start = bStart[b];
      const end = bEnd[b];
      for (let k = start; k < end; k++) {
        sL += pwrLArr[k];
        sR += pwrRArr[k];
        sM += pwrMArr[k];
        sS += pwrSArr[k];
      }
      const lrSum = sL + sR;
      if (lrSum > 1e-12) {
        const az = (sR - sL) / (lrSum + 1e-15);
        azOut[b] = Number.isFinite(az) ? (az < -1.0 ? -1.0 : (az > 1.0 ? 1.0 : az)) : 0;
      } else {
        azOut[b] = 0;
      }
      const msSum = sM + sS;
      if (msSum > 1e-12) {
        const srVal = sS / (msSum + 1e-15);
        srOut[b] = Number.isFinite(srVal) ? (srVal < 0 ? 0 : (srVal > 1.0 ? 1.0 : srVal)) : 0;
      } else {
        srOut[b] = 0;
      }
    }

    // Zero-allocation HPSS: Horizontal temporal sustain EMA vs Vertical 5-bin semitone median filter
    const dt = len / this.sampleRate;
    const hEma = this._hEma;
    const hAtk = 1.0 - Math.exp(-dt / 0.032);
    const hRel = 1.0 - Math.exp(-dt / 0.055);

    let sumH = 0;
    let sumP = 0;
    let sumRaw = 0;
    for (let k = 0; k < 84; k++) {
      const raw = rawSpec[k];
      sumRaw += raw;

      // Update horizontal sustain EMA
      const prevH = hEma[k];
      const nextH = prevH + (raw - prevH) * (raw > prevH ? hAtk : hRel);
      hEma[k] = nextH < 1e-9 ? 0 : nextH;

      // 5-bin vertical semitone median filter (zero-padded boundaries, register sorting network)
      let a = k >= 2 ? rawSpec[k - 2] : 0;
      let b = k >= 1 ? rawSpec[k - 1] : 0;
      let c = raw;
      let d = k <= 82 ? rawSpec[k + 1] : 0;
      let e = k <= 81 ? rawSpec[k + 2] : 0;
      let t;
      if (a > b) { t = a; a = b; b = t; }
      if (d > e) { t = d; d = e; e = t; }
      if (a > c) { t = a; a = c; c = t; }
      if (b > c) { t = b; b = c; c = t; }
      if (a > d) { t = a; a = d; d = t; }
      if (c > d) { t = c; c = d; d = t; }
      if (b > e) { t = b; b = e; e = t; }
      if (b > c) { t = b; b = c; c = t; }
      const pMed = c;

      const h2 = nextH * nextH;
      const p2 = pMed * pMed;
      const denom = h2 + p2 + 1e-18;
      const rawPow = raw * raw;
      sumH += rawPow * (h2 / denom);
      sumP += rawPow * (p2 / denom);
    }

    const maskSum = sumH + sumP;
    let targetH = 0;
    let targetP = 0;
    if (maskSum > 1e-9 || bbPeak > 1e-4) {
      const hRatio = maskSum > 1e-9 ? (sumH / maskSum) : 0;
      const pRatio = maskSum > 1e-9 ? (sumP / maskSum) : 0;

      // Broadband impulse energy ensures sharp 1-sample clicks still drive percussiveEnergy clearly
      const broadbandLevel = Math.min(1.0, Math.max(bbRms * 1.45, bbPeak * 0.55));
      const spectralLevel = Math.min(1.0, Math.max(maxNote, sumRaw * 0.12));
      const level = broadbandLevel > spectralLevel ? broadbandLevel : spectralLevel;

      targetH = level * hRatio;
      targetP = level * pRatio;
      if (targetH > 1.0) targetH = 1.0;
      if (targetP > 1.0) targetP = 1.0;
    }

    const hEnvAtk = 1.0 - Math.exp(-dt / 0.018);
    const hEnvRel = 1.0 - Math.exp(-dt / 0.060);
    const pEnvAtk = 1.0 - Math.exp(-dt / 0.0025);
    const pEnvRel = 1.0 - Math.exp(-dt / 0.095);

    this.harmonicEnergy += (targetH - this.harmonicEnergy) * (targetH > this.harmonicEnergy ? hEnvAtk : hEnvRel);
    this.percussiveEnergy += (targetP - this.percussiveEnergy) * (targetP > this.percussiveEnergy ? pEnvAtk : pEnvRel);

    if (!Number.isFinite(this.harmonicEnergy) || this.harmonicEnergy < 1e-6) this.harmonicEnergy = 0;
    else if (this.harmonicEnergy > 1.0) this.harmonicEnergy = 1.0;

    if (!Number.isFinite(this.percussiveEnergy) || this.percussiveEnergy < 1e-6) this.percussiveEnergy = 0;
    else if (this.percussiveEnergy > 1.0) this.percussiveEnergy = 1.0;

    return bbPeak > 1e-5 || maxNote > 1e-4 || this.harmonicEnergy > 1e-4 || this.percussiveEnergy > 1e-4;
  }

  /**
   * Reads out the latest CQT snapshot without resetting continuous resonator states.
   * When `out` (Float32Array length >= 119) is passed, packs:
   *   [0] harmonicEnergy, [1] percussiveEnergy, [2] spectralCentroidHz,
   *   [3..86] notes84[0..83],
   *   [87..102] azimuth16[0..15],
   *   [103..118] sideRatio16[0..15].
   * Otherwise returns a reused zero-allocation snapshot object.
   */
  consume(out = null) {
    const notes = this.notes84;
    const az = this.azimuth16;
    const sr = this.sideRatio16;
    const hE = Number.isFinite(this.harmonicEnergy) ? (this.harmonicEnergy < 0 ? 0 : (this.harmonicEnergy > 1 ? 1 : this.harmonicEnergy)) : 0;
    const pE = Number.isFinite(this.percussiveEnergy) ? (this.percussiveEnergy < 0 ? 0 : (this.percussiveEnergy > 1 ? 1 : this.percussiveEnergy)) : 0;
    const cHz = Number.isFinite(this.spectralCentroidHz) && this.spectralCentroidHz > 0 ? this.spectralCentroidHz : 440;

    if (out && out.length >= 119) {
      out[0] = hE;
      out[1] = pE;
      out[2] = cHz;
      for (let i = 0; i < 84; i++) {
        const v = notes[i];
        out[3 + i] = Number.isFinite(v) ? (v < 0 ? 0 : (v > 1 ? 1 : v)) : 0;
      }
      for (let i = 0; i < 16; i++) {
        const a = az[i];
        out[87 + i] = Number.isFinite(a) ? (a < -1 ? -1 : (a > 1 ? 1 : a)) : 0;
        const s = sr[i];
        out[103 + i] = Number.isFinite(s) ? (s < 0 ? 0 : (s > 1 ? 1 : s)) : 0;
      }
      return out;
    }

    const snap = this._snapshot;
    snap.harmonicEnergy = hE;
    snap.percussiveEnergy = pE;
    snap.spectralCentroidHz = cHz;
    snap.active = this._active;
    return snap;
  }
}

/**
 * Deterministic pure-JS offline evaluator for CQT analysis, stereo azimuth, and HPSS.
 * Processes `samplesL` / `samplesR` in 128-sample blocks and returns cloned snapshots.
 */
export function computeHarmonicCqtFrame(
  samplesL,
  samplesR = samplesL,
  { sampleRate = 48000, kernel = null } = {}
) {
  const k = kernel || new HarmonicCqtKernel(sampleRate);
  if (kernel && typeof kernel.reset === 'function') {
    kernel.reset();
  }

  const lenL = samplesL ? samplesL.length : 0;
  const hasR = Boolean(samplesR && samplesR !== samplesL && samplesR.length >= lenL);
  const blockCap = 128;

  if (lenL > 0) {
    const isTypedL = ArrayBuffer.isView(samplesL);
    const isTypedR = hasR && ArrayBuffer.isView(samplesR);
    const tmpL = isTypedL ? null : new Float32Array(blockCap);
    const tmpR = (!hasR || isTypedR) ? null : new Float32Array(blockCap);

    for (let off = 0; off < lenL; off += blockCap) {
      const end = Math.min(lenL, off + blockCap);
      const count = end - off;
      let blkL;
      if (isTypedL) {
        blkL = samplesL.subarray(off, end);
      } else {
        for (let i = 0; i < count; i++) tmpL[i] = samplesL[off + i];
        blkL = count === blockCap ? tmpL : tmpL.subarray(0, count);
      }

      let blkR = null;
      if (hasR) {
        if (isTypedR) {
          blkR = samplesR.subarray(off, end);
        } else {
          for (let i = 0; i < count; i++) tmpR[i] = samplesR[off + i];
          blkR = count === blockCap ? tmpR : tmpR.subarray(0, count);
        }
      }
      k.processBlock(blkL, blkR);
    }
  }

  const notes84 = new Float32Array(k.notes84);
  const azimuth16 = new Float32Array(k.azimuth16);
  const sideRatio16 = new Float32Array(k.sideRatio16);

  let dominantBin = 0;
  let maxVal = -1;
  for (let i = 0; i < CQT_NOTE_COUNT; i++) {
    if (notes84[i] > maxVal) {
      maxVal = notes84[i];
      dominantBin = i;
    }
  }

  const dominantFreqHz = cqtBinToFreq(dominantBin);
  const dominantNote = cqtBinToNoteName(dominantBin);

  return {
    notes84,
    azimuth16,
    sideRatio16,
    harmonicEnergy: Number.isFinite(k.harmonicEnergy) ? k.harmonicEnergy : 0,
    percussiveEnergy: Number.isFinite(k.percussiveEnergy) ? k.percussiveEnergy : 0,
    spectralCentroidHz: Number.isFinite(k.spectralCentroidHz) && k.spectralCentroidHz > 0 ? k.spectralCentroidHz : 440,
    dominantBin,
    dominantFreqHz,
    dominantNote,
  };
}

/**
 * Main-thread zero-allocation latch unpacking Float32Array(119) telemetry packets
 * from `'sonora-harmonic-cqt'` into a reused snapshot object.
 */
export class HarmonicCqtLatch {
  constructor() {
    this._notes84 = new Float32Array(CQT_NOTE_COUNT);
    this._azimuth16 = new Float32Array(CQT_AZIMUTH_BANDS);
    this._sideRatio16 = new Float32Array(CQT_AZIMUTH_BANDS);
    this._enabled = true;
    this._hasPacket = false;
    this._snapshot = {
      notes84: this._notes84,
      azimuth16: this._azimuth16,
      sideRatio16: this._sideRatio16,
      harmonicEnergy: 0,
      percussiveEnergy: 0,
      spectralCentroidHz: 440,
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
    if (!this._enabled || !packet || packet.length < HARMONIC_CQT_PACKET_LEN) return false;

    const s = this._snapshot;
    const hRaw = Number(packet[0]);
    const pRaw = Number(packet[1]);
    const cRaw = Number(packet[2]);

    s.harmonicEnergy = Number.isFinite(hRaw) ? (hRaw < 0 ? 0 : (hRaw > 1 ? 1 : hRaw)) : 0;
    s.percussiveEnergy = Number.isFinite(pRaw) ? (pRaw < 0 ? 0 : (pRaw > 1 ? 1 : pRaw)) : 0;
    s.spectralCentroidHz = Number.isFinite(cRaw) && cRaw > 0
      ? (cRaw < 20 ? 20 : (cRaw > 20000 ? 20000 : cRaw))
      : 440;

    const notes = this._notes84;
    for (let i = 0; i < CQT_NOTE_COUNT; i++) {
      const v = Number(packet[3 + i]);
      notes[i] = Number.isFinite(v) ? (v < 0 ? 0 : (v > 1 ? 1 : v)) : 0;
    }

    const az = this._azimuth16;
    const sr = this._sideRatio16;
    for (let i = 0; i < CQT_AZIMUTH_BANDS; i++) {
      const a = Number(packet[87 + i]);
      az[i] = Number.isFinite(a) ? (a < -1 ? -1 : (a > 1 ? 1 : a)) : 0;
      const w = Number(packet[103 + i]);
      sr[i] = Number.isFinite(w) ? (w < 0 ? 0 : (w > 1 ? 1 : w)) : 0;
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
    this._notes84.fill(0);
    this._azimuth16.fill(0);
    this._sideRatio16.fill(0);
    this._hasPacket = false;
    const s = this._snapshot;
    s.harmonicEnergy = 0;
    s.percussiveEnergy = 0;
    s.spectralCentroidHz = 440;
    s.active = false;
  }
}

/**
 * Self-contained AudioWorkletProcessor script registering `'sonora-harmonic-cqt'`.
 * Zero external imports or fetches. Reuses HarmonicCqtKernel directly via serialization.
 */
export const HARMONIC_CQT_WORKLET_SRC = `${HarmonicCqtKernel.toString()}

class SonoraHarmonicCqtWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this._kernel = new HarmonicCqtKernel(typeof sampleRate === 'number' ? sampleRate : 48000);
    this._out = new Float32Array(${HARMONIC_CQT_PACKET_LEN});
    this._enabled = true;
    this._quanta = 0;
    this._emitStride = 3; // ~125 Hz @ 48 kHz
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
        this._kernel.consume(this._out);
        this.port.postMessage(this._out);
      }
    }
    return true;
  }
}

registerProcessor('sonora-harmonic-cqt', SonoraHarmonicCqtWorklet);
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
 * Returns an inline Blob module URL for `'sonora-harmonic-cqt'`, with a
 * `data:application/javascript;base64,...` fallback when Blob/createObjectURL is unavailable.
 */
export function createHarmonicCqtWorkletUrl() {
  if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const blob = new Blob([HARMONIC_CQT_WORKLET_SRC], { type: 'application/javascript' });
      return URL.createObjectURL(blob);
    } catch {
      // Fall through to data URL fallback
    }
  }
  const b64 = encodeModuleBase64(HARMONIC_CQT_WORKLET_SRC);
  return `data:application/javascript;base64,${b64}`;
}

/**
 * Loads `'sonora-harmonic-cqt'` via inline Blob module URL (with data: base64 fallback
 * for file:// standalone bundles), connects `sourceNode -> node (-> sinkNode)`, and returns
 * `{ node, latch, dispose() }`. Gracefully returns `null` if AudioWorklet is unavailable.
 */
export async function attachHarmonicCqtWorklet(audioCtx, sourceNode, sinkNode = null) {
  if (!audioCtx?.audioWorklet || typeof AudioWorkletNode === 'undefined') {
    return null;
  }

  let blobUrl = '';
  let loaded = false;
  try {
    if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const blob = new Blob([HARMONIC_CQT_WORKLET_SRC], { type: 'application/javascript' });
        blobUrl = URL.createObjectURL(blob);
        await audioCtx.audioWorklet.addModule(blobUrl);
        loaded = true;
      } catch {
        // file:// (null origin) in Chromium rejects blob: worklet modules — try data: URL fallback
      }
    }

    if (!loaded) {
      const b64 = encodeModuleBase64(HARMONIC_CQT_WORKLET_SRC);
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
    const node = new AudioWorkletNode(audioCtx, 'sonora-harmonic-cqt', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
    });
    const latch = new HarmonicCqtLatch();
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
