// Sonora Cinema 3D — Active Legacy Showcase Builder (Ferrofluid Crown Only)
// Zero-copper rebuild: matte-black anodized obsidian aluminum (0x0b0e13, r=0.44, m=0.86)
// and dark CNC brushed gunmetal titanium (0x222832, r=0.23, m=0.94), cool ice-platinum
// studio lighting & reflections, custom GLSL3 wet-obsidian planar mirror bench.
// Zero circular imports: depends ONLY on leaf renderer modules.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SCALE_TIERS } from './audio-ballistics.js';
import { createPlanarReflection, REFLECTION_EXCLUDE_LAYER } from './planar-reflection.js';
import { createVolumetricStrataLayer } from './volumetric-strata.js';
import { NavierStokesSolver } from './fluid-solver.js';
import {
  getStudioSoftboxEnvMap,
  createChamferedBoxGeometry,
  createMachinedRingGeometry,
} from './pbr-surface-kit.js';

const _tintColor = new THREE.Color(0xffffff);

const GLSL3_FERRO_SAFETY = `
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
float sqr(float x) {
  float s = safeFloat(x, 0.0);
  return s * s;
}
float safePow(float x, float y) {
  return pow(max(1e-5, safeFloat(x, 1e-5)), y);
}
vec3 clampHdr(vec3 c) {
  return clamp(safeVec3(c), vec3(0.0), vec3(22.0));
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

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : (v > 1 ? 1 : v);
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

function normalizeLegacyGeometry(src, matrix, { color = null, customFloatAttrs = null, preserveAttrs = null } = {}) {
  if (!src?.attributes?.position || src.attributes.position.count === 0) return null;
  const g = src.index ? src.toNonIndexed() : src.clone();
  const count = g.attributes.position.count;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(count * 2, 2));
  }
  const keep = new Set(['position', 'normal', 'uv']);
  if (preserveAttrs) {
    for (const attrName of preserveAttrs) {
      if (g.attributes[attrName]) keep.add(attrName);
    }
  }
  if (color) {
    const colArr = new Float32Array(count * 3);
    const existingCol = g.attributes.color;
    for (let i = 0; i < count; i++) {
      const er = existingCol ? existingCol.getX(i) : 1;
      const eg = existingCol ? existingCol.getY(i) : 1;
      const eb = existingCol ? existingCol.getZ(i) : 1;
      colArr[i * 3] = er * color.r;
      colArr[i * 3 + 1] = eg * color.g;
      colArr[i * 3 + 2] = eb * color.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    keep.add('color');
  }
  if (customFloatAttrs) {
    for (const [attrName, attrSpec] of Object.entries(customFloatAttrs)) {
      const itemSize = attrSpec.length;
      const arr = new Float32Array(count * itemSize);
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < itemSize; k++) arr[i * itemSize + k] = attrSpec[k];
      }
      g.setAttribute(attrName, new THREE.BufferAttribute(arr, itemSize));
      keep.add(attrName);
    }
  }
  for (const attrName of Object.keys(g.attributes)) {
    if (!keep.has(attrName)) g.deleteAttribute(attrName);
  }
  g.clearGroups();
  if (matrix) {
    g.applyMatrix4(matrix);
    if (matrix.determinant() < 0) {
      for (const attrName of keep) {
        const attr = g.attributes[attrName];
        const sz = attr.itemSize;
        for (let i = 0; i + 2 < count; i += 3) {
          for (let k = 0; k < sz; k++) {
            const tmp = attr.array[(i + 1) * sz + k];
            attr.array[(i + 1) * sz + k] = attr.array[(i + 2) * sz + k];
            attr.array[(i + 2) * sz + k] = tmp;
          }
        }
        attr.needsUpdate = true;
      }
    }
  }
  return g;
}

function mergeStaticLegacyObjects(parent, entries, material, track) {
  parent.updateWorldMatrix(true, true);
  const invParent = parent.matrixWorld.clone().invert();
  const relMat = new THREE.Matrix4();
  const instMat = new THREE.Matrix4();
  const baseCol = new THREE.Color();
  const tempGeos = [];
  const toRemove = new Set();

  for (const entry of entries) {
    const obj = entry.mesh || entry;
    if (!obj || !obj.geometry) continue;
    obj.updateWorldMatrix(true, false);
    const useColor = entry.color !== undefined && entry.color !== null;
    if (useColor) baseCol.set(entry.color);
    else if (entry.useMaterialColor && obj.material?.color) baseCol.copy(obj.material.color);
    const hasColor = useColor || Boolean(entry.useMaterialColor);
    const customFloatAttrs = entry.attrs || null;

    if (obj.isInstancedMesh) {
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, instMat);
        relMat.copy(invParent).multiply(obj.matrixWorld).multiply(instMat);
        const g = normalizeLegacyGeometry(obj.geometry, relMat, {
          color: hasColor ? baseCol : null,
          customFloatAttrs,
        });
        if (g) tempGeos.push(g);
      }
    } else {
      relMat.copy(invParent).multiply(obj.matrixWorld);
      const g = normalizeLegacyGeometry(obj.geometry, relMat, {
        color: hasColor ? baseCol : null,
        customFloatAttrs,
      });
      if (g) tempGeos.push(g);
    }
    toRemove.add(obj);
  }

  if (tempGeos.length === 0) return null;
  const merged = mergeGeometries(tempGeos, false);
  for (const g of tempGeos) g.dispose();
  if (!merged) {
    throw new Error('mergeStaticLegacyObjects: mergeGeometries returned null');
  }
  merged.computeBoundingSphere();
  track(merged);

  for (const obj of toRemove) {
    if (obj.parent) obj.parent.remove(obj);
    if (obj.isInstancedMesh) obj.dispose?.();
  }

  const mesh = new THREE.Mesh(merged, material);
  parent.add(mesh);
  return mesh;
}

function computeRosensweigHeight(x, z, time = 0, fieldStrength = 1.0, spikeRings = 7) {
  const r = Math.hypot(x, z);
  const env = Math.exp(-r * r * 0.24);
  const bExcess = Math.max(0, fieldStrength - 0.18);
  const theta = Math.atan2(z, x);

  const k = 3.25;
  const w1 = Math.cos(k * x + time * 0.65);
  const w2 = Math.cos(k * (-0.5 * x + 0.8660254 * z) - time * 0.52);
  const w3 = Math.cos(k * (-0.5 * x - 0.8660254 * z) + time * 0.44);
  const hexPeak = Math.pow(Math.max(0, (w1 + w2 + w3 + 1.5) / 4.5), 2.1);

  const ringWave = 0.5 + 0.5 * Math.cos(r * 4.4 - time * 1.45);
  const petalWave = 0.5 + 0.5 * Math.cos(theta * spikeRings + time * 0.42);
  const radialCrown = ringWave * (0.55 + 0.45 * petalWave);

  const baseDome = 0.38 * Math.exp(-r * r * 0.18);
  const spikes = env * bExcess * (0.95 * hexPeak + 0.62 * radialCrown);
  return (baseDome + spikes) || 0;
}

function computeBatch4CameraFraming(aspect = 16 / 9, {
  heroHalfWidth = 6.0,
  heroHalfHeight = 3.6,
  vFovDeg = 46,
  minDist = 8.0,
  maxDist = 28.0,
} = {}) {
  const safeAspect = Math.max(0.75, Math.min(4.2, Number(aspect) || 16 / 9));
  const halfVFov = (vFovDeg * 0.5 * Math.PI) / 180;
  const tanV = Math.tan(halfVFov);
  const tanH = tanV * safeAspect;

  const distForHeight = heroHalfHeight / Math.max(0.15, tanV);
  const distForWidth = heroHalfWidth / Math.max(0.15, tanH);
  const distance = Math.max(minDist, Math.min(maxDist, Math.max(distForHeight, distForWidth)));

  return {
    aspect: safeAspect,
    distance,
    tanV,
    tanH,
    isUltrawide: safeAspect >= 2.35,
    isCompact43: safeAspect <= 1.42,
  };
}

function createRadialDiskObstacleTexture(innerRadiusNorm = 0.18, outerWallNorm = 0.96) {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ny = (y / (size - 1)) * 2.0 - 1.0;
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2.0 - 1.0;
      const r = Math.hypot(nx, ny);
      let obs = 0.0;
      if (r < innerRadiusNorm) {
        obs = 1.0;
      } else if (r > outerWallNorm) {
        obs = Math.min(1.0, (r - outerWallNorm) * 18.0);
      }
      const idx = (y * size + x) * 4;
      const b = Math.round(obs * 255);
      data[idx] = b;
      data[idx + 1] = b;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural 2048px (512px when software GL) neutral cool-white & soft ice-platinum
 * studio softbox equirectangular reflection texture for liquid black-chrome ferrofluid spikes.
 */
function createStudioSoftboxEnvTexture(isSoft = false) {
  const w = isSoft ? 512 : 2048;
  const h = isSoft ? 256 : 1024;
  if (typeof document === 'undefined' || !document.createElement) {
    const data = new Uint8Array(64 * 32 * 4);
    for (let y = 0; y < 32; y++) {
      const topStrip = y >= 4 && y <= 6 ? 210 : 12;
      for (let x = 0; x < 64; x++) {
        const i = (y * 64 + x) * 4;
        data[i] = Math.round(topStrip * 0.88);
        data[i + 1] = Math.round(topStrip * 0.94);
        data[i + 2] = Math.min(255, Math.round(topStrip * 1.02));
        data[i + 3] = 255;
      }
    }
    const fallback = new THREE.DataTexture(data, 64, 32, THREE.RGBAFormat);
    fallback.minFilter = THREE.LinearFilter;
    fallback.magFilter = THREE.LinearFilter;
    fallback.wrapS = THREE.RepeatWrapping;
    fallback.wrapT = THREE.ClampToEdgeWrapping;
    fallback.colorSpace = THREE.LinearSRGBColorSpace;
    fallback.needsUpdate = true;
    return fallback;
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#0f1624');
    bg.addColorStop(0.45, '#070b13');
    bg.addColorStop(0.55, '#04060b');
    bg.addColorStop(1.0, '#020307');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Overhead cool-white softbox arch strip
    ctx.fillStyle = 'rgba(224, 236, 250, 0.94)';
    ctx.fillRect(w * 0.14, h * 0.14, w * 0.72, h * 0.045);

    // Twin vertical cool-platinum studio diffusers (symmetric crisp white & ice-platinum)
    const rimL = ctx.createLinearGradient(w * 0.04, 0, w * 0.12, 0);
    rimL.addColorStop(0, 'rgba(165,198,236,0)');
    rimL.addColorStop(0.5, 'rgba(210,228,248,0.88)');
    rimL.addColorStop(1, 'rgba(165,198,236,0)');
    ctx.fillStyle = rimL;
    ctx.fillRect(w * 0.04, h * 0.22, w * 0.08, h * 0.36);

    const rimR = ctx.createLinearGradient(w * 0.88, 0, w * 0.96, 0);
    rimR.addColorStop(0, 'rgba(155,190,232,0)');
    rimR.addColorStop(0.5, 'rgba(200,220,245,0.86)');
    rimR.addColorStop(1, 'rgba(155,190,232,0)');
    ctx.fillStyle = rimR;
    ctx.fillRect(w * 0.88, h * 0.24, w * 0.08, h * 0.34);

    // Cool ice-platinum studio bounce horizon strips
    for (let i = 0; i < 8; i++) {
      const gx = ((i + 0.5) / 8) * w;
      const g = ctx.createRadialGradient(gx, h * 0.58, 0, gx, h * 0.58, w * 0.055);
      g.addColorStop(0, 'rgba(188,214,242,0.58)');
      g.addColorStop(1, 'rgba(130,165,208,0)');
      ctx.fillStyle = g;
      ctx.fillRect(gx - w * 0.06, h * 0.48, w * 0.12, h * 0.2);
    }

    // Precision grid hairline ceiling accents
    ctx.fillStyle = 'rgba(204,224,246,0.44)';
    for (let s = 0; s < 6; s++) {
      ctx.fillRect(w * (0.20 + s * 0.115), h * 0.26, w * 0.025, h * 0.015);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural CNC brushed gunmetal titanium PBR normal & roughness DataTextures.
 */
function createBrushedGunmetalTitaniumMaps(isSoft = false) {
  const size = isSoft ? 256 : 512;
  const nData = new Uint8Array(size * size * 4);
  const rData = new Uint8Array(size * size * 4);
  const rand = mulberry32(99173);

  const rowJitter = new Float32Array(size);
  for (let y = 0; y < size; y++) {
    rowJitter[y] = (rand() - 0.5) * 0.28;
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const latheGroove = v * 46.0 * Math.PI * 2.0;
    const dy = Math.cos(latheGroove) * 0.28 + rowJitter[y] * 0.18;
    const roughBase = 0.21 + 0.06 * Math.abs(Math.sin(latheGroove * 0.5)) + Math.abs(rowJitter[y]) * 0.10;
    for (let x = 0; x < size; x++) {
      const fineBrush = Math.sin(x * 0.14 + y * 3.4) * 0.04;
      const nx = Math.max(-1, Math.min(1, fineBrush));
      const ny = Math.max(-1, Math.min(1, dy));
      const nz = Math.sqrt(Math.max(0.08, 1.0 - nx * nx - ny * ny));
      const idx = (y * size + x) * 4;
      nData[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      nData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nData[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nData[idx + 3] = 255;

      const rv = Math.round(Math.max(0.16, Math.min(0.42, roughBase + Math.abs(fineBrush) * 0.3)) * 255);
      rData[idx] = rv;
      rData[idx + 1] = rv;
      rData[idx + 2] = rv;
      rData[idx + 3] = 255;
    }
  }

  const normalMap = new THREE.DataTexture(nData, size, size, THREE.RGBAFormat);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.magFilter = THREE.LinearFilter;
  normalMap.generateMipmaps = true;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(rData, size, size, THREE.RGBAFormat);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.generateMipmaps = true;
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

// ============================================================================
// MAGNETIC FERROFLUID CROWN (`cin3d-ferrofluid-crown`, Tier 2 Atmospheric)
// Unleashed 384x384 Polar Spike Mesh + 96,000 Cool Ice-Platinum Micro-Droplets
// + Sleek Matte-Black Anodized Obsidian Aluminum & Dark CNC Brushed Gunmetal Titanium
// + Custom GLSL3 Wet-Obsidian Planar Mirror Bench (6 Total Draw Calls)
// ============================================================================
export function buildFerrofluidCrownScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const isSoft = Boolean(options.isSoftwareGl);
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x04060b);
  scene.fog = new THREE.FogExp2(0x050810, 0.021);
  const studioPmremEnv = getStudioSoftboxEnvMap(options.renderer);
  if (studioPmremEnv) {
    scene.environment = studioPmremEnv;
    scene.environmentIntensity = 1.45;
  } else if (library?.envRT?.texture) {
    scene.environment = library.envRT.texture;
  }

  const softboxEnvTex = track(createStudioSoftboxEnvTexture(isSoft));
  const titaniumPbr = createBrushedGunmetalTitaniumMaps(isSoft);
  track(titaniumPbr.normalMap);
  track(titaniumPbr.roughnessMap);

  const basaltNormal = library?.basalt?.normalMap || titaniumPbr.normalMap;
  const basaltRough = library?.basalt?.roughnessMap || titaniumPbr.roughnessMap;

  // --- Studio Lighting Rig (neutral cool-platinum overhead + twin platinum softbox rims) ---
  const hemiLight = new THREE.HemisphereLight(0xb8d4f4, 0x080b10, 1.15);
  scene.add(hemiLight);

  const keyStripLight = new THREE.DirectionalLight(0xd8e8fa, 2.35);
  keyStripLight.position.set(-4.5, 11.5, 5.5);
  scene.add(keyStripLight);

  const platRimL = new THREE.PointLight(0xdce8f8, 22.0, 22.0, 1.5);
  platRimL.position.set(-5.8, 2.8, -2.5);
  scene.add(platRimL);

  const platRimR = new THREE.PointLight(0xc8daf2, 20.0, 22.0, 1.5);
  platRimR.position.set(5.8, 2.5, -2.2);
  scene.add(platRimR);

  const coolFillFront = new THREE.PointLight(0xa8c8ec, 12.0, 20.0, 1.6);
  coolFillFront.position.set(0.0, 5.4, 7.0);
  scene.add(coolFillFront);

  // --- Shared Module 1: 7-Pass GPU Navier-Stokes Ferrofluid Surface Ripples ---
  const dishObstacleTex = track(createRadialDiskObstacleTexture(0.0, 0.90));
  const fluid = options.renderer
    ? track(new NavierStokesSolver(options.renderer, {
        profile: 'ocean',
        baseVelHeight: isSoft ? 128 : 256,
        dyeMultiplier: isSoft ? 1.5 : 2.0,
        jacobiIterations: isSoft ? 8 : 20,
        isSoftwareGl: isSoft,
        obstacleTex: dishObstacleTex,
      }))
    : null;
  if (fluid) {
    fluid.setDynamicParams({
      velDissipation: 0.972,
      scalarDissipation: 0.915,
      vorticityStrength: 10.5,
      buoyancy: 0.18,
      normalStrength: 3.4,
    });
  }

  // --- Shared Module 2: Planar Mirror Optical Bench (Custom GLSL3 Wet-Obsidian) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  const benchUniforms = {
    tReflection: { value: planarRefl.texture },
    uTextureMatrix: { value: planarRefl.textureMatrix },
    tNormalMap: { value: basaltNormal },
    tRoughnessMap: { value: basaltRough },
    uTime: { value: 0.0 },
    uAudioEnergy: { value: 0.0 },
    uAccentLightPos: { value: new THREE.Vector3(-4.5, 3.2, -2.0) },
    uAccentLightColor: { value: new THREE.Color(0xc8dcf4) },
    uSecondLightColor: { value: new THREE.Color(0x9ab8dc) },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
  };
  const benchMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: benchUniforms,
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

      uniform sampler2D tReflection;
      uniform sampler2D tNormalMap;
      uniform sampler2D tRoughnessMap;
      uniform float uTime;
      uniform float uAudioEnergy;
      uniform vec3 uAccentLightPos;
      uniform vec3 uAccentLightColor;
      uniform vec3 uSecondLightColor;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      ${GLSL3_FERRO_SAFETY}

      void main() {
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 1.0, 0.0));
        float dist = length(cameraPosition - vWorldPos);
        vec2 texUv = vWorldPos.xz * 0.095;
        vec3 mapN = texture(tNormalMap, texUv).xyz * 2.0 - 1.0;
        float mapRough = texture(tRoughnessMap, texUv).r;
        float rough = clamp(0.06 + mapRough * 0.14, 0.05, 0.28);

        vec3 N = safeNormalize(vec3(mapN.x * 0.05, 1.0, mapN.y * 0.05), vec3(0.0, 1.0, 0.0));
        vec2 projUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
        vec2 reflUv = clamp(projUv + N.xz * 0.012, vec2(0.002), vec2(0.998));
        vec3 refl = safeVec3(texture(tReflection, reflUv).rgb);

        float ndv = clamp(dot(N, V), 0.02, 1.0);
        float fresnel = 0.04 + 0.96 * safePow(1.0 - ndv, 4.2);
        vec3 baseCol = vec3(0.006, 0.009, 0.014);

        vec3 L1 = safeNormalize(uAccentLightPos - vWorldPos, vec3(0.0, 1.0, 0.0));
        vec3 H1 = safeNormalize(L1 + V, N);
        float spec1 = safePow(max(0.0, dot(N, H1)), mix(180.0, 28.0, rough));

        vec3 L2 = safeNormalize(vec3(-uAccentLightPos.x, uAccentLightPos.y * 0.85, uAccentLightPos.z) - vWorldPos, vec3(0.0, 1.0, 0.0));
        vec3 H2 = safeNormalize(L2 + V, N);
        float spec2 = safePow(max(0.0, dot(N, H2)), mix(140.0, 24.0, rough));

        vec3 col = baseCol * (1.0 - fresnel * 0.5)
                 + refl * (1.0 - rough) * (0.30 + 0.62 * fresnel) * 0.88
                 + (uAccentLightColor * spec1 * 0.42 + uSecondLightColor * spec2 * 0.30) * (0.35 + uAudioEnergy * 0.45);

        float fogFactor = 1.0 - exp(-safePow(max(0.0001, dist * 0.021), 1.55));
        col = mix(col, vec3(0.005, 0.008, 0.014), clamp(fogFactor, 0.0, 0.96));
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));
  const benchMatPack = { material: benchMat, uniforms: benchUniforms };

  const benchGeo = track(new THREE.PlaneGeometry(58, 58, 1, 1));
  benchGeo.rotateX(-Math.PI * 0.5);
  const benchMesh = new THREE.Mesh(benchGeo, benchMatPack.material);
  scene.add(benchMesh);

  // --- Shared Module 3: Backlit Cool Slate / Ice-Platinum Studio Vapor Haze ---
  const studioMist = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library?.noise3D || null,
    blueNoise: library?.blueNoise || null,
    center: [0, 3.4, -14.5],
    size: [36, 7.5, 10],
    density: 0.24,
    steps: isSoft ? 12 : 24,
    sunDir: [0.0, 0.38, -0.92],
    primaryColor: 0x162436,
    secondaryColor: 0x9ab8dc,
    accentColor: 0xbcd4ee,
    opacity: 0.32,
    additive: false,
  }));
  scene.add(studioMist.mesh);

  // --- Composite Hero Base: Matte-Black Anodized Obsidian Aluminum & Brushed Gunmetal Titanium ---
  const apparatusGroup = new THREE.Group();
  apparatusGroup.position.set(0, 0.02, 0);
  scene.add(apparatusGroup);

  const anodizedColor = 0x0b0e13; // matte-black anodized obsidian aluminum (r=0.44, m=0.86)
  const titaniumColor = 0x222832; // dark CNC brushed gunmetal titanium (r=0.23, m=0.94)

  const basePlinth = new THREE.Mesh(track(new THREE.CylinderGeometry(4.55, 4.95, 0.42, 128)));
  basePlinth.position.y = 0.21;
  apparatusGroup.add(basePlinth);

  const dishRim = new THREE.Mesh(track(createMachinedRingGeometry(3.48, 3.96, 0.36, 0.055, 128)));
  dishRim.position.y = 0.56;
  apparatusGroup.add(dishRim);

  const titaniumBezelRing = new THREE.Mesh(track(createMachinedRingGeometry(4.00, 4.24, 0.16, 0.032, 128)));
  titaniumBezelRing.position.y = 0.46;
  apparatusGroup.add(titaniumBezelRing);

  const basinFloor = new THREE.Mesh(track(new THREE.CylinderGeometry(3.65, 3.65, 0.20, 128)));
  basinFloor.position.y = 0.34;
  apparatusGroup.add(basinFloor);

  const STATOR_COUNT = 8;
  const bobbinPts = [
    new THREE.Vector2(0.001, -0.52),
    new THREE.Vector2(0.50, -0.52),
    new THREE.Vector2(0.56, -0.46),
    new THREE.Vector2(0.56, -0.38),
    new THREE.Vector2(0.41, -0.36),
    new THREE.Vector2(0.41, 0.36),
    new THREE.Vector2(0.56, 0.38),
    new THREE.Vector2(0.56, 0.46),
    new THREE.Vector2(0.50, 0.52),
    new THREE.Vector2(0.001, 0.52),
  ];
  const bobbinGeo = track(new THREE.LatheGeometry(bobbinPts, 64));
  bobbinGeo.rotateZ(Math.PI * 0.5);
  const statorHousingMesh = new THREE.InstancedMesh(bobbinGeo, null, STATOR_COUNT);

  const FIN_COUNT = 9;
  const finGeo = track(new THREE.TorusGeometry(0.44, 0.032, 16, 64));
  finGeo.rotateY(Math.PI * 0.5);
  const statorFinMesh = new THREE.InstancedMesh(finGeo, null, STATOR_COUNT * FIN_COUNT);

  const yokeGeo = track(createChamferedBoxGeometry(0.52, 0.68, 0.58, 0.045, 3));
  const yokeMesh = new THREE.InstancedMesh(yokeGeo, null, STATOR_COUNT);

  const slitGeo = track(createChamferedBoxGeometry(0.07, 0.10, 0.22, 0.012, 2));
  const slitMesh = new THREE.InstancedMesh(slitGeo, null, STATOR_COUNT);

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _e = new THREE.Euler();

  for (let i = 0; i < STATOR_COUNT; i++) {
    const a = (i / STATOR_COUNT) * Math.PI * 2 + Math.PI / 8;
    _e.set(0, -a, 0);
    _q.setFromEuler(_e);

    _v.set(Math.cos(a) * 4.48, 0.72, Math.sin(a) * 4.48);
    _m.compose(_v, _q, _s);
    statorHousingMesh.setMatrixAt(i, _m);

    for (let f = 0; f < FIN_COUNT; f++) {
      const off = ((f / (FIN_COUNT - 1)) - 0.5) * 0.62;
      const radF = 4.48 + off;
      _v.set(Math.cos(a) * radF, 0.72, Math.sin(a) * radF);
      _m.compose(_v, _q, _s);
      statorFinMesh.setMatrixAt(i * FIN_COUNT + f, _m);
    }

    _v.set(Math.cos(a) * 5.06, 0.56, Math.sin(a) * 5.06);
    _m.compose(_v, _q, _s);
    yokeMesh.setMatrixAt(i, _m);

    _v.set(Math.cos(a) * 4.02, 0.78, Math.sin(a) * 4.02);
    _m.compose(_v, _q, _s);
    slitMesh.setMatrixAt(i, _m);
  }
  statorHousingMesh.instanceMatrix.needsUpdate = true;
  statorFinMesh.instanceMatrix.needsUpdate = true;
  yokeMesh.instanceMatrix.needsUpdate = true;
  slitMesh.instanceMatrix.needsUpdate = true;
  apparatusGroup.add(statorHousingMesh, statorFinMesh, yokeMesh, slitMesh);

  const archFrame = new THREE.Mesh(
    track(new THREE.TorusGeometry(6.8, 0.14, 24, 128, Math.PI))
  );
  archFrame.position.set(0, 0.2, -1.6);
  apparatusGroup.add(archFrame);

  const archDiffuser = new THREE.Mesh(
    track(new THREE.TorusGeometry(6.58, 0.08, 16, 128, Math.PI * 0.84))
  );
  archDiffuser.rotation.z = Math.PI * 0.08;
  archDiffuser.position.set(0, 0.2, -1.55);
  apparatusGroup.add(archDiffuser);

  // Per-part PBR metalness/roughness GLSL3 shader for matte-black anodized aluminum + CNC titanium
  const apparatusMetalMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uSoftboxEnv: { value: softboxEnvTex },
      uTiNormal: { value: titaniumPbr.normalMap },
      uTiRough: { value: titaniumPbr.roughnessMap },
      uRigGain: { value: 1.0 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: `
      in vec3 color;
      in vec2 aMetalRough;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out vec2 vUv;
      out vec3 vAlbedo;
      out vec2 vMetalRough;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vUv = uv;
        vAlbedo = color;
        vMetalRough = aMetalRough;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec2 vUv;
      in vec3 vAlbedo;
      in vec2 vMetalRough;
      out vec4 fragColor;

      uniform sampler2D uSoftboxEnv;
      uniform sampler2D uTiNormal;
      uniform sampler2D uTiRough;
      uniform float uRigGain;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      ${GLSL3_FERRO_SAFETY}

      void main() {
        vec3 baseN = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 tiN = texture(uTiNormal, vUv * 2.5).xyz * 2.0 - 1.0;
        float mapR = texture(uTiRough, vUv * 2.5).r;

        float metal = clamp(vMetalRough.x, 0.0, 1.0);
        float rough = clamp(vMetalRough.y * (0.85 + mapR * 0.35), 0.14, 0.62);
        vec3 N = safeNormalize(baseN + vec3(tiN.x, tiN.z * 0.3, tiN.y) * mix(0.06, 0.14, metal), baseN);
        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        vec3 R = reflect(-V, N);
        float ndv = clamp(dot(N, V), 0.02, 1.0);

        vec2 envUv = vec2(atan(R.z, R.x) * 0.15915494 + 0.5, asin(clamp(R.y, -0.999, 0.999)) * 0.31830989 + 0.5);
        vec3 env = safeVec3(texture(uSoftboxEnv, envUv).rgb);

        vec3 F0 = mix(vec3(0.04), vAlbedo, metal);
        vec3 fresnel = F0 + (vec3(1.0) - F0) * safePow(1.0 - ndv, 4.5);
        vec3 keyDir = safeNormalize(vec3(-0.32, 0.85, 0.42), vec3(0.0, 1.0, 0.0));
        vec3 H = safeNormalize(keyDir + V, N);
        float spec = safePow(max(0.0, dot(N, H)), mix(92.0, 18.0, rough));
        float rim = safePow(1.0 - ndv, 3.0);

        vec3 col = vAlbedo * (0.28 + 0.55 * max(0.0, dot(N, keyDir)))
                 + env * fresnel * (1.15 - rough * 0.65)
                 + vec3(0.84, 0.92, 1.04) * (spec * (0.45 + metal * 0.35) + rim * 0.08);
        col *= uRigGain;
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));

  const apparatusEmissivesMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uColor0: { value: new THREE.Color(0.72, 0.88, 1.12) },
      uColor1: { value: new THREE.Color(0.84, 0.96, 1.16) },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: `
      in float aEmIdx;
      out float vEmIdx;
      void main() {
        vEmIdx = aEmIdx;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform vec3 uColor0;
      uniform vec3 uColor1;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      in float vEmIdx;
      out vec4 fragColor;
      ${GLSL3_FERRO_SAFETY}
      void main() {
        vec3 col = vEmIdx < 0.5 ? uColor0 : uColor1;
        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(clampHdr(col), 1.0);
      }
    `,
  }));

  mergeStaticLegacyObjects(apparatusGroup, [
    { mesh: basePlinth, color: anodizedColor, attrs: { aMetalRough: [0.86, 0.44] } },
    { mesh: basinFloor, color: anodizedColor, attrs: { aMetalRough: [0.86, 0.44] } },
    { mesh: yokeMesh, color: anodizedColor, attrs: { aMetalRough: [0.86, 0.44] } },
    { mesh: archFrame, color: anodizedColor, attrs: { aMetalRough: [0.86, 0.44] } },
    { mesh: dishRim, color: titaniumColor, attrs: { aMetalRough: [0.94, 0.23] } },
    { mesh: titaniumBezelRing, color: titaniumColor, attrs: { aMetalRough: [0.94, 0.23] } },
    { mesh: statorHousingMesh, color: titaniumColor, attrs: { aMetalRough: [0.94, 0.23] } },
    { mesh: statorFinMesh, color: titaniumColor, attrs: { aMetalRough: [0.94, 0.23] } },
  ], apparatusMetalMat, track);

  mergeStaticLegacyObjects(apparatusGroup, [
    { mesh: slitMesh, attrs: { aEmIdx: [0.0] } },
    { mesh: archDiffuser, attrs: { aEmIdx: [1.0] } },
  ], apparatusEmissivesMat, track);

  // --- Unleashed 384x384 (128x128 soft) Liquid Black-Chrome Rosensweig Ferrofluid Crown ---
  const RINGS = isSoft ? 128 : 384;
  const SPOKES = isSoft ? 128 : 384;
  const vCount = (RINGS + 1) * (SPOKES + 1);
  const fPos = new Float32Array(vCount * 3);
  const fUv = new Float32Array(vCount * 2);
  const fIdx = new Uint32Array(RINGS * SPOKES * 6);

  for (let ri = 0; ri <= RINGS; ri++) {
    const rn = ri / RINGS;
    const rad = Math.pow(rn, 0.88) * 3.55;
    for (let si = 0; si <= SPOKES; si++) {
      const sn = si / SPOKES;
      const ang = sn * Math.PI * 2;
      const vi = ri * (SPOKES + 1) + si;
      const wx = Math.cos(ang) * rad;
      const wz = Math.sin(ang) * rad;
      const restH = computeRosensweigHeight(wx, wz, 0, 1.38, 7) * 0.92;
      fPos[vi * 3] = wx;
      fPos[vi * 3 + 1] = restH;
      fPos[vi * 3 + 2] = wz;
      fUv[vi * 2] = wx / 7.2 + 0.5;
      fUv[vi * 2 + 1] = wz / 7.2 + 0.5;
    }
  }
  let ptr = 0;
  for (let ri = 0; ri < RINGS; ri++) {
    for (let si = 0; si < SPOKES; si++) {
      const a = ri * (SPOKES + 1) + si;
      const b = a + 1;
      const c = (ri + 1) * (SPOKES + 1) + si;
      const d = c + 1;
      fIdx[ptr++] = a; fIdx[ptr++] = b; fIdx[ptr++] = c;
      fIdx[ptr++] = b; fIdx[ptr++] = d; fIdx[ptr++] = c;
    }
  }
  const crownGeo = track(new THREE.BufferGeometry());
  crownGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
  crownGeo.setAttribute('uv', new THREE.BufferAttribute(fUv, 2));
  crownGeo.setIndex(new THREE.BufferAttribute(fIdx, 1));
  crownGeo.computeVertexNormals();

  const ferroMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uFieldStrength: { value: 0.85 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.15 },
      uTransient: { value: 0.0 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
      uSoftboxEnv: { value: softboxEnvTex },
      uFluidNormalTex: { value: fluid ? fluid.normalTexture : basaltNormal },
      uFluidScalarTex: { value: fluid ? fluid.scalarTexture : (library?.cloudSpriteA || titaniumPbr.roughnessMap) },
      uHasFluid: { value: fluid ? 1.0 : 0.0 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uFieldStrength;
      uniform float uSub;
      uniform float uFlux;
      uniform float uTransient;
      uniform sampler2D uFluidScalarTex;
      uniform float uHasFluid;

      out vec3 vWorldPos;
      out vec3 vNormal;
      out vec2 vUv;
      out float vSpikeHeight;

      ${GLSL3_FERRO_SAFETY}

      float evalCrownHeight(vec2 xz) {
        float r = length(xz);
        float rimFade = 1.0 - smoothstep(2.72, 3.54, r);
        float env = exp(-sqr(r) * 0.20) * rimFade;
        float theta = atan(xz.y, xz.x);

        float k = 4.25;
        float w1 = cos(k * xz.x + uTime * 0.62);
        float w2 = cos(k * (-0.5 * xz.x + 0.8660254 * xz.y) - uTime * 0.50);
        float w3 = cos(k * (-0.5 * xz.x - 0.8660254 * xz.y) + uTime * 0.42);
        float sharpness = 3.25 - min(0.85, uTransient * 0.65);
        float hexPeak = safePow(max(0.0, (w1 + w2 + w3 + 1.5) / 4.5), sharpness);

        float crownRing = safePow(0.5 + 0.5 * cos(r * 5.4 - uTime * 1.35), 1.85)
                        * (0.42 + 0.58 * sqr(0.5 + 0.5 * cos(theta * 9.0 + uTime * 0.36)));
        float outerCusps = safePow(max(0.0, cos(theta * 16.0 - uTime * 0.58)), 5.0)
                         * exp(-sqr((r - 2.15) * 1.9)) * (0.55 + uFlux * 0.72 + uTransient * 1.15);

        float fluidLift = 0.0;
        if (uHasFluid > 0.5) {
          vec2 fUv = clamp(xz / 7.2 + 0.5, vec2(0.03), vec2(0.97));
          fluidLift = clamp(length(texture(uFluidScalarTex, fUv).rgb), 0.0, 1.0) * 0.22 * rimFade;
        }

        float dome = 0.38 * exp(-sqr(r) * 0.17) * rimFade;
        float bAmp = max(0.32, uFieldStrength + uSub * 0.88 + uTransient * 0.58);
        return dome + env * bAmp * (1.82 * hexPeak + 0.64 * crownRing) + outerCusps * 0.68 + fluidLift;
      }

      void main() {
        vUv = uv;
        vec2 xz = position.xz;
        float h = evalCrownHeight(xz);
        float eps = 0.018;
        float hx = evalCrownHeight(xz + vec2(eps, 0.0));
        float hz = evalCrownHeight(xz + vec2(0.0, eps));
        vec3 nLocal = safeNormalize(vec3(h - hx, eps, h - hz), vec3(0.0, 1.0, 0.0));

        vec3 displaced = vec3(xz.x, h, xz.y);
        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vNormal = safeNormalize(mat3(modelMatrix) * nLocal, vec3(0.0, 1.0, 0.0));
        vSpikeHeight = h;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uSub;
      uniform float uFlux;
      uniform float uCentroid;
      uniform float uTransient;
      uniform float uRigGain;
      uniform sampler2D uSoftboxEnv;
      uniform sampler2D uFluidNormalTex;
      uniform float uHasFluid;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      in vec3 vWorldPos;
      in vec3 vNormal;
      in vec2 vUv;
      in float vSpikeHeight;
      out vec4 fragColor;

      ${GLSL3_FERRO_SAFETY}

      vec3 sampleStudioEnv(vec3 R, float centroidShift) {
        vec2 envUv = vec2(atan(R.z, R.x) * 0.15915494 + 0.5, asin(clamp(R.y, -0.999, 0.999)) * 0.31830989 + 0.5);
        vec3 texEnv = safeVec3(texture(uSoftboxEnv, envUv).rgb);
        float y = clamp(R.y, -1.0, 1.0);
        vec3 stripColor = mix(vec3(0.84, 0.90, 1.00), vec3(0.96, 0.98, 1.04), centroidShift * 0.5);
        float archStrip = exp(-sqr((R.z + 0.16) * 14.5)) * smoothstep(0.18, 0.62, y);
        float sideBar = exp(-sqr((abs(R.x) - 0.62) * 11.0)) * smoothstep(0.05, 0.45, y);

        float rimL = safePow(max(0.0, dot(R, normalize(vec3(-0.88, 0.28, -0.32)))), 22.0);
        float rimR = safePow(max(0.0, dot(R, normalize(vec3(0.88, 0.24, -0.34)))), 22.0);
        float keySpot = safePow(max(0.0, dot(R, normalize(vec3(-0.26, 0.86, 0.42)))), 96.0);
        float keySpot2 = safePow(max(0.0, dot(R, normalize(vec3(0.38, 0.80, 0.46)))), 72.0);

        return texEnv * 0.88
          + stripColor * (archStrip * 1.10 + sideBar * 0.46)
          + vec3(0.82, 0.94, 1.12) * (rimL * 1.05 + rimR * 0.92)
          + vec3(1.38, 1.48, 1.66) * (keySpot * (1.20 + uTransient * 0.70) + keySpot2 * 0.64);
      }

      void main() {
        vec3 N = safeNormalize(vNormal, vec3(0.0, 1.0, 0.0));
        if (uHasFluid > 0.5) {
          vec2 flowUv = clamp(
            vUv + vec2(sin(uTime * 0.28 + vUv.y * 6.0), cos(uTime * 0.24 + vUv.x * 6.0)) * 0.015,
            vec2(0.03),
            vec2(0.97)
          );
          vec2 fn = texture(uFluidNormalTex, flowUv).rg * 2.0 - 1.0;
          N = safeNormalize(N + vec3(fn.x * 0.26, 0.0, fn.y * 0.26), N);
        }
        vec2 pXZ = vWorldPos.xz;
        float rXZ = length(pXZ);
        float ripplePhase = rXZ * 9.5 - uTime * (2.8 + uSub * 1.4);
        float rippleAmp = 0.055 + min(0.09, uFlux * 0.08 + uTransient * 0.11);
        float swirlA = sin(pXZ.x * 5.2 + pXZ.y * 4.1 + uTime * 2.1);
        float swirlB = cos(pXZ.x * 4.4 - pXZ.y * 5.8 - uTime * 1.75);
        vec2 rippleSlope = vec2(
          cos(ripplePhase) * (pXZ.x / max(0.08, rXZ)) * 0.55 + swirlA * 0.45,
          cos(ripplePhase) * (pXZ.y / max(0.08, rXZ)) * 0.55 + swirlB * 0.45
        ) * rippleAmp;
        N = safeNormalize(N + vec3(rippleSlope.x, 0.0, rippleSlope.y), N);

        vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
        vec3 R = reflect(-V, N);
        float ndv = clamp(dot(N, V), 0.02, 1.0);

        float fresnel = 0.08 + 0.92 * safePow(1.0 - ndv, 4.2);
        vec3 envRefl = sampleStudioEnv(R, uCentroid);

        // Cool neutral liquid black-chrome / platinum sheen (zero warm shift)
        float sheenPhase = (1.0 - ndv) * 4.5 + vSpikeHeight * 1.25;
        vec3 sheenTint = mix(vec3(0.76, 0.82, 0.92), vec3(0.96, 0.99, 1.06), 0.5 + 0.5 * cos(sheenPhase));

        vec3 obsidianBase = vec3(0.004, 0.006, 0.011);
        vec3 col = mix(obsidianBase, envRefl * sheenTint, fresnel) * uRigGain;

        float troughAO = 0.16 + 0.84 * smoothstep(0.08, 1.15, vSpikeHeight);
        col *= troughAO;

        float apexMask = smoothstep(1.30, 2.35, vSpikeHeight) * safePow(1.0 - ndv, 2.4);
        col += vec3(0.72, 0.86, 1.06) * apexMask * (0.40 + uTransient * 0.62);

        col = applyLuminanceTint(col, uTintColor, uTintStrength);
        fragColor = vec4(min(clampHdr(col), vec3(4.5)), 1.0);
      }
    `,
  }));

  const ferroCrownMesh = new THREE.Mesh(crownGeo, ferroMat);
  ferroCrownMesh.position.y = 0.44;
  apparatusGroup.add(ferroCrownMesh);

  // --- Unleashed 96,000 (8,192 soft) Cool Ice-Platinum Harmonic Nodal Spray Micro-Droplets ---
  const DROPLET_COUNT = isSoft ? 8192 : 96000;
  const dropPos = new Float32Array(DROPLET_COUNT * 3);
  const dropSeed = new Float32Array(DROPLET_COUNT * 4);
  const dRng = mulberry32(44807);
  for (let i = 0; i < DROPLET_COUNT; i++) {
    const u = dRng();
    const r = Math.sqrt(u) * 3.45;
    const ang = dRng() * Math.PI * 2;
    dropPos[i * 3] = Math.cos(ang) * r;
    dropPos[i * 3 + 1] = 0.6 + dRng() * 1.4;
    dropPos[i * 3 + 2] = Math.sin(ang) * r;
    dropSeed[i * 4] = r;
    dropSeed[i * 4 + 1] = ang;
    dropSeed[i * 4 + 2] = dRng();
    dropSeed[i * 4 + 3] = dRng();
  }
  const dropGeo = track(new THREE.BufferGeometry());
  dropGeo.setAttribute('position', new THREE.BufferAttribute(dropPos, 3));
  dropGeo.setAttribute('aSeed', new THREE.BufferAttribute(dropSeed, 4));
  const dropMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uSub: { value: 0.2 },
      uTransient: { value: 0 },
      uPixelRatio: { value: 1 },
      uRigGain: { value: 1 },
      uIsSoft: { value: isSoft ? 1.0 : 0.0 },
      uTintColor: { value: new THREE.Color(0xffffff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: `
      in vec4 aSeed;
      uniform float uTime;
      uniform float uSub;
      uniform float uTransient;
      uniform float uPixelRatio;
      out float vGlow;
      out float vTint;
      ${GLSL3_FERRO_SAFETY}
      void main() {
        float r0 = aSeed.x;
        float ang = aSeed.y + uTime * (0.28 + aSeed.z * 0.45) * (aSeed.w > 0.5 ? 1.0 : -1.0);
        float cycle = fract(aSeed.z + uTime * (0.22 + 0.35 * aSeed.w + uTransient * 0.18));
        float lift = sin(cycle * 3.14159265) * (0.35 + uSub * 1.15 + uTransient * 1.45) * exp(-sqr(r0) * 0.18);
        float ringMod = 0.5 + 0.5 * cos(r0 * 4.8 - uTime * 2.1 + ang * 3.0);
        float r = r0 + (cycle - 0.5) * 0.22;
        vec3 wp = vec3(cos(ang) * r, 0.52 + ringMod * 0.85 + lift, sin(ang) * r);
        vec4 mv = modelViewMatrix * vec4(wp, 1.0);
        float dist = max(1.5, -mv.z);
        gl_PointSize = clamp((5.5 + aSeed.w * 7.5 + uTransient * 6.0) * uPixelRatio / dist, 0.85, 3.6);
        vGlow = sin(cycle * 3.14159265) * (0.25 + 0.75 * ringMod) * (0.45 + uTransient * 1.25 + uSub * 0.55);
        vTint = aSeed.w;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      in float vGlow;
      in float vTint;
      uniform float uRigGain;
      uniform float uIsSoft;
      uniform vec3 uTintColor;
      uniform float uTintStrength;
      out vec4 fragColor;
      ${GLSL3_FERRO_SAFETY}
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d2 = sqr(c.x) + sqr(c.y);
        float core = exp(-d2 * 26.0);
        vec3 col = mix(vec3(0.70, 0.84, 1.05), vec3(0.88, 0.94, 1.04), vTint);
        float densityNorm = uIsSoft > 0.5 ? 0.52 : 0.16;
        vec3 outCol = applyLuminanceTint(col * core * vGlow * densityNorm * uRigGain, uTintColor, uTintStrength);
        fragColor = vec4(min(clampHdr(outCol), vec3(3.0)), 1.0);
      }
    `,
  }));
  const dropletPoints = new THREE.Points(dropGeo, dropMat);
  dropletPoints.frustumCulled = false;
  dropletPoints.layers.set(REFLECTION_EXCLUDE_LAYER);
  apparatusGroup.add(dropletPoints);

  function driveFerroFluid(t, energy, flux) {
    if (!fluid) return;
    fluid.resetEmitters();
    const s = 0.55 + energy * 0.65 + flux * 0.45;
    for (let k = 0; k < 4; k++) {
      const a = t * 1.05 + (k * Math.PI) * 0.5;
      const u = 0.5 + Math.cos(a) * 0.24;
      const v = 0.5 + Math.sin(a) * 0.24;
      const tx = -Math.sin(a) * 0.8 + Math.cos(a) * 0.6;
      const ty = Math.cos(a) * 0.8 + Math.sin(a) * 0.6;
      fluid.setEmitter(k, {
        x: u,
        y: v,
        radius: 0.024,
        fx: tx * 1.65 * s,
        fy: ty * 1.65 * s,
        temp: 0.26,
        dyeR: 0.08 * s,
        dyeG: 0.13 * s,
        dyeB: 0.20 * s,
        dyeA: 1.0,
        active: 1.0,
      });
    }
  }

  const lookTarget = new THREE.Vector3(0, 1.38, 0);

  return {
    id: 'ferrofluid-crown',
    scaleTier: SCALE_TIERS.TIER_2_ATMOSPHERIC,
    exposure: 0.96,
    chromatic: 0.0,
    cameraConfig: { fov: 44, near: 0.15, far: 260, minDist: 11.5, maxDist: 19.5, baseDist: 13.4 },
    bloom: { strength: 0.26, radius: 0.24, threshold: 1.44 },
    getFluidDebugTexture: () => (fluid ? fluid.scalarTexture : null),
    getSceneMetrics: () => ({
      heroType: 'ferrofluid-rosensweig-crown',
      drawCalls: 6,
      crownSubdivisions: `${SPOKES}x${RINGS}`,
      dropletCount: DROPLET_COUNT,
      softboxEnvSize: isSoft ? 512 : 2048,
      usesFluidSolver: Boolean(fluid),
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      stationaryCamera: true,
      fluidTelemetry: fluid ? fluid.getTelemetry() : null,
    }),
    warmup(renderer, steps = 72, _audioData, opts = {}) {
      if (!fluid || !renderer) return;
      fluid.syncBudget(renderer, {
        aspect: 1.0,
        qualityTier: opts.qualityTier || 'high',
        isSoftwareGl: Boolean(opts.isSoftwareGl),
      });
      fluid.warmup(renderer, Math.max(54, steps), (simT) => {
        driveFerroFluid(simT, 0.45, 0.12);
      }, 1 / 60);
      ferroMat.uniforms.uFluidNormalTex.value = fluid.normalTexture;
      ferroMat.uniforms.uFluidScalarTex.value = fluid.scalarTexture;
    },
    preRender(renderer, cam, { qualityTier = 0, isSoftwareGl = false } = {}) {
      if (fluid) {
        ferroMat.uniforms.uFluidNormalTex.value = fluid.normalTexture;
        ferroMat.uniforms.uFluidScalarTex.value = fluid.scalarTexture;
      }
      planarRefl.render(renderer, scene, cam, benchMesh, { qualityTier, isSoftwareGl });
    },
    update({
      ballistics: b = {},
      camera,
      aspect = 16 / 9,
      pixelRatio = 1,
      stageRig = 0,
      colorTintHex,
      tintHex,
      colorTintStrength,
      tintStrength,
    } = {}) {
      const framing = computeBatch4CameraFraming(aspect, {
        heroHalfWidth: 7.2,
        heroHalfHeight: 4.95,
        vFovDeg: 44,
        minDist: 13.4,
        maxDist: 19.5,
      });

      const sub = b.punchGroove ?? b.subEnergy ?? b.subBass ?? 0;
      const flux = b.spectralFlux ?? 0;
      const trans = b.fastTransient ?? flux;
      const energy = b.macroEnvelope ?? b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const simT = Number.isFinite(b.simTime) ? b.simTime : (Number.isFinite(b.time) ? b.time : 0);
      const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.15 : stageRig === 3 ? 0.85 : 1.0;

      const effTintHex = colorTintHex ?? tintHex ?? null;
      const effTintStr = clamp01(Number(colorTintStrength ?? tintStrength ?? 0) || 0);
      if (effTintHex && effTintStr > 0.004) _tintColor.set(effTintHex);
      else _tintColor.setHex(0xffffff);

      ferroMat.uniforms.uTime.value = simT;
      ferroMat.uniforms.uFieldStrength.value = 0.62 + energy * 0.72 + Math.sin(simT * 0.85) * 0.10;
      ferroMat.uniforms.uSub.value = sub;
      ferroMat.uniforms.uFlux.value = flux;
      ferroMat.uniforms.uTransient.value = trans;
      ferroMat.uniforms.uCentroid.value = centroid;
      ferroMat.uniforms.uRigGain.value = rigGain;
      ferroMat.uniforms.uTintColor.value.copy(_tintColor);
      ferroMat.uniforms.uTintStrength.value = effTintStr;

      dropMat.uniforms.uTime.value = simT;
      dropMat.uniforms.uSub.value = sub;
      dropMat.uniforms.uTransient.value = trans;
      dropMat.uniforms.uPixelRatio.value = Math.max(1, pixelRatio || 1);
      dropMat.uniforms.uRigGain.value = rigGain;
      dropMat.uniforms.uTintColor.value.copy(_tintColor);
      dropMat.uniforms.uTintStrength.value = effTintStr;

      apparatusMetalMat.uniforms.uRigGain.value = rigGain;
      apparatusMetalMat.uniforms.uTintColor.value.copy(_tintColor);
      apparatusMetalMat.uniforms.uTintStrength.value = effTintStr;

      const slitPulse = (0.85 + sub * 0.65 + trans * 0.55) * rigGain;
      apparatusEmissivesMat.uniforms.uColor0.value.setRGB(
        0.72 * slitPulse,
        0.88 * slitPulse,
        1.12 * slitPulse
      );
      apparatusEmissivesMat.uniforms.uColor1.value.setRGB(
        (0.76 + centroid * 0.16) * rigGain,
        (0.88 + centroid * 0.12) * rigGain,
        (1.06 + energy * 0.16) * rigGain
      );
      apparatusEmissivesMat.uniforms.uTintColor.value.copy(_tintColor);
      apparatusEmissivesMat.uniforms.uTintStrength.value = effTintStr;

      platRimL.intensity = (20.0 + sub * 14.0 + trans * 8.0) * rigGain;
      platRimR.intensity = (18.0 + trans * 12.0) * rigGain;

      benchMatPack.uniforms.uTime.value = simT;
      benchMatPack.uniforms.uAudioEnergy.value = 0.35 + energy * 0.75;
      benchMatPack.uniforms.uTintColor.value.copy(_tintColor);
      benchMatPack.uniforms.uTintStrength.value = effTintStr;

      studioMist.uniforms.uTime.value = simT;
      studioMist.uniforms.uAudioEnergy.value = 0.32 + energy * 0.65;
      studioMist.uniforms.uHighShimmer.value = trans;

      // Stationary Studio Camera Lock (strictly a function of aspect only)
      if (camera) {
        if (camera.layers) camera.layers.enable(REFLECTION_EXCLUDE_LAYER);
        const camElev = 0.38;
        const dist = framing.distance;
        camera.position.set(
          0.0,
          1.15 + Math.sin(camElev) * dist,
          Math.cos(camElev) * dist
        );
        camera.lookAt(lookTarget);
      }

      return {
        godRayX: 0.5,
        godRayY: 0.62,
        godRayStrength: (0.08 + trans * 0.12) * rigGain,
        godRayColor: 0xaad0f5,
        godRayDecay: 0.94,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
      disposables.length = 0;
    },
  };
}
