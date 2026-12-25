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

  scene.background = new THREE.Color(0x0b0a0c);
  scene.fog = null;
  scene.environment = library.envRT.texture;

  // True aspect-matched GPU Navier-Stokes solver (circular vortices from 4:3 up to 32:9!)
  const solver = track(new NavierStokesSolver(renderer, {
    profile: 'ink',
    aspect: initAspect,
    qualityTier: options.qualityTier ?? 0,
    isSoftwareGl: Boolean(options.isSoftwareGl),
    baseVelHeight: 288,
    dyeMultiplier: 2.0,
    jacobiIterations: 22,
  }));

  // Helper configuring 6 sweeping gallery-tank opposing shear & circulation jets
  // (wide laminar-to-turbulent collision spans 4:3 through 32:9 ultrawide with lush vortices!)
  const configureInkEmitters = (s, t, bass, mid, high, gain = 1.0) => {
    s.resetEmitters();
    const slow = t * 0.44;
    const bassLift = (0.85 + bass * 0.95) * gain;
    const shearPush = (0.88 + mid * 0.85 + high * 0.42) * gain;

    // Emitter 0: Lower-left sweeping obsidian sumi-e ink river arcing across center
    s.setEmitter(0, {
      x: 0.17 + 0.06 * Math.sin(slow * 0.78),
      y: 0.26 + 0.06 * Math.cos(slow * 0.62),
      radius: 0.095,
      fx: (2.45 + 0.65 * Math.cos(slow * 0.85)) * shearPush,
      fy: (1.75 + 0.55 * Math.sin(slow * 0.68)) * bassLift,
      temp: 0.95 + bass * 0.55,
      dyeR: 1.75 * (0.85 + bass * 0.40),
      dyeG: 0.06,
      dyeB: 0.0,
      dyeA: 0.26 * (0.65 + high * 0.55),
      active: 1.0,
    });

    // Emitter 1: Upper-right opposing obsidian sumi ink counter-jet (shears into Kelvin-Helmholtz curls!)
    s.setEmitter(1, {
      x: 0.83 + 0.06 * Math.cos(slow * 0.72 + 1.2),
      y: 0.74 + 0.06 * Math.sin(slow * 0.64),
      radius: 0.092,
      fx: (-2.55 - 0.60 * Math.sin(slow * 0.80)) * shearPush,
      fy: (-1.45 - 0.48 * Math.cos(slow * 0.70)) * bassLift,
      temp: 0.62 + bass * 0.35,
      dyeR: 1.68 * (0.85 + bass * 0.40),
      dyeG: 0.05,
      dyeB: 0.0,
      dyeA: 0.22,
      active: 1.0,
    });

    // Emitter 2: Lower-right warm pearl-ivory mineral cloud jet sweeping upward-left
    s.setEmitter(2, {
      x: 0.74 + 0.07 * Math.sin(slow * 0.68 + 2.4),
      y: 0.24 + 0.06 * Math.cos(slow * 0.55 + 0.7),
      radius: 0.088,
      fx: (-2.15 + 0.52 * Math.cos(slow * 0.90)) * shearPush,
      fy: (1.85 + 0.52 * Math.sin(slow * 0.66)) * bassLift,
      temp: 1.02 + mid * 0.45,
      dyeR: 0.14,
      dyeG: 1.48 * (0.78 + mid * 0.48),
      dyeB: 0.0,
      dyeA: 0.42 * (0.68 + high * 0.60),
      active: 1.0,
    });

    // Emitter 3: Upper-left pearl-ivory folding veil sweeping down-right into the ink core
    s.setEmitter(3, {
      x: 0.26 + 0.06 * Math.cos(slow * 0.60 + 3.8),
      y: 0.76 + 0.05 * Math.sin(slow * 0.52 + 1.4),
      radius: 0.084,
      fx: (2.05 + 0.48 * Math.sin(slow * 0.84)) * shearPush,
      fy: (-1.42 + 0.40 * Math.cos(slow * 0.72)) * bassLift,
      temp: 0.70 + mid * 0.38,
      dyeR: 0.20,
      dyeG: 1.35 * (0.75 + mid * 0.45),
      dyeB: 0.0,
      dyeA: 0.36,
      active: 1.0,
    });

    // Emitter 4: Central sweeping 24k metallic gold-leaf filament ribbon threading the main vortex shear
    const gx = 0.50 + 0.21 * Math.sin(slow * 0.88);
    const gy = 0.50 + 0.16 * Math.cos(slow * 1.12);
    s.setEmitter(4, {
      x: gx,
      y: gy,
      radius: 0.052,
      fx: Math.cos(slow * 1.12) * 2.45 * shearPush,
      fy: -Math.sin(slow * 0.88) * 2.10 * bassLift,
      temp: 0.88 + bass * 0.65,
      dyeR: 0.48,
      dyeG: 0.28,
      dyeB: 0.0,
      dyeA: 1.85 * (0.82 + bass * 0.42 + high * 0.52),
      active: 1.0,
    });

    // Emitter 5: Wide-wing secondary counter-rotating sumi & gold ribbon (keeps 21:9–32:9 wings rich!)
    s.setEmitter(5, {
      x: 0.12 + 0.76 * (0.5 + 0.5 * Math.sin(slow * 0.48)),
      y: 0.52 + 0.20 * Math.cos(slow * 0.56),
      radius: 0.074,
      fx: -Math.sin(slow * 0.48) * 1.95 * shearPush,
      fy: Math.cos(slow * 0.56) * 1.35 * bassLift,
      temp: 0.78,
      dyeR: 1.25,
      dyeG: 0.48,
      dyeB: 0.0,
      dyeA: 0.82 * (0.75 + high * 0.48),
      active: 0.95,
    });
  };

  // Full-viewport backlit museum optical-glass fluid vessel plane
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
      uniform float uIncandescence;
      uniform float uCoreFlash;
      uniform float uStageRig;
      uniform vec2 uHover;
      varying vec2 vUv;

      void main() {
        vec2 uv = vUv;
        vec2 centered = (uv - 0.5) * vec2(uAspect, 1.0);
        float rDist = length(centered);

        // Subtle optical glass-chamber edge refraction & mineral micro-grain
        vec4 sRaw = texture2D(uScalar, uv);
        vec4 nRaw = texture2D(uNormal, uv);
        vec3 N = normalize(nRaw.xyz * 2.0 - 1.0);
        float thickness = nRaw.w;

        // Micro-refraction through viscous glass fluid body
        vec2 refrUv = clamp(uv + N.xy * 0.0085, vec2(0.002), vec2(0.998));
        vec4 sc = mix(sRaw, texture2D(uScalar, refrUv), 0.55);

        float inkDens = clamp(sc.r, 0.0, 2.8);
        float pearlDens = clamp(sc.g, 0.0, 2.5);
        float shear = clamp(sc.b, 0.0, 2.5);
        float goldTracer = clamp(sc.a, 0.0, 2.8);

        // Fine procedural gold-leaf flake micro-texture advected along fluid normal
        vec4 flakeN = texture2D(uNoiseLut, uv * vec2(uAspect * 4.5, 4.5) + N.xy * 0.16 + vec2(uTime * 0.008, -uTime * 0.006));
        vec4 fineN = texture2D(uNoiseLut, uv * vec2(uAspect * 12.0, 12.0) - N.xy * 0.24);

        // 1. Backlit Studio Diffuser Glass Backdrop (varies cleanly across all 4 Stage Lighting Rigs!)
        vec3 bgCenter;
        vec3 bgEdge;
        vec3 keyDir;
        vec3 rimDir;
        vec3 keyColor;
        vec3 rimColor;

        if (uStageRig > 2.5) {
          // Rig 3: Mastering Blackout Darkroom — dramatic luminous rim on obsidian void
          bgCenter = vec3(0.085, 0.078, 0.082);
          bgEdge = vec3(0.010, 0.011, 0.015);
          keyDir = normalize(vec3(0.35 + uHover.x * 0.2, 0.65, 0.72));
          rimDir = normalize(vec3(-0.75, -0.35, 0.55));
          keyColor = vec3(1.12, 0.96, 0.72);
          rimColor = vec3(0.55, 0.62, 0.78);
        } else if (uStageRig > 1.5) {
          // Rig 2: Architectural Dual Rim — cool platinum silver left + warm champagne bronze right
          bgCenter = vec3(0.22, 0.24, 0.28);
          bgEdge = vec3(0.028, 0.036, 0.052);
          keyDir = normalize(vec3(0.68, 0.38, 0.62));
          rimDir = normalize(vec3(-0.78, 0.30, 0.54));
          keyColor = vec3(1.38, 0.94, 0.54);
          rimColor = vec3(0.58, 0.82, 1.22);
        } else if (uStageRig > 0.5) {
          // Rig 1: High-Contrast Gallery Spotlight Beam
          bgCenter = vec3(0.46, 0.40, 0.31);
          bgEdge = vec3(0.022, 0.024, 0.030);
          keyDir = normalize(vec3(-0.22 + uHover.x * 0.25, 0.78, 0.58));
          rimDir = normalize(vec3(0.62, -0.42, 0.66));
          keyColor = vec3(1.42, 1.26, 0.98);
          rimColor = vec3(0.85, 0.76, 0.64);
        } else {
          // Rig 0: Museum Studio Softbox Diffuser (rich warm parchment-alabaster -> smoked charcoal-slate glass)
          bgCenter = vec3(0.33, 0.295, 0.250);
          bgEdge = vec3(0.038, 0.038, 0.046);
          keyDir = normalize(vec3(-0.42 + uHover.x * 0.22, 0.64 - uHover.y * 0.16, 0.64));
          rimDir = normalize(vec3(0.65, -0.38, 0.65));
          keyColor = vec3(1.22, 1.12, 0.96);
          rimColor = vec3(0.76, 0.82, 0.92);
        }

        // Aspect-balanced radial softbox so 4:3 through 32:9 frames evenly without hard right-edge clip!
        vec2 normC = (uv - 0.5) * vec2(1.18, 1.12);
        float softbox = exp(-dot(normC, normC) * (uStageRig > 0.5 && uStageRig < 1.5 ? 2.45 : 1.48));
        vec3 backdrop = mix(bgEdge, bgCenter, clamp(softbox, 0.0, 1.0));
        // Subtle frosted-glass silk grain in the studio diffuser (using smooth FBM .r/.g, never Voronoi .b)
        backdrop *= (0.94 + 0.06 * (flakeN.r * 0.6 + fineN.g * 0.4));

        // 2. Beer-Lambert Optical Absorption through Obsidian Sumi-e Ink
        vec3 inkSigma = vec3(2.85, 3.05, 3.45);
        vec3 inkTrans = exp(-inkSigma * inkDens * 1.32);
        vec3 inkBodyCol = vec3(0.011, 0.012, 0.016);
        vec3 fluidCol = mix(inkBodyCol, backdrop, inkTrans);

        // 3. Sculpted 3D Pearl-Ivory Mineral Cloud Pigment (lit by normalFBO directional studio key & rim!)
        vec3 V = vec3(0.0, 0.0, 1.0);
        float NdotK = max(0.0, dot(N, keyDir));
        float NdotR = max(0.0, dot(N, rimDir));
        float fresnel = pow(max(0.0001, 1.0 - max(0.0, dot(N, V))), 2.4);

        float pearlAlpha = 1.0 - exp(-pearlDens * 1.45);
        vec3 pearlShadow = vec3(0.095, 0.092, 0.102);
        vec3 pearlLit = vec3(0.86, 0.81, 0.72) * (0.42 + 0.72 * NdotK) * keyColor
                      + vec3(0.58, 0.64, 0.72) * NdotR * rimColor * 0.36;
        vec3 pearlShade = mix(pearlShadow, pearlLit, clamp(0.28 + NdotK * 0.78 + thickness * 0.25, 0.0, 1.0));
        fluidCol = mix(fluidCol, pearlShade, pearlAlpha * 0.86);

        // Subtle wet specular sheen across thick ink & pearl vortices (sculpts 3D liquid volume!)
        vec3 Hk = normalize(keyDir + V);
        vec3 Hr = normalize(rimDir + V);
        float wetSpec = pow(max(0.0001, dot(N, Hk)), 34.0) * 0.30 + pow(max(0.0001, dot(N, Hr)), 22.0) * 0.14;
        float fluidPresence = clamp(inkDens + pearlDens + goldTracer, 0.0, 1.0);
        fluidCol += keyColor * wetSpec * fluidPresence * (0.55 + 0.45 * (1.0 - inkTrans.r));

        // 4. Suspended 24k Metallic Gold-Leaf Filaments along High-Vorticity Shear Interfaces!
        float shearRibbon = smoothstep(0.10, 0.75, shear) * smoothstep(0.06, 0.55, goldTracer + inkDens * 0.38);
        float veinMask = clamp(smoothstep(0.12, 0.85, goldTracer * (0.64 + 0.62 * flakeN.g)) + shearRibbon * 0.68, 0.0, 1.0);
        float leafSparkle = 0.60 + 0.82 * smoothstep(0.35, 0.84, fineN.r * 0.55 + flakeN.g * 0.45);

        vec3 goldBase = vec3(0.88, 0.62, 0.20);
        vec3 goldHighlight = vec3(1.75, 1.32, 0.54);
        float goldSpecK = pow(max(0.0001, dot(N, Hk)), 18.0);
        float goldSpecR = pow(max(0.0001, dot(N, Hr)), 14.0);
        float goldAniso = pow(max(0.0001, 1.0 - abs(dot(N, normalize(vec3(0.4, -0.7, 0.5))))), 2.8);

        vec3 goldCol = goldBase * (0.40 + 0.90 * NdotK + 0.36 * NdotR) * keyColor
                     + goldHighlight * (goldSpecK * 1.85 + goldSpecR * 0.92 + goldAniso * 0.54 + fresnel * 0.58) * leafSparkle;
        goldCol *= (0.98 + uIncandescence * 0.40 + uHigh * 0.36 + uCoreFlash * 0.44);

        fluidCol = mix(fluidCol, goldCol, clamp(veinMask * 0.92, 0.0, 0.95));
        fluidCol += vec3(2.15, 1.54, 0.58) * veinMask * (goldSpecK * 0.95 + fresnel * shearRibbon * 0.58) * (0.78 + uHigh * 0.78 + uCoreFlash * 0.65);

        // 5. Symmetrical Museum Optical-Glass Chamber Vignette (zero single-side clipping!)
        vec2 edgeUv = min(uv, 1.0 - uv);
        float glassBevel = smoothstep(0.0, 0.025, min(edgeUv.x, edgeUv.y));
        fluidCol *= (0.80 + 0.20 * glassBevel);

        gl_FragColor = vec4(max(vec3(0.0), fluidCol), 1.0);
      }
    `,
  }));

  const vesselMesh = new THREE.Mesh(vesselGeo, vesselMat);
  vesselMesh.position.set(0, 0, 0);
  vesselMesh.renderOrder = 0;
  scene.add(vesselMesh);

  // Subtle GPU-instanced suspended 24k metallic gold-dust micro-flecks drifting in 3D parallax depth
  const dustCount = 1600;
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
      uIncandescence: { value: 0.45 },
    },
    vertexShader: `
      attribute vec3 aPhase;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uHigh;
      varying float vTwinkle;
      void main() {
        vec3 p = position;
        float t = uTime * 0.14 * aPhase.y;
        p.x += sin(t + aPhase.x) * 0.75;
        p.y += cos(t * 0.85 + aPhase.x * 1.4) * 0.48;
        vTwinkle = 0.45 + 0.55 * sin(uTime * (1.2 + aPhase.y * 1.4) + aPhase.x * 5.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1.65 + aPhase.z * 1.35) * uPixelRatio * (14.0 / max(4.0, -mv.z)), 1.0, 5.5);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uHigh;
      uniform float uIncandescence;
      varying float vTwinkle;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 14.0);
        vec3 gold = vec3(1.55, 1.18, 0.48) * (0.55 + uHigh * 0.55 + uIncandescence * 0.32);
        float a = soft * vTwinkle * 0.42;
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
  let lastGain = 1.0;

  return {
    scaleTier: SCALE_TIERS.TIER_2_ATMOSPHERIC,
    vFovDeg: 40,
    initialTime: 4.0,
    exposure: 0.98,
    chromatic: 0.0008,
    vignette: 0.20,
    grain: 0.013,
    bloom: { threshold: 1.36, strength: 0.34, radius: 0.32 },
    cameraConfig: { baseDist: 16.0, heroHalfWidth: 10.0, margin: 1.0, minFactor: 1.0, maxFactor: 1.0 },

    warmup(ren, steps = 72, audioData = null, opts = {}) {
      if (!ren) return;
      const asp = Math.max(1.0, Math.min(3.6, Number(opts.aspect) || initAspect));
      solver.syncBudget(ren, {
        aspect: asp,
        qualityTier: opts.qualityTier ?? (options.qualityTier ?? 0),
        isSoftwareGl: opts.isSoftwareGl ?? Boolean(options.isSoftwareGl),
      });
      const baseBass = audioData?.bass ?? 0.52;
      const baseMid = audioData?.mid ?? 0.42;
      const baseHigh = audioData?.high ?? 0.35;
      solver.warmup(ren, steps, (s, i, total, t) => {
        const pulse = 0.85 + 0.28 * Math.sin(t * 2.2);
        configureInkEmitters(s, t + 1.5, baseBass * pulse, baseMid, baseHigh, 1.12);
      }, 1 / 42);
      vesselUniforms.uScalar.value = solver.scalarTexture;
      vesselUniforms.uNormal.value = solver.normalTexture;
      vesselUniforms.uCurl.value = solver.curlTexture;
    },

    update({ ballistics, camera, yaw, pitch, pixelRatio, aspect, stageRig = 0, ballisticsMode = 'precision', pointer = null }) {
      const b = ballistics;
      lastBass = b.bass;
      lastMid = b.mid;
      lastHigh = b.high;
      lastGain = fluidImpulseGain(ballisticsMode);

      // Fit optical glass plane cleanly to full perspective frustum (4:3 to 32:9 @ 5K, zero clipping!)
      const camZ = 16.0;
      camera.position.set(yaw * 0.45, pitch * 0.28, camZ);
      camera.lookAt(lookTarget);

      const vRad = THREE.MathUtils.degToRad(camera.fov || 40);
      const frustumH = 2.0 * Math.tan(vRad * 0.5) * camZ * 1.08;
      const frustumW = frustumH * Math.max(1.0, aspect || 16 / 9);
      vesselMesh.scale.set(frustumW, frustumH, 1);

      configureInkEmitters(solver, b.simTime, b.bass, b.mid, b.high, lastGain);

      // Live pointer drag wake smoothly stirs obsidian ink & 24k gold eddies
      if (pointer && pointer.active > 0.01) {
        const wakeForce = 22.0 * lastGain;
        solver.setPointerWake({
          x: pointer.u,
          y: pointer.v,
          dx: pointer.du * wakeForce,
          dy: pointer.dv * wakeForce,
          radius: 0.048,
          active: Math.min(1.0, pointer.active),
          dyeR: 0.35,
          dyeG: 0.22,
          dyeB: 0.0,
          dyeA: 0.95, // Pointer wake liberates shimmering 24k gold-leaf trails!
        });
      }

      solver.setDynamicParams({
        vorticityStrength: 17.5 + b.mid * 5.0 * lastGain,
        buoyancy: 0.28 + b.bass * 0.24 * lastGain,
      });

      vesselUniforms.uTime.value = b.simTime;
      vesselUniforms.uAspect.value = Math.max(1.0, aspect || 16 / 9);
      vesselUniforms.uBass.value = b.bass;
      vesselUniforms.uHigh.value = b.high;
      vesselUniforms.uIncandescence.value = b.incandescence;
      vesselUniforms.uCoreFlash.value = b.coreFlash;
      vesselUniforms.uStageRig.value = stageRig;
      vesselUniforms.uHover.value.set(yaw, pitch);

      dustMat.uniforms.uTime.value = b.simTime;
      dustMat.uniforms.uPixelRatio.value = pixelRatio;
      dustMat.uniforms.uHigh.value = b.high;
      dustMat.uniforms.uIncandescence.value = b.incandescence;

      return {
        shockStrength: 0.0,
        heatShimmer: 0.0,
      };
    },

    preRender(ren, _cam, { qualityTier = 0, isSoftwareGl = false, aspect = 16 / 9, dt = 1 / 60, time = 0 } = {}) {
      const reallocated = solver.syncBudget(ren, { aspect, qualityTier, isSoftwareGl });
      if (reallocated) {
        solver.warmup(ren, isSoftwareGl ? 56 : 72, (s, _i, _tot, t) => {
          configureInkEmitters(s, t + 1.5, Math.max(0.45, lastBass), Math.max(0.35, lastMid), Math.max(0.3, lastHigh), lastGain);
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
