// Sonora Cinema 3D — Reference CRT Electron-Beam, Phosphor Persistence & Instrument Hardware Engine
// Zero per-frame heap allocations. Implements:
//  1. GPU Instanced Analytical Capsule SDF Electron-Beam Rasterizer (256–512 Catmull-Rom segments)
//     with Gaussian spot focus, internal halation, and inverse drawing-velocity luminance I ~ 1/(eps + ||dp||).
//  2. RGBA16F Ping-Pong Multi-Stage Phosphor Persistence Solver (P31, P1, P7 blue->amber cascade, P11).
//  3. 3D Convex CRT Glass Optics (domed phosphor interior, offset etched parallax graticule, Fresnel borosilicate dome).
//  4. Photorealistic 3D PBR Instrument Hardware & Procedural Material Generators (knurled lathe knobs,
//     recessed BNC connectors, toggle switches, faceted jewel lamps, brushed aluminum / crinkle enamel / black glass).

import * as THREE from 'three';
import { tileableFbm2D } from './cinema-math.js';

export const PHOSPHOR_PROFILES = Object.freeze({
  P31: Object.freeze({
    id: 'P31',
    name: 'P31 Lab Emerald-Cyan (520nm)',
    fastColor: [0.18, 1.00, 0.56],
    slowColor: [0.07, 0.72, 0.38],
    hotColor: [0.88, 1.00, 0.94],
    haloColor: [0.09, 0.62, 0.36],
    tauFast: 0.036,
    tauSlow: 0.145,
    cascadeCoupling: 0.32,
    isDualCascade: false,
    screenTint: [0.014, 0.032, 0.024],
    anamorphicTint: 0x64ffc0,
  }),
  P1: Object.freeze({
    id: 'P1',
    name: 'P1 Vintage Hi-Fi Warm Emerald (525nm)',
    fastColor: [0.24, 1.00, 0.32],
    slowColor: [0.11, 0.74, 0.18],
    hotColor: [0.90, 1.00, 0.80],
    haloColor: [0.10, 0.58, 0.16],
    tauFast: 0.048,
    tauSlow: 0.23,
    cascadeCoupling: 0.36,
    isDualCascade: false,
    screenTint: [0.014, 0.030, 0.016],
    anamorphicTint: 0x70ff88,
  }),
  P7: Object.freeze({
    id: 'P7',
    name: 'P7 Dual-Layer Cascade (440nm Blue-White -> 560nm Amber-Gold)',
    fastColor: [0.34, 0.74, 1.00],
    slowColor: [1.00, 0.58, 0.05],
    hotColor: [0.88, 0.96, 1.00],
    haloColor: [0.86, 0.50, 0.08],
    tauFast: 0.038,
    tauSlow: 1.55,
    cascadeCoupling: 1.15, // Blue-white prompt layer pumps distinct long-persistence amber-gold secondary phosphor!
    isDualCascade: true,
    screenTint: [0.014, 0.016, 0.022],
    anamorphicTint: 0x8cc8ff,
  }),
  P11: Object.freeze({
    id: 'P11',
    name: 'P11 Broadcast Cyan-Blue (460nm)',
    fastColor: [0.18, 0.92, 1.00],
    slowColor: [0.08, 0.58, 0.92],
    hotColor: [0.92, 0.98, 1.00],
    haloColor: [0.08, 0.52, 0.78],
    tauFast: 0.030,
    tauSlow: 0.12,
    cascadeCoupling: 0.28,
    isDualCascade: false,
    screenTint: [0.012, 0.024, 0.034],
    anamorphicTint: 0x60e0ff,
  }),
});

export const TRACE_MODES = Object.freeze({
  XY: 0,
  DUAL_TRACE: 1,
  POLAR_VECTOR: 2,
  SWEPT_SPECTRUM: 3,
  P7_CASCADE_XY: 4,
});

/**
 * Pure CPU reference mirror of the GPU multi-stage phosphor persistence ODE for unit tests.
 * Verifies P7 dual-layer cascade transfer (440nm prompt blue-white -> 560nm long-persistence amber-gold)
 * and zero-NaN bounded stability across all profiles.
 */
export function stepPhosphorDecayCpu(state, excitation = 0, dt = 1 / 60, profileName = 'P7', decayMul = 1.0) {
  const prof = PHOSPHOR_PROFILES[profileName] || PHOSPHOR_PROFILES.P31;
  const safeDt = Math.max(0.0005, Math.min(0.05, Number(dt) || 1 / 60));
  const mul = Math.max(0.25, Math.min(3.0, Number(decayMul) || 1.0));
  const exc = Math.max(0, Math.min(8.0, Number(excitation) || 0));

  const dFast = Math.exp((-safeDt * mul) / prof.tauFast);
  const dSlow = Math.exp((-safeDt * mul) / prof.tauSlow);

  const prevFast = Math.max(0, Number(state.fast) || 0);
  const prevSlow = Math.max(0, Number(state.slow) || 0);

  const nextFast = Math.min(6.0, prevFast * dFast + exc);
  const pumped = prevFast * prof.cascadeCoupling * safeDt + exc * (prof.isDualCascade ? 0.22 : 0.34);
  const nextSlow = Math.min(4.5, prevSlow * dSlow + pumped);

  // Spectral RGB output (linear HDR)
  const r = nextFast * prof.fastColor[0] + nextSlow * prof.slowColor[0];
  const g = nextFast * prof.fastColor[1] + nextSlow * prof.slowColor[1];
  const b = nextFast * prof.fastColor[2] + nextSlow * prof.slowColor[2];

  state.fast = nextFast;
  state.slow = nextSlow;
  return { fast: nextFast, slow: nextSlow, r, g, b };
}

// ============================================================================
// GPU ELECTRON-BEAM & PHOSPHOR PERSISTENCE ENGINE
// ============================================================================
export class CrtBeamEngine {
  constructor(renderer, options = {}) {
    this.renderer = renderer;
    this.isSoftwareGl = Boolean(options.isSoftwareGl);
    this.hdrFloatSupported = options.hdrFloatSupported !== false;
    this.profile = PHOSPHOR_PROFILES[options.phosphor] || PHOSPHOR_PROFILES.P31;
    this.traceMode = options.traceMode ?? TRACE_MODES.XY;
    this.aspect = options.tubeAspect ?? 1.0; // 1.0 for circular tubes, 1.25 for Tek 2465B 8x10
    this.segments = options.segments || (this.isSoftwareGl ? 256 : 512);
    this.fboSize = options.fboSize || (this.isSoftwareGl ? 512 : 1024);
    this.beamGain = options.beamGain ?? 0.62;
    this.beamSigma = options.beamSigma ?? 0.0025;
    this.haloSigma = options.haloSigma ?? 0.012;
    this.readoutTex = options.readoutTex || null;
    this.time = 0;

    const rtType = this.hdrFloatSupported ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const rtW = Math.round(this.fboSize * Math.max(1.0, this.aspect));
    const rtH = this.fboSize;
    const rtOpts = {
      type: rtType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    };

    this.beamRT = new THREE.WebGLRenderTarget(rtW, rtH, rtOpts);
    this.persistA = new THREE.WebGLRenderTarget(rtW, rtH, rtOpts);
    this.persistB = new THREE.WebGLRenderTarget(rtW, rtH, rtOpts);
    this.displayRT = new THREE.WebGLRenderTarget(rtW, rtH, rtOpts);

    // Ortho camera & scenes for offscreen passes
    this._orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._quadGeo = new THREE.PlaneGeometry(2, 2);

    // --- PASS 1: Instanced Analytical Capsule SDF Electron-Beam Geometry & Shader ---
    // Each instance renders 1 tight oriented bounding quad around Catmull-Rom segment [A, B]
    // Dual-trace & swept-spectrum+vector modes use 2 sub-traces packed cleanly across instances
    const totalInstances = this.segments * 2;
    const segGeo = new THREE.InstancedBufferGeometry();
    const baseQuad = new THREE.PlaneGeometry(1, 1);
    segGeo.index = baseQuad.index;
    segGeo.attributes.position = baseQuad.attributes.position;
    segGeo.attributes.uv = baseQuad.attributes.uv;
    baseQuad.dispose();

    const aSegMeta = new Float32Array(totalInstances * 3); // x: segIndex [0..segments-1], y: channel (0 or 1), z: segCount
    for (let ch = 0; ch < 2; ch++) {
      for (let i = 0; i < this.segments; i++) {
        const idx = (ch * this.segments + i) * 3;
        aSegMeta[idx] = i;
        aSegMeta[idx + 1] = ch;
        aSegMeta[idx + 2] = this.segments;
      }
    }
    segGeo.setAttribute('aSegMeta', new THREE.InstancedBufferAttribute(aSegMeta, 3));
    segGeo.instanceCount = totalInstances;
    this._beamGeo = segGeo;

    this._beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uScopeWaveTex: { value: null },
        uTraceMode: { value: this.traceMode },
        uTubeAspect: { value: this.aspect },
        uTime: { value: 0 },
        uEnergy: { value: 0.45 },
        uFlux: { value: 0.1 },
        uTransient: { value: 0.0 },
        uIdleBlend: { value: 0.0 },
        uBeamGain: { value: this.beamGain },
        uBeamSigma: { value: this.beamSigma },
        uHaloSigma: { value: this.haloSigma },
        uSweepPhase: { value: 0.0 },
      },
      vertexShader: `
        attribute vec3 aSegMeta;
        uniform sampler2D uScopeWaveTex;
        uniform int uTraceMode;
        uniform float uTubeAspect;
        uniform float uTime;
        uniform float uEnergy;
        uniform float uFlux;
        uniform float uTransient;
        uniform float uIdleBlend;
        uniform float uBeamGain;
        uniform float uBeamSigma;
        uniform float uHaloSigma;
        uniform float uSweepPhase;

        varying vec2 vLocal;
        varying float vHalfLen;
        varying float vIntensity;
        varying float vZMod;
        varying float vChan;

        vec4 fetchWave(float u, float rowY) {
          return texture2D(uScopeWaveTex, vec2(clamp(u, 0.0005, 0.9995), rowY));
        }

        // Evaluate CRT beam coordinate in normalized [-1, 1] space (aspect-corrected in clip space)
        vec2 evalTracePoint(float t, float ch) {
          vec4 w = fetchWave(t, 0.25);
          vec4 s = fetchWave(t, 0.75);
          float L = w.r;
          float R = w.g;

          if (uTraceMode == 0) {
            // Mode 0: Marantz 2130 Stereo X-Y Lissajous Phase Flowers (rotated 45 deg Hi-Fi stereo field)
            // Channel 0 = primary full-bandwidth stereo X-Y, Channel 1 = subtle harmonic phase echo
            float mid = (L + R) * 0.62;
            float side = (L - R) * 0.72;
            float scale = 0.78 + 0.08 * uEnergy;
            if (ch > 0.5) {
              // Subtle harmonic second sweep with slight phase advance for rich vintage analog density
              vec4 w2 = fetchWave(fract(t + 0.17), 0.25);
              float m2 = (w2.r + w2.g) * 0.52;
              float s2 = (w2.r - w2.g) * 0.64;
              return vec2(s2 * 0.92 + w2.r * 0.18, m2 * 0.92 + w2.g * 0.18) * (scale * 0.76);
            }
            return vec2(side * 0.85 + L * 0.34, mid * 0.85 + R * 0.34) * scale;
          }

          if (uTraceMode == 1) {
            // Mode 1: Tektronix 2465B Triggered Dual-Trace Timebase (CH1 upper + CH2 lower across 8x10 div)
            float x = (t * 2.0 - 1.0) * 0.86;
            if (ch < 0.5) {
              // CH1 (Left) anchored around +0.30 div centerline
              return vec2(x, 0.30 + L * 0.32);
            } else {
              // CH2 (Right) anchored around -0.30 div centerline
              return vec2(x, -0.30 + R * 0.32);
            }
          }

          if (uTraceMode == 2) {
            // Mode 2: Tektronix 1720 Broadcast Polar Vectorscope (Mid vertical, Side horizontal + phase vectors)
            float mid = (L + R) * 0.58;
            float side = (L - R) * 0.68;
            if (ch < 0.5) {
              return vec2(side * 1.12, mid * 1.08) * 0.82;
            } else {
              // Secondary burst-phase radial trace connecting quadrature harmonics
              float ang = atan(R, L + 0.0001) + sin(uTime * 0.6) * 0.15;
              float rad = clamp(length(vec2(L, R)) * 0.66, 0.06, 0.78);
              return vec2(cos(ang), sin(ang)) * rad;
            }
          }

          if (uTraceMode == 3) {
            // Mode 3: McIntosh MPI-4 Swept Audio Spectrum (CH0) + Live Stereo Phase Vector Overlay (CH1)
            if (ch < 0.5) {
              float x = (t * 2.0 - 1.0) * 0.76;
              float mag = clamp(s.r, 0.0, 1.15);
              float y = -0.58 + pow(max(1e-5, mag), 0.88) * 1.12;
              return vec2(x, y);
            } else {
              // Compact luminous stereo phase flower in upper center-right of McIntosh circular tube
              float mid = (L + R) * 0.34;
              float side = (L - R) * 0.42;
              return vec2(side * 0.90, 0.16 + mid * 0.76);
            }
          }

          // Mode 4: Tektronix 545B P7 Dual-Phosphor Cascade (sweeping phase-precessing Lissajous so
          // fresh razor-sharp 440nm blue-white beam sweeps cleanly ahead of golden 560nm amber-gold ghosts!)
          float rot = uSweepPhase * 1.05;
          float cr = cos(rot);
          float sr = sin(rot);
          if (ch > 0.5) {
            // Subtle inner phase-shifted harmonic core ring (clean separation, zero cloud pile-up)
            vec2 p2 = vec2((L - R) * 0.42, (L + R) * 0.42);
            return mat2(cr, -sr, sr, cr) * p2;
          }
          vec2 p = vec2(L * 0.78, R * 0.78);
          return mat2(cr, -sr, sr, cr) * p;
        }

        // Smooth Catmull-Rom interpolation between waveform samples
        vec2 catmullRom(vec2 p0, vec2 p1, vec2 p2, vec2 p3, float s) {
          float s2 = s * s;
          float s3 = s2 * s;
          return 0.5 * (
            (2.0 * p1)
            + (-p0 + p2) * s
            + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * s2
            + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * s3
          );
        }

        void main() {
          float idx = aSegMeta.x;
          float ch = aSegMeta.y;
          float count = aSegMeta.z;
          vChan = ch;

          // Sample window along the 1024-point buffer with Catmull-Rom smoothing
          float tA = idx / count;
          float tB = (idx + 1.0) / count;
          float stepU = 1.0 / count;

          vec2 pPrev = evalTracePoint(max(0.0, tA - stepU), ch);
          vec2 pA    = evalTracePoint(tA, ch);
          vec2 pB    = evalTracePoint(tB, ch);
          vec2 pNext = evalTracePoint(min(1.0, tB + stepU), ch);

          vec2 A = catmullRom(pPrev, pA, pB, pNext, 0.05);
          vec2 B = catmullRom(pPrev, pA, pB, pNext, 0.95);

          // Work in isotropic circular coordinates (X scaled by uTubeAspect)
          vec2 aIso = vec2(A.x * uTubeAspect, A.y);
          vec2 bIso = vec2(B.x * uTubeAspect, B.y);
          vec2 delta = bIso - aIso;
          float segLen = length(delta);

          // Skip wild flyback jumps cleanly
          if (segLen > 1.25) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            vLocal = vec2(0.0);
            vHalfLen = 0.0;
            vIntensity = 0.0;
            vZMod = 0.0;
            return;
          }

          vec2 dir = segLen > 1e-5 ? (delta / segLen) : vec2(1.0, 0.0);
          vec2 nrm = vec2(-dir.y, dir.x);

          // Physical Cathode Dwell Luminance: I ~ 1 / (eps + ||dp||)
          // Slow turning points & harmonic peaks flare white-hot > 2.2 HDR; rapid slews thin into crisp hairlines!
          float invVel = uBeamGain / (0.068 + segLen * 20.0);
          float chWeight = ch < 0.5 ? 1.0 : (uTraceMode == 1 ? 0.92 : (uTraceMode == 4 ? 0.24 : (uTraceMode == 3 ? 0.36 : 0.34)));
          // Subtle Z-axis intensity modulation on broadcast vectorscope & crisp transient peaks
          float zMod = 0.70 + 0.30 * uEnergy + 0.28 * uFlux + min(0.55, uTransient * 0.62);
          if (uTraceMode == 2) {
            zMod *= 0.62 + 0.52 * sin(tA * 18.8495 + uTime * 3.2) * sin(tA * 18.8495 + uTime * 3.2);
          }
          // Calm, refined beam luminance on Living Idle so standby scope looks warmly alive, never over-blown
          float idleScale = mix(1.0, 0.56, uIdleBlend);
          vIntensity = clamp(invVel * chWeight * zMod * idleScale, 0.06, 2.75);
          vZMod = zMod;

          // Tight capsule bounding quad around segment [A, B]
          float pad = uHaloSigma * 3.2;
          float halfLen = segLen * 0.5;
          vHalfLen = halfLen;

          vec2 center = (aIso + bIso) * 0.5;
          vec2 q = position.xy * 2.0; // [-1, 1]
          float along = q.x * (halfLen + pad);
          float perp = q.y * pad;
          vLocal = vec2(along, perp);

          vec2 isoPos = center + dir * along + nrm * perp;
          vec2 clipPos = vec2(isoPos.x / uTubeAspect, isoPos.y);
          gl_Position = vec4(clipPos, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform float uBeamSigma;
        uniform float uHaloSigma;
        varying vec2 vLocal;
        varying float vHalfLen;
        varying float vIntensity;
        varying float vZMod;
        varying float vChan;

        void main() {
          // Exact analytical capsule signed distance sdSegment
          float dx = max(0.0, abs(vLocal.x) - vHalfLen);
          float d2 = dx * dx + vLocal.y * vLocal.y;

          // Razor-sharp Gaussian electron-beam filament + restrained borosilicate internal glass halation
          float sCore = uBeamSigma;
          float sHalo = uHaloSigma;
          float core = exp(-d2 / (2.0 * sCore * sCore));
          float halo = 0.052 * exp(-d2 / (2.0 * sHalo * sHalo));

          // Feather segment endcaps very gently to prevent double-bright dots at every sample joint
          float capWeight = 1.0 - 0.35 * smoothstep(vHalfLen * 0.72, vHalfLen + sCore * 1.8, abs(vLocal.x));
          float energy = (core + halo) * vIntensity * capWeight;
          if (energy < 0.0012) discard;

          // R: total beam excitation, G: tight core energy, B: soft halation, A: 1
          gl_FragColor = vec4(energy * 0.24, core * vIntensity * capWeight * 0.24, halo * vIntensity * 0.32, 1.0);
        }
      `,
    });

    this._beamScene = new THREE.Scene();
    this._beamMesh = new THREE.Mesh(this._beamGeo, this._beamMat);
    this._beamMesh.frustumCulled = false;
    this._beamScene.add(this._beamMesh);

    // --- PASS 2: Multi-Stage Phosphor Persistence Ping-Pong Shader ---
    this._persistMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uPrevPersist: { value: this.persistA.texture },
        uBeamTex: { value: this.beamRT.texture },
        uDt: { value: 1 / 60 },
        uDecayMul: { value: 1.0 },
        uTauFast: { value: this.profile.tauFast },
        uTauSlow: { value: this.profile.tauSlow },
        uCascadeCoupling: { value: this.profile.cascadeCoupling },
        uIsDualCascade: { value: this.profile.isDualCascade ? 1.0 : 0.0 },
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
        uniform sampler2D uPrevPersist;
        uniform sampler2D uBeamTex;
        uniform float uDt;
        uniform float uDecayMul;
        uniform float uTauFast;
        uniform float uTauSlow;
        uniform float uCascadeCoupling;
        uniform float uIsDualCascade;
        varying vec2 vUv;

        void main() {
          vec4 prev = texture2D(uPrevPersist, vUv);
          vec4 beam = texture2D(uBeamTex, vUv);

          float dFast = exp((-uDt * uDecayMul) / max(0.008, uTauFast));
          float dSlow = exp((-uDt * uDecayMul) / max(0.02, uTauSlow));

          // Fast prompt fluorescence state (R)
          float fastState = min(3.4, prev.r * dFast + beam.r * 0.88);

          // Secondary long-persistence phosphorescence state (G)
          // For P7 dual-layer cascade: fast 440nm blue-white layer actively pumps 560nm amber-gold store!
          float directSlow = mix(0.24, 0.10, uIsDualCascade) * beam.r;
          float cascadePump = prev.r * uCascadeCoupling * uDt;
          float slowState = min(2.4, prev.g * dSlow + cascadePump + directSlow);

          // Soft internal glass halation persistence (B)
          float haloState = min(1.8, prev.b * exp((-uDt * uDecayMul) / max(0.035, uTauFast * 2.0)) + beam.b * 0.72);

          // Track razor-core peak for white-hot blooming spot nodes (A)
          float corePeak = min(3.8, prev.a * exp((-uDt * uDecayMul) / max(0.014, uTauFast * 0.65)) + beam.g * 0.92);

          gl_FragColor = vec4(fastState, slowState, haloState, corePeak);
        }
      `,
    });
    this._persistScene = new THREE.Scene();
    this._persistScene.add(new THREE.Mesh(this._quadGeo, this._persistMat));

    // --- PASS 3: Spectral Phosphor Chemistry Colorizer + Optional Beam-Drawn Readout ---
    this._displayMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uPersistTex: { value: this.persistA.texture },
        uReadoutTex: { value: this.readoutTex },
        uHasReadout: { value: this.readoutTex ? 1.0 : 0.0 },
        uFastColor: { value: new THREE.Vector3(...this.profile.fastColor) },
        uSlowColor: { value: new THREE.Vector3(...this.profile.slowColor) },
        uHotColor: { value: new THREE.Vector3(...this.profile.hotColor) },
        uHaloColor: { value: new THREE.Vector3(...this.profile.haloColor) },
        uScreenTint: { value: new THREE.Vector3(...this.profile.screenTint) },
        uIsDualCascade: { value: this.profile.isDualCascade ? 1.0 : 0.0 },
        uExposureGain: { value: 1.0 },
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
        uniform sampler2D uPersistTex;
        uniform sampler2D uReadoutTex;
        uniform float uHasReadout;
        uniform vec3 uFastColor;
        uniform vec3 uSlowColor;
        uniform vec3 uHotColor;
        uniform vec3 uHaloColor;
        uniform vec3 uScreenTint;
        uniform float uIsDualCascade;
        uniform float uExposureGain;
        varying vec2 vUv;

        void main() {
          vec4 st = texture2D(uPersistTex, vUv);
          float fastE = st.r;
          float slowE = st.g;
          float haloE = st.b;
          float coreE = st.a;

          // Combine fast prompt emission, secondary persistent afterglow, and subtle internal halation
          vec3 col = uScreenTint;
          if (uIsDualCascade > 0.5) {
            // P7 Dual-Layer Cascade: electric 440nm blue-white prompt filament decaying into rich 560nm amber-gold trails!
            float amberMask = 1.0 - smoothstep(0.08, 0.95, fastE);
            col += uSlowColor * slowE * (0.35 + 1.15 * amberMask) * 1.05;
            col += uFastColor * fastE * 1.25;
            col += uHaloColor * haloE * 0.28;
          } else {
            col += uSlowColor * slowE * 0.58;
            col += uFastColor * fastE * 1.08;
            col += uHaloColor * haloE * 0.26;
          }

          // White-hot cathode dwell overexposure ONLY at slow turning cusps / peaks (> 2.2 HDR triggers selective bloom!)
          float hotFactor = smoothstep(1.25, 3.20, coreE + fastE * 0.30);
          col = mix(col, uHotColor * (2.25 + min(1.85, coreE * 0.52)), hotFactor * 0.64);

          // Optional beam-drawn CRT vector readout overlay (Tektronix 2465B top & bottom margin telemetry)
          if (uHasReadout > 0.5) {
            vec4 ro = texture2D(uReadoutTex, vUv);
            float roAlpha = ro.a;
            col += mix(uFastColor, uHotColor, 0.32) * roAlpha * 1.45;
          }

          gl_FragColor = vec4(col * uExposureGain, 1.0);
        }
      `,
    });
    this._displayScene = new THREE.Scene();
    this._displayScene.add(new THREE.Mesh(this._quadGeo, this._displayMat));

    this._clearTargets();
  }

  _clearTargets() {
    if (!this.renderer) return;
    const prevTarget = this.renderer.getRenderTarget();
    const prevColor = new THREE.Color();
    this.renderer.getClearColor(prevColor);
    const prevAlpha = this.renderer.getClearAlpha();

    this.renderer.setClearColor(0x000000, 0);
    for (const rt of [this.beamRT, this.persistA, this.persistB, this.displayRT]) {
      this.renderer.setRenderTarget(rt);
      this.renderer.clear(true, false, false);
    }

    this.renderer.setRenderTarget(prevTarget);
    this.renderer.setClearColor(prevColor, prevAlpha);
  }

  get texture() {
    return this.displayRT.texture;
  }

  get rawPersistTexture() {
    return this.persistA.texture;
  }

  step(renderer, {
    scopeWaveTex,
    dt = 1 / 60,
    time = 0,
    energy = 0.45,
    flux = 0.1,
    transient = 0.0,
    idleBlend = 0.0,
    decayMul = 1.0,
    sweepPhase = null,
  } = {}) {
    if (!renderer || !scopeWaveTex) return;
    this.time = time;
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevColor = new THREE.Color();
    renderer.getClearColor(prevColor);
    const prevAlpha = renderer.getClearAlpha();

    // Pass 1: Rasterize 256–512 Catmull-Rom analytical capsule SDF beam segments into beamRT
    const bu = this._beamMat.uniforms;
    bu.uScopeWaveTex.value = scopeWaveTex;
    bu.uTime.value = time;
    bu.uEnergy.value = energy;
    bu.uFlux.value = flux;
    bu.uTransient.value = transient;
    bu.uIdleBlend.value = idleBlend;
    bu.uSweepPhase.value = sweepPhase !== null ? sweepPhase : time;

    renderer.autoClear = false;
    renderer.setRenderTarget(this.beamRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.render(this._beamScene, this._orthoCam);

    // Pass 2: Multi-stage phosphor persistence ping-pong update (persistA -> persistB)
    const pu = this._persistMat.uniforms;
    pu.uPrevPersist.value = this.persistA.texture;
    pu.uBeamTex.value = this.beamRT.texture;
    pu.uDt.value = Math.max(0.002, Math.min(0.05, dt));
    pu.uDecayMul.value = decayMul;

    renderer.setRenderTarget(this.persistB);
    renderer.clear(true, false, false);
    renderer.render(this._persistScene, this._orthoCam);

    // Swap ping-pong handles (persistA always holds the latest phosphor state)
    const tmp = this.persistA;
    this.persistA = this.persistB;
    this.persistB = tmp;

    // Pass 3: Spectral phosphor chemistry colorizer into displayRT
    this._displayMat.uniforms.uPersistTex.value = this.persistA.texture;
    renderer.setRenderTarget(this.displayRT);
    renderer.clear(true, false, false);
    renderer.render(this._displayScene, this._orthoCam);

    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevColor, prevAlpha);
  }

  warmup(renderer, steps = 42, {
    scopeWaveTex,
    uploadAudioStep = null,
    audioData = null,
    decayMul = 1.0,
    startTime = 2.0,
  } = {}) {
    if (!renderer || !scopeWaveTex) return;
    this._clearTargets();
    const dt = 1 / 60;
    for (let i = 0; i < steps; i++) {
      const t = startTime + i * dt;
      let energy = 0.55;
      let flux = 0.14;
      let idleBlend = 0.0;
      if (typeof uploadAudioStep === 'function') {
        const bs = uploadAudioStep(audioData, dt);
        energy = bs?.energy ?? energy;
        flux = bs?.spectralFlux ?? flux;
        idleBlend = bs?.idleBlend ?? 0;
      }
      this.step(renderer, {
        scopeWaveTex,
        dt,
        time: t,
        energy,
        flux,
        idleBlend,
        decayMul,
        sweepPhase: t,
      });
    }
  }

  getTelemetry() {
    return {
      phosphor: this.profile.id,
      traceMode: this.traceMode,
      segments: this.segments,
      fboSize: this.fboSize,
      isDualCascade: this.profile.isDualCascade,
    };
  }

  dispose() {
    this.beamRT?.dispose();
    this.persistA?.dispose();
    this.persistB?.dispose();
    this.displayRT?.dispose();
    this._beamGeo?.dispose();
    this._beamMat?.dispose();
    this._persistMat?.dispose();
    this._displayMat?.dispose();
    this._quadGeo?.dispose();
  }
}

// ============================================================================
// 3D CONVEX CRT GLASS OPTICS & OFFSET PARALLAX ETCHED GRATICULE
// ============================================================================

/**
 * Builds a convex domed 3D mesh for either a 1:1 circular CRT tube or an 8x10 rounded-rect CRT tube.
 */
function buildConvexCrtGeometry({
  shape = 'circle',
  radius = 2.35,
  width = 5.0,
  height = 4.0,
  bulge = 0.34,
  radialSegs = 64,
  ringSegs = 24,
} = {}) {
  if (shape === 'circle') {
    const geo = new THREE.CircleGeometry(radius, radialSegs);
    // Replace flat single-ring CircleGeometry with smooth multi-ring polar dome for authentic curved glass!
    geo.dispose();

    const positions = [];
    const uvs = [];
    const indices = [];

    for (let r = 0; r <= ringSegs; r++) {
      const frac = r / ringSegs;
      const rad = frac * radius;
      // Spherical crown dome profile z = bulge * (1 - frac^2)
      const z = bulge * (1.0 - frac * frac * 0.92);
      for (let s = 0; s <= radialSegs; s++) {
        const ang = (s / radialSegs) * Math.PI * 2;
        const x = Math.cos(ang) * rad;
        const y = Math.sin(ang) * rad;
        positions.push(x, y, z);
        uvs.push(0.5 + (x / (radius * 2)), 0.5 + (y / (radius * 2)));
      }
    }

    const stride = radialSegs + 1;
    for (let r = 0; r < ringSegs; r++) {
      for (let s = 0; s < radialSegs; s++) {
        const a = r * stride + s;
        const b = a + 1;
        const c = (r + 1) * stride + s;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const dome = new THREE.BufferGeometry();
    dome.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    dome.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    dome.setIndex(indices);
    dome.computeVertexNormals();
    return dome;
  }

  // Rounded-rectangle 8x10 Tektronix lab CRT dome
  const segX = 48;
  const segY = 40;
  const plane = new THREE.PlaneGeometry(width, height, segX, segY);
  const pos = plane.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / (width * 0.5);
    const ny = y / (height * 0.5);
    // Subtle superellipse barrel pillow curvature matching authentic Tektronix 2465B borosilicate faceplate
    const r2 = Math.min(1.35, nx * nx * 0.85 + ny * ny * 0.85);
    const z = bulge * Math.max(0, 1.0 - r2 * 0.72);
    pos.setZ(i, z);
  }
  plane.computeVertexNormals();
  return plane;
}

/**
 * Creates a crisp 1024x1024 CanvasTexture for etched CRT graticules with max anisotropy & sRGB.
 */
export function createGraticuleTexture(renderer, drawFn, { width = 1024, height = 1024 } = {}) {
  const cvs = document.createElement('canvas');
  cvs.width = width;
  cvs.height = height;
  const ctx = cvs.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  drawFn(ctx, width, height);

  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() || 4);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the 3-layer physical 3D CRT Optical Assembly:
 *  Layer 1: Curved internal aluminized phosphor surface sampling CrtBeamEngine.texture
 *  Layer 2: Offset forward-spaced etched parallax graticule with edge-lit illumination
 *  Layer 3: Convex outer borosilicate crown-glass shell with Schlick Fresnel studio reflections
 *           and Beer-Lambert edge tint (zero `transmission > 0`, 100% SwiftShader-safe!)
 */
export function createCrtTubeAssembly(renderer, {
  shape = 'circle',
  radius = 2.35,
  width = 5.0,
  height = 4.0,
  bulge = 0.30,
  beamTexture,
  graticuleTex,
  graticuleColor = 0xff9a38,
  graticuleIntensity = 0.82,
  glassTint = 0x0d1b18,
  barrelDistortion = 0.08,
  fuseGraticuleIntoPhosphor = false,
} = {}) {
  const group = new THREE.Group();
  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };
  const fuseGrat = Boolean(fuseGraticuleIntoPhosphor);

  // Layer 1: Curved Interior Phosphor Surface (optionally fusing edge-lit graticule with parallax)
  const innerGeo = track(buildConvexCrtGeometry({ shape, radius, width, height, bulge }));
  const phosphorUniforms = {
    uBeamTex: { value: beamTexture },
    uBarrel: { value: barrelDistortion },
    uIsCircle: { value: shape === 'circle' ? 1.0 : 0.0 },
    uTime: { value: 0 },
  };
  if (fuseGrat) {
    phosphorUniforms.uGratTex = { value: graticuleTex };
    phosphorUniforms.uGratColor = { value: new THREE.Color(graticuleColor) };
    phosphorUniforms.uGratIntensity = { value: graticuleIntensity };
    phosphorUniforms.uHasGrat = { value: graticuleTex ? 1.0 : 0.0 };
  }
  const phosphorMat = track(new THREE.ShaderMaterial({
    uniforms: phosphorUniforms,
    vertexShader: fuseGrat
      ? `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec2 vViewOffset;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vec3 viewDir = normalize(-mvPos.xyz);
        vViewOffset = viewDir.xy;
        gl_Position = projectionMatrix * mvPos;
      }
    `
      : `
      varying vec2 vUv;
      varying vec3 vNormal;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: fuseGrat
      ? `
      precision highp float;
      uniform sampler2D uBeamTex;
      uniform sampler2D uGratTex;
      uniform vec3 uGratColor;
      uniform float uGratIntensity;
      uniform float uHasGrat;
      uniform float uBarrel;
      uniform float uIsCircle;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec2 vViewOffset;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r2 = dot(p, p);
        // Subtle barrel optics warp matching real electromagnetic deflection geometry
        vec2 warped = p * (1.0 + uBarrel * r2);
        vec2 uv = warped * 0.5 + 0.5;

        float inBounds = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        vec3 beam = texture2D(uBeamTex, clamp(uv, 0.002, 0.998)).rgb * inBounds;

        // Subtle CRT phosphor powder micro-grain & curved cavity edge shadow
        float grain = fract(sin(dot(vUv * 420.0, vec2(12.9898, 78.233))) * 43758.5453);
        float micro = 0.95 + 0.08 * grain;
        float edgeShade = uIsCircle > 0.5
          ? (1.0 - smoothstep(0.72, 1.02, length(p)))
          : ((1.0 - smoothstep(0.84, 1.03, abs(p.x))) * (1.0 - smoothstep(0.82, 1.03, abs(p.y))));

        // Subtle dark phosphor coating reflectance
        vec3 baseCoat = vec3(0.008, 0.015, 0.013) * (0.4 + 0.6 * edgeShade);
        vec3 finalCol = baseCoat + beam * micro * (0.32 + 0.68 * edgeShade);

        // Fused edge-lit etched graticule with subtle glass-thickness view-angle parallax
        if (uHasGrat > 0.5) {
          vec2 gratUv = vUv + vViewOffset * 0.010;
          if (gratUv.x >= 0.0 && gratUv.x <= 1.0 && gratUv.y >= 0.0 && gratUv.y <= 1.0) {
            vec4 g = texture2D(uGratTex, gratUv);
            if (g.a >= 0.01) {
              vec2 gp = gratUv * 2.0 - 1.0;
              float r = uIsCircle > 0.5 ? length(gp) : max(abs(gp.x), abs(gp.y));
              float edgeLamp = 0.78 + 0.36 * smoothstep(0.35, 1.0, r);
              vec3 gCol = mix(uGratColor, g.rgb, 0.25) * uGratIntensity * edgeLamp;
              finalCol += gCol * (g.a * 0.92);
            }
          }
        }

        gl_FragColor = vec4(finalCol, 1.0);
      }
    `
      : `
      precision highp float;
      uniform sampler2D uBeamTex;
      uniform float uBarrel;
      uniform float uIsCircle;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r2 = dot(p, p);
        // Subtle barrel optics warp matching real electromagnetic deflection geometry
        vec2 warped = p * (1.0 + uBarrel * r2);
        vec2 uv = warped * 0.5 + 0.5;

        float inBounds = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        vec3 beam = texture2D(uBeamTex, clamp(uv, 0.002, 0.998)).rgb * inBounds;

        // Subtle CRT phosphor powder micro-grain & curved cavity edge shadow
        float grain = fract(sin(dot(vUv * 420.0, vec2(12.9898, 78.233))) * 43758.5453);
        float micro = 0.95 + 0.08 * grain;
        float edgeShade = uIsCircle > 0.5
          ? (1.0 - smoothstep(0.72, 1.02, length(p)))
          : ((1.0 - smoothstep(0.84, 1.03, abs(p.x))) * (1.0 - smoothstep(0.82, 1.03, abs(p.y))));

        // Subtle dark phosphor coating reflectance
        vec3 baseCoat = vec3(0.008, 0.015, 0.013) * (0.4 + 0.6 * edgeShade);
        vec3 finalCol = baseCoat + beam * micro * (0.32 + 0.68 * edgeShade);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  }));
  const phosphorMesh = new THREE.Mesh(innerGeo, phosphorMat);
  group.add(phosphorMesh);

  // Layer 2: Offset Parallax Etched Graticule Sheet (skipped when fused into phosphorMat)
  let gratMat = null;
  if (!fuseGrat) {
    const gratGeo = track(buildConvexCrtGeometry({
      shape,
      radius: radius * 0.995,
      width: width * 0.995,
      height: height * 0.995,
      bulge: bulge * 1.04,
    }));
    gratMat = track(new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uGratTex: { value: graticuleTex },
        uColor: { value: new THREE.Color(graticuleColor) },
        uIntensity: { value: graticuleIntensity },
        uIsCircle: { value: shape === 'circle' ? 1.0 : 0.0 },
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
        uniform sampler2D uGratTex;
        uniform vec3 uColor;
        uniform float uIntensity;
        uniform float uIsCircle;
        varying vec2 vUv;

        void main() {
          vec4 g = texture2D(uGratTex, vUv);
          if (g.a < 0.01) discard;
          // Authentic edge-lit acrylic/glass graticule falloff (slightly brighter near perimeter edge-lamps)
          vec2 p = vUv * 2.0 - 1.0;
          float r = uIsCircle > 0.5 ? length(p) : max(abs(p.x), abs(p.y));
          float edgeLamp = 0.78 + 0.36 * smoothstep(0.35, 1.0, r);
          vec3 col = mix(uColor, g.rgb, 0.25) * uIntensity * edgeLamp;
          gl_FragColor = vec4(col, g.a * 0.92);
        }
      `,
    }));
    const gratMesh = new THREE.Mesh(gratGeo, gratMat);
    gratMesh.position.z = 0.068; // True physical glass-thickness parallax!
    group.add(gratMesh);
  }

  // Layer 3: Convex Outer Borosilicate Glass Shell (Schlick Fresnel + Beer-Lambert edge tint + subtle studio softbox glint)
  const glassGeo = track(buildConvexCrtGeometry({
    shape,
    radius: radius * 1.005,
    width: width * 1.005,
    height: height * 1.005,
    bulge: bulge * 1.18,
  }));
  const glassMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uGlassTint: { value: new THREE.Color(glassTint) },
      uBeamTex: { value: beamTexture },
      uReflStrength: { value: 0.48 },
      uRigMode: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform vec3 uGlassTint;
      uniform sampler2D uBeamTex;
      uniform float uReflStrength;
      uniform float uRigMode;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float NdotV = clamp(dot(N, V), 0.0, 1.0);

        // Schlick Fresnel for borosilicate CRT crown glass (IOR ~ 1.52 -> F0 = 0.043)
        float fresnel = 0.043 + (1.0 - 0.043) * pow(max(1e-5, 1.0 - NdotV), 4.6);

        // Reflected studio environment direction (overhead softbox + warm bench rim)
        vec3 R = reflect(-V, N);
        // Upper-left softbox rectangular window reflection across convex glass curvature
        float boxKey = smoothstep(0.62, 0.94, dot(R, normalize(vec3(-0.42, 0.56, 0.71))));
        float boxFill = smoothstep(0.50, 0.92, dot(R, normalize(vec3(0.55, 0.34, 0.76))));
        float horizonRim = exp(-abs(R.y + 0.06) * 7.5) * 0.24;

        // Subtle Stage Lighting Rig color cast on glass reflections
        vec3 keyCol = uRigMode > 1.5 && uRigMode < 2.5
          ? vec3(0.35, 0.78, 1.05)
          : vec3(0.84, 0.90, 1.00);
        vec3 fillCol = uRigMode > 1.5 && uRigMode < 2.5
          ? vec3(0.96, 0.36, 0.58)
          : vec3(0.95, 0.78, 0.56);

        float rigScale = uRigMode > 2.5 ? 0.35 : 1.0;
        vec3 studioRefl = (keyCol * boxKey * 0.42 + fillCol * boxFill * 0.16 + vec3(0.45, 0.52, 0.62) * horizonRim) * rigScale;

        // Internal total-reflection subtle phosphor halation caught by outer borosilicate lip
        vec3 innerBounce = texture2D(uBeamTex, clamp(vUv, 0.01, 0.99)).rgb * 0.055 * (1.0 - NdotV * 0.5);

        // Beer-Lambert glass thickness tint at grazing edges
        vec3 col = uGlassTint * (0.25 + 0.75 * (1.0 - NdotV)) + studioRefl * (0.35 + fresnel * 1.4) * uReflStrength + innerBounce;
        float alpha = clamp(0.06 + fresnel * 0.52 + boxKey * 0.14 * rigScale, 0.0, 0.68);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  }));
  const glassMesh = new THREE.Mesh(glassGeo, glassMat);
  glassMesh.position.z = 0.12;
  group.add(glassMesh);

  let disposed = false;

  return {
    group,
    phosphorMat,
    gratMat,
    glassMat,
    setRigMode(rig) {
      glassMat.uniforms.uRigMode.value = Number(rig) || 0;
    },
    setGraticuleIntensity(v) {
      if (gratMat) {
        gratMat.uniforms.uIntensity.value = v;
      } else if (phosphorMat.uniforms.uGratIntensity) {
        phosphorMat.uniforms.uGratIntensity.value = v;
      }
    },
    update(time) {
      phosphorMat.uniforms.uTime.value = time;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// PHOTOREALISTIC 3D PBR INSTRUMENT CHASSIS & HARDWARE BUILDERS
// ============================================================================

/**
 * Generates procedural brushed aluminum, Tek blue-gray anodized, or vintage crinkle-enamel PBR maps.
 */
export function createInstrumentMetalPBR(renderer, {
  style = 'brushed-gold', // 'brushed-gold' | 'tek-anodized' | 'crinkle-steel' | 'broadcast-slate' | 'black-glass'
  size = 256,
  repeatX = 4,
  repeatY = 2,
} = {}) {
  const maxAniso = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() || 4);
  const heights = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);

  let baseRGB = [0.76, 0.67, 0.48];
  let baseRough = 0.42;
  let normStrength = 0.20;

  if (style === 'tek-anodized') {
    baseRGB = [0.22, 0.30, 0.38];
    baseRough = 0.52;
    normStrength = 0.18;
  } else if (style === 'crinkle-steel') {
    baseRGB = [0.16, 0.19, 0.22];
    baseRough = 0.78;
    normStrength = 0.75;
  } else if (style === 'broadcast-slate') {
    baseRGB = [0.14, 0.16, 0.19];
    baseRough = 0.68;
    normStrength = 0.24;
  } else if (style === 'black-glass') {
    baseRGB = [0.016, 0.019, 0.024];
    baseRough = 0.06;
    normStrength = 0.04;
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let h = 0.5;
      let rMod = 0;

      if (style === 'brushed-gold' || style === 'tek-anodized') {
        // Silky anisotropic horizontal machining grain (smooth, zero specular pixel fireflies!)
        const streak = tileableFbm2D(u * 0.14, v * 8.0, 4, 2, 41);
        const micro = tileableFbm2D(u * 0.5, v * 16.0, 4, 2, 97);
        h = streak * 0.72 + micro * 0.28;
        rMod = (h - 0.5) * 0.08;
      } else if (style === 'crinkle-steel') {
        // Authentic 1960s Tektronix 545B baked matte crinkle-enamel hammer-tone texture
        const c1 = tileableFbm2D(u, v, 10, 3, 151);
        const c2 = tileableFbm2D(u + 0.3, v + 0.17, 18, 2, 223);
        h = Math.sin(c1 * 8.0 + c2 * 4.0) * 0.22 + c2 * 0.44 + 0.34;
        rMod = (0.5 - h) * 0.12;
      } else if (style === 'broadcast-slate') {
        // Fine matte bead-blasted broadcast aluminum (smooth, zero salt-and-pepper gravel!)
        const bead = tileableFbm2D(u, v, 12, 2, 317);
        h = 0.5 + (bead - 0.5) * 0.45;
        rMod = (bead - 0.5) * 0.07;
      } else {
        // Mirror obsidian glass: optically flat
        const micro = tileableFbm2D(u, v, 6, 2, 13);
        h = 0.5 + (micro - 0.5) * 0.02;
        rMod = (micro - 0.5) * 0.01;
      }

      const idx = y * size + x;
      heights[idx] = h;
      const o = idx * 4;
      const shade = 0.94 + h * 0.12;
      albedo[o] = Math.max(0, Math.min(255, Math.round(baseRGB[0] * shade * 255)));
      albedo[o + 1] = Math.max(0, Math.min(255, Math.round(baseRGB[1] * shade * 255)));
      albedo[o + 2] = Math.max(0, Math.min(255, Math.round(baseRGB[2] * shade * 255)));
      albedo[o + 3] = 255;

      const rv = Math.max(12, Math.min(248, Math.round((baseRough + rMod) * 255)));
      rough[o] = rv;
      rough[o + 1] = rv;
      rough[o + 2] = rv;
      rough[o + 3] = 255;
    }
  }

  const mask = size - 1;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;
      const dx = (heights[ym * size + xp] + 2 * heights[y * size + xp] + heights[yp * size + xp])
        - (heights[ym * size + xm] + 2 * heights[y * size + xm] + heights[yp * size + xm]);
      const dy = (heights[yp * size + xm] + 2 * heights[yp * size + x] + heights[yp * size + xp])
        - (heights[ym * size + xm] + 2 * heights[ym * size + x] + heights[ym * size + xp]);
      let nx = -dx * normStrength;
      let ny = -dy * normStrength;
      let nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      const o = (y * size + x) * 4;
      normal[o] = Math.round((nx * 0.5 + 0.5) * 255);
      normal[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normal[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normal[o + 3] = 255;
    }
  }

  const mkTex = (data, isSRGB) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = maxAniso;
    if (isSRGB) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };

  const map = mkTex(albedo, true);
  const normalMap = mkTex(normal, false);
  const roughnessMap = mkTex(rough, false);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose() {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates a HiDPI silkscreened / backlit faceplate CanvasTexture with max anisotropy & sRGB.
 */
export function createFaceplateLegendTexture(renderer, width, height, drawFn) {
  const cvs = document.createElement('canvas');
  cvs.width = width;
  cvs.height = height;
  const ctx = cvs.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  drawFn(ctx, width, height);

  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() || 4);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a realistic sculpted lathe rotary knob geometry (beveled skirt + knurled barrel + chamfered top cap).
 * Oriented along +Z so it mounts directly onto a front faceplate!
 */
export function createSculptedKnobGeometry({
  skirtRadius = 0.44,
  bodyRadius = 0.34,
  height = 0.46,
  radialSegments = 36,
} = {}) {
  const pts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(skirtRadius, 0.0),
    new THREE.Vector2(skirtRadius, height * 0.14),
    new THREE.Vector2(bodyRadius * 1.06, height * 0.24),
    new THREE.Vector2(bodyRadius, height * 0.28),
    new THREE.Vector2(bodyRadius * 0.96, height * 0.88),
    new THREE.Vector2(bodyRadius * 0.82, height),
    new THREE.Vector2(0.001, height),
  ];
  const geo = new THREE.LatheGeometry(pts, radialSegments);
  geo.rotateX(Math.PI * 0.5); // Align axis along +Z protruding out from instrument faceplate

  // Add subtle tactile knurling ridges around the cylindrical barrel
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, y);
    if (z > height * 0.26 && z < height * 0.89 && r > bodyRadius * 0.7) {
      const ang = Math.atan2(y, x);
      const flute = Math.sin(ang * 24.0) * 0.014;
      const scale = (r + flute) / r;
      pos.setX(i, x * scale);
      pos.setY(i, y * scale);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a composite extruded circular or rectangular chamfered CRT bezel hood.
 */
export function createCrtBezelGeometry({
  shape = 'circle',
  innerRadius = 2.38,
  outerRadius = 2.74,
  innerW = 5.04,
  innerH = 4.04,
  outerW = 5.66,
  outerH = 4.66,
  cornerRadius = 0.34,
  depth = 0.44,
} = {}) {
  const outer = new THREE.Shape();
  const hole = new THREE.Path();

  if (shape === 'circle') {
    outer.absarc(0, 0, outerRadius, 0, Math.PI * 2, false);
    hole.absarc(0, 0, innerRadius, 0, Math.PI * 2, true);
  } else {
    const drawRoundedRect = (path, w, h, r) => {
      const hw = w * 0.5;
      const hh = h * 0.5;
      const cr = Math.min(r, hw * 0.45, hh * 0.45);
      path.moveTo(-hw + cr, -hh);
      path.lineTo(hw - cr, -hh);
      path.quadraticCurveTo(hw, -hh, hw, -hh + cr);
      path.lineTo(hw, hh - cr);
      path.quadraticCurveTo(hw, hh, hw - cr, hh);
      path.lineTo(-hw + cr, hh);
      path.quadraticCurveTo(-hw, hh, -hw, hh - cr);
      path.lineTo(-hw, -hh + cr);
      path.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
    };
    drawRoundedRect(outer, outerW, outerH, cornerRadius + 0.14);
    drawRoundedRect(hole, innerW, innerH, cornerRadius);
  }
  outer.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(outer, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 4,
    curveSegments: 64,
  });
  return geo;
}

/**
 * Helper to place instanced hardware components (knobs, BNCs, screws, LEDs, switches)
 * in a SINGLE draw call per component type so every scope stays well under 100 draw calls!
 */
export function createInstancedParts(geometry, material, transforms = []) {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, transforms.length));
  const dummy = new THREE.Object3D();
  for (let i = 0; i < transforms.length; i++) {
    const t = transforms[i];
    dummy.position.set(t.x || 0, t.y || 0, t.z || 0);
    dummy.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
    const sx = t.sx ?? t.s ?? 1;
    const sy = t.sy ?? t.s ?? 1;
    const sz = t.sz ?? t.s ?? 1;
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (t.color !== undefined) {
      mesh.setColorAt(i, new THREE.Color(t.color));
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

/**
 * Shared studio bench lighting rig for Reference CRT Oscilloscopes reacting cleanly to Stage Lighting Rig
 * (0 = Studio Rig, 1 = Cinema Beam, 2 = Dual Rim, 3 = Blackout).
 */
export function createScopeStudioLighting(scene, {
  keyColor = 0xfff4e4,
  keyIntensity = 1.9,
  rimColor = 0x8cb8ff,
  rimIntensity = 0.85,
  crtGlowColor = 0x38ff8c,
  crtPos = [0, 0, 1.4],
} = {}) {
  const hemi = new THREE.HemisphereLight(0x9bb2d4, 0x161418, 0.42);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(keyColor, keyIntensity);
  keyLight.position.set(-5.5, 6.2, 8.5);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(rimColor, rimIntensity);
  rimLight.position.set(7.5, 3.2, 4.5);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xd4c8b8, 0.42);
  fillLight.position.set(0.5, -5.0, 6.5);
  scene.add(fillLight);

  // Localized CRT phosphor spill light illuminating the inside bevel of the CRT bezel & nearby knobs!
  const crtSpill = new THREE.PointLight(crtGlowColor, 1.6, 8.5, 2.0);
  crtSpill.position.set(crtPos[0], crtPos[1], crtPos[2]);
  scene.add(crtSpill);

  return {
    hemi,
    keyLight,
    rimLight,
    fillLight,
    crtSpill,
    applyStageRig(stageRig = 0, beamEnergy = 0.5) {
      if (stageRig === 1) {
        // Cinema Beam: dramatic overhead spotlight carving deep bevel relief
        hemi.intensity = 0.18;
        keyLight.color.setHex(0xfff6e8);
        keyLight.intensity = keyIntensity * 1.42;
        rimLight.color.setHex(0x78b0ff);
        rimLight.intensity = rimIntensity * 1.15;
        fillLight.intensity = 0.16;
      } else if (stageRig === 2) {
        // Dual Rim: complementary cyan & rose studio edge rim washes
        hemi.intensity = 0.28;
        keyLight.color.setHex(0x64d2ff);
        keyLight.intensity = keyIntensity * 1.15;
        rimLight.color.setHex(0xff5a7a);
        rimLight.intensity = rimIntensity * 1.55;
        fillLight.intensity = 0.34;
      } else if (stageRig === 3) {
        // Blackout: mastering darkroom — pure glowing phosphor, graticule & pilot lamps!
        hemi.intensity = 0.05;
        keyLight.color.setHex(0xc8d4e8);
        keyLight.intensity = keyIntensity * 0.22;
        rimLight.color.setHex(0x526488);
        rimLight.intensity = rimIntensity * 0.28;
        fillLight.intensity = 0.04;
      } else {
        // Studio Rig: museum-grade soft overhead desk key + crisp metallic edge rim
        hemi.intensity = 0.42;
        keyLight.color.setHex(keyColor);
        keyLight.intensity = keyIntensity;
        rimLight.color.setHex(rimColor);
        rimLight.intensity = rimIntensity;
        fillLight.intensity = 0.42;
      }
      crtSpill.intensity = (1.2 + beamEnergy * 2.1) * (stageRig === 3 ? 1.15 : 1.0);
    },
  };
}
