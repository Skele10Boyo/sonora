// Sonora Cinema 3D — Active Showcase Scene Registry (17 Active + Lazy Archive Hook)
// Archived builders (28 scenes) are lazy-loaded via archive-loader.js and registered via
// registerArchivedCinemaBuilders().

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SCALE_TIERS } from './audio-ballistics.js';
import { createDeepStarfield } from './cinema-particles.js';
import {
  buildTek2465BScene,
  buildMarantz2130Scene,
  buildMcIntoshMpi4Scene,
  buildTek545BScene,
  buildTek1720Scene,
} from './cinema-scenes-scopes.js';
import { buildSonyTurntableScene } from './cinema-sony-turntable.js';
import {
  buildCernLhcScene,
  buildFerrofluidCrownScene,
  buildTeslaPlasmaScene,
  buildInfinityMirrorScene,
  buildKineticChandelierScene,
  buildQuantumBlochScene,
} from './cinema-scenes-active-legacy.js';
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
  buildProtrudeFlowFerroScene,
  buildSynchromyLightOrganScene,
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
// SCENE 3: SUPERNOVA SHOCKWAVE & PULSAR NEBULA (CINEMA 3D)
// JWST / Crab Nebula Volumetric Raymarched Remnant, Continuous Relativistic
// Accretion Plasma, Magnetically Collimated Helical Bipolar Jets & Dark Dust
// ============================================================================
function buildSupernovaPulsarScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };
  const isSoft = Boolean(options.isSoftwareGl);

  scene.background = new THREE.Color(0x010205);
  scene.fog = null;
  scene.environment = library.envRT.texture;

  // 1. Pitch-Black Astronomical Deep-Space Backdrop + Subtle Faint Galactic Dust
  const bgGeo = track(new THREE.SphereGeometry(280, 48, 32));
  const bgMat = track(new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uNoiseLut: { value: library.noiseLut },
      uCoreFlash: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position / max(1e-4, length(position));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D uNoiseLut;
      uniform float uCoreFlash;
      varying vec3 vDir;
      void main() {
        vec3 d = vDir / max(1e-4, length(vDir));
        vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, d.y * 0.5 + 0.5);
        vec4 n1 = texture2D(uNoiseLut, uv * vec2(2.6, 1.8));
        vec4 n2 = texture2D(uNoiseLut, uv * vec2(5.2, 3.4) + vec2(0.37, 0.19));
        vec3 base = vec3(0.0018, 0.0024, 0.0065);
        float band = exp(-abs(d.y * 0.85 + d.x * 0.25) * 4.2);
        vec3 dust = mix(vec3(0.008, 0.004, 0.014), vec3(0.004, 0.011, 0.022), n1.g);
        vec3 col = base + dust * (0.22 + n1.r * 0.35 + n2.g * 0.25) * (0.35 + band * 0.85) * (1.0 + uCoreFlash * 0.18);
        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(4.0)), 1.0);
      }
    `,
  }));
  const bgMesh = new THREE.Mesh(bgGeo, bgMat);
  bgMesh.userData.aovHideInGeoPass = true;
  scene.add(bgMesh);

  // Crisp sub-pixel multi-temperature Planck blackbody starfield
  const stars = track(createDeepStarfield({ count: 7200, radius: 242, galaxyTilt: -0.30 }));
  stars.mesh.userData.aovHideInGeoPass = true;
  scene.add(stars.mesh);

  // Tilted Pulsar Reference Frame (drifts gently with cosmic inertia)
  const pulsarGroup = new THREE.Group();
  pulsarGroup.rotation.set(0.32, 0.0, -0.38);
  scene.add(pulsarGroup);

  // Tiny solid neutron-star core geometry (crisp center anchor in Normals/Depth AOVs)
  const coreAnchorGeo = track(new THREE.IcosahedronGeometry(0.34, 3));
  const coreAnchorMat = track(new THREE.ShaderMaterial({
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
      void main() {
        gl_FragColor = vec4(2.4, 2.8, 3.6, 1.0);
      }
    `,
  }));
  pulsarGroup.add(new THREE.Mesh(coreAnchorGeo, coreAnchorMat));

  // 2. True 3D Volumetric Raymarched Supernova Remnant, Continuous Accretion Plasma,
  //    Blazing Sub-Pixel Neutron-Star Core & Helical Magnetically Collimated Bipolar Jets
  const raySteps = isSoft ? 28 : 40;
  const volBoxGeo = track(new THREE.BoxGeometry(28.0, 26.0, 26.0));
  const invPulsarMat = new THREE.Matrix4();
  const volMat = track(new THREE.ShaderMaterial({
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
      uInvPulsarMat: { value: new THREE.Matrix4() },
      uNoiseLut: { value: library.noiseLut },
    },
    vertexShader: `
      varying vec3 vWorldPos;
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
      varying vec3 vWorldPos;

      float safePow(float x, float y) {
        return pow(max(1e-5, x), y);
      }

      vec3 safeNorm(vec3 v) {
        return v / max(1e-5, length(v));
      }

      // 3D Gyroid curl basis: full [-1.5, +1.5] contrast for razor-sharp cosmic filament sheets
      float gyroid(vec3 p) {
        return dot(sin(p), cos(p.yzx));
      }

      // Fast continuous 3D noise via dual-slice bilinear LUT sampling (2 fetches, Metal-safe)
      float sample3D(vec3 p) {
        vec3 s = p * 0.12;
        float iz = floor(s.z * 8.0);
        float fz = fract(s.z * 8.0);
        vec2 uv0 = s.xy + vec2(iz * 0.1731, iz * 0.3173);
        vec2 uv1 = s.xy + vec2((iz + 1.0) * 0.1731, (iz + 1.0) * 0.3173);
        vec2 a = texture2D(uNoiseLut, uv0).rg;
        vec2 b = texture2D(uNoiseLut, uv1).rg;
        return mix(mix(a.r, b.r, fz), mix(a.g, b.g, fz), 0.36);
      }

      // Intersect ray with bounding ellipsoid centered at origin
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

        // Bounding ellipsoid sized to frame the full Crab-Nebula remnant + bipolar jets inside 4:3, 16:9 & 21:9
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

        // Narrowband JWST / Crab Nebula physical emission palette (rich chroma, zero whiteout!)
        vec3 cSynchInner = vec3(0.18, 0.62, 1.42);   // Interior synchrotron wind blue-cyan
        vec3 cOIII       = vec3(0.05, 0.88, 1.04);   // Ionized Oxygen [O III] luminous teal
        vec3 cHaCrimson  = vec3(1.32, 0.14, 0.28);   // Ionized Hydrogen-Alpha crimson tendrils
        vec3 cGoldDust   = vec3(1.28, 0.64, 0.14);   // Heavy-element sulfur/gold ejecta
        vec3 cJetCore    = vec3(0.68, 1.18, 2.05);   // Relativistic jet synchrotron core
        vec3 cJetRim     = vec3(0.38, 0.24, 1.38);   // Cherenkov violet-indigo sheath

        float powerScale = 0.76 + uIncandescence * 0.28 + uCoreFlash * 0.34;

        for (int i = 0; i < STEPS; i++) {
          float t = tStart + (float(i) + jitter) * dt;
          vec3 p = ro + rd * t;

          // Asymmetric ellipsoidal remnant coordinates (elongated Crab-Nebula silhouette)
          vec3 q = p * vec3(0.76, 1.08, 0.94);
          float r = length(q);
          float rXZ = length(p.xz);
          float ay = abs(p.y);

          // ------------------------------------------------------------------
          // A. VOLUMETRIC FILAMENTARY SUPERNOVA REMNANT SHELL (Sparse Gyroid Curl)
          // ------------------------------------------------------------------
          if (r > 1.0 && r < 10.6) {
            vec3 flowP = q * 0.52 + vec3(uSlowTime * 0.05, -uSlowTime * 0.04, uSlowTime * 0.03);
            // Divergence-free analytic curl warp tears the shell into organic cosmic webs
            vec3 warp = vec3(
              gyroid(flowP * 0.95),
              gyroid(flowP * 0.95 + vec3(2.3, -1.7, 1.1)),
              gyroid(flowP * 0.95 + vec3(-1.4, 2.6, -2.1))
            ) * 1.15;

            vec3 wp = (q + warp) * 0.68;
            float g1 = gyroid(wp);
            float g2 = gyroid(wp * 1.92 + vec3(3.1, -2.4, 1.7));
            float nFine = sample3D(wp * 1.6);

            // Torn irregular remnant radius — zero spherical soap bubble!
            float rWarped = r + g1 * 1.45 + g2 * 0.65;

            // Razor-thin intersecting filament webs separated by ~80% pure black deep-space void!
            float sheetA = exp(-abs(g1) * 5.8);
            float sheetB = exp(-abs(g2) * 7.2);
            float vein = sheetA * sheetB * 1.85 + sheetA * 0.32 * smoothstep(0.36, 0.74, nFine);
            float wisp = smoothstep(0.46, 0.84, nFine) * sheetA * 0.42;

            // Concentric-but-ragged ionization strata with proper outer void fade
            float outerFade = 1.0 - smoothstep(6.8, 10.2, r);
            float synchEnv = exp(-((rWarped - 2.6) * (rWarped - 2.6)) * 0.36) * smoothstep(0.9, 1.9, r);
            float oiiiEnv  = exp(-((rWarped - 4.7) * (rWarped - 4.7)) * 0.22) * outerFade;
            float haEnv    = exp(-((rWarped - 6.6) * (rWarped - 6.6)) * 0.14) * outerFade;

            // Expanding audio shockwave excites 3D plasma filaments as it sweeps outward
            float dShock = (rWarped - uShockRadius) * 0.72;
            float shockExcite = exp(-(dShock * dShock)) * uShockAmp;

            float synchD = synchEnv * (0.12 + vein * 0.85 + wisp * 0.45);
            float oiiiD  = oiiiEnv * (vein * 1.15 + wisp * 0.35);
            float haD    = haEnv * (vein * 1.32 + sheetB * 0.24 * smoothstep(0.42, 0.78, nFine));
            float goldMix = smoothstep(0.44, 0.74, nFine);

            vec3 nebCol = cSynchInner * synchD * (0.78 + uIncandescence * 0.32)
                        + cOIII * oiiiD * (0.88 + uSpectralCentroid * 0.30)
                        + mix(cHaCrimson, cGoldDust, goldMix) * haD * 0.96;

            // Shockwave passage illuminates filament ridges with luminous ice-cyan / amber energy
            vec3 shockTint = mix(vec3(0.38, 1.15, 1.95), vec3(1.65, 1.02, 0.38), haEnv * 0.75);
            nebCol += shockTint * (vein + 0.08) * shockExcite * 0.65;

            float coreLit = 1.0 + (uCoreFlash * 0.85) / (1.0 + r * r * 0.14);
            float dens = (synchD + oiiiD + haD) * 0.18;
            accum += nebCol * coreLit * (dt * 0.068) * trans;
            trans *= exp(-dens * dt * 0.24);
          }

          // ------------------------------------------------------------------
          // B. CONTINUOUS RELATIVISTIC SHEARED ACCRETION PLASMA DISK
          // ------------------------------------------------------------------
          float diskThick = 0.09 + rXZ * 0.062;
          if (rXZ > 0.38 && rXZ < 5.2 && ay < diskThick * 3.4) {
            float ang = atan(p.z, p.x);
            float logR = log(max(0.32, rXZ));
            // Smooth continuous Keplerian spiral shear (zero concentric dotted rings!)
            float spiralPhase = ang + 3.15 * logR - uTime * (0.95 / (0.55 + rXZ * 0.28));
            vec2 shearUv = vec2(spiralPhase * 0.159155, logR * 0.56 - uTime * 0.045);
            float wispA = texture2D(uNoiseLut, shearUv * vec2(2.0, 2.8)).r;
            float wispB = texture2D(uNoiseLut, shearUv * vec2(4.0, 4.4) + vec2(0.41, -0.27)).g;
            float silkyFlow = 0.18 + 0.82 * smoothstep(0.28, 0.78, wispA * 0.62 + wispB * 0.38);

            float vFall = exp(-(ay * ay) / max(0.01, diskThick * diskThick));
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

          // ------------------------------------------------------------------
          // C. MAGNETICALLY COLLIMATED HELICAL BIPOLAR RELATIVISTIC JETS (±Y)
          // ------------------------------------------------------------------
          if (ay > 0.32 && ay < 11.8) {
            float jetR = 0.10 + 0.036 * safePow(ay, 1.14);
            if (rXZ < jetR * 4.2) {
              float ang = atan(p.z, p.x);
              float sgnY = p.y >= 0.0 ? 1.0 : -1.0;

              float helixPhase = 2.0 * ang - sgnY * ay * 1.45 + uTime * 2.2;
              float helixPinch = 0.52 + 0.48 * cos(helixPhase);
              float helixOffset = 0.24 * jetR * sin(helixPhase * 0.5);
              float radialDist = abs(rXZ - abs(helixOffset));

              float spine = exp(-(radialDist * radialDist) / max(0.004, jetR * jetR * 0.30));
              float sheath = exp(-(rXZ * rXZ) / max(0.014, jetR * jetR * 1.9));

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

        // --------------------------------------------------------------------
        // D. ANALYTICAL BLAZING SUB-PIXEL NEUTRON-STAR CORE & JWST DIFFRACTION
        //    (Zero raymarch stepping, zero mesh seam, 100% pure-black immune!)
        // --------------------------------------------------------------------
        float tClosest = max(0.0, -dot(ro, rd));
        vec3 pClosest = ro + rd * tClosest;
        float dCore = length(pClosest);

        float coreTight = 1.0 / (0.012 + dCore * dCore * 38.0);
        float coreCorona = exp(-dCore * 2.65) * 0.48 + exp(-dCore * 0.95) * 0.12;

        // Crisp 4-point JWST optical diffraction spikes oriented in pulsar frame
        vec3 cView = pClosest;
        float spikeA = exp(-abs(cView.x) * 14.5) * exp(-dCore * 0.92);
        float spikeB = exp(-abs(cView.y) * 14.5) * exp(-dCore * 0.92);
        float spikes = (spikeA + spikeB) * 0.24 * (0.65 + uCoreFlash * 0.65);

        vec3 pulsarCoreCol = vec3(1.45, 1.85, 2.65) * coreTight * (0.52 + uIncandescence * 0.22 + uCoreFlash * 0.42)
                           + vec3(0.36, 0.88, 1.75) * coreCorona * (0.72 + uCoreFlash * 0.42)
                           + vec3(1.15, 1.52, 2.25) * spikes;

        vec3 finalRgb = accum + pulsarCoreCol;
        // Strict HDR linear radiance clamp (Metal RGBA16F overflow immunity)
        finalRgb = clamp(finalRgb, vec3(0.0), vec3(18.0));
        float outA = clamp(max(finalRgb.r, max(finalRgb.g, finalRgb.b)), 0.0, 1.0);
        gl_FragColor = vec4(finalRgb, outA);
      }
    `,
  }));
  const volBox = new THREE.Mesh(volBoxGeo, volMat);
  volBox.frustumCulled = false;
  volBox.userData.aovHideInGeoPass = true;
  pulsarGroup.add(volBox);

  // 3. Sculpted 3D Braided Filament Ribbons (18 curved 3D tendrils for parallax & rich Normals/Depth AOVs)
  const rand = mulberry32(4093);
  const ribbonMat = track(new THREE.ShaderMaterial({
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
      attribute float aSpecies;
      varying vec2 vUv;
      varying float vSpecies;
      varying float vRad;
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
      varying vec2 vUv;
      varying float vSpecies;
      varying float vRad;

      void main() {
        // Soft Gaussian cross-section across tube circumference & tapered tips
        float across = abs(vUv.y - 0.5) * 2.0;
        float profile = exp(-(across * across) * 5.8);
        float tipFade = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.76, 1.0, vUv.x));

        vec4 n = texture2D(uNoiseLut, vec2(vUv.x * 3.8 - uTime * 0.045, vUv.y * 1.4 + vSpecies * 0.31));
        float wisp = smoothstep(0.32, 0.84, n.r * 0.65 + n.g * 0.35);

        float dShock = (vRad - uShockRadius) * 0.65;
        float shockHit = exp(-(dShock * dShock)) * uShockAmp;

        vec3 cOIII = vec3(0.08, 0.86, 1.24);
        vec3 cHa   = vec3(1.36, 0.16, 0.32);
        vec3 cGold = vec3(1.32, 0.70, 0.18);
        vec3 col = vSpecies < 0.5 ? cOIII : (vSpecies < 1.5 ? cHa : cGold);
        col = mix(col, vec3(1.25, 1.75, 2.35), clamp(shockHit * 0.55, 0.0, 0.72));

        float intensity = profile * tipFade * (0.20 + wisp * 0.78) * (0.22 + uIncandescence * 0.14 + shockHit * 0.38 + uCoreFlash * 0.12);
        vec3 outCol = clamp(col * intensity, vec3(0.0), vec3(6.0));
        gl_FragColor = vec4(outCol, clamp(intensity, 0.0, 0.85));
      }
    `,
  }));

  const ribbonGeos = [];
  for (let i = 0; i < 18; i++) {
    const phi = i * 2.3999632 + (rand() - 0.5) * 0.45;
    const elev = ((i + 0.5) / 18) * 1.35 - 0.675;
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
    const tubeGeo = new THREE.TubeGeometry(curve, 28, 0.14 + rand() * 0.16, 6, false);
    const vCount = tubeGeo.attributes.position.count;
    const speciesArr = new Float32Array(vCount).fill(i % 3);
    tubeGeo.setAttribute('aSpecies', new THREE.BufferAttribute(speciesArr, 1));
    ribbonGeos.push(tubeGeo);
  }
  const mergedRibbonsGeo = mergeGeometries(ribbonGeos, false);
  for (let i = 0; i < ribbonGeos.length; i++) ribbonGeos[i].dispose();
  if (mergedRibbonsGeo) {
    track(mergedRibbonsGeo);
    pulsarGroup.add(new THREE.Mesh(mergedRibbonsGeo, ribbonMat));
  }

  // 4. Subtle Foreground Dark-Dust Absorption Silhouettes (NormalBlending, depthWrite: false)
  //    Strictly positioned outside r > 6.5 so they NEVER occlude or darken the bright pulsar core!
  const dustGroup = new THREE.Group();
  const dustMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uCloudTex: { value: library.cloudSpriteB },
      uTime: { value: 0.0 },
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
      uniform sampler2D uCloudTex;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec4 tex = texture2D(uCloudTex, vUv);
        float radial = length((vUv - 0.5) * 2.0);
        float mask = 1.0 - smoothstep(0.18, 0.95, radial);
        float a = tex.a * mask * 0.34;
        if (a < 0.01) discard;
        vec3 dustCol = vec3(0.008, 0.007, 0.016) + vec3(0.022, 0.012, 0.010) * tex.b;
        gl_FragColor = vec4(dustCol, a);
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
        filamentRibbons: ribbonGeos.length,
        darkDustPillars: dustMeshes.length,
        bannedPrimitives: 0,
      };
    },
    update({ ballistics, camera, adaptiveDist, yaw, pitch, pixelRatio, stageRig = 0 }) {
      const b = ballistics;
      const rigGain = stageRig === 1 ? 1.18 : stageRig === 2 ? 1.12 : stageRig === 3 ? 0.74 : 1.0;

      // Audio-triggered radial shockwave sweeping through the 3D plasma filaments
      const shockActive = b.shockwavePhase < 0.995 && b.shockwaveAmp > 0.02;
      const shockPhase = shockActive ? b.shockwavePhase : ((b.slowTime * 0.14) % 1.0);
      const shockRadius = 2.0 + shockPhase * 7.8;
      const shockAmp = (shockActive
        ? Math.min(0.95, b.shockwaveAmp * 0.95)
        : Math.sin(shockPhase * Math.PI) * (0.28 + b.incandescence * 0.32)) * rigGain;

      const rigIncand = Math.min(1.35, b.incandescence * rigGain);
      const rigFlash = Math.min(1.4, b.coreFlash * rigGain);

      // Slow majestic cosmic pulsar frame precession
      pulsarGroup.rotation.y = b.slowTime * 0.16;
      pulsarGroup.updateMatrixWorld(true);
      invPulsarMat.copy(pulsarGroup.matrixWorld).invert();

      volMat.uniforms.uTime.value = b.simTime;
      volMat.uniforms.uSlowTime.value = b.slowTime;
      volMat.uniforms.uCoreFlash.value = rigFlash;
      volMat.uniforms.uIncandescence.value = rigIncand;
      volMat.uniforms.uShockRadius.value = shockRadius;
      volMat.uniforms.uShockAmp.value = shockAmp;
      volMat.uniforms.uSpectralCentroid.value = b.spectralCentroid ?? 0.45;
      volMat.uniforms.uInvPulsarMat.value.copy(invPulsarMat);

      ribbonMat.uniforms.uTime.value = b.simTime;
      ribbonMat.uniforms.uShockRadius.value = shockRadius;
      ribbonMat.uniforms.uShockAmp.value = shockAmp;
      ribbonMat.uniforms.uCoreFlash.value = rigFlash;
      ribbonMat.uniforms.uIncandescence.value = rigIncand;

      bgMat.uniforms.uCoreFlash.value = stageRig === 3 ? 0.0 : rigFlash;
      dustMat.uniforms.uTime.value = b.slowTime;
      stars.update(b.time, pixelRatio);

      // Slow panoramic camera drift + pointer parallax
      const orbYaw = Math.sin(b.slowTime * 0.12) * 0.24 + yaw * 0.72;
      const orbPitch = 0.09 + Math.cos(b.slowTime * 0.10) * 0.09 + pitch * 0.52;
      const cosP = Math.cos(orbPitch);
      camera.position.set(
        Math.sin(orbYaw) * cosP * adaptiveDist + b.tremorX * 4.5,
        Math.sin(orbPitch) * adaptiveDist + b.tremorY * 4.5,
        Math.cos(orbYaw) * cosP * adaptiveDist
      );
      camera.lookAt(lookTarget);

      // Keep outer foreground dark-dust silhouettes gently billboarded toward camera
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
  'caldera-infrasound',
  'theia-impact',
  'supernova-pulsar',
  'neon-rain',
  'iceland-aurora',
  'solar-eclipse',
  'dolomites-alpenglow',
  'sahara-dunes',
  'abyssal-ink-gold',
  'pelagic-swell',
  'supercell-mesocyclone',
  'scope-tek-2465b',
  'scope-marantz-2130',
  'scope-mcintosh-mpi4',
  'scope-tek-545b',
  'scope-tek-1720',
  'sony-turntable',
  'metro-monorail',
  'orbital-observatory',
  'subglacial-cavern',
  'hydrothermal-vents',
  'kyoto-bamboo-rain',
  'venice-canal',
  'cosmic-web',
  'ligo-chirp',
  'cern-lhc',
  'gargantua-accretion',
  'ferrofluid-crown',
  'tesla-plasma',
  'anamorphic-rig',
  'bose-einstein',
  'cathedral-rose',
  'holographic-stage',
  'infinity-mirror',
  'kinetic-chandelier',
  'neon-gallery',
  'quantum-bloch',
  'fog-matrix',
  'schlieren-mach',
  'starling-murmuration',
  'brutalist-sanctuary',
  'kinetic-curl-accelerator',
  'cymatic-ferrofluid-plate',
  'deepweb-laser-matrix',
  'ikeda-acoustic-pyro',
  'vector-highway',
  'wellenwanne-caustics',
  'xy-vector-oscilloscope',
  'protrude-flow-ferro',
  'synchromy-light-organ',
]);

const ACTIVE_CINEMA_BUILDERS = {
  'supernova-pulsar': buildSupernovaPulsarScene,
  'scope-tek-2465b': buildTek2465BScene,
  'scope-marantz-2130': buildMarantz2130Scene,
  'scope-mcintosh-mpi4': buildMcIntoshMpi4Scene,
  'scope-tek-545b': buildTek545BScene,
  'scope-tek-1720': buildTek1720Scene,
  'sony-turntable': buildSonyTurntableScene,
  'cern-lhc': buildCernLhcScene,
  'ferrofluid-crown': buildFerrofluidCrownScene,
  'tesla-plasma': buildTeslaPlasmaScene,
  'infinity-mirror': buildInfinityMirrorScene,
  'kinetic-chandelier': buildKineticChandelierScene,
  'quantum-bloch': buildQuantumBlochScene,
  'kinetic-curl-accelerator': buildKineticCurlAcceleratorScene,
  'cymatic-ferrofluid-plate': buildCymaticFerrofluidPlateScene,
  'deepweb-laser-matrix': buildDeepWebLaserMatrixScene,
  'ikeda-acoustic-pyro': buildIkedaAcousticPyroScene,
  'vector-highway': buildVectorHorizonHighwayScene,
  'wellenwanne-caustics': buildWellenwanneCausticsScene,
  'xy-vector-oscilloscope': buildXyVectorOscilloscopeScene,
  'protrude-flow-ferro': buildProtrudeFlowFerroScene,
  'synchromy-light-organ': buildSynchromyLightOrganScene,
};

const _archivedCinemaBuilders = Object.create(null);

export function registerArchivedCinemaBuilders(builderMap) {
  if (!builderMap || typeof builderMap !== 'object') return 0;
  let added = 0;
  for (const [mode, fn] of Object.entries(builderMap)) {
    if (typeof fn === 'function') {
      _archivedCinemaBuilders[mode] = fn;
      added++;
    }
  }
  return added;
}

export function hasCinemaSceneBuilder(mode) {
  return Boolean(ACTIVE_CINEMA_BUILDERS[mode] || _archivedCinemaBuilders[mode]);
}

export function buildCinemaScene(mode, scene, library, options = {}) {
  const activeBuilder = ACTIVE_CINEMA_BUILDERS[mode];
  if (activeBuilder) return activeBuilder(scene, library, options);
  const archivedBuilder = _archivedCinemaBuilders[mode];
  if (archivedBuilder) return archivedBuilder(scene, library, options);
  return buildSupernovaPulsarScene(scene, library, options);
}
