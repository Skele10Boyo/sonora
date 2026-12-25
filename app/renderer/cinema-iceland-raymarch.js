// ============================================================================
//  SONORA — ICELAND AURORA GLACIER (100% ZERO-POLYGON GLSL RAYMARCHED CINEMA)
// ============================================================================
//  Architecture:
//  - Single clip-space fullscreen triangle (zero polygon meshes for terrain, icebergs, water, or aurora)
//  - Hardware-filtered 256x256 seamless RGBA value-noise LUT (single-fetch C1-cubic noise for 5K@60fps)
//  - Smooth-Lipschitz 9-octave domain-warped Vestrahorn volcanic basalt fjord & craggy sea-stacks
//    with distance-proportional raymarch stepping + 6-step binary refinement (zero horizon gaps or tears)
//    and Nyquist-attenuated distance-scaled normals (zero green speckled aliasing)
//  - Sculpted asymmetric multi-block Jökulsárlón glacial icebergs + organic fractured brash-ice floes with
//    deep concave conchoidal facets, 4-tap SDF ambient occlusion, 3-tap Beer-Lambert optical extinction,
//    snow-crusted upper ledges (N.y > 0.60), dielectric Schlick Fresnel (F0 = 0.018), and crisp GGX glints
//  - Volumetric 3D IGN-jittered raymarched aurora curtains (28-40 steps) with sculpted S-curve ribbons,
//    crisp vertical field-aligned striations, and 427.8nm/557.7nm/violet/630.0nm emission spectrum dancing
//    across a deep star-studded Arctic midnight sky
//  - Ink-black glacial lagoon water with silky distance-attenuated ripples, raytraced reflections into
//    icebergs + mountains + aurora, Schlick Fresnel (F0 = 0.02), shoreline contact AO, and submerged keel glow
// ============================================================================

import * as THREE from 'three';

/**
 * Adaptive GPU raymarch step budget driven by FrameTimeGovernor quality tiers (0..3).
 * Preserves 28..40 aurora steps across all tiers while targeting 60fps @ 5K ultrawide.
 */
export function getIcelandRaymarchBudget(qualityTier = 0, isSoftwareGl = false) {
  if (isSoftwareGl) {
    return {
      qualityTier,
      auroraSteps: 30,
      reflectAuroraSteps: 16,
      terrainSteps: 78,
      iceSteps: 84,
      shadowSteps: 12,
      reflectSteps: 28,
    };
  }
  const tier = Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0)));
  const table = [
    { qualityTier: 0, auroraSteps: 40, reflectAuroraSteps: 22, terrainSteps: 118, iceSteps: 108, shadowSteps: 22, reflectSteps: 46 },
    { qualityTier: 1, auroraSteps: 36, reflectAuroraSteps: 20, terrainSteps: 104, iceSteps: 96,  shadowSteps: 18, reflectSteps: 40 },
    { qualityTier: 2, auroraSteps: 32, reflectAuroraSteps: 18, terrainSteps: 92,  iceSteps: 86,  shadowSteps: 16, reflectSteps: 34 },
    { qualityTier: 3, auroraSteps: 28, reflectAuroraSteps: 16, terrainSteps: 80,  iceSteps: 76,  shadowSteps: 14, reflectSteps: 28 },
  ];
  return table[tier];
}

function createSeamlessNoiseLUT(size = 256) {
  const data = new Uint8Array(size * size * 4);
  let seed = 0x51a7c3d9;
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

export const ICELAND_AURORA_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const ICELAND_AURORA_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform sampler2D uNoiseTex;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSlowTime;
  uniform float uAudioEnergy;
  uniform float uSubBass;
  uniform float uSpectralFlux;
  uniform float uHighShimmer;
  uniform float uIdleBlend;
  uniform float uStageRig;
  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;
  uniform float uTanHalfFov;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  uniform float uAuroraSteps;
  uniform float uReflectAuroraSteps;
  uniform float uTerrainSteps;
  uniform float uIceSteps;
  uniform float uShadowSteps;
  uniform float uReflectSteps;

  const float PI = 3.14159265359;
  const float MAX_DIST = 280.0;
  const float AURORA_Y0 = 26.0;
  const float AURORA_Y1 = 88.0;
  const mat2 ROT_OCT = mat2(0.80, -0.60, 0.60, 0.80);

  // ---------------- SAFE MATH & HARDWARE NOISE PRIMITIVES ----------------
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

  // Interleaved Gradient Noise (Jorge Jimenez) for banding-free ray jitter
  float ign(vec2 fragCoord) {
    return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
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

  float smin(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-4), 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
  }

  float smax(float a, float b, float k) {
    return -smin(-a, -b, k);
  }

  // ---------------- COLOR TRAY HARMONIZATION ----------------
  vec3 tintAuroraColor(vec3 col, float weight) {
    if (uTintStrength <= 0.001) return col;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 tinted = mix(vec3(lum), uTintColor * (lum * 1.45 + 0.03), 0.92);
    return mix(col, tinted, clamp(uTintStrength * weight, 0.0, 0.85));
  }

  // ---------------- A. VESTRAHORN VOLCANIC BASALT FJORD & REYNISDRANGAR HEADLANDS ----------------
  // Continuous smooth-Lipschitz basalt crag buttress (zero floor() discontinuities, zero isolated cones)
  float basaltHeadlandStack(vec2 p, vec2 center, vec2 radii, float yaw, float peakH, float seed) {
    vec2 q = rot2(yaw) * (p - center);
    vec2 s = q / radii;
    float r2 = dot(s, s);
    if (r2 > 5.5) return 0.0;

    // Asymmetric rocky ridge distortion (breaks radial symmetry cleanly)
    vec2 w = s + (vnoise2Pair(q * 0.16 + seed) - 0.5) * 0.55;
    float crag = length(w);
    float env = exp(-crag * crag * 1.55);

    // Smooth-Lipschitz stepped volcanic terrace strata (continuous sine-terracing, never floor())
    float rawH = env * peakH;
    float terrace = rawH - 0.52 * sin(rawH * 1.35) * smoothstep(0.18, 0.72, env);

    // Craggy vertical basalt ribs carved by warped ridged noise
    float rib = 1.0 - abs(vnoise2(q * vec2(0.55, 0.35) + seed) * 2.0 - 1.0);
    float crestTilt = 0.85 + 0.32 * clamp(w.x * 0.55 - w.y * 0.30, -0.5, 0.6);
    return max(0.0, (terrace + (rib - 0.45) * 2.6 * env) * crestTilt);
  }

  // 9-octave domain-warped ridged multifractal Vestrahorn alpine basalt fjord
  float terrainHeight(vec2 p, float pixelFootprint, int maxOctaves) {
    // Sweeping glacial lagoon channel extending cleanly to the base of the far fjord headwall
    float channelCurve = sin(p.y * 0.015 - 0.25) * 14.0 + cos(p.y * 0.008) * 6.0;
    float distFromCenter = abs(p.x - channelCurve);

    // Left & right Vestrahorn fjord walls rise smoothly from the dark shore (z < -36 keeps open lagoon clean)
    float sideWall = smoothstep(22.0, 66.0, distFromCenter) * smoothstep(36.0, 74.0, -p.y);
    // Dramatic distant fjord headwall closing the valley behind the lagoon
    float headWall = smoothstep(104.0, 162.0, -p.y) * (0.60 + 0.40 * smoothstep(10.0, 48.0, distFromCenter));
    float farMassif = smoothstep(142.0, 218.0, -p.y);

    float mountainMask = clamp(max(sideWall * 1.02, headWall * 0.96) + farMassif * 0.42, 0.0, 1.35);

    // Open foreground lagoon basin stays smoothly underwater
    if (mountainMask < 0.002 && p.y > -52.0) {
      return -2.2;
    }

    // Domain warp for tectonic ridge flow & carved glacial cirques
    vec2 wp = p * 0.013;
    vec2 warp = (vnoise2Pair(wp * 0.90 + vec2(3.1, 7.4)) - 0.5) * 1.10;
    vec2 q = wp + warp * 0.46;

    float h = 0.0;
    float amp = 1.0;
    float freq = 1.0;
    float weight = 1.0;

    for (int i = 0; i < 9; i++) {
      if (i >= maxOctaves) break;
      float worldWaveLen = 1.0 / (0.013 * freq);
      float nyquistAtten = smoothstep(pixelFootprint * 2.2, pixelFootprint * 6.8, worldWaveLen);
      if (nyquistAtten < 0.005) break;

      float n = vnoise2(q * freq + vec2(float(i) * 11.7, float(i) * 5.3));
      float ridge = 1.0 - abs(n * 2.0 - 1.0);
      ridge = ridge * ridge;
      ridge *= weight;
      weight = clamp(ridge * 1.78, 0.16, 1.0);

      h += ridge * amp * nyquistAtten;
      q = ROT_OCT * q;
      freq *= 2.03;
      amp *= 0.49;
    }

    // Continuous alpine elevation (zero hard cliffs that cause floating overhangs)
    float elevation = h * 34.0 * mountainMask - 2.1;

    // Sculpted iconic Vestrahorn twin promontory massifs framing the central aurora window
    vec2 dL = (p - vec2(-58.0, -86.0)) * vec2(0.019, 0.023);
    vec2 dR = (p - vec2(62.0, -90.0)) * vec2(0.018, 0.022);
    vec2 dC = (p - vec2(-4.0, -158.0)) * vec2(0.021, 0.028);
    elevation += exp(-dot(dL, dL)) * (14.5 + h * 15.0);
    elevation += exp(-dot(dR, dR)) * (16.0 + h * 15.5);
    elevation += exp(-dot(dC, dC)) * (11.0 + h * 12.0);

    // Coastal Reynisdrangar volcanic basalt sea-stack clusters integrated organically with the shore
    float stacks = 0.0;
    stacks = max(stacks, basaltHeadlandStack(p, vec2(-34.0, -64.0), vec2(8.5, 6.2), 0.42, 14.5, 1.3));
    stacks = max(stacks, basaltHeadlandStack(p, vec2(-25.5, -72.0), vec2(5.4, 4.5), -0.35, 9.2, 4.7));
    stacks = max(stacks, basaltHeadlandStack(p, vec2(38.0, -68.0), vec2(9.2, 6.8), -0.48, 16.2, 8.9));
    stacks = max(stacks, basaltHeadlandStack(p, vec2(28.5, -78.0), vec2(5.6, 4.6), 0.55, 10.4, 12.4));

    return max(elevation, stacks - 1.8);
  }

  // Distance-scaled terrain normal with Nyquist footprint filtering (zero green speckled aliasing)
  vec3 calcTerrainNormal(vec3 p, float t) {
    float eps = max(0.002, 0.0014 * t);
    float footprint = max(0.0025, (t * uTanHalfFov * 2.0) / max(uResolution.y, 480.0));
    float hL = terrainHeight(p.xz - vec2(eps, 0.0), footprint, 9);
    float hR = terrainHeight(p.xz + vec2(eps, 0.0), footprint, 9);
    float hD = terrainHeight(p.xz - vec2(0.0, eps), footprint, 9);
    float hU = terrainHeight(p.xz + vec2(0.0, eps), footprint, 9);
    return safeNorm(vec3(hL - hR, 2.0 * eps, hD - hU));
  }

  float calcTerrainSoftShadow(vec3 ro, vec3 rd, float maxT) {
    float res = 1.0;
    float t = 0.8;
    int maxSteps = int(uShadowSteps);
    for (int i = 0; i < 24; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      float h = p.y - terrainHeight(p.xz, 0.05 + 0.002 * t, 4);
      if (h < 0.01) return 0.16;
      res = min(res, 5.4 * h / t);
      t += clamp(h * 0.45, 0.65, 7.5);
    }
    return clamp(res, 0.16, 1.0);
  }

  // ---------------- B. SCULPTED ASYMMETRIC JÖKULSÁRLÓN GLACIAL ICEBERGS (3D SDF) ----------------
  // Deep concave conchoidal ice-ablation facets (hammered blue glacial glass hollows + sharp crystal crests)
  float conchoidalScallop(vec3 p) {
    vec3 w1 = p * 0.92 + vec3(vnoise3(p * 0.48) - 0.5) * 0.82;
    vec3 f1 = fract(w1) - 0.5;
    float r1 = length(f1);

    vec3 w2 = p * 1.68 + vec3(4.3, 1.7, 8.9);
    w2.xz = ROT_OCT * w2.xz;
    vec3 f2 = fract(w2) - 0.5;
    float r2 = length(f2);

    // Concave hammered scoops with crisp raised crystal ridges along cell borders
    float bowl1 = smoothstep(0.06, 0.54, r1);
    float bowl2 = smoothstep(0.08, 0.52, r2);
    return (bowl1 * 0.66 + bowl2 * 0.34) - 0.52;
  }

  // Organic faceted glacial ridge kernel (ellipsoidal-octahedral blend — ZERO 90-degree box corners!)
  float sdGlacialMass(vec3 p, vec3 r) {
    vec3 q = p / max(r, vec3(0.08));
    // Blend smooth ellipsoid with sharp chiseled octahedral facets for natural calved ice ridges
    float dEllip = (length(q) - 1.0) * min(r.x, min(r.y, r.z));
    float dOct = ((abs(q.x) + abs(q.y) * 1.15 + abs(q.z)) * 0.66 - 1.0) * min(r.x, min(r.y, r.z));
    return mix(dEllip, dOct, 0.46);
  }

  // Oriented box primitive kept strictly for flat chipped brash shards
  float sdBox(vec3 p, vec3 b) {
    vec3 q = abs(p) - b;
    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
  }

  // Sculpted natural Jökulsárlón glacial iceberg: sweeping carved ridges, asymmetrical crags, melt clefts
  // ZERO 90-degree cube corners AND ZERO smooth geometric pyramids!
  float sdHeroIceberg(vec3 p, vec3 center, vec3 scale, float yaw, float seed, float detailFade, bool includeCarving) {
    vec3 q = p - center;
    float boundR = length(scale) * 1.65 + 1.5;
    if (dot(q, q) > boundR * boundR) return length(q) - boundR + 0.5;

    q.xz = rot2(yaw) * q.xz;

    // Scale-invariant diffeomorphic glacial ridge warp (|d(qw)/dq| < 0.22 for ALL iceberg sizes -> NEVER folds!)
    vec3 qn = q / max(scale, vec3(0.5));
    vec3 qw = q + vec3(
      sin(qn.y * 1.65 + seed * 1.3) * scale.x * 0.11 + cos(qn.z * 1.35 - seed) * scale.x * 0.08,
      cos(qn.x * 1.45 + seed) * scale.y * 0.08,
      sin(qn.y * 1.40 - seed * 0.9) * scale.z * 0.10
    );

    // 1. Broad irregular underwater-grounded glacial hull
    vec3 qHull = qw - vec3(0.0, scale.y * 0.02, 0.0);
    float dHull = sdGlacialMass(qHull, vec3(scale.x * 1.08, scale.y * 0.54, scale.z * 0.84));

    // 2. Primary soaring tilted knife-edge glacial crag (asymmetrical crest)
    vec3 qPeakA = qw - vec3(-scale.x * 0.24, scale.y * 0.36, -scale.z * 0.08);
    qPeakA.xy = rot2(0.32 + 0.16 * sin(seed)) * qPeakA.xy;
    qPeakA.yz = rot2(-0.18) * qPeakA.yz;
    float dPeakA = sdGlacialMass(qPeakA, vec3(scale.x * 0.62, scale.y * 0.86, scale.z * 0.56));

    // 3. Secondary lower cleaved glacial fin sweeping off the right flank
    vec3 qPeakB = qw - vec3(scale.x * 0.44, scale.y * 0.22, scale.z * 0.14);
    qPeakB.xz = rot2(0.48 + seed * 0.22) * qPeakB.xz;
    qPeakB.xy = rot2(-0.38) * qPeakB.xy;
    float dPeakB = sdGlacialMass(qPeakB, vec3(scale.x * 0.64, scale.y * 0.64, scale.z * 0.52));

    // 4. Low stepped glacial calf shoulder near the waterline
    vec3 qShoulder = qw - vec3(scale.x * 0.72, -scale.y * 0.02, -scale.z * 0.16);
    qShoulder.xz = rot2(-0.42) * qShoulder.xz;
    float dShoulder = sdGlacialMass(qShoulder, vec3(scale.x * 0.54, scale.y * 0.36, scale.z * 0.46));

    float d = smin(dHull, dPeakA, 0.28);
    d = smin(d, dPeakB, 0.26);
    d = smin(d, dShoulder, 0.24);

    // Sculpted slanted upper fracture crest with organic ridge undulation (never a laser-cut flat disc)
    vec3 cleaveN = safeNorm(vec3(0.48 * sin(seed + 1.2), 0.80, -0.34 * cos(seed)));
    float cleaveUndul = (sin(qn.x * 2.4 + seed) * 0.09 + cos(qn.z * 2.1 - seed * 0.7) * 0.07) * scale.y;
    float cleavePlane = dot(q - vec3(0.0, scale.y * 0.92 + cleaveUndul, 0.0), cleaveN);
    d = smax(d, cleavePlane, 0.22);

    // Thermal wave-cut waterline undercut groove (classic Jökulsárlón melted notch at y = 0)
    float notchBand = exp(-safePow((p.y - 0.04) / 0.20, 2.0));
    d += notchBand * 0.25;

    // Deep sculpted concave conchoidal ablation hollows & sharp crystalline fracture ridges
    if (includeCarving && detailFade > 0.01 && abs(d) < 0.92) {
      vec3 sp = q * 0.86 + vec3(seed * 3.1, seed * 1.4, -seed * 2.3);
      float scallop = conchoidalScallop(sp);
      float ridgeCrack = abs(vnoise3(sp * 2.15 + vec3(0.0, q.y * 1.8, 0.0)) * 2.0 - 1.0);
      d += (scallop * 0.28 + (ridgeCrack - 0.45) * 0.11) * detailFade;
    }

    return d * 0.68;
  }

  // Organic irregular fractured drifting brash-ice floe (craggy chipped shard, NOT geometric coaster or dome!)
  float sdBrashShard(vec3 p, vec3 center, vec3 size, float yaw, float seed) {
    vec3 q = p - center;
    float rBound = length(size) * 1.6 + 0.5;
    if (dot(q, q) > rBound * rBound) return length(q) - rBound + 0.3;

    q.xz = rot2(yaw) * q.xz;
    // Warped irregular shoreline outline so every drifting ice shard has a unique broken silhouette
    vec2 edgeWarp = (vnoise2Pair(q.xz * 1.45 + seed) - 0.5) * 0.48;
    vec2 w = q.xz + edgeWarp;

    float dBox = sdBox(vec3(w.x, q.y - size.y * 0.35, w.y), vec3(size.x * 0.78, size.y, size.z * 0.68)) - 0.04;
    // Uneven snowy chipped ridge on top
    float topNoise = (vnoise2(q.xz * 2.8 + seed * 3.0) - 0.5) * 0.11;
    float topCut = q.y - (size.y + topNoise + q.x * 0.05);
    float d = max(dBox, topCut);
    return d * 0.78;
  }

  // Full lagoon glacial ice SDF with left/right spatial partition
  float sdIcebergs(vec3 p, float detailFade, bool includeCarving) {
    if (p.y > 12.5 || p.y < -4.5 || p.z > 6.5 || p.z < -72.0 || abs(p.x) > 65.0) {
      return 10.0;
    }

    float d = 1e5;
    if (p.x < 5.0) {
      // Foreground-left hero sculpted cathedral iceberg (primary focal hero)
      d = min(d, sdHeroIceberg(p, vec3(-7.4, 0.14, -17.6), vec3(4.2, 4.9, 3.0), 0.38, 1.7, detailFade, includeCarving));
      // Near-left fractured crystalline ice block
      d = min(d, sdHeroIceberg(p, vec3(-12.8, 0.06, -8.2), vec3(2.4, 1.85, 1.7), 0.94, 5.1, detailFade, includeCarving));
      // Mid-left monumental terraced glacier
      d = min(d, sdHeroIceberg(p, vec3(-21.5, 0.12, -32.0), vec3(5.8, 6.2, 3.8), 0.22, 8.4, detailFade, includeCarving));
      // Far-left ultrawide wing glacier (positioned cleanly inside open lagoon channel ahead of z=-35 shore)
      d = min(d, sdHeroIceberg(p, vec3(-33.5, 0.14, -29.0), vec3(5.2, 5.1, 3.4), 0.56, 12.1, detailFade * 0.85, includeCarving));
      if (p.y < 1.6 && p.z > -27.5) {
        d = min(d, sdBrashShard(p, vec3(-4.0, 0.01, -5.8), vec3(0.88, 0.13, 0.58), 0.42, 0.7));
        d = min(d, sdBrashShard(p, vec3(-11.2, 0.01, -12.6), vec3(1.18, 0.16, 0.74), -0.58, 4.2));
        d = min(d, sdBrashShard(p, vec3(-3.6, 0.01, -24.5), vec3(1.05, 0.14, 0.68), 0.96, 5.4));
        d = min(d, sdBrashShard(p, vec3(-24.8, 0.01, -18.5), vec3(1.38, 0.17, 0.90), 0.35, 7.1));
      }
    }
    if (p.x > -5.0) {
      // Mid-right sculpted asymmetrical twin-ridge iceberg
      d = min(d, sdHeroIceberg(p, vec3(9.8, 0.12, -23.0), vec3(5.0, 5.5, 3.4), -0.62, 3.3, detailFade, includeCarving));
      // Center-right distant ice monolith framing the fjord reflection channel
      d = min(d, sdHeroIceberg(p, vec3(3.2, 0.08, -38.5), vec3(3.1, 3.8, 2.2), -0.26, 6.8, detailFade, includeCarving));
      // Mid-far right wide terraced glacier
      d = min(d, sdHeroIceberg(p, vec3(24.5, 0.14, -34.5), vec3(5.8, 6.0, 3.8), -0.42, 10.2, detailFade, includeCarving));
      // Far-right ultrawide wing glacier (positioned cleanly inside open lagoon channel ahead of z=-35 shore)
      d = min(d, sdHeroIceberg(p, vec3(35.5, 0.14, -29.5), vec3(5.4, 5.3, 3.5), -0.58, 14.5, detailFade * 0.85, includeCarving));
      if (p.y < 1.6 && p.z > -25.0) {
        d = min(d, sdBrashShard(p, vec3(5.4, 0.01, -8.4), vec3(0.98, 0.14, 0.64), -0.78, 1.9));
        d = min(d, sdBrashShard(p, vec3(8.0, 0.01, -13.0), vec3(0.76, 0.12, 0.52), 1.18, 3.1));
        d = min(d, sdBrashShard(p, vec3(15.0, 0.01, -17.0), vec3(1.15, 0.15, 0.70), -1.12, 6.3));
        d = min(d, sdBrashShard(p, vec3(27.5, 0.01, -21.5), vec3(1.42, 0.18, 0.92), -0.35, 8.2));
      }
    }

    return d;
  }

  // Distance-scaled 4-tap tetrahedron SDF normal (zero bias, zero aliasing)
  vec3 calcIceNormal(vec3 p, float t, float detailFade) {
    float eps = max(0.0015, 0.0012 * t);
    vec2 k = vec2(1.0, -1.0);
    return safeNorm(
      k.xyy * sdIcebergs(p + k.xyy * eps, detailFade, true) +
      k.yyx * sdIcebergs(p + k.yyx * eps, detailFade, true) +
      k.yxy * sdIcebergs(p + k.yxy * eps, detailFade, true) +
      k.xxx * sdIcebergs(p + k.xxx * eps, detailFade, true)
    );
  }

  // Fast 2-tap SDF cavity ambient occlusion inside carved conchoidal hollows & clefts
  float calcIceAO(vec3 p, vec3 N, float detailFade) {
    float d1 = sdIcebergs(p + N * 0.22, detailFade, true);
    float d2 = sdIcebergs(p + N * 0.65, 0.0, false);
    float occ = max(0.0, 0.22 - d1) * 1.45 + max(0.0, 0.65 - d2) * 0.65;
    return clamp(1.0 - 1.55 * occ, 0.20, 1.0);
  }

  // ---------------- C. VOLUMETRIC 3D RAZOR-RIBBON AURORA BOREALIS & PINPOINT STARS ----------------
  vec3 starField(vec3 rd) {
    if (rd.y < 0.01) return vec3(0.0);
    vec3 col = vec3(0.0);
    for (int layer = 0; layer < 2; layer++) {
      float scale = layer == 0 ? 150.0 : 280.0;
      vec3 sp = rd * scale;
      vec3 id = floor(sp);
      vec3 f = fract(sp) - 0.5;
      vec3 rnd = hash33(id + float(layer) * 41.3);
      float thresh = layer == 0 ? 0.985 : 0.990;
      if (rnd.x > thresh) {
        vec3 offset = (rnd - 0.5) * 0.58;
        float dist = length(f - offset);
        float core = 1.0 - smoothstep(0.007, 0.088, dist);
        float mag = safePow((rnd.x - thresh) / (1.0 - thresh), 1.9);
        float twinkle = 0.86 + 0.14 * sin(uTime * (1.2 + rnd.y * 2.5) + rnd.z * 50.0);
        vec3 starCol = mix(vec3(0.72, 0.85, 1.0), vec3(1.0, 0.92, 0.78), rnd.z);
        col += starCol * core * (0.45 + 1.85 * mag) * twinkle;
      }
    }
    return col * smoothstep(0.015, 0.20, rd.y);
  }

  // Sweeping S-curved geomagnetic aurora ribbons with crisp vertical field-aligned rays & dark starlit sky gaps
  vec2 evalAuroraRibbon(vec3 p, float altNorm, float ribbonId) {
    float tFlow = uSlowTime * (0.14 + ribbonId * 0.03) + uTime * 0.020;
    vec2 xz = p.xz * 0.0088 + vec2(0.028, -0.020) * (p.y - AURORA_Y0) * 0.009;

    float x = xz.x;
    // Ribbon 0: soaring diagonal S-curve ribbon sweeping left-to-right across upper sky
    float curveA = -1.02 + 0.42 * sin(x * 1.45 + tFlow * 0.70 + 0.35)
                        + 0.18 * cos(x * 2.95 - tFlow * 0.48)
                        + 0.07 * sin(x * 5.30 + tFlow * 1.02);
    // Ribbon 1: distant high-altitude secondary curtain arc leaving clean dark starry sky between arcs
    float curveB = -1.85 + 0.46 * cos(x * 1.20 - tFlow * 0.55 + 1.1)
                        + 0.19 * sin(x * 2.65 + tFlow * 0.62);

    float targetZ = ribbonId < 0.5 ? curveA : curveB;

    float foldWarp = (vnoise2(vec2(x * 1.75 + tFlow * 0.24, xz.y * 0.90 + ribbonId * 7.3)) - 0.5) * 0.14;
    float distToRibbon = abs(xz.y - (targetZ + foldWarp));

    // Tight physical ribbon thickness so 40-50% of the sky stays velvety dark starlit midnight!
    float sheetWidth = mix(0.034, 0.078, altNorm);
    float sheet = exp(-safePow(distToRibbon / sheetWidth, 2.0));

    // Crisp vertical geomagnetic field-aligned ray striations
    float arcCoord = x * 1.38 + (targetZ + foldWarp) * 0.55;
    float ray1 = vnoise2(vec2(arcCoord * 15.0 + tFlow * 0.55, ribbonId * 13.7 + altNorm * 0.14));
    float ray2 = vnoise2(vec2(arcCoord * 32.0 - tFlow * 0.85, ribbonId * 5.1 + altNorm * 0.26));
    float ray3 = vnoise2(vec2(arcCoord * 58.0 + tFlow * 1.20, ribbonId * 19.3 + altNorm * 0.32));
    float striations = smoothstep(0.28, 0.88, ray1 * 0.50 + ray2 * 0.34 + ray3 * 0.16);
    striations = 0.14 + 1.50 * safePow(striations, 1.45);

    // Traveling audio-reactive geomagnetic wave crest along the curtain
    float waveCrest = 1.0 + uSpectralFlux * 0.48 * (0.5 + 0.5 * sin(arcCoord * 3.8 - uTime * 2.5));

    // Sharp intense lower ionization cutoff, tapering smoothly into dark zenith
    float bottomEdge = smoothstep(0.00, 0.08, altNorm);
    float upperFade = exp(-altNorm * (3.15 - uSubBass * 0.35 - uAudioEnergy * 0.28)) * (1.0 - smoothstep(0.72, 1.0, altNorm));
    float vertProfile = bottomEdge * upperFade;

    // Sculpted longitudinal arc window so curtains sweep gracefully from dark starry corners
    float arcCenter = ribbonId < 0.5 ? 0.15 : -0.45;
    float arcEnvelope = exp(-safePow((x - arcCenter) * 0.56, 2.0));

    float density = sheet * striations * vertProfile * waveCrest * (0.12 + 0.88 * arcEnvelope);
    return vec2(density, striations);
  }

  // Volumetric 3D IGN-jittered raymarch through sculpted aurora ribbons (ZERO step-banding)
  vec3 evalAuroraVolume(vec3 ro, vec3 rd, float maxRayDist, float jitter, int steps) {
    if (rd.y <= 0.02) return vec3(0.0);

    float tEnter = (AURORA_Y0 - ro.y) / rd.y;
    float tExit  = (AURORA_Y1 - ro.y) / rd.y;
    if (tExit <= 0.0 || tEnter >= maxRayDist) return vec3(0.0);

    tEnter = max(tEnter, 2.0);
    tExit = min(tExit, min(maxRayDist, 420.0));
    if (tExit <= tEnter) return vec3(0.0);

    float stepLen = (tExit - tEnter) / float(steps);
    float t = tEnter + stepLen * jitter;

    vec3 accLight = vec3(0.0);
    float trans = 1.0;

    // Authentic atmospheric emission lines: N2+ 427.8nm blue, O I 557.7nm emerald, violet, O I 630.0nm crimson
    vec3 colN2Blue  = tintAuroraColor(vec3(0.24, 0.62, 1.42), 0.72);
    vec3 colEmerald = tintAuroraColor(vec3(0.10, 1.48, 0.58), 0.85);
    vec3 colViolet  = tintAuroraColor(vec3(0.72, 0.16, 1.12), 0.78);
    vec3 colCrimson = tintAuroraColor(vec3(1.10, 0.14, 0.36), 0.72);

    float audioGain = 0.88 + uAudioEnergy * 0.48 + uSubBass * 0.25;

    for (int i = 0; i < 40; i++) {
      if (i >= steps || trans < 0.03) break;
      vec3 p = ro + rd * t;
      float altNorm = clamp((p.y - AURORA_Y0) / (AURORA_Y1 - AURORA_Y0), 0.0, 1.0);

      vec2 rA = evalAuroraRibbon(p, altNorm, 0.0);
      vec2 rB = evalAuroraRibbon(p, altNorm, 1.0);
      float dens = rA.x * 1.25 + rB.x * 0.85;

      if (dens > 0.002) {
        vec3 em = mix(colN2Blue, colEmerald, smoothstep(0.01, 0.10, altNorm));
        em = mix(em, colViolet, smoothstep(0.24, 0.56, altNorm));
        em = mix(em, colCrimson, smoothstep(0.54, 0.88, altNorm) * (0.62 + uHighShimmer * 0.38));

        float lowerCrest = exp(-safePow((altNorm - 0.08) / 0.052, 2.0)) * 0.98;
        float stepSample = dens * stepLen * 0.034;
        accLight += trans * em * (1.0 + lowerCrest) * stepSample * audioGain;
        trans *= exp(-stepSample * 0.26);
      }

      t += stepLen;
    }

    float horizonFade = smoothstep(0.02, 0.14, rd.y);
    return accLight * horizonFade;
  }

  vec3 evalSkyAndAurora(vec3 ro, vec3 rd, float jitter, int auroraStepCount) {
    float up = clamp(rd.y, 0.0, 1.0);
    // Deep velvety Arctic midnight sky so twinkling pinpoint stars shine crisply between ribbons
    vec3 zenithCol  = vec3(0.003, 0.007, 0.018);
    vec3 midSkyCol  = vec3(0.007, 0.016, 0.036);
    vec3 horizonCol = vec3(0.015, 0.032, 0.058);

    vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.28, up));
    sky = mix(sky, zenithCol, smoothstep(0.22, 0.78, up));

    // Faint polar horizon glow
    float airglow = exp(-up * 11.5) * (0.035 + uAudioEnergy * 0.018);
    sky += tintAuroraColor(vec3(0.05, 0.22, 0.20), 0.55) * airglow;

    // Subtle Arctic Milky Way dust band across dark upper sky
    float mwBand = exp(-safePow((rd.x * 0.62 + rd.y * 0.78 - 0.46) * 3.8, 2.0)) * smoothstep(0.14, 0.55, up);
    float mwDust = vnoise2(rd.xz / (rd.y + 0.35) * 2.5 + vec2(4.1, 1.8));
    sky += vec3(0.010, 0.015, 0.030) * mwBand * (0.4 + 0.6 * mwDust);

    vec3 stars = starField(rd);
    vec3 aurora = evalAuroraVolume(ro, rd, 420.0, jitter, auroraStepCount);

    float auroraAtten = exp(-dot(aurora, vec3(0.35, 0.55, 0.30)) * 1.55);
    return sky + stars * auroraAtten + aurora;
  }

  // ---------------- D. BLACK GLACIAL LAGOON WATER NORMALS ----------------
  vec3 calcWaterNormal(vec2 xz, float dist) {
    float distAtten = exp(-dist * 0.018);
    float microAtten = exp(-dist * 0.058);
    float t = uTime * 0.80;
    float swellGain = 0.76 + uSubBass * 0.16;

    vec2 grad = vec2(0.0);

    vec2 d1 = vec2(0.84, 0.54);
    grad += d1 * cos(dot(xz, d1) * 0.52 + t * 1.05) * (0.018 * swellGain);

    vec2 d2 = vec2(-0.62, 0.78);
    grad += d2 * cos(dot(xz, d2) * 0.94 - t * 1.30) * (0.012 * swellGain);

    vec2 d3 = vec2(0.32, -0.95);
    grad += d3 * cos(dot(xz, d3) * 1.70 + t * 1.72) * (0.0075 * distAtten);

    vec2 d4 = vec2(-0.91, -0.41);
    grad += d4 * cos(dot(xz, d4) * 3.05 - t * 2.30) * (0.0048 * microAtten);

    if (microAtten > 0.03) {
      vec2 cp = xz * 1.35 + vec2(t * 0.24, -t * 0.18);
      float c0 = vnoise2(cp);
      float cx = vnoise2(cp + vec2(0.07, 0.0));
      float cz = vnoise2(cp + vec2(0.0, 0.07));
      grad += vec2(cx - c0, cz - c0) * (0.13 * microAtten * (0.85 + uHighShimmer * 0.24));
    }

    return safeNorm(vec3(-grad.x, 1.0, -grad.y));
  }

  // ---------------- LIGHTING & MATERIAL SHADING ----------------
  float schlickFresnel(float cosTheta, float f0) {
    return f0 + (1.0 - f0) * safePow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
  }

  float ggxSpec(vec3 N, vec3 V, vec3 L, float roughness) {
    vec3 H = safeNorm(V + L);
    float NoH = max(dot(N, H), 0.0);
    float NoV = max(dot(N, V), 1e-4);
    float NoL = max(dot(N, L), 0.0);
    float a = max(roughness * roughness, 0.004);
    float a2 = a * a;
    float denom = NoH * NoH * (a2 - 1.0) + 1.0;
    float D = a2 / max(PI * denom * denom, 1e-5);
    float k = (roughness + 1.0);
    k = (k * k) / 8.0;
    float G = (NoV / (NoV * (1.0 - k) + k)) * (NoL / (NoL * (1.0 - k) + k));
    return (D * G) / max(4.0 * NoV * NoL, 1e-4);
  }

  vec3 applyArcticAerialPerspective(vec3 col, float dist, vec3 rd) {
    float fog = 1.0 - exp(-safePow(max(dist - 24.0, 0.0) * 0.0048, 1.25));
    vec3 fogCol = mix(vec3(0.009, 0.019, 0.036), vec3(0.015, 0.030, 0.052), smoothstep(-0.08, 0.25, rd.y));
    return mix(col, fogCol, clamp(fog * 0.80, 0.0, 0.76));
  }

  // SHADING: DARK WET VOLCANIC BASALT MOUNTAINS & CRISP ALPINE SNOW SHELVES
  vec3 shadeBasaltTerrain(vec3 p, vec3 N, vec3 V, float t) {
    // Moonlight key angled from front-left-above so Vestrahorn ridges show crisp 3D sculptural relief!
    vec3 Lmoon = safeNorm(vec3(-0.62, 0.50, 0.60));
    vec3 Laurora = safeNorm(vec3(0.16, 0.86, -0.48));

    float shadow = calcTerrainSoftShadow(p + N * 0.25, Lmoon, 64.0);

    // Strictly dark wet charcoal-obsidian basalt albedo (~0.015 - 0.038)
    float rockVar = vnoise2(p.xz * 0.09 + p.y * 0.05);
    vec3 basaltAlbedo = mix(vec3(0.015, 0.017, 0.023), vec3(0.038, 0.041, 0.050), rockVar);

    // Crisp alpine snow shelves resting ONLY on flatter high ledges (N.y > 0.66)
    float snowNoise = vnoise2(p.xz * 0.13 + vec2(2.3, 6.1));
    float elevFactor = smoothstep(2.0, 8.8, p.y + (snowNoise - 0.5) * 3.6);
    float slopeSnow = smoothstep(0.66, 0.86, N.y + (snowNoise - 0.5) * 0.15);
    float snowMask = clamp(slopeSnow * elevFactor, 0.0, 0.92);

    vec3 snowAlbedo = vec3(0.46, 0.55, 0.68);
    vec3 albedo = mix(basaltAlbedo, snowAlbedo, snowMask);
    float roughness = mix(0.74, 0.88, snowMask);

    // Crisp cold Arctic moonlight carving ridge crests and alpine gullies
    float ndlMoon = max(dot(N, Lmoon), 0.0);
    vec3 moonLight = vec3(0.32, 0.44, 0.66) * (0.95 + uStageRig * 0.05);
    vec3 col = albedo * moonLight * ndlMoon * shadow;

    // Deep midnight sky hemisphere ambient
    float hemi = 0.5 + 0.5 * N.y;
    vec3 skyAmb = mix(vec3(0.008, 0.012, 0.024), vec3(0.048, 0.075, 0.118), hemi);
    col += albedo * skyAmb;

    // Subtle crisp wet basalt moonlight specular highlight
    float specMoon = ggxSpec(N, V, Lmoon, roughness) * ndlMoon * shadow;
    col += vec3(0.36, 0.50, 0.72) * specMoon * mix(0.06, 0.02, snowMask);

    // STRICT ANTI-GREEN-WASH RULE: Aurora contributes ONLY a soft low-intensity grazing Fresnel rim!
    float NoV = max(dot(N, V), 0.0);
    float grazingRim = schlickFresnel(NoV, 0.02) * smoothstep(0.18, 0.88, max(dot(N, Laurora), 0.0));
    vec3 auroraRimCol = tintAuroraColor(vec3(0.10, 0.54, 0.32), 0.80);
    col += auroraRimCol * grazingRim * (0.052 + uAudioEnergy * 0.028) * mix(0.60, 0.85, snowMask);

    // Wet shoreline darkening near water level
    float wetBand = 1.0 - smoothstep(-0.05, 1.35, p.y);
    col *= mix(1.0, 0.52, wetBand);

    return col;
  }

  // SHADING: TRANSLUCENT CHISELED GLACIAL ICEBERGS (HIGH-CONTRAST BEER-LAMBERT + CAVITY AO + SNOW SHELVES)
  vec3 shadeGlacialIce(vec3 p, vec3 N, vec3 V, float t, float detailFade) {
    // Directional moonlight from left-front-above carves razor contrast across every concave ice facet!
    vec3 Lmoon = safeNorm(vec3(-0.62, 0.52, 0.58));
    vec3 Lback = safeNorm(vec3(0.22, 0.58, -0.78));
    vec3 Laurora = safeNorm(vec3(0.10, 0.90, -0.42));

    // Real 4-tap SDF cavity occlusion inside carved ablation hollows & fractured clefts
    float ao = calcIceAO(p, N, detailFade);

    // Compressed wind-packed snow crust on flatter upper ledges & brash-ice tops (N.y > 0.62)
    float snowTex = vnoise3(p * 1.55 + vec3(1.2, 4.7, 2.1));
    float isBrash = 1.0 - smoothstep(0.14, 0.44, p.y);
    float snowThreshold = mix(0.62, 0.76, isBrash);
    float snowMask = smoothstep(snowThreshold, snowThreshold + 0.16, N.y + (snowTex - 0.5) * 0.16)
                   * smoothstep(0.05, 0.22, p.y);

    // Internal glacial crystal fracture veins & trapped air-bubble striations
    float veins = smoothstep(0.46, 0.84, vnoise3(p * vec3(1.2, 3.6, 1.2) + vec3(2.5)));

    // 3-tap Beer-Lambert optical extinction through refracted ice chord (true deep vs thin contrast!)
    vec3 refrDir = refract(-V, N, 1.0 / 1.309);
    if (dot(refrDir, refrDir) < 0.01) refrDir = -V;
    float d1 = sdIcebergs(p + refrDir * 0.35, 0.0, false);
    float d2 = sdIcebergs(p + refrDir * 1.10, 0.0, false);
    float d3 = sdIcebergs(p + refrDir * 2.50, 0.0, false);
    float opticalDepth = clamp(max(0.0, -d1) * 1.15 + max(0.0, -d2) * 1.65 + max(0.0, -d3) * 1.95, 0.06, 6.5);

    // Backlight chord taps toward the bright aurora/sky behind the iceberg (thin edges glow!)
    float l1 = sdIcebergs(p + Lback * 0.55, 0.0, false);
    float l2 = sdIcebergs(p + Laurora * 0.95, 0.0, false);
    float thinEdge = exp(-max(0.0, -l1) * 1.85) * 0.60 + exp(-max(0.0, -l2) * 1.45) * 0.40;

    // Glacial ice optical absorption coefficients: thick cores turn deep abyssal sapphire-indigo,
    // while thin fractured edges transmit luminous glacial aquamarine-sapphire!
    vec3 sigmaA = vec3(0.76, 0.28, 0.105);
    vec3 transmittance = exp(-sigmaA * opticalDepth * 1.55);

    // Rich photographic high-contrast glacial palette (deep cobalt shadows + luminous edge glow)
    vec3 deepSapphire = vec3(0.005, 0.022, 0.068);
    vec3 midGlacial   = vec3(0.018, 0.105, 0.245);
    vec3 edgeAqua     = tintAuroraColor(vec3(0.07, 0.46, 0.74), 0.30);

    vec3 iceBody = mix(deepSapphire, midGlacial, clamp(transmittance.b * 0.78, 0.0, 1.0));
    iceBody = mix(iceBody, edgeAqua, clamp(thinEdge * transmittance.g * 0.74, 0.0, 0.78));

    // Directional moonlight diffuse + deep sculpted AO inside concavities
    float ndlMoon = max(dot(N, Lmoon), 0.0);
    float ndlAurora = max(dot(N, Laurora), 0.0);
    float NoV = max(dot(N, V), 0.0);

    vec3 directIce = iceBody * (0.12 * ao + 0.82 * ndlMoon * (0.40 + 0.60 * ao));

    // Backlit Beer-Lambert subsurface scatter concentrated strictly on thin ridges & translucent corners
    vec3 backLight = vec3(0.09, 0.34, 0.62) * thinEdge
                   + tintAuroraColor(vec3(0.07, 0.44, 0.34), 0.68) * (0.16 + uAudioEnergy * 0.16) * thinEdge;
    vec3 sss = transmittance * backLight * (0.22 + 0.68 * thinEdge) * (1.0 - snowMask * 0.88);
    sss += vec3(0.03, 0.10, 0.20) * veins * transmittance.b * (0.26 + 0.42 * ndlMoon) * (1.0 - snowMask);

    // Dielectric Fresnel (ice IOR 1.309 -> F0 = 0.018)
    float fresnel = schlickFresnel(NoV, 0.018);

    // Crisp reflection of dark sky & aurora on cleaved ice facets
    vec3 R = reflect(-V, N);
    vec3 envRefl = mix(vec3(0.006, 0.018, 0.042), vec3(0.04, 0.13, 0.24), clamp(R.y * 0.85 + 0.2, 0.0, 1.0));
    envRefl += tintAuroraColor(vec3(0.08, 0.46, 0.32), 0.78) * smoothstep(0.06, 0.62, R.y) * (0.18 + uAudioEnergy * 0.14);

    // Calibrated crystalline GGX specular glints along sharp fracture ridges
    float roughness = mix(0.24 + veins * 0.14, 0.86, snowMask);
    float specMoon = ggxSpec(N, V, Lmoon, roughness) * ndlMoon;
    float specAurora = ggxSpec(N, V, Laurora, roughness + 0.14) * ndlAurora;
    vec3 specCol = vec3(0.55, 0.76, 0.98) * specMoon * 0.30
                 + tintAuroraColor(vec3(0.16, 0.68, 0.46), 0.78) * specAurora * (0.12 + uAudioEnergy * 0.09);

    // Matte wind-packed arctic snow shelves catching moonlight & faint aurora tint
    vec3 snowBase = vec3(0.40, 0.49, 0.62) * (0.14 * ao + 0.86 * ndlMoon)
                  + tintAuroraColor(vec3(0.08, 0.30, 0.22), 0.65) * ndlAurora * (0.08 + uAudioEnergy * 0.05);

    vec3 iceFinal = directIce + sss + envRefl * fresnel * (0.85 - snowMask * 0.76) * ao + specCol * (1.0 - snowMask * 0.90);
    vec3 col = mix(iceFinal, snowBase, snowMask);

    // Grounding waterline darkening & subtle wet frost rim at y = 0
    float waterContact = 1.0 - smoothstep(0.0, 0.34, p.y);
    col *= mix(1.0, 0.64, waterContact);
    col += vec3(0.05, 0.18, 0.32) * exp(-safePow(p.y / 0.055, 2.0)) * 0.32;

    return col;
  }

  // ---------------- RAYMARCHING INTERSECTORS ----------------
  // Precision terrain raymarch starting at fjord mouth (z=-36) with fine 0.003*t minimum step -> ZERO saw-tooth silhouettes!
  float marchTerrain(vec3 ro, vec3 rd, float maxT) {
    if (rd.y > 0.44) return -1.0;

    float t = 0.8;
    if (ro.z > -35.0 && rd.z < -0.05) {
      t = max(t, (-35.0 - ro.z) / rd.z);
    }

    float prevT = t;
    int maxSteps = int(uTerrainSteps);
    for (int i = 0; i < 120; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      if (p.y > 58.0 && rd.y > 0.0) return -1.0;
      float footprint = max(0.004, (t * uTanHalfFov * 2.0) / max(uResolution.y, 480.0));
      float h = p.y - terrainHeight(p.xz, footprint, 6);
      if (h < 0.0018 * t) {
        float lo = prevT;
        float hi = t;
        for (int b = 0; b < 6; b++) {
          float mid = 0.5 * (lo + hi);
          vec3 mp = ro + rd * mid;
          float mh = mp.y - terrainHeight(mp.xz, footprint, 7);
          if (mh < 0.0) hi = mid; else lo = mid;
        }
        return 0.5 * (lo + hi);
      }
      prevT = t;
      // Fine 0.0035*t floor near crests + generous 8.5m cap across open valleys eliminates both saw-teeth & valley gaps!
      t += clamp(h * 0.31, 0.0035 * t, 8.5);
    }
    return -1.0;
  }

  float marchIcebergs(vec3 ro, vec3 rd, float maxT) {
    if (rd.y > 0.30) return -1.0;

    float t = 0.35;
    if (ro.z > 6.5 && rd.z < -0.05) {
      t = max(t, (6.5 - ro.z) / rd.z);
    }

    int maxSteps = int(uIceSteps);
    for (int i = 0; i < 112; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      if (p.y > 13.0 && rd.y > 0.0) return -1.0;
      if (p.z < -73.0 && rd.z < 0.0) return -1.0;
      float detailFade = 1.0 - smoothstep(12.0, 58.0, t);
      float d = sdIcebergs(p, detailFade, t < 56.0);
      if (d < max(0.0012, 0.0007 * t)) {
        return t;
      }
      t += max(0.025 + 0.0018 * t, d * 0.84);
    }
    return -1.0;
  }

  // Authentic silky raytraced reflection into sculpted icebergs, basalt fjord, and volumetric aurora
  vec3 traceWaterReflection(vec3 wp, vec3 R, float jitter) {
    vec3 rRo = wp + vec3(0.0, 0.03, 0.0);
    int reflSteps = int(uReflectSteps);

    // 1. Reflected iceberg hit
    float tIce = 0.20;
    bool hitIce = false;
    for (int i = 0; i < 48; i++) {
      if (i >= reflSteps || tIce > 66.0) break;
      vec3 p = rRo + R * tIce;
      if (p.y > 11.0 && R.y > 0.0) break;
      float d = sdIcebergs(p, 0.35, tIce < 36.0);
      if (d < 0.022) {
        hitIce = true;
        break;
      }
      tIce += max(0.10, d * 0.88);
    }

    if (hitIce) {
      vec3 ip = rRo + R * tIce;
      vec3 iN = calcIceNormal(ip, tIce, 0.35);
      vec3 col = shadeGlacialIce(ip, iN, -R, tIce, 0.35);
      return applyArcticAerialPerspective(col, tIce, R);
    }

    // 2. Reflected volcanic basalt mountain silhouette (distance-proportional stepping so zero sky leaks!)
    float tTer = 1.0;
    if (rRo.z > -20.0 && R.z < -0.05) {
      tTer = max(tTer, (-20.0 - rRo.z) / R.z);
    }
    bool hitTer = false;
    int terSteps = max(reflSteps, 38);
    for (int i = 0; i < 50; i++) {
      if (i >= terSteps || tTer > 250.0) break;
      vec3 p = rRo + R * tTer;
      if (p.y > 58.0 && R.y > 0.0) break;
      float h = p.y - terrainHeight(p.xz, 0.06 + 0.002 * tTer, 5);
      if (h < 0.012 * tTer) {
        hitTer = true;
        break;
      }
      tTer += max(0.020 * tTer, h * 0.38);
    }

    if (hitTer) {
      vec3 tp = rRo + R * tTer;
      vec3 tN = calcTerrainNormal(tp, tTer * 1.25);
      vec3 col = shadeBasaltTerrain(tp, tN, -R, tTer);
      return applyArcticAerialPerspective(col, tTer, R);
    }

    // 3. Silky reflected midnight sky + sculpted aurora (softened jitter prevents halftone reflection grain)
    return evalSkyAndAurora(rRo, R, 0.5 * (jitter + 0.5), int(uReflectAuroraSteps));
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
    float jitter = ign(gl_FragCoord.xy + fract(uTime * 0.13) * 19.0);

    // 1. Primary water plane intersection (y = 0.0)
    float tWater = (rd.y < -0.0004 && ro.y > 0.0) ? (-ro.y / rd.y) : MAX_DIST;
    if (tWater < 0.0 || tWater > MAX_DIST) tWater = MAX_DIST;

    // 2. Sculpted glacial icebergs
    float tIce = marchIcebergs(ro, rd, min(tWater, 80.0));

    // 3. Eroded Vestrahorn volcanic basalt fjord & coastal sea-stacks
    float tLimit = min(tWater, tIce > 0.0 ? tIce : MAX_DIST);
    float tTer = marchTerrain(ro, rd, tLimit);

    vec3 color = vec3(0.0);

    if (tIce > 0.0 && (tTer < 0.0 || tIce < tTer) && tIce < tWater) {
      vec3 p = ro + rd * tIce;
      float detailFade = 1.0 - smoothstep(12.0, 56.0, tIce);
      vec3 N = calcIceNormal(p, tIce, detailFade);
      color = shadeGlacialIce(p, N, -rd, tIce, detailFade);
      color = applyArcticAerialPerspective(color, tIce, rd);
    } else if (tTer > 0.0 && tTer < tWater) {
      vec3 p = ro + rd * tTer;
      vec3 N = calcTerrainNormal(p, tTer);
      color = shadeBasaltTerrain(p, N, -rd, tTer);
      color = applyArcticAerialPerspective(color, tTer, rd);
    } else if (tWater < MAX_DIST) {
      vec3 wp = ro + rd * tWater;
      vec3 wN = calcWaterNormal(wp.xz, tWater);
      vec3 V = -rd;
      float NoV = max(dot(wN, V), 0.002);

      // Authentic Schlick Fresnel (water IOR 1.333 -> F0 = 0.02)
      float fresnel = schlickFresnel(NoV, 0.02);

      vec3 R = reflect(rd, wN);
      R.y = max(R.y, 0.006);
      R = safeNorm(R);

      vec3 reflCol = traceWaterReflection(wp, R, jitter);

      // Ink-black volcanic glacial lagoon body
      vec3 waterDeep = vec3(0.003, 0.007, 0.014);

      // Shoreline & iceberg waterline contact AO + subtle submerged sapphire ice-keel scatter
      float dBerg = sdIcebergs(wp, 0.0, false);
      float contactAO = smoothstep(0.0, 1.35, dBerg);
      float submergedKeel = exp(-max(dBerg, 0.0) * 1.85) * (1.0 - smoothstep(8.0, 52.0, tWater));
      vec3 keelGlow = tintAuroraColor(vec3(0.03, 0.22, 0.42), 0.22) * submergedKeel * (0.26 + 0.12 * (1.0 - fresnel));

      float meniscus = exp(-safePow(max(dBerg, 0.0) / 0.13, 2.0)) * (1.0 - smoothstep(6.0, 40.0, tWater));

      vec3 Lmoon = safeNorm(vec3(-0.62, 0.52, 0.58));
      float waterSpec = ggxSpec(wN, V, Lmoon, 0.07) * 0.22 * exp(-tWater * 0.022);

      color = mix(waterDeep + keelGlow, reflCol * 0.86, clamp(fresnel * 0.94 + 0.06, 0.0, 0.96));
      color *= mix(0.42, 1.0, contactAO);
      color += vec3(0.16, 0.34, 0.50) * meniscus * 0.22 + vec3(0.38, 0.54, 0.76) * waterSpec;
      color = applyArcticAerialPerspective(color, tWater, rd);
    } else {
      color = evalSkyAndAurora(ro, rd, jitter, int(uAuroraSteps));
    }

    // Hard NaN/Inf & negative guard (Apple-Metal / WebGL2 HDR bloom safety)
    color = max(color, vec3(0.0));
    if (any(isnan(color)) || any(isinf(color))) {
      color = vec3(0.0);
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;

export function buildIcelandAuroraRaymarchScene(scene, _library, options = {}) {
  const { qualityTier = 0, isSoftwareGl = false } = options || {};
  const root = new THREE.Group();
  root.name = 'iceland-aurora-zero-polygon-raymarch';
  scene.add(root);

  const noiseTex = createSeamlessNoiseLUT(256);

  // Single clip-space fullscreen triangle (3 vertices, ZERO polygon scene meshes)
  const triGeo = new THREE.BufferGeometry();
  triGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([
      -1, -1, 0,
       3, -1, 0,
      -1,  3, 0,
    ]), 3)
  );

  let activeBudget = getIcelandRaymarchBudget(qualityTier, isSoftwareGl);

  const uniforms = {
    uNoiseTex: { value: noiseTex },
    uResolution: { value: new THREE.Vector2(1600, 1200) },
    uTime: { value: 3.6 },
    uSlowTime: { value: 1.8 },
    uAudioEnergy: { value: 0.42 },
    uSubBass: { value: 0.35 },
    uSpectralFlux: { value: 0.22 },
    uHighShimmer: { value: 0.28 },
    uIdleBlend: { value: 0.5 },
    uStageRig: { value: 0.0 },
    uCamPos: { value: new THREE.Vector3(0.0, 3.25, 16.4) },
    uCamTarget: { value: new THREE.Vector3(0.0, 7.0, -48.0) },
    uTanHalfFov: { value: Math.tan((42 * Math.PI) / 360) },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
    uAuroraSteps: { value: activeBudget.auroraSteps },
    uReflectAuroraSteps: { value: activeBudget.reflectAuroraSteps },
    uTerrainSteps: { value: activeBudget.terrainSteps },
    uIceSteps: { value: activeBudget.iceSteps },
    uShadowSteps: { value: activeBudget.shadowSteps },
    uReflectSteps: { value: activeBudget.reflectSteps },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: ICELAND_AURORA_VERTEX_SHADER,
    fragmentShader: ICELAND_AURORA_FRAGMENT_SHADER,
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
    bgColor: 0x020612,
    vFovDeg: 42,
    exposure: 1.06,
    chromatic: 0.0009,
    vignette: 0.22,
    grain: 0.011,
    anamorphic: 0.09,
    anamorphicTint: 0x7ef5cb,
    gradeSat: 1.06,
    bloom: { threshold: 1.18, strength: 0.30, radius: 0.36 },
    cameraConfig: { baseDist: 26.0, heroHalfWidth: 16.5, margin: 1.08, minFactor: 0.92, maxFactor: 1.32 },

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
      activeBudget = getIcelandRaymarchBudget(tier, isSoftwareGl);
      uniforms.uAuroraSteps.value = activeBudget.auroraSteps;
      uniforms.uReflectAuroraSteps.value = activeBudget.reflectAuroraSteps;
      uniforms.uTerrainSteps.value = activeBudget.terrainSteps;
      uniforms.uIceSteps.value = activeBudget.iceSteps;
      uniforms.uShadowSteps.value = activeBudget.shadowSteps;
      uniforms.uReflectSteps.value = activeBudget.reflectSteps;

      if (resolutionWidth > 0 && resolutionHeight > 0) {
        lastResolutionW = resolutionWidth;
        lastResolutionH = resolutionHeight;
        uniforms.uResolution.value.set(resolutionWidth, resolutionHeight);
      }

      const audioEnergy = Math.max(0.0, Math.min(1.6, b.bass * 0.50 + b.subBass * 0.24 + b.incandescence * 0.26));
      uniforms.uTime.value = b.time;
      uniforms.uSlowTime.value = b.slowTime;
      uniforms.uAudioEnergy.value = audioEnergy;
      uniforms.uSubBass.value = Math.max(0.0, Math.min(1.5, b.subBass || 0));
      uniforms.uSpectralFlux.value = Math.max(0.0, Math.min(1.5, b.spectralFlux || 0));
      uniforms.uHighShimmer.value = Math.max(0.0, Math.min(1.5, b.high * 0.72 + b.mid * 0.28));
      uniforms.uIdleBlend.value = b.idleBlend ?? 0.5;
      uniforms.uStageRig.value = Number(stageRig) || 0;

      if (colorTintHex && colorTintStrength > 0.001) {
        uniforms.uTintColor.value.set(colorTintHex);
        uniforms.uTintStrength.value = Math.max(0.0, Math.min(0.85, colorTintStrength));
      } else {
        uniforms.uTintColor.value.setHex(0xffffff);
        uniforms.uTintStrength.value = 0.0;
      }

      const camX = Math.sin(b.slowTime * 0.065) * 1.45 + yaw * 6.8 + (b.tremorX || 0) * 0.8;
      const camY = Math.max(1.85, 3.25 + Math.cos(b.slowTime * 0.055) * 0.16 + pitch * 2.6);
      const camZ = 16.4 + (adaptiveDist - 26.0) * 0.34;
      const targetX = yaw * 3.6;
      const targetY = 7.0 + pitch * 6.2;
      const targetZ = -48.0;

      uniforms.uCamPos.value.set(camX, camY, camZ);
      uniforms.uCamTarget.value.set(targetX, targetY, targetZ);
      uniforms.uTanHalfFov.value = Math.tan(((camera?.fov || 42) * Math.PI) / 360);

      if (camera) {
        camera.position.set(camX, camY, camZ);
        camera.lookAt(targetX, targetY, targetZ);
      }

      return {
        shockCenterX: 0.5,
        shockCenterY: 0.64,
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
        auroraSteps: activeBudget.auroraSteps,
        reflectAuroraSteps: activeBudget.reflectAuroraSteps,
        terrainSteps: activeBudget.terrainSteps,
        iceSteps: activeBudget.iceSteps,
        shadowSteps: activeBudget.shadowSteps,
        reflectSteps: activeBudget.reflectSteps,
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
