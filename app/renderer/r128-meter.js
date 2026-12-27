// Sonora — Zero-Allocation ITU-R BS.1770-4 / EBU R128 Loudness & True-Peak Meter
// Features:
//   - Exact BS.1770-4 K-weighting 2-biquad Float64 Direct Form II Transposed cascade
//   - 100 ms sub-blocks, 400 ms Momentary (lufsM), 3.0 s Short-Term (lufsS)
//   - Dual-gated Integrated (lufsI: -70 LUFS abs / -10 LU rel) & LRA (-70 abs / -20 rel, 10..95 pct)
//   - 4x oversampled True Peak (dBTP) via BS.1770-4 Annex 2 4-phase 12-tap polyphase FIR
//   - Stereo phase correlation (300 ms exp window), smoothed crest factor, and 120-slot radar ring

const LU_BINS = 1000; // -70 .. +30 LUFS at 0.1 LU resolution
const LU_MIN = -70;
const RADAR_LEN = 120;

// 4-phase x 12-tap quarter-sample (0, 0.25, 0.5, 0.75) Kaiser-windowed sinc polyphase FIR
// (48 taps total, DC-normalized to exact 1.0 per phase, accurate to ~0.01 dBTP on fs/4 ISP).
function _besselI0(x) {
  let sum = 1.0;
  let term = 1.0;
  const y = x * x * 0.25;
  for (let k = 1; k < 25; k++) {
    term *= y / (k * k);
    sum += term;
    if (term < 1e-12 * sum) break;
  }
  return sum;
}

function _buildPolyphasePhase(frac) {
  const taps = 12;
  const beta = 5.0;
  const fc = 0.98;
  const invI0 = 1.0 / _besselI0(beta);
  const center = 5.5;
  const out = new Float64Array(taps);
  let sum = 0.0;
  for (let k = 0; k < taps; k++) {
    const t = (k - center) - frac;
    const x = t * fc;
    const sinc = Math.abs(x) < 1e-12 ? 1.0 : Math.sin(Math.PI * x) / (Math.PI * x);
    const u = Math.max(-1.0, Math.min(1.0, t / 6.0));
    const win = _besselI0(beta * Math.sqrt(Math.max(0.0, 1.0 - u * u))) * invI0;
    const v = fc * sinc * win;
    out[k] = v;
    sum += v;
  }
  const invSum = 1.0 / sum;
  for (let k = 0; k < taps; k++) out[k] *= invSum;
  return out;
}

const TP_PHASE_0 = _buildPolyphasePhase(0.0);
const TP_PHASE_1 = _buildPolyphasePhase(0.25);
const TP_PHASE_2 = _buildPolyphasePhase(0.5);
const TP_PHASE_3 = _buildPolyphasePhase(0.75);

function luToBin(lu) {
  const b = Math.floor((lu - LU_MIN) * 10);
  return b < 0 ? 0 : (b >= LU_BINS ? LU_BINS - 1 : b);
}

function msToLu(ms) {
  return ms > 1e-12 ? -0.691 + 10 * Math.log10(ms) : -120;
}

function linToDb(lin) {
  return lin > 1e-6 ? 20 * Math.log10(lin) : -120;
}

export class R128LoudnessMeter {
  constructor(sampleRate = 48000) {
    const raw = Number(sampleRate);
    const fs = Number.isFinite(raw) ? Math.max(8000, Math.min(384000, raw)) : 48000;
    this.sampleRate = fs;

    // Exact BS.1770-4 K-weighting stage 1 (pre-filter high-shelf) & stage 2 (RLB high-pass)
    {
      const f0 = 1681.974450955533;
      const G = 3.999843853973347;
      const Q = 0.7071752369554196;
      const K = Math.tan((Math.PI * f0) / fs);
      const Vh = Math.pow(10, G / 20);
      const Vb = Math.pow(Vh, 0.4996667741545416);
      const a0 = 1 + K / Q + K * K;
      this.s1 = new Float64Array([
        (Vh + (Vb * K) / Q + K * K) / a0,
        (2 * (K * K - Vh)) / a0,
        (Vh - (Vb * K) / Q + K * K) / a0,
        (2 * (K * K - 1)) / a0,
        (1 - K / Q + K * K) / a0,
      ]);
    }
    {
      const f0 = 38.13547087602444;
      const Q = 0.5003270373238773;
      const K = Math.tan((Math.PI * f0) / fs);
      const a0 = 1 + K / Q + K * K;
      this.s2 = new Float64Array([
        1.0,
        -2.0,
        1.0,
        (2 * (K * K - 1)) / a0,
        (1 - K / Q + K * K) / a0,
      ]);
    }

    // Float64 DF2T filter states: [L_s1_z1, L_s1_z2, L_s2_z1, L_s2_z2, R_s1_z1, ...]
    this.kz = new Float64Array(8);

    // 100 ms sub-block ring (30 slots = 3.0 s)
    this.blockLen = Math.max(16, Math.round(fs / 10));
    this.ring = new Float64Array(30);
    this.iCnt = new Uint32Array(LU_BINS);
    this.iSum = new Float64Array(LU_BINS);
    this.sCnt = new Uint32Array(LU_BINS);
    this.sSum = new Float64Array(LU_BINS);

    // 12-tap circular history per channel for 4x polyphase FIR True Peak
    this._tpHistL = new Float64Array(12);
    this._tpHistR = new Float64Array(12);
    this._tpIdx = 0;

    // 300 ms exponential phase correlation window
    this._corrCoeff = 1 - Math.exp(-1 / (fs * 0.300));
    this._cLL = 0;
    this._cRR = 0;
    this._cLR = 0;

    // Rolling 120-entry momentary loudness radar ring (12 s @ 10 Hz)
    this.radarRing = new Float32Array(RADAR_LEN);
    this.radarCursor = 0;

    // Pre-allocated reused snapshot object
    this._snapshot = {
      lufsM: -120,
      lufsS: -120,
      lufsI: -120,
      lra: 0,
      truePeakDb: -120,
      maxTruePeakDb: -120,
      correlation: 0,
      crestDb: 0,
      plr: 0,
      radarRing: this.radarRing,
      radarCursor: 0,
    };

    this.reset();
  }

  reset() {
    this.kz.fill(0);
    this.ring.fill(0);
    this.ringIdx = 0;
    this.ringFill = 0;
    this.blockAcc = 0;
    this.blockN = 0;
    this.blocksSinceStat = 0;

    this.iCnt.fill(0);
    this.iSum.fill(0);
    this.sCnt.fill(0);
    this.sSum.fill(0);
    this.absSumI = 0;
    this.absCntI = 0;
    this.absSumS = 0;
    this.absCntS = 0;

    this._tpHistL.fill(0);
    this._tpHistR.fill(0);
    this._tpIdx = 0;

    this._cLL = 0;
    this._cRR = 0;
    this._cLR = 0;

    this.lufsM = -120;
    this.lufsS = -120;
    this.lufsI = -120;
    this.lra = 0;
    this.truePeakDb = -120;
    this.maxTruePeakDb = -120;
    this.correlation = 0;
    this.crestDb = 0;
    this._hasCrest = false;

    this.radarRing.fill(-120);
    this.radarCursor = 0;
    this._syncSnapshot();
  }

  _pushSubBlock(ms) {
    this.ring[this.ringIdx] = ms;
    this.ringIdx = (this.ringIdx + 1) % 30;
    if (this.ringFill < 30) this.ringFill++;

    let sumM = 0;
    let sumS = 0;
    for (let k = 0; k < this.ringFill; k++) {
      const idx = (this.ringIdx - 1 - k + 30) % 30;
      const v = this.ring[idx];
      if (k < 4) sumM += v;
      sumS += v;
    }

    const mMs = sumM / Math.min(4, this.ringFill);
    const sMs = sumS / this.ringFill;
    this.lufsM = msToLu(mMs);
    this.lufsS = msToLu(sMs);

    // Push into 120-slot loudness radar ring
    this.radarRing[this.radarCursor] = this.lufsM;
    this.radarCursor = (this.radarCursor + 1) % RADAR_LEN;

    // Integrated: 400 ms overlapping blocks, -70 LUFS absolute gate
    if (this.ringFill >= 4 && this.lufsM > LU_MIN) {
      const bi = luToBin(this.lufsM);
      this.iCnt[bi]++;
      this.iSum[bi] += mMs;
      this.absSumI += mMs;
      this.absCntI++;
    }

    // LRA: 3.0 s short-term values at 10 Hz, -70 LUFS absolute gate
    if (this.ringFill >= 30 && this.lufsS > LU_MIN) {
      const bs = luToBin(this.lufsS);
      this.sCnt[bs]++;
      this.sSum[bs] += sMs;
      this.absSumS += sMs;
      this.absCntS++;
    }

    if (++this.blocksSinceStat >= 5) {
      this.blocksSinceStat = 0;
      this._computeGated();
    }
  }

  _computeGated() {
    if (this.absCntI > 0) {
      const rel = msToLu(this.absSumI / this.absCntI) - 10;
      const start = luToBin(rel);
      let sum = 0;
      let cnt = 0;
      for (let b = start; b < LU_BINS; b++) {
        sum += this.iSum[b];
        cnt += this.iCnt[b];
      }
      this.lufsI = cnt > 0 ? msToLu(sum / cnt) : -120;
    }

    if (this.absCntS > 0) {
      const rel = msToLu(this.absSumS / this.absCntS) - 20;
      const start = luToBin(rel);
      let total = 0;
      for (let b = start; b < LU_BINS; b++) total += this.sCnt[b];
      if (total > 1) {
        const lo = total * 0.10;
        const hi = total * 0.95;
        let run = 0;
        let pLo = -1;
        let pHi = -1;
        for (let b = start; b < LU_BINS; b++) {
          run += this.sCnt[b];
          if (pLo < 0 && run > lo) pLo = b;
          if (pHi < 0 && run > hi) {
            pHi = b;
            break;
          }
        }
        this.lra = pLo >= 0 && pHi >= 0 ? (pHi - pLo) / 10 : 0;
      }
    }
  }

  /**
   * Process a stereo audio block with zero allocations.
   * Accepts optional [startIdx, endIdx) slice bounds to avoid creating subarray views.
   */
  process(chL, chR = null, startIdx = 0, endIdx = -1) {
    if (!chL) return this._snapshot;
    const totalLen = chL.length;
    const sIdx = startIdx > 0 ? (startIdx < totalLen ? startIdx : totalLen) : 0;
    const eIdx = endIdx >= 0 ? (endIdx < totalLen ? endIdx : totalLen) : totalLen;
    const count = eIdx - sIdx;
    if (count <= 0) return this._snapshot;

    const srcR = chR && chR.length >= eIdx ? chR : chL;
    const s1 = this.s1;
    const s2 = this.s2;
    const kz = this.kz;
    const histL = this._tpHistL;
    const histR = this._tpHistR;
    const p0 = TP_PHASE_0;
    const p1 = TP_PHASE_1;
    const p2 = TP_PHASE_2;
    const p3 = TP_PHASE_3;
    const corrA = this._corrCoeff;

    let lS1Z1 = kz[0];
    let lS1Z2 = kz[1];
    let lS2Z1 = kz[2];
    let lS2Z2 = kz[3];
    let rS1Z1 = kz[4];
    let rS1Z2 = kz[5];
    let rS2Z1 = kz[6];
    let rS2Z2 = kz[7];

    const s1b0 = s1[0];
    const s1b1 = s1[1];
    const s1b2 = s1[2];
    const s1a1 = s1[3];
    const s1a2 = s1[4];
    const s2a1 = s2[3];
    const s2a2 = s2[4];

    let tpIdx = this._tpIdx;
    let cLL = this._cLL;
    let cRR = this._cRR;
    let cLR = this._cLR;
    let blockTp = 0;
    let blockSqSum = 0;
    let blockAcc = this.blockAcc;
    let blockN = this.blockN;
    const blockLen = this.blockLen;

    for (let i = sIdx; i < eIdx; i++) {
      let l = chL[i];
      let r = srcR[i];
      if (!Number.isFinite(l)) l = 0;
      if (!Number.isFinite(r)) r = 0;

      // BS.1770-4 K-weighting (DF2T 2-biquad cascade, L & R summed with unit weights)
      const ls = s1b0 * l + lS1Z1;
      lS1Z1 = s1b1 * l - s1a1 * ls + lS1Z2;
      lS1Z2 = s1b2 * l - s1a2 * ls;
      const lk = ls + lS2Z1;
      lS2Z1 = -2.0 * ls - s2a1 * lk + lS2Z2;
      lS2Z2 = ls - s2a2 * lk;

      const rs = s1b0 * r + rS1Z1;
      rS1Z1 = s1b1 * r - s1a1 * rs + rS1Z2;
      rS1Z2 = s1b2 * r - s1a2 * rs;
      const rk = rs + rS2Z1;
      rS2Z1 = -2.0 * rs - s2a1 * rk + rS2Z2;
      rS2Z2 = rs - s2a2 * rk;

      blockAcc += lk * lk + rk * rk;
      blockN++;
      if (blockN >= blockLen) {
        this._pushSubBlock(blockAcc / blockN);
        blockAcc = 0;
        blockN = 0;
      }

      // Unweighted stereo RMS energy + 300 ms exponential phase correlation
      const ll = l * l;
      const rr = r * r;
      blockSqSum += ll + rr;
      cLL += (ll - cLL) * corrA;
      cRR += (rr - cRR) * corrA;
      cLR += (l * r - cLR) * corrA;

      // 4x oversampled True Peak via 4-phase 12-tap polyphase FIR
      histL[tpIdx] = l;
      histR[tpIdx] = r;

      let l0 = 0;
      let l1 = 0;
      let l2 = 0;
      let l3 = 0;
      let r0 = 0;
      let r1 = 0;
      let r2 = 0;
      let r3 = 0;
      for (let t = 0; t < 12; t++) {
        let hPos = tpIdx - t;
        if (hPos < 0) hPos += 12;
        const sl = histL[hPos];
        const sr = histR[hPos];
        const c0 = p0[t];
        const c1 = p1[t];
        const c2 = p2[t];
        const c3 = p3[t];
        l0 += sl * c0;
        l1 += sl * c1;
        l2 += sl * c2;
        l3 += sl * c3;
        r0 += sr * c0;
        r1 += sr * c1;
        r2 += sr * c2;
        r3 += sr * c3;
      }

      const al0 = l0 < 0 ? -l0 : l0;
      const al1 = l1 < 0 ? -l1 : l1;
      const al2 = l2 < 0 ? -l2 : l2;
      const al3 = l3 < 0 ? -l3 : l3;
      const ar0 = r0 < 0 ? -r0 : r0;
      const ar1 = r1 < 0 ? -r1 : r1;
      const ar2 = r2 < 0 ? -r2 : r2;
      const ar3 = r3 < 0 ? -r3 : r3;
      if (al0 > blockTp) blockTp = al0;
      if (al1 > blockTp) blockTp = al1;
      if (al2 > blockTp) blockTp = al2;
      if (al3 > blockTp) blockTp = al3;
      if (ar0 > blockTp) blockTp = ar0;
      if (ar1 > blockTp) blockTp = ar1;
      if (ar2 > blockTp) blockTp = ar2;
      if (ar3 > blockTp) blockTp = ar3;

      const alRaw = l < 0 ? -l : l;
      const arRaw = r < 0 ? -r : r;
      if (alRaw > blockTp) blockTp = alRaw;
      if (arRaw > blockTp) blockTp = arRaw;

      tpIdx++;
      if (tpIdx >= 12) tpIdx = 0;
    }

    // Flush subnormal states on silence
    kz[0] = Math.abs(lS1Z1) < 1e-24 ? 0 : lS1Z1;
    kz[1] = Math.abs(lS1Z2) < 1e-24 ? 0 : lS1Z2;
    kz[2] = Math.abs(lS2Z1) < 1e-24 ? 0 : lS2Z1;
    kz[3] = Math.abs(lS2Z2) < 1e-24 ? 0 : lS2Z2;
    kz[4] = Math.abs(rS1Z1) < 1e-24 ? 0 : rS1Z1;
    kz[5] = Math.abs(rS1Z2) < 1e-24 ? 0 : rS1Z2;
    kz[6] = Math.abs(rS2Z1) < 1e-24 ? 0 : rS2Z1;
    kz[7] = Math.abs(rS2Z2) < 1e-24 ? 0 : rS2Z2;

    this._tpIdx = tpIdx;
    this._cLL = cLL < 1e-24 ? 0 : cLL;
    this._cRR = cRR < 1e-24 ? 0 : cRR;
    this._cLR = Math.abs(cLR) < 1e-24 ? 0 : cLR;
    this.blockAcc = blockAcc;
    this.blockN = blockN;

    // True peak (block & session max) in dBTP
    const tpDb = linToDb(blockTp);
    this.truePeakDb = tpDb;
    if (tpDb > this.maxTruePeakDb) {
      this.maxTruePeakDb = tpDb;
    }

    // Stereo phase correlation [-1, +1] (0 on silence, zero NaN)
    const corrDenom = Math.sqrt(this._cLL * this._cRR);
    if (corrDenom > 1e-9 && Number.isFinite(corrDenom)) {
      const c = this._cLR / corrDenom;
      this.correlation = c < -1 ? -1 : (c > 1 ? 1 : c);
    } else {
      this.correlation = 0;
    }

    // Crest factor (blockTruePeakDb - blockRmsDb, smoothed)
    const blockRmsLin = Math.sqrt(blockSqSum / (2 * count));
    if (blockRmsLin > 1e-5 && blockTp > 1e-5) {
      const blockRmsDb = linToDb(blockRmsLin);
      const rawCrest = Math.max(0, tpDb - blockRmsDb);
      if (!this._hasCrest) {
        this.crestDb = rawCrest;
        this._hasCrest = true;
      } else {
        const crestAlpha = 1 - Math.exp(-count / (this.sampleRate * 0.15));
        this.crestDb += (rawCrest - this.crestDb) * crestAlpha;
      }
    } else if (this._hasCrest) {
      const crestDecay = Math.exp(-count / (this.sampleRate * 0.25));
      this.crestDb *= crestDecay;
      if (this.crestDb < 0.01) {
        this.crestDb = 0;
        this._hasCrest = false;
      }
    }

    return this._syncSnapshot();
  }

  _syncSnapshot() {
    const s = this._snapshot;
    s.lufsM = this.lufsM;
    s.lufsS = this.lufsS;
    s.lufsI = this.lufsI;
    s.lra = this.lra;
    s.truePeakDb = this.truePeakDb;
    s.maxTruePeakDb = this.maxTruePeakDb;
    s.correlation = this.correlation;
    s.crestDb = this.crestDb;
    s.plr = (this.maxTruePeakDb > -80 && this.lufsI > -70)
      ? Math.max(0, this.maxTruePeakDb - this.lufsI)
      : 0;
    s.radarCursor = this.radarCursor;
    return s;
  }

  getSnapshot() {
    // Recompute gated stats on demand if a caller inspects early before 5 sub-blocks pass
    if (this.absCntI > 0 && this.lufsI <= -119) {
      this._computeGated();
    }
    return this._syncSnapshot();
  }
}
