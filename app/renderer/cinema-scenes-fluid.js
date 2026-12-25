// Sonora Cinema 3D — GPU Navier-Stokes Flagship Fluid Scenes
// 1. Abyssal Ink & Mineral Gold (cin3d-abyssal-ink-gold) — Tier 2 Fluid Macro Glass Chamber
// 2. Pelagic Storm Swell & Bioluminescent Wake (cin3d-pelagic-swell) — Tier 1 Oceanic + Tier 2 Fluid
// 3. Supercell Mesocyclone & Anvil Cloud (cin3d-supercell-mesocyclone) — Tier 1 Atmospheric + Tier 2 Fluid

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { tileableFbm2D, tileableRidged2D } from './cinema-math.js';
import { createAtmosphereSky, projectCrepuscularSource } from './atmosphere-sky.js';
import { createVolumetricStrataLayer } from './volumetric-strata.js';
import { NavierStokesSolver } from './fluid-solver.js';
import { buildSupercellVolumetricScene } from './cinema-supercell-raymarch.js';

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
 * Maps Studio Ballistics Response mode to clean fluid impulse damping
 * while preserving Tier 1 / Tier 2 physical inertia bounds.
 */
function fluidImpulseGain(ballisticsMode) {
  if (ballisticsMode === 'fast') return 1.18;
  if (ballisticsMode === 'smooth') return 0.78;
  if (ballisticsMode === 'analog') return 0.66;
  return 1.0;
}

// ============================================================================
// SCENE A: ABYSSAL INK & MINERAL GOLD (CINEMA 3D) — TIER 2 FLUID
// ============================================================================
export function buildAbyssalInkGoldScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  const renderer = options.renderer || null;
  const initAspect = Math.max(1.0, Math.min(3.6, Number(options.aspect) || 16 / 9));

  scene.background = new THREE.Color(0x030305);
  scene.fog = null;
  scene.environment = library.envRT.texture;

  // Low-cost aspect-matched GPU Navier-Stokes solver (< 7ms @ 5K, razor-sharp curl eddies!)
  const solver = track(new NavierStokesSolver(renderer, {
    profile: 'ink',
    aspect: initAspect,
    qualityTier: options.qualityTier ?? 0,
    isSoftwareGl: Boolean(options.isSoftwareGl),
    baseVelHeight: 160,
    dyeMultiplier: 1.5,
    jacobiIterations: 12,
  }));

  // 6 tight opposing shear nozzles carving intricate marbled gold-leaf ribbons (NOT blurry smudges!)
  const configureInkEmitters = (s, t, bass, mid, high, gain = 1.0, trans = 0, groove = 0) => {
    s.resetEmitters();
    const slow = t * 0.56;
    const bassLift = (0.95 + groove * 1.15 + bass * 0.45) * gain;
    const shearPush = (1.05 + mid * 0.72 + high * 0.48 + trans * 1.45) * gain;
    const jetSnap = 1.0 + trans * 0.95 + groove * 0.35;

    // Emitter 0: Lower-left focused molten gold calligraphy stream arcing diagonally across center
    s.setEmitter(0, {
      x: 0.16 + 0.08 * Math.sin(slow * 0.92),
      y: 0.24 + 0.07 * Math.cos(slow * 0.74),
      radius: 0.028,
      fx: (3.15 + 0.95 * Math.cos(slow * 1.05)) * shearPush,
      fy: (2.25 + 0.75 * Math.sin(slow * 0.88)) * bassLift,
      temp: 1.05 + groove * 0.65,
      dyeR: 1.45 * (0.88 + groove * 0.45),
      dyeG: 0.12,
      dyeB: 0.0,
      dyeA: 1.95 * (0.85 + trans * 0.75 + high * 0.38),
      active: 1.0,
    });

    // Emitter 1: Upper-right opposing obsidian sumi-e ink counter-jet (shears into crisp Kelvin-Helmholtz curls)
    s.setEmitter(1, {
      x: 0.84 + 0.08 * Math.cos(slow * 0.84 + 1.2),
      y: 0.76 + 0.07 * Math.sin(slow * 0.72),
      radius: 0.036,
      fx: (-3.25 - 0.85 * Math.sin(slow * 0.96)) * shearPush,
      fy: (-2.05 - 0.68 * Math.cos(slow * 0.82)) * bassLift,
      temp: 0.72 + bass * 0.40,
      dyeR: 1.95 * (0.90 + groove * 0.42),
      dyeG: 0.08,
      dyeB: 0.0,
      dyeA: 0.85 * (0.75 + trans * 0.60),
      active: 1.0,
    });

    // Emitter 2: Lower-right iridescent mineral-silver/bronze vortex filament jet
    s.setEmitter(2, {
      x: 0.76 + 0.09 * Math.sin(slow * 0.78 + 2.4),
      y: 0.22 + 0.07 * Math.cos(slow * 0.66 + 0.7),
      radius: 0.026,
      fx: (-2.85 + 0.75 * Math.cos(slow * 1.12)) * shearPush,
      fy: (2.35 + 0.68 * Math.sin(slow * 0.78)) * bassLift,
      temp: 1.12 + mid * 0.50,
      dyeR: 0.25,
      dyeG: 1.35 * (0.72 + mid * 0.55 + trans * 0.55),
      dyeB: 0.0,
      dyeA: 1.25 * (0.75 + high * 0.55 + trans * 0.45),
      active: 1.0,
    });

    // Emitter 3: Upper-left thin slicing shear ribbon feeding central spiral eddy
    s.setEmitter(3, {
      x: 0.24 + 0.08 * Math.cos(slow * 0.72 + 3.8),
      y: 0.78 + 0.06 * Math.sin(slow * 0.62 + 1.4),
      radius: 0.025,
      fx: (2.75 + 0.72 * Math.sin(slow * 0.98)) * shearPush,
      fy: (-1.95 + 0.58 * Math.cos(slow * 0.84)) * bassLift,
      temp: 0.82 + mid * 0.42,
      dyeR: 0.42,
      dyeG: 1.18 * (0.68 + mid * 0.48),
      dyeB: 0.0,
      dyeA: 1.42 * (0.78 + trans * 0.65),
      active: 1.0,
    });

    // Emitter 4: High-velocity orbiting 24k molten gold lance carving tight central vortices
    const gx = 0.50 + 0.24 * Math.sin(slow * 1.18);
    const gy = 0.50 + 0.19 * Math.cos(slow * 1.46);
    s.setEmitter(4, {
      x: gx,
      y: gy,
      radius: 0.022,
      fx: Math.cos(slow * 1.46) * 3.45 * jetSnap * gain,
      fy: -Math.sin(slow * 1.18) * 2.95 * jetSnap * gain,
      temp: 0.95 + groove * 0.75,
      dyeR: 0.35,
      dyeG: 0.22,
      dyeB: 0.0,
      dyeA: 2.35 * (0.90 + groove * 0.42 + trans * 0.85),
      active: 1.0,
    });

    // Emitter 5: Sweeping ultrawide wing shear nozzle (keeps 21:9–32:9 flanks dynamic & razor sharp)
    s.setEmitter(5, {
      x: 0.10 + 0.80 * (0.5 + 0.5 * Math.sin(slow * 0.58)),
      y: 0.50 + 0.24 * Math.cos(slow * 0.68),
      radius: 0.024,
      fx: -Math.sin(slow * 0.58) * 2.65 * shearPush,
      fy: Math.cos(slow * 0.68) * 1.85 * bassLift,
      temp: 0.88 + trans * 0.55,
      dyeR: 1.15,
      dyeG: 0.58,
      dyeB: 0.0,
      dyeA: 1.65 * (0.80 + trans * 0.72),
      active: 1.0,
    });
  };

  // Full-viewport dark obsidian optical-glass fluid vessel plane
  const vesselGeo = track(new THREE.PlaneGeometry(1, 1, 1, 1));
  const vesselUniforms = {
    uScalar: { value: solver.scalarTexture },
    uNormal: { value: solver.normalTexture },
    uCurl: { value: solver.curlTexture },
    uNoiseLut: { value: library.noiseLut },
    uTime: { value: 0 },
    uAspect: { value: initAspect },
    uBass: { value: 0.35 },
    uHigh: { value: 0.25 },
    uTransient: { value: 0.0 },
    uGroove: { value: 0.0 },
    uIncandescence: { value: 0.45 },
    uCoreFlash: { value: 0.0 },
    uStageRig: { value: 0.0 },
    uHover: { value: new THREE.Vector2(0, 0) },
  };

  const vesselMat = track(new THREE.ShaderMaterial({
    uniforms: vesselUniforms,
    depthWrite: false,
    depthTest: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D uScalar;
      uniform sampler2D uNormal;
      uniform sampler2D uCurl;
      uniform sampler2D uNoiseLut;
      uniform float uTime;
      uniform float uAspect;
      uniform float uBass;
      uniform float uHigh;
      uniform float uTransient;
      uniform float uGroove;
      uniform float uIncandescence;
      uniform float uCoreFlash;
      uniform float uStageRig;
      uniform vec2 uHover;
      varying vec2 vUv;

      void main() {
        vec2 uv = vUv;
        vec4 sRaw = texture2D(uScalar, uv);
        vec4 nRaw = texture2D(uNormal, uv);
        vec3 N = normalize(nRaw.xyz * 2.0 - 1.0);
        float curlVal = texture2D(uCurl, uv).r;

        // Crisp refractive curl warp along fluid velocity gradient
        vec2 refrUv = clamp(uv + N.xy * 0.011 + vec2(curlVal, -curlVal) * 0.0025, vec2(0.002), vec2(0.998));
        vec4 sc = mix(sRaw, texture2D(uScalar, refrUv), 0.62);

        float inkDens = clamp(sc.r, 0.0, 2.8);
        float micaDens = clamp(sc.g, 0.0, 2.5);
        float shear = clamp(sc.b + abs(curlVal) * 0.35, 0.0, 2.8);
        float goldTracer = clamp(sc.a, 0.0, 3.0);

        // Multi-scale advected metallic gold-leaf micro-flake grain & silk marbling
        vec2 advUv = uv * vec2(uAspect, 1.0);
        vec4 flakeN = texture2D(uNoiseLut, advUv * 3.8 + N.xy * 0.22 + vec2(uTime * 0.012, -uTime * 0.009));
        vec4 fineN = texture2D(uNoiseLut, advUv * 11.5 - N.xy * 0.30 + vec2(-uTime * 0.007, uTime * 0.010));
        vec4 microN = texture2D(uNoiseLut, advUv * 24.0 + N.xy * 0.14);

        // 1. Deep Obsidian Lacquer Chamber Backdrop across all 4 stage rigs (ZERO muddy taupe wash!)
        vec3 bgCenter;
        vec3 bgEdge;
        vec3 keyDir;
        vec3 rimDir;
        vec3 keyColor;
        vec3 rimColor;

        if (uStageRig > 2.5) {
          bgCenter = vec3(0.016, 0.015, 0.020);
          bgEdge = vec3(0.002, 0.003, 0.005);
          keyDir = normalize(vec3(0.35 + uHover.x * 0.25, 0.65, 0.68));
          rimDir = normalize(vec3(-0.75, -0.35, 0.55));
          keyColor = vec3(1.25, 1.02, 0.68);
          rimColor = vec3(0.42, 0.52, 0.72);
        } else if (uStageRig > 1.5) {
          bgCenter = vec3(0.024, 0.030, 0.044);
          bgEdge = vec3(0.003, 0.005, 0.010);
          keyDir = normalize(vec3(0.68, 0.38, 0.60));
          rimDir = normalize(vec3(-0.78, 0.30, 0.52));
          keyColor = vec3(1.42, 0.96, 0.52);
          rimColor = vec3(0.48, 0.76, 1.18);
        } else if (uStageRig > 0.5) {
          bgCenter = vec3(0.038, 0.030, 0.022);
          bgEdge = vec3(0.003, 0.003, 0.005);
          keyDir = normalize(vec3(-0.22 + uHover.x * 0.25, 0.78, 0.56));
          rimDir = normalize(vec3(0.62, -0.42, 0.64));
          keyColor = vec3(1.48, 1.24, 0.88);
          rimColor = vec3(0.75, 0.66, 0.54);
        } else {
          bgCenter = vec3(0.028, 0.026, 0.034);
          bgEdge = vec3(0.003, 0.004, 0.007);
          keyDir = normalize(vec3(-0.42 + uHover.x * 0.22, 0.64 - uHover.y * 0.16, 0.62));
          rimDir = normalize(vec3(0.68, -0.36, 0.62));
          keyColor = vec3(1.36, 1.18, 0.90);
          rimColor = vec3(0.56, 0.68, 0.86);
        }

        vec2 normC = (uv - 0.5) * vec2(1.18, 1.12);
        float softbox = exp(-dot(normC, normC) * 1.9);
        vec3 backdrop = mix(bgEdge, bgCenter, clamp(softbox, 0.0, 1.0));
        backdrop *= (0.88 + 0.22 * (flakeN.r * 0.55 + fineN.g * 0.45));

        // 2. Sculpted Sumi-e Velvet Obsidian Ink Plumes with Glossy Wet-Lacquer Rim
        vec3 V = vec3(0.0, 0.0, 1.0);
        float NdotK = max(0.0, dot(N, keyDir));
        float NdotR = max(0.0, dot(N, rimDir));
        float fresnel = pow(max(1e-5, 1.0 - max(0.0, dot(N, V))), 2.8);
        vec3 Hk = normalize(keyDir + V);
        vec3 Hr = normalize(rimDir + V);

        float inkMask = 1.0 - exp(-inkDens * 1.85);
        vec3 inkVelvet = vec3(0.005, 0.006, 0.011) + vec3(0.018, 0.026, 0.042) * fresnel * (0.45 + uGroove * 0.55);
        vec3 fluidCol = mix(backdrop, inkVelvet, inkMask * 0.90);

        // Wet obsidian lacquer specular ridge tracing every swirling ink fold
        float wetSpec = pow(max(1e-5, dot(N, Hk)), 48.0) * 0.42 + pow(max(1e-5, dot(N, Hr)), 28.0) * 0.20;
        fluidCol += mix(rimColor, keyColor, 0.55) * wetSpec * clamp(inkDens + shear, 0.0, 1.0) * (0.55 + uGroove * 0.45);

        // 3. Delicate Deep-Indigo & Smoked-Silver Mineral Mica Wisps (translucent tendrils, zero flat beige!)
        float micaFil = smoothstep(0.28, 0.82, flakeN.g * 0.52 + fineN.r * 0.48);
        float micaAlpha = (1.0 - exp(-micaDens * 0.95)) * (0.28 + 0.72 * micaFil) * (0.35 + 0.65 * clamp(shear * 1.2 + fresnel, 0.0, 1.0));
        vec3 micaCol = vec3(0.14, 0.19, 0.28) * (0.40 + 0.85 * NdotR) * rimColor
                     + vec3(0.62, 0.54, 0.42) * pow(max(1e-5, dot(N, Hr)), 24.0) * 0.48;
        fluidCol = mix(fluidCol, micaCol, clamp(micaAlpha * 0.56, 0.0, 0.62));

        // 4. Razor-Sharp Molten 24k Metallic Mineral Gold Filaments carved along high-vorticity shear!
        float marblePattern = sin((flakeN.r * 7.2 + fineN.g * 4.5 + shear * 3.8 + goldTracer * 2.2) * 3.14159) * 0.5 + 0.5;
        float sharpVein = smoothstep(0.44, 0.88, goldTracer * 0.58 + shear * 0.55 + marblePattern * 0.36);
        float microEdge = smoothstep(0.68, 0.94, goldTracer * 0.50 + shear * 0.68 + fineN.g * 0.34);
        float veinMask = clamp(sharpVein * smoothstep(0.08, 0.38, goldTracer + shear * 0.65) + microEdge * 0.55, 0.0, 1.0);
        float leafSparkle = 0.58 + 0.92 * smoothstep(0.40, 0.86, microN.r * 0.52 + flakeN.g * 0.48);

        vec3 goldDark = vec3(0.36, 0.20, 0.03);
        vec3 goldBase = vec3(0.95, 0.64, 0.14);
        vec3 goldHot = vec3(2.25, 1.62, 0.56);
        float goldSpecK = pow(max(1e-5, dot(N, Hk)), 22.0);
        float goldSpecR = pow(max(1e-5, dot(N, Hr)), 16.0);
        float goldAniso = pow(max(1e-5, 1.0 - abs(dot(N, normalize(vec3(0.42, -0.68, 0.55))))), 3.2);

        vec3 goldCol = mix(goldDark, goldBase, clamp(0.28 + NdotK * 0.88 + microEdge * 0.45, 0.0, 1.0)) * keyColor
                     + goldHot * (goldSpecK * 1.95 + goldSpecR * 0.95 + goldAniso * 0.58 + fresnel * 0.62) * leafSparkle;
        goldCol *= (0.92 + uIncandescence * 0.36 + uHigh * 0.32 + uTransient * 0.78 + uGroove * 0.35 + uCoreFlash * 0.38);

        fluidCol = mix(fluidCol, goldCol, clamp(veinMask * 0.94, 0.0, 0.96));
        fluidCol += vec3(2.45, 1.72, 0.58) * microEdge * (0.45 + goldSpecK * 1.05 + fresnel * 0.65)
                  * (0.72 + uTransient * 1.15 + uHigh * 0.55 + uCoreFlash * 0.55);

        // 5. Symmetrical dark optical-glass vessel edge vignette
        vec2 edgeUv = min(uv, 1.0 - uv);
        float glassBevel = smoothstep(0.0, 0.035, min(edgeUv.x, edgeUv.y));
        fluidCol *= (0.68 + 0.32 * glassBevel);
        fluidCol *= 1.0 - 0.24 * dot(normC * 0.85, normC * 0.85);

        gl_FragColor = vec4(clamp(fluidCol, vec3(0.0), vec3(12.0)), 1.0);
      }
    `,
  }));

  const vesselMesh = new THREE.Mesh(vesselGeo, vesselMat);
  vesselMesh.position.set(0, 0, 0);
  vesselMesh.renderOrder = 0;
  scene.add(vesselMesh);

  // Crisp GPU-instanced suspended 24k metallic gold-leaf micro-flecks drifting in 3D parallax
  const dustCount = 1400;
  const rand = mulberry32(9901);
  const dustGeo = track(new THREE.BufferGeometry());
  const dPos = new Float32Array(dustCount * 3);
  const dPhase = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dPos[i * 3] = (rand() - 0.5) * 44.0;
    dPos[i * 3 + 1] = (rand() - 0.5) * 16.0;
    dPos[i * 3 + 2] = 0.6 + rand() * 3.8;
    dPhase[i * 3] = rand() * Math.PI * 2;
    dPhase[i * 3 + 1] = 0.35 + rand() * 0.95;
    dPhase[i * 3 + 2] = 0.7 + rand() * 1.6;
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(dPhase, 3));

  const dustMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uHigh: { value: 0.25 },
      uTransient: { value: 0.0 },
      uIncandescence: { value: 0.45 },
    },
    vertexShader: `
      attribute vec3 aPhase;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uTransient;
      varying float vTwinkle;
      void main() {
        vec3 p = position;
        float t = uTime * 0.18 * aPhase.y;
        p.x += sin(t + aPhase.x) * 0.85;
        p.y += cos(t * 0.92 + aPhase.x * 1.4) * 0.54;
        vTwinkle = 0.40 + 0.60 * sin(uTime * (1.4 + aPhase.y * 1.6) + aPhase.x * 5.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1.5 + aPhase.z * 1.3 + uTransient * 1.4) * uPixelRatio * (14.0 / max(4.0, -mv.z)), 1.0, 5.5);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uHigh;
      uniform float uTransient;
      uniform float uIncandescence;
      varying float vTwinkle;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 16.0);
        vec3 gold = vec3(1.85, 1.30, 0.46) * (0.55 + uHigh * 0.55 + uTransient * 1.15 + uIncandescence * 0.30);
        float a = soft * vTwinkle * 0.52;
        gl_FragColor = vec4(gold * a, a);
      }
    `,
  }));
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.renderOrder = 2;
  scene.add(dustPoints);

  const lookTarget = new THREE.Vector3(0, 0, 0);
  let lastBass = 0.35;
  let lastMid = 0.30;
  let lastHigh = 0.25;
  let lastTrans = 0.20;
  let lastGroove = 0.30;
  let lastGain = 1.0;

  return {
    scaleTier: SCALE_TIERS.TIER_2_ATMOSPHERIC,
    vFovDeg: 40,
    initialTime: 4.0,
    exposure: 1.04,
    chromatic: 0.0008,
    vignette: 0.24,
    grain: 0.012,
    bloom: { threshold: 1.18, strength: 0.42, radius: 0.30 },
    cameraConfig: { baseDist: 16.0, heroHalfWidth: 10.0, margin: 1.0, minFactor: 1.0, maxFactor: 1.0 },

    warmup(ren, steps = 64, audioData = null, opts = {}) {
      if (!ren) return;
      const asp = Math.max(1.0, Math.min(3.6, Number(opts.aspect) || initAspect));
      solver.syncBudget(ren, {
        aspect: asp,
        qualityTier: opts.qualityTier ?? (options.qualityTier ?? 0),
        isSoftwareGl: opts.isSoftwareGl ?? Boolean(options.isSoftwareGl),
      });
      const baseBass = audioData?.bass ?? 0.58;
      const baseMid = audioData?.mid ?? 0.46;
      const baseHigh = audioData?.high ?? 0.38;
      solver.warmup(ren, steps, (s, _i, _total, t) => {
        const pulse = 0.88 + 0.34 * Math.sin(t * 2.8);
        configureInkEmitters(s, t + 1.5, baseBass * pulse, baseMid, baseHigh, 1.24, 0.35 * pulse, 0.52 * pulse);
      }, 1 / 40);
      vesselUniforms.uScalar.value = solver.scalarTexture;
      vesselUniforms.uNormal.value = solver.normalTexture;
      vesselUniforms.uCurl.value = solver.curlTexture;
    },

    update({ ballistics, camera, yaw, pitch, pixelRatio, aspect, stageRig = 0, ballisticsMode = 'precision', pointer = null }) {
      const b = ballistics;
      const trans = b.fastTransient ?? b.spectralFlux ?? 0;
      const groove = b.punchGroove ?? b.subBass ?? 0;
      lastBass = b.bass;
      lastMid = b.mid;
      lastHigh = b.high;
      lastTrans = trans;
      lastGroove = groove;
      lastGain = fluidImpulseGain(ballisticsMode);

      const camZ = 16.0;
      camera.position.set(yaw * 0.45, pitch * 0.28, camZ);
      camera.lookAt(lookTarget);

      const vRad = THREE.MathUtils.degToRad(camera.fov || 40);
      const frustumH = 2.0 * Math.tan(vRad * 0.5) * camZ * 1.08;
      const frustumW = frustumH * Math.max(1.0, aspect || 16 / 9);
      vesselMesh.scale.set(frustumW, frustumH, 1);

      configureInkEmitters(solver, b.simTime, b.bass, b.mid, b.high, lastGain, trans, groove);

      if (pointer && pointer.active > 0.01) {
        const wakeForce = (26.0 + trans * 14.0) * lastGain;
        solver.setPointerWake({
          x: pointer.u,
          y: pointer.v,
          dx: pointer.du * wakeForce,
          dy: pointer.dv * wakeForce,
          radius: 0.032,
          active: Math.min(1.0, pointer.active),
          dyeR: 0.32,
          dyeG: 0.18,
          dyeB: 0.0,
          dyeA: 1.65,
        });
      }

      solver.setDynamicParams({
        vorticityStrength: 28.0 + b.mid * 8.0 * lastGain + trans * 16.0,
        buoyancy: 0.32 + groove * 0.36 * lastGain,
      });

      vesselUniforms.uTime.value = b.simTime;
      vesselUniforms.uAspect.value = Math.max(1.0, aspect || 16 / 9);
      vesselUniforms.uBass.value = b.bass;
      vesselUniforms.uHigh.value = b.high;
      vesselUniforms.uTransient.value = trans;
      vesselUniforms.uGroove.value = groove;
      vesselUniforms.uIncandescence.value = b.incandescence;
      vesselUniforms.uCoreFlash.value = b.coreFlash;
      vesselUniforms.uStageRig.value = stageRig;
      vesselUniforms.uHover.value.set(yaw, pitch);

      dustMat.uniforms.uTime.value = b.simTime;
      dustMat.uniforms.uPixelRatio.value = pixelRatio;
      dustMat.uniforms.uHigh.value = b.high;
      dustMat.uniforms.uTransient.value = trans;
      dustMat.uniforms.uIncandescence.value = b.incandescence;

      return {
        shockStrength: 0.0,
        heatShimmer: 0.0,
      };
    },

    preRender(ren, _cam, { qualityTier = 0, isSoftwareGl = false, aspect = 16 / 9, dt = 1 / 60, time = 0 } = {}) {
      const reallocated = solver.syncBudget(ren, { aspect, qualityTier, isSoftwareGl });
      if (reallocated) {
        solver.warmup(ren, isSoftwareGl ? 48 : 64, (s, _i, _tot, t) => {
          configureInkEmitters(s, t + 1.5, Math.max(0.45, lastBass), Math.max(0.35, lastMid), Math.max(0.3, lastHigh), lastGain, lastTrans, lastGroove);
        }, 1 / 60);
      }
      solver.step(ren, dt, time);
      vesselUniforms.uScalar.value = solver.scalarTexture;
      vesselUniforms.uNormal.value = solver.normalTexture;
      vesselUniforms.uCurl.value = solver.curlTexture;
    },

    getFluidTelemetry() {
      return solver.getTelemetry();
    },

    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// SCENE B: PELAGIC STORM SWELL & BIOLUMINESCENT WAKE (CINEMA 3D)
// Tier 1 Oceanic Mass + Tier 2 Surface Fluid Foam & Dinoflagellate Bioluminescence
// ============================================================================
export function buildPelagicSwellScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  const renderer = options.renderer || null;
  const initAspect = Math.max(1.0, Math.min(3.6, Number(options.aspect) || 16 / 9));

  scene.background = new THREE.Color(0x030812);
  scene.fog = new THREE.FogExp2(0x06101e, 0.0052);
  scene.environment = library.envRT.texture;

  // 1. Brooding Twilight Rayleigh + Mie Storm Sky Dome
  const sunDir = new THREE.Vector3(-0.34, 0.068, -0.935).normalize();
  const sky = track(createAtmosphereSky({
    radius: 340,
    sunDir: [sunDir.x, sunDir.y, sunDir.z],
    sunIntensity: 0.62,
    sunDiscSize: 0.008,
    turbidity: 4.8,
    mieG: 0.82,
    horizonHaze: 0.85,
    horizonColor: 0x101c2c,
    zenithTint: 0x020712,
    alpenglowColor: 0x4b688a,
    alpenglowStrength: 0.28,
    starIntensity: 0.48,
    nightFloor: 0.05,
  }));
  scene.add(sky.mesh);

  // Subtle brooding high-altitude twilight marine stratus veil
  const cloudBank = track(createVolumetricStrataLayer({
    type: 'valley-clouds',
    noise3D: library.noise3D,
    blueNoise: library.blueNoise,
    center: [0, 34, -108],
    size: [360, 34, 90],
    density: 0.72,
    steps: options.isSoftwareGl ? 14 : 20,
    sunDir: [sunDir.x, sunDir.y, sunDir.z],
    primaryColor: 0x5c7898,
    secondaryColor: 0x08101c,
    accentColor: 0x9bb2cc,
    opacity: 0.78,
  }));
  scene.add(cloudBank.mesh);

  // 2. Tileable Surface GPU Navier-Stokes Solver (`ocean` profile) for Foam Ribbons & Bioluminescent Wakes
  const solver = track(new NavierStokesSolver(renderer, {
    profile: 'ocean',
    aspect: 1.6,
    qualityTier: options.qualityTier ?? 0,
    isSoftwareGl: Boolean(options.isSoftwareGl),
    baseVelHeight: 256,
    dyeMultiplier: 2.0,
    jacobiIterations: 18,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
  }));

  const configureOceanEmitters = (s, t, bass, mid, high, gain = 1.0) => {
    s.resetEmitters();
    const drift = t * 0.28;
    const swellPower = (0.68 + bass * 0.92) * gain;
    const windPower = (0.58 + mid * 0.65 + high * 0.50) * gain;

    // 6 breaking swell-crest & Langmuir wind-shear emitters spanning the tileable surface domain
    for (let i = 0; i < 6; i++) {
      const phase = i * 1.0472 + drift * (0.52 + (i % 3) * 0.16);
      const u = ((0.10 + i * 0.162 + 0.10 * Math.sin(phase)) % 1 + 1) % 1;
      const v = ((0.14 + ((i * 0.29) % 0.76) + 0.09 * Math.cos(phase * 0.85)) % 1 + 1) % 1;
      const cross = (i % 2 === 0 ? 1 : -1) * (0.85 + 0.38 * Math.sin(phase * 1.3));
      s.setEmitter(i, {
        x: u,
        y: v,
        radius: 0.068 + (i % 2) * 0.016,
        fx: (2.15 + 0.65 * Math.cos(phase)) * windPower,
        fy: cross * swellPower,
        temp: 0.52 + bass * 0.55,
        dyeR: (1.28 + high * 0.58) * (0.80 + bass * 0.42), // Lacy sea-foam ribbons
        dyeG: (1.35 + bass * 0.95) * (0.78 + mid * 0.50),  // Electric-cyan dinoflagellate bloom
        dyeB: 0.0,
        dyeA: 0.90,
        active: 1.0,
      });
    }
  };

  // 3. Monumental 3D Gerstner-Displaced Ocean Swell Mesh (spans 360m wide across 32:9 ultrawide!)
  const oceanGeo = track(new THREE.PlaneGeometry(360, 195, 220, 150));
  oceanGeo.rotateX(-Math.PI * 0.5);

  const oceanUniforms = {
    uTime: { value: 0 },
    uSlowTime: { value: 0 },
    uSwellAmp: { value: 1.0 },
    uBioGain: { value: 1.0 },
    uFoamGain: { value: 1.0 },
    uHigh: { value: 0.25 },
    uCoreFlash: { value: 0.0 },
    uSunDir: { value: sunDir.clone() },
    uSkyHorizon: { value: new THREE.Color(0x1f3652) },
    uSkyZenith: { value: new THREE.Color(0x040b18) },
    uMoonTint: { value: new THREE.Color(0x9ec0e8) },
    uScalar: { value: solver.scalarTexture },
    uNormal: { value: solver.normalTexture },
    uNoiseLut: { value: library.noiseLut },
    uFogColor: { value: new THREE.Color(0x06101e) },
    uFogDensity: { value: 0.0054 },
  };

  const oceanMat = track(new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    vertexShader: `
      uniform float uSlowTime;
      uniform float uSwellAmp;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vCrest;
      varying float vElev;
      varying vec2 vFluidUv;

      // Physically grounded trochoidal Gerstner wave contribution (analytical position + tangent/binormal)
      void gerstnerWave(vec2 pos, vec2 dir, float steepness, float wavelength, float speed, float t,
                        inout vec3 disp, inout vec3 tangent, inout vec3 binormal, inout float crestAccum) {
        float k = 6.2831853 / wavelength;
        float c = sqrt(9.8 / k) * speed;
        vec2 d = normalize(dir);
        float f = k * (dot(d, pos) - c * t);
        float a = (steepness / k) * uSwellAmp;

        float cosF = cos(f);
        float sinF = sin(f);
        disp.x += d.x * (a * cosF);
        disp.y += a * sinF;
        disp.z += d.y * (a * cosF);

        float wa = k * a;
        tangent += vec3(-d.x * d.x * (wa * sinF), d.x * (wa * cosF), -d.x * d.y * (wa * sinF));
        binormal += vec3(-d.x * d.y * (wa * sinF), d.y * (wa * cosF), -d.y * d.y * (wa * sinF));
        crestAccum += max(0.0, sinF) * steepness;
      }

      void main() {
        vec4 wp0 = modelMatrix * vec4(position, 1.0);
        vec2 xz = wp0.xz;

        vec3 disp = vec3(0.0);
        vec3 tangent = vec3(1.0, 0.0, 0.0);
        vec3 binormal = vec3(0.0, 0.0, 1.0);
        float crest = 0.0;

        // 6 heavy multi-directional pelagic storm swell trains (Tier 1 slow oceanic mass!)
        float t = uSlowTime * 0.92;
        gerstnerWave(xz, vec2( 0.86,  0.51), 0.24, 46.0, 0.72, t, disp, tangent, binormal, crest);
        gerstnerWave(xz, vec2(-0.42,  0.91), 0.20, 31.0, 0.78, t, disp, tangent, binormal, crest);
        gerstnerWave(xz, vec2( 0.95, -0.31), 0.16, 19.5, 0.84, t, disp, tangent, binormal, crest);
        gerstnerWave(xz, vec2( 0.34,  0.94), 0.13, 13.0, 0.92, t, disp, tangent, binormal, crest);
        gerstnerWave(xz, vec2(-0.78,  0.62), 0.10,  8.6, 0.98, t, disp, tangent, binormal, crest);
        gerstnerWave(xz, vec2( 0.61,  0.79), 0.07,  5.4, 1.05, t, disp, tangent, binormal, crest);

        // Damp wave amplitude smoothly near far horizon to avoid horizon silhouette jitter
        float distFade = smoothstep(145.0, 42.0, length(xz - vec2(0.0, -18.0)));
        vec3 finalWorld = wp0.xyz + disp * (0.28 + 0.72 * distFade);

        vWorldPos = finalWorld;
        vNormal = normalize(cross(binormal, tangent));
        vCrest = clamp(crest * 1.15, 0.0, 1.8);
        vElev = disp.y;

        // Project Navier-Stokes fluid domain smoothly across ocean swells (crisp vortex scale)
        vFluidUv = vec2(xz.x * 0.0175 + 0.5, xz.y * 0.0215 + 0.55);

        gl_Position = projectionMatrix * viewMatrix * vec4(finalWorld, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uSlowTime;
      uniform float uBioGain;
      uniform float uFoamGain;
      uniform float uHigh;
      uniform float uCoreFlash;
      uniform vec3 uSunDir;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyZenith;
      uniform vec3 uMoonTint;
      uniform sampler2D uScalar;
      uniform sampler2D uNormal;
      uniform sampler2D uNoiseLut;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vCrest;
      varying float vElev;
      varying vec2 vFluidUv;

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float dist = length(cameraPosition - vWorldPos);

        // Sample live GPU Navier-Stokes fluid scalar field & Sobel surface normalFBO
        vec4 fluidSc = texture2D(uScalar, vFluidUv);
        vec3 fluidN = texture2D(uNormal, vFluidUv).xyz * 2.0 - 1.0;

        // 3-octave wind-driven capillary micro-ripples (smooth FBM .r/.g ONLY — ZERO Voronoi polygons!)
        vec2 advWarp = fluidN.xy * 0.14;
        vec4 cap1 = texture2D(uNoiseLut, vWorldPos.xz * 0.085 + advWarp + vec2(uSlowTime * 0.036, uSlowTime * 0.020));
        vec4 cap2 = texture2D(uNoiseLut, vWorldPos.xz * 0.215 - advWarp * 0.65 - vec2(uSlowTime * 0.028, -uSlowTime * 0.042));
        vec4 cap3 = texture2D(uNoiseLut, vWorldPos.xz * 0.48 + vec2(uSlowTime * 0.055, -uSlowTime * 0.031));
        vec2 ripple = (cap1.rg - 0.5) * 0.26 + (cap2.rg - 0.5) * (0.20 + uHigh * 0.12) + (cap3.rg - 0.5) * 0.13;

        float detailAtten = smoothstep(138.0, 12.0, dist);
        vec3 N = normalize(vNormal + vec3(
          (fluidN.x * 0.30 + ripple.x) * detailAtten,
          0.0,
          (fluidN.y * 0.30 + ripple.y) * detailAtten
        ));

        // 1. Deep Pelagic Water Absorption & Subsurface Wave-Crest Translucency
        float NdotV = max(0.02, dot(N, V));
        float fresnel = 0.022 + 0.978 * pow(max(0.0001, 1.0 - NdotV), 4.8);

        vec3 abyssalDeep = vec3(0.004, 0.013, 0.028);
        vec3 pelagicMid = vec3(0.010, 0.044, 0.072);
        vec3 waterBody = mix(abyssalDeep, pelagicMid, clamp(vElev * 0.28 + 0.32, 0.0, 1.0));

        // Subsurface emerald-teal scatter through thin backlit storm wave crests
        vec3 L = normalize(uSunDir);
        float backLight = pow(max(0.0001, dot(V, normalize(-L + N * 0.55))), 3.6);
        float crestTrans = clamp(vCrest * 0.72 + max(0.0, vElev) * 0.26, 0.0, 1.2);
        vec3 sssCol = vec3(0.014, 0.19, 0.22) * backLight * crestTrans * 0.85;

        // 2. Physical Sky Reflection & Crisp Moonlit Specular Glint Path
        vec3 R = reflect(-V, N);
        float skyGrad = smoothstep(-0.04, 0.44, max(0.0, R.y));
        vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, skyGrad);
        float horizonGlow = exp(-abs(R.y) * 9.5) * pow(max(0.0001, dot(normalize(vec3(R.x, 0.0, R.z)), normalize(vec3(L.x, 0.0, L.z)))), 4.5);
        skyRefl += uMoonTint * horizonGlow * 0.42;

        vec3 H = normalize(L + V);
        float specTight = pow(max(0.0001, dot(N, H)), 180.0) * (1.65 + uHigh * 0.75);
        float specBroad = pow(max(0.0001, dot(N, H)), 30.0) * 0.22;

        vec3 col = mix(waterBody + sssCol, skyRefl, clamp(fresnel * 0.88, 0.0, 0.94));
        col += uMoonTint * (specTight + specBroad);

        // 3. Delicate Wind-Whipped Lacy Sea-Foam Ribbons driven by Navier-Stokes Advection (ZERO Voronoi grid!)
        float foamFluid = clamp(fluidSc.r * 0.95, 0.0, 1.5);
        float shear = clamp(fluidSc.b, 0.0, 2.2);
        // Wind-elongated wispy foam lace from multi-scale FBM .r/.g warped by live fluid curls
        vec2 windUv = vec2(vWorldPos.x * 0.16 + vWorldPos.z * 0.07, vWorldPos.z * 0.28 - vWorldPos.x * 0.05) + advWarp * 1.45;
        float fbmA = texture2D(uNoiseLut, windUv + vec2(uSlowTime * 0.025, 0.0)).r;
        float fbmB = texture2D(uNoiseLut, windUv * 2.35 - advWarp * 0.9).g;
        float fineLace = smoothstep(0.38, 0.80, fbmA * 0.52 + fbmB * 0.48) * smoothstep(0.24, 0.72, cap3.r * 0.6 + cap2.g * 0.4);
        float crestBreak = smoothstep(0.56, 1.24, vCrest + (fbmA - 0.5) * 0.45);
        float foamMask = clamp((foamFluid * fineLace * 0.95 + crestBreak * (0.45 + 0.65 * fineLace) + shear * fineLace * 0.35) * uFoamGain, 0.0, 1.0);
        foamMask *= smoothstep(142.0, 14.0, dist);

        vec3 foamLit = mix(vec3(0.16, 0.24, 0.34), vec3(0.76, 0.86, 0.94), clamp(0.42 + max(0.0, dot(N, L)) * 0.78 + crestBreak * 0.32, 0.0, 1.0));
        col = mix(col, foamLit, foamMask * 0.72);

        // 4. High-Vorticity Electric-Cyan Bioluminescent Dinoflagellate Blooms (HDR > 1.4 -> Selective Bloom!)
        float bioField = clamp(fluidSc.g, 0.0, 2.4);
        float shearTrigger = smoothstep(0.08, 0.72, shear * 0.95 + crestBreak * 0.78 + length(fluidN.xy) * 0.55);
        float bioFilaments = smoothstep(0.22, 0.76, fbmB * 0.58 + cap3.g * 0.42);
        float bioIntensity = bioField * (0.42 + 1.35 * shearTrigger) * (0.55 + 0.65 * bioFilaments) * uBioGain;
        float nearFocus = smoothstep(138.0, 10.0, dist);

        vec3 bioDeep = vec3(0.008, 0.48, 0.96);
        vec3 bioCore = vec3(0.10, 1.95, 3.15); // Crisp HDR cerulean-cyan bioluminescence along live shear trails!
        vec3 bioCol = mix(bioDeep, bioCore, clamp(bioIntensity * 0.72, 0.0, 1.0))
                    * smoothstep(0.10, 0.98, bioIntensity)
                    * nearFocus
                    * (0.90 + uCoreFlash * 0.58);
        col += bioCol;

        // 5. Atmospheric Sea-Mist Distance Fog dissolving cleanly into twilight horizon
        float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.72));
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.98));

        gl_FragColor = vec4(max(vec3(0.0), col), 1.0);
      }
    `,
  }));

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.set(0, 0, -28);
  scene.add(oceanMesh);

  // 4. GPU-Instanced Wind-Whipped Sea-Spray & Bioluminescent Mist Droplets
  const sprayCount = 4200;
  const rand = mulberry32(6143);
  const sprayGeo = track(new THREE.BufferGeometry());
  const sPos = new Float32Array(sprayCount * 3);
  const sAttr = new Float32Array(sprayCount * 4);
  for (let i = 0; i < sprayCount; i++) {
    sPos[i * 3] = (rand() - 0.5) * 165.0;
    sPos[i * 3 + 1] = 0.2 + rand() * 3.8;
    sPos[i * 3 + 2] = -6.0 - rand() * 88.0;
    sAttr[i * 4] = rand();            // phase
    sAttr[i * 4 + 1] = 0.4 + rand();  // speed
    sAttr[i * 4 + 2] = 0.7 + rand() * 1.4; // size
    sAttr[i * 4 + 3] = rand();        // bio tint chance
  }
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sprayGeo.setAttribute('aAttr', new THREE.BufferAttribute(sAttr, 4));

  const sprayMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uHigh: { value: 0.25 },
      uBioGain: { value: 1.0 },
    },
    vertexShader: `
      attribute vec4 aAttr;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uHigh;
      varying float vAlpha;
      varying float vBio;
      void main() {
        float life = fract(aAttr.x + uTime * 0.085 * aAttr.y);
        vec3 p = position;
        p.x += (life - 0.5) * (10.0 + uHigh * 6.0);
        p.y += sin(life * 3.14159) * (1.4 + uHigh * 1.2);
        vAlpha = sin(life * 3.14159) * (0.22 + uHigh * 0.34);
        vBio = step(0.68, aAttr.w);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aAttr.z * 2.1 * uPixelRatio * (22.0 / max(8.0, -mv.z)), 1.0, 4.8);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uBioGain;
      varying float vAlpha;
      varying float vBio;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float s = exp(-r2 * 13.0);
        vec3 col = mix(vec3(0.55, 0.72, 0.88), vec3(0.18, 1.45, 2.35) * uBioGain, vBio);
        float a = s * vAlpha;
        gl_FragColor = vec4(col * a, a);
      }
    `,
  }));
  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  scene.add(sprayPoints);

  const lookTarget = new THREE.Vector3(0, 1.2, -38);
  const godRayOut = { x: 0.5, y: 0.5, visibility: 0 };
  let lastBass = 0.42;
  let lastMid = 0.34;
  let lastHigh = 0.28;
  let lastGain = 1.0;

  return {
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: 40,
    initialTime: 5.0,
    exposure: 1.02,
    chromatic: 0.0011,
    vignette: 0.26,
    grain: 0.014,
    bloom: { threshold: 1.34, strength: 0.40, radius: 0.34 },
    cameraConfig: { baseDist: 28.0, heroHalfWidth: 16.0, margin: 1.08, minFactor: 0.90, maxFactor: 1.25 },

    warmup(ren, steps = 72, audioData = null, opts = {}) {
      if (!ren) return;
      solver.syncBudget(ren, {
        aspect: 1.6,
        qualityTier: opts.qualityTier ?? (options.qualityTier ?? 0),
        isSoftwareGl: opts.isSoftwareGl ?? Boolean(options.isSoftwareGl),
      });
      const b0 = audioData?.bass ?? 0.55;
      const m0 = audioData?.mid ?? 0.42;
      const h0 = audioData?.high ?? 0.35;
      solver.warmup(ren, steps, (s, _i, _tot, t) => {
        configureOceanEmitters(s, t + 1.0, b0, m0, h0, 1.0);
      }, 1 / 60);
      oceanUniforms.uScalar.value = solver.scalarTexture;
      oceanUniforms.uNormal.value = solver.normalTexture;
    },

    update({ ballistics, camera, adaptiveDist, yaw, pitch, pixelRatio, stageRig = 0, ballisticsMode = 'precision', pointer = null }) {
      const b = ballistics;
      lastBass = b.bass;
      lastMid = b.mid;
      lastHigh = b.high;
      lastGain = fluidImpulseGain(ballisticsMode);

      // Stage Lighting Rig color grading across sky + ocean reflections
      if (stageRig === 1) {
        // Cinema Beam: crisp silver-lunar arctic storm break
        sky.uniforms.uSunIntensity.value = 1.32;
        sky.uniforms.uHorizonColor.value.setHex(0x273e58);
        sky.uniforms.uAlpenglowColor.value.setHex(0x9ec0e8);
        oceanUniforms.uSkyHorizon.value.setHex(0x2d4868);
        oceanUniforms.uMoonTint.value.setHex(0xd4e8ff);
        oceanUniforms.uFogColor.value.setHex(0x0b1829);
      } else if (stageRig === 2) {
        // Dual Rim: moody slate-teal & twilight copper-violet break
        sky.uniforms.uSunIntensity.value = 1.15;
        sky.uniforms.uHorizonColor.value.setHex(0x2a243c);
        sky.uniforms.uAlpenglowColor.value.setHex(0xc86a62);
        oceanUniforms.uSkyHorizon.value.setHex(0x302944);
        oceanUniforms.uMoonTint.value.setHex(0x8ee2ff);
        oceanUniforms.uFogColor.value.setHex(0x0c1020);
      } else if (stageRig === 3) {
        // Blackout: midnight abyssal sea where bioluminescent cyan wakes dominate
        sky.uniforms.uSunIntensity.value = 0.28;
        sky.uniforms.uHorizonColor.value.setHex(0x070d16);
        sky.uniforms.uAlpenglowColor.value.setHex(0x14263a);
        oceanUniforms.uSkyHorizon.value.setHex(0x0a1424);
        oceanUniforms.uMoonTint.value.setHex(0x4b749e);
        oceanUniforms.uFogColor.value.setHex(0x03070e);
      } else {
        // Studio Rig: brooding North Atlantic twilight storm
        sky.uniforms.uSunIntensity.value = 0.62;
        sky.uniforms.uHorizonColor.value.setHex(0x101c2c);
        sky.uniforms.uAlpenglowColor.value.setHex(0x4b688a);
        oceanUniforms.uSkyHorizon.value.setHex(0x162a42);
        oceanUniforms.uMoonTint.value.setHex(0x8bb4e2);
        oceanUniforms.uFogColor.value.setHex(0x050d1a);
      }

      configureOceanEmitters(solver, b.simTime, b.bass, b.mid, b.high, lastGain);

      if (pointer && pointer.active > 0.01) {
        const wakeForce = 24.0 * lastGain;
        solver.setPointerWake({
          x: pointer.u,
          y: pointer.v,
          dx: pointer.du * wakeForce,
          dy: pointer.dv * wakeForce,
          radius: 0.052,
          active: Math.min(1.0, pointer.active),
          dyeR: 1.15,
          dyeG: 1.65, // Pointer wake lights up electric-cyan dinoflagellates!
          dyeB: 0.0,
          dyeA: 0.9,
        });
      }

      solver.setDynamicParams({
        vorticityStrength: 14.5 + b.mid * 5.0 * lastGain,
      });

      sky.uniforms.uTime.value = b.time;
      sky.uniforms.uAudioGlow.value = b.incandescence * 0.45;
      cloudBank.uniforms.uTime.value = b.slowTime;
      cloudBank.uniforms.uAudioEnergy.value = b.incandescence * 0.55;

      oceanUniforms.uTime.value = b.simTime;
      oceanUniforms.uSlowTime.value = b.slowTime;
      oceanUniforms.uSwellAmp.value = 0.88 + b.subBass * 0.34;
      oceanUniforms.uBioGain.value = (stageRig === 3 ? 1.24 : 1.0) * (0.76 + b.incandescence * 0.68 + b.bass * 0.35);
      oceanUniforms.uFoamGain.value = 0.85 + b.high * 0.32;
      oceanUniforms.uHigh.value = b.high;
      oceanUniforms.uCoreFlash.value = b.coreFlash;

      sprayMat.uniforms.uTime.value = b.simTime;
      sprayMat.uniforms.uPixelRatio.value = pixelRatio;
      sprayMat.uniforms.uHigh.value = b.high;
      sprayMat.uniforms.uBioGain.value = oceanUniforms.uBioGain.value;

      // Low monumental ship-deck / helicopter camera gently heaving over deep ocean swells
      const driftYaw = Math.sin(b.slowTime * 0.11) * 0.16 + yaw * 0.42;
      const heaveY = 6.2 + Math.sin(b.slowTime * 0.38) * 0.55 + pitch * 3.8;
      const camDist = Math.min(34.0, adaptiveDist * 0.72);
      camera.position.set(
        Math.sin(driftYaw) * camDist * 0.55 + b.tremorX * 8.0,
        Math.max(3.2, heaveY + b.tremorY * 6.0),
        12.0 + Math.cos(driftYaw) * (camDist * 0.45)
      );
      camera.lookAt(lookTarget.x + yaw * 6.0, lookTarget.y + pitch * 3.0, lookTarget.z);
      sky.projectGodRayOrigin(camera, godRayOut);

      return {
        godRayX: godRayOut.x,
        godRayY: godRayOut.y,
        godRayStrength: godRayOut.visibility * (stageRig === 3 ? 0.04 : 0.16),
        godRayColor: 0x8eb4dc,
        godRayDecay: 0.88,
      };
    },

    preRender(ren, _cam, { qualityTier = 0, isSoftwareGl = false, dt = 1 / 60, time = 0 } = {}) {
      const reallocated = solver.syncBudget(ren, { aspect: 1.6, qualityTier, isSoftwareGl });
      if (reallocated) {
        solver.warmup(ren, isSoftwareGl ? 54 : 68, (s, _i, _tot, t) => {
          configureOceanEmitters(s, t + 1.0, Math.max(0.45, lastBass), Math.max(0.35, lastMid), Math.max(0.3, lastHigh), lastGain);
        }, 1 / 60);
      }
      solver.step(ren, dt, time);
      oceanUniforms.uScalar.value = solver.scalarTexture;
      oceanUniforms.uNormal.value = solver.normalTexture;
    },

    getFluidTelemetry() {
      return solver.getTelemetry();
    },

    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// SCENE C: SUPERCELL MESOCYCLONE & ANVIL CLOUD (CINEMA 3D)
// 100% Zero-Polygon 3D Volumetric Raymarching + Continuous GPU Navier-Stokes CFD
// ============================================================================
export function buildSupercellMesocycloneScene(scene, library, options = {}) {
  return buildSupercellVolumetricScene(scene, library, options);
}
