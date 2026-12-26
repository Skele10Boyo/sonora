// Sonora Cinema 3D — Shared Batched Oscilloscope Instrument Shell (`scope-instrument-shell.js`)
// Consolidates duplicated studio backdrop, bench, cabinet, beveled CRT bezel/hood, rack ears/handles,
// isolator feet, trim rails/rings, BNCs, bolts, toggles, jewel bezels, dark pushbuttons, two-part
// rotary knobs+caps/pointers, HDR indicators, and UV-locked HiDPI faceplate across all 5 scopes into
// at most 4 non-CRT draw calls (5–6 total scene draws per oscilloscope, strictly <= 6).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  createInstrumentMetalPBR,
  createFaceplateLegendTexture,
  createSculptedKnobGeometry,
  createCrtBezelGeometry,
} from './crt-beam-engine.js';

const _tmpMatrix = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();
const _tmpColor = new THREE.Color();

function toThreeColor(val, out = _tmpColor, fallback = 0xffffff) {
  if (val && val.isColor) {
    out.copy(val);
    return out;
  }
  if (Array.isArray(val) && val.length >= 3) {
    out.setRGB(val[0], val[1], val[2]);
    return out;
  }
  if (typeof val === 'number' || typeof val === 'string') {
    out.set(val);
    return out;
  }
  out.setHex(fallback);
  return out;
}

/**
 * Normalizes any BufferGeometry to non-indexed with strictly matching attributes:
 * `position`, `normal`, `uv`, `color`, `aMatPbr` (vec4: metalness, roughness, normalWeight, envIntensity),
 * and optional `aPart` (float: 0 = knob body tinted by instanceColor, 1 = cap/pointer accent).
 */
function normalizePartGeometry(srcGeo, matrix, {
  color = 0xffffff,
  metalness = 0.35,
  roughness = 0.50,
  normalWeight = 0.0,
  envIntensity = 0.60,
  partFlag = null,
} = {}) {
  if (!srcGeo || !srcGeo.attributes?.position) return null;

  let geo = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  if (matrix) {
    geo.applyMatrix4(matrix);
  }

  const count = geo.attributes.position.count;
  if (!geo.attributes.uv) {
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  }

  // Strip any unexpected attributes so mergeGeometries never fails on schema mismatch
  for (const name of Object.keys(geo.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') {
      geo.deleteAttribute(name);
    }
  }

  const c = toThreeColor(color, _tmpColor, 0xffffff);
  const colors = new Float32Array(count * 3);
  const pbr = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const o3 = i * 3;
    colors[o3] = c.r;
    colors[o3 + 1] = c.g;
    colors[o3 + 2] = c.b;

    const o4 = i * 4;
    pbr[o4] = metalness;
    pbr[o4 + 1] = roughness;
    pbr[o4 + 2] = normalWeight;
    pbr[o4 + 3] = envIntensity;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aMatPbr', new THREE.Float32BufferAttribute(pbr, 4));

  if (partFlag !== null) {
    const parts = new Float32Array(count);
    parts.fill(partFlag);
    geo.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1));
  }

  return geo;
}

function makeTransformMatrix(t = {}) {
  _tmpPos.set(t.x || 0, t.y || 0, t.z || 0);
  _tmpEuler.set(t.rx || 0, t.ry || 0, t.rz || 0);
  _tmpQuat.setFromEuler(_tmpEuler);
  const sx = t.sx ?? t.s ?? 1;
  const sy = t.sy ?? t.s ?? 1;
  const sz = t.sz ?? t.s ?? 1;
  _tmpScale.set(sx, sy, sz);
  return _tmpMatrix.compose(_tmpPos, _tmpQuat, _tmpScale);
}

// Reusable BNC bayonet jack lathe profile oriented along +Z
function createBncPrototypeGeometry() {
  const pts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.24, 0.0),
    new THREE.Vector2(0.24, 0.08),
    new THREE.Vector2(0.19, 0.12),
    new THREE.Vector2(0.19, 0.42),
    new THREE.Vector2(0.14, 0.42),
    new THREE.Vector2(0.14, 0.16),
    new THREE.Vector2(0.04, 0.16),
    new THREE.Vector2(0.04, 0.36),
    new THREE.Vector2(0.001, 0.36),
  ];
  const g = new THREE.LatheGeometry(pts, 20);
  g.rotateX(Math.PI * 0.5);
  return g;
}

// Reusable toggle switch bat handle lathe profile oriented along +Z
function createTogglePrototypeGeometry() {
  const pts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.13, 0.0),
    new THREE.Vector2(0.13, 0.09),
    new THREE.Vector2(0.055, 0.12),
    new THREE.Vector2(0.045, 0.38),
    new THREE.Vector2(0.085, 0.46),
    new THREE.Vector2(0.001, 0.48),
  ];
  const g = new THREE.LatheGeometry(pts, 14);
  g.rotateX(Math.PI * 0.5);
  return g;
}

/**
 * Builds a single vertex-colored PBR material reading per-vertex:
 *   aMatPbr.x = metalness
 *   aMatPbr.y = roughness
 *   aMatPbr.z = normalScale multiplier (0.0 keeps walls/chrome silky smooth)
 *   aMatPbr.w = envMapIntensity multiplier
 * and optionally isolating `instanceColor` strictly to vertices with `aPart < 0.5`
 * so instanced knob caps/pointers retain pure metallic vertex color.
 */
function createPerPartPbrMaterial({
  normalMap = null,
  normalScale = 0.22,
  roughness = 0.50,
  metalness = 0.36,
  envMapIntensity = 1.0,
  protectAccentPart = false,
  cacheKey = 'scope-pbr-v1',
} = {}) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    map: null,
    roughnessMap: null,
    ...(normalMap ? { normalMap } : {}),
    normalScale: new THREE.Vector2(normalScale, normalScale),
    roughness,
    metalness,
    envMapIntensity,
  });

  mat.customProgramCacheKey = () => `${cacheKey}-${normalMap ? 'nm' : 'flat'}-${protectAccentPart ? 'part' : 'all'}`;
  mat.onBeforeCompile = (shader) => {
    const partAttr = protectAccentPart ? 'attribute float aPart;\n' : '';
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute vec4 aMatPbr;\nvarying vec4 vMatPbr;\n${partAttr}`
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvMatPbr = aMatPbr;'
      );

    if (protectAccentPart) {
      shader.vertexShader = shader.vertexShader.replace(
        '#ifdef USE_INSTANCING_COLOR\n\tvColor.rgb *= instanceColor.rgb;\n#endif',
        '#ifdef USE_INSTANCING_COLOR\n\tvColor.rgb *= mix(instanceColor.rgb, vec3(1.0), step(0.5, aPart));\n#endif'
      );
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec4 vMatPbr;'
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = clamp(vMatPbr.y, 0.04, 1.0);'
      )
      .replace(
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\nmetalnessFactor = clamp(vMatPbr.x, 0.0, 1.0);'
      )
      .replace(
        'mapN.xy *= normalScale;',
        'mapN.xy *= normalScale * vMatPbr.z;'
      )
      .replace(
        'irradiance += getIBLIrradiance( geometryNormal );',
        'irradiance += getIBLIrradiance( geometryNormal ) * vMatPbr.w;'
      )
      .replace(
        'radiance += iblRadiance;',
        'radiance += iblRadiance * vMatPbr.w;'
      );
  };
  return mat;
}

/**
 * Builds a single two-part sculpted rotary knob + cap or pointer bar BufferGeometry.
 * Body vertices have `aPart = 0.0` (tinted by `instanceColor` if provided, or `bodyColor`),
 * cap/pointer vertices have `aPart = 1.0` (pure silver/gold/chrome vertex color).
 */
export function buildTwoPartKnobGeometry(knobSpec = {}) {
  const {
    skirtRadius = 0.52,
    bodyRadius = 0.38,
    height = 0.52,
    radialSegments = 32,
    bodyColor = 0xffffff,
    bodyRoughness = 0.38,
    bodyMetalness = 0.38,
    bodyNormalWeight = 0.0,
    bodyEnvIntensity = 0.85,
    capType = 'cap', // 'cap' | 'pointer' | 'none'
    capColor = 0xd8e0e8,
    capRoughness = 0.22,
    capMetalness = 0.90,
    capEnvIntensity = 1.15,
    capRadiusTop = null,
    capRadiusBottom = null,
    capHeight = 0.08,
    capZOffset = null,
    pointerWidth = 0.12,
    pointerLength = 0.82,
    pointerHeight = 0.10,
    pointerZOffset = null,
  } = knobSpec;

  const parts = [];
  const rawBody = createSculptedKnobGeometry({ skirtRadius, bodyRadius, height, radialSegments });
  parts.push(normalizePartGeometry(rawBody, null, {
    color: bodyColor,
    metalness: bodyMetalness,
    roughness: bodyRoughness,
    normalWeight: bodyNormalWeight,
    envIntensity: bodyEnvIntensity,
    partFlag: 0.0,
  }));
  rawBody.dispose();

  if (capType === 'cap') {
    const rTop = capRadiusTop ?? bodyRadius * 0.63;
    const rBot = capRadiusBottom ?? bodyRadius * 0.68;
    const rawCap = new THREE.CylinderGeometry(rTop, rBot, capHeight, 24);
    rawCap.rotateX(Math.PI * 0.5);
    const zOff = capZOffset ?? (height - 0.01);
    parts.push(normalizePartGeometry(rawCap, makeTransformMatrix({ z: zOff }), {
      color: capColor,
      metalness: capMetalness,
      roughness: capRoughness,
      normalWeight: 0.0,
      envIntensity: capEnvIntensity,
      partFlag: 1.0,
    }));
    rawCap.dispose();
  } else if (capType === 'pointer') {
    const rawPtr = new THREE.BoxGeometry(pointerWidth, pointerLength, pointerHeight);
    const zOff = pointerZOffset ?? height;
    parts.push(normalizePartGeometry(rawPtr, makeTransformMatrix({ z: zOff }), {
      color: capColor,
      metalness: capMetalness,
      roughness: capRoughness,
      normalWeight: 0.0,
      envIntensity: capEnvIntensity,
      partFlag: 1.0,
    }));
    rawPtr.dispose();
  }

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    throw new Error('buildTwoPartKnobGeometry: mergeGeometries returned null');
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Builds an indicator geometry (micro-LED dome, faceted ruby jewel, or lit broadcast push-button)
 * with subtle vertex-color facet shading so HDR `MeshBasicMaterial({ toneMapped: false })` still reads 3D.
 */
function buildIndicatorGeometry(indicatorSpec = {}) {
  const shape = indicatorSpec.shape || 'sphere';
  let geo;
  if (shape === 'jewel') {
    const raw = new THREE.IcosahedronGeometry(indicatorSpec.radius ?? 0.24, indicatorSpec.detail ?? 1);
    geo = raw.index ? raw.toNonIndexed() : raw.clone();
    raw.dispose();
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 3) {
      const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      const facetHash = Math.abs(Math.sin((i + 1) * 12.9898) * 43758.5453) % 1;
      const shade = 0.62 + 0.30 * Math.max(0, cz / (indicatorSpec.radius ?? 0.24)) + 0.14 * facetHash;
      for (let k = 0; k < 3; k++) {
        const o = (i + k) * 3;
        colors[o] = shade;
        colors[o + 1] = shade * 0.96;
        colors[o + 2] = shade * 0.96;
      }
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return geo;
  }

  if (shape === 'box') {
    const raw = new THREE.BoxGeometry(
      indicatorSpec.width ?? 0.92,
      indicatorSpec.height ?? 0.46,
      indicatorSpec.depth ?? 0.26
    );
    geo = raw.index ? raw.toNonIndexed() : raw.clone();
    raw.dispose();
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal;
    const colors = new Float32Array(nrm.count * 3);
    for (let i = 0; i < nrm.count; i++) {
      const nz = nrm.getZ(i);
      const ny = nrm.getY(i);
      const shade = nz > 0.5 ? 1.0 : (ny > 0.5 ? 0.72 : 0.54);
      const o = i * 3;
      colors[o] = shade;
      colors[o + 1] = shade;
      colors[o + 2] = shade;
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return geo;
  }

  const raw = new THREE.SphereGeometry(indicatorSpec.radius ?? 0.085, 16, 12);
  geo = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const colors = new Float32Array(nrm.count * 3);
  for (let i = 0; i < nrm.count; i++) {
    const nz = Math.max(0, nrm.getZ(i));
    const shade = 0.60 + 0.40 * nz;
    const o = i * 3;
    colors[o] = shade;
    colors[o + 1] = shade;
    colors[o + 2] = shade;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

/**
 * Builds a batched, photorealistic oscilloscope chassis into at most 4 non-CRT draws:
 *   Draw 1: `mergedStaticChassis` (studio wall, bench, cabinet, feet, bezel/hood, ears, handles,
 *           rails, rings, wheel, BNCs, bolts, toggles, dark pushbuttons, extra static hardware)
 *   Draw 2: `faceplateMesh` (UV-locked HiDPI front-panel silkscreen / backlit dial glass)
 *   Draw 3: `knobsInst` (single InstancedMesh of two-part sculpted knobs + caps/pointers)
 *   Draw 4: `indicatorsInst` (optional single InstancedMesh of HDR live-updatable LEDs/jewels/lit keys)
 */
export function buildBatchedScopeChassis(scene, renderer, spec = {}, options = {}) {
  const staticParts = [];
  const pushPart = (rawGeo, matrix, style, disposeRaw = true) => {
    const norm = normalizePartGeometry(rawGeo, matrix, style);
    if (norm) staticParts.push(norm);
    if (disposeRaw && rawGeo) rawGeo.dispose();
  };

  // --- Draw 1: Merged Static Vertex-Colored PBR Chassis ---
  const metalPbr = createInstrumentMetalPBR(renderer, {
    style: spec.metalStyle || 'tek-anodized',
    repeatX: spec.metalRepeatX ?? 5,
    repeatY: spec.metalRepeatY ?? 2,
  });

  // Studio back wall
  pushPart(
    new THREE.PlaneGeometry(spec.wallWidth ?? 72, spec.wallHeight ?? 34),
    makeTransformMatrix({ x: 0, y: 0, z: spec.wallZ ?? -4.6 }),
    {
      color: spec.wallColor ?? 0x090b0f,
      roughness: 0.92,
      metalness: 0.06,
      normalWeight: 0.0,
      envIntensity: 0.16,
    }
  );

  // Studio bench surface beneath chassis
  pushPart(
    new THREE.PlaneGeometry(spec.benchWidth ?? 72, spec.benchDepth ?? 22),
    makeTransformMatrix({ x: 0, y: spec.benchY ?? -4.05, z: spec.benchZ ?? 1.5, rx: -Math.PI * 0.5 }),
    {
      color: spec.benchColor ?? 0x0b0c10,
      roughness: 0.62,
      metalness: 0.14,
      normalWeight: 0.0,
      envIntensity: 0.25,
    }
  );

  // Main metal cabinet box
  if (spec.cabinet) {
    const cab = spec.cabinet;
    pushPart(
      new THREE.BoxGeometry(cab.width ?? 22.4, cab.height ?? 7.6, cab.depth ?? 2.2),
      makeTransformMatrix({ x: cab.x ?? 0, y: cab.y ?? 0, z: cab.z ?? -1.14 }),
      {
        color: cab.color ?? 0xb8ccd8,
        roughness: cab.roughness ?? spec.chassisRoughness ?? 0.50,
        metalness: cab.metalness ?? spec.chassisMetalness ?? 0.36,
        normalWeight: cab.normalWeight ?? 1.0,
        envIntensity: cab.envIntensity ?? 0.55,
      }
    );
  }

  // Isolator feet grounding benchtop scopes onto studio bench
  if (spec.feet?.length) {
    for (const f of spec.feet) {
      pushPart(
        new THREE.BoxGeometry(f.width ?? 1.4, f.height ?? 0.26, f.depth ?? 1.6),
        makeTransformMatrix(f),
        {
          color: f.color ?? 0x15181c,
          roughness: f.roughness ?? 0.72,
          metalness: f.metalness ?? 0.12,
          normalWeight: 0.0,
          envIntensity: f.envIntensity ?? 0.28,
        }
      );
    }
  }

  // Deeply beveled CRT bezel / hood
  if (spec.bezel) {
    const bz = spec.bezel;
    const rawBezel = createCrtBezelGeometry({
      shape: bz.shape || 'circle',
      innerRadius: bz.innerRadius ?? 2.15,
      outerRadius: bz.outerRadius ?? 2.48,
      innerW: bz.innerW ?? 4.98,
      innerH: bz.innerH ?? 3.98,
      outerW: bz.outerW ?? 5.76,
      outerH: bz.outerH ?? 4.76,
      cornerRadius: bz.cornerRadius ?? 0.26,
      depth: bz.depth ?? 0.46,
    });
    pushPart(
      rawBezel,
      makeTransformMatrix({ x: bz.x ?? 0, y: bz.y ?? 0, z: bz.z ?? -0.02 }),
      {
        color: bz.color ?? 0x161a20,
        roughness: bz.roughness ?? 0.54,
        metalness: bz.metalness ?? 0.18,
        normalWeight: bz.normalWeight ?? 0.18,
        envIntensity: bz.envIntensity ?? 0.55,
      }
    );
  }

  // Trim rails / dial window frames / rack ears
  for (const r of spec.rails || []) {
    pushPart(
      new THREE.BoxGeometry(r.width ?? 1, r.height ?? 1, r.depth ?? 1),
      makeTransformMatrix(r),
      {
        color: r.color ?? 0xe2e6ee,
        roughness: r.roughness ?? 0.16,
        metalness: r.metalness ?? 0.95,
        normalWeight: r.normalWeight ?? 0.0,
        envIntensity: r.envIntensity ?? 1.35,
      }
    );
  }
  for (const ear of spec.rackEars || []) {
    pushPart(
      new THREE.BoxGeometry(ear.width ?? 1.85, ear.height ?? 7.2, ear.depth ?? 0.35),
      makeTransformMatrix(ear),
      {
        color: ear.color ?? 0x1b1f25,
        roughness: ear.roughness ?? 0.48,
        metalness: ear.metalness ?? 0.58,
        normalWeight: ear.normalWeight ?? 0.20,
        envIntensity: ear.envIntensity ?? 0.72,
      }
    );
  }

  // Rackmount side U-handles (zero extra draw calls)
  for (const h of spec.handles || []) {
    const r = h.barRadius ?? 0.095;
    const hh = h.height ?? 4.2;
    const dp = h.depth ?? 0.78;
    const dir = h.side ?? (h.x < 0 ? -1 : 1);
    const matStyle = {
      color: h.color ?? 0xc8d0da,
      roughness: h.roughness ?? 0.24,
      metalness: h.metalness ?? 0.90,
      normalWeight: 0.0,
      envIntensity: h.envIntensity ?? 1.15,
    };
    const barGeo = new THREE.CylinderGeometry(r, r, hh, 12);
    pushPart(barGeo, makeTransformMatrix({ x: h.x, y: h.y, z: h.z + dp }), matStyle);
    const postGeo = new THREE.CylinderGeometry(r * 0.92, r * 0.92, dp, 12);
    postGeo.rotateX(Math.PI * 0.5);
    pushPart(postGeo, makeTransformMatrix({ x: h.x + dir * 0.0, y: h.y + hh * 0.46, z: h.z + dp * 0.5 }), matStyle, false);
    pushPart(postGeo, makeTransformMatrix({ x: h.x + dir * 0.0, y: h.y - hh * 0.46, z: h.z + dp * 0.5 }), matStyle, true);
  }

  // Circular chrome/gold trim rings & jewel bezels
  for (const rg of spec.rings || []) {
    pushPart(
      new THREE.TorusGeometry(rg.radius ?? 2.12, rg.tube ?? 0.05, rg.radialSegments ?? 14, rg.tubularSegments ?? 64),
      makeTransformMatrix(rg),
      {
        color: rg.color ?? 0xe2e6ee,
        roughness: rg.roughness ?? 0.18,
        metalness: rg.metalness ?? 0.94,
        normalWeight: rg.normalWeight ?? 0.0,
        envIntensity: rg.envIntensity ?? 1.25,
      }
    );
  }

  // Horizontal gyro-touch tuning thumbwheels (e.g. Marantz 2130)
  for (const w of spec.wheels || []) {
    const rawWheel = new THREE.CylinderGeometry(w.radius ?? 0.62, w.radius ?? 0.62, w.width ?? 2.3, w.radialSegments ?? 36);
    rawWheel.rotateZ(Math.PI * 0.5);
    pushPart(rawWheel, makeTransformMatrix(w), {
      color: w.color ?? 0xdec89c,
      roughness: w.roughness ?? 0.24,
      metalness: w.metalness ?? 0.88,
      normalWeight: w.normalWeight ?? 0.22,
      envIntensity: w.envIntensity ?? 1.20,
    });
  }

  // Recessed BNC bayonet barrels (shared prototype disposed once)
  if (spec.bncs?.length) {
    const bncProto = createBncPrototypeGeometry();
    for (const b of spec.bncs) {
      pushPart(bncProto, makeTransformMatrix(b), {
        color: b.color ?? 0xd8e0e8,
        roughness: b.roughness ?? 0.22,
        metalness: b.metalness ?? 0.90,
        normalWeight: 0.0,
        envIntensity: b.envIntensity ?? 1.15,
      }, false);
    }
    bncProto.dispose();
  }

  // Mounting bolts / hood thumbscrews
  if (spec.bolts?.length) {
    for (const bl of spec.bolts) {
      const g = new THREE.CylinderGeometry(bl.radius ?? 0.16, bl.radius ?? 0.16, bl.height ?? 0.18, bl.segments ?? 6);
      g.rotateX(Math.PI * 0.5);
      pushPart(g, makeTransformMatrix(bl), {
        color: bl.color ?? 0xc8d0d8,
        roughness: bl.roughness ?? 0.28,
        metalness: bl.metalness ?? 0.88,
        normalWeight: 0.0,
        envIntensity: bl.envIntensity ?? 1.05,
      });
    }
  }

  // Vintage bat-handle toggle switches
  if (spec.toggles?.length) {
    const togProto = createTogglePrototypeGeometry();
    for (const tg of spec.toggles) {
      pushPart(togProto, makeTransformMatrix(tg), {
        color: tg.color ?? 0xd0d6de,
        roughness: tg.roughness ?? 0.26,
        metalness: tg.metalness ?? 0.88,
        normalWeight: 0.0,
        envIntensity: tg.envIntensity ?? 1.10,
      }, false);
    }
    togProto.dispose();
  }

  // Unlit dark push-button keycaps / switch bezels
  if (spec.buttons?.length) {
    for (const btn of spec.buttons) {
      pushPart(
        new THREE.BoxGeometry(btn.width ?? 0.92, btn.height ?? 0.46, btn.depth ?? 0.26),
        makeTransformMatrix(btn),
        {
          color: btn.color ?? 0x262d36,
          roughness: btn.roughness ?? 0.42,
          metalness: btn.metalness ?? 0.22,
          normalWeight: 0.0,
          envIntensity: btn.envIntensity ?? 0.65,
        }
      );
    }
  }

  // Optional custom static geometry parts
  if (spec.extraParts?.length) {
    for (const ep of spec.extraParts) {
      pushPart(ep.geometry, makeTransformMatrix(ep), {
        color: ep.color ?? 0xd0d6de,
        roughness: ep.roughness ?? 0.40,
        metalness: ep.metalness ?? 0.50,
        normalWeight: ep.normalWeight ?? 0.0,
        envIntensity: ep.envIntensity ?? 0.75,
      }, ep.ownGeometry !== false);
    }
  }

  const mergedStaticGeo = mergeGeometries(staticParts, false);
  for (const g of staticParts) g.dispose();
  if (!mergedStaticGeo) {
    metalPbr.dispose();
    throw new Error('buildBatchedScopeChassis: mergeGeometries returned null for static chassis');
  }
  mergedStaticGeo.computeBoundingSphere();

  const staticMat = createPerPartPbrMaterial({
    normalMap: metalPbr.normalMap,
    normalScale: spec.normalScale ?? 0.24,
    roughness: spec.chassisRoughness ?? 0.50,
    metalness: spec.chassisMetalness ?? 0.36,
    envMapIntensity: 1.0,
    protectAccentPart: false,
    cacheKey: `scope-static-${spec.metalStyle || 'tek'}`,
  });

  const mergedStaticChassis = new THREE.Mesh(mergedStaticGeo, staticMat);
  mergedStaticChassis.name = 'scopeStaticChassis';
  scene.add(mergedStaticChassis);

  // --- Draw 2: UV-Locked HiDPI Front-Panel Faceplate Decal Plane ---
  let faceplateMesh = null;
  let plateGeo = null;
  let plateMat = null;
  let plateTex = null;
  if (typeof spec.drawFaceplate === 'function') {
    plateTex = createFaceplateLegendTexture(
      renderer,
      spec.plateTexWidth ?? spec.plateWidthPx ?? 2048,
      spec.plateTexHeight ?? spec.plateHeightPx ?? 720,
      spec.drawFaceplate
    );
    plateGeo = new THREE.PlaneGeometry(spec.plateWidth ?? 21.8, spec.plateHeight ?? 7.2);
    const hasEmissive = spec.plateEmissive !== null && spec.plateEmissive !== undefined;
    plateMat = new THREE.MeshStandardMaterial({
      map: plateTex,
      ...(spec.plateNormalScale > 0 ? {
        normalMap: metalPbr.normalMap,
        normalScale: new THREE.Vector2(spec.plateNormalScale, spec.plateNormalScale),
      } : {}),
      ...(hasEmissive ? {
        emissiveMap: plateTex,
        emissive: new THREE.Color(spec.plateEmissive),
        emissiveIntensity: spec.plateEmissiveIntensity ?? 1.15,
      } : {}),
      transparent: spec.plateTransparent !== false,
      roughness: spec.plateRoughness ?? 0.48,
      metalness: spec.plateMetalness ?? 0.32,
      envMapIntensity: spec.plateEnvIntensity ?? 0.55,
    });

    // Optional UV region mask for unified faceplates (e.g. Marantz upper backlit dial + lower matte ink strip)
    if (spec.plateEmissiveRegion || spec.plateRoughnessRegion) {
      const er = spec.plateEmissiveRegion;
      const rr = spec.plateRoughnessRegion;
      plateMat.customProgramCacheKey = () => `scope-plate-mask-${er ? 1 : 0}-${rr ? 1 : 0}`;
      plateMat.onBeforeCompile = (shader) => {
        if (er) {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
            {
              float emMask = step(${er.xMin.toFixed(4)}, vMapUv.x) * step(vMapUv.x, ${er.xMax.toFixed(4)})
                           * step(${er.yMin.toFixed(4)}, vMapUv.y) * step(vMapUv.y, ${er.yMax.toFixed(4)});
              totalEmissiveRadiance *= emMask;
            }`
          );
        }
        if (rr) {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            {
              float rMask = step(${rr.xMin.toFixed(4)}, vMapUv.x) * step(vMapUv.x, ${rr.xMax.toFixed(4)})
                          * step(${rr.yMin.toFixed(4)}, vMapUv.y) * step(vMapUv.y, ${rr.yMax.toFixed(4)});
              roughnessFactor = mix(roughnessFactor, ${(rr.roughness ?? 0.12).toFixed(4)}, rMask);
            }`
          );
        }
      };
    }

    faceplateMesh = new THREE.Mesh(plateGeo, plateMat);
    faceplateMesh.name = 'scopeFaceplate';
    faceplateMesh.position.set(spec.plateX ?? 0, spec.plateY ?? 0, spec.plateZ ?? -0.02);
    scene.add(faceplateMesh);
  }

  // --- Draw 3: Instanced Two-Part Sculpted Knobs + Caps / Pointers ---
  let knobsInst = null;
  let knobGeo = null;
  let knobMat = null;
  if (spec.knobs?.length) {
    const kSpec = spec.knobSpec || {};
    const hasPerInstanceColor = spec.knobs.some((k) => k.color !== undefined);
    knobGeo = buildTwoPartKnobGeometry({
      ...kSpec,
      bodyColor: hasPerInstanceColor ? 0xffffff : (kSpec.bodyColor ?? 0x252d36),
    });
    knobMat = createPerPartPbrMaterial({
      normalMap: null,
      normalScale: 0.0,
      roughness: kSpec.bodyRoughness ?? 0.36,
      metalness: kSpec.bodyMetalness ?? 0.38,
      envMapIntensity: 1.0,
      protectAccentPart: hasPerInstanceColor,
      cacheKey: `scope-knobs-${options.cacheId || spec.id || 'default'}`,
    });
    knobsInst = new THREE.InstancedMesh(knobGeo, knobMat, spec.knobs.length);
    knobsInst.name = 'scopeKnobs';
    for (let i = 0; i < spec.knobs.length; i++) {
      const k = spec.knobs[i];
      knobsInst.setMatrixAt(i, makeTransformMatrix(k));
      if (hasPerInstanceColor) {
        knobsInst.setColorAt(i, toThreeColor(k.color ?? kSpec.bodyColor ?? 0x252d36, _tmpColor));
      }
    }
    knobsInst.instanceMatrix.needsUpdate = true;
    if (knobsInst.instanceColor) knobsInst.instanceColor.needsUpdate = true;
    scene.add(knobsInst);
  }

  // --- Optional Draw 4: Single InstancedMesh for HDR Live-Updatable Indicators ---
  let indicatorsInst = null;
  let indicatorGeo = null;
  let indicatorMat = null;
  const indicatorCount = spec.indicators?.length || 0;
  if (indicatorCount > 0) {
    indicatorGeo = buildIndicatorGeometry(spec.indicatorSpec || {});
    indicatorMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      toneMapped: false,
    });
    indicatorsInst = new THREE.InstancedMesh(indicatorGeo, indicatorMat, indicatorCount);
    indicatorsInst.name = 'scopeIndicators';
    for (let i = 0; i < indicatorCount; i++) {
      const ind = spec.indicators[i];
      indicatorsInst.setMatrixAt(i, makeTransformMatrix(ind));
      indicatorsInst.setColorAt(i, toThreeColor(ind.color ?? 0x22ff88, _tmpColor));
    }
    indicatorsInst.instanceMatrix.needsUpdate = true;
    if (indicatorsInst.instanceColor) indicatorsInst.instanceColor.needsUpdate = true;
    scene.add(indicatorsInst);
  }

  let disposed = false;

  return {
    mergedStaticChassis,
    faceplateMesh,
    plateMat,
    knobsInst,
    indicatorsInst,
    updateIndicator(idx, colorOrR, g, b) {
      if (disposed || !indicatorsInst || idx < 0 || idx >= indicatorCount) return;
      if (typeof g === 'number' && typeof b === 'number') {
        _tmpColor.setRGB(colorOrR, g, b);
        indicatorsInst.setColorAt(idx, _tmpColor);
      } else {
        indicatorsInst.setColorAt(idx, toThreeColor(colorOrR, _tmpColor));
      }
      if (indicatorsInst.instanceColor) indicatorsInst.instanceColor.needsUpdate = true;
    },
    setPlateEmissiveIntensity(v) {
      if (plateMat && plateMat.emissiveMap) {
        plateMat.emissiveIntensity = v;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (mergedStaticChassis) {
        scene?.remove?.(mergedStaticChassis);
        mergedStaticGeo.dispose();
        staticMat.dispose();
      }
      if (faceplateMesh) {
        scene?.remove?.(faceplateMesh);
        plateGeo?.dispose();
        plateMat?.dispose();
        plateTex?.dispose();
      }
      if (knobsInst) {
        scene?.remove?.(knobsInst);
        knobsInst.dispose?.();
        knobGeo?.dispose();
        knobMat?.dispose();
      }
      if (indicatorsInst) {
        scene?.remove?.(indicatorsInst);
        indicatorsInst.dispose?.();
        indicatorGeo?.dispose();
        indicatorMat?.dispose();
      }
      metalPbr.dispose();
    },
  };
}
