// Sonora Phase 11 — Hardware-Grade Procedural PBR Surface Kit (WeakMap-Cached DataTextures)
// Complements procedural-pbr.js with anodized brushed metals, mahogany/rosewood side cheeks,
// diamond-knurled rotary barrels, and concentric lathe/vinyl micro-groove normal + anisotropy maps.

import * as THREE from 'three';
import {
  tileableFbm2D,
  tileableRidged2D,
} from './cinema-math.js';

const DEFAULT_CACHE_KEY = Object.freeze({ __sonoraPbrDefaultKey: true });
const _rendererCache = new WeakMap();

export const PBR_METAL_FINISHES = Object.freeze({
  obsidian: Object.freeze({
    id: 'obsidian',
    label: 'Anodized Obsidian',
    hex: '#14161a',
    albedo: Object.freeze([0.075, 0.080, 0.092]),
    albedoDelta: 0.032,
    metalness: 0.92,
    roughnessBase: 0.28,
    roughnessRange: 0.14,
    anisotropyStrength: 0.78,
    normalStrength: 1.9,
  }),
  titanium: Object.freeze({
    id: 'titanium',
    label: 'Brushed Titanium',
    hex: '#8a9099',
    albedo: Object.freeze([0.54, 0.56, 0.60]),
    albedoDelta: 0.075,
    metalness: 0.96,
    roughnessBase: 0.26,
    roughnessRange: 0.16,
    anisotropyStrength: 0.85,
    normalStrength: 2.0,
  }),
  'brushed-silver': Object.freeze({
    id: 'brushed-silver',
    label: 'Brushed Silver',
    hex: '#c8cdd3',
    albedo: Object.freeze([0.78, 0.80, 0.83]),
    albedoDelta: 0.085,
    metalness: 0.98,
    roughnessBase: 0.22,
    roughnessRange: 0.14,
    anisotropyStrength: 0.88,
    normalStrength: 1.7,
  }),
  'champagne-gold': Object.freeze({
    id: 'champagne-gold',
    label: 'Champagne Gold',
    hex: '#ccab72',
    albedo: Object.freeze([0.80, 0.67, 0.45]),
    albedoDelta: 0.075,
    metalness: 0.96,
    roughnessBase: 0.24,
    roughnessRange: 0.14,
    anisotropyStrength: 0.84,
    normalStrength: 1.75,
  }),
  gunmetal: Object.freeze({
    id: 'gunmetal',
    label: 'Machined Gunmetal',
    hex: '#3f444c',
    albedo: Object.freeze([0.25, 0.27, 0.30]),
    albedoDelta: 0.055,
    metalness: 0.94,
    roughnessBase: 0.30,
    roughnessRange: 0.16,
    anisotropyStrength: 0.76,
    normalStrength: 2.1,
  }),
});

const SOFTWARE_RENDERER_RE = /SwiftShader|llvmpipe|Software|Microsoft Basic Render/i;

function resolveCacheKey(renderer) {
  if (renderer && (typeof renderer === 'object' || typeof renderer === 'function')) {
    return renderer;
  }
  return DEFAULT_CACHE_KEY;
}

function getOrCreateRendererMap(renderer) {
  const key = resolveCacheKey(renderer);
  let bucket = _rendererCache.get(key);
  if (!bucket) {
    bucket = new Map();
    _rendererCache.set(key, bucket);
  }
  return bucket;
}

function detectSoftwareGl(renderer, isSoftwareGl, profile) {
  if (isSoftwareGl === true || profile === 'ci-software') return true;
  if (isSoftwareGl === false) return false;
  if (!renderer) return false;
  if (renderer.__sonoraIsSoftwareGl === true || renderer.isSoftwareGl === true) return true;
  try {
    const gl = typeof renderer.getContext === 'function' ? renderer.getContext() : null;
    if (gl && typeof gl.getParameter === 'function') {
      const r = String(gl.getParameter(gl.RENDERER) || '');
      if (SOFTWARE_RENDERER_RE.test(r)) return true;
    }
  } catch {
    // Headless mock renderer without WebGL context
  }
  return false;
}

function resolveTextureSize(renderer, options = {}) {
  if (Number.isFinite(options.size) && options.size > 0) {
    return Math.max(64, Math.min(4096, Math.round(options.size)));
  }
  const software = detectSoftwareGl(renderer, options.isSoftwareGl, options.profile);
  let target = software ? 512 : 1024;
  const maxTex = renderer?.capabilities?.maxTextureSize;
  if (Number.isFinite(maxTex) && maxTex >= 64) {
    target = Math.min(target, maxTex);
  }
  return Math.max(64, Math.min(4096, target));
}

function resolveMaxAnisotropy(renderer) {
  try {
    const cap = renderer?.capabilities?.getMaxAnisotropy?.();
    if (Number.isFinite(cap) && cap > 0) return Math.min(8, cap);
  } catch {
    // Ignore mock renderer capabilities
  }
  return 4;
}

function clampByte(v) {
  if (!(v > 0)) return 0;
  if (v >= 1) return 255;
  return Math.round(v * 255);
}

function hash1Periodic(i, period, seed) {
  const x = ((i % period) + period) % period;
  let n = (Math.imul(x, 374761393) + Math.imul(seed | 0, 1442695041)) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177) | 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function hash2Periodic(ix, iy, px, py, seed) {
  const x = ((ix % px) + px) % px;
  const y = ((iy % py) + py) % py;
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177) | 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function sampleFieldBilinear(field, gridSize, u, v) {
  const fx = (((u % 1) + 1) % 1) * gridSize;
  const fy = (((v % 1) + 1) % 1) * gridSize;
  const x0 = Math.floor(fx) % gridSize;
  const y0 = Math.floor(fy) % gridSize;
  const x1 = (x0 + 1) % gridSize;
  const y1 = (y0 + 1) % gridSize;
  const tx = fx - Math.floor(fx);
  const ty = fy - Math.floor(fy);
  const row0 = y0 * gridSize;
  const row1 = y1 * gridSize;
  const a = field[row0 + x0];
  const b = field[row0 + x1];
  const c = field[row1 + x0];
  const d = field[row1 + x1];
  const top = a + (b - a) * tx;
  const bot = c + (d - c) * tx;
  return top + (bot - top) * ty;
}

function bakeTileableFbmField(gridSize, basePeriod, octaves, seed, useRidged = false) {
  const out = new Float32Array(gridSize * gridSize);
  const inv = 1 / gridSize;
  for (let y = 0; y < gridSize; y++) {
    const v = y * inv;
    const row = y * gridSize;
    for (let x = 0; x < gridSize; x++) {
      const u = x * inv;
      out[row + x] = useRidged
        ? tileableRidged2D(u, v, basePeriod, octaves, seed)
        : tileableFbm2D(u, v, basePeriod, octaves, seed);
    }
  }
  return out;
}

function writeSobelNormalMap(heights, normalData, size, strength) {
  for (let y = 0; y < size; y++) {
    const ym = y === 0 ? size - 1 : y - 1;
    const yp = y === size - 1 ? 0 : y + 1;
    const rowM = ym * size;
    const rowC = y * size;
    const rowP = yp * size;
    for (let x = 0; x < size; x++) {
      const xm = x === 0 ? size - 1 : x - 1;
      const xp = x === size - 1 ? 0 : x + 1;

      const tl = heights[rowM + xm];
      const tc = heights[rowM + x];
      const tr = heights[rowM + xp];
      const ml = heights[rowC + xm];
      const mr = heights[rowC + xp];
      const bl = heights[rowP + xm];
      const bc = heights[rowP + x];
      const br = heights[rowP + xp];

      const dx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const dy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
      let nx = -dx * strength;
      let ny = -dy * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const o = (rowC + x) * 4;
      normalData[o] = clampByte(nx * 0.5 + 0.5);
      normalData[o + 1] = clampByte(ny * 0.5 + 0.5);
      normalData[o + 2] = clampByte(nz * 0.5 + 0.5);
      normalData[o + 3] = 255;
    }
  }
}

function configureDataTexture(data, size, { isSRGB = false, anisotropy = 4 } = {}) {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function packageTextureSet(albedoData, normalData, roughData, anisoData, size, variant, key, renderer) {
  const maxAniso = resolveMaxAnisotropy(renderer);
  return Object.freeze({
    map: configureDataTexture(albedoData, size, { isSRGB: true, anisotropy: maxAniso }),
    normalMap: configureDataTexture(normalData, size, { isSRGB: false, anisotropy: maxAniso }),
    roughnessMap: configureDataTexture(roughData, size, { isSRGB: false, anisotropy: maxAniso }),
    anisotropyMap: configureDataTexture(anisoData, size, { isSRGB: false, anisotropy: maxAniso }),
    size,
    variant,
    key,
  });
}

function resolveMetalFinish(finish) {
  if (typeof finish === 'string' && Object.prototype.hasOwnProperty.call(PBR_METAL_FINISHES, finish)) {
    return PBR_METAL_FINISHES[finish];
  }
  return PBR_METAL_FINISHES.obsidian;
}

function disposeEntry(entry) {
  if (!entry) return;
  if (entry.renderTarget && typeof entry.renderTarget.dispose === 'function') {
    entry.renderTarget.dispose();
  }
  const slots = ['map', 'normalMap', 'roughnessMap', 'anisotropyMap'];
  for (let i = 0; i < slots.length; i++) {
    const tex = entry[slots[i]];
    if (tex && typeof tex.dispose === 'function') {
      tex.dispose();
    }
  }
}

export function getAnodizedBrushedMetal(renderer, options = {}) {
  const finishSpec = resolveMetalFinish(options.finish ?? 'obsidian');
  const size = resolveTextureSize(renderer, options);
  const key = `anodized-metal:${finishSpec.id}:${size}`;
  const cache = getOrCreateRendererMap(renderer);
  const hit = cache.get(key);
  if (hit) return hit;

  const n = size * size;
  const heights = new Float32Array(n);
  const albedoData = new Uint8Array(n * 4);
  const normalData = new Uint8Array(n * 4);
  const roughData = new Uint8Array(n * 4);
  const anisoData = new Uint8Array(n * 4);

  // Coarse tileable fBm field for subtle anodizing bath blotches + long-scale tonal drift
  const macroGrid = Math.min(128, size);
  const macroField = bakeTileableFbmField(macroGrid, 6, 4, 719, false);

  // Precompute periodic per-row brushed hairline profiles for razor-sharp fast synthesis
  const rowBase = new Float32Array(size);
  const rowPhase = new Float32Array(size);
  const rowRoughBias = new Float32Array(size);
  for (let y = 0; y < size; y++) {
    const fine = hash1Periodic(y, size, 101);
    const med = hash1Periodic(y >> 1, Math.max(1, size >> 1), 211);
    const coarse = hash1Periodic(y >> 2, Math.max(1, size >> 2), 307);
    rowBase[y] = fine * 0.56 + med * 0.28 + coarse * 0.16;
    rowPhase[y] = hash1Periodic(y, size, 409) * Math.PI * 2;
    rowRoughBias[y] = (hash1Periodic(y, size, 521) - 0.5) * 0.08;
  }

  const [ar, ag, ab] = finishSpec.albedo;
  const delta = finishSpec.albedoDelta;
  const rBase = finishSpec.roughnessBase;
  const rRange = finishSpec.roughnessRange;
  const anisoBase = finishSpec.anisotropyStrength;
  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const rb = rowBase[y];
    const rp = rowPhase[y];
    const rBias = rowRoughBias[y];
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const macro = sampleFieldBilinear(macroField, macroGrid, u, v);
      // Tileable horizontal streak modulation (zero discontinuity at u=0 / u=1)
      const streakMod = 0.5 + 0.5 * Math.sin(u * Math.PI * 4 + rp) * 0.55
        + 0.5 * Math.sin(u * Math.PI * 10 - rp * 1.7) * 0.45;
      const bead = (hash2Periodic(x, y, size, size, 613) - 0.5) * 0.10;
      const h = Math.max(0, Math.min(1, rb * 0.62 + streakMod * 0.20 + macro * 0.18 + bead));

      const idx = row + x;
      heights[idx] = h;
      const o = idx * 4;

      const tintShift = (h - 0.5) * delta + (macro - 0.5) * (delta * 0.55);
      albedoData[o] = clampByte(ar + tintShift * 0.96);
      albedoData[o + 1] = clampByte(ag + tintShift * 0.98);
      albedoData[o + 2] = clampByte(ab + tintShift * 1.04);
      albedoData[o + 3] = 255;

      const rough = Math.max(0.10, Math.min(0.85, rBase + (1 - h) * rRange + rBias));
      const rv = clampByte(rough);
      roughData[o] = rv;
      roughData[o + 1] = rv;
      roughData[o + 2] = rv;
      roughData[o + 3] = 255;

      // Tangent-space anisotropy along U axis (horizontal brush) with subtle micro-angle scatter
      const microAng = (rb - 0.5) * 0.06;
      anisoData[o] = clampByte(0.5 + 0.5 * Math.cos(microAng));
      anisoData[o + 1] = clampByte(0.5 + 0.5 * Math.sin(microAng));
      anisoData[o + 2] = clampByte(anisoBase * (0.86 + 0.14 * rb));
      anisoData[o + 3] = 255;
    }
  }

  writeSobelNormalMap(heights, normalData, size, finishSpec.normalStrength);
  const entry = packageTextureSet(
    albedoData,
    normalData,
    roughData,
    anisoData,
    size,
    `anodized-${finishSpec.id}`,
    key,
    renderer
  );
  cache.set(key, entry);
  return entry;
}

export function getMahoganyRosewoodSideCheek(renderer, options = {}) {
  const size = resolveTextureSize(renderer, options);
  const key = `mahogany-rosewood:${size}`;
  const cache = getOrCreateRendererMap(renderer);
  const hit = cache.get(key);
  if (hit) return hit;

  const n = size * size;
  const heights = new Float32Array(n);
  const albedoData = new Uint8Array(n * 4);
  const normalData = new Uint8Array(n * 4);
  const roughData = new Uint8Array(n * 4);
  const anisoData = new Uint8Array(n * 4);

  const warpGrid = Math.min(128, size);
  const warpField = bakeTileableFbmField(warpGrid, 4, 4, 829, false);
  const poreField = bakeTileableFbmField(warpGrid, 12, 3, 911, true);
  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const warp = sampleFieldBilinear(warpField, warpGrid, u, v);
      const ridge = sampleFieldBilinear(poreField, warpGrid, u * 0.5, v * 2.0);

      // Cathedral wood grain rings elongated horizontally along U (classic ES-series side cheek)
      const cathedral = Math.sin((v * 14.0 + warp * 3.1 + Math.sin(u * Math.PI * 2) * 0.85) * Math.PI * 2);
      const fineFiber = Math.sin((v * 68.0 + warp * 6.4) * Math.PI * 2) * 0.5 + 0.5;
      const ring = 0.5 + 0.5 * cathedral;
      const poreHash = hash2Periodic(x >> 1, y, Math.max(1, size >> 1), size, 997);
      const poreDip = poreHash > 0.91 && ring < 0.55 ? (poreHash - 0.91) * 7.2 : 0.0;

      const h = Math.max(0, Math.min(1, 0.52 + ring * 0.24 + fineFiber * 0.14 + ridge * 0.10 - poreDip * 0.42));
      const idx = row + x;
      heights[idx] = h;
      const o = idx * 4;

      // Rich mahogany heartwood to deep rosewood espresso veins
      const heart = Math.pow(ring, 1.35);
      const darkVein = Math.max(0, 1 - heart) * 0.58 + poreDip * 0.35;
      const r = Math.max(0.05, Math.min(1, 0.34 * heart + 0.11 * (1 - heart) + ridge * 0.045 - darkVein * 0.09));
      const g = Math.max(0.02, Math.min(1, 0.13 * heart + 0.042 * (1 - heart) + ridge * 0.018 - darkVein * 0.045));
      const b = Math.max(0.015, Math.min(1, 0.068 * heart + 0.028 * (1 - heart) - darkVein * 0.025));

      albedoData[o] = clampByte(r);
      albedoData[o + 1] = clampByte(g);
      albedoData[o + 2] = clampByte(b);
      albedoData[o + 3] = 255;

      // Hand-rubbed satin-gloss lacquer with slightly matte open wood pores
      const rough = Math.max(0.20, Math.min(0.76, 0.28 + (1 - ring) * 0.12 + poreDip * 0.34));
      const rv = clampByte(rough);
      roughData[o] = rv;
      roughData[o + 1] = rv;
      roughData[o + 2] = rv;
      roughData[o + 3] = 255;

      // Gentle wood-grain anisotropy along fiber tangent
      const flowAng = (warp - 0.5) * 0.22;
      anisoData[o] = clampByte(0.5 + 0.5 * Math.cos(flowAng));
      anisoData[o + 1] = clampByte(0.5 + 0.5 * Math.sin(flowAng));
      anisoData[o + 2] = clampByte(0.32 + 0.22 * fineFiber);
      anisoData[o + 3] = 255;
    }
  }

  writeSobelNormalMap(heights, normalData, size, 2.8);
  const entry = packageTextureSet(
    albedoData,
    normalData,
    roughData,
    anisoData,
    size,
    'mahogany-rosewood',
    key,
    renderer
  );
  cache.set(key, entry);
  return entry;
}

export function getKnurledRotaryMetal(renderer, options = {}) {
  const finishSpec = resolveMetalFinish(options.finish ?? 'obsidian');
  const size = resolveTextureSize(renderer, options);
  const key = `knurled-metal:${finishSpec.id}:${size}`;
  const cache = getOrCreateRendererMap(renderer);
  const hit = cache.get(key);
  if (hit) return hit;

  const n = size * size;
  const heights = new Float32Array(n);
  const albedoData = new Uint8Array(n * 4);
  const normalData = new Uint8Array(n * 4);
  const roughData = new Uint8Array(n * 4);
  const anisoData = new Uint8Array(n * 4);

  const cells = 24;
  const [ar, ag, ab] = finishSpec.albedo;
  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      // Seamless 45-degree intersecting diamond knurl pattern
      const dA = (u + v) * cells;
      const dB = (u - v + 4.0) * cells;
      const triA = 1.0 - Math.abs((dA - Math.floor(dA)) * 2.0 - 1.0);
      const triB = 1.0 - Math.abs((dB - Math.floor(dB)) * 2.0 - 1.0);
      const pyramid = Math.min(triA, triB);
      // Flat micro-chamfered diamond crest + crisp bottom V-valley
      const plateau = Math.min(1.0, pyramid / 0.86);
      const bevel = plateau * plateau * (3.0 - 2.0 * plateau);
      const microTool = (hash2Periodic(x, y, size, size, 1217) - 0.5) * 0.045;
      const h = Math.max(0, Math.min(1, bevel + microTool));

      const idx = row + x;
      heights[idx] = h;
      const o = idx * 4;

      // Burnished diamond crests slightly brighter, deep valleys shadowed by micro-cavity AO
      const cavityAo = 0.42 + 0.66 * bevel;
      const crestBoost = bevel > 0.92 ? 0.08 : 0.0;
      albedoData[o] = clampByte(ar * cavityAo + crestBoost);
      albedoData[o + 1] = clampByte(ag * cavityAo + crestBoost);
      albedoData[o + 2] = clampByte(ab * cavityAo + crestBoost);
      albedoData[o + 3] = 255;

      const rough = Math.max(0.14, Math.min(0.88, finishSpec.roughnessBase + (1 - bevel) * 0.36 - (bevel > 0.92 ? 0.06 : 0)));
      const rv = clampByte(rough);
      roughData[o] = rv;
      roughData[o + 1] = rv;
      roughData[o + 2] = rv;
      roughData[o + 3] = 255;

      // Dominant facet slope aligns anisotropy along ±45° diamond cutting tool tracks
      const dirAng = triA < triB ? Math.PI * 0.25 : -Math.PI * 0.25;
      anisoData[o] = clampByte(0.5 + 0.5 * Math.cos(dirAng));
      anisoData[o + 1] = clampByte(0.5 + 0.5 * Math.sin(dirAng));
      anisoData[o + 2] = clampByte(0.42 + 0.34 * bevel);
      anisoData[o + 3] = 255;
    }
  }

  writeSobelNormalMap(heights, normalData, size, 5.2);
  const entry = packageTextureSet(
    albedoData,
    normalData,
    roughData,
    anisoData,
    size,
    `knurled-${finishSpec.id}`,
    key,
    renderer
  );
  cache.set(key, entry);
  return entry;
}

export function getMicroGrooveConcentricNormal(renderer, options = {}) {
  const rawDensity = Number(options.grooveDensity);
  const grooveDensity = Number.isFinite(rawDensity) && rawDensity > 0
    ? Math.max(16, Math.min(512, Math.round(rawDensity)))
    : 128;
  const size = resolveTextureSize(renderer, options);
  const key = `micro-groove:${grooveDensity}:${size}`;
  const cache = getOrCreateRendererMap(renderer);
  const hit = cache.get(key);
  if (hit) return hit;

  const n = size * size;
  const albedoData = new Uint8Array(n * 4);
  const normalData = new Uint8Array(n * 4);
  const roughData = new Uint8Array(n * 4);
  const anisoData = new Uint8Array(n * 4);

  const tau = Math.PI * 2;
  const freq = grooveDensity * tau;
  const invSize = 1 / size;

  for (let y = 0; y < size; y++) {
    const dy = (y + 0.5) * invSize - 0.5;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) * invSize - 0.5;
      const r = Math.hypot(dx, dy);
      const safeR = r > 1e-6 ? r : 1e-6;
      const rx = dx / safeR;
      const ry = dy / safeR;

      // Smooth annulus mask (deadwax center & outer lead-in chamfer)
      const innerT = Math.max(0, Math.min(1, (r - 0.12) / 0.045));
      const outerT = Math.max(0, Math.min(1, (0.495 - r) / 0.025));
      const mask = innerT * innerT * (3 - 2 * innerT) * outerT * outerT * (3 - 2 * outerT);

      // Asymmetric vinyl/lathe micro-groove modulation
      const phase = r * freq;
      const mod = 0.72 + 0.28 * Math.sin(r * 23.0 + Math.cos(r * 57.0) * 0.5);
      const groove = 0.5 + 0.5 * Math.sin(phase);
      const dGrooveDr = Math.cos(phase) * (0.42 * mod) * mask;

      // Exact analytic radial normal (eliminates aliasing Moire from finite differences)
      let nx = -rx * dGrooveDr;
      let ny = -ry * dGrooveDr;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const o = (row + x) * 4;
      const sheen = 0.045 + 0.048 * groove * mask;
      albedoData[o] = clampByte(sheen);
      albedoData[o + 1] = clampByte(sheen * 1.02);
      albedoData[o + 2] = clampByte(sheen * 1.08);
      albedoData[o + 3] = 255;

      normalData[o] = clampByte(nx * 0.5 + 0.5);
      normalData[o + 1] = clampByte(ny * 0.5 + 0.5);
      normalData[o + 2] = clampByte(nz * 0.5 + 0.5);
      normalData[o + 3] = 255;

      const rough = Math.max(0.12, Math.min(0.68, 0.19 + (1 - groove) * 0.18 * mask + (1 - mask) * 0.04));
      const rv = clampByte(rough);
      roughData[o] = rv;
      roughData[o + 1] = rv;
      roughData[o + 2] = rv;
      roughData[o + 3] = 255;

      // Tangential anisotropy vector (-ry, rx) produces classic opposing butterfly vinyl glare
      const tx = -ry;
      const ty = rx;
      anisoData[o] = clampByte(tx * 0.5 + 0.5);
      anisoData[o + 1] = clampByte(ty * 0.5 + 0.5);
      anisoData[o + 2] = clampByte(0.92 * mask + 0.10 * (1 - mask));
      anisoData[o + 3] = 255;
    }
  }

  const entry = packageTextureSet(
    albedoData,
    normalData,
    roughData,
    anisoData,
    size,
    `micro-groove-${grooveDensity}`,
    key,
    renderer
  );
  cache.set(key, entry);
  return entry;
}

export function getPbrSurfaceKit(renderer, options = {}) {
  const finish = resolveMetalFinish(options.finish ?? 'obsidian').id;
  const size = resolveTextureSize(renderer, options);
  const grooveDensity = options.grooveDensity ?? 128;
  const metal = getAnodizedBrushedMetal(renderer, { ...options, finish, size });
  const wood = getMahoganyRosewoodSideCheek(renderer, { ...options, size });
  const knurled = getKnurledRotaryMetal(renderer, { ...options, finish, size });
  const grooves = getMicroGrooveConcentricNormal(renderer, { ...options, grooveDensity, size });
  return {
    metal,
    wood,
    knurled,
    grooves,
    size,
    finish,
    dispose: () => disposePbrKitCache(renderer),
  };
}

/**
 * WeakMap-cached HDR 3-point architectural studio softbox + darkroom rim PMREMGenerator envMap.
 * Never throws in headless mock renderers lacking WebGL render targets (returns null gracefully).
 * Do NOT dispose the returned texture inside individual scene `.dispose()`; call `disposePbrKitCache(renderer)`.
 */
export function getStudioSoftboxEnvMap(renderer) {
  if (!renderer || typeof renderer !== 'object') return null;
  const cache = getOrCreateRendererMap(renderer);
  const key = 'studio-softbox-pmrem:v1';
  const hit = cache.get(key);
  if (hit) return hit.texture || null;

  let envScene = null;
  let pmrem = null;
  const tempGeos = [];
  const tempMats = [];
  try {
    if (typeof renderer.getContext !== 'function' || !renderer.getContext()) return null;
    if (typeof THREE.PMREMGenerator !== 'function') return null;
    pmrem = new THREE.PMREMGenerator(renderer);
    if (typeof pmrem.compileEquirectangularShader === 'function') {
      pmrem.compileEquirectangularShader();
    }

    envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x03050a);

    const addPanel = (geo, r, g, b, pos, rot = null) => {
      tempGeos.push(geo);
      const col = new THREE.Color();
      col.setRGB(r, g, b);
      const mat = new THREE.MeshBasicMaterial({
        color: col,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      tempMats.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
      envScene.add(mesh);
      return mesh;
    };

    // Darkroom shell dome (prevents pure-zero black dead spots on grazing reflections)
    const domeGeo = new THREE.SphereGeometry(24, 24, 16);
    tempGeos.push(domeGeo);
    const domeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(0.018, 0.024, 0.036),
      side: THREE.BackSide,
      toneMapped: false,
    });
    tempMats.push(domeMat);
    envScene.add(new THREE.Mesh(domeGeo, domeMat));

    // Overhead architectural softbox (neutral crisp white HDR ~6.5)
    addPanel(new THREE.PlaneGeometry(14, 5.2), 6.5, 6.55, 6.75, [0, 10.5, 1.0], [Math.PI * 0.5, 0, 0]);

    // Key lateral stripbox (left-front, neutral crisp white HDR ~4.8)
    addPanel(new THREE.PlaneGeometry(2.6, 10.0), 4.8, 4.85, 5.0, [-10.5, 3.6, 3.2], [0, Math.PI * 0.36, 0]);

    // Cool cyan/indigo fill/rim stripbox (right-rear, HDR ~3.6)
    addPanel(new THREE.PlaneGeometry(2.8, 9.6), 1.35, 2.65, 3.6, [10.2, 3.4, -4.4], [0, -Math.PI * 0.68, 0]);

    // Secondary opposing rear hair-rim strip (cool slate-indigo specular edge separation)
    addPanel(new THREE.PlaneGeometry(10.0, 1.35), 1.85, 2.25, 3.05, [-2.5, 4.8, -11.5], [0.22, 0.16, 0]);

    // Subtle low horizon bounce ring for lower chamfers and beveled undersides
    addPanel(new THREE.PlaneGeometry(24, 0.9), 0.22, 0.26, 0.34, [0, -1.8, 12.0], [0, Math.PI, 0]);
    addPanel(new THREE.PlaneGeometry(24, 0.9), 0.18, 0.22, 0.30, [0, -1.8, -12.0], [0, 0, 0]);

    const rt = pmrem.fromScene(envScene, 0.035);
    if (!rt || !rt.texture) return null;
    rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    const entry = Object.freeze({ renderTarget: rt, texture: rt.texture, key });
    cache.set(key, entry);
    return entry.texture;
  } catch {
    return null;
  } finally {
    for (let i = 0; i < tempGeos.length; i++) {
      tempGeos[i].dispose?.();
    }
    for (let i = 0; i < tempMats.length; i++) {
      tempMats[i].dispose?.();
    }
    if (pmrem && typeof pmrem.dispose === 'function') {
      try { pmrem.dispose(); } catch { /* ignore */ }
    }
  }
}

/**
 * CAD-grade chamfered/rounded box built via ExtrudeGeometry over a rounded THREE.Shape.
 * Centered at (0,0,0) with exact outer dimensions (width, height, depth), clean normals & box-scaled UVs.
 */
export function createChamferedBoxGeometry(width = 1, height = 1, depth = 1, bevel = 0.04, segments = 3) {
  const w = Math.max(0.004, Number.isFinite(width) ? width : 1);
  const h = Math.max(0.004, Number.isFinite(height) ? height : 1);
  const d = Math.max(0.004, Number.isFinite(depth) ? depth : 1);
  const maxB = Math.min(w, h, d) * 0.42;
  const b = Math.max(0.0005, Math.min(Number.isFinite(bevel) ? bevel : 0.04, maxB));
  const segs = Math.max(1, Math.min(12, Math.round(Number.isFinite(segments) ? segments : 3)));

  const iw = Math.max(0.001, w - b * 2);
  const ih = Math.max(0.001, h - b * 2);
  const id = Math.max(0.001, d - b * 2);
  const hw = iw * 0.5;
  const hh = ih * 0.5;
  const r = Math.max(0.0005, Math.min(b * 1.15, hw * 0.9, hh * 0.9));

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: id,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: segs,
    curveSegments: Math.max(4, segs * 2),
  });
  geo.center();
  geo.computeVertexNormals();

  // Normalize UVs cleanly into [0, 1] box-projected coordinates matching dominant face normal
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (pos && norm && uv) {
    const invW = 1 / w;
    const invH = 1 / h;
    const invD = 1 / d;
    for (let i = 0; i < pos.count; i++) {
      const ax = Math.abs(norm.getX(i));
      const ay = Math.abs(norm.getY(i));
      const az = Math.abs(norm.getZ(i));
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      if (ay >= ax && ay >= az) {
        uv.setXY(i, px * invW + 0.5, pz * invD + 0.5);
      } else if (ax >= az) {
        uv.setXY(i, pz * invD + 0.5, py * invH + 0.5);
      } else {
        uv.setXY(i, px * invW + 0.5, py * invH + 0.5);
      }
    }
    uv.needsUpdate = true;
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * CAD-grade machined metallic/obsidian ring built via LatheGeometry with 45° chamfered specular lips.
 * Enforces radialSegments >= 64 for razor-smooth silhouettes at 5K ultrawide.
 */
export function createMachinedRingGeometry(innerRadius = 0.6, outerRadius = 1.0, height = 0.2, bevel = 0.025, radialSegments = 96) {
  const rOut = Math.max(0.008, Number.isFinite(outerRadius) ? outerRadius : 1.0);
  const rIn = Math.max(0.002, Math.min(Number.isFinite(innerRadius) ? innerRadius : 0.6, rOut - 0.004));
  const h = Math.max(0.004, Number.isFinite(height) ? height : 0.2);
  const maxB = Math.min((rOut - rIn) * 0.42, h * 0.42);
  const b = Math.max(0.0005, Math.min(Number.isFinite(bevel) ? bevel : 0.025, maxB));
  const segs = Math.max(64, Math.min(256, Math.round(Number.isFinite(radialSegments) ? radialSegments : 96)));

  const hh = h * 0.5;
  const spanR = Math.max(0.001, (rOut - rIn) - b * 2);
  const spanH = Math.max(0.001, h - b * 2);
  const insetR = spanR * 0.08;
  const insetH = spanH * 0.08;

  // Closed CCW profile (in r,y) producing outward-facing normals around +Y in Three.js LatheGeometry
  const pts = [
    new THREE.Vector2(rIn + b, -hh),
    new THREE.Vector2(rIn + b + insetR, -hh),
    new THREE.Vector2(rOut - b - insetR, -hh),
    new THREE.Vector2(rOut - b, -hh),
    new THREE.Vector2(rOut, -hh + b),
    new THREE.Vector2(rOut, -hh + b + insetH),
    new THREE.Vector2(rOut, hh - b - insetH),
    new THREE.Vector2(rOut, hh - b),
    new THREE.Vector2(rOut - b, hh),
    new THREE.Vector2(rOut - b - insetR, hh),
    new THREE.Vector2(rIn + b + insetR, hh),
    new THREE.Vector2(rIn + b, hh),
    new THREE.Vector2(rIn, hh - b),
    new THREE.Vector2(rIn, hh - b - insetH),
    new THREE.Vector2(rIn, -hh + b + insetH),
    new THREE.Vector2(rIn, -hh + b),
    new THREE.Vector2(rIn + b, -hh),
  ];

  const geo = new THREE.LatheGeometry(pts, segs);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export function disposePbrKitCache(renderer) {
  const key = resolveCacheKey(renderer);
  const cache = _rendererCache.get(key);
  if (!cache) return 0;
  let disposed = 0;
  for (const entry of cache.values()) {
    disposeEntry(entry);
    disposed++;
  }
  cache.clear();
  _rendererCache.delete(key);
  return disposed;
}
