// ============================================================================
//  SONORA — SUPERCELL MESOCYCLONE & ANVIL CLOUD (100% ZERO-POLYGON CFD + VOLUMETRIC 3D)
// ============================================================================
//  Architecture:
//  - Single clip-space fullscreen triangle (ZERO polygon cloud meshes, billboard cards,
//    or cracked basalt ground planes!)
//  - True 7-pass GPU Navier-Stokes Solver (fluid-solver.js, `storm` profile, 1:1
//    aspect-isotropic mesocyclone grid, warmup(80) on init/capture) driven CONTINUOUSLY
//    every frame by Living Idle + AudioBallisticsDriver + Spectral Flux (NEVER waiting
//    on mouse movement; pointer wake is strictly optional subtle additive turbulence).
//  - True 3D Volumetric Cloud Raymarching (40–64 blue-noise jittered steps dynamically
//    scaled by FrameTimeGovernor) sampling live Navier-Stokes velocity, scalar density,
//    and curl/shear FBOs to twist, shear, and billow:
//      1. Rotating striated mothership mesocyclone shelves & dark lowering wall cloud
//      2. Towering cauliflower Worley-Perlin cumulonimbus updraft column & dome
//      3. Wide spreading overshooting anvil canopy, backlit mammatus pouches & silky
//         feathered cirrus outflow spanning 4:3 through 32:9 @ 5K
//  - Physical atmospheric cloud optics:
//      * Dual-lobe Henyey-Greenstein phase (g_forward = 0.76, g_back = -0.25)
//      * Multi-scattering Beer-Lambert + powder-sugar approximation
//        (exp(-od) * (1.0 - exp(-2.0 * od)))
//      * Localized internal volumetric sheet-lightning scattering deep inside the
//        rotating storm core (ZERO cartoon zigzag lines)
//  - Properly scaled kilometer-scale raymarched Great Plains prairie & distant ridge
//    horizon with translucent wind-slanted rain/hail precipitation curtains (virga).
// ============================================================================

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { NavierStokesSolver } from './fluid-solver.js';

export const SUPERCELL_MIN_CLOUD_STEPS = 40;
export const SUPERCELL_MAX_CLOUD_STEPS = 64;

/**
 * Adaptive volumetric raymarch step budget governed by FrameTimeGovernor quality tiers (0..3).
 * Strictly maintains 40–64 blue-noise jittered volumetric steps across all tiers for silky
 * banding-free cloud edges while scaling gracefully to 60fps @ 5K ultrawide.
 */
export function getSupercellRaymarchBudget(qualityTier = 0, isSoftwareGl = false) {
  const tier = Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0)));
  if (isSoftwareGl) {
    return {
      qualityTier: tier,
      cloudSteps: 48,
      lightSteps: 5,
      rainSteps: 12,
      terrainSteps: 36,
      jacobiIterations: 12,
    };
  }
  const table = [
    { qualityTier: 0, cloudSteps: 64, lightSteps: 6, rainSteps: 16, terrainSteps: 48, jacobiIterations: 20 },
    { qualityTier: 1, cloudSteps: 56, lightSteps: 6, rainSteps: 14, terrainSteps: 42, jacobiIterations: 17 },
    { qualityTier: 2, cloudSteps: 48, lightSteps: 5, rainSteps: 12, terrainSteps: 36, jacobiIterations: 14 },
    { qualityTier: 3, cloudSteps: 40, lightSteps: 4, rainSteps: 10, terrainSteps: 32, jacobiIterations: 12 },
  ];
  return table[tier];
}

function clampRange(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

/**
 * Pure deterministic mapping from AudioBallisticsDriver state + Living Idle clock to
 * continuous Navier-Stokes storm drive & internal volumetric sheet-lightning excitation.
 * Guarantees energetic storm rotation, inflow advection, and convective turbulence even
 * at silence (energy === 0, zero mouse input), while surging unmistakably under Demo Tone
 * or live music with realistic internal sheet-lightning flashes.
 */
export function computeSupercellAudioDrive(ballistics = {}, stageRig = 0, ballisticsMode = 'precision') {
  const rig = Number(stageRig) || 0;
  const modeGain = ballisticsMode === 'club' ? 1.18 : ballisticsMode === 'chill' ? 0.86 : 1.0;

  const subBass = clampRange(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
  const bass = clampRange(ballistics.bass ?? subBass, 0, 1.5);
  const mid = clampRange(ballistics.mid ?? 0, 0, 1.5);
  const high = clampRange(ballistics.high ?? 0, 0, 1.5);
  const energy = clampRange(ballistics.energy ?? (bass * 0.55 + mid * 0.30 + high * 0.15), 0, 1.5);
  const flux = clampRange(ballistics.spectralFlux ?? 0, 0, 1.5);
  const incand = clampRange(ballistics.incandescence ?? (0.18 + subBass * 0.48 + energy * 0.34), 0, 1.5);
  const idleBlend = clampRange(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);
  const simTime = Number.isFinite(ballistics.simTime) ? ballistics.simTime : (Number(ballistics.time) || 0);

  const activeWeight = clampRange(1.0 - idleBlend * 0.90, 0.10, 1.0);
  const liveDrive = clampRange((subBass * 0.52 + bass * 0.28 + energy * 0.20) * activeWeight, 0, 1.4);

  // Continuous baseline convection ensures the supercell NEVER stalls when silent or without mouse
  const updraftForce = clampRange((0.92 + subBass * 1.15 + energy * 0.42) * modeGain, 0.82, 2.65);
  const inflowTorque = clampRange((0.95 + bass * 0.88 + mid * 0.54) * modeGain, 0.85, 2.55);
  const shearEddyBoost = clampRange((0.48 + flux * 1.35 + high * 0.45) * modeGain, 0.42, 2.40);
  const swirlStrength = clampRange((1.18 + subBass * 0.96 + mid * 0.32) * modeGain, 1.05, 2.60);
  const vorticityStrength = clampRange(22.0 + mid * 8.5 + flux * 12.5, 20.0, 42.0);
  const buoyancy = clampRange(0.52 + subBass * 0.44 + energy * 0.18, 0.48, 1.18);

  // Internal volumetric sheet-lightning excitation:
  // Silent Living Idle keeps dark ominous twilight serenity (occasional faint distant shimmer only);
  // Active Demo Tone / bass drops / Spectral Flux spikes trigger bright internal core sheet flashes!
  const ballisticsFlash = clampRange(ballistics.lightningFlash ?? 0, 0, 1.5);
  const coreFlash = clampRange(ballistics.coreFlash ?? 0, 0, 1.5);
  // Deterministic convective charge discharge pulse when sustained musical energy is present
  const stormPulseA = Math.pow(0.5 + 0.5 * Math.sin(simTime * 3.15 + 0.6), 4.0);
  const stormPulseB = Math.pow(0.5 + 0.5 * Math.sin(simTime * 4.70 + 2.3), 5.0);
  const musicalDischargeA = clampRange(
    (liveDrive * 0.72 + flux * 0.65) * (0.48 + 0.78 * stormPulseA),
    0,
    1.35
  ) * clampRange((energy - 0.08) * 3.5, 0, 1);
  const musicalDischargeB = clampRange(
    (mid * 0.55 + flux * 0.85 + high * 0.32) * (0.36 + 0.88 * stormPulseB),
    0,
    1.25
  ) * clampRange((energy - 0.10) * 3.5, 0, 1);

  const rigLightMul = rig === 3 ? 1.28 : rig === 2 ? 1.14 : 1.0;
  const lightningA = clampRange(
    Math.max(ballisticsFlash * 1.08 + Math.max(0, coreFlash - 0.35) * 0.82, musicalDischargeA) * rigLightMul,
    0,
    1.55
  );
  const lightningB = clampRange(
    Math.max(ballisticsFlash * 0.62 + flux * 0.58 * activeWeight, musicalDischargeB) * rigLightMul,
    0,
    1.35
  );

  // Anvil backlit glow & cloud turbulence modulation
  const anvilGlowBoost = clampRange((liveDrive * 0.55 + Math.max(0, incand - 0.18) * 0.42), 0, 1.25);
  const rotationSpeed = clampRange(0.28 + subBass * 0.24 + energy * 0.14, 0.26, 0.72);

  return {
    updraftForce,
    inflowTorque,
    shearEddyBoost,
    swirlStrength,
    vorticityStrength,
    buoyancy,
    lightningA,
    lightningB,
    anvilGlowBoost,
    rotationSpeed,
    activeWeight,
    modeGain,
    liveDrive,
  };
}

function createSeamlessStormNoiseLUT(size = 256) {
  const data = new Uint8Array(size * size * 4);
  let seed = 0x3b91f4c7;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  };
  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    data[idx] = nextRand();
    data[idx + 1] = nextRand();
    data[idx + 2] = nextRand();
    data[idx + 3] = nextRand();
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const x2 = (x + 37) & (size - 1);
      const y2 = (y + 17) & (size - 1);
      data[(y * size + x) * 4 + 1] = data[(y2 * size + x2) * 4];
      const x3 = (x + 91) & (size - 1);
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

export const SUPERCELL_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const SUPERCELL_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform sampler2D uNoiseTex;
  uniform sampler2D uBlueNoiseTex;
  uniform sampler2D uFluidVel;
  uniform sampler2D uFluidScalar;
  uniform sampler2D uFluidCurl;
  uniform float uFluidEncoded;
  uniform float uFluidEncodeRange;

  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSimTime;
  uniform float uStormAngle;
  uniform float uAnvilGlow;
  uniform float uEnergy;
  uniform float uStageRig;

  uniform float uLightningA;
  uniform float uLightningB;
  uniform vec3 uFlashPosA;
  uniform vec3 uFlashPosB;

  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;
  uniform float uTanHalfFov;
  uniform vec3 uTintColor;
  uniform float uTintStrength;

  uniform float uCloudSteps;
  uniform float uLightSteps;
  uniform float uRainSteps;
  uniform float uTerrainSteps;

  const float PI = 3.14159265359;
  const vec3 STORM_CENTER = vec3(0.0, 0.0, -58.0);
  const float STORM_CFD_RADIUS = 44.0;
  const mat2 ROT_OCT = mat2(0.80, -0.60, 0.60, 0.80);

  // ---------------- SAFE MATH & HARDWARE LUT NOISE ----------------
  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  vec3 safeNorm(vec3 v) {
    float l2 = dot(v, v);
    return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
  }

  vec2 rot2(vec2 p, float a) {
    float c = cos(a), s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  }

  float sampleBlueJitter(vec2 fragCoord) {
    float bn = texture2D(uBlueNoiseTex, (fragCoord + vec2(17.0, 41.0)) / 64.0).r;
    float ign = fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
    return fract(mix(ign, bn, 0.65));
  }

  float vnoise2(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i + f + 0.5) / 256.0;
    return texture2D(uNoiseTex, uv).r;
  }

  float vnoise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i.xy + vec2(37.0, 17.0) * i.z) + f.xy;
    vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).rg;
    return mix(rg.x, rg.y, f.z);
  }

  // Smooth 3D Perlin-style FBM (3 octaves)
  float fbm3(vec3 p) {
    float sum = 0.0;
    float amp = 0.52;
    for (int i = 0; i < 3; i++) {
      sum += vnoise3(p) * amp;
      p = vec3(ROT_OCT * p.xz, p.y).xzy * 2.03 + vec3(7.3, 4.1, 11.7);
      amp *= 0.48;
    }
    return sum;
  }

  // Fast 3D Worley cellular cauliflower billow (inverted F1 distance -> puffy cumulus turrets!)
  vec3 hash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }

  float worleyBillow3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    float minD = 1.0;
    for (int z = -1; z <= 1; z++) {
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec3 g = vec3(float(x), float(y), float(z));
          vec3 o = hash33(i + g);
          vec3 r = g + o - f;
          float d = dot(r, r);
          minD = min(minD, d);
        }
      }
    }
    return clamp(1.0 - sqrt(minD), 0.0, 1.0);
  }

  // Decode signed Navier-Stokes FBO channels seamlessly across HalfFloat & 8-bit fallback
  vec4 decodeFluid(vec4 raw) {
    if (uFluidEncoded > 0.5) {
      return (raw - 0.5) * (2.0 * uFluidEncodeRange);
    }
    return raw;
  }

  // ---------------- DUAL-LOBE HENYEY-GREENSTEIN & COLOR TRAY ----------------
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.028);
    return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
  }

  // Dual-lobe cloud phase function (g_forward = 0.76 silver-amber rim, g_back = -0.25 silver-lining back-scatter)
  float dualLobeHG(float cosTheta) {
    float fwd = hgPhase(cosTheta, 0.76);
    float back = hgPhase(cosTheta, -0.25);
    return mix(fwd, back, 0.34);
  }

  vec3 tintStorm(vec3 col, float weight) {
    if (uTintStrength <= 0.001) return col;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    // Preserve ominous deep storm shadow troughs while harmonizing twilight rims & midtones
    float shadowKeep = smoothstep(0.03, 0.24, lum);
    vec3 tinted = mix(vec3(lum), uTintColor * (lum * 1.42 + 0.015), 0.85);
    return mix(col, tinted, clamp(uTintStrength * weight * shadowKeep, 0.0, 0.78));
  }

  vec3 getSunDir() {
    // Low High-Plains western twilight sun carving dramatic backlit silver-amber rims on the anvil & shelves
    return safeNorm(vec3(-0.72, 0.145, -0.68));
  }

  // ---------------- A. COUPLED NAVIER-STOKES STORM CFD SAMPLING ----------------
  // Maps 3D world position inside the supercell onto the aspect-1:1 circular Navier-Stokes grid
  // with baroclinic height twist so live velocity, density, and curl vortices genuinely shear
  // and billow every striated inflow band and spreading anvil filament!
  struct FluidSample {
    vec2 vel;
    float density;
    float billow;
    float curl;
    float shear;
  };

  FluidSample sampleStormCFD(vec3 relP) {
    FluidSample fs;
    float hNorm = clamp((relP.y - 3.5) / 30.0, 0.0, 1.0);
    // Helical vertical corkscrew twist couples the 2D incompressible mesocyclone into 3D altitude
    float twist = uStormAngle + hNorm * 1.35;
    vec2 rotXZ = rot2(relP.xz, twist);
    // Outward radial scale widens in the upper anvil canopy
    float scaleR = mix(STORM_CFD_RADIUS * 0.76, STORM_CFD_RADIUS * 1.55, smoothstep(0.48, 1.0, hNorm));
    vec2 fUv = rotXZ / (2.0 * scaleR) + 0.5;
    vec2 edgeFadeVec = smoothstep(vec2(0.01), vec2(0.14), fUv) * smoothstep(vec2(0.01), vec2(0.14), 1.0 - fUv);
    float mask = edgeFadeVec.x * edgeFadeVec.y;
    vec2 cUv = clamp(fUv, vec2(0.01), vec2(0.99));

    vec4 velRaw = decodeFluid(texture2D(uFluidVel, cUv));
    vec4 scRaw = texture2D(uFluidScalar, cUv);
    vec4 curlRaw = decodeFluid(texture2D(uFluidCurl, cUv));

    fs.vel = rot2(velRaw.xy, -twist) * mask;
    fs.density = clamp(scRaw.r * 0.75 + scRaw.a * 0.35, 0.0, 2.2) * mask;
    fs.billow = clamp(scRaw.g, 0.0, 2.0) * mask;
    fs.curl = clamp(abs(curlRaw.x), 0.0, 2.5) * mask;
    fs.shear = clamp(curlRaw.y + scRaw.b * 0.45, 0.0, 2.5) * mask;
    return fs;
  }

  // ---------------- B. VOLUMETRIC 3D SUPERCELL DENSITY FIELD ----------------
  // Sculpts the iconic Great Plains supercell in true continuous 3D space (ZERO polygons!):
  //   1. Lowering Wall Cloud Pedestal & Curved Inflow Tail Band
  //   2. Rotating Striated Mothership Mesocyclone Collar (stacked laminar spiral shelves)
  //   3. Towering Cauliflower Cumulonimbus Updraft Column & Overshooting Dome
  //   4. Broad Spreading Anvil Canopy, Backlit Mammatus Pouches & Silky Cirrus Outflow
  // Returns vec2(opticalDensity, heightOrStrataFactor)
  vec2 evalSupercellDensity(vec3 p, bool detailed) {
    vec3 rel = p - STORM_CENTER;
    float y = rel.y;
    if (y < 2.6 || y > 36.5) return vec2(0.0);

    // Subtle organic shear tilt of the updraft core (authentic High Plains supercell wind shear!)
    vec2 coreShift = vec2(smoothstep(8.0, 32.0, y) * 5.2, smoothstep(10.0, 32.0, y) * -3.0);
    vec2 xz = rel.xz - coreShift;
    float r = length(xz);
    if (r > 96.0) return vec2(0.0);

    // Live Navier-Stokes CFD coupling: velocity warps 3D sample coordinates & curl/density sculpt billowing folds!
    FluidSample fs = sampleStormCFD(rel);
    vec3 advP = rel;
    advP.xz -= fs.vel * mix(3.4, 6.2, smoothstep(6.0, 28.0, y));
    advP.y -= (fs.billow - 0.35) * 1.45;

    // Azimuthal spiral angle for unmistakable striated rotating mothership shelves
    float az = atan(xz.y, xz.x);
    float spiralPhase = az * 2.0 + y * 0.78 - uStormAngle * 2.5 + fs.density * 1.55 + fs.curl * 0.85;

    // 1. WALL CLOUD LOWERING PEDESTAL (y = 3.6 .. 9.6)
    float wallY = smoothstep(3.6, 5.2, y) * (1.0 - smoothstep(7.8, 10.4, y));
    float wallR = 13.6 + 3.0 * sin(az * 2.0 - uStormAngle * 1.8) + fs.density * 2.1;
    float wallMask = (1.0 - smoothstep(wallR * 0.54, wallR, r)) * wallY;

    // Curved Low-Level Inflow Tail Cloud feeding into the wall cloud from the right-front (+X, +Z)
    vec2 tailRel = rel.xz - vec2(17.5, 9.0);
    vec2 tailRot = rot2(tailRel, -0.42);
    float tailEllip = length(vec2(tailRot.x / 18.0, tailRot.y / 6.0));
    float tailY = smoothstep(4.6, 6.4, y) * (1.0 - smoothstep(7.8, 10.6, y));
    float tailMask = (1.0 - smoothstep(0.42, 1.04, tailEllip)) * tailY * 0.82;

    // 2. ROTATING STRIATED MOTHERSHIP MESOCYCLONE SHELVES (y = 7.2 .. 22.8)
    float mesoH = clamp((y - 7.2) / 15.6, 0.0, 1.0);
    float mesoY = smoothstep(6.8, 9.0, y) * (1.0 - smoothstep(20.5, 24.4, y));
    // Stacked corkscrew terraced shelf collars — crisp laminar grooves widen toward the anvil!
    float shelfTerrace = 0.5 + 0.5 * sin(spiralPhase * 2.8 + r * 0.28);
    float subShelf = 0.5 + 0.5 * sin(spiralPhase * 5.2 - r * 0.16);
    float shelfBlend = shelfTerrace * 0.78 + subShelf * 0.22;
    float mesoTargetR = mix(15.5, 35.5, safePow(mesoH, 0.76)) + (shelfTerrace - 0.5) * 5.4 + (subShelf - 0.5) * 1.8 + fs.density * 3.0;
    // Deep sculptural groove indentation between stacked collars creates unmistakable dark/lit striations!
    float mesoRadial = 1.0 - smoothstep(mesoTargetR * 0.50, mesoTargetR, r);
    float striationCarve = mix(0.38, 1.32, smoothstep(0.16, 0.86, shelfBlend));
    float mesoMask = mesoRadial * mesoY * mix(1.0, striationCarve, smoothstep(mesoTargetR * 0.36, mesoTargetR * 0.90, r));

    // 3. TOWERING CUMULONIMBUS UPDRAFT COLUMN & OVERSHOOTING DOME (y = 14.0 .. 34.8)
    float towerH = clamp((y - 14.0) / 20.5, 0.0, 1.0);
    float towerR = mix(22.5, 12.2, smoothstep(0.34, 1.0, towerH)) + fs.billow * 2.6;
    float towerY = smoothstep(13.0, 16.2, y) * (1.0 - smoothstep(29.2, 35.0, y));
    float towerMask = (1.0 - smoothstep(towerR * 0.34, towerR, r)) * towerY;

    // 4. WIDE SPREADING OVERSHOOTING ANVIL CANOPY & MAMMATUS UNDERSIDE (y = 20.8 .. 32.5)
    // Fans dramatically across 21:9 & 32:9 ultrawide skies, stretched downwind (+X, -Z)
    vec2 anvilXZ = rel.xz - vec2(10.0, -4.0);
    // Elongated majestic High Plains anvil ellipse
    float anvilDist = length(vec2(anvilXZ.x / 84.0, anvilXZ.y / 44.0));
    // Underside lifts slightly as it spreads outward; top flattens cleanly against the tropopause!
    float anvilBot = 21.6 + smoothstep(0.28, 0.96, anvilDist) * 3.8;
    float anvilTop = 31.8 - smoothstep(0.24, 0.98, anvilDist) * 4.6;
    // Backlit mammatus pouches hanging softly beneath the spreading anvil underside!
    float mamCell = 0.0;
    if (detailed && y > 19.2 && y < 26.5 && anvilDist > 0.22 && anvilDist < 0.88) {
      vec3 mamPos = vec3(advP.x * 0.145, advP.y * 0.22, advP.z * 0.145);
      mamCell = worleyBillow3(mamPos) * smoothstep(0.22, 0.44, anvilDist) * (1.0 - smoothstep(0.72, 0.90, anvilDist));
      anvilBot -= mamCell * 2.6;
    }
    float anvilY = smoothstep(anvilBot - 1.5, anvilBot + 2.2, y) * (1.0 - smoothstep(anvilTop - 2.4, anvilTop + 1.8, y));
    float anvilRad = 1.0 - smoothstep(0.34, 1.04, anvilDist);
    float anvilMask = anvilRad * anvilY * 0.86;

    // Smooth volumetric union of all 4 supercell architectural zones
    float macroShape = max(max(wallMask, tailMask), max(mesoMask, max(towerMask, anvilMask)));
    if (macroShape < 0.015) return vec2(0.0);

    // Multi-scale 3D volumetric cloud erosion:
    //   - Rotated & CFD-advected Perlin FBM + 2-octave Worley cauliflower turrets
    //   - Upper anvil transitions smoothly into silky wind-sheared cirrus wisps (ZERO muddy blobs!)
    vec3 rotAdv = vec3(rot2(advP.xz, uStormAngle * 0.85), advP.y).xzy;
    vec3 nCoord = rotAdv * vec3(0.056, 0.088, 0.056) + vec3(-uSimTime * 0.08, -uSimTime * 0.11, uSimTime * 0.06);
    float fbmLow = fbm3(nCoord);

    float anvilZone = smoothstep(21.0, 28.5, y) * smoothstep(0.30, 0.78, anvilDist);
    float detailErode = fbmLow;

    if (detailed) {
      // High-altitude cirrus outflow streaks stretch smoothly downwind along (+X, -Z)
      vec3 wispCoord = vec3(
        advP.x * 0.028 - uSimTime * 0.14,
        advP.y * 0.24,
        advP.z * 0.072 + uSimTime * 0.05
      );
      float cirrusWisp = fbm3(wispCoord);
      // Crisp 2-octave billowing 3D Worley cauliflower puffs on updraft turrets & mothership shelves
      float worley1 = worleyBillow3(rotAdv * 0.088 + vec3(0.0, -uSimTime * 0.15, 0.0));
      float worley2 = worleyBillow3(rotAdv * 0.185 + vec3(3.1, -uSimTime * 0.24, 1.7));
      float worley = worley1 * 0.68 + worley2 * 0.32;
      float cumulusBillow = mix(fbmLow, fbmLow * 0.42 + worley * 0.66, 0.82);
      detailErode = mix(cumulusBillow, fbmLow * 0.44 + cirrusWisp * 0.64, anvilZone * 0.76);
    }

    // Live Navier-Stokes density & curl directly enrich cloud optical density & swirling tendrils!
    float cfdBoost = fs.density * 0.34 + fs.curl * 0.24 + fs.shear * 0.14;
    float erosionThresh = mix(0.26, 0.42, anvilZone);
    // Crisp sculpted cauliflower edges on core mesocyclone/turrets; silky feathery fade on outer cirrus!
    float erosionWidth = mix(0.28, 0.48, anvilZone);
    float dens = smoothstep(erosionThresh, erosionThresh + erosionWidth, macroShape + (detailErode - 0.48) * 0.88 + cfdBoost * 0.36);

    // Dense brooding core for strong Beer-Lambert self-shadowing; whisper-soft feathered outer cirrus
    float densityScale = mix(0.42, 0.14, anvilZone) * (0.94 + uEnergy * 0.14);
    float finalDens = dens * densityScale * (0.82 + 0.34 * striationCarve);

    // Pack height/strata blend for shading (0 = brooding wall-cloud belly/collar trough, 1 = sunlit upper anvil)
    float collarBias = mix(0.76, 1.08, smoothstep(0.38, 1.32, striationCarve));
    float shadeH = clamp(((y - 4.0) / 28.5) * mix(1.0, collarBias, mesoY * 0.75) + mamCell * 0.08, 0.0, 1.0);
    return vec2(max(finalDens, 0.0), shadeH);
  }

  // ---------------- C. VOLUMETRIC LIGHT MARCH (BEER-LAMBERT + POWDER SUGAR) ----------------
  float marchSunOpticalDepth(vec3 pos, vec3 sunDir) {
    float od = 0.0;
    int steps = int(uLightSteps);
    float stepLen = 2.6;
    for (int i = 0; i < 6; i++) {
      if (i >= steps) break;
      float t = (float(i) + 0.45) * stepLen;
      vec2 ds = evalSupercellDensity(pos + sunDir * t, false);
      od += ds.x * stepLen;
      stepLen *= 1.42;
      if (od > 6.5) break;
    }
    return od;
  }

  // ---------------- D. RAYMARCHED GREAT PLAINS PRAIRIE & DISTANT RIDGES ----------------
  // Authentic kilometer-scale Great Plains horizon (ZERO giant rocks, ZERO oversized mud cracks!)
  float prairieHeight(vec2 xz) {
    // Broad rolling multi-kilometer High Plains swells (0.5..1.8m gentle relief)
    float swell1 = (vnoise2(xz * 0.0085 + vec2(3.2, 7.4)) - 0.5) * 1.45;
    float swell2 = (vnoise2(xz * 0.022 + vec2(11.7, 2.9)) - 0.5) * 0.48;
    // Very faint distant High Plains ridge/bluff line far at the horizon flanks
    float distZ = 1.0 - smoothstep(-140.0, -58.0, xz.y);
    float wing = smoothstep(18.0, 95.0, abs(xz.x));
    float ridgeNoise = smoothstep(0.42, 0.82, vnoise2(xz * 0.011 + vec2(5.8, 1.3)));
    float farRidge = ridgeNoise * 3.8 * distZ * (0.28 + 0.72 * wing);
    return swell1 + swell2 + farRidge;
  }

  float marchPrairie(vec3 ro, vec3 rd, float maxT) {
    if (rd.y >= 0.015) return -1.0;
    // Fast analytic starting intersection with upper prairie envelope y = 5.5
    float tStart = max(1.0, (5.5 - ro.y) / min(rd.y, -0.002));
    if (tStart > maxT) return -1.0;

    float t = tStart;
    float prevT = t;
    int steps = int(uTerrainSteps);
    for (int i = 0; i < 48; i++) {
      if (i >= steps || t > maxT) break;
      vec3 p = ro + rd * t;
      float h = p.y - prairieHeight(p.xz);
      if (h < max(0.012, 0.002 * t)) {
        float lo = prevT;
        float hi = t;
        for (int b = 0; b < 4; b++) {
          float mid = 0.5 * (lo + hi);
          vec3 mp = ro + rd * mid;
          if (mp.y - prairieHeight(mp.xz) < 0.0) hi = mid; else lo = mid;
        }
        return 0.5 * (lo + hi);
      }
      prevT = t;
      t += clamp(h * 0.62, max(0.18, 0.008 * t), 10.0);
    }
    if (rd.y < -0.003) {
      float tPlane = (0.0 - ro.y) / rd.y;
      if (tPlane > 1.0 && tPlane < maxT) return tPlane;
    }
    return -1.0;
  }

  vec3 shadeGreatPlains(vec3 p, vec3 rd, vec3 sunDir, float dist, float pixelRad) {
    float eps = max(0.25, dist * pixelRad * 2.2);
    float hL = prairieHeight(p.xz - vec2(eps, 0.0));
    float hR = prairieHeight(p.xz + vec2(eps, 0.0));
    float hD = prairieHeight(p.xz - vec2(0.0, eps));
    float hU = prairieHeight(p.xz + vec2(0.0, eps));
    vec3 N = safeNorm(vec3(hL - hR, 2.0 * eps, hD - hU));
    vec3 V = -rd;

    // Kilometer-scale Great Plains agricultural quilt & rolling tallgrass tonal variation
    // Strictly smooth natural aerial bands — ZERO Voronoi cracks, ZERO giant mud-crack textures!
    float worldFootprint = dist * pixelRad;
    float fieldFade = 1.0 - smoothstep(28.0, 165.0, dist);
    float macroBiome = vnoise2(p.xz * 0.014 + vec2(1.4, 8.2));
    // Authentic kilometer-scale Great Plains farmland section quilt & dark prairie shelterbelts
    vec2 secUv = p.xz * 0.036;
    vec2 secCell = floor(secUv);
    vec2 secF = fract(secUv);
    float patchTone = vnoise2(secCell * 1.37 + vec2(4.1, 9.2));
    float borderX = min(secF.x, 1.0 - secF.x);
    float borderZ = min(secF.y, 1.0 - secF.y);
    float treeLineEdge = 1.0 - smoothstep(0.0, max(0.035, worldFootprint * 0.04), min(borderX, borderZ));
    float patchMix = smoothstep(worldFootprint * 1.8, worldFootprint * 5.2, 14.0) * 0.44 * fieldFade;

    // Subtle directional crop-row tonal variation (Nyquist-safe)
    float rowDir = step(0.5, fract(patchTone * 7.31));
    float rowCoord = mix(p.x, p.z, rowDir) * 0.72;
    float rowNyq = smoothstep(worldFootprint * 2.2, worldFootprint * 6.5, 0.55) * (1.0 - smoothstep(14.0, 62.0, dist));
    float cropRows = sin(rowCoord) * 0.075 * rowNyq;

    // Fine distant grass/crop micro-sheen strictly Nyquist-attenuated
    float microNyq = smoothstep(worldFootprint * 2.4, worldFootprint * 8.0, 0.75) * (1.0 - smoothstep(14.0, 58.0, dist));
    float grassMottle = (vnoise2(p.xz * 0.45) - 0.5) * 0.14 * microNyq;

    vec3 darkGrass = vec3(0.018, 0.028, 0.020);
    vec3 dryPrairie = vec3(0.048, 0.041, 0.024);
    vec3 dampSoil = vec3(0.013, 0.015, 0.019);
    vec3 shelterbelt = vec3(0.008, 0.014, 0.011);
    vec3 albedo = mix(darkGrass, dryPrairie, smoothstep(0.24, 0.78, macroBiome));
    albedo = mix(albedo, dampSoil, patchTone * patchMix) * (1.0 + grassMottle + cropRows);
    albedo = mix(albedo, shelterbelt, treeLineEdge * 0.55 * fieldFade);

    // Iconic Great Plains scale anchor: subtle rain-slicked straight two-lane highway receding toward the storm!
    float roadCenterX = 5.4 + (p.z - 22.0) * 0.052;
    float dRoad = abs(p.x - roadCenterX);
    float roadAa = max(worldFootprint * 1.5, 0.08);
    float roadMask = (1.0 - smoothstep(0.88 - roadAa, 0.98 + roadAa, dRoad)) * (1.0 - smoothstep(85.0, 175.0, dist));
    float shoulderMask = (1.0 - smoothstep(1.25 - roadAa, 1.48 + roadAa, dRoad)) * (1.0 - roadMask) * (1.0 - smoothstep(55.0, 125.0, dist));
    float dashPattern = smoothstep(0.40, 0.56, fract(p.z * 0.24));
    float centerLine = (1.0 - smoothstep(0.03, 0.07 + roadAa * 0.45, dRoad)) * dashPattern * (1.0 - smoothstep(12.0, 54.0, dist));
    float edgeLine = (1.0 - smoothstep(0.025, 0.065 + roadAa * 0.45, abs(dRoad - 0.74))) * (1.0 - smoothstep(14.0, 62.0, dist));

    albedo = mix(albedo, vec3(0.028, 0.026, 0.022), shoulderMask * 0.65);
    albedo = mix(albedo, vec3(0.015, 0.017, 0.021), roadMask * 0.92);
    albedo = mix(albedo, vec3(0.26, 0.20, 0.08), centerLine * 0.62 * roadMask);
    albedo = mix(albedo, vec3(0.18, 0.19, 0.20), edgeLine * 0.42 * roadMask);

    // Storm cloud canopy casts massive dark shadow directly underneath the supercell core!
    float stormDist = length(p.xz - STORM_CENTER.xz);
    float stormShadow = mix(0.16, 1.0, smoothstep(18.0, 76.0, stormDist));
    float sunDiff = max(dot(N, sunDir), 0.0) * stormShadow;

    float rigSun = uStageRig > 2.5 ? 0.24 : (uStageRig > 0.5 && uStageRig < 1.5 ? 1.24 : 1.0);
    vec3 duskSunCol = tintStorm(vec3(0.92, 0.46, 0.20), 0.55) * rigSun;
    vec3 stormSkyFill = tintStorm(vec3(0.072, 0.104, 0.145), 0.48);

    // Subtle rain-slicked dusk grazing Fresnel sheen (stronger on wet asphalt highway & storm-soaked ground)
    float fresnel = safePow(1.0 - max(dot(N, V), 0.0), 4.0);
    float wetPatch = (1.0 - smoothstep(12.0, 42.0, stormDist)) * 0.48 + 0.14 + roadMask * 0.65;
    vec3 sheen = mix(vec3(0.09, 0.13, 0.19), duskSunCol * 0.48, smoothstep(-0.2, 0.85, dot(rd, sunDir))) * fresnel * wetPatch * 0.52;

    // Tightly localized ground reflection of internal sheet-lightning strictly beneath the storm core & wet highway!
    // (Prevents foreground plains from turning flat lavender during active lightning bursts!)
    float dFA = length(p - uFlashPosA);
    float dFB = length(p - uFlashPosB);
    float stormCoreProx = 1.0 - smoothstep(14.0, 62.0, stormDist);
    float lBounce = (exp(-dFA * 0.056) * uLightningA + exp(-dFB * 0.060) * uLightningB * 0.65) * (0.28 + 0.72 * stormCoreProx);
    vec3 flashGroundCol = vec3(0.32, 0.38, 0.82) * lBounce * (0.14 + 0.52 * fresnel + roadMask * 0.55);

    vec3 col = albedo * (stormSkyFill * (0.52 + 0.48 * N.y) + duskSunCol * sunDiff * 0.74) + sheen + flashGroundCol;
    return max(col, vec3(0.0));
  }

  // ---------------- E. TWILIGHT GREAT PLAINS STORM SKY ----------------
  vec3 evalStormSky(vec3 rd, vec3 sunDir) {
    float up = clamp(rd.y, 0.0, 1.0);
    float sunDot = clamp(dot(rd, sunDir), -1.0, 1.0);

    float rigBright = uStageRig > 2.5 ? 0.28 : (uStageRig > 0.5 && uStageRig < 1.5 ? 1.18 : 1.0);
    vec3 zenithCol = tintStorm(vec3(0.014, 0.026, 0.058), 0.45);
    vec3 midSkyCol = tintStorm(vec3(0.052, 0.082, 0.128), 0.55);
    vec3 horCool   = tintStorm(vec3(0.115, 0.145, 0.185), 0.55);
    vec3 horWarm   = tintStorm(vec3(0.76, 0.34, 0.15), 0.62) * rigBright;

    float sunAz = smoothstep(-0.28, 0.92, sunDot);
    vec3 horCol = mix(horCool, horWarm, sunAz * 0.74 + 0.14);

    vec3 sky = mix(horCol, midSkyCol, smoothstep(0.0, 0.24, up));
    sky = mix(sky, zenithCol, smoothstep(0.18, 0.72, up));

    // Low copper-gold sunset break peeking beneath the distant western horizon
    float mieGlow = hgPhase(sunDot, 0.68) * 0.16 * (1.0 - smoothstep(0.18, 0.58, up));
    sky += tintStorm(vec3(1.18, 0.52, 0.22), 0.62) * mieGlow * (0.82 + uAnvilGlow * 0.42) * rigBright;

    // Subtle high twilight cirrus deck framing the monumental supercell
    if (rd.y > 0.04) {
      vec2 suv = rd.xz / (rd.y + 0.32) * 1.1 + vec2(-uSimTime * 0.010, uSimTime * 0.004);
      float w = vnoise2(suv * vec2(1.4, 3.2)) * 0.6 + vnoise2(suv * vec2(3.1, 6.8) + 4.3) * 0.4;
      float cirrus = smoothstep(0.56, 0.86, w) * smoothstep(0.04, 0.16, rd.y) * (1.0 - smoothstep(0.42, 0.78, rd.y));
      vec3 cirrusCol = mix(vec3(0.14, 0.18, 0.26), horWarm * 0.95, sunAz);
      sky = mix(sky, cirrusCol, cirrus * 0.26);
    }

    // Subtle sky scattering glow during strong internal sheet-lightning bursts
    float stormDir = smoothstep(0.42, 0.96, dot(rd, safeNorm(uFlashPosA - uCamPos)));
    sky += vec3(0.16, 0.20, 0.46) * (uLightningA * 0.45 + uLightningB * 0.28) * stormDir;

    return max(sky, vec3(0.0));
  }

  // ---------------- F. VOLUMETRIC RAIN / HAIL PRECIPITATION CURTAINS (VIRGA) ----------------
  vec4 marchRainCurtains(vec3 ro, vec3 rd, vec3 sunDir, float maxDist, float jitter) {
    // Bounding range around flanking precipitation core (sweeping forward-flank rain/hail shaft + rear virga)
    float tNear = 28.0;
    float tFar = min(maxDist, 112.0);
    if (tFar <= tNear + 1.0 || rd.y > 0.24) return vec4(0.0, 0.0, 0.0, 1.0);

    int steps = int(uRainSteps);
    float dt = (tFar - tNear) / float(steps);
    float softJitter = 0.5 + (jitter - 0.5) * 0.55;
    vec3 accum = vec3(0.0);
    float trans = 1.0;

    vec2 rainCenter1 = STORM_CENTER.xz + vec2(16.5, -2.5);
    vec2 rainCenter2 = STORM_CENTER.xz + vec2(-22.5, -7.5);

    for (int i = 0; i < 16; i++) {
      if (i >= steps || trans < 0.18) break;
      float t = tNear + (float(i) + softJitter) * dt;
      if (t >= maxDist) break;
      vec3 p = ro + rd * t;
      if (p.y < -0.5 || p.y > 14.5) continue;

      // Wind-slanted rain shaft coordinates + slight rain-foot flare near ground contact
      float footFlare = 1.0 + (1.0 - smoothstep(0.0, 3.6, p.y)) * 0.34;
      vec2 slantXZ = p.xz + vec2(p.y * 0.36, p.y * 0.08);
      float r1 = length((slantXZ - rainCenter1) / (vec2(17.5, 12.5) * footFlare));
      float r2 = length((slantXZ - rainCenter2) / (vec2(14.5, 11.0) * footFlare));
      float coreEnv = max(1.0 - smoothstep(0.26, 1.0, r1), (1.0 - smoothstep(0.32, 1.0, r2)) * 0.62);
      if (coreEnv < 0.02) continue;

      float vertEnv = smoothstep(-0.3, 1.2, p.y) * (1.0 - smoothstep(7.8, 13.8, p.y));
      // Falling wind-sheared rain streak curtains + soft ground-splash mist veil
      float streak1 = vnoise2(vec2(slantXZ.x * 0.44 + slantXZ.y * 0.18, p.y * 0.12 + uTime * 1.55));
      float streak2 = vnoise2(vec2(slantXZ.x * 0.96 - slantXZ.y * 0.25, p.y * 0.24 + uTime * 2.25));
      float streaks = smoothstep(0.20, 0.80, streak1 * 0.62 + streak2 * 0.38);
      float groundMist = (1.0 - smoothstep(0.0, 3.2, p.y)) * 0.52;

      float dens = coreEnv * vertEnv * (streaks + groundMist) * 0.078;
      if (dens > 0.0008) {
        float stepTrans = exp(-dens * dt);
        float sunScatter = smoothstep(-0.2, 0.9, dot(rd, sunDir));
        vec3 rainBase = tintStorm(vec3(0.032, 0.052, 0.074), 0.48);
        vec3 rainRim = tintStorm(vec3(0.52, 0.27, 0.14), 0.55) * sunScatter * 0.36;
        // Internal sheet-lightning illumination glowing softly through the descending rain curtain!
        float dFA = length(p - uFlashPosA);
        float dFB = length(p - uFlashPosB);
        float flashRain = exp(-dFA * 0.044) * uLightningA + exp(-dFB * 0.046) * uLightningB * 0.70;
        vec3 rainCol = rainBase + rainRim + vec3(0.46, 0.54, 1.15) * flashRain * 0.58;

        accum += trans * rainCol * (1.0 - stepTrans);
        trans *= stepTrans;
      }
    }
    return vec4(accum, trans);
  }

  // ---------------- G. MAIN 3D VOLUMETRIC SUPERCELL RAYMARCHER ----------------
  // Intersects ray with world-space storm bounding box (x: +-96, y: 2.5..37, z: -130..+8)
  vec2 intersectBox(vec3 ro, vec3 rd, vec3 bMin, vec3 bMax) {
    vec3 invD = 1.0 / (rd + vec3(1e-7));
    vec3 t0 = (bMin - ro) * invD;
    vec3 t1 = (bMax - ro) * invD;
    vec3 tSmall = min(t0, t1);
    vec3 tBig = max(t0, t1);
    float tEnter = max(max(tSmall.x, tSmall.y), tSmall.z);
    float tExit = min(min(tBig.x, tBig.y), tBig.z);
    return vec2(max(tEnter, 0.0), tExit);
  }

  vec4 marchSupercellVolume(vec3 ro, vec3 rd, vec3 sunDir, float maxDist, float jitter) {
    // Tight bounding volume around the storm architecture cuts step length ~35% for silky grain-free 1:1 crops
    vec3 bMin = STORM_CENTER + vec3(-86.0, 2.8, -50.0);
    vec3 bMax = STORM_CENTER + vec3( 86.0, 35.6,  42.0);
    vec2 hit = intersectBox(ro, rd, bMin, bMax);
    float tStart = max(hit.x, 4.0);
    float tEnd = min(hit.y, maxDist);
    if (tEnd <= tStart + 0.5) return vec4(0.0, 0.0, 0.0, 1.0);

    int steps = int(uCloudSteps);
    float dt = (tEnd - tStart) / float(steps);
    float softJitter = 0.5 + (jitter - 0.5) * 0.55;
    float cosTheta = clamp(dot(rd, sunDir), -1.0, 1.0);
    float phase = dualLobeHG(cosTheta);

    float rigSun = uStageRig > 2.5 ? 0.24 : (uStageRig > 0.5 && uStageRig < 1.5 ? 1.24 : 1.0);

    // Twisters / Fury Road chiaroscuro storm palette:
    //   - Brooding ominous storm-teal / deep charcoal-slate wall-cloud bellies
    //   - Moody dark storm-indigo mid-shelves
    //   - Crisp molten silver-amber backlit upper anvil & turret crowns
    vec3 deepBellyCol  = tintStorm(vec3(0.014, 0.029, 0.044), 0.42);
    vec3 hailCoreTeal  = tintStorm(vec3(0.018, 0.068, 0.072), 0.46);
    vec3 midStormCol   = tintStorm(vec3(0.046, 0.074, 0.106), 0.55);
    vec3 upperSkyFill  = tintStorm(vec3(0.112, 0.142, 0.198), 0.52);
    vec3 sunLitCol     = tintStorm(vec3(1.88, 1.02, 0.50), 0.60) * rigSun * (0.94 + uAnvilGlow * 0.36);
    vec3 silverRimCol  = tintStorm(vec3(2.35, 1.48, 0.84), 0.56) * rigSun * (0.90 + uAnvilGlow * 0.42);

    vec3 accum = vec3(0.0);
    float trans = 1.0;

    for (int i = 0; i < 64; i++) {
      if (i >= steps || trans < 0.015) break;
      float t = tStart + (float(i) + softJitter) * dt;
      if (t >= maxDist) break;
      vec3 p = ro + rd * t;

      vec2 ds = evalSupercellDensity(p, true);
      float dens = ds.x;
      if (dens > 0.0012) {
        float shadeH = ds.y;

        // 1. Directional Sun Optical Depth -> Deep Beer-Lambert + Powder-Sugar Multi-Scattering!
        float sunOd = marchSunOpticalDepth(p, sunDir);
        float beer = exp(-sunOd * 1.55);
        // Powder-sugar effect: exp(-od) * (1.0 - exp(-2.0 * od)) accentuates billowing cauliflower folds!
        float powder = 1.0 - exp(-2.0 * max(sunOd, 0.05));
        float multiOct = 0.11 * exp(-sunOd * 0.34);
        float directEnergy = mix(beer, beer * powder * 2.55, 0.62) + multiOct;

        // Crisp backlit silver-amber rim strictly on sunlit anvil crowns & convective turret edges
        float rimStrength = smoothstep(0.30, 0.96, shadeH) * (0.42 + 1.88 * phase);
        vec3 sunDirect = mix(sunLitCol, silverRimCol, smoothstep(0.45, 0.95, cosTheta)) * directEnergy * (0.36 + 0.64 * rimStrength);
        // Gentle HDR shoulder prevents left backlit anvil lobe from clipping to flat white
        sunDirect = sunDirect / (1.0 + sunDirect * 0.36);

        // 2. Vertical Ambient Gradient: ominous storm-teal belly -> brooding slate-indigo -> twilight dusk top
        float heightMix = smoothstep(0.04, 0.52, shadeH);
        float topMix = smoothstep(0.48, 0.96, shadeH);
        float coreRad = length(p.xz - STORM_CENTER.xz);
        float hailTint = (1.0 - smoothstep(0.0, 0.38, shadeH)) * (1.0 - smoothstep(8.0, 30.0, coreRad));
        vec3 ambientCol = mix(deepBellyCol, hailCoreTeal, hailTint * 0.72);
        ambientCol = mix(ambientCol, midStormCol, heightMix);
        ambientCol = mix(ambientCol, upperSkyFill, topMix);
        // Subtle warm twilight horizon under-bounce strictly on the lowest western wall-cloud rim
        float westBounce = smoothstep(-0.1, 0.85, dot(safeNorm(p - STORM_CENTER), sunDir)) * (1.0 - smoothstep(0.0, 0.40, shadeH));
        ambientCol += tintStorm(vec3(0.32, 0.14, 0.07), 0.55) * westBounce * 0.30 * rigSun;

        // 3. REAL INTERNAL VOLUMETRIC SHEET-LIGHTNING SCATTERING (ZERO CARTOON ZIGZAG BOLTS!)
        // Electric violet-white point flashes buried inside dark sculpted mesocyclone crevices!
        vec3 lightningLight = vec3(0.0);
        if (uLightningA > 0.01) {
          vec3 toA = uFlashPosA - p;
          float dA = length(toA);
          float attenA = exp(-dA * 0.082) / (1.0 + dA * dA * 0.0055);
          // Sample midpoint cloud opacity toward flash so dense folds carve dramatic dark silhouettes!
          float midDensA = evalSupercellDensity(p + toA * 0.42, false).x;
          float transA = exp(-midDensA * min(dA, 18.0) * 0.95);
          float phaseA = 0.52 + 0.48 * hgPhase(dot(rd, safeNorm(toA)), 0.54);
          vec3 colA = mix(vec3(0.46, 0.56, 1.95), vec3(2.45, 2.38, 3.85), exp(-dA * 0.11));
          lightningLight += colA * attenA * (0.18 + 0.82 * transA) * phaseA * uLightningA * 4.4;
        }
        if (uLightningB > 0.01) {
          vec3 toB = uFlashPosB - p;
          float dB = length(toB);
          float attenB = exp(-dB * 0.086) / (1.0 + dB * dB * 0.0060);
          float midDensB = evalSupercellDensity(p + toB * 0.42, false).x;
          float transB = exp(-midDensB * min(dB, 18.0) * 0.95);
          vec3 colB = mix(vec3(0.42, 0.64, 1.85), vec3(2.15, 2.25, 3.55), exp(-dB * 0.11));
          lightningLight += colB * attenB * (0.18 + 0.82 * transB) * uLightningB * 3.4;
        }

        // Subtle dark twilight perspective blend (keeps rich deep storm chiaroscuro instead of milky washout!)
        float aerial = 1.0 - exp(-max(t - 32.0, 0.0) * 0.0038);
        vec3 hazeTint = mix(vec3(0.036, 0.054, 0.082), tintStorm(vec3(0.28, 0.16, 0.12), 0.52), smoothstep(-0.2, 0.88, cosTheta) * 0.50);

        vec3 stepRad = ambientCol + sunDirect + lightningLight;
        stepRad = mix(stepRad, hazeTint, clamp(aerial * 0.30, 0.0, 0.36));

        // Analytic Beer-Lambert step integration (energy-conserving, zero banding!)
        float stepTrans = exp(-dens * dt);
        vec3 integScatter = stepRad * (1.0 - stepTrans);
        accum += trans * integScatter;
        trans *= stepTrans;
      }
    }

    return vec4(accum, trans);
  }

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    vec2 ndc = vUv * 2.0 - 1.0;
    float aspect = res.x / res.y;

    // Locked vertical FOV camera basis (heroic 4:3 anchor -> panoramic 21:9 & 32:9 @ 5K!)
    vec3 ro = uCamPos;
    vec3 forward = safeNorm(uCamTarget - ro);
    vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, forward);

    vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);
    float pixelRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);
    float jitter = sampleBlueJitter(gl_FragCoord.xy);
    vec3 sunDir = getSunDir();

    // 1. Raymarch Twilight Sky & Kilometer-Scale Great Plains Prairie Horizon
    vec3 skyCol = evalStormSky(rd, sunDir);
    float tGround = marchPrairie(ro, rd, 240.0);
    float sceneDepth = tGround > 0.0 ? tGround : 240.0;

    vec3 bgCol = skyCol;
    if (tGround > 0.0) {
      vec3 gp = ro + rd * tGround;
      bgCol = shadeGreatPlains(gp, rd, sunDir, tGround, pixelRad);
      // Thick moody Great Plains twilight storm-haze blending prairie seamlessly into the horizon!
      float fogAmt = 1.0 - exp(-safePow(max(tGround - 12.0, 0.0) * 0.0082, 1.28));
      float horizonBlend = smoothstep(145.0, 232.0, tGround);
      vec3 mistCol = mix(
        tintStorm(vec3(0.075, 0.105, 0.145), 0.52),
        tintStorm(vec3(0.42, 0.22, 0.14), 0.58),
        smoothstep(-0.2, 0.9, dot(rd, sunDir)) * 0.58
      );
      bgCol = mix(bgCol, mistCol, clamp(fogAmt, 0.0, 0.88));
      bgCol = mix(bgCol, skyCol, horizonBlend);
    }

    // 2. Composite Translucent Volumetric Rain / Hail Precipitation Curtains (Virga)
    vec4 rain = marchRainCurtains(ro, rd, sunDir, sceneDepth, jitter);
    vec3 col = bgCol * rain.a + rain.rgb;

    // 3. Composite True 3D Volumetric CFD-Coupled Supercell Mesocyclone & Anvil Cloud
    vec4 cloud = marchSupercellVolume(ro, rd, sunDir, sceneDepth, jitter);
    col = col * cloud.a + cloud.rgb;

    // Hard NaN/Inf & negative guard (Apple-Metal / WebGL2 HDR bloom safety)
    col = max(col, vec3(0.0));
    if (any(isnan(col)) || any(isinf(col))) {
      col = vec3(0.0);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * Configures the 6 continuous Navier-Stokes storm emitters around the circular mesocyclone core.
 * Runs vigorously every single frame from Living Idle + Audio DSP (ZERO mouse input required!).
 */
function configureSupercellCfdEmitters(solver, simTime, drive) {
  solver.resetEmitters();
  const omega = simTime * (0.82 + drive.rotationSpeed * 0.55);
  const updraft = drive.updraftForce;
  const torque = drive.inflowTorque;
  const shear = drive.shearEddyBoost;

  // 4 sustained rotating boundary-layer inflow jets wrapping tightly around the eyewall (0.5, 0.5)
  for (let i = 0; i < 4; i++) {
    const ang = omega + i * (Math.PI * 0.5);
    const rad = 0.20 + 0.035 * Math.sin(omega * 1.15 + i * 1.7);
    const cx = 0.50 + Math.cos(ang) * rad;
    const cy = 0.50 + Math.sin(ang) * rad;
    const tx = -Math.sin(ang);
    const ty = Math.cos(ang);
    const inX = -Math.cos(ang);
    const inY = -Math.sin(ang);

    solver.setEmitter(i, {
      x: cx,
      y: cy,
      radius: 0.088,
      fx: (tx * 2.65 + inX * 0.62) * torque,
      fy: (ty * 2.65 + inY * 0.62) * torque,
      temp: 1.05 + updraft * 0.45,
      dyeR: 1.42 * (0.78 + updraft * 0.28),
      dyeG: 1.08 * (0.72 + torque * 0.30),
      dyeB: 0.0,
      dyeA: 0.92,
      active: 1.0,
    });
  }

  // Emitter 4: Central convective updraft baroclinic curl core pulsing with sub-bass
  const coreAng = omega * 1.35;
  solver.setEmitter(4, {
    x: 0.50 + Math.cos(coreAng) * 0.05,
    y: 0.50 + Math.sin(coreAng) * 0.05,
    radius: 0.115,
    fx: -Math.sin(coreAng) * 1.85 * updraft,
    fy: Math.cos(coreAng) * 1.85 * updraft,
    temp: 1.35 + updraft * 0.55,
    dyeR: 1.65,
    dyeG: 1.32,
    dyeB: 0.0,
    dyeA: 1.0,
    active: 1.0,
  });

  // Emitter 5: Sweeping flank outflow-boundary shear eddy jet driven by Spectral Flux + Living Idle
  const shearAng = -omega * 0.62 + 0.8;
  const shearRad = 0.34 + 0.04 * Math.cos(omega * 0.9);
  solver.setEmitter(5, {
    x: 0.50 + Math.cos(shearAng) * shearRad,
    y: 0.50 + Math.sin(shearAng) * shearRad,
    radius: 0.092,
    fx: (-Math.sin(shearAng) * 2.15 + Math.cos(shearAng) * 0.85) * shear,
    fy: (Math.cos(shearAng) * 2.15 + Math.sin(shearAng) * 0.85) * shear,
    temp: 0.85 + shear * 0.35,
    dyeR: 1.08,
    dyeG: 1.24,
    dyeB: 0.0,
    dyeA: 0.82,
    active: 1.0,
  });
}

export function buildSupercellVolumetricScene(scene, library, options = {}) {
  const { renderer = null, qualityTier = 0, isSoftwareGl = false } = options || {};

  const root = new THREE.Group();
  root.name = 'supercell-mesocyclone-zero-polygon-volumetric';
  scene.add(root);

  // 1. True 7-Pass GPU Navier-Stokes Solver (`storm` profile, circular 1:1 mesocyclone domain!)
  const solver = new NavierStokesSolver(renderer, {
    profile: 'storm',
    aspect: 1.0,
    qualityTier,
    isSoftwareGl: Boolean(isSoftwareGl),
    baseVelHeight: 256,
    dyeMultiplier: 2.0,
    jacobiIterations: 20,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
  });

  const noiseTex = createSeamlessStormNoiseLUT(256);
  const blueNoiseTex = library?.blueNoise || noiseTex;

  // Single clip-space fullscreen triangle (3 vertices — ZERO polygon cloud or ground meshes!)
  const triGeo = new THREE.BufferGeometry();
  triGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([
      -1, -1, 0,
       3, -1, 0,
      -1,  3, 0,
    ]), 3)
  );

  let activeBudget = getSupercellRaymarchBudget(qualityTier, isSoftwareGl);
  let lastDrive = computeSupercellAudioDrive({ energy: 0, bass: 0, mid: 0, high: 0, simTime: 4.0 }, 0, 'precision');
  let stormAngle = 0.65;
  let lastResolutionW = 1600;
  let lastResolutionH = 1200;

  const uniforms = {
    uNoiseTex: { value: noiseTex },
    uBlueNoiseTex: { value: blueNoiseTex },
    uFluidVel: { value: solver.velocityTexture },
    uFluidScalar: { value: solver.scalarTexture },
    uFluidCurl: { value: solver.curlTexture },
    uFluidEncoded: { value: solver.encodedMode ? 1.0 : 0.0 },
    uFluidEncodeRange: { value: solver.encodeRange },
    uResolution: { value: new THREE.Vector2(1600, 1200) },
    uTime: { value: 4.0 },
    uSimTime: { value: 4.0 },
    uStormAngle: { value: stormAngle },
    uAnvilGlow: { value: 0.25 },
    uEnergy: { value: 0.0 },
    uStageRig: { value: 0.0 },
    uLightningA: { value: 0.0 },
    uLightningB: { value: 0.0 },
    uFlashPosA: { value: new THREE.Vector3(2.0, 16.5, -54.0) },
    uFlashPosB: { value: new THREE.Vector3(-12.0, 21.0, -60.0) },
    uCamPos: { value: new THREE.Vector3(0.0, 4.4, 22.0) },
    uCamTarget: { value: new THREE.Vector3(0.0, 14.5, -58.0) },
    uTanHalfFov: { value: Math.tan((42 * Math.PI) / 360) },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
    uCloudSteps: { value: activeBudget.cloudSteps },
    uLightSteps: { value: activeBudget.lightSteps },
    uRainSteps: { value: activeBudget.rainSteps },
    uTerrainSteps: { value: activeBudget.terrainSteps },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SUPERCELL_VERTEX_SHADER,
    fragmentShader: SUPERCELL_FRAGMENT_SHADER,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  });

  const fullscreenTriangle = new THREE.Mesh(triGeo, material);
  fullscreenTriangle.frustumCulled = false;
  fullscreenTriangle.renderOrder = 0;
  root.add(fullscreenTriangle);

  const syncFluidBindings = () => {
    uniforms.uFluidVel.value = solver.velocityTexture;
    uniforms.uFluidScalar.value = solver.scalarTexture;
    uniforms.uFluidCurl.value = solver.curlTexture;
    uniforms.uFluidEncoded.value = solver.encodedMode ? 1.0 : 0.0;
    uniforms.uFluidEncodeRange.value = solver.encodeRange;
  };

  // Immediate warmup(80) on init when renderer is available so t=0 never looks empty!
  if (renderer) {
    const initSteps = isSoftwareGl ? 60 : 80;
    solver.warmup(renderer, initSteps, (s, _i, _tot, t) => {
      const wDrive = computeSupercellAudioDrive({ bass: 0.42, mid: 0.36, high: 0.28, energy: 0.36, simTime: t + 1.0 }, 0, 'precision');
      configureSupercellCfdEmitters(s, t + 1.0, wDrive);
    }, 1 / 50);
    syncFluidBindings();
  }

  return {
    root,
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    bgColor: 0x0a1019,
    vFovDeg: 42,
    initialTime: 5.5,
    exposure: 1.02,
    chromatic: 0.0008,
    vignette: 0.28,
    grain: 0.011,
    anamorphic: 0.10,
    anamorphicTint: 0x9eb4ff,
    gradeSat: 1.06,
    bloom: { threshold: 1.18, strength: 0.34, radius: 0.36 },
    cameraConfig: { baseDist: 22.0, heroHalfWidth: 34.0, margin: 1.06, minFactor: 0.92, maxFactor: 1.28 },

    warmup(ren, steps = 80, audioData = null, opts = {}) {
      if (!ren) return;
      const tier = opts.qualityTier ?? qualityTier;
      const sw = opts.isSoftwareGl ?? Boolean(isSoftwareGl);
      solver.syncBudget(ren, { aspect: 1.0, qualityTier: tier, isSoftwareGl: sw });
      const b0 = audioData?.bass ?? 0.48;
      const m0 = audioData?.mid ?? 0.40;
      const h0 = audioData?.high ?? 0.32;
      const e0 = audioData?.rmsLin ?? 0.42;
      const warmSteps = Math.max(40, Math.min(120, Math.round(Number(steps) || 80)));
      solver.warmup(ren, warmSteps, (s, _i, _tot, t) => {
        const wDrive = computeSupercellAudioDrive({ bass: b0, mid: m0, high: h0, energy: e0, simTime: t + 1.0 }, 0, 'precision');
        configureSupercellCfdEmitters(s, t + 1.0, wDrive);
      }, 1 / 50);
      syncFluidBindings();
    },

    update({
      ballistics: b,
      camera,
      adaptiveDist,
      yaw,
      pitch,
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
      activeBudget = getSupercellRaymarchBudget(tier, isSoftwareGl);
      uniforms.uCloudSteps.value = activeBudget.cloudSteps;
      uniforms.uLightSteps.value = activeBudget.lightSteps;
      uniforms.uRainSteps.value = activeBudget.rainSteps;
      uniforms.uTerrainSteps.value = activeBudget.terrainSteps;

      if (resolutionWidth > 0 && resolutionHeight > 0) {
        lastResolutionW = resolutionWidth;
        lastResolutionH = resolutionHeight;
        uniforms.uResolution.value.set(resolutionWidth, resolutionHeight);
      }

      const safeDt = Math.max(0.004, Math.min(0.05, Number(dt) || 1 / 60));
      const drive = computeSupercellAudioDrive(b, stageRig, ballisticsMode);
      lastDrive = drive;

      // Continuous energetic mesocyclone rotation (NEVER stalls when silent or without pointer!)
      stormAngle += safeDt * drive.rotationSpeed;
      uniforms.uTime.value = b.time;
      uniforms.uSimTime.value = b.simTime;
      uniforms.uStormAngle.value = stormAngle;
      uniforms.uAnvilGlow.value = drive.anvilGlowBoost;
      uniforms.uEnergy.value = clampRange(b.energy ?? 0, 0, 1.5);
      uniforms.uStageRig.value = Number(stageRig) || 0;

      // Drive Navier-Stokes storm emitters continuously every frame
      configureSupercellCfdEmitters(solver, b.simTime, drive);

      // Optional subtle additive pointer wake (NEVER required for motion!)
      if (pointer && pointer.active > 0.01) {
        const wakeForce = 6.5 * drive.modeGain;
        solver.setPointerWake({
          x: pointer.u,
          y: pointer.v,
          dx: pointer.du * wakeForce,
          dy: pointer.dv * wakeForce,
          radius: 0.055,
          active: Math.min(0.65, pointer.active),
          dyeR: 0.55,
          dyeG: 0.65,
          dyeB: 0.0,
          dyeA: 0.45,
        });
      }

      solver.setDynamicParams({
        swirlStrength: drive.swirlStrength,
        buoyancy: drive.buoyancy,
        vorticityStrength: drive.vorticityStrength,
        advectScale: 1.02 + drive.liveDrive * 0.28,
      });

      // Localized internal volumetric sheet-lightning pockets nestled inside front-facing mesocyclone cavities
      const seedA = (b.lightningSeed || 0) * 2.9 + Math.floor(b.simTime * 1.15) * 1.73;
      const seedB = seedA * 1.61 + 2.4;
      uniforms.uFlashPosA.value.set(
        Math.cos(seedA) * 10.5,
        12.5 + Math.abs(Math.sin(seedA * 1.3)) * 6.5,
        -50.0 + Math.sin(seedA) * 5.5
      );
      uniforms.uFlashPosB.value.set(
        Math.cos(seedB) * 18.0 + 3.0,
        19.5 + Math.abs(Math.cos(seedB * 1.1)) * 5.5,
        -53.0 + Math.sin(seedB) * 6.5
      );
      uniforms.uLightningA.value = drive.lightningA;
      uniforms.uLightningB.value = drive.lightningB;

      if (colorTintHex && colorTintStrength > 0.001) {
        uniforms.uTintColor.value.set(colorTintHex);
        uniforms.uTintStrength.value = Math.max(0.0, Math.min(0.84, colorTintStrength));
      } else {
        uniforms.uTintColor.value.setHex(0xffffff);
        uniforms.uTintStrength.value = 0.0;
      }

      // Monumental Great Plains storm-chaser camera: anchors rotating mothership & horizon inside 4:3
      // while 21:9 & 32:9 ultrawide unveil the sweeping full span of the overshooting anvil!
      const driftX = Math.sin(b.slowTime * 0.085) * 3.8 + yaw * 14.0 + (b.tremorX || 0) * 2.2;
      const camY = Math.max(2.6, 4.4 + Math.cos(b.slowTime * 0.075) * 0.35 + pitch * 3.2 + (b.tremorY || 0) * 1.4);
      const camZ = 22.0 + (adaptiveDist - 22.0) * 0.36;
      const targetX = yaw * 6.5;
      const targetY = 14.5 + pitch * 4.0;
      const targetZ = -58.0;

      uniforms.uCamPos.value.set(driftX, camY, camZ);
      uniforms.uCamTarget.value.set(targetX, targetY, targetZ);
      uniforms.uTanHalfFov.value = Math.tan(((camera?.fov || 42) * Math.PI) / 360);

      if (camera) {
        camera.position.set(driftX, camY, camZ);
        camera.lookAt(targetX, targetY, targetZ);
      }

      return {
        shockCenterX: 0.5,
        shockCenterY: 0.45,
        shockRadius: 0.0,
        shockStrength: 0.0,
        godRayStrength: 0.0,
        anamorphic: 0.09 + drive.lightningA * 0.14,
      };
    },

    preRender(ren, _cam, { qualityTier: liveTier = 0, isSoftwareGl: sw = false, dt = 1 / 60, time = 0 } = {}) {
      const reallocated = solver.syncBudget(ren, { aspect: 1.0, qualityTier: liveTier, isSoftwareGl: sw });
      if (reallocated) {
        solver.warmup(ren, sw ? 56 : 80, (s, _i, _tot, t) => {
          configureSupercellCfdEmitters(s, t + 1.0, lastDrive);
        }, 1 / 50);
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
        pipeline: 'zero-polygon-cfd-volumetric-raymarch',
        polygonMeshes: 0,
        billboardCards: 0,
        fullscreenTriangles: 1,
        qualityTier: activeBudget.qualityTier,
        cloudSteps: activeBudget.cloudSteps,
        lightSteps: activeBudget.lightSteps,
        rainSteps: activeBudget.rainSteps,
        terrainSteps: activeBudget.terrainSteps,
        cfdGrid: [fluid.velWidth, fluid.velHeight],
        cfdDyeGrid: [fluid.dyeWidth, fluid.dyeHeight],
        jacobiIterations: fluid.jacobiIterations,
        cfdStepCount: fluid.stepCount,
        resolution: [lastResolutionW, lastResolutionH],
      };
    },

    dispose() {
      scene.remove(root);
      solver.dispose();
      triGeo.dispose();
      material.dispose();
      noiseTex.dispose();
    },
  };
}
