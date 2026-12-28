// Sonora — SonoraCinemaEngine (Three.js WebGL2 HDR & GPU Simulation Engine)
// Clean parallel flagship engine tier (`engine: 'cinema3d'`) sitting alongside Canvas 2D and WebGL.
// Features: Multisampled HalfFloat HDR EffectComposer, Selective UnrealBloomPass (threshold > 1.0),
// custom ACES Filmic + Optical Refraction + Chromatic Dispersion + Anti-Banding Film Grain finish pass,
// 4:3-to-32:9 @ 5K aspect-adaptive camera framing, 30-frame hysteresis 60 FPS governor, and strict GPU disposal.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { AudioBallisticsDriver, SCALE_TIERS, extractTriggeredScopeFrame } from './audio-ballistics.js';
import {
  FrameTimeGovernor,
  GpuAutoCalibrator,
  computeAdaptiveCameraDistance,
  isSoftwareRasterizer,
  resolveRenderProfile,
} from './cinema-math.js';
import { createProceduralLibrary } from './procedural-pbr.js';
import { buildCinemaScene, CINEMA_SCENE_MODES } from './cinema-scenes.js';
import {
  acquireSafeWebGL2Context,
  isWebGLContextUsable,
  detectSoftwareWebGLFromContext,
  patchShaderPrecisionFormat,
} from './webgl-context-guard.js';
import {
  REFLECTION_EXCLUDE_LAYER,
  resetPlanarReflectionFrameCount,
  getPlanarReflectionTelemetry,
} from './planar-reflection.js';
import { StudioCameraRig } from './studio-camera-rig.js';
import { disposePbrKitCache } from './pbr-surface-kit.js';
import { getPresetOpticalOverrides } from './preset-sdk.js';
import { getMacroValues } from './preset-macros.js';

export { isSoftwareRasterizer, resolveRenderProfile };

export const VALID_DEBUG_PASSES = Object.freeze(['beauty', 'normals', 'bloom', 'depth', 'fluid', 'beam']);

/**
 * Smart Native Physical Pixel Ratio cap — prevents supersampling above physical
 * monitor pixels on 4K/5K displays while preserving software GL safety caps.
 */
export function computeSmartNativeDpr(rawDpr = 1, viewportWidth = 1920, isSoftwareGl = false) {
  const safeW = Number.isFinite(Number(viewportWidth)) && Number(viewportWidth) > 0 ? Number(viewportWidth) : 1920;
  const safeRaw = Number.isFinite(Number(rawDpr)) && Number(rawDpr) > 0 ? Number(rawDpr) : 1.0;
  if (isSoftwareGl) {
    return Math.min(1.0, Math.max(0.5, safeRaw));
  }
  const cap = safeW >= 3840 ? 1.0 : (safeW >= 3440 ? 1.25 : 1.5);
  return Math.min(Math.max(1.0, safeRaw), cap);
}

const COMPLETION_STATUS_KHR = 0x91B1;

/**
 * Computes gentle vertical FOV collimation and matched pullback distance for ultrawide aspects (> 2.2),
 * preserving 16:9 and narrower viewports verbatim (zero framing drift).
 */
export function computeUltrawideCameraFraming({
  aspect = 16 / 9,
  baseVFovDeg = 42,
  adaptiveDist = 18,
} = {}) {
  const safeAspect = Number.isFinite(Number(aspect)) && Number(aspect) > 0 ? Number(aspect) : 16 / 9;
  const safeBaseFov = Number.isFinite(Number(baseVFovDeg)) && Number(baseVFovDeg) > 0 ? Number(baseVFovDeg) : 42;
  const safeDist = Number.isFinite(Number(adaptiveDist)) && Number(adaptiveDist) > 0 ? Number(adaptiveDist) : 18;
  if (safeAspect <= 2.2) {
    return { vFovDeg: safeBaseFov, adaptiveDist: safeDist, isUltrawide: false, headroomFactor: 1.0 };
  }
  const t = Math.min(1, (safeAspect - 2.2) / (32 / 9 - 2.2));
  const s = t * t * (3 - 2 * t);
  const vFovDeg = safeBaseFov * (1 - 0.075 * s);
  const headroomFactor = (
    Math.tan((safeBaseFov * Math.PI) / 360) / Math.tan((vFovDeg * Math.PI) / 360)
  ) * (1 + 0.065 * s);
  return {
    vFovDeg,
    adaptiveDist: safeDist * headroomFactor,
    isUltrawide: true,
    headroomFactor,
  };
}

function readInitialDebugPass() {
  try {
    if (typeof window === 'undefined' || !window.location?.search) return 'beauty';
    const p = new URLSearchParams(window.location.search).get('debugPass');
    if (p && VALID_DEBUG_PASSES.includes(p.toLowerCase())) return p.toLowerCase();
  } catch {}
  return 'beauty';
}

export const CINEMA_HDR_SANITIZER_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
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
    uniform sampler2D tDiffuse;
    varying vec2 vUv;

    vec3 sanitizeHdrColor(vec3 c) {
      // Apple Silicon / Metal WebGL2 RGBA16F NaN & Inf immunity before UnrealBloomPass mip pyramid
      bool badR = !(c.r == c.r) || abs(c.r) > 65000.0;
      bool badG = !(c.g == c.g) || abs(c.g) > 65000.0;
      bool badB = !(c.b == c.b) || abs(c.b) > 65000.0;
      vec3 clean = vec3(badR ? 0.0 : c.r, badG ? 0.0 : c.g, badB ? 0.0 : c.b);
      return clamp(clean, vec3(0.0), vec3(64.0));
    }

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 safeRgb = sanitizeHdrColor(tex.rgb);
      float safeA = (!(tex.a == tex.a) || abs(tex.a) > 65000.0) ? 1.0 : clamp(tex.a, 0.0, 1.0);
      gl_FragColor = vec4(safeRgb, safeA);
    }
  `,
};

const CINEMA_OPTICAL_FINISH_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    tBloom: { value: null },
    uBloomEnabled: { value: 1.0 },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uExposure: { value: 1.04 },
    uChromatic: { value: 0.0014 },
    uGrain: { value: 0.016 },
    uVignette: { value: 0.28 },
    uAnamorphic: { value: 0.14 },
    uAnamorphicTint: { value: new THREE.Color(0xc8f0ff) },
    uGradeLift: { value: new THREE.Vector3(0.0, 0.0, 0.0) },
    uGradeGain: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
    uGradeSat: { value: 1.0 },
    uShockCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uShockRadius: { value: 0.0 },
    uShockStrength: { value: 0.0 },
    uHeatShimmer: { value: 0.0 },
    uLightMode: { value: 0.0 },
    uGodRayOrigin: { value: new THREE.Vector2(0.5, 0.5) },
    uGodRayStrength: { value: 0.0 },
    uGodRayColor: { value: new THREE.Color(0xffe0b0) },
    uGodRayDecay: { value: 0.90 },
    uTintColor: { value: new THREE.Color(0xffffff) },
    uTintStrength: { value: 0.0 },
    uSchlierenStrength: { value: 0.0 },
    uSchlierenAxisY: { value: 0.50 },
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
    uniform sampler2D tDiffuse;
    uniform sampler2D tBloom;
    uniform float uBloomEnabled;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uExposure;
    uniform float uChromatic;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uAnamorphic;
    uniform vec3 uAnamorphicTint;
    uniform vec3 uGradeLift;
    uniform vec3 uGradeGain;
    uniform float uGradeSat;
    uniform vec2 uShockCenter;
    uniform float uShockRadius;
    uniform float uShockStrength;
    uniform float uHeatShimmer;
    uniform float uLightMode;
    uniform vec2 uGodRayOrigin;
    uniform float uGodRayStrength;
    uniform vec3 uGodRayColor;
    uniform float uGodRayDecay;
    uniform vec3 uTintColor;
    uniform float uTintStrength;
    uniform float uSchlierenStrength;
    uniform float uSchlierenAxisY;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    // Optical HDR soft-knee highlight rolloff (C1-continuous, strictly monotonic, preserves blacks & midtones)
    vec3 opticalHighlightRolloff(vec3 x) {
      const float knee = 8.0;
      const float headroom = 56.0;
      vec3 excess = max(vec3(0.0), x - knee);
      vec3 soft = knee + headroom * (excess / (excess + headroom));
      return mix(x, soft, step(vec3(knee), x));
    }

    // ACES Filmic Tone Mapping (linear HDR -> display linear)
    vec3 acesFilmic(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    vec3 sanitizeHdr(vec3 c) {
      bool badR = !(c.r == c.r) || abs(c.r) > 65000.0;
      bool badG = !(c.g == c.g) || abs(c.g) > 65000.0;
      bool badB = !(c.b == c.b) || abs(c.b) > 65000.0;
      return clamp(vec3(badR ? 0.0 : c.r, badG ? 0.0 : c.g, badB ? 0.0 : c.b), vec3(0.0), vec3(64.0));
    }

    // Exact linear-to-sRGB transfer function (Metal-safe pow floor)
    vec3 linearToSRGB(vec3 c) {
      vec3 safe = max(c, vec3(0.0));
      vec3 lo = safe * 12.92;
      vec3 hi = 1.055 * pow(max(safe, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), safe));
    }

    void main() {
      vec2 uv = vUv;
      float aspect = uResolution.x / max(1.0, uResolution.y);

      // 1. Subtle audio-synced radial shockwave lensing / thermal convection refraction
      if (uShockStrength > 0.0005) {
        vec2 delta = (uv - uShockCenter) * vec2(aspect, 1.0);
        float dist = length(delta);
        float dr = (dist - uShockRadius) * 14.0;
        float ring = exp(-(dr * dr));
        vec2 dir = delta / max(0.001, dist);
        uv -= (dir / vec2(aspect, 1.0)) * ring * uShockStrength;
      }

      if (uHeatShimmer > 0.0005) {
        float cx = (uv.x - 0.5) * aspect * 1.4;
        float centerMask = exp(-(cx * cx)) * smoothstep(0.28, 0.72, uv.y);
        float wave = sin(uv.y * 42.0 - uTime * 3.4 + sin(uv.x * 18.0 + uTime * 0.9)) * 0.5
                   + cos(uv.y * 68.0 - uTime * 4.8) * 0.5;
        uv.x += wave * uHeatShimmer * centerMask;
      }

      if (uSchlierenStrength > 0.0005) {
        float dy = (uv.y - uSchlierenAxisY);
        float jetBand = exp(-(dy * dy) * 34.0) * smoothstep(0.16, 0.34, uv.x) * smoothstep(0.96, 0.68, uv.x);
        float machWave = sin(uv.x * 54.0 - abs(dy) * 38.0 - uTime * 9.5) * 0.6
                       + cos(uv.x * 88.0 + dy * 24.0 - uTime * 14.0) * 0.4;
        uv.y += machWave * uSchlierenStrength * jetBand;
      }

      // 2. Subtle optical edge chromatic dispersion (zero at center, gentle at outer wings)
      vec2 centered = uv - 0.5;
      float edgeSq = dot(centered, centered);
      vec2 caOffset = centered * (uChromatic * edgeSq * 3.6);

      vec3 hdr;
      hdr.r = texture2D(tDiffuse, clamp(uv + caOffset, 0.001, 0.999)).r;
      hdr.g = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).g;
      hdr.b = texture2D(tDiffuse, clamp(uv - caOffset, 0.001, 0.999)).b;

      if (uBloomEnabled > 0.5) {
        hdr += sanitizeHdr(texture2D(tBloom, clamp(uv, 0.001, 0.999)).rgb);
      }

      // 2a. Subtle Anamorphic Horizontal Streak Flares strictly on extreme HDR highlights (> 2.5 luminance)
      if (uAnamorphic > 0.002) {
        vec3 streak = vec3(0.0);
        float texelX = 1.0 / max(320.0, uResolution.x);
        for (int i = 1; i <= 6; i++) {
          float fi = float(i);
          float off = fi * fi * 3.2 * texelX;
          float w = exp(-fi * 0.42);
          vec3 sL = texture2D(tDiffuse, clamp(uv - vec2(off, 0.0), 0.002, 0.998)).rgb;
          vec3 sR = texture2D(tDiffuse, clamp(uv + vec2(off, 0.0), 0.002, 0.998)).rgb;
          float lumL = max(sL.r, max(sL.g, sL.b));
          float lumR = max(sR.r, max(sR.g, sR.b));
          vec3 exL = sL * smoothstep(2.45, 3.6, lumL);
          vec3 exR = sR * smoothstep(2.45, 3.6, lumR);
          streak += (exL + exR) * w;
        }
        hdr += streak * uAnamorphicTint * (uAnamorphic * 0.14);
      }

      // 2b. Lightweight depth/occlusion-aware radial crepuscular ray & corona scatter
      if (uGodRayStrength > 0.001) {
        vec2 deltaRay = (uv - uGodRayOrigin);
        vec2 stepRay = deltaRay * (0.48 / 8.0);
        vec2 rayUv = uv;
        float illumDecay = 1.0;
        vec3 rayAccum = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          rayUv -= stepRay;
          vec3 s = texture2D(tDiffuse, clamp(rayUv, 0.002, 0.998)).rgb;
          float lum = max(s.r, max(s.g, s.b));
          float brightMask = smoothstep(0.62, 1.55, lum);
          rayAccum += s * brightMask * illumDecay;
          illumDecay *= uGodRayDecay;
        }
        float radialFalloff = exp(-length(deltaRay * vec2(aspect * 0.65, 1.0)) * 1.35);
        hdr += (rayAccum / 8.0) * uGodRayColor * uGodRayStrength * (0.35 + 0.65 * radialFalloff);
      }

      // 3. Filmic exposure + optical highlight rolloff + ACES tone mapping + color grading
      hdr = opticalHighlightRolloff(sanitizeHdr(hdr) * uExposure);
      vec3 mapped = acesFilmic(hdr);
      mapped = max(vec3(0.0), mapped * uGradeGain + uGradeLift);
      float lumPost = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
      mapped = clamp(mix(vec3(lumPost), mapped, uGradeSat), 0.0, 1.0);

      // 3b. Optional Top-Bar Color Tray tint (luminance-preserving so deep blacks never wash out)
      if (uTintStrength > 0.001) {
        float tintMask = smoothstep(0.025, 0.30, lumPost) * (1.0 - smoothstep(0.88, 1.0, lumPost) * 0.45);
        vec3 tinted = mapped * mix(vec3(1.0), uTintColor * 1.18, 0.78) + uTintColor * (lumPost * 0.14);
        float tLum = max(0.0001, dot(tinted, vec3(0.2126, 0.7152, 0.0722)));
        tinted *= clamp(lumPost / tLum, 0.72, 1.28);
        mapped = clamp(mix(mapped, tinted, uTintStrength * tintMask), 0.0, 1.0);
      }

      // 4. Restrained aspect-compensated cinema vignette
      vec2 vigP = (vUv - 0.5) * vec2(min(1.5, aspect * 0.72), 1.0);
      float vig = 1.0 - dot(vigP, vigP) * uVignette;
      mapped *= clamp(vig, 0.62, 1.0);

      // 5. Convert to sRGB + sub-LSB triangular filmic dithering + fine luminance-weighted film grain
      vec3 srgb = linearToSRGB(mapped);
      float luma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
      float frameSeed = fract(uTime * 17.3) * 100.0;
      float r1 = hash12(gl_FragCoord.xy + frameSeed);
      float r2 = hash12(gl_FragCoord.xy + vec2(37.1, 17.9) + frameSeed * 0.73);
      float triDither = (r1 + r2 - 1.0) / 255.0;
      float n = (hash12(gl_FragCoord.xy + vec2(73.7, 41.3) + frameSeed * 1.13) - 0.5) * 2.0;
      float grainMask = (1.0 - smoothstep(0.55, 1.0, luma)) * 0.75 + 0.25;
      srgb = clamp(srgb + triDither + n * uGrain * grainMask, 0.0, 1.0);

      if (uLightMode > 0.5) {
        srgb = clamp(srgb * 1.03 + 0.008, 0.0, 1.0);
      }

      gl_FragColor = vec4(srgb, 1.0);
    }
  `,
};

function createWorldNormalAovMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: `
      varying vec3 vWorldN;
      void main() {
        vec3 n = normal;
        vec4 localPos = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          n = mat3(instanceMatrix) * n;
          localPos = instanceMatrix * localPos;
        #endif
        vWorldN = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * modelViewMatrix * localPos;
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec3 vWorldN;
      void main() {
        vec3 n = normalize(vWorldN) * 0.5 + 0.5;
        gl_FragColor = vec4(n, 1.0);
      }
    `,
  });
}

function createLinearDepthAovMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uNear: { value: 0.25 },
      uFar: { value: 45.0 },
    },
    vertexShader: `
      varying float vViewZ;
      void main() {
        vec4 localPos = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
        #endif
        vec4 mv = modelViewMatrix * localPos;
        vViewZ = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uNear;
      uniform float uFar;
      varying float vViewZ;
      void main() {
        float d = clamp((vViewZ - uNear) / max(0.01, uFar - uNear), 0.0, 1.0);
        float inv = 1.0 - pow(max(1e-5, d), 0.65);
        gl_FragColor = vec4(vec3(inv), 1.0);
      }
    `,
  });
}

function createAovBlitMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      tTex: { value: null },
      tBase: { value: null },
      uMode: { value: 0 }, // 0: direct tone-mapped HDR texture (beam/fluid), 1: isolated bloom diff (tTex - tBase)
      uExposure: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D tTex;
      uniform sampler2D tBase;
      uniform int uMode;
      uniform float uExposure;
      varying vec2 vUv;

      vec3 acesFilmic(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }
      vec3 linearToSRGB(vec3 c) {
        vec3 safe = max(c, vec3(0.0));
        vec3 lo = safe * 12.92;
        vec3 hi = 1.055 * pow(max(safe, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055;
        return mix(lo, hi, step(vec3(0.0031308), safe));
      }

      void main() {
        vec3 c;
        if (uMode == 1) {
          // Isolated HDR bloom-only contribution (post-bloom minus pre-bloom linear HDR)
          vec3 withBloom = texture2D(tTex, vUv).rgb;
          vec3 preBloom = texture2D(tBase, vUv).rgb;
          c = max(vec3(0.0), withBloom - preBloom) * 2.2;
        } else if (uMode == 2) {
          // Raw beam phosphor persistence FBO: tone-map linear HDR to sRGB clearly
          c = max(vec3(0.0), texture2D(tTex, vUv).rgb) * uExposure;
        } else {
          // Fluid velocity/scalar visualization
          vec4 f = texture2D(tTex, vUv);
          c = abs(f.rgb) * 1.15;
        }
        gl_FragColor = vec4(linearToSRGB(acesFilmic(c)), 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
}

// Software WebGL detection is now performed directly on the acquired WebGL2 context
// inside webgl-context-guard.js (zero sacrificial probe context / WEBGL_lose_context churn).

/**
 * Non-blocking 5-slot hardware GPU timer query ring buffer (TIME_ELAPSED_EXT).
 * Supports WebGL2 EXT_disjoint_timer_query_webgl2 and WebGL1 EXT_disjoint_timer_query.
 * Never stalls waiting for QUERY_RESULT_AVAILABLE; discards in-flight samples on GPU_DISJOINT_EXT.
 */
export class GpuTimerQueryRing {
  constructor(gl = null, { capacity = 5, disabled = false, emaAlpha = 0.2 } = {}) {
    this.capacity = Math.max(1, capacity | 0);
    this.emaAlpha = Math.max(0.05, Math.min(1.0, Number(emaAlpha) || 0.2));
    this.gl = null;
    this.ext = null;
    this.isWebGL2 = false;
    this.supported = false;
    this.disabled = Boolean(disabled);
    this._pending = [];
    this._activeQuery = null;
    this.gpuMs = 0;
    this.lastRawGpuMs = 0;
    this.cpuMs = 0;
    this.hasSample = false;
    this.timingSource = 'cpu-ema';
    this.disjointCount = 0;
    this.skippedFullCount = 0;
    if (gl) this.attach(gl, { disabled });
  }

  attach(gl, { disabled = false } = {}) {
    this.reset();
    this.gl = gl || null;
    this.disabled = Boolean(disabled);
    this.ext = null;
    this.isWebGL2 = false;
    this.supported = false;
    if (!gl || this.disabled) return false;
    try {
      const ext2 = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (ext2 && typeof gl.createQuery === 'function' && typeof gl.beginQuery === 'function' && typeof gl.getQueryParameter === 'function') {
        this.ext = ext2;
        this.isWebGL2 = true;
        this.supported = true;
        return true;
      }
      const ext1 = gl.getExtension('EXT_disjoint_timer_query');
      if (ext1 && typeof ext1.createQueryEXT === 'function' && typeof ext1.beginQueryEXT === 'function' && typeof ext1.getQueryObjectEXT === 'function') {
        this.ext = ext1;
        this.isWebGL2 = false;
        this.supported = true;
        return true;
      }
    } catch {}
    return false;
  }

  get pendingCount() {
    return this._pending.length;
  }

  _deleteQuery(q) {
    if (!q || !this.gl || !this.ext) return;
    try {
      if (this.isWebGL2) this.gl.deleteQuery?.(q);
      else this.ext.deleteQueryEXT?.(q);
    } catch {}
  }

  poll() {
    if (!this.supported || !this.gl || !this.ext) return;
    const gl = this.gl;
    const ext = this.ext;
    let disjoint = false;
    try {
      disjoint = Boolean(gl.getParameter(ext.GPU_DISJOINT_EXT));
    } catch {}
    if (disjoint) {
      this.disjointCount += 1;
      for (let i = 0; i < this._pending.length; i++) this._deleteQuery(this._pending[i]);
      this._pending.length = 0;
      return;
    }

    const availEnum = this.isWebGL2 ? gl.QUERY_RESULT_AVAILABLE : ext.QUERY_RESULT_AVAILABLE_EXT;
    const resultEnum = this.isWebGL2 ? gl.QUERY_RESULT : ext.QUERY_RESULT_EXT;
    while (this._pending.length > 0) {
      const q = this._pending[0];
      let available = false;
      try {
        available = Boolean(this.isWebGL2
          ? gl.getQueryParameter(q, availEnum)
          : ext.getQueryObjectEXT(q, availEnum));
      } catch {
        this._pending.shift();
        this._deleteQuery(q);
        continue;
      }
      if (!available) break;
      this._pending.shift();
      let ns = 0;
      try {
        ns = Number(this.isWebGL2
          ? gl.getQueryParameter(q, resultEnum)
          : ext.getQueryObjectEXT(q, resultEnum));
      } catch {}
      this._deleteQuery(q);
      const ms = ns * 1e-6;
      if (Number.isFinite(ms) && ms >= 0 && ms < 2000) {
        this.lastRawGpuMs = ms;
        const a = this.emaAlpha;
        this.gpuMs = this.hasSample ? (this.gpuMs * (1 - a) + ms * a) : ms;
        this.hasSample = true;
        this.timingSource = 'gpu-timer';
      }
    }
  }

  begin() {
    this.poll();
    if (!this.supported || !this.gl || !this.ext || this._activeQuery) return false;
    if (this._pending.length >= this.capacity) {
      this.skippedFullCount += 1;
      return false;
    }
    try {
      const q = this.isWebGL2 ? this.gl.createQuery() : this.ext.createQueryEXT();
      if (!q) return false;
      if (this.isWebGL2) this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
      else this.ext.beginQueryEXT(this.ext.TIME_ELAPSED_EXT, q);
      this._activeQuery = q;
      return true;
    } catch {
      return false;
    }
  }

  end() {
    if (!this._activeQuery || !this.gl || !this.ext) return false;
    const q = this._activeQuery;
    this._activeQuery = null;
    try {
      if (this.isWebGL2) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      else this.ext.endQueryEXT(this.ext.TIME_ELAPSED_EXT);
      this._pending.push(q);
      return true;
    } catch {
      this._deleteQuery(q);
      return false;
    }
  }

  recordCpu(cpuMs) {
    if (!Number.isFinite(cpuMs) || cpuMs < 0) return;
    const a = this.emaAlpha;
    this.cpuMs = this.cpuMs > 0 ? (this.cpuMs * (1 - a) + cpuMs * a) : cpuMs;
    if (!this.hasSample) this.timingSource = 'cpu-ema';
  }

  getMetricMs() {
    return this.timingSource === 'gpu-timer' ? this.gpuMs : this.cpuMs;
  }

  reset() {
    if (this._activeQuery) {
      try {
        if (this.isWebGL2) this.gl?.endQuery?.(this.ext?.TIME_ELAPSED_EXT);
        else this.ext?.endQueryEXT?.(this.ext?.TIME_ELAPSED_EXT);
      } catch {}
      this._deleteQuery(this._activeQuery);
      this._activeQuery = null;
    }
    for (let i = 0; i < this._pending.length; i++) this._deleteQuery(this._pending[i]);
    this._pending.length = 0;
    this.gpuMs = 0;
    this.lastRawGpuMs = 0;
    this.hasSample = false;
    this.timingSource = 'cpu-ema';
  }
}

export class SonoraCinemaEngine {
  constructor(hostEl, options = {}) {
    this.hostEl = hostEl;
    this.offscreen = Boolean(options.offscreen);
    this._fixedWidth = options.width || 448;
    this._fixedHeight = options.height || 252;

    this.mode = 'caldera-infrasound';
    this.active = false;
    this.isMounted = false;
    this._mountSeq = 0;
    this.supported = true;
    this.isLight = false;
    this.showEqLine = true;
    this.quality = 1.5;
    this.stageExposure = 1.04;
    this.stageBloom = 1.0;
    this.stageRig = 0;
    this.colorTintHex = null;
    this.colorTintStrength = 0;
    this.eqLineStyle = 'off';

    this.canvas = null;
    this.renderer = null;
    this.composer = null;
    this.renderPass = null;
    this.sanitizerPass = null;
    this.bloomPass = null;
    this.finishPass = null;
    this.hdrTarget = null;
    this.library = null;
    this.camera = null;
    this.scene = null;
    this.sceneController = null;

    this.isSoftwareGl = false;
    this._requestedRenderProfile = (options.renderProfile === 'reference-unleashed' || options.renderProfile === 'ci-software')
      ? options.renderProfile
      : null;
    this.renderProfile = this._requestedRenderProfile || 'reference-unleashed';
    this.effectiveSoftwareGl = (this.renderProfile === 'ci-software');
    this.governor = null;
    this.timerRing = new GpuTimerQueryRing(null, { capacity: 5 });
    this.gpuCalibrator = new GpuAutoCalibrator();
    this.gpuCalibrator.load();
    this._calibratedSamplesSinceSave = 0;
    this._gpuRendererName = 'unknown-gpu';
    this._gpuVendorName = 'unknown-vendor';
    this._lastCalTimingSource = 'cpu-ema';
    this._presetId = null;
    this._calCtxScratch = {
      renderer: 'unknown-gpu',
      vendor: 'unknown-vendor',
      viewportWidth: 1920,
      viewportHeight: 1080,
      dpr: 1,
      timingSource: 'cpu-ema',
    };
    this._calSampleMeta = {
      timingSource: 'cpu-ema',
      presetId: null,
      engine: 'cinema3d',
      tier: 'cinema3d',
      drawCalls: 0,
      sceneDrawCalls: 0,
      triangles: 0,
      cpuMs: 0,
      wallMs: 0,
      qualityLevel: 0,
    };
    this._ultra120Meta = {
      timingSource: 'cpu-ema',
      viewportWidth: 0,
      sampleCount: 0,
      p95Ms: 0,
      avgMs: 0,
    };
    this._scopeInfoScratch = {
      triggered: false,
      isMono: false,
      effectiveIdle: 0,
      signalRms: 0,
    };
    this._camDistOpts = {
      baseDist: 18,
      vFovDeg: 42,
      aspect: 16 / 9,
      heroHalfWidth: 6.2,
      margin: 1.14,
      minFactor: 0.94,
      maxFactor: 1.46,
    };
    this._sceneUpdateOpts = {
      ballistics: null,
      camera: null,
      adaptiveDist: 18,
      yaw: 0,
      pitch: 0,
      pixelRatio: 1,
      aspect: 16 / 9,
      dt: 0.01667,
      stageRig: 0,
      ballisticsMode: 'precision',
      phosphorDecayMul: 1,
      pointer: null,
      audioTextures: null,
      audioData: null,
      qualityTier: 0,
      colorTintHex: null,
      colorTintStrength: 0,
      showEqLine: true,
      eqLineStyle: 'off',
      resolutionWidth: 1,
      resolutionHeight: 1,
    };
    this._preRenderOpts = {
      qualityTier: 0,
      isSoftwareGl: false,
      aspect: 16 / 9,
      dt: 0.01667,
      time: 0,
      audioTextures: null,
      ballistics: null,
      phosphorDecayMul: 1,
    };
    this.ballistics = new AudioBallisticsDriver(SCALE_TIERS.TIER_1_COSMIC);

    // Smooth pointer parallax, drag orbit, and fluid wake UV/velocity (zero allocations)
    this.camYaw = 0;
    this.camPitch = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;
    this.hoverX = 0;
    this.hoverY = 0;
    this.pointerU = 0.5;
    this.pointerV = 0.5;
    this.pointerDu = 0;
    this.pointerDv = 0;
    this.pointerActive = 0;
    this._pointerState = { u: 0.5, v: 0.5, du: 0, dv: 0, active: 0 };
    this._onPointerMove = null;
    this._onPointerUp = null;
    this._onHoverMove = null;
    this._onCameraOffsetChange = null;
    this.cameraRig = new StudioCameraRig({ onOffsetChange: null });
    this._activeReflectionPasses = 0;
    this._lastEffectiveWidth = 0;
    this._lastEffectiveHeight = 0;

    // Software WebGL non-starving pacing
    this._softBusy = false;
    this._softSyncTimer = 0;
    this._lastFrameTs = 0;
    this._lastData = null;
    this._activeDpr = 1;
    this._activeBloomScale = 1;
    this._lastWidth = 1;
    this._lastHeight = 1;

    this.targetFps = 0;
    this.hdrFloatSupported = true;
    this._contextLost = false;
    this.contextLossCount = 0;
    this._onContextLost = null;
    this._onContextRestored = null;

    // Ultrawide framing cache (projection matrix updates ONLY when aspect or baseVFovDeg changes)
    this._lastFramingAspect = -1;
    this._lastFramingBaseFov = -1;
    this._lastFraming = { vFovDeg: 42, adaptiveDist: 18, isUltrawide: false, headroomFactor: 1.0 };

    // Non-blocking KHR_parallel_shader_compile background program warm-up state
    this._khrParallelCompile = null;
    this._shaderPrewarmQueue = [];
    this._shaderPrewarmDone = new Set();
    this._shaderPrewarmInflight = null;
    this._shaderPrewarmFinalized = 0;
    this._shaderPrewarmActive = false;
    this._shaderPrewarmScratchCam = null;

    // AOV diagnostic pass state (?debugPass=beauty|normals|bloom|depth|fluid|beam)
    this.debugPass = readInitialDebugPass();
    this._normalAovMat = null;
    this._depthAovMat = null;
    this._aovBlitMat = null;
    this._aovScene = null;
    this._aovCam = null;
    this._aovQuadGeo = null;
    this._bloomAovBaseRT = null;

    // Zero-allocation GPU audio DataTextures (256x32 rolling spectrogram + 1024x2 stereo triggered waveform)
    this._specBuf = new Uint8Array(256 * 32 * 4);
    this._specRow = 0;
    this._waveL = new Float32Array(1024);
    this._waveR = new Float32Array(1024);
    this._waveRGBA = new Float32Array(1024 * 2 * 4);
    this._triggerHoldoff = { lastTriggerIdx: 0, triggered: false };
    this.audioSpectrumTex = null;
    this.scopeWaveTex = null;
    this._audioTexBundle = {
      spectrumTex: null,
      scopeWaveTex: null,
      spectrumHead: 0,
      waveL: this._waveL,
      waveR: this._waveR,
      triggered: false,
      isMono: false,
    };

    this._snapFallback = {
      freqMain: new Uint8Array(256).fill(86),
      timeL: new Float32Array(1024),
      timeR: new Float32Array(1024),
      bass: 0.42,
      mid: 0.34,
      high: 0.26,
      rmsLin: 0.14,
    };
  }

  setDebugPass(pass = 'beauty') {
    const clean = String(pass || 'beauty').toLowerCase();
    this.debugPass = VALID_DEBUG_PASSES.includes(clean) ? clean : 'beauty';
    return this.debugPass;
  }

  setQuality(scale) {
    this.quality = Math.max(0.5, Math.min(2.5, Number(scale) || 1.5));
    if (this.isMounted) this.resize();
  }

  setTheme(isLight) {
    this.isLight = Boolean(isLight);
    if (this.finishPass) {
      this.finishPass.uniforms.uLightMode.value = this.isLight ? 1.0 : 0.0;
    }
  }

  setShowEqLine(flag) {
    this.showEqLine = flag !== false;
  }

  setEqLineStyle(style = 'off') {
    this.eqLineStyle = String(style || 'off');
    return this.eqLineStyle;
  }

  setColorTint(hex = null, strength = 0) {
    const s = hex ? Math.max(0, Math.min(0.85, Number(strength) || 0)) : 0;
    this.colorTintHex = s > 0.001 ? hex : null;
    this.colorTintStrength = s;
    if (this.finishPass) {
      if (this.colorTintHex) {
        this.finishPass.uniforms.uTintColor.value.set(this.colorTintHex);
      } else {
        this.finishPass.uniforms.uTintColor.value.setHex(0xffffff);
      }
      this.finishPass.uniforms.uTintStrength.value = this.colorTintStrength;
    }
    return { hex: this.colorTintHex, strength: this.colorTintStrength };
  }

  invokeSceneAction(action, payload) {
    if (typeof this.sceneController?.onAction === 'function') {
      return this.sceneController.onAction(action, payload);
    }
    return null;
  }

  get onCameraOffsetChange() {
    return this._onCameraOffsetChange;
  }

  set onCameraOffsetChange(fn) {
    this._onCameraOffsetChange = typeof fn === 'function' ? fn : null;
    if (this.cameraRig) {
      this.cameraRig.onOffsetChange = this._onCameraOffsetChange;
    }
  }

  resetCameraView(animated = true) {
    if (!this.cameraRig) return false;
    this.cameraRig.resetView(animated);
    return true;
  }

  setBallisticsMode(mode) {
    return this.ballistics.setResponseMode(mode);
  }

  setTargetFps(fps = 0) {
    this.targetFps = Number(fps) || 0;
    if (this.governor) this.governor.setTargetFps(this.targetFps);
  }

  setStageLighting(exposure = 1.04, bloom = 1.0, rig = 0) {
    const expNum = Number(exposure);
    const blmNum = Number(bloom);
    this.stageExposure = Number.isFinite(expNum) ? Math.max(0.5, Math.min(2.0, expNum)) : 1.04;
    this.stageBloom = Number.isFinite(blmNum) ? Math.max(0.0, Math.min(2.0, blmNum)) : 1.0;
    this.stageRig = Number(rig) || 0;
    if (this.renderer) {
      this.renderer.toneMappingExposure = this.stageExposure;
    }
    if (this.bloomPass) {
      this.bloomPass.enabled = this.stageBloom > 0.001;
    }
  }

  _detectGpuInfo(gl) {
    if (!gl) return;
    let renderer = '';
    let vendor = '';
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
        vendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '');
      }
    } catch {}
    if (!renderer) {
      try { renderer = String(gl.getParameter(gl.RENDERER) || ''); } catch {}
    }
    if (!vendor) {
      try { vendor = String(gl.getParameter(gl.VENDOR) || ''); } catch {}
    }
    this._gpuRendererName = renderer.trim() || 'unknown-gpu';
    this._gpuVendorName = vendor.trim() || 'unknown-vendor';
  }

  _syncGpuCalibratorContext() {
    if (!this.gpuCalibrator) return;
    const timingSource = this.timerRing?.timingSource || 'cpu-ema';
    this._lastCalTimingSource = timingSource;
    const ctx = this._calCtxScratch;
    ctx.renderer = this._gpuRendererName;
    ctx.vendor = this._gpuVendorName;
    ctx.viewportWidth = this._lastWidth > 0 ? this._lastWidth : 1920;
    ctx.viewportHeight = this._lastHeight > 0 ? this._lastHeight : 1080;
    ctx.dpr = this._activeDpr > 0 ? this._activeDpr : 1;
    ctx.timingSource = timingSource;
    this.gpuCalibrator.setContext(ctx);
  }

  _initRenderer() {
    const glAttrs = {
      powerPreference: 'high-performance',
      antialias: false, // Handled by multisampled HalfFloat HDR render target
      alpha: false,
      stencil: false,
      depth: true,
      preserveDrawingBuffer: this.offscreen,
    };
    let canvas = null;
    let gl = null;
    let isSoftwareGl = false;

    try {
      const directCanvas = document.createElement('canvas');
      if (this.offscreen) {
        directCanvas.width = this._fixedWidth;
        directCanvas.height = this._fixedHeight;
      }
      const directGl = typeof directCanvas.getContext === 'function'
        ? directCanvas.getContext('webgl2', glAttrs)
        : null;
      if (isWebGLContextUsable(directGl)) {
        patchShaderPrecisionFormat(directGl);
        canvas = directCanvas;
        gl = directGl;
        isSoftwareGl = detectSoftwareWebGLFromContext(directGl);
      }
    } catch {}

    if (!gl) {
      const acquired = acquireSafeWebGL2Context(
        () => {
          const c = document.createElement('canvas');
          if (this.offscreen) {
            c.width = this._fixedWidth;
            c.height = this._fixedHeight;
          }
          return c;
        },
        glAttrs
      );

      if (!acquired) {
        return false;
      }
      canvas = acquired.canvas;
      gl = acquired.gl;
      isSoftwareGl = acquired.isSoftwareGl;
    }

    this.isSoftwareGl = isSoftwareGl;
    const search = typeof window !== 'undefined' ? (window.location?.search || '') : '';
    this.renderProfile = this._requestedRenderProfile
      || resolveRenderProfile({ gl, isSoftwareGl: this.isSoftwareGl, search });
    this.effectiveSoftwareGl = (this.renderProfile === 'ci-software');
    this.governor = new FrameTimeGovernor({
      isSoftwareGl: this.effectiveSoftwareGl,
      mode: this.effectiveSoftwareGl ? 'ci-software' : 'unleashed',
    });
    if (this.targetFps > 0) this.governor.setTargetFps(this.targetFps);

    if (!this.offscreen) {
      canvas.id = 'stageCinema3D';
      canvas.setAttribute('data-testid', 'cinema3d-canvas');
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.style.display = 'block';
      if (this.hostEl) {
        this.hostEl.innerHTML = '';
        this.hostEl.appendChild(canvas);
      }
    }
    this.canvas = canvas;

    const renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      context: gl,
      powerPreference: 'high-performance',
      antialias: false, // Handled by multisampled HalfFloat HDR render target
      alpha: false,
      stencil: false,
      depth: true,
      preserveDrawingBuffer: this.offscreen,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = this.stageExposure;
    renderer.shadowMap.enabled = false; // Directional + volumetric + HDR lighting avoids expensive PCF shadow passes at 5K
    renderer.info.autoReset = false;
    this.renderer = renderer;

    // Explicit HDR color buffer capability check (prevents black HDR render targets on software WebGL)
    const activeGl = renderer.getContext();
    const hasColorFloat = Boolean(
      activeGl && (
        activeGl.getExtension('EXT_color_buffer_float')
        || activeGl.getExtension('EXT_color_buffer_half_float')
        || activeGl.getExtension('OES_texture_half_float')
      )
    );
    this.hdrFloatSupported = hasColorFloat;
    this.timerRing.attach(activeGl, { disabled: this.isSoftwareGl });
    this._detectGpuInfo(activeGl);
    this._khrParallelCompile = null;
    if (activeGl && typeof activeGl.getExtension === 'function') {
      try {
        this._khrParallelCompile = activeGl.getExtension('KHR_parallel_shader_compile') || null;
      } catch {}
    }

    // Build shared procedural PBR & volumetric texture library + HDR PMREM environment once
    this.library = createProceduralLibrary(renderer);

    // Camera with locked vertical FOV (adjusted per scene)
    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.25, 600);
    this.camera.layers.enable(REFLECTION_EXCLUDE_LAYER);
    this.scene = new THREE.Scene();

    // Multisampled HalfFloat HDR RenderTarget (4x MSAA on hardware GPUs; graceful UnsignedByte fallback if float FBO unsupported)
    const initWidth = this.offscreen
      ? this._fixedWidth
      : Math.max(320, Math.round(this.hostEl?.getBoundingClientRect?.().width || window.innerWidth || 1440));
    const initHeight = this.offscreen
      ? this._fixedHeight
      : Math.max(180, Math.round(this.hostEl?.getBoundingClientRect?.().height || window.innerHeight || 900));
    this._lastWidth = initWidth;
    this._lastHeight = initHeight;
    const initDpr = this.offscreen ? 1 : (window.devicePixelRatio || 1);
    const budget = this.governor.getBudget(initDpr, this.quality, initWidth);
    this._activeDpr = this.offscreen
      ? 1.0
      : computeSmartNativeDpr(budget.dpr, initWidth, this.effectiveSoftwareGl);
    const initPhysW = Math.max(1, Math.round(initWidth * this._activeDpr));
    const initPhysH = Math.max(1, Math.round(initHeight * this._activeDpr));
    this._lastEffectiveWidth = initPhysW;
    this._lastEffectiveHeight = initPhysH;
    this._syncGpuCalibratorContext();
    const targetSamples = (!this.offscreen && !this.effectiveSoftwareGl && this.hdrFloatSupported) ? 4 : 0;
    this.hdrTarget = new THREE.WebGLRenderTarget(1024, 576, {
      type: this.hdrFloatSupported ? THREE.HalfFloatType : THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      samples: targetSamples,
      depthBuffer: true,
      stencilBuffer: false,
    });

    this.composer = new EffectComposer(renderer, this.hdrTarget);
    this.renderPass = new RenderPass(this.scene, this.camera);
    const origRenderPassFn = this.renderPass.render;
    const selfEngine = this;
    this.renderPass.render = function renderPassMeasured(ren, writeBuffer, readBuffer, deltaTime, maskActive) {
      const c0 = selfEngine.renderer.info.render.calls;
      const res = origRenderPassFn.call(this, ren, writeBuffer, readBuffer, deltaTime, maskActive);
      selfEngine._lastSceneDrawCalls = Math.max(0, selfEngine.renderer.info.render.calls - c0);
      return res;
    };
    this.composer.addPass(this.renderPass);

    // Selective HDR UnrealBloomPass with INLINE pre-bloom RGBA16F NaN/Inf & [0.0, 64.0] sanitizer
    // injected directly into its half-res high-pass filter (strictly <= 0.5x physical viewport)
    const initMaxHalfW = Math.max(64, Math.round(initPhysW * 0.5));
    const initMaxHalfH = Math.max(64, Math.round(initPhysH * 0.5));
    const initBloomScale = Math.min(1.0, this.offscreen ? 0.5 : budget.bloomScale);
    const initBloomW = Math.min(initMaxHalfW * 2, Math.max(128, Math.floor(initPhysW * initBloomScale)));
    const initBloomH = Math.min(initMaxHalfH * 2, Math.max(128, Math.floor(initPhysH * initBloomScale)));
    const baseThresh = this.hdrFloatSupported ? 1.38 : 0.72;
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(initBloomW, initBloomH),
      0.38, // strength
      0.38, // radius (tight optical halo, zero full-screen milky bleed)
      baseThresh
    );
    if (this.bloomPass.materialHighPassFilter?.fragmentShader) {
      this.bloomPass.materialHighPassFilter.fragmentShader = this.bloomPass.materialHighPassFilter.fragmentShader.replace(
        'vec4 texel = clamp( texture2D( tDiffuse, vUv ), 0.0, 65504.0 );',
        `vec4 rawTexel = texture2D( tDiffuse, vUv );
			bool _bR = !(rawTexel.r == rawTexel.r) || abs(rawTexel.r) > 65000.0;
			bool _bG = !(rawTexel.g == rawTexel.g) || abs(rawTexel.g) > 65000.0;
			bool _bB = !(rawTexel.b == rawTexel.b) || abs(rawTexel.b) > 65000.0;
			vec3 _clean = clamp(vec3(_bR ? 0.0 : rawTexel.r, _bG ? 0.0 : rawTexel.g, _bB ? 0.0 : rawTexel.b), vec3(0.0), vec3(64.0));
			float _safeA = (!(rawTexel.a == rawTexel.a) || abs(rawTexel.a) > 65000.0) ? 1.0 : clamp(rawTexel.a, 0.0, 1.0);
			vec4 texel = vec4(_clean, _safeA);`
      );
      this.bloomPass.materialHighPassFilter.needsUpdate = true;
      this._bloomSanitizerInjected = true;
    }

    // Full 5-mip HDR UnrealBloomPass pyramid with inline tBloom composite in finishPass
    this._configureBloomPyramid(5, { forceRebuild: true });

    this.bloomPass.render = function renderUnleashedBloom(ren, writeBuffer, readBuffer, deltaTime, maskActive) {
      ren.getClearColor(this._oldClearColor);
      this._oldClearAlpha = ren.getClearAlpha();
      const oldAutoClear = ren.autoClear;
      ren.autoClear = false;
      ren.setClearColor(this.clearColor, 0);

      if (maskActive) ren.state.buffers.stencil.setTest(false);

      if (this.renderToScreen) {
        this._fsQuad.material = this._basic;
        this._basic.map = readBuffer.texture;
        ren.setRenderTarget(null);
        ren.clear();
        this._fsQuad.render(ren);
      }

      // (a) High-pass bright extraction into renderTargetBright (1 draw)
      this.highPassUniforms['tDiffuse'].value = readBuffer.texture;
      this.highPassUniforms['luminosityThreshold'].value = this.threshold;
      this._fsQuad.material = this.materialHighPassFilter;
      ren.setRenderTarget(this.renderTargetBright);
      ren.clear();
      this._fsQuad.render(ren);

      // (b) 5 mip levels x H/V separable Gaussian blurs (10 draws)
      let inputRenderTarget = this.renderTargetBright;
      for (let i = 0; i < this.nMips; i++) {
        this._fsQuad.material = this.separableBlurMaterials[i];

        this.separableBlurMaterials[i].uniforms['colorTexture'].value = inputRenderTarget.texture;
        this.separableBlurMaterials[i].uniforms['direction'].value = UnrealBloomPass.BlurDirectionX;
        ren.setRenderTarget(this.renderTargetsHorizontal[i]);
        ren.clear();
        this._fsQuad.render(ren);

        this.separableBlurMaterials[i].uniforms['colorTexture'].value = this.renderTargetsHorizontal[i].texture;
        this.separableBlurMaterials[i].uniforms['direction'].value = UnrealBloomPass.BlurDirectionY;
        ren.setRenderTarget(this.renderTargetsVertical[i]);
        ren.clear();
        this._fsQuad.render(ren);

        inputRenderTarget = this.renderTargetsVertical[i];
      }

      // (c) Composite all 5 mips into renderTargetsHorizontal[0] (1 draw); additive blend folded into finishPass
      this._fsQuad.material = this.compositeMaterial;
      this.compositeMaterial.uniforms['bloomStrength'].value = this.strength;
      this.compositeMaterial.uniforms['bloomRadius'].value = this.radius;
      this.compositeMaterial.uniforms['bloomTintColors'].value = this.bloomTintColors;
      ren.setRenderTarget(this.renderTargetsHorizontal[0]);
      ren.clear();
      this._fsQuad.render(ren);

      if (maskActive) ren.state.buffers.stencil.setTest(true);

      if (this.renderToScreen) {
        this._fsQuad.material = this.blendMaterial;
        this.copyUniforms['tDiffuse'].value = this.renderTargetsHorizontal[0].texture;
        ren.setRenderTarget(null);
        this._fsQuad.render(ren);
      }

      ren.setClearColor(this._oldClearColor, this._oldClearAlpha);
      ren.autoClear = oldAutoClear;
    };

    this.sanitizerPass = null;
    this.bloomPass.enabled = this.stageBloom > 0.001;
    this.composer.addPass(this.bloomPass);

    this.finishPass = new ShaderPass(CINEMA_OPTICAL_FINISH_SHADER);
    this.finishPass.uniforms.tBloom.value = this.bloomPass.renderTargetsHorizontal[0].texture;
    this.finishPass.uniforms.uBloomEnabled.value = this.bloomPass.enabled ? 1.0 : 0.0;
    this.finishPass.renderToScreen = true;
    this.composer.addPass(this.finishPass);

    // Zero-allocation GPU audio DataTextures
    this.audioSpectrumTex = new THREE.DataTexture(this._specBuf, 256, 32, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.audioSpectrumTex.wrapS = THREE.ClampToEdgeWrapping;
    this.audioSpectrumTex.wrapT = THREE.RepeatWrapping;
    this.audioSpectrumTex.minFilter = THREE.LinearFilter;
    this.audioSpectrumTex.magFilter = THREE.LinearFilter;
    this.audioSpectrumTex.generateMipmaps = false;
    this.audioSpectrumTex.needsUpdate = true;

    this.scopeWaveTex = new THREE.DataTexture(this._waveRGBA, 1024, 2, THREE.RGBAFormat, THREE.FloatType);
    this.scopeWaveTex.wrapS = THREE.ClampToEdgeWrapping;
    this.scopeWaveTex.wrapT = THREE.ClampToEdgeWrapping;
    this.scopeWaveTex.minFilter = THREE.NearestFilter;
    this.scopeWaveTex.magFilter = THREE.NearestFilter;
    this.scopeWaveTex.generateMipmaps = false;
    this.scopeWaveTex.needsUpdate = true;

    this._audioTexBundle.spectrumTex = this.audioSpectrumTex;
    this._audioTexBundle.scopeWaveTex = this.scopeWaveTex;

    // AOV diagnostic pass helper materials & fullscreen quad (zero per-frame allocations)
    this._normalAovMat = createWorldNormalAovMaterial();
    this._depthAovMat = createLinearDepthAovMaterial();
    this._aovBlitMat = createAovBlitMaterial();
    this._aovQuadGeo = new THREE.PlaneGeometry(2, 2);
    this._aovScene = new THREE.Scene();
    this._aovScene.add(new THREE.Mesh(this._aovQuadGeo, this._aovBlitMat));
    this._aovCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._bloomAovBaseRT = new THREE.WebGLRenderTarget(512, 288, {
      type: this.hdrFloatSupported ? THREE.HalfFloatType : THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
    });

    // Explicit WebGL2 context loss & seamless restoration handlers
    this._wasActiveBeforeContextLoss = false;
    this._onContextLost = (e) => {
      e?.preventDefault?.();
      this._wasActiveBeforeContextLoss = Boolean(this.active);
      this.timerRing.reset();
      this._resetShaderPrewarm({ clearDone: true });
      this._contextLost = true;
      this.contextLossCount += 1;
      this.active = false;
      this._softBusy = false;
    };
    this._onContextRestored = () => {
      this._contextLost = false;
      try {
        const restoredGl = this.renderer?.getContext?.();
        const restoredSearch = typeof window !== 'undefined' ? (window.location?.search || '') : '';
        this.renderProfile = this._requestedRenderProfile
          || resolveRenderProfile({ gl: restoredGl, isSoftwareGl: this.isSoftwareGl, search: restoredSearch });
        this.effectiveSoftwareGl = (this.renderProfile === 'ci-software');
        this.governor?.setMode(this.effectiveSoftwareGl ? 'ci-software' : 'unleashed');
        this.timerRing.attach(restoredGl, { disabled: this.isSoftwareGl });
        this._detectGpuInfo(restoredGl);
        this._khrParallelCompile = null;
        if (restoredGl && typeof restoredGl.getExtension === 'function') {
          try {
            this._khrParallelCompile = restoredGl.getExtension('KHR_parallel_shader_compile') || null;
          } catch {}
        }
        this.library?.dispose?.();
        this.library = createProceduralLibrary(this.renderer);
        if (this.audioSpectrumTex) this.audioSpectrumTex.needsUpdate = true;
        if (this.scopeWaveTex) this.scopeWaveTex.needsUpdate = true;
        const restoredSamples = (!this.offscreen && !this.effectiveSoftwareGl && this.hdrFloatSupported) ? 4 : 0;
        this._syncHdrTargetSamples(restoredSamples);
        this._configureBloomPyramid(5, { forceRebuild: true });
        this._switchScene(this.mode);
        this.resize();
        this._syncGpuCalibratorContext();
        this.active = this._wasActiveBeforeContextLoss !== false;
        this._wasActiveBeforeContextLoss = false;
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('sonora:webgl-context-restored', { detail: { engine: 'cinema3d' } }));
        }
      } catch (err) {
        console.error('[Sonora Cinema3D] WebGL2 context restore failed:', err);
      }
    };
    canvas.addEventListener('webglcontextlost', this._onContextLost, false);
    canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);

    if (!this.offscreen) {
      this._attachInteractions(canvas);
    }
    return true;
  }

  _syncHdrTargetSamples(desiredSamples) {
    if (!this.composer || !this.hdrTarget) return;
    const nextSamples = (this.offscreen || !this.hdrFloatSupported) ? 0 : desiredSamples;
    if (this.hdrTarget.samples === nextSamples) return;
    const w = Math.max(1, this.hdrTarget.width || 1024);
    const h = Math.max(1, this.hdrTarget.height || 576);
    const nextRt1 = new THREE.WebGLRenderTarget(w, h, {
      type: this.hdrFloatSupported ? THREE.HalfFloatType : THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      samples: nextSamples,
      depthBuffer: true,
      stencilBuffer: false,
    });
    nextRt1.texture.name = 'EffectComposer.rt1';
    const nextRt2 = nextRt1.clone();
    nextRt2.texture.name = 'EffectComposer.rt2';
    const oldRt1 = this.composer.renderTarget1;
    const oldRt2 = this.composer.renderTarget2;
    this.hdrTarget = nextRt1;
    this.composer.renderTarget1 = nextRt1;
    this.composer.renderTarget2 = nextRt2;
    this.composer.writeBuffer = nextRt1;
    this.composer.readBuffer = nextRt2;
    oldRt1?.dispose?.();
    oldRt2?.dispose?.();
  }

  _configureBloomPyramid(targetMips = 5, { forceRebuild = false } = {}) {
    if (!this.bloomPass) return;
    const nMips = Math.max(3, Math.min(5, targetMips | 0));
    const bp = this.bloomPass;
    const kernelSizes = [6, 10, 14, 18, 22];

    let resx = Math.max(2, Math.round((bp.renderTargetBright?.width || 256)));
    let resy = Math.max(2, Math.round((bp.renderTargetBright?.height || 144)));

    // Dispose surplus mips cleanly if shrinking
    for (let i = nMips; i < bp.renderTargetsHorizontal.length; i++) {
      bp.renderTargetsHorizontal[i]?.dispose?.();
      bp.renderTargetsVertical[i]?.dispose?.();
      bp.separableBlurMaterials[i]?.dispose?.();
    }
    if (bp.renderTargetsHorizontal.length > nMips) bp.renderTargetsHorizontal.length = nMips;
    if (bp.renderTargetsVertical.length > nMips) bp.renderTargetsVertical.length = nMips;
    if (bp.separableBlurMaterials.length > nMips) bp.separableBlurMaterials.length = nMips;

    // Allocate missing mips cleanly if expanding (e.g., up to 5 mips)
    for (let i = 0; i < nMips; i++) {
      const w = Math.max(1, resx);
      const h = Math.max(1, resy);
      if (!bp.renderTargetsHorizontal[i]) {
        const rtH = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
        rtH.texture.name = 'UnrealBloomPass.h' + i;
        rtH.texture.generateMipmaps = false;
        bp.renderTargetsHorizontal[i] = rtH;
      }
      if (!bp.renderTargetsVertical[i]) {
        const rtV = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
        rtV.texture.name = 'UnrealBloomPass.v' + i;
        rtV.texture.generateMipmaps = false;
        bp.renderTargetsVertical[i] = rtV;
      }
      if (!bp.separableBlurMaterials[i]) {
        const blurMat = bp._getSeparableBlurMaterial(kernelSizes[i] || 22);
        blurMat.uniforms['invSize'].value = new THREE.Vector2(1 / w, 1 / h);
        bp.separableBlurMaterials[i] = blurMat;
      }
      if (!bp.bloomTintColors[i]) {
        bp.bloomTintColors[i] = new THREE.Vector3(1, 1, 1);
      }
      resx = Math.max(1, Math.round(resx / 2));
      resy = Math.max(1, Math.round(resy / 2));
    }
    bp.bloomTintColors.length = nMips;
    bp.nMips = nMips;

    const currentCompositeMips = bp.compositeMaterial?.defines?.NUM_MIPS;
    if (forceRebuild || currentCompositeMips !== nMips) {
      bp.compositeMaterial?.dispose?.();
      bp.compositeMaterial = bp._getCompositeMaterial(nMips);
      for (let i = 0; i < nMips; i++) {
        bp.compositeMaterial.uniforms['blurTexture' + (i + 1)].value = bp.renderTargetsVertical[i].texture;
      }
      bp.compositeMaterial.uniforms['bloomStrength'].value = bp.strength;
      bp.compositeMaterial.uniforms['bloomRadius'].value = bp.radius ?? 0.38;
      bp.compositeMaterial.uniforms['bloomFactors'].value = [1.0, 0.85, 0.7, 0.55, 0.4].slice(0, nMips);
      bp.compositeMaterial.uniforms['bloomTintColors'].value = bp.bloomTintColors;
      bp.compositeMaterial.needsUpdate = true;
    }

    if (this.finishPass?.uniforms?.tBloom && bp.renderTargetsHorizontal[0]) {
      this.finishPass.uniforms.tBloom.value = bp.renderTargetsHorizontal[0].texture;
    }
  }

  setRenderProfile(profile) {
    if (profile !== 'reference-unleashed' && profile !== 'ci-software') {
      return this.renderProfile;
    }
    this._requestedRenderProfile = profile;
    this.renderProfile = profile;
    this.effectiveSoftwareGl = (profile === 'ci-software');
    if (this.governor) {
      this.governor.setMode(this.effectiveSoftwareGl ? 'ci-software' : 'unleashed');
    }
    if (this.isMounted && this.renderer && this.composer) {
      const targetSamples = (!this.offscreen && !this.effectiveSoftwareGl && this.hdrFloatSupported) ? 4 : 0;
      this._syncHdrTargetSamples(targetSamples);
      this._configureBloomPyramid(5);
      this.resize();
    }
    return this.renderProfile;
  }

  setGovernorMode(mode) {
    if (!this.governor) return this.effectiveSoftwareGl ? 'ci-software' : 'unleashed';
    if (mode !== 'unleashed' && mode !== 'adaptive' && mode !== 'ci-software') {
      return this.governor.mode;
    }
    const nextMode = this.governor.setMode(mode);
    if (this.isMounted && this.renderer && this.composer) {
      const budget = this.governor.getBudget(
        this.offscreen ? 1 : (window.devicePixelRatio || 1),
        this.quality,
        this._lastWidth || 1920
      );
      this._syncHdrTargetSamples(budget.msaaSamples);
      this._configureBloomPyramid(5);
      this.resize();
    }
    return nextMode;
  }

  _attachInteractions(canvas) {
    this._detachInteractions();
    if (!this.cameraRig) {
      this.cameraRig = new StudioCameraRig({ onOffsetChange: this._onCameraOffsetChange });
    }
    this.cameraRig.onOffsetChange = this._onCameraOffsetChange;

    this.cameraRig.attach(canvas, {
      shouldYieldPointerDown: (ndcX, ndcY, e) => {
        if (!this.active || !this.sceneController) return false;
        if (typeof this.sceneController.shouldYieldPointerDown === 'function') {
          return Boolean(this.sceneController.shouldYieldPointerDown(ndcX, ndcY, e));
        }
        return false;
      },
      onOrbitClaim: (e) => {
        if (!this.active || typeof this.sceneController?.onPointerDown !== 'function') return false;
        const captured = Boolean(this.sceneController.onPointerDown(e, this.camera, canvas));
        if (captured) canvas.style.cursor = 'grabbing';
        return captured;
      },
      onScenePointerMove: (e) => {
        if (!this.active) return;
        this.sceneController?.onPointerMove?.(e, this.camera, canvas);
      },
      onScenePointerUp: (e) => {
        this.sceneController?.onPointerUp?.(e, this.camera, canvas);
        canvas.style.cursor = '';
      },
      onHover: (e) => {
        if (!this.active) return;
        if (typeof this.sceneController?.onPointerHover === 'function') {
          const hoverKind = this.sceneController.onPointerHover(e, this.camera, canvas);
          canvas.style.cursor = hoverKind ? 'grab' : '';
        }
        // Stationary Studio Camera Lock: zero passive hover parallax offset
        this.hoverX = 0;
        this.hoverY = 0;
      },
      onDragStart: (e, dragMode) => {
        if (dragMode === 'orbit') {
          const w = Math.max(300, window.innerWidth || 1440);
          const h = Math.max(240, window.innerHeight || 900);
          this.pointerU = Math.max(0.01, Math.min(0.99, e.clientX / w));
          this.pointerV = Math.max(0.01, Math.min(0.99, 1.0 - e.clientY / h));
        }
      },
      onDragMove: (e, dragMode) => {
        if (!this.active || dragMode !== 'orbit') return;
        const w = Math.max(300, window.innerWidth || 1440);
        const h = Math.max(240, window.innerHeight || 900);
        const nu = Math.max(0.01, Math.min(0.99, e.clientX / w));
        const nv = Math.max(0.01, Math.min(0.99, 1.0 - e.clientY / h));
        const du = nu - this.pointerU;
        const dv = nv - this.pointerV;
        this.pointerU = nu;
        this.pointerV = nv;
        const speed = Math.hypot(du, dv);
        if (speed > 0.0004) {
          this.pointerDu = Math.max(-0.22, Math.min(0.22, this.pointerDu * 0.45 + du * 1.55));
          this.pointerDv = Math.max(-0.22, Math.min(0.22, this.pointerDv * 0.45 + dv * 1.55));
          this.pointerActive = Math.min(1.0, this.pointerActive * 0.5 + Math.min(1.0, speed * 28.0));
        }
      },
    });
  }

  _detachInteractions() {
    this.cameraRig?.detach?.();
    if (this._onPointerMove) {
      window.removeEventListener('pointermove', this._onPointerMove);
      this._onPointerMove = null;
    }
    if (this._onPointerUp) {
      window.removeEventListener('pointerup', this._onPointerUp);
      this._onPointerUp = null;
    }
  }

  _disposeCurrentScene() {
    if (this.sceneController) {
      try {
        this.sceneController.dispose();
      } catch {}
      this.sceneController = null;
    }
    if (this.scene) {
      this.scene.traverse((obj) => {
        if (obj.isInstancedMesh) {
          try {
            obj.dispose?.();
          } catch {}
        }
      });
      while (this.scene.children.length > 0) {
        this.scene.remove(this.scene.children[0]);
      }
      this.scene.environment = null;
      this.scene.fog = null;
    }
  }

  _switchScene(mode) {
    this._disposeCurrentScene();
    this.mode = mode;
    this.gpuCalibrator.onPresetChange();

    this.sceneController = buildCinemaScene(mode, this.scene, this.library, {
      renderer: this.renderer,
      aspect: this.camera?.aspect || 16 / 9,
      qualityTier: this.governor?.tier ?? 0,
      hdrFloatSupported: this.hdrFloatSupported,
      isSoftwareGl: this.effectiveSoftwareGl,
      renderProfile: this.renderProfile,
      audioTextures: this._audioTexBundle,
    });
    this.ballistics.setTier(this.sceneController.scaleTier || SCALE_TIERS.TIER_1_COSMIC);
    this.ballistics.reset(this.sceneController.initialTime ?? 2.4);

    // Apply scene-specific HDR bloom & optical tuning (respecting float vs 8-bit fallback)
    const bloomCfg = this.sceneController.bloom || {};
    this.bloomPass.threshold = this.hdrFloatSupported
      ? Math.max(1.20, bloomCfg.threshold ?? 1.38)
      : 0.72;
    this.bloomPass.strength = bloomCfg.strength ?? 0.38;
    this.bloomPass.radius = bloomCfg.radius ?? 0.38;
    this.bloomPass.enabled = this.stageBloom > 0.001;

    this.finishPass.uniforms.uChromatic.value = this.sceneController.chromatic ?? 0.0014;
    this.finishPass.uniforms.uVignette.value = this.sceneController.vignette ?? 0.28;
    this.finishPass.uniforms.uGrain.value = this.sceneController.grain ?? 0.015;
    this.finishPass.uniforms.uAnamorphic.value = this.sceneController.anamorphic ?? 0.12;
    if (this.sceneController.anamorphicTint !== undefined) {
      this.finishPass.uniforms.uAnamorphicTint.value.setHex(this.sceneController.anamorphicTint);
    } else {
      this.finishPass.uniforms.uAnamorphicTint.value.setHex(0xc8f0ff);
    }
    this.finishPass.uniforms.uGradeLift.value.set(0, 0, 0);
    this.finishPass.uniforms.uGradeGain.value.set(1, 1, 1);
    this.finishPass.uniforms.uGradeSat.value = this.sceneController.gradeSat ?? 1.0;
    this.finishPass.uniforms.uLightMode.value = this.isLight ? 1.0 : 0.0;
    if (this.colorTintHex && this.colorTintStrength > 0.001) {
      this.finishPass.uniforms.uTintColor.value.set(this.colorTintHex);
      this.finishPass.uniforms.uTintStrength.value = this.colorTintStrength;
    } else {
      this.finishPass.uniforms.uTintColor.value.setHex(0xffffff);
      this.finishPass.uniforms.uTintStrength.value = 0.0;
    }

    // Reset StudioCameraRig & pointer wake cleanly on scene mount
    this.camYaw = 0;
    this.camPitch = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;
    this.hoverX = 0;
    this.hoverY = 0;
    this.pointerDu = 0;
    this.pointerDv = 0;
    this.pointerActive = 0;
    this._activeReflectionPasses = 0;
    this.cameraRig?.resetView(false);

    // Sync locked vertical FOV (with smooth collimation for ultrawide aspects > 2.2)
    this._syncCameraFraming(this.camera.aspect || 16 / 9, this.sceneController.vFovDeg || 42, { forceMatrix: true });
    this.renderPass.scene = this.scene;
    this.renderPass.camera = this.camera;

    // Seed GPU audio textures before warm-up so CRT & fluid scenes see crisp signals on frame 0
    this._uploadAudioDataTextures(this._lastData || this._snapFallback, this.ballistics.state);

    // Deterministic fluid/phosphor warm-up on scene mount so the first visible frame has rich eddies & glow
    if (typeof this.sceneController.warmup === 'function' && this.renderer) {
      const steps = this.effectiveSoftwareGl ? 6 : 12;
      this.sceneController.warmup(this.renderer, steps, this._lastData || this._snapFallback, {
        audioTextures: this._audioTexBundle,
        ballistics: this.ballistics.state,
        isSoftwareGl: this.effectiveSoftwareGl,
        renderProfile: this.renderProfile,
        qualityTier: this.governor?.tier ?? 0,
      });
    }
  }

  _uploadAudioDataTextures(audioData, bState) {
    if (!this.audioSpectrumTex || !this.scopeWaveTex) return;

    // 1. Update rolling 256x32 spectrogram texture row
    const spec = audioData?.specSmooth;
    const freqMain = audioData?.freqMain;
    const specLen = spec && spec.length >= 16 ? spec.length : (freqMain && freqMain.length >= 16 ? freqMain.length : 0);
    const peaks64 = bState?.peaks64;
    const trans64 = bState?.transients64;
    const fastTr = bState?.fastTransient ?? 0;
    const rowOff = this._specRow * 256 * 4;
    const idle = bState?.idleBlend ?? 0;
    const t = bState?.time ?? 0;

    for (let x = 0; x < 256; x++) {
      let v = 0;
      if (specLen > 0) {
        // Log-skewed bin lookup for musically balanced swept spectrum
        const u = x / 255;
        const logIdx = Math.min(specLen - 1, Math.floor(Math.pow(u, 1.55) * (specLen * 0.72)));
        v = spec ? (spec[logIdx] || 0) : ((freqMain[logIdx] || 0) / 255);
      }
      // Subtle living idle noise floor on swept spectrum
      const idleFloor = idle * (0.045 + 0.035 * Math.sin(x * 0.14 + t * 1.2) * Math.sin(x * 0.14 + t * 1.2)
        + 0.18 * Math.exp(-Math.pow((x - 72) / 14, 2)) * (0.65 + 0.35 * Math.sin(t * 0.8)));
      const mag = Math.max(0, Math.min(1, v * (1 - idle * 0.85) + idleFloor));
      const b64 = x >> 2;
      const peakVal = peaks64 ? Math.max(mag, peaks64[b64] || 0) : Math.min(1, mag * 1.15);
      const trVal = trans64 ? Math.max(fastTr * 0.65, trans64[b64] || 0) : Math.max(bState?.spectralFlux ?? 0, fastTr);
      const o = rowOff + x * 4;
      const byte = Math.round(mag * 255);
      this._specBuf[o] = byte;
      this._specBuf[o + 1] = Math.round(Math.min(1, peakVal) * 255);
      this._specBuf[o + 2] = Math.round(Math.min(1, trVal) * 255);
      this._specBuf[o + 3] = 255;
    }
    this._audioTexBundle.spectrumHead = this._specRow / 32;
    this._audioTexBundle.fastTransient = fastTr;
    this._audioTexBundle.punchGroove = bState?.punchGroove ?? 0;
    this._audioTexBundle.macroEnvelope = bState?.macroEnvelope ?? 0;
    this._audioTexBundle.bands64 = bState?.bands64 || null;
    this._audioTexBundle.peaks64 = peaks64 || null;
    this._audioTexBundle.transients64 = trans64 || null;
    this._specRow = (this._specRow + 1) & 31;
    this.audioSpectrumTex.needsUpdate = true;

    // 2. Update 1024x2 stereo triggered time-domain scope buffer (zero-crossing trigger + Hilbert R-channel)
    const info = extractTriggeredScopeFrame(
      audioData,
      this._waveL,
      this._waveR,
      t,
      idle,
      this._triggerHoldoff,
      this._scopeInfoScratch
    );
    this._audioTexBundle.triggered = info.triggered;
    this._audioTexBundle.isMono = info.isMono;

    const rgba = this._waveRGBA;
    for (let i = 0; i < 1024; i++) {
      const l = this._waveL[i];
      const r = this._waveR[i];
      const nextI = i < 1023 ? i + 1 : i;
      const dl = this._waveL[nextI] - l;
      const dr = this._waveR[nextI] - r;
      const o0 = i * 4;
      rgba[o0] = l;
      rgba[o0 + 1] = r;
      rgba[o0 + 2] = dl;
      rgba[o0 + 3] = dr;

      // Row 1: synchronized swept spectrum envelope (log-spaced 20Hz..20kHz) for swept audio scopes
      let sMag = 0;
      if (specLen > 0) {
        const u = i / 1023;
        const binF = Math.pow(u, 1.72) * (specLen * 0.72);
        const b0 = Math.min(specLen - 1, Math.floor(binF));
        const b1 = Math.min(specLen - 1, b0 + 1);
        const frac = binF - b0;
        const v0 = spec ? (spec[b0] || 0) : ((freqMain[b0] || 0) / 255);
        const v1 = spec ? (spec[b1] || 0) : ((freqMain[b1] || 0) / 255);
        sMag = v0 + (v1 - v0) * frac;
      }
      const idleSpec = idle * (0.06 + 0.24 * Math.exp(-Math.pow((i / 1023 - 0.28) / 0.06, 2)) * (0.65 + 0.35 * Math.sin(t * 0.9))
        + 0.14 * Math.exp(-Math.pow((i / 1023 - 0.56) / 0.08, 2)) * (0.6 + 0.4 * Math.cos(t * 0.7)));
      const o1 = (1024 + i) * 4;
      rgba[o1] = Math.max(0, Math.min(1.2, sMag * (1 - idle * 0.88) + idleSpec));
      rgba[o1 + 1] = Math.abs(l) * 0.5 + Math.abs(r) * 0.5;
      rgba[o1 + 2] = info.effectiveIdle;
      rgba[o1 + 3] = info.triggered ? 1.0 : 0.0;
    }
    this.scopeWaveTex.needsUpdate = true;
  }

  allocateMountSeq() {
    this._mountSeq += 1;
    return this._mountSeq;
  }

  mount(mode = 'caldera-infrasound', { seq = null, presetId = null } = {}) {
    if (seq !== null && seq !== this._mountSeq) return false;
    if (seq === null) this._mountSeq += 1;
    if (!this.isMounted) {
      try {
        const ok = this._initRenderer();
        if (!ok) {
          if (!this._warnedUnsupported) {
            this._warnedUnsupported = true;
            console.warn('[Sonora Cinema3D] WebGL2 context unavailable; falling back to Studio Canvas.');
          }
          if (this.offscreen) this.supported = false;
          return false;
        }
        this.isMounted = true;
        this.supported = true;
      } catch (err) {
        console.warn('[Sonora Cinema3D] WebGL2 initialization fallback:', err?.message || err);
        if (this.canvas) {
          this.canvas.remove();
          this.canvas = null;
        }
        this.renderer = null;
        if (this.offscreen) this.supported = false;
        return false;
      }
    }

    if (seq !== null && seq !== this._mountSeq) return false;
    this._presetId = presetId || mode;
    if (!this.sceneController || this.mode !== mode) {
      this._switchScene(mode);
    }
    this.resize();
    this.active = true;
    this._softBusy = false;
    if (!this.offscreen && !this.effectiveSoftwareGl && this._khrParallelCompile) {
      this.prewarmScenePrograms();
    }
    return true;
  }

  _syncCameraFraming(aspect = null, baseVFovDeg = null, { forceMatrix = false } = {}) {
    if (!this.camera) return this._lastFraming;
    const rawAspect = aspect ?? this.camera.aspect ?? 16 / 9;
    const safeAspect = Number.isFinite(Number(rawAspect)) && Number(rawAspect) > 0 ? Number(rawAspect) : 16 / 9;
    const rawBaseFov = baseVFovDeg ?? this.sceneController?.vFovDeg ?? 42;
    const safeBaseFov = Number.isFinite(Number(rawBaseFov)) && Number(rawBaseFov) > 0 ? Number(rawBaseFov) : 42;

    const aspectChanged = Math.abs(safeAspect - this._lastFramingAspect) >= 1e-6;
    const baseFovChanged = Math.abs(safeBaseFov - this._lastFramingBaseFov) >= 1e-6;
    const camOutOfSync = Math.abs((this.camera.aspect || 0) - safeAspect) >= 1e-6
      || Math.abs((this.camera.fov || 0) - this._lastFraming.vFovDeg) >= 1e-6;

    if (!forceMatrix && !aspectChanged && !baseFovChanged && !camOutOfSync) {
      return this._lastFraming;
    }

    const framing = computeUltrawideCameraFraming({
      aspect: safeAspect,
      baseVFovDeg: safeBaseFov,
      adaptiveDist: 1,
    });
    this._lastFramingAspect = safeAspect;
    this._lastFramingBaseFov = safeBaseFov;
    this._lastFraming = framing;

    this.camera.aspect = safeAspect;
    this.camera.fov = framing.vFovDeg;
    this.camera.updateProjectionMatrix();
    return framing;
  }

  hasParallelShaderCompile() {
    return Boolean(this._khrParallelCompile);
  }

  getShaderPrewarmStatus() {
    return {
      supported: Boolean(this._khrParallelCompile),
      queued: this._shaderPrewarmQueue.length,
      inflight: this._shaderPrewarmInflight ? 1 : 0,
      finalized: this._shaderPrewarmFinalized,
      active: Boolean(this._shaderPrewarmActive),
    };
  }

  prewarmScenePrograms(modes = null, { force = false } = {}) {
    if (!this.isMounted || !this.renderer || this._contextLost) {
      return this.getShaderPrewarmStatus();
    }
    if (this.effectiveSoftwareGl && !force) {
      return this.getShaderPrewarmStatus();
    }
    const candidates = Array.isArray(modes) && modes.length > 0 ? modes : CINEMA_SCENE_MODES;
    for (let i = 0; i < candidates.length; i++) {
      const mode = String(candidates[i] || '').trim();
      if (!mode) continue;
      if (!force && mode === this.mode) continue;
      if (this._shaderPrewarmDone.has(mode)) continue;
      if (this._shaderPrewarmInflight && this._shaderPrewarmInflight.mode === mode) continue;
      if (this._shaderPrewarmQueue.includes(mode)) continue;
      this._shaderPrewarmQueue.push(mode);
    }
    this._shaderPrewarmActive = this._shaderPrewarmQueue.length > 0 || Boolean(this._shaderPrewarmInflight);
    return this.getShaderPrewarmStatus();
  }

  _disposeScratchPrewarm(entry) {
    if (!entry) return;
    entry.disposed = true;
    try {
      entry.controller?.dispose?.();
    } catch {}
    entry.controller = null;
    if (entry.scene) {
      try {
        entry.scene.traverse((obj) => {
          if (obj.isInstancedMesh) {
            try { obj.dispose?.(); } catch {}
          }
        });
        while (entry.scene.children.length > 0) {
          entry.scene.remove(entry.scene.children[0]);
        }
        entry.scene.environment = null;
        entry.scene.fog = null;
      } catch {}
      entry.scene = null;
    }
    entry.programs = null;
  }

  _resetShaderPrewarm({ clearDone = false } = {}) {
    this._shaderPrewarmQueue.length = 0;
    if (this._shaderPrewarmInflight) {
      this._disposeScratchPrewarm(this._shaderPrewarmInflight);
      this._shaderPrewarmInflight = null;
    }
    if (clearDone) {
      this._shaderPrewarmDone.clear();
      this._shaderPrewarmFinalized = 0;
    }
    this._shaderPrewarmActive = false;
  }

  _stepShaderPrewarm({ allowOffscreen = false } = {}) {
    if (!this.isMounted || !this.renderer || this._contextLost) return false;
    if (this.offscreen && !allowOffscreen) return false;

    const gl = typeof this.renderer.getContext === 'function' ? this.renderer.getContext() : null;
    const khr = this._khrParallelCompile;

    if (this._shaderPrewarmInflight) {
      const entry = this._shaderPrewarmInflight;
      if (entry.disposed) {
        this._shaderPrewarmInflight = null;
        this._shaderPrewarmActive = this._shaderPrewarmQueue.length > 0;
        return false;
      }
      if (entry.promisePending) {
        return false;
      }

      let ready = Boolean(entry.compileDone);
      if (!ready && khr && gl && typeof gl.getProgramParameter === 'function' && Array.isArray(entry.programs) && entry.programs.length > 0) {
        const completionEnum = khr.COMPLETION_STATUS_KHR || COMPLETION_STATUS_KHR;
        ready = true;
        for (let i = 0; i < entry.programs.length; i++) {
          const prog = entry.programs[i];
          if (!prog) continue;
          try {
            if (!gl.getProgramParameter(prog, completionEnum)) {
              ready = false;
              break;
            }
          } catch {
            // Treat unsupported/deleted program handle as completed so queue never stalls
          }
        }
      } else if (!ready) {
        ready = true;
      }

      if (ready) {
        const doneMode = entry.mode;
        this._disposeScratchPrewarm(entry);
        this._shaderPrewarmInflight = null;
        this._shaderPrewarmDone.add(doneMode);
        this._shaderPrewarmFinalized += 1;
        this._shaderPrewarmActive = this._shaderPrewarmQueue.length > 0;
        return true;
      }
      return false;
    }

    if (this._shaderPrewarmQueue.length === 0) {
      this._shaderPrewarmActive = false;
      return false;
    }

    let nextMode = '';
    while (this._shaderPrewarmQueue.length > 0) {
      const candidate = this._shaderPrewarmQueue.shift();
      if (candidate && !this._shaderPrewarmDone.has(candidate)) {
        nextMode = candidate;
        break;
      }
    }
    if (!nextMode) {
      this._shaderPrewarmActive = false;
      return false;
    }

    const scratchScene = new THREE.Scene();
    if (!this._shaderPrewarmScratchCam) {
      this._shaderPrewarmScratchCam = new THREE.PerspectiveCamera(42, this.camera?.aspect || 16 / 9, 0.25, 600);
      this._shaderPrewarmScratchCam.layers.enable(REFLECTION_EXCLUDE_LAYER);
    } else {
      this._shaderPrewarmScratchCam.aspect = this.camera?.aspect || 16 / 9;
      this._shaderPrewarmScratchCam.updateProjectionMatrix();
    }

    const entry = {
      mode: nextMode,
      scene: scratchScene,
      controller: null,
      programs: [],
      compileDone: false,
      promisePending: false,
      disposed: false,
    };
    this._shaderPrewarmInflight = entry;
    this._shaderPrewarmActive = true;

    try {
      entry.controller = buildCinemaScene(nextMode, scratchScene, this.library, {
        renderer: this.renderer,
        aspect: this._shaderPrewarmScratchCam.aspect,
        qualityTier: this.governor?.tier ?? 0,
        hdrFloatSupported: this.hdrFloatSupported,
        isSoftwareGl: this.effectiveSoftwareGl,
        renderProfile: this.renderProfile,
        audioTextures: this._audioTexBundle,
      });

      if (typeof this.renderer.compileAsync === 'function') {
        entry.promisePending = true;
        Promise.resolve(this.renderer.compileAsync(scratchScene, this._shaderPrewarmScratchCam))
          .then(() => {
            if (entry.disposed) return;
            entry.promisePending = false;
            entry.compileDone = true;
          })
          .catch(() => {
            if (entry.disposed) return;
            entry.promisePending = false;
            entry.compileDone = true;
          });
      } else {
        const beforePrograms = new Set(Array.isArray(this.renderer.info?.programs) ? this.renderer.info.programs : []);
        if (typeof this.renderer.compile === 'function') {
          this.renderer.compile(scratchScene, this._shaderPrewarmScratchCam);
        }
        const afterPrograms = Array.isArray(this.renderer.info?.programs) ? this.renderer.info.programs : [];
        const newHandles = [];
        for (let i = 0; i < afterPrograms.length; i++) {
          const item = afterPrograms[i];
          if (!beforePrograms.has(item) && item?.program) {
            newHandles.push(item.program);
          }
        }
        entry.programs = newHandles;
        if (!khr || newHandles.length === 0) {
          entry.compileDone = true;
        }
      }
    } catch {
      entry.promisePending = false;
      entry.compileDone = true;
    }

    return true;
  }

  stepShaderPrewarmForTest() {
    this._stepShaderPrewarm({ allowOffscreen: true });
    return this.getShaderPrewarmStatus();
  }

  resize() {
    if (!this.isMounted || !this.renderer || !this.composer) return;
    let cssW;
    let cssH;
    if (this.offscreen) {
      cssW = Math.max(1, this._fixedWidth);
      cssH = Math.max(1, this._fixedHeight);
    } else if (this.hostEl) {
      const rect = this.hostEl.getBoundingClientRect();
      cssW = Math.max(1, Math.round(rect.width || window.innerWidth || 1440));
      cssH = Math.max(1, Math.round(rect.height || window.innerHeight || 900));
    } else {
      cssW = 1440;
      cssH = 900;
    }

    const rawDpr = this.offscreen ? 1 : (window.devicePixelRatio || 1);
    const budget = this.governor.getBudget(
      rawDpr,
      this.quality,
      cssW
    );

    const dpr = this.offscreen
      ? 1.0
      : computeSmartNativeDpr(budget.dpr, cssW, this.effectiveSoftwareGl);
    const bloomScale = Math.min(1.0, this.offscreen ? 0.5 : budget.bloomScale);
    const physicalW = Math.max(1, Math.round(cssW * dpr));
    const physicalH = Math.max(1, Math.round(cssH * dpr));

    this._lastWidth = cssW;
    this._lastHeight = cssH;
    this._activeDpr = dpr;
    this._activeBloomScale = bloomScale;
    this._syncGpuCalibratorContext();

    this._syncCameraFraming(cssW / Math.max(1, cssH), this.sceneController?.vFovDeg || 42);

    this._syncHdrTargetSamples(budget.msaaSamples);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(cssW, cssH, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(cssW, cssH);
    this._lastEffectiveWidth = this.canvas?.width || physicalW;
    this._lastEffectiveHeight = this.canvas?.height || physicalH;

    // Adaptive half-res HDR bloom pass resolution (UnrealBloomPass.setSize halves internally for mip 0)
    const maxHalfW = Math.max(64, Math.round(physicalW * 0.5));
    const maxHalfH = Math.max(64, Math.round(physicalH * 0.5));
    const bw = Math.min(maxHalfW * 2, Math.max(128, Math.floor(physicalW * bloomScale)));
    const bh = Math.min(maxHalfH * 2, Math.max(128, Math.floor(physicalH * bloomScale)));
    this.bloomPass.setSize(bw, bh);
    if (this.finishPass?.uniforms?.tBloom && this.bloomPass.renderTargetsHorizontal?.[0]) {
      this.finishPass.uniforms.tBloom.value = this.bloomPass.renderTargetsHorizontal[0].texture;
    }
    if (this._bloomAovBaseRT) {
      this._bloomAovBaseRT.setSize(Math.max(64, physicalW), Math.max(64, physicalH));
    }

    this.finishPass.uniforms.uResolution.value.set(physicalW, physicalH);
  }

  _scheduleSoftwareCooldown() {
    if (!this.renderer || this.offscreen) return;
    this._softBusy = true;
    const gl = this.renderer.getContext();
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (!this.isMounted || !this.renderer) {
          this._softBusy = false;
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          this._softSyncTimer = window.setTimeout(poll, 8);
        } else {
          if (sync) gl.deleteSync(sync);
          this._softSyncTimer = window.setTimeout(() => {
            this._softBusy = false;
          }, 90);
        }
      };
      this._softSyncTimer = window.setTimeout(poll, 8);
    } else {
      this._softSyncTimer = window.setTimeout(() => {
        this._softBusy = false;
      }, 120);
    }
  }

  render(data, nowMs = performance.now(), dt = 0.01667, opts = null) {
    const force = opts ? Boolean(opts.force) : false;
    const debugPass = opts ? opts.debugPass : null;
    if (this._contextLost || (!this.active && !force) || !this.isMounted || !this.renderer || !this.sceneController) return;
    if (!force && !this.offscreen && this.effectiveSoftwareGl && this._softBusy) return;

    const frameStart = performance.now();
    const safeDt = dt > 0.0002 && dt < 0.15 ? dt : 0.01667;
    this._lastData = data || this._snapFallback;

    // 1. Update Physical Scale, Inertia & DSP Intelligence Audio Ballistics (zero heap allocations)
    const b = this.ballistics.update(this._lastData, safeDt);
    this._uploadAudioDataTextures(this._lastData, b);

    // 2. Stationary home pose inputs (StudioCameraRig owns interactive orbit/pan/zoom with zero idle drift)
    this.camYaw = 0;
    this.camPitch = 0;

    // 3. Aspect-adaptive 4:3-to-32:9 camera distance with smooth ultrawide FOV collimation (zero-alloc opts)
    const camCfg = this.sceneController.cameraConfig;
    const aspect = this.camera.aspect || 16 / 9;
    const camOpts = this._camDistOpts;
    camOpts.baseDist = camCfg.baseDist;
    camOpts.vFovDeg = this.sceneController.vFovDeg || 42;
    camOpts.aspect = aspect;
    camOpts.heroHalfWidth = camCfg.heroHalfWidth;
    camOpts.margin = camCfg.margin ?? 1.14;
    camOpts.minFactor = camCfg.minFactor ?? 0.94;
    camOpts.maxFactor = camCfg.maxFactor ?? 1.46;
    const framing = this._syncCameraFraming(aspect, camOpts.vFovDeg);
    const adaptiveDist = computeAdaptiveCameraDistance(camOpts) * framing.headroomFactor;

    // 4. Advance active 3D scene simulation & update camera/lights/shaders (with Stage Rig & pointer wake)
    this._pointerState.u = this.pointerU;
    this._pointerState.v = this.pointerV;
    this._pointerState.du = this.pointerDu;
    this._pointerState.dv = this.pointerDv;
    this._pointerState.active = this.pointerActive;

    const uOpts = this._sceneUpdateOpts;
    uOpts.ballistics = b;
    uOpts.camera = this.camera;
    uOpts.adaptiveDist = adaptiveDist;
    uOpts.yaw = 0;
    uOpts.pitch = 0;
    uOpts.pixelRatio = this._activeDpr;
    uOpts.aspect = aspect;
    uOpts.dt = safeDt;
    uOpts.stageRig = this.stageRig;
    uOpts.ballisticsMode = this.ballistics.responseMode;
    uOpts.phosphorDecayMul = this.ballistics.getPhosphorDecayMultiplier();
    uOpts.pointer = this._pointerState;
    uOpts.audioTextures = this._audioTexBundle;
    uOpts.audioData = this._lastData;
    uOpts.macros = getMacroValues(this._presetId || `cin3d-${this.mode}`);
    uOpts.qualityTier = this.governor?.tier ?? 0;
    uOpts.colorTintHex = this.colorTintHex;
    uOpts.colorTintStrength = this.colorTintStrength;
    uOpts.showEqLine = this.showEqLine;
    uOpts.eqLineStyle = this.eqLineStyle;
    uOpts.resolutionWidth = this.canvas?.width || Math.round(this._lastWidth * this._activeDpr);
    uOpts.resolutionHeight = this.canvas?.height || Math.round(this._lastHeight * this._activeDpr);
    const postFX = this.sceneController.update(uOpts);

    // 4b. Capture stationary home pose & apply StudioCameraRig (100% no-op when idle & zero offset)
    if (this.cameraRig) {
      const ctrlFloorY = this.sceneController.cameraFloorMinY;
      if (typeof ctrlFloorY === 'number' && Number.isFinite(ctrlFloorY)) {
        this.cameraRig.floorMinY = ctrlFloorY;
      }
      const rigTarget = typeof this.sceneController.getCameraTarget === 'function'
        ? this.sceneController.getCameraTarget()
        : (this.sceneController.cameraTarget || null);
      this.cameraRig.captureHomePose(this.camera, rigTarget);
      this.cameraRig.apply(this.camera, safeDt);
    }

    // Smooth decay of pointer wake impulses after dispatch
    const wakeDecay = Math.exp(-safeDt * 12.0);
    this.pointerDu *= wakeDecay;
    this.pointerDv *= wakeDecay;
    this.pointerActive *= Math.exp(-safeDt * 6.5);

    // 5. Update HDR Bloom & Cinema Optical Finishing pass uniforms (with per-preset optical overrides)
    const activePid = this._presetId || `cin3d-${this.mode}`;
    const optOv = getPresetOpticalOverrides(activePid) || getPresetOpticalOverrides(this.mode) || null;
    const ovExp = (optOv && Number.isFinite(optOv.exposure)) ? optOv.exposure : 1.0;
    const ovBloom = (optOv && Number.isFinite(optOv.bloom)) ? optOv.bloom : 1.0;
    const ovContrast = (optOv && Number.isFinite(optOv.contrast)) ? optOv.contrast : 1.0;

    const bloomCfg = this.sceneController.bloom || {};
    const stageBloomMul = this.stageBloom * ovBloom;
    this.bloomPass.enabled = stageBloomMul > 0.001;
    this.bloomPass.strength = stageBloomMul <= 0.001
      ? 0
      : (bloomCfg.strength ?? 0.38) * stageBloomMul * (0.92 + b.incandescence * 0.14 + b.coreFlash * 0.16);

    const fu = this.finishPass.uniforms;
    fu.tBloom.value = this.bloomPass.renderTargetsHorizontal[0].texture;
    fu.uBloomEnabled.value = this.bloomPass.enabled ? 1.0 : 0.0;
    fu.uTime.value = b.time;
    const rigExposureBias = this.stageRig === 1 ? 1.08 : this.stageRig === 3 ? 0.86 : 1.0;
    fu.uExposure.value = (this.sceneController.exposure ?? 0.98) * (this.stageExposure / 1.04) * rigExposureBias * ovExp;
    this.renderer.toneMappingExposure = this.stageExposure * ovExp;
    if (fu.uGradeGain?.value) {
      fu.uGradeGain.value.set(ovContrast, ovContrast, ovContrast);
    }
    fu.uAnamorphic.value = (postFX?.anamorphic ?? this.sceneController.anamorphic ?? 0.12) * Math.min(1.5, Math.max(0.0, stageBloomMul));
    fu.uShockCenter.value.set(postFX?.shockCenterX ?? 0.5, postFX?.shockCenterY ?? 0.5);
    fu.uShockRadius.value = postFX?.shockRadius ?? 0.0;
    fu.uShockStrength.value = postFX?.shockStrength ?? 0.0;
    fu.uHeatShimmer.value = postFX?.heatShimmer ?? 0.0;
    fu.uSchlierenStrength.value = postFX?.schlierenStrength ?? 0.0;
    fu.uSchlierenAxisY.value = postFX?.schlierenAxisY ?? 0.50;

    if (postFX && postFX.godRayStrength > 0.001) {
      fu.uGodRayOrigin.value.set(postFX.godRayX ?? 0.5, postFX.godRayY ?? 0.5);
      fu.uGodRayStrength.value = postFX.godRayStrength;
      if (postFX.godRayColor !== undefined) fu.uGodRayColor.value.setHex(postFX.godRayColor);
      fu.uGodRayDecay.value = postFX.godRayDecay ?? 0.90;
    } else {
      fu.uGodRayStrength.value = 0.0;
    }

    // 6. Execute pre-render passes (CRT beam/phosphor solver, GPU Navier-Stokes CFD, planar reflections)
    const timerStarted = this.timerRing.begin();
    this.renderer.info.reset();
    resetPlanarReflectionFrameCount();
    if (typeof this.sceneController.preRender === 'function') {
      const pOpts = this._preRenderOpts;
      pOpts.qualityTier = this.governor?.tier ?? 0;
      pOpts.isSoftwareGl = this.effectiveSoftwareGl;
      pOpts.renderProfile = this.renderProfile;
      pOpts.aspect = aspect;
      pOpts.dt = safeDt;
      pOpts.time = b.simTime;
      pOpts.audioTextures = this._audioTexBundle;
      pOpts.ballistics = b;
      pOpts.phosphorDecayMul = this.ballistics.getPhosphorDecayMultiplier();
      this.sceneController.preRender(this.renderer, this.camera, pOpts);
    }
    this._activeReflectionPasses = getPlanarReflectionTelemetry().activePassCount;

    // 6b. Dispatch Beauty or AOV Diagnostic Pass (renderPass wrapped once in _initRenderer; zero per-frame closures)
    const activePass = debugPass && VALID_DEBUG_PASSES.includes(debugPass) ? debugPass : this.debugPass;
    const callsBeforeMain = this.renderer.info.render.calls;
    if (activePass === 'beauty') {
      this.composer.render();
      if (!this.renderPass) {
        this._lastSceneDrawCalls = Math.max(0, this.renderer.info.render.calls - callsBeforeMain);
      }
    } else {
      this._renderAovDiagnosticPass(activePass);
      this._lastSceneDrawCalls = Math.max(0, this.renderer.info.render.calls - callsBeforeMain);
    }
    if (timerStarted) this.timerRing.end();

    // 7. Update performance governor (unleashed locked tier 0 by default; adaptive opt-in) + autonomous GPU calibration
    const elapsedMs = performance.now() - frameStart;
    this.timerRing.recordCpu(elapsedMs);
    if (!this.offscreen && !force) {
      const frameDeltaMs = this._lastFrameTs > 0 ? (nowMs - this._lastFrameTs) : elapsedMs;
      this._lastFrameTs = nowMs;
      const isGpuTimer = this.timerRing.timingSource === 'gpu-timer';
      if (this._lastCalTimingSource !== this.timerRing.timingSource) {
        this._syncGpuCalibratorContext();
      }
      const govSampleMs = isGpuTimer
        ? this.timerRing.gpuMs
        : Math.max(elapsedMs, frameDeltaMs * 0.85);
      const tierChanged = this.governor.recordFrame(govSampleMs);
      let ultraChanged = false;
      if (isGpuTimer && this.timerRing.hasSample && !this.effectiveSoftwareGl) {
        const calMeta = this._calSampleMeta;
        const rInfo = this.renderer.info.render;
        calMeta.timingSource = 'gpu-timer';
        calMeta.presetId = this._presetId || this.mode;
        calMeta.engine = 'cinema3d';
        calMeta.tier = 'cinema3d';
        calMeta.drawCalls = rInfo.calls || 0;
        calMeta.sceneDrawCalls = this._lastSceneDrawCalls ?? 0;
        calMeta.triangles = rInfo.triangles || 0;
        calMeta.cpuMs = elapsedMs;
        calMeta.wallMs = frameDeltaMs;
        calMeta.qualityLevel = this.governor.tier;
        const calRes = this.gpuCalibrator.recordSample(this.timerRing.gpuMs, calMeta);
        if (calRes.recorded) {
          this._calibratedSamplesSinceSave += 1;
          if (this._calibratedSamplesSinceSave >= 180) {
            this._calibratedSamplesSinceSave = 0;
            this.gpuCalibrator.save();
          }
          const u120 = this._ultra120Meta;
          u120.timingSource = 'gpu-timer';
          u120.viewportWidth = this._lastWidth;
          u120.sampleCount = calRes.sampleCount;
          u120.p95Ms = calRes.p95Ms;
          u120.avgMs = calRes.meanMs;
          const prevUltra = this.governor.ultra120Active;
          this.governor.updateUltra120(u120);
          ultraChanged = this.governor.ultra120Active !== prevUltra;
        }
      } else {
        const u120 = this._ultra120Meta;
        u120.timingSource = this.timerRing.timingSource;
        u120.viewportWidth = this._lastWidth;
        u120.sampleCount = 0;
        u120.p95Ms = 0;
        u120.avgMs = 0;
        const prevUltra = this.governor.ultra120Active;
        this.governor.updateUltra120(u120);
        ultraChanged = this.governor.ultra120Active !== prevUltra;
      }
      if (tierChanged || ultraChanged) this.resize();
      if (this._shaderPrewarmActive) this._stepShaderPrewarm();
      if (this.effectiveSoftwareGl) this._scheduleSoftwareCooldown();
    }
  }

  _renderAovDiagnosticPass(passName) {
    const ren = this.renderer;
    const prevTarget = ren.getRenderTarget();
    const prevOverride = this.scene.overrideMaterial;

    if (passName === 'normals' || passName === 'depth') {
      const hiddenProxies = [];
      this.scene.traverse((obj) => {
        if (obj.visible && obj.userData?.aovHideInGeoPass) {
          obj.visible = false;
          hiddenProxies.push(obj);
        }
      });
      if (passName === 'depth') {
        const camDist = this.camera.position.length();
        this._depthAovMat.uniforms.uNear.value = Math.max(0.25, camDist * 0.25);
        this._depthAovMat.uniforms.uFar.value = Math.max(12.0, camDist * 2.2);
        this.scene.overrideMaterial = this._depthAovMat;
      } else {
        this.scene.overrideMaterial = this._normalAovMat;
      }
      ren.setRenderTarget(null);
      ren.clear();
      ren.render(this.scene, this.camera);
      this.scene.overrideMaterial = prevOverride;
      for (let i = 0; i < hiddenProxies.length; i++) hiddenProxies[i].visible = true;
      ren.setRenderTarget(prevTarget);
      return;
    }

    if (passName === 'bloom') {
      // Run composer's RenderPass + BloomPass offscreen (renderToScreen=false),
      // then blit the composite bloom buffer directly to screen without re-rendering the scene.
      const prevCompScreen = this.composer.renderToScreen;
      const prevBloomScreen = this.bloomPass.renderToScreen;
      this.composer.renderToScreen = false;
      this.bloomPass.renderToScreen = false;
      this.finishPass.enabled = false;
      this.composer.render();
      this.finishPass.enabled = true;
      this.bloomPass.renderToScreen = prevBloomScreen;
      this.composer.renderToScreen = prevCompScreen;

      this._aovBlitMat.uniforms.tTex.value = this.bloomPass.renderTargetsHorizontal[0].texture;
      this._aovBlitMat.uniforms.uMode.value = 0;
      this._aovBlitMat.uniforms.uExposure.value = 1.0;
      ren.setRenderTarget(null);
      ren.clear();
      ren.render(this._aovScene, this._aovCam);
      ren.setRenderTarget(prevTarget);
      return;
    }

    if (passName === 'beam') {
      const beamTex = typeof this.sceneController?.getBeamTexture === 'function'
        ? this.sceneController.getBeamTexture()
        : null;
      if (beamTex) {
        this._aovBlitMat.uniforms.tTex.value = beamTex;
        this._aovBlitMat.uniforms.uMode.value = 2;
        this._aovBlitMat.uniforms.uExposure.value = 1.15;
        ren.setRenderTarget(null);
        ren.clear();
        ren.render(this._aovScene, this._aovCam);
        ren.setRenderTarget(prevTarget);
        return;
      }
    }

    if (passName === 'fluid') {
      const fluidTex = typeof this.sceneController?.getFluidDebugTexture === 'function'
        ? this.sceneController.getFluidDebugTexture()
        : null;
      if (fluidTex) {
        this._aovBlitMat.uniforms.tTex.value = fluidTex;
        this._aovBlitMat.uniforms.uMode.value = 0;
        ren.setRenderTarget(null);
        ren.clear();
        ren.render(this._aovScene, this._aovCam);
        ren.setRenderTarget(prevTarget);
        return;
      }
    }

    // Fallback to beauty if requested AOV texture doesn't apply to this scene type
    ren.setRenderTarget(prevTarget);
    this.composer.render();
  }

  renderForSnapshot() {
    if (this.isMounted && this.active && this.renderer) {
      this.render(this._lastData || this._snapFallback, performance.now(), 0.01667, { force: true });
    }
  }

  warmupScene(steps = 72, data = null) {
    if (!this.isMounted || !this.renderer || !this.sceneController) return false;
    if (typeof this.sceneController.warmup !== 'function') return false;
    const audio = data || this._lastData || this._snapFallback;
    this.ballistics.update(audio, 1 / 60);
    this._uploadAudioDataTextures(audio, this.ballistics.state);
    this.sceneController.warmup(this.renderer, steps, audio, {
      aspect: this.camera?.aspect || 16 / 9,
      qualityTier: this.governor?.tier ?? 0,
      isSoftwareGl: this.effectiveSoftwareGl,
      renderProfile: this.renderProfile,
      audioTextures: this._audioTexBundle,
      ballistics: this.ballistics.state,
      uploadAudioStep: (stepAudio, stepDt) => {
        const bs = this.ballistics.update(stepAudio || audio, stepDt || 1 / 60);
        this._uploadAudioDataTextures(stepAudio || audio, bs);
        return bs;
      },
    });
    return true;
  }

  renderThumbnail(mode, data, timeSec = 3.2) {
    if (!this.supported) return null;
    if (!this.isMounted) {
      if (!this.mount(mode)) return null;
    } else if (this.mode !== mode || !this.sceneController) {
      this._switchScene(mode);
    }
    if (!this.renderer || !this.canvas) return null;

    this.active = true;
    this.resize();
    this.camYaw = 0;
    this.camPitch = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;
    this.hoverX = 0;
    this.hoverY = 0;
    this.pointerDu = 0;
    this.pointerDv = 0;
    this.pointerActive = 0;
    this.cameraRig?.resetView(false);
    this.ballistics.reset(timeSec);

    const audio = data || this._snapFallback;
    this.ballistics.update(audio, 1 / 60);
    this._uploadAudioDataTextures(audio, this.ballistics.state);
    if (typeof this.sceneController.warmup === 'function') {
      this.sceneController.warmup(this.renderer, this.effectiveSoftwareGl ? 12 : 18, audio, {
        aspect: this.camera?.aspect || 16 / 9,
        qualityTier: this.governor?.tier ?? 0,
        isSoftwareGl: this.effectiveSoftwareGl,
        renderProfile: this.renderProfile,
        audioTextures: this._audioTexBundle,
        ballistics: this.ballistics.state,
        uploadAudioStep: (stepAudio, stepDt) => {
          const bs = this.ballistics.update(stepAudio || audio, stepDt || 1 / 60);
          this._uploadAudioDataTextures(stepAudio || audio, bs);
          return bs;
        },
      });
    }
    // Warm up 6 steady-state frames for rich HDR glow, shockwave & phosphor persistence presence
    for (let i = 0; i < 6; i++) {
      this.render(audio, 1000 + i * 16, 0.01667, { force: true, debugPass: 'beauty' });
    }
    return this.canvas;
  }

  exportCalibratedGpuProfile() {
    this._syncGpuCalibratorContext();
    const vw = typeof window !== 'undefined' ? (window.innerWidth || this._lastWidth) : this._lastWidth;
    const vh = typeof window !== 'undefined' ? (window.innerHeight || this._lastHeight) : this._lastHeight;
    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || this._activeDpr || 1) : (this._activeDpr || 1);
    return this.gpuCalibrator.exportCalibratedTelemetryReport({
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'Sonora-AutoCalibrator',
      viewport: { width: vw, height: vh, dpr },
      width: Math.max(1, Math.round((this.canvas?.width || this._lastWidth * dpr) || vw)),
      height: Math.max(1, Math.round((this.canvas?.height || this._lastHeight * dpr) || vh)),
    });
  }

  getPerfTelemetry() {
    const renderInfo = this.renderer?.info?.render;
    const calSummary = this.gpuCalibrator.getBucketSummary(this._gpuRendererName, this._lastWidth);
    const effW = this.canvas?.width || this._lastEffectiveWidth || 0;
    const effH = this.canvas?.height || this._lastEffectiveHeight || 0;
    const effDpr = Number(this._activeDpr.toFixed(2));
    return {
      gpuMs: Number((this.timerRing.hasSample ? this.timerRing.gpuMs : 0).toFixed(3)),
      cpuMs: Number(this.timerRing.cpuMs.toFixed(3)),
      timingSource: this.timerRing.timingSource,
      qualityLevel: this.governor?.tier ?? 0,
      qualityTierLabel: this.governor?.qualityTierLabel ?? 'native-sharp',
      renderProfile: this.renderProfile,
      governorMode: this.governor?.mode ?? 'unleashed',
      unthrottled: Boolean(this.governor?.unthrottled),
      ultra120Active: Boolean(this.governor?.ultra120Active),
      calibration: calSummary,
      drawCalls: renderInfo?.calls || 0,
      sceneDrawCalls: this._lastSceneDrawCalls ?? 0,
      triangles: renderInfo?.triangles || 0,
      effectiveWidth: effW,
      effectiveHeight: effH,
      effectiveDpr: effDpr,
      activeReflectionPasses: this._activeReflectionPasses,
    };
  }

  getTelemetry() {
    const calSummary = this.gpuCalibrator.getBucketSummary(this._gpuRendererName, this._lastWidth);
    if (!this.isMounted || !this.renderer) {
      return {
        mounted: false,
        active: false,
        mode: this.mode,
        debugPass: this.debugPass,
        renderProfile: this.renderProfile,
        effectiveSoftwareGl: this.effectiveSoftwareGl,
        governorMode: this.governor?.mode ?? 'unleashed',
        unthrottled: Boolean(this.governor?.unthrottled),
        msaaSamples: 0,
        bloomMips: 0,
        bloomWidth: 0,
        bloomHeight: 0,
        hdrFloatSupported: this.hdrFloatSupported,
        khrParallelShaderCompile: this.hasParallelShaderCompile(),
        shaderPrewarm: this.getShaderPrewarmStatus(),
        contextLossCount: this.contextLossCount,
        geometries: 0,
        textures: 0,
        calls: 0,
        sceneDrawCalls: 0,
        triangles: 0,
        gpuMs: 0,
        cpuMs: 0,
        timingSource: this.timerRing.timingSource,
        disjointCount: this.timerRing.disjointCount,
        qualityTierLabel: this.governor?.qualityTierLabel ?? 'native-sharp',
        ultra120Active: Boolean(this.governor?.ultra120Active),
        calibration: calSummary,
        effectiveWidth: 0,
        effectiveHeight: 0,
        effectiveDpr: 0,
        activeReflectionPasses: 0,
        cameraOffset: Boolean(this.cameraRig?.isOffset),
        fluid: null,
        crt: null,
      };
    }
    const info = this.renderer.info;
    const effW = this.canvas?.width || this._lastEffectiveWidth || 0;
    const effH = this.canvas?.height || this._lastEffectiveHeight || 0;
    const effDpr = Number(this._activeDpr.toFixed(2));
    return {
      mounted: true,
      active: this.active,
      mode: this.mode,
      debugPass: this.debugPass,
      isSoftwareGl: this.isSoftwareGl,
      effectiveSoftwareGl: this.effectiveSoftwareGl,
      renderProfile: this.renderProfile,
      governorMode: this.governor?.mode ?? 'unleashed',
      unthrottled: Boolean(this.governor?.unthrottled),
      msaaSamples: this.hdrTarget?.samples ?? 0,
      bloomMips: this.bloomPass?.nMips ?? 0,
      bloomWidth: this.bloomPass?.renderTargetBright?.width ?? 0,
      bloomHeight: this.bloomPass?.renderTargetBright?.height ?? 0,
      hdrFloatSupported: this.hdrFloatSupported,
      khrParallelShaderCompile: this.hasParallelShaderCompile(),
      shaderPrewarm: this.getShaderPrewarmStatus(),
      contextLossCount: this.contextLossCount,
      stageExposure: this.stageExposure,
      stageBloom: this.stageBloom,
      stageRig: this.stageRig,
      ballisticsMode: this.ballistics.responseMode,
      calls: info.render.calls,
      sceneDrawCalls: this._lastSceneDrawCalls ?? 0,
      triangles: info.render.triangles,
      points: info.render.points,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      gpuMs: Number((this.timerRing.hasSample ? this.timerRing.gpuMs : 0).toFixed(3)),
      cpuMs: Number(this.timerRing.cpuMs.toFixed(3)),
      timingSource: this.timerRing.timingSource,
      disjointCount: this.timerRing.disjointCount,
      avgFrameMs: Number((this.governor?.avgMs || 0).toFixed(2)),
      qualityTier: this.governor?.tier ?? 0,
      qualityTierLabel: this.governor?.qualityTierLabel ?? 'native-sharp',
      ultra120Active: Boolean(this.governor?.ultra120Active),
      calibration: calSummary,
      dpr: effDpr,
      width: effW,
      height: effH,
      effectiveWidth: effW,
      effectiveHeight: effH,
      effectiveDpr: effDpr,
      activeReflectionPasses: this._activeReflectionPasses,
      cameraOffset: Boolean(this.cameraRig?.isOffset),
      aspect: Number((this.camera?.aspect || 0).toFixed(3)),
      fluid: typeof this.sceneController?.getFluidTelemetry === 'function'
        ? this.sceneController.getFluidTelemetry()
        : null,
      crt: typeof this.sceneController?.getCrtTelemetry === 'function'
        ? this.sceneController.getCrtTelemetry()
        : null,
      sceneMetrics: typeof this.sceneController?.getSceneMetrics === 'function'
        ? this.sceneController.getSceneMetrics()
        : null,
      colorTintHex: this.colorTintHex,
      colorTintStrength: this.colorTintStrength,
      eqLineStyle: this.eqLineStyle,
      hdrSanitizerActive: Boolean(this.sanitizerPass || this._bloomSanitizerInjected),
    };
  }

  /**
   * Suspends rendering and disposes all scene-specific geometries/materials/textures
   * while reusing the persistent WebGL2Renderer & shared procedural library across
   * engine switches (prevents browser WebGL context exhaustion on rapid cycling).
   */
  suspend() {
    this.active = false;
    this._softBusy = false;
    if (this._calibratedSamplesSinceSave > 0) {
      this._calibratedSamplesSinceSave = 0;
      this.gpuCalibrator.save();
    }
    if (this._softSyncTimer) {
      window.clearTimeout(this._softSyncTimer);
      this._softSyncTimer = 0;
    }
    if (this.isMounted) {
      this._resetShaderPrewarm({ clearDone: false });
      this._disposeCurrentScene();
    }
  }

  simulateContextLossForTest() {
    if (this._onContextLost) {
      this._onContextLost({ preventDefault() {} });
    }
    if (this._onContextRestored) {
      this._onContextRestored();
    }
    return {
      contextLossCount: this.contextLossCount,
      contextLost: this._contextLost,
      active: this.active,
    };
  }

  dispose() {
    this.active = false;
    this._softBusy = false;
    if (this._calibratedSamplesSinceSave > 0) {
      this._calibratedSamplesSinceSave = 0;
      this.gpuCalibrator.save();
    }
    if (this._softSyncTimer) {
      window.clearTimeout(this._softSyncTimer);
      this._softSyncTimer = 0;
    }
    this._detachInteractions();
    this._resetShaderPrewarm({ clearDone: true });
    this._shaderPrewarmScratchCam = null;
    this._khrParallelCompile = null;
    if (!this.isMounted) return;

    this._disposeCurrentScene();

    try {
      this.timerRing.reset();
      if (this.canvas) {
        if (this._onContextLost) this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
        if (this._onContextRestored) this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored);
      }
      this.sanitizerPass?.dispose?.();
      this.bloomPass?.dispose?.();
      this.finishPass?.dispose?.();
      this.composer?.dispose?.();
      this.hdrTarget?.dispose?.();
      this.audioSpectrumTex?.dispose?.();
      this.scopeWaveTex?.dispose?.();
      this._normalAovMat?.dispose?.();
      this._depthAovMat?.dispose?.();
      this._aovBlitMat?.dispose?.();
      this._aovQuadGeo?.dispose?.();
      this._bloomAovBaseRT?.dispose?.();
      this.library?.dispose?.();
      if (this.renderer) {
        disposePbrKitCache(this.renderer);
        this.renderer.dispose();
        const gl = this.renderer.getContext();
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
      }
    } catch {}

    if (this.canvas) {
      this.canvas.width = 1;
      this.canvas.height = 1;
      this.canvas.remove();
    }

    this._onContextLost = null;
    this._onContextRestored = null;
    this.canvas = null;
    this.renderer = null;
    this.composer = null;
    this.renderPass = null;
    this.bloomPass = null;
    this.finishPass = null;
    this.hdrTarget = null;
    this.audioSpectrumTex = null;
    this.scopeWaveTex = null;
    this._normalAovMat = null;
    this._depthAovMat = null;
    this._aovBlitMat = null;
    this._aovQuadGeo = null;
    this._aovScene = null;
    this._aovCam = null;
    this._bloomAovBaseRT = null;
    this.library = null;
    this.camera = null;
    this.scene = null;
    this.sceneController = null;
    this.isMounted = false;
  }
}
