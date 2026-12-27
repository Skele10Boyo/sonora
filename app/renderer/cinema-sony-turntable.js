// Sonora Cinema 3D — Photorealistic Vintage Sony PS-X75 / PS-X70 Biotracer Direct-Drive Turntable
// Built from scratch inside SonoraCinemaEngine:
//   - Heavy precision-molded satin-obsidian Sony SBMC plinth with chamfered brushed-aluminum bevels,
//     recessed platter well, sloped front feather-touch console, rear dustcover hinges, and 4 vibration-damped isolator feet
//   - 32cm machined die-cast aluminum platter with beveled multi-row embossed stroboscope rim + glowing neon prism turret
//   - Ribbed anti-static rubber mat + 180g grooved black LP with 1024x1024 UV-locked center label, radial groove normal map & matte-paper/glossy-vinyl roughness contrast
//   - Interactive draggable Sony Biotracer S-shaped chrome tonearm, gimbal yoke, counterweight, VTA collar, slotted magnesium headshell & moving-coil cartridge
//   - Interactive 3D deck controls (START/STOP, 33/45 RPM, ARM LIFTER CUE, QUARTZ LOCK, draggable PITCH slider)
//   - Dedicated studio softbox PMREMGenerator HDR reflections + moody architectural studio bench & contact shadows

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SCALE_TIERS } from './audio-ballistics.js';
import { drawSonyLogo } from './brand-emblems.js';
import { getMacroValues } from './preset-macros.js';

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

function mergeStaticObjects(parent, entries, material, track) {
  parent.updateWorldMatrix(true, true);
  const invParent = parent.matrixWorld.clone().invert();
  const relMat = new THREE.Matrix4();
  const instMat = new THREE.Matrix4();
  const instCol = new THREE.Color();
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
    const pbrAttrs = entry.useMaterialPbr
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
    const customFloatAttrs = (entry.attrs || pbrAttrs)
      ? { ...(pbrAttrs || {}), ...(entry.attrs || {}) }
      : null;

    if (obj.isInstancedMesh) {
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, instMat);
        relMat.copy(invParent).multiply(obj.matrixWorld).multiply(instMat);
        let c = hasColor ? baseCol.clone() : null;
        if (obj.instanceColor) {
          obj.getColorAt(i, instCol);
          c = c ? c.multiply(instCol) : instCol.clone();
        }
        const g = normalizePartGeometry(obj.geometry, relMat, {
          color: c,
          customFloatAttrs,
          uvTransform: entry.uvTransform || null,
        });
        if (g) tempGeos.push(g);
      }
    } else {
      relMat.copy(invParent).multiply(obj.matrixWorld);
      const g = normalizePartGeometry(obj.geometry, relMat, {
        color: hasColor ? baseCol : null,
        customFloatAttrs,
        uvTransform: entry.uvTransform || null,
      });
      if (g) tempGeos.push(g);
    }
    toRemove.add(obj);
  }

  if (tempGeos.length === 0) return null;
  const merged = mergeGeometries(tempGeos, false);
  for (const g of tempGeos) g.dispose();
  if (!merged) {
    throw new Error('mergeStaticObjects: mergeGeometries returned null');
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
    normalScale: new THREE.Vector2(normalScale, normalScale),
    envMapIntensity,
  });
  const uniforms = { ...(extraUniforms || {}) };
  mat.userData.batchUniforms = uniforms;
  mat.customProgramCacheKey = () => customProgramCacheKey;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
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
#endif`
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
// GEOMETRIC CONSTANTS (SONY PS-X75 TRUE PROPORTIONAL LAYOUT)
// ============================================================================
export const SONY_DECK_LAYOUT = Object.freeze({
  platterX: -0.92,
  platterZ: -0.18,
  platterTopY: 0.56,
  vinylRadius: 3.38,
  labelRadius: 1.13,
  outerGrooveRadius: 3.24,
  innerGrooveRadius: 1.36,
  tonearmPivotX: 3.28,
  tonearmPivotZ: -1.96,
  tonearmPivotY: 0.72,
  stylusLocalX: -0.82,
  stylusLocalZ: 4.79,
  minTrackNorm: -0.22,
  maxTrackNorm: 1.0,
  restAngleRad: 0.08,
  outerGrooveAngleRad: 0.28,
  innerGrooveAngleRad: 0.72,
});

// ============================================================================
// PURE EXPORTED KINEMATICS, PHYSICS & FRAMING HELPERS (NODE UNIT-TESTABLE)
// ============================================================================

/**
 * Deterministic turntable tonearm kinematics for Sony PS-X75 Biotracer geometry.
 * Platter center = (-0.92, y, -0.18), vinyl radius = 3.38, label radius = 1.13.
 * Tonearm pivot = (3.28, y, -1.96), effective length = 4.86 (15mm-equivalent overhang).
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

  // Angle 0 points straight along +Z; positive angleRad rotates arm inward (-X) via yaw = -angleRad
  const angleRad = clamped < 0
    ? restAngleRad + ((clamped - minTrackNorm) / Math.abs(minTrackNorm)) * (outerGrooveAngleRad - restAngleRad)
    : outerGrooveAngleRad + clamped * (innerGrooveAngleRad - outerGrooveAngleRad);

  // Exact world XZ coordinates of the diamond stylus tip under rotation.y = -angleRad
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
 * Accounts for the S-arm headshell lateral offset so the stylus follows the cursor accurately.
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
  // Angle of vector (dx, dz) measured from +Z toward -X
  const pointerAngle = Math.atan2(-dx, dz);
  // Subtract static local headshell inward offset angle atan2(-stylusLocalX, stylusLocalZ)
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
 * Aspect-adaptive studio bench camera framing across narrow (400px / mobile portrait),
 * 4:3, 16:9, 21:9, and 32:9 @ 5K so the Sony PS-X75 chassis and platter never clip.
 */
export function computeSonyDeckCameraFraming(aspect = 16 / 9, {
  vFovDeg = 34,
  yaw = 0,
  pitch = 0,
} = {}) {
  const safeAspect = Math.max(0.42, Math.min(4.2, Number(aspect) || 16 / 9));
  const halfVFov = (vFovDeg * Math.PI) / 360;
  const tanHalfV = Math.tan(halfVFov);
  const tanHalfH = tanHalfV * safeAspect;

  // Deck spans world X [-5.55 .. +6.65] (width 12.2, center +0.55) and front console sits at Z = +4.54.
  // Because the front console edge is closer to the perspective camera than the deck center,
  // we size the horizontal frustum to the projected front-corner half-width so POWER and START/STOP never clip!
  const heroHalfWidth = safeAspect < 1.15 ? 6.85 : 6.95;
  const heroHalfHeight = 3.95;
  const margin = safeAspect < 1.0 ? 1.18 : (safeAspect < 1.5 ? 1.16 : 1.12);

  const distForW = (heroHalfWidth * margin) / Math.max(0.14, tanHalfH);
  const distForH = (heroHalfHeight * 1.18) / Math.max(0.18, tanHalfV);
  const baseDist = Math.max(13.2, distForW, distForH);
  const dist = Math.min(36.0, baseDist);

  // Center strictly on the true Sony PS-X75 chassis midpoint (+0.52) with balanced left/right studio margins
  const wideFactor = Math.max(0, Math.min(1, (safeAspect - 1.15) / 1.2));
  const lookX = 0.48 + wideFactor * 0.08;
  const lookY = 0.12;
  const lookZ = 0.18;

  // Slightly steeper top-down viewing angle on narrow portrait screens so the platter & label remain crisp and monumental
  const narrowBoost = Math.max(0, Math.min(1, (1.15 - safeAspect) / 0.65));
  const elevPitch = Math.max(0.38, Math.min(1.22, 0.72 + narrowBoost * 0.22 + pitch * 0.42));
  const azimYaw = Math.max(-0.72, Math.min(0.72, -0.02 + wideFactor * 0.04 + yaw * 0.56));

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
// PROCEDURAL STUDIO SOFTBOX HDR ENVIRONMENT (PMREMGenerator)
// ============================================================================
function createTurntableStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x040508);

  const planeGeo = new THREE.PlaneGeometry(1, 1);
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

  // Primary overhead warm-white elongated diffuser softbox (classic hi-fi studio reflection strip)
  addSoftbox(0xfff5e8, 2.25, [-4.5, 13.5, 4.5], [16, 5.5], [0, 0, 0]);
  // Crisp narrow overhead specular highlight strip (defines vinyl groove hourglass & chrome tonearm without bloom blowout)
  addSoftbox(0xffffff, 2.45, [3.2, 14.0, -5.5], [14, 2.2], [0, 0, 0]);
  // Cool steel architectural rim softbox on right flank (chisels brushed aluminum bevels & gimbal)
  addSoftbox(0x9ec4f0, 1.55, [15.0, 6.5, -2.0], [7.5, 9.0], [0, 0, 0]);
  // Soft left warm tungsten studio bounce
  addSoftbox(0xffc996, 1.20, [-14.5, 5.5, 7.5], [8.0, 6.5], [0, 0, 0]);
  // Warm dark-walnut bench under-bounce so brushed metal chamfers never reflect black void
  addSoftbox(0x4b3120, 0.72, [0, -10.0, 2.0], [22, 16], [0, 0, 0]);

  const rt = pmrem.fromScene(envScene, 0.032);
  envScene.traverse((o) => {
    if (o.isMesh) o.material.dispose();
  });
  planeGeo.dispose();
  pmrem.dispose();
  return rt;
}

// ============================================================================
// HIGH-DPI PROCEDURAL PBR TEXTURES (ALBEDO, NORMAL, ROUGHNESS, SILKSCREEN)
// ============================================================================
function makeCanvasTex(width, height, drawFn, { srgb = true, maxAniso = 8, repeatX = 1, repeatY = 1 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.max(1, maxAniso);
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

function makeSeededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s & 0xffff) / 65535;
  };
}

/**
 * Generates the complete 1024x1024 UV-locked Vinyl Record + Center Paper Label PBR texture triad:
 *  - colorMap (sRGB): jet-black grooved vinyl + authentic Sonora Master Reference crimson-gold paper label
 *  - normalMap (linear): concentric physical sinusoidal LP micro-grooves + glossy silent track bands + label pressing ring ridge + paper grain
 *  - roughnessMap (linear): glossy black vinyl (0.14-0.28) vs uncoated matte cotton-paper label (0.78-0.88)
 */
function createVinylPBRTriad(maxAniso, isSoft = false) {
  const SIZE = isSoft ? 1024 : 4096;
  const LSIZE = 1024;
  const texScale = SIZE / LSIZE;
  const cxL = LSIZE * 0.5;
  const cyL = LSIZE * 0.5;
  const RL = LSIZE * 0.494;
  const lblRL = RL * (SONY_DECK_LAYOUT.labelRadius / SONY_DECK_LAYOUT.vinylRadius); // ~0.3343 * R
  const cx = SIZE * 0.5;
  const cy = SIZE * 0.5;
  const R = SIZE * 0.494;
  const lblR = R * (SONY_DECK_LAYOUT.labelRadius / SONY_DECK_LAYOUT.vinylRadius);
  const trackGaps = [0.445, 0.575, 0.715, 0.845, 0.962];

  // 1. 4096x4096 (1024x1024 soft) Albedo/Color Map (UV-locked directly to spinning vinyl top disc)
  const colorMap = makeCanvasTex(SIZE, SIZE, (ctx) => {
    const rng = makeSeededRng(75070);
    ctx.save();
    ctx.scale(texScale, texScale);
    const w = LSIZE;
    const h = LSIZE;
    const cx = cxL;
    const cy = cyL;
    const R = RL;
    const lblR = lblRL;
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, w, h);

    // Deep jet-black pressed PVC vinyl disc base
    const baseGrad = ctx.createRadialGradient(cx, cy, lblR, cx, cy, R);
    baseGrad.addColorStop(0.0, '#090a0e');
    baseGrad.addColorStop(0.06, '#0d0f14');
    baseGrad.addColorStop(0.22, '#090a0d');
    baseGrad.addColorStop(0.54, '#0d0f15');
    baseGrad.addColorStop(0.84, '#08090c');
    baseGrad.addColorStop(0.97, '#11141c');
    baseGrad.addColorStop(1.0, '#07080a');
    ctx.fillStyle = baseGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();

    // Ultra-fine concentric track-density modulation & mirror-gloss track dividers
    const grooveStep = isSoft ? 1.6 : 0.75;
    for (let r = lblR * 1.04; r < R * 0.992; r += grooveStep) {
      const rn = r / R;
      const inRunout = rn < 0.405;
      const nearGap = trackGaps.some((g) => Math.abs(rn - g) < 0.010);
      if (inRunout) {
        // Glossy deadwax run-out groove spiral
        ctx.strokeStyle = Math.abs(rn - 0.378) < 0.004 ? 'rgba(210,220,235,0.12)' : 'rgba(18,21,28,0.38)';
        ctx.lineWidth = 1.0;
      } else if (nearGap) {
        ctx.strokeStyle = 'rgba(218,228,242,0.15)';
        ctx.lineWidth = 1.7;
      } else {
        const mod = Math.sin(r * 0.72) * 0.5 + Math.cos(r * 0.19) * 0.5;
        ctx.strokeStyle = mod > 0.05
          ? `rgba(215,225,240,${(0.028 + mod * 0.032).toFixed(3)})`
          : `rgba(0,0,0,${(0.28 + Math.abs(mod) * 0.22).toFixed(3)})`;
        ctx.lineWidth = 0.85;
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle outer lead-in bevel highlight
    ctx.strokeStyle = 'rgba(220,230,245,0.22)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(cx, cy, R - 2.5, 0, Math.PI * 2);
    ctx.stroke();

    // ---- CENTER RECORD LABEL (100% UV-LOCKED TO VINYL MESH) ----
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, lblR, 0, Math.PI * 2);
    ctx.clip();

    // Rich vintage Sony Master Sound crimson-terracotta paper stock
    const lblGrad = ctx.createRadialGradient(cx - lblR * 0.22, cy - lblR * 0.24, lblR * 0.06, cx, cy, lblR);
    lblGrad.addColorStop(0.0, '#c84222');
    lblGrad.addColorStop(0.45, '#a42b17');
    lblGrad.addColorStop(0.84, '#70180f');
    lblGrad.addColorStop(1.0, '#4c0f0a');
    ctx.fillStyle = lblGrad;
    ctx.fillRect(cx - lblR, cy - lblR, lblR * 2, lblR * 2);

    // Upper obsidian half-moon arch banner (classic audiophile reference pressing aesthetic)
    ctx.fillStyle = '#121318';
    ctx.fillRect(cx - lblR, cy - lblR, lblR * 2, lblR * 0.72);
    ctx.fillStyle = '#e8c47c';
    ctx.fillRect(cx - lblR, cy - lblR * 0.28, lblR * 2, 2.5);

    // Subtle cotton-rag paper fiber speckles (matte organic warmth)
    for (let i = 0; i < 1800; i++) {
      const px = cx + (rng() * 2 - 1) * lblR;
      const py = cy + (rng() * 2 - 1) * lblR;
      const a = 0.025 + rng() * 0.045;
      ctx.fillStyle = rng() > 0.5 ? `rgba(255,244,224,${a.toFixed(3)})` : `rgba(22,12,8,${a.toFixed(3)})`;
      ctx.fillRect(px, py, 1.4, 1.4);
    }

    // Double gold-foil concentric perimeter rules
    ctx.strokeStyle = 'rgba(242,208,142,0.92)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(cx, cy, lblR - 6, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(242,208,142,0.44)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, lblR - 14, 0, Math.PI * 2);
    ctx.stroke();

    // Classic 12" LP embossed center pressing-ring indentation shading
    const pressRingR = lblR * 0.44;
    ctx.strokeStyle = 'rgba(0,0,0,0.34)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(cx, cy, pressRingR + 1.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,235,200,0.16)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, pressRingR - 1.5, 0, Math.PI * 2);
    ctx.stroke();

    // Upper masthead typography: SONORA MASTER SOUND
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f6e1b2';
    ctx.font = '700 32px Georgia, "Times New Roman", serif';
    ctx.fillText('SONORA', cx, cy - lblR * 0.62);

    ctx.fillStyle = 'rgba(240,210,152,0.86)';
    ctx.font = '600 11.5px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('MASTER SOUND · DIRECT-DRIVE REFERENCE', cx, cy - lblR * 0.40);

    // Side & RPM stereo specs flanking spindle
    ctx.fillStyle = '#fae8c8';
    ctx.font = '700 15px "JetBrains Mono", "Courier New", monospace';
    ctx.fillText('33⅓ RPM', cx - lblR * 0.56, cy - 4);
    ctx.font = '600 10px "Helvetica Neue", Arial, sans-serif';
    ctx.fillStyle = 'rgba(250,232,200,0.78)';
    ctx.fillText('STEREO · 180g', cx - lblR * 0.56, cy + 14);

    ctx.fillStyle = '#fae8c8';
    ctx.font = '700 15px "JetBrains Mono", "Courier New", monospace';
    ctx.fillText('SIDE A', cx + lblR * 0.56, cy - 4);
    ctx.font = '600 10px "Helvetica Neue", Arial, sans-serif';
    ctx.fillStyle = 'rgba(250,232,200,0.78)';
    ctx.fillText('CAT. SR-X75', cx + lblR * 0.56, cy + 14);

    // Lower album & tracklist reference typography (comfortably inset inside double gold-foil ring)
    ctx.fillStyle = '#fff5e4';
    ctx.font = '700 17.5px Georgia, "Times New Roman", serif';
    ctx.fillText('NOCTURNE IN HI-FI', cx, cy + lblR * 0.32);

    ctx.fillStyle = 'rgba(252,235,204,0.88)';
    ctx.font = '600 9.4px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('1. TOKYO MIDNIGHT · 2. QUARTZ DRIFT · 3. ANALOG BLOOM', cx, cy + lblR * 0.50);

    ctx.fillStyle = 'rgba(244,212,154,0.74)';
    ctx.font = '600 8.2px "JetBrains Mono", monospace';
    ctx.fillText('BIOTRACER · CRYSTAL LOCK · HALF-SPEED MASTER', cx, cy + lblR * 0.65);

    // Precision spindle hole collar shadow
    ctx.fillStyle = '#0d0e12';
    ctx.beginPath();
    ctx.arc(cx, cy, lblR * 0.115, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(248,224,176,0.58)';
    ctx.lineWidth = 2.0;
    ctx.stroke();

    ctx.restore();
    ctx.restore();
  }, { srgb: true, maxAniso });

  // 2. 4096x4096 (1024x1024 soft) Procedural FM Spiral Micro-Groove + Press-Ring Normal & Roughness Maps
  const normalData = new Uint8Array(SIZE * SIZE * 4);
  const roughData = new Uint8Array(SIZE * SIZE * 4);
  const invRMax = 1.0 / R;
  const pr = lblR * 0.44;
  const pressScale = 3.2 * texScale;
  const grooveBaseFreq = isSoft ? 1.95 : 1.95 / (texScale * 0.5);
  const spiralPitch = grooveBaseFreq * (1.0 / (Math.PI * 2));
  const inv255 = 127.5;
  let hashState = 91204 | 0;

  for (let y = 0; y < SIZE; y++) {
    const dy = y - cy;
    const dy2 = dy * dy;
    for (let x = 0; x < SIZE; x++) {
      const dx = x - cx;
      const dist = Math.sqrt(dx * dx + dy2);
      const rn = dist * invRMax;
      const idx = (y * SIZE + x) << 2;

      let slopeRadial = 0.0;
      let slopeTan = 0.0;
      let rough = 0.22;

      if (dist <= lblR) {
        // Matte uncoated cotton-rag paper label with tactile center press-ring ridge
        const dPress = (dist - pr) / pressScale;
        if (dPress > -2.2 && dPress < 2.2) {
          slopeRadial = -dPress * Math.exp(-dPress * dPress * 0.6) * 0.44;
        }
        hashState = (hashState * 1664525 + 1013904223) | 0;
        const r1 = ((hashState >>> 8) & 0xffff) / 65535 - 0.5;
        hashState = (hashState * 1664525 + 1013904223) | 0;
        const r2 = ((hashState >>> 8) & 0xffff) / 65535 - 0.5;
        slopeRadial += r1 * 0.14;
        slopeTan = r2 * 0.14;
        rough = 0.80 + r1 * 0.09;
      } else if (rn <= 1.0) {
        const nearGap =
          (rn > 0.434 && rn < 0.456) ||
          (rn > 0.564 && rn < 0.586) ||
          (rn > 0.704 && rn < 0.726) ||
          (rn > 0.834 && rn < 0.856) ||
          (rn > 0.951 && rn < 0.973);
        if (rn < 0.405) {
          // Mirror-smooth deadwax run-out spiral groove
          const ang = Math.atan2(dy, dx);
          slopeRadial = Math.cos(dist * 0.28 + ang * 1.0) * 0.075;
          slopeTan = Math.sin(dist * 0.28 + ang) * 0.015;
          rough = 0.125;
        } else if (nearGap) {
          slopeRadial = 0.0;
          rough = 0.095;
        } else {
          // Frequency-modulated spiral 180g LP micro-groove walls catching live anisotropic specular highlights
          const ang = Math.atan2(dy, dx);
          const fmCarrier = Math.sin(ang * 24.0 + rn * 92.0) * 0.28 + Math.cos(ang * 64.0 - rn * 185.0) * 0.16;
          const spiralPhase = dist * grooveBaseFreq + ang * spiralPitch + fmCarrier;
          const microMod = 0.70 + 0.30 * Math.sin(rn * 120.0);
          slopeRadial = Math.cos(spiralPhase) * 0.52 * microMod;
          slopeTan = Math.sin(spiralPhase * 2.0 + ang * 36.0) * (0.055 + 0.035 * Math.abs(fmCarrier));
          rough = 0.20 + 0.065 * (0.5 + 0.5 * Math.sin(rn * 290.0 + fmCarrier * 0.4));
        }
      }

      const invR = dist > 0.001 ? 1.0 / dist : 0.0;
      const ux = dx * invR;
      const uy = dy * invR;
      const nxRaw = ux * slopeRadial - uy * slopeTan;
      const nyRaw = uy * slopeRadial + ux * slopeTan;
      const invLen = 1.0 / Math.sqrt(nxRaw * nxRaw + nyRaw * nyRaw + 1.0);

      normalData[idx] = ((nxRaw * invLen + 1.0) * inv255 + 0.5) | 0;
      normalData[idx + 1] = ((-nyRaw * invLen + 1.0) * inv255 + 0.5) | 0;
      normalData[idx + 2] = ((invLen + 1.0) * inv255 + 0.5) | 0;
      normalData[idx + 3] = 255;

      let rv = (rough * 255.0 + 0.5) | 0;
      if (rv < 0) rv = 0; else if (rv > 255) rv = 255;
      roughData[idx] = rv;
      roughData[idx + 1] = rv;
      roughData[idx + 2] = rv;
      roughData[idx + 3] = 255;
    }
  }

  const normalMap = new THREE.DataTexture(normalData, SIZE, SIZE, THREE.RGBAFormat);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.generateMipmaps = true;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.magFilter = THREE.LinearFilter;
  normalMap.anisotropy = Math.max(1, maxAniso);
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, SIZE, SIZE, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.generateMipmaps = true;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.anisotropy = Math.max(1, maxAniso);
  roughnessMap.needsUpdate = true;

  return { colorMap, normalMap, roughnessMap };
}

/**
 * Generates high-DPI die-cast aluminum platter beveled stroboscope rim textures
 * (albedo + raised-dot normal map + roughness map) for authentic Sony PS-X75 timing dots.
 */
function createStrobeRimPBR(maxAniso, isSoft = false) {
  const W = isSoft ? 2048 : 4096;
  const H = isSoft ? 256 : 512;
  const LW = 2048;
  const LH = 256;
  const sx = W / LW;
  const sy = H / LH;

  // Rows of machined timing dots (33⅓ & 45 RPM @ 50Hz / 60Hz)
  const rows = [
    { y: 66, count: 96, rx: 6.4, ry: 8.2 },
    { y: 112, count: 120, rx: 4.9, ry: 6.2 },
    { y: 152, count: 144, rx: 4.2, ry: 5.2 },
    { y: 190, count: 168, rx: 3.6, ry: 4.5 },
  ];

  const colorMap = makeCanvasTex(W, H, (ctx) => {
    ctx.save();
    ctx.scale(sx, sy);
    const w = LW;
    const h = LH;
    // Dark anodized strobe groove recess framed by satin-machined aluminum chamfer bands
    ctx.fillStyle = '#151920';
    ctx.fillRect(0, 0, w, h);

    // Upper & lower turned aluminum bevel edges
    const topBand = ctx.createLinearGradient(0, 0, 0, 38);
    topBand.addColorStop(0, '#cfd6e2');
    topBand.addColorStop(0.55, '#9ea8b8');
    topBand.addColorStop(1, '#58606e');
    ctx.fillStyle = topBand;
    ctx.fillRect(0, 0, w, 36);

    const botBand = ctx.createLinearGradient(0, h - 38, 0, h);
    botBand.addColorStop(0, '#505866');
    botBand.addColorStop(0.45, '#a8b2c2');
    botBand.addColorStop(1, '#dce2ec');
    ctx.fillStyle = botBand;
    ctx.fillRect(0, h - 36, w, 36);

    // Fine horizontal lathe turnings across entire skirt
    for (let y = 0; y < h; y += 2) {
      ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(0, y, w, 1);
    }

    // Crisp raised machined silver stroboscope dots
    for (const row of rows) {
      for (let i = 0; i < row.count; i++) {
        const x = ((i + 0.5) / row.count) * w;
        // Subtle recessed dark halo
        ctx.fillStyle = '#0c0f14';
        ctx.beginPath();
        ctx.ellipse(x, row.y + 1.5, row.rx + 1.5, row.ry + 1.5, 0, 0, Math.PI * 2);
        ctx.fill();
        // Machined metallic dot crown
        const dg = ctx.createLinearGradient(x, row.y - row.ry, x, row.y + row.ry);
        dg.addColorStop(0, '#eef3fa');
        dg.addColorStop(0.5, '#cbd4e2');
        dg.addColorStop(1, '#7c8798');
        ctx.fillStyle = dg;
        ctx.beginPath();
        ctx.ellipse(x, row.y, row.rx, row.ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }, { srgb: true, maxAniso });

  // Matching raised-emboss normal map for stroboscope dots so neon strobe prism & studio softboxes glint off each raised boss
  const normalMap = makeCanvasTex(W, H, (ctx) => {
    ctx.save();
    ctx.scale(sx, sy);
    const w = LW;
    const h = LH;
    ctx.fillStyle = 'rgb(128,128,255)';
    ctx.fillRect(0, 0, w, h);
    for (const row of rows) {
      for (let i = 0; i < row.count; i++) {
        const x = ((i + 0.5) / row.count) * w;
        // Left-to-right & top-to-bottom dome bevel normal approximation
        const grad = ctx.createRadialGradient(x - row.rx * 0.25, row.y - row.ry * 0.25, 0.5, x, row.y, row.ry * 1.2);
        grad.addColorStop(0, 'rgb(148,158,255)');
        grad.addColorStop(0.6, 'rgb(128,128,255)');
        grad.addColorStop(1, 'rgb(96,92,235)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(x, row.y, row.rx * 1.15, row.ry * 1.15, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }, { srgb: false, maxAniso });

  return { colorMap, normalMap };
}

/**
 * Generates high-DPI 2048x1024 brushed-metal top deck & silkscreen plate texture
 * with authentic Sony Clarendon wordmark, PS-X75 Biotracer legends, and pitch scale ticks.
 * Top deck plate spans world X in [-5.45 .. +6.55] (width 12.0), Z in [-4.05 .. +3.55] (depth 7.6).
 */
function drawDeckTopSilkscreen(ctx, w, h) {
  // Rich satin dark-gunmetal brushed Sony SBMC / anodized aluminum base
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0.0, '#2a2f39');
  grad.addColorStop(0.42, '#1f232c');
  grad.addColorStop(1.0, '#161920');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine directional horizontal brushed metal micro-streaks
  const rng = makeSeededRng(1979);
  for (let y = 0; y < h; y += 2) {
    const a = 0.014 + rng() * 0.022;
    ctx.fillStyle = rng() > 0.48 ? `rgba(255,255,255,${a.toFixed(3)})` : `rgba(0,0,0,${(a * 1.55).toFixed(3)})`;
    ctx.fillRect(0, y, w, 1.2);
  }

  // Subtle machined perimeter chamfer groove inlay
  ctx.strokeStyle = 'rgba(218,228,242,0.16)';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, w - 48, h - 48);
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 28, w - 56, h - 56);

  // Helper: map world (wx, wz) on deck top plate [-5.45..6.55] x [-4.05..3.55] -> texture (tx, ty)
  const mapX = (wx) => ((wx - (-5.45)) / 12.0) * w;
  const mapY = (wz) => ((wz - (-4.05)) / 7.6) * h;

  // Subtle recessed platter-well surround ring shadow
  const pcx = mapX(SONY_DECK_LAYOUT.platterX);
  const pcy = mapY(SONY_DECK_LAYOUT.platterZ);
  const wellR = (3.76 / 12.0) * w;
  const wellShadow = ctx.createRadialGradient(pcx, pcy, wellR * 0.90, pcx, pcy, wellR * 1.12);
  wellShadow.addColorStop(0.0, 'rgba(0,0,0,0.75)');
  wellShadow.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  wellShadow.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = wellShadow;
  ctx.beginPath();
  ctx.arc(pcx, pcy, wellR * 1.12, 0, Math.PI * 2);
  ctx.fill();

  // Official Yasuo Kuroki SONY Clarendon Vector Wordmark (top-left brushed-silver silkscreen, clear of platter well!)
  drawSonyLogo(ctx, mapX(-5.20), mapY(-3.44), 34, { finish: 'chrome', align: 'left' });

  ctx.fillStyle = 'rgba(224,232,244,0.86)';
  ctx.font = '700 15px "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('PS-X75 · DIRECT DRIVE', mapX(-5.20), mapY(-3.04));

  ctx.fillStyle = 'rgba(226,188,122,0.86)';
  ctx.font = '700 12px "JetBrains Mono", monospace';
  ctx.fillText('CRYSTAL LOCK · BIOTRACER', mapX(-5.20), mapY(-2.76));

  // Hairline technical divider under Sony badge (strictly inside top-left clear zone)
  ctx.fillStyle = 'rgba(220,230,244,0.28)';
  ctx.fillRect(mapX(-5.20), mapY(-2.58), 270, 1.5);

  // Quartz Lock indicator silkscreen beside front-left strobe housing
  ctx.fillStyle = 'rgba(225,233,245,0.84)';
  ctx.font = '700 14px "JetBrains Mono", monospace';
  ctx.fillText('CRYSTAL LOCK', mapX(-4.88), mapY(2.96));
  ctx.fillStyle = 'rgba(200,210,226,0.58)';
  ctx.font = '600 11px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('BSL MOTOR · MAGNEDISC SERVO', mapX(-4.88), mapY(3.22));

  // Biotracer gimbal dial silkscreen markings around right rear
  ctx.fillStyle = 'rgba(220,230,244,0.78)';
  ctx.font = '700 13px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('BIOTRACER', mapX(3.28), mapY(-3.45));
  ctx.font = '600 11px "Helvetica Neue", Arial, sans-serif';
  ctx.fillStyle = 'rgba(198,208,224,0.62)';
  ctx.fillText('LINEAR TORQUE SERVO GIMBAL', mapX(3.28), mapY(-3.24));

  ctx.fillStyle = 'rgba(218,228,242,0.78)';
  ctx.font = '700 11px "JetBrains Mono", monospace';
  ctx.fillText('STYLUS FORCE', mapX(5.46), mapY(-2.82));
  ctx.fillText('ANTI-SKATE', mapX(5.46), mapY(-1.72));

  // Precision Pitch Control Silkscreen Scale on right wing (aligned strictly with 3D pitch track at x=5.52, z=1.10)
  const ptx = mapX(5.52);
  const ptTop = mapY(-0.08);
  const ptBot = mapY(2.28);
  ctx.fillStyle = 'rgba(230,236,246,0.84)';
  ctx.font = '700 13px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('PITCH CONTROL', ptx, ptBot + 62);

  const tickCount = 21;
  for (let i = 0; i < tickCount; i++) {
    const t = i / (tickCount - 1);
    const ty = ptTop + t * (ptBot - ptTop);
    const isCenter = i === 10;
    const isMajor = i % 5 === 0;
    const len = isCenter ? 36 : isMajor ? 24 : 14;
    ctx.fillStyle = isCenter ? 'rgba(64,240,164,0.85)' : 'rgba(220,230,244,0.62)';
    ctx.fillRect(ptx - 42 - len, ty - 1, len, isCenter ? 2.6 : 1.5);
    ctx.fillRect(ptx + 42, ty - 1, len, isCenter ? 2.6 : 1.5);
  }
  ctx.font = '700 12px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(230,236,246,0.78)';
  ctx.textAlign = 'right';
  ctx.fillText('+10%', ptx - 84, ptTop + 4);
  ctx.fillStyle = 'rgba(64,240,164,0.92)';
  ctx.fillText('0', ptx - 84, (ptTop + ptBot) * 0.5 + 4);
  ctx.fillStyle = 'rgba(230,236,246,0.78)';
  ctx.fillText('-10%', ptx - 84, ptBot + 4);
}

/**
 * Draws crisp brushed-silver front sloped Sony PS-X75 control console silkscreen.
 * Spans world X in [-5.55 .. +6.65] (width 12.2), Z in [3.50 .. 4.54] (depth 1.04).
 * Zero overlap: labels sit cleanly in upper bevel (y=36), LED windows at y=84, tactile keycaps at y=166.
 */
function drawFrontConsoleSilkscreen(ctx, w, h) {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#b4bcc9');
  grad.addColorStop(0.18, '#939cab');
  grad.addColorStop(0.55, '#6e7786');
  grad.addColorStop(1.0, '#444c58');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine horizontal brushed anodized aluminum streaks
  const rng = makeSeededRng(2465);
  for (let y = 0; y < h; y += 2) {
    const a = 0.028 + rng() * 0.038;
    ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${a.toFixed(3)})` : `rgba(12,16,24,${a.toFixed(3)})`;
    ctx.fillRect(0, y, w, 1);
  }

  // Top specular chamfer line & bottom shadow bevel
  ctx.fillStyle = 'rgba(255,255,255,0.46)';
  ctx.fillRect(0, 0, w, 4);
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.fillRect(0, h - 5, w, 5);

  const mapX = (wx) => ((wx - (-5.55)) / 12.2) * w;

  // Subtle hairline recessed panel dividers separating POWER | SONY + VFD PEAK METER | TRANSPORT KEYS
  ctx.fillStyle = 'rgba(18,22,30,0.34)';
  ctx.fillRect(mapX(-4.26), 14, 2, h - 28);
  ctx.fillRect(mapX(-0.08), 14, 2, h - 28);

  // Engraved SONY wordmark + model legend left of integrated VFD peak-level meter (zero button collision!)
  drawSonyLogo(ctx, mapX(-4.04), 108, 28, { finish: 'obsidian', align: 'left' });
  ctx.fillStyle = '#141821';
  ctx.font = '700 13.5px "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('PS-X75 BIOTRACER', mapX(-4.04), 152);
  ctx.fillStyle = 'rgba(20,24,33,0.72)';
  ctx.font = '600 10.5px "JetBrains Mono", monospace';
  ctx.fillText('DIRECT DRIVE · STEREO', mapX(-4.04), 178);

  // Peak-level VFD strip dB scale legend cleanly above recessed meter aperture (x in [-2.68 .. -0.26])
  ctx.fillStyle = '#141820';
  ctx.font = '700 12px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('PEAK LEVEL', mapX(-2.68), 40);
  ctx.textAlign = 'center';
  ctx.font = '700 11px "JetBrains Mono", monospace';
  const dbLabels = [
    ['-24', -2.35],
    ['-12', -1.86],
    ['-6', -1.42],
    ['-3', -1.04],
    ['0', -0.72],
    ['+3', -0.44],
  ];
  for (const [lbl, lx] of dbLabels) {
    ctx.fillStyle = lbl.startsWith('+') ? '#8e1b14' : '#161b24';
    ctx.fillText(lbl, mapX(lx), 54);
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#141820';
  ctx.fillText('dB', mapX(-0.24), 40);

  // Button legend labels cleanly along upper bevel (y = 38) — strictly above recessed LED bars (y ~ 82) and keycaps (y ~ 166)!
  ctx.textAlign = 'center';
  ctx.font = '700 15.5px "JetBrains Mono", monospace';
  ctx.fillStyle = '#12161f';
  ctx.fillText('POWER', mapX(-4.88), 38);
  ctx.fillText('CRYSTAL', mapX(0.54), 38);
  ctx.fillText('33 RPM', mapX(1.62), 38);
  ctx.fillText('45 RPM', mapX(2.62), 38);
  ctx.fillText('REPEAT', mapX(3.62), 38);
  ctx.fillText('ARM CUE', mapX(4.70), 38);
  ctx.fillText('START / STOP', mapX(5.92), 38);
}

/**
 * Packs the full-resolution 2048x1280 top deck silkscreen and 2048x256 front console silkscreen
 * into a single 2048x1552 atlas (16px edge-bled gutter) so deckPlate + consoleFace share 1 draw call.
 */
function createDeckSilkscreenAtlas(maxAniso) {
  const W = 2048;
  const TOP_H = 1280;
  const GUTTER = 16;
  const CONSOLE_H = 256;
  const TOTAL_H = TOP_H + GUTTER + CONSOLE_H; // 1552

  const topCanvas = document.createElement('canvas');
  topCanvas.width = W;
  topCanvas.height = TOP_H;
  drawDeckTopSilkscreen(topCanvas.getContext('2d'), W, TOP_H);

  const consoleCanvas = document.createElement('canvas');
  consoleCanvas.width = W;
  consoleCanvas.height = CONSOLE_H;
  drawFrontConsoleSilkscreen(consoleCanvas.getContext('2d'), W, CONSOLE_H);

  const texture = makeCanvasTex(W, TOTAL_H, (ctx) => {
    ctx.drawImage(topCanvas, 0, 0);
    // 8px edge-duplicated bleed strips prevent mipmap seam bleeding across the atlas gutter
    ctx.drawImage(topCanvas, 0, TOP_H - 1, W, 1, 0, TOP_H, W, GUTTER * 0.5);
    ctx.drawImage(consoleCanvas, 0, 0, W, 1, 0, TOP_H + GUTTER * 0.5, W, GUTTER * 0.5);
    ctx.drawImage(consoleCanvas, 0, TOP_H + GUTTER);
  }, { srgb: true, maxAniso });

  return {
    texture,
    topUvTransform: [0, (GUTTER + CONSOLE_H) / TOTAL_H, 1, TOP_H / TOTAL_H],
    consoleUvTransform: [0, 0, 1, CONSOLE_H / TOTAL_H],
  };
}

/**
 * Generates dark architectural smoked-walnut & matte slate studio credenza bench textures
 * (eliminates outdoor basalt cobblestone look with authentic linear smoked-walnut woodgrain).
 */
function createStudioBenchTextures(maxAniso) {
  const albedo = makeCanvasTex(1024, 1024, (ctx, w, h) => {
    const rng = makeSeededRng(44100);
    const base = ctx.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0.0, '#181311');
    base.addColorStop(0.5, '#1e1714');
    base.addColorStop(1.0, '#14100e');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    // Long horizontal smoked walnut grain streaks & subtle cathedral pores
    for (let y = 0; y < h; y += 2) {
      const wave = Math.sin(y * 0.032) * 0.5 + Math.cos(y * 0.095) * 0.35;
      const lum = Math.max(0, Math.min(1, 0.5 + wave * 0.4 + (rng() - 0.5) * 0.25));
      const r = Math.round(18 + lum * 20);
      const g = Math.round(13 + lum * 14);
      const b = Math.round(11 + lum * 11);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, y, w, 2);
    }
    // Fine open-pore wood vessels
    for (let i = 0; i < 2400; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const len = 18 + rng() * 95;
      ctx.fillStyle = rng() > 0.35 ? 'rgba(6,4,3,0.34)' : 'rgba(68,48,36,0.12)';
      ctx.fillRect(x, y, len, 1.1);
    }
  }, { srgb: true, maxAniso, repeatX: 3, repeatY: 2 });

  const normalData = new Uint8Array(512 * 512 * 4);
  const rng = makeSeededRng(44101);
  for (let y = 0; y < 512; y++) {
    const rowWave = Math.cos(y * 0.09) * 0.35 + Math.sin(y * 0.27) * 0.25;
    for (let x = 0; x < 512; x++) {
      const idx = (y * 512 + x) * 4;
      const grain = (rng() - 0.5) * 0.14;
      const nx = Math.sin(x * 0.04 + y * 0.02) * 0.06 + grain * 0.4;
      const ny = rowWave * 0.22 + grain;
      const nz = Math.sqrt(Math.max(0.01, 1.0 - nx * nx - ny * ny));
      normalData[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;
    }
  }
  const normalMap = new THREE.DataTexture(normalData, 512, 512, THREE.RGBAFormat);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(3, 2);
  normalMap.anisotropy = Math.max(1, maxAniso);
  normalMap.needsUpdate = true;
  return { albedo, normalMap };
}

/**
 * Procedural radial/linear hairline brushed aluminum & SBMC satin plinth grain PBR maps.
 */
function createTurntableChassisPbrMaps(maxAniso, isSoft = false) {
  const alumSize = isSoft ? 512 : 2048;
  const plinthSize = isSoft ? 512 : 1024;

  const alumNormalData = new Uint8Array(alumSize * alumSize * 4);
  const alumRoughData = new Uint8Array(alumSize * alumSize * 4);
  const ac = alumSize * 0.5;
  let hs = 197901 | 0;
  for (let y = 0; y < alumSize; y++) {
    const dy = y - ac;
    for (let x = 0; x < alumSize; x++) {
      const dx = x - ac;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const ang = Math.atan2(dy, dx);
      // Radial lathe-turned hairline brushed aluminum mixed with linear grain
      const hairline = Math.sin(dist * 2.4 + Math.sin(ang * 12.0) * 0.4) * 0.22 + Math.cos(dist * 0.85) * 0.12;
      hs = (hs * 1664525 + 1013904223) | 0;
      const fine = (((hs >>> 8) & 0xffff) / 65535 - 0.5) * 0.10;
      const invR = dist > 0.001 ? 1.0 / dist : 0.0;
      const nx = (dx * invR) * (hairline + fine);
      const ny = (dy * invR) * (hairline + fine);
      const invL = 1.0 / Math.sqrt(nx * nx + ny * ny + 1.0);
      const idx = (y * alumSize + x) << 2;
      alumNormalData[idx] = ((nx * invL + 1.0) * 127.5 + 0.5) | 0;
      alumNormalData[idx + 1] = ((ny * invL + 1.0) * 127.5 + 0.5) | 0;
      alumNormalData[idx + 2] = ((invL + 1.0) * 127.5 + 0.5) | 0;
      alumNormalData[idx + 3] = 255;
      const rVal = Math.max(0, Math.min(255, Math.round((0.24 + 0.09 * Math.abs(hairline) + fine * 0.25) * 255)));
      alumRoughData[idx] = rVal;
      alumRoughData[idx + 1] = rVal;
      alumRoughData[idx + 2] = rVal;
      alumRoughData[idx + 3] = 255;
    }
  }
  const alumNormalMap = new THREE.DataTexture(alumNormalData, alumSize, alumSize, THREE.RGBAFormat);
  alumNormalMap.colorSpace = THREE.NoColorSpace;
  alumNormalMap.generateMipmaps = true;
  alumNormalMap.minFilter = THREE.LinearMipmapLinearFilter;
  alumNormalMap.magFilter = THREE.LinearFilter;
  alumNormalMap.wrapS = THREE.RepeatWrapping;
  alumNormalMap.wrapT = THREE.RepeatWrapping;
  alumNormalMap.anisotropy = Math.max(1, maxAniso);
  alumNormalMap.needsUpdate = true;

  const alumRoughMap = new THREE.DataTexture(alumRoughData, alumSize, alumSize, THREE.RGBAFormat);
  alumRoughMap.colorSpace = THREE.NoColorSpace;
  alumRoughMap.generateMipmaps = true;
  alumRoughMap.minFilter = THREE.LinearMipmapLinearFilter;
  alumRoughMap.magFilter = THREE.LinearFilter;
  alumRoughMap.wrapS = THREE.RepeatWrapping;
  alumRoughMap.wrapT = THREE.RepeatWrapping;
  alumRoughMap.anisotropy = Math.max(1, maxAniso);
  alumRoughMap.needsUpdate = true;

  // Sony Bulk Molding Compound (SBMC) satin mineral-composite grain map
  const plinthNormalData = new Uint8Array(plinthSize * plinthSize * 4);
  let ps = 750075 | 0;
  for (let i = 0; i < plinthSize * plinthSize; i++) {
    ps = (ps * 1664525 + 1013904223) | 0;
    const gx = (((ps >>> 8) & 0xffff) / 65535 - 0.5) * 0.34;
    ps = (ps * 1664525 + 1013904223) | 0;
    const gy = (((ps >>> 8) & 0xffff) / 65535 - 0.5) * 0.34;
    const invL = 1.0 / Math.sqrt(gx * gx + gy * gy + 1.0);
    const idx = i << 2;
    plinthNormalData[idx] = ((gx * invL + 1.0) * 127.5 + 0.5) | 0;
    plinthNormalData[idx + 1] = ((gy * invL + 1.0) * 127.5 + 0.5) | 0;
    plinthNormalData[idx + 2] = ((invL + 1.0) * 127.5 + 0.5) | 0;
    plinthNormalData[idx + 3] = 255;
  }
  const sbmcNormalMap = new THREE.DataTexture(plinthNormalData, plinthSize, plinthSize, THREE.RGBAFormat);
  sbmcNormalMap.colorSpace = THREE.NoColorSpace;
  sbmcNormalMap.generateMipmaps = true;
  sbmcNormalMap.minFilter = THREE.LinearMipmapLinearFilter;
  sbmcNormalMap.magFilter = THREE.LinearFilter;
  sbmcNormalMap.wrapS = THREE.RepeatWrapping;
  sbmcNormalMap.wrapT = THREE.RepeatWrapping;
  sbmcNormalMap.repeat.set(3, 3);
  sbmcNormalMap.anisotropy = Math.max(1, maxAniso);
  sbmcNormalMap.needsUpdate = true;

  return { alumNormalMap, alumRoughMap, sbmcNormalMap };
}

/**
 * Custom GLSL Radial Anisotropic Micro-Groove Vinyl Shader.
 * Produces authentic sweeping double-lobed hourglass studio light reflections across concentric
 * micro-grooves, distinct glossy track-gap bands, matte-paper center label shading (zero plastic sheen),
 * interactive drag groove highlight under the stylus, micro-cue target lamp pool, and Color Tray accent tinting.
 */
function createAnisotropicVinylMaterial({ colorMap, normalMap, roughnessMap }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      tColor: { value: colorMap },
      tNormal: { value: normalMap },
      tRough: { value: roughnessMap },
      uTime: { value: 0.0 },
      uEnergy: { value: 0.0 },
      uHigh: { value: 0.0 },
      uBass: { value: 0.0 },
      uPlatterCenter: { value: new THREE.Vector3(SONY_DECK_LAYOUT.platterX, SONY_DECK_LAYOUT.platterTopY, SONY_DECK_LAYOUT.platterZ) },
      uVinylRadius: { value: SONY_DECK_LAYOUT.vinylRadius },
      uLabelNormR: { value: SONY_DECK_LAYOUT.labelRadius / SONY_DECK_LAYOUT.vinylRadius },
      uStylusWorldPos: { value: new THREE.Vector3(0.75, SONY_DECK_LAYOUT.platterTopY, 2.0) },
      uStylusRadiusNorm: { value: 0.72 },
      uDragActive: { value: 0.0 },
      uCueLampIntensity: { value: 1.0 },
      uStrobePos: { value: new THREE.Vector3(SONY_DECK_LAYOUT.platterX - 3.24, 0.48, SONY_DECK_LAYOUT.platterZ + 1.72) },
      uStrobeIntensity: { value: 1.0 },
      uKeyIntensity: { value: 1.0 },
      uTintColor: { value: new THREE.Color(0xff9248) },
      uTintStrength: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangentX;
      varying vec3 vWorldTangentZ;
      void main() {
        vUv = uv;
        vLocalPos = position;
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
      uniform sampler2D tColor;
      uniform sampler2D tNormal;
      uniform sampler2D tRough;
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

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangentX;
      varying vec3 vWorldTangentZ;

      float anisoWard(vec3 N, vec3 T, vec3 B, vec3 V, vec3 L, float ax, float ay) {
        vec3 H = normalize(L + V);
        float NdotH = max(0.001, dot(N, H));
        float NdotL = max(0.0, dot(N, L));
        float NdotV = max(0.001, dot(N, V));
        if (NdotL <= 0.0) return 0.0;
        float HdotT = dot(H, T);
        float HdotB = dot(H, B);
        float exponent = -2.0 * ( (HdotT * HdotT) / (ax * ax) + (HdotB * HdotB) / (ay * ay) ) / (1.0 + NdotH);
        return exp(exponent) / (4.0 * 3.1415926 * ax * ay * sqrt(NdotL * NdotV));
      }

      void main() {
        vec3 albedo = texture2D(tColor, vUv).rgb;
        vec3 nMap = texture2D(tNormal, vUv).xyz * 2.0 - 1.0;
        float rough = texture2D(tRough, vUv).r;

        // Radial coordinate in local rotating disc space (strictly 1:1 locked to mesh!)
        vec2 centered = (vUv - 0.5) * 2.0;
        float rNorm = length(centered);
        float isVinyl = smoothstep(uLabelNormR - 0.008, uLabelNormR + 0.012, rNorm);
        float isLabel = 1.0 - isVinyl;

        // Subtle Color Tray accent tint on label gold/crimson border without muddying black vinyl
        if (uTintStrength > 0.001 && isLabel > 0.01) {
          float borderMask = smoothstep(uLabelNormR * 0.78, uLabelNormR * 0.98, rNorm);
          vec3 tintedLabel = mix(albedo, albedo * mix(vec3(1.0), uTintColor * 1.45, 0.55), uTintStrength * (0.28 + 0.52 * borderMask));
          albedo = mix(albedo, tintedLabel, isLabel);
        }

        // World-space perturbed normal using rotated disc tangent frame
        vec3 Nbase = normalize(vWorldNormal);
        vec3 N = normalize(Nbase + vWorldTangentX * (nMap.x * 0.52) - vWorldTangentZ * (nMap.y * 0.52));

        // True circular-groove radial anisotropy vectors in world space:
        // T_groove runs tangentially along the spiral grooves; B_radial runs radially across groove walls
        vec2 dir2 = rNorm > 0.001 ? centered / rNorm : vec2(1.0, 0.0);
        vec3 B_radial = normalize(vWorldTangentX * dir2.x - vWorldTangentZ * dir2.y);
        vec3 T_groove = normalize(cross(Nbase, B_radial));

        vec3 V = normalize(cameraPosition - vWorldPos);

        // Two overhead studio softboxes + cool architectural rim light
        vec3 L1 = normalize(vec3(-6.2, 11.5, 7.6) - vWorldPos);
        vec3 L2 = normalize(vec3(5.2, 12.0, -5.8) - vWorldPos);
        vec3 Lrim = normalize(vec3(10.5, 5.5, -7.8) - vWorldPos);

        vec3 C1 = vec3(1.00, 0.95, 0.88) * (1.28 * uKeyIntensity);
        vec3 C2 = vec3(0.90, 0.95, 1.00) * (1.10 * uKeyIntensity);
        vec3 Crim = mix(vec3(0.55, 0.78, 1.00), uTintColor * 1.15, uTintStrength * 0.65) * 0.72;

        // Diffuse lighting (warm matte cotton paper on center label, deep jet-black PVC on vinyl)
        float d1 = max(0.0, dot(N, L1));
        float d2 = max(0.0, dot(N, L2));
        float dRim = max(0.0, dot(N, Lrim));
        vec3 ambient = albedo * mix(vec3(0.24, 0.25, 0.28), vec3(0.32, 0.30, 0.29), isLabel);
        vec3 diffuse = albedo * (C1 * d1 * 0.62 + C2 * d2 * 0.38 + Crim * dRim * 0.18);

        // Sweeping double-lobed radial anisotropic hourglass specular across concentric vinyl micro-grooves!
        // Tight roughness along groove tangent (ax), broad brushed scatter radially across groove walls (ay)
        float trackBreakGlow = 1.0 - smoothstep(0.11, 0.25, rough);
        float ax = mix(0.055, 0.028, trackBreakGlow);
        float ay = mix(0.46, 0.16, trackBreakGlow);
        float shimmer = 1.0 + 0.06 * sin(rNorm * 240.0 + uTime * 3.0) * (0.25 + uHigh * 0.75 + uEnergy * 0.35);

        float spec1 = anisoWard(N, T_groove, B_radial, V, L1, ax, ay);
        float spec2 = anisoWard(N, T_groove, B_radial, V, L2, ax * 1.15, ay * 0.92);
        float specRim = anisoWard(N, T_groove, B_radial, V, Lrim, ax * 1.35, ay * 1.15);

        // Fresnel grazing reflection (Schlick, F0 = 0.045 for pressed PVC vinyl)
        float NdotV = max(0.0, dot(N, V));
        float fresnel = 0.045 + 0.955 * pow(max(1e-5, 1.0 - NdotV), 5.0);

        // Micro-groove radial sparkle modulation
        float grooveWave = 0.88 + 0.12 * sin(rNorm * 520.0);
        vec3 vinylSpec = (C1 * spec1 * 0.56 + C2 * spec2 * 0.44 + Crim * specRim * 0.32)
          * (0.45 + fresnel * 1.85) * grooveWave * shimmer;

        // Glossy silent track-divider highlight boost
        vinylSpec *= (1.0 + trackBreakGlow * 0.55);

        // Subtle soft satin sheen on paper label (zero glossy plastic!)
        vec3 H1 = normalize(L1 + V);
        float labelSpec = pow(max(1e-5, dot(N, H1)), 12.0) * 0.032;

        // Warm neon stroboscope amber spill grazing left outer vinyl rim
        vec3 toStrobe = uStrobePos - vWorldPos;
        float strobeDist = length(toStrobe);
        float strobeAtten = 1.0 / (1.0 + strobeDist * strobeDist * 0.85);
        vec3 strobeContrib = vec3(1.0, 0.34, 0.08) * strobeAtten * uStrobeIntensity * (0.14 + 0.45 * isVinyl * fresnel);

        // Warm micro-cue pinpoint target lamp illuminating the needle drop point on the grooves!
        vec3 toStylus = uStylusWorldPos - vWorldPos;
        float styDist = length(toStylus.xz);
        float cuePool = exp(-styDist * styDist * 4.8) * uCueLampIntensity * isVinyl;
        vec3 cueColor = mix(vec3(1.0, 0.72, 0.36), uTintColor * 1.25, uTintStrength * 0.45);
        vec3 cueLight = cueColor * cuePool * (0.28 + 0.14 * uBass + 0.22 * uDragActive);

        // Crisp concentric groove highlight ring directly under the diamond stylus when dragging across tracks!
        float ringDiff = abs(rNorm - uStylusRadiusNorm);
        float trackRing = exp(-(ringDiff * ringDiff) / 0.000085) * isVinyl * (0.18 + 0.82 * uDragActive);
        vec3 ringGlow = mix(vec3(1.0, 0.78, 0.42), uTintColor * 1.3, uTintStrength * 0.5) * trackRing * 0.65;

        // Subtle outer bevel rim highlight
        float outerRim = smoothstep(0.975, 0.996, rNorm) * 0.12 * fresnel;

        vec3 color = ambient + diffuse
          + vinylSpec * isVinyl
          + vec3(labelSpec) * isLabel
          + strobeContrib + cueLight + ringGlow + vec3(outerRim);

        gl_FragColor = vec4(max(vec3(0.0), color), 1.0);
      }
    `,
  });
}

/**
 * Flush-mounted vintage Sony Stereo L/R Peak-Level VFD/LED Strip (single CanvasTexture, 1 draw call).
 * Reacts tightly to stereo L/R audio with ballistic peak-hold caps and zero bounce.
 */
function createStereoVfdMeter(maxAniso) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAniso);

  const SEGMENTS = 24;
  const padX = 64;
  const barW = canvas.width - padX - 28;
  const segStep = barW / SEGMENTS;
  const segW = segStep - 7;
  const dbTicks = [
    { idx: 0, label: '-30' },
    { idx: 4, label: '-20' },
    { idx: 8, label: '-12' },
    { idx: 12, label: '-6' },
    { idx: 15, label: '-3' },
    { idx: 17, label: '0' },
    { idx: 20, label: '+3' },
    { idx: 23, label: '+6' },
  ];

  function renderLevels(leftNorm, rightNorm, peakL, peakR, tintHex = null, tintStrength = 0) {
    // Deep recessed dark-smoked VFD glass backing
    ctx.fillStyle = '#05080d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Fine phosphor vacuum-grid frame & vertical tick hairline
    ctx.strokeStyle = 'rgba(180,220,240,0.08)';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let y = 12; y < canvas.height - 8; y += 8) {
      ctx.fillRect(6, y, canvas.width - 12, 1);
    }

    // Channel L / R labels & dB center scale in crisp VFD phosphor cyan-white
    ctx.fillStyle = 'rgba(196,228,246,0.92)';
    ctx.font = '700 40px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('L', 32, 68);
    ctx.fillText('R', 32, 190);

    ctx.font = '600 22px "JetBrains Mono", monospace';
    for (const tick of dbTicks) {
      const tx = padX + tick.idx * segStep + segW * 0.5;
      ctx.fillStyle = tick.idx >= 20 ? 'rgba(255,92,80,0.88)' : (tick.idx >= 17 ? 'rgba(255,198,96,0.88)' : 'rgba(168,214,232,0.72)');
      ctx.fillText(tick.label, tx, 129);
    }

    const drawRow = (y, level, peak) => {
      const litCount = Math.round(Math.max(0, Math.min(1, level)) * SEGMENTS);
      const peakIdx = peak > 0.025 ? Math.min(SEGMENTS - 1, Math.floor(peak * SEGMENTS)) : -1;

      for (let i = 0; i < SEGMENTS; i++) {
        const x = padX + i * segStep;
        const isLit = i < litCount;
        const isPeak = i === peakIdx;

        // Authentic Sony ES VFD color zones: emerald-cyan (-30..-3dB), warm amber (0dB), crimson (+3..+6dB)
        let onColor = '#28f0a4';
        let offColor = '#0c1f1c';
        if (i >= 20) {
          onColor = '#ff3d32';
          offColor = '#281012';
        } else if (i >= 16) {
          onColor = '#ffb432';
          offColor = '#241b0c';
        } else if (tintHex && tintStrength > 0.25) {
          onColor = tintHex;
        }

        ctx.fillStyle = (isLit || isPeak) ? onColor : offColor;
        ctx.fillRect(x, y, segW, 56);

        if (isLit || isPeak) {
          // Crisp bright VFD anode core highlight + subtle scanline sheen
          ctx.fillStyle = 'rgba(255,255,255,0.40)';
          ctx.fillRect(x + 3, y + 7, segW - 6, 12);
          ctx.fillStyle = 'rgba(255,255,255,0.16)';
          ctx.fillRect(x + 3, y + 36, segW - 6, 6);
        }
      }
    };

    drawRow(40, leftNorm, peakL);
    drawRow(162, rightNorm, peakR);
    tex.needsUpdate = true;
  }

  renderLevels(0, 0, 0, 0);
  return { texture: tex, renderLevels };
}

/**
 * Generates radial contact-shadow alpha texture so the turntable plinth and 4 isolator feet
 * sit physically grounded on the studio bench with soft ambient occlusion.
 */
function createContactShadowTexture() {
  return makeCanvasTex(512, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    // Broad soft rectangular plinth shadow
    const g = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.14, w * 0.5, h * 0.5, w * 0.49);
    g.addColorStop(0.0, 'rgba(0,0,0,0.88)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.58)');
    g.addColorStop(0.82, 'rgba(0,0,0,0.18)');
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Extra deep shadow pools under the 4 isolator foot corners
    const corners = [[0.18, 0.20], [0.82, 0.20], [0.18, 0.80], [0.82, 0.80]];
    for (const [cxn, cyn] of corners) {
      const fg = ctx.createRadialGradient(w * cxn, h * cyn, 2, w * cxn, h * cyn, w * 0.11);
      fg.addColorStop(0.0, 'rgba(0,0,0,0.92)');
      fg.addColorStop(0.6, 'rgba(0,0,0,0.35)');
      fg.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(w * cxn, h * cyn, w * 0.11, 0, Math.PI * 2);
      ctx.fill();
    }
  }, { srgb: false, maxAniso: 2 });
}

/**
 * Generates a calibrated tracking-force dial texture (0.0 .. 3.0g) wrapped around the chrome ring.
 */
function createTrackingDialTexture(maxAniso) {
  return makeCanvasTex(512, 64, (ctx, w, h) => {
    ctx.fillStyle = '#181c24';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d4dbe6';
    ctx.fillRect(0, 0, w, 5);
    ctx.fillRect(0, h - 5, w, 5);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 30; i++) {
      const x = (i / 30) * w;
      const isMajor = i % 5 === 0;
      ctx.fillStyle = isMajor ? '#f0f4fa' : 'rgba(220,230,245,0.55)';
      ctx.fillRect(x, 6, isMajor ? 2.5 : 1.2, isMajor ? 16 : 9);
      if (isMajor) {
        ctx.font = '700 18px "JetBrains Mono", monospace';
        ctx.fillText((i / 10).toFixed(1), x, 40);
      }
    }
  }, { srgb: true, maxAniso });
}

// ============================================================================
// PROCEDURAL GEOMETRY HELPERS (BEVELED PLINTH, RECESSED WELL, LATHE PROFILES)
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

/**
 * Builds the top deck plate with an authentic circular recessed platter well cutout
 * and planar UVs aligned to [-width/2 .. +width/2] x [-depth/2 .. +depth/2].
 */
function createRecessedDeckPlateGeometry(width, depth, holeLocalX, holeLocalZ, holeRadius) {
  const shape = createRoundedRectShape(width, depth, 0.24);
  const hole = new THREE.Path();
  // Shape Y maps to -Z after rotateX(-PI/2), so hole Y = -holeLocalZ
  hole.absarc(holeLocalX, -holeLocalZ, holeRadius, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.045,
    bevelSegments: 3,
    curveSegments: 64,
  });
  geo.rotateX(-Math.PI * 0.5);

  // Normalize planar top-down UVs strictly onto [0..1] x [0..1] for silkscreen alignment
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const pz = pos.getZ(i);
    uv.setXY(i, (px + width * 0.5) / width, 1.0 - (pz + depth * 0.5) / depth);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a precision planar-UV circular top disc so 1024x1024 vinyl + center label texture
 * maps 1:1 without polar distortion or drift at ANY camera angle or aspect ratio.
 */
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
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// MAIN SCENE BUILDER: SONY PS-X75 / PS-X70 BIOTRACER STUDIO TURNTABLE
// ============================================================================
export function buildSonyTurntableScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  const renderer = options.renderer || null;
  const isSoft = Boolean(options.isSoftwareGl);
  const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4) : 4;

  // Dedicated high-contrast Studio Softbox PMREM environment for authentic metallic & vinyl reflections
  const studioEnvRT = renderer ? track(createTurntableStudioEnvironment(renderer)) : null;
  scene.background = new THREE.Color(0x07080c);
  scene.fog = new THREE.FogExp2(0x07080c, 0.016);
  scene.environment = studioEnvRT ? studioEnvRT.texture : library.envRT.texture;

  // ---- MOODY DARK ARCHITECTURAL STUDIO LISTENING BENCH ----
  const benchGroup = new THREE.Group();
  scene.add(benchGroup);

  const benchTex = createStudioBenchTextures(maxAniso);
  track(benchTex.albedo);
  track(benchTex.normalMap);

  const benchTopMat = track(new THREE.MeshPhysicalMaterial({
    map: benchTex.albedo,
    color: 0xffffff,
    roughness: 0.54,
    metalness: 0.06,
    clearcoat: 0.20,
    clearcoatRoughness: 0.42,
    normalMap: benchTex.normalMap,
    normalScale: new THREE.Vector2(0.16, 0.16),
    envMapIntensity: 0.72,
  }));
  const benchGeo = track(new THREE.BoxGeometry(58, 0.85, 28));
  const benchSlab = new THREE.Mesh(benchGeo, benchTopMat);
  benchSlab.position.set(0.5, -1.46, 0.8);
  benchGroup.add(benchSlab);

  // Subtle brushed bronze/gunmetal front lip trim on the studio credenza
  const benchTrimMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x3b3532,
    roughness: 0.34,
    metalness: 0.82,
    ...(library.brushedMetal?.normalMap ? { normalMap: library.brushedMetal.normalMap } : {}),
    normalScale: new THREE.Vector2(0.18, 0.18),
    envMapIntensity: 0.9,
  }));
  const benchTrimGeo = track(new THREE.BoxGeometry(58, 0.11, 0.16));
  const benchTrim = new THREE.Mesh(benchTrimGeo, benchTrimMat);
  benchTrim.position.set(0.5, -1.07, 14.84);
  benchGroup.add(benchTrim);

  // Architectural dark walnut acoustic wall slats + matte felt backing behind bench
  const backFeltGeo = track(new THREE.PlaneGeometry(66, 22));
  const backFeltMat = track(new THREE.MeshStandardMaterial({
    color: 0x0b0c10,
    roughness: 0.96,
    metalness: 0.02,
    envMapIntensity: 0.15,
  }));
  const backFelt = new THREE.Mesh(backFeltGeo, backFeltMat);
  backFelt.position.set(0.5, 6.2, -10.8);
  benchGroup.add(backFelt);

  const slatGeo = track(new THREE.BoxGeometry(0.46, 18, 0.36));
  const slatMat = track(new THREE.MeshStandardMaterial({
    color: 0x201712,
    roughness: 0.62,
    metalness: 0.08,
    envMapIntensity: 0.35,
  }));
  const slatCount = 46;
  const slats = new THREE.InstancedMesh(slatGeo, slatMat, slatCount);
  const _mat4 = new THREE.Matrix4();
  for (let i = 0; i < slatCount; i++) {
    _mat4.makeTranslation((i - (slatCount - 1) * 0.5) * 1.02 + 0.5, 6.5, -10.45);
    slats.setMatrixAt(i, _mat4);
  }
  slats.instanceMatrix.needsUpdate = true;
  slats.computeBoundingSphere();
  benchGroup.add(slats);

  // Grounding contact shadow texture composited directly onto benchSlab inside deckHardwareMat (0 extra draw calls)
  const contactShadowTex = track(createContactShadowTexture());

  // ============================================================================
  // SHARED PBR HARDWARE MATERIALS (ZERO FLAT PLASTIC!)
  // ============================================================================
  const chassisPbr = createTurntableChassisPbrMaps(maxAniso, isSoft);
  track(chassisPbr.alumNormalMap);
  track(chassisPbr.alumRoughMap);
  track(chassisPbr.sbmcNormalMap);

  const brushedNormal = chassisPbr.alumNormalMap || library.brushedMetal?.normalMap || null;
  const brushedRough = chassisPbr.alumRoughMap || library.brushedMetal?.roughnessMap || null;
  const microNormal = chassisPbr.sbmcNormalMap || library.basalt?.normalMap || null;

  const sbmcPlinthMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x1b1f27,
    roughness: 0.44,
    metalness: 0.36,
    clearcoat: 0.26,
    clearcoatRoughness: 0.40,
    normalMap: microNormal,
    normalScale: new THREE.Vector2(0.08, 0.08),
    envMapIntensity: 1.05,
  }));

  const satinAluminumMat = track(new THREE.MeshPhysicalMaterial({
    color: 0xc2cad6,
    roughness: 0.28,
    metalness: 0.92,
    anisotropy: 0.84,
    normalMap: brushedNormal,
    roughnessMap: brushedRough,
    normalScale: new THREE.Vector2(0.22, 0.22),
    envMapIntensity: 1.12,
  }));

  const gunmetalAnodizedMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x262c36,
    roughness: 0.32,
    metalness: 0.82,
    anisotropy: 0.60,
    ...(brushedNormal ? { normalMap: brushedNormal } : {}),
    normalScale: new THREE.Vector2(0.16, 0.16),
    envMapIntensity: 1.04,
  }));

  const mirrorChromeMat = track(new THREE.MeshPhysicalMaterial({
    color: 0xe2e8f2,
    roughness: 0.15,
    metalness: 0.94,
    clearcoat: 0.22,
    clearcoatRoughness: 0.14,
    envMapIntensity: 0.90,
  }));

  const neopreneRubberMat = track(new THREE.MeshStandardMaterial({
    color: 0x111317,
    roughness: 0.86,
    metalness: 0.04,
    ...(microNormal ? { normalMap: microNormal } : {}),
    normalScale: new THREE.Vector2(0.10, 0.10),
    envMapIntensity: 0.35,
  }));

  const goldCartridgeMat = track(new THREE.MeshPhysicalMaterial({
    color: 0xd9aa52,
    roughness: 0.20,
    metalness: 0.94,
    clearcoat: 0.35,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.45,
  }));

  // ============================================================================
  // SONY PS-X75 / PS-X70 BIOTRACER CHASSIS & DECK GROUP
  // ============================================================================
  const deckGroup = new THREE.Group();
  scene.add(deckGroup);

  const DECK_CENTER_X = 0.55;
  const DECK_CENTER_Z = -0.25;

  // 1. Main Chamfered Heavy Sony SBMC Plinth Cabinet (beveled ExtrudeGeometry)
  const plinthShape = createRoundedRectShape(12.25, 8.65, 0.32);
  const plinthGeo = track(new THREE.ExtrudeGeometry(plinthShape, {
    depth: 0.66,
    bevelEnabled: true,
    bevelThickness: 0.085,
    bevelSize: 0.085,
    bevelSegments: 4,
    curveSegments: 24,
  }));
  plinthGeo.rotateX(-Math.PI * 0.5);
  const plinthCabinet = new THREE.Mesh(plinthGeo, sbmcPlinthMat);
  plinthCabinet.position.set(DECK_CENTER_X, -0.72, 0.05);
  deckGroup.add(plinthCabinet);

  // Chamfered brushed-aluminum mid-chassis wraparound belt trim (signature Sony ES/PS-X visual accent)
  const trimBandShape = createRoundedRectShape(12.36, 8.76, 0.34);
  const trimBandGeo = track(new THREE.ExtrudeGeometry(trimBandShape, {
    depth: 0.095,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
    curveSegments: 24,
  }));
  trimBandGeo.rotateX(-Math.PI * 0.5);
  const trimBand = new THREE.Mesh(trimBandGeo, satinAluminumMat);
  trimBand.position.set(DECK_CENTER_X, -0.09, 0.05);
  deckGroup.add(trimBand);

  // 2. Top Anodized Deck Plate with TRUE Recessed Circular Platter Well Cutout + Silkscreen (shares atlas with front console)
  const deckSilkscreen = createDeckSilkscreenAtlas(maxAniso);
  track(deckSilkscreen.texture);
  const deckTopMat = track(new THREE.MeshPhysicalMaterial({
    map: deckSilkscreen.texture,
    color: 0xffffff,
    roughness: 0.32,
    metalness: 0.74,
    anisotropy: 0.65,
    ...(brushedNormal ? { normalMap: brushedNormal } : {}),
    normalScale: new THREE.Vector2(0.12, 0.12),
    envMapIntensity: 1.15,
  }));
  const deckPlateGeo = track(createRecessedDeckPlateGeometry(
    12.0,
    7.6,
    SONY_DECK_LAYOUT.platterX - DECK_CENTER_X,
    SONY_DECK_LAYOUT.platterZ - DECK_CENTER_Z,
    3.78
  ));
  const deckPlate = new THREE.Mesh(deckPlateGeo, deckTopMat);
  deckPlate.position.set(DECK_CENTER_X, 0.01, DECK_CENTER_Z);
  deckGroup.add(deckPlate);

  // Dark cast-metal platter well floor & circular stepped motor housing underneath platter
  const wellFloorGeo = track(new THREE.CylinderGeometry(3.84, 3.84, 0.08, 64));
  const wellFloor = new THREE.Mesh(wellFloorGeo, neopreneRubberMat);
  wellFloor.position.set(SONY_DECK_LAYOUT.platterX, 0.02, SONY_DECK_LAYOUT.platterZ);
  deckGroup.add(wellFloor);

  // Machined inner well trim collar ring
  const wellRimGeo = track(new THREE.TorusGeometry(3.80, 0.045, 16, 72));
  const wellRim = new THREE.Mesh(wellRimGeo, gunmetalAnodizedMat);
  wellRim.rotation.x = Math.PI * 0.5;
  wellRim.position.set(SONY_DECK_LAYOUT.platterX, 0.185, SONY_DECK_LAYOUT.platterZ);
  deckGroup.add(wellRim);

  // 3. Signature Sony PS-X75 Sloped Front Brushed-Aluminum Feather-Touch Control Console Bar
  const consoleTopMat = track(new THREE.MeshPhysicalMaterial({
    map: deckSilkscreen.texture,
    color: 0xffffff,
    roughness: 0.30,
    metalness: 0.84,
    anisotropy: 0.78,
    ...(brushedNormal ? { normalMap: brushedNormal } : {}),
    normalScale: new THREE.Vector2(0.12, 0.12),
    envMapIntensity: 1.12,
  }));
  const consoleBarGeo = track(new THREE.BoxGeometry(12.20, 0.18, 1.04));
  const consoleBar = new THREE.Mesh(consoleBarGeo, satinAluminumMat);
  consoleBar.position.set(DECK_CENTER_X, 0.035, 4.02);
  consoleBar.rotation.x = 0.14; // Subtle ergonomic front slant toward listener
  deckGroup.add(consoleBar);

  const consoleFaceGeo = track(new THREE.PlaneGeometry(12.20, 1.04));
  consoleFaceGeo.rotateX(-Math.PI * 0.5);
  const consoleFace = new THREE.Mesh(consoleFaceGeo, consoleTopMat);
  const consoleTilt = 0.14;
  consoleFace.position.set(
    DECK_CENTER_X,
    0.035 + 0.0915 * Math.cos(consoleTilt),
    4.02 + 0.0915 * Math.sin(consoleTilt)
  );
  consoleFace.rotation.x = consoleTilt;
  deckGroup.add(consoleFace);

  // Flush-Mounted Recessed Vintage Sony Stereo L/R Peak-Level VFD/LED Strip along front console edge
  const vfdMeter = createStereoVfdMeter(maxAniso);
  track(vfdMeter.texture);
  const vfdGroup = new THREE.Group();
  vfdGroup.position.set(-1.47, 0.105, 4.13);
  vfdGroup.rotation.x = 0.14;
  deckGroup.add(vfdGroup);

  const vfdFrameGeo = track(new THREE.BoxGeometry(2.58, 0.06, 0.56));
  const vfdFrame = new THREE.Mesh(vfdFrameGeo, gunmetalAnodizedMat);
  vfdFrame.position.y = -0.01;
  vfdGroup.add(vfdFrame);

  const vfdScreenGeo = track(new THREE.PlaneGeometry(2.44, 0.44));
  vfdScreenGeo.rotateX(-Math.PI * 0.5);
  const vfdScreenMat = track(new THREE.MeshStandardMaterial({
    map: vfdMeter.texture,
    emissiveMap: vfdMeter.texture,
    emissive: 0xffffff,
    emissiveIntensity: 1.55,
    roughness: 0.12,
    metalness: 0.15,
    envMapIntensity: 0.95,
  }));
  const vfdScreen = new THREE.Mesh(vfdScreenGeo, vfdScreenMat);
  vfdScreen.position.y = 0.024;
  vfdGroup.add(vfdScreen);

  // 4. Four Vibration-Damped Machined Isolator Feet (LatheGeometry + InstancedMesh)
  const footProfile = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.62, 0.0),
    new THREE.Vector2(0.64, 0.05),
    new THREE.Vector2(0.58, 0.14),
    new THREE.Vector2(0.62, 0.18),
    new THREE.Vector2(0.62, 0.26),
    new THREE.Vector2(0.52, 0.30),
    new THREE.Vector2(0.52, 0.36),
    new THREE.Vector2(0.01, 0.36),
  ];
  const footGeo = track(new THREE.LatheGeometry(footProfile, 32));
  const feet = new THREE.InstancedMesh(footGeo, gunmetalAnodizedMat, 4);
  const footRingGeo = track(new THREE.TorusGeometry(0.60, 0.032, 12, 32));
  const footRings = new THREE.InstancedMesh(footRingGeo, satinAluminumMat, 4);
  const footPositions = [
    [-4.65, -1.03, -3.50],
    [5.75, -1.03, -3.50],
    [-4.65, -1.03, 3.60],
    [5.75, -1.03, 3.60],
  ];
  const _rotX90 = new THREE.Matrix4().makeRotationX(Math.PI * 0.5);
  const _tmpM = new THREE.Matrix4();
  footPositions.forEach(([fx, fy, fz], idx) => {
    _mat4.makeTranslation(fx, fy, fz);
    feet.setMatrixAt(idx, _mat4);
    _tmpM.makeTranslation(fx, fy + 0.21, fz).multiply(_rotX90);
    footRings.setMatrixAt(idx, _tmpM);
  });
  feet.instanceMatrix.needsUpdate = true;
  footRings.instanceMatrix.needsUpdate = true;
  feet.computeBoundingSphere();
  footRings.computeBoundingSphere();
  deckGroup.add(feet, footRings);

  // 5. Rear Hinged Dustcover Brackets (InstancedMesh: satin chrome + dark pivot blocks)
  const hingeGeo = track(new THREE.BoxGeometry(0.88, 0.26, 0.36));
  const hingeCapGeo = track(new THREE.CylinderGeometry(0.11, 0.11, 0.88, 16));
  hingeCapGeo.rotateZ(Math.PI * 0.5);
  const hingeBlocks = new THREE.InstancedMesh(hingeGeo, gunmetalAnodizedMat, 2);
  const hingeCaps = new THREE.InstancedMesh(hingeCapGeo, satinAluminumMat, 2);
  [-3.45, 4.55].forEach((hx, idx) => {
    _mat4.makeTranslation(hx, 0.16, -4.18);
    hingeBlocks.setMatrixAt(idx, _mat4);
    _mat4.makeTranslation(hx, 0.29, -4.18);
    hingeCaps.setMatrixAt(idx, _mat4);
  });
  hingeBlocks.instanceMatrix.needsUpdate = true;
  hingeCaps.instanceMatrix.needsUpdate = true;
  hingeBlocks.computeBoundingSphere();
  hingeCaps.computeBoundingSphere();
  deckGroup.add(hingeBlocks, hingeCaps);

  // 6. Precision Recessed Chassis Hex Fasteners (InstancedMesh)
  const screwGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 0.035, 12));
  const screwCoords = [
    [-5.20, 0.195, -3.80], [6.30, 0.195, -3.80],
    [-5.20, 0.195, 3.30], [6.30, 0.195, 3.30],
    [2.32, 0.195, -2.92], [4.24, 0.195, -2.92],
    [2.32, 0.195, -1.00], [4.24, 0.195, -1.00],
  ];
  const screws = new THREE.InstancedMesh(screwGeo, satinAluminumMat, screwCoords.length);
  screwCoords.forEach(([sx, sy, sz], i) => {
    _mat4.makeTranslation(sx, sy, sz);
    screws.setMatrixAt(i, _mat4);
  });
  screws.instanceMatrix.needsUpdate = true;
  screws.computeBoundingSphere();
  deckGroup.add(screws);

  // ============================================================================
  // 32CM DIE-CAST PLATTER, RUBBER MAT, UV-LOCKED VINYL LP & CHROME SPINDLE
  // ============================================================================
  const platterGroup = new THREE.Group();
  platterGroup.position.set(SONY_DECK_LAYOUT.platterX, 0.08, SONY_DECK_LAYOUT.platterZ);
  deckGroup.add(platterGroup);

  const { colorMap: strobeColor, normalMap: strobeNormal } = createStrobeRimPBR(maxAniso, isSoft);
  track(strobeColor);
  track(strobeNormal);

  // Beveled die-cast aluminum platter skirt (outer sloped stroboscope rim)
  const platterSkirtGeo = track(new THREE.CylinderGeometry(3.52, 3.72, 0.34, 112, 1, true));
  const platterSkirtMat = track(new THREE.MeshPhysicalMaterial({
    map: strobeColor,
    normalMap: strobeNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.28,
    metalness: 0.88,
    anisotropy: 0.55,
    envMapIntensity: 1.08,
  }));
  const platterSkirt = new THREE.Mesh(platterSkirtGeo, platterSkirtMat);
  platterSkirt.position.y = 0.19;
  platterGroup.add(platterSkirt);

  // Upper machined satin-aluminum chamfer lip around platter top edge
  const platterCrownGeo = track(new THREE.TorusGeometry(3.51, 0.036, 16, 96));
  const platterCrown = new THREE.Mesh(platterCrownGeo, satinAluminumMat);
  platterCrown.rotation.x = Math.PI * 0.5;
  platterCrown.position.y = 0.36;
  platterGroup.add(platterCrown);

  // Ribbed anti-static neoprene rubber platter mat (LatheGeometry with concentric traction ribs)
  const matProfile = [
    new THREE.Vector2(0.08, 0.35),
    new THREE.Vector2(1.20, 0.35),
    new THREE.Vector2(1.24, 0.415),
    new THREE.Vector2(1.90, 0.415),
    new THREE.Vector2(1.94, 0.395),
    new THREE.Vector2(2.02, 0.418),
    new THREE.Vector2(2.86, 0.418),
    new THREE.Vector2(2.90, 0.396),
    new THREE.Vector2(2.98, 0.420),
    new THREE.Vector2(3.45, 0.420),
    new THREE.Vector2(3.49, 0.365),
    new THREE.Vector2(3.49, 0.34),
  ];
  const rubberMatGeo = track(new THREE.LatheGeometry(matProfile, 96));
  const rubberMatMesh = new THREE.Mesh(rubberMatGeo, neopreneRubberMat);
  platterGroup.add(rubberMatMesh);

  // 180g Heavyweight 12" Black Vinyl LP Disc with 1024x1024 UV-locked center label + micro-groove PBR triad
  const { colorMap: vinylColor, normalMap: vinylNormal, roughnessMap: vinylRough } = createVinylPBRTriad(maxAniso, isSoft);
  track(vinylColor);
  track(vinylNormal);
  track(vinylRough);

  const vinylRimGeo = track(new THREE.CylinderGeometry(SONY_DECK_LAYOUT.vinylRadius, SONY_DECK_LAYOUT.vinylRadius + 0.015, 0.056, 112, 1, true));
  const vinylRimMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x0b0c10,
    roughness: 0.24,
    metalness: 0.12,
    clearcoat: 0.5,
    envMapIntensity: 1.2,
  }));
  const vinylRim = new THREE.Mesh(vinylRimGeo, vinylRimMat);
  vinylRim.position.y = 0.448;
  platterGroup.add(vinylRim);

  // Planar-UV top face of the vinyl LP with custom GLSL radial anisotropic micro-groove shader!
  // Center label text is physically baked into 1024x1024 UV space (ZERO drift at ANY aspect ratio!)
  const vinylTopGeo = track(createPlanarDiscGeometry(SONY_DECK_LAYOUT.vinylRadius, 128));
  const vinylTopMat = track(createAnisotropicVinylMaterial({
    colorMap: vinylColor,
    normalMap: vinylNormal,
    roughnessMap: vinylRough,
  }));
  const vinylTop = new THREE.Mesh(vinylTopGeo, vinylTopMat);
  vinylTop.position.y = 0.477;
  platterGroup.add(vinylTop);

  // Machined tapered chrome center spindle + recessed collar washer (strictly coaxial at local (0, y, 0))
  const spindleProfile = [
    new THREE.Vector2(0.001, 0.475),
    new THREE.Vector2(0.145, 0.475),
    new THREE.Vector2(0.145, 0.495),
    new THREE.Vector2(0.088, 0.505),
    new THREE.Vector2(0.085, 0.76),
    new THREE.Vector2(0.062, 0.84),
    new THREE.Vector2(0.001, 0.86),
  ];
  const spindleGeo = track(new THREE.LatheGeometry(spindleProfile, 28));
  const spindle = new THREE.Mesh(spindleGeo, mirrorChromeMat);
  platterGroup.add(spindle);

  // ============================================================================
  // ILLUMINATED NEON STROBOSCOPE PRISM TURRET (FRONT-LEFT OF PLATTER RIM)
  // ============================================================================
  const strobeGroup = new THREE.Group();
  strobeGroup.position.set(SONY_DECK_LAYOUT.platterX - 3.68, 0.18, SONY_DECK_LAYOUT.platterZ + 2.02);
  strobeGroup.rotation.y = 0.50;
  deckGroup.add(strobeGroup);

  // Hooded cast-metal Sony stroboscope prism housing
  const hoodShape = createRoundedRectShape(0.68, 0.86, 0.10);
  const hoodGeo = track(new THREE.ExtrudeGeometry(hoodShape, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 3,
  }));
  hoodGeo.rotateX(-Math.PI * 0.5);
  const strobeHood = new THREE.Mesh(hoodGeo, gunmetalAnodizedMat);
  strobeGroup.add(strobeHood);

  // Sculpted two-tier dark-anodized cap with recessed brushed-aluminum prism trim collar on strobe turret
  const strobeCapGeo = track(new THREE.BoxGeometry(0.58, 0.036, 0.66));
  const strobeCap = new THREE.Mesh(strobeCapGeo, satinAluminumMat);
  strobeCap.position.set(0, 0.39, -0.02);
  strobeGroup.add(strobeCap);

  const strobeInsetGeo = track(new THREE.BoxGeometry(0.46, 0.032, 0.54));
  const strobeInset = new THREE.Mesh(strobeInsetGeo, sbmcPlinthMat);
  strobeInset.position.set(0, 0.408, -0.02);
  strobeGroup.add(strobeInset);

  // Glowing neon orange-red prism window facing platter stroboscope dots
  const strobeLensGeo = track(new THREE.BoxGeometry(0.32, 0.17, 0.08));
  const strobeLensMat = track(new THREE.MeshStandardMaterial({
    color: 0xff5a18,
    emissive: 0xff460e,
    emissiveIntensity: 1.75,
    roughness: 0.14,
    metalness: 0.05,
  }));
  const strobeLens = new THREE.Mesh(strobeLensGeo, strobeLensMat);
  strobeLens.position.set(0.30, 0.17, -0.14);
  strobeLens.rotation.y = Math.PI * 0.5;
  strobeGroup.add(strobeLens);

  // Local warm neon point light grazing the passing aluminum strobe dots
  const strobeLight = new THREE.PointLight(0xff5216, 2.2, 4.4, 2.0);
  strobeLight.position.set(SONY_DECK_LAYOUT.platterX - 3.24, 0.36, SONY_DECK_LAYOUT.platterZ + 1.72);
  deckGroup.add(strobeLight);

  // ============================================================================
  // INTERACTIVE SONY PS-X75 FRONT CONSOLE BUTTONS, LEDS & PITCH FADER
  // ============================================================================
  const interactiveMeshes = [];
  const deckButtonRefs = {};

  const switchSpecs = [
    { id: 'power', x: -4.88, width: 0.64, ledHex: 0xff3b28, initialOn: true },
    { id: 'quartz', x: 0.54, width: 0.74, ledHex: 0x20f494, initialOn: true },
    { id: 'speed33', x: 1.62, width: 0.72, ledHex: 0x20f494, initialOn: true },
    { id: 'speed45', x: 2.62, width: 0.72, ledHex: 0xff9828, initialOn: false },
    { id: 'repeat', x: 3.62, width: 0.72, ledHex: 0xffaa30, initialOn: false },
    { id: 'cue', x: 4.70, width: 0.82, ledHex: 0x38d8ff, initialOn: false },
    { id: 'startStop', x: 5.92, width: 1.04, ledHex: 0xff7e24, initialOn: true },
  ];

  // Single InstancedMesh for all 7 recessed switch bezels (merged into deckHardware below)
  const unitBezelGeo = track(new THREE.BoxGeometry(1.0, 0.048, 0.40));
  const switchBezels = new THREE.InstancedMesh(unitBezelGeo, neopreneRubberMat, switchSpecs.length);
  const _swRotX = new THREE.Matrix4().makeRotationX(0.14);
  const _swScale = new THREE.Matrix4();
  const _swOffset = new THREE.Matrix4().makeTranslation(0, -0.010, 0);

  // Invisible raycast cap proxies stay in swGroup; visual caps + LEDs merge into deckHardware (0 extra draw calls)
  const hitProxyMat = track(new THREE.MeshBasicMaterial({ visible: false }));
  const switchCapBatchEntries = [];
  const deckEmissiveEntries = [];

  switchSpecs.forEach(({ id, x, width, ledHex, initialOn }, idx) => {
    _mat4.makeTranslation(x, 0.098, 4.14).multiply(_swRotX).multiply(_swOffset).multiply(_swScale.makeScale(width + 0.08, 1, 1));
    switchBezels.setMatrixAt(idx, _mat4);

    const swGroup = new THREE.Group();
    swGroup.position.set(x, 0.098, 4.14);
    swGroup.rotation.x = 0.14;
    deckGroup.add(swGroup);

    const capGeo = track(new THREE.BoxGeometry(width, 0.082, 0.32));
    const cap = new THREE.Mesh(capGeo, hitProxyMat);
    cap.position.y = 0.028;
    cap.userData = { interactKind: 'button', buttonId: id };
    swGroup.add(cap);
    interactiveMeshes.push(cap);

    const capVis = new THREE.Mesh(capGeo, hitProxyMat);
    capVis.position.y = 0.028;
    swGroup.add(capVis);
    switchCapBatchEntries.push({
      mesh: capVis,
      color: id === 'startStop' ? 0xcad2df : 0x9aa4b4,
      attrs: {
        aPbrParams: [0.91, 0.23, 0.0, 0.24],
        aEnvInt: [1.35],
        aNormalScale: [0.0],
        aMatKind: [0.0],
        aMoveTag: [3 + idx],
        aEmColor: [0, 0, 0],
        aEmIdx: [-1],
      },
    });

    // Slim recessed backlit LED window neatly between label and keycap (zero overlap!)
    const ledGeo = track(new THREE.BoxGeometry(width * 0.44, 0.024, 0.056));
    const ledMat = track(new THREE.MeshStandardMaterial({
      color: ledHex,
      emissive: ledHex,
      emissiveIntensity: initialOn ? 2.4 : 0.08,
      roughness: 0.18,
    }));
    const led = new THREE.Mesh(ledGeo, ledMat);
    led.position.set(0, 0.020, -0.265);
    swGroup.add(led);
    const ledCol = new THREE.Color(ledHex);
    const ledBaseCol = ledCol.clone().multiplyScalar(0.14);
    deckEmissiveEntries.push({
      mesh: led,
      color: ledBaseCol,
      attrs: {
        aPbrParams: [0.0, 0.18, 0.0, 0.24],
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
      baseY: 0.028,
      pressDepth: 0,
    };
  });
  switchBezels.instanceMatrix.needsUpdate = true;
  switchBezels.computeBoundingSphere();
  deckGroup.add(switchBezels);

  // Quartz Lock top-deck jewel LED (front-left)
  const quartzJewelGeo = track(new THREE.CylinderGeometry(0.075, 0.085, 0.065, 20));
  const quartzJewelMat = track(new THREE.MeshStandardMaterial({
    color: 0x38ffaa,
    emissive: 0x1ae88a,
    emissiveIntensity: 3.0,
    roughness: 0.14,
  }));
  const quartzJewel = new THREE.Mesh(quartzJewelGeo, quartzJewelMat);
  quartzJewel.position.set(-5.02, 0.195, 2.94);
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
        aEmIdx: [7],
      },
    });
  }

  // Precision Draggable Pitch Control Fader Track & Machined Chrome Cap (right deck wing)
  const PITCH_TRACK_X = 5.52;
  const PITCH_TRACK_Z_CENTER = 1.10;
  const PITCH_TRACK_HALF = 1.18;

  const pitchWellGeo = track(new THREE.BoxGeometry(0.32, 0.055, PITCH_TRACK_HALF * 2 + 0.34));
  const pitchWell = new THREE.Mesh(pitchWellGeo, gunmetalAnodizedMat);
  pitchWell.position.set(PITCH_TRACK_X, 0.18, PITCH_TRACK_Z_CENTER);
  deckGroup.add(pitchWell);

  const pitchSlotGeo = track(new THREE.BoxGeometry(0.08, 0.06, PITCH_TRACK_HALF * 2 + 0.08));
  const pitchSlot = new THREE.Mesh(pitchSlotGeo, neopreneRubberMat);
  pitchSlot.position.set(PITCH_TRACK_X, 0.195, PITCH_TRACK_Z_CENTER);
  deckGroup.add(pitchSlot);

  // Sculpted concave chrome pitch slider cap
  const pitchKnobGroup = new THREE.Group();
  pitchKnobGroup.position.set(PITCH_TRACK_X, 0.25, PITCH_TRACK_Z_CENTER);
  deckGroup.add(pitchKnobGroup);

  const pitchBaseGeo = track(new THREE.BoxGeometry(0.56, 0.16, 0.38));
  const pitchBase = new THREE.Mesh(pitchBaseGeo, satinAluminumMat);
  pitchKnobGroup.add(pitchBase);

  const pitchStripeGeo = track(new THREE.BoxGeometry(0.57, 0.035, 0.055));
  const pitchStripeMat = track(new THREE.MeshStandardMaterial({
    color: 0x101318,
    roughness: 0.4,
    metalness: 0.2,
  }));
  const pitchStripe = new THREE.Mesh(pitchStripeGeo, pitchStripeMat);
  pitchStripe.position.y = 0.072;
  pitchKnobGroup.add(pitchStripe);

  const pitchHitGeo = track(new THREE.BoxGeometry(0.95, 0.55, PITCH_TRACK_HALF * 2 + 0.5));
  const pitchHitMat = track(new THREE.MeshBasicMaterial({ visible: false }));
  const pitchHitProxy = new THREE.Mesh(pitchHitGeo, pitchHitMat);
  pitchHitProxy.position.set(PITCH_TRACK_X, 0.34, PITCH_TRACK_Z_CENTER);
  pitchHitProxy.userData = { interactKind: 'pitch' };
  deckGroup.add(pitchHitProxy);
  interactiveMeshes.push(pitchHitProxy);

  // Biotracer Electronic Stylus Force & Damping Knurled Rotary Dials (right flank beside gimbal, clean clearance above Pitch)
  const knobProfile = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.30, 0.0),
    new THREE.Vector2(0.30, 0.05),
    new THREE.Vector2(0.24, 0.07),
    new THREE.Vector2(0.23, 0.25),
    new THREE.Vector2(0.20, 0.28),
    new THREE.Vector2(0.01, 0.28),
  ];
  const rotaryKnobGeo = track(new THREE.LatheGeometry(knobProfile, 36));
  const rotaryCapGeo = track(new THREE.CylinderGeometry(0.22, 0.235, 0.14, 32));
  const pointerTickGeo = track(new THREE.BoxGeometry(0.032, 0.02, 0.13));
  const pointerTickMat = track(new THREE.MeshStandardMaterial({ color: 0xf4f7fc, roughness: 0.32 }));

  const knobSpecs = [[5.46, -2.32, -0.4], [5.46, -1.22, 0.5]];
  const knobBodies = new THREE.InstancedMesh(rotaryKnobGeo, satinAluminumMat, knobSpecs.length);
  const knobCaps = new THREE.InstancedMesh(rotaryCapGeo, gunmetalAnodizedMat, knobSpecs.length);
  const knobTicks = new THREE.InstancedMesh(pointerTickGeo, pointerTickMat, knobSpecs.length);
  const _rotY = new THREE.Matrix4();
  const _offCap = new THREE.Matrix4().makeTranslation(0, 0.15, 0);
  const _offTick = new THREE.Matrix4().makeTranslation(0, 0.305, -0.10);
  knobSpecs.forEach(([kx, kz, rot], idx) => {
    _mat4.makeTranslation(kx, 0.185, kz).multiply(_rotY.makeRotationY(rot));
    knobBodies.setMatrixAt(idx, _mat4);
    _tmpM.copy(_mat4).multiply(_offCap);
    knobCaps.setMatrixAt(idx, _tmpM);
    _tmpM.copy(_mat4).multiply(_offTick);
    knobTicks.setMatrixAt(idx, _tmpM);
  });
  knobBodies.instanceMatrix.needsUpdate = true;
  knobCaps.instanceMatrix.needsUpdate = true;
  knobTicks.instanceMatrix.needsUpdate = true;
  knobBodies.computeBoundingSphere();
  knobCaps.computeBoundingSphere();
  knobTicks.computeBoundingSphere();
  deckGroup.add(knobBodies, knobCaps, knobTicks);

  // ============================================================================
  // SONY BIOTRACER / PUA-7 PRECISION GIMBAL & INTERACTIVE S-SHAPED TONEARM
  // ============================================================================
  const { tonearmPivotX: PIV_X, tonearmPivotZ: PIV_Z, tonearmPivotY: PIV_Y } = SONY_DECK_LAYOUT;

  // Stationary machined Biotracer circular servo-gimbal plinth & VTA collar
  const gimbalBaseProfile = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(1.16, 0.0),
    new THREE.Vector2(1.14, 0.08),
    new THREE.Vector2(1.02, 0.14),
    new THREE.Vector2(0.98, 0.26),
    new THREE.Vector2(0.84, 0.31),
    new THREE.Vector2(0.76, 0.42),
    new THREE.Vector2(0.01, 0.42),
  ];
  const gimbalBaseGeo = track(new THREE.LatheGeometry(gimbalBaseProfile, 64));
  const gimbalBase = new THREE.Mesh(gimbalBaseGeo, gunmetalAnodizedMat);
  gimbalBase.position.set(PIV_X, 0.175, PIV_Z);
  deckGroup.add(gimbalBase);

  // Polished chrome VTA micrometer collar ring
  const vtaRingGeo = track(new THREE.TorusGeometry(0.92, 0.048, 18, 64));
  const vtaRing = new THREE.Mesh(vtaRingGeo, mirrorChromeMat);
  vtaRing.rotation.x = Math.PI * 0.5;
  vtaRing.position.set(PIV_X, 0.42, PIV_Z);
  deckGroup.add(vtaRing);

  // Subtle emerald Biotracer optical tracking servo status ring recessed inside gimbal base
  const bioRingGeo = track(new THREE.TorusGeometry(0.68, 0.022, 12, 48));
  const bioRingMat = track(new THREE.MeshStandardMaterial({
    color: 0x38ffaa,
    emissive: 0x16e088,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  }));
  const bioRing = new THREE.Mesh(bioRingGeo, bioRingMat);
  bioRing.rotation.x = Math.PI * 0.5;
  bioRing.position.set(PIV_X, 0.59, PIV_Z);
  deckGroup.add(bioRing);

  // Hydraulic Cueing Arm Lift Bar (rises physically under the tonearm tube when cued up or dragged)
  const cuePillarGeo = track(new THREE.CylinderGeometry(0.08, 0.10, 0.48, 18));
  const cuePillar = new THREE.Mesh(cuePillarGeo, gunmetalAnodizedMat);
  cuePillar.position.set(PIV_X - 0.52, 0.38, PIV_Z + 1.05);
  deckGroup.add(cuePillar);

  const cueLiftBarCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(PIV_X - 0.10, 0.0, PIV_Z + 1.24),
    new THREE.Vector3(PIV_X - 0.52, 0.0, PIV_Z + 1.12),
    new THREE.Vector3(PIV_X - 0.96, 0.0, PIV_Z + 0.86),
  ]);
  const cueLiftBarGeo = track(new THREE.TubeGeometry(cueLiftBarCurve, 20, 0.036, 10, false));
  const cueLiftBar = new THREE.Mesh(cueLiftBarGeo, neopreneRubberMat);
  cueLiftBar.position.y = 0.55;
  deckGroup.add(cueLiftBar);

  // Stationary Tonearm Rest Post + U-Shaped Locking Cradle (at rest position norm = -0.22)
  const restArmRef = computeTurntableTonearmAngle(-0.22);
  const restPostX = PIV_X + 0.12 - 2.35 * Math.sin(restArmRef.angleRad);
  const restPostZ = PIV_Z + 2.35 * Math.cos(restArmRef.angleRad);
  const restBaseGeo = track(new THREE.CylinderGeometry(0.16, 0.20, 0.14, 20));
  const restBase = new THREE.Mesh(restBaseGeo, gunmetalAnodizedMat);
  restBase.position.set(restPostX, 0.24, restPostZ);
  deckGroup.add(restBase);

  const restStemGeo = track(new THREE.CylinderGeometry(0.055, 0.065, 0.52, 16));
  const restStem = new THREE.Mesh(restStemGeo, satinAluminumMat);
  restStem.position.set(restPostX, 0.50, restPostZ);
  deckGroup.add(restStem);

  const restCradleGeo = track(new THREE.TorusGeometry(0.11, 0.028, 12, 20, Math.PI * 1.18));
  const restCradle = new THREE.Mesh(restCradleGeo, neopreneRubberMat);
  restCradle.rotation.z = Math.PI * 0.92;
  restCradle.position.set(restPostX, 0.77, restPostZ);
  deckGroup.add(restCradle);

  // ---- PIVOTING TONEARM YAW GROUP -> CUE-LIFT PITCH GROUP ----
  const tonearmYawGroup = new THREE.Group();
  tonearmYawGroup.position.set(PIV_X, PIV_Y, PIV_Z);
  deckGroup.add(tonearmYawGroup);

  const tonearmPitchGroup = new THREE.Group();
  tonearmYawGroup.add(tonearmPitchGroup);

  // Multi-part Sony Biotracer Gimbal Yoke Fork & Vertical Knife-Edge Bearing Housing
  const yokeRingGeo = track(new THREE.TorusGeometry(0.46, 0.068, 16, 36));
  const yokeRing = new THREE.Mesh(yokeRingGeo, satinAluminumMat);
  yokeRing.position.set(0, 0.14, 0);
  tonearmYawGroup.add(yokeRing);

  const innerBlockGeo = track(new THREE.CylinderGeometry(0.24, 0.26, 0.42, 24));
  const innerBlock = new THREE.Mesh(innerBlockGeo, gunmetalAnodizedMat);
  innerBlock.position.set(0, 0.10, 0);
  tonearmPitchGroup.add(innerBlock);

  const pivotScrewGeo = track(new THREE.CylinderGeometry(0.09, 0.09, 0.62, 20));
  pivotScrewGeo.rotateZ(Math.PI * 0.5);
  const pivotScrew = new THREE.Mesh(pivotScrewGeo, mirrorChromeMat);
  pivotScrew.position.set(0, 0.14, 0);
  tonearmPitchGroup.add(pivotScrew);

  // Rear Counterweight Shaft + Calibrated Tracking-Force Dial + Decoupled Counterweight Cylinder
  const cwShaftGeo = track(new THREE.CylinderGeometry(0.062, 0.062, 1.48, 18));
  cwShaftGeo.rotateX(Math.PI * 0.5);
  const cwShaft = new THREE.Mesh(cwShaftGeo, mirrorChromeMat);
  cwShaft.position.set(0, 0.08, -0.74);
  tonearmPitchGroup.add(cwShaft);

  const dialTex = track(createTrackingDialTexture(maxAniso));
  const dialGeo = track(new THREE.CylinderGeometry(0.305, 0.305, 0.19, 32, 1, true));
  dialGeo.rotateX(Math.PI * 0.5);
  const dialMat = track(new THREE.MeshPhysicalMaterial({
    map: dialTex,
    color: 0xffffff,
    roughness: 0.24,
    metalness: 0.84,
    envMapIntensity: 1.35,
  }));
  const trackingDial = new THREE.Mesh(dialGeo, dialMat);
  trackingDial.position.set(0, 0.08, -0.74);
  tonearmPitchGroup.add(trackingDial);

  const cwBodyGeo = track(new THREE.CylinderGeometry(0.29, 0.29, 0.58, 32));
  cwBodyGeo.rotateX(Math.PI * 0.5);
  const cwBody = new THREE.Mesh(cwBodyGeo, gunmetalAnodizedMat);
  cwBody.position.set(0, 0.08, -1.12);
  tonearmPitchGroup.add(cwBody);

  const cwCapGeo = track(new THREE.CylinderGeometry(0.295, 0.25, 0.10, 32));
  cwCapGeo.rotateX(Math.PI * 0.5);
  const cwCap = new THREE.Mesh(cwCapGeo, mirrorChromeMat);
  cwCap.position.set(0, 0.08, -1.44);
  tonearmPitchGroup.add(cwCap);

  // Sculpted S-Shaped Polished Chrome Tonearm Tube ending cleanly at SME Bayonet Collar
  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.00, 0.08, 0.00),
    new THREE.Vector3(0.18, 0.08, 1.32),
    new THREE.Vector3(0.06, 0.07, 2.58),
    new THREE.Vector3(-0.34, 0.03, 3.64),
    new THREE.Vector3(-0.62, 0.00, 4.24),
  ]);
  const armTubeGeo = track(new THREE.TubeGeometry(armCurve, 56, 0.056, 18, false));
  const armTube = new THREE.Mesh(armTubeGeo, mirrorChromeMat);
  tonearmPitchGroup.add(armTube);

  // Knurled SME Bayonet Locking Collar at tube-to-headshell junction
  const collarGeo = track(new THREE.CylinderGeometry(0.095, 0.088, 0.22, 24));
  collarGeo.rotateX(Math.PI * 0.5);
  const collar = new THREE.Mesh(collarGeo, satinAluminumMat);
  collar.position.set(-0.64, -0.005, 4.28);
  collar.rotation.y = -0.38;
  tonearmPitchGroup.add(collar);

  // ---- SONY SH-165 SLOTTED MAGNESIUM HEADSHELL + XL-45A MOVING-COIL CARTRIDGE ----
  const headshellGroup = new THREE.Group();
  headshellGroup.position.set(-0.74, -0.02, 4.54);
  headshellGroup.rotation.y = -0.38;
  tonearmPitchGroup.add(headshellGroup);

  // Die-cast magnesium headshell body + chamfered top bridge + weight-reduction slot recess
  const hsMainGeo = track(new THREE.BoxGeometry(0.36, 0.085, 0.78));
  const hsMain = new THREE.Mesh(hsMainGeo, gunmetalAnodizedMat);
  headshellGroup.add(hsMain);

  const hsSlotGeo = track(new THREE.BoxGeometry(0.18, 0.024, 0.42));
  const hsSlot = new THREE.Mesh(hsSlotGeo, neopreneRubberMat);
  hsSlot.position.set(0, 0.038, 0.05);
  headshellGroup.add(hsSlot);

  // Dual chrome cartridge mounting bolts on top of headshell (1 InstancedMesh)
  const boltGeo = track(new THREE.CylinderGeometry(0.032, 0.032, 0.04, 14));
  const bolts = new THREE.InstancedMesh(boltGeo, mirrorChromeMat, 2);
  [-0.11, 0.11].forEach((bx, idx) => {
    _mat4.makeTranslation(bx, 0.052, 0.08);
    bolts.setMatrixAt(idx, _mat4);
  });
  bolts.instanceMatrix.needsUpdate = true;
  bolts.computeBoundingSphere();
  headshellGroup.add(bolts);

  // Sweeping brushed-chrome finger lift handle (visual & tactile grab cue!)
  const liftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.17, 0.01, 0.02),
    new THREE.Vector3(0.42, 0.03, 0.06),
    new THREE.Vector3(0.56, 0.13, 0.22),
    new THREE.Vector3(0.58, 0.20, 0.32),
  ]);
  const liftGeo = track(new THREE.TubeGeometry(liftCurve, 18, 0.024, 10, false));
  const liftHandle = new THREE.Mesh(liftGeo, mirrorChromeMat);
  headshellGroup.add(liftHandle);

  // Gold & satin-obsidian Sony XL-45A Moving-Coil Cartridge Body
  const cartBodyGeo = track(new THREE.BoxGeometry(0.28, 0.145, 0.48));
  const cartBody = new THREE.Mesh(cartBodyGeo, goldCartridgeMat);
  cartBody.position.set(0, -0.095, 0.08);
  headshellGroup.add(cartBody);

  const cartNoseGeo = track(new THREE.BoxGeometry(0.24, 0.095, 0.16));
  const cartNose = new THREE.Mesh(cartNoseGeo, gunmetalAnodizedMat);
  cartNose.position.set(0, -0.105, 0.34);
  headshellGroup.add(cartNose);

  // Tapered aluminum cantilever + precision diamond stylus pinpoint aligned at SONY_DECK_LAYOUT stylusLocal
  const cantGeo = track(new THREE.CylinderGeometry(0.010, 0.016, 0.20, 10));
  cantGeo.rotateX(1.18);
  const cantilever = new THREE.Mesh(cantGeo, mirrorChromeMat);
  cantilever.position.set(0, -0.175, 0.20);
  headshellGroup.add(cantilever);

  const stylusGlowGeo = track(new THREE.SphereGeometry(0.030, 14, 14));
  const stylusGlowMat = track(new THREE.MeshStandardMaterial({
    color: 0xffeacc,
    emissive: 0xffa042,
    emissiveIntensity: 1.8,
    roughness: 0.08,
  }));
  const stylusTip = new THREE.Mesh(stylusGlowGeo, stylusGlowMat);
  stylusTip.position.set(0, -0.215, 0.27);
  headshellGroup.add(stylusTip);

  // Micro-Cue Target Lamp Pod mounted forward-right of headshell illuminating the needle drop point!
  const cueLampBezelGeo = track(new THREE.CylinderGeometry(0.034, 0.042, 0.09, 14));
  cueLampBezelGeo.rotateX(0.55);
  const cueLampBezel = new THREE.Mesh(cueLampBezelGeo, satinAluminumMat);
  cueLampBezel.position.set(0.11, -0.065, 0.34);
  headshellGroup.add(cueLampBezel);

  const cueLampBulbGeo = track(new THREE.SphereGeometry(0.026, 12, 12));
  const cueLampBulbMat = track(new THREE.MeshStandardMaterial({
    color: 0xfff0d0,
    emissive: 0xffb454,
    emissiveIntensity: 2.6,
    roughness: 0.08,
  }));
  const cueLampBulb = new THREE.Mesh(cueLampBulbGeo, cueLampBulbMat);
  cueLampBulb.position.set(0.11, -0.105, 0.37);
  headshellGroup.add(cueLampBulb);

  // Generous invisible raycast hit proxies along tonearm tube + headshell + stylus grab zone
  const armHitGeo = track(new THREE.BoxGeometry(1.65, 1.05, 5.55));
  const tonearmHitProxy = new THREE.Mesh(armHitGeo, hitProxyMat);
  tonearmHitProxy.position.set(-0.34, 0.08, 2.40);
  tonearmHitProxy.userData = { interactKind: 'tonearm' };
  tonearmPitchGroup.add(tonearmHitProxy);
  interactiveMeshes.push(tonearmHitProxy);

  const headshellHitGeo = track(new THREE.SphereGeometry(0.95, 12, 10));
  const headshellHitProxy = new THREE.Mesh(headshellHitGeo, hitProxyMat);
  headshellHitProxy.position.set(0, -0.05, 0.12);
  headshellHitProxy.userData = { interactKind: 'tonearm' };
  headshellGroup.add(headshellHitProxy);
  interactiveMeshes.push(headshellHitProxy);

  // ============================================================================
  // STATIC & RIGID-GROUP DRAW-CALL BATCHING (PRESERVES ALL PIVOTS & HIT PROXIES)
  // ============================================================================
  const _baseBioColInit = new THREE.Color(0x16e088);
  const deckHardwareUniforms = {
    tBenchMap: { value: benchTex.albedo },
    tBenchNormal: { value: benchTex.normalMap },
    tContactShadow: { value: contactShadowTex },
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
    uEmGain0: { value: 2.4 },
    uEmGain1: { value: 2.4 },
    uEmGain2: { value: 2.4 },
    uEmGain3: { value: 0.08 },
    uEmGain4: { value: 0.08 },
    uEmGain5: { value: 0.08 },
    uEmGain6: { value: 2.4 },
    uEmGain7: { value: 3.0 },
    uEmGain8: { value: 1.5 },
    uEmGain9: { value: 1.75 },
    uBioColor: { value: _baseBioColInit.clone() },
  };
  const deckHardwareMat = track(createPbrBatchMaterial({
    normalMap: brushedNormal || benchTex.normalMap,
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
uniform vec3 uBioColor;
varying float vNormalScale;
varying float vMatKind;
varying vec2 vRawUv;
varying vec3 vLocalPos;
varying vec3 vLocalNorm;
varying vec3 vBatchEm;`,
    beginNormalExtra: `
if (aMoveTag > 9.5) {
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
vRawUv = uv;
vLocalPos = transformed;
vLocalNorm = objectNormal;
if (aMoveTag > 9.5) {
  float cy = cos(uArmYaw);
  float sy = sin(uArmYaw);
  float dx = transformed.x - ${PIV_X.toFixed(4)};
  float dz = transformed.z - ${PIV_Z.toFixed(4)};
  transformed.x = ${PIV_X.toFixed(4)} + dx * cy + dz * sy;
  transformed.z = ${PIV_Z.toFixed(4)} - dx * sy + dz * cy;
} else if (aMoveTag > 8.5) {
  transformed.y += uBtnPress6 * 0.990216;
  transformed.z += uBtnPress6 * 0.139543;
} else if (aMoveTag > 7.5) {
  transformed.y += uBtnPress5 * 0.990216;
  transformed.z += uBtnPress5 * 0.139543;
} else if (aMoveTag > 6.5) {
  transformed.y += uBtnPress4 * 0.990216;
  transformed.z += uBtnPress4 * 0.139543;
} else if (aMoveTag > 5.5) {
  transformed.y += uBtnPress3 * 0.990216;
  transformed.z += uBtnPress3 * 0.139543;
} else if (aMoveTag > 4.5) {
  transformed.y += uBtnPress2 * 0.990216;
  transformed.z += uBtnPress2 * 0.139543;
} else if (aMoveTag > 3.5) {
  transformed.y += uBtnPress1 * 0.990216;
  transformed.z += uBtnPress1 * 0.139543;
} else if (aMoveTag > 2.5) {
  transformed.y += uBtnPress0 * 0.990216;
  transformed.z += uBtnPress0 * 0.139543;
} else if (aMoveTag > 1.5) {
  transformed.z += uPitchOffsetZ;
} else if (aMoveTag > 0.5) {
  transformed.y += uCueLiftOffsetY;
}`,
    emissiveVertexExtra: `
vec3 dEm = vec3(0.0);
if (aEmIdx > 8.5) {
  dEm = aEmColor * uEmGain9;
} else if (aEmIdx > 7.5) {
  dEm = uBioColor * uEmGain8;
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
uniform sampler2D tBenchMap;
uniform sampler2D tBenchNormal;
uniform sampler2D tContactShadow;
varying float vNormalScale;
varying float vMatKind;
varying vec2 vRawUv;
varying vec3 vLocalPos;
varying vec3 vLocalNorm;`,
    normalMapsOverride: `
#ifdef USE_NORMALMAP_TANGENTSPACE
vec2 benchUv = vRawUv * vec2(3.0, 2.0);
mat3 tbnBench = getTangentFrame( - vViewPosition, nonPerturbedNormal, benchUv );
vec3 mapNBrushed = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
vec3 mapNBench = texture2D( tBenchNormal, benchUv ).xyz * 2.0 - 1.0;
#if defined( USE_PACKED_NORMALMAP )
mapNBrushed = vec3( mapNBrushed.xy, sqrt( saturate( 1.0 - dot( mapNBrushed.xy, mapNBrushed.xy ) ) ) );
#endif
vec3 mapN = mix(
  vec3( mapNBrushed.xy * vNormalScale, mapNBrushed.z ),
  vec3( mapNBench.xy * 0.16, mapNBench.z ),
  step( 0.5, vMatKind )
);
mat3 activeTbn = vMatKind > 0.5 ? tbnBench : tbn;
normal = normalize( activeTbn * mapN );
#endif`,
    opaquePreExtra: `
if (vMatKind > 0.5 && vLocalNorm.y > 0.5 && vLocalPos.y < -0.95) {
  vec2 shUv = vec2((vLocalPos.x - 0.55) / 15.2 + 0.5, 0.5 - (vLocalPos.z - 0.05) / 11.4);
  if (shUv.x >= 0.0 && shUv.x <= 1.0 && shUv.y >= 0.0 && shUv.y <= 1.0) {
    float shA = texture2D(tContactShadow, shUv).a * 0.88;
    outgoingLight *= (1.0 - shA);
  }
}`,
    customProgramCacheKey: 'sony-deck-pbr-batch-v2',
  }));
  const baseDeckCompile = deckHardwareMat.onBeforeCompile;
  deckHardwareMat.onBeforeCompile = (shader, rendererArg) => {
    baseDeckCompile(shader, rendererArg);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
if (vMatKind > 0.5) {
  diffuseColor.rgb *= texture2D(tBenchMap, vRawUv * vec2(3.0, 2.0)).rgb;
}`
    );
  };

  // Single silkscreen batch for top deck plate + sloped front console (full 2048px width atlas)
  const deckSilkscreenMat = track(createPbrBatchMaterial({
    map: deckSilkscreen.texture,
    normalMap: brushedNormal,
    normalScale: 0.12,
    anisotropy: 0.72,
    envMapIntensity: 1.0,
    clearcoat: 0.0,
    usePerVertexEnv: true,
    usePerVertexClearcoat: false,
    customProgramCacheKey: 'sony-deck-silkscreen-batch-v1',
  }));

  // Single spinning platter batch: strobe skirt (textured + normal-mapped) + crown + spindle + rubber mat + vinyl rim
  const platterBatchMat = track(createPbrBatchMaterial({
    map: strobeColor,
    normalMap: strobeNormal,
    normalScale: 0.85,
    envMapIntensity: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.18,
    usePerVertexEnv: true,
    usePerVertexClearcoat: true,
    gateMapByUseMaps: true,
    gateNormalByUseMaps: true,
    vertexDefs: `
attribute float aUseMaps;
varying float vUseMaps;`,
    beginVertexExtra: `
vUseMaps = aUseMaps;`,
    fragmentDefs: `
varying float vUseMaps;`,
    customProgramCacheKey: 'sony-platter-pbr-batch-v2',
  }));

  // Single pivoting tonearm batch: tracking-force dial (textured) + all chrome/gunmetal/gold/emissive arm parts
  const armHardwareUniforms = {
    uGain0: { value: 1.8 },
    uGain1: { value: 2.6 },
  };
  const armBatchMat = track(createPbrBatchMaterial({
    map: dialTex,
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

  // Build deck emissive tail entries (bioRing + strobeLens)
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
        aEmIdx: [8],
      },
    },
    {
      mesh: strobeLens,
      color: strobeBaseCol,
      attrs: {
        aPbrParams: [0.05, 0.14, 0.0, 0.24],
        aEnvInt: [0.35],
        aNormalScale: [0.0],
        aMatKind: [0.0],
        aMoveTag: [0],
        aEmColor: [strobeEmCol.r, strobeEmCol.g, strobeEmCol.b],
        aEmIdx: [9],
      },
    }
  );

  // Batch benchSlab + static deck hardware + yokeRing + cueLiftBar + pitchKnob + switchCaps + LEDs into 1 draw call
  const nAlum = brushedNormal ? 0.18 : 0.0;
  const nGun = brushedNormal ? 0.16 : 0.0;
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

  // Ensure tonearmYawGroup is at neutral yaw=0 when baking yokeRing into deckGroup space
  tonearmYawGroup.rotation.y = 0;
  mergeStaticObjects(deckGroup, [
    // Smoked-walnut studio bench slab with baked contact shadow shader lookup
    { mesh: benchSlab, useMaterialColor: true, useMaterialPbr: true, attrs: makeDeckAttrs(0.0, 0, 1) },
    // Bright brushed metals
    { mesh: trimBand, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: footRings, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: hingeCaps, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: screws, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: strobeCap, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: knobBodies, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: restStem, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: vtaRing, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: consoleBar, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    // Yaw-pivoting Biotracer gimbal yoke ring (rotated in shader via uArmYaw around PIV_X/PIV_Z)
    { mesh: yokeRing, useMaterialColor: true, useMaterialPbr: true, attrs: makeDeckAttrs(nAlum, 10, 0) },
    // Dark metals & SBMC plinth
    { mesh: benchTrim, useMaterialColor: true, useMaterialPbr: true, attrs: dAlum },
    { mesh: plinthCabinet, useMaterialColor: true, useMaterialPbr: true, attrs: dPlinth },
    { mesh: strobeInset, useMaterialColor: true, useMaterialPbr: true, attrs: dPlinth },
    { mesh: wellRim, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: vfdFrame, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: feet, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: hingeBlocks, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: strobeHood, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: pitchWell, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: knobCaps, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: gimbalBase, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: cuePillar, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    { mesh: restBase, useMaterialColor: true, useMaterialPbr: true, attrs: dGun },
    // Matte architectural & rubber hardware
    { mesh: backFelt, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: slats, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: wellFloor, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: switchBezels, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: pitchSlot, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: restCradle, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    { mesh: knobTicks, useMaterialColor: true, useMaterialPbr: true, attrs: dFlat },
    // Animated cue lift bar (Y offset via uCueLiftOffsetY)
    { mesh: cueLiftBar, useMaterialColor: true, useMaterialPbr: true, attrs: makeDeckAttrs(0.0, 1, 0) },
    // Animated pitch fader cap body + dark indicator stripe (Z offset via uPitchOffsetZ)
    { mesh: pitchBase, useMaterialColor: true, useMaterialPbr: true, attrs: makeDeckAttrs(nAlum, 2, 0) },
    { mesh: pitchStripe, useMaterialColor: true, useMaterialPbr: true, attrs: makeDeckAttrs(0.0, 2, 0) },
    // Animated tactile switch caps (uBtnPress0..6) & emissive LEDs/jewel/bioRing/strobeLens (uEmGain0..9)
    ...switchCapBatchEntries,
    ...deckEmissiveEntries,
  ], deckHardwareMat, track);

  // Merge top deck plate + sloped front console using the single 2048x1552 silkscreen atlas (1 draw call)
  mergeStaticObjects(deckGroup, [
    { mesh: deckPlate, useMaterialColor: true, useMaterialPbr: true, uvTransform: deckSilkscreen.topUvTransform },
    { mesh: consoleFace, useMaterialColor: true, useMaterialPbr: true, uvTransform: deckSilkscreen.consoleUvTransform },
  ], deckSilkscreenMat, track);

  // Merge co-moving platterGroup parts including textured strobe skirt (1 draw call; preserves UV-locked vinylTop)
  const platTex = { aUseMaps: [1.0] };
  const platFlat = { aUseMaps: [0.0] };
  mergeStaticObjects(platterGroup, [
    { mesh: platterSkirt, useMaterialColor: true, useMaterialPbr: true, attrs: platTex },
    { mesh: platterCrown, useMaterialColor: true, useMaterialPbr: true, attrs: platFlat },
    { mesh: spindle, useMaterialColor: true, useMaterialPbr: true, attrs: platFlat },
    { mesh: rubberMatMesh, useMaterialColor: true, useMaterialPbr: true, attrs: platFlat },
    { mesh: vinylRim, useMaterialColor: true, useMaterialPbr: true, attrs: platFlat },
  ], platterBatchMat, track);

  // Merge all rigid tonearmPitchGroup parts including trackingDial into 1 draw call (preserves all raycast hit proxies)
  const armNoEm = { aUseMaps: [0.0], aEmColor: [0, 0, 0], aEmIdx: [-1] };
  const stylusEmCol = new THREE.Color(0xffa042);
  const cueEmCol = new THREE.Color(0xffb454);
  mergeStaticObjects(tonearmPitchGroup, [
    { mesh: trackingDial, useMaterialColor: true, useMaterialPbr: true, attrs: { aUseMaps: [1.0], aEmColor: [0, 0, 0], aEmIdx: [-1] } },
    { mesh: pivotScrew, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cwShaft, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cwCap, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: armTube, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: collar, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: bolts, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: liftHandle, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cartBody, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cantilever, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cueLampBezel, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: innerBlock, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cwBody, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: hsMain, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: hsSlot, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
    { mesh: cartNose, useMaterialColor: true, useMaterialPbr: true, attrs: armNoEm },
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
  // STUDIO THREE-POINT LIGHTING RIG (WARM KEY / COOL RIM / ARCHITECTURAL FILL)
  // ============================================================================
  const keyLight = new THREE.DirectionalLight(0xfff4e4, 2.85);
  keyLight.position.set(-7.2, 12.2, 8.0);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x8ec4ff, 1.85);
  rimLight.position.set(10.5, 6.8, -8.2);
  scene.add(rimLight);

  const warmFill = new THREE.PointLight(0xffb874, 2.1, 24, 1.5);
  warmFill.position.set(5.2, 4.6, 6.8);
  scene.add(warmFill);

  const hemiLight = new THREE.HemisphereLight(0xdce8fa, 0x241914, 0.64);
  scene.add(hemiLight);

  // ============================================================================
  // INTERACTIVE DECK PHYSICS, TONEARM DRAGGING & HARDWARE SWITCH STATE
  // ============================================================================
  let isPlaying = true;
  let speedRpm = 33.3333;
  let lastMacroRpmMode = null;
  let quartzLock = true;
  let repeatEnabled = false;
  let cueRaised = false;
  let pitchPercent = 0.0; // -10.0 .. +10.0

  let targetTrackNorm = 0.28;
  let currentTrackNorm = 0.28;
  let currentCueLift = 0.0;
  let currentOmega = computePlatterTargetOmega({ isPlaying, speedRpm, quartzLock, pitchPercent });
  let platterRotY = 0.42;

  // Ballistic stereo L/R VFD level & peak-hold state
  let vfdLevelL = 0.0;
  let vfdLevelR = 0.0;
  let vfdPeakL = 0.0;
  let vfdPeakR = 0.0;
  let vfdPeakHoldL = 0.0;
  let vfdPeakHoldR = 0.0;
  let vfdFrameCounter = 0;

  let activeDragKind = null; // null | 'tonearm' | 'pitch'

  const _raycaster = new THREE.Raycaster();
  const _ndc = new THREE.Vector2();
  const _dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -SONY_DECK_LAYOUT.platterTopY);
  const _pitchPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.25);
  const _hitPt = new THREE.Vector3();
  const _lookTarget = new THREE.Vector3();
  const _tintCol = new THREE.Color(0xff9248);
  const _baseRimCol = new THREE.Color(0x8ec4ff);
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
      // Top (-Z) = +10%, Bottom (+Z) = -10%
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

  return {
    scaleTier: SCALE_TIERS.TIER_3_OPTICAL,
    vFovDeg: 34,
    initialTime: 2.2,
    exposure: 1.04,
    chromatic: 0.00035,
    vignette: 0.19,
    grain: 0.008,
    anamorphic: 0.04,
    anamorphicTint: 0xffb878,
    bloom: { threshold: 2.15, strength: 0.12, radius: 0.22 },
    cameraConfig: {
      baseDist: 14.8,
      heroHalfWidth: 6.9,
      margin: 1.15,
      minFactor: 0.88,
      maxFactor: 2.50,
    },
    onPointerHover(e, camera, canvas) {
      deckGroup.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      pointerToNdc(e, canvas);
      _raycaster.setFromCamera(_ndc, camera);
      const hits = _raycaster.intersectObjects(interactiveMeshes, false);
      if (hits.length > 0) {
        return hits[0].object.userData.interactKind || 'tonearm';
      }
      return null;
    },
    onPointerDown(e, camera, canvas) {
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
        // Dropping needle onto grooves starts direct-drive playback cleanly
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
        pitchPercent: Number(pitchPercent.toFixed(2)),
        vfdLeftLevel: Number(vfdLevelL.toFixed(3)),
        vfdRightLevel: Number(vfdLevelR.toFixed(3)),
        labelLockedToUv: true,
        stationaryCamera: true,
        vinylMapSize: isSoft ? 1024 : 4096,
        strobeMapSize: isSoft ? '2048x256' : '4096x512',
        vfdMapSize: '1024x256',
        selectedRpm: speedRpm >= 40 ? 45.0 : 33.33,
        rpm: effectiveRpm,
      };
    },
    update({ ballistics: b, audioData, camera, yaw, pitch, aspect, dt, stageRig, colorTintHex, colorTintStrength, macros = null }) {
      const safeDt = Math.max(0.001, Math.min(0.06, dt || 1 / 60));
      const isDraggingArm = activeDragKind === 'tonearm';

      // Zero-GC live macro reads (platterRpmMode, quartzStrobeGlow, plinthRimLight)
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

      // Smooth direct-drive BSL motor torque inertia for platter spin-up & electromagnetic braking
      const targetOmega = computePlatterTargetOmega({ isPlaying, speedRpm, quartzLock, pitchPercent });
      currentOmega += (targetOmega - currentOmega) * (1 - Math.exp(-safeDt * 4.2));
      platterRotY = (platterRotY - currentOmega * safeDt) % (Math.PI * 2);
      platterGroup.rotation.y = platterRotY;

      // Gentle automatic groove tracking while playing when needle is lowered on record
      if (!isDraggingArm && isPlaying && !cueRaised && currentTrackNorm >= -0.01) {
        targetTrackNorm += safeDt * 0.0016;
        if (targetTrackNorm >= 0.995) {
          targetTrackNorm = repeatEnabled ? 0.02 : SONY_DECK_LAYOUT.minTrackNorm;
          if (!repeatEnabled) isPlaying = false;
        }
      }

      // Damped mechanical spring kinematics on tonearm yaw pivot & hydraulic cue lift
      const armDamp = 1 - Math.exp(-safeDt * (isDraggingArm ? 17.5 : 8.5));
      currentTrackNorm += (targetTrackNorm - currentTrackNorm) * armDamp;

      const cueGoal = isDraggingArm ? 0.135 : (cueRaised ? 0.115 : (currentTrackNorm < -0.02 ? 0.045 : 0.0));
      currentCueLift += (cueGoal - currentCueLift) * (1 - Math.exp(-safeDt * 11.5));

      const arm = computeTurntableTonearmAngle(currentTrackNorm);
      // Negative Y rotation swings +Z arm inward toward -X over the spinning vinyl grooves
      tonearmYawGroup.rotation.y = -arm.angleRad;
      deckHardwareUniforms.uArmYaw.value = -arm.angleRad;
      tonearmPitchGroup.rotation.x = -currentCueLift;
      const cueBarY = 0.54 + currentCueLift * 1.45;
      cueLiftBar.position.y = cueBarY;
      deckHardwareUniforms.uCueLiftOffsetY.value = cueBarY - 0.55;

      // Pitch fader slider position synced to live pitchPercent (-10%..+10%)
      const goalSliderZ = PITCH_TRACK_Z_CENTER - (pitchPercent / 10.0) * PITCH_TRACK_HALF;
      pitchKnobGroup.position.z += (goalSliderZ - pitchKnobGroup.position.z) * (1 - Math.exp(-safeDt * 18.0));
      deckHardwareUniforms.uPitchOffsetZ.value = pitchKnobGroup.position.z - PITCH_TRACK_Z_CENTER;

      // Stereo L/R Peak-Level VFD Meter Strip with ballistic peak-hold caps (Tier 3 precision, zero chassis bounce)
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
      vfdFrameCounter++;
      if (vfdFrameCounter % 1 === 0) {
        vfdMeter.renderLevels(vfdLevelL, vfdLevelR, vfdPeakL, vfdPeakR, colorTintHex, colorTintStrength || 0);
      }

      // Neon stroboscope 60Hz optical lock vs pitch-drift modulation
      const driftFreq = quartzLock ? 36.0 : (36.0 + pitchPercent * 1.85);
      const strobeFlicker = 0.90 + 0.14 * Math.sin(b.time * driftFreq) + b.bass * 0.14;
      deckHardwareUniforms.uEmGain9.value = (isPlaying ? 1.85 : 0.75) * strobeFlicker * macroStrobeGlow * (stageRig === 3 ? 0.72 : 1.0);
      strobeLight.intensity = (isPlaying ? 2.2 : 0.75) * strobeFlicker * macroStrobeGlow;

      // Top-Bar Color Tray tinting (tints studio accents, LEDs, rim & label trim while keeping aluminum & vinyl pure!)
      const tintStr = Math.max(0, Math.min(1, Number(colorTintStrength) || 0));
      if (colorTintHex && tintStr > 0.01) {
        _tintCol.set(colorTintHex);
      } else {
        _tintCol.setHex(0xff9248);
      }

      // Stylus groove shimmer, micro-cue target lamp & Biotracer servo indicator LEDs
      const trackingActive = isPlaying && arm.isOnRecord && !cueRaised && !isDraggingArm;
      const cueLampPower = (arm.isOnRecord || isDraggingArm) ? (1.05 + b.bass * 0.30 + (isDraggingArm ? 0.40 : 0)) : 0.35;
      armHardwareUniforms.uGain0.value = trackingActive ? (1.25 + b.energy * 0.95 + b.high * 0.42 + trans * 0.35) : 0.25;
      armHardwareUniforms.uGain1.value = 1.35 * cueLampPower;
      deckHardwareUniforms.uBioColor.value.copy(_baseBioCol).lerp(_tintCol, tintStr * 0.75);
      deckHardwareUniforms.uEmGain8.value = trackingActive ? (1.15 + b.mid * 0.55) : 0.35;
      deckHardwareUniforms.uEmGain7.value = quartzLock ? (1.65 + b.mid * 0.35) * (0.65 + 0.35 * macroStrobeGlow) : 0.12;

      // Update custom GLSL radial anisotropic micro-groove vinyl shader uniforms
      const vu = vinylTopMat.uniforms;
      vu.uTime.value = b.time;
      vu.uEnergy.value = b.energy;
      vu.uHigh.value = b.high;
      vu.uBass.value = b.bass;
      vu.uStylusWorldPos.value.set(arm.stylusWorldX, SONY_DECK_LAYOUT.platterTopY, arm.stylusWorldZ);
      vu.uStylusRadiusNorm.value = arm.stylusRadius / SONY_DECK_LAYOUT.vinylRadius;
      vu.uDragActive.value = isDraggingArm ? 1.0 : (cueRaised ? 0.35 : 0.0);
      vu.uCueLampIntensity.value = cueLampPower;
      vu.uStrobeIntensity.value = (isPlaying ? 0.78 : 0.28) * strobeFlicker * macroStrobeGlow;
      vu.uKeyIntensity.value = (stageRig === 3 ? 0.55 : stageRig === 1 ? 1.15 : 1.0) * (0.72 + 0.28 * macroPlinthRim);
      vu.uTintColor.value.copy(_tintCol);
      vu.uTintStrength.value = tintStr;

      // Update tactile button depression travel (shader uniforms + hit proxies) & LED illumination states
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
        deckHardwareUniforms[ref.gainUniform].value = lit ? (1.75 + b.bass * 0.28) : 0.08;
      }

      // Stage lighting rig modulation + Color Tray studio rim tinting
      keyLight.intensity = stageRig === 3 ? 1.45 : stageRig === 1 ? 3.15 : 2.85;
      _baseRimCol.setHex(stageRig === 2 ? 0x38e2ff : 0x8ec4ff);
      rimLight.color.copy(_baseRimCol).lerp(_tintCol, tintStr * 0.65);
      rimLight.intensity = 1.85 * macroPlinthRim;
      warmFill.color.setHex(stageRig === 2 ? 0xff469c : 0xffb874);
      warmFill.intensity = (2.0 + b.bass * 0.35) * (0.65 + 0.35 * macroPlinthRim);

      // Aspect-adaptive framing across 400px narrow, 900x700, 4:3, 16:9, 21:9, and 32:9 @ 5K
      const framing = computeSonyDeckCameraFraming(aspect, {
        vFovDeg: 34,
        yaw: 0,
        pitch: 0,
      });
      camera.position.set(framing.posX, framing.posY, framing.posZ);
      _lookTarget.set(framing.lookX, framing.lookY, framing.lookZ);
      camera.lookAt(_lookTarget);
      return null;
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}
