// ============================================================================
//  SONORA — NEON RAIN MEGASTRUCTURE (CINEMA 3D HDR REBUILD)
// ============================================================================
//  Blade Runner 2049 / Ghost in the Shell brutalist cyber-arcology canyon:
//  - Genuine real-time 64-band GPU LED Spectrum Equalizer Billboards with
//    ballistic peak-hold caps, micro-segmented LED bricks, glass raindrop
//    streaks, frequency-axis ticks, and 3D dark-steel truss mounting hardware
//  - Multi-tier brutalist arcology towers (stepped setbacks, deep vertical
//    buttresses, recessed mechanical floors, cantilevered balconies, exterior
//    X-bracing, rooftop spires/antennas, HVAC ducts) batched under < 45 draw calls
//  - True tangent-space ray-box parallax interior-mapped office/server windows
//    with board-formed concrete PBR relief and local neon spill lighting
//  - Real half-res mirrored-camera planar wet-asphalt reflections with puddle
//    roughness masks, cracked lane markings, and animated concentric rain ripples
//  - 3 depth-stratified GPU instanced volumetric rain layers (far drizzle,
//    midground neon-lit specular rain needles, foreground bokeh streaks),
//    curb-vent rising steam plumes, aerial traffic trails, and sweeping
//    volumetric searchlight cones receding into an open atmospheric skyline
// ============================================================================

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { createAtmosphereSky } from './atmosphere-sky.js';
import {
  REFLECTION_EXCLUDE_LAYER,
  createPlanarReflection,
} from './planar-reflection.js';
import { createVolumetricStrataLayer } from './volumetric-strata.js';

export const NEON_RAIN_BAND_COUNT = 64;

function createSeededRng(seed = 2049) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ============================================================================
//  1. PURE 64-BAND BALLISTIC SPECTRUM & PEAK-HOLD DSP ANALYZER (UNIT-TESTABLE)
// ============================================================================
export class NeonRainEqAnalyzer {
  constructor(bandCount = NEON_RAIN_BAND_COUNT) {
    this.bandCount = bandCount;
    this.levels = new Float32Array(bandCount);
    this.peaks = new Float32Array(bandCount);
    this.peakHang = new Float32Array(bandCount);
    this.peakVel = new Float32Array(bandCount);
    this.transients = new Float32Array(bandCount);
    this.averages = new Float32Array(bandCount);
    // 64x2 RGBA DataTexture backing buffer (Row 0 = live bands, Row 1 = smoothed ambient)
    this.texData = new Uint8Array(bandCount * 2 * 4);
    this.meanEnergy = 0;
    this.bassEnergy = 0;
    this.midEnergy = 0;
    this.highEnergy = 0;
  }

  /**
   * Advances 64-band smoothed levels, ballistic peak-hold caps, and transient impulses.
   * Zero heap allocations per frame.
   */
  update(audioData, ballistics, dt = 0.01667) {
    const safeDt = Math.max(0.001, Math.min(0.1, Number(dt) || 0.01667));
    const n = this.bandCount;
    const spec = audioData?.specSmooth;
    const freqMain = audioData?.freqMain;
    const bands = audioData?.bands;
    const specLen = (spec && spec.length >= 16)
      ? spec.length
      : (freqMain && freqMain.length >= 16 ? freqMain.length : 0);
    const bandsLen = (bands && bands.length >= 8) ? bands.length : 0;

    const t = ballistics?.time ?? 0;
    const idleBlend = Math.max(0, Math.min(1, ballistics?.idleBlend ?? 0));
    const rawEnergy = Math.max(
      Number(audioData?.energy) || 0,
      (ballistics?.bass || 0) * 0.5 + (ballistics?.mid || 0) * 0.35 + (ballistics?.high || 0) * 0.25
    );
    const hasLiveSpectrum = specLen > 0 || bandsLen > 0;
    // Detect explicit silence (e.g. energy: 0 test frame with empty/zero bins)
    let rawSpecSum = 0;
    if (specLen > 0) {
      for (let k = 0; k < 16; k++) {
        const idx = Math.min(specLen - 1, Math.floor((k / 16) * specLen * 0.5));
        rawSpecSum += spec ? (spec[idx] || 0) : ((freqMain[idx] || 0) / 255);
      }
    } else if (bandsLen > 0) {
      for (let k = 0; k < Math.min(16, bandsLen); k++) {
        rawSpecSum += bands[k] || 0;
      }
    }
    const isSilentInput = rawSpecSum < 0.002 && (Number(audioData?.energy) || 0) < 0.005;

    const attackAlpha = 1 - Math.exp(-safeDt * 28.0);
    const decayAlpha = 1 - Math.exp(-safeDt * 5.4);
    const avgAlpha = 1 - Math.exp(-safeDt * 2.2);
    const transDecay = Math.exp(-safeDt * 12.0);
    const hangDuration = 0.24;
    const peakGravity = 1.75;

    let sumAll = 0;
    let sumBass = 0;
    let sumMid = 0;
    let sumHigh = 0;

    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      let raw = 0;

      if (hasLiveSpectrum && !isSilentInput) {
        if (specLen > 0) {
          // Logarithmic 20Hz..18kHz frequency bin span with perceptual treble tilt
          const binStart = Math.floor(Math.pow(u, 1.62) * (specLen * 0.70));
          const binEnd = Math.max(
            binStart + 1,
            Math.floor(Math.pow(Math.min(1, (i + 1) / n), 1.62) * (specLen * 0.70))
          );
          let peakBin = 0;
          let accBin = 0;
          let cnt = 0;
          const clampedEnd = Math.min(specLen, binEnd);
          for (let b = binStart; b < clampedEnd; b++) {
            const v = spec ? (spec[b] || 0) : ((freqMain[b] || 0) / 255);
            if (v > peakBin) peakBin = v;
            accBin += v;
            cnt++;
          }
          const avgBin = cnt > 0 ? accBin / cnt : 0;
          raw = peakBin * 0.62 + avgBin * 0.38;
          // Perceptual spectral tilt (+3.5 dB/oct lift so highs dance crisply alongside bass)
          raw *= 0.88 + Math.pow(u, 0.75) * 0.62;
        } else {
          const bPos = u * (bandsLen - 1);
          const b0 = Math.floor(bPos);
          const b1 = Math.min(bandsLen - 1, b0 + 1);
          const frac = bPos - b0;
          raw = (bands[b0] || 0) * (1 - frac) + (bands[b1] || 0) * frac;
          raw *= 0.92 + Math.pow(u, 0.7) * 0.38;
        }
      }

      // Subtle living architectural pulse at idle (never freezes dead, drops gracefully on quiet frames)
      const livingIdle = isSilentInput
        ? (0.045 + 0.035 * Math.sin(u * 10.5 + t * 1.15) * Math.sin(u * 5.2 - t * 0.7))
        : idleBlend * (
          0.075
          + 0.14 * Math.exp(-Math.pow((u - 0.16) / 0.11, 2)) * (0.55 + 0.45 * Math.sin(t * 2.1 + u * 6.0))
          + 0.11 * Math.exp(-Math.pow((u - 0.48) / 0.14, 2)) * (0.5 + 0.5 * Math.cos(t * 1.7 - u * 9.0))
          + 0.08 * Math.exp(-Math.pow((u - 0.78) / 0.12, 2)) * (0.5 + 0.5 * Math.sin(t * 2.9 + u * 13.0))
        );

      const target = Math.max(0.02, Math.min(1.0, raw * (1.0 - idleBlend * 0.65) + livingIdle));

      const prev = this.levels[i];
      const next = target > prev
        ? prev + (target - prev) * attackAlpha
        : prev + (target - prev) * decayAlpha;
      this.levels[i] = next;

      // Transient flash impulse on rising edge
      const rise = Math.max(0, target - prev);
      this.transients[i] = Math.min(1.0, Math.max(this.transients[i] * transDecay, rise * 3.4));

      // Slow ambient average envelope
      this.averages[i] += (next - this.averages[i]) * avgAlpha;

      // Ballistic peak-hold cap: instant snap up, brief hang, then gravity drop
      if (next >= this.peaks[i]) {
        this.peaks[i] = next;
        this.peakHang[i] = hangDuration;
        this.peakVel[i] = 0;
      } else if (this.peakHang[i] > 0) {
        this.peakHang[i] = Math.max(0, this.peakHang[i] - safeDt);
      } else {
        this.peakVel[i] += peakGravity * safeDt;
        this.peaks[i] = Math.max(next, this.peaks[i] - this.peakVel[i] * safeDt);
      }

      sumAll += next;
      if (u < 0.30) sumBass += next;
      else if (u < 0.68) sumMid += next;
      else sumHigh += next;

      // Pack into Row 0 (live) & Row 1 (ambient history)
      const o0 = i * 4;
      this.texData[o0] = Math.round(Math.max(0, Math.min(1, next)) * 255);
      this.texData[o0 + 1] = Math.round(Math.max(0, Math.min(1, this.peaks[i])) * 255);
      this.texData[o0 + 2] = Math.round(Math.max(0, Math.min(1, this.transients[i])) * 255);
      this.texData[o0 + 3] = Math.round(Math.max(0, Math.min(1, this.averages[i])) * 255);

      const o1 = (n + i) * 4;
      this.texData[o1] = Math.round(Math.max(0, Math.min(1, this.averages[i])) * 255);
      this.texData[o1 + 1] = Math.round(Math.max(0, Math.min(1, Math.max(next, this.peaks[i] * 0.92))) * 255);
      this.texData[o1 + 2] = Math.round(Math.max(0, Math.min(1, rawEnergy)) * 255);
      this.texData[o1 + 3] = 255;
    }

    this.meanEnergy = sumAll / n;
    this.bassEnergy = sumBass / Math.max(1, Math.floor(n * 0.30));
    this.midEnergy = sumMid / Math.max(1, Math.floor(n * 0.38));
    this.highEnergy = sumHigh / Math.max(1, Math.ceil(n * 0.32));
  }
}

// ============================================================================
//  2. PROCEDURAL HI-DPI FREQUENCY SCALE RETICLE TEXTURE (SKYBRIDGE EQ HUD)
// ============================================================================
function createFrequencyScaleTexture() {
  if (typeof document === 'undefined') {
    const fallback = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
    fallback.needsUpdate = true;
    return fallback;
  }
  const w = 1024;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Subtle top technical hairline rule
  ctx.strokeStyle = 'rgba(170, 224, 255, 0.38)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(16, 20);
  ctx.lineTo(w - 16, 20);
  ctx.stroke();

  // Minor sub-band tick marks
  ctx.strokeStyle = 'rgba(140, 210, 255, 0.34)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 48; i++) {
    const x = 24 + (i / 48) * (w - 48);
    const major = i % 6 === 0;
    ctx.beginPath();
    ctx.moveTo(x, 20);
    ctx.lineTo(x, major ? 44 : 33);
    ctx.stroke();
  }

  // Crisp architectural frequency band labels
  const labels = [
    { u: 0.04, text: '32Hz' },
    { u: 0.16, text: '60Hz' },
    { u: 0.31, text: '250Hz' },
    { u: 0.50, text: '1kHz' },
    { u: 0.70, text: '4kHz' },
    { u: 0.88, text: '16kHz' },
  ];
  ctx.font = '600 26px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const lbl of labels) {
    const x = 24 + lbl.u * (w - 48);
    ctx.fillStyle = 'rgba(215, 240, 255, 0.92)';
    ctx.fillText(lbl.text, x, 54);
  }

  // Corner spec telemetry tag (architectural industrial feel)
  ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255, 165, 92, 0.78)';
  ctx.fillText('SONORA RTA-64 // SECTOR 09', 24, 92);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(110, 232, 255, 0.78)';
  ctx.fillText('PEAK HOLD · dBFS', w - 24, 92);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
//  3. GLSL SHADERS (PARALLAX ARCOLOGY, DIEGETIC LED EQ, WET ASPHALT, RAIN)
// ============================================================================

// A. Multi-Tier Brutalist Arcology Facade with True Ray-Box Parallax Interior Mapping
const ARCOLOGY_FACADE_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;
  varying vec3 vTint;

  void main() {
    vUv = uv;
    #ifdef USE_INSTANCING_COLOR
      vTint = instanceColor;
    #else
      vTint = vec3(1.0);
    #endif
    #ifdef USE_INSTANCING
      vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
      mat3 nMat = mat3(modelMatrix) * mat3(instanceMatrix);
    #else
      vec4 wp = modelMatrix * vec4(position, 1.0);
      mat3 nMat = mat3(modelMatrix);
    #endif
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(nMat * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ARCOLOGY_FACADE_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D tConcreteAlbedo;
  uniform sampler2D tConcreteNormal;
  uniform sampler2D tConcreteRough;
  uniform float uTime;
  uniform float uAudioBass;
  uniform float uAudioHigh;
  uniform float uRimBoost;
  uniform vec3 uWarmAccent;
  uniform vec3 uCoolAccent;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;
  varying vec3 vTint;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.57);
    return fract(p.x * p.y);
  }

  vec3 hash32(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xxy + p3.yzz) * p3.zyx);
  }

  // True tangent-space ray-box interior room parallax mapping (ZERO flat checkerboard!)
  vec3 evalParallaxRoom(vec2 roomUv, vec2 cellId, vec3 viewT, float distFade) {
    vec3 rnd = hash32(cellId);
    // Floor occupancy clustering so dark mechanical & unoccupied floors read organically
    float floorCluster = hash21(vec2(cellId.y * 0.5, floor(cellId.x * 0.25)));
    float occupied = step(0.46, floorCluster) * step(0.36, rnd.x);

    // Ray-box intersection inside unit room [-0.5..0.5] with depth 0.85
    vec2 p = roomUv - 0.5;
    float depth = 0.72 + rnd.y * 0.45;
    vec3 rd = normalize(vec3(viewT.x, viewT.y, -max(abs(viewT.z), 0.18)));

    // Intersect back wall, ceiling/floor, and left/right partition walls
    float tBack = depth / max(0.05, -rd.z);
    float tX = ((rd.x > 0.0 ? 0.5 : -0.5) - p.x) / (abs(rd.x) > 0.001 ? rd.x : 0.001);
    float tY = ((rd.y > 0.0 ? 0.5 : -0.5) - p.y) / (abs(rd.y) > 0.001 ? rd.y : 0.001);
    float tHit = min(tBack, min(max(tX, 0.0), max(tY, 0.0)));
    vec3 hitPos = vec3(p, 0.0) + rd * tHit;

    // Determine which interior surface was hit
    bool hitBack = (tBack <= tX && tBack <= tY);
    bool hitFloorCeil = (!hitBack && tY <= tX);
    float depthShade = exp(-tHit * 0.95);

    // Unlit dark architectural glass room silhouette (still shows subtle interior depth & blinds)
    vec3 darkInterior = vec3(0.012, 0.018, 0.028) * (0.6 + 0.4 * depthShade);
    if (occupied < 0.5) {
      return darkInterior;
    }

    // Varied room archetypes: warm tungsten office, cool cyan server rack, amber industrial bay
    float isServer = step(0.76, rnd.z);
    float isAmber = step(0.58, rnd.z) * (1.0 - isServer);
    vec3 warmOffice = mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.84, 0.62), rnd.y);
    vec3 serverCol = mix(uCoolAccent, vec3(0.35, 0.88, 1.0), 0.5);
    vec3 amberBay = mix(uWarmAccent, vec3(1.0, 0.48, 0.18), 0.5);
    vec3 roomTint = mix(warmOffice, amberBay, isAmber);
    roomTint = mix(roomTint, serverCol, isServer);

    float lum = 0.0;
    if (hitFloorCeil) {
      // Overhead linear fluorescent ceiling strips vs dark floor bounce
      if (hitPos.y > 0.0) {
        float strip = (1.0 - smoothstep(0.10, 0.28, abs(hitPos.x))) * (1.0 - smoothstep(0.15, 0.45, abs(fract(hitPos.z * 2.2) - 0.5)));
        lum = 0.35 + strip * 1.45;
      } else {
        lum = 0.22 * depthShade;
      }
    } else if (hitBack) {
      // Back wall: desk/cabinet silhouettes or vertical server rack blink columns
      float deskSil = smoothstep(-0.18, -0.05, hitPos.y);
      float blinds = 0.82 + 0.18 * sin(roomUv.y * 26.0);
      if (isServer > 0.5) {
        float rackCols = step(0.18, fract(hitPos.x * 5.0 + 0.5));
        float rackLed = step(0.65, hash21(floor(vec2(hitPos.x * 10.0, hitPos.y * 14.0)) + floor(uTime * 1.6 + rnd.x * 9.0)));
        lum = (0.30 + rackCols * 0.38 + rackLed * 1.25) * depthShade;
      } else {
        lum = (0.28 + 0.62 * deskSil) * depthShade * blinds;
      }
    } else {
      // Interior side partition walls catch warm/cool bounced light
      lum = (0.34 + 0.26 * (hitPos.y + 0.5)) * depthShade;
    }

    // Subtle Venetian blinds / window mullion framing
    float mullion = smoothstep(0.04, 0.08, roomUv.x) * smoothstep(0.04, 0.08, 1.0 - roomUv.x)
                  * smoothstep(0.06, 0.11, roomUv.y) * smoothstep(0.06, 0.11, 1.0 - roomUv.y);
    float intensity = (0.45 + 0.65 * rnd.y) * (0.85 + uAudioBass * 0.18);
    return mix(darkInterior, roomTint * lum * intensity, mullion * distFade);
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);

    // World-space architectural coordinates for consistent floor & pier proportions
    float isSide = abs(N.x) > abs(N.z) ? 1.0 : 0.0;
    float horiz = mix(vWorldPos.x, vWorldPos.z, isSide);
    float horizFace = step(0.58, abs(N.y));
    float roofMask = step(0.62, N.y);
    float soffitMask = step(0.62, -N.y);

    // Board-formed brutalist precast concrete texture & normal micro-relief
    vec2 concUv = vec2(horiz * 0.11, vWorldPos.y * 0.11);
    vec3 concAlb = texture2D(tConcreteAlbedo, concUv).rgb * vTint;
    vec3 concN = texture2D(tConcreteNormal, concUv).xyz * 2.0 - 1.0;
    float concRough = texture2D(tConcreteRough, concUv).r;

    // Vertical rain streak darkening trails down wet concrete walls
    float rainStreak = sin(horiz * 2.8 + sin(horiz * 0.9) * 1.4) * 0.5 + 0.5;
    float wetPatch = smoothstep(0.32, 0.85, rainStreak * 0.65 + (1.0 - concRough) * 0.55);
    float effectiveRough = mix(0.62, 0.20, wetPatch);

    // Architectural bay layout: realistic skyscraper floor proportions (2.2m bay x 2.75m floor)
    float bayW = 2.2;
    float floorH = 2.75;
    vec2 bayCoord = vec2(horiz / bayW, vWorldPos.y / floorH);
    vec2 bayId = floor(bayCoord);
    vec2 bayF = fract(bayCoord);

    // Heavy precast vertical concrete pilasters (every 4th bay wider mega-pier) & solid utility floors
    float isMegaPier = step(2.6, mod(abs(bayId.x), 4.0));
    float isMechFloor = step(4.5, mod(abs(bayId.y), 6.0));
    float groundPlinth = 1.0 - smoothstep(4.2, 6.2, vWorldPos.y);
    float inWindowX = step(0.20, bayF.x) * step(bayF.x, 0.80);
    float inWindowY = step(0.26, bayF.y) * step(bayF.y, 0.76);
    float windowMask = (1.0 - horizFace) * (1.0 - isMegaPier) * (1.0 - isMechFloor) * (1.0 - groundPlinth) * inWindowX * inWindowY;

    // Construct tangent basis for parallax interior room rays
    vec3 T = isSide > 0.5 ? vec3(0.0, 0.0, sign(N.x)) : vec3(sign(N.z), 0.0, 0.0);
    vec3 B = vec3(0.0, 1.0, 0.0);
    vec3 viewT = vec3(dot(V, T), dot(V, B), dot(V, N));

    // Perturb concrete normal slightly (zero perturbation on flat glass panes)
    vec3 Np = normalize(N + (T * concN.x + B * concN.y) * (0.34 * (1.0 - windowMask)));

    // Local neon billboard spill lights + cold storm sky hemisphere
    vec3 LleftEQ = vec3(-13.4, 11.4, -20.0) - vWorldPos;
    vec3 LrightEQ = vec3(13.4, 11.8, -23.5) - vWorldPos;
    vec3 LbridgeEQ = vec3(0.0, 14.5, -34.0) - vWorldPos;
    float attenL = 1.0 / (1.0 + dot(LleftEQ, LleftEQ) * 0.0018);
    float attenR = 1.0 / (1.0 + dot(LrightEQ, LrightEQ) * 0.0018);
    float attenB = 1.0 / (1.0 + dot(LbridgeEQ, LbridgeEQ) * 0.0015);

    float ndlL = max(0.0, dot(Np, normalize(LleftEQ)));
    float ndlR = max(0.0, dot(Np, normalize(LrightEQ)));
    float ndlB = max(0.0, dot(Np, normalize(LbridgeEQ)));
    float hemi = 0.5 + 0.5 * Np.y;

    // Tactile wet brutalist concrete with crisp precast spandrel ledges & form-tie grooves
    vec3 darkConcrete = concAlb * vec3(0.14, 0.17, 0.23) * mix(1.0, 0.64, wetPatch);
    float slabShadow = 1.0 - 0.42 * (1.0 - smoothstep(0.0, 0.14, abs(bayF.y - 0.12))) * (1.0 - horizFace);
    float pierRib = 1.0 + 0.24 * isMegaPier * (1.0 - smoothstep(0.15, 0.48, abs(bayF.x - 0.5)));
    darkConcrete *= slabShadow * pierRib;

    vec3 litConcrete = darkConcrete * (
      mix(vec3(0.05, 0.07, 0.12), vec3(0.24, 0.34, 0.50), hemi)
      + uWarmAccent * ndlL * attenL * (3.2 + uAudioBass * 1.4)
      + uCoolAccent * ndlR * attenR * (3.4 + uAudioHigh * 1.3)
      + mix(uWarmAccent, uCoolAccent, 0.55) * ndlB * attenB * (2.4 + uAudioBass * 0.9)
    );

    // Wet grazing Fresnel sheen catching neon canyon bounce so brutalist ribbing sculpts cleanly
    float fresnel = pow(max(0.0001, 1.0 - clamp(dot(Np, V), 0.0, 1.0)), 3.2);
    vec3 rimColor = mix(uWarmAccent, uCoolAccent, smoothstep(-18.0, 18.0, vWorldPos.x));
    litConcrete += rimColor * fresnel * (0.28 + 0.34 * wetPatch) * (0.88 + uAudioBass * 0.25) * uRimBoost;

    // Specular wet concrete reflection of nearby EQ billboards
    vec3 H1 = normalize(normalize(LleftEQ) + V);
    vec3 H2 = normalize(normalize(LrightEQ) + V);
    float specPow = mix(20.0, 92.0, 1.0 - effectiveRough);
    float sp1 = pow(max(0.0001, dot(Np, H1)), specPow) * attenL * (1.0 - effectiveRough * 0.58);
    float sp2 = pow(max(0.0001, dot(Np, H2)), specPow) * attenR * (1.0 - effectiveRough * 0.58);
    litConcrete += (uWarmAccent * sp1 * 1.15 + uCoolAccent * sp2 * 1.15);

    // Evaluate ray-box parallax interior room behind recessed glass panes
    vec2 roomUv = vec2((bayF.x - 0.20) / 0.60, (bayF.y - 0.26) / 0.50);
    float distFade = 1.0 - smoothstep(140.0, 290.0, dist);
    vec3 roomCol = windowMask > 0.5 ? evalParallaxRoom(roomUv, bayId + vec2(isSide * 31.0, 0.0), viewT, distFade) : vec3(0.0);
    // Glass exterior reflection of canyon sky & neon
    vec3 glassRefl = mix(vec3(0.05, 0.10, 0.18), rimColor * 0.50, fresnel);
    vec3 glazedBay = roomCol + glassRefl * (0.26 + 0.54 * fresnel);

    vec3 col = mix(litConcrete, glazedBay, windowMask);

    // Recessed mechanical floor louvres & subtle industrial warning trim
    if (isMechFloor > 0.5 && horizFace < 0.5) {
      float louvre = 0.55 + 0.45 * sin(bayF.y * 46.0);
      col *= (0.52 + 0.38 * louvre);
    }

    // Subtle architectural aviation / soffit strips on skybridge undersides & crown edges
    float soffitStrip = soffitMask * smoothstep(0.32, 0.48, abs(vUv.y - 0.5));
    float roofEdge = roofMask * smoothstep(0.45, 0.50, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)));
    col += uCoolAccent * soffitStrip * (0.55 + uAudioHigh * 0.35);
    col += vec3(1.4, 0.22, 0.18) * roofEdge * (0.45 + 0.35 * sin(uTime * 1.9 + vWorldPos.x * 0.3));

    // Layered atmospheric canyon rain-mist (deep nocturnal blue-teal depth separation, distant monoliths stay crisp!)
    float heightMist = exp(-max(0.0, vWorldPos.y) * 0.019);
    float fogAmt = 1.0 - exp(-pow(max(0.0001, dist * uFogDensity * (0.64 + 0.44 * heightMist)), 1.32));
    vec3 mistCol = mix(uFogColor, uFogColor * 1.28 + vec3(0.012, 0.032, 0.054), heightMist * 0.55);
    col = mix(col, mistCol, clamp(fogAmt, 0.0, 0.86));

    col = max(col, vec3(0.0));
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(48.0)), 1.0);
  }
`;

// B. Diegetic Hardware-Grade Live Multi-Band LED Spectrum Equalizer Billboard Shader
const EQ_BILLBOARD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const EQ_BILLBOARD_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uEqDataTex;        // 64x2 live ballistic spectrum (R=bar, G=peak, B=transient, A=avg)
  uniform sampler2D uAudioSpectrumTex; // 256x32 rolling spectrogram from SonoraCinemaEngine
  uniform sampler2D uScaleTex;         // Crisp architectural frequency ticks & dBFS HUD reticle
  uniform float uSpectrumHead;
  uniform float uTime;
  uniform float uColumns;              // 32.0 (vertical/wing), 48.0 (skybridge), 16.0 (VU strip)
  uniform float uRows;                 // 44.0..56.0 micro-segmented horizontal LED bricks
  uniform float uShowScaleHud;         // 1.0 on skybridges & hero vertical displays
  uniform float uMirrorMode;           // 0.0 = low->high left-to-right, 1.0 = mirrored center-out, 2.0 = reversed
  uniform float uBrightness;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uSeed;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // Frequency-stratified HDR palette: Amber-Crimson Bass -> Electric Cyan Mid -> Ice-White/Violet High
  vec3 eqBandColor(float bandU, float heightV) {
    vec3 bassLow = vec3(1.15, 0.14, 0.18);
    vec3 bassHigh = vec3(1.45, 0.68, 0.12);
    vec3 midLow = vec3(0.05, 0.72, 0.92);
    vec3 midHigh = vec3(0.18, 1.25, 1.38);
    vec3 highLow = vec3(0.42, 0.48, 1.35);
    vec3 highTop = vec3(1.18, 1.32, 1.55);

    vec3 bassCol = mix(bassLow, bassHigh, smoothstep(0.15, 0.88, heightV));
    vec3 midCol = mix(midLow, midHigh, smoothstep(0.15, 0.88, heightV));
    vec3 highCol = mix(highLow, highTop, smoothstep(0.20, 0.90, heightV));

    float m1 = smoothstep(0.24, 0.38, bandU);
    float m2 = smoothstep(0.62, 0.78, bandU);
    vec3 col = mix(bassCol, midCol, m1);
    col = mix(col, highCol, m2);

    // Optional Top-Bar Color Tray harmonization while preserving crisp multi-band contrast
    if (uTintStrength > 0.001) {
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 warmAlt = mix(uTintColor * 1.45, vec3(1.4, 1.28, 1.08), heightV * 0.45);
      vec3 coolAlt = mix(uTintColor.bgr * 1.25 + vec3(0.12, 0.24, 0.36), vec3(1.15, 1.35, 1.5), heightV * 0.4);
      vec3 tinted = mix(warmAlt, coolAlt, smoothstep(0.25, 0.82, bandU)) * max(0.45, lum);
      col = mix(col, tinted, clamp(uTintStrength * 0.78, 0.0, 0.85));
    }
    return col;
  }

  // Animated raindrop streaks trickling across the billboard's protective weather glass
  float glassRainStreaks(vec2 uv, float t) {
    vec2 g = vec2(uv.x * 26.0, uv.y * 4.5);
    vec2 id = floor(g);
    vec2 f = fract(g);
    float rnd = hash21(id + uSeed * 13.7);
    float speed = 0.28 + rnd * 0.42;
    float dropY = fract(f.y + t * speed + rnd);
    float xOff = (rnd - 0.5) * 0.55 + sin(uv.y * 18.0 + rnd * 12.0) * 0.06;
    float dx = abs(f.x - 0.5 - xOff);
    float head = 1.0 - smoothstep(0.02, 0.11, length(vec2(dx * 2.2, (dropY - 0.15) * 3.5)));
    float trail = (1.0 - smoothstep(0.01, 0.055, dx)) * smoothstep(0.15, 0.72, dropY) * (1.0 - smoothstep(0.72, 0.96, dropY));
    return (head * 0.9 + trail * 0.45) * step(0.42, rnd);
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);

    // Reserve clean matte black bezel margin + lower HUD frequency ruler strip
    float hudBottom = uShowScaleHud > 0.5 ? 0.125 : 0.03;
    float padX = 0.028;
    float padTop = 0.038;

    vec2 eqUv = vec2(
      (vUv.x - padX) / max(0.001, 1.0 - padX * 2.0),
      (vUv.y - hudBottom) / max(0.001, 1.0 - hudBottom - padTop)
    );
    bool inActiveMatrix = (eqUv.x >= 0.0 && eqUv.x <= 1.0 && eqUv.y >= 0.0 && eqUv.y <= 1.0);

    // Deep anodized black LED PCB cabinet background
    vec3 col = vec3(0.012, 0.016, 0.024);

    // Crisp inner hairline bezel strictly bounded to active screen perimeter (ZERO corner overhang!)
    float inXSpan = step(padX - 0.004, vUv.x) * step(vUv.x, 1.0 - padX + 0.004);
    float inYSpan = step(hudBottom - 0.004, vUv.y) * step(vUv.y, 1.0 - padTop + 0.004);
    float frameX = ((1.0 - smoothstep(0.002, 0.008, abs(vUv.x - padX))) + (1.0 - smoothstep(0.002, 0.008, abs(vUv.x - (1.0 - padX))))) * inYSpan;
    float frameY = ((1.0 - smoothstep(0.002, 0.007, abs(vUv.y - hudBottom))) + (1.0 - smoothstep(0.002, 0.007, abs(vUv.y - (1.0 - padTop))))) * inXSpan;
    float frameLine = clamp(frameX + frameY, 0.0, 1.0) * 0.18;
    col += mix(vec3(0.24, 0.68, 0.90), uTintColor, uTintStrength * 0.6) * frameLine;

    if (inActiveMatrix) {
      // Discrete column & horizontal LED brick quantization
      float colIdx = floor(eqUv.x * uColumns);
      float colF = fract(eqUv.x * uColumns);
      float rowIdx = floor(eqUv.y * uRows);
      float rowF = fract(eqUv.y * uRows);

      float rawU = (colIdx + 0.5) / uColumns;
      float bandU = rawU;
      if (uMirrorMode > 1.5) {
        bandU = 1.0 - rawU;
      } else if (uMirrorMode > 0.5) {
        bandU = abs(rawU * 2.0 - 1.0);
      }

      // Sample live 64-band ballistic EQ texture (Row 0 = live bar/peak/transient)
      vec4 eqSample = texture2D(uEqDataTex, vec2(bandU, 0.25));
      // Also sample SonoraCinemaEngine's live uAudioSpectrumTex for subtle history glow
      float engineSpec = texture2D(uAudioSpectrumTex, vec2(bandU, uSpectrumHead)).r;
      float barLevel = clamp(max(eqSample.r, engineSpec * 0.52), 0.03, 0.99);
      float peakLevel = clamp(max(eqSample.g, barLevel), 0.04, 0.995);
      float transient = eqSample.b;

      float brickY = (rowIdx + 0.5) / uRows;
      float brickStep = 1.0 / uRows;

      // Razor-sharp physical micro-segmented LED brick mask with crisp dark pixel-pitch dividers
      float cellX = smoothstep(0.11, 0.19, colF) * smoothstep(0.11, 0.19, 1.0 - colF);
      float cellY = smoothstep(0.17, 0.27, rowF) * smoothstep(0.17, 0.27, 1.0 - rowF);
      float ledBrick = cellX * cellY;
      // Subtle rounded phosphor hot-core inside each individual LED brick
      float ledCore = 1.0 - length((vec2(colF, rowF) - 0.5) * vec2(1.45, 1.6));
      ledCore = smoothstep(-0.1, 0.78, ledCore);

      // Subtle horizontal reference dB gridlines (-6dB, -12dB, -24dB) on the dark PCB behind LEDs
      float dbGrid = (1.0 - smoothstep(0.002, 0.007, abs(fract(eqUv.y * 4.0) - 0.5))) * 0.04;
      col += vec3(0.28, 0.52, 0.72) * dbGrid;

      // Dim unlit physical LED housing matrix dots visible above the active bars
      col += vec3(0.018, 0.026, 0.038) * ledBrick;

      // Active rising/falling EQ column bricks
      float isBarOn = step(brickY, barLevel);
      // Floating ballistic peak-hold cap (1.2 bricks thick above bar)
      float peakDist = abs(brickY - peakLevel);
      float isPeakCap = 1.0 - smoothstep(brickStep * 0.45, brickStep * 1.15, peakDist);

      vec3 bandCol = eqBandColor(bandU, brickY);

      if (isBarOn > 0.5) {
        // Disciplined HDR luminance: razor-sharp brick separation even at 100% peak volume!
        float crestBoost = smoothstep(max(0.0, barLevel - 0.18), barLevel, brickY);
        float hdrGain = (0.86 + crestBoost * 0.44 + transient * 0.30) * uBrightness;
        col += bandCol * ledBrick * (0.70 + 0.38 * ledCore) * hdrGain;
      }

      if (isPeakCap > 0.01) {
        // Crisp HDR floating peak-hold cap (> 1.35 triggers tight selective bloom without clipping bricks)
        vec3 capCol = mix(bandCol * 1.32, vec3(1.55, 1.68, 1.88), 0.52);
        col += capCol * ledBrick * isPeakCap * (1.38 + transient * 0.45) * uBrightness;
      }

      // Subtle internal phosphor scatter spill across the glass face around active columns
      float glowFalloff = exp(-max(0.0, eqUv.y - barLevel) * 11.5);
      col += bandCol * glowFalloff * 0.08 * barLevel * uBrightness;
    }

    // Crisp architectural frequency scale labels along lower bezel (60Hz · 250Hz · 1kHz · 4kHz · 16kHz)
    if (uShowScaleHud > 0.5 && vUv.y < hudBottom) {
      vec2 scaleUv = vec2(vUv.x, vUv.y / hudBottom);
      vec4 hud = texture2D(uScaleTex, scaleUv);
      vec3 hudTint = mix(vec3(0.85, 0.96, 1.0), uTintColor * 1.3 + vec3(0.35), uTintStrength * 0.45);
      col = mix(col, hud.rgb * hudTint * 1.25, hud.a * 0.92);
    }

    // Protective weather-shield glass reflection & animated raindrop streaks trickling across screen
    float fresnel = pow(max(0.0001, 1.0 - clamp(abs(dot(N, V)), 0.0, 1.0)), 3.2);
    float rainGlint = glassRainStreaks(vUv, uTime);
    col += vec3(0.10, 0.16, 0.26) * fresnel * 0.55;
    col += (vec3(0.45, 0.72, 0.95) + col * 0.35) * rainGlint * 0.24;

    // Gentle distance rain-haze attenuation (billboards punch clearly through mist!)
    float fogAmt = 1.0 - exp(-pow(max(0.0001, dist * uFogDensity * 0.58), 1.35));
    col = mix(col, uFogColor * 1.15, clamp(fogAmt, 0.0, 0.78));

    col = max(col, vec3(0.0));
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(42.0)), 1.0);
  }
`;

// C. Custom Rain-Slicked Asphalt Canyon Shader with Half-Res Live Planar Reflections + Puddles + Ripples
const WET_ASPHALT_VERTEX = /* glsl */ `
  uniform mat4 uTextureMatrix;
  varying vec4 vReflectCoord;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vReflectCoord = uTextureMatrix * wp;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WET_ASPHALT_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D tReflection;
  uniform sampler2D tNormalMap;
  uniform sampler2D tRoughnessMap;
  uniform float uTime;
  uniform float uAudioBass;
  uniform float uAudioHigh;
  uniform vec3 uWarmAccent;
  uniform vec3 uCoolAccent;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec4 vReflectCoord;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec2 hash22(vec2 p) {
    float n = hash21(p);
    return vec2(n, hash21(p + n * 19.37));
  }

  // Multi-scale animated concentric expanding raindrop splash ripples in standing puddles
  vec2 computeSplashRipples(vec2 pos, float t, float distAtten) {
    if (distAtten < 0.02) return vec2(0.0);
    vec2 slope = vec2(0.0);
    for (int layer = 0; layer < 3; layer++) {
      float fl = float(layer);
      float freq = 0.95 + fl * 0.68;
      vec2 p = pos * freq + vec2(fl * 17.3, fl * 31.7);
      vec2 cell = floor(p);
      vec2 local = fract(p) - 0.5;

      vec2 rnd = hash22(cell + fl * 23.1);
      float life = fract(t * (0.85 + rnd.x * 0.45) + rnd.y);
      vec2 center = (rnd - 0.5) * 0.56;
      vec2 delta = local - center;
      float d = length(delta);

      float radius = life * 0.42;
      float ringDist = d - radius;
      float env = exp(-ringDist * ringDist * 220.0) * (1.0 - life) * smoothstep(0.0, 0.08, life);
      float wave = sin(ringDist * 64.0) * env;
      vec2 dir = delta / max(0.001, d);
      slope += dir * wave * (0.48 + fl * 0.14);
    }
    return slope * distAtten;
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);
    vec2 xz = vWorldPos.xz;

    // Multi-scale weathered tarmac grain & asphalt normal/roughness
    vec2 macroUv = xz * 0.042;
    vec2 microUv = xz * 0.24;
    vec3 nMicro = texture2D(tNormalMap, microUv).xyz * 2.0 - 1.0;
    vec3 nMacro = texture2D(tNormalMap, macroUv).xyz * 2.0 - 1.0;
    float rMicro = texture2D(tRoughnessMap, microUv).r;
    float rMacro = texture2D(tRoughnessMap, macroUv + vec2(0.19, 0.61)).r;

    // Organic rain-slicked puddle layout: deeper puddles in tire tracks (|x| ~ 3.5..9.5) & curb gutters (|x| ~ 12.2)
    float tireTrack = exp(-pow((abs(xz.x) - 4.4) / 2.8, 2.0)) + exp(-pow((abs(xz.x) - 10.6) / 2.2, 2.0)) * 0.85;
    float macroPuddle = sin(xz.x * 0.19 + 0.8) * cos(xz.y * 0.11 - 0.5) * 0.5 + 0.5;
    float puddleField = rMacro * 0.52 + macroPuddle * 0.34 + tireTrack * 0.38;
    float puddleMask = smoothstep(0.42, 0.72, puddleField);

    // Puddles: mirror-slick (roughness ~ 0.040), damp asphalt crown: satin aggregate (0.30..0.48)
    float rough = mix(clamp(0.28 + rMicro * 0.22, 0.24, 0.48), 0.040, puddleMask);

    // Animated concentric raindrop ripples distort reflections physically inside standing puddles
    float rippleAtten = 1.0 - smoothstep(22.0, 82.0, dist);
    vec2 rippleSlope = computeSplashRipples(xz, uTime, rippleAtten) * (0.20 + 0.85 * puddleMask);

    // Perturbed world surface normal (tarmac aggregate on crown, silky rippled mirror in puddles)
    float grainAmp = mix(0.26, 0.022, puddleMask);
    vec3 N = normalize(vec3(
      (nMicro.x * 0.72 + nMacro.x * 0.28) * grainAmp + rippleSlope.x * 0.18,
      1.0,
      (nMicro.y * 0.72 + nMacro.y * 0.28) * grainAmp + rippleSlope.y * 0.18
    ));

    // Projective mirrored-camera UV with physical normal distortion
    vec2 projUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
    float distScale = 1.0 / (1.0 + dist * 0.015);
    vec2 perturb = N.xz * (0.20 + rough * 0.88) * distScale;
    vec2 reflUv = clamp(projUv + perturb, 0.002, 0.998);

    // Roughness-weighted anisotropic 7-tap reflection blur (crisp mirror in puddles, vertical wet stretch on damp tarmac!)
    vec3 refl = texture2D(tReflection, reflUv).rgb;
    float blurX = rough * 0.009;
    float blurY = rough * 0.022;
    if (blurY > 0.0012) {
      vec3 acc = refl * 0.28;
      acc += texture2D(tReflection, clamp(reflUv + vec2(blurX, 0.0), 0.002, 0.998)).rgb * 0.12;
      acc += texture2D(tReflection, clamp(reflUv - vec2(blurX, 0.0), 0.002, 0.998)).rgb * 0.12;
      acc += texture2D(tReflection, clamp(reflUv + vec2(0.0, blurY), 0.002, 0.998)).rgb * 0.14;
      acc += texture2D(tReflection, clamp(reflUv - vec2(0.0, blurY), 0.002, 0.998)).rgb * 0.14;
      acc += texture2D(tReflection, clamp(reflUv + vec2(0.0, blurY * 2.1), 0.002, 0.998)).rgb * 0.10;
      acc += texture2D(tReflection, clamp(reflUv - vec2(0.0, blurY * 2.1), 0.002, 0.998)).rgb * 0.10;
      refl = acc;
    }

    // Physical Schlick Fresnel (standing water F0 = 0.045, damp tarmac F0 = 0.03)
    float NdotV = clamp(dot(N, V), 0.02, 1.0);
    float f0 = mix(0.03, 0.055, puddleMask);
    float fresnel = f0 + (1.0 - f0) * pow(max(0.0001, 1.0 - NdotV), 4.2);
    float reflWeight = mix(0.46, 1.18, puddleMask) * (0.42 + 0.58 * fresnel);

    // Dark wet tarmac albedo + worn cracked lane markings + foreground crosswalk bars
    vec3 tarmac = vec3(0.015, 0.019, 0.028) * (0.72 + 0.45 * rMicro);
    float crackMask = 1.0 - smoothstep(0.04, 0.16, abs(nMacro.x + nMacro.y));
    tarmac *= (1.0 - crackMask * 0.25);

    // Double amber center median line + dashed white outer lane dividers (cracked/weathered by tarmac noise)
    float wear = smoothstep(0.24, 0.65, rMicro + 0.18);
    float centerDouble = (1.0 - smoothstep(0.05, 0.14, abs(abs(xz.x) - 0.34))) * step(abs(xz.x), 1.0);
    float outerDash = (1.0 - smoothstep(0.06, 0.16, abs(abs(xz.x) - 6.2))) * step(0.45, fract(xz.y * 0.12));
    float curbStripe = 1.0 - smoothstep(0.07, 0.22, abs(abs(xz.x) - 12.2));
    float crosswalk = step(abs(xz.x), 11.4) * (1.0 - smoothstep(0.18, 0.45, abs(fract(xz.x * 0.42) - 0.5)))
                    * (1.0 - smoothstep(0.6, 1.8, abs(xz.y + 8.5)));

    tarmac += vec3(0.16, 0.11, 0.035) * centerDouble * wear * (1.0 - puddleMask * 0.6);
    tarmac += vec3(0.12, 0.13, 0.15) * (outerDash + crosswalk * 0.7) * wear * (1.0 - puddleMask * 0.55);
    tarmac += vec3(0.06, 0.075, 0.095) * curbStripe;
    // Standing puddles physically darken underlying asphalt via internal absorption
    tarmac *= mix(1.0, 0.40, puddleMask);

    // Specular glints from hero EQ billboards + ripple catchlight strictly modulated by reflected light!
    vec3 L1 = normalize(vec3(-13.4, 11.4, -20.0) - vWorldPos);
    vec3 L2 = normalize(vec3(13.4, 11.8, -23.5) - vWorldPos);
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);
    float specPow = mix(38.0, 220.0, puddleMask);
    float s1 = pow(max(0.0001, dot(N, H1)), specPow) * (0.45 + 0.55 * puddleMask);
    float s2 = pow(max(0.0001, dot(N, H2)), specPow) * (0.45 + 0.55 * puddleMask);
    vec3 specCol = uWarmAccent * s1 * (0.36 + uAudioBass * 0.28) + uCoolAccent * s2 * (0.36 + uAudioHigh * 0.28);

    float reflLum = clamp(dot(refl, vec3(0.30, 0.58, 0.12)), 0.0, 2.0);
    float ringSpark = length(rippleSlope) * (0.12 + 0.88 * reflLum) * puddleMask * (0.45 + 0.55 * fresnel);
    vec3 ringCol = mix(uWarmAccent, uCoolAccent, smoothstep(-10.0, 10.0, xz.x)) * ringSpark * 0.065;

    vec3 col = tarmac * (1.0 - fresnel * 0.52) + refl * reflWeight + specCol + ringCol;

    // Seamless atmospheric perspective blend into nocturnal canyon mist (ZERO hard horizon seam!)
    float fogFactor = 1.0 - exp(-pow(max(0.0001, dist * uFogDensity * 1.12), 1.32));
    float farHorizonBlend = smoothstep(140.0, 310.0, dist);
    vec3 farFogCol = uFogColor * 1.18 + vec3(0.008, 0.022, 0.042);
    col = mix(col, farFogCol, clamp(max(fogFactor, farHorizonBlend * 0.96), 0.0, 0.99));

    col = max(col, vec3(0.0));
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(48.0)), 1.0);
  }
`;

// D. Depth-Stratified GPU Volumetric Rain Shader (Near Bokeh, Mid Neon-Lit Needles, Far Drizzle)
const VOLUMETRIC_RAIN_VERTEX = /* glsl */ `
  attribute vec3 aOffset;
  attribute vec3 aSeed; // x = phase/rand, y = fallSpeed, z = layerId (0=far, 1=mid, 2=near bokeh)

  uniform float uTime;
  uniform float uWindShear;

  varying vec2 vUv;
  varying float vLayer;
  varying float vDepthFade;
  varying vec3 vWorldCenter;
  varying float vPhase;

  void main() {
    vUv = uv;
    vLayer = aSeed.z;
    vPhase = aSeed.x;

    float fallH = 52.0;
    float speed = mix(17.0, 29.0, aSeed.y);
    float y = mod(aOffset.y - uTime * speed + aSeed.x * fallH, fallH);
    float windDrift = (fallH - y) * uWindShear;
    vec3 center = vec3(aOffset.x + windDrift, y, aOffset.z);
    vWorldCenter = center;

    // Refined cinematic DOF streak width & length per depth stratum (ZERO thick white slashes!)
    float widthScale = vLayer > 1.5 ? 0.036 : (vLayer > 0.5 ? 0.020 : 0.028);
    float lenScale = vLayer > 1.5 ? 1.25 : (vLayer > 0.5 ? (1.05 + aSeed.y * 0.55) : 1.65);

    vec3 rainAxis = normalize(vec3(uWindShear, 1.0, 0.0));
    vec3 toCam = normalize(cameraPosition - center);
    vec3 side = normalize(cross(rainAxis, toCam));
    vec3 worldPos = center + side * (position.x * widthScale) + rainAxis * (position.y * lenScale);

    float dist = length(cameraPosition - center);
    if (vLayer > 1.5) {
      // Subtle foreground out-of-focus bokeh streaks (stay away from lens center)
      vDepthFade = smoothstep(3.8, 9.2, dist) * (1.0 - smoothstep(16.0, 25.0, dist));
    } else if (vLayer > 0.5) {
      // Midground crisp specular rain needles
      vDepthFade = smoothstep(6.5, 16.0, dist) * (1.0 - smoothstep(58.0, 92.0, dist));
    } else {
      // Far atmospheric drizzle veil
      vDepthFade = smoothstep(34.0, 58.0, dist) * (1.0 - smoothstep(130.0, 190.0, dist));
    }

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const VOLUMETRIC_RAIN_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform float uAudioHigh;
  uniform float uAudioBass;
  uniform vec3 uWarmAccent;
  uniform vec3 uCoolAccent;

  varying vec2 vUv;
  varying float vLayer;
  varying float vDepthFade;
  varying vec3 vWorldCenter;
  varying float vPhase;

  void main() {
    // Tapered raindrop teardrop profile (crisp specular lower tip, soft feathered upper trail)
    float along = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.32, 1.0, vUv.y));
    float across = vLayer > 1.5
      ? exp(-pow((vUv.x - 0.5) * 3.4, 2.0))
      : (1.0 - smoothstep(0.05, 0.48, abs(vUv.x - 0.5)));

    // Proximity illumination from the flanking hero EQ billboards & skybridge displays!
    float dLeft = length(vWorldCenter - vec3(-13.4, 11.4, -20.0));
    float dRight = length(vWorldCenter - vec3(13.4, 11.8, -23.5));
    float dBridge = length(vWorldCenter - vec3(0.0, 14.5, -34.0));

    float spillL = exp(-dLeft * 0.058);
    float spillR = exp(-dRight * 0.058);
    float spillB = exp(-dBridge * 0.048);
    float totalSpill = spillL + spillR + spillB;

    vec3 baseTint = vec3(0.36, 0.54, 0.78);
    vec3 litTint = baseTint * 0.34
      + uWarmAccent * spillL * (0.85 + uAudioBass * 0.45)
      + uCoolAccent * spillR * (0.95 + uAudioHigh * 0.45)
      + mix(uWarmAccent, uCoolAccent, 0.5) * spillB * 0.65;

    float layerOpacity = vLayer > 1.5 ? 0.065 : (vLayer > 0.5 ? 0.165 : 0.085);
    float glint = 0.68 + 0.42 * step(0.84, fract(vPhase * 19.7 + vUv.y));
    float alpha = along * across * vDepthFade * layerOpacity * (0.72 + totalSpill * 0.85 + uAudioHigh * 0.22);
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(litTint * glint * (0.95 + totalSpill * 0.55), alpha);
  }
`;

// E. Street-Level Rising Wispy Atmospheric Steam Ribbons (Curb Grates — ZERO circular orange blobs!)
const STEAM_PLUME_VERTEX = /* glsl */ `
  attribute vec4 aOrigin; // xyz = vent position, w = phase
  attribute vec2 aScale;  // x = base width, y = rise height

  uniform float uTime;

  varying vec2 vUv;
  varying float vLife;
  varying float vSide;
  varying float vPhase;

  void main() {
    vUv = uv;
    float life = fract(uTime * 0.09 + aOrigin.w);
    vLife = life;
    vSide = sign(aOrigin.x);
    vPhase = aOrigin.w;

    // Rising, gently wind-sheared vertical steam ribbon
    float yOff = life * aScale.y;
    float driftX = sin(uTime * 0.35 + aOrigin.w * 6.2831) * 0.85 * life + life * 1.15;
    vec3 center = vec3(aOrigin.x + driftX, aOrigin.y + yOff, aOrigin.z);

    float szW = aScale.x * (0.48 + life * 0.92);
    float szH = aScale.x * (1.25 + life * 1.45);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 wp = center + right * (position.x * szW) + up * (position.y * szH);

    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
`;

const STEAM_PLUME_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D tCloudSprite;
  uniform float uTime;
  uniform float uAudioBass;
  uniform vec3 uWarmAccent;
  uniform vec3 uCoolAccent;

  varying vec2 vUv;
  varying float vLife;
  varying float vSide;
  varying float vPhase;

  void main() {
    // Curl-distorted wispy vapor silhouette (elongated tendrils instead of round bokeh balls!)
    vec2 warpedUv = vec2(
      vUv.x + sin(vUv.y * 5.2 - uTime * 0.7 + vPhase * 12.0) * 0.14,
      vUv.y
    );
    vec4 s1 = texture2D(tCloudSprite, warpedUv);
    vec4 s2 = texture2D(tCloudSprite, fract(warpedUv * vec2(1.4, 2.2) - vec2(0.0, uTime * 0.18 + vPhase)));
    float edgeMask = (1.0 - smoothstep(0.18, 0.48, abs(vUv.x - 0.5)))
                   * smoothstep(0.04, 0.28, vUv.y) * (1.0 - smoothstep(0.55, 0.96, vUv.y));
    float wisp = s1.a * (0.45 + 0.55 * s2.r) * edgeMask;
    float lifeFade = smoothstep(0.0, 0.20, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife));
    float alpha = wisp * lifeFade * 0.14;
    if (alpha < 0.004) discard;

    // Subtle cool nocturnal steam mist with gentle side-matched neon bounce (NO bright orange orbs!)
    vec3 baseMist = vec3(0.24, 0.36, 0.48);
    vec3 sideGlow = vSide < 0.0 ? mix(baseMist, uWarmAccent * 0.42, 0.32) : mix(baseMist, uCoolAccent * 0.48, 0.38);
    vec3 col = mix(sideGlow, baseMist * 0.85, smoothstep(0.15, 0.75, vLife));
    col *= (0.85 + uAudioBass * 0.20);

    gl_FragColor = vec4(col, alpha);
  }
`;

// ============================================================================
//  4. MAIN SCENE BUILDER
// ============================================================================
export function buildNeonRainMegastructureScene(scene, library, { hdrFloatSupported = true, isSoftwareGl = false } = {}) {
  const disposables = [];
  const rng = createSeededRng(204917);

  // Scratch objects (ZERO per-frame heap allocations)
  const _dummy = new THREE.Object3D();
  const _tmpCol = new THREE.Color();
  const _tintCol = new THREE.Color(0x28e2ff);
  const _lookTarget = new THREE.Vector3();

  // Moody Blade Runner storm atmosphere (sky horizon & road fog strictly matched — ZERO horizon seam!)
  const FOG_HEX = 0x0a1422;
  scene.background = new THREE.Color(0x060c16);
  scene.fog = new THREE.FogExp2(FOG_HEX, 0.0064);
  scene.environment = library.envRT.texture;
  scene.environmentIntensity = 0.68;

  // 1. Humid Stormy Megacity Sky Dome (deep nocturnal slate-teal horizon seamlessly matched to road mist)
  const sky = createAtmosphereSky({
    radius: 460,
    sunDir: [0.06, -0.14, -0.98],
    sunIntensity: 0.16,
    sunDiscSize: 0.0,
    turbidity: 4.6,
    mieG: 0.72,
    horizonHaze: 0.92,
    horizonColor: 0x0d1b2d,
    zenithTint: 0x030710,
    alpenglowColor: 0x18324c,
    alpenglowStrength: 0.14,
    starIntensity: 0.02,
    nightFloor: 0.04,
  });
  scene.add(sky.mesh);
  disposables.push(sky);

  // 2. Live 64-Band Ballistic EQ Analyzer & GPU DataTexture
  const eqAnalyzer = new NeonRainEqAnalyzer(NEON_RAIN_BAND_COUNT);
  const eqDataTex = new THREE.DataTexture(
    eqAnalyzer.texData,
    NEON_RAIN_BAND_COUNT,
    2,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  eqDataTex.minFilter = THREE.LinearFilter;
  eqDataTex.magFilter = THREE.LinearFilter;
  eqDataTex.wrapS = THREE.ClampToEdgeWrapping;
  eqDataTex.wrapT = THREE.ClampToEdgeWrapping;
  eqDataTex.generateMipmaps = false;
  eqDataTex.needsUpdate = true;
  disposables.push(eqDataTex);

  const scaleTex = createFrequencyScaleTexture();
  disposables.push(scaleTex);

  // Fallback 1x1 black spectrum texture until first update binds engine's uAudioSpectrumTex
  const fallbackSpecTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
  fallbackSpecTex.needsUpdate = true;
  disposables.push(fallbackSpecTex);

  // 3. Half-Resolution Mirrored-Camera Planar Reflection + Custom Wet Asphalt Roadway
  const reflection = createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.015,
  });
  disposables.push(reflection);

  const roadUniforms = {
    tReflection: { value: reflection.texture },
    uTextureMatrix: { value: reflection.textureMatrix },
    tNormalMap: { value: library.basalt.normalMap },
    tRoughnessMap: { value: library.basalt.roughnessMap },
    uTime: { value: 0 },
    uAudioBass: { value: 0 },
    uAudioHigh: { value: 0 },
    uWarmAccent: { value: new THREE.Color(0xff7230) },
    uCoolAccent: { value: new THREE.Color(0x20e4ff) },
    uFogColor: { value: new THREE.Color(FOG_HEX) },
    uFogDensity: { value: 0.0068 },
  };
  const roadMat = new THREE.ShaderMaterial({
    uniforms: roadUniforms,
    vertexShader: WET_ASPHALT_VERTEX,
    fragmentShader: WET_ASPHALT_FRAGMENT,
    depthWrite: true,
    depthTest: true,
    fog: false,
  });
  // Long open avenue extending 440m deep into mist (NEVER terminates abruptly!)
  const roadGeo = new THREE.PlaneGeometry(360, 440, 1, 1);
  roadGeo.rotateX(-Math.PI / 2);
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.position.set(0, 0, -175);
  roadMesh.renderOrder = 1;
  scene.add(roadMesh);
  disposables.push(roadGeo, roadMat);

  // 4. Multi-Tier Brutalist Arcology Canyon (Instanced Architecture + Parallax Interior Windows)
  const facadeUniforms = {
    tConcreteAlbedo: { value: library.brutalistConcrete.map },
    tConcreteNormal: { value: library.brutalistConcrete.normalMap },
    tConcreteRough: { value: library.brutalistConcrete.roughnessMap },
    uTime: { value: 0 },
    uAudioBass: { value: 0 },
    uAudioHigh: { value: 0 },
    uRimBoost: { value: 1.0 },
    uWarmAccent: { value: new THREE.Color(0xff7a34) },
    uCoolAccent: { value: new THREE.Color(0x22e4ff) },
    uFogColor: { value: new THREE.Color(FOG_HEX) },
    uFogDensity: { value: 0.0068 },
  };
  const facadeMat = new THREE.ShaderMaterial({
    uniforms: facadeUniforms,
    vertexShader: ARCOLOGY_FACADE_VERTEX,
    fragmentShader: ARCOLOGY_FACADE_FRAGMENT,
    fog: false,
  });
  disposables.push(facadeMat);

  // Shared industrial brushed dark steel material for trusses, buttress caps, HVAC, & billboard brackets
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x1a222e,
    map: library.brushedMetal.map,
    normalMap: library.brushedMetal.normalMap,
    roughnessMap: library.brushedMetal.roughnessMap,
    metalness: 0.82,
    roughness: 0.36,
  });
  disposables.push(steelMat);

  // Dark weathered concrete trim material for buttress fins, sidewalks, curbs, balconies, and setbacks
  const concreteTrimMat = new THREE.MeshStandardMaterial({
    color: 0x263142,
    map: library.brutalistConcrete.map,
    normalMap: library.brutalistConcrete.normalMap,
    roughnessMap: library.brutalistConcrete.roughnessMap,
    metalness: 0.12,
    roughness: 0.58,
  });
  disposables.push(concreteTrimMat);

  // Directional + hemisphere + local neon bounce lighting for 3D steel trusses, curbs & buttresses
  const hemiLight = new THREE.HemisphereLight(0x3a5a8c, 0x0b101a, 0.95);
  scene.add(hemiLight);
  const keyLight = new THREE.DirectionalLight(0x7cb8ff, 0.85);
  keyLight.position.set(-24, 52, 22);
  scene.add(keyLight);
  const warmBounce = new THREE.PointLight(0xff6b2c, 16, 48, 1.6);
  warmBounce.position.set(-12, 10, -20);
  scene.add(warmBounce);
  const coolBounce = new THREE.PointLight(0x1ee2ff, 18, 52, 1.6);
  coolBounce.position.set(12, 11, -24);
  scene.add(coolBounce);

  // Collect batched transforms for: (A) Arcology cores/setbacks, (B) Concrete buttresses/balconies/curbs,
  // (C) Dark-steel trusses/X-bracing/HVAC/spires/brackets, (D) Emissive aviation beacons & curb grate strips
  const corePlacements = [];
  const trimPlacements = [];
  const steelPlacements = [];
  const beaconPlacements = [];

  const pushCore = (x, y, z, sx, sy, sz, tintHex = 0xdbe6f6) => {
    corePlacements.push({ x, y, z, sx, sy, sz, tintHex });
  };
  const pushTrim = (x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, tintHex = 0x8ea0b8) => {
    trimPlacements.push({ x, y, z, sx, sy, sz, rx, ry, rz, tintHex });
  };
  const pushSteel = (x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, tintHex = 0x98adc4) => {
    steelPlacements.push({ x, y, z, sx, sy, sz, rx, ry, rz, tintHex });
  };
  const pushBeacon = (x, y, z, sx, sy, sz, colorHex) => {
    beaconPlacements.push({ x, y, z, sx, sy, sz, colorHex });
  };

  // Helper to assemble a true multi-tier brutalist arcology tower (NEVER a single plain box!)
  const addBrutalistTower = (cx, cz, w, d, h, side, detailLevel = 2) => {
    const tint = side < 0 ? 0xdde5f2 : 0xd0e2f5;
    // 1. Wide grounded colonnade podium plinth (sits flush at y = 0)
    const plinthH = 5.4 + rng() * 2.2;
    pushCore(cx, plinthH * 0.5, cz, w * 1.08, plinthH, d * 1.08, 0xbcc8da);
    // Heavy chamfered cornice slab above podium
    pushTrim(cx, plinthH + 0.45, cz, w * 1.14, 0.9, d * 1.14, 0, 0, 0, 0x7a8ca6);

    // 2. Main stepped shaft
    const shaftH = h * 0.68;
    const shaftY = plinthH + shaftH * 0.5;
    pushCore(cx, shaftY, cz, w, shaftH, d, tint);

    // 3. Recessed dark mechanical/utility floor bay (breaks silhouette cleanly!)
    const mechY = plinthH + shaftH + 1.8;
    pushSteel(cx, mechY, cz, w * 0.88, 3.6, d * 0.88, 0, 0, 0, 0x62748a);
    // Mechanical cornice ledge
    pushTrim(cx, mechY + 2.0, cz, w * 1.05, 0.75, d * 1.05, 0, 0, 0, 0x7f93ad);

    // 4. Stepped upper crown setback + penthouses
    const crownH = h * 0.30 + rng() * 12;
    const crownW = w * (0.64 + rng() * 0.12);
    const crownD = d * (0.66 + rng() * 0.12);
    const crownY = mechY + 2.3 + crownH * 0.5;
    pushCore(cx + side * (w * 0.10), crownY, cz - 0.5, crownW, crownH, crownD, 0xcad8ee);

    // 5. Structural vertical concrete buttresses / fins projecting proud of the canyon-facing wall
    if (detailLevel >= 1) {
      const innerFaceX = cx - side * (w * 0.5);
      const numFins = detailLevel >= 2 ? 4 : 2;
      for (let f = 0; f < numFins; f++) {
        const fz = cz + ((f / Math.max(1, numFins - 1)) - 0.5) * (d * 0.82);
        const finH = plinthH + shaftH + 2.5;
        // Projecting buttress rib (sleek & flush — never encroaching into billboard sightlines!)
        pushTrim(innerFaceX - side * 0.55, finH * 0.5, fz, 1.15, finH, 0.85, 0, 0, 0, 0x7d8fa8);
        // Compact street-level concrete plinth foot tucked tightly against podium
        pushTrim(innerFaceX - side * 0.85, 1.3, fz, 1.1, 2.6, 1.0, 0, 0, 0, 0x6d7f96);
      }
      // Front-facing buttresses (facing camera +Z) for rich silhouette depth on close/mid towers
      if (detailLevel >= 2) {
        const frontFaceZ = cz + d * 0.5;
        for (const fxOff of [-0.34, 0.34]) {
          pushTrim(cx + fxOff * w, (plinthH + shaftH) * 0.5, frontFaceZ + 0.55, 0.95, plinthH + shaftH, 1.1, 0, 0, 0, 0x7688a2);
        }
        // Cantilevered exterior balconies / mechanical catwalks along canyon facade
        for (let b = 0; b < 3; b++) {
          const by = plinthH + 6.5 + b * (shaftH * 0.28);
          pushTrim(innerFaceX - side * 0.95, by, cz, 1.7, 0.5, d * 0.78, 0, 0, 0, 0x6c7d94);
          // Steel safety rail bar
          pushSteel(innerFaceX - side * 1.7, by + 0.7, cz, 0.16, 0.22, d * 0.78);
        }
        // Exterior steel X-bracing across mechanical bay
        pushSteel(innerFaceX - side * 0.45, mechY, cz, 0.32, 0.32, d * 0.78, 0.38, 0, 0);
        pushSteel(innerFaceX - side * 0.45, mechY, cz, 0.32, 0.32, d * 0.78, -0.38, 0, 0);
        // Illuminated vertical exterior utility conduit / pipework on facade
        pushSteel(innerFaceX - side * 0.38, (plinthH + shaftH) * 0.5, cz + d * 0.28, 0.44, shaftH * 0.85, 0.44);
        pushBeacon(innerFaceX - side * 0.62, mechY, cz, 0.20, 0.24, d * 0.72, side < 0 ? 0xff5a2a : 0x1ee2ff);
      }
    }

    // 6. Rooftop HVAC utility housings, lattice antennas, telecom spires & aviation warning beacons
    const roofY = crownY + crownH * 0.5;
    pushSteel(cx + side * 1.2, roofY + 1.6, cz, crownW * 0.42, 3.2, crownD * 0.42);
    if (rng() > 0.22) {
      const spireH = 12 + rng() * 18;
      const sx = cx + side * (w * 0.12);
      pushSteel(sx, roofY + spireH * 0.5, cz - 0.4, 0.46, spireH, 0.46);
      pushSteel(sx, roofY + spireH * 0.55, cz - 0.4, 2.2, 0.26, 0.26); // Crossbar mast
      pushBeacon(sx, roofY + spireH + 0.4, cz - 0.4, 0.65, 0.65, 0.65, 0xff2824);
    }
  };

  // Raised wet concrete sidewalks & granite curbs lining both sides of the open avenue (x = ±12.5..±24)
  pushTrim(-18.5, 0.16, -155, 12.0, 0.32, 390, 0, 0, 0, 0x5c6b7e);
  pushTrim(18.5, 0.16, -155, 12.0, 0.32, 390, 0, 0, 0, 0x5c6b7e);
  // Subtle glowing amber/crimson curb-vent strips & clean streetlamps positioned NEVER to obstruct hero billboard HUD!
  for (let z = 6; z >= -140; z -= 16) {
    for (const side of [-1, 1]) {
      const cx = side * 12.7;
      // Curb steam vent grate housing
      pushSteel(cx, 0.34, z, 0.85, 0.10, 2.0);
      pushBeacon(cx, 0.37, z, 0.45, 0.06, 1.5, side < 0 ? 0xff4622 : 0x18d4ff);
      // Sleek cantilevered brutalist streetlamp pole (skip foreground hero-billboard sightline zone z ∈ [-24, -4]!)
      if (z < -26 || z > -2) {
        pushSteel(side * 13.6, 2.4, z, 0.22, 4.8, 0.22);
        pushSteel(side * 12.6, 4.75, z, 2.1, 0.18, 0.24);
        pushBeacon(side * 11.8, 4.62, z, 0.85, 0.12, 0.30, side < 0 ? 0xffaa54 : 0x70e8ff);
      }
    }
  }

  // Dense foreground & midground brutalist canyon walls (keeping center corridor x ∈ [-14, +14] open!)
  for (let row = 0; row < 14; row++) {
    const z = 6 - row * 16.5;
    for (const side of [-1, 1]) {
      const w = 12.0 + rng() * 6.5;
      const d = 11.5 + rng() * 4.5;
      const h = 36 + rng() * 34 + row * 2.6;
      // Pull Row 0 slightly wider so 21:9 ultrawide wing billboards reveal cleanly!
      const setBack = row === 0 ? 22.8 : 16.8;
      const cx = side * (setBack + w * 0.5 + rng() * 2.0);
      addBrutalistTower(cx, z, w, d, h, side, row < 6 ? 2 : 1);

      // Outer 21:9 & 32:9 ultrawide skyline wings (3 deep rows on both flanks -> zero empty side margins!)
      for (let wing = 1; wing <= 3; wing++) {
        const ww = 13 + rng() * 10;
        const wd = 12 + rng() * 8;
        const wh = 28 + rng() * 48 + wing * 6;
        const wx = side * (36 + wing * 24 + rng() * 10);
        const wz = z - wing * 5 + (rng() - 0.5) * 12;
        addBrutalistTower(wx, wz, ww, wd, wh, side, wing === 1 && row < 4 ? 1 : 0);
      }
    }
  }

  // Deep atmospheric vanishing-point colossal megastructure skyline (rich layered Tyrell-scale arcologies — ZERO flat empty portal!)
  const skylineSpecs = [
    // Deep corridor flanking megastructures receding cleanly into nocturnal mist
    { x: -20, z: -175, w: 18, d: 18, h: 78, side: -1 },
    { x: 20,  z: -182, w: 18, d: 18, h: 84, side: 1 },
    { x: -16, z: -215, w: 18, d: 20, h: 98, side: -1 },
    { x: 16,  z: -222, w: 18, d: 20, h: 102, side: 1 },
    { x: -26, z: -248, w: 26, d: 24, h: 118, side: -1 },
    { x: 28,  z: -254, w: 26, d: 24, h: 122, side: 1 },
    // Colossal distant stepped arcology monoliths rising in the center-back misty skyline
    { x: -9,  z: -272, w: 15, d: 18, h: 112, side: -1 },
    { x: 11,  z: -286, w: 16, d: 18, h: 124, side: 1 },
    { x: -38, z: -308, w: 34, d: 28, h: 144, side: -1 },
    { x: 40,  z: -314, w: 34, d: 28, h: 148, side: 1 },
    { x: -1,  z: -318, w: 22, d: 24, h: 142, side: 1 },
  ];
  for (const s of skylineSpecs) {
    addBrutalistTower(s.x, s.z, s.w, s.d, s.h, s.side, 0);
    // Subtle vertical illuminated architectural spire slits on distant skyline monoliths so vanishing point glows with depth!
    pushBeacon(s.x - s.side * (s.w * 0.22), s.h * 0.42, s.z + s.d * 0.52, 0.35, s.h * 0.52, 0.25, s.side < 0 ? 0x1ee2ff : 0xff7038);
    pushBeacon(s.x, s.h * 0.72, s.z + s.d * 0.52, s.w * 0.58, 0.32, 0.25, 0x20e4ff);
  }

  // Monumental Structural Steel Truss Skybridges & Distant Elevated Viaducts spanning the canyon
  const skybridges = [
    { z: -34.0, y: 14.5, span: 35.0, h: 4.8, d: 4.6 },
    { z: -66.0, y: 20.5, span: 37.0, h: 5.2, d: 5.0 },
    { z: -108.0, y: 27.0, span: 40.0, h: 4.4, d: 4.6 },
    { z: -146.0, y: 11.5, span: 44.0, h: 2.2, d: 4.2 }, // Distant lower highway viaduct across the misty canyon!
    { z: -192.0, y: 18.0, span: 48.0, h: 2.4, d: 4.4 }, // Deep upper transit viaduct framing skyline depth!
  ];
  for (const sb of skybridges) {
    // Upper & lower steel box girders
    pushSteel(0, sb.y + sb.h * 0.48, sb.z, sb.span, 0.72, sb.d);
    pushSteel(0, sb.y - sb.h * 0.48, sb.z, sb.span, 0.78, sb.d);
    // Enclosed glazed/concrete bridge transit tube inside truss
    pushCore(0, sb.y, sb.z, sb.span * 0.94, sb.h * 0.76, sb.d * 0.74, 0xa8bad2);
    // Vertical truss posts & diagonal steel X-braces
    for (let sx = -15; sx <= 15; sx += 5) {
      pushSteel(sx, sb.y, sb.z + sb.d * 0.48, 0.38, sb.h, 0.38);
      pushSteel(sx, sb.y, sb.z - sb.d * 0.48, 0.38, sb.h, 0.38);
      if (sx < 15) {
        pushSteel(sx + 2.5, sb.y, sb.z - sb.d * 0.48, 0.26, sb.h * 1.25, 0.26, 0, 0, 0.65);
        pushSteel(sx + 2.5, sb.y, sb.z - sb.d * 0.48, 0.26, sb.h * 1.25, 0.26, 0, 0, -0.65);
      }
    }
    // Underside linear aviation guide strip
    pushBeacon(0, sb.y - sb.h * 0.54, sb.z, sb.span * 0.80, 0.16, 0.24, sb.z < -120 ? 0xff7038 : 0x20e4ff);
  }

  // 5. HERO DIEGETIC LIVE LED EQ BILLBOARDS (Physically Mounted via 3D Steel Chassis & Cantilevered Trusses!)
  const billboardSpecs = [
    // Hero Foreground-Left Panoramic 32-Band Vertical Spectrum Analyzer (elevated cleanly above curb/lamps)
    {
      name: 'hero-left',
      pos: [-13.3, 11.4, -20.0],
      rotY: 0.56,
      w: 7.4,
      h: 12.6,
      cols: 32,
      rows: 48,
      showHud: 1,
      mirrorMode: 0,
      brightness: 1.12,
      wallAnchorX: -16.8,
      seed: 1.1,
    },
    // Hero Foreground-Right Panoramic 32-Band Vertical Spectrum Analyzer
    {
      name: 'hero-right',
      pos: [13.3, 11.8, -23.5],
      rotY: -0.56,
      w: 7.4,
      h: 12.8,
      cols: 32,
      rows: 48,
      showHud: 1,
      mirrorMode: 2,
      brightness: 1.12,
      wallAnchorX: 16.8,
      seed: 2.3,
    },
    // Hero Foreground Wide 48-Band Skybridge Equalizer Display (mounted directly onto Skybridge 1 front girder!)
    {
      name: 'bridge-near',
      pos: [0.0, 14.5, -31.55],
      rotY: 0.0,
      w: 22.8,
      h: 4.5,
      cols: 48,
      rows: 32,
      showHud: 1,
      mirrorMode: 0,
      brightness: 1.14,
      wallAnchorX: 0.0,
      isBridge: true,
      seed: 3.7,
    },
    // Midground Wide 48-Band Skybridge Equalizer Display (mounted onto Skybridge 2 front girder!)
    {
      name: 'bridge-mid',
      pos: [0.0, 20.5, -63.35],
      rotY: 0.0,
      w: 25.0,
      h: 4.8,
      cols: 48,
      rows: 32,
      showHud: 1,
      mirrorMode: 1,
      brightness: 1.10,
      wallAnchorX: 0.0,
      isBridge: true,
      seed: 4.9,
    },
    // Ultrawide 21:9 / 32:9 Flanking Vertical EQ Towers (revealed cleanly on ultrawide monitors!)
    {
      name: 'wing-left',
      pos: [-21.2, 11.8, -11.5],
      rotY: 0.44,
      w: 5.8,
      h: 13.2,
      cols: 28,
      rows: 46,
      showHud: 1,
      mirrorMode: 0,
      brightness: 1.06,
      wallAnchorX: -24.5,
      seed: 5.5,
    },
    {
      name: 'wing-right',
      pos: [21.2, 12.0, -12.0],
      rotY: -0.44,
      w: 5.8,
      h: 13.2,
      cols: 28,
      rows: 46,
      showHud: 1,
      mirrorMode: 2,
      brightness: 1.06,
      wallAnchorX: 24.5,
      seed: 6.7,
    },
    // Secondary Recessed Facade VU-Strip Equalizers creating rhythmic leading lines down the corridor
    { name: 'vu-l1', pos: [-14.2, 11.5, -45.5], rotY: 0.46, w: 4.4, h: 13.5, cols: 24, rows: 42, showHud: 0, mirrorMode: 0, brightness: 1.02, wallAnchorX: -16.8, seed: 7.2 },
    { name: 'vu-r1', pos: [14.2, 12.4, -50.0],  rotY: -0.46, w: 4.6, h: 14.0, cols: 24, rows: 42, showHud: 0, mirrorMode: 2, brightness: 1.02, wallAnchorX: 16.8,  seed: 8.4 },
    { name: 'vu-l2', pos: [-14.6, 15.5, -79.0], rotY: 0.36, w: 5.4, h: 16.0, cols: 24, rows: 40, showHud: 0, mirrorMode: 0, brightness: 0.98, wallAnchorX: -17.2, seed: 9.1 },
    { name: 'vu-r2', pos: [14.6, 16.0, -86.0],  rotY: -0.36, w: 5.4, h: 16.0, cols: 24, rows: 40, showHud: 0, mirrorMode: 2, brightness: 0.98, wallAnchorX: 17.2,  seed: 10.3 },
  ];

  const sharedQuadGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(sharedQuadGeo);
  const billboardMaterials = [];
  const heroBillboardMeshes = [];

  for (const sp of billboardSpecs) {
    // 3D Dark-Steel Cabinet Housing, Bezel Rim, Corner Bumpers & Cantilevered Wall Mounting Trusses
    const sinR = Math.sin(sp.rotY);
    const cosR = Math.cos(sp.rotY);
    // Back chassis sits right behind display surface (local -Z)
    const backOffset = -0.34;
    pushSteel(
      sp.pos[0] + sinR * backOffset,
      sp.pos[1],
      sp.pos[2] + cosR * backOffset,
      sp.w + 0.56,
      sp.h + 0.56,
      0.56,
      0,
      sp.rotY,
      0,
      0x687990
    );
    // Top & bottom proud steel bezel lips
    for (const dy of [-1, 1]) {
      pushSteel(
        sp.pos[0] + sinR * 0.08,
        sp.pos[1] + dy * (sp.h * 0.5 + 0.18),
        sp.pos[2] + cosR * 0.08,
        sp.w + 0.72,
        0.34,
        0.48,
        0,
        sp.rotY,
        0,
        0x8aa0ba
      );
    }
    // Left & right proud steel bezel lips + corner industrial housing bumpers
    for (const dx of [-1, 1]) {
      const lx = dx * (sp.w * 0.5 + 0.18);
      pushSteel(
        sp.pos[0] + cosR * lx + sinR * 0.08,
        sp.pos[1],
        sp.pos[2] - sinR * lx + cosR * 0.08,
        0.34,
        sp.h + 0.56,
        0.48,
        0,
        sp.rotY,
        0,
        0x8aa0ba
      );
      for (const dy of [-1, 1]) {
        const cx = dx * (sp.w * 0.5 + 0.24);
        const cy = dy * (sp.h * 0.5 + 0.24);
        pushSteel(
          sp.pos[0] + cosR * cx + sinR * 0.14,
          sp.pos[1] + cy,
          sp.pos[2] - sinR * cx + cosR * 0.14,
          0.62,
          0.62,
          0.62,
          0,
          sp.rotY,
          0,
          0x9cb2cc
        );
      }
    }

    // Physical cantilevered wall truss struts anchoring side-mounted billboards cleanly into the rear steel chassis!
    if (!sp.isBridge) {
      const anchorX = sp.wallAnchorX;
      const signS = Math.sign(anchorX);
      // Join strictly behind the angled back-chassis face so zero metal pokes through the LED matrix!
      const backJoinX = sp.pos[0] + signS * (sp.w * 0.16);
      const backJoinZ = sp.pos[2] - Math.abs(sinR) * (sp.w * 0.25) - 0.85;
      const midX = (backJoinX + anchorX) * 0.5;
      const strutLen = Math.max(1.8, Math.abs(anchorX - backJoinX) + 0.45);
      for (const dy of [-0.36, 0.0, 0.36]) {
        const sy = sp.pos[1] + dy * sp.h;
        // Horizontal steel I-beam arm bolted from tower concrete pier into rear cabinet chassis
        pushSteel(midX, sy, backJoinZ, strutLen, 0.34, 0.38);
        // Diagonal gusset knee-brace underneath
        pushSteel(midX, sy - 0.95, backJoinZ, strutLen * 0.90, 0.22, 0.24, 0, 0, signS * 0.42);
      }
    }

    // Live GPU EQ Display ShaderMaterial (shares 1x1 plane geometry, unique column/HUD uniforms)
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uEqDataTex: { value: eqDataTex },
        uAudioSpectrumTex: { value: fallbackSpecTex },
        uScaleTex: { value: scaleTex },
        uSpectrumHead: { value: 0 },
        uTime: { value: 0 },
        uColumns: { value: sp.cols },
        uRows: { value: sp.rows },
        uShowScaleHud: { value: sp.showHud },
        uMirrorMode: { value: sp.mirrorMode },
        uBrightness: { value: sp.brightness },
        uTintColor: { value: new THREE.Color(0x28e2ff) },
        uTintStrength: { value: 0 },
        uFogColor: { value: new THREE.Color(FOG_HEX) },
        uFogDensity: { value: 0.0068 },
        uSeed: { value: sp.seed },
      },
      vertexShader: EQ_BILLBOARD_VERTEX,
      fragmentShader: EQ_BILLBOARD_FRAGMENT,
      side: THREE.FrontSide,
      fog: false,
    });
    const mesh = new THREE.Mesh(sharedQuadGeo, mat);
    mesh.name = `eq-billboard-${sp.name}`;
    mesh.position.set(sp.pos[0], sp.pos[1], sp.pos[2]);
    mesh.rotation.y = sp.rotY;
    mesh.scale.set(sp.w, sp.h, 1);
    scene.add(mesh);
    billboardMaterials.push(mat);
    disposables.push(mat);
    if (sp.name === 'hero-left' || sp.name === 'hero-right' || sp.name === 'bridge-near') {
      heroBillboardMeshes.push(mesh);
    }
  }

  // Instantiate all 4 batched architectural InstancedMeshes (ONLY 4 draw calls for the ENTIRE megacity!)
  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  disposables.push(unitBoxGeo);

  const buildInstancedBatch = (items, material) => {
    const mesh = new THREE.InstancedMesh(unitBoxGeo, material, items.length);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      _dummy.position.set(it.x, it.y, it.z);
      _dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
      _dummy.scale.set(it.sx, it.sy, it.sz);
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);
      _tmpCol.setHex(it.tintHex ?? it.colorHex ?? 0xffffff);
      mesh.setColorAt(i, _tmpCol);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    scene.add(mesh);
    return mesh;
  };

  buildInstancedBatch(corePlacements, facadeMat);
  buildInstancedBatch(trimPlacements, concreteTrimMat);
  buildInstancedBatch(steelPlacements, steelMat);

  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
  });
  disposables.push(beaconMat);
  const beaconMesh = buildInstancedBatch(beaconPlacements, beaconMat);
  // Boost HDR beacon brightness cleanly via color multiplier
  for (let i = 0; i < beaconPlacements.length; i++) {
    _tmpCol.setHex(beaconPlacements[i].colorHex).multiplyScalar(1.85);
    beaconMesh.setColorAt(i, _tmpCol);
  }
  if (beaconMesh.instanceColor) beaconMesh.instanceColor.needsUpdate = true;

  // 6. Slow-Sweeping High-Altitude Volumetric Searchlight Cones
  const coneGeo = new THREE.ConeGeometry(9.5, 115, 24, 1, true);
  coneGeo.translate(0, 57.5, 0);
  const coneMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x90d6ff) },
      uIntensity: { value: 0.24 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        float ndv = clamp(abs(dot(normalize(vNormalView), normalize(vViewPos))), 0.0, 1.0);
        float edge = pow(max(0.0001, ndv), 1.9);
        float heightFade = smoothstep(0.0, 0.12, vUv.y) * pow(max(0.0001, 1.0 - vUv.y), 1.55);
        float a = edge * heightFade * uIntensity;
        gl_FragColor = vec4(uColor * (1.15 + edge * 0.75), a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  disposables.push(coneGeo, coneMat);

  const searchlights = [];
  const slSpecs = [
    [-20, 22, -74, 0.0, 0.25],
    [22, 24, -88, 1.7, -0.24],
    [-44, 24, -126, 3.1, 0.22],
    [46, 26, -138, 4.5, -0.24],
    [-16, 38, -210, 1.1, 0.19],
    [18, 40, -218, 3.9, -0.19],
  ];
  for (const [x, y, z, phase, amp] of slSpecs) {
    const m = new THREE.Mesh(coneGeo, coneMat);
    m.position.set(x, y, z);
    m.renderOrder = 5;
    scene.add(m);
    searchlights.push({ mesh: m, phase, amp });
  }

  // 7. Volumetric 3D Raymarched Street Rain-Mist ('street-fog' — moody nocturnal slate-teal haze, ZERO pinkish wall!)
  const streetFog = createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 14, -95],
    size: [190, 38, 220],
    density: 0.48,
    steps: isSoftwareGl ? 10 : 16,
    primaryColor: 0x16324d,
    secondaryColor: 0x0d2138,
    accentColor: 0x266c8e,
    opacity: 0.28,
  });
  scene.add(streetFog.mesh);
  disposables.push(streetFog);

  // 8. Rising Street-Level Steam Plumes from Curb Vents (28 feathered billowing plumes, 1 draw call!)
  const STEAM_COUNT = 28;
  const steamBase = new THREE.PlaneGeometry(1, 1);
  const steamGeo = new THREE.InstancedBufferGeometry();
  steamGeo.index = steamBase.index;
  steamGeo.attributes.position = steamBase.attributes.position;
  steamGeo.attributes.uv = steamBase.attributes.uv;
  steamGeo.instanceCount = STEAM_COUNT;
  steamBase.dispose();

  const steamOrigins = new Float32Array(STEAM_COUNT * 4);
  const steamScales = new Float32Array(STEAM_COUNT * 2);
  for (let i = 0; i < STEAM_COUNT; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = 4.0 - Math.floor(i / 2) * 7.8 + (rng() - 0.5) * 2.5;
    steamOrigins[i * 4] = side * (12.2 + rng() * 1.4);
    steamOrigins[i * 4 + 1] = 0.65;
    steamOrigins[i * 4 + 2] = z;
    steamOrigins[i * 4 + 3] = rng();
    steamScales[i * 2] = 3.2 + rng() * 2.2;
    steamScales[i * 2 + 1] = 5.5 + rng() * 3.8;
  }
  steamGeo.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(steamOrigins, 4));
  steamGeo.setAttribute('aScale', new THREE.InstancedBufferAttribute(steamScales, 2));

  const steamUniforms = {
    tCloudSprite: { value: library.cloudSpriteA },
    uTime: { value: 0 },
    uAudioBass: { value: 0 },
    uWarmAccent: { value: new THREE.Color(0xff5a2c) },
    uCoolAccent: { value: new THREE.Color(0x20e4ff) },
  };
  const steamMat = new THREE.ShaderMaterial({
    uniforms: steamUniforms,
    vertexShader: STEAM_PLUME_VERTEX,
    fragmentShader: STEAM_PLUME_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const steamMesh = new THREE.Mesh(steamGeo, steamMat);
  steamMesh.frustumCulled = false;
  steamMesh.renderOrder = 6;
  scene.add(steamMesh);
  disposables.push(steamGeo, steamMat);

  // 9. Elevated Aerial Traffic Streams (Multi-level receding taillights & headlights, 1 draw call!)
  const TRAFFIC_COUNT = 84;
  const trailBase = new THREE.PlaneGeometry(3.2, 0.24);
  const trafficGeo = new THREE.InstancedBufferGeometry();
  trafficGeo.index = trailBase.index;
  trafficGeo.attributes.position = trailBase.attributes.position;
  trafficGeo.attributes.uv = trailBase.attributes.uv;
  trafficGeo.instanceCount = TRAFFIC_COUNT;
  trailBase.dispose();

  const trafficMeta = new Float32Array(TRAFFIC_COUNT * 4);
  for (let i = 0; i < TRAFFIC_COUNT; i++) {
    const lane = i % 6;
    trafficMeta[i * 4] = rng();
    trafficMeta[i * 4 + 1] = 11.5 + lane * 6.8 + rng() * 2.4;
    trafficMeta[i * 4 + 2] = -36.0 - lane * 34.0 - rng() * 22.0;
    trafficMeta[i * 4 + 3] = lane % 2 === 0 ? 1.0 : -1.0;
  }
  trafficGeo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(trafficMeta, 4));

  const trafficMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAudio: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 aMeta;
      uniform float uTime;
      varying vec2 vUv;
      varying float vDir;
      void main() {
        vUv = uv;
        vDir = aMeta.w;
        float span = 260.0;
        float x = mod(aMeta.x * span + uTime * 10.5 * aMeta.w, span) - span * 0.5;
        vec3 wp = vec3(x + position.x * (1.0 + abs(aMeta.z) * 0.012), aMeta.y + position.y, aMeta.z);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uAudio;
      varying vec2 vUv;
      varying float vDir;
      void main() {
        float head = clamp(vDir > 0.0 ? vUv.x : (1.0 - vUv.x), 0.0, 1.0);
        float streak = pow(max(0.0001, head), 2.4) * max(0.0, 1.0 - abs(vUv.y - 0.5) * 2.0);
        vec3 col = vDir > 0.0 ? vec3(2.3, 0.30, 0.22) : vec3(1.9, 1.65, 1.20);
        gl_FragColor = vec4(col * (1.0 + uAudio * 0.32), streak * 0.90);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const trafficMesh = new THREE.Mesh(trafficGeo, trafficMat);
  trafficMesh.frustumCulled = false;
  trafficMesh.renderOrder = 7;
  scene.add(trafficMesh);
  disposables.push(trafficGeo, trafficMat);

  // 10. 3 Depth-Stratified GPU Instanced Volumetric Rain Layers (1 batched draw call)
  const RAIN_FAR = 7000;
  const RAIN_MID = 8500;
  const RAIN_NEAR = 420;
  const RAIN_TOTAL = RAIN_FAR + RAIN_MID + RAIN_NEAR;

  const rainBase = new THREE.PlaneGeometry(1.0, 1.0);
  const rainGeo = new THREE.InstancedBufferGeometry();
  rainGeo.index = rainBase.index;
  rainGeo.attributes.position = rainBase.attributes.position;
  rainGeo.attributes.uv = rainBase.attributes.uv;
  rainGeo.instanceCount = RAIN_TOTAL;
  rainBase.dispose();

  const rainOffsets = new Float32Array(RAIN_TOTAL * 3);
  const rainSeeds = new Float32Array(RAIN_TOTAL * 3);
  let rIdx = 0;
  // Layer 0: Far mist-caught drizzle
  for (let i = 0; i < RAIN_FAR; i++, rIdx++) {
    rainOffsets[rIdx * 3] = (rng() - 0.5) * 160.0;
    rainOffsets[rIdx * 3 + 1] = rng() * 52.0;
    rainOffsets[rIdx * 3 + 2] = -40.0 - rng() * 130.0;
    rainSeeds[rIdx * 3] = rng();
    rainSeeds[rIdx * 3 + 1] = 0.35 + rng() * 0.35;
    rainSeeds[rIdx * 3 + 2] = 0.0;
  }
  // Layer 1: Midground wind-sheared neon-lit specular rain needles
  for (let i = 0; i < RAIN_MID; i++, rIdx++) {
    rainOffsets[rIdx * 3] = (rng() - 0.5) * 95.0;
    rainOffsets[rIdx * 3 + 1] = rng() * 52.0;
    rainOffsets[rIdx * 3 + 2] = 10.0 - rng() * 78.0;
    rainSeeds[rIdx * 3] = rng();
    rainSeeds[rIdx * 3 + 1] = 0.55 + rng() * 0.45;
    rainSeeds[rIdx * 3 + 2] = 1.0;
  }
  // Layer 2: Foreground soft out-of-focus bokeh drops
  for (let i = 0; i < RAIN_NEAR; i++, rIdx++) {
    rainOffsets[rIdx * 3] = (rng() - 0.5) * 34.0;
    rainOffsets[rIdx * 3 + 1] = rng() * 32.0;
    rainOffsets[rIdx * 3 + 2] = 17.0 - rng() * 20.0;
    rainSeeds[rIdx * 3] = rng();
    rainSeeds[rIdx * 3 + 1] = 0.72 + rng() * 0.28;
    rainSeeds[rIdx * 3 + 2] = 2.0;
  }
  rainGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(rainOffsets, 3));
  rainGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(rainSeeds, 3));

  const rainUniforms = {
    uTime: { value: 0 },
    uWindShear: { value: 0.105 },
    uAudioHigh: { value: 0 },
    uAudioBass: { value: 0 },
    uWarmAccent: { value: new THREE.Color(0xff7230) },
    uCoolAccent: { value: new THREE.Color(0x20e4ff) },
  };
  const rainMat = new THREE.ShaderMaterial({
    uniforms: rainUniforms,
    vertexShader: VOLUMETRIC_RAIN_VERTEX,
    fragmentShader: VOLUMETRIC_RAIN_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const rainMesh = new THREE.Mesh(rainGeo, rainMat);
  rainMesh.frustumCulled = false;
  rainMesh.layers.set(REFLECTION_EXCLUDE_LAYER); // Excluded from planar reflection pass for 60fps @ 5K!
  rainMesh.renderOrder = 9;
  scene.add(rainMesh);
  disposables.push(rainGeo, rainMat);

  return {
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: 45,
    initialTime: 4.2,
    exposure: 1.08,
    chromatic: 0.0014,
    vignette: 0.28,
    grain: 0.014,
    anamorphic: 0.24,
    bloom: { threshold: 1.24, strength: 0.36, radius: 0.38 },
    cameraConfig: { baseDist: 28.0, heroHalfWidth: 19.5, margin: 1.12, minFactor: 0.90, maxFactor: 1.32 },
    // Expose diagnostic metadata for automated temporal EQ motion & geometry audits
    heroBillboards: heroBillboardMeshes,
    eqAnalyzer,
    update({
      ballistics: b,
      camera,
      adaptiveDist,
      yaw,
      pitch,
      dt,
      stageRig,
      audioData,
      audioTextures,
      colorTintHex,
      colorTintStrength,
    }) {
      const rigGlow = stageRig === 2 ? 1.28 : stageRig === 1 ? 1.12 : stageRig === 3 ? 0.56 : 1.0;

      // 1. Update live 64-band ballistic EQ spectrum & floating peak-hold texture
      eqAnalyzer.update(audioData, b, dt);
      eqDataTex.needsUpdate = true;

      const bassPulse = (b.bass * 0.52 + eqAnalyzer.bassEnergy * 0.48) * rigGlow;
      const highShimmer = (b.high * 0.45 + eqAnalyzer.highEnergy * 0.55) * rigGlow;

      // Resolve Top-Bar Color Tray tint cleanly (shifts accent neon/EQ without muddying concrete/sky)
      const tintStr = (colorTintHex && colorTintStrength > 0.001) ? Math.min(1.0, colorTintStrength) : 0.0;
      if (tintStr > 0.001) {
        _tintCol.set(colorTintHex);
      }

      const warmBaseHex = stageRig === 2 ? 0xff3c98 : 0xff7630;
      const coolBaseHex = stageRig === 2 ? 0x1cf2ff : 0x20e4ff;
      facadeUniforms.uWarmAccent.value.setHex(warmBaseHex);
      facadeUniforms.uCoolAccent.value.setHex(coolBaseHex);
      if (tintStr > 0.001) {
        facadeUniforms.uWarmAccent.value.lerp(_tintCol, tintStr * 0.55);
        _tmpCol.setRGB(_tintCol.b * 0.6 + 0.2, _tintCol.g * 0.7 + 0.25, _tintCol.r * 0.6 + 0.35);
        facadeUniforms.uCoolAccent.value.lerp(_tmpCol, tintStr * 0.45);
      }

      // Sync shared accent colors across road, rain, steam, and bounce lights
      roadUniforms.uWarmAccent.value.copy(facadeUniforms.uWarmAccent.value);
      roadUniforms.uCoolAccent.value.copy(facadeUniforms.uCoolAccent.value);
      rainUniforms.uWarmAccent.value.copy(facadeUniforms.uWarmAccent.value);
      rainUniforms.uCoolAccent.value.copy(facadeUniforms.uCoolAccent.value);
      steamUniforms.uWarmAccent.value.copy(facadeUniforms.uWarmAccent.value);
      steamUniforms.uCoolAccent.value.copy(facadeUniforms.uCoolAccent.value);
      warmBounce.color.copy(facadeUniforms.uWarmAccent.value);
      coolBounce.color.copy(facadeUniforms.uCoolAccent.value);
      warmBounce.intensity = (14 + bassPulse * 10) * rigGlow;
      coolBounce.intensity = (16 + highShimmer * 10) * rigGlow;

      // Update sky, arcology facades, wet road, steam, rain, traffic, & searchlights
      sky.uniforms.uTime.value = b.time;
      sky.uniforms.uAudioGlow.value = bassPulse;

      facadeUniforms.uTime.value = b.time;
      facadeUniforms.uAudioBass.value = bassPulse;
      facadeUniforms.uAudioHigh.value = highShimmer;
      facadeUniforms.uRimBoost.value = rigGlow;

      roadUniforms.uTime.value = b.time;
      roadUniforms.uAudioBass.value = bassPulse;
      roadUniforms.uAudioHigh.value = highShimmer;

      steamUniforms.uTime.value = b.time;
      steamUniforms.uAudioBass.value = bassPulse;

      rainUniforms.uTime.value = b.time;
      rainUniforms.uAudioBass.value = bassPulse;
      rainUniforms.uAudioHigh.value = highShimmer;

      trafficMat.uniforms.uTime.value = b.time;
      trafficMat.uniforms.uAudio.value = bassPulse;

      streetFog.uniforms.uTime.value = b.time;
      streetFog.uniforms.uAudioEnergy.value = bassPulse;
      streetFog.uniforms.uOpacity.value = stageRig === 3 ? 0.18 : 0.28;

      coneMat.uniforms.uIntensity.value = (0.20 + bassPulse * 0.14) * (stageRig === 3 ? 0.45 : 1.0);
      for (let i = 0; i < searchlights.length; i++) {
        const sl = searchlights[i];
        sl.mesh.rotation.z = Math.sin(b.slowTime * 0.25 + sl.phase) * sl.amp;
        sl.mesh.rotation.x = Math.cos(b.slowTime * 0.19 + sl.phase * 1.3) * 0.12;
      }

      // Bind live engine spectrum texture + Color Tray uniforms to every diegetic EQ billboard
      const specTex = audioTextures?.spectrum || fallbackSpecTex;
      const specHead = audioTextures?.spectrumHead ?? 0;
      for (let i = 0; i < billboardMaterials.length; i++) {
        const u = billboardMaterials[i].uniforms;
        u.uAudioSpectrumTex.value = specTex;
        u.uSpectrumHead.value = specHead;
        u.uTime.value = b.time;
        u.uTintColor.value.copy(_tintCol);
        u.uTintStrength.value = tintStr;
      }

      // Dignified low-angle cinematic camera framing hero EQ billboards, skybridge & wet street reflection
      const camX = Math.sin(b.slowTime * 0.10) * 1.65 + yaw * 6.8 + b.tremorX * 1.8;
      const camY = 4.5 + Math.cos(b.slowTime * 0.08) * 0.35 + pitch * 3.2 + b.tremorY * 1.6;
      const camZ = 15.2 + (adaptiveDist - 28.0) * 0.52;
      camera.position.set(camX, Math.max(1.8, camY), camZ);
      _lookTarget.set(yaw * 2.6, 11.4 + pitch * 5.2, -88.0);
      camera.lookAt(_lookTarget);

      return {
        anamorphic: 0.24 + eqAnalyzer.bassEnergy * 0.14,
        shockCenterX: 0.5,
        shockCenterY: 0.5,
        shockRadius: 0.0,
        shockStrength: 0.0,
        heatShimmer: 0.0,
        godRayStrength: 0.0,
      };
    },
    preRender(renderer, camera, opts) {
      camera.layers.enable(REFLECTION_EXCLUDE_LAYER);
      reflection.render(renderer, scene, camera, roadMesh, opts);
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}
