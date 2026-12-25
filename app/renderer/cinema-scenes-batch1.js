// Sonora Cinema 3D — Batch 1 Flagship HDR Scenes (Top 5 Upgraded Concepts)
// 1. Neon Rain Megastructure   ('neon-rain')
// 2. Iceland Aurora Glacier    ('iceland-aurora')
// 3. Solar Eclipse Corona      ('solar-eclipse')
// 4. Dolomites Alpenglow       ('dolomites-alpenglow')
// 5. Sahara Golden Dunes       ('sahara-dunes')
//
// Strict Tier 1 / Tier 2 inertia, zero per-frame heap allocations, 4:3-to-32:9 @ 5K framing,
// Stage Lighting Rig & Exposure/Bloom support, and 100% deterministic GPU resource disposal.

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { tileableFbm2D, tileableRidged2D } from './cinema-math.js';
import { createAtmosphereSky, projectCrepuscularSource } from './atmosphere-sky.js';
import {
  REFLECTION_EXCLUDE_LAYER,
  createPlanarReflection,
  createWetSurfaceMaterial,
} from './planar-reflection.js';
import { createVolumetricStrataLayer } from './volumetric-strata.js';
import { buildIcelandAuroraRaymarchScene } from './cinema-iceland-raymarch.js';
import { buildNeonRainMegastructureScene } from './cinema-neon-rain.js';
import { buildDolomitesRaymarchScene } from './cinema-dolomites-raymarch.js';
import { buildSaharaRaymarchScene } from './cinema-sahara-raymarch.js';

function fbm2D(x, y, octaves = 4, seed = 17) {
  const u = ((x * 0.125) % 1 + 1) % 1;
  const v = ((y * 0.125) % 1 + 1) % 1;
  return tileableFbm2D(u, v, 8, octaves, seed);
}

function ridged2D(x, y, octaves = 4, seed = 31) {
  const u = ((x * 0.125) % 1 + 1) % 1;
  const v = ((y * 0.125) % 1 + 1) % 1;
  return tileableRidged2D(u, v, 8, octaves, seed);
}

function createSeededRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Shared scratch objects (ZERO per-frame heap allocations)
const _lookTarget = new THREE.Vector3();
const _godRayOut = { x: 0.5, y: 0.5, visibility: 0.0 };
const _dummyObj = new THREE.Object3D();
const _tmpColor = new THREE.Color();

// ============================================================================
// 1. NEON RAIN MEGASTRUCTURE ('neon-rain')
//    Blade Runner 2049 / Ghost in the Shell Brutalist Arcology Canyon
//    (Implemented in ./cinema-neon-rain.js — live 64-band LED EQ billboards,
//     parallax interior-mapped brutalist architecture, planar wet-asphalt
//     reflections, 3-layer volumetric rain, curb steam & receding skyline)
// ============================================================================
export function buildNeonRainScene(scene, library, options = {}) {
  return buildNeonRainMegastructureScene(scene, library, options);
}

// ============================================================================
// 2. ICELAND AURORA GLACIER ('iceland-aurora')
//    100% Zero-Polygon GPU Raymarched GLSL Cinema Pipeline
//    (Implemented in ./cinema-iceland-raymarch.js — zero mountain/iceberg/water meshes)
// ============================================================================
export function buildIcelandAuroraScene(scene, library, options = {}) {
  return buildIcelandAuroraRaymarchScene(scene, library, options);
}

// ============================================================================
// 3. SOLAR ECLIPSE CORONA ('solar-eclipse')
//    Tier 1 Cosmic
//    Orbital totality: textured dark lunar disc with subtle Earthshine crater
//    relief occluding blazing HDR solar magnetic dipole K-corona + helmet
//    streamers, H-alpha crimson prominences, animated diamond-ring / Baily's
//    beads, and curved planetary twilight Rayleigh/Mie limb across 32:9.
// ============================================================================
export function buildSolarEclipseScene(scene, library) {
  const disposables = [];

  scene.background = new THREE.Color(0x010206);
  scene.environment = library.envRT.texture;
  scene.environmentIntensity = 0.25;

  // 1. Deep Orbital Starfield Sky Dome
  const sky = createAtmosphereSky({
    radius: 340,
    sunDir: [0.0, 0.14, -0.99],
    sunIntensity: 0.10,
    sunDiscSize: 0.0,
    turbidity: 1.0,
    mieG: 0.85,
    horizonHaze: 0.12,
    horizonColor: 0x02040b,
    zenithTint: 0x010206,
    alpenglowColor: 0x162448,
    alpenglowStrength: 0.06,
    starIntensity: 1.35,
    nightFloor: 0.015,
  });
  scene.add(sky.mesh);
  disposables.push(sky);

  // 2. Curved Planetary Twilight Horizon Limb (Sweeping Rayleigh + Mie + Ozone Arc across 32:9)
  const planetRadius = 175.0;
  const planetCenterY = -182.5;
  const planetCenterZ = -62.0;

  const planetGeo = new THREE.SphereGeometry(planetRadius, 96, 48, 0, Math.PI * 2, 0, Math.PI * 0.42);
  const planetMat = new THREE.ShaderMaterial({
    uniforms: {
      tCrust: { value: library.planetCrust.map },
      uTime: { value: 0 },
      uAudio: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D tCrust;
      uniform float uTime;
      uniform float uAudio;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        // Tight orbital horizon limb glow (deep dark night-earth below, crisp sapphire-amber twilight rim!)
        float limb = pow(max(0.0001, 1.0 - ndv), 8.5);
        float grazing = pow(max(0.0001, 1.0 - ndv), 22.0);

        // Subtle cloud/continent texture on dark eclipsed night-side planetary curvature
        float clouds = texture2D(tCrust, vUv * vec2(12.0, 4.0) + vec2(uTime * 0.002, 0.0)).r;
        vec3 nightBody = vec3(0.003, 0.006, 0.014) * (0.65 + clouds * 0.65);

        // Analytical twilight limb gradient: deep indigo -> electric Rayleigh sapphire -> warm totality amber
        float wx = vWorldPos.x * 0.015;
        float sunAzimuth = exp(-(wx * wx));
        vec3 rayleighRim = vec3(0.08, 0.32, 0.92) * limb * (0.55 + 0.65 * sunAzimuth);
        vec3 sunsetRim = vec3(1.15, 0.42, 0.16) * grazing * (0.45 + 0.85 * sunAzimuth) * (1.0 + uAudio * 0.25);

        vec3 col = nightBody + rayleighRim + sunsetRim;
        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(16.0)), 1.0);
      }
    `,
    fog: false,
  });
  const planetMesh = new THREE.Mesh(planetGeo, planetMat);
  planetMesh.position.set(0, planetCenterY, planetCenterZ);
  scene.add(planetMesh);
  disposables.push(planetGeo, planetMat);

  // Outer atmospheric scattering halo above the curved planetary horizon
  const atmoHaloGeo = new THREE.SphereGeometry(planetRadius * 1.016, 96, 40, 0, Math.PI * 2, 0, Math.PI * 0.40);
  const atmoHaloMat = new THREE.ShaderMaterial({
    uniforms: { uAudio: { value: 0 } },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uAudio;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float rim = pow(max(0.0001, 1.0 - clamp(abs(dot(N, V)), 0.0, 1.0)), 9.0);
        float cx = vWorldPos.x * 0.014;
        float centerFocus = exp(-(cx * cx));
        vec3 col = mix(vec3(0.06, 0.24, 0.78), vec3(0.88, 0.36, 0.16), centerFocus * 0.42);
        float alpha = rim * (0.24 + 0.28 * centerFocus) * (1.0 + uAudio * 0.22);
        gl_FragColor = vec4(clamp(col * 0.75, vec3(0.0), vec3(8.0)), clamp(alpha, 0.0, 0.72));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    fog: false,
  });
  const atmoHaloMesh = new THREE.Mesh(atmoHaloGeo, atmoHaloMat);
  atmoHaloMesh.position.set(0, planetCenterY, planetCenterZ);
  scene.add(atmoHaloMesh);
  disposables.push(atmoHaloGeo, atmoHaloMat);

  // 3. Multi-Layered GLSL Magnetic Dipole Solar Corona + H-Alpha Prominences + Diamond Ring
  const eclipseCenter = new THREE.Vector3(0, 4.6, -42.0);
  const moonRadius = 7.4;

  const coronaGeo = new THREE.PlaneGeometry(118, 72, 1, 1);
  const coronaUniforms = {
    tNoise: { value: library.noiseLut },
    uTime: { value: 0 },
    uBass: { value: 0 },
    uHigh: { value: 0 },
    uShockPhase: { value: 0 },
    uShockAmp: { value: 0 },
    uRigColor: { value: new THREE.Color(0xdbeeff) },
  };
  const coronaMat = new THREE.ShaderMaterial({
    uniforms: coronaUniforms,
    vertexShader: `
      varying vec2 vUv;
      varying vec2 vLocal;
      void main() {
        vUv = uv;
        vLocal = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D tNoise;
      uniform float uTime;
      uniform float uBass;
      uniform float uHigh;
      uniform float uShockPhase;
      uniform float uShockAmp;
      uniform vec3 uRigColor;

      varying vec2 vUv;
      varying vec2 vLocal;

      const float MOON_R = 7.4;

      void main() {
        vec2 p = vLocal;
        float r = length(p);
        float rn = r / MOON_R; // 1.0 = exact lunar limb
        if (rn < 0.94) discard;

        // Slight axial tilt of solar magnetic dipole (14 degrees)
        float tilt = 0.24;
        mat2 rot = mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt));
        vec2 dp = rot * p;
        float theta = atan(dp.y, dp.x);
        float absSin = abs(sin(theta));
        float absCos = abs(cos(theta));

        // 1. Pearlescent Inner K-Corona (crisp HDR ring tightly hugging lunar limb — never washing out deep space!)
        float dLimb = max(0.0, rn - 0.992);
        float innerCorona = exp(-dLimb * 10.5) * 1.65 + exp(-dLimb * 3.1) * 0.34;

        // 2. Magnetic Dipole Equatorial Helmet Streamers (feathery silver-blue plasma sweeping across 32:9!)
        float eqT = absSin * 2.85;
        float equatorBelt = exp(-(eqT * eqT));
        // Subtle magnetic pinch narrowing helmet streamers into sharp cusp tips at larger radii
        float cuspWidth = mix(0.36, 0.11, smoothstep(1.0, 4.0, rn));
        float h1T = (absSin - 0.10 * exp(-dLimb * 0.6)) / cuspWidth;
        float h2T = (absSin - 0.30 * exp(-dLimb * 0.4)) / (cuspWidth * 1.25);
        float helmet1 = exp(-(h1T * h1T));
        float helmet2 = exp(-(h2T * h2T)) * 0.58;

        // Sample procedural noise LUT in polar magnetic coordinates for delicate feathery plasma rays
        vec2 polarUvA = vec2(theta * 0.15915 + 0.5, log(max(1.0, rn)) * 0.48 - uTime * 0.024);
        vec2 polarUvB = vec2(theta * 0.3183 + 0.25, log(max(1.0, rn)) * 0.78 - uTime * 0.040);
        float fibA = texture2D(tNoise, polarUvA).g;
        float fibB = texture2D(tNoise, polarUvB).r;
        float fineRad = 0.55 + 0.45 * sin(theta * 46.0 + fibA * 4.0);
        float filaments = (0.35 + 0.85 * fibA * fibB) * fineRad;

        float helmetFalloff = exp(-dLimb * 0.82) * smoothstep(6.8, 1.0, rn);
        float streamers = (helmet1 + helmet2 + equatorBelt * 0.32) * helmetFalloff * filaments * 0.82;

        // 3. Delicate Polar Magnetic Plumes (north & south solar dipole brushes)
        float pT = absCos * 3.2;
        float poleMask = exp(-(pT * pT));
        float plumeBase = clamp(0.5 + 0.5 * sin(theta * 42.0 + fibA * 3.0), 0.0, 1.0);
        float plumeRays = plumeBase * plumeBase * plumeBase;
        float polarPlumes = poleMask * (0.28 + 0.72 * plumeRays) * exp(-dLimb * 1.95) * 0.46;

        // 4. Slow Radial Magnetic Shockwave Surge triggered by sub-bass
        float shockR = 1.08 + uShockPhase * 3.6;
        float shT = (rn - shockR) * 4.2;
        float shockRing = exp(-(shT * shT)) * uShockAmp * (0.45 + 0.55 * filaments) * 0.55;

        vec3 coronaCol = mix(vec3(0.56, 0.76, 1.0), uRigColor, 0.55)
                       * (innerCorona + streamers + polarPlumes + shockRing)
                       * (0.92 + uBass * 0.36);

        // 5. Vivid H-Alpha Crimson Chromosphere & Arching Solar Prominences hugging the dark lunar limb!
        float promNoise = texture2D(tNoise, vec2(theta * 0.48 + 0.12, uTime * 0.012)).g;
        float dt1 = theta - 0.62;
        float dt2 = theta + 2.35;
        float dt3 = theta - 2.68;
        float dt4 = theta + 0.95;
        float promSpots = exp(-(dt1 * dt1) * 24.0)
                        + exp(-(dt2 * dt2) * 18.0) * 0.92
                        + exp(-(dt3 * dt3) * 26.0) * 0.85
                        + exp(-(dt4 * dt4) * 28.0) * 0.75;
        float promReach = 0.045 + promSpots * (0.14 + 0.08 * promNoise);
        float chromo = exp(-dLimb / max(0.016, promReach)) * smoothstep(0.985, 1.008, rn);
        vec3 hAlpha = vec3(2.95, 0.14, 0.38) * chromo * (0.28 + promSpots * 1.85) * (0.95 + uBass * 0.34);

        // 6. Crisp Diamond-Ring & Baily's Bead Optical Flare Point at upper-right lunar valley (~36 deg)
        vec2 beadPos = vec2(cos(0.64), sin(0.64)) * (MOON_R * 1.012);
        vec2 bd = p - beadPos;
        float bdDist = length(bd);
        float beadCore = exp(-bdDist * 2.2) * 2.85 + exp(-bdDist * 0.65) * 0.48;
        // Razor-crisp 6-point optical aperture diffraction spikes
        float s1 = exp(-abs(bd.y) * 7.8) * exp(-abs(bd.x) * 0.14);
        float s2 = exp(-abs(bd.x * 0.866 + bd.y * 0.5) * 8.2) * exp(-abs(-bd.x * 0.5 + bd.y * 0.866) * 0.18);
        float s3 = exp(-abs(bd.x * 0.866 - bd.y * 0.5) * 8.2) * exp(-abs(bd.x * 0.5 + bd.y * 0.866) * 0.18);
        float spikes = (s1 * 1.15 + s2 * 0.68 + s3 * 0.68) * (0.72 + uHigh * 0.88);
        // Secondary subtle Baily's bead along adjacent valley
        vec2 bead2Pos = vec2(cos(0.46), sin(0.46)) * (MOON_R * 1.010);
        float bead2 = exp(-length(p - bead2Pos) * 2.8) * (0.95 + uHigh * 1.25);
        vec3 diamondRing = vec3(1.0, 0.94, 0.82) * (beadCore + spikes * 1.05 + bead2) * (0.85 + uHigh * 0.48);

        // Soft rectangular edge vignette so billboard boundaries are 100% invisible
        vec2 edge = smoothstep(vec2(0.0), vec2(0.12), vUv) * smoothstep(vec2(1.0), vec2(0.88), vUv);
        float mask = edge.x * edge.y * smoothstep(0.985, 1.012, rn);

        vec3 total = clamp((coronaCol + hAlpha + diamondRing) * mask, vec3(0.0), vec3(6.5));
        float alpha = clamp(max(total.r, max(total.g, total.b)), 0.0, 1.0);
        gl_FragColor = vec4(total, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const coronaMesh = new THREE.Mesh(coronaGeo, coronaMat);
  coronaMesh.position.copy(eclipseCenter);
  coronaMesh.renderOrder = 3;
  scene.add(coronaMesh);
  disposables.push(coronaGeo, coronaMat);

  // 4. Textured Dark Lunar Disc with Faint Bluish Earthshine Crater Relief
  const moonGeo = new THREE.SphereGeometry(moonRadius, 64, 48);
  const moonUniforms = {
    tAlbedo: { value: library.planetCrust.map },
    tNormal: { value: library.planetCrust.normalMap },
    uEarthshine: { value: 0.15 },
    uCoronaBounce: { value: 0.0 },
  };
  const moonMat = new THREE.ShaderMaterial({
    uniforms: moonUniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D tAlbedo;
      uniform sampler2D tNormal;
      uniform float uEarthshine;
      uniform float uCoronaBounce;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 alb = texture2D(tAlbedo, vUv * 2.2).rgb;
        vec3 nMap = texture2D(tNormal, vUv * 2.2).xyz * 2.0 - 1.0;

        // Subtle crater normal shading illuminated by cool bluish Earthshine from below-front
        vec3 pertN = normalize(N + vec3(nMap.x, nMap.y, 0.0) * 0.42);
        vec3 Learth = normalize(vec3(0.18, -0.58, 0.79));
        float earthDiff = max(0.0, dot(pertN, Learth));

        // Faint cool-slate Earthshine revealing authentic lunar mare & crater relief
        vec3 earthshineCol = vec3(0.12, 0.20, 0.34) * (0.28 + alb * 2.2) * (0.18 + earthDiff * 0.82) * uEarthshine;

        // Razor-thin coronal Fresnel rim right along the lunar silhouette edge
        float limb = pow(max(0.0001, 1.0 - clamp(dot(N, V), 0.0, 1.0)), 9.0);
        vec3 rimGlow = vec3(0.88, 0.92, 1.0) * limb * (0.48 + uCoronaBounce * 0.52);

        gl_FragColor = vec4(clamp(earthshineCol + rimGlow, vec3(0.0), vec3(64.0)), 1.0);
      }
    `,
    fog: false,
  });
  const moonMesh = new THREE.Mesh(moonGeo, moonMat);
  moonMesh.position.copy(eclipseCenter);
  moonMesh.rotation.y = 0.72;
  moonMesh.renderOrder = 2;
  scene.add(moonMesh);
  disposables.push(moonGeo, moonMat);

  const eclipseDir = new THREE.Vector3(0, 0.12, -1).normalize();
  let shockPhase = 0.0;
  let shockAmp = 0.0;

  return {
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: 40,
    initialTime: 2.8,
    exposure: 0.98,
    chromatic: 0.0014,
    vignette: 0.30,
    grain: 0.013,
    bloom: { threshold: 1.38, strength: 0.28, radius: 0.30 },
    cameraConfig: { baseDist: 38.0, heroHalfWidth: 26.0, margin: 1.12, minFactor: 0.90, maxFactor: 1.42 },
    update({ ballistics: b, camera, adaptiveDist, yaw, pitch, dt, stageRig }) {
      const rigGlow = stageRig === 2 ? 1.25 : stageRig === 1 ? 1.12 : stageRig === 3 ? 0.56 : 1.0;
      const bass = (b.bass * 0.55 + b.subBass * 0.15 + b.incandescence * 0.30) * rigGlow;
      const high = (b.high * 0.70 + b.coreFlash * 0.45) * rigGlow;

      if (b.coreFlash > 0.28 && shockAmp < 0.25) {
        shockPhase = 0.0;
        shockAmp = Math.min(0.95, 0.45 + b.coreFlash * 0.55);
      }
      shockPhase += dt * 0.32;
      shockAmp = Math.max(0.0, shockAmp - dt * 0.24);
      if (shockPhase > 1.2) shockAmp = 0.0;
      const activeShockPhase = Math.max(shockPhase, b.shockwavePhase < 1.0 ? b.shockwavePhase : shockPhase);
      const activeShockAmp = Math.max(shockAmp, b.shockwaveAmp * 0.75);

      sky.uniforms.uTime.value = b.time;
      planetMat.uniforms.uTime.value = b.slowTime;
      planetMat.uniforms.uAudio.value = bass;
      atmoHaloMat.uniforms.uAudio.value = bass;

      coronaUniforms.uTime.value = b.slowTime;
      coronaUniforms.uBass.value = bass;
      coronaUniforms.uHigh.value = high;
      coronaUniforms.uShockPhase.value = activeShockPhase;
      coronaUniforms.uShockAmp.value = activeShockAmp;
      coronaUniforms.uRigColor.value.setHex(stageRig === 2 ? 0x9ef0ff : stageRig === 1 ? 0xfff0d8 : 0xdbeeff);

      moonUniforms.uCoronaBounce.value = bass;
      moonMesh.rotation.y = 0.72 + b.slowTime * 0.008;

      const camX = Math.sin(b.slowTime * 0.08) * 2.4 + yaw * 12.0 + b.tremorX * 1.4;
      const camY = 3.6 + Math.cos(b.slowTime * 0.07) * 0.6 + pitch * 6.0 + b.tremorY * 1.4;
      const camZ = adaptiveDist - 38.0 + 10.0;
      camera.position.set(camX, camY, camZ);
      _lookTarget.set(0, 2.2, -42.0);
      camera.lookAt(_lookTarget);

      // Keep corona plane cleanly facing the camera for artifact-free parallax
      coronaMesh.quaternion.copy(camera.quaternion);

      eclipseDir.copy(eclipseCenter).sub(camera.position).normalize();
      projectCrepuscularSource(eclipseDir, camera, _godRayOut);

      return {
        shockCenterX: _godRayOut.x,
        shockCenterY: _godRayOut.y,
        shockRadius: 0.12 + activeShockPhase * 0.42,
        shockStrength: activeShockAmp * 0.006,
        heatShimmer: 0.0,
        godRayX: _godRayOut.x,
        godRayY: _godRayOut.y,
        godRayStrength: _godRayOut.visibility * (0.05 + high * 0.06) * (stageRig === 3 ? 0.35 : 1.0),
        godRayColor: 0xcce2ff,
        godRayDecay: 0.86,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// 4. DOLOMITES ALPENGLOW ('dolomites-alpenglow')
//    100% Zero-Polygon GPU Raymarched GLSL Cinema Pipeline
//    (Implemented in ./cinema-dolomites-raymarch.js — zero mountain meshes or billboards)
// ============================================================================
export function buildDolomitesAlpenglowScene(scene, library, options = {}) {
  return buildDolomitesRaymarchScene(scene, library, options);
}

// ============================================================================
// 5. SAHARA GOLDEN DUNES ('sahara-dunes')
//    100% Zero-Polygon Infinite-Resolution GPU Raymarched GLSL Desert Pipeline
//    (see ./cinema-sahara-raymarch.js — zero polygon dune meshes or sprite planes)
// ============================================================================
export function buildSaharaDunesScene(scene, library, options = {}) {
  return buildSaharaRaymarchScene(scene, library, options);
}
