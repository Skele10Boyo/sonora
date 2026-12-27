// Sonora Cinema 3D — Photorealistic Vintage Sony PS-X75 Biotracer Direct-Drive Turntable
// Built from scratch inside SonoraCinemaEngine (CAD-grade chamfered geometry, 6 batched draw calls):
//   - Dead-center balanced Sony SBMC dark metallic-charcoal plinth (x in [-6.10, +6.10]) on a dark
//     smoked-walnut / obsidian studio console surface with smooth horizon falloff and analytic AO
//   - Multi-stepped diamond-turned cast-aluminum platter (192-seg LatheGeometry) with 4 rows of sculpted
//     3D relief strobe teeth illuminated by a smoked-lens neon quartz-lock strobe prism tower
//   - Concentric ribbed rubber record mat + 180g beveled vinyl LP with raised label plateau, machined
//     chrome 45/LP spindle (64-seg), and 100% analytic GLSL3 anisotropic micro-groove shader
//   - Sculpted Sony Biotracer linear-motor servo gimbal housing, 64-seg calibrated counterweight,
//     brushed tubular alloy armwand, and perforated die-cast headshell (3 milled slots, 4 color-coded
//     gold cartridge pins, dark MC cartridge, angled cantilever + micro-diamond stylus)
//   - 100% GPU GLSL3 16-segment Stereo L/R VFD Peak Level Meter (-40..+3 dB, hexagonal anode micro-mesh,
//     warm tungsten cathode filaments) + single static 1024x1024 decal/label/silkscreen atlas (0 runtime uploads)
//   - Studio softbox PMREMGenerator HDR reflections + 10 interactive hit proxies (8 switches, pitch, tonearm)

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SCALE_TIERS } from './audio-ballistics.js';
import { drawSonyLogo } from './brand-emblems.js';
import { getMacroValues } from './preset-macros.js';

// ============================================================================
// GEOMETRY NORMALIZATION & STATIC / RIGID-GROUP BATCHING HELPERS
// ============================================================================
function normalizePartGeometry(src, matrix, { color = null, customFloatAttrs = null, uvTransform = null } = {}) {
  if (!src?.attributes?.position || src.attributes.position.count === 0) return null;
  const g = src.index ? src.toNonIndexed() : src.clone();
  const count = g.attributes.position.count;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(count * 2, 2));
  }
  if (uvTransform) {
    const [ou, ov, su, sv] = uvTransform;
    const uvAttr = g.attributes.uv;
    for (let i = 0; i < count; i++) {
      uvAttr.setXY(i, uvAttr.getX(i) * su + ou, uvAttr.getY(i) * sv + ov);
    }
    uvAttr.needsUpdate = true;
  }
  const keep = new Set(['position', 'normal', 'uv']);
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
  if (matrix) g.applyMatrix4(matrix);
  return g;
}

function mergeStaticObjects(parent, entries, material, track) {
  parent.updateWorldMatrix(true, true);
  const invParent = parent.matrixWorld.clone().invert();
  const relMat = new THREE.Matrix4();
  const baseMat = new THREE.Matrix4();
  const instMat = new THREE.Matrix4();
  const normMat = new THREE.Matrix3();
  const instCol = new THREE.Color();
  const baseCol = new THREE.Color();
  const srcCache = new Map();
  const toRemove = new Set();
  const ownedTemps = [];

  const attrSizes = { position: 3, normal: 3, uv: 2, color: 3 };
  const plans = [];
  let totalVerts = 0;

  for (const entry of entries) {
    const obj = entry.mesh || entry;
    if (!obj || !obj.geometry?.attributes?.position?.count) continue;
    obj.updateWorldMatrix(true, false);

    let src = srcCache.get(obj.geometry);
    if (!src) {
      if (obj.geometry.index) {
        src = obj.geometry.toNonIndexed();
        ownedTemps.push(src);
      } else {
        src = obj.geometry;
      }
      if (!src.attributes.normal) src.computeVertexNormals();
      srcCache.set(obj.geometry, src);
    }
    const vertCount = src.attributes.position.count;
    const useColor = entry.color !== undefined && entry.color !== null;
    if (useColor) baseCol.set(entry.color);
    else if (entry.useMaterialColor && obj.material?.color) baseCol.copy(obj.material.color);
    const hasColor = useColor || Boolean(entry.useMaterialColor);
    const pbr = entry.useMaterialPbr
      ? {
          aPbrParams: [
            obj.material?.metalness ?? 0.0,
            obj.material?.roughness ?? 0.5,
            obj.material?.clearcoat ?? 0.0,
            obj.material?.clearcoatRoughness ?? 0.24,
          ],
          aEnvInt: [obj.material?.envMapIntensity ?? 1.0],
        }
      : null;
    const attrEntries = [];
    if (pbr) {
      for (const k in pbr) {
        attrSizes[k] = pbr[k].length;
        attrEntries.push([k, pbr[k]]);
      }
    }
    if (entry.attrs) {
      for (const k in entry.attrs) {
        const v = entry.attrs[k];
        attrSizes[k] = v.length;
        const existingIdx = attrEntries.findIndex((p) => p[0] === k);
        if (existingIdx >= 0) attrEntries[existingIdx][1] = v;
        else attrEntries.push([k, v]);
      }
    }

    baseMat.copy(invParent).multiply(obj.matrixWorld);
    const count = obj.isInstancedMesh ? obj.count : 1;
    totalVerts += vertCount * count;
    plans.push({
      obj,
      src,
      vertCount,
      count,
      baseMat: baseMat.clone(),
      colorR: hasColor ? baseCol.r : 1,
      colorG: hasColor ? baseCol.g : 1,
      colorB: hasColor ? baseCol.b : 1,
      uvTransform: entry.uvTransform || null,
      attrEntries,
    });
    toRemove.add(obj);
  }

  if (plans.length === 0 || totalVerts === 0) {
    for (const g of ownedTemps) g.dispose();
    return null;
  }

  const outArrays = {};
  const attrNames = Object.keys(attrSizes);
  for (let i = 0; i < attrNames.length; i++) {
    const name = attrNames[i];
    outArrays[name] = new Float32Array(totalVerts * attrSizes[name]);
  }
  const outPos = outArrays.position;
  const outNorm = outArrays.normal;
  const outUv = outArrays.uv;
  const outCol = outArrays.color;

  let cursor = 0;
  for (let pIdx = 0; pIdx < plans.length; pIdx++) {
    const plan = plans[pIdx];
    const { obj, src, vertCount, count, uvTransform, attrEntries } = plan;
    const posArr = src.attributes.position.array;
    const normArr = src.attributes.normal.array;
    const uvAttr = src.attributes.uv;
    const uvArr = uvAttr ? uvAttr.array : null;
    const colAttr = src.attributes.color;
    const colArr = colAttr ? colAttr.array : null;
    const ou = uvTransform ? uvTransform[0] : 0;
    const ov = uvTransform ? uvTransform[1] : 0;
    const su = uvTransform ? uvTransform[2] : 1;
    const sv = uvTransform ? uvTransform[3] : 1;

    for (let inst = 0; inst < count; inst++) {
      if (obj.isInstancedMesh) {
        obj.getMatrixAt(inst, instMat);
        relMat.copy(plan.baseMat).multiply(instMat);
      } else {
        relMat.copy(plan.baseMat);
      }
      const e = relMat.elements;
      normMat.getNormalMatrix(relMat);
      const ne = normMat.elements;

      let cr = plan.colorR;
      let cg = plan.colorG;
      let cb = plan.colorB;
      if (obj.isInstancedMesh && obj.instanceColor) {
        obj.getColorAt(inst, instCol);
        cr *= instCol.r;
        cg *= instCol.g;
        cb *= instCol.b;
      }

      const vBase = cursor;
      for (let i = 0; i < vertCount; i++) {
        const i3 = i * 3;
        const o3 = (vBase + i) * 3;
        const x = posArr[i3];
        const y = posArr[i3 + 1];
        const z = posArr[i3 + 2];
        outPos[o3] = e[0] * x + e[4] * y + e[8] * z + e[12];
        outPos[o3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        outPos[o3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];

        const nx = normArr[i3];
        const ny = normArr[i3 + 1];
        const nz = normArr[i3 + 2];
        let tnx = ne[0] * nx + ne[3] * ny + ne[6] * nz;
        let tny = ne[1] * nx + ne[4] * ny + ne[7] * nz;
        let tnz = ne[2] * nx + ne[5] * ny + ne[8] * nz;
        const invL = 1.0 / (Math.sqrt(tnx * tnx + tny * tny + tnz * tnz) || 1.0);
        outNorm[o3] = tnx * invL;
        outNorm[o3 + 1] = tny * invL;
        outNorm[o3 + 2] = tnz * invL;

        const o2 = (vBase + i) * 2;
        if (uvArr) {
          const i2 = i * 2;
          outUv[o2] = uvArr[i2] * su + ou;
          outUv[o2 + 1] = uvArr[i2 + 1] * sv + ov;
        }
        if (colArr) {
          outCol[o3] = colArr[i3] * cr;
          outCol[o3 + 1] = colArr[i3 + 1] * cg;
          outCol[o3 + 2] = colArr[i3 + 2] * cb;
        } else {
          outCol[o3] = cr;
          outCol[o3 + 1] = cg;
          outCol[o3 + 2] = cb;
        }
      }

      for (let a = 0; a < attrEntries.length; a++) {
        const name = attrEntries[a][0];
        const spec = attrEntries[a][1];
        const sz = spec.length;
        const dst = outArrays[name];
        const base = vBase * sz;
        if (sz === 1) {
          const v0 = spec[0];
          dst.fill(v0, base, base + vertCount);
        } else if (sz === 3) {
          const v0 = spec[0], v1 = spec[1], v2 = spec[2];
          for (let i = 0; i < vertCount; i++) {
            const idx = base + i * 3;
            dst[idx] = v0;
            dst[idx + 1] = v1;
            dst[idx + 2] = v2;
          }
        } else if (sz === 4) {
          const v0 = spec[0], v1 = spec[1], v2 = spec[2], v3 = spec[3];
          for (let i = 0; i < vertCount; i++) {
            const idx = base + i * 4;
            dst[idx] = v0;
            dst[idx + 1] = v1;
            dst[idx + 2] = v2;
            dst[idx + 3] = v3;
          }
        } else {
          for (let i = 0; i < vertCount; i++) {
            const idx = base + i * sz;
            for (let k = 0; k < sz; k++) dst[idx + k] = spec[k];
          }
        }
      }
      cursor += vertCount;
    }
  }

  for (const g of ownedTemps) g.dispose();

  const merged = new THREE.BufferGeometry();
  for (let i = 0; i < attrNames.length; i++) {
    const name = attrNames[i];
    merged.setAttribute(name, new THREE.BufferAttribute(outArrays[name], attrSizes[name]));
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

function createPbrBatchMaterial({
  map = null,
  normalMap = null,
  roughnessMap = null,
  normalScale = 0.12,
  envMapIntensity = 1.0,
  anisotropy = 0.0,
  clearcoat = 0.0,
  clearcoatRoughness = 0.24,
  usePerVertexEnv = true,
  usePerVertexClearcoat = false,
  gateMapByUseMaps = false,
  gateNormalByUseMaps = false,
  extraUniforms = null,
  vertexDefs = '',
  beginNormalExtra = '',
  beginVertexExtra = '',
  emissiveVertexExtra = '',
  fragmentDefs = '',
  normalMapsOverride = null,
  opaquePreExtra = '',
  mapFragmentExtra = '',
  customProgramCacheKey = 'sony-pbr-batch-v2',
} = {}) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 1.0,
    metalness: 1.0,
    clearcoat,
    clearcoatRoughness,
    ...(anisotropy > 0 ? { anisotropy } : {}),
    ...(map ? { map } : {}),
    ...(normalMap ? { normalMap } : {}),
    ...(roughnessMap ? { roughnessMap } : {}),
    normalScale: new THREE.Vector2(normalScale, normalScale),
    envMapIntensity,
  });
  const uniforms = { ...(extraUniforms || {}) };
  mat.userData.batchUniforms = uniforms;
  mat.customProgramCacheKey = () => customProgramCacheKey;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
attribute vec4 aPbrParams;
attribute float aEnvInt;
varying vec4 vPbrParams;
varying float vEnvInt;
${vertexDefs}`
    );
    if (beginNormalExtra) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
${beginNormalExtra}`
      );
    }
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
vPbrParams = aPbrParams;
vEnvInt = aEnvInt;
${beginVertexExtra}
${emissiveVertexExtra}`
    );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec4 vPbrParams;
varying float vEnvInt;
${emissiveVertexExtra ? 'varying vec3 vBatchEm;' : ''}
${fragmentDefs}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(vPbrParams.y, 0.04, 1.0);`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
metalnessFactor = clamp(vPbrParams.x, 0.0, 1.0);`
      );

    if (gateMapByUseMaps) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
if (vUseMaps > 0.5) {
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  diffuseColor *= sampledDiffuseColor;
}
#endif
${mapFragmentExtra}`
      );
    } else if (mapFragmentExtra) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
${mapFragmentExtra}`
      );
    }
    if (normalMapsOverride) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        normalMapsOverride
      );
    } else if (gateNormalByUseMaps) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#ifdef USE_NORMALMAP_TANGENTSPACE
vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
#if defined( USE_PACKED_NORMALMAP )
mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
#endif
mapN.xy *= normalScale * vUseMaps;
normal = normalize( tbn * mapN );
#endif`
      );
    }
    if (usePerVertexClearcoat) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat = clamp( vPbrParams.z, 0.0, 1.0 );
material.clearcoatRoughness = clamp( max( vPbrParams.w, 0.045 ) + geometryRoughness, 0.045, 1.0 );
#endif`
      );
    }
    if (usePerVertexEnv) {
      const patchedLightsMaps = THREE.ShaderChunk.lights_fragment_maps
        .replace(
          'irradiance += getIBLIrradiance( geometryNormal );',
          'irradiance += getIBLIrradiance( geometryNormal ) * vEnvInt;'
        )
        .replace(
          'radiance += iblRadiance;',
          'radiance += iblRadiance * vEnvInt;'
        )
        .replace(
          'clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );',
          'clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) * vEnvInt;'
        );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_maps>',
        patchedLightsMaps
      );
    }
    if (emissiveVertexExtra) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vBatchEm;`
      );
    }
    if (opaquePreExtra) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `${opaquePreExtra}
#include <opaque_fragment>`
      );
    }
  };
  return mat;
}

// ============================================================================
// GEOMETRIC CONSTANTS (DEAD-CENTER SYMMETRIC SONY PS-X75 LAYOUT AROUND X = 0)
// ============================================================================
export const SONY_DECK_LAYOUT = Object.freeze({
  plinthWidth: 12.20,
  plinthDepth: 8.50,
  platterX: -1.35,
  platterZ: -0.46,
  platterTopY: 0.62,
  vinylRadius: 3.24,
  labelRadius: 1.08,
  outerGrooveRadius: 3.16,
  innerGrooveRadius: 1.36,
  tonearmPivotX: 3.12,
  tonearmPivotZ: -2.16,
  tonearmPivotY: 0.86,
  stylusLocalX: -0.68,
  stylusLocalZ: 4.98,
  minTrackNorm: -0.22,
  maxTrackNorm: 1.0,
  restAngleRad: 0.05,
  outerGrooveAngleRad: 0.4175,
  innerGrooveAngleRad: 0.7979,
});

// Front control apron constants (ergonomic sloped fascia spanning x in [-6.03, +6.03])
const DECK_HALF_W = 6.10;
const DECK_TOP_Y = 0.20;
const CONSOLE_TILT = 0.16;
const CONSOLE_CENTER_Z = 3.64;
const CONSOLE_DEPTH = 1.12;
const CONSOLE_THICK = 0.16;
const CONSOLE_CENTER_Y = 0.032;
const STROBE_TOWER_X = -4.92;
const STROBE_TOWER_Z = 1.24;
const PITCH_TRACK_X = 5.08;
const PITCH_TRACK_Z_CENTER = 1.00;
const PITCH_TRACK_HALF = 1.18;
const BENCH_TOP_Y = -1.04;

// Static 1024x1024 atlas UV layout (zero mipmap bleed, zero runtime uploads)
const ATLAS_SIZE = 1024;
const ATLAS_TOP_RECT = { x: 0, y: 0, w: 1024, h: 512 };       // v in [0.5000, 1.0000]
const ATLAS_CONSOLE_RECT = { x: 0, y: 520, w: 1024, h: 112 }; // v in [0.3828125, 0.4921875]
const ATLAS_LABEL_RECT = { x: 0, y: 640, w: 384, h: 384 };    // u in [0, 0.375], v in [0, 0.375]
const ATLAS_DIAL_RECT = { x: 400, y: 656, w: 608, h: 96 };    // u in [0.390625, 0.984375], v in [0.265625, 0.359375]

// ============================================================================
// PURE EXPORTED KINEMATICS, PHYSICS & FRAMING HELPERS (NODE UNIT-TESTABLE)
// ============================================================================

/**
 * Deterministic turntable tonearm kinematics for centered Sony PS-X75 Biotracer geometry.
 * Platter center = (-1.35, 0.62, -0.46), vinyl radius = 3.24, label radius = 1.08.
 * Tonearm pivot = (3.12, 0.86, -2.16), effective length = 5.026 (positive overhang +0.244).
 * normTrackPos: -0.22 = parked on armrest, 0.0 = outer lead-in groove, 1.0 = inner run-out groove.
 */
export function computeTurntableTonearmAngle(normTrackPos = 0.28) {
  const {
    platterX,
    platterZ,
    tonearmPivotX,
    tonearmPivotZ,
    stylusLocalX,
    stylusLocalZ,
    minTrackNorm,
    maxTrackNorm,
    restAngleRad,
    outerGrooveAngleRad,
    innerGrooveAngleRad,
  } = SONY_DECK_LAYOUT;

  const raw = Number(normTrackPos);
  const clamped = Math.max(minTrackNorm, Math.min(maxTrackNorm, Number.isFinite(raw) ? raw : 0.28));
  const isOnRecord = clamped >= -0.02;

  const angleRad = clamped < 0
    ? restAngleRad + ((clamped - minTrackNorm) / Math.abs(minTrackNorm)) * (outerGrooveAngleRad - restAngleRad)
    : outerGrooveAngleRad + clamped * (innerGrooveAngleRad - outerGrooveAngleRad);

  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const stylusWorldX = tonearmPivotX + stylusLocalX * cosA - stylusLocalZ * sinA;
  const stylusWorldZ = tonearmPivotZ + stylusLocalX * sinA + stylusLocalZ * cosA;
  const stylusRadius = Math.hypot(stylusWorldX - platterX, stylusWorldZ - platterZ);

  const trackIndex = isOnRecord ? Math.min(5, Math.max(1, Math.floor(Math.max(0, clamped) * 4.999) + 1)) : 0;
  const pitchBias = isOnRecord ? (0.988 + Math.max(0, clamped) * 0.024) : 1.0;

  return {
    normTrackPos: clamped,
    angleRad,
    stylusRadius,
    stylusWorldX,
    stylusWorldZ,
    trackIndex,
    isOnRecord,
    pitchBias,
  };
}

/**
 * Inverse ray-plane solver: converts a world XZ intersection point on the platter plane
 * into a clamped normalized tonearm track position [-0.22 .. 1.0].
 */
export function solveTrackNormFromWorldPoint(worldX, worldZ) {
  const {
    tonearmPivotX,
    tonearmPivotZ,
    stylusLocalX,
    stylusLocalZ,
    minTrackNorm,
    maxTrackNorm,
    restAngleRad,
    outerGrooveAngleRad,
    innerGrooveAngleRad,
  } = SONY_DECK_LAYOUT;

  const dx = worldX - tonearmPivotX;
  const dz = worldZ - tonearmPivotZ;
  const pointerAngle = Math.atan2(-dx, dz);
  const localOffsetAngle = Math.atan2(-stylusLocalX, stylusLocalZ);
  const armAngle = pointerAngle - localOffsetAngle;

  const norm = armAngle < outerGrooveAngleRad
    ? minTrackNorm + ((armAngle - restAngleRad) / (outerGrooveAngleRad - restAngleRad)) * Math.abs(minTrackNorm)
    : (armAngle - outerGrooveAngleRad) / (innerGrooveAngleRad - outerGrooveAngleRad);

  return Math.max(minTrackNorm, Math.min(maxTrackNorm, Number.isFinite(norm) ? norm : 0.28));
}

/**
 * Computes direct-drive angular velocity (rad/s) for 33 1/3 RPM or 45 RPM with optional pitch offset.
 */
export function computePlatterTargetOmega({
  isPlaying = true,
  speedRpm = 33.3333,
  quartzLock = true,
  pitchPercent = 0,
} = {}) {
  if (!isPlaying) return 0;
  const baseRpm = speedRpm >= 40 ? 45.0 : 33.3333;
  const pitchMul = quartzLock ? 1.0 : (1.0 + Math.max(-0.10, Math.min(0.10, pitchPercent / 100)));
  return (baseRpm * pitchMul * Math.PI * 2) / 60;
}

/**
 * Dead-center balanced studio product camera framing across mobile portrait, 4:3, 16:9, 21:9, and 32:9.
 * Accepts either computeSonyDeckCameraFraming(aspect, opts) or computeSonyDeckCameraFraming({ aspect, ... }).
 */
export function computeSonyDeckCameraFraming(aspectOrOpts = 16 / 9, optsArg = {}) {
  const isObj = aspectOrOpts !== null && typeof aspectOrOpts === 'object';
  const rawAspect = isObj ? aspectOrOpts.aspect : aspectOrOpts;
  const opts = isObj ? aspectOrOpts : (optsArg || {});
  const vFovDeg = Number(opts.vFovDeg) || 34;
  const yaw = Number(opts.yaw) || 0;
  const pitch = Number(opts.pitch) || 0;

  const safeAspect = Math.max(0.42, Math.min(4.2, Number(rawAspect) || 16 / 9));
  const halfVFov = (vFovDeg * Math.PI) / 360;
  const tanHalfV = Math.tan(halfVFov);
  const tanHalfH = tanHalfV * safeAspect;

  // Symmetric PS-X75 plinth spans x in [-6.15, +6.15], z in [-4.25, +4.25] centered at x = 0.
  const heroHalfWidth = 7.45;
  const heroHalfHeight = 4.55;
  const marginW = safeAspect < 1.0 ? 1.15 : 1.18;
  const marginH = 1.22;

  const distForW = (heroHalfWidth * marginW) / Math.max(0.14, tanHalfH);
  const distForH = (heroHalfHeight * marginH) / Math.max(0.18, tanHalfV);
  const dist = Math.min(37.8, Math.max(15.2, distForW, distForH));

  // Dead-center framing: zero horizontal skew (lookX = 0, posX = 0, azimYaw = 0 at idle)
  const lookX = 0.0;
  const lookY = -0.12;
  const lookZ = 0.32;

  // Clean 36.1 deg (0.63 rad) studio product elevation; steeper on narrow portrait viewports
  const narrowBoost = Math.max(0, Math.min(1, (1.15 - safeAspect) / 0.65));
  const elevPitch = Math.max(0.38, Math.min(1.22, 0.63 + narrowBoost * 0.28 + pitch * 0.42));
  const azimYaw = Math.max(-0.72, Math.min(0.72, yaw * 0.56));

  const cosP = Math.cos(elevPitch);
  return {
    distance: dist,
    lookX,
    lookY,
    lookZ,
    posX: lookX + Math.sin(azimYaw) * cosP * dist,
    posY: lookY + Math.sin(elevPitch) * dist,
    posZ: lookZ + Math.cos(azimYaw) * cosP * dist,
    elevPitch,
    azimYaw,
  };
}

// ============================================================================
// PROCEDURAL STUDIO SOFTBOX HDR ENVIRONMENT (PMREMGenerator, safe on headless mock)
// ============================================================================
function createTurntableStudioEnvironment(renderer) {
  if (!renderer || typeof THREE.PMREMGenerator !== 'function') return null;
  let pmrem = null;
  let envScene = null;
  let planeGeo = null;
  try {
    pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader?.();

    envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x040508);

    planeGeo = new THREE.PlaneGeometry(1, 1);
    const addSoftbox = (hex, intensity, pos, scale, target = [0, 0, 0]) => {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(hex).multiplyScalar(intensity),
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.scale.set(scale[0], scale[1], 1);
      mesh.lookAt(target[0], target[1], target[2]);
      envScene.add(mesh);
    };

    // High-contrast 3-point hi-fi studio softbox strip setup for metallic chamfers & vinyl bow-tie highlights
    addSoftbox(0xfff6ea, 4.6, [-4.8, 13.5, 4.2], [17, 5.2], [0, 0, 0]);
    addSoftbox(0xffffff, 5.2, [3.0, 14.5, -5.2], [15, 2.0], [0, 0, 0]);
    addSoftbox(0xa4d0ff, 3.2, [15.5, 6.2, -1.8], [7.5, 9.5], [0, 0, 0]);
    addSoftbox(0xffcc98, 2.0, [-15.0, 5.4, 7.2], [8.5, 6.2], [0, 0, 0]);
    addSoftbox(0x3a281e, 0.85, [0, -10.0, 2.0], [24, 18], [0, 0, 0]);

    return pmrem.fromScene(envScene, 0.032);
  } catch {
    return null;
  } finally {
    envScene?.traverse((o) => { if (o.isMesh) o.material?.dispose?.(); });
    planeGeo?.dispose?.();
    pmrem?.dispose?.();
  }
}

// ============================================================================
// SINGLE STATIC 1024x1024 DECAL / LABEL / SILKSCREEN ATLAS (0 RUNTIME UPLOADS)
// ============================================================================
function makeCanvasTex(width, height, drawFn, { srgb = true, maxAniso = 8 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.max(1, maxAniso);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function drawDeckTopSilkscreen(ctx, w, h) {
  // Satin dark-metallic Sony SBMC / anodized gunmetal base gradient
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0.0, '#2a303b');
  grad.addColorStop(0.45, '#1e222b');
  grad.addColorStop(1.0, '#14171f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle machined brushed-metal horizontal streaks (vector stroke pass, zero pixel loops)
  ctx.fillStyle = 'rgba(255,255,255,0.018)';
  for (let y = 0; y < h; y += 3) {
    ctx.fillRect(0, y, w, 1);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.05)';
  for (let y = 1; y < h; y += 4) {
    ctx.fillRect(0, y, w, 1);
  }

  // Subtle inset perimeter chamfer rule
  ctx.strokeStyle = 'rgba(220,232,248,0.18)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(13, 13, w - 26, h - 26);

  // Map top deck world (wx in [-5.96, +5.96], wz in [-4.12, +3.08]) -> (tx, ty)
  const mapX = (wx) => ((wx + 5.96) / 11.92) * w;
  const mapY = (wz) => ((wz + 4.12) / 7.20) * h;

  // Recessed platter-well soft occlusion halo
  const pcx = mapX(SONY_DECK_LAYOUT.platterX);
  const pcy = mapY(SONY_DECK_LAYOUT.platterZ);
  const wellR = (3.46 / 11.92) * w;
  const wellShadow = ctx.createRadialGradient(pcx, pcy, wellR * 0.92, pcx, pcy, wellR * 1.15);
  wellShadow.addColorStop(0.0, 'rgba(0,0,0,0.78)');
  wellShadow.addColorStop(0.55, 'rgba(0,0,0,0.32)');
  wellShadow.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = wellShadow;
  ctx.beginPath();
  ctx.arc(pcx, pcy, wellR * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // Official Sony Clarendon slab-serif wordmark (top-left, clear of platter well)
  drawSonyLogo(ctx, mapX(-5.68), mapY(-3.48), 18, { finish: 'chrome', align: 'left' });

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(232,238,248,0.92)';
  ctx.font = '700 13px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('PS-X75', mapX(-5.68), mapY(-3.04));
  ctx.fillStyle = 'rgba(228,188,118,0.90)';
  ctx.font = '700 9.5px "JetBrains Mono", monospace';
  ctx.fillText('BIOTRACER', mapX(-5.68), mapY(-2.72));
  ctx.fillStyle = 'rgba(204,216,232,0.72)';
  ctx.font = '600 6.8px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('FULL AUTOMATIC STEREO TURNTABLE SYSTEM', mapX(-5.68), mapY(-2.40));

  ctx.fillStyle = 'rgba(224,234,248,0.30)';
  ctx.fillRect(mapX(-5.68), mapY(-2.20), 175, 1.2);

  // Crystal Lock indicator legend front-left below strobe prism tower
  ctx.fillStyle = 'rgba(228,236,248,0.88)';
  ctx.font = '700 9.5px "JetBrains Mono", monospace';
  ctx.fillText('CRYSTAL LOCK', mapX(-5.60), mapY(2.38));
  ctx.fillStyle = 'rgba(196,210,228,0.62)';
  ctx.font = '600 7.2px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('BSL MOTOR · MAGNEDISC', mapX(-5.60), mapY(2.68));

  // Biotracer servo gimbal legend behind gimbal housing
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(228,236,248,0.88)';
  ctx.font = '700 9.5px "JetBrains Mono", monospace';
  ctx.fillText('BIOTRACER', mapX(3.12), mapY(-3.62));
  ctx.fillStyle = 'rgba(198,210,228,0.64)';
  ctx.font = '600 7.0px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('LINEAR TORQUE SERVO', mapX(3.12), mapY(-3.36));

  // Biotracer rotary dial labels (right wing rear)
  ctx.fillStyle = 'rgba(224,234,248,0.84)';
  ctx.font = '700 7.8px "JetBrains Mono", monospace';
  ctx.fillText('STYLUS FORCE', mapX(5.08), mapY(-2.86));
  ctx.fillText('ANTI-SKATE', mapX(5.08), mapY(-1.76));

  // Precision Pitch Control scale ticks aligned 1:1 with x = 5.08, z in [-0.18, +2.18]
  const ptx = mapX(PITCH_TRACK_X);
  const ptTop = mapY(PITCH_TRACK_Z_CENTER - PITCH_TRACK_HALF);
  const ptBot = mapY(PITCH_TRACK_Z_CENTER + PITCH_TRACK_HALF);

  ctx.fillStyle = 'rgba(232,238,248,0.88)';
  ctx.font = '700 8.2px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('PITCH CONTROL', ptx, ptBot + 24);

  const tickCount = 21;
  for (let i = 0; i < tickCount; i++) {
    const t = i / (tickCount - 1);
    const ty = ptTop + t * (ptBot - ptTop);
    const isCenter = i === 10;
    const isMajor = i % 5 === 0;
    const len = isCenter ? 18 : isMajor ? 12 : 7;
    ctx.fillStyle = isCenter ? 'rgba(48,238,196,0.94)' : 'rgba(224,234,248,0.68)';
    ctx.fillRect(ptx - 24 - len, ty - 0.8, len, isCenter ? 1.8 : 1.1);
    ctx.fillRect(ptx + 24, ty - 0.8, len, isCenter ? 1.8 : 1.1);
  }
  ctx.font = '700 7.8px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(230,236,246,0.84)';
  ctx.fillText('+10%', ptx - 46, ptTop + 1);
  ctx.fillStyle = 'rgba(48,238,196,0.95)';
  ctx.fillText('0', ptx - 46, (ptTop + ptBot) * 0.5 + 1);
  ctx.fillStyle = 'rgba(230,236,246,0.84)';
  ctx.fillText('-10%', ptx - 46, ptBot + 1);
}

function drawFrontConsoleSilkscreen(ctx, w, h) {
  // Brushed anodized silver-titanium ergonomic front control apron
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#c0c8d5');
  grad.addColorStop(0.20, '#9ba5b5');
  grad.addColorStop(0.58, '#747e8e');
  grad.addColorStop(1.0, '#464f5d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine horizontal brushed streaks
  ctx.fillStyle = 'rgba(255,255,255,0.036)';
  for (let y = 0; y < h; y += 2) ctx.fillRect(0, y, w, 1);
  ctx.fillStyle = 'rgba(10,14,22,0.06)';
  for (let y = 1; y < h; y += 3) ctx.fillRect(0, y, w, 1);

  // Top specular bevel line & bottom recess shadow
  ctx.fillStyle = 'rgba(255,255,255,0.52)';
  ctx.fillRect(0, 0, w, 2);
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.fillRect(0, h - 3, w, 3);

  // Map apron world X in [-6.03, +6.03] -> [0, w]
  const mapX = (wx) => ((wx + 6.03) / 12.06) * w;

  // Recessed section dividers separating POWER/SIZE | VFD PEAK METER | TRANSPORT STRIP
  ctx.fillStyle = 'rgba(18,22,30,0.38)';
  ctx.fillRect(mapX(-3.96), 8, 1.5, h - 16);
  ctx.fillRect(mapX(-0.06), 8, 1.5, h - 16);

  // VFD Peak Level dB scale cleanly above window (window x in [-3.74, -0.34])
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#121620';
  ctx.font = '700 8px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('PEAK LEVEL', mapX(-3.72), 14);
  ctx.textAlign = 'right';
  ctx.fillText('dB', mapX(-0.36), 14);

  // dB ticks aligned across 16 segments inside VFD aperture
  ctx.textAlign = 'center';
  ctx.font = '700 6.8px "JetBrains Mono", monospace';
  const dbTicks = [
    ['-40', -3.26],
    ['-20', -2.68],
    ['-10', -2.08],
    ['-6', -1.56],
    ['-3', -1.16],
    ['0', -0.82],
    ['+3', -0.52],
  ];
  for (const [lbl, lx] of dbTicks) {
    ctx.fillStyle = lbl === '+3' ? '#8c1712' : (lbl === '0' ? '#7a4508' : '#141923');
    ctx.fillText(lbl, mapX(lx), 24);
  }

  // Subtle lower caption beneath VFD window
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(16,20,28,0.82)';
  ctx.font = '700 6.4px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('FULL AUTOMATIC STEREO TURNTABLE SYSTEM · PS-X75', mapX(-2.04), h - 9);

  // Crisp button legends along upper bevel (zero overlap with recessed LEDs or keycaps)
  ctx.font = '700 8.5px "JetBrains Mono", monospace';
  ctx.fillStyle = '#10141d';
  ctx.fillText('POWER', mapX(-5.32), 18);
  ctx.fillText('SIZE 30/25/17', mapX(-4.46), 18);
  ctx.fillText('CRYSTAL LOCK', mapX(0.44), 18);
  ctx.fillText('33 RPM', mapX(1.34), 18);
  ctx.fillText('45 RPM', mapX(2.24), 18);
  ctx.fillText('REPEAT', mapX(3.14), 18);
  ctx.fillText('ARM CUE', mapX(4.10), 18);
  ctx.fillText('START / STOP', mapX(5.22), 18);

  // Sub-legends below ARM CUE
  ctx.font = '700 6.2px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(18,22,30,0.78)';
  ctx.fillText('UP / DOWN', mapX(4.10), 28);
}

function drawCenterLpLabel(ctx, ox, oy, size) {
  const cx = ox + size * 0.5;
  const cy = oy + size * 0.5;
  const lblR = size * 0.485;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, lblR, 0, Math.PI * 2);
  ctx.clip();

  // Vintage Sony Master Sound crimson-terracotta cotton paper base
  const g = ctx.createRadialGradient(cx - lblR * 0.2, cy - lblR * 0.22, lblR * 0.05, cx, cy, lblR);
  g.addColorStop(0.0, '#cf4523');
  g.addColorStop(0.46, '#a92c18');
  g.addColorStop(0.84, '#6e170e');
  g.addColorStop(1.0, '#460d08');
  ctx.fillStyle = g;
  ctx.fillRect(ox, oy, size, size);

  // Obsidian upper half-moon audiophile pressing arch
  ctx.fillStyle = '#111318';
  ctx.fillRect(cx - lblR, cy - lblR, lblR * 2, lblR * 0.72);
  ctx.fillStyle = '#ecc87e';
  ctx.fillRect(cx - lblR, cy - lblR * 0.28, lblR * 2, 1.8);

  // Concentric double gold-foil perimeter rules & studio rings
  ctx.strokeStyle = 'rgba(244,210,144,0.94)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(cx, cy, lblR - 4, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(244,210,144,0.48)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.arc(cx, cy, lblR - 10, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(244,210,144,0.28)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(cx, cy, lblR * 0.62, 0, Math.PI * 2);
  ctx.stroke();

  // Tactile embossed pressing-ring shading
  const pr = lblR * 0.44;
  ctx.strokeStyle = 'rgba(0,0,0,0.42)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(cx, cy, pr + 1.0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,235,200,0.20)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.arc(cx, cy, pr - 1.0, 0, Math.PI * 2);
  ctx.stroke();

  // Center label masthead & stereo specs
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8e4b6';
  ctx.font = '700 22px Georgia, "Times New Roman", serif';
  ctx.fillText('SONORA', cx, cy - lblR * 0.60);

  ctx.fillStyle = 'rgba(242,212,154,0.88)';
  ctx.font = '600 7.4px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('MASTER SOUND · DIRECT-DRIVE REFERENCE', cx, cy - lblR * 0.39);

  ctx.fillStyle = '#fae8c8';
  ctx.font = '700 10px "JetBrains Mono", monospace';
  ctx.fillText('33⅓ RPM', cx - lblR * 0.56, cy - 3);
  ctx.font = '600 6.5px "Helvetica Neue", Arial, sans-serif';
  ctx.fillStyle = 'rgba(250,232,200,0.78)';
  ctx.fillText('STEREO · 180g', cx - lblR * 0.56, cy + 9);

  ctx.fillStyle = '#fae8c8';
  ctx.font = '700 10px "JetBrains Mono", monospace';
  ctx.fillText('SIDE A', cx + lblR * 0.56, cy - 3);
  ctx.font = '600 6.5px "Helvetica Neue", Arial, sans-serif';
  ctx.fillStyle = 'rgba(250,232,200,0.78)';
  ctx.fillText('CAT. SR-X75', cx + lblR * 0.56, cy + 9);

  ctx.fillStyle = '#fff5e4';
  ctx.font = '700 12px Georgia, "Times New Roman", serif';
  ctx.fillText('NOCTURNE IN HI-FI', cx, cy + lblR * 0.30);

  ctx.fillStyle = 'rgba(252,235,204,0.88)';
  ctx.font = '600 6.2px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('1. TOKYO MIDNIGHT · 2. QUARTZ DRIFT · 3. ANALOG BLOOM', cx, cy + lblR * 0.49);

  ctx.fillStyle = 'rgba(244,212,154,0.78)';
  ctx.font = '600 5.5px "JetBrains Mono", monospace';
  ctx.fillText('BIOTRACER · CRYSTAL LOCK · HALF-SPEED MASTER', cx, cy + lblR * 0.65);

  // Precision spindle collar ring
  ctx.fillStyle = '#0d0e12';
  ctx.beginPath();
  ctx.arc(cx, cy, lblR * 0.115, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(248,224,176,0.65)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
}

function drawTrackingDialStrip(ctx, ox, oy, w, h) {
  ctx.fillStyle = '#181c24';
  ctx.fillRect(ox, oy, w, h);
  ctx.fillStyle = '#d4dbe6';
  ctx.fillRect(ox, oy, w, 6);
  ctx.fillRect(ox, oy + h - 6, w, 6);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 30; i++) {
    const x = ox + (i / 30) * w;
    const isMajor = i % 5 === 0;
    ctx.fillStyle = isMajor ? '#f4f7fc' : 'rgba(220,230,245,0.58)';
    ctx.fillRect(x, oy + 8, isMajor ? 3.0 : 1.4, isMajor ? 22 : 12);
    if (isMajor) {
      ctx.font = '700 24px "JetBrains Mono", monospace';
      ctx.fillText((i / 10).toFixed(1), x, oy + 62);
    }
  }
}

function createStaticDeckAtlas(maxAniso) {
  const SIZE = 1024;
  const texture = makeCanvasTex(SIZE, SIZE, (ctx) => {
    ctx.fillStyle = '#14171f';
    ctx.fillRect(0, 0, SIZE, SIZE);

    // Region 1: Top deck silkscreen (0..1024, 0..512)
    ctx.save();
    ctx.beginPath();
    ctx.rect(ATLAS_TOP_RECT.x, ATLAS_TOP_RECT.y, ATLAS_TOP_RECT.w, ATLAS_TOP_RECT.h);
    ctx.clip();
    drawDeckTopSilkscreen(ctx, ATLAS_TOP_RECT.w, ATLAS_TOP_RECT.h);
    ctx.restore();

    // 8px edge bleed between top deck & front apron
    ctx.fillStyle = '#1b1f27';
    ctx.fillRect(0, 512, SIZE, 4);
    ctx.fillStyle = '#b4bcc9';
    ctx.fillRect(0, 516, SIZE, 4);

    // Region 2: Sloped front control apron silkscreen (0..1024, 520..632)
    ctx.save();
    ctx.translate(ATLAS_CONSOLE_RECT.x, ATLAS_CONSOLE_RECT.y);
    ctx.beginPath();
    ctx.rect(0, 0, ATLAS_CONSOLE_RECT.w, ATLAS_CONSOLE_RECT.h);
    ctx.clip();
    drawFrontConsoleSilkscreen(ctx, ATLAS_CONSOLE_RECT.w, ATLAS_CONSOLE_RECT.h);
    ctx.restore();

    // 8px edge bleed below apron
    ctx.fillStyle = '#464f5d';
    ctx.fillRect(0, 632, SIZE, 4);
    ctx.fillStyle = '#090a0d';
    ctx.fillRect(0, 636, SIZE, 4);

    // Region 3: Multi-ring studio LP center label (0..384, 640..1024)
    drawCenterLpLabel(ctx, ATLAS_LABEL_RECT.x, ATLAS_LABEL_RECT.y, ATLAS_LABEL_RECT.w);

    // Region 4: Calibrated tracking-force dial strip (400..1008, 656..752)
    drawTrackingDialStrip(ctx, ATLAS_DIAL_RECT.x, ATLAS_DIAL_RECT.y, ATLAS_DIAL_RECT.w, ATLAS_DIAL_RECT.h);
  }, { srgb: true, maxAniso });

  return {
    texture,
    topUvTransform: [0, (SIZE - (ATLAS_TOP_RECT.y + ATLAS_TOP_RECT.h)) / SIZE, ATLAS_TOP_RECT.w / SIZE, ATLAS_TOP_RECT.h / SIZE],
    consoleUvTransform: [0, (SIZE - (ATLAS_CONSOLE_RECT.y + ATLAS_CONSOLE_RECT.h)) / SIZE, ATLAS_CONSOLE_RECT.w / SIZE, ATLAS_CONSOLE_RECT.h / SIZE],
    dialUvTransform: [
      ATLAS_DIAL_RECT.x / SIZE,
      (SIZE - (ATLAS_DIAL_RECT.y + ATLAS_DIAL_RECT.h)) / SIZE,
      ATLAS_DIAL_RECT.w / SIZE,
      ATLAS_DIAL_RECT.h / SIZE,
    ],
  };
}

// ============================================================================
// GLSL3 ANALYTIC ANISOTROPIC VINYL MICRO-GROOVE SHADER (ZERO CPU PIXEL LOOPS)
// ============================================================================
function createAnisotropicVinylMaterial({ atlasTex }) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      tAtlas: { value: atlasTex },
      uTime: { value: 0.0 },
      uEnergy: { value: 0.0 },
      uHigh: { value: 0.0 },
      uBass: { value: 0.0 },
      uPlatterCenter: { value: new THREE.Vector3(SONY_DECK_LAYOUT.platterX, SONY_DECK_LAYOUT.platterTopY, SONY_DECK_LAYOUT.platterZ) },
      uVinylRadius: { value: SONY_DECK_LAYOUT.vinylRadius },
      uLabelNormR: { value: SONY_DECK_LAYOUT.labelRadius / SONY_DECK_LAYOUT.vinylRadius },
      uStylusWorldPos: { value: new THREE.Vector3(0.48, SONY_DECK_LAYOUT.platterTopY, 2.12) },
      uStylusRadiusNorm: { value: 0.72 },
      uDragActive: { value: 0.0 },
      uCueLampIntensity: { value: 1.0 },
      uStrobePos: { value: new THREE.Vector3(STROBE_TOWER_X + 0.34, 0.42, STROBE_TOWER_Z - 0.14) },
      uStrobeIntensity: { value: 1.0 },
      uKeyIntensity: { value: 1.0 },
      uTintColor: { value: new THREE.Color(0xff9248) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: `
      out vec2 vUv;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out vec3 vWorldTangentX;
      out vec3 vWorldTangentZ;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        mat3 nMat = mat3(modelMatrix);
        vWorldNormal = normalize(nMat * normal);
        vWorldTangentX = normalize(nMat * vec3(1.0, 0.0, 0.0));
        vWorldTangentZ = normalize(nMat * vec3(0.0, 0.0, 1.0));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D tAtlas;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uHigh;
      uniform float uBass;
      uniform vec3 uPlatterCenter;
      uniform float uVinylRadius;
      uniform float uLabelNormR;
      uniform vec3 uStylusWorldPos;
      uniform float uStylusRadiusNorm;
      uniform float uDragActive;
      uniform float uCueLampIntensity;
      uniform vec3 uStrobePos;
      uniform float uStrobeIntensity;
      uniform float uKeyIntensity;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      in vec2 vUv;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec3 vWorldTangentX;
      in vec3 vWorldTangentZ;
      out vec4 fragColor;

      float eucWidth(float x) {
        return length(vec2(dFdx(x), dFdy(x)));
      }

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float anisoWard(vec3 N, vec3 T, vec3 B, vec3 V, vec3 L, float ax, float ay) {
        vec3 H = normalize(L + V);
        float NdotH = max(0.001, dot(N, H));
        float NdotL = max(0.0, dot(N, L));
        float NdotV = max(0.001, dot(N, V));
        if (NdotL <= 0.0) return 0.0;
        float HdotT = dot(H, T);
        float HdotB = dot(H, B);
        float exponent = -2.0 * ((HdotT * HdotT) / (ax * ax) + (HdotB * HdotB) / (ay * ay)) / (1.0 + NdotH);
        return exp(exponent) / (4.0 * 3.14159265 * ax * ay * sqrt(NdotL * NdotV));
      }

      float bandGapMask(float rn) {
        float g = 0.0;
        float w = max(0.0025, eucWidth(rn));
        g = max(g, 1.0 - smoothstep(0.006, 0.006 + w * 2.0 + 0.007, abs(rn - 0.436)));
        g = max(g, 1.0 - smoothstep(0.006, 0.006 + w * 2.0 + 0.007, abs(rn - 0.568)));
        g = max(g, 1.0 - smoothstep(0.006, 0.006 + w * 2.0 + 0.007, abs(rn - 0.706)));
        g = max(g, 1.0 - smoothstep(0.006, 0.006 + w * 2.0 + 0.007, abs(rn - 0.838)));
        g = max(g, 1.0 - smoothstep(0.006, 0.006 + w * 2.0 + 0.007, abs(rn - 0.956)));
        return g;
      }

      void main() {
        vec2 centered = (vUv - 0.5) * 2.0;
        float rNorm = length(centered);
        float ang = atan(centered.y, centered.x);

        float edgeAa = max(0.002, eucWidth(rNorm));
        float isVinyl = smoothstep(uLabelNormR - edgeAa, uLabelNormR + edgeAa, rNorm);
        float isLabel = 1.0 - isVinyl;

        // Analytic deadwax, lead-in, track gaps & modulated spiral micro-grooves
        float inDeadwax = 1.0 - smoothstep(0.388, 0.402, rNorm);
        float inLeadIn = smoothstep(0.968, 0.986, rNorm);
        float isGap = bandGapMask(rNorm) * (1.0 - inDeadwax) * (1.0 - inLeadIn);

        // Multi-frequency analytic spiral grooves with Euclidean derivative AA (zero moire at 5K!)
        float fmCarrier = sin(ang * 18.0 + rNorm * 82.0) * 0.28 + cos(ang * 48.0 - rNorm * 165.0) * 0.14;
        float grooveFreq = 460.0;
        float groovePhase = rNorm * grooveFreq + ang * 0.95 + fmCarrier;
        float grooveAa = smoothstep(1.35, 0.28, eucWidth(groovePhase));
        float songMod = 0.65 + 0.35 * sin(rNorm * 38.0 + 1.2) * cos(rNorm * 14.0);
        float grooveSlope = cos(groovePhase) * 0.42 * songMod * grooveAa;
        float deadwaxSpiral = cos(rNorm * 95.0 + ang * 1.0) * 0.09 * inDeadwax;

        float slopeRadial = mix(grooveSlope, deadwaxSpiral, inDeadwax);
        slopeRadial *= (1.0 - isGap) * (1.0 - inLeadIn * 0.72);
        float slopeTan = sin(groovePhase * 2.0 + ang * 22.0) * 0.032 * grooveAa * (1.0 - isGap) * (1.0 - inDeadwax);

        // Center paper label lookup from static 1024x1024 atlas (strictly clamped to [0.002..0.373])
        vec2 lblCoord = clamp((centered / max(0.001, uLabelNormR)) * 0.485 + 0.5, 0.008, 0.992);
        vec2 atlasUv = lblCoord * 0.375;
        vec3 labelAlbedo = texture(tAtlas, atlasUv).rgb;

        // Analytic cotton-rag paper texture & embossed pressing ring bump (r = 0.44 * labelRadius)
        float rLbl = rNorm / max(0.001, uLabelNormR);
        float pressDist = (rLbl - 0.44) / 0.022;
        float pressSlope = (abs(pressDist) < 2.6) ? (-pressDist * exp(-pressDist * pressDist * 0.55) * 0.32) : 0.0;
        float fiber = (hash21(centered * 320.0) - 0.5) * 0.045;
        labelAlbedo = max(vec3(0.0), labelAlbedo + vec3(fiber * 0.5));

        // Subtle Color Tray accent tint on label outer gold rim without muddying jet-black vinyl
        if (uTintStrength > 0.001 && isLabel > 0.01) {
          float borderMask = smoothstep(0.76, 0.98, rLbl);
          labelAlbedo = mix(labelAlbedo, labelAlbedo * mix(vec3(1.0), uTintColor * 1.42, 0.52), uTintStrength * (0.24 + 0.50 * borderMask));
        }

        // Jet-black pressed 180g PVC vinyl albedo modulated by song band density
        float trackTone = 0.011 + 0.008 * (0.5 + 0.5 * sin(rNorm * 58.0 + fmCarrier * 0.3));
        vec3 vinylAlbedo = vec3(trackTone * 0.92, trackTone * 0.98, trackTone * 1.12);
        vinylAlbedo = mix(vinylAlbedo, vec3(0.006, 0.007, 0.010), max(isGap, inDeadwax * 0.65));
        vinylAlbedo += vec3(0.022, 0.024, 0.030) * inLeadIn;
        vinylAlbedo += vec3(0.007) * smoothstep(-0.3, 0.6, grooveSlope) * (1.0 - isGap);
        vec3 albedo = mix(labelAlbedo, vinylAlbedo, isVinyl);

        // World-space radial & tangential groove basis
        vec3 Nbase = normalize(vWorldNormal);
        vec2 dir2 = rNorm > 0.001 ? centered / rNorm : vec2(1.0, 0.0);
        vec3 B_radial = normalize(vWorldTangentX * dir2.x - vWorldTangentZ * dir2.y);
        vec3 T_groove = normalize(cross(Nbase, B_radial));

        float activeSlopeR = mix(pressSlope, slopeRadial, isVinyl);
        float activeSlopeT = mix(fiber * 0.35, slopeTan, isVinyl);
        vec3 N = normalize(Nbase + B_radial * (activeSlopeR * 0.44) + T_groove * (activeSlopeT * 0.38));

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L1 = normalize(vec3(-6.2, 12.0, 7.6) - vWorldPos);
        vec3 L2 = normalize(vec3(5.6, 12.4, -5.8) - vWorldPos);
        vec3 Lrim = normalize(vec3(11.0, 5.2, -7.2) - vWorldPos);

        vec3 C1 = vec3(1.00, 0.95, 0.88) * (1.36 * uKeyIntensity);
        vec3 C2 = vec3(0.90, 0.96, 1.00) * (1.16 * uKeyIntensity);
        vec3 Crim = mix(vec3(0.56, 0.80, 1.00), uTintColor * 1.15, uTintStrength * 0.62) * 0.78;

        float d1 = max(0.0, dot(N, L1));
        float d2 = max(0.0, dot(N, L2));
        float dRim = max(0.0, dot(N, Lrim));
        vec3 ambient = albedo * mix(vec3(0.32, 0.30, 0.29), vec3(0.24, 0.26, 0.30), isVinyl);
        vec3 diffuse = albedo * (C1 * d1 * 0.62 + C2 * d2 * 0.38 + Crim * dRim * 0.18);

        // Sweeping double-lobed bow-tie Ward anisotropic specular highlights
        float glossyMask = max(isGap, max(inDeadwax, inLeadIn * 0.85));
        float ax = mix(0.052, 0.022, glossyMask);
        float ay = mix(0.46, 0.14, glossyMask);
        float shimmer = 1.0 + 0.06 * sin(rNorm * 240.0 + uTime * 3.0) * (0.25 + uHigh * 0.75 + uEnergy * 0.35);

        float spec1 = anisoWard(N, T_groove, B_radial, V, L1, ax, ay);
        float spec2 = anisoWard(N, T_groove, B_radial, V, L2, ax * 1.15, ay * 0.92);
        float specRim = anisoWard(N, T_groove, B_radial, V, Lrim, ax * 1.32, ay * 1.12);

        float NdotV = max(0.0, dot(N, V));
        float fresnel = 0.045 + 0.955 * pow(max(1e-5, 1.0 - NdotV), 5.0);

        float grooveHighlight = 0.86 + 0.14 * sin(rNorm * 380.0 + fmCarrier) * smoothstep(1.2, 0.3, eucWidth(rNorm * 380.0));
        vec3 vinylSpec = (C1 * spec1 * 0.60 + C2 * spec2 * 0.48 + Crim * specRim * 0.36)
          * (0.48 + fresnel * 1.85) * grooveHighlight * shimmer * (1.0 + glossyMask * 0.65);

        // Crisp concentric lead-in rim bevel sheen
        float outerRim = smoothstep(0.978, 0.996, rNorm) * 0.22 * fresnel;

        // Matte cotton paper center label sheen (zero plastic gloss)
        vec3 H1 = normalize(L1 + V);
        float labelSpec = pow(max(1e-5, dot(N, H1)), 12.0) * 0.032;

        // Subtle label raised-plateau edge shadow lip
        float labelLip = smoothstep(uLabelNormR - 0.008, uLabelNormR + 0.002, rNorm) * (1.0 - smoothstep(uLabelNormR + 0.002, uLabelNormR + 0.018, rNorm));
        vec3 lipHighlight = vec3(0.10, 0.11, 0.14) * labelLip * fresnel;

        // Warm orange-neon strobe tower grazing spill along left rim
        vec3 toStrobe = uStrobePos - vWorldPos;
        float strobeDist = length(toStrobe);
        float strobeAtten = 1.0 / (1.0 + strobeDist * strobeDist * 0.82);
        vec3 strobeContrib = vec3(1.0, 0.35, 0.08) * strobeAtten * uStrobeIntensity * (0.14 + 0.48 * isVinyl * fresnel);

        // Warm micro-cue pinpoint target lamp illuminating the needle drop point on the grooves
        vec3 toStylus = uStylusWorldPos - vWorldPos;
        float styDist = length(toStylus.xz);
        float cuePool = exp(-styDist * styDist * 5.0) * uCueLampIntensity * isVinyl;
        vec3 cueColor = mix(vec3(1.0, 0.72, 0.36), uTintColor * 1.25, uTintStrength * 0.45);
        vec3 cueLight = cueColor * cuePool * (0.28 + 0.14 * uBass + 0.22 * uDragActive);

        // Subtle track groove ring under diamond stylus when dragging across bands
        float ringDiff = abs(rNorm - uStylusRadiusNorm);
        float trackRing = exp(-(ringDiff * ringDiff) / 0.00008) * isVinyl * (0.14 + 0.86 * uDragActive);
        vec3 ringGlow = mix(vec3(1.0, 0.78, 0.42), uTintColor * 1.3, uTintStrength * 0.5) * trackRing * 0.62;

        vec3 color = ambient + diffuse
          + vinylSpec * isVinyl
          + vec3(labelSpec) * isLabel
          + lipHighlight + strobeContrib + cueLight + ringGlow + vec3(outerRim);

        fragColor = vec4(max(vec3(0.0), color), 1.0);
      }
    `,
  });
}

// ============================================================================
// GLSL3 16-SEGMENT STEREO L/R VFD PEAK LEVEL METER (100% GPU, 0 CANVAS REDRAWS)
// ============================================================================
function createVfdShaderMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uLevelL: { value: 0.0 },
      uLevelR: { value: 0.0 },
      uPeakL: { value: 0.0 },
      uPeakR: { value: 0.0 },
      uQuartzLocked: { value: 1.0 },
      uRpmMode: { value: 33.33 },
      uStrobePhase: { value: 0.0 },
      uStrobeGlow: { value: 1.0 },
      uTime: { value: 0.0 },
      uTintColor: { value: new THREE.Color(0x28ecff) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uLevelL;
      uniform float uLevelR;
      uniform float uPeakL;
      uniform float uPeakR;
      uniform float uQuartzLocked;
      uniform float uRpmMode;
      uniform float uStrobePhase;
      uniform float uStrobeGlow;
      uniform float uTime;
      uniform vec3 uTintColor;
      uniform float uTintStrength;

      in vec2 vUv;
      out vec4 fragColor;

      float eucWidth(float x) {
        return length(vec2(dFdx(x), dFdy(x)));
      }

      float sdBox(vec2 p, vec2 b) {
        vec2 d = abs(p) - b;
        return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
      }

      // Hexagonal anode micro-mesh mask (Euclidean derivative AA, zero raw fwidth)
      float hexMeshMask(vec2 p) {
        const vec2 s = vec2(1.0, 1.7320508);
        vec4 hC = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
        vec4 h = vec4(p - hC.xy * s, p - (hC.zw + 0.5) * s);
        vec2 q = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw;
        float dist = max(dot(abs(q), normalize(vec2(1.0, 1.7320508))), abs(q.x));
        float edge = abs(dist - 0.45);
        float w = max(0.015, eucWidth(dist));
        return 1.0 - smoothstep(0.04, 0.04 + w * 1.4, edge);
      }

      // Minimal crisp SDF glyphs for L & R channel labels inside vacuum glass
      float glyphL(vec2 p) {
        float d = sdBox(p - vec2(-0.08, 0.0), vec2(0.055, 0.28));
        return min(d, sdBox(p - vec2(0.05, -0.225), vec2(0.16, 0.055)));
      }
      float glyphR(vec2 p) {
        float d = sdBox(p - vec2(-0.10, 0.0), vec2(0.055, 0.28));
        d = min(d, sdBox(p - vec2(0.03, 0.225), vec2(0.15, 0.055)));
        d = min(d, sdBox(p - vec2(0.03, 0.02), vec2(0.14, 0.05)));
        d = min(d, sdBox(p - vec2(0.15, 0.12), vec2(0.05, 0.13)));
        // Diagonal leg
        vec2 lp = p - vec2(0.07, -0.14);
        vec2 rot = vec2(lp.x * 0.80 + lp.y * 0.60, -lp.x * 0.60 + lp.y * 0.80);
        return min(d, sdBox(rot, vec2(0.052, 0.18)));
      }

      void main() {
        vec2 uv = vUv;
        // Aspect of VFD screen: width = 3.24, height = 0.44 -> 7.36 : 1
        vec2 pAspect = vec2(uv.x * 7.36, uv.y);

        // Deep smoked dark-cyan vacuum tube backing + inner bezel shadow
        vec3 col = vec3(0.012, 0.022, 0.032);
        float edgeShade = smoothstep(0.0, 0.06, uv.x) * smoothstep(0.0, 0.06, 1.0 - uv.x)
                        * smoothstep(0.0, 0.12, uv.y) * smoothstep(0.0, 0.12, 1.0 - uv.y);
        col *= (0.45 + 0.55 * edgeShade);

        // Warm faint tungsten cathode filament wires spanning tube behind anode grid
        float filY1 = abs(uv.y - 0.28);
        float filY2 = abs(uv.y - 0.50);
        float filY3 = abs(uv.y - 0.72);
        float filMask = exp(-filY1 * filY1 * 18000.0) + exp(-filY2 * filY2 * 18000.0) + exp(-filY3 * filY3 * 18000.0);
        float endGlow = 0.65 + 0.35 * exp(-min(uv.x, 1.0 - uv.x) * 8.0);
        col += vec3(0.28, 0.11, 0.035) * filMask * endGlow * (0.48 + 0.06 * sin(uTime * 12.0));

        // Left L / R phosphor channel glyphs
        float gL = glyphL(vec2((uv.x - 0.042) * 14.0, (uv.y - 0.71) * 2.8));
        float gR = glyphR(vec2((uv.x - 0.042) * 14.0, (uv.y - 0.29) * 2.8));
        float gAa = max(0.015, eucWidth(gL));
        float gGlow = 1.0 - smoothstep(0.0, gAa + 0.035, min(gL, gR));
        col += vec3(0.55, 0.90, 1.00) * gGlow * 0.95;

        // 16 beveled stereo peak meter segments spanning uv.x in [0.095, 0.875]
        float barStart = 0.095;
        float barEnd = 0.875;
        float normX = (uv.x - barStart) / (barEnd - barStart);
        if (normX >= 0.0 && normX <= 1.0) {
          float fIdx = normX * 16.0;
          float segIdx = floor(fIdx);
          float cellX = fract(fIdx) - 0.5;
          float tSeg = (segIdx + 0.5) / 16.0;

          // Center scale tick marks (-40..+3 dB hairline ticks between L and R)
          float tickBox = sdBox(vec2(cellX, (uv.y - 0.50) * 8.0), vec2(0.045, 0.22));
          float tickLit = 1.0 - smoothstep(0.0, 0.03 + eucWidth(tickBox), tickBox);
          vec3 tickCol = segIdx >= 13.5 ? vec3(0.95, 0.28, 0.22) : (segIdx >= 11.5 ? vec3(1.0, 0.72, 0.26) : vec3(0.32, 0.68, 0.78));
          col += tickCol * tickLit * 0.62;

          // Color zones: ice-cyan (-40..-3 dB), amber transition, crimson (0 / +3 dB)
          vec3 cyanOn = mix(vec3(0.14, 0.94, 1.00), uTintColor * 1.18, uTintStrength * 0.48);
          vec3 amberOn = vec3(1.00, 0.68, 0.16);
          vec3 redOn = vec3(1.00, 0.16, 0.14);
          vec3 onCol = segIdx >= 13.5 ? redOn : (segIdx >= 11.5 ? amberOn : cyanOn);
          vec3 offCol = segIdx >= 13.5 ? vec3(0.06, 0.02, 0.022) : (segIdx >= 11.5 ? vec3(0.055, 0.042, 0.020) : vec3(0.020, 0.048, 0.060));

          float litLCount = clamp(uLevelL, 0.0, 1.0) * 16.0;
          float litRCount = clamp(uLevelR, 0.0, 1.0) * 16.0;
          float peakLIdx = (uPeakL > 0.025) ? min(15.0, floor(clamp(uPeakL, 0.0, 1.0) * 15.999)) : -1.0;
          float peakRIdx = (uPeakR > 0.025) ? min(15.0, floor(clamp(uPeakR, 0.0, 1.0) * 15.999)) : -1.0;

          // Upper L bar (uv.y in [0.58, 0.85]) and lower R bar (uv.y in [0.15, 0.42])
          for (int row = 0; row < 2; row++) {
            float ry = row == 0 ? 0.715 : 0.285;
            float dy = uv.y - ry;
            float dSeg = sdBox(vec2(cellX, dy * 3.65), vec2(0.39, 0.43)) - 0.035;
            float wAa = max(0.015, eucWidth(dSeg));
            float fillMask = 1.0 - smoothstep(-wAa, wAa, dSeg);
            float haloMask = exp(-max(0.0, dSeg) * 10.0);

            float lvl = row == 0 ? litLCount : litRCount;
            float pIdx = row == 0 ? peakLIdx : peakRIdx;
            float isLit = step(segIdx + 0.35, lvl);
            float isPeak = step(abs(segIdx - pIdx), 0.25);
            float segActive = max(isLit, isPeak);

            // Anode segment phosphor emission + brighter center core + crisp peak cap
            float coreShade = 0.86 + 0.28 * (1.0 - abs(dy * 7.2));
            float peakBoost = isPeak > 0.5 ? 1.38 : 1.0;
            vec3 segEm = mix(offCol, onCol * coreShade * (1.58 * peakBoost), segActive);
            col += segEm * fillMask;
            col += onCol * haloMask * segActive * 0.26;
          }
        }

        // Right-side VFD status pills: LOCK indicator (uQuartzLocked) + 33/45 RPM mode bars
        vec2 lockP = vec2((uv.x - 0.932) * 14.0, (uv.y - 0.72) * 2.8);
        float dLock = sdBox(lockP, vec2(0.50, 0.20)) - 0.04;
        float lockMask = 1.0 - smoothstep(0.0, 0.04 + eucWidth(dLock), dLock);
        vec3 lockCol = mix(vec3(0.05, 0.08, 0.07), vec3(0.16, 1.0, 0.64) * 1.45, uQuartzLocked);
        col = mix(col, lockCol, lockMask);

        // RPM bars: top pill = 33, bottom pill = 45
        float is45 = step(40.0, uRpmMode);
        vec2 r33P = vec2((uv.x - 0.932) * 14.0, (uv.y - 0.44) * 2.8);
        vec2 r45P = vec2((uv.x - 0.932) * 14.0, (uv.y - 0.22) * 2.8);
        float m33 = 1.0 - smoothstep(0.0, 0.04 + eucWidth(sdBox(r33P, vec2(0.50, 0.14))), sdBox(r33P, vec2(0.50, 0.14)));
        float m45 = 1.0 - smoothstep(0.0, 0.04 + eucWidth(sdBox(r45P, vec2(0.50, 0.14))), sdBox(r45P, vec2(0.50, 0.14)));
        col = mix(col, mix(vec3(0.04, 0.06, 0.07), vec3(0.22, 0.92, 1.0) * 1.35, 1.0 - is45), m33);
        col = mix(col, mix(vec3(0.06, 0.04, 0.02), vec3(1.0, 0.58, 0.16) * 1.35, is45), m45);

        // Subtle animated strobe-lock optical phase pulse on LOCK border
        float phaseWave = 0.85 + 0.15 * sin(uStrobePhase) * uStrobeGlow;
        col *= mix(1.0, phaseWave, lockMask * 0.28);

        // Recessed hexagonal anode micro-mesh overlaid across the entire vacuum tube
        float hex = hexMeshMask(pAspect * 26.0);
        col *= (1.0 - hex * 0.22);

        // Smoked glass diagonal studio reflection streak
        float diag = (uv.x * 0.8 + uv.y * 0.55) - 0.62;
        float glassSheen = exp(-diag * diag * 18.0) * 0.055;
        col += vec3(0.68, 0.86, 1.00) * glassSheen;

        fragColor = vec4(max(vec3(0.0), col), 1.0);
      }
    `,
  });
}

// ============================================================================
// CAD-GRADE CHAMFERED GEOMETRY HELPERS
// ============================================================================
function createRoundedRectShape(width, height, radius) {
  const s = new THREE.Shape();
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw, hh);
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

function createChamferedSlabGeo(width, height, depth, radius = 0.08, bevel = 0.025, curveSegments = 2, bevelSegments = 1) {
  const coreH = Math.max(0.004, height - bevel * 2);
  const w = Math.max(0.01, width - bevel * 2);
  const d = Math.max(0.01, depth - bevel * 2);
  let shape;
  if (curveSegments <= 2) {
    shape = new THREE.Shape();
    const hw = w * 0.5;
    const hh = d * 0.5;
    const r = Math.min(radius, hw, hh);
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.lineTo(hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.lineTo(hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.lineTo(-hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.closePath();
  } else {
    shape = createRoundedRectShape(w, d, radius);
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: coreH,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: curveSegments <= 2 ? 1 : bevelSegments,
    curveSegments: Math.max(1, curveSegments),
  });
  geo.rotateX(-Math.PI * 0.5);
  geo.translate(0, -height * 0.5 + bevel, 0);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  return geo;
}

function createRecessedDeckPlateGeometry(width, depth, holeLocalX, holeLocalZ, holeRadius) {
  const shape = createRoundedRectShape(width, depth, 0.22);
  const hole = new THREE.Path();
  hole.absarc(holeLocalX, -holeLocalZ, holeRadius, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
    curveSegments: 36,
  });
  geo.rotateX(-Math.PI * 0.5);

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const pz = pos.getZ(i);
    uv.setXY(i, (px + width * 0.5) / width, 1.0 - (pz + depth * 0.5) / depth);
  }
  uv.needsUpdate = true;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  return geo;
}

function createPlanarDiscGeometry(radius, segments = 128) {
  const geo = new THREE.CircleGeometry(radius, segments);
  geo.rotateX(-Math.PI * 0.5);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const pz = pos.getZ(i);
    uv.setXY(i, 0.5 + px / (radius * 2), 0.5 - pz / (radius * 2));
  }
  uv.needsUpdate = true;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  return geo;
}

function createPerforatedHeadshellGeometry() {
  // Tapered Sony SH-165 magnesium headshell silhouette with 3 milled weight-relief slots
  const s = new THREE.Shape();
  s.moveTo(-0.155, -0.36);
  s.lineTo(0.155, -0.36);
  s.lineTo(0.165, 0.02);
  s.quadraticCurveTo(0.160, 0.28, 0.095, 0.36);
  s.lineTo(-0.095, 0.36);
  s.quadraticCurveTo(-0.160, 0.28, -0.165, 0.02);
  s.closePath();

  // 3 milled weight-relief through-slots
  const slots = [
    { cx: 0.0, cy: -0.17, hw: 0.068, hh: 0.036 },
    { cx: 0.0, cy: 0.0, hw: 0.072, hh: 0.038 },
    { cx: 0.0, cy: 0.17, hw: 0.056, hh: 0.034 },
  ];
  for (const sl of slots) {
    const hole = new THREE.Path();
    hole.moveTo(sl.cx - sl.hw, sl.cy - sl.hh);
    hole.lineTo(sl.cx + sl.hw, sl.cy - sl.hh);
    hole.lineTo(sl.cx + sl.hw, sl.cy + sl.hh);
    hole.lineTo(sl.cx - sl.hw, sl.cy + sl.hh);
    hole.closePath();
    s.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.048,
    bevelEnabled: true,
    bevelThickness: 0.011,
    bevelSize: 0.009,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.rotateX(-Math.PI * 0.5);
  geo.translate(0, -0.024, 0);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// MAIN SCENE BUILDER: SONY PS-X75 BIOTRACER DIRECT-DRIVE STUDIO TURNTABLE
// ============================================================================
export function buildSonyTurntableScene(scene, library, options = {}) {
  const buildStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  const renderer = options.renderer || null;
  const maxAniso = renderer ? Math.min(8, renderer.capabilities?.getMaxAnisotropy?.() || 4) : 4;

  // Dedicated high-contrast Studio Softbox PMREM environment reflections
  const studioEnvRT = renderer ? track(createTurntableStudioEnvironment(renderer)) : null;
  scene.background = new THREE.Color(0x06070a);
  scene.fog = new THREE.FogExp2(0x06070a, 0.014);
  if (studioEnvRT?.texture) {
    scene.environment = studioEnvRT.texture;
  } else if (library?.envRT?.texture) {
    scene.environment = library.envRT.texture;
  }

  // Lightweight cached brushed-metal normal/roughness maps (zero multi-second CPU loops!)
  const brushedNormal = (library && library.brushedMetal && library.brushedMetal.normalMap) || null;
  const brushedRough = (library && library.brushedMetal && library.brushedMetal.roughnessMap) || null;

  // Single static 1024x1024 crisp silkscreen/label/dial atlas (0 runtime uploads!)
  const atlas = createStaticDeckAtlas(maxAniso);
  track(atlas.texture);

  // ============================================================================
  // SHARED PBR HARDWARE MATERIAL PROFILES
  // ============================================================================
  const sbmcPlinthMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x1a1e26,
    roughness: 0.42,
    metalness: 0.34,
    clearcoat: 0.24,
    clearcoatRoughness: 0.38,
    envMapIntensity: 1.05,
  }));

  const satinAluminumMat = track(new THREE.MeshPhysicalMaterial({
    color: 0xc8d0dc,
    roughness: 0.26,
    metalness: 0.92,
    anisotropy: 0.80,
    envMapIntensity: 1.24,
  }));

  const gunmetalAnodizedMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x242a34,
    roughness: 0.32,
    metalness: 0.80,
    anisotropy: 0.56,
    envMapIntensity: 1.08,
  }));

  const mirrorChromeMat = track(new THREE.MeshPhysicalMaterial({
    color: 0xe8eef6,
    roughness: 0.14,
    metalness: 0.95,
    clearcoat: 0.24,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.15,
  }));

  const neopreneRubberMat = track(new THREE.MeshStandardMaterial({
    color: 0x101216,
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.32,
  }));

  const goldCartridgeMat = track(new THREE.MeshPhysicalMaterial({
    color: 0xddae54,
    roughness: 0.18,
    metalness: 0.95,
    clearcoat: 0.34,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.45,
  }));

  const smokedLensMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x1e1310,
    roughness: 0.10,
    metalness: 0.15,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.30,
  }));

  // ============================================================================
  // STUDIO CONSOLE SURFACE (DARK WALNUT / OBSIDIAN, SMOOTH STUDIO FALLOFF)
  // ============================================================================
  const deckGroup = new THREE.Group();
  scene.add(deckGroup);

  const benchGeo = track(new THREE.PlaneGeometry(76, 48, 1, 1));
  benchGeo.rotateX(-Math.PI * 0.5);
  const benchMat = track(new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.56,
    metalness: 0.06,
    clearcoat: 0.18,
    clearcoatRoughness: 0.44,
    envMapIntensity: 0.65,
  }));
  const benchSlab = new THREE.Mesh(benchGeo, benchMat);
  benchSlab.position.set(0.0, BENCH_TOP_Y, 0.4);
  deckGroup.add(benchSlab);

  // Subtle brushed bronze front edge reveal trim along console
  const benchTrimGeo = track(createChamferedSlabGeo(46.0, 0.12, 0.24, 0.04, 0.02, 8, 2));
  const benchTrim = new THREE.Mesh(benchTrimGeo, gunmetalAnodizedMat);
  benchTrim.position.set(0.0, BENCH_TOP_Y - 0.08, 11.4);
  deckGroup.add(benchTrim);

  // ============================================================================
  // 1. DEAD-CENTER SYMMETRIC SONY SBMC PLINTH & CHAMFERED APRON (x in [-6.10, +6.10])
  // ============================================================================
  // Lower recessed chassis sub-base
  const subBaseShape = createRoundedRectShape(11.76, 8.06, 0.30);
  const subBaseGeo = track(new THREE.ExtrudeGeometry(subBaseShape, {
    depth: 0.10,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 1,
    curveSegments: 8,
  }));
  subBaseGeo.rotateX(-Math.PI * 0.5);
  const subBase = new THREE.Mesh(subBaseGeo, gunmetalAnodizedMat);
  subBase.position.set(0.0, -0.70, 0.0);
  deckGroup.add(subBase);

  // Main beveled Sony SBMC dark metallic-charcoal plinth cabinet (2.5mm-scale specular chamfers)
  const plinthShape = createRoundedRectShape(12.10, 8.40, 0.30);
  const plinthGeo = track(new THREE.ExtrudeGeometry(plinthShape, {
    depth: 0.65,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.045,
    bevelSegments: 2,
    curveSegments: 12,
  }));
  plinthGeo.rotateX(-Math.PI * 0.5);
  const plinthCabinet = new THREE.Mesh(plinthGeo, sbmcPlinthMat);
  plinthCabinet.position.set(0.0, -0.58, 0.0);
  deckGroup.add(plinthCabinet);

  // Wraparound satin brushed-aluminum mid-chassis inlay belt
  const trimBandShape = createRoundedRectShape(12.22, 8.52, 0.32);
  const trimBandGeo = track(new THREE.ExtrudeGeometry(trimBandShape, {
    depth: 0.068,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 1,
    curveSegments: 10,
  }));
  trimBandGeo.rotateX(-Math.PI * 0.5);
  const trimBand = new THREE.Mesh(trimBandGeo, satinAluminumMat);
  trimBand.position.set(0.0, -0.09, 0.0);
  deckGroup.add(trimBand);

  // Top Anodized Deck Plate with TRUE Recessed Circular Platter Well Cutout (spans x in [-5.96, +5.96], z in [-4.12, +3.08])
  const deckTopMat = track(new THREE.MeshPhysicalMaterial({
    map: atlas.texture,
    color: 0xffffff,
    roughness: 0.32,
    metalness: 0.72,
    anisotropy: 0.65,
    envMapIntensity: 1.15,
  }));
  const deckPlateGeo = track(createRecessedDeckPlateGeometry(
    11.92,
    7.20,
    SONY_DECK_LAYOUT.platterX,
    SONY_DECK_LAYOUT.platterZ - (-0.52),
    3.46,
  ));
  const deckPlate = new THREE.Mesh(deckPlateGeo, deckTopMat);
  deckPlate.position.set(0.0, 0.095, -0.52);
  deckGroup.add(deckPlate);

  // Dark cast-metal platter well floor & diamond-turned inner collar ring
  const wellFloorGeo = track(new THREE.CylinderGeometry(3.52, 3.52, 0.06, 64));
  const wellFloor = new THREE.Mesh(wellFloorGeo, neopreneRubberMat);
  wellFloor.position.set(SONY_DECK_LAYOUT.platterX, 0.12, SONY_DECK_LAYOUT.platterZ);
  deckGroup.add(wellFloor);

  const wellRimGeo = track(new THREE.TorusGeometry(3.48, 0.036, 8, 96));
  const wellRim = new THREE.Mesh(wellRimGeo, satinAluminumMat);
  wellRim.rotation.x = Math.PI * 0.5;
  wellRim.position.set(SONY_DECK_LAYOUT.platterX, 0.20, SONY_DECK_LAYOUT.platterZ);
  deckGroup.add(wellRim);

  // Ergonomic angled brushed-aluminum front control apron (beveled ExtrudeGeometry, zero sharp Box edges!)
  const consoleBarGeo = track(createChamferedSlabGeo(12.06, CONSOLE_THICK, CONSOLE_DEPTH, 0.14, 0.022, 6, 2));
  const consoleBar = new THREE.Mesh(consoleBarGeo, satinAluminumMat);
  consoleBar.position.set(0.0, CONSOLE_CENTER_Y, CONSOLE_CENTER_Z);
  consoleBar.rotation.x = CONSOLE_TILT;
  deckGroup.add(consoleBar);

  // Front apron silkscreen overlay plane flush 0.002 above sloped bar top
  const consoleFaceGeo = track(new THREE.PlaneGeometry(11.98, CONSOLE_DEPTH - 0.04));
  consoleFaceGeo.rotateX(-Math.PI * 0.5);
  const consoleFace = new THREE.Mesh(consoleFaceGeo, deckTopMat);
  const apronNormalOff = CONSOLE_THICK * 0.5 + 0.0025;
  consoleFace.position.set(
    0.0,
    CONSOLE_CENTER_Y + apronNormalOff * Math.cos(CONSOLE_TILT),
    CONSOLE_CENTER_Z + apronNormalOff * Math.sin(CONSOLE_TILT),
  );
  consoleFace.rotation.x = CONSOLE_TILT;
  deckGroup.add(consoleFace);

  // Recessed Stereo L/R 16-Segment VFD Display Bezel & GLSL3 Screen (x in [-3.74, -0.34])
  const vfdGroup = new THREE.Group();
  const vfdLocalZ = 0.08;
  const vfdNormalY = CONSOLE_THICK * 0.5 + 0.004;
  vfdGroup.position.set(
    -2.04,
    CONSOLE_CENTER_Y + vfdNormalY * Math.cos(CONSOLE_TILT) - vfdLocalZ * Math.sin(CONSOLE_TILT),
    CONSOLE_CENTER_Z + vfdNormalY * Math.sin(CONSOLE_TILT) + vfdLocalZ * Math.cos(CONSOLE_TILT),
  );
  vfdGroup.rotation.x = CONSOLE_TILT;
  deckGroup.add(vfdGroup);

  const vfdOuterBezelGeo = track(createChamferedSlabGeo(3.40, 0.056, 0.54, 0.06, 0.012, 2, 1));
  const vfdFrame = new THREE.Mesh(vfdOuterBezelGeo, gunmetalAnodizedMat);
  vfdFrame.position.y = 0.002;
  vfdGroup.add(vfdFrame);

  const vfdTrimGeo = track(createChamferedSlabGeo(3.30, 0.022, 0.48, 0.045, 0.005, 2, 1));
  const vfdTrim = new THREE.Mesh(vfdTrimGeo, satinAluminumMat);
  vfdTrim.position.y = 0.022;
  vfdGroup.add(vfdTrim);

  const vfdScreenGeo = track(new THREE.PlaneGeometry(3.24, 0.44));
  vfdScreenGeo.rotateX(-Math.PI * 0.5);
  const vfdScreenMat = track(createVfdShaderMaterial());
  const vfdScreen = new THREE.Mesh(vfdScreenGeo, vfdScreenMat);
  vfdScreen.position.y = 0.036;
  vfdGroup.add(vfdScreen);

  // 4 Machined Elastomer-Ringed Aluminum Isolation Feet (64-seg LatheGeometry)
  const footProfile = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.64, 0.0),
    new THREE.Vector2(0.66, 0.05),
    new THREE.Vector2(0.58, 0.14),
    new THREE.Vector2(0.64, 0.18),
    new THREE.Vector2(0.64, 0.28),
    new THREE.Vector2(0.54, 0.34),
    new THREE.Vector2(0.54, 0.38),
    new THREE.Vector2(0.01, 0.38),
  ];
  const footGeo = track(new THREE.LatheGeometry(footProfile, 64));
  const footRingGeo = track(new THREE.TorusGeometry(0.62, 0.032, 8, 48));
  const feet = new THREE.InstancedMesh(footGeo, gunmetalAnodizedMat, 4);
  const footRings = new THREE.InstancedMesh(footRingGeo, satinAluminumMat, 4);
  const footCoords = [
    [-4.95, BENCH_TOP_Y, -3.25],
    [4.95, BENCH_TOP_Y, -3.25],
    [-4.95, BENCH_TOP_Y, 3.25],
    [4.95, BENCH_TOP_Y, 3.25],
  ];
  const _mat4 = new THREE.Matrix4();
  const _tmpM = new THREE.Matrix4();
  const _rotX90 = new THREE.Matrix4().makeRotationX(Math.PI * 0.5);
  footCoords.forEach(([fx, fy, fz], idx) => {
    _mat4.makeTranslation(fx, fy, fz);
    feet.setMatrixAt(idx, _mat4);
    _tmpM.makeTranslation(fx, fy + 0.21, fz).multiply(_rotX90);
    footRings.setMatrixAt(idx, _tmpM);
  });
  feet.instanceMatrix.needsUpdate = true;
  footRings.instanceMatrix.needsUpdate = true;
  deckGroup.add(feet, footRings);

  // Rear Hinged Dustcover Brackets (symmetric around x = 0, chamfered blocks + 32-seg hinge caps)
  const hingeGeo = track(createChamferedSlabGeo(0.86, 0.22, 0.34, 0.04, 0.018, 2, 1));
  const hingeCapGeo = track(new THREE.CylinderGeometry(0.095, 0.095, 0.86, 32));
  hingeCapGeo.rotateZ(Math.PI * 0.5);
  const hingeBlocks = new THREE.InstancedMesh(hingeGeo, gunmetalAnodizedMat, 2);
  const hingeCaps = new THREE.InstancedMesh(hingeCapGeo, satinAluminumMat, 2);
  [-3.85, 3.85].forEach((hx, idx) => {
    _mat4.makeTranslation(hx, 0.16, -4.16);
    hingeBlocks.setMatrixAt(idx, _mat4);
    _mat4.makeTranslation(hx, 0.27, -4.16);
    hingeCaps.setMatrixAt(idx, _mat4);
  });
  hingeBlocks.instanceMatrix.needsUpdate = true;
  hingeCaps.instanceMatrix.needsUpdate = true;
  deckGroup.add(hingeBlocks, hingeCaps);

  // Precision Chassis Recessed Hex Fasteners (InstancedMesh)
  const screwGeo = track(new THREE.CylinderGeometry(0.048, 0.048, 0.032, 16));
  const screwCoords = [
    [-5.72, 0.205, -3.86], [5.72, 0.205, -3.86],
    [-5.72, 0.205, 2.86], [5.72, 0.205, 2.86],
    [2.42, 0.205, -2.96], [3.82, 0.205, -2.96],
    [2.42, 0.205, -1.36], [3.82, 0.205, -1.36],
  ];
  const screws = new THREE.InstancedMesh(screwGeo, satinAluminumMat, screwCoords.length);
  screwCoords.forEach(([sx, sy, sz], i) => {
    _mat4.makeTranslation(sx, sy, sz);
    screws.setMatrixAt(i, _mat4);
  });
  screws.instanceMatrix.needsUpdate = true;
  deckGroup.add(screws);

  // ============================================================================
  // 2. CAST-ALUMINUM PLATTER (192-SEG LATHE), 4-ROW 3D STROBE TEETH & 180G LP
  // ============================================================================
  const platterGroup = new THREE.Group();
  platterGroup.position.set(SONY_DECK_LAYOUT.platterX, 0.10, SONY_DECK_LAYOUT.platterZ);
  deckGroup.add(platterGroup);

  // Multi-stepped diamond-turned outer rim (192 radial segments)
  const platterProfile = [
    new THREE.Vector2(3.38, 0.08),
    new THREE.Vector2(3.40, 0.11),
    new THREE.Vector2(3.39, 0.14),
    new THREE.Vector2(3.36, 0.16), // recessed strobe channel lower lip
    new THREE.Vector2(3.30, 0.35), // sloped strobe tooth band
    new THREE.Vector2(3.26, 0.37),
    new THREE.Vector2(3.28, 0.395), // diamond-turned upper bevel crown
    new THREE.Vector2(3.22, 0.41),
    new THREE.Vector2(3.16, 0.39),
  ];
  const platterSkirtGeo = track(new THREE.LatheGeometry(platterProfile, 192));
  const platterSkirt = new THREE.Mesh(platterSkirtGeo, gunmetalAnodizedMat);
  platterGroup.add(platterSkirt);

  // Machined diamond-turned bright upper & lower crown chamfer rings (192 segments)
  const platterUpperRingGeo = track(new THREE.TorusGeometry(3.26, 0.024, 8, 192));
  const platterUpperRing = new THREE.Mesh(platterUpperRingGeo, mirrorChromeMat);
  platterUpperRing.rotation.x = Math.PI * 0.5;
  platterUpperRing.position.y = 0.398;
  platterGroup.add(platterUpperRing);

  const platterLowerRingGeo = track(new THREE.TorusGeometry(3.385, 0.022, 8, 192));
  const platterLowerRing = new THREE.Mesh(platterLowerRingGeo, satinAluminumMat);
  platterLowerRing.rotation.x = Math.PI * 0.5;
  platterLowerRing.position.y = 0.12;
  platterGroup.add(platterLowerRing);

  // 4 Rows of Sculpted 3D Relief Strobe Teeth (72 / 88 / 104 / 120 = 384 faceted prism bosses!)
  const strobeToothGeo = track(new THREE.ConeGeometry(0.026, 0.032, 4, 1, true));
  const strobeRowSpecs = [
    { y: 0.322, r: 3.310, count: 72, sy: 1.15, sz: 0.85 },
    { y: 0.278, r: 3.324, count: 88, sy: 1.00, sz: 0.78 },
    { y: 0.236, r: 3.338, count: 104, sy: 0.88, sz: 0.72 },
    { y: 0.194, r: 3.352, count: 120, sy: 0.78, sz: 0.66 },
  ];
  const strobeTeethMeshes = strobeRowSpecs.map((spec, rIdx) => {
    const im = new THREE.InstancedMesh(strobeToothGeo, mirrorChromeMat, spec.count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < spec.count; i++) {
      const theta = (i / spec.count) * Math.PI * 2;
      dummy.position.set(Math.cos(theta) * spec.r, spec.y, Math.sin(theta) * spec.r);
      dummy.rotation.set(0, -theta, -Math.PI * 0.5 + 0.30);
      dummy.scale.set(spec.sy, 1.0, spec.sz);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    platterGroup.add(im);
    return { mesh: im, rowTag: rIdx + 1 };
  });

  // Concentric ribbed anti-static neoprene rubber mat (128-seg LatheGeometry)
  const matProfile = [
    new THREE.Vector2(0.08, 0.39),
    new THREE.Vector2(1.12, 0.39),
    new THREE.Vector2(1.16, 0.445),
    new THREE.Vector2(1.82, 0.445),
    new THREE.Vector2(1.86, 0.428),
    new THREE.Vector2(1.94, 0.448),
    new THREE.Vector2(2.74, 0.448),
    new THREE.Vector2(2.78, 0.428),
    new THREE.Vector2(2.86, 0.450),
    new THREE.Vector2(3.22, 0.450),
    new THREE.Vector2(3.26, 0.405),
    new THREE.Vector2(3.26, 0.38),
  ];
  const rubberMatGeo = track(new THREE.LatheGeometry(matProfile, 128));
  const rubberMatMesh = new THREE.Mesh(rubberMatGeo, neopreneRubberMat);
  platterGroup.add(rubberMatMesh);

  // 180g Beveled Vinyl LP Edge + Raised Label Plateau (128-seg LatheGeometry)
  const vinylEdgeProfile = [
    new THREE.Vector2(SONY_DECK_LAYOUT.vinylRadius - 0.015, 0.45),
    new THREE.Vector2(SONY_DECK_LAYOUT.vinylRadius + 0.015, 0.47),
    new THREE.Vector2(SONY_DECK_LAYOUT.vinylRadius + 0.015, 0.502),
    new THREE.Vector2(SONY_DECK_LAYOUT.vinylRadius - 0.005, 0.519),
  ];
  const vinylRimGeo = track(new THREE.LatheGeometry(vinylEdgeProfile, 128));
  const vinylRimMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x0b0c10,
    roughness: 0.20,
    metalness: 0.14,
    clearcoat: 0.65,
    envMapIntensity: 1.25,
  }));
  const vinylRim = new THREE.Mesh(vinylRimGeo, vinylRimMat);
  platterGroup.add(vinylRim);

  // Subtle raised plateau ring around center label edge
  const labelLipGeo = track(new THREE.TorusGeometry(SONY_DECK_LAYOUT.labelRadius + 0.012, 0.010, 10, 96));
  const labelLip = new THREE.Mesh(labelLipGeo, vinylRimMat);
  labelLip.rotation.x = Math.PI * 0.5;
  labelLip.position.y = 0.520;
  platterGroup.add(labelLip);

  // Analytic GLSL3 Anisotropic Vinyl Top Disc (UV-locked static atlas center label + zero CPU loops)
  const vinylTopGeo = track(createPlanarDiscGeometry(SONY_DECK_LAYOUT.vinylRadius, 128));
  const vinylTopMat = track(createAnisotropicVinylMaterial({ atlasTex: atlas.texture }));
  const vinylTop = new THREE.Mesh(vinylTopGeo, vinylTopMat);
  vinylTop.position.y = 0.520; // world Y = 0.10 + 0.520 = 0.620 = SONY_DECK_LAYOUT.platterTopY!
  platterGroup.add(vinylTop);

  // Machined Chrome 45/LP Center Spindle (64-seg LatheGeometry)
  const spindleProfile = [
    new THREE.Vector2(0.001, 0.520),
    new THREE.Vector2(0.165, 0.520),
    new THREE.Vector2(0.165, 0.538),
    new THREE.Vector2(0.108, 0.550),
    new THREE.Vector2(0.095, 0.562),
    new THREE.Vector2(0.082, 0.566),
    new THREE.Vector2(0.080, 0.805),
    new THREE.Vector2(0.056, 0.875),
    new THREE.Vector2(0.001, 0.892),
  ];
  const spindleGeo = track(new THREE.LatheGeometry(spindleProfile, 64));
  const spindle = new THREE.Mesh(spindleGeo, mirrorChromeMat);
  platterGroup.add(spindle);

  // ============================================================================
  // 3. SCULPTED SMOKED-LENS NEON QUARTZ-LOCK STROBE PRISM TOWER (LEFT OF PLATTER)
  // ============================================================================
  const strobeGroup = new THREE.Group();
  strobeGroup.position.set(STROBE_TOWER_X, 0.20, STROBE_TOWER_Z);
  // Orient +X face cleanly toward platter center (-1.35, -0.46)
  strobeGroup.rotation.y = Math.atan2(-(SONY_DECK_LAYOUT.platterZ - STROBE_TOWER_Z), SONY_DECK_LAYOUT.platterX - STROBE_TOWER_X);
  deckGroup.add(strobeGroup);

  const hoodGeo = track(createChamferedSlabGeo(0.68, 0.42, 0.84, 0.12, 0.032, 6, 2));
  const strobeHood = new THREE.Mesh(hoodGeo, gunmetalAnodizedMat);
  strobeHood.position.y = 0.20;
  strobeGroup.add(strobeHood);

  const strobeCapGeo = track(createChamferedSlabGeo(0.58, 0.048, 0.72, 0.09, 0.014, 2, 1));
  const strobeCap = new THREE.Mesh(strobeCapGeo, satinAluminumMat);
  strobeCap.position.set(-0.01, 0.415, 0.0);
  strobeGroup.add(strobeCap);

  const strobeInsetGeo = track(createChamferedSlabGeo(0.42, 0.036, 0.56, 0.07, 0.010, 2, 1));
  const strobeInset = new THREE.Mesh(strobeInsetGeo, sbmcPlinthMat);
  strobeInset.position.set(-0.01, 0.440, 0.0);
  strobeGroup.add(strobeInset);

  // Smoked-lens prism shroud & glowing orange-neon emitter core facing strobe rim teeth
  const smokedBezelGeo = track(createChamferedSlabGeo(0.14, 0.22, 0.40, 0.03, 0.012, 2, 1));
  const smokedBezel = new THREE.Mesh(smokedBezelGeo, smokedLensMat);
  smokedBezel.position.set(0.32, 0.185, 0.0);
  strobeGroup.add(smokedBezel);

  const strobeLensGeo = track(createChamferedSlabGeo(0.08, 0.14, 0.30, 0.02, 0.008, 2, 1));
  const strobeLensMat = track(new THREE.MeshStandardMaterial({
    color: 0xff5a18,
    emissive: 0xff460e,
    emissiveIntensity: 1.85,
    roughness: 0.12,
    metalness: 0.05,
  }));
  const strobeLens = new THREE.Mesh(strobeLensGeo, strobeLensMat);
  strobeLens.position.set(0.355, 0.185, 0.0);
  strobeGroup.add(strobeLens);

  // Local warm orange-neon point light raking across passing 3D strobe teeth
  const strobeLight = new THREE.PointLight(0xff5216, 2.4, 4.8, 2.0);
  strobeLight.position.set(STROBE_TOWER_X + 0.54, 0.42, STROBE_TOWER_Z - 0.24);
  deckGroup.add(strobeLight);

  // ============================================================================
  // 4. INTERACTIVE FRONT SWITCHES (8), PITCH FADER & BIOTRACER ROTARY DIALS
  // ============================================================================
  const interactiveMeshes = [];
  const deckButtonRefs = {};

  // Indices 0..6 preserve exact existing order (speed45 MUST remain index 3 -> uBtnPress3)!
  // Index 7 = 'size' (SIZE 30 / 25 / 17 cm selector switch).
  const switchSpecs = [
    { id: 'power', x: -5.32, width: 0.62, ledHex: 0xff3b28, initialOn: true },
    { id: 'quartz', x: 0.44, width: 0.70, ledHex: 0x20f494, initialOn: true },
    { id: 'speed33', x: 1.34, width: 0.70, ledHex: 0x20f494, initialOn: true },
    { id: 'speed45', x: 2.24, width: 0.70, ledHex: 0xff9828, initialOn: false },
    { id: 'repeat', x: 3.14, width: 0.70, ledHex: 0xffaa30, initialOn: false },
    { id: 'cue', x: 4.10, width: 0.80, ledHex: 0x38d8ff, initialOn: false },
    { id: 'startStop', x: 5.22, width: 1.04, ledHex: 0xff7e24, initialOn: true },
    { id: 'size', x: -4.46, width: 0.72, ledHex: 0x38d8ff, initialOn: true },
  ];

  const hitProxyMat = track(new THREE.MeshBasicMaterial({ visible: false }));
  const switchBezelEntries = [];
  const switchCapBatchEntries = [];
  const deckEmissiveEntries = [];

  const swLocalZ = 0.14;
  const swNormalOff = CONSOLE_THICK * 0.5 + 0.005;

  // Hoist shared unit chamfered switch geometries (3 ExtrudeGeometries instead of 24!)
  const unitBezelGeo = track(createChamferedSlabGeo(1.0, 0.044, 0.44, 0.04, 0.010, 2, 1));
  const unitCapVisGeo = track(createChamferedSlabGeo(1.0, 0.072, 0.34, 0.045, 0.013, 2, 1));
  const unitLedGeo = track(createChamferedSlabGeo(1.0, 0.022, 0.062, 0.02, 0.005, 2, 1));

  switchSpecs.forEach(({ id, x, width, ledHex, initialOn }, idx) => {
    const swGroup = new THREE.Group();
    swGroup.position.set(
      x,
      CONSOLE_CENTER_Y + swNormalOff * Math.cos(CONSOLE_TILT) - swLocalZ * Math.sin(CONSOLE_TILT),
      CONSOLE_CENTER_Z + swNormalOff * Math.sin(CONSOLE_TILT) + swLocalZ * Math.cos(CONSOLE_TILT),
    );
    swGroup.rotation.x = CONSOLE_TILT;
    deckGroup.add(swGroup);

    const bezelMesh = new THREE.Mesh(unitBezelGeo, neopreneRubberMat);
    bezelMesh.scale.x = width + 0.09;
    bezelMesh.position.y = -0.004;
    swGroup.add(bezelMesh);
    switchBezelEntries.push({
      mesh: bezelMesh,
      useMaterialColor: true,
      useMaterialPbr: true,
      attrs: { aNormalScale: [0.0], aMatKind: [0.0], aMoveTag: [0], aEmColor: [0, 0, 0], aEmIdx: [-1] },
    });

    // Invisible raycast proxy (exact 8 switch proxies)
    const capHitGeo = track(new THREE.BoxGeometry(width + 0.06, 0.14, 0.46));
    const cap = new THREE.Mesh(capHitGeo, hitProxyMat);
    cap.position.y = 0.032;
    cap.userData = { interactKind: 'button', buttonId: id };
    swGroup.add(cap);
    interactiveMeshes.push(cap);

    // Beveled tactile micro-travel brushed-aluminum switch cap
    const capVis = new THREE.Mesh(unitCapVisGeo, hitProxyMat);
    capVis.scale.x = width;
    capVis.position.y = 0.028;
    swGroup.add(capVis);
    switchCapBatchEntries.push({
      mesh: capVis,
      color: id === 'startStop' ? 0xd2dae6 : 0xa4aebf,
      attrs: {
        aPbrParams: [0.92, 0.22, 0.0, 0.24],
        aEnvInt: [1.38],
        aNormalScale: [0.0],
        aMatKind: [0.0],
        aMoveTag: [3 + idx],
        aEmColor: [0, 0, 0],
        aEmIdx: [-1],
      },
    });

    // Inset glowing emerald/amber/cyan LED jewel cleanly between label & keycap
    const ledCol = new THREE.Color(ledHex);
    const ledBaseCol = ledCol.clone().multiplyScalar(0.14);
    const ledMat = track(new THREE.MeshStandardMaterial({
      color: ledHex,
      emissive: ledHex,
      emissiveIntensity: initialOn ? 2.4 : 0.08,
      roughness: 0.16,
    }));
    const led = new THREE.Mesh(unitLedGeo, ledMat);
    led.scale.x = width * 0.42;
    led.position.set(0, 0.016, -0.275);
    swGroup.add(led);
    deckEmissiveEntries.push({
      mesh: led,
      color: ledBaseCol,
      attrs: {
        aPbrParams: [0.0, 0.16, 0.0, 0.24],
        aEnvInt: [0.35],
        aNormalScale: [0.0],
        aMatKind: [0.0],
        aMoveTag: [0],
        aEmColor: [ledCol.r, ledCol.g, ledCol.b],
        aEmIdx: [idx],
      },
    });

    deckButtonRefs[id] = {
      idx,
      x,
      width,
      cap,
      ledMat,
      pressUniform: `uBtnPress${idx}`,
      gainUniform: `uEmGain${idx}`,
      baseY: 0.032,
      pressDepth: 0,
    };
  });

  // Top-deck Quartz Lock emerald jewel LED (front-left beside strobe legend)
  const quartzJewelGeo = track(new THREE.CylinderGeometry(0.068, 0.080, 0.056, 32));
  const quartzJewelMat = track(new THREE.MeshStandardMaterial({
    color: 0x38ffaa,
    emissive: 0x1ae88a,
    emissiveIntensity: 3.0,
    roughness: 0.12,
  }));
  const quartzJewel = new THREE.Mesh(quartzJewelGeo, quartzJewelMat);
  quartzJewel.position.set(-5.76, 0.215, 2.38);
  deckGroup.add(quartzJewel);
  {
    const qBase = new THREE.Color(0x38ffaa).multiplyScalar(0.14);
    const qEm = new THREE.Color(0x1ae88a);
    deckEmissiveEntries.push({
      mesh: quartzJewel,
      color: qBase,
      attrs: {
        aPbrParams: [0.0, 0.14, 0.0, 0.24],
        aEnvInt: [0.35],
        aNormalScale: [0.0],
        aMatKind: [0.0],
        aMoveTag: [0],
        aEmColor: [qEm.r, qEm.g, qEm.b],
        aEmIdx: [8],
      },
    });
  }

  // Draggable Pitch Control Fader Track & Chamfered Brushed-Aluminum Cap (right wing x = 5.08)
  const pitchWellGeo = track(createChamferedSlabGeo(0.36, 0.048, PITCH_TRACK_HALF * 2 + 0.34, 0.06, 0.012, 2, 1));
  const pitchWell = new THREE.Mesh(pitchWellGeo, gunmetalAnodizedMat);
  pitchWell.position.set(PITCH_TRACK_X, 0.20, PITCH_TRACK_Z_CENTER);
  deckGroup.add(pitchWell);

  const pitchSlotGeo = track(new THREE.BoxGeometry(0.075, 0.056, PITCH_TRACK_HALF * 2 + 0.08));
  const pitchSlot = new THREE.Mesh(pitchSlotGeo, neopreneRubberMat);
  pitchSlot.position.set(PITCH_TRACK_X, 0.208, PITCH_TRACK_Z_CENTER);
  deckGroup.add(pitchSlot);

  const pitchKnobGroup = new THREE.Group();
  pitchKnobGroup.position.set(PITCH_TRACK_X, 0.275, PITCH_TRACK_Z_CENTER);
  deckGroup.add(pitchKnobGroup);

  const pitchBaseGeo = track(createChamferedSlabGeo(0.56, 0.145, 0.38, 0.05, 0.018, 2, 1));
  const pitchBase = new THREE.Mesh(pitchBaseGeo, satinAluminumMat);
  pitchKnobGroup.add(pitchBase);

  const pitchStripeGeo = track(new THREE.BoxGeometry(0.54, 0.022, 0.052));
  const pitchStripeMat = track(new THREE.MeshStandardMaterial({ color: 0x10141c, roughness: 0.35, metalness: 0.2 }));
  const pitchStripe = new THREE.Mesh(pitchStripeGeo, pitchStripeMat);
  pitchStripe.position.y = 0.072;
  pitchKnobGroup.add(pitchStripe);

  // Pitch hit proxy (#9 of 10 interactive proxies)
  const pitchHitGeo = track(new THREE.BoxGeometry(0.95, 0.56, PITCH_TRACK_HALF * 2 + 0.52));
  const pitchHitProxy = new THREE.Mesh(pitchHitGeo, hitProxyMat);
  pitchHitProxy.position.set(PITCH_TRACK_X, 0.34, PITCH_TRACK_Z_CENTER);
  pitchHitProxy.userData = { interactKind: 'pitch' };
  deckGroup.add(pitchHitProxy);
  interactiveMeshes.push(pitchHitProxy);

  // Dual-Tier Knurled Biotracer Rotary Knobs (64-seg LatheGeometry, right flank)
  const knobProfile = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.30, 0.0),
    new THREE.Vector2(0.31, 0.045),
    new THREE.Vector2(0.24, 0.068),
    new THREE.Vector2(0.23, 0.24),
    new THREE.Vector2(0.20, 0.275),
    new THREE.Vector2(0.01, 0.275),
  ];
  const rotaryKnobGeo = track(new THREE.LatheGeometry(knobProfile, 64));
  const rotaryCapGeo = track(new THREE.CylinderGeometry(0.215, 0.232, 0.13, 64));
  const pointerTickGeo = track(new THREE.BoxGeometry(0.028, 0.02, 0.125));
  const pointerTickMat = track(new THREE.MeshStandardMaterial({ color: 0xf4f7fc, roughness: 0.30 }));

  const knobSpecs = [[5.08, -2.42, -0.4], [5.08, -1.32, 0.5]];
  const knobBodies = new THREE.InstancedMesh(rotaryKnobGeo, satinAluminumMat, knobSpecs.length);
  const knobCaps = new THREE.InstancedMesh(rotaryCapGeo, gunmetalAnodizedMat, knobSpecs.length);
  const knobTicks = new THREE.InstancedMesh(pointerTickGeo, pointerTickMat, knobSpecs.length);
  const _rotY = new THREE.Matrix4();
  const _offCap = new THREE.Matrix4().makeTranslation(0, 0.145, 0);
  const _offTick = new THREE.Matrix4().makeTranslation(0, 0.295, -0.095);
  knobSpecs.forEach(([kx, kz, rot], idx) => {
    _mat4.makeTranslation(kx, 0.20, kz).multiply(_rotY.makeRotationY(rot));
    knobBodies.setMatrixAt(idx, _mat4);
    _tmpM.copy(_mat4).multiply(_offCap);
    knobCaps.setMatrixAt(idx, _tmpM);
    _tmpM.copy(_mat4).multiply(_offTick);
    knobTicks.setMatrixAt(idx, _tmpM);
  });
  knobBodies.instanceMatrix.needsUpdate = true;
  knobCaps.instanceMatrix.needsUpdate = true;
  knobTicks.instanceMatrix.needsUpdate = true;
  deckGroup.add(knobBodies, knobCaps, knobTicks);

  // ============================================================================
  // 5. SCULPTED SONY BIOTRACER LINEAR-MOTOR SERVO GIMBAL & PERFORATED HEADSHELL
  // ============================================================================
  const { tonearmPivotX: PIV_X, tonearmPivotZ: PIV_Z, tonearmPivotY: PIV_Y } = SONY_DECK_LAYOUT;

  // Chamfered satin-silver rectangular Biotracer linear-motor servo gimbal housing
  const gimbalHousingGeo = track(createChamferedSlabGeo(1.26, 0.28, 1.38, 0.14, 0.032, 6, 2));
  const gimbalHousing = new THREE.Mesh(gimbalHousingGeo, satinAluminumMat);
  gimbalHousing.position.set(PIV_X, 0.34, PIV_Z);
  deckGroup.add(gimbalHousing);

  const gimbalInsetGeo = track(createChamferedSlabGeo(1.06, 0.08, 1.18, 0.10, 0.016, 2, 1));
  const gimbalInset = new THREE.Mesh(gimbalInsetGeo, gunmetalAnodizedMat);
  gimbalInset.position.set(PIV_X, 0.49, PIV_Z);
  deckGroup.add(gimbalInset);

  // Precision stepped bearing pedestal + chrome VTA micrometer collar (64-seg)
  const vtaPedestalProfile = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.52, 0.0),
    new THREE.Vector2(0.50, 0.06),
    new THREE.Vector2(0.44, 0.12),
    new THREE.Vector2(0.44, 0.22),
    new THREE.Vector2(0.38, 0.26),
    new THREE.Vector2(0.01, 0.26),
  ];
  const vtaPedestalGeo = track(new THREE.LatheGeometry(vtaPedestalProfile, 64));
  const vtaPedestal = new THREE.Mesh(vtaPedestalGeo, gunmetalAnodizedMat);
  vtaPedestal.position.set(PIV_X, 0.50, PIV_Z);
  deckGroup.add(vtaPedestal);

  const vtaRingGeo = track(new THREE.TorusGeometry(0.46, 0.036, 18, 64));
  const vtaRing = new THREE.Mesh(vtaRingGeo, mirrorChromeMat);
  vtaRing.rotation.x = Math.PI * 0.5;
  vtaRing.position.set(PIV_X, 0.62, PIV_Z);
  deckGroup.add(vtaRing);

  // Subtle emerald Biotracer optical tracking servo status ring
  const bioRingGeo = track(new THREE.TorusGeometry(0.42, 0.018, 12, 64));
  const bioRingMat = track(new THREE.MeshStandardMaterial({
    color: 0x38ffaa,
    emissive: 0x16e088,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  }));
  const bioRing = new THREE.Mesh(bioRingGeo, bioRingMat);
  bioRing.rotation.x = Math.PI * 0.5;
  bioRing.position.set(PIV_X, 0.74, PIV_Z);
  deckGroup.add(bioRing);

  // Hydraulic cueing lift pillar & rubberized curved lift bar
  const cuePillarGeo = track(new THREE.CylinderGeometry(0.072, 0.092, 0.48, 24));
  const cuePillar = new THREE.Mesh(cuePillarGeo, gunmetalAnodizedMat);
  cuePillar.position.set(PIV_X - 0.44, 0.44, PIV_Z + 1.12);
  deckGroup.add(cuePillar);

  const cueLiftBarCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(PIV_X - 0.06, 0.0, PIV_Z + 1.24),
    new THREE.Vector3(PIV_X - 0.44, 0.0, PIV_Z + 1.12),
    new THREE.Vector3(PIV_X - 0.86, 0.0, PIV_Z + 0.90),
  ]);
  const cueLiftBarGeo = track(new THREE.TubeGeometry(cueLiftBarCurve, 24, 0.032, 12, false));
  const cueLiftBar = new THREE.Mesh(cueLiftBarGeo, neopreneRubberMat);
  cueLiftBar.position.y = 0.64;
  deckGroup.add(cueLiftBar);

  // Stationary tonearm rest post + U-shaped cradle under parked arm (norm = -0.22)
  const restArmRef = computeTurntableTonearmAngle(-0.22);
  const restPostX = PIV_X - 0.22 - 2.38 * Math.sin(restArmRef.angleRad);
  const restPostZ = PIV_Z + 2.38 * Math.cos(restArmRef.angleRad);
  const restBaseGeo = track(new THREE.CylinderGeometry(0.14, 0.18, 0.14, 32));
  const restBase = new THREE.Mesh(restBaseGeo, gunmetalAnodizedMat);
  restBase.position.set(restPostX, 0.27, restPostZ);
  deckGroup.add(restBase);

  const restStemGeo = track(new THREE.CylinderGeometry(0.048, 0.056, 0.56, 24));
  const restStem = new THREE.Mesh(restStemGeo, satinAluminumMat);
  restStem.position.set(restPostX, 0.56, restPostZ);
  deckGroup.add(restStem);

  const restCradleGeo = track(new THREE.TorusGeometry(0.10, 0.024, 14, 24, Math.PI * 1.18));
  const restCradle = new THREE.Mesh(restCradleGeo, neopreneRubberMat);
  restCradle.rotation.z = Math.PI * 0.92;
  restCradle.position.set(restPostX, 0.82, restPostZ);
  deckGroup.add(restCradle);

  // ---- PIVOTING TONEARM YAW GROUP -> CUE-LIFT PITCH GROUP ----
  const tonearmYawGroup = new THREE.Group();
  tonearmYawGroup.position.set(PIV_X, PIV_Y, PIV_Z);
  deckGroup.add(tonearmYawGroup);

  const tonearmPitchGroup = new THREE.Group();
  tonearmYawGroup.add(tonearmPitchGroup);

  // Precision Biotracer vertical/horizontal bearing yoke (merged into deckHardware w/ aMoveTag = 10 -> uArmYaw)
  const yokeRingGeo = track(new THREE.TorusGeometry(0.38, 0.056, 16, 48));
  const yokeRing = new THREE.Mesh(yokeRingGeo, satinAluminumMat);
  yokeRing.position.set(0, 0.08, 0);
  tonearmYawGroup.add(yokeRing);

  const yokeCheekLGeo = track(createChamferedSlabGeo(0.09, 0.34, 0.28, 0.03, 0.012, 2, 1));
  const yokeCheekL = new THREE.Mesh(yokeCheekLGeo, satinAluminumMat);
  yokeCheekL.position.set(-0.34, 0.06, 0);
  tonearmYawGroup.add(yokeCheekL);

  const yokeCheekR = new THREE.Mesh(yokeCheekLGeo, satinAluminumMat);
  yokeCheekR.position.set(0.34, 0.06, 0);
  tonearmYawGroup.add(yokeCheekR);

  // Inner bearing hub + polished pivot cap screws
  const innerBlockGeo = track(new THREE.CylinderGeometry(0.21, 0.23, 0.38, 32));
  const innerBlock = new THREE.Mesh(innerBlockGeo, gunmetalAnodizedMat);
  innerBlock.position.set(0, 0.06, 0);
  tonearmPitchGroup.add(innerBlock);

  const pivotScrewGeo = track(new THREE.CylinderGeometry(0.075, 0.075, 0.80, 32));
  pivotScrewGeo.rotateZ(Math.PI * 0.5);
  const pivotScrew = new THREE.Mesh(pivotScrewGeo, mirrorChromeMat);
  pivotScrew.position.set(0, 0.08, 0);
  tonearmPitchGroup.add(pivotScrew);

  // Rear counterweight shaft + 64-seg calibrated cylindrical counterweight + engraved dial ring
  const cwShaftGeo = track(new THREE.CylinderGeometry(0.058, 0.058, 1.44, 32));
  cwShaftGeo.rotateX(Math.PI * 0.5);
  const cwShaft = new THREE.Mesh(cwShaftGeo, mirrorChromeMat);
  cwShaft.position.set(0, 0.04, -0.72);
  tonearmPitchGroup.add(cwShaft);

  const dialGeo = track(new THREE.CylinderGeometry(0.295, 0.295, 0.18, 64, 1, true));
  dialGeo.rotateX(Math.PI * 0.5);
  const dialMat = track(new THREE.MeshPhysicalMaterial({
    map: atlas.texture,
    color: 0xffffff,
    roughness: 0.22,
    metalness: 0.82,
    envMapIntensity: 1.32,
  }));
  const trackingDial = new THREE.Mesh(dialGeo, dialMat);
  trackingDial.position.set(0, 0.04, -0.74);
  tonearmPitchGroup.add(trackingDial);

  // 64-seg stepped machined counterweight cylinder
  const cwProfile = [
    new THREE.Vector2(0.01, -0.32),
    new THREE.Vector2(0.24, -0.32),
    new THREE.Vector2(0.285, -0.28),
    new THREE.Vector2(0.285, 0.26),
    new THREE.Vector2(0.265, 0.29),
    new THREE.Vector2(0.01, 0.29),
  ];
  const cwBodyGeo = track(new THREE.LatheGeometry(cwProfile, 64));
  cwBodyGeo.rotateX(Math.PI * 0.5);
  const cwBody = new THREE.Mesh(cwBodyGeo, gunmetalAnodizedMat);
  cwBody.position.set(0, 0.04, -1.12);
  tonearmPitchGroup.add(cwBody);

  const cwCapGeo = track(new THREE.CylinderGeometry(0.275, 0.23, 0.08, 64));
  cwCapGeo.rotateX(Math.PI * 0.5);
  const cwCap = new THREE.Mesh(cwCapGeo, mirrorChromeMat);
  cwCap.position.set(0, 0.04, -1.46);
  tonearmPitchGroup.add(cwCap);

  // Exact alignment from pivot (0,0,0) -> collar -> perforated headshell -> diamond stylus at (-0.68, -0.24, 4.98)
  const hsRotY = -0.34;
  const hsPos = new THREE.Vector3(-0.5800, -0.0500, 4.6972);
  const collarPos = new THREE.Vector3(-0.4332, -0.0350, 4.2824);

  // Brushed low-mass tubular alloy armwand (48-seg smooth tube curve entering bayonet collar collinearly)
  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.00, 0.04, 0.00),
    new THREE.Vector3(-0.04, 0.035, 1.48),
    new THREE.Vector3(-0.16, 0.01, 2.96),
    new THREE.Vector3(-0.31, -0.02, 3.92),
    collarPos.clone(),
  ]);
  const armTubeGeo = track(new THREE.TubeGeometry(armCurve, 48, 0.048, 24, false));
  const armTube = new THREE.Mesh(armTubeGeo, satinAluminumMat);
  tonearmPitchGroup.add(armTube);

  // Machined knurled locking collar nut at bayonet junction
  const collarGeo = track(new THREE.CylinderGeometry(0.084, 0.076, 0.20, 48));
  collarGeo.rotateX(Math.PI * 0.5);
  const collar = new THREE.Mesh(collarGeo, mirrorChromeMat);
  collar.position.copy(collarPos);
  collar.rotation.y = hsRotY;
  tonearmPitchGroup.add(collar);

  // ---- MACHINED PERFORATED DIE-CAST SONY HEADSHELL + MC PHONO CARTRIDGE ----
  const headshellGroup = new THREE.Group();
  headshellGroup.position.copy(hsPos);
  headshellGroup.rotation.y = hsRotY;
  tonearmPitchGroup.add(headshellGroup);

  const hsMainGeo = track(createPerforatedHeadshellGeometry());
  const hsMain = new THREE.Mesh(hsMainGeo, gunmetalAnodizedMat);
  headshellGroup.add(hsMain);

  // Dual machined chrome cartridge mounting bolts
  const boltGeo = track(new THREE.CylinderGeometry(0.026, 0.026, 0.042, 16));
  const bolts = new THREE.InstancedMesh(boltGeo, mirrorChromeMat, 2);
  [-0.095, 0.095].forEach((bx, idx) => {
    _mat4.makeTranslation(bx, 0.036, 0.08);
    bolts.setMatrixAt(idx, _mat4);
  });
  bolts.instanceMatrix.needsUpdate = true;
  headshellGroup.add(bolts);

  // Curved brushed-chrome metallic finger-lift wire (TubeGeometry)
  const liftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.155, 0.0, 0.02),
    new THREE.Vector3(0.36, 0.02, 0.05),
    new THREE.Vector3(0.50, 0.11, 0.20),
    new THREE.Vector3(0.53, 0.18, 0.30),
  ]);
  const liftGeo = track(new THREE.TubeGeometry(liftCurve, 24, 0.020, 12, false));
  const liftHandle = new THREE.Mesh(liftGeo, mirrorChromeMat);
  headshellGroup.add(liftHandle);

  // 4 Color-Coded Gold Cartridge Lead Wires & Pins (White L+, Blue L-, Red R+, Green R-)
  const pinColors = [0xf2f4f8, 0x2674ff, 0xf03830, 0x26cc5c];
  const pinOffsets = [-0.075, -0.025, 0.025, 0.075];
  const pinWireGeo = track(new THREE.CylinderGeometry(0.011, 0.011, 0.14, 10));
  pinWireGeo.rotateX(Math.PI * 0.5);
  const goldCollarGeo = track(new THREE.CylinderGeometry(0.016, 0.016, 0.032, 10));
  goldCollarGeo.rotateX(Math.PI * 0.5);

  const pinBatchEntries = [];
  pinColors.forEach((hex, i) => {
    const px = pinOffsets[i];
    const wireMat = track(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.42, metalness: 0.15 }));
    const wire = new THREE.Mesh(pinWireGeo, wireMat);
    wire.position.set(px, -0.055, -0.18);
    headshellGroup.add(wire);
    pinBatchEntries.push({
      mesh: wire,
      color: hex,
      useMaterialPbr: true,
      attrs: { aUseMaps: [0.0], aEmColor: [0, 0, 0], aEmIdx: [-1] },
    });

    const goldPin = new THREE.Mesh(goldCollarGeo, goldCartridgeMat);
    goldPin.position.set(px, -0.055, -0.11);
    headshellGroup.add(goldPin);
    pinBatchEntries.push({
      mesh: goldPin,
      useMaterialColor: true,
      useMaterialPbr: true,
      attrs: { aUseMaps: [0.0], aEmColor: [0, 0, 0], aEmIdx: [-1] },
    });
  });

  // Sculpted beveled dark MC phono cartridge body + satin-gold flank accent
  const cartBodyGeo = track(createChamferedSlabGeo(0.24, 0.125, 0.44, 0.03, 0.012, 2, 1));
  const cartBody = new THREE.Mesh(cartBodyGeo, sbmcPlinthMat);
  cartBody.position.set(0, -0.092, 0.10);
  headshellGroup.add(cartBody);

  const cartBandGeo = track(createChamferedSlabGeo(0.252, 0.032, 0.28, 0.02, 0.006, 2, 1));
  const cartBand = new THREE.Mesh(cartBandGeo, goldCartridgeMat);
  cartBand.position.set(0, -0.100, 0.10);
  headshellGroup.add(cartBand);

  // Visible angled tapered aluminum cantilever + micro-diamond stylus tip EXACTLY at (0, -0.190, 0.300)
  const cantGeo = track(new THREE.CylinderGeometry(0.008, 0.015, 0.16, 12));
  cantGeo.rotateX(1.18);
  const cantilever = new THREE.Mesh(cantGeo, mirrorChromeMat);
  cantilever.position.set(0, -0.155, 0.235);
  headshellGroup.add(cantilever);

  const diamondGeo = track(new THREE.OctahedronGeometry(0.024, 0));
  const stylusGlowMat = track(new THREE.MeshStandardMaterial({
    color: 0xffeacc,
    emissive: 0xffa042,
    emissiveIntensity: 1.8,
    roughness: 0.08,
  }));
  const stylusTip = new THREE.Mesh(diamondGeo, stylusGlowMat);
  stylusTip.scale.set(0.75, 1.35, 0.75);
  stylusTip.position.set(0, -0.190, 0.300);
  headshellGroup.add(stylusTip);

  // Micro-cue pinpoint target lamp pod forward-right of headshell
  const cueLampBezelGeo = track(new THREE.CylinderGeometry(0.030, 0.038, 0.08, 16));
  cueLampBezelGeo.rotateX(0.55);
  const cueLampBezel = new THREE.Mesh(cueLampBezelGeo, satinAluminumMat);
  cueLampBezel.position.set(0.105, -0.055, 0.34);
  headshellGroup.add(cueLampBezel);

  const cueLampBulbGeo = track(new THREE.SphereGeometry(0.022, 12, 12));
  const cueLampBulbMat = track(new THREE.MeshStandardMaterial({
    color: 0xfff0d0,
    emissive: 0xffb454,
    emissiveIntensity: 2.5,
    roughness: 0.08,
  }));
  const cueLampBulb = new THREE.Mesh(cueLampBulbGeo, cueLampBulbMat);
  cueLampBulb.position.set(0.105, -0.090, 0.365);
  headshellGroup.add(cueLampBulb);

  // Combined tonearm + headshell hit proxy (#10 of 10 interactive proxies -> 8 switches + 1 pitch + 1 arm = 10!)
  const armBoxPart = normalizePartGeometry(
    new THREE.BoxGeometry(1.55, 1.05, 5.10),
    new THREE.Matrix4().makeTranslation(-0.28, 0.06, 2.38),
  );
  const hsSpherePart = normalizePartGeometry(
    new THREE.SphereGeometry(0.96, 12, 10),
    new THREE.Matrix4().makeTranslation(hsPos.x, hsPos.y - 0.04, hsPos.z + 0.08),
  );
  const combinedArmHitGeo = mergeGeometries([armBoxPart, hsSpherePart], false);
  armBoxPart?.dispose?.();
  hsSpherePart?.dispose?.();
  if (!combinedArmHitGeo) throw new Error('Failed to merge tonearm hit proxy geometry');
  track(combinedArmHitGeo);
  const tonearmHitProxy = new THREE.Mesh(combinedArmHitGeo, hitProxyMat);
  tonearmHitProxy.userData = { interactKind: 'tonearm' };
  tonearmPitchGroup.add(tonearmHitProxy);
  interactiveMeshes.push(tonearmHitProxy);

  // ============================================================================
  // 6. STATIC & RIGID-GROUP DRAW-CALL BATCHING (EXACTLY 6 VISIBLE MESHES!)
  // ============================================================================
  const _baseBioColInit = new THREE.Color(0x16e088);
  const deckHardwareUniforms = {
    uCueLiftOffsetY: { value: 0 },
    uPitchOffsetZ: { value: 0 },
    uArmYaw: { value: 0 },
    uBtnPress0: { value: 0 },
    uBtnPress1: { value: 0 },
    uBtnPress2: { value: 0 },
    uBtnPress3: { value: 0 },
    uBtnPress4: { value: 0 },
    uBtnPress5: { value: 0 },
    uBtnPress6: { value: 0 },
    uBtnPress7: { value: 0 },
    uEmGain0: { value: 2.4 },
    uEmGain1: { value: 2.4 },
    uEmGain2: { value: 2.4 },
    uEmGain3: { value: 0.08 },
    uEmGain4: { value: 0.08 },
    uEmGain5: { value: 0.08 },
    uEmGain6: { value: 2.4 },
    uEmGain7: { value: 2.2 },
    uEmGain8: { value: 3.0 },
    uEmGain9: { value: 1.5 },
    uEmGain10: { value: 1.85 },
    uBioColor: { value: _baseBioColInit.clone() },
    uTime: { value: 0 },
  };
  const sinT = Math.sin(CONSOLE_TILT).toFixed(6);
  const cosT = Math.cos(CONSOLE_TILT).toFixed(6);

  const deckHardwareMat = track(createPbrBatchMaterial({
    normalMap: brushedNormal,
    normalScale: 1.0,
    envMapIntensity: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.42,
    usePerVertexEnv: true,
    usePerVertexClearcoat: true,
    extraUniforms: deckHardwareUniforms,
    vertexDefs: `
attribute float aMoveTag;
attribute float aNormalScale;
attribute float aMatKind;
attribute vec3 aEmColor;
attribute float aEmIdx;
uniform float uCueLiftOffsetY;
uniform float uPitchOffsetZ;
uniform float uArmYaw;
uniform float uBtnPress0;
uniform float uBtnPress1;
uniform float uBtnPress2;
uniform float uBtnPress3;
uniform float uBtnPress4;
uniform float uBtnPress5;
uniform float uBtnPress6;
uniform float uBtnPress7;
uniform float uEmGain0;
uniform float uEmGain1;
uniform float uEmGain2;
uniform float uEmGain3;
uniform float uEmGain4;
uniform float uEmGain5;
uniform float uEmGain6;
uniform float uEmGain7;
uniform float uEmGain8;
uniform float uEmGain9;
uniform float uEmGain10;
uniform vec3 uBioColor;
varying float vNormalScale;
varying float vMatKind;
varying vec3 vLocalPos;
varying vec3 vLocalNorm;
varying vec3 vBatchEm;`,
    beginNormalExtra: `
if (aMoveTag > 10.5) {
  float cy = cos(uArmYaw);
  float sy = sin(uArmYaw);
  float nx = objectNormal.x * cy + objectNormal.z * sy;
  float nz = -objectNormal.x * sy + objectNormal.z * cy;
  objectNormal.x = nx;
  objectNormal.z = nz;
}`,
    beginVertexExtra: `
vNormalScale = aNormalScale;
vMatKind = aMatKind;
vLocalPos = transformed;
vLocalNorm = objectNormal;
if (aMoveTag > 10.5) {
  float cy = cos(uArmYaw);
  float sy = sin(uArmYaw);
  float dx = transformed.x - ${PIV_X.toFixed(4)};
  float dz = transformed.z - ${PIV_Z.toFixed(4)};
  transformed.x = ${PIV_X.toFixed(4)} + dx * cy + dz * sy;
  transformed.z = ${PIV_Z.toFixed(4)} - dx * sy + dz * cy;
} else if (aMoveTag > 9.5) {
  transformed.y += uBtnPress7 * ${cosT};
  transformed.z += uBtnPress7 * ${sinT};
} else if (aMoveTag > 8.5) {
  transformed.y += uBtnPress6 * ${cosT};
  transformed.z += uBtnPress6 * ${sinT};
} else if (aMoveTag > 7.5) {
  transformed.y += uBtnPress5 * ${cosT};
  transformed.z += uBtnPress5 * ${sinT};
} else if (aMoveTag > 6.5) {
  transformed.y += uBtnPress4 * ${cosT};
  transformed.z += uBtnPress4 * ${sinT};
} else if (aMoveTag > 5.5) {
  transformed.y += uBtnPress3 * ${cosT};
  transformed.z += uBtnPress3 * ${sinT};
} else if (aMoveTag > 4.5) {
  transformed.y += uBtnPress2 * ${cosT};
  transformed.z += uBtnPress2 * ${sinT};
} else if (aMoveTag > 3.5) {
  transformed.y += uBtnPress1 * ${cosT};
  transformed.z += uBtnPress1 * ${sinT};
} else if (aMoveTag > 2.5) {
  transformed.y += uBtnPress0 * ${cosT};
  transformed.z += uBtnPress0 * ${sinT};
} else if (aMoveTag > 1.5) {
  transformed.z += uPitchOffsetZ;
} else if (aMoveTag > 0.5) {
  transformed.y += uCueLiftOffsetY;
}`,
    emissiveVertexExtra: `
vec3 dEm = vec3(0.0);
if (aEmIdx > 9.5) {
  dEm = aEmColor * uEmGain10;
} else if (aEmIdx > 8.5) {
  dEm = uBioColor * uEmGain9;
} else if (aEmIdx > 7.5) {
  dEm = aEmColor * uEmGain8;
} else if (aEmIdx > 6.5) {
  dEm = aEmColor * uEmGain7;
} else if (aEmIdx > 5.5) {
  dEm = aEmColor * uEmGain6;
} else if (aEmIdx > 4.5) {
  dEm = aEmColor * uEmGain5;
} else if (aEmIdx > 3.5) {
  dEm = aEmColor * uEmGain4;
} else if (aEmIdx > 2.5) {
  dEm = aEmColor * uEmGain3;
} else if (aEmIdx > 1.5) {
  dEm = aEmColor * uEmGain2;
} else if (aEmIdx > 0.5) {
  dEm = aEmColor * uEmGain1;
} else if (aEmIdx > -0.5) {
  dEm = aEmColor * uEmGain0;
}
vBatchEm = dEm;`,
    fragmentDefs: `
uniform float uTime;
varying float vNormalScale;
varying float vMatKind;
varying vec3 vLocalPos;
varying vec3 vLocalNorm;`,
    mapFragmentExtra: `
if (vMatKind > 0.5) {
  // Analytic smoked-walnut / obsidian studio console woodgrain (0 texture reads!)
  float g1 = sin(vLocalPos.z * 7.8 + sin(vLocalPos.x * 0.42) * 1.6);
  float g2 = cos(vLocalPos.z * 23.0 + sin(vLocalPos.x * 1.1) * 0.8);
  float pore = fract(sin(dot(floor(vLocalPos.xz * vec2(12.0, 60.0)), vec2(12.9898, 78.233))) * 43758.5453);
  float walnut = clamp(0.5 + g1 * 0.24 + g2 * 0.14 - (pore > 0.92 ? 0.18 : 0.0), 0.0, 1.0);
  vec3 woodCol = mix(vec3(0.016, 0.012, 0.011), vec3(0.044, 0.031, 0.025), walnut);
  float radial = length(vec2(vLocalPos.x * 0.048, (vLocalPos.z - 0.5) * 0.068));
  float studioPool = 1.0 - smoothstep(0.32, 1.15, radial);
  diffuseColor.rgb *= mix(vec3(0.008, 0.009, 0.013), woodCol, studioPool);
}`,
    normalMapsOverride: `
#ifdef USE_NORMALMAP_TANGENTSPACE
vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
#if defined( USE_PACKED_NORMALMAP )
mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
#endif
mapN.xy *= vNormalScale;
normal = normalize( tbn * mapN );
#endif`,
    opaquePreExtra: `
if (vMatKind > 0.5 && vLocalNorm.y > 0.5) {
  // Analytic soft rounded-rect plinth ambient occlusion + 4 isolation foot contact pools
  vec2 q = abs(vLocalPos.xz) - vec2(6.05, 4.18);
  float sdPlinth = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  float plinthAo = (1.0 - smoothstep(-0.2, 1.85, sdPlinth)) * 0.72;
  float footAo = 0.0;
  footAo = max(footAo, 1.0 - smoothstep(0.35, 1.35, length(vLocalPos.xz - vec2(-4.95, -3.25))));
  footAo = max(footAo, 1.0 - smoothstep(0.35, 1.35, length(vLocalPos.xz - vec2( 4.95, -3.25))));
  footAo = max(footAo, 1.0 - smoothstep(0.35, 1.35, length(vLocalPos.xz - vec2(-4.95,  3.25))));
  footAo = max(footAo, 1.0 - smoothstep(0.35, 1.35, length(vLocalPos.xz - vec2( 4.95,  3.25))));
  float totalAo = clamp(max(plinthAo, footAo * 0.90), 0.0, 0.92);
  outgoingLight *= (1.0 - totalAo);
  // Smooth studio background horizon fade
  float hFade = 1.0 - smoothstep(0.55, 1.25, length(vec2(vLocalPos.x * 0.038, (vLocalPos.z - 0.5) * 0.056)));
  outgoingLight *= (0.12 + 0.88 * hFade);
}`,
    customProgramCacheKey: 'sony-deck-pbr-batch-v2',
  }));

  // Deck emissive tail entries (bioRing = 9, strobeLens = 10)
  const bioBaseCol = new THREE.Color(0x38ffaa).multiplyScalar(0.14);
  const strobeBaseCol = new THREE.Color(0xff5a18).multiplyScalar(0.14);
  const strobeEmCol = new THREE.Color(0xff460e);
  deckEmissiveEntries.push(
    {
      mesh: bioRing,
      color: bioBaseCol,
      attrs: {
        aPbrParams: [0.0, 0.20, 0.0, 0.24],
        aEnvInt: [0.35],
        aNormalScale: [0.0],
        aMatKind: [0.0],
        aMoveTag: [0],
        aEmColor: [_baseBioColInit.r, _baseBioColInit.g, _baseBioColInit.b],
        aEmIdx: [9],
      },
    },
    {
      mesh: strobeLens,
      color: strobeBaseCol,
      attrs: {
        aPbrParams: [0.05, 0.12, 0.0, 0.24],
        aEnvInt: [0.35],
        aNormalScale: [0.0],
        aMatKind: [0.0],
        aMoveTag: [0],
        aEmColor: [strobeEmCol.r, strobeEmCol.g, strobeEmCol.b],
        aEmIdx: [10],
      },
    },
  );

  const nAlum = brushedNormal ? 0.16 : 0.0;
  const nGun = brushedNormal ? 0.12 : 0.0;
  const nPlinth = brushedNormal ? 0.05 : 0.0;
  const deckNoEm = { aEmColor: [0, 0, 0], aEmIdx: [-1] };
  const makeDeckAttrs = (normalScale, moveTag = 0, matKind = 0) => ({
    aNormalScale: [normalScale],
    aMatKind: [matKind],
    aMoveTag: [moveTag],
    ...deckNoEm,
  });
  const dAlum = makeDeckAttrs(nAlum, 0, 0);
  const dGun = makeDeckAttrs(nGun, 0, 0);
  const dPlinth = makeDeckAttrs(nPlinth, 0, 0);
  const dFlat = makeDeckAttrs(0.0, 0, 0);
  const dYoke = makeDeckAttrs(nAlum, 11, 0);

  tonearmYawGroup.rotation.y = 0;
  // Visible Mesh 1: deckHardware
  mergeStaticObjects(deckGroup, [
    { mesh: benchSlab, useMaterialColor: true, useMaterialPbr: true, attrs: makeDeckAttrs(0.0, 0, 1) },
    { mesh: benchTrim, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: subBase, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: plinthCabinet, useMaterialColor: true, useMaterialPbr: true, attrs: dPlinth },
    { mesh: trimBand, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: wellFloor, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: wellRim, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: consoleBar, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: vfdFrame, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: vfdTrim, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: feet, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: footRings, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: hingeBlocks, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: hingeCaps, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: screws, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: strobeHood, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: strobeCap, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: strobeInset, useMaterialColor: true, useMaterialPbr: true, attrs: dPlinth },
    { mesh: smokedBezel, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: pitchWell, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: pitchSlot, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: pitchBase, useMaterialColor: true, useMaterialPbr: true, attrs: makeDeckAttrs(nAlum, 2, 0) },
    { mesh: pitchStripe, useMaterialColor: true, useMaterialPbr: true, attrs: makeDeckAttrs(0.0, 2, 0) },
    { mesh: knobBodies, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: knobCaps, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: knobTicks, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: gimbalHousing, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: gimbalInset, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: vtaPedestal, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: vtaRing, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: cuePillar, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: cueLiftBar, useMaterialColor: true, useMaterialPbr: true, attrs: makeDeckAttrs(0.0, 1, 0) },
    { mesh: restBase, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: restStem, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: restCradle, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: yokeRing, useMaterialColor: true, useMaterialPbr: true, attrs: dYoke },
    { mesh: yokeCheekL, useMaterialColor: true, useMaterialPbr: true, attrs: dYoke },
    { mesh: yokeCheekR, useMaterialColor: true, useMaterialPbr: true, attrs: dYoke },
    ...switchBezelEntries,
    ...switchCapBatchEntries,
    ...deckEmissiveEntries,
  ], deckHardwareMat, track);

  // Visible Mesh 2: deckSilkscreen (top plate + sloped apron sharing static 1024x1024 atlas)
  const deckSilkscreenMat = track(createPbrBatchMaterial({
    map: atlas.texture,
    normalMap: brushedNormal,
    roughnessMap: brushedRough,
    normalScale: 0.08,
    anisotropy: 0.72,
    envMapIntensity: 1.0,
    clearcoat: 0.0,
    usePerVertexEnv: true,
    usePerVertexClearcoat: false,
    customProgramCacheKey: 'sony-deck-silkscreen-batch-v1',
  }));
  mergeStaticObjects(deckGroup, [
    { mesh: deckPlate, useMaterialColor: true, useMaterialPbr: true, uvTransform: atlas.topUvTransform },
    { mesh: consoleFace, useMaterialColor: true, useMaterialPbr: true, uvTransform: atlas.consoleUvTransform },
  ], deckSilkscreenMat, track);

  // Visible Mesh 3: platterBatch (192-seg platter + 4 rows 3D strobe teeth + rubber mat + vinyl rim + 64-seg spindle)
  const strobeTowerRelPos = new THREE.Vector3(
    STROBE_TOWER_X + 0.54 - SONY_DECK_LAYOUT.platterX,
    0.32,
    STROBE_TOWER_Z - 0.24 - SONY_DECK_LAYOUT.platterZ,
  );
  const platterUniforms = {
    uQuartzLocked: { value: 1.0 },
    uRpmMode: { value: 33.33 },
    uStrobePhase: { value: 0.0 },
    uStrobeGlow: { value: 1.0 },
    uStrobeLocalPos: { value: strobeTowerRelPos },
  };
  const platterBatchMat = track(createPbrBatchMaterial({
    envMapIntensity: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.16,
    usePerVertexEnv: true,
    usePerVertexClearcoat: true,
    extraUniforms: platterUniforms,
    vertexDefs: `
attribute float aStrobeRow;
varying float vStrobeRow;
varying vec3 vPlatLocalPos;`,
    beginVertexExtra: `
vStrobeRow = aStrobeRow;
vPlatLocalPos = transformed;`,
    fragmentDefs: `
uniform float uQuartzLocked;
uniform float uRpmMode;
uniform float uStrobePhase;
uniform float uStrobeGlow;
uniform vec3 uStrobeLocalPos;
varying float vStrobeRow;
varying vec3 vPlatLocalPos;`,
    opaquePreExtra: `
if (vStrobeRow > 0.5) {
  // Analytic warm orange-neon strobe tower illumination & optical lock/drift shimmer across 4 tooth rows
  float dStrobe = length(vPlatLocalPos.xz - uStrobeLocalPos.xz);
  float arcAtten = exp(-dStrobe * dStrobe * 0.36);
  float targetRow = (uRpmMode >= 40.0) ? 2.0 : 1.0;
  float rowFocus = mix(0.65, 1.35, 1.0 - min(1.0, abs(vStrobeRow - targetRow) * 0.65));
  float lockPulse = 0.78 + 0.22 * sin(uStrobePhase * mix(1.8, 1.0, uQuartzLocked) + vStrobeRow * 0.55);
  outgoingLight += vec3(1.0, 0.32, 0.07) * arcAtten * rowFocus * lockPulse * uStrobeGlow * 1.15;
}`,
    customProgramCacheKey: 'sony-platter-pbr-batch-v2',
  }));
  mergeStaticObjects(platterGroup, [
    { mesh: platterSkirt, useMaterialColor: true, useMaterialPbr: true, attrs: { aStrobeRow: [0.0] } },
    { mesh: platterUpperRing, useMaterialColor: true, useMaterialPbr: true, attrs: { aStrobeRow: [0.0] } },
    { mesh: platterLowerRing, useMaterialColor: true, useMaterialPbr: true, attrs: { aStrobeRow: [0.0] } },
    ...strobeTeethMeshes.map(({ mesh, rowTag }) => ({
      mesh,
      useMaterialColor: true,
      useMaterialPbr: true,
      attrs: { aStrobeRow: [rowTag] },
    })),
    { mesh: rubberMatMesh, useMaterialColor: true, useMaterialPbr: true, attrs: { aStrobeRow: [0.0] } },
    { mesh: vinylRim, useMaterialColor: true, useMaterialPbr: true, attrs: { aStrobeRow: [0.0] } },
    { mesh: labelLip, useMaterialColor: true, useMaterialPbr: true, attrs: { aStrobeRow: [0.0] } },
    { mesh: spindle, useMaterialColor: true, useMaterialPbr: true, attrs: { aStrobeRow: [0.0] } },
  ], platterBatchMat, track);

  // Visible Mesh 4: vinylTop (GLSL3 analytic anisotropic shader) — already mounted on platterGroup
  // Visible Mesh 5: vfdScreen (GLSL3 16-segment VFD peak meter) — already mounted on vfdGroup

  // Visible Mesh 6: tonearmBatch (dial + counterweight + alloy armwand + perforated headshell + 4 color pins + MC cart + diamond stylus)
  const armHardwareUniforms = {
    uGain0: { value: 1.8 },
    uGain1: { value: 2.5 },
  };
  const armBatchMat = track(createPbrBatchMaterial({
    map: atlas.texture,
    normalMap: null,
    envMapIntensity: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.14,
    usePerVertexEnv: true,
    usePerVertexClearcoat: true,
    gateMapByUseMaps: true,
    extraUniforms: armHardwareUniforms,
    vertexDefs: `
attribute float aUseMaps;
attribute vec3 aEmColor;
attribute float aEmIdx;
uniform float uGain0;
uniform float uGain1;
varying float vUseMaps;
varying vec3 vBatchEm;`,
    beginVertexExtra: `
vUseMaps = aUseMaps;`,
    emissiveVertexExtra: `
vec3 bEm = vec3(0.0);
if (aEmIdx > 0.5) {
  bEm = aEmColor * uGain1;
} else if (aEmIdx > -0.5) {
  bEm = aEmColor * uGain0;
}
vBatchEm = bEm;`,
    fragmentDefs: `
varying float vUseMaps;`,
    customProgramCacheKey: 'sony-arm-pbr-batch-v2',
  }));
  const armNoEm = { aUseMaps: [0.0], aEmColor: [0, 0, 0], aEmIdx: [-1] };
  const stylusEmCol = new THREE.Color(0xffa042);
  const cueEmCol = new THREE.Color(0xffb454);
  mergeStaticObjects(tonearmPitchGroup, [
    {
      mesh: trackingDial,
      useMaterialColor: true,
      useMaterialPbr: true,
      uvTransform: atlas.dialUvTransform,
      attrs: { aUseMaps: [1.0], aEmColor: [0, 0, 0], aEmIdx: [-1] },
    },
    { mesh: innerBlock, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: pivotScrew, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cwShaft, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cwBody, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cwCap, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: armTube, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: collar, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: hsMain, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: bolts, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: liftHandle, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    ...pinBatchEntries,
    { mesh: cartBody, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cartBand, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cantilever, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cueLampBezel, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    {
      mesh: stylusTip,
      useMaterialColor: true,
      useMaterialPbr: true,
      attrs: { aUseMaps: [0.0], aEmColor: [stylusEmCol.r, stylusEmCol.g, stylusEmCol.b], aEmIdx: [0] },
    },
    {
      mesh: cueLampBulb,
      useMaterialColor: true,
      useMaterialPbr: true,
      attrs: { aUseMaps: [0.0], aEmColor: [cueEmCol.r, cueEmCol.g, cueEmCol.b], aEmIdx: [1] },
    },
  ], armBatchMat, track);

  // ============================================================================
  // 7. STUDIO THREE-POINT LIGHTING RIG
  // ============================================================================
  const keyLight = new THREE.DirectionalLight(0xfff5e6, 3.0);
  keyLight.position.set(-7.5, 12.6, 8.2);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x90c8ff, 2.05);
  rimLight.position.set(11.0, 6.8, -8.2);
  scene.add(rimLight);

  const warmFill = new THREE.PointLight(0xffb874, 2.15, 26, 1.5);
  warmFill.position.set(5.4, 4.6, 7.0);
  scene.add(warmFill);

  const hemiLight = new THREE.HemisphereLight(0xdce8fa, 0x241914, 0.68);
  scene.add(hemiLight);

  // ============================================================================
  // 8. INTERACTIVE DECK PHYSICS, TONEARM DRAGGING & HARDWARE STATE
  // ============================================================================
  let isPlaying = true;
  let speedRpm = 33.3333;
  let lastMacroRpmMode = null;
  let quartzLock = true;
  let repeatEnabled = false;
  let cueRaised = false;
  let recordSizeCm = 30;
  let pitchPercent = 0.0;

  let targetTrackNorm = 0.28;
  let currentTrackNorm = 0.28;
  let currentCueLift = 0.0;
  let currentOmega = computePlatterTargetOmega({ isPlaying, speedRpm, quartzLock, pitchPercent });
  let platterRotY = 0.42;
  let strobePhase = 0.0;

  let vfdLevelL = 0.0;
  let vfdLevelR = 0.0;
  let vfdPeakL = 0.0;
  let vfdPeakR = 0.0;
  let vfdPeakHoldL = 0.0;
  let vfdPeakHoldR = 0.0;

  let activeDragKind = null;
  let lastCamera = null;

  const _cameraTarget = new THREE.Vector3(0.0, -0.12, 0.32);
  const _raycaster = new THREE.Raycaster();
  const _ndc = new THREE.Vector2();
  const _dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -SONY_DECK_LAYOUT.platterTopY);
  const _pitchPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.275);
  const _hitPt = new THREE.Vector3();
  const _lookTarget = new THREE.Vector3();
  const _tintCol = new THREE.Color(0xff9248);
  const _vfdDefaultTint = new THREE.Color(0x28ecff);
  const _baseRimCol = new THREE.Color(0x90c8ff);
  const _baseBioCol = new THREE.Color(0x16e088);

  function pointerToNdc(e, canvas) {
    const rect = canvas.getBoundingClientRect();
    _ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    _ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  }

  function updateTonearmFromPointerRay() {
    if (_raycaster.ray.intersectPlane(_dragPlane, _hitPt)) {
      targetTrackNorm = solveTrackNormFromWorldPoint(_hitPt.x, _hitPt.z);
    }
  }

  function updatePitchFromPointerRay() {
    if (_raycaster.ray.intersectPlane(_pitchPlane, _hitPt)) {
      const relZ = (_hitPt.z - PITCH_TRACK_Z_CENTER) / PITCH_TRACK_HALF;
      const clamped = Math.max(-1, Math.min(1, relZ));
      pitchPercent = -clamped * 10.0;
      quartzLock = Math.abs(pitchPercent) < 0.25;
      if (quartzLock) pitchPercent = 0;
    }
  }

  function handleDeckButtonPress(buttonId) {
    const ref = deckButtonRefs[buttonId];
    if (ref) ref.pressDepth = 1.0;

    if (buttonId === 'startStop') {
      isPlaying = !isPlaying;
      if (isPlaying && targetTrackNorm < 0) {
        targetTrackNorm = 0.04;
        cueRaised = false;
      }
    } else if (buttonId === 'speed33') {
      speedRpm = 33.3333;
    } else if (buttonId === 'speed45') {
      speedRpm = 45.0;
    } else if (buttonId === 'quartz') {
      quartzLock = !quartzLock;
      if (quartzLock) pitchPercent = 0;
    } else if (buttonId === 'repeat') {
      repeatEnabled = !repeatEnabled;
    } else if (buttonId === 'cue') {
      cueRaised = !cueRaised;
    } else if (buttonId === 'size') {
      recordSizeCm = recordSizeCm === 30 ? 25 : (recordSizeCm === 25 ? 17 : 30);
    } else if (buttonId === 'power') {
      isPlaying = !isPlaying;
    }
  }

  const initArm = computeTurntableTonearmAngle(currentTrackNorm);
  tonearmYawGroup.rotation.y = -initArm.angleRad;
  deckHardwareUniforms.uArmYaw.value = -initArm.angleRad;

  const countVisibleSceneDraws = () => {
    let count = 0;
    scene.traverse((obj) => {
      if (obj.isMesh && obj.visible && obj.material?.visible !== false) count++;
    });
    return count;
  };

  const buildTimeMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - buildStartMs).toFixed(2));

  return {
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 34,
    initialTime: 2.2,
    exposure: 1.05,
    chromatic: 0.00032,
    vignette: 0.18,
    grain: 0.008,
    anamorphic: 0.04,
    anamorphicTint: 0xffb878,
    bloom: { threshold: 2.15, strength: 0.12, radius: 0.22 },
    cameraTarget: _cameraTarget,
    getCameraTarget() {
      return _cameraTarget;
    },
    shouldYieldPointerDown(ndcX, ndcY, cameraOrEvent = null) {
      const cam = cameraOrEvent?.isCamera ? cameraOrEvent : lastCamera;
      if (!cam) return false;
      deckGroup.updateMatrixWorld(true);
      cam.updateMatrixWorld(true);
      _ndc.set(ndcX, ndcY);
      _raycaster.setFromCamera(_ndc, cam);
      const hits = _raycaster.intersectObjects(interactiveMeshes, false);
      return hits.length > 0;
    },
    cameraConfig: {
      baseDist: 18.16,
      heroHalfWidth: 7.45,
      margin: 1.18,
      minFactor: 0.85,
      maxFactor: 2.45,
    },
    onPointerHover(e, camera, canvas) {
      if (camera?.isCamera) lastCamera = camera;
      deckGroup.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      pointerToNdc(e, canvas);
      _raycaster.setFromCamera(_ndc, camera);
      const hits = _raycaster.intersectObjects(interactiveMeshes, false);
      if (hits.length > 0) return hits[0].object.userData.interactKind || 'tonearm';
      return null;
    },
    onPointerDown(e, camera, canvas) {
      if (camera?.isCamera) lastCamera = camera;
      deckGroup.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      pointerToNdc(e, canvas);
      _raycaster.setFromCamera(_ndc, camera);
      const hits = _raycaster.intersectObjects(interactiveMeshes, false);
      if (hits.length > 0) {
        const hitData = hits[0].object.userData;
        if (hitData.interactKind === 'tonearm') {
          activeDragKind = 'tonearm';
          updateTonearmFromPointerRay();
          return true;
        }
        if (hitData.interactKind === 'pitch') {
          activeDragKind = 'pitch';
          updatePitchFromPointerRay();
          return true;
        }
        if (hitData.interactKind === 'button') {
          handleDeckButtonPress(hitData.buttonId);
          return true;
        }
      }
      return false;
    },
    onPointerMove(e, camera, canvas) {
      if (camera?.isCamera) lastCamera = camera;
      if (!activeDragKind) return;
      pointerToNdc(e, canvas);
      _raycaster.setFromCamera(_ndc, camera);
      if (activeDragKind === 'tonearm') {
        updateTonearmFromPointerRay();
      } else if (activeDragKind === 'pitch') {
        updatePitchFromPointerRay();
      }
    },
    onPointerUp() {
      if (activeDragKind === 'tonearm' && targetTrackNorm >= -0.02) {
        cueRaised = false;
        isPlaying = true;
      }
      activeDragKind = null;
    },
    onAction(action, payload) {
      if (action === 'dragTonearm') {
        const nextNorm = Math.max(SONY_DECK_LAYOUT.minTrackNorm, Math.min(SONY_DECK_LAYOUT.maxTrackNorm, Number(payload) || 0));
        targetTrackNorm = nextNorm;
        currentTrackNorm = nextNorm;
        const arm = computeTurntableTonearmAngle(currentTrackNorm);
        tonearmYawGroup.rotation.y = -arm.angleRad;
        deckHardwareUniforms.uArmYaw.value = -arm.angleRad;
        tonearmPitchGroup.rotation.x = 0.0;
        return this.getSceneMetrics();
      }
      if (action === 'pressButton' && typeof payload === 'string') {
        handleDeckButtonPress(payload);
        return this.getSceneMetrics();
      }
      if (action === 'setPitch') {
        pitchPercent = Math.max(-10, Math.min(10, Number(payload) || 0));
        quartzLock = Math.abs(pitchPercent) < 0.1;
        return this.getSceneMetrics();
      }
      return null;
    },
    getSceneMetrics() {
      const arm = computeTurntableTonearmAngle(currentTrackNorm);
      const effectiveRpm = isPlaying
        ? Number(((speedRpm >= 40 ? 45.0 : 33.33) * (quartzLock ? 1.0 : 1.0 + pitchPercent / 100)).toFixed(2))
        : 0;
      return {
        drawCalls: countVisibleSceneDraws(),
        tonearmAngle: Number(arm.angleRad.toFixed(4)),
        trackProgress: Number(currentTrackNorm.toFixed(4)),
        stylusRadius: Number(arm.stylusRadius.toFixed(3)),
        stylusWorld: [Number(arm.stylusWorldX.toFixed(3)), SONY_DECK_LAYOUT.platterTopY, Number(arm.stylusWorldZ.toFixed(3))],
        platterCenterWorld: [SONY_DECK_LAYOUT.platterX, SONY_DECK_LAYOUT.platterTopY, SONY_DECK_LAYOUT.platterZ],
        vinylRadiusWorld: SONY_DECK_LAYOUT.vinylRadius,
        labelRadiusWorld: SONY_DECK_LAYOUT.labelRadius,
        trackIndex: arm.trackIndex,
        isOnRecord: arm.isOnRecord,
        isDraggingArm: activeDragKind === 'tonearm',
        isPlaying,
        cueRaised,
        quartzLock,
        repeatEnabled,
        recordSizeCm,
        pitchPercent: Number(pitchPercent.toFixed(2)),
        vfdLeftLevel: Number(vfdLevelL.toFixed(3)),
        vfdRightLevel: Number(vfdLevelR.toFixed(3)),
        labelLockedToUv: true,
        stationaryCamera: true,
        atlasMapSize: `${ATLAS_SIZE}x${ATLAS_SIZE}`,
        vinylMapSize: ATLAS_SIZE,
        vfdGpuShader: true,
        strobeGpuShader: true,
        runtimeCanvasUploads: 0,
        buildTimeMs,
        selectedRpm: speedRpm >= 40 ? 45.0 : 33.33,
        rpm: effectiveRpm,
      };
    },
    update({ ballistics: b, audioData, camera, aspect, dt, stageRig, colorTintHex, colorTintStrength, macros = null }) {
      if (camera?.isCamera) lastCamera = camera;
      const safeDt = Math.max(0.001, Math.min(0.06, dt || 1 / 60));
      const isDraggingArm = activeDragKind === 'tonearm';

      const mv = macros || getMacroValues('cin3d-sony-turntable');
      const rawRpmMode = Number.isFinite(mv.platterRpmMode) ? mv.platterRpmMode : 33.33;
      const macroRpmMode = Math.max(33.33, Math.min(45.0, rawRpmMode));
      if (lastMacroRpmMode === null) {
        lastMacroRpmMode = macroRpmMode;
        if (macroRpmMode >= 40.0) speedRpm = 45.0;
      } else if (Math.abs(macroRpmMode - lastMacroRpmMode) > 0.5) {
        lastMacroRpmMode = macroRpmMode;
        speedRpm = macroRpmMode >= 40.0 ? 45.0 : 33.3333;
      }
      const macroStrobeGlow = Math.max(0.2, Math.min(2.0, Number.isFinite(mv.quartzStrobeGlow) ? mv.quartzStrobeGlow : 1.0));
      const macroPlinthRim = Math.max(0.2, Math.min(2.0, Number.isFinite(mv.plinthRimLight) ? mv.plinthRimLight : 1.0));

      const targetOmega = computePlatterTargetOmega({ isPlaying, speedRpm, quartzLock, pitchPercent });
      currentOmega += (targetOmega - currentOmega) * (1 - Math.exp(-safeDt * 4.2));
      platterRotY = (platterRotY - currentOmega * safeDt) % (Math.PI * 2);
      platterGroup.rotation.y = platterRotY;

      if (!isDraggingArm && isPlaying && !cueRaised && currentTrackNorm >= -0.01) {
        targetTrackNorm += safeDt * 0.0016;
        if (targetTrackNorm >= 0.995) {
          targetTrackNorm = repeatEnabled ? 0.02 : SONY_DECK_LAYOUT.minTrackNorm;
          if (!repeatEnabled) isPlaying = false;
        }
      }

      const armDamp = 1 - Math.exp(-safeDt * (isDraggingArm ? 17.5 : 8.5));
      currentTrackNorm += (targetTrackNorm - currentTrackNorm) * armDamp;

      const cueGoal = isDraggingArm ? 0.135 : (cueRaised ? 0.115 : (currentTrackNorm < -0.02 ? 0.045 : 0.0));
      currentCueLift += (cueGoal - currentCueLift) * (1 - Math.exp(-safeDt * 11.5));

      const arm = computeTurntableTonearmAngle(currentTrackNorm);
      tonearmYawGroup.rotation.y = -arm.angleRad;
      deckHardwareUniforms.uArmYaw.value = -arm.angleRad;
      tonearmPitchGroup.rotation.x = -currentCueLift;
      const cueBarY = 0.62 + currentCueLift * 1.45;
      cueLiftBar.position.y = cueBarY;
      deckHardwareUniforms.uCueLiftOffsetY.value = cueBarY - 0.64;

      const goalSliderZ = PITCH_TRACK_Z_CENTER - (pitchPercent / 10.0) * PITCH_TRACK_HALF;
      pitchKnobGroup.position.z += (goalSliderZ - pitchKnobGroup.position.z) * (1 - Math.exp(-safeDt * 18.0));
      deckHardwareUniforms.uPitchOffsetZ.value = pitchKnobGroup.position.z - PITCH_TRACK_Z_CENTER;

      // Stereo L/R Peak-Level VFD Meter ballistic physics (GPU shader uniforms ONLY — 0 canvas redraws!)
      const rawEnergy = Math.max(0, Math.min(1, b.energy || 0));
      const stereoBiasL = audioData?.rmsL !== undefined
        ? Math.min(1, Math.pow(Math.max(0, audioData.rmsL) * 2.4, 0.72))
        : Math.min(1, rawEnergy * (0.94 + 0.16 * Math.sin(b.time * 5.2) + b.bass * 0.25));
      const stereoBiasR = audioData?.rmsR !== undefined
        ? Math.min(1, Math.pow(Math.max(0, audioData.rmsR) * 2.4, 0.72))
        : Math.min(1, rawEnergy * (0.92 + 0.16 * Math.cos(b.time * 4.7 + 0.6) + b.mid * 0.22));

      const trans = Math.max(0, Math.min(1, b.fastTransient ?? b.spectralFlux ?? 0));
      const targetL = rawEnergy < 0.012 ? 0 : Math.min(1, Math.max(stereoBiasL, rawEnergy * 0.86) + trans * 0.14);
      const targetR = rawEnergy < 0.012 ? 0 : Math.min(1, Math.max(stereoBiasR, rawEnergy * 0.82) + trans * 0.14);
      const atk = 1 - Math.exp(-safeDt * 58.0);
      const rel = 1 - Math.exp(-safeDt * 18.0);
      vfdLevelL += (targetL - vfdLevelL) * (targetL > vfdLevelL ? atk : rel);
      vfdLevelR += (targetR - vfdLevelR) * (targetR > vfdLevelR ? atk : rel);
      if (targetL < 0.005 && vfdLevelL < 0.015) vfdLevelL = 0;
      if (targetR < 0.005 && vfdLevelR < 0.015) vfdLevelR = 0;

      if (vfdLevelL >= vfdPeakL) {
        vfdPeakL = vfdLevelL;
        vfdPeakHoldL = 0.42;
      } else {
        vfdPeakHoldL = Math.max(0, vfdPeakHoldL - safeDt);
        if (vfdPeakHoldL <= 0) vfdPeakL = Math.max(vfdLevelL, vfdPeakL - safeDt * 1.15);
      }
      if (vfdLevelR >= vfdPeakR) {
        vfdPeakR = vfdLevelR;
        vfdPeakHoldR = 0.42;
      } else {
        vfdPeakHoldR = Math.max(0, vfdPeakHoldR - safeDt);
        if (vfdPeakHoldR <= 0) vfdPeakR = Math.max(vfdLevelR, vfdPeakR - safeDt * 1.15);
      }

      const tintStr = Math.max(0, Math.min(1, Number(colorTintStrength) || 0));
      if (colorTintHex && tintStr > 0.01) {
        _tintCol.set(colorTintHex);
      } else {
        _tintCol.setHex(0xff9248);
      }

      // Quartz-lock optical strobe phase motion
      const driftFreq = quartzLock ? 36.0 : (36.0 + pitchPercent * 1.85);
      strobePhase = (strobePhase + safeDt * driftFreq) % (Math.PI * 2);
      const strobeFlicker = 0.90 + 0.14 * Math.sin(strobePhase) + b.bass * 0.14;
      const strobeGlowVal = (isPlaying ? 1.85 : 0.72) * strobeFlicker * macroStrobeGlow * (stageRig === 3 ? 0.72 : 1.0);

      deckHardwareUniforms.uTime.value = b.time;
      deckHardwareUniforms.uEmGain10.value = strobeGlowVal;
      strobeLight.intensity = (isPlaying ? 2.4 : 0.78) * strobeFlicker * macroStrobeGlow;

      // Update GLSL3 16-segment VFD Peak Level Meter uniforms
      const vfu = vfdScreenMat.uniforms;
      vfu.uLevelL.value = vfdLevelL;
      vfu.uLevelR.value = vfdLevelR;
      vfu.uPeakL.value = vfdPeakL;
      vfu.uPeakR.value = vfdPeakR;
      vfu.uQuartzLocked.value = quartzLock ? 1.0 : 0.0;
      vfu.uRpmMode.value = speedRpm >= 40 ? 45.0 : 33.33;
      vfu.uStrobePhase.value = strobePhase;
      vfu.uStrobeGlow.value = strobeGlowVal * 0.55;
      vfu.uTime.value = b.time;
      vfu.uTintColor.value.copy(tintStr > 0.01 ? _tintCol : _vfdDefaultTint);
      vfu.uTintStrength.value = tintStr;

      // Update platter 4-row strobe optical uniforms
      platterUniforms.uQuartzLocked.value = quartzLock ? 1.0 : 0.0;
      platterUniforms.uRpmMode.value = speedRpm >= 40 ? 45.0 : 33.33;
      platterUniforms.uStrobePhase.value = strobePhase;
      platterUniforms.uStrobeGlow.value = strobeGlowVal * 0.45;

      // Stylus shimmer, micro-cue target lamp & Biotracer servo LEDs
      const trackingActive = isPlaying && arm.isOnRecord && !cueRaised && !isDraggingArm;
      const cueLampPower = (arm.isOnRecord || isDraggingArm) ? (1.05 + b.bass * 0.30 + (isDraggingArm ? 0.40 : 0)) : 0.35;
      armHardwareUniforms.uGain0.value = trackingActive ? (1.25 + b.energy * 0.95 + b.high * 0.42 + trans * 0.35) : 0.25;
      armHardwareUniforms.uGain1.value = 1.35 * cueLampPower;
      deckHardwareUniforms.uBioColor.value.copy(_baseBioCol).lerp(_tintCol, tintStr * 0.75);
      deckHardwareUniforms.uEmGain9.value = trackingActive ? (1.15 + b.mid * 0.55) : 0.35;
      deckHardwareUniforms.uEmGain8.value = quartzLock ? (1.65 + b.mid * 0.35) * (0.65 + 0.35 * macroStrobeGlow) : 0.12;

      // Update GLSL3 anisotropic vinyl uniforms
      const vu = vinylTopMat.uniforms;
      vu.uTime.value = b.time;
      vu.uEnergy.value = b.energy;
      vu.uHigh.value = b.high;
      vu.uBass.value = b.bass;
      vu.uStylusWorldPos.value.set(arm.stylusWorldX, SONY_DECK_LAYOUT.platterTopY, arm.stylusWorldZ);
      vu.uStylusRadiusNorm.value = arm.stylusRadius / SONY_DECK_LAYOUT.vinylRadius;
      vu.uDragActive.value = isDraggingArm ? 1.0 : (cueRaised ? 0.35 : 0.0);
      vu.uCueLampIntensity.value = cueLampPower;
      vu.uStrobeIntensity.value = (isPlaying ? 0.80 : 0.28) * strobeFlicker * macroStrobeGlow;
      vu.uKeyIntensity.value = (stageRig === 3 ? 0.55 : stageRig === 1 ? 1.15 : 1.0) * (0.72 + 0.28 * macroPlinthRim);
      vu.uTintColor.value.copy(_tintCol);
      vu.uTintStrength.value = tintStr;

      // Tactile button depression travel & LED states (all 8 switches)
      for (const [btnId, ref] of Object.entries(deckButtonRefs)) {
        ref.pressDepth *= Math.exp(-safeDt * 16.0);
        if (ref.pressDepth < 1e-4) ref.pressDepth = 0;
        const capOffsetY = -ref.pressDepth * 0.036;
        ref.cap.position.y = ref.baseY + capOffsetY;
        deckHardwareUniforms[ref.pressUniform].value = capOffsetY;
        let lit = false;
        if (btnId === 'power') lit = true;
        else if (btnId === 'quartz') lit = quartzLock;
        else if (btnId === 'speed33') lit = speedRpm < 40;
        else if (btnId === 'speed45') lit = speedRpm >= 40;
        else if (btnId === 'repeat') lit = repeatEnabled;
        else if (btnId === 'cue') lit = cueRaised || isDraggingArm;
        else if (btnId === 'startStop') lit = isPlaying;
        else if (btnId === 'size') lit = recordSizeCm === 30;
        deckHardwareUniforms[ref.gainUniform].value = lit ? (1.75 + b.bass * 0.28) : (btnId === 'size' && recordSizeCm === 25 ? 0.95 : 0.08);
      }

      // Studio lighting modulation
      keyLight.intensity = stageRig === 3 ? 1.48 : stageRig === 1 ? 3.25 : 3.0;
      _baseRimCol.setHex(stageRig === 2 ? 0x38e2ff : 0x90c8ff);
      rimLight.color.copy(_baseRimCol).lerp(_tintCol, tintStr * 0.62);
      rimLight.intensity = 2.05 * macroPlinthRim;
      warmFill.color.setHex(stageRig === 2 ? 0xff469c : 0xffb874);
      warmFill.intensity = (2.15 + b.bass * 0.35) * (0.65 + 0.35 * macroPlinthRim);

      // Dead-center balanced framing across mobile portrait, 4:3, 16:9, 21:9, and 32:9
      const framing = computeSonyDeckCameraFraming(aspect, {
        vFovDeg: 34,
        yaw: 0,
        pitch: 0,
      });
      _cameraTarget.set(framing.lookX, framing.lookY, framing.lookZ);
      camera.position.set(framing.posX, framing.posY, framing.posZ);
      _lookTarget.copy(_cameraTarget);
      camera.lookAt(_lookTarget);
      return null;
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}
