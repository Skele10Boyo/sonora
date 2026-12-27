// Sonora Cinema 3D — Active Showcase Scene Registry (21 Active Flagships, 0 Archive)

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SCALE_TIERS } from './audio-ballistics.js';
import { createDeepStarfield } from './cinema-particles.js';
import { getSdkCinemaBuilder } from './preset-sdk.js';
import { buildSonyTurntableScene } from './cinema-sony-turntable.js';
import { buildFerrofluidCrownScene } from './cinema-scenes-active-legacy.js';
import {
  buildKineticCurlAcceleratorScene,
  buildCymaticFerrofluidPlateScene,
  buildDeepWebLaserMatrixScene,
  buildIkedaAcousticPyroScene,
  buildVectorHorizonHighwayScene,
} from './cinema-scenes-kinetic.js';
import {
  buildWellenwanneCausticsScene,
  buildXyVectorOscilloscopeScene,
  buildSynchromyLightOrganScene,
  buildChromesthesiaGlassHarpScene,
  buildHokusaiWoodblockCrestScene,
  buildWylandAbyssalCausticsScene,
  buildKurokawaUnfoldNebulaScene,
  buildBiophonySpectralTapestryScene,
  buildSkunkworksMachPlumeScene,
  buildLozanoVoiceArrayScene,
  buildIkedaTestPatternScene,
  buildHenkeEquationManifoldScene,
  buildVogelSonicSculptureScene,
} from './cinema-scenes-soundart.js';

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

// ============================================================================
// SUPERNOVA SHOCKWAVE & PULSAR NEBULA (`cin3d-supernova-pulsar`)
// 64-Step Volumetric Raymarch (28 soft) + 160,000 Relativistic Accretion/Jet
// Particles (16,000 soft) + Volumetric Magnetic Field Ribbons + Stationary Lock
// ============================================================================
function buildSupernovaPulsarScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);

  scene.background = new THREE.Color(0x010205);
  scene.fog = null;
  if (library?.envRT?.texture) scene.environment = library.envRT.texture;

  // 1. Pitch-Black Astronomical Deep-Space Backdrop + Subtle Faint Galactic Dust
  const bgGeo = track(new THREE.SphereGeometry(280, 48, 32));
  const bgMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uNoiseLut: { value: library.noiseLut },
      uCoreFlash: { value: 0.0 },
    },
    vertexShader: `
      out vec3 vDir;
      void main() {
        vDir = position / max(1e-4, length(position));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D uNoiseLut;
      uniform float uCoreFlash;
      in vec3 vDir;
      out vec4 fragColor;
      void main() {
        vec3 d = vDir / max(1e-4, length(vDir));
        vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, d.y * 0.5 + 0.5);
        vec4 n1 = texture(uNoiseLut, uv * vec2(2.6, 1.8));
        vec4 n2 = texture(uNoiseLut, uv * vec2(5.2, 3.4) + vec2(0.37, 0.19));
        vec3 base = vec3(0.0014, 0.0020, 0.0056);
        float band = exp(-abs(d.y * 0.85 + d.x * 0.25) * 4.2);
        vec3 dust = mix(vec3(0.008, 0.004, 0.014), vec3(0.004, 0.011, 0.022), n1.g);
        vec3 col = base + dust * (0.22 + n1.r * 0.35 + n2.g * 0.25) * (0.35 + band * 0.85) * (1.0 + uCoreFlash * 0.18);
        fragColor = vec4(clamp(col, vec3(0.0), vec3(4.0)), 1.0);
      }
    `,
  }));
  const bgMesh = new THREE.Mesh(bgGeo, bgMat);
  bgMesh.userData.aovHideInGeoPass = true;
  scene.add(bgMesh);

  const stars = track(createDeepStarfield({ count: isSoft ? 3600 : 12000, radius: 242, galaxyTilt: -0.30 }));
  stars.mesh.userData.aovHideInGeoPass = true;
  scene.add(stars.mesh);

  // Stationary tilted pulsar reference frame (internal accretion/jets animate in GLSL!)
  const pulsarGroup = new THREE.Group();
  pulsarGroup.rotation.set(0.32, 0.0, -0.38);
  scene.add(pulsarGroup);

  const coreAnchorGeo = track(new THREE.IcosahedronGeometry(0.34, 3));
  const coreAnchorMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      out vec4 fragColor;
      void main() {
        fragColor = vec4(2.4, 2.8, 3.6, 1.0);
      }
    `,
  }));
  pulsarGroup.add(new THREE.Mesh(coreAnchorGeo, coreAnchorMat));

  // 2. 64-Step Volumetric Raymarched Supernova Remnant, Accretion Disk & Helical Bipolar Jets
  const raySteps = isSoft ? 28 : 64;
  const volBoxGeo = track(new THREE.BoxGeometry(28.0, 26.0, 26.0));
  pulsarGroup.updateMatrixWorld(true);
  const invPulsarMat = new THREE.Matrix4().copy(pulsarGroup.matrixWorld).invert();
  const volMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uSlowTime: { value: 0.0 },
      uCoreFlash: { value: 0.25 },
      uIncandescence: { value: 0.5 },
      uShockRadius: { value: 5.5 },
      uShockAmp: { value: 0.45 },
      uSpectralCentroid: { value: 0.45 },
      uInvPulsarMat: { value: invPulsarMat.clone() },
      uNoiseLut: { value: library.noiseLut },
    },
    vertexShader: `
      out vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uSlowTime;
      uniform float uCoreFlash;
      uniform float uIncandescence;
      uniform float uShockRadius;
      uniform float uShockAmp;
      uniform float uSpectralCentroid;
      uniform mat4 uInvPulsarMat;
      uniform sampler2D uNoiseLut;
      in vec3 vWorldPos;
      out vec4 fragColor;

      float sqr(float x) { return x * x; }
      float safePow(float x, float y) { return pow(max(1e-5, x), y); }
      vec3 safeNorm(vec3 v) { return v / max(1e-5, length(v)); }

      float gyroid(vec3 p) { return dot(sin(p), cos(p.yzx)); }

      float sample3D(vec3 p) {
        vec3 s = p * 0.12;
        float iz = floor(s.z * 8.0);
        float fz = fract(s.z * 8.0);
        vec2 uv0 = s.xy + vec2(iz * 0.1731, iz * 0.3173);
        vec2 uv1 = s.xy + vec2((iz + 1.0) * 0.1731, (iz + 1.0) * 0.3173);
        vec2 a = texture(uNoiseLut, uv0).rg;
        vec2 b = texture(uNoiseLut, uv1).rg;
        return mix(mix(a.r, b.r, fz), mix(a.g, b.g, fz), 0.36);
      }

      vec2 rayEllipsoid(vec3 ro, vec3 rd, vec3 rad) {
        vec3 o = ro / rad;
        vec3 d = rd / rad;
        float a = dot(d, d);
        float b = dot(o, d);
        float c = dot(o, o) - 1.0;
        float disc = b * b - a * c;
        if (disc < 0.0) return vec2(1.0, -1.0);
        float sq = sqrt(max(0.0, disc));
        float invA = 1.0 / max(1e-5, a);
        return vec2((-b - sq) * invA, (-b + sq) * invA);
      }

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      void main() {
        vec3 ro = (uInvPulsarMat * vec4(cameraPosition, 1.0)).xyz;
        vec3 hitLocal = (uInvPulsarMat * vec4(vWorldPos, 1.0)).xyz;
        vec3 rd = safeNorm(hitLocal - ro);

        vec3 boundRad = vec3(13.2, 12.6, 12.2);
        vec2 span = rayEllipsoid(ro, rd, boundRad);
        if (span.y <= max(0.0, span.x)) discard;

        float tStart = max(0.0, span.x);
        float tEnd = span.y;
        float marchLen = tEnd - tStart;
        const int STEPS = ${raySteps};
        float dt = marchLen / float(STEPS);
        float jitter = hash12(gl_FragCoord.xy + fract(uTime * 1.7) * 53.0);

        vec3 accum = vec3(0.0);
        float trans = 1.0;

        vec3 cSynchInner = vec3(0.18, 0.62, 1.42);
        vec3 cOIII       = vec3(0.05, 0.88, 1.04);
        vec3 cHaCrimson  = vec3(1.32, 0.14, 0.28);
        vec3 cGoldDust   = vec3(1.28, 0.64, 0.14);
        vec3 cJetCore    = vec3(0.68, 1.18, 2.05);
        vec3 cJetRim     = vec3(0.38, 0.24, 1.38);

        float powerScale = 0.76 + uIncandescence * 0.28 + uCoreFlash * 0.34;
        float rotA = uSlowTime * 0.16;
        float cR = cos(rotA), sR = sin(rotA);

        for (int i = 0; i < STEPS; i++) {
          float t = tStart + (float(i) + jitter) * dt;
          vec3 pRaw = ro + rd * t;
          // Internal swirl rotation without rotating root group
          vec3 p = vec3(pRaw.x * cR - pRaw.z * sR, pRaw.y, pRaw.x * sR + pRaw.z * cR);

          vec3 q = p * vec3(0.76, 1.08, 0.94);
          float r = length(q);
          float rXZ = length(p.xz);
          float ay = abs(p.y);

          if (r > 1.0 && r < 10.6) {
            vec3 flowP = q * 0.52 + vec3(uSlowTime * 0.05, -uSlowTime * 0.04, uSlowTime * 0.03);
            vec3 warp = vec3(
              gyroid(flowP * 0.95),
              gyroid(flowP * 0.95 + vec3(2.3, -1.7, 1.1)),
              gyroid(flowP * 0.95 + vec3(-1.4, 2.6, -2.1))
            ) * 1.15;

            vec3 wp = (q + warp) * 0.68;
            float g1 = gyroid(wp);
            float g2 = gyroid(wp * 1.92 + vec3(3.1, -2.4, 1.7));
            float nFine = sample3D(wp * 1.6);

            float rWarped = r + g1 * 1.45 + g2 * 0.65;
            float sheetA = exp(-abs(g1) * 5.8);
            float sheetB = exp(-abs(g2) * 7.2);
            float vein = sheetA * sheetB * 1.85 + sheetA * 0.32 * smoothstep(0.36, 0.74, nFine);
            float wisp = smoothstep(0.46, 0.84, nFine) * sheetA * 0.42;

            float outerFade = 1.0 - smoothstep(6.8, 10.2, r);
            float synchEnv = exp(-sqr(rWarped - 2.6) * 0.36) * smoothstep(0.9, 1.9, r);
            float oiiiEnv  = exp(-sqr(rWarped - 4.7) * 0.22) * outerFade;
            float haEnv    = exp(-sqr(rWarped - 6.6) * 0.14) * outerFade;

            float shockExcite = exp(-sqr((rWarped - uShockRadius) * 0.72)) * uShockAmp;

            float synchD = synchEnv * (0.12 + vein * 0.85 + wisp * 0.45);
            float oiiiD  = oiiiEnv * (vein * 1.15 + wisp * 0.35);
            float haD    = haEnv * (vein * 1.32 + sheetB * 0.24 * smoothstep(0.42, 0.78, nFine));
            float goldMix = smoothstep(0.44, 0.74, nFine);

            vec3 nebCol = cSynchInner * synchD * (0.78 + uIncandescence * 0.32)
                        + cOIII * oiiiD * (0.88 + uSpectralCentroid * 0.30)
                        + mix(cHaCrimson, cGoldDust, goldMix) * haD * 0.96;

            vec3 shockTint = mix(vec3(0.38, 1.15, 1.95), vec3(1.65, 1.02, 0.38), haEnv * 0.75);
            nebCol += shockTint * (vein + 0.08) * shockExcite * 0.65;

            float coreLit = 1.0 + (uCoreFlash * 0.85) / (1.0 + sqr(r) * 0.14);
            float dens = (synchD + oiiiD + haD) * 0.18;
            accum += nebCol * coreLit * (dt * 0.068) * trans;
            trans *= exp(-dens * dt * 0.24);
          }

          float diskThick = 0.09 + rXZ * 0.062;
          if (rXZ > 0.38 && rXZ < 5.2 && ay < diskThick * 3.4) {
            float ang = atan(p.z, p.x);
            float logR = log(max(0.32, rXZ));
            float spiralPhase = ang + 3.15 * logR - uTime * (0.95 / (0.55 + rXZ * 0.28));
            vec2 shearUv = vec2(spiralPhase * 0.159155, logR * 0.56 - uTime * 0.045);
            float wispA = texture(uNoiseLut, shearUv * vec2(2.0, 2.8)).r;
            float wispB = texture(uNoiseLut, shearUv * vec2(4.0, 4.4) + vec2(0.41, -0.27)).g;
            float silkyFlow = 0.18 + 0.82 * smoothstep(0.28, 0.78, wispA * 0.62 + wispB * 0.38);

            float vFall = exp(-sqr(ay) / max(0.01, sqr(diskThick)));
            float rInner = smoothstep(0.38, 0.88, rXZ);
            float rOuter = exp(-max(0.0, rXZ - 1.15) * 0.68);
            float doppler = 0.78 + 0.36 * sin(ang - 0.65);

            float diskDens = vFall * rInner * rOuter * silkyFlow * doppler;
            float hotFrac = exp(-max(0.0, rXZ - 0.55) * 0.82);
            vec3 diskCol = mix(
              mix(vec3(0.24, 0.58, 1.48), vec3(1.22, 0.42, 0.78), smoothstep(1.8, 4.2, rXZ)),
              vec3(1.55, 1.85, 2.35),
              hotFrac
            );
            accum += diskCol * diskDens * powerScale * (dt * 0.28) * trans;
          }

          if (ay > 0.32 && ay < 11.8) {
            float jetR = 0.10 + 0.036 * safePow(ay, 1.14);
            if (rXZ < jetR * 4.2) {
              float ang = atan(p.z, p.x);
              float sgnY = p.y >= 0.0 ? 1.0 : -1.0;

              float helixPhase = 2.0 * ang - sgnY * ay * 1.45 + uTime * 2.2;
              float helixPinch = 0.52 + 0.48 * cos(helixPhase);
              float helixOffset = 0.24 * jetR * sin(helixPhase * 0.5);
              float radialDist = abs(rXZ - abs(helixOffset));

              float spine = exp(-sqr(radialDist) / max(0.004, sqr(jetR) * 0.30));
              float sheath = exp(-sqr(rXZ) / max(0.014, sqr(jetR) * 1.9));

              float knotWave = 0.5 + 0.5 * sin(ay * 1.45 - uTime * 3.1 + uShockRadius * 0.22);
              float knots = safePow(knotWave, 6.0) * (0.55 + uCoreFlash * 1.05);

              float longFade = smoothstep(0.32, 1.05, ay) * exp(-ay * 0.16);
              vec3 jetCol = cJetCore * spine * (0.78 + helixPinch * 0.58 + knots * 1.35)
                          + cJetRim * sheath * (0.28 + 0.22 * helixPinch);
              accum += jetCol * longFade * (0.68 + uIncandescence * 0.34 + uCoreFlash * 0.65) * (dt * 0.30) * trans;
            }
          }

          if (trans < 0.06) break;
        }

        float tClosest = max(0.0, -dot(ro, rd));
        vec3 pClosest = ro + rd * tClosest;
        float dCore = length(pClosest);
        float coreTight = 1.0 / (0.012 + sqr(dCore) * 38.0);
        float coreCorona = exp(-dCore * 2.65) * 0.48 + exp(-dCore * 0.95) * 0.12;
        float spikeA = exp(-abs(pClosest.x) * 14.5) * exp(-dCore * 0.92);
        float spikeB = exp(-abs(pClosest.y) * 14.5) * exp(-dCore * 0.92);
        float spikes = (spikeA + spikeB) * 0.24 * (0.65 + uCoreFlash * 0.65);

        vec3 pulsarCoreCol = vec3(1.45, 1.85, 2.65) * coreTight * (0.52 + uIncandescence * 0.22 + uCoreFlash * 0.42)
                           + vec3(0.36, 0.88, 1.75) * coreCorona * (0.72 + uCoreFlash * 0.42)
                           + vec3(1.15, 1.52, 2.25) * spikes;

        vec3 finalRgb = clamp(accum + pulsarCoreCol, vec3(0.0), vec3(18.0));
        float outA = clamp(max(finalRgb.r, max(finalRgb.g, finalRgb.b)), 0.0, 1.0);
        fragColor = vec4(finalRgb, outA);
      }
    `,
  }));
  const volBox = new THREE.Mesh(volBoxGeo, volMat);
  volBox.frustumCulled = false;
  volBox.userData.aovHideInGeoPass = true;
  pulsarGroup.add(volBox);

  // 3. Unleashed 160,000 (16,000 soft) Relativistic Accretion & Bipolar Jet Particles
  const PARTICLE_COUNT = isSoft ? 16000 : 160000;
  const pPos = new Float32Array(PARTICLE_COUNT * 3);
  const pSeed = new Float32Array(PARTICLE_COUNT * 4);
  const pRng = mulberry32(81929);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    pPos[i * 3] = 0; pPos[i * 3 + 1] = 0; pPos[i * 3 + 2] = 0;
    pSeed[i * 4] = pRng(); // species (<0.55 accretion, <0.82 helical jets, >=0.82 outer filament halo)
    pSeed[i * 4 + 1] = pRng() * Math.PI * 2;
    pSeed[i * 4 + 2] = pRng();
    pSeed[i * 4 + 3] = pRng();
  }
  const pGeo = track(new THREE.BufferGeometry());
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('aSeed', new THREE.BufferAttribute(pSeed, 4));
  const pMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uCoreFlash: { value: 0.2 },
      uIncandescence: { value: 0.45 },
      uShockRadius: { value: 5.5 },
      uPixelRatio: { value: 1 },
      uIsSoft: { value: isSoft ? 1.0 : 0.0 },
    },
    vertexShader: `
      in vec4 aSeed;
      uniform float uTime;
      uniform float uCoreFlash;
      uniform float uIncandescence;
      uniform float uShockRadius;
      uniform float uPixelRatio;
      out vec3 vColor;
      out float vAlpha;
      float sqr(float x) { return x * x; }
      float safePow(float x, float y) { return pow(max(1e-5, x), y); }
      void main() {
        float sp = aSeed.x;
        float phi0 = aSeed.y;
        float u = aSeed.z;
        float v = aSeed.w;
        vec3 p;
        vec3 col;
        float a;

        if (sp < 0.56) {
          // Relativistic Keplerian accretion disk swarm
          float rad = 0.85 + safePow(u, 0.82) * 5.8;
          float ang = phi0 + uTime * (1.85 / (0.48 + rad * 0.32)) + rad * 1.45;
          float y = (v - 0.5) * (0.14 + rad * 0.095);
          p = vec3(cos(ang) * rad, y, sin(ang) * rad);
          float doppler = 0.72 + 0.45 * sin(ang - 0.65);
          col = mix(vec3(0.24, 0.72, 1.55), vec3(1.55, 0.62, 0.28), smoothstep(1.4, 5.8, rad)) * doppler;
          col = mix(col, vec3(1.35, 1.75, 2.45), exp(-max(0.0, rad - 0.8) * 1.1));
          a = 0.45 + 0.55 * (1.0 - smoothstep(4.2, 6.6, rad));
        } else if (sp < 0.84) {
          // Magnetically collimated helical bipolar relativistic jets
          float sgn = v > 0.5 ? 1.0 : -1.0;
          float dist = fract(u + uTime * (0.28 + 0.22 * fract(v * 7.3))) * 11.4 + 0.45;
          float jetR = (0.09 + 0.038 * safePow(dist, 1.12)) * (0.35 + 0.95 * fract(v * 13.1));
          float helix = phi0 - sgn * dist * 1.5 + uTime * 2.6;
          p = vec3(cos(helix) * jetR, sgn * dist, sin(helix) * jetR);
          col = mix(vec3(0.42, 0.28, 1.55), vec3(0.68, 1.28, 2.25), 0.5 + 0.5 * cos(dist * 1.4));
          a = smoothstep(0.45, 1.2, dist) * exp(-dist * 0.14) * (0.65 + uCoreFlash * 0.85);
        } else {
          // Outer filament halo particles excited by expanding shockwave
          float rad = 3.2 + u * 6.8;
          float theta = phi0 + uTime * 0.05;
          float elev = (v - 0.5) * 2.2;
          p = vec3(cos(theta) * cos(elev) * rad * 1.18, sin(elev) * rad * 0.85, sin(theta) * cos(elev) * rad);
          float shockHit = exp(-sqr((rad - uShockRadius) * 0.72));
          col = mix(vec3(0.08, 0.82, 1.18), vec3(1.42, 0.36, 0.32), fract(v * 5.7));
          col += vec3(1.1, 1.45, 1.95) * shockHit * 0.9;
          a = (0.22 + 0.65 * shockHit) * (1.0 - smoothstep(7.5, 10.2, rad));
        }

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float zDist = max(2.0, -mv.z);
        gl_PointSize = clamp((10.5 + v * 12.0 + uCoreFlash * 6.0) * uPixelRatio / zDist, 0.8, 3.2);
        vColor = col;
        vAlpha = a * (0.55 + uIncandescence * 0.45);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      in vec3 vColor;
      in float vAlpha;
      uniform float uIsSoft;
      out vec4 fragColor;
      float sqr(float x) { return x * x; }
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float core = exp(-(sqr(c.x) + sqr(c.y)) * 22.0);
        float norm = uIsSoft > 0.5 ? 0.36 : 0.11;
        fragColor = vec4(clamp(vColor * core * vAlpha * norm, vec3(0.0), vec3(3.0)), 1.0);
      }
    `,
  }));
  const particlePoints = new THREE.Points(pGeo, pMat);
  particlePoints.frustumCulled = false;
  pulsarGroup.add(particlePoints);

  // 4. Sculpted 3D Braided Volumetric Magnetic Field Ribbons (24 curved tendrils)
  const rand = mulberry32(4093);
  const ribbonMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uShockRadius: { value: 5.5 },
      uShockAmp: { value: 0.45 },
      uCoreFlash: { value: 0.25 },
      uIncandescence: { value: 0.5 },
      uNoiseLut: { value: library.noiseLut },
    },
    vertexShader: `
      in float aSpecies;
      out vec2 vUv;
      out float vSpecies;
      out float vRad;
      void main() {
        vUv = uv;
        vSpecies = aSpecies;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vRad = length(wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uShockRadius;
      uniform float uShockAmp;
      uniform float uCoreFlash;
      uniform float uIncandescence;
      uniform sampler2D uNoiseLut;
      in vec2 vUv;
      in float vSpecies;
      in float vRad;
      out vec4 fragColor;

      float sqr(float x) { return x * x; }

      void main() {
        float across = abs(vUv.y - 0.5) * 2.0;
        float profile = exp(-sqr(across) * 5.8);
        float tipFade = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.76, 1.0, vUv.x));

        vec4 n = texture(uNoiseLut, vec2(vUv.x * 3.8 - uTime * 0.045, vUv.y * 1.4 + vSpecies * 0.31));
        float wisp = smoothstep(0.32, 0.84, n.r * 0.65 + n.g * 0.35);
        float shockHit = exp(-sqr((vRad - uShockRadius) * 0.65)) * uShockAmp;

        vec3 cOIII = vec3(0.08, 0.86, 1.24);
        vec3 cHa   = vec3(1.36, 0.16, 0.32);
        vec3 cGold = vec3(1.32, 0.70, 0.18);
        vec3 col = vSpecies < 0.5 ? cOIII : (vSpecies < 1.5 ? cHa : cGold);
        col = mix(col, vec3(1.25, 1.75, 2.35), clamp(shockHit * 0.55, 0.0, 0.72));

        float intensity = profile * tipFade * (0.20 + wisp * 0.78) * (0.22 + uIncandescence * 0.14 + shockHit * 0.38 + uCoreFlash * 0.12);
        fragColor = vec4(clamp(col * intensity, vec3(0.0), vec3(6.0)), clamp(intensity, 0.0, 0.85));
      }
    `,
  }));

  const ribbonGeos = [];
  for (let i = 0; i < 24; i++) {
    const phi = i * 2.3999632 + (rand() - 0.5) * 0.45;
    const elev = ((i + 0.5) / 24) * 1.35 - 0.675;
    const cosE = Math.cos(elev);
    const dx = cosE * Math.cos(phi);
    const dy = Math.sin(elev) * 0.78;
    const dz = cosE * Math.sin(phi);
    const pts = [];
    const maxLen = 5.4 + rand() * 4.4;
    const curlA = (rand() - 0.5) * 2.2;
    const curlB = (rand() - 0.5) * 2.0;
    for (let s = 0; s <= 6; s++) {
      const f = s / 6;
      const r = 1.9 + f * maxLen;
      const sway = Math.sin(f * 3.8 + i) * (0.42 + f * 1.15);
      pts.push(new THREE.Vector3(
        (dx * r + Math.cos(phi + 1.57) * sway * curlA * 0.42) * 1.24,
        (dy * r + Math.sin(f * 3.2 + i * 1.7) * (0.35 + f * 0.92)) * 0.90,
        dz * r + Math.sin(phi + 1.57) * sway * curlB * 0.42
      ));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 32, 0.13 + rand() * 0.15, 6, false);
    const vCount = tubeGeo.attributes.position.count;
    tubeGeo.setAttribute('aSpecies', new THREE.BufferAttribute(new Float32Array(vCount).fill(i % 3), 1));
    ribbonGeos.push(tubeGeo);
  }
  const mergedRibbonsGeo = mergeGeometries(ribbonGeos, false);
  for (let i = 0; i < ribbonGeos.length; i++) ribbonGeos[i].dispose();
  if (mergedRibbonsGeo) {
    track(mergedRibbonsGeo);
    pulsarGroup.add(new THREE.Mesh(mergedRibbonsGeo, ribbonMat));
  }

  // 5. Foreground Dark-Dust Absorption Silhouettes
  const dustGroup = new THREE.Group();
  const dustMat = track(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uCloudTex: { value: library.cloudSpriteB },
      uTime: { value: 0.0 },
    },
    vertexShader: `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D uCloudTex;
      uniform float uTime;
      in vec2 vUv;
      out vec4 fragColor;
      void main() {
        vec4 tex = texture(uCloudTex, vUv);
        float radial = length((vUv - 0.5) * 2.0);
        float mask = 1.0 - smoothstep(0.18, 0.95, radial);
        float a = tex.a * mask * 0.34;
        if (a < 0.01) discard;
        vec3 dustCol = vec3(0.008, 0.007, 0.016) + vec3(0.022, 0.012, 0.010) * tex.b;
        fragColor = vec4(dustCol, a);
      }
    `,
  }));
  const dustPlaneGeo = track(new THREE.PlaneGeometry(1.0, 1.0));
  const dustAnchors = [
    { x: -8.6, y: -2.6, z: 6.4, s: 5.2, rz: 0.38 },
    { x: 8.8, y: 2.4, z: 6.2, s: 4.8, rz: -0.52 },
    { x: -6.8, y: 4.4, z: 6.8, s: 4.4, rz: 1.15 },
    { x: 7.2, y: -4.2, z: 6.4, s: 4.6, rz: -1.04 },
    { x: -11.4, y: 0.9, z: 4.8, s: 5.8, rz: 0.18 },
    { x: 11.6, y: -1.1, z: 4.6, s: 5.6, rz: -0.24 },
  ];
  const dustMeshes = [];
  for (let i = 0; i < dustAnchors.length; i++) {
    const a = dustAnchors[i];
    const m = new THREE.Mesh(dustPlaneGeo, dustMat);
    m.position.set(a.x, a.y, a.z);
    m.scale.set(a.s, a.s * 0.72, 1.0);
    m.rotation.z = a.rz;
    m.userData.aovHideInGeoPass = true;
    dustGroup.add(m);
    dustMeshes.push(m);
  }
  scene.add(dustGroup);

  const lookTarget = new THREE.Vector3(0, 0, 0);

  return {
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: 42,
    initialTime: 5.5,
    exposure: 0.96,
    chromatic: 0.0011,
    vignette: 0.24,
    grain: 0.014,
    anamorphic: 0.14,
    anamorphicTint: 0x7fd8ff,
    bloom: { threshold: 1.18, strength: 0.38, radius: 0.46 },
    cameraConfig: { baseDist: 28.0, heroHalfWidth: 11.5, margin: 1.14, minFactor: 0.92, maxFactor: 1.42 },
    getSceneMetrics() {
      return {
        architecture: 'volumetric-raymarch-crab-nebula',
        raySteps,
        particleCount: PARTICLE_COUNT,
        filamentRibbons: ribbonGeos.length,
        darkDustPillars: dustMeshes.length,
        stationaryCamera: true,
        bannedPrimitives: 0,
      };
    },
    update({ ballistics, camera, adaptiveDist, pixelRatio = 1, stageRig = 0 }) {
      const b = ballistics;
      const rigGain = stageRig === 1 ? 1.18 : stageRig === 2 ? 1.12 : stageRig === 3 ? 0.74 : 1.0;

      const shockActive = b.shockwavePhase < 0.995 && b.shockwaveAmp > 0.02;
      const shockPhase = shockActive ? b.shockwavePhase : ((b.slowTime * 0.14) % 1.0);
      const shockRadius = 2.0 + shockPhase * 7.8;
      const shockAmp = (shockActive
        ? Math.min(0.95, b.shockwaveAmp * 0.95)
        : Math.sin(shockPhase * Math.PI) * (0.28 + b.incandescence * 0.32)) * rigGain;

      const rigIncand = Math.min(1.35, b.incandescence * rigGain);
      const rigFlash = Math.min(1.4, b.coreFlash * rigGain);

      volMat.uniforms.uTime.value = b.simTime;
      volMat.uniforms.uSlowTime.value = b.slowTime;
      volMat.uniforms.uCoreFlash.value = rigFlash;
      volMat.uniforms.uIncandescence.value = rigIncand;
      volMat.uniforms.uShockRadius.value = shockRadius;
      volMat.uniforms.uShockAmp.value = shockAmp;
      volMat.uniforms.uSpectralCentroid.value = b.spectralCentroid ?? 0.45;

      pMat.uniforms.uTime.value = b.simTime;
      pMat.uniforms.uCoreFlash.value = rigFlash;
      pMat.uniforms.uIncandescence.value = rigIncand;
      pMat.uniforms.uShockRadius.value = shockRadius;
      pMat.uniforms.uPixelRatio.value = Math.max(1, pixelRatio || 1);

      ribbonMat.uniforms.uTime.value = b.simTime;
      ribbonMat.uniforms.uShockRadius.value = shockRadius;
      ribbonMat.uniforms.uShockAmp.value = shockAmp;
      ribbonMat.uniforms.uCoreFlash.value = rigFlash;
      ribbonMat.uniforms.uIncandescence.value = rigIncand;

      bgMat.uniforms.uCoreFlash.value = stageRig === 3 ? 0.0 : rigFlash;
      dustMat.uniforms.uTime.value = b.slowTime;
      stars.update(b.time, pixelRatio);

      // Stationary Studio Camera Lock (strictly a function of adaptiveDist/aspect only)
      const orbPitch = 0.09;
      camera.position.set(
        0.0,
        Math.sin(orbPitch) * adaptiveDist,
        Math.cos(orbPitch) * adaptiveDist
      );
      camera.lookAt(lookTarget);

      for (let i = 0; i < dustMeshes.length; i++) {
        dustMeshes[i].lookAt(camera.position);
      }

      return {
        shockCenterX: 0.5,
        shockCenterY: 0.5,
        shockRadius: 0.08 + shockPhase * 0.58,
        shockStrength: shockAmp * 0.008,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

export const CINEMA_SCENE_MODES = Object.freeze([
  'supernova-pulsar',
  'sony-turntable',
  'ferrofluid-crown',
  'kinetic-curl-accelerator',
  'cymatic-ferrofluid-plate',
  'deepweb-laser-matrix',
  'ikeda-acoustic-pyro',
  'vector-highway',
  'wellenwanne-caustics',
  'xy-vector-oscilloscope',
  'synchromy-light-organ',
  'chromesthesia-glass-harp',
  'hokusai-woodblock-crest',
  'wyland-abyssal-caustics',
  'kurokawa-unfold-nebula',
  'biophony-spectral-tapestry',
  'skunkworks-mach-plume',
  'lozano-voice-array',
  'ikeda-test-pattern',
  'henke-equation-manifold',
  'vogel-sonic-sculpture',
  'cqt-harmonic-orrery',
  'anisotropic-caustic-prism',
]);

const ACTIVE_CINEMA_BUILDERS = {
  'supernova-pulsar': buildSupernovaPulsarScene,
  'sony-turntable': buildSonyTurntableScene,
  'ferrofluid-crown': buildFerrofluidCrownScene,
  'kinetic-curl-accelerator': buildKineticCurlAcceleratorScene,
  'cymatic-ferrofluid-plate': buildCymaticFerrofluidPlateScene,
  'deepweb-laser-matrix': buildDeepWebLaserMatrixScene,
  'ikeda-acoustic-pyro': buildIkedaAcousticPyroScene,
  'vector-highway': buildVectorHorizonHighwayScene,
  'wellenwanne-caustics': buildWellenwanneCausticsScene,
  'xy-vector-oscilloscope': buildXyVectorOscilloscopeScene,
  'synchromy-light-organ': buildSynchromyLightOrganScene,
  'chromesthesia-glass-harp': buildChromesthesiaGlassHarpScene,
  'hokusai-woodblock-crest': buildHokusaiWoodblockCrestScene,
  'wyland-abyssal-caustics': buildWylandAbyssalCausticsScene,
  'kurokawa-unfold-nebula': buildKurokawaUnfoldNebulaScene,
  'biophony-spectral-tapestry': buildBiophonySpectralTapestryScene,
  'skunkworks-mach-plume': buildSkunkworksMachPlumeScene,
  'lozano-voice-array': buildLozanoVoiceArrayScene,
  'ikeda-test-pattern': buildIkedaTestPatternScene,
  'henke-equation-manifold': buildHenkeEquationManifoldScene,
  'vogel-sonic-sculpture': buildVogelSonicSculptureScene,
};

export function buildCinemaScene(mode, scene, library, options = {}) {
  const activeBuilder = ACTIVE_CINEMA_BUILDERS[mode];
  if (activeBuilder) return activeBuilder(scene, library, options);
  const sdkBuilder = getSdkCinemaBuilder(mode);
  if (typeof sdkBuilder === 'function') {
    return sdkBuilder(scene, library, options);
  }
  return buildKineticCurlAcceleratorScene(scene, library, options);
}
