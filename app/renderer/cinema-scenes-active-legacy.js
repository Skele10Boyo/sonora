// Sonora Cinema 3D — Active Legacy Showcase Builders (Split from Batch 3–6)
// Hosts the 6 active legacy scene builders without pulling archived atmosphere-sky/scene code:
//   1. buildCernLhcScene          (from cinema-scenes-batch3.js)
//   2. buildFerrofluidCrownScene  (from cinema-scenes-batch4.js)
//   3. buildTeslaPlasmaScene      (from cinema-scenes-batch4.js)
//   4. buildInfinityMirrorScene   (from cinema-scenes-batch5.js)
//   5. buildKineticChandelierScene (from cinema-scenes-batch5.js)
//   6. buildQuantumBlochScene     (from cinema-scenes-batch6.js)
// Zero circular imports: depends ONLY on leaf renderer modules.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SCALE_TIERS } from './audio-ballistics.js';
import { createPlanarReflection, createWetSurfaceMaterial, REFLECTION_EXCLUDE_LAYER } from './planar-reflection.js';
import { createVolumetricStrataLayer } from './volumetric-strata.js';
import { NavierStokesSolver } from './fluid-solver.js';

// Reusable zero-GC scratch objects (used by buildQuantumBlochScene)
const _vecA = new THREE.Vector3();
const _upY = new THREE.Vector3(0, 1, 0);
const _quatA = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _scaleV = new THREE.Vector3();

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

/**
 * Merges static (or vertex-shader-animated) PBR meshes and InstancedMeshes with distinct
 * (color, roughness, metalness) — and optional per-vertex map/normalScale/roughnessMap/
 * clearcoat/envMapIntensity overrides — into a single draw call using Three.js 0.188.0 chunks.
 */
function mergeMultiFinishPbrObjects(parent, entries, baseMatOpts = {}, track = (x) => x) {
  const {
    usePhysical = false,
    map = null,
    normalMap = null,
    normalScale = 0.24,
    roughnessMap = null,
    envMapIntensity = 1.0,
    clearcoat = 0.0,
    clearcoatRoughness = 0.24,
    perVertexExtras = false,
    perVertexEnv = false,
    extraUniforms = null,
    vertexDefs = '',
    beginNormalExtra = '',
    beginVertexExtra = '',
    customProgramCacheKey = 'legacy-multi-pbr-v1',
  } = baseMatOpts;

  parent.updateWorldMatrix(true, true);
  const invParent = parent.matrixWorld.clone().invert();
  const relMat = new THREE.Matrix4();
  const instMat = new THREE.Matrix4();
  const baseCol = new THREE.Color();
  const instCol = new THREE.Color();
  const finalCol = new THREE.Color();
  const tempGeos = [];
  const toRemove = new Set();
  const safeBaseNormalScale = Math.max(1e-4, Math.abs(normalScale) || 1);

  for (const entry of entries) {
    const obj = entry.mesh || entry;
    if (!obj || !obj.geometry) continue;
    obj.updateWorldMatrix(true, false);

    const srcMat = obj.material;
    if (entry.color !== undefined && entry.color !== null) baseCol.set(entry.color);
    else if (srcMat?.color) baseCol.copy(srcMat.color);
    else baseCol.setRGB(1, 1, 1);

    const roughVal = entry.roughness ?? srcMat?.roughness ?? 0.5;
    const metalVal = entry.metalness ?? srcMat?.metalness ?? 0.0;
    const customFloatAttrs = {
      aPbrParams: [roughVal, metalVal],
    };

    if (perVertexExtras) {
      const useMapVal = entry.useMap ?? (map && srcMat?.map ? 1.0 : 0.0);
      const nsMulVal = entry.normalScaleMul ?? (
        normalMap && srcMat?.normalMap
          ? ((srcMat.normalScale?.x ?? normalScale) / safeBaseNormalScale)
          : 0.0
      );
      const useRoughMapVal = entry.useRoughnessMap ?? (roughnessMap && srcMat?.roughnessMap ? 1.0 : 0.0);
      const clearcoatVal = entry.clearcoat ?? srcMat?.clearcoat ?? 0.0;
      customFloatAttrs.aPbrExtra = [useMapVal, nsMulVal, useRoughMapVal, clearcoatVal];
    }

    if (perVertexEnv) {
      const envMulVal = entry.envMapMul ?? srcMat?.envMapIntensity ?? 1.0;
      customFloatAttrs.aEnvMul = [envMulVal];
    }

    if (entry.attrs) {
      Object.assign(customFloatAttrs, entry.attrs);
    }

    if (obj.isInstancedMesh) {
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, instMat);
        relMat.copy(invParent).multiply(obj.matrixWorld).multiply(instMat);
        if (obj.instanceColor) {
          obj.getColorAt(i, instCol);
          finalCol.copy(baseCol).multiply(instCol);
        } else {
          finalCol.copy(baseCol);
        }
        const g = normalizeLegacyGeometry(obj.geometry, relMat, {
          color: finalCol,
          customFloatAttrs,
        });
        if (g) tempGeos.push(g);
      }
    } else {
      relMat.copy(invParent).multiply(obj.matrixWorld);
      const g = normalizeLegacyGeometry(obj.geometry, relMat, {
        color: baseCol,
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
    throw new Error('mergeMultiFinishPbrObjects: mergeGeometries returned null');
  }
  merged.computeBoundingSphere();
  track(merged);

  for (const obj of toRemove) {
    if (obj.parent) obj.parent.remove(obj);
    if (obj.isInstancedMesh) obj.dispose?.();
  }

  const matOpts = {
    color: 0xffffff,
    vertexColors: true,
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity,
    ...(map ? { map } : {}),
    ...(normalMap ? { normalMap, normalScale: new THREE.Vector2(normalScale, normalScale) } : {}),
    ...(roughnessMap ? { roughnessMap } : {}),
    ...(usePhysical ? { clearcoat, clearcoatRoughness } : {}),
  };
  const mat = usePhysical
    ? new THREE.MeshPhysicalMaterial(matOpts)
    : new THREE.MeshStandardMaterial(matOpts);

  const uniforms = extraUniforms ? { ...extraUniforms } : null;
  if (uniforms) mat.userData.pbrUniforms = uniforms;

  const cacheFlags = [
    customProgramCacheKey,
    usePhysical ? 'phys' : 'std',
    map ? 'm1' : 'm0',
    normalMap ? 'n1' : 'n0',
    roughnessMap ? 'r1' : 'r0',
    perVertexExtras ? 'ex1' : 'ex0',
    perVertexEnv ? 'ev1' : 'ev0',
    clearcoat > 0 ? 'cc1' : 'cc0',
  ].join('-');
  mat.customProgramCacheKey = () => cacheFlags;

  mat.onBeforeCompile = (shader) => {
    if (uniforms) Object.assign(shader.uniforms, uniforms);

    const vDecls = [
      'attribute vec2 aPbrParams;',
      'varying vec2 vPbrParams;',
      perVertexExtras ? 'attribute vec4 aPbrExtra;\nvarying vec4 vPbrExtra;' : '',
      perVertexEnv ? 'attribute float aEnvMul;\nvarying float vEnvMul;' : '',
      vertexDefs,
    ].filter(Boolean).join('\n');

    const vAssigns = [
      'vPbrParams = aPbrParams;',
      perVertexExtras ? 'vPbrExtra = aPbrExtra;' : '',
      perVertexEnv ? 'vEnvMul = aEnvMul;' : '',
      beginVertexExtra,
    ].filter(Boolean).join('\n');

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vDecls}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vAssigns}`);

    if (beginNormalExtra) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>\n${beginNormalExtra}`
      );
    }

    const fDecls = [
      'varying vec2 vPbrParams;',
      perVertexExtras ? 'varying vec4 vPbrExtra;' : '',
      perVertexEnv ? 'varying float vEnvMul;' : '',
    ].filter(Boolean).join('\n');

    let fs = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${fDecls}`)
      .replace(
        '#include <roughnessmap_fragment>',
        perVertexExtras && roughnessMap
          ? `float roughnessFactor = clamp( vPbrParams.x, 0.04, 1.0 );
#ifdef USE_ROUGHNESSMAP
  vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
  roughnessFactor *= mix( 1.0, texelRoughness.g, vPbrExtra.z );
#endif`
          : 'float roughnessFactor = clamp( vPbrParams.x, 0.04, 1.0 );'
      )
      .replace(
        '#include <metalnessmap_fragment>',
        'float metalnessFactor = clamp( vPbrParams.y, 0.0, 1.0 );'
      );

    if (perVertexExtras && map) {
      fs = fs.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  #ifdef DECODE_VIDEO_TEXTURE
    sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
  #endif
  diffuseColor *= mix( vec4( 1.0 ), sampledDiffuseColor, vPbrExtra.x );
#endif`
      );
    }

    if (perVertexExtras && normalMap) {
      fs = fs.replace(
        '#include <normal_fragment_maps>',
        `#ifdef USE_NORMALMAP_OBJECTSPACE
  normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
  #ifdef FLIP_SIDED
    normal = - normal;
  #endif
  #ifdef DOUBLE_SIDED
    normal = normal * faceDirection;
  #endif
  normal = normalize( normalMatrix * normal );
#elif defined( USE_NORMALMAP_TANGENTSPACE )
  vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
  #if defined( USE_PACKED_NORMALMAP )
    mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
  #endif
  mapN.xy *= normalScale * vPbrExtra.y;
  normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
  normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`
      );
    }

    if (perVertexExtras && usePhysical && clearcoat > 0) {
      fs = fs.replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  material.clearcoat = saturate( vPbrExtra.w );
#endif`
      );
    }

    if (perVertexEnv && THREE.ShaderChunk.lights_fragment_maps) {
      const patchedEnvChunk = THREE.ShaderChunk.lights_fragment_maps
        .replace(
          'irradiance += getIBLIrradiance( geometryNormal );',
          'irradiance += getIBLIrradiance( geometryNormal ) * vEnvMul;'
        )
        .replace(
          'radiance += iblRadiance;',
          'radiance += iblRadiance * vEnvMul;'
        )
        .replace(
          'clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );',
          'clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) * vEnvMul;'
        );
      fs = fs.replace('#include <lights_fragment_maps>', patchedEnvChunk);
    }

    shader.fragmentShader = fs;
  };

  track(mat);
  const mesh = new THREE.Mesh(merged, mat);
  parent.add(mesh);
  return mesh;
}

// ============================================================================
// PURE LOCAL PHYSICS & FRAMING HELPERS (NO IMPORTS FROM batch3/4/5/6.js)
// ============================================================================

/**
 * Exact relativistic Lorentz-force helical trajectory in an axial magnetic field B_z.
 * Guaranteed to start at (0, 0, 0) when s = 0, curling clockwise or counter-clockwise by charge sign.
 */
function computeLorentzHelixPoint(s, {
  radius = 2.2,
  charge = 1,
  phi0 = 0,
  vz = 3.2,
} = {}) {
  const q = charge >= 0 ? 1 : -1;
  const safeR = Math.max(0.2, Number(radius) || 2.2);
  const t = Number(s) || 0;
  return {
    x: safeR * (Math.cos(q * t + phi0) - Math.cos(phi0)),
    y: safeR * (Math.sin(q * t + phi0) - Math.sin(phi0)),
    z: vz * t,
  };
}

/**
 * Responsive aspect-locked camera framing helper across 4:3 (1.333), 16:9 (1.778), and 32:9 (3.556).
 */
function computeBatch3CameraFraming(aspect = 16 / 9, {
  heroHalfWidth = 6.5,
  heroHalfHeight = 3.8,
  vFovDeg = 46,
  minDist = 8.0,
  maxDist = 36.0,
} = {}) {
  const safeAspect = Math.max(0.85, Math.min(4.2, Number(aspect) || 16 / 9));
  const halfFovRad = ((vFovDeg * 0.5) * Math.PI) / 180;
  const tanV = Math.tan(halfFovRad);
  const tanH = tanV * safeAspect;
  const distH = heroHalfHeight / tanV;
  const distW = heroHalfWidth / tanH;
  const distance = Math.max(minDist, Math.min(maxDist, Math.max(distH, distW)));
  const wideFactor = Math.max(0, Math.min(1, (safeAspect - 1.33) / 2.2));
  return {
    distance,
    aspect: safeAspect,
    wideFactor,
    visibleHalfWidth: distance * tanH,
    visibleHalfHeight: distance * tanV,
  };
}

/**
 * Analytical Rosensweig normal-field magnetic instability height profile for ferrofluid crown.
 * Produces hexagonal/radial spiky cusps above critical magnetic flux B_crit, decaying smoothly at dish rim.
 */
function computeRosensweigHeight(x, z, time = 0, fieldStrength = 1.0, spikeRings = 7) {
  const r = Math.hypot(x, z);
  const env = Math.exp(-r * r * 0.24);
  const bExcess = Math.max(0, fieldStrength - 0.18);
  const theta = Math.atan2(z, x);

  // Hexagonal 3-wave Rosensweig lattice + radial standing crown harmonic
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

/**
 * Responsive 4:3 -> 16:9 -> 32:9 ultrawide camera framing helper.
 * Guarantees hero subject never clips horizontally on 4:3 and fills ultrawide cleanly without distortion.
 */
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
 * Coupled cylindrical wave-equation kinematics for the 256-pendant Kinetic LED Chandelier.
 * Combines radial standing/traveling Bessel-like swells with helical spiral waves.
 */
function computeKineticChandelierHeight(ringNorm = 0.5, angle = 0, time = 0, bandEnergy = 0.5, flux = 0.2) {
  const rn = Math.max(0, Math.min(1, Number(ringNorm) || 0));
  const a = Number(angle) || 0;
  const t = Number(time) || 0;
  const e = Math.max(0, Math.min(2, Number(bandEnergy) || 0));
  const f = Math.max(0, Math.min(2, Number(flux) || 0));

  const radialPhase = rn * 5.8 - t * 1.45;
  const radialWave = Math.cos(radialPhase) * Math.exp(-rn * 0.45);
  const helicalWave = Math.sin(a * 3.0 - rn * 3.2 - t * 0.95) * (0.35 + rn * 0.55);
  const domeLift = (1.0 - rn * rn) * (0.28 + e * 0.58);

  const yOffset = (0.45 + e * 0.62) * radialWave + (0.26 + f * 0.34) * helicalWave + domeLift;
  const velocityHint = -Math.sin(radialPhase) * 1.45 - Math.cos(a * 3.0 - rn * 3.2 - t * 0.95) * 0.95;
  const filamentGlow = Math.max(0.18, Math.min(2.4, 0.55 + e * 0.92 + Math.max(0, radialWave) * 0.38 + f * 0.25));

  return {
    yOffset,
    velocityHint,
    filamentGlow,
  };
}

/**
 * Responsive 4:3 -> 16:9 -> 32:9 ultrawide architectural camera framing helper.
 * Guarantees hero subjects never clip horizontally on 4:3 while filling 32:9 ultrawide majestically.
 */
function computeBatch5CameraFraming(aspect = 16 / 9, {
  heroHalfWidth = 6.8,
  heroHalfHeight = 4.2,
  vFovDeg = 46,
  minDist = 9.0,
  maxDist = 26.0,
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
  };
}

/**
 * Two-level quantum spinor Bloch Sphere state |psi> = cos(theta/2)|0> + e^{i phi} sin(theta/2)|1>.
 * Strictly conserves unit probability |alpha|^2 + |beta|^2 === 1 and returns Cartesian Bloch vector.
 */
function computeBlochSpinorState(theta = Math.PI * 0.35, phi = 0, time = 0, rabiDrive = 0.4) {
  const drive = Math.max(0, Math.min(2, Number(rabiDrive) || 0));
  const t = Number(time) || 0;
  const th = Math.max(0.02, Math.min(Math.PI - 0.02, (Number(theta) || 0) + Math.sin(t * 0.72) * (0.28 + drive * 0.32)));
  const ph = (Number(phi) || 0) + t * (0.85 + drive * 0.65);

  const cosHalf = Math.cos(th * 0.5);
  const sinHalf = Math.sin(th * 0.5);
  const prob0 = cosHalf * cosHalf;
  const prob1 = sinHalf * sinHalf;

  const sinTh = Math.sin(th);
  const bx = sinTh * Math.cos(ph);
  const by = Math.cos(th);
  const bz = sinTh * Math.sin(ph);
  const coherence = Math.min(1.0, 2.0 * Math.sqrt(Math.max(0, prob0 * prob1)));

  return {
    theta: th,
    phi: ph,
    prob0,
    prob1,
    coherence,
    blochVector: { x: bx, y: by, z: bz },
  };
}

/**
 * Aspect-adaptive 4:3..32:9 camera framing helper ensuring hero landmarks and pedestals stay uncropped.
 */
function computeBatch6CameraFraming(aspect = 16 / 9, {
  heroHalfWidth = 7.5,
  heroHalfHeight = 4.6,
  vFovDeg = 46,
  minDist = 10.5,
  maxDist = 25.0,
} = {}) {
  const safeAspect = Math.max(0.8, Math.min(4.2, Number(aspect) || 16 / 9));
  const halfVFov = ((Number(vFovDeg) || 46) * Math.PI) / 360;
  const tanV = Math.tan(halfVFov);
  const tanH = tanV * safeAspect;
  const distV = heroHalfHeight / Math.max(0.15, tanV);
  const distH = heroHalfWidth / Math.max(0.15, tanH);
  const rawDist = Math.max(distV, distH) * 1.14;
  const distance = Math.max(minDist, Math.min(maxDist, rawDist));
  return {
    distance,
    aspect: safeAspect,
    fitsHorizontal: distH <= distance,
    fitsVertical: distV <= distance,
  };
}

// ============================================================================
// 5. CERN LHC COLLISION (`cin3d-cern-lhc`, Tier 1 Architectural Megastructure)
// ============================================================================
export function buildCernLhcScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const rand = mulberry32(314159);
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x04070c);
  scene.fog = new THREE.FogExp2(0x060b14, 0.0155);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Lighting Rig (8500K superconducting cobalt/cyan + 3400K copper/collision amber) ---
  const hemiLight = new THREE.HemisphereLight(0x5a92ce, 0x0d141e, 1.05);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xa8d4ff, 1.55);
  keyLight.position.set(-10, 16, 14);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x3898ff, 1.25);
  rimLight.position.set(12, 8, -14);
  scene.add(rimLight);

  const vertexLight = new THREE.PointLight(0xffb852, 22.0, 26.0, 1.45);
  vertexLight.position.set(0, 0.3, -1.5);
  scene.add(vertexLight);

  const cherenkovLight = new THREE.PointLight(0x38d4ff, 14.0, 24.0, 1.5);
  cherenkovLight.position.set(0, 1.2, 2.0);
  scene.add(cherenkovLight);

  // --- Shared Module 1: Planar Reflection Polished Epoxy Cavern Floor (`y = -6.6`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: -6.6,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  const floorMatPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'glacial-water',
    rippleIntensity: 0.06,
    reflectStrength: 0.78,
    roughnessScale: 0.16,
    distortion: 0.006,
    baseColor: new THREE.Color(0x090e16),
    fogColor: new THREE.Color(0x060b14),
    fogDensity: 0.0155,
    accentLightPos: new THREE.Vector3(0, 0.3, -1.5),
    accentLightColor: new THREE.Color(0xff9c38),
    secondLightColor: new THREE.Color(0x38d4ff),
  });
  track(floorMatPack.material);

  const floorGeo = track(new THREE.PlaneGeometry(66, 68));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMesh = new THREE.Mesh(floorGeo, floorMatPack.material);
  floorMesh.position.set(0, -6.6, -6);
  scene.add(floorMesh);

  // --- Industrial PBR Materials ---
  const titaniumMat = track(new THREE.MeshStandardMaterial({
    color: 0x425062,
    map: library.cyberFacade.map,
    normalMap: library.cyberFacade.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.32,
    metalness: 0.84,
    envMapIntensity: 1.25,
  }));
  const gunmetalMat = track(new THREE.MeshStandardMaterial({
    color: 0x1e2632,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughness: 0.42,
    metalness: 0.76,
  }));
  const copperCoilMat = track(new THREE.MeshStandardMaterial({
    color: 0xc26a2e,
    normalMap: library.cyberFacade.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.26,
    metalness: 0.90,
    envMapIntensity: 1.3,
  }));
  const cobaltCryoMat = track(new THREE.MeshStandardMaterial({
    color: 0x1d4b82,
    roughness: 0.30,
    metalness: 0.68,
  }));

  // --- Vaulted Cavern Structural Ribs ---
  const ribGeo = track(new THREE.TorusGeometry(15.2, 0.52, 10, 36, Math.PI * 1.18));
  const ribCount = 12;
  const ribMesh = new THREE.InstancedMesh(ribGeo, gunmetalMat, ribCount);
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3();
  const _e = new THREE.Euler();
  for (let i = 0; i < ribCount; i++) {
    _e.set(0, 0, -Math.PI * 0.09);
    _q.setFromEuler(_e);
    _v.set(0, -1.6, 12.0 - i * 4.4);
    _s.set(1.15, 0.92, 1.0);
    _m.compose(_v, _q, _s);
    ribMesh.setMatrixAt(i, _m);
  }
  ribMesh.instanceMatrix.needsUpdate = true;
  scene.add(ribMesh);

  // --- 12-Part Cutaway Superconducting Collider Barrel (ATLAS/CMS Megastructure) ---
  const colliderGroup = new THREE.Group();
  colliderGroup.position.set(0, 0.45, -1.8);
  scene.add(colliderGroup);

  const staticTitaniumParts = [];
  const staticCopperParts = [];
  const staticCobaltParts = [];
  const staticGunmetalParts = [ribMesh];

  const outerRingGeo = track(new THREE.TorusGeometry(6.2, 0.62, 16, 48));
  const rearEndcap = new THREE.Mesh(outerRingGeo, cobaltCryoMat);
  rearEndcap.position.z = -5.6;
  const midRing = new THREE.Mesh(outerRingGeo, titaniumMat);
  midRing.position.z = -2.2;
  const frontCutawayRing = new THREE.Mesh(track(new THREE.TorusGeometry(6.2, 0.56, 16, 40, Math.PI * 1.55)), cobaltCryoMat);
  frontCutawayRing.rotation.z = Math.PI * 0.42;
  frontCutawayRing.position.z = 2.4;
  colliderGroup.add(rearEndcap, midRing, frontCutawayRing);
  staticCobaltParts.push(rearEndcap, frontCutawayRing);
  staticTitaniumParts.push(midRing);

  const coilCasings = new THREE.Group();
  const coilGeo = track(new THREE.BoxGeometry(0.68, 2.35, 9.4));
  const copperWindGeo = track(new THREE.BoxGeometry(0.78, 1.65, 8.6));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    if (i === 0) continue;
    const cg = new THREE.Group();
    cg.rotation.z = a;
    const casing = new THREE.Mesh(coilGeo, titaniumMat);
    casing.position.y = 5.55;
    const winding = new THREE.Mesh(copperWindGeo, copperCoilMat);
    winding.position.y = 5.42;
    cg.add(casing, winding);
    coilCasings.add(cg);
    staticTitaniumParts.push(casing);
    staticCopperParts.push(winding);
  }
  colliderGroup.add(coilCasings);

  const beamPipe = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.24, 24.0, 20)), titaniumMat);
  beamPipe.rotation.x = Math.PI * 0.5;
  colliderGroup.add(beamPipe);
  staticTitaniumParts.push(beamPipe);

  const beamCoreGeo = new THREE.CylinderGeometry(0.11, 0.11, 22.0, 12, 1, true);
  beamCoreGeo.rotateX(Math.PI * 0.5);

  // 12. 32-Sector Diegetic ECAL / HCAL Calorimeter EQ Ring (Calibrated luminance — ZERO whiteout!)
  const SECTOR_COUNT = 32;
  const wedgeGeo = track(new THREE.BoxGeometry(0.56, 0.95, 3.6));
  const aSectorIdx = new Float32Array(SECTOR_COUNT);
  for (let i = 0; i < SECTOR_COUNT; i++) aSectorIdx[i] = i / SECTOR_COUNT;
  wedgeGeo.setAttribute('aSectorIdx', new THREE.InstancedBufferAttribute(aSectorIdx, 1));

  const fallbackSpecData = new Uint8Array(64 * 4);
  for (let i = 0; i < 64; i++) {
    const v = Math.round((0.35 + 0.35 * Math.sin(i * 0.25)) * 255);
    fallbackSpecData[i * 4] = v;
    fallbackSpecData[i * 4 + 1] = v;
    fallbackSpecData[i * 4 + 2] = v;
    fallbackSpecData[i * 4 + 3] = 255;
  }
  const fallbackSpecTex = track(new THREE.DataTexture(fallbackSpecData, 64, 1, THREE.RGBAFormat));
  fallbackSpecTex.needsUpdate = true;

  const calMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uAudioSpectrumTex: { value: fallbackSpecTex },
      uSpectrumHead: { value: 0.0 },
      uTime: { value: 0 },
      uEnergy: { value: 0.35 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      attribute float aSectorIdx;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uSpectrumHead;
      uniform float uTime;

      varying vec2 vUv;
      varying float vSpec;
      varying float vSector;

      void main() {
        vUv = uv;
        vSector = aSectorIdx;
        // Symmetrically map frequency bins around the calorimeter ring for balanced architectural dynamics
        float symBin = abs(aSectorIdx * 2.0 - 1.0);
        float binU = clamp(0.04 + symBin * 0.78, 0.01, 0.99);
        float fftVal = texture2D(uAudioSpectrumTex, vec2(binU, uSpectrumHead)).r;
        float idleScan = 0.14 + 0.10 * sin(aSectorIdx * 12.566 - uTime * 2.4);
        float energy = clamp(max(fftVal, idleScan), 0.0, 1.0);
        vSpec = energy;

        vec3 p = position;
        p.y *= (0.76 + energy * 0.88);
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec2 vUv;
      varying float vSpec;
      varying float vSector;

      void main() {
        // Crisp etched crystal-calorimeter cell borders via fwidth
        vec2 gridUv = vec2(vUv.x * 2.0, vUv.y * 6.0);
        vec2 g = abs(fract(gridUv - 0.5) - 0.5) / max(vec2(0.001), fwidth(gridUv));
        float border = 1.0 - smoothstep(0.60, 1.55, min(g.x, g.y));

        // Disciplined HDR range: deep cobalt-steel body -> crisp Cherenkov cyan -> selective gold peaks (> 0.78)
        vec3 baseMetal = vec3(0.04, 0.08, 0.14);
        vec3 cherenkov = mix(vec3(0.10, 0.44, 0.82), vec3(0.18, 0.68, 0.96), uCentroid);
        vec3 amberPeak = vec3(1.18, 0.58, 0.16);

        float peakMix = smoothstep(0.62, 0.95, vSpec);
        vec3 glowCol = mix(cherenkov, amberPeak, peakMix);
        vec3 col = mix(baseMetal, glowCol * (0.36 + vSpec * 0.62), 0.25 + vSpec * 0.75);
        col += mix(vec3(0.24, 0.62, 0.88), vec3(1.25, 0.76, 0.28), peakMix) * border * (0.24 + vSpec * 0.48);

        gl_FragColor = vec4(col * uRigGain, 1.0);
      }
    `,
  }));

  const calMesh = new THREE.InstancedMesh(wedgeGeo, calMat, SECTOR_COUNT);
  for (let i = 0; i < SECTOR_COUNT; i++) {
    const a = (i / SECTOR_COUNT) * Math.PI * 2;
    const rad = 3.42;
    _e.set(0, 0, a - Math.PI * 0.5);
    _q.setFromEuler(_e);
    _v.set(Math.cos(a) * rad, Math.sin(a) * rad, -0.4);
    _s.set(1, 1, 1);
    _m.compose(_v, _q, _s);
    calMesh.setMatrixAt(i, _m);
  }
  calMesh.instanceMatrix.needsUpdate = true;
  colliderGroup.add(calMesh);

  // --- Curved Relativistic Lorentz-Force Helical Particle Tracks ---
  const helixPos = [];
  const helixUv = [];
  const helixColor = [];
  const helixIndices = [];
  let hVertOffset = 0;

  const trackSpeciesColors = [
    [1.32, 0.78, 0.24], // Muon gold
    [0.24, 0.84, 1.25], // Pion Cherenkov cyan
    [0.78, 0.44, 1.22], // Electron violet
  ];

  for (let tIdx = 0; tIdx < 36; tIdx++) {
    const charge = tIdx % 2 === 0 ? 1 : -1;
    const radius = 0.85 + rand() * 2.45;
    const phi0 = (tIdx / 36) * Math.PI * 2 + (rand() - 0.5) * 0.25;
    const vz = (rand() - 0.5) * 3.6;
    const maxS = 1.6 + rand() * 2.6;
    const pts = [];
    for (let k = 0; k <= 22; k++) {
      const s = (k / 22) * maxS;
      const pt = computeLorentzHelixPoint(s, { radius, charge, phi0, vz });
      pts.push(new THREE.Vector3(pt.x, pt.y, pt.z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tGeo = new THREE.TubeGeometry(curve, 24, 0.026 + (tIdx % 3) * 0.008, 6, false);
    const pAttr = tGeo.attributes.position;
    const uAttr = tGeo.attributes.uv;
    const tc = trackSpeciesColors[tIdx % trackSpeciesColors.length];
    for (let i = 0; i < pAttr.count; i++) {
      helixPos.push(pAttr.getX(i), pAttr.getY(i), pAttr.getZ(i));
      helixUv.push(uAttr.getX(i), tIdx / 36);
      helixColor.push(tc[0], tc[1], tc[2]);
    }
    const idx = tGeo.index;
    for (let i = 0; i < idx.count; i++) {
      helixIndices.push(idx.getX(i) + hVertOffset);
    }
    hVertOffset += pAttr.count;
    tGeo.dispose();
  }

  const helixSrcGeo = new THREE.BufferGeometry();
  helixSrcGeo.setAttribute('position', new THREE.Float32BufferAttribute(helixPos, 3));
  helixSrcGeo.setAttribute('uv', new THREE.Float32BufferAttribute(helixUv, 2));
  helixSrcGeo.setAttribute('aTrackCol', new THREE.Float32BufferAttribute(helixColor, 3));
  helixSrcGeo.setIndex(helixIndices);

  const beamNormGeo = normalizeLegacyGeometry(beamCoreGeo, null, {
    customFloatAttrs: { aTrackCol: [0, 0, 0], aIsHelix: [0.0] },
  });
  const helixNormGeo = normalizeLegacyGeometry(helixSrcGeo, null, {
    customFloatAttrs: { aIsHelix: [1.0] },
    preserveAttrs: ['aTrackCol'],
  });
  beamCoreGeo.dispose();
  helixSrcGeo.dispose();
  const beamHelixGeo = track(mergeGeometries([beamNormGeo, helixNormGeo], false));
  beamNormGeo.dispose();
  helixNormGeo.dispose();
  if (!beamHelixGeo) {
    throw new Error('buildCernLhcScene: mergeGeometries returned null for beamHelixGeo');
  }

  const beamHelixMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uFlux: { value: 0.1 },
      uBeamEnergy: { value: 0.45 },
      uHelixEnergy: { value: 0.4 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      attribute vec3 aTrackCol;
      attribute float aIsHelix;
      varying vec2 vUv;
      varying vec3 vCol;
      varying float vIsHelix;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vCol = aTrackCol;
        vIsHelix = aIsHelix;
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uFlux;
      uniform float uBeamEnergy;
      uniform float uHelixEnergy;
      uniform float uRigGain;
      varying vec2 vUv;
      varying vec3 vCol;
      varying float vIsHelix;
      varying vec3 vLocalPos;

      void main() {
        float cavity = smoothstep(0.35, 1.35, length(vLocalPos));
        if (vIsHelix < 0.5) {
          float pulseA = pow(max(1e-5, sin((vUv.y * 10.0 - uTime * 7.5) * 3.14159)), 8.0);
          float pulseB = pow(max(1e-5, sin((vUv.y * 10.0 + uTime * 7.5) * 3.14159)), 8.0);
          vec3 col = vec3(0.36, 0.82, 1.25) * pulseA + vec3(1.35, 0.78, 0.30) * pulseB;
          float a = clamp((pulseA + pulseB) * (0.52 + uBeamEnergy * 0.52), 0.0, 1.0) * (0.28 + 0.72 * cavity);
          gl_FragColor = vec4(clamp(col * a, vec3(0.0), vec3(2.8)), a);
          return;
        }
        float head = fract(uTime * 0.72 + vUv.y * 3.7);
        float d = vUv.x - head;
        float trail = smoothstep(-0.48, 0.0, d) * (1.0 - smoothstep(0.0, 0.04, d));
        float baseTrack = (1.0 - vUv.x) * (0.22 + uHelixEnergy * 0.34);
        float a = clamp((baseTrack + trail * (0.85 + uFlux * 0.72)) * uRigGain, 0.0, 1.15) * cavity;
        gl_FragColor = vec4(clamp(vCol * a, vec3(0.0), vec3(2.8)), min(1.0, a));
      }
    `,
  }));
  const beamHelixMesh = new THREE.Mesh(beamHelixGeo, beamHelixMat);
  beamHelixMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  colliderGroup.add(beamHelixMesh);

  // --- HDR Collision Vertex Plasma Core (spherical shell so World Normals stay clean!) ---
  const vertexCoreGeo = track(new THREE.SphereGeometry(0.95, 20, 16));
  const vertexCoreMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uSub: { value: 0.35 },
      uFlux: { value: 0.15 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uSub;
      uniform float uFlux;
      uniform float uRigGain;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        float ndv = max(1e-5, abs(dot(normalize(vNormal), normalize(cameraPosition - vWorldPos))));
        float core = pow(ndv, 5.5);
        float halo = pow(ndv, 1.8) * 0.42;
        float burst = 0.65 + uSub * 0.45 + uFlux * 0.40;
        vec3 col = mix(vec3(0.24, 0.72, 1.12), vec3(1.52, 1.08, 0.48), pow(ndv, 2.2));
        float a = clamp((core * 1.15 + halo) * burst * uRigGain, 0.0, 1.65);
        gl_FragColor = vec4(clamp(col * a, vec3(0.0), vec3(2.8)), min(1.0, a));
      }
    `,
  }));
  colliderGroup.add(new THREE.Mesh(vertexCoreGeo, vertexCoreMat));

  // --- 25,000 GPU Collision Shower Sparks ---
  const SPARK_COUNT = 25000;
  const sSeed = new Float32Array(SPARK_COUNT * 4);
  const sType = new Float32Array(SPARK_COUNT * 2);
  for (let i = 0; i < SPARK_COUNT; i++) {
    sSeed[i * 4] = 0.75 + rand() * 3.4;
    sSeed[i * 4 + 1] = rand() * Math.PI * 2;
    sSeed[i * 4 + 2] = (rand() - 0.5) * 4.8;
    sSeed[i * 4 + 3] = rand();
    sType[i * 2] = i % 2 === 0 ? 1.0 : -1.0;
    sType[i * 2 + 1] = rand();
  }
  const sparkGeo = track(new THREE.BufferGeometry());
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARK_COUNT * 3), 3));
  sparkGeo.setAttribute('aSeed', new THREE.BufferAttribute(sSeed, 4));
  sparkGeo.setAttribute('aType', new THREE.BufferAttribute(sType, 2));

  const sparkMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1.0 },
      uFlux: { value: 0.1 },
      uEnergy: { value: 0.4 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      attribute vec4 aSeed;
      attribute vec2 aType;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uFlux;
      uniform float uEnergy;
      varying float vLife;
      varying float vSpecies;
      varying vec3 vLocalPos;

      void main() {
        float life = fract(aSeed.w + uTime * (0.42 + uEnergy * 0.35 + aType.y * 0.25));
        vLife = life;
        vSpecies = aType.y;

        float s = life * 2.4;
        float r = aSeed.x;
        float q = aType.x;
        float phi0 = aSeed.y;
        vec3 p = vec3(
          r * (cos(q * s + phi0) - cos(phi0)),
          r * (sin(q * s + phi0) - sin(phi0)),
          aSeed.z * life
        );
        vLocalPos = p;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.5, -mvPos.z);
        gl_PointSize = clamp(((1.05 + uFlux * 0.65) * 14.0 * uPixelRatio) / dist, 1.05, 4.5);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uRigGain;
      varying float vLife;
      varying float vSpecies;
      varying vec3 vLocalPos;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float glow = exp(-r2 * 24.0);
        float cavity = smoothstep(0.35, 1.35, length(vLocalPos));
        float fade = smoothstep(0.0, 0.08, vLife) * pow(max(1e-5, 1.0 - vLife), 1.35);
        vec3 col = mix(vec3(0.28, 0.80, 1.25), vec3(1.32, 0.78, 0.28), step(0.55, vSpecies));
        float a = glow * fade * 0.44 * cavity * uRigGain;
        gl_FragColor = vec4(clamp(col * a, vec3(0.0), vec3(2.8)), min(1.0, a));
      }
    `,
  }));
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.layers.set(REFLECTION_EXCLUDE_LAYER);
  colliderGroup.add(sparkPoints);

  // --- Shared Module 2: Cryogenic Liquid-Helium Mist (`volumetric-strata.js`, exact [x,y,z] arrays!) ---
  const cryoMist = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, -4.4, -3.5],
    size: [36, 4.2, 26],
    density: 0.26,
    steps: 18,
    sunDir: [0, 1, 0.2],
    primaryColor: 0x164882,
    secondaryColor: 0x38d4ff,
    accentColor: 0xff9c38,
    opacity: 0.30,
    additive: false,
  }));
  cryoMist.mesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(cryoMist.mesh);

  // --- Foreground Gantry Catwalk & Diegetic LHC Diagnostics Console with Live `CrtBeamEngine` ---
  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(0, -4.15, 6.2);
  scene.add(gantryGroup);

  const catwalkDeck = new THREE.Mesh(track(new THREE.BoxGeometry(24.0, 0.24, 2.4)), gunmetalMat);
  catwalkDeck.position.set(0, -0.45, 0);
  const railBar = new THREE.Mesh(track(new THREE.BoxGeometry(24.0, 0.075, 0.075)), titaniumMat);
  railBar.position.set(0, 0.65, -1.1);
  gantryGroup.add(catwalkDeck, railBar);
  staticGunmetalParts.push(catwalkDeck);
  staticTitaniumParts.push(railBar);

  // Batch all static collider coils, rings, beam pipe, cavern ribs (ribMesh), and gantry members into 1 multi-finish PBR draw
  const staticDetectorBatch = mergeMultiFinishPbrObjects(
    colliderGroup,
    [
      ...staticTitaniumParts.map((mesh) => ({ mesh })),
      ...staticCopperParts.map((mesh) => ({ mesh })),
      ...staticCobaltParts.map((mesh) => ({ mesh })),
      ...staticGunmetalParts.map((mesh) => ({ mesh })),
    ],
    {
      usePhysical: false,
      map: library.cyberFacade.map,
      normalMap: library.cyberFacade.normalMap,
      normalScale: 0.32,
      envMapIntensity: 1.0,
      perVertexExtras: true,
      perVertexEnv: true,
      customProgramCacheKey: 'cern-lhc-detector-pbr-v1',
    },
    track
  );
  staticDetectorBatch?.layers.set(REFLECTION_EXCLUDE_LAYER);

  const lookTarget = new THREE.Vector3(0.0, -0.55, -1.8);

  return {
    id: 'cern-lhc',
    scaleTier: SCALE_TIERS.TIER_1_MACRO,
    vFovDeg: 46,
    exposure: 0.90,
    cameraConfig: { fov: 46, near: 0.2, far: 420, minDist: 12.0, maxDist: 22.0, baseDist: 16.5 },
    bloom: { strength: 0.24, radius: 0.24, threshold: 1.42 },
    bloomConfig: { strength: 0.24, radius: 0.24, threshold: 1.42 },
    getSceneMetrics: () => ({
      heroType: 'cern-lhc-superconducting-collider',
      calorimeterSectors: SECTOR_COUNT,
      collisionSparks: SPARK_COUNT,
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesDiegeticEq: true,
    }),
    preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
      planarRefl.render(renderer, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
      const framing = computeBatch3CameraFraming(aspect, {
        heroHalfWidth: 8.2,
        heroHalfHeight: 5.8,
        vFovDeg: 46,
        minDist: 13.2,
        maxDist: 19.2,
      });

      const sub = b.punchGroove ?? b.subEnergy ?? b.subBass ?? 0;
      const flux = b.spectralFlux ?? 0;
      const trans = b.fastTransient ?? flux;
      const energy = b.macroEnvelope ?? b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.12 : stageRig === 3 ? 0.84 : 1.0;
      const showerSnap = Math.min(2.2, flux * 0.65 + trans * 1.85);

      if (audioTextures?.spectrumTex) {
        calMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        calMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
      }
      calMat.uniforms.uTime.value = b.simTime;
      calMat.uniforms.uEnergy.value = energy + trans * 0.72 + sub * 0.28;
      calMat.uniforms.uCentroid.value = centroid;
      calMat.uniforms.uRigGain.value = rigGain * (1.0 + trans * 0.22);

      beamHelixMat.uniforms.uTime.value = b.simTime;
      beamHelixMat.uniforms.uBeamEnergy.value = energy + trans * 0.95;
      beamHelixMat.uniforms.uFlux.value = showerSnap;
      beamHelixMat.uniforms.uHelixEnergy.value = energy + sub * 0.45;
      beamHelixMat.uniforms.uRigGain.value = rigGain;

      vertexCoreMat.uniforms.uTime.value = b.simTime;
      vertexCoreMat.uniforms.uSub.value = sub;
      vertexCoreMat.uniforms.uFlux.value = showerSnap;
      vertexCoreMat.uniforms.uRigGain.value = rigGain;

      sparkMat.uniforms.uTime.value = b.simTime;
      sparkMat.uniforms.uPixelRatio.value = pixelRatio;
      sparkMat.uniforms.uFlux.value = showerSnap * 1.05;
      sparkMat.uniforms.uEnergy.value = energy + trans * 0.55;
      sparkMat.uniforms.uRigGain.value = rigGain;

      vertexLight.intensity = (14.0 + sub * 16.0 + Math.min(18.0, trans * 20.0)) * rigGain;
      cherenkovLight.intensity = (10.0 + energy * 11.0 + trans * 7.0) * rigGain;

      floorMatPack.uniforms.uTime.value = b.time;
      floorMatPack.uniforms.uAudioEnergy.value = (0.42 + sub * 0.72 + trans * 0.52) * rigGain;

      cryoMist.uniforms.uTime.value = b.simTime;
      cryoMist.uniforms.uAudioEnergy.value = 0.38 + energy * 0.72;
      cryoMist.uniforms.uHighShimmer.value = Math.min(1.4, showerSnap);

      const camYaw = 0.08 + Math.sin(b.slowTime * 0.14) * 0.08 + yaw * 0.32;
      const camPitch = -0.02 + Math.cos(b.slowTime * 0.12) * 0.03 + pitch * 0.18;
      camera.position.set(
        Math.sin(camYaw) * framing.distance + b.tremorX * 0.35,
        -1.25 + camPitch * 2.2 + Math.sin(b.slowTime * 0.25) * 0.10 + b.tremorY * 0.25,
        Math.cos(camYaw) * framing.distance
      );
      camera.layers.enable(REFLECTION_EXCLUDE_LAYER);
      camera.lookAt(lookTarget);

      return {
        godRayX: 0.50,
        godRayY: 0.54,
        godRayStrength: (0.05 + sub * 0.05 + showerSnap * 0.025) * rigGain,
        godRayColor: 0x75d9ff,
        godRayDecay: 0.945,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// 2. MAGNETIC FERROFLUID CROWN (`cin3d-ferrofluid-crown`, Tier 2 Physical Fluid)
// ============================================================================
export function buildFerrofluidCrownScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x05070c);
  scene.fog = new THREE.FogExp2(0x060910, 0.022);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Studio Lighting Rig (7800K ice-blue overhead studio strip + 2700K warm copper coil rim) ---
  const hemiLight = new THREE.HemisphereLight(0x7cc8ff, 0x161210, 1.25);
  scene.add(hemiLight);

  const keyStripLight = new THREE.DirectionalLight(0xc2e6ff, 2.35);
  keyStripLight.position.set(-4.5, 11.5, 5.5);
  scene.add(keyStripLight);

  const copperRimL = new THREE.PointLight(0xff9e3d, 26.0, 22.0, 1.5);
  copperRimL.position.set(-5.8, 2.8, -2.5);
  scene.add(copperRimL);

  const copperRimR = new THREE.PointLight(0xffa64d, 22.0, 22.0, 1.5);
  copperRimR.position.set(5.8, 2.5, -2.2);
  scene.add(copperRimR);

  const coolFillFront = new THREE.PointLight(0x52b6ff, 14.0, 20.0, 1.6);
  coolFillFront.position.set(0.0, 5.4, 7.0);
  scene.add(coolFillFront);

  // --- Shared Module 1: 7-Pass GPU Navier-Stokes Ferrofluid Surface Ripples (`normalFBO` + `obstacleTex`) ---
  const dishObstacleTex = track(createRadialDiskObstacleTexture(0.0, 0.90));
  const fluid = options.renderer
    ? track(new NavierStokesSolver(options.renderer, {
        profile: 'ocean',
        baseVelHeight: 160,
        dyeMultiplier: 1.6,
        jacobiIterations: 16,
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

  // --- Shared Module 2: Planar Mirror Optical Bench (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  const benchMatPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'wet-stone',
    rippleIntensity: 0.14,
    reflectStrength: 0.84,
    roughnessScale: 0.16,
    distortion: 0.006,
    baseColor: new THREE.Color(0x0a0d14),
    fogColor: new THREE.Color(0x060910),
    fogDensity: 0.022,
    accentLightPos: new THREE.Vector3(-4.5, 3.2, -2.0),
    accentLightColor: new THREE.Color(0xff9e3d),
    secondLightColor: new THREE.Color(0x66c2ff),
  });
  track(benchMatPack.material);

  const benchGeo = track(new THREE.PlaneGeometry(58, 58, 1, 1));
  benchGeo.rotateX(-Math.PI * 0.5);
  const benchMesh = new THREE.Mesh(benchGeo, benchMatPack.material);
  scene.add(benchMesh);

  // --- Shared Module 3: Backlit Studio Vapor Haze (`volumetric-strata.js`, cleanly BEHIND apparatus!) ---
  const studioMist = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 3.4, -14.5],
    size: [36, 7.5, 10],
    density: 0.24,
    steps: 18,
    sunDir: [0.0, 0.38, -0.92],
    primaryColor: 0x163858,
    secondaryColor: 0xff9e3d,
    accentColor: 0x70c4ff,
    opacity: 0.34,
    additive: false,
  }));
  scene.add(studioMist.mesh);

  // --- Composite Hero Base: 8-Part Precision Machined Electromagnet Dish & Copper Helmholtz Stator ---
  const apparatusGroup = new THREE.Group();
  apparatusGroup.position.set(0, 0.02, 0);
  scene.add(apparatusGroup);

  const anodizedMat = track(new THREE.MeshStandardMaterial({
    color: 0x1a202c,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughness: 0.30,
    metalness: 0.86,
  }));
  const brassMat = track(new THREE.MeshStandardMaterial({
    color: 0xd9a24e,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughness: 0.24,
    metalness: 0.92,
  }));
  const copperCoilMat = track(new THREE.MeshStandardMaterial({
    color: 0xc86432,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: 0.26,
    metalness: 0.90,
  }));
  const studioStripMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.88, 1.18, 1.52),
  }));
  const indicatorGlowMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.1, 1.18, 0.36),
  }));

  // Stepped machined outer base plinth
  const basePlinth = new THREE.Mesh(track(new THREE.CylinderGeometry(4.55, 4.95, 0.42, 48)), anodizedMat);
  basePlinth.position.y = 0.21;
  apparatusGroup.add(basePlinth);

  // Machined dish rim collar (Lathe profile for crisp chamfered lip)
  const dishRim = new THREE.Mesh(track(new THREE.TorusGeometry(3.72, 0.24, 20, 64)), anodizedMat);
  dishRim.rotation.x = Math.PI * 0.5;
  dishRim.position.y = 0.56;
  apparatusGroup.add(dishRim);

  // Chamfered brass magnetic flux focusing ring
  const brassRing = new THREE.Mesh(track(new THREE.TorusGeometry(4.12, 0.085, 16, 64)), brassMat);
  brassRing.rotation.x = Math.PI * 0.5;
  brassRing.position.y = 0.46;
  apparatusGroup.add(brassRing);

  // Dark shallow magnetic basin floor beneath ferrofluid
  const basinFloor = new THREE.Mesh(track(new THREE.CylinderGeometry(3.65, 3.65, 0.20, 48)), anodizedMat);
  basinFloor.position.y = 0.34;
  apparatusGroup.add(basinFloor);

  // 8 Radial Machined Anodized Steel Bobbins with Chamfered Flanges & Ribbed Copper Coil Windings (Instanced!)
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
  const bobbinGeo = track(new THREE.LatheGeometry(bobbinPts, 28));
  bobbinGeo.rotateZ(Math.PI * 0.5);
  const statorSteelMat = track(new THREE.MeshStandardMaterial({
    color: 0x161b24,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughness: 0.26,
    metalness: 0.92,
  }));
  const statorBobbinMesh = new THREE.InstancedMesh(bobbinGeo, statorSteelMat, STATOR_COUNT);

  // Stacked machined copper wire winding ribs wrapped tightly between the steel bobbin flanges
  const WINDING_TURNS = 7;
  const windingGeo = track(new THREE.TorusGeometry(0.44, 0.042, 10, 28));
  windingGeo.rotateY(Math.PI * 0.5);
  const windingMesh = new THREE.InstancedMesh(windingGeo, copperCoilMat, STATOR_COUNT * WINDING_TURNS);

  // Chamfered steel mounting yoke bracket (Extrude/bevel profile instead of plain sharp box)
  const yokeGeo = track(new THREE.BoxGeometry(0.52, 0.68, 0.58));
  const yokeMesh = new THREE.InstancedMesh(yokeGeo, anodizedMat, STATOR_COUNT);

  const ledGeo = track(new THREE.BoxGeometry(0.09, 0.12, 0.24));
  const ledMesh = new THREE.InstancedMesh(ledGeo, indicatorGlowMat, STATOR_COUNT);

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
    statorBobbinMesh.setMatrixAt(i, _m);

    for (let w = 0; w < WINDING_TURNS; w++) {
      const off = ((w / (WINDING_TURNS - 1)) - 0.5) * 0.60;
      const radW = 4.48 + off;
      _v.set(Math.cos(a) * radW, 0.72, Math.sin(a) * radW);
      _m.compose(_v, _q, _s);
      windingMesh.setMatrixAt(i * WINDING_TURNS + w, _m);
    }

    _v.set(Math.cos(a) * 5.06, 0.56, Math.sin(a) * 5.06);
    _m.compose(_v, _q, _s);
    yokeMesh.setMatrixAt(i, _m);

    _v.set(Math.cos(a) * 4.02, 0.78, Math.sin(a) * 4.02);
    _m.compose(_v, _q, _s);
    ledMesh.setMatrixAt(i, _m);
  }
  statorBobbinMesh.instanceMatrix.needsUpdate = true;
  windingMesh.instanceMatrix.needsUpdate = true;
  yokeMesh.instanceMatrix.needsUpdate = true;
  ledMesh.instanceMatrix.needsUpdate = true;
  apparatusGroup.add(statorBobbinMesh, windingMesh, yokeMesh, ledMesh);

  // Overhead Studio Softbox Light Arch (provides crisp liquid-chrome reflection bar in planar bench & ferrofluid!)
  const archFrame = new THREE.Mesh(
    track(new THREE.TorusGeometry(6.8, 0.14, 14, 64, Math.PI)),
    anodizedMat
  );
  archFrame.position.set(0, 0.2, -1.6);
  apparatusGroup.add(archFrame);

  const archDiffuser = new THREE.Mesh(
    track(new THREE.TorusGeometry(6.58, 0.08, 12, 64, Math.PI * 0.84)),
    studioStripMat
  );
  archDiffuser.rotation.z = Math.PI * 0.08;
  archDiffuser.position.set(0, 0.2, -1.55);
  apparatusGroup.add(archDiffuser);
  const apparatusMetalMat = track(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughness: 0.26,
    metalness: 0.90,
  }));
  const apparatusEmissivesMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uColor0: { value: new THREE.Color(2.1, 1.18, 0.36) },
      uColor1: { value: new THREE.Color(0.88, 1.18, 1.52) },
    },
    vertexShader: `
      attribute float aEmIdx;
      varying float vEmIdx;
      void main() {
        vEmIdx = aEmIdx;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform vec3 uColor0;
      uniform vec3 uColor1;
      varying float vEmIdx;
      void main() {
        vec3 col = vEmIdx < 0.5 ? uColor0 : uColor1;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));

  mergeStaticLegacyObjects(apparatusGroup, [
    { mesh: basePlinth, useMaterialColor: true },
    { mesh: dishRim, useMaterialColor: true },
    { mesh: brassRing, useMaterialColor: true },
    { mesh: basinFloor, useMaterialColor: true },
    { mesh: statorBobbinMesh, useMaterialColor: true },
    { mesh: yokeMesh, useMaterialColor: true },
    { mesh: archFrame, useMaterialColor: true },
  ], apparatusMetalMat, track);

  mergeStaticLegacyObjects(apparatusGroup, [
    { mesh: ledMesh, attrs: { aEmIdx: [0.0] } },
    { mesh: archDiffuser, attrs: { aEmIdx: [1.0] } },
  ], apparatusEmissivesMat, track);

  // --- High-Subdivision (`144x76` radial polar mesh) 3D Rosensweig Liquid-Chrome Ferrofluid Crown ---
  const RINGS = 76;
  const SPOKES = 144;
  const vCount = (RINGS + 1) * (SPOKES + 1);
  const fPos = new Float32Array(vCount * 3);
  const fUv = new Float32Array(vCount * 2);
  const fIdx = [];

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
  for (let ri = 0; ri < RINGS; ri++) {
    for (let si = 0; si < SPOKES; si++) {
      const a = ri * (SPOKES + 1) + si;
      const b = a + 1;
      const c = (ri + 1) * (SPOKES + 1) + si;
      const d = c + 1;
      fIdx.push(a, b, c, b, d, c);
    }
  }
  const crownGeo = track(new THREE.BufferGeometry());
  crownGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
  crownGeo.setAttribute('uv', new THREE.BufferAttribute(fUv, 2));
  crownGeo.setIndex(fIdx);
  crownGeo.computeVertexNormals();

  // True glossy obsidian black liquid chrome (`0x06080d`, roughness ~0.08, razor-sharp grazing silver/amber rims!)
  const ferroMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFieldStrength: { value: 0.85 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.15 },
      uTransient: { value: 0.0 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
      uFluidNormalTex: { value: fluid ? fluid.normalTexture : library.basalt.normalMap },
      uFluidScalarTex: { value: fluid ? fluid.scalarTexture : library.cloudSpriteA },
      uHasFluid: { value: fluid ? 1.0 : 0.0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uFieldStrength;
      uniform float uSub;
      uniform float uFlux;
      uniform float uTransient;
      uniform sampler2D uFluidScalarTex;
      uniform float uHasFluid;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec2 vUv;
      varying float vSpikeHeight;

      float evalCrownHeight(vec2 xz) {
        float r = length(xz);
        float rimFade = 1.0 - smoothstep(2.72, 3.54, r);
        float env = exp(-r * r * 0.20) * rimFade;
        float theta = atan(xz.y, xz.x);

        // Crisp hexagonal 3-wave Rosensweig spikes sharpened dynamically on uTransient!
        float k = 4.25;
        float w1 = cos(k * xz.x + uTime * 0.62);
        float w2 = cos(k * (-0.5 * xz.x + 0.8660254 * xz.y) - uTime * 0.50);
        float w3 = cos(k * (-0.5 * xz.x - 0.8660254 * xz.y) + uTime * 0.42);
        float sharpness = 3.25 - min(0.85, uTransient * 0.65);
        float hexPeak = pow(max(1e-5, (w1 + w2 + w3 + 1.5) / 4.5), sharpness);

        float crownRing = pow(max(1e-5, 0.5 + 0.5 * cos(r * 5.4 - uTime * 1.35)), 1.85)
                        * (0.42 + 0.58 * pow(max(1e-5, 0.5 + 0.5 * cos(theta * 9.0 + uTime * 0.36)), 2.0));
        float outerCusps = pow(max(1e-5, cos(theta * 16.0 - uTime * 0.58)), 5.0)
                         * exp(-((r - 2.15) * 1.9) * ((r - 2.15) * 1.9)) * (0.55 + uFlux * 0.72 + uTransient * 1.15);

        float fluidLift = 0.0;
        if (uHasFluid > 0.5) {
          vec2 fUv = clamp(xz / 7.2 + 0.5, vec2(0.03), vec2(0.97));
          fluidLift = clamp(length(texture2D(uFluidScalarTex, fUv).rgb), 0.0, 1.0) * 0.22 * rimFade;
        }

        float dome = 0.38 * exp(-r * r * 0.17) * rimFade;
        float bAmp = max(0.32, uFieldStrength + uSub * 0.88 + uTransient * 0.58);
        return dome + env * bAmp * (1.82 * hexPeak + 0.64 * crownRing) + outerCusps * 0.68 + fluidLift;
      }

      void main() {
        vUv = uv;
        vec2 xz = position.xz;
        float h = evalCrownHeight(xz);
        float eps = 0.032;
        float hx = evalCrownHeight(xz + vec2(eps, 0.0));
        float hz = evalCrownHeight(xz + vec2(0.0, eps));
        vec3 nLocal = normalize(vec3(h - hx, eps, h - hz));

        vec3 displaced = vec3(xz.x, h, xz.y);
        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * nLocal);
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
      uniform sampler2D uFluidNormalTex;
      uniform float uHasFluid;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec2 vUv;
      varying float vSpikeHeight;

      // Dark obsidian studio environment with narrow crisp silver & copper-amber strip reflections (zero pudding blowout!)
      vec3 sampleStudioEnv(vec3 R, float centroidShift) {
        float y = clamp(R.y, -1.0, 1.0);
        vec3 env = mix(vec3(0.004, 0.006, 0.011), vec3(0.018, 0.025, 0.042), smoothstep(-0.15, 0.85, y));

        // 1. Narrow overhead studio softbox ribbon reflection (tight glossy chrome roughness ~0.08)
        vec3 stripColor = mix(vec3(0.86, 0.94, 1.08), vec3(1.08, 1.02, 0.92), centroidShift * 0.5);
        float archArg = (R.z + 0.16) * 14.5;
        float sideArg = (abs(R.x) - 0.62) * 11.0;
        float archStrip = exp(-archArg * archArg) * smoothstep(0.18, 0.62, y);
        float sideBar = exp(-sideArg * sideArg) * smoothstep(0.05, 0.45, y);
        env += stripColor * (archStrip * 1.15 + sideBar * 0.48);

        // 2. Twin warm copper-amber grazing rim reflections along spike silhouettes
        float rimL = pow(max(1e-5, dot(R, normalize(vec3(-0.88, 0.28, -0.32)))), 22.0);
        float rimR = pow(max(1e-5, dot(R, normalize(vec3(0.88, 0.24, -0.34)))), 22.0);
        env += vec3(1.55, 0.78, 0.24) * (rimL * 1.15 + rimR * 0.95);

        // 3. Pinpoint mercury specular specular glints on apexes
        float keySpot = pow(max(1e-5, dot(R, normalize(vec3(-0.26, 0.86, 0.42)))), 96.0);
        float keySpot2 = pow(max(1e-5, dot(R, normalize(vec3(0.38, 0.80, 0.46)))), 72.0);
        env += vec3(1.65, 1.78, 2.05) * (keySpot * (1.25 + uTransient * 0.75) + keySpot2 * 0.68);
        return env;
      }

      void main() {
        vec3 N = normalize(vNormal);
        if (uHasFluid > 0.5) {
          vec2 flowUv = clamp(
            vUv + vec2(sin(uTime * 0.28 + vUv.y * 6.0), cos(uTime * 0.24 + vUv.x * 6.0)) * 0.015,
            vec2(0.03),
            vec2(0.97)
          );
          vec2 fn = texture2D(uFluidNormalTex, flowUv).rg * 2.0 - 1.0;
          N = normalize(N + vec3(fn.x * 0.24, 0.0, fn.y * 0.24));
        }
        // Live analytical capillary micro-ripples over the converged Navier-Stokes field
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
        N = normalize(N + vec3(rippleSlope.x, 0.0, rippleSlope.y));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 R = reflect(-V, N);
        float ndv = clamp(dot(N, V), 0.02, 1.0);

        // Authentic dark obsidian black liquid-chrome Schlick Fresnel: front faces stay mirror-black, edges blaze chrome!
        float fresnel = 0.08 + 0.92 * pow(max(1e-5, 1.0 - ndv), 4.2);
        vec3 envRefl = sampleStudioEnv(R, uCentroid);

        // Subtle dark iridescent oil-film rim shift strictly on steep grazing flanks
        float oilPhase = (1.0 - ndv) * 4.5 + vSpikeHeight * 1.25;
        vec3 oilTint = mix(vec3(0.82, 0.86, 0.94), vec3(1.06, 0.92, 0.74), 0.5 + 0.5 * cos(oilPhase));

        vec3 obsidianBase = vec3(0.004, 0.006, 0.011); // true glossy 0x06080d obsidian black!
        vec3 col = mix(obsidianBase, envRefl * oilTint, fresnel) * uRigGain;

        // Deep magnetic valley cavity AO so spikes separate boldly like sculpted black chrome thorns
        float troughAO = 0.16 + 0.84 * smoothstep(0.08, 1.15, vSpikeHeight);
        col *= troughAO;

        // Crisp silver/amber grazing rim corona right on the tallest spike apexes
        float apexMask = smoothstep(1.30, 2.35, vSpikeHeight) * pow(max(1e-5, 1.0 - ndv), 2.4);
        col += mix(vec3(0.62, 0.78, 1.0), vec3(1.45, 0.82, 0.30), 0.45) * apexMask * (0.42 + uTransient * 0.65);

        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(4.5)), 1.0);
      }
    `,
  }));

  const ferroCrownMesh = new THREE.Mesh(crownGeo, ferroMat);
  ferroCrownMesh.position.y = 0.44;
  apparatusGroup.add(ferroCrownMesh);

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
      const warm = k % 2 === 0;
      fluid.setEmitter(k, {
        x: u,
        y: v,
        radius: 0.024,
        fx: tx * 1.65 * s,
        fy: ty * 1.65 * s,
        temp: 0.26,
        dyeR: (warm ? 0.22 : 0.05) * s,
        dyeG: (warm ? 0.12 : 0.16) * s,
        dyeB: (warm ? 0.04 : 0.26) * s,
        dyeA: 1.0,
        active: 1.0,
      });
    }
  }

  const lookTarget = new THREE.Vector3(0, 1.25, 0);

  return {
    id: 'ferrofluid-crown',
    scaleTier: SCALE_TIERS.TIER_2_MEDIUM,
    exposure: 0.96,
    cameraConfig: { fov: 44, near: 0.15, far: 260, minDist: 8.6, maxDist: 16.5, baseDist: 10.8 },
    bloom: { strength: 0.26, radius: 0.24, threshold: 1.44 },
    getFluidDebugTexture: () => (fluid ? fluid.scalarTexture : null),
    getSceneMetrics: () => ({
      heroType: 'ferrofluid-rosensweig-crown',
      crownSubdivisions: `${SPOKES}x${RINGS}`,
      usesFluidSolver: Boolean(fluid),
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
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
    preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
      if (fluid) {
        ferroMat.uniforms.uFluidNormalTex.value = fluid.normalTexture;
        ferroMat.uniforms.uFluidScalarTex.value = fluid.scalarTexture;
      }
      planarRefl.render(renderer, scene, cam, benchMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, stageRig = 0 }) {
      const framing = computeBatch4CameraFraming(aspect, {
        heroHalfWidth: 6.4,
        heroHalfHeight: 3.7,
        vFovDeg: 44,
        minDist: 9.2,
        maxDist: 15.6,
      });

      const sub = b.punchGroove ?? b.subEnergy ?? b.subBass ?? 0;
      const flux = b.spectralFlux ?? 0;
      const trans = b.fastTransient ?? flux;
      const energy = b.macroEnvelope ?? b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.15 : stageRig === 3 ? 0.85 : 1.0;

      ferroMat.uniforms.uTime.value = b.simTime;
      ferroMat.uniforms.uFieldStrength.value = 0.62 + energy * 0.72 + Math.sin(b.simTime * 0.85) * 0.10;
      ferroMat.uniforms.uSub.value = sub;
      ferroMat.uniforms.uFlux.value = flux;
      ferroMat.uniforms.uTransient.value = trans;
      ferroMat.uniforms.uCentroid.value = centroid;
      ferroMat.uniforms.uRigGain.value = rigGain;

      apparatusEmissivesMat.uniforms.uColor0.value.setRGB(
        (1.6 + sub * 1.1 + trans * 0.8) * rigGain,
        (0.85 + sub * 0.55) * rigGain,
        (0.24 + trans * 0.45) * rigGain
      );
      apparatusEmissivesMat.uniforms.uColor1.value.setRGB(
        (0.68 + centroid * 0.25) * rigGain,
        (0.88 + centroid * 0.22) * rigGain,
        (1.12 + energy * 0.22) * rigGain
      );
      copperRimL.intensity = (24.0 + sub * 16.0 + trans * 10.0) * rigGain;
      copperRimR.intensity = (20.0 + trans * 14.0) * rigGain;

      benchMatPack.uniforms.uTime.value = b.simTime;
      benchMatPack.uniforms.uAudioEnergy.value = 0.35 + energy * 0.75;

      studioMist.uniforms.uTime.value = b.simTime;
      studioMist.uniforms.uAudioEnergy.value = 0.32 + energy * 0.65;
      studioMist.uniforms.uHighShimmer.value = trans;

      const camYaw = Math.sin(b.slowTime * 0.22) * 0.28 + yaw * 0.55;
      const camElev = 0.36 + Math.cos(b.slowTime * 0.17) * 0.04 + pitch * 0.22;
      const dist = framing.distance;
      camera.position.set(
        Math.sin(camYaw) * Math.cos(camElev) * dist + b.tremorX * 0.25,
        1.15 + Math.sin(camElev) * dist + b.tremorY * 0.2,
        Math.cos(camYaw) * Math.cos(camElev) * dist
      );
      lookTarget.set(0, 1.38, 0);
      camera.lookAt(lookTarget);

      return {
        godRayX: 0.5,
        godRayY: 0.62,
        godRayStrength: (0.08 + trans * 0.12) * rigGain,
        godRayColor: 0x7cc8ff,
        godRayDecay: 0.94,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// 3. HIGH-VOLTAGE TESLA PLASMA SPHERE (`cin3d-tesla-plasma`, Tier 3 Optical Lab)
// ============================================================================
export function buildTeslaPlasmaScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const rand = mulberry32(552107);
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x04050b);
  scene.fog = new THREE.FogExp2(0x050711, 0.020);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Laboratory Lighting Rig (11000K plasma discharge core + 2800K warm copper/tungsten lab lamps) ---
  const hemiLight = new THREE.HemisphereLight(0x6e88e8, 0x160f12, 0.95);
  scene.add(hemiLight);

  const plasmaLight = new THREE.PointLight(0x8e72ff, 34.0, 26.0, 1.45);
  plasmaLight.position.set(0, 4.15, 0);
  scene.add(plasmaLight);

  const copperLampL = new THREE.PointLight(0xff9238, 18.0, 22.0, 1.55);
  copperLampL.position.set(-6.2, 4.0, 2.5);
  scene.add(copperLampL);

  const copperLampR = new THREE.PointLight(0xff9842, 14.0, 20.0, 1.55);
  copperLampR.position.set(6.4, 3.6, -2.5);
  scene.add(copperLampR);

  // --- Shared Module 1: Planar Reflective Phenolic Slate Laboratory Bench ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  const benchMatPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'wet-stone',
    rippleIntensity: 0.08,
    reflectStrength: 0.80,
    roughnessScale: 0.18,
    distortion: 0.005,
    baseColor: new THREE.Color(0x080a12),
    fogColor: new THREE.Color(0x050711),
    fogDensity: 0.020,
    accentLightPos: new THREE.Vector3(0, 4.15, 0),
    accentLightColor: new THREE.Color(0x8a6eff),
    secondLightColor: new THREE.Color(0xff9238),
  });
  track(benchMatPack.material);

  const benchGeo = track(new THREE.PlaneGeometry(54, 54, 1, 1));
  benchGeo.rotateX(-Math.PI * 0.5);
  const benchMesh = new THREE.Mesh(benchGeo, benchMatPack.material);
  scene.add(benchMesh);

  // --- Shared Module 2: Ionized Ozone Lab Alcove Haze (`volumetric-strata.js`, strictly behind globe!) ---
  const ozoneMist = track(createVolumetricStrataLayer({
    type: 'nebula',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 3.8, -13.0],
    size: [32, 8.5, 9],
    density: 0.24,
    steps: 18,
    sunDir: [0.0, 0.28, -0.96],
    primaryColor: 0x261e6e,
    secondaryColor: 0x9b54ff,
    accentColor: 0xff9238,
    opacity: 0.34,
    additive: false,
  }));
  scene.add(ozoneMist.mesh);

  // --- Composite Hero: 12-Part High-Voltage Tesla Plasma Globe ---
  const globeGroup = new THREE.Group();
  globeGroup.position.set(-0.55, 0.02, -0.4);
  scene.add(globeGroup);

  const bakeliteMat = track(new THREE.MeshStandardMaterial({
    color: 0x161822,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.20, 0.20),
    roughness: 0.28,
    metalness: 0.42,
  }));
  const copperMat = track(new THREE.MeshStandardMaterial({
    color: 0xd06a32,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.36, 0.36),
    roughness: 0.24,
    metalness: 0.92,
  }));
  const brassMat = track(new THREE.MeshStandardMaterial({
    color: 0xdca84e,
    roughness: 0.22,
    metalness: 0.92,
  }));
  const porcelainMat = track(new THREE.MeshStandardMaterial({
    color: 0xc8ccd6,
    roughness: 0.22,
    metalness: 0.08,
  }));

  // Stepped Bakelite pedestal + copper primary coil + brass base flange
  const basePlate = new THREE.Mesh(track(new THREE.CylinderGeometry(2.55, 2.85, 0.36, 36)), bakeliteMat);
  basePlate.position.y = 0.18;
  const copperPrimary = new THREE.Mesh(track(new THREE.CylinderGeometry(2.05, 2.22, 0.72, 36)), copperMat);
  copperPrimary.position.y = 0.72;
  const upperCollar = new THREE.Mesh(track(new THREE.CylinderGeometry(1.72, 2.08, 0.42, 36)), bakeliteMat);
  upperCollar.position.y = 1.28;
  const brassBezelRing = new THREE.Mesh(track(new THREE.TorusGeometry(1.76, 0.075, 16, 48)), brassMat);
  brassBezelRing.rotation.x = Math.PI * 0.5;
  brassBezelRing.position.y = 1.48;
  const glassNeck = new THREE.Mesh(track(new THREE.CylinderGeometry(0.42, 0.52, 2.15, 24)), bakeliteMat);
  glassNeck.position.y = 2.60;
  globeGroup.add(basePlate, copperPrimary, upperCollar, brassBezelRing, glassNeck);

  // Diegetic 16-bar High-Voltage Pedestal Spectrum Readout driven live by `uAudioSpectrumTex`
  const pedMeterGeo = track(new THREE.PlaneGeometry(2.15, 0.34));
  const pedMeterMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uAudioSpectrumTex: { value: library.cloudSpriteA },
      uSpectrumHead: { value: 0.0 },
      uEnergy: { value: 0.35 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uSpectrumHead;
      uniform float uEnergy;
      varying vec2 vUv;
      void main() {
        float bands = 16.0;
        float bIdx = floor(vUv.x * bands);
        float bFrac = fract(vUv.x * bands);
        float binU = clamp((bIdx + 0.5) / bands * 0.72, 0.02, 0.96);
        float spec = texture2D(uAudioSpectrumTex, vec2(binU, uSpectrumHead)).r;
        float lvl = clamp(0.14 + spec * 0.95 + uEnergy * 0.16, 0.0, 1.0);
        float segY = fract(vUv.y * 6.0);
        float mask = step(0.16, bFrac) * step(bFrac, 0.84) * step(0.18, segY) * step(segY, 0.84);
        float lit = step(vUv.y, lvl) * mask;
        vec3 col = mix(vec3(0.42, 0.62, 1.45), vec3(1.55, 0.52, 1.65), vUv.y);
        vec3 bg = vec3(0.03, 0.04, 0.08) + vec3(0.06, 0.08, 0.14) * mask;
        gl_FragColor = vec4(mix(bg, col * 1.15, lit), 1.0);
      }
    `,
  }));
  ozoneMist.mesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  const pedMeterMesh = new THREE.Mesh(pedMeterGeo, pedMeterMat);
  pedMeterMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  pedMeterMesh.position.set(0, 0.74, 2.24);
  globeGroup.add(pedMeterMesh);

  // Twin side High-Voltage Porcelain Insulator Towers + Copper Secondary Coils framing left/right
  const insStackGeo = track(new THREE.CylinderGeometry(0.28, 0.34, 1.85, 18));
  const insStacks = new THREE.InstancedMesh(insStackGeo, porcelainMat, 4);
  insStacks.layers.set(REFLECTION_EXCLUDE_LAYER);
  const coilTorusGeo = track(new THREE.TorusGeometry(0.46, 0.09, 12, 24));
  const coilToruses = new THREE.InstancedMesh(coilTorusGeo, copperMat, 4);
  coilToruses.layers.set(REFLECTION_EXCLUDE_LAYER);
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _e = new THREE.Euler();
  const towerPositions = [
    [-5.2, 0.92, -2.2],
    [-4.1, 0.92, -3.8],
    [4.4, 0.92, -3.5],
    [5.6, 0.92, -1.8],
  ];
  towerPositions.forEach((tp, idx) => {
    _q.identity();
    _v.set(tp[0], tp[1], tp[2]);
    _m.compose(_v, _q, _s);
    insStacks.setMatrixAt(idx, _m);
    _e.set(Math.PI * 0.5, 0, 0);
    _q.setFromEuler(_e);
    _v.set(tp[0], tp[1] + 0.96, tp[2]);
    _m.compose(_v, _q, _s);
    coilToruses.setMatrixAt(idx, _m);
  });
  insStacks.instanceMatrix.needsUpdate = true;
  coilToruses.instanceMatrix.needsUpdate = true;
  scene.add(insStacks, coilToruses);

  // Batch all static Tesla pedestal & insulator tower hardware into 1 vertex-colored draw in world space
  globeGroup.updateMatrixWorld(true);
  const staticTeslaHardwareMat = track(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    metalness: 0.62,
    roughness: 0.25,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
  }));
  mergeStaticLegacyObjects(scene, [
    { mesh: insStacks, useMaterialColor: true },
    { mesh: coilToruses, useMaterialColor: true },
    { mesh: basePlate, useMaterialColor: true },
    { mesh: copperPrimary, useMaterialColor: true },
    { mesh: upperCollar, useMaterialColor: true },
    { mesh: brassBezelRing, useMaterialColor: true },
    { mesh: glassNeck, useMaterialColor: true },
  ], staticTeslaHardwareMat, track);

  // Central High-Voltage Tungsten Electrode Sphere (`center = (0, 4.05, 0)`)
  const GLOBE_Y = 4.05;
  const GLOBE_R = 2.68;
  const ELECTRODE_R = 0.54;
  const electrodeMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.15 },
      uCentroid: { value: 0.45 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uSub;
      uniform float uFlux;
      uniform float uCentroid;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = max(0.0, dot(N, V));
        float corona = pow(max(1e-5, 1.0 - ndv), 2.2);
        vec3 metalCore = vec3(0.14, 0.16, 0.26) * (0.4 + 0.6 * ndv);
        vec3 plasmaCol = mix(vec3(0.85, 0.45, 2.25), vec3(0.68, 1.25, 2.45), uCentroid);
        float pulse = 1.0 + uSub * 0.95 + uFlux * 0.55 + 0.12 * sin(uTime * 8.0);
        vec3 col = metalCore + plasmaCol * (0.48 + corona * 1.45) * pulse;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const electrodeMesh = new THREE.Mesh(track(new THREE.SphereGeometry(ELECTRODE_R, 36, 28)), electrodeMat);
  electrodeMesh.position.y = GLOBE_Y;
  globeGroup.add(electrodeMesh);

  // --- 18 Live 3D Branching Dielectric Plasma Filaments + Contact Nodes (1 InstancedMesh, ZERO CPU matrix loop!) ---
  const ARC_COUNT = 18;
  const ARC_SEGS = 44;
  const arcCylSrc = new THREE.CylinderGeometry(0.028, 0.042, 1.0, 6, ARC_SEGS, true);
  arcCylSrc.translate(0, 0.5, 0); // y goes 0..1 along arc from electrode to glass wall
  const arcTipSrc = new THREE.SphereGeometry(0.16, 12, 10);
  arcTipSrc.translate(0, 1.0, 0);
  const arcCylNorm = normalizeLegacyGeometry(arcCylSrc, null, { customFloatAttrs: { aIsTip: [0.0] } });
  const arcTipNorm = normalizeLegacyGeometry(arcTipSrc, null, { customFloatAttrs: { aIsTip: [1.0] } });
  arcCylSrc.dispose();
  arcTipSrc.dispose();
  const arcBaseGeo = track(mergeGeometries([arcCylNorm, arcTipNorm], false));
  arcCylNorm.dispose();
  arcTipNorm.dispose();
  if (!arcBaseGeo) {
    throw new Error('buildTeslaPlasmaScene: mergeGeometries returned null for arcBaseGeo');
  }

  const aArcDir = new Float32Array(ARC_COUNT * 4);  // dirX, dirY, dirZ, seed
  const aArcMeta = new Float32Array(ARC_COUNT * 4); // speed, phase, isFork, thickness
  for (let i = 0; i < ARC_COUNT; i++) {
    // Distribute evenly around upper/front hemisphere so tendrils fill the globe heroically
    const phi = Math.acos(Math.max(-0.55, 1.0 - 1.55 * ((i + 0.5) / ARC_COUNT)));
    const theta = i * 2.399963 + 0.4;
    const dx = Math.sin(phi) * Math.cos(theta);
    const dy = Math.cos(phi);
    const dz = Math.sin(phi) * Math.sin(theta);
    aArcDir[i * 4] = dx;
    aArcDir[i * 4 + 1] = dy;
    aArcDir[i * 4 + 2] = dz;
    aArcDir[i * 4 + 3] = 1.0 + i * 1.73;

    aArcMeta[i * 4] = 0.55 + rand() * 0.75;
    aArcMeta[i * 4 + 1] = rand() * Math.PI * 2;
    aArcMeta[i * 4 + 2] = i >= 12 ? 1.0 : 0.0; // 6 secondary reactive arcs fade in on Flux!
    aArcMeta[i * 4 + 3] = i < 12 ? 1.0 : 0.68;
  }
  arcBaseGeo.setAttribute('aArcDir', new THREE.InstancedBufferAttribute(aArcDir, 4));
  arcBaseGeo.setAttribute('aArcMeta', new THREE.InstancedBufferAttribute(aArcMeta, 4));

  const arcMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.35 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.15 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      attribute float aIsTip;
      attribute vec4 aArcDir;
      attribute vec4 aArcMeta;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uSub;
      uniform float uFlux;

      varying float vS;
      varying float vLife;
      varying float vFork;
      varying float vIsTip;
      varying vec3 vNormal;

      void main() {
        float s = aIsTip > 0.5 ? 1.0 : clamp(position.y, 0.0, 1.0);
        vS = s;
        vFork = aArcMeta.z;
        vIsTip = aIsTip;

        // Smooth wandering target direction on the glass sphere (zero popping!)
        float wT = uTime * 0.42 * aArcMeta.x + aArcMeta.y;
        vec3 baseDir = normalize(aArcDir.xyz + vec3(sin(wT) * 0.32, cos(wT * 0.8) * 0.24, sin(wT * 1.15) * 0.32));
        // Keep arcs above the neck collar
        baseDir.y = max(baseDir.y, -0.45);
        baseDir = normalize(baseDir);

        vec3 upRef = abs(baseDir.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
        vec3 tangent = normalize(cross(upRef, baseDir));
        vec3 bitangent = normalize(cross(baseDir, tangent));

        float rStart = 0.52;
        float rEnd = 2.61;
        float rAlong = mix(rStart, rEnd, s);
        float env = sin(3.14159265 * s);
        float seed = aArcDir.w;

        // Multi-octave dielectric breakdown fractal jitter
        float j1 = sin(s * 9.5 + uTime * 3.8 + seed * 5.2) * 0.55
                 + sin(s * 21.0 - uTime * 6.8 + seed * 10.1) * 0.28
                 + cos(s * 37.0 + uTime * 10.4 + seed * 3.1) * 0.13;
        float j2 = cos(s * 8.2 - uTime * 3.5 + seed * 4.1) * 0.52
                 + sin(s * 18.5 + uTime * 6.2 + seed * 8.4) * 0.26;
        float amp = (0.34 + uFlux * 0.18 + uEnergy * 0.10) * env;

        // Smooth sinusoidal lifecycle fade (especially for secondary forked arcs)
        float cycle = 0.5 + 0.5 * sin(uTime * (0.9 + aArcMeta.x * 0.7) + aArcMeta.y * 2.0);
        vLife = aArcMeta.z > 0.5 ? smoothstep(0.18, 0.75, cycle + uFlux * 0.55) : (0.55 + 0.45 * cycle);

        vec3 centerPos = baseDir * rAlong + tangent * (j1 * amp) + bitangent * (j2 * amp);
        // Smooth radial thickness taper for filaments; spherical tip scaling for glass contact bulbs
        float thick = aArcMeta.w * (1.0 + uSub * 0.65) * (0.65 + 0.55 * (1.0 - s));
        float tipScale = (aArcMeta.z > 0.5 ? clamp((cycle + uFlux * 0.52 - 0.18) / 0.55, 0.01, 1.0) : (0.65 + 0.35 * cycle)) * (0.85 + min(0.85, uFlux * 0.42));
        vec3 localOffset = (tangent * position.x + bitangent * position.z) * (aIsTip > 0.5 ? tipScale : thick)
                         + baseDir * (position.y - 1.0) * (aIsTip > 0.5 ? tipScale : 0.0);

        vec3 finalLocal = vec3(0.0, 4.05, 0.0) + centerPos + localOffset;
        vec3 nLocal = aIsTip > 0.5
          ? (tangent * normal.x + bitangent * normal.z + baseDir * normal.y)
          : (tangent * normal.x + bitangent * normal.z);
        vNormal = normalize(mat3(modelMatrix) * nLocal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(finalLocal, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uCentroid;
      uniform float uRigGain;
      varying float vS;
      varying float vLife;
      varying float vFork;
      varying float vIsTip;
      varying vec3 vNormal;

      void main() {
        if (vIsTip > 0.5) {
          float nodeIntensity = 0.92 * vLife * uRigGain * (vFork > 0.5 ? 0.85 : 1.0);
          gl_FragColor = vec4(vec3(2.2, 0.65, 1.95) * nodeIntensity, clamp(nodeIntensity, 0.0, 1.0));
          return;
        }
        // Hot white-magenta inner plasma core -> electric sapphire-violet stem -> glowing magenta glass contact node
        vec3 violetStem = mix(vec3(0.55, 0.34, 1.95), vec3(0.45, 0.92, 2.20), uCentroid);
        vec3 magentaTip = vec3(2.25, 0.58, 1.75);
        vec3 hotCore = vec3(2.35, 2.15, 2.55);

        float tipSpot = smoothstep(0.84, 1.0, vS);
        float rootHot = 1.0 - smoothstep(0.0, 0.22, vS);
        vec3 col = mix(violetStem, magentaTip, tipSpot * 0.85);
        col = mix(col, hotCore, max(rootHot * 0.65, tipSpot * 0.45));

        float intensity = vLife * (0.85 + uEnergy * 0.65) * uRigGain * (vFork > 0.5 ? 0.82 : 1.0);
        gl_FragColor = vec4(col * intensity, clamp(intensity, 0.0, 1.0));
      }
    `,
  }));
  const arcMesh = new THREE.InstancedMesh(arcBaseGeo, arcMat, ARC_COUNT);
  arcMesh.frustumCulled = false;
  for (let i = 0; i < ARC_COUNT; i++) {
    _m.identity();
    arcMesh.setMatrixAt(i, _m);
  }
  arcMesh.instanceMatrix.needsUpdate = true;
  globeGroup.add(arcMesh);

  // Double-Walled Thin-Shell Borosilicate Glass Dome (Fresnel + internal noble-gas Beer-Lambert glow)
  const glassDomeGeo = track(new THREE.SphereGeometry(GLOBE_R, 56, 40));
  const glassDomeMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uEnergy: { value: 0.35 },
      uSub: { value: 0.25 },
      uCentroid: { value: 0.45 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uSub;
      uniform float uCentroid;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = max(0.0, dot(N, V));
        // Borosilicate glass Schlick Fresnel (IOR = 1.47, F0 = 0.036)
        float fresnel = 0.036 + 0.964 * pow(max(1e-5, 1.0 - ndv), 3.8);
        vec3 Lkey = normalize(vec3(-0.55, 0.72, 0.42));
        vec3 H = normalize(Lkey + V);
        float spec = pow(max(1e-5, dot(N, H)), 140.0) * 1.45;
        vec3 Lwarm = normalize(vec3(0.65, 0.35, 0.65));
        float specWarm = pow(max(1e-5, dot(N, normalize(Lwarm + V))), 96.0) * 0.65;

        vec3 glassRim = mix(vec3(0.42, 0.58, 1.25), vec3(0.65, 0.92, 1.45), uCentroid);
        vec3 nobleGlow = vec3(0.18, 0.08, 0.40) * (0.20 + uSub * 0.28) * (1.0 - ndv * 0.62);
        vec3 col = glassRim * fresnel * (0.95 + uEnergy * 0.35) + nobleGlow + vec3(0.85, 0.94, 1.15) * spec + vec3(1.15, 0.72, 0.34) * specWarm;
        float alpha = clamp(fresnel * 0.74 + spec * 0.65 + 0.05, 0.0, 0.88);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  }));
  const glassDomeMesh = new THREE.Mesh(glassDomeGeo, glassDomeMat);
  glassDomeMesh.position.y = GLOBE_Y;
  glassDomeMesh.renderOrder = 8;
  globeGroup.add(glassDomeMesh);

  // 6,000 Ionized Noble-Gas Motes drifting inside the plasma globe (REFLECTION_EXCLUDE_LAYER)
  const MOTE_COUNT = 6000;
  const moteGeo = track(new THREE.BufferGeometry());
  const mPos = new Float32Array(MOTE_COUNT * 3);
  const mSeed = new Float32Array(MOTE_COUNT * 3);
  for (let i = 0; i < MOTE_COUNT; i++) {
    const u = rand() * 2 - 1;
    const th = rand() * Math.PI * 2;
    const rad = 0.68 + Math.cbrt(rand()) * 1.85;
    const sq = Math.sqrt(Math.max(0, 1 - u * u));
    mPos[i * 3] = sq * Math.cos(th) * rad;
    mPos[i * 3 + 1] = u * rad + GLOBE_Y;
    mPos[i * 3 + 2] = sq * Math.sin(th) * rad;
    mSeed[i * 3] = rand() * Math.PI * 2;
    mSeed[i * 3 + 1] = 0.4 + rand() * 0.9;
    mSeed[i * 3 + 2] = rand();
  }
  moteGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(mSeed, 3));
  const moteMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uFlux: { value: 0.15 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vPhase;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.9 * aSeed.y + aSeed.x) * 0.08;
        p.y += cos(uTime * 0.7 * aSeed.y + aSeed.x * 1.4) * 0.08;
        vPhase = aSeed.z;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1.2 + aSeed.y * 1.4) * uPixelRatio * (10.0 / max(3.0, -mv.z)), 1.0, 4.5);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uFlux;
      varying float vPhase;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float a = exp(-d * d * 4.5) * (0.24 + uFlux * 0.35);
        vec3 col = mix(vec3(0.55, 0.65, 1.55), vec3(1.55, 0.55, 1.45), vPhase);
        gl_FragColor = vec4(col * a, a);
      }
    `,
  }));
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.layers.set(REFLECTION_EXCLUDE_LAYER);
  globeGroup.add(motePoints);

  const lookTarget = new THREE.Vector3(0.0, 3.28, -0.2);

  return {
    id: 'tesla-plasma',
    scaleTier: SCALE_TIERS.TIER_3_TIGHT,
    exposure: 0.96,
    cameraConfig: { fov: 44, near: 0.15, far: 260, minDist: 10.6, maxDist: 18.0, baseDist: 12.2 },
    bloom: { strength: 0.28, radius: 0.24, threshold: 1.44 },
    getSceneMetrics: () => ({
      heroType: 'tesla-plasma-sphere-lab',
      plasmaArcs: ARC_COUNT,
      gasMotes: MOTE_COUNT,
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesDiegeticEq: true,
    }),
    preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
      planarRefl.render(renderer, scene, cam, benchMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
      const framing = computeBatch4CameraFraming(aspect, {
        heroHalfWidth: 6.2,
        heroHalfHeight: 4.75,
        vFovDeg: 44,
        minDist: 10.4,
        maxDist: 17.4,
      });

      const sub = b.punchGroove ?? b.subEnergy ?? b.subBass ?? 0;
      const flux = b.spectralFlux ?? 0;
      const trans = b.fastTransient ?? flux;
      const energy = b.macroEnvelope ?? b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.15 : stageRig === 3 ? 0.84 : 1.0;

      // Controlled sharp transient snap capped below bloom blowout
      const arcSnap = Math.min(1.85, flux * 0.65 + trans * 1.35);

      electrodeMat.uniforms.uTime.value = b.simTime;
      electrodeMat.uniforms.uSub.value = Math.min(1.25, sub * 1.15);
      electrodeMat.uniforms.uFlux.value = Math.min(1.5, arcSnap);
      electrodeMat.uniforms.uCentroid.value = centroid;

      arcMat.uniforms.uTime.value = b.simTime;
      arcMat.uniforms.uEnergy.value = energy;
      arcMat.uniforms.uSub.value = sub;
      arcMat.uniforms.uFlux.value = arcSnap;
      arcMat.uniforms.uCentroid.value = centroid;
      arcMat.uniforms.uRigGain.value = rigGain;

      glassDomeMat.uniforms.uEnergy.value = energy;
      glassDomeMat.uniforms.uSub.value = sub;
      glassDomeMat.uniforms.uCentroid.value = centroid;

      moteMat.uniforms.uTime.value = b.simTime;
      moteMat.uniforms.uFlux.value = arcSnap;
      moteMat.uniforms.uPixelRatio.value = pixelRatio || 1.0;

      if (audioTextures?.spectrumTex) {
        pedMeterMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        pedMeterMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
      }
      pedMeterMat.uniforms.uEnergy.value = energy;

      plasmaLight.intensity = (24.0 + sub * 14.0 + Math.min(16.0, trans * 18.0)) * rigGain;
      benchMatPack.uniforms.uTime.value = b.simTime;
      benchMatPack.uniforms.uAudioEnergy.value = 0.40 + energy * 0.75;

      ozoneMist.uniforms.uTime.value = b.simTime;
      ozoneMist.uniforms.uAudioEnergy.value = 0.34 + energy * 0.65;
      ozoneMist.uniforms.uHighShimmer.value = Math.min(1.2, arcSnap);

      const camYaw = Math.sin(b.slowTime * 0.20) * 0.16 + yaw * 0.42;
      const camElev = 0.13 + Math.cos(b.slowTime * 0.16) * 0.03 + pitch * 0.18;
      const dist = framing.distance;
      camera.position.set(
        Math.sin(camYaw) * Math.cos(camElev) * dist + b.tremorX * 0.25,
        2.85 + Math.sin(camElev) * dist * 0.48 + b.tremorY * 0.2,
        Math.cos(camYaw) * Math.cos(camElev) * dist
      );
      lookTarget.set(0.0, 3.28, -0.2);
      camera.lookAt(lookTarget);

      return {
        godRayX: 0.50,
        godRayY: 0.54,
        godRayStrength: (0.04 + Math.min(0.08, trans * 0.08)) * rigGain,
        godRayColor: 0x9c82ff,
        godRayDecay: 0.91,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// 3. INFINITY MIRROR ROOM (`cin3d-infinity-mirror`, Tier 1 Optical Architecture)
// ============================================================================
export function buildInfinityMirrorScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const hdrFloatSupported = options.hdrFloatSupported !== false;
  const rand = mulberry32(50303);

  scene.background = new THREE.Color(0x03050a);
  scene.fog = new THREE.FogExp2(0x03060c, 0.022);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Museum Optical Chamber Lighting Rig (2900K Filament Gold vs 7800K Two-Way Mirror Sapphire) ---
  const hemiLight = new THREE.HemisphereLight(0x4c88d8, 0x1a120a, 0.78);
  scene.add(hemiLight);

  const warmCenterPt = new THREE.PointLight(0xffb856, 30.0, 26.0, 1.4);
  warmCenterPt.position.set(0, 3.6, -2.5);
  scene.add(warmCenterPt);

  const deepSapphirePt = new THREE.PointLight(0x2c88ff, 26.0, 32.0, 1.35);
  deepSapphirePt.position.set(0, 3.6, -16.0);
  scene.add(deepSapphirePt);

  // --- Shared Module 1: Endless Silvered Mirror Floor Basin (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  const mirrorFloorPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'wet-stone',
    rippleIntensity: 0.02,
    reflectStrength: 0.94,
    roughnessScale: 0.07,
    distortion: 0.0015,
    baseColor: new THREE.Color(0x04070e),
    fogColor: new THREE.Color(0x03060c),
    fogDensity: 0.022,
    accentLightPos: new THREE.Vector3(0.0, 3.6, -5.0),
    accentLightColor: new THREE.Color(0xffb856),
    secondLightColor: new THREE.Color(0x3292ff),
  });
  track(mirrorFloorPack.material);

  const floorGeo = track(new THREE.PlaneGeometry(70, 90, 1, 1));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMesh = new THREE.Mesh(floorGeo, mirrorFloorPack.material);
  floorMesh.position.z = -18;
  scene.add(floorMesh);

  // --- Shared Module 2: Subtle Infinite Depth Haze (`volumetric-strata.js`) ---
  const depthMist = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 3.8, -32.0],
    size: [26, 12, 10],
    density: 0.16,
    steps: 16,
    colorA: new THREE.Color(0x164482),
    colorB: new THREE.Color(0xc8883a),
  }));
  depthMist.mesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(depthMist.mesh);

  // --- PBR Obsidian Catwalk Plinth & Brushed Bronze Guard Rails (Grounded Foreground!) ---
  const obsidianMat = track(new THREE.MeshStandardMaterial({
    color: 0x0b0e16,
    roughness: 0.18,
    metalness: 0.35,
  }));
  const bronzeMat = track(new THREE.MeshStandardMaterial({
    color: 0xba8b46,
    roughness: 0.28,
    metalness: 0.90,
  }));
  const catwalkGroup = new THREE.Group();
  scene.add(catwalkGroup);

  const walkway = new THREE.Mesh(track(new THREE.BoxGeometry(2.65, 0.16, 11.5)), obsidianMat);
  walkway.position.set(0, 0.08, 4.4);
  const trimL = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.22, 11.5)), bronzeMat);
  trimL.position.set(-1.34, 0.12, 4.4);
  const trimR = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.22, 11.5)), bronzeMat);
  trimR.position.set(1.34, 0.12, 4.4);
  catwalkGroup.add(walkway, trimL, trimR);

  // --- 12 Nested Receding Architectural Light-Frame Infinity Portals (Instanced!) ---
  const PORTAL_COUNT = 12;
  const portalW = 11.2;
  const portalH = 6.2;
  const frameBarHGeo = track(new THREE.BoxGeometry(portalW, 0.20, 0.22));
  const frameBarVGeo = track(new THREE.BoxGeometry(0.20, portalH, 0.22));
  const topBars = new THREE.InstancedMesh(frameBarHGeo, bronzeMat, PORTAL_COUNT);
  const leftBars = new THREE.InstancedMesh(frameBarVGeo, bronzeMat, PORTAL_COUNT);
  const rightBars = new THREE.InstancedMesh(frameBarVGeo, bronzeMat, PORTAL_COUNT);

  // Inner optical edge-lit diffuser strips along each portal with multi-bounce mirror attenuation & transient strobe!
  const stripGeo = track(new THREE.BoxGeometry(1.0, 1.0, 0.08));
  const stripCount = PORTAL_COUNT * 3;
  const aStripMeta = new Float32Array(stripCount * 3); // x: bounceIdx, y: side(0=top,1=left,2=right), z: normDepth
  const stripMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.5 },
      uSub: { value: 0.35 },
      uTransient: { value: 0.0 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
      uAudioSpectrumTex: { value: library.noiseLut },
      uSpectrumHead: { value: 0.0 },
    },
    vertexShader: `
      attribute vec3 aStripMeta;
      varying vec3 vMeta;
      varying vec2 vUv;
      void main() {
        vMeta = aStripMeta;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uSub;
      uniform float uTransient;
      uniform float uCentroid;
      uniform float uRigGain;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uSpectrumHead;
      varying vec3 vMeta;
      varying vec2 vUv;
      void main() {
        float k = vMeta.x;
        float depthNorm = vMeta.z;
        // Softly attenuate top-edge diffuser strips & front portal so zero top-edge white hotspot occurs
        float topAtten = vMeta.y < 0.5 ? 0.52 : 1.0;
        float frontSoft = smoothstep(-0.2, 1.2, k);
        float baseR = pow(0.86, k);
        vec3 glassShift = vec3(exp(-0.065 * k), exp(-0.032 * k), exp(-0.024 * k));
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(depthNorm * 0.85 + 0.05, 0.02, 0.96), fract(uSpectrumHead))).r;

        // Traveling portal strobe pulse rushing down the mirror tunnel on uTransient!
        float pulsePos = fract(uTime * 0.85);
        float strobe = exp(-abs(depthNorm - pulsePos) * 14.0) * (0.45 + uTransient * 2.1);
        float wave = 0.62 + 0.38 * sin(k * 0.78 - uTime * 2.6);

        vec3 warmGold = vec3(1.52, 0.98, 0.42);
        vec3 mirrorCyan = vec3(0.28, 0.88, 1.56);
        vec3 col = mix(warmGold, mirrorCyan, clamp(depthNorm * 0.78 + (uCentroid - 0.42) * 0.45, 0.0, 0.92));
        float gain = baseR * (0.54 + spec * 0.58 + uSub * 0.25 + strobe) * wave * uRigGain * topAtten * (0.58 + 0.42 * frontSoft);
        gl_FragColor = vec4(clamp(col * glassShift * gain, vec3(0.0), vec3(3.2)), 1.0);
      }
    `,
  }));
  const stripInst = new THREE.InstancedMesh(stripGeo, stripMat, stripCount);

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < PORTAL_COUNT; i++) {
    const pz = 0.8 - i * 3.1;
    _q.identity();
    _s.set(1, 1, 1);
    _v.set(0, portalH, pz);
    _m.compose(_v, _q, _s);
    topBars.setMatrixAt(i, _m);

    _v.set(-portalW * 0.5, portalH * 0.5, pz);
    _m.compose(_v, _q, _s);
    leftBars.setMatrixAt(i, _m);

    _v.set(portalW * 0.5, portalH * 0.5, pz);
    _m.compose(_v, _q, _s);
    rightBars.setMatrixAt(i, _m);

    const dn = i / (PORTAL_COUNT - 1);
    _v.set(0, portalH - 0.14, pz + 0.06);
    _s.set(portalW - 0.36, 0.075, 1.0);
    _m.compose(_v, _q, _s);
    stripInst.setMatrixAt(i * 3, _m);
    aStripMeta.set([i, 0, dn], i * 9);

    _v.set(-portalW * 0.5 + 0.14, portalH * 0.5, pz + 0.06);
    _s.set(0.08, portalH - 0.24, 1.0);
    _m.compose(_v, _q, _s);
    stripInst.setMatrixAt(i * 3 + 1, _m);
    aStripMeta.set([i, 1, dn], i * 9 + 3);

    _v.set(portalW * 0.5 - 0.14, portalH * 0.5, pz + 0.06);
    _s.set(0.08, portalH - 0.24, 1.0);
    _m.compose(_v, _q, _s);
    stripInst.setMatrixAt(i * 3 + 2, _m);
    aStripMeta.set([i, 2, dn], i * 9 + 6);
  }
  stripGeo.setAttribute('aStripMeta', new THREE.InstancedBufferAttribute(aStripMeta, 3));
  topBars.instanceMatrix.needsUpdate = true;
  leftBars.instanceMatrix.needsUpdate = true;
  rightBars.instanceMatrix.needsUpdate = true;
  stripInst.instanceMatrix.needsUpdate = true;
  scene.add(topBars, leftBars, rightBars, stripInst);

  const mergedPortalMat = track(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    metalness: 0.82,
    roughness: 0.26,
  }));
  mergeStaticLegacyObjects(scene, [
    { mesh: walkway, color: 0x0b0e16 },
    { mesh: trimL, color: 0xba8b46 },
    { mesh: trimR, color: 0xba8b46 },
    { mesh: topBars, color: 0xba8b46 },
    { mesh: leftBars, color: 0xba8b46 },
    { mesh: rightBars, color: 0xba8b46 },
  ], mergedPortalMat, track);

  // --- 480 Low-Poly Instanced Kusama Murano Orbs (8x5x12, 8x6 segs -> ~6.5x triangle reduction!) ---
  const NX = 8;
  const NY = 5;
  const NZ = 12;
  const ORB_COUNT = NX * NY * NZ;
  const orbGeo = track(new THREE.SphereGeometry(0.066, 8, 6));
  const aOrbData = new Float32Array(ORB_COUNT * 4);

  const orbMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.5 },
      uSub: { value: 0.35 },
      uFlux: { value: 0.2 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
      uAudioSpectrumTex: { value: library.noiseLut },
      uSpectrumHead: { value: 0.0 },
    },
    vertexShader: `
      attribute vec4 aOrbData;
      uniform float uTime;
      uniform float uSub;
      uniform float uFlux;
      varying vec4 vData;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vData = aOrbData;
        float bob = sin(uTime * 0.95 + aOrbData.z) * 0.11;
        float pulseScale = 0.88 + 0.24 * sin(uTime * 1.6 - aOrbData.x * 0.58 + aOrbData.z) + uSub * 0.18 + uFlux * 0.22;
        vec3 pos = position * pulseScale;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(pos, 1.0);
        worldPos.y += bob;
        vec4 mv = viewMatrix * worldPos;
        vViewPos = -mv.xyz;
        vNormalV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uFlux;
      uniform float uCentroid;
      uniform float uRigGain;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uSpectrumHead;
      varying vec4 vData;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        float k = vData.x;
        float rNorm = vData.y;
        float seed = vData.w;
        vec3 N = normalize(vNormalV);
        vec3 V = normalize(vViewPos);
        float ndv = max(0.0, dot(N, V));

        float bounceR = pow(0.89, k);
        vec3 glassTint = vec3(exp(-0.048 * k), exp(-0.022 * k), exp(-0.016 * k));

        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(rNorm * 0.82 + 0.05, 0.02, 0.96), fract(uSpectrumHead))).r;
        float wave = fract(uTime * 0.85);
        float strobe = exp(-abs((k / 11.0) - wave) * 10.0) * uFlux * 1.4;
        float shimmer = 0.68 + 0.32 * sin(uTime * 1.8 - k * 0.65 + vData.z);

        vec3 cGold = vec3(1.75, 1.16, 0.48);
        vec3 cIvory = vec3(1.70, 1.56, 1.24);
        vec3 cSapphire = vec3(0.30, 0.86, 1.72);
        vec3 baseCol = mix(cGold, cIvory, smoothstep(0.25, 0.70, seed));
        baseCol = mix(baseCol, cSapphire, smoothstep(0.68, 0.96, seed) + clamp((uCentroid - 0.45) * 0.5, 0.0, 0.35));

        float core = pow(max(1e-5, ndv), 1.45);
        float rim = pow(max(1e-5, 1.0 - ndv), 2.5);
        float lum = bounceR * (0.56 + spec * 0.82 + uEnergy * 0.32 + strobe) * shimmer * uRigGain;
        vec3 col = baseCol * glassTint * (core * 1.15 + rim * 0.52) * lum;
        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(3.4)), 1.0);
      }
    `,
  }));

  const orbInst = new THREE.InstancedMesh(orbGeo, orbMat, ORB_COUNT);
  let idx = 0;
  for (let iz = 0; iz < NZ; iz++) {
    const z = 0.2 - iz * 2.95;
    for (let iy = 0; iy < NY; iy++) {
      const y = 0.95 + iy * 1.05;
      for (let ix = 0; ix < NX; ix++) {
        const xn = (ix / (NX - 1)) * 2.0 - 1.0;
        const spreadX = xn * 6.6 + (Math.abs(xn) < 0.36 ? Math.sign(xn || 1) * 1.45 : 0.0);
        const jitterX = (rand() - 0.5) * 0.32;
        const jitterY = (rand() - 0.5) * 0.24;
        const jitterZ = (rand() - 0.5) * 0.28;
        const sc = 0.70 + rand() * 0.52;
        _q.identity();
        _v.set(spreadX + jitterX, y + jitterY, z + jitterZ);
        _s.setScalar(sc);
        _m.compose(_v, _q, _s);
        orbInst.setMatrixAt(idx, _m);
        const rNorm = Math.min(1.0, Math.hypot(xn, (iy / (NY - 1)) * 2 - 1) / 1.42);
        aOrbData.set([iz, rNorm, rand() * Math.PI * 2, rand()], idx * 4);
        idx++;
      }
    }
  }
  orbGeo.setAttribute('aOrbData', new THREE.InstancedBufferAttribute(aOrbData, 4));
  orbInst.instanceMatrix.needsUpdate = true;
  scene.add(orbInst);

  const lookTarget = new THREE.Vector3(0, 3.15, -26.0);

  return {
    id: 'infinity-mirror',
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    exposure: 0.95,
    cameraConfig: { fov: 48, near: 0.2, far: 260, minDist: 7.5, maxDist: 16.5, baseDist: 11.2 },
    bloom: { strength: 0.28, radius: 0.26, threshold: 1.48 },
    getSceneMetrics: () => ({
      heroType: 'infinity-mirror-room',
      recedingPortals: PORTAL_COUNT,
      muranoOrbs: ORB_COUNT,
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesDiegeticEq: true,
    }),
    preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
      planarRefl.render(renderer, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, audioTextures, stageRig = 0 }) {
      const framing = computeBatch5CameraFraming(aspect, {
        heroHalfWidth: 6.4,
        heroHalfHeight: 4.1,
        vFovDeg: 48,
        minDist: 9.8,
        maxDist: 15.6,
      });

      const sub = b.punchGroove ?? b.subEnergy ?? b.subBass ?? 0;
      const flux = b.spectralFlux ?? 0;
      const trans = b.fastTransient ?? flux;
      const energy = b.macroEnvelope ?? b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.22 : stageRig === 2 ? 1.14 : stageRig === 3 ? 0.84 : 1.0;

      if (audioTextures?.spectrumTex) {
        stripMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        stripMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
        orbMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        orbMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
      }

      stripMat.uniforms.uTime.value = b.simTime;
      stripMat.uniforms.uEnergy.value = energy;
      stripMat.uniforms.uSub.value = sub;
      stripMat.uniforms.uTransient.value = trans;
      stripMat.uniforms.uCentroid.value = centroid;
      stripMat.uniforms.uRigGain.value = rigGain;

      orbMat.uniforms.uTime.value = b.simTime;
      orbMat.uniforms.uEnergy.value = energy;
      orbMat.uniforms.uSub.value = sub;
      orbMat.uniforms.uFlux.value = Math.min(1.6, flux * 0.55 + trans * 1.45);
      orbMat.uniforms.uCentroid.value = centroid;
      orbMat.uniforms.uRigGain.value = rigGain;

      warmCenterPt.intensity = (24.0 + sub * 14.0 + trans * 12.0) * rigGain;
      deepSapphirePt.intensity = (22.0 + centroid * 14.0 + energy * 10.0) * rigGain;

      mirrorFloorPack.uniforms.uTime.value = b.simTime;
      mirrorFloorPack.uniforms.uAudioEnergy.value = 0.36 + energy * 0.65;

      depthMist.uniforms.uTime.value = b.simTime;
      depthMist.uniforms.uAudioEnergy.value = 0.28 + energy * 0.60;
      depthMist.uniforms.uHighShimmer.value = Math.min(1.2, flux + trans * 0.8);

      const camYaw = Math.sin(b.slowTime * 0.14) * 0.14 + yaw * 0.28;
      const camPitch = Math.cos(b.slowTime * 0.12) * 0.03 + pitch * 0.14;
      camera.position.set(
        Math.sin(camYaw) * 2.1 + b.tremorX * 0.18,
        2.85 + camPitch * 1.0 + Math.sin(b.slowTime * 0.22) * 0.12 + b.tremorY * 0.16,
        framing.distance - 0.8
      );
      lookTarget.set(Math.sin(camYaw) * -1.4, 3.15, -28.0);
      camera.lookAt(lookTarget);
      camera.updateMatrixWorld();

      return {
        godRayX: 0.50,
        godRayY: 0.52,
        godRayStrength: (0.04 + trans * 0.06 + sub * 0.04) * rigGain,
        godRayColor: 0xffc670,
        godRayDecay: 0.925,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// 4. KINETIC LED CHANDELIER (`cin3d-kinetic-chandelier`, Tier 2 Sculptural)
// ============================================================================
export function buildKineticChandelierScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x05070c);
  scene.fog = new THREE.FogExp2(0x06080f, 0.016);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Museum Atrium Lighting Rig (3000K Warm Champagne-Gold vs 7600K Cool Skylight Slate) ---
  const hemiLight = new THREE.HemisphereLight(0x5a84c6, 0x1e160d, 0.85);
  scene.add(hemiLight);

  const canopyWarmPt = new THREE.PointLight(0xffb858, 12.0, 22.0, 1.55);
  canopyWarmPt.position.set(0, 4.6, 0.5);
  scene.add(canopyWarmPt);

  const rimSlateL = new THREE.DirectionalLight(0x6496de, 1.35);
  rimSlateL.position.set(-9.0, 8.0, 6.0);
  scene.add(rimSlateL);

  const warmFloorBounce = new THREE.PointLight(0xffa23e, 9.0, 16.0, 1.55);
  warmFloorBounce.position.set(0, 1.6, 0);
  scene.add(warmFloorBounce);

  // --- Shared Module 1: Honed Black-Marble Grand Atrium Floor (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.01,
  }));

  const marblePack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'wet-stone',
    rippleIntensity: 0.025,
    reflectStrength: 0.84,
    roughnessScale: 0.15,
    distortion: 0.0025,
    baseColor: new THREE.Color(0x090b12),
    fogColor: new THREE.Color(0x06080f),
    fogDensity: 0.016,
    accentLightPos: new THREE.Vector3(0.0, 5.2, 0.0),
    accentLightColor: new THREE.Color(0xffc466),
    secondLightColor: new THREE.Color(0x5288d4),
  });
  track(marblePack.material);

  const floorGeo = track(new THREE.PlaneGeometry(66, 66, 1, 1));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMesh = new THREE.Mesh(floorGeo, marblePack.material);
  scene.add(floorMesh);

  // --- Shared Module 2: Grand Atrium Volumetric Mist (`volumetric-strata.js`) ---
  const atriumMist = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 4.6, -15.5],
    size: [32, 14, 10],
    density: 0.18,
    steps: 18,
    colorA: new THREE.Color(0x223c6a),
    colorB: new THREE.Color(0xd89c46),
  }));
  scene.add(atriumMist.mesh);

  // --- PBR Atrium Architectural Materials ---
  const satinBrassMat = track(new THREE.MeshStandardMaterial({
    color: 0xd4a454,
    roughness: 0.24,
    metalness: 0.92,
  }));
  const darkBronzeMat = track(new THREE.MeshStandardMaterial({
    color: 0x26201c,
    roughness: 0.42,
    metalness: 0.78,
  }));
  const atriumStoneMat = track(new THREE.MeshStandardMaterial({
    color: 0x1e212a,
    roughness: 0.78,
    metalness: 0.06,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
  }));
  const steelCableMat = track(new THREE.MeshBasicMaterial({
    color: 0x8ea0b8,
    transparent: true,
    opacity: 0.42,
  }));
  const brassCoveGlowMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.18, 0.82, 0.36),
  }));

  // Inset Concentric Brass Floor Medallion beneath Chandelier (offset +0.018 above floor!)
  atriumMist.mesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  const medallionOuter = new THREE.Mesh(track(new THREE.RingGeometry(4.15, 4.38, 64)), satinBrassMat);
  medallionOuter.layers.set(REFLECTION_EXCLUDE_LAYER);
  medallionOuter.rotation.x = -Math.PI * 0.5;
  medallionOuter.position.y = 0.018;
  const medallionInner = new THREE.Mesh(track(new THREE.RingGeometry(2.15, 2.28, 48)), satinBrassMat);
  medallionInner.layers.set(REFLECTION_EXCLUDE_LAYER);
  medallionInner.rotation.x = -Math.PI * 0.5;
  medallionInner.position.y = 0.019;
  scene.add(medallionOuter, medallionInner);

  // 8 Fluted Atrium Columns Framing 4:3 -> 32:9 Wings
  const colPositions = [
    [-8.6, -4.5], [8.6, -4.5],
    [-11.8, -1.2], [11.8, -1.2],
    [-8.6, 3.2], [8.6, 3.2],
    [-5.8, -8.5], [5.8, -8.5],
  ];
  const colGeo = track(new THREE.CylinderGeometry(0.46, 0.52, 11.2, 16));
  const colRingGeo = track(new THREE.TorusGeometry(0.54, 0.055, 10, 24));
  const colInst = new THREE.InstancedMesh(colGeo, atriumStoneMat, colPositions.length);
  colInst.layers.set(REFLECTION_EXCLUDE_LAYER);
  const colRingInst = new THREE.InstancedMesh(colRingGeo, satinBrassMat, colPositions.length);
  colRingInst.layers.set(REFLECTION_EXCLUDE_LAYER);

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _e = new THREE.Euler();

  for (let i = 0; i < colPositions.length; i++) {
    const [cx, cz] = colPositions[i];
    _q.identity();
    _v.set(cx, 5.6, cz);
    _m.compose(_v, _q, _s);
    colInst.setMatrixAt(i, _m);

    _e.set(Math.PI * 0.5, 0, 0);
    _q.setFromEuler(_e);
    _v.set(cx, 0.45, cz);
    _m.compose(_v, _q, _s);
    colRingInst.setMatrixAt(i, _m);
  }
  colInst.instanceMatrix.needsUpdate = true;
  colRingInst.instanceMatrix.needsUpdate = true;
  scene.add(colInst, colRingInst);

  const mergedAtriumMat = track(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.52,
    metalness: 0.38,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
  }));
  const mergedAtriumMesh = mergeStaticLegacyObjects(scene, [
    { mesh: medallionOuter, useMaterialColor: true },
    { mesh: medallionInner, useMaterialColor: true },
    { mesh: colInst, useMaterialColor: true },
    { mesh: colRingInst, useMaterialColor: true },
  ], mergedAtriumMat, track);
  mergedAtriumMesh?.layers.set(REFLECTION_EXCLUDE_LAYER);

  // --- Monumental Stepped Brushed-Brass Ceiling Winch Canopy (y = 7.45) ---
  const CANOPY_Y = 7.45;
  const canopyGroup = new THREE.Group();
  canopyGroup.position.y = CANOPY_Y;
  scene.add(canopyGroup);

  const canopyOuter = new THREE.Mesh(track(new THREE.CylinderGeometry(4.55, 4.72, 0.34, 48)), darkBronzeMat);
  const canopyBrassRing = new THREE.Mesh(track(new THREE.TorusGeometry(4.52, 0.12, 14, 64)), satinBrassMat);
  canopyBrassRing.rotation.x = Math.PI * 0.5;
  canopyBrassRing.position.y = -0.14;
  const canopyMid = new THREE.Mesh(track(new THREE.CylinderGeometry(3.25, 3.45, 0.24, 40)), darkBronzeMat);
  canopyMid.position.y = -0.22;
  const canopyInnerRing = new THREE.Mesh(track(new THREE.TorusGeometry(3.28, 0.06, 12, 56)), satinBrassMat);
  canopyInnerRing.rotation.x = Math.PI * 0.5;
  canopyInnerRing.position.y = -0.34;
  const canopyInner = new THREE.Mesh(track(new THREE.CylinderGeometry(1.72, 1.88, 0.20, 32)), darkBronzeMat);
  canopyInner.position.y = -0.36;
  const coveRing = new THREE.Mesh(track(new THREE.TorusGeometry(4.32, 0.042, 10, 64)), brassCoveGlowMat);
  coveRing.rotation.x = Math.PI * 0.5;
  coveRing.position.y = -0.18;
  canopyGroup.add(canopyOuter, canopyBrassRing, canopyMid, canopyInnerRing, canopyInner, coveRing);

  const mergedCanopyMat = track(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    metalness: 0.86,
    roughness: 0.30,
  }));
  mergeStaticLegacyObjects(canopyGroup, [
    { mesh: canopyOuter, useMaterialColor: true },
    { mesh: canopyMid, useMaterialColor: true },
    { mesh: canopyInner, useMaterialColor: true },
    { mesh: canopyBrassRing, useMaterialColor: true },
    { mesh: canopyInnerRing, useMaterialColor: true },
  ], mergedCanopyMat, track);

  // --- 256 Individually Articulated Kinetic Crystal-Glass & Satin-Brass Pendants (8 Harmonic Rings!) ---
  const ringCounts = [8, 16, 24, 28, 36, 40, 48, 56]; // Total = 256 pendants!
  const PENDANT_COUNT = ringCounts.reduce((a, b) => a + b, 0);
  const pendants = [];
  for (let rIdx = 0; rIdx < ringCounts.length; rIdx++) {
    const count = ringCounts[rIdx];
    const ringNorm = rIdx / (ringCounts.length - 1);
    const radius = 0.58 + ringNorm * 3.62;
    for (let k = 0; k < count; k++) {
      const angle = (k / count) * Math.PI * 2 + rIdx * 0.21;
      pendants.push({
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius,
        ringIdx: rIdx,
        ringNorm,
        angle,
      });
    }
  }

  // Faceted Crystal Teardrop LatheGeometry (12-segment optical crystal bulb!)
  const crystalPts = [
    new THREE.Vector2(0.001, -0.26),
    new THREE.Vector2(0.085, -0.16),
    new THREE.Vector2(0.125, -0.02),
    new THREE.Vector2(0.105, 0.14),
    new THREE.Vector2(0.055, 0.22),
  ];
  const crystalGeo = track(new THREE.LatheGeometry(crystalPts, 8));
  const crystalMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vNormV;
      varying vec3 vViewPos;
      varying vec3 vInstCol;
      varying float vLocalY;
      void main() {
        #ifdef USE_INSTANCING_COLOR
          vInstCol = instanceColor;
        #else
          vInstCol = vec3(1.0);
        #endif
        vLocalY = position.y;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec3 vNormV;
      varying vec3 vViewPos;
      varying vec3 vInstCol;
      varying float vLocalY;
      void main() {
        vec3 N = normalize(vNormV);
        vec3 V = normalize(vViewPos);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(max(1e-5, 1.0 - ndv), 2.8);
        float filament = exp(-pow(vLocalY * 8.2, 2.0)) * pow(max(1e-5, ndv), 2.4);
        vec3 L1 = normalize(vec3(-0.35, 0.85, 0.45));
        vec3 L2 = normalize(vec3(0.55, 0.35, 0.72));
        float spec = pow(max(1e-5, dot(N, normalize(L1 + V))), 64.0) + pow(max(1e-5, dot(N, normalize(L2 + V))), 48.0) * 0.55;
        vec3 darkGlass = vInstCol * (0.24 + 0.32 * ndv);
        vec3 warmFilament = vInstCol * filament * 1.18;
        vec3 col = darkGlass + warmFilament + vec3(0.85, 0.92, 1.15) * (fresnel * 0.32 + spec * 0.65);
        gl_FragColor = vec4(clamp(col * uRigGain, vec3(0.0), vec3(4.0)), 1.0);
      }
    `,
  }));

  const capGeo = track(new THREE.CylinderGeometry(0.062, 0.072, 0.14, 8));
  const cableGeo = track(new THREE.CylinderGeometry(0.0085, 0.0085, 1.0, 4));

  const crystalInst = new THREE.InstancedMesh(crystalGeo, crystalMat, PENDANT_COUNT);
  const capInst = new THREE.InstancedMesh(capGeo, satinBrassMat, PENDANT_COUNT);
  const cableInst = new THREE.InstancedMesh(cableGeo, steelCableMat, PENDANT_COUNT);
  cableInst.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(crystalInst, capInst, cableInst);

  const _c = new THREE.Color();
  const lookTarget = new THREE.Vector3(0, 3.85, 0);

  return {
    id: 'kinetic-chandelier',
    scaleTier: SCALE_TIERS.TIER_2_FLUID,
    exposure: 0.96,
    cameraConfig: { fov: 45, near: 0.2, far: 260, minDist: 10.6, maxDist: 18.5, baseDist: 13.4 },
    bloom: { strength: 0.24, radius: 0.24, threshold: 1.38 },
    getSceneMetrics: () => ({
      heroType: 'kinetic-led-chandelier',
      pendantCount: PENDANT_COUNT,
      harmonicRings: ringCounts.length,
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesDiegeticEq: true,
    }),
    preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
      planarRefl.render(renderer, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, audioData, stageRig = 0 }) {
      const framing = computeBatch5CameraFraming(aspect, {
        heroHalfWidth: 7.2,
        heroHalfHeight: 4.9,
        vFovDeg: 45,
        minDist: 11.4,
        maxDist: 18.8,
      });

      const groove = b.punchGroove ?? b.subEnergy ?? b.subBass ?? 0;
      const flux = b.spectralFlux ?? 0;
      const trans = b.fastTransient ?? flux;
      const energy = b.macroEnvelope ?? b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.22 : stageRig === 2 ? 1.14 : stageRig === 3 ? 0.84 : 1.0;

      const bands64 = b.bands64;
      const bars = audioData?.bars;
      const barLen = bars ? bars.length : 0;
      const baseHeight = 3.55;
      const chaseAngle = (b.simTime * 3.8) % (Math.PI * 2);

      for (let i = 0; i < PENDANT_COUNT; i++) {
        const p = pendants[i];
        let bandE = energy;
        if (bands64 && bands64.length >= 16) {
          const bIdx = Math.min(bands64.length - 1, Math.floor((p.ringIdx / ringCounts.length) * 48));
          bandE = Math.min(1.6, (bands64[bIdx] || 0) * 1.25 + energy * 0.30);
        } else if (barLen > 0) {
          const bIdx = Math.min(barLen - 1, Math.floor((p.ringIdx / ringCounts.length) * barLen * 0.72));
          bandE = Math.min(1.5, (bars[bIdx] || 0) * 1.15 + energy * 0.35);
        }

        // Traveling radial punchGroove ripple + rapid fastTransient azimuthal strobe chase!
        const ripple = Math.sin(p.ringNorm * 8.5 - b.simTime * 5.6) * groove * 0.48;
        const dAng = Math.abs(Math.atan2(Math.sin(p.angle - chaseAngle), Math.cos(p.angle - chaseAngle)));
        const strobeChase = Math.exp(-dAng * dAng * 4.5) * trans * 1.85;

        const kin = computeKineticChandelierHeight(p.ringNorm, p.angle, b.simTime, bandE, Math.min(1.6, flux + trans * 0.8));
        const py = Math.max(1.35, Math.min(CANOPY_Y - 0.85, baseHeight + kin.yOffset * 1.18 + ripple + groove * (1.0 - p.ringNorm) * 0.45));

        _q.identity();
        _s.set(1, 1, 1);
        _v.set(p.x, py, p.z);
        _m.compose(_v, _q, _s);
        crystalInst.setMatrixAt(i, _m);

        _v.set(p.x, py + 0.26, p.z);
        _m.compose(_v, _q, _s);
        capInst.setMatrixAt(i, _m);

        const cableTop = CANOPY_Y - 0.16;
        const cableLen = Math.max(0.2, cableTop - (py + 0.30));
        _v.set(p.x, py + 0.30 + cableLen * 0.5, p.z);
        _s.set(1, cableLen, 1);
        _m.compose(_v, _q, _s);
        cableInst.setMatrixAt(i, _m);

        const crestT = Math.max(0, Math.min(1, (py - 3.9) * 0.55 + (centroid - 0.45) * 0.35 + strobeChase * 0.25));
        const g = 0.54 + Math.min(1.65, kin.filamentGlow * 0.45 + strobeChase * 0.92);
        _c.setRGB(
          (1.12 * (1 - crestT) + 0.42 * crestT) * g,
          (0.66 * (1 - crestT) + 0.80 * crestT) * g,
          (0.22 * (1 - crestT) + 1.24 * crestT) * g
        );
        crystalInst.setColorAt(i, _c);
      }
      crystalInst.instanceMatrix.needsUpdate = true;
      if (crystalInst.instanceColor) crystalInst.instanceColor.needsUpdate = true;
      capInst.instanceMatrix.needsUpdate = true;
      cableInst.instanceMatrix.needsUpdate = true;

      crystalMat.uniforms.uCentroid.value = centroid;
      crystalMat.uniforms.uRigGain.value = rigGain;

      canopyWarmPt.intensity = (11.0 + groove * 6.0 + energy * 4.5 + trans * 4.0) * rigGain;
      warmFloorBounce.intensity = (8.0 + energy * 5.0 + groove * 3.5) * rigGain;

      marblePack.uniforms.uTime.value = b.simTime;
      marblePack.uniforms.uAudioEnergy.value = 0.38 + energy * 0.68;

      atriumMist.uniforms.uTime.value = b.simTime;
      atriumMist.uniforms.uAudioEnergy.value = 0.22 + energy * 0.42;
      atriumMist.uniforms.uHighShimmer.value = Math.min(1.2, flux + trans * 0.8);

      const camYaw = Math.sin(b.slowTime * 0.16) * 0.26 + yaw * 0.40;
      const camPitch = Math.cos(b.slowTime * 0.12) * 0.04 + pitch * 0.18;
      const dist = framing.distance;
      camera.position.set(
        Math.sin(camYaw) * dist + b.tremorX * 0.22,
        3.55 + camPitch * 1.4 + Math.sin(b.slowTime * 0.24) * 0.14 + b.tremorY * 0.18,
        Math.cos(camYaw) * dist
      );
      lookTarget.set(0, 3.85, 0);
      camera.lookAt(lookTarget);
      camera.updateMatrixWorld();

      return {
        godRayX: 0.50,
        godRayY: 0.62,
        godRayStrength: (0.018 + trans * 0.028 + groove * 0.016) * rigGain,
        godRayColor: 0xffc86a,
        godRayDecay: 0.92,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// SCENE 1: QUANTUM BLOCH SPHERE (`cin3d-quantum-bloch`) — TIER 1
// ============================================================================
export function buildQuantumBlochScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x040710);
  scene.fog = new THREE.FogExp2(0x040812, 0.020);
  scene.environment = library.envRT.texture;

  // --- Warm OFHC Cryo-Gold vs Superconducting Cobalt-Cyan Lighting Rig ---
  const hemiLight = new THREE.HemisphereLight(0x4a82cc, 0x18120c, 0.72);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xffcb82, 1.85);
  keyLight.position.set(10.0, 14.0, 11.0);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x3cb8ff, 1.65);
  rimLight.position.set(-12.0, 9.0, -8.0);
  scene.add(rimLight);

  const coreLight = new THREE.PointLight(0x28d4ff, 18.0, 20.0, 1.55);
  coreLight.position.set(0.0, 4.1, 0.0);
  scene.add(coreLight);

  const flangeLight = new THREE.PointLight(0xffb454, 14.0, 18.0, 1.6);
  flangeLight.position.set(0.0, 8.2, 0.6);
  scene.add(flangeLight);

  // --- Shared Module 1: Honed Obsidian Optical-Bench Mirror Floor (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.01,
  }));

  const benchFloorPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.brushedMetal.normalMap,
    roughnessMap: library.brushedMetal.roughnessMap,
    mode: 'glacial-water',
    rippleIntensity: 0.015,
    reflectStrength: 0.82,
    roughnessScale: 0.16,
    distortion: 0.002,
    baseColor: new THREE.Color(0x050811),
    fogColor: new THREE.Color(0x040812),
    fogDensity: 0.018,
    accentLightPos: new THREE.Vector3(0.0, 4.1, 0.0),
    accentLightColor: new THREE.Color(0x28d4ff),
    secondLightColor: new THREE.Color(0xffb454),
  });
  track(benchFloorPack.material);

  const floorGeo = track(new THREE.PlaneGeometry(64, 64, 1, 1));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMesh = new THREE.Mesh(floorGeo, benchFloorPack.material);
  scene.add(floorMesh);

  // --- Shared Module 2: Cryogenic Liquid-Helium Vapor Mist (`volumetric-strata.js`) ---
  const cryoMist = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 3.8, -11.5],
    size: [28, 11, 9],
    density: 0.16,
    steps: 18,
    colorA: new THREE.Color(0x16447c),
    colorB: new THREE.Color(0x705226),
  }));
  cryoMist.mesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(cryoMist.mesh);

  // --- PBR Laboratory Materials (Using new `library.brushedMetal`) ---
  const cryoGoldMat = track(new THREE.MeshPhysicalMaterial({
    color: 0xdca54a,
    roughness: 0.22,
    metalness: 0.94,
    clearcoat: 0.45,
    normalMap: library.brushedMetal.normalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughnessMap: library.brushedMetal.roughnessMap,
  }));

  const darkTitaniumMat = track(new THREE.MeshStandardMaterial({
    color: 0x1c2230,
    roughness: 0.36,
    metalness: 0.84,
    normalMap: library.brushedMetal.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughnessMap: library.brushedMetal.roughnessMap,
  }));

  const copperCoaxMat = track(new THREE.MeshStandardMaterial({
    color: 0xb86d3c,
    roughness: 0.28,
    metalness: 0.92,
  }));

  const matteChamberMat = track(new THREE.MeshStandardMaterial({
    color: 0x0d111a,
    roughness: 0.84,
    metalness: 0.18,
    normalMap: library.brutalistConcrete.normalMap,
    normalScale: new THREE.Vector2(0.20, 0.20),
  }));

  const staticCryoGoldParts = [];
  const staticDarkTitaniumParts = [];
  const staticCopperCoaxParts = [];

  // --- Cryostat Chamber Outer Architectural Pillars (32:9 Framing Wings) ---
  const pillarGeo = track(new THREE.CylinderGeometry(0.42, 0.48, 12.0, 20));
  const collarGeo = track(new THREE.TorusGeometry(0.54, 0.06, 12, 28));
  const pillarXs = [-11.5, -7.2, 7.2, 11.5];
  const pillarZs = [-6.2, -3.4, -3.4, -6.2];
  for (let i = 0; i < pillarXs.length; i++) {
    const p = new THREE.Mesh(pillarGeo, darkTitaniumMat);
    p.position.set(pillarXs[i], 6.0, pillarZs[i]);
    scene.add(p);
    staticDarkTitaniumParts.push(p);
    for (const cy of [0.35, 3.8, 7.8]) {
      const col = new THREE.Mesh(collarGeo, cryoGoldMat);
      col.rotation.x = Math.PI * 0.5;
      col.position.set(pillarXs[i], cy, pillarZs[i]);
      scene.add(col);
      staticCryoGoldParts.push(col);
    }
  }

  // --- Overhead Dilution Refrigerator Multi-Stage Gold Cryostat Canopy (5-Part Assembly) ---
  const cryoGroup = new THREE.Group();
  cryoGroup.position.set(0, 7.9, 0);
  scene.add(cryoGroup);

  const stageRadii = [4.4, 3.45, 2.55];
  const stageYs = [1.45, 0.65, -0.05];
  for (let s = 0; s < stageRadii.length; s++) {
    const plate = new THREE.Mesh(
      track(new THREE.CylinderGeometry(stageRadii[s], stageRadii[s] * 0.97, 0.22, 48)),
      s === 0 ? darkTitaniumMat : cryoGoldMat
    );
    plate.position.y = stageYs[s];
    cryoGroup.add(plate);
    if (s === 0) staticDarkTitaniumParts.push(plate);
    else staticCryoGoldParts.push(plate);
  }

  // 6 vertical stainless/copper support rods & curved cryogenic coaxial microwave drive lines
  const rodGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 2.0, 12));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    const rod = new THREE.Mesh(rodGeo, darkTitaniumMat);
    rod.position.set(Math.cos(a) * 2.2, 0.72, Math.sin(a) * 2.2);
    cryoGroup.add(rod);
    staticDarkTitaniumParts.push(rod);

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 2.95, 1.35, Math.sin(a) * 2.95),
      new THREE.Vector3(Math.cos(a) * 3.15, 0.25, Math.sin(a) * 3.15),
      new THREE.Vector3(Math.cos(a) * 2.45, -0.85, Math.sin(a) * 2.45),
      new THREE.Vector3(Math.cos(a) * 2.10, -1.65, Math.sin(a) * 2.10),
    ]);
    const coaxMesh = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 24, 0.038, 8, false)), copperCoaxMat);
    cryoGroup.add(coaxMesh);
    staticCopperCoaxParts.push(coaxMesh);
  }

  // --- Grounded Optical-Bench Pedestal Ring directly beneath Bloch Sphere ---
  const baseStage = new THREE.Group();
  baseStage.position.set(0, 0.02, 0);
  scene.add(baseStage);
  const outerPlinth = new THREE.Mesh(track(new THREE.CylinderGeometry(3.8, 4.3, 0.34, 48)), darkTitaniumMat);
  outerPlinth.position.y = 0.17;
  const brassTrim = new THREE.Mesh(track(new THREE.TorusGeometry(3.82, 0.055, 12, 64)), cryoGoldMat);
  brassTrim.rotation.x = Math.PI * 0.5;
  brassTrim.position.y = 0.34;
  const innerWell = new THREE.Mesh(track(new THREE.CylinderGeometry(2.65, 2.85, 0.44, 48)), matteChamberMat);
  innerWell.position.y = 0.22;
  baseStage.add(outerPlinth, brassTrim, innerWell);
  staticDarkTitaniumParts.push(outerPlinth, innerWell);
  staticCryoGoldParts.push(brassTrim);

  // --- Diegetic 32-Sector Equatorial Quantum Spectrum Ring (`uAudioSpectrumTex`) ---
  const BAND_COUNT = 32;
  const bandBarGeo = track(new THREE.BoxGeometry(0.055, 0.34, 0.14));
  const bandBarUniforms = {
    uAudioSpectrumTex: { value: library.noiseLut },
    uEnergy: { value: 0.4 },
    uTime: { value: 0 },
  };
  const bandBarMat = track(new THREE.ShaderMaterial({
    uniforms: bandBarUniforms,
    vertexShader: `
      attribute float aBandIdx;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uEnergy;
      varying float vAmp;
      varying float vY;
      void main() {
        float amp = texture2D(uAudioSpectrumTex, vec2(clamp(aBandIdx, 0.02, 0.98), 0.5)).r;
        vAmp = amp;
        vY = clamp(position.y / 0.34 + 0.5, 0.0, 1.0);
        vec3 p = position;
        p.y = (p.y + 0.17) * (0.38 + amp * 2.4 + uEnergy * 0.42);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying float vAmp;
      varying float vY;
      void main() {
        vec3 baseCol = vec3(0.06, 0.32, 0.78);
        vec3 midCol = vec3(0.18, 0.84, 1.28);
        vec3 tipCol = vec3(1.36, 0.88, 0.32);
        vec3 col = mix(baseCol, midCol, smoothstep(0.0, 0.65, vY));
        col = mix(col, tipCol, smoothstep(0.62, 1.0, vY) * smoothstep(0.28, 0.88, vAmp));
        col *= (0.36 + vAmp * 0.95 + vY * 0.25);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const bandIdxArr = new Float32Array(BAND_COUNT);
  for (let i = 0; i < BAND_COUNT; i++) bandIdxArr[i] = i / (BAND_COUNT - 1);
  bandBarGeo.setAttribute('aBandIdx', new THREE.InstancedBufferAttribute(bandIdxArr, 1));
  const bandInst = new THREE.InstancedMesh(bandBarGeo, bandBarMat, BAND_COUNT);
  for (let i = 0; i < BAND_COUNT; i++) {
    const a = (i / BAND_COUNT) * Math.PI * 2;
    _vecA.set(Math.cos(a) * 3.35, 0.44, Math.sin(a) * 3.35);
    _quatA.setFromAxisAngle(_upY, -a);
    _scaleV.set(1, 1, 1);
    _mat4.compose(_vecA, _quatA, _scaleV);
    bandInst.setMatrixAt(i, _mat4);
  }
  bandInst.instanceMatrix.needsUpdate = true;
  bandInst.frustumCulled = false;
  bandInst.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(bandInst);

  // --- HERO: Monumental Suspended Quantum Bloch Sphere Assembly (y = 4.1, r = 2.65m) ---
  const blochGroup = new THREE.Group();
  blochGroup.position.set(0.0, 4.1, 0.0);
  scene.add(blochGroup);

  const SPHERE_R = 2.55;

  // 1. Machined Cryo-Gold Gimbal Meridians (Equatorial XY, XZ, YZ + Polar |0>/|1> Spires)
  const eqRing = new THREE.Mesh(track(new THREE.TorusGeometry(SPHERE_R * 1.18, 0.055, 16, 96)), cryoGoldMat);
  eqRing.rotation.x = Math.PI * 0.5;
  const merRingA = new THREE.Mesh(track(new THREE.TorusGeometry(SPHERE_R * 1.12, 0.036, 14, 96)), cryoGoldMat);
  const merRingB = new THREE.Mesh(track(new THREE.TorusGeometry(SPHERE_R * 1.12, 0.036, 14, 96)), darkTitaniumMat);
  merRingB.rotation.y = Math.PI * 0.5;
  blochGroup.add(eqRing, merRingA, merRingB);

  // 24 precision engraved degree tick lugs around the equatorial gold gimbal
  const tickGeo = track(new THREE.BoxGeometry(0.05, 0.08, 0.20));
  const tickInst = new THREE.InstancedMesh(tickGeo, cryoGoldMat, 24);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    _vecA.set(Math.cos(a) * SPHERE_R * 1.24, 0, Math.sin(a) * SPHERE_R * 1.24);
    _quatA.setFromAxisAngle(_upY, -a + Math.PI * 0.5);
    _scaleV.set(i % 6 === 0 ? 1.45 : 1.0, i % 6 === 0 ? 1.4 : 1.0, i % 6 === 0 ? 1.35 : 1.0);
    _mat4.compose(_vecA, _quatA, _scaleV);
    tickInst.setMatrixAt(i, _mat4);
  }
  tickInst.instanceMatrix.needsUpdate = true;
  blochGroup.add(tickInst);
  staticCryoGoldParts.push(tickInst);

  // Polar |0> (North) & |1> (South) machined cryogenic axis spires
  const axisShaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.024, 0.024, SPHERE_R * 2.55, 16)), darkTitaniumMat);
  const poleCapGeo = track(new THREE.ConeGeometry(0.14, 0.38, 20));
  const northPole = new THREE.Mesh(poleCapGeo, cryoGoldMat);
  northPole.position.y = SPHERE_R * 1.24;
  const southPole = new THREE.Mesh(poleCapGeo, cryoGoldMat);
  southPole.rotation.x = Math.PI;
  southPole.position.y = -SPHERE_R * 1.24;
  blochGroup.add(axisShaft, northPole, southPole);
  staticDarkTitaniumParts.push(axisShaft);
  staticCryoGoldParts.push(northPole, southPole);

  // Batch all dilution-fridge, pillar, coax, pedestal, innerWell, lug, polar spire, and GPU-rotated gimbal rings into 1 multi-finish PBR draw
  const gimbalUniforms = {
    uGimbalCenter: { value: blochGroup.position.clone() },
    uEqRotZ: { value: 0 },
    uMerARotY: { value: 0 },
    uMerBRotX: { value: 0 },
  };
  const staticHardwareEntries = [
    ...staticCryoGoldParts.map((mesh) => ({ mesh, attrs: { aRingId: [0.0] } })),
    ...staticDarkTitaniumParts.map((mesh) => ({ mesh, attrs: { aRingId: [0.0] } })),
    ...staticCopperCoaxParts.map((mesh) => ({ mesh, attrs: { aRingId: [0.0] } })),
    { mesh: eqRing, attrs: { aRingId: [1.0] } },
    { mesh: merRingA, attrs: { aRingId: [2.0] } },
    { mesh: merRingB, attrs: { aRingId: [3.0] } },
  ];
  const staticHardwareBatch = mergeMultiFinishPbrObjects(
    scene,
    staticHardwareEntries,
    {
      usePhysical: true,
      normalMap: library.brushedMetal.normalMap,
      normalScale: 0.24,
      roughnessMap: library.brushedMetal.roughnessMap,
      clearcoat: 1.0,
      clearcoatRoughness: 0.0,
      perVertexExtras: true,
      extraUniforms: gimbalUniforms,
      vertexDefs: `
attribute float aRingId;
uniform vec3 uGimbalCenter;
uniform float uEqRotZ;
uniform float uMerARotY;
uniform float uMerBRotX;
mat3 buildBlochGimbalRot(float ringId) {
  if (ringId < 0.5) return mat3(1.0);
  if (ringId < 1.5) {
    float c = cos(uEqRotZ);
    float s = sin(uEqRotZ);
    return mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
  }
  if (ringId < 2.5) {
    float c = cos(uMerARotY);
    float s = sin(uMerARotY);
    return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  }
  float c = cos(uMerBRotX);
  float s = sin(uMerBRotX);
  return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c);
}`,
      beginNormalExtra: `
mat3 _gRot = buildBlochGimbalRot(aRingId);
objectNormal = _gRot * objectNormal;
#ifdef USE_TANGENT
  objectTangent = _gRot * objectTangent;
#endif`,
      beginVertexExtra: `
if (aRingId > 0.5) {
  transformed = uGimbalCenter + _gRot * (transformed - uGimbalCenter);
}`,
      customProgramCacheKey: 'quantum-bloch-hardware-gimbal-v1',
    },
    track
  );
  staticHardwareBatch?.layers.set(REFLECTION_EXCLUDE_LAYER);

  // 2+3. Optical Glass Bloch Cavity Shell + Internal Multi-Lobed Quantum Orbital Probability Wavepacket (1 additive draw)
  const blochShellSrcGeo = new THREE.SphereGeometry(SPHERE_R, 56, 42);
  const spinorCoreSrcGeo = new THREE.SphereGeometry(0.72, 48, 36);
  const blochShellNormGeo = normalizeLegacyGeometry(blochShellSrcGeo, null, { customFloatAttrs: { aIsSpinor: [0.0] } });
  const spinorCoreNormGeo = normalizeLegacyGeometry(spinorCoreSrcGeo, null, { customFloatAttrs: { aIsSpinor: [1.0] } });
  blochShellSrcGeo.dispose();
  spinorCoreSrcGeo.dispose();
  const blochCavityGeo = track(mergeGeometries([blochShellNormGeo, spinorCoreNormGeo], false));
  blochShellNormGeo.dispose();
  spinorCoreNormGeo.dispose();
  if (!blochCavityGeo) {
    throw new Error('buildQuantumBlochScene: mergeGeometries returned null for blochCavityGeo');
  }

  const blochCavityUniforms = {
    uTime: { value: 0 },
    uBlochDir: { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() },
    uAudioSpectrumTex: { value: library.noiseLut },
    uShellEnergy: { value: 0.4 },
    uSpinorEnergy: { value: 0.4 },
    uCentroid: { value: 0.5 },
  };
  const blochCavityMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: blochCavityUniforms,
    vertexShader: `
      attribute float aIsSpinor;
      uniform float uTime;
      uniform float uSpinorEnergy;
      uniform sampler2D uAudioSpectrumTex;
      varying vec3 vDir;
      varying vec3 vWorldN;
      varying vec3 vWorldPos;
      varying float vOrbital;
      varying float vIsSpinor;
      void main() {
        vIsSpinor = aIsSpinor;
        vDir = normalize(position);
        vec3 p = position;
        float harmonic = 0.0;
        if (aIsSpinor > 0.5) {
          float th = acos(clamp(vDir.y, -1.0, 1.0));
          float ph = atan(vDir.z, vDir.x);
          float amp = texture2D(uAudioSpectrumTex, vec2(clamp(th / 3.14159, 0.03, 0.97), 0.5)).r;
          float y32 = sin(th) * sin(th) * cos(th) * cos(3.0 * ph - uTime * 1.45);
          float dz2 = 0.5 * (3.0 * vDir.y * vDir.y - 1.0);
          harmonic = y32 * 0.75 + dz2 * 0.32;
          p = position * (0.94 + (0.16 + uSpinorEnergy * 0.22 + amp * 0.20) * harmonic);
        }
        vOrbital = harmonic;
        vWorldN = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform vec3 uBlochDir;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uShellEnergy;
      uniform float uSpinorEnergy;
      uniform float uCentroid;
      varying vec3 vDir;
      varying vec3 vWorldN;
      varying vec3 vWorldPos;
      varying float vOrbital;
      varying float vIsSpinor;
      void main() {
        vec3 N = normalize(vWorldN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 d = normalize(vDir);

        if (vIsSpinor < 0.5) {
          if (!gl_FrontFacing) discard;
          float ndv = clamp(dot(N, V), 0.0, 1.0);
          float fresnel = pow(max(1e-5, 1.0 - ndv), 3.2);
          float theta = acos(clamp(d.y, -1.0, 1.0));
          float phi = atan(d.z, d.x);

          // Crisp anti-aliased spherical coordinate graticule lines
          float latLine = smoothstep(0.955, 0.996, abs(cos(theta * 6.0)));
          float lonLine = smoothstep(0.962, 0.996, abs(cos(phi * 6.0)));
          float eqArg = d.y * 26.0;
          float eqLine = exp(-eqArg * eqArg);
          float grid = max(max(latLine, lonLine) * 0.45, eqLine * 0.85);

          // Live quantum probability-amplitude interference wave centered on Bloch state vector
          float stateAlign = dot(d, normalize(uBlochDir));
          float spot = pow(max(1e-5, stateAlign), 12.0);
          float spec = texture2D(uAudioSpectrumTex, vec2(clamp(theta / 3.14159, 0.02, 0.98), 0.5)).r;
          float ripple = 0.5 + 0.5 * sin(acos(clamp(stateAlign, -1.0, 1.0)) * 16.0 - uTime * 3.8);

          vec3 glassCol = mix(vec3(0.09, 0.48, 0.96), vec3(0.24, 0.86, 1.18), uCentroid);
          vec3 goldCol = vec3(1.32, 0.88, 0.34);

          vec3 col = glassCol * (fresnel * 0.72 + grid * (0.34 + spec * 0.45))
                   + mix(glassCol, goldCol, 0.55) * spot * (0.95 + uShellEnergy * 0.85)
                   + glassCol * ripple * fresnel * (0.20 + spec * 0.38);

          float alpha = clamp(fresnel * 0.52 + grid * 0.36 + spot * 0.55, 0.0, 0.86);
          gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(6.0)), alpha);
          return;
        }

        // NaN-safe clamp eliminates dark black-hole pixels inside bright spinor core!
        float rim = pow(max(1e-5, 1.0 - clamp(abs(dot(N, V)), 0.0, 1.0)), 2.6);
        float th = acos(clamp(d.y, -1.0, 1.0));
        float ph = atan(d.z, d.x);
        float fringe = smoothstep(0.76, 0.98, abs(sin(th * 14.0 - uTime * 2.2) * cos(ph * 6.0 + uTime * 1.1)));
        float phaseSign = smoothstep(-0.22, 0.22, vOrbital);
        vec3 cCyan = vec3(0.14, 0.78, 1.38);
        vec3 cViolet = vec3(0.56, 0.32, 1.32);
        vec3 cGold = vec3(1.36, 0.88, 0.34);
        vec3 col = mix(cViolet, cCyan, phaseSign);
        col = mix(col, cGold, pow(max(1e-5, dot(d, normalize(uBlochDir))), 4.0) * 0.72);
        float intensity = (rim * 0.78 + fringe * 0.42 + abs(vOrbital) * 0.35) * (0.58 + uSpinorEnergy * 0.45);
        gl_FragColor = vec4(clamp(col * intensity, vec3(0.0), vec3(6.0)), clamp(rim * 0.55 + fringe * 0.28, 0.0, 0.76));
      }
    `,
  }));
  const blochCavityMesh = new THREE.Mesh(blochCavityGeo, blochCavityMat);
  blochGroup.add(blochCavityMesh);

  // 4. Articulated Glowing Bloch State-Vector Arrow (|psi> Needle + Tip + Equatorial Projection Ring, merged into 1 draw)
  const stateArrowGroup = new THREE.Group();
  blochGroup.add(stateArrowGroup);
  const arrowShaftMat = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.05, 0.42) }));
  const arrowTipMat = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.85, 1.48, 0.72) }));
  const arrowMergedMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }));
  const arrowShaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.042, 0.056, SPHERE_R * 0.84, 16)), arrowShaftMat);
  arrowShaft.position.y = SPHERE_R * 0.42;
  const arrowTip = new THREE.Mesh(track(new THREE.ConeGeometry(0.145, 0.42, 20)), arrowTipMat);
  arrowTip.position.y = SPHERE_R * 0.90;
  const arrowNode = new THREE.Mesh(track(new THREE.SphereGeometry(0.13, 18, 14)), arrowTipMat);
  arrowNode.position.y = SPHERE_R * 0.98;
  stateArrowGroup.add(arrowShaft, arrowTip, arrowNode);
  mergeStaticLegacyObjects(stateArrowGroup, [
    { mesh: arrowShaft, useMaterialColor: true },
    { mesh: arrowTip, useMaterialColor: true },
    { mesh: arrowNode, useMaterialColor: true },
  ], arrowMergedMat, track);

  // 5. 2,000 Coherent Rabi Precession Phase-Trail Photons
  const PHOTON_COUNT = 2000;
  const pRand = mulberry32(60101);
  const pPos = new Float32Array(PHOTON_COUNT * 3);
  const pSeed = new Float32Array(PHOTON_COUNT * 3);
  for (let i = 0; i < PHOTON_COUNT; i++) {
    const u = pRand();
    const th = 0.25 + u * (Math.PI - 0.50);
    const ph = u * Math.PI * 16.0 + (pRand() - 0.5) * 0.35;
    const rad = SPHERE_R * (0.96 + (pRand() - 0.5) * 0.14);
    pPos[i * 3] = Math.sin(th) * Math.cos(ph) * rad;
    pPos[i * 3 + 1] = Math.cos(th) * rad;
    pPos[i * 3 + 2] = Math.sin(th) * Math.sin(ph) * rad;
    pSeed[i * 3] = u;
    pSeed[i * 3 + 1] = pRand();
    pSeed[i * 3 + 2] = 0.55 + pRand() * 1.1;
  }
  const photonGeo = track(new THREE.BufferGeometry());
  photonGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  photonGeo.setAttribute('aSeed', new THREE.BufferAttribute(pSeed, 3));
  const photonUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uFlux: { value: 0.2 },
    uEnergy: { value: 0.4 },
  };
  const photonMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: photonUniforms,
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uFlux;
      uniform float uEnergy;
      varying float vMix;
      varying float vAlpha;
      void main() {
        float ang = uTime * (0.42 + aSeed.x * 0.35 + uFlux * 0.18) + aSeed.y * 6.2831;
        float c = cos(ang);
        float s = sin(ang);
        vec3 p = position;
        p.xz = mat2(c, -s, s, c) * p.xz;
        p.y += sin(uTime * 1.4 + aSeed.x * 12.0) * (0.06 + uEnergy * 0.08 + uFlux * 0.14);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        vMix = aSeed.x;
        float pulse = 0.52 + 0.48 * sin(uTime * 3.4 + aSeed.y * 18.0);
        vAlpha = pulse * (0.58 + uFlux * 0.72 + uEnergy * 0.22);
        gl_PointSize = clamp(((22.0 + uFlux * 12.0) * aSeed.z * uPixelRatio) / max(1.5, -mv.z), 2.0, 11.5);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying float vMix;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 3.6);
        vec3 col = mix(vec3(0.24, 0.88, 1.48), vec3(1.48, 0.98, 0.42), vMix);
        gl_FragColor = vec4(col * core, core * vAlpha);
      }
    `,
  }));
  const photonCloud = new THREE.Points(photonGeo, photonMat);
  photonCloud.layers.set(REFLECTION_EXCLUDE_LAYER);
  blochGroup.add(photonCloud);

  const lookTarget = new THREE.Vector3(0.0, 3.85, 0.0);

  return {
    id: 'quantum-bloch',
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: 44,
    exposure: 0.96,
    chromatic: 0.0009,
    vignette: 0.28,
    grain: 0.014,
    bloom: { strength: 0.28, radius: 0.25, threshold: 1.44 },
    cameraConfig: { baseDist: 13.4, heroHalfWidth: 6.8, margin: 1.12, minFactor: 0.88, maxFactor: 1.46 },
    getSceneMetrics: () => ({
      heroType: 'quantum-bloch-sphere',
      photonCount: PHOTON_COUNT,
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesDiegeticEq: true,
    }),
    preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
      planarRefl.render(renderer, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
      const framing = computeBatch6CameraFraming(aspect, {
        heroHalfWidth: 6.6,
        heroHalfHeight: 4.9,
        vFovDeg: 44,
        minDist: 12.2,
        maxDist: 19.0,
      });

      const groove = b.punchGroove ?? b.subBass ?? b.bass ?? 0;
      const trans = b.fastTransient ?? b.spectralFlux ?? 0;
      const macro = b.macroEnvelope ?? b.energy ?? 0;

      // Crisp Bloch vector tilt & precession driven by punchGroove and fastTransient
      const spinor = computeBlochSpinorState(
        Math.PI * 0.34 + groove * 0.56 + trans * 0.38,
        b.slowTime * 0.68 + trans * 0.42,
        b.simTime,
        0.35 + macro * 0.85 + trans * 0.65
      );
      _vecA.set(spinor.blochVector.x, spinor.blochVector.y, spinor.blochVector.z).normalize();
      _quatA.setFromUnitVectors(_upY, _vecA);
      stateArrowGroup.quaternion.copy(_quatA);

      gimbalUniforms.uMerARotY.value = b.slowTime * 0.24;
      gimbalUniforms.uMerBRotX.value = Math.sin(b.slowTime * 0.18) * 0.22;
      gimbalUniforms.uEqRotZ.value = Math.sin(b.slowTime * 0.15) * 0.06;

      blochCavityUniforms.uTime.value = b.simTime;
      blochCavityUniforms.uBlochDir.value.copy(_vecA);
      blochCavityUniforms.uShellEnergy.value = macro + trans * 0.55;
      blochCavityUniforms.uSpinorEnergy.value = macro + trans * 0.65;
      blochCavityUniforms.uCentroid.value = b.spectralCentroid ?? 0.5;
      if (audioTextures?.spectrumTex) {
        blochCavityUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        bandBarUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
      }

      bandBarUniforms.uEnergy.value = macro + groove * 0.35;
      bandBarUniforms.uTime.value = b.simTime;

      photonUniforms.uTime.value = b.simTime;
      photonUniforms.uPixelRatio.value = pixelRatio || 1;
      photonUniforms.uFlux.value = Math.min(2.0, (b.spectralFlux ?? 0.18) * 0.65 + trans * 1.65);
      photonUniforms.uEnergy.value = macro;

      if (stageRig === 1) {
        keyLight.intensity = 2.4;
        rimLight.intensity = 1.9;
        hemiLight.intensity = 0.42;
      } else if (stageRig === 2) {
        keyLight.color.setHex(0x60a5fa);
        rimLight.color.setHex(0xf472b6);
        keyLight.intensity = 2.0;
        rimLight.intensity = 2.1;
      } else if (stageRig === 3) {
        hemiLight.intensity = 0.16;
        keyLight.intensity = 0.55;
        rimLight.intensity = 0.65;
      } else {
        keyLight.color.setHex(0xffcb82);
        rimLight.color.setHex(0x3cb8ff);
        hemiLight.intensity = 0.72;
        keyLight.intensity = 1.85;
        rimLight.intensity = 1.65;
      }
      coreLight.intensity = 12.0 + macro * 12.0 + b.coreFlash * 8.0 + trans * 10.0;
      flangeLight.intensity = 5.5 + groove * 5.2;

      cryoMist.uniforms.uTime.value = b.simTime;
      cryoMist.uniforms.uAudioEnergy.value = macro;
      cryoMist.uniforms.uHighShimmer.value = Math.min(1.2, b.high + trans * 0.6);
      benchFloorPack.uniforms.uTime.value = b.simTime;
      benchFloorPack.uniforms.uAudioEnergy.value = macro;

      const camYaw = Math.sin(b.slowTime * 0.16) * 0.12 + yaw * 0.42;
      const camElev = 3.95 + Math.sin(b.slowTime * 0.11) * 0.35 + pitch * 2.4;
      camera.position.set(
        Math.sin(camYaw) * framing.distance,
        camElev,
        Math.cos(camYaw) * framing.distance
      );
      camera.layers.enable(REFLECTION_EXCLUDE_LAYER);
      camera.lookAt(lookTarget);

      return { heatShimmer: 0.0, shockStrength: 0.0 };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}
