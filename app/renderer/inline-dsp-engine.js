// Sonora — Zero-Asset Dual WebAudio + Fast Offline FFT True-Stereo Inline DSP Engine
// Pure deterministic procedural 3D image-source + velvet-noise / cascaded allpass Soundfield
// impulse synthesis (LL, LR, RL, RR true-stereo matrix up to 4.2s at native sample rate),
// quadrature LFO chorus tail modulation (0.35 Hz / 0.52 Hz), radix-2 FFT overlap-add convolution,
// 5-band RBJ parametric + 10-band ISO graphic + 4-band mastering EQ, Sony DBFB dynamic bass,
// DSEE air shelf, M/S stereo width, soft-knee brickwall safety limiting, and virtual-cable
// feedback-loop sink interlock.
// Zero DOM dependencies so every DSP invariant is unit-testable directly under Node.

import { evaluateAutoEqMagnitudeDb } from './autoeq-parser.js';
import {
  MasteringDspKernel,
  ISO_GRAPHIC_FREQS,
  PARAMETRIC_DEFAULT_BANDS,
  DYNAMIC_EQ_DEFAULT_BANDS,
  MASTERING_CEILING_DB,
  MASTERING_CEILING_LINEAR,
  LOOKAHEAD_MS,
  CROSSFEED_MODES,
  normalizeCrossfeedMode,
  MASTERING_WORKLET_SOURCE,
  createMasteringWorkletBlobUrl,
} from './mastering-dsp-worklet.js';
import {
  parseRoomEqProfile,
  bindCalibrationToSink,
  getCalibrationForSink,
  unbindCalibrationFromSink,
  listSinkCalibrations,
  exportSinkCalibrations,
  importSinkCalibrations,
} from './room-eq-loader.js';

export {
  MasteringDspKernel,
  ISO_GRAPHIC_FREQS,
  PARAMETRIC_DEFAULT_BANDS,
  DYNAMIC_EQ_DEFAULT_BANDS,
  MASTERING_CEILING_DB,
  MASTERING_CEILING_LINEAR,
  LOOKAHEAD_MS,
  CROSSFEED_MODES,
  normalizeCrossfeedMode,
  MASTERING_WORKLET_SOURCE,
  createMasteringWorkletBlobUrl,
  parseRoomEqProfile,
  bindCalibrationToSink,
  getCalibrationForSink,
  unbindCalibrationFromSink,
  listSinkCalibrations,
  exportSinkCalibrations,
  importSinkCalibrations,
};

export const SAFETY_CEILING_DB = -0.3;
export const SAFETY_CEILING_LINEAR = 0.96605; // 10^(-0.3/20) = 0.96605088, strictly <= 0.96605
export const MAX_IR_DURATION_SEC = 4.2;

// Exact 7 Canonical Track D Soundfield Presets (with 'direct' as bypass label)
export const SOUNDFIELD_PRESETS = Object.freeze([
  Object.freeze({
    id: 'direct',
    canonicalId: 'off',
    code: 0,
    name: 'Direct / Bypass',
    shortLabel: 'DIRECT',
    desc: 'Bit-clean uncolored dry studio reference',
    rt60Sec: 0,
    preDelayMs: 0,
    lpHz: 20000,
    hpHz: 20,
    width: 1.0,
    mixDefault: 0,
    earlyLateDefault: 0.5,
    hfDampingDefault: 0.0,
    sec: 0,
    room: null,
  }),
  Object.freeze({
    id: 'hall',
    canonicalId: 'hall',
    code: 1,
    name: 'Concert Hall',
    shortLabel: 'HALL',
    desc: 'Shoebox/fan symphony hall, wide lateral reflections & >6.5 kHz air absorption (2.1s RT60)',
    rt60Sec: 2.10,
    preDelayMs: 26,
    lpHz: 6800,
    hpHz: 95,
    width: 1.24,
    mixDefault: 0.42,
    earlyLateDefault: 0.52,
    hfDampingDefault: 0.48,
    sec: 2.35,
    room: Object.freeze({ widthM: 22.0, lengthM: 44.0, heightM: 18.0, srcX: 0.0, srcY: 9.0, srcZ: 2.1, lstX: 0.0, lstY: 27.0, lstZ: 1.7, absorb: 0.16, shape: 'fan' }),
  }),
  Object.freeze({
    id: 'opera',
    canonicalId: 'opera',
    code: 2,
    name: 'Opera House',
    shortLabel: 'OPERA',
    desc: 'Horseshoe tiered balcony reflection cluster with vocal intimacy (1.55s RT60)',
    rt60Sec: 1.55,
    preDelayMs: 18,
    lpHz: 7600,
    hpHz: 105,
    width: 1.18,
    mixDefault: 0.38,
    earlyLateDefault: 0.62,
    hfDampingDefault: 0.40,
    sec: 1.78,
    room: Object.freeze({ widthM: 19.0, lengthM: 26.0, heightM: 17.0, srcX: 0.0, srcY: 5.5, srcZ: 1.8, lstX: 0.0, lstY: 16.5, lstZ: 1.7, absorb: 0.24, shape: 'horseshoe' }),
  }),
  Object.freeze({
    id: 'church',
    canonicalId: 'church',
    code: 3,
    name: 'Cathedral / Church',
    shortLabel: 'CHURCH',
    desc: 'Vaulted stone acoustic with deep modal bass bloom (3.9s RT60)',
    rt60Sec: 3.90,
    preDelayMs: 36,
    lpHz: 4600,
    hpHz: 72,
    width: 1.32,
    mixDefault: 0.46,
    earlyLateDefault: 0.36,
    hfDampingDefault: 0.62,
    sec: 4.20,
    room: Object.freeze({ widthM: 24.0, lengthM: 68.0, heightM: 28.0, srcX: 0.0, srcY: 12.0, srcZ: 2.0, lstX: 0.0, lstY: 42.0, lstZ: 1.7, absorb: 0.09, shape: 'vaulted' }),
  }),
  Object.freeze({
    id: 'jazz',
    canonicalId: 'jazz',
    code: 4,
    name: 'Jazz Club',
    shortLabel: 'JAZZ',
    desc: 'Intimate wood-and-velvet room with crisp snare/cymbal early reflections (0.78s RT60)',
    rt60Sec: 0.78,
    preDelayMs: 10,
    lpHz: 8400,
    hpHz: 115,
    width: 1.12,
    mixDefault: 0.34,
    earlyLateDefault: 0.66,
    hfDampingDefault: 0.36,
    sec: 0.94,
    room: Object.freeze({ widthM: 11.0, lengthM: 15.0, heightM: 4.6, srcX: -0.4, srcY: 3.2, srcZ: 1.4, lstX: 0.2, lstY: 9.2, lstZ: 1.5, absorb: 0.34, shape: 'shoebox' }),
  }),
  Object.freeze({
    id: 'stadium',
    canonicalId: 'stadium',
    code: 5,
    name: 'Stadium / Arena',
    shortLabel: 'STADIUM',
    desc: 'Open-air slapback cluster with expansive stereo width (2.8s RT60)',
    rt60Sec: 2.80,
    preDelayMs: 44,
    lpHz: 5200,
    hpHz: 110,
    width: 1.42,
    mixDefault: 0.44,
    earlyLateDefault: 0.56,
    hfDampingDefault: 0.58,
    sec: 3.15,
    room: Object.freeze({ widthM: 88.0, lengthM: 122.0, heightM: 42.0, srcX: 0.0, srcY: 18.0, srcZ: 3.0, lstX: 0.0, lstY: 66.0, lstZ: 2.0, absorb: 0.14, shape: 'arena' }),
  }),
  Object.freeze({
    id: 'studio',
    canonicalId: 'studio',
    code: 6,
    name: 'Live Studio',
    shortLabel: 'STUDIO',
    desc: 'Treated recording room bounce with tight control-room focus (0.48s RT60)',
    rt60Sec: 0.48,
    preDelayMs: 7,
    lpHz: 9400,
    hpHz: 130,
    width: 1.06,
    mixDefault: 0.28,
    earlyLateDefault: 0.68,
    hfDampingDefault: 0.30,
    sec: 0.60,
    room: Object.freeze({ widthM: 8.5, lengthM: 11.2, heightM: 4.2, srcX: 0.0, srcY: 2.6, srcZ: 1.5, lstX: 0.0, lstY: 6.4, lstZ: 1.5, absorb: 0.44, shape: 'shoebox' }),
  }),
]);

export const DSP_SOUNDFIELD_MODES = SOUNDFIELD_PRESETS;

// Legacy UI / preset registry list using 'off' as canonical bypass ID
export const INLINE_SOUNDFIELD_MODES = Object.freeze(
  SOUNDFIELD_PRESETS.map((p) => (p.id === 'direct' ? Object.freeze({ ...p, id: 'off' }) : p)),
);

export const SOUNDFIELD_ACOUSTIC_PROFILES = Object.freeze({
  ...Object.fromEntries(INLINE_SOUNDFIELD_MODES.map((m) => [m.id, m])),
  direct: INLINE_SOUNDFIELD_MODES[0],
  live: INLINE_SOUNDFIELD_MODES[6],
});

const SOUNDFIELD_ALIASES = Object.freeze({
  off: 'off',
  bypass: 'off',
  direct: 'off',
  none: 'off',
  hall: 'hall',
  concert: 'hall',
  opera: 'opera',
  'opera house': 'opera',
  church: 'church',
  cathedral: 'church',
  jazz: 'jazz',
  club: 'jazz',
  stadium: 'stadium',
  arena: 'stadium',
  live: 'studio',
  stage: 'studio',
  studio: 'studio',
  plate: 'studio',
  room: 'studio',
  custom: 'custom',
  ir: 'custom',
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
  opera: 0x4f504552,
  church: 0x43485243,
  jazz: 0x4a415a5a,
  stadium: 0x5354444d,
  studio: 0x53545544,
});

// Tail amplitude multipliers calibrated so:
// - Dirac impulse in 'hall' at mix = 0.42 yields t=150..1200ms RMS comfortably above -35 dBFS
// - Total IR energy strictly orders: church > hall > opera > jazz > studio > off (0.0)
const MODE_TAIL_GAIN = Object.freeze({
  hall: 0.96,
  opera: 0.86,
  church: 1.04,
  jazz: 0.68,
  stadium: 0.90,
  studio: 0.56,
});

const CHURCH_MODES = Object.freeze([
  { hz: 68, amp: 0.020 },
  { hz: 112, amp: 0.017 },
  { hz: 148, amp: 0.018 },
  { hz: 226, amp: 0.014 },
  { hz: 342, amp: 0.011 },
  { hz: 518, amp: 0.008 },
]);

const OPERA_BALCONY_CLUSTER = Object.freeze([
  { ms: 18.0, gain: 0.30, pan: -0.74 },
  { ms: 23.5, gain: 0.28, pan: 0.72 },
  { ms: 30.0, gain: 0.24, pan: -0.84 },
  { ms: 37.0, gain: 0.23, pan: 0.82 },
  { ms: 46.5, gain: 0.19, pan: -0.58 },
  { ms: 55.0, gain: 0.17, pan: 0.60 },
  { ms: 66.0, gain: 0.14, pan: -0.45 },
]);

const STADIUM_SLAPBACKS = Object.freeze([
  { ms: 112.0, gain: 0.44, pan: -0.68 },
  { ms: 198.0, gain: 0.34, pan: 0.64 },
  { ms: 294.0, gain: 0.25, pan: -0.52 },
  { ms: 412.0, gain: 0.18, pan: 0.46 },
]);

const SPEED_OF_SOUND_MPS = 343.0;
const HALF_HEAD_WIDTH_M = 0.095; // binaural ITD spacing (~19 cm)

/**
 * Compute 3D image-source geometric early reflections with lateral binaural ITD spacing.
 */
function buildImageSourceReflections(profile, decayScale) {
  const room = profile.room;
  if (!room) return [];
  const { widthM, lengthM, heightM, srcX, srcY, srcZ, lstX, lstY, lstZ, absorb, shape } = room;
  const halfW = widthM * 0.5;
  const reflBase = Math.max(0.25, 1.0 - absorb);

  const earLX = lstX - HALF_HEAD_WIDTH_M;
  const earRX = lstX + HALF_HEAD_WIDTH_M;
  const directDist = Math.hypot(srcX - lstX, srcY - lstY, srcZ - lstZ);

  const taps = [];
  // Generate 1st & selected 2nd order image sources along X (side walls), Y (stage/back), Z (floor/ceiling)
  for (let nx = -2; nx <= 2; nx++) {
    for (let ny = -1; ny <= 1; ny++) {
      for (let nz = -1; nz <= 1; nz++) {
        const order = Math.abs(nx) + Math.abs(ny) + Math.abs(nz);
        if (order === 0 || order > 2) continue;

        const imgX = nx === 0 ? srcX : (nx > 0 ? (nx * widthM + (nx % 2 === 1 ? -srcX : srcX)) : (nx * widthM + (Math.abs(nx) % 2 === 1 ? -srcX : srcX)));
        const imgY = ny === 0 ? srcY : (ny > 0 ? (ny * lengthM + (ny % 2 === 1 ? -srcY : srcY)) : (ny * lengthM + (Math.abs(ny) % 2 === 1 ? -srcY : srcY)));
        const imgZ = nz === 0 ? srcZ : (nz > 0 ? (nz * heightM + (nz % 2 === 1 ? -srcZ : srcZ)) : -srcZ);

        // Acoustic geometry shaping (horseshoe curves side walls inward, fan flares rear)
        let effX = imgX;
        if (shape === 'horseshoe' && Math.abs(nx) >= 1) effX *= 0.86;
        else if (shape === 'fan' && Math.abs(nx) >= 1) effX *= 1.08;
        else if (shape === 'vaulted' && nz > 0) effX *= 0.90;

        const dL = Math.hypot(effX - earLX, imgY - lstY, imgZ - lstZ);
        const dR = Math.hypot(effX - earRX, imgY - lstY, imgZ - lstZ);
        const dMid = 0.5 * (dL + dR);
        const extraSecL = Math.max(0.002, (dL - directDist) / SPEED_OF_SOUND_MPS) * decayScale;
        const extraSecR = Math.max(0.002, (dR - directDist) / SPEED_OF_SOUND_MPS) * decayScale;

        const distRatio = Math.max(0.3, directDist / Math.max(directDist, dMid));
        const att = Math.pow(reflBase, order) * distRatio * (order === 1 ? 0.52 : 0.34);
        const az = Math.max(-1, Math.min(1, (effX - lstX) / Math.max(1.0, halfW * 0.95)));
        const hfCut = Math.max(0.25, Math.min(1.0, 1.0 - order * 0.22 - absorb * 0.35));

        taps.push({
          tL: extraSecL,
          tR: extraSecR,
          gain: Math.min(0.45, att),
          az,
          hf: hfCut,
        });
      }
    }
  }
  return taps;
}

/**
 * Apply 2-stage cascaded Schroeder allpass diffuser in-place onto a Float32Array buffer.
 */
function applyAllpassDiffuser(buf, sr, delayMs1, delayMs2, feedback) {
  const stages = [
    { d: Math.max(16, Math.round(sr * delayMs1 * 0.001)), g: feedback },
    { d: Math.max(23, Math.round(sr * delayMs2 * 0.001)), g: feedback * 0.92 },
  ];
  const n = buf.length;
  for (let s = 0; s < stages.length; s++) {
    const { d, g } = stages[s];
    const line = new Float32Array(d);
    let idx = 0;
    for (let i = 0; i < n; i++) {
      const x = buf[i];
      const v = line[idx];
      const w = x - g * v;
      line[idx] = w;
      buf[i] = v + g * w;
      idx++;
      if (idx >= d) idx = 0;
    }
  }
}

/**
 * Generate one velvet-noise diffused tail channel with progressive air absorption.
 */
function fillVelvetTailChannel(out, startIdx, sr, rt60, baseLpHz, minLpHz, hpCut, mode, tailGain, rng, cellMs) {
  const totalLen = out.length;
  const invSr = 1 / sr;
  const decayRate = 6.907755278982137 / rt60;
  const hpCoeff = Math.exp((-2 * Math.PI * hpCut) / sr);
  const fadeLen = Math.min(totalLen - startIdx, Math.max(48, Math.floor(0.010 * sr)));
  const cellLen = Math.max(8, Math.round(sr * cellMs * 0.001));
  const pulseAmp = Math.sqrt(cellLen) * 0.56;

  // Place sparse ±1 velvet-noise impulses inside uniform cells for grain-free smooth diffusion
  for (let c = startIdx; c < totalLen; c += cellLen) {
    const offset = Math.floor(rng() * Math.min(cellLen, totalLen - c));
    const idx = c + offset;
    if (idx >= totalLen) break;
    const sign = rng() < 0.5 ? -1 : 1;
    // Blend tiny Gaussian fill with crisp velvet pulse for rich dense low-end sustain
    out[idx] = sign * pulseAmp;
  }

  // Cascade 2 Schroeder allpass diffusers for silky cloud-like reflections
  applyAllpassDiffuser(out, sr, 4.7 + rng() * 1.1, 11.3 + rng() * 1.7, 0.56);

  // Shape envelope + progressive low-pass air absorption + sub high-pass + church modal bloom
  let lp = 0;
  let hpPrevX = 0;
  let hpPrevY = 0;
  const phaseOff = rng() * Math.PI * 2;
  const dampRate = mode === 'church' ? 2.1 : mode === 'hall' ? 2.5 : mode === 'opera' ? 2.2 : 1.9;

  for (let i = startIdx; i < totalLen; i++) {
    const dtIdx = i - startIdx;
    const t = dtIdx * invSr;
    const normT = t / rt60;

    const dynLpHz = minLpHz + (baseLpHz - minLpHz) * Math.exp(-normT * dampRate);
    const a = 1 - Math.exp((-2 * Math.PI * dynLpHz) / sr);
    const attack = dtIdx < fadeLen ? (dtIdx / fadeLen) : 1.0;
    const env = Math.exp(-t * decayRate) * attack;

    // Slight smooth noise micro-dither keeps high-frequency tail free of metallic sparseness
    const grain = (rng() + rng() - 1.0) * 0.42;
    const raw = out[i] + grain;
    lp += a * (raw - lp);

    let y = hpCoeff * (hpPrevY + lp - hpPrevX);
    hpPrevX = lp;
    hpPrevY = y;

    if (mode === 'church') {
      let mSum = 0;
      for (let m = 0; m < CHURCH_MODES.length; m++) {
        const cm = CHURCH_MODES[m];
        mSum += Math.sin(2 * Math.PI * cm.hz * t + phaseOff + m * 1.13) * cm.amp;
      }
      y += mSum;
    }

    out[i] = y * env * tailGain;
  }
  for (let i = 0; i < startIdx; i++) out[i] = 0;
}

/**
 * Deterministic zero-asset true-stereo (LL, LR, RL, RR 4-channel matrix) acoustic impulse synthesizer.
 * Supports up to 4.2s at native hardware sample rate (44.1 / 48 / 96 / 192 kHz).
 * Returns { ll, lr, rl, rr, left, right, sampleRate, mode, durationSec }.
 */
export function synthesizeSoundfieldImpulse(modeId, sampleRate = 48000, roomSizeOrOpts = 0.5) {
  const mode = normalizeSoundfieldMode(modeId);
  const profile = SOUNDFIELD_ACOUSTIC_PROFILES[mode];
  const sr = Math.max(8000, Math.min(192000, Math.round(Number(sampleRate) || 48000)));

  if (mode === 'off' || !profile || profile.rt60Sec <= 0) {
    const empty = new Float32Array(0);
    return {
      ll: empty, lr: empty, rl: empty, rr: empty,
      left: empty, right: empty,
      sampleRate: sr,
      mode: 'off',
      durationSec: 0,
    };
  }

  let size = 0.5;
  let decayScaleOverride = null;
  let preDelayMsOverride = null;
  let earlyLate = profile.earlyLateDefault ?? 0.52;
  let hfDamping = profile.hfDampingDefault ?? 0.45;

  if (roomSizeOrOpts && typeof roomSizeOrOpts === 'object') {
    if (Number.isFinite(Number(roomSizeOrOpts.decayScale))) {
      decayScaleOverride = Math.max(0.4, Math.min(1.6, Number(roomSizeOrOpts.decayScale)));
    }
    if (Number.isFinite(Number(roomSizeOrOpts.roomSize))) {
      size = Math.max(0, Math.min(1, Number(roomSizeOrOpts.roomSize)));
    }
    if (Number.isFinite(Number(roomSizeOrOpts.preDelayMs))) {
      preDelayMsOverride = Math.max(0, Math.min(160, Number(roomSizeOrOpts.preDelayMs)));
    }
    if (Number.isFinite(Number(roomSizeOrOpts.earlyLateBalance))) {
      earlyLate = Math.max(0, Math.min(1, Number(roomSizeOrOpts.earlyLateBalance)));
    }
    if (Number.isFinite(Number(roomSizeOrOpts.hfDamping))) {
      hfDamping = Math.max(0, Math.min(1, Number(roomSizeOrOpts.hfDamping)));
    }
  } else {
    size = Math.max(0, Math.min(1, Number.isFinite(Number(roomSizeOrOpts)) ? Number(roomSizeOrOpts) : 0.5));
  }

  const decayScale = decayScaleOverride !== null ? decayScaleOverride : (0.65 + size * 0.70);
  const rt60 = Math.max(0.18, profile.rt60Sec * decayScale);
  const durationSec = Math.min(MAX_IR_DURATION_SEC, Math.max(0.25, rt60 * 1.12));
  const totalLen = Math.max(512, Math.floor(durationSec * sr));

  const ll = new Float32Array(totalLen);
  const lr = new Float32Array(totalLen);
  const rl = new Float32Array(totalLen);
  const rr = new Float32Array(totalLen);

  const seed = MODE_SEEDS[mode] || 0x12345678;
  const rngLL = mulberry32(seed);
  const rngLR = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const rngRL = mulberry32((seed ^ 0x85ebca6b) >>> 0);
  const rngRR = mulberry32((seed ^ 0xc2b2ae35) >>> 0);

  const preDelayMs = preDelayMsOverride !== null ? preDelayMsOverride : (profile.preDelayMs * decayScale);
  const preDelaySamples = Math.max(0, Math.min(totalLen - 128, Math.floor(preDelayMs * 0.001 * sr)));

  // Balance early vs late without starving tail energy
  const earlyGain = 0.55 + earlyLate * 0.90;
  const lateGain = (MODE_TAIL_GAIN[mode] || 0.75) * (0.65 + (1 - earlyLate) * 0.72);

  // HF damping scales progressive air-absorption low-pass ceiling
  const dampScale = 1.38 - hfDamping * 0.78;
  const baseLpHz = Math.max(1800, Math.min(18000, profile.lpHz * dampScale));
  const minLpHz = Math.max(600, baseLpHz * (mode === 'church' ? 0.18 : mode === 'hall' ? 0.22 : 0.32));

  // Direct vs cross-channel weights for true-stereo 4-channel matrix
  const crossScale = mode === 'church' ? 0.62 : mode === 'hall' ? 0.56 : mode === 'opera' ? 0.52 : mode === 'stadium' ? 0.58 : 0.44;
  const cellMs = mode === 'studio' ? 1.15 : mode === 'jazz' ? 1.35 : 1.75;

  fillVelvetTailChannel(ll, preDelaySamples, sr, rt60, baseLpHz, minLpHz, profile.hpHz, mode, lateGain * 0.88, rngLL, cellMs);
  fillVelvetTailChannel(rr, preDelaySamples, sr, rt60, baseLpHz, minLpHz, profile.hpHz, mode, lateGain * 0.88, rngRR, cellMs);
  fillVelvetTailChannel(lr, preDelaySamples, sr, rt60, baseLpHz * 0.94, minLpHz, profile.hpHz, mode, lateGain * crossScale, rngLR, cellMs * 1.07);
  fillVelvetTailChannel(rl, preDelaySamples, sr, rt60, baseLpHz * 0.94, minLpHz, profile.hpHz, mode, lateGain * crossScale, rngRL, cellMs * 1.11);

  // Inject 3D image-source geometric early reflections with binaural ITD spacing
  const injectMatrixTap = (msL, msR, gain, pan, hf = 1.0) => {
    const idxL = Math.floor(msL * 0.001 * sr);
    const idxR = Math.floor(msR * 0.001 * sr);
    const angle = (pan + 1) * 0.25 * Math.PI;
    const gL = gain * Math.cos(angle) * earlyGain;
    const gR = gain * Math.sin(angle) * earlyGain;
    const sm = 0.28 + (1 - hf) * 0.28; // wall damping smooths pulse slightly

    if (idxL >= 0 && idxL < totalLen - 2) {
      ll[idxL] += gL;
      ll[idxL + 1] += gL * sm;
      rl[idxL] += gL * 0.48;
      rl[idxL + 1] += gL * 0.48 * sm;
    }
    if (idxR >= 0 && idxR < totalLen - 2) {
      rr[idxR] += gR;
      rr[idxR + 1] += gR * sm;
      lr[idxR] += gR * 0.48;
      lr[idxR + 1] += gR * 0.48 * sm;
    }
  };

  const imgTaps = buildImageSourceReflections(profile, decayScale);
  for (let i = 0; i < imgTaps.length; i++) {
    const tp = imgTaps[i];
    injectMatrixTap(tp.tL * 1000, tp.tR * 1000, tp.gain * 0.42, tp.az, tp.hf);
  }

  // Venue-defining reflection clusters
  if (mode === 'opera') {
    for (let i = 0; i < OPERA_BALCONY_CLUSTER.length; i++) {
      const tp = OPERA_BALCONY_CLUSTER[i];
      injectMatrixTap(tp.ms * decayScale, (tp.ms + 0.42) * decayScale, tp.gain, tp.pan, 0.72);
    }
  } else if (mode === 'stadium') {
    for (let i = 0; i < STADIUM_SLAPBACKS.length; i++) {
      const sb = STADIUM_SLAPBACKS[i];
      injectMatrixTap(sb.ms * decayScale, (sb.ms + 0.65) * decayScale, sb.gain, sb.pan, 0.56);
    }
  }

  // Build collapsed 2-channel stereo IR view (left, right) for ConvolverNode & legacy tests
  const left = new Float32Array(totalLen);
  const right = new Float32Array(totalLen);
  const w = profile.width;
  const tailFade = Math.min(totalLen, Math.max(64, Math.floor(0.032 * sr)));

  for (let i = 0; i < totalLen; i++) {
    const fade = i >= totalLen - tailFade ? ((totalLen - 1 - i) / tailFade) : 1.0;

    ll[i] = Number.isFinite(ll[i]) ? ll[i] * fade : 0;
    lr[i] = Number.isFinite(lr[i]) ? lr[i] * fade : 0;
    rl[i] = Number.isFinite(rl[i]) ? rl[i] * fade : 0;
    rr[i] = Number.isFinite(rr[i]) ? rr[i] * fade : 0;

    const rawL = ll[i] + rl[i] * 0.52;
    const rawR = rr[i] + lr[i] * 0.52;
    const mid = 0.5 * (rawL + rawR);
    const side = 0.5 * (rawL - rawR) * w;
    left[i] = mid + side;
    right[i] = mid - side;
  }

  return { ll, lr, rl, rr, left, right, sampleRate: sr, mode, durationSec };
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

/* ---------------- Soft-Knee Brickwall Safety Limiter ---------------- */

export function makeSoftKneeLimiterCurve(length = 4097, ceiling = SAFETY_CEILING_LINEAR) {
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

/* ---------------- Float64 RBJ Audio EQ Cookbook Biquad Helpers ---------------- */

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
    b0 = 1 + alpha * A;
    b1 = -2 * cosw;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosw;
    a2 = 1 - alpha / A;
  }
  const invA0 = 1 / a0;
  return new Float64Array([b0 * invA0, b1 * invA0, b2 * invA0, a1 * invA0, a2 * invA0]);
}

function writeRbjCoeffsInto(out, offset, type, freqHz, qVal, gainDb, sampleRate) {
  const sr = Math.max(8000, sampleRate || 48000);
  const f0 = Math.max(10, Math.min(sr * 0.49, Number(freqHz) || 1000));
  const Q = Math.max(0.1, Math.min(20, Number(qVal) || 0.707));
  const db = Number.isFinite(Number(gainDb)) ? Number(gainDb) : 0;
  if (Math.abs(db) <= 1e-4) {
    out[offset] = 1;
    out[offset + 1] = 0;
    out[offset + 2] = 0;
    out[offset + 3] = 0;
    out[offset + 4] = 0;
    return false;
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
  } else {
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
  return true;
}

function applyBiquadInPlace(buf, c) {
  let z1 = 0, z2 = 0;
  const b0 = c[0], b1 = c[1], b2 = c[2], a1 = c[3], a2 = c[4];
  for (let i = 0; i < buf.length; i++) {
    const x = Number.isFinite(buf[i]) ? buf[i] : 0;
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    buf[i] = Number.isFinite(y) ? y : 0;
  }
}

/* ---------------- Quadrature LFO Stereo Chorus Tail Modulator ---------------- */

function applyQuadratureChorusInPlace(wetL, wetR, sampleRate) {
  const n = wetL.length;
  if (n < 64) return;
  const maxDelay = Math.max(8, Math.ceil(sampleRate * 0.004));
  const ringL = new Float32Array(maxDelay);
  const ringR = new Float32Array(maxDelay);
  const baseSamples = sampleRate * 0.0014;
  const depthSamplesA = sampleRate * 0.00038; // ±0.38ms pitch-safe LFO A
  const depthSamplesB = sampleRate * 0.00022; // ±0.22ms pitch-safe LFO B
  const wA = (2 * Math.PI * 0.35) / sampleRate;
  const wB = (2 * Math.PI * 0.52) / sampleRate;
  let idx = 0;

  for (let i = 0; i < n; i++) {
    const xL = wetL[i];
    const xR = wetR[i];
    ringL[idx] = xL;
    ringR[idx] = xR;

    const phA = wA * i;
    const phB = wB * i;
    // Quadrature L/R delay modulation eliminates static metallic comb ringing
    const dL = baseSamples + Math.sin(phA) * depthSamplesA + Math.sin(phB) * depthSamplesB;
    const dR = baseSamples + Math.cos(phA) * depthSamplesA + Math.cos(phB) * depthSamplesB;

    const readInterp = (ring, delay) => {
      let pos = idx - delay;
      while (pos < 0) pos += maxDelay;
      const i0 = Math.floor(pos) % maxDelay;
      const i1 = (i0 + 1) % maxDelay;
      const frac = pos - Math.floor(pos);
      return ring[i0] + (ring[i1] - ring[i0]) * frac;
    };

    const mL = readInterp(ringL, dL);
    const mR = readInterp(ringR, dR);
    // Subtle wet-only modulation blend preserves crisp early reflection attack
    wetL[i] = xL * 0.52 + mL * 0.48;
    wetR[i] = xR * 0.52 + mR * 0.48;

    idx++;
    if (idx >= maxDelay) idx = 0;
  }
}

/* ---------------- Fast True-Stereo Radix-2 Cooley-Tukey FFT Overlap-Add ---------------- */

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
  for (let i = 0; i < N; i += 2) {
    const i1 = i + 1;
    const tr = re[i1], ti = im[i1];
    re[i1] = re[i] - tr; im[i1] = im[i] - ti;
    re[i] += tr; im[i] += ti;
  }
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

function splitRealPairSpectrum(zRe, zIm, lRe, lIm, rRe, rIm, N) {
  lRe[0] = zRe[0]; lIm[0] = 0;
  rRe[0] = zIm[0]; rIm[0] = 0;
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
  lRe[half] = zRe[half]; lIm[half] = 0;
  rRe[half] = zIm[half]; rIm[half] = 0;
}

function getCachedTrueStereoPartitions(cacheKey, ir, B, N, plan, maxIrLen) {
  if (cacheKey) {
    const cached = _irSpectrumCache.get(cacheKey);
    if (cached && cached.irLen >= Math.min(ir.ll.length, maxIrLen)) return cached;
  }
  const irLen = Math.min(ir.ll.length, maxIrLen);
  const numIrBlocks = Math.ceil(irLen / B);
  const llRe = new Array(numIrBlocks), llIm = new Array(numIrBlocks);
  const rlRe = new Array(numIrBlocks), rlIm = new Array(numIrBlocks);
  const lrRe = new Array(numIrBlocks), lrIm = new Array(numIrBlocks);
  const rrRe = new Array(numIrBlocks), rrIm = new Array(numIrBlocks);
  const { zRe: tmpRe, zIm: tmpIm } = plan;

  for (let p = 0; p < numIrBlocks; p++) {
    const off = p * B;
    const len = Math.min(B, irLen - off);

    tmpRe.fill(0); tmpIm.fill(0);
    for (let i = 0; i < len; i++) {
      tmpRe[i] = ir.ll[off + i];
      tmpIm[i] = ir.rl[off + i];
    }
    fftInPlace(tmpRe, tmpIm, plan, false);
    llRe[p] = new Float64Array(N); llIm[p] = new Float64Array(N);
    rlRe[p] = new Float64Array(N); rlIm[p] = new Float64Array(N);
    splitRealPairSpectrum(tmpRe, tmpIm, llRe[p], llIm[p], rlRe[p], rlIm[p], N);

    tmpRe.fill(0); tmpIm.fill(0);
    for (let i = 0; i < len; i++) {
      tmpRe[i] = ir.lr[off + i];
      tmpIm[i] = ir.rr[off + i];
    }
    fftInPlace(tmpRe, tmpIm, plan, false);
    lrRe[p] = new Float64Array(N); lrIm[p] = new Float64Array(N);
    rrRe[p] = new Float64Array(N); rrIm[p] = new Float64Array(N);
    splitRealPairSpectrum(tmpRe, tmpIm, lrRe[p], lrIm[p], rrRe[p], rrIm[p], N);
  }

  const entry = { irLen, numIrBlocks, llRe, llIm, rlRe, rlIm, lrRe, lrIm, rrRe, rrIm };
  if (cacheKey) {
    if (_irSpectrumCache.size > 16) _irSpectrumCache.clear();
    _irSpectrumCache.set(cacheKey, entry);
  }
  return entry;
}

function fftConvolveTrueStereo(inL, inR, ir, outLen, irCacheKey = '') {
  const wetL = new Float32Array(outLen);
  const wetR = new Float32Array(outLen);
  const inLen = Math.min(inL.length, outLen);
  const irLen = Math.min(ir.ll.length, outLen);
  if (inLen === 0 || irLen === 0) return { wetL, wetR };

  const B = 8192;
  const N = 16384;
  const plan = getFftPlan(N);
  const numInBlocks = Math.ceil(inLen / B);
  const numOutBlocks = Math.ceil(outLen / B);

  const irParts = getCachedTrueStereoPartitions(
    irCacheKey ? `${irCacheKey}:ts4:${B}:${outLen}` : '',
    ir, B, N, plan, outLen,
  );
  const { numIrBlocks, llRe, llIm, rlRe, rlIm, lrRe, lrIm, rrRe, rrIm } = irParts;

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
    zRe.fill(0); zIm.fill(0);
    for (let i = 0; i < len; i++) {
      zRe[i] = inL[off + i];
      zIm[i] = inR[off + i];
    }
    fftInPlace(zRe, zIm, plan, false);
    xLRe[b] = new Float64Array(N); xLIm[b] = new Float64Array(N);
    xRRe[b] = new Float64Array(N); xRIm[b] = new Float64Array(N);
    splitRealPairSpectrum(zRe, zIm, xLRe[b], xLIm[b], xRRe[b], xRIm[b], N);
  }

  for (let ob = 0; ob < numOutBlocks; ob++) {
    accRe.fill(0); accIm.fill(0);
    const maxP = Math.min(numIrBlocks - 1, ob);
    const minP = Math.max(0, ob - (numInBlocks - 1));
    let any = false;
    for (let p = minP; p <= maxP; p++) {
      const ib = ob - p;
      if (xZero[ib]) continue;
      const xlr = xLRe[ib], xli = xLIm[ib];
      const xrr = xRRe[ib], xri = xRIm[ib];
      const hllr = llRe[p], hlli = llIm[p];
      const hrlr = rlRe[p], hrli = rlIm[p];
      const hlrr = lrRe[p], hlri = lrIm[p];
      const hrrr = rrRe[p], hrri = rrIm[p];
      for (let i = 0; i < N; i++) {
        // outL = xL*hLL + xR*hRL
        const yLr = (xlr[i] * hllr[i] - xli[i] * hlli[i]) + (xrr[i] * hrlr[i] - xri[i] * hrli[i]);
        const yLi = (xlr[i] * hlli[i] + xli[i] * hllr[i]) + (xrr[i] * hrli[i] + xri[i] * hrlr[i]);
        // outR = xL*hLR + xR*hRR
        const yRr = (xlr[i] * hlrr[i] - xli[i] * hlri[i]) + (xrr[i] * hrrr[i] - xri[i] * hrri[i]);
        const yRi = (xlr[i] * hlri[i] + xli[i] * hlrr[i]) + (xrr[i] * hrri[i] + xri[i] * hrrr[i]);
        // Pack IFFT(Y_L + j*Y_R) -> wetL + j*wetR
        accRe[i] += yLr - yRi;
        accIm[i] += yLi + yRr;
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
    this.decayScale = 1.0;
    this.preDelayMs = null; // null = preset default
    this.earlyLateBalance = 0.52;
    this.hfDamping = 0.48;

    this.eqGains = [0, 0, 0, 0, 0];
    this.eqFreqs = [...DEFAULT_EQ_FREQS];
    this.eqQs = [...DEFAULT_EQ_QS];
    this.graphicEq10 = new Array(10).fill(0);
    this.parametricEq4 = PARAMETRIC_DEFAULT_BANDS.map((b) => ({ ...b }));
    this.eqBypass = false;

    this.dbfb = false;
    this.dbfbFreq = 58;
    this.dbfbAmount = 0.75;
    this.dsee = false;
    this.stereoWidth = 1.0;
    this.crossfeedMode = 'off';
    this.abDry = false;
    this.outputSinkId = '';
    this.safetyCeilingDb = SAFETY_CEILING_DB;

    this.masteringKernel = new MasteringDspKernel(this.sampleRate);

    this._customIr = null;
    this._customIrMeta = null;
    this._customIrVersion = 0;
    this._calProfile = null;
    this.calBypass = false;

    this._irCache = new Map();
    this._bufferCache = new Map();
    this._limiterCurve = makeSoftKneeLimiterCurve(4097, SAFETY_CEILING_LINEAR);
    this._tfCoeffs = new Float64Array(32 * 5);
    this._tfCalCoeffs = new Float64Array(10 * 5);

    // Optional live WebAudio node handles (wired by SonoraAudioEngine or attachWebAudio)
    this.input = null;
    this.output = null;
    this.preBypassTap = null;
    this.limiterShaper = null;
    this._sfSplitter = null;
    this._sfSlots = null;
    this._activeSlot = 0;

    // Switchable post-limiter wet capture tap (created lazily only when enabled on a live AudioContext)
    this.wetCaptureDest = null;
    this._wetTapSource = null;
    this._wetConnectedSource = null;
    this._wetCaptureConnected = false;
    this._wetCaptureEnabled = false;
  }

  _irOptionsKey() {
    const dKey = Math.round(this.decayScale * 20) / 20;
    const pdKey = this.preDelayMs === null ? 'def' : Math.round(this.preDelayMs);
    const elKey = Math.round(this.earlyLateBalance * 20) / 20;
    const hfKey = Math.round(this.hfDamping * 20) / 20;
    return `${dKey}:${pdKey}:${elKey}:${hfKey}`;
  }

  getImpulse(modeId = this.soundfield, roomSizeOrOpts = undefined) {
    const mode = normalizeSoundfieldMode(modeId);
    if (mode === 'custom') {
      if (this._customIr) return this._customIr;
      const empty = new Float32Array(0);
      return {
        ll: empty, lr: empty, rl: empty, rr: empty,
        left: empty, right: empty,
        sampleRate: this.sampleRate,
        mode: 'custom',
        durationSec: 0,
      };
    }
    const opts = roomSizeOrOpts === undefined
      ? {
        decayScale: this.decayScale,
        preDelayMs: this.preDelayMs,
        earlyLateBalance: this.earlyLateBalance,
        hfDamping: this.hfDamping,
      }
      : roomSizeOrOpts;
    const key = typeof opts === 'object'
      ? `${mode}:${this.sampleRate}:${Math.round((opts.decayScale ?? this.decayScale) * 20) / 20}:${opts.preDelayMs ?? 'def'}:${Math.round((opts.earlyLateBalance ?? this.earlyLateBalance) * 20) / 20}:${Math.round((opts.hfDamping ?? this.hfDamping) * 20) / 20}`
      : `${mode}:${this.sampleRate}:${Math.round(Math.max(0, Math.min(1, opts)) * 20) / 20}`;
    let ir = this._irCache.get(key);
    if (!ir) {
      if (this._irCache.size > 24) this._irCache.clear();
      ir = synthesizeSoundfieldImpulse(mode, this.sampleRate, opts);
      this._irCache.set(key, ir);
    }
    return ir;
  }

  getAudioBuffer(ctx, modeId = this.soundfield, roomSizeOrOpts = undefined) {
    if (!ctx) return null;
    const mode = normalizeSoundfieldMode(modeId);
    if (mode === 'off') return null;
    const sr = ctx.sampleRate || this.sampleRate;
    if (mode === 'custom') {
      if (!this._customIr || !this._customIr.left.length) return null;
      const key = `custom:${sr}:v${this._customIrVersion}`;
      let buf = this._bufferCache.get(key);
      if (!buf) {
        buf = ctx.createBuffer(2, Math.max(2, this._customIr.left.length), sr);
        buf.getChannelData(0).set(this._customIr.left);
        buf.getChannelData(1).set(this._customIr.right);
        this._bufferCache.set(key, buf);
      }
      return buf;
    }
    const opts = roomSizeOrOpts === undefined
      ? {
        decayScale: this.decayScale,
        preDelayMs: this.preDelayMs,
        earlyLateBalance: this.earlyLateBalance,
        hfDamping: this.hfDamping,
      }
      : roomSizeOrOpts;
    const key = typeof opts === 'object'
      ? `${mode}:${sr}:${this._irOptionsKey()}`
      : `${mode}:${sr}:${Math.round(Math.max(0, Math.min(1, opts)) * 20) / 20}`;
    let buf = this._bufferCache.get(key);
    if (!buf) {
      if (this._bufferCache.size > 16) this._bufferCache.clear();
      const ir = synthesizeSoundfieldImpulse(mode, sr, opts);
      buf = ctx.createBuffer(2, Math.max(2, ir.left.length), sr);
      buf.getChannelData(0).set(ir.left);
      buf.getChannelData(1).set(ir.right);
      this._bufferCache.set(key, buf);
    }
    return buf;
  }

  _clearCustomCaches() {
    for (const key of this._bufferCache.keys()) {
      if (key.startsWith('custom:')) this._bufferCache.delete(key);
    }
    for (const key of _irSpectrumCache.keys()) {
      if (key.startsWith('custom:')) _irSpectrumCache.delete(key);
    }
  }

  setCustomImpulse(irData, meta = {}) {
    if (!irData) return this.clearCustomImpulse();
    const llSrc = irData.ll || irData.left;
    const rrSrc = irData.rr || irData.right || llSrc;
    if (!llSrc || !llSrc.length) {
      throw new Error('Invalid custom impulse response: empty channel data.');
    }
    const len = llSrc.length;
    const ll = new Float32Array(len);
    const rr = new Float32Array(len);
    const lr = new Float32Array(len);
    const rl = new Float32Array(len);
    const left = new Float32Array(len);
    const right = new Float32Array(len);
    ll.set(llSrc.subarray(0, len));
    rr.set(rrSrc.subarray(0, Math.min(len, rrSrc.length)));
    let hasCrossEnergy = false;
    if (irData.lr && irData.lr.length) {
      lr.set(irData.lr.subarray(0, Math.min(len, irData.lr.length)));
      for (let i = 0; i < lr.length; i++) if (Math.abs(lr[i]) > 1e-7) { hasCrossEnergy = true; break; }
    }
    if (irData.rl && irData.rl.length) {
      rl.set(irData.rl.subarray(0, Math.min(len, irData.rl.length)));
      if (!hasCrossEnergy) {
        for (let i = 0; i < rl.length; i++) if (Math.abs(rl[i]) > 1e-7) { hasCrossEnergy = true; break; }
      }
    }
    if (irData.left && irData.right && irData.left.length >= len && irData.right.length >= len) {
      left.set(irData.left.subarray(0, len));
      right.set(irData.right.subarray(0, len));
    } else {
      for (let i = 0; i < len; i++) {
        left[i] = ll[i] + 0.5 * rl[i];
        right[i] = rr[i] + 0.5 * lr[i];
      }
    }
    const sr = Number(irData.sampleRate) || this.sampleRate;
    const isTrueStereo4Ch = Boolean(irData.isTrueStereo4Ch || hasCrossEnergy);
    this._customIr = {
      ll,
      lr,
      rl,
      rr,
      left,
      right,
      sampleRate: sr,
      mode: 'custom',
      isTrueStereo4Ch,
      numChannels: irData.numChannels || (isTrueStereo4Ch ? 4 : 2),
      durationSec: irData.durationSec || (len / sr),
      rt60Sec: irData.rt60Sec ?? 0,
      peakLinear: irData.peakLinear ?? 0,
      peakDb: irData.peakDb ?? -120,
      normGainDb: irData.normGainDb ?? 0,
    };
    this._customIrVersion++;
    this._customIrMeta = {
      name: String(meta?.name || irData.name || 'Custom IR'),
      sampleRate: sr,
      numChannels: this._customIr.numChannels,
      isTrueStereo4Ch,
      durationSec: this._customIr.durationSec,
      rt60Sec: this._customIr.rt60Sec,
      peakLinear: this._customIr.peakLinear,
      peakDb: this._customIr.peakDb,
      normGainDb: this._customIr.normGainDb,
      version: this._customIrVersion,
    };
    this._clearCustomCaches();
    return this.getCustomImpulseMeta();
  }

  clearCustomImpulse() {
    this._customIr = null;
    this._customIrMeta = null;
    this._customIrVersion++;
    this._clearCustomCaches();
    if (this.soundfield === 'custom') {
      this.setSoundfield('off');
    }
    return null;
  }

  getCustomImpulseMeta() {
    return this._customIrMeta ? { ...this._customIrMeta } : null;
  }

  setCalibrationProfile(profile) {
    const valid = profile && profile.ok !== false && Array.isArray(profile.filters) && profile.filters.length > 0;
    this._calProfile = valid ? profile : null;
    this.masteringKernel.setCalibrationProfile(this._calProfile);
    return Boolean(this._calProfile);
  }

  clearCalibrationProfile() {
    this._calProfile = null;
    this.masteringKernel.clearCalibrationProfile();
    return false;
  }

  setCalibrationBypass(on) {
    this.calBypass = Boolean(on);
    this.masteringKernel.setCalibrationBypass(this.calBypass);
    return this.calBypass;
  }

  makeSoftKneeLimiterCurve(length = 4097) {
    if (length === 4097) return this._limiterCurve;
    return makeSoftKneeLimiterCurve(length, SAFETY_CEILING_LINEAR);
  }

  attachWebAudio(ctx, { inputNode = null, wetTargetNode = null, outputNode = null } = {}) {
    this.ctx = ctx;
    this.sampleRate = ctx?.sampleRate || this.sampleRate;
    this.masteringKernel.setSampleRate(this.sampleRate);
    this.input = inputNode;
    this.preBypassTap = inputNode;
    this.output = outputNode;

    if (!ctx || !inputNode || !outputNode) return this;
    const hasSplitMerge = typeof ctx.createChannelSplitter === 'function' && typeof ctx.createChannelMerger === 'function';
    this._sfSplitter = hasSplitMerge ? ctx.createChannelSplitter(2) : null;

    const makeSlot = () => {
      const convL = ctx.createConvolver();
      const convR = hasSplitMerge ? ctx.createConvolver() : null;
      convL.normalize = false;
      if (convR) convR.normalize = false;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      if (wetTargetNode) {
        if (this._sfSplitter && convR) {
          this._sfSplitter.connect(convL, 0);
          this._sfSplitter.connect(convR, 1);
          convL.connect(gain);
          convR.connect(gain);
        } else {
          convL.connect(gain);
        }
        gain.connect(wetTargetNode);
      }
      return { conv: convL, convL, convR, gain, mode: 'off' };
    };

    const limiterShaper = ctx.createWaveShaper();
    limiterShaper.oversample = '2x';
    limiterShaper.curve = this.makeSoftKneeLimiterCurve(4097);
    this.limiterShaper = limiterShaper;

    this._sfSlots = [makeSlot(), makeSlot()];
    return this;
  }

  get wetCaptureEnabled() {
    return this._wetCaptureEnabled;
  }

  /**
   * Registers the post-limiter/post-A/B-Dry output node (e.g. audioEngine.tapBus)
   * supplying live processed stereo audio for the wet capture stream.
   */
  attachPostLimiterTapSource(audioNode) {
    const next = audioNode || null;
    if (next === this._wetTapSource) return this._wetTapSource;
    const prevConnected = this._wetConnectedSource;
    this._wetTapSource = next;
    if (this._wetCaptureEnabled && this.wetCaptureDest) {
      if (prevConnected && prevConnected !== next) {
        try { prevConnected.disconnect(this.wetCaptureDest); } catch {}
        this._wetConnectedSource = null;
        this._wetCaptureConnected = false;
      }
      if (next && typeof next.connect === 'function') {
        next.connect(this.wetCaptureDest);
        this._wetConnectedSource = next;
        this._wetCaptureConnected = true;
      }
    }
    return this._wetTapSource;
  }

  ensureWetCaptureTap() {
    if (this.wetCaptureDest) return this.wetCaptureDest;
    if (!this.ctx || typeof this.ctx.createMediaStreamDestination !== 'function') {
      return null;
    }
    this.wetCaptureDest = this.ctx.createMediaStreamDestination();
    return this.wetCaptureDest;
  }

  setWetCaptureTapEnabled(enabled) {
    const on = Boolean(enabled);
    if (!on) {
      if (this._wetConnectedSource && this.wetCaptureDest) {
        try { this._wetConnectedSource.disconnect(this.wetCaptureDest); } catch {}
      }
      this._wetConnectedSource = null;
      this._wetCaptureConnected = false;
      this._wetCaptureEnabled = false;
      return false;
    }

    const dest = this.ensureWetCaptureTap();
    const src = this._wetTapSource || this.output;
    if (!dest || !src || typeof src.connect !== 'function') {
      this._wetCaptureEnabled = false;
      return false;
    }
    if (this._wetCaptureConnected && this._wetConnectedSource === src) {
      this._wetCaptureEnabled = true;
      return true;
    }
    if (this._wetConnectedSource && this._wetConnectedSource !== src) {
      try { this._wetConnectedSource.disconnect(dest); } catch {}
    }
    src.connect(dest);
    this._wetConnectedSource = src;
    this._wetCaptureConnected = true;
    this._wetCaptureEnabled = true;
    return true;
  }

  getWetCaptureStream() {
    return this.wetCaptureDest?.stream || null;
  }

  _buildTrueStereoSlotBuffers(ctx, ir) {
    const sr = ctx.sampleRate || this.sampleRate;
    const len = Math.max(2, ir.ll.length);
    const hasCross = Boolean(ir.isTrueStereo4Ch);
    if (!hasCross) {
      const stereo = ctx.createBuffer(2, len, sr);
      stereo.getChannelData(0).set(ir.left);
      stereo.getChannelData(1).set(ir.right);
      return { bufL: stereo, bufR: null };
    }
    // Feed ChannelSplitter(2) -> convL [LL, LR] + convR [RL, RR]
    const bufL = ctx.createBuffer(2, len, sr);
    bufL.getChannelData(0).set(ir.ll);
    bufL.getChannelData(1).set(ir.lr);
    const bufR = ctx.createBuffer(2, len, sr);
    bufR.getChannelData(0).set(ir.rl);
    bufR.getChannelData(1).set(ir.rr);
    return { bufL, bufR };
  }

  setSoundfield(modeId) {
    const mode = normalizeSoundfieldMode(modeId);
    this.soundfield = mode;
    const profile = SOUNDFIELD_ACOUSTIC_PROFILES[mode];
    if (profile && mode !== 'off' && mode !== 'custom' && this.preDelayMs === null) {
      this.earlyLateBalance = profile.earlyLateDefault ?? this.earlyLateBalance;
      this.hfDamping = profile.hfDampingDefault ?? this.hfDamping;
    }
    if (this.ctx && this._sfSlots) {
      const nextSlotIdx = 1 - this._activeSlot;
      const prevSlot = this._sfSlots[this._activeSlot];
      const nextSlot = this._sfSlots[nextSlotIdx];
      const now = this.ctx.currentTime;
      const fadeSec = 0.045;

      const noCustom = mode === 'custom' && !this._customIr;
      if (mode === 'off' || noCustom) {
        prevSlot.gain.gain.cancelScheduledValues(now);
        prevSlot.gain.gain.setTargetAtTime(0, now, fadeSec * 0.35);
        nextSlot.gain.gain.cancelScheduledValues(now);
        nextSlot.gain.gain.setTargetAtTime(0, now, fadeSec * 0.35);
        prevSlot.mode = 'off';
        nextSlot.mode = 'off';
      } else {
        if (nextSlot.convR && this._sfSplitter) {
          const ir = this.getImpulse(mode);
          if (ir && ir.ll && ir.ll.length) {
            const { bufL, bufR } = this._buildTrueStereoSlotBuffers(this.ctx, ir);
            nextSlot.convL.buffer = bufL;
            if (bufR) {
              nextSlot.convR.buffer = bufR;
            } else {
              const silent = this.ctx.createBuffer(1, 2, this.ctx.sampleRate || this.sampleRate);
              nextSlot.convR.buffer = silent;
            }
          }
        } else {
          const buf = this.getAudioBuffer(this.ctx, mode);
          if (buf) nextSlot.conv.buffer = buf;
        }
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

  setAcousticParams({
    decayScale,
    preDelayMs,
    earlyLateBalance,
    hfDamping,
    wetMix,
    stereoWidth,
  } = {}) {
    if (decayScale !== undefined && Number.isFinite(Number(decayScale))) {
      this.decayScale = Math.max(0.4, Math.min(1.6, Number(decayScale)));
      this.roomSize = Math.max(0, Math.min(1, (this.decayScale - 0.65) / 0.70));
    }
    if (preDelayMs !== undefined) {
      if (preDelayMs === null || preDelayMs === '') {
        this.preDelayMs = null;
      } else if (Number.isFinite(Number(preDelayMs))) {
        this.preDelayMs = Math.max(0, Math.min(160, Number(preDelayMs)));
      }
    }
    if (earlyLateBalance !== undefined && Number.isFinite(Number(earlyLateBalance))) {
      this.earlyLateBalance = Math.max(0, Math.min(1, Number(earlyLateBalance)));
    }
    if (hfDamping !== undefined && Number.isFinite(Number(hfDamping))) {
      this.hfDamping = Math.max(0, Math.min(1, Number(hfDamping)));
    }
    if (wetMix !== undefined && Number.isFinite(Number(wetMix))) {
      this.setSoundfieldMix(wetMix);
    }
    if (stereoWidth !== undefined && Number.isFinite(Number(stereoWidth))) {
      this.setStereoWidth(stereoWidth);
    }
    return this.getAcousticParams();
  }

  getAcousticParams() {
    const profile = SOUNDFIELD_ACOUSTIC_PROFILES[this.soundfield] || SOUNDFIELD_ACOUSTIC_PROFILES.hall;
    return {
      decayScale: this.decayScale,
      preDelayMs: this.preDelayMs !== null ? this.preDelayMs : (profile.preDelayMs * this.decayScale),
      preDelayOverrideMs: this.preDelayMs,
      earlyLateBalance: this.earlyLateBalance,
      hfDamping: this.hfDamping,
      wetMix: this.soundfieldMix,
      stereoWidth: this.stereoWidth,
    };
  }

  setSoundfieldMix(mix) {
    const n = Number(mix);
    this.soundfieldMix = Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
    return this.soundfieldMix;
  }

  setRoomSize(size) {
    const n = Number(size);
    this.roomSize = Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0.5));
    this.decayScale = 0.65 + this.roomSize * 0.70;
    return this.roomSize;
  }

  setGraphicEq10(gains) {
    if (!Array.isArray(gains) && !ArrayBuffer.isView(gains)) return this.graphicEq10;
    for (let i = 0; i < Math.min(10, gains.length); i++) {
      const n = Number(gains[i]);
      this.graphicEq10[i] = Math.max(-12, Math.min(12, Number.isFinite(n) ? n : 0));
    }
    this.masteringKernel.setGraphicEq10(this.graphicEq10);
    return this.graphicEq10;
  }

  setParametricEq4(bands) {
    if (!Array.isArray(bands)) return this.parametricEq4;
    for (let i = 0; i < Math.min(4, bands.length); i++) {
      const b = bands[i];
      if (!b || typeof b !== 'object') continue;
      const cur = this.parametricEq4[i];
      const next = {
        ...cur,
        ...(b.type ? { type: b.type } : {}),
        ...(b.freq !== undefined && Number.isFinite(Number(b.freq)) ? { freq: Math.max(20, Math.min(20000, Number(b.freq))) } : {}),
        ...(b.gainDb !== undefined && Number.isFinite(Number(b.gainDb)) ? { gainDb: Math.max(-18, Math.min(18, Number(b.gainDb))) } : {}),
        ...(b.q !== undefined && Number.isFinite(Number(b.q)) ? { q: Math.max(0.2, Math.min(16, Number(b.q))) } : {}),
      };
      this.parametricEq4[i] = next;
      this.masteringKernel.setParametricBand(i, next);
    }
    return this.parametricEq4;
  }

  setEqGains(gains) {
    return this.setEqBands(gains);
  }

  setEqBands(gains) {
    if (!Array.isArray(gains)) return this.eqGains;
    if (gains.length === 10) {
      this.setGraphicEq10(gains);
      return this.graphicEq10;
    }
    for (let i = 0; i < 5; i++) {
      if (gains[i] !== undefined) this.setEqGain(i, gains[i]);
    }
    this.masteringKernel.setEqGains5(this.eqGains);
    return this.eqGains;
  }

  setEqGain(idx, db) {
    if (idx < 0 || idx >= 5) return 0;
    const n = Number(db);
    this.eqGains[idx] = Math.max(-18, Math.min(18, Number.isFinite(n) ? n : 0));
    this.masteringKernel.setEqGains5(this.eqGains);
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
    this.masteringKernel.setBypassEq(this.eqBypass);
    return this.eqBypass;
  }

  setBassBoost(on, amountOrFreq) {
    return this.setDbfb(on, amountOrFreq);
  }

  setDbfb(on, amountOrFreq) {
    this.dbfb = Boolean(on);
    if (amountOrFreq !== undefined && Number.isFinite(Number(amountOrFreq))) {
      const v = Number(amountOrFreq);
      if (v > 2.0) this.dbfbFreq = Math.max(35, Math.min(180, v));
      else this.dbfbAmount = Math.max(0, Math.min(1, v));
    }
    this.masteringKernel.setDbfbParams({
      enabled: this.dbfb,
      freq: this.dbfbFreq,
      amount: this.dbfbAmount,
    });
    return this.dbfb;
  }

  setDbfbFrequency(hz) {
    const n = Number(hz);
    if (n === 70 || n === 120 || n === 58 || n === 62) {
      this.dbfbFreq = n;
    } else if (Number.isFinite(n)) {
      this.dbfbFreq = Math.max(35, Math.min(180, n));
    }
    this.masteringKernel.setDbfbParams({ freq: this.dbfbFreq });
    return this.dbfbFreq;
  }

  setDsee(on) {
    this.dsee = Boolean(on);
    this.masteringKernel.setDsee(this.dsee);
    return this.dsee;
  }

  setStereoWidth(w) {
    const n = Number(w);
    this.stereoWidth = Math.max(0, Math.min(1.8, Number.isFinite(n) ? n : 1.0));
    this.masteringKernel.setStereoWidth(this.stereoWidth);
    return this.stereoWidth;
  }

  setCrossfeedMode(mode) {
    const next = normalizeCrossfeedMode(mode);
    this.crossfeedMode = next;
    this.masteringKernel.setCrossfeedMode(next);
    return next;
  }

  getCrossfeedMode() {
    return this.crossfeedMode;
  }

  cycleCrossfeedMode() {
    const idx = CROSSFEED_MODES.indexOf(this.crossfeedMode);
    const next = CROSSFEED_MODES[(idx + 1) % CROSSFEED_MODES.length];
    return this.setCrossfeedMode(next);
  }

  setAbDry(on) {
    this.abDry = Boolean(on);
    this.masteringKernel.setAbDry(this.abDry);
    return this.abDry;
  }

  isBlockedOutputDevice(label) {
    return isVirtualCableOutputDevice(label);
  }

  setOutputSink(sinkId, { sinkLabel = '', captureLabel = '', bridgeActive = false } = {}) {
    const check = validateOutputSinkForCapture({
      captureLabel,
      sinkId,
      sinkLabel,
      bridgeActive,
    });
    if (!check.allowed) {
      return { ok: false, ...check };
    }
    this.outputSinkId = String(sinkId || '').trim();
    return { ok: true, sinkId: this.outputSinkId, ...check };
  }

  setDynamicEqEnabled(on) {
    const enabled = Boolean(on);
    this.dynEqEnabled = enabled;
    this.masteringKernel.setDynamicEqEnabled(enabled);
    return enabled;
  }

  setDynamicEqBand(idx, cfg) {
    this.masteringKernel.setDynamicEqBand(idx, cfg);
    const st = this.masteringKernel.getDynamicEqState();
    this.dynEqBands = st.bands;
    return st;
  }

  setDynamicEqBands(bands) {
    this.masteringKernel.setDynamicEqBands(bands);
    const st = this.masteringKernel.getDynamicEqState();
    this.dynEqBands = st.bands;
    return st;
  }

  getDynamicEqState() {
    return this.masteringKernel.getDynamicEqState();
  }

  setRoomEqProfile(rawInput, opts = {}) {
    if (!rawInput) {
      this.clearRoomEqProfile();
      return { ok: true, cleared: true };
    }
    const parsed = (typeof rawInput === 'object' && Array.isArray(rawInput.filters) && rawInput.ok !== false)
      ? rawInput
      : parseRoomEqProfile(rawInput, { sampleRate: this.sampleRate, ...opts });
    if (!parsed || !parsed.ok) {
      return parsed || { ok: false, error: 'Invalid Room EQ profile.', filters: [], preampDb: 0 };
    }
    this._roomEqProfile = parsed;
    this.masteringKernel.setRoomEqProfile(parsed);
    return parsed;
  }

  clearRoomEqProfile() {
    this._roomEqProfile = null;
    this.masteringKernel.clearRoomEqProfile();
  }

  setRoomEqBypass(on) {
    this.roomEqBypass = Boolean(on);
    this.masteringKernel.setRoomEqBypass(this.roomEqBypass);
    return this.roomEqBypass;
  }

  getRoomEqState() {
    const p = this._roomEqProfile;
    return {
      active: Boolean(p),
      bypass: Boolean(this.roomEqBypass),
      name: p?.name || '',
      format: p?.format || '',
      preampDb: p?.preampDb ?? 0,
      bandCount: p?.filters?.length ?? 0,
      summary: p?.summary || '',
      profile: p || null,
    };
  }

  bindCalibrationToSink(sinkId, binding) {
    return bindCalibrationToSink(sinkId, binding);
  }

  getCalibrationForSink(sinkId, sinkLabel = '') {
    return getCalibrationForSink(sinkId, sinkLabel);
  }

  unbindCalibrationFromSink(sinkId) {
    return unbindCalibrationFromSink(sinkId);
  }

  listSinkCalibrations() {
    return listSinkCalibrations();
  }

  getState() {
    const dyn = this.masteringKernel.getDynamicEqState();
    return {
      soundfield: this.soundfield,
      soundfieldMix: this.soundfieldMix,
      roomSize: this.roomSize,
      decayScale: this.decayScale,
      preDelayMs: this.preDelayMs,
      earlyLateBalance: this.earlyLateBalance,
      hfDamping: this.hfDamping,
      eqGains: [...this.eqGains],
      eqFreqs: [...this.eqFreqs],
      eqQs: [...this.eqQs],
      graphicEq10: [...this.graphicEq10],
      parametricEq4: this.parametricEq4.map((b) => ({ ...b })),
      eqBypass: this.eqBypass,
      calProfileActive: Boolean(this._calProfile),
      calBypass: this.calBypass,
      dynEqEnabled: dyn.enabled,
      dynEqBands: dyn.bands,
      roomEqProfileActive: Boolean(this._roomEqProfile),
      roomEqBypass: Boolean(this.roomEqBypass),
      roomEqPreampDb: this._roomEqProfile?.preampDb ?? 0,
      roomEqBandCount: this._roomEqProfile?.filters?.length ?? 0,
      roomEqName: this._roomEqProfile?.name || '',
      customIrMeta: this.getCustomImpulseMeta(),
      dbfb: this.dbfb,
      dbfbFreq: this.dbfbFreq,
      dbfbAmount: this.dbfbAmount,
      dsee: this.dsee,
      stereoWidth: this.stereoWidth,
      crossfeedMode: this.crossfeedMode,
      abDry: this.abDry,
      outputSinkId: this.outputSinkId,
      safetyCeilingDb: this.safetyCeilingDb,
    };
  }

  /**
   * Zero-GC analytical transfer response evaluator across arbitrary frequency grids.
   * Covers 5-band EQ, 10-band ISO GEQ, 4-band Mastering PEQ, active AutoEQ profile
   * (via evaluateAutoEqMagnitudeDb), Sony DBFB, DSEE, True-Stereo Soundfield decorrelation,
   * and strict 0.0 dB / 0.0 deg / 1.00 coherence flattening when abDry (masterBypass) is active.
   */
  evaluateAnalyticalTransferSpectrum(freqsHz, outGainDb = null, outPhaseDeg = null, outCoherence = null, opts = null) {
    const n = freqsHz ? freqsHz.length : 0;
    if (n === 0) {
      return { count: 0, abDry: false, soundfield: 'off', soundfieldMix: 0, maxAbsDb: 0, meanCoherence: 1 };
    }

    const o = opts && typeof opts === 'object' ? opts : null;
    const sr = Math.max(8000, Number(o?.sampleRate) || this.sampleRate || 48000);
    const abDry = o?.abDry !== undefined
      ? Boolean(o.abDry)
      : (o?.masterBypass !== undefined ? Boolean(o.masterBypass) : this.abDry);

    if (abDry) {
      for (let i = 0; i < n; i++) {
        if (outGainDb) outGainDb[i] = 0;
        if (outPhaseDeg) outPhaseDeg[i] = 0;
        if (outCoherence) outCoherence[i] = 1;
      }
      return { count: n, abDry: true, soundfield: 'off', soundfieldMix: 0, maxAbsDb: 0, meanCoherence: 1 };
    }

    const eqBypass = o?.eqBypass !== undefined ? Boolean(o.eqBypass) : this.eqBypass;
    const calBypass = o?.calBypass !== undefined ? Boolean(o.calBypass) : this.calBypass;
    const eqGains = o?.eqGains || this.eqGains;
    const eqFreqs = o?.eqFreqs || this.eqFreqs;
    const eqQs = o?.eqQs || this.eqQs;
    const geq10 = o?.graphicEq10 || this.graphicEq10;
    const peq4 = o?.parametricEq4 || this.parametricEq4;
    const calProfile = o?.calProfile !== undefined ? o.calProfile : (o?.calibrationProfile !== undefined ? o.calibrationProfile : this._calProfile);
    const dbfb = o?.dbfb !== undefined ? Boolean(o.dbfb) : this.dbfb;
    const dbfbFreq = Number.isFinite(Number(o?.dbfbFreq)) ? Number(o.dbfbFreq) : this.dbfbFreq;
    const dsee = o?.dsee !== undefined ? Boolean(o.dsee) : this.dsee;
    const sfMode = normalizeSoundfieldMode(o?.soundfield !== undefined ? o.soundfield : this.soundfield);
    const sfMixRaw = o?.soundfieldMix !== undefined ? Number(o.soundfieldMix) : this.soundfieldMix;
    const sfMix = sfMode === 'off' ? 0 : Math.max(0, Math.min(1, Number.isFinite(sfMixRaw) ? sfMixRaw : 0));
    const decayScale = Number.isFinite(Number(o?.decayScale)) ? Number(o.decayScale) : this.decayScale;
    const hfDamping = Number.isFinite(Number(o?.hfDamping)) ? Number(o.hfDamping) : this.hfDamping;

    const coeffs = this._tfCoeffs;
    let coeffCount = 0;

    if (!eqBypass) {
      if (eqGains && eqGains.length >= 5) {
        for (let b = 0; b < 5; b++) {
          const g = Number(eqGains[b]);
          if (!Number.isFinite(g) || Math.abs(g) <= 1e-4) continue;
          const off = coeffCount * 5;
          if (writeRbjCoeffsInto(coeffs, off, DEFAULT_EQ_TYPES[b], eqFreqs[b] ?? DEFAULT_EQ_FREQS[b], eqQs[b] ?? DEFAULT_EQ_QS[b], g, sr)) {
            coeffCount++;
          }
        }
      }
      if (geq10 && geq10.length >= 10) {
        for (let b = 0; b < 10; b++) {
          const g = Number(geq10[b]);
          if (!Number.isFinite(g) || Math.abs(g) <= 1e-4) continue;
          const off = coeffCount * 5;
          if (writeRbjCoeffsInto(coeffs, off, 'peaking', ISO_GRAPHIC_FREQS[b], 1.4142135623730951, g, sr)) {
            coeffCount++;
          }
        }
      }
      if (Array.isArray(peq4)) {
        for (let b = 0; b < Math.min(4, peq4.length); b++) {
          const bd = peq4[b];
          if (!bd) continue;
          const g = Number(bd.gainDb !== undefined ? bd.gainDb : bd.gain);
          if (!Number.isFinite(g) || Math.abs(g) <= 1e-4) continue;
          const off = coeffCount * 5;
          if (writeRbjCoeffsInto(coeffs, off, bd.type || 'peaking', bd.freq, bd.q, g, sr)) {
            coeffCount++;
          }
        }
      }
    }

    if (dbfb) {
      const off = coeffCount * 5;
      if (writeRbjCoeffsInto(coeffs, off, 'peaking', dbfbFreq, 1.15, 5.5, sr)) {
        coeffCount++;
      }
    }

    if (dsee) {
      const off = coeffCount * 5;
      if (writeRbjCoeffsInto(coeffs, off, 'highshelf', 10500, 0.707, 3.8, sr)) {
        coeffCount++;
      }
    }

    // Compile active AutoEQ calibration filters (up to 10) for zero-GC phase evaluation
    // while using evaluateAutoEqMagnitudeDb for the exact AutoEQ magnitude response.
    const calCoeffs = this._tfCalCoeffs;
    let calCoeffCount = 0;
    const useCal = Boolean(calProfile && !calBypass && calProfile.ok !== false && Array.isArray(calProfile.filters) && calProfile.filters.length > 0);
    if (useCal) {
      let seen = 0;
      for (let b = 0; b < calProfile.filters.length && seen < 10; b++) {
        const bd = calProfile.filters[b];
        if (!bd || bd.enabled === false) continue;
        seen++;
        const g = Number(bd.gainDb !== undefined ? bd.gainDb : bd.gain);
        if (!Number.isFinite(g) || Math.abs(g) <= 1e-4) continue;
        const off = calCoeffCount * 5;
        if (writeRbjCoeffsInto(calCoeffs, off, bd.type || 'peaking', bd.freq, bd.q, g, sr)) {
          calCoeffCount++;
        }
      }
    }

    const sfProfile = sfMode !== 'off' ? (SOUNDFIELD_ACOUSTIC_PROFILES[sfMode] || null) : null;
    const sfActive = sfMode !== 'off' && sfMix > 1e-4;
    let rtNorm = 0;
    let wetRatio = 0;
    let hpEff = 95;
    let lpEff = 7200;
    if (sfActive) {
      const baseRt = sfMode === 'custom' ? (this._customIrMeta?.rt60Sec || 1.4) : (sfProfile?.rt60Sec || 0.8);
      const effRt = Math.max(0, baseRt * decayScale);
      rtNorm = Math.min(1, effRt / 3.2);
      const dryGain = Math.cos(sfMix * Math.PI * 0.36);
      const wetGain = Math.sin(sfMix * Math.PI * 0.5) * 1.18;
      wetRatio = (wetGain * wetGain) / Math.max(1e-6, dryGain * dryGain + wetGain * wetGain);
      hpEff = sfProfile?.hpHz || 95;
      const dampScale = 1.38 - hfDamping * 0.78;
      lpEff = Math.max(1800, Math.min(18000, (sfProfile?.lpHz || 7200) * dampScale));
    }

    const twoPiOverSr = (2 * Math.PI) / sr;
    const radToDeg = 180 / Math.PI;
    let maxAbsDb = 0;
    let cohSum = 0;

    for (let i = 0; i < n; i++) {
      const rawF = Number(freqsHz[i]);
      const f = Number.isFinite(rawF) && rawF > 0 ? Math.min(sr * 0.495, Math.max(1, rawF)) : 20;
      const w = twoPiOverSr * f;
      const cos1 = Math.cos(w);
      const sin1 = Math.sin(w);
      const cos2 = Math.cos(2 * w);
      const sin2 = Math.sin(2 * w);

      let totalDb = 0;
      let totalRad = 0;

      for (let c = 0; c < coeffCount; c++) {
        const off = c * 5;
        const b0 = coeffs[off];
        const b1 = coeffs[off + 1];
        const b2 = coeffs[off + 2];
        const a1 = coeffs[off + 3];
        const a2 = coeffs[off + 4];
        const numR = b0 + b1 * cos1 + b2 * cos2;
        const numI = -(b1 * sin1 + b2 * sin2);
        const denR = 1 + a1 * cos1 + a2 * cos2;
        const denI = -(a1 * sin1 + a2 * sin2);
        const numSq = numR * numR + numI * numI;
        const denSq = Math.max(1e-24, denR * denR + denI * denI);
        totalDb += 10 * Math.log10(Math.max(1e-24, numSq / denSq));
        totalRad += Math.atan2(numI, numR) - Math.atan2(denI, denR);
      }

      if (useCal) {
        totalDb += evaluateAutoEqMagnitudeDb(calProfile, f, sr);
        for (let c = 0; c < calCoeffCount; c++) {
          const off = c * 5;
          const b0 = calCoeffs[off];
          const b1 = calCoeffs[off + 1];
          const b2 = calCoeffs[off + 2];
          const a1 = calCoeffs[off + 3];
          const a2 = calCoeffs[off + 4];
          const numR = b0 + b1 * cos1 + b2 * cos2;
          const numI = -(b1 * sin1 + b2 * sin2);
          const denR = 1 + a1 * cos1 + a2 * cos2;
          const denI = -(a1 * sin1 + a2 * sin2);
          totalRad += Math.atan2(numI, numR) - Math.atan2(denI, denR);
        }
      }

      let coh = 1.0;
      if (sfActive) {
        const fSq = f * f;
        const hpFactor = fSq / (fSq + hpEff * hpEff);
        const lpSq = lpEff * lpEff;
        const lpFactor = lpSq / (fSq + lpSq);
        const diffMask = hpFactor * lpFactor;
        const decorr = Math.min(0.92, wetRatio * (0.28 + 0.56 * rtNorm) * (0.35 + 0.65 * diffMask));
        coh = Math.max(0.08, Math.min(1.0, 1.0 - decorr));
      }

      if (!Number.isFinite(totalDb)) totalDb = 0;
      if (!Number.isFinite(totalRad)) totalRad = 0;
      let phaseDeg = totalRad * radToDeg;
      phaseDeg = ((phaseDeg + 180) % 360 + 360) % 360 - 180;

      if (outGainDb) outGainDb[i] = totalDb;
      if (outPhaseDeg) outPhaseDeg[i] = phaseDeg;
      if (outCoherence) outCoherence[i] = coh;

      const absDb = totalDb < 0 ? -totalDb : totalDb;
      if (absDb > maxAbsDb) maxAbsDb = absDb;
      cohSum += coh;
    }

    return {
      count: n,
      abDry: false,
      soundfield: sfMode,
      soundfieldMix: sfMix,
      maxAbsDb,
      meanCoherence: cohSum / n,
    };
  }

  /**
   * Run processOffline and return matched sanitized pre-DSP and processed post-DSP stereo buffers.
   */
  processOfflinePrePost(inputL, inputR, opts = {}) {
    const sr = Number(opts.sampleRate) || this.sampleRate || 48000;
    const len = inputL ? inputL.length : 0;
    const srcR = inputR && inputR.length === len ? inputR : inputL;
    const preLeft = new Float32Array(len);
    const preRight = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      preLeft[i] = Number.isFinite(inputL[i]) ? inputL[i] : 0;
      preRight[i] = Number.isFinite(srcR[i]) ? srcR[i] : 0;
    }
    const post = this.processOffline(preLeft, preRight, opts);
    return {
      preLeft,
      preRight,
      postLeft: post.left,
      postRight: post.right,
      left: post.left,
      right: post.right,
      peakLinear: post.peakLinear,
      sampleRate: sr,
    };
  }

  /**
   * Alias matching Track D specification (`processOfflineBuffer`).
   */
  processOfflineBuffer(inputL, inputR, opts = {}) {
    return this.processOffline(inputL, inputR, opts);
  }

  /**
   * Deterministic offline true-stereo DSP processor using 4-channel FFT overlap-add convolution,
   * quadrature LFO tail modulation (0.35 Hz / 0.52 Hz), 5-band parametric + 10-band ISO graphic +
   * 4-band mastering EQ, AutoEQ calibration bank, Sony DBFB dynamic bass, DSEE air shelf,
   * M/S width, and brickwall limiter.
   */
  processOffline(inputL, inputR, opts = {}) {
    const sr = Number(opts.sampleRate) || this.sampleRate || 48000;
    const len = inputL ? inputL.length : 0;
    const srcR = inputR && inputR.length === len ? inputR : inputL;
    const abDry = opts.abDry !== undefined ? Boolean(opts.abDry) : this.abDry;
    const includePre = Boolean(opts.includePre);

    const outL = new Float32Array(len);
    const outR = new Float32Array(len);
    const preLeft = includePre ? new Float32Array(len) : null;
    const preRight = includePre ? new Float32Array(len) : null;
    if (len === 0) {
      return includePre
        ? { left: outL, right: outR, preLeft, preRight, peakLinear: 0, sampleRate: sr }
        : { left: outL, right: outR, peakLinear: 0, sampleRate: sr };
    }

    // Unity A/B Dry bypass — exact unmodified passthrough
    if (abDry) {
      let peakLinear = 0;
      for (let i = 0; i < len; i++) {
        const l = Number.isFinite(inputL[i]) ? inputL[i] : 0;
        const r = Number.isFinite(srcR[i]) ? srcR[i] : 0;
        outL[i] = l;
        outR[i] = r;
        if (includePre) {
          preLeft[i] = l;
          preRight[i] = r;
        }
        const m = Math.max(Math.abs(l), Math.abs(r));
        if (m > peakLinear) peakLinear = m;
      }
      return includePre
        ? { left: outL, right: outR, preLeft, preRight, peakLinear, sampleRate: sr }
        : { left: outL, right: outR, peakLinear, sampleRate: sr };
    }

    for (let i = 0; i < len; i++) {
      const l = Number.isFinite(inputL[i]) ? inputL[i] : 0;
      const r = Number.isFinite(srcR[i]) ? srcR[i] : 0;
      outL[i] = l;
      outR[i] = r;
      if (includePre) {
        preLeft[i] = l;
        preRight[i] = r;
      }
    }

    // 1. 5-band parametric + 10-band ISO graphic + 4-band mastering EQ (Float64 DF2T)
    const eqBypass = opts.eqBypass !== undefined ? Boolean(opts.eqBypass) : this.eqBypass;
    if (!eqBypass) {
      for (let b = 0; b < 5; b++) {
        const g = this.eqGains[b];
        if (Math.abs(g) <= 1e-4) continue;
        const c = computeRbjCoeffs(DEFAULT_EQ_TYPES[b], this.eqFreqs[b], this.eqQs[b], g, sr);
        applyBiquadInPlace(outL, c);
        applyBiquadInPlace(outR, c);
      }
      for (let b = 0; b < 10; b++) {
        const g = this.graphicEq10[b];
        if (Math.abs(g) <= 1e-4) continue;
        const c = computeRbjCoeffs('peaking', ISO_GRAPHIC_FREQS[b], 1.4142135623730951, g, sr);
        applyBiquadInPlace(outL, c);
        applyBiquadInPlace(outR, c);
      }
      for (let b = 0; b < 4; b++) {
        const bd = this.parametricEq4[b];
        if (!bd || Math.abs(bd.gainDb) <= 1e-4) continue;
        const c = computeRbjCoeffs(bd.type, bd.freq, bd.q, bd.gainDb, sr);
        applyBiquadInPlace(outL, c);
        applyBiquadInPlace(outR, c);
      }
    }

    // 1b. Dedicated AutoEQ Calibration bank (orthogonal to eqBypass; bypassed only by calBypass or abDry)
    const calBypass = opts.calBypass !== undefined ? Boolean(opts.calBypass) : this.calBypass;
    if (this._calProfile && !calBypass && Array.isArray(this._calProfile.filters)) {
      const preDb = Number.isFinite(Number(this._calProfile.preampDb))
        ? Math.max(-24, Math.min(12, Number(this._calProfile.preampDb)))
        : 0;
      if (Math.abs(preDb) > 1e-4) {
        const preLin = Math.pow(10, preDb / 20);
        for (let i = 0; i < len; i++) {
          outL[i] *= preLin;
          outR[i] *= preLin;
        }
      }
      let calCount = 0;
      for (let b = 0; b < this._calProfile.filters.length && calCount < 10; b++) {
        const bd = this._calProfile.filters[b];
        if (!bd || bd.enabled === false) continue;
        calCount++;
        const g = Number(bd.gainDb !== undefined ? bd.gainDb : bd.gain);
        if (!Number.isFinite(g) || Math.abs(g) <= 1e-4) continue;
        const c = computeRbjCoeffs(bd.type || 'peaking', bd.freq, bd.q, g, sr);
        applyBiquadInPlace(outL, c);
        applyBiquadInPlace(outR, c);
      }
    }

    // 2. Sony DBFB dynamic bass contour (+5.5 dB shelf/peak + gentle even-harmonic sub warmth)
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

    // 4. Dry/wet true-stereo 4-channel (LL, LR, RL, RR) FFT overlap-add convolution + quadrature chorus modulation
    const sfMode = normalizeSoundfieldMode(opts.soundfield !== undefined ? opts.soundfield : this.soundfield);
    const sfMix = Math.max(0, Math.min(1, opts.soundfieldMix !== undefined ? Number(opts.soundfieldMix) : this.soundfieldMix));
    if (sfMode === 'custom' && sfMix > 1e-4 && this._customIr && this._customIr.ll.length > 0) {
      const cacheKey = `custom:${sr}:v${this._customIrVersion}`;
      const { wetL, wetR } = fftConvolveTrueStereo(outL, outR, this._customIr, len, cacheKey);
      const dryGain = Math.cos(sfMix * Math.PI * 0.36);
      const wetGain = Math.sin(sfMix * Math.PI * 0.5) * 1.18;
      for (let i = 0; i < len; i++) {
        outL[i] = outL[i] * dryGain + wetL[i] * wetGain;
        outR[i] = outR[i] * dryGain + wetR[i] * wetGain;
      }
    } else if (sfMode !== 'off' && sfMode !== 'custom' && sfMix > 1e-4) {
      const acOpts = opts.roomSize !== undefined
        ? opts.roomSize
        : {
          decayScale: this.decayScale,
          preDelayMs: this.preDelayMs,
          earlyLateBalance: this.earlyLateBalance,
          hfDamping: this.hfDamping,
        };
      const ir = (sr === this.sampleRate && opts.roomSize === undefined)
        ? this.getImpulse(sfMode)
        : synthesizeSoundfieldImpulse(sfMode, sr, acOpts);
      const cacheKey = `${sfMode}:${sr}:${typeof acOpts === 'object' ? this._irOptionsKey() : Math.round(Number(acOpts) * 20) / 20}`;
      const { wetL, wetR } = fftConvolveTrueStereo(outL, outR, ir, len, cacheKey);

      // Quadrature LFO chorus modulation across wet tail eliminates static metallic ringing
      if (opts.modulateTail !== false) {
        applyQuadratureChorusInPlace(wetL, wetR, sr);
      }

      const dryGain = Math.cos(sfMix * Math.PI * 0.36);
      const wetGain = Math.sin(sfMix * Math.PI * 0.5) * 1.18;
      for (let i = 0; i < len; i++) {
        outL[i] = outL[i] * dryGain + wetL[i] * wetGain;
        outR[i] = outR[i] * dryGain + wetR[i] * wetGain;
      }
    }

    // 5. M/S stereo width matrix (0.0 mono .. 1.8 ultra-wide)
    const w = this.stereoWidth;
    const applyWidth = Math.abs(w - 1.0) > 1e-4;
    const ll = 0.5 * (1 + w);
    const rl = 0.5 * (1 - w);
    const lr = 0.5 * (1 - w);
    const rr = 0.5 * (1 + w);

    // 5b. Binaural Headphone Crossfeed setup (matches MasteringDspKernel identically)
    const xfMode = normalizeCrossfeedMode(opts.crossfeedMode !== undefined ? opts.crossfeedMode : this.crossfeedMode);
    const doCrossfeed = xfMode !== 'off';
    let xfBufL = null;
    let xfBufR = null;
    let xfIdx = 0;
    let xfLpCoeff = 0;
    let xfGainCross = 0;
    let xfDelayInt = 0;
    let xfDelayFrac = 0;
    let xfLpDirL = 0;
    let xfLpDirR = 0;
    let xfLpDelL = 0;
    let xfLpDelR = 0;
    let xfShelfC = null;
    let sz1L = 0, sz2L = 0, sz1R = 0, sz2R = 0;
    if (doCrossfeed) {
      xfBufL = new Float64Array(256);
      xfBufR = new Float64Array(256);
      xfLpCoeff = 1 - Math.exp((-2 * Math.PI * 700) / sr);
      const tau = xfMode === 'monitors-60' ? 0.000300 : 0.000260;
      const delaySamples = Math.max(1, Math.min(254, tau * sr));
      xfDelayInt = Math.floor(delaySamples);
      xfDelayFrac = delaySamples - xfDelayInt;
      xfGainCross = xfMode === 'monitors-60' ? 0.30 : 0.22;
      const shelfGainDb = xfMode === 'monitors-60' ? 0.08 : 0.05;
      xfShelfC = computeRbjCoeffs('lowshelf', 180, 0.707, shelfGainDb, sr);
    }

    // 6. Soft-knee brickwall safety limiter strictly clamping <= SAFETY_CEILING_LINEAR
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
      if (doCrossfeed) {
        xfBufL[xfIdx] = l;
        xfBufR[xfIdx] = r;
        const i0 = (xfIdx - xfDelayInt) & 255;
        const i1 = (i0 - 1) & 255;
        const delXfL = xfBufL[i0] + (xfBufL[i1] - xfBufL[i0]) * xfDelayFrac;
        const delXfR = xfBufR[i0] + (xfBufR[i1] - xfBufR[i0]) * xfDelayFrac;
        xfIdx = (xfIdx + 1) & 255;

        xfLpDirL += (l - xfLpDirL) * xfLpCoeff;
        xfLpDirR += (r - xfLpDirR) * xfLpCoeff;
        xfLpDelL += (delXfL - xfLpDelL) * xfLpCoeff;
        xfLpDelR += (delXfR - xfLpDelR) * xfLpCoeff;

        const outXfL = l + xfGainCross * (xfLpDelR - xfLpDirL);
        const outXfR = r + xfGainCross * (xfLpDelL - xfLpDirR);

        const sb0 = xfShelfC[0], sb1 = xfShelfC[1], sb2 = xfShelfC[2], sa1 = xfShelfC[3], sa2 = xfShelfC[4];
        const ySL = sb0 * outXfL + sz1L;
        sz1L = sb1 * outXfL - sa1 * ySL + sz2L;
        sz2L = sb2 * outXfL - sa2 * ySL;

        const ySR = sb0 * outXfR + sz1R;
        sz1R = sb1 * outXfR - sa1 * ySR + sz2R;
        sz2R = sb2 * outXfR - sa2 * ySR;

        l = ySL;
        r = ySR;
      }
      l = softKneeSample(l, SAFETY_CEILING_LINEAR);
      r = softKneeSample(r, SAFETY_CEILING_LINEAR);
      outL[i] = l;
      outR[i] = r;
      const m = Math.max(Math.abs(l), Math.abs(r));
      if (m > peakLinear) peakLinear = m;
    }

    return includePre
      ? { left: outL, right: outR, preLeft, preRight, peakLinear, sampleRate: sr }
      : { left: outL, right: outR, peakLinear, sampleRate: sr };
  }
}
