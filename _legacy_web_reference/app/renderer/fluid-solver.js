// Sonora Cinema 3D — Reusable GPU Navier-Stokes Ping-Pong FBO Fluid Simulation Engine
// Implements a true 7-pass incompressible Eulerian CFD pipeline on Three.js WebGLRenderTarget
// ping-pong pairs with zero per-frame heap allocations:
//   1. Force, Audio Impulse, Pointer Wake & Boussinesq Thermal Buoyancy / Slope Gravity
//   2. Vorticity (Curl) & Aspect-Isotropic Vorticity Confinement
//   3. Semi-Lagrangian Velocity Advection & Viscous Drag (+ Solid Obstacle Enforcement)
//   4. Divergence (∇·u) with Solid-Obstacle Normal Reflection
//   5. Pressure Projection (Adaptive Jacobi Solver, 12–24 iterations via FrameTimeGovernor)
//   6. Gradient Subtraction (u = u - ∇p -> True Divergence-Free Flow ∇·u = 0)
//   7. High-Res Scalar / Dye / Foam / Temperature Advection + Shear Tracking + Sobel normalFBO

import * as THREE from 'three';

export const MAX_FLUID_EMITTERS = 6;
export const PRESSURE_WARM_START_DAMPING = 0.94;

/**
 * 4 physically calibrated fluid profiles (ZERO raw neon rainbow-HSV presets).
 */
export const FLUID_PROFILES = Object.freeze({
  magma: Object.freeze({
    name: 'magma',
    velocityDissipation: 0.962,
    scalarDissipation: 0.992,
    tempDissipation: 0.986,
    vorticityStrength: 4.8,
    buoyancy: 0.16,
    gravity: 0.42,
    ambientTemp: 0.08,
    coolingRate: 0.014,
    advectScale: 0.62,
    maxVelocity: 1.75,
    baseJacobiIterations: 12,
    normalStrength: 2.9,
    shearGain: 1.55,
    buoyancyDir: [0, 1],
    swirlStrength: 0.0,
    baseVelHeight: 256,
    dyeMultiplier: 2.0,
  }),
  ink: Object.freeze({
    name: 'ink',
    velocityDissipation: 0.988,
    scalarDissipation: 0.9965,
    tempDissipation: 0.990,
    vorticityStrength: 18.5,
    buoyancy: 0.32,
    gravity: 0.04,
    ambientTemp: 0.24,
    coolingRate: 0.004,
    advectScale: 0.85,
    maxVelocity: 2.15,
    baseJacobiIterations: 12,
    normalStrength: 3.6,
    shearGain: 1.25,
    buoyancyDir: [0, 1],
    swirlStrength: 0.08,
    baseVelHeight: 256,
    dyeMultiplier: 2.0,
  }),
  ocean: Object.freeze({
    name: 'ocean',
    velocityDissipation: 0.981,
    scalarDissipation: 0.985,
    tempDissipation: 0.975,
    vorticityStrength: 15.0,
    buoyancy: 0.0,
    gravity: 0.0,
    ambientTemp: 0.0,
    coolingRate: 0.022,
    advectScale: 0.92,
    maxVelocity: 2.55,
    baseJacobiIterations: 12,
    normalStrength: 3.1,
    shearGain: 1.85,
    buoyancyDir: [1, 0],
    swirlStrength: 0.0,
    baseVelHeight: 256,
    dyeMultiplier: 2.0,
  }),
  storm: Object.freeze({
    name: 'storm',
    velocityDissipation: 0.986,
    scalarDissipation: 0.993,
    tempDissipation: 0.988,
    vorticityStrength: 22.0,
    buoyancy: 0.48,
    gravity: 0.02,
    ambientTemp: 0.22,
    coolingRate: 0.008,
    advectScale: 0.88,
    maxVelocity: 2.75,
    baseJacobiIterations: 12,
    normalStrength: 3.8,
    shearGain: 1.45,
    buoyancyDir: [0, 1],
    swirlStrength: 0.58,
    baseVelHeight: 256,
    dyeMultiplier: 2.0,
  }),
});

/**
 * Pure resolution & Jacobi iteration budget calculator governed by FrameTimeGovernor.
 * Guarantees aspect-matched simulation cells (circular vortices from 4:3 up to 32:9).
 * Under hardware GL (!isSoftwareGl): balanced 256px velocity height, 912px max velW,
 * 1024px max dyeW, and 12 warm-started Jacobi iterations (0.94 pressure damping).
 * Under ci-software (isSoftwareGl): capped to <=144px velH, <=256px velW, <=512px dyeW, <=8 Jacobi (floor 6).
 */
export function computeFluidGridBudget({
  aspect = 16 / 9,
  qualityTier = 0,
  isSoftwareGl = false,
  baseVelHeight = 256,
  dyeMultiplier = 2.0,
  baseJacobiIterations = 12,
  maxVelWidth = 912,
  maxDyeWidth = 1024,
} = {}) {
  const safeAspect = Math.max(0.75, Math.min(3.6, Number(aspect) || 16 / 9));
  const tier = Math.max(0, Math.min(3, qualityTier | 0));

  const tierVelScale = isSoftwareGl ? 0.40 : ([1.0, 0.9, 0.78, 0.65][tier] || 0.65);
  const tierDyeMul = isSoftwareGl ? 1.5 : ([dyeMultiplier, Math.min(dyeMultiplier, 1.75), 1.5, 1.25][tier] || 1.25);

  const maxVelH = isSoftwareGl ? 144 : 512;
  const rawVelH = Math.max(64, Math.min(maxVelH, Math.round((baseVelHeight * tierVelScale) / 8) * 8));
  let velH = rawVelH;
  let velW = Math.max(64, Math.round((velH * safeAspect) / 8) * 8);
  const capVelW = isSoftwareGl ? Math.min(256, maxVelWidth) : maxVelWidth;
  if (velW > capVelW) {
    velW = Math.round(capVelW / 8) * 8;
    velH = Math.max(64, Math.min(maxVelH, Math.round((velW / safeAspect) / 8) * 8));
  }

  let dyeW = Math.round((velW * tierDyeMul) / 8) * 8;
  let dyeH = Math.round((velH * tierDyeMul) / 8) * 8;
  const capDyeW = isSoftwareGl ? Math.min(512, maxDyeWidth) : maxDyeWidth;
  if (dyeW > capDyeW) {
    const ratio = capDyeW / dyeW;
    dyeW = Math.round(capDyeW / 8) * 8;
    dyeH = Math.max(96, Math.round((dyeH * ratio) / 8) * 8);
  }

  const baseJ = Math.max(6, Math.min(28, baseJacobiIterations | 0));
  const jacobiIterations = isSoftwareGl
    ? Math.max(6, Math.min(8, baseJ))
    : Math.max(6, baseJ - tier * 2);

  return {
    velWidth: velW,
    velHeight: velH,
    dyeWidth: dyeW,
    dyeHeight: dyeH,
    aspect: Number((velW / Math.max(1, velH)).toFixed(4)),
    jacobiIterations,
    qualityTier: tier,
  };
}

/**
 * Pure CPU reference implementation of the 7-pass incompressible Navier-Stokes pipeline
 * for fast deterministic Node unit testing (300-frame peak-audio anti-NaN & divergence proof).
 */
export function runCpuNavierStokesStabilityCheck({
  profileName = 'ink',
  steps = 300,
  width = 24,
  height = 16,
  peakAudio = 1.0,
} = {}) {
  const prof = FLUID_PROFILES[profileName] || FLUID_PROFILES.ink;
  const n = width * height;
  let u = new Float32Array(n);
  let v = new Float32Array(n);
  let u2 = new Float32Array(n);
  let v2 = new Float32Array(n);
  let temp = new Float32Array(n);
  let temp2 = new Float32Array(n);
  let dye = new Float32Array(n);
  let dye2 = new Float32Array(n);
  const curl = new Float32Array(n);
  const div = new Float32Array(n);
  let p = new Float32Array(n);
  let p2 = new Float32Array(n);

  const idx = (x, y) => Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x));
  const sampleBilin = (arr, fx, fy) => {
    const cx = Math.max(0.5, Math.min(width - 1.5, fx));
    const cy = Math.max(0.5, Math.min(height - 1.5, fy));
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const sx = cx - x0;
    const sy = cy - y0;
    const a = arr[y0 * width + x0];
    const b = arr[y0 * width + x0 + 1];
    const c = arr[(y0 + 1) * width + x0];
    const d = arr[(y0 + 1) * width + x0 + 1];
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
  };

  const dt = 1 / 60;
  let maxSpeed = 0;
  let maxDye = 0;
  let nanCount = 0;
  let maxDivBeforeProj = 0;
  let maxDivAfterProj = 0;
  let totalEnergy = 0;

  for (let s = 0; s < steps; s++) {
    const phase = s * 0.09;
    const cx = width * (0.35 + 0.30 * Math.sin(phase));
    const cy = height * (0.35 + 0.30 * Math.cos(phase * 0.7));

    // Pass 1: Force, Audio Impulse & Thermal Buoyancy
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const k = y * width + x;
        const dx = (x - cx) / 3.2;
        const dy = (y - cy) / 3.2;
        const g = Math.exp(-(dx * dx + dy * dy));
        const fx = Math.cos(phase * 1.3) * 1.6 * peakAudio * g;
        const fy = Math.sin(phase * 1.1) * 1.6 * peakAudio * g + (temp[k] - prof.ambientTemp) * prof.buoyancy;
        u[k] += fx * dt * 8.0;
        v[k] += fy * dt * 8.0;
        temp[k] = Math.max(0, Math.min(2.0, temp[k] + g * 0.45 * peakAudio));
        dye[k] = Math.max(0, Math.min(2.0, dye[k] + g * 0.55 * peakAudio));
      }
    }

    // Pass 2: Curl & Vorticity Confinement
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        curl[y * width + x] = 0.5 * ((v[idx(x + 1, y)] - v[idx(x - 1, y)]) - (u[idx(x, y + 1)] - u[idx(x, y - 1)]));
      }
    }
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const k = y * width + x;
        const gx = Math.abs(curl[idx(x + 1, y)]) - Math.abs(curl[idx(x - 1, y)]);
        const gy = Math.abs(curl[idx(x, y + 1)]) - Math.abs(curl[idx(x, y - 1)]);
        const len = Math.hypot(gx, gy) + 1e-4;
        const nx = gx / len;
        const ny = gy / len;
        u[k] += dt * prof.vorticityStrength * 0.08 * ny * curl[k];
        v[k] -= dt * prof.vorticityStrength * 0.08 * nx * curl[k];
      }
    }

    // Pass 3: Semi-Lagrangian Velocity Advection & Viscous Drag
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const k = y * width + x;
        const bx = x - dt * u[k] * 4.0 * prof.advectScale;
        const by = y - dt * v[k] * 4.0 * prof.advectScale;
        u2[k] = sampleBilin(u, bx, by) * prof.velocityDissipation;
        v2[k] = sampleBilin(v, bx, by) * prof.velocityDissipation;
        temp2[k] = Math.max(0, sampleBilin(temp, bx, by) * prof.tempDissipation - prof.coolingRate * dt);
      }
    }
    [u, u2] = [u2, u];
    [v, v2] = [v2, v];
    [temp, temp2] = [temp2, temp];

    // Pass 4: Divergence
    let stepDivBefore = 0;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const k = y * width + x;
        div[k] = 0.5 * ((u[idx(x + 1, y)] - u[idx(x - 1, y)]) + (v[idx(x, y + 1)] - v[idx(x, y - 1)]));
        stepDivBefore = Math.max(stepDivBefore, Math.abs(div[k]));
      }
    }
    if (s === steps - 1) maxDivBeforeProj = stepDivBefore;

    // Pass 5: Pressure Projection (Warm-started Jacobi Iterations)
    for (let k = 0; k < n; k++) p[k] *= PRESSURE_WARM_START_DAMPING;
    for (let it = 0; it < prof.baseJacobiIterations; it++) {
      for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
          const k = y * width + x;
          p2[k] = 0.25 * (p[idx(x - 1, y)] + p[idx(x + 1, y)] + p[idx(x, y - 1)] + p[idx(x, y + 1)] - div[k]);
        }
      }
      [p, p2] = [p2, p];
    }

    // Pass 6: Gradient Subtraction & Velocity Clamp
    let stepDivAfter = 0;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const k = y * width + x;
        let ux = u[k] - 0.5 * (p[idx(x + 1, y)] - p[idx(x - 1, y)]);
        let vy = v[k] - 0.5 * (p[idx(x, y + 1)] - p[idx(x, y - 1)]);
        const spd = Math.hypot(ux, vy);
        if (!Number.isFinite(spd)) {
          nanCount += 1;
          ux = 0;
          vy = 0;
        } else if (spd > prof.maxVelocity) {
          const sc = prof.maxVelocity / spd;
          ux *= sc;
          vy *= sc;
        }
        u[k] = ux;
        v[k] = vy;
        maxSpeed = Math.max(maxSpeed, Math.hypot(ux, vy));
      }
    }
    if (s === steps - 1) {
      for (let y = 2; y < height - 2; y++) {
        for (let x = 2; x < width - 2; x++) {
          const dAfter = 0.5 * ((u[idx(x + 1, y)] - u[idx(x - 1, y)]) + (v[idx(x, y + 1)] - v[idx(x, y - 1)]));
          stepDivAfter = Math.max(stepDivAfter, Math.abs(dAfter));
        }
      }
      maxDivAfterProj = stepDivAfter;
    }

    // Pass 7: Scalar Field Advection
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const k = y * width + x;
        const bx = x - dt * u[k] * 4.0 * prof.advectScale;
        const by = y - dt * v[k] * 4.0 * prof.advectScale;
        const val = sampleBilin(dye, bx, by) * prof.scalarDissipation;
        if (!Number.isFinite(val)) {
          nanCount += 1;
          dye2[k] = 0;
        } else {
          dye2[k] = Math.max(0, Math.min(2.0, val));
          maxDye = Math.max(maxDye, dye2[k]);
        }
      }
    }
    [dye, dye2] = [dye2, dye];
  }

  for (let i = 0; i < n; i++) {
    totalEnergy += u[i] * u[i] + v[i] * v[i];
  }

  return {
    profile: prof.name,
    steps,
    nanCount,
    maxSpeed,
    maxDye,
    maxVelocityCap: prof.maxVelocity,
    maxDivBeforeProj,
    maxDivAfterProj,
    divergenceReduced: maxDivAfterProj < maxDivBeforeProj,
    totalEnergy,
  };
}

// ============================================================================
// GLSL SHADER CHUNKS (highp float, SwiftShader-safe anti-NaN & encoded fallback)
// ============================================================================

const FULLSCREEN_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const COMMON_GLSL = `
  precision highp float;

  uniform float uEncodedMode;
  uniform float uEncodeRange;

  float safeClamp(float x, float lo, float hi) {
    return (x >= lo && x <= hi) ? x : ((x > hi) ? hi : ((x < lo) ? lo : 0.0));
  }

  vec2 safeClamp2(vec2 v, float lo, float hi) {
    return vec2(safeClamp(v.x, lo, hi), safeClamp(v.y, lo, hi));
  }

  vec4 safeClamp4(vec4 v, float lo, float hi) {
    return vec4(
      safeClamp(v.x, lo, hi),
      safeClamp(v.y, lo, hi),
      safeClamp(v.z, lo, hi),
      safeClamp(v.w, lo, hi)
    );
  }

  // Decode signed field (velocity / pressure / curl / divergence) seamlessly on float OR 8-bit fallback
  vec4 decodeField(vec4 raw) {
    if (uEncodedMode > 0.5) {
      return (raw - 0.5) * (2.0 * uEncodeRange);
    }
    return raw;
  }

  vec4 encodeField(vec4 val) {
    vec4 clean = safeClamp4(val, -uEncodeRange, uEncodeRange);
    if (uEncodedMode > 0.5) {
      return clamp(clean / (2.0 * uEncodeRange) + 0.5, 0.0, 1.0);
    }
    return clean;
  }

  vec2 clampVelMag(vec2 vel, float maxMag) {
    vec2 v = safeClamp2(vel, -maxMag * 2.0, maxMag * 2.0);
    float mag = length(v);
    if (mag > maxMag) {
      v *= maxMag / max(0.0001, mag);
    }
    return v;
  }
`;

// PASS 1: Force, Audio Impulse, Pointer Wake, Boussinesq Buoyancy, Swirl & Terrain Slope Gravity
const FORCE_FRAG = `
  ${COMMON_GLSL}
  uniform sampler2D uVelocity;
  uniform sampler2D uObstacle;
  uniform sampler2D uSlope;
  uniform float uHasObstacle;
  uniform float uHasSlope;
  uniform float uDt;
  uniform float uAspect;
  uniform float uBuoyancy;
  uniform float uGravity;
  uniform float uAmbientTemp;
  uniform vec2 uBuoyancyDir;
  uniform float uSwirlStrength;
  uniform vec2 uSwirlCenter;
  uniform float uMaxVelocity;
  uniform float uTime;

  uniform vec4 uSplatPos[${MAX_FLUID_EMITTERS}];   // x, y, radius, tempInject
  uniform vec4 uSplatForce[${MAX_FLUID_EMITTERS}]; // fx, fy, active, unused
  uniform vec4 uPointerPos;                        // x, y, radius, active
  uniform vec2 uPointerForce;                      // fx, fy

  varying vec2 vUv;

  void main() {
    float obs = uHasObstacle > 0.5 ? texture2D(uObstacle, vUv).r : 0.0;
    if (obs > 0.55) {
      gl_FragColor = encodeField(vec4(0.0));
      return;
    }

    vec4 state = decodeField(texture2D(uVelocity, vUv));
    vec2 vel = state.xy;
    float temp = max(0.0, state.z);
    float shear = max(0.0, state.w);

    // 1. Boussinesq vertical/directional thermal buoyancy
    float buoyDelta = (temp - uAmbientTemp) * uBuoyancy;
    vel += uBuoyancyDir * buoyDelta * uDt;

    // 2. Terrain slope gravity (e.g., Caldera volcanic drainage gullies)
    if (uHasSlope > 0.5) {
      vec4 slp = texture2D(uSlope, vUv);
      vec2 slopeDir = slp.gb * 2.0 - 1.0;
      float heatMobility = 0.25 + 0.75 * clamp(temp * 1.25, 0.0, 1.0);
      vel += slopeDir * uGravity * heatMobility * uDt;
      // Crater throat thermal source replenishment
      temp = max(temp, slp.a * 0.92);
    }

    // 3. Optional rotational mesocyclone Coriolis swirl
    if (abs(uSwirlStrength) > 0.001) {
      vec2 rel = (vUv - uSwirlCenter) * vec2(uAspect, 1.0);
      float dist = length(rel);
      float ring = exp(-dist * dist * 4.5) * smoothstep(0.02, 0.22, dist);
      vec2 tang = vec2(-rel.y, rel.x) / max(0.03, dist);
      vec2 inward = -rel / max(0.03, dist);
      vel += (tang * uSwirlStrength + inward * abs(uSwirlStrength) * 0.24) * ring * uDt;
    }

    // 4. Structured audio-driven emitters / directional jets (aspect-isotropic circles!)
    for (int i = 0; i < ${MAX_FLUID_EMITTERS}; i++) {
      float emitW = uSplatForce[i].z;
      if (emitW > 0.001) {
        vec2 d = (vUv - uSplatPos[i].xy) * vec2(uAspect, 1.0);
        float rad = max(0.012, uSplatPos[i].z);
        float g = exp(-dot(d, d) / (rad * rad));
        vel += uSplatForce[i].xy * g * emitW * uDt;
        temp = clamp(temp + uSplatPos[i].w * g * emitW * uDt * 3.8, 0.0, 2.5);
      }
    }

    // 5. Live interactive pointer drag wake
    if (uPointerPos.w > 0.001) {
      vec2 dp = (vUv - uPointerPos.xy) * vec2(uAspect, 1.0);
      float pr = max(0.018, uPointerPos.z);
      float gp = exp(-dot(dp, dp) / (pr * pr));
      vel += uPointerForce * gp * uPointerPos.w;
      temp = clamp(temp + 0.32 * gp * uPointerPos.w, 0.0, 2.5);
    }

    // Soft open-tank domain damping near extreme edges to avoid wall bounce artifacts
    vec2 edgeDist = min(vUv, 1.0 - vUv);
    float edgeMask = smoothstep(0.0, 0.025, min(edgeDist.x, edgeDist.y));
    vel *= (0.85 + 0.15 * edgeMask);
    vel = clampVelMag(vel, uMaxVelocity);

    gl_FragColor = encodeField(vec4(vel, temp, shear));
  }
`;

// PASS 2A: Scalar Vorticity (Curl ω = ∂v/∂x - ∂u/∂y)
const CURL_FRAG = `
  ${COMMON_GLSL}
  uniform sampler2D uVelocity;
  uniform sampler2D uObstacle;
  uniform float uHasObstacle;
  uniform vec2 uTexelSize;
  varying vec2 vUv;

  vec2 sampleVel(vec2 uv) {
    if (uHasObstacle > 0.5 && texture2D(uObstacle, uv).r > 0.55) return vec2(0.0);
    return decodeField(texture2D(uVelocity, uv)).xy;
  }

  void main() {
    float vR = sampleVel(vUv + vec2(uTexelSize.x, 0.0)).y;
    float vL = sampleVel(vUv - vec2(uTexelSize.x, 0.0)).y;
    float uT = sampleVel(vUv + vec2(0.0, uTexelSize.y)).x;
    float uB = sampleVel(vUv - vec2(0.0, uTexelSize.y)).x;
    float w = 0.5 * ((vR - vL) - (uT - uB));
    // Also store local strain/shear rate magnitude in G channel for magma crust tearing & ocean bioluminescence!
    float uR = sampleVel(vUv + vec2(uTexelSize.x, 0.0)).x;
    float uL = sampleVel(vUv - vec2(uTexelSize.x, 0.0)).x;
    float vT = sampleVel(vUv + vec2(0.0, uTexelSize.y)).y;
    float vB = sampleVel(vUv - vec2(0.0, uTexelSize.y)).y;
    float shear = length(vec4(uR - uL, uT - uB, vR - vL, vT - vB)) * 0.5;
    gl_FragColor = encodeField(vec4(w, shear, 0.0, 0.0));
  }
`;

// PASS 2B: Vorticity Confinement Force
const VORTICITY_FRAG = `
  ${COMMON_GLSL}
  uniform sampler2D uVelocity;
  uniform sampler2D uCurl;
  uniform sampler2D uObstacle;
  uniform float uHasObstacle;
  uniform vec2 uTexelSize;
  uniform float uVorticityStrength;
  uniform float uDt;
  uniform float uMaxVelocity;
  varying vec2 vUv;

  void main() {
    if (uHasObstacle > 0.5 && texture2D(uObstacle, vUv).r > 0.55) {
      gl_FragColor = encodeField(vec4(0.0));
      return;
    }
    vec4 state = decodeField(texture2D(uVelocity, vUv));
    vec4 cC = decodeField(texture2D(uCurl, vUv));
    float L = abs(decodeField(texture2D(uCurl, vUv - vec2(uTexelSize.x, 0.0))).x);
    float R = abs(decodeField(texture2D(uCurl, vUv + vec2(uTexelSize.x, 0.0))).x);
    float B = abs(decodeField(texture2D(uCurl, vUv - vec2(0.0, uTexelSize.y))).x);
    float T = abs(decodeField(texture2D(uCurl, vUv + vec2(0.0, uTexelSize.y))).x);

    vec2 grad = 0.5 * vec2(R - L, T - B);
    float gLen = length(grad) + 0.00025;
    vec2 N = grad / gLen;

    // Aspect-isotropic vorticity confinement: f_conf = eps * (N x w)
    vec2 force = vec2(N.y, -N.x) * cC.x * uVorticityStrength;
    vec2 vel = clampVelMag(state.xy + force * uDt, uMaxVelocity);
    float shear = clamp(cC.y, 0.0, 4.0);
    gl_FragColor = encodeField(vec4(vel, state.z, shear));
  }
`;

// PASS 3: Semi-Lagrangian Velocity Advection & Viscous Drag
const ADVECT_VEL_FRAG = `
  ${COMMON_GLSL}
  uniform sampler2D uVelocity;
  uniform sampler2D uObstacle;
  uniform float uHasObstacle;
  uniform float uDt;
  uniform float uAspect;
  uniform float uAdvectScale;
  uniform float uVelDissipation;
  uniform float uTempDissipation;
  uniform float uCoolingRate;
  uniform float uMaxVelocity;
  varying vec2 vUv;

  void main() {
    if (uHasObstacle > 0.5 && texture2D(uObstacle, vUv).r > 0.55) {
      gl_FragColor = encodeField(vec4(0.0));
      return;
    }
    vec4 cur = decodeField(texture2D(uVelocity, vUv));
    // Aspect-isotropic UV backtrace: vel is in normalized-height units/sec
    vec2 backUv = clamp(vUv - cur.xy * vec2(1.0 / max(0.25, uAspect), 1.0) * (uDt * uAdvectScale), vec2(0.002), vec2(0.998));

    // If backtrace lands inside a solid obstacle, fall back to current point (free-slip deflection)
    if (uHasObstacle > 0.5 && texture2D(uObstacle, backUv).r > 0.55) {
      backUv = vUv;
    }

    vec4 prev = decodeField(texture2D(uVelocity, backUv));
    vec2 vel = clampVelMag(prev.xy * uVelDissipation, uMaxVelocity);
    float temp = max(0.0, prev.z * uTempDissipation - uCoolingRate * uDt);
    float shear = clamp(cur.w * 0.72 + prev.w * 0.28, 0.0, 4.0);
    gl_FragColor = encodeField(vec4(vel, temp, shear));
  }
`;

// PASS 4: Divergence (∇·u) with Solid Obstacle Reflection
const DIVERGENCE_FRAG = `
  ${COMMON_GLSL}
  uniform sampler2D uVelocity;
  uniform sampler2D uObstacle;
  uniform float uHasObstacle;
  uniform vec2 uTexelSize;
  varying vec2 vUv;

  void main() {
    float obsC = uHasObstacle > 0.5 ? texture2D(uObstacle, vUv).r : 0.0;
    if (obsC > 0.55) {
      gl_FragColor = encodeField(vec4(0.0));
      return;
    }
    vec2 C = decodeField(texture2D(uVelocity, vUv)).xy;

    vec2 uvL = vUv - vec2(uTexelSize.x, 0.0);
    vec2 uvR = vUv + vec2(uTexelSize.x, 0.0);
    vec2 uvB = vUv - vec2(0.0, uTexelSize.y);
    vec2 uvT = vUv + vec2(0.0, uTexelSize.y);

    float L = (uvL.x < 0.0 || (uHasObstacle > 0.5 && texture2D(uObstacle, uvL).r > 0.55)) ? -C.x : decodeField(texture2D(uVelocity, uvL)).x;
    float R = (uvR.x > 1.0 || (uHasObstacle > 0.5 && texture2D(uObstacle, uvR).r > 0.55)) ? -C.x : decodeField(texture2D(uVelocity, uvR)).x;
    float B = (uvB.y < 0.0 || (uHasObstacle > 0.5 && texture2D(uObstacle, uvB).r > 0.55)) ? -C.y : decodeField(texture2D(uVelocity, uvB)).y;
    float T = (uvT.y > 1.0 || (uHasObstacle > 0.5 && texture2D(uObstacle, uvT).r > 0.55)) ? -C.y : decodeField(texture2D(uVelocity, uvT)).y;

    float div = 0.5 * ((R - L) + (T - B));
    gl_FragColor = encodeField(vec4(div, 0.0, 0.0, 0.0));
  }
`;

// PASS 5: Jacobi Pressure Poisson Solver (p_new = 0.25 * (pL + pR + pB + pT - div))
const PRESSURE_FRAG = `
  ${COMMON_GLSL}
  uniform sampler2D uPressure;
  uniform sampler2D uDivergence;
  uniform sampler2D uObstacle;
  uniform float uHasObstacle;
  uniform float uPressureDamp;
  uniform vec2 uTexelSize;
  varying vec2 vUv;

  float sampleP(vec2 uv, float centerP) {
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return centerP;
    if (uHasObstacle > 0.5 && texture2D(uObstacle, uv).r > 0.55) return centerP;
    return decodeField(texture2D(uPressure, uv)).x * uPressureDamp;
  }

  void main() {
    float pC = decodeField(texture2D(uPressure, vUv)).x * uPressureDamp;
    float pL = sampleP(vUv - vec2(uTexelSize.x, 0.0), pC);
    float pR = sampleP(vUv + vec2(uTexelSize.x, 0.0), pC);
    float pB = sampleP(vUv - vec2(0.0, uTexelSize.y), pC);
    float pT = sampleP(vUv + vec2(0.0, uTexelSize.y), pC);
    float div = decodeField(texture2D(uDivergence, vUv)).x;
    float pNew = 0.25 * (pL + pR + pB + pT - div);
    gl_FragColor = encodeField(vec4(pNew, 0.0, 0.0, 0.0));
  }
`;

// PASS 6: Gradient Subtraction (u = u - ∇p -> Divergence-Free Incompressible Flow)
const GRAD_SUB_FRAG = `
  ${COMMON_GLSL}
  uniform sampler2D uPressure;
  uniform sampler2D uVelocity;
  uniform sampler2D uObstacle;
  uniform float uHasObstacle;
  uniform vec2 uTexelSize;
  uniform float uMaxVelocity;
  varying vec2 vUv;

  float sampleP(vec2 uv, float centerP) {
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return centerP;
    if (uHasObstacle > 0.5 && texture2D(uObstacle, uv).r > 0.55) return centerP;
    return decodeField(texture2D(uPressure, uv)).x;
  }

  void main() {
    if (uHasObstacle > 0.5 && texture2D(uObstacle, vUv).r > 0.55) {
      gl_FragColor = encodeField(vec4(0.0));
      return;
    }
    vec4 state = decodeField(texture2D(uVelocity, vUv));
    float pC = decodeField(texture2D(uPressure, vUv)).x;
    float pL = sampleP(vUv - vec2(uTexelSize.x, 0.0), pC);
    float pR = sampleP(vUv + vec2(uTexelSize.x, 0.0), pC);
    float pB = sampleP(vUv - vec2(0.0, uTexelSize.y), pC);
    float pT = sampleP(vUv + vec2(0.0, uTexelSize.y), pC);

    vec2 vel = state.xy - 0.5 * vec2(pR - pL, pT - pB);
    vel = clampVelMag(vel, uMaxVelocity);
    gl_FragColor = encodeField(vec4(vel, state.z, state.w));
  }
`;

// PASS 7A: High-Resolution Scalar / Dye / Density / Foam Advection + Shear Tearing
const ADVECT_SCALAR_FRAG = `
  ${COMMON_GLSL}
  uniform sampler2D uScalar;
  uniform sampler2D uVelocity;
  uniform sampler2D uCurl;
  uniform sampler2D uObstacle;
  uniform float uHasObstacle;
  uniform float uDt;
  uniform float uAspect;
  uniform float uAdvectScale;
  uniform float uScalarDissipation;
  uniform float uCoolingRate;
  uniform float uShearGain;

  uniform vec4 uSplatPos[${MAX_FLUID_EMITTERS}];  // x, y, radius, temp
  uniform vec4 uSplatDye[${MAX_FLUID_EMITTERS}];  // r, g, b, a (injected scalar channels)
  uniform vec4 uSplatForce[${MAX_FLUID_EMITTERS}];// fx, fy, active, unused
  uniform vec4 uPointerPos;                       // x, y, radius, active
  uniform vec4 uPointerDye;                       // r, g, b, a

  varying vec2 vUv;

  void main() {
    float obs = uHasObstacle > 0.5 ? texture2D(uObstacle, vUv).r : 0.0;
    if (obs > 0.55) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
      return;
    }

    vec4 velState = decodeField(texture2D(uVelocity, vUv));
    vec4 curlState = decodeField(texture2D(uCurl, vUv));

    // Aspect-isotropic advection along divergence-free velocity field
    vec2 backUv = clamp(vUv - velState.xy * vec2(1.0 / max(0.25, uAspect), 1.0) * (uDt * uAdvectScale), vec2(0.001), vec2(0.999));
    if (uHasObstacle > 0.5 && texture2D(uObstacle, backUv).r > 0.55) {
      backUv = vUv;
    }

    vec4 sc = texture2D(uScalar, backUv);
    sc = safeClamp4(sc, 0.0, 4.0) * uScalarDissipation;

    // Gentle thermal/cooling decay on primary heat/foam channel while tracking live vorticity/shear in B
    float liveShear = clamp((abs(curlState.x) * 0.55 + curlState.y * 0.75) * uShearGain, 0.0, 2.5);
    sc.b = mix(sc.b, liveShear, 0.24);
    sc.r = max(0.0, sc.r - uCoolingRate * uDt * 0.35);

    // Structured emitter dye/density injection
    for (int i = 0; i < ${MAX_FLUID_EMITTERS}; i++) {
      float emitW = uSplatForce[i].z;
      if (emitW > 0.001) {
        vec2 d = (vUv - uSplatPos[i].xy) * vec2(uAspect, 1.0);
        float rad = max(0.010, uSplatPos[i].z * 0.92);
        float g = exp(-dot(d, d) / (rad * rad));
        sc += uSplatDye[i] * (g * emitW * uDt * 2.6);
      }
    }

    // Pointer dye/wake excitation
    if (uPointerPos.w > 0.001) {
      vec2 dp = (vUv - uPointerPos.xy) * vec2(uAspect, 1.0);
      float pr = max(0.015, uPointerPos.z * 0.85);
      float gp = exp(-dot(dp, dp) / (pr * pr));
      sc += uPointerDye * (gp * uPointerPos.w);
    }

    // Softly bound scalar field so HDR accumulation never blows out to NaN/Inf
    sc = safeClamp4(sc, 0.0, 3.2);
    gl_FragColor = sc;
  }
`;

// PASS 7B: Sobel Gradient Surface Normal & Curvature/Thickness Extraction (normalFBO)
const NORMAL_FRAG = `
  precision highp float;
  uniform sampler2D uScalar;
  uniform vec2 uTexelSize;
  uniform float uNormalStrength;
  varying vec2 vUv;

  float fieldHeight(vec2 uv) {
    vec4 s = texture2D(uScalar, clamp(uv, vec2(0.001), vec2(0.999)));
    return s.r * 0.55 + s.g * 0.45 + s.a * 0.35;
  }

  void main() {
    vec2 t = uTexelSize;
    float tl = fieldHeight(vUv + vec2(-t.x,  t.y));
    float tc = fieldHeight(vUv + vec2( 0.0,  t.y));
    float tr = fieldHeight(vUv + vec2( t.x,  t.y));
    float ml = fieldHeight(vUv + vec2(-t.x,  0.0));
    float mc = fieldHeight(vUv);
    float mr = fieldHeight(vUv + vec2( t.x,  0.0));
    float bl = fieldHeight(vUv + vec2(-t.x, -t.y));
    float bc = fieldHeight(vUv + vec2( 0.0, -t.y));
    float br = fieldHeight(vUv + vec2( t.x, -t.y));

    float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
    float gy = (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br);

    vec3 N = normalize(vec3(-gx * uNormalStrength, -gy * uNormalStrength, 1.0));
    // Laplacian curvature + optical density thickness stored in alpha
    float lap = clamp(abs((tl + tr + bl + br + tc + bc + ml + mr) * 0.125 - mc) * 3.5 + mc * 0.65, 0.0, 1.0);
    gl_FragColor = vec4(N * 0.5 + 0.5, lap);
  }
`;

/**
 * Reusable ping-pong render target pair with clean disposal.
 */
class DoubleFBO {
  constructor(width, height, options) {
    this.width = width;
    this.height = height;
    this.read = new THREE.WebGLRenderTarget(width, height, options);
    this.write = new THREE.WebGLRenderTarget(width, height, options);
  }

  swap() {
    const tmp = this.read;
    this.read = this.write;
    this.write = tmp;
  }

  dispose() {
    this.read.dispose();
    this.write.dispose();
  }
}

/**
 * Detects whether the active WebGL2/WebGL context can render to HalfFloat FBOs
 * with linear filtering (falling back cleanly to encoded 8-bit FBOs only if unsupported).
 */
export function detectFloatFluidSupport(renderer) {
  try {
    const gl = renderer?.getContext?.();
    if (!gl) return { floatFbo: false, linearFilter: true };
    const isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
    const hasColorFloat = Boolean(
      gl.getExtension('EXT_color_buffer_float')
      || gl.getExtension('EXT_color_buffer_half_float')
    );
    const hasLinear = isWebGL2
      || Boolean(gl.getExtension('OES_texture_half_float_linear') || gl.getExtension('OES_texture_float_linear'));
    return {
      floatFbo: hasColorFloat,
      linearFilter: hasLinear,
    };
  } catch {
    return { floatFbo: false, linearFilter: true };
  }
}

/**
 * Reusable GPU Navier-Stokes Ping-Pong FBO Fluid Simulation Engine.
 * Zero per-frame heap allocations; aspect-matched grid; strict disposal.
 */
export class NavierStokesSolver {
  constructor(renderer, {
    profile = 'ink',
    aspect = 16 / 9,
    qualityTier = 0,
    isSoftwareGl = false,
    obstacleTex = null,
    slopeTex = null,
    baseVelHeight = null,
    dyeMultiplier = null,
    jacobiIterations = null,
    wrapS = THREE.ClampToEdgeWrapping,
    wrapT = THREE.ClampToEdgeWrapping,
    alwaysAdvectScalar = false,
    computeNormals = false,
  } = {}) {
    const prof = FLUID_PROFILES[profile] || FLUID_PROFILES.ink;
    this.profile = prof;
    this.profileName = prof.name;
    this.wrapS = wrapS;
    this.wrapT = wrapT;

    const caps = detectFloatFluidSupport(renderer);
    this.floatFboSupported = caps.floatFbo;
    this.encodedMode = !caps.floatFbo;
    this.encodeRange = 4.0;
    this._isSoftwareGl = Boolean(isSoftwareGl);
    this._baseVorticityStrength = prof.vorticityStrength;
    this._vorticityConfinementScale = this._isSoftwareGl ? 1.0 : 1.25;
    this._baseVelHeight = baseVelHeight || prof.baseVelHeight;
    this._dyeMultiplier = dyeMultiplier || prof.dyeMultiplier;
    this._baseJacobi = jacobiIterations || prof.baseJacobiIterations;

    this.budget = computeFluidGridBudget({
      aspect,
      qualityTier,
      isSoftwareGl: this._isSoftwareGl,
      baseVelHeight: this._baseVelHeight,
      dyeMultiplier: this._dyeMultiplier,
      baseJacobiIterations: this._baseJacobi,
    });
    this.jacobiIterations = this.budget.jacobiIterations;

    this.obstacleTex = obstacleTex;
    this.slopeTex = slopeTex;
    this._needsScalar = Boolean(alwaysAdvectScalar || computeNormals);
    this._needsNormals = Boolean(computeNormals);
    this.stepCount = 0;
    this.isDisposed = false;

    // Pre-allocated zero-GC emitter slots & pointer state
    this._splatPos = [];
    this._splatForce = [];
    this._splatDye = [];
    for (let i = 0; i < MAX_FLUID_EMITTERS; i++) {
      this._splatPos.push(new THREE.Vector4(0.5, 0.5, 0.05, 0.0));
      this._splatForce.push(new THREE.Vector4(0.0, 0.0, 0.0, 0.0));
      this._splatDye.push(new THREE.Vector4(0.0, 0.0, 0.0, 0.0));
    }
    this._emitterCount = 0;
    this._pointerPos = new THREE.Vector4(0.5, 0.5, 0.045, 0.0);
    this._pointerForce = new THREE.Vector2(0.0, 0.0);
    this._pointerDye = new THREE.Vector4(0.0, 0.0, 0.0, 0.0);
    this._swirlCenter = new THREE.Vector2(0.5, 0.5);
    this._buoyancyDir = new THREE.Vector2(prof.buoyancyDir[0], prof.buoyancyDir[1]);

    // Shared fullscreen orthographic quad for all 7 CFD passes (1 geometry, 0 per-frame allocs)
    this._orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._quadGeo = new THREE.PlaneGeometry(2, 2);
    this._quadMesh = new THREE.Mesh(this._quadGeo, null);
    this._quadMesh.frustumCulled = false;
    this._quadScene = new THREE.Scene();
    this._quadScene.add(this._quadMesh);

    this._initMaterials();
    this._allocTargets();
    if (renderer) this.clear(renderer);
  }

  _fboOptions(isNormal = false) {
    const type = isNormal
      ? THREE.UnsignedByteType
      : (this.floatFboSupported ? THREE.HalfFloatType : THREE.UnsignedByteType);
    return {
      type,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: this.wrapS,
      wrapT: this.wrapT,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    };
  }

  _allocTargets() {
    const { velWidth, velHeight, dyeWidth, dyeHeight } = this.budget;
    const simOpts = this._fboOptions(false);
    const normOpts = this._fboOptions(true);

    this.velocity = new DoubleFBO(velWidth, velHeight, simOpts);
    this.pressure = new DoubleFBO(velWidth, velHeight, simOpts);
    this.curlFBO = new THREE.WebGLRenderTarget(velWidth, velHeight, simOpts);
    this.divergenceFBO = new THREE.WebGLRenderTarget(velWidth, velHeight, simOpts);
    this.scalar = new DoubleFBO(dyeWidth, dyeHeight, simOpts);
    this.normalFBO = new THREE.WebGLRenderTarget(dyeWidth, dyeHeight, normOpts);

    this._syncTexelUniforms();
  }

  _disposeTargets() {
    this.velocity?.dispose?.();
    this.pressure?.dispose?.();
    this.curlFBO?.dispose?.();
    this.divergenceFBO?.dispose?.();
    this.scalar?.dispose?.();
    this.normalFBO?.dispose?.();
    this.velocity = null;
    this.pressure = null;
    this.curlFBO = null;
    this.divergenceFBO = null;
    this.scalar = null;
    this.normalFBO = null;
  }

  _initMaterials() {
    const p = this.profile;
    const encMode = this.encodedMode ? 1.0 : 0.0;
    const encRange = this.encodeRange;

    const makePass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uEncodedMode: { value: encMode },
        uEncodeRange: { value: encRange },
        ...uniforms,
      },
    });

    this._forceMat = makePass(FORCE_FRAG, {
      uVelocity: { value: null },
      uObstacle: { value: this.obstacleTex },
      uSlope: { value: this.slopeTex },
      uHasObstacle: { value: this.obstacleTex ? 1.0 : 0.0 },
      uHasSlope: { value: this.slopeTex ? 1.0 : 0.0 },
      uDt: { value: 1 / 60 },
      uAspect: { value: this.budget.aspect },
      uBuoyancy: { value: p.buoyancy },
      uGravity: { value: p.gravity },
      uAmbientTemp: { value: p.ambientTemp },
      uBuoyancyDir: { value: this._buoyancyDir },
      uSwirlStrength: { value: p.swirlStrength },
      uSwirlCenter: { value: this._swirlCenter },
      uMaxVelocity: { value: p.maxVelocity },
      uTime: { value: 0 },
      uSplatPos: { value: this._splatPos },
      uSplatForce: { value: this._splatForce },
      uPointerPos: { value: this._pointerPos },
      uPointerForce: { value: this._pointerForce },
    });

    this._curlMat = makePass(CURL_FRAG, {
      uVelocity: { value: null },
      uObstacle: { value: this.obstacleTex },
      uHasObstacle: { value: this.obstacleTex ? 1.0 : 0.0 },
      uTexelSize: { value: new THREE.Vector2(1 / 256, 1 / 256) },
    });

    this._vorticityMat = makePass(VORTICITY_FRAG, {
      uVelocity: { value: null },
      uCurl: { value: null },
      uObstacle: { value: this.obstacleTex },
      uHasObstacle: { value: this.obstacleTex ? 1.0 : 0.0 },
      uTexelSize: { value: new THREE.Vector2(1 / 256, 1 / 256) },
      uVorticityStrength: { value: p.vorticityStrength * this._vorticityConfinementScale },
      uDt: { value: 1 / 60 },
      uMaxVelocity: { value: p.maxVelocity },
    });

    this._advectVelMat = makePass(ADVECT_VEL_FRAG, {
      uVelocity: { value: null },
      uObstacle: { value: this.obstacleTex },
      uHasObstacle: { value: this.obstacleTex ? 1.0 : 0.0 },
      uDt: { value: 1 / 60 },
      uAspect: { value: this.budget.aspect },
      uAdvectScale: { value: p.advectScale },
      uVelDissipation: { value: p.velocityDissipation },
      uTempDissipation: { value: p.tempDissipation },
      uCoolingRate: { value: p.coolingRate },
      uMaxVelocity: { value: p.maxVelocity },
    });

    this._divergenceMat = makePass(DIVERGENCE_FRAG, {
      uVelocity: { value: null },
      uObstacle: { value: this.obstacleTex },
      uHasObstacle: { value: this.obstacleTex ? 1.0 : 0.0 },
      uTexelSize: { value: new THREE.Vector2(1 / 256, 1 / 256) },
    });

    this._pressureMat = makePass(PRESSURE_FRAG, {
      uPressure: { value: null },
      uDivergence: { value: null },
      uObstacle: { value: this.obstacleTex },
      uHasObstacle: { value: this.obstacleTex ? 1.0 : 0.0 },
      uPressureDamp: { value: 1.0 },
      uTexelSize: { value: new THREE.Vector2(1 / 256, 1 / 256) },
    });

    this._gradSubMat = makePass(GRAD_SUB_FRAG, {
      uPressure: { value: null },
      uVelocity: { value: null },
      uObstacle: { value: this.obstacleTex },
      uHasObstacle: { value: this.obstacleTex ? 1.0 : 0.0 },
      uTexelSize: { value: new THREE.Vector2(1 / 256, 1 / 256) },
      uMaxVelocity: { value: p.maxVelocity },
    });

    this._advectScalarMat = makePass(ADVECT_SCALAR_FRAG, {
      uScalar: { value: null },
      uVelocity: { value: null },
      uCurl: { value: null },
      uObstacle: { value: this.obstacleTex },
      uHasObstacle: { value: this.obstacleTex ? 1.0 : 0.0 },
      uDt: { value: 1 / 60 },
      uAspect: { value: this.budget.aspect },
      uAdvectScale: { value: p.advectScale },
      uScalarDissipation: { value: p.scalarDissipation },
      uCoolingRate: { value: p.coolingRate },
      uShearGain: { value: p.shearGain },
      uSplatPos: { value: this._splatPos },
      uSplatDye: { value: this._splatDye },
      uSplatForce: { value: this._splatForce },
      uPointerPos: { value: this._pointerPos },
      uPointerDye: { value: this._pointerDye },
    });

    this._normalMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: NORMAL_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uScalar: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uNormalStrength: { value: p.normalStrength },
      },
    });

    this._clearMat = makePass(`
      ${COMMON_GLSL}
      uniform vec4 uClearVal;
      uniform float uUseEncode;
      void main() {
        gl_FragColor = uUseEncode > 0.5 ? encodeField(uClearVal) : uClearVal;
      }
    `, {
      uClearVal: { value: new THREE.Vector4(0, 0, 0, 0) },
      uUseEncode: { value: 1.0 },
    });

    this._materials = [
      this._forceMat,
      this._curlMat,
      this._vorticityMat,
      this._advectVelMat,
      this._divergenceMat,
      this._pressureMat,
      this._gradSubMat,
      this._advectScalarMat,
      this._normalMat,
      this._clearMat,
    ];
  }

  _syncTexelUniforms() {
    const { velWidth, velHeight, dyeWidth, dyeHeight, aspect } = this.budget;
    const vx = 1 / Math.max(1, velWidth);
    const vy = 1 / Math.max(1, velHeight);
    const dx = 1 / Math.max(1, dyeWidth);
    const dy = 1 / Math.max(1, dyeHeight);

    this._forceMat.uniforms.uAspect.value = aspect;
    this._advectVelMat.uniforms.uAspect.value = aspect;
    this._advectScalarMat.uniforms.uAspect.value = aspect;

    this._curlMat.uniforms.uTexelSize.value.set(vx, vy);
    this._vorticityMat.uniforms.uTexelSize.value.set(vx, vy);
    this._divergenceMat.uniforms.uTexelSize.value.set(vx, vy);
    this._pressureMat.uniforms.uTexelSize.value.set(vx, vy);
    this._gradSubMat.uniforms.uTexelSize.value.set(vx, vy);
    this._normalMat.uniforms.uTexelSize.value.set(dx, dy);
  }

  _renderPass(renderer, mat, target) {
    this._quadMesh.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(this._quadScene, this._orthoCamera);
  }

  /**
   * Adapts FBO aspect ratio & Jacobi iteration budget cleanly without GPU memory leaks.
   * Returns true if grid dimensions were reallocated (caller should re-warmup!).
   */
  syncBudget(renderer, { aspect = 16 / 9, qualityTier = 0, isSoftwareGl = false } = {}) {
    if (this.isDisposed) return false;
    const next = computeFluidGridBudget({
      aspect,
      qualityTier,
      isSoftwareGl,
      baseVelHeight: this._baseVelHeight,
      dyeMultiplier: this._dyeMultiplier,
      baseJacobiIterations: this._baseJacobi,
    });
    this.jacobiIterations = next.jacobiIterations;

    const aspectDiff = Math.abs(next.aspect - this.budget.aspect);
    const sizeChanged = Math.abs(next.velWidth - this.budget.velWidth) > 32
      || Math.abs(next.velHeight - this.budget.velHeight) > 32
      || aspectDiff > 0.14;

    if (sizeChanged) {
      this.budget = next;
      this._disposeTargets();
      this._allocTargets();
      if (renderer) this.clear(renderer);
      return true;
    }
    return false;
  }

  clear(renderer) {
    if (this.isDisposed || !renderer) return;
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;

    this._clearMat.uniforms.uClearVal.value.set(0, 0, this.profile.ambientTemp, 0);
    this._clearMat.uniforms.uUseEncode.value = 1.0;
    this._renderPass(renderer, this._clearMat, this.velocity.read);
    this._renderPass(renderer, this._clearMat, this.velocity.write);

    this._clearMat.uniforms.uClearVal.value.set(0, 0, 0, 0);
    this._renderPass(renderer, this._clearMat, this.pressure.read);
    this._renderPass(renderer, this._clearMat, this.pressure.write);
    this._renderPass(renderer, this._clearMat, this.curlFBO);
    this._renderPass(renderer, this._clearMat, this.divergenceFBO);

    this._clearMat.uniforms.uUseEncode.value = 0.0;
    this._renderPass(renderer, this._clearMat, this.scalar.read);
    this._renderPass(renderer, this._clearMat, this.scalar.write);

    this._clearMat.uniforms.uClearVal.value.set(0.5, 0.5, 1.0, 0.0);
    this._renderPass(renderer, this._clearMat, this.normalFBO);

    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = prevAutoClear;
    this.stepCount = 0;
  }

  resetEmitters() {
    this._emitterCount = 0;
    for (let i = 0; i < MAX_FLUID_EMITTERS; i++) {
      this._splatForce[i].z = 0.0;
    }
    this._pointerPos.w = 0.0;
  }

  /**
   * Configures one of the 6 zero-allocation GPU emitters for the next solver step.
   */
  setEmitter(index, {
    x = 0.5,
    y = 0.5,
    radius = 0.06,
    fx = 0,
    fy = 0,
    temp = 0.5,
    dyeR = 0,
    dyeG = 0,
    dyeB = 0,
    dyeA = 0,
    active = 1.0,
  } = {}) {
    if (index < 0 || index >= MAX_FLUID_EMITTERS) return;
    this._splatPos[index].set(x, y, radius, temp);
    this._splatForce[index].set(fx, fy, active, 0);
    this._splatDye[index].set(dyeR, dyeG, dyeB, dyeA);
    if (index + 1 > this._emitterCount) this._emitterCount = index + 1;
  }

  setPointerWake({
    x = 0.5,
    y = 0.5,
    dx = 0,
    dy = 0,
    radius = 0.045,
    active = 0,
    dyeR = 0,
    dyeG = 0,
    dyeB = 0,
    dyeA = 0,
  } = {}) {
    this._pointerPos.set(x, y, radius, active);
    this._pointerForce.set(dx, dy);
    this._pointerDye.set(dyeR, dyeG, dyeB, dyeA);
  }

  setVorticityConfinement(scale = 1.0) {
    const n = Number(scale);
    this._vorticityConfinementScale = Number.isFinite(n) ? Math.max(0.0, Math.min(4.0, n)) : 1.0;
    if (this._vorticityMat?.uniforms?.uVorticityStrength) {
      this._vorticityMat.uniforms.uVorticityStrength.value =
        this._baseVorticityStrength * this._vorticityConfinementScale;
    }
    return this._vorticityConfinementScale;
  }

  setDynamicParams({
    vorticityStrength,
    buoyancy,
    swirlStrength,
    swirlCenterX,
    swirlCenterY,
    velDissipation,
    scalarDissipation,
    advectScale,
    normalStrength,
  } = {}) {
    if (vorticityStrength !== undefined) {
      this._baseVorticityStrength = vorticityStrength;
      this._vorticityMat.uniforms.uVorticityStrength.value =
        this._baseVorticityStrength * this._vorticityConfinementScale;
    }
    if (buoyancy !== undefined) this._forceMat.uniforms.uBuoyancy.value = buoyancy;
    if (swirlStrength !== undefined) this._forceMat.uniforms.uSwirlStrength.value = swirlStrength;
    if (swirlCenterX !== undefined && swirlCenterY !== undefined) {
      this._swirlCenter.set(swirlCenterX, swirlCenterY);
    }
    if (velDissipation !== undefined) this._advectVelMat.uniforms.uVelDissipation.value = velDissipation;
    if (scalarDissipation !== undefined) this._advectScalarMat.uniforms.uScalarDissipation.value = scalarDissipation;
    if (advectScale !== undefined) {
      this._advectVelMat.uniforms.uAdvectScale.value = advectScale;
      this._advectScalarMat.uniforms.uAdvectScale.value = advectScale;
    }
    if (normalStrength !== undefined) this._normalMat.uniforms.uNormalStrength.value = normalStrength;
  }

  /**
   * Executes the full 7-pass incompressible Navier-Stokes step on the GPU (zero allocations).
   */
  step(renderer, dt = 1 / 60, timeSec = 0) {
    if (this.isDisposed || !renderer) return;
    const safeDt = Math.max(0.004, Math.min(0.033, Number(dt) || 1 / 60));

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevToneMapping = renderer.toneMapping;
    renderer.autoClear = false;
    renderer.toneMapping = THREE.NoToneMapping;

    // Pass 1: Force, Audio Impulses, Pointer Wake & Thermal Buoyancy / Gravity
    const fu = this._forceMat.uniforms;
    fu.uVelocity.value = this.velocity.read.texture;
    fu.uDt.value = safeDt;
    fu.uTime.value = timeSec;
    this._renderPass(renderer, this._forceMat, this.velocity.write);
    this.velocity.swap();

    // Pass 2A: Curl (Vorticity & Shear Rate)
    this._curlMat.uniforms.uVelocity.value = this.velocity.read.texture;
    this._renderPass(renderer, this._curlMat, this.curlFBO);

    // Pass 2B: Vorticity Confinement
    const vu = this._vorticityMat.uniforms;
    vu.uVelocity.value = this.velocity.read.texture;
    vu.uCurl.value = this.curlFBO.texture;
    vu.uDt.value = safeDt;
    this._renderPass(renderer, this._vorticityMat, this.velocity.write);
    this.velocity.swap();

    // Pass 3: Semi-Lagrangian Velocity Advection & Viscous Drag
    const avu = this._advectVelMat.uniforms;
    avu.uVelocity.value = this.velocity.read.texture;
    avu.uDt.value = safeDt;
    this._renderPass(renderer, this._advectVelMat, this.velocity.write);
    this.velocity.swap();

    // Pass 4: Divergence (∇·u)
    this._divergenceMat.uniforms.uVelocity.value = this.velocity.read.texture;
    this._renderPass(renderer, this._divergenceMat, this.divergenceFBO);

    // Pass 5: Pressure Projection (Jacobi Poisson Solver — warm-started from previous pressure)
    const pu = this._pressureMat.uniforms;
    pu.uDivergence.value = this.divergenceFBO.texture;
    const iters = Math.max(6, Math.min(28, this.jacobiIterations | 0));
    for (let i = 0; i < iters; i++) {
      pu.uPressureDamp.value = i === 0 ? PRESSURE_WARM_START_DAMPING : 1.0;
      pu.uPressure.value = this.pressure.read.texture;
      this._renderPass(renderer, this._pressureMat, this.pressure.write);
      this.pressure.swap();
    }

    // Pass 6: Gradient Subtraction (Enforce ∇·u = 0; curl preserved since ∇ × ∇p = 0)
    const gu = this._gradSubMat.uniforms;
    gu.uPressure.value = this.pressure.read.texture;
    gu.uVelocity.value = this.velocity.read.texture;
    this._renderPass(renderer, this._gradSubMat, this.velocity.write);
    this.velocity.swap();

    // Pass 7A: High-Resolution Scalar / Dye / Foam Advection (on demand)
    if (this._needsScalar) {
      const asu = this._advectScalarMat.uniforms;
      asu.uScalar.value = this.scalar.read.texture;
      asu.uVelocity.value = this.velocity.read.texture;
      asu.uCurl.value = this.curlFBO.texture;
      asu.uDt.value = safeDt;
      this._renderPass(renderer, this._advectScalarMat, this.scalar.write);
      this.scalar.swap();
    }

    // Pass 7B: Sobel Gradient Surface Normal & Curvature Extraction (on demand)
    if (this._needsNormals) {
      this._normalMat.uniforms.uScalar.value = this.scalar.read.texture;
      this._renderPass(renderer, this._normalMat, this.normalFBO);
    }

    renderer.toneMapping = prevToneMapping;
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = prevAutoClear;
    this.stepCount += 1;
  }

  /**
   * Deterministic fixed-dt warm-up for headless verification & peak-beat thumbnails.
   * Advances 60–90 fixed-dt steps so captures display rich, mature vortices instead of empty t=0 frames.
   */
  warmup(renderer, steps = 72, emitterStepFn = null, dt = 1 / 60) {
    if (this.isDisposed || !renderer) return;
    this.clear(renderer);
    const total = Math.max(1, Math.min(180, steps | 0));
    for (let i = 0; i < total; i++) {
      const t = i * dt;
      if (typeof emitterStepFn === 'function') {
        emitterStepFn(this, i, total, t);
      }
      this.step(renderer, dt, t);
    }
  }

  get velocityTexture() {
    return this.velocity?.read?.texture || null;
  }

  get scalarTexture() {
    this._needsScalar = true;
    return this.scalar?.read?.texture || null;
  }

  get normalTexture() {
    this._needsScalar = true;
    this._needsNormals = true;
    return this.normalFBO?.texture || null;
  }

  get curlTexture() {
    return this.curlFBO?.texture || null;
  }

  getTelemetry() {
    return {
      profile: this.profileName,
      velWidth: this.budget.velWidth,
      velHeight: this.budget.velHeight,
      dyeWidth: this.budget.dyeWidth,
      dyeHeight: this.budget.dyeHeight,
      aspect: this.budget.aspect,
      jacobiIterations: this.jacobiIterations,
      vorticityConfinementScale: this._vorticityConfinementScale,
      floatFboSupported: this.floatFboSupported,
      encodedMode: this.encodedMode,
      stepCount: this.stepCount,
    };
  }

  dispose() {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this._disposeTargets();
    if (this._materials) {
      for (let i = 0; i < this._materials.length; i++) {
        this._materials[i].dispose();
      }
      this._materials = null;
    }
    this._quadGeo?.dispose?.();
    this._quadGeo = null;
    this._quadMesh = null;
    this._quadScene = null;
    this._orthoCamera = null;
    this.obstacleTex = null;
    this.slopeTex = null;
  }
}
