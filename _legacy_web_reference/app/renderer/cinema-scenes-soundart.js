// Sonora Cinema 3D — Sound-Art & Signature Flagships Barrel + Chromesthesia Glass Harp
// Uses explicit named re-exports for compatibility with app/build-preview.mjs.
// Relocated from deleted cinema-scenes-soundart-v2.js: ONLY `evaluateChromesthesiaCausticRibbon`
// and `buildChromesthesiaGlassHarpScene` plus their minimal GLSL3/geometry/DSP helpers.

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import {
  getStudioSoftboxEnvMap,
  createChamferedBoxGeometry,
} from './pbr-surface-kit.js';

// Re-exports: Wave 3A, Wave 3B, and Phase 8 Signature 5K Flagships
export {
  evaluateWellenwanneWaveField,
  buildWellenwanneCausticsScene,
  computeInverseDwellIntensity,
  synthesizeXyVectorTrajectory,
  buildXyVectorOscilloscopeScene,
} from './cinema-scenes-soundart-a.js';

export {
  evaluateSynchromyOpticalColumn,
  buildSynchromyLightOrganScene,
} from './cinema-scenes-soundart-b.js';

export {
  evaluateHokusaiWaveCrest,
  buildHokusaiWoodblockCrestScene,
  evaluateAbyssalCausticField,
  buildWylandAbyssalCausticsScene,
  evaluateKurokawaAccretionShock,
  buildKurokawaUnfoldNebulaScene,
  evaluateBiophonyNicheStratum,
  buildBiophonySpectralTapestryScene,
  evaluateSkunkworksMachPlume,
  buildSkunkworksMachPlumeScene,
  evaluateLozanoSearchlightBeam,
  buildLozanoVoiceArrayScene,
} from './cinema-scenes-signature.js';

export {
  evaluateIkedaBarcodeStratum,
  buildIkedaTestPatternScene,
  evaluateHenkePhaseManifold,
  buildHenkeEquationManifoldScene,
  evaluateVogelSonicSculpture,
  buildVogelSonicSculptureScene,
} from './cinema-scenes-masterworks.js';

// ============================================================================
// SHARED ZERO-GC SCRATCH STATE & CONSTANTS (Chromesthesia Glass Harp)
// ============================================================================
const _vecA = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quatA = new THREE.Quaternion();
const _scaleV = new THREE.Vector3(1, 1, 1);
const _upAxis = new THREE.Vector3(0, 1, 0);
const _tintColor = new THREE.Color(0xffffff);

const PI = Math.PI;

// Chromesthesia Glass Harp constants
const GH_BLADE_COUNT = 12;
const GH_HALF_SPAN_X = 5.4;
const GH_ARC_RADIUS = 16.0;
const GH_RAIL_Y = -2.2;
const GH_FLOOR_Y = -2.68;
const GH_RI_RED = 1.514;
const GH_RI_BLUE = 1.534;

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

function safeArrSample(arr, idx) {
  if (!arr || idx < 0 || idx >= arr.length) return 0;
  const v = arr[idx];
  return Number.isFinite(v) ? clamp01(v) : 0;
}

function wrap01(v) {
  if (!Number.isFinite(v)) return 0;
  const r = v % 1.0;
  return r < 0 ? r + 1.0 : r;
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

// ============================================================================
// SHARED GLSL3 SAFETY, ANTI-NAN/INF GUARDS, KEY HUE & TINT HELPERS
// ============================================================================
const GLSL3_SAFETY_HELPERS = `
bool isBadFloat(float x) {
  return !(x == x) || abs(x) > 65000.0;
}
float safeFloat(float x, float fallback) {
  return isBadFloat(x) ? fallback : x;
}
vec3 safeVec3(vec3 v) {
  return vec3(
    isBadFloat(v.x) ? 0.0 : v.x,
    isBadFloat(v.y) ? 0.0 : v.y,
    isBadFloat(v.z) ? 0.0 : v.z
  );
}
vec3 safeNormalize(vec3 v, vec3 fallback) {
  vec3 s = safeVec3(v);
  float lenSq = dot(s, s);
  if (lenSq < 1e-8 || isBadFloat(lenSq)) return fallback;
  return s * inversesqrt(lenSq);
}
float safePow(float base, float expv) {
  return pow(max(1e-5, safeFloat(base, 1e-5)), expv);
}
float sqr(float x) {
  float s = safeFloat(x, 0.0);
  return s * s;
}
vec3 clampHdr(vec3 c) {
  return clamp(safeVec3(c), vec3(0.0), vec3(22.0));
}
vec3 hsvToRgb(float h, float s, float v) {
  float hh = fract(safeFloat(h, 0.0));
  vec3 p = abs(fract(vec3(hh) + vec3(0.0, 0.6666667, 0.3333333)) * 6.0 - 3.0);
  vec3 rgb = clamp(p - 1.0, vec3(0.0), vec3(1.0));
  return clamp(safeFloat(v, 0.0), 0.0, 4.0) * mix(vec3(1.0), rgb, clamp(safeFloat(s, 0.0), 0.0, 1.0));
}
vec3 rotateHue(vec3 col, float hueShift01, float amount) {
  float a = clamp(safeFloat(amount, 0.0), 0.0, 1.0);
  if (a < 0.004) return col;
  float angle = safeFloat(hueShift01, 0.0) * 6.28318530718;
  float c = cos(angle);
  float s = sin(angle);
  vec3 k = vec3(0.57735027);
  vec3 sCol = safeVec3(col);
  vec3 rot = sCol * c + cross(k, sCol) * s + k * dot(k, sCol) * (1.0 - c);
  return mix(sCol, max(vec3(0.0), rot), a);
}
vec3 applyLuminanceTint(vec3 base, vec3 tintCol, float tintStr) {
  float t = clamp(safeFloat(tintStr, 0.0), 0.0, 1.0);
  if (t <= 0.004) return base;
  vec3 sBase = safeVec3(base);
  float lum = dot(sBase, vec3(0.2126, 0.7152, 0.0722));
  float blackMask = smoothstep(0.005, 0.075, lum);
  vec3 sTint = max(vec3(0.04), safeVec3(tintCol));
  float tintLum = max(0.16, dot(sTint, vec3(0.2126, 0.7152, 0.0722)));
  vec3 normTint = clamp(sTint / tintLum, vec3(0.12), vec3(2.8));
  vec3 shifted = mix(vec3(lum), sBase, 0.28) * mix(vec3(1.0), normTint, 0.90);
  float shiftLum = max(1e-4, dot(shifted, vec3(0.2126, 0.7152, 0.0722)));
  shifted *= lum / shiftLum;
  return mix(sBase, shifted, t * blackMask);
}
`;

// Constant-index uniform lookup for strict WebGL2 / GLSL ES 3.00 / SwiftShader portability
const GLSL3_SAMPLE_CHROMA = `
float sampleChroma(int idx) {
  int i = clamp(idx, 0, 11);
  if (i == 0) return clamp(safeFloat(uChroma[0], 0.0), 0.0, 1.0);
  if (i == 1) return clamp(safeFloat(uChroma[1], 0.0), 0.0, 1.0);
  if (i == 2) return clamp(safeFloat(uChroma[2], 0.0), 0.0, 1.0);
  if (i == 3) return clamp(safeFloat(uChroma[3], 0.0), 0.0, 1.0);
  if (i == 4) return clamp(safeFloat(uChroma[4], 0.0), 0.0, 1.0);
  if (i == 5) return clamp(safeFloat(uChroma[5], 0.0), 0.0, 1.0);
  if (i == 6) return clamp(safeFloat(uChroma[6], 0.0), 0.0, 1.0);
  if (i == 7) return clamp(safeFloat(uChroma[7], 0.0), 0.0, 1.0);
  if (i == 8) return clamp(safeFloat(uChroma[8], 0.0), 0.0, 1.0);
  if (i == 9) return clamp(safeFloat(uChroma[9], 0.0), 0.0, 1.0);
  if (i == 10) return clamp(safeFloat(uChroma[10], 0.0), 0.0, 1.0);
  return clamp(safeFloat(uChroma[11], 0.0), 0.0, 1.0);
}
`;

// Analytical darkroom stripbox + warm-copper environment dome (zero CubeUV mismatch)
const GLSL3_STUDIO_SOFTBOX_ENV = `
vec3 sampleStudioSoftboxEnv(vec3 R, float rough, float copperGlow, float stageRig, float burst) {
  vec3 r = safeNormalize(R, vec3(0.0, 1.0, 0.0));
  float rg = clamp(safeFloat(rough, 0.08), 0.015, 0.85);
  float soft = mix(0.018, 0.26, rg);

  vec3 env = vec3(0.0046, 0.0064, 0.0124);

  vec3 keyTint = vec3(0.96, 0.99, 1.06);
  vec3 rimTint = vec3(0.74, 0.90, 1.10);
  vec3 copperTint = vec3(0.60, 0.24, 0.055);
  if (stageRig > 0.5 && stageRig < 1.5) {
    keyTint = vec3(1.06, 0.94, 0.80);
    rimTint = vec3(0.96, 0.60, 0.24);
    copperTint = vec3(0.72, 0.26, 0.060);
  } else if (stageRig > 1.5 && stageRig < 2.5) {
    keyTint = vec3(0.90, 1.02, 1.06);
    rimTint = vec3(0.28, 0.96, 0.88);
    copperTint = vec3(0.18, 0.48, 0.58);
  } else if (stageRig > 2.5) {
    keyTint = vec3(0.96, 0.92, 1.10);
    rimTint = vec3(0.70, 0.48, 1.10);
    copperTint = vec3(0.54, 0.20, 0.38);
  }

  float ovY = smoothstep(0.70 - soft * 0.24, 0.94 + soft * 0.04, r.y);
  float ovZ = 1.0 - smoothstep(0.08, 0.22 + soft * 0.24, abs(r.z));
  float ovX = 1.0 - smoothstep(0.34, 0.72 + soft * 0.10, abs(r.x));
  env += keyTint * (ovY * ovZ * ovX) * (1.28 + burst * 1.05);

  float leftStrip = (1.0 - smoothstep(0.055, 0.165 + soft * 0.22, abs(r.x + 0.84)))
                  * (1.0 - smoothstep(0.16, 0.42 + soft * 0.22, abs(r.z + 0.18)))
                  * smoothstep(0.04, 0.24, r.y) * (1.0 - smoothstep(0.72, 0.90, r.y));
  env += keyTint * leftStrip * (1.18 + burst * 0.96);

  float rightStrip = (1.0 - smoothstep(0.050, 0.150 + soft * 0.20, abs(r.x - 0.82)))
                   * (1.0 - smoothstep(0.14, 0.38 + soft * 0.20, abs(r.z - 0.14)))
                   * smoothstep(0.06, 0.26, r.y) * (1.0 - smoothstep(0.68, 0.88, r.y));
  env += rimTint * rightStrip * (1.02 + burst * 1.08);

  float frontStrip = (1.0 - smoothstep(0.045, 0.135 + soft * 0.16, abs(r.x + 0.22)))
                   * smoothstep(0.68 - soft * 0.18, 0.92, r.z)
                   * (1.0 - smoothstep(0.06, 0.19 + soft * 0.18, abs(r.y - 0.40)));
  env += keyTint * frontStrip * (0.88 + burst * 0.78);

  float horiz = 1.0 - smoothstep(0.015, 0.068 + soft * 0.12, abs(r.y - 0.06));
  env += mix(keyTint, rimTint, 0.5) * horiz * (0.14 + burst * 0.20) * smoothstep(0.28, 0.88, abs(r.x));

  float coilBand = (1.0 - smoothstep(0.065, 0.24 + soft * 0.22, abs(r.y + 0.26)))
                 * (0.42 + 0.58 * (1.0 - smoothstep(0.12, 0.88, abs(r.z))));
  env += copperTint * coilBand * (0.36 + copperGlow * 1.05);

  return env;
}
`;

// Shared stage-rig palette + key-hue rotation
const GLSL3_SOUNDART_V2_PALETTE = `
void soundArtV2Palette(
  float rig,
  float keyHue,
  vec3 tintCol,
  float tintStr,
  out vec3 primaryCol,
  out vec3 secondaryCol,
  out vec3 coreCol
) {
  if (rig > 0.5 && rig < 1.5) {
    primaryCol = vec3(1.18, 0.68, 0.18);
    secondaryCol = vec3(0.24, 0.62, 1.24);
    coreCol = vec3(1.38, 1.22, 0.92);
  } else if (rig > 1.5 && rig < 2.5) {
    primaryCol = vec3(0.14, 1.12, 0.86);
    secondaryCol = vec3(0.20, 0.68, 1.28);
    coreCol = vec3(1.06, 1.42, 1.32);
  } else if (rig > 2.5) {
    primaryCol = vec3(0.56, 0.36, 1.28);
    secondaryCol = vec3(0.20, 0.88, 1.22);
    coreCol = vec3(1.18, 1.14, 1.46);
  } else {
    primaryCol = vec3(0.14, 0.82, 1.26);
    secondaryCol = vec3(1.14, 0.56, 0.22);
    coreCol = vec3(1.08, 1.28, 1.44);
  }
  primaryCol = rotateHue(primaryCol, keyHue, 0.42);
  secondaryCol = rotateHue(secondaryCol, keyHue + 0.18, 0.28);
  if (tintStr > 0.004) {
    primaryCol = applyLuminanceTint(primaryCol, tintCol, tintStr);
    secondaryCol = applyLuminanceTint(secondaryCol, tintCol, tintStr);
    coreCol = applyLuminanceTint(coreCol, tintCol, tintStr);
  }
}
`;

// Shared isotropic camera framing (4:3 .. 32:9 @ 5K)
function computeKineticCameraFraming(aspect = 16 / 9, {
  heroHalfWidth = 7.0,
  heroHalfHeight = 4.5,
  vFovDeg = 40,
  margin = 1.14,
  minDist = 10.0,
  maxDist = 26.0,
} = {}) {
  const safeAspect = clamp(Number.isFinite(aspect) ? aspect : 16 / 9, 0.75, 4.5);
  const safeFov = clamp(Number.isFinite(vFovDeg) ? vFovDeg : 40, 24, 80);
  const safeMargin = clamp(Number.isFinite(margin) ? margin : 1.14, 1.0, 1.8);
  const halfVRad = (safeFov * Math.PI) / 360.0;
  const tanV = Math.tan(halfVRad);
  const tanH = tanV * safeAspect;
  const distV = Math.max(0.5, heroHalfHeight) / Math.max(0.1, tanV);
  const distH = Math.max(0.5, heroHalfWidth) / Math.max(0.1, tanH);
  const distance = clamp(Math.max(distV, distH) * safeMargin, minDist, maxDist);

  return {
    distance,
    aspect: safeAspect,
    visibleHalfWidth: distance * tanH,
    visibleHalfHeight: distance * tanV,
    fitsHorizontal: distH <= distance,
    fitsVertical: distV <= distance,
  };
}

// Multi-finish geometry merger (1 draw for heterogeneous rigs, carries `aMeta`)
function mergeMultiFinishParts(parts) {
  let totalVerts = 0;
  let totalIndices = 0;

  for (let i = 0; i < parts.length; i++) {
    const geo = parts[i].geometry;
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const count = geo.attributes.position.count;
    totalVerts += count;
    totalIndices += geo.index ? geo.index.count : count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const metalRough = new Float32Array(totalVerts * 2);
  const emissives = new Float32Array(totalVerts * 3);
  const meta = new Float32Array(totalVerts * 2); // .x = partTag, .y = accentSlot (0..1)
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    const geo = part.geometry;
    const posArr = geo.attributes.position.array;
    const normArr = geo.attributes.normal.array;
    const uvAttr = geo.attributes.uv;
    const uvArr = uvAttr ? uvAttr.array : null;
    const count = geo.attributes.position.count;

    const c = part.color || [0.08, 0.10, 0.14];
    const em = part.emissive || [0, 0, 0];
    const met = part.metalness ?? 0.9;
    const rgh = part.roughness ?? 0.3;
    const tag = part.tag ?? 0.0;
    const slot = part.slot ?? 0.0;

    positions.set(posArr, vOffset * 3);
    normals.set(normArr, vOffset * 3);

    for (let v = 0; v < count; v++) {
      const dst2 = (vOffset + v) * 2;
      const dst3 = (vOffset + v) * 3;
      if (uvArr) {
        uvs[dst2] = uvArr[v * 2];
        uvs[dst2 + 1] = uvArr[v * 2 + 1];
      }
      colors[dst3] = c[0];
      colors[dst3 + 1] = c[1];
      colors[dst3 + 2] = c[2];
      metalRough[dst2] = met;
      metalRough[dst2 + 1] = rgh;
      emissives[dst3] = em[0];
      emissives[dst3 + 1] = em[1];
      emissives[dst3 + 2] = em[2];
      meta[dst2] = tag;
      meta[dst2 + 1] = slot;
    }

    if (geo.index) {
      const srcIdx = geo.index.array;
      for (let k = 0; k < srcIdx.length; k++) {
        indices[iOffset + k] = srcIdx[k] + vOffset;
      }
      iOffset += srcIdx.length;
    } else {
      for (let k = 0; k < count; k++) {
        indices[iOffset + k] = k + vOffset;
      }
      iOffset += count;
    }

    vOffset += count;
    geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  merged.setAttribute('aMetalRough', new THREE.BufferAttribute(metalRough, 2));
  merged.setAttribute('aEmissive', new THREE.BufferAttribute(emissives, 3));
  merged.setAttribute('aMeta', new THREE.BufferAttribute(meta, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

// Zero-GC multi-scale DSP + chroma/beat/key packer (64x1 RGBA8)
function createSoundArtV2DspPack() {
  const bands64 = new Float32Array(64);
  const peaks64 = new Float32Array(64);
  const transients64 = new Float32Array(64);
  const prevBands = new Float32Array(64);
  const chroma12 = new Float32Array(12);
  const texData = new Uint8Array(64 * 4);

  const texture = new THREE.DataTexture(texData, 64, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;

  let initialized = false;
  let synthBeatPhase = 0;

  const scalars = {
    fastTransient: 0,
    punchGroove: 0,
    macroEnvelope: 0,
    centroid: 0.5,
    energy: 0,
    bass: 0,
    mid: 0,
    high: 0,
    idleBlend: 0,
    beatPhase: 0,
    downbeatPulse: 0,
    keyHue: 0,
    keyIndex: 0,
    time: 0,
  };

  function update(ballistics, audioData, dt = 1 / 60) {
    const b = ballistics || {};
    const ad = audioData || {};
    const safeDt = clamp(dt, 0.001, 0.05);
    const t = Number.isFinite(b.simTime)
      ? b.simTime
      : (Number.isFinite(b.time) ? b.time : scalars.time + safeDt);

    scalars.time = t;
    scalars.idleBlend = clamp01(b.idleBlend ?? 0);
    scalars.energy = clamp01(b.energy ?? 0.24);
    scalars.bass = clamp01(b.bass ?? 0.22);
    scalars.mid = clamp01(b.mid ?? 0.20);
    scalars.high = clamp01(b.high ?? 0.18);
    scalars.centroid = clamp01(b.spectralCentroid ?? 0.5);
    scalars.fastTransient = clamp01(b.fastTransient ?? b.spectralFlux ?? 0);
    scalars.punchGroove = clamp01(b.punchGroove ?? b.subBass ?? scalars.bass);
    scalars.macroEnvelope = clamp01(b.macroEnvelope ?? b.energy ?? 0.24);

    const srcB = b.bands64 && b.bands64.length >= 64 ? b.bands64 : null;
    const srcP = b.peaks64 && b.peaks64.length >= 64 ? b.peaks64 : null;
    const srcT = b.transients64 && b.transients64.length >= 64 ? b.transients64 : null;
    const specSmooth = ad.specSmooth;
    const freqMain = ad.freqMain;
    const rawLen = specSmooth && specSmooth.length >= 16
      ? specSmooth.length
      : (freqMain && freqMain.length >= 16 ? freqMain.length : 0);

    const peakDecay = Math.exp(-safeDt * 1.45);
    const trDecay = Math.exp(-safeDt * 9.5);
    const idleMix = scalars.idleBlend;

    for (let i = 0; i < 64; i++) {
      let val = 0;
      if (srcB) {
        val = safeArrSample(srcB, i);
      } else if (rawLen > 0) {
        const u = i / 63;
        const bin = Math.min(rawLen - 1, Math.floor(Math.pow(u, 1.45) * (rawLen * 0.78)));
        const raw = specSmooth ? specSmooth[bin] : (freqMain[bin] || 0) / 255;
        val = Number.isFinite(raw) ? clamp01(raw) : 0;
      } else {
        const u = i / 63;
        const lowEnv = Math.exp(-u * u * 12.0) * scalars.bass;
        const midEnv = Math.exp(-((u - 0.38) / 0.22) * ((u - 0.38) / 0.22)) * scalars.mid;
        const highEnv = Math.exp(-((u - 0.78) / 0.24) * ((u - 0.78) / 0.24)) * scalars.high;
        val = clamp01(lowEnv + midEnv + highEnv);
      }

      if (idleMix > 0.02 && !srcB) {
        const u = i / 63;
        const wave = 0.5 + 0.5 * Math.sin(u * 18.0 - t * 3.4 + Math.sin(u * 7.0 + t * 1.7) * 1.4);
        const kick = Math.pow(Math.max(0, Math.sin(t * 2.2)), 6.0) * Math.exp(-u * 6.0);
        const synth = clamp01(0.08 + wave * 0.28 * (1.0 - u * 0.42) + kick * 0.68);
        val = val * (1.0 - idleMix * 0.78) + synth * (idleMix * 0.78);
      }

      bands64[i] = val;

      if (srcP) {
        peaks64[i] = Math.max(val, safeArrSample(srcP, i));
      } else {
        peaks64[i] = Math.max(val, peaks64[i] * peakDecay);
      }

      if (srcT) {
        transients64[i] = safeArrSample(srcT, i);
      } else {
        const delta = initialized ? Math.max(0, val - prevBands[i]) : 0;
        const pulse = Math.min(1.0, delta * 7.5 + scalars.fastTransient * (0.28 + 0.45 * val));
        transients64[i] = Math.max(pulse, transients64[i] * trDecay);
      }
      prevBands[i] = val;

      const o = i * 4;
      texData[o] = Math.round(bands64[i] * 255);
      texData[o + 1] = Math.round(peaks64[i] * 255);
      texData[o + 2] = Math.round(transients64[i] * 255);
      texData[o + 3] = 255;
    }

    if (idleMix > 0.35 && !srcB) {
      const syntheticBeat = Math.pow(Math.max(0, Math.sin(t * 2.2)), 6.0);
      scalars.fastTransient = Math.max(scalars.fastTransient, syntheticBeat * 0.58 * idleMix);
      scalars.punchGroove = Math.max(scalars.punchGroove, (0.18 + syntheticBeat * 0.48) * idleMix);
    }

    const srcC = (b.chroma12 && b.chroma12.length >= 12)
      ? b.chroma12
      : ((ad.chroma12 && ad.chroma12.length >= 12) ? ad.chroma12 : null);
    if (srcC) {
      for (let i = 0; i < 12; i++) {
        chroma12[i] = safeArrSample(srcC, i);
      }
    } else {
      for (let i = 0; i < 12; i++) chroma12[i] = 0;
      for (let k = 0; k < 64; k++) {
        const octW = k < 10 ? 0.65 : (k < 46 ? 1.0 : 0.72);
        const pc = k % 12;
        const v = bands64[k] * octW + transients64[k] * 0.32;
        if (v > chroma12[pc]) chroma12[pc] = Math.min(1.0, v * 0.85 + chroma12[pc] * 0.15);
        else chroma12[pc] = Math.min(1.0, chroma12[pc] + v * 0.18);
      }
      if (idleMix > 0.25 && !srcB) {
        for (let i = 0; i < 12; i++) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 0.9 + i * 0.82);
          const triad = (i === 0 || i === 4 || i === 7 || i === 11) ? 0.26 : 0.08;
          chroma12[i] = clamp01(chroma12[i] * (1.0 - idleMix * 0.55) + (triad + pulse * 0.28) * idleMix * 0.55);
        }
      }
    }

    synthBeatPhase = wrap01(synthBeatPhase + safeDt * (1.9 + scalars.punchGroove * 0.45));
    const rawPhase = Number.isFinite(b.beatPhase)
      ? b.beatPhase
      : (Number.isFinite(ad.beatPhase) ? ad.beatPhase : synthBeatPhase);
    scalars.beatPhase = wrap01(rawPhase);

    const rawDownbeat = Number.isFinite(b.downbeatPulse)
      ? b.downbeatPulse
      : (Number.isFinite(ad.downbeatPulse)
        ? ad.downbeatPulse
        : clamp01(scalars.fastTransient * 0.88 + Math.max(0.0, scalars.punchGroove - 0.52) * 0.55));
    scalars.downbeatPulse = clamp01(rawDownbeat);

    const rawHueDeg = Number.isFinite(b.keyHueDeg)
      ? b.keyHueDeg
      : (Number.isFinite(ad.keyHueDeg) ? ad.keyHueDeg : 0);
    const wrappedHueDeg = ((rawHueDeg % 360.0) + 360.0) % 360.0;
    scalars.keyHue = wrappedHueDeg / 360.0;

    const rawKeyIdx = Number.isFinite(b.keyIndex)
      ? Math.floor(b.keyIndex)
      : (Number.isFinite(ad.keyIndex) ? Math.floor(ad.keyIndex) : Math.round(scalars.keyHue * 12.0));
    scalars.keyIndex = ((rawKeyIdx % 12) + 12) % 12;

    initialized = true;
    texture.needsUpdate = true;
    return scalars;
  }

  return {
    bands64,
    peaks64,
    transients64,
    chroma12,
    texture,
    scalars,
    update,
    dispose() {
      texture.dispose();
    },
  };
}

function createSharedSoundArtUniforms(dsp) {
  return {
    uAudioSpectrumTex: { value: dsp.texture },
    uChroma: { value: dsp.chroma12 },
    uBeatPhase: { value: 0.0 },
    uDownbeatPulse: { value: 0.0 },
    uKeyHue: { value: 0.0 },
    uKeyIndex: { value: 0.0 },
    uFastTransient: { value: 0.0 },
    uPunchGroove: { value: 0.0 },
    uMacroEnvelope: { value: 0.0 },
    uStageRig: { value: 0.0 },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
    uTime: { value: 0.0 },
    uPixelRatio: { value: 1.0 },
  };
}

function syncSharedSoundArtUniforms(u, s, stageRig, tintColor, tintStr, pixelRatio) {
  u.uBeatPhase.value = s.beatPhase;
  u.uDownbeatPulse.value = s.downbeatPulse;
  u.uKeyHue.value = s.keyHue;
  u.uKeyIndex.value = s.keyIndex;
  u.uFastTransient.value = s.fastTransient;
  u.uPunchGroove.value = s.punchGroove;
  u.uMacroEnvelope.value = s.macroEnvelope;
  u.uStageRig.value = Number.isFinite(stageRig) ? stageRig : 0;
  u.uTintColor.value.copy(tintColor);
  u.uTintStrength.value = tintStr;
  u.uTime.value = s.time;
  u.uPixelRatio.value = clamp(Number.isFinite(pixelRatio) ? pixelRatio : 1.0, 0.5, 4.0);
}

function createBeveledPrismBladeGeometry(width, depth, height) {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -depth * 0.42);
  shape.lineTo(hw, -depth * 0.42);
  shape.lineTo(hw * 0.62, depth * 0.18);
  shape.lineTo(0.0, depth * 0.58);
  shape.lineTo(-hw * 0.62, depth * 0.18);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.024,
    bevelSize: 0.02,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geo.rotateX(-PI * 0.5);
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    geo.translate(0, -geo.boundingBox.min.y, 0);
  }
  geo.computeVertexNormals();
  return geo;
}

function createMultiFinishChassisMaterial(uniforms, accentGain = 0.65) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    vertexShader: `
      in vec3 aColor;
      in vec2 aMetalRough;
      in vec3 aEmissive;
      in vec2 aMeta;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out vec3 vAlbedo;
      out vec2 vMetalRough;
      out vec3 vEmissive;
      out vec2 vMeta;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vAlbedo = aColor;
        vMetalRough = aMetalRough;
        vEmissive = aEmissive;
        vMeta = aMeta;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec3 vAlbedo;
      in vec2 vMetalRough;
      in vec3 vEmissive;
      in vec2 vMeta;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SAMPLE_CHROMA}
      ${GLSL3_STUDIO_SOFTBOX_ENV}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float NdotV = clamp(dot(N, V), 0.0, 1.0);
        vec3 R = reflect(-V, N);

        float metal = clamp(vMetalRough.x, 0.0, 1.0);
        float rough = clamp(vMetalRough.y, 0.08, 0.72);
        vec3 F0 = mix(vec3(0.04), vAlbedo, metal);
        vec3 fresnel = F0 + (vec3(1.0) - F0) * safePow(1.0 - NdotV, 5.0);

        vec3 env = sampleStudioSoftboxEnv(R, rough, uPunchGroove * 0.45 + uDownbeatPulse * 0.35, uStageRig, uFastTransient * 0.40);
        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);

        float slot = clamp(vMeta.y, 0.0, 1.0);
        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(clamp(int(slot * 63.0 + 0.5), 0, 63), 0), 0).rgb;
        float cIdx = sampleChroma(int(slot * 11.0 + 0.5));
        float diodePulse = 0.22 + sp.b * 0.58 + uFastTransient * 0.35 + uDownbeatPulse * 0.42 + cIdx * 0.30;

        vec3 emRaw = vEmissive;
        float emMag = length(emRaw);
        vec3 em = emMag > 0.001
          ? mix(emRaw, primaryCol * emMag, 0.55) * diodePulse * ${accentGain.toFixed(3)}
          : vec3(0.0);

        float rim = safePow(1.0 - NdotV, 3.2);
        vec3 col = vAlbedo * (0.14 + 0.06 * rim) + env * fresnel * 0.56 + em;
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  });
}

// ============================================================================
// PURE-JS HELPER: CHROMESTHESIA GLASS HARP CAUSTIC RIBBON FIELD
// ============================================================================
/**
 * Pure deterministic analytical twin of the `chromesthesia-glass-harp` Cauchy
 * spectral dispersion caustic ribbon emitted by each of the 12 C..B prism blades.
 */
export function evaluateChromesthesiaCausticRibbon({
  bladeIdx = 0,
  u = 0.5,
  v = 0.5,
  chromaVal = 0.4,
  transient = 0,
  keyIndex = 0,
} = {}) {
  const bIdx = ((Math.floor(Number.isFinite(bladeIdx) ? bladeIdx : 0) % 12) + 12) % 12;
  const kIdx = ((Math.floor(Number.isFinite(keyIndex) ? keyIndex : 0) % 12) + 12) % 12;
  const uu = clamp01(u);
  const vv = clamp01(v);
  const ch = clamp01(chromaVal);
  const tr = clamp01(transient);

  const rawDiff = Math.abs(bIdx - kIdx);
  const semiDist = Math.min(rawDiff, 12 - rawDiff);
  const keyAffinity = semiDist === 0 ? 1.0
    : (semiDist === 5 ? 0.88
      : (semiDist === 3 || semiDist === 4 ? 0.76
        : (semiDist === 2 ? 0.52 : 0.34)));

  const cauchySpread = (GH_RI_BLUE - GH_RI_RED) * (1.8 + uu * 5.2 + tr * 1.4);
  const vCenter = vv - 0.5;
  const profR = Math.exp(-((vCenter + cauchySpread) * (vCenter + cauchySpread)) / 0.045);
  const profG = Math.exp(-(vCenter * vCenter) / 0.042);
  const profB = Math.exp(-((vCenter - cauchySpread) * (vCenter - cauchySpread)) / 0.048);

  const lengthFade = Math.sin(uu * PI * 0.92 + 0.08) * Math.exp(-uu * 1.15);
  const amp = (0.14 + ch * 0.86 + tr * 0.72) * (0.62 + 0.38 * keyAffinity) * lengthFade;

  const bladeHue = ((bIdx * 30) % 360) / 360.0;
  const intensityR = clamp(profR * amp * 1.25, 0.0, 4.0);
  const intensityG = clamp(profG * amp * 1.18, 0.0, 4.0);
  const intensityB = clamp(profB * amp * 1.32, 0.0, 4.0);
  const alpha = clamp(Math.max(intensityR, intensityG, intensityB) * 0.65, 0.0, 1.0);

  return {
    intensityR: Number.isFinite(intensityR) ? intensityR : 0,
    intensityG: Number.isFinite(intensityG) ? intensityG : 0,
    intensityB: Number.isFinite(intensityB) ? intensityB : 0,
    dispersionSpread: Number.isFinite(cauchySpread) ? cauchySpread : 0,
    keyAffinity,
    alpha: Number.isFinite(alpha) ? alpha : 0,
    bladeHue,
  };
}

// ============================================================================
// SCENE: CHROMESTHESIA GLASS HARP (`cin3d-chromesthesia-glass-harp`) — 5 Draws
// ============================================================================
export function buildChromesthesiaGlassHarpScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);

  scene.background = new THREE.Color(0x03050c);
  scene.fog = null;
  const studioPmremEnv = getStudioSoftboxEnvMap(options.renderer);
  if (studioPmremEnv) {
    scene.environment = studioPmremEnv;
    scene.environmentIntensity = 1.35;
  } else if (library?.envRT?.texture) {
    scene.environment = library.envRT.texture;
  }

  const dsp = track(createSoundArtV2DspPack());
  const sharedUniforms = createSharedSoundArtUniforms(dsp);

  const moteCount = isSoft ? 6000 : 24000;
  sharedUniforms.uIsSoft = { value: isSoft ? 1.0 : 0.0 };

  const bladeX = new Float32Array(GH_BLADE_COUNT);
  const bladeZ = new Float32Array(GH_BLADE_COUNT);
  const bladeAng = new Float32Array(GH_BLADE_COUNT);
  const bladeH = new Float32Array(GH_BLADE_COUNT);
  for (let i = 0; i < GH_BLADE_COUNT; i++) {
    const u = i / (GH_BLADE_COUNT - 1);
    const x = -GH_HALF_SPAN_X + u * (GH_HALF_SPAN_X * 2.0);
    const ang = Math.asin(clamp(x / GH_ARC_RADIUS, -0.9, 0.9));
    const z = (GH_ARC_RADIUS - Math.cos(ang) * GH_ARC_RADIUS) - 1.55;
    const h = 5.45 - u * 1.95 + Math.sin(u * PI) * 0.35;
    bladeX[i] = x;
    bladeZ[i] = z;
    bladeAng[i] = -ang;
    bladeH[i] = h;
  }

  // --- Draw 1: 12 Precision Optical Crown-Glass & Dichroic Resonant Prism Blades ---
  const bladeGeo = track(createBeveledPrismBladeGeometry(0.68, 0.42, 1.0));
  const bladeMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: sharedUniforms,
    vertexShader: `
      flat out int vBladeIdx;
      out vec3 vLocalPos;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;

      void main() {
        vBladeIdx = gl_InstanceID;
        vLocalPos = position;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * normal));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      flat in int vBladeIdx;
      in vec3 vLocalPos;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uBeatPhase;
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uKeyIndex;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SAMPLE_CHROMA}
      ${GLSL3_STUDIO_SOFTBOX_ENV}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        int bIdx = clamp(vBladeIdx, 0, 11);
        float bNorm = float(bIdx) / 11.0;
        float chromaVal = sampleChroma(bIdx);

        int specBin = clamp(int(bNorm * 56.0 + 3.0), 0, 63);
        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(specBin, 0), 0).rgb;
        float trVal = sp.b;

        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 0.0, 1.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        vec3 Nface = dot(N, V) < 0.0 ? -N : N;
        vec3 R = reflect(-V, Nface);
        float ndv = clamp(dot(Nface, V), 0.0, 1.0);

        float fresnel = 0.043 + 0.86 * safePow(1.0 - ndv, 3.6);
        float rN = refract(-V, Nface, 1.0 / 1.514).x;
        float gN = refract(-V, Nface, 1.0 / 1.522).x;
        float bN = refract(-V, Nface, 1.0 / 1.534).x;
        vec3 cauchyBand = vec3(
          0.5 + 0.5 * cos((rN * 9.0 + vLocalPos.y * 5.0 - uTime * 1.4) + 0.0),
          0.5 + 0.5 * cos((gN * 9.0 + vLocalPos.y * 5.0 - uTime * 1.4) + 2.094),
          0.5 + 0.5 * cos((bN * 9.0 + vLocalPos.y * 5.0 - uTime * 1.4) + 4.188)
        );

        float nodePhase = vLocalPos.y * (10.0 + float(bIdx) * 1.6) - uTime * (2.6 + bNorm * 3.0);
        float fwN = max(1e-4, length(vec2(dFdx(nodePhase), dFdy(nodePhase))));
        float nyq = 1.0 - smoothstep(0.6, 1.8, fwN);
        float wave = mix(0.35, 0.5 + 0.5 * sin(nodePhase), nyq);

        float diff = abs(float(bIdx) - uKeyIndex);
        float semiDist = min(diff, 12.0 - diff);
        float isKey = semiDist < 0.5 ? 1.0 : (abs(semiDist - 5.0) < 0.5 ? 0.65 : (abs(semiDist - 4.0) < 0.5 || abs(semiDist - 3.0) < 0.5 ? 0.45 : 0.15));

        vec3 noteHueCol = hsvToRgb(fract(float(bIdx) / 12.0 + uKeyHue * 0.25), 0.78, 1.05);
        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);
        vec3 bladeCol = mix(noteHueCol, primaryCol, 0.34);

        vec3 env = sampleStudioSoftboxEnv(R, 0.04, uPunchGroove * 0.3, uStageRig, uFastTransient * 0.45);
        float facetEdge = smoothstep(0.22, 0.35, abs(vLocalPos.x)) + smoothstep(0.90, 1.0, vLocalPos.y) * 0.75;
        float excite = 0.22 + chromaVal * 0.92 + trVal * 0.85 + uDownbeatPulse * 0.48 * isKey;

        vec3 glassBody = vec3(0.008, 0.012, 0.022) + env * fresnel * 0.58;
        vec3 prismGlow = bladeCol * (wave * 0.42 + 0.18) * excite
                       + cauchyBand * (0.14 + fresnel * 0.42) * excite * 0.55
                       + mix(bladeCol, coreCol, 0.5) * clamp(facetEdge, 0.0, 1.0) * (0.28 + excite * 0.48);

        vec3 col = glassBody + prismGlow * 0.72;
        col = applyLuminanceTint(col, uTintColor, uTintStrength);

        float alpha = clamp(0.18 + fresnel * 0.42 + clamp(facetEdge, 0.0, 1.0) * 0.28 + chromaVal * 0.18, 0.18, 0.88);
        fragColor = vec4(clampHdr(col), alpha);
      }
    `,
  }));

  const bladeMesh = new THREE.InstancedMesh(bladeGeo, bladeMat, GH_BLADE_COUNT);
  for (let i = 0; i < GH_BLADE_COUNT; i++) {
    _vecA.set(bladeX[i], GH_RAIL_Y, bladeZ[i]);
    _quatA.setFromAxisAngle(_upAxis, bladeAng[i]);
    _scaleV.set(1.0, bladeH[i], 1.0);
    _mat4.compose(_vecA, _quatA, _scaleV);
    bladeMesh.setMatrixAt(i, _mat4);
  }
  bladeMesh.instanceMatrix.needsUpdate = true;
  bladeMesh.renderOrder = 2;
  disposables.push(bladeMesh);
  scene.add(bladeMesh);

  // --- Draw 2: Machined Obsidian & Satin-Brass Optical Mount Rail (1 merged draw) ---
  const railParts = [];
  const railSegs = 28;
  for (let s = 0; s < railSegs; s++) {
    const u0 = s / railSegs;
    const u1 = (s + 1) / railSegs;
    const um = (u0 + u1) * 0.5;
    const x = -(GH_HALF_SPAN_X + 0.55) + um * ((GH_HALF_SPAN_X + 0.55) * 2.0);
    const ang = Math.asin(clamp(x / GH_ARC_RADIUS, -0.9, 0.9));
    const z = (GH_ARC_RADIUS - Math.cos(ang) * GH_ARC_RADIUS) - 1.55;
    const segLen = ((GH_HALF_SPAN_X + 0.55) * 2.0) / railSegs + 0.08;

    const plinth = createChamferedBoxGeometry(segLen, 0.34, 0.94, 0.036, 2);
    plinth.rotateY(-ang);
    plinth.translate(x, GH_RAIL_Y - 0.16, z);
    railParts.push({
      geometry: plinth,
      color: [0.036, 0.042, 0.056],
      metalness: 0.86,
      roughness: 0.34,
      emissive: [0, 0, 0],
      slot: um,
    });

    const brassTrim = createChamferedBoxGeometry(segLen, 0.048, 0.064, 0.010, 2);
    brassTrim.rotateY(-ang);
    brassTrim.translate(x, GH_RAIL_Y - 0.02, z + 0.48);
    railParts.push({
      geometry: brassTrim,
      color: [0.66, 0.48, 0.20],
      metalness: 0.96,
      roughness: 0.22,
      emissive: [0, 0, 0],
      slot: um,
    });

    if (s % 7 === 0 || s === railSegs - 1) {
      const foot = new THREE.CylinderGeometry(0.18, 0.24, 0.15, 64);
      foot.translate(x, GH_RAIL_Y - 0.405, z);
      railParts.push({
        geometry: foot,
        color: [0.58, 0.42, 0.18],
        metalness: 0.95,
        roughness: 0.24,
        emissive: [0, 0, 0],
        slot: um,
      });
    }
  }

  for (let i = 0; i < GH_BLADE_COUNT; i++) {
    const slot = i / 11;
    const cradle = createChamferedBoxGeometry(0.82, 0.16, 0.56, 0.022, 2);
    cradle.rotateY(bladeAng[i]);
    cradle.translate(bladeX[i], GH_RAIL_Y + 0.06, bladeZ[i]);
    railParts.push({
      geometry: cradle,
      color: [0.64, 0.48, 0.20],
      metalness: 0.96,
      roughness: 0.20,
      emissive: [0, 0, 0],
      slot,
    });

    const slit = createChamferedBoxGeometry(0.58, 0.04, 0.24, 0.008, 2);
    slit.rotateY(bladeAng[i]);
    slit.translate(bladeX[i], GH_RAIL_Y + 0.14, bladeZ[i]);
    railParts.push({
      geometry: slit,
      color: [0.75, 0.85, 0.96],
      metalness: 0.2,
      roughness: 0.18,
      emissive: [0.38, 0.82, 1.35],
      slot,
    });
  }

  const railGeo = track(mergeMultiFinishParts(railParts));
  const railMat = track(createMultiFinishChassisMaterial(sharedUniforms, 0.65));
  const railMesh = new THREE.Mesh(railGeo, railMat);
  railMesh.renderOrder = 1;
  scene.add(railMesh);

  // --- Draw 3: 36 Refracted Spectral Caustic Light Ribbons ---
  const ribbonCount = GH_BLADE_COUNT * 3;
  const ribbonGeo = track(new THREE.PlaneGeometry(1.0, 1.0, 2, 24));
  const rPos = ribbonGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    rPos.setY(i, rPos.getY(i) + 0.5);
  }
  const ribDataArr = new Float32Array(ribbonCount * 4);
  const ribMetaArr = new Float32Array(ribbonCount * 2);
  for (let i = 0; i < GH_BLADE_COUNT; i++) {
    for (let ch = 0; ch < 3; ch++) {
      const idx = i * 3 + ch;
      ribDataArr[idx * 4] = bladeX[i];
      ribDataArr[idx * 4 + 1] = bladeZ[i];
      ribDataArr[idx * 4 + 2] = i;
      ribDataArr[idx * 4 + 3] = ch;
      ribMetaArr[idx * 2] = bladeAng[i];
      ribMetaArr[idx * 2 + 1] = bladeH[i];
    }
  }
  ribbonGeo.setAttribute('aRibData', new THREE.InstancedBufferAttribute(ribDataArr, 4));
  ribbonGeo.setAttribute('aRibMeta', new THREE.InstancedBufferAttribute(ribMetaArr, 2));

  const ribbonMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: sharedUniforms,
    vertexShader: `
      in vec4 aRibData;
      in vec2 aRibMeta;

      uniform float uDownbeatPulse;
      uniform float uFastTransient;
      uniform float uTime;

      out vec2 vUv;
      out float vBladeIdx;
      out float vChannel;

      ${GLSL3_SAFETY_HELPERS}

      void main() {
        float bx = aRibData.x;
        float bz = aRibData.y;
        float bIdx = aRibData.z;
        float ch = aRibData.w;
        float ang = aRibMeta.x;
        float bh = aRibMeta.y;

        float across = position.x;
        float along = position.y;

        float dispOffset = (ch - 1.0) * (0.14 + uDownbeatPulse * 0.06);
        float yaw = ang + dispOffset * 1.15;
        float dirX = sin(yaw);
        float dirZ = cos(yaw);

        float reach = (5.4 + uDownbeatPulse * 1.2 + uFastTransient * 0.65) * along;
        float startY = ${GH_RAIL_Y.toFixed(2)} + bh * (0.48 + (ch - 1.0) * 0.07);
        float endY = ${GH_FLOOR_Y.toFixed(2)} + 0.04;
        float py = mix(startY, endY, safePow(along, 0.92));

        float width = 0.28 + along * (0.95 + ch * 0.14 + uDownbeatPulse * 0.28);
        float waveSway = sin(along * 6.0 - uTime * 2.2 + bIdx * 0.7) * 0.06 * along;

        vec3 sideVec = vec3(cos(yaw), 0.0, -sin(yaw));
        vec3 wp = vec3(bx + dirX * reach + waveSway, py, bz + dirZ * reach) + sideVec * (across * width);

        vUv = vec2(across + 0.5, along);
        vBladeIdx = bIdx;
        vChannel = ch;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      in float vBladeIdx;
      in float vChannel;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uKeyIndex;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SAMPLE_CHROMA}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        int bIdx = clamp(int(vBladeIdx + 0.5), 0, 11);
        float chromaVal = sampleChroma(bIdx);
        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(clamp(int((float(bIdx) / 11.0) * 56.0 + 3.0), 0, 63), 0), 0).rgb;

        float xCenter = vUv.x - 0.5;
        float prof = exp(-sqr(xCenter * 3.8));
        float filament = 0.65 + 0.35 * sin(vUv.y * 14.0 - uTime * 3.8 + vBladeIdx * 0.9 + vChannel * 1.1);
        float lenFade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));

        vec3 chCol = vChannel < 0.5
          ? vec3(1.18, 0.28, 0.12)
          : (vChannel < 1.5 ? vec3(0.24, 1.06, 0.62) : vec3(0.18, 0.48, 1.32));
        vec3 noteCol = hsvToRgb(fract(float(bIdx) / 12.0 + uKeyHue * 0.25), 0.72, 1.0);
        vec3 col = mix(chCol, noteCol, 0.42);

        float diff = abs(float(bIdx) - uKeyIndex);
        float semiDist = min(diff, 12.0 - diff);
        float keyBoost = semiDist < 0.5 ? 1.25 : 0.85;

        float amp = (0.045 + chromaVal * 0.24 + sp.b * 0.22 + uDownbeatPulse * 0.16 + uFastTransient * 0.12)
                  * keyBoost * prof * filament * lenFade;
        col = applyLuminanceTint(col * amp, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), clamp(amp, 0.0, 0.65));
      }
    `,
  }));
  const ribbonMesh = new THREE.InstancedMesh(ribbonGeo, ribbonMat, ribbonCount);
  _mat4.identity();
  for (let i = 0; i < ribbonCount; i++) {
    ribbonMesh.setMatrixAt(i, _mat4);
  }
  ribbonMesh.instanceMatrix.needsUpdate = true;
  ribbonMesh.frustumCulled = false;
  ribbonMesh.renderOrder = 3;
  disposables.push(ribbonMesh);
  scene.add(ribbonMesh);

  // --- Draw 4: Dark Obsidian Stage Floor w/ Projected Live Spectral Caustic Interference ---
  const floorGeo = track(new THREE.PlaneGeometry(72, 48));
  floorGeo.rotateX(-PI * 0.5);
  const floorMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: sharedUniforms,
    vertexShader: `
      out vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uPunchGroove;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SAMPLE_CHROMA}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        vec2 p = vWorldPos.xz;
        vec2 tc = p * 0.36;
        vec2 tile = abs(fract(tc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.004), vec2(length(vec2(dFdx(tc.x), dFdy(tc.x))), length(vec2(dFdx(tc.y), dFdy(tc.y)))));
        float joint = max(1.0 - smoothstep(0.0, fw.x * 1.45, tile.x), 1.0 - smoothstep(0.0, fw.y * 1.45, tile.y));

        vec3 caustics = vec3(0.0);
        for (int i = 0; i < 12; i++) {
          float u = float(i) / 11.0;
          float bx = -5.4 + u * 10.8;
          float ang = asin(clamp(bx / 16.0, -0.9, 0.9));
          float bz = (16.0 - cos(ang) * 16.0) - 1.55;
          float yaw = -ang;
          float cs = cos(yaw);
          float sn = sin(yaw);
          vec2 rel = p - vec2(bx, bz);
          vec2 dv = vec2(rel.x * cs - rel.y * sn, rel.x * sn + rel.y * cs);
          float chVal = sampleChroma(i);
          float spread = 0.24 + uDownbeatPulse * 0.08 + dv.y * 0.06;
          float fwd = smoothstep(0.2, 2.2, dv.y) * exp(-max(0.0, dv.y - 1.2) * 0.26);
          float bandR = exp(-sqr((dv.x + spread) * 1.45));
          float bandG = exp(-sqr(dv.x * 1.45));
          float bandB = exp(-sqr((dv.x - spread) * 1.45));
          float fringe = 0.72 + 0.28 * cos(dv.y * 3.8 - uTime * 2.2 + float(i) * 0.8);
          float w = (0.045 + chVal * 0.16 + uFastTransient * 0.05) * fwd * fringe;
          caustics += vec3(bandR, bandG * 0.92, bandB * 1.12) * w;
        }

        float rSq = dot(p, p);
        float distFade = exp(-rSq * 0.0018);
        vec3 base = vec3(0.0024, 0.0036, 0.0074) + vec3(0.008, 0.011, 0.018) * joint * distFade;
        vec3 col = base + rotateHue(caustics, uKeyHue * 0.45, 0.35) * distFade;
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = GH_FLOOR_Y;
  floorMesh.renderOrder = 0;
  scene.add(floorMesh);

  // --- Draw 5: 24,000 (6,000 soft) Suspended Prism-Dust Motes ---
  const mPos = new Float32Array(moteCount * 3);
  const mSeed = new Float32Array(moteCount * 4);
  const mRng = mulberry32(55213);
  for (let i = 0; i < moteCount; i++) {
    mPos[i * 3] = 0;
    mPos[i * 3 + 1] = 0;
    mPos[i * 3 + 2] = 0;
    mSeed[i * 4] = i % GH_BLADE_COUNT;
    mSeed[i * 4 + 1] = mRng();
    mSeed[i * 4 + 2] = mRng();
    mSeed[i * 4 + 3] = mRng();
  }
  const moteGeo = track(new THREE.BufferGeometry());
  moteGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(mSeed, 4));
  const moteMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: sharedUniforms,
    vertexShader: `
      in vec4 aSeed;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uChroma[12];
      uniform float uDownbeatPulse;
      uniform float uKeyHue;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      uniform float uTime;
      uniform float uPixelRatio;

      out vec3 vColor;
      out float vAlpha;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_SAMPLE_CHROMA}
      ${GLSL3_SOUNDART_V2_PALETTE}

      void main() {
        int bIdx = clamp(int(aSeed.x + 0.5), 0, 11);
        float u = float(bIdx) / 11.0;
        float bx = -5.4 + u * 10.8;
        float ang = asin(clamp(bx / 16.0, -0.9, 0.9));
        float bz = (16.0 - cos(ang) * 16.0) - 1.55;
        float bh = 5.45 - u * 1.95 + sin(u * 3.14159265) * 0.35;
        float yaw = -ang;
        float fwdX = sin(yaw);
        float fwdZ = cos(yaw);
        float sideX = cos(yaw);
        float sideZ = -sin(yaw);

        float chromaVal = sampleChroma(bIdx);
        float along = fract(aSeed.y + uTime * 0.025 * (0.4 + aSeed.w));
        float dist = along * 5.6;
        float lat = (aSeed.z - 0.5) * (0.9 + along * 2.2) + sin(uTime * 0.9 + aSeed.w * 12.0) * 0.14;
        float px = bx + fwdX * dist + sideX * lat;
        float pz = bz + fwdZ * dist + sideZ * lat;
        float py = mix(${GH_RAIL_Y.toFixed(2)} + bh * 0.85, ${GH_FLOOR_Y.toFixed(2)} + 0.22, along) + sin(uTime * 0.7 + aSeed.z * 18.0) * 0.28;

        vec4 mv = modelViewMatrix * vec4(px, py, pz, 1.0);
        float zDist = max(2.0, -mv.z);

        vec3 noteCol = hsvToRgb(fract(float(bIdx) / 12.0 + uKeyHue * 0.25), 0.76, 1.15);
        vec3 primaryCol, secondaryCol, coreCol;
        soundArtV2Palette(uStageRig, uKeyHue, uTintColor, uTintStrength, primaryCol, secondaryCol, coreCol);
        float twinkle = 0.45 + 0.55 * sin(uTime * 3.2 + aSeed.w * 37.0);

        vColor = mix(noteCol, coreCol, 0.28);
        vAlpha = twinkle * (1.0 - smoothstep(0.75, 1.0, along)) * (0.22 + chromaVal * 0.65 + uFastTransient * 0.32 + uDownbeatPulse * 0.28);
        gl_PointSize = clamp((7.0 + aSeed.w * 9.5) * uPixelRatio / zDist, 0.8, 2.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vColor;
      in float vAlpha;
      uniform float uIsSoft;
      out vec4 fragColor;
      ${GLSL3_SAFETY_HELPERS}
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float core = exp(-(sqr(c.x) + sqr(c.y)) * 18.0);
        float gain = uIsSoft > 0.5 ? 0.48 : 0.16;
        fragColor = vec4(clampHdr(vColor * core * vAlpha * gain), 1.0);
      }
    `,
  }));
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  motePoints.renderOrder = 4;
  scene.add(motePoints);

  return {
    id: 'chromesthesia-glass-harp',
    tier: SCALE_TIERS.TIER_3_OPTICAL,
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 40,
    vFovDeg: 40,
    exposure: 0.90,
    chromatic: 0.0010,
    vignette: 0.22,
    grain: 0.008,
    anamorphic: 0.14,
    anamorphicTint: 0x7dd3fc,
    bloom: { strength: 0.26, radius: 0.28, threshold: 1.36 },
    initialTime: 1.5,
    cameraConfig: { baseDist: 15.6, heroHalfWidth: 7.75, margin: 1.14, minFactor: 0.86, maxFactor: 1.50 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'chromesthesia-glass-harp',
      drawCalls: 5,
      bladeCount: GH_BLADE_COUNT,
      ribbonCount,
      moteCount,
      usesRaymarching: false,
      stationaryCamera: true,
      cornerCrtProp: false,
    }),
    warmup() {},
    preRender() {},
    update({
      ballistics: b,
      camera,
      aspect = 16 / 9,
      dt = 1 / 60,
      audioData,
      stageRig = 0,
      colorTintHex,
      tintHex,
      colorTintStrength,
      tintStrength,
      pixelRatio = 1,
    } = {}) {
      const s = dsp.update(b, audioData, dt);
      const effTintHex = colorTintHex ?? tintHex ?? null;
      const effTintStr = clamp01(Number(colorTintStrength ?? tintStrength ?? 0) || 0);
      if (effTintHex && effTintStr > 0.004) _tintColor.set(effTintHex);
      else _tintColor.setHex(0xffffff);

      syncSharedSoundArtUniforms(sharedUniforms, s, stageRig, _tintColor, effTintStr, pixelRatio);

      if (camera) {
        const framing = computeKineticCameraFraming(aspect, {
          heroHalfWidth: 7.75,
          heroHalfHeight: 4.35,
          vFovDeg: 40,
          margin: 1.14,
          minDist: 13.6,
          maxDist: 24.0,
        });
        // Stationary Studio Camera Lock (strictly a function of aspect only)
        const elevFixed = 0.24;
        camera.position.set(
          0.0,
          Math.sin(elevFixed) * framing.distance + 0.35,
          Math.cos(elevFixed) * framing.distance
        );
        _lookTarget.set(0, 0.15, 0.0);
        camera.lookAt(_lookTarget);
      }

      return {
        anamorphic: 0.10 + s.fastTransient * 0.12 + s.downbeatPulse * 0.08,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}
