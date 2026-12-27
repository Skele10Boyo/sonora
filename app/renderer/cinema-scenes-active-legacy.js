// Sonora Cinema 3D — Active Legacy Showcase Builder (Ferrofluid Crown Only)
// All 5 banned builders (CERN LHC, Tesla Plasma, Infinity Mirror, Kinetic Chandelier,
// Quantum Bloch) have been hard-purged.
// Zero circular imports: depends ONLY on leaf renderer modules.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SCALE_TIERS } from './audio-ballistics.js';
import { createPlanarReflection, createWetSurfaceMaterial } from './planar-reflection.js';
import { createVolumetricStrataLayer } from './volumetric-strata.js';
import { NavierStokesSolver } from './fluid-solver.js';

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
 * Procedural 2048px (512px when software GL) studio softbox equirectangular reflection texture
 * so liquid chrome ferrofluid spikes catch crisp architectural diffuser bars & warm coil rims.
 */
function createStudioSoftboxEnvTexture(isSoft = false) {
  const w = isSoft ? 512 : 2048;
  const h = isSoft ? 256 : 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#101828');
    bg.addColorStop(0.45, '#070b14');
    bg.addColorStop(0.55, '#04060c');
    bg.addColorStop(1.0, '#020307');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Overhead key softbox arch strip
    ctx.fillStyle = 'rgba(220, 238, 255, 0.92)';
    ctx.fillRect(w * 0.14, h * 0.14, w * 0.72, h * 0.045);

    // Twin vertical rim diffusers (ice blue left, crisp white right)
    const rimL = ctx.createLinearGradient(w * 0.04, 0, w * 0.12, 0);
    rimL.addColorStop(0, 'rgba(90,190,255,0)');
    rimL.addColorStop(0.5, 'rgba(150,220,255,0.88)');
    rimL.addColorStop(1, 'rgba(90,190,255,0)');
    ctx.fillStyle = rimL;
    ctx.fillRect(w * 0.04, h * 0.22, w * 0.08, h * 0.36);

    const rimR = ctx.createLinearGradient(w * 0.88, 0, w * 0.96, 0);
    rimR.addColorStop(0, 'rgba(255,168,82,0)');
    rimR.addColorStop(0.5, 'rgba(255,188,108,0.86)');
    rimR.addColorStop(1, 'rgba(255,168,82,0)');
    ctx.fillStyle = rimR;
    ctx.fillRect(w * 0.88, h * 0.24, w * 0.08, h * 0.34);

    // Warm copper coil bounce horizon spots
    for (let i = 0; i < 8; i++) {
      const gx = ((i + 0.5) / 8) * w;
      const g = ctx.createRadialGradient(gx, h * 0.58, 0, gx, h * 0.58, w * 0.055);
      g.addColorStop(0, 'rgba(255,152,58,0.75)');
      g.addColorStop(1, 'rgba(255,112,28,0)');
      ctx.fillStyle = g;
      ctx.fillRect(gx - w * 0.06, h * 0.48, w * 0.12, h * 0.2);
    }

    // Precision grid hairline ceiling accents
    ctx.fillStyle = 'rgba(180,225,255,0.42)';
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
 * Procedural brushed-copper electromagnetic coil PBR normal & roughness maps.
 */
function createBrushedCopperCoilMaps(isSoft = false) {
  const size = isSoft ? 256 : 1024;
  const nData = new Uint8Array(size * size * 4);
  const rData = new Uint8Array(size * size * 4);
  const rand = mulberry32(99173);

  const rowJitter = new Float32Array(size);
  for (let y = 0; y < size; y++) {
    rowJitter[y] = (rand() - 0.5) * 0.35;
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const wirePhase = v * 28.0 * Math.PI * 2.0;
    const dy = Math.cos(wirePhase) * 0.62 + rowJitter[y] * 0.18;
    const roughWire = 0.20 + 0.14 * Math.abs(Math.sin(wirePhase * 0.5)) + Math.abs(rowJitter[y]) * 0.16;
    for (let x = 0; x < size; x++) {
      const fineBrush = Math.sin((x * 0.08 + y * 2.1)) * 0.05;
      const nx = Math.max(-1, Math.min(1, fineBrush));
      const ny = Math.max(-1, Math.min(1, dy));
      const nz = Math.sqrt(Math.max(0.05, 1.0 - nx * nx - ny * ny));
      const idx = (y * size + x) * 4;
      nData[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      nData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nData[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nData[idx + 3] = 255;

      const rv = Math.round(Math.max(0.14, Math.min(0.46, roughWire + Math.abs(fineBrush) * 0.4)) * 255);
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
// MAGNETIC FERROFLUID CROWN (`cin3d-ferrofluid-crown`, Tier 2 Physical Fluid)
// Unleashed 384x384 Polar Spike Mesh + 96,000 Harmonic Nodal Spray Micro-Droplets
// + 2048px Studio Softbox Env Reflections + High-Res Brushed Copper Coil PBR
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
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  const softboxEnvTex = track(createStudioSoftboxEnvTexture(isSoft));
  const copperPbr = createBrushedCopperCoilMaps(isSoft);
  track(copperPbr.normalMap);
  track(copperPbr.roughnessMap);

  // --- Studio Lighting Rig (7800K ice-blue overhead studio strip + 2700K warm copper coil rim) ---
  const hemiLight = new THREE.HemisphereLight(0x7cc8ff, 0x161210, 1.25);
  scene.add(hemiLight);

  const keyStripLight = new THREE.DirectionalLight(0xc2e6ff, 2.45);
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
    reflectStrength: 0.88,
    roughnessScale: 0.14,
    distortion: 0.005,
    baseColor: new THREE.Color(0x090c12),
    fogColor: new THREE.Color(0x050810),
    fogDensity: 0.021,
    accentLightPos: new THREE.Vector3(-4.5, 3.2, -2.0),
    accentLightColor: new THREE.Color(0xff9e3d),
    secondLightColor: new THREE.Color(0x66c2ff),
  });
  track(benchMatPack.material);

  const benchGeo = track(new THREE.PlaneGeometry(58, 58, 1, 1));
  benchGeo.rotateX(-Math.PI * 0.5);
  const benchMesh = new THREE.Mesh(benchGeo, benchMatPack.material);
  scene.add(benchMesh);

  // --- Shared Module 3: Backlit Studio Vapor Haze ---
  const studioMist = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 3.4, -14.5],
    size: [36, 7.5, 10],
    density: 0.24,
    steps: isSoft ? 12 : 24,
    sunDir: [0.0, 0.38, -0.92],
    primaryColor: 0x163858,
    secondaryColor: 0xff9e3d,
    accentColor: 0x70c4ff,
    opacity: 0.34,
    additive: false,
  }));
  scene.add(studioMist.mesh);

  // --- Composite Hero Base: Precision Machined Electromagnet Dish & Brushed Copper Helmholtz Stator ---
  const apparatusGroup = new THREE.Group();
  apparatusGroup.position.set(0, 0.02, 0);
  scene.add(apparatusGroup);

  const anodizedMat = track(new THREE.MeshStandardMaterial({
    color: 0x1a202c,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughness: 0.28,
    metalness: 0.88,
  }));
  const brassMat = track(new THREE.MeshStandardMaterial({
    color: 0xd9a24e,
    normalMap: copperPbr.normalMap,
    roughnessMap: copperPbr.roughnessMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.26,
    metalness: 0.94,
  }));
  const copperCoilMat = track(new THREE.MeshStandardMaterial({
    color: 0xcf6834,
    normalMap: copperPbr.normalMap,
    roughnessMap: copperPbr.roughnessMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.28,
    metalness: 0.93,
  }));
  const studioStripMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.88, 1.18, 1.52),
  }));
  const indicatorGlowMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.1, 1.18, 0.36),
  }));

  const basePlinth = new THREE.Mesh(track(new THREE.CylinderGeometry(4.55, 4.95, 0.42, 64)), anodizedMat);
  basePlinth.position.y = 0.21;
  apparatusGroup.add(basePlinth);

  const dishRim = new THREE.Mesh(track(new THREE.TorusGeometry(3.72, 0.24, 24, 84)), anodizedMat);
  dishRim.rotation.x = Math.PI * 0.5;
  dishRim.position.y = 0.56;
  apparatusGroup.add(dishRim);

  const brassRing = new THREE.Mesh(track(new THREE.TorusGeometry(4.12, 0.085, 18, 84)), brassMat);
  brassRing.rotation.x = Math.PI * 0.5;
  brassRing.position.y = 0.46;
  apparatusGroup.add(brassRing);

  const basinFloor = new THREE.Mesh(track(new THREE.CylinderGeometry(3.65, 3.65, 0.20, 64)), anodizedMat);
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
  const bobbinGeo = track(new THREE.LatheGeometry(bobbinPts, 32));
  bobbinGeo.rotateZ(Math.PI * 0.5);
  const statorSteelMat = track(new THREE.MeshStandardMaterial({
    color: 0x161b24,
    normalMap: copperPbr.normalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughness: 0.24,
    metalness: 0.94,
  }));
  const statorBobbinMesh = new THREE.InstancedMesh(bobbinGeo, statorSteelMat, STATOR_COUNT);

  const WINDING_TURNS = 9;
  const windingGeo = track(new THREE.TorusGeometry(0.44, 0.036, 12, 32));
  windingGeo.rotateY(Math.PI * 0.5);
  const windingMesh = new THREE.InstancedMesh(windingGeo, copperCoilMat, STATOR_COUNT * WINDING_TURNS);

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
      const off = ((w / (WINDING_TURNS - 1)) - 0.5) * 0.62;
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

  const archFrame = new THREE.Mesh(
    track(new THREE.TorusGeometry(6.8, 0.14, 16, 84, Math.PI)),
    anodizedMat
  );
  archFrame.position.set(0, 0.2, -1.6);
  apparatusGroup.add(archFrame);

  const archDiffuser = new THREE.Mesh(
    track(new THREE.TorusGeometry(6.58, 0.08, 12, 84, Math.PI * 0.84)),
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
    roughness: 0.24,
    metalness: 0.92,
  }));
  const apparatusEmissivesMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uColor0: { value: new THREE.Color(2.1, 1.18, 0.36) },
      uColor1: { value: new THREE.Color(0.88, 1.18, 1.52) },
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
      in float vEmIdx;
      out vec4 fragColor;
      void main() {
        vec3 col = vEmIdx < 0.5 ? uColor0 : uColor1;
        fragColor = vec4(col, 1.0);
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

  // --- Unleashed 384x384 (128x128 soft) Liquid-Chrome Rosensweig Ferrofluid Crown ---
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

      out vec3 vWorldPos;
      out vec3 vNormal;
      out vec2 vUv;
      out float vSpikeHeight;

      float sqr(float x) { return x * x; }
      float safePow(float x, float y) { return pow(max(1e-5, x), y); }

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
                        * (0.42 + 0.58 * safePow(0.5 + 0.5 * cos(theta * 9.0 + uTime * 0.36), 2.0));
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
      uniform sampler2D uSoftboxEnv;
      uniform sampler2D uFluidNormalTex;
      uniform float uHasFluid;

      in vec3 vWorldPos;
      in vec3 vNormal;
      in vec2 vUv;
      in float vSpikeHeight;
      out vec4 fragColor;

      float sqr(float x) { return x * x; }
      float safePow(float x, float y) { return pow(max(1e-5, x), y); }

      vec3 sampleStudioEnv(vec3 R, float centroidShift) {
        vec2 envUv = vec2(atan(R.z, R.x) * 0.15915494 + 0.5, asin(clamp(R.y, -0.999, 0.999)) * 0.31830989 + 0.5);
        vec3 texEnv = texture(uSoftboxEnv, envUv).rgb;
        float y = clamp(R.y, -1.0, 1.0);
        vec3 stripColor = mix(vec3(0.86, 0.94, 1.08), vec3(1.08, 1.02, 0.92), centroidShift * 0.5);
        float archStrip = exp(-sqr((R.z + 0.16) * 14.5)) * smoothstep(0.18, 0.62, y);
        float sideBar = exp(-sqr((abs(R.x) - 0.62) * 11.0)) * smoothstep(0.05, 0.45, y);

        float rimL = safePow(max(0.0, dot(R, normalize(vec3(-0.88, 0.28, -0.32)))), 22.0);
        float rimR = safePow(max(0.0, dot(R, normalize(vec3(0.88, 0.24, -0.34)))), 22.0);
        float keySpot = safePow(max(0.0, dot(R, normalize(vec3(-0.26, 0.86, 0.42)))), 96.0);
        float keySpot2 = safePow(max(0.0, dot(R, normalize(vec3(0.38, 0.80, 0.46)))), 72.0);

        return texEnv * 0.85
          + stripColor * (archStrip * 1.10 + sideBar * 0.45)
          + vec3(1.55, 0.78, 0.24) * (rimL * 1.15 + rimR * 0.95)
          + vec3(1.65, 1.78, 2.05) * (keySpot * (1.25 + uTransient * 0.75) + keySpot2 * 0.68);
      }

      void main() {
        vec3 N = normalize(vNormal);
        if (uHasFluid > 0.5) {
          vec2 flowUv = clamp(
            vUv + vec2(sin(uTime * 0.28 + vUv.y * 6.0), cos(uTime * 0.24 + vUv.x * 6.0)) * 0.015,
            vec2(0.03),
            vec2(0.97)
          );
          vec2 fn = texture(uFluidNormalTex, flowUv).rg * 2.0 - 1.0;
          N = normalize(N + vec3(fn.x * 0.26, 0.0, fn.y * 0.26));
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
        N = normalize(N + vec3(rippleSlope.x, 0.0, rippleSlope.y));

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 R = reflect(-V, N);
        float ndv = clamp(dot(N, V), 0.02, 1.0);

        float fresnel = 0.08 + 0.92 * safePow(1.0 - ndv, 4.2);
        vec3 envRefl = sampleStudioEnv(R, uCentroid);

        float oilPhase = (1.0 - ndv) * 4.5 + vSpikeHeight * 1.25;
        vec3 oilTint = mix(vec3(0.82, 0.86, 0.94), vec3(1.06, 0.92, 0.74), 0.5 + 0.5 * cos(oilPhase));

        vec3 obsidianBase = vec3(0.004, 0.006, 0.011);
        vec3 col = mix(obsidianBase, envRefl * oilTint, fresnel) * uRigGain;

        float troughAO = 0.16 + 0.84 * smoothstep(0.08, 1.15, vSpikeHeight);
        col *= troughAO;

        float apexMask = smoothstep(1.30, 2.35, vSpikeHeight) * safePow(1.0 - ndv, 2.4);
        col += mix(vec3(0.62, 0.78, 1.0), vec3(1.45, 0.82, 0.30), 0.45) * apexMask * (0.42 + uTransient * 0.65);

        fragColor = vec4(clamp(col, vec3(0.0), vec3(4.5)), 1.0);
      }
    `,
  }));

  const ferroCrownMesh = new THREE.Mesh(crownGeo, ferroMat);
  ferroCrownMesh.position.y = 0.44;
  apparatusGroup.add(ferroCrownMesh);

  // --- Unleashed 96,000 (8,192 soft) Harmonic Nodal Spray Micro-Droplets ---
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
    },
    vertexShader: `
      in vec4 aSeed;
      uniform float uTime;
      uniform float uSub;
      uniform float uTransient;
      uniform float uPixelRatio;
      out float vGlow;
      out float vTint;
      float sqr(float x) { return x * x; }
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
      out vec4 fragColor;
      float sqr(float x) { return x * x; }
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d2 = sqr(c.x) + sqr(c.y);
        float core = exp(-d2 * 26.0);
        vec3 col = mix(vec3(0.45, 0.78, 1.25), vec3(1.45, 0.86, 0.36), vTint);
        float densityNorm = uIsSoft > 0.5 ? 0.52 : 0.16;
        fragColor = vec4(clamp(col * core * vGlow * densityNorm * uRigGain, vec3(0.0), vec3(3.0)), 1.0);
      }
    `,
  }));
  const dropletPoints = new THREE.Points(dropGeo, dropMat);
  dropletPoints.frustumCulled = false;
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

  const lookTarget = new THREE.Vector3(0, 1.38, 0);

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
    preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
      if (fluid) {
        ferroMat.uniforms.uFluidNormalTex.value = fluid.normalTexture;
        ferroMat.uniforms.uFluidScalarTex.value = fluid.scalarTexture;
      }
      planarRefl.render(renderer, scene, cam, benchMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, aspect, pixelRatio = 1, stageRig = 0 }) {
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

      dropMat.uniforms.uTime.value = b.simTime;
      dropMat.uniforms.uSub.value = sub;
      dropMat.uniforms.uTransient.value = trans;
      dropMat.uniforms.uPixelRatio.value = Math.max(1, pixelRatio || 1);
      dropMat.uniforms.uRigGain.value = rigGain;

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

      // Stationary Studio Camera Lock (strictly a function of aspect only)
      const camElev = 0.38;
      const dist = framing.distance;
      camera.position.set(
        0.0,
        1.15 + Math.sin(camElev) * dist,
        Math.cos(camElev) * dist
      );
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
