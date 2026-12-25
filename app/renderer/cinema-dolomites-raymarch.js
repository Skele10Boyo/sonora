// ============================================================================
//  SONORA — DOLOMITES ALPENGLOW (100% ZERO-POLYGON GLSL RAYMARCHED CINEMA)
// ============================================================================
//  Architecture:
//  - Single clip-space fullscreen triangle (ZERO polygon terrain/mountain meshes or billboards)
//  - Hardware-filtered 256x256 seamless RGBA value-noise LUT (single-fetch C1-cubic noise for 5K@60fps)
//  - Conservative Lipschitz-safe raymarching (adaptive step factor <= 0.42 + 6-step binary refinement)
//    so thin sawtooth Dolomite spires NEVER tear, double-image, or clip into the sky
//  - World-space pixel-footprint finite-difference normals (eps = max(0.0012, t * pixelFootprint))
//    with Nyquist octave attenuation so distant limestone cliffs and snow ledges NEVER shimmer
//  - 10-octave domain-warped ridged multifractal Seceda / Tre Cime / Cadini di Misurina massif
//    with multiplicative alpine crag carving, directional vertical couloir fluting, natural warped
//    sedimentary limestone strata, 3-tap raymarched crevice micro-AO, 24-step soft terrain shadows,
//    sheltered snow gullies (smoothstep(0.58, 0.82, N.y)), and rich spruce-pine/scree valley floor
//  - High-contrast "Enrosadira" rose-amber grazing alpenglow vs deep cobalt-indigo twilight shadows,
//    Rayleigh/Mie alpine dusk sky, and shadow-carved volumetric crepuscular god-rays (HG g = 0.72)
//  - 24-36 blue-noise/IGN jittered volumetric alpine sea-of-clouds pooling across the valley basin
//    with sculpted billowing cumulus crests, cool blue-slate undersides, and soft terrain contact
//  - Full Audio & Demo Tone reactivity via audio-ballistics.js (sub-bass swells -> selective HDR
//    alpenglow > 1.2 bloom + crepuscular shafts + backlit cloud billows; Spectral Flux -> ridge
//    sun-break flares; Spectral Centroid -> twilight warmth; Living Idle -> serene valley & camera glide)
// ============================================================================

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';

export const DOLOMITES_MAX_STEP_FACTOR = 0.42;

/**
 * Adaptive GPU raymarch step budget driven by FrameTimeGovernor quality tiers (0..3).
 * Preserves 24..36 volumetric valley-cloud steps across all tiers while targeting 60fps @ 5K.
 */
export function getDolomitesRaymarchBudget(qualityTier = 0, isSoftwareGl = false) {
  if (isSoftwareGl) {
    return {
      qualityTier: Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0))),
      terrainSteps: 120,
      binaryRefineSteps: 6,
      cloudSteps: 26,
      crepuscularSteps: 16,
      shadowSteps: 16,
      stepFactor: 0.38,
    };
  }
  const tier = Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0)));
  const table = [
    { qualityTier: 0, terrainSteps: 156, binaryRefineSteps: 6, cloudSteps: 36, crepuscularSteps: 20, shadowSteps: 24, stepFactor: 0.36 },
    { qualityTier: 1, terrainSteps: 140, binaryRefineSteps: 6, cloudSteps: 32, crepuscularSteps: 18, shadowSteps: 20, stepFactor: 0.38 },
    { qualityTier: 2, terrainSteps: 124, binaryRefineSteps: 6, cloudSteps: 28, crepuscularSteps: 16, shadowSteps: 18, stepFactor: 0.40 },
    { qualityTier: 3, terrainSteps: 108, binaryRefineSteps: 6, cloudSteps: 24, crepuscularSteps: 14, shadowSteps: 16, stepFactor: 0.42 },
  ];
  return table[tier];
}

function clampRange(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

/**
 * Pure deterministic mapping from AudioBallisticsDriver state to Dolomites optical energy drivers.
 * Guarantees calm Living Idle beauty when silent (energy = 0) and unmistakable HDR Enrosadira
 * alpenglow (> 1.2 bloom on grazed spires), crepuscular ray brightening, and backlit cloud swells on Demo Tone / music.
 */
export function computeDolomitesAudioDrive(ballistics = {}, stageRig = 0) {
  const rig = Number(stageRig) || 0;
  const rigMul = rig === 2 ? 1.20 : rig === 1 ? 1.12 : rig === 3 ? 0.68 : 1.0;

  const subBass = clampRange(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
  const bass = clampRange(ballistics.bass ?? subBass, 0, 1.5);
  const mid = clampRange(ballistics.mid ?? 0, 0, 1.5);
  const high = clampRange(ballistics.high ?? 0, 0, 1.5);
  const energy = clampRange(ballistics.energy ?? (bass * 0.55 + mid * 0.30 + high * 0.15), 0, 1.5);
  const incand = clampRange(ballistics.incandescence ?? (0.18 + subBass * 0.52 + energy * 0.30), 0, 1.5);
  const flux = clampRange(ballistics.spectralFlux ?? 0, 0, 1.5);
  const centroid = clampRange(ballistics.spectralCentroid ?? 0.36, 0, 1.0);
  const idleBlend = clampRange(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);

  const activeWeight = clampRange(1.0 - idleBlend * 0.92, 0.08, 1.0);
  const swellCore = clampRange((subBass * 0.56 + bass * 0.24 + energy * 0.20) * activeWeight, 0, 1.35);

  const alpenglowBoost = clampRange(
    (swellCore * 0.88 + Math.max(0, incand - 0.18) * 0.42) * rigMul,
    0,
    1.45
  );
  const crepuscularBoost = clampRange(
    (swellCore * 0.84 + mid * 0.22 * activeWeight + flux * 0.24) * rigMul,
    0,
    1.40
  );
  const cloudBacklight = clampRange(
    (swellCore * 0.86 + mid * 0.26 * activeWeight) * rigMul,
    0,
    1.40
  );
  const ridgeFlare = clampRange(
    (flux * 0.86 + Math.max(0, subBass - 0.30) * 0.34) * activeWeight * rigMul,
    0,
    1.20
  );
  const twilightWarmth = clampRange((centroid - 0.38) * 0.72 * activeWeight + swellCore * 0.14, -0.26, 0.40);

  return {
    alpenglowBoost,
    crepuscularBoost,
    cloudBacklight,
    ridgeFlare,
    twilightWarmth,
    activeWeight,
    rigMul,
    idleBlend,
  };
}

function createSeamlessNoiseLUT(size = 256) {
  const data = new Uint8Array(size * size * 4);
  let seed = 0x73c91a4f;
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

export const DOLOMITES_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const DOLOMITES_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform sampler2D uNoiseTex;
  uniform sampler2D uBlueNoiseTex;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSlowTime;
  uniform float uAlpenglowBoost;
  uniform float uCrepuscularBoost;
  uniform float uCloudBacklight;
  uniform float uRidgeFlare;
  uniform float uTwilightWarmth;
  uniform float uStageRig;
  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;
  uniform float uTanHalfFov;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  uniform float uTerrainSteps;
  uniform float uCloudSteps;
  uniform float uCrepuscularSteps;
  uniform float uShadowSteps;
  uniform float uStepFactor;

  const float PI = 3.14159265359;
  const float MAX_DIST = 285.0;
  const float CLOUD_Y0 = 4.2;
  const float CLOUD_Y1 = 13.8;
  const mat2 ROT_OCT = mat2(0.80, -0.60, 0.60, 0.80);

  // ---------------- SAFE MATH & HARDWARE LUT NOISE ----------------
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

  vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
  }

  // Blue-noise + Interleaved Gradient Noise jitter for banding-free volumetric marching
  float sampleBlueJitter(vec2 fragCoord) {
    float bn = texture2D(uBlueNoiseTex, (fragCoord + vec2(17.0, 31.0)) / 64.0).r;
    float ign = fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
    return fract(mix(ign, bn, 0.65));
  }

  // Single-fetch hardware-filtered C1-smooth value noise via 256x256 seamless LUT
  float vnoise2(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i + f + 0.5) / 256.0;
    return texture2D(uNoiseTex, uv).r;
  }

  vec2 vnoise2Pair(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i + f + 0.5) / 256.0;
    return texture2D(uNoiseTex, uv).rb;
  }

  float vnoise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i.xy + vec2(37.0, 17.0) * i.z) + f.xy;
    vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).rg;
    return mix(rg.x, rg.y, f.z);
  }

  // Smooth C1 maximum to join overlapping massifs with zero hard creases
  float smax(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / max(k, 1e-4);
    return max(a, b) + h * h * k * 0.25;
  }

  // Henyey-Greenstein phase function (g = 0.72 for crisp forward-scattered crepuscular rays & cloud rims)
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.045);
    return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
  }

  // ---------------- COLOR TRAY HARMONIZATION ----------------
  vec3 tintEnrosadira(vec3 col, float weight) {
    if (uTintStrength <= 0.001) return col;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 tinted = mix(vec3(lum), uTintColor * (lum * 1.48 + 0.02), 0.90);
    return mix(col, tinted, clamp(uTintStrength * weight, 0.0, 0.84));
  }

  // ---------------- UNIFIED GRAZING ENROSADIRA SUN DIRECTION ----------------
  // Low front-right grazing sunset rakes directly across the jagged Dolomite limestone faces,
  // igniting south/right facets in fiery crimson-copper Enrosadira while plunging left flanks and
  // vertical couloirs into deep velvety cobalt-indigo twilight shadow!
  vec3 getSunDir() {
    float elev = 0.162 + uTwilightWarmth * 0.014;
    return safeNorm(vec3(0.855, elev, 0.492));
  }

  // Warm sunset horizon azimuth (used for dusk sky glow & diagonal crepuscular saddle shafts)
  vec3 getSkySunsetDir() {
    return safeNorm(vec3(0.76, 0.105, -0.64));
  }

  // ---------------- A. SCULPTED DOLOMITES LIMESTONE MASSIF & VALLEY FLOOR ----------------
  // Rugged Dolomite massif envelope (sculpted multiplicatively by ridged multifractal crags -> ZERO cones!)
  float massifEnvelope(vec2 p, vec2 center, vec2 radii, float yaw, float peakH, float tilt) {
    vec2 q = rot2(yaw) * (p - center);
    q.x *= (q.x > 0.0 ? (1.0 + tilt) : (1.0 - tilt * 0.40));
    vec2 s = q / radii;
    float r2 = dot(s, s);
    float core = exp(-r2 * 1.18) * peakH;
    float apron = exp(-r2 * 0.36) * (peakH * 0.36);
    return core + apron;
  }

  // Tilted Seceda / Odle sawtooth alpine blade envelope (C-infinity continuous, ZERO cutoff steps!)
  float secedaEnvelope(vec2 p) {
    float xSpan = exp(-safePow((p.x + 28.0) / 28.0, 2.0));
    float ridgeZ = -60.0 + (p.x + 28.0) * 0.22 + sin(p.x * 0.065) * 3.5;
    float dz = p.y - ridgeZ;
    float zScale = dz > 0.0 ? 14.5 : 21.0;
    float crossEnv = exp(-safePow(dz / zScale, 2.0));
    float crestUndul = 0.78 + 0.22 * sin(p.x * 0.21 + 0.9) + 0.14 * cos(p.x * 0.41 - 0.5);
    return xSpan * crossEnv * crestUndul * 27.5;
  }

  // 10-octave domain-warped ridged multifractal Dolomites heightfield
  // All hero peaks framed cleanly at ~72-82% viewport height in BOTH 4:3 AND 21:9 (ZERO top clipping!)
  float terrainHeight(vec2 p, float pixelFootprint, int maxOctaves) {
    // 1. Rich undulating alpine valley floor (y ~ 1.2..4.6) with dark forested moraines & glacial basins
    vec2 vp = p * 0.020;
    float v1 = vnoise2(vp + vec2(4.2, 1.9));
    float v2 = vnoise2(vp * 2.5 + vec2(9.1, 3.7));
    float valleyBase = 1.1 + v1 * 2.3 + v2 * 1.0;

    // Dark alpine spruce-pine & rocky outcrop foreground valley shoulders framing lower corners
    float foreRidgeL = exp(-safePow((p.y - 18.0) / 15.0, 2.0)) * smoothstep(10.0, 42.0, -p.x) * 6.2;
    float foreRidgeR = exp(-safePow((p.y - 19.0) / 16.0, 2.0)) * smoothstep(14.0, 46.0, p.x) * 5.6;
    float valleyH = valleyBase + foreRidgeL + foreRidgeR;

    // 2. Macro Tectonic Dolomite Massif Envelopes (broad cathedral ridges + dramatic notched saddles)
    float env = 0.0;

    // Left-Center Hero: Iconic Seceda / Odle tilted sawtooth ridge
    env = smax(env, secedaEnvelope(p), 3.6);

    // Center-Right Hero: Tre Cime di Lavaredo / Cadini di Misurina Cathedral Triad (calibrated heights -> NEVER clipped!)
    env = smax(env, massifEnvelope(p, vec2(-2.5, -66.0), vec2(14.5, 13.0),  0.24, 24.5,  0.34), 3.8); // Cima Ovest
    env = smax(env, massifEnvelope(p, vec2(14.0, -62.0), vec2(16.0, 14.2), -0.22, 28.5,  0.38), 4.0); // Cima Grande (Hero Peak)
    env = smax(env, massifEnvelope(p, vec2(32.0, -65.0), vec2(14.5, 13.0),  0.32, 23.5, -0.28), 3.8); // Cima Piccola
    // Sweeping concave scree & talus foot ridges plunging softly into the valley cloud basin
    env = smax(env, massifEnvelope(p, vec2(8.0, -45.0),  vec2(26.0, 13.5), -0.14, 12.2,  0.18), 4.5);
    env = smax(env, massifEnvelope(p, vec2(-22.0, -44.0),vec2(22.0, 12.5),  0.18, 11.5, -0.18), 4.5);

    // Panoramic 21:9 & 32:9 Alpine Wings (Odle/Puez left, Sorapis/Cristallo right — balanced jagged summits!)
    env = smax(env, massifEnvelope(p, vec2(-62.0, -70.0), vec2(20.0, 16.0),  0.24, 21.5,  0.30), 4.4);
    env = smax(env, massifEnvelope(p, vec2(-96.0, -78.0), vec2(24.0, 18.5), -0.20, 22.0,  0.24), 4.8);
    env = smax(env, massifEnvelope(p, vec2(-132.0,-86.0), vec2(28.0, 21.0),  0.26, 21.0, -0.18), 5.2);
    env = smax(env, massifEnvelope(p, vec2(58.0, -70.0),  vec2(19.0, 15.5), -0.26, 21.5,  0.28), 4.4);
    env = smax(env, massifEnvelope(p, vec2(92.0, -77.0),  vec2(23.0, 18.0),  0.18, 22.5, -0.22), 4.8);
    env = smax(env, massifEnvelope(p, vec2(128.0,-85.0),  vec2(27.0, 20.5), -0.24, 21.0,  0.20), 5.2);

    // Receding Distant Alpine Ridge Tiers (layered atmospheric depth visible through notched mountain saddles)
    float farTier1 = exp(-safePow((p.y + 120.0) / 28.0, 2.0)) * 22.5;
    float farTier2 = exp(-safePow((p.y + 175.0) / 36.0, 2.0)) * 25.5;
    env = smax(env, farTier1, 5.2);
    env = smax(env, farTier2, 6.0);

    // 3. 10-Octave Domain-Warped Ridged Multifractal Dolomite Crag Carving
    vec2 wp = p * 0.025;
    vec2 warp1 = (vnoise2Pair(wp * 0.85 + vec2(3.7, 6.2)) - 0.5) * 1.15;
    vec2 warp2 = (vnoise2Pair(wp * 2.05 + warp1 * 0.65 + vec2(11.3, 2.8)) - 0.5) * 0.44;
    vec2 q = wp + warp1 * 0.48 + warp2 * 0.24;

    float macroRidge = 0.0;
    float fineRidge = 0.0;
    float amp = 1.0;
    float freq = 1.0;
    float weight = 1.0;

    for (int i = 0; i < 10; i++) {
      if (i >= maxOctaves) break;
      float worldWaveLen = 1.0 / (0.025 * freq);
      float nyquistAtten = smoothstep(pixelFootprint * 2.0, pixelFootprint * 6.2, worldWaveLen);
      if (nyquistAtten < 0.004) break;

      float n = vnoise2(q * freq + vec2(float(i) * 13.7, float(i) * 7.3));
      float r = 1.0 - abs(n * 2.0 - 1.0);
      r = r * r;
      r *= weight;
      weight = clamp(r * 1.85, 0.20, 1.0);

      if (i < 3) {
        macroRidge += r * amp * nyquistAtten;
      } else {
        fineRidge += r * amp * nyquistAtten;
      }
      q = ROT_OCT * q;
      freq *= 2.05;
      amp *= 0.49;
    }

    // Directional vertical couloir fluting (authentic Dolomite vertical rock chimneys & buttress ribs)
    vec2 fluteUv = p * vec2(0.095, 0.028) + warp1 * 0.88;
    float f1 = 1.0 - abs(vnoise2(fluteUv) * 2.0 - 1.0);
    float f2 = 1.0 - abs(vnoise2(fluteUv * 2.25 + vec2(5.4, 2.9)) * 2.0 - 1.0);
    float couloirFlute = (f1 * 0.60 + f2 * 0.40);

    // Multiplicative crag sculpting carves broad envelopes into razor sawtooth Dolomite spires!
    float cragFactor = 0.46 + macroRidge * 0.86;
    float sculptedMassif = env * cragFactor;

    float cliffMask = smoothstep(4.5, 17.5, sculptedMassif);
    sculptedMassif += (fineRidge - 0.14) * 11.8 * cliffMask;
    sculptedMassif += (couloirFlute - 0.46) * 4.2 * cliffMask;

    // Subtle organic fractured limestone bedding ledges (noise-warped — ZERO uniform zebra striping!)
    float strataNoise = vnoise2(vec2(sculptedMassif * 0.24 + vnoise2(p * 0.04) * 1.8, p.x * 0.028));
    sculptedMassif += (strataNoise - 0.5) * 0.65 * smoothstep(9.0, 22.0, sculptedMassif);

    // Crisp alpine boulder & spruce-ridge micro-relief across foreground valley floor
    float valleyMask = 1.0 - smoothstep(4.0, 13.0, sculptedMassif);
    float totalH = valleyH + sculptedMassif + (fineRidge - 0.12) * 3.1 * valleyMask;

    return totalH;
  }

  // World-space pixel-footprint finite-difference surface normal (ZERO distant cliff shimmer!)
  vec3 calcTerrainNormal(vec3 p, float t, float pixelFootprintRad) {
    float worldFootprint = t * pixelFootprintRad;
    float eps = max(0.0012, worldFootprint);
    float hL = terrainHeight(p.xz - vec2(eps, 0.0), worldFootprint, 10);
    float hR = terrainHeight(p.xz + vec2(eps, 0.0), worldFootprint, 10);
    float hD = terrainHeight(p.xz - vec2(0.0, eps), worldFootprint, 10);
    float hU = terrainHeight(p.xz + vec2(0.0, eps), worldFootprint, 10);
    return safeNorm(vec3(hL - hR, 2.0 * eps, hD - hU));
  }

  // 3-Tap Raymarched Crevice Micro-AO (darkens recessed vertical limestone couloirs & fractured ledges)
  float calcTerrainMicroAO(vec3 p, vec3 N, float worldFootprint) {
    float d1 = 0.45;
    float d2 = 1.45;
    float d3 = 3.50;

    vec3 p1 = p + N * d1;
    vec3 p2 = p + N * d2;
    vec3 p3 = p + N * d3;

    float h1 = p1.y - terrainHeight(p1.xz, max(worldFootprint, 0.04), 7);
    float h2 = p2.y - terrainHeight(p2.xz, max(worldFootprint, 0.12), 6);
    float h3 = p3.y - terrainHeight(p3.xz, max(worldFootprint, 0.28), 5);

    float occ = clamp(1.0 - h1 / d1, 0.0, 1.0) * 0.46
              + clamp(1.0 - h2 / d2, 0.0, 1.0) * 0.34
              + clamp(1.0 - h3 / d3, 0.0, 1.0) * 0.28;

    return clamp(1.0 - occ * 0.85, 0.15, 1.0);
  }

  // Crisp Raymarched Soft Terrain Shadows toward grazing Enrosadira sun
  float calcSoftShadow(vec3 ro, vec3 rd, float maxT) {
    float res = 1.0;
    float t = 0.50;
    int maxSteps = int(uShadowSteps);
    for (int i = 0; i < 24; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      if (p.y > 96.0 && rd.y > 0.0) break;
      float h = p.y - terrainHeight(p.xz, 0.04 + 0.0020 * t, 5);
      if (h < 0.015) return 0.05;
      res = min(res, 6.8 * h / t);
      t += clamp(h * 0.38, 0.40, 6.5);
    }
    return clamp(res, 0.05, 1.0);
  }

  // ---------------- B. RAYLEIGH / MIE / OZONE ALPINE TWILIGHT SKY ----------------
  vec3 starField(vec3 rd) {
    if (rd.y < 0.10) return vec3(0.0);
    vec3 sp = rd * 195.0;
    vec3 id = floor(sp);
    vec3 f = fract(sp) - 0.5;
    vec3 rnd = hash33(id + 23.7);
    if (rnd.x < 0.984) return vec3(0.0);
    vec3 offset = (rnd - 0.5) * 0.54;
    float dist = length(f - offset);
    float core = 1.0 - smoothstep(0.008, 0.080, dist);
    float mag = safePow((rnd.x - 0.984) / 0.016, 1.8);
    float twinkle = 0.85 + 0.15 * sin(uTime * (1.3 + rnd.y * 2.4) + rnd.z * 42.0);
    vec3 col = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.92, 0.80), rnd.z);
    return col * core * (0.35 + 1.35 * mag) * twinkle * smoothstep(0.11, 0.38, rd.y);
  }

  vec3 evalAlpineTwilightSky(vec3 rd, vec3 skySunDir) {
    float up = clamp(rd.y, 0.0, 1.0);
    float sunDot = clamp(dot(rd, skySunDir), -1.0, 1.0);
    float warmShift = uTwilightWarmth;

    // Deep dramatic alpine twilight: royal cobalt-indigo zenith -> steel-violet mid -> warm rose-amber dusk horizon
    vec3 zenithCol = vec3(0.009, 0.020, 0.078) + vec3(0.005, 0.002, -0.004) * warmShift;
    vec3 midSkyCol = vec3(0.044, 0.060, 0.148) + vec3(0.024, 0.009, -0.014) * warmShift;
    vec3 horizonCool = vec3(0.16, 0.12, 0.23);
    vec3 horizonWarm = tintEnrosadira(vec3(0.74, 0.27, 0.18), 0.55);

    float sunAz = smoothstep(-0.35, 0.92, sunDot);
    vec3 horizonCol = mix(horizonCool, horizonWarm, sunAz * 0.80 + 0.14);

    vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.24, up));
    sky = mix(sky, zenithCol, smoothstep(0.18, 0.68, up));

    // Belt of Venus (soft pink-violet anti-twilight glow on left horizon)
    float antiSun = smoothstep(0.05, 0.85, -sunDot);
    float venusBand = exp(-safePow((up - 0.09) / 0.075, 2.0)) * antiSun;
    sky += tintEnrosadira(vec3(0.24, 0.09, 0.17), 0.45) * venusBand * 0.42;

    // Calibrated Mie golden-rose sunset horizon afterglow behind right ridges (NEVER blows out 21:9!)
    float mieGlow = hgPhase(sunDot, 0.62) * 0.22 + hgPhase(sunDot, 0.82) * 0.09;
    vec3 mieCol = tintEnrosadira(vec3(1.18, 0.48, 0.24), 0.66);
    sky += mieCol * mieGlow * (0.78 + uAlpenglowBoost * 0.28) * (1.0 - smoothstep(0.18, 0.62, up));

    // Delicate high-altitude alpine twilight cirrus wisps catching warm rose-gold afterglow
    if (rd.y > 0.03) {
      vec2 cloudUv = rd.xz / (rd.y + 0.22) * 1.25 + vec2(uSlowTime * 0.012, -uSlowTime * 0.005);
      float c1 = vnoise2(cloudUv * vec2(1.4, 3.2));
      float c2 = vnoise2(cloudUv * vec2(3.4, 6.8) + vec2(4.3, 1.7));
      float cirrus = smoothstep(0.58, 0.86, c1 * 0.62 + c2 * 0.38) * smoothstep(0.04, 0.22, rd.y) * (1.0 - smoothstep(0.42, 0.84, rd.y));
      vec3 cirrusCol = mix(vec3(0.19, 0.14, 0.27), tintEnrosadira(vec3(0.95, 0.38, 0.26), 0.65), sunAz * 0.82 + 0.18);
      sky = mix(sky, cirrusCol * (0.88 + uAlpenglowBoost * 0.24), cirrus * 0.46);
    }

    // Crisp emerging evening stars in deep indigo zenith
    sky += starField(rd) * (0.88 - clamp(uAlpenglowBoost * 0.12, 0.0, 0.22));

    return max(sky, vec3(0.0));
  }

  // ---------------- C. VOLUMETRIC CREPUSCULAR LIGHT SHAFTS (MOUNTAIN SADDLES) ----------------
  // Jittered optical-depth march carving distinct warm rose-gold sunbeams through notched Dolomite passes!
  // Uses Henyey-Greenstein g = 0.72 + crisp mountain occlusion shadows (bounded so cliffs never wash white!)
  vec3 evalCrepuscularShafts(vec3 ro, vec3 rd, vec3 skySunDir, float maxRayDist, float jitter) {
    float tStart = 18.0;
    float tEnd = min(maxRayDist, 148.0);
    if (tEnd <= tStart + 3.0) return vec3(0.0);

    float sunDot = dot(rd, skySunDir);
    float hg = hgPhase(sunDot, 0.72);
    float directionalPhase = 0.22 + clamp(hg * 1.05, 0.0, 1.55);

    int steps = int(uCrepuscularSteps);
    float stepLen = (tEnd - tStart) / float(steps);
    float t = tStart + stepLen * jitter;

    float litAccum = 0.0;
    for (int i = 0; i < 20; i++) {
      if (i >= steps) break;
      vec3 p = ro + rd * t;

      // Concentrate shafts cleanly in the mountain saddle & upper valley zone (y in 8..38)
      float altEnv = smoothstep(5.5, 13.5, p.y) * exp(-max(p.y - 12.0, 0.0) * 0.062);
      if (altEnv > 0.015) {
        // 2-tap occlusion probe toward sunset saddles carves crisp sunlit beams & dark shadow bars!
        vec3 s1 = p + skySunDir * 14.0;
        vec3 s2 = p + skySunDir * 34.0;
        float clear1 = smoothstep(-0.4, 2.4, s1.y - terrainHeight(s1.xz, 0.28, 4));
        float clear2 = smoothstep(-0.8, 3.4, s2.y - terrainHeight(s2.xz, 0.52, 4));
        float sunVis = clear1 * clear2;

        // Emphasize shafts right across the notched mountain saddle corridor (z in [-95, -18])
        float corridor = exp(-safePow((p.z + 56.0) / 34.0, 2.0));
        float mistStreak = 0.62 + 0.38 * vnoise2(vec2(p.x * 0.055 - p.y * 0.042, p.z * 0.035 + uSlowTime * 0.08));
        litAccum += sunVis * altEnv * corridor * mistStreak * stepLen;
      }
      t += stepLen;
    }

    vec3 shaftCol = tintEnrosadira(vec3(1.52, 0.62, 0.30), 0.72);
    // Subtle atmospheric depth when silent; clearly visible warm copper-gold saddle shafts on Demo Tone / bass swells!
    float audioGain = 0.24 + uCrepuscularBoost * 0.76 + uRidgeFlare * 0.22;
    float rigScale = uStageRig > 2.5 ? 0.55 : 1.0;
    vec3 raw = shaftCol * (litAccum * 0.0082 * directionalPhase * audioGain * rigScale);
    // Soft shoulder keeps rays atmospheric and translucent — NEVER clips rock behind to white!
    return raw / (1.0 + raw * 1.10);
  }

  // ---------------- D. VOLUMETRIC ALPINE SEA OF CLOUDS (SCULPTED VALLEY INVERSION) ----------------
  // 24-36 blue-noise jittered steps pooling organically across the alpine basin and curling around
  // the sweeping scree bases of Seceda & Tre Cime with soft depth-blended terrain contact!
  float evalCloudDensity(vec3 p, float terH) {
    float hNorm = clamp((p.y - CLOUD_Y0) / (CLOUD_Y1 - CLOUD_Y0), 0.0, 1.0);
    float vertProfile = smoothstep(0.0, 0.22, hNorm) * (1.0 - smoothstep(0.42, 1.0, hNorm));
    if (vertProfile < 0.004) return 0.0;

    // Soft terrain-clearance feathering: clouds curl gently around scree slopes with ZERO hard seams!
    float terrainClear = p.y - terH;
    float terrainSoft = smoothstep(-0.6, 3.0, terrainClear);
    if (terrainSoft < 0.004) return 0.0;

    // Sweeping valley basin sea-of-clouds pooling across z in [-62, +14], clearing gracefully in near foreground
    // so dark alpine spruce-pine ridges & textured valley scree peek clearly at bottom frame!
    float zBasin = (1.0 - smoothstep(2.0, 22.0, p.z)) * (1.0 - smoothstep(64.0, 108.0, -p.z));
    if (zBasin < 0.004) return 0.0;

    // Slow Living Idle alpine wind drift across the valley inversion layer
    vec3 drift = vec3(uSlowTime * 0.60, 0.0, -uSlowTime * 0.14);
    vec3 q = (p + drift) * vec3(0.044, 0.135, 0.044);

    // Multi-octave billowing cumulus deck with crisp wispy edges & shadowed indigo troughs!
    float n1 = vnoise3(q);
    float n2 = vnoise3(q * 2.18 + vec3(7.3, 2.1, 4.9));
    float n3 = vnoise3(q * 4.55 + vec3(13.1, 5.7, 9.4));
    float n4 = vnoise3(q * 8.60 + vec3(21.4, 3.8, 15.2));
    float fbm = n1 * 0.48 + n2 * 0.28 + n3 * 0.15 + n4 * 0.09;

    // Macro drifting cloud-bank architecture spans the full valley width (4:3 -> 32:9) with sculpted billows
    float bankMask = vnoise2((p.xz + drift.xz * 0.65) * 0.021 + vec2(1.8, 5.2));
    float billow = smoothstep(0.35, 0.74, fbm * (0.76 + 0.38 * bankMask) + (0.24 - hNorm * 0.44));
    return billow * vertProfile * terrainSoft * zBasin * 0.80;
  }

  // Returns vec4(scatteredCloudRGB, transmittance)
  vec4 marchValleyClouds(vec3 ro, vec3 rd, vec3 sunDir, float maxRayDist, float jitter) {
    float tA = 0.0;
    float tB = maxRayDist;

    if (abs(rd.y) > 1e-4) {
      float ty0 = (CLOUD_Y0 - ro.y) / rd.y;
      float ty1 = (CLOUD_Y1 - ro.y) / rd.y;
      tA = min(ty0, ty1);
      tB = max(ty0, ty1);
    } else if (ro.y < CLOUD_Y0 || ro.y > CLOUD_Y1) {
      return vec4(0.0, 0.0, 0.0, 1.0);
    }

    float tEnter = max(max(tA, 7.0), 0.0);
    float tExit = min(min(tB, maxRayDist), 140.0);
    if (tExit <= tEnter + 0.4) return vec4(0.0, 0.0, 0.0, 1.0);

    int steps = int(uCloudSteps);
    float stepLen = (tExit - tEnter) / float(steps);
    float t = tEnter + stepLen * jitter;

    float cosTheta = dot(rd, sunDir);
    float phase = mix(hgPhase(cosTheta, 0.72), hgPhase(cosTheta, -0.20), 0.36);

    // Rich high-contrast alpine inversion palette: warm golden-pink crests vs deep blue-slate undersides!
    vec3 sunTopCol = tintEnrosadira(vec3(1.16, 0.50, 0.36), 0.62);
    vec3 internalGlowCol = tintEnrosadira(vec3(1.48, 0.58, 0.28), 0.72);
    vec3 shadowUnderCol = vec3(0.028, 0.052, 0.135);
    vec3 skyBounceCol = vec3(0.115, 0.160, 0.295);

    float rigCloudScale = uStageRig > 2.5 ? 0.68 : 1.0;

    vec3 accumLight = vec3(0.0);
    float trans = 1.0;

    for (int i = 0; i < 36; i++) {
      if (i >= steps || trans < 0.025) break;
      vec3 p = ro + rd * t;
      float terH = terrainHeight(p.xz, 0.28, 4);
      float dens = evalCloudDensity(p, terH);

      if (dens > 0.003) {
        // Soft depth feather right before terrain hit -> ZERO hard intersection seams!
        float depthFeather = smoothstep(0.0, 4.2, maxRayDist - t);
        dens *= depthFeather;

        float hNorm = clamp((p.y - CLOUD_Y0) / (CLOUD_Y1 - CLOUD_Y0), 0.0, 1.0);
        // 2-tap sun extinction through cloud billow
        vec3 sPos1 = p + sunDir * 2.4;
        vec3 sPos2 = p + sunDir * 6.5;
        float dSun1 = evalCloudDensity(sPos1, terH);
        float dSun2 = evalCloudDensity(sPos2, terH);
        float sunOD = (dSun1 * 2.6 + dSun2 * 4.6) * 2.05;

        // Multi-scattering Beer-Lambert approximation (crisp sunlit pillow tops + deep sculpted indigo troughs!)
        float msBeer = 0.62 * exp(-sunOD) + 0.28 * exp(-sunOD * 0.28) + 0.10 * exp(-sunOD * 0.08);
        float powder = 1.0 - 0.54 * exp(-dens * 5.8);

        // Coarse mountain shadow projected across the valley cloud deck
        vec3 mProbe = p + sunDir * 22.0;
        float mtnShadow = smoothstep(-2.0, 6.0, mProbe.y - terrainHeight(mProbe.xz, 0.5, 4));
        float sunLit = msBeer * powder * (0.22 + 0.78 * mtnShadow) * smoothstep(0.10, 0.80, hNorm);

        vec3 direct = sunTopCol * sunLit * (0.55 + phase * 1.05) * (0.76 + uAlpenglowBoost * 0.42);
        vec3 ambient = mix(shadowUnderCol, skyBounceCol, smoothstep(0.08, 0.86, hNorm));

        // Audio-reactive warm internal backlighting glowing through cloud billows on sub-bass swells
        float thinMargin = exp(-dens * 2.6) * (0.32 + 0.68 * hNorm);
        vec3 audioBacklit = internalGlowCol * thinMargin * uCloudBacklight * 0.62 * (0.35 + 0.65 * mtnShadow);

        vec3 sampleCol = (direct + ambient + audioBacklit) * rigCloudScale;
        float stepExt = dens * stepLen * 0.42;
        float stepTrans = exp(-stepExt);
        accumLight += trans * sampleCol * (1.0 - stepTrans);
        trans *= stepTrans;
      }
      t += stepLen;
    }

    return vec4(accumLight, trans);
  }

  // ---------------- E. DOLOMITES LIMESTONE, SNOW & ALPINE VALLEY FLOOR SHADING ----------------
  vec3 applyAerialPerspective(vec3 col, float dist, vec3 p, vec3 rd, vec3 skySunDir) {
    float sunDot = clamp(dot(rd, skySunDir), -1.0, 1.0);
    // Crisp high-altitude mountain air: subtle cool indigo depth separation, NEVER milky wash!
    float valleyDensity = 0.0018 + exp(-max(p.y - 4.0, 0.0) * 0.070) * 0.0022;
    float fogAmt = 1.0 - exp(-safePow(max(dist - 24.0, 0.0) * valleyDensity, 1.28));

    vec3 coolHaze = vec3(0.048, 0.072, 0.168);
    vec3 warmHaze = tintEnrosadira(vec3(0.34, 0.15, 0.21), 0.52);
    float warmBlend = clamp(smoothstep(14.0, 36.0, p.y) * 0.42 + smoothstep(0.15, 0.92, sunDot) * 0.40, 0.0, 0.74);
    vec3 hazeCol = mix(coolHaze, warmHaze, warmBlend) * (0.90 + uAlpenglowBoost * 0.14);

    return mix(col, hazeCol, clamp(fogAmt, 0.0, 0.64));
  }

  // Nyquist-filtered 3D fractured Dolomitic limestone rock detail for sheer vertical cliff walls
  // Carves architectural buttress ribs, sedimentary ledges, and vertical fissures with ZERO distant shimmer!
  float sampleCliffRock3D(vec3 p, float nyqMid, float nyqFine) {
    // 1. Macro Dolomite buttress facets & natural fractured blocks (isotropic -> zero horizontal stripes!)
    vec3 q0 = p * vec3(0.13, 0.11, 0.13);
    float w0 = vnoise3(q0 * 0.78 + vec3(3.1, 1.9, 6.4));
    float macroLedge = (1.0 - abs(vnoise3(q0 + vec3(w0 * 0.90, w0 * 0.85, -w0 * 0.80)) * 2.0 - 1.0));
    macroLedge = macroLedge * macroLedge;

    // 2. Vertical limestone dihedral chimneys & fracture cleavage
    vec3 q1 = p * vec3(0.32, 0.12, 0.32);
    float vertRibs = (1.0 - abs(vnoise3(q1 + vec3(w0 * 0.60, 2.7, -w0 * 0.50)) * 2.0 - 1.0));
    vertRibs = vertRibs * vertRibs;

    // 3. Mid-frequency fractured limestone planes + fine rock grain (Nyquist-attenuated)
    float midCracks = (1.0 - abs(vnoise3(p * vec3(0.42, 0.24, 0.42) + vec3(9.4, 3.2, 6.1)) * 2.0 - 1.0)) * nyqMid;
    float micro = (vnoise3(p * vec3(1.10, 0.90, 1.10) + vec3(4.1, 8.7, 2.9)) - 0.5) * nyqFine;
    return macroLedge * 0.44 + vertRibs * 0.48 + midCracks * 0.26 + micro * 0.16;
  }

  vec3 perturbCliffNormal3D(vec3 p, vec3 N, float worldFootprint, out float cliffCavity) {
    float steepness = smoothstep(0.14, 0.62, 1.0 - clamp(N.y, 0.0, 1.0)) * smoothstep(7.0, 14.5, p.y);
    cliffCavity = 1.0;
    if (steepness < 0.01) return N;
    float nyqMid = smoothstep(worldFootprint * 2.0, worldFootprint * 6.0, 2.2);
    float nyqFine = smoothstep(worldFootprint * 2.0, worldFootprint * 6.0, 0.95);
    float nyqBase = smoothstep(worldFootprint * 2.0, worldFootprint * 6.0, 6.5);
    if (nyqBase < 0.01) return N;

    float e = max(0.10, worldFootprint * 1.9);
    float c0 = sampleCliffRock3D(p, nyqMid, nyqFine);
    float cx = sampleCliffRock3D(p + vec3(e, 0.0, 0.0), nyqMid, nyqFine);
    float cy = sampleCliffRock3D(p + vec3(0.0, e, 0.0), nyqMid, nyqFine);
    float cz = sampleCliffRock3D(p + vec3(0.0, 0.0, e), nyqMid, nyqFine);
    vec3 g = vec3(cx - c0, cy - c0, cz - c0) / e;
    // Cavity darkening inside recessed 3D vertical cracks & fractured buttresses
    cliffCavity = mix(1.0, clamp(0.62 + c0 * 0.56, 0.60, 1.06), steepness * nyqBase);
    // Project gradient tangentially onto cliff surface so micro-relief never flips normal inward
    vec3 tGrad = g - N * dot(g, N);
    return safeNorm(N - tGrad * (1.05 * steepness * nyqBase));
  }

  vec3 shadeDolomitesTerrain(vec3 p, vec3 geoN, vec3 V, vec3 sunDir, float t, float pixelFootprintRad) {
    float worldFootprint = t * pixelFootprintRad;

    // 3D fractured limestone micro-relief normal & fissure cavity on sheer cliff walls (ZERO shimmer!)
    float cliffCavity = 1.0;
    vec3 N = perturbCliffNormal3D(p, geoN, worldFootprint, cliffCavity);

    // 3-Tap Raymarched Crevice Micro-AO & 24-Step Soft Terrain Shadow
    float microAO = calcTerrainMicroAO(p, geoN, worldFootprint) * cliffCavity;
    float shadow = calcSoftShadow(p + geoN * max(0.20, worldFootprint * 2.4), sunDir, 96.0);

    // 1. Natural Organic Dolomitic Sedimentary Strata & Vertical Weathering Fissures (ZERO uniform zebra stripes!)
    float strataWarp = vnoise2(p.xz * 0.038 + vec2(2.1, 5.4)) * 5.2 + vnoise2(p.xz * 0.11) * 1.6;
    float strataY = p.y * 0.42 + p.x * 0.045 + strataWarp;
    // Irregular natural geological layer variation from multi-octave value noise (not periodic sin() stripes!)
    float bed1 = vnoise2(vec2(strataY * 0.55, p.x * 0.025 + p.z * 0.025));
    float bed2 = vnoise2(vec2(strataY * 1.65 + 4.2, p.z * 0.048 - p.x * 0.032));
    float strataVar = clamp(bed1 * 0.62 + bed2 * 0.38, 0.0, 1.0);

    // Subtle thin fracture bedding seams + crisp vertical limestone rainwater weathering streaks
    float fineCrack = smoothstep(0.32, 0.86, vnoise2(vec2(p.x * 0.22 + p.z * 0.18, p.y * 0.36)));
    float vertStreak = smoothstep(0.22, 0.82, vnoise2(vec2(p.x * 0.54 + p.z * 0.42, p.y * 0.085)));

    // Pale Dolomitic limestone carbonate albedo (~0.36 - 0.52): warm ivory-gray & cool silver-carbonate layers
    vec3 limCool = vec3(0.35, 0.36, 0.42);
    vec3 limPale = vec3(0.49, 0.47, 0.46);
    vec3 limWarm = vec3(0.53, 0.48, 0.44);
    vec3 limestoneAlbedo = mix(limCool, mix(limPale, limWarm, fineCrack), smoothstep(0.20, 0.80, strataVar));
    limestoneAlbedo *= (0.76 + 0.26 * vertStreak) * mix(0.84, 1.06, clamp((cliffCavity - 0.54) / 0.54, 0.0, 1.0));

    // 2. Alpine Talus Scree Aprons & Rich Textured Sub-Alpine Spruce-Pine Valley Floor
    float lowSlope = smoothstep(0.44, 0.84, N.y);
    float valleyElev = 1.0 - smoothstep(6.0, 14.5, p.y);
    float screeElev = smoothstep(4.8, 11.5, p.y) * (1.0 - smoothstep(14.5, 23.0, p.y));

    float sc1 = vnoise2(p.xz * 0.46 + vec2(1.4, 8.2));
    float sc2 = vnoise2(p.xz * 1.65 + vec2(6.7, 3.1));
    float sc3 = vnoise2(p.xz * 4.20 + vec2(3.3, 9.5));
    float pineClusters = smoothstep(0.26, 0.78, sc1 * 0.48 + sc2 * 0.34 + sc3 * 0.18);
    float boulderSpeck = smoothstep(0.34, 0.82, sc2 * 0.58 + sc3 * 0.42);

    vec3 screeAlbedo = mix(vec3(0.20, 0.21, 0.25), vec3(0.36, 0.35, 0.37), boulderSpeck);
    vec3 darkSpruce = vec3(0.024, 0.048, 0.044);
    vec3 alpinePine = vec3(0.058, 0.088, 0.062);
    vec3 valleyFloorAlbedo = mix(darkSpruce, alpinePine, pineClusters);
    valleyFloorAlbedo = mix(valleyFloorAlbedo, screeAlbedo * 0.78, smoothstep(0.34, 0.68, 1.0 - N.y));

    float screeMask = clamp(screeElev * lowSlope * 0.84, 0.0, 0.84);
    float valleyMask = clamp(valleyElev * smoothstep(0.28, 0.68, N.y), 0.0, 0.96);

    vec3 albedo = mix(limestoneAlbedo, screeAlbedo, screeMask);
    albedo = mix(albedo, valleyFloorAlbedo, valleyMask);

    // 3. Sheltered Snow Gullies & High Alpine Ledges (strictly smoothstep(0.58, 0.82, N.y) gated by true geometric slope!)
    float snowNoise = vnoise2(p.xz * 0.15 + vec2(4.1, 7.6));
    float gullyPocket = (1.0 - microAO) * 0.12;
    float snowSlope = smoothstep(0.58, 0.82, N.y + (snowNoise - 0.5) * 0.12 + gullyPocket)
                    * smoothstep(0.36, 0.64, geoN.y);
    float snowAlt = smoothstep(12.0, 22.5, p.y + (snowNoise - 0.5) * 4.0);
    float snowMask = clamp(snowSlope * snowAlt, 0.0, 0.92);

    vec3 snowAlbedo = vec3(0.84, 0.88, 0.94);
    albedo = mix(albedo, snowAlbedo, snowMask);

    // 4. Physical "Enrosadira" Grazing Sunset Alpenglow + Controlled HDR Bloom on Active Sub-Bass Swells
    float ndl = max(dot(N, sunDir), 0.0);

    // Lower valley stays in cool deep twilight shadow while upper spires catch blazing Enrosadira!
    float alpenglowElev = smoothstep(9.5, 22.5, p.y + p.x * 0.04);

    // Traveling Spectral Flux sun-break flare rippling warmly across high Dolomite crests
    float flareWave = 0.5 + 0.5 * sin(p.x * 0.13 - uTime * 2.2 + p.y * 0.10);
    float ridgeFlareGain = uRidgeFlare * 0.48 * smoothstep(14.0, 28.0, p.y) * (0.45 + 0.55 * flareWave);

    // Saturated Dolomite Enrosadira chroma (incandescent rose-crimson -> copper-gold -> warm crest glow)
    vec3 roseCrimson = tintEnrosadira(vec3(2.05, 0.48, 0.24), 0.64);
    vec3 copperGold  = tintEnrosadira(vec3(2.45, 0.94, 0.38), 0.56);
    vec3 sunColor = mix(roseCrimson, copperGold, smoothstep(16.0, 34.0, p.y));

    float rigGlow = uStageRig > 1.5 && uStageRig < 2.5 ? 1.16 : (uStageRig > 2.5 ? 0.72 : 1.0);
    // Calibrated HDR range: silent idle stays rich textured rose-amber (~0.85..1.12);
    // active Demo Tone swells ignite grazed spire crowns cleanly into 1.30..1.95 HDR bloom WITHOUT whiteout!
    float sunPower = (1.16 + uAlpenglowBoost * 0.68 + ridgeFlareGain) * rigGlow;
    vec3 rawDirect = albedo * sunColor * ndl * shadow * alpenglowElev * sunPower;
    // Soft highlight compression on broad cliff faces preserves crisp rock texture while letting crests bloom > 1.2!
    vec3 directLight = rawDirect / (1.0 + rawDirect * 0.22);

    // Grazing incandescent rim catch along razor spire crests (pushes peak ridges cleanly over HDR bloom threshold > 1.2!)
    float NoV = max(dot(N, V), 0.0);
    float rim = safePow(1.0 - NoV, 2.8) * smoothstep(-0.08, 0.78, dot(N, sunDir)) * shadow * smoothstep(13.0, 26.0, p.y);
    directLight += tintEnrosadira(vec3(2.15, 0.78, 0.36), 0.64) * rim * (0.20 + uAlpenglowBoost * 0.56 + ridgeFlareGain * 0.52) * rigGlow;

    // Crisp subtle specular glint on high snow ledges & faceted limestone
    vec3 H = safeNorm(sunDir + V);
    float specPow = mix(26.0, 56.0, snowMask);
    float spec = safePow(max(dot(N, H), 0.0), specPow) * ndl * shadow * alpenglowElev;
    directLight += sunColor * spec * mix(0.045, 0.18, snowMask) * (0.85 + uAlpenglowBoost * 0.38);

    // 5. Deep Cobalt-Indigo / Steel-Blue Twilight Hemisphere Skylight + Warm Rock Bounce in Shadows
    float hemi = 0.5 + 0.5 * N.y;
    vec3 deepShadowFill = vec3(0.020, 0.042, 0.118);
    vec3 twilightSkyFill = vec3(0.082, 0.140, 0.305);
    vec3 skyAmbient = mix(deepShadowFill, twilightSkyFill, hemi);

    // Subtle warm bounced alpenglow light inside shadowed cliffs facing sunlit spires
    float bounceFace = clamp(0.5 - 0.5 * dot(N, sunDir), 0.0, 1.0) * smoothstep(10.0, 26.0, p.y);
    vec3 warmBounce = tintEnrosadira(vec3(0.095, 0.036, 0.034), 0.48) * bounceFace * (0.45 + uAlpenglowBoost * 0.42);

    vec3 ambient = albedo * (skyAmbient + warmBounce) * microAO;

    return ambient + directLight;
  }

  // ---------------- F. CONSERVATIVE LIPSCHITZ-SAFE RAYMARCHING + BINARY REFINEMENT ----------------
  float marchTerrain(vec3 ro, vec3 rd, float maxT, float pixelFootprintRad) {
    if (rd.y > 0.56) return -1.0;

    float t = 1.0;
    float prevT = t;
    float stepFactor = min(uStepFactor, 0.44);
    int maxSteps = int(uTerrainSteps);

    for (int i = 0; i < 160; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      if (p.y > 96.0 && rd.y > 0.0) return -1.0;

      float worldFootprint = max(0.002, t * pixelFootprintRad);
      float h = p.y - terrainHeight(p.xz, worldFootprint, 7);

      if (h < max(0.0014, 0.0011 * t)) {
        // 6-iteration binary search refinement locks razor-sharp jagged silhouettes with zero edge wobble
        float lo = prevT;
        float hi = t;
        for (int b = 0; b < 6; b++) {
          float mid = 0.5 * (lo + hi);
          vec3 mp = ro + rd * mid;
          float mh = mp.y - terrainHeight(mp.xz, worldFootprint, 8);
          if (mh < 0.0) hi = mid; else lo = mid;
        }
        return 0.5 * (lo + hi);
      }

      prevT = t;
      // Strictly Lipschitz-safe adaptive step <= 0.42*h prevents spire tearing or double-imaging!
      float minStep = max(0.06, 0.0038 * t);
      t += clamp(h * stepFactor, minStep, 7.6);
    }
    // Downward valley rays that exhaust step budget skimming a near ridge land on the alpine basin (zero sky slivers!)
    if (rd.y < -0.008) {
      float tFloor = (2.4 - ro.y) / rd.y;
      if (tFloor > 1.0 && tFloor < maxT) return tFloor;
    }
    return -1.0;
  }

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    vec2 ndc = vUv * 2.0 - 1.0;
    float aspect = res.x / res.y;

    // Locked vertical FOV camera basis (seamless 4:3 -> 16:9 -> 21:9 -> 32:9 @ 5K framing)
    vec3 ro = uCamPos;
    vec3 forward = safeNorm(uCamTarget - ro);
    vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, forward);

    vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);
    float pixelFootprintRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);
    float jitter = sampleBlueJitter(gl_FragCoord.xy);
    vec3 sunDir = getSunDir();
    vec3 skySunDir = getSkySunsetDir();

    // 1. Raymarch zero-polygon Dolomite limestone massif & alpine valley floor
    float tTer = marchTerrain(ro, rd, MAX_DIST, pixelFootprintRad);
    float sceneDepth = tTer > 0.0 ? tTer : MAX_DIST;

    vec3 color = vec3(0.0);
    if (tTer > 0.0) {
      vec3 p = ro + rd * tTer;
      vec3 N = calcTerrainNormal(p, tTer, pixelFootprintRad);
      color = shadeDolomitesTerrain(p, N, -rd, sunDir, tTer, pixelFootprintRad);
      color = applyAerialPerspective(color, tTer, p, rd, skySunDir);
    } else {
      color = evalAlpineTwilightSky(rd, skySunDir);
    }

    // 2. Composite Volumetric Alpine Sea of Clouds (depth-aware soft contact around mountain feet)
    vec4 clouds = marchValleyClouds(ro, rd, sunDir, sceneDepth, jitter);
    color = color * clouds.a + clouds.rgb;

    // 3. Add Shadow-Carved Volumetric Crepuscular God-Ray Shafts slicing through notched mountain passes
    vec3 godRays = evalCrepuscularShafts(ro, rd, skySunDir, sceneDepth, jitter);
    color += godRays * (0.45 + 0.55 * clouds.a);

    // Hard NaN/Inf & negative guard (Apple-Metal / WebGL2 HDR bloom safety)
    color = max(color, vec3(0.0));
    if (any(isnan(color)) || any(isinf(color))) {
      color = vec3(0.0);
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;

export function buildDolomitesRaymarchScene(scene, library, options = {}) {
  const { qualityTier = 0, isSoftwareGl = false } = options || {};
  const root = new THREE.Group();
  root.name = 'dolomites-alpenglow-zero-polygon-raymarch';
  scene.add(root);

  const noiseTex = createSeamlessNoiseLUT(256);
  const blueNoiseTex = library?.blueNoise || noiseTex;

  // Single clip-space fullscreen triangle (3 vertices, ZERO polygon mountain or billboard meshes)
  const triGeo = new THREE.BufferGeometry();
  triGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([
      -1, -1, 0,
       3, -1, 0,
      -1,  3, 0,
    ]), 3)
  );

  let activeBudget = getDolomitesRaymarchBudget(qualityTier, isSoftwareGl);

  const uniforms = {
    uNoiseTex: { value: noiseTex },
    uBlueNoiseTex: { value: blueNoiseTex },
    uResolution: { value: new THREE.Vector2(1600, 1200) },
    uTime: { value: 3.6 },
    uSlowTime: { value: 1.8 },
    uAlpenglowBoost: { value: 0.25 },
    uCrepuscularBoost: { value: 0.20 },
    uCloudBacklight: { value: 0.20 },
    uRidgeFlare: { value: 0.0 },
    uTwilightWarmth: { value: 0.0 },
    uStageRig: { value: 0.0 },
    uCamPos: { value: new THREE.Vector3(-1.5, 22.8, 46.0) },
    uCamTarget: { value: new THREE.Vector3(2.0, 19.6, -56.0) },
    uTanHalfFov: { value: Math.tan((42 * Math.PI) / 360) },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
    uTerrainSteps: { value: activeBudget.terrainSteps },
    uCloudSteps: { value: activeBudget.cloudSteps },
    uCrepuscularSteps: { value: activeBudget.crepuscularSteps },
    uShadowSteps: { value: activeBudget.shadowSteps },
    uStepFactor: { value: activeBudget.stepFactor },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: DOLOMITES_VERTEX_SHADER,
    fragmentShader: DOLOMITES_FRAGMENT_SHADER,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  });

  const fullscreenTriangle = new THREE.Mesh(triGeo, material);
  fullscreenTriangle.frustumCulled = false;
  fullscreenTriangle.renderOrder = 0;
  root.add(fullscreenTriangle);

  let lastResolutionW = 1600;
  let lastResolutionH = 1200;

  return {
    root,
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    bgColor: 0x080e22,
    vFovDeg: 42,
    initialTime: 3.6,
    exposure: 1.02,
    chromatic: 0.0008,
    vignette: 0.22,
    grain: 0.010,
    anamorphic: 0.08,
    anamorphicTint: 0xff8254,
    gradeSat: 1.08,
    bloom: { threshold: 1.24, strength: 0.30, radius: 0.36 },
    cameraConfig: { baseDist: 46.0, heroHalfWidth: 28.0, margin: 1.08, minFactor: 0.92, maxFactor: 1.32 },

    update({
      ballistics: b,
      camera,
      adaptiveDist,
      yaw,
      pitch,
      stageRig,
      qualityTier: liveTier,
      colorTintHex,
      colorTintStrength,
      resolutionWidth,
      resolutionHeight,
    }) {
      const tier = Number.isFinite(liveTier) ? liveTier : qualityTier;
      activeBudget = getDolomitesRaymarchBudget(tier, isSoftwareGl);
      uniforms.uTerrainSteps.value = activeBudget.terrainSteps;
      uniforms.uCloudSteps.value = activeBudget.cloudSteps;
      uniforms.uCrepuscularSteps.value = activeBudget.crepuscularSteps;
      uniforms.uShadowSteps.value = activeBudget.shadowSteps;
      uniforms.uStepFactor.value = activeBudget.stepFactor;

      if (resolutionWidth > 0 && resolutionHeight > 0) {
        lastResolutionW = resolutionWidth;
        lastResolutionH = resolutionHeight;
        uniforms.uResolution.value.set(resolutionWidth, resolutionHeight);
      }

      const drive = computeDolomitesAudioDrive(b, stageRig);
      uniforms.uTime.value = b.time;
      uniforms.uSlowTime.value = b.slowTime;
      uniforms.uAlpenglowBoost.value = drive.alpenglowBoost;
      uniforms.uCrepuscularBoost.value = drive.crepuscularBoost;
      uniforms.uCloudBacklight.value = drive.cloudBacklight;
      uniforms.uRidgeFlare.value = drive.ridgeFlare;
      uniforms.uTwilightWarmth.value = drive.twilightWarmth;
      uniforms.uStageRig.value = Number(stageRig) || 0;

      if (colorTintHex && colorTintStrength > 0.001) {
        uniforms.uTintColor.value.set(colorTintHex);
        uniforms.uTintStrength.value = Math.max(0.0, Math.min(0.84, colorTintStrength));
      } else {
        uniforms.uTintColor.value.setHex(0xffffff);
        uniforms.uTintStrength.value = 0.0;
      }

      // Elevated alpine vista framing Seceda & Tre Cime cleanly at ~75-82% height across 4:3, 21:9 & 32:9
      const camX = -1.5 + Math.sin(b.slowTime * 0.07) * 2.4 + yaw * 11.5 + (b.tremorX || 0) * 0.9;
      const camY = Math.max(16.0, 22.8 + Math.cos(b.slowTime * 0.06) * 0.45 + pitch * 3.8);
      const camZ = 46.0 + (adaptiveDist - 46.0) * 0.46;
      const targetX = 2.0 + yaw * 4.5;
      const targetY = 19.6 + pitch * 6.0;
      const targetZ = -56.0;

      uniforms.uCamPos.value.set(camX, camY, camZ);
      uniforms.uCamTarget.value.set(targetX, targetY, targetZ);
      uniforms.uTanHalfFov.value = Math.tan(((camera?.fov || 42) * Math.PI) / 360);

      if (camera) {
        camera.position.set(camX, camY, camZ);
        camera.lookAt(targetX, targetY, targetZ);
      }

      return {
        shockCenterX: 0.5,
        shockCenterY: 0.56,
        shockRadius: 0.0,
        shockStrength: 0.0,
        heatShimmer: 0.0,
        godRayStrength: 0.0,
      };
    },

    getSceneMetrics() {
      return {
        pipeline: 'zero-polygon-glsl-raymarch',
        polygonMeshes: 0,
        fullscreenTriangles: 1,
        qualityTier: activeBudget.qualityTier,
        terrainSteps: activeBudget.terrainSteps,
        binaryRefineSteps: activeBudget.binaryRefineSteps,
        cloudSteps: activeBudget.cloudSteps,
        crepuscularSteps: activeBudget.crepuscularSteps,
        shadowSteps: activeBudget.shadowSteps,
        stepFactor: activeBudget.stepFactor,
        resolution: [lastResolutionW, lastResolutionH],
      };
    },

    dispose() {
      scene.remove(root);
      triGeo.dispose();
      material.dispose();
      noiseTex.dispose();
    },
  };
}
