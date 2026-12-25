// Sonora Cinema 3D — Upgrade Queue Batch 6 (Top 5 Flagship Optical, Fluid, Biological & Architectural Rebuilds)
// 1. cin3d-quantum-bloch        — Quantum Bloch Sphere (Tier 1: Cryogenic Dilution Sanctuary + Crystalline Bloch Sphere + 3 Gold Gimbals + Rabi Trail + P31 Tomography CRT)
// 2. cin3d-fog-matrix           — Volumetric Fog Matrix (Tier 1: Board-Formed Concrete Hall + 7x5 Motorized Beam Matrix + Live GPU Navier-Stokes Vortex Fog + Wet-Slate Mirror)
// 3. cin3d-schlieren-mach       — Supersonic Schlieren Mach Diamonds (Tier 2: 8-Part Inconel De Laval Nozzle + 6 Prandtl-Pack Mach Diamonds + Live CFD Shear Layer + 5.4m Schlieren Mirror + P11 CRT)
// 4. cin3d-starling-murmuration — Starling Murmuration Twilight Flock (Tier 2: 4,200 Articulated Swept-Wing Starlings + Topological Curl Flocking + Rayleigh-Ozone Estuary Sunset Mirror)
// 5. cin3d-brutalist-sanctuary  — Brutalist Light Shafts (Tier 1: Tadao Ando Board-Formed Concrete Sanctuary + 7 Diagonal Crepuscular Shafts + 6k Sunlit Dust Motes + Obsidian Water Basin)

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { createAtmosphereSky, projectCrepuscularSource } from './atmosphere-sky.js';
import { createPlanarReflection, createWetSurfaceMaterial, REFLECTION_EXCLUDE_LAYER } from './planar-reflection.js';
import { createVolumetricStrataLayer } from './volumetric-strata.js';
import { CrtBeamEngine, TRACE_MODES } from './crt-beam-engine.js';
import { NavierStokesSolver } from './fluid-solver.js';

// Reusable zero-GC math scratch objects
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _upY = new THREE.Vector3(0, 1, 0);
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _scaleV = new THREE.Vector3();
const _colA = new THREE.Color();
const _godRayProj = { x: 0.5, y: 0.5, visibility: 0 };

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
// PURE EXPORTED PHYSICS & FRAMING HELPERS (UNIT-TESTABLE IN NODE, ZERO DOM)
// ============================================================================

/**
 * Two-level quantum spinor Bloch Sphere state |psi> = cos(theta/2)|0> + e^{i phi} sin(theta/2)|1>.
 * Strictly conserves unit probability |alpha|^2 + |beta|^2 === 1 and returns Cartesian Bloch vector.
 */
export function computeBlochSpinorState(theta = Math.PI * 0.35, phi = 0, time = 0, rabiDrive = 0.4) {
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
 * Henyey-Greenstein forward-scattering + Beer-Lambert attenuation for the Volumetric Fog Matrix.
 */
export function computeFogMatrixScatter(cosAngle = 0.5, opticalDepth = 0.8, fogDensity = 0.6, g = 0.72) {
  const mu = Math.max(-1, Math.min(1, Number(cosAngle) || 0));
  const depth = Math.max(0, Number(opticalDepth) || 0);
  const rho = Math.max(0, Math.min(3, Number(fogDensity) || 0));
  const gg = Math.max(-0.92, Math.min(0.92, Number(g) || 0.72));

  const denom = Math.pow(Math.max(0.02, 1.0 + gg * gg - 2.0 * gg * mu), 1.5);
  const hgPhase = (1.0 - gg * gg) / (4.0 * Math.PI * denom);
  const transmittance = Math.exp(-depth * (0.35 + rho * 0.65));
  const radiance = Math.min(3.5, hgPhase * transmittance * (0.5 + rho * 1.45));

  return {
    hgPhase,
    transmittance,
    radiance,
  };
}

/**
 * Prandtl-Pack supersonic Mach diamond shock-cell field & Gladstone-Dale optical Schlieren gradient.
 * Mach angle mu = asin(1 / M), shock-cell wavelength lambda = 1.306 * sqrt(M^2 - 1).
 */
export function computeMachDiamondField(xNorm = 0.3, rNorm = 0.0, machNumber = 3.2, audioBoost = 0.4) {
  const x = Math.max(0, Math.min(1.5, Number(xNorm) || 0));
  const r = Math.abs(Number(rNorm) || 0);
  const M = Math.max(1.15, Math.min(6.0, (Number(machNumber) || 3.2) + Math.max(0, Number(audioBoost) || 0) * 0.42));

  const machAngleRad = Math.asin(1.0 / M);
  const beta = Math.sqrt(M * M - 1.0);
  const shockWavelength = 1.306 * beta * 0.056; // normalized cell period along jet length
  const phase = (x / Math.max(0.05, shockWavelength)) * Math.PI * 2.0;

  // Standing oblique diamond envelope narrowing slightly with downstream turbulent mixing
  const jetRadius = 0.42 + x * 0.24;
  const inJet = Math.exp(-Math.pow(r / Math.max(0.1, jetRadius), 2.2));
  const decay = Math.exp(-x * 1.35);

  // Oblique Mach cone crossing along x +/- beta * r
  const diamondWave = 0.5 + 0.5 * Math.cos(phase - r * beta * 3.8);
  const diamondNode = Math.pow(Math.max(0, diamondWave), 3.6) * inJet * decay;

  // Gladstone-Dale refractive density gradient d(rho)/dx
  const densityGradient = (-Math.sin(phase - r * beta * 3.8) * (Math.PI * 2.0 / Math.max(0.05, shockWavelength))) * inJet * decay * 0.08;
  const refractiveIndex = 1.0 + 0.000293 * (1.0 + diamondNode * 2.4);

  return {
    machNumber: M,
    machAngleRad,
    shockWavelength,
    diamondNode,
    densityGradient,
    refractiveIndex,
  };
}

/**
 * Deterministic 3D topological curl-attractor Starling Murmuration state for a bird index.
 * Produces sweeping organic ribbon waves, tangent heading, and physical banking roll angle.
 */
export function computeMurmurationFlockState(birdIndex = 0, time = 0, audioEnergy = 0.4, flockPhase = 0) {
  const idx = Math.max(0, Number(birdIndex) || 0);
  const t = Number(time) || 0;
  const e = Math.max(0, Math.min(2, Number(audioEnergy) || 0));
  const p0 = Number(flockPhase) || 0;

  // Golden-ratio spiral distribution across 3 intertwined ribbon streams
  const strand = idx % 3;
  const u = ((idx * 0.61803398875) % 1.0) * Math.PI * 2.0;
  const spread = (((idx * 0.38196601125) % 1.0) - 0.5) * 2.0;
  const sPhase = u + t * (0.48 + e * 0.24) + strand * 2.094 + p0;

  // Sweeping figure-8 / toroidal twilight ribbon over the coastal marsh
  const ribbonX = Math.sin(sPhase) * 14.5 + Math.sin(sPhase * 2.0 + t * 0.32) * 3.4;
  const ribbonY = 7.4 + Math.cos(sPhase * 1.5 - t * 0.26) * 2.9 + Math.sin(u * 3.0 + t * 0.85) * (0.85 + e * 0.72);
  const ribbonZ = -10.5 + Math.cos(sPhase) * 6.4 + Math.sin(sPhase * 2.0 - t * 0.22) * 2.8;

  const thickness = 1.15 + 0.85 * Math.sin(u * 4.0 - t * 0.9);
  const x = ribbonX + Math.cos(u * 7.0 + strand) * spread * thickness * 1.45;
  const y = ribbonY + Math.sin(u * 5.0 - strand * 1.7) * spread * thickness * 0.82;
  const z = ribbonZ + Math.sin(u * 9.0 + strand * 2.1) * spread * thickness * 1.25;

  // Analytic tangent velocity for heading & banking
  const vx = Math.cos(sPhase) * 14.5 + Math.cos(sPhase * 2.0 + t * 0.32) * 6.8;
  const vy = -Math.sin(sPhase * 1.5 - t * 0.26) * 4.35;
  const vz = -Math.sin(sPhase) * 6.4 + Math.cos(sPhase * 2.0 - t * 0.22) * 5.6;
  const speed = Math.hypot(vx, vy, vz) || 1.0;

  const lateralAccel = -Math.sin(sPhase) * 0.65;
  const bankRoll = Math.atan(lateralAccel * (0.8 + e * 0.45));
  const localDensity = 0.55 + 0.45 * Math.cos(u * 2.0 - t * 0.75 + strand);

  return {
    x,
    y,
    z,
    vx: vx / speed,
    vy: vy / speed,
    vz: vz / speed,
    bankRoll,
    localDensity,
  };
}

/**
 * Slanted brutalist concrete oculus sunbeam intensity & sunlit airborne dust mote scattering.
 */
export function computeBrutalistShaftIntensity(worldX = 0, worldY = 4.0, worldZ = 0, sunAngleRad = 0.56, dustDensity = 0.6) {
  const x = Number(worldX) || 0;
  const y = Math.max(0, Number(worldY) || 0);
  const z = Number(worldZ) || 0;
  const ang = Math.max(0.1, Math.min(1.25, Number(sunAngleRad) || 0.56));
  const dust = Math.max(0, Math.min(2, Number(dustDensity) || 0.6));

  // Project point along the slanted sunbeam slab axis (raking from upper-left to lower-right)
  const slabCenter = (y - 6.0) * Math.tan(ang);
  const distToBeam = Math.abs(x - slabCenter);
  const zFade = Math.exp(-Math.pow(z / 12.0, 2.0));
  const beamCore = Math.exp(-Math.pow(distToBeam / 1.15, 2.0)) * zFade;

  // Exponential dust density settles heavier near the reflective water basin floor
  const heightDust = dust * Math.exp(-y * 0.085);
  const moteRadiance = beamCore * (0.28 + heightDust * 1.15);

  return {
    beamCore,
    heightDust,
    moteRadiance,
  };
}

/**
 * Aspect-adaptive 4:3..32:9 camera framing helper ensuring hero landmarks and pedestals stay uncropped.
 */
export function computeBatch6CameraFraming(aspect = 16 / 9, {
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

  // --- Cryostat Chamber Outer Architectural Pillars (32:9 Framing Wings) ---
  const pillarGeo = track(new THREE.CylinderGeometry(0.42, 0.48, 12.0, 20));
  const collarGeo = track(new THREE.TorusGeometry(0.54, 0.06, 12, 28));
  const pillarXs = [-11.5, -7.2, 7.2, 11.5];
  const pillarZs = [-6.2, -3.4, -3.4, -6.2];
  for (let i = 0; i < pillarXs.length; i++) {
    const p = new THREE.Mesh(pillarGeo, darkTitaniumMat);
    p.position.set(pillarXs[i], 6.0, pillarZs[i]);
    scene.add(p);
    for (const cy of [0.35, 3.8, 7.8]) {
      const col = new THREE.Mesh(collarGeo, cryoGoldMat);
      col.rotation.x = Math.PI * 0.5;
      col.position.set(pillarXs[i], cy, pillarZs[i]);
      scene.add(col);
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
  }

  // 6 vertical stainless/copper support rods & curved cryogenic coaxial microwave drive lines
  const rodGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 2.0, 12));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    const rod = new THREE.Mesh(rodGeo, darkTitaniumMat);
    rod.position.set(Math.cos(a) * 2.2, 0.72, Math.sin(a) * 2.2);
    cryoGroup.add(rod);

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 2.95, 1.35, Math.sin(a) * 2.95),
      new THREE.Vector3(Math.cos(a) * 3.15, 0.25, Math.sin(a) * 3.15),
      new THREE.Vector3(Math.cos(a) * 2.45, -0.85, Math.sin(a) * 2.45),
      new THREE.Vector3(Math.cos(a) * 2.10, -1.65, Math.sin(a) * 2.10),
    ]);
    const coaxMesh = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 24, 0.038, 8, false)), copperCoaxMat);
    cryoGroup.add(coaxMesh);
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

  // Polar |0> (North) & |1> (South) machined cryogenic axis spires
  const axisShaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.024, 0.024, SPHERE_R * 2.55, 16)), darkTitaniumMat);
  const poleCapGeo = track(new THREE.ConeGeometry(0.14, 0.38, 20));
  const northPole = new THREE.Mesh(poleCapGeo, cryoGoldMat);
  northPole.position.y = SPHERE_R * 1.24;
  const southPole = new THREE.Mesh(poleCapGeo, cryoGoldMat);
  southPole.rotation.x = Math.PI;
  southPole.position.y = -SPHERE_R * 1.24;
  blochGroup.add(axisShaft, northPole, southPole);

  // 2. Optical Glass Bloch Cavity Shell (Calibrated Fresnel + Latitude/Longitude Coordinate Etching)
  const blochShellUniforms = {
    uTime: { value: 0 },
    uBlochDir: { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() },
    uAudioSpectrumTex: { value: library.noiseLut },
    uEnergy: { value: 0.4 },
    uCentroid: { value: 0.5 },
  };
  const blochShellMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    uniforms: blochShellUniforms,
    vertexShader: `
      varying vec3 vLocalDir;
      varying vec3 vWorldN;
      varying vec3 vWorldPos;
      void main() {
        vLocalDir = normalize(position);
        vWorldN = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform vec3 uBlochDir;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uEnergy;
      uniform float uCentroid;
      varying vec3 vLocalDir;
      varying vec3 vWorldN;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vWorldN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = max(0.0, dot(N, V));
        float fresnel = pow(1.0 - ndv, 3.2);

        vec3 d = normalize(vLocalDir);
        float theta = acos(clamp(d.y, -1.0, 1.0));
        float phi = atan(d.z, d.x);

        // Crisp anti-aliased spherical coordinate graticule lines
        float latLine = smoothstep(0.955, 0.996, abs(cos(theta * 6.0)));
        float lonLine = smoothstep(0.962, 0.996, abs(cos(phi * 6.0)));
        float eqLine = exp(-pow(d.y * 26.0, 2.0));
        float grid = max(max(latLine, lonLine) * 0.45, eqLine * 0.85);

        // Live quantum probability-amplitude interference wave centered on Bloch state vector
        float stateAlign = dot(d, normalize(uBlochDir));
        float spot = pow(max(0.0, stateAlign), 12.0);
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(theta / 3.14159, 0.02, 0.98), 0.5)).r;
        float ripple = 0.5 + 0.5 * sin(acos(clamp(stateAlign, -1.0, 1.0)) * 16.0 - uTime * 3.8);

        vec3 glassCol = mix(vec3(0.09, 0.48, 0.96), vec3(0.24, 0.86, 1.18), uCentroid);
        vec3 goldCol = vec3(1.32, 0.88, 0.34);

        vec3 col = glassCol * (fresnel * 0.72 + grid * (0.34 + spec * 0.45))
                 + mix(glassCol, goldCol, 0.55) * spot * (0.95 + uEnergy * 0.85)
                 + glassCol * ripple * fresnel * (0.20 + spec * 0.38);

        float alpha = clamp(fresnel * 0.52 + grid * 0.36 + spot * 0.55, 0.0, 0.86);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  }));
  const blochShell = new THREE.Mesh(track(new THREE.SphereGeometry(SPHERE_R, 72, 56)), blochShellMat);
  blochGroup.add(blochShell);

  // 3. Internal Multi-Lobed Quantum Orbital Probability Wavepacket (Translucent Interference Fringes — Zero Solid Blob!)
  const spinorUniforms = {
    uTime: { value: 0 },
    uEnergy: { value: 0.4 },
    uAudioSpectrumTex: { value: library.noiseLut },
    uBlochDir: { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() },
  };
  const spinorMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: spinorUniforms,
    vertexShader: `
      uniform float uTime;
      uniform float uEnergy;
      uniform sampler2D uAudioSpectrumTex;
      varying vec3 vDir;
      varying vec3 vWorldN;
      varying vec3 vWorldPos;
      varying float vOrbital;
      void main() {
        vDir = normalize(position);
        float th = acos(clamp(vDir.y, -1.0, 1.0));
        float ph = atan(vDir.z, vDir.x);
        float amp = texture2D(uAudioSpectrumTex, vec2(clamp(th / 3.14159, 0.03, 0.97), 0.5)).r;
        // Authentic spherical harmonic Y_3,2 + d_z2 toroidal quadrupole wavepacket
        float y32 = sin(th) * sin(th) * cos(th) * cos(3.0 * ph - uTime * 1.45);
        float dz2 = 0.5 * (3.0 * vDir.y * vDir.y - 1.0);
        float harmonic = y32 * 0.75 + dz2 * 0.32;
        vOrbital = harmonic;
        vec3 p = position * (0.94 + (0.16 + uEnergy * 0.22 + amp * 0.20) * harmonic);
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
      uniform float uEnergy;
      varying vec3 vDir;
      varying vec3 vWorldN;
      varying vec3 vWorldPos;
      varying float vOrbital;
      void main() {
        vec3 N = normalize(vWorldN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float rim = pow(1.0 - abs(dot(N, V)), 2.6);
        float th = acos(clamp(vDir.y, -1.0, 1.0));
        float ph = atan(vDir.z, vDir.x);
        // Fine quantum interference contour fringes + phase-colored orbital lobes
        float fringe = smoothstep(0.76, 0.98, abs(sin(th * 14.0 - uTime * 2.2) * cos(ph * 6.0 + uTime * 1.1)));
        float phaseSign = smoothstep(-0.22, 0.22, vOrbital);
        vec3 cCyan = vec3(0.14, 0.78, 1.38);
        vec3 cViolet = vec3(0.56, 0.32, 1.32);
        vec3 cGold = vec3(1.36, 0.88, 0.34);
        vec3 col = mix(cViolet, cCyan, phaseSign);
        col = mix(col, cGold, pow(max(0.0, dot(normalize(vDir), normalize(uBlochDir))), 4.0) * 0.72);
        float intensity = (rim * 0.78 + fringe * 0.42 + abs(vOrbital) * 0.35) * (0.58 + uEnergy * 0.45);
        gl_FragColor = vec4(col * intensity, clamp(rim * 0.55 + fringe * 0.28, 0.0, 0.76));
      }
    `,
  }));
  const spinorCore = new THREE.Mesh(track(new THREE.SphereGeometry(0.72, 72, 56)), spinorMat);
  blochGroup.add(spinorCore);

  // 4. Articulated Glowing Bloch State-Vector Arrow (|psi> Needle + Tip + Equatorial Projection Ring)
  const stateArrowGroup = new THREE.Group();
  blochGroup.add(stateArrowGroup);
  const arrowShaftMat = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.05, 0.42) }));
  const arrowTipMat = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.85, 1.48, 0.72) }));
  const arrowShaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.042, 0.056, SPHERE_R * 0.84, 16)), arrowShaftMat);
  arrowShaft.position.y = SPHERE_R * 0.42;
  const arrowTip = new THREE.Mesh(track(new THREE.ConeGeometry(0.145, 0.42, 20)), arrowTipMat);
  arrowTip.position.y = SPHERE_R * 0.90;
  const arrowNode = new THREE.Mesh(track(new THREE.SphereGeometry(0.13, 18, 14)), arrowTipMat);
  arrowNode.position.y = SPHERE_R * 0.98;
  stateArrowGroup.add(arrowShaft, arrowTip, arrowNode);

  // 5. 2,400 Coherent Rabi Precession Phase-Trail Photons
  const PHOTON_COUNT = 2400;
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
        float ang = uTime * (0.42 + aSeed.x * 0.35) + aSeed.y * 6.2831;
        float c = cos(ang);
        float s = sin(ang);
        vec3 p = position;
        p.xz = mat2(c, -s, s, c) * p.xz;
        p.y += sin(uTime * 1.2 + aSeed.x * 12.0) * (0.06 + uEnergy * 0.08);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        vMix = aSeed.x;
        float pulse = 0.52 + 0.48 * sin(uTime * 3.0 + aSeed.y * 18.0);
        vAlpha = pulse * (0.58 + uFlux * 0.55 + uEnergy * 0.22);
        gl_PointSize = clamp((24.0 * aSeed.z * uPixelRatio) / max(1.5, -mv.z), 2.0, 10.5);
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

  // --- Shared Module 3: Elevated Lower-Right P31 Quantum State-Tomography CRT (Uncropped across 4:3/16:9/32:9!) ---
  const crtBeam = options.renderer
    ? track(new CrtBeamEngine(options.renderer, {
        phosphor: 'P31',
        traceMode: TRACE_MODES.LISSAJOUS,
        fboSize: 512,
        segments: 256,
        gain: 1.12,
      }))
    : null;

  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(4.15, 1.48, 2.25);
  consoleGroup.rotation.y = -0.40;
  consoleGroup.scale.setScalar(0.82);
  scene.add(consoleGroup);

  const crtPedestal = new THREE.Mesh(track(new THREE.BoxGeometry(1.70, 1.12, 0.80)), darkTitaniumMat);
  crtPedestal.position.set(0, -1.26, -0.04);
  const crtChassis = new THREE.Mesh(track(new THREE.BoxGeometry(2.34, 1.50, 1.08)), darkTitaniumMat);
  const crtBezel = new THREE.Mesh(track(new THREE.BoxGeometry(2.08, 1.22, 0.12)), cryoGoldMat);
  crtBezel.position.set(0, 0.04, 0.52);
  const crtScreenMat = track(new THREE.MeshBasicMaterial({
    map: crtBeam ? crtBeam.texture : library.cloudSpriteA,
    color: new THREE.Color(1.14, 1.28, 1.20),
  }));
  const crtScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(1.90, 1.04)), crtScreenMat);
  crtScreen.position.set(0, 0.04, 0.59);
  consoleGroup.add(crtPedestal, crtChassis, crtBezel, crtScreen);

  const lookTarget = new THREE.Vector3(0.28, 3.85, 0.0);

  return {
    id: 'quantum-bloch',
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: 44,
    exposure: 0.96,
    chromatic: 0.0009,
    vignette: 0.28,
    grain: 0.014,
    bloom: { strength: 0.30, radius: 0.26, threshold: 1.42 },
    cameraConfig: { baseDist: 13.8, heroHalfWidth: 7.4, margin: 1.12, minFactor: 0.88, maxFactor: 1.46 },
    getBeamTexture: () => (crtBeam ? crtBeam.texture : null),
    getSceneMetrics: () => ({
      heroType: 'quantum-bloch-sphere',
      photonCount: PHOTON_COUNT,
      usesPlanarReflection: true,
      usesCrtBeamEngine: Boolean(crtBeam),
      usesVolumetricStrata: true,
      usesDiegeticEq: true,
      beamTelemetry: crtBeam ? crtBeam.getTelemetry() : null,
    }),
    warmup(renderer, steps = 40, audioData, opts = {}) {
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
          flux: ballistics?.spectralFlux ?? 0.14,
          idleBlend: ballistics?.idleBlend ?? 0.0,
          decayMul: phosphorDecayMul,
          sweepPhase: time,
        });
        crtScreenMat.map = crtBeam.texture;
      }
      planarRefl.render(renderer, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
      const framing = computeBatch6CameraFraming(aspect, {
        heroHalfWidth: 7.2,
        heroHalfHeight: 4.9,
        vFovDeg: 44,
        minDist: 12.6,
        maxDist: 19.6,
      });

      const spinor = computeBlochSpinorState(Math.PI * 0.34 + b.bass * 0.42, b.slowTime * 0.65, b.simTime, 0.35 + b.energy * 0.85);
      _vecA.set(spinor.blochVector.x, spinor.blochVector.y, spinor.blochVector.z).normalize();
      _quatA.setFromUnitVectors(_upY, _vecA);
      stateArrowGroup.quaternion.copy(_quatA);

      merRingA.rotation.y = b.slowTime * 0.24;
      merRingB.rotation.x = Math.sin(b.slowTime * 0.18) * 0.22;
      eqRing.rotation.z = Math.sin(b.slowTime * 0.15) * 0.06;

      blochShellUniforms.uTime.value = b.simTime;
      blochShellUniforms.uBlochDir.value.copy(_vecA);
      blochShellUniforms.uEnergy.value = b.energy;
      blochShellUniforms.uCentroid.value = b.spectralCentroid ?? 0.5;
      if (audioTextures?.spectrumTex) {
        blochShellUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        spinorUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        bandBarUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
      }

      spinorUniforms.uTime.value = b.simTime;
      spinorUniforms.uEnergy.value = b.energy;
      spinorUniforms.uBlochDir.value.copy(_vecA);

      bandBarUniforms.uEnergy.value = b.energy;
      bandBarUniforms.uTime.value = b.simTime;

      photonUniforms.uTime.value = b.simTime;
      photonUniforms.uPixelRatio.value = pixelRatio || 1;
      photonUniforms.uFlux.value = b.spectralFlux ?? 0.18;
      photonUniforms.uEnergy.value = b.energy;

      // Stage lighting rigs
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
      coreLight.intensity = 12.0 + b.energy * 12.0 + b.coreFlash * 8.0;
      flangeLight.intensity = 5.5 + b.bass * 4.2;

      cryoMist.uniforms.uTime.value = b.simTime;
      cryoMist.uniforms.uAudioEnergy.value = b.energy;
      cryoMist.uniforms.uHighShimmer.value = b.high;
      benchFloorPack.uniforms.uTime.value = b.simTime;
      benchFloorPack.uniforms.uAudioEnergy.value = b.energy;

      const camYaw = Math.sin(b.slowTime * 0.16) * 0.12 + yaw * 0.42;
      const camElev = 3.95 + Math.sin(b.slowTime * 0.11) * 0.35 + pitch * 2.4;
      camera.position.set(
        Math.sin(camYaw) * framing.distance,
        camElev,
        Math.cos(camYaw) * framing.distance
      );
      camera.lookAt(lookTarget);

      return { heatShimmer: 0.0, shockStrength: 0.0 };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// SCENE 2: VOLUMETRIC FOG MATRIX (`cin3d-fog-matrix`) — TIER 1 + LIVE GPU CFD
// ============================================================================
export function buildFogMatrixScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const renderer = options.renderer || null;
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x05070d);
  scene.fog = new THREE.FogExp2(0x060810, 0.018);
  scene.environment = library.envRT.texture;

  // --- Shared Module 1: True GPU Navier-Stokes Rolling Fog Sea (`fluid-solver.js`) ---
  const fogSolver = track(new NavierStokesSolver(renderer, {
    profile: 'storm',
    aspect: 1.4,
    qualityTier: options.qualityTier ?? 0,
    isSoftwareGl: Boolean(options.isSoftwareGl),
    baseVelHeight: 160,
    dyeMultiplier: 1.6,
    jacobiIterations: 16,
  }));

  const configureFogFluids = (t, bass, mid, high, gain = 1.0) => {
    const slow = t * 0.48;
    const drive = (0.72 + bass * 0.85) * gain;
    const curl = (0.58 + mid * 0.72 + high * 0.42) * gain;
    fogSolver.resetEmitters();
    // Cross-hall opposing fog-nozzle vortices generating realistic swirling exhibition haze
    fogSolver.setEmitter(0, {
      x: 0.18 + 0.05 * Math.sin(slow * 0.7),
      y: 0.35 + 0.16 * Math.cos(slow * 0.55),
      radius: 0.085,
      fx: (1.15 + 0.35 * Math.sin(slow * 0.8)) * drive,
      fy: Math.cos(slow * 0.9) * 0.65 * curl,
      temp: 0.92 + bass * 0.45,
      dyeR: 1.35,
      dyeG: 0.95,
      dyeB: 0.42,
      dyeA: 1.0,
      active: 1.0,
    });
    fogSolver.setEmitter(1, {
      x: 0.82 + 0.05 * Math.cos(slow * 0.65),
      y: 0.65 + 0.16 * Math.sin(slow * 0.5),
      radius: 0.085,
      fx: -(1.12 + 0.35 * Math.cos(slow * 0.75)) * drive,
      fy: Math.sin(slow * 0.85) * 0.65 * curl,
      temp: 0.88 + mid * 0.45,
      dyeR: 0.45,
      dyeG: 1.15,
      dyeB: 1.45,
      dyeA: 1.0,
      active: 1.0,
    });
    fogSolver.setEmitter(2, {
      x: 0.50 + 0.18 * Math.sin(slow * 0.42),
      y: 0.50 + 0.12 * Math.cos(slow * 0.58),
      radius: 0.075,
      fx: Math.cos(slow * 1.1) * 0.85 * curl,
      fy: Math.sin(slow * 1.1) * 0.85 * curl,
      temp: 1.10 + bass * 0.55,
      dyeR: 1.05,
      dyeG: 1.15,
      dyeB: 1.25,
      dyeA: 1.0,
      active: 1.0,
    });
  };

  // --- Architectural Exhibition Lighting Rig ---
  const hemiLight = new THREE.HemisphereLight(0x4c6896, 0x16120e, 0.46);
  scene.add(hemiLight);

  const keyAmber = new THREE.DirectionalLight(0xffb45c, 1.35);
  keyAmber.position.set(-10, 14, 6);
  scene.add(keyAmber);

  const keyCyan = new THREE.DirectionalLight(0x3ec8ff, 1.25);
  keyCyan.position.set(10, 14, -4);
  scene.add(keyCyan);

  const hallAmberPt = new THREE.PointLight(0xffa444, 14.0, 26.0, 1.5);
  hallAmberPt.position.set(-4.2, 6.2, -2.0);
  scene.add(hallAmberPt);

  const hallCyanPt = new THREE.PointLight(0x32ccff, 14.0, 26.0, 1.5);
  hallCyanPt.position.set(4.2, 6.2, -3.5);
  scene.add(hallCyanPt);

  // --- Shared Module 2: Sealed Wet-Slate Exhibition Mirror Floor (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.01,
  }));

  const slateFloorPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.brutalistConcrete.normalMap,
    roughnessMap: library.brutalistConcrete.roughnessMap,
    mode: 'glacial-water',
    rippleIntensity: 0.025,
    reflectStrength: 0.88,
    roughnessScale: 0.16,
    distortion: 0.003,
    baseColor: new THREE.Color(0x070a12),
    fogColor: new THREE.Color(0x060a14),
    fogDensity: 0.016,
    accentLightPos: new THREE.Vector3(-4.0, 6.0, -2.0),
    accentLightColor: new THREE.Color(0xffaa48),
    secondLightColor: new THREE.Color(0x34ccff),
  });
  track(slateFloorPack.material);

  const floorGeo = track(new THREE.PlaneGeometry(76, 76, 1, 1));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMesh = new THREE.Mesh(floorGeo, slateFloorPack.material);
  scene.add(floorMesh);

  // --- Shared Module 3: Ambient Cavernous Hall Mist (`volumetric-strata.js`) ---
  const hallMist = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 3.6, -13.5],
    size: [36, 10, 10],
    density: 0.28,
    steps: 18,
    colorA: new THREE.Color(0x246aa8),
    colorB: new THREE.Color(0xa66428),
  }));
  scene.add(hallMist.mesh);

  // --- Board-Formed Concrete Exhibition Architecture (`library.brutalistConcrete`) ---
  const concreteMat = track(new THREE.MeshStandardMaterial({
    color: 0x585f6e,
    map: library.brutalistConcrete.map,
    normalMap: library.brutalistConcrete.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: library.brutalistConcrete.roughnessMap,
    roughness: 0.84,
    metalness: 0.06,
  }));

  const trussMat = track(new THREE.MeshStandardMaterial({
    color: 0x2c3342,
    normalMap: library.brushedMetal.normalMap,
    roughnessMap: library.brushedMetal.roughnessMap,
    roughness: 0.34,
    metalness: 0.84,
  }));

  // Rear monolithic wall + flanking 32:9 wing colonnade piers & concrete gallery benches
  const rearWall = new THREE.Mesh(track(new THREE.BoxGeometry(52, 16, 1.4)), concreteMat);
  rearWall.position.set(0, 8.0, -18.0);
  scene.add(rearWall);

  const pierGeo = track(new THREE.BoxGeometry(1.35, 13.5, 1.65));
  const benchGeo = track(new THREE.BoxGeometry(1.1, 0.52, 4.6));
  for (const side of [-1, 1]) {
    for (let b = 0; b < 4; b++) {
      const pier = new THREE.Mesh(pierGeo, concreteMat);
      pier.position.set(side * 12.6, 6.75, -13.5 + b * 4.8);
      scene.add(pier);
    }
    const bench = new THREE.Mesh(benchGeo, concreteMat);
    bench.position.set(side * 9.8, 0.26, -2.5);
    scene.add(bench);
  }

  // --- Overhead 7×5 Motorized Ceiling Truss Grid & 35 Articulated Optical Beam Fixtures ---
  const COLS = 7;
  const ROWS = 5;
  const TOTAL_BEAMS = COLS * ROWS;
  const CEIL_Y = 9.2;

  // Truss longitudinal & transverse girders
  const longGirderGeo = track(new THREE.BoxGeometry(0.28, 0.34, 15.5));
  for (let c = 0; c < COLS; c++) {
    const x = (c - (COLS - 1) * 0.5) * 2.85;
    const g = new THREE.Mesh(longGirderGeo, trussMat);
    g.position.set(x, CEIL_Y + 0.48, -4.2);
    scene.add(g);
  }
  const crossGirderGeo = track(new THREE.BoxGeometry(20.5, 0.30, 0.28));
  for (let r = 0; r < ROWS; r++) {
    const z = -10.2 + r * 3.0;
    const g = new THREE.Mesh(crossGirderGeo, trussMat);
    g.position.set(0, CEIL_Y + 0.48, z);
    scene.add(g);
  }

  // 35 Moving-Head Optical Fixture Housings + 35 HDR Emissive Xenon/Amber Aperture Lenses (`InstancedMesh`)
  const headGeo = track(new THREE.CylinderGeometry(0.24, 0.28, 0.56, 16));
  const headInst = new THREE.InstancedMesh(headGeo, trussMat, TOTAL_BEAMS);
  const lensGeo = track(new THREE.CylinderGeometry(0.21, 0.21, 0.06, 16));
  // 35 Volumetric Light Shaft Cones modulated live by GPU Navier-Stokes Fog + `uAudioSpectrumTex` (`InstancedMesh`)
  const coneGeo = track(new THREE.ConeGeometry(1.14, 9.5, 24, 1, true));
  coneGeo.translate(0, -4.75, 0); // Pivot at fixture aperture at top!

  const aBeamMeta = new Float32Array(TOTAL_BEAMS * 4); // x: colNorm, y: rowNorm, z: worldX, w: worldZ
  let idx = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = (c - (COLS - 1) * 0.5) * 2.85;
      const z = -10.2 + r * 3.0;
      aBeamMeta[idx * 4] = c / (COLS - 1);
      aBeamMeta[idx * 4 + 1] = r / (ROWS - 1);
      aBeamMeta[idx * 4 + 2] = x;
      aBeamMeta[idx * 4 + 3] = z;

      _vecA.set(x, CEIL_Y, z);
      _quatA.identity();
      _scaleV.set(1, 1, 1);
      _mat4.compose(_vecA, _quatA, _scaleV);
      headInst.setMatrixAt(idx, _mat4);
      idx++;
    }
  }
  headInst.instanceMatrix.needsUpdate = true;
  headInst.frustumCulled = false;
  scene.add(headInst);

  lensGeo.setAttribute('aBeamMeta', new THREE.InstancedBufferAttribute(aBeamMeta, 4));
  coneGeo.setAttribute('aBeamMeta', new THREE.InstancedBufferAttribute(aBeamMeta, 4));
  const beamUniforms = {
    uTime: { value: 0 },
    uEnergy: { value: 0.45 },
    uCentroid: { value: 0.5 },
    uAudioSpectrumTex: { value: library.noiseLut },
    uFluidScalar: { value: fogSolver.scalarTexture },
    uFluidNormal: { value: fogSolver.normalTexture },
  };
  const lensMat = track(new THREE.ShaderMaterial({
    uniforms: beamUniforms,
    vertexShader: `
      attribute vec4 aBeamMeta;
      varying vec4 vMeta;
      void main() {
        vMeta = aBeamMeta;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uCentroid;
      uniform sampler2D uAudioSpectrumTex;
      varying vec4 vMeta;
      void main() {
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vMeta.x * 0.85 + 0.06, 0.02, 0.98), 0.5)).r;
        float rowWave = 0.68 + 0.32 * sin(uTime * 1.15 - vMeta.y * 4.2 + vMeta.x * 2.8);
        float isCyan = smoothstep(0.35, 0.65, fract(vMeta.x * 3.0 + vMeta.y * 2.0) + (uCentroid - 0.5) * 0.25);
        vec3 col = mix(vec3(1.95, 1.18, 0.45), vec3(0.42, 1.55, 2.20), isCyan);
        gl_FragColor = vec4(col * rowWave * (0.85 + spec * 0.85 + uEnergy * 0.35), 1.0);
      }
    `,
  }));
  const lensInst = new THREE.InstancedMesh(lensGeo, lensMat, TOTAL_BEAMS);
  for (let i = 0; i < TOTAL_BEAMS; i++) {
    _vecA.set(aBeamMeta[i * 4 + 2], CEIL_Y - 0.28, aBeamMeta[i * 4 + 3]);
    _quatA.identity();
    _scaleV.set(1, 1, 1);
    _mat4.compose(_vecA, _quatA, _scaleV);
    lensInst.setMatrixAt(i, _mat4);
  }
  lensInst.instanceMatrix.needsUpdate = true;
  lensInst.frustumCulled = false;
  scene.add(lensInst);

  const beamMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: beamUniforms,
    vertexShader: `
      attribute vec4 aBeamMeta;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldN;
      varying vec4 vMeta;
      void main() {
        vUv = uv;
        vMeta = aBeamMeta;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uCentroid;
      uniform sampler2D uAudioSpectrumTex;
      uniform sampler2D uFluidScalar;
      uniform sampler2D uFluidNormal;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldN;
      varying vec4 vMeta;
      void main() {
        vec3 N = normalize(vWorldN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        // Soft volumetric cylindrical scattering profile (bright axis, silky feather edges)
        float edge = pow(abs(dot(N, V)), 1.55);

        // Live GPU Navier-Stokes turbulent fog wisps slicing right through the volumetric beam!
        vec2 fUv = clamp(vec2((vWorldPos.x + 12.0) / 24.0, (vWorldPos.z + 13.0) / 17.0), vec2(0.01), vec2(0.99));
        vec4 cfd = texture2D(uFluidScalar, fUv);
        vec3 cfdN = texture2D(uFluidNormal, fUv).xyz * 2.0 - 1.0;

        float fogBand = smoothstep(9.2, 0.2, vWorldPos.y);
        float cfdFog = 0.56 + clamp(cfd.r * 0.58 + cfd.g * 0.42 + cfd.b * 0.36, 0.0, 1.35) * (0.48 + fogBand * 0.92);
        // Luminous beam origin at ceiling aperture (vUv.y ~ 0.95) cascading crisply down into the CFD fog sea!
        float heightFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.92, vUv.y) * (0.55 + 0.55 * vUv.y);

        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vMeta.x * 0.85 + 0.06, 0.02, 0.98), 0.5)).r;
        float rowWave = 0.62 + 0.38 * sin(uTime * 1.15 - vMeta.y * 4.2 + vMeta.x * 2.8);

        // Alternating architectural tungsten-amber & glacial-cyan light columns
        float isCyan = smoothstep(0.35, 0.65, fract(vMeta.x * 3.0 + vMeta.y * 2.0) + (uCentroid - 0.5) * 0.25);
        vec3 amberCol = vec3(1.38, 0.78, 0.26);
        vec3 cyanCol = vec3(0.22, 0.96, 1.48);
        vec3 col = mix(amberCol, cyanCol, isCyan);

        float wisp = 0.76 + 0.42 * clamp(cfdN.x * 0.5 + cfdN.y * 0.5 + 0.5, 0.0, 1.0);
        float intensity = edge * heightFade * cfdFog * wisp * rowWave * (0.34 + spec * 0.56 + uEnergy * 0.22);

        gl_FragColor = vec4(col * intensity * 1.42, clamp(intensity, 0.0, 0.68));
      }
    `,
  }));
  const coneInst = new THREE.InstancedMesh(coneGeo, beamMat, TOTAL_BEAMS);
  coneInst.frustumCulled = false;
  scene.add(coneInst);

  // --- Low-Lying Illuminated CFD Fog Floor Sea (Two Stratified Layers visualizing live Navier-Stokes vortices!) ---
  const fogSeaUniforms = {
    uFluidScalar: { value: fogSolver.scalarTexture },
    uFluidNormal: { value: fogSolver.normalTexture },
    uTime: { value: 0 },
    uEnergy: { value: 0.45 },
  };
  const fogSeaMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: fogSeaUniforms,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D uFluidScalar;
      uniform sampler2D uFluidNormal;
      uniform float uTime;
      uniform float uEnergy;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vec4 cfd = texture2D(uFluidScalar, clamp(vUv, vec2(0.01), vec2(0.99)));
        vec3 n = texture2D(uFluidNormal, clamp(vUv, vec2(0.01), vec2(0.99))).xyz * 2.0 - 1.0;
        vec2 edgeD = abs(vUv - 0.5) * 2.0;
        float borderFade = smoothstep(1.0, 0.36, max(edgeD.x, edgeD.y));
        float density = clamp(cfd.r * 0.62 + cfd.g * 0.52 + cfd.b * 0.40, 0.0, 1.35) * borderFade;
        vec3 col = mix(vec3(1.12, 0.64, 0.22), vec3(0.22, 0.88, 1.38), clamp(cfd.b * 0.95 + 0.30 + n.x * 0.28, 0.0, 1.0));
        float a = density * (0.34 + uEnergy * 0.22);
        gl_FragColor = vec4(col * a * 1.32, clamp(a, 0.0, 0.68));
      }
    `,
  }));
  const fogSeaGeo = track(new THREE.PlaneGeometry(24, 17, 1, 1));
  fogSeaGeo.rotateX(-Math.PI * 0.5);
  const fogSeaMesh = new THREE.Mesh(fogSeaGeo, fogSeaMat);
  fogSeaMesh.position.set(0, 0.55, -4.5);
  const fogSeaUpper = new THREE.Mesh(fogSeaGeo, fogSeaMat);
  fogSeaUpper.position.set(0, 1.55, -4.5);
  scene.add(fogSeaMesh, fogSeaUpper);

  const lookTarget = new THREE.Vector3(0, 3.85, -4.5);
  let lastBass = 0.45;
  let lastMid = 0.35;
  let lastHigh = 0.25;
  let lastGain = 1.0;

  return {
    id: 'fog-matrix',
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: 46,
    exposure: 1.04,
    chromatic: 0.0010,
    vignette: 0.24,
    grain: 0.014,
    bloom: { strength: 0.36, radius: 0.32, threshold: 1.15 },
    cameraConfig: { baseDist: 16.5, heroHalfWidth: 9.2, margin: 1.12, minFactor: 0.88, maxFactor: 1.45 },
    getFluidTelemetry: () => fogSolver.getTelemetry(),
    getFluidDebugTexture: () => fogSolver.velocityTexture,
    getSceneMetrics: () => ({
      heroType: 'volumetric-fog-matrix',
      beamCount: TOTAL_BEAMS,
      usesFluidSolver: true,
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesDiegeticEq: true,
    }),
    warmup(ren, steps = 56, audioData = null, opts = {}) {
      if (!ren) return;
      fogSolver.syncBudget(ren, { aspect: 1.4, qualityTier: opts.qualityTier ?? 0, isSoftwareGl: Boolean(opts.isSoftwareGl) });
      const b0 = audioData?.bass ?? 0.52;
      const m0 = audioData?.mid ?? 0.40;
      const h0 = audioData?.high ?? 0.30;
      fogSolver.warmup(ren, Math.max(40, steps), (_s, _i, _tot, t) => {
        configureFogFluids(t + 1.0, b0, m0, h0, 1.0);
      }, 1 / 60);
      beamUniforms.uFluidScalar.value = fogSolver.scalarTexture;
      beamUniforms.uFluidNormal.value = fogSolver.normalTexture;
      fogSeaUniforms.uFluidScalar.value = fogSolver.scalarTexture;
      fogSeaUniforms.uFluidNormal.value = fogSolver.normalTexture;
    },
    preRender(ren, cam, { qualityTier = 0, isSoftwareGl = false, dt = 1 / 60, time = 0 } = {}) {
      const rebuilt = fogSolver.syncBudget(ren, { aspect: 1.4, qualityTier, isSoftwareGl });
      if (rebuilt) {
        fogSolver.warmup(ren, isSoftwareGl ? 36 : 52, (_s, _i, _tot, t) => {
          configureFogFluids(t + 1.0, Math.max(0.45, lastBass), Math.max(0.35, lastMid), Math.max(0.25, lastHigh), lastGain);
        }, 1 / 60);
      }
      fogSolver.step(ren, dt, time);
      beamUniforms.uFluidScalar.value = fogSolver.scalarTexture;
      beamUniforms.uFluidNormal.value = fogSolver.normalTexture;
      fogSeaUniforms.uFluidScalar.value = fogSolver.scalarTexture;
      fogSeaUniforms.uFluidNormal.value = fogSolver.normalTexture;
      planarRefl.render(ren, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, audioTextures, stageRig = 0, ballisticsMode = 'precision', pointer = null }) {
      lastBass = b.bass;
      lastMid = b.mid;
      lastHigh = b.high;
      lastGain = ballisticsMode === 'fast' ? 1.15 : ballisticsMode === 'smooth' ? 0.80 : 1.0;

      configureFogFluids(b.simTime, b.bass, b.mid, b.high, lastGain);
      if (pointer && pointer.active > 0.01) {
        fogSolver.setPointerWake({
          x: pointer.u,
          y: pointer.v,
          dx: pointer.du * 18.0,
          dy: pointer.dv * 18.0,
          radius: 0.065,
          active: Math.min(0.85, pointer.active),
          dyeR: 1.1,
          dyeG: 1.0,
          dyeB: 1.2,
          dyeA: 0.9,
        });
      }

      // Choreographed subtle moving-head gimbal tilt sweep across all 35 beams
      let k = 0;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const x = (c - (COLS - 1) * 0.5) * 2.85;
          const z = -10.2 + r * 3.0;
          const tiltZ = Math.sin(b.slowTime * 0.45 + c * 0.52 + r * 0.35) * (0.14 + b.mid * 0.14);
          const tiltX = Math.cos(b.slowTime * 0.38 + r * 0.65) * (0.10 + b.bass * 0.10);
          _vecA.set(x, CEIL_Y - 0.18, z);
          _quatA.setFromAxisAngle(_vecB.set(1, 0, 0), tiltX);
          _quatB.setFromAxisAngle(_vecC.set(0, 0, 1), tiltZ);
          _quatA.multiply(_quatB);
          _scaleV.set(0.92 + b.energy * 0.18, 1.0, 0.92 + b.energy * 0.18);
          _mat4.compose(_vecA, _quatA, _scaleV);
          coneInst.setMatrixAt(k, _mat4);
          k++;
        }
      }
      coneInst.instanceMatrix.needsUpdate = true;

      beamUniforms.uTime.value = b.simTime;
      beamUniforms.uEnergy.value = b.energy;
      beamUniforms.uCentroid.value = b.spectralCentroid ?? 0.5;
      if (audioTextures?.spectrumTex) beamUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;

      fogSeaUniforms.uTime.value = b.simTime;
      fogSeaUniforms.uEnergy.value = b.energy;

      if (stageRig === 1) {
        hemiLight.intensity = 0.28;
        keyAmber.intensity = 1.85;
        keyCyan.intensity = 1.65;
      } else if (stageRig === 2) {
        keyAmber.color.setHex(0xf43f5e);
        keyCyan.color.setHex(0x38bdf8);
      } else if (stageRig === 3) {
        hemiLight.intensity = 0.08;
        keyAmber.intensity = 0.45;
        keyCyan.intensity = 0.45;
      } else {
        keyAmber.color.setHex(0xffb45c);
        keyCyan.color.setHex(0x3ec8ff);
        hemiLight.intensity = 0.84;
        keyAmber.intensity = 1.85;
        keyCyan.intensity = 1.75;
      }
      hallAmberPt.intensity = 18.0 + b.bass * 14.0;
      hallCyanPt.intensity = 18.0 + b.high * 14.0;

      hallMist.uniforms.uTime.value = b.simTime;
      hallMist.uniforms.uAudioEnergy.value = b.energy;
      hallMist.uniforms.uHighShimmer.value = b.high;
      slateFloorPack.uniforms.uTime.value = b.simTime;
      slateFloorPack.uniforms.uAudioEnergy.value = b.energy;

      const framing = computeBatch6CameraFraming(aspect, {
        heroHalfWidth: 9.6,
        heroHalfHeight: 5.2,
        vFovDeg: 46,
        minDist: 14.5,
        maxDist: 23.0,
      });
      const camYaw = Math.sin(b.slowTime * 0.14) * 0.14 + yaw * 0.40;
      const camElev = 3.55 + Math.sin(b.slowTime * 0.10) * 0.30 + pitch * 2.2;
      camera.position.set(
        Math.sin(camYaw) * framing.distance,
        camElev,
        -4.5 + Math.cos(camYaw) * framing.distance
      );
      camera.lookAt(lookTarget);

      return { heatShimmer: 0.0, shockStrength: 0.0 };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// SCENE 3: SUPERSONIC SCHLIEREN MACH DIAMONDS (`cin3d-schlieren-mach`) — TIER 2
// ============================================================================
export function buildSchlierenMachScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const renderer = options.renderer || null;
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x04070e);
  scene.fog = new THREE.FogExp2(0x050811, 0.017);
  scene.environment = library.envRT.texture;

  // --- Shared Module 1: GPU Navier-Stokes Supersonic Shear-Layer Solver (`fluid-solver.js`) ---
  const jetSolver = track(new NavierStokesSolver(renderer, {
    profile: 'ocean',
    aspect: 1.8,
    qualityTier: options.qualityTier ?? 0,
    isSoftwareGl: Boolean(options.isSoftwareGl),
    baseVelHeight: 144,
    dyeMultiplier: 1.8,
    jacobiIterations: 16,
  }));

  const configureJetFluids = (t, bass, mid, high, gain = 1.0) => {
    const thrust = (1.35 + bass * 1.15) * gain;
    const shear = (0.45 + mid * 0.65 + high * 0.55) * gain;
    jetSolver.resetEmitters();
    // Main Mach 3.2 nozzle exit stream along +X
    jetSolver.setEmitter(0, {
      x: 0.08,
      y: 0.50 + 0.015 * Math.sin(t * 6.0),
      radius: 0.068,
      fx: 2.35 * thrust,
      fy: Math.sin(t * 8.2) * 0.25 * shear,
      temp: 1.55 + bass * 0.75,
      dyeR: 1.55,
      dyeG: 0.92,
      dyeB: 0.42,
      dyeA: 1.1,
      active: 1.0,
    });
    // Upper & lower supersonic Kelvin-Helmholtz shear boundary injectors
    jetSolver.setEmitter(1, {
      x: 0.20,
      y: 0.60,
      radius: 0.045,
      fx: 1.55 * thrust,
      fy: (0.28 + Math.sin(t * 7.5) * 0.32) * shear,
      temp: 0.85,
      dyeR: 0.45,
      dyeG: 0.95,
      dyeB: 1.45,
      dyeA: 0.85,
      active: 1.0,
    });
    jetSolver.setEmitter(2, {
      x: 0.20,
      y: 0.40,
      radius: 0.045,
      fx: 1.55 * thrust,
      fy: -(0.28 + Math.cos(t * 7.1) * 0.32) * shear,
      temp: 0.85,
      dyeR: 0.45,
      dyeG: 0.95,
      dyeB: 1.45,
      dyeA: 0.85,
      active: 1.0,
    });
  };

  // --- Aerospace Test-Cell Lighting Rig ---
  const hemiLight = new THREE.HemisphereLight(0x5684bc, 0x1a120c, 0.68);
  scene.add(hemiLight);

  const labKey = new THREE.DirectionalLight(0xd8e8ff, 1.55);
  labKey.position.set(8, 12, 10);
  scene.add(labKey);

  const afterburnerPt = new THREE.PointLight(0xff8428, 22.0, 22.0, 1.55);
  afterburnerPt.position.set(-2.4, 3.9, 1.2);
  scene.add(afterburnerPt);

  const diamondBluePt = new THREE.PointLight(0x4ca8ff, 16.0, 20.0, 1.55);
  diamondBluePt.position.set(2.2, 3.9, 1.4);
  scene.add(diamondBluePt);

  // --- Shared Module 2: Machined Optical-Bench Floor (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.01,
  }));

  const benchPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.brushedMetal.normalMap,
    roughnessMap: library.brushedMetal.roughnessMap,
    mode: 'glacial-water',
    rippleIntensity: 0.015,
    reflectStrength: 0.72,
    roughnessScale: 0.22,
    distortion: 0.002,
    baseColor: new THREE.Color(0x080b12),
    fogColor: new THREE.Color(0x050811),
    fogDensity: 0.016,
    accentLightPos: new THREE.Vector3(-2.4, 3.9, 0.0),
    accentLightColor: new THREE.Color(0xff8a2c),
    secondLightColor: new THREE.Color(0x4ca8ff),
  });
  track(benchPack.material);

  const floorGeo = track(new THREE.PlaneGeometry(66, 66, 1, 1));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMesh = new THREE.Mesh(floorGeo, benchPack.material);
  scene.add(floorMesh);

  // --- Shared Module 3: Test-Cell Exhaust Haze (`volumetric-strata.js`) ---
  const cellHaze = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [3.5, 4.0, -9.5],
    size: [28, 10, 8],
    density: 0.14,
    steps: 18,
    colorA: new THREE.Color(0x284e82),
    colorB: new THREE.Color(0x8a481e),
  }));
  scene.add(cellHaze.mesh);

  // --- Aerospace PBR Materials (`library.brushedMetal`) ---
  const inconelMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x5c6472,
    roughness: 0.28,
    metalness: 0.92,
    clearcoat: 0.30,
    normalMap: library.brushedMetal.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: library.brushedMetal.roughnessMap,
  }));

  const heatBluedMat = track(new THREE.MeshPhysicalMaterial({
    color: 0x544b66,
    roughness: 0.22,
    metalness: 0.94,
    iridescence: 0.85,
    iridescenceIOR: 1.45,
    normalMap: library.brushedMetal.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
  }));

  const titaniumFrameMat = track(new THREE.MeshStandardMaterial({
    color: 0x1d2330,
    roughness: 0.44,
    metalness: 0.78,
    normalMap: library.brushedMetal.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
  }));

  const brassActuatorMat = track(new THREE.MeshStandardMaterial({
    color: 0xc29248,
    roughness: 0.26,
    metalness: 0.90,
  }));

  // --- HERO PART 1: 5.4m Concave Parabolic Schlieren Optical Shadowgraphy Mirror (Backdrop) ---
  const mirrorGroup = new THREE.Group();
  mirrorGroup.position.set(1.2, 3.9, -4.6);
  scene.add(mirrorGroup);

  const mirrorRing = new THREE.Mesh(track(new THREE.TorusGeometry(4.35, 0.24, 18, 72)), titaniumFrameMat);
  const mirrorBezel = new THREE.Mesh(track(new THREE.TorusGeometry(4.14, 0.08, 12, 72)), brassActuatorMat);
  mirrorBezel.position.z = 0.14;
  // Stanchion legs grounding the massive Schlieren parabolic mirror to the optical floor
  for (const sx of [-3.1, 3.1]) {
    const leg = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 4.1, 0.56)), titaniumFrameMat);
    leg.position.set(sx, -2.05, -0.15);
    mirrorGroup.add(leg);
  }
  mirrorGroup.add(mirrorRing, mirrorBezel);

  // Live Optical Knife-Edge Schlieren Density-Gradient Shadowgraphy Shader (Gladstone-Dale d(rho)/dy!)
  const schlierenUniforms = {
    uTime: { value: 0 },
    uMach: { value: 3.2 },
    uEnergy: { value: 0.45 },
    uFluidScalar: { value: jetSolver.scalarTexture },
    uFluidNormal: { value: jetSolver.normalTexture },
    uAudioSpectrumTex: { value: library.noiseLut },
  };
  const schlierenMirrorMat = track(new THREE.ShaderMaterial({
    uniforms: schlierenUniforms,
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
      uniform float uMach;
      uniform float uEnergy;
      uniform sampler2D uFluidScalar;
      uniform sampler2D uFluidNormal;
      uniform sampler2D uAudioSpectrumTex;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float rad = length(p);
        if (rad > 1.0) discard;

        // Concave aluminized parabolic mirror silver-platinum laboratory baseline
        float dish = 0.56 + 0.24 * (1.0 - rad * rad);
        vec3 baseMirror = vec3(0.22, 0.26, 0.34) * dish;

        // Sample live Navier-Stokes shear-layer density gradient (d(rho)/dy knife-edge Schlieren!)
        vec2 jetUv = clamp(vec2(vUv.x * 0.92 + 0.04, (vUv.y - 0.5) * 1.15 + 0.5), vec2(0.01), vec2(0.99));
        vec3 cfdN = texture2D(uFluidNormal, jetUv).xyz * 2.0 - 1.0;
        vec4 cfdS = texture2D(uFluidScalar, jetUv);

        // Crisp NASA Langley Prandtl-Pack oblique shockwave & expansion fan lattice inside supersonic jet
        float x = clamp((vUv.x - 0.02) / 0.92, 0.0, 1.0);
        float y = (vUv.y - 0.5) * 2.0;
        float beta = sqrt(max(0.25, uMach * uMach - 1.0));
        float waveK = 38.0 / max(1.0, beta * 0.62);
        float jetWidth = 0.16 + x * 0.16;
        float inJet = exp(-pow(y / jetWidth, 4.0)) * smoothstep(0.0, 0.06, x) * smoothstep(0.96, 0.66, x);

        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(x * 0.85 + 0.05, 0.02, 0.98), 0.5)).r;
        float obliqueA = sin(x * waveK - abs(y) * waveK * beta * 0.42 - uTime * 2.4);
        float obliqueB = cos(x * waveK * 0.5 + abs(y) * waveK * beta * 0.26);
        float knifeEdge = (obliqueA * 0.68 + obliqueB * 0.26) * inJet * (0.62 + spec * 0.48)
                        + cfdN.y * (0.58 + cfdS.b * 0.42) * smoothstep(0.46, 0.06, abs(y));

        // High-contrast silver-platinum Schlieren bright-crest / dark-trough knife-edge shadowgraphy
        vec3 brightWave = vec3(0.86, 0.94, 1.06) * max(0.0, knifeEdge) * 0.62;
        vec3 darkWave = vec3(0.14, 0.17, 0.24) * max(0.0, -knifeEdge) * 0.78;
        vec3 warmComp = vec3(0.72, 0.42, 0.16) * max(0.0, obliqueA) * inJet * (0.14 + uEnergy * 0.16);

        // Fine etched optical Schlieren mirror reticle + concentric calibration ticks
        float crossH = exp(-abs(y) * 220.0) * 0.16;
        float crossV = exp(-abs(p.x) * 220.0) * 0.16;
        float ringTick = exp(-abs(rad - 0.72) * 180.0) * 0.10;

        vec3 col = max(vec3(0.02), baseMirror + brightWave - darkWave + warmComp + vec3(0.36, 0.58, 0.78) * (crossH + crossV + ringTick));
        col *= smoothstep(1.0, 0.95, rad);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const mirrorDisc = new THREE.Mesh(track(new THREE.CircleGeometry(4.12, 72)), schlierenMirrorMat);
  mirrorDisc.position.z = 0.04;
  mirrorGroup.add(mirrorDisc);

  // --- HERO PART 2: 8-Part Machined Inconel Converging-Diverging De Laval Supersonic Nozzle (Left Side) ---
  const nozzleGroup = new THREE.Group();
  nozzleGroup.position.set(-5.65, 3.9, 0.0);
  scene.add(nozzleGroup);

  // Lathe bell profile oriented along +X
  const bellPts = [
    new THREE.Vector2(1.42, -2.6),
    new THREE.Vector2(1.38, -1.6),
    new THREE.Vector2(1.02, -0.65),
    new THREE.Vector2(0.72, 0.0),   // Throat
    new THREE.Vector2(0.88, 0.72),
    new THREE.Vector2(1.08, 1.48),  // Supersonic exit lip
    new THREE.Vector2(0.98, 1.48),
    new THREE.Vector2(0.68, 0.0),
  ];
  const bellGeo = track(new THREE.LatheGeometry(bellPts, 44));
  bellGeo.rotateZ(-Math.PI * 0.5);
  const bellMesh = new THREE.Mesh(bellGeo, inconelMat);
  nozzleGroup.add(bellMesh);

  // Heat-blued titanium exit shroud petals & cooling manifold rings
  const shroudRing = new THREE.Mesh(track(new THREE.CylinderGeometry(1.12, 1.02, 0.85, 32, 1, true)), heatBluedMat);
  shroudRing.rotation.z = -Math.PI * 0.5;
  shroudRing.position.x = 1.05;
  nozzleGroup.add(shroudRing);

  for (const rx of [-1.8, -0.8, 0.05, 0.65]) {
    const rad = rx < -0.5 ? 1.44 : rx < 0.3 ? 0.92 : 1.06;
    const rib = new THREE.Mesh(track(new THREE.TorusGeometry(rad, 0.068, 12, 36)), brassActuatorMat);
    rib.rotation.y = Math.PI * 0.5;
    rib.position.x = rx;
    nozzleGroup.add(rib);
  }

  // Heavy test-stand bulkhead mounting collar & floor support A-frame stanchion (grounded!)
  const bulkhead = new THREE.Mesh(track(new THREE.BoxGeometry(1.6, 5.4, 3.8)), titaniumFrameMat);
  bulkhead.position.set(-2.7, -1.2, 0);
  const stanchion = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 3.9, 1.6)), titaniumFrameMat);
  stanchion.position.set(-1.1, -1.95, 0);
  nozzleGroup.add(bulkhead, stanchion);

  // 8 articulated hydraulic variable-nozzle actuator struts around the exit cone
  const strutGeo = track(new THREE.CylinderGeometry(0.036, 0.036, 1.65, 10));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const strut = new THREE.Mesh(strutGeo, brassActuatorMat);
    strut.rotation.z = Math.PI * 0.5 + 0.12;
    strut.position.set(0.35, Math.cos(a) * 1.18, Math.sin(a) * 1.18);
    nozzleGroup.add(strut);
  }

  // --- HERO PART 3: Volumetric Supersonic Mach Diamond Exhaust Plume (Contained cleanly across Schlieren mirror!) ---
  const plumeLength = 9.1;
  const plumeGeo = track(new THREE.CylinderGeometry(0.92, 0.84, plumeLength, 40, 48, true));
  plumeGeo.rotateZ(-Math.PI * 0.5);
  plumeGeo.translate(plumeLength * 0.5, 0, 0);

  const plumeUniforms = {
    uTime: { value: 0 },
    uMach: { value: 3.2 },
    uEnergy: { value: 0.48 },
    uCentroid: { value: 0.5 },
    uFluidScalar: { value: jetSolver.scalarTexture },
    uAudioSpectrumTex: { value: library.noiseLut },
  };
  const plumeMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: plumeUniforms,
    vertexShader: `
      uniform float uTime;
      uniform float uMach;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldN;
      void main() {
        vUv = uv;
        float x = uv.y;
        float beta = sqrt(max(0.3, uMach * uMach - 1.0));
        float cellWave = sin(x * (28.0 / max(1.0, beta * 0.56)) - uTime * 3.5);
        vec3 p = position;
        float radialPinch = 1.0 + cellWave * 0.12 * exp(-x * 1.5);
        p.yz *= radialPinch;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vWorldN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uMach;
      uniform float uEnergy;
      uniform float uCentroid;
      uniform sampler2D uFluidScalar;
      uniform sampler2D uAudioSpectrumTex;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldN;
      void main() {
        vec3 N = normalize(vWorldN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float coreAlign = pow(abs(dot(N, V)), 1.65);

        float x = vUv.y; // 0 at nozzle exit -> 1 at right rim of mirror
        float beta = sqrt(max(0.3, uMach * uMach - 1.0));
        float freq = 38.0 / max(1.1, beta * 0.60);

        vec4 cfd = texture2D(uFluidScalar, clamp(vec2(x * 0.92 + 0.04, 0.5 + (vWorldPos.y - 3.9) * 0.25), vec2(0.01), vec2(0.99)));
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(x * 0.8 + 0.05, 0.02, 0.98), 0.5)).r;

        // Crisp ionized blue-violet shock cone + tight golden Mach compression disks (zero circular blobs!)
        float diamondPhase = 0.5 + 0.5 * cos(x * freq - 0.4);
        float diamond = pow(diamondPhase, 5.4) * exp(-x * 1.65);
        float outerPlasma = exp(-x * 2.15) * (0.24 + cfd.r * 0.18 + spec * 0.20);

        vec3 afterburnerAmber = vec3(1.32, 0.62, 0.16);
        vec3 ionizedBlue = vec3(0.34, 0.72, 1.56);
        vec3 coreWhiteGold = vec3(1.48, 1.18, 0.74);

        vec3 col = mix(ionizedBlue, afterburnerAmber, smoothstep(0.28, 0.88, diamond + (1.0 - uCentroid) * 0.25)) * outerPlasma
                 + mix(afterburnerAmber, coreWhiteGold, pow(diamond, 1.8)) * diamond * (0.76 + uEnergy * 0.48 + spec * 0.30);

        float tailFade = smoothstep(0.98, 0.64, x) * smoothstep(0.0, 0.04, x);
        float alpha = clamp((outerPlasma * 0.44 + diamond * 0.72) * coreAlign * tailFade, 0.0, 0.72);
        gl_FragColor = vec4(col * coreAlign * tailFade, alpha);
      }
    `,
  }));
  const plumeMesh = new THREE.Mesh(plumeGeo, plumeMat);
  plumeMesh.position.set(-4.18, 3.9, 0.0);
  scene.add(plumeMesh);

  // Inner sharp Mach Diamond bi-conical core shock crystals (`InstancedMesh`, 6 razor-crisp diamonds inside mirror field!)
  const DIAMOND_COUNT = 6;
  const diamondGeo = track(new THREE.OctahedronGeometry(0.46, 0));
  diamondGeo.scale(1.52, 0.36, 0.36);
  const diamondMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uEnergy: { value: 0.48 },
      uCentroid: { value: 0.5 },
    },
    vertexShader: `
      attribute float aDecay;
      varying float vDecay;
      varying vec3 vWorldN;
      varying vec3 vWorldPos;
      void main() {
        vDecay = aDecay;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uCentroid;
      varying float vDecay;
      varying vec3 vWorldN;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vWorldN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float core = pow(abs(dot(N, V)), 1.35);
        float edge = pow(1.0 - abs(dot(N, V)), 1.8);
        vec3 col = mix(vec3(1.38, 0.76, 0.24), vec3(0.54, 0.96, 1.62), edge * 0.65 + uCentroid * 0.35);
        float amp = vDecay * (core * 0.75 + edge * 0.42) * (0.48 + uEnergy * 0.36);
        gl_FragColor = vec4(col * amp * 1.05, clamp(amp, 0.0, 0.68));
      }
    `,
  }));
  const dDecayArr = new Float32Array(DIAMOND_COUNT);
  for (let i = 0; i < DIAMOND_COUNT; i++) dDecayArr[i] = Math.exp(-i * 0.30);
  diamondGeo.setAttribute('aDecay', new THREE.InstancedBufferAttribute(dDecayArr, 1));
  const diamondInst = new THREE.InstancedMesh(diamondGeo, diamondMat, DIAMOND_COUNT);
  diamondInst.frustumCulled = false;
  scene.add(diamondInst);

  // --- Shared Module 4: Elevated Lower-Right P11 Pressure/Mach Telemetry CRT (4:3/16:9/32:9 Safe!) ---
  const crtBeam = options.renderer
    ? track(new CrtBeamEngine(options.renderer, {
        phosphor: 'P11',
        traceMode: TRACE_MODES.DUAL_TRACE,
        fboSize: 512,
        segments: 256,
        gain: 1.14,
      }))
    : null;

  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(4.55, 1.48, 2.35);
  consoleGroup.rotation.y = -0.38;
  consoleGroup.scale.setScalar(0.82);
  scene.add(consoleGroup);
  const crtPedestal = new THREE.Mesh(track(new THREE.BoxGeometry(1.72, 1.10, 0.80)), titaniumFrameMat);
  crtPedestal.position.set(0, -1.25, -0.04);
  const crtChassis = new THREE.Mesh(track(new THREE.BoxGeometry(2.34, 1.50, 1.08)), titaniumFrameMat);
  const crtBezel = new THREE.Mesh(track(new THREE.BoxGeometry(2.08, 1.22, 0.12)), brassActuatorMat);
  crtBezel.position.set(0, 0.04, 0.52);
  const crtScreenMat = track(new THREE.MeshBasicMaterial({
    map: crtBeam ? crtBeam.texture : library.cloudSpriteA,
    color: new THREE.Color(1.06, 1.18, 1.38),
  }));
  const crtScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(1.90, 1.04)), crtScreenMat);
  crtScreen.position.set(0, 0.04, 0.59);
  consoleGroup.add(crtPedestal, crtChassis, crtBezel, crtScreen);

  const lookTarget = new THREE.Vector3(0.45, 3.65, -0.4);
  let lastBass = 0.48;
  let lastMid = 0.36;
  let lastHigh = 0.28;
  let lastGain = 1.0;

  return {
    id: 'schlieren-mach',
    scaleTier: SCALE_TIERS.TIER_2_FLUID,
    vFovDeg: 44,
    exposure: 0.96,
    chromatic: 0.0010,
    vignette: 0.26,
    grain: 0.014,
    bloom: { strength: 0.30, radius: 0.26, threshold: 1.44 },
    cameraConfig: { baseDist: 14.5, heroHalfWidth: 8.4, margin: 1.12, minFactor: 0.88, maxFactor: 1.46 },
    getFluidTelemetry: () => jetSolver.getTelemetry(),
    getFluidDebugTexture: () => jetSolver.velocityTexture,
    getBeamTexture: () => (crtBeam ? crtBeam.texture : null),
    getSceneMetrics: () => ({
      heroType: 'schlieren-mach-diamonds',
      shockDiamondCount: DIAMOND_COUNT,
      usesFluidSolver: true,
      usesPlanarReflection: true,
      usesCrtBeamEngine: Boolean(crtBeam),
      usesVolumetricStrata: true,
      usesDiegeticEq: true,
      beamTelemetry: crtBeam ? crtBeam.getTelemetry() : null,
    }),
    warmup(ren, steps = 48, audioData = null, opts = {}) {
      if (!ren) return;
      jetSolver.syncBudget(ren, { aspect: 1.8, qualityTier: opts.qualityTier ?? 0, isSoftwareGl: Boolean(opts.isSoftwareGl) });
      jetSolver.warmup(ren, Math.max(36, steps), (_s, _i, _tot, t) => {
        configureJetFluids(t + 1.0, audioData?.bass ?? 0.5, audioData?.mid ?? 0.4, audioData?.high ?? 0.3, 1.0);
      }, 1 / 60);
      schlierenUniforms.uFluidScalar.value = jetSolver.scalarTexture;
      schlierenUniforms.uFluidNormal.value = jetSolver.normalTexture;
      plumeUniforms.uFluidScalar.value = jetSolver.scalarTexture;
      if (crtBeam && opts.audioTextures?.scopeWaveTex) {
        crtBeam.warmup(ren, 32, {
          scopeWaveTex: opts.audioTextures.scopeWaveTex,
          uploadAudioStep: opts.uploadAudioStep,
          audioData,
          decayMul: 1.0,
        });
      }
    },
    preRender(ren, cam, { qualityTier = 0, isSoftwareGl = false, dt = 1 / 60, time = 0, audioTextures, ballistics, phosphorDecayMul = 1.0 } = {}) {
      const rebuilt = jetSolver.syncBudget(ren, { aspect: 1.8, qualityTier, isSoftwareGl });
      if (rebuilt) {
        jetSolver.warmup(ren, isSoftwareGl ? 32 : 48, (_s, _i, _tot, t) => {
          configureJetFluids(t + 1.0, Math.max(0.45, lastBass), Math.max(0.35, lastMid), Math.max(0.25, lastHigh), lastGain);
        }, 1 / 60);
      }
      jetSolver.step(ren, dt, time);
      schlierenUniforms.uFluidScalar.value = jetSolver.scalarTexture;
      schlierenUniforms.uFluidNormal.value = jetSolver.normalTexture;
      plumeUniforms.uFluidScalar.value = jetSolver.scalarTexture;
      if (crtBeam && audioTextures?.scopeWaveTex) {
        crtBeam.step(ren, {
          scopeWaveTex: audioTextures.scopeWaveTex,
          dt,
          time,
          energy: ballistics?.energy ?? 0.48,
          flux: ballistics?.spectralFlux ?? 0.16,
          idleBlend: ballistics?.idleBlend ?? 0.0,
          decayMul: phosphorDecayMul,
          sweepPhase: time,
        });
        crtScreenMat.map = crtBeam.texture;
      }
      planarRefl.render(ren, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, audioTextures, stageRig = 0, ballisticsMode = 'precision' }) {
      lastBass = b.bass;
      lastMid = b.mid;
      lastHigh = b.high;
      lastGain = ballisticsMode === 'fast' ? 1.15 : ballisticsMode === 'smooth' ? 0.80 : 1.0;

      configureJetFluids(b.simTime, b.bass, b.mid, b.high, lastGain);

      const mach = 2.85 + b.bass * 0.85 + b.energy * 0.30;
      const cellSpacing = 1.24 + (mach - 2.85) * 0.16;
      for (let i = 0; i < DIAMOND_COUNT; i++) {
        const x = -3.35 + i * cellSpacing;
        const sc = (1.0 - i * 0.115) * (0.90 + b.energy * 0.14);
        _vecA.set(x, 3.9, 0.0);
        _quatA.identity();
        _scaleV.set(sc * (1.0 + b.bass * 0.16), sc, sc);
        _mat4.compose(_vecA, _quatA, _scaleV);
        diamondInst.setMatrixAt(i, _mat4);
      }
      diamondInst.instanceMatrix.needsUpdate = true;

      schlierenUniforms.uTime.value = b.simTime;
      schlierenUniforms.uMach.value = mach;
      schlierenUniforms.uEnergy.value = b.energy;
      plumeUniforms.uTime.value = b.simTime;
      plumeUniforms.uMach.value = mach;
      plumeUniforms.uEnergy.value = b.energy;
      plumeUniforms.uCentroid.value = b.spectralCentroid ?? 0.5;
      diamondMat.uniforms.uEnergy.value = b.energy;
      diamondMat.uniforms.uCentroid.value = b.spectralCentroid ?? 0.5;
      if (audioTextures?.spectrumTex) {
        schlierenUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        plumeUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
      }

      if (stageRig === 1) {
        hemiLight.intensity = 0.44;
        labKey.intensity = 2.25;
      } else if (stageRig === 2) {
        labKey.color.setHex(0x60a5fa);
      } else if (stageRig === 3) {
        hemiLight.intensity = 0.14;
        labKey.intensity = 0.50;
      } else {
        labKey.color.setHex(0xd8e8ff);
        hemiLight.intensity = 0.82;
        labKey.intensity = 1.85;
      }
      afterburnerPt.intensity = 9.5 + b.bass * 7.5 + b.coreFlash * 4.5;
      diamondBluePt.intensity = 8.5 + b.high * 7.5;

      cellHaze.uniforms.uTime.value = b.simTime;
      cellHaze.uniforms.uAudioEnergy.value = b.energy;
      cellHaze.uniforms.uHighShimmer.value = b.high;
      benchPack.uniforms.uTime.value = b.simTime;
      benchPack.uniforms.uAudioEnergy.value = b.energy;

      const framing = computeBatch6CameraFraming(aspect, {
        heroHalfWidth: 8.6,
        heroHalfHeight: 4.8,
        vFovDeg: 44,
        minDist: 13.2,
        maxDist: 20.6,
      });
      const camYaw = Math.sin(b.slowTime * 0.15) * 0.10 + yaw * 0.38;
      const camElev = 3.85 + Math.sin(b.slowTime * 0.10) * 0.28 + pitch * 2.2;
      camera.position.set(
        0.45 + Math.sin(camYaw) * framing.distance,
        camElev,
        Math.cos(camYaw) * framing.distance
      );
      camera.lookAt(lookTarget);

      // Uses our new additive engine upgrade: directional optical Schlieren jet-wake refraction!
      return {
        heatShimmer: 0.0,
        shockStrength: 0.0,
        schlierenStrength: 0.0022 + b.energy * 0.0018,
        schlierenAxisY: 0.52,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// SCENE 4: STARLING MURMURATION TWILIGHT FLOCK (`cin3d-starling-murmuration`) — TIER 2
// ============================================================================
export function buildStarlingMurmurationScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x161224);
  scene.fog = new THREE.FogExp2(0x1d172a, 0.0082);
  scene.environment = library.envRT.texture;

  // --- Shared Module 1: Rayleigh + Chappuis Ozone Twilight Sunset Sky (`atmosphere-sky.js`) ---
  const sky = track(createAtmosphereSky({
    preset: 'alpenglow',
    sunElevationDeg: 4.2,
    sunAzimuthDeg: 180,
    turbidity: 4.2,
    rayleigh: 1.9,
    mieCoefficient: 0.011,
    exposure: 0.72,
  }));
  scene.add(sky.mesh);

  // --- Warm Golden-Apricot Sunset vs Dusk Ozone Violet Lighting Rig ---
  const hemiLight = new THREE.HemisphereLight(0x6d5ca0, 0x261a14, 0.82);
  scene.add(hemiLight);

  const sunKey = new THREE.DirectionalLight(0xffa452, 2.25);
  sunKey.position.set(0.0, 6.5, -45.0);
  scene.add(sunKey);

  // --- Shared Module 2: Calm Golden-Hour Coastal Estuary Mirror (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.01,
  }));

  const estuaryPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.desertSand.normalMap,
    roughnessMap: library.desertSand.roughnessMap,
    mode: 'glacial-water',
    rippleIntensity: 0.24,
    reflectStrength: 1.15,
    roughnessScale: 0.12,
    distortion: 0.011,
    baseColor: new THREE.Color(0x110e1c),
    fogColor: new THREE.Color(0x2a1f34),
    fogDensity: 0.0075,
    accentLightPos: new THREE.Vector3(0.0, 5.5, -40.0),
    accentLightColor: new THREE.Color(0xff9c4a),
    secondLightColor: new THREE.Color(0x6e569c),
  });
  track(estuaryPack.material);

  const waterGeo = track(new THREE.PlaneGeometry(240, 180, 1, 1));
  waterGeo.rotateX(-Math.PI * 0.5);
  const waterMesh = new THREE.Mesh(waterGeo, estuaryPack.material);
  waterMesh.position.set(0, 0, -32);
  scene.add(waterMesh);

  // --- Shared Module 3: Low-Hanging Twilight Estuary Mist (`volumetric-strata.js`) ---
  const duskMist = track(createVolumetricStrataLayer({
    type: 'valley-clouds',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 2.0, -34.0],
    size: [98, 5.5, 22],
    density: 0.22,
    steps: 18,
    colorA: new THREE.Color(0x524276),
    colorB: new THREE.Color(0xffa45c),
  }));
  scene.add(duskMist.mesh);

  // --- Natural Outdoor Marshland Horizon Ridges & Silhouette Reed Peninsulas (Zero Boxy Walls!) ---
  const ridgeMat = track(new THREE.MeshStandardMaterial({
    color: 0x1c1728,
    roughness: 0.94,
    metalness: 0.02,
  }));

  const reedMat = track(new THREE.MeshStandardMaterial({
    color: 0x0b0a12,
    roughness: 0.92,
    metalness: 0.02,
  }));

  // Distant low silhouetted coastal headland mountains spanning full 32:9 horizon (kept low so flock soars in bright sky!)
  const ridgeGeo = track(new THREE.PlaneGeometry(260, 14, 160, 10));
  const rPos = ridgeGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const x = rPos.getX(i);
    const y = rPos.getY(i);
    const top = Math.max(0, (y + 7) / 14);
    const hill = Math.sin(x * 0.038 + 0.7) * 1.9 + Math.cos(x * 0.088) * 0.95 + Math.sin(x * 0.19) * 0.35;
    const valleyDip = 1.0 - 0.62 * Math.exp(-Math.pow(x / 40.0, 2.0));
    rPos.setY(i, y + (2.6 + hill) * top * valleyDip - 4.2);
  }
  ridgeGeo.computeVertexNormals();
  const ridgeMesh = new THREE.Mesh(ridgeGeo, ridgeMat);
  ridgeMesh.position.set(0, 0.85, -82.0);
  scene.add(ridgeMesh);

  // Natural flanking marsh reed-bank peninsulas & instanced wind-swaying cattail reeds framing lower corners cleanly
  const bankGeo = track(new THREE.CylinderGeometry(8.5, 11.0, 0.65, 24));
  const leftBank = new THREE.Mesh(bankGeo, reedMat);
  leftBank.scale.set(1.5, 1.0, 0.68);
  leftBank.position.set(-17.8, -0.04, -5.8);
  const rightBank = new THREE.Mesh(bankGeo, reedMat);
  rightBank.scale.set(1.5, 1.0, 0.68);
  rightBank.position.set(17.8, -0.04, -6.2);
  scene.add(leftBank, rightBank);

  const REED_COUNT = 240;
  const reedGeo = track(new THREE.CylinderGeometry(0.012, 0.036, 2.3, 5));
  reedGeo.translate(0, 1.15, 0);
  const reedInst = new THREE.InstancedMesh(reedGeo, reedMat, REED_COUNT);
  const reedRand = mulberry32(60401);
  for (let i = 0; i < REED_COUNT; i++) {
    const side = i < REED_COUNT / 2 ? -1 : 1;
    const rx = side * (8.8 + reedRand() * 14.5);
    const rz = -10.5 + reedRand() * 10.0;
    const h = 0.75 + reedRand() * 1.25;
    _vecA.set(rx, -0.05, rz);
    _quatA.setFromAxisAngle(_vecB.set(0, 0, 1), (reedRand() - 0.5) * 0.28);
    _scaleV.set(1, h, 1);
    _mat4.compose(_vecA, _quatA, _scaleV);
    reedInst.setMatrixAt(i, _mat4);
  }
  reedInst.instanceMatrix.needsUpdate = true;
  scene.add(reedInst);

  // --- HERO: 4,200 Instanced Articulated Swept-Wing Starlings with GPU Wingbeat & Curl-Flocking Shader ---
  const BIRD_COUNT = 4200;
  // Sculpted 3D swept-wing starling silhouette geometry (body + left/right dihedral wings + forked tail!)
  const birdVerts = new Float32Array([
    // Left wing (root front, root back, wingtip)
    0.0, 0.02, 0.16,   0.0, 0.0, -0.10,   -0.46, 0.04, -0.06,
    // Right wing
    0.0, 0.02, 0.16,   0.46, 0.04, -0.06,  0.0, 0.0, -0.10,
    // Fuselage dorsal ridge + tail fan
    -0.06, 0.0, -0.10,  0.06, 0.0, -0.10,   0.0, 0.05, 0.24,
    -0.11, -0.01, -0.28, 0.11, -0.01, -0.28, 0.0, 0.01, -0.06,
  ]);
  const birdGeo = track(new THREE.BufferGeometry());
  birdGeo.setAttribute('position', new THREE.BufferAttribute(birdVerts, 3));
  birdGeo.computeVertexNormals();

  // Per-bird deterministic topological attributes (evaluated entirely on GPU -> 1 draw call for 4,200 birds!)
  const bRand = mulberry32(60499);
  const aBirdSeed = new Float32Array(BIRD_COUNT * 4); // x: uPhase, y: spread, z: strand, w: wingFreq
  const aBirdOffset = new Float32Array(BIRD_COUNT * 3); // radial micro-offset inside ribbon
  for (let i = 0; i < BIRD_COUNT; i++) {
    const strand = i % 3;
    const u = ((i * 0.61803398875) % 1.0) * Math.PI * 2.0;
    const sp = (bRand() - 0.5) * 2.0;
    aBirdSeed[i * 4] = u;
    aBirdSeed[i * 4 + 1] = sp;
    aBirdSeed[i * 4 + 2] = strand;
    aBirdSeed[i * 4 + 3] = 7.5 + bRand() * 4.5;

    const ang = bRand() * Math.PI * 2.0;
    const rad = Math.pow(bRand(), 0.55);
    aBirdOffset[i * 3] = Math.cos(ang) * rad;
    aBirdOffset[i * 3 + 1] = Math.sin(ang) * rad;
    aBirdOffset[i * 3 + 2] = (bRand() - 0.5) * 2.0;
  }
  birdGeo.setAttribute('aBirdSeed', new THREE.InstancedBufferAttribute(aBirdSeed, 4));
  birdGeo.setAttribute('aBirdOffset', new THREE.InstancedBufferAttribute(aBirdOffset, 3));

  const birdUniforms = {
    uTime: { value: 0 },
    uSlowTime: { value: 0 },
    uEnergy: { value: 0.45 },
    uBass: { value: 0.4 },
    uFlux: { value: 0.2 },
    uAudioSpectrumTex: { value: library.noiseLut },
    uSunDir: { value: new THREE.Vector3(0.0, 0.14, -1.0).normalize() },
  };
  const birdMat = track(new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: birdUniforms,
    vertexShader: `
      attribute vec4 aBirdSeed;
      attribute vec3 aBirdOffset;
      uniform float uTime;
      uniform float uSlowTime;
      uniform float uEnergy;
      uniform float uBass;
      uniform float uFlux;
      uniform sampler2D uAudioSpectrumTex;
      varying float vRim;
      varying float vDensity;
      varying float vWing;

      vec3 evalRibbon(float sPhase, float u, float strand, float t, float spec) {
        float x = sin(sPhase) * 14.5 + sin(sPhase * 2.0 + t * 0.34) * 3.6 + cos(strand * 2.1 + t * 0.22) * 2.4;
        float y = 9.4 + cos(sPhase * 1.5 - t * 0.28) * 2.8 + sin(u * 3.0 + t * 0.85) * (0.85 + spec * 1.35);
        float z = -17.5 + cos(sPhase) * 6.8 + sin(sPhase * 2.0 - t * 0.24) * 3.0;
        return vec3(x, y, z);
      }

      void main() {
        float u = aBirdSeed.x;
        float strand = aBirdSeed.z;
        float wingFreq = aBirdSeed.w;

        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(fract(u / 6.28318), 0.03, 0.97), 0.5)).r;
        float sPhase = u + uSlowTime * (0.58 + uEnergy * 0.24) + strand * 2.094;

        vec3 p0 = evalRibbon(sPhase, u, strand, uSlowTime, spec);
        vec3 p1 = evalRibbon(sPhase + 0.04, u + 0.02, strand, uSlowTime, spec);
        vec3 fwd = normalize(p1 - p0 + vec3(0.0001, 0.0, 0.0));
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
        vec3 up = cross(fwd, right);

        // Sweeping ribbon cross-section density wave (pinches & flares organically like real starling flocks!)
        float wavePinch = 0.58 + 0.88 * pow(0.5 + 0.5 * sin(u * 2.0 - uSlowTime * 1.15 + strand * 1.4), 1.5);
        float ribbonW = (1.85 + uBass * 0.65) * wavePinch;
        float ribbonH = (1.15 + uEnergy * 0.45) * wavePinch;
        vec3 center = p0
          + right * (aBirdOffset.x * ribbonW)
          + up * (aBirdOffset.y * ribbonH)
          + fwd * (aBirdOffset.z * 0.85);

        // Sleek natural starling scale + articulated wingbeat flapping
        vec3 lp = position * (0.31 + 0.14 * fract(u * 13.7));
        float wingSpan = abs(position.x);
        float flap = sin(uTime * wingFreq + u * 9.0 + uFlux * 4.0) * 0.26;
        lp.y += wingSpan * flap;
        vWing = wingSpan;

        vec3 worldPos = center + right * lp.x + up * lp.y + fwd * lp.z;
        vec3 toSun = normalize(vec3(0.28, 0.14, -1.0));
        vec3 V = normalize(cameraPosition - worldPos);
        // Subtle directional warm backlight glint strictly on wingtips catching low sunset sun
        vRim = pow(max(0.0, dot(-V, toSun)), 4.0) * smoothstep(0.18, 0.46, wingSpan);
        vDensity = 1.0 - clamp(wavePinch * 0.5, 0.0, 0.8);

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying float vRim;
      varying float vDensity;
      varying float vWing;
      void main() {
        // High-contrast inky obsidian-indigo starling silhouettes against glowing sunset sky, with crisp hairline gold rim!
        vec3 plumage = mix(vec3(0.012, 0.012, 0.022), vec3(0.032, 0.028, 0.048), vDensity);
        vec3 sunsetRim = vec3(0.95, 0.48, 0.18) * vRim * (0.45 + vWing * 0.85);
        gl_FragColor = vec4(plumage + sunsetRim, 1.0);
      }
    `,
  }));
  const birdInst = new THREE.InstancedMesh(birdGeo, birdMat, BIRD_COUNT);
  const identM = new THREE.Matrix4();
  for (let i = 0; i < BIRD_COUNT; i++) birdInst.setMatrixAt(i, identM);
  birdInst.instanceMatrix.needsUpdate = true;
  birdInst.frustumCulled = false;
  scene.add(birdInst);

  const lookTarget = new THREE.Vector3(0.0, 6.4, -17.5);

  return {
    id: 'starling-murmuration',
    scaleTier: SCALE_TIERS.TIER_2_FLUID,
    vFovDeg: 46,
    exposure: 0.96,
    chromatic: 0.0009,
    vignette: 0.26,
    grain: 0.014,
    bloom: { strength: 0.24, radius: 0.26, threshold: 1.48 },
    cameraConfig: { baseDist: 16.5, heroHalfWidth: 11.5, margin: 1.10, minFactor: 0.88, maxFactor: 1.45 },
    getSceneMetrics: () => ({
      heroType: 'starling-murmuration-flock',
      birdCount: BIRD_COUNT,
      usesAtmosphereSky: true,
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesDiegeticEq: true,
    }),
    preRender(ren, cam, { qualityTier = 0, isSoftwareGl = false } = {}) {
      planarRefl.render(ren, scene, cam, waterMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, audioTextures, stageRig = 0 }) {
      birdUniforms.uTime.value = b.simTime;
      birdUniforms.uSlowTime.value = b.slowTime;
      birdUniforms.uEnergy.value = b.energy;
      birdUniforms.uBass.value = b.bass;
      birdUniforms.uFlux.value = b.spectralFlux ?? 0.2;
      if (audioTextures?.spectrumTex) birdUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;

      if (stageRig === 1) {
        sunKey.intensity = 2.85;
        hemiLight.intensity = 0.56;
      } else if (stageRig === 2) {
        sunKey.color.setHex(0xff6b8b);
      } else if (stageRig === 3) {
        sunKey.intensity = 1.05;
        hemiLight.intensity = 0.26;
      } else {
        sunKey.color.setHex(0xffa452);
        sunKey.intensity = 2.25;
        hemiLight.intensity = 0.82;
      }

      sky.uniforms.uTime.value = b.simTime;
      sky.uniforms.uAudioGlow.value = b.bass * 0.45;
      duskMist.uniforms.uTime.value = b.simTime;
      duskMist.uniforms.uAudioEnergy.value = b.energy;
      duskMist.uniforms.uHighShimmer.value = b.high;
      estuaryPack.uniforms.uTime.value = b.simTime;
      estuaryPack.uniforms.uAudioEnergy.value = b.energy;

      const framing = computeBatch6CameraFraming(aspect, {
        heroHalfWidth: 11.0,
        heroHalfHeight: 5.8,
        vFovDeg: 46,
        minDist: 14.0,
        maxDist: 22.5,
      });
      const camYaw = Math.sin(b.slowTime * 0.12) * 0.12 + yaw * 0.36;
      const camElev = 3.25 + Math.sin(b.slowTime * 0.09) * 0.28 + pitch * 2.0;
      camera.position.set(
        Math.sin(camYaw) * framing.distance,
        camElev,
        -14.5 + Math.cos(camYaw) * framing.distance
      );
      camera.lookAt(lookTarget);

      projectCrepuscularSource(_vecA.set(0.0, 0.08, -1.0), camera, _godRayProj);
      return {
        heatShimmer: 0.0,
        shockStrength: 0.0,
        godRayX: _godRayProj.x,
        godRayY: _godRayProj.y,
        godRayStrength: _godRayProj.visibility * (0.14 + b.bass * 0.10),
        godRayColor: 0xffae62,
        godRayDecay: 0.90,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// SCENE 5: BRUTALIST LIGHT SHAFTS (`cin3d-brutalist-sanctuary`) — TIER 1
// ============================================================================
export function buildBrutalistSanctuaryScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x06080d);
  scene.fog = new THREE.FogExp2(0x080a10, 0.016);
  scene.environment = library.envRT.texture;

  // --- Shared Module 1: Golden-Hour Desert-Dusk Sky glimpsed through Brutalist Concrete Slits (`atmosphere-sky.js`) ---
  const sky = track(createAtmosphereSky({
    preset: 'alpenglow',
    sunElevationDeg: 14.0,
    sunAzimuthDeg: 215,
    turbidity: 3.4,
    rayleigh: 1.4,
    mieCoefficient: 0.012,
    exposure: 1.12,
    sunIntensity: 2.2,
  }));
  scene.add(sky.mesh);

  // --- Monumental Raking Sunlight vs Cool Raw-Concrete Vault Lighting Rig ---
  const hemiLight = new THREE.HemisphereLight(0x6c84aa, 0x3b2d1f, 0.94);
  scene.add(hemiLight);

  const sunRake = new THREE.DirectionalLight(0xffc272, 2.85);
  sunRake.position.set(-14.0, 22.0, -6.0);
  scene.add(sunRake);

  const warmBounceL = new THREE.PointLight(0xffaa4c, 22.0, 30.0, 1.45);
  warmBounceL.position.set(1.2, 4.4, -2.5);
  scene.add(warmBounceL);

  const warmBounceR = new THREE.PointLight(0xffb862, 18.0, 28.0, 1.45);
  warmBounceR.position.set(2.2, 3.8, -11.5);
  scene.add(warmBounceR);

  // --- Shared Module 2: Still Obsidian Ceremonial Reflection Basin (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.01,
  }));

  const basinPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.brutalistConcrete.normalMap,
    roughnessMap: library.brutalistConcrete.roughnessMap,
    mode: 'glacial-water',
    rippleIntensity: 0.02,
    reflectStrength: 0.96,
    roughnessScale: 0.12,
    distortion: 0.0025,
    baseColor: new THREE.Color(0x06080e),
    fogColor: new THREE.Color(0x090b12),
    fogDensity: 0.013,
    accentLightPos: new THREE.Vector3(0.0, 8.0, -6.0),
    accentLightColor: new THREE.Color(0xffbe68),
    secondLightColor: new THREE.Color(0x526e98),
  });
  track(basinPack.material);

  const basinGeo = track(new THREE.PlaneGeometry(66, 76, 1, 1));
  basinGeo.rotateX(-Math.PI * 0.5);
  const basinMesh = new THREE.Mesh(basinGeo, basinPack.material);
  basinMesh.position.set(0, 0, -6.0);
  scene.add(basinMesh);

  // --- Shared Module 3: Sanctuary Floor-Hugging Sunlit Haze (`volumetric-strata.js`) ---
  const sanctuaryMist = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 2.8, -12.0],
    size: [32, 9, 14],
    density: 0.22,
    steps: 18,
    colorA: new THREE.Color(0x364b6e),
    colorB: new THREE.Color(0xdc9448),
  }));
  scene.add(sanctuaryMist.mesh);

  // --- Tadao Ando / Villeneuve Board-Formed Raw Concrete Material (`library.brutalistConcrete`) ---
  const concreteWallMat = track(new THREE.MeshStandardMaterial({
    color: 0x6f6c68,
    map: library.brutalistConcrete.map,
    normalMap: library.brutalistConcrete.normalMap,
    normalScale: new THREE.Vector2(1.55, 1.55),
    roughnessMap: library.brutalistConcrete.roughnessMap,
    roughness: 0.86,
    metalness: 0.03,
  }));

  const darkConcreteMat = track(new THREE.MeshStandardMaterial({
    color: 0x464850,
    map: library.brutalistConcrete.map,
    normalMap: library.brutalistConcrete.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: library.brutalistConcrete.roughnessMap,
    roughness: 0.88,
    metalness: 0.04,
  }));

  // --- HERO ARCHITECTURE: Monumental Stepped Brutalist Sanctuary & Coffered Ceiling Oculus Slits ---
  // Raised concrete ceremonial walkways flanking the central obsidian water mirror channel (`x = +-4.2`)
  const walkwayGeo = track(new THREE.BoxGeometry(8.5, 0.44, 34.0));
  const walkL = new THREE.Mesh(walkwayGeo, darkConcreteMat);
  walkL.position.set(-7.6, 0.22, -6.0);
  const walkR = new THREE.Mesh(walkwayGeo, darkConcreteMat);
  walkR.position.set(7.6, 0.22, -6.0);
  scene.add(walkL, walkR);

  // Rhythmic monolithic battered concrete colonnade buttresses spanning 32:9 wings (7 monumental bays)
  const buttressGeo = track(new THREE.BoxGeometry(1.75, 13.8, 2.15));
  const beamGeo = track(new THREE.BoxGeometry(22.0, 1.45, 1.85));
  for (let i = 0; i < 7; i++) {
    const z = 4.5 - i * 4.2;
    const bL = new THREE.Mesh(buttressGeo, concreteWallMat);
    bL.position.set(-8.6, 6.9, z);
    bL.rotation.z = -0.055; // Subtle monumental battered inward lean!
    const bR = new THREE.Mesh(buttressGeo, concreteWallMat);
    bR.position.set(8.6, 6.9, z);
    bR.rotation.z = 0.055;
    scene.add(bL, bR);

    // Overhead cantilevered coffered concrete roof slabs separated by razor oculus light-slits!
    const roofBeam = new THREE.Mesh(beamGeo, darkConcreteMat);
    roofBeam.position.set(0, 12.8, z);
    scene.add(roofBeam);
  }

  // Soaring rear brutalist sanctuary monolith split by a Tadao Ando monumental vertical cross/slit aperture!
  const rearL = new THREE.Mesh(track(new THREE.BoxGeometry(9.6, 15.0, 2.2)), concreteWallMat);
  rearL.position.set(-5.7, 7.5, -22.5);
  const rearR = new THREE.Mesh(track(new THREE.BoxGeometry(9.6, 15.0, 2.2)), concreteWallMat);
  rearR.position.set(5.7, 7.5, -22.5);
  const rearLintel = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 3.0, 2.2)), concreteWallMat);
  rearLintel.position.set(0.0, 13.5, -22.5);
  // Central monolithic ceremonial concrete altar slab hovering over the water basin
  const altarSlab = new THREE.Mesh(track(new THREE.BoxGeometry(3.8, 0.62, 2.2)), darkConcreteMat);
  altarSlab.position.set(0.0, 0.31, -13.5);
  scene.add(rearL, rearR, rearLintel, altarSlab);

  // Outer brutalist flanking curtain walls for seamless 32:9 architectural framing
  const outerWallGeo = track(new THREE.BoxGeometry(1.6, 15.0, 38.0));
  const outerL = new THREE.Mesh(outerWallGeo, darkConcreteMat);
  outerL.position.set(-14.5, 7.5, -6.0);
  const outerR = new THREE.Mesh(outerWallGeo, darkConcreteMat);
  outerR.position.set(14.5, 7.5, -6.0);
  scene.add(outerL, outerR);

  // --- HERO OPTICAL ELEMENT: 7 Distinct Parallel Diagonally Raking Crepuscular Sunbeam Shafts (`InstancedMesh`) ---
  const SHAFT_COUNT = 7;
  const shaftGeo = track(new THREE.PlaneGeometry(2.35, 17.8, 1, 1));
  const aShaftIdx = new Float32Array(SHAFT_COUNT);
  for (let i = 0; i < SHAFT_COUNT; i++) aShaftIdx[i] = i / (SHAFT_COUNT - 1);
  shaftGeo.setAttribute('aShaftIdx', new THREE.InstancedBufferAttribute(aShaftIdx, 1));

  const shaftUniforms = {
    uTime: { value: 0 },
    uEnergy: { value: 0.45 },
    uBass: { value: 0.40 },
    uAudioSpectrumTex: { value: library.noiseLut },
    uNoiseLut: { value: library.noiseLut },
  };
  const shaftMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: shaftUniforms,
    vertexShader: `
      attribute float aShaftIdx;
      varying vec2 vUv;
      varying float vIdx;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vIdx = aShaftIdx;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uBass;
      uniform sampler2D uAudioSpectrumTex;
      uniform sampler2D uNoiseLut;
      varying vec2 vUv;
      varying float vIdx;
      varying vec3 vWorldPos;
      void main() {
        float xNorm = abs(vUv.x - 0.5) * 2.0;
        float core = exp(-xNorm * xNorm * 5.2);
        float verticalFade = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.12, vUv.y);

        vec2 dustUv = vec2(vUv.x * 1.4 + vIdx * 0.37, vUv.y * 1.8 - uTime * 0.04);
        float wisp = 0.72 + 0.42 * texture2D(uNoiseLut, dustUv).r;
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vIdx * 0.82 + 0.06, 0.02, 0.98), 0.5)).r;

        // Warm 3300K sandstone-gold crepuscular shafts with luminous upper aperture highlight
        vec3 goldTop = vec3(1.58, 1.10, 0.56);
        vec3 amberBase = vec3(1.08, 0.62, 0.24);
        vec3 col = mix(amberBase, goldTop, pow(vUv.y, 0.85));

        float amp = core * verticalFade * wisp * (0.28 + spec * 0.34 + uBass * 0.14);
        gl_FragColor = vec4(col * amp * 1.24, clamp(amp, 0.0, 0.62));
      }
    `,
  }));
  const shaftInst = new THREE.InstancedMesh(shaftGeo, shaftMat, SHAFT_COUNT);
  for (let i = 0; i < SHAFT_COUNT; i++) {
    const z = 3.2 - i * 4.0;
    const xOff = -0.35 + (i % 2) * 0.45;
    _vecA.set(xOff, 6.8, z);
    _quatA.setFromAxisAngle(_vecB.set(0, 0, 1), 0.44);
    _scaleV.set(1.0, 1.0, 1.0);
    _mat4.compose(_vecA, _quatA, _scaleV);
    shaftInst.setMatrixAt(i, _mat4);
  }
  shaftInst.instanceMatrix.needsUpdate = true;
  shaftInst.frustumCulled = false;
  scene.add(shaftInst);

  // --- 7 Luminous HDR Sunlit Floor Strike Pools + Clerestory Oculus Glow Slits (Triggers Poetic Bloom!) ---
  const poolGeo = track(new THREE.PlaneGeometry(3.6, 1.85, 1, 1));
  poolGeo.rotateX(-Math.PI * 0.5);
  poolGeo.setAttribute('aShaftIdx', new THREE.InstancedBufferAttribute(aShaftIdx, 1));
  const poolMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: shaftUniforms,
    vertexShader: `
      attribute float aShaftIdx;
      varying vec2 vUv;
      varying float vIdx;
      void main() {
        vUv = uv;
        vIdx = aShaftIdx;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uBass;
      uniform sampler2D uAudioSpectrumTex;
      varying vec2 vUv;
      varying float vIdx;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float glow = exp(-(p.x * p.x * 2.8 + p.y * p.y * 4.5));
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vIdx * 0.82 + 0.06, 0.02, 0.98), 0.5)).r;
        vec3 col = vec3(1.85, 1.24, 0.56) * glow * (0.55 + spec * 0.65 + uBass * 0.25);
        gl_FragColor = vec4(col, clamp(glow * 0.72, 0.0, 0.78));
      }
    `,
  }));
  const poolInst = new THREE.InstancedMesh(poolGeo, poolMat, SHAFT_COUNT);
  for (let i = 0; i < SHAFT_COUNT; i++) {
    const z = 3.2 - i * 4.0;
    const xStrike = 2.65 + (i % 2) * 0.45;
    _vecA.set(xStrike, 0.46, z);
    _quatA.identity();
    _scaleV.set(1.0, 1.0, 1.0);
    _mat4.compose(_vecA, _quatA, _scaleV);
    poolInst.setMatrixAt(i, _mat4);
  }
  poolInst.instanceMatrix.needsUpdate = true;
  poolInst.frustumCulled = false;
  scene.add(poolInst);

  // Subtle luminous HDR back-slit sky veil at rear monolith aperture so Tadao Ando slit blooms delicately!
  const slitGlowMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.65, 1.18, 0.82),
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const slitGlow = new THREE.Mesh(track(new THREE.PlaneGeometry(1.78, 12.0)), slitGlowMat);
  slitGlow.position.set(0.0, 6.2, -21.2);
  scene.add(slitGlow);

  // --- 6,000 Slowly Drifting Sunlit Architectural Dust Motes Sparkling Strictly Inside the 7 Shafts ---
  const MOTE_COUNT = 6000;
  const mRand = mulberry32(60505);
  const mPos = new Float32Array(MOTE_COUNT * 3);
  const mSeed = new Float32Array(MOTE_COUNT * 3);
  for (let i = 0; i < MOTE_COUNT; i++) {
    const shaftIdx = i % SHAFT_COUNT;
    const zBase = 3.2 - shaftIdx * 4.0;
    const y = 0.6 + mRand() * 11.2;
    const xCenter = -0.35 + (shaftIdx % 2) * 0.45 - (y - 6.8) * Math.tan(0.44);
    mPos[i * 3] = xCenter + (mRand() - 0.5) * 2.4;
    mPos[i * 3 + 1] = y;
    mPos[i * 3 + 2] = zBase + (mRand() - 0.5) * 1.4;
    mSeed[i * 3] = mRand();
    mSeed[i * 3 + 1] = mRand();
    mSeed[i * 3 + 2] = 0.65 + mRand() * 1.15;
  }
  const moteGeo = track(new THREE.BufferGeometry());
  moteGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(mSeed, 3));
  const moteUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uFlux: { value: 0.2 },
    uEnergy: { value: 0.45 },
  };
  const moteMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: moteUniforms,
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uFlux;
      uniform float uEnergy;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.28 + aSeed.x * 16.0) * 0.28;
        p.y += cos(uTime * 0.22 + aSeed.y * 14.0) * 0.24;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float glint = pow(0.5 + 0.5 * sin(uTime * 1.8 + aSeed.x * 28.0), 2.4);
        vAlpha = (0.26 + glint * (0.64 + uFlux * 0.45 + uEnergy * 0.25));
        gl_PointSize = clamp((19.0 * aSeed.z * uPixelRatio) / max(1.5, -mv.z), 1.6, 8.8);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 3.8);
        gl_FragColor = vec4(vec3(1.62, 1.22, 0.64) * core, core * vAlpha);
      }
    `,
  }));
  const moteCloud = new THREE.Points(moteGeo, moteMat);
  moteCloud.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(moteCloud);

  const lookTarget = new THREE.Vector3(0.9, 4.4, -12.5);

  return {
    id: 'brutalist-sanctuary',
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: 46,
    exposure: 1.04,
    chromatic: 0.0009,
    vignette: 0.24,
    grain: 0.014,
    bloom: { strength: 0.34, radius: 0.30, threshold: 1.10 },
    cameraConfig: { baseDist: 16.5, heroHalfWidth: 9.8, margin: 1.12, minFactor: 0.88, maxFactor: 1.44 },
    getSceneMetrics: () => ({
      heroType: 'brutalist-light-sanctuary',
      shaftCount: SHAFT_COUNT,
      dustMoteCount: MOTE_COUNT,
      usesAtmosphereSky: true,
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesDiegeticEq: true,
    }),
    preRender(ren, cam, { qualityTier = 0, isSoftwareGl = false } = {}) {
      planarRefl.render(ren, scene, cam, basinMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
      shaftUniforms.uTime.value = b.simTime;
      shaftUniforms.uEnergy.value = b.energy;
      shaftUniforms.uBass.value = b.bass;
      if (audioTextures?.spectrumTex) shaftUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;

      moteUniforms.uTime.value = b.simTime;
      moteUniforms.uPixelRatio.value = pixelRatio || 1;
      moteUniforms.uFlux.value = b.spectralFlux ?? 0.2;
      moteUniforms.uEnergy.value = b.energy;

      if (stageRig === 1) {
        sunRake.intensity = 3.1;
        hemiLight.intensity = 0.34;
      } else if (stageRig === 2) {
        sunRake.color.setHex(0x60a5fa);
      } else if (stageRig === 3) {
        sunRake.intensity = 1.1;
        hemiLight.intensity = 0.14;
      } else {
        sunRake.color.setHex(0xffbe68);
        sunRake.intensity = 2.85;
        hemiLight.intensity = 0.94;
      }
      warmBounceL.intensity = 20.0 + b.bass * 14.0;
      warmBounceR.intensity = 16.0 + b.mid * 12.0;

      sky.uniforms.uTime.value = b.simTime;
      sky.uniforms.uAudioGlow.value = b.bass * 0.40;
      sanctuaryMist.uniforms.uTime.value = b.simTime;
      sanctuaryMist.uniforms.uAudioEnergy.value = b.energy;
      sanctuaryMist.uniforms.uHighShimmer.value = b.high;
      basinPack.uniforms.uTime.value = b.simTime;
      basinPack.uniforms.uAudioEnergy.value = b.energy;

      const framing = computeBatch6CameraFraming(aspect, {
        heroHalfWidth: 9.8,
        heroHalfHeight: 5.4,
        vFovDeg: 46,
        minDist: 14.5,
        maxDist: 22.0,
      });
      const camYaw = -0.17 + Math.sin(b.slowTime * 0.12) * 0.09 + yaw * 0.34;
      const camElev = 3.65 + Math.sin(b.slowTime * 0.09) * 0.25 + pitch * 2.0;
      camera.position.set(
        Math.sin(camYaw) * framing.distance,
        camElev,
        -6.0 + Math.cos(camYaw) * framing.distance
      );
      camera.lookAt(lookTarget);

      projectCrepuscularSource(_vecA.set(-0.22, 0.32, -1.0), camera, _godRayProj);
      return {
        heatShimmer: 0.0,
        shockStrength: 0.0,
        godRayX: _godRayProj.x,
        godRayY: _godRayProj.y,
        godRayStrength: _godRayProj.visibility * (0.14 + b.bass * 0.10),
        godRayColor: 0xffc478,
        godRayDecay: 0.90,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}
