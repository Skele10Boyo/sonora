// Sonora Cinema 3D — Upgrade Queue Batch 5 (Top 5 Flagship Stage & Architecture Rebuilds)
// 1. cin3d-cathedral-rose     — Cathedral Rose Window (Tier 1: Gothic Pointed-Arch Nave + 12-Fold Tracery Rose + Backlit Stained Glass + 12 Caustic Shafts + 4.5k Incense Motes)
// 2. cin3d-holographic-stage  — Holographic Stage (Tier 1: Hexagonal Emitter Dais + Truss Gantry & 10 Beam Heads + Spherical-Harmonic Hologram + 16k Voxels + 32-Band Wall + P31 CRT)
// 3. cin3d-infinity-mirror    — Infinity Mirror Room (Tier 1: Obsidian Catwalk + 14 Receding Bronze Portals + 1,200 Instanced Murano Orbs with Multi-Bounce Two-Way Mirror Physics)
// 4. cin3d-kinetic-chandelier — Kinetic LED Chandelier (Tier 2: Stepped Brass Winch Canopy + 256 Articulated Crystal Pendants & Cables + Coupled Wave Kinematics + Marble Atrium)
// 5. cin3d-neon-gallery       — Neon Tubing Gallery (Tier 2: 6 Board-Formed Concrete Portal Bays + 28 Noble-Gas Discharge Tubes with Cathode Falloff + Turrell End-Wall + P7 CRT)

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { createAtmosphereSky } from './atmosphere-sky.js';
import { createPlanarReflection, createWetSurfaceMaterial, REFLECTION_EXCLUDE_LAYER } from './planar-reflection.js';
import { createVolumetricStrataLayer } from './volumetric-strata.js';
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
 * Beer-Lambert stained-glass spectral transmittance & Gothic tracery stone mask.
 * Models leaded mullions, concentric tracery rings, and Chartres sapphire/ruby/amber/emerald glass.
 */
export function computeStainedGlassTransmittance(rNorm = 0.5, theta = 0, petals = 12, bandEnergy = 0.5) {
  const r = Math.max(0, Math.min(1.15, Number(rNorm) || 0));
  const nPetals = Math.max(4, Math.round(Number(petals) || 12));
  const e = Math.max(0, Math.min(2, Number(bandEnergy) || 0));

  const sectorAngle = (Math.PI * 2) / nPetals;
  const localAng = Math.abs((((theta % sectorAngle) + sectorAngle) % sectorAngle) - sectorAngle * 0.5);
  const spokeDist = localAng * Math.max(0.18, r);

  // Gothic stone mullions + 3 concentric stone rings
  const onSpoke = spokeDist < 0.022 && r > 0.14;
  const onRing = Math.abs(r - 0.18) < 0.026 || Math.abs(r - 0.54) < 0.028 || Math.abs(r - 0.88) < 0.032 || r > 0.985;
  const stoneMask = onSpoke || onRing ? 1.0 : 0.0;

  // Beer-Lambert glass optical depth (thicker near mullions & outer rose)
  const opticalDepth = 0.45 + 0.55 * r + (stoneMask > 0.5 ? 6.0 : 0.0);
  const sectorIdx = Math.floor((((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / sectorAngle) % 4;
  // Absorption coefficients alpha(R,G,B) for Ruby, Chartres Sapphire, Antique Amber, Emerald
  const alphaTable = [
    [0.18, 1.85, 1.55], // Ruby
    [1.75, 0.92, 0.14], // Chartres Sapphire
    [0.12, 0.56, 2.05], // Antique Gold-Amber
    [1.60, 0.24, 0.88], // Cathedral Emerald
  ];
  const a = alphaTable[sectorIdx];
  const gain = (1.0 - stoneMask) * (0.72 + e * 0.78);
  const cr = Math.exp(-a[0] * opticalDepth) * gain;
  const cg = Math.exp(-a[1] * opticalDepth) * gain;
  const cb = Math.exp(-a[2] * opticalDepth) * gain;
  const transmittance = Math.max(0, Math.min(2.5, (0.2126 * cr + 0.7152 * cg + 0.0722 * cb)));

  return {
    transmittance,
    stoneMask,
    color: { r: cr, g: cg, b: cb },
  };
}

/**
 * Coherent spherical-harmonic holographic interference field Psi(theta, phi, t)
 * with Fresnel grazing-edge amplification for volumetric concert holograms.
 */
export function computeHologramInterferenceField(theta = 0, phi = 0.5, time = 0, subEnergy = 0.5) {
  const th = Number(theta) || 0;
  const ph = Number(phi) || 0;
  const t = Number(time) || 0;
  const sub = Math.max(0, Math.min(2, Number(subEnergy) || 0));

  const y32 = Math.sin(ph) * Math.sin(ph) * Math.cos(ph) * Math.cos(3.0 * th - t * 1.15);
  const y50 = (63.0 * Math.pow(Math.cos(ph), 5) - 70.0 * Math.pow(Math.cos(ph), 3) + 15.0 * Math.cos(ph)) * 0.08 * Math.sin(t * 0.85);
  const standing = Math.cos(ph * 6.0 - t * 1.8) * Math.sin(th * 4.0 + t * 0.65) * 0.28;

  const amplitude = (0.22 + sub * 0.42) * (y32 * 0.85 + y50 * 0.55 + standing);
  const phase = (th * 3.0 + ph * 5.0 - t * 1.4) % (Math.PI * 2);
  const ndotv = Math.abs(Math.cos(ph));
  const fresnelGain = 0.08 + 0.92 * Math.pow(Math.max(0, 1.0 - ndotv), 3.2);

  return {
    amplitude,
    phase,
    fresnelGain,
  };
}

/**
 * Multi-bounce two-way mirror reflectance I_k(lambda) = R^k * exp(-alpha_glass(lambda) * k).
 * Real silvered architectural glass slightly absorbs red faster than cyan-green across deep bounces.
 */
export function computeInfinityBounceAttenuation(bounceIndex = 0, reflectivity = 0.86, glassAbsorb = 0.045) {
  const k = Math.max(0, Number(bounceIndex) || 0);
  const R = Math.max(0.1, Math.min(0.99, Number(reflectivity) || 0.86));
  const gA = Math.max(0, Math.min(0.4, Number(glassAbsorb) || 0.045));
  const base = Math.pow(R, k);
  const rGain = base * Math.exp(-gA * 1.45 * k);
  const gGain = base * Math.exp(-gA * 0.72 * k);
  const bGain = base * Math.exp(-gA * 0.55 * k);
  const luminance = 0.2126 * rGain + 0.7152 * gGain + 0.0722 * bGain;

  return {
    luminance,
    rGain,
    gGain,
    bGain,
  };
}

/**
 * Coupled cylindrical wave-equation kinematics for the 256-pendant Kinetic LED Chandelier.
 * Combines radial standing/traveling Bessel-like swells with helical spiral waves.
 */
export function computeKineticChandelierHeight(ringNorm = 0.5, angle = 0, time = 0, bandEnergy = 0.5, flux = 0.2) {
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
 * Noble-gas positive-column discharge radiance L(s) with authentic dark-space cathode falloff
 * near both glass electrode ends (s -> 0 and s -> 1) and harmonic ionization modulation.
 */
export function computeNeonDischargeRadiance(s = 0.5, tubeIndex = 0, time = 0, bandEnergy = 0.5) {
  const u = Math.max(0, Math.min(1, Number(s) || 0));
  const idx = Number(tubeIndex) || 0;
  const t = Number(time) || 0;
  const e = Math.max(0, Math.min(2, Number(bandEnergy) || 0));

  const smooth = (edge0, edge1, x) => {
    const k = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
    return k * k * (3.0 - 2.0 * k);
  };
  const cathodeMask = smooth(0.0, 0.085, u) * smooth(0.0, 0.085, 1.0 - u);
  const ionizationRipple = 1.0 + (0.04 + e * 0.09) * Math.sin(u * 14.0 - t * 5.2 + idx * 1.7);
  const radiance = cathodeMask * (0.62 + e * 0.95) * ionizationRipple;

  return {
    radiance,
    cathodeMask,
    ionizationRipple,
  };
}

/**
 * Responsive 4:3 -> 16:9 -> 32:9 ultrawide architectural camera framing helper.
 * Guarantees hero subjects never clip horizontally on 4:3 while filling 32:9 ultrawide majestically.
 */
export function computeBatch5CameraFraming(aspect = 16 / 9, {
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

// ============================================================================
// 1. CATHEDRAL ROSE WINDOW (`cin3d-cathedral-rose`, Tier 1 Sacred Architecture)
// ============================================================================
export function buildCathedralRoseScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const hdrFloatSupported = options.hdrFloatSupported !== false;
  const rand = mulberry32(50101);

  scene.background = new THREE.Color(0x06080f);
  scene.fog = new THREE.FogExp2(0x070a12, 0.018);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Shared Module 1: Exterior Golden-Hour Cathedral Sky (`atmosphere-sky.js`) ---
  const sky = track(createAtmosphereSky({
    preset: 'alpenglow',
    sunElevationDeg: 11.5,
    sunAzimuthDeg: 180,
    turbidity: 3.4,
    rayleigh: 1.5,
    mieCoefficient: 0.0085,
    exposure: 0.55,
  }));
  scene.add(sky.mesh);

  // --- Warm Golden Sunbeam vs Cool Vaulted Stone Lighting Rig ---
  const hemiLight = new THREE.HemisphereLight(0x5a7cb8, 0x1a1410, 0.85);
  scene.add(hemiLight);

  const roseSunLight = new THREE.DirectionalLight(0xffb454, 2.35);
  roseSunLight.position.set(0.0, 9.0, -14.0);
  scene.add(roseSunLight);

  const roseOculusPt = new THREE.PointLight(0xff9c38, 36.0, 26.0, 1.45);
  roseOculusPt.position.set(0, 6.2, -5.2);
  scene.add(roseOculusPt);

  const sapphireSideL = new THREE.PointLight(0x3a76ff, 18.0, 20.0, 1.5);
  sapphireSideL.position.set(-5.5, 4.4, -2.5);
  scene.add(sapphireSideL);

  const rubySideR = new THREE.PointLight(0xe0425a, 18.0, 20.0, 1.5);
  rubySideR.position.set(5.5, 4.4, -2.5);
  scene.add(rubySideR);

  // --- Shared Module 2: Polished Gothic Flagstone Nave Floor (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.01,
  }));

  const naveFloorPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'wet-stone',
    rippleIntensity: 0.05,
    reflectStrength: 0.78,
    roughnessScale: 0.24,
    distortion: 0.004,
    baseColor: new THREE.Color(0x0c0e14),
    fogColor: new THREE.Color(0x070a12),
    fogDensity: 0.018,
    accentLightPos: new THREE.Vector3(0.0, 6.2, -7.2),
    accentLightColor: new THREE.Color(0xffaa44),
    secondLightColor: new THREE.Color(0x326eff),
  });
  track(naveFloorPack.material);

  const floorGeo = track(new THREE.PlaneGeometry(66, 66, 1, 1));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMesh = new THREE.Mesh(floorGeo, naveFloorPack.material);
  scene.add(floorMesh);

  // --- Shared Module 3: Vaulted Incense Haze (`volumetric-strata.js`, cleanly behind rose bay!) ---
  const incenseHaze = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 5.2, -16.5],
    size: [30, 14, 10],
    density: 0.20,
    steps: 18,
    colorA: new THREE.Color(0x2c4a82),
    colorB: new THREE.Color(0xffa448),
  }));
  scene.add(incenseHaze.mesh);

  // --- PBR Cathedral Masonry & Forged Iron Materials ---
  const limestoneMat = track(new THREE.MeshStandardMaterial({
    color: 0x26252c,
    roughness: 0.86,
    metalness: 0.04,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughnessMap: library.basalt.roughnessMap,
  }));
  const darkTraceryMat = track(new THREE.MeshStandardMaterial({
    color: 0x13141a,
    roughness: 0.74,
    metalness: 0.14,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
  }));
  const gildedBronzeMat = track(new THREE.MeshStandardMaterial({
    color: 0xc89a4a,
    roughness: 0.28,
    metalness: 0.88,
  }));
  const wroughtIronMat = track(new THREE.MeshStandardMaterial({
    color: 0x181a20,
    roughness: 0.48,
    metalness: 0.78,
  }));
  const candleWaxMat = track(new THREE.MeshStandardMaterial({
    color: 0xd8cdb8,
    roughness: 0.65,
    metalness: 0.02,
    emissive: new THREE.Color(0x3a2008),
    emissiveIntensity: 0.35,
  }));

  // --- Architectural Gothic Wall Bay with Circular Rose Cutout (`ExtrudeGeometry`) ---
  const ROSE_Y = 5.65;
  const ROSE_Z = -7.6;
  const ROSE_R = 4.25;

  const wallShape = new THREE.Shape();
  wallShape.moveTo(-17, 0);
  wallShape.lineTo(17, 0);
  wallShape.lineTo(17, 13.5);
  wallShape.lineTo(-17, 13.5);
  wallShape.closePath();

  const roseHole = new THREE.Path();
  roseHole.absarc(0, ROSE_Y, ROSE_R + 0.12, 0, Math.PI * 2, true);
  wallShape.holes.push(roseHole);

  const wallGeo = track(new THREE.ExtrudeGeometry(wallShape, {
    depth: 1.15,
    bevelEnabled: true,
    bevelThickness: 0.10,
    bevelSize: 0.08,
    bevelSegments: 2,
    curveSegments: 64,
  }));
  // Normalize wall UVs into planar world-space masonry tiles so ExtrudeGeometry never stretches radially around the rose cutout
  const wPos = wallGeo.attributes.position;
  const wUv = wallGeo.attributes.uv;
  for (let i = 0; i < wPos.count; i++) {
    wUv.setXY(i, wPos.getX(i) * 0.14, wPos.getY(i) * 0.14);
  }
  wUv.needsUpdate = true;
  const backWall = new THREE.Mesh(wallGeo, limestoneMat);
  backWall.position.set(0, 0, ROSE_Z - 0.55);
  scene.add(backWall);

  // --- Monumental 12-Fold Carved Stone Rose Tracery Assembly ---
  const roseGroup = new THREE.Group();
  roseGroup.position.set(0, ROSE_Y, ROSE_Z + 0.18);
  scene.add(roseGroup);

  // Recessed stepped stone oculus rings
  const outerMoulding = new THREE.Mesh(track(new THREE.TorusGeometry(ROSE_R + 0.14, 0.26, 16, 64)), limestoneMat);
  const gildedTrimRing = new THREE.Mesh(track(new THREE.TorusGeometry(ROSE_R - 0.08, 0.065, 12, 64)), gildedBronzeMat);
  gildedTrimRing.position.z = 0.20;
  const midTraceryRing = new THREE.Mesh(track(new THREE.TorusGeometry(ROSE_R * 0.56, 0.11, 12, 48)), darkTraceryMat);
  midTraceryRing.position.z = 0.12;
  const innerOculusRing = new THREE.Mesh(track(new THREE.TorusGeometry(ROSE_R * 0.21, 0.11, 12, 36)), darkTraceryMat);
  innerOculusRing.position.z = 0.14;
  roseGroup.add(outerMoulding, gildedTrimRing, midTraceryRing, innerOculusRing);

  // 12 Carved Stone Mullion Spokes + 12 Outer Gothic Trefoil Medallions (Instanced!)
  const SPOKE_COUNT = 12;
  const spokeGeo = track(new THREE.BoxGeometry(0.11, ROSE_R * 1.96, 0.24));
  const spokeMesh = new THREE.InstancedMesh(spokeGeo, darkTraceryMat, SPOKE_COUNT / 2);
  const medalGeo = track(new THREE.TorusGeometry(0.46, 0.068, 10, 24));
  const medalMesh = new THREE.InstancedMesh(medalGeo, darkTraceryMat, SPOKE_COUNT);
  const bossGeo = track(new THREE.OctahedronGeometry(0.16, 0));
  const bossMesh = new THREE.InstancedMesh(bossGeo, gildedBronzeMat, SPOKE_COUNT);

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _e = new THREE.Euler();

  for (let i = 0; i < SPOKE_COUNT / 2; i++) {
    const a = (i / (SPOKE_COUNT / 2)) * Math.PI;
    _e.set(0, 0, a);
    _q.setFromEuler(_e);
    _v.set(0, 0, 0.12);
    _m.compose(_v, _q, _s);
    spokeMesh.setMatrixAt(i, _m);
  }
  for (let i = 0; i < SPOKE_COUNT; i++) {
    const a = ((i + 0.5) / SPOKE_COUNT) * Math.PI * 2;
    const mr = ROSE_R * 0.77;
    _q.identity();
    _v.set(Math.cos(a) * mr, Math.sin(a) * mr, 0.12);
    _m.compose(_v, _q, _s);
    medalMesh.setMatrixAt(i, _m);

    const br = ROSE_R * 0.56;
    _v.set(Math.cos(a) * br, Math.sin(a) * br, 0.19);
    _m.compose(_v, _q, _s);
    bossMesh.setMatrixAt(i, _m);
  }
  spokeMesh.instanceMatrix.needsUpdate = true;
  medalMesh.instanceMatrix.needsUpdate = true;
  bossMesh.instanceMatrix.needsUpdate = true;
  roseGroup.add(spokeMesh, medalMesh, bossMesh);

  // --- Backlit HDR Stained-Glass Rose Shader (Driven by uAudioSpectrumTex across 12 Rosettes!) ---
  const stainedGlassMat = track(new THREE.ShaderMaterial({
    side: THREE.FrontSide,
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
      varying vec2 vUv;
      varying vec3 vLocal;
      void main() {
        vUv = uv;
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uSub;
      uniform float uFlux;
      uniform float uCentroid;
      uniform float uRigGain;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uSpectrumHead;
      varying vec2 vUv;
      varying vec3 vLocal;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        float normAng = fract((ang + 3.14159265) / 6.2831853);

        // 12-fold Gothic rosette symmetry
        float petals = 12.0;
        float sectorId = floor(normAng * petals);
        float secU = fract(normAng * petals);
        float secDist = abs(secU - 0.5) * 2.0;

        // Sample live FFT band per rosette petal
        float bandPos = fract(sectorId / petals * 0.78 + 0.06);
        float spec = texture2D(uAudioSpectrumTex, vec2(bandPos, fract(uSpectrumHead))).r;
        float liveE = clamp(spec * 0.95 + uEnergy * 0.35, 0.12, 1.45);

        // Concentric leaded-glass lancet & trefoil geometry
        float lancetArch = smoothstep(0.03, 0.09, abs(r - (0.36 + 0.16 * (1.0 - secDist * secDist))));
        float outerLobe = smoothstep(0.02, 0.06, abs(r - (0.72 + 0.13 * cos(secDist * 3.14159))));
        float innerOculus = smoothstep(0.18, 0.22, r);
        float spokeLead = smoothstep(0.025, 0.065, secDist * max(0.22, r));
        float radialLead = smoothstep(0.014, 0.035, abs(fract(r * 5.0) - 0.5));
        float leadMask = lancetArch * outerLobe * spokeLead * mix(0.65, 1.0, radialLead);

        // Antique Chartres stained-glass palette (Beer-Lambert backlit jewels)
        vec3 colRuby = vec3(1.55, 0.16, 0.24);
        vec3 colSapphire = vec3(0.14, 0.44, 1.65);
        vec3 colAmber = vec3(1.68, 0.92, 0.18);
        vec3 colEmerald = vec3(0.14, 1.08, 0.62);

        float ringZone = floor(r * 4.0);
        float modIdx = mod(sectorId + ringZone, 4.0);
        vec3 jewel = colAmber;
        if (modIdx < 0.5) jewel = colRuby;
        else if (modIdx < 1.5) jewel = colSapphire;
        else if (modIdx < 2.5) jewel = colAmber;
        else jewel = colEmerald;

        // Warm golden center oculus medallion
        vec3 oculusCol = mix(vec3(1.95, 1.25, 0.42), vec3(1.55, 0.45, 0.22), smoothstep(0.04, 0.19, r));
        jewel = mix(oculusCol, jewel, innerOculus);

        // Centroid color-temperature balance (warm sunset <-> twilight sapphire)
        jewel = mix(jewel, jewel * vec3(0.84, 0.98, 1.24), clamp((uCentroid - 0.42) * 0.75, 0.0, 0.45));

        // Hand-blown medieval glass thickness bubbles & uneven antique texture
        vec2 cell = floor(vec2(normAng * 48.0, r * 18.0));
        float cellVar = 0.76 + 0.42 * hash21(cell);
        float ripple = 0.92 + 0.08 * sin(r * 28.0 + ang * 12.0 + uTime * 0.35);

        // Golden sunbeam hotspot behind upper-center of rose
        float sunHot = exp(-dot(p - vec2(0.0, 0.18), p - vec2(0.0, 0.18)) * 1.85);
        float radGain = (0.72 + sunHot * (0.68 + uSub * 0.45) + liveE * 0.52 + uFlux * 0.22) * uRigGain;

        vec3 glass = jewel * cellVar * ripple * radGain * leadMask;
        // Dark wrought-lead cames with subtle warm rim reflection
        vec3 leadCol = vec3(0.025, 0.024, 0.030);
        vec3 finalCol = mix(leadCol, glass, leadMask);

        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  }));
  const roseGlassMesh = new THREE.Mesh(track(new THREE.CircleGeometry(ROSE_R, 64)), stainedGlassMat);
  roseGlassMesh.position.z = -0.02;
  roseGroup.add(roseGlassMesh);

  // --- 6 Clustered Gothic Nave Columns & Ribbed Vault Springings (32:9 Framing!) ---
  const pierGroup = new THREE.Group();
  scene.add(pierGroup);
  const pierXs = [-7.6, 7.6, -11.4, 11.4, -7.6, 7.6];
  const pierZs = [-4.2, -4.2, -1.0, -1.0, 2.2, 2.2];
  const colShaftGeo = track(new THREE.CylinderGeometry(0.48, 0.56, 12.6, 16));
  const colPlinthGeo = track(new THREE.BoxGeometry(1.45, 0.65, 1.45));
  const colCapGeo = track(new THREE.CylinderGeometry(0.76, 0.50, 0.62, 12));
  const ribColGeo = track(new THREE.CylinderGeometry(0.16, 0.16, 12.2, 8));

  const pierShafts = new THREE.InstancedMesh(colShaftGeo, limestoneMat, pierXs.length);
  const pierPlinths = new THREE.InstancedMesh(colPlinthGeo, limestoneMat, pierXs.length);
  const pierCaps = new THREE.InstancedMesh(colCapGeo, darkTraceryMat, pierXs.length);
  const engagedShafts = new THREE.InstancedMesh(ribColGeo, darkTraceryMat, pierXs.length * 4);

  for (let i = 0; i < pierXs.length; i++) {
    const px = pierXs[i];
    const pz = pierZs[i];
    _q.identity();
    _v.set(px, 6.4, pz);
    _m.compose(_v, _q, _s);
    pierShafts.setMatrixAt(i, _m);

    _v.set(px, 0.325, pz);
    _m.compose(_v, _q, _s);
    pierPlinths.setMatrixAt(i, _m);

    _v.set(px, 11.2, pz);
    _m.compose(_v, _q, _s);
    pierCaps.setMatrixAt(i, _m);

    for (let k = 0; k < 4; k++) {
      const ka = (k / 4) * Math.PI * 2 + Math.PI / 4;
      _v.set(px + Math.cos(ka) * 0.50, 6.2, pz + Math.sin(ka) * 0.50);
      _m.compose(_v, _q, _s);
      engagedShafts.setMatrixAt(i * 4 + k, _m);
    }
  }
  pierShafts.instanceMatrix.needsUpdate = true;
  pierPlinths.instanceMatrix.needsUpdate = true;
  pierCaps.instanceMatrix.needsUpdate = true;
  engagedShafts.instanceMatrix.needsUpdate = true;
  pierGroup.add(pierShafts, pierPlinths, pierCaps, engagedShafts);

  // Overhead Gothic Transverse Vault Arches framing top of frame
  for (const az of [-4.2, 2.2]) {
    const archMesh = new THREE.Mesh(track(new THREE.TorusGeometry(7.6, 0.32, 12, 48, Math.PI)), limestoneMat);
    archMesh.position.set(0, 10.6, az);
    pierGroup.add(archMesh);
  }

  // --- 4 Wrought-Iron Nave Candelabras Flanking 4:3 & 32:9 Foreground ---
  const candPositions = [[-4.9, -2.6], [4.9, -2.6], [-8.6, 0.4], [8.6, 0.4]];
  const flameMeshes = [];
  const flameMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 1.45, 0.42),
  }));
  const stemGeo = track(new THREE.CylinderGeometry(0.055, 0.085, 2.2, 10));
  const baseGeo = track(new THREE.CylinderGeometry(0.32, 0.48, 0.24, 12));
  const barGeo = track(new THREE.BoxGeometry(0.95, 0.05, 0.06));
  const candleGeo = track(new THREE.CylinderGeometry(0.042, 0.046, 0.38, 10));
  const flameGeo = track(new THREE.ConeGeometry(0.045, 0.16, 8));

  for (const [cx, cz] of candPositions) {
    const cg = new THREE.Group();
    cg.position.set(cx, 0, cz);
    const base = new THREE.Mesh(baseGeo, wroughtIronMat);
    base.position.y = 0.12;
    const stem = new THREE.Mesh(stemGeo, wroughtIronMat);
    stem.position.y = 1.22;
    const bar = new THREE.Mesh(barGeo, gildedBronzeMat);
    bar.position.y = 2.30;
    cg.add(base, stem, bar);
    for (let k = -1; k <= 1; k++) {
      const cMesh = new THREE.Mesh(candleGeo, candleWaxMat);
      cMesh.position.set(k * 0.36, 2.50, 0);
      const fMesh = new THREE.Mesh(flameGeo, flameMat);
      fMesh.position.set(k * 0.36, 2.76, 0);
      cg.add(cMesh, fMesh);
      flameMeshes.push({ mesh: fMesh, phase: rand() * Math.PI * 2 });
    }
    scene.add(cg);
  }

  // --- 12 Slanted Volumetric Stained-Glass Caustic Light Shafts (Graceful Fresnel Cones!) ---
  const SHAFT_COUNT = 12;
  const shaftGeo = track(new THREE.CylinderGeometry(0.32, 1.38, 11.5, 16, 1, true));
  const shaftMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.5 },
      uFlux: { value: 0.2 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aPhase;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vCol;
      varying float vPhase;
      void main() {
        vUv = uv;
        vCol = aColor;
        vPhase = aPhase;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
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
      uniform float uRigGain;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vCol;
      varying float vPhase;
      void main() {
        vec3 V = normalize(vViewPos);
        float edgeFade = pow(abs(dot(normalize(vNormalV), V)), 1.65);
        float topFade = smoothstep(1.0, 0.78, vUv.y);
        float botFade = smoothstep(0.0, 0.36, vUv.y);
        float pulse = 0.75 + 0.25 * sin(uTime * 0.65 + vPhase);
        float alpha = edgeFade * topFade * botFade * (0.048 + uEnergy * 0.048 + uFlux * 0.022) * pulse * uRigGain;
        gl_FragColor = vec4(vCol * alpha * 1.45, alpha);
      }
    `,
  }));
  const shaftColors = new Float32Array(SHAFT_COUNT * 3);
  const shaftPhases = new Float32Array(SHAFT_COUNT);
  const paletteShaft = [
    [1.35, 0.32, 0.36], // Ruby
    [0.28, 0.62, 1.45], // Sapphire
    [1.45, 0.92, 0.30], // Amber Gold
    [0.24, 1.08, 0.68], // Emerald
  ];
  const shaftInst = new THREE.InstancedMesh(shaftGeo, shaftMat, SHAFT_COUNT);
  shaftInst.layers.set(REFLECTION_EXCLUDE_LAYER);
  for (let i = 0; i < SHAFT_COUNT; i++) {
    const a = (i / SHAFT_COUNT) * Math.PI * 2;
    const rx = Math.cos(a) * (ROSE_R * 0.56);
    const ry = ROSE_Y + Math.sin(a) * (ROSE_R * 0.52);
    // Start near rose window and slant down & forward onto the nave flagstones
    const pStart = new THREE.Vector3(rx, ry, ROSE_Z + 0.5);
    const pEnd = new THREE.Vector3(rx * 1.35, 0.1, ROSE_Z + 9.2);
    const mid = pStart.clone().add(pEnd).multiplyScalar(0.5);
    const dir = pEnd.clone().sub(pStart).normalize();
    _q.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    _m.compose(mid, _q, _s);
    shaftInst.setMatrixAt(i, _m);
    const c = paletteShaft[i % paletteShaft.length];
    shaftColors[i * 3] = c[0];
    shaftColors[i * 3 + 1] = c[1];
    shaftColors[i * 3 + 2] = c[2];
    shaftPhases[i] = i * 0.95;
  }
  shaftGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(shaftColors, 3));
  shaftGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(shaftPhases, 1));
  shaftInst.instanceMatrix.needsUpdate = true;
  scene.add(shaftInst);

  // --- 4,500 Drifting Cathedral Incense Dust Motes (REFLECTION_EXCLUDE_LAYER) ---
  const MOTE_COUNT = 4500;
  const moteGeo = track(new THREE.BufferGeometry());
  const mPos = new Float32Array(MOTE_COUNT * 3);
  const mSeed = new Float32Array(MOTE_COUNT * 3);
  for (let i = 0; i < MOTE_COUNT; i++) {
    mPos[i * 3] = (rand() - 0.5) * 16.0;
    mPos[i * 3 + 1] = 0.4 + rand() * 9.5;
    mPos[i * 3 + 2] = ROSE_Z + 0.8 + rand() * 11.5;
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
      uFlux: { value: 0.2 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vTint;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.25 * aSeed.y + aSeed.x) * 0.35;
        p.y = mod(p.y + uTime * 0.14 * aSeed.y, 9.6) + 0.35;
        p.z += cos(uTime * 0.22 * aSeed.y + aSeed.x) * 0.25;
        vTint = aSeed.z;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1.3 + aSeed.y * 1.4) * uPixelRatio * (10.0 / max(3.0, -mv.z)), 1.0, 4.2);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uFlux;
      varying float vTint;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float a = exp(-d * d * 4.5) * (0.28 + uFlux * 0.35);
        vec3 col = mix(vec3(1.55, 1.15, 0.55), vec3(0.55, 0.85, 1.55), vTint);
        gl_FragColor = vec4(col * a, a);
      }
    `,
  }));
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.layers.set(REFLECTION_EXCLUDE_LAYER);
  scene.add(motePoints);

  const lookTarget = new THREE.Vector3(0, 4.85, ROSE_Z);
  const godRayOrigin = { x: 0.5, y: 0.62, visibility: 1.0 };

  return {
    id: 'cathedral-rose',
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    exposure: 0.96,
    cameraConfig: { fov: 46, near: 0.2, far: 300, minDist: 14.5, maxDist: 25.5, baseDist: 18.8 },
    bloom: { strength: 0.30, radius: 0.28, threshold: 1.38 },
    getSceneMetrics: () => ({
      heroType: 'cathedral-rose-window',
      rosettePetals: SPOKE_COUNT,
      causticShafts: SHAFT_COUNT,
      incenseMotes: MOTE_COUNT,
      usesPlanarReflection: true,
      usesAtmosphereSky: true,
      usesVolumetricStrata: true,
      usesDiegeticEq: true,
    }),
    preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
      planarRefl.render(renderer, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
      const framing = computeBatch5CameraFraming(aspect, {
        heroHalfWidth: 8.8,
        heroHalfHeight: 6.8,
        vFovDeg: 46,
        minDist: 16.8,
        maxDist: 24.8,
      });

      const sub = b.subEnergy ?? 0;
      const flux = b.spectralFlux ?? 0;
      const energy = b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.22 : stageRig === 2 ? 1.14 : stageRig === 3 ? 0.84 : 1.0;

      if (audioTextures?.spectrumTex) {
        stainedGlassMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        stainedGlassMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
      }
      stainedGlassMat.uniforms.uTime.value = b.simTime;
      stainedGlassMat.uniforms.uEnergy.value = energy;
      stainedGlassMat.uniforms.uSub.value = sub;
      stainedGlassMat.uniforms.uFlux.value = flux;
      stainedGlassMat.uniforms.uCentroid.value = centroid;
      stainedGlassMat.uniforms.uRigGain.value = rigGain;

      shaftMat.uniforms.uTime.value = b.simTime;
      shaftMat.uniforms.uEnergy.value = energy;
      shaftMat.uniforms.uFlux.value = flux;
      shaftMat.uniforms.uRigGain.value = rigGain;

      moteMat.uniforms.uTime.value = b.simTime;
      moteMat.uniforms.uFlux.value = flux;
      moteMat.uniforms.uPixelRatio.value = pixelRatio || 1.0;

      roseOculusPt.intensity = (32.0 + sub * 18.0 + energy * 14.0) * rigGain;
      sapphireSideL.intensity = (16.0 + centroid * 12.0 + energy * 8.0) * rigGain;
      rubySideR.intensity = (16.0 + sub * 12.0 + energy * 8.0) * rigGain;

      for (let i = 0; i < flameMeshes.length; i++) {
        const f = flameMeshes[i];
        const flick = 0.85 + 0.22 * Math.sin(b.simTime * 8.5 + f.phase);
        f.mesh.scale.set(0.92 + 0.1 * flick, flick, 0.92 + 0.1 * flick);
      }

      naveFloorPack.uniforms.uTime.value = b.simTime;
      naveFloorPack.uniforms.uAudioEnergy.value = 0.36 + energy * 0.68;

      incenseHaze.uniforms.uTime.value = b.simTime;
      incenseHaze.uniforms.uAudioEnergy.value = 0.30 + energy * 0.65;
      incenseHaze.uniforms.uHighShimmer.value = flux;

      const camYaw = Math.sin(b.slowTime * 0.14) * 0.12 + yaw * 0.32;
      const camPitch = Math.cos(b.slowTime * 0.12) * 0.03 + pitch * 0.16;
      const dist = framing.distance;
      camera.position.set(
        Math.sin(camYaw) * dist * 0.28 + b.tremorX * 0.22,
        3.20 + camPitch * 1.1 + Math.sin(b.slowTime * 0.22) * 0.08 + b.tremorY * 0.16,
        ROSE_Z + dist
      );
      lookTarget.set(Math.sin(camYaw) * 0.3, 4.35, ROSE_Z);
      camera.lookAt(lookTarget);
      camera.updateMatrixWorld();

      sky.projectGodRayOrigin(camera, godRayOrigin);
      return {
        godRayX: 0.50 + Math.sin(camYaw) * 0.03,
        godRayY: 0.58,
        godRayStrength: (0.06 + sub * 0.05 + flux * 0.04) * rigGain,
        godRayColor: 0xffbc68,
        godRayDecay: 0.935,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// 2. HOLOGRAPHIC STAGE (`cin3d-holographic-stage`, Tier 1 Concert Stage)
// ============================================================================
export function buildHolographicStageScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const hdrFloatSupported = options.hdrFloatSupported !== false;
  const rand = mulberry32(50202);

  scene.background = new THREE.Color(0x04070e);
  scene.fog = new THREE.FogExp2(0x050912, 0.017);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Concert Lighting Rig (8600K Holographic Cyan-Sapphire vs 3000K Warm Truss Tungsten) ---
  const hemiLight = new THREE.HemisphereLight(0x5ac8ff, 0x161210, 0.88);
  scene.add(hemiLight);

  const keyCyan = new THREE.PointLight(0x28d6ff, 40.0, 26.0, 1.45);
  keyCyan.position.set(0, 4.6, 1.5);
  scene.add(keyCyan);

  const trussAmberL = new THREE.PointLight(0xff9638, 22.0, 22.0, 1.5);
  trussAmberL.position.set(-6.8, 6.2, -1.0);
  scene.add(trussAmberL);

  const trussAmberR = new THREE.PointLight(0xff9638, 22.0, 22.0, 1.5);
  trussAmberR.position.set(6.8, 6.2, -1.0);
  scene.add(trussAmberR);

  // --- Shared Module 1: Mirror-Lacquered Stage Deck (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.01,
  }));

  const deckPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'wet-stone',
    rippleIntensity: 0.04,
    reflectStrength: 0.86,
    roughnessScale: 0.14,
    distortion: 0.003,
    baseColor: new THREE.Color(0x070a12),
    fogColor: new THREE.Color(0x050912),
    fogDensity: 0.017,
    accentLightPos: new THREE.Vector3(0.0, 4.4, 0.0),
    accentLightColor: new THREE.Color(0x26d8ff),
    secondLightColor: new THREE.Color(0xff9638),
  });
  track(deckPack.material);

  const deckGeo = track(new THREE.PlaneGeometry(66, 66, 1, 1));
  deckGeo.rotateX(-Math.PI * 0.5);
  const deckMesh = new THREE.Mesh(deckGeo, deckPack.material);
  scene.add(deckMesh);

  // --- Shared Module 2: Rear Volumetric Arena Haze (`volumetric-strata.js`) ---
  const arenaHaze = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 4.6, -15.5],
    size: [34, 14, 10],
    density: 0.22,
    steps: 18,
    colorA: new THREE.Color(0x164a84),
    colorB: new THREE.Color(0x30c8ff),
  }));
  scene.add(arenaHaze.mesh);

  // --- PBR Stage Hardware Materials ---
  const carbonTrussMat = track(new THREE.MeshStandardMaterial({
    color: 0x161a24,
    roughness: 0.44,
    metalness: 0.82,
  }));
  const brushedTiMat = track(new THREE.MeshStandardMaterial({
    color: 0x3c485a,
    roughness: 0.26,
    metalness: 0.90,
  }));
  const warmBrassMat = track(new THREE.MeshStandardMaterial({
    color: 0xd09a46,
    roughness: 0.24,
    metalness: 0.92,
  }));
  const emitterGlowMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.5 },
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
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float ang = atan(p.y, p.x);
        // Sculpted dark sapphire optical projector iris with precision Fresnel emitter rings (zero white blowout!)
        vec3 base = vec3(0.025, 0.055, 0.11);
        float ring1 = smoothstep(0.032, 0.008, abs(r - 0.88));
        float ring2 = smoothstep(0.026, 0.006, abs(r - 0.62));
        float ring3 = smoothstep(0.024, 0.006, abs(r - 0.34));
        float core = exp(-r * r * 14.0) * 0.65;
        float ticks = smoothstep(0.86, 0.96, abs(cos(ang * 12.0))) * smoothstep(0.68, 0.72, r) * smoothstep(0.86, 0.82, r);
        float sweep = 0.75 + 0.25 * sin(r * 16.0 - uTime * 3.2);
        vec3 cyanRing = vec3(0.18, 0.82, 1.28);
        vec3 goldTick = vec3(1.18, 0.76, 0.28);
        vec3 col = base
          + cyanRing * (ring1 * 0.82 + ring2 * 0.68 + ring3 * 0.78 + core) * sweep * (0.72 + uEnergy * 0.45)
          + goldTick * ticks * 0.85;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const tungstenLampMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.65, 1.05, 0.42),
  }));

  // --- Tiered Hexagonal Emitter Dais (3-Part Composite Grounded Platform) ---
  const daisGroup = new THREE.Group();
  scene.add(daisGroup);
  const daisBase = new THREE.Mesh(track(new THREE.CylinderGeometry(3.85, 4.25, 0.36, 6)), carbonTrussMat);
  daisBase.position.y = 0.18;
  const daisMid = new THREE.Mesh(track(new THREE.CylinderGeometry(3.10, 3.40, 0.34, 6)), brushedTiMat);
  daisMid.position.y = 0.52;
  const daisRing = new THREE.Mesh(track(new THREE.TorusGeometry(2.65, 0.08, 12, 36)), warmBrassMat);
  daisRing.rotation.x = Math.PI * 0.5;
  daisRing.position.y = 0.72;
  const daisLensGeo = track(new THREE.CircleGeometry(2.25, 48));
  daisLensGeo.rotateX(-Math.PI * 0.5);
  const daisLens = new THREE.Mesh(daisLensGeo, emitterGlowMat);
  daisLens.position.y = 0.715;
  daisGroup.add(daisBase, daisMid, daisRing, daisLens);

  // 12 Peripheral Optical Projector Pods around Hexagonal Dais (Instanced)
  const POD_COUNT = 12;
  const podGeo = track(new THREE.CylinderGeometry(0.16, 0.22, 0.26, 12));
  const podMesh = new THREE.InstancedMesh(podGeo, brushedTiMat, POD_COUNT);
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _e = new THREE.Euler();
  for (let i = 0; i < POD_COUNT; i++) {
    const a = (i / POD_COUNT) * Math.PI * 2;
    _q.identity();
    _v.set(Math.cos(a) * 3.05, 0.76, Math.sin(a) * 3.05);
    _m.compose(_v, _q, _s);
    podMesh.setMatrixAt(i, _m);
  }
  podMesh.instanceMatrix.needsUpdate = true;
  daisGroup.add(podMesh);

  // --- Cantilevered Overhead Steel Truss Gantry & 32:9 Framing Towers ---
  const trussGroup = new THREE.Group();
  scene.add(trussGroup);
  const topChord = new THREE.Mesh(track(new THREE.BoxGeometry(16.6, 0.24, 0.52)), carbonTrussMat);
  topChord.position.set(0, 7.65, -2.2);
  const botChord = new THREE.Mesh(track(new THREE.BoxGeometry(16.6, 0.20, 0.52)), carbonTrussMat);
  botChord.position.set(0, 7.05, -2.2);
  trussGroup.add(topChord, botChord);

  for (const tx of [-7.8, 7.8, -11.8, 11.8]) {
    const tower = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 7.9, 0.42)), carbonTrussMat);
    tower.position.set(tx, 3.95, tx === -11.8 || tx === 11.8 ? -0.8 : -2.2);
    const foot = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 0.24, 1.1)), brushedTiMat);
    foot.position.set(tx, 0.12, tower.position.z);
    trussGroup.add(tower, foot);
  }

  // 10 Articulated Overhead Stage Beam Heads + Volumetric Sweeping Light Cones
  const HEAD_COUNT = 10;
  const headGeo = track(new THREE.CylinderGeometry(0.20, 0.26, 0.42, 12));
  const headMesh = new THREE.InstancedMesh(headGeo, brushedTiMat, HEAD_COUNT);
  const lampLensGeo = track(new THREE.CircleGeometry(0.19, 12));
  const lampLensMesh = new THREE.InstancedMesh(lampLensGeo, tungstenLampMat, HEAD_COUNT);
  const beamConeGeo = track(new THREE.CylinderGeometry(0.14, 1.25, 9.2, 16, 1, true));
  beamConeGeo.translate(0, -4.6, 0);
  const beamConeMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uEnergy: { value: 0.5 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewP;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vViewP = -mv.xyz;
        vNormV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewP;
      void main() {
        float edge = pow(abs(dot(normalize(vNormV), normalize(vViewP))), 1.75);
        float lenFade = smoothstep(0.0, 0.48, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        vec3 col = mix(vec3(0.24, 0.82, 1.55), vec3(1.45, 0.82, 0.35), smoothstep(0.55, 0.95, vUv.y) * 0.45);
        float a = edge * lenFade * (0.045 + uEnergy * 0.045) * uRigGain;
        gl_FragColor = vec4(col * a * 1.4, a);
      }
    `,
  }));
  const beamConeInst = new THREE.InstancedMesh(beamConeGeo, beamConeMat, HEAD_COUNT);
  beamConeInst.layers.set(REFLECTION_EXCLUDE_LAYER);
  const headPositions = [];
  for (let i = 0; i < HEAD_COUNT; i++) {
    const x = -6.8 + (i / (HEAD_COUNT - 1)) * 13.6;
    headPositions.push(x);
    _q.identity();
    _v.set(x, 6.82, -2.2);
    _m.compose(_v, _q, _s);
    headMesh.setMatrixAt(i, _m);
    _e.set(Math.PI * 0.5, 0, 0);
    _q.setFromEuler(_e);
    _v.set(x, 6.60, -2.2);
    _m.compose(_v, _q, _s);
    lampLensMesh.setMatrixAt(i, _m);
  }
  headMesh.instanceMatrix.needsUpdate = true;
  lampLensMesh.instanceMatrix.needsUpdate = true;
  trussGroup.add(headMesh, lampLensMesh, beamConeInst);

  // --- Curved 32-Column Diegetic Stage Cyclorama Light-Wall (`uAudioSpectrumTex`) ---
  const wallMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uAudioSpectrumTex: { value: library.noiseLut },
      uSpectrumHead: { value: 0.0 },
      uEnergy: { value: 0.5 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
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
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec2 vUv;
      void main() {
        float cols = 32.0;
        float rows = 14.0;
        float colIdx = floor(vUv.x * cols);
        vec2 cellUv = fract(vec2(vUv.x * cols, vUv.y * rows));
        float symX = abs((colIdx + 0.5) / cols - 0.5) * 2.0;
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(symX * 0.82 + 0.04, 0.02, 0.96), fract(uSpectrumHead))).r;
        float barH = clamp(0.14 + spec * 0.82 + uEnergy * 0.14, 0.08, 0.96);

        float lit = step(vUv.y, barH);
        float border = smoothstep(0.08, 0.18, cellUv.x) * smoothstep(0.08, 0.18, 1.0 - cellUv.x)
                     * smoothstep(0.10, 0.22, cellUv.y) * smoothstep(0.10, 0.22, 1.0 - cellUv.y);
        // Deep architectural midnight-indigo EQ backdrop with crisp warm-amber peak cells so foreground hologram pops cleanly
        float centerDim = mix(0.42, 1.0, smoothstep(0.18, 0.65, symX));
        vec3 baseCol = mix(vec3(0.06, 0.28, 0.76), vec3(0.95, 0.52, 0.18), smoothstep(0.58, 0.94, vUv.y));
        baseCol = mix(baseCol, vec3(0.18, 0.58, 0.88), clamp((uCentroid - 0.45) * 0.5, 0.0, 0.35));
        vec3 dimBack = vec3(0.012, 0.020, 0.036);
        vec3 col = mix(dimBack, baseCol * (0.44 + uEnergy * 0.30) * centerDim * uRigGain, lit) * border;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const wallGeo = track(new THREE.CylinderGeometry(11.8, 11.8, 5.4, 48, 1, true, Math.PI * 0.74, Math.PI * 0.52));
  wallGeo.scale(-1, 1, 1);
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.position.set(0, 3.1, 3.6);
  scene.add(wallMesh);

  // --- Central Multi-Shell Fresnel Volumetric Holographic Sculpture ---
  const HOLO_Y = 3.65;
  const holoGroup = new THREE.Group();
  holoGroup.position.set(0, HOLO_Y, 0);
  scene.add(holoGroup);

  const holoMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uSub: { value: 0.35 },
      uFlux: { value: 0.2 },
      uEnergy: { value: 0.5 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uSub;
      uniform float uFlux;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying float vDisp;
      varying vec3 vLocal;
      void main() {
        vec3 n = normalize(position);
        float th = atan(n.z, n.x);
        float ph = acos(clamp(n.y, -1.0, 1.0));
        float y32 = sin(ph) * sin(ph) * cos(ph) * cos(3.0 * th - uTime * 1.15);
        float stand = cos(ph * 6.0 - uTime * 1.8) * sin(th * 4.0 + uTime * 0.65) * 0.28;
        float disp = (0.18 + uSub * 0.34 + uFlux * 0.14) * (y32 * 0.85 + stand);
        vec3 pos = position + n * disp;
        vDisp = disp;
        vLocal = pos;
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying float vDisp;
      varying vec3 vLocal;
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = abs(dot(normalize(vNormalW), V));
        float fresnel = 0.10 + 0.90 * pow(1.0 - ndv, 2.75);
        // Coherent holographic horizontal scanlines
        float scan = 0.65 + 0.35 * sin(vLocal.y * 36.0 - uTime * 4.2);
        float latLine = smoothstep(0.92, 0.99, abs(sin(vLocal.y * 12.0)));
        vec3 colCyan = vec3(0.18, 0.96, 1.65);
        vec3 colGold = vec3(1.55, 0.96, 0.38);
        vec3 col = mix(colCyan, colGold, clamp(vDisp * 1.6 + 0.22, 0.0, 0.55));
        col = mix(col, vec3(0.65, 1.45, 1.85), clamp((uCentroid - 0.45) * 0.7, 0.0, 0.45));
        float a = clamp((fresnel * 0.76 + latLine * 0.32) * scan * (0.68 + uEnergy * 0.48), 0.0, 0.95);
        gl_FragColor = vec4(col * a * 1.35 * uRigGain, a);
      }
    `,
  }));
  const holoCoreMesh = new THREE.Mesh(track(new THREE.SphereGeometry(1.72, 64, 42)), holoMat);
  holoGroup.add(holoCoreMesh);

  // Nested Counter-Rotating Geodesic Lattice & Gimbal Calibration Rings
  const icoWireGeo = track(new THREE.EdgesGeometry(track(new THREE.IcosahedronGeometry(2.12, 1))));
  const icoWireMat = track(new THREE.LineBasicMaterial({
    color: new THREE.Color(0.55, 1.55, 1.95),
    transparent: true,
    opacity: 0.68,
  }));
  const icoWire = new THREE.LineSegments(icoWireGeo, icoWireMat);
  const gimbalA = new THREE.Mesh(track(new THREE.TorusGeometry(2.42, 0.035, 10, 64)), warmBrassMat);
  const gimbalB = new THREE.Mesh(track(new THREE.TorusGeometry(2.64, 0.028, 10, 64)), brushedTiMat);
  gimbalB.rotation.x = Math.PI * 0.35;
  holoGroup.add(icoWire, gimbalA, gimbalB);

  // 16,000 Coherent Holographic Light-Field Voxels (REFLECTION_EXCLUDE_LAYER)
  const VOXEL_COUNT = 16000;
  const voxGeo = track(new THREE.BufferGeometry());
  const vPos = new Float32Array(VOXEL_COUNT * 3);
  const vSeed = new Float32Array(VOXEL_COUNT * 3);
  for (let i = 0; i < VOXEL_COUNT; i++) {
    const u = rand() * 2 - 1;
    const th = rand() * Math.PI * 2;
    const r = 1.45 + Math.pow(rand(), 0.7) * 2.45;
    const sq = Math.sqrt(Math.max(0, 1 - u * u));
    vPos[i * 3] = sq * Math.cos(th) * r;
    vPos[i * 3 + 1] = u * r * 0.85;
    vPos[i * 3 + 2] = sq * Math.sin(th) * r;
    vSeed[i * 3] = rand() * Math.PI * 2;
    vSeed[i * 3 + 1] = 0.4 + rand() * 0.9;
    vSeed[i * 3 + 2] = rand();
  }
  voxGeo.setAttribute('position', new THREE.BufferAttribute(vPos, 3));
  voxGeo.setAttribute('aSeed', new THREE.BufferAttribute(vSeed, 3));
  const voxMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uFlux: { value: 0.2 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vMix;
      void main() {
        float ang = uTime * 0.18 * aSeed.y;
        float ca = cos(ang), sa = sin(ang);
        vec3 p = position;
        p.xz = mat2(ca, -sa, sa, ca) * p.xz;
        p.y += sin(uTime * 0.8 + aSeed.x) * 0.12;
        vMix = aSeed.z;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1.1 + aSeed.y * 1.1) * uPixelRatio * (10.0 / max(3.0, -mv.z)), 1.0, 3.6);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uFlux;
      varying float vMix;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float a = exp(-d * d * 4.2) * (0.24 + uFlux * 0.34);
        vec3 col = mix(vec3(0.28, 1.18, 1.75), vec3(1.65, 1.05, 0.42), smoothstep(0.76, 0.98, vMix));
        gl_FragColor = vec4(col * a, a);
      }
    `,
  }));
  const voxPoints = new THREE.Points(voxGeo, voxMat);
  voxPoints.layers.set(REFLECTION_EXCLUDE_LAYER);
  holoGroup.add(voxPoints);

  // --- Shared Module 3: Foreground-Right Holographic Stage Telemetry CRT (P31, 4:3 Safe!) ---
  const crtBeam = options.renderer
    ? track(new CrtBeamEngine(options.renderer, {
        phosphor: 'P31',
        traceMode: TRACE_MODES.DUAL_TRACE,
        fboSize: 512,
        segments: 256,
        gain: 1.15,
      }))
    : null;

  const crtHousingMat = track(new THREE.MeshStandardMaterial({
    color: 0x151922,
    roughness: 0.64,
    metalness: 0.24,
  }));
  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(3.85, 1.42, 1.65);
  consoleGroup.rotation.y = -0.36;
  consoleGroup.scale.setScalar(0.84);
  scene.add(consoleGroup);
  const standPedestal = new THREE.Mesh(track(new THREE.BoxGeometry(1.75, 1.05, 0.82)), carbonTrussMat);
  standPedestal.position.set(0, -1.24, -0.04);
  const chassis = new THREE.Mesh(track(new THREE.BoxGeometry(2.35, 1.52, 1.12)), crtHousingMat);
  const bezel = new THREE.Mesh(track(new THREE.BoxGeometry(2.10, 1.24, 0.12)), warmBrassMat);
  bezel.position.set(0, 0.04, 0.54);
  const crtScreenMat = track(new THREE.MeshBasicMaterial({
    map: crtBeam ? crtBeam.texture : library.cloudSpriteA,
    color: new THREE.Color(1.18, 1.32, 1.24),
  }));
  const crtScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(1.92, 1.06)), crtScreenMat);
  crtScreen.position.set(0, 0.04, 0.61);
  consoleGroup.add(standPedestal, chassis, bezel, crtScreen);

  const lookTarget = new THREE.Vector3(0.22, 3.45, -0.8);

  return {
    id: 'holographic-stage',
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    exposure: 0.96,
    cameraConfig: { fov: 45, near: 0.2, far: 280, minDist: 11.2, maxDist: 19.8, baseDist: 13.8 },
    bloom: { strength: 0.32, radius: 0.28, threshold: 1.44 },
    getBeamTexture: () => (crtBeam ? crtBeam.texture : null),
    getSceneMetrics: () => ({
      heroType: 'holographic-concert-stage',
      trussBeamHeads: HEAD_COUNT,
      lightFieldVoxels: VOXEL_COUNT,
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
          flux: ballistics?.spectralFlux ?? 0.12,
          idleBlend: ballistics?.idleBlend ?? 0.0,
          decayMul: phosphorDecayMul,
          sweepPhase: time,
        });
        crtScreenMat.map = crtBeam.texture;
      }
      planarRefl.render(renderer, scene, cam, deckMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
      const framing = computeBatch5CameraFraming(aspect, {
        heroHalfWidth: 8.2,
        heroHalfHeight: 4.9,
        vFovDeg: 45,
        minDist: 12.2,
        maxDist: 20.2,
      });

      const sub = b.subEnergy ?? 0;
      const flux = b.spectralFlux ?? 0;
      const energy = b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.14 : stageRig === 3 ? 0.84 : 1.0;

      if (audioTextures?.spectrumTex) {
        wallMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        wallMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
      }
      wallMat.uniforms.uEnergy.value = energy;
      wallMat.uniforms.uCentroid.value = centroid;
      wallMat.uniforms.uRigGain.value = rigGain;

      emitterGlowMat.uniforms.uTime.value = b.simTime;
      emitterGlowMat.uniforms.uEnergy.value = energy;

      holoMat.uniforms.uTime.value = b.simTime;
      holoMat.uniforms.uSub.value = sub;
      holoMat.uniforms.uFlux.value = flux;
      holoMat.uniforms.uEnergy.value = energy;
      holoMat.uniforms.uCentroid.value = centroid;
      holoMat.uniforms.uRigGain.value = rigGain;

      beamConeMat.uniforms.uEnergy.value = energy;
      beamConeMat.uniforms.uCentroid.value = centroid;
      beamConeMat.uniforms.uRigGain.value = rigGain;

      voxMat.uniforms.uTime.value = b.simTime;
      voxMat.uniforms.uFlux.value = flux;
      voxMat.uniforms.uPixelRatio.value = pixelRatio || 1.0;

      // Animate sweeping overhead beam cones (zero GC!)
      for (let i = 0; i < HEAD_COUNT; i++) {
        const hx = headPositions[i];
        const aimAngle = -hx * 0.06 + Math.sin(b.slowTime * 0.55 + i * 0.72) * 0.22;
        const tiltZ = Math.cos(b.slowTime * 0.42 + i * 0.65) * 0.14;
        _e.set(tiltZ, 0, aimAngle);
        _q.setFromEuler(_e);
        _v.set(hx, 6.62, -2.2);
        _m.compose(_v, _q, _s);
        beamConeInst.setMatrixAt(i, _m);
      }
      beamConeInst.instanceMatrix.needsUpdate = true;

      holoGroup.position.y = HOLO_Y + Math.sin(b.slowTime * 0.9) * 0.16 + sub * 0.18;
      icoWire.rotation.y = b.slowTime * 0.32;
      icoWire.rotation.x = Math.sin(b.slowTime * 0.24) * 0.28;
      gimbalA.rotation.x = b.slowTime * 0.28;
      gimbalA.rotation.y = b.slowTime * 0.18;
      gimbalB.rotation.z = -b.slowTime * 0.24;

      keyCyan.intensity = (36.0 + sub * 20.0 + flux * 14.0) * rigGain;
      trussAmberL.intensity = (18.0 + energy * 12.0) * rigGain;
      trussAmberR.intensity = (18.0 + energy * 12.0) * rigGain;

      deckPack.uniforms.uTime.value = b.simTime;
      deckPack.uniforms.uAudioEnergy.value = 0.40 + energy * 0.70;
      arenaHaze.uniforms.uTime.value = b.simTime;
      arenaHaze.uniforms.uAudioEnergy.value = 0.32 + energy * 0.65;
      arenaHaze.uniforms.uHighShimmer.value = flux;

      const camYaw = Math.sin(b.slowTime * 0.15) * 0.18 + yaw * 0.34;
      const camPitch = Math.cos(b.slowTime * 0.12) * 0.03 + pitch * 0.16;
      const dist = framing.distance;
      camera.position.set(
        Math.sin(camYaw) * dist * 0.56 + b.tremorX * 0.25,
        3.55 + camPitch * 1.3 + Math.sin(b.slowTime * 0.26) * 0.10 + b.tremorY * 0.20,
        dist - 1.2
      );
      lookTarget.set(Math.sin(camYaw) * 0.4 + 0.18, 3.45, -1.0);
      camera.lookAt(lookTarget);
      camera.updateMatrixWorld();

      return {
        godRayX: 0.50,
        godRayY: 0.56,
        godRayStrength: (0.06 + flux * 0.08 + sub * 0.05) * rigGain,
        godRayColor: 0x5ad8ff,
        godRayDecay: 0.93,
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
  const medallionOuter = new THREE.Mesh(track(new THREE.RingGeometry(4.15, 4.38, 64)), satinBrassMat);
  medallionOuter.rotation.x = -Math.PI * 0.5;
  medallionOuter.position.y = 0.018;
  const medallionInner = new THREE.Mesh(track(new THREE.RingGeometry(2.15, 2.28, 48)), satinBrassMat);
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
  const colRingInst = new THREE.InstancedMesh(colRingGeo, satinBrassMat, colPositions.length);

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
// 5. NEON TUBING GALLERY (`cin3d-neon-gallery`, Tier 2 Light Installation)
// ============================================================================
export function buildNeonGalleryScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x06080d);
  scene.fog = new THREE.FogExp2(0x07090f, 0.019);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Minimalist Dan Flavin / James Turrell Gallery Lighting Rig ---
  const hemiLight = new THREE.HemisphereLight(0x5288d0, 0x1e1410, 0.78);
  scene.add(hemiLight);

  const coralBayL = new THREE.PointLight(0xff3848, 18.0, 22.0, 1.5);
  coralBayL.position.set(-4.2, 3.6, -2.5);
  scene.add(coralBayL);

  const argonBayR = new THREE.PointLight(0x2088ff, 18.0, 22.0, 1.5);
  argonBayR.position.set(4.2, 3.6, -5.5);
  scene.add(argonBayR);

  const turrellEndPt = new THREE.PointLight(0x6448ff, 14.0, 22.0, 1.45);
  turrellEndPt.position.set(0, 3.8, -16.8);
  scene.add(turrellEndPt);

  // --- Shared Module 1: Satin-Sealed Poured Concrete Gallery Floor (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.01,
  }));

  const concreteFloorPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'wet-stone',
    rippleIntensity: 0.06,
    reflectStrength: 0.58,
    roughnessScale: 0.28,
    distortion: 0.009,
    baseColor: new THREE.Color(0x0b0d14),
    fogColor: new THREE.Color(0x06080e),
    fogDensity: 0.020,
    accentLightPos: new THREE.Vector3(-4.2, 3.6, -3.0),
    accentLightColor: new THREE.Color(0xff3848),
    secondLightColor: new THREE.Color(0x2088ff),
  });
  track(concreteFloorPack.material);

  const floorGeo = track(new THREE.PlaneGeometry(66, 76, 1, 1));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMesh = new THREE.Mesh(floorGeo, concreteFloorPack.material);
  floorMesh.position.z = -12;
  scene.add(floorMesh);

  // --- Shared Module 2: Gallery Atmospheric Haze (`volumetric-strata.js`, behind end-wall aperture) ---
  const galleryMist = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 3.8, -21.5],
    size: [26, 11, 8],
    density: 0.18,
    steps: 16,
    colorA: new THREE.Color(0x204894),
    colorB: new THREE.Color(0xd85832),
  }));
  scene.add(galleryMist.mesh);

  // --- Board-Formed Architectural Concrete & Machined Hardware Materials ---
  const concreteMat = track(new THREE.MeshStandardMaterial({
    color: 0x262a34,
    roughness: 0.80,
    metalness: 0.05,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughnessMap: library.basalt.roughnessMap,
  }));
  const brushedAluMat = track(new THREE.MeshStandardMaterial({
    color: 0x8a94a4,
    roughness: 0.24,
    metalness: 0.92,
  }));
  const benchSlateMat = track(new THREE.MeshStandardMaterial({
    color: 0x151820,
    roughness: 0.42,
    metalness: 0.18,
  }));

  // --- 6 Rhythmic Board-Formed Concrete Portal Bays Receding Along -Z ---
  const BAY_COUNT = 6;
  const BAY_W = 10.6;
  const BAY_H = 6.8;
  const pierGeo = track(new THREE.BoxGeometry(0.92, BAY_H, 1.35));
  const lintelGeo = track(new THREE.BoxGeometry(BAY_W + 1.84, 0.95, 1.35));
  const leftPiers = new THREE.InstancedMesh(pierGeo, concreteMat, BAY_COUNT);
  const rightPiers = new THREE.InstancedMesh(pierGeo, concreteMat, BAY_COUNT);
  const lintels = new THREE.InstancedMesh(lintelGeo, concreteMat, BAY_COUNT);

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _e = new THREE.Euler();

  for (let i = 0; i < BAY_COUNT; i++) {
    const bz = 1.8 - i * 3.55;
    _q.identity();
    _s.set(1, 1, 1);
    _v.set(-BAY_W * 0.5 - 0.46, BAY_H * 0.5, bz);
    _m.compose(_v, _q, _s);
    leftPiers.setMatrixAt(i, _m);

    _v.set(BAY_W * 0.5 + 0.46, BAY_H * 0.5, bz);
    _m.compose(_v, _q, _s);
    rightPiers.setMatrixAt(i, _m);

    _v.set(0, BAY_H + 0.47, bz);
    _m.compose(_v, _q, _s);
    lintels.setMatrixAt(i, _m);
  }
  leftPiers.instanceMatrix.needsUpdate = true;
  rightPiers.instanceMatrix.needsUpdate = true;
  lintels.instanceMatrix.needsUpdate = true;
  scene.add(leftPiers, rightPiers, lintels);

  // Minimalist Museum Benches Flanking 32:9 Wings
  for (const bx of [-7.8, 7.8]) {
    const bTop = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 0.14, 0.85)), benchSlateMat);
    bTop.position.set(bx, 0.54, 1.2);
    const bLegA = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.48, 0.72)), brushedAluMat);
    bLegA.position.set(bx - 1.0, 0.24, 1.2);
    const bLegB = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.48, 0.72)), brushedAluMat);
    bLegB.position.set(bx + 1.0, 0.24, 1.2);
    scene.add(bTop, bLegA, bLegB);
  }

  // Far End-Wall with Recessed Backlit Turrell Light Aperture
  const endWallShape = new THREE.Shape();
  endWallShape.moveTo(-12, 0);
  endWallShape.lineTo(12, 0);
  endWallShape.lineTo(12, 8.5);
  endWallShape.lineTo(-12, 8.5);
  endWallShape.closePath();
  const apertureHole = new THREE.Path();
  apertureHole.moveTo(-3.4, 1.65);
  apertureHole.lineTo(3.4, 1.65);
  apertureHole.lineTo(3.4, 5.45);
  apertureHole.lineTo(-3.4, 5.45);
  apertureHole.closePath();
  endWallShape.holes.push(apertureHole);
  const endWallGeo = track(new THREE.ExtrudeGeometry(endWallShape, { depth: 0.75, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2 }));
  const endWall = new THREE.Mesh(endWallGeo, concreteMat);
  endWall.position.set(0, 0, -18.8);
  scene.add(endWall);

  const turrellMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.5 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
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
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float rim = smoothstep(1.05, 0.20, max(abs(p.x), abs(p.y)));
        vec3 colA = vec3(0.08, 0.24, 0.78);
        vec3 colB = vec3(0.76, 0.12, 0.26);
        float blend = clamp(vUv.y * 0.85 + sin(uTime * 0.35) * 0.12 + (uCentroid - 0.45) * 0.4, 0.0, 1.0);
        vec3 col = mix(colB, colA, blend) * (0.28 + rim * 0.44 + uEnergy * 0.22) * uRigGain;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const turrellPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(7.2, 4.1)), turrellMat);
  turrellPlane.position.set(0, 3.55, -19.25);
  scene.add(turrellPlane);

  // --- 28 Sculpted 3D Noble-Gas Discharge Tubes (Linear Bars + Corner Angles + Central Neon Arch!) ---
  const tubeMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.5 },
      uFlux: { value: 0.2 },
      uRigGain: { value: 1.0 },
      uAudioSpectrumTex: { value: library.noiseLut },
      uSpectrumHead: { value: 0.0 },
    },
    vertexShader: `
      attribute vec3 aGasColor;
      attribute vec3 aTubeInfo; // x: bandNorm, y: tubeIdx, z: unused
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewP;
      varying vec3 vGasCol;
      varying vec3 vInfo;
      void main() {
        vUv = uv;
        vGasCol = aGasColor;
        vInfo = aTubeInfo;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vViewP = -mv.xyz;
        vNormV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uFlux;
      uniform float uRigGain;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uSpectrumHead;
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewP;
      varying vec3 vGasCol;
      varying vec3 vInfo;
      void main() {
        vec3 N = normalize(vNormV);
        vec3 V = normalize(vViewP);
        float ndv = abs(dot(N, V));

        // Authentic cathode dark-space falloff at both glass ends (vUv.y near 0 and 1)
        float cathode = smoothstep(0.0, 0.08, vUv.y) * smoothstep(0.0, 0.08, 1.0 - vUv.y);
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vInfo.x, 0.02, 0.96), fract(uSpectrumHead))).r;
        float ionWave = 1.0 + (0.04 + spec * 0.10) * sin(vUv.y * 14.0 - uTime * 5.0 + vInfo.y * 1.7);

        // Authentic noble-gas glass tube chroma: deeply saturated outer plasma sheath + narrow warm-tinted discharge core (zero whiteout!)
        float core = pow(ndv, 3.6);
        vec3 gasCore = vGasCol * (0.85 + 0.55 * core) + vec3(0.32, 0.30, 0.36) * core * 0.55;
        float lum = cathode * clamp(0.58 + spec * 0.52 + uEnergy * 0.18 + uFlux * 0.12, 0.0, 1.38) * ionWave * uRigGain;
        gl_FragColor = vec4(gasCore * lum, 1.0);
      }
    `,
  }));

  // 24 Instanced Straight Architectural Neon & Argon Tubes (left/right vertical bay pairs + ceiling crossbars + diagonals)
  const LINEAR_TUBE_COUNT = 24;
  const tubeGeo = track(new THREE.CylinderGeometry(0.068, 0.068, 1.0, 14, 1, false));
  const capEndGeo = track(new THREE.CylinderGeometry(0.092, 0.092, 0.14, 12));
  const aGasColor = new Float32Array(LINEAR_TUBE_COUNT * 3);
  const aTubeInfo = new Float32Array(LINEAR_TUBE_COUNT * 3);

  const tubeInst = new THREE.InstancedMesh(tubeGeo, tubeMat, LINEAR_TUBE_COUNT);
  const capInst = new THREE.InstancedMesh(capEndGeo, brushedAluMat, LINEAR_TUBE_COUNT * 2);

  // Saturated Noble-Gas Emission Palette (calibrated for ACES so every gas keeps true museum chroma!)
  const GAS_NEON = [1.58, 0.16, 0.22];    // He-Ne 640nm Crimson-Vermilion
  const GAS_ARGON = [0.12, 0.56, 1.65];   // Ar-Hg 436nm Electric Cobalt
  const GAS_KRYPTON = [1.48, 0.78, 0.16]; // Kr 587nm Warm Amber-Gold
  const GAS_XENON = [0.96, 0.22, 1.58];   // Xe Ultraviolet-Magenta

  let tIdx = 0;
  const placeLinearTube = (pA, pB, gasRgb, bandNorm) => {
    const mid = pA.clone().add(pB).multiplyScalar(0.5);
    const diff = pB.clone().sub(pA);
    const len = diff.length();
    const dir = diff.clone().normalize();
    _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    _s.set(1, len, 1);
    _m.compose(mid, _q, _s);
    tubeInst.setMatrixAt(tIdx, _m);

    // Electrode end-caps at both tube terminals
    _s.set(1, 1, 1);
    _m.compose(pA, _q, _s);
    capInst.setMatrixAt(tIdx * 2, _m);
    _m.compose(pB, _q, _s);
    capInst.setMatrixAt(tIdx * 2 + 1, _m);

    aGasColor.set(gasRgb, tIdx * 3);
    aTubeInfo.set([bandNorm, tIdx, 0], tIdx * 3);
    tIdx++;
  };

  for (let i = 0; i < BAY_COUNT; i++) {
    const bz = 1.8 - i * 3.55 + 0.74;
    const bn = i / (BAY_COUNT - 1);
    // Left vertical Neon Coral-Amber tube
    placeLinearTube(
      new THREE.Vector3(-BAY_W * 0.5 + 0.12, 0.65, bz),
      new THREE.Vector3(-BAY_W * 0.5 + 0.12, BAY_H - 0.55, bz),
      i % 2 === 0 ? GAS_NEON : GAS_KRYPTON,
      0.06 + bn * 0.38
    );
    // Right vertical Argon-Cobalt tube
    placeLinearTube(
      new THREE.Vector3(BAY_W * 0.5 - 0.12, 0.65, bz),
      new THREE.Vector3(BAY_W * 0.5 - 0.12, BAY_H - 0.55, bz),
      i % 2 === 0 ? GAS_ARGON : GAS_XENON,
      0.52 + bn * 0.40
    );
    // Overhead horizontal ceiling crossbar tube
    placeLinearTube(
      new THREE.Vector3(-BAY_W * 0.44, BAY_H - 0.12, bz),
      new THREE.Vector3(BAY_W * 0.44, BAY_H - 0.12, bz),
      i % 3 === 0 ? GAS_KRYPTON : i % 3 === 1 ? GAS_ARGON : GAS_NEON,
      0.24 + bn * 0.52
    );
    // Angled Flavin corner accent bar alternating left/right
    const side = i % 2 === 0 ? -1 : 1;
    placeLinearTube(
      new THREE.Vector3(side * (BAY_W * 0.5 - 0.15), 1.2, bz - 0.95),
      new THREE.Vector3(side * (BAY_W * 0.34), 4.6, bz - 0.95),
      side < 0 ? GAS_NEON : GAS_ARGON,
      0.14 + bn * 0.72
    );
  }
  tubeGeo.setAttribute('aGasColor', new THREE.InstancedBufferAttribute(aGasColor, 3));
  tubeGeo.setAttribute('aTubeInfo', new THREE.InstancedBufferAttribute(aTubeInfo, 3));
  tubeInst.instanceMatrix.needsUpdate = true;
  capInst.instanceMatrix.needsUpdate = true;
  scene.add(tubeInst, capInst);

  // 4 Bent Sculptural Glass Neon Arches Suspended Along Corridor Axis (Total = 28 Tubes!)
  const archTubeMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.5 },
      uSub: { value: 0.35 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewP;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewP = -mv.xyz;
        vNormV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uSub;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewP;
      void main() {
        float ndv = abs(dot(normalize(vNormV), normalize(vViewP)));
        float cathode = smoothstep(0.0, 0.06, vUv.x) * smoothstep(0.0, 0.06, 1.0 - vUv.x);
        vec3 colWarm = vec3(1.58, 0.18, 0.24);
        vec3 colCool = vec3(0.14, 0.58, 1.66);
        vec3 gas = mix(colWarm, colCool, clamp(vUv.x + (uCentroid - 0.45) * 0.35, 0.0, 1.0));
        float core = pow(ndv, 3.6);
        vec3 col = gas * (0.85 + 0.52 * core) + vec3(0.30, 0.28, 0.34) * core * 0.50;
        float lum = cathode * clamp(0.68 + uEnergy * 0.40 + uSub * 0.24, 0.0, 1.35) * uRigGain;
        gl_FragColor = vec4(col * lum, 1.0);
      }
    `,
  }));
  const archZs = [-1.6, -5.2, -8.8, -12.4];
  for (let i = 0; i < archZs.length; i++) {
    const r = 2.65 - i * 0.14;
    const archGeo = track(new THREE.TorusGeometry(r, 0.068, 12, 48, Math.PI));
    const archM = new THREE.Mesh(archGeo, archTubeMat);
    archM.position.set(0, 2.35, archZs[i]);
    scene.add(archM);
  }

  // --- Shared Module 3: Elevated Lower-Right Gallery Power-Monitor CRT (P7 Amber-Blue, 4:3..32:9 Uncropped!) ---
  const crtBeam = options.renderer
    ? track(new CrtBeamEngine(options.renderer, {
        phosphor: 'P7',
        traceMode: TRACE_MODES.DUAL_TRACE,
        fboSize: 512,
        segments: 256,
        gain: 1.15,
      }))
    : null;

  const crtCabinetMat = track(new THREE.MeshStandardMaterial({
    color: 0x161922,
    roughness: 0.64,
    metalness: 0.26,
  }));
  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(3.25, 1.56, 2.15);
  consoleGroup.rotation.y = -0.34;
  consoleGroup.scale.setScalar(0.80);
  scene.add(consoleGroup);
  const crtPlinth = new THREE.Mesh(track(new THREE.BoxGeometry(1.65, 1.24, 0.78)), concreteMat);
  crtPlinth.position.set(0, -1.34, -0.04);
  const chassis = new THREE.Mesh(track(new THREE.BoxGeometry(2.25, 1.46, 1.08)), crtCabinetMat);
  const bezel = new THREE.Mesh(track(new THREE.BoxGeometry(2.02, 1.20, 0.12)), brushedAluMat);
  bezel.position.set(0, 0.04, 0.52);
  const crtScreenMat = track(new THREE.MeshBasicMaterial({
    map: crtBeam ? crtBeam.texture : library.cloudSpriteA,
    color: new THREE.Color(1.24, 1.22, 1.28),
  }));
  const crtScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(1.86, 1.02)), crtScreenMat);
  crtScreen.position.set(0, 0.04, 0.59);
  consoleGroup.add(crtPlinth, chassis, bezel, crtScreen);

  const lookTarget = new THREE.Vector3(0.18, 3.35, -15.5);

  return {
    id: 'neon-gallery',
    scaleTier: SCALE_TIERS.TIER_2_FLUID,
    exposure: 0.96,
    cameraConfig: { fov: 46, near: 0.2, far: 260, minDist: 8.6, maxDist: 16.2, baseDist: 10.6 },
    bloom: { strength: 0.26, radius: 0.30, threshold: 1.32 },
    getBeamTexture: () => (crtBeam ? crtBeam.texture : null),
    getSceneMetrics: () => ({
      heroType: 'neon-tubing-gallery',
      concreteBays: BAY_COUNT,
      gasDischargeTubes: LINEAR_TUBE_COUNT + archZs.length,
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
          flux: ballistics?.spectralFlux ?? 0.12,
          idleBlend: ballistics?.idleBlend ?? 0.0,
          decayMul: phosphorDecayMul,
          sweepPhase: time,
        });
        crtScreenMat.map = crtBeam.texture;
      }
      planarRefl.render(renderer, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, audioTextures, stageRig = 0 }) {
      const framing = computeBatch5CameraFraming(aspect, {
        heroHalfWidth: 6.4,
        heroHalfHeight: 4.3,
        vFovDeg: 46,
        minDist: 9.2,
        maxDist: 15.2,
      });

      const sub = b.subEnergy ?? 0;
      const flux = b.spectralFlux ?? 0;
      const energy = b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.22 : stageRig === 2 ? 1.14 : stageRig === 3 ? 0.84 : 1.0;

      if (audioTextures?.spectrumTex) {
        tubeMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        tubeMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
      }
      tubeMat.uniforms.uTime.value = b.simTime;
      tubeMat.uniforms.uEnergy.value = energy;
      tubeMat.uniforms.uFlux.value = flux;
      tubeMat.uniforms.uRigGain.value = rigGain;

      archTubeMat.uniforms.uTime.value = b.simTime;
      archTubeMat.uniforms.uEnergy.value = energy;
      archTubeMat.uniforms.uSub.value = sub;
      archTubeMat.uniforms.uCentroid.value = centroid;
      archTubeMat.uniforms.uRigGain.value = rigGain;

      turrellMat.uniforms.uTime.value = b.simTime;
      turrellMat.uniforms.uEnergy.value = energy;
      turrellMat.uniforms.uCentroid.value = centroid;
      turrellMat.uniforms.uRigGain.value = rigGain;

      coralBayL.intensity = (16.0 + sub * 10.0 + energy * 7.0) * rigGain;
      argonBayR.intensity = (16.0 + flux * 10.0 + energy * 7.0) * rigGain;
      turrellEndPt.intensity = (13.0 + energy * 8.0) * rigGain;

      concreteFloorPack.uniforms.uTime.value = b.simTime;
      concreteFloorPack.uniforms.uAudioEnergy.value = 0.36 + energy * 0.65;

      galleryMist.uniforms.uTime.value = b.simTime;
      galleryMist.uniforms.uAudioEnergy.value = 0.24 + energy * 0.45;
      galleryMist.uniforms.uHighShimmer.value = flux;

      const camYaw = Math.sin(b.slowTime * 0.14) * 0.12 + yaw * 0.26;
      const camPitch = Math.cos(b.slowTime * 0.12) * 0.03 + pitch * 0.14;
      camera.position.set(
        Math.sin(camYaw) * 1.85 + b.tremorX * 0.18,
        3.25 + camPitch * 1.1 + Math.sin(b.slowTime * 0.22) * 0.10 + b.tremorY * 0.16,
        framing.distance - 0.6
      );
      lookTarget.set(Math.sin(camYaw) * -1.2 + 0.16, 3.35, -16.5);
      camera.lookAt(lookTarget);
      camera.updateMatrixWorld();

      return {
        godRayX: 0.50,
        godRayY: 0.52,
        godRayStrength: (0.025 + flux * 0.03 + sub * 0.02) * rigGain,
        godRayColor: 0x7ab4ff,
        godRayDecay: 0.92,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}
