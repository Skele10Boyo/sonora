// Sonora — Universal Dynamics, Sensitivity & Motion Tuning Engine
// Conditions audio FFT spectra (specSmooth, specFloat, specPeaks, freqMain, freqL, freqR),
// waveform samples (timeL, timeR), band energies (bass, mid, high, rmsLin, rmsL, rmsR),
// and animation dt at the shared engine choke point so EVERY visualizer (2D Canvas,
// Hardware Decks, Mastering EQs, WebGL 3D Worlds, AudioMotion, and Ambient Chromatic Orbs)
// responds with user-tunable activity, peak punch, range of motion, and speed.
// Zero per-frame allocations; persists settings to localStorage.

import { SONORA_STORAGE_KEYS } from './storage-keys.js';

const STORAGE_KEY = SONORA_STORAGE_KEYS.DYNAMICS_TUNER;
const LEGACY_STORAGE_KEY = SONORA_STORAGE_KEYS.LEGACY_DYNAMICS_TUNER;

export const DYNAMICS_PRESETS = {
  balanced: {
    name: 'Balanced Alive',
    sensitivity: 1.45,
    gamma: 0.76,
    rangeScale: 1.18,
    motionSpeed: 1.15,
    smoothing: 0.42,
    noiseFloor: 0.0,
    bassBoost: 1.25,
    midBoost: 1.15,
    highBoost: 1.25,
  },
  punchy: {
    name: 'Punchy Club',
    sensitivity: 2.05,
    gamma: 0.65,
    rangeScale: 1.42,
    motionSpeed: 1.45,
    smoothing: 0.28,
    noiseFloor: 0.03,
    bassBoost: 1.75,
    midBoost: 1.25,
    highBoost: 1.42,
  },
  hyper: {
    name: 'Hyper-Reactive',
    sensitivity: 2.85,
    gamma: 0.54,
    rangeScale: 1.75,
    motionSpeed: 1.85,
    smoothing: 0.16,
    noiseFloor: 0.02,
    bassBoost: 2.15,
    midBoost: 1.65,
    highBoost: 1.88,
  },
  chill: {
    name: 'Chill Ambient',
    sensitivity: 1.15,
    gamma: 0.88,
    rangeScale: 0.96,
    motionSpeed: 0.68,
    smoothing: 0.72,
    noiseFloor: 0.0,
    bassBoost: 1.05,
    midBoost: 1.0,
    highBoost: 0.96,
  },
  linear: {
    name: 'Studio Linear (1:1)',
    sensitivity: 1.0,
    gamma: 1.0,
    rangeScale: 1.0,
    motionSpeed: 1.0,
    smoothing: 0.0,
    noiseFloor: 0.0,
    bassBoost: 1.0,
    midBoost: 1.0,
    highBoost: 1.0,
  },
};

export class DynamicsTuner {
  constructor() {
    this.params = { ...DYNAMICS_PRESETS.balanced };
    this._load();

    // Pre-allocated conditioned typed arrays matching SonoraAudioEngine telemetry (zero per-frame GC)
    this._specLen = 1024;
    this._specSmoothOut = new Float32Array(1024);
    this._specFloatOut = new Float32Array(1024);
    this._specPeaksOut = new Float32Array(1024);
    this._smoothEnv = new Float32Array(1024);
    this._freqMainOut = new Uint8Array(1024);
    this._freqLOut = new Uint8Array(1024);
    this._freqROut = new Uint8Array(1024);

    this._timeLen = 1024;
    this._timeLOut = new Float32Array(1024);
    this._timeROut = new Float32Array(1024);

    this._proxy = {};
    this._listeners = [];
    this.liveEnergy = 0;
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const k of Object.keys(DYNAMICS_PRESETS.balanced)) {
            if (k !== 'name' && typeof parsed[k] === 'number' && Number.isFinite(parsed[k])) {
              this.params[k] = parsed[k];
            }
          }
        }
      }
    } catch { /* ignore storage errors */ }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.params));
    } catch { /* ignore */ }
  }

  onChange(fn) {
    if (typeof fn === 'function') this._listeners.push(fn);
  }

  _notify() {
    for (let i = 0; i < this._listeners.length; i++) {
      this._listeners[i](this.params);
    }
  }

  setParam(key, val) {
    if (key in this.params && key !== 'name') {
      const num = Number(val);
      if (Number.isFinite(num)) {
        this.params[key] = num;
        this.save();
        this._notify();
      }
    }
  }

  applyPreset(presetKey) {
    const p = DYNAMICS_PRESETS[presetKey];
    if (!p) return;
    Object.assign(this.params, p);
    this.save();
    this._notify();
  }

  _ensureSpecBuffers(n) {
    if (this._specLen === n) return;
    this._specLen = n;
    this._specSmoothOut = new Float32Array(n);
    this._specFloatOut = new Float32Array(n);
    this._specPeaksOut = new Float32Array(n);
    this._smoothEnv = new Float32Array(n);
    this._freqMainOut = new Uint8Array(n);
    this._freqLOut = new Uint8Array(n);
    this._freqROut = new Uint8Array(n);
  }

  _ensureTimeBuffers(n) {
    if (this._timeLen === n) return;
    this._timeLen = n;
    this._timeLOut = new Float32Array(n);
    this._timeROut = new Float32Array(n);
  }

  /**
   * Conditions audio `data` and `dt` into pre-allocated proxy buffers without mutating
   * raw `audio._telemetry` (preserving calibrated Console BS.1770-4 / True Peak metering).
   * Returns { data: conditionedData, dt: scaledDt }.
   */
  process(data, dt) {
    const p = this.params;
    const rawDt = dt > 0.0004 && dt < 0.1 ? dt : 0.01667;
    const scaledDt = Math.min(0.08, Math.max(0.0004, rawDt * p.motionSpeed));
    if (!data) return { data, dt: scaledDt };
    if (data._isTuned) return { data, dt: scaledDt };

    const srcSpec = data.specSmooth || data.specFloat;
    const srcRawFloat = data.specFloat || srcSpec;
    const srcPeaks = data.specPeaks;
    const srcFreqMain = data.freqMain;
    const srcFreqL = data.freqL;
    const srcFreqR = data.freqR;

    const n = srcSpec ? srcSpec.length : (srcFreqMain ? srcFreqMain.length : 0);
    const sens = p.sensitivity * p.rangeScale;
    const gamma = p.gamma;
    const floor = p.noiseFloor;
    const invFloor = floor < 0.95 ? 1 / (1 - floor) : 1;
    const sm = Math.min(0.92, Math.max(0, p.smoothing));
    const atk = 1 - sm * 0.58;
    const rel = 1 - sm * 0.86;
    const isLinear = Math.abs(sens - 1) < 0.005
      && Math.abs(gamma - 1) < 0.005
      && floor < 0.001
      && sm < 0.01
      && Math.abs(p.bassBoost - 1) < 0.005
      && Math.abs(p.midBoost - 1) < 0.005
      && Math.abs(p.highBoost - 1) < 0.005;

    // Shallow-copy all telemetry properties into pre-allocated proxy
    const out = this._proxy;
    for (const k in data) out[k] = data[k];
    out._isTuned = true;

    if (n > 0) {
      this._ensureSpecBuffers(n);
      const lowEnd = Math.max(1, (n * 0.09) | 0);
      const midEnd = Math.max(lowEnd + 1, (n * 0.38) | 0);
      const invN = 1 / n;
      const inv255 = 1 / 255;
      let sum = 0;

      for (let i = 0; i < n; i++) {
        let v = srcSpec ? srcSpec[i] : srcFreqMain[i] * inv255;
        let vRaw = srcRawFloat ? srcRawFloat[i] : v;
        let vPk = srcPeaks ? srcPeaks[i] : v;

        if (!isLinear) {
          const bandGain = i < lowEnd ? p.bassBoost : i < midEnd ? p.midBoost : p.highBoost;
          // Perceptual spectral tilt compensation (+0..38% across upper harmonics)
          const tilt = 1.0 + i * invN * 0.38;
          const totalGain = sens * bandGain * tilt;

          if (v <= floor) {
            v = 0;
          } else {
            v = (v - floor) * invFloor;
            if (gamma !== 1.0) v = Math.pow(v, gamma);
            v *= totalGain;
            if (v > 0.82) v = 0.82 + 0.18 * Math.tanh((v - 0.82) * 2.4);
          }

          if (vRaw <= floor) {
            vRaw = 0;
          } else {
            vRaw = (vRaw - floor) * invFloor;
            if (gamma !== 1.0) vRaw = Math.pow(vRaw, gamma);
            vRaw *= totalGain;
            if (vRaw > 0.82) vRaw = 0.82 + 0.18 * Math.tanh((vRaw - 0.82) * 2.4);
          }

          if (vPk <= floor) {
            vPk = 0;
          } else {
            vPk = (vPk - floor) * invFloor;
            if (gamma !== 1.0) vPk = Math.pow(vPk, gamma);
            vPk *= totalGain;
            if (vPk > 0.85) vPk = 0.85 + 0.15 * Math.tanh((vPk - 0.85) * 2.4);
          }

          const prev = this._smoothEnv[i];
          const next = v > prev ? prev + (v - prev) * atk : prev + (v - prev) * rel;
          this._smoothEnv[i] = next < 0.001 ? 0 : next;
          v = this._smoothEnv[i];
        }

        this._specSmoothOut[i] = v;
        this._specFloatOut[i] = vRaw;
        this._specPeaksOut[i] = Math.max(v, vPk);
        this._freqMainOut[i] = Math.min(255, (v * 255 + 0.5) | 0);
        sum += v;

        if (srcFreqL && srcFreqR) {
          if (isLinear) {
            this._freqLOut[i] = srcFreqL[i];
            this._freqROut[i] = srcFreqR[i];
          } else {
            const bandGain = i < lowEnd ? p.bassBoost : i < midEnd ? p.midBoost : p.highBoost;
            const tilt = 1.0 + i * invN * 0.38;
            const totalGain = sens * bandGain * tilt;
            let l = srcFreqL[i] * inv255;
            let r = srcFreqR[i] * inv255;
            l = l <= floor ? 0 : Math.min(1, Math.pow((l - floor) * invFloor, gamma) * totalGain);
            r = r <= floor ? 0 : Math.min(1, Math.pow((r - floor) * invFloor, gamma) * totalGain);
            this._freqLOut[i] = Math.min(255, (l * 255 + 0.5) | 0);
            this._freqROut[i] = Math.min(255, (r * 255 + 0.5) | 0);
          }
        }
      }

      out.specSmooth = this._specSmoothOut;
      out.specFloat = this._specFloatOut;
      out.specPeaks = this._specPeaksOut;
      out.freqMain = this._freqMainOut;
      if (srcFreqL) out.freqL = this._freqLOut;
      if (srcFreqR) out.freqR = this._freqROut;
      // Compatibility aliases for suites expecting .bins / .binsFloat
      out.bins = this._freqMainOut;
      out.binsFloat = this._specSmoothOut;
      this.liveEnergy = Math.min(1, (sum / n) * 2.8);
    }

    // Condition waveform buffers for oscilloscopes, vectorscopes, and goniometers
    const tL = data.timeL;
    const tR = data.timeR;
    if (tL && tL.length > 0) {
      const tn = tL.length;
      this._ensureTimeBuffers(tn);
      const waveGain = Math.min(2.6, Math.max(0.25, sens));
      if (Math.abs(waveGain - 1) < 0.01) {
        this._timeLOut.set(tL);
        if (tR) this._timeROut.set(tR);
      } else {
        for (let i = 0; i < tn; i++) {
          const sl = tL[i] * waveGain;
          this._timeLOut[i] = sl > 1 || sl < -1 ? Math.tanh(sl) : sl;
          if (tR) {
            const sr = tR[i] * waveGain;
            this._timeROut[i] = sr > 1 || sr < -1 ? Math.tanh(sr) : sr;
          }
        }
      }
      out.timeL = this._timeLOut;
      if (tR) out.timeR = this._timeROut;
    }

    // Condition scalar energy metrics (with gentle floor gate check so silence stays clean zero)
    const active = (data.rmsLin || 0) > 0.00012;
    if (!active) {
      out.bass = 0;
      out.mid = 0;
      out.high = 0;
      out.rmsLin = 0;
      out.rmsL = 0;
      out.rmsR = 0;
      this.liveEnergy *= Math.exp(-rawDt * 8);
    } else if (!isLinear) {
      const sGain = sens;
      if (typeof data.bass === 'number') {
        out.bass = Math.min(1, Math.pow(Math.max(0, data.bass), gamma) * sGain * p.bassBoost);
      }
      if (typeof data.mid === 'number') {
        out.mid = Math.min(1, Math.pow(Math.max(0, data.mid), gamma) * sGain * p.midBoost);
      }
      if (typeof data.high === 'number') {
        out.high = Math.min(1, Math.pow(Math.max(0, data.high), gamma) * sGain * p.highBoost);
      }
      if (typeof data.rmsLin === 'number') {
        out.rmsLin = Math.min(1, Math.pow(Math.max(0, data.rmsLin), Math.max(0.65, gamma)) * sGain);
        this.liveEnergy = Math.max(this.liveEnergy, Math.min(1, out.rmsLin * 2.5));
      }
      if (typeof data.rmsL === 'number') {
        out.rmsL = Math.min(1, Math.pow(Math.max(0, data.rmsL), Math.max(0.65, gamma)) * sGain);
      }
      if (typeof data.rmsR === 'number') {
        out.rmsR = Math.min(1, Math.pow(Math.max(0, data.rmsR), Math.max(0.65, gamma)) * sGain);
      }
    } else if (typeof data.rmsLin === 'number') {
      this.liveEnergy = Math.max(this.liveEnergy, Math.min(1, data.rmsLin * 3.0));
    }

    return { data: out, dt: scaledDt };
  }
}

export const dynamicsTuner = new DynamicsTuner();

const _logBandLutCache = new Map();

function _getLogBandLut(N, nBins, sr, minHz, maxHz) {
  const key = `${N}:${nBins}:${sr}:${minHz}:${maxHz}`;
  let lut = _logBandLutCache.get(key);
  if (lut) return lut;
  if (_logBandLutCache.size > 48) _logBandLutCache.clear();

  const b0Arr = new Int32Array(N);
  const b1Arr = new Int32Array(N);
  const binHz = (sr * 0.5) / Math.max(1, nBins);
  const minLog = Math.log10(Math.max(10, minHz));
  const maxLog = Math.log10(Math.max(minHz + 10, maxHz));
  const spanLog = maxLog - minLog;
  for (let i = 0; i < N; i++) {
    const f0 = Math.pow(10, minLog + (i / N) * spanLog);
    const f1 = Math.pow(10, minLog + ((i + 1) / N) * spanLog);
    const b0 = Math.min(nBins - 1, Math.max(1, (f0 / binHz) | 0));
    const b1 = Math.min(nBins - 1, Math.max(b0, (f1 / binHz) | 0));
    b0Arr[i] = b0;
    b1Arr[i] = b1;
  }
  lut = { b0Arr, b1Arr };
  _logBandLutCache.set(key, lut);
  return lut;
}

/**
 * Shared zero-allocation logarithmic multi-band extractor with fast attack, smooth release,
 * perceptual tilt, soft-knee lift, and gravity peak-hold.
 * Accepts either full telemetry `data` OR a bare Float32Array spectrum.
 */
export function extractLogBands(dataOrSpec, bandsOut, peaksOut = null, dt = 0.01667, opts = {}) {
  const safeDt = dt > 0.0004 && dt < 0.1 ? dt : 0.01667;
  const N = bandsOut ? bandsOut.length : 0;
  if (!N) return { bass: 0, mid: 0, high: 0, energy: 0, peak: 0, active: false };

  const isArray = ArrayBuffer.isView(dataOrSpec) || Array.isArray(dataOrSpec);
  const sFloat = isArray
    ? dataOrSpec
    : (dataOrSpec?.specSmooth || dataOrSpec?.binsFloat || dataOrSpec?.specFloat || null);
  const fMain = isArray ? null : (dataOrSpec?.freqMain || dataOrSpec?.bins || null);
  const sr = (!isArray && dataOrSpec?.sampleRate) || 48000;
  const nBins = sFloat ? sFloat.length : (fMain ? fMain.length : 0);

  let active = false;
  if (nBins > 0) {
    if (!isArray && dataOrSpec && typeof dataOrSpec.rmsLin === 'number') {
      active = dataOrSpec.rmsLin > 0.00012;
    } else if (sFloat) {
      for (let k = 1; k < nBins; k += 8) {
        if (sFloat[k] > 0.002) { active = true; break; }
      }
    } else if (fMain) {
      for (let k = 1; k < nBins; k += 8) {
        if (fMain[k] > 1) { active = true; break; }
      }
    }
  }

  const minHz = opts.minHz ?? 28;
  const maxHz = opts.maxHz ?? 16500;
  const attRate = opts.attack ?? 32;
  const relRate = opts.release ?? 14;
  const pkFall = (opts.peakFall ?? 0.65) * safeDt;
  const attA = 1 - Math.exp(-safeDt * attRate);
  const relA = 1 - Math.exp(-safeDt * relRate);
  const inv255 = 1 / 255;

  const lut = active && nBins > 0 ? _getLogBandLut(N, nBins, sr, minHz, maxHz) : null;
  const b0Arr = lut ? lut.b0Arr : null;
  const b1Arr = lut ? lut.b1Arr : null;

  const bEnd = Math.max(1, Math.round(N * 0.22));
  const mEnd = Math.max(bEnd + 1, Math.round(N * 0.62));
  let bSum = 0, mSum = 0, hSum = 0, eSum = 0, maxPeak = 0;

  for (let i = 0; i < N; i++) {
    let target = 0;
    if (lut) {
      const b0 = b0Arr[i];
      const b1 = b1Arr[i];
      let pk = 0, sum = 0, cnt = 0;
      for (let b = b0; b <= b1; b++) {
        const val = sFloat ? sFloat[b] : (fMain[b] * inv255);
        if (val > pk) pk = val;
        sum += val;
        cnt++;
      }
      if (cnt > 0) {
        const raw = pk * 0.65 + (sum / cnt) * 0.35;
        const tilt = 1.0 + (i / Math.max(1, N - 1)) * 0.32;
        target = Math.pow(Math.min(1, Math.max(0, raw * tilt)), 0.78);
      }
    }

    const prev = bandsOut[i];
    let cur = prev + (target - prev) * (target > prev ? attA : relA);
    if (!active && cur > prev) cur = prev;
    if (cur < 0.0012) cur = 0;
    bandsOut[i] = cur;

    if (peaksOut) {
      let pVal = active
        ? Math.max(cur, peaksOut[i] - pkFall)
        : Math.max(cur, peaksOut[i] * Math.exp(-safeDt * 18));
      if (pVal < 0.0012) pVal = 0;
      peaksOut[i] = pVal;
    }

    eSum += cur;
    if (cur > maxPeak) maxPeak = cur;
    if (i < bEnd) bSum += cur;
    else if (i < mEnd) mSum += cur;
    else hSum += cur;
  }

  let bass = bSum / bEnd;
  let mid = mSum / Math.max(1, mEnd - bEnd);
  let high = hSum / Math.max(1, N - mEnd);
  let energy = eSum / N;

  if (!isArray && active && dataOrSpec) {
    if (typeof dataOrSpec.bass === 'number') bass = Math.min(1, bass * 0.55 + dataOrSpec.bass * 0.55);
    if (typeof dataOrSpec.mid === 'number') mid = Math.min(1, mid * 0.55 + dataOrSpec.mid * 0.55);
    if (typeof dataOrSpec.high === 'number') high = Math.min(1, high * 0.55 + dataOrSpec.high * 0.55);
    if (typeof dataOrSpec.rmsLin === 'number') energy = Math.min(1, Math.max(energy, dataOrSpec.rmsLin * 2.8));
  }

  return { bass, mid, high, energy, peak: maxPeak, active };
}

