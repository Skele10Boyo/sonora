// Sonora Cinema 3D — Upgrade Queue Batch 3 (Top 5 Museum-Grade Rebuilds — Pass 2 Polished)
// 1. cin3d-kyoto-bamboo-rain — Kyoto Bamboo Rain (Tier 2: AtmosphereSky + PlanarReflection + VolumetricStrata)
// 2. cin3d-venice-canal      — Venice Midnight Canal (Tier 1: Navier-Stokes Fluid + PlanarReflection + AtmosphereSky + VolumetricStrata)
// 3. cin3d-cosmic-web        — Dark Matter Cosmic Web (Tier 1: AtmosphereSky + VolumetricStrata + CinemaCameraRig + 60k Galaxies)
// 4. cin3d-ligo-chirp        — LIGO Gravity Chirp (Tier 1: 180x180 Spacetime Manifold + Binary Black Holes + Navier-Stokes Tidal Swirl)
// 5. cin3d-cern-lhc          — CERN LHC Collision (Tier 1: Cutaway Collider + 32-Sector Diegetic Calorimeter EQ + Lorentz Helices + CrtBeamEngine)

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { createDeepStarfield } from './cinema-particles.js';
import { createAtmosphereSky } from './atmosphere-sky.js';
import { createPlanarReflection, createWetSurfaceMaterial, REFLECTION_EXCLUDE_LAYER } from './planar-reflection.js';
import { createVolumetricStrataLayer } from './volumetric-strata.js';
import { NavierStokesSolver } from './fluid-solver.js';
import { CinemaCameraRig } from './cinema-camera.js';
import { CrtBeamEngine, TRACE_MODES } from './crt-beam-engine.js';

// ============================================================================
// PURE EXPORTED PHYSICS & FRAMING HELPERS (UNIT-TESTABLE IN NODE, ZERO DOM)
// ============================================================================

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
 * Exact shrine garden terrain heightfield for Kyoto Bamboo Rain.
 * Keeps the central stone path flat (y = 0) while rising smoothly into mossy bamboo banks.
 */
export function computeKyotoTerrainHeight(x, z) {
  const pathHalfW = 2.35 + Math.sin(z * 0.14) * 0.25;
  const distPath = Math.max(0, Math.abs(x) - pathHalfW);
  const bankSlope = Math.min(3.6, Math.pow(distPath * 0.22, 1.45) * 2.8);
  const undulation = (Math.sin(x * 0.34 + z * 0.22) * 0.32 + Math.cos(x * 0.52 - z * 0.41) * 0.18) * Math.min(1, distPath * 0.35);
  return bankSlope + undulation;
}

/**
 * Euler-Bernoulli cantilever bending displacement for a swaying bamboo culm.
 * Root (yNorm = 0) is strictly locked at 0; upper canopy bends smoothly proportional to yNorm^2.
 */
export function computeBambooSwayOffset(yNorm, time, windAmp = 0.42, phase = 0) {
  const yn = Math.max(0, Math.min(1.5, Number(yNorm) || 0));
  const bend = yn * yn;
  const gust = Math.sin(time * 0.85 + phase) + 0.36 * Math.sin(time * 1.92 + phase * 1.7);
  const cross = Math.cos(time * 0.63 + phase * 1.3) * 0.45;
  return {
    dx: (bend * windAmp * gust) || 0,
    dz: (bend * windAmp * cross) || 0,
  };
}

/**
 * Multi-directional Gerstner capillary canal swell used for Venetian Gondola bobbing & roll.
 */
export function computeVeniceCanalWave(x, z, time, swellAmp = 0.085) {
  const w1 = Math.sin(z * 0.62 + time * 1.15 + x * 0.18);
  const w2 = Math.cos(x * 0.85 - time * 0.92 + z * 0.34) * 0.55;
  const w3 = Math.sin((x + z) * 1.35 + time * 1.65) * 0.22;
  const y = (w1 + w2 + w3) * swellAmp;
  const pitch = (Math.cos(z * 0.62 + time * 1.15 + x * 0.18) * 0.62) * swellAmp * 0.45;
  const roll = (-Math.sin(x * 0.85 - time * 0.92 + z * 0.34) * 0.85) * swellAmp * 0.55;
  return { y, pitch, roll };
}

/**
 * Navarro-Frenk-White (NFW) dark-matter halo radial density profile:
 * rho(r) = 1 / ((r/rs) * (1 + r/rs)^2), regularized smoothly at the core.
 */
export function computeNfwHaloDensity(r, rs = 1.25) {
  const safeR = Math.max(0.08, Math.abs(Number(r) || 0));
  const safeRs = Math.max(0.1, Number(rs) || 1.25);
  const x = safeR / safeRs;
  return 1.0 / (x * (1.0 + x) * (1.0 + x));
}

/**
 * LIGO inspiraling binary black-hole spacetime height:
 * combines dual Flamm's paraboloid gravitational wells + outgoing quadrupole strain wave h(r, phi, t).
 */
export function computeLigoQuadrupoleStrain(x, z, time = 0, {
  sep = 2.85,
  omega = 0.85,
  wellDepth = 2.95,
  wellRadius = 1.35,
  strainAmp = 0.62,
  kWave = 0.92,
} = {}) {
  const orbitAngle = time * omega;
  const bx1 = Math.cos(orbitAngle) * sep;
  const bz1 = Math.sin(orbitAngle) * sep;
  const bx2 = -bx1;
  const bz2 = -bz1;

  const d1 = Math.hypot(x - bx1, z - bz1);
  const d2 = Math.hypot(x - bx2, z - bz2);
  const well1 = -wellDepth / Math.sqrt(d1 * d1 + wellRadius * wellRadius);
  const well2 = -wellDepth / Math.sqrt(d2 * d2 + wellRadius * wellRadius);

  const r = Math.hypot(x, z);
  const phi = Math.atan2(z, x);
  const spiralEnv = Math.min(1.0, Math.max(0.0, (r - sep * 0.55) / (sep * 1.15)));
  const decay = 1.0 / Math.sqrt(r + 1.85);
  const wave = strainAmp * spiralEnv * decay * Math.cos(2.0 * phi - kWave * r + 2.0 * orbitAngle);

  return {
    y: well1 + well2 + wave,
    strain: wave,
    well: well1 + well2,
    bh1: [bx1, bz1],
    bh2: [bx2, bz2],
  };
}

/**
 * Exact relativistic Lorentz-force helical trajectory in an axial magnetic field B_z.
 * Guaranteed to start at (0, 0, 0) when s = 0, curling clockwise or counter-clockwise by charge sign.
 */
export function computeLorentzHelixPoint(s, {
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
export function computeBatch3CameraFraming(aspect = 16 / 9, {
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

// Helper to create reusable Venice obstacle mask texture (R=obstacle solidity 0..1)
function createVeniceObstacleTexture(mooringPoles) {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    const wz = 14.0 - v * 52.0; // world z from +14 to -38
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const wx = (u - 0.5) * 24.0; // world x from -12 to +12
      let obs = 0.0;

      // Canal stone embankment walls on left & right
      if (Math.abs(wx) > 7.6) {
        obs = Math.max(obs, Math.min(1.0, (Math.abs(wx) - 7.6) * 0.85));
      }

      // Bridge side piers at z = -15.5, |x| > 5.5
      const dzBridge = Math.abs(wz + 15.5);
      if (dzBridge < 2.2 && Math.abs(wx) > 5.5) {
        obs = 1.0;
      }

      // Moored Gondola hull obstacle around (2.15, 0.85)
      const gdx = (wx - 2.15) / 1.05;
      const gdz = (wz - 0.85) / 3.4;
      if (gdx * gdx + gdz * gdz < 1.0) {
        obs = Math.max(obs, 0.92);
      }

      // Mooring poles
      for (let i = 0; i < mooringPoles.length; i++) {
        const p = mooringPoles[i];
        const d = Math.hypot(wx - p.x, wz - p.z);
        if (d < 0.72) {
          obs = Math.max(obs, 1.0 - d / 0.72);
        }
      }

      const idx = (y * size + x) * 4;
      const byte = Math.round(Math.min(1, obs) * 255);
      data[idx] = byte;
      data[idx + 1] = byte;
      data[idx + 2] = byte;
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

// ============================================================================
// 1. KYOTO BAMBOO RAIN (`cin3d-kyoto-bamboo-rain`, Tier 2 Atmospheric/Botanical)
// ============================================================================
export function buildKyotoBambooRainScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const rand = mulberry32(410927);
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x061018);
  scene.fog = new THREE.FogExp2(0x0b1c28, 0.020);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Shared Module 1: Atmospheric Moonlit Sky ---
  const sunDir = new THREE.Vector3(-0.14, 0.27, -0.95).normalize();
  const sky = track(createAtmosphereSky({
    radius: 260,
    sunDir: [sunDir.x, sunDir.y, sunDir.z],
    sunIntensity: 0.85,
    sunDiscSize: 0.036,
    turbidity: 3.0,
    mieG: 0.78,
    horizonHaze: 0.68,
    horizonColor: 0x183848,
    zenithTint: 0x050e1a,
    alpenglowColor: 0x2e6472,
    alpenglowStrength: 0.36,
    starIntensity: 0.45,
    nightFloor: 0.52,
  }));
  scene.add(sky.mesh);

  // --- Lighting Rig (6500K lunar cool fill + 2200K warm lantern hearth) ---
  const hemiLight = new THREE.HemisphereLight(0x5b96b0, 0x0e1c22, 1.15);
  scene.add(hemiLight);

  const moonLight = new THREE.DirectionalLight(0x9cd4f2, 1.75);
  moonLight.position.set(-10, 22, -26);
  scene.add(moonLight);

  const lanternPos = new THREE.Vector3(-2.75, 1.85, 2.35);
  const lanternLight = new THREE.PointLight(0xff9c3b, 16.0, 20.0, 1.6);
  lanternLight.position.copy(lanternPos);
  scene.add(lanternLight);

  const toriiLight = new THREE.PointLight(0xff9234, 24.0, 30.0, 1.45);
  toriiLight.position.set(0.0, 4.4, -10.8);
  scene.add(toriiLight);

  const shrineBackGlow = new THREE.PointLight(0x4698b4, 22.0, 34.0, 1.4);
  shrineBackGlow.position.set(0.0, 3.8, -20.5);
  scene.add(shrineBackGlow);

  const fillLanternR = new THREE.PointLight(0xffa448, 10.5, 18.0, 1.65);
  fillLanternR.position.set(3.35, 2.0, -3.55);
  scene.add(fillLanternR);

  // --- Shared Module 2: Planar Reflection Wet Flagstone Shrine Walkway ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.02,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  const wetMatPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'rain-asphalt',
    rippleIntensity: 1.0,
    reflectStrength: 0.90,
    roughnessScale: 0.22,
    distortion: 0.026,
    baseColor: new THREE.Color(0x0c161c),
    fogColor: new THREE.Color(0x0b1c28),
    fogDensity: 0.020,
    accentLightPos: lanternPos.clone(),
    accentLightColor: new THREE.Color(0xff9c3b),
    secondLightColor: new THREE.Color(0x52a6c4),
  });
  track(wetMatPack.material);

  const pathGeo = track(new THREE.PlaneGeometry(52, 68, 1, 1));
  pathGeo.rotateX(-Math.PI * 0.5);
  const pathMesh = new THREE.Mesh(pathGeo, wetMatPack.material);
  pathMesh.position.set(0, 0.02, -16);
  scene.add(pathMesh);

  // Carved stepping flagstones embedded slightly proud of the wet path
  const stoneGeo = track(new THREE.BoxGeometry(1.0, 0.07, 1.0));
  const stoneMat = track(new THREE.MeshStandardMaterial({
    color: 0x2a363c,
    map: library.basalt.map,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.24,
    metalness: 0.08,
  }));
  const stoneCount = 34;
  const stones = new THREE.InstancedMesh(stoneGeo, stoneMat, stoneCount);
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3();
  const _e = new THREE.Euler();
  for (let i = 0; i < stoneCount; i++) {
    const z = 7.5 - i * 1.15;
    const x = Math.sin(z * 0.22) * 0.48 + (i % 2 === 0 ? -0.52 : 0.52);
    _e.set(0, (rand() - 0.5) * 0.14, 0);
    _q.setFromEuler(_e);
    _s.set(1.25 + rand() * 0.45, 1.0, 0.78 + rand() * 0.26);
    _v.set(x, 0.015, z);
    _m.compose(_v, _q, _s);
    stones.setMatrixAt(i, _m);
  }
  stones.instanceMatrix.needsUpdate = true;
  scene.add(stones);

  // Flanking mossy embankments displaced by exact `computeKyotoTerrainHeight`
  const bankGeo = track(new THREE.PlaneGeometry(68, 66, 72, 64));
  bankGeo.rotateX(-Math.PI * 0.5);
  const bPos = bankGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i);
    const z = bPos.getZ(i) - 15;
    const h = computeKyotoTerrainHeight(x, z);
    const y = Math.abs(x) < 2.25 ? -0.18 : h - 0.06;
    bPos.setXYZ(i, x, y, z);
  }
  bankGeo.computeVertexNormals();
  const mossMat = track(new THREE.MeshStandardMaterial({
    color: 0x1a3829,
    map: library.alpineLimestone.map,
    normalMap: library.alpineLimestone.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.74,
    metalness: 0.04,
  }));
  const bankMesh = new THREE.Mesh(bankGeo, mossMat);
  scene.add(bankMesh);

  // --- Composite Hero 1: 8-Part Carved Granite Tōrō Stone Lantern (FG-Left & MG-Right) ---
  const graniteMat = track(new THREE.MeshStandardMaterial({
    color: 0x525d62,
    map: library.basalt.map,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.58,
    metalness: 0.08,
  }));
  const shojiGlowMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.95, 1.12, 0.36),
  }));

  function buildToroLantern(lx, lz, scale = 1.0) {
    const g = new THREE.Group();
    const gy = Math.max(0.02, computeKyotoTerrainHeight(lx, lz) - 0.05);
    g.position.set(lx, gy, lz);
    g.scale.setScalar(scale);

    const kiso = new THREE.Mesh(track(new THREE.CylinderGeometry(0.56, 0.68, 0.28, 6)), graniteMat);
    kiso.position.y = 0.14;
    g.add(kiso);
    const sao = new THREE.Mesh(track(new THREE.CylinderGeometry(0.21, 0.27, 1.15, 10)), graniteMat);
    sao.position.y = 0.85;
    g.add(sao);
    const chudai = new THREE.Mesh(track(new THREE.CylinderGeometry(0.52, 0.30, 0.24, 6)), graniteMat);
    chudai.position.y = 1.52;
    g.add(chudai);
    const core = new THREE.Mesh(track(new THREE.CylinderGeometry(0.26, 0.26, 0.48, 6)), shojiGlowMat);
    core.position.y = 1.88;
    g.add(core);
    const postGeo = track(new THREE.BoxGeometry(0.065, 0.52, 0.065));
    const posts = new THREE.InstancedMesh(postGeo, graniteMat, 6);
    for (let p = 0; p < 6; p++) {
      const a = (p / 6) * Math.PI * 2;
      _v.set(Math.cos(a) * 0.34, 1.88, Math.sin(a) * 0.34);
      _q.identity();
      _s.set(1, 1, 1);
      _m.compose(_v, _q, _s);
      posts.setMatrixAt(p, _m);
    }
    posts.instanceMatrix.needsUpdate = true;
    g.add(posts);
    const kasa = new THREE.Mesh(track(new THREE.ConeGeometry(0.84, 0.42, 6)), graniteMat);
    kasa.position.y = 2.34;
    g.add(kasa);
    const rim = new THREE.Mesh(track(new THREE.CylinderGeometry(0.76, 0.88, 0.08, 6)), graniteMat);
    rim.position.y = 2.15;
    g.add(rim);
    const hoju = new THREE.Mesh(track(new THREE.SphereGeometry(0.14, 12, 10)), graniteMat);
    hoju.scale.set(1, 1.38, 1);
    hoju.position.y = 2.62;
    g.add(hoju);

    scene.add(g);
    return { group: g, core };
  }

  buildToroLantern(-2.75, 2.35, 1.05);
  buildToroLantern(3.35, -3.55, 0.92);

  // --- Composite Hero 2: 9-Part Vermilion Shrine Torii Gate (Midground Focal Point) ---
  const vermilionMat = track(new THREE.MeshStandardMaterial({
    color: 0xc2281c,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.14, 0.14),
    roughness: 0.26,
    metalness: 0.12,
    emissive: new THREE.Color(0x360805),
    emissiveIntensity: 0.55,
  }));
  const lacquerBlackMat = track(new THREE.MeshStandardMaterial({
    color: 0x15181e,
    roughness: 0.22,
    metalness: 0.38,
  }));
  const goldTrimMat = track(new THREE.MeshStandardMaterial({
    color: 0xe6b454,
    roughness: 0.24,
    metalness: 0.88,
  }));

  const toriiGroup = new THREE.Group();
  toriiGroup.position.set(0, 0.02, -11.4);
  const baseGeo = track(new THREE.CylinderGeometry(0.42, 0.50, 0.85, 16));
  const baseL = new THREE.Mesh(baseGeo, lacquerBlackMat);
  baseL.position.set(-2.55, 0.42, 0);
  const baseR = new THREE.Mesh(baseGeo, lacquerBlackMat);
  baseR.position.set(2.55, 0.42, 0);
  toriiGroup.add(baseL, baseR);

  const pillarGeo = track(new THREE.CylinderGeometry(0.30, 0.36, 6.2, 18));
  const pillarL = new THREE.Mesh(pillarGeo, vermilionMat);
  pillarL.position.set(-2.45, 3.45, 0);
  pillarL.rotation.z = -0.028;
  const pillarR = new THREE.Mesh(pillarGeo, vermilionMat);
  pillarR.position.set(2.45, 3.45, 0);
  pillarR.rotation.z = 0.028;
  toriiGroup.add(pillarL, pillarR);

  const nuki = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 0.34, 0.36)), vermilionMat);
  nuki.position.set(0, 5.15, 0);
  toriiGroup.add(nuki);

  const shimaki = new THREE.Mesh(track(new THREE.BoxGeometry(7.9, 0.42, 0.52)), vermilionMat);
  shimaki.position.set(0, 6.38, 0);
  toriiGroup.add(shimaki);

  const kasagiGeo = track(new THREE.BoxGeometry(8.8, 0.30, 0.72, 24, 1, 1));
  const kPos = kasagiGeo.attributes.position;
  for (let i = 0; i < kPos.count; i++) {
    const kx = kPos.getX(i);
    const ky = kPos.getY(i);
    const lift = Math.pow(Math.abs(kx) / 4.4, 2.3) * 0.62;
    kPos.setY(i, ky + lift);
  }
  kasagiGeo.computeVertexNormals();
  const kasagi = new THREE.Mesh(kasagiGeo, lacquerBlackMat);
  kasagi.position.set(0, 6.72, 0);
  toriiGroup.add(kasagi);

  const plaque = new THREE.Mesh(track(new THREE.BoxGeometry(0.76, 1.05, 0.16)), lacquerBlackMat);
  plaque.position.set(0, 5.76, 0.06);
  const plaqueGold = new THREE.Mesh(track(new THREE.BoxGeometry(0.62, 0.88, 0.19)), goldTrimMat);
  plaqueGold.position.set(0, 5.76, 0.06);
  toriiGroup.add(plaque, plaqueGold);

  const chochinGeo = track(new THREE.SphereGeometry(0.28, 14, 12));
  chochinGeo.scale(1, 1.38, 1);
  const chochinL = new THREE.Mesh(chochinGeo, shojiGlowMat);
  chochinL.position.set(-1.55, 4.52, 0);
  const chochinR = new THREE.Mesh(chochinGeo, shojiGlowMat);
  chochinR.position.set(1.55, 4.52, 0);
  toriiGroup.add(chochinL, chochinR);
  scene.add(toriiGroup);

  // Distant inner sanctuary pagoda silhouette glowing softly beyond the Torii gate
  const sanctGroup = new THREE.Group();
  sanctGroup.position.set(0, 0.25, -24.5);
  const sanctBase = new THREE.Mesh(track(new THREE.BoxGeometry(4.2, 2.2, 3.2)), lacquerBlackMat);
  sanctBase.position.y = 1.1;
  const sanctWindow = new THREE.Mesh(track(new THREE.PlaneGeometry(1.6, 1.1)), shojiGlowMat);
  sanctWindow.position.set(0, 1.35, 1.62);
  const sanctRoof = new THREE.Mesh(track(new THREE.ConeGeometry(3.8, 1.55, 4)), lacquerBlackMat);
  sanctRoof.rotation.y = Math.PI * 0.25;
  sanctRoof.position.y = 2.95;
  sanctGroup.add(sanctBase, sanctWindow, sanctRoof);
  scene.add(sanctGroup);

  // --- Takegaki Bamboo Fence lining the walkway (1 InstancedMesh) ---
  const fenceGeo = track(new THREE.CylinderGeometry(0.055, 0.06, 1.0, 8));
  const fenceMat = track(new THREE.MeshStandardMaterial({
    color: 0x455434,
    roughness: 0.42,
    metalness: 0.06,
  }));
  const fencePieces = [];
  for (const side of [-1, 1]) {
    for (let z = 6.5; z >= -18.5; z -= 2.5) {
      const fx = side * (2.65 + Math.sin(z * 0.14) * 0.25);
      const fy = computeKyotoTerrainHeight(fx, z);
      fencePieces.push({ pos: [fx, fy + 0.65, z], rot: [0, 0, 0], scale: [1.3, 1.35, 1.3] });
      if (z > -18.5) {
        const nz = z - 2.5;
        const nfx = side * (2.65 + Math.sin(nz * 0.14) * 0.25);
        const midX = (fx + nfx) * 0.5;
        const midZ = (z + nz) * 0.5;
        const yawAngle = Math.atan2(nfx - fx, nz - z);
        fencePieces.push({ pos: [midX, fy + 1.05, midZ], rot: [Math.PI * 0.5, yawAngle, 0], scale: [0.95, 2.58, 0.95] });
        fencePieces.push({ pos: [midX, fy + 0.48, midZ], rot: [Math.PI * 0.5, yawAngle, 0], scale: [0.95, 2.58, 0.95] });
      }
    }
  }
  const fenceMesh = new THREE.InstancedMesh(fenceGeo, fenceMat, fencePieces.length);
  fencePieces.forEach((fp, i) => {
    _e.set(fp.rot[0], fp.rot[1], fp.rot[2]);
    _q.setFromEuler(_e);
    _v.set(fp.pos[0], fp.pos[1], fp.pos[2]);
    _s.set(fp.scale[0], fp.scale[1], fp.scale[2]);
    _m.compose(_v, _q, _s);
    fenceMesh.setMatrixAt(i, _m);
  });
  fenceMesh.instanceMatrix.needsUpdate = true;
  scene.add(fenceMesh);

  // --- Instanced Swaying Bamboo Grove (220 tall segmented culms, GPU Euler-Bernoulli sway + exact instanceMatrix for World Normals) ---
  const CULM_COUNT = 220;
  const culmGeo = track(new THREE.CylinderGeometry(0.11, 0.165, 1.0, 10, 14, false));
  culmGeo.translate(0, 0.5, 0);

  const aCulmMeta = new Float32Array(CULM_COUNT * 4); // height, leanX, leanZ, phase
  const bambooSpots = [];

  for (let i = 0; i < CULM_COUNT; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const depthBand = Math.pow(rand(), 0.78);
    const z = 7.2 - depthBand * 44.0;
    const xSpread = 3.05 + Math.pow(rand(), 1.25) * 24.0;
    let cx = side * xSpread + (rand() - 0.5) * 0.9;
    if (Math.hypot(cx - lanternPos.x, z - lanternPos.z) < 1.45) {
      cx -= 1.5;
    }
    const cy = computeKyotoTerrainHeight(cx, z) - 0.12;
    const height = 11.5 + rand() * 11.5;
    const rScale = 0.72 + rand() * 0.68;
    const leanX = -side * (0.28 + rand() * 0.65);
    const leanZ = (rand() - 0.5) * 0.45;
    const phase = rand() * Math.PI * 2;

    aCulmMeta[i * 4] = height;
    aCulmMeta[i * 4 + 1] = leanX;
    aCulmMeta[i * 4 + 2] = leanZ;
    aCulmMeta[i * 4 + 3] = phase;

    bambooSpots.push({ x: cx, y: cy, z, height, rScale, leanX, leanZ, phase });
  }

  culmGeo.setAttribute('aCulmMeta', new THREE.InstancedBufferAttribute(aCulmMeta, 4));

  const bambooMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWindAmp: { value: 0.42 },
      uLanternPos: { value: lanternPos.clone() },
      uLanternIntensity: { value: 1.0 },
      uToriiPos: { value: new THREE.Vector3(0, 4.1, -11.2) },
      uMoonDir: { value: sunDir.clone() },
      uFogColor: { value: new THREE.Color(0x0b1c28) },
      uFogDensity: { value: 0.020 },
      uCentroid: { value: 0.45 },
    },
    vertexShader: `
      attribute vec4 aCulmMeta;
      uniform float uTime;
      uniform float uWindAmp;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vHeightMeters;
      varying float vSeed;

      void main() {
        float yN = position.y;
        float h = aCulmMeta.x;
        float phase = aCulmMeta.w;

        // Bamboo internode ring bulge every ~0.85m
        float nodeWave = sin(yN * h * 7.2 + phase * 2.0);
        float nodeBulge = 1.0 + 0.14 * pow(max(0.0, nodeWave), 8.0);

        vec3 pLocal = vec3(position.x * nodeBulge, yN, position.z * nodeBulge);
        vec4 wp = modelMatrix * instanceMatrix * vec4(pLocal, 1.0);

        // Euler-Bernoulli y^2 cantilever bending + natural inward arch
        float bend = yN * yN;
        float gust = sin(uTime * 0.85 + phase) + 0.36 * sin(uTime * 1.92 + phase * 1.7);
        float crossW = cos(uTime * 0.63 + phase * 1.3) * 0.45;
        wp.x += bend * (aCulmMeta.y * 1.6 + uWindAmp * gust);
        wp.z += bend * (aCulmMeta.z * 1.4 + uWindAmp * crossW);

        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vHeightMeters = yN * h;
        vSeed = phase;

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform vec3 uLanternPos;
      uniform float uLanternIntensity;
      uniform vec3 uToriiPos;
      uniform vec3 uMoonDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uCentroid;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vHeightMeters;
      varying float vSeed;

      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 Lmoon = normalize(uMoonDir);

        float nodePhase = fract(vHeightMeters * 1.15 + vSeed * 0.31);
        float groove = smoothstep(0.0, 0.04, nodePhase) * smoothstep(0.11, 0.05, nodePhase);
        float waxRing = smoothstep(0.06, 0.11, nodePhase) * smoothstep(0.18, 0.12, nodePhase);

        vec3 baseGreen = mix(vec3(0.065, 0.18, 0.14), vec3(0.11, 0.27, 0.19), fract(vSeed * 3.17));
        baseGreen = mix(baseGreen, vec3(0.02, 0.05, 0.04), groove * 0.72);
        baseGreen = mix(baseGreen, vec3(0.20, 0.34, 0.28), waxRing * 0.35);

        float ndl = max(0.0, dot(N, Lmoon));
        vec3 Hmoon = normalize(Lmoon + V);
        float specMoon = pow(max(0.0, dot(N, Hmoon)), 42.0) * 0.72;
        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.0);

        vec3 moonTint = mix(vec3(0.36, 0.68, 0.84), vec3(0.64, 0.88, 0.98), uCentroid);
        vec3 col = baseGreen * (0.34 + 0.92 * ndl * moonTint) + moonTint * (specMoon + fresnel * 0.26);

        vec3 toL = uLanternPos - vWorldPos;
        float distL = length(toL);
        vec3 L1 = toL / max(0.001, distL);
        float atten1 = 1.0 / (1.0 + 0.10 * distL * distL);
        float ndl1 = max(0.0, dot(N, L1));
        vec3 H1 = normalize(L1 + V);
        float spec1 = pow(max(0.0, dot(N, H1)), 28.0) * 0.55;
        col += vec3(1.0, 0.58, 0.20) * uLanternIntensity * atten1 * (baseGreen * 2.2 * ndl1 + spec1 * 0.85);

        vec3 toT = uToriiPos - vWorldPos;
        float distT = length(toT);
        float attenT = 1.0 / (1.0 + 0.045 * distT * distT);
        col += vec3(1.0, 0.45, 0.16) * attenT * max(0.0, dot(N, toT / max(0.001, distT))) * 0.46;

        float camDist = length(cameraPosition - vWorldPos);
        float fogF = 1.0 - exp(-pow(camDist * uFogDensity, 1.32));
        col = mix(col, uFogColor, clamp(fogF, 0.0, 0.92));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));

  const culmMesh = new THREE.InstancedMesh(culmGeo, bambooMat, CULM_COUNT);
  culmMesh.frustumCulled = false;
  for (let i = 0; i < CULM_COUNT; i++) {
    const b = bambooSpots[i];
    _v.set(b.x, b.y, b.z);
    _q.identity();
    _s.set(b.rScale, b.height, b.rScale);
    _m.compose(_v, _q, _s);
    culmMesh.setMatrixAt(i, _m);
  }
  culmMesh.instanceMatrix.needsUpdate = true;
  scene.add(culmMesh);

  // --- Instanced Arching Bamboo Leaf Fronds ---
  const LEAF_COUNT = 640;
  const leafGeo = track(new THREE.PlaneGeometry(1.15, 0.34, 3, 1));
  const lPos = leafGeo.attributes.position;
  for (let i = 0; i < lPos.count; i++) {
    const lx = lPos.getX(i);
    const ly = lPos.getY(i);
    const taper = 1.0 - Math.pow(Math.abs(lx) / 0.58, 1.8);
    lPos.setY(i, ly * Math.max(0.08, taper));
    lPos.setZ(i, -lx * lx * 0.28);
  }
  leafGeo.computeVertexNormals();

  const leafMat = track(new THREE.MeshStandardMaterial({
    color: 0x1d4a38,
    roughness: 0.36,
    metalness: 0.05,
    side: THREE.DoubleSide,
  }));
  const leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, LEAF_COUNT);
  for (let i = 0; i < LEAF_COUNT; i++) {
    const b = bambooSpots[i % bambooSpots.length];
    const hFrac = 0.42 + rand() * 0.52;
    const ly = b.y + b.height * hFrac;
    const lx = b.x + b.leanX * hFrac * hFrac * 1.6 + (rand() - 0.5) * 1.1;
    const lz = b.z + b.leanZ * hFrac * hFrac * 1.4 + (rand() - 0.5) * 1.1;
    _e.set((rand() - 0.5) * 0.7, rand() * Math.PI * 2, -0.35 + (rand() - 0.5) * 0.6);
    _q.setFromEuler(_e);
    _s.set(0.8 + rand() * 1.1, 0.8 + rand() * 0.9, 1.0);
    _v.set(lx, ly, lz);
    _m.compose(_v, _q, _s);
    leafMesh.setMatrixAt(i, _m);
  }
  leafMesh.instanceMatrix.needsUpdate = true;
  scene.add(leafMesh);

  // --- Shared Module 3: Volumetric Ground Mist (`volumetric-strata.js`, exact [x,y,z] array args!) ---
  const mistLayer = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 2.3, -12.0],
    size: [46, 5.4, 34],
    density: 0.32,
    steps: 22,
    sunDir: [sunDir.x, sunDir.y, sunDir.z],
    primaryColor: 0x1f5264,
    secondaryColor: 0xff9c3b,
    accentColor: 0x6fb8cf,
    opacity: 0.42,
    additive: false,
  }));
  scene.add(mistLayer.mesh);

  // --- GPU Falling Rain Streaks (1,800 streaks strictly on REFLECTION_EXCLUDE_LAYER) ---
  const RAIN_COUNT = 1800;
  const rainGeo = track(new THREE.PlaneGeometry(0.022, 0.78));
  const aRainSeed = new Float32Array(RAIN_COUNT * 4);
  for (let i = 0; i < RAIN_COUNT; i++) {
    aRainSeed[i * 4] = (rand() - 0.5) * 34.0;
    aRainSeed[i * 4 + 1] = rand() * 16.0;
    aRainSeed[i * 4 + 2] = 7.5 - rand() * 34.0;
    aRainSeed[i * 4 + 3] = 0.72 + rand() * 0.65;
  }
  rainGeo.setAttribute('aRainSeed', new THREE.InstancedBufferAttribute(aRainSeed, 4));
  const rainMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uFlux: { value: 0 },
      uLanternPos: { value: lanternPos.clone() },
      uToriiPos: { value: new THREE.Vector3(0, 4.1, -11.2) },
    },
    vertexShader: `
      attribute vec4 aRainSeed;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vBright;

      void main() {
        vUv = uv;
        float speed = 13.5 * aRainSeed.w;
        float y = mod(aRainSeed.y - uTime * speed, 16.0);
        float windX = (16.0 - y) * 0.065;
        vec3 center = vec3(aRainSeed.x + windX, y, aRainSeed.z);

        vec3 rawToCam = cameraPosition - center;
        float camDist = max(0.01, length(rawToCam));
        vec3 toCam = rawToCam / camDist;
        vec3 up = normalize(vec3(-0.07, 1.0, 0.0));
        vec3 rawRight = cross(up, toCam);
        float rLen = length(rawRight);
        vec3 right = rLen > 0.001 ? rawRight / rLen : vec3(1.0, 0.0, 0.0);
        vec3 worldPos = center + right * position.x + up * position.y;
        vWorldPos = worldPos;
        vBright = aRainSeed.w;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uFlux;
      uniform vec3 uLanternPos;
      uniform vec3 uToriiPos;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vBright;

      void main() {
        float xFade = smoothstep(0.0, 0.45, vUv.x) * smoothstep(1.0, 0.55, vUv.x);
        float yFade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float dLantern = length(vWorldPos - uLanternPos);
        float dTorii = length(vWorldPos - uToriiPos);
        float warmGlow = 1.0 / (1.0 + 0.18 * dLantern * dLantern) + 0.7 / (1.0 + 0.09 * dTorii * dTorii);

        vec3 col = mix(vec3(0.45, 0.75, 0.90), vec3(1.15, 0.72, 0.34), clamp(warmGlow * 1.15, 0.0, 1.0));
        float alpha = xFade * yFade * (0.20 + 0.26 * clamp(warmGlow, 0.0, 1.0) + uFlux * 0.24) * vBright;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  }));
  const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
  rainMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  rainMesh.frustumCulled = false;
  for (let i = 0; i < RAIN_COUNT; i++) {
    _m.identity();
    rainMesh.setMatrixAt(i, _m);
  }
  rainMesh.instanceMatrix.needsUpdate = true;
  scene.add(rainMesh);

  // --- Expanding Capillary Raindrop Splash Rings on the wet flagstones ---
  const RING_COUNT = 110;
  const ringGeo = track(new THREE.PlaneGeometry(1.0, 1.0));
  ringGeo.rotateX(-Math.PI * 0.5);
  const aRingSeed = new Float32Array(RING_COUNT * 4);
  for (let i = 0; i < RING_COUNT; i++) {
    aRingSeed[i * 4] = (rand() - 0.5) * 10.5;
    aRingSeed[i * 4 + 1] = 7.0 - rand() * 26.0;
    aRingSeed[i * 4 + 2] = rand();
    aRingSeed[i * 4 + 3] = 0.55 + rand() * 0.75;
  }
  ringGeo.setAttribute('aRingSeed', new THREE.InstancedBufferAttribute(aRingSeed, 4));
  const ringMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.35 },
      uLanternPos: { value: lanternPos.clone() },
    },
    vertexShader: `
      attribute vec4 aRingSeed;
      uniform float uTime;
      varying vec2 vUv;
      varying float vLife;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        float life = fract(aRingSeed.z + uTime * (0.65 + aRingSeed.w * 0.35));
        vLife = life;
        float rad = (0.12 + life * 0.62) * aRingSeed.w;
        vec3 wp = vec3(aRingSeed.x + position.x * rad, 0.032, aRingSeed.y + position.z * rad);
        vWorldPos = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform vec3 uLanternPos;
      varying vec2 vUv;
      varying float vLife;
      varying vec3 vWorldPos;

      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float ring = exp(-pow((d - 0.78) * 14.0, 2.0));
        float inner = exp(-pow((d - 0.48) * 18.0, 2.0)) * 0.45;
        float fade = (1.0 - vLife) * smoothstep(0.0, 0.12, vLife);
        float dL = length(vWorldPos - uLanternPos);
        vec3 col = mix(vec3(0.45, 0.78, 0.92), vec3(1.15, 0.72, 0.30), 1.0 / (1.0 + 0.16 * dL * dL));
        float a = (ring + inner) * fade * (0.28 + uEnergy * 0.45);
        gl_FragColor = vec4(col * a, a);
      }
    `,
  }));
  const ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, RING_COUNT);
  ringMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
  ringMesh.frustumCulled = false;
  for (let i = 0; i < RING_COUNT; i++) {
    _m.identity();
    ringMesh.setMatrixAt(i, _m);
  }
  ringMesh.instanceMatrix.needsUpdate = true;
  scene.add(ringMesh);

  const lookTarget = new THREE.Vector3(0, 2.55, -11.4);
  const godRayOrigin = new THREE.Vector2(0.5, 0.72);

  return {
    id: 'kyoto-bamboo-rain',
    scaleTier: SCALE_TIERS.TIER_2_MEDIUM,
    cameraConfig: { fov: 46, near: 0.15, far: 380, minDist: 8.4, maxDist: 16.0, baseDist: 10.6 },
    bloomConfig: { strength: 0.52, radius: 0.42, threshold: 0.96 },
    getSceneMetrics: () => ({
      heroType: 'kyoto-bamboo-shrine',
      bambooCulms: CULM_COUNT,
      rainStreaks: RAIN_COUNT,
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesAtmosphereSky: true,
    }),
    preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
      planarRefl.render(renderer, scene, cam, pathMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, stageRig = 0 }) {
      const framing = computeBatch3CameraFraming(aspect, {
        heroHalfWidth: 5.8,
        heroHalfHeight: 3.4,
        vFovDeg: 46,
        minDist: 8.6,
        maxDist: 12.2,
      });

      const sub = b.subEnergy ?? 0;
      const flux = b.spectralFlux ?? 0;
      const energy = b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;

      const lanternRigMul = stageRig === 2 ? 1.45 : stageRig === 3 ? 0.78 : stageRig === 1 ? 1.25 : 1.0;
      const moonRigMul = stageRig === 3 ? 1.35 : stageRig === 1 ? 0.75 : 1.0;

      const candleBreath = 1.0 + Math.sin(b.time * 4.3) * 0.08 + Math.sin(b.time * 9.7) * 0.04;
      const lanternPower = (1.0 + sub * 1.15 + flux * 0.65) * candleBreath * lanternRigMul;
      lanternLight.intensity = 15.5 * lanternPower;
      toriiLight.intensity = (22.0 + sub * 16.0 + flux * 8.0) * lanternRigMul;
      shrineBackGlow.intensity = (20.0 + energy * 12.0) * moonRigMul;
      fillLanternR.intensity = 10.0 * lanternPower;
      moonLight.intensity = (1.65 + energy * 0.55) * moonRigMul;

      shojiGlowMat.color.setRGB(
        (1.85 + sub * 0.95 + flux * 0.45) * candleBreath,
        (1.04 + sub * 0.52 + flux * 0.28) * candleBreath,
        (0.34 + sub * 0.20) * candleBreath
      );

      const sway = Math.sin(b.time * 1.15) * (0.06 + energy * 0.08);
      chochinL.rotation.z = sway;
      chochinR.rotation.z = -sway * 0.85;

      wetMatPack.uniforms.uTime.value = b.time;
      wetMatPack.uniforms.uRippleIntensity.value = 0.82 + sub * 0.85 + flux * 0.55;
      wetMatPack.uniforms.uAudioEnergy.value = 0.45 + sub * 0.85 + flux * 0.45;
      wetMatPack.uniforms.uReflectStrength.value = 0.88 + (1.0 - energy * 0.15) * 0.10;

      bambooMat.uniforms.uTime.value = b.simTime;
      bambooMat.uniforms.uWindAmp.value = 0.32 + energy * 0.42 + flux * 0.25;
      bambooMat.uniforms.uLanternIntensity.value = lanternPower;
      bambooMat.uniforms.uCentroid.value = centroid;

      mistLayer.uniforms.uTime.value = b.simTime;
      mistLayer.uniforms.uAudioEnergy.value = 0.38 + energy * 0.85;
      mistLayer.uniforms.uHighShimmer.value = flux;
      mistLayer.uniforms.uOpacity.value = 0.36 + (1.0 - flux * 0.18) * 0.12 + sub * 0.12;
      mistLayer.uniforms.uPrimaryColor.value.setRGB(
        0.10 + centroid * 0.10,
        0.28 + centroid * 0.16,
        0.38 + centroid * 0.18
      );

      rainMat.uniforms.uTime.value = b.simTime;
      rainMat.uniforms.uFlux.value = flux;
      ringMat.uniforms.uTime.value = b.simTime;
      ringMat.uniforms.uEnergy.value = 0.35 + sub * 0.85 + flux * 0.55;

      // Always keep camera cleanly behind FG Tōrō lantern & outside path obstruction across 4:3..32:9
      const camYaw = Math.sin(b.slowTime * 0.18) * 0.08 + yaw * 0.34;
      const camPitch = Math.cos(b.slowTime * 0.15) * 0.03 + pitch * 0.20;
      const camZ = Math.max(8.8, 1.8 + framing.distance * 0.76);
      camera.position.set(
        Math.sin(camYaw) * 2.0 + b.tremorX * 0.35,
        2.15 + camPitch * 1.4 + Math.sin(b.slowTime * 0.35) * 0.08 + b.tremorY * 0.25,
        camZ
      );
      lookTarget.set(Math.sin(camYaw) * 0.55, 2.75 + camPitch * 0.9, -11.4);
      camera.lookAt(lookTarget);
      camera.updateMatrixWorld();

      sky.projectGodRayOrigin(camera, godRayOrigin);
      const grVis = Number.isFinite(godRayOrigin.visibility) ? godRayOrigin.visibility : 1.0;
      return {
        godRayX: Number.isFinite(godRayOrigin.x) ? godRayOrigin.x : 0.46,
        godRayY: Number.isFinite(godRayOrigin.y) ? godRayOrigin.y : 0.66,
        godRayStrength: (0.20 + flux * 0.22 + energy * 0.10) * moonRigMul * grVis,
        godRayColor: 0x8cd1f5,
        godRayDecay: 0.955,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// 2. VENICE MIDNIGHT CANAL (`cin3d-venice-canal`, Tier 1 Architectural/Maritime)
// ============================================================================
export function buildVeniceCanalScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const rand = mulberry32(904218);
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x040a16);
  scene.fog = new THREE.FogExp2(0x071326, 0.0145);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Shared Module 1: Midnight Adriatic Starry Sky ---
  const moonDir = new THREE.Vector3(0.08, 0.34, -0.94).normalize();
  const sky = track(createAtmosphereSky({
    radius: 320,
    sunDir: [moonDir.x, moonDir.y, moonDir.z],
    sunIntensity: 0.82,
    sunDiscSize: 0.028,
    turbidity: 2.2,
    mieG: 0.76,
    horizonHaze: 0.56,
    horizonColor: 0x162e54,
    zenithTint: 0x030816,
    alpenglowColor: 0x2c4b78,
    alpenglowStrength: 0.28,
    starIntensity: 0.90,
    nightFloor: 0.44,
  }));
  scene.add(sky.mesh);

  const stars = track(createDeepStarfield({ count: 2200, radius: 240, galaxyTilt: 0.35 }));
  scene.add(stars.mesh);

  // --- Lighting Rig (7200K moonlight + 2600K warm Venetian tungsten lanterns) ---
  const hemiLight = new THREE.HemisphereLight(0x5b82ba, 0x0d1524, 1.05);
  scene.add(hemiLight);

  const moonLight = new THREE.DirectionalLight(0x9bc4f5, 1.48);
  moonLight.position.set(8, 26, -30);
  scene.add(moonLight);

  const gondolaLampLight = new THREE.PointLight(0xffaa44, 18.0, 18.0, 1.5);
  gondolaLampLight.position.set(1.65, 1.85, 3.0);
  scene.add(gondolaLampLight);

  const bridgeFrontWarm = new THREE.PointLight(0xffb452, 34.0, 28.0, 1.35);
  bridgeFrontWarm.position.set(0, 3.8, -11.5);
  scene.add(bridgeFrontWarm);

  const bridgeApexLight = new THREE.PointLight(0xffb452, 22.0, 26.0, 1.45);
  bridgeApexLight.position.set(0, 5.9, -15.2);
  scene.add(bridgeApexLight);

  const quayLampL = new THREE.PointLight(0xffa038, 18.0, 24.0, 1.55);
  quayLampL.position.set(-7.2, 4.2, -2.5);
  scene.add(quayLampL);

  const quayLampR = new THREE.PointLight(0xffa038, 18.0, 24.0, 1.55);
  quayLampR.position.set(7.2, 4.2, -5.5);
  scene.add(quayLampR);

  // --- Mooring Pole Coordinates (shared by 3D geometry & Fluid obstacleTex!) ---
  const mooringPoles = [
    { x: -6.4, z: 5.5, h: 3.1 },
    { x: -6.1, z: 2.2, h: 2.85 },
    { x: -6.5, z: -4.2, h: 3.0 },
    { x: -6.3, z: -9.8, h: 2.9 },
    { x: 6.3, z: 5.2, h: 3.15 },
    { x: 5.9, z: 2.4, h: 2.85 },
    { x: 6.4, z: -3.2, h: 3.0 },
    { x: 6.2, z: -8.6, h: 2.9 },
    { x: 4.35, z: 2.6, h: 2.75 }, // gondola hitch pole
  ];

  // --- Shared Module 2: True 7-Pass GPU Navier-Stokes Fluid Solver (`fluid-solver.js`) ---
  const obstacleTex = track(createVeniceObstacleTexture(mooringPoles));
  const fluid = options.renderer
    ? track(new NavierStokesSolver(options.renderer, {
        profile: 'ocean',
        aspect: 0.72,
        qualityTier: options.qualityTier || 'high',
        isSoftwareGl: Boolean(options.isSoftwareGl),
        obstacleTex,
        baseVelHeight: 160,
        dyeMultiplier: 2,
        jacobiIterations: 18,
      }))
    : null;

  // --- Shared Module 3: Half-Res Planar Reflection (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  // --- Canal Water Surface (Navier-Stokes CFD + Planar Reflection + Crisp Tungsten/Moonlight Ripples) ---
  const canalGeo = track(new THREE.PlaneGeometry(34, 72, 112, 112));
  canalGeo.rotateX(-Math.PI * 0.5);

  const canalMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFluidNormalTex: { value: fluid ? fluid.normalTexture : library.basalt.normalMap },
      uFluidScalarTex: { value: fluid ? fluid.scalarTexture : library.noiseLut },
      uHasFluid: { value: fluid ? 1.0 : 0.0 },
      uReflectionTex: { value: planarRefl.texture },
      uTextureMatrix: { value: planarRefl.textureMatrix },
      uSwell: { value: 0.14 },
      uTungstenGain: { value: 1.0 },
      uCentroid: { value: 0.45 },
      uFogColor: { value: new THREE.Color(0x071326) },
      uFogDensity: { value: 0.0145 },
      uMoonDir: { value: moonDir.clone() },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uSwell;
      uniform mat4 uTextureMatrix;

      varying vec3 vWorldPos;
      varying vec4 vReflCoord;
      varying vec2 vFluidUv;

      void main() {
        vec3 p = position;
        p.z -= 16.0;

        float w1 = sin(p.z * 0.62 + uTime * 1.15 + p.x * 0.18);
        float w2 = cos(p.x * 0.85 - uTime * 0.92 + p.z * 0.34) * 0.55;
        p.y += (w1 + w2) * uSwell * 0.45;

        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vReflCoord = uTextureMatrix * wp;
        vFluidUv = vec2((wp.x / 24.0) + 0.5, (14.0 - wp.z) / 52.0);

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform sampler2D uFluidNormalTex;
      uniform sampler2D uFluidScalarTex;
      uniform float uHasFluid;
      uniform sampler2D uReflectionTex;
      uniform float uSwell;
      uniform float uTungstenGain;
      uniform float uCentroid;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uMoonDir;

      varying vec3 vWorldPos;
      varying vec4 vReflCoord;
      varying vec2 vFluidUv;

      void main() {
        vec2 fUv = clamp(vFluidUv, vec2(0.01), vec2(0.99));
        vec3 fluidN = vec3(0.0, 1.0, 0.0);
        float fluidFoam = 0.0;
        if (uHasFluid > 0.5) {
          vec3 fn = texture2D(uFluidNormalTex, fUv).xyz * 2.0 - 1.0;
          fluidN = normalize(vec3(fn.x * 0.52, 1.0, fn.y * 0.52));
          vec4 sc = texture2D(uFluidScalarTex, fUv);
          fluidFoam = clamp(length(sc.rgb) * 0.65, 0.0, 0.9);
        }

        // Crisp analytical capillary ripples for broken golden window reflections
        float r1 = cos(vWorldPos.z * 3.1 + uTime * 2.1 + vWorldPos.x * 0.7) * 0.052;
        float r2 = sin(vWorldPos.x * 3.8 - uTime * 1.65 + vWorldPos.z * 1.6) * 0.042;
        float r3 = cos((vWorldPos.x - vWorldPos.z) * 5.8 + uTime * 2.9) * 0.022;
        vec3 N = normalize(vec3(fluidN.x + r2 + r3, 1.0, fluidN.z + r1 - r3));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = max(0.02, dot(N, V));
        float fresnel = 0.032 + 0.968 * pow(1.0 - ndv, 4.2);

        vec2 projUv = vReflCoord.xy / max(0.0001, vReflCoord.w);
        vec2 distUv = clamp(projUv + vec2(N.x * 0.062, N.z * 0.088), vec2(0.002), vec2(0.998));
        vec3 reflCol = texture2D(uReflectionTex, distUv).rgb;

        // Deep midnight Adriatic Prussian-indigo water body
        vec3 deepWater = mix(vec3(0.008, 0.024, 0.048), vec3(0.018, 0.048, 0.082), fluidFoam * 0.65);

        // Tight GGX moonlight & warm Venetian Murano-gold specular glints (no flat white wash!)
        vec3 Lmoon = normalize(uMoonDir);
        vec3 Hmoon = normalize(Lmoon + V);
        float moonSpec = pow(max(0.0, dot(N, Hmoon)), 160.0) * (0.75 + uCentroid * 0.45);

        vec3 Lbridge = normalize(vec3(0.0, 5.8, -15.2) - vWorldPos);
        vec3 Hbridge = normalize(Lbridge + V);
        float bridgeSpec = pow(max(0.0, dot(N, Hbridge)), 92.0) * 0.95 * uTungstenGain;

        vec3 col = mix(deepWater, reflCol * 1.15, clamp(fresnel * 0.88 + 0.14, 0.0, 0.94));
        col += vec3(0.55, 0.76, 1.0) * moonSpec;
        col += vec3(1.18, 0.74, 0.28) * bridgeSpec * (0.55 + 0.45 * fluidFoam);
        col += vec3(0.14, 0.30, 0.45) * fluidFoam * 0.12;

        float camDist = length(cameraPosition - vWorldPos);
        float fogF = 1.0 - exp(-pow(camDist * uFogDensity, 1.3));
        col = mix(col, uFogColor, clamp(fogF, 0.0, 0.92));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const canalMesh = new THREE.Mesh(canalGeo, canalMat);
  scene.add(canalMesh);

  // --- Istrian Stone Canal Quays (Fondamenta) ---
  const istrianMat = track(new THREE.MeshStandardMaterial({
    color: 0x86827a,
    map: library.alpineLimestone.map,
    normalMap: library.alpineLimestone.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.58,
    metalness: 0.06,
  }));
  const quayGeo = track(new THREE.BoxGeometry(10.0, 1.45, 72.0));
  const quayL = new THREE.Mesh(quayGeo, istrianMat);
  quayL.position.set(-12.6, 0.45, -16.0);
  const quayR = new THREE.Mesh(quayGeo, istrianMat);
  quayR.position.set(12.6, 0.45, -16.0);
  scene.add(quayL, quayR);

  // --- Composite Hero 1: 7-Part Moored Black-Lacquer Venetian Gondola (Commanding FG-Right Framing!) ---
  const gondolaGroup = new THREE.Group();
  gondolaGroup.position.set(2.05, 0.05, 0.95);
  gondolaGroup.rotation.y = -0.36;

  const lacquerHullMat = track(new THREE.MeshStandardMaterial({
    color: 0x10131a,
    roughness: 0.15,
    metalness: 0.55,
    envMapIntensity: 1.5,
  }));
  const velvetCrimsonMat = track(new THREE.MeshStandardMaterial({
    color: 0x7c121c,
    roughness: 0.68,
    metalness: 0.05,
  }));
  const brassMat = track(new THREE.MeshStandardMaterial({
    color: 0xdca84e,
    roughness: 0.22,
    metalness: 0.92,
  }));
  const steelFerroMat = track(new THREE.MeshStandardMaterial({
    color: 0xe2e8f4,
    roughness: 0.16,
    metalness: 0.96,
    envMapIntensity: 1.6,
  }));
  const lanternGlassMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 1.48, 0.52),
  }));

  const hullGeo = track(new THREE.BoxGeometry(1.18, 0.54, 6.2, 8, 4, 24));
  const hPos = hullGeo.attributes.position;
  for (let i = 0; i < hPos.count; i++) {
    const x = hPos.getX(i);
    const y = hPos.getY(i);
    const z = hPos.getZ(i);
    const zn = z / 3.1;
    const pinch = Math.max(0.08, 1.0 - Math.pow(Math.abs(zn), 1.65) * 0.92);
    const sheer = Math.pow(Math.abs(zn), 2.15) * 0.68;
    const keelTaper = y < 0 ? 0.56 : 1.0;
    hPos.setXYZ(i, x * pinch * keelTaper, y + sheer + 0.18, z);
  }
  hullGeo.computeVertexNormals();
  const hullMesh = new THREE.Mesh(hullGeo, lacquerHullMat);
  gondolaGroup.add(hullMesh);

  const deckMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.84, 0.12, 3.5)), lacquerHullMat);
  deckMesh.position.set(0, 0.24, 0);
  const seatMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.76, 0.34, 0.92)), velvetCrimsonMat);
  seatMesh.position.set(0, 0.42, -0.15);
  const seatBack = new THREE.Mesh(track(new THREE.BoxGeometry(0.78, 0.56, 0.18)), velvetCrimsonMat);
  seatBack.position.set(0, 0.68, -0.56);
  seatBack.rotation.x = -0.16;
  gondolaGroup.add(deckMesh, seatMesh, seatBack);

  // Iconic serrated steel Ferro prow ornament (angled toward camera & canal!)
  const ferroGroup = new THREE.Group();
  ferroGroup.position.set(0, 1.08, 3.02);
  const ferroBlade = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.92, 0.25)), steelFerroMat);
  ferroBlade.rotation.x = 0.22;
  ferroGroup.add(ferroBlade);
  const ferroCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 16, 1, false, 0, Math.PI * 1.15)), steelFerroMat);
  ferroCap.rotation.z = Math.PI * 0.5;
  ferroCap.position.set(0, 0.46, 0.09);
  ferroGroup.add(ferroCap);
  const toothGeo = track(new THREE.BoxGeometry(0.045, 0.048, 0.24));
  const teethMesh = new THREE.InstancedMesh(toothGeo, steelFerroMat, 6);
  const _tm = new THREE.Matrix4();
  for (let t = 0; t < 6; t++) {
    _tm.makeTranslation(0, 0.22 - t * 0.095, -0.15);
    teethMesh.setMatrixAt(t, _tm);
  }
  teethMesh.instanceMatrix.needsUpdate = true;
  ferroGroup.add(teethMesh);
  gondolaGroup.add(ferroGroup);

  const trimL = new THREE.Mesh(track(new THREE.TorusGeometry(0.18, 0.028, 8, 14, Math.PI * 1.3)), brassMat);
  trimL.position.set(-0.56, 0.56, 0.1);
  trimL.rotation.y = Math.PI * 0.5;
  const trimR = trimL.clone();
  trimR.position.x = 0.56;
  const oar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.026, 0.032, 3.6, 8)), track(new THREE.MeshStandardMaterial({ color: 0x6b4528, roughness: 0.52 })));
  oar.rotation.x = Math.PI * 0.5 + 0.08;
  oar.rotation.z = 0.08;
  oar.position.set(0.48, 0.54, -0.65);
  gondolaGroup.add(trimL, trimR, oar);

  const bowPost = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.035, 0.65, 8)), brassMat);
  bowPost.position.set(0, 0.92, 2.15);
  const bowLantern = new THREE.Mesh(track(new THREE.CylinderGeometry(0.12, 0.09, 0.28, 6)), lanternGlassMat);
  bowLantern.position.set(0, 1.34, 2.15);
  const bowCap = new THREE.Mesh(track(new THREE.ConeGeometry(0.16, 0.12, 6)), brassMat);
  bowCap.position.set(0, 1.52, 2.15);
  gondolaGroup.add(bowPost, bowLantern, bowCap);
  scene.add(gondolaGroup);

  // --- Striped Venetian `Pali` Mooring Poles ---
  const poleGeo = track(new THREE.CylinderGeometry(0.13, 0.15, 1.0, 12, 4));
  poleGeo.translate(0, 0.5, 0);
  const poleMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uMoonDir: { value: moonDir.clone() },
      uFogColor: { value: new THREE.Color(0x071326) },
      uFogDensity: { value: 0.0145 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform vec3 uMoonDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        float stripe = sin((vUv.y * 8.0 + vUv.x * 2.0) * 6.28318);
        vec3 paint = mix(vec3(0.58, 0.12, 0.12), vec3(0.78, 0.70, 0.56), smoothstep(-0.15, 0.15, stripe));
        float wetMask = smoothstep(0.0, 0.35, vWorldPos.y);
        paint = mix(vec3(0.05, 0.09, 0.07), paint, wetMask);
        float ndl = max(0.0, dot(normalize(vNormal), normalize(uMoonDir)));
        vec3 col = paint * (0.30 + 0.62 * ndl * vec3(0.65, 0.80, 1.0)) + vec3(0.95, 0.58, 0.22) * 0.16;
        float dist = length(cameraPosition - vWorldPos);
        col = mix(col, uFogColor, clamp(1.0 - exp(-pow(dist * uFogDensity, 1.3)), 0.0, 0.92));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const poleMesh = new THREE.InstancedMesh(poleGeo, poleMat, mooringPoles.length);
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3();
  const _e = new THREE.Euler();
  mooringPoles.forEach((p, i) => {
    _e.set((rand() - 0.5) * 0.07, rand() * Math.PI * 2, (rand() - 0.5) * 0.07);
    _q.setFromEuler(_e);
    _v.set(p.x, -0.45, p.z);
    _s.set(1.0, p.h, 1.0);
    _m.compose(_v, _q, _s);
    poleMesh.setMatrixAt(i, _m);
  });
  poleMesh.instanceMatrix.needsUpdate = true;
  scene.add(poleMesh);

  // --- Twin Venetian Gothic Palazzi Rows ---
  const palazzoColors = [0x5a4034, 0x4b3b36, 0x624a38, 0x48423f, 0x583832];
  const palazzoGeo = track(new THREE.BoxGeometry(1.0, 1.0, 1.0));
  const palazzoMat = track(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: library.alpineLimestone.map,
    normalMap: library.alpineLimestone.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.70,
    metalness: 0.06,
  }));

  const buildingSpecs = [];
  for (const side of [-1, 1]) {
    let zCursor = 11.0;
    while (zCursor > -40.0) {
      const w = 6.2 + rand() * 3.6;
      const h = 9.2 + rand() * 5.8;
      const d = 7.4 + rand() * 2.2;
      const x = side * (8.6 + d * 0.5);
      const z = zCursor - w * 0.5;
      buildingSpecs.push({ side, x, z, w, h, d, color: palazzoColors[Math.floor(rand() * palazzoColors.length)] });
      zCursor -= w + 0.25;
    }
    for (let k = 0; k < 5; k++) {
      const h = 11.0 + rand() * 6.0;
      buildingSpecs.push({
        side,
        x: side * (17.5 + k * 2.8),
        z: -6.0 - k * 7.5,
        w: 7.5,
        h,
        d: 7.5,
        color: palazzoColors[k % palazzoColors.length],
      });
    }
  }

  const palazzoMesh = new THREE.InstancedMesh(palazzoGeo, palazzoMat, buildingSpecs.length);
  const _col = new THREE.Color();
  buildingSpecs.forEach((b, i) => {
    _v.set(b.x, b.h * 0.5 + 0.6, b.z);
    _q.identity();
    _s.set(b.d, b.h, b.w);
    _m.compose(_v, _q, _s);
    palazzoMesh.setMatrixAt(i, _m);
    _col.setHex(b.color);
    palazzoMesh.setColorAt(i, _col);
  });
  palazzoMesh.instanceMatrix.needsUpdate = true;
  if (palazzoMesh.instanceColor) palazzoMesh.instanceColor.needsUpdate = true;
  scene.add(palazzoMesh);

  // Glowing Venetian Gothic Arched Windows
  const winGeo = track(new THREE.PlaneGeometry(0.92, 1.72));
  const windowSpecs = [];
  buildingSpecs.forEach((b) => {
    if (Math.abs(b.x) > 15.5) return;
    const faceX = b.side * 8.54;
    const floors = Math.floor((b.h - 2.2) / 3.0);
    const cols = Math.max(2, Math.floor((b.w - 1.2) / 1.75));
    for (let fl = 0; fl < floors; fl++) {
      for (let c = 0; c < cols; c++) {
        if (rand() >= 0.62) continue;
        const wz = b.z - b.w * 0.5 + 1.1 + c * ((b.w - 2.2) / Math.max(1, cols - 1));
        const wy = 2.65 + fl * 3.0;
        windowSpecs.push({
          x: faceX,
          y: wy,
          z: wz,
          rotY: b.side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5,
          warmth: 0.65 + rand() * 0.65,
        });
      }
    }
  });

  const aWinWarmth = new Float32Array(windowSpecs.length);
  windowSpecs.forEach((w, i) => { aWinWarmth[i] = w.warmth; });
  winGeo.setAttribute('aWinWarmth', new THREE.InstancedBufferAttribute(aWinWarmth, 1));

  const windowMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTungstenGain: { value: 1.0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      attribute float aWinWarmth;
      varying vec2 vUv;
      varying float vWarmth;
      void main() {
        vUv = uv;
        vWarmth = aWinWarmth;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTungstenGain;
      uniform float uTime;
      varying vec2 vUv;
      varying float vWarmth;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float arch = p.y > 0.25 ? length(vec2(abs(p.x) * 1.18, (p.y - 0.25) / 0.75)) : abs(p.x);
        if (arch > 0.96) discard;
        float mullionV = smoothstep(0.05, 0.08, abs(p.x));
        float mullionH = smoothstep(0.04, 0.07, abs(p.y - 0.15));
        float frame = smoothstep(0.96, 0.84, arch) * mullionV * mullionH;

        float shimmer = 0.94 + 0.06 * sin(uTime * 1.7 + vWarmth * 12.0);
        vec3 warmCol = mix(vec3(1.10, 0.56, 0.16), vec3(1.85, 1.28, 0.58), vWarmth * 0.72);
        vec3 col = warmCol * frame * shimmer * uTungstenGain;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));

  const winMesh = new THREE.InstancedMesh(winGeo, windowMat, Math.max(1, windowSpecs.length));
  windowSpecs.forEach((w, i) => {
    _e.set(0, w.rotY, 0);
    _q.setFromEuler(_e);
    _v.set(w.x, w.y, w.z);
    _s.set(1, 1, 1);
    _m.compose(_v, _q, _s);
    winMesh.setMatrixAt(i, _m);
  });
  winMesh.instanceMatrix.needsUpdate = true;
  scene.add(winMesh);

  // --- Composite Hero 2: 11-Part Sculpted Istrian Marble Arched Venetian Bridge ---
  const bridgeGroup = new THREE.Group();
  bridgeGroup.position.set(0, 0, -15.5);

  const bridgeMarbleMat = track(new THREE.MeshStandardMaterial({
    color: 0xa6a094,
    map: library.alpineLimestone.map,
    normalMap: library.alpineLimestone.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.48,
    metalness: 0.08,
  }));

  const archShape = new THREE.Shape();
  archShape.moveTo(-8.8, 0.0);
  archShape.lineTo(-8.8, 2.35);
  archShape.quadraticCurveTo(0, 5.1, 8.8, 2.35);
  archShape.lineTo(8.8, 0.0);
  archShape.lineTo(6.1, 0.0);
  archShape.quadraticCurveTo(0, 4.05, -6.1, 0.0);
  archShape.closePath();

  const archGeo = track(new THREE.ExtrudeGeometry(archShape, {
    depth: 3.6,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 2,
    curveSegments: 28,
  }));
  archGeo.translate(0, 0, -1.8);
  bridgeGroup.add(new THREE.Mesh(archGeo, bridgeMarbleMat));

  // Carved keystone medallion & decorative stone pilasters
  const keystone = new THREE.Mesh(track(new THREE.BoxGeometry(0.68, 0.88, 3.88)), bridgeMarbleMat);
  keystone.position.set(0, 3.95, 0);
  bridgeGroup.add(keystone);

  const railGeo = track(new THREE.BoxGeometry(17.2, 0.26, 0.30, 24, 1, 1));
  const rPos = railGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const rx = rPos.getX(i);
    const ry = rPos.getY(i);
    const curveY = 2.48 + Math.max(0, 1.0 - (rx / 8.6) * (rx / 8.6)) * 1.48;
    rPos.setY(i, ry + curveY);
  }
  railGeo.computeVertexNormals();
  const railF = new THREE.Mesh(railGeo, bridgeMarbleMat);
  railF.position.z = 1.72;
  const railB = new THREE.Mesh(railGeo, bridgeMarbleMat);
  railB.position.z = -1.72;
  bridgeGroup.add(railF, railB);

  // Sculpted stone baluster posts along the front parapet (1 InstancedMesh)
  const balusterGeo = track(new THREE.CylinderGeometry(0.065, 0.085, 0.82, 8));
  const balCount = 24;
  const balMesh = new THREE.InstancedMesh(balusterGeo, bridgeMarbleMat, balCount);
  for (let i = 0; i < balCount; i++) {
    const bx = -7.8 + (i / (balCount - 1)) * 15.6;
    const by = 2.08 + Math.max(0, 1.0 - (bx / 8.6) * (bx / 8.6)) * 1.45;
    _v.set(bx, by, 1.72);
    _q.identity();
    _s.set(1, 1, 1);
    _m.compose(_v, _q, _s);
    balMesh.setMatrixAt(i, _m);
  }
  balMesh.instanceMatrix.needsUpdate = true;
  bridgeGroup.add(balMesh);

  const ironMat = track(new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.45, metalness: 0.82 }));
  const lampPostGeo = track(new THREE.CylinderGeometry(0.05, 0.08, 1.85, 8));
  const lampGlobeGeo = track(new THREE.SphereGeometry(0.22, 12, 10));
  const lampPosts = new THREE.InstancedMesh(lampPostGeo, ironMat, 2);
  const lampGlobes = new THREE.InstancedMesh(lampGlobeGeo, lanternGlassMat, 2);
  [-1.65, 1.65].forEach((lz, idx) => {
    _m.makeTranslation(0, 4.75, lz);
    lampPosts.setMatrixAt(idx, _m);
    _m.makeTranslation(0, 5.75, lz);
    lampGlobes.setMatrixAt(idx, _m);
  });
  lampPosts.instanceMatrix.needsUpdate = true;
  lampGlobes.instanceMatrix.needsUpdate = true;
  bridgeGroup.add(lampPosts, lampGlobes);
  scene.add(bridgeGroup);

  // --- Distant Basilica della Salute Dome Silhouette ---
  const basilicaGroup = new THREE.Group();
  basilicaGroup.position.set(0.6, 0.5, -47.0);
  const basilicaMat = track(new THREE.MeshStandardMaterial({
    color: 0x34445e,
    roughness: 0.62,
    metalness: 0.14,
  }));
  const drum = new THREE.Mesh(track(new THREE.CylinderGeometry(5.6, 5.9, 6.2, 24)), basilicaMat);
  drum.position.y = 4.2;
  const dome = new THREE.Mesh(track(new THREE.SphereGeometry(5.55, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52)), basilicaMat);
  dome.position.y = 7.1;
  const cupola = new THREE.Mesh(track(new THREE.CylinderGeometry(0.95, 1.2, 2.5, 12)), basilicaMat);
  cupola.position.y = 13.4;
  const spire = new THREE.Mesh(track(new THREE.ConeGeometry(0.95, 2.2, 12)), basilicaMat);
  spire.position.y = 15.6;
  basilicaGroup.add(drum, dome, cupola, spire);
  scene.add(basilicaGroup);

  // --- Shared Module 4: Midnight Adriatic Canal Mist (`volumetric-strata.js`, exact [x,y,z] array args!) ---
  const canalMist = track(createVolumetricStrataLayer({
    type: 'valley-clouds',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 2.6, -24.0],
    size: [36, 4.4, 30],
    density: 0.22,
    steps: 20,
    sunDir: [moonDir.x, moonDir.y, moonDir.z],
    primaryColor: 0x1b345c,
    secondaryColor: 0xffaa44,
    accentColor: 0x5282be,
    opacity: 0.30,
    additive: false,
  }));
  scene.add(canalMist.mesh);

  const lookTarget = new THREE.Vector3(0.15, 2.4, -15.5);
  const godRayOrigin = new THREE.Vector2(0.5, 0.72);

  function driveFluidEmitters(t, energy, flux) {
    if (!fluid) return;
    fluid.resetEmitters();
    // Calibrated compact dye amplitudes so 7-pass Navier-Stokes eddies show vivid contrast without whiteout!
    const swell = 0.70 + energy * 1.15 + flux * 0.65;
    fluid.setEmitter(0, {
      x: 0.36 + Math.sin(t * 0.48) * 0.11,
      y: 0.84,
      radius: 0.036,
      fx: Math.sin(t * 0.75) * 0.65 * swell,
      fy: -1.35 * swell,
      temp: 0.22,
      dyeR: 0.06 * swell,
      dyeG: 0.22 * swell,
      dyeB: 0.36 * swell,
      dyeA: 1.0,
      active: true,
    });
    fluid.setEmitter(1, {
      x: 0.64 + Math.cos(t * 0.55) * 0.11,
      y: 0.78,
      radius: 0.034,
      fx: -0.72 * swell,
      fy: -1.15 * swell,
      temp: 0.18,
      dyeR: 0.30 * swell,
      dyeG: 0.18 * swell,
      dyeB: 0.05 * swell,
      dyeA: 1.0,
      active: true,
    });
    fluid.setEmitter(2, {
      x: 0.46 + Math.sin(t * 0.82) * 0.08,
      y: 0.34,
      radius: 0.032,
      fx: Math.cos(t * 1.15) * 0.95 * swell,
      fy: -0.85 * swell,
      temp: 0.26,
      dyeR: 0.26 * swell,
      dyeG: 0.20 * swell,
      dyeB: 0.10 * swell,
      dyeA: 1.0,
      active: true,
    });
  }

  return {
    id: 'venice-canal',
    scaleTier: SCALE_TIERS.TIER_1_MACRO,
    cameraConfig: { fov: 46, near: 0.2, far: 450, minDist: 9.2, maxDist: 18.0, baseDist: 12.2 },
    bloomConfig: { strength: 0.54, radius: 0.42, threshold: 0.96 },
    getFluidDebugTexture: () => (fluid ? fluid.scalarTexture : null),
    getSceneMetrics: () => ({
      heroType: 'venice-midnight-canal',
      palazziCount: buildingSpecs.length,
      litWindows: windowSpecs.length,
      usesFluidSolver: Boolean(fluid),
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesAtmosphereSky: true,
      fluidTelemetry: fluid ? fluid.getTelemetry() : null,
    }),
    warmup(renderer, steps = 72, _audioData, opts = {}) {
      if (!fluid || !renderer) return;
      fluid.syncBudget(renderer, {
        aspect: 0.72,
        qualityTier: opts.qualityTier || 'high',
        isSoftwareGl: Boolean(opts.isSoftwareGl),
      });
      fluid.warmup(renderer, Math.max(48, steps), (simT) => {
        driveFluidEmitters(simT, 0.45, 0.12);
      }, 1 / 60);
    },
    preRender(renderer, cam, { qualityTier, isSoftwareGl, dt = 1 / 60, time = 0, ballistics }) {
      if (fluid) {
        fluid.syncBudget(renderer, { aspect: 0.72, qualityTier, isSoftwareGl });
        driveFluidEmitters(time, ballistics?.energy ?? 0.3, ballistics?.spectralFlux ?? 0.08);
        fluid.step(renderer, dt, time);
        canalMat.uniforms.uFluidNormalTex.value = fluid.normalTexture;
        canalMat.uniforms.uFluidScalarTex.value = fluid.scalarTexture;
      }
      planarRefl.render(renderer, scene, cam, canalMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, stageRig = 0 }) {
      const framing = computeBatch3CameraFraming(aspect, {
        heroHalfWidth: 7.4,
        heroHalfHeight: 3.9,
        vFovDeg: 46,
        minDist: 9.6,
        maxDist: 14.5,
      });

      const sub = b.subEnergy ?? 0;
      const flux = b.spectralFlux ?? 0;
      const energy = b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;

      const warmRig = stageRig === 2 ? 1.42 : stageRig === 3 ? 0.75 : stageRig === 1 ? 1.25 : 1.0;
      const moonRig = stageRig === 3 ? 1.38 : stageRig === 1 ? 0.8 : 1.0;

      const wave = computeVeniceCanalWave(2.05, 0.95, b.simTime, 0.075 + sub * 0.065);
      gondolaGroup.position.y = 0.06 + wave.y;
      gondolaGroup.rotation.x = wave.pitch;
      gondolaGroup.rotation.z = wave.roll;

      const tungstenGain = (0.95 + sub * 0.85 + flux * 0.48) * warmRig;
      canalMat.uniforms.uTime.value = b.simTime;
      canalMat.uniforms.uSwell.value = 0.11 + sub * 0.12 + flux * 0.06;
      canalMat.uniforms.uTungstenGain.value = tungstenGain;
      canalMat.uniforms.uCentroid.value = centroid;

      windowMat.uniforms.uTungstenGain.value = tungstenGain;
      windowMat.uniforms.uTime.value = b.time;

      gondolaLampLight.intensity = 16.5 * tungstenGain;
      bridgeFrontWarm.intensity = 32.0 * tungstenGain;
      bridgeApexLight.intensity = 21.0 * tungstenGain;
      quayLampL.intensity = 17.0 * tungstenGain;
      quayLampR.intensity = 17.0 * tungstenGain;
      moonLight.intensity = (1.42 + energy * 0.42) * moonRig;

      lanternGlassMat.color.setRGB(2.2 * tungstenGain, 1.38 * tungstenGain, 0.50 * tungstenGain);

      canalMist.uniforms.uTime.value = b.simTime;
      canalMist.uniforms.uAudioEnergy.value = 0.35 + energy * 0.72;
      canalMist.uniforms.uHighShimmer.value = flux;
      stars.update(b.time, pixelRatio);

      const camYaw = Math.sin(b.slowTime * 0.16) * 0.065 + yaw * 0.32;
      const camPitch = Math.cos(b.slowTime * 0.13) * 0.025 + pitch * 0.20;
      camera.position.set(
        -0.65 + Math.sin(camYaw) * 2.1 + b.tremorX * 0.3,
        2.85 + camPitch * 1.4 + Math.sin(b.slowTime * 0.31) * 0.1 + b.tremorY * 0.2,
        Math.max(9.8, framing.distance * 0.94)
      );
      lookTarget.set(0.25 + Math.sin(camYaw) * 0.7, 2.75 + camPitch * 1.0, -15.5);
      camera.lookAt(lookTarget);
      camera.updateMatrixWorld();

      sky.projectGodRayOrigin(camera, godRayOrigin);
      const grVis = Number.isFinite(godRayOrigin.visibility) ? godRayOrigin.visibility : 1.0;
      return {
        godRayX: Number.isFinite(godRayOrigin.x) ? godRayOrigin.x : 0.54,
        godRayY: Number.isFinite(godRayOrigin.y) ? godRayOrigin.y : 0.72,
        godRayStrength: (0.16 + flux * 0.18 + energy * 0.08) * moonRig * grVis,
        godRayColor: 0x9ec7ff,
        godRayDecay: 0.955,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// 3. DARK MATTER COSMIC WEB (`cin3d-cosmic-web`, Tier 1 Cosmic/Megaparsec)
// ============================================================================
export function buildCosmicWebScene(scene, library) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const rand = mulberry32(773159);

  scene.background = new THREE.Color(0x010205);
  scene.fog = new THREE.FogExp2(0x02040b, 0.0085);

  // --- Shared Module 1: Deep Extragalactic Sky Backdrop ---
  const sky = track(createAtmosphereSky({
    radius: 360,
    sunDir: [0.2, 0.35, -0.92],
    sunIntensity: 0.12,
    sunDiscSize: 0.006,
    turbidity: 1.1,
    mieG: 0.72,
    horizonHaze: 0.16,
    horizonColor: 0x070d1e,
    zenithTint: 0x010206,
    alpenglowColor: 0x16244a,
    alpenglowStrength: 0.12,
    starIntensity: 0.95,
    nightFloor: 0.32,
  }));
  scene.add(sky.mesh);

  const stars = track(createDeepStarfield({ count: 3200, radius: 220, galaxyTilt: 0.55 }));
  scene.add(stars.mesh);

  // --- 14 Luminous Supercluster Hubs spanning 4:3..32:9 ---
  const hubs = [
    { pos: new THREE.Vector3(0.0, 0.4, -1.8), mass: 1.55, seed: 0.12 },
    { pos: new THREE.Vector3(-6.8, 2.2, -3.5), mass: 1.25, seed: 0.24 },
    { pos: new THREE.Vector3(6.9, -1.8, -3.2), mass: 1.28, seed: 0.36 },
    { pos: new THREE.Vector3(-4.2, -3.6, 1.8), mass: 1.05, seed: 0.48 },
    { pos: new THREE.Vector3(4.5, 3.8, 1.2), mass: 1.12, seed: 0.59 },
    { pos: new THREE.Vector3(-13.8, -0.8, -5.4), mass: 1.18, seed: 0.67 },
    { pos: new THREE.Vector3(14.2, 1.6, -5.8), mass: 1.22, seed: 0.74 },
    { pos: new THREE.Vector3(-10.5, 5.2, -9.2), mass: 0.95, seed: 0.81 },
    { pos: new THREE.Vector3(10.8, -4.8, -8.5), mass: 0.96, seed: 0.88 },
    { pos: new THREE.Vector3(0.8, 5.6, -9.5), mass: 1.04, seed: 0.92 },
    { pos: new THREE.Vector3(-1.4, -5.4, -9.0), mass: 0.98, seed: 0.18 },
    { pos: new THREE.Vector3(-19.5, 2.6, -7.8), mass: 1.02, seed: 0.42 },
    { pos: new THREE.Vector3(19.8, -1.5, -7.2), mass: 1.06, seed: 0.63 },
    { pos: new THREE.Vector3(0.4, -0.4, -14.2), mass: 1.18, seed: 0.79 },
  ];

  const edges = [
    [0, 1], [0, 2], [0, 3], [0, 4], [0, 9], [0, 10], [0, 13],
    [1, 3], [1, 5], [1, 7], [1, 9],
    [2, 4], [2, 6], [2, 8], [2, 10],
    [3, 5], [3, 10], [4, 6], [4, 9],
    [5, 7], [5, 11], [6, 8], [6, 12],
    [7, 9], [7, 11], [7, 13], [8, 10], [8, 12], [8, 13],
    [9, 13], [10, 13],
  ];

  const filamentCurves = edges.map(([ia, ib], idx) => {
    const a = hubs[ia].pos;
    const b = hubs[ib].pos;
    const mid1 = a.clone().lerp(b, 0.34);
    const mid2 = a.clone().lerp(b, 0.66);
    const sway = 1.25 + (idx % 3) * 0.48;
    mid1.x += (rand() - 0.5) * sway;
    mid1.y += (rand() - 0.5) * sway;
    mid1.z += (rand() - 0.5) * sway;
    mid2.x += (rand() - 0.5) * sway;
    mid2.y += (rand() - 0.5) * sway;
    mid2.z += (rand() - 0.5) * sway;
    return {
      curve: new THREE.CatmullRomCurve3([a, mid1, mid2, b]),
      mass: (hubs[ia].mass + hubs[ib].mass) * 0.5,
    };
  });

  // --- Merge All 3D Branching Dark-Matter Filament Tubes (with organic center-waist tapering!) ---
  const tubePositions = [];
  const tubeNormals = [];
  const tubeUvs = [];
  const tubeIndices = [];
  let vertexOffset = 0;

  filamentCurves.forEach(({ curve, mass }, idx) => {
    const baseRadius = (0.14 + mass * 0.085) * (idx < 14 ? 1.15 : 0.78);
    const tGeo = new THREE.TubeGeometry(curve, 32, baseRadius, 8, false);
    const pos = tGeo.attributes.position;
    const norm = tGeo.attributes.normal;
    const uv = tGeo.attributes.uv;
    const cPt = new THREE.Vector3();

    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i);
      curve.getPoint(Math.max(0, Math.min(1, u)), cPt);
      // Pinch filament waist organically at mid-span and flare smoothly into supercluster nodes
      const pinch = 0.52 + 0.85 * Math.pow(Math.abs(u - 0.5) * 2.0, 1.85);
      const px = cPt.x + (pos.getX(i) - cPt.x) * pinch;
      const py = cPt.y + (pos.getY(i) - cPt.y) * pinch;
      const pz = cPt.z + (pos.getZ(i) - cPt.z) * pinch;
      tubePositions.push(px, py, pz);
      tubeNormals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
      tubeUvs.push(u, uv.getY(i) + idx * 0.37);
    }
    const index = tGeo.index;
    for (let i = 0; i < index.count; i++) {
      tubeIndices.push(index.getX(i) + vertexOffset);
    }
    vertexOffset += pos.count;
    tGeo.dispose();
  });

  const mergedFilamentsGeo = track(new THREE.BufferGeometry());
  mergedFilamentsGeo.setAttribute('position', new THREE.Float32BufferAttribute(tubePositions, 3));
  mergedFilamentsGeo.setAttribute('normal', new THREE.Float32BufferAttribute(tubeNormals, 3));
  mergedFilamentsGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tubeUvs, 2));
  mergedFilamentsGeo.setIndex(tubeIndices);

  const filamentMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.1 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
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
      uniform float uRigGain;

      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        // Wispy striated filament core (avoids uniform CGI pipe look)
        float core = pow(max(0.0, abs(dot(N, V))), 2.15);
        float striation = 0.65 + 0.35 * sin(vUv.y * 18.0 + sin(vUv.x * 14.0) * 1.8);

        float baoWave = 0.55 + 0.45 * sin(vUv.x * 16.0 - uTime * 1.45 + vUv.y * 4.2);
        float pulse = pow(max(0.0, sin(vUv.x * 6.28318 - uTime * 0.85 + vUv.y * 2.7)), 6.0);
        float nodeBoost = 0.48 + 0.98 * pow(abs(vUv.x - 0.5) * 2.0, 2.1);

        vec3 plasmaDeep = mix(vec3(0.16, 0.32, 0.92), vec3(0.20, 0.62, 1.05), uCentroid);
        vec3 plasmaWarm = vec3(1.18, 0.70, 0.30);
        vec3 col = mix(plasmaDeep, plasmaWarm, clamp((nodeBoost - 0.82) * 0.85 + pulse * 0.25, 0.0, 1.0));

        float intensity = core * striation * (0.28 + 0.34 * baoWave + pulse * (0.45 + uSub * 0.95 + uFlux * 0.65)) * nodeBoost * uRigGain;
        float distFade = exp(-length(cameraPosition - vWorldPos) * 0.017);
        gl_FragColor = vec4(col * intensity * distFade, clamp(intensity * distFade, 0.0, 0.90));
      }
    `,
  }));
  scene.add(new THREE.Mesh(mergedFilamentsGeo, filamentMat));

  // --- 14 Volumetric Supercluster NFW Halo Nodes (spherical shells so World Normals stay organic!) ---
  const hubGeo = track(new THREE.SphereGeometry(1.0, 16, 12));
  const aHubSeed = new Float32Array(hubs.length);
  hubs.forEach((h, i) => { aHubSeed[i] = h.seed; });
  hubGeo.setAttribute('aHubSeed', new THREE.InstancedBufferAttribute(aHubSeed, 1));

  const hubMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.1 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      attribute float aHubSeed;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying float vSeed;
      void main() {
        vSeed = aHubSeed;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uSub;
      uniform float uFlux;
      uniform float uRigGain;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying float vSeed;

      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = max(0.0, abs(dot(N, V)));
        float r = sqrt(max(0.0, 1.0 - ndv * ndv));

        float x = max(0.11, r * 3.2);
        float nfw = (1.0 / (x * (1.0 + x) * (1.0 + x))) * pow(ndv, 1.85);
        float flare = 1.0 + uSub * 0.72 + uFlux * 1.15 * pow(max(0.0, sin(uTime * 2.8 + vSeed * 25.0)), 4.0);

        vec3 coreAmber = vec3(1.45, 0.96, 0.48);
        vec3 haloBlue = vec3(0.26, 0.56, 1.18);
        vec3 col = mix(haloBlue, coreAmber, smoothstep(0.62, 0.08, r));

        float a = clamp(nfw * 0.34 * flare * uRigGain, 0.0, 1.35);
        gl_FragColor = vec4(col * a, min(1.0, a));
      }
    `,
  }));
  const hubMesh = new THREE.InstancedMesh(hubGeo, hubMat, hubs.length);
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3();
  hubs.forEach((h, i) => {
    _v.copy(h.pos);
    _q.identity();
    _s.setScalar(h.mass * 1.65);
    _m.compose(_v, _q, _s);
    hubMesh.setMatrixAt(i, _m);
  });
  hubMesh.instanceMatrix.needsUpdate = true;
  scene.add(hubMesh);

  // --- 60,000 GPU Galaxy & Dark-Matter Halo Points ---
  const GALAXY_COUNT = 60000;
  const gPos = new Float32Array(GALAXY_COUNT * 3);
  const gColor = new Float32Array(GALAXY_COUNT * 3);
  const gMeta = new Float32Array(GALAXY_COUNT * 3);

  const tmpPt = new THREE.Vector3();
  for (let i = 0; i < GALAXY_COUNT; i++) {
    let px = 0, py = 0, pz = 0;
    let temp = 0.5;
    let size = 1.0;
    let baoDist = 0.0;

    if (i < 38000) {
      const fc = filamentCurves[i % filamentCurves.length];
      const u = rand();
      fc.curve.getPoint(u, tmpPt);
      const spread = (0.16 + Math.pow(rand(), 1.85) * 1.65) * (0.65 + Math.sin(u * Math.PI) * 0.65);
      const th = rand() * Math.PI * 2;
      const ph = Math.acos(2 * rand() - 1);
      px = tmpPt.x + Math.sin(ph) * Math.cos(th) * spread;
      py = tmpPt.y + Math.sin(ph) * Math.sin(th) * spread;
      pz = tmpPt.z + Math.cos(ph) * spread;
      temp = 0.35 + rand() * 0.65;
      size = 0.65 + Math.pow(rand(), 2.6) * 2.6;
      baoDist = Math.hypot(px, py, pz + 2.0);
    } else if (i < 56000) {
      const h = hubs[i % hubs.length];
      const rSample = Math.pow(rand(), 1.75) * 3.1 * h.mass;
      const densityWeight = computeNfwHaloDensity(rSample, 1.15);
      const th = rand() * Math.PI * 2;
      const ph = Math.acos(2 * rand() - 1);
      px = h.pos.x + Math.sin(ph) * Math.cos(th) * rSample;
      py = h.pos.y + Math.sin(ph) * Math.sin(th) * rSample;
      pz = h.pos.z + Math.cos(ph) * rSample;
      temp = Math.max(0.0, Math.min(1.0, 0.08 + (1.0 - Math.min(1, densityWeight * 0.45)) * 0.55));
      size = 0.8 + Math.pow(rand(), 2.2) * 3.1;
      baoDist = rSample;
    } else {
      px = (rand() - 0.5) * 48.0;
      py = (rand() - 0.5) * 18.0;
      pz = 4.0 - rand() * 26.0;
      temp = rand();
      size = 0.55 + rand() * 1.45;
      baoDist = Math.hypot(px, py, pz);
    }

    gPos[i * 3] = px;
    gPos[i * 3 + 1] = py;
    gPos[i * 3 + 2] = pz;

    const rCol = 1.0 - temp * 0.62;
    const gCol = 0.62 + Math.sin(temp * Math.PI) * 0.24 + temp * 0.14;
    const bCol = 0.34 + temp * 0.66;
    gColor[i * 3] = rCol;
    gColor[i * 3 + 1] = gCol;
    gColor[i * 3 + 2] = bCol;

    gMeta[i * 3] = size;
    gMeta[i * 3 + 1] = rand() * Math.PI * 2;
    gMeta[i * 3 + 2] = baoDist;
  }

  const galaxyGeo = track(new THREE.BufferGeometry());
  galaxyGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
  galaxyGeo.setAttribute('aColor', new THREE.BufferAttribute(gColor, 3));
  galaxyGeo.setAttribute('aMeta', new THREE.BufferAttribute(gMeta, 3));

  const galaxyMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1.0 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.1 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute vec3 aMeta;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uSub;
      uniform float uFlux;
      varying vec3 vColor;
      varying float vBright;

      void main() {
        vec3 p = position;
        float bao = sin(aMeta.z * 0.65 - uTime * 1.15) * 0.5 + 0.5;
        float twinkle = 0.78 + 0.22 * sin(uTime * 2.1 + aMeta.y);
        vColor = aColor;
        vBright = (0.54 + 0.46 * bao + uSub * 0.55 + uFlux * 0.72 * pow(twinkle, 3.0)) * twinkle;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.5, -mvPos.z);
        gl_PointSize = clamp((aMeta.x * 26.0 * uPixelRatio) / dist, 1.2, 11.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec3 vColor;
      varying float vBright;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float core = exp(-r2 * 26.0);
        float halo = exp(-r2 * 7.5) * 0.42;
        vec3 col = mix(vColor, vColor * vec3(0.82, 0.96, 1.22), uCentroid * 0.45);
        float a = (core + halo) * vBright * 0.68 * uRigGain;
        gl_FragColor = vec4(col * a, min(1.0, a));
      }
    `,
  }));
  scene.add(new THREE.Points(galaxyGeo, galaxyMat));

  // --- Shared Module 2: 3D Raymarched WHIM Ionized Gas Strata (`volumetric-strata.js`, exact [x,y,z] arrays!) ---
  const whimGas = track(createVolumetricStrataLayer({
    type: 'aurora',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 0.2, -9.5],
    size: [48, 18, 18],
    density: 0.26,
    steps: 20,
    sunDir: [0.3, 0.6, 0.7],
    primaryColor: 0x2658d8,
    secondaryColor: 0x6232c4,
    accentColor: 0xffb45a,
    opacity: 0.34,
    additive: true,
  }));
  scene.add(whimGas.mesh);

  // --- Shared Module 3: Cinema Camera Rig (`cinema-camera.js`) ---
  const camRig = new CinemaCameraRig({
    mode: 'orbital',
    targetX: 0,
    targetY: 0.2,
    targetZ: -4.2,
  });

  return {
    id: 'cosmic-web',
    scaleTier: SCALE_TIERS.TIER_1_MACRO,
    cameraConfig: { fov: 48, near: 0.2, far: 520, minDist: 14.0, maxDist: 28.0, baseDist: 20.5 },
    bloomConfig: { strength: 0.54, radius: 0.45, threshold: 0.96 },
    getSceneMetrics: () => ({
      heroType: 'dark-matter-cosmic-web',
      superclusterHubs: hubs.length,
      filamentEdges: edges.length,
      galaxyPoints: GALAXY_COUNT,
      usesVolumetricStrata: true,
      usesAtmosphereSky: true,
      usesCinemaCameraRig: true,
    }),
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, stageRig = 0 }) {
      const framing = computeBatch3CameraFraming(aspect, {
        heroHalfWidth: 11.5,
        heroHalfHeight: 6.2,
        vFovDeg: 48,
        minDist: 15.0,
        maxDist: 23.5,
      });

      const sub = b.subEnergy ?? 0;
      const flux = b.spectralFlux ?? 0;
      const energy = b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.22 : stageRig === 2 ? 1.12 : stageRig === 3 ? 0.82 : 1.0;

      filamentMat.uniforms.uTime.value = b.simTime;
      filamentMat.uniforms.uSub.value = sub;
      filamentMat.uniforms.uFlux.value = flux;
      filamentMat.uniforms.uCentroid.value = centroid;
      filamentMat.uniforms.uRigGain.value = rigGain;

      hubMat.uniforms.uTime.value = b.simTime;
      hubMat.uniforms.uSub.value = sub;
      hubMat.uniforms.uFlux.value = flux;
      hubMat.uniforms.uRigGain.value = rigGain;

      galaxyMat.uniforms.uTime.value = b.simTime;
      galaxyMat.uniforms.uPixelRatio.value = pixelRatio;
      galaxyMat.uniforms.uSub.value = sub;
      galaxyMat.uniforms.uFlux.value = flux;
      galaxyMat.uniforms.uCentroid.value = centroid;
      galaxyMat.uniforms.uRigGain.value = rigGain;

      whimGas.uniforms.uTime.value = b.simTime;
      whimGas.uniforms.uAudioEnergy.value = 0.35 + energy * 0.85;
      whimGas.uniforms.uHighShimmer.value = flux;
      whimGas.uniforms.uPrimaryColor.value.setRGB(
        0.14 + centroid * 0.12,
        0.30 + centroid * 0.32,
        0.82 + centroid * 0.18
      );

      stars.update(b.time, pixelRatio);

      camRig.update(camera, {
        time: b.time,
        slowTime: b.slowTime,
        aspect,
        yaw,
        pitch: pitch * 0.65,
        tremorX: b.tremorX * 0.18,
        tremorY: b.tremorY * 0.18,
        tremorZ: b.tremorZ * 0.14,
        adaptiveDist: framing.distance,
      });

      return {
        godRayX: 0.5,
        godRayY: 0.52,
        godRayStrength: 0.10 + flux * 0.14,
        godRayColor: 0x6badff,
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
// 4. LIGO GRAVITY CHIRP (`cin3d-ligo-chirp`, Tier 1 Relativistic Cosmic)
// ============================================================================
export function buildLigoChirpScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };

  scene.background = new THREE.Color(0x010308);
  scene.fog = new THREE.FogExp2(0x020612, 0.011);

  // --- Shared Module 1: Relativistic Deep-Space Sky Backdrop ---
  const sky = track(createAtmosphereSky({
    radius: 360,
    sunDir: [-0.3, 0.45, -0.84],
    sunIntensity: 0.14,
    sunDiscSize: 0.008,
    turbidity: 1.2,
    mieG: 0.74,
    horizonHaze: 0.22,
    horizonColor: 0x07152a,
    zenithTint: 0x010207,
    alpenglowColor: 0x163868,
    alpenglowStrength: 0.18,
    starIntensity: 0.95,
    nightFloor: 0.34,
  }));
  scene.add(sky.mesh);

  const stars = track(createDeepStarfield({ count: 3800, radius: 240, galaxyTilt: 0.42 }));
  scene.add(stars.mesh);

  // --- Shared Module 2: 7-Pass Navier-Stokes Tidal Accretion Vortex (`fluid-solver.js`) ---
  const fluid = options.renderer
    ? track(new NavierStokesSolver(options.renderer, {
        profile: 'storm',
        aspect: 1.0,
        qualityTier: options.qualityTier || 'high',
        isSoftwareGl: Boolean(options.isSoftwareGl),
        baseVelHeight: 160,
        dyeMultiplier: 2,
        jacobiIterations: 18,
      }))
    : null;

  // --- High-Subdivision 180×180 Curved Spacetime Metric Manifold ---
  const manifoldGeo = track(new THREE.PlaneGeometry(54, 42, 180, 180));
  manifoldGeo.rotateX(-Math.PI * 0.5);
  // Pre-bake gentle resting Flamm paraboloid curvature into base vertices so World Normals AOV shows genuine 3D curvature!
  const mPos = manifoldGeo.attributes.position;
  for (let i = 0; i < mPos.count; i++) {
    const x = mPos.getX(i);
    const z = mPos.getZ(i);
    const s = computeLigoQuadrupoleStrain(x, z, 0, { sep: 2.85, wellDepth: 2.6, strainAmp: 0.52 });
    mPos.setY(i, s.y - 1.15);
  }
  manifoldGeo.computeVertexNormals();

  const manifoldMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOrbitAngle: { value: 0 },
      uSep: { value: 2.85 },
      uWellDepth: { value: 2.95 },
      uStrainAmp: { value: 0.62 },
      uChirpPulse: { value: 0.0 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      uniform float uOrbitAngle;
      uniform float uSep;
      uniform float uWellDepth;
      uniform float uStrainAmp;
      uniform float uChirpPulse;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec2 vPlaneXZ;
      varying float vStrain;
      varying float vWell;

      float evalHeight(vec2 xz, out float outStrain, out float outWell) {
        vec2 bh1 = vec2(cos(uOrbitAngle), sin(uOrbitAngle)) * uSep;
        vec2 bh2 = -bh1;
        float d1 = length(xz - bh1);
        float d2 = length(xz - bh2);
        float rs = 1.32;
        float well = -uWellDepth / sqrt(d1 * d1 + rs * rs) - uWellDepth / sqrt(d2 * d2 + rs * rs);

        float r = length(xz);
        float phi = atan(xz.y, xz.x);
        float env = smoothstep(uSep * 0.45, uSep * 1.45, r);
        float decay = 1.0 / sqrt(r + 1.85);
        float chirp = 1.0 + uChirpPulse * exp(-pow((r - 5.5 - uChirpPulse * 10.0) * 0.35, 2.0)) * 1.25;
        float wave = uStrainAmp * env * decay * chirp * cos(2.0 * phi - 0.92 * r + 2.0 * uOrbitAngle);

        outStrain = wave;
        outWell = well;
        return well + wave;
      }

      void main() {
        vec2 xz = position.xz;
        float s0, w0, sX, wX, sZ, wZ;
        float h = evalHeight(xz, s0, w0);
        float eps = 0.14;
        float hx = evalHeight(xz + vec2(eps, 0.0), sX, wX);
        float hz = evalHeight(xz + vec2(0.0, eps), sZ, wZ);

        vec3 displaced = vec3(xz.x, h - 1.15, xz.y);
        vNormal = normalize(vec3(h - hx, eps, h - hz));
        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vPlaneXZ = xz;
        vStrain = s0;
        vWell = w0;

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uCentroid;
      uniform float uRigGain;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec2 vPlaneXZ;
      varying float vStrain;
      varying float vWell;

      float aaGrid(vec2 coord, float thickness) {
        vec2 g = abs(fract(coord - 0.5) - 0.5) / max(vec2(0.0008), fwidth(coord));
        float line = min(g.x, g.y);
        return 1.0 - smoothstep(thickness, thickness + 1.15, line);
      }

      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, abs(dot(N, V))), 2.6);

        float majorG = aaGrid(vPlaneXZ * 0.625, 0.72);
        float minorG = aaGrid(vPlaneXZ * 2.5, 0.42) * 0.30;
        float grid = clamp(majorG + minorG, 0.0, 1.0);

        float crest = smoothstep(0.02, 0.32, vStrain);
        float trough = smoothstep(-0.02, -0.32, vStrain);
        float wellGlow = clamp(-vWell * 0.24, 0.0, 1.0);

        vec3 baseSapphire = mix(vec3(0.07, 0.38, 0.92), vec3(0.24, 0.76, 1.0), uCentroid);
        vec3 crestCyan = vec3(0.48, 0.92, 1.05);
        vec3 wellAmber = vec3(1.05, 0.58, 0.20);

        vec3 gridCol = mix(baseSapphire, crestCyan, crest * 0.85);
        gridCol = mix(gridCol, wellAmber, pow(wellGlow, 2.0) * 0.72);

        vec3 surfaceSheen = mix(vec3(0.008, 0.022, 0.056), baseSapphire * 0.18, fresnel + crest * 0.35);
        vec3 col = surfaceSheen + gridCol * grid * (0.72 + crest * 0.85 + wellGlow * 0.45) * uRigGain;
        col += vec3(0.03, 0.12, 0.32) * trough * 0.18;

        float edgeR = length(vec2(vPlaneXZ.x / 25.0, vPlaneXZ.y / 19.5));
        float alpha = smoothstep(1.02, 0.56, edgeR) * clamp(0.46 + grid * 0.50 + fresnel * 0.18, 0.0, 0.96);
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(col, alpha);
      }
    `,
  }));
  const manifoldMesh = new THREE.Mesh(manifoldGeo, manifoldMat);
  manifoldMesh.renderOrder = 1;
  scene.add(manifoldMesh);

  // --- Circumbinary Navier-Stokes Tidal Plasma Plane (carved cleanly around both horizons, zero whiteout!) ---
  const fluidPlaneGeo = track(new THREE.PlaneGeometry(18.0, 18.0));
  fluidPlaneGeo.rotateX(-Math.PI * 0.5);
  const fluidPlaneMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uFluidTex: { value: fluid ? fluid.scalarTexture : library.noiseLut },
      uHasFluid: { value: fluid ? 1.0 : 0.0 },
      uBh1: { value: new THREE.Vector2(2.85, 0) },
      uBh2: { value: new THREE.Vector2(-2.85, 0) },
      uEnergy: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec2 vXZ;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D uFluidTex;
      uniform float uHasFluid;
      uniform vec2 uBh1;
      uniform vec2 uBh2;
      uniform float uEnergy;
      uniform float uRigGain;
      varying vec2 vUv;
      varying vec2 vXZ;

      void main() {
        vec2 c = vUv * 2.0 - 1.0;
        float r = length(c);
        float outerMask = smoothstep(0.98, 0.35, r);
        // Carve crisp dark gravitational shadow cutouts right around both black hole horizons
        float d1 = length(vXZ - uBh1);
        float d2 = length(vXZ - uBh2);
        float holeCut = smoothstep(1.02, 1.55, d1) * smoothstep(1.02, 1.55, d2);

        vec4 f = uHasFluid > 0.5 ? texture2D(uFluidTex, vUv) : vec4(0.10, 0.22, 0.38, 0.0);
        float lum = length(f.rgb);
        // Soft S-curve tonal compression prevents any additive whiteout!
        vec3 tinted = vec3(f.r * 0.85, f.g * 0.56, f.b * 0.92) / (1.0 + lum * 1.15);
        vec3 col = tinted * (0.48 + uEnergy * 0.52) * uRigGain * outerMask * holeCut;
        float a = clamp(lum * 0.32 * outerMask * holeCut, 0.0, 0.55);
        gl_FragColor = vec4(col, a);
      }
    `,
  }));
  const fluidPlaneMesh = new THREE.Mesh(fluidPlaneGeo, fluidPlaneMat);
  fluidPlaneMesh.position.y = -0.85;
  fluidPlaneMesh.renderOrder = 2;
  scene.add(fluidPlaneMesh);

  // --- Binary Inspiral Black Holes (Pure Pitch-Black Horizons + Razor-Thin HDR Photon Rings + Doppler Disks) ---
  const horizonGeo = track(new THREE.SphereGeometry(1.04, 32, 24));
  const horizonMat = track(new THREE.MeshBasicMaterial({ color: 0x000000 }));

  const photonRingGeo = track(new THREE.PlaneGeometry(4.2, 4.2));
  const photonRingMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uEnergy: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 center = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 toCam = normalize(cameraPosition - center);
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        vec3 up = cross(toCam, right);
        vec3 wp = center + (right * position.x + up * position.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uRigGain;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0 || r < 0.49) discard;
        // Razor-thin golden Einstein photon ring right outside the pitch-black Schwarzschild shadow
        float ring = exp(-pow((r - 0.53) * 34.0, 2.0));
        float halo = exp(-pow((r - 0.62) * 7.5, 2.0)) * 0.28;
        vec3 col = mix(vec3(0.24, 0.64, 1.05), vec3(1.45, 0.98, 0.46), smoothstep(0.76, 0.51, r));
        float a = (ring * 1.15 + halo) * (0.72 + uEnergy * 0.48) * uRigGain;
        gl_FragColor = vec4(col * a, min(1.0, a));
      }
    `,
  }));

  const diskGeo = track(new THREE.RingGeometry(1.18, 2.75, 72, 4));
  diskGeo.rotateX(-Math.PI * 0.5);
  const diskMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      void main() {
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uRigGain;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;

      void main() {
        float r = length(vLocalPos.xz);
        float rn = clamp((r - 1.18) / 1.57, 0.0, 1.0);
        float angle = atan(vLocalPos.z, vLocalPos.x);

        // Relativistic Doppler beaming: approaching gas gleams bright white-gold, receding shifts deep amber-crimson
        vec3 tangent = normalize(vec3(-sin(angle), 0.0, cos(angle)));
        vec3 toCam = normalize(cameraPosition - vWorldPos);
        float beta = 0.48;
        float doppler = 1.0 / (1.14 * (1.0 - beta * dot(tangent, toCam)));
        float dopplerBoost = clamp(pow(doppler, 1.45), 0.25, 1.65);

        float spiral = 0.52 + 0.48 * sin(angle * 3.0 + r * 7.2 - uTime * 4.2);
        float radialFade = smoothstep(0.0, 0.14, rn) * pow(1.0 - rn, 1.65);

        vec3 hotInner = vec3(1.38, 1.02, 0.58);
        vec3 warmMid = vec3(0.95, 0.40, 0.12);
        vec3 coolOuter = vec3(0.18, 0.56, 0.98);
        vec3 col = mix(hotInner, warmMid, smoothstep(0.0, 0.55, rn));
        col = mix(col, coolOuter, smoothstep(0.55, 1.0, rn) * 0.52);

        float a = radialFade * spiral * dopplerBoost * (0.46 + uEnergy * 0.36) * uRigGain;
        gl_FragColor = vec4(col * a, min(0.92, a));
      }
    `,
  }));

  function createBlackHoleNode(scale = 1.0) {
    const g = new THREE.Group();
    g.scale.setScalar(scale);
    const hMesh = new THREE.Mesh(horizonGeo, horizonMat);
    hMesh.renderOrder = 10;
    const pMesh = new THREE.Mesh(photonRingGeo, photonRingMat);
    pMesh.renderOrder = 11;
    const dMesh = new THREE.Mesh(diskGeo, diskMat);
    dMesh.renderOrder = 9;
    g.add(hMesh, pMesh, dMesh);
    scene.add(g);
    return g;
  }

  const bh1 = createBlackHoleNode(1.06);
  const bh2 = createBlackHoleNode(0.92);

  // --- Shared Module 3: Deep-Space Relativistic Nebula Strata (`volumetric-strata.js`, exact [x,y,z] arrays!) ---
  const nebulaLayer = track(createVolumetricStrataLayer({
    type: 'aurora',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 8.5, -20.0],
    size: [54, 14, 18],
    density: 0.22,
    steps: 18,
    sunDir: [-0.3, 0.5, -0.8],
    primaryColor: 0x1668d8,
    secondaryColor: 0x30b4e8,
    accentColor: 0xffaa38,
    opacity: 0.28,
    additive: true,
  }));
  scene.add(nebulaLayer.mesh);

  const lookTarget = new THREE.Vector3(0, -1.25, 0);
  let chirpDecay = 0;

  function driveFluidBinary(orbitAngle, sep, energy, flux) {
    if (!fluid) return;
    fluid.resetEmitters();
    // Calibrated compact spiral dye injection so Navier-Stokes vortices stay crisp and high-contrast!
    const s = 0.72 + energy * 0.85 + flux * 0.55;
    const u1 = 0.5 + (Math.cos(orbitAngle) * sep) / 18.0;
    const v1 = 0.5 + (Math.sin(orbitAngle) * sep) / 18.0;
    const u2 = 1.0 - u1;
    const v2 = 1.0 - v1;
    const tx = -Math.sin(orbitAngle);
    const ty = Math.cos(orbitAngle);

    fluid.setEmitter(0, {
      x: u1, y: v1, radius: 0.026,
      fx: tx * 1.55 * s, fy: ty * 1.55 * s,
      temp: 0.35,
      dyeR: 0.28 * s, dyeG: 0.16 * s, dyeB: 0.06 * s, dyeA: 1.0,
      active: true,
    });
    fluid.setEmitter(1, {
      x: u2, y: v2, radius: 0.024,
      fx: -tx * 1.55 * s, fy: -ty * 1.55 * s,
      temp: 0.30,
      dyeR: 0.06 * s, dyeG: 0.20 * s, dyeB: 0.34 * s, dyeA: 1.0,
      active: true,
    });
  }

  return {
    id: 'ligo-chirp',
    scaleTier: SCALE_TIERS.TIER_1_MACRO,
    cameraConfig: { fov: 46, near: 0.2, far: 520, minDist: 14.0, maxDist: 28.0, baseDist: 19.5 },
    bloomConfig: { strength: 0.46, radius: 0.38, threshold: 1.04 },
    getFluidDebugTexture: () => (fluid ? fluid.scalarTexture : null),
    getSceneMetrics: () => ({
      heroType: 'ligo-binary-black-holes',
      manifoldSubdivisions: '180x180',
      usesFluidSolver: Boolean(fluid),
      usesVolumetricStrata: true,
      usesAtmosphereSky: true,
      fluidTelemetry: fluid ? fluid.getTelemetry() : null,
    }),
    warmup(renderer, steps = 72, _audioData, opts = {}) {
      if (!fluid || !renderer) return;
      fluid.syncBudget(renderer, {
        aspect: 1.0,
        qualityTier: opts.qualityTier || 'high',
        isSoftwareGl: Boolean(opts.isSoftwareGl),
      });
      fluid.warmup(renderer, Math.max(48, steps), (simT) => {
        driveFluidBinary(simT * 0.9, 2.85, 0.48, 0.14);
      }, 1 / 60);
    },
    preRender(renderer, _cam, { qualityTier, isSoftwareGl, dt = 1 / 60, time = 0, ballistics }) {
      if (!fluid) return;
      fluid.syncBudget(renderer, { aspect: 1.0, qualityTier, isSoftwareGl });
      const orbitAngle = (ballistics?.simTime ?? time) * 0.85;
      driveFluidBinary(orbitAngle, 2.85, ballistics?.energy ?? 0.35, ballistics?.spectralFlux ?? 0.1);
      fluid.step(renderer, dt, time);
      fluidPlaneMat.uniforms.uFluidTex.value = fluid.scalarTexture;
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, dt = 1 / 60, stageRig = 0 }) {
      const framing = computeBatch3CameraFraming(aspect, {
        heroHalfWidth: 10.5,
        heroHalfHeight: 5.8,
        vFovDeg: 46,
        minDist: 14.5,
        maxDist: 23.0,
      });

      const sub = b.subEnergy ?? 0;
      const flux = b.spectralFlux ?? 0;
      const energy = b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.12 : stageRig === 3 ? 0.84 : 1.0;

      chirpDecay = Math.max(flux * 1.4, chirpDecay * Math.exp(-dt * 2.2));

      const sep = 2.95 - sub * 0.25;
      const orbitAngle = b.simTime * 0.85;
      const wellDepth = 2.75 + sub * 1.05;
      const strainAmp = 0.52 + energy * 0.42 + chirpDecay * 0.35;

      const sample = computeLigoQuadrupoleStrain(0, 0, orbitAngle / 0.85, { sep, omega: 0.85 });
      const bhY = -1.15 - sub * 0.28;
      bh1.position.set(sample.bh1[0], bhY, sample.bh1[1]);
      bh2.position.set(sample.bh2[0], bhY, sample.bh2[1]);

      manifoldMat.uniforms.uTime.value = b.simTime;
      manifoldMat.uniforms.uOrbitAngle.value = orbitAngle;
      manifoldMat.uniforms.uSep.value = sep;
      manifoldMat.uniforms.uWellDepth.value = wellDepth;
      manifoldMat.uniforms.uStrainAmp.value = strainAmp;
      manifoldMat.uniforms.uChirpPulse.value = chirpDecay;
      manifoldMat.uniforms.uCentroid.value = centroid;
      manifoldMat.uniforms.uRigGain.value = rigGain;

      fluidPlaneMat.uniforms.uBh1.value.set(sample.bh1[0], sample.bh1[1]);
      fluidPlaneMat.uniforms.uBh2.value.set(sample.bh2[0], sample.bh2[1]);
      fluidPlaneMat.uniforms.uEnergy.value = 0.42 + energy * 0.72;
      fluidPlaneMat.uniforms.uRigGain.value = rigGain;

      photonRingMat.uniforms.uEnergy.value = 0.42 + energy * 0.65 + flux * 0.45;
      photonRingMat.uniforms.uRigGain.value = rigGain;
      diskMat.uniforms.uTime.value = b.simTime;
      diskMat.uniforms.uEnergy.value = 0.42 + sub * 0.65 + energy * 0.40;
      diskMat.uniforms.uRigGain.value = rigGain;

      nebulaLayer.uniforms.uTime.value = b.simTime;
      nebulaLayer.uniforms.uAudioEnergy.value = 0.35 + energy * 0.75;
      nebulaLayer.uniforms.uHighShimmer.value = flux;
      stars.update(b.time, pixelRatio);

      const camYaw = Math.sin(b.slowTime * 0.15) * 0.24 + yaw * 0.52;
      const camElev = 0.46 + Math.cos(b.slowTime * 0.12) * 0.06 + pitch * 0.28;
      const cosE = Math.cos(camElev);
      camera.position.set(
        Math.sin(camYaw) * cosE * framing.distance + b.tremorX * 0.6,
        Math.sin(camElev) * framing.distance + b.tremorY * 0.4,
        Math.cos(camYaw) * cosE * framing.distance
      );
      camera.lookAt(lookTarget);

      return {
        shockCenterX: 0.5,
        shockCenterY: 0.5,
        shockRadius: 0.12 + (1.0 - Math.min(1, chirpDecay)) * 0.45,
        shockStrength: chirpDecay * 0.008,
        godRayX: 0.5,
        godRayY: 0.52,
        godRayStrength: 0.10 + flux * 0.14,
        godRayColor: 0x75d6ff,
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

  const outerRingGeo = track(new THREE.TorusGeometry(6.2, 0.62, 16, 48));
  const rearEndcap = new THREE.Mesh(outerRingGeo, cobaltCryoMat);
  rearEndcap.position.z = -5.6;
  const midRing = new THREE.Mesh(outerRingGeo, titaniumMat);
  midRing.position.z = -2.2;
  const frontCutawayRing = new THREE.Mesh(track(new THREE.TorusGeometry(6.2, 0.56, 16, 40, Math.PI * 1.55)), cobaltCryoMat);
  frontCutawayRing.rotation.z = Math.PI * 0.42;
  frontCutawayRing.position.z = 2.4;
  colliderGroup.add(rearEndcap, midRing, frontCutawayRing);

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
  }
  colliderGroup.add(coilCasings);

  const beamPipe = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.24, 24.0, 20)), titaniumMat);
  beamPipe.rotation.x = Math.PI * 0.5;
  colliderGroup.add(beamPipe);

  const beamCoreMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.45 },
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
      uniform float uTime;
      uniform float uEnergy;
      varying vec2 vUv;
      void main() {
        float pulseA = pow(max(0.0, sin((vUv.y * 10.0 - uTime * 7.5) * 3.14159)), 8.0);
        float pulseB = pow(max(0.0, sin((vUv.y * 10.0 + uTime * 7.5) * 3.14159)), 8.0);
        vec3 col = vec3(0.36, 0.82, 1.25) * pulseA + vec3(1.35, 0.78, 0.30) * pulseB;
        float a = clamp((pulseA + pulseB) * (0.62 + uEnergy * 0.72), 0.0, 1.0);
        gl_FragColor = vec4(col, a);
      }
    `,
  }));
  const beamCore = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.11, 22.0, 12, 1, true)), beamCoreMat);
  beamCore.rotation.x = Math.PI * 0.5;
  colliderGroup.add(beamCore);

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

  const helixGeo = track(new THREE.BufferGeometry());
  helixGeo.setAttribute('position', new THREE.Float32BufferAttribute(helixPos, 3));
  helixGeo.setAttribute('uv', new THREE.Float32BufferAttribute(helixUv, 2));
  helixGeo.setAttribute('aTrackCol', new THREE.Float32BufferAttribute(helixColor, 3));
  helixGeo.setIndex(helixIndices);

  const helixMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uFlux: { value: 0.1 },
      uEnergy: { value: 0.4 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      attribute vec3 aTrackCol;
      varying vec2 vUv;
      varying vec3 vCol;
      void main() {
        vUv = uv;
        vCol = aTrackCol;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uFlux;
      uniform float uEnergy;
      uniform float uRigGain;
      varying vec2 vUv;
      varying vec3 vCol;

      void main() {
        float head = fract(uTime * 0.72 + vUv.y * 3.7);
        float d = vUv.x - head;
        float trail = smoothstep(-0.48, 0.0, d) * smoothstep(0.04, 0.0, d);
        float baseTrack = (1.0 - vUv.x) * (0.26 + uEnergy * 0.42);
        float a = clamp((baseTrack + trail * (1.15 + uFlux * 1.25)) * uRigGain, 0.0, 1.45);
        gl_FragColor = vec4(vCol * a, min(1.0, a));
      }
    `,
  }));
  colliderGroup.add(new THREE.Mesh(helixGeo, helixMat));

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
        float ndv = max(0.0, abs(dot(normalize(vNormal), normalize(cameraPosition - vWorldPos))));
        float core = pow(ndv, 5.5);
        float halo = pow(ndv, 1.8) * 0.55;
        float burst = 0.85 + uSub * 0.85 + uFlux * 0.95;
        vec3 col = mix(vec3(0.28, 0.82, 1.22), vec3(1.85, 1.35, 0.65), pow(ndv, 2.2));
        float a = (core * 1.45 + halo) * burst * uRigGain;
        gl_FragColor = vec4(col * a, min(1.0, a));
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

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.5, -mvPos.z);
        gl_PointSize = clamp(((1.1 + uFlux * 0.9) * 16.0 * uPixelRatio) / dist, 1.1, 5.5);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uRigGain;
      varying float vLife;
      varying float vSpecies;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float glow = exp(-r2 * 22.0);
        float fade = smoothstep(0.0, 0.08, vLife) * pow(1.0 - vLife, 1.35);
        vec3 col = mix(vec3(0.32, 0.88, 1.35), vec3(1.45, 0.86, 0.30), step(0.55, vSpecies));
        float a = glow * fade * 0.68 * uRigGain;
        gl_FragColor = vec4(col * a, min(1.0, a));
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

  // Shared Module 3: Live `CrtBeamEngine` (P11 Broadcast Cyan-Blue Dual-Trace Beam Monitor)
  const crtBeam = options.renderer
    ? track(new CrtBeamEngine(options.renderer, {
        phosphor: 'P11',
        traceMode: TRACE_MODES.DUAL_TRACE,
        fboSize: 512,
        segments: 256,
        hdrFloatSupported,
        isSoftwareGl: Boolean(options.isSoftwareGl),
      }))
    : null;

  // Prominently framed lower-right LHC Diagnostics Console Rack housing the live P11 CRT screen!
  const rackGroup = new THREE.Group();
  rackGroup.position.set(4.15, 0.72, -0.35);
  rackGroup.rotation.y = -0.38;
  rackGroup.rotation.x = -0.10;
  const rackCabinet = new THREE.Mesh(track(new THREE.BoxGeometry(2.85, 1.85, 1.18)), gunmetalMat);
  const rackBezel = new THREE.Mesh(track(new THREE.BoxGeometry(2.62, 1.56, 0.14)), titaniumMat);
  rackBezel.position.z = 0.56;
  const crtScreenMat = track(new THREE.MeshBasicMaterial({
    map: crtBeam ? crtBeam.texture : null,
    color: crtBeam ? 0xffffff : 0x20a8e0,
  }));
  const crtScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(2.26, 1.28)), crtScreenMat);
  crtScreen.position.z = 0.648;
  const ledMat = track(new THREE.MeshBasicMaterial({ color: 0x38e8ff }));
  const ledBar = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.08, 0.06)), ledMat);
  ledBar.position.set(-1.12, -0.68, 0.64);
  const ledAmber = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.08, 0.06)), track(new THREE.MeshBasicMaterial({ color: 0xff9c38 })));
  ledAmber.position.set(-0.88, -0.68, 0.64);
  rackGroup.add(rackCabinet, rackBezel, crtScreen, ledBar, ledAmber);
  gantryGroup.add(rackGroup);

  const lookTarget = new THREE.Vector3(0.35, -0.55, -1.8);

  return {
    id: 'cern-lhc',
    scaleTier: SCALE_TIERS.TIER_1_MACRO,
    cameraConfig: { fov: 46, near: 0.2, far: 420, minDist: 12.0, maxDist: 22.0, baseDist: 16.5 },
    bloomConfig: { strength: 0.44, radius: 0.36, threshold: 1.05 },
    getBeamTexture: () => (crtBeam ? crtBeam.texture : null),
    getSceneMetrics: () => ({
      heroType: 'cern-lhc-superconducting-collider',
      calorimeterSectors: SECTOR_COUNT,
      collisionSparks: SPARK_COUNT,
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesCrtBeamEngine: Boolean(crtBeam),
      usesDiegeticEq: true,
      beamTelemetry: crtBeam ? crtBeam.getTelemetry() : null,
    }),
    warmup(renderer, steps = 42, audioData, opts = {}) {
      if (!crtBeam || !renderer || !opts.audioTextures?.scopeWaveTex) return;
      crtBeam.warmup(renderer, Math.min(48, Math.max(24, steps)), {
        scopeWaveTex: opts.audioTextures.scopeWaveTex,
        uploadAudioStep: opts.uploadAudioStep,
        audioData,
        decayMul: 1.0,
      });
    },
    preRender(renderer, cam, { qualityTier, isSoftwareGl, dt = 1 / 60, time = 0, audioTextures, ballistics, phosphorDecayMul = 1.0 }) {
      if (crtBeam && audioTextures?.scopeWaveTex) {
        crtBeam.step(renderer, {
          scopeWaveTex: audioTextures.scopeWaveTex,
          dt,
          time,
          energy: ballistics?.energy ?? 0.45,
          flux: ballistics?.spectralFlux ?? 0.12,
          idleBlend: ballistics?.idleBlend ?? 0.0,
          decayMul: phosphorDecayMul,
          sweepPhase: time,
        });
        crtScreenMat.map = crtBeam.texture;
      }
      planarRefl.render(renderer, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
      const framing = computeBatch3CameraFraming(aspect, {
        heroHalfWidth: 8.6,
        heroHalfHeight: 5.8,
        vFovDeg: 46,
        minDist: 13.6,
        maxDist: 19.6,
      });

      const sub = b.subEnergy ?? 0;
      const flux = b.spectralFlux ?? 0;
      const energy = b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.12 : stageRig === 3 ? 0.84 : 1.0;

      if (audioTextures?.spectrumTex) {
        calMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        calMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
      }
      calMat.uniforms.uTime.value = b.simTime;
      calMat.uniforms.uEnergy.value = energy;
      calMat.uniforms.uCentroid.value = centroid;
      calMat.uniforms.uRigGain.value = rigGain;

      beamCoreMat.uniforms.uTime.value = b.simTime;
      beamCoreMat.uniforms.uEnergy.value = energy;

      helixMat.uniforms.uTime.value = b.simTime;
      helixMat.uniforms.uFlux.value = flux;
      helixMat.uniforms.uEnergy.value = energy;
      helixMat.uniforms.uRigGain.value = rigGain;

      vertexCoreMat.uniforms.uTime.value = b.simTime;
      vertexCoreMat.uniforms.uSub.value = sub;
      vertexCoreMat.uniforms.uFlux.value = flux;
      vertexCoreMat.uniforms.uRigGain.value = rigGain;

      sparkMat.uniforms.uTime.value = b.simTime;
      sparkMat.uniforms.uPixelRatio.value = pixelRatio;
      sparkMat.uniforms.uFlux.value = flux;
      sparkMat.uniforms.uEnergy.value = energy;
      sparkMat.uniforms.uRigGain.value = rigGain;

      vertexLight.intensity = (18.0 + sub * 24.0 + flux * 14.0) * rigGain;
      cherenkovLight.intensity = (12.0 + energy * 14.0) * rigGain;

      floorMatPack.uniforms.uTime.value = b.time;
      floorMatPack.uniforms.uAudioEnergy.value = (0.45 + sub * 0.85 + flux * 0.45) * rigGain;

      cryoMist.uniforms.uTime.value = b.simTime;
      cryoMist.uniforms.uAudioEnergy.value = 0.38 + energy * 0.72;
      cryoMist.uniforms.uHighShimmer.value = flux;

      // Frame live P11 CRT diagnostics console crisply in lower-right foreground across 4:3..32:9
      rackGroup.position.x = 3.15 + framing.wideFactor * 2.1;

      const camYaw = 0.10 + Math.sin(b.slowTime * 0.14) * 0.08 + yaw * 0.32;
      const camPitch = -0.02 + Math.cos(b.slowTime * 0.12) * 0.03 + pitch * 0.18;
      camera.position.set(
        Math.sin(camYaw) * framing.distance + b.tremorX * 0.35,
        -1.25 + camPitch * 2.2 + Math.sin(b.slowTime * 0.25) * 0.10 + b.tremorY * 0.25,
        Math.cos(camYaw) * framing.distance
      );
      camera.lookAt(lookTarget);

      return {
        godRayX: 0.49,
        godRayY: 0.54,
        godRayStrength: (0.14 + flux * 0.18 + sub * 0.10) * rigGain,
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
