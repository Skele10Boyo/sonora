// ============================================================================
//  SONORA CINEMA 3D — SUBGLACIAL BLUE-ICE CAVERN (ZERO-POLYGON GLSL RAYMARCH)
//  Icelandic Breiðamerkurjökull / Vatnajökull Optical Lookdev Bar:
//    1. 100% Zero-Polygon High-Precision GLSL3 Raymarched Blue-Ice Cathedral:
//       - Winding vaulted subglacial tunnel with Voronoi melt-cupped scallops,
//         FBM shear fractures, and trapped diagonal volcanic ash strata.
//       - Ceiling stalactites & flanking buttress columns smooth-unioned (smin)
//         directly out of the ice ceiling arch (ZERO low-poly/floating cones!).
//       - Physical Beer-Lambert optical thickness probe (exp(-vec3(0.55, 0.16, 0.04) * d))
//         producing deep Cherenkov-sapphire walls & translucent pale icicle tips.
//    2. True Raytraced Meltwater Floor Reflections (y = 0.0):
//       - Gently rippled dark subglacial stream reflecting the vaulted ice arch,
//         hanging stalactites, and live rising harmonic spectrum columns.
//    3. 40 Smoothly Rising Volumetric In-Cavern Harmonic Spectrum Columns:
//       - Ballistically damped multi-band audio + Demo Tone spectrum engine
//         (fast smooth rise, viscous fall, peak-hold caps — ZERO erratic jitter).
//       - Volumetric glowing crystal light-shafts emerging from recessed ice
//         fissures that cast real colored bounce light onto adjacent ice walls
//         and reflect live in the meltwater channel.
// ============================================================================

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';

export const SUBGLACIAL_BAND_COUNT = 20; // 20 symmetrical stereo pairs = 40 rising columns down the tunnel
export const SUBGLACIAL_COL_START_Z = -3.8;
export const SUBGLACIAL_COL_STEP_Z = 1.62;

function clampVal(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

// ============================================================================
// PURE EXPORTED CAVERN GEOLOGY, SPECTRUM BALLISTICS & CAMERA MATH (UNIT-TESTABLE)
// ============================================================================

/**
 * Exact winding subglacial tunnel centerline X(z) shared 1:1 between JS & GLSL.
 */
export function getSubglacialTunnelCenterX(z) {
  const zv = Number(z) || 0;
  return Math.sin(zv * 0.068) * 1.95 + Math.cos(zv * 0.031) * 0.72;
}

/**
 * Exact vaulted glacial cavern ceiling height function shared by tests & GLSL arch profile.
 * Smooth finite elliptical arch with center apex strictly higher than flanking ice walls.
 */
export function computeSubglacialCeilingHeight(x, z) {
  const cx = getSubglacialTunnelCenterX(z);
  const archSpan = 14.5;
  const nx = clampVal((Number(x) - cx) / archSpan, -1.0, 1.0);
  const arch = Math.sqrt(Math.max(0.02, 1.0 - nx * nx * 0.92));
  const domeBase = 1.15 + arch * 6.45;
  const ribs = Math.sin(z * 0.26 + x * 0.14) * 0.34 + Math.cos(x * 0.38 - z * 0.18) * 0.22;
  const depthSwell = Math.sin(z * 0.085) * 0.42;
  return domeBase + ribs + depthSwell;
}

/**
 * Smooth ballistically damped 20-pair (40-column) harmonic spectrum updater with
 * fast organic attack, graceful viscous fall, and floating peak-hold caps.
 * ZERO erratic vibration or glitch spikes!
 */
export function updateSubglacialSpectrumBands({
  smoothBuf,
  peakBuf,
  audioData = null,
  ballistics = {},
  dt = 1 / 60,
  simTime = 0,
}) {
  const count = smoothBuf.length;
  const safeDt = clampVal(dt, 0.001, 0.05);
  const atk = 1.0 - Math.exp(-safeDt * 11.5);
  const rel = 1.0 - Math.exp(-safeDt * 3.8);
  const peakFall = safeDt * 0.42;

  const spec = audioData?.specSmooth;
  const freq = audioData?.freqMain;
  const len = spec && spec.length >= 16 ? spec.length : (freq && freq.length >= 16 ? freq.length : 0);

  const energy = clampVal(ballistics.energy ?? 0, 0, 1.5);
  const bass = clampVal(ballistics.bass ?? 0, 0, 1.5);
  const mid = clampVal(ballistics.mid ?? 0, 0, 1.5);
  const high = clampVal(ballistics.high ?? 0, 0, 1.5);
  const idleBlend = clampVal(ballistics.idleBlend ?? (energy < 0.04 ? 1.0 : 0.0), 0, 1);

  let sumHeight = 0;
  let maxDelta = 0;
  let maxHeight = 0;

  for (let i = 0; i < count; i++) {
    const u = i / Math.max(1, count - 1); // 0 = foreground sub-bass, 1 = deep receding treble

    // Sample smoothed log-spaced audio FFT bins (3-tap neighborhood average prevents single-bin jitter!)
    let rawAudio = 0;
    if (len > 8) {
      const centerIdx = Math.floor(Math.pow(u, 1.48) * (len * 0.68));
      const i0 = Math.max(0, Math.min(len - 1, centerIdx - 1));
      const i1 = Math.max(0, Math.min(len - 1, centerIdx));
      const i2 = Math.max(0, Math.min(len - 1, centerIdx + 1));
      const readBin = (idx) => (spec ? (spec[idx] || 0) : ((freq[idx] || 0) / 255));
      rawAudio = readBin(i0) * 0.25 + readBin(i1) * 0.50 + readBin(i2) * 0.25;
    }

    // Musical macro-band shaping keeps Demo Tone & live music full across the whole cavern colonnade
    const bandWeight =
      bass * Math.exp(-u * 3.1) * 0.92 +
      mid * Math.exp(-Math.pow((u - 0.44) / 0.30, 2.0)) * 0.88 +
      high * Math.exp(-Math.pow((u - 0.82) / 0.28, 2.0)) * 0.82;

    const musicalWave =
      0.5 +
      0.5 * Math.sin(simTime * (3.1 + u * 2.4) - i * 0.88) *
        (0.62 + 0.38 * Math.cos(simTime * 1.65 + i * 1.32));

    // Distinct musical peak-and-trough stratification across all 20 stereo pairs (never pegs flat at 1.0!)
    const shapedFft = Math.pow(clampVal(rawAudio, 0, 1), 1.15);
    const activeSignal = clampVal(
      shapedFft * (0.46 + 0.56 * musicalWave) + bandWeight * (0.32 + 0.52 * musicalWave) + energy * 0.08 * musicalWave,
      0.0,
      0.98
    );

    // Living Idle: serene low glowing embers breathing gently down the recessed shoreline fissures
    const idleWave =
      0.095 +
      0.045 * Math.sin(simTime * 1.10 - i * 0.48) +
      0.025 * Math.cos(simTime * 0.65 + i * 0.78);

    const target = clampVal(
      idleWave * (0.15 + 0.85 * idleBlend) + activeSignal * (1.0 - idleBlend * 0.88),
      0.06,
      0.98
    );

    const prev = Number.isFinite(smoothBuf[i]) ? smoothBuf[i] : idleWave;
    const next = prev + (target - prev) * (target > prev ? atk : rel);
    const delta = Math.abs(next - prev);
    if (delta > maxDelta) maxDelta = delta;

    smoothBuf[i] = next;
    const prevPeak = Number.isFinite(peakBuf[i]) ? peakBuf[i] : next;
    peakBuf[i] = Math.max(next, Math.max(0.06, prevPeak - peakFall));

    sumHeight += next;
    if (next > maxHeight) maxHeight = next;
  }

  return {
    meanHeight: sumHeight / Math.max(1, count),
    maxHeight,
    maxDelta,
  };
}

/**
 * Aspect-calibrated camera framing across 4:3 (1600x1200), 16:9 (1920x1080),
 * 21:9 (3440x1440), and 32:9 ultrawide (5120x1440) with locked vertical FOV & zero stretch.
 */
export function computeSubglacialCamera(aspect = 16 / 9) {
  const a = clampVal(Number(aspect) || 16 / 9, 0.8, 4.2);
  const wideT = clampVal((a - 1.333) / (3.556 - 1.333), 0.0, 1.0);
  return {
    vFovDeg: 47.0 - wideT * 5.5,       // 47 deg on 4:3 -> 41.5 deg on 32:9 (dramatic cathedral arch + reflections)
    posY: 1.92 - wideT * 0.14,         // Low hovering meltwater-nave vantage (~1.9m above glassy floor)
    posZ: 3.15 - wideT * 0.45,         // Nestled inside cavern mouth so flanking ice buttresses widen naturally
    lookY: 1.85 - wideT * 0.10,        // Balanced: vaulted arch & stalactites top half, meltwater reflection bottom
    lookZ: -15.5,
  };
}

/**
 * Adaptive GPU raymarch budget scaled by FrameTimeGovernor (0..3) and software WebGL.
 */
export function getSubglacialRaymarchBudget(qualityTier = 0, isSoftwareGl = false) {
  const tier = Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0)));
  if (isSoftwareGl) {
    return { qualityTier: tier, primarySteps: 90, reflectSteps: 52, volSteps: 22, sssProbes: 3 };
  }
  const table = [
    { qualityTier: 0, primarySteps: 112, reflectSteps: 64, volSteps: 28, sssProbes: 3 },
    { qualityTier: 1, primarySteps: 96,  reflectSteps: 54, volSteps: 24, sssProbes: 3 },
    { qualityTier: 2, primarySteps: 82,  reflectSteps: 44, volSteps: 20, sssProbes: 3 },
    { qualityTier: 3, primarySteps: 70,  reflectSteps: 36, volSteps: 16, sssProbes: 2 },
  ];
  return table[tier];
}

// ============================================================================
// SEAMLESS 256x256 PROCEDURAL NOISE LUT FOR HIGH-SPEED 3D ICE FRACTURES & SCALLOPS
// ============================================================================
function createIceNoiseLUT(size = 256) {
  const data = new Uint8Array(size * size * 4);
  let seed = 0x3b8e5a1d;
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
  // Embed shifted Z-slice in G channel so 3D noise needs only 1 bilinear fetch!
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dst = (y * size + x) * 4;
      const sx = (x - 37 + size) & (size - 1);
      const sy = (y - 17 + size) & (size - 1);
      const src = (sy * size + sx) * 4;
      data[dst + 1] = data[src];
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
// GLSL3 FULLSCREEN RAYMARCHER: ICELANDIC BLUE-ICE CAVERN + BEER-LAMBERT OPTICS
// + RAYTRACED MELTWATER FLOOR + 40 VOLUMETRIC RISING HARMONIC SPECTRUM COLUMNS
// ============================================================================
const SUBGLACIAL_VERT = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const SUBGLACIAL_FRAG = /* glsl */ `
  precision highp float;

  in vec2 vUv;
  out vec4 outColor;

  uniform sampler2D uNoiseTex;
  uniform sampler2D uBandTex;         // 64x1 RGBA: R=smoothHeight, G=peakCap, B=surge
  uniform sampler2D uAudioSpectrumTex;
  uniform float uSpectrumHead;

  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSimTime;
  uniform float uEnergy;
  uniform float uBass;
  uniform float uMid;
  uniform float uHigh;
  uniform float uIncand;
  uniform float uStageRig;

  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;
  uniform float uTanHalfFov;

  uniform vec3 uTintColor;
  uniform float uTintStrength;

  uniform float uPrimarySteps;
  uniform float uReflectSteps;
  uniform float uVolSteps;

  const float COL_START_Z = -3.8;
  const float COL_STEP_Z  = 1.62;
  const float COL_PAIRS   = 20.0;

  vec3 safeNorm(vec3 v) {
    float l = dot(v, v);
    return l > 1e-12 ? v * inversesqrt(l) : vec3(0.0, 1.0, 0.0);
  }

  float ignJitter(vec2 fc) {
    return fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715))));
  }

  // Fast 1-tap 3D smooth value noise via seamless 256x256 LUT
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
      p = m * p * 2.03 + vec3(11.3, 5.7, 8.9);
      a *= 0.48;
    }
    return v;
  }

  // Smooth polynomial union & subtraction (continuous geological smin stalactite attachment!)
  float smin(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / k;
    return min(a, b) - h * h * k * 0.25;
  }

  float smax(float a, float b, float k) {
    return -smin(-a, -b, k);
  }

  // Exact tunnel centerline X(z) (1:1 parity with JS getSubglacialTunnelCenterX)
  float tunnelCenterX(float z) {
    return sin(z * 0.068) * 1.95 + cos(z * 0.031) * 0.72;
  }

  // Authentic Icelandic subglacial meltwater Voronoi scallop dimples (fast analytical 3D cellular cupping)
  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  vec3 hash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }

  // Smooth concave melt-scallop cupping carved into compressed glacier ice walls (evaluated on surface hits!)
  float voronoiScallops(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    float dMin = 8.0;
    for (int z = -1; z <= 1; z++) {
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec3 g = vec3(float(x), float(y), float(z));
          vec3 o = hash33(i + g) * 0.78 + 0.11;
          vec3 r = g + o - f;
          float d = dot(r, r);
          // Smooth-min across neighboring cells creates glossy rounded scallop ridge crests!
          dMin = smin(dMin, sqrt(d), 0.18);
        }
      }
    }
    return clamp(dMin, 0.0, 1.35);
  }

  // Ultra-fast 2-tap analytical concave melt-cupping SDF used inside the 100-step raymarch loop
  float fastScallopCup(vec3 p) {
    float c1 = abs(n3(p * vec3(0.56, 0.64, 0.44)) * 2.0 - 1.0);
    float c2 = abs(n3(p * vec3(1.12, 1.24, 0.92) + vec3(5.3, -2.1, 3.7)) * 2.0 - 1.0);
    return 0.68 * (c1 * c1) + 0.32 * (c2 * c2);
  }

  // Sample ballistically smoothed spectrum band height (0..1) and peak-hold cap
  vec3 sampleBandData(float bandIdx) {
    float u = clamp((bandIdx + 0.5) / 64.0, 0.005, 0.995);
    vec4 b = texture(uBandTex, vec2(u, 0.5));
    // Subtle coupling with cinemaEngine's live rolling uAudioSpectrumTex for fine harmonic shimmer
    float specU = clamp(bandIdx / max(1.0, COL_PAIRS - 1.0), 0.02, 0.98);
    float specLive = texture(uAudioSpectrumTex, vec2(specU, uSpectrumHead)).r;
    float h = clamp(b.r * 0.90 + specLive * 0.12 * clamp(uEnergy, 0.0, 1.0), 0.05, 1.0);
    return vec3(h, max(h, b.g), b.b);
  }

  // Harmonic column color stratification (royal sapphire-indigo sub-bass -> glacier-cyan mids -> aurora-aqua treble)
  vec3 getColumnColor(float bandU, float yFrac) {
    vec3 subBassCol = vec3(0.18, 0.30, 1.48);  // Deep resonant royal sapphire-indigo
    vec3 midTealCol = vec3(0.04, 0.88, 1.32);  // Luminous Icelandic arctic cyan-teal
    vec3 highIceCol = vec3(0.24, 1.08, 1.36);  // Crisp high-register aurora aquamarine
    vec3 baseCol = bandU < 0.48
      ? mix(subBassCol, midTealCol, bandU / 0.48)
      : mix(midTealCol, highIceCol, (bandU - 0.48) / 0.52);

    // Rich saturated crystal prism body rising smoothly to luminous pale-aqua crown (NEVER blown-out white!)
    vec3 col = mix(baseCol * 0.58, mix(baseCol, vec3(0.92, 1.24, 1.44), 0.42), pow(clamp(yFrac, 0.0, 1.0), 1.45));

    // Seamless Top-Bar Color Tray tinting (preserves dark cavern shadows!)
    if (uTintStrength > 0.001) {
      vec3 tintLin = max(uTintColor, vec3(0.02));
      vec3 tinted = mix(col, tintLin * (0.82 + 0.68 * yFrac) * 1.28, uTintStrength * 0.85);
      col = mix(col, tinted, 0.94);
    }
    if (uStageRig > 1.5 && uStageRig < 2.5) {
      col = mix(col, col.bgr * vec3(1.12, 0.90, 1.15), 0.42);
    } else if (uStageRig > 2.5) {
      col *= 0.82;
    }
    return col;
  }

  // ============================================================================
  // ZERO-POLYGON SUBGLACIAL ICE CAVERN SDF (VAULT + SCALLOPS + SMIN STALACTITES)
  // ============================================================================
  // Returns vec2(signedDistance, stalBlend in [0..1]: 0=compressed glacier wall/vault, 1=hanging stalactite)
  vec2 mapCavern(vec3 p) {
    float cx = tunnelCenterX(p.z);
    vec3 q = vec3(p.x - cx, p.y, p.z);

    // Organic glacial nave breathing widening/narrowing down the winding tunnel
    float breathW = 7.35 + sin(p.z * 0.14) * 1.15 + cos(p.z * 0.29) * 0.48;
    float breathH = 6.15 + cos(p.z * 0.12) * 0.72 + sin(p.z * 0.25) * 0.30;

    // Asymmetric vaulted glacial cathedral arch (sweeping compressed ice ribs overhead)
    vec2 archUV = vec2(q.x / breathW, (q.y - 0.30) / breathH);
    float dVault = (1.0 - length(archUV)) * min(breathW, breathH);

    // Sculpt authentic Icelandic concave melt-cupping scallops + directional compressed flow ribs
    float scallops = fastScallopCup(p);
    float flowRibs = (fbm3(p * vec3(0.30, 0.52, 0.21)) - 0.5) * 0.88;
    float shearCrack = abs(n3(p * 1.10 + vec3(0.0, p.z * 0.12, 0.0)) - 0.5) * 0.22;
    dVault += (scallops - 0.35) * 0.82 + flowRibs + shearCrack;

    // C-infinity smooth sculptural glacial arch ribs along outer cavern walls (ZERO mod() seam artifacts!)
    float sideSign = q.x >= 0.0 ? 1.0 : -1.0;
    float ribWave = 0.5 + 0.5 * cos(p.z * 0.92 + sideSign * 0.65 + q.y * 0.18);
    float ribMask = smoothstep(2.4, 5.8, abs(q.x));
    float archRib = pow(ribWave, 2.0) * (0.85 + 0.35 * sin(q.y * 0.75 + p.z * 0.32)) * ribMask;
    dVault -= archRib;

    // Firmly anchored hanging ceiling stalactites & paired icicles (smooth-unioned via smin directly from ceiling!)
    // Strictly restricted to overhead vaulted ceiling arch (|q.x| < 0.78*breathW) -> ZERO side-wall bleed!
    float nxArch = clamp(q.x / (breathW * 0.90), -0.95, 0.95);
    float localCeilY = 0.30 + breathH * sqrt(max(0.05, 1.0 - nxArch * nxArch));

    vec2 cellSize = vec2(2.45, 2.85);
    vec2 stCoord = vec2(q.x, p.z);
    vec2 cellId = floor(stCoord / cellSize);
    vec2 cellLoc = mod(stCoord, cellSize) - 0.5 * cellSize;

    float hSeed = hash13(vec3(cellId.x, cellId.y, 17.3));
    float hSeed2 = hash13(vec3(cellId.x + 5.1, cellId.y - 3.7, 9.2));
    float centerGate = smoothstep(0.45, 2.1, abs(q.x)) * 0.65 + 0.35;
    float dropLen = (0.95 + hSeed * 1.95) * centerGate;
    vec2 jitterXZ = (vec2(hSeed, hSeed2) - 0.5) * cellSize * 0.34;
    vec2 relS = cellLoc - jitterXZ;

    // Continuous smooth flare from ceiling down to delicate needle-thin translucent tip
    float downFromCeil = localCeilY + 0.35 - q.y;
    float tipT = clamp(downFromCeil / max(0.35, dropLen), 0.0, 1.0);
    float angS = atan(relS.y, relS.x);
    float flutes = 1.0 + 0.11 * sin(angS * 5.0 + downFromCeil * 2.2 + hSeed * 6.28);
    float rootFlare = exp(-max(0.0, downFromCeil) * 1.05) * 0.16;
    float tipRadius = (0.19 * pow(1.0 - tipT, 1.32) + 0.018 + rootFlare) * flutes * (0.78 + 0.42 * hSeed2);

    float dCone = length(relS) - tipRadius;
    float dTipCap = (localCeilY - dropLen) - q.y;
    float dStal = smax(dCone, dTipCap, 0.06);

    // Secondary delicate thin needle icicle paired right beside primary stalactite
    vec2 relSub = relS - vec2(0.34 * (hSeed2 - 0.5), 0.32 * (hSeed - 0.5));
    float subLen = dropLen * (0.55 + 0.25 * hSeed2);
    float subT = clamp(downFromCeil / max(0.25, subLen), 0.0, 1.0);
    float subR = 0.095 * pow(1.0 - subT, 1.40) + 0.015;
    float dSub = smax(length(relSub) - subR, (localCeilY - subLen) - q.y, 0.04);
    dStal = smin(dStal, dSub, 0.10);

    // Keep stalactites cleanly confined to the vaulted overhead ceiling (never smearing onto outer side walls!)
    float archMask = smoothstep(breathW * 0.80, breathW * 0.54, abs(q.x));
    dStal += (1.0 - archMask) * 4.5 + smoothstep(2.5, 1.2, q.y) * 1.8;

    // Continuous geological smooth-min fusion (k = 0.38) directly into the vaulted glacier ceiling!
    float dIce = smin(dVault, dStal, 0.38);
    // Smooth continuous stalactite weight in [0..1] (ELIMINATES hard binary cutout seams completely!)
    float stalBlend = smoothstep(0.45, -0.20, dStal - dVault) * archMask * smoothstep(2.0, 3.2, q.y);

    // Organic meandering frozen shoreline ice banks flanking the central glassy meltwater stream
    float shoreMeander = 2.42 + sin(p.z * 0.29) * 0.30 + cos(p.z * 0.17 + sideSign) * 0.20 + (flowRibs * 0.42);
    float bankDist = abs(q.x) - shoreMeander;
    float fissureGroove = -exp(-pow((abs(q.x) - 3.22) * 2.4, 2.0)) * 0.07;
    float bankH = -0.34 + smoothstep(-0.42, 2.15, bankDist) * 1.18
                + (scallops - 0.35) * 0.26
                + fissureGroove;
    float dBank = q.y - bankH;
    // Fuse frozen ice shoreline smoothly with side cavern walls
    if (dBank < dIce + 0.65) {
      dIce = smin(dIce, dBank, 0.48);
      stalBlend *= smoothstep(1.2, 2.4, q.y);
    }

    // Distant backlit translucent sanctuary end-wall closing the tunnel far downrange (z ~ -41)
    float dEnd = (p.z + 41.5) + (scallops - 0.38) * 1.3;
    dIce = smin(dIce, dEnd, 1.6);

    // Lipschitz-safe multiplier guarantees ZERO contour banding or stalactite shoulder rings!
    return vec2(dIce * 0.48, clamp(stalBlend, 0.0, 1.0));
  }

  // Distance-footprint filtered surface normal (resolution-independent from 480p to 16K!)
  vec3 calcIceNormal(vec3 p, float tDist, float pixelRad) {
    float eps = max(0.0024, tDist * pixelRad * 0.72);
    vec2 k = vec2(1.0, -1.0);
    vec3 g =
      k.xyy * mapCavern(p + k.xyy * eps).x +
      k.yyx * mapCavern(p + k.yyx * eps).x +
      k.yxy * mapCavern(p + k.yxy * eps).x +
      k.xxx * mapCavern(p + k.xxx * eps).x;
    return safeNorm(g / eps);
  }

  // Authentic 3D Voronoi melt-cupping scallop + wet flow micro-normal (footprint filtered!)
  vec3 applyIceMicroNormal(vec3 p, vec3 N, float tDist, float pixelRad, out float scallopVal) {
    vec3 sp = p * vec3(0.56, 0.62, 0.46);
    scallopVal = voronoiScallops(sp);
    float fp = tDist * pixelRad;
    float fade = 1.0 - smoothstep(0.016, 0.105, fp);
    if (fade <= 0.001) return N;
    float e = max(0.036, fp * 1.3);
    vec3 gs = vec3(
      voronoiScallops(sp + vec3(e, 0.0, 0.0)) - scallopVal,
      voronoiScallops(sp + vec3(0.0, e, 0.0)) - scallopVal,
      voronoiScallops(sp + vec3(0.0, 0.0, e)) - scallopVal
    ) / e;
    float f0 = n3(p * vec3(2.8, 1.6, 2.8));
    float em = 0.028;
    vec3 gm = vec3(
      n3((p + vec3(em, 0.0, 0.0)) * vec3(2.8, 1.6, 2.8)) - f0,
      n3((p + vec3(0.0, em, 0.0)) * vec3(2.8, 1.6, 2.8)) - f0,
      n3((p + vec3(0.0, 0.0, em)) * vec3(2.8, 1.6, 2.8)) - f0
    ) / em;
    // Strong sculptural Voronoi scallop facet curvature -> unmistakable glossy glacial dimples!
    return safeNorm(N - (gs * 0.44 + gm * 0.085) * fade);
  }

  // Soft glacial cavity ambient occlusion (4 SDF taps, properly unscaled from 0.48 Lipschitz factor!)
  float calcIceAO(vec3 p, vec3 N) {
    float occ = 0.0;
    float w = 1.0;
    for (int i = 1; i <= 4; i++) {
      float h = 0.20 * float(i) * float(i);
      float d = mapCavern(p + N * h).x / 0.48;
      occ += max(0.0, h - d) * w;
      w *= 0.54;
    }
    return clamp(1.0 - 0.62 * occ, 0.16, 1.0);
  }

  // ============================================================================
  // PHYSICAL BEER-LAMBERT ICE THICKNESS PROBE (3 INTERNAL DEPTH SAMPLES!)
  // Thin stalactite tips -> pale translucent cyan-white; thick arches -> deep Cherenkov sapphire!
  // ============================================================================
  float probeIceThickness(vec3 p, vec3 probeDir) {
    float d1 = mapCavern(p + probeDir * 0.42).x;
    float d2 = mapCavern(p + probeDir * 1.25).x;
    float d3 = mapCavern(p + probeDir * 2.85).x;
    float thick = 1.15;
    thick += clamp(-d1 * 3.2, 0.0, 1.9);
    thick += clamp(-d2 * 2.8, 0.0, 3.2);
    thick += clamp(-d3 * 2.4, 0.0, 4.4);
    return thick;
  }

  // Real glacial ice Beer-Lambert wavelength-selective absorption (~2m red extinction!)
  vec3 beerLambertIce(float thicknessMeters) {
    return exp(-vec3(0.55, 0.16, 0.04) * max(0.05, thicknessMeters));
  }

  // GGX isotropic microfacet specular BRDF for glossy wet subglacial ice (F0 = 0.018)
  float ggxSpec(vec3 N, vec3 V, vec3 L, float rough) {
    vec3 H = safeNorm(V + L);
    float ndh = max(0.0, dot(N, H));
    float ndl = max(0.0, dot(N, L));
    float ndv = max(0.001, dot(N, V));
    float a = rough * rough;
    float a2 = a * a;
    float denom = ndh * ndh * (a2 - 1.0) + 1.0;
    float D = a2 / max(3.14159 * denom * denom, 1e-5);
    float k = (rough + 1.0) * (rough + 1.0) * 0.125;
    float G = (ndl / (ndl * (1.0 - k) + k)) * (ndv / (ndv * (1.0 - k) + k));
    return (D * G) / max(4.0 * ndl * ndv, 0.01);
  }

  // ============================================================================
  // REAL COLORED BOUNCE LIGHT FROM THE 40 RISING SPECTRUM COLUMNS ONTO ICE WALLS
  // Physically localized inverse-square falloff -> rich saturated reflections, ZERO washout!
  // ============================================================================
  vec3 computeColumnBounceLight(vec3 p, vec3 N, vec3 V, float rough) {
    float fIdx = (COL_START_Z - p.z) / COL_STEP_Z;
    float baseIdx = clamp(floor(fIdx + 0.5), 0.0, COL_PAIRS - 1.0);
    vec3 bounce = vec3(0.0);

    for (int o = -1; o <= 1; o++) {
      float idx = clamp(baseIdx + float(o), 0.0, COL_PAIRS - 1.0);
      float cz = COL_START_Z - idx * COL_STEP_Z;
      float cx = tunnelCenterX(cz);
      vec3 bData = sampleBandData(idx);
      float colH = 0.34 + bData.x * 4.35;
      float bandU = idx / (COL_PAIRS - 1.0);
      float colRadX = 3.22 + sin(idx * 0.45) * 0.14;

      for (int side = -1; side <= 1; side += 2) {
        vec3 colMid = vec3(cx + float(side) * colRadX, clamp(p.y, 0.18, colH), cz);
        vec3 toCol = colMid - p;
        float d2 = dot(toCol, toCol);
        float d = sqrt(d2 + 1e-4);
        vec3 L = toCol / d;
        float att = 1.0 / (1.0 + d2 * 0.52);
        float ndl = max(0.0, dot(N, L));
        float sp = ggxSpec(N, V, L, rough) * 0.18;
        vec3 cCol = getColumnColor(bandU, clamp(colMid.y / max(0.35, colH), 0.0, 1.0));
        float power = 0.10 + bData.x * 0.46 + uEnergy * 0.12;
        bounce += cCol * att * (ndl * 0.50 + sp) * power;
      }
    }
    return bounce;
  }

  // ============================================================================
  // PHYSICALLY BASED ICELANDIC BLUE-ICE SHADING (ASH STRATA + BEER-LAMBERT SSS)
  // Smooth stalactite root continuity -> ZERO cutout patches!
  // ============================================================================
  vec3 shadeIceSurface(vec3 p, vec3 Ngeom, vec3 V, float tDist, float stalBlend, float pixelRad) {
    float scallopVal = 0.5;
    vec3 N = applyIceMicroNormal(p, Ngeom, tDist, pixelRad, scallopVal);
    float ao = calcIceAO(p, Ngeom);

    // 1. Physical Beer-Lambert optical thickness (thick arches ~6-10m -> deep sapphire; thin tips ~0.7-1.6m -> pale cyan!)
    vec3 skyBackDir = safeNorm(vec3(0.06, 0.90, -0.42));
    float dThick = probeIceThickness(p, skyBackDir);

    // Scallop ridge crests are physically thinner -> translucent backlit glacial cyan edges!
    float ridgeThin = smoothstep(0.46, 0.92, scallopVal);
    dThick *= (1.0 - ridgeThin * 0.34);

    // Smooth continuous thinning ONLY down the stalactite shaft toward the needle tip!
    // Root at ceiling seamlessly matches the exact deep sapphire glacier vault color!
    float stalTipGrad = smoothstep(6.2, 2.8, p.y);
    float stalThinFactor = stalBlend * (0.25 + 0.75 * stalTipGrad);
    dThick = mix(dThick, max(0.65, dThick * 0.28), stalThinFactor);

    vec3 iceTrans = beerLambertIce(dThick * 1.15);
    vec3 deepScatter = beerLambertIce(dThick * 2.15);

    // 2. Authentic Icelandic Vatnajökull trapped dark charcoal volcanic ash strata!
    float warp = fbm3(p * vec3(0.26, 0.34, 0.22)) * 3.8;
    float strataCoord = p.y * 1.25 + p.z * 0.17 + p.x * 0.22 + warp;
    float ashVein1 = pow(max(0.0, 1.0 - abs(sin(strataCoord))), 7.5);
    float ashVein2 = pow(max(0.0, 1.0 - abs(sin(strataCoord * 2.25 + 1.3))), 11.0) * 0.72;
    float ashVein3 = pow(max(0.0, 1.0 - abs(sin(strataCoord * 4.4 - 0.8))), 14.0) * 0.45;
    float ashNoise = smoothstep(0.22, 0.74, fbm3(p * 2.1));
    // Smoothly fade ash ribbons down newly refrozen icicle tips while keeping rich strata on walls & ceiling roots!
    float wallMask = mix(1.0, 0.14, stalThinFactor);
    float ashMask = clamp((ashVein1 + ashVein2 + ashVein3) * ashNoise * wallMask, 0.0, 0.92);

    // 3. Glacial overhead skylight crevasse shafts penetrating the compressed ice ceiling
    float skyCrevasse = smoothstep(1.2, 6.8, p.y) * (0.38 + 0.62 * sin(p.z * 0.19 + 0.8) * sin(p.z * 0.19 + 0.8));
    float distGlow = exp(-max(0.0, (p.z + 36.0) * 0.095));

    vec3 skylightCol = vec3(0.17, 0.35, 0.58) * (0.30 + skyCrevasse * 0.72 + distGlow * 0.64);
    // Deep compressed Cherenkov-sapphire mass + luminous thin-ice Beer-Lambert transmission
    vec3 iceBody = skylightCol * iceTrans * (0.18 + 0.82 * ao)
                 + vec3(0.008, 0.062, 0.215) * deepScatter * (0.28 + 0.72 * ao);

    // Translucent pale-cyan rim glow along thin concave scallop ridge crests & icicle tips
    iceBody += vec3(0.065, 0.25, 0.42) * iceTrans * ridgeThin * 0.30 * ao;
    iceBody += vec3(0.11, 0.38, 0.60) * iceTrans * stalBlend * stalTipGrad * 0.34;

    // Internal frozen air-bubble veins & crystalline micro-fractures
    float fracture = smoothstep(0.73, 0.92, fbm3(p * 3.4 + vec3(0.0, p.z * 0.3, 0.0)));
    iceBody += vec3(0.12, 0.38, 0.62) * iceTrans * fracture * 0.24;

    // Blend dark volcanic basaltic ash ribbons into compressed ice (authentic tonal contrast!)
    vec3 ashCol = vec3(0.0025, 0.0045, 0.0085) * (0.35 + 0.65 * ao);
    iceBody = mix(iceBody, ashCol, ashMask * 0.88);

    // 4. Wet Ice Dielectric Fresnel (F0 = 0.018) & crisp GGX specular glints (roughness 0.07..0.20)
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.018 + 0.982 * pow(1.0 - ndv, 4.8);
    float wetRough = mix(0.072, 0.22, ashMask * 0.72 + (1.0 - ao) * 0.28);

    vec3 keySkyDir = safeNorm(vec3(-0.24, 0.86, 0.45));
    vec3 backCrevDir = safeNorm(vec3(0.14, 0.48, -0.86));
    float specSky = ggxSpec(N, V, keySkyDir, wetRough) * (0.14 + 0.28 * skyCrevasse);
    float specBack = ggxSpec(N, V, backCrevDir, wetRough * 1.15) * (0.18 + 0.36 * distGlow);

    vec3 col = iceBody;
    col += vec3(0.42, 0.72, 0.98) * (specSky + specBack) * (1.0 - ashMask * 0.72);
    col += vec3(0.07, 0.26, 0.48) * fresnel * (0.35 + 0.45 * iceTrans.b) * (1.0 - ashMask * 0.62);

    // 5. Real colored bounce light cast onto surrounding scalloped ice & stalactites from the 40 rising columns!
    vec3 colBounce = computeColumnBounceLight(p, N, V, wetRough);
    col += colBounce * mix(iceTrans * 0.72 + vec3(0.18), vec3(0.05), ashMask * 0.78);

    // 6. Atmospheric deep glacial sapphire mist dissolving smoothly into backlit sanctuary depth
    vec3 mistCol = mix(vec3(0.004, 0.020, 0.056), vec3(0.022, 0.112, 0.238), distGlow * 0.75);
    if (uTintStrength > 0.001) {
      mistCol = mix(mistCol, mistCol * (0.65 + uTintColor * 0.65), uTintStrength * 0.35);
    }
    float fogF = 1.0 - exp(-tDist * 0.028);
    col = mix(col, mistCol, clamp(fogF, 0.0, 0.86));
    return col;
  }

  // ============================================================================
  // VOLUMETRIC RAY-INTEGRATION OF THE 40 RISING HARMONIC SPECTRUM COLUMNS
  // Substantial faceted ice-crystal prisms + razor-crisp diamond chevron caps!
  // ============================================================================
  vec3 integrateSpectrumColumns(vec3 ro, vec3 rd, float maxDist) {
    vec3 accum = vec3(0.0);

    for (int i = 0; i < 20; i++) {
      float fi = float(i);
      float cz = COL_START_Z - fi * COL_STEP_Z;
      float invZ = abs(rd.z) > 1e-4 ? (1.0 / rd.z) : 1e4;
      float tPlane = (cz - ro.z) * invZ;
      if (tPlane < 0.2 || tPlane > maxDist + 1.0) continue;

      float cx = tunnelCenterX(cz);
      vec3 bData = sampleBandData(fi);
      float hNorm = bData.x;
      float pNorm = bData.y;
      // Dramatic height range: serene low 0.35-0.80m when silent -> soaring 1.2-4.6m on Demo Tone!
      float colH = 0.28 + pow(hNorm, 1.05) * 4.45;
      float peakY = 0.28 + pow(pNorm, 1.05) * 4.45 + 0.14;
      float bandU = fi / (COL_PAIRS - 1.0);
      float colRadX = 3.22 + sin(fi * 0.45) * 0.14;

      for (int side = -1; side <= 1; side += 2) {
        vec2 cXZ = vec2(cx + float(side) * colRadX, cz);

        // Exact 2D closest approach of ray (ro.xz + t * rd.xz) to vertical column axis cXZ
        vec2 dRo = ro.xz - cXZ;
        float rdXZ2 = dot(rd.xz, rd.xz);
        float tNear = rdXZ2 > 1e-5 ? clamp(-dot(dRo, rd.xz) / rdXZ2, 0.15, maxDist) : tPlane;
        if (tNear >= maxDist) continue;

        vec3 pHit = ro + rd * tNear;
        vec2 relXZ = pHit.xz - cXZ;
        float radialDist = length(relXZ);

        // Tight spatial reject keeps crisp dark sapphire separation between adjacent columns!
        if (radialDist > 0.78 || pHit.y < -0.10 || pHit.y > peakY + 0.45) continue;

        // Substantial faceted hexagonal crystal prism monolith (NO skinny toothpicks!)
        float ang = atan(relXZ.y, relXZ.x);
        float hexFacet = 0.88 + 0.12 * cos(ang * 6.0 + fi * 0.65);
        float coreRad = (0.165 + 0.032 * hNorm) * hexFacet;

        float yFrac = clamp(pHit.y / max(0.25, colH), 0.0, 1.0);
        // Clean architectural obelisk taper (wide solid crystal base -> crisp faceted pyramid crown)
        float taper = mix(1.0, 0.58, pow(yFrac, 2.4));
        float rEff = radialDist / max(0.02, coreRad * taper);

        // Sharp-edged architectural crystal bar profile (high-order super-gaussian edge!)
        float verticalMask = smoothstep(-0.04, 0.06, pHit.y) * smoothstep(colH + 0.05, colH - 0.07, pHit.y);
        float crystalBody = exp(-pow(rEff, 3.2) * 1.45) * verticalMask;
        // Crystalline faceted Fresnel rim bevel catching light along outer edges of the prism
        float edgeBevel = exp(-pow((rEff - 0.82) * 4.5, 2.0)) * verticalMask;
        float innerCore = exp(-rEff * rEff * 5.2) * verticalMask;
        float outerHalo = exp(-radialDist * radialDist * 9.5)
                        * smoothstep(-0.06, 0.10, pHit.y)
                        * smoothstep(colH + 0.28, colH * 0.35, pHit.y);

        // Crisp ascending harmonic strata bands traveling smoothly up inside each glowing crystal bar!
        float strataWave = 0.82 + 0.18 * sin(pHit.y * 8.5 - uSimTime * (3.8 + uEnergy * 3.0) + fi * 0.9);
        float facetRibs = 0.82 + 0.28 * pow(0.5 + 0.5 * cos(ang * 6.0 + 0.35), 2.5);

        // RAZOR-CRISP FACETED CRYSTAL DIAMOND CROWN CAP (diamond L1 prism — ZERO blurry pills!)
        float dyPeak = abs(pHit.y - peakY) * 14.5;
        float dxPeak = radialDist / max(0.02, coreRad * 0.72);
        float diamondD = dxPeak * 1.15 + dyPeak;
        float peakCap = exp(-pow(diamondD, 3.2) * 1.35) * smoothstep(0.14, 0.40, pNorm);

        // Distance atmospheric attenuation matching cavern ice mist
        float depthAtt = exp(-tNear * 0.026);

        vec3 colCol = getColumnColor(bandU, yFrac);
        float energyBoost = 0.32 + hNorm * 0.78 + uEnergy * 0.22;
        vec3 shaftLight = colCol * (crystalBody * 0.72 * strataWave * facetRibs + outerHalo * 0.14) * energyBoost
                        + mix(colCol, vec3(0.95, 1.32, 1.55), 0.45) * (edgeBevel * 0.42 + innerCore * 0.28) * energyBoost;
        // Crisp jewel-like faceted diamond crown sparkle (saturated arctic-aqua, ZERO blown-out pill!)
        vec3 capLight = mix(colCol, vec3(0.92, 1.32, 1.52), 0.46) * peakCap * (0.64 + pNorm * 0.48);

        // Recessed glowing shoreline fissure ember right where each crystal bar rises from the ice
        float baseGlow = exp(-(radialDist * radialDist * 10.0 + pHit.y * pHit.y * 22.0)) * (0.24 + hNorm * 0.62);
        vec3 fissureLight = colCol * baseGlow * 0.40;

        accum += (shaftLight + capLight + fissureLight) * depthAtt;
      }
    }
    return accum;
  }

  // Gently rippled subglacial meltwater floor micro-normal (y = 0.0)
  vec3 getMeltwaterNormal(vec2 xz, float tDist) {
    float fade = exp(-tDist * 0.036);
    float t = uSimTime;
    float w1 = sin(xz.x * 2.6 + xz.y * 1.25 - t * 1.35);
    float w2 = cos(xz.x * 1.75 - xz.y * 2.95 + t * 1.05);
    float w3 = sin(xz.x * 5.4 + xz.y * 4.6 - t * 2.15) * 0.38;
    float amp = (0.011 + uBass * 0.009 + uEnergy * 0.005) * fade;
    vec3 n = vec3(
      (w1 * 0.55 + w2 * 0.35 + w3) * amp,
      1.0,
      (w2 * 0.55 - w1 * 0.35 + w3) * amp
    );
    return safeNorm(n);
  }

  // Raymarch helper for both primary and meltwater-reflected rays (3-step bisection + grazing-hit guard!)
  bool traceCavern(vec3 ro, vec3 rd, float tStart, float tMax, int maxSteps, float pixelRad, out float outT, out float outMat) {
    float t = tStart;
    float tPrev = tStart;
    float bestD = 1e5;
    float bestT = tMax;
    float bestMat = 0.0;
    outMat = 0.0;

    for (int i = 0; i < 120; i++) {
      if (i >= maxSteps) break;
      vec3 p = ro + rd * t;
      vec2 res = mapCavern(p);
      if (res.x < bestD) {
        bestD = res.x;
        bestT = t;
        bestMat = res.y;
      }
      float eps = max(0.0026, t * pixelRad * 0.45);
      if (res.x < eps) {
        float lo = tPrev;
        float hi = t;
        outMat = res.y;
        for (int b = 0; b < 3; b++) {
          float mid = 0.5 * (lo + hi);
          vec2 rm = mapCavern(ro + rd * mid);
          if (rm.x < eps) {
            hi = mid;
            outMat = rm.y;
          } else {
            lo = mid;
          }
        }
        outT = hi;
        return true;
      }
      tPrev = t;
      t += max(res.x, eps * 0.65);
      if (t > tMax) break;
    }

    // Grazing-angle safety snap eliminates dark cutout seams along distant stalactites & shoreline banks!
    if (bestD < 0.085 && bestT < tMax - 0.15) {
      outT = bestT;
      outMat = bestMat;
      return true;
    }
    outT = tMax;
    return false;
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

    // 1. Intersect primary ray with glassy subglacial meltwater plane (y = 0.0)
    float tWater = (rd.y < -1e-4 && ro.y > 0.0) ? (-ro.y / rd.y) : 1e5;
    float maxSolidT = min(44.0, tWater > 0.05 ? tWater + 0.01 : 44.0);

    // 2. Raymarch primary ray into vaulted blue-ice cavern + smin-anchored stalactites
    float tHit;
    float matHit;
    bool hitIce = traceCavern(ro, rd, 0.15, maxSolidT, int(uPrimarySteps), pixelRad, tHit, matHit);

    // Smooth atmospheric sanctuary depth fallback matching far mist color
    vec3 farMistCol = vec3(0.018, 0.095, 0.215);
    vec3 col = farMistCol;
    float finalDist = maxSolidT;

    bool hitWater = (!hitIce && tWater > 0.05 && tWater < 44.0);

    if (hitWater) {
      // ========================================================================
      // OBSIDIAN-SAPPHIRE SUBGLACIAL MELTWATER FLOOR WITH TRUE RAYTRACED REFLECTION!
      // ========================================================================
      finalDist = tWater;
      vec3 wp = ro + rd * tWater;
      vec3 Nw = getMeltwaterNormal(wp.xz, tWater);
      vec3 V = -rd;
      vec3 reflDir = reflect(rd, Nw);
      if (reflDir.y < 0.015) reflDir.y = abs(reflDir.y) + 0.015;
      reflDir = safeNorm(reflDir);

      // Trace secondary reflected ray straight back into the vaulted blue-ice arch & stalactites!
      float tRefl;
      float matRefl;
      bool hitRefl = traceCavern(wp + vec3(0.0, 0.025, 0.0), reflDir, 0.08, 38.0, int(uReflectSteps), pixelRad * 1.45, tRefl, matRefl);
      vec3 reflCol = farMistCol;
      if (hitRefl) {
        vec3 rp = wp + reflDir * tRefl;
        vec3 rN = calcIceNormal(rp, tRefl, pixelRad * 1.45);
        reflCol = shadeIceSurface(rp, rN, -reflDir, tRefl, matRefl, pixelRad * 1.45);
      }

      // Add live reflected volumetric harmonic spectrum columns directly into the meltwater mirror!
      vec3 reflColsLight = integrateSpectrumColumns(wp + vec3(0.0, 0.02, 0.0), reflDir, hitRefl ? tRefl : 38.0);
      reflCol += reflColsLight * 0.88;

      // Deep dark glacial meltwater absorption + crisp physical Fresnel mirror reflectivity
      float ndvW = clamp(dot(Nw, V), 0.0, 1.0);
      float fresW = 0.025 + 0.975 * pow(1.0 - ndvW, 3.8);
      vec3 waterBed = vec3(0.002, 0.009, 0.024) * (0.72 + 0.28 * n3(vec3(wp.xz * 0.85, 0.5)));
      float cxW = tunnelCenterX(wp.z);
      float shoreBand = smoothstep(1.85, 2.85, abs(wp.x - cxW));
      waterBed += vec3(0.006, 0.026, 0.064) * shoreBand;

      col = mix(waterBed, reflCol, clamp(0.26 + fresW * 0.68, 0.0, 0.93));

      // Subtle mist attenuation across far meltwater channel
      float fogW = 1.0 - exp(-tWater * 0.025);
      col = mix(col, farMistCol * 0.72, clamp(fogW, 0.0, 0.82));
    } else if (hitIce) {
      finalDist = tHit;
      vec3 p = ro + rd * tHit;
      vec3 Ngeom = calcIceNormal(p, tHit, pixelRad);
      col = shadeIceSurface(p, Ngeom, -rd, tHit, matHit, pixelRad);
    }

    // 3. Integrate the 40 Rising Volumetric Harmonic Spectrum Columns in front of solid ice/water!
    vec3 volColumns = integrateSpectrumColumns(ro, rd, finalDist);
    col += volColumns;

    // 4. Diagonal backlit glacial crevasse skylight shafts descending into far ice sanctuary
    vec3 farP = ro + rd * min(finalDist * 0.78, 28.0);
    float farCx = tunnelCenterX(farP.z);
    float diagBeam = exp(-pow(((farP.x - farCx) - (farP.y - 2.2) * 0.32) * 0.42, 2.0));
    float shaft = diagBeam * smoothstep(0.0, 5.4, farP.y) * smoothstep(-10.0, -28.0, farP.z);
    col += vec3(0.032, 0.135, 0.255) * shaft * (0.55 + uEnergy * 0.30);

    // Delicate subglacial ice-crystal motes suspended in the cold cavern air
    vec3 dustP = (ro + rd * min(finalDist * 0.55, 11.5)) * 2.9 + vec3(0.0, -uSimTime * 0.08, 0.0);
    float dust = pow(max(0.0, n3(dustP) * n3(dustP * 2.4 + 3.7)), 14.0);
    col += vec3(0.22, 0.58, 0.88) * dust * (0.35 + uEnergy * 0.35);

    // Hard NaN/Inf guard
    col = max(col, vec3(0.0));
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    outColor = vec4(col, 1.0);
  }
`;

// ============================================================================
// MAIN SCENE BUILDER: ZERO-POLYGON RAYMARCHED SUBGLACIAL BLUE-ICE CAVERN
// ============================================================================
export function buildSubglacialCavernScene(scene, library, options = {}) {
  const { qualityTier = 0, isSoftwareGl = false } = options || {};
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  scene.background = new THREE.Color(0x020a18);
  scene.fog = null;

  const noiseTex = track(createIceNoiseLUT(256));

  // 64x1 RGBA DataTexture streaming the 20 ballistically damped harmonic band pairs (40 columns) to GLSL
  const bandDataBytes = new Uint8Array(64 * 4);
  for (let i = 0; i < 64; i++) {
    bandDataBytes[i * 4] = 36;
    bandDataBytes[i * 4 + 1] = 42;
    bandDataBytes[i * 4 + 2] = 0;
    bandDataBytes[i * 4 + 3] = 255;
  }
  const bandTex = track(new THREE.DataTexture(bandDataBytes, 64, 1, THREE.RGBAFormat));
  bandTex.wrapS = THREE.ClampToEdgeWrapping;
  bandTex.wrapT = THREE.ClampToEdgeWrapping;
  bandTex.magFilter = THREE.LinearFilter;
  bandTex.minFilter = THREE.LinearFilter;
  bandTex.generateMipmaps = false;
  bandTex.needsUpdate = true;

  // Fallback 1x1 black spectrum texture if engine audioTextures not yet attached
  const fallbackSpecTex = track(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat));
  fallbackSpecTex.needsUpdate = true;

  const smoothBuf = new Float32Array(SUBGLACIAL_BAND_COUNT);
  const peakBuf = new Float32Array(SUBGLACIAL_BAND_COUNT);
  smoothBuf.fill(0.14);
  peakBuf.fill(0.16);

  let activeBudget = getSubglacialRaymarchBudget(qualityTier, isSoftwareGl);
  let lastResolutionW = 1600;
  let lastResolutionH = 1200;
  let lastBandStats = { meanHeight: 0.14, maxHeight: 0.18, maxDelta: 0.0 };

  // Single Zero-Polygon Fullscreen Triangle (1 Draw Call!)
  const triGeo = track(new THREE.BufferGeometry());
  triGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
  );

  const uniforms = {
    uNoiseTex: { value: noiseTex },
    uBandTex: { value: bandTex },
    uAudioSpectrumTex: { value: options.audioTextures?.spectrumTex || fallbackSpecTex },
    uSpectrumHead: { value: 0.0 },

    uResolution: { value: new THREE.Vector2(1600, 1200) },
    uTime: { value: 2.6 },
    uSimTime: { value: 2.6 },
    uEnergy: { value: 0.0 },
    uBass: { value: 0.0 },
    uMid: { value: 0.0 },
    uHigh: { value: 0.0 },
    uIncand: { value: 0.25 },
    uStageRig: { value: 0.0 },

    uCamPos: { value: new THREE.Vector3(0.0, 1.85, 3.0) },
    uCamTarget: { value: new THREE.Vector3(0.0, 1.80, -15.5) },
    uTanHalfFov: { value: Math.tan((45 * Math.PI) / 360) },

    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },

    uPrimarySteps: { value: activeBudget.primarySteps },
    uReflectSteps: { value: activeBudget.reflectSteps },
    uVolSteps: { value: activeBudget.volSteps },
  };

  const mat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    vertexShader: SUBGLACIAL_VERT,
    fragmentShader: SUBGLACIAL_FRAG,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  }));

  const mesh = new THREE.Mesh(triGeo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 0;
  scene.add(mesh);

  const _lookTarget = new THREE.Vector3();

  const uploadBandTex = (energyVal) => {
    const surgeByte = Math.round(clampVal(energyVal, 0, 1) * 255);
    for (let i = 0; i < SUBGLACIAL_BAND_COUNT; i++) {
      const o = i * 4;
      bandDataBytes[o] = Math.round(clampVal(smoothBuf[i], 0, 1) * 255);
      bandDataBytes[o + 1] = Math.round(clampVal(peakBuf[i], 0, 1) * 255);
      bandDataBytes[o + 2] = surgeByte;
      bandDataBytes[o + 3] = 255;
    }
    bandTex.needsUpdate = true;
  };

  return {
    scaleTier: SCALE_TIERS.TIER_2_FLUID,
    vFovDeg: 46,
    initialTime: 2.6,
    exposure: 0.96,
    chromatic: 0.0007,
    vignette: 0.26,
    grain: 0.011,
    anamorphic: 0.10,
    anamorphicTint: 0x52dcff,
    bloom: { threshold: 1.48, strength: 0.24, radius: 0.28 },
    cameraConfig: {
      baseDist: 14.0,
      heroHalfWidth: 9.5,
      margin: 1.08,
      minFactor: 0.90,
      maxFactor: 1.30,
    },
    getSceneMetrics() {
      return {
        pipeline: 'zero-polygon-glsl3-raymarch',
        polygonMeshes: 0,
        spectrumColumns: SUBGLACIAL_BAND_COUNT * 2,
        meanColumnHeight: Number(lastBandStats.meanHeight.toFixed(4)),
        maxColumnHeight: Number(lastBandStats.maxHeight.toFixed(4)),
        maxBandDelta: Number(lastBandStats.maxDelta.toFixed(4)),
        primarySteps: activeBudget.primarySteps,
        reflectSteps: activeBudget.reflectSteps,
        volSteps: activeBudget.volSteps,
        sssProbes: activeBudget.sssProbes,
        resolution: [lastResolutionW, lastResolutionH],
      };
    },
    warmup(_rendererRef, steps = 24, audioData = null, opts = {}) {
      const inferredEnergy = audioData ? clampVal(audioData.energy ?? audioData.rms ?? 0, 0, 1.2) : 0;
      const bState = opts.ballistics || {
        energy: inferredEnergy,
        bass: audioData ? clampVal(audioData.bass ?? inferredEnergy, 0, 1.2) : 0,
        mid: audioData ? clampVal(audioData.mid ?? inferredEnergy, 0, 1.2) : 0,
        high: audioData ? clampVal(audioData.high ?? inferredEnergy, 0, 1.2) : 0,
        idleBlend: inferredEnergy < 0.04 ? 1.0 : 0.0,
        simTime: 2.6,
      };
      const count = Math.max(4, Math.min(48, Math.round(steps)));
      for (let s = 0; s < count; s++) {
        lastBandStats = updateSubglacialSpectrumBands({
          smoothBuf,
          peakBuf,
          audioData,
          ballistics: bState,
          dt: 1 / 48,
          simTime: (bState.simTime || 2.6) + s * (1 / 48),
        });
      }
      uploadBandTex(bState.energy || 0);
    },
    update({
      ballistics: b,
      camera,
      yaw = 0,
      pitch = 0,
      aspect = 16 / 9,
      dt = 1 / 60,
      stageRig = 0,
      audioData = null,
      audioTextures = null,
      qualityTier: qTier = 0,
      colorTintHex = null,
      colorTintStrength = 0,
      resolutionWidth = 1600,
      resolutionHeight = 1200,
    }) {
      const t = b.simTime;
      lastResolutionW = Math.max(1, Math.round(resolutionWidth || 1600));
      lastResolutionH = Math.max(1, Math.round(resolutionHeight || 1200));

      activeBudget = getSubglacialRaymarchBudget(qTier, isSoftwareGl);
      uniforms.uPrimarySteps.value = activeBudget.primarySteps;
      uniforms.uReflectSteps.value = activeBudget.reflectSteps;
      uniforms.uVolSteps.value = activeBudget.volSteps;
      uniforms.uResolution.value.set(lastResolutionW, lastResolutionH);

      if (audioTextures?.spectrumTex) {
        uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
      }

      // Smoothly update 20 stereo pairs (40 columns) via ballistic peak-hold engine
      lastBandStats = updateSubglacialSpectrumBands({
        smoothBuf,
        peakBuf,
        audioData,
        ballistics: b,
        dt,
        simTime: t,
      });
      uploadBandTex(b.energy || 0);

      uniforms.uTime.value = b.time;
      uniforms.uSimTime.value = t;
      uniforms.uEnergy.value = b.energy;
      uniforms.uBass.value = b.bass;
      uniforms.uMid.value = b.mid;
      uniforms.uHigh.value = b.high;
      uniforms.uIncand.value = b.incandescence;
      uniforms.uStageRig.value = Number(stageRig) || 0;

      // Top-Bar Color Tray tinting
      if (colorTintHex && colorTintStrength > 0.001) {
        uniforms.uTintColor.value.set(colorTintHex);
        uniforms.uTintStrength.value = clampVal(colorTintStrength, 0, 1);
      } else {
        uniforms.uTintColor.value.setRGB(1, 1, 1);
        uniforms.uTintStrength.value = 0.0;
      }

      // Aspect-calibrated 4:3 -> 32:9 camera glide + gentle pointer parallax
      const camFrame = computeSubglacialCamera(aspect);
      if (Math.abs(camera.fov - camFrame.vFovDeg) > 0.05) {
        camera.fov = camFrame.vFovDeg;
        camera.updateProjectionMatrix();
      }

      const camZ = camFrame.posZ + Math.sin(b.slowTime * 0.14) * 0.48;
      const baseCx = getSubglacialTunnelCenterX(camZ);
      const camX = baseCx + Math.sin(b.slowTime * 0.18) * 0.55 + yaw * 2.2;
      const camY = Math.max(0.65, camFrame.posY + Math.cos(b.slowTime * 0.16) * 0.14 + pitch * 1.15);

      const lookCx = getSubglacialTunnelCenterX(camFrame.lookZ);
      camera.position.set(camX, camY, camZ);
      _lookTarget.set(lookCx + yaw * 1.6, camFrame.lookY + pitch * 0.9, camFrame.lookZ);
      camera.lookAt(_lookTarget);

      uniforms.uCamPos.value.copy(camera.position);
      uniforms.uCamTarget.value.copy(_lookTarget);
      uniforms.uTanHalfFov.value = Math.tan((camera.fov * Math.PI) / 360);

      return null;
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}
