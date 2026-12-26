// Sonora Cinema 3D — Archived Core Showcase Scenes (Lazy-Loaded)
// Extracted from cinema-scenes.js: Caldera Infrasound & Theia Planetary Impact.

import * as THREE from 'three';
import { SCALE_TIERS } from './audio-ballistics.js';
import { evalVolcanoTerrain, tileableFbm2D, tileableRidged2D } from './cinema-math.js';
import {
  createVolcanicEmberSystem,
  createKeplerDebrisSystem,
  createDeepStarfield,
} from './cinema-particles.js';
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

export function buildCalderaInfrasoundScene(scene, library, options = {}) {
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
export function buildTheiaImpactScene(scene, library) {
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

