// ============================================================================
//  SONORA CINEMA 3D — HYDROTHERMAL VENTS & DEEP-SEA BIOLUMINESCENT JELLYFISH
//  Hybrid Cinema Architecture (BBC Blue Planet II Abyssal Lookdev Bar):
//    1. Zero-Polygon High-Precision GLSL3 Raymarched Abyssal Basalt Seafloor &
//       5 Sculpted Multi-Tiered Sulfide Black-Smoker Chimneys writing true
//       gl_FragDepth for pixel-exact 3D occlusion with foreground creatures.
//    2. True 7-Pass GPU Navier-Stokes Solver (fluid-solver.js, buoyant thermal
//       plume profile, warmup(80)) coupled directly into volumetric billowing
//       black-smoker plumes with normalFBO self-shadowing & warm/cool bounce.
//    3. 8 True 3D Sculpted Translucent Bioluminescent Jellyfish (56x28 domed
//       exumbrella bell + 4-leaf internal radial canals/gonads + 4 ruffled oral
//       arms & 16 trailing hydrodynamic silk tentacles), continuous swimming
//       kinematics, smooth sine-eased lifecycle (zero popping), and strict
//       mathematical seafloor/chimney clearance (zero rock clipping).
// ============================================================================

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { NavierStokesSolver } from './fluid-solver.js';

// ============================================================================
// SHARED HYDROTHERMAL GEOLOGY & CHIMNEY CLUSTER LAYOUT (EXACT JS <-> GLSL PARITY)
// ============================================================================
export const HYDROTHERMAL_CHIMNEYS = Object.freeze([
  // Central hero cathedral black smoker (commanding center-left anchor)
  Object.freeze({ id: 0, x: -1.65, z: -4.85, height: 4.95, baseRadius: 1.52, topRadius: 0.36, seed: 1.35, domainX: 0.44 }),
  // Tall twin spire black smoker (center-right hero)
  Object.freeze({ id: 1, x: 2.35, z: -5.95, height: 5.55, baseRadius: 1.66, topRadius: 0.40, seed: 3.10, domainX: 0.58 }),
  // Foreground-left craggy mineral flange vent
  Object.freeze({ id: 2, x: -5.85, z: -6.35, height: 4.35, baseRadius: 1.44, topRadius: 0.34, seed: 5.25, domainX: 0.28 }),
  // Flanking right tiered sulfide spire (opens cleanly on 16:9 / 21:9 / 32:9)
  Object.freeze({ id: 3, x: 6.45, z: -6.75, height: 4.65, baseRadius: 1.48, topRadius: 0.35, seed: 7.40, domainX: 0.74 }),
  // Far-left outer rift ridge chimney (unveiled on 21:9 & 32:9 ultrawide)
  Object.freeze({ id: 4, x: -10.45, z: -8.90, height: 5.20, baseRadius: 1.70, topRadius: 0.38, seed: 9.15, domainX: 0.14 }),
]);

function clampVal(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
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

// ============================================================================
// PURE EXPORTED TERRAIN, COLLISION, LIFECYCLE & CAMERA MATH (NODE UNIT-TESTABLE)
// ============================================================================

/**
 * Exact volcanic abyssal rift seabed heightfield shared 1:1 between the GLSL
 * raymarcher, chimney bases, and jellyfish terrain-clearance guards.
 */
export function getAbyssTerrainHeight(x, z) {
  const riftCenter = Math.sin(z * 0.085) * 2.15;
  const distRift = Math.abs(x - riftCenter);
  const valleyWalls = Math.min(4.85, Math.pow(distRift * 0.145, 1.62) * 3.95);
  const crags = Math.sin(x * 0.36 + z * 0.26) * 0.46
    + Math.cos(x * 0.68 - z * 0.52) * 0.24
    + Math.sin(x * 1.28 + z * 1.12) * 0.12;
  const fissureCut = -Math.exp(-distRift * distRift * 0.36) * 0.58;
  return -3.20 + valleyWalls + crags + fissureCut;
}

/**
 * Computes the combined seafloor + hydrothermal sulfide chimney silhouette height
 * at any world (x, z), including conservative mineral flange envelope margin.
 */
export function getSeafloorAndVentHeight(x, z, chimneys = HYDROTHERMAL_CHIMNEYS) {
  let h = getAbyssTerrainHeight(x, z);
  for (let i = 0; i < chimneys.length; i++) {
    const ch = chimneys[i];
    const baseY = ch.baseY ?? (getAbyssTerrainHeight(ch.x, ch.z) - 0.35);
    const dx = x - ch.x;
    const dz = z - ch.z;
    const r = Math.hypot(dx, dz);
    const maxEnvelopeR = (ch.baseRadius || ch.radius || 1.55) * 1.28;
    if (r < maxEnvelopeR) {
      // Conservative smooth conical + flange tower envelope matching the SDF chimney
      const frac = Math.max(0, 1.0 - r / maxEnvelopeR);
      const topY = baseY + (ch.height || 4.8) + 0.28;
      const towerH = baseY + (topY - baseY) * Math.pow(frac, 0.55);
      if (towerH > h) h = towerH;
    }
  }
  return h;
}

/**
 * Enforces strict 3D clearance for every bioluminescent jellyfish above the volcanic
 * seafloor and outside every hydrothermal sulfide chimney & flange envelope.
 * Guarantees ZERO rock/chimney clipping at every frame.
 */
export function enforceJellyfishClearance(
  x,
  rawY,
  z,
  chimneys = HYDROTHERMAL_CHIMNEYS,
  minTerrainClearance = 1.85,
  bellRadius = 0.72
) {
  const effectiveClearance = Math.max(minTerrainClearance, bellRadius * 1.85);
  let safeX = Number.isFinite(x) ? x : 0;
  let safeZ = Number.isFinite(z) ? z : -2.5;
  let safeY = Number.isFinite(rawY) ? rawY : 1.5;

  // Iterative radial repulsion around every chimney tower & overhanging mineral flange
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < chimneys.length; i++) {
      const ch = chimneys[i];
      const baseR = ch.baseRadius || ch.radius || 1.55;
      const baseY = ch.baseY ?? (getAbyssTerrainHeight(ch.x, ch.z) - 0.35);
      const chTop = baseY + (ch.height || 4.8);
      const dx = safeX - ch.x;
      const dz = safeZ - ch.z;
      const horizDist = Math.hypot(dx, dz);
      // Generous keep-out radius includes wide mineral flange ledges + bell + trailing margin
      const keepOutRad = baseR * 1.25 + bellRadius * 1.85;

      if (horizDist < keepOutRad) {
        if (safeY < chTop + effectiveClearance) {
          if (horizDist > 0.01) {
            const push = (keepOutRad - horizDist) * 1.08;
            safeX += (dx / horizDist) * push;
            safeZ += (dz / horizDist) * push;
          } else {
            safeX += keepOutRad;
          }
        }
      }
    }
  }

  const origFloor = getAbyssTerrainHeight(x, z);
  const finalTerrain = getAbyssTerrainHeight(safeX, safeZ);
  const finalObstacle = getSeafloorAndVentHeight(safeX, safeZ, chimneys);
  safeY = Math.max(
    safeY,
    origFloor + effectiveClearance,
    finalTerrain + effectiveClearance,
    finalObstacle + effectiveClearance
  );

  return {
    x: safeX,
    y: safeY,
    z: safeZ,
    terrainY: finalTerrain,
    obstacleY: finalObstacle,
    clearance: safeY - finalObstacle,
    terrainClearance: safeY - finalTerrain,
  };
}

/**
 * Smooth sine-eased bioluminescent opacity lifecycle (fadeIn >= 2.5s, fadeOut >= 2.5s)
 * combined with smooth pelagic fog attenuation. Strictly C1 continuous -> ZERO popping!
 */
export function computeJellyfishLifecycleAlpha(simTime, phase = 0, cycleSeconds = 26.0, fogFade = 1.0) {
  const period = Math.max(12.0, Number(cycleSeconds) || 26.0);
  const tCycle = (((Number(simTime) || 0) + (Number(phase) || 0) * 3.7) % period + period) % period;
  // Smooth >= 3.2s sine fade-in and >= 3.2s sine fade-out, never dropping fully dead on hero loop
  const fadeDur = 3.6;
  let env = 1.0;
  if (tCycle < fadeDur) {
    const u = tCycle / fadeDur;
    env = 0.24 + 0.76 * (0.5 - 0.5 * Math.cos(u * Math.PI));
  } else if (tCycle > period - fadeDur) {
    const u = (period - tCycle) / fadeDur;
    env = 0.24 + 0.76 * (0.5 - 0.5 * Math.cos(u * Math.PI));
  }
  const breath = 0.90 + 0.10 * Math.sin((Number(simTime) || 0) * 0.42 + (Number(phase) || 0) * 1.9);
  return clampVal(env * breath * clampVal(fogFade, 0, 1), 0.0, 1.0);
}

/**
 * Aspect-calibrated locked-vFov submersible camera framing across 4:3 (1600x1200),
 * 16:9 (1920x1080), 21:9 (3440x1440), and 32:9 super-ultrawide (3840x1080 / 5120x1440).
 * Anchors the central black-smoker chimney cluster, craggy volcanic seafloor, rising
 * CFD plumes, and hero 3D jellyfish squarely in the central-to-lower viewport on t=0.
 */
export function computeUltrawideAbyssCamera(aspect = 16 / 9) {
  const a = clampVal(Number(aspect) || 16 / 9, 0.75, 4.2);
  const wideT = clampVal((a - 1.333) / (3.556 - 1.333), 0.0, 1.0);
  return {
    vFovDeg: 43.0 - wideT * 7.5,       // 43 deg on 4:3 -> 35.5 deg on 32:9 (heroic chimney scale!)
    posY: 0.95 - wideT * 0.28,         // Low cinematic ROV submersible eye-level (~0.95 -> 0.67)
    posZ: 11.4 - wideT * 2.15,         // Draws closer on ultrawide so vents fill 25%..95% vertically!
    lookY: 0.05 - wideT * 0.18,        // Locked strictly onto chimney mid-body & jellyfish corridor
    lookZ: -5.4,
  };
}

/**
 * Continuous Living Idle + Audio DSP drive for Navier-Stokes buoyant plumes,
 * deep-throat mineral ember radiance, and synchronized jellyfish bioluminescence.
 */
export function computeHydrothermalAudioDrive(ballistics = {}, stageRig = 0, ballisticsMode = 'precision') {
  const rig = Number(stageRig) || 0;
  const modeGain = ballisticsMode === 'club' ? 1.18 : ballisticsMode === 'chill' ? 0.86 : 1.0;

  const subBass = clampVal(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
  const bass = clampVal(ballistics.bass ?? subBass, 0, 1.5);
  const mid = clampVal(ballistics.mid ?? 0, 0, 1.5);
  const high = clampVal(ballistics.high ?? 0, 0, 1.5);
  const energy = clampVal(ballistics.energy ?? (bass * 0.55 + mid * 0.30 + high * 0.15), 0, 1.5);
  const flux = clampVal(ballistics.spectralFlux ?? 0, 0, 1.5);
  const incand = clampVal(ballistics.incandescence ?? (0.20 + subBass * 0.45 + energy * 0.35), 0, 1.5);

  // Living Idle stays organically buoyant & alive when silent; Demo Tone surges dramatically!
  const buoyancy = clampVal((0.58 + subBass * 0.56 + energy * 0.24) * modeGain, 0.52, 1.45);
  const plumeForce = clampVal((1.05 + subBass * 1.15 + energy * 0.45) * modeGain, 0.95, 2.85);
  const vorticity = clampVal(19.5 + mid * 9.5 + flux * 13.0, 18.0, 42.0);
  const throatGlow = clampVal((0.62 + subBass * 0.92 + incand * 0.52) * (rig === 3 ? 0.78 : 1.0), 0.45, 2.35);
  const bioPulse = clampVal((0.45 + energy * 1.15 + bass * 0.65) * modeGain, 0.35, 2.40);
  const combSpark = clampVal((0.18 + flux * 1.35 + high * 0.75) * modeGain, 0.15, 2.20);

  return {
    buoyancy,
    plumeForce,
    vorticity,
    throatGlow,
    bioPulse,
    combSpark,
    energy,
    subBass,
    mid,
    high,
    flux,
    modeGain,
  };
}

/**
 * Adaptive raymarch quality budget scaled by FrameTimeGovernor (0..3) and software WebGL.
 */
export function getHydrothermalRaymarchBudget(qualityTier = 0, isSoftwareGl = false) {
  const tier = Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0)));
  if (isSoftwareGl) {
    return { qualityTier: tier, solidSteps: 82, plumeSteps: 24, shadowSteps: 10, jacobiIterations: 12 };
  }
  const table = [
    { qualityTier: 0, solidSteps: 96, plumeSteps: 32, shadowSteps: 12, jacobiIterations: 18 },
    { qualityTier: 1, solidSteps: 84, plumeSteps: 26, shadowSteps: 10, jacobiIterations: 16 },
    { qualityTier: 2, solidSteps: 74, plumeSteps: 22, shadowSteps: 8, jacobiIterations: 14 },
    { qualityTier: 3, solidSteps: 64, plumeSteps: 18, shadowSteps: 6, jacobiIterations: 12 },
  ];
  return table[tier];
}

// ============================================================================
// SEAMLESS PROCEDURAL VALUE-NOISE LUT FOR ULTRA-FAST RAYMARCH MICRO-DETAIL
// ============================================================================
function createAbyssNoiseLUT(size = 256) {
  const data = new Uint8Array(size * size * 4);
  let seed = 0x51a7c9e3;
  const nextByte = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  };
  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    data[idx] = nextByte();
    data[idx + 1] = nextByte();
    data[idx + 2] = nextByte();
    data[idx + 3] = nextByte();
  }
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

// ============================================================================
// GLSL3 RAYMARCHED ABYSSAL SEAFLOOR, BLACK SMOKER CHIMNEYS & CFD PLUMES
// Writes exact gl_FragDepth for pixel-perfect 3D jellyfish depth occlusion!
// ============================================================================
const ABYSS_RAYMARCH_VERT = `
  out vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const ABYSS_RAYMARCH_FRAG = `
  precision highp float;

  in vec2 vUv;
  out vec4 outColor;

  uniform sampler2D uNoiseTex;
  uniform sampler2D uBlueNoiseTex;
  uniform sampler2D uFluidScalar;
  uniform sampler2D uFluidVel;
  uniform sampler2D uFluidNormal;
  uniform float uFluidEncoded;
  uniform float uFluidEncodeRange;

  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSimTime;
  uniform float uThroatGlow;
  uniform float uBioPulse;
  uniform float uEnergy;
  uniform float uStageRig;

  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;
  uniform float uTanHalfFov;
  uniform mat4 uViewProjMatrix;

  uniform vec3 uTintColor;
  uniform float uTintStrength;
  uniform vec3 uJellyLights[4];
  uniform vec3 uJellyCols[4];

  uniform float uSolidSteps;
  uniform float uPlumeSteps;
  uniform float uShadowSteps;

  // 5 Hero Hydrothermal Chimneys: (x, baseY, z, height) & (baseRadius, topRadius, seed, domainX)
  uniform vec4 uChimneyPos[5];
  uniform vec4 uChimneyMeta[5];

  vec3 safeNorm(vec3 v) {
    float l = dot(v, v);
    return l > 1e-8 ? v * inversesqrt(l) : vec3(0.0, 1.0, 0.0);
  }

  // Analytical Interleaved Gradient Noise (IGN) — ZERO coarse texture checkerboard in volumetric plumes!
  float sampleBlueJitter(vec2 fragCoord) {
    return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
  }

  // Fast 3D smooth value noise via seamless 256x256 LUT
  float n3(vec3 x) {
    vec3 p = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (p.xy + vec2(37.0, 17.0) * p.z) + f.xy;
    vec2 rg = texture(uNoiseTex, (uv + 0.5) / 256.0).yx;
    return mix(rg.x, rg.y, f.z);
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    mat3 m = mat3(
       0.80,  0.60,  0.00,
      -0.60,  0.80,  0.00,
       0.00,  0.00,  1.00
    );
    for (int i = 0; i < 4; i++) {
      v += a * n3(p);
      p = m * p * 2.04 + vec3(13.1, 7.4, 5.2);
      a *= 0.48;
    }
    return v;
  }

  // Smooth polynomial minimum (organic basalt-to-sulfide geological fusion!)
  float smin(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / k;
    return min(a, b) - h * h * k * 0.25;
  }

  // Exact volcanic abyssal rift seabed heightfield (1:1 parity with JS getAbyssTerrainHeight!)
  float getAbyssFloorBase(vec2 xz) {
    float riftCenter = sin(xz.y * 0.085) * 2.15;
    float distRift = abs(xz.x - riftCenter);
    float valleyWalls = min(4.85, pow(distRift * 0.145, 1.62) * 3.95);
    float crags = sin(xz.x * 0.36 + xz.y * 0.26) * 0.46
      + cos(xz.x * 0.68 - xz.y * 0.52) * 0.24
      + sin(xz.x * 1.28 + xz.y * 1.12) * 0.12;
    float fissureCut = -exp(-distRift * distRift * 0.36) * 0.58;
    return -3.20 + valleyWalls + crags + fissureCut;
  }

  // Multi-scale jagged pillow-basalt boulders, fractured volcanic steps & rock outcrops
  float getAbyssFloorDetail(vec3 p) {
    float baseH = getAbyssFloorBase(p.xz);
    float n1 = n3(vec3(p.x * 0.52, 0.2, p.z * 0.52));
    float n2 = n3(vec3(p.x * 1.42 + 4.3, 1.4, p.z * 1.42 - 2.1));
    float n3v = n3(vec3(p.x * 3.6 - 1.7, 2.8, p.z * 3.6 + 5.9));
    // Ridged pillow-basalt lava domes + craggy angular fracture relief
    float ridge1 = (1.0 - abs(n1 * 2.0 - 1.0)) * 0.52;
    float ridge2 = (1.0 - abs(n2 * 2.0 - 1.0)) * 0.24;
    float microCrag = (n3v - 0.5) * 0.10;
    return baseH + ridge1 + ridge2 + microCrag - 0.36;
  }

  // Organic multi-tiered beehive black-smoker sulfide chimney SDF (ZERO smooth cylinders or sticks!)
  float sdSulfideChimney(vec3 p, vec4 cPos, vec4 cMeta) {
    vec3 q = p - vec3(cPos.x, cPos.y, cPos.z);
    float h = cPos.w;
    float rBase = cMeta.x;
    float rTop = cMeta.y;
    float seed = cMeta.z;

    // Subtle organic hydrothermal growth lean / curvature
    float hn = clamp(q.y / max(h, 0.1), 0.0, 1.0);
    q.x += sin(hn * 3.6 + seed) * 0.22 * hn;
    q.z += cos(hn * 3.1 + seed * 1.4) * 0.18 * hn;

    float ang = atan(q.z, q.x);
    // Tapering craggy sulfide trunk + secondary side mineral turret shoulder
    float taper = mix(rBase, rTop, pow(hn, 0.72));
    // Tiered beehive hydrothermal mineral flanges (authentic East Pacific Rise / Endeavour shelves!)
    float flangeWave = sin(q.y * 5.2 + seed * 2.0 + sin(ang * 2.0 + seed) * 0.7);
    float flangeLedge = pow(max(0.0, flangeWave), 3.0) * 0.30 * (1.0 - hn * 0.48) * smoothstep(0.08, 0.22, hn);
    // Irregular lobed cross-section + gnarled rock ridges
    float lobe = (0.14 * sin(ang * 3.0 + q.y * 1.15 + seed)
                + 0.09 * cos(ang * 5.0 - q.y * 1.85 + seed * 1.7)) * (1.0 - hn * 0.35);
    float rockNoise = (n3(q * 1.45 + vec3(seed * 3.1)) - 0.5) * 0.28
                    + (n3(q * 3.8 + vec3(seed * 7.3)) - 0.5) * 0.10;

    float rad = max(0.14, taper + flangeLedge + lobe * rBase + rockNoise);
    float radialDist = length(q.xz) - rad;
    // Vertical cap with sunken ragged crater orifice at top
    float topCap = q.y - h + 0.08 * sin(ang * 4.0 + seed);
    float dBody = max(radialDist, topCap);

    // Side parasitic daughter mineral spire fused naturally onto lower-mid flank
    vec3 qSub = q - vec3(cos(seed * 2.1) * rBase * 0.58, h * 0.36, sin(seed * 2.1) * rBase * 0.58);
    float subHn = clamp((qSub.y + h * 0.36) / (h * 0.52), 0.0, 1.0);
    float subRad = mix(rBase * 0.44, rTop * 0.52, subHn) + (n3(qSub * 2.4 + seed) - 0.5) * 0.14;
    float dSub = max(length(qSub.xz) - subRad, qSub.y - h * 0.22);
    dBody = smin(dBody, dSub, 0.34);

    // Carve glowing recessed superheated 400°C throat crater inside chimney apex
    float craterDepth = 0.55;
    float craterR = rTop * 0.62;
    vec3 qCrater = vec3(q.x, q.y - (h - craterDepth * 0.45), q.z);
    float dCrater = length(vec2(length(qCrater.xz) / max(craterR, 0.12), qCrater.y / craterDepth)) * craterR - craterR;
    dBody = max(dBody, -dCrater * 0.85);

    return dBody * 0.62; // Lipschitz-safe distance multiplier
  }

  // Returns vec2(signedDistance, materialId: 0=basalt seafloor, 1=sulfide chimney, 2=recessed vent orifice throat)
  vec2 mapAbyss(vec3 p) {
    float floorH = getAbyssFloorDetail(p);
    // Strict Lipschitz-safe heightfield multiplier (0.44) prevents ALL grazing-angle contour banding!
    float dFloor = (p.y - floorH) * 0.44;

    float dChim = 1e5;
    int nearIdx = 0;
    for (int i = 0; i < 5; i++) {
      vec4 cp = uChimneyPos[i];
      vec2 dXZ = p.xz - cp.xz;
      float boundR = uChimneyMeta[i].x * 2.35;
      float approxXZ = length(dXZ) - boundR;
      if (approxXZ < dChim && p.y < cp.y + cp.w + 1.4) {
        float d = sdSulfideChimney(p, cp, uChimneyMeta[i]);
        if (d < dChim) {
          dChim = d;
          nearIdx = i;
        }
      }
    }

    // Organic fused sulfide talus skirt where chimney meets volcanic basalt floor
    float dScene = smin(dFloor, dChim, 0.46);
    float matId = dChim < dFloor + 0.14 ? 1.0 : 0.0;

    // Strictly recessed inner throat cavity glow (NEVER paints outer rim yellow!)
    if (matId > 0.5) {
      vec4 cp = uChimneyPos[nearIdx];
      float topY = cp.y + cp.w;
      float rApex = length(p.xz - cp.xz);
      if (rApex < uChimneyMeta[nearIdx].y * 0.68 && p.y > topY - 0.58 && p.y < topY - 0.02) {
        matId = 2.0;
      }
    }
    return vec2(dScene, matId);
  }

  vec3 calcNormal(vec3 p, float tDist, float pixelRad) {
    // Pixel-footprint filtered normal step prevents aliasing sparkle in the far rift!
    float eps = max(0.008, tDist * pixelRad * 1.15);
    vec2 e = vec2(eps, -eps);
    return safeNorm(
      e.xyy * mapAbyss(p + e.xyy).x +
      e.yyx * mapAbyss(p + e.yyx).x +
      e.yxy * mapAbyss(p + e.yxy).x +
      e.xxx * mapAbyss(p + e.xxx).x
    );
  }

  // High-frequency crisp volcanic micro-bump normal perturbation attenuated by pixel footprint
  vec3 applyVolcanicMicroBump(vec3 p, vec3 N, float tDist, float pixelRad) {
    float footprint = tDist * pixelRad;
    float microFade = 1.0 - smoothstep(0.015, 0.095, footprint);
    if (microFade <= 0.001) return N;
    float e = 0.035;
    float f0 = fbm3(p * 3.4);
    vec3 grad = vec3(
      fbm3((p + vec3(e, 0.0, 0.0)) * 3.4) - f0,
      fbm3((p + vec3(0.0, e, 0.0)) * 3.4) - f0,
      fbm3((p + vec3(0.0, 0.0, e)) * 3.4) - f0
    ) / e;
    return safeNorm(N - grad * 0.22 * microFade);
  }

  // Soft underwater ambient occlusion (4 SDF taps)
  float calcAO(vec3 p, vec3 N) {
    float occ = 0.0;
    float w = 1.0;
    for (int i = 1; i <= 4; i++) {
      float h = 0.14 * float(i) * float(i);
      float d = mapAbyss(p + N * h).x;
      occ += (h - d) * w;
      w *= 0.55;
    }
    return clamp(1.0 - 1.45 * occ, 0.12, 1.0);
  }

  // Soft directional key shadow along submersible beam
  float calcSoftShadow(vec3 ro, vec3 rd) {
    float res = 1.0;
    float t = 0.14;
    int maxS = int(uShadowSteps);
    for (int i = 0; i < 14; i++) {
      if (i >= maxS) break;
      float h = mapAbyss(ro + rd * t).x;
      res = min(res, 5.5 * h / t);
      t += clamp(h, 0.16, 0.85);
      if (res < 0.04 || t > 11.0) break;
    }
    return clamp(res, 0.12, 1.0);
  }

  // Sample Navier-Stokes buoyant thermal plume field in world 3D around the 5 black smoker orifices
  vec4 samplePlumeFluid(vec3 p, out vec3 outNormal, out float outHeat) {
    // Map world X in [-13.5 .. +10.5] -> u in [0..1], Y relative to orifice -> v in [0..1]
    float totalDens = 0.0;
    float maxHeat = 0.0;
    vec3 accNorm = vec3(0.0, 1.0, 0.0);

    for (int i = 0; i < 5; i++) {
      vec4 cp = uChimneyPos[i];
      vec4 cm = uChimneyMeta[i];
      float topY = cp.y + cp.w;
      float dy = p.y - (topY - 0.15);
      if (dy < -0.1 || dy > 8.6) continue;

      float hn = clamp(dy / 8.5, 0.0, 1.0);
      // Natural ocean current sway + billowing turbulent expansion radius with height
      float swayX = sin(uSimTime * 0.42 + dy * 0.52 + cm.z) * (0.12 + hn * 0.88) + hn * 0.62;
      float swayZ = cos(uSimTime * 0.35 + dy * 0.45 + cm.z * 1.3) * (0.10 + hn * 0.62);
      vec2 rel = vec2(p.x - (cp.x + swayX), p.z - (cp.z + swayZ));

      float plumeRad = cm.y * 0.92 + pow(hn, 0.72) * 2.15;
      float r2 = dot(rel, rel) / max(plumeRad * plumeRad, 0.05);
      if (r2 > 2.4) continue;

      // Project into live Navier-Stokes FBO domain centered on this chimney's plume slot
      float uF = clamp(cm.w + (rel.x / 18.0), 0.02, 0.98);
      float vF = clamp(0.06 + hn * 0.88, 0.02, 0.98);
      vec4 sc = texture(uFluidScalar, vec2(uF, vF));
      vec4 nf = texture(uFluidNormal, vec2(uF, vF));

      // Combine live CFD scalar density with billowing 3D turbulent cauliflower eddies!
      vec3 advP = vec3(rel.x, dy - uSimTime * (1.35 + uEnergy * 0.52), rel.y);
      float billow1 = fbm3(advP * (1.45 - hn * 0.40) + vec3(cm.z * 2.7, 0.0, cm.z));
      float billow2 = n3(advP * 3.1 + vec3(0.0, -uSimTime * 1.8, cm.z * 4.1));
      float cloudShape = billow1 * 0.72 + billow2 * 0.28;
      float cfdDensity = clamp(sc.r * 0.95 + sc.g * 0.65 + sc.a * 0.42, 0.0, 2.0);
      float envelope = exp(-r2 * 1.25) * smoothstep(0.0, 0.045, hn) * smoothstep(1.0, 0.14, hn);

      float dens = envelope * (0.48 + cfdDensity * 1.15) * smoothstep(0.22, 0.72, cloudShape + cfdDensity * 0.28);
      if (dens > 0.002) {
        totalDens += dens;
        float throatHeat = exp(-hn * 7.8) * (0.65 + sc.r * 0.75) * exp(-r2 * 1.5);
        maxHeat = max(maxHeat, throatHeat);
        vec3 nDec = safeNorm(vec3((nf.x * 2.0 - 1.0) * 1.25, (nf.y * 2.0 - 1.0) * 0.85 + 0.30, nf.z));
        accNorm += nDec * dens;
      }
    }

    outNormal = safeNorm(accNorm);
    outHeat = maxHeat;
    return vec4(accNorm, clamp(totalDens, 0.0, 2.4));
  }

  // Abyssal Beer-Lambert exponential light attenuation: red vanishes fast, deep indigo-blue penetrates!
  vec3 beerLambertWater(float dist) {
    return exp(-vec3(0.18, 0.060, 0.035) * max(0.0, dist));
  }

  vec3 getAbyssWaterBg(vec3 rd) {
    float upT = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
    // Authentic 2,500m hadal midnight blue-black pelagic water (BBC Blue Planet II lookdev!)
    vec3 deepTrench = vec3(0.0012, 0.0055, 0.0155);
    vec3 midPelagic = vec3(0.0045, 0.0185, 0.0440);
    vec3 upperGlow  = vec3(0.0105, 0.0410, 0.0880);
    vec3 col = mix(deepTrench, midPelagic, smoothstep(0.18, 0.62, upT));
    col = mix(col, upperGlow, smoothstep(0.56, 0.98, upT) * 0.85);
    // Subtle deep-sea submersible ROV backscatter beam haze
    float cone = pow(max(0.0, dot(rd, safeNorm(vec3(-0.08, 0.32, -0.94)))), 5.0);
    col += vec3(0.008, 0.028, 0.056) * cone * (0.65 + uEnergy * 0.30);
    return col;
  }

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    vec2 ndc = vUv * 2.0 - 1.0;
    float aspect = res.x / res.y;

    vec3 ro = uCamPos;
    vec3 forward = safeNorm(uCamTarget - ro);
    vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, forward);
    vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);

    float pixelRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);
    float jitter = sampleBlueJitter(gl_FragCoord.xy);

    // 1. High-Precision Raymarching of Abyssal Basalt Seafloor & 5 Sulfide Black-Smoker Chimneys
    //    Includes 3-iteration binary bisection refinement to guarantee ZERO contour banding!
    float t = 0.25;
    float tPrev = 0.25;
    float maxT = 36.0;
    bool hitSolid = false;
    float hitMat = 0.0;
    int maxSolid = int(uSolidSteps);

    for (int i = 0; i < 104; i++) {
      if (i >= maxSolid) break;
      vec3 p = ro + rd * t;
      vec2 resMap = mapAbyss(p);
      float eps = max(0.0035, t * pixelRad * 0.42);
      if (resMap.x < eps) {
        // 3-step secant/bisection refinement locks hit cleanly onto exact rock surface
        float lo = tPrev;
        float hi = t;
        for (int b = 0; b < 3; b++) {
          float mid = 0.5 * (lo + hi);
          vec2 rm = mapAbyss(ro + rd * mid);
          if (rm.x < eps) {
            hi = mid;
            hitMat = rm.y;
          } else {
            lo = mid;
          }
        }
        t = hi;
        hitSolid = true;
        break;
      }
      tPrev = t;
      t += resMap.x;
      if (t > maxT) break;
    }

    vec3 bgCol = getAbyssWaterBg(rd);
    vec3 col = bgCol;
    float sceneDepth = maxT;

    // Submersible ROV twin tungsten-halogen headlamps + faint cold pelagic rim
    vec3 keyDir = safeNorm(vec3(-0.32, 0.68, 0.66));
    vec3 rimDir = safeNorm(vec3(0.45, 0.72, -0.52));
    vec3 keyCol = uStageRig > 2.5 ? vec3(0.62, 0.78, 0.96) : vec3(1.25, 1.04, 0.82);

    if (hitSolid) {
      sceneDepth = t;
      vec3 p = ro + rd * t;
      vec3 Ngeom = calcNormal(p, t, pixelRad);
      vec3 N = applyVolcanicMicroBump(p, Ngeom, t, pixelRad);
      vec3 V = -rd;
      float ao = pow(calcAO(p, Ngeom), 1.42);
      float sh = calcSoftShadow(p + Ngeom * 0.045, keyDir);

      float grain = fbm3(p * 1.45);
      float micro = fbm3(p * 5.2);
      float riftCenter = sin(p.z * 0.085) * 2.15;
      float distRift = abs(p.x - riftCenter);

      // Authentic abyssal mid-ocean ridge geology: dark obsidian-charcoal pillow basalt + warm rust iron-sulfide + pale anhydrite
      vec3 basalt = mix(vec3(0.011, 0.015, 0.022), vec3(0.042, 0.048, 0.056), grain * 0.68 + micro * 0.32);
      vec3 sulfideOchre = vec3(0.22, 0.115, 0.046) * (0.62 + micro * 0.74);
      vec3 anhydriteCrust = vec3(0.32, 0.29, 0.24) * (0.68 + micro * 0.56);

      vec3 albedo = basalt;
      float specRough = 0.52;

      if (hitMat > 0.5) {
        // Black smoker sulfide tower: dark pyrite/chalcopyrite charcoal flanks + rust ochre + pale cream anhydrite flange shelves
        float ledgeMask = smoothstep(0.36, 0.86, N.y) * (0.50 + 0.50 * micro);
        float heightCrust = smoothstep(-0.6, 2.0, p.y) * (0.40 + 0.60 * grain);
        albedo = mix(vec3(0.026, 0.024, 0.024), sulfideOchre, 0.44 + 0.38 * grain);
        albedo = mix(albedo, anhydriteCrust, clamp(ledgeMask * 0.52 + heightCrust * 0.24, 0.0, 0.66));
        specRough = 0.42;
      } else {
        // Volcanic pillow-basalt seafloor with iron-oxide hydrothermal sediment staining along rift floor
        float sedMask = smoothstep(6.8, 0.9, distRift) * smoothstep(0.34, 0.82, grain);
        albedo = mix(basalt, sulfideOchre * 0.62, sedMask * 0.54);
        float matPatch = smoothstep(0.70, 0.88, grain) * smoothstep(5.0, 1.4, distRift) * smoothstep(0.48, 0.85, N.y);
        albedo = mix(albedo, anhydriteCrust * 0.48, matPatch * 0.42);
        specRough = 0.58;
      }

      // High-contrast ROV documentary illumination (deep obsidian crevices + crisp warm headlamp highlights!)
      float diffKey = max(0.0, dot(N, keyDir)) * sh;
      float diffRim = max(0.0, dot(N, rimDir));
      vec3 H = safeNorm(keyDir + V);
      float spec = pow(max(0.0, dot(N, H)), mix(16.0, 44.0, 1.0 - specRough)) * sh * (0.26 + 0.42 * micro);
      float fres = pow(1.0 - max(0.0, dot(N, V)), 4.2);

      // Focused submersible spotlight cone illuminates hero chimneys & foreground basalt while outer rift fades into abyssal dark
      float beamDist = length(p - ro);
      float rovSpot = exp(-beamDist * 0.068) * smoothstep(0.50, 0.96, dot(rd, forward));

      vec3 lit = albedo * (
        vec3(0.014, 0.042, 0.082) * (0.30 + 0.70 * max(0.0, N.y)) * ao
        + keyCol * diffKey * (0.72 + rovSpot * 2.15)
        + vec3(0.06, 0.22, 0.44) * diffRim * 0.48 * ao
      );
      lit += keyCol * spec * (0.28 + rovSpot * 1.15);
      lit += vec3(0.018, 0.072, 0.135) * fres * ao * 0.45;

      // Restrained warm amber-orange 400°C superheated glow localized right around chimney throats
      vec3 thermalBounce = vec3(0.0);
      for (int i = 0; i < 5; i++) {
        vec4 cp = uChimneyPos[i];
        vec3 ventApex = vec3(cp.x, cp.y + cp.w - 0.10, cp.z);
        vec3 toVent = ventApex - p;
        float dv = length(toVent);
        float att = 1.0 / (1.0 + dv * dv * 0.75);
        float ndl = max(0.08, dot(N, toVent / max(dv, 0.001)));
        thermalBounce += vec3(1.35, 0.38, 0.07) * att * ndl * uThroatGlow * 0.85;
      }
      lit += albedo * thermalBounce * 1.65;

      // Deep-throat 400°C molten mineral core strictly recessed inside chimney orifices!
      if (hitMat > 1.5) {
        float throatPulse = 0.82 + 0.18 * sin(uSimTime * 2.2 + p.x * 1.7);
        lit += vec3(2.35, 0.56, 0.09) * uThroatGlow * throatPulse * (0.65 + 0.35 * micro);
      } else if (hitMat < 0.5) {
        // Hair-thin deep tectonic ember fissure strictly in deepest rift cracks
        float crack = abs(p.x - riftCenter + sin(p.z * 0.52) * 0.78);
        float crackMask = exp(-crack * 11.0) * smoothstep(-2.55, -3.40, p.y) * smoothstep(0.35, 0.74, micro);
        lit += vec3(1.45, 0.34, 0.05) * crackMask * uThroatGlow * 0.62;
      }

      // Cool bioluminescent bounce light cast onto dark basalt & sulfide chimneys by passing 3D jellyfish!
      for (int j = 0; j < 4; j++) {
        vec3 toJ = uJellyLights[j] - p;
        float dj = length(toJ);
        float jAtt = 1.0 / (1.0 + dj * dj * 0.22);
        float jNdl = max(0.0, dot(N, toJ / max(dj, 0.001)));
        lit += albedo * uJellyCols[j] * jAtt * (0.32 + 0.68 * jNdl) * (0.68 + uBioPulse * 0.62);
      }

      // True exponential underwater Beer-Lambert light absorption + deep hadal scattering veil!
      vec3 transmittance = beerLambertWater(t);
      vec3 inScatter = bgCol * (vec3(1.0) - transmittance) * 1.08;
      col = lit * transmittance + inScatter;

      // Write TRUE perspective hardware depth so 3D jellyfish are pixel-perfectly occluded behind chimneys & ridges!
      vec4 clipPos = uViewProjMatrix * vec4(p, 1.0);
      gl_FragDepth = clamp((clipPos.z / clipPos.w) * 0.5 + 0.5, 0.0, 0.99999);
    } else {
      gl_FragDepth = 0.99999;
    }

    // 2. Volumetric Raymarching of Buoyant Navier-Stokes Black-Smoker Thermal Plumes
    //    Tight Z-slab intersection cuts raymarch step size by ~3x for silky zero-artifact smoke billows!
    float invRdz = abs(rd.z) > 1e-4 ? (1.0 / rd.z) : 1e4;
    float tzA = (-2.2 - ro.z) * invRdz;
    float tzB = (-11.8 - ro.z) * invRdz;
    float tStart = max(1.5, min(tzA, tzB));
    float tEnd = min(sceneDepth, max(tzA, tzB));

    if (tEnd > tStart + 0.15) {
      int pSteps = int(uPlumeSteps);
      float stepLen = (tEnd - tStart) / float(pSteps);
      vec3 plumeAccum = vec3(0.0);
      float plumeTrans = 1.0;

      for (int s = 0; s < 36; s++) {
        if (s >= pSteps || plumeTrans < 0.03) break;
        float tm = tStart + (float(s) + jitter) * stepLen;
        vec3 mp = ro + rd * tm;
        if (mp.y < -2.4 || mp.y > 10.2) continue;

        vec3 pNorm;
        float pHeat;
        vec4 pSample = samplePlumeFluid(mp, pNorm, pHeat);
        float dens = pSample.a;

        if (dens > 0.006) {
          // Volumetric self-shadowing from Navier-Stokes normalFBO + ROV directional rim
          float ndlKey = clamp(dot(pNorm, keyDir) * 0.5 + 0.5, 0.0, 1.0);
          float ndlTop = clamp(pNorm.y * 0.5 + 0.5, 0.0, 1.0);
          // Authentic BLACK SMOKER dense dark iron-sulfide billowing charcoal-slate soot (high contrast against pelagic blue!)
          vec3 sootDark = vec3(0.005, 0.009, 0.016);
          vec3 sootLit  = vec3(0.042, 0.062, 0.088);
          vec3 sootBase = mix(sootDark, sootLit, pow(ndlKey, 1.35) * 0.72 + ndlTop * 0.28);

          // Dramatic localized warm amber 400°C throat under-lighting inside billowing base of plume
          vec3 throatScatter = vec3(1.95, 0.52, 0.09) * pHeat * uThroatGlow * (0.95 + 0.45 * (1.0 - ndlTop));

          // Subtle bioluminescent cyan/violet bounce light from nearby 3D jellyfish grazing the smoke edges!
          vec3 jellyBounce = vec3(0.0);
          for (int j = 0; j < 4; j++) {
            vec3 dJ = uJellyLights[j] - mp;
            float dist2 = dot(dJ, dJ);
            jellyBounce += uJellyCols[j] * (1.0 / (1.0 + dist2 * 0.22)) * (0.24 + 0.24 * uBioPulse);
          }

          vec3 sampleCol = (sootBase + throatScatter + jellyBounce * 0.52) * beerLambertWater(tm * 0.55);
          // Beer-Lambert optical thickness: dense billowing black-smoker core occludes distant blue water!
          float alpha = 1.0 - exp(-dens * stepLen * 1.42);
          plumeAccum += plumeTrans * sampleCol * alpha;
          plumeTrans *= (1.0 - alpha);
        }
      }

      col = col * plumeTrans + plumeAccum;
    }

    // 3. Subtle suspended abyssal marine-snow glints in the submersible beam
    vec3 snowGrid = (ro + rd * min(sceneDepth * 0.65, 10.5)) * 3.1 + vec3(0.0, -uSimTime * 0.14, 0.0);
    float snowSpec = pow(max(0.0, n3(snowGrid) * n3(snowGrid * 2.3 + 4.1)), 12.0);
    col += vec3(0.14, 0.36, 0.56) * snowSpec * (0.38 + uEnergy * 0.30);

    // Subtle Color Tray accent atmosphere lift (keeps deep hadal ink-blue abyss pure!)
    if (uTintStrength > 0.001) {
      vec3 tintedHaze = mix(vec3(1.0), uTintColor * 1.15, uTintStrength * 0.22);
      col *= mix(vec3(1.0), tintedHaze, 0.38);
    }

    // Hard NaN/Inf & negative guard
    col = max(col, vec3(0.0));
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    outColor = vec4(col, 1.0);
  }
`;

// ============================================================================
// TRUE 3D SCULPTED BIOLUMINESCENT JELLYFISH GEOMETRIES (ZERO LOW-POLY / SPRITES)
// ============================================================================

/**
 * High-subdivision parametric sculpted 3D jellyfish exumbrella bell (56 radial x 28 vertical)
 * with authentic organic dome curvature, 16-lobed scalloped lappet margin, and curled velarium lip.
 */
function createSculptedJellyfishBellGeometry() {
  const radSegs = 56;
  const verSegs = 28;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let iy = 0; iy <= verSegs; iy++) {
    const v = iy / verSegs; // 0 = softly rounded medusa apex dome, 1 = delicate flared scalloped velarium margin
    // Graceful Blue Planet II Chrysaora / Atolla domed umbrella profile (NOT boxy cylinder walls!)
    const theta = v * Math.PI * 0.56;
    const flare = v > 0.82 ? Math.pow((v - 0.82) / 0.18, 1.5) * 0.08 : 0.0;
    const baseR = Math.pow(Math.sin(theta), 0.86) * 0.96 - flare;
    const baseY = Math.pow(Math.max(0, Math.cos(theta)), 0.78) * 0.68 - 0.06 - (v > 0.86 ? (v - 0.86) * 0.35 : 0.0);
    const marginMask = Math.pow(Math.max(0, (v - 0.60) / 0.40), 1.5);

    for (let ix = 0; ix <= radSegs; ix++) {
      const u = ix / radSegs;
      const phi = u * Math.PI * 2.0;
      // 16 delicate scalloped lappet lobes along the bell margin + 8 gentle radial canal ribs
      const lappet = 1.0 + 0.062 * Math.cos(phi * 16.0) * marginMask + 0.024 * Math.cos(phi * 8.0) * Math.sin(v * Math.PI);
      const r = Math.max(0.002, baseR * lappet);
      const y = baseY - 0.042 * Math.abs(Math.sin(phi * 8.0)) * marginMask;

      const x = Math.cos(phi) * r;
      const z = Math.sin(phi) * r;
      positions.push(x, y, z);
      normals.push(x, y + 0.35, z);
      uvs.push(u, v);
    }
  }

  const stride = radSegs + 1;
  for (let iy = 0; iy < verSegs; iy++) {
    for (let ix = 0; ix < radSegs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Delicate sculpted 4-leaf clover horseshoe gonads & lacy radial ring nestled high inside
 * the gelatinous medusa dome (48x18 segments — translucent organic anatomy, NOT a solid egg!).
 */
function createJellyfishInternalOrgansGeometry() {
  const radSegs = 48;
  const verSegs = 18;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iy = 0; iy <= verSegs; iy++) {
    const v = iy / verSegs; // 0 = upper petal ring, 1 = tapered manubrium frill stem
    const theta = v * Math.PI;
    // Sculpted 4-petal flattened umbrella ring nestled high inside the dome (y ~ 0.05..0.38)
    const ringProfile = Math.sin(theta) * (0.42 * (1.0 - v * 0.35)) + 0.08 * (1.0 - v);
    const y = 0.24 + Math.cos(theta) * 0.16 - v * 0.14;

    for (let ix = 0; ix <= radSegs; ix++) {
      const u = ix / radSegs;
      const phi = u * Math.PI * 2.0;
      // Distinct 4-leaf horseshoe gonad petals + gentle lacy ruffle
      const clover = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.cos(phi * 4.0), 1.65);
      const ruffle = 1.0 + 0.08 * Math.sin(phi * 16.0 + v * 6.0);
      const r = Math.max(0.004, ringProfile * clover * ruffle);
      positions.push(Math.cos(phi) * r, y, Math.sin(phi) * r);
      uvs.push(u, v);
    }
  }

  const stride = radSegs + 1;
  for (let iy = 0; iy < verSegs; iy++) {
    for (let ix = 0; ix < radSegs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 4 wide ruffled translucent oral arms + 16 ultra-fine marginal silk fishing tentacles
 * merged into a single high-segment (34 vertical segments each!) BufferGeometry.
 * Zero stiff sticks — vertex shader drives continuous phase-lagged 3D hydrodynamic waves!
 */
function createJellyfishAppendagesGeometry() {
  const positions = [];
  const uvs = [];     // u = side (-1..+1 -> 0..1), v = length fraction 0..1
  const meta = [];    // x = strand seed [0..1], y = isOralArm (1 or 0), z = radial angle
  const indices = [];
  let vOff = 0;

  const addStrand = ({ ringR, length, halfWidth, angle, segs, seed, isOral }) => {
    const bx = Math.cos(angle) * ringR;
    const bz = Math.sin(angle) * ringR;
    const tx = -Math.sin(angle);
    const tz = Math.cos(angle);
    const rx = Math.cos(angle);
    const rz = Math.sin(angle);

    for (let s = 0; s <= segs; s++) {
      const v = s / segs;
      const y = (isOral ? 0.04 : -0.18) - v * length;
      // Ruffled frill modulation on oral arms vs silky taper on fine marginal tentacles
      const widthScale = isOral
        ? (0.55 + 0.45 * Math.sin(v * Math.PI * 0.92)) * (1.0 - v * 0.72) * (1.0 + 0.34 * Math.sin(v * 26.0 + seed * 6.28))
        : (1.0 - v * 0.84);
      const w = halfWidth * Math.max(0.08, widthScale);

      // Gentle helical twist along ribbon so ruffled oral arms look truly volumetric from every angle
      const twist = isOral ? (v * 5.2 + seed * 6.28) : (v * 2.1 + seed * 6.28);
      const ct = Math.cos(twist);
      const st = Math.sin(twist);
      const wx = (tx * ct + rx * st) * w;
      const wz = (tz * ct + rz * st) * w;

      positions.push(bx - wx, y, bz - wz);
      positions.push(bx + wx, y, bz + wz);
      uvs.push(0.0, v, 1.0, v);
      meta.push(seed, isOral ? 1.0 : 0.0, angle, seed, isOral ? 1.0 : 0.0, angle);
    }

    for (let s = 0; s < segs; s++) {
      const i0 = vOff + s * 2;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const i3 = i0 + 3;
      indices.push(i0, i2, i1, i1, i2, i3);
    }
    vOff += (segs + 1) * 2;
  };

  // 4 ruffled translucent oral arms descending from central manubrium
  for (let k = 0; k < 4; k++) {
    addStrand({
      ringR: 0.15,
      length: 2.55 + (k % 2) * 0.34,
      halfWidth: 0.175,
      angle: (k / 4) * Math.PI * 2.0 + 0.35,
      segs: 34,
      seed: k / 4,
      isOral: true,
    });
  }

  // 20 ultra-fine gossamer silk marginal tentacles trailing gracefully from bell lappet rim
  for (let k = 0; k < 20; k++) {
    const frac = k / 20;
    addStrand({
      ringR: 0.72 + 0.05 * Math.sin(k * 2.1),
      length: 2.10 + 0.92 * Math.abs(Math.sin(k * 1.7 + 0.4)),
      halfWidth: 0.015,
      angle: frac * Math.PI * 2.0,
      segs: 28,
      seed: frac,
      isOral: false,
    });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// FLUID-SOLVER BUOYANT BLACK-SMOKER EMITTER CONFIGURATION (ZERO MOUSE NEEDED)
// ============================================================================
function configureHydrothermalPlumeEmitters(solver, simTime, drive) {
  solver.resetEmitters();
  const force = drive.plumeForce;
  const swirl = 0.55 + drive.energy * 0.45;

  for (let i = 0; i < HYDROTHERMAL_CHIMNEYS.length; i++) {
    const ch = HYDROTHERMAL_CHIMNEYS[i];
    const osc = Math.sin(simTime * (1.8 + i * 0.25) + ch.seed);
    const sway = Math.cos(simTime * (1.1 + i * 0.18) + ch.seed * 1.7);
    solver.setEmitter(i, {
      x: ch.domainX + sway * 0.012,
      y: 0.09,
      radius: 0.044 + (i < 2 ? 0.010 : 0.0),
      fx: sway * 0.55 * swirl,
      fy: (2.35 + 0.45 * osc) * force,
      temp: 1.35 + drive.subBass * 0.65,
      dyeR: 1.48 * (0.85 + drive.energy * 0.35),
      dyeG: 1.12 * (0.80 + drive.mid * 0.32),
      dyeB: 0.0,
      dyeA: 0.95,
      active: 1.0,
    });
  }

  // Emitter 5: Ambient mid-water abyssal cross-current shear eddy keeping plumes curling organically
  const eddyX = 0.50 + Math.sin(simTime * 0.42) * 0.32;
  const eddyY = 0.56 + Math.cos(simTime * 0.36) * 0.14;
  solver.setEmitter(5, {
    x: eddyX,
    y: eddyY,
    radius: 0.085,
    fx: Math.cos(simTime * 0.55) * 1.15 * swirl,
    fy: 0.85 * force,
    temp: 0.55,
    dyeR: 0.32,
    dyeG: 0.45,
    dyeB: 0.0,
    dyeA: 0.35,
    active: 1.0,
  });
}

// ============================================================================
// MAIN SCENE BUILDER: HYBRID RAYMARCHED VENTS + CFD PLUMES + 3D JELLYFISH
// ============================================================================
export function buildHydrothermalVentsScene(scene, library, options = {}) {
  const { renderer = null, qualityTier = 0, isSoftwareGl = false } = options || {};
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  scene.background = new THREE.Color(0x01060f);
  scene.fog = null;

  // 1. True 7-Pass GPU Navier-Stokes Buoyant Thermal Plume Solver (fluid-solver.js)
  const solver = new NavierStokesSolver(renderer, {
    profile: 'ink',
    aspect: 1.6,
    qualityTier,
    isSoftwareGl: Boolean(isSoftwareGl),
    baseVelHeight: 224,
    dyeMultiplier: 1.75,
    jacobiIterations: 18,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
  });

  const noiseTex = track(createAbyssNoiseLUT(256));
  const blueNoiseTex = library?.blueNoise || noiseTex;

  // Precompute exact grounded chimney world baseY (seated tightly into volcanic basalt floor)
  const chimneyMeta = HYDROTHERMAL_CHIMNEYS.map((ch) => ({
    ...ch,
    baseY: getAbyssTerrainHeight(ch.x, ch.z) - 0.35,
  }));
  const chimneyPosArr = chimneyMeta.map((c) => new THREE.Vector4(c.x, c.baseY, c.z, c.height));
  const chimneyMetaArr = chimneyMeta.map((c) => new THREE.Vector4(c.baseRadius, c.topRadius, c.seed, c.domainX));

  let activeBudget = getHydrothermalRaymarchBudget(qualityTier, isSoftwareGl);
  let lastDrive = computeHydrothermalAudioDrive({ energy: 0, bass: 0, mid: 0, high: 0, simTime: 2.5 }, 0, 'precision');
  let lastResolutionW = 1600;
  let lastResolutionH = 1200;

  // 2. Fullscreen GLSL3 Raymarch Pass (Basalt Seafloor + 5 Black-Smoker Chimneys + CFD Plumes + gl_FragDepth!)
  const triGeo = track(new THREE.BufferGeometry());
  triGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
  );

  const jellyLightPositions = [
    new THREE.Vector3(-3.6, 1.4, -2.6),
    new THREE.Vector3(0.4, 1.8, -2.2),
    new THREE.Vector3(4.1, 1.3, -3.1),
    new THREE.Vector3(-7.6, 2.0, -4.6),
  ];
  const jellyLightColors = [
    new THREE.Color(0x28e4ff),
    new THREE.Color(0xc848ff),
    new THREE.Color(0x3a9cff),
    new THREE.Color(0x2ef4b8),
  ];

  const abyssUniforms = {
    uNoiseTex: { value: noiseTex },
    uBlueNoiseTex: { value: blueNoiseTex },
    uFluidScalar: { value: solver.scalarTexture },
    uFluidVel: { value: solver.velocityTexture },
    uFluidNormal: { value: solver.normalTexture },
    uFluidEncoded: { value: solver.encodedMode ? 1.0 : 0.0 },
    uFluidEncodeRange: { value: solver.encodeRange },
    uResolution: { value: new THREE.Vector2(1600, 1200) },
    uTime: { value: 2.5 },
    uSimTime: { value: 2.5 },
    uThroatGlow: { value: 0.72 },
    uBioPulse: { value: 0.55 },
    uEnergy: { value: 0.0 },
    uStageRig: { value: 0.0 },
    uCamPos: { value: new THREE.Vector3(0.0, 0.85, 10.6) },
    uCamTarget: { value: new THREE.Vector3(0.0, 0.0, -5.4) },
    uTanHalfFov: { value: Math.tan((40 * Math.PI) / 360) },
    uViewProjMatrix: { value: new THREE.Matrix4() },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
    uJellyLights: { value: jellyLightPositions },
    uJellyCols: { value: jellyLightColors },
    uSolidSteps: { value: activeBudget.solidSteps },
    uPlumeSteps: { value: activeBudget.plumeSteps },
    uShadowSteps: { value: activeBudget.shadowSteps },
    uChimneyPos: { value: chimneyPosArr },
    uChimneyMeta: { value: chimneyMetaArr },
  };

  const abyssMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: abyssUniforms,
    vertexShader: ABYSS_RAYMARCH_VERT,
    fragmentShader: ABYSS_RAYMARCH_FRAG,
    depthTest: false,
    depthWrite: true,
    toneMapped: false,
  }));

  const abyssMesh = new THREE.Mesh(triGeo, abyssMat);
  abyssMesh.frustumCulled = false;
  abyssMesh.renderOrder = 0;
  scene.add(abyssMesh);

  const syncFluidBindings = () => {
    abyssUniforms.uFluidScalar.value = solver.scalarTexture;
    abyssUniforms.uFluidVel.value = solver.velocityTexture;
    abyssUniforms.uFluidNormal.value = solver.normalTexture;
    abyssUniforms.uFluidEncoded.value = solver.encodedMode ? 1.0 : 0.0;
    abyssUniforms.uFluidEncodeRange.value = solver.encodeRange;
  };

  // Immediate warmup(80) on init so t=0 displays full billowing black-smoker thermal plumes!
  if (renderer) {
    solver.setDynamicParams({ buoyancy: 0.68, vorticityStrength: 21.0, swirlStrength: 0.14 });
    const initSteps = isSoftwareGl ? 64 : 80;
    solver.warmup(renderer, initSteps, (s, _i, _tot, t) => {
      const wDrive = computeHydrothermalAudioDrive({ bass: 0.38, mid: 0.34, high: 0.25, energy: 0.34, simTime: t + 1.0 }, 0, 'precision');
      configureHydrothermalPlumeEmitters(s, t + 1.0, wDrive);
    }, 1 / 48);
    syncFluidBindings();
  }

  // 3. 8 True 3D Sculpted Bioluminescent Hero Jellyfish (Blue Planet II Translucent Lookdev)
  const bellGeo = track(createSculptedJellyfishBellGeometry());
  const organGeo = track(createJellyfishInternalOrgansGeometry());
  const appendGeo = track(createJellyfishAppendagesGeometry());

  const jellyPalettes = [
    { core: 0x18c4ff, rim: 0x76f6ff, organ: 0x42e8ff, accent: 0xa45eff }, // Electric Sapphire & Cyan
    { core: 0x8e44ff, rim: 0xff78e8, organ: 0xff52c8, accent: 0x52e8ff }, // Abyssal Violet & Magenta
    { core: 0x2692ff, rim: 0x7cd8ff, organ: 0x62b4ff, accent: 0xc278ff }, // Pelagic Cerulean
    { core: 0x16e8b4, rim: 0x8effe0, organ: 0x38ffd0, accent: 0x48a8ff }, // Bioluminescent Aquamarine
  ];

  // Curated open pelagic corridor: every hero jellyfish enjoys crisp 3D & 2D breathing room around all 5 chimneys!
  const jellySpecs = [
    { cx: -3.55, cz: -1.95, baseY: 1.25, radX: 1.25, radZ: 0.85, speed: 0.22, phase: 0.35, cycle: 28, scale: 0.92, pal: 0 },
    { cx: -0.25, cz: -1.40, baseY: 1.95, radX: 1.05, radZ: 0.80, speed: 0.19, phase: 1.65, cycle: 30, scale: 1.04, pal: 1 },
    { cx: 4.35,  cz: -2.45, baseY: 1.35, radX: 1.25, radZ: 0.90, speed: 0.24, phase: 2.85, cycle: 26, scale: 0.88, pal: 2 },
    { cx: -0.95, cz: -7.85, baseY: 2.75, radX: 1.45, radZ: 1.00, speed: 0.18, phase: 4.10, cycle: 29, scale: 0.74, pal: 3 },
    { cx: -7.95, cz: -3.45, baseY: 1.68, radX: 1.55, radZ: 1.10, speed: 0.20, phase: 0.95, cycle: 27, scale: 0.94, pal: 3 },
    { cx: 8.35,  cz: -3.80, baseY: 1.65, radX: 1.60, radZ: 1.05, speed: 0.21, phase: 3.45, cycle: 31, scale: 0.90, pal: 0 },
    { cx: -11.4, cz: -5.20, baseY: 2.15, radX: 1.75, radZ: 1.20, speed: 0.17, phase: 5.05, cycle: 28, scale: 0.86, pal: 1 },
    { cx: 11.6,  cz: -5.10, baseY: 2.05, radX: 1.75, radZ: 1.15, speed: 0.18, phase: 2.25, cycle: 29, scale: 0.84, pal: 2 },
  ];

  const jellyEntries = jellySpecs.map((js, idx) => {
    const pal = jellyPalettes[js.pal % jellyPalettes.length];
    const group = new THREE.Group();
    scene.add(group);

    // A. Translucent Gelatinous Exumbrella Bell Shader (Fresnel glass rim + 8 comb-row wave bioluminescence!)
    const bellMat = track(new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uPhase: { value: js.phase },
        uOpacity: { value: 1.0 },
        uCoreCol: { value: new THREE.Color(pal.core) },
        uRimCol: { value: new THREE.Color(pal.rim) },
        uAccentCol: { value: new THREE.Color(pal.accent) },
        uTintColor: { value: new THREE.Color(0xffffff) },
        uTintStrength: { value: 0.0 },
        uBioPulse: { value: 0.55 },
        uCombSpark: { value: 0.25 },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uPhase;
        uniform float uBioPulse;
        varying vec2 vUv;
        varying vec3 vObjPos;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying float vWave;
        void main() {
          vUv = uv;
          vec3 p = position;
          // Traveling harmonic swimming contraction wave propagating from apex down to bell margin!
          float margin = smoothstep(0.18, 1.0, uv.y);
          float swimCycle = uTime * 2.15 + uPhase * 1.9 - uv.y * 1.55;
          float pulse = sin(swimCycle);
          vWave = 0.5 + 0.5 * pulse;

          float radialExpand = 1.0 + pulse * (0.16 + 0.04 * min(1.2, uBioPulse)) * margin;
          p.x *= radialExpand;
          p.z *= radialExpand;
          p.y *= 1.0 - sin(uTime * 2.15 + uPhase * 1.9) * 0.095;
          p.y += cos(swimCycle) * 0.038 * margin;

          vObjPos = p;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          vWorldNorm = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform float uTime;
        uniform float uPhase;
        uniform float uOpacity;
        uniform vec3 uCoreCol;
        uniform vec3 uRimCol;
        uniform vec3 uAccentCol;
        uniform vec3 uTintColor;
        uniform float uTintStrength;
        uniform float uBioPulse;
        uniform float uCombSpark;
        varying vec2 vUv;
        varying vec3 vObjPos;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying float vWave;

        void main() {
          vec3 N = normalize(gl_FrontFacing ? vWorldNorm : -vWorldNorm);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

          // Physical gelatinous exumbrella Schlick Fresnel (glassy-transparent center, crisp glowing rim!)
          float fres = 0.04 + 0.96 * pow(1.0 - ndotv, 2.35);
          float phi = atan(vObjPos.z, vObjPos.x);

          // 8 delicate radial comb-row canals carrying traveling bioluminescent wave pulses
          float combMask = pow(0.5 + 0.5 * cos(phi * 8.0), 6.0) * smoothstep(0.06, 0.25, vUv.y);
          float travelWave = pow(0.5 + 0.5 * sin(vUv.y * 9.5 - uTime * 3.8 + uPhase * 2.0), 3.0);
          float combFlicker = 0.45 + 0.55 * sin(vUv.y * 28.0 - uTime * 7.5 + phi * 4.0);
          float combGlow = combMask * (0.35 + travelWave * 1.15 + combFlicker * uCombSpark * 0.75);

          // Scalloped lappet margin bioluminescent ring + subtle apex dome scatter
          float marginRing = exp(-pow((vUv.y - 0.91) * 14.0, 2.0));
          float subScatter = smoothstep(0.95, 0.15, vUv.y) * (0.28 + 0.32 * vWave);

          vec3 coreC = mix(uCoreCol, uTintColor * 1.15, uTintStrength * 0.62);
          vec3 rimC  = mix(uRimCol,  mix(uRimCol, uTintColor * 1.35, 0.75), uTintStrength * 0.70);
          vec3 accC  = mix(uAccentCol, uTintColor * 1.25, uTintStrength * 0.55);

          // Deep glassy mesoglea body + HDR bioluminescent rim & comb-row flares (> 1.3 bloom threshold!)
          vec3 glassBody = coreC * (0.14 + subScatter * 0.28);
          vec3 rimLight = rimC * fres * (1.28 + uBioPulse * 0.72);
          vec3 combLight = mix(rimC, accC, 0.45) * combGlow * (0.85 + uBioPulse * 0.78);
          vec3 lappetLight = rimC * marginRing * (1.35 + uBioPulse * 0.85);
          // Specular wet gelatinous highlight from submersible ROV headlamp
          vec3 L = normalize(vec3(-0.35, 0.72, 0.60));
          vec3 H = normalize(L + V);
          float spec = pow(max(0.0, dot(N, H)), 48.0) * 0.55;

          vec3 col = glassBody + rimLight + combLight + lappetLight + vec3(0.75, 0.92, 1.0) * spec;

          // Match underwater Beer-Lambert distance absorption so distant jellyfish integrate seamlessly!
          float dist = length(cameraPosition - vWorldPos);
          vec3 waterAtt = exp(-vec3(0.11, 0.042, 0.026) * max(0.0, dist - 2.0));
          col *= waterAtt;

          // Glassy translucent center (~0.14 alpha) rising cleanly to luminous rim (~0.88 alpha)
          float alpha = clamp((0.12 + fres * 0.74 + combGlow * 0.34 + marginRing * 0.42) * uOpacity, 0.0, 0.96);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    }));

    // B. Internal 4-Leaf Clover Glowing Radial Canals & Gonads Core (HDR Bioluminescent Heart!)
    const organMat = track(new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPhase: { value: js.phase },
        uOpacity: { value: 1.0 },
        uOrganCol: { value: new THREE.Color(pal.organ) },
        uAccentCol: { value: new THREE.Color(pal.accent) },
        uTintColor: { value: new THREE.Color(0xffffff) },
        uTintStrength: { value: 0.0 },
        uBioPulse: { value: 0.55 },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uPhase;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        void main() {
          vUv = uv;
          vec3 p = position;
          float breathe = 1.0 + sin(uTime * 2.15 + uPhase * 1.9 + 0.35) * 0.08;
          p.xz *= breathe;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          vWorldNorm = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform float uTime;
        uniform float uPhase;
        uniform float uOpacity;
        uniform vec3 uOrganCol;
        uniform vec3 uAccentCol;
        uniform vec3 uTintColor;
        uniform float uTintStrength;
        uniform float uBioPulse;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        void main() {
          vec3 N = normalize(gl_FrontFacing ? vWorldNorm : -vWorldNorm);
          vec3 V = normalize(cameraPosition - vWorldPos);
          // Delicate lacy translucent 4-leaf clover horseshoe gonads (soft Fresnel edge, NEVER a solid opaque egg!)
          float ndv = abs(dot(N, V));
          float lacyRim = pow(1.0 - ndv, 1.45) * 0.82 + 0.18 * ndv;
          float petalRib = 0.55 + 0.45 * pow(0.5 + 0.5 * cos(vUv.x * 25.1327), 2.0);
          float heartPulse = 0.76 + 0.24 * sin(uTime * 2.15 + uPhase * 1.9);
          vec3 c1 = mix(uOrganCol, uTintColor * 1.35, uTintStrength * 0.65);
          vec3 c2 = mix(uAccentCol, uTintColor * 1.15, uTintStrength * 0.55);
          vec3 col = mix(c1, c2, vUv.y * 0.70) * lacyRim * petalRib * heartPulse * (0.78 + uBioPulse * 0.68);
          float dist = length(cameraPosition - vWorldPos);
          col *= exp(-vec3(0.11, 0.042, 0.026) * max(0.0, dist - 2.0));
          float alpha = clamp(lacyRim * petalRib * 0.42 * uOpacity, 0.0, 0.72);
          gl_FragColor = vec4(col * uOpacity, alpha);
        }
      `,
    }));

    // C. Flowing 4 Ruffled Oral Arms + 16 Trailing Silk Tentacles (Phase-Lagged 3D Hydrodynamic Sway!)
    const appendMat = track(new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPhase: { value: js.phase },
        uOpacity: { value: 1.0 },
        uCoreCol: { value: new THREE.Color(pal.core) },
        uRimCol: { value: new THREE.Color(pal.rim) },
        uAccentCol: { value: new THREE.Color(pal.accent) },
        uTintColor: { value: new THREE.Color(0xffffff) },
        uTintStrength: { value: 0.0 },
        uBioPulse: { value: 0.55 },
        uVelDrift: { value: new THREE.Vector3(0, 0, 0) },
      },
      vertexShader: `
        attribute vec3 aMeta;
        uniform float uTime;
        uniform float uPhase;
        uniform vec3 uVelDrift;
        varying vec2 vUv;
        varying float vIsOral;
        varying float vSeed;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vSeed = aMeta.x;
          vIsOral = aMeta.y;
          float v = uv.y;
          vec3 p = position;

          // Match marginal attachment contraction with bell swimming pulse
          float bellSync = sin(uTime * 2.15 + uPhase * 1.9 - 1.35);
          float attachPull = (1.0 - smoothstep(0.0, 0.25, v));
          p.x *= 1.0 + bellSync * 0.14 * attachPull * (1.0 - vIsOral * 0.65);
          p.z *= 1.0 + bellSync * 0.14 * attachPull * (1.0 - vIsOral * 0.65);

          // Smooth phase-lagged 3D hydrodynamic current + swimming wake wave displacement!
          float lag = v * (vIsOral > 0.5 ? 4.4 : 5.6);
          float amp = pow(v, 1.28) * (vIsOral > 0.5 ? 0.36 : 0.56);
          float waveA = uTime * 2.05 - lag + uPhase * 1.6 + vSeed * 6.283;
          float waveB = uTime * 1.45 - lag * 0.78 + uPhase + aMeta.z;

          p.x += sin(waveA) * amp + cos(waveB) * amp * 0.38 - uVelDrift.x * pow(v, 1.4) * 0.55;
          p.z += cos(waveA * 0.88 + 0.6) * amp * 0.86 + sin(waveB) * amp * 0.32 - uVelDrift.z * pow(v, 1.4) * 0.55;
          p.y += sin(waveA * 0.7) * 0.06 * v;

          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform float uTime;
        uniform float uPhase;
        uniform float uOpacity;
        uniform vec3 uCoreCol;
        uniform vec3 uRimCol;
        uniform vec3 uAccentCol;
        uniform vec3 uTintColor;
        uniform float uTintStrength;
        uniform float uBioPulse;
        varying vec2 vUv;
        varying float vIsOral;
        varying float vSeed;
        varying vec3 vWorldPos;

        void main() {
          float v = vUv.y;
          // Cross-ribbon ruffled edge highlight (bright silky frill margins on oral arms!)
          float edge = abs(vUv.x * 2.0 - 1.0);
          float frill = vIsOral > 0.5
            ? (0.28 + 0.72 * pow(edge, 1.6)) * (0.68 + 0.32 * sin(v * 34.0 + vSeed * 12.0))
            : (1.0 - edge * edge * 0.55);

          // Traveling bioluminescent spark nodes streaming down the filaments
          float nodes = 0.55 + 0.45 * pow(0.5 + 0.5 * sin(v * 18.0 - uTime * 3.4 + vSeed * 18.0), 4.0);
          float lenFade = smoothstep(0.0, 0.06, v) * pow(1.0 - v, vIsOral > 0.5 ? 1.15 : 1.45);

          vec3 cCore = mix(uCoreCol, uTintColor * 1.2, uTintStrength * 0.60);
          vec3 cRim  = mix(uRimCol,  uTintColor * 1.35, uTintStrength * 0.68);
          vec3 cAcc  = mix(uAccentCol, uTintColor * 1.25, uTintStrength * 0.55);

          vec3 col = mix(cRim, mix(cCore, cAcc, v * 0.65), v) * frill * nodes * (0.72 + uBioPulse * 0.68);
          float dist = length(cameraPosition - vWorldPos);
          col *= exp(-vec3(0.11, 0.042, 0.026) * max(0.0, dist - 2.0));

          float alpha = lenFade * frill * (vIsOral > 0.5 ? 0.56 : 0.44) * uOpacity;
          gl_FragColor = vec4(col * lenFade * uOpacity, alpha);
        }
      `,
    }));

    const organMesh = new THREE.Mesh(organGeo, organMat);
    organMesh.renderOrder = 10;
    const appendMesh = new THREE.Mesh(appendGeo, appendMat);
    appendMesh.renderOrder = 12;
    const bellMesh = new THREE.Mesh(bellGeo, bellMat);
    bellMesh.renderOrder = 14;

    group.add(organMesh, appendMesh, bellMesh);
    group.scale.setScalar(js.scale);

    return {
      spec: js,
      group,
      bellMat,
      organMat,
      appendMat,
      idx,
      prevPos: new THREE.Vector3(js.cx, js.baseY, js.cz),
      lastAlpha: 1.0,
      lastClearance: 2.0,
    };
  });

  // 4. Foreground Drifting Bioluminescent Marine Snow Micro-Particulates (1 draw call, depth-tested!)
  const rng = mulberry32(7419);
  const SNOW_COUNT = isSoftwareGl ? 320 : 680;
  const snowGeo = track(new THREE.BufferGeometry());
  const snowPos = new Float32Array(SNOW_COUNT * 3);
  const snowSeed = new Float32Array(SNOW_COUNT);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPos[i * 3] = (rng() - 0.5) * 32.0;
    snowPos[i * 3 + 1] = -2.2 + rng() * 9.5;
    snowPos[i * 3 + 2] = 6.5 - rng() * 19.0;
    snowSeed[i] = rng();
  }
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(snowSeed, 1));

  const snowMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uBioPulse: { value: 0.5 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: `
      attribute float aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vSeed = aSeed;
        vec3 p = position;
        p.y = mod(p.y + 2.4 - uTime * (0.08 + aSeed * 0.06), 9.6) - 2.4;
        p.x += sin(uTime * 0.35 + aSeed * 18.0) * 0.32;
        p.z += cos(uTime * 0.28 + aSeed * 14.0) * 0.24;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.5, -mv.z);
        vAlpha = smoothstep(22.0, 4.0, dist) * (0.28 + 0.42 * sin(uTime * 1.6 + aSeed * 25.0) * 0.5 + 0.22);
        gl_PointSize = clamp((14.0 + aSeed * 14.0) * uPixelRatio / dist, 1.2, 4.2);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uBioPulse;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 14.0);
        vec3 col = mix(vec3(0.45, 0.72, 0.92), vec3(0.55, 0.92, 1.0), vSeed) * (0.65 + uBioPulse * 0.35);
        gl_FragColor = vec4(col, soft * vAlpha * 0.55);
      }
    `,
  }));
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.renderOrder = 18;
  scene.add(snowPoints);

  const _lookTarget = new THREE.Vector3();
  const _velVec = new THREE.Vector3();
  let lastMinClearance = 2.0;
  let maxAlphaStepObserved = 0.0;

  return {
    scaleTier: SCALE_TIERS.TIER_2_FLUID,
    vFovDeg: 40,
    initialTime: 2.6,
    exposure: 1.08,
    chromatic: 0.0007,
    vignette: 0.24,
    grain: 0.010,
    anamorphic: 0.09,
    anamorphicTint: 0x52e8ff,
    bloom: { threshold: 1.32, strength: 0.36, radius: 0.34 },
    cameraConfig: {
      baseDist: 11.4,
      heroHalfWidth: 10.2,
      margin: 1.06,
      minFactor: 0.85,
      maxFactor: 1.25,
    },

    warmup(ren, steps = 80, audioData = null, opts = {}) {
      if (!ren) return;
      const tier = opts.qualityTier ?? qualityTier;
      const sw = opts.isSoftwareGl ?? Boolean(isSoftwareGl);
      solver.syncBudget(ren, { aspect: 1.6, qualityTier: tier, isSoftwareGl: sw });
      const b0 = audioData?.bass ?? 0.42;
      const m0 = audioData?.mid ?? 0.36;
      const h0 = audioData?.high ?? 0.28;
      const e0 = audioData?.rmsLin ?? 0.36;
      const warmSteps = Math.max(48, Math.min(120, Math.round(Number(steps) || 80)));
      solver.warmup(ren, warmSteps, (s, _i, _tot, t) => {
        const wDrive = computeHydrothermalAudioDrive({ bass: b0, mid: m0, high: h0, energy: e0, simTime: t + 1.0 }, 0, 'precision');
        configureHydrothermalPlumeEmitters(s, t + 1.0, wDrive);
      }, 1 / 48);
      syncFluidBindings();
    },

    update({
      ballistics: b,
      camera,
      yaw = 0,
      pitch = 0,
      aspect = 16 / 9,
      pixelRatio = 1,
      dt = 1 / 60,
      stageRig = 0,
      ballisticsMode = 'precision',
      pointer = null,
      qualityTier: liveTier,
      colorTintHex,
      colorTintStrength,
      resolutionWidth,
      resolutionHeight,
    }) {
      const tier = Number.isFinite(liveTier) ? liveTier : qualityTier;
      activeBudget = getHydrothermalRaymarchBudget(tier, isSoftwareGl);
      abyssUniforms.uSolidSteps.value = activeBudget.solidSteps;
      abyssUniforms.uPlumeSteps.value = activeBudget.plumeSteps;
      abyssUniforms.uShadowSteps.value = activeBudget.shadowSteps;

      if (resolutionWidth > 0 && resolutionHeight > 0) {
        lastResolutionW = resolutionWidth;
        lastResolutionH = resolutionHeight;
        abyssUniforms.uResolution.value.set(resolutionWidth, resolutionHeight);
      }

      const t = b.simTime;
      const safeDt = Math.max(0.004, Math.min(0.05, Number(dt) || 1 / 60));
      const drive = computeHydrothermalAudioDrive(b, stageRig, ballisticsMode);
      lastDrive = drive;

      abyssUniforms.uTime.value = b.time;
      abyssUniforms.uSimTime.value = t;
      abyssUniforms.uThroatGlow.value = drive.throatGlow;
      abyssUniforms.uBioPulse.value = drive.bioPulse;
      abyssUniforms.uEnergy.value = drive.energy;
      abyssUniforms.uStageRig.value = Number(stageRig) || 0;

      // Drive Navier-Stokes buoyant thermal plume emitters continuously every frame (ZERO mouse needed!)
      configureHydrothermalPlumeEmitters(solver, t, drive);
      if (pointer && pointer.active > 0.01) {
        solver.setPointerWake({
          x: pointer.u,
          y: pointer.v,
          dx: pointer.du * 4.5,
          dy: pointer.dv * 4.5,
          radius: 0.045,
          active: Math.min(0.55, pointer.active),
          dyeR: 0.35,
          dyeG: 0.45,
          dyeB: 0.0,
          dyeA: 0.30,
        });
      }
      solver.setDynamicParams({
        buoyancy: drive.buoyancy,
        vorticityStrength: drive.vorticity,
        advectScale: 0.90 + drive.energy * 0.25,
      });

      const hasTint = Boolean(colorTintHex && colorTintStrength > 0.001);
      const tintStr = hasTint ? clampVal(colorTintStrength, 0, 0.85) : 0.0;
      if (hasTint) {
        abyssUniforms.uTintColor.value.set(colorTintHex);
      } else {
        abyssUniforms.uTintColor.value.setHex(0xffffff);
      }
      abyssUniforms.uTintStrength.value = tintStr;

      // Locked ultrawide-calibrated ROV submersible camera (4:3 -> 16:9 -> 21:9 -> 32:9 @ 5K!)
      const camFrame = computeUltrawideAbyssCamera(aspect);
      if (camera && Math.abs(camera.fov - camFrame.vFovDeg) > 0.04) {
        camera.fov = camFrame.vFovDeg;
        camera.updateProjectionMatrix();
      }
      const orbX = Math.sin(b.slowTime * 0.11) * 1.15 + yaw * 3.8;
      const orbY = clampVal(camFrame.posY + Math.cos(b.slowTime * 0.09) * 0.16 + pitch * 1.65, -0.35, 3.2);
      const camZ = camFrame.posZ;
      const targetX = yaw * 2.1;
      const targetY = camFrame.lookY + pitch * 1.15;
      const targetZ = camFrame.lookZ;

      if (camera) {
        camera.position.set(orbX, orbY, camZ);
        _lookTarget.set(targetX, targetY, targetZ);
        camera.lookAt(_lookTarget);
        camera.updateMatrixWorld(true);
        abyssUniforms.uViewProjMatrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      }
      abyssUniforms.uCamPos.value.set(orbX, orbY, camZ);
      abyssUniforms.uCamTarget.value.set(targetX, targetY, targetZ);
      abyssUniforms.uTanHalfFov.value = Math.tan(((camera?.fov || camFrame.vFovDeg) * Math.PI) / 360);

      // Update 8 true 3D sculpted bioluminescent jellyfish (continuous swimming + strict clearance + smooth lifecycle!)
      let minClear = 999;
      for (let i = 0; i < jellyEntries.length; i++) {
        const j = jellyEntries[i];
        const sp = j.spec;
        const ang = t * sp.speed + sp.phase;
        // Upward propulsion burst synced cleanly to bell contraction cycle
        const swimThrust = Math.sin(t * 2.15 + sp.phase * 1.9 - 0.65);

        const rawX = sp.cx + Math.sin(ang) * sp.radX + Math.sin(ang * 0.5) * 0.35;
        const rawZ = sp.cz + Math.cos(ang * 0.76) * sp.radZ;
        const rawY = sp.baseY + Math.sin(ang * 1.18) * 0.68 + swimThrust * 0.12;

        const bellRadius = 0.94 * sp.scale;
        const safe = enforceJellyfishClearance(rawX, rawY, rawZ, chimneyMeta, 1.85, bellRadius);
        j.lastClearance = safe.clearance;
        if (safe.clearance < minClear) minClear = safe.clearance;

        // Instantaneous velocity vector for natural body pitch/bank & trailing tentacle wake
        _velVec.set(
          (safe.x - j.prevPos.x) / safeDt,
          (safe.y - j.prevPos.y) / safeDt,
          (safe.z - j.prevPos.z) / safeDt
        );
        j.prevPos.set(safe.x, safe.y, safe.z);
        j.group.position.set(safe.x, safe.y, safe.z);

        // Organic buoyant bank & pitch leaning gently into swim direction
        j.group.rotation.z = clampVal(-Math.cos(ang) * 0.22 - _velVec.x * 0.04, -0.34, 0.34);
        j.group.rotation.x = clampVal(Math.sin(ang * 0.76) * 0.14 + _velVec.z * 0.04, -0.26, 0.26);
        j.group.rotation.y = ang * 0.28 + sp.phase;

        // Smooth pelagic fog attenuation & continuous sine-eased lifecycle (ZERO sudden popping!)
        const camDist = Math.hypot(safe.x - orbX, safe.y - orbY, safe.z - camZ);
        const fogFade = clampVal(1.0 - Math.max(0, camDist - 15.0) / 14.0, 0.15, 1.0);
        const alpha = computeJellyfishLifecycleAlpha(t, sp.phase, sp.cycle, fogFade);
        const dAlpha = Math.abs(alpha - j.lastAlpha);
        if (dAlpha > maxAlphaStepObserved && t > 0.1) maxAlphaStepObserved = dAlpha;
        j.lastAlpha = alpha;

        j.bellMat.uniforms.uTime.value = t;
        j.bellMat.uniforms.uOpacity.value = alpha;
        j.bellMat.uniforms.uBioPulse.value = drive.bioPulse;
        j.bellMat.uniforms.uCombSpark.value = drive.combSpark;
        j.bellMat.uniforms.uTintStrength.value = tintStr;
        if (hasTint) j.bellMat.uniforms.uTintColor.value.set(colorTintHex);

        j.organMat.uniforms.uTime.value = t;
        j.organMat.uniforms.uOpacity.value = alpha;
        j.organMat.uniforms.uBioPulse.value = drive.bioPulse;
        j.organMat.uniforms.uTintStrength.value = tintStr;
        if (hasTint) j.organMat.uniforms.uTintColor.value.set(colorTintHex);

        j.appendMat.uniforms.uTime.value = t;
        j.appendMat.uniforms.uOpacity.value = alpha;
        j.appendMat.uniforms.uBioPulse.value = drive.bioPulse;
        j.appendMat.uniforms.uTintStrength.value = tintStr;
        j.appendMat.uniforms.uVelDrift.value.set(
          clampVal(_velVec.x, -1.5, 1.5),
          clampVal(_velVec.y, -1.0, 1.0),
          clampVal(_velVec.z, -1.5, 1.5)
        );
        if (hasTint) j.appendMat.uniforms.uTintColor.value.set(colorTintHex);

        // Feed the 4 closest hero jellyfish positions & colors into the raymarcher for real bounce lighting!
        if (i < 4) {
          jellyLightPositions[i].set(safe.x, safe.y, safe.z);
          const pal = jellyPalettes[sp.pal % jellyPalettes.length];
          jellyLightColors[i].setHex(pal.rim);
          if (hasTint) jellyLightColors[i].lerp(abyssUniforms.uTintColor.value, tintStr * 0.65);
        }
      }
      lastMinClearance = minClear;

      snowMat.uniforms.uTime.value = t;
      snowMat.uniforms.uBioPulse.value = drive.bioPulse;
      snowMat.uniforms.uPixelRatio.value = Math.min(2.0, pixelRatio || 1.0);

      return {
        anamorphic: 0.08 + drive.bioPulse * 0.06,
      };
    },

    preRender(ren, _cam, { qualityTier: liveTier = 0, isSoftwareGl: sw = false, dt = 1 / 60, time = 0 } = {}) {
      const reallocated = solver.syncBudget(ren, { aspect: 1.6, qualityTier: liveTier, isSoftwareGl: sw });
      if (reallocated) {
        solver.warmup(ren, sw ? 56 : 80, (s, _i, _tot, t) => {
          configureHydrothermalPlumeEmitters(s, t + 1.0, lastDrive);
        }, 1 / 48);
      }
      solver.step(ren, dt, time);
      syncFluidBindings();
    },

    getFluidTelemetry() {
      return solver.getTelemetry();
    },

    getSceneMetrics() {
      const fluid = solver.getTelemetry();
      return {
        pipeline: 'hybrid-raymarch-cfd-3d-jellyfish',
        chimneyCount: chimneyMeta.length,
        jellyCount: jellyEntries.length,
        minJellyClearance: Number(lastMinClearance.toFixed(3)),
        zeroRockClipping: lastMinClearance >= 1.5,
        maxAlphaStep: Number(maxAlphaStepObserved.toFixed(5)),
        cfdGrid: [fluid.velWidth, fluid.velHeight],
        cfdDyeGrid: [fluid.dyeWidth, fluid.dyeHeight],
        jacobiIterations: fluid.jacobiIterations,
        cfdStepCount: fluid.stepCount,
        solidSteps: activeBudget.solidSteps,
        plumeSteps: activeBudget.plumeSteps,
        resolution: [lastResolutionW, lastResolutionH],
        chimneysWorld: chimneyMeta.map((c) => ({ x: c.x, baseY: Number(c.baseY.toFixed(2)), topY: Number((c.baseY + c.height).toFixed(2)), z: c.z })),
        jelliesWorld: jellyEntries.map((j) => ({
          x: Number(j.group.position.x.toFixed(2)),
          y: Number(j.group.position.y.toFixed(2)),
          z: Number(j.group.position.z.toFixed(2)),
          scale: j.spec.scale,
          alpha: Number(j.lastAlpha.toFixed(3)),
          clearance: Number(j.lastClearance.toFixed(3)),
        })),
      };
    },

    dispose() {
      solver.dispose();
      disposables.forEach((d) => d.dispose?.());
    },
  };
}
