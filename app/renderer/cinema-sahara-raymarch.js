// ============================================================================
//  SONORA — SAHARA GOLDEN DUNES (100% ZERO-POLYGON GLSL RAYMARCHED CINEMA)
// ============================================================================
//  Architecture:
//  - Single clip-space fullscreen triangle (ZERO polygon dune meshes or sprite billboards)
//  - Hardware-filtered 256x256 seamless RGBA value-noise LUT + blue-noise/IGN jitter
//  - Mathematical asymmetric wind-carved Barchan & Star Dune heightfield:
//      * Monumental diagonal foreground S-curve hero ridge as a sweeping leading line
//      * Layered multi-scale receding Sahara erg sea (6+ overlapping S-curved ridges)
//        using domain-warped sweeping S-curves driving sharp ridge profiles
//        (1.0 - pow(abs(sin(phase)), 0.72)) with asymmetric slip-face skew (~32-deg repose)
//  - Conservative Lipschitz-safe raymarching (stepFactor <= 0.45 + 6-step binary refinement)
//    and crisp raymarched soft terrain shadows (calcSoftShadow) from a low side-raking sun
//  - Wind-perpendicular aeolian sand ripples on sunlit windward flanks (suppressed on
//    smooth avalanche leeward slip-faces), strictly filtered by world-space pixel footprint
//    (zero distant moire shimmer)
//  - Oren-Nayar powdery rough sand diffuse + subtle ochre subsurface wrap + stochastic
//    sub-pixel GGX quartz micro-facet glints
//  - True 3D raymarched volumetric wind-sheared blowing sand veils tightly hugging razor
//    dune crests (crestCurvature * exp(-heightAboveDune * k)), advected downwind by
//    elongated curl-streamlines and backlit with Henyey-Greenstein Mie g = 0.80
//  - Full Audio & Demo Tone reactivity via audio-ballistics.js, Top-Bar Color Tray tinting,
//    Unified EQ Line compatibility, Stage Lighting Rig, and 4:3 -> 32:9 @ 5K framing
// ============================================================================

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';

export const SAHARA_MAX_STEP_FACTOR = 0.45;

/**
 * Adaptive GPU raymarch step budget driven by FrameTimeGovernor quality tiers (0..3).
 * Targets 60fps @ 5K while maintaining crisp razor dune crests and volumetric sand veils.
 */
export function getSaharaRaymarchBudget(qualityTier = 0, isSoftwareGl = false) {
  if (isSoftwareGl) {
    return {
      qualityTier: Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0))),
      terrainSteps: 128,
      binaryRefineSteps: 6,
      veilSteps: 24,
      shadowSteps: 20,
      stepFactor: 0.42,
    };
  }
  const tier = Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0)));
  const table = [
    { qualityTier: 0, terrainSteps: 148, binaryRefineSteps: 6, veilSteps: 32, shadowSteps: 28, stepFactor: 0.40 },
    { qualityTier: 1, terrainSteps: 132, binaryRefineSteps: 6, veilSteps: 28, shadowSteps: 24, stepFactor: 0.42 },
    { qualityTier: 2, terrainSteps: 118, binaryRefineSteps: 6, veilSteps: 24, shadowSteps: 20, stepFactor: 0.44 },
    { qualityTier: 3, terrainSteps: 104, binaryRefineSteps: 6, veilSteps: 20, shadowSteps: 18, stepFactor: 0.45 },
  ];
  return table[tier];
}

function clampRange(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

/**
 * Pure deterministic mapping from AudioBallisticsDriver state to Sahara optical energy drivers.
 * Silent Living Idle keeps serene golden-hour drift; active Demo Tone / music elevates backlit
 * crest sand-veil plumes, golden sun HDR bloom, wind-shear gusts, and quartz glint cascades.
 */
export function computeSaharaAudioDrive(ballistics = {}, stageRig = 0) {
  const rig = Number(stageRig) || 0;
  const rigMul = rig === 2 ? 1.22 : rig === 1 ? 1.12 : rig === 3 ? 0.64 : 1.0;

  const subBass = clampRange(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
  const bass = clampRange(ballistics.bass ?? subBass, 0, 1.5);
  const mid = clampRange(ballistics.mid ?? 0, 0, 1.5);
  const high = clampRange(ballistics.high ?? 0, 0, 1.5);
  const energy = clampRange(ballistics.energy ?? (bass * 0.55 + mid * 0.30 + high * 0.15), 0, 1.5);
  const incand = clampRange(ballistics.incandescence ?? (0.16 + subBass * 0.52 + energy * 0.32), 0, 1.5);
  const flux = clampRange(ballistics.spectralFlux ?? 0, 0, 1.5);
  const centroid = clampRange(ballistics.spectralCentroid ?? 0.38, 0, 1.0);
  const idleBlend = clampRange(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);

  const activeWeight = clampRange(1.0 - idleBlend * 0.92, 0.08, 1.0);
  const swellCore = clampRange((subBass * 0.56 + bass * 0.24 + energy * 0.20) * activeWeight, 0, 1.35);

  const sunGlowBoost = clampRange(
    (swellCore * 0.90 + Math.max(0, incand - 0.16) * 0.44) * rigMul,
    0,
    1.45
  );
  const veilBoost = clampRange(
    (swellCore * 0.94 + mid * 0.26 * activeWeight + flux * 0.28) * rigMul,
    0,
    1.45
  );
  const gustBoost = clampRange(
    (flux * 0.92 + Math.max(0, bass - 0.28) * 0.36) * activeWeight * rigMul,
    0,
    1.30
  );
  const glintBoost = clampRange(
    (high * 0.62 + flux * 0.54 + mid * 0.20) * activeWeight * rigMul,
    0,
    1.35
  );
  const heatWarmth = clampRange((centroid - 0.38) * 0.70 * activeWeight + swellCore * 0.16, -0.24, 0.42);

  return {
    sunGlowBoost,
    veilBoost,
    gustBoost,
    glintBoost,
    heatWarmth,
    activeWeight,
    rigMul,
    idleBlend,
  };
}

function createSeamlessNoiseLUT(size = 256) {
  const data = new Uint8Array(size * size * 4);
  let seed = 0x5a7e91d3;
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

export const SAHARA_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const SAHARA_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform sampler2D uNoiseTex;
  uniform sampler2D uBlueNoiseTex;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSlowTime;
  uniform float uSunGlowBoost;
  uniform float uVeilBoost;
  uniform float uGustBoost;
  uniform float uGlintBoost;
  uniform float uHeatWarmth;
  uniform float uStageRig;
  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;
  uniform float uTanHalfFov;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  uniform float uTerrainSteps;
  uniform float uVeilSteps;
  uniform float uShadowSteps;
  uniform float uStepFactor;

  const float PI = 3.14159265359;
  const float MAX_DIST = 260.0;
  const mat2 ROT_OCT = mat2(0.80, -0.60, 0.60, 0.80);

  // ---------------- SAFE MATH & HARDWARE LUT NOISE ----------------
  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  vec3 safeNorm(vec3 v) {
    float l2 = dot(v, v);
    return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  // Blue-noise + Interleaved Gradient Noise jitter for silky banding-free volumetric veils
  float sampleBlueJitter(vec2 fragCoord) {
    float bn = texture2D(uBlueNoiseTex, (fragCoord + vec2(19.0, 37.0)) / 64.0).r;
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

  float fbm2(vec2 p) {
    float s = 0.0;
    float a = 0.52;
    for (int i = 0; i < 3; i++) {
      s += vnoise2(p) * a;
      p = ROT_OCT * p * 2.03 + vec2(7.1, 3.7);
      a *= 0.48;
    }
    return s;
  }

  // Smooth C1 maximum for natural sweeping dune saddle intersections
  float smax(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / max(k, 1e-4);
    return max(a, b) + h * h * k * 0.25;
  }

  // Henyey-Greenstein phase function (g = 0.80 for incandescent backlit Saharan sand veils!)
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.032);
    return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
  }

  // ---------------- COLOR TRAY HARMONIZATION ----------------
  vec3 tintSahara(vec3 col, float weight) {
    if (uTintStrength <= 0.001) return col;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 tinted = mix(vec3(lum), uTintColor * (lum * 1.46 + 0.02), 0.88);
    return mix(col, tinted, clamp(uTintStrength * weight, 0.0, 0.84));
  }

  // ---------------- UNIFIED GOLDEN-HOUR SUN & PREVAILING WIND ----------------
  // Low side-raking golden-hour sun positioned perpendicular to the sweeping S-curved dune crests:
  // Right windward slopes blaze in molten honey-amber while steep ~32-deg left leeward slip-faces
  // plunge into velvety burnt-umber / deep violet-slate shadow!
  vec3 getSunDir() {
    float elev = 0.148 + uHeatWarmth * 0.012;
    return safeNorm(vec3(0.84, elev, -0.52));
  }

  // Visible low desert sun azimuth tucked cleanly inside the 4:3 upper-right golden-third
  // (keeps 4:3 and 21:9/32:9 framing balanced without blowing out the right ultrawide edge!)
  vec3 getSkySunDir() {
    float elev = 0.118 + uHeatWarmth * 0.010;
    return safeNorm(vec3(0.38, elev, -0.917));
  }

  // Prevailing Saharan wind blows from right-back (+X, -Z) across razor crests toward left-front (-X, +Z)
  vec2 getWindDir() {
    return normalize(vec2(-0.92, 0.39));
  }

  // ---------------- A. ASYMMETRIC WIND-CARVED BARCHAN & STAR DUNE HEIGHTFIELD ----------------
  // Asymmetric razor-crested barchan dune wave profile:
  //   - Sharp wind-sheared crest: 1.0 - pow(abs(sin(phase)), 0.72)
  //   - Asymmetric phase skew gives a gentle convex windward ramp facing the wind & sun (+X)
  //     and a steep ~32-degree concave avalanche leeward slip-face (-X) dropping into deep shadow!
  float barchanWave(float phase, float skewAmt, out float crestProx) {
    float skewed = phase + skewAmt * sin(phase * 2.0 - 0.30);
    float s = sin(skewed);
    float ridge = 1.0 - safePow(sqrt(s * s + 0.00030), 0.72);
    crestProx = exp(-s * s * 22.0);
    return clamp(ridge, 0.0, 1.0);
  }

  // Sculpted monumental asymmetric S-curved barchan spine:
  //   dx > 0 -> gradual sunlit convex windward slope (~13-16 deg)
  //   dx < 0 -> steep concave shadowed ~32-deg leeward slip-face
  float heroBarchanSpine(vec2 p, float xCenter, float windwardW, float leewardW, float peakH, out float crestProx) {
    float dx = p.x - xCenter;
    float w = dx >= 0.0 ? windwardW : leewardW;
    float u = dx / w;
    float absU = sqrt(u * u + 0.00035);
    float shape = max(0.0, 1.0 - safePow(absU, 0.76)) * exp(-u * u * 0.46);
    if (dx >= 0.0) {
      shape += 0.09 * exp(-u * u * 1.35) * smoothstep(0.0, 0.42, u);
    }
    crestProx = exp(-u * u * 24.0);
    return shape * peakH;
  }

  // Evaluates the full Saharan erg heightfield and returns:
  //   x = terrain height (world meters)
  //   y = razor crest proximity [0..1] (strictly concentrates blowing sand veils on sharp ridges!)
  vec2 evalDuneField(vec2 p) {
    float macroWarp = (vnoise2(p * 0.014 + vec2(2.7, 5.4)) - 0.5) * 4.2;

    // 1. MONUMENTAL FOREGROUND HERO S-CURVE DUNE SPINE (Classic Lawrence of Arabia / Dune leading line!)
    //    Sweeps right through the heart of 4:3: enters lower-center-right, curves gracefully left-center,
    //    then bends back right across midground — dividing luminous rippled gold (+X) from deep shadow slip-face (-X)!
    float heroCenter = 4.2 + sin(p.y * 0.056 + 0.65) * 11.2 + cos(p.y * 0.028 - 0.3) * 4.5 + macroWarp * 0.55;
    float heroSpan = exp(-safePow((p.y + 8.0) / 52.0, 2.0));
    float heroUndul = 0.84 + 0.16 * sin(p.y * 0.048 + 0.8);
    float heroCrestProx = 0.0;
    float heroH = heroBarchanSpine(
      p,
      heroCenter,
      24.0,   // sunlit convex windward ramp (+X)
      10.8,   // steep ~32-degree shadowed leeward slip-face (-X)
      14.2 * heroSpan * heroUndul,
      heroCrestProx
    );
    heroCrestProx *= smoothstep(0.22, 0.72, heroSpan);

    // 2. Left-Midground Sculpted Barchan Crescent Framing the Shadowed Trough
    float leftCenter = -27.0 + sin(p.y * 0.046 - 0.95) * 14.5 + cos(p.y * 0.024) * 5.2 + macroWarp * 0.65;
    float leftSpan = exp(-safePow((p.y + 38.0) / 66.0, 2.0));
    float leftCrestProx = 0.0;
    float leftH = heroBarchanSpine(
      p,
      leftCenter,
      25.5,
      11.5,
      18.6 * leftSpan * (0.82 + 0.18 * cos(p.y * 0.042 + 0.4)),
      leftCrestProx
    );
    leftCrestProx *= smoothstep(0.24, 0.72, leftSpan);

    // 3. Center-Right Sweeping Star-Dune Cathedral Ridge (Midground Hero Silhouette!)
    float midRightCenter = 24.0 + cos(p.y * 0.044 + 0.55) * 14.0 + sin(p.y * 0.022) * 5.8 - macroWarp * 0.55;
    float midRightSpan = exp(-safePow((p.y + 52.0) / 68.0, 2.0));
    float midRightCrestProx = 0.0;
    float midRightH = heroBarchanSpine(
      p,
      midRightCenter,
      27.0,
      12.2,
      19.8 * midRightSpan * (0.84 + 0.16 * sin(p.y * 0.038 - 0.6)),
      midRightCrestProx
    );
    midRightCrestProx *= smoothstep(0.24, 0.72, midRightSpan);

    // 4. Outer Ultrawide Flanks (21:9 & 32:9 endless sweeping barchan ocean!)
    float farLeftCenter = -66.0 + sin(p.y * 0.038 + 0.8) * 18.0;
    float farLeftCrestProx = 0.0;
    float farLeftH = heroBarchanSpine(p, farLeftCenter, 28.0, 13.0, 20.5 * exp(-safePow((p.y + 62.0) / 80.0, 2.0)), farLeftCrestProx);

    float farRightCenter = 66.0 + cos(p.y * 0.036 - 0.5) * 18.0;
    float farRightCrestProx = 0.0;
    float farRightH = heroBarchanSpine(p, farRightCenter, 28.0, 13.0, 20.0 * exp(-safePow((p.y + 64.0) / 80.0, 2.0)), farRightCrestProx);

    // 5. Layered Receding Multi-Scale Erg Dune Sea (6+ Organic Undulating Star-Dune Horizons — ZERO flat line!)
    float domainWarp = (fbm2(p * 0.010 + vec2(4.7, 9.2)) - 0.5) * 4.6;
    // Sweeping diagonal S-curved transverse erg wave family
    vec2 ergCoord1 = vec2(p.x * 0.58 - p.y * 0.815, p.x * 0.815 + p.y * 0.58);
    float sBend1 = sin(ergCoord1.y * 0.032 + 0.7) * 2.15 + domainWarp * 0.75;
    float phase1 = ergCoord1.x * 0.062 + sBend1;
    float c1 = 0.0;
    float wave1 = barchanWave(phase1, 0.36, c1);

    // Intersecting Saharan star-dune ridge family (sculpts pyramidal dune summits & curved horizon peaks!)
    vec2 ergCoord2 = vec2(p.x * 0.88 + p.y * 0.475, -p.x * 0.475 + p.y * 0.88);
    float sBend2 = cos(ergCoord2.y * 0.026 - 0.4) * 2.05 + domainWarp * 0.62;
    float phase2 = ergCoord2.x * 0.052 + sBend2;
    float c2 = 0.0;
    float wave2 = barchanWave(phase2, 0.34, c2);

    // Organic height variation across distant dunes so horizon skyline undulates dramatically (NEVER ruler-flat!)
    float duneScaleVar = 0.58 + 0.78 * vnoise2(p * 0.0085 + vec2(1.4, 6.8));
    float ergGrow = 1.0 - smoothstep(-28.0, 14.0, p.y);
    float outerWings = smoothstep(24.0, 70.0, abs(p.x));
    float ergAmp = mix(3.4, 17.5, clamp(ergGrow + outerWings * 0.55, 0.0, 1.0)) * duneScaleVar;

    // Gentle grand erg dome toward far distance (modulated by duneScaleVar so peaks rise organically!)
    float farTierRise = (1.0 - smoothstep(-175.0, -32.0, p.y)) * (4.5 + 7.5 * duneScaleVar);
    float ergH = smax(wave1 * ergAmp, wave2 * (ergAmp * 0.88), 1.65) + farTierRise;
    float ergCrest = max(c1 * step(wave2 * 0.88, wave1 + 0.10), c2 * step(wave1, wave2 * 0.88 + 0.10))
                   * clamp(ergGrow + outerWings * 0.45, 0.12, 1.0);

    // 6. Smooth-Max Union of Hero Spines + Receding Infinite Star-Dune Sea
    float h = smax(heroH, leftH, 1.8);
    h = smax(h, midRightH, 2.0);
    h = smax(h, farLeftH, 2.2);
    h = smax(h, farRightH, 2.2);
    h = smax(h, ergH, 2.4);

    float megaUndul = (vnoise2(p * 0.008 + vec2(11.3, 4.2)) - 0.5) * 2.6;
    h += megaUndul;

    // Sharp razor-crest mask strictly along the winning visible dune spines
    float crest = max(
      heroCrestProx * smoothstep(h - 1.1, h + 0.05, heroH + megaUndul),
      max(
        leftCrestProx * smoothstep(h - 1.2, h + 0.05, leftH + megaUndul),
        max(
          midRightCrestProx * smoothstep(h - 1.2, h + 0.05, midRightH + megaUndul),
          ergCrest * smoothstep(h - 1.4, h + 0.05, ergH + megaUndul) * 0.72
        )
      )
    );

    return vec2(h, clamp(crest, 0.0, 1.0));
  }

  float duneHeight(vec2 p) {
    return evalDuneField(p).x;
  }

  // World-space pixel-footprint finite-difference normal (silky slopes + razor S-curved crest line!)
  vec3 calcDuneNormal(vec3 p, float t, float pixelFootprintRad) {
    float worldFootprint = t * pixelFootprintRad;
    float eps = max(0.006, worldFootprint * 0.85);
    float hL = duneHeight(p.xz - vec2(eps, 0.0));
    float hR = duneHeight(p.xz + vec2(eps, 0.0));
    float hD = duneHeight(p.xz - vec2(0.0, eps));
    float hU = duneHeight(p.xz + vec2(0.0, eps));
    return safeNorm(vec3(hL - hR, 2.0 * eps, hD - hU));
  }

  // ---------------- B. WIND-RIPPLE MICRO-NORMALS & QUARTZ SPARKLE ----------------
  // Delicate wind-perpendicular aeolian ripples strictly on sunlit windward slopes,
  // suppressed on smooth avalanche leeward slip-faces & filtered by world-space pixel footprint!
  vec3 applyAeolianRipples(vec3 p, vec3 geoN, float t, float pixelFootprintRad, out float windwardMask, out float rippleCrest) {
    vec2 windDir = getWindDir();
    float faceIntoWind = dot(safeNorm(vec3(geoN.x, 0.0, geoN.z) + vec3(1e-4, 0.0, 0.0)), vec3(-windDir.x, 0.0, -windDir.y));
    float slopeAmt = 1.0 - clamp(geoN.y, 0.0, 1.0);
    // Steep leeward avalanche slip-faces (-X) stay velvety smooth; sunlit windward ramps carry delicate ripples!
    float isSlipFace = smoothstep(0.10, 0.30, slopeAmt) * smoothstep(-0.05, 0.30, -faceIntoWind);
    windwardMask = clamp(1.0 - isSlipFace, 0.0, 1.0);

    float worldFootprint = t * pixelFootprintRad;
    // Strict pixel-footprint Nyquist attenuation (ZERO moire shimmer at mid/far distances!)
    float nyq1 = smoothstep(worldFootprint * 2.4, worldFootprint * 8.5, 0.42);
    float nyq2 = smoothstep(worldFootprint * 2.4, worldFootprint * 8.5, 0.22);
    float distFade = 1.0 - smoothstep(24.0, 76.0, t);
    float atten = windwardMask * distFade;
    rippleCrest = 0.0;
    if (atten * nyq1 < 0.004) return geoN;

    vec2 windPerp = vec2(-windDir.y, windDir.x);
    vec2 ruv = vec2(dot(p.xz, windDir), dot(p.xz, windPerp));

    // Organic wind-ripple domain warp creates natural branching sand-ripple forks & delicate sinuosity
    float warp1 = (vnoise2(p.xz * 0.30 + vec2(3.1, 7.4)) - 0.5) * 1.65;
    float warp2 = (vnoise2(p.xz * 0.85 + vec2(11.2, 2.9)) - 0.5) * 0.48;

    // Tactile refined aeolian ripple train (~0.40m wavelength, realistic asymmetric leeward micro-step!)
    float ph1 = ruv.x * 15.2 + warp1 * 2.6 + warp2 * 1.1 + sin(ruv.y * 0.95) * 0.7;
    float r1 = sin(ph1 + 0.32 * sin(ph1));
    float dr1 = cos(ph1 + 0.32 * sin(ph1)) * (1.0 + 0.32 * cos(ph1));

    // Fine foreground micro-ripple harmonic (~0.20m wavelength)
    float ph2 = ruv.x * 30.5 - warp1 * 1.8 + warp2 * 2.4;
    float dr2 = cos(ph2 + 0.24 * sin(ph2)) * (1.0 + 0.24 * cos(ph2));

    float patchVar = 0.62 + 0.38 * vnoise2(p.xz * 0.16 + vec2(5.2, 1.8));
    float slopeGrad = (dr1 * 0.135 * nyq1 + dr2 * 0.055 * nyq2) * atten * patchVar;
    rippleCrest = clamp(0.5 + 0.5 * r1, 0.0, 1.0) * atten * nyq1;

    vec3 rippleTilt = vec3(windDir.x, 0.0, windDir.y) * slopeGrad;
    vec3 tTilt = rippleTilt - geoN * dot(rippleTilt, geoN);
    return safeNorm(geoN + tTilt);
  }

  // Physically plausible stochastic GGX silica quartz micro-facet glints
  // Tiny sparkling sunlit quartz grains along grazing angles without coarse TV static!
  vec3 evalQuartzGlints(vec3 p, vec3 N, vec3 V, vec3 L, float shadow, float t, float pixelFootprintRad) {
    float worldFootprint = t * pixelFootprintRad;
    float distGate = (1.0 - smoothstep(16.0, 62.0, t)) * smoothstep(0.32, 0.82, shadow);
    if (distGate < 0.01) return vec3(0.0);

    vec3 H = safeNorm(L + V);
    float NoH = max(dot(N, H), 0.0);
    if (NoH < 0.28) return vec3(0.0);

    // Fine sub-pixel silica grain cell grid smoothly adapted to camera distance
    float cellScale = mix(14.0, 5.5, smoothstep(5.0, 42.0, t));
    vec2 cellId = floor(p.xz * cellScale);
    vec2 cellF = fract(p.xz * cellScale) - 0.5;
    vec2 rnd = hash22(cellId);

    float crystalMask = smoothstep(0.78, 0.97, rnd.x);
    if (crystalMask < 0.01) return vec3(0.0);

    vec2 jitterOff = (hash22(cellId + 37.2) - 0.5) * 0.56;
    float grainDisk = 1.0 - smoothstep(0.06, 0.30, length(cellF - jitterOff));

    vec2 tilt = (hash22(cellId + 91.7) - 0.5) * 0.58;
    vec3 facetN = safeNorm(N + vec3(tilt.x, 0.0, tilt.y));

    float mNoH = max(dot(facetN, H), 0.0);
    float alpha = 0.048;
    float a2 = alpha * alpha;
    float denom = mNoH * mNoH * (a2 - 1.0) + 1.0;
    float ggx = a2 / max(PI * denom * denom, 1e-4);

    float gustWave = 0.68 + 0.32 * sin(uTime * 2.8 + rnd.y * 42.0 - p.x * 0.18);
    float glintVal = clamp(ggx * 0.016, 0.0, 2.6) * crystalMask * grainDisk * distGate * gustWave;
    float nyqFade = smoothstep(worldFootprint * 1.4, worldFootprint * 4.5, 0.16);

    vec3 glintCol = tintSahara(vec3(3.10, 2.30, 1.32), 0.52);
    return glintCol * glintVal * (0.55 + uGlintBoost * 1.15) * (0.42 + 0.58 * nyqFade);
  }

  // Oren-Nayar powdery rough mineral diffuse (sand reads as soft matte grains, NEVER plastic!)
  float orenNayarDiffuse(vec3 N, vec3 V, vec3 L, float roughness) {
    float NdotL = max(dot(N, L), 0.0);
    float NdotV = max(dot(N, V), 0.0);
    if (NdotL <= 0.0) return 0.0;

    float s2 = roughness * roughness;
    float A = 1.0 - 0.5 * (s2 / (s2 + 0.33));
    float B = 0.45 * (s2 / (s2 + 0.09));

    vec3 lProj = L - N * NdotL;
    vec3 vProj = V - N * NdotV;
    float cosPhi = 0.0;
    float lLen2 = dot(lProj, lProj);
    float vLen2 = dot(vProj, vProj);
    if (lLen2 > 1e-6 && vLen2 > 1e-6) {
      cosPhi = max(0.0, dot(lProj, vProj) * inversesqrt(lLen2 * vLen2));
    }

    float sinAlpha = sqrt(max(0.0, 1.0 - min(NdotL, NdotV) * min(NdotL, NdotV)));
    float tanBeta = sqrt(max(0.0, 1.0 - max(NdotL, NdotV) * max(NdotL, NdotV))) / max(max(NdotL, NdotV), 0.05);
    return NdotL * (A + B * cosPhi * sinAlpha * tanBeta);
  }

  // ---------------- C. RAYMARCHED SOFT TERRAIN SHADOWS ----------------
  float calcSoftShadow(vec3 ro, vec3 rd, float maxT) {
    float res = 1.0;
    float t = 0.28;
    int maxSteps = int(uShadowSteps);
    for (int i = 0; i < 28; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      if (p.y > 46.0 && rd.y > 0.0) break;
      float h = p.y - duneHeight(p.xz);
      if (h < 0.012) return 0.015;
      // Razor-crisp desert sunset chiaroscuro penumbra off S-curved dune spines!
      res = min(res, 14.0 * h / t);
      t += clamp(h * 0.44, 0.24, 5.2);
    }
    return clamp(res, 0.015, 1.0);
  }

  // ---------------- D. GOLDEN-HOUR SAHARAN SKY & SUN DISC ----------------
  vec3 evalSaharaSky(vec3 rd, vec3 skySunDir) {
    float up = clamp(rd.y, 0.0, 1.0);
    float sunDot = clamp(dot(rd, skySunDir), -1.0, 1.0);
    float warmShift = uHeatWarmth;

    // Dramatic Lawrence of Arabia / Dune golden-hour twilight gradient:
    // Deep royal indigo-slate zenith -> dusty plum-rose mid -> warm burnt-apricot Saharan horizon (ZERO whiteout!)
    vec3 zenithCol = vec3(0.018, 0.042, 0.125) + vec3(0.010, 0.004, -0.008) * warmShift;
    vec3 midSkyCol = vec3(0.145, 0.115, 0.195) + vec3(0.032, 0.012, -0.016) * warmShift;
    vec3 horizonCool = vec3(0.32, 0.16, 0.15);
    vec3 horizonWarm = tintSahara(vec3(0.84, 0.36, 0.14), 0.56);

    float sunAz = smoothstep(-0.30, 0.94, sunDot);
    vec3 horizonCol = mix(horizonCool, horizonWarm, sunAz * 0.78 + 0.14);

    vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.22, up));
    sky = mix(sky, zenithCol, smoothstep(0.16, 0.66, up));

    // Bounded golden Mie sunset aureole (never blows out 21:9/32:9 right edge!)
    float mieBroad = hgPhase(sunDot, 0.62) * 0.14;
    float mieTight = hgPhase(sunDot, 0.86) * 0.07;
    vec3 mieCol = tintSahara(vec3(1.32, 0.56, 0.20), 0.64);
    float audioSun = 0.82 + uSunGlowBoost * 0.44;
    sky += mieCol * (mieBroad + mieTight) * audioSun * (1.0 - smoothstep(0.20, 0.62, up));
    // Soft shoulder keeps atmospheric sky rich amber-violet even on ultrawide
    sky = sky / (1.0 + sky * 0.26);

    // Iconic molten golden-hour desert sun disc hovering above the distant dune horizon
    float sunAngular = acos(clamp(sunDot, -1.0, 1.0));
    float sunDisc = 1.0 - smoothstep(0.018, 0.028, sunAngular);
    float sunCorona = exp(-sunAngular * 18.0) * 0.48;
    vec3 sunCoreCol = tintSahara(vec3(2.85, 1.65, 0.72), 0.45);
    sky += sunCoreCol * (sunDisc * 1.95 + sunCorona) * (0.78 + uSunGlowBoost * 0.72) * smoothstep(-0.01, 0.025, rd.y);

    // Subtle high desert cirrus dust wisps catching warm gold afterglow
    if (rd.y > 0.03) {
      vec2 duv = rd.xz / (rd.y + 0.26) * 1.25 + vec2(-uSlowTime * 0.012, uSlowTime * 0.004);
      float w1 = vnoise2(duv * vec2(1.2, 3.8));
      float w2 = vnoise2(duv * vec2(2.8, 7.6) + vec2(3.4, 8.1));
      float wisp = smoothstep(0.58, 0.88, w1 * 0.60 + w2 * 0.40) * smoothstep(0.04, 0.18, rd.y) * (1.0 - smoothstep(0.34, 0.74, rd.y));
      vec3 wispCol = tintSahara(vec3(0.92, 0.42, 0.20), 0.58) * (0.82 + uSunGlowBoost * 0.26);
      sky = mix(sky, wispCol, wisp * 0.30);
    }

    return max(sky, vec3(0.0));
  }

  // ---------------- E. VOLUMETRIC WIND-SHEARED BLOWING SAND VEILS (CREST PLUMES) ----------------
  // Silky, dither-free 3D raymarched saltation plumes strictly shearing off razor dune crests!
  // Uses cohesive wind-aligned laminar curl-streamlines + dual-midpoint vertical sampling so
  // plumes read as gossamer golden-peach ribbons curling off sharp ridges into dark slip-faces
  // with ZERO screen-door stippling or blocky noise!
  float evalSandVeilDensity(vec3 p, vec2 windDir, out float heightAbove) {
    vec2 fieldHere = evalDuneField(p.xz);
    heightAbove = p.y - fieldHere.x;
    if (heightAbove < -0.4 || heightAbove > 4.8) return 0.0;

    // Upwind ridge probes: sand lifts STRICTLY off sharp razor crests (pow(crest, 2.0))
    // and streams downwind (leeward -X) in arching aerodynamic ribbons over the shadowed slip-face!
    vec2 upwind1 = evalDuneField(p.xz - windDir * 3.4);
    vec2 upwind2 = evalDuneField(p.xz - windDir * 7.6);
    vec2 upwind3 = evalDuneField(p.xz - windDir * 12.2);

    float c0 = fieldHere.y * fieldHere.y;
    float c1 = upwind1.y * upwind1.y;
    float c2 = upwind2.y * upwind2.y;
    float c3 = upwind3.y * upwind3.y;

    float h0 = max(heightAbove, 0.0);
    float h1 = p.y - (upwind1.x + 0.18);
    float h2 = p.y - (upwind2.x - 0.35);
    float h3 = p.y - (upwind3.x - 1.15);

    float launch = c0 * exp(-h0 * 1.15) * smoothstep(-0.20, 0.18, heightAbove);
    float ribbon1 = c1 * exp(-h1 * h1 * 0.58) * smoothstep(-0.25, 0.35, heightAbove) * 0.95;
    float ribbon2 = c2 * exp(-h2 * h2 * 0.36) * smoothstep(0.0, 0.95, heightAbove) * 0.72;
    float ribbon3 = c3 * exp(-h3 * h3 * 0.24) * smoothstep(0.2, 1.4, heightAbove) * 0.44;

    float crestEnv = max(max(launch, ribbon1), max(ribbon2, ribbon3));
    if (crestEnv < 0.02) return 0.0;

    // Smooth laminar wind-sheared streamlines stretched strongly along windDir (silky ribbons, ZERO blocks!)
    vec2 windPerp = vec2(-windDir.y, windDir.x);
    float gustSpeed = 4.6 + uGustBoost * 3.4;
    vec3 flowPos = vec3(
      dot(p.xz, windDir) * 0.068 - uTime * gustSpeed * 0.14,
      p.y * 0.36 + sin(dot(p.xz, windDir) * 0.16 - uTime * 1.3) * 0.28,
      dot(p.xz, windPerp) * 0.19
    );

    float curlW = vnoise3(flowPos * 0.72 + vec3(2.4, 5.1, 8.7));
    vec3 q = flowPos + vec3(curlW * 0.68, (curlW - 0.5) * 0.48, (curlW - 0.5) * 0.72);

    float s1 = vnoise3(q);
    float s2 = vnoise3(q * vec3(1.9, 2.2, 2.1) + vec3(7.3, 1.9, 4.6));
    float fbm = s1 * 0.64 + s2 * 0.36;

    // Sweeping Spectral Flux wind-shear gusts rolling across the crests
    float gustWave = 0.65 + 0.35 * sin(dot(p.xz, windDir) * 0.075 - uTime * 2.2 + curlW * 2.2);
    float gustMod = mix(1.0, 0.72 + 0.76 * gustWave, clamp(0.24 + uGustBoost * 0.68, 0.0, 1.0));

    float wisp = smoothstep(0.32, 0.78, fbm) * gustMod;
    return crestEnv * wisp * (0.24 + uVeilBoost * 0.44);
  }

  // Returns vec4(scatteredVeilRGB, transmittance) — smooth, banding-free, zero-stipple crest veils!
  vec4 marchBlowingSandVeils(vec3 ro, vec3 rd, vec3 sunDir, vec3 skySunDir, float maxRayDist, float jitter) {
    float tStart = 6.0;
    float tEnd = min(maxRayDist, 108.0);
    if (tEnd <= tStart + 1.0) return vec4(0.0, 0.0, 0.0, 1.0);
    if (rd.y > 0.22) return vec4(0.0, 0.0, 0.0, 1.0);

    int steps = int(uVeilSteps);
    float invSteps = 1.0 / float(steps);
    vec2 windDir = getWindDir();

    // Strong Henyey-Greenstein Mie forward scattering (g = 0.80) backlit by golden desert sun!
    float cosTheta = max(dot(rd, skySunDir), dot(rd, sunDir) * 0.88);
    float hgFwd = hgPhase(cosTheta, 0.80);
    float hgSide = hgPhase(cosTheta, 0.34);
    float phase = clamp(0.28 + hgFwd * 0.62 + hgSide * 0.36, 0.24, 1.95);

    vec3 sunlitVeilCol = tintSahara(vec3(1.75, 0.92, 0.38), 0.62);
    vec3 rimHaloCol    = tintSahara(vec3(2.35, 1.24, 0.56), 0.68);
    vec3 shadowVeilCol = vec3(0.16, 0.095, 0.14);

    float rigScale = uStageRig > 2.5 ? 0.58 : (uStageRig > 1.5 ? 1.18 : 1.0);
    float audioRadiance = (0.68 + uVeilBoost * 1.05 + uSunGlowBoost * 0.38) * rigScale;

    // Gentle low-amplitude jitter (0.32) + dual-point stratified trapezoidal sampling eliminates 1px dither grain!
    float smoothJitter = 0.34 + (jitter - 0.5) * 0.32;
    vec3 accum = vec3(0.0);
    float trans = 1.0;

    for (int i = 0; i < 32; i++) {
      if (i >= steps || trans < 0.10) break;
      float u0 = (float(i) + smoothJitter) * invSteps;
      float u1 = (float(i + 1) + smoothJitter) * invSteps;
      float t0 = mix(tStart, tEnd, u0 * (0.55 + 0.45 * u0));
      float t1 = mix(tStart, tEnd, u1 * (0.55 + 0.45 * u1));
      float dt = max(t1 - t0, 0.25);
      float tMid = 0.5 * (t0 + t1);
      if (tMid >= maxRayDist) break;

      vec3 pA = ro + rd * mix(t0, t1, 0.30);
      vec3 pB = ro + rd * mix(t0, t1, 0.75);
      if (pA.y > 32.0 && pB.y > 32.0) continue;

      float hA = 0.0, hB = 0.0;
      float dens = 0.5 * (evalSandVeilDensity(pA, windDir, hA) + evalSandVeilDensity(pB, windDir, hB));
      if (dens > 0.002) {
        vec3 p = 0.5 * (pA + pB);
        vec3 sp = p + sunDir * 4.8;
        float sunClear = smoothstep(-0.5, 1.6, sp.y - duneHeight(sp.xz));

        float depthSoft = smoothstep(0.0, 2.8, maxRayDist - tMid);
        float nearFade = smoothstep(6.0, 13.0, tMid);
        float farFade = 1.0 - smoothstep(68.0, 106.0, tMid);
        float sigma = dens * depthSoft * nearFade * farFade * 0.40;

        float stepTrans = exp(-sigma * dt);
        float scatterAmt = (1.0 - stepTrans);

        vec3 lit = mix(shadowVeilCol, mix(sunlitVeilCol, rimHaloCol, smoothstep(0.28, 0.90, cosTheta)), sunClear);
        vec3 stepLight = lit * (0.38 + 0.62 * phase * sunClear) * audioRadiance;

        accum += trans * stepLight * scatterAmt;
        trans *= stepTrans;
      }
    }

    return vec4(accum, trans);
  }

  // ---------------- F. SAHARAN SAND SHADING & WARM DUST AERIAL PERSPECTIVE ----------------
  vec3 shadeSaharaDune(vec3 p, vec3 geoN, vec3 V, vec3 sunDir, float t, float pixelFootprintRad) {
    float windwardMask = 0.0;
    float rippleCrest = 0.0;
    vec3 N = applyAeolianRipples(p, geoN, t, pixelFootprintRad, windwardMask, rippleCrest);

    // Crisp raymarched soft terrain shadow from the low side-raking golden-hour sun
    float shadow = calcSoftShadow(p + geoN * max(0.08, t * pixelFootprintRad * 1.8), sunDir, 95.0);

    // Authentic Saharan quartz-iron-oxide mineral sand palette (rich golden ochre & deep sienna)
    float mineralVar = vnoise2(p.xz * 0.024 + vec2(3.4, 7.8));
    float grainVar = vnoise2(p.xz * 0.36 + vec2(8.1, 2.4));
    vec3 sandGold = tintSahara(vec3(0.72, 0.37, 0.14), 0.54);
    vec3 sandOchre = tintSahara(vec3(0.56, 0.24, 0.095), 0.58);
    vec3 sandPale = tintSahara(vec3(0.82, 0.50, 0.22), 0.48);

    vec3 albedo = mix(sandOchre, sandGold, smoothstep(0.20, 0.80, mineralVar));
    albedo = mix(albedo, sandPale, rippleCrest * 0.26 + grainVar * 0.09);
    // Smooth avalanche slip-faces have slightly richer compacted iron-oxide tone
    albedo *= mix(0.84, 1.05, windwardMask);

    // 1. Oren-Nayar powdery rough mineral diffuse (sigma = 0.66 -> velvety sand, NEVER plastic!)
    float onDiff = orenNayarDiffuse(N, V, sunDir, 0.66);
    float rigGlow = uStageRig > 1.5 && uStageRig < 2.5 ? 1.18 : (uStageRig > 2.5 ? 0.66 : 1.0);

    // Rich molten-amber golden-hour sunlight vs crisp slip-face shadow
    vec3 sunCol = tintSahara(vec3(2.45, 1.16, 0.40), 0.60);
    float sunPower = (1.06 + uSunGlowBoost * 0.72) * rigGlow;
    vec3 rawDirect = albedo * sunCol * onDiff * shadow * sunPower;
    vec3 directLight = rawDirect / (1.0 + rawDirect * 0.18);

    // 2. Subtle Subsurface Ochre / Terracotta Rim Wrap along sunlit razor crest edges
    float wrapDiff = max(0.0, (dot(geoN, sunDir) + 0.24) / 1.24);
    float sssRim = safePow(1.0 - max(dot(N, V), 0.0), 3.0) * smoothstep(-0.08, 0.72, dot(geoN, sunDir)) * shadow;
    vec3 ochreWrap = tintSahara(vec3(1.75, 0.62, 0.20), 0.62) * (wrapDiff * 0.065 * shadow + sssRim * (0.24 + uSunGlowBoost * 0.56)) * rigGlow;

    // 3. Deep Velvety Burnt-Umber & Dusky Violet-Slate Shadow Troughs + Subtle Warm Sand Bounce
    float hemi = 0.5 + 0.5 * N.y;
    vec3 shadowTrough = vec3(0.024, 0.018, 0.046);
    vec3 twilightSkyFill = vec3(0.084, 0.072, 0.138);
    vec3 skyFill = mix(shadowTrough, twilightSkyFill, hemi);

    float bounceAmt = clamp(0.5 - 0.5 * dot(geoN, sunDir), 0.0, 1.0) * (1.0 - shadow * 0.78);
    vec3 sandBounce = tintSahara(vec3(0.155, 0.056, 0.024), 0.50) * bounceAmt * (0.58 + uSunGlowBoost * 0.34);
    vec3 ambient = albedo * (skyFill + sandBounce);

    // 4. Delicate Stochastic GGX Quartz Micro-Facet Sparkle Glints
    vec3 quartz = evalQuartzGlints(p, N, V, sunDir, shadow, t, pixelFootprintRad);

    return ambient + directLight + ochreWrap + quartz;
  }

  vec3 applyDesertDustHaze(vec3 col, float dist, vec3 p, vec3 rd, vec3 skySunDir) {
    float cosSun = clamp(dot(rd, skySunDir), -1.0, 1.0);
    // Restrained warm golden Saharan dust haze: foreground & midground chiaroscuro stay razor crisp,
    // while 5+ receding dune horizons melt softly into glowing amber desert dust!
    float dustDensity = 0.0029 + exp(-max(p.y - 2.0, 0.0) * 0.085) * 0.0014;
    float fogAmt = 1.0 - exp(-safePow(max(dist - 28.0, 0.0) * dustDensity, 1.32));

    vec3 coolDust = vec3(0.19, 0.11, 0.14);
    vec3 warmDust = tintSahara(vec3(0.84, 0.40, 0.16), 0.58);
    float sunScatter = smoothstep(-0.20, 0.94, cosSun);
    float mieLift = hgPhase(cosSun, 0.72) * 0.12;
    vec3 hazeCol = (mix(coolDust, warmDust, sunScatter * 0.76 + 0.14) + tintSahara(vec3(0.95, 0.46, 0.18), 0.60) * mieLift)
                 * (0.86 + uSunGlowBoost * 0.32);

    return mix(col, hazeCol, clamp(fogAmt, 0.0, 0.80));
  }

  // ---------------- G. CONSERVATIVE LIPSCHITZ-SAFE RAYMARCHING + BINARY REFINEMENT ----------------
  float marchDunes(vec3 ro, vec3 rd, float maxT) {
    if (rd.y > 0.42) return -1.0;

    float t = 0.6;
    float prevT = t;
    float stepFactor = min(uStepFactor, 0.45);
    int maxSteps = int(uTerrainSteps);

    for (int i = 0; i < 152; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      if (p.y > 54.0 && rd.y > 0.0) return -1.0;

      float h = p.y - duneHeight(p.xz);
      if (h < max(0.0012, 0.0009 * t)) {
        // 6-iteration binary refinement locks razor-sharp S-curved dune silhouettes with zero edge wobble!
        float lo = prevT;
        float hi = t;
        for (int b = 0; b < 6; b++) {
          float mid = 0.5 * (lo + hi);
          vec3 mp = ro + rd * mid;
          float mh = mp.y - duneHeight(mp.xz);
          if (mh < 0.0) hi = mid; else lo = mid;
        }
        return 0.5 * (lo + hi);
      }

      prevT = t;
      float minStep = max(0.04, 0.0028 * t);
      t += clamp(h * stepFactor, minStep, 4.8);
    }

    // Downward desert rays that skim far troughs land cleanly on the desert floor (zero sky slivers!)
    if (rd.y < -0.008) {
      float tFloor = (2.0 - ro.y) / rd.y;
      if (tFloor > 0.8 && tFloor < maxT) return tFloor;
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
    vec3 skySunDir = getSkySunDir();

    // 1. Raymarch zero-polygon asymmetric Saharan Barchan & Star Dune sea
    float tDune = marchDunes(ro, rd, MAX_DIST);
    float sceneDepth = tDune > 0.0 ? tDune : MAX_DIST;

    vec3 color = vec3(0.0);
    vec3 skyCol = evalSaharaSky(rd, skySunDir);
    if (tDune > 0.0) {
      vec3 p = ro + rd * tDune;
      vec3 geoN = calcDuneNormal(p, tDune, pixelFootprintRad);
      color = shadeSaharaDune(p, geoN, -rd, sunDir, tDune, pixelFootprintRad);
      color = applyDesertDustHaze(color, tDune, p, rd, skySunDir);
      // Seamless far-field atmospheric horizon melt eliminates extreme-distance march cutoff teeth!
      float horizonMelt = smoothstep(182.0, MAX_DIST - 4.0, tDune);
      color = mix(color, skyCol, horizonMelt);
    } else {
      color = skyCol;
    }

    // 2. Composite True 3D Raymarched Volumetric Wind-Sheared Blowing Sand Veils (Crest Plumes)
    vec4 veil = marchBlowingSandVeils(ro, rd, sunDir, skySunDir, sceneDepth, jitter);
    color = color * veil.a + veil.rgb;

    // Hard NaN/Inf & negative guard (Apple-Metal / WebGL2 HDR bloom safety)
    color = max(color, vec3(0.0));
    if (any(isnan(color)) || any(isinf(color))) {
      color = vec3(0.0);
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;

export function buildSaharaRaymarchScene(scene, library, options = {}) {
  const { qualityTier = 0, isSoftwareGl = false } = options || {};
  const root = new THREE.Group();
  root.name = 'sahara-dunes-zero-polygon-raymarch';
  scene.add(root);

  const noiseTex = createSeamlessNoiseLUT(256);
  const blueNoiseTex = library?.blueNoise || noiseTex;

  // Single clip-space fullscreen triangle (3 vertices, ZERO polygon dune or sprite meshes!)
  const triGeo = new THREE.BufferGeometry();
  triGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([
      -1, -1, 0,
       3, -1, 0,
      -1,  3, 0,
    ]), 3)
  );

  let activeBudget = getSaharaRaymarchBudget(qualityTier, isSoftwareGl);

  const uniforms = {
    uNoiseTex: { value: noiseTex },
    uBlueNoiseTex: { value: blueNoiseTex },
    uResolution: { value: new THREE.Vector2(1600, 1200) },
    uTime: { value: 4.0 },
    uSlowTime: { value: 2.0 },
    uSunGlowBoost: { value: 0.20 },
    uVeilBoost: { value: 0.20 },
    uGustBoost: { value: 0.0 },
    uGlintBoost: { value: 0.16 },
    uHeatWarmth: { value: 0.0 },
    uStageRig: { value: 0.0 },
    uCamPos: { value: new THREE.Vector3(6.5, 16.0, 31.0) },
    uCamTarget: { value: new THREE.Vector3(2.0, 12.6, -54.0) },
    uTanHalfFov: { value: Math.tan((42 * Math.PI) / 360) },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
    uTerrainSteps: { value: activeBudget.terrainSteps },
    uVeilSteps: { value: activeBudget.veilSteps },
    uShadowSteps: { value: activeBudget.shadowSteps },
    uStepFactor: { value: activeBudget.stepFactor },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SAHARA_VERTEX_SHADER,
    fragmentShader: SAHARA_FRAGMENT_SHADER,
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
    bgColor: 0x261510,
    vFovDeg: 42,
    initialTime: 4.0,
    exposure: 1.00,
    chromatic: 0.0008,
    vignette: 0.24,
    grain: 0.010,
    anamorphic: 0.08,
    anamorphicTint: 0xffa048,
    gradeSat: 1.08,
    bloom: { threshold: 1.24, strength: 0.28, radius: 0.34 },
    cameraConfig: { baseDist: 31.0, heroHalfWidth: 26.0, margin: 1.08, minFactor: 0.90, maxFactor: 1.34 },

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
      activeBudget = getSaharaRaymarchBudget(tier, isSoftwareGl);
      uniforms.uTerrainSteps.value = activeBudget.terrainSteps;
      uniforms.uVeilSteps.value = activeBudget.veilSteps;
      uniforms.uShadowSteps.value = activeBudget.shadowSteps;
      uniforms.uStepFactor.value = activeBudget.stepFactor;

      if (resolutionWidth > 0 && resolutionHeight > 0) {
        lastResolutionW = resolutionWidth;
        lastResolutionH = resolutionHeight;
        uniforms.uResolution.value.set(resolutionWidth, resolutionHeight);
      }

      const drive = computeSaharaAudioDrive(b, stageRig);
      uniforms.uTime.value = b.time;
      uniforms.uSlowTime.value = b.slowTime;
      uniforms.uSunGlowBoost.value = drive.sunGlowBoost;
      uniforms.uVeilBoost.value = drive.veilBoost;
      uniforms.uGustBoost.value = drive.gustBoost;
      uniforms.uGlintBoost.value = drive.glintBoost;
      uniforms.uHeatWarmth.value = drive.heatWarmth;
      uniforms.uStageRig.value = Number(stageRig) || 0;

      if (colorTintHex && colorTintStrength > 0.001) {
        uniforms.uTintColor.value.set(colorTintHex);
        uniforms.uTintStrength.value = Math.max(0.0, Math.min(0.84, colorTintStrength));
      } else {
        uniforms.uTintColor.value.setHex(0xffffff);
        uniforms.uTintStrength.value = 0.0;
      }

      // Iconic Lawrence of Arabia / Dune desert framing: centers the monumental S-curved hero ridge
      // directly inside 4:3 with sunlit rippled gold right & deep shadow slip-face left,
      // opening cleanly into an endless ocean of golden star dunes across 21:9 & 32:9 @ 5K!
      const camX = 6.5 + Math.sin(b.slowTime * 0.065) * 2.4 + yaw * 11.0 + (b.tremorX || 0) * 0.8;
      const camY = Math.max(12.8, 16.0 + Math.cos(b.slowTime * 0.055) * 0.45 + pitch * 3.6);
      const camZ = 31.0 + (adaptiveDist - 31.0) * 0.44;
      const targetX = 2.0 + yaw * 4.5;
      const targetY = 12.6 + pitch * 5.2;
      const targetZ = -54.0;

      uniforms.uCamPos.value.set(camX, camY, camZ);
      uniforms.uCamTarget.value.set(targetX, targetY, targetZ);
      uniforms.uTanHalfFov.value = Math.tan(((camera?.fov || 42) * Math.PI) / 360);

      if (camera) {
        camera.position.set(camX, camY, camZ);
        camera.lookAt(targetX, targetY, targetZ);
      }

      return {
        shockCenterX: 0.5,
        shockCenterY: 0.54,
        shockRadius: 0.0,
        shockStrength: 0.0,
        heatShimmer: 0.0003 + drive.sunGlowBoost * 0.0009,
        godRayStrength: 0.0,
      };
    },

    getSceneMetrics() {
      return {
        pipeline: 'zero-polygon-glsl-raymarch',
        polygonMeshes: 0,
        spriteParticles: 0,
        fullscreenTriangles: 1,
        qualityTier: activeBudget.qualityTier,
        terrainSteps: activeBudget.terrainSteps,
        binaryRefineSteps: activeBudget.binaryRefineSteps,
        veilSteps: activeBudget.veilSteps,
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
