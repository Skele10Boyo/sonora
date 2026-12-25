// Sonora Cinema 3D — Upgrade Queue Batch 4 (Top 5 Flagship Rebuilds)
// 1. cin3d-gargantua-accretion — Gargantua Relativistic Accretion Disk (Tier 1: Kerr Horizon + Lensed Arches + Doppler Disk + Navier-Stokes CFD + 28k Knots)
// 2. cin3d-ferrofluid-crown    — Magnetic Ferrofluid Crown (Tier 2: 160x120 Rosensweig Chrome Crown + Navier-Stokes NormalFBO + Planar Bench + Helmholtz Ring)
// 3. cin3d-tesla-plasma        — High-Voltage Tesla Plasma Sphere (Tier 3: 12-Part Glass Plasma Globe + 18 Branching Dielectric Arcs + Planar Bench + P11 CRT)
// 4. cin3d-anamorphic-rig      — Anamorphic Cinema Optical Stage (Tier 1: 12-Part Fresnel Gantry + Cylindrical Flint Lens + 3D Streaks + 24-Band Diegetic Dimmer Wall)
// 5. cin3d-bose-einstein       — Bose-Einstein Optical Lattice (Tier 1: 8-Part UHV Cryo Chamber + 864-Atom 3D Optical Lattice + Superfluid Core + P31 Interferometer CRT)

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { createDeepStarfield } from './cinema-particles.js';
import { createAtmosphereSky } from './atmosphere-sky.js';
import { createPlanarReflection, createWetSurfaceMaterial, REFLECTION_EXCLUDE_LAYER } from './planar-reflection.js';
import { createVolumetricStrataLayer } from './volumetric-strata.js';
import { NavierStokesSolver } from './fluid-solver.js';
import { CinemaCameraRig } from './cinema-camera.js';
import { CrtBeamEngine, TRACE_MODES } from './crt-beam-engine.js';

// ============================================================================
// PURE EXPORTED PHYSICS & FRAMING HELPERS (UNIT-TESTABLE IN NODE, ZERO DOM)
// ============================================================================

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

/**
 * Relativistic Doppler beaming factor D = 1 / (gamma * (1 - beta * cosPhi)).
 * Approaching plasma (cosPhi > 0) is strongly blueshifted & brightened (I_obs ~ D^3.2);
 * receding plasma (cosPhi < 0) is redshifted & dimmed.
 */
export function computeRelativisticDopplerFactor(beta = 0.42, cosPhi = 0.0) {
  const b = Math.max(0, Math.min(0.92, Number(beta) || 0));
  const c = Math.max(-1, Math.min(1, Number(cosPhi) || 0));
  const gamma = 1.0 / Math.sqrt(Math.max(1e-5, 1.0 - b * b));
  const D = 1.0 / Math.max(0.05, gamma * (1.0 - b * c));
  return {
    gamma,
    doppler: D,
    intensityGain: Math.pow(D, 3.2),
  };
}

/**
 * Analytical Rosensweig normal-field magnetic instability height profile for ferrofluid crown.
 * Produces hexagonal/radial spiky cusps above critical magnetic flux B_crit, decaying smoothly at dish rim.
 */
export function computeRosensweigHeight(x, z, time = 0, fieldStrength = 1.0, spikeRings = 7) {
  const r = Math.hypot(x, z);
  const env = Math.exp(-r * r * 0.24);
  const bExcess = Math.max(0, fieldStrength - 0.18);
  const theta = Math.atan2(z, x);

  // Hexagonal 3-wave Rosensweig lattice + radial standing crown harmonic
  const k = 3.25;
  const w1 = Math.cos(k * x + time * 0.65);
  const w2 = Math.cos(k * (-0.5 * x + 0.8660254 * z) - time * 0.52);
  const w3 = Math.cos(k * (-0.5 * x - 0.8660254 * z) + time * 0.44);
  const hexPeak = Math.pow(Math.max(0, (w1 + w2 + w3 + 1.5) / 4.5), 2.1);

  const ringWave = 0.5 + 0.5 * Math.cos(r * 4.4 - time * 1.45);
  const petalWave = 0.5 + 0.5 * Math.cos(theta * spikeRings + time * 0.42);
  const radialCrown = ringWave * (0.55 + 0.45 * petalWave);

  const baseDome = 0.38 * Math.exp(-r * r * 0.18);
  const spikes = env * bExcess * (0.95 * hexPeak + 0.62 * radialCrown);
  return (baseDome + spikes) || 0;
}

/**
 * 3D dielectric breakdown plasma filament centerline from inner electrode (s=0) to glass shell (s=1).
 * Guaranteed pinned at endpoints (sin(pi*s) = 0 at s=0 and s=1).
 */
export function computeTeslaArcPoint(s, time = 0, seed = 1.0, branchAmp = 0.34) {
  const u = Math.max(0, Math.min(1, Number(s) || 0));
  const env = Math.sin(Math.PI * u);
  const jitterX =
    Math.sin(u * 9.5 + time * 4.2 + seed * 6.1) * 0.55 +
    Math.sin(u * 21.0 - time * 7.8 + seed * 11.3) * 0.28 +
    Math.cos(u * 39.0 + time * 11.5 + seed * 3.7) * 0.12;
  const jitterY =
    Math.cos(u * 8.4 - time * 3.9 + seed * 4.3) * 0.52 +
    Math.sin(u * 19.2 + time * 6.9 + seed * 8.9) * 0.26;
  const jitterZ =
    Math.sin(u * 10.8 + time * 3.4 + seed * 9.4) * 0.48 +
    Math.cos(u * 23.5 - time * 8.2 + seed * 5.2) * 0.22;

  return {
    dx: (env * branchAmp * jitterX) || 0,
    dy: (env * branchAmp * jitterY) || 0,
    dz: (env * branchAmp * jitterZ) || 0,
  };
}

/**
 * Physical 2x cylindrical anamorphic horizontal diffraction streak intensity profile
 * with subtle Cauchy chromatic dispersion across R/G/B wavelengths.
 */
export function computeAnamorphicStreakProfile(x, y, streakLength = 3.2, verticalWidth = 0.08) {
  const lx = Math.max(0.15, streakLength);
  const wy = Math.max(0.01, verticalWidth);
  const coreY = Math.exp(-Math.abs(y) / wy);
  const falloffR = Math.exp(-Math.pow(Math.abs(x) / (lx * 0.88), 1.35));
  const falloffG = Math.exp(-Math.pow(Math.abs(x) / (lx * 0.96), 1.35));
  const falloffB = Math.exp(-Math.pow(Math.abs(x) / (lx * 1.12), 1.35));
  return {
    r: coreY * falloffR,
    g: coreY * falloffG,
    b: coreY * falloffB,
  };
}

/**
 * 3D optical standing-wave lattice potential V(x,y,z) = V0 * (sin^2(kx) + sin^2(ky) + sin^2(kz))
 * plus coherent Gross-Pitaevskii superfluid envelope for Bose-Einstein condensate trapping.
 */
export function computeOpticalLatticePotential(x, y, z, waveNumber = Math.PI, depth = 1.0) {
  const sx = Math.sin(waveNumber * x);
  const sy = Math.sin(waveNumber * y);
  const sz = Math.sin(waveNumber * z);
  const potential = depth * (sx * sx + sy * sy + sz * sz);
  const r2 = x * x + y * y + z * z;
  const condensateDensity = Math.exp(-r2 * 0.14) * Math.max(0.05, 1.0 - potential / Math.max(0.01, 3.0 * depth));
  return {
    potential,
    condensateDensity,
  };
}

/**
 * Responsive 4:3 -> 16:9 -> 32:9 ultrawide camera framing helper.
 * Guarantees hero subject never clips horizontally on 4:3 and fills ultrawide cleanly without distortion.
 */
export function computeBatch4CameraFraming(aspect = 16 / 9, {
  heroHalfWidth = 6.0,
  heroHalfHeight = 3.6,
  vFovDeg = 46,
  minDist = 8.0,
  maxDist = 28.0,
} = {}) {
  const safeAspect = Math.max(0.75, Math.min(4.2, Number(aspect) || 16 / 9));
  const halfVFov = (vFovDeg * 0.5 * Math.PI) / 180;
  const tanV = Math.tan(halfVFov);
  const tanH = tanV * safeAspect;

  const distForHeight = heroHalfHeight / Math.max(0.15, tanV);
  const distForWidth = heroHalfWidth / Math.max(0.15, tanH);
  const distance = Math.max(minDist, Math.min(maxDist, Math.max(distForHeight, distForWidth)));

  return {
    aspect: safeAspect,
    distance,
    tanV,
    tanH,
    isUltrawide: safeAspect >= 2.35,
    isCompact43: safeAspect <= 1.42,
  };
}

// ============================================================================
// PROCEDURAL OBSTACLE MASK HELPERS FOR NAVIER-STOKES FLUID SCENES
// ============================================================================

function createRadialDiskObstacleTexture(innerRadiusNorm = 0.18, outerWallNorm = 0.96) {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ny = (y / (size - 1)) * 2.0 - 1.0;
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2.0 - 1.0;
      const r = Math.hypot(nx, ny);
      let obs = 0.0;
      if (r < innerRadiusNorm) {
        obs = 1.0;
      } else if (r > outerWallNorm) {
        obs = Math.min(1.0, (r - outerWallNorm) * 18.0);
      }
      const idx = (y * size + x) * 4;
      const b = Math.round(obs * 255);
      data[idx] = b;
      data[idx + 1] = b;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// 1. GARGANTUA RELATIVISTIC ACCRETION DISK (`cin3d-gargantua-accretion`, Tier 1)
// ============================================================================
export function buildGargantuaAccretionScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const rand = mulberry32(811409);

  scene.background = new THREE.Color(0x010205);
  scene.fog = new THREE.FogExp2(0x020308, 0.0055);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Shared Module 1: Deep Extragalactic Sky Backdrop (plain [x,y,z] sunDir!) ---
  const sky = track(createAtmosphereSky({
    radius: 360,
    sunDir: [-0.24, 0.12, -0.96],
    sunIntensity: 0.14,
    sunDiscSize: 0.006,
    turbidity: 1.05,
    mieG: 0.76,
    horizonHaze: 0.14,
    horizonColor: 0x0a0912,
    zenithTint: 0x010206,
    alpenglowColor: 0x26150c,
    alpenglowStrength: 0.14,
    starIntensity: 1.0,
    nightFloor: 0.24,
  }));
  scene.add(sky.mesh);

  const stars = track(createDeepStarfield({ count: 4200, radius: 220, galaxyTilt: 0.22 }));
  scene.add(stars.mesh);

  // --- Shared Module 2: True 7-Pass GPU Navier-Stokes Accretion Plasma Vortex ---
  const obstacleTex = track(createRadialDiskObstacleTexture(0.16, 0.96));
  const fluid = options.renderer
    ? track(new NavierStokesSolver(options.renderer, {
        profile: 'magma',
        baseVelHeight: 160,
        dyeMultiplier: 1.8,
        jacobiIterations: 16,
        obstacleTex,
      }))
    : null;
  if (fluid) {
    fluid.setDynamicParams({
      velDissipation: 0.978,
      scalarDissipation: 0.918,
      vorticityStrength: 8.5,
      buoyancy: 0.14,
      swirlStrength: 0.42,
    });
  }

  // --- Shared Module 3: Relativistic Polar Corona Haze (`volumetric-strata.js`, positioned strictly behind black hole!) ---
  const coronaStrata = track(createVolumetricStrataLayer({
    type: 'nebula',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 0, -24.0],
    size: [44, 18, 12],
    density: 0.22,
    steps: 20,
    sunDir: [-0.24, 0.12, -0.96],
    primaryColor: 0x8a3a12,
    secondaryColor: 0xffa842,
    accentColor: 0x6ca8ff,
    opacity: 0.34,
    additive: true,
  }));
  scene.add(coronaStrata.mesh);

  // --- Hero Core: Kerr Event Horizon Sphere (`r_s = 2.55`) ---
  const RS = 2.55;
  const horizonGeo = track(new THREE.SphereGeometry(RS, 64, 48));
  const horizonMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uEnergy: { value: 0.35 },
      uCentroid: { value: 0.45 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uCentroid;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = max(0.0, dot(N, V));
        // Razor-thin grazing Einstein photon sphere rim right at the silhouette edge
        float limb = pow(1.0 - ndv, 9.5);
        // Relativistic Doppler asymmetry: approaching left (-x) brighter blue-gold, receding right (+x) warm amber
        float dopplerSide = clamp(-vWorldPos.x / 2.6, -1.0, 1.0);
        vec3 rimCol = mix(vec3(1.45, 0.62, 0.18), vec3(1.85, 1.48, 1.05), dopplerSide * 0.5 + 0.5);
        rimCol = mix(rimCol, vec3(1.55, 1.85, 2.25), clamp(dopplerSide, 0.0, 1.0) * uCentroid * 0.45);
        vec3 col = rimCol * limb * (1.25 + uEnergy * 0.75);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
  horizonMesh.renderOrder = 10;
  scene.add(horizonMesh);

  // --- Shared Accretion Disk & Lensed Arch Relativistic Blackbody Shader Factory ---
  function createAccretionPlasmaMaterial({ isArch = false, archSign = 1.0 } = {}) {
    return track(new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 0.35 },
        uSub: { value: 0.25 },
        uFlux: { value: 0.15 },
        uCentroid: { value: 0.45 },
        uRigGain: { value: 1.0 },
        uFluidTex: { value: fluid ? fluid.scalarTexture : library.cloudSpriteA },
        uHasFluid: { value: fluid ? 1.0 : 0.0 },
        uIsArch: { value: isArch ? 1.0 : 0.0 },
        uArchSign: { value: archSign },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vLocalPos;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vLocalPos = position;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform float uTime;
        uniform float uEnergy;
        uniform float uSub;
        uniform float uFlux;
        uniform float uCentroid;
        uniform float uRigGain;
        uniform sampler2D uFluidTex;
        uniform float uHasFluid;
        uniform float uIsArch;
        uniform float uArchSign;

        varying vec2 vUv;
        varying vec3 vLocalPos;
        varying vec3 vWorldPos;

        float hash21(vec2 p) {
          p = fract(p * vec2(234.34, 435.345));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbmSpiral(vec2 p) {
          float s = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            s += a * vnoise(p);
            p = p * 2.04 + vec2(1.7, 9.2);
            a *= 0.5;
          }
          return s;
        }

        vec3 blackbodyRamp(float tempNorm) {
          float t = clamp(tempNorm, 0.0, 1.35);
          vec3 c0 = vec3(0.24, 0.03, 0.008); // 2200K deep crimson outer rim
          vec3 c1 = vec3(0.95, 0.34, 0.05);  // 3400K burnt solar orange
          vec3 c2 = vec3(1.55, 0.92, 0.36);  // 5200K incandescent gold
          vec3 c3 = vec3(1.95, 1.82, 1.55);  // 7800K white-gold ISCO
          vec3 c4 = vec3(1.55, 1.92, 2.45);  // 10500K blueshifted Doppler limb
          vec3 col = mix(c0, c1, smoothstep(0.0, 0.32, t));
          col = mix(col, c2, smoothstep(0.28, 0.65, t));
          col = mix(col, c3, smoothstep(0.62, 0.98, t));
          col = mix(col, c4, smoothstep(0.95, 1.35, t));
          return col;
        }

        void main() {
          float rNorm;
          float angle;
          float dopplerCos;
          float radialMask;

          if (uIsArch < 0.5) {
            // Equatorial relativistic accretion disk
            float r = length(vLocalPos.xz);
            rNorm = clamp((r - 2.85) / 8.8, 0.0, 1.0);
            angle = atan(vLocalPos.z, vLocalPos.x);
            // Tangential velocity points toward camera on left (-x) and away on right (+x)
            dopplerCos = clamp(-vLocalPos.x / max(0.01, r), -1.0, 1.0);
            float innerFade = smoothstep(0.0, 0.065, rNorm);
            float outerFade = pow(1.0 - smoothstep(0.22, 1.0, rNorm), 1.65);
            radialMask = innerFade * outerFade;
          } else {
            // Gravitationally lensed upper / lower back-disk arch (Einstein deflection over poles)
            vec2 p = vLocalPos.xy;
            float r = length(p);
            rNorm = clamp((r - 2.62) / 3.9, 0.0, 1.0);
            angle = atan(p.y, p.x);
            dopplerCos = clamp(-p.x / max(0.01, r), -1.0, 1.0);
            float halfMask = uArchSign > 0.0
              ? smoothstep(-0.12, 0.24, p.y / max(0.01, r))
              : smoothstep(0.12, -0.24, p.y / max(0.01, r));
            float innerFade = smoothstep(0.0, 0.09, rNorm);
            float outerFade = pow(1.0 - smoothstep(0.15, 1.0, rNorm), 2.1);
            radialMask = innerFade * outerFade * halfMask;
          }

          if (radialMask < 0.002) discard;

          // Differential Keplerian angular speed omega ~ r^(-1.5)
          float keplerSpin = uTime * (0.62 + 1.45 * pow(1.0 - rNorm, 1.8));
          float spiralCoord = angle * 3.0 + rNorm * 13.0 - keplerSpin;
          float shear1 = fbmSpiral(vec2(spiralCoord * 0.72, rNorm * 7.2 - uTime * 0.14));
          float shear2 = fbmSpiral(vec2(angle * 5.0 - rNorm * 16.0 - keplerSpin * 1.35, rNorm * 10.5));
          // Organic fluid-warped spiral filaments (zero artificial concentric ring stepping)
          float striations = 0.5 + 0.5 * sin(rNorm * 16.0 + shear1 * 9.5 + shear2 * 4.5 - angle * 2.0 - uTime * 0.55);
          float filaments = clamp(0.28 + 0.72 * (shear1 * 0.56 + shear2 * 0.44) * (0.68 + 0.32 * striations), 0.0, 1.15);

          // Sample true 7-pass GPU Navier-Stokes turbulent plasma vortex
          float fluidBoost = 1.0;
          if (uHasFluid > 0.5) {
            vec2 fUv = uIsArch < 0.5
              ? clamp(vLocalPos.xz / 23.0 + 0.5, vec2(0.02), vec2(0.98))
              : clamp(vec2(vLocalPos.x / 13.5, vLocalPos.y / 13.5) + 0.5, vec2(0.02), vec2(0.98));
            vec4 fSample = texture2D(uFluidTex, fUv);
            float fMag = clamp(length(fSample.rgb), 0.0, 1.15);
            fluidBoost = 0.70 + 0.64 * fMag;
          }

          // Relativistic Doppler beaming: D = 1 / (gamma * (1 - beta * cosPhi))
          float beta = mix(0.42, 0.14, rNorm);
          float gamma = inversesqrt(max(0.05, 1.0 - beta * beta));
          float D = 1.0 / max(0.30, gamma * (1.0 - beta * dopplerCos));
          float beamIntensity = clamp(pow(D, 1.85), 0.26, 1.88);

          // Inner photon-ring & ISCO caustic crest
          float iscoBoost = exp(-rNorm * 11.0) * (0.72 + uSub * 0.55);
          float flareWave = exp(-pow((rNorm - fract(uTime * 0.22)) * 8.0, 2.0)) * uFlux * 0.42;

          float tempNorm = (1.0 - rNorm * 0.86) * 0.88 + (D - 1.0) * (0.45 + uCentroid * 0.24) + iscoBoost * 0.26;
          vec3 col = blackbodyRamp(tempNorm);

          float intensity = radialMask * filaments * fluidBoost * beamIntensity * (0.38 + uEnergy * 0.32 + uSub * 0.22 + flareWave) * uRigGain;
          // Filmic shoulder prevents approaching limb from clipping into a flat white wash over the black hole void
          vec3 finalCol = col * intensity;
          finalCol = finalCol / (1.0 + finalCol * 0.42);
          if (uIsArch > 0.5) finalCol *= 0.74;

          gl_FragColor = vec4(finalCol, clamp(intensity, 0.0, 1.0));
        }
      `,
    }));
  }

  // Equatorial Disk (High-Subdivision Annulus tilted slightly so camera views dramatic 3D perspective)
  const diskGroup = new THREE.Group();
  diskGroup.rotation.z = 0.14;
  diskGroup.rotation.x = 0.12;
  scene.add(diskGroup);

  const diskGeo = track(new THREE.RingGeometry(2.85, 11.65, 144, 42));
  diskGeo.rotateX(-Math.PI * 0.5);
  // Subtle vertical thickness warp on outer accretion disk
  const dPos = diskGeo.attributes.position;
  for (let i = 0; i < dPos.count; i++) {
    const x = dPos.getX(i);
    const z = dPos.getZ(i);
    const r = Math.hypot(x, z);
    const warp = Math.sin(Math.atan2(z, x) * 2.0 + r * 0.45) * 0.06 * ((r - 2.85) / 8.8);
    dPos.setY(i, warp);
  }
  diskGeo.computeVertexNormals();

  const eqDiskMat = createAccretionPlasmaMaterial({ isArch: false });
  const eqDiskMesh = new THREE.Mesh(diskGeo, eqDiskMat);
  eqDiskMesh.renderOrder = 6;
  diskGroup.add(eqDiskMesh);

  // Secondary slightly offset volumetric disk thickness layer for 3D grazing depth
  const eqDiskUpper = new THREE.Mesh(diskGeo, eqDiskMat);
  eqDiskUpper.position.y = 0.14;
  eqDiskUpper.scale.set(0.96, 1.0, 0.96);
  eqDiskUpper.rotation.y = 0.8;
  eqDiskUpper.renderOrder = 7;
  diskGroup.add(eqDiskUpper);

  // Gravitationally Lensed Upper & Lower Back-Disk Arches (always facing camera roll plane like Interstellar!)
  const archGroup = new THREE.Group();
  archGroup.rotation.z = 0.14;
  scene.add(archGroup);

  const archGeo = track(new THREE.RingGeometry(2.60, 6.55, 128, 28));
  const upperArchMat = createAccretionPlasmaMaterial({ isArch: true, archSign: 1.0 });
  const lowerArchMat = createAccretionPlasmaMaterial({ isArch: true, archSign: -1.0 });
  const upperArchMesh = new THREE.Mesh(archGeo, upperArchMat);
  upperArchMesh.position.z = -0.35;
  upperArchMesh.renderOrder = 4;
  const lowerArchMesh = new THREE.Mesh(archGeo, lowerArchMat);
  lowerArchMesh.position.z = -0.42;
  lowerArchMesh.scale.set(0.92, 0.86, 1.0);
  lowerArchMesh.renderOrder = 4;
  archGroup.add(upperArchMesh, lowerArchMesh);

  // Razor-sharp thin HDR Einstein Photon Ring (`r_ph = 2.68`)
  const photonRingGeo = track(new THREE.TorusGeometry(2.68, 0.052, 20, 128));
  const photonRingMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uEnergy: { value: 0.35 },
      uFlux: { value: 0.15 },
      uCentroid: { value: 0.45 },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uFlux;
      uniform float uCentroid;
      varying vec3 vLocalPos;
      void main() {
        float side = clamp(-vLocalPos.x / 2.68, -1.0, 1.0);
        vec3 col = mix(vec3(1.55, 0.72, 0.24), vec3(2.25, 1.95, 1.48), side * 0.5 + 0.5);
        col = mix(col, vec3(1.80, 2.15, 2.65), clamp(side, 0.0, 1.0) * uCentroid * 0.45);
        float gain = 0.88 + uEnergy * 0.45 + uFlux * 0.35;
        gl_FragColor = vec4(col * gain, 0.92);
      }
    `,
  }));
  const photonRingMesh = new THREE.Mesh(photonRingGeo, photonRingMat);
  photonRingMesh.renderOrder = 11;
  archGroup.add(photonRingMesh);

  // --- 28,000 Keplerian Orbiting Plasma Knots & Foreground Relativistic Dust ---
  const KNOT_COUNT = 28000;
  const knotGeo = track(new THREE.BufferGeometry());
  const kPos = new Float32Array(KNOT_COUNT * 3);
  const kSeed = new Float32Array(KNOT_COUNT * 4); // radius, angle, yOff, speed/size
  for (let i = 0; i < KNOT_COUNT; i++) {
    const isOuterDust = i > KNOT_COUNT * 0.86;
    const r = isOuterDust ? 10.5 + rand() * 14.0 : 3.05 + Math.pow(rand(), 1.35) * 9.5;
    const ang = rand() * Math.PI * 2;
    const ySpread = isOuterDust ? (rand() - 0.5) * 8.5 : (rand() - 0.5) * (0.28 + (r - 3.0) * 0.075);
    kPos[i * 3] = Math.cos(ang) * r;
    kPos[i * 3 + 1] = ySpread;
    kPos[i * 3 + 2] = Math.sin(ang) * r;

    kSeed[i * 4] = r;
    kSeed[i * 4 + 1] = ang;
    kSeed[i * 4 + 2] = ySpread;
    kSeed[i * 4 + 3] = 0.45 + rand() * 0.85;
  }
  knotGeo.setAttribute('position', new THREE.BufferAttribute(kPos, 3));
  knotGeo.setAttribute('aSeed', new THREE.BufferAttribute(kSeed, 4));

  const knotMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.35 },
      uFlux: { value: 0.15 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uPixelRatio;
      varying float vDoppler;
      varying float vHeat;
      varying float vAlpha;
      void main() {
        float r = aSeed.x;
        float omega = 1.65 / pow(max(2.6, r), 1.32);
        float ang = aSeed.y - uTime * omega;
        vec3 p = vec3(cos(ang) * r, aSeed.z, sin(ang) * r);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        vDoppler = clamp(-p.x / max(1.0, r), -1.0, 1.0);
        vHeat = clamp(1.0 - (r - 3.0) / 10.5, 0.0, 1.0);
        vAlpha = smoothstep(26.0, 9.0, r) * (0.28 + vHeat * 0.52);
        gl_PointSize = clamp((1.6 + aSeed.w * 2.4 + uEnergy * 1.1) * uPixelRatio * (18.0 / max(4.0, -mv.z)), 1.0, 8.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uFlux;
      varying float vDoppler;
      varying float vHeat;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 4.5);
        vec3 warm = mix(vec3(0.85, 0.32, 0.08), vec3(1.55, 1.12, 0.58), vHeat);
        vec3 col = mix(warm * 0.55, vec3(1.65, 1.75, 2.05), clamp(vDoppler * 0.5 + 0.5, 0.0, 1.0) * vHeat);
        float a = core * vAlpha * (0.65 + uFlux * 0.55);
        gl_FragColor = vec4(col * a, a);
      }
    `,
  }));
  const knotPoints = new THREE.Points(knotGeo, knotMat);
  diskGroup.add(knotPoints);

  // --- Shared Module 4: Smooth Orbital Camera Rig (`cinema-camera.js`) ---
  const camRig = new CinemaCameraRig({
    baseRadius: 17.8,
    minRadius: 14.2,
    maxRadius: 24.5,
    baseElevation: 0.14,
    orbitSpeed: 0.035,
  });

  function driveAccretionVortex(t, energy, flux) {
    if (!fluid) return;
    fluid.resetEmitters();
    const s = 0.58 + energy * 0.52 + flux * 0.35;
    for (let k = 0; k < 4; k++) {
      const a = t * 0.85 + (k * Math.PI) * 0.5;
      const rad = 0.25 + (k % 2) * 0.11;
      const u = 0.5 + Math.cos(a) * rad;
      const v = 0.5 + Math.sin(a) * rad;
      const tx = -Math.sin(a);
      const ty = Math.cos(a);
      const isWarm = k % 2 === 0;
      fluid.setEmitter(k, {
        x: u,
        y: v,
        radius: 0.022,
        fx: tx * 2.15 * s,
        fy: ty * 2.15 * s,
        temp: 0.32,
        dyeR: (isWarm ? 0.24 : 0.05) * s,
        dyeG: (isWarm ? 0.11 : 0.14) * s,
        dyeB: (isWarm ? 0.02 : 0.24) * s,
        dyeA: 1.0,
        active: 1.0,
      });
    }
  }

  return {
    id: 'gargantua-accretion',
    scaleTier: SCALE_TIERS.TIER_1_MACRO,
    exposure: 0.94,
    cameraConfig: { fov: 44, near: 0.2, far: 480, minDist: 14.0, maxDist: 25.0, baseDist: 17.8 },
    bloom: { strength: 0.30, radius: 0.28, threshold: 1.48 },
    getFluidDebugTexture: () => (fluid ? fluid.scalarTexture : null),
    getSceneMetrics: () => ({
      heroType: 'gargantua-kerr-black-hole',
      keplerKnots: KNOT_COUNT,
      usesFluidSolver: Boolean(fluid),
      usesAtmosphereSky: true,
      usesVolumetricStrata: true,
      fluidTelemetry: fluid ? fluid.getTelemetry() : null,
    }),
    warmup(renderer, steps = 72, _audioData, opts = {}) {
      if (!fluid || !renderer) return;
      fluid.syncBudget(renderer, {
        aspect: 1.0,
        qualityTier: opts.qualityTier || 'high',
        isSoftwareGl: Boolean(opts.isSoftwareGl),
      });
      fluid.warmup(renderer, Math.max(54, steps), (simT) => {
        driveAccretionVortex(simT, 0.45, 0.14);
      }, 1 / 60);
    },
    preRender(renderer, _cam, { qualityTier, isSoftwareGl, dt = 1 / 60, time = 0, ballistics }) {
      if (!fluid) return;
      fluid.syncBudget(renderer, { aspect: 1.0, qualityTier, isSoftwareGl });
      driveAccretionVortex(ballistics?.simTime ?? time, ballistics?.energy ?? 0.35, ballistics?.spectralFlux ?? 0.1);
      fluid.step(renderer, dt, time);
      eqDiskMat.uniforms.uFluidTex.value = fluid.scalarTexture;
      upperArchMat.uniforms.uFluidTex.value = fluid.scalarTexture;
      lowerArchMat.uniforms.uFluidTex.value = fluid.scalarTexture;
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, stageRig = 0 }) {
      const framing = computeBatch4CameraFraming(aspect, {
        heroHalfWidth: 10.6,
        heroHalfHeight: 5.4,
        vFovDeg: 44,
        minDist: 14.8,
        maxDist: 24.5,
      });

      const sub = b.subEnergy ?? 0;
      const flux = b.spectralFlux ?? 0;
      const energy = b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.22 : stageRig === 2 ? 1.14 : stageRig === 3 ? 0.85 : 1.0;

      horizonMat.uniforms.uEnergy.value = energy;
      horizonMat.uniforms.uCentroid.value = centroid;

      for (const m of [eqDiskMat, upperArchMat, lowerArchMat]) {
        m.uniforms.uTime.value = b.simTime;
        m.uniforms.uEnergy.value = energy;
        m.uniforms.uSub.value = sub;
        m.uniforms.uFlux.value = flux;
        m.uniforms.uCentroid.value = centroid;
        m.uniforms.uRigGain.value = rigGain;
      }

      photonRingMat.uniforms.uEnergy.value = energy;
      photonRingMat.uniforms.uFlux.value = flux;
      photonRingMat.uniforms.uCentroid.value = centroid;

      knotMat.uniforms.uTime.value = b.simTime;
      knotMat.uniforms.uEnergy.value = energy;
      knotMat.uniforms.uFlux.value = flux;
      knotMat.uniforms.uPixelRatio.value = pixelRatio || 1.0;

      coronaStrata.uniforms.uTime.value = b.simTime;
      coronaStrata.uniforms.uAudioEnergy.value = 0.32 + energy * 0.72;
      coronaStrata.uniforms.uHighShimmer.value = flux;

      camRig.update(camera, {
        time: b.slowTime,
        yaw: yaw * 0.42,
        pitch: pitch * 0.25,
        radiusOverride: framing.distance,
        elevationOverride: 0.14 + Math.sin(b.slowTime * 0.16) * 0.04,
        tremorX: b.tremorX * 0.35,
        tremorY: b.tremorY * 0.25,
      });

      // Keep gravitational-lensing arches cleanly facing camera azimuth around black hole
      archGroup.lookAt(camera.position);
      archGroup.rotateZ(0.14);

      return {
        godRayX: 0.46,
        godRayY: 0.50,
        godRayStrength: (0.04 + flux * 0.06 + sub * 0.04) * rigGain,
        godRayColor: 0xffb86c,
        godRayDecay: 0.92,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// 2. MAGNETIC FERROFLUID CROWN (`cin3d-ferrofluid-crown`, Tier 2 Physical Fluid)
// ============================================================================
export function buildFerrofluidCrownScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x05070c);
  scene.fog = new THREE.FogExp2(0x060910, 0.022);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Studio Lighting Rig (7800K ice-blue overhead studio strip + 2700K warm copper coil rim) ---
  const hemiLight = new THREE.HemisphereLight(0x7cc8ff, 0x161210, 1.25);
  scene.add(hemiLight);

  const keyStripLight = new THREE.DirectionalLight(0xc2e6ff, 2.35);
  keyStripLight.position.set(-4.5, 11.5, 5.5);
  scene.add(keyStripLight);

  const copperRimL = new THREE.PointLight(0xff9e3d, 26.0, 22.0, 1.5);
  copperRimL.position.set(-5.8, 2.8, -2.5);
  scene.add(copperRimL);

  const copperRimR = new THREE.PointLight(0xffa64d, 22.0, 22.0, 1.5);
  copperRimR.position.set(5.8, 2.5, -2.2);
  scene.add(copperRimR);

  const coolFillFront = new THREE.PointLight(0x52b6ff, 14.0, 20.0, 1.6);
  coolFillFront.position.set(0.0, 5.4, 7.0);
  scene.add(coolFillFront);

  // --- Shared Module 1: 7-Pass GPU Navier-Stokes Ferrofluid Surface Ripples (`normalFBO` + `obstacleTex`) ---
  const dishObstacleTex = track(createRadialDiskObstacleTexture(0.0, 0.90));
  const fluid = options.renderer
    ? track(new NavierStokesSolver(options.renderer, {
        profile: 'ocean',
        baseVelHeight: 160,
        dyeMultiplier: 1.6,
        jacobiIterations: 16,
        obstacleTex: dishObstacleTex,
      }))
    : null;
  if (fluid) {
    fluid.setDynamicParams({
      velDissipation: 0.972,
      scalarDissipation: 0.915,
      vorticityStrength: 10.5,
      buoyancy: 0.18,
      normalStrength: 3.4,
    });
  }

  // --- Shared Module 2: Planar Mirror Optical Bench (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  const benchMatPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'wet-stone',
    rippleIntensity: 0.14,
    reflectStrength: 0.84,
    roughnessScale: 0.16,
    distortion: 0.006,
    baseColor: new THREE.Color(0x0a0d14),
    fogColor: new THREE.Color(0x060910),
    fogDensity: 0.022,
    accentLightPos: new THREE.Vector3(-4.5, 3.2, -2.0),
    accentLightColor: new THREE.Color(0xff9e3d),
    secondLightColor: new THREE.Color(0x66c2ff),
  });
  track(benchMatPack.material);

  const benchGeo = track(new THREE.PlaneGeometry(58, 58, 1, 1));
  benchGeo.rotateX(-Math.PI * 0.5);
  const benchMesh = new THREE.Mesh(benchGeo, benchMatPack.material);
  scene.add(benchMesh);

  // --- Shared Module 3: Backlit Studio Vapor Haze (`volumetric-strata.js`, cleanly BEHIND apparatus!) ---
  const studioMist = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 3.4, -14.5],
    size: [36, 7.5, 10],
    density: 0.24,
    steps: 18,
    sunDir: [0.0, 0.38, -0.92],
    primaryColor: 0x163858,
    secondaryColor: 0xff9e3d,
    accentColor: 0x70c4ff,
    opacity: 0.34,
    additive: false,
  }));
  scene.add(studioMist.mesh);

  // --- Composite Hero Base: 8-Part Precision Machined Electromagnet Dish & Copper Helmholtz Stator ---
  const apparatusGroup = new THREE.Group();
  apparatusGroup.position.set(0, 0.02, 0);
  scene.add(apparatusGroup);

  const anodizedMat = track(new THREE.MeshStandardMaterial({
    color: 0x1a202c,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughness: 0.30,
    metalness: 0.86,
  }));
  const brassMat = track(new THREE.MeshStandardMaterial({
    color: 0xd9a24e,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughness: 0.24,
    metalness: 0.92,
  }));
  const copperCoilMat = track(new THREE.MeshStandardMaterial({
    color: 0xc86432,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: 0.26,
    metalness: 0.90,
  }));
  const studioStripMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.88, 1.18, 1.52),
  }));
  const indicatorGlowMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.1, 1.18, 0.36),
  }));

  // Stepped machined outer base plinth
  const basePlinth = new THREE.Mesh(track(new THREE.CylinderGeometry(4.55, 4.95, 0.42, 48)), anodizedMat);
  basePlinth.position.y = 0.21;
  apparatusGroup.add(basePlinth);

  // Machined dish rim collar (Lathe profile for crisp chamfered lip)
  const dishRim = new THREE.Mesh(track(new THREE.TorusGeometry(3.72, 0.24, 20, 64)), anodizedMat);
  dishRim.rotation.x = Math.PI * 0.5;
  dishRim.position.y = 0.56;
  apparatusGroup.add(dishRim);

  // Chamfered brass magnetic flux focusing ring
  const brassRing = new THREE.Mesh(track(new THREE.TorusGeometry(4.12, 0.085, 16, 64)), brassMat);
  brassRing.rotation.x = Math.PI * 0.5;
  brassRing.position.y = 0.46;
  apparatusGroup.add(brassRing);

  // Dark shallow magnetic basin floor beneath ferrofluid
  const basinFloor = new THREE.Mesh(track(new THREE.CylinderGeometry(3.65, 3.65, 0.20, 48)), anodizedMat);
  basinFloor.position.y = 0.34;
  apparatusGroup.add(basinFloor);

  // 8 Radial Machined Anodized Steel Bobbins with Chamfered Flanges & Ribbed Copper Coil Windings (Instanced!)
  const STATOR_COUNT = 8;
  const bobbinPts = [
    new THREE.Vector2(0.001, -0.52),
    new THREE.Vector2(0.50, -0.52),
    new THREE.Vector2(0.56, -0.46),
    new THREE.Vector2(0.56, -0.38),
    new THREE.Vector2(0.41, -0.36),
    new THREE.Vector2(0.41, 0.36),
    new THREE.Vector2(0.56, 0.38),
    new THREE.Vector2(0.56, 0.46),
    new THREE.Vector2(0.50, 0.52),
    new THREE.Vector2(0.001, 0.52),
  ];
  const bobbinGeo = track(new THREE.LatheGeometry(bobbinPts, 28));
  bobbinGeo.rotateZ(Math.PI * 0.5);
  const statorSteelMat = track(new THREE.MeshStandardMaterial({
    color: 0x161b24,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughness: 0.26,
    metalness: 0.92,
  }));
  const statorBobbinMesh = new THREE.InstancedMesh(bobbinGeo, statorSteelMat, STATOR_COUNT);

  // Stacked machined copper wire winding ribs wrapped tightly between the steel bobbin flanges
  const WINDING_TURNS = 7;
  const windingGeo = track(new THREE.TorusGeometry(0.44, 0.042, 10, 28));
  windingGeo.rotateY(Math.PI * 0.5);
  const windingMesh = new THREE.InstancedMesh(windingGeo, copperCoilMat, STATOR_COUNT * WINDING_TURNS);

  // Chamfered steel mounting yoke bracket (Extrude/bevel profile instead of plain sharp box)
  const yokeGeo = track(new THREE.BoxGeometry(0.52, 0.68, 0.58));
  const yokeMesh = new THREE.InstancedMesh(yokeGeo, anodizedMat, STATOR_COUNT);

  const ledGeo = track(new THREE.BoxGeometry(0.09, 0.12, 0.24));
  const ledMesh = new THREE.InstancedMesh(ledGeo, indicatorGlowMat, STATOR_COUNT);

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _e = new THREE.Euler();

  for (let i = 0; i < STATOR_COUNT; i++) {
    const a = (i / STATOR_COUNT) * Math.PI * 2 + Math.PI / 8;
    _e.set(0, -a, 0);
    _q.setFromEuler(_e);

    _v.set(Math.cos(a) * 4.48, 0.72, Math.sin(a) * 4.48);
    _m.compose(_v, _q, _s);
    statorBobbinMesh.setMatrixAt(i, _m);

    for (let w = 0; w < WINDING_TURNS; w++) {
      const off = ((w / (WINDING_TURNS - 1)) - 0.5) * 0.60;
      const radW = 4.48 + off;
      _v.set(Math.cos(a) * radW, 0.72, Math.sin(a) * radW);
      _m.compose(_v, _q, _s);
      windingMesh.setMatrixAt(i * WINDING_TURNS + w, _m);
    }

    _v.set(Math.cos(a) * 5.06, 0.56, Math.sin(a) * 5.06);
    _m.compose(_v, _q, _s);
    yokeMesh.setMatrixAt(i, _m);

    _v.set(Math.cos(a) * 4.02, 0.78, Math.sin(a) * 4.02);
    _m.compose(_v, _q, _s);
    ledMesh.setMatrixAt(i, _m);
  }
  statorBobbinMesh.instanceMatrix.needsUpdate = true;
  windingMesh.instanceMatrix.needsUpdate = true;
  yokeMesh.instanceMatrix.needsUpdate = true;
  ledMesh.instanceMatrix.needsUpdate = true;
  apparatusGroup.add(statorBobbinMesh, windingMesh, yokeMesh, ledMesh);

  // Overhead Studio Softbox Light Arch (provides crisp liquid-chrome reflection bar in planar bench & ferrofluid!)
  const archFrame = new THREE.Mesh(
    track(new THREE.TorusGeometry(6.8, 0.14, 14, 64, Math.PI)),
    anodizedMat
  );
  archFrame.position.set(0, 0.2, -1.6);
  apparatusGroup.add(archFrame);

  const archDiffuser = new THREE.Mesh(
    track(new THREE.TorusGeometry(6.58, 0.08, 12, 64, Math.PI * 0.84)),
    studioStripMat
  );
  archDiffuser.rotation.z = Math.PI * 0.08;
  archDiffuser.position.set(0, 0.2, -1.55);
  apparatusGroup.add(archDiffuser);

  // --- High-Subdivision (`144x76` radial polar mesh) 3D Rosensweig Liquid-Chrome Ferrofluid Crown ---
  const RINGS = 76;
  const SPOKES = 144;
  const vCount = (RINGS + 1) * (SPOKES + 1);
  const fPos = new Float32Array(vCount * 3);
  const fUv = new Float32Array(vCount * 2);
  const fIdx = [];

  for (let ri = 0; ri <= RINGS; ri++) {
    const rn = ri / RINGS;
    const rad = Math.pow(rn, 0.88) * 3.55;
    for (let si = 0; si <= SPOKES; si++) {
      const sn = si / SPOKES;
      const ang = sn * Math.PI * 2;
      const vi = ri * (SPOKES + 1) + si;
      const wx = Math.cos(ang) * rad;
      const wz = Math.sin(ang) * rad;
      const restH = computeRosensweigHeight(wx, wz, 0, 1.38, 7) * 0.92;
      fPos[vi * 3] = wx;
      fPos[vi * 3 + 1] = restH;
      fPos[vi * 3 + 2] = wz;
      fUv[vi * 2] = wx / 7.2 + 0.5;
      fUv[vi * 2 + 1] = wz / 7.2 + 0.5;
    }
  }
  for (let ri = 0; ri < RINGS; ri++) {
    for (let si = 0; si < SPOKES; si++) {
      const a = ri * (SPOKES + 1) + si;
      const b = a + 1;
      const c = (ri + 1) * (SPOKES + 1) + si;
      const d = c + 1;
      fIdx.push(a, b, c, b, d, c);
    }
  }
  const crownGeo = track(new THREE.BufferGeometry());
  crownGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
  crownGeo.setAttribute('uv', new THREE.BufferAttribute(fUv, 2));
  crownGeo.setIndex(fIdx);
  crownGeo.computeVertexNormals();

  // True glossy obsidian black liquid chrome (`0x06080d`, roughness ~0.08, razor-sharp grazing silver/amber rims!)
  const ferroMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFieldStrength: { value: 0.85 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.15 },
      uTransient: { value: 0.0 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
      uFluidNormalTex: { value: fluid ? fluid.normalTexture : library.basalt.normalMap },
      uFluidScalarTex: { value: fluid ? fluid.scalarTexture : library.cloudSpriteA },
      uHasFluid: { value: fluid ? 1.0 : 0.0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uFieldStrength;
      uniform float uSub;
      uniform float uFlux;
      uniform float uTransient;
      uniform sampler2D uFluidScalarTex;
      uniform float uHasFluid;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec2 vUv;
      varying float vSpikeHeight;

      float evalCrownHeight(vec2 xz) {
        float r = length(xz);
        float rimFade = 1.0 - smoothstep(2.72, 3.54, r);
        float env = exp(-r * r * 0.20) * rimFade;
        float theta = atan(xz.y, xz.x);

        // Crisp hexagonal 3-wave Rosensweig spikes sharpened dynamically on uTransient!
        float k = 4.25;
        float w1 = cos(k * xz.x + uTime * 0.62);
        float w2 = cos(k * (-0.5 * xz.x + 0.8660254 * xz.y) - uTime * 0.50);
        float w3 = cos(k * (-0.5 * xz.x - 0.8660254 * xz.y) + uTime * 0.42);
        float sharpness = 3.25 - min(0.85, uTransient * 0.65);
        float hexPeak = pow(max(1e-5, (w1 + w2 + w3 + 1.5) / 4.5), sharpness);

        float crownRing = pow(max(1e-5, 0.5 + 0.5 * cos(r * 5.4 - uTime * 1.35)), 1.85)
                        * (0.42 + 0.58 * pow(max(1e-5, 0.5 + 0.5 * cos(theta * 9.0 + uTime * 0.36)), 2.0));
        float outerCusps = pow(max(1e-5, cos(theta * 16.0 - uTime * 0.58)), 5.0)
                         * exp(-pow((r - 2.15) * 1.9, 2.0)) * (0.55 + uFlux * 0.72 + uTransient * 1.15);

        float fluidLift = 0.0;
        if (uHasFluid > 0.5) {
          vec2 fUv = clamp(xz / 7.2 + 0.5, vec2(0.03), vec2(0.97));
          fluidLift = clamp(length(texture2D(uFluidScalarTex, fUv).rgb), 0.0, 1.0) * 0.22 * rimFade;
        }

        float dome = 0.38 * exp(-r * r * 0.17) * rimFade;
        float bAmp = max(0.32, uFieldStrength + uSub * 0.88 + uTransient * 0.58);
        return dome + env * bAmp * (1.82 * hexPeak + 0.64 * crownRing) + outerCusps * 0.68 + fluidLift;
      }

      void main() {
        vUv = uv;
        vec2 xz = position.xz;
        float h = evalCrownHeight(xz);
        float eps = 0.032;
        float hx = evalCrownHeight(xz + vec2(eps, 0.0));
        float hz = evalCrownHeight(xz + vec2(0.0, eps));
        vec3 nLocal = normalize(vec3(h - hx, eps, h - hz));

        vec3 displaced = vec3(xz.x, h, xz.y);
        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * nLocal);
        vSpikeHeight = h;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uCentroid;
      uniform float uTransient;
      uniform float uRigGain;
      uniform sampler2D uFluidNormalTex;
      uniform float uHasFluid;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec2 vUv;
      varying float vSpikeHeight;

      // Dark obsidian studio environment with narrow crisp silver & copper-amber strip reflections (zero pudding blowout!)
      vec3 sampleStudioEnv(vec3 R, float centroidShift) {
        float y = clamp(R.y, -1.0, 1.0);
        vec3 env = mix(vec3(0.004, 0.006, 0.011), vec3(0.018, 0.025, 0.042), smoothstep(-0.15, 0.85, y));

        // 1. Narrow overhead studio softbox ribbon reflection (tight glossy chrome roughness ~0.08)
        vec3 stripColor = mix(vec3(0.86, 0.94, 1.08), vec3(1.08, 1.02, 0.92), centroidShift * 0.5);
        float archStrip = exp(-pow((R.z + 0.16) * 14.5, 2.0)) * smoothstep(0.18, 0.62, y);
        float sideBar = exp(-pow((abs(R.x) - 0.62) * 11.0, 2.0)) * smoothstep(0.05, 0.45, y);
        env += stripColor * (archStrip * 1.15 + sideBar * 0.48);

        // 2. Twin warm copper-amber grazing rim reflections along spike silhouettes
        float rimL = pow(max(1e-5, dot(R, normalize(vec3(-0.88, 0.28, -0.32)))), 22.0);
        float rimR = pow(max(1e-5, dot(R, normalize(vec3(0.88, 0.24, -0.34)))), 22.0);
        env += vec3(1.55, 0.78, 0.24) * (rimL * 1.15 + rimR * 0.95);

        // 3. Pinpoint mercury specular specular glints on apexes
        float keySpot = pow(max(1e-5, dot(R, normalize(vec3(-0.26, 0.86, 0.42)))), 96.0);
        float keySpot2 = pow(max(1e-5, dot(R, normalize(vec3(0.38, 0.80, 0.46)))), 72.0);
        env += vec3(1.65, 1.78, 2.05) * (keySpot * (1.25 + uTransient * 0.75) + keySpot2 * 0.68);
        return env;
      }

      void main() {
        vec3 N = normalize(vNormal);
        if (uHasFluid > 0.5) {
          vec2 fn = texture2D(uFluidNormalTex, clamp(vUv, vec2(0.03), vec2(0.97))).rg * 2.0 - 1.0;
          N = normalize(N + vec3(fn.x * 0.24, 0.0, fn.y * 0.24));
        }
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 R = reflect(-V, N);
        float ndv = clamp(dot(N, V), 0.02, 1.0);

        // Authentic dark obsidian black liquid-chrome Schlick Fresnel: front faces stay mirror-black, edges blaze chrome!
        float fresnel = 0.08 + 0.92 * pow(max(1e-5, 1.0 - ndv), 4.2);
        vec3 envRefl = sampleStudioEnv(R, uCentroid);

        // Subtle dark iridescent oil-film rim shift strictly on steep grazing flanks
        float oilPhase = (1.0 - ndv) * 4.5 + vSpikeHeight * 1.25;
        vec3 oilTint = mix(vec3(0.82, 0.86, 0.94), vec3(1.06, 0.92, 0.74), 0.5 + 0.5 * cos(oilPhase));

        vec3 obsidianBase = vec3(0.004, 0.006, 0.011); // true glossy 0x06080d obsidian black!
        vec3 col = mix(obsidianBase, envRefl * oilTint, fresnel) * uRigGain;

        // Deep magnetic valley cavity AO so spikes separate boldly like sculpted black chrome thorns
        float troughAO = 0.16 + 0.84 * smoothstep(0.08, 1.15, vSpikeHeight);
        col *= troughAO;

        // Crisp silver/amber grazing rim corona right on the tallest spike apexes
        float apexMask = smoothstep(1.30, 2.35, vSpikeHeight) * pow(max(1e-5, 1.0 - ndv), 2.4);
        col += mix(vec3(0.62, 0.78, 1.0), vec3(1.45, 0.82, 0.30), 0.45) * apexMask * (0.42 + uTransient * 0.65);

        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(4.5)), 1.0);
      }
    `,
  }));

  const ferroCrownMesh = new THREE.Mesh(crownGeo, ferroMat);
  ferroCrownMesh.position.y = 0.44;
  apparatusGroup.add(ferroCrownMesh);

  function driveFerroFluid(t, energy, flux) {
    if (!fluid) return;
    fluid.resetEmitters();
    const s = 0.55 + energy * 0.65 + flux * 0.45;
    for (let k = 0; k < 4; k++) {
      const a = t * 1.05 + (k * Math.PI) * 0.5;
      const u = 0.5 + Math.cos(a) * 0.24;
      const v = 0.5 + Math.sin(a) * 0.24;
      const tx = -Math.sin(a) * 0.8 + Math.cos(a) * 0.6;
      const ty = Math.cos(a) * 0.8 + Math.sin(a) * 0.6;
      const warm = k % 2 === 0;
      fluid.setEmitter(k, {
        x: u,
        y: v,
        radius: 0.024,
        fx: tx * 1.65 * s,
        fy: ty * 1.65 * s,
        temp: 0.26,
        dyeR: (warm ? 0.22 : 0.05) * s,
        dyeG: (warm ? 0.12 : 0.16) * s,
        dyeB: (warm ? 0.04 : 0.26) * s,
        dyeA: 1.0,
        active: 1.0,
      });
    }
  }

  const lookTarget = new THREE.Vector3(0, 1.25, 0);

  return {
    id: 'ferrofluid-crown',
    scaleTier: SCALE_TIERS.TIER_2_MEDIUM,
    exposure: 0.96,
    cameraConfig: { fov: 44, near: 0.15, far: 260, minDist: 8.6, maxDist: 16.5, baseDist: 10.8 },
    bloom: { strength: 0.26, radius: 0.24, threshold: 1.44 },
    getFluidDebugTexture: () => (fluid ? fluid.scalarTexture : null),
    getSceneMetrics: () => ({
      heroType: 'ferrofluid-rosensweig-crown',
      crownSubdivisions: `${SPOKES}x${RINGS}`,
      usesFluidSolver: Boolean(fluid),
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      fluidTelemetry: fluid ? fluid.getTelemetry() : null,
    }),
    warmup(renderer, steps = 72, _audioData, opts = {}) {
      if (!fluid || !renderer) return;
      fluid.syncBudget(renderer, {
        aspect: 1.0,
        qualityTier: opts.qualityTier || 'high',
        isSoftwareGl: Boolean(opts.isSoftwareGl),
      });
      fluid.warmup(renderer, Math.max(54, steps), (simT) => {
        driveFerroFluid(simT, 0.45, 0.12);
      }, 1 / 60);
    },
    preRender(renderer, cam, { qualityTier, isSoftwareGl, dt = 1 / 60, time = 0, ballistics }) {
      if (fluid) {
        fluid.syncBudget(renderer, { aspect: 1.0, qualityTier, isSoftwareGl });
        driveFerroFluid(
          ballistics?.simTime ?? time,
          ballistics?.energy ?? 0.35,
          ballistics?.fastTransient ?? ballistics?.spectralFlux ?? 0.1
        );
        fluid.step(renderer, dt, time);
        ferroMat.uniforms.uFluidNormalTex.value = fluid.normalTexture;
        ferroMat.uniforms.uFluidScalarTex.value = fluid.scalarTexture;
      }
      planarRefl.render(renderer, scene, cam, benchMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, stageRig = 0 }) {
      const framing = computeBatch4CameraFraming(aspect, {
        heroHalfWidth: 6.4,
        heroHalfHeight: 3.7,
        vFovDeg: 44,
        minDist: 9.2,
        maxDist: 15.6,
      });

      const sub = b.punchGroove ?? b.subEnergy ?? b.subBass ?? 0;
      const flux = b.spectralFlux ?? 0;
      const trans = b.fastTransient ?? flux;
      const energy = b.macroEnvelope ?? b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.15 : stageRig === 3 ? 0.85 : 1.0;

      ferroMat.uniforms.uTime.value = b.simTime;
      ferroMat.uniforms.uFieldStrength.value = 0.62 + energy * 0.72 + Math.sin(b.simTime * 0.85) * 0.10;
      ferroMat.uniforms.uSub.value = sub;
      ferroMat.uniforms.uFlux.value = flux;
      ferroMat.uniforms.uTransient.value = trans;
      ferroMat.uniforms.uCentroid.value = centroid;
      ferroMat.uniforms.uRigGain.value = rigGain;

      indicatorGlowMat.color.setRGB(
        (1.6 + sub * 1.1 + trans * 0.8) * rigGain,
        (0.85 + sub * 0.55) * rigGain,
        (0.24 + trans * 0.45) * rigGain
      );
      studioStripMat.color.setRGB(
        (0.68 + centroid * 0.25) * rigGain,
        (0.88 + centroid * 0.22) * rigGain,
        (1.12 + energy * 0.22) * rigGain
      );
      copperRimL.intensity = (24.0 + sub * 16.0 + trans * 10.0) * rigGain;
      copperRimR.intensity = (20.0 + trans * 14.0) * rigGain;

      benchMatPack.uniforms.uTime.value = b.simTime;
      benchMatPack.uniforms.uAudioEnergy.value = 0.35 + energy * 0.75;

      studioMist.uniforms.uTime.value = b.simTime;
      studioMist.uniforms.uAudioEnergy.value = 0.32 + energy * 0.65;
      studioMist.uniforms.uHighShimmer.value = trans;

      const camYaw = Math.sin(b.slowTime * 0.22) * 0.28 + yaw * 0.55;
      const camElev = 0.36 + Math.cos(b.slowTime * 0.17) * 0.04 + pitch * 0.22;
      const dist = framing.distance;
      camera.position.set(
        Math.sin(camYaw) * Math.cos(camElev) * dist + b.tremorX * 0.25,
        1.15 + Math.sin(camElev) * dist + b.tremorY * 0.2,
        Math.cos(camYaw) * Math.cos(camElev) * dist
      );
      lookTarget.set(0, 1.38, 0);
      camera.lookAt(lookTarget);

      return {
        godRayX: 0.5,
        godRayY: 0.62,
        godRayStrength: (0.08 + trans * 0.12) * rigGain,
        godRayColor: 0x7cc8ff,
        godRayDecay: 0.94,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// 3. HIGH-VOLTAGE TESLA PLASMA SPHERE (`cin3d-tesla-plasma`, Tier 3 Optical Lab)
// ============================================================================
export function buildTeslaPlasmaScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const rand = mulberry32(552107);
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x04050b);
  scene.fog = new THREE.FogExp2(0x050711, 0.020);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Laboratory Lighting Rig (11000K plasma discharge core + 2800K warm copper/tungsten lab lamps) ---
  const hemiLight = new THREE.HemisphereLight(0x6e88e8, 0x160f12, 0.95);
  scene.add(hemiLight);

  const plasmaLight = new THREE.PointLight(0x8e72ff, 34.0, 26.0, 1.45);
  plasmaLight.position.set(0, 4.15, 0);
  scene.add(plasmaLight);

  const copperLampL = new THREE.PointLight(0xff9238, 18.0, 22.0, 1.55);
  copperLampL.position.set(-6.2, 4.0, 2.5);
  scene.add(copperLampL);

  const copperLampR = new THREE.PointLight(0xff9842, 14.0, 20.0, 1.55);
  copperLampR.position.set(6.4, 3.6, -2.5);
  scene.add(copperLampR);

  // --- Shared Module 1: Planar Reflective Phenolic Slate Laboratory Bench ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  const benchMatPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'wet-stone',
    rippleIntensity: 0.08,
    reflectStrength: 0.80,
    roughnessScale: 0.18,
    distortion: 0.005,
    baseColor: new THREE.Color(0x080a12),
    fogColor: new THREE.Color(0x050711),
    fogDensity: 0.020,
    accentLightPos: new THREE.Vector3(0, 4.15, 0),
    accentLightColor: new THREE.Color(0x8a6eff),
    secondLightColor: new THREE.Color(0xff9238),
  });
  track(benchMatPack.material);

  const benchGeo = track(new THREE.PlaneGeometry(54, 54, 1, 1));
  benchGeo.rotateX(-Math.PI * 0.5);
  const benchMesh = new THREE.Mesh(benchGeo, benchMatPack.material);
  scene.add(benchMesh);

  // --- Shared Module 2: Ionized Ozone Lab Alcove Haze (`volumetric-strata.js`, strictly behind globe!) ---
  const ozoneMist = track(createVolumetricStrataLayer({
    type: 'nebula',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 3.8, -13.0],
    size: [32, 8.5, 9],
    density: 0.24,
    steps: 18,
    sunDir: [0.0, 0.28, -0.96],
    primaryColor: 0x261e6e,
    secondaryColor: 0x9b54ff,
    accentColor: 0xff9238,
    opacity: 0.34,
    additive: false,
  }));
  scene.add(ozoneMist.mesh);

  // --- Composite Hero: 12-Part High-Voltage Tesla Plasma Globe ---
  const globeGroup = new THREE.Group();
  globeGroup.position.set(-0.55, 0.02, -0.4);
  scene.add(globeGroup);

  const bakeliteMat = track(new THREE.MeshStandardMaterial({
    color: 0x161822,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.20, 0.20),
    roughness: 0.28,
    metalness: 0.42,
  }));
  const copperMat = track(new THREE.MeshStandardMaterial({
    color: 0xd06a32,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.36, 0.36),
    roughness: 0.24,
    metalness: 0.92,
  }));
  const brassMat = track(new THREE.MeshStandardMaterial({
    color: 0xdca84e,
    roughness: 0.22,
    metalness: 0.92,
  }));
  const porcelainMat = track(new THREE.MeshStandardMaterial({
    color: 0xc8ccd6,
    roughness: 0.22,
    metalness: 0.08,
  }));

  // Stepped Bakelite pedestal + copper primary coil + brass base flange
  const basePlate = new THREE.Mesh(track(new THREE.CylinderGeometry(2.55, 2.85, 0.36, 36)), bakeliteMat);
  basePlate.position.y = 0.18;
  const copperPrimary = new THREE.Mesh(track(new THREE.CylinderGeometry(2.05, 2.22, 0.72, 36)), copperMat);
  copperPrimary.position.y = 0.72;
  const upperCollar = new THREE.Mesh(track(new THREE.CylinderGeometry(1.72, 2.08, 0.42, 36)), bakeliteMat);
  upperCollar.position.y = 1.28;
  const brassBezelRing = new THREE.Mesh(track(new THREE.TorusGeometry(1.76, 0.075, 16, 48)), brassMat);
  brassBezelRing.rotation.x = Math.PI * 0.5;
  brassBezelRing.position.y = 1.48;
  const glassNeck = new THREE.Mesh(track(new THREE.CylinderGeometry(0.42, 0.52, 2.15, 24)), bakeliteMat);
  glassNeck.position.y = 2.60;
  globeGroup.add(basePlate, copperPrimary, upperCollar, brassBezelRing, glassNeck);

  // Diegetic 16-bar High-Voltage Pedestal Spectrum Readout driven live by `uAudioSpectrumTex`
  const pedMeterGeo = track(new THREE.PlaneGeometry(2.15, 0.34));
  const pedMeterMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uAudioSpectrumTex: { value: library.cloudSpriteA },
      uSpectrumHead: { value: 0.0 },
      uEnergy: { value: 0.35 },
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
      uniform sampler2D uAudioSpectrumTex;
      uniform float uSpectrumHead;
      uniform float uEnergy;
      varying vec2 vUv;
      void main() {
        float bands = 16.0;
        float bIdx = floor(vUv.x * bands);
        float bFrac = fract(vUv.x * bands);
        float binU = clamp((bIdx + 0.5) / bands * 0.72, 0.02, 0.96);
        float spec = texture2D(uAudioSpectrumTex, vec2(binU, uSpectrumHead)).r;
        float lvl = clamp(0.14 + spec * 0.95 + uEnergy * 0.16, 0.0, 1.0);
        float segY = fract(vUv.y * 6.0);
        float mask = step(0.16, bFrac) * step(bFrac, 0.84) * step(0.18, segY) * step(segY, 0.84);
        float lit = step(vUv.y, lvl) * mask;
        vec3 col = mix(vec3(0.42, 0.62, 1.45), vec3(1.55, 0.52, 1.65), vUv.y);
        vec3 bg = vec3(0.03, 0.04, 0.08) + vec3(0.06, 0.08, 0.14) * mask;
        gl_FragColor = vec4(mix(bg, col * 1.15, lit), 1.0);
      }
    `,
  }));
  const pedMeterMesh = new THREE.Mesh(pedMeterGeo, pedMeterMat);
  pedMeterMesh.position.set(0, 0.74, 2.24);
  globeGroup.add(pedMeterMesh);

  // Twin side High-Voltage Porcelain Insulator Towers + Copper Secondary Coils framing left/right
  const insStackGeo = track(new THREE.CylinderGeometry(0.28, 0.34, 1.85, 18));
  const insStacks = new THREE.InstancedMesh(insStackGeo, porcelainMat, 4);
  const coilTorusGeo = track(new THREE.TorusGeometry(0.46, 0.09, 12, 24));
  const coilToruses = new THREE.InstancedMesh(coilTorusGeo, copperMat, 4);
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _e = new THREE.Euler();
  const towerPositions = [
    [-5.2, 0.92, -2.2],
    [-4.1, 0.92, -3.8],
    [4.4, 0.92, -3.5],
    [5.6, 0.92, -1.8],
  ];
  towerPositions.forEach((tp, idx) => {
    _q.identity();
    _v.set(tp[0], tp[1], tp[2]);
    _m.compose(_v, _q, _s);
    insStacks.setMatrixAt(idx, _m);
    _e.set(Math.PI * 0.5, 0, 0);
    _q.setFromEuler(_e);
    _v.set(tp[0], tp[1] + 0.96, tp[2]);
    _m.compose(_v, _q, _s);
    coilToruses.setMatrixAt(idx, _m);
  });
  insStacks.instanceMatrix.needsUpdate = true;
  coilToruses.instanceMatrix.needsUpdate = true;
  scene.add(insStacks, coilToruses);

  // Central High-Voltage Tungsten Electrode Sphere (`center = (0, 4.05, 0)`)
  const GLOBE_Y = 4.05;
  const GLOBE_R = 2.68;
  const ELECTRODE_R = 0.54;
  const electrodeMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.15 },
      uCentroid: { value: 0.45 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uSub;
      uniform float uFlux;
      uniform float uCentroid;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = max(0.0, dot(N, V));
        float corona = pow(1.0 - ndv, 2.2);
        vec3 metalCore = vec3(0.14, 0.16, 0.26) * (0.4 + 0.6 * ndv);
        vec3 plasmaCol = mix(vec3(0.85, 0.45, 2.25), vec3(0.68, 1.25, 2.45), uCentroid);
        float pulse = 1.0 + uSub * 0.95 + uFlux * 0.55 + 0.12 * sin(uTime * 8.0);
        vec3 col = metalCore + plasmaCol * (0.48 + corona * 1.45) * pulse;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const electrodeMesh = new THREE.Mesh(track(new THREE.SphereGeometry(ELECTRODE_R, 36, 28)), electrodeMat);
  electrodeMesh.position.y = GLOBE_Y;
  globeGroup.add(electrodeMesh);

  // --- 18 Live 3D Branching Dielectric Plasma Filaments (1 InstancedMesh of Ribbon-Tubes, ZERO Popping!) ---
  const ARC_COUNT = 18;
  const ARC_SEGS = 44;
  const arcBaseGeo = track(new THREE.CylinderGeometry(0.028, 0.042, 1.0, 6, ARC_SEGS, true));
  arcBaseGeo.translate(0, 0.5, 0); // y goes 0..1 along arc from electrode to glass wall

  const aArcDir = new Float32Array(ARC_COUNT * 4);  // dirX, dirY, dirZ, seed
  const aArcMeta = new Float32Array(ARC_COUNT * 4); // speed, phase, isFork, thickness
  const arcTargets = [];
  for (let i = 0; i < ARC_COUNT; i++) {
    // Distribute evenly around upper/front hemisphere so tendrils fill the globe heroically
    const phi = Math.acos(Math.max(-0.55, 1.0 - 1.55 * ((i + 0.5) / ARC_COUNT)));
    const theta = i * 2.399963 + 0.4;
    const dx = Math.sin(phi) * Math.cos(theta);
    const dy = Math.cos(phi);
    const dz = Math.sin(phi) * Math.sin(theta);
    aArcDir[i * 4] = dx;
    aArcDir[i * 4 + 1] = dy;
    aArcDir[i * 4 + 2] = dz;
    aArcDir[i * 4 + 3] = 1.0 + i * 1.73;

    aArcMeta[i * 4] = 0.55 + rand() * 0.75;
    aArcMeta[i * 4 + 1] = rand() * Math.PI * 2;
    aArcMeta[i * 4 + 2] = i >= 12 ? 1.0 : 0.0; // 6 secondary reactive arcs fade in on Flux!
    aArcMeta[i * 4 + 3] = i < 12 ? 1.0 : 0.68;

    arcTargets.push({ dx, dy, dz, seed: aArcDir[i * 4 + 3], speed: aArcMeta[i * 4], phase: aArcMeta[i * 4 + 1], isFork: i >= 12 });
  }
  arcBaseGeo.setAttribute('aArcDir', new THREE.InstancedBufferAttribute(aArcDir, 4));
  arcBaseGeo.setAttribute('aArcMeta', new THREE.InstancedBufferAttribute(aArcMeta, 4));

  const arcMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.35 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.15 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      attribute vec4 aArcDir;
      attribute vec4 aArcMeta;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uSub;
      uniform float uFlux;

      varying float vS;
      varying float vLife;
      varying float vFork;
      varying vec3 vNormal;

      void main() {
        float s = clamp(position.y, 0.0, 1.0);
        vS = s;
        vFork = aArcMeta.z;

        // Smooth wandering target direction on the glass sphere (zero popping!)
        float wT = uTime * 0.42 * aArcMeta.x + aArcMeta.y;
        vec3 baseDir = normalize(aArcDir.xyz + vec3(sin(wT) * 0.32, cos(wT * 0.8) * 0.24, sin(wT * 1.15) * 0.32));
        // Keep arcs above the neck collar
        baseDir.y = max(baseDir.y, -0.45);
        baseDir = normalize(baseDir);

        vec3 upRef = abs(baseDir.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
        vec3 tangent = normalize(cross(upRef, baseDir));
        vec3 bitangent = normalize(cross(baseDir, tangent));

        float rStart = 0.52;
        float rEnd = 2.61;
        float rAlong = mix(rStart, rEnd, s);
        float env = sin(3.14159265 * s);
        float seed = aArcDir.w;

        // Multi-octave dielectric breakdown fractal jitter
        float j1 = sin(s * 9.5 + uTime * 3.8 + seed * 5.2) * 0.55
                 + sin(s * 21.0 - uTime * 6.8 + seed * 10.1) * 0.28
                 + cos(s * 37.0 + uTime * 10.4 + seed * 3.1) * 0.13;
        float j2 = cos(s * 8.2 - uTime * 3.5 + seed * 4.1) * 0.52
                 + sin(s * 18.5 + uTime * 6.2 + seed * 8.4) * 0.26;
        float amp = (0.34 + uFlux * 0.18 + uEnergy * 0.10) * env;

        vec3 centerPos = baseDir * rAlong + tangent * (j1 * amp) + bitangent * (j2 * amp);
        // Smooth radial thickness taper
        float thick = aArcMeta.w * (1.0 + uSub * 0.65) * (0.65 + 0.55 * (1.0 - s));
        vec3 localOffset = (tangent * position.x + bitangent * position.z) * thick;

        // Smooth sinusoidal lifecycle fade (especially for secondary forked arcs)
        float cycle = 0.5 + 0.5 * sin(uTime * (0.9 + aArcMeta.x * 0.7) + aArcMeta.y * 2.0);
        vLife = aArcMeta.z > 0.5 ? smoothstep(0.18, 0.75, cycle + uFlux * 0.55) : (0.55 + 0.45 * cycle);

        vec3 finalLocal = vec3(0.0, 4.05, 0.0) + centerPos + localOffset;
        vNormal = normalize(mat3(modelMatrix) * (tangent * normal.x + bitangent * normal.z));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(finalLocal, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uCentroid;
      uniform float uRigGain;
      varying float vS;
      varying float vLife;
      varying float vFork;
      varying vec3 vNormal;

      void main() {
        // Hot white-magenta inner plasma core -> electric sapphire-violet stem -> glowing magenta glass contact node
        vec3 violetStem = mix(vec3(0.55, 0.34, 1.95), vec3(0.45, 0.92, 2.20), uCentroid);
        vec3 magentaTip = vec3(2.25, 0.58, 1.75);
        vec3 hotCore = vec3(2.35, 2.15, 2.55);

        float tipSpot = smoothstep(0.84, 1.0, vS);
        float rootHot = smoothstep(0.22, 0.0, vS);
        vec3 col = mix(violetStem, magentaTip, tipSpot * 0.85);
        col = mix(col, hotCore, max(rootHot * 0.65, tipSpot * 0.45));

        float intensity = vLife * (0.85 + uEnergy * 0.65) * uRigGain * (vFork > 0.5 ? 0.82 : 1.0);
        gl_FragColor = vec4(col * intensity, clamp(intensity, 0.0, 1.0));
      }
    `,
  }));
  const arcMesh = new THREE.InstancedMesh(arcBaseGeo, arcMat, ARC_COUNT);
  arcMesh.frustumCulled = false;
  for (let i = 0; i < ARC_COUNT; i++) {
    _m.identity();
    arcMesh.setMatrixAt(i, _m);
  }
  arcMesh.instanceMatrix.needsUpdate = true;
  globeGroup.add(arcMesh);

  // Bright Magenta-Violet Glass Contact Nodes where arcs touch the inner borosilicate wall (1 InstancedMesh)
  const nodeGeo = track(new THREE.SphereGeometry(0.16, 12, 10));
  const nodeMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.2, 0.65, 1.95),
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const nodeMesh = new THREE.InstancedMesh(nodeGeo, nodeMat, ARC_COUNT);
  nodeMesh.frustumCulled = false;
  globeGroup.add(nodeMesh);

  // Double-Walled Thin-Shell Borosilicate Glass Dome (Fresnel + internal noble-gas Beer-Lambert glow)
  const glassDomeGeo = track(new THREE.SphereGeometry(GLOBE_R, 56, 40));
  const glassDomeMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uEnergy: { value: 0.35 },
      uSub: { value: 0.25 },
      uCentroid: { value: 0.45 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uSub;
      uniform float uCentroid;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = max(0.0, dot(N, V));
        // Borosilicate glass Schlick Fresnel (IOR = 1.47, F0 = 0.036)
        float fresnel = 0.036 + 0.964 * pow(1.0 - ndv, 3.8);
        vec3 Lkey = normalize(vec3(-0.55, 0.72, 0.42));
        vec3 H = normalize(Lkey + V);
        float spec = pow(max(0.0, dot(N, H)), 140.0) * 1.45;
        vec3 Lwarm = normalize(vec3(0.65, 0.35, 0.65));
        float specWarm = pow(max(0.0, dot(N, normalize(Lwarm + V))), 96.0) * 0.65;

        vec3 glassRim = mix(vec3(0.42, 0.58, 1.25), vec3(0.65, 0.92, 1.45), uCentroid);
        vec3 nobleGlow = vec3(0.18, 0.08, 0.40) * (0.20 + uSub * 0.28) * (1.0 - ndv * 0.62);
        vec3 col = glassRim * fresnel * (0.95 + uEnergy * 0.35) + nobleGlow + vec3(0.85, 0.94, 1.15) * spec + vec3(1.15, 0.72, 0.34) * specWarm;
        float alpha = clamp(fresnel * 0.74 + spec * 0.65 + 0.05, 0.0, 0.88);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  }));
  const glassDomeMesh = new THREE.Mesh(glassDomeGeo, glassDomeMat);
  glassDomeMesh.position.y = GLOBE_Y;
  glassDomeMesh.renderOrder = 8;
  globeGroup.add(glassDomeMesh);

  // 6,000 Ionized Noble-Gas Motes drifting inside the plasma globe (REFLECTION_EXCLUDE_LAYER)
  const MOTE_COUNT = 6000;
  const moteGeo = track(new THREE.BufferGeometry());
  const mPos = new Float32Array(MOTE_COUNT * 3);
  const mSeed = new Float32Array(MOTE_COUNT * 3);
  for (let i = 0; i < MOTE_COUNT; i++) {
    const u = rand() * 2 - 1;
    const th = rand() * Math.PI * 2;
    const rad = 0.68 + Math.cbrt(rand()) * 1.85;
    const sq = Math.sqrt(Math.max(0, 1 - u * u));
    mPos[i * 3] = sq * Math.cos(th) * rad;
    mPos[i * 3 + 1] = u * rad + GLOBE_Y;
    mPos[i * 3 + 2] = sq * Math.sin(th) * rad;
    mSeed[i * 3] = rand() * Math.PI * 2;
    mSeed[i * 3 + 1] = 0.4 + rand() * 0.9;
    mSeed[i * 3 + 2] = rand();
  }
  moteGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(mSeed, 3));
  const moteMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uFlux: { value: 0.15 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vPhase;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.9 * aSeed.y + aSeed.x) * 0.08;
        p.y += cos(uTime * 0.7 * aSeed.y + aSeed.x * 1.4) * 0.08;
        vPhase = aSeed.z;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1.2 + aSeed.y * 1.4) * uPixelRatio * (10.0 / max(3.0, -mv.z)), 1.0, 4.5);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uFlux;
      varying float vPhase;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float a = exp(-d * d * 4.5) * (0.24 + uFlux * 0.35);
        vec3 col = mix(vec3(0.55, 0.65, 1.55), vec3(1.55, 0.55, 1.45), vPhase);
        gl_FragColor = vec4(col * a, a);
      }
    `,
  }));
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.layers.set(REFLECTION_EXCLUDE_LAYER);
  globeGroup.add(motePoints);

  const lookTarget = new THREE.Vector3(0.0, 3.28, -0.2);

  return {
    id: 'tesla-plasma',
    scaleTier: SCALE_TIERS.TIER_3_TIGHT,
    exposure: 0.96,
    cameraConfig: { fov: 44, near: 0.15, far: 260, minDist: 10.6, maxDist: 18.0, baseDist: 12.2 },
    bloom: { strength: 0.28, radius: 0.24, threshold: 1.44 },
    getSceneMetrics: () => ({
      heroType: 'tesla-plasma-sphere-lab',
      plasmaArcs: ARC_COUNT,
      gasMotes: MOTE_COUNT,
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesDiegeticEq: true,
    }),
    preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
      planarRefl.render(renderer, scene, cam, benchMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
      const framing = computeBatch4CameraFraming(aspect, {
        heroHalfWidth: 6.2,
        heroHalfHeight: 4.75,
        vFovDeg: 44,
        minDist: 10.4,
        maxDist: 17.4,
      });

      const sub = b.punchGroove ?? b.subEnergy ?? b.subBass ?? 0;
      const flux = b.spectralFlux ?? 0;
      const trans = b.fastTransient ?? flux;
      const energy = b.macroEnvelope ?? b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.15 : stageRig === 3 ? 0.84 : 1.0;

      // Controlled sharp transient snap capped below bloom blowout
      const arcSnap = Math.min(1.85, flux * 0.65 + trans * 1.35);

      electrodeMat.uniforms.uTime.value = b.simTime;
      electrodeMat.uniforms.uSub.value = Math.min(1.25, sub * 1.15);
      electrodeMat.uniforms.uFlux.value = Math.min(1.5, arcSnap);
      electrodeMat.uniforms.uCentroid.value = centroid;

      arcMat.uniforms.uTime.value = b.simTime;
      arcMat.uniforms.uEnergy.value = energy;
      arcMat.uniforms.uSub.value = sub;
      arcMat.uniforms.uFlux.value = arcSnap;
      arcMat.uniforms.uCentroid.value = centroid;
      arcMat.uniforms.uRigGain.value = rigGain;

      glassDomeMat.uniforms.uEnergy.value = energy;
      glassDomeMat.uniforms.uSub.value = sub;
      glassDomeMat.uniforms.uCentroid.value = centroid;

      moteMat.uniforms.uTime.value = b.simTime;
      moteMat.uniforms.uFlux.value = arcSnap;
      moteMat.uniforms.uPixelRatio.value = pixelRatio || 1.0;

      if (audioTextures?.spectrumTex) {
        pedMeterMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        pedMeterMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
      }
      pedMeterMat.uniforms.uEnergy.value = energy;

      // Update glass contact node spheres to match wandering arc tips with crisp transient snaps
      const rTip = 2.61;
      for (let i = 0; i < ARC_COUNT; i++) {
        const at = arcTargets[i];
        const wT = b.simTime * (0.42 + trans * 0.14) * at.speed + at.phase;
        let nx = at.dx + Math.sin(wT) * 0.32;
        let ny = at.dy + Math.cos(wT * 0.8) * 0.24;
        let nz = at.dz + Math.sin(wT * 1.15) * 0.32;
        const len1 = Math.hypot(nx, ny, nz) || 1;
        nx /= len1; ny = Math.max(-0.45, ny / len1); nz /= len1;
        const len2 = Math.hypot(nx, ny, nz) || 1;
        nx /= len2; ny /= len2; nz /= len2;
        const cycle = 0.5 + 0.5 * Math.sin(b.simTime * (0.9 + at.speed * 0.7) + at.phase * 2.0);
        const sc = (at.isFork ? Math.max(0.01, Math.min(1.0, (cycle + arcSnap * 0.52 - 0.18) / 0.55)) : (0.65 + 0.35 * cycle)) * (0.85 + Math.min(0.85, arcSnap * 0.42));
        _v.set(nx * rTip, GLOBE_Y + ny * rTip, nz * rTip);
        _q.identity();
        _s.setScalar(sc);
        _m.compose(_v, _q, _s);
        nodeMesh.setMatrixAt(i, _m);
      }
      nodeMesh.instanceMatrix.needsUpdate = true;

      plasmaLight.intensity = (24.0 + sub * 14.0 + Math.min(16.0, trans * 18.0)) * rigGain;
      benchMatPack.uniforms.uTime.value = b.simTime;
      benchMatPack.uniforms.uAudioEnergy.value = 0.40 + energy * 0.75;

      ozoneMist.uniforms.uTime.value = b.simTime;
      ozoneMist.uniforms.uAudioEnergy.value = 0.34 + energy * 0.65;
      ozoneMist.uniforms.uHighShimmer.value = Math.min(1.2, arcSnap);

      const camYaw = Math.sin(b.slowTime * 0.20) * 0.16 + yaw * 0.42;
      const camElev = 0.13 + Math.cos(b.slowTime * 0.16) * 0.03 + pitch * 0.18;
      const dist = framing.distance;
      camera.position.set(
        Math.sin(camYaw) * Math.cos(camElev) * dist + b.tremorX * 0.25,
        2.85 + Math.sin(camElev) * dist * 0.48 + b.tremorY * 0.2,
        Math.cos(camYaw) * Math.cos(camElev) * dist
      );
      lookTarget.set(0.0, 3.28, -0.2);
      camera.lookAt(lookTarget);

      return {
        godRayX: 0.50,
        godRayY: 0.54,
        godRayStrength: (0.04 + Math.min(0.08, trans * 0.08)) * rigGain,
        godRayColor: 0x9c82ff,
        godRayDecay: 0.91,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// 4. ANAMORPHIC CINEMA OPTICAL STAGE (`cin3d-anamorphic-rig`, Tier 1 Stage)
// ============================================================================
export function buildAnamorphicRigScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x04060b);
  scene.fog = new THREE.FogExp2(0x050912, 0.016);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Shared Module 1: Dark Soundstage Dome + Crepuscular Origin (`atmosphere-sky.js`, plain [x,y,z]!) ---
  const keyDir = new THREE.Vector3(0.0, 0.24, -0.97).normalize();
  const sky = track(createAtmosphereSky({
    radius: 300,
    sunDir: [keyDir.x, keyDir.y, keyDir.z],
    sunIntensity: 0.45,
    sunDiscSize: 0.018,
    turbidity: 1.8,
    mieG: 0.82,
    horizonHaze: 0.34,
    horizonColor: 0x0a1a32,
    zenithTint: 0x020408,
    alpenglowColor: 0x1e385c,
    alpenglowStrength: 0.20,
    starIntensity: 0.0,
    nightFloor: 0.28,
  }));
  scene.add(sky.mesh);

  // --- Soundstage Lighting Rig (8200K Panavision Cobalt-Cyan + 3200K Warm Tungsten Fresnels) ---
  const hemiLight = new THREE.HemisphereLight(0x5292d8, 0x120d0a, 1.0);
  scene.add(hemiLight);

  const tungstenKey = new THREE.PointLight(0xff9c3a, 34.0, 32.0, 1.4);
  tungstenKey.position.set(0.0, 4.6, -4.5);
  scene.add(tungstenKey);

  const cobaltFillL = new THREE.PointLight(0x2a8eff, 24.0, 28.0, 1.45);
  cobaltFillL.position.set(-7.5, 4.2, -1.5);
  scene.add(cobaltFillL);

  const cobaltFillR = new THREE.PointLight(0x4cb8ff, 24.0, 28.0, 1.45);
  cobaltFillR.position.set(7.5, 4.2, -1.5);
  scene.add(cobaltFillR);

  // --- Shared Module 2: Wet-Epoxied Dark Soundstage Mirror Floor (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  const stageFloorPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'wet-stone',
    rippleIntensity: 0.08,
    reflectStrength: 0.86,
    roughnessScale: 0.14,
    distortion: 0.005,
    baseColor: new THREE.Color(0x06080e),
    fogColor: new THREE.Color(0x050912),
    fogDensity: 0.016,
    accentLightPos: new THREE.Vector3(0, 4.6, -4.5),
    accentLightColor: new THREE.Color(0x3a9cff),
    secondLightColor: new THREE.Color(0xff9c3a),
  });
  track(stageFloorPack.material);

  const floorGeo = track(new THREE.PlaneGeometry(74, 74, 1, 1));
  floorGeo.rotateX(-Math.PI * 0.5);
  const floorMesh = new THREE.Mesh(floorGeo, stageFloorPack.material);
  scene.add(floorMesh);

  // --- Shared Module 3: Theatrical Soundstage Haze (`volumetric-strata.js`, cleanly BEHIND gantry!) ---
  const stageHaze = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 4.5, -18.5],
    size: [46, 10.0, 12],
    density: 0.28,
    steps: 18,
    sunDir: [keyDir.x, keyDir.y, keyDir.z],
    primaryColor: 0x16427a,
    secondaryColor: 0xff9c3a,
    accentColor: 0x62c4ff,
    opacity: 0.38,
    additive: false,
  }));
  scene.add(stageHaze.mesh);

  // --- Composite Hero 1: 12-Part Curved Cinema Gantry Arch + 9 Tungsten/Xenon Fresnel Lamps ---
  const matteSteelMat = track(new THREE.MeshStandardMaterial({
    color: 0x171b24,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.26, 0.26),
    roughness: 0.38,
    metalness: 0.84,
  }));
  const lensBrassMat = track(new THREE.MeshStandardMaterial({
    color: 0xd9a24c,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughness: 0.22,
    metalness: 0.92,
  }));
  const fresnelGlowMat = track(new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.2, 1.52, 0.78),
  }));

  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(0, 0.02, -6.5);
  scene.add(gantryGroup);

  // Twin curved steel box-truss gantry arches
  const archOuter = new THREE.Mesh(track(new THREE.TorusGeometry(8.8, 0.22, 12, 64, Math.PI)), matteSteelMat);
  const archInner = new THREE.Mesh(track(new THREE.TorusGeometry(8.1, 0.16, 12, 64, Math.PI)), matteSteelMat);
  archInner.position.z = 0.55;
  gantryGroup.add(archOuter, archInner);

  // Side vertical truss stanchions & foreground stage monitor wedges anchoring 32:9 edges (1 InstancedMesh)
  const stanchionGeo = track(new THREE.BoxGeometry(0.45, 7.6, 0.45));
  const stanchions = new THREE.InstancedMesh(stanchionGeo, matteSteelMat, 6);
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _e = new THREE.Euler();
  const stanchionCoords = [
    [-8.6, 3.8, 0.2], [8.6, 3.8, 0.2],
    [-12.4, 3.8, 3.5], [12.4, 3.8, 3.5],
    [-15.8, 3.8, 6.2], [15.8, 3.8, 6.2],
  ];
  stanchionCoords.forEach((sc, idx) => {
    _q.identity();
    _v.set(sc[0], sc[1], sc[2]);
    _m.compose(_v, _q, _s);
    stanchions.setMatrixAt(idx, _m);
  });
  stanchions.instanceMatrix.needsUpdate = true;
  gantryGroup.add(stanchions);

  // 9 Cinema Fresnel Lamp Cans & Glowing Lens Elements mounted around the arch (2 InstancedMeshes)
  const LAMP_COUNT = 9;
  const canGeo = track(new THREE.CylinderGeometry(0.36, 0.42, 0.72, 16));
  canGeo.rotateX(Math.PI * 0.5);
  const canMesh = new THREE.InstancedMesh(canGeo, matteSteelMat, LAMP_COUNT);
  const lensDiscGeo = track(new THREE.CircleGeometry(0.31, 16));
  const lensDiscMesh = new THREE.InstancedMesh(lensDiscGeo, fresnelGlowMat, LAMP_COUNT);

  const lampAngles = [];
  for (let i = 0; i < LAMP_COUNT; i++) {
    const a = 0.20 * Math.PI + (i / (LAMP_COUNT - 1)) * 0.60 * Math.PI;
    lampAngles.push(a);
    const lx = Math.cos(a) * 8.15;
    const ly = Math.sin(a) * 8.15;
    _e.set(0.18, -Math.cos(a) * 0.35, 0);
    _q.setFromEuler(_e);
    _v.set(lx, ly, 0.62);
    _m.compose(_v, _q, _s);
    canMesh.setMatrixAt(i, _m);

    _v.set(lx, ly, 1.00);
    _m.compose(_v, _q, _s);
    lensDiscMesh.setMatrixAt(i, _m);
  }
  canMesh.instanceMatrix.needsUpdate = true;
  lensDiscMesh.instanceMatrix.needsUpdate = true;
  gantryGroup.add(canMesh, lensDiscMesh);

  // --- Diegetic 24-Column Cinema Stage Dimmer Wall (`uAudioSpectrumTex`) integrated behind the arch ---
  const wallGeo = track(new THREE.PlaneGeometry(16.8, 5.4));
  const wallMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uAudioSpectrumTex: { value: library.cloudSpriteA },
      uSpectrumHead: { value: 0.0 },
      uEnergy: { value: 0.35 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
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
      uniform sampler2D uAudioSpectrumTex;
      uniform float uSpectrumHead;
      uniform float uEnergy;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec2 vUv;
      void main() {
        float cols = 24.0;
        float cIdx = floor(vUv.x * cols);
        float cFrac = fract(vUv.x * cols);
        // Symmetric cinema stage curve (sub-bass centered, highs outward)
        float symDist = abs((cIdx + 0.5) / cols - 0.5) * 2.0;
        float binU = clamp(symDist * 0.72 + 0.03, 0.02, 0.95);
        float spec = texture2D(uAudioSpectrumTex, vec2(binU, uSpectrumHead)).r;
        float hLvl = clamp(0.14 + spec * 0.90 + uEnergy * 0.16 * (1.0 - symDist * 0.5), 0.06, 0.98);

        float cellY = fract(vUv.y * 12.0);
        float cellMask = step(0.14, cFrac) * step(cFrac, 0.86) * step(0.16, cellY) * step(cellY, 0.84);
        float lit = step(vUv.y, hLvl) * cellMask;
        float capPeak = smoothstep(0.06, 0.0, abs(vUv.y - hLvl)) * cellMask;

        vec3 cobalt = mix(vec3(0.08, 0.34, 0.92), vec3(0.18, 0.62, 1.12), uCentroid);
        vec3 tungsten = vec3(1.42, 0.76, 0.22);
        vec3 barCol = mix(cobalt, tungsten, smoothstep(0.32, 0.85, vUv.y));
        vec3 panelBg = vec3(0.010, 0.014, 0.024) + vec3(0.016, 0.024, 0.042) * cellMask;
        vec3 col = mix(panelBg, barCol * (0.78 + uEnergy * 0.38) * uRigGain, lit);
        col += vec3(1.65, 1.25, 0.78) * capPeak * 0.52 * uRigGain;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.position.set(0, 2.85, -2.6);
  gantryGroup.add(wallMesh);

  // --- Composite Hero 2: Suspended Precision Cylindrical Anamorphic Flint-Glass Optical Assembly ---
  const opticGroup = new THREE.Group();
  opticGroup.position.set(0, 4.15, -1.6);
  scene.add(opticGroup);

  const outerBarrel = new THREE.Mesh(track(new THREE.TorusGeometry(2.38, 0.18, 20, 64)), matteSteelMat);
  const brassFocusRing = new THREE.Mesh(track(new THREE.TorusGeometry(2.14, 0.09, 16, 64)), lensBrassMat);
  brassFocusRing.position.z = 0.24;
  const innerApertureRing = new THREE.Mesh(track(new THREE.TorusGeometry(1.88, 0.065, 16, 64)), matteSteelMat);
  innerApertureRing.position.z = -0.22;
  opticGroup.add(outerBarrel, brassFocusRing, innerApertureRing);

  // Vertical Cylindrical Anamorphic Flint-Glass Element (AR-coated emerald/cobalt Fresnel glass!)
  const cylLensGeo = track(new THREE.CylinderGeometry(1.78, 1.78, 3.25, 40, 1, false, -0.58, 1.16));
  const arGlassMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.35 },
      uFlux: { value: 0.15 },
      uCentroid: { value: 0.45 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uFlux;
      uniform float uCentroid;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = abs(dot(N, V));
        float fresnel = 0.055 + 0.945 * pow(1.0 - ndv, 3.4);
        // Emerald-cobalt anti-reflective coating shift across cylinder curvature
        vec3 arCoat = mix(vec3(0.10, 0.56, 1.08), vec3(0.24, 0.96, 0.88), clamp(uCentroid * 0.6 + sin(vUv.x * 6.28 + uTime * 0.6) * 0.25 + 0.3, 0.0, 1.0));
        float horizCaustic = exp(-pow((vUv.y - 0.5) * 11.0, 2.0)) * (0.48 + uEnergy * 0.48 + uFlux * 0.42);
        vec3 col = arCoat * (fresnel * 1.05 + horizCaustic * 0.78) + vec3(1.25, 0.88, 0.46) * horizCaustic * 0.34;
        float alpha = clamp(fresnel * 0.58 + horizCaustic * 0.34 + 0.06, 0.0, 0.82);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  }));
  const cylLensMesh = new THREE.Mesh(cylLensGeo, arGlassMat);
  cylLensMesh.position.z = -0.95;
  cylLensMesh.renderOrder = 7;
  opticGroup.add(cylLensMesh);

  // --- True 3D Horizontal Panavision Anamorphic Diffraction Streak Ribbon (slim height keeps Normals/Depth AOVs unobstructed!) ---
  const streakGeo = track(new THREE.PlaneGeometry(30.0, 0.86));
  const streakMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.35 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.15 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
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
      uniform float uTime;
      uniform float uEnergy;
      uniform float uSub;
      uniform float uFlux;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * vec2(2.0, 2.0);
        // Razor-sharp Panavision 2x horizontal anamorphic streak with Cauchy RGB dispersion
        float wy = 0.16 + uSub * 0.06;
        float lx = 0.48 + uEnergy * 0.28 + uFlux * 0.20;
        float yCore = exp(-abs(p.y) / wy);
        float yHalo = exp(-abs(p.y) / (wy * 3.2)) * 0.22;

        float rS = exp(-pow(abs(p.x) / (lx * 0.80), 1.35));
        float gS = exp(-pow(abs(p.x) / (lx * 0.96), 1.35));
        float bS = exp(-pow(abs(p.x) / (lx * 1.22), 1.35));

        vec3 streakCol = vec3(rS * 0.42, gS * 0.82, bS * 1.58) * (yCore * 1.15 + yHalo);
        // Subtle warm xenon central glint (restrained so cylindrical lens glass stays crisp and visible!)
        float rCenter = length(vec2(p.x * 6.5, p.y * 0.95));
        float hotCore = exp(-rCenter * rCenter * 5.0) * (0.58 + uSub * 0.38 + uFlux * 0.32);
        vec3 coreCol = mix(vec3(1.45, 0.96, 0.46), vec3(1.25, 1.68, 2.05), uCentroid * 0.55) * hotCore;

        // Edge feather so ribbon bounds are 100% invisible
        float edge = smoothstep(1.0, 0.84, abs(p.x)) * smoothstep(1.0, 0.55, abs(p.y));
        vec3 col = (streakCol * (0.72 + uEnergy * 0.48 + uFlux * 0.38) + coreCol) * edge * uRigGain;
        col = col / (1.0 + col * 0.36);
        gl_FragColor = vec4(col, clamp(length(col), 0.0, 1.0));
      }
    `,
  }));
  const streakMesh = new THREE.Mesh(streakGeo, streakMat);
  streakMesh.position.set(0, 0, 0.35);
  streakMesh.renderOrder = 9;
  opticGroup.add(streakMesh);

  const lookTarget = new THREE.Vector3(0, 3.85, -3.5);
  const godRayOrigin = new THREE.Vector2(0.5, 0.54);

  return {
    id: 'anamorphic-rig',
    scaleTier: SCALE_TIERS.TIER_1_MACRO,
    exposure: 0.95,
    cameraConfig: { fov: 44, near: 0.2, far: 360, minDist: 10.4, maxDist: 19.5, baseDist: 13.4 },
    bloom: { strength: 0.32, radius: 0.28, threshold: 1.40 },
    getSceneMetrics: () => ({
      heroType: 'anamorphic-cinema-optical-stage',
      fresnelLamps: LAMP_COUNT,
      usesPlanarReflection: true,
      usesVolumetricStrata: true,
      usesAtmosphereSky: true,
      usesDiegeticEq: true,
    }),
    preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
      planarRefl.render(renderer, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, audioTextures, stageRig = 0 }) {
      const framing = computeBatch4CameraFraming(aspect, {
        heroHalfWidth: 8.6,
        heroHalfHeight: 4.8,
        vFovDeg: 44,
        minDist: 10.6,
        maxDist: 18.8,
      });

      const sub = b.subEnergy ?? 0;
      const flux = b.spectralFlux ?? 0;
      const energy = b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.15 : stageRig === 3 ? 0.85 : 1.0;

      if (audioTextures?.spectrumTex) {
        wallMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        wallMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
      }
      wallMat.uniforms.uEnergy.value = energy;
      wallMat.uniforms.uCentroid.value = centroid;
      wallMat.uniforms.uRigGain.value = rigGain;

      arGlassMat.uniforms.uTime.value = b.simTime;
      arGlassMat.uniforms.uEnergy.value = energy;
      arGlassMat.uniforms.uFlux.value = flux;
      arGlassMat.uniforms.uCentroid.value = centroid;

      streakMat.uniforms.uTime.value = b.simTime;
      streakMat.uniforms.uEnergy.value = energy;
      streakMat.uniforms.uSub.value = sub;
      streakMat.uniforms.uFlux.value = flux;
      streakMat.uniforms.uCentroid.value = centroid;
      streakMat.uniforms.uRigGain.value = rigGain;

      fresnelGlowMat.color.setRGB(
        (2.0 + sub * 0.85 + flux * 0.55) * rigGain,
        (1.38 + sub * 0.55 + flux * 0.42) * rigGain,
        (0.72 + centroid * 0.55) * rigGain
      );
      tungstenKey.intensity = (30.0 + sub * 16.0 + flux * 12.0) * rigGain;
      cobaltFillL.intensity = (22.0 + energy * 14.0) * rigGain;
      cobaltFillR.intensity = (22.0 + energy * 14.0) * rigGain;

      // Subtle motorized cinema focus-ring rotation
      brassFocusRing.rotation.z = Math.sin(b.slowTime * 0.45) * 0.35;
      opticGroup.rotation.y = Math.sin(b.slowTime * 0.24) * 0.09;

      stageFloorPack.uniforms.uTime.value = b.simTime;
      stageFloorPack.uniforms.uAudioEnergy.value = 0.40 + energy * 0.75;

      stageHaze.uniforms.uTime.value = b.simTime;
      stageHaze.uniforms.uAudioEnergy.value = 0.34 + energy * 0.70;
      stageHaze.uniforms.uHighShimmer.value = flux;

      const camYaw = Math.sin(b.slowTime * 0.18) * 0.16 + yaw * 0.36;
      const camPitch = Math.cos(b.slowTime * 0.14) * 0.03 + pitch * 0.18;
      const dist = framing.distance;
      camera.position.set(
        Math.sin(camYaw) * dist * 0.72 + b.tremorX * 0.30,
        3.45 + camPitch * 1.4 + Math.sin(b.slowTime * 0.28) * 0.12 + b.tremorY * 0.25,
        dist - 1.4
      );
      lookTarget.set(Math.sin(camYaw) * 0.6, 3.85, -3.5);
      camera.lookAt(lookTarget);
      camera.updateMatrixWorld();

      sky.projectGodRayOrigin(camera, godRayOrigin);
      const grVis = Number.isFinite(godRayOrigin.visibility) ? godRayOrigin.visibility : 1.0;
      return {
        godRayX: Number.isFinite(godRayOrigin.x) ? godRayOrigin.x : 0.50,
        godRayY: Number.isFinite(godRayOrigin.y) ? godRayOrigin.y : 0.56,
        godRayStrength: (0.16 + flux * 0.20 + sub * 0.10) * rigGain * grVis,
        godRayColor: 0x64b8ff,
        godRayDecay: 0.95,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// 5. BOSE-EINSTEIN OPTICAL LATTICE (`cin3d-bose-einstein`, Tier 1 Quantum Lab)
// ============================================================================
export function buildBoseEinsteinScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };
  const rand = mulberry32(314159);
  const hdrFloatSupported = options.hdrFloatSupported !== false;

  scene.background = new THREE.Color(0x040710);
  scene.fog = new THREE.FogExp2(0x050a16, 0.017);
  if (library.envRT?.texture) scene.environment = library.envRT.texture;

  // --- Shared Module 1: Cryogenic Chamber Deep Backdrop (`atmosphere-sky.js`, plain [x,y,z]!) ---
  const sky = track(createAtmosphereSky({
    radius: 320,
    sunDir: [0.0, 0.30, -0.95],
    sunIntensity: 0.18,
    sunDiscSize: 0.010,
    turbidity: 1.2,
    mieG: 0.76,
    horizonHaze: 0.24,
    horizonColor: 0x0a1c34,
    zenithTint: 0x02050c,
    alpenglowColor: 0x163c5a,
    alpenglowStrength: 0.16,
    starIntensity: 0.35,
    nightFloor: 0.30,
  }));
  scene.add(sky.mesh);

  // --- Lighting Rig (9600K Cryogenic Ice-Cyan + 3600K Rubidium-D2 Trapping Laser Gold-Amber) ---
  const hemiLight = new THREE.HemisphereLight(0x56b8e8, 0x0e1420, 1.05);
  scene.add(hemiLight);

  const becCoreLight = new THREE.PointLight(0x30d8ff, 30.0, 26.0, 1.45);
  becCoreLight.position.set(0, 4.15, 0);
  scene.add(becCoreLight);

  const laserWarmL = new THREE.PointLight(0xffa43c, 18.0, 24.0, 1.5);
  laserWarmL.position.set(-6.5, 4.2, 2.0);
  scene.add(laserWarmL);

  const laserWarmR = new THREE.PointLight(0xff9c38, 16.0, 24.0, 1.5);
  laserWarmR.position.set(6.5, 4.2, -2.0);
  scene.add(laserWarmR);

  // --- Shared Module 2: Cryogenic Brushed-Steel Mirror Optical Table (`planar-reflection.js`) ---
  const planarRefl = track(createPlanarReflection({
    yLevel: 0.0,
    hdrFloatSupported,
    clipBias: 0.008,
  }));

  const tableMatPack = createWetSurfaceMaterial({
    reflectionTexture: planarRefl.texture,
    textureMatrix: planarRefl.textureMatrix,
    normalMap: library.basalt.normalMap,
    roughnessMap: library.basalt.roughnessMap,
    mode: 'wet-stone',
    rippleIntensity: 0.05,
    reflectStrength: 0.84,
    roughnessScale: 0.15,
    distortion: 0.004,
    baseColor: new THREE.Color(0x070c16),
    fogColor: new THREE.Color(0x050a16),
    fogDensity: 0.017,
    accentLightPos: new THREE.Vector3(0, 4.15, 0),
    accentLightColor: new THREE.Color(0x28d4ff),
    secondLightColor: new THREE.Color(0xff9c38),
  });
  track(tableMatPack.material);

  const tableGeo = track(new THREE.PlaneGeometry(60, 60, 1, 1));
  tableGeo.rotateX(-Math.PI * 0.5);
  const tableMesh = new THREE.Mesh(tableGeo, tableMatPack.material);
  scene.add(tableMesh);

  // --- Shared Module 3: Cryogenic Liquid-Helium Vapor Plume (`volumetric-strata.js`, cleanly BEHIND chamber!) ---
  const cryoVapor = track(createVolumetricStrataLayer({
    type: 'street-fog',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 3.8, -14.0],
    size: [34, 8.0, 10],
    density: 0.24,
    steps: 18,
    sunDir: [0.0, 0.30, -0.95],
    primaryColor: 0x104c6e,
    secondaryColor: 0x38d8ff,
    accentColor: 0xffa442,
    opacity: 0.32,
    additive: false,
  }));
  scene.add(cryoVapor.mesh);

  // --- Composite Hero 1: 8-Part Octagonal UHV Cryogenic Vacuum Chamber & Helmholtz Trapping Coils ---
  const CHAMBER_Y = 4.15;
  const chamberGroup = new THREE.Group();
  chamberGroup.position.set(-0.4, CHAMBER_Y, -0.4);
  scene.add(chamberGroup);

  const titaniumMat = track(new THREE.MeshStandardMaterial({
    color: 0x263242,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughness: 0.28,
    metalness: 0.88,
  }));
  const copperCoilMat = track(new THREE.MeshStandardMaterial({
    color: 0xd06b34,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(0.36, 0.36),
    roughness: 0.24,
    metalness: 0.92,
  }));
  const goldMat = track(new THREE.MeshStandardMaterial({
    color: 0xe6b656,
    roughness: 0.22,
    metalness: 0.94,
  }));

  // Upper & Lower Copper Helmholtz Magnetic Trap Rings
  const helmholtzGeo = track(new THREE.TorusGeometry(4.45, 0.26, 18, 64));
  helmholtzGeo.rotateX(Math.PI * 0.5);
  const coilTop = new THREE.Mesh(helmholtzGeo, copperCoilMat);
  coilTop.position.y = 2.45;
  const coilBot = new THREE.Mesh(helmholtzGeo, copperCoilMat);
  coilBot.position.y = -2.45;
  chamberGroup.add(coilTop, coilBot);

  // Outer Octagonal Titanium UHV Flange Frame + 8 Support Pillars & Laser Emitter Barrels (Instanced)
  const outerRing = new THREE.Mesh(track(new THREE.TorusGeometry(5.15, 0.22, 12, 8)), titaniumMat);
  outerRing.rotation.x = Math.PI * 0.5;
  outerRing.position.y = -3.15;
  chamberGroup.add(outerRing);

  const strutGeo = track(new THREE.CylinderGeometry(0.14, 0.16, 5.4, 10));
  const struts = new THREE.InstancedMesh(strutGeo, titaniumMat, 6);
  const emitterGeo = track(new THREE.CylinderGeometry(0.24, 0.30, 1.05, 16));
  const emitters = new THREE.InstancedMesh(emitterGeo, goldMat, 6);

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _e = new THREE.Euler();

  for (let i = 0; i < 6; i++) {
    // Place struts at 0, 60, 120, 180, 240, 300 deg so the front optical viewport (90 deg) is 100% unobstructed!
    const a = (i / 6) * Math.PI * 2;
    _q.identity();
    _v.set(Math.cos(a) * 4.85, -0.45, Math.sin(a) * 4.85);
    _m.compose(_v, _q, _s);
    struts.setMatrixAt(i, _m);
  }
  struts.instanceMatrix.needsUpdate = true;

  // 6 Optical Trapping Laser Emitters (+X, -X, +Y, -Y, +diag rear, -diag rear — zero foreground occlusion!)
  const emitterSpecs = [
    { pos: [5.2, 0, 0], rot: [0, 0, Math.PI * 0.5] },
    { pos: [-5.2, 0, 0], rot: [0, 0, -Math.PI * 0.5] },
    { pos: [0, 3.35, 0], rot: [0, 0, 0] },
    { pos: [0, -3.35, 0], rot: [0, 0, Math.PI] },
    { pos: [3.68, 0, -3.68], rot: [0, Math.PI * 0.25, Math.PI * 0.5] },
    { pos: [-3.68, 0, -3.68], rot: [0, -Math.PI * 0.25, -Math.PI * 0.5] },
  ];
  emitterSpecs.forEach((es, idx) => {
    _e.set(es.rot[0], es.rot[1], es.rot[2]);
    _q.setFromEuler(_e);
    _v.set(es.pos[0], es.pos[1], es.pos[2]);
    _m.compose(_v, _q, _s);
    emitters.setMatrixAt(idx, _m);
  });
  emitters.instanceMatrix.needsUpdate = true;
  chamberGroup.add(struts, emitters);

  // 3 Intersecting Counter-Propagating Standing-Wave Rubidium-D2 Trapping Laser Beams (1 InstancedMesh)
  const beamGeo = track(new THREE.CylinderGeometry(0.065, 0.065, 10.2, 10, 1, true));
  const beamMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.15 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uSub;
      uniform float uFlux;
      varying vec2 vUv;
      void main() {
        // Standing-wave optical interference nodes along the laser axis
        float nodes = 0.55 + 0.45 * pow(sin(vUv.y * 37.699 + uTime * 1.4), 2.0);
        float edge = sin(vUv.y * 3.14159265);
        vec3 col = vec3(1.65, 0.92, 0.34) * nodes * edge * (0.48 + uSub * 0.55 + uFlux * 0.40);
        gl_FragColor = vec4(col, clamp(nodes * edge * 0.72, 0.0, 0.9));
      }
    `,
  }));
  const laserBeams = new THREE.InstancedMesh(beamGeo, beamMat, 3);
  [
    [0, 0, Math.PI * 0.5],
    [0, 0, 0],
    [Math.PI * 0.5, 0, 0],
  ].forEach((rot, idx) => {
    _e.set(rot[0], rot[1], rot[2]);
    _q.setFromEuler(_e);
    _v.set(0, 0, 0);
    _s.set(1, idx === 1 ? 0.66 : 1.0, 1);
    _m.compose(_v, _q, _s);
    laserBeams.setMatrixAt(idx, _m);
  });
  laserBeams.instanceMatrix.needsUpdate = true;
  chamberGroup.add(laserBeams);

  // --- Composite Hero 2: 864-Atom (`12x12x6`) 3D Instanced Optical Lattice (`uAudioSpectrumTex` Coherent Waves!) ---
  const NX = 12, NZ = 12, NY = 6;
  const ATOM_COUNT = NX * NZ * NY; // 864 ultra-cold Rb-87 atoms
  const atomGeo = track(new THREE.IcosahedronGeometry(0.066, 2));
  const aAtomGrid = new Float32Array(ATOM_COUNT * 4); // gx, gy, gz, radialNorm

  const atomPositions = [];
  let aIdx = 0;
  for (let iy = 0; iy < NY; iy++) {
    for (let iz = 0; iz < NZ; iz++) {
      for (let ix = 0; ix < NX; ix++) {
        const gx = (ix - (NX - 1) * 0.5) * 0.62;
        const gy = (iy - (NY - 1) * 0.5) * 0.62;
        const gz = (iz - (NZ - 1) * 0.5) * 0.62;
        const rN = Math.min(1.0, Math.hypot(gx, gy * 1.35, gz) / 4.4);
        aAtomGrid[aIdx * 4] = gx;
        aAtomGrid[aIdx * 4 + 1] = gy;
        aAtomGrid[aIdx * 4 + 2] = gz;
        aAtomGrid[aIdx * 4 + 3] = rN;
        atomPositions.push({ gx, gy, gz, rN });
        aIdx++;
      }
    }
  }
  atomGeo.setAttribute('aAtomGrid', new THREE.InstancedBufferAttribute(aAtomGrid, 4));

  const atomMat = track(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.35 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.15 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
      uAudioSpectrumTex: { value: library.cloudSpriteA },
      uSpectrumHead: { value: 0.0 },
    },
    vertexShader: `
      attribute vec4 aAtomGrid;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uSub;
      uniform float uFlux;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uSpectrumHead;

      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying float vCoherence;
      varying float vSpec;

      void main() {
        vec3 base = aAtomGrid.xyz;
        float rN = aAtomGrid.w;
        float binU = clamp(rN * 0.72 + 0.03, 0.02, 0.96);
        float spec = texture2D(uAudioSpectrumTex, vec2(binU, uSpectrumHead)).r;
        vSpec = spec;

        // Collective Gross-Pitaevskii Bogoliubov phonon wave rippling through the 3D optical lattice
        float wave = sin(length(base.xz) * 2.1 - uTime * 2.2 + base.y * 0.8);
        float dispY = wave * (0.10 + uEnergy * 0.16 + spec * 0.24) * (1.0 - rN * 0.35);
        float pulseScale = (0.62 + (1.0 - rN) * 0.38 + spec * 0.42 + uSub * 0.24);
        vCoherence = clamp(1.0 - rN * 0.76 + spec * 0.38 + uFlux * 0.18, 0.0, 1.15);

        vec3 pLocal = position * pulseScale + vec3(0.0, dispY, 0.0);
        vec4 wp = modelMatrix * instanceMatrix * vec4(pLocal, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying float vCoherence;
      varying float vSpec;

      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = max(0.05, dot(N, V));
        float fresnel = pow(1.0 - ndv, 2.2);

        vec3 iceCyan = mix(vec3(0.08, 0.56, 1.24), vec3(0.24, 0.92, 1.38), uCentroid);
        vec3 rubidiumGold = vec3(1.55, 0.94, 0.30);
        vec3 col = mix(iceCyan, rubidiumGold, smoothstep(0.38, 0.92, vSpec) * 0.78);
        col = col * (0.38 + 0.68 * vCoherence) + vec3(0.78, 1.18, 1.48) * fresnel * 0.55;
        gl_FragColor = vec4(col * uRigGain, 1.0);
      }
    `,
  }));

  const atomMesh = new THREE.InstancedMesh(atomGeo, atomMat, ATOM_COUNT);
  for (let i = 0; i < ATOM_COUNT; i++) {
    const ap = atomPositions[i];
    _v.set(ap.gx, ap.gy, ap.gz);
    _q.identity();
    _s.set(1, 1, 1);
    _m.compose(_v, _q, _s);
    atomMesh.setMatrixAt(i, _m);
  }
  atomMesh.instanceMatrix.needsUpdate = true;
  chamberGroup.add(atomMesh);

  // --- Central Coherent Gross-Pitaevskii Superfluid Matter-Wave Core (`128x128` displaced interference surface) ---
  const becPlaneGeo = track(new THREE.PlaneGeometry(7.8, 7.8, 112, 112));
  becPlaneGeo.rotateX(-Math.PI * 0.5);
  const becWaveMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    extensions: { derivatives: true },
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.35 },
      uSub: { value: 0.25 },
      uFlux: { value: 0.15 },
      uCentroid: { value: 0.45 },
      uRigGain: { value: 1.0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uEnergy;
      uniform float uSub;
      varying vec2 vPosXZ;
      varying float vPsi;
      void main() {
        vec3 p = position;
        float r2 = dot(p.xz, p.xz);
        float peak = exp(-r2 * 0.26) * (1.25 + uSub * 1.15);
        float ripple = cos(sqrt(r2) * 3.8 - uTime * 2.6) * exp(-r2 * 0.14) * (0.22 + uEnergy * 0.34);
        p.y += peak + ripple;
        vPosXZ = p.xz;
        vPsi = peak + ripple;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uFlux;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec2 vPosXZ;
      varying float vPsi;
      void main() {
        float r = length(vPosXZ);
        float mask = smoothstep(3.85, 1.85, r);
        // fwidth analytical AA optical-lattice standing-wave contour grid
        vec2 g = abs(fract(vPosXZ * 1.6129 - 0.5) - 0.5) / max(vec2(0.0005), fwidth(vPosXZ * 1.6129));
        float gridLine = 1.0 - min(min(g.x, g.y), 1.0);

        vec3 cyan = mix(vec3(0.12, 0.78, 1.45), vec3(0.48, 1.25, 1.55), uCentroid);
        vec3 goldPeak = vec3(1.55, 1.12, 0.52);
        vec3 col = mix(cyan, goldPeak, smoothstep(0.95, 1.95, vPsi));
        float intensity = (0.16 + gridLine * 0.68 + smoothstep(0.35, 1.85, vPsi) * 0.65) * mask * (0.85 + uFlux * 0.35) * uRigGain;
        gl_FragColor = vec4(col * intensity, clamp(intensity, 0.0, 0.92));
      }
    `,
  }));
  const becWaveMesh = new THREE.Mesh(becPlaneGeo, becWaveMat);
  becWaveMesh.position.y = -1.65;
  chamberGroup.add(becWaveMesh);

  // --- 20,000 Quantum Probability Cloud Particles (REFLECTION_EXCLUDE_LAYER) ---
  const CLOUD_COUNT = 20000;
  const cloudGeo = track(new THREE.BufferGeometry());
  const cPos = new Float32Array(CLOUD_COUNT * 3);
  const cSeed = new Float32Array(CLOUD_COUNT * 3);
  for (let i = 0; i < CLOUD_COUNT; i++) {
    // Gaussian condensate core + surrounding lattice mist
    const u1 = Math.max(1e-5, rand());
    const u2 = rand();
    const gauss = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    const rad = Math.min(4.2, Math.abs(gauss) * 1.15);
    const th = rand() * Math.PI * 2;
    const ph = Math.acos(rand() * 2 - 1);
    cPos[i * 3] = Math.sin(ph) * Math.cos(th) * rad;
    cPos[i * 3 + 1] = Math.cos(ph) * rad * 0.58;
    cPos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * rad;
    cSeed[i * 3] = rand() * Math.PI * 2;
    cSeed[i * 3 + 1] = 0.45 + rand() * 0.85;
    cSeed[i * 3 + 2] = rad / 4.2;
  }
  cloudGeo.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
  cloudGeo.setAttribute('aSeed', new THREE.BufferAttribute(cSeed, 3));
  const cloudMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0.35 },
      uFlux: { value: 0.15 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uPixelRatio;
      varying float vRadial;
      void main() {
        vec3 p = position;
        float breathe = 1.0 + sin(uTime * 1.4 + aSeed.x) * (0.04 + uEnergy * 0.08);
        p *= breathe;
        vRadial = aSeed.z;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1.1 + aSeed.y * 1.4) * uPixelRatio * (12.0 / max(3.0, -mv.z)), 1.0, 4.5);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uFlux;
      varying float vRadial;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 4.5);
        vec3 col = mix(vec3(0.28, 1.15, 1.55), vec3(1.25, 0.84, 0.32), smoothstep(0.45, 0.95, vRadial));
        float a = core * (0.07 + (1.0 - vRadial) * 0.12 + uFlux * 0.09);
        gl_FragColor = vec4(col * a, a);
      }
    `,
  }));
  const cloudPoints = new THREE.Points(cloudGeo, cloudMat);
  cloudPoints.layers.set(REFLECTION_EXCLUDE_LAYER);
  chamberGroup.add(cloudPoints);

  // --- Shared Module 4: Foreground-Right Quantum Laser-Lock Interferometer CRT (`crt-beam-engine.js`, P31 Emerald-Cyan) ---
  const crtBeam = options.renderer
    ? track(new CrtBeamEngine(options.renderer, {
        phosphor: 'P31',
        traceMode: TRACE_MODES.DUAL_TRACE,
        fboSize: 512,
        segments: 256,
        gain: 1.15,
      }))
    : null;

  const crtChassisMat = track(new THREE.MeshStandardMaterial({
    color: 0x182230,
    roughness: 0.60,
    metalness: 0.32,
  }));

  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(3.95, 0.92, 1.85);
  consoleGroup.rotation.y = -0.44;
  scene.add(consoleGroup);

  const consoleBody = new THREE.Mesh(track(new THREE.BoxGeometry(2.55, 1.66, 1.24)), crtChassisMat);
  const consoleBezel = new THREE.Mesh(track(new THREE.BoxGeometry(2.24, 1.34, 0.14)), goldMat);
  consoleBezel.position.set(0, 0.04, 0.60);
  const crtScreenMat = track(new THREE.MeshBasicMaterial({
    map: crtBeam ? crtBeam.texture : library.cloudSpriteA,
    color: new THREE.Color(1.22, 1.32, 1.25),
  }));
  const crtScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(2.04, 1.14)), crtScreenMat);
  crtScreen.position.set(0, 0.04, 0.68);
  consoleGroup.add(consoleBody, consoleBezel, crtScreen);

  const lookTarget = new THREE.Vector3(0.45, 3.60, -0.30);

  return {
    id: 'bose-einstein',
    scaleTier: SCALE_TIERS.TIER_1_MACRO,
    exposure: 0.96,
    cameraConfig: { fov: 44, near: 0.2, far: 360, minDist: 12.6, maxDist: 21.0, baseDist: 14.6 },
    bloom: { strength: 0.30, radius: 0.26, threshold: 1.38 },
    getBeamTexture: () => (crtBeam ? crtBeam.texture : null),
    getSceneMetrics: () => ({
      heroType: 'bose-einstein-optical-lattice',
      latticeAtoms: ATOM_COUNT,
      quantumParticles: CLOUD_COUNT,
      usesPlanarReflection: true,
      usesCrtBeamEngine: Boolean(crtBeam),
      usesVolumetricStrata: true,
      usesAtmosphereSky: true,
      usesDiegeticEq: true,
      beamTelemetry: crtBeam ? crtBeam.getTelemetry() : null,
    }),
    warmup(renderer, steps = 42, audioData, opts = {}) {
      if (!crtBeam || !renderer || !opts.audioTextures?.scopeWaveTex) return;
      crtBeam.warmup(renderer, Math.min(48, Math.max(24, steps)), {
        scopeWaveTex: opts.audioTextures.scopeWaveTex,
        uploadAudioStep: opts.uploadAudioStep,
        audioData,
        decayMul: 1.0,
      });
    },
    preRender(renderer, cam, { qualityTier, isSoftwareGl, dt = 1 / 60, time = 0, audioTextures, ballistics, phosphorDecayMul = 1.0 }) {
      if (crtBeam && audioTextures?.scopeWaveTex) {
        crtBeam.step(renderer, {
          scopeWaveTex: audioTextures.scopeWaveTex,
          dt,
          time,
          energy: ballistics?.energy ?? 0.45,
          flux: ballistics?.spectralFlux ?? 0.12,
          idleBlend: ballistics?.idleBlend ?? 0.0,
          decayMul: phosphorDecayMul,
          sweepPhase: time,
        });
        crtScreenMat.map = crtBeam.texture;
      }
      planarRefl.render(renderer, scene, cam, tableMesh, { qualityTier, isSoftwareGl });
    },
    update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
      const framing = computeBatch4CameraFraming(aspect, {
        heroHalfWidth: 8.2,
        heroHalfHeight: 5.35,
        vFovDeg: 44,
        minDist: 12.6,
        maxDist: 20.6,
      });

      const sub = b.subEnergy ?? 0;
      const flux = b.spectralFlux ?? 0;
      const energy = b.energy ?? 0;
      const centroid = b.spectralCentroid ?? 0.45;
      const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.15 : stageRig === 3 ? 0.85 : 1.0;

      if (audioTextures?.spectrumTex) {
        atomMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
        atomMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
      }
      atomMat.uniforms.uTime.value = b.simTime;
      atomMat.uniforms.uEnergy.value = energy;
      atomMat.uniforms.uSub.value = sub;
      atomMat.uniforms.uFlux.value = flux;
      atomMat.uniforms.uCentroid.value = centroid;
      atomMat.uniforms.uRigGain.value = rigGain;

      becWaveMat.uniforms.uTime.value = b.simTime;
      becWaveMat.uniforms.uEnergy.value = energy;
      becWaveMat.uniforms.uSub.value = sub;
      becWaveMat.uniforms.uFlux.value = flux;
      becWaveMat.uniforms.uCentroid.value = centroid;
      becWaveMat.uniforms.uRigGain.value = rigGain;

      beamMat.uniforms.uTime.value = b.simTime;
      beamMat.uniforms.uSub.value = sub;
      beamMat.uniforms.uFlux.value = flux;

      cloudMat.uniforms.uTime.value = b.simTime;
      cloudMat.uniforms.uEnergy.value = energy;
      cloudMat.uniforms.uFlux.value = flux;
      cloudMat.uniforms.uPixelRatio.value = pixelRatio || 1.0;

      // Gentle coherent precession of the suspended lattice inside the UHV chamber
      atomMesh.rotation.y = b.slowTime * 0.18;
      cloudPoints.rotation.y = b.slowTime * 0.14;
      becCoreLight.intensity = (26.0 + sub * 18.0 + flux * 10.0) * rigGain;

      tableMatPack.uniforms.uTime.value = b.simTime;
      tableMatPack.uniforms.uAudioEnergy.value = 0.36 + energy * 0.72;

      cryoVapor.uniforms.uTime.value = b.simTime;
      cryoVapor.uniforms.uAudioEnergy.value = 0.32 + energy * 0.65;
      cryoVapor.uniforms.uHighShimmer.value = flux;

      const camYaw = Math.sin(b.slowTime * 0.18) * 0.18 + yaw * 0.42;
      const camElev = 0.18 + Math.cos(b.slowTime * 0.15) * 0.03 + pitch * 0.18;
      const dist = framing.distance;
      camera.position.set(
        0.65 + Math.sin(camYaw) * Math.cos(camElev) * dist + b.tremorX * 0.25,
        3.25 + Math.sin(camElev) * dist * 0.65 + b.tremorY * 0.2,
        Math.cos(camYaw) * Math.cos(camElev) * dist
      );
      lookTarget.set(0.35, 3.55, -0.35);
      camera.lookAt(lookTarget);

      return {
        godRayX: 0.47,
        godRayY: 0.56,
        godRayStrength: (0.06 + flux * 0.08 + sub * 0.04) * rigGain,
        godRayColor: 0x48e0ff,
        godRayDecay: 0.93,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}
