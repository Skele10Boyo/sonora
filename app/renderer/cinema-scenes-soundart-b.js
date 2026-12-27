// Sonora Cinema 3D — Museum-Grade Sound-Art Reference Instruments (Wave 3B)
// 3. cin3d-protrude-flow-ferro   — Homage to Sachiko Kodama *Protrude, Flow*
//    Twin counter-rotating phyllotaxis ferrofluid spires, 128x128 dark-mirror meniscus pool,
//    merged brushed warm-copper Helmholtz coils & anodized dish, studio floor & dipole motes.
// 4. cin3d-synchromy-light-organ — Homage to Norman McLaren *Synchromy* / Ryoji Ikeda *test pattern*
//    64-column optical soundtrack amphitheater with pre-fold Euclidean-derivative Nyquist AA,
//    wet-obsidian planar reflection floor, merged dark-titanium film-gate gantry & top-shutter veil.
//
// Engineering invariants:
// - Self-contained (zero circular imports with cinema-scenes-kinetic.js)
// - Pure-GPU GLSL3 (`glslVersion: THREE.GLSL3`), zero raymarching loops, zero corner CRT props
// - Strict NaN/Inf safety: `sqr(x)` for signed squaring, never `safePow(x, 2.0)` on signed values
// - Strict `edge0 < edge1` in every `smoothstep(edge0, edge1, x)` call
// - Anti-whiteout HDR clamped `[0, 22]`, tuned exposure (`0.94–1.02`) & bloom threshold (`1.26–1.36`)
// - Zero per-frame heap allocations inside `update()` and `preRender()`
// - Deterministic `.dispose()` freeing every geometry, material, texture & planar reflection
// - Isotropic 4:3 to 32:9 @ 5K framing via `computeKineticCameraFraming()`
// - Full Top-Bar Color Tray tinting (`colorTintHex`, `colorTintStrength`) & `stageRig` (`0..3`)

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { createPlanarReflection, REFLECTION_EXCLUDE_LAYER } from './planar-reflection.js';

// ============================================================================
// SHARED ZERO-GC SCRATCH STATE & CONSTANTS
// ============================================================================
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quatA = new THREE.Quaternion();
const _scaleV = new THREE.Vector3();
const _tintColor = new THREE.Color(0xffffff);

const TAU = Math.PI * 2.0;
const GOLDEN_ANGLE = 2.39996322972865332;

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

function smoothstepJS(edge0, edge1, x) {
  const safeVal = Number.isFinite(x) ? x : edge0;
  const span = Math.max(1e-6, edge1 - edge0);
  const t = clamp01((safeVal - edge0) / span);
  return t * t * (3.0 - 2.0 * t);
}

function sampleBinSafe(arr, idx) {
  if (!arr || typeof arr.length !== 'number' || arr.length <= 0) return 0;
  const safeIdx = clamp(Math.floor(Number.isFinite(idx) ? idx : 0), 0, arr.length - 1);
  return clamp01(Number(arr[safeIdx]));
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

/**
 * Isotropic aspect-adaptive framing helper covering 4:3 (1.333) through 32:9 (3.556 @ 5K).
 * Guarantees hero width & height remain fully uncropped with balanced panoramic margins.
 */
function computeKineticCameraFraming(aspect = 16 / 9, {
  heroHalfWidth = 9.0,
  heroHalfHeight = 5.0,
  vFovDeg = 42,
  margin = 1.12,
  minDist = 9.0,
  maxDist = 28.0,
} = {}) {
  const safeAspect = clamp(Number.isFinite(aspect) ? aspect : 16 / 9, 0.75, 4.5);
  const safeFov = clamp(Number.isFinite(vFovDeg) ? vFovDeg : 42, 24, 80);
  const safeMargin = clamp(Number.isFinite(margin) ? margin : 1.12, 1.0, 1.8);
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

// ============================================================================
// SHARED GLSL3 SAFETY, TINT & ANALYTICAL STUDIO SOFTBOX HELPERS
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
vec3 applyStageTint(vec3 col, vec3 tintCol, float tintStr) {
  vec3 c = safeVec3(col);
  float str = clamp(safeFloat(tintStr, 0.0), 0.0, 1.0);
  if (str < 0.004) return c;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // Preserve obsidian #020308 gallery blacks while shifting midtones & speculars cleanly
  float blackMask = smoothstep(0.005, 0.075, lum);
  vec3 safeTint = max(vec3(0.04), safeVec3(tintCol));
  float tintLum = max(0.18, dot(safeTint, vec3(0.2126, 0.7152, 0.0722)));
  vec3 normTint = clamp(safeTint / tintLum, vec3(0.12), vec3(2.8));
  vec3 shifted = mix(vec3(lum), c, 0.28) * mix(vec3(1.0), normTint, 0.90);
  float shiftLum = max(1e-4, dot(shifted, vec3(0.2126, 0.7152, 0.0722)));
  shifted *= lum / shiftLum;
  return mix(c, shifted, str * blackMask);
}
`;

// Analytical infinite-resolution equirectangular studio softbox dome.
// Gives razor-sharp 5K liquid black-chrome reflections with zero CubeUV atlas mismatch
// even when `library.envRT` is absent.
const GLSL3_STUDIO_SOFTBOX_ENV = `
vec3 sampleStudioSoftboxEnv(vec3 R, float rough, float copperGlow, float stageRig, float burst) {
  vec3 r = safeNormalize(R, vec3(0.0, 1.0, 0.0));
  float rg = clamp(safeFloat(rough, 0.08), 0.015, 0.85);
  float soft = mix(0.018, 0.26, rg);

  // Darkroom obsidian negative-fill base keeping sculptural chrome contrast
  vec3 env = vec3(0.0042, 0.0058, 0.0110);

  // Stage rig accents for crisp darkroom stripbox & antique-copper rim temperature
  vec3 keyTint = vec3(0.96, 0.99, 1.05);
  vec3 rimTint = vec3(0.76, 0.90, 1.08);
  vec3 copperTint = vec3(0.56, 0.21, 0.048); // linear warm copper (#b86832)
  if (stageRig > 0.5 && stageRig < 1.5) {
    keyTint = vec3(1.06, 0.94, 0.80);
    rimTint = vec3(0.94, 0.58, 0.24);
    copperTint = vec3(0.68, 0.24, 0.055);
  } else if (stageRig > 1.5 && stageRig < 2.5) {
    keyTint = vec3(0.90, 1.02, 1.06);
    rimTint = vec3(0.32, 0.94, 0.90);
    copperTint = vec3(0.18, 0.46, 0.56);
  } else if (stageRig > 2.5) {
    keyTint = vec3(0.96, 0.92, 1.10);
    rimTint = vec3(0.72, 0.50, 1.08);
    copperTint = vec3(0.52, 0.18, 0.36);
  }

  // 1. Overhead architectural scrim slit (wide crisp liquid-chrome crest highlight)
  float ovY = smoothstep(0.72 - soft * 0.28, 0.93 + soft * 0.04, r.y);
  float ovZ = 1.0 - smoothstep(0.08, 0.22 + soft * 0.24, abs(r.z));
  float ovX = 1.0 - smoothstep(0.34, 0.72 + soft * 0.10, abs(r.x));
  env += keyTint * (ovY * ovZ * ovX) * (1.28 + burst * 1.15);

  // 2. Left cool-silver vertical stripbox (sculptural silhouette edge)
  float leftStrip = (1.0 - smoothstep(0.055, 0.165 + soft * 0.22, abs(r.x + 0.84)))
                  * (1.0 - smoothstep(0.16, 0.42 + soft * 0.22, abs(r.z + 0.18)))
                  * smoothstep(0.04, 0.24, r.y) * (1.0 - smoothstep(0.72, 0.90, r.y));
  env += keyTint * leftStrip * (1.22 + burst * 1.05);

  // 3. Right silver-cyan vertical rim strip (opposite-side sculptural separation)
  float rightStrip = (1.0 - smoothstep(0.050, 0.150 + soft * 0.20, abs(r.x - 0.82)))
                   * (1.0 - smoothstep(0.14, 0.38 + soft * 0.20, abs(r.z - 0.14)))
                   * smoothstep(0.06, 0.26, r.y) * (1.0 - smoothstep(0.68, 0.88, r.y));
  env += rimTint * rightStrip * (1.05 + burst * 1.18);

  // 4. Frontal softbox ridge catcher for chrome spike definition
  float frontStrip = (1.0 - smoothstep(0.045, 0.135 + soft * 0.16, abs(r.x + 0.24)))
                   * smoothstep(0.68 - soft * 0.18, 0.92, r.z)
                   * (1.0 - smoothstep(0.06, 0.19 + soft * 0.18, abs(r.y - 0.42)));
  env += keyTint * frontStrip * (0.92 + burst * 0.85);

  // 5. Crisp architectural horizon hairline
  float horiz = 1.0 - smoothstep(0.015, 0.068 + soft * 0.12, abs(r.y - 0.06));
  env += mix(keyTint, rimTint, 0.5) * horiz * (0.14 + burst * 0.22) * smoothstep(0.28, 0.88, abs(r.x));

  // 6. Warm copper Helmholtz coil grazing reflection band
  float coilBand = (1.0 - smoothstep(0.065, 0.24 + soft * 0.22, abs(r.y + 0.26)))
                 * (0.42 + 0.58 * (1.0 - smoothstep(0.12, 0.88, abs(r.z))));
  env += copperTint * coilBand * (0.36 + copperGlow * 1.15);

  return env;
}
`;

// ============================================================================
// SHARED ZERO-GC MULTI-SCALE DSP PACKER (64x1 RGBA DataTexture)
// ============================================================================
function createSoundArtDspPack() {
  const bands64 = new Float32Array(64);
  const peaks64 = new Float32Array(64);
  const transients64 = new Float32Array(64);
  const prevBands = new Float32Array(64);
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
    time: 0,
  };

  function update(ballistics, audioData, dt = 1 / 60) {
    const b = ballistics || {};
    const safeDt = clamp(dt, 0.001, 0.05);
    const t = Number.isFinite(b.simTime)
      ? b.simTime
      : (Number.isFinite(b.time) ? b.time : scalars.time + safeDt);
    scalars.time = t;
    scalars.idleBlend = clamp01(b.idleBlend ?? 0);
    scalars.energy = clamp01(b.energy ?? 0);
    scalars.bass = clamp01(b.bass ?? 0);
    scalars.mid = clamp01(b.mid ?? 0);
    scalars.high = clamp01(b.high ?? 0);
    scalars.centroid = clamp01(b.spectralCentroid ?? 0.5);
    scalars.fastTransient = clamp01(b.fastTransient ?? b.spectralFlux ?? 0);
    scalars.punchGroove = clamp01(b.punchGroove ?? b.subBass ?? scalars.bass);
    scalars.macroEnvelope = clamp01(b.macroEnvelope ?? b.energy ?? 0);

    const srcB = b.bands64 && b.bands64.length >= 64 ? b.bands64 : null;
    const srcP = b.peaks64 && b.peaks64.length >= 64 ? b.peaks64 : null;
    const srcT = b.transients64 && b.transients64.length >= 64 ? b.transients64 : null;
    const specSmooth = audioData?.specSmooth;
    const freqMain = audioData?.freqMain;
    const rawLen = specSmooth?.length >= 16
      ? specSmooth.length
      : (freqMain?.length >= 16 ? freqMain.length : 0);

    const peakDecay = Math.exp(-safeDt * 1.45);
    const trDecay = Math.exp(-safeDt * 9.5);
    const idleMix = scalars.idleBlend;

    for (let i = 0; i < 64; i++) {
      let val = 0;
      if (srcB) {
        val = clamp01(srcB[i]);
      } else if (rawLen > 0) {
        const u = i / 63;
        const bin = Math.min(rawLen - 1, Math.floor(Math.pow(u, 1.45) * (rawLen * 0.78)));
        val = clamp01(specSmooth ? specSmooth[bin] : (freqMain[bin] || 0) / 255);
      } else {
        const u = i / 63;
        const lowEnv = Math.exp(-u * u * 12.0) * scalars.bass;
        const midEnv = Math.exp(-Math.pow((u - 0.38) / 0.22, 2)) * scalars.mid;
        const highEnv = Math.exp(-Math.pow((u - 0.78) / 0.24, 2)) * scalars.high;
        val = clamp01(lowEnv + midEnv + highEnv);
      }

      if (idleMix > 0.02) {
        const u = i / 63;
        const wave = 0.5 + 0.5 * Math.sin(u * 18.0 - t * 3.8 + Math.sin(u * 7.0 + t * 1.9) * 1.6);
        const kick = Math.pow(Math.max(0, Math.sin(t * 2.4)), 6.0) * Math.exp(-u * 6.0);
        const synth = clamp01(0.10 + wave * 0.32 * (1.0 - u * 0.45) + kick * 0.72);
        val = val * (1.0 - idleMix * 0.78) + synth * (idleMix * 0.78);
      }

      bands64[i] = val;

      if (srcP) {
        peaks64[i] = clamp01(Math.max(val, srcP[i]));
      } else {
        peaks64[i] = Math.max(val, peaks64[i] * peakDecay);
      }

      if (srcT) {
        transients64[i] = clamp01(srcT[i]);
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
      const syntheticBeat = Math.pow(Math.max(0, Math.sin(t * 2.4)), 6.0);
      scalars.fastTransient = Math.max(scalars.fastTransient, syntheticBeat * 0.65 * idleMix);
      scalars.punchGroove = Math.max(scalars.punchGroove, (0.22 + syntheticBeat * 0.55) * idleMix);
    }

    initialized = true;
    texture.needsUpdate = true;
    return scalars;
  }

  return {
    bands64,
    peaks64,
    transients64,
    texture,
    scalars,
    update,
    dispose() {
      texture.dispose();
    },
  };
}

// Zero-dependency multi-finish BufferGeometry merger.
// Packs custom `aColor`, `aMetalRough`, and `aEmissive` attributes so heterogeneous
// metallic/emissive architectural parts render in a single crisp GLSL3 draw call.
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

    const c = part.color || [0.1, 0.12, 0.16];
    const em = part.emissive || [0, 0, 0];
    const met = part.metalness ?? 0.9;
    const rgh = part.roughness ?? 0.3;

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
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

// ============================================================================
// PURE-JS HELPER 3: SACHIKO KODAMA *PROTRUDE, FLOW* PHYLLOTAXIS SPIRE
// ============================================================================
/**
 * Pure deterministic JS twin of the `cin3d-protrude-flow-ferro` tower vertex shader.
 * Low frequencies erupt bold lower thorns while high frequencies erupt fine crown micro-thorns.
 * Raising `punchGroove` lifts tower height `y`; raising `transients64[strataBand]` erupts
 * `thornEruption` and `radius` locally at that exact stratum with zero bleed to distant strata.
 */
export function evaluateFerroPhyllotaxisSpire({
  u = 0,
  v = 0,
  poleSign = 1,
  simTime = 0,
  punchGroove = 0,
  fastTransient = 0,
  bands64 = null,
  transients64 = null,
} = {}) {
  const su = clamp01(u);
  const sv = clamp01(v);
  const pSign = Number.isFinite(poleSign) && poleSign < 0 ? -1.0 : 1.0;
  const t = Number.isFinite(simTime) ? simTime : 0;
  const pg = clamp01(punchGroove);
  const ft = clamp01(fastTransient);

  const strataBand = clamp(Math.floor(sv * 63.0), 0, 63);
  const bandVal = sampleBinSafe(bands64, strataBand);
  const trVal = sampleBinSafe(transients64, strataBand);

  const theta = su * TAU;
  const twist = pSign * (sv * 6.2 + t * (0.44 + pg * 0.26));
  const localTheta = theta - twist;

  // Smooth integer azimuthal modes counter-wound with golden-angle phase offsets (anti-aliased silhouettes)
  const lLoA = 0.5 + 0.5 * Math.cos(localTheta * 5.0 + sv * 14.0 * pSign);
  const lLoB = 0.5 + 0.5 * Math.cos(localTheta * 3.0 - sv * 18.0 * pSign + GOLDEN_ANGLE);
  const cellLo = Math.pow(Math.max(1e-5, lLoA * lLoB), 2.15);

  const lMidA = 0.5 + 0.5 * Math.cos(localTheta * 8.0 - sv * 22.0 * pSign + GOLDEN_ANGLE * 2.0);
  const lMidB = 0.5 + 0.5 * Math.cos(localTheta * 4.0 + sv * 28.0 * pSign);
  const cellMid = Math.pow(Math.max(1e-5, lMidA * lMidB), 2.35);

  const lHiA = 0.5 + 0.5 * Math.cos(localTheta * 11.0 + sv * 34.0 * pSign + GOLDEN_ANGLE * 3.0);
  const lHiB = 0.5 + 0.5 * Math.cos(localTheta * 5.0 - sv * 42.0 * pSign);
  const cellHi = Math.pow(Math.max(1e-5, lHiA * lHiB), 2.45);

  const wLo = 1.0 - smoothstepJS(0.10, 0.55, sv);
  const wHi = smoothstepJS(0.38, 0.92, sv);
  const wMid = Math.max(0.0, 1.0 - wLo * 0.72 - wHi * 0.72);
  const lattice = cellLo * wLo + cellMid * wMid * 0.92 + cellHi * wHi * 0.78;

  const footSmooth = 0.10 + 0.90 * smoothstepJS(0.0, 0.055, sv);
  const crownSmooth = 1.0 - 0.30 * smoothstepJS(0.94, 1.0, sv);
  const env = footSmooth * crownSmooth;

  // Strictly local stratum eruption driven by exact `strataBand` slice
  const thornEruption = env * (0.14 + 0.86 * lattice) * (
    bandVal * 0.56 + trVal * 1.12 + pg * 0.20 + ft * 0.14
  );

  const footFlare = 0.96 * Math.pow(Math.max(1e-5, 1.0 - sv), 5.4);
  const coreBody = 0.94 * Math.pow(Math.max(1e-5, 1.0 - sv * 0.86), 0.78);
  const coreProfile = (coreBody + footFlare) * (1.0 + pg * 0.12 * Math.sin(sv * Math.PI));

  const radius = Math.max(0.045, coreProfile + 0.22 * env * lattice + thornEruption * 0.64);
  const towerHeight = 4.65 + pg * 2.15 + ft * 0.28;
  const dipoleBow = -pSign * 0.18 * Math.sin(sv * Math.PI) * (0.35 + pg * 0.65);

  const x = Math.cos(theta) * radius + dipoleBow;
  const y = sv * towerHeight + 0.09 * thornEruption * sv;
  const z = Math.sin(theta) * radius;

  return { x, y, z, radius, thornEruption, strataBand };
}

// ============================================================================
// SCENE 3: SACHIKO KODAMA *PROTRUDE, FLOW* (`cin3d-protrude-flow-ferro`)
// Twin Counter-Rotating Ferrofluid Towers + 128x128 Meniscus Pool + Copper Coils
// ============================================================================
export function buildProtrudeFlowFerroScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  scene.background = new THREE.Color(0x020308);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createSoundArtDspPack());
  const RADIAL_SEGS = 128;
  const HEIGHT_SEGS = 160;
  const TOWER_COUNT = 2;
  const POLE_X = 2.95;

  // --- Shared Ferrofluid Shader Function (smooth C1 GPU twin of evaluateFerroPhyllotaxisSpire) ---
  const GLSL3_FERRO_SPIRE = `
    vec4 evalFerroPoint(float u, float v, float pSign, out float outThorn, out float outTr, out float outLattice) {
      float su = clamp(safeFloat(u, 0.0), 0.0, 1.0);
      float sv = clamp(safeFloat(v, 0.0), 0.0, 1.0);
      float pg = clamp(safeFloat(uPunchGroove, 0.0), 0.0, 1.0);
      float ft = clamp(safeFloat(uFastTransient, 0.0), 0.0, 1.0);

      // Linear filtered bin sample removes discrete vertical stair-step normal speckles
      vec3 sp = texture(uAudioSpectrumTex, vec2((sv * 63.0 + 0.5) / 64.0, 0.5)).rgb;
      float bandVal = sp.r;
      float trVal = sp.b;

      float theta = su * 6.28318530718;
      float twist = pSign * (sv * 6.2 + uTime * (0.44 + pg * 0.26));
      float localTheta = theta - twist;

      float lLoA = 0.5 + 0.5 * cos(localTheta * 5.0 + sv * 14.0 * pSign);
      float lLoB = 0.5 + 0.5 * cos(localTheta * 3.0 - sv * 18.0 * pSign + 2.3999632297);
      float cellLo = safePow(lLoA * lLoB, 2.15);

      float lMidA = 0.5 + 0.5 * cos(localTheta * 8.0 - sv * 22.0 * pSign + 4.7999264595);
      float lMidB = 0.5 + 0.5 * cos(localTheta * 4.0 + sv * 28.0 * pSign);
      float cellMid = safePow(lMidA * lMidB, 2.35);

      float lHiA = 0.5 + 0.5 * cos(localTheta * 11.0 + sv * 34.0 * pSign + 7.1998896892);
      float lHiB = 0.5 + 0.5 * cos(localTheta * 5.0 - sv * 42.0 * pSign);
      float cellHi = safePow(lHiA * lHiB, 2.45);

      float wLo = 1.0 - smoothstep(0.10, 0.55, sv);
      float wHi = smoothstep(0.38, 0.92, sv);
      float wMid = max(0.0, 1.0 - wLo * 0.72 - wHi * 0.72);
      float lattice = cellLo * wLo + cellMid * wMid * 0.92 + cellHi * wHi * 0.78;

      float footSmooth = 0.10 + 0.90 * smoothstep(0.0, 0.055, sv);
      float crownSmooth = 1.0 - 0.30 * smoothstep(0.94, 1.0, sv);
      float env = footSmooth * crownSmooth;

      float thornEruption = env * (0.14 + 0.86 * lattice) * (
        bandVal * 0.56 + trVal * 1.12 + pg * 0.20 + ft * 0.14
      );

      float footFlare = 0.96 * safePow(max(0.0, 1.0 - sv), 5.4);
      float coreBody = 0.94 * safePow(max(0.0, 1.0 - sv * 0.86), 0.78);
      float coreProfile = (coreBody + footFlare) * (1.0 + pg * 0.12 * sin(sv * 3.14159265));

      float radius = max(0.045, coreProfile + 0.22 * env * lattice + thornEruption * 0.64);
      float towerHeight = 4.65 + pg * 2.15 + ft * 0.28;
      float dipoleBow = -pSign * 0.18 * sin(sv * 3.14159265) * (0.35 + pg * 0.65);

      outThorn = thornEruption;
      outTr = trVal;
      outLattice = lattice;
      return vec4(cos(theta) * radius + dipoleBow, sv * towerHeight + 0.09 * thornEruption * sv, sin(theta) * radius, radius);
    }
  `;

  // --- Draw Call 1: Twin Counter-Rotating Obsidian-Chrome Ferrofluid Towers (InstancedMesh x2) ---
  const tVerts = (RADIAL_SEGS + 1) * (HEIGHT_SEGS + 1);
  const tPos = new Float32Array(tVerts * 3);
  const tUv = new Float32Array(tVerts * 2);
  const tIdx = new Uint32Array(RADIAL_SEGS * HEIGHT_SEGS * 6);

  let vi = 0;
  for (let iy = 0; iy <= HEIGHT_SEGS; iy++) {
    const v = iy / HEIGHT_SEGS;
    for (let ix = 0; ix <= RADIAL_SEGS; ix++) {
      const u = ix / RADIAL_SEGS;
      const th = u * TAU;
      tPos[vi * 3] = Math.cos(th);
      tPos[vi * 3 + 1] = v * 5.0;
      tPos[vi * 3 + 2] = Math.sin(th);
      tUv[vi * 2] = u;
      tUv[vi * 2 + 1] = v;
      vi++;
    }
  }
  let ti = 0;
  const rowStride = RADIAL_SEGS + 1;
  for (let iy = 0; iy < HEIGHT_SEGS; iy++) {
    for (let ix = 0; ix < RADIAL_SEGS; ix++) {
      const a = iy * rowStride + ix;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      // Verified outward CCW winding: (c - a) x (b - a) = (+Y) x (-sin,0,cos) = (+cos,0,+sin)
      tIdx[ti++] = a;
      tIdx[ti++] = c;
      tIdx[ti++] = b;
      tIdx[ti++] = c;
      tIdx[ti++] = d;
      tIdx[ti++] = b;
    }
  }

  const towerGeo = track(new THREE.BufferGeometry());
  towerGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
  towerGeo.setAttribute('uv', new THREE.BufferAttribute(tUv, 2));
  towerGeo.setIndex(new THREE.BufferAttribute(tIdx, 1));
  towerGeo.setAttribute('aPoleSign', new THREE.InstancedBufferAttribute(new Float32Array([-1.0, 1.0]), 1));

  const towerUniforms = {
    uAudioSpectrumTex: { value: dsp.texture },
    uTime: { value: 0 },
    uPunchGroove: { value: 0 },
    uFastTransient: { value: 0 },
    uStageRig: { value: 0 },
    uColorTint: { value: new THREE.Color(0xffffff) },
    uColorTintStrength: { value: 0 },
  };

  const towerMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: towerUniforms,
    side: THREE.FrontSide,
    vertexShader: `
      in float aPoleSign;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uFastTransient;

      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out float vThorn;
      out float vTr;
      out float vHeightNorm;
      out float vLattice;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_FERRO_SPIRE}

      void main() {
        float du = 1.0 / 128.0;
        float dv = 1.0 / 160.0;
        float thorn = 0.0, trVal = 0.0, lat = 0.0;
        float dummyA = 0.0, dummyB = 0.0, dummyC = 0.0;

        vec4 p0 = evalFerroPoint(uv.x, uv.y, aPoleSign, thorn, trVal, lat);
        float uNext = fract(uv.x + du);
        float uPrev = fract(uv.x - du + 1.0);
        float vNext = min(1.0, uv.y + dv);
        float vPrev = max(0.0, uv.y - dv);

        vec4 pU1 = evalFerroPoint(uNext, uv.y, aPoleSign, dummyA, dummyB, dummyC);
        vec4 pU0 = evalFerroPoint(uPrev, uv.y, aPoleSign, dummyA, dummyB, dummyC);
        vec4 pV1 = evalFerroPoint(uv.x, vNext, aPoleSign, dummyA, dummyB, dummyC);
        vec4 pV0 = evalFerroPoint(uv.x, vPrev, aPoleSign, dummyA, dummyB, dummyC);

        vec3 dPdu = pU1.xyz - pU0.xyz;
        vec3 dPdv = pV1.xyz - pV0.xyz;
        vec3 radialFallback = safeNormalize(vec3(p0.x, 0.25, p0.z), vec3(0.0, 1.0, 0.0));
        vec3 localN = safeNormalize(cross(dPdv, dPdu), radialFallback);
        // Guarantee crown apex blends gracefully upward
        localN = safeNormalize(mix(localN, vec3(0.0, 1.0, 0.0), smoothstep(0.95, 1.0, uv.y) * 0.65), vec3(0.0, 1.0, 0.0));

        vec4 worldPos = modelMatrix * instanceMatrix * vec4(p0.xyz, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = safeNormalize(mat3(modelMatrix) * (mat3(instanceMatrix) * localN), radialFallback);
        vThorn = thorn;
        vTr = trVal;
        vHeightNorm = uv.y;
        vLattice = lat;

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in float vThorn;
      in float vTr;
      in float vHeightNorm;
      in float vLattice;
      out vec4 fragColor;

      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_STUDIO_SOFTBOX_ENV}

      void main() {
        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        if (!gl_FrontFacing) N = -N;
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float NdotV = clamp(dot(N, V), 0.0, 1.0);
        vec3 R = reflect(-V, N);

        float thornMask = clamp(vThorn, 0.0, 1.6);
        float rough = mix(0.055, 0.024, clamp(vLattice, 0.0, 1.0));
        float copperGlow = clamp(0.28 + uPunchGroove * 0.95 + uFastTransient * 0.45 + (1.0 - vHeightNorm) * 0.28, 0.0, 1.8);
        float burst = clamp(uFastTransient * 0.95 + vTr * 1.15 + uPunchGroove * 0.45, 0.0, 2.0);

        // Sculpted liquid-chrome ferrofluid: dark obsidian oil body with crisp luminous stripbox highlights
        float F0 = 0.28;
        float fresnel = F0 + (1.0 - F0) * safePow(1.0 - NdotV, 4.2);
        float troughOcc = 0.20 + 0.80 * smoothstep(0.14, 0.72, vLattice * 0.78 + (1.0 - NdotV) * 0.50 + vHeightNorm * 0.14);

        vec3 envCol = sampleStudioSoftboxEnv(R, rough, copperGlow, uStageRig, burst);

        // Crisp gallery key & rim specular filaments for wet metallic spike crests
        vec3 Lkey = safeNormalize(vec3(-0.56, 0.78, 0.58), vec3(0.0, 1.0, 0.0));
        vec3 Hkey = safeNormalize(Lkey + V, N);
        float specKey = safePow(max(0.0, dot(N, Hkey)), 180.0) * (1.25 + burst * 0.65);

        vec3 Lrim = safeNormalize(vec3(0.86, 0.34, 0.38), vec3(1.0, 0.0, 0.0));
        vec3 Hrim = safeNormalize(Lrim + V, N);
        float specRim = safePow(max(0.0, dot(N, Hrim)), 140.0) * (0.95 + burst * 0.55);

        // Warm antique-copper grazing rim bounce on lower undersides
        float underMask = (1.0 - smoothstep(0.0, 0.46, vHeightNorm)) * (1.0 - smoothstep(-0.52, -0.02, N.y)) * safePow(1.0 - NdotV, 2.8) * 0.88
                        + (1.0 - smoothstep(0.0, 0.62, vHeightNorm)) * safePow(1.0 - NdotV, 4.6) * 0.40;
        vec3 copperCol = uStageRig > 1.5 && uStageRig < 2.5
          ? vec3(0.18, 0.50, 0.62)
          : (uStageRig > 2.5 ? vec3(0.56, 0.18, 0.38) : vec3(0.56, 0.21, 0.048));

        // Silver-white / ice edge glints pulsed by per-stratum transients64
        vec3 edgeAccent = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(0.98, 0.72, 0.36)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.36, 0.96, 0.92) : (uStageRig > 2.5 ? vec3(0.76, 0.62, 1.06) : vec3(0.82, 0.92, 1.04)));
        float spikeEdge = safePow(1.0 - NdotV, 4.4) * smoothstep(0.12, 0.68, thornMask);
        vec3 transientRim = edgeAccent * spikeEdge * (0.14 + vTr * 1.25 + uFastTransient * 0.72 + uPunchGroove * 0.32);

        // Deep liquid obsidian body with luminous chrome reflections & copper under-bounce
        vec3 oilBase = vec3(0.0028, 0.0042, 0.0080);
        vec3 col = oilBase
                 + envCol * fresnel * troughOcc * 1.15
                 + vec3(0.96, 0.98, 1.0) * specKey
                 + edgeAccent * specRim * (0.48 + vTr * 0.62)
                 + copperCol * underMask * (0.42 + uPunchGroove * 0.95 + uFastTransient * 0.45)
                 + transientRim;

        col = applyStageTint(col, uColorTint, uColorTintStrength);
        col = col / (vec3(1.0) + col * 0.42);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));

  const towerMesh = new THREE.InstancedMesh(towerGeo, towerMat, TOWER_COUNT);
  _vecA.set(-POLE_X, 0.0, 0.0);
  _scaleV.set(1, 1, 1);
  _mat4.compose(_vecA, _quatA, _scaleV);
  towerMesh.setMatrixAt(0, _mat4);
  _vecA.set(POLE_X, 0.0, 0.0);
  _mat4.compose(_vecA, _quatA, _scaleV);
  towerMesh.setMatrixAt(1, _mat4);
  towerMesh.instanceMatrix.needsUpdate = true;
  towerMesh.frustumCulled = false;
  scene.add(towerMesh);

  // --- Draw Call 2: 128x128 Dark-Mirror Ferrofluid Meniscus Pool ---
  const POOL_R = 128;
  const POOL_A = 128;
  const POOL_RADIUS = 6.56;
  const pVerts = (POOL_R + 1) * (POOL_A + 1);
  const pPos = new Float32Array(pVerts * 3);
  const pUv = new Float32Array(pVerts * 2);
  const pIdx = new Uint32Array(POOL_R * POOL_A * 6);
  let pi = 0;
  for (let ir = 0; ir <= POOL_R; ir++) {
    const rn = ir / POOL_R;
    const rad = rn * POOL_RADIUS;
    for (let ia = 0; ia <= POOL_A; ia++) {
      const an = ia / POOL_A;
      const th = an * TAU;
      pPos[pi * 3] = Math.cos(th) * rad;
      pPos[pi * 3 + 1] = 0.0;
      pPos[pi * 3 + 2] = Math.sin(th) * rad;
      pUv[pi * 2] = rn;
      pUv[pi * 2 + 1] = an;
      pi++;
    }
  }
  let pii = 0;
  const pStride = POOL_A + 1;
  for (let ir = 0; ir < POOL_R; ir++) {
    for (let ia = 0; ia < POOL_A; ia++) {
      const a = ir * pStride + ia;
      const b = a + 1;
      const c = a + pStride;
      const d = c + 1;
      // Upward +Y normal winding
      pIdx[pii++] = a;
      pIdx[pii++] = b;
      pIdx[pii++] = c;
      pIdx[pii++] = b;
      pIdx[pii++] = d;
      pIdx[pii++] = c;
    }
  }
  const poolGeo = track(new THREE.BufferGeometry());
  poolGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  poolGeo.setAttribute('uv', new THREE.BufferAttribute(pUv, 2));
  poolGeo.setIndex(new THREE.BufferAttribute(pIdx, 1));

  const poolUniforms = {
    uAudioSpectrumTex: { value: dsp.texture },
    uTime: { value: 0 },
    uPunchGroove: { value: 0 },
    uFastTransient: { value: 0 },
    uStageRig: { value: 0 },
    uColorTint: { value: new THREE.Color(0xffffff) },
    uColorTintStrength: { value: 0 },
  };
  const poolMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: poolUniforms,
    vertexShader: `
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uFastTransient;

      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out float vRippleTr;
      out float vEdgeFade;

      ${GLSL3_SAFETY_HELPERS}

      float evalPoolHeight(vec2 xz, out float outTr) {
        float dL = length(xz - vec2(-2.95, 0.0));
        float dR = length(xz - vec2(2.95, 0.0));
        float dMin = min(dL, dR);
        float dRad = length(xz) / 6.56;

        // Sample spectrum bin radially from poles outward
        float specU = clamp(dMin / 6.1, 0.01, 0.99);
        vec3 sp = texture(uAudioSpectrumTex, vec2(specU, 0.5)).rgb;
        float band = sp.r;
        float tr = sp.b;
        outTr = tr;

        // Sleek annular magnetic meniscus lift where twin towers emerge from the oil pool
        float menL = exp(-sqr(dL * 0.85)) * 0.34;
        float menR = exp(-sqr(dR * 0.85)) * 0.34;

        // Standing-wave concentric magnetic ripple interference between twin poles
        float wL = sin(dL * 7.2 - uTime * (4.0 + uPunchGroove * 2.0));
        float wR = sin(dR * 7.2 - uTime * (4.0 + uPunchGroove * 2.0));
        float interference = (wL + wR) * 0.5;
        float amp = (0.020 + band * 0.048 + tr * 0.085 + uPunchGroove * 0.032) * exp(-dMin * 0.30);

        // Soft containment fade at outer anodized dish wall
        float wallMask = 1.0 - smoothstep(0.84, 1.0, dRad);
        return (menL + menR + interference * amp) * wallMask;
      }

      void main() {
        vec2 xz = position.xz;
        float eps = 0.065;
        float trC = 0.0, trDummy = 0.0;
        float hC = evalPoolHeight(xz, trC);
        float hX = evalPoolHeight(xz + vec2(eps, 0.0), trDummy);
        float hZ = evalPoolHeight(xz + vec2(0.0, eps), trDummy);

        vec3 n = safeNormalize(vec3(-(hX - hC) / eps, 1.0, -(hZ - hC) / eps), vec3(0.0, 1.0, 0.0));
        vec4 wp = modelMatrix * vec4(xz.x, hC, xz.y, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = n;
        vRippleTr = trC;
        vEdgeFade = 1.0 - smoothstep(0.88, 1.0, length(xz) / 6.56);

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in float vRippleTr;
      in float vEdgeFade;
      out vec4 fragColor;

      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_STUDIO_SOFTBOX_ENV}

      void main() {
        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        float NdotV = clamp(dot(N, V), 0.0, 1.0);
        vec3 R = reflect(-V, N);

        // Glossy obsidian mirror oil Fresnel with luminous studio reflection
        float F0 = 0.22;
        float fresnel = F0 + (1.0 - F0) * safePow(1.0 - NdotV, 4.0);
        float copperGlow = clamp(0.24 + uPunchGroove * 0.92 + uFastTransient * 0.42, 0.0, 1.7);
        float burst = clamp(uFastTransient * 0.88 + vRippleTr * 1.08 + uPunchGroove * 0.42, 0.0, 1.9);

        vec3 env = sampleStudioSoftboxEnv(R, 0.025, copperGlow, uStageRig, burst);

        // Warm antique-copper reflection hugging inner machined dish bezel
        float rNorm = clamp(length(vWorldPos.xz) / 6.56, 0.0, 1.0);
        float rimCopper = smoothstep(0.68, 0.99, rNorm) * (0.28 + uPunchGroove * 0.56 + uFastTransient * 0.28);
        vec3 copperCol = uStageRig > 1.5 && uStageRig < 2.5
          ? vec3(0.18, 0.50, 0.62)
          : (uStageRig > 2.5 ? vec3(0.54, 0.18, 0.36) : vec3(0.56, 0.21, 0.048));

        // Crisp specular silver-cyan magnetic ripple crest glints
        vec3 waveTint = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(0.96, 0.70, 0.34)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.32, 0.94, 0.90) : vec3(0.72, 0.90, 1.04));
        vec3 Lcrest = safeNormalize(vec3(-0.35, 0.86, 0.38), vec3(0.0, 1.0, 0.0));
        float crestSpec = safePow(max(0.0, dot(R, Lcrest)), 36.0);
        float slope = clamp(1.0 - N.y, 0.0, 1.0);
        vec3 waveGlint = waveTint * smoothstep(0.032, 0.14, slope) * (0.10 + crestSpec * 0.95) * (0.38 + vRippleTr * 1.15 + uFastTransient * 0.68 + uPunchGroove * 0.35);

        // Obsidian mirror oil pool with high-contrast reflected studio strips
        vec3 col = vec3(0.0026, 0.0038, 0.0074)
                 + env * fresnel * (0.90 + 0.22 * vEdgeFade)
                 + copperCol * rimCopper * 0.42
                 + waveGlint * (0.48 + 0.52 * vEdgeFade);

        // Soft contact darkening directly under the separated twin spires
        float dL = length(vWorldPos.xz - vec2(-2.95, 0.0));
        float dR = length(vWorldPos.xz - vec2(2.95, 0.0));
        float ao = smoothstep(0.65, 2.05, min(dL, dR));
        col *= (0.32 + 0.68 * ao);

        col = applyStageTint(col, uColorTint, uColorTintStrength);
        col = col / (vec3(1.0) + col * 0.42);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const poolMesh = new THREE.Mesh(poolGeo, poolMat);
  scene.add(poolMesh);

  // --- Draw Call 3: Merged Brushed Antique-Bronze Helmholtz Coils & Machined Anodized Dish ---
  const dishProfile = [
    new THREE.Vector2(0.10, -0.58),
    new THREE.Vector2(6.92, -0.58),
    new THREE.Vector2(7.12, -0.44),
    new THREE.Vector2(7.08, 0.14),
    new THREE.Vector2(6.92, 0.28),
    new THREE.Vector2(6.64, 0.28),
    new THREE.Vector2(6.48, 0.14),
    new THREE.Vector2(6.46, -0.10),
    new THREE.Vector2(6.14, -0.16),
    new THREE.Vector2(0.10, -0.18),
  ];
  const dishGeo = new THREE.LatheGeometry(dishProfile, 96);

  const coilUpper = new THREE.TorusGeometry(7.20, 0.14, 24, 96);
  coilUpper.rotateX(Math.PI * 0.5);
  coilUpper.translate(0, 0.02, 0);

  const coilLower = new THREE.TorusGeometry(7.28, 0.16, 24, 96);
  coilLower.rotateX(Math.PI * 0.5);
  coilLower.translate(0, -0.26, 0);

  const bezelRing = new THREE.TorusGeometry(6.79, 0.045, 16, 96);
  bezelRing.rotateX(Math.PI * 0.5);
  bezelRing.translate(0, 0.285, 0);

  const parts = [
    { geometry: dishGeo, color: [0.052, 0.058, 0.074], metalness: 0.90, roughness: 0.34, emissive: [0, 0, 0] },
    { geometry: coilUpper, color: [0.54, 0.22, 0.078], metalness: 0.95, roughness: 0.24, emissive: [0.095, 0.036, 0.008] },
    { geometry: coilLower, color: [0.48, 0.195, 0.068], metalness: 0.95, roughness: 0.26, emissive: [0.072, 0.028, 0.006] },
    { geometry: bezelRing, color: [0.42, 0.45, 0.50], metalness: 0.96, roughness: 0.18, emissive: [0, 0, 0] },
  ];

  // 12 radial machined anodized cooling clamps around the Helmholtz coils
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * TAU;
    const clampGeo = new THREE.BoxGeometry(0.28, 0.58, 0.44);
    clampGeo.translate(0, -0.14, 7.20);
    clampGeo.rotateY(ang);
    parts.push({
      geometry: clampGeo,
      color: [0.065, 0.074, 0.092],
      metalness: 0.92,
      roughness: 0.30,
      emissive: [0, 0, 0],
    });
  }

  const hardwareGeo = track(mergeMultiFinishParts(parts));
  const hardwareUniforms = {
    uPunchGroove: { value: 0 },
    uFastTransient: { value: 0 },
    uStageRig: { value: 0 },
    uColorTint: { value: new THREE.Color(0xffffff) },
    uColorTintStrength: { value: 0 },
  };
  const hardwareMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: hardwareUniforms,
    vertexShader: `
      in vec3 aColor;
      in vec2 aMetalRough;
      in vec3 aEmissive;

      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out vec3 vAlbedo;
      out vec2 vMetalRough;
      out vec3 vEmissive;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vAlbedo = aColor;
        vMetalRough = aMetalRough;
        vEmissive = aEmissive;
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
      out vec4 fragColor;

      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_STUDIO_SOFTBOX_ENV}

      void main() {
        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float NdotV = clamp(dot(N, V), 0.0, 1.0);
        vec3 R = reflect(-V, N);

        float metal = clamp(vMetalRough.x, 0.0, 1.0);
        // Fine circumferential brushed metal micro-roughness texture
        float theta = atan(vWorldPos.z, vWorldPos.x);
        float brush = sin(theta * 96.0 + vWorldPos.y * 140.0) * 0.025 + sin(vWorldPos.y * 320.0) * 0.015;
        float rough = clamp(vMetalRough.y + brush, 0.08, 0.72);

        vec3 baseCol = vAlbedo;
        vec3 emCol = vEmissive;
        if (uStageRig > 1.5 && uStageRig < 2.5 && vEmissive.r > 0.01) {
          baseCol = vec3(0.20, 0.50, 0.60);
          emCol = vec3(0.018, 0.068, 0.086);
        } else if (uStageRig > 2.5 && vEmissive.r > 0.01) {
          baseCol = vec3(0.52, 0.20, 0.42);
          emCol = vec3(0.068, 0.020, 0.058);
        }

        vec3 F0 = mix(vec3(0.04), baseCol, metal);
        vec3 fresnel = F0 + (vec3(1.0) - F0) * safePow(1.0 - NdotV, 4.6);

        float copperPulse = 0.24 + uPunchGroove * 1.05 + uFastTransient * 0.72;
        vec3 env = sampleStudioSoftboxEnv(R, rough, copperPulse, uStageRig, uFastTransient * 0.85 + uPunchGroove * 0.35);

        vec3 Lkey = safeNormalize(vec3(-0.52, 0.82, 0.55), vec3(0.0, 1.0, 0.0));
        vec3 H = safeNormalize(Lkey + V, N);
        float NdotL = max(0.0, dot(N, Lkey));
        float spec = safePow(max(0.0, dot(N, H)), mix(96.0, 22.0, rough)) * 0.88;

        // Warm antique-copper grazing specular wrap from darkroom key
        vec3 col = baseCol * (0.24 + NdotL * 0.48) * (1.0 - metal * 0.52)
                 + env * fresnel * 0.92
                 + fresnel * spec * (0.62 + NdotL * 0.48)
                 + emCol * copperPulse * 0.72;

        col = applyStageTint(col, uColorTint, uColorTintStrength);
        col = col / (vec3(1.0) + col * 0.42);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const hardwareMesh = new THREE.Mesh(hardwareGeo, hardwareMat);
  scene.add(hardwareMesh);

  // --- Draw Call 4: Dark Studio Specular Bench Floor (`#070a12` satin slate) ---
  const benchGeo = track(new THREE.PlaneGeometry(68, 68));
  benchGeo.rotateX(-Math.PI * 0.5);
  const benchUniforms = {
    uPunchGroove: { value: 0 },
    uFastTransient: { value: 0 },
    uStageRig: { value: 0 },
    uColorTint: { value: new THREE.Color(0xffffff) },
    uColorTintStrength: { value: 0 },
  };
  const benchMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: benchUniforms,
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
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;

      ${GLSL3_SAFETY_HELPERS}

      void main() {
        float r = length(vWorldPos.xz);
        float nearDish = exp(-sqr(max(0.0, r - 7.09) * 0.28)) * smoothstep(6.2, 7.20, r);
        float poolFalloff = exp(-sqr(r * 0.072));
        float pulse = uPunchGroove * 0.85 + uFastTransient * 0.65;

        // Subtle satin slate studio floor catching warm copper coil bounce on bursts
        vec3 spillCol = uStageRig > 1.5 && uStageRig < 2.5
          ? vec3(0.022, 0.088, 0.110)
          : (uStageRig > 2.5 ? vec3(0.076, 0.028, 0.080) : vec3(0.110, 0.042, 0.012));

        vec3 base = vec3(0.0032, 0.0046, 0.0086) + vec3(0.0056, 0.0074, 0.0128) * poolFalloff * (0.65 + pulse * 0.85);
        vec3 col = base + spillCol * nearDish * (0.28 + pulse * 1.15);

        col = applyStageTint(col, uColorTint, uColorTintStrength);
        col = col / (vec3(1.0) + col * 0.42);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const benchMesh = new THREE.Mesh(benchGeo, benchMat);
  benchMesh.position.y = -0.582;
  scene.add(benchMesh);

  // --- Draw Call 5: Magnetic Dipole Field-Line Specular Micro-Motes (~900 Points) ---
  const MOTE_COUNT = 900;
  const rng = mulberry32(0x46e9a1c3);
  const moteParams = new Float32Array(MOTE_COUNT * 4); // [phase, arcHeight, azimuth, bandBinNorm]
  const motePos = new Float32Array(MOTE_COUNT * 3);
  for (let i = 0; i < MOTE_COUNT; i++) {
    moteParams[i * 4] = rng();
    moteParams[i * 4 + 1] = 2.6 + rng() * 3.8;
    moteParams[i * 4 + 2] = (rng() - 0.5) * 1.9;
    moteParams[i * 4 + 3] = rng();
  }
  const moteGeo = track(new THREE.BufferGeometry());
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('aMote', new THREE.BufferAttribute(moteParams, 4));
  moteGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3.0, 0), 12.0);

  const moteUniforms = {
    uAudioSpectrumTex: { value: dsp.texture },
    uTime: { value: 0 },
    uPunchGroove: { value: 0 },
    uFastTransient: { value: 0 },
    uPixelRatio: { value: 1 },
    uStageRig: { value: 0 },
    uColorTint: { value: new THREE.Color(0xffffff) },
    uColorTintStrength: { value: 0 },
  };
  const moteMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: moteUniforms,
    vertexShader: `
      in vec4 aMote;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uPixelRatio;

      out float vGlow;
      out float vKind;

      ${GLSL3_SAFETY_HELPERS}

      void main() {
        float speed = 0.08 + aMote.y * 0.015 + uPunchGroove * 0.09;
        float t = fract(aMote.x + uTime * speed);
        // Arch smoothly from pole (-2.95) to pole (+2.95) along a dipole field loop
        float phi = mix(0.18, 2.96, t);
        float sPhi = sin(phi);
        float arcR = aMote.y * sPhi * sPhi;
        vec3 sp = texture(uAudioSpectrumTex, vec2(clamp(aMote.w, 0.01, 0.99), 0.5)).rgb;
        float tr = sp.b;

        float x = -cos(phi) * (2.95 + arcR * 0.44);
        float y = 0.85 + arcR * (0.98 + uPunchGroove * 0.24 + tr * 0.30);
        float z = sin(aMote.z + uTime * 0.14 * (aMote.w > 0.5 ? 1.0 : -1.0)) * (0.85 + arcR * 0.42);

        vec4 mvPos = modelViewMatrix * vec4(x, y, z, 1.0);
        float dist = max(1.0, -mvPos.z);
        float pr = clamp(uPixelRatio, 1.0, 3.0);
        gl_PointSize = clamp((13.0 + tr * 20.0 + uFastTransient * 11.0) * pr / dist, 1.2, 9.0);
        vGlow = (0.14 + sp.r * 0.48 + tr * 1.15 + uFastTransient * 0.58) * smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.86, 1.0, t));
        vKind = aMote.w;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      precision highp float;
      in float vGlow;
      in float vKind;
      out vec4 fragColor;

      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;

      ${GLSL3_SAFETY_HELPERS}

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d2 = dot(c, c);
        if (d2 > 0.25) discard;
        float core = exp(-d2 * 22.0);
        vec3 colA = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(0.96, 0.62, 0.24)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.28, 0.94, 0.88) : vec3(0.68, 0.86, 1.02));
        vec3 colB = vec3(0.82, 0.40, 0.16);
        vec3 col = mix(colB, colA, smoothstep(0.25, 0.78, vKind)) * core * vGlow * 0.68;
        col = applyStageTint(col, uColorTint, uColorTintStrength);
        col = col / (vec3(1.0) + col * 0.44);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const motePoints = new THREE.Points(moteGeo, moteMat);
  scene.add(motePoints);

  return {
    id: 'protrude-flow-ferro',
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 42,
    vFovDeg: 42,
    exposure: 1.08,
    chromatic: 0.0006,
    vignette: 0.18,
    grain: 0.009,
    anamorphic: 0.09,
    anamorphicTint: 0xa65a28,
    bloom: { strength: 0.28, radius: 0.26, threshold: 1.38 },
    initialTime: 1.4,
    cameraConfig: { baseDist: 15.6, heroHalfWidth: 8.2, margin: 1.12, minFactor: 0.88, maxFactor: 1.52 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'protrude-flow-ferro',
      drawCalls: 5,
      towerCount: TOWER_COUNT,
      radialSegs: RADIAL_SEGS,
      heightSegs: HEIGHT_SEGS,
      usesRaymarching: false,
      cornerCrtProp: false,
    }),
    warmup() {},
    preRender() {},
    update({
      ballistics: b,
      camera,
      yaw = 0,
      pitch = 0,
      aspect = 16 / 9,
      pixelRatio = 1,
      dt = 1 / 60,
      audioData,
      stageRig = 0,
      colorTintHex = null,
      colorTintStrength = 0,
    } = {}) {
      const s = dsp.update(b, audioData, dt);
      const tintStr = clamp01(Number(colorTintStrength) || 0);
      if (colorTintHex && tintStr > 0.004) {
        _tintColor.set(colorTintHex);
      } else {
        _tintColor.setHex(0xffffff);
      }

      towerUniforms.uTime.value = s.time;
      towerUniforms.uPunchGroove.value = s.punchGroove;
      towerUniforms.uFastTransient.value = s.fastTransient;
      towerUniforms.uStageRig.value = stageRig;
      towerUniforms.uColorTint.value.copy(_tintColor);
      towerUniforms.uColorTintStrength.value = tintStr;

      poolUniforms.uTime.value = s.time;
      poolUniforms.uPunchGroove.value = s.punchGroove;
      poolUniforms.uFastTransient.value = s.fastTransient;
      poolUniforms.uStageRig.value = stageRig;
      poolUniforms.uColorTint.value.copy(_tintColor);
      poolUniforms.uColorTintStrength.value = tintStr;

      hardwareUniforms.uPunchGroove.value = s.punchGroove;
      hardwareUniforms.uFastTransient.value = s.fastTransient;
      hardwareUniforms.uStageRig.value = stageRig;
      hardwareUniforms.uColorTint.value.copy(_tintColor);
      hardwareUniforms.uColorTintStrength.value = tintStr;

      benchUniforms.uPunchGroove.value = s.punchGroove;
      benchUniforms.uFastTransient.value = s.fastTransient;
      benchUniforms.uStageRig.value = stageRig;
      benchUniforms.uColorTint.value.copy(_tintColor);
      benchUniforms.uColorTintStrength.value = tintStr;

      moteUniforms.uTime.value = s.time;
      moteUniforms.uPunchGroove.value = s.punchGroove;
      moteUniforms.uFastTransient.value = s.fastTransient;
      moteUniforms.uPixelRatio.value = Math.max(1, pixelRatio || 1);
      moteUniforms.uStageRig.value = stageRig;
      moteUniforms.uColorTint.value.copy(_tintColor);
      moteUniforms.uColorTintStrength.value = tintStr;

      if (camera) {
        const framing = computeKineticCameraFraming(aspect, {
          heroHalfWidth: 8.2,
          heroHalfHeight: 4.35,
          vFovDeg: 42,
          margin: 1.16,
          minDist: 11.4,
          maxDist: 23.0,
        });
        const camYaw = Math.sin(s.time * 0.16) * 0.34 + yaw * 0.58;
        const camElev = 3.25 + Math.sin(s.time * 0.11) * 0.52 + pitch * 2.6;
        camera.position.set(
          Math.sin(camYaw) * framing.distance,
          Math.max(1.25, camElev),
          Math.cos(camYaw) * framing.distance
        );
        _lookTarget.set(0, 2.25 + s.punchGroove * 0.42, 0);
        camera.lookAt(_lookTarget);
      }

      return {
        anamorphic: 0.08 + s.fastTransient * 0.08,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}

// ============================================================================
// PURE-JS HELPER 4: NORMAN McLAREN *SYNCHROMY* OPTICAL SOUNDTRACK COLUMN
// ============================================================================
/**
 * Pure deterministic JS twin of the `cin3d-synchromy-light-organ` optical soundtrack shader.
 * Pitch frequency scales monotonically from sub-bass col 0 (3 cycles) to air col 63 (~110 cycles),
 * attenuated pre-fold by Nyquist anti-aliasing before `0.5` cycles/pixel causes 5K moiré shimmer.
 */
export function evaluateSynchromyOpticalColumn({
  colIndex = 0,
  vCoord = 0.5,
  pixelDerivV = 0.002,
  bandVal = 0.5,
  peakVal = 0.6,
  transientVal = 0.0,
  punchGroove = 0.0,
  simTime = 0,
} = {}) {
  const idx = clamp(Math.floor(Number.isFinite(colIndex) ? colIndex : 0), 0, 63);
  const v = clamp01(vCoord);
  const dv = Math.max(0.0, Number.isFinite(pixelDerivV) ? pixelDerivV : 0.002);
  const band = clamp01(bandVal);
  const peak = clamp01(peakVal);
  const tr = clamp01(transientVal);
  const pg = clamp01(punchGroove);
  const t = Number.isFinite(simTime) ? simTime : 0;

  const pitchFreq = 3.0 * Math.pow(2.0, (idx / 63.0) * 5.2);
  const cyclesPerPixel = pitchFreq * dv;
  const nyquistAtten = 1.0 - smoothstepJS(0.22, 0.48, cyclesPerPixel);

  const phase = v * pitchFreq + t * (1.1 + (idx / 63.0) * 3.6);
  const carrier = Math.sin(phase * TAU);
  const shaped = Math.tanh(carrier * (2.6 + tr * 1.4));
  // Attenuate AC oscillation cleanly toward film-density DC mean 0.5 before Nyquist fold
  const striationPattern = clamp01(0.5 + shaped * 0.5 * nyquistAtten);

  const shutterGate = clamp01(0.18 + band * 0.48 + tr * 0.92 + pg * 0.28 + Math.max(0.0, peak - band) * 0.16);
  const luminance = clamp(0.04 + band * 0.34 + striationPattern * shutterGate * 0.92 + tr * 0.68, 0.0, 4.5);

  return {
    pitchFreq,
    nyquistAtten,
    striationPattern,
    shutterGate,
    luminance,
  };
}

// ============================================================================
// SCENE 4: NORMAN McLAREN *SYNCHROMY* / RYOJI IKEDA LIGHT ORGAN
// (`cin3d-synchromy-light-organ`) — 64-Column Matrix + Planar Reflection
// ============================================================================
export function buildSynchromyLightOrganScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  scene.background = new THREE.Color(0x020308);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const dsp = track(createSoundArtDspPack());
  const COL_COUNT = 64;
  const COL_HEIGHT = 8.4;
  const COL_WIDTH = 0.32;
  const COL_DEPTH = 0.14;
  const ARC_RADIUS = 28.0;
  const ARC_HALF_SPAN_RAD = 0.455; // Spans x roughly [-12.3, +12.3] gently concave toward viewer

  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported: options.hdrFloatSupported !== false,
    clipBias: 0.008,
  }));

  // --- Draw Call 1 (Layer 0, reflected in floor!): 64-Column Optical Soundtrack Matrix ---
  const colGeo = track(new THREE.BoxGeometry(COL_WIDTH, COL_HEIGHT, COL_DEPTH));
  const organUniforms = {
    uAudioSpectrumTex: { value: dsp.texture },
    uTime: { value: 0 },
    uPunchGroove: { value: 0 },
    uFastTransient: { value: 0 },
    uStageRig: { value: 0 },
    uColorTint: { value: new THREE.Color(0xffffff) },
    uColorTintStrength: { value: 0 },
  };
  const organMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: organUniforms,
    vertexShader: `
      flat out int vColIndex;
      out vec2 vUv;
      out vec3 vLocalNormal;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;

      void main() {
        vColIndex = gl_InstanceID;
        vUv = uv;
        vLocalNormal = normal;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * normal));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      flat in int vColIndex;
      in vec2 vUv;
      in vec3 vLocalNormal;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      out vec4 fragColor;

      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;

      ${GLSL3_SAFETY_HELPERS}

      float aaBar(float coord, float halfW) {
        float fw = max(1e-4, length(vec2(dFdx(coord), dFdy(coord))));
        return 1.0 - smoothstep(halfW - fw * 0.85, halfW + fw * 0.85, abs(coord));
      }

      void main() {
        int colIdx = clamp(vColIndex, 0, 63);
        float colNorm = float(colIdx) / 63.0;
        vec3 sp = texelFetch(uAudioSpectrumTex, ivec2(colIdx, 0), 0).rgb;
        float bandVal = sp.r;
        float peakVal = sp.g;
        float trVal = sp.b;

        // Sleek obsidian-anodized side-bezel edge for oblique 3D architectural thickness
        float isFront = abs(vLocalNormal.z) > 0.5 ? 1.0 : 0.0;
        if (isFront < 0.5) {
          vec3 N = safeNormalize(vWorldNormal, vec3(1.0, 0.0, 0.0));
          vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
          float edgeRim = safePow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.8);
          vec3 sideCol = vec3(0.002, 0.003, 0.006) + vec3(0.08, 0.12, 0.18) * edgeRim * (0.18 + trVal * 0.45);
          sideCol = applyStageTint(sideCol, uColorTint, uColorTintStrength);
          fragColor = vec4(clampHdr(sideCol), 1.0);
          return;
        }

        // Strict pitch-black 35mm film-gate margins (0.14 dark gutter on each side of column!)
        float gateX = aaBar(vUv.x - 0.5, 0.36);
        float gateY = aaBar(vUv.y - 0.5, 0.475);
        float filmAperture = gateX * gateY;

        float sprocketY = fract(vUv.y * 28.0) - 0.5;
        float sprocket = (aaBar(vUv.x - 0.055, 0.022) + aaBar(vUv.x - 0.945, 0.022)) * aaBar(sprocketY, 0.22) * gateY;

        // Pre-fold Euclidean-derivative Nyquist anti-aliasing (ZERO 5K moire shimmer!)
        float pitchFreq = 3.0 * pow(2.0, colNorm * 5.2);
        float phase = vUv.y * pitchFreq + uTime * (1.1 + colNorm * 3.6);
        float fw = max(1e-5, length(vec2(dFdx(phase), dFdy(phase))));
        float nyquistAtten = 1.0 - smoothstep(0.22, 0.48, fw);

        // Strict 28-42% lit duty cycle optical barcode pulse (60%+ crisp pitch-black gaps!)
        float duty = clamp(0.28 + bandVal * 0.08 + trVal * 0.06, 0.28, 0.42);
        float halfPulse = duty * 0.5;
        float aa = min(halfPulse * 0.95, max(0.018, fw * 0.95));
        float dist = abs(fract(phase) - 0.5);
        float pulseRaw = 1.0 - smoothstep(halfPulse - aa, halfPulse + aa, dist);
        // Settle cleanly toward dark duty DC mean (not 0.5 bright wash) past Nyquist
        float striation = mix(duty * 0.65, pulseRaw, nyquistAtten);

        // Rhythmic Ryoji Ikeda barcode gap phrasing across each column
        float barGroup = sin((vUv.y * (2.2 + colNorm * 5.5) + uTime * (0.35 + colNorm * 1.1) + float(colIdx) * 1.37) * 6.28318530718);
        float barcodeMask = mix(0.18, 1.0, smoothstep(-0.32, 0.42, barGroup));

        // Crisp narrow symmetric variable-area center soundtrack waveform,
        // gated by striation pulse so it NEVER floods a solid white stripe!
        float waveEnv = 0.025 + bandVal * 0.16 + trVal * 0.10;
        float waveMod = 0.25 + 0.75 * abs(sin(vUv.y * (8.0 + colNorm * 24.0) - uTime * (2.8 + colNorm * 4.2)));
        float varAreaW = clamp(waveEnv * waveMod, 0.015, 0.21);
        float varAreaMask = aaBar(vUv.x - 0.5, varAreaW) * gateY;
        float varAreaStruck = varAreaMask * (0.08 + 0.92 * striation);

        // Instantaneous vertical amplitude envelope (pitch-black above active band!)
        float bandHeight = clamp(0.12 + bandVal * 0.78, 0.12, 0.92);
        float barFill = 1.0 - smoothstep(max(0.0, bandHeight - 0.025), max(0.04, bandHeight + 0.035), vUv.y);
        float regionGain = mix(0.04, 1.0, barFill);

        // Peak-hold hairline horizon tick
        float peakTick = aaBar(vUv.y - clamp(peakVal, 0.04, 0.95), 0.009) * gateX;

        // Localized travelling horizontal shutter bar (pre-fold AA, NOT a full-column flood!)
        float trCoord = vUv.y * 2.0 - uTime * 2.6 + float(colIdx) * 0.17;
        float trFw = max(1e-4, length(vec2(dFdx(trCoord), dFdy(trCoord))));
        float trHalf = 0.065 + trVal * 0.055;
        float trWindow = 1.0 - smoothstep(trHalf - trFw * 0.9, trHalf + trFw * 0.9, abs(fract(trCoord) - 0.5));
        float shutterBar = smoothstep(0.18, 0.90, trVal) * trWindow * (0.28 + 0.72 * striation);

        // Calibrated anti-whiteout palette (well inside [0.0, 2.2] HDR, ~0.45x avg gain)
        float subMask = 1.0 - smoothstep(0.0, 0.28, colNorm);
        vec3 ivory = vec3(0.92, 1.02, 1.14);      // crisp glacial ivory (#e8f4ff)
        vec3 primary = vec3(0.16, 0.78, 1.18);    // electric cyan (#38bdf8)
        vec3 subAmber = vec3(1.12, 0.48, 0.12);   // subtle amber for sub-bass transients
        vec3 accent = mix(primary, subAmber, subMask);
        if (uStageRig > 0.5 && uStageRig < 1.5) {
          ivory = vec3(1.06, 0.96, 0.80);
          primary = vec3(1.08, 0.58, 0.18);
          accent = mix(primary, vec3(0.96, 0.36, 0.12), subMask);
        } else if (uStageRig > 1.5 && uStageRig < 2.5) {
          ivory = vec3(0.88, 1.06, 1.04);
          primary = vec3(0.14, 0.92, 0.82);
          accent = mix(primary, vec3(0.24, 0.68, 1.12), subMask);
        } else if (uStageRig > 2.5) {
          ivory = vec3(0.96, 0.92, 1.12);
          primary = vec3(0.58, 0.38, 1.16);
          accent = mix(primary, vec3(0.24, 0.80, 1.12), subMask);
        }

        // Pitch-black #020308 film stock base
        vec3 cellBase = vec3(0.0014, 0.0020, 0.0040);
        vec3 striaCol = mix(ivory, primary, smoothstep(0.20, 0.88, colNorm) * 0.55);
        float striaLum = striation * barcodeMask * regionGain * (0.10 + bandVal * 0.48 + uPunchGroove * 0.10);

        vec3 col = cellBase
                 + striaCol * striaLum * filmAperture
                 + ivory * varAreaStruck * regionGain * (0.14 + bandVal * 0.34 + trVal * 0.24) * filmAperture
                 + mix(ivory, accent, 0.68) * shutterBar * filmAperture * (0.40 + uFastTransient * 0.22)
                 + accent * peakTick * (0.58 + trVal * 0.46)
                 + vec3(0.06, 0.075, 0.10) * sprocket * (0.14 + bandVal * 0.24 + trVal * 0.32);

        // Subtle vertical vignette at bottom plinth & top aperture
        col *= 0.84 + 0.16 * sin(vUv.y * 3.14159265);
        col = applyStageTint(col, uColorTint, uColorTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));

  const organMesh = new THREE.InstancedMesh(colGeo, organMat, COL_COUNT);
  for (let i = 0; i < COL_COUNT; i++) {
    const u = (i / (COL_COUNT - 1)) * 2.0 - 1.0;
    const ang = u * ARC_HALF_SPAN_RAD;
    const x = Math.sin(ang) * ARC_RADIUS;
    const z = ARC_RADIUS * (1.0 - Math.cos(ang)) - 2.4;
    _vecA.set(x, COL_HEIGHT * 0.5, z);
    _vecB.set(0, 1, 0);
    // Rotate gently inward so every column faces the amphitheater focal point
    _quatA.setFromAxisAngle(_vecB, -ang);
    _scaleV.set(1, 1, 1);
    _mat4.compose(_vecA, _quatA, _scaleV);
    organMesh.setMatrixAt(i, _mat4);
  }
  organMesh.instanceMatrix.needsUpdate = true;
  scene.add(organMesh);

  // --- Draw Call 2: Wet-Obsidian Planar Reflection Stage Floor ---
  const floorGeo = track(new THREE.PlaneGeometry(72, 46));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorUniforms = {
    uReflectTex: { value: planarRefl.texture },
    uTextureMatrix: { value: planarRefl.textureMatrix },
    uTime: { value: 0 },
    uPunchGroove: { value: 0 },
    uFastTransient: { value: 0 },
    uStageRig: { value: 0 },
    uColorTint: { value: new THREE.Color(0xffffff) },
    uColorTintStrength: { value: 0 },
  };
  const floorMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: floorUniforms,
    vertexShader: `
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
    fragmentShader: `
      precision highp float;
      in vec4 vReflectCoord;
      in vec3 vWorldPos;
      out vec4 fragColor;

      uniform sampler2D uReflectTex;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;

      ${GLSL3_SAFETY_HELPERS}

      void main() {
        vec2 p = vWorldPos.xz;
        // Crisp pre-fold AA architectural dark-obsidian slab seams
        vec2 tc = p * 0.38;
        vec2 tile = abs(fract(tc - 0.5) - 0.5);
        vec2 fw = max(vec2(0.004), vec2(length(vec2(dFdx(tc.x), dFdy(tc.x))), length(vec2(dFdx(tc.y), dFdy(tc.y)))));
        float joint = max(1.0 - smoothstep(0.0, fw.x * 1.4, tile.x), 1.0 - smoothstep(0.0, fw.y * 1.4, tile.y));

        // Very fine wet-obsidian sheen ripple so reflected soundtrack bars glide organically
        float sheen = 0.5 + 0.5 * sin(p.x * 0.45 + cos(p.y * 0.62) * 1.3);
        float ripple = sin(p.y * 5.2 - uTime * 2.8) * 0.0014 * (0.35 + uPunchGroove * 0.65);
        vec2 ruv = vReflectCoord.xy / max(0.05, vReflectCoord.w);
        ruv += vec2(ripple * 0.65, ripple);
        vec3 refl = safeVec3(texture(uReflectTex, clamp(ruv, vec2(0.002), vec2(0.998))).rgb);

        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        float fresnel = 0.22 + 0.68 * safePow(1.0 - max(0.0, V.y), 3.4);
        float distFade = exp(-dot(p, p) * 0.0014);

        vec3 base = vec3(0.0014, 0.0020, 0.0040) + vec3(0.007, 0.010, 0.016) * joint * distFade;
        vec3 col = base + refl * fresnel * (0.64 + 0.22 * sheen) * (1.0 - joint * 0.30) * distFade;
        col = applyStageTint(col, uColorTint, uColorTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  scene.add(floorMesh);

  // --- Draw Call 3: Merged Dark-Titanium Film-Gate Gantry & Aperture Rails (REFLECTION_EXCLUDE_LAYER) ---
  const gantryParts = [];
  const arcSegs = 32;
  for (let s = 0; s < arcSegs; s++) {
    const u0 = (s / arcSegs) * 2.0 - 1.0;
    const u1 = ((s + 1) / arcSegs) * 2.0 - 1.0;
    const um = (u0 + u1) * 0.5;
    const ang = um * ARC_HALF_SPAN_RAD * 1.045;
    const segLen = (ARC_RADIUS * (u1 - u0) * ARC_HALF_SPAN_RAD * 1.045) + 0.06;
    const cx = Math.sin(ang) * ARC_RADIUS;
    const cz = ARC_RADIUS * (1.0 - Math.cos(ang)) - 2.4;

    const topRail = new THREE.BoxGeometry(segLen, 0.36, 0.42);
    topRail.rotateY(-ang);
    topRail.translate(cx, COL_HEIGHT + 0.20, cz);
    gantryParts.push({ geometry: topRail, color: [0.055, 0.062, 0.078], metalness: 0.94, roughness: 0.28, emissive: [0, 0, 0] });

    const plinthRail = new THREE.BoxGeometry(segLen, 0.16, 0.52);
    plinthRail.rotateY(-ang);
    plinthRail.translate(cx, 0.06, cz);
    gantryParts.push({ geometry: plinthRail, color: [0.045, 0.052, 0.065], metalness: 0.90, roughness: 0.34, emissive: [0, 0, 0] });

    if (s % 4 === 0 || s === arcSegs - 1) {
      const indicator = new THREE.BoxGeometry(segLen * 0.65, 0.045, 0.08);
      indicator.rotateY(-ang);
      indicator.translate(cx, COL_HEIGHT + 0.08, cz + 0.22);
      gantryParts.push({ geometry: indicator, color: [0.58, 0.66, 0.74], metalness: 0.5, roughness: 0.2, emissive: [0.22, 0.32, 0.42] });
    }
  }

  // Octave divider aperture mullions every 8 columns (9 sleek titanium mullions)
  for (let m = 0; m <= 8; m++) {
    const idxF = m === 8 ? 63.5 : (m === 0 ? -0.5 : m * 8 - 0.5);
    const u = (idxF / (COL_COUNT - 1)) * 2.0 - 1.0;
    const ang = u * ARC_HALF_SPAN_RAD;
    const x = Math.sin(ang) * ARC_RADIUS;
    const z = ARC_RADIUS * (1.0 - Math.cos(ang)) - 2.4;
    const isOuter = (m === 0 || m === 8);
    const mullion = new THREE.BoxGeometry(isOuter ? 0.28 : 0.055, COL_HEIGHT + 0.52, isOuter ? 0.50 : 0.28);
    mullion.rotateY(-ang);
    mullion.translate(x, (COL_HEIGHT + 0.24) * 0.5, z);
    gantryParts.push({
      geometry: mullion,
      color: isOuter ? [0.085, 0.095, 0.118] : [0.11, 0.125, 0.155],
      metalness: 0.94,
      roughness: 0.26,
      emissive: [0, 0, 0],
    });
  }

  const gantryGeo = track(mergeMultiFinishParts(gantryParts));
  const gantryUniforms = {
    uPunchGroove: { value: 0 },
    uFastTransient: { value: 0 },
    uStageRig: { value: 0 },
    uColorTint: { value: new THREE.Color(0xffffff) },
    uColorTintStrength: { value: 0 },
  };
  const gantryMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: gantryUniforms,
    vertexShader: `
      in vec3 aColor;
      in vec2 aMetalRough;
      in vec3 aEmissive;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out vec3 vAlbedo;
      out vec2 vMetalRough;
      out vec3 vEmissive;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vAlbedo = aColor;
        vMetalRough = aMetalRough;
        vEmissive = aEmissive;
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
      out vec4 fragColor;
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;

      ${GLSL3_SAFETY_HELPERS}
      ${GLSL3_STUDIO_SOFTBOX_ENV}

      void main() {
        vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        float NdotV = clamp(dot(N, V), 0.0, 1.0);
        vec3 R = reflect(-V, N);
        float metal = clamp(vMetalRough.x, 0.0, 1.0);
        float rough = clamp(vMetalRough.y, 0.08, 0.72);
        vec3 F0 = mix(vec3(0.04), vAlbedo, metal);
        vec3 fresnel = F0 + (vec3(1.0) - F0) * safePow(1.0 - NdotV, 5.0);
        vec3 env = sampleStudioSoftboxEnv(R, rough, uPunchGroove * 0.45, uStageRig, uFastTransient * 0.35);
        vec3 em = vEmissive * (0.20 + uPunchGroove * 0.42 + uFastTransient * 0.56);
        vec3 col = vAlbedo * 0.12 + env * fresnel * 0.44 + em;
        col = applyStageTint(col, uColorTint, uColorTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const gantryMesh = new THREE.Mesh(gantryGeo, gantryMat);
  gantryMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(gantryMesh);

  // --- Draw Call 4: Obsidian Studio Void Cyclorama w/ Subtle Central Aperture Glow (REFLECTION_EXCLUDE_LAYER) ---
  const veilGeo = track(new THREE.PlaneGeometry(54, 18, 24, 1));
  const vAttr = veilGeo.attributes.position;
  for (let i = 0; i < vAttr.count; i++) {
    const px = vAttr.getX(i);
    const u = px / 27.0;
    vAttr.setZ(i, -5.2 + u * u * 3.8);
  }
  veilGeo.computeVertexNormals();

  const veilUniforms = {
    uAudioSpectrumTex: { value: dsp.texture },
    uTime: { value: 0 },
    uPunchGroove: { value: 0 },
    uFastTransient: { value: 0 },
    uStageRig: { value: 0 },
    uColorTint: { value: new THREE.Color(0xffffff) },
    uColorTintStrength: { value: 0 },
  };
  const veilMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: veilUniforms,
    vertexShader: `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec2 vUv;
      out vec4 fragColor;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uTime;
      uniform float uPunchGroove;
      uniform float uFastTransient;
      uniform float uStageRig;
      uniform vec3 uColorTint;
      uniform float uColorTintStrength;

      ${GLSL3_SAFETY_HELPERS}

      void main() {
        // Pure #020308 obsidian studio void with zero vertical streaks;
        // only a restrained smooth radial dark-slate aperture glow behind gantry center
        vec2 d = vec2((vUv.x - 0.5) * 1.48, (vUv.y - 0.27) * 2.15);
        float halo = exp(-dot(d, d) * 4.8);
        float upperKill = 1.0 - smoothstep(0.45, 0.80, vUv.y);

        vec3 slateTint = uStageRig > 0.5 && uStageRig < 1.5
          ? vec3(0.055, 0.042, 0.032)
          : (uStageRig > 1.5 && uStageRig < 2.5 ? vec3(0.024, 0.052, 0.054) : (uStageRig > 2.5 ? vec3(0.042, 0.034, 0.062) : vec3(0.028, 0.042, 0.058)));

        float breath = 0.72 + uPunchGroove * 0.36 + uFastTransient * 0.24;
        vec3 col = vec3(0.0012, 0.0018, 0.0038) + slateTint * halo * upperKill * breath * 0.42;
        col = applyStageTint(col, uColorTint, uColorTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const veilMesh = new THREE.Mesh(veilGeo, veilMat);
  veilMesh.position.y = 8.4;
  veilMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(veilMesh);

  return {
    id: 'synchromy-light-organ',
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    fov: 44,
    vFovDeg: 44,
    exposure: 0.78,
    chromatic: 0.0005,
    vignette: 0.28,
    grain: 0.008,
    anamorphic: 0.08,
    anamorphicTint: 0x38bdf8,
    bloom: { strength: 0.18, radius: 0.24, threshold: 1.55 },
    initialTime: 1.8,
    cameraConfig: { baseDist: 17.5, heroHalfWidth: 12.6, margin: 1.12, minFactor: 0.88, maxFactor: 1.52 },
    getFluidDebugTexture: () => null,
    getSceneMetrics: () => ({
      heroType: 'synchromy-light-organ',
      drawCalls: 4,
      columnCount: COL_COUNT,
      usesPlanarReflection: true,
      usesPreFoldAA: true,
      usesRaymarching: false,
      cornerCrtProp: false,
    }),
    warmup() {},
    preRender(ren, cam, ctx = {}) {
      planarRefl.render(ren, scene, cam, floorMesh, {
        qualityTier: ctx.qualityTier ?? 0,
        isSoftwareGl: Boolean(ctx.isSoftwareGl),
      });
    },
    update({
      ballistics: b,
      camera,
      yaw = 0,
      pitch = 0,
      aspect = 16 / 9,
      dt = 1 / 60,
      audioData,
      stageRig = 0,
      colorTintHex = null,
      colorTintStrength = 0,
    } = {}) {
      const s = dsp.update(b, audioData, dt);
      const tintStr = clamp01(Number(colorTintStrength) || 0);
      if (colorTintHex && tintStr > 0.004) {
        _tintColor.set(colorTintHex);
      } else {
        _tintColor.setHex(0xffffff);
      }

      organUniforms.uTime.value = s.time;
      organUniforms.uPunchGroove.value = s.punchGroove;
      organUniforms.uFastTransient.value = s.fastTransient;
      organUniforms.uStageRig.value = stageRig;
      organUniforms.uColorTint.value.copy(_tintColor);
      organUniforms.uColorTintStrength.value = tintStr;

      floorUniforms.uTime.value = s.time;
      floorUniforms.uPunchGroove.value = s.punchGroove;
      floorUniforms.uFastTransient.value = s.fastTransient;
      floorUniforms.uStageRig.value = stageRig;
      floorUniforms.uColorTint.value.copy(_tintColor);
      floorUniforms.uColorTintStrength.value = tintStr;

      gantryUniforms.uPunchGroove.value = s.punchGroove;
      gantryUniforms.uFastTransient.value = s.fastTransient;
      gantryUniforms.uStageRig.value = stageRig;
      gantryUniforms.uColorTint.value.copy(_tintColor);
      gantryUniforms.uColorTintStrength.value = tintStr;

      veilUniforms.uTime.value = s.time;
      veilUniforms.uPunchGroove.value = s.punchGroove;
      veilUniforms.uFastTransient.value = s.fastTransient;
      veilUniforms.uStageRig.value = stageRig;
      veilUniforms.uColorTint.value.copy(_tintColor);
      veilUniforms.uColorTintStrength.value = tintStr;

      if (camera) {
        camera.layers.enable(REFLECTION_EXCLUDE_LAYER);
        const framing = computeKineticCameraFraming(aspect, {
          heroHalfWidth: 12.6,
          heroHalfHeight: 5.0,
          vFovDeg: 44,
          margin: 1.12,
          minDist: 14.5,
          maxDist: 27.5,
        });
        const camYaw = Math.sin(s.time * 0.13) * 0.22 + yaw * 0.52;
        const camElev = 3.05 + Math.sin(s.time * 0.09) * 0.42 + pitch * 2.4;
        camera.position.set(
          Math.sin(camYaw) * framing.distance,
          Math.max(1.25, camElev),
          Math.cos(camYaw) * framing.distance
        );
        _lookTarget.set(0, 3.85, -0.4);
        camera.lookAt(_lookTarget);
      }

      return {
        anamorphic: 0.08 + s.fastTransient * 0.10,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}
