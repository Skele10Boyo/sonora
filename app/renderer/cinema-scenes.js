// Sonora Cinema 3D — 3 Flagship Showcase Scenes
// 1. Caldera Infrasound (Cinema 3D): Displaced basalt stratovolcano + braided HDR magma + volumetric ash + 30k embers
// 2. Theia Planetary Impact (Cinema 3D): Grazing 3D PBR rocky planet impact + Fresnel atmosphere + 50k Keplerian debris
// 3. Supernova Shockwave & Pulsar Nebula (Cinema 3D): Volumetric raymarched Crab-Nebula filaments + continuous accretion plasma + helical bipolar jets

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { evalVolcanoTerrain, tileableFbm2D, tileableRidged2D } from './cinema-math.js';
import {
  createVolcanicEmberSystem,
  createKeplerDebrisSystem,
  createDeepStarfield,
} from './cinema-particles.js';
import {
  buildNeonRainScene,
  buildIcelandAuroraScene,
  buildSolarEclipseScene,
  buildDolomitesAlpenglowScene,
  buildSaharaDunesScene,
} from './cinema-scenes-batch1.js';
import {
  buildAbyssalInkGoldScene,
  buildPelagicSwellScene,
  buildSupercellMesocycloneScene,
} from './cinema-scenes-fluid.js';
import {
  buildTek2465BScene,
  buildMarantz2130Scene,
  buildMcIntoshMpi4Scene,
  buildTek545BScene,
  buildTek1720Scene,
} from './cinema-scenes-scopes.js';
import {
  buildSonyTurntableScene,
  buildMetroMonorailScene,
  buildOrbitalObservatoryScene,
  buildSubglacialCavernScene,
  buildHydrothermalVentsScene,
} from './cinema-scenes-rebuilds.js';
import {
  buildKyotoBambooRainScene,
  buildVeniceCanalScene,
  buildCosmicWebScene,
  buildLigoChirpScene,
  buildCernLhcScene,
} from './cinema-scenes-batch3.js';
import {
  buildGargantuaAccretionScene,
  buildFerrofluidCrownScene,
  buildTeslaPlasmaScene,
  buildAnamorphicRigScene,
  buildBoseEinsteinScene,
} from './cinema-scenes-batch4.js';
import {
  buildCathedralRoseScene,
  buildHolographicStageScene,
  buildInfinityMirrorScene,
  buildKineticChandelierScene,
  buildNeonGalleryScene,
} from './cinema-scenes-batch5.js';
import {
  buildQuantumBlochScene,
  buildFogMatrixScene,
  buildSchlierenMachScene,
  buildStarlingMurmurationScene,
  buildBrutalistSanctuaryScene,
} from './cinema-scenes-batch6.js';
import {
  buildKineticCurlAcceleratorScene,
  buildCymaticFerrofluidPlateScene,
  buildDeepWebLaserMatrixScene,
  buildIkedaAcousticPyroScene,
} from './cinema-scenes-kinetic.js';
import { NavierStokesSolver } from './fluid-solver.js';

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
 * Reusable spherical-billboard volumetric cloud InstancedMesh (1 draw call for 100+ soft clouds).
 * Uses procedural cloudSpriteA with strict zero-alpha borders so quad edges are never visible.
 */
function createVolumetricCloudBatch({
  count,
  cloudTex,
  populateFn,
  fragmentBody,
  uniforms = {},
  blending = THREE.NormalBlending,
} = {}) {
  const geo = new THREE.PlaneGeometry(1, 1);
  const aOffset = new Float32Array(count * 3);
  const aScaleRot = new Float32Array(count * 4); // x: size, y: rot, z: phase, w: layer/species
  const aParams = new Float32Array(count * 4);   // custom per-cloud attributes

  for (let i = 0; i < count; i++) {
    populateFn(i, aOffset, aScaleRot, aParams);
  }

  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(aOffset, 3));
  geo.setAttribute('aScaleRot', new THREE.InstancedBufferAttribute(aScaleRot, 4));
  geo.setAttribute('aParams', new THREE.InstancedBufferAttribute(aParams, 4));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending,
    uniforms: {
      uCloudTex: { value: cloudTex },
      uTime: { value: 0 },
      uSlowTime: { value: 0 },
      uIncandescence: { value: 0.45 },
      uCoreFlash: { value: 0.0 },
      ...uniforms,
    },
    vertexShader: `
      attribute vec3 aOffset;
      attribute vec4 aScaleRot;
      attribute vec4 aParams;

      uniform float uTime;
      uniform float uSlowTime;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec4 vParams;
      varying float vLayer;
      varying float vLife;

      void main() {
        vUv = uv;
        vParams = aParams;
        vLayer = aScaleRot.w;

        // Animated cloud center override hook
        vec3 center = aOffset;
        float life = 0.5;
        float size = aScaleRot.x;
        float rot = aScaleRot.y + uSlowTime * aParams.w;

        if (aParams.x > 0.001) {
          // Rising buoyant volcanic plume mode: aParams.x = riseRate, aParams.y = maxH, aParams.z = windX
          life = fract(aScaleRot.z + uSlowTime * aParams.x);
          float swell = 0.65 + pow(life, 0.85) * 2.15;
          size *= swell;
          center.y += pow(life, 0.88) * aParams.y;
          center.x += pow(life, 1.35) * aParams.z + sin(uSlowTime * 0.45 + aScaleRot.z * 9.0) * (1.2 + life * 2.4);
          center.z += cos(uSlowTime * 0.35 + aScaleRot.z * 7.0) * (0.8 + life * 1.8);
        } else {
          // Gentle orbital / breathing volumetric nebula mode
          float ang = uSlowTime * aParams.y;
          float ca = cos(ang);
          float sa = sin(ang);
          center.xz = mat2(ca, -sa, sa, ca) * center.xz;
          center += normalize(center + vec3(0.0001)) * sin(uSlowTime * 0.55 + aScaleRot.z * 6.283) * aParams.z;
          life = aScaleRot.z;
        }
        vLife = life;

        // Camera-facing spherical billboard in view space
        float cr = cos(rot);
        float sr = sin(rot);
        vec2 rotated = mat2(cr, -sr, sr, cr) * (position.xy * size);

        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 worldPos = center + camRight * rotated.x + camUp * rotated.y;
        vWorldPos = worldPos;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uCloudTex;
      uniform float uTime;
      uniform float uSlowTime;
      uniform float uIncandescence;
      uniform float uCoreFlash;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec4 vParams;
      varying float vLayer;
      varying float vLife;

      ${fragmentBody}
    `,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Matrix4();
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, dummy);
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;

  return {
    mesh,
    material: mat,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

// ============================================================================
// SCENE 1: CALDERA INFRASOUND (CINEMA 3D) — VOLCANIC CFD BENCHMARK
// ============================================================================
function bakeVolcanoFluidMaskTexture(size = 256, span = 88.0, centerX = 0.0, centerZ = -4.5) {
  const data = new Uint8Array(size * size * 4);
  const eps = span / size;
  let ptr = 0;

  for (let iy = 0; iy < size; iy++) {
    const v = (iy + 0.5) / size;
    const z = centerZ + (v - 0.5) * span;
    for (let ix = 0; ix < size; ix++) {
      const u = (ix + 0.5) / size;
      const x = centerX + (u - 0.5) * span;

      const ev = evalVolcanoTerrain(x, z);
      const ex = evalVolcanoTerrain(x + eps, z).y - evalVolcanoTerrain(x - eps, z).y;
      const ez = evalVolcanoTerrain(x, z + eps).y - evalVolcanoTerrain(x, z - eps).y;

      // Downhill gradient (-dy/dx, -dy/dz) normalized for slope gravity pass
      let gx = -ex;
      let gz = -ez;
      const len = Math.hypot(gx, gz);
      if (len > 1e-4) {
        gx = Math.max(-1, Math.min(1, gx / (len + 0.15)));
        gz = Math.max(-1, Math.min(1, gz / (len + 0.15)));
      } else {
        // Gentle radial outward fallback right on the summit lip
        const rx = x - centerX;
        const rz = z - centerZ;
        const rLen = Math.hypot(rx, rz) + 1e-4;
        gx = (rx / rLen) * 0.45;
        gz = (rz / rLen) * 0.45;
      }

      // Solid basalt wall obstacle outside crater lake & lava drainage gullies (causes real fluid deflection & eddies!)
      const isFluidChannel = ev.craterLake > 0.08 || ev.magma > 0.14;
      const rDist = Math.hypot(x - centerX, z - centerZ);
      const obstacle = (!isFluidChannel && rDist > 5.8 && ev.y > 0.6) ? 255 : 0;

      data[ptr++] = obstacle;
      data[ptr++] = Math.max(0, Math.min(255, Math.round((gx * 0.5 + 0.5) * 255)));
      data[ptr++] = Math.max(0, Math.min(255, Math.round((gz * 0.5 + 0.5) * 255)));
      data[ptr++] = Math.max(0, Math.min(255, Math.round(Math.min(1.0, ev.craterLake * 1.15) * 255)));
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function buildCalderaInfrasoundScene(scene, library, options = {}) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  const renderer = options.renderer || null;

  scene.background = new THREE.Color(0x030307);
  scene.fog = new THREE.FogExp2(0x050408, 0.0044);
  scene.environment = library.envRT.texture;

  // Baked terrain canyon/channel obstacle mask & downhill slope gradient for GPU Navier-Stokes magma flow
  const volcanoFluidSpan = 88.0;
  const volcanoMaskTex = track(bakeVolcanoFluidMaskTexture(256, volcanoFluidSpan, 0.0, -4.5));

  const magmaSolver = track(new NavierStokesSolver(renderer, {
    profile: 'magma',
    aspect: 1.0,
    qualityTier: options.qualityTier ?? 0,
    isSoftwareGl: Boolean(options.isSoftwareGl),
    obstacleTex: volcanoMaskTex,
    slopeTex: volcanoMaskTex,
    baseVelHeight: 224,
    dyeMultiplier: 2.0,
    jacobiIterations: 18,
  }));

  // Secondary lightweight thermal buoyancy solver driving curling pyroclastic ash-plume turbulence
  const ashSolver = track(new NavierStokesSolver(renderer, {
    profile: 'storm',
    aspect: 1.0,
    qualityTier: options.qualityTier ?? 0,
    isSoftwareGl: Boolean(options.isSoftwareGl),
    baseVelHeight: 128,
    dyeMultiplier: 1.5,
    jacobiIterations: 14,
  }));

  const configureCalderaFluids = (t, bass, mid, high, gain = 1.0) => {
    const slow = t * 0.40;
    const surge = (0.72 + bass * 0.95) * gain;
    const shearDrive = (0.58 + mid * 0.72 + high * 0.35) * gain;

    // 1. Magma Solver: central caldera boiling vent + 5 radial breach surges down terrain gullies
    magmaSolver.resetEmitters();
    magmaSolver.setEmitter(0, {
      x: 0.50 + 0.014 * Math.sin(slow * 0.9),
      y: 0.50 + 0.014 * Math.cos(slow * 0.7),
      radius: 0.072,
      fx: Math.cos(slow * 0.85) * 0.35 * shearDrive,
      fy: Math.sin(slow * 0.75) * 0.35 * shearDrive,
      temp: 1.45 + bass * 0.65,
      dyeR: 1.65 * (0.85 + bass * 0.45),
      dyeG: 1.15,
      dyeB: 0.0,
      dyeA: 1.25,
      active: 1.0,
    });
    const gullyAngles = [0.22, 1.38, 2.55, 3.85, 5.15];
    for (let i = 0; i < gullyAngles.length; i++) {
      const a = gullyAngles[i] + Math.sin(slow * 0.5 + i) * 0.14;
      const dist = 0.078;
      magmaSolver.setEmitter(i + 1, {
        x: 0.50 + Math.cos(a) * dist,
        y: 0.50 + Math.sin(a) * dist,
        radius: 0.044,
        fx: Math.cos(a) * 1.12 * surge,
        fy: Math.sin(a) * 1.12 * surge,
        temp: 1.25 + bass * 0.58,
        dyeR: 1.42 * (0.82 + bass * 0.45),
        dyeG: 0.85,
        dyeB: 0.0,
        dyeA: 0.95,
        active: 1.0,
      });
    }

    // 2. Pyroclastic Ash Plume Solver: strong upward thermal buoyancy & downwind curl
    ashSolver.resetEmitters();
    ashSolver.setEmitter(0, {
      x: 0.46 + 0.045 * Math.sin(slow * 0.8),
      y: 0.14,
      radius: 0.095,
      fx: (0.48 + 0.25 * Math.sin(slow * 0.6)) * shearDrive,
      fy: (1.55 + bass * 0.75) * surge,
      temp: 1.35 + bass * 0.65,
      dyeR: 1.45,
      dyeG: 0.95 + bass * 0.45,
      dyeB: 0.0,
      dyeA: 1.0,
      active: 1.0,
    });
    ashSolver.setEmitter(1, {
      x: 0.55 + 0.05 * Math.cos(slow * 0.7),
      y: 0.28,
      radius: 0.085,
      fx: (0.82 + 0.30 * Math.cos(slow * 0.9)) * shearDrive,
      fy: (1.15 + mid * 0.55) * surge,
      temp: 1.05 + mid * 0.45,
      dyeR: 1.15,
      dyeG: 0.72,
      dyeB: 0.0,
      dyeA: 0.85,
      active: 1.0,
    });
  };

  // 1. Atmospheric Volcanic Midnight Sky Dome (deep obsidian-indigo so lava & embers pop)
  const skyGeo = track(new THREE.SphereGeometry(280, 48, 32));
  const skyMat = track(new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uIncandescence: { value: 0.45 },
      uLightning: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uIncandescence;
      uniform float uLightning;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, -0.2, 1.0);
        vec3 zenith = vec3(0.004, 0.007, 0.020);
        vec3 midSky = vec3(0.012, 0.009, 0.018);
        vec3 horizon = vec3(0.042, 0.011, 0.008);
        vec3 col = mix(horizon, midSky, smoothstep(-0.02, 0.24, h));
        col = mix(col, zenith, smoothstep(0.18, 0.72, h));

        // Subtle localized caldera glow scattered in high-altitude sulfur haze behind summit
        vec3 summitDir = normalize(vec3(0.0, 0.14, -1.0));
        float craterGlow = pow(max(0.0, dot(vDir, summitDir)), 7.5);
        col += vec3(0.26, 0.052, 0.010) * craterGlow * (0.35 + uIncandescence * 0.55);

        // Brief distant storm sky scatter during volcanic lightning discharge
        col += vec3(0.12, 0.16, 0.34) * uLightning * smoothstep(-0.05, 0.45, h) * 0.38;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  // Distant high-altitude stars visible above volcanic horizon
  const stars = track(createDeepStarfield({ count: 3200, radius: 245, galaxyTilt: 0.55 }));
  scene.add(stars.mesh);

  // 2. High-Resolution Displaced 3D Volcanic Stratovolcano & Wide 32:9 Basalt Range
  const segX = 200;
  const segZ = 148;
  const terrainW = 210; // Sweeps far beyond 32:9 ultrawide wings with zero edge cutoffs
  const terrainD = 128;
  const terrainGeo = track(new THREE.PlaneGeometry(terrainW, terrainD, segX, segZ));
  terrainGeo.rotateX(-Math.PI * 0.5);

  const pos = terrainGeo.attributes.position;
  const aMagma = new Float32Array(pos.count * 3); // x: lavaChannel, y: craterLake, z: ridgeMask
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const ev = evalVolcanoTerrain(x, z);
    pos.setY(i, ev.y);
    aMagma[i * 3] = ev.magma;
    aMagma[i * 3 + 1] = ev.craterLake;
    aMagma[i * 3 + 2] = ev.ridge;
  }
  terrainGeo.setAttribute('aMagma', new THREE.BufferAttribute(aMagma, 3));
  terrainGeo.computeVertexNormals();

  // Custom PBR Basalt Material + Real GPU Navier-Stokes Magma Channels & Shear-Torn Crusts
  const lavaUniforms = {
    uSlowTime: { value: 0 },
    uIncandescence: { value: 0.48 },
    uCoreFlash: { value: 0.0 },
    uLightning: { value: 0.0 },
    uNoiseLut: { value: library.noiseLut },
    uCraterPos: { value: new THREE.Vector3(0, 9.2, -4.5) },
    uMagmaScalar: { value: magmaSolver.scalarTexture },
    uMagmaNormal: { value: magmaSolver.normalTexture },
    uFluidSpan: { value: volcanoFluidSpan },
  };

  const terrainMat = track(new THREE.MeshStandardMaterial({
    color: 0x4e4a50, // Deep obsidian-charcoal basalt so molten crimson/orange channels sing!
    map: library.basalt.map,
    normalMap: library.basalt.normalMap,
    normalScale: new THREE.Vector2(2.1, 2.1),
    roughnessMap: library.basalt.roughnessMap,
    roughness: 0.94,
    metalness: 0.06,
    envMapIntensity: 0.24,
  }));

  terrainMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lavaUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec3 aMagma;
         varying vec3 vWorldPos;
         varying vec3 vMagmaData;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vMagmaData = aMagma;
         vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uSlowTime;
         uniform float uIncandescence;
         uniform float uCoreFlash;
         uniform float uLightning;
         uniform sampler2D uNoiseLut;
         uniform vec3 uCraterPos;
         uniform sampler2D uMagmaScalar;
         uniform sampler2D uMagmaNormal;
         uniform float uFluidSpan;
         varying vec3 vWorldPos;
         varying vec3 vMagmaData;

         vec3 blackbodyRamp(float temp) {
           vec3 c0 = vec3(0.012, 0.003, 0.003);
           vec3 c1 = vec3(0.52, 0.015, 0.002);
           vec3 c2 = vec3(1.55, 0.24, 0.012);
           vec3 c3 = vec3(2.85, 1.32, 0.30);
           if (temp < 0.34) return mix(c0, c1, temp / 0.34);
           if (temp < 0.72) return mix(c1, c2, (temp - 0.34) / 0.38);
           return mix(c2, c3, clamp((temp - 0.72) / 0.28, 0.0, 1.0));
         }`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         // Map world XZ directly into the GPU Navier-Stokes magma solver domain centered on the caldera
         vec2 rel = vWorldPos.xz - uCraterPos.xz;
         float rDist = length(rel);
         vec2 fluidUv = rel / uFluidSpan + 0.5;
         float inDomain = step(0.01, fluidUv.x) * step(fluidUv.x, 0.99) * step(0.01, fluidUv.y) * step(fluidUv.y, 0.99);

         vec4 cfd = texture2D(uMagmaScalar, clamp(fluidUv, vec2(0.005), vec2(0.995))) * inDomain;
         vec3 cfdN = texture2D(uMagmaNormal, clamp(fluidUv, vec2(0.005), vec2(0.995))).xyz * 2.0 - 1.0;

         // Advected molten lava heat (cfd.r) + live fluid strain/shear tearing dark cooling crusts open (cfd.b)!
         float fluidHeat = clamp(cfd.r * 0.78 + cfd.g * 0.28, 0.0, 1.45);
         float fluidShear = clamp(cfd.b, 0.0, 1.8);

         // Organic fluid-warped viscous lava streams & cooling basalt pahoehoe rafts (zero uniform Voronoi spiderweb!)
         vec4 nWarp = texture2D(uNoiseLut, vWorldPos.xz * 0.065 + vec2(0.0, uSlowTime * 0.012));
         vec2 flowUv = vWorldPos.xz * 0.11 + cfdN.xy * 0.44 + (nWarp.rg - 0.5) * 0.32;
         vec4 nCrust = texture2D(uNoiseLut, flowUv);
         vec4 nFine = texture2D(uNoiseLut, vWorldPos.xz * 0.24 - cfdN.xy * 0.24 + (nWarp.gr - 0.5) * 0.18);

         // Molten river core glows white-orange along channel centerline while dark basalt rafts fracture along shear lines!
         float chanMask = smoothstep(0.18, 0.86, max(vMagmaData.x, fluidHeat * 0.85));
         float coreStream = pow(chanMask, 1.85) * (0.45 + 0.65 * smoothstep(0.24, 0.82, nCrust.r * 0.55 + nFine.g * 0.45));
         float raftEdge = (1.0 - smoothstep(0.03, 0.26 + fluidShear * 0.14, nCrust.b)) * (0.35 + 0.65 * nFine.r) * (1.0 - coreStream * 0.5);
         float shearTear = smoothstep(0.12, 0.78, fluidShear) * (0.50 + 0.55 * nFine.g);
         float moltenRiver = clamp(coreStream * 0.88 + raftEdge * 0.42 + shearTear * 0.78, 0.0, 1.40);

         float lakeMask = smoothstep(0.20, 0.84, vMagmaData.y);

         // Magma temperature: blazing HDR inside molten river cores, fluid eddies & caldera lake; dark crust rafts along banks
         float chanTemp = chanMask * (0.12 + moltenRiver * 0.78 + fluidHeat * 0.44) * (0.78 + uIncandescence * 0.42 + uCoreFlash * 0.30);
         float lakeTemp = lakeMask * (0.56 + (0.45 + 0.55 * nCrust.r) * 0.48 + fluidShear * 0.30) * (0.88 + uIncandescence * 0.46 + uCoreFlash * 0.38);
         float microVents = smoothstep(0.88, 0.99, nFine.g) * smoothstep(20.0, 5.0, rDist) * 0.22 * uIncandescence;

         float finalTemp = clamp(max(max(chanTemp, lakeTemp), microVents), 0.0, 1.22);
         vec3 magmaCol = blackbodyRamp(finalTemp) * smoothstep(0.07, 0.22, finalTemp);

         // Localized physical crater radiative under-bounce strictly on upper caldera rim & ridges
         float dCrater = length(vWorldPos - uCraterPos);
         float bounce = exp(-dCrater * 0.19) * (0.11 + uIncandescence * 0.20 + uCoreFlash * 0.18);
         vec3 ridgeBounce = vec3(0.65, 0.10, 0.012) * bounce * (0.20 + vMagmaData.z * 0.85);

         // Subtle volcanic lightning reflection across high rocky slopes
         vec3 stormFlash = vec3(0.32, 0.42, 0.88) * uLightning * exp(-dCrater * 0.045) * 0.26;

         totalEmissiveRadiance += magmaCol + ridgeBounce + stormFlash;`
      );
  };

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  scene.add(terrainMesh);

  // 3. Distant Receding Volcanic Silhouette Ranges (Atmospheric Depth Across 32:9)
  const bgRangeGeo = track(new THREE.PlaneGeometry(340, 58, 128, 24));
  const bgPos = bgRangeGeo.attributes.position;
  for (let i = 0; i < bgPos.count; i++) {
    const x = bgPos.getX(i);
    const y = bgPos.getY(i);
    const u = (x + 170) / 340;
    const ridge = tileableRidged2D(u, 0.35, 7, 4, 211) * 18.0 + tileableFbm2D(u, 0.65, 5, 3, 73) * 8.0;
    // Keep center valley slightly recessed so hero volcano dominates cleanly
    const centerDip = 1.0 - 0.52 * Math.exp(-Math.pow(x / 36.0, 2.0));
    const topMask = Math.max(0, (y + 29) / 58);
    bgPos.setY(i, (y + ridge * topMask * centerDip) - 5.0);
  }
  bgRangeGeo.computeVertexNormals();
  const bgRangeMat = track(new THREE.MeshStandardMaterial({
    color: 0x07060a,
    roughness: 0.97,
    metalness: 0.02,
    envMapIntensity: 0.14,
  }));
  const bgRangeMesh = new THREE.Mesh(bgRangeGeo, bgRangeMat);
  bgRangeMesh.position.set(0, -1.5, -78);
  scene.add(bgRangeMesh);

  // 4. Physically Attenuated Lighting Rig (True Inverse-Square Crater Glow + Crisp Cool Moonlight Rim)
  const hemiLight = new THREE.HemisphereLight(0x283a68, 0x160704, 0.22);
  scene.add(hemiLight);

  const moonRim = new THREE.DirectionalLight(0x6d92d0, 0.68);
  moonRim.position.set(-48, 36, -24);
  scene.add(moonRim);

  const fillKey = new THREE.DirectionalLight(0x9a441e, 0.10);
  fillKey.position.set(22, 14, 34);
  scene.add(fillKey);

  // Inverse-square decay (2.0) illuminates upper caldera rim & ridges without flooding lower obsidian flanks!
  const craterLight = new THREE.PointLight(0xff3c0a, 24, 46, 2.0);
  craterLight.position.set(0, 11.4, -4.5);
  scene.add(craterLight);

  const lightningLight = new THREE.PointLight(0xa8b8ff, 0, 75, 2.0);
  lightningLight.position.set(2.2, 20.0, -5.0);
  scene.add(lightningLight);

  // 5. Dense Slow-Billowing Volumetric Ash Plume coupled to Live Thermal Buoyancy CFD Solver
  const rand = mulberry32(8821);
  const ashPlume = track(createVolumetricCloudBatch({
    count: 140,
    cloudTex: library.cloudSpriteA,
    blending: THREE.NormalBlending,
    uniforms: {
      uCraterPos: { value: new THREE.Vector3(0, 9.6, -4.5) },
      uLightPos: { value: new THREE.Vector3(2.2, 21.0, -5.0) },
      uLightning: { value: 0.0 },
      uAshScalar: { value: ashSolver.scalarTexture },
      uAshNormal: { value: ashSolver.normalTexture },
    },
    populateFn: (i, aOffset, aScaleRot, aParams) => {
      const isAnvil = i >= 100;
      const ang = rand() * Math.PI * 2;
      const spread = isAnvil ? (2.5 + rand() * 8.5) : (0.4 + rand() * 3.2);
      aOffset[i * 3] = Math.cos(ang) * spread;
      aOffset[i * 3 + 1] = isAnvil ? (17.0 + rand() * 4.5) : (8.8 + rand() * 2.2);
      aOffset[i * 3 + 2] = -4.5 + Math.sin(ang) * spread * 0.8;

      aScaleRot[i * 4] = isAnvil ? (9.5 + rand() * 9.0) : (5.8 + rand() * 6.5);
      aScaleRot[i * 4 + 1] = rand() * Math.PI * 2;
      aScaleRot[i * 4 + 2] = rand(); // lifecycle phase
      aScaleRot[i * 4 + 3] = isAnvil ? 1.0 : 0.0;

      // Heavy, hypnotic slow rise speed (geological scale!)
      aParams[i * 4] = isAnvil ? (0.018 + rand() * 0.016) : (0.032 + rand() * 0.024);
      aParams[i * 4 + 1] = isAnvil ? (9.0 + rand() * 6.0) : (18.5 + rand() * 6.5);
      aParams[i * 4 + 2] = (isAnvil ? 14.0 : 7.5) + (rand() - 0.35) * 9.0; // downwind drift
      aParams[i * 4 + 3] = (rand() - 0.5) * 0.14; // gentle rotation speed
    },
    fragmentBody: `
      uniform vec3 uCraterPos;
      uniform vec3 uLightPos;
      uniform float uLightning;
      uniform sampler2D uAshScalar;
      uniform sampler2D uAshNormal;

      void main() {
        // Sample live Navier-Stokes thermal buoyancy ash plume turbulence!
        vec2 plumeUv = clamp(vec2(
          (vWorldPos.x - uCraterPos.x) / 36.0 + 0.44,
          (vWorldPos.y - uCraterPos.y) / 26.0 + 0.08
        ), vec2(0.01), vec2(0.99));
        vec4 cfdAsh = texture2D(uAshScalar, plumeUv);
        vec3 cfdAshN = texture2D(uAshNormal, plumeUv).xyz * 2.0 - 1.0;

        // Subtle fluid curl UV warp on each volumetric ash billow
        vec2 warpedUv = clamp(vUv + cfdAshN.xy * 0.055, vec2(0.005), vec2(0.995));
        vec4 tex = texture2D(uCloudTex, warpedUv);
        float density = tex.a * (0.72 + clamp(cfdAsh.r * 0.42, 0.0, 0.58));
        if (density < 0.012) discard;

        // Smooth lifecycle fade at base birth and upper dissipation
        float lifeFade = smoothstep(0.0, 0.14, vLife) * smoothstep(1.0, 0.58, vLife);
        float alpha = density * lifeFade * (vLayer > 0.5 ? 0.46 : 0.62);

        // Pseudo-3D billowing normal perturbed by live CFD normalFBO for authentic turbulent folds!
        vec2 nXY = normalize((tex.rg * 2.0 - 1.0) + cfdAshN.xy * 0.48);
        float thickness = tex.b;

        // Steep inverse-distance under-illumination strictly at the lower plume belly facing the magma lake!
        vec3 toCrater = uCraterPos - vWorldPos;
        float distC = length(toCrater);
        float underBias = clamp(0.48 - nXY.y * 0.78 + cfdAsh.b * 0.20, 0.02, 1.0);
        float heightFade = exp(-max(0.0, vWorldPos.y - uCraterPos.y) * 0.16);
        float craterScatter = exp(-distC * 0.12) * underBias * heightFade * (0.88 + uIncandescence * 0.95 + uCoreFlash * 0.65 + cfdAsh.g * 0.28);

        // Localized internal volcanic lightning pocket illuminating nearby billowing soot folds (never washes the whole plume blue!)
        float distL = length(uLightPos - vWorldPos);
        float boltScatter = exp(-distL * 0.26) * uLightning * (0.35 + thickness * 0.65);

        // Menacing dark pyroclastic charcoal soot base lit warmly from beneath by molten caldera fire!
        vec3 ashBase = mix(vec3(0.007, 0.006, 0.009), vec3(0.024, 0.024, 0.032), smoothstep(-0.2, 0.88, nXY.y - nXY.x * 0.45));
        vec3 magmaLight = mix(vec3(0.75, 0.09, 0.010), vec3(1.55, 0.42, 0.045), clamp(craterScatter * 1.15, 0.0, 1.0)) * craterScatter * 1.15;
        vec3 elecLight = vec3(0.55, 0.68, 1.45) * boltScatter * 0.62;

        vec3 col = ashBase + min(magmaLight, vec3(1.22, 0.46, 0.10)) + elecLight;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  }));
  scene.add(ashPlume.mesh);

  // 6. Rare Branching 3D Volcanic Lightning Inside the Ash Column
  const buildFractalBoltSegments = (seed) => {
    const r = mulberry32(seed);
    const pts = [];
    const subdivide = (a, b, disp, depth) => {
      if (depth <= 0) {
        pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
        return;
      }
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      mid.x += (r() - 0.5) * disp;
      mid.y += (r() - 0.5) * disp * 0.45;
      mid.z += (r() - 0.5) * disp * 0.8;
      subdivide(a, mid, disp * 0.54, depth - 1);
      subdivide(mid, b, disp * 0.54, depth - 1);
      if (depth >= 2 && r() > 0.45) {
        const br = mid.clone().add(new THREE.Vector3(
          (r() - 0.5) * disp * 1.8,
          -(0.8 + r() * disp * 1.2),
          (r() - 0.5) * disp * 1.4
        ));
        subdivide(mid, br, disp * 0.42, depth - 2);
      }
    };
    subdivide(new THREE.Vector3(1.8, 25.5, -4.6), new THREE.Vector3(-0.6, 12.2, -4.2), 3.6, 4);
    subdivide(new THREE.Vector3(3.4, 24.0, -5.2), new THREE.Vector3(5.8, 15.0, -4.8), 2.5, 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  };
  const boltGeo = track(buildFractalBoltSegments(4242));
  const boltMat = track(new THREE.LineBasicMaterial({
    color: new THREE.Color(2.2, 2.35, 3.8), // HDR blue-white discharge triggers crisp selective bloom!
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const boltLines = new THREE.LineSegments(boltGeo, boltMat);
  scene.add(boltLines);

  // 7. 30,000 GPU-Driven Slowly Lofting Glowing Embers
  const embers = track(createVolcanicEmberSystem({ count: 30000 }));
  scene.add(embers.mesh);

  const lookTarget = new THREE.Vector3(0, 8.2, -4.5);
  let lastBass = 0.45;
  let lastMid = 0.35;
  let lastHigh = 0.25;
  let lastGain = 1.0;

  return {
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: 40,
    initialTime: 4.5,
    exposure: 0.94,
    chromatic: 0.0011,
    vignette: 0.30,
    grain: 0.015,
    bloom: { threshold: 1.50, strength: 0.28, radius: 0.24 },
    cameraConfig: { baseDist: 36.0, heroHalfWidth: 16.5, margin: 1.12, minFactor: 0.92, maxFactor: 1.44 },

    warmup(ren, steps = 72, audioData = null, opts = {}) {
      if (!ren) return;
      const qt = opts.qualityTier ?? (options.qualityTier ?? 0);
      const sw = opts.isSoftwareGl ?? Boolean(options.isSoftwareGl);
      magmaSolver.syncBudget(ren, { aspect: 1.0, qualityTier: qt, isSoftwareGl: sw });
      ashSolver.syncBudget(ren, { aspect: 1.0, qualityTier: qt, isSoftwareGl: sw });
      const b0 = audioData?.bass ?? 0.55;
      const m0 = audioData?.mid ?? 0.42;
      const h0 = audioData?.high ?? 0.32;
      magmaSolver.warmup(ren, steps, (_s, _i, _tot, t) => {
        configureCalderaFluids(t + 1.0, b0, m0, h0, 1.0);
      }, 1 / 60);
      ashSolver.warmup(ren, Math.max(48, Math.round(steps * 0.8)), (_s, _i, _tot, t) => {
        configureCalderaFluids(t + 1.0, b0, m0, h0, 1.0);
      }, 1 / 60);
      lavaUniforms.uMagmaScalar.value = magmaSolver.scalarTexture;
      lavaUniforms.uMagmaNormal.value = magmaSolver.normalTexture;
      ashPlume.material.uniforms.uAshScalar.value = ashSolver.scalarTexture;
      ashPlume.material.uniforms.uAshNormal.value = ashSolver.normalTexture;
    },

    update({ ballistics, camera, adaptiveDist, yaw, pitch, pixelRatio, stageRig = 0, ballisticsMode = 'precision', pointer = null }) {
      const b = ballistics;
      lastBass = b.bass;
      lastMid = b.mid;
      lastHigh = b.high;
      lastGain = ballisticsMode === 'fast' ? 1.16 : ballisticsMode === 'smooth' ? 0.78 : ballisticsMode === 'analog' ? 0.66 : 1.0;

      configureCalderaFluids(b.simTime, b.bass, b.mid, b.high, lastGain);
      if (pointer && pointer.active > 0.01) {
        magmaSolver.setPointerWake({
          x: pointer.u,
          y: pointer.v,
          dx: pointer.du * 16.0 * lastGain,
          dy: pointer.dv * 16.0 * lastGain,
          radius: 0.055,
          active: Math.min(0.85, pointer.active),
          dyeR: 1.25,
          dyeG: 0.85,
          dyeB: 0.0,
          dyeA: 0.9,
        });
        ashSolver.setPointerWake({
          x: pointer.u,
          y: pointer.v,
          dx: pointer.du * 18.0 * lastGain,
          dy: pointer.dv * 18.0 * lastGain,
          radius: 0.068,
          active: Math.min(0.85, pointer.active),
          dyeR: 0.85,
          dyeG: 0.55,
          dyeB: 0.0,
          dyeA: 0.7,
        });
      }

      lavaUniforms.uSlowTime.value = b.slowTime;
      lavaUniforms.uIncandescence.value = b.incandescence;
      lavaUniforms.uCoreFlash.value = b.coreFlash;
      lavaUniforms.uLightning.value = b.lightningFlash;

      skyMat.uniforms.uIncandescence.value = b.incandescence;
      skyMat.uniforms.uLightning.value = b.lightningFlash;

      // Stage Lighting Rig presets: 0=Studio Rig, 1=Cinema Beam, 2=Dual Rim, 3=Blackout
      if (stageRig === 1) {
        // Cinema Beam: dramatic high-contrast overhead cold lunar key + deep shadow floor
        hemiLight.intensity = 0.14;
        moonRim.color.setHex(0xa8c8ff);
        moonRim.intensity = 1.38;
        fillKey.color.setHex(0xd46028);
        fillKey.intensity = 0.22;
      } else if (stageRig === 2) {
        // Dual Rim: complementary cyan-blue & magenta-crimson architectural rim washes
        hemiLight.intensity = 0.26;
        moonRim.color.setHex(0x38bdf8);
        moonRim.intensity = 1.45;
        fillKey.color.setHex(0xf43f5e);
        fillKey.intensity = 0.92;
      } else if (stageRig === 3) {
        // Blackout: mastering darkroom — pure volcanic incandescence with zero ambient fill
        hemiLight.intensity = 0.03;
        moonRim.color.setHex(0x4b6490);
        moonRim.intensity = 0.14;
        fillKey.color.setHex(0x55220e);
        fillKey.intensity = 0.02;
      } else {
        // Studio Rig: balanced moonlight rim + grounded basalt fill
        hemiLight.intensity = 0.22;
        moonRim.color.setHex(0x6d92d0);
        moonRim.intensity = 0.68;
        fillKey.color.setHex(0x9a441e);
        fillKey.intensity = 0.10;
      }

      // Dynamic physically-attenuated crater illumination pulsing smoothly with sub-bass pressure
      const rigCraterMul = stageRig === 3 ? 0.85 : stageRig === 1 ? 1.15 : 1.0;
      craterLight.intensity = (24 + b.incandescence * 28 + b.coreFlash * 28) * rigCraterMul;
      lightningLight.intensity = b.lightningFlash * 28;

      // Rare branching lightning placement & intensity
      boltMat.opacity = b.lightningFlash;
      if (b.lightningFlash > 0.01) {
        const s = b.lightningSeed;
        boltLines.rotation.y = (s % 1.2) - 0.6;
        boltLines.position.x = Math.sin(s * 3.1) * 2.4;
      }

      ashPlume.material.uniforms.uTime.value = b.simTime;
      ashPlume.material.uniforms.uSlowTime.value = b.slowTime;
      ashPlume.material.uniforms.uIncandescence.value = b.incandescence;
      ashPlume.material.uniforms.uCoreFlash.value = b.coreFlash;
      ashPlume.material.uniforms.uLightning.value = b.lightningFlash;

      embers.update(b, pixelRatio);
      stars.update(b.time, pixelRatio);

      // Slow majestic helicopter/drone orbital drift + pointer parallax + subtle seismic tremor
      const driftYaw = Math.sin(b.slowTime * 0.14) * 0.14 + yaw * 0.45;
      const elev = 12.6 + Math.sin(b.slowTime * 0.10) * 0.9 + pitch * 5.2;
      camera.position.set(
        Math.sin(driftYaw) * adaptiveDist + b.tremorX * 14.0,
        elev + b.tremorY * 14.0,
        -4.5 + Math.cos(driftYaw) * adaptiveDist + b.tremorZ * 10.0
      );
      camera.lookAt(lookTarget.x + b.tremorX * 4.0, lookTarget.y + b.tremorY * 4.0, lookTarget.z);

      return {
        heatShimmer: 0.0014 + b.incandescence * 0.0018,
        shockStrength: b.shockwaveAmp * 0.0045,
        shockRadius: b.shockwavePhase * 0.85,
        shockCenterX: 0.5,
        shockCenterY: 0.52,
      };
    },

    preRender(ren, _cam, { qualityTier = 0, isSoftwareGl = false, dt = 1 / 60, time = 0 } = {}) {
      const mRe = magmaSolver.syncBudget(ren, { aspect: 1.0, qualityTier, isSoftwareGl });
      const aRe = ashSolver.syncBudget(ren, { aspect: 1.0, qualityTier, isSoftwareGl });
      if (mRe) {
        magmaSolver.warmup(ren, isSoftwareGl ? 54 : 68, (_s, _i, _tot, t) => {
          configureCalderaFluids(t + 1.0, Math.max(0.45, lastBass), Math.max(0.35, lastMid), Math.max(0.25, lastHigh), lastGain);
        }, 1 / 60);
      }
      if (aRe) {
        ashSolver.warmup(ren, isSoftwareGl ? 42 : 54, (_s, _i, _tot, t) => {
          configureCalderaFluids(t + 1.0, Math.max(0.45, lastBass), Math.max(0.35, lastMid), Math.max(0.25, lastHigh), lastGain);
        }, 1 / 60);
      }
      magmaSolver.step(ren, dt, time);
      ashSolver.step(ren, dt, time);
      lavaUniforms.uMagmaScalar.value = magmaSolver.scalarTexture;
      lavaUniforms.uMagmaNormal.value = magmaSolver.normalTexture;
      ashPlume.material.uniforms.uAshScalar.value = ashSolver.scalarTexture;
      ashPlume.material.uniforms.uAshNormal.value = ashSolver.normalTexture;
    },

    getFluidTelemetry() {
      const primary = magmaSolver.getTelemetry();
      return {
        ...primary,
        plume: ashSolver.getTelemetry(),
      };
    },

    getFluidDebugTexture() {
      return magmaSolver.velocityTexture;
    },

    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// ============================================================================
// SCENE 2: THEIA PLANETARY IMPACT (CINEMA 3D) — CELESTIAL CATACLYSM
// ============================================================================
function buildTheiaImpactScene(scene, library) {
  const disposables = [];
  const track = (obj) => { disposables.push(obj); return obj; };

  scene.background = new THREE.Color(0x010205);
  scene.fog = null;
  scene.environment = library.envRT.texture;

  const sunDir = new THREE.Vector3(-0.76, 0.34, 0.55).normalize();
  const impactWorldPos = new THREE.Vector3(3.15, 0.72, 1.35);

  // 1. Pitch-Black Deep Space Backdrop + Ultra-Subtle Galactic Dust Band + 7,500 Planck Stars
  const spaceGeo = track(new THREE.SphereGeometry(280, 48, 32));
  const spaceMat = track(new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uNoiseLut: { value: library.noiseLut },
      uIncandescence: { value: 0.5 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uNoiseLut;
      uniform float uIncandescence;
      varying vec3 vDir;
      void main() {
        // Subtle inclined Milky Way galactic dust lane spanning 360 degrees over pitch-black space
        float galLat = dot(vDir, normalize(vec3(0.18, 0.90, -0.39)));
        float band = exp(-galLat * galLat * 18.0);
        vec2 uv = vec2(atan(vDir.z, vDir.x) / 6.28318 + 0.5, vDir.y * 0.5 + 0.5);
        vec4 n1 = texture2D(uNoiseLut, uv * vec2(4.0, 2.0));
        vec4 n2 = texture2D(uNoiseLut, uv * vec2(8.0, 4.0) + n1.rg * 0.25);

        vec3 voidCol = vec3(0.002, 0.003, 0.007);
        vec3 dustCol = mix(vec3(0.012, 0.018, 0.038), vec3(0.030, 0.018, 0.014), n2.r);
        vec3 col = voidCol + dustCol * band * (0.35 + n1.g * 0.70) * (1.0 - n2.b * 0.50);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }));
  scene.add(new THREE.Mesh(spaceGeo, spaceMat));

  const stars = track(createDeepStarfield({ count: 7500, radius: 240, galaxyTilt: 0.36 }));
  scene.add(stars.mesh);

  // 2. Proto-Earth: High-Detail Displaced 3D PBR Rocky Planet (`128×96`) with Fractured Glowing Tectonic Crust
  const earthRadius = 4.65;
  const earthCenter = new THREE.Vector3(-1.35, -0.25, 0.0);
  const impactDirEarth = new THREE.Vector3().subVectors(impactWorldPos, earthCenter).normalize();

  const earthGeo = track(new THREE.SphereGeometry(earthRadius, 128, 96));
  const ePos = earthGeo.attributes.position;
  const vTmp = new THREE.Vector3();
  for (let i = 0; i < ePos.count; i++) {
    vTmp.fromBufferAttribute(ePos, i);
    const dir = vTmp.clone().normalize();
    const u = Math.atan2(dir.z, dir.x) / (Math.PI * 2) + 0.5;
    const v = Math.acos(Math.max(-1, Math.min(1, dir.y))) / Math.PI;
    const terrain = tileableFbm2D(u, v, 6, 4, 301) * 0.18 + tileableRidged2D(u, v, 8, 3, 503) * 0.14;
    // Excavated impact crater basin + raised molten shock rim facing Theia
    const align = dir.dot(impactDirEarth);
    const angDist = Math.acos(Math.max(-1, Math.min(1, align)));
    const craterExcavation = -0.58 * Math.exp(-Math.pow(angDist / 0.34, 2.2));
    const craterRim = 0.24 * Math.exp(-Math.pow((angDist - 0.44) / 0.14, 2.0));
    const r = earthRadius + terrain + craterExcavation + craterRim;
    ePos.setXYZ(i, dir.x * r, dir.y * r, dir.z * r);
  }
  earthGeo.computeVertexNormals();

  const earthUniforms = {
    uSlowTime: { value: 0 },
    uIncandescence: { value: 0.52 },
    uCoreFlash: { value: 0.0 },
    uImpactDir: { value: impactDirEarth.clone() },
    uNoiseLut: { value: library.noiseLut },
  };

  const earthMat = track(new THREE.MeshStandardMaterial({
    color: 0x908a86,
    map: library.planetCrust.map,
    normalMap: library.planetCrust.normalMap,
    normalScale: new THREE.Vector2(2.1, 2.1),
    roughnessMap: library.planetCrust.roughnessMap,
    roughness: 0.90,
    metalness: 0.10,
    envMapIntensity: 0.28,
  }));

  earthMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, earthUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocalDir;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalDir = normalize(position);');

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uSlowTime;
         uniform float uIncandescence;
         uniform float uCoreFlash;
         uniform vec3 uImpactDir;
         uniform sampler2D uNoiseLut;
         varying vec3 vLocalDir;

         vec3 magmaHDR(float t) {
           vec3 c1 = vec3(0.62, 0.032, 0.004);
           vec3 c2 = vec3(2.05, 0.46, 0.035);
           vec3 c3 = vec3(3.85, 2.40, 0.92);
           return t < 0.45
             ? mix(c1, c2, clamp(t / 0.45, 0.0, 1.0))
             : mix(c2, c3, clamp((t - 0.45) / 0.55, 0.0, 1.0));
         }`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         vec3 d = normalize(vLocalDir);
         float angDist = acos(clamp(dot(d, normalize(uImpactDir)), -1.0, 1.0));

         // Tri-planar / spherical-safe noise lookup for fractured tectonic plates
         vec2 suv = vec2(atan(d.z, d.x) / 6.28318 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159 + 0.5);
         vec4 nMacro = texture2D(uNoiseLut, suv * vec2(4.0, 2.0) + vec2(uSlowTime * 0.008, 0.0));
         vec4 nCrack = texture2D(uNoiseLut, suv * vec2(7.0, 3.5) + (nMacro.rg - 0.5) * 0.14);

         // Grazing impact molten wound (> 2.5 HDR luminance for natural selective bloom!)
         float woundCore = exp(-pow(angDist / 0.36, 2.0));
         float shockZone = exp(-pow(angDist / 1.18, 1.65));

         // Fractured tectonic Voronoi fissures radiating out from the impact basin
         float vorFissure = pow(1.0 - smoothstep(0.03, 0.34, nCrack.b), 2.1);
         float faultLines = vorFissure * shockZone * (0.65 + 0.65 * nMacro.g);

         float heat = woundCore * (0.85 + 0.45 * (1.0 - nCrack.b)) + faultLines * 0.92;
         heat *= (0.78 + uIncandescence * 0.55 + uCoreFlash * 0.58);

         vec3 emissiveMagma = magmaHDR(clamp(heat, 0.0, 1.4)) * smoothstep(0.07, 0.24, heat);
         totalEmissiveRadiance += emissiveMagma;`
      );
  };

  const earthMesh = new THREE.Mesh(earthGeo, earthMat);
  earthMesh.position.copy(earthCenter);
  scene.add(earthMesh);

  // 3. Physical Fresnel Atmospheric Scattering Shell around Proto-Earth
  const atmoGeo = track(new THREE.SphereGeometry(earthRadius * 1.085, 72, 56));
  const atmoMat = track(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      uImpactDir: { value: impactDirEarth.clone() },
      uIncandescence: { value: 0.5 },
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform vec3 uImpactDir;
      uniform float uIncandescence;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalDir;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.6);
        float sunLit = smoothstep(-0.25, 0.65, dot(N, uSunDir));
        float nearImpact = pow(max(0.0, dot(normalize(vLocalDir), normalize(uImpactDir))), 2.2);

        vec3 rayleigh = vec3(0.24, 0.54, 1.15) * (0.28 + sunLit * 0.95);
        vec3 shockVapor = vec3(1.65, 0.52, 0.14) * nearImpact * (0.85 + uIncandescence * 0.9);
        vec3 col = (rayleigh + shockVapor) * fresnel;
        gl_FragColor = vec4(col, clamp(fresnel * 0.9, 0.0, 1.0));
      }
    `,
  }));
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  atmoMesh.position.copy(earthCenter);
  scene.add(atmoMesh);

  // 4. Theia (Grazing Impactor Protoplanet, `96×72` fractured rocky body)
  const theiaRadius = 2.42;
  const theiaCenter = new THREE.Vector3(5.65, 1.48, 2.05);
  const impactDirTheia = new THREE.Vector3().subVectors(impactWorldPos, theiaCenter).normalize();

  const theiaGeo = track(new THREE.SphereGeometry(theiaRadius, 96, 72));
  const tPos = theiaGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    vTmp.fromBufferAttribute(tPos, i);
    const dir = vTmp.clone().normalize();
    const u = Math.atan2(dir.z, dir.x) / (Math.PI * 2) + 0.5;
    const v = Math.acos(Math.max(-1, Math.min(1, dir.y))) / Math.PI;
    const crag = tileableRidged2D(u, v, 7, 4, 709) * 0.20 + tileableFbm2D(u, v, 5, 3, 919) * 0.12;
    // Sheared & flattened leading hemisphere colliding with Proto-Earth
    const align = dir.dot(impactDirTheia);
    const shear = -0.34 * Math.pow(Math.max(0, align), 2.0);
    const r = theiaRadius + crag + shear;
    tPos.setXYZ(i, dir.x * r, dir.y * r, dir.z * r);
  }
  theiaGeo.computeVertexNormals();

  const theiaUniforms = {
    uSlowTime: { value: 0 },
    uIncandescence: { value: 0.52 },
    uCoreFlash: { value: 0.0 },
    uImpactDir: { value: impactDirTheia.clone() },
    uNoiseLut: { value: library.noiseLut },
  };

  const theiaMat = track(new THREE.MeshStandardMaterial({
    color: 0x9e9288,
    map: library.planetCrust.map,
    normalMap: library.planetCrust.normalMap,
    normalScale: new THREE.Vector2(2.1, 2.1),
    roughnessMap: library.planetCrust.roughnessMap,
    roughness: 0.92,
    metalness: 0.08,
    envMapIntensity: 0.26,
  }));

  theiaMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, theiaUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocalDir;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalDir = normalize(position);');

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uSlowTime;
         uniform float uIncandescence;
         uniform float uCoreFlash;
         uniform vec3 uImpactDir;
         uniform sampler2D uNoiseLut;
         varying vec3 vLocalDir;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         vec3 d = normalize(vLocalDir);
         float face = max(0.0, dot(d, normalize(uImpactDir)));
         vec2 suv = vec2(atan(d.z, d.x) / 6.28318 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159 + 0.5);
         vec4 n = texture2D(uNoiseLut, suv * vec2(5.0, 3.0) - vec2(uSlowTime * 0.01, 0.0));
         float cracks = pow(1.0 - smoothstep(0.03, 0.34, n.b), 2.0);
         float heat = (pow(face, 2.0) * 0.85 + cracks * pow(face, 0.72) * 0.80) * (0.76 + uIncandescence * 0.45 + uCoreFlash * 0.45);
         vec3 lava = mix(vec3(0.95, 0.12, 0.012), vec3(3.4, 1.95, 0.72), clamp(heat, 0.0, 1.0));
         totalEmissiveRadiance += lava * smoothstep(0.12, 0.36, heat) * (0.65 + heat * 0.65);`
      );
  };

  const theiaMesh = new THREE.Mesh(theiaGeo, theiaMat);
  theiaMesh.position.copy(theiaCenter);
  scene.add(theiaMesh);

  // 5. Tightly Sculpted Silicate Impact Vapor Plume (48 Clouds, NormalBlending dark dust + hot core scatter — ZERO brown space wash!)
  const rand = mulberry32(5513);
  const impactPlume = track(createVolumetricCloudBatch({
    count: 48,
    cloudTex: library.cloudSpriteB,
    blending: THREE.NormalBlending,
    uniforms: {
      uImpactPos: { value: impactWorldPos.clone() },
    },
    populateFn: (i, aOffset, aScaleRot, aParams) => {
      const u = i / 48;
      const theta = -0.30 + u * 2.15 + (rand() - 0.5) * 0.28;
      const rad = 0.4 + Math.pow(u, 0.92) * 7.8 + (rand() - 0.5) * 1.1;
      const spreadY = (rand() - 0.5) * (0.8 + u * 2.0);
      aOffset[i * 3] = impactWorldPos.x + Math.cos(theta) * rad * 0.88 - u * 2.4;
      aOffset[i * 3 + 1] = impactWorldPos.y + Math.sin(theta) * rad * 0.42 + spreadY;
      aOffset[i * 3 + 2] = impactWorldPos.z + Math.sin(theta) * rad * 0.52;

      aScaleRot[i * 4] = 1.6 + Math.pow(u, 0.72) * 3.4 + rand() * 1.1;
      aScaleRot[i * 4 + 1] = rand() * Math.PI * 2;
      aScaleRot[i * 4 + 2] = rand();
      aScaleRot[i * 4 + 3] = u;

      aParams[i * 4] = 0.0; // orbital breathing mode
      aParams[i * 4 + 1] = 0.032 + (1.0 - u) * 0.022;
      aParams[i * 4 + 2] = 0.28 + u * 0.45;
      aParams[i * 4 + 3] = (rand() - 0.5) * 0.10;
    },
    fragmentBody: `
      uniform vec3 uImpactPos;
      void main() {
        vec4 tex = texture2D(uCloudTex, vUv);
        if (tex.a < 0.015) discard;

        float dist = length(vWorldPos - uImpactPos);
        float coreHeat = exp(-dist * 0.42);
        vec3 darkDust = vec3(0.025, 0.018, 0.016);
        vec3 amberVapor = vec3(1.15, 0.24, 0.03);
        vec3 hotCore = vec3(2.85, 1.55, 0.55);

        vec3 col = mix(darkDust, amberVapor, smoothstep(0.08, 0.50, coreHeat));
        col = mix(col, hotCore, smoothstep(0.50, 0.96, coreHeat));
        col *= (0.62 + uIncandescence * 0.42 + uCoreFlash * 0.45);

        float alpha = tex.a * (0.14 + coreHeat * 0.34) * (1.0 - vLayer * 0.45);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  }));
  scene.add(impactPlume.mesh);

  // 6. 50,000 GPU-Driven Smooth-Shaded Molten Rock Boulders (4.2k) + Silicate Ejecta Dust (45.8k)
  const debris = track(createKeplerDebrisSystem({
    rockCount: 4200,
    dustCount: 45800,
    impactPoint: impactWorldPos,
    sunDir,
  }));
  scene.add(debris.mesh);

  // 7. High-Contrast Cinematic Space Lighting Rig
  const sunKey = new THREE.DirectionalLight(0xf4f7ff, 2.15);
  sunKey.position.copy(sunDir).multiplyScalar(60);
  scene.add(sunKey);

  const rimFill = new THREE.DirectionalLight(0x2e4c85, 0.24);
  rimFill.position.set(28, -16, -34);
  scene.add(rimFill);

  const impactLight = new THREE.PointLight(0xff5214, 32, 38, 2.0);
  impactLight.position.copy(impactWorldPos).add(new THREE.Vector3(0.3, 0.25, 0.9));
  scene.add(impactLight);

  const lookTarget = new THREE.Vector3(1.35, 0.35, 0.4);

  return {
    scaleTier: SCALE_TIERS.TIER_1_COSMIC,
    vFovDeg: 38,
    initialTime: 6.0,
    exposure: 0.98,
    chromatic: 0.0012,
    vignette: 0.26,
    grain: 0.014,
    bloom: { threshold: 1.40, strength: 0.38, radius: 0.38 },
    cameraConfig: { baseDist: 23.5, heroHalfWidth: 10.6, margin: 1.16, minFactor: 0.94, maxFactor: 1.48 },
    update({ ballistics, camera, adaptiveDist, yaw, pitch, pixelRatio, stageRig = 0 }) {
      const b = ballistics;
      earthUniforms.uSlowTime.value = b.slowTime;
      earthUniforms.uIncandescence.value = b.incandescence;
      earthUniforms.uCoreFlash.value = b.coreFlash;

      theiaUniforms.uSlowTime.value = b.slowTime;
      theiaUniforms.uIncandescence.value = b.incandescence;
      theiaUniforms.uCoreFlash.value = b.coreFlash;

      atmoMat.uniforms.uIncandescence.value = b.incandescence;
      spaceMat.uniforms.uIncandescence.value = b.incandescence;

      // Stage Lighting Rig presets: 0=Studio Rig, 1=Cinema Beam, 2=Dual Rim, 3=Blackout
      if (stageRig === 1) {
        sunKey.color.setHex(0xffffff);
        sunKey.intensity = 3.05;
        rimFill.color.setHex(0x4c82d6);
        rimFill.intensity = 0.42;
      } else if (stageRig === 2) {
        sunKey.color.setHex(0x88d8ff);
        sunKey.intensity = 2.45;
        rimFill.color.setHex(0xf43f5e);
        rimFill.intensity = 1.35;
      } else if (stageRig === 3) {
        sunKey.color.setHex(0xc8d8f0);
        sunKey.intensity = 0.85;
        rimFill.color.setHex(0x162440);
        rimFill.intensity = 0.06;
      } else {
        sunKey.color.setHex(0xf4f7ff);
        sunKey.intensity = 2.15;
        rimFill.color.setHex(0x2e4c85);
        rimFill.intensity = 0.24;
      }

      impactLight.intensity = (26 + b.incandescence * 28 + b.coreFlash * 32) * (stageRig === 3 ? 0.88 : 1.0);

      impactPlume.material.uniforms.uTime.value = b.simTime;
      impactPlume.material.uniforms.uSlowTime.value = b.slowTime;
      impactPlume.material.uniforms.uIncandescence.value = b.incandescence;
      impactPlume.material.uniforms.uCoreFlash.value = b.coreFlash;

      debris.update(b, pixelRatio);
      stars.update(b.time, pixelRatio);

      // Slow awe-inspiring orbital drift camera with pointer parallax & subtle collision tremor
      const orbYaw = -0.18 + Math.sin(b.slowTime * 0.16) * 0.22 + yaw * 0.65;
      const orbPitch = 0.16 + Math.cos(b.slowTime * 0.12) * 0.08 + pitch * 0.48;
      const cosP = Math.cos(orbPitch);
      camera.position.set(
        lookTarget.x + Math.sin(orbYaw) * cosP * adaptiveDist + b.tremorX * 6.0,
        lookTarget.y + Math.sin(orbPitch) * adaptiveDist + b.tremorY * 6.0,
        lookTarget.z + Math.cos(orbYaw) * cosP * adaptiveDist
      );
      camera.lookAt(lookTarget);

      return {
        shockCenterX: 0.56,
        shockCenterY: 0.52,
        shockRadius: b.shockwavePhase * 0.95,
        shockStrength: b.shockwaveAmp * 0.0085,
        heatShimmer: 0.0,
      };
    },
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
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
    const tubeGeo = track(new THREE.TubeGeometry(curve, 28, 0.14 + rand() * 0.16, 6, false));
    const vCount = tubeGeo.attributes.position.count;
    const speciesArr = new Float32Array(vCount).fill(i % 3);
    tubeGeo.setAttribute('aSpecies', new THREE.BufferAttribute(speciesArr, 1));
    ribbonGeos.push(tubeGeo);
    const ribbonMesh = new THREE.Mesh(tubeGeo, ribbonMat);
    pulsarGroup.add(ribbonMesh);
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
]);

export function buildCinemaScene(mode, scene, library, options = {}) {
  if (mode === 'theia-impact') return buildTheiaImpactScene(scene, library, options);
  if (mode === 'supernova-pulsar') return buildSupernovaPulsarScene(scene, library, options);
  if (mode === 'neon-rain') return buildNeonRainScene(scene, library, options);
  if (mode === 'iceland-aurora') return buildIcelandAuroraScene(scene, library, options);
  if (mode === 'solar-eclipse') return buildSolarEclipseScene(scene, library, options);
  if (mode === 'dolomites-alpenglow') return buildDolomitesAlpenglowScene(scene, library, options);
  if (mode === 'sahara-dunes') return buildSaharaDunesScene(scene, library, options);
  if (mode === 'abyssal-ink-gold') return buildAbyssalInkGoldScene(scene, library, options);
  if (mode === 'pelagic-swell') return buildPelagicSwellScene(scene, library, options);
  if (mode === 'supercell-mesocyclone') return buildSupercellMesocycloneScene(scene, library, options);
  if (mode === 'scope-tek-2465b') return buildTek2465BScene(scene, library, options);
  if (mode === 'scope-marantz-2130') return buildMarantz2130Scene(scene, library, options);
  if (mode === 'scope-mcintosh-mpi4') return buildMcIntoshMpi4Scene(scene, library, options);
  if (mode === 'scope-tek-545b') return buildTek545BScene(scene, library, options);
  if (mode === 'scope-tek-1720') return buildTek1720Scene(scene, library, options);
  if (mode === 'sony-turntable') return buildSonyTurntableScene(scene, library, options);
  if (mode === 'metro-monorail') return buildMetroMonorailScene(scene, library, options);
  if (mode === 'orbital-observatory') return buildOrbitalObservatoryScene(scene, library, options);
  if (mode === 'subglacial-cavern') return buildSubglacialCavernScene(scene, library, options);
  if (mode === 'hydrothermal-vents') return buildHydrothermalVentsScene(scene, library, options);
  if (mode === 'kyoto-bamboo-rain') return buildKyotoBambooRainScene(scene, library, options);
  if (mode === 'venice-canal') return buildVeniceCanalScene(scene, library, options);
  if (mode === 'cosmic-web') return buildCosmicWebScene(scene, library, options);
  if (mode === 'ligo-chirp') return buildLigoChirpScene(scene, library, options);
  if (mode === 'cern-lhc') return buildCernLhcScene(scene, library, options);
  if (mode === 'gargantua-accretion') return buildGargantuaAccretionScene(scene, library, options);
  if (mode === 'ferrofluid-crown') return buildFerrofluidCrownScene(scene, library, options);
  if (mode === 'tesla-plasma') return buildTeslaPlasmaScene(scene, library, options);
  if (mode === 'anamorphic-rig') return buildAnamorphicRigScene(scene, library, options);
  if (mode === 'bose-einstein') return buildBoseEinsteinScene(scene, library, options);
  if (mode === 'cathedral-rose') return buildCathedralRoseScene(scene, library, options);
  if (mode === 'holographic-stage') return buildHolographicStageScene(scene, library, options);
  if (mode === 'infinity-mirror') return buildInfinityMirrorScene(scene, library, options);
  if (mode === 'kinetic-chandelier') return buildKineticChandelierScene(scene, library, options);
  if (mode === 'neon-gallery') return buildNeonGalleryScene(scene, library, options);
  if (mode === 'quantum-bloch') return buildQuantumBlochScene(scene, library, options);
  if (mode === 'fog-matrix') return buildFogMatrixScene(scene, library, options);
  if (mode === 'schlieren-mach') return buildSchlierenMachScene(scene, library, options);
  if (mode === 'starling-murmuration') return buildStarlingMurmurationScene(scene, library, options);
  if (mode === 'brutalist-sanctuary') return buildBrutalistSanctuaryScene(scene, library, options);
  if (mode === 'kinetic-curl-accelerator') return buildKineticCurlAcceleratorScene(scene, library, options);
  if (mode === 'cymatic-ferrofluid-plate') return buildCymaticFerrofluidPlateScene(scene, library, options);
  if (mode === 'deepweb-laser-matrix') return buildDeepWebLaserMatrixScene(scene, library, options);
  if (mode === 'ikeda-acoustic-pyro') return buildIkedaAcousticPyroScene(scene, library, options);
  return buildCalderaInfrasoundScene(scene, library, options);
}
