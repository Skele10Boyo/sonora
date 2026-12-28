// Sonora Phase 11 — SDK Proof-of-Architecture Suite: 5K GLSL3 Physical-Optics Cinema 3D Scenes
// Built exclusively via defineSonoraPreset() + linkSonoraGlsl() + pbr-surface-kit.js + notes84/azimuth16.
//
// Scenes:
// 1. cin3d-cqt-harmonic-orrery      — 7-octave (84-node) logarithmic harmonic spiral sculpture
//    of brushed titanium & instanced optical quartz rods over a wet-obsidian planar mirror floor,
//    with consonant-interval (+12, +7, +4, +3) laser-caustic chord bridges displaced by azimuth16.
// 2. cin3d-anisotropic-caustic-prism — Dark optical laboratory bench housing machined Flint-glass
//    equilateral prisms, xenon arc collimator, grooved obsidian baffle plates, and 380–700 nm
//    Cauchy-dispersed spectral caustic ribbons governed by Snell refraction & Brewster/Schlick Fresnel.
//
// Named ES exports ONLY. Zero raw storage literals, zero DOM lookups, zero dynamic imports.
// Zero bare derivative shorthand; strict edge0 < edge1 in smoothstep; HDR clamped to [0.0, 48.0].
// Shared WeakMap PBR textures from pbr-surface-kit.js are NEVER disposed by scene .dispose().

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { linkSonoraGlsl } from './glsl-stdlib.js';
import {
  createPlanarReflection,
  computeReflectionResolution,
  REFLECTION_EXCLUDE_LAYER,
} from './planar-reflection.js';
import {
  getAnodizedBrushedMetal,
  getKnurledRotaryMetal,
  getMicroGrooveConcentricNormal,
  getStudioSoftboxEnvMap,
  createChamferedBoxGeometry,
  createMachinedRingGeometry,
} from './pbr-surface-kit.js';
import {
  defineSonoraPreset,
  getPresetOpticalOverrides,
} from './preset-sdk.js';

// ============================================================================
// CONSTANTS & ZERO-GC SCRATCH STATE
// ============================================================================

const CQT_NODE_COUNT = 84;
const PITCH_CLASSES = 12;
const OCTAVE_COUNT = 7;
const AZIMUTH_BANDS = 16;
const PI = Math.PI;
const TAU = Math.PI * 2.0;
const EQUILATERAL_APEX_RAD = Math.PI / 3.0;
const DEFAULT_CAUCHY_A = 1.618;
const DEFAULT_CAUCHY_B = 0.0115;
const DEFAULT_INCIDENCE_RAD = 0.84;

const CHORD_INTERVALS = Object.freeze([
  Object.freeze({ semitones: 12, kind: 0, label: 'octave' }),
  Object.freeze({ semitones: 7, kind: 1, label: 'fifth' }),
  Object.freeze({ semitones: 4, kind: 2, label: 'major3' }),
  Object.freeze({ semitones: 3, kind: 3, label: 'minor3' }),
]);

const ORRERY_PRESET_ID = 'cin3d-cqt-harmonic-orrery';
const ORRERY_CINEMA_MODE = 'cqt-harmonic-orrery';
const PRISM_PRESET_ID = 'cin3d-anisotropic-caustic-prism';
const PRISM_CINEMA_MODE = 'anisotropic-caustic-prism';

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _upY = new THREE.Vector3(0, 1, 0);
const _lookTarget = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _scaleV = new THREE.Vector3(1, 1, 1);
const _mat4 = new THREE.Matrix4();
const _tintColor = new THREE.Color(0xffffff);

const _nodeScratch = {
  binIndex: 0,
  pitchClass: 0,
  octave: 0,
  azimuthBand: 0,
  angleRad: 0,
  radius: 0,
  baseX: 0,
  baseZ: 0,
  x: 0,
  y: 0,
  z: 0,
  azimuth: 0,
  sideRatio: 0,
  azimuthOffsetX: 0,
  energy: 0,
  peak: 0,
  freqHz: 440,
  wavelengthNm: 550,
  glow: 0,
  scaleY: 1,
};

const _prismScratch = {
  wavelengthNm: 550,
  ior: 1.656,
  incidenceRad: DEFAULT_INCIDENCE_RAD,
  internalAngle1Rad: 0.466,
  internalAngle2Rad: 0.581,
  exitAngleRad: 1.14,
  deviationRad: 0.933,
  brewsterRad: 1.028,
  isTir: false,
  validRefraction: true,
  fresnelIn: 0.06,
  fresnelOut: 0.06,
  transmittance: 0.88,
};

// ============================================================================
// PURE NUMERIC & SANITIZATION HELPERS
// ============================================================================

function clamp(v, lo, hi, fallback = lo) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

function clamp01(v) {
  if (v === null || v === undefined || typeof v === 'boolean') return 0;
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : (n > 1 ? 1 : n);
}

function safeArr(arr, idx, lo = 0, hi = 1, fallback = 0) {
  if (!arr || idx < 0 || idx >= arr.length) return fallback;
  const n = Number(arr[idx]);
  if (!Number.isFinite(n)) return fallback;
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

function readMacro(src, camelKey, lowerKey, min, max, def) {
  if (!src || typeof src !== 'object') return def;
  const raw = src[camelKey] !== undefined ? src[camelKey] : src[lowerKey];
  return clamp(raw, min, max, def);
}

function computeStationaryFraming(aspect = 16 / 9, {
  heroHalfWidth = 10.5,
  heroHalfHeight = 5.4,
  vFovDeg = 42,
  margin = 1.12,
  minDist = 13.0,
  maxDist = 30.0,
} = {}) {
  const safeAspect = clamp(aspect, 0.75, 4.5, 16 / 9);
  const safeFov = clamp(vFovDeg, 24, 80, 42);
  const safeMargin = clamp(margin, 1.0, 1.8, 1.12);
  const tanV = Math.tan((safeFov * PI) / 360.0);
  const tanH = tanV * safeAspect;
  const distV = Math.max(0.5, heroHalfHeight) / Math.max(0.1, tanV);
  const distH = Math.max(0.5, heroHalfWidth) / Math.max(0.1, tanH);
  return clamp(Math.max(distV, distH) * safeMargin, minDist, maxDist, minDist);
}

function resolveTint(opts, targetColor) {
  const hex = opts?.colorTintHex ?? opts?.tintHex ?? null;
  const rawStr = opts?.colorTintStrength ?? opts?.tintStrength ?? 0;
  const strength = clamp01(rawStr);
  if (hex && strength > 0.001) {
    try {
      targetColor.set(hex);
      return strength;
    } catch {
      targetColor.setHex(0xffffff);
      return 0;
    }
  }
  targetColor.setHex(0xffffff);
  return 0;
}

function makeDisposalTracker() {
  const list = [];
  const seen = new Set();
  let disposed = false;
  return {
    track(obj) {
      if (obj && !seen.has(obj)) {
        seen.add(obj);
        list.push(obj);
      }
      return obj;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (let i = list.length - 1; i >= 0; i--) {
        try {
          list[i]?.dispose?.();
        } catch {
          // Guard idempotent teardown in headless or lost-context environments
        }
      }
      list.length = 0;
      seen.clear();
    },
    isDisposed() {
      return disposed;
    },
  };
}

function safeDisposeMaterialTextures() {
  // Intentionally no-op: shared WeakMap PBR textures from pbr-surface-kit.js must NEVER
  // be disposed inside individual scene .dispose() handlers.
}

function populateNormalizedAudio(dstNotes, dstPeaks, dstAz, dstSide, ballistics, audioData) {
  const bNotes = ballistics?.notes84;
  const aNotes = audioData?.cqt?.notes84 ?? audioData?.notes84;
  const bPeaks = ballistics?.notePeaks84;
  const bands64 = ballistics?.bands64;
  const specSmooth = audioData?.specSmooth;
  const freqMain = audioData?.freqMain;
  const bAz = ballistics?.azimuth16;
  const aAz = audioData?.cqt?.azimuth16 ?? audioData?.azimuth16;
  const bSide = ballistics?.sideRatio16;
  const aSide = audioData?.cqt?.sideRatio16 ?? audioData?.sideRatio16;

  const bass = clamp01(ballistics?.bass ?? audioData?.bass ?? 0);
  const mid = clamp01(ballistics?.mid ?? audioData?.mid ?? 0);
  const high = clamp01(ballistics?.high ?? audioData?.high ?? 0);
  const energy = clamp01(ballistics?.energy ?? audioData?.energy ?? 0);
  const lrBal = clamp(audioData?.lrBalance ?? 0, -1, 1, 0);

  for (let i = 0; i < CQT_NODE_COUNT; i++) {
    let val = 0;
    if (bNotes && bNotes.length >= CQT_NODE_COUNT) {
      val = safeArr(bNotes, i, 0, 1, 0);
    } else if (aNotes && aNotes.length >= CQT_NODE_COUNT) {
      val = safeArr(aNotes, i, 0, 1, 0);
    } else if (bands64 && bands64.length >= 16) {
      const fIdx = Math.min(bands64.length - 1, Math.floor((i / CQT_NODE_COUNT) * bands64.length));
      val = safeArr(bands64, fIdx, 0, 1, 0);
    } else if (specSmooth && specSmooth.length >= 16) {
      const u = i / (CQT_NODE_COUNT - 1);
      const sIdx = Math.min(specSmooth.length - 1, Math.floor(Math.pow(u, 1.45) * (specSmooth.length * 0.72)));
      val = safeArr(specSmooth, sIdx, 0, 1, 0);
    } else if (freqMain && freqMain.length >= 16) {
      const u = i / (CQT_NODE_COUNT - 1);
      const sIdx = Math.min(freqMain.length - 1, Math.floor(Math.pow(u, 1.45) * (freqMain.length * 0.72)));
      val = safeArr(freqMain, sIdx, 0, 255, 0) / 255.0;
    } else {
      const u = i / (CQT_NODE_COUNT - 1);
      val = clamp01(u < 0.33 ? bass : (u < 0.67 ? mid : high)) * (0.65 + 0.35 * energy);
    }
    dstNotes[i] = val;
    const pk = bPeaks && bPeaks.length >= CQT_NODE_COUNT ? safeArr(bPeaks, i, 0, 1, val) : val;
    dstPeaks[i] = Math.max(val, pk);
  }

  for (let b = 0; b < AZIMUTH_BANDS; b++) {
    let az = lrBal;
    if (bAz && bAz.length >= AZIMUTH_BANDS) {
      az = safeArr(bAz, b, -1, 1, 0);
    } else if (aAz && aAz.length >= AZIMUTH_BANDS) {
      az = safeArr(aAz, b, -1, 1, 0);
    }
    dstAz[b] = az;

    let side = 0;
    if (bSide && bSide.length >= AZIMUTH_BANDS) {
      side = safeArr(bSide, b, 0, 1, 0);
    } else if (aSide && aSide.length >= AZIMUTH_BANDS) {
      side = safeArr(aSide, b, 0, 1, 0);
    } else {
      side = Math.min(1, Math.abs(az) * 0.65);
    }
    dstSide[b] = side;
  }
}

function wavelengthForPitchClass(pitchClass) {
  // Smooth continuous optical mapping C (660 nm deep crimson) -> F# (515 nm cyan-emerald) -> B (405 nm violet)
  const u = ((pitchClass % 12) + 12) % 12;
  return 660.0 - (u / 11.0) * 255.0;
}

// ============================================================================
// PURE MATHEMATICAL HELPERS (EXPORTS FOR DETERMINISTIC UNIT TESTING)
// ============================================================================

/**
 * Pure deterministic evaluator for one node (binIndex 0..83, C1..B7) of the
 * CQT Harmonic Orrery logarithmic spiral sculpture.
 * Guarantees finite coordinates, exact radial pitch-class alignment (`bin % 12`),
 * monotonic octave height (`Math.floor(bin / 12)`), and stereo azimuth lateral displacement.
 */
export function evaluateCqtHarmonicOrreryNode(binIndex, audioState = null, macroValues = null, out = null) {
  const rawBin = Number(binIndex);
  const bin = Number.isFinite(rawBin)
    ? Math.max(0, Math.min(CQT_NODE_COUNT - 1, Math.floor(rawBin)))
    : 0;
  const pitchClass = bin % PITCH_CLASSES;
  const octave = Math.floor(bin / PITCH_CLASSES);
  const azimuthBand = Math.min(AZIMUTH_BANDS - 1, Math.floor((bin / CQT_NODE_COUNT) * AZIMUTH_BANDS));

  const notes = audioState?.notes84;
  const peaks = audioState?.notePeaks84;
  const azArr = audioState?.azimuth16;
  const sideArr = audioState?.sideRatio16;

  const energy = safeArr(notes, bin, 0, 1, 0);
  const peak = Math.max(energy, safeArr(peaks, bin, 0, 1, energy));
  const azimuth = safeArr(azArr, azimuthBand, -1, 1, 0);
  const sideRatio = safeArr(sideArr, azimuthBand, 0, 1, 0);
  const harmonicE = clamp01(audioState?.harmonicEnergy ?? 0);
  const sustain = readMacro(macroValues, 'harmonicSustain', 'harmonicsustain', 0.2, 2.5, 1.0);
  const azSpan = readMacro(macroValues, 'stereoAzimuthSpan', 'stereoazimuthspan', 0.0, 2.5, 1.0);

  // C sits at -PI/2 (front clock-face index), rotating clockwise cleanly across 12 pitch classes
  const angleRad = (pitchClass / PITCH_CLASSES) * TAU - PI * 0.5;
  const radius = 2.85 + (octave + pitchClass / PITCH_CLASSES) * 0.86;
  const baseX = Math.cos(angleRad) * radius;
  const baseZ = Math.sin(angleRad) * radius;
  const azimuthOffsetX = azimuth * azSpan * 1.95;

  // Energy lift capped at 0.08 < octave step 0.68 so octave tiers stay seated and strictly monotonic
  const yBase = 0.78 + octave * 0.68 + (pitchClass / PITCH_CLASSES) * 0.28;
  const freqHz = 440.0 * Math.pow(2.0, (bin - 45.0) / 12.0);
  const wavelengthNm = wavelengthForPitchClass(pitchClass);
  const glow = Math.min(4.0, (0.14 + energy * 1.15 + peak * 0.48 + harmonicE * 0.22) * (0.55 + 0.45 * sustain));
  const scaleY = 0.62 + octave * 0.06 + energy * 0.72 + peak * 0.26;
  const y = yBase + 0.5 * scaleY + energy * 0.08;

  const target = out || {
    binIndex: 0,
    pitchClass: 0,
    octave: 0,
    azimuthBand: 0,
    angleRad: 0,
    radius: 0,
    baseX: 0,
    baseZ: 0,
    x: 0,
    y: 0,
    z: 0,
    azimuth: 0,
    sideRatio: 0,
    azimuthOffsetX: 0,
    energy: 0,
    peak: 0,
    freqHz: 440,
    wavelengthNm: 550,
    glow: 0,
    scaleY: 1,
  };

  target.binIndex = bin;
  target.pitchClass = pitchClass;
  target.octave = octave;
  target.azimuthBand = azimuthBand;
  target.angleRad = angleRad;
  target.radius = radius;
  target.baseX = baseX;
  target.baseZ = baseZ;
  target.x = baseX + azimuthOffsetX;
  target.y = y;
  target.z = baseZ;
  target.azimuth = azimuth;
  target.sideRatio = sideRatio;
  target.azimuthOffsetX = azimuthOffsetX;
  target.energy = energy;
  target.peak = peak;
  target.freqHz = freqHz;
  target.wavelengthNm = wavelengthNm;
  target.glow = glow;
  target.scaleY = scaleY;
  return target;
}

/**
 * Pure Snell + Cauchy prism refraction evaluator for Flint-glass equilateral prisms.
 * `n(lambda) = cauchyA + cauchyB / (lambdaNm * 0.001)^2`.
 * Monotonically bends shorter blue wavelengths (380 nm) more than red (700 nm), with safe TIR clamping.
 */
export function evaluateCauchyPrismDispersion(
  wavelengthNm,
  incidenceRad = DEFAULT_INCIDENCE_RAD,
  cauchyA = DEFAULT_CAUCHY_A,
  cauchyB = DEFAULT_CAUCHY_B,
  apexRad = EQUILATERAL_APEX_RAD,
  out = null
) {
  const safeLambda = clamp(wavelengthNm, 250.0, 1200.0, 550.0);
  const lambdaUm = Math.max(0.2, safeLambda * 0.001);
  const safeA = clamp(cauchyA, 1.0, 3.5, DEFAULT_CAUCHY_A);
  const safeB = clamp(cauchyB, 0.0, 0.25, DEFAULT_CAUCHY_B);
  const ior = clamp(safeA + safeB / (lambdaUm * lambdaUm), 1.0, 4.0, DEFAULT_CAUCHY_A);

  const theta1 = clamp(incidenceRad, -1.52, 1.52, DEFAULT_INCIDENCE_RAD);
  const alpha = clamp(apexRad, 0.1, 2.4, EQUILATERAL_APEX_RAD);

  // Input facet: air (n0 = 1.0) -> Flint glass (ior)
  const sinTheta2 = clamp(Math.sin(theta1) / ior, -1.0, 1.0, 0.0);
  const theta2 = Math.asin(sinTheta2);
  const theta3 = alpha - theta2;

  // Exit facet: Flint glass (ior) -> air (n0 = 1.0)
  const rawSinTheta4 = ior * Math.sin(theta3);
  const isTir = !Number.isFinite(rawSinTheta4) || Math.abs(rawSinTheta4) >= 1.0;
  const clampedSinTheta4 = clamp(rawSinTheta4, -1.0, 1.0, 0.0);
  const theta4 = isTir
    ? ((rawSinTheta4 < 0 ? -1.0 : 1.0) * (PI * 0.5))
    : Math.asin(clampedSinTheta4);
  const deviationRad = theta1 + theta4 - alpha;
  const brewsterRad = Math.atan(ior);

  const f0 = Math.pow((ior - 1.0) / Math.max(1e-5, ior + 1.0), 2);
  const cosIn = clamp01(Math.cos(theta1));
  const fresnelIn = f0 + (1.0 - f0) * Math.pow(1.0 - cosIn, 5);
  let fresnelOut = 1.0;
  if (!isTir) {
    const cosOut = clamp01(Math.cos(theta4));
    fresnelOut = f0 + (1.0 - f0) * Math.pow(1.0 - cosOut, 5);
  }
  const transmittance = isTir ? 0.0 : clamp01((1.0 - fresnelIn) * (1.0 - fresnelOut));

  const target = out || {
    wavelengthNm: 550,
    ior: 1.656,
    incidenceRad: DEFAULT_INCIDENCE_RAD,
    internalAngle1Rad: 0,
    internalAngle2Rad: 0,
    exitAngleRad: 0,
    deviationRad: 0,
    brewsterRad: 0,
    isTir: false,
    validRefraction: true,
    fresnelIn: 0,
    fresnelOut: 0,
    transmittance: 0,
  };

  target.wavelengthNm = safeLambda;
  target.ior = ior;
  target.incidenceRad = theta1;
  target.internalAngle1Rad = theta2;
  target.internalAngle2Rad = theta3;
  target.exitAngleRad = theta4;
  target.deviationRad = deviationRad;
  target.brewsterRad = brewsterRad;
  target.isTir = isTir;
  target.validRefraction = !isTir;
  target.fresnelIn = fresnelIn;
  target.fresnelOut = fresnelOut;
  target.transmittance = transmittance;
  return target;
}

// ============================================================================
// SHARED GLSL3 SAFETY & TINTING BLOCK (LINKED VIA linkSonoraGlsl)
// ============================================================================

const GLSL3_OPTICS_SAFETY = /* glsl */ `
bool sonoraIsBad(float x) {
  return !(x == x) || abs(x) > 65000.0;
}
float sonoraSafeFloat(float x, float fb) {
  return sonoraIsBad(x) ? fb : x;
}
vec3 sonoraSafeVec3(vec3 v) {
  return vec3(
    sonoraIsBad(v.x) ? 0.0 : v.x,
    sonoraIsBad(v.y) ? 0.0 : v.y,
    sonoraIsBad(v.z) ? 0.0 : v.z
  );
}
vec3 sonoraSafeNormalize(vec3 v, vec3 fb) {
  vec3 s = sonoraSafeVec3(v);
  float l = length(s);
  return l > 1e-5 ? (s / l) : fb;
}
vec3 sanitizeHdr48(vec3 c) {
  vec3 s = sanitizeHdr3(sonoraSafeVec3(c), 48.0);
  return (s * 1.95) / (1.95 + s);
}
vec3 applyOpticalStageTint(vec3 col, vec3 tintColor, float tintStrength) {
  if (tintStrength <= 0.001) return col;
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  vec3 tinted = col * mix(vec3(1.0), tintColor * 1.16, 0.65) + tintColor * (lum * 0.12);
  float tLum = max(1e-4, dot(tinted, vec3(0.2126, 0.7152, 0.0722)));
  tinted *= clamp(lum / tLum, 0.72, 1.28);
  return mix(col, tinted, clamp(tintStrength, 0.0, 1.0));
}
`;

// ============================================================================
// SCENE 1: CQT HARMONIC ORRERY (`cin3d-cqt-harmonic-orrery`)
// ============================================================================

function createQuartzCrystalGeometry(isSoft) {
  const pts = [
    new THREE.Vector2(0.001, -0.50),
    new THREE.Vector2(0.115, -0.50),
    new THREE.Vector2(0.155, -0.42),
    new THREE.Vector2(0.140, 0.30),
    new THREE.Vector2(0.088, 0.45),
    new THREE.Vector2(0.001, 0.50),
  ];
  const geo = new THREE.LatheGeometry(pts, isSoft ? 6 : 6);
  geo.computeVertexNormals();
  return geo;
}

function createBridgeQuadGeometry(maxBridges) {
  const base = new THREE.PlaneGeometry(1.0, 1.0, 16, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.attributes.position = base.attributes.position;
  geo.attributes.uv = base.attributes.uv;
  base.dispose();
  geo.instanceCount = maxBridges;
  return geo;
}

export function buildCqtHarmonicOrreryScene(scene, library, options = {}) {
  const tracker = makeDisposalTracker();
  const track = (obj) => tracker.track(obj);
  const isSoft = Boolean(options.isSoftwareGl);
  const renderer = options.renderer || null;
  const sceneCamera = options.camera || null;

  const rootGroup = new THREE.Group();
  rootGroup.name = 'cqt-harmonic-orrery-root';
  if (scene) scene.add(rootGroup);

  if (scene) {
    scene.background = new THREE.Color(0x020408);
    scene.fog = new THREE.FogExp2(0x020408, 0.015);
    const studioEnvOrr = getStudioSoftboxEnvMap(renderer);
    if (studioEnvOrr) {
      scene.environment = studioEnvOrr;
      scene.environmentIntensity = 1.25;
    } else if (library?.envRT?.texture) {
      scene.environment = library.envRT.texture;
    }
  }

  // Shared WeakMap PBR texture sets (NEVER passed to track() / NEVER disposed here!)
  const titaniumSet = getAnodizedBrushedMetal(renderer, { finish: 'titanium', isSoftwareGl: isSoft });
  const gunmetalSet = getAnodizedBrushedMetal(renderer, { finish: 'gunmetal', isSoftwareGl: isSoft });
  const knurledSet = getKnurledRotaryMetal(renderer, { finish: 'gunmetal', isSoftwareGl: isSoft });
  safeDisposeMaterialTextures();

  // Studio optical rim lighting for brushed titanium & knurled collars
  const keyLight = new THREE.DirectionalLight(0xdcebff, 0.80);
  keyLight.position.set(10, 18, 12);
  const rimCool = new THREE.DirectionalLight(0x40cfff, 0.68);
  rimCool.position.set(-15, 9, -10);
  const rimWarm = new THREE.DirectionalLight(0xffb870, 0.55);
  rimWarm.position.set(16, 7, -8);
  const hemi = new THREE.HemisphereLight(0x284060, 0x05070c, 0.65);
  rootGroup.add(keyLight, rimCool, rimWarm, hemi);

  // Planar wet-obsidian mirror floor reflection pass (repo convention: createPlanarReflection)
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported: options.hdrFloatSupported !== false,
  }));

  // --- Draw 1: Dark Optical Chamber Backdrop Dome ---
  const domeGeo = track(new THREE.SphereGeometry(95, isSoft ? 28 : 48, isSoft ? 18 : 28));
  const domeMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uHarmonicEnergy: { value: 0.15 },
      uFastTransient: { value: 0.0 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      out vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: linkSonoraGlsl(/* glsl */ `
      precision highp float;
      #include <sonora/math>
      #include <sonora/blackbody>
      ${GLSL3_OPTICS_SAFETY}
      in vec3 vDir;
      out vec4 fragColor;
      uniform float uHarmonicEnergy;
      uniform float uFastTransient;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      void main() {
        vec3 d = sonoraSafeNormalize(vDir, vec3(0.0, 1.0, 0.0));
        float elev = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        float horizonGlow = exp(-abs(d.y) * 5.8);
        vec3 zenith = vec3(0.0018, 0.0032, 0.0072);
        vec3 nadir = vec3(0.0008, 0.0012, 0.0024);
        vec3 glowTint = mix(vec3(0.008, 0.022, 0.038), blackbodyKelvinToLinearRgb(6800.0) * 0.018, uHarmonicEnergy * 0.45);
        vec3 col = mix(nadir, zenith, hermite01(elev)) + glowTint * horizonGlow * (0.75 + uFastTransient * 0.35);
        col += filmicHashDither(gl_FragCoord.xy, 0.0) * (1.0 / 255.0);
        col = applyOpticalStageTint(col, uTintColor, uTintStrength);
        fragColor = vec4(sanitizeHdr48(col), 1.0);
      }
    `),
  }));
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.userData.aovHideInGeoPass = true;
  rootGroup.add(domeMesh);

  // --- Draw 2: Dark Brushed Titanium Architectural Spiral Armature ---
  const titaniumMat = track(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x6e7682),
    map: titaniumSet.map,
    normalMap: titaniumSet.normalMap,
    roughnessMap: titaniumSet.roughnessMap,
    anisotropyMap: titaniumSet.anisotropyMap,
    anisotropy: 0.85,
    metalness: 0.86,
    roughness: 0.56,
    normalScale: new THREE.Vector2(0.85, 0.85),
    clearcoat: 0.0,
    clearcoatRoughness: 0.32,
    envMapIntensity: 0.10,
  }));

  const plinthMat = track(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x6e7682),
    map: gunmetalSet.map,
    normalMap: gunmetalSet.normalMap,
    roughnessMap: gunmetalSet.roughnessMap,
    anisotropyMap: gunmetalSet.anisotropyMap,
    anisotropy: 0.76,
    metalness: 0.86,
    roughness: 0.56,
    normalScale: new THREE.Vector2(0.75, 0.75),
    envMapIntensity: 0.10,
  }));

  const armatureGroup = new THREE.Group();
  rootGroup.add(armatureGroup);

  // Concentric stepped plinth rings anchored on y = 0.0
  const outerRingGeo = track(createMachinedRingGeometry(8.78, 9.12, 0.28, 0.045, isSoft ? 64 : 128));
  const outerRing = new THREE.Mesh(outerRingGeo, plinthMat);
  outerRing.position.y = 0.14;
  armatureGroup.add(outerRing);

  const innerRingGeo = track(createMachinedRingGeometry(2.62, 2.88, 0.24, 0.036, isSoft ? 64 : 96));
  const innerRing = new THREE.Mesh(innerRingGeo, titaniumMat);
  innerRing.position.y = 0.12;
  armatureGroup.add(innerRing);

  // Continuous logarithmic helical titanium spine following the 84 rest socket bases
  const spiralPts = [];
  for (let i = 0; i < CQT_NODE_COUNT; i++) {
    const n = evaluateCqtHarmonicOrreryNode(i, null, null, _nodeScratch);
    spiralPts.push(new THREE.Vector3(n.baseX, Math.max(0.2, n.y - 0.50 * n.scaleY - 0.08), n.baseZ));
  }
  const spiralCurve = new THREE.CatmullRomCurve3(spiralPts);
  const spiralTubeGeo = track(new THREE.TubeGeometry(spiralCurve, isSoft ? 120 : 260, 0.075, isSoft ? 8 : 16, false));
  armatureGroup.add(new THREE.Mesh(spiralTubeGeo, titaniumMat));

  // 12 radial pitch-class spoke trusses (C through B) connecting inner hub to outer rim
  const spokeGeo = track(new THREE.CylinderGeometry(0.038, 0.048, 6.2, isSoft ? 12 : 24));
  spokeGeo.rotateZ(PI * 0.5);
  const spokeMesh = track(new THREE.InstancedMesh(spokeGeo, titaniumMat, PITCH_CLASSES));
  for (let pc = 0; pc < PITCH_CLASSES; pc++) {
    const ang = (pc / PITCH_CLASSES) * TAU - PI * 0.5;
    _vecA.set(Math.cos(ang) * 5.85, 0.08, Math.sin(ang) * 5.85);
    _quatA.setFromAxisAngle(_upY, -ang);
    _scaleV.set(1, 1, 1);
    _mat4.compose(_vecA, _quatA, _scaleV);
    spokeMesh.setMatrixAt(pc, _mat4);
  }
  spokeMesh.instanceMatrix.needsUpdate = true;
  armatureGroup.add(spokeMesh);

  // --- Draw 3: 84 Knurled Metal Resonator Socket Collets & Stanchions ---
  const colletMat = track(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x6e7682),
    map: knurledSet.map,
    normalMap: knurledSet.normalMap,
    roughnessMap: knurledSet.roughnessMap,
    anisotropyMap: knurledSet.anisotropyMap,
    anisotropy: 0.65,
    metalness: 0.86,
    roughness: 0.52,
    normalScale: new THREE.Vector2(1.15, 1.15),
    envMapIntensity: 0.45,
  }));
  const colletGeo = track(new THREE.CylinderGeometry(0.185, 0.215, 0.22, isSoft ? 16 : 36));
  const colletMesh = track(new THREE.InstancedMesh(colletGeo, colletMat, CQT_NODE_COUNT));
  const stemGeo = track(new THREE.CylinderGeometry(0.022, 0.034, 1.0, isSoft ? 10 : 18));
  const stemMesh = track(new THREE.InstancedMesh(stemGeo, plinthMat, CQT_NODE_COUNT));
  for (let i = 0; i < CQT_NODE_COUNT; i++) {
    const n = evaluateCqtHarmonicOrreryNode(i, null, null, _nodeScratch);
    const stemH = Math.max(0.25, n.y - 0.50 * n.scaleY - 0.08);
    _vecA.set(n.baseX, stemH * 0.5, n.baseZ);
    _quatA.identity();
    _scaleV.set(1, stemH, 1);
    _mat4.compose(_vecA, _quatA, _scaleV);
    stemMesh.setMatrixAt(i, _mat4);
  }
  stemMesh.instanceMatrix.needsUpdate = true;
  armatureGroup.add(colletMesh, stemMesh);

  // --- Draw 4: 84 Instanced Optical Quartz Resonator Rods (GLSL3 + stdlib) ---
  const quartzGeo = track(createQuartzCrystalGeometry(isSoft));
  const rodEnergyArr = new Float32Array(CQT_NODE_COUNT);
  const rodPeakArr = new Float32Array(CQT_NODE_COUNT);
  const rodAzimuthArr = new Float32Array(CQT_NODE_COUNT);
  const rodWavelengthArr = new Float32Array(CQT_NODE_COUNT);
  const rodPitchArr = new Float32Array(CQT_NODE_COUNT);
  const rodOctaveArr = new Float32Array(CQT_NODE_COUNT);

  for (let i = 0; i < CQT_NODE_COUNT; i++) {
    const pc = i % PITCH_CLASSES;
    const oct = Math.floor(i / PITCH_CLASSES);
    rodPitchArr[i] = pc;
    rodOctaveArr[i] = oct;
    rodWavelengthArr[i] = wavelengthForPitchClass(pc);
  }

  const rodEnergyAttr = new THREE.InstancedBufferAttribute(rodEnergyArr, 1);
  const rodPeakAttr = new THREE.InstancedBufferAttribute(rodPeakArr, 1);
  const rodAzimuthAttr = new THREE.InstancedBufferAttribute(rodAzimuthArr, 1);
  quartzGeo.setAttribute('aNoteEnergy', rodEnergyAttr);
  quartzGeo.setAttribute('aNotePeak', rodPeakAttr);
  quartzGeo.setAttribute('aNoteAzimuth', rodAzimuthAttr);
  quartzGeo.setAttribute('aWavelengthNm', new THREE.InstancedBufferAttribute(rodWavelengthArr, 1));
  quartzGeo.setAttribute('aPitchClass', new THREE.InstancedBufferAttribute(rodPitchArr, 1));
  quartzGeo.setAttribute('aOctave', new THREE.InstancedBufferAttribute(rodOctaveArr, 1));

  const quartzMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0.0 },
      uFastTransient: { value: 0.0 },
      uPunchGroove: { value: 0.0 },
      uHarmonicEnergy: { value: 0.15 },
      uPercussiveEnergy: { value: 0.0 },
      uHarmonicSustain: { value: 1.0 },
      uChordBrilliance: { value: 1.0 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      in float aNoteEnergy;
      in float aNotePeak;
      in float aNoteAzimuth;
      in float aWavelengthNm;
      in float aPitchClass;
      in float aOctave;

      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out vec2 vUv;
      out float vEnergy;
      out float vPeak;
      out float vAzimuth;
      out float vWavelength;
      out float vOctave;

      void main() {
        vUv = uv;
        vEnergy = aNoteEnergy;
        vPeak = aNotePeak;
        vAzimuth = aNoteAzimuth;
        vWavelength = aWavelengthNm;
        vOctave = aOctave;

        vec4 localPos = vec4(position, 1.0);
        vec3 n = normal;
        mat4 mWorld = modelMatrix;
        #ifdef USE_INSTANCING
          mWorld = modelMatrix * instanceMatrix;
        #endif
        vec4 wp = mWorld * localPos;
        vWorldPos = wp.xyz;
        vec3 nWorld = mWorld[0].xyz * (n.x / max(1e-5, dot(mWorld[0].xyz, mWorld[0].xyz)))
                    + mWorld[1].xyz * (n.y / max(1e-5, dot(mWorld[1].xyz, mWorld[1].xyz)))
                    + mWorld[2].xyz * (n.z / max(1e-5, dot(mWorld[2].xyz, mWorld[2].xyz)));
        vWorldNormal = normalize(nWorld);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: linkSonoraGlsl(/* glsl */ `
      precision highp float;
      #include <sonora/math>
      #include <sonora/optics_dispersion>
      #include <sonora/blackbody>
      ${GLSL3_OPTICS_SAFETY}

      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec2 vUv;
      in float vEnergy;
      in float vPeak;
      in float vAzimuth;
      in float vWavelength;
      in float vOctave;
      out vec4 fragColor;

      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uHarmonicEnergy;
      uniform float uPercussiveEnergy;
      uniform float uHarmonicSustain;
      uniform float uChordBrilliance;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      void main() {
        vec3 N = sonoraSafeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 V = sonoraSafeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

        float iorQuartz = cauchyIOR(vWavelength, 1.535, 0.0046);
        float fresnel = schlickFresnelIOR(ndv, 1.0, iorQuartz);
        float filmNm = 340.0 + vOctave * 34.0 + vEnergy * 165.0 + abs(vAzimuth) * 85.0;
        vec3 irid = thinFilmIridescence(ndv, filmNm, iorQuartz);
        vec3 specRgb = wavelengthToLinearRgb(vWavelength);

        float kelvin = clamp(2400.0 + vEnergy * 5400.0 + uFastTransient * 2800.0 + vOctave * 360.0, 1800.0, 14000.0);
        vec3 coreHeat = blackbodyKelvinToLinearRgb(kelvin);

        // Axial internal quartz core + crest peak-hold ring
        float coreBand = exp(-sqr((vUv.y - 0.5) * 2.25));
        float peakRing = exp(-sqr((vUv.y - clamp(0.18 + vPeak * 0.72, 0.18, 0.92)) * 22.0));
        float facetLit = safePow(max(0.0, dot(reflect(-normalize(vec3(0.55, 0.85, 0.65)), N), V)), 34.0);
        float rimLit = sqr(1.0 - ndv) * (0.45 + fresnel * 0.85);

        float excite = (0.14 + vEnergy * 1.45 + uHarmonicEnergy * 0.25) * (0.55 + 0.45 * uHarmonicSustain);
        vec3 col = mix(vec3(0.04, 0.09, 0.14), specRgb, 0.72) * (0.18 + rimLit * 0.78);
        col += mix(specRgb, coreHeat, 0.35 + vEnergy * 0.40) * coreBand * excite * (0.85 + uPunchGroove * 0.28);
        col += irid * fresnel * (0.42 + uFastTransient * 0.45 + uPercussiveEnergy * 0.32);
        col += coreHeat * peakRing * vPeak * (0.58 + 0.42 * uChordBrilliance);
        col += vec3(0.92, 0.96, 1.0) * facetLit * (0.32 + uFastTransient * 0.45);

        col += filmicHashDither(gl_FragCoord.xy, uTime) * (1.0 / 255.0);
        col = applyOpticalStageTint(col, uTintColor, uTintStrength);
        float alpha = clamp(0.46 + fresnel * 0.44 + vEnergy * 0.18, 0.35, 0.98);
        fragColor = vec4(sanitizeHdr48(col), alpha);
      }
    `),
  }));

  const quartzMesh = track(new THREE.InstancedMesh(quartzGeo, quartzMat, CQT_NODE_COUNT));
  quartzMesh.frustumCulled = false;
  quartzMesh.renderOrder = 3;
  rootGroup.add(quartzMesh);

  // --- Draw 5: Consonant Interval (+12, +7, +4, +3) Laser-Caustic Chord Bridges ---
  const bridgePairs = [];
  for (let i = 0; i < CQT_NODE_COUNT; i++) {
    for (let k = 0; k < CHORD_INTERVALS.length; k++) {
      const targetIdx = i + CHORD_INTERVALS[k].semitones;
      if (targetIdx < CQT_NODE_COUNT) {
        bridgePairs.push({ a: i, b: targetIdx, kind: CHORD_INTERVALS[k].kind });
      }
    }
  }
  const bridgeCount = bridgePairs.length;
  const brStartArr = new Float32Array(bridgeCount * 3);
  const brEndArr = new Float32Array(bridgeCount * 3);
  const brCtrlArr = new Float32Array(bridgeCount * 3);
  const brColorArr = new Float32Array(bridgeCount * 3);
  const brIntenArr = new Float32Array(bridgeCount);
  const brAzShiftArr = new Float32Array(bridgeCount);

  const brGeo = track(createBridgeQuadGeometry(bridgeCount));
  const brStartAttr = new THREE.InstancedBufferAttribute(brStartArr, 3);
  const brEndAttr = new THREE.InstancedBufferAttribute(brEndArr, 3);
  const brCtrlAttr = new THREE.InstancedBufferAttribute(brCtrlArr, 3);
  const brColorAttr = new THREE.InstancedBufferAttribute(brColorArr, 3);
  const brIntenAttr = new THREE.InstancedBufferAttribute(brIntenArr, 1);
  const brAzAttr = new THREE.InstancedBufferAttribute(brAzShiftArr, 1);
  brGeo.setAttribute('aStart', brStartAttr);
  brGeo.setAttribute('aEnd', brEndAttr);
  brGeo.setAttribute('aCtrl', brCtrlAttr);
  brGeo.setAttribute('aColor', brColorAttr);
  brGeo.setAttribute('aIntensity', brIntenAttr);
  brGeo.setAttribute('aAzimuthShift', brAzAttr);

  const bridgeMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uFastTransient: { value: 0.0 },
      uPunchGroove: { value: 0.0 },
      uChordBrilliance: { value: 1.0 },
      uBeamWidth: { value: 0.055 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      in vec3 aStart;
      in vec3 aEnd;
      in vec3 aCtrl;
      in vec3 aColor;
      in float aIntensity;
      in float aAzimuthShift;

      out vec2 vUv;
      out vec3 vColor;
      out float vIntensity;
      out float vAzShift;

      uniform float uBeamWidth;

      void main() {
        vUv = uv;
        vColor = aColor;
        vIntensity = aIntensity;
        vAzShift = aAzimuthShift;

        float t = clamp(position.x + 0.5, 0.0, 1.0);
        float invT = 1.0 - t;
        vec3 curvePt = invT * invT * aStart + 2.0 * invT * t * aCtrl + t * t * aEnd;
        vec3 tangent = 2.0 * invT * (aCtrl - aStart) + 2.0 * t * (aEnd - aCtrl);
        float tLen = length(tangent);
        vec3 dir = tLen > 1e-5 ? (tangent / tLen) : vec3(1.0, 0.0, 0.0);

        vec3 toCam = cameraPosition - curvePt;
        vec3 side = cross(dir, toCam);
        float sLen = length(side);
        vec3 perp = sLen > 1e-5 ? (side / sLen) : vec3(0.0, 1.0, 0.0);

        float width = uBeamWidth * (0.45 + 0.85 * min(1.5, aIntensity)) * (aIntensity > 0.01 ? 1.0 : 0.0);
        vec3 wp = curvePt + perp * (position.y * width);
        vUv = vec2(t, position.y + 0.5);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: linkSonoraGlsl(/* glsl */ `
      precision highp float;
      #include <sonora/math>
      #include <sonora/optics_dispersion>
      #include <sonora/blackbody>
      ${GLSL3_OPTICS_SAFETY}

      in vec2 vUv;
      in vec3 vColor;
      in float vIntensity;
      in float vAzShift;
      out vec4 fragColor;

      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uChordBrilliance;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      void main() {
        if (vIntensity <= 0.004) discard;
        float across = (vUv.y - 0.5) * 2.0;
        float split = 0.08 + abs(vAzShift) * 0.14;
        float coreR = exp(-sqr((across - split) * 6.5));
        float coreG = exp(-sqr(across * 7.2));
        float coreB = exp(-sqr((across + split) * 6.5));
        vec3 causticSplit = vec3(coreR, coreG, coreB);

        float halo = exp(-sqr(across) * 3.8) * 0.055;
        float endFade = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x));
        float pulse = 0.68 + 0.72 * exp(-sqr((fract(vUv.x * 1.4 - uTime * 2.15) - 0.5) * 6.5)) * (0.25 + uFastTransient * 0.72 + uPunchGroove * 0.36);
        vec3 whiteHot = blackbodyKelvinToLinearRgb(7600.0) * coreG * 0.09;
        vec3 col = (vColor * (causticSplit * 0.78 + halo) + whiteHot) * endFade * pulse * vIntensity * (0.095 + 0.16 * uChordBrilliance);
        col = applyOpticalStageTint(col, uTintColor, uTintStrength);
        fragColor = vec4(sanitizeHdr48(col), 1.0);
      }
    `),
  }));
  const bridgeMesh = track(new THREE.Mesh(brGeo, bridgeMat));
  bridgeMesh.frustumCulled = false;
  bridgeMesh.renderOrder = 4;
  rootGroup.add(bridgeMesh);

  // --- Draw 6: Wet-Obsidian Planar Mirror Floor (2560x1440 target budget on 5K; scaled on soft GL) ---
  const floorGeo = track(new THREE.PlaneGeometry(72, 56));
  floorGeo.rotateX(-PI * 0.5);
  const floorMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      tReflection: { value: planarRefl.texture },
      uTextureMatrix: { value: planarRefl.textureMatrix },
      uTime: { value: 0.0 },
      uReflectivity: { value: 1.0 },
      uPunchGroove: { value: 0.0 },
      uHarmonicEnergy: { value: 0.15 },
      uFastTransient: { value: 0.0 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform mat4 uTextureMatrix;
      out vec4 vReflectCoord;
      out vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vReflectCoord = uTextureMatrix * wp;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: linkSonoraGlsl(/* glsl */ `
      precision highp float;
      #include <sonora/math>
      #include <sonora/sdf_aa>
      #include <sonora/optics_dispersion>
      #include <sonora/blackbody>
      ${GLSL3_OPTICS_SAFETY}

      in vec4 vReflectCoord;
      in vec3 vWorldPos;
      out vec4 fragColor;

      uniform sampler2D tReflection;
      uniform float uTime;
      uniform float uReflectivity;
      uniform float uPunchGroove;
      uniform float uHarmonicEnergy;
      uniform float uFastTransient;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      void main() {
        vec2 p = vWorldPos.xz;
        float r = length(p);
        vec3 V = sonoraSafeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        float dist = length(cameraPosition - vWorldPos);

        // Derivative-AA architectural pitch-class clock rings & wet-obsidian slabs (zero bare deriv shorthand)
        float slabGrid = aaGrid(p, 3.2, 1.0);
        float ringInner = aaLine(r - 2.85, 1.4);
        float ringOuter = aaLine(r - 8.95, 1.6);
        float octStep = aaLine(fract((r - 2.85) / 0.86) - 0.5, 1.1) * step(2.6, r) * (1.0 - step(9.35, r));
        float ang = atan(p.y, p.x);
        float spoke = aaLine(sin(ang * 6.0) * max(1.0, r) * 0.16, 1.15) * step(2.7, r) * (1.0 - step(9.2, r));

        float ripple = sin(r * 2.8 - uTime * 2.6) * 0.0022 * (0.20 + uPunchGroove * 0.85 + uFastTransient * 0.55);
        vec3 N = sonoraSafeNormalize(vec3(ripple * p.x * 0.12, 1.0, ripple * p.y * 0.12), vec3(0.0, 1.0, 0.0));

        vec2 projUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
        vec2 reflUv = clamp(projUv + N.xz * 0.020, vec2(0.002), vec2(0.998));
        vec3 refl = sonoraSafeVec3(texture(tReflection, reflUv).rgb);
        vec3 reflBlur = 0.5 * (
          sonoraSafeVec3(texture(tReflection, clamp(reflUv + vec2(0.0, 0.0028), vec2(0.002), vec2(0.998))).rgb) +
          sonoraSafeVec3(texture(tReflection, clamp(reflUv - vec2(0.0, 0.0028), vec2(0.002), vec2(0.998))).rgb)
        );
        refl = mix(refl, reflBlur, 0.24);

        float ndv = clamp(dot(N, V), 0.02, 1.0);
        float fresnel = schlickFresnelIOR(ndv, 1.0, 1.52);
        float reflWeight = (0.30 + 0.68 * fresnel) * clamp(uReflectivity, 0.0, 2.0);
        float distFade = exp(-sqr(dist * 0.020));

        vec3 baseObs = vec3(0.0012, 0.0018, 0.0036);
        vec3 inlayCol = mix(vec3(0.04, 0.16, 0.24), blackbodyKelvinToLinearRgb(4200.0) * 0.14, uHarmonicEnergy * 0.5);
        vec3 col = baseObs + vec3(0.003, 0.005, 0.009) * slabGrid * distFade;
        col += inlayCol * (ringInner * 0.35 + ringOuter * 0.42 + octStep * 0.14 + spoke * 0.18) * distFade;
        col += refl * reflWeight * (1.0 - slabGrid * 0.24) * distFade;

        col += filmicHashDither(gl_FragCoord.xy, uTime) * (1.0 / 255.0);
        col = applyOpticalStageTint(col, uTintColor, uTintStrength);
        fragColor = vec4(sanitizeHdr48(col), 1.0);
      }
    `),
  }));
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = 0.0;
  floorMesh.renderOrder = 1;
  rootGroup.add(floorMesh);

  // --- Draw 7: Ambient Harmonic Quartz Dust Motes (excluded from planar reflection) ---
  const moteCount = isSoft ? 1000 : 4200;
  const motePos = new Float32Array(moteCount * 3);
  const moteSeed = new Float32Array(moteCount * 2);
  for (let i = 0; i < moteCount; i++) {
    const phi = i * 2.3999632;
    const frac = (i + 0.5) / moteCount;
    const rad = 1.6 + Math.sqrt(frac) * 11.8;
    const h = 0.4 + ((i * 0.6180339887) % 1.0) * 8.2;
    motePos[i * 3] = Math.cos(phi) * rad;
    motePos[i * 3 + 1] = h;
    motePos[i * 3 + 2] = Math.sin(phi) * rad;
    moteSeed[i * 2] = (i % PITCH_CLASSES);
    moteSeed[i * 2 + 1] = (i * 0.381966) % 1.0;
  }
  const moteGeo = track(new THREE.BufferGeometry());
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(moteSeed, 2));
  const moteMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uHarmonicEnergy: { value: 0.15 },
      uFastTransient: { value: 0.0 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      in vec2 aSeed;
      uniform float uTime;
      uniform float uFastTransient;
      uniform float uPixelRatio;
      out float vPitch;
      out float vTwinkle;
      void main() {
        vec3 p = position;
        float drift = uTime * (0.14 + aSeed.y * 0.18);
        p.y = mod(p.y + drift * 0.35, 8.6) + 0.3;
        p.x += sin(uTime * 0.35 + aSeed.x * 1.7) * 0.16;
        p.z += cos(uTime * 0.31 + aSeed.y * 6.2831) * 0.16;
        vPitch = aSeed.x;
        vTwinkle = 0.45 + 0.55 * sin(uTime * 1.9 + aSeed.y * 25.1);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float zDist = max(2.0, -mv.z);
        gl_PointSize = clamp((10.0 + uFastTransient * 5.0) * uPixelRatio / zDist, 1.0, 2.8);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: linkSonoraGlsl(/* glsl */ `
      precision highp float;
      #include <sonora/math>
      #include <sonora/optics_dispersion>
      ${GLSL3_OPTICS_SAFETY}
      in float vPitch;
      in float vTwinkle;
      out vec4 fragColor;
      uniform float uHarmonicEnergy;
      uniform float uFastTransient;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d2 = dot(c, c);
        if (d2 > 0.25) discard;
        float core = exp(-d2 * 24.0);
        float wl = 660.0 - (vPitch / 11.0) * 255.0;
        vec3 rgb = wavelengthToLinearRgb(wl);
        vec3 col = rgb * core * vTwinkle * (0.18 + uHarmonicEnergy * 0.35 + uFastTransient * 0.24);
        fragColor = vec4(sanitizeHdr48(col), 1.0);
      }
    `),
  }));
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.layers.set(REFLECTION_EXCLUDE_LAYER);
  motePoints.frustumCulled = false;
  rootGroup.add(motePoints);

  // Pre-allocated audio/node state arrays (ZERO per-frame allocations)
  const notesBuf = new Float32Array(CQT_NODE_COUNT);
  const peaksBuf = new Float32Array(CQT_NODE_COUNT);
  const azBuf = new Float32Array(AZIMUTH_BANDS);
  const sideBuf = new Float32Array(AZIMUTH_BANDS);
  const nodeStates = new Array(CQT_NODE_COUNT);
  for (let i = 0; i < CQT_NODE_COUNT; i++) {
    nodeStates[i] = evaluateCqtHarmonicOrreryNode(i, null, null);
  }
  const evalAudioScratch = {
    notes84: notesBuf,
    notePeaks84: peaksBuf,
    azimuth16: azBuf,
    sideRatio16: sideBuf,
    harmonicEnergy: 0,
    percussiveEnergy: 0,
  };
  const macroCache = {
    chordBridgeBrilliance: 1.0,
    harmonicSustain: 1.0,
    stereoAzimuthSpan: 1.0,
    mirrorFloorReflectivity: 1.0,
  };

  function applyOverrides(src) {
    if (!src) return;
    macroCache.chordBridgeBrilliance = readMacro(src, 'chordBridgeBrilliance', 'chordbridgebrilliance', 0.1, 2.5, 1.0);
    macroCache.harmonicSustain = readMacro(src, 'harmonicSustain', 'harmonicsustain', 0.2, 2.5, 1.0);
    macroCache.stereoAzimuthSpan = readMacro(src, 'stereoAzimuthSpan', 'stereoazimuthspan', 0.0, 2.5, 1.0);
    macroCache.mirrorFloorReflectivity = readMacro(src, 'mirrorFloorReflectivity', 'mirrorfloorreflectivity', 0.0, 2.0, 1.0);
  }
  applyOverrides(getPresetOpticalOverrides(ORRERY_PRESET_ID)?.macros);

  let activeBridgeCount = 0;
  let lastReflectRes = isSoft ? '640x360' : '2560x1440';
  let frameCounter = 0;
  const _savedDrawSize = new THREE.Vector2();

  // Seed initial matrices once so frame 0 renders crisply even before first update()
  function syncOrreryNodes(time, fastTr, punch, harmE, percE) {
    for (let i = 0; i < CQT_NODE_COUNT; i++) {
      const ns = evaluateCqtHarmonicOrreryNode(i, evalAudioScratch, macroCache, nodeStates[i]);
      rodEnergyArr[i] = ns.energy;
      rodPeakArr[i] = ns.peak;
      rodAzimuthArr[i] = ns.azimuth;

      _vecA.set(ns.x, ns.y, ns.z);
      _quatA.setFromAxisAngle(_upY, -ns.angleRad);
      _scaleV.set(0.95 + ns.energy * 0.22, ns.scaleY, 0.95 + ns.energy * 0.22);
      _mat4.compose(_vecA, _quatA, _scaleV);
      quartzMesh.setMatrixAt(i, _mat4);

      _vecB.set(ns.x, ns.y - 0.50 * ns.scaleY, ns.z);
      _scaleV.set(1.0, 1.0, 1.0);
      _mat4.compose(_vecB, _quatA, _scaleV);
      colletMesh.setMatrixAt(i, _mat4);
    }
    quartzMesh.instanceMatrix.needsUpdate = true;
    colletMesh.instanceMatrix.needsUpdate = true;
    rodEnergyAttr.needsUpdate = true;
    rodPeakAttr.needsUpdate = true;
    rodAzimuthAttr.needsUpdate = true;

    let activeCount = 0;
    const idleFloor = 0.08 + 0.06 * Math.sin(time * 0.65);
    for (let idx = 0; idx < bridgeCount; idx++) {
      const pair = bridgePairs[idx];
      const na = nodeStates[pair.a];
      const nb = nodeStates[pair.b];
      const pairE = Math.sqrt(Math.max(0, na.energy * nb.energy));
      const baseStrength = pairE > 0.04 ? Math.min(1.8, pairE * 2.15 + harmE * 0.25) : (pair.kind <= 1 ? idleFloor * (0.45 + 0.55 * harmE) : 0.0);
      const o = idx * 3;

      brStartArr[o] = na.x;
      brStartArr[o + 1] = na.y + 0.14;
      brStartArr[o + 2] = na.z;
      brEndArr[o] = nb.x;
      brEndArr[o + 1] = nb.y + 0.14;
      brEndArr[o + 2] = nb.z;

      const avgAz = (na.azimuth + nb.azimuth) * 0.5;
      const archLift = (pair.kind === 0 ? 1.35 : (pair.kind === 1 ? 0.92 : 0.58)) + punch * 0.24;
      brCtrlArr[o] = (na.x + nb.x) * 0.5 + avgAz * macroCache.stereoAzimuthSpan * 1.15;
      brCtrlArr[o + 1] = (na.y + nb.y) * 0.5 + archLift;
      brCtrlArr[o + 2] = (na.z + nb.z) * 0.5;

      if (pair.kind === 0) {
        // +12 Octave: champagne-gold harmonic anchor
        brColorArr[o] = 1.45; brColorArr[o + 1] = 1.12; brColorArr[o + 2] = 0.58;
      } else if (pair.kind === 1) {
        // +7 Perfect Fifth: sapphire-cyan caustic arc
        brColorArr[o] = 0.22; brColorArr[o + 1] = 1.18; brColorArr[o + 2] = 1.65;
      } else if (pair.kind === 2) {
        // +4 Major Third: emerald-aqua bridge
        brColorArr[o] = 0.18; brColorArr[o + 1] = 1.42; brColorArr[o + 2] = 0.96;
      } else {
        // +3 Minor Third: violet spectral filament
        brColorArr[o] = 0.96; brColorArr[o + 1] = 0.34; brColorArr[o + 2] = 1.58;
      }

      const inten = baseStrength * (0.65 + 0.35 * macroCache.harmonicSustain) * (1.0 + fastTr * 0.25 + percE * 0.15);
      brIntenArr[idx] = inten;
      brAzShiftArr[idx] = avgAz;
      if (inten > 0.01) activeCount++;
    }
    activeBridgeCount = activeCount;
    brStartAttr.needsUpdate = true;
    brEndAttr.needsUpdate = true;
    brCtrlAttr.needsUpdate = true;
    brColorAttr.needsUpdate = true;
    brIntenAttr.needsUpdate = true;
    brAzAttr.needsUpdate = true;
  }
  syncOrreryNodes(0, 0, 0, 0.2, 0);

  return {
    id: ORRERY_PRESET_ID,
    cinemaMode: ORRERY_CINEMA_MODE,
    group: rootGroup,
    camera: sceneCamera,
    tier: SCALE_TIERS.TIER_3_OPTICAL,
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 42,
    vFovDeg: 42,
    exposure: 0.72,
    chromatic: 0.0009,
    vignette: 0.28,
    grain: 0.009,
    anamorphic: 0.10,
    anamorphicTint: 0x7fd8ff,
    bloom: { threshold: 1.72, strength: 0.09, radius: 0.22 },
    initialTime: 2.2,
    stationaryCamera: true,
    cameraConfig: { baseDist: 26.5, heroHalfWidth: 11.2, margin: 1.16, minFactor: 0.92, maxFactor: 1.50 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: ORRERY_CINEMA_MODE,
      architecture: 'cqt-84-quartz-spiral-orrery',
      nodeCount: CQT_NODE_COUNT,
      octaveCount: OCTAVE_COUNT,
      bridgeCapacity: bridgeCount,
      activeBridges: activeBridgeCount,
      dustMotes: moteCount,
      reflectionBudget: lastReflectRes,
      usesPlanarReflection: true,
      usesStdlibGlsl: true,
      usesPbrSurfaceKit: true,
      stationaryCamera: true,
      macroValues: { ...macroCache },
      hdrClampMax: 48.0,
      disposed: tracker.isDisposed(),
    }),
    setMacroValues(partial) {
      applyOverrides(partial);
    },
    resize(width, height) {
      const w = Math.max(128, Math.round(Number(width) || 1920));
      const h = Math.max(96, Math.round(Number(height) || 1080));
      const budget = computeReflectionResolution(w, h, 0, isSoft);
      lastReflectRes = `${budget.width}x${budget.height}`;
      if (planarRefl.renderTarget && typeof planarRefl.renderTarget.setSize === 'function') {
        planarRefl.renderTarget.setSize(budget.width, budget.height);
      }
    },
    warmup() {},
    preRender(r, cam, { qualityTier = 0, isSoftwareGl: sw = isSoft } = {}) {
      if (tracker.isDisposed() || !r || !scene) return;
      if (typeof r.getDrawingBufferSize === 'function') {
        r.getDrawingBufferSize(_savedDrawSize);
        if (_savedDrawSize.x > 0 && _savedDrawSize.y > 0) {
          const budget = computeReflectionResolution(_savedDrawSize.x, _savedDrawSize.y, qualityTier, sw);
          lastReflectRes = `${budget.width}x${budget.height}`;
        }
      }
      planarRefl.render(r, scene, cam || sceneCamera, floorMesh, { qualityTier, isSoftwareGl: sw });
    },
    update(opts = {}) {
      if (tracker.isDisposed()) return {};
      const b = opts.ballistics;
      const ad = opts.audioData;
      const explicitMacros = opts.macros ?? opts.macroValues;
      if (explicitMacros) {
        applyOverrides(explicitMacros);
      } else if ((frameCounter % 30) === 0) {
        applyOverrides(getPresetOpticalOverrides(ORRERY_PRESET_ID)?.macros);
      }
      frameCounter += 1;

      const t = Number.isFinite(b?.simTime) ? b.simTime : (Number.isFinite(opts.t) ? opts.t : frameCounter * 0.01667);
      const fastTr = clamp01(b?.fastTransient ?? ad?.fastTransient ?? 0);
      const punch = clamp01(b?.punchGroove ?? ad?.punchGroove ?? 0);
      const harmE = clamp01(b?.harmonicEnergy ?? ad?.cqt?.harmonicEnergy ?? ad?.harmonicEnergy ?? b?.mid ?? 0.15);
      const percE = clamp01(b?.percussiveEnergy ?? ad?.cqt?.percussiveEnergy ?? ad?.percussiveEnergy ?? fastTr);

      populateNormalizedAudio(notesBuf, peaksBuf, azBuf, sideBuf, b, ad);
      evalAudioScratch.harmonicEnergy = harmE;
      evalAudioScratch.percussiveEnergy = percE;

      syncOrreryNodes(t, fastTr, punch, harmE, percE);

      const tintStr = resolveTint(opts, _tintColor);

      domeMat.uniforms.uHarmonicEnergy.value = harmE;
      domeMat.uniforms.uFastTransient.value = fastTr;
      domeMat.uniforms.uTintColor.value.copy(_tintColor);
      domeMat.uniforms.uTintStrength.value = tintStr;

      quartzMat.uniforms.uTime.value = t;
      quartzMat.uniforms.uFastTransient.value = fastTr;
      quartzMat.uniforms.uPunchGroove.value = punch;
      quartzMat.uniforms.uHarmonicEnergy.value = harmE;
      quartzMat.uniforms.uPercussiveEnergy.value = percE;
      quartzMat.uniforms.uHarmonicSustain.value = macroCache.harmonicSustain;
      quartzMat.uniforms.uChordBrilliance.value = macroCache.chordBridgeBrilliance;
      quartzMat.uniforms.uTintColor.value.copy(_tintColor);
      quartzMat.uniforms.uTintStrength.value = tintStr;

      bridgeMat.uniforms.uTime.value = t;
      bridgeMat.uniforms.uFastTransient.value = fastTr;
      bridgeMat.uniforms.uPunchGroove.value = punch;
      bridgeMat.uniforms.uChordBrilliance.value = macroCache.chordBridgeBrilliance;
      bridgeMat.uniforms.uTintColor.value.copy(_tintColor);
      bridgeMat.uniforms.uTintStrength.value = tintStr;

      floorMat.uniforms.uTime.value = t;
      floorMat.uniforms.uReflectivity.value = macroCache.mirrorFloorReflectivity;
      floorMat.uniforms.uPunchGroove.value = punch;
      floorMat.uniforms.uHarmonicEnergy.value = harmE;
      floorMat.uniforms.uFastTransient.value = fastTr;
      floorMat.uniforms.uTintColor.value.copy(_tintColor);
      floorMat.uniforms.uTintStrength.value = tintStr;

      moteMat.uniforms.uTime.value = t;
      moteMat.uniforms.uHarmonicEnergy.value = harmE;
      moteMat.uniforms.uFastTransient.value = fastTr;
      moteMat.uniforms.uPixelRatio.value = Math.max(1, Number.isFinite(opts.pixelRatio) ? opts.pixelRatio : 1);

      // Stationary Studio Tripod Camera Lock — strictly a function of aspect only (zero drift/pan/tremor)
      const cam = opts.camera || sceneCamera;
      if (cam) {
        const computedDist = computeStationaryFraming(opts.aspect ?? cam.aspect ?? 16 / 9, {
          heroHalfWidth: 11.2,
          heroHalfHeight: 5.8,
          vFovDeg: cam.fov || 42,
          margin: 1.24,
          minDist: 25.0,
          maxDist: 48.0,
        });
        const dist = Math.max(Number.isFinite(opts.adaptiveDist) ? opts.adaptiveDist : 0, computedDist);
        cam.position.set(0.0, 6.8, dist);
        _lookTarget.set(0.0, 2.75, -0.25);
        cam.lookAt(_lookTarget);
      }

      return {
        anamorphic: 0.11 + fastTr * 0.08 + harmE * 0.04,
        shockCenterX: 0.5,
        shockCenterY: 0.5,
        shockRadius: 0.0,
        shockStrength: 0.0,
      };
    },
    dispose() {
      tracker.dispose();
    },
  };
}

// ============================================================================
// SCENE 2: ANISOTROPIC CAUSTIC PRISM (`cin3d-anisotropic-caustic-prism`)
// ============================================================================

function createEquilateralPrismGeometry(sideLength, height, bevelSize = 0.042) {
  const h = sideLength * Math.sqrt(3) * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(0, (2 / 3) * h);
  shape.lineTo(-sideLength * 0.5, -(1 / 3) * h);
  shape.lineTo(sideLength * 0.5, -(1 / 3) * h);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 3,
    steps: 1,
  });
  // Orient equilateral cross-section in XZ horizontal optical plane, prism axis along +Y
  geo.rotateX(-PI * 0.5);
  geo.translate(0, -height * 0.5, 0);
  geo.computeVertexNormals();
  return geo;
}

export function buildAnisotropicCausticPrismScene(scene, library, options = {}) {
  const tracker = makeDisposalTracker();
  const track = (obj) => tracker.track(obj);
  const isSoft = Boolean(options.isSoftwareGl);
  const renderer = options.renderer || null;
  const sceneCamera = options.camera || null;

  const rootGroup = new THREE.Group();
  rootGroup.name = 'anisotropic-caustic-prism-root';
  if (scene) scene.add(rootGroup);

  if (scene) {
    scene.background = new THREE.Color(0x020306);
    scene.fog = new THREE.FogExp2(0x020306, 0.014);
    const studioEnvPrism = getStudioSoftboxEnvMap(renderer);
    if (studioEnvPrism) {
      scene.environment = studioEnvPrism;
      scene.environmentIntensity = 1.3;
    } else if (library?.envRT?.texture) {
      scene.environment = library.envRT.texture;
    }
  }

  // Shared WeakMap PBR texture sets (NEVER passed to track() / NEVER disposed here!)
  const obsidianSet = getAnodizedBrushedMetal(renderer, { finish: 'obsidian', isSoftwareGl: isSoft });
  const gunmetalSet = getAnodizedBrushedMetal(renderer, { finish: 'gunmetal', isSoftwareGl: isSoft });
  const knurledSet = getKnurledRotaryMetal(renderer, { finish: 'gunmetal', isSoftwareGl: isSoft });
  const grooveSet = getMicroGrooveConcentricNormal(renderer, { grooveDensity: 144, isSoftwareGl: isSoft });
  safeDisposeMaterialTextures();

  // Lab lighting: directional crisp xenon key + opposing cool rim for knurled dials & obsidian bevels
  const labKey = new THREE.DirectionalLight(0xeef4ff, 0.72);
  labKey.position.set(-10, 14, 9);
  const labRim = new THREE.DirectionalLight(0x46b8ff, 0.62);
  labRim.position.set(14, 8, -8);
  const labFill = new THREE.DirectionalLight(0xffb464, 0.58);
  labFill.position.set(8, 4, 10);
  const hemi = new THREE.HemisphereLight(0x203048, 0x050608, 0.62);
  rootGroup.add(labKey, labRim, labFill, hemi);

  // Planar reflection at optical bench top y = 0.0
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported: options.hdrFloatSupported !== false,
  }));

  // --- Draw 1: Darkroom Enclosure Backdrop ---
  const backGeo = track(new THREE.PlaneGeometry(58, 28));
  const backMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthWrite: false,
    uniforms: {
      uPercussive: { value: 0.0 },
      uSpectralHaze: { value: 1.0 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: linkSonoraGlsl(/* glsl */ `
      precision highp float;
      #include <sonora/math>
      #include <sonora/sdf_aa>
      #include <sonora/blackbody>
      ${GLSL3_OPTICS_SAFETY}
      in vec2 vUv;
      out vec4 fragColor;
      uniform float uPercussive;
      uniform float uSpectralHaze;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      void main() {
        vec2 c = vUv - vec2(0.45, 0.44);
        float glow = exp(-dot(c * vec2(1.4, 2.2), c * vec2(1.4, 2.2)) * 2.8);
        float rule = aaGrid(vUv * 12.0, 1.0, 0.85) * 0.012;
        vec3 base = vec3(0.0016, 0.0022, 0.0038) + vec3(0.006, 0.012, 0.018) * rule;
        vec3 xenHalo = blackbodyKelvinToLinearRgb(6800.0) * glow * (0.018 + uPercussive * 0.018) * clamp(uSpectralHaze, 0.0, 2.0);
        vec3 col = applyOpticalStageTint(base + xenHalo, uTintColor, uTintStrength);
        col += filmicHashDither(gl_FragCoord.xy, 0.0) * (1.0 / 255.0);
        fragColor = vec4(sanitizeHdr48(col), 1.0);
      }
    `),
  }));
  const backWall = new THREE.Mesh(backGeo, backMat);
  backWall.position.set(0.0, 10.5, -14.5);
  backWall.userData.aovHideInGeoPass = true;
  rootGroup.add(backWall);

  // --- Draw 2: Machined Obsidian Optical Bench Slab & Reflective Datum Surface ---
  const benchBodyGeo = track(createChamferedBoxGeometry(28.0, 0.9, 14.0, 0.08, 3));
  const benchBodyMat = track(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x6e7682),
    map: obsidianSet.map,
    normalMap: obsidianSet.normalMap,
    roughnessMap: obsidianSet.roughnessMap,
    anisotropyMap: obsidianSet.anisotropyMap,
    anisotropy: 0.78,
    metalness: 0.92,
    roughness: 0.56,
    normalScale: new THREE.Vector2(0.85, 0.85),
    envMapIntensity: 0.45,
  }));
  const benchBody = new THREE.Mesh(benchBodyGeo, benchBodyMat);
  benchBody.position.set(0.0, -0.454, 0.0);
  rootGroup.add(benchBody);

  const benchTopGeo = track(new THREE.PlaneGeometry(27.8, 13.8));
  benchTopGeo.rotateX(-PI * 0.5);
  const benchTopMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      tReflection: { value: planarRefl.texture },
      uTextureMatrix: { value: planarRefl.textureMatrix },
      tObsidianNormal: { value: obsidianSet.normalMap },
      uTime: { value: 0.0 },
      uPercussive: { value: 0.0 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform mat4 uTextureMatrix;
      out vec4 vReflectCoord;
      out vec3 vWorldPos;
      out vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vReflectCoord = uTextureMatrix * wp;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: linkSonoraGlsl(/* glsl */ `
      precision highp float;
      #include <sonora/math>
      #include <sonora/sdf_aa>
      #include <sonora/optics_dispersion>
      #include <sonora/blackbody>
      ${GLSL3_OPTICS_SAFETY}
      in vec4 vReflectCoord;
      in vec3 vWorldPos;
      in vec2 vUv;
      out vec4 fragColor;
      uniform sampler2D tReflection;
      uniform sampler2D tObsidianNormal;
      uniform float uTime;
      uniform float uPercussive;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      void main() {
        vec2 p = vWorldPos.xz;
        vec3 V = sonoraSafeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        vec3 mapN = texture(tObsidianNormal, vUv * vec2(4.0, 2.0)).xyz * 2.0 - 1.0;
        vec3 N = sonoraSafeNormalize(vec3(mapN.x * 0.06, 1.0, mapN.y * 0.06), vec3(0.0, 1.0, 0.0));

        // Precision M6 breadboard hole matrix (derivative anti-aliased)
        vec2 holeUv = fract(p * 1.25) - 0.5;
        float holeDist = length(holeUv) - 0.11;
        float hole = 1.0 - aaStep(0.0, holeDist);
        float benchGrid = aaGrid(p, 0.8, 0.85);

        vec2 projUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
        vec2 reflUv = clamp(projUv + N.xz * 0.015, vec2(0.002), vec2(0.998));
        vec3 refl = sonoraSafeVec3(texture(tReflection, reflUv).rgb);

        float ndv = clamp(dot(N, V), 0.02, 1.0);
        float fresnel = schlickFresnelIOR(ndv, 1.0, 1.54);
        vec3 baseCol = mix(vec3(0.008, 0.010, 0.014), vec3(0.001, 0.001, 0.002), hole * 0.85);
        baseCol += vec3(0.006, 0.009, 0.014) * benchGrid * (1.0 - hole);
        vec3 col = baseCol + refl * (0.20 + 0.62 * fresnel) * (1.0 - hole * 0.78);
        col += vec3(0.012, 0.018, 0.028) * uPercussive * exp(-dot(p, p) * 0.04) * 0.35;
        col = applyOpticalStageTint(col, uTintColor, uTintStrength);
        col += filmicHashDither(gl_FragCoord.xy, uTime) * (1.0 / 255.0);
        fragColor = vec4(sanitizeHdr48(col), 1.0);
      }
    `),
  }));
  const benchTopMesh = new THREE.Mesh(benchTopGeo, benchTopMat);
  benchTopMesh.position.y = 0.0;
  benchTopMesh.renderOrder = 1;
  rootGroup.add(benchTopMesh);

  // --- Draw 3: Gunmetal Optical Mounts, Rail & Diamond-Knurled Micrometer Collars ---
  const gunmetalMat = track(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x6e7682),
    map: gunmetalSet.map,
    normalMap: gunmetalSet.normalMap,
    roughnessMap: gunmetalSet.roughnessMap,
    anisotropyMap: gunmetalSet.anisotropyMap,
    anisotropy: 0.76,
    metalness: 0.94,
    roughness: 0.56,
    normalScale: new THREE.Vector2(0.85, 0.85),
    envMapIntensity: 0.10,
  }));
  const knurledMat = track(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x6e7682),
    map: knurledSet.map,
    normalMap: knurledSet.normalMap,
    roughnessMap: knurledSet.roughnessMap,
    anisotropyMap: knurledSet.anisotropyMap,
    anisotropy: 0.68,
    metalness: 0.94,
    roughness: 0.56,
    normalScale: new THREE.Vector2(1.25, 1.25),
    envMapIntensity: 0.10,
  }));

  // Optical prism array specifications (hero center prism + 2 precision flanking prisms)
  const prismSpecs = [
    { x: -1.15, z: 0.15, side: 2.35, h: 2.65, rotY: 0.12, baseY: 0.56 },
    { x: -0.35, z: -2.25, side: 1.55, h: 1.95, rotY: -0.18, baseY: 0.56 },
    { x: -0.15, z: 2.45, side: 1.55, h: 1.95, rotY: 0.36, baseY: 0.56 },
  ];

  // Optical rail running from xenon source to prism cradle
  const railGeo = track(createChamferedBoxGeometry(10.5, 0.18, 0.72, 0.028, 3));
  const railMesh = new THREE.Mesh(railGeo, gunmetalMat);
  railMesh.position.set(-4.2, 0.09, 0.15);
  rootGroup.add(railMesh);

  // Xenon arc collimator barrel housing (left bench)
  const lampGroup = new THREE.Group();
  lampGroup.position.set(-8.1, 1.88, 0.15);
  const housingGeo = track(new THREE.CylinderGeometry(0.68, 0.78, 2.25, isSoft ? 24 : 64));
  housingGeo.rotateZ(PI * 0.5);
  lampGroup.add(new THREE.Mesh(housingGeo, gunmetalMat));
  const barrelCollarGeo = track(new THREE.CylinderGeometry(0.56, 0.56, 0.52, isSoft ? 24 : 64));
  barrelCollarGeo.rotateZ(PI * 0.5);
  const barrelCollar = new THREE.Mesh(barrelCollarGeo, knurledMat);
  barrelCollar.position.x = 1.18;
  lampGroup.add(barrelCollar);
  const postGeo = track(new THREE.CylinderGeometry(0.22, 0.28, 1.88, isSoft ? 24 : 48));
  const postMesh = new THREE.Mesh(postGeo, gunmetalMat);
  postMesh.position.y = -0.94;
  lampGroup.add(postMesh);
  rootGroup.add(lampGroup);

  // Glowing xenon arc exit aperture disc
  const arcGeo = track(new THREE.CircleGeometry(0.32, isSoft ? 24 : 64));
  arcGeo.rotateY(PI * 0.5);
  const arcMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uPercussive: { value: 0.0 },
      uAperture: { value: 1.0 },
      uFastTransient: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: linkSonoraGlsl(/* glsl */ `
      precision highp float;
      #include <sonora/math>
      #include <sonora/blackbody>
      ${GLSL3_OPTICS_SAFETY}
      in vec2 vUv;
      out vec4 fragColor;
      uniform float uPercussive;
      uniform float uAperture;
      uniform float uFastTransient;
      void main() {
        float r = length((vUv - 0.5) * 2.0);
        float core = exp(-sqr(r / max(0.18, 0.42 * uAperture)) * 3.8);
        vec3 xen = blackbodyKelvinToLinearRgb(6200.0 + uPercussive * 4200.0 + uFastTransient * 2800.0);
        vec3 col = xen * core * (0.58 + uPercussive * 0.65 + uFastTransient * 0.38);
        fragColor = vec4(sanitizeHdr48(col), 1.0);
      }
    `),
  }));
  const arcMesh = new THREE.Mesh(arcGeo, arcMat);
  arcMesh.position.set(-6.64, 1.88, 0.15);
  rootGroup.add(arcMesh);

  // Instanced diamond-knurled goniometer rotary dials & pedestals for all 3 prisms + baffles
  const dialGeo = track(new THREE.CylinderGeometry(0.46, 0.52, 0.28, isSoft ? 24 : 64));
  const dialMesh = track(new THREE.InstancedMesh(dialGeo, knurledMat, prismSpecs.length + 3));
  const cradleGeo = track(new THREE.CylinderGeometry(0.95, 1.05, 0.28, isSoft ? 24 : 64));
  const cradleMesh = track(new THREE.InstancedMesh(cradleGeo, gunmetalMat, prismSpecs.length));
  for (let i = 0; i < prismSpecs.length; i++) {
    const ps = prismSpecs[i];
    _vecA.set(ps.x, 0.42, ps.z);
    _quatA.identity();
    _scaleV.set(ps.side * 0.42, 1.0, ps.side * 0.42);
    _mat4.compose(_vecA, _quatA, _scaleV);
    cradleMesh.setMatrixAt(i, _mat4);

    _vecB.set(ps.x, 0.14, ps.z);
    _scaleV.set(ps.side * 0.58, 1.0, ps.side * 0.58);
    _mat4.compose(_vecB, _quatA, _scaleV);
    dialMesh.setMatrixAt(i, _mat4);
  }
  cradleMesh.instanceMatrix.needsUpdate = true;
  rootGroup.add(cradleMesh, dialMesh);

  // --- Draw 4: Grooved Obsidian Spectral Baffle Plates (getMicroGrooveConcentricNormal) ---
  const baffleSpecs = [
    { x: 6.85, y: 1.92, z: 0.15, w: 3.4, h: 3.85, rotY: -PI * 0.5 + 0.12 },
    { x: 5.55, y: 1.88, z: -3.25, w: 3.1, h: 3.65, rotY: -PI * 0.5 + 0.48 },
    { x: 5.65, y: 1.88, z: 3.45, w: 3.1, h: 3.65, rotY: -PI * 0.5 - 0.36 },
  ];
  const baffleBaseMat = track(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x6e7682),
    map: grooveSet.map,
    normalMap: grooveSet.normalMap,
    roughnessMap: grooveSet.roughnessMap,
    anisotropyMap: grooveSet.anisotropyMap,
    anisotropy: 0.92,
    metalness: 0.45,
    roughness: 0.44,
    normalScale: new THREE.Vector2(1.4, 1.4),
    clearcoat: 0.0,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.10,
  }));

  const baffleCausticMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      tGrooveNormal: { value: grooveSet.normalMap },
      uTime: { value: 0.0 },
      uCauchyB: { value: DEFAULT_CAUCHY_B },
      uCauchyA: { value: DEFAULT_CAUCHY_A },
      uIncidenceRad: { value: DEFAULT_INCIDENCE_RAD },
      uPercussive: { value: 0.0 },
      uHarmonicEnergy: { value: 0.2 },
      uGrazingGain: { value: 1.0 },
      uFastTransient: { value: 0.0 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: linkSonoraGlsl(/* glsl */ `
      precision highp float;
      #include <sonora/math>
      #include <sonora/optics_dispersion>
      #include <sonora/blackbody>
      ${GLSL3_OPTICS_SAFETY}
      in vec2 vUv;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      out vec4 fragColor;

      uniform sampler2D tGrooveNormal;
      uniform float uTime;
      uniform float uCauchyA;
      uniform float uCauchyB;
      uniform float uIncidenceRad;
      uniform float uPercussive;
      uniform float uHarmonicEnergy;
      uniform float uGrazingGain;
      uniform float uFastTransient;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      void main() {
        vec3 gN = texture(tGrooveNormal, vUv).xyz * 2.0 - 1.0;
        vec3 baseN = sonoraSafeNormalize(vWorldNormal, vec3(-1.0, 0.0, 0.0));
        vec3 worldT = sonoraSafeNormalize(cross(vec3(0.0, 1.0, 0.0), baseN), vec3(0.0, 0.0, 1.0));
        vec3 worldB = sonoraSafeNormalize(cross(baseN, worldT), vec3(0.0, 1.0, 0.0));
        vec3 N = sonoraSafeNormalize(baseN + worldT * (gN.x * 0.42) + worldB * (gN.y * 0.42), baseN);
        vec3 V = sonoraSafeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

        // Map vertical/horizontal baffle sweep cleanly onto 380–700 nm dispersion band
        float dispCoord = clamp(0.5 + (vUv.x - 0.5) * (0.95 + uCauchyB * 22.0) + (vUv.y - 0.5) * 0.14, 0.0, 1.0);
        float lambdaNm = mix(380.0, 700.0, dispCoord);
        float ior = cauchyIOR(lambdaNm, uCauchyA, uCauchyB);
        vec3 specRgb = wavelengthToLinearRgb(lambdaNm);

        // Concentric diffraction highlight modulated by Brewster/Schlick Fresnel grazing angle
        float grooveDiffract = 0.45 + 0.55 * abs(sin(dot(gN.xy, vec2(14.0, 9.0)) + lambdaNm * 0.024));
        float ribbonBand = exp(-sqr((vUv.y - (0.50 + 0.06 * sin(dispCoord * SONORA_PI + uTime * 0.45))) * 4.4));
        float fresnel = schlickFresnelIOR(ndv, 1.0, ior);
        vec3 irid = thinFilmIridescence(ndv, 420.0 + dispCoord * 240.0, ior);
        float edgeMask = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.92, 1.0, vUv.x))
                       * smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));

        float intensity = (0.36 + uPercussive * 0.92 + uHarmonicEnergy * 0.55 + uFastTransient * 0.45) * clamp(uGrazingGain, 0.2, 2.4);
        vec3 col = mix(specRgb, irid, 0.28) * ribbonBand * grooveDiffract * (0.48 + fresnel * 1.15) * edgeMask * intensity;
        col = applyOpticalStageTint(col, uTintColor, uTintStrength);
        fragColor = vec4(sanitizeHdr48(col), 1.0);
      }
    `),
  }));

  for (let i = 0; i < baffleSpecs.length; i++) {
    const bs = baffleSpecs[i];
    const plateGroup = new THREE.Group();
    plateGroup.position.set(bs.x, bs.y, bs.z);
    plateGroup.rotation.y = bs.rotY;

    const plateGeo = track(createChamferedBoxGeometry(bs.w, bs.h, 0.22, 0.032, 2));
    plateGroup.add(new THREE.Mesh(plateGeo, baffleBaseMat));

    const overlayGeo = track(new THREE.PlaneGeometry(bs.w - 0.16, bs.h - 0.16));
    const overlay = new THREE.Mesh(overlayGeo, baffleCausticMat);
    overlay.position.z = 0.118;
    plateGroup.add(overlay);
    rootGroup.add(plateGroup);

    // Mount knurled micrometer base collar for each baffle
    _vecA.set(bs.x, 0.14, bs.z);
    _quatA.identity();
    _scaleV.set(0.85, 1.0, 0.85);
    _mat4.compose(_vecA, _quatA, _scaleV);
    dialMesh.setMatrixAt(prismSpecs.length + i, _mat4);
  }
  dialMesh.instanceMatrix.needsUpdate = true;

  // --- Draw 5: Hero Machined Flint-Glass Equilateral Prism Array (GLSL3 Cauchy + Schlick) ---
  const prismGlassMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uCauchyA: { value: DEFAULT_CAUCHY_A },
      uCauchyB: { value: DEFAULT_CAUCHY_B },
      uPercussive: { value: 0.0 },
      uHarmonicEnergy: { value: 0.2 },
      uFastTransient: { value: 0.0 },
      uPunchGroove: { value: 0.0 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: linkSonoraGlsl(/* glsl */ `
      precision highp float;
      #include <sonora/math>
      #include <sonora/optics_dispersion>
      #include <sonora/blackbody>
      ${GLSL3_OPTICS_SAFETY}
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec3 vLocalPos;
      out vec4 fragColor;

      uniform float uTime;
      uniform float uCauchyA;
      uniform float uCauchyB;
      uniform float uPercussive;
      uniform float uHarmonicEnergy;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      void main() {
        vec3 N = sonoraSafeNormalize(vWorldNormal, vec3(0.0, 0.0, 1.0));
        vec3 V = sonoraSafeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

        float nR = cauchyIOR(650.0, uCauchyA, uCauchyB);
        float nG = cauchyIOR(532.0, uCauchyA, uCauchyB);
        float nB = cauchyIOR(445.0, uCauchyA, uCauchyB);

        float fR = schlickFresnelIOR(ndv, 1.0, nR);
        float fG = schlickFresnelIOR(ndv, 1.0, nG);
        float fB = schlickFresnelIOR(ndv, 1.0, nB);
        vec3 dispFresnel = vec3(fR, fG, fB);

        // Internal Brewster-angle sheen & chromatic caustic core across prism faces
        vec3 lDir = normalize(vec3(-0.92, 0.25, 0.30));
        float specSharp = safePow(max(0.0, dot(reflect(-lDir, N), V)), 64.0);
        float beamPlane = exp(-sqr((vLocalPos.y) * 2.2));
        float iridGrad = clamp(0.5 + vLocalPos.x * 0.42 + (1.0 - ndv) * 0.35, 0.0, 1.0);
        vec3 irid = thinFilmIridescence(ndv, 380.0 + iridGrad * 290.0, nG);
        vec3 internalDisp = vec3(
          wavelengthToLinearRgb(650.0).r,
          wavelengthToLinearRgb(535.0).g,
          wavelengthToLinearRgb(445.0).b
        ) * beamPlane * (0.35 + uPercussive * 0.85 + uHarmonicEnergy * 0.48);

        vec3 xenFlash = blackbodyKelvinToLinearRgb(7200.0) * specSharp * (0.65 + uFastTransient * 1.10 + uPunchGroove * 0.35);
        vec3 col = dispFresnel * mix(vec3(0.55, 0.72, 0.92), irid, 0.65) * 0.98 + internalDisp * 0.72 + xenFlash;
        col = applyOpticalStageTint(col, uTintColor, uTintStrength);
        float alpha = clamp(0.20 + max(fR, max(fG, fB)) * 0.68 + specSharp * 0.35 + beamPlane * 0.14, 0.18, 0.92);
        fragColor = vec4(sanitizeHdr48(col), alpha);
      }
    `),
  }));

  const prismMeshes = [];
  for (let i = 0; i < prismSpecs.length; i++) {
    const ps = prismSpecs[i];
    const geo = track(createEquilateralPrismGeometry(ps.side, ps.h, 0.032));
    const mesh = new THREE.Mesh(geo, prismGlassMat);
    mesh.position.set(ps.x, ps.baseY + ps.h * 0.5, ps.z);
    mesh.rotation.y = ps.rotY;
    mesh.renderOrder = 3;
    rootGroup.add(mesh);
    prismMeshes.push(mesh);
  }

  // --- Draw 6: Collimated Xenon Input Beam (Source -> Hero Prism Input Facet) ---
  const inBeamGeo = track(new THREE.PlaneGeometry(5.6, 0.65, 1, 1));
  const inBeamMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uPercussive: { value: 0.0 },
      uAperture: { value: 1.0 },
      uFastTransient: { value: 0.0 },
      uSpectralHaze: { value: 1.0 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      uniform float uAperture;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.y *= clamp(uAperture, 0.3, 2.2);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: linkSonoraGlsl(/* glsl */ `
      precision highp float;
      #include <sonora/math>
      #include <sonora/blackbody>
      ${GLSL3_OPTICS_SAFETY}
      in vec2 vUv;
      out vec4 fragColor;
      uniform float uTime;
      uniform float uPercussive;
      uniform float uFastTransient;
      uniform float uSpectralHaze;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      void main() {
        float y = (vUv.y - 0.5) * 2.0;
        float core = exp(-sqr(y * 5.6));
        float haze = exp(-sqr(y * 1.9)) * 0.24 * clamp(uSpectralHaze, 0.0, 2.0);
        float tip = smoothstep(0.0, 0.04, vUv.x) * (1.0 - smoothstep(0.96, 1.0, vUv.x));
        float pulse = 0.78 + 0.45 * exp(-sqr((fract(vUv.x - uTime * 2.8) - 0.5) * 5.0)) * (0.25 + uFastTransient * 0.9);
        vec3 xen = blackbodyKelvinToLinearRgb(6300.0 + uPercussive * 3800.0);
        vec3 col = xen * (core * 0.85 + haze) * tip * pulse * (0.48 + uPercussive * 0.62 + uFastTransient * 0.36);
        col = applyOpticalStageTint(col, uTintColor, uTintStrength);
        fragColor = vec4(sanitizeHdr48(col), 1.0);
      }
    `),
  }));
  const inBeamMesh = new THREE.Mesh(inBeamGeo, inBeamMat);
  inBeamMesh.position.set(-3.85, 1.88, 0.15);
  inBeamMesh.renderOrder = 4;
  rootGroup.add(inBeamMesh);

  // --- Draw 7: Continuous 380–700 nm Cauchy-Dispersed Spectral Caustic Ribbon Fan ---
  const rayCount = isSoft ? 28 : 48;
  const fanBase = new THREE.PlaneGeometry(1.0, 1.0, 1, 1);
  const fanGeo = track(new THREE.InstancedBufferGeometry());
  fanGeo.index = fanBase.index;
  fanGeo.attributes.position = fanBase.attributes.position;
  fanGeo.attributes.uv = fanBase.attributes.uv;
  fanBase.dispose();
  fanGeo.instanceCount = rayCount;

  const rayStartArr = new Float32Array(rayCount * 3);
  const rayEndArr = new Float32Array(rayCount * 3);
  const rayWlArr = new Float32Array(rayCount);
  const rayIntenArr = new Float32Array(rayCount);

  const rayStartAttr = new THREE.InstancedBufferAttribute(rayStartArr, 3);
  const rayEndAttr = new THREE.InstancedBufferAttribute(rayEndArr, 3);
  const rayWlAttr = new THREE.InstancedBufferAttribute(rayWlArr, 1);
  const rayIntenAttr = new THREE.InstancedBufferAttribute(rayIntenArr, 1);
  fanGeo.setAttribute('aStart', rayStartAttr);
  fanGeo.setAttribute('aEnd', rayEndAttr);
  fanGeo.setAttribute('aWavelengthNm', rayWlAttr);
  fanGeo.setAttribute('aIntensity', rayIntenAttr);

  const fanMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uAperture: { value: 1.0 },
      uSpectralHaze: { value: 1.0 },
      uFastTransient: { value: 0.0 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      in vec3 aStart;
      in vec3 aEnd;
      in float aWavelengthNm;
      in float aIntensity;

      out vec2 vUv;
      out float vWl;
      out float vInten;

      uniform float uAperture;

      void main() {
        float t = clamp(position.x + 0.5, 0.0, 1.0);
        vec3 p = mix(aStart, aEnd, t);
        float spread = mix(0.24, 1.15, t) * clamp(uAperture, 0.3, 2.2);
        p.y += position.y * (0.48 * spread);
        vUv = vec2(t, position.y + 0.5);
        vWl = aWavelengthNm;
        vInten = aIntensity;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: linkSonoraGlsl(/* glsl */ `
      precision highp float;
      #include <sonora/math>
      #include <sonora/optics_dispersion>
      #include <sonora/blackbody>
      ${GLSL3_OPTICS_SAFETY}

      in vec2 vUv;
      in float vWl;
      in float vInten;
      out vec4 fragColor;

      uniform float uTime;
      uniform float uSpectralHaze;
      uniform float uFastTransient;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      void main() {
        if (vInten <= 0.002) discard;
        float across = (vUv.y - 0.5) * 2.0;
        float core = exp(-sqr(across * 4.2));
        float haze = exp(-sqr(across * 1.45)) * 0.25 * clamp(uSpectralHaze, 0.0, 2.0);
        float longFade = smoothstep(0.0, 0.06, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x) * 0.22);
        float causticFlow = 0.78 + 0.38 * sin(vUv.x * 11.0 - uTime * 3.1 + vWl * 0.03) * (0.35 + uFastTransient * 0.65);

        vec3 rgb = wavelengthToLinearRgb(vWl);
        vec3 col = rgb * (core + haze) * longFade * causticFlow * vInten * 0.26;
        col = applyOpticalStageTint(col, uTintColor, uTintStrength);
        fragColor = vec4(sanitizeHdr48(col), 1.0);
      }
    `),
  }));
  const fanMesh = track(new THREE.Mesh(fanGeo, fanMat));
  fanMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  fanMesh.frustumCulled = false;
  fanMesh.renderOrder = 5;
  rootGroup.add(fanMesh);

  // Pre-allocated audio/macro buffers
  const notesBuf = new Float32Array(CQT_NODE_COUNT);
  const peaksBuf = new Float32Array(CQT_NODE_COUNT);
  const azBuf = new Float32Array(AZIMUTH_BANDS);
  const sideBuf = new Float32Array(AZIMUTH_BANDS);
  const macroCache = {
    cauchyDispersionIndex: 1.0,
    xenonBeamAperture: 1.0,
    baffleCausticGrazing: 1.0,
    spectralHaze: 1.0,
  };
  let frameCounter = 0;

  function applyOverrides(src) {
    if (!src) return;
    macroCache.cauchyDispersionIndex = readMacro(src, 'cauchyDispersionIndex', 'cauchydispersionindex', 0.3, 2.5, 1.0);
    macroCache.xenonBeamAperture = readMacro(src, 'xenonBeamAperture', 'xenonbeamaperture', 0.3, 2.2, 1.0);
    macroCache.baffleCausticGrazing = readMacro(src, 'baffleCausticGrazing', 'bafflecausticgrazing', 0.2, 2.4, 1.0);
    macroCache.spectralHaze = readMacro(src, 'spectralHaze', 'spectralhaze', 0.0, 2.0, 1.0);
  }
  applyOverrides(getPresetOpticalOverrides(PRISM_PRESET_ID)?.macros);

  function syncDispersionFan(harmE, percE, fastTr, cauchyB, incidenceRad) {
    const heroOriginX = -0.35;
    const heroOriginY = 1.88;
    const heroOriginZ = 0.15;
    const redDev = evaluateCauchyPrismDispersion(700.0, incidenceRad, DEFAULT_CAUCHY_A, cauchyB, EQUILATERAL_APEX_RAD, _prismScratch).deviationRad;

    for (let i = 0; i < rayCount; i++) {
      const u = i / Math.max(1, rayCount - 1);
      const wl = 380.0 + u * 320.0;
      const res = evaluateCauchyPrismDispersion(wl, incidenceRad, DEFAULT_CAUCHY_A, cauchyB, EQUILATERAL_APEX_RAD, _prismScratch);
      const noteIdx = Math.min(CQT_NODE_COUNT - 1, Math.floor((1.0 - u) * (CQT_NODE_COUNT - 1)));
      const noteVal = notesBuf[noteIdx];

      // Magnify physical angular spread around red baseline cleanly across all 3 obsidian baffles
      const relSpread = (res.deviationRad - redDev) * 4.2;
      const yaw = -0.48 + relSpread * 1.55;
      const len = 7.4 + (1.0 - Math.abs(u - 0.5)) * 0.6;
      const o = i * 3;
      rayStartArr[o] = heroOriginX;
      rayStartArr[o + 1] = heroOriginY;
      rayStartArr[o + 2] = heroOriginZ + (u - 0.5) * 0.25;

      rayEndArr[o] = heroOriginX + Math.cos(yaw) * len;
      rayEndArr[o + 1] = heroOriginY + Math.sin((u - 0.5) * 0.12) * 0.35;
      rayEndArr[o + 2] = heroOriginZ + Math.sin(yaw) * len;

      rayWlArr[i] = wl;
      const intensity = res.validRefraction
        ? res.transmittance * (0.55 + percE * 0.85 + harmE * 0.55 + noteVal * 1.15 + fastTr * 0.35)
        : 0.0;
      rayIntenArr[i] = intensity;
    }
    rayStartAttr.needsUpdate = true;
    rayEndAttr.needsUpdate = true;
    rayWlAttr.needsUpdate = true;
    rayIntenAttr.needsUpdate = true;
  }

  syncDispersionFan(0.25, 0.25, 0.0, DEFAULT_CAUCHY_B, DEFAULT_INCIDENCE_RAD);

  return {
    id: PRISM_PRESET_ID,
    cinemaMode: PRISM_CINEMA_MODE,
    group: rootGroup,
    camera: sceneCamera,
    tier: SCALE_TIERS.TIER_3_OPTICAL,
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 40,
    vFovDeg: 40,
    exposure: 0.72,
    chromatic: 0.0010,
    vignette: 0.25,
    grain: 0.009,
    anamorphic: 0.16,
    anamorphicTint: 0xffe4b8,
    bloom: { threshold: 1.70, strength: 0.11, radius: 0.24 },
    initialTime: 1.8,
    stationaryCamera: true,
    cameraConfig: { baseDist: 17.5, heroHalfWidth: 9.8, margin: 1.10, minFactor: 0.88, maxFactor: 1.44 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: PRISM_CINEMA_MODE,
      architecture: 'flint-glass-cauchy-prism-bench',
      prismCount: prismSpecs.length,
      baffleCount: baffleSpecs.length,
      spectralRayCount: rayCount,
      wavelengthRangeNm: '380-700',
      usesPlanarReflection: true,
      usesStdlibGlsl: true,
      usesPbrSurfaceKit: true,
      usesMicroGrooveNormals: true,
      stationaryCamera: true,
      macroValues: { ...macroCache },
      hdrClampMax: 48.0,
      disposed: tracker.isDisposed(),
    }),
    setMacroValues(partial) {
      applyOverrides(partial);
    },
    resize(width, height) {
      const w = Math.max(128, Math.round(Number(width) || 1920));
      const h = Math.max(96, Math.round(Number(height) || 1080));
      const budget = computeReflectionResolution(w, h, 0, isSoft);
      if (planarRefl.renderTarget && typeof planarRefl.renderTarget.setSize === 'function') {
        planarRefl.renderTarget.setSize(budget.width, budget.height);
      }
    },
    warmup() {},
    preRender(r, cam, { qualityTier = 0, isSoftwareGl: sw = isSoft } = {}) {
      if (tracker.isDisposed() || !r || !scene) return;
      planarRefl.render(r, scene, cam || sceneCamera, benchTopMesh, { qualityTier, isSoftwareGl: sw });
    },
    update(opts = {}) {
      if (tracker.isDisposed()) return {};
      const b = opts.ballistics;
      const ad = opts.audioData;
      const explicitMacros = opts.macros ?? opts.macroValues;
      if (explicitMacros) {
        applyOverrides(explicitMacros);
      } else if ((frameCounter % 30) === 0) {
        applyOverrides(getPresetOpticalOverrides(PRISM_PRESET_ID)?.macros);
      }
      frameCounter += 1;

      const t = Number.isFinite(b?.simTime) ? b.simTime : (Number.isFinite(opts.t) ? opts.t : frameCounter * 0.01667);
      const fastTr = clamp01(b?.fastTransient ?? ad?.fastTransient ?? 0);
      const punch = clamp01(b?.punchGroove ?? ad?.punchGroove ?? 0);
      const harmE = clamp01(b?.harmonicEnergy ?? ad?.cqt?.harmonicEnergy ?? ad?.harmonicEnergy ?? b?.mid ?? 0.2);
      const percE = clamp01(b?.percussiveEnergy ?? ad?.cqt?.percussiveEnergy ?? ad?.percussiveEnergy ?? fastTr);

      populateNormalizedAudio(notesBuf, peaksBuf, azBuf, sideBuf, b, ad);

      // Modulate internal Cauchy dispersion & incidence gently from harmonicEnergy & macro
      const cauchyB = DEFAULT_CAUCHY_B * macroCache.cauchyDispersionIndex * (0.85 + harmE * 0.45);
      const incidenceRad = clamp(DEFAULT_INCIDENCE_RAD + (harmE - 0.35) * 0.14 + Math.sin(t * 0.25) * 0.02, 0.58, 1.12, DEFAULT_INCIDENCE_RAD);

      syncDispersionFan(harmE, percE, fastTr, cauchyB, incidenceRad);

      const tintStr = resolveTint(opts, _tintColor);

      backMat.uniforms.uPercussive.value = percE;
      backMat.uniforms.uSpectralHaze.value = macroCache.spectralHaze;
      backMat.uniforms.uTintColor.value.copy(_tintColor);
      backMat.uniforms.uTintStrength.value = tintStr;

      benchTopMat.uniforms.uTime.value = t;
      benchTopMat.uniforms.uPercussive.value = percE;
      benchTopMat.uniforms.uTintColor.value.copy(_tintColor);
      benchTopMat.uniforms.uTintStrength.value = tintStr;

      arcMat.uniforms.uPercussive.value = percE;
      arcMat.uniforms.uAperture.value = macroCache.xenonBeamAperture;
      arcMat.uniforms.uFastTransient.value = fastTr;

      baffleCausticMat.uniforms.uTime.value = t;
      baffleCausticMat.uniforms.uCauchyB.value = cauchyB;
      baffleCausticMat.uniforms.uIncidenceRad.value = incidenceRad;
      baffleCausticMat.uniforms.uPercussive.value = percE;
      baffleCausticMat.uniforms.uHarmonicEnergy.value = harmE;
      baffleCausticMat.uniforms.uGrazingGain.value = macroCache.baffleCausticGrazing;
      baffleCausticMat.uniforms.uFastTransient.value = fastTr;
      baffleCausticMat.uniforms.uTintColor.value.copy(_tintColor);
      baffleCausticMat.uniforms.uTintStrength.value = tintStr;

      prismGlassMat.uniforms.uTime.value = t;
      prismGlassMat.uniforms.uCauchyA.value = DEFAULT_CAUCHY_A;
      prismGlassMat.uniforms.uCauchyB.value = cauchyB;
      prismGlassMat.uniforms.uPercussive.value = percE;
      prismGlassMat.uniforms.uHarmonicEnergy.value = harmE;
      prismGlassMat.uniforms.uFastTransient.value = fastTr;
      prismGlassMat.uniforms.uPunchGroove.value = punch;
      prismGlassMat.uniforms.uTintColor.value.copy(_tintColor);
      prismGlassMat.uniforms.uTintStrength.value = tintStr;

      inBeamMat.uniforms.uTime.value = t;
      inBeamMat.uniforms.uPercussive.value = percE;
      inBeamMat.uniforms.uAperture.value = macroCache.xenonBeamAperture;
      inBeamMat.uniforms.uFastTransient.value = fastTr;
      inBeamMat.uniforms.uSpectralHaze.value = macroCache.spectralHaze;
      inBeamMat.uniforms.uTintColor.value.copy(_tintColor);
      inBeamMat.uniforms.uTintStrength.value = tintStr;

      fanMat.uniforms.uTime.value = t;
      fanMat.uniforms.uAperture.value = macroCache.xenonBeamAperture;
      fanMat.uniforms.uSpectralHaze.value = macroCache.spectralHaze;
      fanMat.uniforms.uFastTransient.value = fastTr;
      fanMat.uniforms.uTintColor.value.copy(_tintColor);
      fanMat.uniforms.uTintStrength.value = tintStr;

      // Stationary Studio Tripod Camera Lock — strictly a function of aspect only (zero drift/pan/tremor)
      const cam = opts.camera || sceneCamera;
      if (cam) {
        const computedDist = computeStationaryFraming(opts.aspect ?? cam.aspect ?? 16 / 9, {
          heroHalfWidth: 9.8,
          heroHalfHeight: 4.1,
          vFovDeg: cam.fov || 40,
          margin: 1.10,
          minDist: 14.5,
          maxDist: 38.0,
        });
        const dist = Math.max(Number.isFinite(opts.adaptiveDist) ? opts.adaptiveDist : 0, computedDist);
        cam.position.set(0.0, 3.85, dist);
        _lookTarget.set(0.0, 1.55, -0.15);
        cam.lookAt(_lookTarget);
      }

      return {
        anamorphic: 0.13 + percE * 0.09 + fastTr * 0.05,
        shockCenterX: 0.5,
        shockCenterY: 0.5,
        shockRadius: 0.0,
        shockStrength: 0.0,
      };
    },
    dispose() {
      tracker.dispose();
    },
  };
}

// ============================================================================
// SDK PRESET DEFINITIONS & IDEMPOTENT REGISTRATION
// ============================================================================

const PRESET_SPECS = Object.freeze([
  Object.freeze({
    id: ORRERY_PRESET_ID,
    name: 'CQT Harmonic Orrery',
    engine: 'cinema3d',
    category: 'Cinema 3D Worlds',
    tag: '84-Semitone Musical Pitch-Class & Stereo Azimuth Glass Resonator',
    accent: '#4be8ff',
    cinemaMode: ORRERY_CINEMA_MODE,
    stationaryCamera: true,
    macros: Object.freeze([
      Object.freeze({ id: 'chordBridgeBrilliance', label: 'Chord Bridge Brilliance', min: 0.1, max: 2.5, default: 1.0, step: 0.05, unit: 'x' }),
      Object.freeze({ id: 'harmonicSustain', label: 'Harmonic Sustain', min: 0.2, max: 2.5, default: 1.0, step: 0.05, unit: 'x' }),
      Object.freeze({ id: 'stereoAzimuthSpan', label: 'Stereo Azimuth Span', min: 0.0, max: 2.5, default: 1.0, step: 0.05, unit: 'x' }),
      Object.freeze({ id: 'mirrorFloorReflectivity', label: 'Mirror Floor Reflectivity', min: 0.0, max: 2.0, default: 1.0, step: 0.05, unit: 'x' }),
    ]),
    cinemaBuilder: buildCqtHarmonicOrreryScene,
  }),
  Object.freeze({
    id: PRISM_PRESET_ID,
    name: 'Anisotropic Caustic Prism',
    engine: 'cinema3d',
    category: 'Cinema 3D Worlds',
    tag: 'Cauchy-Equation Spectral Dispersion & Brewster-Angle Acoustic Prism',
    accent: '#ffb35c',
    cinemaMode: PRISM_CINEMA_MODE,
    stationaryCamera: true,
    macros: Object.freeze([
      Object.freeze({ id: 'cauchyDispersionIndex', label: 'Cauchy Dispersion Index', min: 0.3, max: 2.5, default: 1.0, step: 0.05, unit: 'x' }),
      Object.freeze({ id: 'xenonBeamAperture', label: 'Xenon Beam Aperture', min: 0.3, max: 2.2, default: 1.0, step: 0.05, unit: 'x' }),
      Object.freeze({ id: 'baffleCausticGrazing', label: 'Baffle Caustic Grazing', min: 0.2, max: 2.4, default: 1.0, step: 0.05, unit: 'x' }),
      Object.freeze({ id: 'spectralHaze', label: 'Spectral Haze', min: 0.0, max: 2.0, default: 1.0, step: 0.05, unit: 'x' }),
    ]),
    cinemaBuilder: buildAnisotropicCausticPrismScene,
  }),
]);

let _registeredPresets = null;

/**
 * Idempotently registers both physical-optics Cinema 3D SDK presets into preset-sdk.js.
 * Safe to invoke repeatedly; returns the frozen array of registered preset descriptors.
 */
export function registerSdkHarmonicOpticsPresets() {
  if (_registeredPresets) {
    // Re-ensure presence in SDK registry maps cleanly without duplicating entries
    for (let i = 0; i < PRESET_SPECS.length; i++) {
      defineSonoraPreset(PRESET_SPECS[i]);
    }
    return _registeredPresets;
  }
  const list = [];
  for (let i = 0; i < PRESET_SPECS.length; i++) {
    list.push(defineSonoraPreset(PRESET_SPECS[i]));
  }
  _registeredPresets = Object.freeze(list);
  return _registeredPresets;
}

export const SDK_HARMONIC_OPTICS_PRESETS = registerSdkHarmonicOpticsPresets();
