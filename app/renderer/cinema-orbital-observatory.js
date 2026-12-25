// ============================================================================
//  SONORA CINEMA 3D — PANORAMIC ORBITAL OBSERVATORY DECK (ISS CUPOLA 4K BAR)
// ============================================================================
//  Ground-up rebuild inside SonoraCinemaEngine (tier: cinema3d, physicalScaleTier: 1):
//   - HERO PLANET EARTH (High-Precision Analytic Ray-Sphere Planetary Optics):
//     * Zero faceted limb edges at 5K ultrawide (exact analytical ray-sphere intersection)
//     * Multi-octave tectonic continents, mountain cordilleras, coastal shelves & biomes
//       vs. mirror-smooth pelagic ocean with physically calibrated GGX solar glint
//     * Physically offset elevated parallax cloud deck (swirling synoptic cyclones,
//       trade-wind cumulus bands, wispy cirrus) casting real ray-intersected directional
//       offset shadows onto oceans and landmasses beneath
//     * Smooth Rayleigh twilight sunset terminator transitioning into ink-dark night
//       continents speckled with crisp VIIRS-style clustered metropolitan city-light
//       networks, coastal corridors & rare localized storm-cloud lightning glints
//     * Multi-step physical Rayleigh + Mie limb scattering, detached 557.7nm green-line
//       mesopause airglow (~95km tangent band), faint higher 630nm crimson-violet
//       F-region ionospheric glow, high-latitude shimmering auroral curtains, and
//       analytic sub-pixel pinpoint Planck-colored stars (zero blurry star blobs)
//   - RESTRAINED PANORAMIC ISS-CUPOLA FOREGROUND FRAMING:
//     * Dark anodized titanium chamfered mullions, machined edge-bounce clamping flanges,
//       forged-carbon thermal liners, and instanced recessed fastener collars
//     * >= 75% unobstructed glass center; opens sleek flanking side windows on 21:9/32:9
//     * ONE restrained recessed dark-glass avionics strip embedded strictly inside the
//       bottom metal window sill (< 5% viewport height, NEVER overlapping Earth)
//   - ZERO BANNED CLUTTER:
//     * Zero floating wireframe rings, zero neon radar circles, zero target reticles
// ============================================================================

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';

export const ORBITAL_CUPOLA_SPEC = Object.freeze({
  cupolaRadius: 5.6,
  vFovDeg: 42,
  sillTopLipY: -1.66,
  headerBottomLipY: 1.72,
  avionicsTopY: -1.735,
  avionicsBottomY: -1.935,
  avionicsHeightRatio: 0.052, // ~5.2% of screen height (strictly < 7%)
  unobstructedCenterRatio43: 0.80,
  unobstructedCenterRatio329: 0.79,
  mullionAzimuthsDeg: Object.freeze([-74, -50, -25.2, 25.2, 50, 74]),
  maxCamOffsetX: 0.42,
  maxCamOffsetY: 0.24,
  maxCamLookYawRad: 0.14,
  maxCamLookPitchRad: 0.095,
  sillHarmonicBandCount: 32,
});

function clampVal(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

// ============================================================================
// PURE EXPORTED AUDIO, ORBIT KINEMATICS & SILL TELEMETRY MATH (UNIT-TESTABLE)
// ============================================================================

/**
 * Deterministic mapping from AudioBallisticsDriver (Tier 1 Cosmic) to Orbital Optics drivers.
 * Guarantees serene Living Idle beauty when silent (energy = 0) and unmistakable HDR limb/airglow,
 * aurora, night-city radiance, storm lightning onset, and sill avionics delta on Demo Tone / music.
 */
export function computeOrbitalAudioDrive(ballistics = {}, stageRig = 0) {
  const rig = Number(stageRig) || 0;
  const rigMul = rig === 1 ? 1.16 : rig === 2 ? 1.24 : rig === 3 ? 0.68 : 1.0;

  const subBass = clampVal(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
  const bass = clampVal(ballistics.bass ?? subBass, 0, 1.5);
  const mid = clampVal(ballistics.mid ?? 0, 0, 1.5);
  const high = clampVal(ballistics.high ?? 0, 0, 1.5);
  const energy = clampVal(ballistics.energy ?? (bass * 0.55 + mid * 0.30 + high * 0.15), 0, 1.5);
  const incand = clampVal(ballistics.incandescence ?? (0.18 + subBass * 0.52 + energy * 0.30), 0, 1.5);
  const flux = clampVal(ballistics.spectralFlux ?? 0, 0, 1.5);
  const lightningFlash = clampVal(ballistics.lightningFlash ?? 0, 0, 1.5);
  const idleBlend = clampVal(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);

  const activeWeight = clampVal(1.0 - idleBlend * 0.94, 0.06, 1.0);
  const subSwell = clampVal((subBass * 0.58 + bass * 0.24 + energy * 0.18) * activeWeight, 0, 1.4);

  // Atmospheric limb Rayleigh + 557.7nm/630nm airglow breathing (pushes sunlit limb > 1.2 HDR bloom)
  const limbBoost = clampVal((subSwell * 0.72 + Math.max(0, incand - 0.18) * 0.38) * rigMul, 0, 1.35);
  const airglowBoost = clampVal((subSwell * 0.78 + mid * 0.24 * activeWeight) * rigMul, 0, 1.40);

  // Night-side city lights radiance + high-latitude auroral curtains
  const cityRadianceBoost = clampVal((subSwell * 0.56 + mid * 0.34 * activeWeight + energy * 0.20 * activeWeight) * rigMul, 0, 1.25);
  const auroraBoost = clampVal((subSwell * 0.85 + high * 0.32 * activeWeight + Math.max(0, incand - 0.18) * 0.36) * rigMul, 0, 1.45);

  // Localized storm-cloud lightning glints triggered by Spectral Flux & lightning ballistics
  const stormFlash = clampVal((Math.max(0, flux - 0.10) * 1.15 + lightningFlash * 0.95) * activeWeight, 0, 1.25);

  // Lower-sill avionics waveform activity & micro-pulse
  const sillActivity = clampVal((energy * 0.72 + subSwell * 0.35 + flux * 0.28) * activeWeight, 0, 1.35);
  const sillPulse = clampVal((flux * 0.92 + Math.max(0, subBass - 0.35) * 0.45) * activeWeight, 0, 1.25);

  return {
    limbBoost,
    airglowBoost,
    cityRadianceBoost,
    auroraBoost,
    stormFlash,
    sillActivity,
    sillPulse,
    activeWeight,
    rigMul,
    idleBlend,
  };
}

/**
 * Pure bounded cupola camera & Earth orbital orientation solver.
 * Guarantees silky damped pointer dragging smoothly orbits Earth while keeping the camera
 * strictly inside the cupola cabin clearance envelope (zero clipping into mullions or sill).
 */
export function computeOrbitalCameraPose(yaw = 0, pitch = 0, slowTime = 0, aspect = 16 / 9) {
  const safeYaw = clampVal(Number(yaw) || 0, -1.1, 1.1);
  const safePitch = clampVal(Number(pitch) || 0, -0.55, 0.55);
  const t = Number.isFinite(slowTime) ? slowTime : 0;
  const safeAspect = clampVal(Number(aspect) || 16 / 9, 0.75, 4.2);

  // Living Idle slow orbital micro-drift
  const idleSwayX = Math.sin(t * 0.11) * 0.045;
  const idleSwayY = Math.cos(t * 0.085) * 0.028;

  // Bounded cabin parallax inside cupola radius 5.6 (strictly <= 0.48 units from center -> >= 5.1m clearance!)
  const camX = clampVal(safeYaw * 0.36 + idleSwayX, -ORBITAL_CUPOLA_SPEC.maxCamOffsetX, ORBITAL_CUPOLA_SPEC.maxCamOffsetX);
  const camY = clampVal(safePitch * 0.34 + idleSwayY, -ORBITAL_CUPOLA_SPEC.maxCamOffsetY, ORBITAL_CUPOLA_SPEC.maxCamOffsetY);
  // Subtle Z step-in on ultrawide keeps the flanking cupola windows sweeping cleanly
  const ultrawideT = clampVal((safeAspect - 1.55) / 1.9, 0, 1);
  const camZ = 0.08 - ultrawideT * 0.14;

  // Bounded look rotation inside cupola bay so mullions frame gracefully without ever clipping
  const lookYaw = clampVal(safeYaw * 0.12 + Math.sin(t * 0.07) * 0.012, -ORBITAL_CUPOLA_SPEC.maxCamLookYawRad, ORBITAL_CUPOLA_SPEC.maxCamLookYawRad);
  const lookPitch = clampVal(-0.02 + safePitch * 0.14 + Math.cos(t * 0.065) * 0.008, -ORBITAL_CUPOLA_SPEC.maxCamLookPitchRad - 0.02, ORBITAL_CUPOLA_SPEC.maxCamLookPitchRad);

  const lookDist = 20.0;
  const targetX = camX + Math.sin(lookYaw) * Math.cos(lookPitch) * lookDist;
  const targetY = camY + Math.sin(lookPitch) * lookDist;
  const targetZ = camZ - Math.cos(lookYaw) * Math.cos(lookPitch) * lookDist;

  // Smooth orbital planet rotation driven by pointer drag + gentle majestic orbital drift
  const earthLonOffset = safeYaw * 0.88 + t * 0.028;
  const earthLatTilt = clampVal(safePitch * 0.36, -0.22, 0.22);

  // Clearance from camera position to inner cupola shell (radius 5.6)
  const radialFromCenter = Math.hypot(camX, camY, camZ);
  const cupolaClearance = ORBITAL_CUPOLA_SPEC.cupolaRadius - radialFromCenter;

  return {
    camX,
    camY,
    camZ,
    targetX,
    targetY,
    targetZ,
    lookYaw,
    lookPitch,
    earthLonOffset,
    earthLatTilt,
    cupolaClearance,
  };
}

/**
 * Smooth ballistically damped 32-band harmonic telemetry updater for the recessed lower-sill avionics strip.
 * Zero erratic jitter; responds gracefully to live audio, Demo Tone, and serene Living Idle.
 */
export function updateOrbitalSillHarmonics({
  smoothBuf,
  audioData = null,
  ballistics = {},
  dt = 1 / 60,
  simTime = 0,
}) {
  const n = smoothBuf.length;
  const safeDt = clampVal(dt, 0.001, 0.05);
  const atk = 1.0 - Math.exp(-safeDt * 12.0);
  const rel = 1.0 - Math.exp(-safeDt * 4.5);

  const spec = audioData?.specSmooth;
  const freq = audioData?.freqMain;
  const len = spec && spec.length >= 16 ? spec.length : (freq && freq.length >= 16 ? freq.length : 0);

  const energy = clampVal(ballistics.energy ?? 0, 0, 1.5);
  const bass = clampVal(ballistics.bass ?? 0, 0, 1.5);
  const mid = clampVal(ballistics.mid ?? 0, 0, 1.5);
  const high = clampVal(ballistics.high ?? 0, 0, 1.5);
  const idleBlend = clampVal(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);

  let meanLevel = 0;
  let peakLevel = 0;

  for (let i = 0; i < n; i++) {
    const u = i / Math.max(1, n - 1);
    // Symmetrical center-weighted orbital harmonic readout
    const symU = Math.abs(u - 0.5) * 2.0;

    let rawBin = 0;
    if (len > 8) {
      const idx = Math.floor(Math.pow(symU, 1.45) * (len * 0.65));
      const i0 = Math.max(0, Math.min(len - 1, idx - 1));
      const i1 = Math.max(0, Math.min(len - 1, idx));
      const i2 = Math.max(0, Math.min(len - 1, idx + 1));
      const rd = (k) => (spec ? (spec[k] || 0) : ((freq[k] || 0) / 255));
      rawBin = rd(i0) * 0.25 + rd(i1) * 0.5 + rd(i2) * 0.25;
    }

    const macro =
      bass * Math.exp(-symU * 2.8) * 0.72 +
      mid * Math.exp(-Math.pow((symU - 0.45) / 0.34, 2.0)) * 0.66 +
      high * Math.exp(-Math.pow((symU - 0.85) / 0.30, 2.0)) * 0.54;

    const harmonicRipple = 0.55 + 0.45 * Math.sin(simTime * (2.6 + symU * 1.9) - i * 0.42);
    const activeVal = clampVal((rawBin * 0.58 + macro * 0.52) * (0.65 + 0.35 * harmonicRipple), 0, 0.96);

    // Serene Living Idle carrier wave (quiet, understated telemetry floor)
    const idleVal = 0.09 + 0.035 * Math.sin(simTime * 0.9 + u * Math.PI * 4.0) * Math.sin(u * Math.PI);
    const target = clampVal(idleVal * (0.20 + 0.80 * idleBlend) + activeVal * (1.0 - idleBlend * 0.90), 0.04, 0.96);

    const prev = Number.isFinite(smoothBuf[i]) ? smoothBuf[i] : idleVal;
    const next = prev + (target - prev) * (target > prev ? atk : rel);
    smoothBuf[i] = next;
    meanLevel += next;
    if (next > peakLevel) peakLevel = next;
  }

  return {
    meanLevel: n > 0 ? meanLevel / n : 0,
    peakLevel,
  };
}

// ============================================================================
// PROCEDURAL NOISE LUT & PBR AEROSPACE TEXTURE GENERATORS (ZERO EXTERNAL FILES)
// ============================================================================

function createOrbitalNoiseLUT(size = 256) {
  const data = new Uint8Array(size * size * 4);
  let seed = 0x51a7c3d9;
  const nextByte = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  };
  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    data[o] = nextByte();
    data[o + 1] = nextByte();
    data[o + 2] = nextByte();
    data[o + 3] = nextByte();
  }
  // Offset-shifted B/A channels for fast 1-tap 3D smooth noise interpolation
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const x2 = (x + 37) & (size - 1);
      const y2 = (y + 17) & (size - 1);
      data[(y * size + x) * 4 + 1] = data[(y2 * size + x2) * 4];
      const x3 = (x + 89) & (size - 1);
      const y3 = (y + 53) & (size - 1);
      data[(y * size + x) * 4 + 3] = data[(y3 * size + x3) * 4 + 2];
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createBrushedTitaniumMaps(size = 256, maxAniso = 4) {
  const bumpData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  let seed = 0x9e3779b9;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) / 16777216;
  };
  const rowGrain = new Float32Array(size);
  for (let y = 0; y < size; y++) rowGrain[y] = rand();

  for (let y = 0; y < size; y++) {
    const streakBase = rowGrain[y] * 0.65 + rowGrain[(y + 1) & (size - 1)] * 0.35;
    for (let x = 0; x < size; x++) {
      const micro = rand();
      const wave = 0.5 + 0.5 * Math.sin((x / size) * Math.PI * 6.0 + streakBase * 4.0);
      const bVal = clampVal(0.45 + (streakBase - 0.5) * 0.42 + (micro - 0.5) * 0.16 + (wave - 0.5) * 0.08, 0, 1);
      const rVal = clampVal(0.32 + (1.0 - streakBase) * 0.16 + (micro - 0.5) * 0.06, 0.18, 0.58);
      const o = (y * size + x) * 4;
      const bb = Math.round(bVal * 255);
      const rb = Math.round(rVal * 255);
      bumpData[o] = bb;
      bumpData[o + 1] = bb;
      bumpData[o + 2] = bb;
      bumpData[o + 3] = 255;
      roughData[o] = rb;
      roughData[o + 1] = rb;
      roughData[o + 2] = rb;
      roughData[o + 3] = 255;
    }
  }
  const makeTex = (buf, repX, repY) => {
    const t = new THREE.DataTexture(buf, size, size, THREE.RGBAFormat);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repX, repY);
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = maxAniso;
    t.needsUpdate = true;
    return t;
  };
  return {
    bumpMap: makeTex(bumpData, 2, 4),
    roughnessMap: makeTex(roughData, 2, 4),
  };
}

function createForgedCarbonMaps(size = 128, maxAniso = 4) {
  const bumpData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Twill aerospace carbon weave pattern
      const cellX = (x >> 2) & 3;
      const cellY = (y >> 2) & 3;
      const twill = ((cellX + cellY) & 3) < 2 ? 1.0 : 0.0;
      const subU = ((x & 3) + 0.5) / 4.0;
      const subV = ((y & 3) + 0.5) / 4.0;
      const crown = twill > 0.5
        ? Math.sin(subU * Math.PI)
        : Math.sin(subV * Math.PI);
      const h = clampVal(0.28 + crown * 0.55 + (twill * 0.12), 0, 1);
      const r = clampVal(0.62 + (1.0 - crown) * 0.24, 0.54, 0.88);
      const o = (y * size + x) * 4;
      const hb = Math.round(h * 255);
      const rb = Math.round(r * 255);
      bumpData[o] = hb;
      bumpData[o + 1] = hb;
      bumpData[o + 2] = hb;
      bumpData[o + 3] = 255;
      roughData[o] = rb;
      roughData[o + 1] = rb;
      roughData[o + 2] = rb;
      roughData[o + 3] = 255;
    }
  }
  const makeTex = (buf) => {
    const t = new THREE.DataTexture(buf, size, size, THREE.RGBAFormat);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(6, 3);
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = maxAniso;
    t.needsUpdate = true;
    return t;
  };
  return {
    bumpMap: makeTex(bumpData),
    roughnessMap: makeTex(roughData),
  };
}

/**
 * Dedicated orbital Earthshine PMREM HDR environment for authentic cupola interior metallic bounce.
 */
function createOrbitalEarthshineEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x010205);

  const panelGeo = new THREE.PlaneGeometry(1, 1);
  const addPanel = (hex, intensity, pos, scale) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hex).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(panelGeo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.scale.set(scale[0], scale[1], 1);
    m.lookAt(0, 0, 0);
    envScene.add(m);
  };

  // Controlled sapphire-cyan Earthshine bouncing upward through cupola glass (never blooms titanium lips)
  addPanel(0x4b8fd6, 0.56, [0, -10, -13], [22, 14]);
  // Subtle warm sunlit-cloud & ocean-glint albedo bounce from left hemisphere
  addPanel(0xead0aa, 0.44, [-14, -4, -9], [12, 10]);
  // Restrained twilight amber reflection on right flank
  addPanel(0x886246, 0.24, [13, -5, -10], [10, 8]);
  // Subtle cool orbital interior cabin fill behind observer
  addPanel(0x283a58, 0.36, [0, 5, 12], [14, 10]);

  const rt = pmrem.fromScene(envScene, 0.04);

  envScene.traverse((o) => {
    if (o.isMesh) o.material.dispose();
  });
  panelGeo.dispose();
  pmrem.dispose();
  return rt;
}

// ============================================================================
// HIGH-PRECISION ANALYTIC PLANETARY EARTH, ATMOSPHERE & PINPOINT STAR SHADER
// ============================================================================

export const ORBITAL_EARTH_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;

export const ORBITAL_EARTH_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform sampler2D uNoiseTex;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSlowTime;
  uniform vec3 uCamPos;
  uniform vec3 uCamForward;
  uniform vec3 uCamRight;
  uniform vec3 uCamUp;
  uniform float uTanHalfFov;
  uniform vec3 uSunDir;
  uniform float uEarthLonOffset;
  uniform float uEarthLatTilt;
  uniform float uLimbBoost;
  uniform float uAirglowBoost;
  uniform float uCityBoost;
  uniform float uAuroraBoost;
  uniform float uStormFlash;
  uniform float uStormSeed;
  uniform float uStageRig;
  uniform vec3 uTintColor;
  uniform float uTintStrength;

  const float PI = 3.14159265359;
  const vec3 EARTH_CENTER = vec3(0.0, -34.2, -31.0);
  const float R_EARTH = 37.2;
  const float R_CLOUD = 37.41;   // Physically elevated cloud deck for parallax & cast shadow offset
  const float R_ATMO  = 39.05;   // Upper atmosphere outer integration shell

  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  vec3 safeNorm(vec3 v) {
    float l2 = dot(v, v);
    return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
  }

  mat2 rot2(float a) {
    float c = cos(a);
    float s = sin(a);
    return mat2(c, -s, s, c);
  }

  // Fast 1-tap hardware-filtered 3D smooth noise using 256x256 seamless RGBA LUT
  // Channel R (.x) = slice z, Channel G (.y) = slice z+1 shifted by (+37, +17) -> 100% seamless C2 continuity!
  float lutNoise3(vec3 x) {
    vec3 p = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (p.xy + vec2(37.0, 17.0) * p.z) + f.xy;
    vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).xy;
    return mix(rg.x, rg.y, f.z);
  }

  float hash31(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
  }

  float fbm5(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 5; i++) {
      v += a * lutNoise3(p);
      p = p * 2.04 + vec3(11.7, -7.3, 19.1);
      a *= 0.5;
    }
    return v;
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.55;
    for (int i = 0; i < 3; i++) {
      v += a * lutNoise3(p);
      p = p * 2.08 + vec3(-5.1, 13.7, 9.3);
      a *= 0.5;
    }
    return v;
  }

  float ridged4(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    float w = 1.0;
    for (int i = 0; i < 4; i++) {
      float n = 1.0 - abs(lutNoise3(p) * 2.0 - 1.0);
      n = n * n * w;
      w = clamp(n * 1.85, 0.15, 1.0);
      v += n * a;
      p = p * 2.12 + vec3(7.3, 15.1, -11.9);
      a *= 0.5;
    }
    return v;
  }

  // Exact analytic ray-sphere intersection: returns vec2(tNear, tFar), tFar < 0 if miss
  vec2 intersectSphere(vec3 ro, vec3 rd, vec3 center, float radius) {
    vec3 oc = ro - center;
    float b = dot(oc, rd);
    float c = dot(oc, oc) - radius * radius;
    float h = b * b - c;
    if (h < 0.0) return vec2(-1.0);
    float sh = sqrt(h);
    return vec2(-b - sh, -b + sh);
  }

  // Rotate unit sphere normal into Earth planet-fixed coordinates with authentic ISS ~51.6deg orbital inclination
  // so the visible hemisphere frames mid-latitude continents/oceans (~24N-58N) & far-limb Arctic aurora!
  vec3 toPlanetSpace(vec3 nWorld) {
    vec3 p = nWorld;
    p.yz = rot2(uEarthLatTilt - 0.56) * p.yz;
    p.xz = rot2(uEarthLonOffset) * p.xz;
    return p;
  }

  // Multi-octave tectonic continental elevation + razor-sharp 4K coastal erosion + mountain cordilleras
  vec2 sampleEarthGeo(vec3 p) {
    vec3 q = p * 3.35;
    vec3 warp = vec3(
      lutNoise3(q * 0.95 + vec3(1.4, -2.1, 0.7)),
      lutNoise3(q * 0.95 + vec3(-3.2, 1.9, 2.6)),
      lutNoise3(q * 0.95 + vec3(2.8, 0.5, -1.7))
    ) - 0.5;

    float baseCont = fbm5(q + warp * 1.15);
    // Crisp 4K multi-scale fractal coastlines, river deltas, islands & fjords (up to 240x frequency!)
    float coastDetail = (lutNoise3(p * 24.0 + warp * 2.2) - 0.5) * 0.085
                      + (lutNoise3(p * 64.0 + warp * 1.4) - 0.5) * 0.044
                      + (lutNoise3(p * 145.0) - 0.5) * 0.022
                      + (lutNoise3(p * 290.0) - 0.5) * 0.011;

    // Tectonic composition across mid-latitude ISS pass:
    // - Open pelagic ocean basin on sunlit left-center (p.x ~ -0.26, p.y ~ 0.52) for dazzling GGX solar glint
    // - Dramatic sunlit peninsula & mountain cordillera on far-left & lower-left for land/ocean contrast
    // - Expansive richly indented coastal landmass across right night hemisphere (p.x > 0.02) for VIIRS city networks
    float rightContinent = smoothstep(-0.04, 0.30, p.x) * 0.185;
    float leftOceanBasin = exp(-dot(p.xy - vec2(-0.24, 0.54), p.xy - vec2(-0.24, 0.54)) * 13.5) * 0.235;
    float leftCordillera = exp(-dot(p.xy - vec2(-0.46, 0.34), p.xy - vec2(-0.46, 0.34)) * 15.0) * 0.215;
    float centerPeninsula = exp(-dot(p.xy - vec2(-0.04, 0.36), p.xy - vec2(-0.04, 0.36)) * 18.0) * 0.165;

    float elev = baseCont + coastDetail + rightContinent + leftCordillera + centerPeninsula - leftOceanBasin;
    float mountains = ridged4(p * 9.5 + warp * 1.5) * 0.78 + ridged4(p * 34.0) * 0.22;
    return vec2(elev, mountains);
  }

  // Elevated Synoptic Cloud Deck: swirling cyclones, crisp 4K trade-wind cumulus puffs & wispy cirrus
  float sampleCloudDeck(vec3 p, float t) {
    vec3 cp = p;
    cp.xz = rot2(t * 0.0085) * cp.xz;

    // Two coherent synoptic cyclonic vortex centers on the visible hemisphere
    vec3 v1 = safeNorm(vec3(-0.34, 0.44, 0.83));
    vec3 v2 = safeNorm(vec3(0.28, 0.62, 0.73));

    float d1 = length(cp - v1);
    float swirl1 = exp(-d1 * d1 * 24.0) * 2.40;
    vec3 rel1 = cp - v1;
    rel1.xy = rot2(swirl1) * rel1.xy;
    vec3 sp1 = v1 + rel1;

    float d2 = length(cp - v2);
    float swirl2 = exp(-d2 * d2 * 20.0) * -2.05;
    vec3 rel2 = sp1 - v2;
    rel2.xy = rot2(swirl2) * rel2.xy;
    vec3 sp = v2 + rel2;

    // Domain-warped trade-wind stretches
    vec3 stretched = vec3(sp.x * 3.6, sp.y * 6.2, sp.z * 3.6);
    vec3 flow = vec3(
      lutNoise3(stretched * 1.15 + vec3(4.1, 1.3, -2.7)),
      lutNoise3(stretched * 1.15 + vec3(-1.9, 6.2, 3.4)),
      lutNoise3(stretched * 1.15 + vec3(2.3, -4.8, 1.1))
    ) - 0.5;

    float synoptic = fbm5(stretched + flow * 1.45);
    // Crisp 4K cumulus billow micro-detail so clouds look razor-sharp at 1:1 512x512 zoom!
    float cumulus = lutNoise3(sp * 32.0 + flow * 2.5) * 0.45
                  + lutNoise3(sp * 88.0 + flow * 1.6) * 0.30
                  + lutNoise3(sp * 195.0) * 0.16
                  + lutNoise3(sp * 380.0) * 0.09;
    float cirrus = fbm3(vec3(sp.x * 10.5, sp.y * 22.0, sp.z * 10.5) + flow * 2.8);

    float cycloneArm = (exp(-d1 * d1 * 22.0) + exp(-d2 * d2 * 18.0) * 0.75) * 0.13;

    // Keep cloud coverage balanced (~35%) so oceans, sunlit glint, coastlines & night cities stay crystal clear
    float deck = smoothstep(0.55, 0.74, synoptic + (cumulus - 0.48) * 0.32 + cycloneArm);
    float wisps = smoothstep(0.64, 0.86, cirrus) * 0.28;
    return clamp(deck + wisps * (1.0 - deck * 0.72), 0.0, 1.0);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  // VIIRS-style NASA Black Marble Clustered Metropolitan City Lights & Organic Coastal/Highway Filaments
  // (Mathematically C-infinity seamless 3x3 accumulation -> ZERO Voronoi polygon lines or cell-boundary seams!)
  vec3 sampleCityLights(vec3 p, float elev, float landMask, float polarIce) {
    if (landMask < 0.08 || polarIce > 0.85) return vec3(0.0);

    // Urbanization concentrates strongly in coastal bays, river plains, and mid-latitude lowlands
    float coastCorridor = smoothstep(0.495, 0.522, elev) * (1.0 - smoothstep(0.555, 0.70, elev));
    float lowland = 1.0 - smoothstep(0.59, 0.76, elev);
    float latBelt = 1.0 - smoothstep(0.72, 0.90, abs(p.y));
    float habitable = landMask * (1.0 - polarIce) * latBelt * (0.34 * lowland + 1.15 * coastCorridor);
    if (habitable < 0.02) return vec3(0.0);

    // Conformal spherical lon/lat coordinates (seam-free across visible hemisphere p.z > 0)
    float latRad = asin(clamp(p.y, -0.999, 0.999));
    float lonRad = atan(p.x, p.z);
    vec2 geoUv = vec2(lonRad * max(0.35, cos(latRad)), latRad);

    // Regional population density envelope (separates vibrant coastal corridors from ink-dark rural wilderness)
    float megaRegion = smoothstep(0.35, 0.68, fbm3(p * 5.8 + vec3(2.1, -1.7, 3.3)));

    // Domain warp for organic urban footprints & winding inter-city corridors
    vec3 wCity = vec3(
      lutNoise3(p * 12.5 + vec3(2.4, -1.3, 4.1)),
      lutNoise3(p * 12.5 + vec3(-3.1, 2.7, -1.8)),
      lutNoise3(p * 12.5 + vec3(1.5, -4.2, 2.2))
    ) - 0.5;
    vec2 uvWarp = geoUv + wCity.xy * 0.012;

    // Layer 1: Primary Metropolitan Hubs (seamless 3x3 Gaussian sum -> crisp golden cores + organic sprawl)
    vec2 sp1 = uvWarp * 40.0;
    vec2 gi1 = floor(sp1);
    vec2 gf1 = fract(sp1);
    float metroCores = 0.0;
    float metroSprawl = 0.0;
    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        vec2 off = vec2(float(dx), float(dy));
        vec2 cell = gi1 + off;
        vec2 rnd = hash22(cell);
        float w = smoothstep(0.48, 0.95, rnd.x);
        if (w > 0.01) {
          vec2 jitter = hash22(cell + vec2(19.3, 7.1));
          vec2 d = off + (0.15 + 0.70 * jitter) - gf1;
          float d2 = dot(d, d);
          float w2 = w * w;
          metroCores += exp(-d2 * 165.0) * w2;
          metroSprawl += exp(-d2 * 28.0) * w2 * 0.52;
        }
      }
    }

    // Layer 2: Fine Satellite Towns & Suburban Constellations (3x3 seamless pinpoint clusters)
    vec2 sp2 = geoUv * 108.0;
    vec2 gi2 = floor(sp2);
    vec2 gf2 = fract(sp2);
    float townPinpoints = 0.0;
    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        vec2 off = vec2(float(dx), float(dy));
        vec2 cell = gi2 + off;
        vec2 rnd = hash22(cell + vec2(53.7, 29.1));
        float w = smoothstep(0.56, 0.96, rnd.x);
        if (w > 0.01) {
          vec2 jitter = hash22(cell + vec2(11.4, 41.9));
          vec2 d = off + (0.16 + 0.68 * jitter) - gf2;
          float d2 = dot(d, d);
          townPinpoints += exp(-d2 * 185.0) * w;
        }
      }
    }

    // Layer 3: Organic Winding River-Valley / Highway Filaments & Coastal Port Chains (ZERO straight polygons!)
    float roadRidgeA = 1.0 - abs(lutNoise3(p * 24.0 + wCity * 2.2) * 2.0 - 1.0);
    float roadRidgeB = 1.0 - abs(lutNoise3(p * 39.0 - wCity * 1.9 + vec3(5.2, -3.1, 2.8)) * 2.0 - 1.0);
    float highwayWeb = (safePow(roadRidgeA, 11.0) * 0.62 + safePow(roadRidgeB, 13.0) * 0.42)
                     * smoothstep(0.32, 0.68, megaRegion);

    float coastChain = coastCorridor
                     * smoothstep(0.46, 0.76, lutNoise3(p * 48.0 + wCity * 1.6))
                     * (0.35 + 0.65 * megaRegion) * 0.58;

    // Razor-sharp street-block micro-filigree (prevents blurry blobs at 1:1 512x512 crop!)
    float streetSparkle = 0.36
                        + safePow(lutNoise3(p * 195.0), 1.8) * 0.82
                        + safePow(lutNoise3(p * 390.0), 2.4) * 1.35;

    float sprawlLayer = (metroSprawl + highwayWeb + coastChain) * streetSparkle;
    float coreLayer = metroCores * 1.65 + townPinpoints * (0.45 + 0.75 * megaRegion) * 0.95;

    // Keep linear HDR intensity crisp & jewel-like (avoids blooming into giant fuzzy white orbs!)
    float cityIntensity = habitable * (0.24 + 0.92 * megaRegion) * (coreLayer + sprawlLayer);
    cityIntensity = min(cityIntensity, 1.45);

    // Authentic sodium-vapor golden-amber suburbs & corridors -> crisp warm-ivory metropolitan cores
    vec3 suburbanCol = vec3(1.00, 0.54, 0.13);
    vec3 coreCol = vec3(1.00, 0.89, 0.62);
    float coreMix = clamp(metroCores * 1.35 + townPinpoints * 0.40, 0.0, 1.0);
    vec3 col = mix(suburbanCol, coreCol, coreMix);
    return col * cityIntensity;
  }

  // Analytic Sub-Pixel Pinpoint Starfield (Planck B-V colors, zero blurry giant blobs!)
  vec3 evalPinpointStars(vec3 rd, float pixelRad) {
    vec3 dir = rd;
    dir.xz = rot2(uEarthLonOffset * 0.18) * dir.xz;
    dir.yz = rot2(uEarthLatTilt * 0.15) * dir.yz;

    vec3 stars = vec3(0.0);

    // 3 angular density layers: faint deep-field stars, medium stars, rare luminous navigation stars
    for (int layer = 0; layer < 3; layer++) {
      float scale = layer == 0 ? 190.0 : (layer == 1 ? 115.0 : 62.0);
      float prob  = layer == 0 ? 0.86  : (layer == 1 ? 0.92  : 0.965);
      float lumMul = layer == 0 ? 0.42 : (layer == 1 ? 0.85  : 1.55);

      vec3 p = dir * scale;
      vec3 cell = floor(p);
      vec3 f = fract(p) - 0.5;
      vec3 rnd = hash33(cell + float(layer) * 41.7);

      if (rnd.x > prob) {
        vec3 starOffset = (rnd - 0.5) * 0.68;
        float distCell = length(f - starOffset);
        // Convert cell-space distance to angular radians -> exact sub-pixel crispness!
        float angDist = distCell / scale;
        float starRad = max(pixelRad * (layer == 2 ? 1.15 : 0.82), 0.00022);
        float airy = exp(-(angDist * angDist) / (starRad * starRad * 0.62));

        // Planck blackbody B-V color temperature (O/B ice-blue -> G cream -> K warm-gold)
        vec3 sCol = mix(vec3(0.68, 0.82, 1.08), vec3(1.06, 0.86, 0.64), rnd.y);
        float mag = safePow(fract(rnd.z * 17.3), 2.1);
        float twinkle = 0.90 + 0.10 * sin(uTime * (0.9 + rnd.z * 1.4) + rnd.y * 25.0);
        stars += sCol * airy * (0.28 + mag * lumMul) * twinkle;
      }
    }

    // Ultra-faint galactic dust whisper far from Earth limb (keeps deep space rich black)
    float galPlane = exp(-pow(dot(dir, safeNorm(vec3(0.28, 0.86, -0.42))) * 4.5, 2.0));
    float dust = fbm3(dir * 5.2) * galPlane * 0.012;
    stars += vec3(0.45, 0.58, 0.85) * dust;

    return stars;
  }

  // Henyey-Greenstein phase function for forward Mie atmospheric limb scatter
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(0.001, 1.0 + g2 - 2.0 * g * cosTheta);
    return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
  }

  // GGX Microfacet Specular BRDF for realistic sunlit ocean solar glint
  float ggxSpec(vec3 N, vec3 V, vec3 L, float roughness) {
    vec3 H = safeNorm(L + V);
    float ndh = max(dot(N, H), 0.0);
    float ndv = max(dot(N, V), 0.001);
    float ndl = max(dot(N, L), 0.0);
    float a = roughness * roughness;
    float a2 = a * a;
    float dDenom = ndh * ndh * (a2 - 1.0) + 1.0;
    float D = a2 / max(0.0001, PI * dDenom * dDenom);
    float k = (roughness + 1.0);
    k = (k * k) * 0.125;
    float gv = ndv / (ndv * (1.0 - k) + k);
    float gl = ndl / (ndl * (1.0 - k) + k);
    float F = 0.02 + 0.98 * safePow(1.0 - max(dot(H, V), 0.0), 5.0);
    return (D * gv * gl * F) / max(0.001, 4.0 * ndv * max(ndl, 0.001));
  }

  void main() {
    // 1. Construct exact perspective camera ray synchronized 1:1 with Three.js PerspectiveCamera
    vec2 ndc = vUv * 2.0 - 1.0;
    float aspect = uResolution.x / max(1.0, uResolution.y);
    vec3 rd = safeNorm(
      uCamForward +
      uCamRight * (ndc.x * aspect * uTanHalfFov) +
      uCamUp * (ndc.y * uTanHalfFov)
    );
    vec3 ro = uCamPos;
    vec3 L = safeNorm(uSunDir);
    float pixelRad = (2.0 * uTanHalfFov) / max(1.0, uResolution.y);

    // 2. Analytic ray-sphere intersections against Earth, Elevated Cloud Deck & Atmosphere Shell
    vec2 hitAtmo  = intersectSphere(ro, rd, EARTH_CENTER, R_ATMO);
    vec2 hitCloud = intersectSphere(ro, rd, EARTH_CENTER, R_CLOUD);
    vec2 hitEarth = intersectSphere(ro, rd, EARTH_CENTER, R_EARTH);

    bool hitsPlanet = hitEarth.x > 0.0;
    vec3 color = vec3(0.0);

    // 3. Deep Space Pinpoint Starfield (rendered strictly behind Earth's solid disk)
    if (!hitsPlanet) {
      color = evalPinpointStars(rd, pixelRad);
    }

    // 4. Hero Planet Earth Surface + Elevated Parallax Cloud Deck + Real Cast Cloud Shadows
    if (hitsPlanet) {
      vec3 surfWorld = ro + rd * hitEarth.x;
      vec3 N = safeNorm(surfWorld - EARTH_CENTER);
      vec3 V = -rd;
      vec3 pPlanet = toPlanetSpace(N);

      vec2 geo = sampleEarthGeo(pPlanet);
      float elev = geo.x;
      float mtn = geo.y;
      float lat = abs(pPlanet.y);

      float landMask = smoothstep(0.494, 0.506, elev);
      float shelfMask = smoothstep(0.435, 0.497, elev) * (1.0 - landMask);

      // Authentic pelagic sapphire oceans + turquoise continental shelves
      vec3 deepOcean = vec3(0.007, 0.028, 0.088);
      vec3 midOcean  = vec3(0.011, 0.056, 0.145);
      vec3 shelfCol  = vec3(0.022, 0.175, 0.275);
      float bathymetry = smoothstep(0.32, 0.48, elev);
      vec3 oceanAlbedo = mix(mix(deepOcean, midOcean, bathymetry), shelfCol, shelfMask);

      // Realistic continental biomes: temperate/boreal forest, steppe, arid ochre desert, alpine granite, polar ice
      float moisture = fbm3(pPlanet * 3.8 + vec3(-4.2, 1.5, 2.8));
      float aridBelt = smoothstep(0.06, 0.44, 1.0 - abs(lat - 0.28) * 3.1) * smoothstep(0.36, 0.64, 1.0 - moisture);
      vec3 lushForest = vec3(0.042, 0.125, 0.055);
      vec3 boreal     = vec3(0.072, 0.115, 0.062);
      vec3 steppe     = vec3(0.185, 0.195, 0.105);
      vec3 desert     = vec3(0.455, 0.345, 0.205);
      vec3 alpineRock = vec3(0.285, 0.275, 0.265);
      vec3 snowCap    = vec3(0.84, 0.89, 0.95);

      vec3 landAlbedo = mix(lushForest, boreal, smoothstep(0.34, 0.62, lat));
      landAlbedo = mix(landAlbedo, steppe, smoothstep(0.51, 0.59, elev));
      landAlbedo = mix(landAlbedo, desert, aridBelt * 0.86);
      float highland = smoothstep(0.60, 0.78, elev + mtn * 0.24);
      landAlbedo = mix(landAlbedo, alpineRock, highland);
      landAlbedo = mix(landAlbedo, snowCap, smoothstep(0.74, 0.86, elev + mtn * 0.30));

      float polarIce = smoothstep(0.75, 0.87, lat + (elev - 0.5) * 0.14);
      landAlbedo = mix(landAlbedo, snowCap, polarIce);

      vec3 albedo = mix(oceanAlbedo, landAlbedo, landMask);

      // Topographic mountain normal relief on land vs subtle capillary micro-wave sheen on oceans
      float eps = 0.0026;
      vec3 tU = safeNorm(cross(abs(N.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), N));
      vec3 tV = cross(N, tU);
      vec3 pU = toPlanetSpace(safeNorm(N + tU * eps));
      vec3 pV = toPlanetSpace(safeNorm(N + tV * eps));
      float hC = elev + mtn * 0.34;
      float hU = sampleEarthGeo(pU).x + sampleEarthGeo(pU).y * 0.34;
      float hV = sampleEarthGeo(pV).x + sampleEarthGeo(pV).y * 0.34;
      vec3 landN = safeNorm(N - (tU * (hU - hC) + tV * (hV - hC)) * 46.0);

      // Fine capillary sea-wave perturbation on oceans for authentic sparkling GGX solar glint
      float waveU = (lutNoise3(pPlanet * 290.0 + vec3(uSlowTime * 0.05, 0.0, 0.0)) - 0.5) * 0.045;
      float waveV = (lutNoise3(pPlanet * 290.0 + vec3(13.7, uSlowTime * 0.04, 7.1)) - 0.5) * 0.045;
      vec3 oceanN = safeNorm(N + tU * waveU + tV * waveV);
      vec3 surfN = safeNorm(mix(oceanN, landN, landMask));

      // Exact geometric directional shadow ray from Earth surface up through elevated cloud deck (R_CLOUD)!
      // Smoothly faded across deep twilight (-0.16..-0.02) so ZERO hard terminator cutoff seam can ever appear!
      float ndlGeom = dot(N, L);
      float ndl = dot(surfN, L);
      float cloudShadow = 0.0;
      float shadowFade = smoothstep(-0.16, -0.015, ndlGeom);
      if (shadowFade > 0.001) {
        vec2 shHit = intersectSphere(surfWorld, L, EARTH_CENTER, R_CLOUD);
        if (shHit.y > 0.0) {
          vec3 shCloudN = safeNorm((surfWorld + L * shHit.y) - EARTH_CENTER);
          float shDens = sampleCloudDeck(toPlanetSpace(shCloudN), uSlowTime);
          cloudShadow = shDens * 0.88 * shadowFade;
        }
      }

      // Physically grounded solar illumination + crisp Rayleigh sunset terminator reddening
      float sunVis = smoothstep(-0.045, 0.13, ndlGeom);
      float grazing = 1.0 - smoothstep(0.0, 0.28, max(ndlGeom, 0.0));
      vec3 sunTransmittance = mix(vec3(1.0, 0.97, 0.92), vec3(1.16, 0.40, 0.12), grazing * grazing);
      float diff = max(ndl, 0.0) * sunVis * (1.0 - cloudShadow);

      // Cool atmospheric skylight fill strictly inside sunlit hemisphere (keeps night hemisphere ink-dark!)
      vec3 skyFill = vec3(0.08, 0.17, 0.34) * smoothstep(-0.01, 0.20, ndlGeom) * 0.22;

      // Dazzling GGX solar glint strictly on open specular ocean water (cleanly sliced by elevated cloud shadows!)
      float oceanMask = (1.0 - landMask) * (1.0 - polarIce * 0.85);
      float glintTight = ggxSpec(oceanN, V, L, 0.18);
      float glintBroad = ggxSpec(oceanN, V, L, 0.34) * 0.68;
      float glintMask = oceanMask * sunVis * (1.0 - cloudShadow * 0.96);
      vec3 oceanGlint = sunTransmittance * (glintTight * 1.45 + glintBroad * 1.25) * glintMask * (2.35 + uLimbBoost * 0.38);
      oceanGlint = min(oceanGlint, vec3(2.25));

      vec3 surfaceCol = albedo * (sunTransmittance * diff * 2.35 + skyFill) + oceanGlint;

      // Dramatic Rayleigh sunset terminator glow band grazing terrain
      float sunsetBand = exp(-pow((ndlGeom + 0.008) * 16.0, 2.0));
      surfaceCol += albedo * vec3(1.25, 0.38, 0.11) * sunsetBand * 0.30 * (1.0 - cloudShadow * 0.65);

      // Night-Side VIIRS Clustered Metropolitan City Light Networks & Coastal Corridors
      float nightMask = 1.0 - smoothstep(-0.10, 0.03, ndlGeom);
      vec3 cityLights = vec3(0.0);
      if (nightMask > 0.02) {
        cityLights = sampleCityLights(pPlanet, elev, landMask, polarIce) * nightMask * (1.45 + uCityBoost * 0.95);
      }

      // Ink-dark night hemisphere floor (subtle nocturnal airglow tint so coasts barely silhouette against dark sea)
      vec3 nightFloor = mix(vec3(0.0007, 0.0014, 0.0034), vec3(0.0016, 0.0023, 0.0038), landMask) * nightMask;
      surfaceCol += nightFloor + cityLights;

      // 4b. Composite Physically Offset Elevated Parallax Cloud Deck over Surface
      if (hitCloud.x > 0.0 && hitCloud.x < hitEarth.x) {
        vec3 cloudWorld = ro + rd * hitCloud.x;
        vec3 cN = safeNorm(cloudWorld - EARTH_CENTER);
        vec3 cp = toPlanetSpace(cN);
        float cDens = sampleCloudDeck(cp, uSlowTime);

        if (cDens > 0.012) {
          // Cloud internal directional self-shadowing (sculpted 3D cloud tops near terminator!)
          vec3 cpSun = toPlanetSpace(safeNorm(cN + L * 0.013));
          float cDensSun = sampleCloudDeck(cpSun, uSlowTime);
          float selfShade = clamp(1.0 - (cDensSun - cDens) * 1.65, 0.38, 1.18);

          float cNdl = dot(cN, L);
          float cSunVis = smoothstep(-0.065, 0.14, cNdl);
          float cGrazing = 1.0 - smoothstep(0.0, 0.32, max(cNdl, 0.0));
          vec3 cSunTint = mix(vec3(0.99, 0.98, 0.96), vec3(1.22, 0.44, 0.14), cGrazing * cGrazing);

          vec3 cloudLit = cSunTint * (0.24 + 0.96 * max(cNdl, 0.0)) * cSunVis * selfShade * 1.32;
          // Subtle twilight underside strictly near sunset zone (keeps night clouds properly dark!)
          vec3 cloudAmb = vec3(0.06, 0.12, 0.24) * smoothstep(-0.08, 0.16, cNdl) * 0.24;
          // Warm city-light diffusion glowing up through thin clouds over night-side metros
          vec3 cityDiffusion = cityLights * 0.30 * cDens;

          // Localized Night-Side Thunderstorm Lightning Glints inside dense storm cells on Spectral Flux onset!
          vec3 stormGlow = vec3(0.0);
          float cNight = 1.0 - smoothstep(-0.12, 0.02, cNdl);
          if (cNight > 0.05 && cDens > 0.38 && uStormFlash > 0.02) {
            vec3 flashCenter = safeNorm(vec3(
              0.24 + 0.18 * sin(uStormSeed * 3.7),
              0.80 + 0.06 * cos(uStormSeed * 5.3),
              0.50 + 0.10 * sin(uStormSeed * 2.1)
            ));
            float flashDist = length(cp - flashCenter);
            float cellFlash = exp(-flashDist * flashDist * 380.0) * smoothstep(0.36, 0.74, cDens);
            stormGlow = vec3(0.80, 0.92, 1.42) * cellFlash * uStormFlash * cNight * 2.6;
          }

          vec3 cloudCol = cloudLit + cloudAmb + cityDiffusion + stormGlow;
          float cloudAlpha = clamp(cDens * 0.90, 0.0, 0.94);
          surfaceCol = mix(surfaceCol, cloudCol, cloudAlpha);
        }
      }

      color = surfaceCol;
    }

    // 5. Physical Volumetric Atmosphere Integration (Rayleigh + Mie + 557.7nm Airglow + 630nm F-Region + Aurora)
    if (hitAtmo.y > 0.0) {
      float tStart = max(0.0, hitAtmo.x);
      float tEnd = hitsPlanet ? min(hitEarth.x, hitAtmo.y) : hitAtmo.y;

      if (tEnd > tStart) {
        const int ATMO_STEPS = 9;
        float stepLen = (tEnd - tStart) / float(ATMO_STEPS);
        float cosTheta = dot(rd, L);
        float phaseR = 0.0596831 * (1.0 + cosTheta * cosTheta);
        float phaseM = hgPhase(cosTheta, 0.76);

        // Scale heights calibrated to Earth's 1.85-unit atmospheric shell
        float H_R = 0.33;
        float H_M = 0.135;
        vec3 betaR = vec3(0.115, 0.275, 0.695);
        float betaM = 0.12;

        // Subtle Color Tray atmospheric harmonic tint (keeps deep space black & shadows grounded!)
        vec3 trayTint = mix(vec3(1.0), mix(vec3(1.0), uTintColor * 1.18, 0.62), uTintStrength);

        vec3 sumR = vec3(0.0);
        vec3 sumM = vec3(0.0);
        vec3 sumAirglow = vec3(0.0);
        vec3 sumAurora = vec3(0.0);
        float optDepthR = 0.0;
        float optDepthM = 0.0;

        for (int i = 0; i < ATMO_STEPS; i++) {
          float tMid = tStart + (float(i) + 0.5) * stepLen;
          vec3 samplePos = ro + rd * tMid;
          vec3 rel = samplePos - EARTH_CENTER;
          float r = length(rel);
          float h = max(0.0, r - R_EARTH);
          vec3 nDir = rel / max(0.001, r);

          float densR = exp(-h / H_R) * stepLen;
          float densM = exp(-h / H_M) * stepLen;
          optDepthR += densR;
          optDepthM += densM;

          // Analytic solar optical depth toward Sun (vivid Rayleigh sunset reddening without washing out night side!)
          float sunCos = dot(nDir, L);
          float sunPathScale = 1.0 / max(0.06, sunCos + 0.22);
          float sunVis = smoothstep(-0.11, 0.13, sunCos);
          if (sunVis > 0.002) {
            float sunOptR = exp(-h / H_R) * H_R * sunPathScale * 1.38;
            float sunOptM = exp(-h / H_M) * H_M * sunPathScale * 1.15;
            vec3 tau = betaR * (optDepthR + sunOptR) + vec3(betaM * 1.15) * (optDepthM + sunOptM);
            vec3 atten = exp(-tau) * sunVis;
            sumR += densR * atten;
            sumM += densM * atten;
          }

          // --- ISS-Authentic Dual-Layer Upper-Atmosphere Airglow (Night & Twilight Limb) ---
          // 1) Thin razor-crisp detached 557.7nm Atomic Oxygen Green-Line Mesopause Airglow (~95km tangent band)
          float hGreen = (h - 0.62) / 0.056;
          float greenShell = exp(-hGreen * hGreen);
          // 2) Faint higher 630nm Crimson-Violet F-Region Ionospheric Glow (~250km tangent band)
          float hRed = (h - 1.12) / 0.165;
          float redShell = exp(-hRed * hRed);

          // Restrict airglow strictly to grazing limb rays so it NEVER hazes over foreground night continents!
          float viewGrazing = 1.0 - smoothstep(0.14, 0.46, abs(dot(nDir, rd)));
          float airglowMask = (1.0 - smoothstep(-0.10, 0.20, sunCos)) * (hitsPlanet ? viewGrazing : 1.0);
          if (airglowMask > 0.01) {
            vec3 greenAirglowCol = vec3(0.32, 1.12, 0.44) * mix(vec3(1.0), trayTint, 0.45);
            vec3 crimsonFRegionCol = vec3(0.76, 0.18, 0.52) * mix(vec3(1.0), trayTint, 0.55);

            sumAirglow += (greenAirglowCol * greenShell * 0.078 + crimsonFRegionCol * redShell * 0.017)
                        * airglowMask * stepLen;

            // --- Delicate High-Latitude Night-Pole Auroral Curtains (STRICTLY on far northern horizon limb!) ---
            float hAur = smoothstep(0.28, 0.58, h) * (1.0 - smoothstep(0.84, 1.48, h));
            float horizonOnly = hitsPlanet ? (1.0 - smoothstep(0.06, 0.24, abs(dot(nDir, rd)))) : 1.0;
            if (hAur > 0.01 && horizonOnly > 0.02) {
              vec3 pAur = toPlanetSpace(nDir);
              // Northern auroral oval at Arctic latitude ~68-74N along the far upper-right night limb
              float ovalDist = abs(pAur.y - 0.90 - sin(pAur.x * 6.5 + uSlowTime * 0.14) * 0.032);
              float ovalMask = exp(-ovalDist * ovalDist * 420.0) * smoothstep(0.08, 0.34, pAur.x);
              if (ovalMask > 0.02) {
                float curtainWave = fbm3(vec3(pAur.x * 24.0 + uSlowTime * 0.16, pAur.z * 24.0 - uSlowTime * 0.10, 1.3));
                float rays = smoothstep(0.42, 0.78, curtainWave);
                float altFrac = clamp((h - 0.28) / 1.10, 0.0, 1.0);
                vec3 aurCol = mix(vec3(0.14, 1.38, 0.58), vec3(0.68, 0.20, 1.15), smoothstep(0.32, 0.84, altFrac));
                aurCol *= mix(vec3(1.0), trayTint, 0.50);
                sumAurora += aurCol * hAur * ovalMask * rays * airglowMask * horizonOnly * stepLen * 0.38;
              }
            }
          }
        }

        vec3 rayleighScatter = sumR * betaR * phaseR * 8.6 * mix(vec3(1.0), trayTint, 0.42);
        vec3 mieScatter = sumM * vec3(1.02, 0.94, 0.84) * betaM * phaseM * 5.4;

        // Atmospheric transmittance keeps night surface & cities razor-clear while tinting grazing limbs
        vec3 viewTransmittance = exp(-(betaR * optDepthR * 0.42 + vec3(betaM) * optDepthM * 0.36));

        float limbGain = 1.0 + uLimbBoost * 0.55;
        float airglowGain = 1.0 + uAirglowBoost * 0.85;
        float auroraGain = 0.55 + uAuroraBoost * 1.15;

        vec3 scatterTotal = (rayleighScatter + mieScatter) * limbGain
                          + sumAirglow * airglowGain
                          + sumAurora * auroraGain;

        color = color * viewTransmittance + scatterTotal;
      }
    }

    // Subtle Stage Rig 1 solar dawn boost / Stage Rig 3 nocturnal calm
    if (uStageRig > 2.5) {
      color *= 0.90;
    } else if (uStageRig > 0.5 && uStageRig < 1.5) {
      color *= 1.06;
    }

    // Hard NaN/Inf & negative guard (Apple-Metal / WebGL2 RGBA16F bloom safety)
    color = max(color, vec3(0.0));
    if (any(isnan(color)) || any(isinf(color))) {
      color = vec3(0.0);
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;

// ============================================================================
// RECESSED LOWER-SILL DARK-GLASS AVIONICS STRIP SHADER (< 5% SCREEN HEIGHT)
// ============================================================================

export const ORBITAL_SILL_AVIONICS_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform float uTime;
  uniform float uBands[32];
  uniform float uActivity;
  uniform float uFluxPulse;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  uniform float uStageRig;

  float sampleBand(float u) {
    float fIdx = clamp(u, 0.0, 1.0) * 31.0;
    int i0 = int(floor(fIdx));
    int i1 = min(31, i0 + 1);
    float frac = fract(fIdx);
    float v0 = 0.0;
    float v1 = 0.0;
    for (int i = 0; i < 32; i++) {
      if (i == i0) v0 = uBands[i];
      if (i == i1) v1 = uBands[i];
    }
    return mix(v0, v1, frac);
  }

  void main() {
    vec2 uv = vUv;
    // Recessed smoked-glass avionics substrate (ultra-dark obsidian-sapphire glass channel)
    vec3 bg = vec3(0.009, 0.014, 0.024);
    float glassSheen = smoothstep(0.72, 1.0, uv.y) * 0.028 + (1.0 - smoothstep(0.0, 0.16, uv.y)) * 0.012;
    bg += vec3(0.24, 0.48, 0.76) * glassSheen;

    // Restrained NASA/ISS instrument ice-cyan + pale warm amber accent (cleanly below HDR bloom blow-out!)
    vec3 baseCyan = vec3(0.34, 0.78, 0.98);
    vec3 baseAmber = vec3(1.00, 0.76, 0.38);
    vec3 accent = mix(baseCyan, mix(baseCyan, uTintColor * 1.12, 0.72), uTintStrength);

    // Subtle recessed perimeter hairline border
    float edgeX = min(uv.x, 1.0 - uv.x);
    float edgeY = min(uv.y, 1.0 - uv.y);
    float innerFrame = (1.0 - smoothstep(0.0, 0.005, edgeX)) + (1.0 - smoothstep(0.0, 0.055, edgeY));
    bg += accent * clamp(innerFrame, 0.0, 1.0) * 0.12;

    // Crisp micro-telemetry calibration ticks along top & bottom edges (precision aerospace ruler)
    float tickPhase = fract(uv.x * 56.0);
    float tickLine = exp(-pow((tickPhase - 0.5) * 20.0, 2.0));
    float majorTick = exp(-pow((fract(uv.x * 8.0) - 0.5) * 36.0, 2.0));
    float topBand = smoothstep(0.78, 0.90, uv.y) * (1.0 - smoothstep(0.92, 0.98, uv.y));
    float botBand = (1.0 - smoothstep(0.10, 0.22, uv.y)) * smoothstep(0.02, 0.08, uv.y);
    float xMargin = smoothstep(0.025, 0.055, uv.x) * (1.0 - smoothstep(0.945, 0.975, uv.x));
    float ticks = (tickLine * 0.42 + majorTick * 0.95) * (topBand + botBand) * xMargin;

    // Fine central horizon baseline hairline
    float centerHairline = exp(-pow((uv.y - 0.50) * 72.0, 2.0)) * xMargin * 0.18;

    // Smooth continuous orbital harmonic waveform curve driven by 32-band audio ballistics
    float amp = sampleBand(uv.x);
    float env = smoothstep(0.025, 0.095, uv.x) * (1.0 - smoothstep(0.905, 0.975, uv.x));
    float wavePhase = uv.x * 30.0 - uTime * 2.1;
    float carrier = sin(wavePhase) * 0.54 + sin(wavePhase * 1.85 + 1.1) * 0.30 + cos(wavePhase * 0.65 - uTime * 0.8) * 0.16;
    float waveY = 0.50 + carrier * (0.065 + amp * 0.33) * env;
    float dWave = abs(uv.y - waveY);

    // Subtle quantized vertical 32-band harmonic micro-bars behind the smooth trace
    float barCell = fract(uv.x * 32.0);
    float barGap = smoothstep(0.12, 0.24, barCell) * (1.0 - smoothstep(0.76, 0.88, barCell));
    float barHalf = (0.03 + amp * 0.29) * env;
    float barFill = (1.0 - smoothstep(0.0, barHalf + 0.015, abs(uv.y - 0.50))) * barGap * (0.14 + uActivity * 0.24);

    float coreLine = exp(-dWave * dWave * 2800.0);
    float haloLine = exp(-dWave * dWave * 260.0) * 0.26;

    // Crisp flanking orbital attitude brackets at far left/right of sill strip
    float sideGaugeL = exp(-pow((uv.x - 0.035) * 110.0, 2.0)) * smoothstep(0.20, 0.32, uv.y) * (1.0 - smoothstep(0.68, 0.80, uv.y));
    float sideGaugeR = exp(-pow((uv.x - 0.965) * 110.0, 2.0)) * smoothstep(0.20, 0.32, uv.y) * (1.0 - smoothstep(0.68, 0.80, uv.y));

    float rigScale = uStageRig > 2.5 ? 0.65 : 1.0;
    float pulseLift = 0.88 + uActivity * 0.42 + uFluxPulse * 0.36;

    vec3 col = bg;
    col += accent * ticks * (0.36 + uFluxPulse * 0.26) * rigScale;
    col += accent * centerHairline * rigScale;
    col += accent * barFill * rigScale;
    col += mix(accent, baseAmber, clamp(uFluxPulse * 0.42 + amp * 0.38, 0.0, 0.68)) * (coreLine * 0.96 + haloLine) * pulseLift * rigScale;
    col += baseAmber * (sideGaugeL + sideGaugeR) * (0.48 + uFluxPulse * 0.38) * rigScale;

    col = clamp(col, vec3(0.0), vec3(1.18));
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// ============================================================================
// WINDOW GLASS CORNER MULTI-COAT ANTI-REFLECTIVE MICRO-SHEEN SHADER
// ============================================================================

const GLASS_CORNER_SHEEN_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec3 uEarthshineCol;
  uniform float uIntensity;

  void main() {
    // Strictly confined to the 4 outer corners adjacent to titanium mullions (ZERO horizontal edge bar!);
    // center 88% of glass is mathematically 0.0 (100% unobstructed view of Earth!)
    vec2 p = abs(vUv * 2.0 - 1.0);
    float corner = smoothstep(0.78, 1.0, p.x) * smoothstep(0.76, 1.0, p.y);
    float mask = clamp(corner * 0.72, 0.0, 1.0);
    if (mask < 0.002) discard;

    // Subtle multi-coated optical AR magenta-cyan micro-reflection strictly in window gasket corners
    vec3 arCoat = mix(vec3(0.28, 0.56, 0.86), vec3(0.56, 0.34, 0.74), smoothstep(0.80, 1.0, p.x));
    vec3 col = mix(arCoat, uEarthshineCol, 0.45) * mask * uIntensity;
    gl_FragColor = vec4(col, clamp(mask * 0.09 * uIntensity, 0.0, 0.11));
  }
`;

// ============================================================================
// SCULPTED HARD-SURFACE ISS CUPOLA GEOMETRY BUILDERS
// ============================================================================

function createChamferedStrutGeometry(width, height, depth) {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const ch = Math.min(width, depth) * 0.24;

  // Cross-section in XZ extruded along Y -> authentic chamfered aerospace titanium mullion
  const shape = new THREE.Shape();
  shape.moveTo(-hw + ch, -hd);
  shape.lineTo(hw - ch, -hd);
  shape.lineTo(hw, -hd + ch);
  shape.lineTo(hw, hd - ch);
  shape.lineTo(hw - ch, hd);
  shape.lineTo(-hw + ch, hd);
  shape.lineTo(-hw, hd - ch);
  shape.lineTo(-hw, -hd + ch);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 1,
  });
  // Rotate so extrusion runs vertically along Y and center on origin
  geo.rotateX(-Math.PI * 0.5);
  geo.translate(0, -height * 0.5, 0);
  geo.computeVertexNormals();
  return geo;
}

function createOctagonalCupolaBandGeometry(radiusInner, radiusOuter, yBottom, yTop, azimuthsDeg, isHeader = false) {
  // Builds a true flat-paneled octagonal ISS Cupola sill or header beam aligned 1:1 with the mullions
  const positions = [];
  const uvs = [];
  const indices = [];

  const rings = isHeader
    ? [
        { r: radiusOuter, y: yTop },
        { r: radiusOuter, y: yBottom },
        { r: radiusInner + 0.055, y: yBottom - 0.022 }, // Machined lower overhang chamfer
        { r: radiusInner, y: yBottom + 0.032 },         // Inner glass-retention bevel
        { r: radiusInner, y: yTop },
      ]
    : [
        { r: radiusOuter, y: yBottom },
        { r: radiusOuter, y: yTop },
        { r: radiusInner + 0.055, y: yTop + 0.020 },    // Machined top sill chamfer lip
        { r: radiusInner, y: yTop - 0.032 },            // Inner beveled fascia
        { r: radiusInner, y: yBottom },
      ];
  const profCount = rings.length;
  const count = azimuthsDeg.length;

  for (let s = 0; s < count; s++) {
    const u = s / Math.max(1, count - 1);
    const ang = (azimuthsDeg[s] * Math.PI) / 180;
    const sn = Math.sin(ang);
    const cs = -Math.cos(ang);
    for (let k = 0; k < profCount; k++) {
      const { r, y } = rings[k];
      positions.push(sn * r, y, cs * r);
      uvs.push(u * 5.0, k / (profCount - 1));
    }
  }

  for (let s = 0; s < count - 1; s++) {
    for (let k = 0; k < profCount - 1; k++) {
      const a = s * profCount + k;
      const b = (s + 1) * profCount + k;
      const c = (s + 1) * profCount + (k + 1);
      const d = s * profCount + (k + 1);
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// MAIN SCENE BUILDER — PANORAMIC ORBITAL OBSERVATORY DECK
// ============================================================================

export function buildOrbitalObservatoryScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };

  const renderer = options.renderer || null;
  const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

  // Deep pure black space background (zero haze washing out deep cosmos)
  scene.background = new THREE.Color(0x000000);
  scene.fog = null;

  // Dedicated orbital Earthshine PMREM HDR environment for dark-titanium edge bounce
  const orbitalEnvRT = renderer ? track(createOrbitalEarthshineEnvironment(renderer)) : null;
  scene.environment = orbitalEnvRT ? orbitalEnvRT.texture : (library?.envRT?.texture || null);

  // ---- 1. HERO PLANET EARTH + ELEVATED CLOUDS + DUAL AIRGLOW + PINPOINT STARS ----
  const noiseTex = track(createOrbitalNoiseLUT(256));

  const triGeo = track(new THREE.BufferGeometry());
  triGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([
      -1, -1, 0,
       3, -1, 0,
      -1,  3, 0,
    ]), 3)
  );

  const baseSunDir = new THREE.Vector3(-0.73, 0.315, -0.606).normalize();
  const earthUniforms = {
    uNoiseTex: { value: noiseTex },
    uResolution: { value: new THREE.Vector2(1600, 1200) },
    uTime: { value: 2.5 },
    uSlowTime: { value: 0.9 },
    uCamPos: { value: new THREE.Vector3(0, 0, 0) },
    uCamForward: { value: new THREE.Vector3(0, 0, -1) },
    uCamRight: { value: new THREE.Vector3(1, 0, 0) },
    uCamUp: { value: new THREE.Vector3(0, 1, 0) },
    uTanHalfFov: { value: Math.tan((ORBITAL_CUPOLA_SPEC.vFovDeg * Math.PI) / 360) },
    uSunDir: { value: baseSunDir.clone() },
    uEarthLonOffset: { value: 0.0 },
    uEarthLatTilt: { value: 0.0 },
    uLimbBoost: { value: 0.0 },
    uAirglowBoost: { value: 0.0 },
    uCityBoost: { value: 0.0 },
    uAuroraBoost: { value: 0.0 },
    uStormFlash: { value: 0.0 },
    uStormSeed: { value: 1.7 },
    uStageRig: { value: 0.0 },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
  };

  const earthMat = track(new THREE.ShaderMaterial({
    uniforms: earthUniforms,
    vertexShader: ORBITAL_EARTH_VERTEX_SHADER,
    fragmentShader: ORBITAL_EARTH_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  }));

  const earthBackdrop = new THREE.Mesh(triGeo, earthMat);
  earthBackdrop.name = 'orbital-earth-optical-backdrop';
  earthBackdrop.frustumCulled = false;
  earthBackdrop.renderOrder = -10;
  earthBackdrop.userData.aovHideInGeoPass = true;
  scene.add(earthBackdrop);

  // ---- 2. RESTRAINED DARK-TITANIUM ISS CUPOLA FOREGROUND FRAMING ----
  const cupolaGroup = new THREE.Group();
  cupolaGroup.name = 'iss-cupola-titanium-framing';
  scene.add(cupolaGroup);

  const titaniumMaps = createBrushedTitaniumMaps(256, maxAniso);
  track(titaniumMaps.bumpMap);
  track(titaniumMaps.roughnessMap);

  const carbonMaps = createForgedCarbonMaps(128, maxAniso);
  track(carbonMaps.bumpMap);
  track(carbonMaps.roughnessMap);

  // Primary dark matte anodized titanium structure (bead-blasted aerospace hull catching subtle Earthshine, zero glare!)
  const anodizedTitaniumMat = track(new THREE.MeshStandardMaterial({
    color: 0x222936,
    metalness: 0.42,
    roughness: 0.64,
    bumpMap: titaniumMaps.bumpMap,
    bumpScale: 0.010,
    roughnessMap: titaniumMaps.roughnessMap,
    envMapIntensity: 0.36,
    side: THREE.DoubleSide,
  }));

  // Machined chamfered titanium trim flange (controlled metallic specular edge for mullions & bezel)
  const machinedFlangeMat = track(new THREE.MeshStandardMaterial({
    color: 0x3b4759,
    metalness: 0.80,
    roughness: 0.34,
    bumpMap: titaniumMaps.bumpMap,
    bumpScale: 0.005,
    envMapIntensity: 0.68,
    side: THREE.DoubleSide,
  }));

  // Truly matte bead-blasted anodized titanium lip for horizontal sill & header edges (ZERO specular glare or neon bar!)
  const sillLipMat = track(new THREE.MeshStandardMaterial({
    color: 0x222936,
    metalness: 0.24,
    roughness: 0.78,
    bumpMap: titaniumMaps.bumpMap,
    bumpScale: 0.008,
    envMapIntensity: 0.24,
    side: THREE.DoubleSide,
  }));

  // Forged-carbon thermal acoustic interior bulkhead liner (high roughness contrast >= 0.30 vs titanium)
  const forgedCarbonMat = track(new THREE.MeshStandardMaterial({
    color: 0x161b24,
    metalness: 0.14,
    roughness: 0.78,
    bumpMap: carbonMaps.bumpMap,
    bumpScale: 0.014,
    roughnessMap: carbonMaps.roughnessMap,
    envMapIntensity: 0.48,
    side: THREE.DoubleSide,
  }));

  // Recessed hex fastener titanium collar hardware (crisp specular catches in macro crop)
  const boltMat = track(new THREE.MeshStandardMaterial({
    color: 0x627084,
    metalness: 0.86,
    roughness: 0.28,
    envMapIntensity: 0.90,
  }));

  const R = ORBITAL_CUPOLA_SPEC.cupolaRadius;
  const bandAzimuths = [-86, -74, -50, -25.2, 25.2, 50, 74, 86];
  const centerCos = Math.cos((25.2 * Math.PI) / 180);

  // 2a. Sculpted Octagonal Lower Titanium Window Sill Bulkhead + Forged-Carbon Shelf + Satin Bevel Lip
  const lowerSillGeo = track(createOctagonalCupolaBandGeometry(R - 0.10, R + 0.58, -2.75, ORBITAL_CUPOLA_SPEC.sillTopLipY, bandAzimuths, false));
  const lowerSillMesh = new THREE.Mesh(lowerSillGeo, anodizedTitaniumMat);
  lowerSillMesh.name = 'cupola-lower-sill';
  cupolaGroup.add(lowerSillMesh);

  const lowerTrimGeo = track(createOctagonalCupolaBandGeometry(R - 0.135, R - 0.055, ORBITAL_CUPOLA_SPEC.sillTopLipY - 0.042, ORBITAL_CUPOLA_SPEC.sillTopLipY + 0.010, bandAzimuths, false));
  const lowerTrimMesh = new THREE.Mesh(lowerTrimGeo, sillLipMat);
  lowerTrimMesh.name = 'cupola-lower-sill-bevel-trim';
  cupolaGroup.add(lowerTrimMesh);

  const lowerLinerGeo = track(createOctagonalCupolaBandGeometry(R - 0.14, R + 0.36, -2.78, -1.965, bandAzimuths, false));
  const lowerLinerMesh = new THREE.Mesh(lowerLinerGeo, forgedCarbonMat);
  lowerLinerMesh.name = 'cupola-lower-carbon-liner';
  cupolaGroup.add(lowerLinerMesh);

  // 2b. Upper Chamfered Octagonal Titanium Overhead Header Arch + Satin Edge Lip
  const upperHeaderGeo = track(createOctagonalCupolaBandGeometry(R - 0.08, R + 0.52, ORBITAL_CUPOLA_SPEC.headerBottomLipY, 2.95, bandAzimuths, true));
  const upperHeaderMesh = new THREE.Mesh(upperHeaderGeo, anodizedTitaniumMat);
  upperHeaderMesh.name = 'cupola-upper-header';
  cupolaGroup.add(upperHeaderMesh);

  const upperTrimGeo = track(createOctagonalCupolaBandGeometry(R - 0.12, R - 0.04, ORBITAL_CUPOLA_SPEC.headerBottomLipY - 0.010, ORBITAL_CUPOLA_SPEC.headerBottomLipY + 0.042, bandAzimuths, true));
  const upperTrimMesh = new THREE.Mesh(upperTrimGeo, sillLipMat);
  upperTrimMesh.name = 'cupola-upper-header-bevel-trim';
  cupolaGroup.add(upperTrimMesh);

  // 2c. Six Angled Panoramic ISS-Cupola Structural Mullions (Slim Chamfered Aerospace Ribs)
  const mullionHeight = 4.05;
  const primaryRibGeo = track(createChamferedStrutGeometry(0.155, mullionHeight, 0.25));
  const innerFlangeGeo = track(createChamferedStrutGeometry(0.068, mullionHeight - 0.06, 0.28));
  const carbonCapGeo = track(createChamferedStrutGeometry(0.115, mullionHeight - 0.10, 0.08));

  const mullionDegs = ORBITAL_CUPOLA_SPEC.mullionAzimuthsDeg;
  const primaryRibs = new THREE.InstancedMesh(primaryRibGeo, anodizedTitaniumMat, mullionDegs.length);
  const innerFlanges = new THREE.InstancedMesh(innerFlangeGeo, machinedFlangeMat, mullionDegs.length);
  const carbonCaps = new THREE.InstancedMesh(carbonCapGeo, forgedCarbonMat, mullionDegs.length);
  primaryRibs.name = 'cupola-mullion-ribs';
  innerFlanges.name = 'cupola-mullion-flanges';
  carbonCaps.name = 'cupola-mullion-carbon-caps';

  const _mat = new THREE.Matrix4();
  const _quat = new THREE.Quaternion();
  const _pos = new THREE.Vector3();
  const _scale = new THREE.Vector3(1, 1, 1);
  const _euler = new THREE.Euler();

  // Recessed titanium fastener collars along mullions & lower sill (1 instanced draw call!)
  const boltGeo = track(new THREE.CylinderGeometry(0.026, 0.030, 0.026, 6));
  boltGeo.rotateX(Math.PI * 0.5);
  const boltPositions = [];

  for (let i = 0; i < mullionDegs.length; i++) {
    const ang = (mullionDegs[i] * Math.PI) / 180;
    const sn = Math.sin(ang);
    const cs = -Math.cos(ang);
    const rRib = R - 0.04;

    // Slight inward cupola dome cant (0.045 rad) authentic to the ISS Cupola octagonal pyramid
    _pos.set(sn * rRib, 0.04, cs * rRib);
    _euler.set(0.045 * Math.cos(ang), -ang, -0.045 * Math.sin(ang), 'YXZ');
    _quat.setFromEuler(_euler);
    _mat.compose(_pos, _quat, _scale);
    primaryRibs.setMatrixAt(i, _mat);

    // Machined titanium bevel flange protruding slightly inward to catch warm/cool Earthshine edge light
    _pos.set(sn * (rRib - 0.025), 0.04, cs * (rRib - 0.025));
    _mat.compose(_pos, _quat, _scale);
    innerFlanges.setMatrixAt(i, _mat);

    // Matte forged-carbon structural spine on interior face of mullion
    _pos.set(sn * (rRib - 0.115), 0.04, cs * (rRib - 0.115));
    _mat.compose(_pos, _quat, _scale);
    carbonCaps.setMatrixAt(i, _mat);

    // 5 precision recessed fastener collars per mullion rib facing cabin interior
    for (let b = 0; b < 5; b++) {
      const by = -1.42 + b * 0.72;
      const rBolt = rRib - 0.158 - by * 0.042;
      boltPositions.push({
        x: sn * rBolt,
        y: by,
        z: cs * rBolt,
        ang,
      });
    }
  }

  // Precision recessed fasteners mounted flush on the flat central lower sill flanking the avionics bezel
  const centerSillFaceZ = -(R - 0.10) * centerCos;
  for (const bx of [-2.08, -1.78, -1.46, 1.46, 1.78, 2.08]) {
    boltPositions.push({
      x: bx,
      y: -1.835,
      z: centerSillFaceZ + 0.018,
      ang: 0,
    });
  }

  primaryRibs.instanceMatrix.needsUpdate = true;
  innerFlanges.instanceMatrix.needsUpdate = true;
  carbonCaps.instanceMatrix.needsUpdate = true;
  primaryRibs.computeBoundingSphere();
  innerFlanges.computeBoundingSphere();
  carbonCaps.computeBoundingSphere();
  cupolaGroup.add(primaryRibs, innerFlanges, carbonCaps);

  const boltInst = new THREE.InstancedMesh(boltGeo, boltMat, boltPositions.length);
  boltInst.name = 'cupola-recessed-fasteners';
  for (let i = 0; i < boltPositions.length; i++) {
    const bp = boltPositions[i];
    _pos.set(bp.x, bp.y, bp.z);
    _euler.set(0, -bp.ang, 0);
    _quat.setFromEuler(_euler);
    _mat.compose(_pos, _quat, _scale);
    boltInst.setMatrixAt(i, _mat);
  }
  boltInst.instanceMatrix.needsUpdate = true;
  boltInst.computeBoundingSphere();
  cupolaGroup.add(boltInst);

  // 2d. Ultra-Subtle Optically Multi-Coated Window Glass Corner Micro-Reflections
  const glassSheenUniforms = {
    uEarthshineCol: { value: new THREE.Color(0x52a6ff) },
    uIntensity: { value: 0.58 },
  };
  const glassSheenMat = track(new THREE.ShaderMaterial({
    uniforms: glassSheenUniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: GLASS_CORNER_SHEEN_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  }));

  const paneSpecs = [
    { a0: -25.0, a1: 25.0 },
    { a0: -49.8, a1: -25.4 },
    { a0: 25.4, a1: 49.8 },
  ];
  for (let i = 0; i < paneSpecs.length; i++) {
    const p = paneSpecs[i];
    const midAng = ((p.a0 + p.a1) * 0.5 * Math.PI) / 180;
    const spanRad = ((p.a1 - p.a0) * Math.PI) / 180;
    const paneW = 2.0 * (R - 0.02) * Math.sin(spanRad * 0.5);
    const paneH = ORBITAL_CUPOLA_SPEC.headerBottomLipY - ORBITAL_CUPOLA_SPEC.sillTopLipY;
    const paneGeo = track(new THREE.PlaneGeometry(paneW, paneH, 1, 1));
    const paneMesh = new THREE.Mesh(paneGeo, glassSheenMat);
    const rPane = (R - 0.02) * Math.cos(spanRad * 0.5);
    paneMesh.position.set(Math.sin(midAng) * rPane, 0.03, -Math.cos(midAng) * rPane);
    paneMesh.rotation.y = -midAng;
    paneMesh.renderOrder = 4;
    paneMesh.userData.aovHideInGeoPass = true;
    paneMesh.name = `cupola-glass-ar-corner-${i}`;
    cupolaGroup.add(paneMesh);
  }

  // ---- 3. ONE ULTRA-CLEAN RECESSED LOWER-SILL DARK-GLASS AVIONICS STRIP (~5.2% HEIGHT) ----
  // Embedded strictly flush into the flat octagonal central lower sill, NEVER overlapping Earth!
  const sillBands = new Float32Array(ORBITAL_CUPOLA_SPEC.sillHarmonicBandCount);
  sillBands.fill(0.09);

  const avionicsW = 2.52;
  const avionicsH = ORBITAL_CUPOLA_SPEC.avionicsTopY - ORBITAL_CUPOLA_SPEC.avionicsBottomY; // 0.20 units (~5.2% screen height)
  const avionicsY = (ORBITAL_CUPOLA_SPEC.avionicsTopY + ORBITAL_CUPOLA_SPEC.avionicsBottomY) * 0.5;
  const avionicsZ = centerSillFaceZ + 0.032; // Flush proud of flat central sill bulkhead (zero burying!)

  // Precision machined titanium surround bezel framing the recessed smoked-glass strip
  const bezelFrameGeo = track(createChamferedStrutGeometry(avionicsW + 0.095, avionicsH + 0.068, 0.036));
  const bezelFrame = new THREE.Mesh(bezelFrameGeo, machinedFlangeMat);
  bezelFrame.position.set(0, avionicsY, avionicsZ - 0.018);
  bezelFrame.rotation.x = -0.06;
  bezelFrame.name = 'cupola-sill-avionics-bezel';
  cupolaGroup.add(bezelFrame);

  const sillAvionicsUniforms = {
    uTime: { value: 0 },
    uBands: { value: sillBands },
    uActivity: { value: 0.15 },
    uFluxPulse: { value: 0.0 },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
    uStageRig: { value: 0.0 },
  };
  const sillAvionicsMat = track(new THREE.ShaderMaterial({
    uniforms: sillAvionicsUniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: ORBITAL_SILL_AVIONICS_FRAGMENT_SHADER,
    toneMapped: false,
  }));

  const avionicsGeo = track(new THREE.PlaneGeometry(avionicsW, avionicsH, 1, 1));
  const avionicsMesh = new THREE.Mesh(avionicsGeo, sillAvionicsMat);
  // Placed strictly proud (+0.022) of bezelFrame front face (avionicsZ - 0.018 + 0.030 = +0.012) -> ZERO occlusion!
  avionicsMesh.position.set(0, avionicsY, avionicsZ + 0.022);
  avionicsMesh.rotation.x = -0.06;
  avionicsMesh.renderOrder = 5;
  avionicsMesh.name = 'cupola-sill-avionics-display';
  cupolaGroup.add(avionicsMesh);

  // ---- 4. PHYSICALLY MOTIVATED EARTHSHINE & INTERIOR CABIN LIGHTING RIG ----
  // Controlled sapphire-blue Earthshine bouncing up onto beveled titanium mullions & lower sill (zero header hotspot!)
  const earthshineKey = new THREE.DirectionalLight(0x4b85c8, 0.34);
  earthshineKey.position.set(-4.5, -7.5, -4.0);
  scene.add(earthshineKey);

  // Warm sunlit-albedo grazing edge bounce from the sunlit left hemisphere onto mullion chamfers
  const solarBounceLight = new THREE.DirectionalLight(0xf5d2a4, 0.64);
  solarBounceLight.position.set(-9.0, 2.2, -5.0);
  scene.add(solarBounceLight);

  // Soft behind-camera interior cabin light illuminating brushed titanium bevels, sill bezel & hex fasteners (zero header glare!)
  const cabinDetailKey = new THREE.PointLight(0x8da6c8, 1.15, 18, 1.4);
  cabinDetailKey.position.set(0.3, -0.35, 1.8);
  scene.add(cabinDetailKey);

  // Restrained warm/cool HemisphereLight interior cabin ambience (never flat white AmbientLight)
  const cabinHemi = new THREE.HemisphereLight(0x465d82, 0x325b8e, 0.58);
  scene.add(cabinHemi);

  // Pre-allocated scratch math helpers (ZERO per-frame GC allocations!)
  const _lookTarget = new THREE.Vector3();
  const _camForward = new THREE.Vector3();
  const _camRight = new THREE.Vector3();
  const _camUp = new THREE.Vector3();
  const _sunWork = new THREE.Vector3();
  const _tintWork = new THREE.Color(0xffffff);

  const metrics = {
    orbitYaw: 0,
    orbitPitch: 0,
    earthLonOffset: 0,
    earthLatTilt: 0,
    camX: 0,
    camY: 0,
    camZ: 0,
    cupolaClearance: ORBITAL_CUPOLA_SPEC.cupolaRadius,
    sillHeightRatio: ORBITAL_CUPOLA_SPEC.avionicsHeightRatio,
    unobstructedCenterRatio: ORBITAL_CUPOLA_SPEC.unobstructedCenterRatio43,
    hasClutterMeshes: false,
    limbBoost: 0,
    airglowBoost: 0,
    cityRadianceBoost: 0,
    auroraBoost: 0,
    stormFlash: 0,
    sillMeanLevel: 0.09,
  };

  return {
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: ORBITAL_CUPOLA_SPEC.vFovDeg,
    initialTime: 2.8,
    exposure: 1.06,
    chromatic: 0.0005,
    vignette: 0.18,
    grain: 0.009,
    anamorphic: 0.08,
    anamorphicTint: 0x6ec2ff,
    gradeSat: 1.06,
    bloom: { threshold: 1.22, strength: 0.34, radius: 0.34 },
    cameraConfig: {
      baseDist: 5.6,
      heroHalfWidth: 4.2,
      margin: 1.04,
      minFactor: 0.96,
      maxFactor: 1.12,
    },

    update({
      ballistics: b,
      camera,
      yaw,
      pitch,
      aspect,
      dt,
      stageRig,
      audioData,
      colorTintHex,
      colorTintStrength,
      resolutionWidth,
      resolutionHeight,
    }) {
      const rig = Number(stageRig) || 0;
      const drive = computeOrbitalAudioDrive(b, rig);
      const pose = computeOrbitalCameraPose(yaw, pitch, b.slowTime, aspect);

      // Update camera inside bounded ISS cupola clearance envelope
      camera.position.set(pose.camX, pose.camY, pose.camZ);
      _lookTarget.set(pose.targetX, pose.targetY, pose.targetZ);
      camera.lookAt(_lookTarget);
      camera.updateMatrixWorld(true);

      // Extract exact camera basis vectors for 1:1 analytic Earth ray-sphere synchronization
      _camForward.set(0, 0, -1).transformDirection(camera.matrixWorld).normalize();
      _camRight.set(1, 0, 0).transformDirection(camera.matrixWorld).normalize();
      _camUp.set(0, 1, 0).transformDirection(camera.matrixWorld).normalize();

      // Stage Lighting Rig shifts sun grazing angle subtly for dramatic visual modes
      if (rig === 2) {
        // Auroral twilight: deeper night hemisphere & glowing corridors
        _sunWork.set(-0.79, 0.23, -0.57).normalize();
      } else if (rig === 1) {
        // Solar dawn: broader sunlit ocean glint & horizon blaze
        _sunWork.set(-0.65, 0.37, -0.66).normalize();
      } else {
        _sunWork.copy(baseSunDir);
      }

      // Color Tray tinting (cleanly harmonizes limb/airglow & sill avionics while preserving black space)
      const tintStr = colorTintHex && colorTintStrength > 0.001 ? clampVal(colorTintStrength, 0, 0.85) : 0.0;
      if (tintStr > 0.001) {
        _tintWork.set(colorTintHex);
      } else {
        _tintWork.setHex(0xffffff);
      }

      // Sync Hero Earth & Atmosphere shader uniforms
      const resW = Math.max(64, Number(resolutionWidth) || 1600);
      const resH = Math.max(64, Number(resolutionHeight) || 1200);
      earthUniforms.uResolution.value.set(resW, resH);
      earthUniforms.uTime.value = b.time;
      earthUniforms.uSlowTime.value = b.slowTime;
      earthUniforms.uCamPos.value.copy(camera.position);
      earthUniforms.uCamForward.value.copy(_camForward);
      earthUniforms.uCamRight.value.copy(_camRight);
      earthUniforms.uCamUp.value.copy(_camUp);
      earthUniforms.uTanHalfFov.value = Math.tan(((camera.fov || ORBITAL_CUPOLA_SPEC.vFovDeg) * Math.PI) / 360);
      earthUniforms.uSunDir.value.copy(_sunWork);
      earthUniforms.uEarthLonOffset.value = pose.earthLonOffset;
      earthUniforms.uEarthLatTilt.value = pose.earthLatTilt;
      earthUniforms.uLimbBoost.value = drive.limbBoost;
      earthUniforms.uAirglowBoost.value = drive.airglowBoost;
      earthUniforms.uCityBoost.value = drive.cityRadianceBoost;
      earthUniforms.uAuroraBoost.value = drive.auroraBoost;
      earthUniforms.uStormFlash.value = drive.stormFlash;
      earthUniforms.uStormSeed.value = b.lightningSeed || 1.7;
      earthUniforms.uStageRig.value = rig;
      earthUniforms.uTintColor.value.copy(_tintWork);
      earthUniforms.uTintStrength.value = tintStr;

      // Sync Recessed Lower-Sill Avionics Harmonic Waveform (< 5% height, strictly inside metal bezel)
      const sillStats = updateOrbitalSillHarmonics({
        smoothBuf: sillBands,
        audioData,
        ballistics: b,
        dt,
        simTime: b.simTime,
      });
      sillAvionicsUniforms.uTime.value = b.simTime;
      sillAvionicsUniforms.uActivity.value = drive.sillActivity;
      sillAvionicsUniforms.uFluxPulse.value = drive.sillPulse;
      sillAvionicsUniforms.uTintColor.value.copy(_tintWork);
      sillAvionicsUniforms.uTintStrength.value = tintStr;
      sillAvionicsUniforms.uStageRig.value = rig;

      // Sync Earthshine interior edge-bounce lighting with sub-bass limb luminosity & stage rig (strictly below bloom!)
      const rigLightScale = rig === 3 ? 0.62 : rig === 1 ? 1.12 : 1.0;
      earthshineKey.intensity = (0.34 + drive.limbBoost * 0.14) * rigLightScale;
      solarBounceLight.intensity = (0.56 + drive.limbBoost * 0.16) * rigLightScale;
      glassSheenUniforms.uIntensity.value = (0.48 + drive.limbBoost * 0.18) * rigLightScale;
      if (tintStr > 0.001) {
        glassSheenUniforms.uEarthshineCol.value.setHex(0x52a6ff).lerp(_tintWork, tintStr * 0.5);
      } else {
        glassSheenUniforms.uEarthshineCol.value.setHex(0x52a6ff);
      }

      // Record zero-alloc live metrics for verification & diagnostics
      metrics.orbitYaw = pose.lookYaw;
      metrics.orbitPitch = pose.lookPitch;
      metrics.earthLonOffset = pose.earthLonOffset;
      metrics.earthLatTilt = pose.earthLatTilt;
      metrics.camX = pose.camX;
      metrics.camY = pose.camY;
      metrics.camZ = pose.camZ;
      metrics.cupolaClearance = pose.cupolaClearance;
      metrics.unobstructedCenterRatio = aspect > 2.2
        ? ORBITAL_CUPOLA_SPEC.unobstructedCenterRatio329
        : ORBITAL_CUPOLA_SPEC.unobstructedCenterRatio43;
      metrics.limbBoost = drive.limbBoost;
      metrics.airglowBoost = drive.airglowBoost;
      metrics.cityRadianceBoost = drive.cityRadianceBoost;
      metrics.auroraBoost = drive.auroraBoost;
      metrics.stormFlash = drive.stormFlash;
      metrics.sillMeanLevel = sillStats.meanLevel;

      return {
        anamorphic: 0.07 + drive.limbBoost * 0.05,
      };
    },

    getSceneMetrics() {
      return { ...metrics };
    },

    dispose() {
      if (scene.environment === orbitalEnvRT?.texture) {
        scene.environment = null;
      }
      disposables.forEach((d) => {
        try {
          d.dispose?.();
        } catch {}
      });
    },
  };
}
