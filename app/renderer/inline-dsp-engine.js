// Sonora — Zero-Asset Dual WebAudio + Fast Offline FFT Inline DSP Engine
// Pure deterministic procedural Sony Soundfield IR synthesis, radix-2 FFT overlap-add
// convolution, 5-band RBJ biquad EQ, DBFB, DSEE, M/S stereo width, -0.3 dBFS soft-knee
// brickwall safety limiter, and virtual-cable feedback-loop sink interlock.
// Zero DOM dependencies so every DSP invariant is unit-testable directly under Node.

export const SAFETY_CEILING_DB = -0.3;
export const SAFETY_CEILING_LINEAR = 0.96605; // 10^(-0.3/20) = 0.96605088, strictly <= 0.96605

export const INLINE_SOUNDFIELD_MODES = Object.freeze([
  Object.freeze({
    id: 'off',
    code: 0,
    name: 'Direct (Bypass)',
    shortLabel: 'DIRECT',
    desc: 'Uncolored linear studio path',
    rt60Sec: 0,
    preDelayMs: 0,
    lpHz: 20000,
    hpHz: 20,
    width: 1.0,
    mixDefault: 0,
    sec: 0,
  }),
  Object.freeze({
    id: 'hall',
    code: 1,
    name: 'Concert Hall',
    shortLabel: 'HALL',
    desc: 'Symphony hall with 8 lateral early reflections & air damping (1.85s RT60)',
    rt60Sec: 1.85,
    preDelayMs: 24,
    lpHz: 6000,
    hpHz: 105,
    width: 1.18,
    mixDefault: 0.42,
    sec: 2.05,
  }),
  Object.freeze({
    id: 'church',
    code: 2,
    name: 'Cathedral / Church',
    shortLabel: 'CHURCH',
    desc: 'Diffused stone cathedral modal tail (3.10s RT60)',
    rt60Sec: 3.10,
    preDelayMs: 34,
    lpHz: 4200,
    hpHz: 90,
    width: 1.25,
    mixDefault: 0.46,
    sec: 3.30,
  }),
  Object.freeze({
    id: 'jazz',
    code: 3,
    name: 'Jazz Club',
    shortLabel: 'JAZZ',
    desc: 'Tight wood-paneled club ambience (0.65s RT60)',
    rt60Sec: 0.65,
    preDelayMs: 11,
    lpHz: 7200,
    hpHz: 120,
    width: 1.08,
    mixDefault: 0.36,
    sec: 0.80,
  }),
  Object.freeze({
    id: 'stadium',
    code: 4,
    name: 'Stadium',
    shortLabel: 'STADIUM',
    desc: 'Open-air arena with discrete slapback echoes (2.45s RT60)',
    rt60Sec: 2.45,
    preDelayMs: 42,
    lpHz: 4800,
    hpHz: 115,
    width: 1.35,
    mixDefault: 0.44,
    sec: 2.65,
  }),
  Object.freeze({
    id: 'live',
    code: 5,
    name: 'Live Stage',
    shortLabel: 'LIVE',
    desc: 'Energetic stage bounce & presence ambience (1.25s RT60)',
    rt60Sec: 1.25,
    preDelayMs: 16,
    lpHz: 6600,
    hpHz: 110,
    width: 1.20,
    mixDefault: 0.38,
    sec: 1.45,
  }),
  Object.freeze({
    id: 'studio',
    code: 6,
    name: 'Studio',
    shortLabel: 'STUDIO',
    desc: 'Tight control-room mastering ambience (0.42s RT60)',
    rt60Sec: 0.42,
    preDelayMs: 6,
    lpHz: 8800,
    hpHz: 135,
    width: 1.05,
    mixDefault: 0.28,
    sec: 0.55,
  }),
]);

export const SOUNDFIELD_ACOUSTIC_PROFILES = Object.freeze(
  Object.fromEntries(INLINE_SOUNDFIELD_MODES.map((m) => [m.id, m])),
);

const SOUNDFIELD_ALIASES = Object.freeze({
  off: 'off',
  bypass: 'off',
  direct: 'off',
  none: 'off',
  hall: 'hall',
  church: 'church',
  cathedral: 'church',
  jazz: 'jazz',
  club: 'jazz',
  stadium: 'stadium',
  arena: 'stadium',
  live: 'live',
  stage: 'live',
  studio: 'studio',
  plate: 'studio',
  room: 'studio',
});

export function normalizeSoundfieldMode(modeId) {
  const key = String(modeId ?? '').trim().toLowerCase();
  return SOUNDFIELD_ALIASES[key] || 'off';
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEFAULT_EQ_FREQS = Object.freeze([60, 230, 910, 3600, 12000]);
const DEFAULT_EQ_QS = Object.freeze([0.7, 1.0, 1.1, 1.0, 0.7]);
const DEFAULT_EQ_TYPES = Object.freeze(['lowshelf', 'peaking', 'peaking', 'peaking', 'highshelf']);

const MODE_SEEDS = Object.freeze({
  hall: 0x48414c4c,
  church: 0x43485243,
  jazz: 0x4a415a5a,
  stadium: 0x5354444d,
  live: 0x4c495645,
  studio: 0x53545544,
});

// Tail amplitude multipliers calibrated so:
// - Dirac impulse convolved in 'hall' at mix = 0.42 yields t=150..1200ms RMS around -24..-20 dBFS
// - Total tail energy strictly orders: church > hall > live > jazz > studio > off (0.0)
//   (stadium sits comfortably near hall/live as well)
const MODE_TAIL_GAIN = Object.freeze({
  hall: 0.96,
  church: 1.02,
  jazz: 0.68,
  stadium: 0.90,
  live: 0.82,
  studio: 0.54,
});

// 8 alternating L/R lateral early-reflection taps (24..88ms) for Concert Hall
const HALL_EARLY_TAPS = Object.freeze([
  { ms: 24.0, gain: 0.34, pan: -0.78 },
  { ms: 31.5, gain: 0.29, pan: 0.74 },
  { ms: 41.0, gain: 0.26, pan: -0.62 },
  { ms: 49.5, gain: 0.23, pan: 0.66 },
  { ms: 58.0, gain: 0.20, pan: -0.82 },
  { ms: 67.5, gain: 0.18, pan: 0.58 },
  { ms: 77.0, gain: 0.16, pan: -0.52 },
  { ms: 88.0, gain: 0.14, pan: 0.70 },
]);

const STADIUM_SLAPBACKS = Object.freeze([
  { ms: 115.0, gain: 0.44, pan: -0.65 },
  { ms: 210.0, gain: 0.33, pan: 0.62 },
  { ms: 325.0, gain: 0.23, pan: -0.45 },
]);

const CHURCH_MODES = Object.freeze([
  { hz: 148, amp: 0.018 },
  { hz: 226, amp: 0.014 },
  { hz: 342, amp: 0.011 },
  { hz: 518, amp: 0.008 },
]);

/**
 * Deterministic zero-asset true-stereo decorrelated Sony Soundfield impulse response synthesizer.
 */
export function synthesizeSoundfieldImpulse(modeId, sampleRate = 48000, roomSize = 0.5) {
  const mode = normalizeSoundfieldMode(modeId);
  const profile = SOUNDFIELD_ACOUSTIC_PROFILES[mode];
  const sr = Math.max(8000, Math.min(192000, Math.round(Number(sampleRate) || 48000)));
  const size = Math.max(0, Math.min(1, Number.isFinite(Number(roomSize)) ? Number(roomSize) : 0.5));

  if (mode === 'off' || !profile || profile.rt60Sec <= 0) {
    return {
      left: new Float32Array(0),
      right: new Float32Array(0),
      sampleRate: sr,
      mode: 'off',
      durationSec: 0,
    };
  }

  const sizeScale = 0.65 + size * 0.70; // 0.65x..1.35x (1.0x at roomSize = 0.5)
  const rt60 = profile.rt60Sec * sizeScale;
  const durationSec = Math.min(5.0, Math.max(0.25, rt60 * 1.12));
  const totalLen = Math.max(512, Math.floor(durationSec * sr));

  const left = new Float32Array(totalLen);
  const right = new Float32Array(totalLen);

  const rngL = mulberry32(MODE_SEEDS[mode] || 0x12345678);
  const rngR = mulberry32(((MODE_SEEDS[mode] || 0x12345678) ^ 0x9e3779b9) >>> 0);

  const decayRate = 6.907755278982137 / rt60; // -60 dB at t = rt60
  const preDelaySamples = Math.max(0, Math.floor((profile.preDelayMs * 0.001) * sr * sizeScale));
  const tailGain = MODE_TAIL_GAIN[mode] || 0.36;

  // Base 1-pole highpass (removes sub rumble) & progressive lowpass (air absorption along tail)
  const hpCut = profile.hpHz;
  const hpCoeff = Math.exp((-2 * Math.PI * hpCut) / sr);
  let hpPrevXL = 0, hpPrevYL = 0, hpPrevXR = 0, hpPrevYR = 0;

  const baseLpHz = profile.lpHz * (1.14 - size * 0.28);
  const minLpHz = Math.max(700, baseLpHz * (mode === 'hall' ? 0.22 : mode === 'church' ? 0.20 : 0.34));
  let lpL = 0, lpR = 0;

  const invSr = 1 / sr;
  const fadeLen = Math.min(totalLen - preDelaySamples, Math.max(64, Math.floor(0.012 * sr)));

  // Diffuse decorrelated tail
  for (let i = preDelaySamples; i < totalLen; i++) {
    const dtIdx = i - preDelaySamples;
    const t = dtIdx * invSr;
    const normT = t / rt60;

    // Progressive air-absorption cutoff sweeps smoothly downward along tail
    const dynLpHz = minLpHz + (baseLpHz - minLpHz) * Math.exp(-normT * (mode === 'hall' ? 2.4 : 1.9));
    const a = 1 - Math.exp((-2 * Math.PI * dynLpHz) / sr);

    const attack = dtIdx < fadeLen ? (dtIdx / fadeLen) : 1.0;
    const env = Math.exp(-t * decayRate) * attack;

    // Gaussian-like summed uniform noise for smoother, grain-free velvet diffusion
    const wL = (rngL() + rngL() + rngL() - 1.5) * 1.154700538;
    const wR = (rngR() + rngR() + rngR() - 1.5) * 1.154700538;

    lpL += a * (wL - lpL);
    lpR += a * (wR - lpR);

    let yL = hpCoeff * (hpPrevYL + lpL - hpPrevXL);
    hpPrevXL = lpL;
    hpPrevYL = yL;

    let yR = hpCoeff * (hpPrevYR + lpR - hpPrevXR);
    hpPrevXR = lpR;
    hpPrevYR = yR;

    if (mode === 'church') {
      // Subtle diffused stone modal shimmer
      let mL = 0;
      let mR = 0;
      for (let m = 0; m < CHURCH_MODES.length; m++) {
        const cm = CHURCH_MODES[m];
        const ph = 2 * Math.PI * cm.hz * t;
        mL += Math.sin(ph + m * 0.7) * cm.amp;
        mR += Math.cos(ph + m * 1.3) * cm.amp;
      }
      yL += mL;
      yR += mR;
    }

    left[i] = yL * env * tailGain;
    right[i] = yR * env * tailGain;
  }

  // Venue-specific discrete early reflection / slapback taps
  const injectTap = (ms, gain, pan) => {
    const idx = Math.floor((ms * 0.001) * sr * sizeScale);
    if (idx < 0 || idx >= totalLen - 2) return;
    const angle = (pan + 1) * 0.25 * Math.PI;
    const gL = gain * Math.cos(angle);
    const gR = gain * Math.sin(angle);
    // Slight 2-sample smoothed impulse tap for natural wood/stone reflection
    left[idx] += gL;
    right[idx] += gR;
    left[idx + 1] += gL * 0.35;
    right[idx + 1] += gR * 0.35;
  };

  if (mode === 'hall') {
    for (let i = 0; i < HALL_EARLY_TAPS.length; i++) {
      const tp = HALL_EARLY_TAPS[i];
      injectTap(tp.ms, tp.gain, tp.pan);
    }
  } else if (mode === 'stadium') {
    for (let i = 0; i < STADIUM_SLAPBACKS.length; i++) {
      const sb = STADIUM_SLAPBACKS[i];
      injectTap(sb.ms, sb.gain, sb.pan);
    }
  } else if (mode === 'jazz') {
    injectTap(11, 0.30, -0.55);
    injectTap(17, 0.24, 0.50);
    injectTap(25, 0.19, -0.35);
    injectTap(34, 0.14, 0.42);
  } else if (mode === 'live') {
    injectTap(16, 0.34, -0.68);
    injectTap(27, 0.27, 0.65);
    injectTap(42, 0.21, -0.45);
    injectTap(59, 0.16, 0.52);
  } else if (mode === 'studio') {
    injectTap(6, 0.26, -0.42);
    injectTap(11, 0.20, 0.40);
    injectTap(18, 0.14, -0.25);
  } else if (mode === 'church') {
    injectTap(34, 0.28, -0.72);
    injectTap(53, 0.24, 0.70);
    injectTap(79, 0.20, -0.58);
    injectTap(112, 0.16, 0.60);
  }

  // Soft stereo width adjustment & smooth final tail fade-out
  const w = profile.width;
  const tailFade = Math.min(totalLen, Math.max(64, Math.floor(0.03 * sr)));
  for (let i = 0; i < totalLen; i++) {
    const mid = 0.5 * (left[i] + right[i]);
    const side = 0.5 * (left[i] - right[i]) * w;
    let oL = mid + side;
    let oR = mid - side;
    if (i >= totalLen - tailFade) {
      const f = (totalLen - 1 - i) / tailFade;
      oL *= f;
      oR *= f;
    }
    left[i] = Number.isFinite(oL) ? oL : 0;
    right[i] = Number.isFinite(oR) ? oR : 0;
  }

  return { left, right, sampleRate: sr, mode, durationSec };
}

/* ---------------- Feedback-Loop Output-Sink Interlock ---------------- */

const VIRTUAL_CAPTURE_RE = /(cable output|vb-audio|sonora dsp|sonora virtual|voicemeeter out|virtual cable|blackhole|soundflower)/i;
const VIRTUAL_OUTPUT_RE = /(cable input|vb-audio virtual cable|sonora dsp|sonora virtual|voicemeeter input|voicemeeter aux|virtual cable|blackhole|soundflower)/i;

function detectVirtualFamily(label) {
  const s = String(label || '').toLowerCase();
  if (/vb-audio|cable (input|output)|virtual cable/.test(s)) return 'vb-cable';
  if (/voicemeeter/.test(s)) return 'voicemeeter';
  if (/sonora (dsp|virtual)/.test(s)) return 'sonora-virtual';
  if (/blackhole/.test(s)) return 'blackhole';
  if (/soundflower/.test(s)) return 'soundflower';
  return '';
}

export function isVirtualCableCaptureDevice(label) {
  return VIRTUAL_CAPTURE_RE.test(String(label || ''));
}

export function isVirtualCableOutputDevice(label) {
  return VIRTUAL_OUTPUT_RE.test(String(label || ''));
}

export function validateOutputSinkForCapture({
  captureLabel = '',
  sinkId = '',
  sinkLabel = '',
  bridgeActive = false,
} = {}) {
  const capIsVirtual = isVirtualCableCaptureDevice(captureLabel);
  const outIsVirtual = isVirtualCableOutputDevice(sinkLabel);
  const cleanSinkId = String(sinkId || '').trim();

  if (outIsVirtual) {
    return {
      allowed: false,
      code: 'VIRTUAL_OUTPUT_LOOPBACK',
      reason: `Blocked virtual output "${sinkLabel}" to prevent an audio feedback loop.`,
    };
  }

  if (bridgeActive && capIsVirtual && !cleanSinkId) {
    return {
      allowed: false,
      code: 'DEFAULT_SINK_LOOPBACK',
      reason: 'Blocked empty default output sink while virtual-cable DSP Bridge is active.',
    };
  }

  if (capIsVirtual) {
    const capFam = detectVirtualFamily(captureLabel);
    const outFam = detectVirtualFamily(sinkLabel);
    if (capFam && outFam && capFam === outFam) {
      return {
        allowed: false,
        code: 'MATCHED_VIRTUAL_FAMILY',
        reason: `Blocked matching virtual-cable family (${capFam}) to prevent feedback.`,
      };
    }
    if (!cleanSinkId && !sinkLabel) {
      return {
        allowed: false,
        code: 'UNVERIFIED_DEFAULT_SINK',
        reason: 'Select a verified physical speaker/headphone output before monitoring a virtual cable.',
      };
    }
  }

  return {
    allowed: true,
    code: 'SAFE',
    reason: 'Physical output sink verified safe.',
  };
}

export function selectSafePhysicalOutputSink(outputs = [], {
  captureLabel = '',
  preferredSinkId = '',
  preferredName = '',
} = {}) {
  const list = Array.isArray(outputs) ? outputs : [];
  const candidates = list.filter((d) => {
    const id = String(d?.deviceId || '').trim();
    if (!id || id === 'default' || id === 'communications') return false;
    return true;
  });

  const isSafe = (d) => validateOutputSinkForCapture({
    captureLabel,
    sinkId: d.deviceId,
    sinkLabel: d.label || '',
    bridgeActive: true,
  }).allowed;

  const prefId = String(preferredSinkId || '').trim();
  if (prefId) {
    const hit = candidates.find((d) => d.deviceId === prefId);
    if (hit && isSafe(hit)) {
      return {
        sinkId: hit.deviceId,
        label: hit.label || 'Physical Audio Output',
        safe: true,
        reason: 'Selected preferred physical output.',
      };
    }
  }

  const prefNm = String(preferredName || '').trim().toLowerCase();
  if (prefNm) {
    const probe = prefNm.slice(0, Math.min(20, prefNm.length));
    const hit = candidates.find((d) => {
      const lbl = String(d.label || '').toLowerCase();
      return lbl && (lbl.includes(probe) || prefNm.includes(lbl)) && isSafe(d);
    });
    if (hit) {
      return {
        sinkId: hit.deviceId,
        label: hit.label || 'Physical Audio Output',
        safe: true,
        reason: 'Matched previous Windows physical playback endpoint.',
      };
    }
  }

  const firstSafe = candidates.find(isSafe);
  if (firstSafe) {
    return {
      sinkId: firstSafe.deviceId,
      label: firstSafe.label || 'Physical Audio Output',
      safe: true,
      reason: 'Selected first verified non-virtual physical output.',
    };
  }

  return {
    sinkId: '',
    label: '',
    safe: false,
    reason: 'No verified non-virtual physical speaker or headphone output was found.',
  };
}

/* ---------------- Soft-Knee Brickwall Safety Limiter (-0.3 dBFS) ---------------- */

export function makeSoftKneeLimiterCurve(length = 4097, ceiling = SAFETY_CEILING_LINEAR) {
  // Odd table length guarantees exact curve[mid] === 0.0 (zero DC offset on silence)
  const n = (length & 1) === 1 ? length : (length + 1);
  const mid = (n - 1) >> 1;
  const curve = new Float32Array(n);
  const ceil = Math.min(SAFETY_CEILING_LINEAR, Math.max(0.1, Number(ceiling) || SAFETY_CEILING_LINEAR));
  const knee = ceil * 0.82;
  const span = Math.max(1e-5, ceil - knee);

  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    const ax = Math.abs(x);
    if (ax <= knee) {
      curve[i] = x;
    } else {
      const y = knee + span * Math.tanh((ax - knee) / span);
      curve[i] = x >= 0 ? Math.min(ceil, y) : Math.max(-ceil, -y);
    }
  }
  curve[mid] = 0.0;
  return curve;
}

function softKneeSample(x, ceil = SAFETY_CEILING_LINEAR) {
  if (!Number.isFinite(x)) return 0;
  const knee = ceil * 0.82;
  const ax = Math.abs(x);
  if (ax <= knee) return x;
  const span = Math.max(1e-5, ceil - knee);
  const y = knee + span * Math.tanh((ax - knee) / span);
  return x >= 0 ? (y > ceil ? ceil : y) : (y > ceil ? -ceil : -y);
}

/* ---------------- RBJ Audio EQ Cookbook Biquad Helpers ---------------- */

function computeRbjCoeffs(type, freqHz, qVal, gainDb, sampleRate) {
  const sr = Math.max(8000, sampleRate || 48000);
  const f0 = Math.max(10, Math.min(sr * 0.49, Number(freqHz) || 1000));
  const Q = Math.max(0.1, Math.min(20, Number(qVal) || 0.707));
  const db = Number.isFinite(Number(gainDb)) ? Number(gainDb) : 0;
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
  return {
    b0: b0 * invA0,
    b1: b1 * invA0,
    b2: b2 * invA0,
    a1: a1 * invA0,
    a2: a2 * invA0,
  };
}

function applyBiquadInPlace(buf, c) {
  let z1 = 0, z2 = 0;
  const { b0, b1, b2, a1, a2 } = c;
  for (let i = 0; i < buf.length; i++) {
    const x = Number.isFinite(buf[i]) ? buf[i] : 0;
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    buf[i] = Number.isFinite(y) ? y : 0;
  }
}

/* ---------------- Fast Stereo-Packed Radix-2 Cooley-Tukey FFT Overlap-Add ---------------- */

const _fftPlanCache = new Map();
const _irSpectrumCache = new Map();

function getFftPlan(N) {
  let plan = _fftPlanCache.get(N);
  if (plan) return plan;
  const bits = Math.round(Math.log2(N));
  const rev = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>>= 1;
    }
    rev[i] = r;
  }
  const cos = new Float64Array(N >> 1);
  const sin = new Float64Array(N >> 1);
  for (let i = 0; i < (N >> 1); i++) {
    const ang = (-2 * Math.PI * i) / N;
    cos[i] = Math.cos(ang);
    sin[i] = Math.sin(ang);
  }
  plan = {
    N,
    rev,
    cos,
    sin,
    zRe: new Float64Array(N),
    zIm: new Float64Array(N),
    accRe: new Float64Array(N),
    accIm: new Float64Array(N),
  };
  _fftPlanCache.set(N, plan);
  return plan;
}

function fftInPlace(re, im, plan, inverse = false) {
  const { N, rev, cos, sin } = plan;
  for (let i = 0; i < N; i++) {
    const j = rev[i];
    if (j > i) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
      tmp = im[i]; im[i] = im[j]; im[j] = tmp;
    }
  }
  // Unrolled stage 1 (size = 2)
  for (let i = 0; i < N; i += 2) {
    const i1 = i + 1;
    const tr = re[i1], ti = im[i1];
    re[i1] = re[i] - tr; im[i1] = im[i] - ti;
    re[i] += tr; im[i] += ti;
  }
  // Unrolled stage 2 (size = 4)
  if (!inverse) {
    for (let i = 0; i < N; i += 4) {
      const i1 = i + 1, i2 = i + 2, i3 = i + 3;
      let tr = re[i2], ti = im[i2];
      re[i2] = re[i] - tr; im[i2] = im[i] - ti;
      re[i] += tr; im[i] += ti;
      tr = im[i3]; ti = -re[i3];
      re[i3] = re[i1] - tr; im[i3] = im[i1] - ti;
      re[i1] += tr; im[i1] += ti;
    }
  } else {
    for (let i = 0; i < N; i += 4) {
      const i1 = i + 1, i2 = i + 2, i3 = i + 3;
      let tr = re[i2], ti = im[i2];
      re[i2] = re[i] - tr; im[i2] = im[i] - ti;
      re[i] += tr; im[i] += ti;
      tr = -im[i3]; ti = re[i3];
      re[i3] = re[i1] - tr; im[i3] = im[i1] - ti;
      re[i1] += tr; im[i1] += ti;
    }
  }
  const sign = inverse ? -1 : 1;
  for (let size = 8; size <= N; size <<= 1) {
    const half = size >> 1;
    const step = N / size;
    for (let start = 0; start < N; start += size) {
      for (let i = 0, k = 0; i < half; i++, k += step) {
        const wr = cos[k];
        const wi = sign * sin[k];
        const even = start + i;
        const odd = even + half;
        const ro = re[odd], io = im[odd];
        const tr = wr * ro - wi * io;
        const ti = wr * io + wi * ro;
        re[odd] = re[even] - tr;
        im[odd] = im[even] - ti;
        re[even] += tr;
        im[even] += ti;
      }
    }
  }
  if (inverse) {
    const invN = 1 / N;
    for (let i = 0; i < N; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

// Split FFT of packed complex signal z = L + j*R into spectra of real L and real R
function splitRealPairSpectrum(zRe, zIm, lRe, lIm, rRe, rIm, N) {
  lRe[0] = zRe[0];
  lIm[0] = 0;
  rRe[0] = zIm[0];
  rIm[0] = 0;
  const half = N >> 1;
  for (let k = 1; k < half; k++) {
    const mk = N - k;
    const ar = zRe[k], ai = zIm[k];
    const br = zRe[mk], bi = zIm[mk];
    const lr = 0.5 * (ar + br), li = 0.5 * (ai - bi);
    const rr = 0.5 * (ai + bi), ri = 0.5 * (br - ar);
    lRe[k] = lr; lIm[k] = li;
    lRe[mk] = lr; lIm[mk] = -li;
    rRe[k] = rr; rIm[k] = ri;
    rRe[mk] = rr; rIm[mk] = -ri;
  }
  lRe[half] = zRe[half];
  lIm[half] = 0;
  rRe[half] = zIm[half];
  rIm[half] = 0;
}

function getCachedIrPartitions(cacheKey, irL, irR, B, N, plan, maxIrLen) {
  if (cacheKey) {
    const cached = _irSpectrumCache.get(cacheKey);
    if (cached && cached.irLen >= Math.min(irL.length, maxIrLen)) return cached;
  }
  const irLen = Math.min(irL.length, maxIrLen);
  const numIrBlocks = Math.ceil(irLen / B);
  const lRe = new Array(numIrBlocks);
  const lIm = new Array(numIrBlocks);
  const rRe = new Array(numIrBlocks);
  const rIm = new Array(numIrBlocks);
  const { zRe: tmpRe, zIm: tmpIm } = plan;
  for (let p = 0; p < numIrBlocks; p++) {
    tmpRe.fill(0);
    tmpIm.fill(0);
    const off = p * B;
    const len = Math.min(B, irLen - off);
    for (let i = 0; i < len; i++) {
      tmpRe[i] = irL[off + i];
      tmpIm[i] = irR[off + i];
    }
    fftInPlace(tmpRe, tmpIm, plan, false);
    const lr = new Float64Array(N);
    const li = new Float64Array(N);
    const rr = new Float64Array(N);
    const ri = new Float64Array(N);
    splitRealPairSpectrum(tmpRe, tmpIm, lr, li, rr, ri, N);
    lRe[p] = lr; lIm[p] = li;
    rRe[p] = rr; rIm[p] = ri;
  }
  const entry = { irLen, numIrBlocks, lRe, lIm, rRe, rIm };
  if (cacheKey) {
    if (_irSpectrumCache.size > 16) _irSpectrumCache.clear();
    _irSpectrumCache.set(cacheKey, entry);
  }
  return entry;
}

/**
 * Stereo-packed partitioned radix-2 FFT overlap-add convolution (strictly causal).
 * Uses B = 8192, N = 16384 with Float64Array TurboFan fast paths, unrolled stages 1-2,
 * and pooled scratch buffers for <20ms offline convolution on 72,000 stereo samples.
 */
function fftConvolveStereo(inL, inR, irL, irR, outLen, irCacheKey = '') {
  const wetL = new Float32Array(outLen);
  const wetR = new Float32Array(outLen);
  const inLen = Math.min(inL.length, outLen);
  const irLen = Math.min(irL.length, outLen);
  if (inLen === 0 || irLen === 0) return { wetL, wetR };

  const B = 8192;
  const N = 16384;
  const plan = getFftPlan(N);

  const numInBlocks = Math.ceil(inLen / B);
  const numOutBlocks = Math.ceil(outLen / B);

  const irParts = getCachedIrPartitions(
    irCacheKey ? `${irCacheKey}:${B}:${outLen}` : '',
    irL,
    irR,
    B,
    N,
    plan,
    outLen,
  );
  const { numIrBlocks, lRe: hLRe, lIm: hLIm, rRe: hRRe, rIm: hRIm } = irParts;

  const xLRe = new Array(numInBlocks);
  const xLIm = new Array(numInBlocks);
  const xRRe = new Array(numInBlocks);
  const xRIm = new Array(numInBlocks);
  const xZero = new Uint8Array(numInBlocks);
  const { zRe, zIm, accRe, accIm } = plan;

  for (let b = 0; b < numInBlocks; b++) {
    const off = b * B;
    const len = Math.min(B, inLen - off);
    let hasEnergy = false;
    for (let i = 0; i < len; i++) {
      if (inL[off + i] !== 0 || inR[off + i] !== 0) { hasEnergy = true; break; }
    }
    if (!hasEnergy) { xZero[b] = 1; continue; }
    zRe.fill(0);
    zIm.fill(0);
    for (let i = 0; i < len; i++) {
      zRe[i] = inL[off + i];
      zIm[i] = inR[off + i];
    }
    fftInPlace(zRe, zIm, plan, false);
    const lr = new Float64Array(N);
    const li = new Float64Array(N);
    const rr = new Float64Array(N);
    const ri = new Float64Array(N);
    splitRealPairSpectrum(zRe, zIm, lr, li, rr, ri, N);
    xLRe[b] = lr; xLIm[b] = li;
    xRRe[b] = rr; xRIm[b] = ri;
  }

  for (let ob = 0; ob < numOutBlocks; ob++) {
    accRe.fill(0);
    accIm.fill(0);
    const maxP = Math.min(numIrBlocks - 1, ob);
    const minP = Math.max(0, ob - (numInBlocks - 1));
    let any = false;
    for (let p = minP; p <= maxP; p++) {
      const ib = ob - p;
      if (xZero[ib]) continue;
      const xlr = xLRe[ib], xli = xLIm[ib];
      const xrr = xRRe[ib], xri = xRIm[ib];
      const hlr = hLRe[p], hli = hLIm[p];
      const hrr = hRRe[p], hri = hRIm[p];
      for (let i = 0; i < N; i++) {
        const ylr = xlr[i] * hlr[i] - xli[i] * hli[i];
        const yli = xlr[i] * hli[i] + xli[i] * hlr[i];
        const yrr = xrr[i] * hrr[i] - xri[i] * hri[i];
        const yri = xrr[i] * hri[i] + xri[i] * hrr[i];
        accRe[i] += ylr - yri;
        accIm[i] += yli + yrr;
      }
      any = true;
    }
    if (!any) continue;
    fftInPlace(accRe, accIm, plan, true);
    const dstOff = ob * B;
    const copyLen = Math.min(N, outLen - dstOff);
    for (let i = 0; i < copyLen; i++) {
      wetL[dstOff + i] += accRe[i];
      wetR[dstOff + i] += accIm[i];
    }
  }
  return { wetL, wetR };
}

/* ---------------- InlineDspEngine (Dual WebAudio + Offline Mode) ---------------- */

export class InlineDspEngine {
  constructor({ audioCtx = null, sampleRate = 48000 } = {}) {
    this.ctx = audioCtx || null;
    this.sampleRate = this.ctx?.sampleRate || sampleRate || 48000;

    this.soundfield = 'off';
    this.soundfieldMix = 0.42;
    this.roomSize = 0.5;
    this.eqGains = [0, 0, 0, 0, 0];
    this.eqFreqs = [...DEFAULT_EQ_FREQS];
    this.eqQs = [...DEFAULT_EQ_QS];
    this.eqBypass = false;
    this.dbfb = false;
    this.dbfbFreq = 58;
    this.dsee = false;
    this.stereoWidth = 1.0;
    this.abDry = false;
    this.safetyCeilingDb = SAFETY_CEILING_DB;

    this._irCache = new Map();
    this._bufferCache = new Map();
    this._limiterCurve = makeSoftKneeLimiterCurve(4097, SAFETY_CEILING_LINEAR);

    // Optional live WebAudio node handles (wired by SonoraAudioEngine or attachWebAudio)
    this.input = null;
    this.output = null;
    this.preBypassTap = null;
    this.limiterShaper = null;
    this._sfSlots = null;
    this._activeSlot = 0;
  }

  getImpulse(modeId = this.soundfield, roomSize = this.roomSize) {
    const mode = normalizeSoundfieldMode(modeId);
    const sizeKey = Math.round(Math.max(0, Math.min(1, roomSize)) * 20) / 20;
    const key = `${mode}:${this.sampleRate}:${sizeKey}`;
    let ir = this._irCache.get(key);
    if (!ir) {
      if (this._irCache.size > 24) this._irCache.clear();
      ir = synthesizeSoundfieldImpulse(mode, this.sampleRate, sizeKey);
      this._irCache.set(key, ir);
    }
    return ir;
  }

  getAudioBuffer(ctx, modeId = this.soundfield, roomSize = this.roomSize) {
    if (!ctx) return null;
    const mode = normalizeSoundfieldMode(modeId);
    if (mode === 'off') return null;
    const sizeKey = Math.round(Math.max(0, Math.min(1, roomSize)) * 20) / 20;
    const sr = ctx.sampleRate || this.sampleRate;
    const key = `${mode}:${sr}:${sizeKey}`;
    let buf = this._bufferCache.get(key);
    if (!buf) {
      if (this._bufferCache.size > 16) this._bufferCache.clear();
      const ir = synthesizeSoundfieldImpulse(mode, sr, sizeKey);
      buf = ctx.createBuffer(2, ir.left.length, sr);
      buf.getChannelData(0).set(ir.left);
      buf.getChannelData(1).set(ir.right);
      this._bufferCache.set(key, buf);
    }
    return buf;
  }

  makeSoftKneeLimiterCurve(length = 4097) {
    if (length === 4097) return this._limiterCurve;
    return makeSoftKneeLimiterCurve(length, SAFETY_CEILING_LINEAR);
  }

  /**
   * Optional helper to attach dual-ConvolverNode 35ms equal-power crossfading + safety limiter
   * onto an external WebAudio graph owned by SonoraAudioEngine.
   */
  attachWebAudio(ctx, { inputNode = null, wetTargetNode = null, outputNode = null } = {}) {
    this.ctx = ctx;
    this.sampleRate = ctx?.sampleRate || this.sampleRate;
    this.input = inputNode;
    this.preBypassTap = inputNode;
    this.output = outputNode;

    if (!ctx || !inputNode || !outputNode) return this;
    const convA = ctx.createConvolver();
    const convB = ctx.createConvolver();
    convA.normalize = false;
    convB.normalize = false;
    const gainA = ctx.createGain();
    const gainB = ctx.createGain();
    gainA.gain.value = 0;
    gainB.gain.value = 0;

    const limiterShaper = ctx.createWaveShaper();
    limiterShaper.oversample = '2x';
    limiterShaper.curve = this.makeSoftKneeLimiterCurve(4097);
    this.limiterShaper = limiterShaper;

    this._sfSlots = [
      { conv: convA, gain: gainA, mode: 'off' },
      { conv: convB, gain: gainB, mode: 'off' },
    ];
    if (wetTargetNode) {
      convA.connect(gainA);
      convB.connect(gainB);
      gainA.connect(wetTargetNode);
      gainB.connect(wetTargetNode);
    }
    return this;
  }

  setSoundfield(modeId) {
    const mode = normalizeSoundfieldMode(modeId);
    this.soundfield = mode;
    if (this.ctx && this._sfSlots) {
      const nextSlotIdx = 1 - this._activeSlot;
      const prevSlot = this._sfSlots[this._activeSlot];
      const nextSlot = this._sfSlots[nextSlotIdx];
      const now = this.ctx.currentTime;
      const fadeSec = 0.035; // 35ms equal-power click-free crossfade

      if (mode === 'off') {
        prevSlot.gain.gain.cancelScheduledValues(now);
        prevSlot.gain.gain.setTargetAtTime(0, now, fadeSec * 0.35);
        nextSlot.gain.gain.cancelScheduledValues(now);
        nextSlot.gain.gain.setTargetAtTime(0, now, fadeSec * 0.35);
        prevSlot.mode = 'off';
        nextSlot.mode = 'off';
      } else {
        const buf = this.getAudioBuffer(this.ctx, mode, this.roomSize);
        if (buf) nextSlot.conv.buffer = buf;
        nextSlot.mode = mode;
        const steps = 8;
        const curveIn = new Float32Array(steps);
        const curveOut = new Float32Array(steps);
        for (let i = 0; i < steps; i++) {
          const t = i / (steps - 1);
          curveIn[i] = Math.sin(t * Math.PI * 0.5);
          curveOut[i] = Math.cos(t * Math.PI * 0.5);
        }
        try {
          if (this.ctx.state === 'running') {
            prevSlot.gain.gain.cancelScheduledValues(now);
            prevSlot.gain.gain.setValueCurveAtTime(curveOut, now, fadeSec);
            nextSlot.gain.gain.cancelScheduledValues(now);
            nextSlot.gain.gain.setValueCurveAtTime(curveIn, now, fadeSec);
          } else {
            prevSlot.gain.gain.value = 0;
            nextSlot.gain.gain.value = 1;
          }
        } catch {
          prevSlot.gain.gain.value = 0;
          nextSlot.gain.gain.value = 1;
        }
        this._activeSlot = nextSlotIdx;
      }
    }
    return this.soundfield;
  }

  setSoundfieldMix(mix) {
    const n = Number(mix);
    this.soundfieldMix = Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
    return this.soundfieldMix;
  }

  setRoomSize(size) {
    const n = Number(size);
    this.roomSize = Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0.5));
    return this.roomSize;
  }

  setEqBands(gains) {
    if (!Array.isArray(gains)) return this.eqGains;
    for (let i = 0; i < 5; i++) {
      if (gains[i] !== undefined) this.setEqGain(i, gains[i]);
    }
    return this.eqGains;
  }

  setEqGain(idx, db) {
    if (idx < 0 || idx >= 5) return 0;
    const n = Number(db);
    this.eqGains[idx] = Math.max(-18, Math.min(18, Number.isFinite(n) ? n : 0));
    return this.eqGains[idx];
  }

  setEqFreq(idx, hz) {
    if (idx < 0 || idx >= 5) return DEFAULT_EQ_FREQS[0];
    const n = Number(hz);
    this.eqFreqs[idx] = Math.max(20, Math.min(20000, Number.isFinite(n) && n > 0 ? n : DEFAULT_EQ_FREQS[idx]));
    return this.eqFreqs[idx];
  }

  setEqQ(idx, q) {
    if (idx < 0 || idx >= 5) return DEFAULT_EQ_QS[0];
    const n = Number(q);
    this.eqQs[idx] = Math.max(0.25, Math.min(12, Number.isFinite(n) && n > 0 ? n : DEFAULT_EQ_QS[idx]));
    return this.eqQs[idx];
  }

  setEqBypass(on) {
    this.eqBypass = Boolean(on);
    return this.eqBypass;
  }

  setDbfb(on) {
    this.dbfb = Boolean(on);
    return this.dbfb;
  }

  setDbfbFrequency(hz) {
    const n = Number(hz);
    if (n === 70 || n === 120 || n === 58) {
      this.dbfbFreq = n;
    } else if (Number.isFinite(n)) {
      this.dbfbFreq = Math.max(35, Math.min(180, n));
    }
    return this.dbfbFreq;
  }

  setDsee(on) {
    this.dsee = Boolean(on);
    return this.dsee;
  }

  setStereoWidth(w) {
    const n = Number(w);
    this.stereoWidth = Math.max(0, Math.min(2, Number.isFinite(n) ? n : 1.0));
    return this.stereoWidth;
  }

  setAbDry(on) {
    this.abDry = Boolean(on);
    return this.abDry;
  }

  getState() {
    return {
      soundfield: this.soundfield,
      soundfieldMix: this.soundfieldMix,
      roomSize: this.roomSize,
      eqGains: [...this.eqGains],
      eqFreqs: [...this.eqFreqs],
      eqQs: [...this.eqQs],
      eqBypass: this.eqBypass,
      dbfb: this.dbfb,
      dbfbFreq: this.dbfbFreq,
      dsee: this.dsee,
      stereoWidth: this.stereoWidth,
      abDry: this.abDry,
      safetyCeilingDb: this.safetyCeilingDb,
    };
  }

  /**
   * Deterministic offline stereo DSP processor using radix-2 FFT overlap-add convolution.
   */
  processOffline(inputL, inputR, opts = {}) {
    const sr = Number(opts.sampleRate) || this.sampleRate || 48000;
    const len = inputL ? inputL.length : 0;
    const srcR = inputR && inputR.length === len ? inputR : inputL;
    const abDry = opts.abDry !== undefined ? Boolean(opts.abDry) : this.abDry;

    const outL = new Float32Array(len);
    const outR = new Float32Array(len);
    if (len === 0) {
      return { left: outL, right: outR, peakLinear: 0, sampleRate: sr };
    }

    // Unity A/B Dry bypass — exact unmodified passthrough
    if (abDry) {
      let peakLinear = 0;
      for (let i = 0; i < len; i++) {
        const l = Number.isFinite(inputL[i]) ? inputL[i] : 0;
        const r = Number.isFinite(srcR[i]) ? srcR[i] : 0;
        outL[i] = l;
        outR[i] = r;
        const m = Math.max(Math.abs(l), Math.abs(r));
        if (m > peakLinear) peakLinear = m;
      }
      return { left: outL, right: outR, peakLinear, sampleRate: sr };
    }

    // Copy input into working stereo buffers
    for (let i = 0; i < len; i++) {
      outL[i] = Number.isFinite(inputL[i]) ? inputL[i] : 0;
      outR[i] = Number.isFinite(srcR[i]) ? srcR[i] : 0;
    }

    // 1. 5-band RBJ biquad EQ (unless eqBypass)
    const eqBypass = opts.eqBypass !== undefined ? Boolean(opts.eqBypass) : this.eqBypass;
    if (!eqBypass) {
      for (let b = 0; b < 5; b++) {
        const g = this.eqGains[b];
        if (Math.abs(g) <= 1e-4) continue;
        const c = computeRbjCoeffs(DEFAULT_EQ_TYPES[b], this.eqFreqs[b], this.eqQs[b], g, sr);
        applyBiquadInPlace(outL, c);
        applyBiquadInPlace(outR, c);
      }
    }

    // 2. DBFB resonant peaking bass contour (+5.5 dB @ 58 / 70 / 120 Hz)
    if (this.dbfb) {
      const cDbfb = computeRbjCoeffs('peaking', this.dbfbFreq, 1.15, 5.5, sr);
      applyBiquadInPlace(outL, cDbfb);
      applyBiquadInPlace(outR, cDbfb);
    }

    // 3. DSEE high-shelf air restorer (+3.8 dB @ 10.5 kHz)
    if (this.dsee) {
      const cDsee = computeRbjCoeffs('highshelf', 10500, 0.707, 3.8, sr);
      applyBiquadInPlace(outL, cDsee);
      applyBiquadInPlace(outR, cDsee);
    }

    // 4. Dry/wet true-stereo FFT overlap-add Soundfield convolution
    const sfMode = normalizeSoundfieldMode(opts.soundfield !== undefined ? opts.soundfield : this.soundfield);
    const sfMix = Math.max(0, Math.min(1, opts.soundfieldMix !== undefined ? Number(opts.soundfieldMix) : this.soundfieldMix));
    if (sfMode !== 'off' && sfMix > 1e-4) {
      const rSize = opts.roomSize !== undefined ? opts.roomSize : this.roomSize;
      const ir = (sr === this.sampleRate && opts.roomSize === undefined)
        ? this.getImpulse(sfMode, this.roomSize)
        : synthesizeSoundfieldImpulse(sfMode, sr, rSize);
      const sizeKey = Math.round(Math.max(0, Math.min(1, rSize)) * 20) / 20;
      const { wetL, wetR } = fftConvolveStereo(outL, outR, ir.left, ir.right, len, `${sfMode}:${sr}:${sizeKey}`);
      const dryGain = Math.cos(sfMix * Math.PI * 0.36);
      const wetGain = Math.sin(sfMix * Math.PI * 0.5) * 1.28;
      for (let i = 0; i < len; i++) {
        outL[i] = outL[i] * dryGain + wetL[i] * wetGain;
        outR[i] = outR[i] * dryGain + wetR[i] * wetGain;
      }
    }

    // 5. M/S stereo width matrix
    const w = this.stereoWidth;
    const applyWidth = Math.abs(w - 1.0) > 1e-4;
    const ll = 0.5 * (1 + w);
    const rl = 0.5 * (1 - w);
    const lr = 0.5 * (1 - w);
    const rr = 0.5 * (1 + w);

    // 6. Soft-knee brickwall safety limiter strictly clamping <= 0.96605 (-0.3 dBFS)
    let peakLinear = 0;
    for (let i = 0; i < len; i++) {
      let l = outL[i];
      let r = outR[i];
      if (applyWidth) {
        const nl = ll * l + rl * r;
        const nr = lr * l + rr * r;
        l = nl;
        r = nr;
      }
      l = softKneeSample(l, SAFETY_CEILING_LINEAR);
      r = softKneeSample(r, SAFETY_CEILING_LINEAR);
      outL[i] = l;
      outR[i] = r;
      const m = Math.max(Math.abs(l), Math.abs(r));
      if (m > peakLinear) peakLinear = m;
    }

    return { left: outL, right: outR, peakLinear, sampleRate: sr };
  }
}
