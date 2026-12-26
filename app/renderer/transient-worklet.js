// Sonora Studio — Inline-Blob Sub-Frame AudioWorklet Transient Detector (2.67ms @ 48kHz)
// Captures inter-frame broadband + 4-band instantaneous peaks & positive energy flux per
// 128-sample Web Audio quantum with zero per-quantum heap allocations, denormal flush,
// and silent-input throttling. Loads via inline Blob module URL with data: base64 fallback
// for file:// standalone builds (zero external fetches).

/**
 * Pure zero-allocation 4-band transient & spectral-flux detector designed to run identically
 * inside an AudioWorkletProcessor (128-sample quanta = 2.67ms @ 48kHz) and in Node unit tests.
 *
 * Bands (unconditionally stable 2-pole cascaded one-pole crossover tree):
 *   0: sub     (< 140 Hz)
 *   1: lowMid  (140 - 900 Hz)
 *   2: highMid (900 - 4200 Hz)
 *   3: air     (> 4200 Hz)
 *
 * Self-contained: intentionally avoids references to outer module bindings so
 * `TransientQuantumDetector.toString()` can be embedded directly into TRANSIENT_WORKLET_SRC.
 */
export class TransientQuantumDetector {
  constructor(sampleRate = 48000) {
    const sr = Number.isFinite(sampleRate) && sampleRate >= 8000 ? Math.min(384000, sampleRate) : 48000;
    this.sampleRate = sr;

    // Bilinear TPT one-pole crossover coefficients: exact unity gain at DC (LP) and Nyquist (HP),
    // unconditionally stable across all sample rates with zero extra state variables.
    const piOverSr = Math.PI / sr;
    const t1 = Math.tan(Math.min(140.0, sr * 0.44) * piOverSr);
    const t2 = Math.tan(Math.min(900.0, sr * 0.44) * piOverSr);
    const t3 = Math.tan(Math.min(4200.0, sr * 0.44) * piOverSr);
    this._gSub = t1 / (1.0 + t1);
    this._gLowMid = t2 / (1.0 + t2);
    this._gHighMid = t3 / (1.0 + t3);

    // 2-pole LP + 2-pole HP state scalars per crossover split (12 floats total, zero heap churn)
    this._s1Lp1 = 0; this._s1Lp2 = 0; this._s1Hp1 = 0; this._s1Hp2 = 0;
    this._s2Lp1 = 0; this._s2Lp2 = 0; this._s2Hp1 = 0; this._s2Hp2 = 0;
    this._s3Lp1 = 0; this._s3Lp2 = 0; this._s3Hp1 = 0; this._s3Hp2 = 0;

    // Previous quantum RMS values for positive energy flux = max(0, rms - prevRms)
    this._prevBroadbandRms = 0;
    this._prevBandRms = new Float32Array(4);

    // Inter-frame high-water accumulators (latched & cleared by consume())
    this.broadbandPeak = 0;
    this.broadbandFlux = 0;
    this.bandPeaks = new Float32Array(4);
    this.bandFlux = new Float32Array(4);
    this.quantumCount = 0;

    // Reusable snapshot backing arrays (zero GC when consume() is called without `out`)
    this._outBandPeaks = new Float32Array(4);
    this._outBandFlux = new Float32Array(4);
    this._snapshot = {
      broadbandPeak: 0,
      broadbandFlux: 0,
      bandPeaks: this._outBandPeaks,
      bandFlux: this._outBandFlux,
      quantumCount: 0,
      active: false,
    };
  }

  reset() {
    this._s1Lp1 = 0; this._s1Lp2 = 0; this._s1Hp1 = 0; this._s1Hp2 = 0;
    this._s2Lp1 = 0; this._s2Lp2 = 0; this._s2Hp1 = 0; this._s2Hp2 = 0;
    this._s3Lp1 = 0; this._s3Lp2 = 0; this._s3Hp1 = 0; this._s3Hp2 = 0;

    this._prevBroadbandRms = 0;
    this._prevBandRms[0] = 0;
    this._prevBandRms[1] = 0;
    this._prevBandRms[2] = 0;
    this._prevBandRms[3] = 0;

    this.broadbandPeak = 0;
    this.broadbandFlux = 0;
    this.bandPeaks[0] = 0; this.bandPeaks[1] = 0; this.bandPeaks[2] = 0; this.bandPeaks[3] = 0;
    this.bandFlux[0] = 0; this.bandFlux[1] = 0; this.bandFlux[2] = 0; this.bandFlux[3] = 0;
    this.quantumCount = 0;

    this._outBandPeaks[0] = 0; this._outBandPeaks[1] = 0; this._outBandPeaks[2] = 0; this._outBandPeaks[3] = 0;
    this._outBandFlux[0] = 0; this._outBandFlux[1] = 0; this._outBandFlux[2] = 0; this._outBandFlux[3] = 0;
    this._snapshot.broadbandPeak = 0;
    this._snapshot.broadbandFlux = 0;
    this._snapshot.quantumCount = 0;
    this._snapshot.active = false;
  }

  /**
   * Processes one audio block (typically 128 samples). Accepts mono `(ch0)` or stereo `(ch0, ch1)`.
   * Zero allocations; sanitizes NaN/Inf and flushes denormals to zero.
   * Returns `true` if block energy exceeded the silence floor.
   */
  processBlock(ch0, ch1 = null) {
    const n = ch0 ? ch0.length : 0;
    if (n <= 0) return false;

    const hasCh1 = Boolean(ch1 && ch1.length >= n);
    const g1 = this._gSub;
    const g2 = this._gLowMid;
    const g3 = this._gHighMid;

    let s1Lp1 = this._s1Lp1, s1Lp2 = this._s1Lp2, s1Hp1 = this._s1Hp1, s1Hp2 = this._s1Hp2;
    let s2Lp1 = this._s2Lp1, s2Lp2 = this._s2Lp2, s2Hp1 = this._s2Hp1, s2Hp2 = this._s2Hp2;
    let s3Lp1 = this._s3Lp1, s3Lp2 = this._s3Lp2, s3Hp1 = this._s3Hp1, s3Hp2 = this._s3Hp2;

    let bbPeak = 0;
    let bbSumSq = 0;
    let p0 = 0, p1 = 0, p2 = 0, p3 = 0;
    let sq0 = 0, sq1 = 0, sq2 = 0, sq3 = 0;

    for (let i = 0; i < n; i++) {
      let l = ch0[i];
      if (!(l === l) || l > 8.0 || l < -8.0) l = 0;
      let x = l;
      let absPeak = l < 0 ? -l : l;

      if (hasCh1) {
        let r = ch1[i];
        if (!(r === r) || r > 8.0 || r < -8.0) r = 0;
        const absR = r < 0 ? -r : r;
        if (absR > absPeak) absPeak = absR;
        x = 0.5 * (l + r);
      }

      if (absPeak > bbPeak) bbPeak = absPeak;
      bbSumSq += x * x;

      // Split 1 @ 140 Hz (TPT bilinear): sub = 2-pole LP(x), rest1 = 2-pole HP(x)
      let v = (x - s1Lp1) * g1;
      const lp1a = v + s1Lp1;
      s1Lp1 = lp1a + v;
      v = (lp1a - s1Lp2) * g1;
      const sub = v + s1Lp2;
      s1Lp2 = sub + v;

      v = (x - s1Hp1) * g1;
      const hp1Lp = v + s1Hp1;
      s1Hp1 = hp1Lp + v;
      const hp1a = x - hp1Lp;
      v = (hp1a - s1Hp2) * g1;
      const hp1bLp = v + s1Hp2;
      s1Hp2 = hp1bLp + v;
      const rest1 = hp1a - hp1bLp;

      // Split 2 @ 900 Hz on rest1: lowMid = 2-pole LP(rest1), rest2 = 2-pole HP(rest1)
      v = (rest1 - s2Lp1) * g2;
      const lp2a = v + s2Lp1;
      s2Lp1 = lp2a + v;
      v = (lp2a - s2Lp2) * g2;
      const lowMid = v + s2Lp2;
      s2Lp2 = lowMid + v;

      v = (rest1 - s2Hp1) * g2;
      const hp2Lp = v + s2Hp1;
      s2Hp1 = hp2Lp + v;
      const hp2a = rest1 - hp2Lp;
      v = (hp2a - s2Hp2) * g2;
      const hp2bLp = v + s2Hp2;
      s2Hp2 = hp2bLp + v;
      const rest2 = hp2a - hp2bLp;

      // Split 3 @ 4200 Hz on rest2: highMid = 2-pole LP(rest2), air = 2-pole HP(rest2)
      v = (rest2 - s3Lp1) * g3;
      const lp3a = v + s3Lp1;
      s3Lp1 = lp3a + v;
      v = (lp3a - s3Lp2) * g3;
      const highMid = v + s3Lp2;
      s3Lp2 = highMid + v;

      v = (rest2 - s3Hp1) * g3;
      const hp3Lp = v + s3Hp1;
      s3Hp1 = hp3Lp + v;
      const hp3a = rest2 - hp3Lp;
      v = (hp3a - s3Hp2) * g3;
      const hp3bLp = v + s3Hp2;
      s3Hp2 = hp3bLp + v;
      const air = hp3a - hp3bLp;

      const a0 = sub < 0 ? -sub : sub;
      const a1 = lowMid < 0 ? -lowMid : lowMid;
      const a2 = highMid < 0 ? -highMid : highMid;
      const a3 = air < 0 ? -air : air;

      if (a0 > p0) p0 = a0;
      if (a1 > p1) p1 = a1;
      if (a2 > p2) p2 = a2;
      if (a3 > p3) p3 = a3;

      sq0 += sub * sub;
      sq1 += lowMid * lowMid;
      sq2 += highMid * highMid;
      sq3 += air * air;
    }

    // Flush subnormal/denormal filter states to zero to protect audio-thread CPU
    const d = 1e-18;
    this._s1Lp1 = (s1Lp1 > -d && s1Lp1 < d) ? 0 : s1Lp1;
    this._s1Lp2 = (s1Lp2 > -d && s1Lp2 < d) ? 0 : s1Lp2;
    this._s1Hp1 = (s1Hp1 > -d && s1Hp1 < d) ? 0 : s1Hp1;
    this._s1Hp2 = (s1Hp2 > -d && s1Hp2 < d) ? 0 : s1Hp2;
    this._s2Lp1 = (s2Lp1 > -d && s2Lp1 < d) ? 0 : s2Lp1;
    this._s2Lp2 = (s2Lp2 > -d && s2Lp2 < d) ? 0 : s2Lp2;
    this._s2Hp1 = (s2Hp1 > -d && s2Hp1 < d) ? 0 : s2Hp1;
    this._s2Hp2 = (s2Hp2 > -d && s2Hp2 < d) ? 0 : s2Hp2;
    this._s3Lp1 = (s3Lp1 > -d && s3Lp1 < d) ? 0 : s3Lp1;
    this._s3Lp2 = (s3Lp2 > -d && s3Lp2 < d) ? 0 : s3Lp2;
    this._s3Hp1 = (s3Hp1 > -d && s3Hp1 < d) ? 0 : s3Hp1;
    this._s3Hp2 = (s3Hp2 > -d && s3Hp2 < d) ? 0 : s3Hp2;

    const invN = 1.0 / n;
    const bbRms = Math.sqrt(bbSumSq * invN);
    const r0 = Math.sqrt(sq0 * invN);
    const r1 = Math.sqrt(sq1 * invN);
    const r2 = Math.sqrt(sq2 * invN);
    const r3 = Math.sqrt(sq3 * invN);

    const bbC = bbPeak > 1.0 ? 1.0 : bbPeak;
    const bbFlux = bbRms > this._prevBroadbandRms ? Math.min(1.0, bbRms - this._prevBroadbandRms) : 0;
    this._prevBroadbandRms = bbRms < 1e-6 ? 0 : bbRms;

    const prevB = this._prevBandRms;
    const f0 = r0 > prevB[0] ? Math.min(1.0, r0 - prevB[0]) : 0;
    const f1 = r1 > prevB[1] ? Math.min(1.0, r1 - prevB[1]) : 0;
    const f2 = r2 > prevB[2] ? Math.min(1.0, r2 - prevB[2]) : 0;
    const f3 = r3 > prevB[3] ? Math.min(1.0, r3 - prevB[3]) : 0;

    prevB[0] = r0 < 1e-6 ? 0 : r0;
    prevB[1] = r1 < 1e-6 ? 0 : r1;
    prevB[2] = r2 < 1e-6 ? 0 : r2;
    prevB[3] = r3 < 1e-6 ? 0 : r3;

    const c0 = p0 > 1.0 ? 1.0 : p0;
    const c1 = p1 > 1.0 ? 1.0 : p1;
    const c2 = p2 > 1.0 ? 1.0 : p2;
    const c3 = p3 > 1.0 ? 1.0 : p3;

    // Sustained digital silence produces zero high-water elevation and zero false activity.
    if (bbC > 1e-5 || bbFlux > 1e-5 || c0 > 1e-5 || c1 > 1e-5 || c2 > 1e-5 || c3 > 1e-5) {
      if (bbC > this.broadbandPeak) this.broadbandPeak = bbC;
      if (bbFlux > this.broadbandFlux) this.broadbandFlux = bbFlux;

      const bp = this.bandPeaks;
      const bf = this.bandFlux;
      if (c0 > bp[0]) bp[0] = c0;
      if (c1 > bp[1]) bp[1] = c1;
      if (c2 > bp[2]) bp[2] = c2;
      if (c3 > bp[3]) bp[3] = c3;
      if (f0 > bf[0]) bf[0] = f0;
      if (f1 > bf[1]) bf[1] = f1;
      if (f2 > bf[2]) bf[2] = f2;
      if (f3 > bf[3]) bf[3] = f3;

      this.quantumCount += 1;
      return true;
    }
    return false;
  }

  /**
   * Latches and resets accumulated inter-frame high-water maxima.
   * When `out` (Float32Array length >= 10) is provided, packs:
   *   [0] broadbandPeak, [1] broadbandFlux,
   *   [2..5] subPeak, lowMidPeak, highMidPeak, airPeak,
   *   [6..9] subFlux, lowMidFlux, highMidFlux, airFlux
   * Otherwise returns a reused zero-allocation snapshot object.
   */
  consume(out = null) {
    const bp = this.bandPeaks;
    const bf = this.bandFlux;

    if (out && out.length >= 10) {
      out[0] = this.broadbandPeak;
      out[1] = this.broadbandFlux;
      out[2] = bp[0];
      out[3] = bp[1];
      out[4] = bp[2];
      out[5] = bp[3];
      out[6] = bf[0];
      out[7] = bf[1];
      out[8] = bf[2];
      out[9] = bf[3];

      this.broadbandPeak = 0;
      this.broadbandFlux = 0;
      bp[0] = 0; bp[1] = 0; bp[2] = 0; bp[3] = 0;
      bf[0] = 0; bf[1] = 0; bf[2] = 0; bf[3] = 0;
      this.quantumCount = 0;
      return out;
    }

    const snap = this._snapshot;
    const outBp = this._outBandPeaks;
    const outBf = this._outBandFlux;

    snap.broadbandPeak = this.broadbandPeak;
    snap.broadbandFlux = this.broadbandFlux;
    outBp[0] = bp[0]; outBp[1] = bp[1]; outBp[2] = bp[2]; outBp[3] = bp[3];
    outBf[0] = bf[0]; outBf[1] = bf[1]; outBf[2] = bf[2]; outBf[3] = bf[3];
    snap.quantumCount = this.quantumCount;
    snap.active = this.quantumCount > 0;

    this.broadbandPeak = 0;
    this.broadbandFlux = 0;
    bp[0] = 0; bp[1] = 0; bp[2] = 0; bp[3] = 0;
    bf[0] = 0; bf[1] = 0; bf[2] = 0; bf[3] = 0;
    this.quantumCount = 0;
    return snap;
  }
}

/**
 * Main-thread zero-allocation high-water latch receiving packed Float32Array(10) messages
 * from `'sonora-transient-worklet'`. Multiple 2.67ms quanta arriving within a single 16.6ms
 * render frame combine via Math.max until `consumeFrame()` latches & clears for the next frame.
 */
export class TransientWorkletLatch {
  constructor() {
    this._acc = new Float32Array(10);
    this._snapBandPeaks = new Float32Array(4);
    this._snapBandFlux = new Float32Array(4);
    this._quantumCount = 0;
    this._enabled = true;
    this._snapshot = {
      broadbandPeak: 0,
      broadbandFlux: 0,
      bandPeaks: this._snapBandPeaks,
      bandFlux: this._snapBandFlux,
      quantumCount: 0,
      active: false,
    };

    // Pre-bound handler avoids creating closures when wired to MessagePort.onmessage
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
      this._acc.fill(0);
      this._quantumCount = 0;
    }
    return this._enabled;
  }

  /**
   * Merges a packed 10-float transient frame into the inter-frame high-water accumulator.
   */
  ingest(packet) {
    if (!this._enabled || !packet || packet.length < 10) return false;
    const acc = this._acc;
    for (let i = 0; i < 10; i++) {
      const raw = packet[i];
      const v = Number.isFinite(raw) ? (raw < 0 ? 0 : (raw > 1 ? 1 : raw)) : 0;
      if (v > acc[i]) acc[i] = v;
    }
    this._quantumCount += 1;
    return true;
  }

  /**
   * Returns a reused snapshot object containing high-water maxima accumulated since the
   * previous call, and clears the internal accumulator for the next render frame.
   */
  consumeFrame() {
    const acc = this._acc;
    const bp = this._snapBandPeaks;
    const bf = this._snapBandFlux;
    const snap = this._snapshot;
    const active = this._enabled && this._quantumCount > 0;

    snap.broadbandPeak = active ? acc[0] : 0;
    snap.broadbandFlux = active ? acc[1] : 0;
    bp[0] = active ? acc[2] : 0;
    bp[1] = active ? acc[3] : 0;
    bp[2] = active ? acc[4] : 0;
    bp[3] = active ? acc[5] : 0;
    bf[0] = active ? acc[6] : 0;
    bf[1] = active ? acc[7] : 0;
    bf[2] = active ? acc[8] : 0;
    bf[3] = active ? acc[9] : 0;
    snap.quantumCount = active ? this._quantumCount : 0;
    snap.active = active;

    acc[0] = 0; acc[1] = 0; acc[2] = 0; acc[3] = 0; acc[4] = 0;
    acc[5] = 0; acc[6] = 0; acc[7] = 0; acc[8] = 0; acc[9] = 0;
    this._quantumCount = 0;
    return snap;
  }

  reset() {
    this._acc.fill(0);
    this._snapBandPeaks.fill(0);
    this._snapBandFlux.fill(0);
    this._quantumCount = 0;
    this._snapshot.broadbandPeak = 0;
    this._snapshot.broadbandFlux = 0;
    this._snapshot.quantumCount = 0;
    this._snapshot.active = false;
  }
}

/**
 * Self-contained ES module string registering `'sonora-transient-worklet'` AudioWorkletProcessor.
 * Zero external imports or fetches. Reuses TransientQuantumDetector directly via serialization.
 */
export const TRANSIENT_WORKLET_SRC = `${TransientQuantumDetector.toString()}

class SonoraTransientWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this._detector = new TransientQuantumDetector(typeof sampleRate === 'number' ? sampleRate : 48000);
    this._out = new Float32Array(10);
    this._enabled = true;
    this._threshold = 1e-4;
    this.port.onmessage = (event) => {
      const msg = event && event.data;
      if (!msg) return;
      if (msg.type === 'enable') {
        this._enabled = Boolean(msg.enabled);
        if (!this._enabled) this._detector.reset();
      } else if (msg.type === 'reset') {
        this._detector.reset();
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs && inputs[0];
    const output = outputs && outputs[0];
    const inLen = input ? input.length : 0;
    const outLen = output ? output.length : 0;

    // Transparent pass-through so sourceNode -> transientNode -> sinkNode preserves audio intact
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

    const active = this._detector.processBlock(input[0], inLen > 1 ? input[1] : null);
    if (!active) return true;

    const out = this._detector.consume(this._out);
    if (out[0] > this._threshold || out[1] > this._threshold) {
      // Structured-clone copies 40 bytes without detaching this._out (zero buffer reallocation)
      this.port.postMessage(out);
    }
    return true;
  }
}

registerProcessor('sonora-transient-worklet', SonoraTransientWorklet);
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
 * Loads `'sonora-transient-worklet'` via inline Blob module URL (with data: base64 fallback
 * for file:// standalone bundles), connects `sourceNode -> node -> sinkNode`, and returns
 * `{ node, latch, dispose() }`. Gracefully returns `null` when AudioWorklet is unsupported
 * or blocked by host policy.
 */
export async function attachTransientWorklet(audioCtx, sourceNode, sinkNode) {
  if (!audioCtx?.audioWorklet || typeof AudioWorkletNode === 'undefined') {
    return null;
  }

  let blobUrl = '';
  let loaded = false;
  try {
    if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const blob = new Blob([TRANSIENT_WORKLET_SRC], { type: 'application/javascript' });
        blobUrl = URL.createObjectURL(blob);
        await audioCtx.audioWorklet.addModule(blobUrl);
        loaded = true;
      } catch {
        // file:// (null origin) in Chromium rejects blob: worklet modules — try data: URL fallback
      }
    }

    if (!loaded) {
      const b64 = encodeModuleBase64(TRANSIENT_WORKLET_SRC);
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
    const node = new AudioWorkletNode(audioCtx, 'sonora-transient-worklet', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
    });
    const latch = new TransientWorkletLatch();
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
